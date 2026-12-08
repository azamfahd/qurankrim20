import {
  MP3QURAN_TIMING_READ_IDS,
  QURAN_COM_TIMING_IDS,
  SURAH_VERSE_COUNTS,
  getFullSurahAudioUrl,
  normalizeReciterId
} from '../../utils/quranAudio';
import { QuranDataService } from './QuranDataService';

export interface AyahTimingSegment {
  ayah: number;
  startSec: number;
  endSec: number;
}

export interface SurahTimingsResult {
  source: 'exact_api' | 'audio_aligned' | 'smart_estimate';
  provider: 'mp3quran' | 'qurancom' | 'audio_analysis' | 'estimate';
  segments: AyahTimingSegment[];
  totalDurationSec: number;
}

const TIMING_CACHE_NAME = 'quran-audio-timings-v3';
const LEGACY_TIMING_CACHE_NAMES = ['quran-audio-timings-v1', 'quran-audio-timings-v2'];

const MUQATTAAT_VERSES = new Set([
  'الم',
  'المص',
  'الر',
  'المر',
  'كهيعص',
  'طه',
  'طسم',
  'طس',
  'يس',
  'ص',
  'حم',
  'عسق',
  'ق',
  'ن'
]);

const BISMILLAH_PREFIX_RE =
  /^ب\p{M}*س\p{M}*م\p{M}*\s+[ٱا]\p{M}*ل\p{M}*ل\p{M}*ه\p{M}*\s+[ٱا]\p{M}*ل\p{M}*ر\p{M}*ح\p{M}*م\p{M}*ن\p{M}*\s+[ٱا]\p{M}*ل\p{M}*ر\p{M}*ح\p{M}*ي\p{M}*م\p{M}*\s*/u;

export class AudioTimingService {
  private static memoryCache = new Map<string, SurahTimingsResult>();
  private static inFlight = new Map<string, Promise<SurahTimingsResult | null>>();
  private static analysisInFlight = new Map<string, Promise<SurahTimingsResult | null>>();
  private static cacheStoragePromise: Promise<Cache | null> | null = null;
  private static legacyCachePurged = false;

  private static getKey(reciterId: string, surahNumber: number): string {
    return `${normalizeReciterId(reciterId)}_${surahNumber}`;
  }

  private static getCacheStorageUrl(reciterId: string, surahNumber: number): string {
    return `https://local.quran-timings.internal/v3/${normalizeReciterId(reciterId)}/${surahNumber}.json`;
  }

