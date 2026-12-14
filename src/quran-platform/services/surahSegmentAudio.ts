import {
  getFullSurahAudioUrl,
  getFullSurahAudioFallbackUrl,
  getPerAyahAudioUrl,
  getPerAyahAudioFallbackUrl,
  hasPerAyahAudioSupport,
  isSurahAvailableForReciter,
  isValidAyahCoordinate,
  normalizeReciterId
} from '../../utils/quranAudio';
import { AudioCacheService } from './audioCacheService';
import { AyahAudioCacheService } from './ayahAudioCacheService';
import { AudioTimingService, SurahTimingsResult } from './audioTimingService';
import { AudioPoolManager } from '../../services/audioPoolManager';

export interface PlayAyahSegmentOptions {
  surahNumber: number;
  ayahNumber: number;
  reciterId: string;
  onStart?: () => void;
  onEnded?: () => void;
  onError?: (errMessage: string) => void;
}

export interface AyahSegmentPlaybackHandle {
  stop: () => void;
  pause: () => void;
  resume: () => Promise<boolean>;
  getAudioElement: () => HTMLAudioElement | null;
}

// Ensures only one standalone ayah card plays at a time (prevents duplicate overlapping audio)
let activeStandaloneController: { stop: (notifyEnded?: boolean) => void } | null = null;

interface SourceCandidate {
  url: string;
  mode: 'per_ayah' | 'full_surah';
}

/**
 * Smart standalone single-ayah player with:
 * 1. Instant 0ms playback from RAM/IndexedDB per-ayah cache (`AyahAudioCacheService`).
 * 2. Instant offline playback if full-surah MP3 is cached (`AudioCacheService`).
 * 3. Fast single-ayah EveryAyah MP3 fetch (~50-150KB) + automatic local caching & deduplication.
 * 4. Non-blocking Full-Surah segment fallback for reciters without per-ayah CDN files.
 */
