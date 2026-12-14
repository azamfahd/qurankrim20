import React from 'react';
import { X, Bookmark as BookmarkIcon, Trash2, Calendar, Play, Pause, Copy, Share2, WifiOff, BookOpen, Loader2, Headphones } from 'lucide-react';
import { Bookmark } from '../types';
import { normalizeReciterId, getReciterName } from '../utils/quranAudio';
import { AyahAudioCacheService } from '../quran-platform/services/ayahAudioCacheService';
import { playSurahAyahSegment, AyahSegmentPlaybackHandle } from '../quran-platform/services/surahSegmentAudio';
import { motion, AnimatePresence } from 'framer-motion';

interface BookmarksModalProps {
  isOpen: boolean;
  onClose: () => void;
  bookmarks: Bookmark[];
  onRemoveBookmark: (id: string) => void;
  isOnline: boolean;
  reciter?: string;
  onShowToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  onOpenQuran?: (surah?: number, ayah?: number, view?: any) => void;
}

const getStoredSettingsReciter = (): string => {
  try {
    const direct = localStorage.getItem('anis_settings_reciter');
    if (direct) return direct;
    const savedSettings = localStorage.getItem('anis_settings');
    if (savedSettings) {
      const parsed = JSON.parse(savedSettings);
      if (parsed?.reciter) return parsed.reciter;
    }
  } catch {}
  return 'ar.faresabbad';
};