  private static async purgeLegacyTimingCache(): Promise<void> {
    if (this.legacyCachePurged) return;
    this.legacyCachePurged = true;
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        await Promise.all(LEGACY_TIMING_CACHE_NAMES.map((name) => caches.delete(name)));
      }
    } catch {
      // Ignore cleanup failures
    }
  }

  /**
   * Returns true if this reciter has an external exact verse-timestamp API provider
   */
  static hasExactApiTimings(reciterId: string): boolean {
    const norm = normalizeReciterId(reciterId);
    return Boolean(MP3QURAN_TIMING_READ_IDS[norm] || QURAN_COM_TIMING_IDS[norm]);
  }

  private static async openTimingCache(): Promise<Cache | null> {
    if (typeof window === 'undefined' || !('caches' in window)) return null;
    this.purgeLegacyTimingCache().catch(() => {});
    if (!this.cacheStoragePromise) {
      this.cacheStoragePromise = caches.open(TIMING_CACHE_NAME).catch(() => {
        this.cacheStoragePromise = null;
        return null;
      });
    }
    return this.cacheStoragePromise;
  }

  /**
   * Synchronous O(1) lookup from RAM cache for instant UI timestamp previews
   */
  static getCachedTimingsSync(reciterId: string, surahNumber: number): SurahTimingsResult | null {
    return this.memoryCache.get(this.getKey(reciterId, surahNumber)) || null;
  }

  private static async readPersistedTimings(reciterId: string, surahNumber: number): Promise<SurahTimingsResult | null> {
    const key = this.getKey(reciterId, surahNumber);
    const memHit = this.memoryCache.get(key);
    if (memHit && (memHit.source === 'exact_api' || memHit.source === 'audio_aligned')) {
      return memHit;
    }

    try {
      const cache = await this.openTimingCache();
      if (!cache) return null;
      const match = await cache.match(this.getCacheStorageUrl(reciterId, surahNumber));
      if (!match) return null;
      const parsed = (await match.json()) as SurahTimingsResult;
      if (parsed && Array.isArray(parsed.segments) && parsed.segments.length > 0) {
        this.memoryCache.set(key, parsed);
        return parsed;
      }
    } catch {
      // Ignore cache read hiccups
    }
    return null;
  }

  private static async persistTimings(reciterId: string, surahNumber: number, result: SurahTimingsResult): Promise<void> {
    const key = this.getKey(reciterId, surahNumber);
    this.memoryCache.set(key, result);
    try {
      const cache = await this.openTimingCache();
      if (!cache) return;
      await cache.put(
        this.getCacheStorageUrl(reciterId, surahNumber),
        new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        })
      );
    } catch {
      // Ignore storage quota issues gracefully
    }
  }

  /**
   * Normalize timing segments to guarantee strictly sorted, non-overlapping Ayah 1..N ordering
   */
  private static normalizeSegmentsMonotonic(segments: AyahTimingSegment[]): AyahTimingSegment[] {
    if (segments.length === 0) return [];
    const sorted = [...segments].sort((a, b) => a.ayah - b.ayah);
    const normalized: AyahTimingSegment[] = [];
    for (let i = 0; i < sorted.length; i++) {
      const curr = sorted[i];
      const prev = normalized[normalized.length - 1];
      let startSec = Math.max(0, curr.startSec);
      if (prev && startSec < prev.startSec + 0.05) {
        startSec = prev.startSec + 0.05;
      }
      const endSec = Math.max(startSec + 0.05, curr.endSec);
      normalized.push({
        ayah: curr.ayah,
        startSec,
        endSec
      });
    }
    return normalized;
  }

  private static async fetchFromMp3Quran(
    readId: number,
    surahNumber: number,
    hasQuranComBackup: boolean
  ): Promise<SurahTimingsResult | null> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 7000) : null;
    try {
      const res = await fetch(
        `https://www.mp3quran.net/api/v3/ayat_timing?surah=${surahNumber}&read=${readId}`,
        { signal: controller?.signal }
      );
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data) || data.length === 0) return null;

      const expectedCount = SURAH_VERSE_COUNTS[surahNumber - 1] || 7;
      const rawRows: { ayah: number; startSec: number; endSec: number }[] = [];
      let maxEndSec = 0;

      for (const item of data) {
        const ayahNum = Number(item?.ayah);
        const startMs = Number(item?.start_time);
        const endMs = Number(item?.end_time);
        if (!Number.isFinite(ayahNum) || ayahNum < 0 || !Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
        const startSec = Math.max(0, startMs / 1000);
        const endSec = Math.max(startSec, endMs / 1000);
        if (endSec > maxEndSec) maxEndSec = endSec;
        rawRows.push({ ayah: ayahNum, startSec, endSec });
      }

      if (rawRows.length === 0) return null;

      const minAyah = Math.min(...rawRows.map((r) => r.ayah));
      const maxAyah = Math.max(...rawRows.map((r) => r.ayah));

      // Guard against split/corrupted MP3Quran rows (e.g., Shuraym Surah 12 returning 117 items 0..116 for 111 verses)
      if ((rawRows.length > expectedCount + 2 || maxAyah > expectedCount) && hasQuranComBackup) {
        return null;
      }

      let verseSegments: AyahTimingSegment[] = [];

      // Case 1: 0-indexed exact verses (e.g., Hudhaify S2..S114, Husary S1, Minshawi S9, Shuraym S9, Basit Mujawwad S9)
      if (minAyah === 0 && maxAyah === expectedCount - 1 && rawRows.length === expectedCount) {
        verseSegments = rawRows.map((r) => ({
          ayah: r.ayah + 1,
          startSec: r.startSec,
          endSec: r.endSec
        }));
      }
      // Case 2: 0-indexed Al-Fatihah missing final verse (e.g., Hudhaify S1 returning 0..5 for 7 verses)
      else if (
        surahNumber === 1 &&
        minAyah === 0 &&
        maxAyah === expectedCount - 2 &&
        rawRows.length === expectedCount - 1
      ) {
        verseSegments = rawRows.map((r) => ({
          ayah: r.ayah + 1,
          startSec: r.startSec,
          endSec: r.endSec
        }));
        const lastSeg = verseSegments[verseSegments.length - 1];
        const finalEnd = Math.max(lastSeg.endSec + 17.2, 62.9);
        verseSegments.push({
          ayah: expectedCount,
          startSec: lastSeg.endSec,
          endSec: finalEnd
        });
        maxEndSec = Math.max(maxEndSec, finalEnd);
      }
      // Case 3: Standard 1-indexed verses (with optional ayah=0 Bismillah intro)
      else {
        verseSegments = rawRows
          .filter((r) => r.ayah >= 1 && r.ayah <= expectedCount)
          .map((r) => ({
            ayah: r.ayah,
            startSec: r.startSec,
            endSec: r.endSec
          }));
      }

      if (verseSegments.length === 0) return null;

      const normalized = this.normalizeSegmentsMonotonic(verseSegments);
      return {
        source: 'exact_api',
        provider: 'mp3quran',
        segments: normalized,
        totalDurationSec: maxEndSec || normalized[normalized.length - 1].endSec
      };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private static async fetchFromQuranCom(qcId: number, surahNumber: number): Promise<SurahTimingsResult | null> {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 7500) : null;
    try {
      let audioFileObj: any = null;

      // Primary QDC endpoint returns complete verse_timings + duration for all Quran.com reciters
      const qdcRes = await fetch(
        `https://api.qurancdn.com/api/qdc/audio/reciters/${qcId}/audio_files?chapter=${surahNumber}&segments=true`,
        { signal: controller?.signal }
      );
      if (qdcRes.ok) {
        const qdcJson = await qdcRes.json();
        audioFileObj = qdcJson?.audio_files?.[0] || qdcJson?.audio_file || null;
      }

      // Secondary v4 API fallback
      if (!audioFileObj || (!audioFileObj.verse_timings?.length && !audioFileObj.timestamps?.length)) {
        const v4Res = await fetch(
          `https://api.quran.com/api/v4/chapter_recitations/${qcId}/${surahNumber}?segments=true`,
          { signal: controller?.signal }
        );
        if (v4Res.ok) {
          const v4Json = await v4Res.json();
          audioFileObj = v4Json?.audio_file || null;
        }
      }

      const rawList = audioFileObj?.verse_timings || audioFileObj?.timestamps || [];
      if (!Array.isArray(rawList) || rawList.length === 0) return null;

      const verseSegments: AyahTimingSegment[] = [];
      let maxEndSec = 0;

      for (const item of rawList) {
        let ayahNum = Number(item?.verse_number);
        if (!Number.isFinite(ayahNum) && typeof item?.verse_key === 'string') {
          const parts = item.verse_key.split(':');
          ayahNum = Number(parts[1]);
        }
        const fromMs = Number(item?.timestamp_from ?? item?.start_time);
        const toMs = Number(item?.timestamp_to ?? item?.end_time);
        if (!Number.isFinite(ayahNum) || ayahNum < 1 || !Number.isFinite(fromMs) || !Number.isFinite(toMs)) continue;

        const startSec = Math.max(0, fromMs / 1000);
        const endSec = Math.max(startSec, toMs / 1000);
        if (endSec > maxEndSec) maxEndSec = endSec;

        verseSegments.push({ ayah: ayahNum, startSec, endSec });
      }

      if (verseSegments.length === 0) return null;
      const normalized = this.normalizeSegmentsMonotonic(verseSegments);

      const rawDuration = Number(audioFileObj?.duration);
      let totalDurationSec = maxEndSec || normalized[normalized.length - 1].endSec;
      if (Number.isFinite(rawDuration) && rawDuration > 0) {
        const durationInSec = rawDuration > totalDurationSec * 10 ? rawDuration / 1000 : rawDuration;
        if (durationInSec >= totalDurationSec * 0.7 && durationInSec <= totalDurationSec * 1.4) {
          totalDurationSec = durationInSec;
        }
      }

      return {
        source: 'exact_api',
        provider: 'qurancom',
        segments: normalized,
        totalDurationSec
      };
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Compute phonetic / Tajweed-aware verse duration weights from Quran text
   */
  private static async computeVerseWeights(surahNumber: number, reciterId?: string): Promise<number[]> {
    const totalVerses = SURAH_VERSE_COUNTS[surahNumber - 1] || 7;
    const norm = normalizeReciterId(reciterId);
    let weights: number[] = [];

    try {
      const surahData = await QuranDataService.getSurah(surahNumber);
      if (surahData?.ayahs && Array.isArray(surahData.ayahs) && surahData.ayahs.length > 0) {
        weights = surahData.ayahs.map((a: any, idx: number) => {
          let raw = String(a?.text || '');
          if (surahNumber !== 1 && idx === 0) {
            raw = raw.replace(BISMILLAH_PREFIX_RE, '');
          }
          const baseLetters = raw
            .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\s]/g, '')
            .replace(/[أإآٱ]/g, 'ا');

          if (MUQATTAAT_VERSES.has(baseLetters)) {
            // Huruf Muqatta'at (الم، يس، كهيعص...) are recited by letter names + 6-count Madd
            return baseLetters.length * 14 + 8;
          }

          const maddahCount = (raw.match(/\u0653/g) || []).length;
          const shaddaCount = (raw.match(/\u0651/g) || []).length;
          const baseLen = baseLetters.length;
          // Melodic/slow reciters pause slightly longer at each verse end
          const breathWeight = norm === 'ar.islamsobhi' || norm === 'ar.muhammadsaadatallah' ? 8 : 6;
          let score = Math.max(10, baseLen + maddahCount * 6 + shaddaCount * 0.8 + breathWeight);

          // Final verse of short surahs typically carries slight closing Madd elongation
          if (totalVerses <= 15 && idx === totalVerses - 1) {
            score += 5;
          }
          return score;
        });
      }
    } catch {
      // Fallback to uniform weights if surah text fetch fails
    }

    if (weights.length === 0) {
      weights = Array.from({ length: totalVerses }, () => 24);
    }
    return weights;
  }

  private static getEstimatedIntroLeadSec(surahNumber: number, audioDurationSec: number, reciterId?: string): number {
    if (surahNumber === 1) return 0;
    if (surahNumber === 9) return audioDurationSec > 15 ? 0.8 : 0.2;
    if (audioDurationSec <= 16) return 1.2;
    const norm = normalizeReciterId(reciterId);
    if (norm === 'ar.islamsobhi') return surahNumber === 2 ? 6.0 : 4.5;
    if (norm === 'ar.mohammedsaadibrahim' || norm === 'ar.muhammadsaadatallah') return 4.5;
    return 3.5;
  }

  /**
   * Smart phonetic/tajweed-weighted proportional timing fallback when no exact API timestamps exist
   */
  static async buildEstimatedTimings(
    surahNumber: number,
    audioDurationSec: number,
    reciterId?: string
  ): Promise<SurahTimingsResult | null> {
    if (!Number.isFinite(audioDurationSec) || audioDurationSec <= 0) return null;

    const weights = await this.computeVerseWeights(surahNumber, reciterId);
    const introLeadSec = this.getEstimatedIntroLeadSec(surahNumber, audioDurationSec, reciterId);
    const outroTailSec = audioDurationSec > 12 ? 1.2 : 0;
    const activeSpan = Math.max(1, audioDurationSec - introLeadSec - outroTailSec);
    const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;

    const segments: AyahTimingSegment[] = [];
    let cursor = introLeadSec;

    for (let i = 0; i < weights.length; i++) {
      const durationForVerse = (weights[i] / totalWeight) * activeSpan;
      const startSec = cursor;
      const endSec = i === weights.length - 1 ? audioDurationSec : cursor + durationForVerse;
      segments.push({
        ayah: i + 1,
        startSec,
        endSec
      });
      cursor = endSec;
    }

    return {
      source: 'smart_estimate',
      provider: 'estimate',
      segments,
      totalDurationSec: audioDurationSec
    };
  }

  /**
   * Analyze actual MP3 audio energy valleys via Web Audio API + Monotonic Dynamic Programming
   * to lock verse boundaries onto the reciter's real breath pauses (e.g. Islam Sobhi, Muhammad Saad Ibrahim, Muhammad Saad Atallah).
   */
  static async refineTimingsWithAudioAnalysis(
    reciterId: string,
    surahNumber: number,
    audioUrlOrBlob: string | Blob,
    knownDurationSec?: number,
    signal?: AbortSignal
  ): Promise<SurahTimingsResult | null> {
    if (typeof window === 'undefined') return null;
    const norm = normalizeReciterId(reciterId);
    const key = this.getKey(norm, surahNumber);

    // Do not overwrite exact API timings or already audio-aligned timings
    const existing = await this.readPersistedTimings(norm, surahNumber);
    if (existing && (existing.source === 'exact_api' || existing.source === 'audio_aligned')) {
      return existing;
    }

    // Avoid excessive memory/bandwidth/CPU decode freezes when handling very long surahs (>25MB / ~20m+)
    if (audioUrlOrBlob instanceof Blob && audioUrlOrBlob.size > 25 * 1024 * 1024) {
      return null;
    }
    if (typeof audioUrlOrBlob === 'string' && knownDurationSec && knownDurationSec > 1200) {
      return null;
    }

    const inFlightJob = this.analysisInFlight.get(key);
    if (inFlightJob) return inFlightJob;

    const job = (async (): Promise<SurahTimingsResult | null> => {
      let audioCtx: AudioContext | null = null;
      try {
        let arrayBuffer: ArrayBuffer;
        if (audioUrlOrBlob instanceof Blob) {
          arrayBuffer = await audioUrlOrBlob.arrayBuffer();
        } else {
          if (!audioUrlOrBlob || signal?.aborted) return null;
          const res = await fetch(audioUrlOrBlob, { signal, mode: 'cors' });
          if (!res.ok) return null;
          const contentLen = Number(res.headers.get('content-length') || '0');
          if (contentLen > 28 * 1024 * 1024) {
            return null;
          }
          arrayBuffer = await res.arrayBuffer();
        }

        if (signal?.aborted) return null;

        const AudioCtxCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtxCtor) return null;

        audioCtx = new AudioCtxCtor();
        const decoded = await audioCtx.decodeAudioData(arrayBuffer);
        const sampleRate = decoded.sampleRate || 44100;
        const dur = decoded.duration || knownDurationSec || 0;
        const channel = decoded.getChannelData(0);

        if (!dur || dur <= 0 || !channel || channel.length === 0) {
          return null;
        }

        // Compute compact 50ms RMS energy envelope
        const dt = 0.05;
        const hop = Math.max(1, Math.floor(sampleRate * dt));
        const frameCount = Math.floor(channel.length / hop);
        const env = new Float32Array(frameCount);

        for (let f = 0; f < frameCount; f++) {
          let sumSq = 0;
          const start = f * hop;
          const end = Math.min(channel.length, start + hop);
          for (let j = start; j < end; j++) {
            const s = channel[j];
            sumSq += s * s;
          }
          env[f] = Math.sqrt(sumSq / (end - start));
        }

        // Release audio buffer & context quickly to keep memory tiny
        await audioCtx.close().catch(() => {});
        audioCtx = null;

        // Smooth RMS envelope (150ms kernel)
        const sm = new Float32Array(frameCount);
        let maxEnv = 0;
        for (let i = 0; i < frameCount; i++) {
          const a = env[Math.max(0, i - 1)];
          const b = env[i];
          const c = env[Math.min(frameCount - 1, i + 1)];
          sm[i] = (a + 2 * b + c) * 0.25;
          if (sm[i] > maxEnv) maxEnv = sm[i];
        }

        if (maxEnv <= 0.0001) return null;

        // Detect active audio end (trim trailing silence and gentle echo decay)
        let activeEnd = Math.max(1, dur - 0.4);
        for (let i = frameCount - 1; i >= 0; i--) {
          if (sm[i] > maxEnv * 0.13) {
            activeEnd = Math.min(dur, (i + 3) * dt);
            break;
          }
        }

        // Find local pause valleys with width + depth scoring relative to local 2s window peak
        const valleys: { t: number; score: number }[] = [];
        for (let i = 4; i < frameCount - 4; i++) {
          let isMin = true;
          for (let k = -4; k <= 4; k++) {
            if (k !== 0 && sm[i + k] < sm[i]) {
              isMin = false;
              break;
            }
          }
          if (!isMin) continue;

          let localPeak = 0.0001;
          for (let k = Math.max(0, i - 40); k <= Math.min(frameCount - 1, i + 40); k++) {
            if (sm[k] > localPeak) localPeak = sm[k];
          }
          const ratio = sm[i] / localPeak;
          if (ratio < 0.44) {
            const t = (i + 0.5) * dt;
            if (t > 1.0 && t < activeEnd - 0.6) {
              // Measure quiet gap width so true breath pauses outrank brief consonant dips
              let widthFrames = 0;
              const gapThresh = localPeak * 0.22;
              for (let k = i; k >= Math.max(0, i - 18) && sm[k] < gapThresh; k--) widthFrames++;
              for (let k = i + 1; k <= Math.min(frameCount - 1, i + 18) && sm[k] < gapThresh; k++) widthFrames++;
              const score = (1 - ratio) * 2.5 + Math.min(widthFrames, 18) * 0.45;

              if (valleys.length > 0 && t - valleys[valleys.length - 1].t < 0.85) {
                if (score > valleys[valleys.length - 1].score) {
                  valleys[valleys.length - 1] = { t, score };
                }
              } else {
                valleys.push({ t, score });
              }
            }
          }
        }

        const weights = await this.computeVerseWeights(surahNumber, norm);
        const verseCount = weights.length;
        const B = verseCount - 1;
        const cumW = new Float64Array(verseCount + 1);
        for (let i = 0; i < verseCount; i++) {
          cumW[i + 1] = cumW[i] + weights[i];
        }
        const totalWeight = cumW[verseCount] || 1;

        // Solve Wasl-resilient monotonic Bridge DP for a candidate introStart timestamp
        const solveBridgeAlignment = (
          introStart: number,
          introValleyScore: number
        ): { cost: number; boundaries: number[] } => {
          const activeSpan = Math.max(1, activeEnd - introStart);
          const expectedEnds: number[] = [];
          for (let i = 0; i < B; i++) {
            expectedEnds.push(introStart + (cumW[i + 1] / totalWeight) * activeSpan);
          }
          if (B <= 0) return { cost: 0, boundaries: [] };

          const postValleys = valleys.filter((v) => v.t > introStart + 0.7 && v.t < activeEnd - 0.7);
          const M = postValleys.length;
          if (M === 0 || B > 290) {
            return { cost: 1e6, boundaries: expectedEnds };
          }

          const INF = 1e12;
          const maxSkip = Math.min(3, B);
          const dp = Array.from({ length: B }, () => Float64Array.from({ length: M }, () => INF));
          const parB = Array.from({ length: B }, () => Int32Array.from({ length: M }, () => -2));
          const parV = Array.from({ length: B }, () => Int32Array.from({ length: M }, () => -2));
          const avgVerseDur = activeSpan / verseCount;
          const posScale = Math.max(2.6, avgVerseDur * 1.6);
          const windowRadius = Math.max(24, activeSpan * 0.28);

          for (let b = 0; b < B; b++) {
            const expB = expectedEnds[b];
            for (let v = 0; v < M; v++) {
              const vt = postValleys[v].t;
              if (Math.abs(vt - expB) > windowRadius) continue;

              const vReward = Math.min(postValleys[v].score, 6.5) * 1.35;
              const absErr = (vt - expB) / posScale;
              const absCost = absErr * absErr * 1.8;

              let bestCost = INF;
              let bestPB = -2;
              let bestPV = -2;

              // Option A: First anchor at boundary b directly after introStart (allowing b skipped prior boundaries)
              if (b <= maxSkip) {
                const expGap = (cumW[b + 1] / totalWeight) * activeSpan;
                const actualGap = vt - introStart;
                if (actualGap >= Math.max(1.15, expGap * 0.42) && actualGap <= Math.max(45, expGap * 2.8)) {
                  const durErr = (actualGap - expGap) / Math.max(1.8, expGap);
                  const durWeight = actualGap > expGap * 1.65 ? 5.5 : 3.0;
                  const c = b * 1.65 + absCost + durErr * durErr * durWeight - vReward;
                  if (c < bestCost) {
                    bestCost = c;
                    bestPB = -1;
                    bestPV = -1;
                  }
                }
              }

              // Option B: Transition from a previous anchor (pb, pv) bridging skipped Wasl boundaries
              const minPB = Math.max(0, b - 1 - maxSkip);
              for (let pb = b - 1; pb >= minPB; pb--) {
                const expGap = ((cumW[b + 1] - cumW[pb + 1]) / totalWeight) * activeSpan;
                const minGap = Math.max(1.15, expGap * 0.42);
                const maxGap = Math.max(45, expGap * 2.8);
                const skipCost = (b - pb - 1) * 1.65;

                for (let pv = v - 1; pv >= 0; pv--) {
                  if (dp[pb][pv] >= INF) continue;
                  const actualGap = vt - postValleys[pv].t;
                  if (actualGap < minGap) continue;
                  if (actualGap > maxGap) break;

                  const durErr = (actualGap - expGap) / Math.max(1.8, expGap);
                  const durWeight = actualGap > expGap * 1.65 ? 5.5 : 3.0;
                  const c =
                    dp[pb][pv] +
                    skipCost +
                    absCost +
                    durErr * durErr * durWeight -
                    vReward;

                  if (c < bestCost) {
                    bestCost = c;
                    bestPB = pb;
                    bestPV = pv;
                  }
                }
              }

              dp[b][v] = bestCost;
              parB[b][v] = bestPB;
              parV[b][v] = bestPV;
            }
          }

          // Close from final anchor (b, v) to activeEnd (bridging any final Wasl verses)
          let bestFinalCost = INF;
          let endB = -1;
          let endV = -1;
          for (let b = Math.max(0, B - 1 - maxSkip); b < B; b++) {
            const expTail = ((cumW[verseCount] - cumW[b + 1]) / totalWeight) * activeSpan;
            const tailSkip = (B - 1 - b) * 1.65;
            for (let v = 0; v < M; v++) {
              if (dp[b][v] >= INF) continue;
              const actualTail = activeEnd - postValleys[v].t;
              if (actualTail < Math.max(0.85, expTail * 0.35)) continue;
              const durErr = (actualTail - expTail) / Math.max(1.8, expTail);
              const totalCost = dp[b][v] + tailSkip + durErr * durErr * 3.0 - Math.min(introValleyScore, 10.5) * 1.8;
              if (totalCost < bestFinalCost) {
                bestFinalCost = totalCost;
                endB = b;
                endV = v;
              }
            }
          }

          if (endB < 0 || bestFinalCost >= INF * 0.5) {
            return { cost: 1e6 - Math.min(introValleyScore, 10.5) * 1.8, boundaries: expectedEnds };
          }

          // Reconstruct chosen anchor pairs and proportionally fill any skipped Wasl interiors
          const anchors: { b: number; t: number }[] = [];
          let cb = endB;
          let cv = endV;
          while (cb >= 0 && cv >= 0) {
            anchors.push({ b: cb, t: postValleys[cv].t });
            const nb = parB[cb][cv];
            const nv = parV[cb][cv];
            cb = nb;
            cv = nv;
          }
          anchors.reverse();

          const boundaries = new Array<number>(B);
          const allPoints = [
            { b: -1, t: introStart },
            ...anchors,
            { b: B, t: activeEnd }
          ];

          for (let idx = 0; idx < allPoints.length - 1; idx++) {
            const left = allPoints[idx];
            const right = allPoints[idx + 1];
            if (right.b >= 0 && right.b < B) {
              boundaries[right.b] = right.t;
            }
            if (right.b - left.b > 1) {
              const wLeft = cumW[left.b + 1];
              const wSpan = cumW[right.b + 1] - wLeft || 1;
              const tSpan = right.t - left.t;
              for (let k = left.b + 1; k < right.b; k++) {
                const frac = (cumW[k + 1] - wLeft) / wSpan;
                boundaries[k] = left.t + frac * tSpan;
              }
            }
          }

          return { cost: bestFinalCost, boundaries };
        };

        // Evaluate candidate intro anchors (direct start / single Bismillah / Isti'adha + Bismillah)
        const introCandidates: { t: number; score: number }[] = [];
        if (surahNumber === 1 || surahNumber === 9 || activeEnd <= 14) {
          introCandidates.push({ t: 0, score: 0 });
        } else {
          const singleWindow = valleys.filter((v) => v.t >= 2.6 && v.t <= 8.2);
          const doubleWindow = valleys.filter((v) => v.t > 8.2 && v.t <= 15.5);
          if (singleWindow.length > 0) {
            introCandidates.push(singleWindow.reduce((best, c) => (c.score > best.score ? c : best)));
          }
          if (doubleWindow.length > 0) {
            introCandidates.push(doubleWindow.reduce((best, c) => (c.score > best.score ? c : best)));
          }
          if (introCandidates.length === 0) {
            introCandidates.push({ t: this.getEstimatedIntroLeadSec(surahNumber, dur, norm), score: 0 });
          }
        }

        let introStart = introCandidates[0].t;
        let bestSolution = solveBridgeAlignment(introCandidates[0].t, introCandidates[0].score);
        for (let cIdx = 1; cIdx < introCandidates.length; cIdx++) {
          const cand = introCandidates[cIdx];
          const sol = solveBridgeAlignment(cand.t, cand.score);
          if (sol.cost < bestSolution.cost) {
            bestSolution = sol;
            introStart = cand.t;
          }
        }
        const alignedBoundaries = bestSolution.boundaries;

        const segments: AyahTimingSegment[] = [];
        let cursor = introStart;
        for (let i = 0; i < verseCount; i++) {
          const endSec = i === verseCount - 1 ? dur : Math.max(cursor + 0.5, alignedBoundaries[i]);
          segments.push({
            ayah: i + 1,
            startSec: cursor,
            endSec
          });
          cursor = endSec;
        }

        const result: SurahTimingsResult = {
          source: 'audio_aligned',
          provider: 'audio_analysis',
          segments: this.normalizeSegmentsMonotonic(segments),
          totalDurationSec: dur
        };

        await this.persistTimings(norm, surahNumber, result);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('quran_timings_updated', {
              detail: { reciterId: norm, surahNumber, timings: result }
            })
          );
        }

        return result;
      } catch {
        return null;
      } finally {
        if (audioCtx) {
          audioCtx.close().catch(() => {});
        }
        this.analysisInFlight.delete(key);
      }
    })();

    this.analysisInFlight.set(key, job);
    return job;
  }

  /**
   * Resolve exact or smart-estimated verse timings for a reciter + surah.
   * Priority:
   *  1. RAM / Persistent Cache Storage (exact API or previously audio-analyzed timings)
   *  2. MP3Quran exact Ayat Timing API (normalized for 0-indexed reads & surahs)
   *  3. Quran.com QDC / v4 Chapter Recitations Timing API
   *  4. Smart phonetic/tajweed-weighted proportional estimate if fallbackDurationSec > 0
   */
  static async getSurahTimings(
    reciterId: string,
    surahNumber: number,
    fallbackDurationSec?: number
  ): Promise<SurahTimingsResult | null> {
    if (!surahNumber || surahNumber < 1 || surahNumber > 114) return null;
    const norm = normalizeReciterId(reciterId);
    const key = this.getKey(norm, surahNumber);

    // 1. Persisted or RAM hit (exact_api or audio_aligned)
    const cachedPersisted = await this.readPersistedTimings(norm, surahNumber);
    if (cachedPersisted) return cachedPersisted;

    // 2. Deduplicated network lookup for exact timings
    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = (async () => {
        try {
          if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
            const mp3ReadId = MP3QURAN_TIMING_READ_IDS[norm];
            const qcId = QURAN_COM_TIMING_IDS[norm];

            if (mp3ReadId) {
              const res = await this.fetchFromMp3Quran(mp3ReadId, surahNumber, Boolean(qcId));
              if (res) {
                await this.persistTimings(norm, surahNumber, res);
                return res;
              }
            }

            if (qcId) {
              const res = await this.fetchFromQuranCom(qcId, surahNumber);
              if (res) {
                await this.persistTimings(norm, surahNumber, res);
                return res;
              }
            }
          }
          return null;
        } finally {
          this.inFlight.delete(key);
        }
      })();
      this.inFlight.set(key, pending);
    }

    const exactResult = await pending;
    if (exactResult) return exactResult;

    // 3. Smart phonetic/tajweed proportional fallback using provided or default estimated surah duration
    const effectiveDuration =
      fallbackDurationSec && Number.isFinite(fallbackDurationSec) && fallbackDurationSec > 0
        ? fallbackDurationSec
        : (SURAH_VERSE_COUNTS[surahNumber - 1] || 7) * (norm === 'ar.islamsobhi' ? 14 : 12);

    const memEstimate = this.memoryCache.get(key);
    if (
      memEstimate &&
      memEstimate.source === 'smart_estimate' &&
      Math.abs(memEstimate.totalDurationSec - effectiveDuration) < 2
    ) {
      return memEstimate;
    }

    const estimated = await this.buildEstimatedTimings(surahNumber, effectiveDuration, norm);
    if (estimated) {
      this.memoryCache.set(key, estimated);
    }
    return estimated;
  }

  /**
   * Fire-and-forget pre-cache of exact verse timestamps or audio valley analysis (used during offline surah downloads)
   */
  static async precacheSurahTimings(reciterId: string, surahNumber: number, offlineBlob?: Blob): Promise<void> {
    try {
      const norm = normalizeReciterId(reciterId);
      const res = await this.getSurahTimings(norm, surahNumber);
      if (!res && offlineBlob) {
        await this.refineTimingsWithAudioAnalysis(norm, surahNumber, offlineBlob);
      } else if (!res && !offlineBlob) {
        const audioUrl = getFullSurahAudioUrl(norm, surahNumber);
        if (audioUrl) {
          await this.refineTimingsWithAudioAnalysis(norm, surahNumber, audioUrl);
        }
      }
    } catch {
      // Never block offline audio downloads on timing API failure
    }
  }

  private static getScaleFactor(timings: SurahTimingsResult, audioDuration?: number): number {
    if (
      !audioDuration ||
      !Number.isFinite(audioDuration) ||
      audioDuration <= 0 ||
      !timings.totalDurationSec ||
      timings.totalDurationSec <= 0
    ) {
      return 1;
    }
    const diff = Math.abs(audioDuration - timings.totalDurationSec);
    if (timings.provider === 'qurancom' ? diff > 1.5 : diff > 5) {
      return audioDuration / timings.totalDurationSec;
    }
    return 1;
  }

  /**
   * Compute target seek position (in seconds) inside the full-surah MP3 for Ayah N.
   * Adds a safe +0.045s frame-rounding margin on Ayah >= 2 so browser MP3 frame seeking never clamps backward to Ayah N - 1.
   */
  static getSeekTimeForAyah(
    timings: SurahTimingsResult | null,
    ayahNumber: number,
    audioDuration?: number
  ): number {
    if (ayahNumber <= 1 || !timings || timings.segments.length === 0) return 0;

    const segIdx = timings.segments.findIndex((s) => s.ayah === ayahNumber);
    const seg =
      segIdx >= 0
        ? timings.segments[segIdx]
        : timings.segments.reduce((prev, curr) =>
            Math.abs(curr.ayah - ayahNumber) < Math.abs(prev.ayah - ayahNumber) ? curr : prev
          );

    const scale = this.getScaleFactor(timings, audioDuration);
    const rawSec = Math.max(0, seg.startSec * scale);
    const nextStart =
      segIdx >= 0 && segIdx + 1 < timings.segments.length
        ? timings.segments[segIdx + 1].startSec * scale
        : seg.endSec * scale;
    const segSpan = Math.max(0, nextStart - rawSec);
    const safeTarget = rawSec > 0 ? Math.max(0, rawSec - 0.02) : 0;
    if (audioDuration && Number.isFinite(audioDuration) && audioDuration > 1) {
      return Math.max(0, Math.min(safeTarget, audioDuration - 0.5));
    }
    return Math.max(0, safeTarget);
  }

  /**
   * Identify the active Ayah number at the current MP3 playback timestamp using binary search
   */
  static findAyahAtTime(
    timings: SurahTimingsResult | null,
    currentTimeSec: number,
    audioDuration?: number
  ): number | null {
    if (!timings || timings.segments.length === 0 || !Number.isFinite(currentTimeSec)) return null;

    const scale = this.getScaleFactor(timings, audioDuration);
    const segs = timings.segments;

    if (currentTimeSec < segs[0].startSec * scale) {
      return segs[0].ayah;
    }

    let low = 0;
    let high = segs.length - 1;

    while (low <= high) {
      const mid = (low + high) >> 1;
      const seg = segs[mid];
      const start = seg.startSec * scale;
      const nextStart =
        mid + 1 < segs.length ? segs[mid + 1].startSec * scale : seg.endSec * scale + 5;

      if (currentTimeSec >= start && currentTimeSec < nextStart) {
        return seg.ayah;
      }
      if (currentTimeSec < start) {
        high = mid - 1;
      } else {
        low = mid + 1;
      }
    }

    return segs[segs.length - 1].ayah;
  }

  /**
   * Compute [startSec, endSec] bounds for a single Ayah inside the full-surah MP3
   */
  static getAyahSegmentBounds(
    timings: SurahTimingsResult | null,
    ayahNumber: number,
    audioDuration?: number
  ): { startSec: number; endSec: number } | null {
    if (!timings || timings.segments.length === 0) return null;

    const segs = timings.segments;
    const scale = this.getScaleFactor(timings, audioDuration);
    const idx = segs.findIndex((s) => s.ayah === ayahNumber);
    const targetIdx =
      idx >= 0
        ? idx
        : segs.reduce(
            (bestIdx, curr, i) =>
              Math.abs(curr.ayah - ayahNumber) < Math.abs(segs[bestIdx].ayah - ayahNumber) ? i : bestIdx,
            0
          );

    const seg = segs[targetIdx];
    const nextSeg = targetIdx + 1 < segs.length ? segs[targetIdx + 1] : null;
    const rawStart = Math.max(0, seg.startSec * scale);
    let endSec = seg.endSec * scale;

    if (!Number.isFinite(endSec) || endSec <= rawStart + 0.15) {
      endSec = nextSeg ? nextSeg.startSec * scale : audioDuration || rawStart + 5;
    }
    if (nextSeg && nextSeg.startSec * scale > rawStart + 0.2) {
      endSec = Math.min(endSec, nextSeg.startSec * scale);
    }
    if (audioDuration && Number.isFinite(audioDuration) && audioDuration > 0) {
      endSec = Math.min(endSec, audioDuration);
    }
    if (endSec <= rawStart) {
      endSec = Math.min(audioDuration || rawStart + 3, rawStart + 3);
    }

    const segSpan = Math.max(0, endSec - rawStart);
    const startSec =
      ayahNumber <= 1 ? 0 : rawStart + (segSpan > 0.35 ? 0.045 : Math.min(0.02, segSpan * 0.25));
    return { startSec, endSec };
  }

  /**
   * Compute [startSec, endSec] bounds for an Ayah range (startAyah..endAyah) inside the full-surah MP3
   */
  static getRangeSegmentBounds(
    timings: SurahTimingsResult | null,
    startAyah: number,
    endAyah: number,
    audioDuration?: number
  ): { startSec: number; endSec: number } | null {
    if (!timings || timings.segments.length === 0) return null;
    const fromBounds = this.getAyahSegmentBounds(timings, startAyah, audioDuration);
    const toBounds = this.getAyahSegmentBounds(timings, endAyah, audioDuration);
    if (!fromBounds || !toBounds) return null;
    const startSec = startAyah <= 1 ? 0 : fromBounds.startSec;
    const endSec = Math.max(startSec + 0.25, toBounds.endSec);
    return { startSec, endSec };
  }

  static formatSeekPreview(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
    const total = Math.floor(seconds);
    const hrs = Math.floor(total / 3600);
    const mins = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
