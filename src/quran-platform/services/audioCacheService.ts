/**
 * Service to manage offline downloading and persistent IndexedDB storage
 * of single full-surah Quranic MP3 files with chunked partial caching and
 * HTTP Range byte-offset pause/resume without freezing WebView RAM.
 */

import { getFullSurahAudioUrl, getFullSurahAudioFallbackUrl, normalizeReciterId } from '../../utils/quranAudio';
import { ResilientDownloader } from '../../services/resilientDownloader';
import { ResilientIndexedDB, IDBConfig } from '../../services/resilientIndexedDB';
import { AudioTimingService } from './audioTimingService';

export interface FullSurahDownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percentage: number;
  status: 'idle' | 'downloading' | 'paused' | 'completed' | 'error';
  error?: string;
}

export interface FullSurahOfflineStatus {
  isDownloaded: boolean;
  sizeBytes: number;
  downloadedAt?: number;
}

export interface PartialSurahDownloadMeta {
  id: string;
  surahNumber: number;
  reciterId: string;
  sourceUrl: string;
  contentType: string;
  totalBytes: number;
  loadedBytes: number;
  nextChunkIndex: number;
  status: 'downloading' | 'paused' | 'error';
  error?: string;
  updatedAt: number;
}

interface PartialSurahChunkRecord {
  chunkId: string;
  parentId: string;
  index: number;
  chunk: Blob;
}

interface FullSurahIDBRecord {
  id: string;
  surahNumber: number;
  reciterId: string;
  blob: Blob;
  sizeBytes: number;
  sourceUrl: string;
  downloadedAt: number;
}

const LEGACY_AYAH_CACHE_NAME = 'quran-audio-cache-v1';
const FULL_SURAH_DB_STORE = 'full_surahs';
const PARTIAL_META_STORE = 'partial_meta';
const PARTIAL_CHUNKS_STORE = 'partial_chunks';
const PARTIAL_CHUNKS_PARENT_INDEX = 'byParent';

// Flush every 512KB to IndexedDB so even 150MB Al-Baqarah uses <2MB RAM
const FLUSH_THRESHOLD_BYTES = 512 * 1024;
// Skip post-download Web Audio waveform decoding for large (>25MB) files to avoid OOM/freeze
const MAX_TIMING_ANALYSIS_BYTES = 25 * 1024 * 1024;

