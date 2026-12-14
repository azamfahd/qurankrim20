import React, { createContext, useContext, useState, useEffect, useRef, useCallback, ReactNode } from 'react';
import { QuranDataService } from '../services/QuranDataService';
import { SURAHS_STATIC_LIST, SURAH_START_PAGES } from '../data/surahsData';

type ViewType = 'index' | 'reader' | 'tafsir' | 'info' | 'memorize' | 'stats';

export type MushafTheme = 'royal_green' | 'shamarli' | 'golden' | 'tajweed' | 'night';
export type ReaderLayout = 'flexible' | 'printed';

interface QuranContextProps {
  currentView: ViewType;
  setCurrentView: (view: ViewType) => void;
  currentSurah: number;
  setCurrentSurah: (surah: number) => void;
  currentAyah: number;
  setCurrentAyah: (ayah: number) => void;
  setSurahAndAyah: (surah: number, ayah: number) => void;
  currentPage: number;
  setCurrentPage: (page: number) => void;
  openReaderAt: (surahNum: number, ayahNum?: number, pageNum?: number) => void;
  openReaderAtPage: (pageNum: number) => void;
  isAudioPlaying: boolean;
  setIsAudioPlaying: (playing: boolean) => void;
  isAudioSessionActive: boolean;
  stopAudioPlayback: () => void;
  reciter: string;
  setReciter: (reciter: string) => void;
  fontSize: number;
  setFontSize: (size: number) => void;
  mushafTheme: MushafTheme;
  setMushafTheme: (theme: MushafTheme) => void;
  readerLayout: ReaderLayout;
  setReaderLayout: (layout: ReaderLayout) => void;
  showSettingsModal: boolean;
  setShowSettingsModal: (show: boolean) => void;
  showAudioModal: boolean;
  setShowAudioModal: (show: boolean) => void;
  showSurahSettingsModal: boolean;
  setShowSurahSettingsModal: (show: boolean) => void;
  showQuickJumpModal: boolean;
  setShowQuickJumpModal: (show: boolean) => void;
  goBackInMushaf: () => boolean;
  surahSettingsNumber: number;
  setSurahSettingsNumber: (num: number) => void;
  openSurahSettings: (surahNum?: number) => void;
  playingAyahNumber: number | null;
  setPlayingAyahNumber: (ayah: number | null) => void;
  rangeStart: number;
  setRangeStart: (start: number) => void;
  rangeEnd: number;
  setRangeEnd: (end: number) => void;
  repeatMode: 'none' | 'ayah' | 'range';
  setRepeatMode: (mode: 'none' | 'ayah' | 'range') => void;
  repeatTimes: number;
  setRepeatTimes: (times: number) => void;
  isImmersive: boolean;
  setIsImmersive: (immersive: boolean) => void;
  continuousPlay: boolean;
  setContinuousPlay: (val: boolean) => void;
  playbackRate: number;
  setPlaybackRate: (val: number) => void;
  verseDelay: number;
  setVerseDelay: (val: number) => void;
  fullSurahTargetAyah: number | null;
  setFullSurahTargetAyah: (ayah: number | null) => void;
  playRequestToken: number;
  startAudioPlayback: (
    surahNum: number,
    ayahNum?: number,
    options?: {
      fromSurahStart?: boolean;
      preserveRepeat?: boolean;
      customRange?: { start: number; end: number; repeatCount?: number };
    }
  ) => void;
  sleepTimerRemainingSec: number | null;
  setSleepTimerRemainingSec: React.Dispatch<React.SetStateAction<number | null>>;
  sleepTimerMinutes: number | null;
  setSleepTimer: (minutes: number | null) => void;
  rangePickMode: 'idle' | 'pick_start' | 'pick_end';
  rangePickOrigin: { surah: number; ayah: number } | null;
  beginRangePick: (startFrom?: { surah: number; ayah: number }) => void;
  completeRangePickTap: (surah: number, ayah: number) => void;
  cancelRangePick: () => void;
  syncExternalOpenTarget: (surah?: number, ayah?: number, view?: ViewType) => void;
}

