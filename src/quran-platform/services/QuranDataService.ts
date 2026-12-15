// Service to fetch Quran data from Alquran.cloud API or local Cache Storage (Fully Offline-First)
import { SURAHS_STATIC_LIST, JUZS_META_STATIC } from '../data/surahsData';

const API_BASE = 'https://api.alquran.cloud/v1';
const TEXT_CACHE_NAME = 'quran-text-api-v1';
const TAFSIR_CACHE_NAME = 'quran-tafsirs-api-v1';

export interface TextCacheProgress {
  total: number;
  completed: number;
  percentage: number;
  status: 'idle' | 'downloading' | 'paused' | 'completed' | 'error';
  error?: string;
}

export interface TafsirScholarConfig {
  id: string;
  name: string;
  author: string;
  mode: 'bulk' | 'surah_cdn';
  cdnSlug?: string;
  quranComId?: number;
}

export const TAFSIR_DOWNLOAD_CATALOG: TafsirScholarConfig[] = [
  { id: 'ar.muyassar', name: 'التفسير الميسر', author: 'مجمع الملك فهد', mode: 'bulk' },
  { id: 'ar.saadi', name: 'تفسير السعدي', author: 'الشيخ عبد الرحمن السعدي', mode: 'surah_cdn', cdnSlug: 'ar-tafseer-al-saddi', quranComId: 91 },
  { id: 'ar.ibnkathir', name: 'تفسير ابن كثير', author: 'الحافظ ابن كثير', mode: 'surah_cdn', cdnSlug: 'ar-tafsir-ibn-kathir', quranComId: 14 },
  { id: 'ar.qurtubi', name: 'تفسير القرطبي', author: 'الإمام القرطبي', mode: 'bulk' },
  { id: 'ar.tabari', name: 'تفسير الطبري', author: 'الإمام الطبري', mode: 'surah_cdn', cdnSlug: 'ar-tafsir-al-tabari', quranComId: 15 },
  { id: 'ar.baghawi', name: 'تفسير البغوي', author: 'الإمام البغوي', mode: 'bulk' },
  { id: 'ar.waseet', name: 'التفسير الوسيط', author: 'د. محمد سيد طنطاوي', mode: 'bulk' },
  { id: 'ar.jalalayn', name: 'تفسير الجلالين', author: 'المحلي والسيوطي', mode: 'bulk' },
  { id: 'ar.miqbas', name: 'تنوير المقباس (ابن عباس)', author: 'منسوب لابن عباس', mode: 'bulk' },
  { id: 'en.asad', name: 'الترجمة الإنجليزية', author: 'Muhammad Asad', mode: 'bulk' },
  { id: 'en.transliteration', name: 'النطق اللاتيني', author: 'Transliteration', mode: 'bulk' }
];

export interface TafsirScholarProgress {
  id: string;
  name: string;
  author: string;
  completedSurahs: number;
  totalSurahs: number;
  status: 'pending' | 'downloading' | 'completed' | 'error';
}

export interface TafsirCacheProgress {
  total: number;
  completed: number;
  percentage: number;
  completedScholars: number;
  totalScholars: number;
  currentScholarName: string;
  status: 'idle' | 'downloading' | 'paused' | 'completed' | 'error';
  scholars: TafsirScholarProgress[];
  error?: string;
}

export interface MushafCacheStatus {
  isCached: boolean;
  isExplicitlyCached: boolean;
  isBundledReady: boolean;
  count: number;
  total: number;
}

export interface TafsirsCacheStatus {
  isCached: boolean;
  completedSurahs: number;
  totalSurahs: number;
  completedScholars: number;
  totalScholars: number;
  scholars: TafsirScholarProgress[];
}

export class QuranDataService {
  // Static instant data for 0ms initial load
  private static surahsListCache: any[] | null = SURAHS_STATIC_LIST;
  private static pageCache: Record<number, any> = {};
  private static pendingPageRequests: Record<number, Promise<any>> = {};
  private static metaCache: any = { juzs: JUZS_META_STATIC };

  // In-app bundled Uthmani Quran store (loaded from /data/quran-uthmani.json)
  private static bundledLoaded = false;
  private static bundledLoadPromise: Promise<boolean> | null = null;
  private static bundledFullPayload: any = null;
  private static bundledSurahsByNumber: Record<number, any> = {};
  private static bundledSurahsArray: any[] = [];
  private static bundledPagesByNumber: Record<number, any> = {};

  /**
   * Single-flight loader for the built-in bundled Quran JSON (/data/quran-uthmani.json).
   * Ensures 100% offline reading, navigation, and full-text search from first launch.
   */
  private static async ensureBundledQuranLoaded(): Promise<boolean> {
    if (this.bundledLoaded) return true;
    if (this.bundledLoadPromise) return this.bundledLoadPromise;

    this.bundledLoadPromise = (async () => {
      try {
        const baseUrl = (typeof import.meta !== 'undefined' && (import.meta as any).env?.BASE_URL) || '/';
        const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const candidates = [`${normalizedBase}data/quran-uthmani.json`, './data/quran-uthmani.json', '/data/quran-uthmani.json'];

        let json: any = null;
        for (const url of candidates) {
          try {
            const res = await fetch(url);
            if (res.ok) {
              json = await res.json();
              if (json?.data?.surahs && Array.isArray(json.data.surahs)) {
                break;
              }
            }
          } catch {
            // try next candidate
          }
        }

        if (!json?.data?.surahs || !Array.isArray(json.data.surahs)) {
          return false;
        }

        this.bundledFullPayload = json;
        const edition = json.data.edition || {
          identifier: 'quran-uthmani',
          language: 'ar',
          name: 'القرآن الكريم بالرسم العثماني'
        };

        const pageMap: Record<number, any[]> = {};
        const surahMetaByNumber: Record<number, any> = {};
        const surahsArr: any[] = [];

        for (const s of json.data.surahs) {
          this.bundledSurahsByNumber[s.number] = s;
          surahsArr.push(s);

          const surahMeta = {
            number: s.number,
            name: s.name,
            englishName: s.englishName,
            englishNameTranslation: s.englishNameTranslation,
            revelationType: s.revelationType,
            numberOfAyahs: s.ayahs?.length || s.numberOfAyahs || 0
          };
          surahMetaByNumber[s.number] = surahMeta;

          if (Array.isArray(s.ayahs)) {
            for (const a of s.ayahs) {
              const p = a.page;
              if (p) {
                if (!pageMap[p]) pageMap[p] = [];
                pageMap[p].push({
                  ...a,
                  surah: surahMeta
                });
              }
            }
          }
        }

        this.bundledSurahsArray = surahsArr;

        for (let p = 1; p <= 604; p++) {
          const pageAyahs = pageMap[p] || [];
          const pageSurahsObj: Record<string, any> = {};
          for (const a of pageAyahs) {
            if (a.surah) {
              pageSurahsObj[a.surah.number] = a.surah;
            }
          }
          const pageData = {
            number: p,
            ayahs: pageAyahs,
            surahs: pageSurahsObj,
            edition
          };
          this.bundledPagesByNumber[p] = pageData;
          this.pageCache[p] = pageData;
        }

        this.bundledLoaded = true;
        return true;
      } catch (err) {
        console.warn('Could not load bundled quran-uthmani.json, using cache/network fallback:', err);
        return false;
      } finally {
        if (!this.bundledLoaded) {
          this.bundledLoadPromise = null;
        }
      }
    })();

    return this.bundledLoadPromise;
  }

