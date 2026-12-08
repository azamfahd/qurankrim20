import React, { useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Play,
  Pause,
  Square,
  SkipBack,
  SkipForward,
  BookOpen,
  Sparkles,
  Bookmark,
  Copy,
  Check,
  X,
  RotateCcw,
  Sliders,
  ChevronDown,
  ChevronUp,
  Volume2,
  Repeat,
  Navigation,
  Clock,
  Mic2,
  Target,
  CheckCircle,
  StickyNote,
  Trash2
} from 'lucide-react';
import { useQuranContext } from '../store/QuranContext';
import { QURAN_RECITERS, normalizeReciterId, isSurahAvailableForReciter } from '../../utils/quranAudio';
import { SURAHS_STATIC_LIST } from '../data/surahsData';
import { getCleanSurahName, toArabicNumerals } from './AyahMarker';
import { QuranDataService } from '../services/QuranDataService';
import { AudioCacheService } from '../services/audioCacheService';
import { AudioTimingService } from '../services/audioTimingService';
import {
  HighlightColor,
  HIGHLIGHT_COLOR_OPTIONS,
  AyahNoteEntry,
  loadHighlightsMap,
  saveVerseHighlight,
  loadNotesMap,
  saveVerseNote
} from '../utils/khatmaWird';

export interface ActiveAyahTarget {
  surahNumber: number;
  ayahNumber: number;
  surahName: string;
  totalAyahs?: number;
  text?: string;
}

interface AyahInteractiveAudioCardProps {
  containerId: string;
  activeAyahTarget: ActiveAyahTarget | null;
  onCloseAyahTarget: () => void;
  activePlayingAyahText?: string;
  isAyahBookmarked: (surahNum: number, ayahNum: number) => boolean;
  isAyahMarked?: (surahNum: number, ayahNum: number) => boolean;
  onToggleBookmark: (surahNum: number, ayahNum: number) => void;
  onToggleMarkVerse?: (surahNum: number, ayahNum: number) => void;
  getAyahHighlightColor?: (surahNum: number, ayahNum: number) => HighlightColor | null;
  onSetHighlightColor?: (surahNum: number, ayahNum: number, color: HighlightColor | null) => void;
  getAyahNote?: (surahNum: number, ayahNum: number) => AyahNoteEntry | null;
  onSaveAyahNote?: (surahNum: number, ayahNum: number, noteText: string) => void;
  onOpenTafsir: (surahNum: number, ayahNum: number) => void;
  onJumpToPlayingAyah?: (surahNum: number, ayahNum: number) => void;
}

interface AudioTelemetryState {
  currentTime: number;
  duration: number;
  isOffline: boolean;
  isWaiting: boolean;
  countdown: number;
  sessionAyahsCount: number;
  repeatCountCurrent: number;
  timingSource?: 'exact_api' | 'audio_aligned' | 'smart_estimate' | null;
}

const formatCompactTime = (seconds: number): string => {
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

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];
const SLEEP_PRESETS = [15, 30, 45, 60];
const REPEAT_PRESETS = [2, 3, 5, 0];

