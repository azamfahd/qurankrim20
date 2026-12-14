import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { 
  Play, Pause, Volume2, X, Check, Repeat, 
  SkipBack, SkipForward, Download, Trash2, Loader2, CheckCircle,
  FolderDown, Search, Sparkles, Layers, RotateCcw, Clock
} from 'lucide-react';
import { useQuranContext } from '../store/QuranContext';
import { QuranDataService } from '../services/QuranDataService';
import { AudioCacheService, FullSurahDownloadProgress, FullSurahOfflineStatus, PartialSurahDownloadMeta } from '../services/audioCacheService';
import { AudioTimingService, SurahTimingsResult } from '../services/audioTimingService';
import {
  getFullSurahAudioUrl,
  getFullSurahAudioFallbackUrl,
  isSurahAvailableForReciter,
  getReciterName,
  QURAN_RECITERS,
  normalizeReciterId
} from '../../utils/quranAudio';
import { motion, AnimatePresence } from 'framer-motion';
import { DownloadManager } from '../../services/DownloadManager';
import { getCleanSurahName } from './AyahMarker';
import { SURAHS_STATIC_LIST } from '../data/surahsData';

import { MediaSessionService } from '../../services/mediaSessionService';

export const RECITERS = QURAN_RECITERS;

const formatAudioTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const totalSec = Math.floor(seconds);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

const formatMegabytes = (bytes: number): string => {
  if (!bytes || bytes <= 0) return '0.0';
  return (bytes / (1024 * 1024)).toFixed(1);
};

