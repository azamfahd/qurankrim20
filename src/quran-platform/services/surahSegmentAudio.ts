import {
  getFullSurahAudioUrl,
  getFullSurahAudioFallbackUrl,
  isSurahAvailableForReciter,
  normalizeReciterId
} from '../../utils/quranAudio';
import { AudioCacheService } from './audioCacheService';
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

/**
 * Lightweight standalone single-ayah segment player powered by the unified Full-Surah MP3 + AudioTimingService.
 * Used by standalone cards (Search ResultCard, MiraclesModal, BookmarksModal, and Memorize correction)
 * without downloading or storing individual per-ayah MP3 files.
 */
export function playSurahAyahSegment(options: PlayAyahSegmentOptions): AyahSegmentPlaybackHandle {
  const { surahNumber, ayahNumber, reciterId, onStart, onEnded, onError } = options;
  const normReciter = normalizeReciterId(reciterId);

  let disposed = false;
  let audio: HTMLAudioElement | null = AudioPoolManager.acquire();
  let segmentBounds: { startSec: number; endSec: number } | null = null;
  let resolvedTimings: SurahTimingsResult | null = AudioTimingService.getCachedTimingsSync(normReciter, surahNumber);
  let seekApplied = false;
  let candidateUrls: string[] = [];
  let candidateIdx = 0;

  const cleanup = () => {
    disposed = true;
    if (audio) {
      AudioPoolManager.release(audio);
      audio = null;
    }
  };

  const applyBoundsAndPlay = async (el: HTMLAudioElement) => {
    if (disposed) return;
    const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : undefined;

    if (!resolvedTimings) {
      resolvedTimings = await AudioTimingService.getSurahTimings(normReciter, surahNumber, duration);
    }

    // For non-API reciters starting at Ayah >= 2, run/await real audio-valley alignment before seeking
    if (
      ayahNumber >= 2 &&
      !AudioTimingService.hasExactApiTimings(normReciter) &&
      resolvedTimings?.source !== 'audio_aligned' &&
      !disposed
    ) {
      try {
        const offlineBlob = await AudioCacheService.getFullSurahBlob(normReciter, surahNumber);
        const analysisSource = offlineBlob || candidateUrls.find((u) => !u.startsWith('blob:')) || getFullSurahAudioUrl(normReciter, surahNumber);
        if (analysisSource) {
          const refined = await Promise.race([
            AudioTimingService.refineTimingsWithAudioAnalysis(normReciter, surahNumber, analysisSource, duration),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000))
          ]);
          if (refined && !disposed) {
            resolvedTimings = refined;
          }
        }
      } catch {}
    }

    if (!resolvedTimings && duration) {
      resolvedTimings = await AudioTimingService.buildEstimatedTimings(surahNumber, duration, normReciter);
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
      if (!disposed) onStart?.();
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('interrupted')) return;
      await tryNextSource();
    }
  };

  const tryNextSource = async (): Promise<void> => {
    if (disposed || !audio) return;
    if (candidateIdx >= candidateUrls.length) {
      cleanup();
      onError?.('تعذر تشغيل التلاوة الصوتية حالياً');
      return;
    }

    const src = candidateUrls[candidateIdx++];
    seekApplied = false;
    segmentBounds = null;
    if (!src.startsWith('blob:')) {
      audio.crossOrigin = 'anonymous';
    } else {
      audio.removeAttribute('crossorigin');
    }
    audio.src = src;
    audio.load();
  };

  audio.onloadedmetadata = () => {
    if (audio && !disposed) {
      applyBoundsAndPlay(audio);
    }
  };

  audio.ontimeupdate = () => {
    if (disposed || !audio || !segmentBounds || audio.seeking) return;
    if (seekApplied && audio.currentTime < segmentBounds.startSec - 0.5) return;
    if (audio.currentTime >= segmentBounds.endSec - 0.08) {
      cleanup();
      onEnded?.();
    }
  };

  audio.onended = () => {
    if (disposed) return;
    cleanup();
    onEnded?.();
  };

  audio.onerror = () => {
    if (disposed) return;
    tryNextSource();
  };

  (async () => {
    if (disposed) return;
    if (!isSurahAvailableForReciter(normReciter, surahNumber)) {
      cleanup();
      onError?.('هذه السورة غير متوفرة بصوت القارئ المحدد');
      return;
    }

    const primaryUrl = getFullSurahAudioUrl(normReciter, surahNumber);
    const fallbackUrl = getFullSurahAudioFallbackUrl(normReciter, surahNumber);
    const offlineSrc = await AudioCacheService.getFullSurahPlayableSource(normReciter, surahNumber);

    if (disposed || !audio) return;

    const urls: string[] = [];
    if (offlineSrc) urls.push(offlineSrc);
    if (primaryUrl && !urls.includes(primaryUrl)) urls.push(primaryUrl);
    if (fallbackUrl && !urls.includes(fallbackUrl)) urls.push(fallbackUrl);
    candidateUrls = urls;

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

  return {
    stop: () => {
      cleanup();
    },
    pause: () => {
      if (audio && !disposed) {
        audio.pause();
      }
    },
    resume: async () => {
      if (!audio || disposed) return false;
      try {
        await audio.play();
        return true;
      } catch {
        return false;
      }
    },
    getAudioElement: () => audio
  };
}
