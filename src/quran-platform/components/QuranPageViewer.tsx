import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuranContext } from '../store/QuranContext';
import { QuranDataService } from '../services/QuranDataService';
import { QuranSyncService } from '../services/quranSyncService';
import {
  ChevronRight,
  ChevronLeft,
  EyeOff,
  Eye,
  Sliders,
  Maximize2,
  BookOpen,
  AlignJustify,
  Check,
  Plus,
  StickyNote,
  Compass,
  RefreshCw
} from 'lucide-react';
import { MUSHAF_THEMES } from '../constants/mushafThemes';
import { AyahMarker, getCleanSurahName, DecoratedBismillah, toArabicNumerals } from './AyahMarker';
import { AyahInteractiveAudioCard, ActiveAyahTarget } from './AyahInteractiveAudioCard';
import { MushafQuickJumpModal } from './MushafQuickJumpModal';
import {
  HighlightColor,
  HIGHLIGHT_COLOR_OPTIONS,
  AyahNoteEntry,
  loadHighlightsMap,
  saveVerseHighlight,
  loadNotesMap,
  saveVerseNote,
  getWirdStatus,
  togglePageReadInWird,
  WirdComputedStatus
} from '../utils/khatmaWird';

const BISMILLAH_PREFIX_REGEX =
  /^ب\p{M}*س\p{M}*م\p{M}*\s+[ٱا]\p{M}*ل\p{M}*ل\p{M}*ه\p{M}*\s+[ٱا]\p{M}*ل\p{M}*ر\p{M}*ح\p{M}*م\p{M}*ن\p{M}*\s+[ٱا]\p{M}*ل\p{M}*ر\p{M}*ح\p{M}*ي\p{M}*م\p{M}*\s*/u;

function formatHizbQuarterLabel(hizbQuarter: number): string {
  const hizb = Math.ceil(hizbQuarter / 4);
  const rem = (hizbQuarter - 1) % 4;
  if (rem === 0) return `الحزب ${toArabicNumerals(hizb)}`;
  if (rem === 1) return `ربع الحزب ${toArabicNumerals(hizb)}`;
  if (rem === 2) return `نصف الحزب ${toArabicNumerals(hizb)}`;
  return `٣ أرباع الحزب ${toArabicNumerals(hizb)}`;
}