export const BookmarksModal: React.FC<BookmarksModalProps> = ({ 
  isOpen, 
  onClose, 
  bookmarks, 
  onRemoveBookmark,
  isOnline,
  reciter,
  onShowToast,
  onOpenQuran
}) => {
  const [playingId, setPlayingId] = React.useState<string | null>(null);
  const [loadingId, setLoadingId] = React.useState<string | null>(null);
  const [cachedCoords, setCachedCoords] = React.useState<Set<string>>(() => new Set());
  const segmentHandleRef = React.useRef<AyahSegmentPlaybackHandle | null>(null);
  const [currentReciter, setCurrentReciter] = React.useState<string>(() => {
    return reciter || getStoredSettingsReciter();
  });

  React.useEffect(() => {
    if (reciter) setCurrentReciter(reciter);
  }, [reciter]);

  React.useEffect(() => {
    const handleSettingsReciterChange = (e: Event) => {
      const customEvent = e as CustomEvent<string>;
      const incoming = customEvent?.detail || getStoredSettingsReciter();
      if (incoming) setCurrentReciter(incoming);
    };
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === 'anis_settings_reciter' && e.newValue) {
        setCurrentReciter(e.newValue);
      } else if (e.key === 'anis_settings' && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed?.reciter) setCurrentReciter(parsed.reciter);
        } catch {}
      }
    };
    window.addEventListener('anis_settings_reciter_changed', handleSettingsReciterChange);
    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('anis_settings_reciter_changed', handleSettingsReciterChange);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  const activeReciter = normalizeReciterId(currentReciter);
  const reciterDisplayName = getReciterName(activeReciter);

  React.useEffect(() => {
    if (!isOpen) {
      if (segmentHandleRef.current) {
        segmentHandleRef.current.stop();
        segmentHandleRef.current = null;
      }
      setPlayingId(null);
      setLoadingId(null);
      return;
    }

    let isMounted = true;
    const refreshCachedSet = async () => {
      try {
        const coords = await AyahAudioCacheService.getCachedCoordinatesSet(
          activeReciter,
          bookmarks.map((b) => b.verse)
        );
        if (isMounted) setCachedCoords(coords);
      } catch {}
    };

    void refreshCachedSet();

    let prewarmTimer: ReturnType<typeof setTimeout> | null = null;
    if (isOnline && bookmarks.length > 0) {
      prewarmTimer = setTimeout(() => {
        void AyahAudioCacheService.prewarmVerses(
          activeReciter,
          bookmarks.map((b) => b.verse),
          3
        );
      }, 220);
    }

    const handleAyahCacheChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ reciterId?: string; surahNumber?: number; ayahNumber?: number; cached?: boolean }>).detail;
      if (detail && detail.reciterId === activeReciter && detail.surahNumber && detail.ayahNumber) {
        if (detail.cached) {
          setCachedCoords((prev) => {
            const next = new Set(prev);
            next.add(`${detail.surahNumber}_${detail.ayahNumber}`);
            return next;
          });
        } else {
          void refreshCachedSet();
        }
      }
    };

    const handleSurahCacheChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ reciterId?: string }>).detail;
      if (detail && detail.reciterId === activeReciter) {
        void refreshCachedSet();
      }
    };

    window.addEventListener('quran_ayah_cache_changed', handleAyahCacheChanged);
    window.addEventListener('quran_full_surah_cache_changed', handleSurahCacheChanged);

    return () => {
      isMounted = false;
      if (prewarmTimer) clearTimeout(prewarmTimer);
      window.removeEventListener('quran_ayah_cache_changed', handleAyahCacheChanged);
      window.removeEventListener('quran_full_surah_cache_changed', handleSurahCacheChanged);
      if (segmentHandleRef.current) {
        segmentHandleRef.current.stop();
        segmentHandleRef.current = null;
      }
    };
  }, [isOpen, bookmarks, activeReciter, isOnline]);

  const toggleAudio = (bookmark: Bookmark) => {
    const surahNum = bookmark.verse.surahNumber;
    const ayahNum = bookmark.verse.ayahNumber;
    const isItemCached = Boolean(surahNum && ayahNum && cachedCoords.has(`${surahNum}_${ayahNum}`));

    if (!isOnline && !isItemCached) {
      onShowToast("عذراً، التشغيل الصوتي يتطلب اتصالاً بالإنترنت.", 'info');
      return;
    }

    if (playingId === bookmark.id || loadingId === bookmark.id) {
      if (segmentHandleRef.current) {
        segmentHandleRef.current.stop();
        segmentHandleRef.current = null;
      }
      setPlayingId(null);
      setLoadingId(null);
      return;
    }

    if (segmentHandleRef.current) {
      segmentHandleRef.current.stop();
      segmentHandleRef.current = null;
    }

    if (!surahNum || !ayahNum) {
      onShowToast("عذراً، لم نتمكن من العثور على رابط التلاوة لهذا القارئ.", 'error');
      return;
    }

    setLoadingId(isItemCached ? null : bookmark.id);
    setPlayingId(isItemCached ? bookmark.id : null);
    segmentHandleRef.current = playSurahAyahSegment({
      surahNumber: surahNum,
      ayahNumber: ayahNum,
      reciterId: activeReciter,
      onStart: () => {
        setLoadingId(null);
        setPlayingId(bookmark.id);
      },
      onEnded: () => {
        segmentHandleRef.current = null;
        setLoadingId(null);
        setPlayingId(null);
      },
      onError: (msg) => {
        segmentHandleRef.current = null;
        setLoadingId(null);
        setPlayingId(null);
        onShowToast(msg || "عذراً، فشل تحميل التلاوة. قد يكون الرابط غير متاح حالياً.", 'error');
      }
    });
  };

  const handleCopy = (bookmark: Bookmark) => {
    const text = `${bookmark.verse.arabicText} ﴿${bookmark.verse.ayahNumber}﴾\n[سورة ${bookmark.verse.surahName}]\n\n- عبر تطبيق أنيس القلوب`;
    navigator.clipboard.writeText(text);
    onShowToast('تم نسخ الآية', 'success');
  };

  const handleShare = async (bookmark: Bookmark) => {
    const text = `${bookmark.verse.arabicText} ﴿${bookmark.verse.ayahNumber}﴾\n[سورة ${bookmark.verse.surahName}]\n\n- عبر تطبيق أنيس القلوب`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'أنيس القلوب - رفيقك القرآني',
          text: text,
        });
      } catch (error: any) {
        if (error.name !== 'AbortError' && !error.message?.includes('canceled')) {
          console.error('Error sharing:', error);
        }
      }
    } else {
      navigator.clipboard.writeText(text);
      onShowToast('تم نسخ النص للمشاركة', 'success');
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          key="bookmarks-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="modal-backdrop flex items-center justify-center p-4 z-50" 
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onClose();
            }
          }}
        >
          <motion.div 
            key="bookmarks-modal-container"
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ type: "spring", duration: 0.5, bounce: 0.3 }}
            className="bg-white w-full max-w-2xl rounded-[2rem] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" 
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-gray-100 bg-gradient-to-b from-[var(--color-primary-light)] to-white">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-[var(--color-primary)] text-white flex items-center justify-center shadow-md">
                  <BookmarkIcon size={20} />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-[var(--color-primary-dark)]">الآيات المحفوظة</h2>
                  <p className="text-[11px] text-gray-500 flex items-center gap-1 mt-0.5">
                    <Headphones size={11} className="text-[var(--color-primary)]" />
                    <span>{reciterDisplayName}</span>
                  </p>
                </div>
              </div>
              <button 
                onClick={onClose} 
                className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 flex items-center justify-center text-gray-500 hover:text-gray-700 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto p-6 bg-gray-50/50 custom-scrollbar">
              {bookmarks.length === 0 ? (
                <motion.div 
                  key="bookmarks-empty-state"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex flex-col items-center justify-center h-full text-center py-16"
                >
                  <div className="w-24 h-24 rounded-full bg-[var(--color-primary-light)] flex items-center justify-center mb-6 opacity-50">
                    <BookmarkIcon size={48} className="text-[var(--color-primary)]" />
                  </div>
                  <h3 className="text-xl font-bold text-gray-700 mb-2">لا توجد آيات محفوظة</h3>
                  <p className="text-gray-500 max-w-sm">يمكنك حفظ الآيات التي تلامس قلبك للعودة إليها لاحقاً من خلال النقر على أيقونة الحفظ بجوار كل آية.</p>
                </motion.div>
              ) : (
                <div className="flex flex-col gap-6">
                  <AnimatePresence>
                    {bookmarks.map((bookmark, index) => {
                      const isItemCached = Boolean(
                        bookmark.verse.surahNumber &&
                          bookmark.verse.ayahNumber &&
                          cachedCoords.has(`${bookmark.verse.surahNumber}_${bookmark.verse.ayahNumber}`)
                      );
                      const isItemLoading = loadingId === bookmark.id;
                      const isItemPlaying = playingId === bookmark.id;
                      return (
                      <motion.div 
                        key={bookmark.id || `${bookmark.verse?.surahNumber || 0}_${bookmark.verse?.ayahNumber || 0}_${bookmark.dateAdded || index}`}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ delay: index * 0.05 }}
                        className="bg-white rounded-2xl p-6 shadow-sm border border-gray-100 relative group hover:shadow-md transition-shadow"
                      >
                        <div className="flex justify-between items-start mb-6">
                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="bg-[var(--color-primary-light)] text-[var(--color-primary-dark)] px-4 py-1.5 rounded-full text-xs font-bold flex items-center gap-2 border border-[var(--color-border)]">
                              <span>سورة {bookmark.verse.surahName}</span>
                              <span className="text-[var(--color-accent)] opacity-50">|</span>
                              <span>الآية {bookmark.verse.ayahNumber}</span>
                            </div>
                            {isItemCached && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                                <span>محفوظة محلياً</span>
                              </span>
                            )}
                          </div>
                          <button 
                            onClick={() => onRemoveBookmark(bookmark.id)}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                            title="إزالة من المحفوظات"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                        
                        <p className="font-bold text-2xl text-center leading-loose text-gray-800 mb-8 px-4" dir="rtl" style={{ fontFamily: 'var(--font-serif)' }}>
                          {bookmark.verse.arabicText}
                        </p>
                        
                        <div className="flex justify-between items-center border-t border-gray-50 pt-4">
                          <div className="text-xs text-gray-400 flex items-center gap-1.5 bg-gray-50 px-3 py-1.5 rounded-full">
                            <Calendar size={12} />
                            {new Date(bookmark.dateAdded).toLocaleDateString('ar-SA')}
                          </div>
                          
                          <div className="flex gap-2">
                            <button 
                              onClick={() => handleCopy(bookmark)}
                              className="w-9 h-9 rounded-full flex items-center justify-center text-gray-500 hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-light)] transition-colors"
                              title="نسخ الآية"
                            >
                              <Copy size={16} />
                            </button>
                            <button 
                              onClick={() => handleShare(bookmark)}
                              className="w-9 h-9 rounded-full flex items-center justify-center text-gray-500 hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-light)] transition-colors"
                              title="مشاركة"
                            >
                              <Share2 size={16} />
                            </button>
                            <button 
                              onClick={() => {
                                onOpenQuran?.(bookmark.verse.surahNumber, bookmark.verse.ayahNumber, 'reader');
                                onClose();
                              }}
                              className="w-9 h-9 rounded-full flex items-center justify-center text-gray-500 hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-light)] transition-colors"
                              title="فتح في المصحف"
                            >
                              <BookOpen size={16} />
                            </button>
                            <button 
                              onClick={() => toggleAudio(bookmark)}
                              disabled={!isOnline && !isItemCached}
                              className={`relative w-9 h-9 rounded-full flex items-center justify-center transition-colors ${isItemPlaying || isItemLoading ? 'bg-[var(--color-primary)] text-white shadow-md' : 'text-gray-500 hover:text-[var(--color-primary)] hover:bg-[var(--color-primary-light)]'}`}
                              title={isItemCached ? `استماع فوري (محفوظة بصوت ${reciterDisplayName})` : (isOnline ? `استماع بصوت ${reciterDisplayName}` : 'يتطلب اتصالاً بالإنترنت')}
                            >
                              {(!isOnline && !isItemCached) ? (
                                <WifiOff size={16} />
                              ) : isItemLoading ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : isItemPlaying ? (
                                <Pause size={16} />
                              ) : (
                                <>
                                  <Play size={16} fill="currentColor" />
                                  {isItemCached && (
                                    <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 border border-white" />
                                  )}
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
