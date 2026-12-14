import {
  getPerAyahAudioUrl,
  getPerAyahAudioFallbackUrl,
  hasPerAyahAudioSupport,
  isValidAyahCoordinate,
  normalizeReciterId
} from '../../utils/quranAudio';
import { ResilientDownloader } from '../../services/resilientDownloader';
import { ResilientIndexedDB, IDBConfig } from '../../services/resilientIndexedDB';
import { AudioCacheService } from './audioCacheService';

interface AyahAudioIDBRecord {
  id: string;
  reciterId: string;
  surahNumber: number;
  ayahNumber: number;
  blob: Blob;
  sizeBytes: number;
  sourceUrl: string;
  createdAt: number;
  lastAccessedAt: number;
}

interface RamUrlEntry {
  objectUrl: string;
  sizeBytes: number;
  lastAccessedAt: number;
}

const AYAH_STORE_NAME = 'ayah_audio';
const BY_LAST_ACCESSED_INDEX = 'byLastAccessed';
const MAX_RAM_OBJECT_URLS = 80;
const MAX_STORED_AYAHS = 450;
const MAX_STORED_BYTES = 90 * 1024 * 1024;
const MIN_AYAH_AUDIO_BYTES = 1200;

const AYAH_AUDIO_DB_CONFIG: IDBConfig = {
  dbName: 'QuranAyahAudioDB',
  version: 1,
  onUpgrade: (db) => {
    if (!db.objectStoreNames.contains(AYAH_STORE_NAME)) {
      const store = db.createObjectStore(AYAH_STORE_NAME, { keyPath: 'id' });
      store.createIndex(BY_LAST_ACCESSED_INDEX, 'lastAccessedAt', { unique: false });
    }
  }
};

export class AyahAudioCacheService {
  private static ramUrls = new Map<string, RamUrlEntry>();
  private static inFlightFetches = new Map<string, Promise<string | null>>();
  private static quotaCheckScheduled = false;

  static getAyahKey(reciterId: string, surahNumber: number, ayahNumber: number): string {
    return `${normalizeReciterId(reciterId)}_${surahNumber}_${ayahNumber}`;
  }