const QuranAudioPlayer = () => {
  const { 
    currentSurah, 
    setSurahAndAyah,
    isAudioPlaying, 
    setIsAudioPlaying, 
    reciter, 
    setReciter,
    playingAyahNumber,
    setPlayingAyahNumber,
    rangeStart,
    setRangeStart,
    rangeEnd,
    setRangeEnd,
    repeatMode,
    setRepeatMode,
    repeatTimes,
    setRepeatTimes,
    continuousPlay,
    playbackRate,
    verseDelay,
    fullSurahTargetAyah,
    setFullSurahTargetAyah,
    playRequestToken,
    startAudioPlayback,
    showAudioModal,
    setShowAudioModal,
    isAudioSessionActive,
    stopAudioPlayback,
    sleepTimerRemainingSec,
    setSleepTimerRemainingSec,
    sleepTimerMinutes,
    setSleepTimer,
  } = useQuranContext();

  const stopAudioPlaybackRef = useRef(stopAudioPlayback);
  stopAudioPlaybackRef.current = stopAudioPlayback;

  const audioRef = useRef<HTMLAudioElement>(null);
  const [surahData, setSurahData] = useState<any>(null);
  const [currentPlayedTimes, setCurrentPlayedTimes] = useState(0);
  const [currentRangePlayedTimes, setCurrentRangePlayedTimes] = useState(0);
  const [searchReciter, setSearchReciter] = useState('');

  // Custom Surahs Batch Download state
  const [showCustomSurahsPicker, setShowCustomSurahsPicker] = useState(false);
  const [selectedBatchSurahs, setSelectedBatchSurahs] = useState<number[]>([1, 18, 36, 67]);
  const [downloadedBatchSurahs, setDownloadedBatchSurahs] = useState<Set<number>>(new Set());
  const [partialBatchMap, setPartialBatchMap] = useState<Record<number, PartialSurahDownloadMeta>>({});
  const [surahSearchQuery, setSurahSearchQuery] = useState('');
  const [isBatchDownloading, setIsBatchDownloading] = useState(false);
  const batchAbortRef = useRef<AbortController | null>(null);
  const [batchDownloadInfo, setBatchDownloadInfo] = useState<{
    totalSurahs: number;
    completedSurahs: number;
    skippedSurahs: number;
    currentSurahNumber: number;
    currentSurahName: string;
    percentage: number;
    loadedBytes: number;
    totalBytes: number;
    isPaused?: boolean;
  } | null>(null);

  // Verse delay waiting states
  const [isWaitingBetweenAyahs, setIsWaitingBetweenAyahs] = useState(false);
  const [waitingCountdown, setWaitingCountdown] = useState(0);

  const delayTimeoutRef = useRef<any>(null);
  const countdownIntervalRef = useRef<any>(null);
  const lastInitializedSurahRef = useRef<number | null>(null);
  const lastPlayTokenRef = useRef<number>(playRequestToken);
  const lastPositionSyncRef = useRef<number>(0);

  // Download/Offline cache states (unified single full-surah MP3 persistence)
  const [fullSurahOfflineStatus, setFullSurahOfflineStatus] = useState<FullSurahOfflineStatus>({ isDownloaded: false, sizeBytes: 0 });
  const [partialStatus, setPartialStatus] = useState<PartialSurahDownloadMeta | null>(null);
  const [fullSurahDownloadProgress, setFullSurahDownloadProgress] = useState<FullSurahDownloadProgress | null>(null);
  const [isFullSurahPlayingFromOffline, setIsFullSurahPlayingFromOffline] = useState(false);
  const [resolvedAudioState, setResolvedAudioState] = useState<{ targetUrl: string; playableSrc: string }>({
    targetUrl: '',
    playableSrc: ''
  });
  const [isUsingFallback, setIsUsingFallback] = useState(false);
  const [audioProgress, setAudioProgress] = useState<{ currentTime: number; duration: number }>({
    currentTime: 0,
    duration: 0
  });
  const [surahTimings, setSurahTimings] = useState<SurahTimingsResult | null>(null);
  const surahTimingsRef = useRef<SurahTimingsResult | null>(null);
  const surahTimingsKeyRef = useRef<string>('');
  const exactTimingSettledKeyRef = useRef<string>('');
  const awaitAudioAlignmentLockRef = useRef<string | null>(null);
  const pendingFullSurahSeekRef = useRef<{ surah: number; reciter: string; ayah: number } | null>(null);
  const postSeekTargetRef = useRef<{ ayah: number; targetSec: number; expiresAt: number } | null>(null);
  const lastUiProgressSyncRef = useRef<number>(0);
  const lastLoopJumpAtRef = useRef<number>(0);
  const lockedRepeatAyahRef = useRef<number>(1);
  const lastListenedTrackedRef = useRef<string>('');
  const sessionListenedAyahsRef = useRef<number>(0);
  const [sessionListenedAyahs, setSessionListenedAyahs] = useState<number>(0);
  const latestAudioSessionRef = useRef<{ isAudioPlaying: boolean; reciter: string }>({
    isAudioPlaying,
    reciter
  });
  latestAudioSessionRef.current = { isAudioPlaying, reciter };

  const applyProgrammaticAyahSeek = (audio: HTMLAudioElement, ayah: number, seekSec: number) => {
    const safeSec = Math.max(0, seekSec);
    postSeekTargetRef.current = {
      ayah,
      targetSec: safeSec,
      expiresAt: Date.now() + 950
    };
    lockedRepeatAyahRef.current = ayah;
    setPlayingAyahNumber(ayah);
    try {
      audio.currentTime = safeSec;
    } catch {}
  };

  const incrementListenedStats = (ayahsDelta = 1) => {
    sessionListenedAyahsRef.current += ayahsDelta;
    setSessionListenedAyahs(sessionListenedAyahsRef.current);
    try {
      const statsStr = localStorage.getItem('quran_stats');
      const stats = statsStr ? JSON.parse(statsStr) : {};
      stats.readAyahs = (stats.readAyahs || 0) + ayahsDelta;
      if (stats.readAyahs >= 6236) {
        stats.khatmas = (stats.khatmas || 0) + Math.floor(stats.readAyahs / 6236);
        stats.readAyahs = stats.readAyahs % 6236;
      }
      const today = new Date().toDateString();
      if (stats.lastReadDate !== today) {
        const lastRead = stats.lastReadDate ? new Date(stats.lastReadDate) : null;
        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);
        stats.streakDays = (lastRead && lastRead.toDateString() === yesterday.toDateString())
          ? (stats.streakDays || 0) + 1
          : 1;
        stats.lastReadDate = today;
      }
      localStorage.setItem('quran_stats', JSON.stringify(stats));
    } catch {}
  };

  const currentSurahMeta = SURAHS_STATIC_LIST.find(s => s.number === currentSurah) || SURAHS_STATIC_LIST[0];
  const currentSurahTotalAyahs = surahData?.number === currentSurah ? (surahData.numberOfAyahs || currentSurahMeta.numberOfAyahs) : currentSurahMeta.numberOfAyahs;

  // Batch download helper functions
  const toggleSelectSurah = (num: number) => {
    setSelectedBatchSurahs(prev => 
      prev.includes(num) ? prev.filter(id => id !== num) : [...prev, num]
    );
  };

  const selectPopularSurahs = () => {
    // Fatihah, Kahf, Yasin, Rahman, Waqiah, Mulk, Ikhlas, Falaq, Nas
    setSelectedBatchSurahs([1, 18, 36, 55, 56, 67, 112, 113, 114]);
  };

  const selectJuzAmma = () => {
    const juzAmmaNumbers: number[] = [];
    for (let i = 78; i <= 114; i++) juzAmmaNumbers.push(i);
    setSelectedBatchSurahs(juzAmmaNumbers);
  };

  const selectAllSurahs = () => {
    if (selectedBatchSurahs.length === SURAHS_STATIC_LIST.length) {
      setSelectedBatchSurahs([]);
    } else {
      setSelectedBatchSurahs(SURAHS_STATIC_LIST.map(s => s.number));
    }
  };

  const refreshDownloadedBatchSurahs = async () => {
    const [downloadedSet, partialMap] = await Promise.all([
      AudioCacheService.getDownloadedFullSurahNumbers(reciter),
      AudioCacheService.getPartialDownloadMap(reciter)
    ]);
    setDownloadedBatchSurahs(downloadedSet);
    setPartialBatchMap(partialMap);
  };

  useEffect(() => {
    if (showCustomSurahsPicker) {
      refreshDownloadedBatchSurahs();
    }
  }, [showCustomSurahsPicker, reciter]);

  const handleStartBatchDownload = async () => {
    if (selectedBatchSurahs.length === 0 || isBatchDownloading) return;
    const controller = new AbortController();
    batchAbortRef.current = controller;
    setIsBatchDownloading(true);

    const orderedSurahs = [...selectedBatchSurahs].sort((a, b) => a - b);
    const totalSurahs = orderedSurahs.length;
    let completedSurahs = 0;
    let skippedSurahs = 0;
    let interruptedByNetwork = false;

    for (const surahNum of orderedSurahs) {
      if (controller.signal.aborted) break;

      if (!isSurahAvailableForReciter(reciter, surahNum)) {
        completedSurahs++;
        skippedSurahs++;
        continue;
      }

      const sMeta = SURAHS_STATIC_LIST.find(s => s.number === surahNum);
      const surahName = sMeta ? getCleanSurahName(sMeta.name) : `السورة ${surahNum}`;

      try {
        const existingStatus = await AudioCacheService.getFullSurahOfflineStatus(reciter, surahNum);
        if (existingStatus.isDownloaded) {
          completedSurahs++;
          skippedSurahs++;
          setBatchDownloadInfo({
            totalSurahs,
            completedSurahs,
            skippedSurahs,
            currentSurahNumber: surahNum,
            currentSurahName: surahName,
            percentage: 100,
            loadedBytes: existingStatus.sizeBytes,
            totalBytes: existingStatus.sizeBytes
          });
          continue;
        }
      } catch {
        // Proceed to download check on storage lookup hiccup
      }

      const existingPartial = await AudioCacheService.getPartialDownloadStatus(reciter, surahNum);
      const initialLoaded = existingPartial?.loadedBytes || 0;
      const initialTotal = existingPartial?.totalBytes || 0;
      const initialPct = initialTotal > 0 ? Math.min(99, Math.round((initialLoaded / initialTotal) * 100)) : 0;

      setBatchDownloadInfo({
        totalSurahs,
        completedSurahs,
        skippedSurahs,
        currentSurahNumber: surahNum,
        currentSurahName: surahName,
        percentage: initialPct,
        loadedBytes: initialLoaded,
        totalBytes: initialTotal
      });

      let surahDone = false;
      try {
        surahDone = await AudioCacheService.downloadFullSurahFile(
          surahNum,
          reciter,
          (prog) => {
            setBatchDownloadInfo(prev => prev ? {
              ...prev,
              percentage: prog.percentage,
              loadedBytes: prog.loadedBytes,
              totalBytes: prog.totalBytes,
              isPaused: prog.status === 'paused'
            } : null);
          },
          controller.signal
        );
        if (surahDone && !controller.signal.aborted) {
          setDownloadedBatchSurahs(prev => {
            const next = new Set(prev);
            next.add(surahNum);
            return next;
          });
        } else if (!surahDone && !controller.signal.aborted && !navigator.onLine) {
          interruptedByNetwork = true;
          break;
        }
      } catch (err) {
        if (controller.signal.aborted) break;
        if (!navigator.onLine) {
          interruptedByNetwork = true;
          break;
        }
        console.warn(`Failed downloading full audio file for surah ${surahNum}:`, err);
      }

      if (controller.signal.aborted) break;

      if (surahDone) {
        completedSurahs++;
        setBatchDownloadInfo(prev => prev ? {
          ...prev,
          completedSurahs,
          percentage: 100
        } : null);
      }
    }

    const wasAborted = controller.signal.aborted;
    batchAbortRef.current = null;
    setIsBatchDownloading(false);
    await checkDownloadStatus();
    await refreshDownloadedBatchSurahs();

    if (wasAborted || interruptedByNetwork) {
      setBatchDownloadInfo(prev => prev ? { ...prev, isPaused: true } : null);
    } else {
      setTimeout(() => {
        setBatchDownloadInfo(null);
      }, 3000);
    }
  };

  const handlePauseBatchDownload = () => {
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    setIsBatchDownloading(false);
    refreshDownloadedBatchSurahs();
  };

  // Reset fallback state and progress when Surah or Reciter changes
  useEffect(() => {
    setIsUsingFallback(false);
    setAudioProgress({ currentTime: 0, duration: 0 });
  }, [currentSurah, reciter]);

  const handleAudioError = async () => {
    if (!isAudioPlaying) return;
    if (!currentAudioSrc || !isSurahAvailableForReciter(reciter, currentSurah)) {
      setIsAudioPlaying(false);
      return;
    }
    console.warn("Audio element source error on:", resolvedAudioSrc || currentAudioSrc);

    const primaryUrl = currentAudioSrc;

    if (isFullSurahPlayingFromOffline) {
      console.warn("Saved offline full-surah blob failed playback; removing corrupted entry and switching to network stream.");
      await AudioCacheService.deleteFullSurahOffline(reciter, currentSurah);
      setIsFullSurahPlayingFromOffline(false);
      setFullSurahOfflineStatus({ isDownloaded: false, sizeBytes: 0 });
      if (navigator.onLine) {
        setResolvedAudioState({ targetUrl: primaryUrl, playableSrc: primaryUrl });
        return;
      }
    }

    const fallbackFullUrl = getFullSurahAudioFallbackUrl(reciter, currentSurah);
    if (!isUsingFallback && fallbackFullUrl && fallbackFullUrl !== primaryUrl) {
      console.log("Attempting fallback full-surah audio URL:", fallbackFullUrl);
      setIsUsingFallback(true);
      setResolvedAudioState({ targetUrl: primaryUrl, playableSrc: fallbackFullUrl });
      return;
    }

    window.dispatchEvent(
      new CustomEvent('show_toast', {
        detail: {
          message: `تعذر تحميل تلاوة سورة ${getCleanSurahName(currentSurahMeta.name)} بصوت ${getReciterName(reciter)} حالياً`,
          type: 'error'
        }
      })
    );
    setIsAudioPlaying(false);
  };

  const checkDownloadStatus = async () => {
    const [fullStatus, partial] = await Promise.all([
      AudioCacheService.getFullSurahOfflineStatus(reciter, currentSurah),
      AudioCacheService.getPartialDownloadStatus(reciter, currentSurah)
    ]);
    setFullSurahOfflineStatus(fullStatus);
    setPartialStatus(fullStatus.isDownloaded ? null : partial);

    const taskId = `quran-full-surah-${currentSurah}-${reciter}`;
    const activeTask = DownloadManager.getTask(taskId);
    if (activeTask && activeTask.status !== 'completed') {
      const loaded = activeTask.loadedBytes ?? partial?.loadedBytes ?? 0;
      const total = activeTask.totalBytes ?? partial?.totalBytes ?? 0;
      setFullSurahDownloadProgress({
        loadedBytes: loaded,
        totalBytes: total,
        percentage: activeTask.progress || 0,
        status: activeTask.status === 'downloading' ? 'downloading' : activeTask.status === 'error' ? 'error' : 'paused',
        error: activeTask.errorMsg
      });
    } else {
      setFullSurahDownloadProgress(null);
    }
  };

  useEffect(() => {
    checkDownloadStatus();
  }, [currentSurah, reciter]);

  useEffect(() => {
    const handleFullSurahCacheEvent = () => {
      checkDownloadStatus();
      if (showCustomSurahsPicker) {
        refreshDownloadedBatchSurahs();
      }
    };
    const handleTaskProgressEvent = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail?.surahNumber === currentSurah && normalizeReciterId(detail?.reciterId) === normalizeReciterId(reciter)) {
        if (detail.progress) {
          setFullSurahDownloadProgress(detail.progress);
          if (detail.progress.status === 'completed') {
            checkDownloadStatus();
          }
        }
      }
    };
    window.addEventListener('quran_full_surah_cache_changed', handleFullSurahCacheEvent);
    window.addEventListener('quran_download_task_progress', handleTaskProgressEvent);
    return () => {
      window.removeEventListener('quran_full_surah_cache_changed', handleFullSurahCacheEvent);
      window.removeEventListener('quran_download_task_progress', handleTaskProgressEvent);
    };
  }, [currentSurah, reciter, showCustomSurahsPicker]);

  const handleDownloadFullSurahOffline = () => {
    const sName = getCleanSurahName(surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name);
    const rName = selectedReciterObj?.name || '';
    const taskId = `quran-full-surah-${currentSurah}-${reciter}`;
    const initialPct = partialStatus && partialStatus.totalBytes > 0
      ? Math.min(99, Math.round((partialStatus.loadedBytes / partialStatus.totalBytes) * 100))
      : 0;

    DownloadManager.addTask({
      id: taskId,
      title: `ملف سورة ${sName} الكامل - ${rName}`,
      type: 'quran-full-surah',
      payload: { surahNumber: currentSurah, reciterId: reciter },
      totalItems: 100,
      initialProgress: initialPct,
      loadedBytes: partialStatus?.loadedBytes || 0,
      totalBytes: partialStatus?.totalBytes || 0,
      execute: async (task, signal) => {
        const ok = await AudioCacheService.downloadFullSurahFile(
          currentSurah,
          reciter,
          (prog) => {
            DownloadManager.updateProgress(task.id, prog.percentage, 100, prog.percentage, prog.loadedBytes, prog.totalBytes);
            setFullSurahDownloadProgress(prog);
            if (prog.status === 'paused' && !signal.aborted) {
              DownloadManager.pauseTask(task.id, prog.error || 'انقطع الاتصال — محفوظ للمواصلة', false);
              AudioCacheService.getPartialDownloadStatus(reciter, currentSurah).then(setPartialStatus);
            } else if (prog.status === 'completed') {
              checkDownloadStatus();
              setTimeout(() => setFullSurahDownloadProgress(null), 3500);
            } else if (prog.status === 'error') {
              AudioCacheService.getPartialDownloadStatus(reciter, currentSurah).then(setPartialStatus);
            }
          },
          signal
        );
        if (!ok && !signal.aborted) {
          const latestPartial = await AudioCacheService.getPartialDownloadStatus(reciter, currentSurah);
          if (latestPartial && latestPartial.loadedBytes > 0) {
            setPartialStatus(latestPartial);
            DownloadManager.pauseTask(task.id, 'توقف مؤقت — اضغط للمواصلة من حيث توقف', false);
            return;
          }
          throw new Error('تعذر إكمال التحميل');
        }
      }
    });
  };

  const handlePauseFullSurahDownload = () => {
    const taskId = `quran-full-surah-${currentSurah}-${reciter}`;
    DownloadManager.pauseTask(taskId, 'متوقف مؤقتاً — تم حفظ التقدم', true);
    AudioCacheService.getPartialDownloadStatus(reciter, currentSurah).then((p) => {
      setPartialStatus(p);
      if (p && p.loadedBytes > 0) {
        const pct = p.totalBytes > 0 ? Math.min(99, Math.round((p.loadedBytes / p.totalBytes) * 100)) : 0;
        setFullSurahDownloadProgress({
          loadedBytes: p.loadedBytes,
          totalBytes: p.totalBytes,
          percentage: pct,
          status: 'paused',
          error: 'تم إيقاف التحميل مؤقتاً مع حفظ ما تم تحميله'
        });
      }
    });
  };

  const handleDeletePartialDownload = async () => {
    DownloadManager.cancelTask(`quran-full-surah-${currentSurah}-${reciter}`, true);
    await AudioCacheService.deletePartialDownload(reciter, currentSurah);
    setPartialStatus(null);
    setFullSurahDownloadProgress(null);
  };

  const handleDeleteFullSurahOffline = async () => {
    await AudioCacheService.deleteFullSurahOffline(reciter, currentSurah);
    setFullSurahOfflineStatus({ isDownloaded: false, sizeBytes: 0 });
    setPartialStatus(null);
    setIsFullSurahPlayingFromOffline(false);
  };

  // Fetch Surah metadata & ayahs for verse-by-verse sync
  useEffect(() => {
    let active = true;
    setSurahData(null);
    const fetchSurah = async () => {
      const data = await QuranDataService.getSurah(currentSurah);
      if (active && data) {
        setSurahData(data);
      }
    };
    fetchSurah();
    return () => {
      active = false;
    };
  }, [currentSurah]);

  // Set default start/end ayah only when switching to a different Surah
  useEffect(() => {
    if (surahData && surahData.number === currentSurah) {
      const totalAyahs = surahData.numberOfAyahs || 7;
      if (lastInitializedSurahRef.current !== currentSurah) {
        lastInitializedSurahRef.current = currentSurah;
        if (playingAyahNumber !== null && playingAyahNumber >= 1 && playingAyahNumber <= totalAyahs) {
          if (repeatMode !== 'range') {
            setRangeStart(playingAyahNumber);
          }
        } else {
          setRangeStart(1);
          if (playingAyahNumber !== null && playingAyahNumber > totalAyahs) {
            setPlayingAyahNumber(null);
          }
        }
        setRangeEnd(totalAyahs);
      } else if (rangeEnd > totalAyahs || !rangeEnd) {
        setRangeEnd(totalAyahs);
      }
    }
  }, [currentSurah, surahData]);

  // Unified Full-Surah single-MP3 URL
  const currentAudioSrc = currentSurah ? getFullSurahAudioUrl(reciter, currentSurah) : '';
  const resolvedAudioSrc = resolvedAudioState.targetUrl === currentAudioSrc ? resolvedAudioState.playableSrc : '';

  // Handle audio source resolution cleanly (IndexedDB offline priority -> MP3Quran CDN stream)
  useEffect(() => {
    let active = true;
    const resolveSource = async () => {
      if (!currentAudioSrc) {
        if (active) {
          setIsFullSurahPlayingFromOffline(false);
          setResolvedAudioState({ targetUrl: '', playableSrc: '' });
        }
        return;
      }

      const offlineFullSrc = await AudioCacheService.getFullSurahPlayableSource(reciter, currentSurah);
      if (!active) return;
      if (offlineFullSrc) {
        setIsFullSurahPlayingFromOffline(true);
        setResolvedAudioState({ targetUrl: currentAudioSrc, playableSrc: offlineFullSrc });
      } else {
        setIsFullSurahPlayingFromOffline(false);
        setResolvedAudioState({ targetUrl: currentAudioSrc, playableSrc: currentAudioSrc });
      }
    };
    resolveSource();
    return () => {
      active = false;
    };
  }, [currentAudioSrc, reciter, currentSurah]);

  // Resolve Surah verse timings whenever audio session is active
  useEffect(() => {
    if (!isAudioSessionActive || !currentSurah) {
      surahTimingsRef.current = null;
      surahTimingsKeyRef.current = '';
      exactTimingSettledKeyRef.current = '';
      setSurahTimings(null);
      return;
    }

    const norm = normalizeReciterId(reciter);
    const timingKey = `${norm}_${currentSurah}`;
    if (surahTimingsKeyRef.current !== timingKey) {
      surahTimingsRef.current = null;
      surahTimingsKeyRef.current = timingKey;
      setSurahTimings(null);
    }

    let active = true;
    const cachedSync = AudioTimingService.getCachedTimingsSync(norm, currentSurah);
    if (cachedSync) {
      surahTimingsRef.current = cachedSync;
      exactTimingSettledKeyRef.current = timingKey;
      setSurahTimings(cachedSync);
    }

    const audio = audioRef.current;
    const knownDuration = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : undefined;

    AudioTimingService.getSurahTimings(norm, currentSurah, knownDuration).then((res) => {
      if (!active) return;
      exactTimingSettledKeyRef.current = timingKey;
      if (res) {
        surahTimingsRef.current = res;
        setSurahTimings(res);
      } else {
        tryApplyPendingFullSurahSeekAndPlay();
      }
    });

    // Eagerly warm real Web Audio valley alignment for non-API reciters (Islam Sobhi, Atallah, etc.)
    if (!AudioTimingService.hasExactApiTimings(norm) && cachedSync?.source !== 'audio_aligned') {
      AudioCacheService.getFullSurahBlob(norm, currentSurah)
        .then((blob) => {
          if (!active) return;
          const source = blob || getFullSurahAudioUrl(norm, currentSurah);
          if (!source) return;
          return AudioTimingService.refineTimingsWithAudioAnalysis(norm, currentSurah, source, knownDuration);
        })
        .catch(() => {});
    }

    const handleTimingsUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (
        detail &&
        detail.reciterId === norm &&
        detail.surahNumber === currentSurah &&
        detail.timings
      ) {
        surahTimingsRef.current = detail.timings;
        setSurahTimings(detail.timings);
      }
    };
    window.addEventListener('quran_timings_updated', handleTimingsUpdated);

    return () => {
      active = false;
      window.removeEventListener('quran_timings_updated', handleTimingsUpdated);
    };
  }, [isAudioSessionActive, reciter, currentSurah]);

  // Register pending verse seek target whenever an explicit Ayah start is requested
  useEffect(() => {
    if (fullSurahTargetAyah !== null && currentSurah) {
      lockedRepeatAyahRef.current = fullSurahTargetAyah;
      pendingFullSurahSeekRef.current = {
        surah: currentSurah,
        reciter: normalizeReciterId(reciter),
        ayah: fullSurahTargetAyah
      };
    }
  }, [fullSurahTargetAyah, currentSurah, reciter, playRequestToken]);

  const triggerBackgroundAudioAnalysisIfNeeded = (normRec: string, sNum: number, duration: number, currentRes: SurahTimingsResult) => {
    if (currentRes.source !== 'smart_estimate') return;
    AudioCacheService.getFullSurahBlob(normRec, sNum)
      .then((blob) => {
        const source = blob || getFullSurahAudioUrl(normRec, sNum);
        if (!source) return;
        return AudioTimingService.refineTimingsWithAudioAnalysis(normRec, sNum, source, duration);
      })
      .catch(() => {});
  };

  const tryApplyPendingFullSurahSeekAndPlay = () => {
    const audio = audioRef.current;
    if (!audio || !isAudioPlaying) return;

    if (!isSurahAvailableForReciter(reciter, currentSurah)) {
      const sName = getCleanSurahName(surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name);
      window.dispatchEvent(
        new CustomEvent('show_toast', {
          detail: {
            message: `سورة ${sName} غير متوفرة بصوت القارئ ${getReciterName(reciter)}`,
            type: 'error'
          }
        })
      );
      setIsAudioPlaying(false);
      return;
    }

    if (!resolvedAudioSrc) return;

    const pending = pendingFullSurahSeekRef.current;
    const normRec = normalizeReciterId(reciter);
    const timingKey = `${normRec}_${currentSurah}`;

    if (pending && pending.surah === currentSurah && pending.reciter === normRec) {
      if (pending.ayah <= 1) {
        if (audio.readyState >= 1) {
          applyProgrammaticAyahSeek(audio, 1, 0);
          pendingFullSurahSeekRef.current = null;
          setFullSurahTargetAyah(null);
        }
        const playPromise = audio.play();
        if (playPromise !== undefined) {
          playPromise.catch((error) => {
            if (error?.name === "AbortError" || error?.message?.includes("interrupted")) return;
            setIsAudioPlaying(false);
          });
        }
        return;
      }

      // Target Ayah > 1: Wait for audio metadata
      if (audio.readyState < 1 || !Number.isFinite(audio.duration) || audio.duration <= 0) {
        audio.pause();
        return;
      }

      const needsAudioAlignment = !AudioTimingService.hasExactApiTimings(normRec);
      let activeTimings = surahTimingsRef.current;

      // For non-API reciters (e.g. Islam Sobhi, Atallah), pause momentarily until Web Audio alignment finishes
      // so playback starts on the exact selected Ayah instead of jumping to a rough estimate
      if (needsAudioAlignment && activeTimings?.source !== 'audio_aligned') {
        audio.pause();
        if (awaitAudioAlignmentLockRef.current === timingKey) {
          return;
        }
        awaitAudioAlignmentLockRef.current = timingKey;
        const durationSnapshot = audio.duration;

        (async () => {
          try {
            const offlineBlob = await AudioCacheService.getFullSurahBlob(normRec, currentSurah);
            const analysisSource = offlineBlob || getFullSurahAudioUrl(normRec, currentSurah);
            const refined = analysisSource
              ? await Promise.race([
                  AudioTimingService.refineTimingsWithAudioAnalysis(normRec, currentSurah, analysisSource, durationSnapshot),
                  new Promise<null>((resolve) => setTimeout(() => resolve(null), 5500))
                ])
              : null;

            const finalTimings =
              refined ||
              surahTimingsRef.current ||
              (await AudioTimingService.buildEstimatedTimings(currentSurah, durationSnapshot, normRec));

            if (finalTimings && surahTimingsKeyRef.current === timingKey) {
              surahTimingsRef.current = finalTimings;
              setSurahTimings(finalTimings);
            }

            const currentPending = pendingFullSurahSeekRef.current;
            const liveAudio = audioRef.current;
            const stillSameSession =
              liveAudio &&
              latestAudioSessionRef.current.isAudioPlaying &&
              normalizeReciterId(latestAudioSessionRef.current.reciter) === normRec &&
              latestStateRef.current.currentSurah === currentSurah;

            if (
              stillSameSession &&
              finalTimings &&
              currentPending &&
              currentPending.surah === currentSurah &&
              currentPending.reciter === normRec
            ) {
              const dur = Number.isFinite(liveAudio.duration) && liveAudio.duration > 0 ? liveAudio.duration : durationSnapshot;
              const seekSec = AudioTimingService.getSeekTimeForAyah(finalTimings, currentPending.ayah, dur);
              applyProgrammaticAyahSeek(liveAudio, currentPending.ayah, seekSec);
              pendingFullSurahSeekRef.current = null;
              setFullSurahTargetAyah(null);
              syncMediaPosition(true);
              liveAudio.play().catch((error) => {
                if (error?.name === "AbortError" || error?.message?.includes("interrupted")) return;
                setIsAudioPlaying(false);
              });
            }
          } finally {
            if (awaitAudioAlignmentLockRef.current === timingKey) {
              awaitAudioAlignmentLockRef.current = null;
            }
          }
        })();
        return;
      }

      if (!activeTimings) {
        if (exactTimingSettledKeyRef.current !== timingKey) {
          audio.pause();
          return;
        }
        AudioTimingService.buildEstimatedTimings(currentSurah, audio.duration, normRec).then((estimated) => {
          if (!estimated || !audioRef.current) return;
          surahTimingsRef.current = estimated;
          setSurahTimings(estimated);
          triggerBackgroundAudioAnalysisIfNeeded(normRec, currentSurah, audioRef.current.duration, estimated);
          const currentPending = pendingFullSurahSeekRef.current;
          if (currentPending && currentPending.surah === currentSurah && currentPending.reciter === normRec) {
            const seekSec = AudioTimingService.getSeekTimeForAyah(estimated, currentPending.ayah, audioRef.current.duration);
            applyProgrammaticAyahSeek(audioRef.current, currentPending.ayah, seekSec);
            pendingFullSurahSeekRef.current = null;
            setFullSurahTargetAyah(null);
            syncMediaPosition(true);
            audioRef.current.play().catch((error) => {
              if (error?.name === "AbortError" || error?.message?.includes("interrupted")) return;
              setIsAudioPlaying(false);
            });
          }
        });
        return;
      }

      const seekSec = AudioTimingService.getSeekTimeForAyah(activeTimings, pending.ayah, audio.duration);
      applyProgrammaticAyahSeek(audio, pending.ayah, seekSec);
      pendingFullSurahSeekRef.current = null;
      setFullSurahTargetAyah(null);
      syncMediaPosition(true);

      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise.catch((error) => {
          if (error?.name === "AbortError" || error?.message?.includes("interrupted")) return;
          setIsAudioPlaying(false);
        });
      }
      return;
    }

    const playPromise = audio.play();
    if (playPromise !== undefined) {
      playPromise.catch((error) => {
        if (error?.name === "AbortError" || error?.message?.includes("interrupted")) return;
        console.warn("Playback notification:", error.message || error);
        setIsAudioPlaying(false);
      });
    }
  };

  // Unified Play / Pause side effect
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isAudioPlaying && !isWaitingBetweenAyahs) {
      if (!isSurahAvailableForReciter(reciter, currentSurah)) {
        tryApplyPendingFullSurahSeekAndPlay();
        return;
      }
      if (!resolvedAudioSrc) return;
      if (playRequestToken !== lastPlayTokenRef.current) {
        lastPlayTokenRef.current = playRequestToken;
      }
      tryApplyPendingFullSurahSeekAndPlay();
    } else if (!isAudioPlaying) {
      audio.pause();
    }
  }, [isAudioPlaying, resolvedAudioSrc, isWaitingBetweenAyahs, playRequestToken, currentSurah, surahTimings, fullSurahTargetAyah, reciter]);

  // Handle speed and delays cleanup
  useEffect(() => {
    if (!isAudioPlaying) {
      setIsWaitingBetweenAyahs(false);
      if (delayTimeoutRef.current) clearTimeout(delayTimeoutRef.current);
      if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
    }
  }, [isAudioPlaying]);

  useEffect(() => {
    if (repeatMode === 'ayah') {
      lockedRepeatAyahRef.current = playingAyahNumber || rangeStart || 1;
    }
  }, [repeatMode]);

  useEffect(() => {
    setIsWaitingBetweenAyahs(false);
    if (delayTimeoutRef.current) clearTimeout(delayTimeoutRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
  }, [currentSurah, playRequestToken]);

  // Reset counters when Surah or Range changes
  useEffect(() => {
    setCurrentPlayedTimes(0);
    setCurrentRangePlayedTimes(0);
  }, [currentSurah, rangeStart, rangeEnd]);

  // Reset single ayah counter when switching to another verse manually or automatically
  useEffect(() => {
    setCurrentPlayedTimes(0);
  }, [playingAyahNumber]);

  useEffect(() => {
    if (repeatMode === 'none') {
      setCurrentPlayedTimes(0);
      setCurrentRangePlayedTimes(0);
    }
  }, [repeatMode]);

  // Sync playback speed with HTML5 audio
  const applyPlaybackRate = () => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  };

  useEffect(() => {
    applyPlaybackRate();
  }, [playbackRate, resolvedAudioSrc]);

  // Sleep Timer countdown & gentle 3-second fade-out
  useEffect(() => {
    if (sleepTimerRemainingSec === null) {
      if (audioRef.current) audioRef.current.volume = 1;
      return;
    }

    if (sleepTimerRemainingSec <= 0) {
      setIsAudioPlaying(false);
      setSleepTimer(null);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.volume = 1;
      }
      return;
    }

    if (audioRef.current) {
      if (sleepTimerRemainingSec === 3) audioRef.current.volume = 0.65;
      else if (sleepTimerRemainingSec === 2) audioRef.current.volume = 0.35;
      else if (sleepTimerRemainingSec === 1) audioRef.current.volume = 0.12;
      else audioRef.current.volume = 1;
    }

    if (!isAudioSessionActive && !isAudioPlaying) {
      return;
    }

    const timer = setInterval(() => {
      setSleepTimerRemainingSec(prev => {
        if (prev === null) return null;
        return Math.max(0, prev - 1);
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [sleepTimerRemainingSec, isAudioPlaying, isAudioSessionActive, setIsAudioPlaying, setSleepTimer, setSleepTimerRemainingSec]);

  // Keep fresh state ref so delayed callbacks and audio events never read stale closures
  const latestStateRef = useRef({
    surahData,
    currentSurah,
    playingAyahNumber,
    rangeStart,
    rangeEnd,
    repeatMode,
    repeatTimes,
    currentPlayedTimes,
    currentRangePlayedTimes,
    continuousPlay,
    verseDelay
  });

  latestStateRef.current = {
    surahData,
    currentSurah,
    playingAyahNumber,
    rangeStart,
    rangeEnd,
    repeatMode,
    repeatTimes,
    currentPlayedTimes,
    currentRangePlayedTimes,
    continuousPlay,
    verseDelay
  };

  const scheduleDelayedJump = (targetSec: number, onAfterSeek?: () => void) => {
    const audio = audioRef.current;
    if (!audio) return;
    const { verseDelay: vDelay } = latestStateRef.current;

    if (delayTimeoutRef.current) clearTimeout(delayTimeoutRef.current);
    if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);

    if (vDelay > 0) {
      audio.pause();
      setIsWaitingBetweenAyahs(true);
      setWaitingCountdown(vDelay);
      let timeLeft = vDelay;
      countdownIntervalRef.current = setInterval(() => {
        timeLeft -= 1;
        setWaitingCountdown(Math.max(0, timeLeft));
      }, 1000);
      delayTimeoutRef.current = setTimeout(() => {
        if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
        setIsWaitingBetweenAyahs(false);
        setWaitingCountdown(0);
        if (audioRef.current) {
          audioRef.current.currentTime = targetSec;
          onAfterSeek?.();
          audioRef.current.play().catch(e => {
            if (e?.name !== "AbortError" && !e?.message?.includes("interrupted")) {
              console.warn("Delayed jump play notice:", e?.message || e);
            }
          });
        }
      }, vDelay * 1000);
    } else {
      audio.currentTime = targetSec;
      onAfterSeek?.();
      audio.play().catch(e => {
        if (e?.name !== "AbortError" && !e?.message?.includes("interrupted")) {
          console.warn("Loop jump play notice:", e?.message || e);
        }
      });
    }
  };

  const findAdjacentAvailableSurah = (fromSurah: number, direction: 1 | -1): number | null => {
    for (let s = fromSurah + direction; s >= 1 && s <= 114; s += direction) {
      if (isSurahAvailableForReciter(reciter, s)) return s;
    }
    return null;
  };

  const advanceToSurah = (targetSurah: number) => {
    const nextMeta = SURAHS_STATIC_LIST.find(s => s.number === targetSurah);
    const nextTotal = nextMeta?.numberOfAyahs || 7;
    lastInitializedSurahRef.current = targetSurah;
    lockedRepeatAyahRef.current = 1;
    postSeekTargetRef.current = null;
    setSurahAndAyah(targetSurah, 1);
    setFullSurahTargetAyah(1);
    setPlayingAyahNumber(1);
    setRangeStart(1);
    setRangeEnd(nextTotal);
    setIsAudioPlaying(true);
  };

  const handleNextAyah = () => {
    const { currentSurah: cSurah, playingAyahNumber: pAyah, continuousPlay: cont } = latestStateRef.current;
    const surahTotal = SURAHS_STATIC_LIST.find(s => s.number === cSurah)?.numberOfAyahs || currentSurahTotalAyahs;
    const audio = audioRef.current;
    const timings = surahTimingsRef.current;

    if (timings && audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      const currentDetected = pAyah || AudioTimingService.findAyahAtTime(timings, audio.currentTime || 0, audio.duration) || 1;
      if (currentDetected < surahTotal) {
        const nextAyah = currentDetected + 1;
        const nextSec = AudioTimingService.getSeekTimeForAyah(timings, nextAyah, audio.duration);
        applyProgrammaticAyahSeek(audio, nextAyah, nextSec);
        syncMediaPosition(true);
        setIsAudioPlaying(true);
        return;
      }
    }
    if ((cont || !timings) && cSurah < 114) {
      const nextAvailable = findAdjacentAvailableSurah(cSurah, 1);
      if (nextAvailable) {
        advanceToSurah(nextAvailable);
      }
    }
  };

  const handlePrevAyah = () => {
    const { currentSurah: cSurah, playingAyahNumber: pAyah } = latestStateRef.current;
    const audio = audioRef.current;
    const timings = surahTimingsRef.current;

    if (timings && audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      const currentDetected = pAyah || AudioTimingService.findAyahAtTime(timings, audio.currentTime || 0, audio.duration) || 1;
      const currentStart = AudioTimingService.getSeekTimeForAyah(timings, currentDetected, audio.duration);
      if (audio.currentTime - currentStart > 3) {
        applyProgrammaticAyahSeek(audio, currentDetected, currentStart);
        syncMediaPosition(true);
        return;
      }
      if (currentDetected > 1) {
        const prevAyah = currentDetected - 1;
        const prevSec = AudioTimingService.getSeekTimeForAyah(timings, prevAyah, audio.duration);
        applyProgrammaticAyahSeek(audio, prevAyah, prevSec);
        syncMediaPosition(true);
        return;
      }
    } else if (audio && audio.currentTime > 5) {
      applyProgrammaticAyahSeek(audio, 1, 0);
      syncMediaPosition(true);
      return;
    }

    if (cSurah > 1) {
      const prevAvailable = findAdjacentAvailableSurah(cSurah, -1);
      if (prevAvailable) {
        advanceToSurah(prevAvailable);
      }
    }
  };

  // Handle full-surah end cleanly (handles full-surah repeat & open-ended ranges ending at last Ayah)
  const handleAudioEnded = () => {
    const {
      currentSurah: cSurah,
      rangeStart: rStart,
      rangeEnd: rEnd,
      repeatMode: rMode,
      repeatTimes: rTimes,
      currentPlayedTimes: cPlayed,
      currentRangePlayedTimes: cRangePlayed,
      continuousPlay: cont
    } = latestStateRef.current;

    const surahTotalCount = SURAHS_STATIC_LIST.find(s => s.number === cSurah)?.numberOfAyahs || currentSurahTotalAyahs;
    incrementListenedStats(surahTotalCount);

    if (rMode === 'ayah') {
      const targetAyah = lockedRepeatAyahRef.current || surahTotalCount;
      if (rTimes === 0 || cPlayed + 1 < rTimes) {
        setCurrentPlayedTimes(prev => prev + 1);
        const timings = surahTimingsRef.current;
        const duration = audioRef.current && Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : undefined;
        const bounds = timings ? AudioTimingService.getAyahSegmentBounds(timings, targetAyah, duration) : null;
        scheduleDelayedJump(bounds ? bounds.startSec : 0, () => setPlayingAyahNumber(targetAyah));
        return;
      }
      setCurrentPlayedTimes(0);
    }

    if (rMode === 'range') {
      if (rTimes === 0 || cRangePlayed + 1 < rTimes) {
        setCurrentRangePlayedTimes(prev => prev + 1);
        const timings = surahTimingsRef.current;
        const duration = audioRef.current && Number.isFinite(audioRef.current.duration) ? audioRef.current.duration : undefined;
        const rangeBounds = (rStart > 1 && timings)
          ? AudioTimingService.getRangeSegmentBounds(timings, rStart, rEnd, duration)
          : null;
        scheduleDelayedJump(rangeBounds ? rangeBounds.startSec : 0, () => setPlayingAyahNumber(rStart));
        return;
      }
      setCurrentRangePlayedTimes(0);
    }

    if (cont && cSurah < 114) {
      const nextAvailable = findAdjacentAvailableSurah(cSurah, 1);
      if (nextAvailable) {
        advanceToSurah(nextAvailable);
        return;
      }
    }
    setIsAudioPlaying(false);
    setPlayingAyahNumber(null);
  };

  const audioCommandActionsRef = useRef({
    next: () => {},
    prev: () => {},
    seek: (_t: number) => {},
    telemetry: () => {}
  });

  const dispatchTelemetrySnapshot = () => {
    const audio = audioRef.current;
    window.dispatchEvent(new CustomEvent('quran_audio_telemetry', {
      detail: {
        currentTime: audio?.currentTime || 0,
        duration: audio && Number.isFinite(audio.duration) ? audio.duration : 0,
        isOffline: isFullSurahPlayingFromOffline,
        isWaiting: isWaitingBetweenAyahs,
        countdown: waitingCountdown,
        sessionAyahsCount: sessionListenedAyahsRef.current,
        repeatCountCurrent: repeatMode === 'ayah' ? currentPlayedTimes : currentRangePlayedTimes,
        timingSource: surahTimingsRef.current?.source || null
      }
    }));
  };

  useEffect(() => {
    dispatchTelemetrySnapshot();
  }, [
    isFullSurahPlayingFromOffline,
    isWaitingBetweenAyahs,
    waitingCountdown,
    sessionListenedAyahs,
    currentRangePlayedTimes,
    currentPlayedTimes,
    repeatMode,
    playingAyahNumber,
    currentSurah,
    isAudioPlaying
  ]);

  useEffect(() => {
    const handleAudioCommand = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail?.action) return;
      if (detail.action === 'next') {
        audioCommandActionsRef.current.next();
      } else if (detail.action === 'prev') {
        audioCommandActionsRef.current.prev();
      } else if (detail.action === 'seek' && typeof detail.seekTime === 'number') {
        audioCommandActionsRef.current.seek(detail.seekTime);
      } else if (detail.action === 'request_telemetry') {
        audioCommandActionsRef.current.telemetry();
      } else if (detail.action === 'stop_from_notification') {
        stopAudioPlaybackRef.current();
      } else if (detail.action === 'stop') {
        if (delayTimeoutRef.current) clearTimeout(delayTimeoutRef.current);
        if (countdownIntervalRef.current) clearInterval(countdownIntervalRef.current);
        setIsWaitingBetweenAyahs(false);
        setWaitingCountdown(0);
        setCurrentPlayedTimes(0);
        setCurrentRangePlayedTimes(0);
        if (audioRef.current) {
          audioRef.current.pause();
          try {
            audioRef.current.currentTime = 0;
          } catch {}
        }
        setAudioProgress({ currentTime: 0, duration: 0 });
        audioCommandActionsRef.current.telemetry();
      }
    };
    window.addEventListener('quran_audio_command', handleAudioCommand);
    return () => {
      window.removeEventListener('quran_audio_command', handleAudioCommand);
    };
  }, []);

  const syncMediaPosition = (force = false) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;

    const state = latestStateRef.current;
    const surahTotalCount = SURAHS_STATIC_LIST.find(s => s.number === state.currentSurah)?.numberOfAyahs || currentSurahTotalAyahs;
    const nowMs = Date.now();

    // Never overwrite verse state or loop bounds while browser MP3 frame seeking is mid-flight
    if (!audio.seeking && !pendingFullSurahSeekRef.current && surahTimingsRef.current) {
      const timings = surahTimingsRef.current;

      // Keep explicit post-seek target Ayah locked until currentTime settles past its start boundary
      const activePostSeek = postSeekTargetRef.current;
      let isPostSeekLocked = false;
      if (activePostSeek) {
        if (nowMs >= activePostSeek.expiresAt || audio.currentTime >= activePostSeek.targetSec + 0.35) {
          postSeekTargetRef.current = null;
        } else if (
          Math.abs(audio.currentTime - activePostSeek.targetSec) > 0.7 ||
          audio.currentTime >= activePostSeek.targetSec - 0.35
        ) {
          isPostSeekLocked = true;
        }
      }

      if (!isPostSeekLocked) {
        // 1. Single-Ayah Loop inside the unified full-surah MP3
        if (state.repeatMode === 'ayah' && isAudioPlaying && !isWaitingBetweenAyahs) {
          const loopAyah = lockedRepeatAyahRef.current || state.playingAyahNumber || 1;
          const bounds = AudioTimingService.getAyahSegmentBounds(timings, loopAyah, audio.duration);
          if (bounds && audio.currentTime >= bounds.endSec - 0.08 && nowMs - lastLoopJumpAtRef.current > 700) {
            lastLoopJumpAtRef.current = nowMs;
            if (state.repeatTimes === 0 || state.currentPlayedTimes + 1 < state.repeatTimes) {
              setCurrentPlayedTimes(prev => prev + 1);
              scheduleDelayedJump(bounds.startSec, () => {
                postSeekTargetRef.current = { ayah: loopAyah, targetSec: bounds.startSec, expiresAt: Date.now() + 900 };
                setPlayingAyahNumber(loopAyah);
              });
              return;
            }
            setCurrentPlayedTimes(0);
            if (loopAyah < surahTotalCount) {
              lockedRepeatAyahRef.current = loopAyah + 1;
              setPlayingAyahNumber(loopAyah + 1);
            }
          }
        }

        // 2. Range A-B Loop inside the unified full-surah MP3
        if (state.repeatMode === 'range' && state.rangeEnd < surahTotalCount && isAudioPlaying && !isWaitingBetweenAyahs) {
          const rangeBounds = AudioTimingService.getRangeSegmentBounds(timings, state.rangeStart, state.rangeEnd, audio.duration);
          if (rangeBounds && audio.currentTime >= rangeBounds.endSec - 0.08 && nowMs - lastLoopJumpAtRef.current > 700) {
            lastLoopJumpAtRef.current = nowMs;
            if (state.repeatTimes === 0 || state.currentRangePlayedTimes + 1 < state.repeatTimes) {
              setCurrentRangePlayedTimes(prev => prev + 1);
              scheduleDelayedJump(rangeBounds.startSec, () => {
                postSeekTargetRef.current = { ayah: state.rangeStart, targetSec: rangeBounds.startSec, expiresAt: Date.now() + 900 };
                setPlayingAyahNumber(state.rangeStart);
              });
              return;
            }
            setCurrentRangePlayedTimes(0);
            if (state.continuousPlay && state.currentSurah < 114) {
              const nextAvailable = findAdjacentAvailableSurah(state.currentSurah, 1);
              if (nextAvailable) {
                advanceToSurah(nextAvailable);
                return;
              }
            }
            audio.pause();
            setIsAudioPlaying(false);
            setPlayingAyahNumber(null);
            return;
          }
        }

        // 3. Live Verse Highlighting + Session Stats Tracking
        const detectedAyah = AudioTimingService.findAyahAtTime(
          timings,
          audio.currentTime || 0,
          audio.duration
        );
        if (detectedAyah && detectedAyah !== state.playingAyahNumber) {
          setPlayingAyahNumber(detectedAyah);
          const verseKey = `${state.currentSurah}:${detectedAyah}`;
          if (lastListenedTrackedRef.current !== verseKey) {
            lastListenedTrackedRef.current = verseKey;
            incrementListenedStats(1);
          }
        }
      }
    }

    const now = Date.now();
    if (force || now - lastUiProgressSyncRef.current >= 250) {
      lastUiProgressSyncRef.current = now;
      setAudioProgress({
        currentTime: audio.currentTime || 0,
        duration: audio.duration
      });
      dispatchTelemetrySnapshot();
    }
    if (!force && now - lastPositionSyncRef.current < 900) return;
    lastPositionSyncRef.current = now;
    MediaSessionService.updatePositionState(audio.duration, audio.currentTime, playbackRate);
  };

  const handleSeekAudio = (newTime: number) => {
    if (!audioRef.current || !Number.isFinite(newTime)) return;
    pendingFullSurahSeekRef.current = null;
    const clampedTime = Math.max(0, newTime);
    if (surahTimingsRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
      const detected = AudioTimingService.findAyahAtTime(surahTimingsRef.current, clampedTime, audioRef.current.duration);
      if (detected) {
        applyProgrammaticAyahSeek(audioRef.current, detected, clampedTime);
      } else {
        audioRef.current.currentTime = clampedTime;
      }
    } else {
      audioRef.current.currentTime = clampedTime;
    }
    syncMediaPosition(true);
  };

  audioCommandActionsRef.current = {
    next: handleNextAyah,
    prev: handlePrevAyah,
    seek: handleSeekAudio,
    telemetry: dispatchTelemetrySnapshot
  };

  // Media Session API remote control mapping
  const selectedReciterObj = RECITERS.find(r => normalizeReciterId(r.id) === normalizeReciterId(reciter)) || RECITERS[0];
  const handlersRef = useRef({
    play: () => setIsAudioPlaying(true),
    pause: () => setIsAudioPlaying(false),
    next: handleNextAyah,
    prev: handlePrevAyah,
    seek: (details: MediaSessionActionDetails) => {
      if (audioRef.current && typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
        handleSeekAudio(details.seekTime);
      }
    }
  });

  useEffect(() => {
    handlersRef.current = {
      play: () => setIsAudioPlaying(true),
      pause: () => setIsAudioPlaying(false),
      next: handleNextAyah,
      prev: handlePrevAyah,
      seek: (details: MediaSessionActionDetails) => {
        if (audioRef.current && typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
          handleSeekAudio(details.seekTime);
        }
      }
    };
  }, [playingAyahNumber, rangeStart, currentSurah, continuousPlay, playbackRate]);

  useEffect(() => {
    if (!isAudioSessionActive && !isAudioPlaying) return;
    const activeAyah = playingAyahNumber || rangeStart;
    const displaySurahName = surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name;
    MediaSessionService.updateMetadata({
      title: `سورة ${getCleanSurahName(displaySurahName)} - آية ${activeAyah}`,
      artist: selectedReciterObj.name,
      album: 'القرآن الكريم - رفيقك القرآني'
    }, {
      onPlay: () => handlersRef.current.play(),
      onPause: () => handlersRef.current.pause(),
      onStop: () => stopAudioPlaybackRef.current(),
      onPrevious: () => handlersRef.current.prev(),
      onNext: () => handlersRef.current.next(),
      onSeek: (details) => handlersRef.current.seek(details)
    });
  }, [isAudioSessionActive, isAudioPlaying, playingAyahNumber, rangeStart, surahData, currentSurah, currentSurahMeta.name, reciter]);

  useEffect(() => {
    MediaSessionService.setPlaybackState(
      isAudioPlaying ? 'playing' : isAudioSessionActive ? 'paused' : 'none'
    );
  }, [isAudioPlaying, isAudioSessionActive]);

  useEffect(() => {
    return () => {
      MediaSessionService.setPlaybackState('none');
    };
  }, []);

  const filteredReciters = RECITERS.filter(r => 
    r.name.includes(searchReciter) || r.sub.includes(searchReciter)
  );

  return (
    <>
      {/* Persistent Hidden Audio Engine (Never unmounted during navigation or immersive mode) */}
      <audio 
        ref={audioRef} 
        src={resolvedAudioSrc || undefined} 
        crossOrigin={!resolvedAudioSrc || resolvedAudioSrc.startsWith('blob:') ? undefined : 'anonymous'}
        preload="auto"
        onEnded={handleAudioEnded}
        onPlay={() => {
          applyPlaybackRate();
          syncMediaPosition(true);
        }}
        onLoadedMetadata={() => {
          applyPlaybackRate();
          if (audioRef.current && Number.isFinite(audioRef.current.duration) && audioRef.current.duration > 0) {
            const normRec = normalizeReciterId(reciter);
            const dur = audioRef.current.duration;
            if (!surahTimingsRef.current) {
              AudioTimingService.getSurahTimings(normRec, currentSurah, dur).then((res) => {
                if (res) {
                  surahTimingsRef.current = res;
                  setSurahTimings(res);
                  triggerBackgroundAudioAnalysisIfNeeded(normRec, currentSurah, dur, res);
                }
                tryApplyPendingFullSurahSeekAndPlay();
              });
            } else {
              triggerBackgroundAudioAnalysisIfNeeded(normRec, currentSurah, dur, surahTimingsRef.current);
              tryApplyPendingFullSurahSeekAndPlay();
            }
          }
          syncMediaPosition(true);
        }}
        onSeeked={() => syncMediaPosition(true)}
        onDurationChange={() => syncMediaPosition(true)}
        onTimeUpdate={() => syncMediaPosition(false)}
        onError={handleAudioError}
      />

      {/* Advanced Audio Settings Panel Modal */}
      {createPortal(
        <AnimatePresence>
          {showAudioModal && (
            <motion.div 
              key="quran-audio-settings-wrapper"
              className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-5"
            >
              {/* Backdrop */}
              <motion.div
                key="quran-audio-settings-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowAudioModal(false)}
                className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              />

              {/* Modal Container */}
              <motion.div
                key="quran-audio-settings-container"
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="relative w-full max-w-xl md:max-w-3xl lg:max-w-4xl max-h-[90vh] flex flex-col bg-white dark:bg-gray-900 rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 z-[10000] text-right overflow-hidden"
                dir="rtl"
              >
                {/* Modal Header */}
                <div className="flex justify-between items-center px-5 sm:px-6 py-4 border-b border-gray-100 dark:border-gray-800/80 bg-gray-50/50 dark:bg-gray-800/30 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-cyan-500/10 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 flex items-center justify-center border border-cyan-500/20">
                      <Volume2 size={18} />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-base">المشغل الصوتي وإعدادات التلاوة</h3>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">التحكم في القراء، سرعة الصوت، ونظام تكرار الحفظ</p>
                    </div>
                  </div>

                  <button 
                    onClick={() => setShowAudioModal(false)} 
                    className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>

                {/* Modal Body - Scrollable Content */}
                <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 custom-scrollbar">
                  
                  {/* Top: Rich Playback Controller Card */}
                  <div className="relative overflow-hidden bg-gradient-to-br from-amber-500/10 via-emerald-500/5 to-cyan-500/10 dark:from-amber-500/15 dark:via-emerald-500/10 dark:to-cyan-500/15 p-4 sm:p-5 rounded-2xl border border-amber-500/25 shadow-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-amber-500/20">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm sm:text-base font-black text-gray-900 dark:text-amber-100">
                            سورة {getCleanSurahName(surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name)}
                          </span>
                          <span className="text-xs px-2.5 py-0.5 rounded-lg bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 font-bold border border-emerald-500/30">
                            الآية {playingAyahNumber || rangeStart || 1} من {currentSurahTotalAyahs}
                          </span>
                          {isFullSurahPlayingFromOffline && (
                            <span className="text-[11px] px-2 py-0.5 rounded-lg bg-teal-500/20 text-teal-800 dark:text-teal-200 border border-teal-500/30 font-bold flex items-center gap-1">
                              <CheckCircle size={11} /> محفوظ محلياً أوفلاين
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-600 dark:text-gray-300 mt-1 flex items-center gap-2">
                          <span>القارئ الحالي:</span>
                          <span className="font-bold text-[var(--color-primary)]">{selectedReciterObj.name}</span>
                          {selectedReciterObj.sub && (
                            <span className="text-[10px] text-gray-400">({selectedReciterObj.sub})</span>
                          )}
                        </div>
                      </div>

                      {/* Status badge */}
                      <div className="flex items-center gap-2">
                        {isWaitingBetweenAyahs ? (
                          <span className="text-xs px-3 py-1 rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1.5 border border-amber-500/30">
                            انتظار للترديد: {waitingCountdown} ثانية
                          </span>
                        ) : isAudioPlaying ? (
                          <span className="text-xs px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1.5 border border-emerald-500/30">
                            جارٍ التلاوة المتصلة
                          </span>
                        ) : (
                          <span className="text-xs px-3 py-1 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-500 dark:text-gray-400 font-medium">
                            متوقف
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Full-Surah Scrubbing Timeline */}
                    <div className="pt-3 pb-1 space-y-1.5" dir="ltr">
                      <input
                        type="range"
                        min={0}
                        max={audioProgress.duration > 0 ? audioProgress.duration : 100}
                        step={0.5}
                        value={audioProgress.duration > 0 ? Math.min(audioProgress.currentTime, audioProgress.duration) : 0}
                        disabled={audioProgress.duration <= 0}
                        onChange={(e) => handleSeekAudio(Number(e.target.value))}
                        className="w-full h-1.5 accent-emerald-600 cursor-pointer rounded-full bg-gray-200 dark:bg-gray-700 disabled:opacity-50"
                        aria-label="تقديم أو تأخير تلاوة السورة"
                      />
                      <div className="flex justify-between items-center text-[11px] font-bold text-gray-500 dark:text-gray-400 tabular-nums">
                        <span>{formatAudioTime(audioProgress.currentTime)}</span>
                        <span>{audioProgress.duration > 0 ? formatAudioTime(audioProgress.duration) : '--:--'}</span>
                      </div>
                    </div>

                    {/* Main Playback Control Bar */}
                    <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 pt-4" dir="ltr">
                      {/* Previous Ayah / Previous Surah */}
                      <button
                        onClick={handlePrevAyah}
                        disabled={surahTimings
                          ? (currentSurah === 1 && (playingAyahNumber || 1) <= 1 && audioProgress.currentTime <= 3)
                          : (currentSurah === 1 && audioProgress.currentTime <= 5)}
                        className="min-h-[44px] px-3 sm:px-3.5 py-2.5 rounded-2xl bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 text-gray-700 dark:text-gray-200 transition-all cursor-pointer active:scale-95 shadow-xs border border-gray-200/70 dark:border-gray-700 flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
                        title={!surahTimings ? "السورة السابقة أو بداية السورة" : "الآية السابقة"}
                      >
                        <SkipBack size={18} />
                        <span className="hidden sm:inline">{!surahTimings ? 'السورة السابقة' : 'السابقة'}</span>
                      </button>

                      {/* Play/Pause Main Button */}
                      <button
                        onClick={() => setIsAudioPlaying(!isAudioPlaying)}
                        className={`min-h-[44px] px-5 sm:px-7 py-2.5 rounded-2xl font-bold transition-all cursor-pointer flex items-center gap-2 active:scale-95 text-sm sm:text-base shadow-md whitespace-nowrap ${
                          isAudioPlaying
                            ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                        }`}
                        title={isAudioPlaying ? "إيقاف مؤقت" : "تشغيل"}
                      >
                        {isAudioPlaying ? (
                          <>
                            <Pause size={20} />
                            <span>إيقاف مؤقت</span>
                          </>
                        ) : (
                          <>
                            <Play size={20} className="ml-0.5" />
                            <span>تشغيل السورة</span>
                          </>
                        )}
                      </button>

                      {/* Next Ayah / Next Surah */}
                      <button
                        onClick={handleNextAyah}
                        disabled={surahTimings
                          ? (currentSurah === 114 && (playingAyahNumber || 1) >= currentSurahTotalAyahs)
                          : currentSurah >= 114}
                        className="min-h-[44px] px-3 sm:px-3.5 py-2.5 rounded-2xl bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 text-gray-700 dark:text-gray-200 transition-all cursor-pointer active:scale-95 shadow-xs border border-gray-200/70 dark:border-gray-700 flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
                        title={!surahTimings ? "السورة التالية" : "الآية التالية"}
                      >
                        <span className="hidden sm:inline">{!surahTimings ? 'السورة التالية' : 'التالية'}</span>
                        <SkipForward size={18} />
                      </button>

                      {/* Restart Surah from Beginning */}
                      <button
                        onClick={() => startAudioPlayback(currentSurah, 1, { fromSurahStart: true, preserveRepeat: true })}
                        className="min-h-[44px] px-3.5 py-2.5 rounded-2xl border transition-all cursor-pointer active:scale-95 flex items-center gap-1.5 text-xs font-bold whitespace-nowrap bg-emerald-600 text-white border-emerald-500 shadow-sm hover:bg-emerald-700"
                        title="تشغيل السورة من البداية"
                        dir="rtl"
                      >
                        <RotateCcw size={16} />
                        <span>إعادة السورة كاملة</span>
                      </button>
                    </div>
                  </div>

                  {/* Two-Column Responsive Settings Layout */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
                    
                    {/* Column 1: Playback, Speed, Delay & Memorization */}
                    <div className="space-y-4">
                      
                      {/* Verse Range & Repetition Settings */}
                      <div className="bg-gray-50 dark:bg-gray-800/60 p-4 rounded-2xl border border-gray-100 dark:border-gray-700/50 space-y-3.5 text-xs">
                        <div className="flex items-center justify-between font-bold text-gray-800 dark:text-gray-200">
                          <span className="flex items-center gap-1.5">
                            <Repeat size={14} className="text-[var(--color-primary)]" />
                            تحديد نطاق الآيات والتكرار
                          </span>
                          <span className="text-[var(--color-primary)] font-bold">
                            {currentSurahTotalAyahs} آية
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="block text-gray-500 dark:text-gray-400 mb-1 font-medium">من الآية:</label>
                            <input 
                              type="number" 
                              min={1} 
                              max={rangeEnd}
                              value={rangeStart}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(Number(e.target.value), rangeEnd));
                                setRangeStart(val);
                              }}
                              className="w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-2.5 font-bold text-center outline-none focus:border-[var(--color-primary)] text-gray-800 dark:text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-gray-500 dark:text-gray-400 mb-1 font-medium">إلى الآية:</label>
                            <input 
                              type="number" 
                              min={rangeStart} 
                              max={currentSurahTotalAyahs}
                              value={rangeEnd}
                              onChange={(e) => {
                                const val = Math.max(rangeStart, Math.min(Number(e.target.value), currentSurahTotalAyahs));
                                setRangeEnd(val);
                              }}
                              className="w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl p-2.5 font-bold text-center outline-none focus:border-[var(--color-primary)] text-gray-800 dark:text-white"
                            />
                          </div>
                        </div>

                          {/* Repetition Mode */}
                          <div className="pt-2 border-t border-gray-200/60 dark:border-gray-700/60 space-y-2">
                            <span className="text-gray-600 dark:text-gray-300 font-bold block">نمط التكرار (للحفظ والمراجعة):</span>
                            <div className="grid grid-cols-3 gap-1.5">
                              <button
                                onClick={() => setRepeatMode('none')}
                                className={`py-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer ${
                                  repeatMode === 'none' 
                                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]' 
                                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 bg-white dark:bg-gray-900'
                                }`}
                              >
                                بدون تكرار
                              </button>
                              <button
                                onClick={() => {
                                  lockedRepeatAyahRef.current = playingAyahNumber || rangeStart || 1;
                                  setRepeatMode('ayah');
                                  if (repeatTimes === 1) setRepeatTimes(3);
                                }}
                                className={`py-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer ${
                                  repeatMode === 'ayah' 
                                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]' 
                                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 bg-white dark:bg-gray-900'
                                }`}
                              >
                                تكرار الآية
                              </button>
                              <button
                                onClick={() => {
                                  setRepeatMode('range');
                                  if (repeatTimes === 1) setRepeatTimes(3);
                                  if (playingAyahNumber === null || playingAyahNumber < rangeStart || playingAyahNumber > rangeEnd) {
                                    startAudioPlayback(currentSurah, rangeStart, { preserveRepeat: true, customRange: { start: rangeStart, end: rangeEnd, repeatCount: repeatTimes === 1 ? 3 : repeatTimes } });
                                  }
                                }}
                                className={`py-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer ${
                                  repeatMode === 'range' 
                                    ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]' 
                                    : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-400 bg-white dark:bg-gray-900'
                                }`}
                              >
                                {rangeStart === 1 && rangeEnd === currentSurahTotalAyahs ? 'تكرار السورة' : 'تكرار النطاق'}
                              </button>
                            </div>

                            {repeatMode !== 'none' && (
                              <div className="mt-2.5 flex items-center justify-between pt-1">
                                <span className="text-gray-500 font-medium">عدد مرات التكرار:</span>
                                <div className="flex gap-1">
                                  {[2, 3, 5, 10, 0].map(times => (
                                    <button
                                      key={times}
                                      onClick={() => setRepeatTimes(times)}
                                      className={`px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                                        repeatTimes === times 
                                          ? 'bg-[var(--color-primary)] text-white border-[var(--color-primary)] shadow-xs' 
                                          : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                                      }`}
                                    >
                                      {times === 0 ? '∞ دائم' : `${times}x`}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                      {/* Sleep Timer Control Box */}
                      <div className="bg-gray-50 dark:bg-gray-800/60 p-4 rounded-2xl border border-gray-100 dark:border-gray-700/50 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between font-bold text-gray-800 dark:text-gray-200">
                          <span className="flex items-center gap-1.5">
                            <Clock size={14} className="text-amber-600 dark:text-amber-400" />
                            مؤقت النوم (إيقاف تلقائي)
                          </span>
                          <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                            {sleepTimerRemainingSec !== null ? formatAudioTime(sleepTimerRemainingSec) : 'غير مفعل'}
                          </span>
                        </div>
                        <div className="grid grid-cols-5 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSleepTimer(null)}
                            className={`py-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer ${
                              sleepTimerMinutes === null
                                ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-800 dark:border-gray-200'
                                : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                            }`}
                          >
                            إيقاف
                          </button>
                          {[15, 30, 45, 60].map((mins) => (
                            <button
                              key={mins}
                              type="button"
                              onClick={() => setSleepTimer(mins)}
                              className={`py-2 rounded-xl border text-center font-bold text-xs transition-all cursor-pointer tabular-nums ${
                                sleepTimerMinutes === mins
                                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                  : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                              }`}
                            >
                              {mins} د
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Column 2: Reciters Selector & Offline Cache */}
                    <div className="space-y-4">
                      
                      {/* Reciters Selection Box */}
                      <div className="bg-gray-50 dark:bg-gray-800/60 p-4 rounded-2xl border border-gray-100 dark:border-gray-700/50 space-y-3 text-xs">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-gray-800 dark:text-gray-200 text-xs">اختيار القارئ المفضل:</span>
                          <span className="text-[11px] text-[var(--color-primary)] font-bold">{selectedReciterObj.name}</span>
                        </div>

                        <input 
                          type="text"
                          placeholder="ابحث عن اسم القارئ أو الرواية..."
                          value={searchReciter}
                          onChange={(e) => setSearchReciter(e.target.value)}
                          className="w-full bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl px-3.5 py-2 text-xs outline-none focus:border-[var(--color-primary)] text-gray-850 dark:text-white"
                        />

                        <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar pr-1">
                          {filteredReciters.map((r) => (
                            <button
                              key={r.id}
                              onClick={() => setReciter(r.id)}
                              className={`w-full text-right flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                                reciter === r.id 
                                  ? 'bg-[var(--color-primary)]/15 text-[var(--color-primary-dark)] dark:text-white font-black border border-[var(--color-primary)]/30 shadow-xs' 
                                  : 'bg-white dark:bg-gray-900/60 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-100 dark:border-gray-800'
                              }`}
                            >
                              <div>
                                <div className="font-bold">{r.name}</div>
                                {r.sub && <div className="text-[10px] text-gray-400 mt-0.5">{r.sub}</div>}
                              </div>
                              {reciter === r.id && (
                                <div className="w-6 h-6 rounded-full bg-[var(--color-primary)] text-white flex items-center justify-center shrink-0">
                                  <Check size={14} />
                                </div>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Unified Offline Download Panel (Single Complete Surah MP3 File) */}
                      <div className="bg-emerald-50/50 dark:bg-emerald-950/15 p-4 rounded-2xl border border-emerald-200/70 dark:border-emerald-900/35 text-xs space-y-3">
                        <div className="flex items-center justify-between gap-2 font-bold text-gray-800 dark:text-gray-200">
                          <span className="flex items-center gap-1.5">
                            <Download size={15} className="text-emerald-600 dark:text-emerald-400" />
                            <span>الاستماع دون اتصال بالإنترنت (أوفلاين)</span>
                          </span>
                          {fullSurahOfflineStatus.isDownloaded ? (
                            <span className="text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 rounded-full font-bold flex items-center gap-1 shrink-0">
                              <CheckCircle size={12} />
                              محملة كاملة ({formatMegabytes(fullSurahOfflineStatus.sizeBytes)} م.ب)
                            </span>
                          ) : (
                            <span className="text-[10px] text-gray-500 dark:text-gray-400 shrink-0">غير محملة</span>
                          )}
                        </div>

                        {fullSurahDownloadProgress ? (
                          <div className="space-y-2 pt-0.5">
                            <div className="flex justify-between items-center text-[11px] text-gray-600 dark:text-gray-300">
                              <span className="flex items-center gap-1.5 font-bold">
                                {fullSurahDownloadProgress.status === 'downloading' ? (
                                  <Loader2 size={13} className="animate-spin text-emerald-600" />
                                ) : fullSurahDownloadProgress.status === 'paused' ? (
                                  <Pause size={13} className="text-amber-600" />
                                ) : null}
                                <span className="tabular-nums">
                                  {fullSurahDownloadProgress.status === 'paused' ? 'متوقف مؤقتاً:' : 'جاري حفظ'} سورة {getCleanSurahName(surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name)}:{' '}
                                  {fullSurahDownloadProgress.totalBytes > 0
                                    ? `${formatMegabytes(fullSurahDownloadProgress.loadedBytes)} / ${formatMegabytes(fullSurahDownloadProgress.totalBytes)} م.ب`
                                    : `${formatMegabytes(fullSurahDownloadProgress.loadedBytes)} م.ب`}
                                </span>
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                                  {fullSurahDownloadProgress.percentage}%
                                </span>
                                {fullSurahDownloadProgress.status === 'downloading' && (
                                  <button
                                    type="button"
                                    onClick={handlePauseFullSurahDownload}
                                    className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 font-bold cursor-pointer flex items-center gap-1"
                                  >
                                    <Pause size={10} />
                                    <span>إيقاف مؤقت</span>
                                  </button>
                                )}
                                {(fullSurahDownloadProgress.status === 'paused' || fullSurahDownloadProgress.status === 'error') && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={handleDownloadFullSurahOffline}
                                      className="text-[10px] px-2 py-0.5 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 font-bold cursor-pointer flex items-center gap-1"
                                    >
                                      <Play size={10} />
                                      <span>مواصلة</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleDeletePartialDownload}
                                      className="p-1 rounded-md bg-red-500/10 text-red-600 hover:bg-red-500/20 cursor-pointer"
                                      title="حذف الجزء المحفوظ"
                                    >
                                      <Trash2 size={11} />
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="w-full bg-gray-200 dark:bg-gray-700 h-2 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-200 ${
                                  fullSurahDownloadProgress.status === 'paused' ? 'bg-amber-500' : 'bg-emerald-600 dark:bg-emerald-400'
                                }`}
                                style={{ width: `${fullSurahDownloadProgress.percentage}%` }}
                              />
                            </div>
                            {fullSurahDownloadProgress.status === 'paused' && (
                              <p className="text-[11px] text-amber-700 dark:text-amber-300 font-bold">
                                {fullSurahDownloadProgress.error || 'متوقف مؤقتاً — يمكنك المواصلة في أي وقت دون فقدان التقدم'}
                              </p>
                            )}
                            {fullSurahDownloadProgress.status === 'completed' && (
                              <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                                تم حفظ سورة {getCleanSurahName(surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name)} بنجاح وتعمل الآن محلياً دون إنترنت!
                              </p>
                            )}
                            {fullSurahDownloadProgress.status === 'error' && (
                              <p className="text-[11px] text-red-600 dark:text-red-400 font-bold">
                                {fullSurahDownloadProgress.error}
                              </p>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            {!isSurahAvailableForReciter(reciter, currentSurah) ? (
                              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-900 dark:text-amber-200 text-center font-bold">
                                هذه السورة غير متوفرة بصوت القارئ {selectedReciterObj.name}
                              </div>
                            ) : !fullSurahOfflineStatus.isDownloaded ? (
                              partialStatus && partialStatus.loadedBytes > 0 ? (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={handleDownloadFullSurahOffline}
                                    className="flex-1 py-2.5 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                                  >
                                    <Play size={14} />
                                    <span>مواصلة التحميل ({formatMegabytes(partialStatus.loadedBytes)} م.ب محفوظة)</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={handleDeletePartialDownload}
                                    className="p-2.5 bg-red-500/10 hover:bg-red-500/20 text-red-600 rounded-xl border border-red-200 dark:border-red-900/30 cursor-pointer"
                                    title="حذف الجزء المحفوظ"
                                  >
                                    <Trash2 size={14} />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={handleDownloadFullSurahOffline}
                                  className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-colors shadow-xs cursor-pointer active:scale-98"
                                >
                                  <Download size={15} />
                                  <span>
                                    تحميل سورة {getCleanSurahName(surahData?.number === currentSurah ? surahData.name : currentSurahMeta.name)} كاملة أوفلاين
                                  </span>
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={handleDeleteFullSurahOffline}
                                className="w-full py-2 px-4 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/30 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Trash2 size={14} />
                                <span>حذف ملف السورة المحمل ({formatMegabytes(fullSurahOfflineStatus.sizeBytes)} م.ب)</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => setShowCustomSurahsPicker(true)}
                              className="w-full py-2 px-3 bg-white dark:bg-gray-900 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-700 dark:text-gray-300 border border-gray-200 dark:border-gray-700 rounded-xl font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer text-xs"
                            >
                              <FolderDown size={14} className="text-emerald-600 dark:text-emerald-400" />
                              <span>تحديد وتحميل سور أخرى مع هذا القارئ</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                  </div>
                </div>

                {/* Modal Footer */}
                <div className="px-5 sm:px-6 py-3.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-800/40 flex justify-end shrink-0">
                  <button
                    onClick={() => setShowAudioModal(false)}
                    className="px-6 py-2 rounded-xl bg-[var(--color-primary)] text-white font-bold text-xs sm:text-sm hover:opacity-90 transition-opacity cursor-pointer shadow-xs"
                  >
                    حفظ وإغلاق
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* Sub-Modal: Custom Surahs Audio Batch Downloader */}
      {createPortal(
        <AnimatePresence>
          {showCustomSurahsPicker && (
            <motion.div 
              key="quran-custom-surahs-wrapper"
              className="fixed inset-0 z-[10005] flex items-center justify-center p-3 sm:p-5"
            >
              {/* Backdrop */}
              <motion.div
                key="quran-custom-surahs-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => !isBatchDownloading && setShowCustomSurahsPicker(false)}
                className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              />

              {/* Modal Card */}
              <motion.div
                key="quran-custom-surahs-card"
                initial={{ opacity: 0, scale: 0.95, y: 15 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 15 }}
                className="relative w-full max-w-lg md:max-w-2xl max-h-[88vh] flex flex-col bg-white dark:bg-gray-900 rounded-3xl shadow-2xl border border-gray-100 dark:border-gray-800 z-[10010] text-right overflow-hidden"
                dir="rtl"
              >
                {/* Header */}
                <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 dark:border-gray-800 bg-gray-50/50 dark:bg-gray-800/30 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/20">
                      <FolderDown size={18} />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-base">تحميل السور كاملة للاستماع أوفلاين</h3>
                      <p className="text-[11px] text-gray-500 dark:text-gray-400">
                        القارئ المحدد: <span className="font-bold text-[var(--color-primary)]">{selectedReciterObj.name}</span> — يتم حفظ كل سورة كملف واحد كامل
                      </p>
                    </div>
                  </div>

                  <button 
                    onClick={() => !isBatchDownloading && setShowCustomSurahsPicker(false)} 
                    disabled={isBatchDownloading}
                    className="p-2 rounded-xl text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 cursor-pointer disabled:opacity-40 transition-colors"
                  >
                    <X size={20} />
                  </button>
                </div>

                {/* Body Content */}
                <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 custom-scrollbar text-xs">
                  
                  {/* Quick Filters / Shortcuts */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-gray-500 font-bold ml-1">تحديد سريع:</span>
                    <button
                      type="button"
                      onClick={selectPopularSurahs}
                      disabled={isBatchDownloading}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-800 dark:text-amber-200 font-bold border border-amber-500/30 hover:bg-amber-500/25 transition-colors cursor-pointer flex items-center gap-1 text-[11px]"
                    >
                      <Sparkles size={12} />
                      السور المشهورة
                    </button>
                    <button
                      type="button"
                      onClick={selectJuzAmma}
                      disabled={isBatchDownloading}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 text-cyan-800 dark:text-cyan-200 font-bold border border-cyan-500/30 hover:bg-cyan-500/25 transition-colors cursor-pointer flex items-center gap-1 text-[11px]"
                    >
                      <Layers size={12} />
                      جزء عمّ (37 سورة)
                    </button>
                    <button
                      type="button"
                      onClick={selectAllSurahs}
                      disabled={isBatchDownloading}
                      className="px-2.5 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 font-bold border border-gray-200 dark:border-gray-700 hover:bg-gray-200 transition-colors cursor-pointer text-[11px]"
                    >
                      {selectedBatchSurahs.length === SURAHS_STATIC_LIST.length ? 'إلغاء تحديد الكل' : 'تحديد كل السور (114)'}
                    </button>
                  </div>

                  {/* Search Input */}
                  <div className="relative">
                    <Search size={14} className="absolute right-3.5 top-3 text-gray-400" />
                    <input
                      type="text"
                      placeholder="ابحث عن السورة بالاسم أو الرقم..."
                      value={surahSearchQuery}
                      onChange={(e) => setSurahSearchQuery(e.target.value)}
                      disabled={isBatchDownloading}
                      className="w-full bg-gray-50 dark:bg-gray-800/80 border border-gray-200 dark:border-gray-700 rounded-xl pr-9 pl-3.5 py-2 text-xs outline-none focus:border-[var(--color-primary)] text-gray-800 dark:text-white"
                    />
                  </div>

                  {/* Batch Download Progress Status (If active or paused) */}
                  {batchDownloadInfo && (
                    <div className={`p-3.5 rounded-2xl border space-y-2 ${
                      batchDownloadInfo.isPaused
                        ? 'bg-amber-500/10 border-amber-500/30'
                        : 'bg-emerald-500/10 dark:bg-emerald-500/15 border-emerald-500/30'
                    }`}>
                      <div className="flex items-center justify-between gap-2 font-bold">
                        <span className={`flex items-center gap-2 ${
                          batchDownloadInfo.isPaused ? 'text-amber-800 dark:text-amber-200' : 'text-emerald-800 dark:text-emerald-200'
                        }`}>
                          {batchDownloadInfo.isPaused ? (
                            <Pause size={14} className="text-amber-600" />
                          ) : (
                            <Loader2 size={14} className="animate-spin text-emerald-600" />
                          )}
                          {batchDownloadInfo.isPaused
                            ? `توقف مؤقت عند ${batchDownloadInfo.currentSurahName} — التقدم محفوظ للمواصلة`
                            : `جاري حفظ ملف: ${batchDownloadInfo.currentSurahName} (${Math.min(batchDownloadInfo.completedSurahs + 1, batchDownloadInfo.totalSurahs)} من ${batchDownloadInfo.totalSurahs})`}
                        </span>
                        <span className="text-emerald-700 dark:text-emerald-300 font-black tabular-nums">
                          {batchDownloadInfo.percentage}%
                        </span>
                      </div>
                      {batchDownloadInfo.loadedBytes > 0 && (
                        <div className="text-[11px] text-gray-600 dark:text-gray-300 font-medium tabular-nums">
                          {batchDownloadInfo.totalBytes > 0
                            ? `${formatMegabytes(batchDownloadInfo.loadedBytes)} / ${formatMegabytes(batchDownloadInfo.totalBytes)} م.ب`
                            : `${formatMegabytes(batchDownloadInfo.loadedBytes)} م.ب`}
                        </div>
                      )}
                      <div className="w-full bg-gray-200 dark:bg-gray-700 h-2 rounded-full overflow-hidden">
                        <div 
                          className={`h-full rounded-full transition-all duration-300 ${
                            batchDownloadInfo.isPaused ? 'bg-amber-500' : 'bg-emerald-600'
                          }`}
                          style={{ width: `${batchDownloadInfo.percentage}%` }}
                        />
                      </div>
                      {!batchDownloadInfo.isPaused && batchDownloadInfo.completedSurahs === batchDownloadInfo.totalSurahs && (
                        <p className="text-emerald-600 dark:text-emerald-400 font-bold text-[11px] text-center">
                          اكتمل تحميل وحفظ جميع السور المحددة بنجاح!
                        </p>
                      )}
                    </div>
                  )}

                  {/* Surahs Checklist Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 sm:max-h-72 overflow-y-auto custom-scrollbar pr-1">
                    {SURAHS_STATIC_LIST
                      .filter(s => {
                        const cleanName = getCleanSurahName(s.name);
                        const q = surahSearchQuery.trim().toLowerCase();
                        if (!q) return true;
                        return cleanName.includes(q) || s.number.toString().includes(q) || s.name.includes(q);
                      })
                      .map(s => {
                        const isSelected = selectedBatchSurahs.includes(s.number);
                        const isAlreadyDownloaded = downloadedBatchSurahs.has(s.number);
                        const partialMeta = !isAlreadyDownloaded ? partialBatchMap[s.number] : undefined;
                        const partialPct = partialMeta && partialMeta.totalBytes > 0
                          ? Math.min(99, Math.round((partialMeta.loadedBytes / partialMeta.totalBytes) * 100))
                          : 0;
                        const cleanName = getCleanSurahName(s.name);
                        return (
                          <button
                            key={s.number}
                            type="button"
                            onClick={() => toggleSelectSurah(s.number)}
                            disabled={isBatchDownloading}
                            className={`p-2.5 rounded-xl border text-right flex items-center justify-between transition-all cursor-pointer ${
                              isSelected 
                                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-950 dark:text-emerald-200 font-bold shadow-3xs' 
                                : 'bg-gray-50/70 dark:bg-gray-800/40 border-gray-100 dark:border-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-800'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-6 h-6 rounded-lg bg-gray-200/70 dark:bg-gray-700 text-gray-600 dark:text-gray-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                                {s.number}
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold truncate">سورة {cleanName}</span>
                                  {isAlreadyDownloaded && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-bold shrink-0">
                                      محملة
                                    </span>
                                  )}
                                  {partialMeta && partialMeta.loadedBytes > 0 && (
                                    <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold shrink-0 tabular-nums">
                                      محمل جزئياً {partialPct > 0 ? `${partialPct}%` : `${formatMegabytes(partialMeta.loadedBytes)}م.ب`}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[10px] text-gray-400 block">{s.numberOfAyahs} آية</span>
                              </div>
                            </div>

                            <div className={`w-5 h-5 rounded-md flex items-center justify-center border transition-colors shrink-0 ${
                              isSelected 
                                ? 'bg-emerald-600 text-white border-emerald-600' 
                                : 'border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900'
                            }`}>
                              {isSelected && <Check size={13} strokeWidth={3} />}
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>

                {/* Footer with Action */}
                <div className="px-5 py-3.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-800/40 flex items-center justify-between shrink-0">
                  <div className="text-xs text-gray-600 dark:text-gray-400 font-bold">
                    المحدد: <span className="text-emerald-600 dark:text-emerald-400 font-black">{selectedBatchSurahs.length}</span> سورة
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => isBatchDownloading ? handlePauseBatchDownload() : setShowCustomSurahsPicker(false)}
                      className={`px-4 py-2 rounded-xl font-bold text-xs cursor-pointer ${
                        isBatchDownloading
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25'
                          : 'text-gray-600 dark:text-gray-400 hover:bg-gray-200 dark:hover:bg-gray-800'
                      }`}
                    >
                      {isBatchDownloading ? 'إيقاف مؤقت وحفظ التقدم' : 'إغلاق'}
                    </button>

                    <button
                      type="button"
                      onClick={handleStartBatchDownload}
                      disabled={isBatchDownloading || selectedBatchSurahs.length === 0}
                      className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 cursor-pointer active:scale-95 transition-all"
                    >
                      {isBatchDownloading ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          <span>جاري التحميل...</span>
                        </>
                      ) : (
                        <>
                          <Download size={14} />
                          <span>
                            {batchDownloadInfo?.isPaused ? 'مواصلة تحميل المحدد' : `تحميل السور المحددة (${selectedBatchSurahs.length})`}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
                {/* Footer with Action */}
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
};

export default QuranAudioPlayer;