  static getCachedPageSync(pageNumber: number): any | null {
    return this.pageCache[pageNumber] || this.bundledPagesByNumber[pageNumber] || null;
  }

  static getCachedSurahSync(surahNumber: number): any | null {
    return this.bundledSurahsByNumber[surahNumber] || null;
  }

  static warmUpBundledQuran(): Promise<boolean> {
    return this.ensureBundledQuranLoaded();
  }

  static async getAllSurahsWithAyahs(): Promise<any[]> {
    const loaded = await this.ensureBundledQuranLoaded();
    if (loaded && this.bundledSurahsArray.length === 114) {
      return this.bundledSurahsArray;
    }

    const result: any[] = [];
    for (let i = 1; i <= 114; i++) {
      const s = await this.getSurah(i);
      if (s) result.push(s);
    }
    return result;
  }

  private static async matchAcrossOfflineCaches(url: string): Promise<Response | undefined> {
    if (typeof window === 'undefined' || !('caches' in window)) return undefined;
    try {
      const tafsirCache = await caches.open(TAFSIR_CACHE_NAME);
      const tafsirHit = await tafsirCache.match(url);
      if (tafsirHit) return tafsirHit;
    } catch {}
    try {
      const textCache = await caches.open(TEXT_CACHE_NAME);
      const textHit = await textCache.match(url);
      if (textHit) return textHit;
    } catch {}
    return undefined;
  }