  private static notifyAyahCached(reciterId: string, surahNumber: number, ayahNumber: number, cached: boolean): void {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('quran_ayah_cache_changed', {
        detail: {
          reciterId: normalizeReciterId(reciterId),
          surahNumber,
          ayahNumber,
          cached
        }
      })
    );
  }

  private static setRamObjectUrl(key: string, blob: Blob): string {
    const existing = this.ramUrls.get(key);
    if (existing) {
      existing.lastAccessedAt = Date.now();
      return existing.objectUrl;
    }

    // Evict least-recently-used ObjectURL if RAM cache exceeds cap
    if (this.ramUrls.size >= MAX_RAM_OBJECT_URLS) {
      let oldestKey: string | null = null;
      let oldestTime = Infinity;
      for (const [k, entry] of this.ramUrls.entries()) {
        if (entry.lastAccessedAt < oldestTime) {
          oldestTime = entry.lastAccessedAt;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        const old = this.ramUrls.get(oldestKey);
        this.ramUrls.delete(oldestKey);
        if (old) {
          setTimeout(() => {
            try {
              URL.revokeObjectURL(old.objectUrl);
            } catch {}
          }, 5000);
        }
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    this.ramUrls.set(key, {
      objectUrl,
      sizeBytes: blob.size,
      lastAccessedAt: Date.now()
    });
    return objectUrl;
  }

  static getRamObjectUrlSync(reciterId: string, surahNumber: number, ayahNumber: number): string | null {
    if (!isValidAyahCoordinate(surahNumber, ayahNumber)) return null;
    const key = this.getAyahKey(reciterId, surahNumber, ayahNumber);
    const entry = this.ramUrls.get(key);
    if (!entry) return null;
    entry.lastAccessedAt = Date.now();
    return entry.objectUrl;
  }

  /**
   * Read an already-cached individual ayah MP3 from RAM or IndexedDB (0ms network latency).
   */
  static async getCachedAyahObjectUrl(
    reciterId: string,
    surahNumber: number,
    ayahNumber: number
  ): Promise<string | null> {
    if (!isValidAyahCoordinate(surahNumber, ayahNumber)) return null;
    const norm = normalizeReciterId(reciterId);
    const key = this.getAyahKey(norm, surahNumber, ayahNumber);

    const ramHit = this.getRamObjectUrlSync(norm, surahNumber, ayahNumber);
    if (ramHit) return ramHit;

    try {
      const record = await ResilientIndexedDB.executeRead<AyahAudioIDBRecord | undefined>(
        AYAH_AUDIO_DB_CONFIG,
        AYAH_STORE_NAME,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.get(key);
            req.onsuccess = () => resolve(req.result as AyahAudioIDBRecord | undefined);
            req.onerror = () => reject(req.error);
          })
      );

      if (!record || !record.blob || record.blob.size < MIN_AYAH_AUDIO_BYTES) {
        return null;
      }

      const valid = await ResilientDownloader.isValidAudioBlob(record.blob, MIN_AYAH_AUDIO_BYTES);
      if (!valid) {
        await this.deleteCachedAyah(norm, surahNumber, ayahNumber);
        return null;
      }

      const objectUrl = this.setRamObjectUrl(key, record.blob);

      // Update LRU access timestamp asynchronously without slowing playback
      const now = Date.now();
      if (now - (record.lastAccessedAt || 0) > 60_000) {
        ResilientIndexedDB.executeWrite(
          AYAH_AUDIO_DB_CONFIG,
          AYAH_STORE_NAME,
          async (_tx, stores) => {
            stores[AYAH_STORE_NAME].put({ ...record, lastAccessedAt: now });
          }
        ).catch(() => {});
      }

      return objectUrl;
    } catch {
      return null;
    }
  }

  static async isAyahCachedLocally(
    reciterId: string,
    surahNumber?: number,
    ayahNumber?: number
  ): Promise<boolean> {
    if (!surahNumber) return false;
    const norm = normalizeReciterId(reciterId);

    if (ayahNumber && isValidAyahCoordinate(surahNumber, ayahNumber)) {
      const key = this.getAyahKey(norm, surahNumber, ayahNumber);
      if (this.ramUrls.has(key)) return true;

      try {
        const record = await ResilientIndexedDB.executeRead<AyahAudioIDBRecord | undefined>(
          AYAH_AUDIO_DB_CONFIG,
          AYAH_STORE_NAME,
          (store) =>
            new Promise((resolve, reject) => {
              const req = store.get(key);
              req.onsuccess = () => resolve(req.result as AyahAudioIDBRecord | undefined);
              req.onerror = () => reject(req.error);
            })
        );
        if (record && record.blob && record.blob.size >= MIN_AYAH_AUDIO_BYTES) {
          return true;
        }
      } catch {}
    }

    try {
      const surahStatus = await AudioCacheService.getFullSurahOfflineStatus(norm, surahNumber);
      return surahStatus.isDownloaded;
    } catch {
      return false;
    }
  }

  /**
   * Batch lookup for lists (Bookmarks / Search Results) returning set of cached `${surah}_${ayah}` keys.
   */
  static async getCachedCoordinatesSet(
    reciterId: string,
    items: Array<{ surahNumber?: number; ayahNumber?: number }>
  ): Promise<Set<string>> {
    const cached = new Set<string>();
    if (!items || items.length === 0) return cached;
    const norm = normalizeReciterId(reciterId);

    let allAyahKeys = new Set<string>();
    try {
      const keys = await ResilientIndexedDB.executeRead<IDBValidKey[]>(
        AYAH_AUDIO_DB_CONFIG,
        AYAH_STORE_NAME,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.getAllKeys();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
          })
      );
      for (const k of keys) {
        if (typeof k === 'string') allAyahKeys.add(k);
      }
    } catch {}

    let downloadedSurahs = new Set<number>();
    try {
      downloadedSurahs = await AudioCacheService.getDownloadedFullSurahNumbers(norm);
    } catch {}

    for (const item of items) {
      const s = item.surahNumber;
      const a = item.ayahNumber;
      if (!s || !a) continue;
      const fullKey = this.getAyahKey(norm, s, a);
      if (this.ramUrls.has(fullKey) || allAyahKeys.has(fullKey) || downloadedSurahs.has(s)) {
        cached.add(`${s}_${a}`);
      }
    }
    return cached;
  }

  /**
   * Deduplicated single-flight fetch & persistent IndexedDB save for an individual ayah MP3.
   * Multiple simultaneous callers for the same (reciterId, surah, ayah) await the exact same request.
   */
  static async fetchAndCacheAyah(
    reciterId: string,
    surahNumber: number,
    ayahNumber: number,
    timeoutMs: number = 6500
  ): Promise<string | null> {
    if (!isValidAyahCoordinate(surahNumber, ayahNumber)) return null;
    const norm = normalizeReciterId(reciterId);
    const key = this.getAyahKey(norm, surahNumber, ayahNumber);

    // 1. Local cache check first (RAM + IndexedDB)
    const cachedUrl = await this.getCachedAyahObjectUrl(norm, surahNumber, ayahNumber);
    if (cachedUrl) return cachedUrl;

    // 2. Deduplicate concurrent fetches for the same verse
    const existingJob = this.inFlightFetches.get(key);
    if (existingJob) {
      return existingJob;
    }

    if (!hasPerAyahAudioSupport(norm)) {
      return null;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }

    const job = (async (): Promise<string | null> => {
      try {
        const primaryUrl = getPerAyahAudioUrl(norm, surahNumber, ayahNumber);
        const fallbackUrl = getPerAyahAudioFallbackUrl(norm, surahNumber, ayahNumber);
        const candidates = [primaryUrl, fallbackUrl].filter(
          (u, idx, arr) => Boolean(u) && u.includes('everyayah.com') && arr.indexOf(u) === idx
        );

        let downloadedBlob: Blob | null = null;
        let usedUrl = '';

        for (const url of candidates) {
          const blob = await ResilientDownloader.fetchAudioBlob(url, {
            retries: 1,
            timeoutMs,
            minBytes: MIN_AYAH_AUDIO_BYTES
          }).catch(() => null);

          if (blob) {
            downloadedBlob = blob;
            usedUrl = url;
            break;
          }
        }

        if (!downloadedBlob) {
          return null;
        }

        const now = Date.now();
        const record: AyahAudioIDBRecord = {
          id: key,
          reciterId: norm,
          surahNumber,
          ayahNumber,
          blob: downloadedBlob,
          sizeBytes: downloadedBlob.size,
          sourceUrl: usedUrl,
          createdAt: now,
          lastAccessedAt: now
        };

        await ResilientIndexedDB.executeWrite(
          AYAH_AUDIO_DB_CONFIG,
          AYAH_STORE_NAME,
          async (_tx, stores) => {
            stores[AYAH_STORE_NAME].put(record);
          }
        ).catch(() => {});

        const objectUrl = this.setRamObjectUrl(key, downloadedBlob);
        this.notifyAyahCached(norm, surahNumber, ayahNumber, true);
        this.scheduleQuotaCleanup();
        return objectUrl;
      } finally {
        this.inFlightFetches.delete(key);
      }
    })();

    this.inFlightFetches.set(key, job);
    return job;
  }

  /**
   * Smart deduplicated pre-warming for visible search results / bookmarks.
   * Deduplicates identical verses, skips already cached verses, and respects data-saver settings.
   */
  static async prewarmVerses(
    reciterId: string,
    verses: Array<{ surahNumber?: number; ayahNumber?: number }>,
    maxCount: number = 3
  ): Promise<void> {
    if (typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const conn = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    if (conn?.saveData || conn?.effectiveType === 'slow-2g') return;

    const norm = normalizeReciterId(reciterId);
    if (!hasPerAyahAudioSupport(norm)) return;

    // Deduplicate identical (surahNumber, ayahNumber) entries cleanly
    const seen = new Set<string>();
    const uniqueTargets: Array<{ surahNumber: number; ayahNumber: number }> = [];

    for (const v of verses) {
      if (!v.surahNumber || !v.ayahNumber) continue;
      if (!isValidAyahCoordinate(v.surahNumber, v.ayahNumber)) continue;
      const coordKey = `${v.surahNumber}_${v.ayahNumber}`;
      if (seen.has(coordKey)) continue;
      seen.add(coordKey);
      uniqueTargets.push({ surahNumber: v.surahNumber, ayahNumber: v.ayahNumber });
    }

    if (uniqueTargets.length === 0) return;

    const cachedSet = await this.getCachedCoordinatesSet(norm, uniqueTargets);
    const toWarm = uniqueTargets
      .filter((t) => !cachedSet.has(`${t.surahNumber}_${t.ayahNumber}`))
      .slice(0, maxCount);

    if (toWarm.length === 0) return;

    // Low-impact concurrency = 2
    let idx = 0;
    const workers = Array.from({ length: Math.min(2, toWarm.length) }, async () => {
      while (idx < toWarm.length) {
        const target = toWarm[idx++];
        await this.fetchAndCacheAyah(norm, target.surahNumber, target.ayahNumber, 6000).catch(() => null);
      }
    });
    await Promise.all(workers);
  }

  static async deleteCachedAyah(reciterId: string, surahNumber: number, ayahNumber: number): Promise<void> {
    const norm = normalizeReciterId(reciterId);
    const key = this.getAyahKey(norm, surahNumber, ayahNumber);
    const ramEntry = this.ramUrls.get(key);
    if (ramEntry) {
      this.ramUrls.delete(key);
      setTimeout(() => {
        try {
          URL.revokeObjectURL(ramEntry.objectUrl);
        } catch {}
      }, 2000);
    }
    try {
      await ResilientIndexedDB.executeWrite(
        AYAH_AUDIO_DB_CONFIG,
        AYAH_STORE_NAME,
        async (_tx, stores) => {
          stores[AYAH_STORE_NAME].delete(key);
        }
      );
      this.notifyAyahCached(norm, surahNumber, ayahNumber, false);
    } catch {}
  }

  private static scheduleQuotaCleanup(): void {
    if (this.quotaCheckScheduled) return;
    this.quotaCheckScheduled = true;
    setTimeout(() => {
      this.quotaCheckScheduled = false;
      this.enforceQuota().catch(() => {});
    }, 4000);
  }

  private static async enforceQuota(): Promise<void> {
    try {
      const allRecords = await ResilientIndexedDB.executeRead<AyahAudioIDBRecord[]>(
        AYAH_AUDIO_DB_CONFIG,
        AYAH_STORE_NAME,
        (store) =>
          new Promise((resolve, reject) => {
            const req = store.getAll();
            req.onsuccess = () => resolve((req.result || []) as AyahAudioIDBRecord[]);
            req.onerror = () => reject(req.error);
          })
      );

      if (!allRecords || allRecords.length === 0) return;
      let totalBytes = allRecords.reduce((sum, r) => sum + (r.sizeBytes || r.blob?.size || 0), 0);
      if (allRecords.length <= MAX_STORED_AYAHS && totalBytes <= MAX_STORED_BYTES) {
        return;
      }

      // Evict oldest accessed items first
      const sorted = [...allRecords].sort((a, b) => (a.lastAccessedAt || 0) - (b.lastAccessedAt || 0));
      const idsToDelete: string[] = [];
      let remainingCount = sorted.length;

      for (const rec of sorted) {
        if (remainingCount <= MAX_STORED_AYAHS * 0.85 && totalBytes <= MAX_STORED_BYTES * 0.85) {
          break;
        }
        idsToDelete.push(rec.id);
        remainingCount--;
        totalBytes -= rec.sizeBytes || rec.blob?.size || 0;
      }

      if (idsToDelete.length > 0) {
        await ResilientIndexedDB.executeWrite(
          AYAH_AUDIO_DB_CONFIG,
          AYAH_STORE_NAME,
          async (_tx, stores) => {
            for (const id of idsToDelete) {
              stores[AYAH_STORE_NAME].delete(id);
            }
          }
        );
      }
    } catch {}
  }
}