const FULL_SURAH_DB_CONFIG: IDBConfig = {
  dbName: 'QuranFullSurahAudioDB',
  version: 2,
  onUpgrade: (db) => {
    if (!db.objectStoreNames.contains(FULL_SURAH_DB_STORE)) {
      db.createObjectStore(FULL_SURAH_DB_STORE, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(PARTIAL_META_STORE)) {
      db.createObjectStore(PARTIAL_META_STORE, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(PARTIAL_CHUNKS_STORE)) {
      const chunkStore = db.createObjectStore(PARTIAL_CHUNKS_STORE, { keyPath: 'chunkId' });
      chunkStore.createIndex(PARTIAL_CHUNKS_PARENT_INDEX, 'parentId', { unique: false });
    }
  }
};

export class AudioCacheService {
  private static activeFullSurahObjectUrl: { key: string; objectUrl: string } | null = null;
  private static legacyCachePurged = false;

  static async purgeLegacyAyahCache(): Promise<void> {
    if (this.legacyCachePurged) return;
    this.legacyCachePurged = true;
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        await caches.delete(LEGACY_AYAH_CACHE_NAME);
      }
    } catch {
      // Ignore storage cleanup errors
    }
  }

  private static getFullSurahKey(reciterId: string, surahNumber: number): string {
    return `${normalizeReciterId(reciterId)}_${surahNumber}`;
  }

  private static notifyFullSurahCacheChanged(surahNumber: number, reciterId: string) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('quran_full_surah_cache_changed', {
          detail: { surahNumber, reciterId: normalizeReciterId(reciterId) }
        })
      );
    }
  }

  private static async requestPersistentStorage(): Promise<void> {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
        await navigator.storage.persist();
      }
    } catch {
      // Ignore if unsupported
    }
  }

  private static revokeActiveFullSurahObjectUrlIfDifferent(targetKey?: string) {
    if (this.activeFullSurahObjectUrl && (!targetKey || this.activeFullSurahObjectUrl.key !== targetKey)) {
      const oldUrl = this.activeFullSurahObjectUrl.objectUrl;
      this.activeFullSurahObjectUrl = null;
      setTimeout(() => URL.revokeObjectURL(oldUrl), 2000);
    }
  }

  static async getFullSurahOfflineStatus(
    reciterId: string,
    surahNumber: number
  ): Promise<FullSurahOfflineStatus> {
    if (!surahNumber) return { isDownloaded: false, sizeBytes: 0 };
    this.purgeLegacyAyahCache().catch(() => {});
    const id = this.getFullSurahKey(reciterId, surahNumber);
    try {
      const record = await ResilientIndexedDB.executeRead<FullSurahIDBRecord | undefined>(
        FULL_SURAH_DB_CONFIG,
        FULL_SURAH_DB_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result as FullSurahIDBRecord | undefined);
            req.onerror = () => reject(req.error);
          })
      );

      if (record && record.blob && record.blob.size >= 4096) {
        return {
          isDownloaded: true,
          sizeBytes: record.sizeBytes || record.blob.size,
          downloadedAt: record.downloadedAt
        };
      }
      return { isDownloaded: false, sizeBytes: 0 };
    } catch (e) {
      console.warn('Full surah offline status check error:', e);
      return { isDownloaded: false, sizeBytes: 0 };
    }
  }

  static async getFullSurahBlob(
    reciterId: string,
    surahNumber: number
  ): Promise<Blob | null> {
    if (!surahNumber) return null;
    const id = this.getFullSurahKey(reciterId, surahNumber);
    try {
      const record = await ResilientIndexedDB.executeRead<FullSurahIDBRecord | undefined>(
        FULL_SURAH_DB_CONFIG,
        FULL_SURAH_DB_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result as FullSurahIDBRecord | undefined);
            req.onerror = () => reject(req.error);
          })
      );
      if (!record || !record.blob || record.blob.size < 4096) return null;
      return record.blob;
    } catch {
      return null;
    }
  }

  static async getFullSurahPlayableSource(
    reciterId: string,
    surahNumber: number
  ): Promise<string | null> {
    this.purgeLegacyAyahCache().catch(() => {});
    const id = this.getFullSurahKey(reciterId, surahNumber);
    if (this.activeFullSurahObjectUrl && this.activeFullSurahObjectUrl.key === id) {
      return this.activeFullSurahObjectUrl.objectUrl;
    }

    try {
      const record = await ResilientIndexedDB.executeRead<FullSurahIDBRecord | undefined>(
        FULL_SURAH_DB_CONFIG,
        FULL_SURAH_DB_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result as FullSurahIDBRecord | undefined);
            req.onerror = () => reject(req.error);
          })
      );

      if (!record || !record.blob) return null;

      const isValid = await ResilientDownloader.isValidAudioBlob(record.blob, 4096);
      if (!isValid) {
        await this.deleteFullSurahOffline(reciterId, surahNumber);
        return null;
      }

      this.revokeActiveFullSurahObjectUrlIfDifferent(id);
      const objectUrl = URL.createObjectURL(record.blob);
      this.activeFullSurahObjectUrl = { key: id, objectUrl };
      return objectUrl;
    } catch (e) {
      console.warn('Failed reading offline full-surah MP3:', e);
      return null;
    }
  }

  static async getPartialDownloadStatus(
    reciterId: string,
    surahNumber: number
  ): Promise<PartialSurahDownloadMeta | null> {
    if (!surahNumber) return null;
    const id = this.getFullSurahKey(reciterId, surahNumber);
    try {
      const meta = await ResilientIndexedDB.executeRead<PartialSurahDownloadMeta | undefined>(
        FULL_SURAH_DB_CONFIG,
        PARTIAL_META_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(id);
            req.onsuccess = () => resolve(req.result as PartialSurahDownloadMeta | undefined);
            req.onerror = () => reject(req.error);
          })
      );
      if (!meta || meta.loadedBytes <= 0) return null;
      return meta;
    } catch {
      return null;
    }
  }

  static async getPartialDownloadMap(reciterId: string): Promise<Record<number, PartialSurahDownloadMeta>> {
    const result: Record<number, PartialSurahDownloadMeta> = {};
    const prefix = `${normalizeReciterId(reciterId)}_`;
    try {
      const items = await ResilientIndexedDB.executeRead<PartialSurahDownloadMeta[]>(
        FULL_SURAH_DB_CONFIG,
        PARTIAL_META_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.getAll();
            req.onsuccess = () => resolve((req.result || []) as PartialSurahDownloadMeta[]);
            req.onerror = () => reject(req.error);
          })
      );
      for (const item of items) {
        if (item.id.startsWith(prefix) && item.loadedBytes > 0) {
          result[item.surahNumber] = item;
        }
      }
    } catch {
      // Ignore read errors
    }
    return result;
  }

  private static async clearPartialRecordsById(id: string): Promise<void> {
    try {
      const existingChunks = await ResilientIndexedDB.executeRead<PartialSurahChunkRecord[]>(
        FULL_SURAH_DB_CONFIG,
        PARTIAL_CHUNKS_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const idx = store.index(PARTIAL_CHUNKS_PARENT_INDEX);
            const req = idx.getAll(IDBKeyRange.only(id));
            req.onsuccess = () => resolve((req.result || []) as PartialSurahChunkRecord[]);
            req.onerror = () => reject(req.error);
          })
      );

      await ResilientIndexedDB.executeWrite(
        FULL_SURAH_DB_CONFIG,
        [PARTIAL_META_STORE, PARTIAL_CHUNKS_STORE],
        async (_tx, stores) => {
          stores[PARTIAL_META_STORE].delete(id);
          for (const ch of existingChunks) {
            stores[PARTIAL_CHUNKS_STORE].delete(ch.chunkId);
          }
        }
      );
    } catch (e) {
      console.warn('Could not clear partial records:', e);
    }
  }

  static async deletePartialDownload(reciterId: string, surahNumber: number): Promise<void> {
    const norm = normalizeReciterId(reciterId);
    const id = this.getFullSurahKey(norm, surahNumber);
    await this.clearPartialRecordsById(id);
    this.notifyFullSurahCacheChanged(surahNumber, norm);
  }

  private static async flushChunkBatch(
    meta: PartialSurahDownloadMeta,
    pendingChunks: Uint8Array[],
    pendingTotalBytes: number
  ): Promise<PartialSurahDownloadMeta> {
    if (pendingChunks.length === 0 || pendingTotalBytes <= 0) {
      await ResilientIndexedDB.executeWrite(
        FULL_SURAH_DB_CONFIG,
        PARTIAL_META_STORE,
        async (_tx, stores) => {
          stores[PARTIAL_META_STORE].put({ ...meta, updatedAt: Date.now() });
        }
      );
      return meta;
    }

    const blobParts: BlobPart[] = pendingChunks.map(
      (c) => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer
    );
    const chunkBlob = new Blob(blobParts, { type: meta.contentType || 'audio/mpeg' });
    const chunkIndex = meta.nextChunkIndex;
    const nextMeta: PartialSurahDownloadMeta = {
      ...meta,
      loadedBytes: meta.loadedBytes + pendingTotalBytes,
      nextChunkIndex: chunkIndex + 1,
      updatedAt: Date.now()
    };

    await ResilientIndexedDB.executeWrite(
      FULL_SURAH_DB_CONFIG,
      [PARTIAL_META_STORE, PARTIAL_CHUNKS_STORE],
      async (_tx, stores) => {
        stores[PARTIAL_CHUNKS_STORE].put({
          chunkId: `${meta.id}::${chunkIndex}`,
          parentId: meta.id,
          index: chunkIndex,
          chunk: chunkBlob
        } as PartialSurahChunkRecord);
        stores[PARTIAL_META_STORE].put(nextMeta);
      }
    );

    return nextMeta;
  }

  private static async assemblePartialChunksBlob(id: string, contentType: string): Promise<Blob> {
    const chunkRecords = await ResilientIndexedDB.executeRead<PartialSurahChunkRecord[]>(
      FULL_SURAH_DB_CONFIG,
      PARTIAL_CHUNKS_STORE,
      (store) =>
        new Promise((resolve, reject) => {
          const idx = store.index(PARTIAL_CHUNKS_PARENT_INDEX);
          const req = idx.getAll(IDBKeyRange.only(id));
          req.onsuccess = () => resolve((req.result || []) as PartialSurahChunkRecord[]);
          req.onerror = () => reject(req.error);
        })
    );

    chunkRecords.sort((a, b) => a.index - b.index);
    const blobs = chunkRecords.map((r) => r.chunk);
    return new Blob(blobs, { type: contentType || 'audio/mpeg' });
  }

  static async saveExternalAudioBlob(
    reciterId: string,
    surahNumber: number,
    blob: Blob,
    sourceUrl: string
  ): Promise<boolean> {
    const normReciter = normalizeReciterId(reciterId);
    const id = this.getFullSurahKey(normReciter, surahNumber);
    const isValid = await ResilientDownloader.isValidAudioBlob(blob, 4096);
    if (!isValid) return false;

    const record: FullSurahIDBRecord = {
      id,
      surahNumber,
      reciterId: normReciter,
      blob,
      sizeBytes: blob.size,
      sourceUrl,
      downloadedAt: Date.now()
    };

    await ResilientIndexedDB.executeWrite(
      FULL_SURAH_DB_CONFIG,
      FULL_SURAH_DB_STORE,
      async (_tx, stores) => {
        stores[FULL_SURAH_DB_STORE].put(record);
      }
    );
    await this.clearPartialRecordsById(id);
    this.revokeActiveFullSurahObjectUrlIfDifferent(id);
    this.notifyFullSurahCacheChanged(surahNumber, normReciter);

    if (blob.size <= MAX_TIMING_ANALYSIS_BYTES) {
      AudioTimingService.precacheSurahTimings(normReciter, surahNumber, blob).catch(() => {});
    }
    return true;
  }

  /**
   * Stream-download a full-surah MP3 directly into chunked IndexedDB with HTTP Range resume
   * and zero multi-megabyte RAM buffering.
   */
  static async downloadFullSurahFile(
    surahNumber: number,
    reciterId: string,
    onProgress: (progress: FullSurahDownloadProgress) => void,
    signal?: AbortSignal
  ): Promise<boolean> {
    const normReciter = normalizeReciterId(reciterId);
    const id = this.getFullSurahKey(normReciter, surahNumber);

    // 0. Fast-path if already completed in IndexedDB
    const existingCompleted = await this.getFullSurahOfflineStatus(normReciter, surahNumber);
    if (existingCompleted.isDownloaded) {
      onProgress({
        loadedBytes: existingCompleted.sizeBytes,
        totalBytes: existingCompleted.sizeBytes,
        percentage: 100,
        status: 'completed'
      });
      return true;
    }

    const existingPartial = await this.getPartialDownloadStatus(normReciter, surahNumber);
    const primaryUrl = getFullSurahAudioUrl(normReciter, surahNumber);
    const fallbackUrl = getFullSurahAudioFallbackUrl(normReciter, surahNumber);

    const rawCandidates = existingPartial?.sourceUrl
      ? [existingPartial.sourceUrl, primaryUrl, fallbackUrl]
      : [primaryUrl, fallbackUrl];
    const candidateUrls = rawCandidates.filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

    if (candidateUrls.length === 0) {
      onProgress({
        loadedBytes: 0,
        totalBytes: 0,
        percentage: 0,
        status: 'error',
        error: 'هذه السورة غير متوفرة بصوت القارئ المحدد.'
      });
      return false;
    }

    await this.requestPersistentStorage();
    this.purgeLegacyAyahCache().catch(() => {});

    const startLoaded = existingPartial?.loadedBytes || 0;
    const startTotal = existingPartial?.totalBytes || 0;
    onProgress({
      loadedBytes: startLoaded,
      totalBytes: startTotal,
      percentage: startTotal > 0 ? Math.min(99, Math.round((startLoaded / startTotal) * 100)) : 0,
      status: 'downloading'
    });

    const readWithStallTimeout = async (
      reader: ReadableStreamDefaultReader<Uint8Array>,
      timeoutMs: number
    ): Promise<ReadableStreamReadResult<Uint8Array>> => {
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const stallErr = new Error('انتهت مهلة استجابة الخادم أثناء التحميل');
          stallErr.name = 'NetworkStallError';
          reject(stallErr);
        }, timeoutMs);
        reader.read().then(
          (res) => {
            clearTimeout(timer);
            resolve(res);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
      });
    };

    const isOnlineNow = (): boolean => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
      try {
        const nativeBridge = (window as any)?.AnisBackgroundDownload;
        if (nativeBridge && typeof nativeBridge.isNetworkAvailable === 'function') {
          return Boolean(nativeBridge.isNetworkAvailable());
        }
      } catch {
        // Ignore bridge check failures
      }
      return true;
    };

    const streamResumableUrl = async (url: string): Promise<Blob> => {
      let currentPartial = await this.getPartialDownloadStatus(normReciter, surahNumber);
      const canAttemptRange = Boolean(
        currentPartial && currentPartial.sourceUrl === url && currentPartial.loadedBytes > 0
      );
      const resumeOffset = canAttemptRange && currentPartial ? currentPartial.loadedBytes : 0;

      const fetchHeaders: Record<string, string> = {};
      if (resumeOffset > 0) {
        fetchHeaders['Range'] = `bytes=${resumeOffset}-`;
      }

      const connectAbort = new AbortController();
      const connectTimer = setTimeout(() => connectAbort.abort(), 22000);
      const onOuterAbort = () => connectAbort.abort();
      if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });

      let res: Response;
      try {
        res = await fetch(url, {
          signal: connectAbort.signal,
          cache: 'no-store',
          headers: Object.keys(fetchHeaders).length > 0 ? fetchHeaders : undefined
        });
      } finally {
        clearTimeout(connectTimer);
        if (signal) signal.removeEventListener('abort', onOuterAbort);
      }

      if (signal?.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      // Handle 416 Range Not Satisfiable (restart clean if file size changed on server)
      if (res.status === 416 && resumeOffset > 0) {
        await this.clearPartialRecordsById(id);
        currentPartial = null;
        res = await fetch(url, { signal, cache: 'no-store' });
      }

      if (!res.ok && res.status !== 206) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentTypeHeader = (res.headers.get('content-type') || '').toLowerCase();
      if (contentTypeHeader.includes('text/html') || contentTypeHeader.includes('application/xhtml+xml')) {
        throw new Error('Invalid HTML response instead of MP3');
      }
      const resolvedMime = contentTypeHeader.includes('audio') ? contentTypeHeader : 'audio/mpeg';

      let meta: PartialSurahDownloadMeta;
      if (res.status === 206 && currentPartial && resumeOffset > 0) {
        // Parse total bytes from Content-Range: bytes start-end/total
        const contentRange = res.headers.get('content-range') || '';
        const rangeMatch = contentRange.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i);
        const rangeStart = rangeMatch ? Number(rangeMatch[1]) : resumeOffset;

        if (rangeStart !== resumeOffset) {
          // Unexpected offset returned — reset cleanly from byte 0
          await this.clearPartialRecordsById(id);
          const freshRes = await fetch(url, { signal, cache: 'no-store' });
          if (!freshRes.ok) throw new Error(`HTTP ${freshRes.status}`);
          res = freshRes;
          const freshLen = Number(freshRes.headers.get('content-length') || '0');
          meta = {
            id,
            surahNumber,
            reciterId: normReciter,
            sourceUrl: url,
            contentType: resolvedMime,
            totalBytes: Number.isFinite(freshLen) && freshLen > 0 ? freshLen : 0,
            loadedBytes: 0,
            nextChunkIndex: 0,
            status: 'downloading',
            updatedAt: Date.now()
          };
        } else {
          const totalFromRange = rangeMatch && rangeMatch[3] !== '*' ? Number(rangeMatch[3]) : 0;
          const partLen = Number(res.headers.get('content-length') || '0');
          const resolvedTotal =
            totalFromRange > 0
              ? totalFromRange
              : currentPartial.totalBytes > 0
              ? currentPartial.totalBytes
              : partLen > 0
              ? resumeOffset + partLen
              : 0;

          meta = {
            ...currentPartial,
            sourceUrl: url,
            contentType: resolvedMime,
            totalBytes: resolvedTotal,
            status: 'downloading',
            error: undefined,
            updatedAt: Date.now()
          };
        }
      } else {
        // 200 OK (either fresh start or server ignored Range header)
        if (currentPartial) {
          await this.clearPartialRecordsById(id);
        }
        const totalHeader = Number(res.headers.get('content-length') || '0');
        meta = {
          id,
          surahNumber,
          reciterId: normReciter,
          sourceUrl: url,
          contentType: resolvedMime,
          totalBytes: Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0,
          loadedBytes: 0,
          nextChunkIndex: 0,
          status: 'downloading',
          updatedAt: Date.now()
        };
      }

      if (!res.body) {
        const blob = await res.blob();
        onProgress({
          loadedBytes: blob.size,
          totalBytes: meta.totalBytes || blob.size,
          percentage: 100,
          status: 'downloading'
        });
        return blob;
      }

      const reader = res.body.getReader();
      let pendingChunks: Uint8Array[] = [];
      let pendingSize = 0;
      let lastReportTime = 0;

      const emitDownloadProgress = (status: FullSurahDownloadProgress['status'], errMsg?: string) => {
        const loaded = meta.loadedBytes + pendingSize;
        const total = meta.totalBytes;
        const pct = total > 0 ? Math.min(status === 'completed' ? 100 : 99, Math.round((loaded / total) * 100)) : 0;
        onProgress({
          loadedBytes: loaded,
          totalBytes: total,
          percentage: pct,
          status,
          error: errMsg
        });
      };

      const flushNow = async (status: PartialSurahDownloadMeta['status'] = 'downloading', errMsg?: string) => {
        meta = await this.flushChunkBatch(
          { ...meta, status, error: errMsg },
          pendingChunks,
          pendingSize
        );
        pendingChunks = [];
        pendingSize = 0;
      };

      try {
        while (true) {
          if (signal?.aborted) {
            await reader.cancel().catch(() => {});
            await flushNow('paused');
            emitDownloadProgress('paused');
            this.notifyFullSurahCacheChanged(surahNumber, normReciter);
            const abortErr = new Error('Aborted');
            abortErr.name = 'AbortError';
            throw abortErr;
          }

          const { done, value } = await readWithStallTimeout(reader, 22000);
          if (done) break;

          if (value && value.byteLength > 0) {
            pendingChunks.push(value);
            pendingSize += value.byteLength;

            if (pendingSize >= FLUSH_THRESHOLD_BYTES) {
              await flushNow('downloading');
            }

            const now = Date.now();
            if (now - lastReportTime >= 160) {
              lastReportTime = now;
              emitDownloadProgress('downloading');
            }
          }
        }
      } catch (readErr: any) {
        if (readErr?.name === 'AbortError' || signal?.aborted) {
          if (pendingSize > 0) {
            await flushNow('paused').catch(() => {});
          }
          emitDownloadProgress('paused');
          this.notifyFullSurahCacheChanged(surahNumber, normReciter);
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (readErr?.name === 'NetworkStallError') {
          await reader.cancel().catch(() => {});
        }
        // Preserve already-downloaded bytes on unexpected network drop mid-stream!
        if (meta.loadedBytes + pendingSize > 0) {
          await flushNow('paused', readErr?.message || 'انقطع الاتصال — محفوظ للمواصلة').catch(() => {});
          this.notifyFullSurahCacheChanged(surahNumber, normReciter);
        }
        throw readErr;
      }

      // Flush final remainder and assemble Blob cleanly from IndexedDB chunks
      await flushNow('downloading');
      const finalBlob = await this.assemblePartialChunksBlob(id, resolvedMime);
      const valid = await ResilientDownloader.isValidAudioBlob(finalBlob, 4096);
      if (!valid) {
        await this.clearPartialRecordsById(id);
        throw new Error('فشل التحقق من سلامة الملف الصوتي المحمل');
      }
      return finalBlob;
    };

    let lastErr: any = null;
    for (const url of candidateUrls) {
      for (let retry = 0; retry < 3; retry++) {
        if (signal?.aborted) {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (!isOnlineNow()) {
          const savedPartial = await this.getPartialDownloadStatus(normReciter, surahNumber);
          const loaded = savedPartial?.loadedBytes || 0;
          const total = savedPartial?.totalBytes || 0;
          onProgress({
            loadedBytes: loaded,
            totalBytes: total,
            percentage: total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0,
            status: 'paused',
            error: 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً'
          });
          return false;
        }
        try {
          const blob = await streamResumableUrl(url);
          const record: FullSurahIDBRecord = {
            id,
            surahNumber,
            reciterId: normReciter,
            blob,
            sizeBytes: blob.size,
            sourceUrl: url,
            downloadedAt: Date.now()
          };

          await ResilientIndexedDB.executeWrite(
            FULL_SURAH_DB_CONFIG,
            FULL_SURAH_DB_STORE,
            async (_tx, stores) => {
              stores[FULL_SURAH_DB_STORE].put(record);
            }
          );

          await this.clearPartialRecordsById(id);
          this.revokeActiveFullSurahObjectUrlIfDifferent(id);
          this.notifyFullSurahCacheChanged(surahNumber, normReciter);

          if (blob.size <= MAX_TIMING_ANALYSIS_BYTES) {
            AudioTimingService.precacheSurahTimings(normReciter, surahNumber, blob).catch(() => {});
          }

          onProgress({
            loadedBytes: blob.size,
            totalBytes: blob.size,
            percentage: 100,
            status: 'completed'
          });
          return true;
        } catch (err: any) {
          if (err?.name === 'AbortError' || err?.message === 'Aborted' || signal?.aborted) {
            throw err;
          }
          lastErr = err;
          console.warn(`Full-surah resumable download attempt (${retry + 1}/3) failed for ${url}:`, err);

          if (!isOnlineNow()) {
            const savedPartial = await this.getPartialDownloadStatus(normReciter, surahNumber);
            const loaded = savedPartial?.loadedBytes || 0;
            const total = savedPartial?.totalBytes || 0;
            onProgress({
              loadedBytes: loaded,
              totalBytes: total,
              percentage: total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 0,
              status: 'paused',
              error: 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً'
            });
            return false;
          }

          // Quick retry with backoff preserving Range byte-offset before falling back
          if (retry < 2) {
            await new Promise<void>((resolve) => {
              const t = setTimeout(resolve, 650 * (retry + 1));
              const onAbort = () => {
                clearTimeout(t);
                resolve();
              };
              signal?.addEventListener('abort', onAbort, { once: true });
            });
            continue;
          }

          // If we already saved partial progress on this URL, pause cleanly instead of wiping progress on mirror URL
          const savedPartial = await this.getPartialDownloadStatus(normReciter, surahNumber);
          if (savedPartial && savedPartial.loadedBytes > FLUSH_THRESHOLD_BYTES) {
            onProgress({
              loadedBytes: savedPartial.loadedBytes,
              totalBytes: savedPartial.totalBytes,
              percentage: savedPartial.totalBytes > 0
                ? Math.min(99, Math.round((savedPartial.loadedBytes / savedPartial.totalBytes) * 100))
                : 0,
              status: 'paused',
              error: 'توقف مؤقت بسبب ضعف الشبكة — محفوظ للمواصلة تلقائياً'
            });
            return false;
          }
        }
      }
    }

    onProgress({
      loadedBytes: 0,
      totalBytes: 0,
      percentage: 0,
      status: 'error',
      error: lastErr?.message || 'تعذر تحميل ملف السورة الكامل. يرجى التحقق من اتصال الإنترنت.'
    });
    return false;
  }

  static async deleteFullSurahOffline(reciterId: string, surahNumber: number): Promise<void> {
    const normReciter = normalizeReciterId(reciterId);
    const id = this.getFullSurahKey(normReciter, surahNumber);
    try {
      if (this.activeFullSurahObjectUrl?.key === id) {
        this.revokeActiveFullSurahObjectUrlIfDifferent();
      }
      await ResilientIndexedDB.executeWrite(
        FULL_SURAH_DB_CONFIG,
        FULL_SURAH_DB_STORE,
        async (_tx, stores) => {
          stores[FULL_SURAH_DB_STORE].delete(id);
        }
      );
      await this.clearPartialRecordsById(id);
      this.notifyFullSurahCacheChanged(surahNumber, normReciter);
    } catch (e) {
      console.error('Failed deleting offline full surah MP3:', e);
    }
  }

  static async getDownloadedFullSurahNumbers(reciterId: string): Promise<Set<number>> {
    const result = new Set<number>();
    const prefix = `${normalizeReciterId(reciterId)}_`;
    try {
      const keys = await ResilientIndexedDB.executeRead<IDBValidKey[]>(
        FULL_SURAH_DB_CONFIG,
        FULL_SURAH_DB_STORE,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.getAllKeys();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
          })
      );

      for (const k of keys) {
        if (typeof k === 'string' && k.startsWith(prefix)) {
          const num = parseInt(k.slice(prefix.length), 10);
          if (num >= 1 && num <= 114) {
            result.add(num);
          }
        }
      }
    } catch (e) {
      console.warn('Error scanning offline full-surah keys:', e);
    }
    return result;
  }
}