export function playSurahAyahSegment(options: PlayAyahSegmentOptions): AyahSegmentPlaybackHandle {
  const { surahNumber, ayahNumber, reciterId, onStart, onEnded, onError } = options;
  const normReciter = normalizeReciterId(reciterId);

  // Stop any currently playing standalone ayah cleanly and reset its UI
  if (activeStandaloneController) {
    try {
      activeStandaloneController.stop(true);
    } catch {}
    activeStandaloneController = null;
  }

  let disposed = false;
  let audio: HTMLAudioElement | null = AudioPoolManager.acquire();
  let segmentBounds: { startSec: number; endSec: number } | null = null;
  let resolvedTimings: SurahTimingsResult | null = AudioTimingService.getCachedTimingsSync(normReciter, surahNumber);
  let seekApplied = false;
  let candidateSources: SourceCandidate[] = [];
  let candidateIdx = 0;
  let currentMode: 'per_ayah' | 'full_surah' = 'per_ayah';
  let playRequestedForCurrentSource = false;

  const controllerRef = {
    stop: (notifyEnded = false) => {
      cleanup(notifyEnded);
    }
  };
  activeStandaloneController = controllerRef;

  const cleanup = (notifyEnded = false) => {
    if (disposed) return;
    disposed = true;
    if (activeStandaloneController === controllerRef) {
      activeStandaloneController = null;
    }
    if (audio) {
      try {
        audio.onloadedmetadata = null;
        audio.ontimeupdate = null;
        audio.onended = null;
        audio.onerror = null;
        audio.preload = 'none';
        audio.removeAttribute('crossorigin');
      } catch {}
      AudioPoolManager.release(audio);
      audio = null;
    }
    if (notifyEnded) {
      onEnded?.();
    }
  };

  const applyFullSurahBoundsAndPlay = async (el: HTMLAudioElement) => {
    if (disposed) return;
    const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;

    if (!resolvedTimings) {
      // Never block playback for slow timing APIs (> 1.8s)
      resolvedTimings = await Promise.race([
        AudioTimingService.getSurahTimings(normReciter, surahNumber, duration),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1800))
      ]);
    }

    if (!resolvedTimings && duration) {
      resolvedTimings = await AudioTimingService.buildEstimatedTimings(surahNumber, duration, normReciter);
    }

    // Refine timings non-blocking in background for future accuracy if needed
    if (
      ayahNumber >= 2 &&
      !AudioTimingService.hasExactApiTimings(normReciter) &&
      resolvedTimings?.source !== 'audio_aligned' &&
      (!duration || duration <= 900)
    ) {
      AudioCacheService.getFullSurahBlob(normReciter, surahNumber)
        .then((offlineBlob) => {
          const analysisSource =
            offlineBlob || getFullSurahAudioUrl(normReciter, surahNumber);
          if (analysisSource) {
            return AudioTimingService.refineTimingsWithAudioAnalysis(
              normReciter,
              surahNumber,
              analysisSource,
              duration
            );
          }
          return null;
        })
        .catch(() => {});
    }

    if (disposed || audio !== el) return;

    if (resolvedTimings) {
      segmentBounds = AudioTimingService.getAyahSegmentBounds(resolvedTimings, ayahNumber, duration);
      if (segmentBounds && !seekApplied) {
        seekApplied = true;
        try {
          el.currentTime = segmentBounds.startSec;
        } catch {}
      }
    }

    try {
      await el.play();
      if (!disposed && segmentBounds && segmentBounds.startSec > 0.6 && el.currentTime < 0.25) {
        try {
          el.currentTime = segmentBounds.startSec;
        } catch {}
      }
      if (!disposed) onStart?.();
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('interrupted')) return;
      await tryNextSource();
    }
  };

  const playPerAyahDirect = async (el: HTMLAudioElement) => {
    if (disposed || audio !== el || playRequestedForCurrentSource) return;
    playRequestedForCurrentSource = true;
    segmentBounds = null;
    try {
      await el.play();
      if (!disposed) onStart?.();
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('interrupted')) return;
      await tryNextSource();
    }
  };

  const tryNextSource = async (): Promise<void> => {
    if (disposed || !audio) return;
    if (candidateIdx >= candidateSources.length) {
      cleanup(false);
      onError?.('تعذر تشغيل التلاوة الصوتية حالياً');
      return;
    }

    const next = candidateSources[candidateIdx++];
    currentMode = next.mode;
    seekApplied = false;
    segmentBounds = null;
    playRequestedForCurrentSource = false;

    audio.removeAttribute('crossorigin');
    audio.preload = 'auto';
    audio.src = next.url;
    audio.load();

    // Start per-ayah playback immediately (both local blobs and progressive HTTP streams)
    if (next.mode === 'per_ayah') {
      await playPerAyahDirect(audio);
    }
  };

  audio.onloadedmetadata = () => {
    if (!audio || disposed) return;
    if (currentMode === 'per_ayah') {
      if (!playRequestedForCurrentSource) {
        void playPerAyahDirect(audio);
      }
    } else {
      void applyFullSurahBoundsAndPlay(audio);
    }
  };

  audio.ontimeupdate = () => {
    if (disposed || !audio || currentMode !== 'full_surah' || !segmentBounds || audio.seeking) return;
    if (seekApplied && audio.currentTime < segmentBounds.startSec - 0.5) return;
    if (audio.currentTime >= segmentBounds.endSec - 0.08) {
      cleanup(true);
    }
  };

  audio.onended = () => {
    if (disposed) return;
    cleanup(true);
  };

  audio.onerror = () => {
    if (disposed) return;
    void tryNextSource();
  };

  if (!isValidAyahCoordinate(surahNumber, ayahNumber)) {
    cleanup(false);
    onError?.('تعذر تحديد السورة والآية للتشغيل');
  } else if (!isSurahAvailableForReciter(normReciter, surahNumber)) {
    cleanup(false);
    onError?.('هذه السورة غير متوفرة بصوت القارئ المحدد');
  } else {
    // 1A. Synchronous RAM LRU check -> starts within the exact click gesture (0ms)
    const ramHit = AyahAudioCacheService.getRamObjectUrlSync(normReciter, surahNumber, ayahNumber);
    if (ramHit && audio) {
      candidateSources = [{ url: ramHit, mode: 'per_ayah' }];
      void tryNextSource();
    } else {
      (async () => {
        if (disposed || !audio) return;

        // 1B. Local IndexedDB per-ayah cache check (~2-5ms, offline ready)
        const idbAyahHit = await AyahAudioCacheService.getCachedAyahObjectUrl(normReciter, surahNumber, ayahNumber);
        if (disposed || !audio) return;
        if (idbAyahHit) {
          candidateSources = [{ url: idbAyahHit, mode: 'per_ayah' }];
          await tryNextSource();
          return;
        }

        // 2. Check if full-surah MP3 is already downloaded offline in AudioCacheService
        const offlineSurahSrc = await AudioCacheService.getFullSurahPlayableSource(normReciter, surahNumber);
        if (disposed || !audio) return;
        if (offlineSurahSrc) {
          candidateSources = [{ url: offlineSurahSrc, mode: 'full_surah' }];
          AudioTimingService.getSurahTimings(normReciter, surahNumber)
            .then((res) => {
              if (!disposed && res && !resolvedTimings) resolvedTimings = res;
            })
            .catch(() => {});
          await tryNextSource();
          return;
        }

        // 3. Stream-First Playback: play immediately before download finishes, while caching in background
        if (hasPerAyahAudioSupport(normReciter)) {
          const perAyahPrimary = getPerAyahAudioUrl(normReciter, surahNumber, ayahNumber);
          const perAyahFallback = getPerAyahAudioFallbackUrl(normReciter, surahNumber, ayahNumber);
          const fullPrimary = getFullSurahAudioUrl(normReciter, surahNumber);

          const sources: SourceCandidate[] = [];
          if (perAyahPrimary) {
            sources.push({ url: perAyahPrimary, mode: 'per_ayah' });
          }
          if (perAyahFallback) {
            sources.push({ url: perAyahFallback, mode: 'per_ayah' });
          }
          if (fullPrimary) {
            sources.push({ url: fullPrimary, mode: 'full_surah' });
          }

          // Deduplicated background save to IndexedDB (never blocks playback start!)
          void AyahAudioCacheService.fetchAndCacheAyah(
            normReciter,
            surahNumber,
            ayahNumber,
            8000
          ).catch(() => null);

          candidateSources = sources;
          await tryNextSource();
          return;
        }

        // 4. Full-surah reciters fallback (Islam Sobhi, M. Saad Ibrahim, M. Saad Atallah)
        const primaryUrl = getFullSurahAudioUrl(normReciter, surahNumber);
        const fallbackUrl = getFullSurahAudioFallbackUrl(normReciter, surahNumber);
        const sources: SourceCandidate[] = [];
        if (primaryUrl) sources.push({ url: primaryUrl, mode: 'full_surah' });
        if (fallbackUrl && fallbackUrl !== primaryUrl) sources.push({ url: fallbackUrl, mode: 'full_surah' });
        candidateSources = sources;

        // Warm timings in parallel while MP3 metadata loads
        AudioTimingService.getSurahTimings(normReciter, surahNumber)
          .then((res) => {
            if (!disposed && res && !resolvedTimings) {
              resolvedTimings = res;
            }
          })
          .catch(() => {});

        await tryNextSource();
      })();
    }
  }

  return {
    stop: () => {
      cleanup(false);
    },
    pause: () => {
      if (audio && !disposed) {
        audio.pause();
      }
    },
    resume: async () => {
      if (!audio || disposed) return false;
      try {
        if (activeStandaloneController && activeStandaloneController !== controllerRef) {
          activeStandaloneController.stop(true);
        }
        activeStandaloneController = controllerRef;
        await audio.play();
        return true;
      } catch {
        return false;
      }
    },
    getAudioElement: () => audio
  };
}