export const QuranPageViewer: React.FC = () => {
  const { 
    currentPage, 
    setCurrentPage, 
    mushafTheme, 
    fontSize, 
    readerLayout,
    setReaderLayout,
    playingAyahNumber, 
    isAudioPlaying,
    isAudioSessionActive,
    setPlayingAyahNumber,
    currentSurah,
    setCurrentSurah,
    currentAyah,
    setCurrentAyah,
    setSurahAndAyah,
    setCurrentView,
    openSurahSettings,
    isImmersive,
    setIsImmersive,
    showQuickJumpModal,
    setShowQuickJumpModal,
    rangePickMode,
    rangePickOrigin,
    completeRangePickTap
  } = useQuranContext();

  const [pageData, setPageData] = useState<any>(() => QuranDataService.getCachedPageSync(currentPage));
  const [prevPageLastHizbQuarter, setPrevPageLastHizbQuarter] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !QuranDataService.getCachedPageSync(currentPage));
  const [reloadTrigger, setReloadTrigger] = useState<number>(0);
  const [activeAyahMenu, setActiveAyahMenu] = useState<string | null>(null);
  const [bookmarks, setBookmarks] = useState<{surah: number, ayah: number}[]>([]);
  const [highlightsMap, setHighlightsMap] = useState<Record<string, HighlightColor>>(() => loadHighlightsMap());
  const [notesMap, setNotesMap] = useState<Record<string, AyahNoteEntry>>(() => loadNotesMap());
  const [wirdStatus, setWirdStatus] = useState<WirdComputedStatus>(() => getWirdStatus());

  const [isMemorizeMode, setIsMemorizeMode] = useState<boolean>(false);
  const [revealedWords, setRevealedWords] = useState<Set<string>>(new Set());
  const [swipeOffsetX, setSwipeOffsetX] = useState<number>(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const isAutoScrollingRef = useRef<boolean>(false);
  const skipNextAutoScrollRef = useRef<boolean>(false);
  const scrollRafRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; axis: 'x' | 'y' | null } | null>(null);

  const themeConfig = useMemo(
    () => MUSHAF_THEMES.find(t => t.id === mushafTheme) || MUSHAF_THEMES[0],
    [mushafTheme]
  );

  const currentPageRef = useRef(currentPage);
  const currentSurahRef = useRef(currentSurah);
  const currentAyahRef = useRef(currentAyah);
  const isAudioPlayingRef = useRef(isAudioPlaying);
  const isAudioSessionActiveRef = useRef(isAudioSessionActive);

  currentPageRef.current = currentPage;

  useEffect(() => {
    currentSurahRef.current = currentSurah;
  }, [currentSurah]);

  useEffect(() => {
    currentAyahRef.current = currentAyah;
  }, [currentAyah]);

  useEffect(() => {
    isAudioPlayingRef.current = isAudioPlaying;
  }, [isAudioPlaying]);

  useEffect(() => {
    isAudioSessionActiveRef.current = isAudioSessionActive;
  }, [isAudioSessionActive]);

  // Listen to highlights, notes, and wird updates globally
  useEffect(() => {
    const syncHighlights = () => setHighlightsMap(loadHighlightsMap());
    const syncNotes = () => setNotesMap(loadNotesMap());
    const syncWird = () => setWirdStatus(getWirdStatus());

    window.addEventListener('quran_highlights_updated', syncHighlights);
    window.addEventListener('quran_notes_updated', syncNotes);
    window.addEventListener('quran_wird_updated', syncWird);

    return () => {
      window.removeEventListener('quran_highlights_updated', syncHighlights);
      window.removeEventListener('quran_notes_updated', syncNotes);
      window.removeEventListener('quran_wird_updated', syncWird);
    };
  }, []);

  const handleSetHighlightColor = (surahNum: number, ayahNum: number, color: HighlightColor | null) => {
    const next = saveVerseHighlight(surahNum, ayahNum, color);
    setHighlightsMap(next);
  };

  const handleSaveAyahNote = (surahNum: number, ayahNum: number, noteText: string) => {
    const next = saveVerseNote(surahNum, ayahNum, noteText);
    setNotesMap(next);
  };

  // Fetch Page Data when currentPage changes + Prefetch adjacent pages (zero spinner flash if cached/bundled)
  useEffect(() => {
    let active = true;
    const requestedPage = currentPage;
    const fetchPage = async () => {
      isAutoScrollingRef.current = true; // Block scroll detection immediately on page load initiation
      const syncData = QuranDataService.getCachedPageSync(requestedPage);
      let data = syncData;

      if (syncData) {
        setPageData(syncData);
        setLoading(false);
      } else {
        setLoading(true);
        data = await QuranDataService.getPage(requestedPage);
        if (!active || currentPageRef.current !== requestedPage) return;
        setPageData(data);
        setLoading(false);
      }

      setActiveAyahMenu(null);
      setRevealedWords(new Set());
      setSwipeOffsetX(0);

      // Prefetch adjacent pages quietly for instant page turns
      if (requestedPage < 604) {
        QuranDataService.prefetchPage(requestedPage + 1);
      }
      if (requestedPage > 1) {
        QuranDataService.prefetchPage(requestedPage - 1);
        QuranDataService.getPage(requestedPage - 1)
          .then((prevData) => {
            if (!active || currentPageRef.current !== requestedPage) return;
            const prevAyahs = prevData?.ayahs;
            if (Array.isArray(prevAyahs) && prevAyahs.length > 0) {
              setPrevPageLastHizbQuarter(prevAyahs[prevAyahs.length - 1]?.hizbQuarter ?? null);
            } else {
              setPrevPageLastHizbQuarter(null);
            }
          })
          .catch(() => {
            if (active) setPrevPageLastHizbQuarter(null);
          });
      } else {
        setPrevPageLastHizbQuarter(null);
      }

      // Never overwrite active playback position on page load or auto-turn
      if (isAudioPlayingRef.current || isAudioSessionActiveRef.current) {
        return;
      }

      if (data && data.ayahs && data.ayahs.length > 0) {
        const latestSurah = currentSurahRef.current;
        const latestAyah = currentAyahRef.current;
        
        // Check if the currently set currentSurah AND currentAyah are on this page
        const isCurrentAyahOnPage = data.ayahs.some((a: any) => a.surah.number === latestSurah && a.numberInSurah === latestAyah);
        
        if (isCurrentAyahOnPage) {
          setPlayingAyahNumber(latestAyah);
        } else {
          // If our selected surah is on this page, select the first ayah of our surah on this page
          const ourSurahAyah = data.ayahs.find((a: any) => a.surah.number === latestSurah);
          if (ourSurahAyah) {
            setCurrentSurah(latestSurah);
            setCurrentAyah(ourSurahAyah.numberInSurah);
            setPlayingAyahNumber(ourSurahAyah.numberInSurah);
          } else {
            // Otherwise, fall back to the first ayah of the page
            const firstAyah = data.ayahs[0];
            setCurrentSurah(firstAyah.surah.number);
            setCurrentAyah(firstAyah.numberInSurah);
            setPlayingAyahNumber(firstAyah.numberInSurah);
          }
        }
      }
    };
    fetchPage();

    try {
      const savedBookmarks = JSON.parse(localStorage.getItem('quran_bookmarks') || '[]');
      setBookmarks(Array.isArray(savedBookmarks) ? savedBookmarks : []);
    } catch {
      setBookmarks([]);
    }
    setHighlightsMap(loadHighlightsMap());
    setNotesMap(loadNotesMap());
    setWirdStatus(getWirdStatus());

    return () => {
      active = false;
    };
  }, [currentPage, reloadTrigger]);

  // Sync Audio Playback with Page numbers (works for both ayah-by-ayah and smart full-surah tracking)
  useEffect(() => {
    let active = true;
    if (!loading && pageData && pageData.ayahs && playingAyahNumber && isAudioPlaying) {
      // Check if active playing verse belongs to another page
      const ayahOnThisPage = pageData.ayahs.find((a: any) => a.surah.number === currentSurah && a.numberInSurah === playingAyahNumber);
      if (!ayahOnThisPage) {
        // Find page of playing ayah
        QuranDataService.getSurah(currentSurah).then(surah => {
          if (!active || !isAudioPlayingRef.current) return;
          if (surah && surah.ayahs) {
            const foundAyah = surah.ayahs.find((a: any) => a.numberInSurah === playingAyahNumber);
            if (foundAyah && foundAyah.page && foundAyah.page !== currentPage) {
              isAutoScrollingRef.current = true; // Block scroll detection
              setCurrentPage(foundAyah.page);
            }
          }
        });
      }
    }
    return () => {
      active = false;
    };
  }, [playingAyahNumber, isAudioPlaying, currentSurah, loading, pageData]);

  // Auto-scroll to target verse on page ONLY when actively playing audio or explicitly jumping to a deep ayah
  useEffect(() => {
    let scrollEndTimer: NodeJS.Timeout;
    let timer: NodeJS.Timeout;
    const isPlaybackActive = Boolean(isAudioPlaying && playingAyahNumber);
    const targetAyahToScroll = isPlaybackActive ? playingAyahNumber : currentAyah;

    if (!loading && pageData) {
      if (skipNextAutoScrollRef.current && !isPlaybackActive) {
        skipNextAutoScrollRef.current = false;
        isAutoScrollingRef.current = false;
        return;
      }

      isAutoScrollingRef.current = true; // Lock scroll detection immediately before scrolling starts

      timer = setTimeout(() => {
        const element = targetAyahToScroll
          ? document.getElementById(`page-ayah-${currentSurah}-${targetAyahToScroll}`)
          : null;
        if (element) {
          element.scrollIntoView({ behavior: 'smooth', block: 'center' });
          scrollEndTimer = setTimeout(() => {
            isAutoScrollingRef.current = false; // Unlock scroll detection after scroll is complete and stable
          }, 900);
        } else {
          isAutoScrollingRef.current = false;
        }
      }, 120);

      return () => {
        clearTimeout(timer);
        clearTimeout(scrollEndTimer);
      };
    }
  }, [loading, pageData, currentAyah, currentPage, currentSurah, playingAyahNumber, isAudioPlaying]);

  // Dismiss Ayah action menu when tapping outside both the active ayah AND the floating action bar
  useEffect(() => {
    if (activeAyahMenu === null) return;

    // Click/Touch Outside listener: Hide only if tapping outside both the active ayah AND the action bar
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement;
      if (
        target.closest('#floating-ayah-page-bar') ||
        target.closest(`#page-ayah-${activeAyahMenu}`)
      ) {
        return;
      }
      setActiveAyahMenu(null);
    };

    const clickListenerTimeout = setTimeout(() => {
      window.addEventListener('click', handleOutsideClick);
      window.addEventListener('touchstart', handleOutsideClick, { passive: true });
    }, 100);

    return () => {
      clearTimeout(clickListenerTimeout);
      window.removeEventListener('click', handleOutsideClick);
      window.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [activeAyahMenu]);

  const handleNextPage = () => {
    if (currentPage < 604) {
      isAutoScrollingRef.current = true;
      skipNextAutoScrollRef.current = true;
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      setCurrentPage(currentPage + 1);
    }
  };

  const handlePrevPage = () => {
    if (currentPage > 1) {
      isAutoScrollingRef.current = true;
      skipNextAutoScrollRef.current = true;
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      setCurrentPage(currentPage - 1);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 1) {
      touchStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        axis: null
      };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;

    if (!touchStartRef.current.axis) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.15) {
        touchStartRef.current.axis = 'x';
      } else if (Math.abs(dy) > 10) {
        touchStartRef.current.axis = 'y';
      }
    }

    if (touchStartRef.current.axis === 'x') {
      const clamped = Math.max(-110, Math.min(110, dx * 0.55));
      setSwipeOffsetX(clamped);
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    setSwipeOffsetX(0);
    if (!touchStartRef.current || e.changedTouches.length === 0) {
      touchStartRef.current = null;
      return;
    }
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    const lockedAxis = touchStartRef.current.axis;
    touchStartRef.current = null;

    if ((lockedAxis === 'x' || (lockedAxis === null && Math.abs(dy) < 45)) && Math.abs(dx) > 50) {
      if (dx > 0) {
        handleNextPage();
      } else {
        handlePrevPage();
      }
    }
  };

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const handleScroll = () => {
    // Detect active Surah on scroll only when idle (never trigger auto-scroll bounce or interrupt audio)
    if (isAutoScrollingRef.current || isAudioPlayingRef.current) return;

    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (!scrollContainerRef.current || isAutoScrollingRef.current || isAudioPlayingRef.current) return;

      const el = scrollContainerRef.current;
      const containerRect = el.getBoundingClientRect();
      const sections = el.querySelectorAll('[id^="page-surah-section-"]');
      const containerTop = containerRect.top;
      const targetY = containerTop + 120;

      let bestSection: { id: number; distance: number; visibleHeight: number } | null = null;
      let closestSurahId: number | null = null;

      sections.forEach((section: any) => {
        const rect = section.getBoundingClientRect();
        const idParts = section.id.split('-');
        const surahId = parseInt(idParts[idParts.length - 1], 10);

        if (rect.top <= targetY && rect.bottom >= targetY) {
          closestSurahId = surahId;
        }

        const distance = Math.abs(rect.top - targetY);
        const topVisible = Math.max(rect.top, containerRect.top);
        const bottomVisible = Math.min(rect.bottom, containerRect.bottom);
        const visibleHeight = Math.max(0, bottomVisible - topVisible);

        if (!bestSection || visibleHeight > bestSection.visibleHeight || (visibleHeight === bestSection.visibleHeight && distance < bestSection.distance)) {
          bestSection = { id: surahId, distance, visibleHeight };
        }
      });

      if (closestSurahId === null && bestSection && bestSection.visibleHeight > 0) {
        closestSurahId = bestSection.id;
      }

      if (closestSurahId !== null && closestSurahId !== currentSurahRef.current) {
        if (pageData && pageData.ayahs) {
          const firstAyahOfThisSurahOnPage = pageData.ayahs.find((a: any) => a.surah.number === closestSurahId);
          // Prevent updating Surah during manual scroll from triggering an auto-scroll bounce
          skipNextAutoScrollRef.current = true;
          if (firstAyahOfThisSurahOnPage) {
            setSurahAndAyah(closestSurahId, firstAyahOfThisSurahOnPage.numberInSurah);
            setPlayingAyahNumber(firstAyahOfThisSurahOnPage.numberInSurah);
          } else {
            setSurahAndAyah(closestSurahId, 1);
            setPlayingAyahNumber(1);
          }
        }
      }
    });
  };

  const toggleBookmark = (surahNum: number, ayahNum: number) => {
    const isBookmarked = bookmarks.some(b => b.surah === surahNum && b.ayah === ayahNum);
    let newBookmarks;
    if (isBookmarked) {
      newBookmarks = bookmarks.filter(b => !(b.surah === surahNum && b.ayah === ayahNum));
    } else {
      newBookmarks = [...bookmarks, { surah: surahNum, ayah: ayahNum }];
    }
    setBookmarks(newBookmarks);
    localStorage.setItem('quran_bookmarks', JSON.stringify(newBookmarks));
    setActiveAyahMenu(null);

    // Auto-sync background
    QuranSyncService.isUserLoggedIn().then(logged => {
      if (logged) QuranSyncService.pushToCloud();
    });
  };

  if (loading) {
    return (
      <div className={`flex flex-col justify-center items-center h-full ${themeConfig.previewBg}`}>
        <div className="w-12 h-12 border-4 border-[var(--color-primary)] border-t-transparent rounded-full animate-spin mb-3"></div>
        <p className="text-xs font-bold text-gray-500">جاري تحميل الصفحة {currentPage} من المصحف...</p>
      </div>
    );
  }

  if (!pageData || !pageData.ayahs || pageData.ayahs.length === 0) {
    return (
      <div className={`flex flex-col justify-center items-center gap-3 h-full p-6 text-center text-gray-600 dark:text-gray-300 ${themeConfig.previewBg}`} dir="rtl">
        <p className="text-sm font-bold">عذراً، تعذر تحميل الصفحة {toArabicNumerals(currentPage)} حالياً.</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">اضغط على إعادة المحاولة أو ارجع إلى الفهرس.</p>
        <div className="flex items-center gap-2 mt-1">
          <button
            type="button"
            onClick={() => setReloadTrigger((v) => v + 1)}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <RefreshCw size={14} />
            <span>إعادة المحاولة</span>
          </button>
          <button
            type="button"
            onClick={() => setCurrentView('index')}
            className="px-4 py-2 rounded-xl bg-gray-200 dark:bg-gray-800 text-gray-800 dark:text-gray-200 text-xs font-bold cursor-pointer"
          >
            الرجوع للفهرس
          </button>
        </div>
      </div>
    );
  }

  // Get Surah Info from first ayah of page
  const firstAyah = pageData.ayahs[0];
  const juzNumber = firstAyah.juz;
  const pageHizbNumber = firstAyah.hizbQuarter ? Math.ceil(firstAyah.hizbQuarter / 4) : Math.ceil((juzNumber || 1) * 2 - 1);
  const isPrintedMode = readerLayout === 'printed';
  const isPageReadInWird = wirdStatus.plan.completedPagesToday.includes(currentPage);

  // Build surah sections while preserving flat global ayah index so hizbQuarter transitions stay accurate across surahs on a page
  const surahSections: Array<{ surah: any; ayahs: Array<{ ayah: any; prevHizbQuarter: number | null; isVeryFirstOnFirstPage: boolean }> }> = [];
  let runningPrevHizbQuarter: number | null = prevPageLastHizbQuarter;
  pageData.ayahs.forEach((ayah: any, globalIdx: number) => {
    const surahId = ayah.surah.number;
    let lastSection = surahSections[surahSections.length - 1];
    if (!lastSection || lastSection.surah.number !== surahId) {
      lastSection = { surah: ayah.surah, ayahs: [] };
      surahSections.push(lastSection);
    }
    lastSection.ayahs.push({
      ayah,
      prevHizbQuarter: runningPrevHizbQuarter,
      isVeryFirstOnFirstPage: currentPage === 1 && globalIdx === 0
    });
    runningPrevHizbQuarter = ayah.hizbQuarter ?? runningPrevHizbQuarter;
  });

  // Determine primary surah for header
  let primarySurah = firstAyah.surah;
  const matchingSection = surahSections.find((sec) => sec.surah.number === currentSurah);
  if (matchingSection) {
    primarySurah = matchingSection.surah;
  }

  return (
    <div className={`flex flex-col h-full ${themeConfig.previewBg} relative select-none overflow-hidden text-right`} dir="rtl">
      
      {/* Non-reflowing Sticky Page Header Bar */}
      {!isImmersive && (
        <div className="border-b border-gray-200/50 dark:border-gray-800 shrink-0 bg-black/5 dark:bg-white/5 backdrop-blur-xs z-20">
          <div className="flex items-center justify-between px-2.5 sm:px-5 py-2 text-xs font-bold gap-1.5">
            <div className="flex items-center gap-1 sm:gap-2 min-w-0">
              <button 
                onClick={() => setCurrentView('index')}
                className="p-1.5 hover:bg-black/10 dark:hover:bg-white/10 rounded-xl transition-colors text-gray-700 dark:text-gray-200 flex items-center gap-1 shrink-0 cursor-pointer"
                title="الرجوع إلى الفهرس"
              >
                <ChevronRight size={18} />
                <span className="text-xs font-bold hidden sm:inline">الفهرس</span>
              </button>
              <span className="text-[var(--color-primary-dark)] dark:text-emerald-400 font-quran font-bold text-base sm:text-lg leading-none select-none truncate">
                سُورَةُ {getCleanSurahName(primarySurah.name)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowQuickJumpModal(true)}
              className="px-2 py-1 rounded-xl bg-white/70 dark:bg-gray-800/70 border border-gray-200/70 dark:border-gray-700 text-gray-800 dark:text-gray-100 hover:border-emerald-500 text-[11px] font-bold flex items-center gap-1 shadow-2xs transition-colors cursor-pointer shrink-0"
              title="الانتقال السريع"
            >
              <Compass size={13} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>ج {toArabicNumerals(juzNumber)} • ص {toArabicNumerals(currentPage)}</span>
            </button>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setReaderLayout(isPrintedMode ? 'flexible' : 'printed')}
                className={`p-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer border ${
                  isPrintedMode
                    ? 'bg-emerald-700 text-white border-emerald-600 shadow-xs'
                    : 'bg-white/60 dark:bg-gray-800/60 border-gray-200/70 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-black/10'
                }`}
                title={isPrintedMode ? 'الوضع الحالي: المصحف الموزون (اضغط للتبديل للوضع المرن)' : 'الوضع الحالي: العرض المرن (اضغط للمصحف الموزون ١٥ سطراً)'}
              >
                {isPrintedMode ? <BookOpen size={14} /> : <AlignJustify size={14} />}
                <span className="hidden md:inline">{isPrintedMode ? 'موزون' : 'مرن'}</span>
              </button>

              <button
                onClick={() => {
                  setIsMemorizeMode(!isMemorizeMode);
                  setRevealedWords(new Set());
                }}
                className={`p-1.5 px-2 sm:px-2.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  isMemorizeMode 
                    ? 'bg-amber-600 text-white shadow-md ring-2 ring-amber-400/50' 
                    : 'hover:bg-black/10 dark:hover:bg-white/10 text-gray-700 dark:text-gray-200'
                }`}
                title="وضع اختبار الحفظ"
              >
                {isMemorizeMode ? <Eye size={15} /> : <EyeOff size={15} />}
                <span className="hidden lg:inline">اختبار الحفظ</span>
              </button>

              <button
                onClick={() => openSurahSettings(primarySurah.number)}
                className="p-1.5 px-2 sm:px-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-bold flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                title="إعدادات وخيارات السورة"
              >
                <Sliders size={15} className="text-amber-600 dark:text-amber-400" />
                <span className="hidden lg:inline">إعدادات السورة</span>
              </button>

              <button 
                onClick={() => {
                  setIsImmersive(true);
                  if (!document.fullscreenElement) {
                    document.documentElement.requestFullscreen().catch(() => {});
                  }
                }}
                className="p-1.5 hover:bg-black/10 dark:hover:bg-white/10 rounded-xl text-xs font-bold text-gray-700 dark:text-gray-200 flex items-center gap-1 transition-all cursor-pointer"
                title="ملء الشاشة (إخفاء الأشرطة والقوائم)"
              >
                <Maximize2 size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Memorization Test Mode Helper Banner */}
      {isMemorizeMode && (
        <div className="bg-amber-500/10 dark:bg-amber-500/20 border-b border-amber-500/30 px-4 py-1.5 text-center text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center justify-between shrink-0 gap-2">
          <span>💡 وضع اختبار الحفظ مفعل: انقر على أي كلمة مخفية لإظهارها</span>
          <button
            onClick={() => setRevealedWords(new Set())}
            className="px-2 py-1 rounded-lg bg-amber-600 text-white text-[11px] hover:bg-amber-700 transition-colors shrink-0"
          >
            إعادة إخفاء الكل
          </button>
        </div>
      )}

      {/* Main Mushaf Frame Page Area - Zero-lag native swipe container */}
      <div 
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className={`flex-1 overflow-y-auto p-2 sm:p-4 md:p-6 ${isAudioSessionActive && !isImmersive ? 'pb-24' : ''} flex items-start justify-center touch-pan-y`}
      >
        <div
          key={currentPage}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => {
            touchStartRef.current = null;
            setSwipeOffsetX(0);
          }}
          className={`w-full ${isPrintedMode ? 'max-w-3xl rounded-xl sm:rounded-2xl p-4 sm:p-7 md:p-9 border-[6px] border-double' : 'max-w-5xl rounded-2xl sm:rounded-3xl p-4 sm:p-6 md:p-10 border-2 sm:border-4'} my-auto shadow-2xl relative transition-colors duration-200 touch-pan-y ${themeConfig.previewBorder} ${themeConfig.previewBg} ${themeConfig.textColor}`}
          style={{
            boxShadow: mushafTheme === 'night' ? '0 25px 50px -12px rgba(0, 0, 0, 0.7)' : '0 20px 40px -10px rgba(139, 90, 43, 0.15)',
            transform: swipeOffsetX ? `translate3d(${swipeOffsetX}px, 0, 0)` : undefined,
            transition: swipeOffsetX ? 'none' : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1)'
          }}
        >
          {/* Islamic Corner Ornaments */}
          <div className={`absolute top-2 right-2 text-xs select-none ${mushafTheme === 'night' ? 'text-emerald-500/60' : 'opacity-40'}`}>☸</div>
          <div className={`absolute top-2 left-2 text-xs select-none ${mushafTheme === 'night' ? 'text-emerald-500/60' : 'opacity-40'}`}>☸</div>
          <div className={`absolute bottom-2 right-2 text-xs select-none ${mushafTheme === 'night' ? 'text-emerald-500/60' : 'opacity-40'}`}>☸</div>
          <div className={`absolute bottom-2 left-2 text-xs select-none ${mushafTheme === 'night' ? 'text-emerald-500/60' : 'opacity-40'}`}>☸</div>

          {/* Printed Mushaf Running Top Strip */}
          {isPrintedMode && (
            <div className="mb-4 pb-2 border-b border-amber-700/25 dark:border-amber-400/20 flex items-center justify-between text-[11px] sm:text-xs font-bold text-amber-800 dark:text-amber-300/90 px-2">
              <span className="font-quran text-sm sm:text-base leading-none">
                سُورَةُ {getCleanSurahName(primarySurah.name)}
              </span>
              <span className="opacity-75">۞ مصحف المدينة النبوية ۞</span>
              <span>
                <bdi>الجزء {toArabicNumerals(juzNumber)} • الحزب {toArabicNumerals(pageHizbNumber)}</bdi>
              </span>
            </div>
          )}

          {/* Content Grouped by Surah */}
          <div className={isPrintedMode ? 'space-y-4' : 'space-y-6'}>
            {surahSections.map(({ surah, ayahs }) => {
              const isFirstVerseOfSurahOnPage = ayahs[0].ayah.numberInSurah === 1;

              return (
                <div key={surah.number} id={`page-surah-section-${surah.number}`} className="relative">
                  {/* Surah Header Ornament Banner if verse 1 */}
                  {isFirstVerseOfSurahOnPage && (
                    <div className={isPrintedMode ? 'my-3 text-center' : 'my-4 sm:my-6 text-center'}>
                      <div className="inline-block border-2 border-amber-600/40 px-6 sm:px-8 py-1.5 sm:py-2 rounded-2xl bg-gradient-to-r from-amber-700 via-amber-600 to-amber-800 text-white font-bold text-base sm:text-lg shadow-md my-1">
                        سُورَةُ {getCleanSurahName(surah.name)}
                      </div>
                      {surah.number !== 1 && surah.number !== 9 && (
                        <DecoratedBismillah fontSize={fontSize} themeId={mushafTheme} />
                      )}
                    </div>
                  )}

                  {/* Verses Flow */}
                  <div 
                    className={`text-justify ${isPrintedMode ? 'leading-[2.05]' : 'leading-[2.4] tracking-wide'} ${themeConfig.textColor}`} 
                    style={{ 
                      fontSize: `${fontSize}px`, 
                      fontFamily: "'Amiri', 'Uthmani', serif",
                      direction: 'rtl'
                    }}
                  >
                    {ayahs.map(({ ayah, prevHizbQuarter, isVeryFirstOnFirstPage }, aIdx: number) => {
                      let text = ayah.text;
                      if (surah.number !== 1 && ayah.numberInSurah === 1) {
                        text = text.replace(BISMILLAH_PREFIX_REGEX, '');
                      }

                      const ayahKey = `${surah.number}_${ayah.numberInSurah}`;
                      const isPlayingThisAyah = playingAyahNumber === ayah.numberInSurah && currentSurah === surah.number && isAudioPlaying;
                      const isPausedSessionAyah = !isAudioPlaying && isAudioSessionActive && playingAyahNumber === ayah.numberInSurah && currentSurah === surah.number;
                      const isRangeOriginAyah = rangePickMode !== 'idle' && rangePickOrigin?.surah === surah.number && rangePickOrigin?.ayah === ayah.numberInSurah;
                      const isBookmarked = bookmarks.some(b => b.surah === surah.number && b.ayah === ayah.numberInSurah);

                      const highlightColor = highlightsMap[ayahKey];
                      const highlightOption = highlightColor
                        ? HIGHLIGHT_COLOR_OPTIONS.find((opt) => opt.id === highlightColor)
                        : undefined;
                      const noteEntry = notesMap[ayahKey];

                      const showHizbMarker =
                        !isVeryFirstOnFirstPage &&
                        typeof ayah.hizbQuarter === 'number' &&
                        prevHizbQuarter !== null &&
                        ayah.hizbQuarter !== prevHizbQuarter;
                      const hasSajda = Boolean(ayah.sajda);

                      return (
                        <span
                          key={`${surah.number}_${ayah.numberInSurah || ayah.number || aIdx}`}
                          id={`page-ayah-${surah.number}-${ayah.numberInSurah}`}
                          onClick={(e) => {
                            if (isMemorizeMode) return;
                            e.stopPropagation();
                            if (rangePickMode !== 'idle') {
                              completeRangePickTap(surah.number, ayah.numberInSurah);
                              setActiveAyahMenu(null);
                              return;
                            }
                            const menuId = `${surah.number}-${ayah.numberInSurah}`;
                            setActiveAyahMenu(activeAyahMenu === menuId ? null : menuId);
                          }}
                          className={`inline relative rounded px-0.5 transition-colors duration-200 ${!isMemorizeMode ? 'cursor-pointer hover:bg-amber-500/10' : ''} ${
                            isRangeOriginAyah
                              ? 'bg-emerald-500/20 dark:bg-emerald-500/30 ring-2 ring-dashed ring-emerald-500 font-bold'
                              : isPlayingThisAyah
                              ? 'bg-[var(--color-primary)]/25 dark:bg-[var(--color-primary)]/40 ring-2 ring-[var(--color-primary)] font-bold text-[var(--color-primary-dark)] dark:text-emerald-300'
                              : isPausedSessionAyah
                              ? 'bg-amber-500/15 dark:bg-amber-500/25 ring-1 ring-amber-500/60 font-semibold'
                              : activeAyahMenu === `${surah.number}-${ayah.numberInSurah}`
                              ? 'bg-amber-400/25 dark:bg-amber-400/40 ring-2 ring-amber-500 font-bold'
                              : themeConfig.textColor
                          } ${highlightOption ? highlightOption.textClass : ''}`}
                        >
                          {showHizbMarker && (
                            <span
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 mx-1 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-800 dark:text-amber-300 text-[10px] font-sans font-bold align-middle select-none"
                              title={formatHizbQuarterLabel(ayah.hizbQuarter)}
                            >
                              <bdi>۞ {formatHizbQuarterLabel(ayah.hizbQuarter)}</bdi>
                            </span>
                          )}

                          {isMemorizeMode ? (
                            <span>
                              {text.split(' ').map((word: string, wIdx: number) => {
                                if (!word) return null;
                                const wordKey = `${surah.number}_${ayah.numberInSurah}_${wIdx}`;
                                const isRevealed = revealedWords.has(wordKey);

                                if (isRevealed) {
                                  return (
                                    <span 
                                      key={wordKey} 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        const next = new Set(revealedWords);
                                        next.delete(wordKey);
                                        setRevealedWords(next);
                                      }}
                                      className="inline-block mx-0.5 px-1 py-0.5 rounded bg-emerald-500/20 text-emerald-900 dark:text-emerald-200 font-bold cursor-pointer hover:bg-emerald-500/30 transition-all border border-emerald-500/30"
                                      title="انقر لإخفاء الكلمة"
                                    >
                                      {word}{' '}
                                    </span>
                                  );
                                }

                                return (
                                  <span
                                    key={wordKey}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const next = new Set(revealedWords);
                                      next.add(wordKey);
                                      setRevealedWords(next);
                                    }}
                                    className="inline-block mx-0.5 px-2 py-0.5 rounded-md bg-amber-300/80 dark:bg-amber-800/80 text-transparent select-none cursor-pointer hover:bg-amber-400 dark:hover:bg-amber-700 border border-amber-500/40 shadow-xs active:scale-95 transition-all"
                                    title="انقر لإظهار الكلمة"
                                  >
                                    <span className="opacity-0 select-none">{word}</span>
                                  </span>
                                );
                              })}
                            </span>
                          ) : (
                            <span>{text}</span>
                          )}

                          {hasSajda && (
                            <span
                              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 mx-1 rounded-full bg-amber-600 text-white text-[10px] font-sans font-bold align-middle shadow-2xs select-none"
                              title="موضع سجدة تلاوة"
                            >
                              ۩ سجدة
                            </span>
                          )}

                          {noteEntry && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setActiveAyahMenu(`${surah.number}-${ayah.numberInSurah}`);
                              }}
                              className="inline-flex items-center justify-center w-5 h-5 mx-0.5 rounded-full bg-sky-500/20 border border-sky-500/40 text-sky-700 dark:text-sky-300 align-middle hover:bg-sky-500/30 transition-colors cursor-pointer"
                              title={`ملاحظتك: ${noteEntry.text}`}
                            >
                              <StickyNote size={10} />
                            </button>
                          )}
                          
                          {/* Verse Number Ornate Ornaments */}
                          <AyahMarker
                            ayahNumber={ayah.numberInSurah}
                            themeId={mushafTheme}
                            isPlaying={isPlayingThisAyah}
                            isBookmarked={isBookmarked}
                          />
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Page Number & Integrated Navigation Bar at bottom of page frame */}
          <div className="mt-8 pt-4 border-t border-amber-600/20 flex flex-wrap items-center justify-between gap-2 px-1 sm:px-3 select-none">
            <button
              onClick={handlePrevPage}
              disabled={currentPage <= 1}
              className="flex items-center gap-1 sm:gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] disabled:opacity-30 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
              title="الصفحة السابقة"
            >
              <ChevronRight size={18} />
              <span className="hidden sm:inline">الصفحة السابقة</span>
              <span className="sm:hidden">السابقة</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQuickJumpModal(true)}
                className="w-9 sm:w-10 h-9 sm:h-10 rounded-full border-2 border-amber-600/40 flex items-center justify-center font-bold text-xs sm:text-sm text-[var(--color-primary-dark)] dark:text-amber-300 shadow-inner bg-amber-500/5 hover:bg-amber-500/15 transition-colors cursor-pointer"
                title="الانتقال السريع إلى صفحة"
              >
                {toArabicNumerals(currentPage)}
              </button>

              <button
                type="button"
                onClick={() => {
                  const res = togglePageReadInWird(currentPage);
                  setWirdStatus(res.status);
                }}
                className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-all cursor-pointer ${
                  isPageReadInWird
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20'
                }`}
                title="تسجيل هذه الصفحة ضمن ورد اليوم والختمة"
              >
                {isPageReadInWird ? <Check size={13} /> : <Plus size={13} />}
                <span>{isPageReadInWird ? 'في ورد اليوم' : 'ورد اليوم'}</span>
              </button>
            </div>

            <button
              onClick={handleNextPage}
              disabled={currentPage >= 604}
              className="flex items-center gap-1 sm:gap-1.5 px-3 sm:px-4 py-2 rounded-xl bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] disabled:opacity-30 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
              title="الصفحة التالية"
            >
              <span className="hidden sm:inline">الصفحة التالية</span>
              <span className="sm:hidden">التالية</span>
              <ChevronLeft size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Quick Jump Modal */}
      <MushafQuickJumpModal
        isOpen={showQuickJumpModal}
        onClose={() => setShowQuickJumpModal(false)}
      />

      {/* Unified Interactive Ayah Card / Live Audio Control & Stats Card */}
      {(() => {
        let activeTarget: ActiveAyahTarget | null = null;
        if (activeAyahMenu !== null) {
          const [activeSurahStr, activeAyahStr] = activeAyahMenu.split('-');
          const activeSurahNum = parseInt(activeSurahStr, 10);
          const activeAyahNum = parseInt(activeAyahStr, 10);
          const activeAyahObj = pageData?.ayahs?.find((a: any) => a.surah.number === activeSurahNum && a.numberInSurah === activeAyahNum);
          const activeSurahName = activeAyahObj?.surah?.name
            ? getCleanSurahName(activeAyahObj.surah.name)
            : (primarySurah ? getCleanSurahName(primarySurah.name) : '');
          activeTarget = {
            surahNumber: activeSurahNum,
            ayahNumber: activeAyahNum,
            surahName: activeSurahName,
            text: activeAyahObj?.text
          };
        }

        const activePlayingObj = playingAyahNumber
          ? pageData?.ayahs?.find((a: any) => a.surah.number === currentSurah && a.numberInSurah === playingAyahNumber)
          : null;

        return (
          <AyahInteractiveAudioCard
            containerId="floating-ayah-page-bar"
            activeAyahTarget={activeTarget}
            onCloseAyahTarget={() => setActiveAyahMenu(null)}
            activePlayingAyahText={activePlayingObj?.text}
            isAyahBookmarked={(sNum, aNum) => bookmarks.some(b => b.surah === sNum && b.ayah === aNum)}
            onToggleBookmark={toggleBookmark}
            getAyahHighlightColor={(sNum, aNum) => highlightsMap[`${sNum}_${aNum}`] || null}
            onSetHighlightColor={handleSetHighlightColor}
            getAyahNote={(sNum, aNum) => notesMap[`${sNum}_${aNum}`] || null}
            onSaveAyahNote={handleSaveAyahNote}
            onOpenTafsir={(sNum, aNum) => {
              setSurahAndAyah(sNum, aNum);
              setCurrentView('tafsir');
            }}
            onJumpToPlayingAyah={async (sNum, aNum) => {
              const el = document.getElementById(`page-ayah-${sNum}-${aNum}`);
              if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                return;
              }
              try {
                const surah = await QuranDataService.getSurah(sNum);
                const found = surah?.ayahs?.find((a: any) => a.numberInSurah === aNum);
                if (found?.page && found.page !== currentPage) {
                  isAutoScrollingRef.current = true;
                  setCurrentPage(found.page);
                }
              } catch {}
            }}
          />
        );
      })()}
    </div>
  );
};