  /**
   * Helper to perform a cached fetch
   */
  private static async cachedFetch(url: string, targetCacheName: string = TEXT_CACHE_NAME): Promise<any> {
    try {
      // 1. Check both offline caches first for instant 0ms lookup
      const cachedResponse = await this.matchAcrossOfflineCaches(url);
      if (cachedResponse) {
        return await cachedResponse.json();
      }

      // 2. Fetch from Network if not in Cache
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP Error: ${res.status}`);

      if ('caches' in window && res.status === 200) {
        const cache = await caches.open(targetCacheName);
        await cache.put(url, res.clone());
      }

      return await res.json();
    } catch (error) {
      console.warn(`Fetch failed for ${url}, attempting offline-only cache fallback:`, error);
      const cachedResponse = await this.matchAcrossOfflineCaches(url);
      if (cachedResponse) {
        return await cachedResponse.json();
      }
      throw error;
    }
  }

  static async getSurahsList() {
    if (this.surahsListCache) return this.surahsListCache;
    
    try {
      const data = await this.cachedFetch(`${API_BASE}/surah`);
      if (data && data.code === 200) {
        this.surahsListCache = data.data;
        return data.data;
      }
      throw new Error('Failed to fetch surahs list');
    } catch (error) {
      console.error('Error fetching surahs list:', error);
      return [];
    }
  }

  static async getMeta() {
    if (this.metaCache) return this.metaCache;
    
    try {
      const data = await this.cachedFetch(`${API_BASE}/meta`);
      if (data && data.code === 200) {
        this.metaCache = data.data;
        return data.data;
      }
      throw new Error('Failed to fetch meta');
    } catch (error) {
      console.error('Error fetching meta:', error);
      return null;
    }
  }

  static async getPage(pageNumber: number) {
    if (this.pageCache[pageNumber]) return this.pageCache[pageNumber];
    if (this.bundledPagesByNumber[pageNumber]) {
      this.pageCache[pageNumber] = this.bundledPagesByNumber[pageNumber];
      return this.bundledPagesByNumber[pageNumber];
    }
    if (this.pendingPageRequests[pageNumber]) return this.pendingPageRequests[pageNumber];

    const requestPromise = (async () => {
      try {
        const bundledOk = await this.ensureBundledQuranLoaded();
        if (bundledOk && this.bundledPagesByNumber[pageNumber]) {
          this.pageCache[pageNumber] = this.bundledPagesByNumber[pageNumber];
          return this.bundledPagesByNumber[pageNumber];
        }

        const data = await this.cachedFetch(`${API_BASE}/page/${pageNumber}/quran-uthmani`);
        if (data && data.code === 200) {
          this.pageCache[pageNumber] = data.data;
          return data.data;
        }
        throw new Error(`Failed to fetch page ${pageNumber}`);
      } catch (error) {
        console.error(`Error fetching page ${pageNumber}:`, error);
        return null;
      } finally {
        delete this.pendingPageRequests[pageNumber];
      }
    })();

    this.pendingPageRequests[pageNumber] = requestPromise;
    return requestPromise;
  }

  static prefetchPage(pageNumber: number) {
    if (pageNumber < 1 || pageNumber > 604) return;
    if (this.pageCache[pageNumber] || this.bundledPagesByNumber[pageNumber] || this.pendingPageRequests[pageNumber]) return;
    this.getPage(pageNumber).catch(() => {});
  }

  static async getSurah(surahNumber: number) {
    if (this.bundledSurahsByNumber[surahNumber]) {
      return this.bundledSurahsByNumber[surahNumber];
    }
    try {
      const bundledOk = await this.ensureBundledQuranLoaded();
      if (bundledOk && this.bundledSurahsByNumber[surahNumber]) {
        return this.bundledSurahsByNumber[surahNumber];
      }

      const data = await this.cachedFetch(`${API_BASE}/surah/${surahNumber}/quran-uthmani`);
      if (data && data.code === 200) {
        return data.data;
      }
      throw new Error(`Failed to fetch surah ${surahNumber}`);
    } catch (error) {
      console.error(`Error fetching surah ${surahNumber}:`, error);
      return null;
    }
  }

  private static stripHtmlTags(rawText: string): string {
    return String(rawText || '')
      .replace(/<br\s*[\/]?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .trim();
  }

  static async getTafsir(surahNumber: number, ayahNumberInSurah: number, tafsirId: string = 'ar.muyassar') {
    try {
      // 0. Fast-path when requesting Uthmani Quran text for the Ayah
      if (tafsirId === 'quran-uthmani') {
        const surah = await this.getSurah(surahNumber);
        if (surah?.ayahs) {
          const ayahObj = surah.ayahs.find((a: any) => a.numberInSurah === ayahNumberInSurah) || surah.ayahs[ayahNumberInSurah - 1];
          if (ayahObj) {
            return {
              ...ayahObj,
              surah: {
                number: surah.number,
                name: surah.name,
                englishName: surah.englishName,
                englishNameTranslation: surah.englishNameTranslation,
                revelationType: surah.revelationType,
                numberOfAyahs: surah.numberOfAyahs || surah.ayahs.length
              },
              edition: { identifier: 'quran-uthmani', name: 'القرآن الكريم بالرسم العثماني' }
            };
          }
        }
      }

      const surahCacheUrl = `${API_BASE}/surah/${surahNumber}/${tafsirId}`;

      // 1. Check pre-cached whole-surah entry in offline Cache Storage FIRST (covers all 11 scholars offline!)
      const cachedSurahRes = await this.matchAcrossOfflineCaches(surahCacheUrl);
      if (cachedSurahRes) {
        try {
          const surahData = await cachedSurahRes.json();
          if (surahData && surahData.code === 200 && surahData.data?.ayahs) {
            const s = surahData.data;
            const ayahs: any[] = s.ayahs;
            let ayahObj =
              ayahs.find((a: any) => a.numberInSurah === ayahNumberInSurah) ||
              ayahs.find((a: any) => a.ayah === ayahNumberInSurah);

            // Handle scholars like Al-Saadi that occasionally combine two consecutive verses
            if (!ayahObj && typeof navigator !== 'undefined' && !navigator.onLine) {
              const nearby = ayahs.filter((a: any) => (a.numberInSurah || a.ayah || 0) <= ayahNumberInSurah);
              ayahObj = nearby[nearby.length - 1];
            }

            if (ayahObj?.text) {
              return {
                number: ayahObj.number || ayahNumberInSurah,
                text: ayahObj.text,
                numberInSurah: ayahNumberInSurah,
                juz: ayahObj.juz,
                manzil: ayahObj.manzil,
                page: ayahObj.page,
                ruku: ayahObj.ruku,
                hizbQuarter: ayahObj.hizbQuarter,
                sajda: ayahObj.sajda,
                surah: {
                  number: s.number || surahNumber,
                  name: s.name || SURAHS_STATIC_LIST.find((item) => item.number === surahNumber)?.name || `سورة ${surahNumber}`,
                  englishName: s.englishName,
                  englishNameTranslation: s.englishNameTranslation,
                  revelationType: s.revelationType,
                  numberOfAyahs: s.numberOfAyahs || ayahs.length
                },
                edition: s.edition || { identifier: tafsirId, name: tafsirId }
              };
            }
          }
        } catch {}
      }

      // 2. Quran.com specific rich tafsirs (Ibn Kathir, Al-Saadi, Al-Tabari, etc.) when online or cached by ayah
      const QURAN_COM_TAFSIR_MAP: Record<string, number> = {
        'ar.saadi': 91,
        'ar.ibnkathir': 14,
        'ar.tabari': 15,
        'ar.qurtubi_qc': 90,
        'ar.baghawi_qc': 94,
        'ar.waseet_qc': 93
      };

      if (QURAN_COM_TAFSIR_MAP[tafsirId]) {
        const resourceId = QURAN_COM_TAFSIR_MAP[tafsirId];
        const qcUrl = `https://api.quran.com/api/v4/tafsirs/${resourceId}/by_ayah/${surahNumber}:${ayahNumberInSurah}`;
        try {
          const qcData = await this.cachedFetch(qcUrl, TAFSIR_CACHE_NAME);
          if (qcData && qcData.tafsir && qcData.tafsir.text) {
            const rawText = qcData.tafsir.text;
            const cleanText = this.stripHtmlTags(rawText);

            return {
              number: ayahNumberInSurah,
              text: cleanText,
              rawHtml: rawText,
              numberInSurah: ayahNumberInSurah,
              surah: {
                number: surahNumber,
                name: SURAHS_STATIC_LIST.find(s => s.number === surahNumber)?.name || `سورة ${surahNumber}`
              },
              edition: {
                identifier: tafsirId,
                name: qcData.tafsir.resource_name || tafsirId
              }
            };
          }
        } catch (qcErr) {
          console.warn(`Quran.com tafsir fetch failed for ${tafsirId}, checking fallback...`, qcErr);
        }
      }

      // 3. Try AlQuran.cloud surah endpoint (cached into TAFSIR_CACHE_NAME)
      try {
        const surahData = await this.cachedFetch(surahCacheUrl, TAFSIR_CACHE_NAME);
        if (surahData && surahData.code === 200 && surahData.data) {
          const s = surahData.data;
          const ayahObj = s.ayahs?.find((a: any) => a.numberInSurah === ayahNumberInSurah) || s.ayahs?.[ayahNumberInSurah - 1];
          if (ayahObj) {
            return {
              number: ayahObj.number,
              text: ayahObj.text,
              numberInSurah: ayahObj.numberInSurah,
              juz: ayahObj.juz,
              manzil: ayahObj.manzil,
              page: ayahObj.page,
              ruku: ayahObj.ruku,
              hizbQuarter: ayahObj.hizbQuarter,
              sajda: ayahObj.sajda,
              surah: {
                number: s.number,
                name: s.name,
                englishName: s.englishName,
                englishNameTranslation: s.englishNameTranslation,
                revelationType: s.revelationType,
                numberOfAyahs: s.numberOfAyahs
              },
              edition: s.edition
            };
          }
        }
      } catch {}

      // 4. Individual ayah endpoint
      try {
        const data = await this.cachedFetch(`${API_BASE}/ayah/${surahNumber}:${ayahNumberInSurah}/${tafsirId}`, TAFSIR_CACHE_NAME);
        if (data && data.code === 200) {
          return data.data;
        }
      } catch (e) {
        console.warn(`Individual ayah fetch failed for ${surahNumber}:${ayahNumberInSurah}/${tafsirId}`);
      }

      // 5. Fallback to Al-Muyassar pre-cached surah if requested tafsir isn't cached offline
      if (tafsirId !== 'ar.muyassar') {
        const fallbackSurah = await this.cachedFetch(`${API_BASE}/surah/${surahNumber}/ar.muyassar`, TAFSIR_CACHE_NAME);
        if (fallbackSurah && fallbackSurah.code === 200 && fallbackSurah.data) {
          const s = fallbackSurah.data;
          const ayahObj = s.ayahs?.find((a: any) => a.numberInSurah === ayahNumberInSurah) || s.ayahs?.[ayahNumberInSurah - 1];
          if (ayahObj) {
            return {
              number: ayahObj.number,
              text: `[التفسير الميسر]: ${ayahObj.text}`,
              numberInSurah: ayahObj.numberInSurah,
              surah: { number: s.number, name: s.name },
              edition: { identifier: 'ar.muyassar', name: 'التفسير الميسر (تلقائي)' }
            };
          }
        }
      }

      throw new Error('Failed to fetch tafsir from all available sources');
    } catch (error) {
      console.error('Error fetching tafsir:', error);
      return null;
    }
  }

  /**
   * Independent status check for Mushaf Quran text (114 surahs + 604 pages + 2 meta = 720)
   */
  static async checkMushafCacheStatus(): Promise<MushafCacheStatus> {
    const total = 720;
    try {
      await this.ensureBundledQuranLoaded();
      let explicitCount = 0;

      if ('caches' in window) {
        const cache = await caches.open(TEXT_CACHE_NAME);
        const keys = await cache.keys();
        for (const k of keys) {
          const u = k.url;
          if (
            u.includes('/quran-uthmani') ||
            u.endsWith('/surah') ||
            u.endsWith('/meta')
          ) {
            explicitCount++;
          }
        }
      }

      const isExplicitlyCached = explicitCount >= total - 5;
      const effectiveCount = isExplicitlyCached
        ? total
        : Math.max(explicitCount, this.bundledLoaded ? total : 0);

      return {
        isCached: this.bundledLoaded || isExplicitlyCached,
        isExplicitlyCached,
        isBundledReady: this.bundledLoaded,
        count: Math.min(effectiveCount, total),
        total
      };
    } catch {
      return {
        isCached: this.bundledLoaded,
        isExplicitlyCached: false,
        isBundledReady: this.bundledLoaded,
        count: this.bundledLoaded ? total : 0,
        total
      };
    }
  }

  /**
   * Independent detailed status check across ALL 11 Tafsirs & Translations (11 x 114 = 1,254 surahs)
   */
  static async checkTafsirsCacheStatus(): Promise<TafsirsCacheStatus> {
    const totalScholars = TAFSIR_DOWNLOAD_CATALOG.length;
    const totalSurahs = totalScholars * 114;

    const emptyScholars: TafsirScholarProgress[] = TAFSIR_DOWNLOAD_CATALOG.map((c) => ({
      id: c.id,
      name: c.name,
      author: c.author,
      completedSurahs: 0,
      totalSurahs: 114,
      status: 'pending'
    }));

    if (typeof window === 'undefined' || !('caches' in window)) {
      return {
        isCached: false,
        completedSurahs: 0,
        totalSurahs,
        completedScholars: 0,
        totalScholars,
        scholars: emptyScholars
      };
    }

    try {
      const [tafsirCache, textCache] = await Promise.all([
        caches.open(TAFSIR_CACHE_NAME),
        caches.open(TEXT_CACHE_NAME)
      ]);
      const [tafsirKeys, textKeys] = await Promise.all([
        tafsirCache.keys(),
        textCache.keys()
      ]);

      const surahSets = new Map<string, Set<number>>();
      for (const c of TAFSIR_DOWNLOAD_CATALOG) {
        surahSets.set(c.id, new Set<number>());
      }

      const scanKeys = (keys: readonly Request[]) => {
        for (const req of keys) {
          const url = req.url;
          const marker = `${API_BASE}/surah/`;
          const idx = url.indexOf(marker);
          if (idx === -1) continue;
          const rest = url.slice(idx + marker.length);
          const slashIdx = rest.indexOf('/');
          if (slashIdx <= 0) continue;
          const surahNum = parseInt(rest.slice(0, slashIdx), 10);
          const editionId = rest.slice(slashIdx + 1);
          if (surahNum >= 1 && surahNum <= 114 && surahSets.has(editionId)) {
            surahSets.get(editionId)!.add(surahNum);
          }
        }
      };

      scanKeys(tafsirKeys);
      scanKeys(textKeys);

      let completedSurahs = 0;
      let completedScholars = 0;

      const scholars: TafsirScholarProgress[] = TAFSIR_DOWNLOAD_CATALOG.map((c) => {
        const count = surahSets.get(c.id)?.size || 0;
        completedSurahs += count;
        const done = count >= 114;
        if (done) completedScholars++;
        return {
          id: c.id,
          name: c.name,
          author: c.author,
          completedSurahs: Math.min(114, count),
          totalSurahs: 114,
          status: done ? 'completed' : 'pending'
        };
      });

      return {
        isCached: completedScholars === totalScholars,
        completedSurahs,
        totalSurahs,
        completedScholars,
        totalScholars,
        scholars
      };
    } catch {
      return {
        isCached: false,
        completedSurahs: 0,
        totalSurahs,
        completedScholars: 0,
        totalScholars,
        scholars: emptyScholars
      };
    }
  }

  /**
   * Combined summary used by QuranIndex badge (Mushaf + Tafsirs)
   */
  static async checkFullCacheStatus(): Promise<{ isCached: boolean; count: number; total: number }> {
    const [mushaf, tafsirs] = await Promise.all([
      this.checkMushafCacheStatus(),
      this.checkTafsirsCacheStatus()
    ]);
    const total = mushaf.total + tafsirs.totalSurahs;
    const count = mushaf.count + tafsirs.completedSurahs;
    return {
      isCached: mushaf.isCached && tafsirs.isCached,
      count,
      total
    };
  }

  private static isNetworkOnline(): boolean {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
    try {
      const bridge = (window as any)?.AnisBackgroundDownload;
      if (bridge && typeof bridge.isNetworkAvailable === 'function') {
        return Boolean(bridge.isNetworkAvailable());
      }
    } catch {
      // Ignore bridge errors
    }
    return true;
  }

  /**
   * Helper to fetch JSON payload with retries and timeout
   */
  private static async fetchJsonWithRetry(url: string, signal?: AbortSignal, retries = 3, timeoutMs = 20000): Promise<any> {
    let lastError: any = null;
    for (let attempt = 1; attempt <= retries; attempt++) {
      if (signal?.aborted) throw new Error('Aborted');
      if (!this.isNetworkOnline()) {
        const offlineErr = new Error('NETWORK_OFFLINE');
        offlineErr.name = 'NetworkOfflineError';
        throw offlineErr;
      }

      const controller = new AbortController();
      const timerId = setTimeout(() => controller.abort(), timeoutMs);
      const abortHandler = () => controller.abort();
      if (signal) signal.addEventListener('abort', abortHandler, { once: true });

      try {
        const res = await fetch(url, { signal: controller.signal, cache: 'no-cache' });
        clearTimeout(timerId);
        if (signal) signal.removeEventListener('abort', abortHandler);

        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (json && (json.code === 200 || json.data || Array.isArray(json) || Array.isArray(json.tafsirs))) {
          return json;
        }
        throw new Error(`Invalid JSON response`);
      } catch (err: any) {
        clearTimeout(timerId);
        if (signal) signal.removeEventListener('abort', abortHandler);
        if (err.name === 'AbortError' || signal?.aborted) {
          if (signal?.aborted) throw err;
          lastError = new Error('انتهت مهلة الاتصال بالخادم');
        } else {
          lastError = err;
        }
        if (!this.isNetworkOnline()) {
          const offlineErr = new Error('NETWORK_OFFLINE');
          offlineErr.name = 'NetworkOfflineError';
          throw offlineErr;
        }
        if (attempt < retries) {
          await new Promise<void>((resolve) => {
            const delayTimer = setTimeout(resolve, 350 * attempt);
            const onAbort = () => {
              clearTimeout(delayTimer);
              resolve();
            };
            signal?.addEventListener('abort', onAbort, { once: true });
          });
        }
      }
    }
    throw lastError || new Error(`Failed to fetch ${url}`);
  }

  /**
   * Download & persist ONLY the Mushaf Quran text (114 Surahs + 604 Pages + Metadata = 720 entries).
   * Completely separated from Tafsirs.
   */
  static async downloadMushafTextOffline(
    onProgress: (progress: TextCacheProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    const total = 720;
    try {
      if (!('caches' in window)) {
        throw new Error('متصفحك لا يدعم ميزات التخزين المؤقت للاستخدام دون اتصال.');
      }

      let completed = 0;
      const notify = () => {
        onProgress({
          total,
          completed: Math.min(total, completed),
          percentage: Math.min(100, Math.round((completed / total) * 100)),
          status: 'downloading'
        });
      };

      notify();
      const cache = await caches.open(TEXT_CACHE_NAME);

      this.surahsListCache = SURAHS_STATIC_LIST;
      this.metaCache = { juzs: JUZS_META_STATIC };
      await Promise.all([
        cache.put(`${API_BASE}/surah`, new Response(JSON.stringify({ code: 200, status: 'OK', data: SURAHS_STATIC_LIST }), { headers: { 'Content-Type': 'application/json' } })),
        cache.put(`${API_BASE}/meta`, new Response(JSON.stringify({ code: 200, status: 'OK', data: { juzs: JUZS_META_STATIC } }), { headers: { 'Content-Type': 'application/json' } }))
      ]);
      completed += 2;
      notify();

      const bundledReady = await this.ensureBundledQuranLoaded();
      let fullQuran = bundledReady && this.bundledFullPayload?.data?.surahs ? this.bundledFullPayload : null;
      if (!fullQuran) {
        fullQuran = await this.fetchJsonWithRetry(`${API_BASE}/quran/quran-uthmani`, signal, 4, 35000);
      }
      if (signal?.aborted) throw new Error('Aborted');

      if (!fullQuran?.data?.surahs || !Array.isArray(fullQuran.data.surahs)) {
        throw new Error('تعذر جلب بيانات المصحف الشريف.');
      }

      await cache.put(
        `${API_BASE}/quran/quran-uthmani`,
        new Response(JSON.stringify(fullQuran), { headers: { 'Content-Type': 'application/json' } })
      );

      const pageMap: Record<number, any[]> = {};
      const surahsByNumber: Record<number, any> = {};
      const surahsList: any[] = fullQuran.data.surahs;

      for (const s of surahsList) {
        surahsByNumber[s.number] = {
          number: s.number,
          name: s.name,
          englishName: s.englishName,
          englishNameTranslation: s.englishNameTranslation,
          revelationType: s.revelationType,
          numberOfAyahs: s.ayahs?.length || s.numberOfAyahs || 0
        };
        if (Array.isArray(s.ayahs)) {
          for (const a of s.ayahs) {
            const p = a.page;
            if (p) {
              if (!pageMap[p]) pageMap[p] = [];
              pageMap[p].push({ ...a, surah: surahsByNumber[s.number] });
            }
          }
        }
      }

      // Batched cache writes for fast 114 surahs caching
      const BATCH_SIZE = 24;
      for (let i = 0; i < surahsList.length; i += BATCH_SIZE) {
        if (signal?.aborted) throw new Error('Aborted');
        const chunk = surahsList.slice(i, i + BATCH_SIZE);
        await Promise.all(
          chunk.map((s) =>
            cache.put(
              `${API_BASE}/surah/${s.number}/quran-uthmani`,
              new Response(JSON.stringify({ code: 200, status: 'OK', data: s }), {
                headers: { 'Content-Type': 'application/json' }
              })
            )
          )
        );
        completed += chunk.length;
        notify();
      }

      // Batched cache writes for fast 604 pages caching
      const editionMeta = fullQuran.data.edition || {
        identifier: 'quran-uthmani',
        language: 'ar',
        name: 'القرآن الكريم بالرسم العثماني'
      };
      for (let startPage = 1; startPage <= 604; startPage += 40) {
        if (signal?.aborted) throw new Error('Aborted');
        const endPage = Math.min(604, startPage + 39);
        const batchWrites: Promise<void>[] = [];
        for (let p = startPage; p <= endPage; p++) {
          const pageAyahs = pageMap[p] || [];
          const pageSurahsObj: Record<string, any> = {};
          for (const a of pageAyahs) {
            if (a.surah) pageSurahsObj[a.surah.number] = a.surah;
          }
          const pageData = {
            number: p,
            ayahs: pageAyahs,
            surahs: pageSurahsObj,
            edition: editionMeta
          };
          this.pageCache[p] = pageData;
          batchWrites.push(
            cache.put(
              `${API_BASE}/page/${p}/quran-uthmani`,
              new Response(JSON.stringify({ code: 200, status: 'OK', data: pageData }), {
                headers: { 'Content-Type': 'application/json' }
              })
            )
          );
        }
        await Promise.all(batchWrites);
        completed += endPage - startPage + 1;
        notify();
      }

      onProgress({
        total,
        completed: total,
        percentage: 100,
        status: 'completed'
      });
    } catch (e: any) {
      if (e.name === 'AbortError' || e.message === 'Aborted' || signal?.aborted || e.message?.includes('aborted')) {
        throw e;
      }
      if (!this.isNetworkOnline() || e.name === 'NetworkOfflineError' || e.message === 'NETWORK_OFFLINE') {
        onProgress({
          total,
          completed: 0,
          percentage: 0,
          status: 'paused',
          error: 'انقطع الإنترنت — سيكتمل تحميل المصحف تلقائياً فور عودة الاتصال'
        });
        return;
      }
      console.error('Failed to download Mushaf text:', e);
      onProgress({
        total,
        completed: 0,
        percentage: 0,
        status: 'error',
        error: e.message || 'حدث خطأ أثناء تحميل صفحات وسور المصحف الشريف.'
      });
    }
  }

  /**
   * Download & persist ALL 11 Tafsirs & Translations across ALL 114 surahs and 6,236 ayahs
   * with smart resume (skips already cached surahs), high-speed parallel batches, and live per-scholar progress.
   */
  static async downloadAllTafsirsOffline(
    onProgress: (progress: TafsirCacheProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    try {
      if (!('caches' in window)) {
        throw new Error('متصفحك لا يدعم ميزات التخزين المؤقت للاستخدام دون اتصال.');
      }

      const initialStatus = await this.checkTafsirsCacheStatus();
      const cache = await caches.open(TAFSIR_CACHE_NAME);
      const legacyTextCache = await caches.open(TEXT_CACHE_NAME);

      const scholarStates: TafsirScholarProgress[] = initialStatus.scholars.map((s) => ({ ...s }));
      const total = initialStatus.totalSurahs;
      let activeScholarName = '';

      const emit = (status: TafsirCacheProgress['status'], errorMsg?: string) => {
        const completed = scholarStates.reduce((sum, s) => sum + s.completedSurahs, 0);
        const completedScholars = scholarStates.filter((s) => s.completedSurahs >= 114).length;
        const percentage = total > 0 ? Math.min(status === 'completed' ? 100 : 99, Math.round((completed / total) * 100)) : 0;
        onProgress({
          total,
          completed,
          percentage: status === 'completed' ? 100 : percentage,
          completedScholars,
          totalScholars: scholarStates.length,
          currentScholarName: activeScholarName || 'جاري التحضير...',
          status,
          scholars: scholarStates.map((s) => ({ ...s })),
          error: errorMsg
        });
      };

      if (initialStatus.completedScholars === scholarStates.length) {
        emit('completed');
        return;
      }

      emit('downloading');

      const hasCachedSurah = async (editionId: string, surahNum: number): Promise<boolean> => {
        const url = `${API_BASE}/surah/${surahNum}/${editionId}`;
        const hit1 = await cache.match(url);
        if (hit1) return true;
        const hit2 = await legacyTextCache.match(url);
        return Boolean(hit2);
      };

      const downloadBulkScholar = async (config: TafsirScholarConfig, state: TafsirScholarProgress) => {
        if (signal?.aborted) throw new Error('Aborted');
        if (state.completedSurahs >= 114) {
          state.status = 'completed';
          return;
        }
        if (!this.isNetworkOnline()) {
          state.status = 'pending';
          return;
        }

        state.status = 'downloading';
        activeScholarName = config.name;
        emit('downloading');

        try {
          const tafsirData = await this.fetchJsonWithRetry(`${API_BASE}/quran/${config.id}`, signal, 3, 35000);
          if (signal?.aborted) throw new Error('Aborted');

          if (!tafsirData?.data?.surahs || !Array.isArray(tafsirData.data.surahs)) {
            throw new Error(`Invalid bulk data for ${config.id}`);
          }

          await cache.put(
            `${API_BASE}/quran/${config.id}`,
            new Response(JSON.stringify(tafsirData), { headers: { 'Content-Type': 'application/json' } })
          );

          const surahs: any[] = tafsirData.data.surahs;
          const CHUNK_SIZE = 32;
          for (let i = 0; i < surahs.length; i += CHUNK_SIZE) {
            if (signal?.aborted) throw new Error('Aborted');
            const chunk = surahs.slice(i, i + CHUNK_SIZE);
            await Promise.all(
              chunk.map((s) =>
                cache.put(
                  `${API_BASE}/surah/${s.number}/${config.id}`,
                  new Response(JSON.stringify({ code: 200, status: 'OK', data: s }), {
                    headers: { 'Content-Type': 'application/json' }
                  })
                )
              )
            );
            state.completedSurahs = Math.min(114, i + chunk.length);
            emit('downloading');
          }

          state.completedSurahs = 114;
          state.status = 'completed';
          emit('downloading');
        } catch (err: any) {
          if (signal?.aborted || err?.name === 'AbortError' || err?.message === 'Aborted') throw err;
          if (!this.isNetworkOnline() || err?.name === 'NetworkOfflineError' || err?.message === 'NETWORK_OFFLINE') {
            state.status = 'pending';
            emit('downloading');
            return;
          }
          console.warn(`Bulk tafsir download error for ${config.id}:`, err);
          state.status = 'error';
          emit('downloading');
        }
      };

      const downloadSurahCdnScholar = async (config: TafsirScholarConfig, state: TafsirScholarProgress) => {
        if (signal?.aborted) throw new Error('Aborted');
        if (state.completedSurahs >= 114) {
          state.status = 'completed';
          return;
        }
        if (!this.isNetworkOnline()) {
          state.status = 'pending';
          return;
        }

        state.status = 'downloading';
        activeScholarName = config.name;
        emit('downloading');

        // Determine exact missing surahs so resume never re-downloads completed surahs
        const missingSurahs: number[] = [];
        for (let s = 1; s <= 114; s++) {
          const exists = await hasCachedSurah(config.id, s);
          if (!exists) missingSurahs.push(s);
        }
        state.completedSurahs = 114 - missingSurahs.length;
        emit('downloading');

        if (missingSurahs.length === 0) {
          state.status = 'completed';
          emit('downloading');
          return;
        }

        let failedCount = 0;
        let stoppedOffline = false;
        let queueIdx = 0;
        const CONCURRENCY = 6;

        const fetchSurahPayload = async (surahNum: number): Promise<any> => {
          const surahMeta = SURAHS_STATIC_LIST.find((item) => item.number === surahNum);
          const surahName = surahMeta?.name || `سورة ${surahNum}`;

          // Primary ultra-fast jsDelivr CDN JSON
          if (config.cdnSlug) {
            try {
              const cdnUrl = `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${config.cdnSlug}/${surahNum}.json`;
              const arr = await this.fetchJsonWithRetry(cdnUrl, signal, 2, 16000);
              if (Array.isArray(arr) && arr.length > 0) {
                return {
                  code: 200,
                  status: 'OK',
                  data: {
                    number: surahNum,
                    name: surahName,
                    numberOfAyahs: arr.length,
                    edition: { identifier: config.id, name: config.name },
                    ayahs: arr.map((item: any, idx: number) => ({
                      number: item?.ayah || idx + 1,
                      numberInSurah: item?.ayah || idx + 1,
                      text: String(item?.text || '').trim()
                    }))
                  }
                };
              }
            } catch (cdnErr: any) {
              if (signal?.aborted || cdnErr?.name === 'AbortError' || cdnErr?.message === 'Aborted') throw cdnErr;
              if (cdnErr?.name === 'NetworkOfflineError' || !this.isNetworkOnline()) throw cdnErr;
            }
          }

          // Secondary fallback: Quran.com v4 chapter endpoint
          if (config.quranComId) {
            const qcUrl = `https://api.quran.com/api/v4/tafsirs/${config.quranComId}/by_chapter/${surahNum}?per_page=300`;
            const qcJson = await this.fetchJsonWithRetry(qcUrl, signal, 2, 18000);
            if (Array.isArray(qcJson?.tafsirs) && qcJson.tafsirs.length > 0) {
              return {
                code: 200,
                status: 'OK',
                data: {
                  number: surahNum,
                  name: surahName,
                  numberOfAyahs: qcJson.tafsirs.length,
                  edition: { identifier: config.id, name: config.name },
                  ayahs: qcJson.tafsirs.map((t: any, idx: number) => {
                    const parts = typeof t?.verse_key === 'string' ? t.verse_key.split(':') : [];
                    const ayahInSurah = parseInt(parts[1] || String(idx + 1), 10) || idx + 1;
                    return {
                      number: ayahInSurah,
                      numberInSurah: ayahInSurah,
                      text: this.stripHtmlTags(t?.text || '')
                    };
                  })
                }
              };
            }
          }

          throw new Error(`Failed surah ${surahNum} for ${config.id}`);
        };

        const worker = async () => {
          while (queueIdx < missingSurahs.length && !stoppedOffline) {
            if (signal?.aborted) throw new Error('Aborted');
            if (!this.isNetworkOnline()) {
              stoppedOffline = true;
              break;
            }
            const surahNum = missingSurahs[queueIdx++];
            try {
              const payload = await fetchSurahPayload(surahNum);
              if (signal?.aborted) throw new Error('Aborted');
              await cache.put(
                `${API_BASE}/surah/${surahNum}/${config.id}`,
                new Response(JSON.stringify(payload), { headers: { 'Content-Type': 'application/json' } })
              );
              state.completedSurahs = Math.min(114, state.completedSurahs + 1);
              if (state.completedSurahs % 6 === 0 || state.completedSurahs === 114) {
                emit('downloading');
              }
            } catch (err: any) {
              if (signal?.aborted || err?.name === 'AbortError' || err?.message === 'Aborted') throw err;
              if (!this.isNetworkOnline() || err?.name === 'NetworkOfflineError') {
                stoppedOffline = true;
                break;
              }
              failedCount++;
            }
          }
        };

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, missingSurahs.length) }, () => worker()));
        state.status = state.completedSurahs >= 114 ? 'completed' : (stoppedOffline || !this.isNetworkOnline() ? 'pending' : (failedCount > 0 ? 'error' : 'pending'));
        emit('downloading');
      };

      // Phase A: Fast Bulk Scholars in batches of 4
      const bulkConfigs = TAFSIR_DOWNLOAD_CATALOG.filter((c) => c.mode === 'bulk');
      for (let i = 0; i < bulkConfigs.length; i += 4) {
        if (signal?.aborted) throw new Error('Aborted');
        if (!this.isNetworkOnline()) break;
        const batch = bulkConfigs.slice(i, i + 4);
        await Promise.all(
          batch.map((cfg) => {
            const st = scholarStates.find((s) => s.id === cfg.id)!;
            return downloadBulkScholar(cfg, st);
          })
        );
      }

      // Phase B: Rich Per-Chapter Scholars (Al-Saadi, Ibn Kathir, Al-Tabari) in parallel via fast CDN workers
      if (this.isNetworkOnline() && !signal?.aborted) {
        const surahCdnConfigs = TAFSIR_DOWNLOAD_CATALOG.filter((c) => c.mode === 'surah_cdn');
        await Promise.all(
          surahCdnConfigs.map((cfg) => {
            const st = scholarStates.find((s) => s.id === cfg.id)!;
            return downloadSurahCdnScholar(cfg, st);
          })
        );
      }

      const allComplete = scholarStates.every((s) => s.completedSurahs >= 114);
      if (allComplete) {
        activeScholarName = 'تم اكتمال جميع التفاسير';
        emit('completed');
      } else if (!this.isNetworkOnline() || scholarStates.some((s) => s.status === 'pending' && s.completedSurahs < 114)) {
        activeScholarName = 'بانتظار عودة الإنترنت للمواصلة...';
        emit('paused', 'توقف التحميل مؤقتاً عند انقطاع الإنترنت — سيكمل تلقائياً من السور المتبقية فور عودته.');
      } else {
        const failedScholars = scholarStates.filter((s) => s.completedSurahs < 114).map((s) => s.name);
        emit('paused', `توقف التحميل عند (${failedScholars.join('، ')}) — ستتم إعادة المحاولة تلقائياً لاستكمال الناقص فقط.`);
      }
    } catch (e: any) {
      if (e.name === 'AbortError' || e.message === 'Aborted' || signal?.aborted || e.message?.includes('aborted')) {
        throw e;
      }
      console.error('Failed to download all Tafsirs:', e);
      const current = await this.checkTafsirsCacheStatus();
      const offline = !this.isNetworkOnline() || e.name === 'NetworkOfflineError';
      onProgress({
        total: current.totalSurahs,
        completed: current.completedSurahs,
        percentage: current.totalSurahs > 0 ? Math.round((current.completedSurahs / current.totalSurahs) * 100) : 0,
        completedScholars: current.completedScholars,
        totalScholars: current.totalScholars,
        currentScholarName: offline ? 'بانتظار الإنترنت للمواصلة' : 'توقف مؤقت',
        status: offline ? 'paused' : 'error',
        scholars: current.scholars,
        error: offline
          ? 'انقطع الإنترنت — محفوظ التقدم وسيتم المواصلة تلقائياً عند عودة الشبكة.'
          : (e.message || 'حدث خطأ أثناء تحميل التفاسير.')
      });
    }
  }

  /**
   * Backward-compatible combined helper
   */
  static async downloadAllQuranText(
    onProgress: (progress: TextCacheProgress) => void,
    signal?: AbortSignal
  ): Promise<void> {
    await this.downloadMushafTextOffline(onProgress, signal);
  }

  /**
   * Delete ONLY Mushaf text cache without touching downloaded Tafsirs
   */
  static async deleteMushafTextCache(): Promise<boolean> {
    try {
      if (!('caches' in window)) return false;
      this.surahsListCache = null;
      this.pageCache = {};
      this.metaCache = null;
      const cache = await caches.open(TEXT_CACHE_NAME);
      const keys = await cache.keys();
      const mushafReqs = keys.filter(
        (k) => k.url.includes('/quran-uthmani') || k.url.endsWith('/surah') || k.url.endsWith('/meta')
      );
      await Promise.all(mushafReqs.map((req) => cache.delete(req)));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete ONLY Tafsirs cache without touching Mushaf Quran text
   */
  static async deleteTafsirsCache(): Promise<boolean> {
    try {
      if (!('caches' in window)) return false;
      await caches.delete(TAFSIR_CACHE_NAME);
      // Also prune any legacy tafsir entries from TEXT_CACHE_NAME cleanly
      const textCache = await caches.open(TEXT_CACHE_NAME);
      const keys = await textCache.keys();
      const legacyTafsirReqs = keys.filter(
        (k) =>
          (k.url.includes(API_BASE) || k.url.includes('api.quran.com')) &&
          !k.url.includes('/quran-uthmani') &&
          !k.url.endsWith('/surah') &&
          !k.url.endsWith('/meta')
      );
      await Promise.all(legacyTafsirReqs.map((req) => textCache.delete(req)));
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Delete Quran text cache
   */
  static async deleteTextCache(): Promise<boolean> {
    try {
      if (!('caches' in window)) return false;
      this.surahsListCache = null;
      this.pageCache = {};
      this.metaCache = null;
      const [r1, r2] = await Promise.all([
        caches.delete(TEXT_CACHE_NAME),
        caches.delete(TAFSIR_CACHE_NAME)
      ]);
      return r1 || r2;
    } catch {
      return false;
    }
  }
}