export const AyahInteractiveAudioCard: React.FC<AyahInteractiveAudioCardProps> = ({
  containerId,
  activeAyahTarget,
  onCloseAyahTarget,
  activePlayingAyahText,
  isAyahBookmarked,
  isAyahMarked,
  onToggleBookmark,
  onToggleMarkVerse,
  getAyahHighlightColor,
  onSetHighlightColor,
  getAyahNote,
  onSaveAyahNote,
  onOpenTafsir,
  onJumpToPlayingAyah
}) => {
  const {
    currentSurah,
    playingAyahNumber,
    setPlayingAyahNumber,
    isAudioPlaying,
    setIsAudioPlaying,
    isAudioSessionActive,
    stopAudioPlayback,
    reciter,
    setReciter,
    playbackRate,
    setPlaybackRate,
    repeatMode,
    setRepeatMode,
    repeatTimes,
    setRepeatTimes,
    rangeStart,
    setRangeStart,
    rangeEnd,
    setRangeEnd,
    playRequestToken,
    startAudioPlayback,
    setShowAudioModal,
    isImmersive,
    sleepTimerRemainingSec,
    sleepTimerMinutes,
    setSleepTimer,
    rangePickMode,
    rangePickOrigin,
    beginRangePick,
    cancelRangePick
  } = useQuranContext();

  // Default state is folded (mutwiyyah / collapsed details) for unobstructed reading
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);
  const [showReciterPicker, setShowReciterPicker] = useState(false);
  const [showSleepOptions, setShowSleepOptions] = useState(false);
  const [offlineReciterIds, setOfflineReciterIds] = useState<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<AudioTelemetryState>({
    currentTime: 0,
    duration: 0,
    isOffline: false,
    isWaiting: false,
    countdown: 0,
    sessionAyahsCount: 0,
    repeatCountCurrent: 0,
    timingSource: null
  });
  const [inspectSeekPreview, setInspectSeekPreview] = useState<string | null>(null);
  const [dailyStats, setDailyStats] = useState<{ readAyahs: number; streakDays: number }>({
    readAyahs: 0,
    streakDays: 0
  });
  const lastStatsCacheRef = React.useRef<string>('');
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showNoteEditor, setShowNoteEditor] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');

  // Subscribe to real-time playback telemetry from QuranAudioPlayer
  useEffect(() => {
    const handleTelemetry = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!detail) return;
      setTelemetry({
        currentTime: detail.currentTime || 0,
        duration: detail.duration || 0,
        isOffline: Boolean(detail.isOffline),
        isWaiting: Boolean(detail.isWaiting),
        countdown: detail.countdown || 0,
        sessionAyahsCount: detail.sessionAyahsCount || 0,
        repeatCountCurrent: detail.repeatCountCurrent || 0,
        timingSource: detail.timingSource || null
      });
    };
    window.addEventListener('quran_audio_telemetry', handleTelemetry);
    window.dispatchEvent(new CustomEvent('quran_audio_command', { detail: { action: 'request_telemetry' } }));
    return () => {
      window.removeEventListener('quran_audio_telemetry', handleTelemetry);
    };
  }, []);

  // Refresh reading stats smoothly on session progress without redundant JSON parse churn
  useEffect(() => {
    try {
      const rawStr = localStorage.getItem('quran_stats') || '{}';
      if (rawStr === lastStatsCacheRef.current) return;
      lastStatsCacheRef.current = rawStr;
      const raw = JSON.parse(rawStr);
      setDailyStats({
        readAyahs: raw.readAyahs || 0,
        streakDays: raw.streakDays || 0
      });
    } catch {}
  }, [telemetry.sessionAyahsCount, currentSurah, isAudioSessionActive]);

  // Keep details folded by default whenever a new audio session starts or stops
  useEffect(() => {
    if (!isAudioSessionActive) {
      setIsDetailsExpanded(false);
      setShowReciterPicker(false);
      setShowSleepOptions(false);
    }
  }, [isAudioSessionActive]);

  useEffect(() => {
    if (playRequestToken > 0) {
      setIsDetailsExpanded(false);
      setShowReciterPicker(false);
      setShowSleepOptions(false);
    }
  }, [playRequestToken]);

  // Load offline cached reciter badges for current surah only when reciter picker opens
  useEffect(() => {
    if (!showReciterPicker) return;
    let active = true;
    Promise.all(
      QURAN_RECITERS.map(async (r) => {
        try {
          const st = await AudioCacheService.getFullSurahOfflineStatus(r.id, currentSurah);
          return st.isDownloaded ? normalizeReciterId(r.id) : null;
        } catch {
          return null;
        }
      })
    ).then((results) => {
      if (!active) return;
      const found = new Set<string>();
      results.forEach((id) => {
        if (id) found.add(id);
      });
      setOfflineReciterIds(found);
    });
    return () => {
      active = false;
    };
  }, [showReciterPicker, currentSurah]);

  const reciterObj = useMemo(
    () => QURAN_RECITERS.find(r => normalizeReciterId(r.id) === normalizeReciterId(reciter)) || QURAN_RECITERS[0],
    [reciter]
  );

  const playingSurahMeta = useMemo(
    () => SURAHS_STATIC_LIST.find(s => s.number === currentSurah) || SURAHS_STATIC_LIST[0],
    [currentSurah]
  );
  const playingSurahName = getCleanSurahName(playingSurahMeta.name);
  const playingTotalAyahs = playingSurahMeta.numberOfAyahs || 7;
  const activePlayingAyah = playingAyahNumber || 1;

  const surahProgressPercent = useMemo(() => {
    if (telemetry.duration <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((telemetry.currentTime / telemetry.duration) * 100)));
  }, [telemetry.currentTime, telemetry.duration]);

  const sendCommand = (action: 'next' | 'prev' | 'seek', seekTime?: number) => {
    window.dispatchEvent(new CustomEvent('quran_audio_command', { detail: { action, seekTime } }));
  };

  const handleCopyVerse = async (surahNum: number, ayahNum: number, sName: string, providedText?: string) => {
    let textToCopy = providedText;
    if (!textToCopy) {
      try {
        const sData = await QuranDataService.getSurah(surahNum);
        const found = sData?.ayahs?.find((a: any) => a.numberInSurah === ayahNum);
        textToCopy = found?.text;
      } catch {}
    }
    if (!textToCopy) return;
    await navigator.clipboard.writeText(`﴿ ${textToCopy} ﴾ [سورة ${sName}: ${ayahNum}]`);
    const key = `${surahNum}-${ayahNum}`;
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Visibility modes
  const isRangePicking = rangePickMode !== 'idle';
  const isInspectMode = !isRangePicking && activeAyahTarget !== null;
  const shouldRenderLiveCard = !isRangePicking && !isInspectMode && !isImmersive && isAudioSessionActive;
  const shouldRenderInspectCard = !isRangePicking && isInspectMode;

  const targetSurahNum = isInspectMode ? activeAyahTarget.surahNumber : currentSurah;
  const targetAyahNum = isInspectMode ? activeAyahTarget.ayahNumber : activePlayingAyah;
  const targetSurahName = isInspectMode ? activeAyahTarget.surahName : playingSurahName;
  const targetAyahText = isInspectMode ? activeAyahTarget.text : activePlayingAyahText;

  const surahHasReciterAudio = isSurahAvailableForReciter(reciter, targetSurahNum);

  const targetHighlightColor: HighlightColor | null = getAyahHighlightColor
    ? getAyahHighlightColor(targetSurahNum, targetAyahNum)
    : (loadHighlightsMap()[`${targetSurahNum}_${targetAyahNum}`] || (isAyahMarked?.(targetSurahNum, targetAyahNum) ? 'amber' : null));

  const targetNote: AyahNoteEntry | null = getAyahNote
    ? getAyahNote(targetSurahNum, targetAyahNum)
    : (loadNotesMap()[`${targetSurahNum}_${targetAyahNum}`] || null);

  const isTargetBookmarked = isAyahBookmarked(targetSurahNum, targetAyahNum);
  const isTargetMarked = Boolean(targetHighlightColor);
  const isTargetCopied = copiedKey === `${targetSurahNum}-${targetAyahNum}`;
  const isPlayingTargetAyah =
    playingAyahNumber === targetAyahNum &&
    currentSurah === targetSurahNum &&
    isAudioPlaying;

  useEffect(() => {
    setShowColorPicker(false);
    setShowNoteEditor(false);
    setNoteDraft(targetNote?.text || '');
  }, [targetSurahNum, targetAyahNum]);

  const applyHighlightColor = (sNum: number, aNum: number, color: HighlightColor | null) => {
    if (onSetHighlightColor) {
      onSetHighlightColor(sNum, aNum, color);
    } else if (onToggleMarkVerse) {
      saveVerseHighlight(sNum, aNum, color);
      if (Boolean(color) !== Boolean(isAyahMarked?.(sNum, aNum))) {
        onToggleMarkVerse(sNum, aNum);
      }
    } else {
      saveVerseHighlight(sNum, aNum, color);
    }
    setShowColorPicker(false);
  };

  const applySaveNote = (sNum: number, aNum: number, text: string) => {
    if (onSaveAyahNote) {
      onSaveAyahNote(sNum, aNum, text);
    } else {
      saveVerseNote(sNum, aNum, text);
    }
    setShowNoteEditor(false);
  };

  // Lightweight seek preview lookup when inspecting Ayah > 1
  useEffect(() => {
    if (!isInspectMode || targetAyahNum <= 1 || !surahHasReciterAudio) {
      setInspectSeekPreview(null);
      return;
    }
    let active = true;

    const refreshPreview = () => {
      const syncHit = AudioTimingService.getCachedTimingsSync(reciter, targetSurahNum);
      if (syncHit) {
        const sec = AudioTimingService.getSeekTimeForAyah(syncHit, targetAyahNum);
        setInspectSeekPreview(sec > 0 ? AudioTimingService.formatSeekPreview(sec) : null);
        return true;
      }
      return false;
    };

    if (!refreshPreview()) {
      setInspectSeekPreview(null);
      AudioTimingService.getSurahTimings(reciter, targetSurahNum).then((res) => {
        if (!active || !res) return;
        const sec = AudioTimingService.getSeekTimeForAyah(res, targetAyahNum);
        if (sec > 0) {
          setInspectSeekPreview(AudioTimingService.formatSeekPreview(sec));
        }
      }).catch(() => {});
    }

    const handleTimingsUpdated = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (!active || !detail) return;
      if (
        normalizeReciterId(detail.reciterId) === normalizeReciterId(reciter) &&
        Number(detail.surahNumber) === targetSurahNum
      ) {
        refreshPreview();
      }
    };

    window.addEventListener('quran_timings_updated', handleTimingsUpdated);
    return () => {
      active = false;
      window.removeEventListener('quran_timings_updated', handleTimingsUpdated);
    };
  }, [isInspectMode, targetSurahNum, targetAyahNum, reciter, surahHasReciterAudio]);

  return (
    <AnimatePresence>
      {isRangePicking ? (
        <motion.div
          key="range-picking-banner"
          id={containerId}
          initial={{ y: 30, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 30, opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className={`fixed ${isImmersive ? 'bottom-20' : 'bottom-5'} left-1/2 -translate-x-1/2 z-[110] w-[93%] max-w-md bg-emerald-950/95 dark:bg-gray-900/95 backdrop-blur-xl border border-emerald-400/50 rounded-2xl px-4 py-3 shadow-2xl flex items-center justify-between gap-3 text-white pointer-events-auto`}
          dir="rtl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/25 text-emerald-300 flex items-center justify-center shrink-0">
              <Target size={17} />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-emerald-200 truncate">
                {rangePickMode === 'pick_start'
                  ? 'تحديد حلقة الحفظ (١ من ٢)'
                  : 'تحديد حلقة الحفظ (٢ من ٢)'}
              </div>
              <div className="text-[11px] text-white/85 truncate">
                {rangePickMode === 'pick_start'
                  ? 'انقر مباشرة على آية البداية في نص المصحف'
                  : `البداية: آية ${toArabicNumerals(rangePickOrigin?.ayah || 1)} · انقر على آية النهاية للبدء`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={cancelRangePick}
            className="min-h-[38px] px-3 rounded-xl bg-white/15 hover:bg-white/25 text-xs font-bold text-white transition-colors cursor-pointer shrink-0"
          >
            إلغاء
          </button>
        </motion.div>
      ) : shouldRenderInspectCard ? (
        <motion.div
          key="ayah-inspect-card"
          id={containerId}
          initial={{ y: 30, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 30, opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className={`fixed ${isImmersive ? 'bottom-16' : 'bottom-3'} left-1/2 -translate-x-1/2 z-[100] w-[90%] max-w-[348px] sm:max-w-[370px] bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl border border-amber-500/40 dark:border-amber-500/35 rounded-2xl p-2.5 shadow-xl flex flex-col gap-2 text-gray-900 dark:text-white pointer-events-auto`}
          dir="rtl"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          {/* COMPACT MODE A HEADER */}
          <div className="flex items-center justify-between gap-1.5 pb-1.5 border-b border-gray-100 dark:border-gray-800 select-none">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-6 h-6 rounded-lg bg-amber-500/15 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-bold flex items-center justify-center text-[11px] shrink-0 tabular-nums">
                {toArabicNumerals(targetAyahNum)}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-xs font-serif text-[var(--color-primary-dark)] dark:text-emerald-300 truncate leading-tight">
                  سُورَةُ {targetSurahName} · آية {toArabicNumerals(targetAyahNum)}
                </div>
                <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                  {reciterObj.name}
                  {isAudioSessionActive && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <button
                        type="button"
                        onClick={() => onCloseAyahTarget()}
                        className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                      >
                        المشغل المباشر
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCloseAyahTarget();
              }}
              className="w-7 h-7 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-600 flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title="إغلاق"
            >
              <X size={15} />
            </button>
          </div>

          {/* COMPACT MODE A PLAYBACK ACTIONS */}
          {!surahHasReciterAudio ? (
            <div className="bg-amber-500/15 dark:bg-amber-500/20 border border-amber-500/40 rounded-xl p-2.5 text-center text-xs text-amber-900 dark:text-amber-200 font-bold space-y-1">
              <div>عذراً، هذا القارئ ({reciterObj.name}) ليس لديه تلاوة مسجلة لهذه السورة.</div>
              <div className="text-[10px] text-gray-500 dark:text-gray-400 font-normal">يرجى اختيار قارئ آخر أو سورة متوفرة لديه.</div>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isPlayingTargetAyah) {
                  setIsAudioPlaying(false);
                } else if (targetAyahNum > 1) {
                  startAudioPlayback(targetSurahNum, targetAyahNum);
                } else {
                  startAudioPlayback(targetSurahNum, 1, { fromSurahStart: true });
                }
                onCloseAyahTarget();
              }}
              className="w-full min-h-[36px] flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl transition-all border cursor-pointer whitespace-nowrap active:scale-95 bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-xs"
            >
              {isPlayingTargetAyah ? <Pause size={14} className="shrink-0" /> : <Play size={14} className="shrink-0" />}
              <span className="text-[11px] font-bold truncate">
                {isPlayingTargetAyah
                  ? 'إيقاف التلاوة'
                  : targetAyahNum > 1
                    ? `استماع للسورة من آية ${toArabicNumerals(targetAyahNum)}${inspectSeekPreview ? ` (${inspectSeekPreview})` : ''}`
                    : `استماع للسورة كاملة (${reciterObj.name})`}
              </span>
            </button>
          )}

          {/* COMPACT SINGLE-ROW SECONDARY AYAH TOOLS */}
          <div className="grid grid-cols-6 gap-1 select-none">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenTafsir(targetSurahNum, targetAyahNum);
                onCloseAyahTarget();
              }}
              className="min-h-[36px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 hover:bg-amber-100/80 active:scale-95 rounded-xl transition-all cursor-pointer whitespace-nowrap"
            >
              <BookOpen size={13} className="text-amber-600 dark:text-amber-400" />
              <span className="text-[10px] font-bold">التفسير</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowNoteEditor(false);
                setShowColorPicker(prev => !prev);
              }}
              className={`min-h-[36px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-xl transition-all border cursor-pointer active:scale-95 whitespace-nowrap ${
                isTargetMarked
                  ? 'bg-amber-500 text-white border-amber-600 shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'
              }`}
            >
              <Sparkles size={13} className={isTargetMarked ? 'fill-current' : 'text-amber-500'} />
              <span className="text-[10px] font-bold">تلوين</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setShowColorPicker(false);
                setNoteDraft(targetNote?.text || '');
                setShowNoteEditor(prev => !prev);
              }}
              className={`min-h-[36px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-xl transition-all border cursor-pointer active:scale-95 whitespace-nowrap ${
                targetNote
                  ? 'bg-sky-600 text-white border-sky-700 shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'
              }`}
            >
              <StickyNote size={13} />
              <span className="text-[10px] font-bold">ملاحظة</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBookmark(targetSurahNum, targetAyahNum);
              }}
              className={`min-h-[36px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-xl transition-all border cursor-pointer active:scale-95 whitespace-nowrap ${
                isTargetBookmarked
                  ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750'
              }`}
            >
              <Bookmark size={13} className={isTargetBookmarked ? 'fill-current' : ''} />
              <span className="text-[10px] font-bold">حفظ</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCopyVerse(targetSurahNum, targetAyahNum, targetSurahName, targetAyahText);
              }}
              className="min-h-[36px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-750 active:scale-95 rounded-xl transition-all cursor-pointer whitespace-nowrap"
            >
              {isTargetCopied ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
              <span className="text-[10px] font-bold">{isTargetCopied ? 'تم' : 'نسخ'}</span>
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                beginRangePick({ surah: targetSurahNum, ayah: targetAyahNum });
                onCloseAyahTarget();
              }}
              className="min-h-[36px] flex flex-col items-center justify-center gap-0.5 py-1 px-1 bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-800/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/80 active:scale-95 rounded-xl transition-all cursor-pointer whitespace-nowrap"
              title={`بدء حلقة حفظ وتكرار من الآية ${toArabicNumerals(targetAyahNum)}`}
            >
              <Target size={13} />
              <span className="text-[10px] font-bold">حلقة</span>
            </button>
          </div>

          {showColorPicker && (
            <div className="flex items-center justify-between gap-1.5 bg-gray-50 dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700 rounded-xl p-2">
              <div className="flex items-center gap-1.5">
                {HIGHLIGHT_COLOR_OPTIONS.map((opt) => {
                  const active = targetHighlightColor === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        applyHighlightColor(targetSurahNum, targetAyahNum, active ? null : opt.id);
                      }}
                      className={`px-2 py-1 rounded-lg border text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-all ${
                        active
                          ? 'bg-white dark:bg-gray-900 border-gray-800 dark:border-white ring-1 ring-emerald-500'
                          : 'bg-white/70 dark:bg-gray-900/60 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${opt.dotClass}`} />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
              {targetHighlightColor && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    applyHighlightColor(targetSurahNum, targetAyahNum, null);
                  }}
                  className="text-[10px] text-red-600 font-bold px-2 py-1 rounded-lg hover:bg-red-500/10 cursor-pointer"
                >
                  إزالة
                </button>
              )}
            </div>
          )}

          {showNoteEditor && (
            <div className="bg-sky-50/70 dark:bg-sky-950/25 border border-sky-200 dark:border-sky-800/50 rounded-xl p-2 space-y-2">
              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                placeholder="اكتب خاطرة أو فائدة أو ملحوظة حفظ لهذه الآية..."
                className="w-full bg-white dark:bg-gray-900 border border-sky-200 dark:border-gray-700 rounded-lg p-2 text-xs text-gray-900 dark:text-white outline-none focus:border-sky-500 resize-none"
              />
              <div className="flex items-center justify-between gap-2">
                {targetNote ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      applySaveNote(targetSurahNum, targetAyahNum, '');
                    }}
                    className="px-2.5 py-1 rounded-lg bg-red-500/10 text-red-600 hover:bg-red-500/20 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 size={11} />
                    <span>حذف الملاحظة</span>
                  </button>
                ) : (
                  <span className="text-[10px] text-gray-500">تحفظ في سجل المحفوظات والملاحظات</span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    applySaveNote(targetSurahNum, targetAyahNum, noteDraft);
                  }}
                  className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  حفظ الملاحظة
                </button>
              </div>
            </div>
          )}
        </motion.div>
      ) : shouldRenderLiveCard ? (
        <motion.div
          key="ayah-live-control-card"
          id={containerId}
          initial={{ y: 30, opacity: 0, scale: 0.96 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={{ y: 30, opacity: 0, scale: 0.96 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[100] w-[91%] max-w-[390px] bg-white/95 dark:bg-gray-900/95 backdrop-blur-xl border border-emerald-500/40 dark:border-emerald-500/35 rounded-2xl p-2.5 shadow-xl flex flex-col gap-1.5 text-gray-900 dark:text-white pointer-events-auto"
          dir="rtl"
          onClick={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          {/* MODE B FOLDABLE DETAILS DRAWER (Unfolds upward cleanly when user taps "التفاصيل") */}
          <AnimatePresence initial={false}>
            {isDetailsExpanded && (
              <motion.div
                key="live-card-details-drawer"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className="overflow-hidden"
              >
                <div className="space-y-3 pb-2.5 border-b border-gray-100 dark:border-gray-800 max-h-[48vh] overflow-y-auto custom-scrollbar pr-0.5">
                  {/* 1. STATS & SLEEP TIMER STRIP */}
                  <div className="grid grid-cols-3 divide-x divide-x-reverse divide-gray-200/80 dark:divide-gray-800 py-1.5 border-b border-gray-100 dark:border-gray-800 text-center select-none">
                    <div className="px-1.5">
                      <div className="text-[10px] text-gray-400 font-medium">إنجاز الجلسة</div>
                      <div className="text-xs font-bold text-gray-800 dark:text-gray-200 tabular-nums mt-0.5">
                        {toArabicNumerals(telemetry.sessionAyahsCount)} آية
                      </div>
                    </div>

                    <div className="px-1.5">
                      <div className="text-[10px] text-gray-400 font-medium">الورد المقروء</div>
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                        {toArabicNumerals(dailyStats.readAyahs)} آية
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowSleepOptions(prev => !prev)}
                      className={`px-1.5 rounded-lg transition-colors cursor-pointer ${
                        sleepTimerRemainingSec !== null
                          ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'
                      }`}
                      title="ضبط مؤقت النوم"
                    >
                      <div className="text-[10px] text-gray-400 font-medium flex items-center justify-center gap-1">
                        <Clock size={10} />
                        <span>مؤقت النوم</span>
                      </div>
                      <div className="text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums mt-0.5">
                        {sleepTimerRemainingSec !== null ? formatCompactTime(sleepTimerRemainingSec) : 'إعداد'}
                      </div>
                    </button>
                  </div>

                  {/* SLEEP TIMER QUICK PICKER */}
                  {showSleepOptions && (
                    <div className="bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/40 rounded-2xl p-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-bold text-amber-900 dark:text-amber-200 px-1">
                        <span className="flex items-center gap-1">
                          <Clock size={12} />
                          إيقاف التلاوة تلقائياً بعد:
                        </span>
                        {sleepTimerRemainingSec !== null && (
                          <span className="tabular-nums">{formatCompactTime(sleepTimerRemainingSec)}</span>
                        )}
                      </div>
                      <div className="grid grid-cols-5 gap-1">
                        <button
                          type="button"
                          onClick={() => setSleepTimer(null)}
                          className={`min-h-[34px] rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                            sleepTimerMinutes === null
                              ? 'bg-gray-800 dark:bg-gray-200 text-white dark:text-gray-900 border-gray-800 dark:border-gray-200'
                              : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                          }`}
                        >
                          إيقاف
                        </button>
                        {SLEEP_PRESETS.map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setSleepTimer(mins)}
                            className={`min-h-[34px] rounded-xl text-[11px] font-bold border transition-colors cursor-pointer tabular-nums ${
                              sleepTimerMinutes === mins
                                ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                                : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300 hover:bg-amber-100/70'
                            }`}
                          >
                            {toArabicNumerals(mins)} د
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* 2. QUICK RECITER SWITCHER & SPEED CONTROLS */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowReciterPicker(prev => !prev)}
                        className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-xl bg-gray-50 dark:bg-gray-800/90 hover:bg-gray-100 dark:hover:bg-gray-800 border border-gray-200/80 dark:border-gray-700 text-right flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Mic2 size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="text-xs font-bold truncate">{reciterObj.name}</span>
                        </span>
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                          {showReciterPicker ? 'إغلاق' : 'تبديل القارئ'}
                        </span>
                      </button>

                      <div className="flex items-center gap-0.5 bg-gray-100 dark:bg-gray-800 p-0.5 rounded-xl shrink-0">
                        {SPEED_OPTIONS.map((rate) => (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => setPlaybackRate(rate)}
                            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${
                              playbackRate === rate
                                ? 'bg-amber-500 text-white shadow-xs'
                                : 'text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white'
                            }`}
                          >
                            {rate}x
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* INLINE SCROLLABLE RECITER PICKER */}
                    {showReciterPicker && (
                      <div className="bg-gray-50 dark:bg-gray-800/80 border border-gray-200/80 dark:border-gray-700 rounded-2xl p-1.5 max-h-40 overflow-y-auto custom-scrollbar space-y-1">
                        {QURAN_RECITERS.map((r) => {
                          const isSelected = normalizeReciterId(r.id) === normalizeReciterId(reciter);
                          const isCachedOffline = offlineReciterIds.has(normalizeReciterId(r.id));
                          return (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                setReciter(r.id);
                                setShowReciterPicker(false);
                              }}
                              className={`w-full text-right px-2.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-emerald-600/15 text-emerald-800 dark:text-emerald-200 font-bold border border-emerald-500/30'
                                  : 'bg-white/80 dark:bg-gray-900/60 hover:bg-white dark:hover:bg-gray-900 text-gray-700 dark:text-gray-200'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="truncate font-bold">{r.name}</div>
                                {r.sub && <div className="text-[10px] text-gray-400 truncate">{r.sub}</div>}
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isCachedOffline && (
                                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5 font-bold" title="محفوظة أوفلاين لهذه السورة">
                                    <CheckCircle size={12} />
                                  </span>
                                )}
                                {isSelected && <Check size={14} className="text-emerald-600 dark:text-emerald-400" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 3. QUICK A-B MEMORIZATION LOOP & REPEAT CONTROLS */}
                  <div className="bg-gray-50 dark:bg-gray-800/60 border border-gray-200/70 dark:border-gray-700/60 rounded-2xl p-2 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1.5 text-[11px]">
                        <Repeat size={12} className="text-emerald-600 dark:text-emerald-400" />
                        <span>التكرار وحلقة الحفظ</span>
                      </span>

                      <button
                        type="button"
                        onClick={() => beginRangePick()}
                        className="px-2 py-1 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 text-[10px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <Target size={11} />
                        <span>تحديد بالنقر على المصحف</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      <button
                        type="button"
                        onClick={() => setRepeatMode('none')}
                        className={`min-h-[32px] rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                          repeatMode === 'none'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                        }`}
                      >
                        بدون تكرار
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRepeatMode('ayah');
                          if (repeatTimes === 1) setRepeatTimes(3);
                        }}
                        className={`min-h-[32px] rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                          repeatMode === 'ayah'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                        }`}
                      >
                        تكرار الآية
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRepeatMode('range');
                          if (repeatTimes === 1) setRepeatTimes(3);
                        }}
                        className={`min-h-[32px] rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                          repeatMode === 'range'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                        }`}
                      >
                        {rangeStart === 1 && rangeEnd === playingTotalAyahs
                          ? 'تكرار السورة'
                          : `نطاق (${toArabicNumerals(rangeStart)}–${toArabicNumerals(rangeEnd)})`}
                      </button>
                    </div>

                    {repeatMode !== 'none' && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        {repeatMode === 'range' && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-gray-500">من</span>
                            <input
                              type="number"
                              min={1}
                              max={rangeEnd}
                              value={rangeStart}
                              onChange={(e) => {
                                const val = Math.max(1, Math.min(Number(e.target.value) || 1, rangeEnd));
                                setRangeStart(val);
                                if (playingAyahNumber !== null && playingAyahNumber < val) {
                                  setPlayingAyahNumber(val);
                                }
                              }}
                              className="w-12 py-1 px-1 text-center rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-bold text-xs tabular-nums"
                            />
                            <span className="text-[11px] text-gray-500">إلى</span>
                            <input
                              type="number"
                              min={rangeStart}
                              max={playingTotalAyahs}
                              value={rangeEnd}
                              onChange={(e) => {
                                const val = Math.max(rangeStart, Math.min(Number(e.target.value) || rangeStart, playingTotalAyahs));
                                setRangeEnd(val);
                              }}
                              className="w-12 py-1 px-1 text-center rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 font-bold text-xs tabular-nums"
                            />
                          </div>
                        )}

                        <div className="flex items-center gap-1 mr-auto">
                          {REPEAT_PRESETS.map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setRepeatTimes(t)}
                              className={`min-h-[30px] px-2 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                                repeatTimes === t
                                  ? 'bg-amber-500 text-white border-amber-500'
                                  : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300'
                              }`}
                            >
                              {t === 0 ? '∞' : `${toArabicNumerals(t)}×`}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 4. QUICK ACTIVE VERSE TOOLS & FULL SETTINGS SHORTCUT */}
                  <div className="space-y-1.5">
                    {playingAyahNumber !== null && (
                      <div className="grid grid-cols-4 gap-1.5 select-none">
                        <button
                          type="button"
                          onClick={() => onOpenTafsir(currentSurah, activePlayingAyah)}
                          className="min-h-[38px] rounded-xl bg-gray-50 dark:bg-gray-800/80 hover:bg-amber-50 dark:hover:bg-amber-950/30 border border-gray-200/70 dark:border-gray-700/70 text-gray-700 dark:text-gray-300 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <BookOpen size={13} className="text-amber-600 dark:text-amber-400" />
                          <span>التفسير</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const nextColor: HighlightColor | null = targetHighlightColor ? null : 'amber';
                            applyHighlightColor(currentSurah, activePlayingAyah, nextColor);
                          }}
                          className={`min-h-[38px] rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                            isTargetMarked
                              ? 'bg-amber-500 text-white border-amber-600'
                              : 'bg-gray-50 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-200/70 dark:border-gray-700/70 text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          <Sparkles size={13} />
                          <span>{isTargetMarked ? 'ملوّنة' : 'تلوين'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onToggleBookmark(currentSurah, activePlayingAyah)}
                          className={`min-h-[38px] rounded-xl border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap ${
                            isAyahBookmarked(currentSurah, activePlayingAyah)
                              ? 'bg-emerald-700 text-white border-emerald-800'
                              : 'bg-gray-50 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-800 border-gray-200/70 dark:border-gray-700/70 text-gray-700 dark:text-gray-300'
                          }`}
                        >
                          <Bookmark size={13} />
                          <span>{isAyahBookmarked(currentSurah, activePlayingAyah) ? 'محفوظة' : 'حفظ'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyVerse(currentSurah, activePlayingAyah, playingSurahName, activePlayingAyahText)}
                          className="min-h-[38px] rounded-xl bg-gray-50 dark:bg-gray-800/80 hover:bg-gray-100 dark:hover:bg-gray-800 border border-gray-200/70 dark:border-gray-700/70 text-gray-700 dark:text-gray-300 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-colors whitespace-nowrap"
                        >
                          {copiedKey === `${currentSurah}-${activePlayingAyah}` ? (
                            <Check size={13} className="text-emerald-500" />
                          ) : (
                            <Copy size={13} />
                          )}
                          <span>{copiedKey === `${currentSurah}-${activePlayingAyah}` ? 'نسخت' : 'نسخ'}</span>
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowAudioModal(true)}
                      className="w-full min-h-[36px] px-3 rounded-xl bg-gray-100/80 dark:bg-gray-800/80 hover:bg-gray-200/70 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Sliders size={13} />
                      <span>فتح إعدادات المشغل المتقدمة والتحميل أوفلاين</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* COMPACT DEFAULT HEADER: Surah · Live Ayah Indicator + Expand Details Button */}
          <div className="flex items-center justify-between gap-2 select-none">
            <button
              type="button"
              onClick={() => {
                if (playingAyahNumber !== null) {
                  onJumpToPlayingAyah?.(currentSurah, activePlayingAyah);
                }
              }}
              className="flex items-center gap-2 min-w-0 text-right flex-1 cursor-pointer group"
              title={playingAyahNumber !== null ? 'الانتقال إلى الآية المتلوة الآن' : undefined}
            >
              <div className={`w-7 h-7 rounded-lg font-bold flex items-center justify-center text-[11px] shrink-0 tabular-nums transition-colors ${
                isAudioPlaying
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}>
                {playingAyahNumber !== null ? toArabicNumerals(activePlayingAyah) : <Volume2 size={14} />}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="font-bold text-xs font-serif text-[var(--color-primary-dark)] dark:text-emerald-300 truncate group-hover:underline leading-tight">
                    سُورَةُ {playingSurahName}
                    <span aria-hidden="true"> · </span>
                    {playingAyahNumber !== null
                      ? `الآية ${toArabicNumerals(activePlayingAyah)}/${toArabicNumerals(playingTotalAyahs)}`
                      : 'السورة كاملة'}
                  </span>
                  {playingAyahNumber !== null && (
                    <Navigation size={10} className="text-emerald-600 dark:text-emerald-400 shrink-0 opacity-75" />
                  )}
                </div>

                {/* Clean unboxed single-line metadata */}
                <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate tabular-nums">
                  <span>{reciterObj.name}</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {isAudioPlaying
                      ? (telemetry.isWaiting
                          ? `ترديد ${telemetry.countdown}ث`
                          : telemetry.isOffline
                            ? 'تلاوة متصلة · أوفلاين'
                            : 'تلاوة متصلة · بث مباشر')
                      : 'متوقف مؤقتاً'}
                  </span>
                  {repeatMode === 'range' && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        {rangeStart === 1 && rangeEnd === playingTotalAyahs
                          ? 'تكرار السورة'
                          : `حلقة ${toArabicNumerals(rangeStart)}–${toArabicNumerals(rangeEnd)}`}
                      </span>
                    </>
                  )}
                  {sleepTimerRemainingSec !== null && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span className="text-amber-600 dark:text-amber-400 font-semibold">
                        ⏱ {formatCompactTime(sleepTimerRemainingSec)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIsDetailsExpanded(prev => !prev)}
              className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-bold flex items-center gap-1 shrink-0 transition-colors cursor-pointer whitespace-nowrap ${
                isDetailsExpanded
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-750 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'
              }`}
              aria-expanded={isDetailsExpanded}
              title={isDetailsExpanded ? 'طي التفاصيل' : 'عرض التفاصيل والخيارات'}
            >
              <span>{isDetailsExpanded ? 'طي' : 'التفاصيل'}</span>
              {isDetailsExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            </button>
          </div>

          {/* THIN LIVE FULL-SURAH SCRUBBER */}
          <div>
            <div className="space-y-0.5" dir="ltr">
              <input
                type="range"
                min={0}
                max={telemetry.duration > 0 ? telemetry.duration : 100}
                step={0.5}
                value={telemetry.duration > 0 ? Math.min(telemetry.currentTime, telemetry.duration) : 0}
                disabled={telemetry.duration <= 0}
                onChange={(e) => sendCommand('seek', Number(e.target.value))}
                className="w-full h-1 accent-emerald-600 cursor-pointer rounded-full bg-gray-200 dark:bg-gray-700 disabled:opacity-50"
                aria-label="تقديم أو تأخير تلاوة السورة"
              />
              <div className="flex justify-between items-center text-[10px] font-medium text-gray-500 dark:text-gray-400 tabular-nums">
                <span>{formatCompactTime(telemetry.currentTime)}</span>
                <span>{telemetry.duration > 0 ? formatCompactTime(telemetry.duration) : '--:--'}</span>
              </div>
            </div>
          </div>

          {/* COMPACT PRIMARY TRANSPORT BAR */}
          <div className="flex items-center gap-1 select-none" dir="rtl">
            <button
              type="button"
              onClick={() => sendCommand('prev')}
              className="flex-1 min-h-[36px] px-2 rounded-xl bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-750 border border-gray-200/80 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all whitespace-nowrap"
              title={telemetry.timingSource ? 'الآية السابقة' : 'السورة السابقة أو بداية السورة'}
            >
              <SkipForward size={13} />
              <span>السابقة</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAudioPlaying(!isAudioPlaying)}
              className={`flex-[1.5] min-h-[36px] px-2.5 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all shadow-xs whitespace-nowrap ${
                isAudioPlaying
                  ? 'bg-amber-500 hover:bg-amber-600 text-white'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {isAudioPlaying ? <Pause size={14} /> : <Play size={14} />}
              <span>{isAudioPlaying ? 'إيقاف مؤقت' : 'متابعة'}</span>
            </button>

            <button
              type="button"
              onClick={() => sendCommand('next')}
              className="flex-1 min-h-[36px] px-2 rounded-xl bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-750 border border-gray-200/80 dark:border-gray-700 text-gray-700 dark:text-gray-200 font-bold text-[11px] flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all whitespace-nowrap"
              title={telemetry.timingSource ? 'الآية التالية' : 'السورة التالية'}
            >
              <span>التالية</span>
              <SkipBack size={13} />
            </button>

            <button
              type="button"
              onClick={stopAudioPlayback}
              className="min-w-[36px] min-h-[36px] rounded-xl bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/40 flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0"
              title="إنهاء وإغلاق الاستماع"
            >
              <Square size={12} className="fill-current" />
            </button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
};