const QuranContext = createContext<QuranContextProps | undefined>(undefined);

interface QuranProviderProps {
  children: ReactNode;
  initialSurah?: number;
  initialAyah?: number;
  initialView?: ViewType;
}

export const QuranProvider: React.FC<QuranProviderProps> = ({ children, initialSurah: propsSurah, initialAyah: propsAyah, initialView: propsView }) => {
  const [currentView, setCurrentViewState] = useState<ViewType>(propsView || 'index');
  const viewHistoryRef = useRef<ViewType[]>(propsView && propsView !== 'index' ? ['index'] : []);

  const setCurrentView = useCallback((nextView: ViewType) => {
    setCurrentViewState((prevView) => {
      if (prevView === nextView) return prevView;
      if (nextView === 'index') {
        viewHistoryRef.current = [];
      } else {
        const last = viewHistoryRef.current[viewHistoryRef.current.length - 1];
        if (last !== prevView) {
          viewHistoryRef.current.push(prevView);
        }
      }
      return nextView;
    });
  }, []);

  const [currentSurah, setCurrentSurah] = useState<number>(() => {
    return propsSurah || Number(localStorage.getItem('quran_last_surah') || '1');
  });
  const [currentAyah, setCurrentAyah] = useState<number>(() => {
    return propsAyah || Number(localStorage.getItem('quran_last_ayah') || '1');
  });
  const [currentPage, setCurrentPage] = useState<number>(() => {
    if (propsSurah && SURAH_START_PAGES[propsSurah - 1]) {
      return SURAH_START_PAGES[propsSurah - 1];
    }
    return Number(localStorage.getItem('quran_last_page') || '1');
  });

  // Pre-warm the bundled offline Quran JSON immediately on Mushaf mount
  useEffect(() => {
    QuranDataService.warmUpBundledQuran().catch(() => {});
  }, []);

  const pendingPositionRef = useRef<{ surah: number; ayah: number } | null>(null);

  const setSurahAndAyah = (surahNum: number, ayahNum: number) => {
    pendingPositionRef.current = { surah: surahNum, ayah: ayahNum };
    setCurrentSurah(surahNum);
    setCurrentAyah(ayahNum);
  };

  // Save last read position to localStorage when changed
  useEffect(() => {
    if (currentSurah) {
      localStorage.setItem('quran_last_surah', currentSurah.toString());
    }
  }, [currentSurah]);

  useEffect(() => {
    if (currentAyah) {
      localStorage.setItem('quran_last_ayah', currentAyah.toString());
    }
  }, [currentAyah]);

  useEffect(() => {
    if (currentPage) {
      localStorage.setItem('quran_last_page', currentPage.toString());
    }
  }, [currentPage]);

  // Sync with props if they change (e.g. clicking another verse while modal is open)
  useEffect(() => {
    if (propsSurah) {
      setCurrentSurah(propsSurah);
      if (SURAH_START_PAGES[propsSurah - 1]) {
        setCurrentPage(SURAH_START_PAGES[propsSurah - 1]);
      }
      QuranDataService.getSurah(propsSurah).then(surah => {
        if (surah && surah.ayahs) {
          const targetAyah = propsAyah || 1;
          const found = surah.ayahs.find((a: any) => a.numberInSurah === targetAyah);
          if (found && found.page) {
            setCurrentPage(found.page);
          }
        }
      }).catch(e => console.warn('Error finding page for surah:', e));
    }
    if (propsAyah) setCurrentAyah(propsAyah);
    if (propsView) setCurrentView(propsView);
  }, [propsSurah, propsAyah, propsView]);

  const [isAudioPlaying, setIsAudioPlayingState] = useState<boolean>(false);
  const [isAudioSessionActive, setIsAudioSessionActive] = useState<boolean>(false);
  const isAudioSessionActiveRef = useRef<boolean>(false);
  isAudioSessionActiveRef.current = isAudioSessionActive;
  const currentSurahRef = useRef<number>(currentSurah);
  currentSurahRef.current = currentSurah;
  const [reciter, setReciterState] = useState<string>(() => localStorage.getItem('quran_reciter') || 'ar.faresabbad');

  const playingAyahNumberRef = useRef<number | null>(null);

  const setReciter = useCallback((newReciter: string) => {
    setReciterState(newReciter);
    if (playingAyahNumberRef.current && playingAyahNumberRef.current > 1) {
      setFullSurahTargetAyah(playingAyahNumberRef.current);
    }
    try {
      localStorage.setItem('quran_reciter', newReciter);
      window.dispatchEvent(new CustomEvent('quran_reciter_changed', { detail: newReciter }));
    } catch {}
  }, []);

  useEffect(() => {
    const handleReciterChange = (e: any) => {
      const incoming = e?.detail || localStorage.getItem('quran_reciter');
      if (incoming && incoming !== reciter) {
        setReciterState(incoming);
      }
    };
    window.addEventListener('quran_reciter_changed', handleReciterChange);
    window.addEventListener('storage', handleReciterChange);
    return () => {
      window.removeEventListener('quran_reciter_changed', handleReciterChange);
      window.removeEventListener('storage', handleReciterChange);
    };
  }, [reciter]);

  const [fontSize, setFontSize] = useState<number>(22);
  const [mushafTheme, setMushafTheme] = useState<MushafTheme>(localStorage.getItem('quran_mushaf_theme') as MushafTheme || 'royal_green');
  const [readerLayout, setReaderLayoutState] = useState<ReaderLayout>(() => {
    const saved = localStorage.getItem('quran_reader_layout');
    return saved === 'printed' ? 'printed' : 'flexible';
  });
  const setReaderLayout = useCallback((layout: ReaderLayout) => {
    setReaderLayoutState(layout);
    try {
      localStorage.setItem('quran_reader_layout', layout);
    } catch {}
  }, []);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [showAudioModal, setShowAudioModal] = useState<boolean>(false);
  const [showSurahSettingsModal, setShowSurahSettingsModal] = useState<boolean>(false);
  const [showQuickJumpModal, setShowQuickJumpModal] = useState<boolean>(false);
  const [surahSettingsNumber, setSurahSettingsNumber] = useState<number>(1);

  const openSurahSettings = (surahNum?: number) => {
    setSurahSettingsNumber(surahNum || currentSurah || 1);
    setShowSurahSettingsModal(true);
  };

  const [playingAyahNumber, setPlayingAyahNumber] = useState<number | null>(null);
  playingAyahNumberRef.current = playingAyahNumber;
  const [rangeStart, setRangeStart] = useState<number>(1);
  const [rangeEnd, setRangeEnd] = useState<number>(() => {
    const initialSurahNum = propsSurah || Number(localStorage.getItem('quran_last_surah') || '1');
    return SURAHS_STATIC_LIST.find(s => s.number === initialSurahNum)?.numberOfAyahs || 7;
  });
  const [repeatMode, setRepeatModeState] = useState<'none' | 'ayah' | 'range'>('none');
  const [repeatTimes, setRepeatTimes] = useState<number>(1);
  const [isImmersive, setIsImmersive] = useState<boolean>(false);
  const [fullSurahTargetAyah, setFullSurahTargetAyah] = useState<number | null>(null);
  const [playRequestToken, setPlayRequestToken] = useState<number>(0);
  const [sleepTimerMinutes, setSleepTimerMinutes] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState<number | null>(null);
  const [rangePickMode, setRangePickMode] = useState<'idle' | 'pick_start' | 'pick_end'>('idle');
  const [rangePickOrigin, setRangePickOrigin] = useState<{ surah: number; ayah: number } | null>(null);

  const setSleepTimer = useCallback((minutes: number | null) => {
    if (!minutes || minutes <= 0) {
      setSleepTimerMinutes(null);
      setSleepTimerRemainingSec(null);
    } else {
      setSleepTimerMinutes(minutes);
      setSleepTimerRemainingSec(Math.round(minutes * 60));
    }
  }, []);

  const setRepeatMode = useCallback((mode: 'none' | 'ayah' | 'range') => {
    setRepeatModeState(mode);
  }, []);

  const [continuousPlay, setContinuousPlayState] = useState<boolean>(() => {
    return localStorage.getItem('quran_continuous_play') !== 'false';
  });
  const [playbackRate, setPlaybackRateState] = useState<number>(() => {
    return Number(localStorage.getItem('quran_playback_rate') || '1');
  });
  const [verseDelay, setVerseDelayState] = useState<number>(() => {
    return Number(localStorage.getItem('quran_verse_delay') || '0');
  });

  const setContinuousPlay = (val: boolean) => {
    setContinuousPlayState(val);
    localStorage.setItem('quran_continuous_play', val.toString());
  };

  const setPlaybackRate = (val: number) => {
    setPlaybackRateState(val);
    localStorage.setItem('quran_playback_rate', val.toString());
  };

  const setVerseDelay = (val: number) => {
    setVerseDelayState(val);
    localStorage.setItem('quran_verse_delay', val.toString());
  };

  const startAudioPlayback = useCallback((
    surahNum: number,
    ayahNum: number = 1,
    options?: {
      fromSurahStart?: boolean;
      preserveRepeat?: boolean;
      customRange?: { start: number; end: number; repeatCount?: number };
    }
  ) => {
    const surahMeta = SURAHS_STATIC_LIST.find(s => s.number === surahNum);
    const totalAyahs = surahMeta?.numberOfAyahs || 7;
    const targetAyah = options?.customRange
      ? Math.max(1, Math.min(options.customRange.start, totalAyahs))
      : options?.fromSurahStart
      ? 1
      : Math.max(1, Math.min(ayahNum, totalAyahs));

    pendingPositionRef.current = { surah: surahNum, ayah: targetAyah };
    setCurrentSurah(surahNum);
    setCurrentAyah(targetAyah);

    if (options?.customRange) {
      const clampedStart = Math.max(1, Math.min(options.customRange.start, totalAyahs));
      const clampedEnd = Math.max(clampedStart, Math.min(options.customRange.end, totalAyahs));
      setFullSurahTargetAyah(clampedStart);
      setPlayingAyahNumber(clampedStart);
      setRepeatModeState('range');
      setRangeStart(clampedStart);
      setRangeEnd(clampedEnd);
      if (options.customRange.repeatCount !== undefined) {
        setRepeatTimes(options.customRange.repeatCount);
      }
    } else {
      setFullSurahTargetAyah(targetAyah);
      setPlayingAyahNumber(targetAyah);

      if (surahNum !== currentSurah) {
        if (!options?.preserveRepeat) {
          setRepeatModeState('none');
        }
        setRangeStart(1);
        setRangeEnd(totalAyahs);
      } else if (options?.fromSurahStart) {
        if (!options?.preserveRepeat || repeatMode === 'ayah') {
          setRepeatModeState('none');
        }
        setRangeStart(1);
        setRangeEnd(totalAyahs);
      } else if (repeatMode === 'range' && (targetAyah < rangeStart || targetAyah > rangeEnd)) {
        setRepeatModeState('none');
        setRangeStart(1);
        setRangeEnd(totalAyahs);
      }
    }

    setPlayRequestToken(prev => prev + 1);
    setIsAudioSessionActive(true);
    setIsAudioPlayingState(true);
  }, [currentSurah, repeatMode, rangeStart, rangeEnd]);

  const beginRangePick = useCallback((startFrom?: { surah: number; ayah: number }) => {
    if (startFrom) {
      setRangePickOrigin(startFrom);
      setRangePickMode('pick_end');
    } else {
      setRangePickOrigin(null);
      setRangePickMode('pick_start');
    }
  }, []);

  const cancelRangePick = useCallback(() => {
    setRangePickMode('idle');
    setRangePickOrigin(null);
  }, []);

  const completeRangePickTap = useCallback((surah: number, ayah: number) => {
    if (rangePickMode === 'pick_start') {
      setRangePickOrigin({ surah, ayah });
      setRangePickMode('pick_end');
      return;
    }

    if (rangePickMode === 'pick_end') {
      if (!rangePickOrigin || rangePickOrigin.surah !== surah) {
        setRangePickOrigin({ surah, ayah });
        return;
      }

      const startAyah = Math.min(rangePickOrigin.ayah, ayah);
      const endAyah = Math.max(rangePickOrigin.ayah, ayah);
      const effectiveRepeat = repeatTimes === 1 ? 3 : repeatTimes;

      setRangePickMode('idle');
      setRangePickOrigin(null);

      startAudioPlayback(surah, startAyah, {
        customRange: { start: startAyah, end: endAyah, repeatCount: effectiveRepeat }
      });
    }
  }, [rangePickMode, rangePickOrigin, repeatTimes, startAudioPlayback]);

  const setIsAudioPlaying = useCallback((playing: boolean) => {
    setIsAudioPlayingState(playing);
    if (playing) {
      setIsAudioSessionActive(true);
    }
  }, []);

  const stopAudioPlayback = useCallback(() => {
    setIsAudioPlayingState(false);
    setIsAudioSessionActive(false);
    setFullSurahTargetAyah(null);
    setPlayingAyahNumber(null);
    setSleepTimerMinutes(null);
    setSleepTimerRemainingSec(null);
    window.dispatchEvent(new CustomEvent('quran_audio_command', { detail: { action: 'stop' } }));
  }, []);

  const syncExternalOpenTarget = useCallback((surah?: number, ayah?: number, view?: ViewType) => {
    if (surah) {
      const safeSurah = Math.max(1, Math.min(114, surah));
      const surahMeta = SURAHS_STATIC_LIST.find(s => s.number === safeSurah);
      const maxAyahs = surahMeta?.numberOfAyahs || 286;
      const safeAyah = ayah ? Math.max(1, Math.min(ayah, maxAyahs)) : 1;

      if (isAudioSessionActiveRef.current && safeSurah !== currentSurahRef.current) {
        stopAudioPlayback();
      }

      pendingPositionRef.current = { surah: safeSurah, ayah: safeAyah };
      setCurrentSurah(safeSurah);
      setCurrentAyah(safeAyah);
      if (SURAH_START_PAGES[safeSurah - 1]) {
        setCurrentPage(SURAH_START_PAGES[safeSurah - 1]);
      }
      QuranDataService.getSurah(safeSurah).then(s => {
        if (s && s.ayahs) {
          const found = s.ayahs.find((a: any) => a.numberInSurah === safeAyah);
          if (found && found.page) {
            setCurrentPage(found.page);
          }
        }
      }).catch(e => console.warn('Error finding page for surah:', e));
    } else if (ayah) {
      setCurrentAyah(ayah);
    }

    if (view) {
      setCurrentView(view);
    }
  }, [setCurrentView, stopAudioPlayback]);

  const openReaderAt = useCallback((surahNum: number, ayahNum: number = 1, pageNum?: number) => {
    const safeSurah = Math.max(1, Math.min(114, surahNum));
    const surahMeta = SURAHS_STATIC_LIST.find(s => s.number === safeSurah);
    const maxAyahs = surahMeta?.numberOfAyahs || 286;
    const safeAyah = Math.max(1, Math.min(ayahNum, maxAyahs));
    const fallbackStartPage = SURAH_START_PAGES[safeSurah - 1] || 1;
    const resolvedPage = pageNum && pageNum >= 1 && pageNum <= 604 ? pageNum : fallbackStartPage;

    if (isAudioSessionActive && (safeSurah !== currentSurah || resolvedPage !== currentPage || isAudioPlaying)) {
      stopAudioPlayback();
    } else {
      setPlayingAyahNumber(null);
    }

    pendingPositionRef.current = { surah: safeSurah, ayah: safeAyah };
    setCurrentSurah(safeSurah);
    setCurrentAyah(safeAyah);
    setCurrentPage(resolvedPage);
    setCurrentView('reader');
  }, [isAudioSessionActive, isAudioPlaying, currentSurah, currentPage, stopAudioPlayback]);

  const openReaderAtPage = useCallback((pageNum: number) => {
    const safePage = Math.max(1, Math.min(604, pageNum));
    if (isAudioSessionActive) {
      stopAudioPlayback();
    } else {
      setPlayingAyahNumber(null);
    }
    pendingPositionRef.current = null;
    setCurrentPage(safePage);
    setCurrentView('reader');
  }, [isAudioSessionActive, stopAudioPlayback]);

  // Synchronize currentPage when currentSurah or currentAyah changes
  useEffect(() => {
    let active = true;

    const pending = pendingPositionRef.current;
    if (pending) {
      if (currentSurah !== pending.surah || currentAyah !== pending.ayah) {
        return;
      }
      pendingPositionRef.current = null;
    }

    if (currentAyah === 1) {
      const startPage = SURAH_START_PAGES[currentSurah - 1];
      if (startPage && startPage !== currentPage) {
        setCurrentPage(startPage);
        return;
      }
    }

    const syncPage = async () => {
      try {
        const surah = await QuranDataService.getSurah(currentSurah);
        if (!active || !surah || !surah.ayahs) return;
        const ayahObj = surah.ayahs.find((a: any) => a.numberInSurah === currentAyah);
        if (ayahObj && ayahObj.page && ayahObj.page !== currentPage) {
          setCurrentPage(ayahObj.page);
        }
      } catch (error) {
        console.error('Error synchronizing page:', error);
      }
    };

    syncPage();
    return () => {
      active = false;
    };
  }, [currentSurah, currentAyah]);

  const goBackInMushaf = useCallback((): boolean => {
    if (showSurahSettingsModal) {
      setShowSurahSettingsModal(false);
      return true;
    }
    if (showAudioModal) {
      setShowAudioModal(false);
      return true;
    }
    if (showSettingsModal) {
      setShowSettingsModal(false);
      return true;
    }
    if (showQuickJumpModal) {
      setShowQuickJumpModal(false);
      return true;
    }
    if (isImmersive) {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      setIsImmersive(false);
      return true;
    }
    if (currentView !== 'index') {
      let popped: ViewType | undefined = undefined;
      while (viewHistoryRef.current.length > 0) {
        const candidate = viewHistoryRef.current.pop();
        if (candidate && candidate !== currentView) {
          popped = candidate;
          break;
        }
      }
      setCurrentViewState(popped || 'index');
      return true;
    }
    return false;
  }, [showSurahSettingsModal, showAudioModal, showSettingsModal, showQuickJumpModal, isImmersive, currentView]);

  return (
    <QuranContext.Provider
      value={{
        currentView,
        setCurrentView,
        currentSurah,
        setCurrentSurah,
        currentAyah,
        setCurrentAyah,
        setSurahAndAyah,
        currentPage,
        setCurrentPage,
        openReaderAt,
        openReaderAtPage,
        isAudioPlaying,
        setIsAudioPlaying,
        isAudioSessionActive,
        stopAudioPlayback,
        reciter,
        setReciter,
        fontSize,
        setFontSize,
        mushafTheme,
        setMushafTheme,
        readerLayout,
        setReaderLayout,
        showSettingsModal,
        setShowSettingsModal,
        showAudioModal,
        setShowAudioModal,
        showSurahSettingsModal,
        setShowSurahSettingsModal,
        showQuickJumpModal,
        setShowQuickJumpModal,
        goBackInMushaf,
        surahSettingsNumber,
        setSurahSettingsNumber,
        openSurahSettings,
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
        isImmersive,
        setIsImmersive,
        continuousPlay,
        setContinuousPlay,
        playbackRate,
        setPlaybackRate,
        verseDelay,
        setVerseDelay,
        fullSurahTargetAyah,
        setFullSurahTargetAyah,
        playRequestToken,
        startAudioPlayback,
        sleepTimerRemainingSec,
        setSleepTimerRemainingSec,
        sleepTimerMinutes,
        setSleepTimer,
        rangePickMode,
        rangePickOrigin,
        beginRangePick,
        completeRangePickTap,
        cancelRangePick,
        syncExternalOpenTarget,
      }}
    >
      {children}
    </QuranContext.Provider>
  );
};

export const useQuranContext = () => {
  const context = useContext(QuranContext);
  if (!context) {
    throw new Error('useQuranContext must be used within a QuranProvider');
  }
  return context;
};
