/**
 * Service to manage offline downloading and persistent IndexedDB storage
 * of single full-surah Quranic MP3 files, eliminating fragmented per-ayah bloat.
 */

import { getFullSurahAudioUrl, getFullSurahAudioFallbackUrl, normalizeReciterId } from '../../utils/quranAudio';
import { ResilientDownloader } from '../../services/resilientDownloader';
import { ResilientIndexedDB, IDBConfig } from '../../services/resilientIndexedDB';
import { AudioTimingService } from './audioTimingService';

export interface FullSurahDownloadProgress {
  loadedBytes: number;
  totalBytes: number;
  percentage: number;
  status: 'idle' | 'downloading' | 'completed' | 'error';
  error?: string;
}

export interface FullSurahOfflineStatus {
  isDownloaded: boolean;
  sizeBytes: number;
  downloadedAt?: number;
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
const FULL_SURAH_DB_CONFIG: IDBConfig = {
  dbName: 'QuranFullSurahAudioDB',
  version: 1,
  onUpgrade: (db) => {
    if (!db.objectStoreNames.contains(FULL_SURAH_DB_STORE)) {
      db.createObjectStore(FULL_SURAH_DB_STORE, { keyPath: 'id' });
    }
  }
};

export class AudioCacheService {
  private static activeFullSurahObjectUrl: { key: string; objectUrl: string } | null = null;
  private static legacyCachePurged = false;

  /**
   * Automatically remove legacy per-ayah Cache Storage to free device storage and memory.
   */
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

  /**
   * Check whether the complete single-file MP3 for a surah & reciter is saved permanently in IndexedDB
   */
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

  /**
   * Retrieve raw offline MP3 Blob from IndexedDB without creating an ObjectURL (used for audio valley analysis)
   */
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

  /**
   * Retrieve an ObjectURL for an offline-saved full-surah MP3 (returns null if not saved locally)
   */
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

  /**
   * Fetch and stream-save a full-surah single MP3 permanently into IndexedDB with byte progress & mirror fallback
   */
  static async downloadFullSurahFile(
    surahNumber: number,
    reciterId: string,
    onProgress: (progress: FullSurahDownloadProgress) => void,
    signal?: AbortSignal
  ): Promise<boolean> {
    const normReciter = normalizeReciterId(reciterId);
    const id = this.getFullSurahKey(normReciter, surahNumber);
    const primaryUrl = getFullSurahAudioUrl(normReciter, surahNumber);
    const fallbackUrl = getFullSurahAudioFallbackUrl(normReciter, surahNumber);
    const candidateUrls = [primaryUrl, fallbackUrl].filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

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

    onProgress({
      loadedBytes: 0,
      totalBytes: 0,
      percentage: 0,
      status: 'downloading'
    });

    const streamDownloadUrl = async (url: string): Promise<Blob> => {
      const res = await fetch(url, { signal, cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        throw new Error('Invalid HTML response instead of MP3');
      }

      const totalHeader = Number(res.headers.get('content-length') || '0');
      const totalBytes = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : 0;

      if (!res.body) {
        const blob = await res.blob();
        onProgress({
          loadedBytes: blob.size,
          totalBytes: totalBytes || blob.size,
          percentage: 100,
          status: 'downloading'
        });
        return blob;
      }

      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let loadedBytes = 0;
      let lastReportTime = 0;

      while (true) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          throw new Error('Aborted');
        }

        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loadedBytes += value.byteLength;

          const now = Date.now();
          if (now - lastReportTime >= 150) {
            lastReportTime = now;
            const percentage = totalBytes > 0
              ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100))
              : 0;
            onProgress({
              loadedBytes,
              totalBytes,
              percentage,
              status: 'downloading'
            });
          }
        }
      }

      const blobParts: BlobPart[] = chunks.map(c => c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength) as ArrayBuffer);
      const finalBlob = new Blob(blobParts, { type: contentType.includes('audio') ? contentType : 'audio/mpeg' });
      const valid = await ResilientDownloader.isValidAudioBlob(finalBlob, 4096);
      if (!valid) {
        throw new Error('فشل التحقق من سلامة الملف الصوتي المحمل');
      }
      return finalBlob;
    };

    let lastErr: any = null;
    for (const url of candidateUrls) {
      if (signal?.aborted) throw new Error('Aborted');
      try {
        const blob = await streamDownloadUrl(url);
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

        this.revokeActiveFullSurahObjectUrlIfDifferent(id);
        this.notifyFullSurahCacheChanged(surahNumber, normReciter);
        AudioTimingService.precacheSurahTimings(normReciter, surahNumber, blob).catch(() => {});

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
        console.warn(`Full-surah download attempt failed for ${url}:`, err);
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

  /**
   * Delete a locally stored full-surah MP3 from IndexedDB
   */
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
      this.notifyFullSurahCacheChanged(surahNumber, normReciter);
    } catch (e) {
      console.error('Failed deleting offline full surah MP3:', e);
    }
  }

  /**
   * Fast O(1) batch lookup returning all downloaded full-surah numbers for a reciter
   */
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
