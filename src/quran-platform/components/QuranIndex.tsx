import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { QuranDataService } from '../services/QuranDataService';
import { useQuranContext } from '../store/QuranContext';
import { Book, Bookmark, ChevronLeft, Layers, Cloud, Check, ArrowUpRight, MoreHorizontal, CheckCircle, StickyNote, Highlighter, Calendar } from 'lucide-react';
import { SurahInfoModal } from './SurahInfoModal';
import { JuzSurahsModal } from './JuzSurahsModal';
import { getCleanSurahName, toArabicNumerals } from './AyahMarker';
import { QuranSearchWidget } from '../search/components/QuranSearchWidget';
import { SURAHS_STATIC_LIST, JUZS_META_STATIC, SURAH_START_PAGES, JUZ_START_PAGES } from '../data/surahsData';
import { AudioCacheService } from '../services/audioCacheService';
import {
  HighlightColor,
  HIGHLIGHT_COLOR_OPTIONS,
  AyahNoteEntry,
  loadHighlightsMap,
  loadNotesMap,
  getWirdStatus,
  WirdComputedStatus
} from '../utils/khatmaWird';

type TypeFilter = 'all' | 'meccan' | 'medinan';
type SavedFilter = 'all' | 'bookmarks' | 'highlights' | 'notes';

const QuranIndex = () => {
  const { openReaderAt, openReaderAtPage, setShowSettingsModal, openSurahSettings } = useQuranContext();
  const [surahs, setSurahs] = useState<any[]>(SURAHS_STATIC_LIST);
  const [meta, setMeta] = useState<any>({ juzs: JUZS_META_STATIC });
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'surahs' | 'juzs' | 'bookmarks'>('surahs');
  const [savedFilter, setSavedFilter] = useState<SavedFilter>('all');
  const [bookmarks, setBookmarks] = useState<{surah: number, ayah: number}[]>([]);
  const [highlightsMap, setHighlightsMap] = useState<Record<string, HighlightColor>>(() => loadHighlightsMap());
  const [notesMap, setNotesMap] = useState<Record<string, AyahNoteEntry>>(() => loadNotesMap());
  const [wirdStatus, setWirdStatus] = useState<WirdComputedStatus>(() => getWirdStatus());
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [selectedSurahForInfo, setSelectedSurahForInfo] = useState<any | null>(null);
  const [selectedJuzForSurahs, setSelectedJuzForSurahs] = useState<number | null>(null);
  const [cacheStatus, setCacheStatus] = useState<{ isCached: boolean; mushafReady: boolean; tafsirsReady: boolean; completedScholars: number }>({
    isCached: false,
    mushafReady: true,
    tafsirsReady: false,
    completedScholars: 0
  });
  const [lastRead, setLastRead] = useState<{ surah: number; ayah: number; page: number } | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [downloadedSurahs, setDownloadedSurahs] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const checkDownloadedSurahs = async () => {
      try {
        const reciterId = localStorage.getItem('quran_reciter') || 'ar.faresabbad';
        const downloadedSet = await AudioCacheService.getDownloadedFullSurahNumbers(reciterId);
        const map: Record<number, boolean> = {};
        downloadedSet.forEach((num) => {
          map[num] = true;
        });
        setDownloadedSurahs(map);
      } catch (e) {
        console.warn('Error checking downloaded surahs:', e);
      }
    };
    checkDownloadedSurahs();

    const handleCacheOrReciterChanged = () => {
      checkDownloadedSurahs();
    };
    window.addEventListener('quran_reciter_changed', handleCacheOrReciterChanged);
    window.addEventListener('quran_full_surah_cache_changed', handleCacheOrReciterChanged);
    return () => {
      window.removeEventListener('quran_reciter_changed', handleCacheOrReciterChanged);
      window.removeEventListener('quran_full_surah_cache_changed', handleCacheOrReciterChanged);
    };
  }, []);

  useEffect(() => {
    const refreshCacheSummary = async () => {
      try {
        const [mushaf, tafsirs] = await Promise.all([
          QuranDataService.checkMushafCacheStatus(),
          QuranDataService.checkTafsirsCacheStatus()
        ]);
        setCacheStatus({
          isCached: mushaf.isCached && tafsirs.isCached,
          mushafReady: mushaf.isCached,
          tafsirsReady: tafsirs.isCached,
          completedScholars: tafsirs.completedScholars
        });
      } catch {}
    };

    // Silent background sync for dynamic updates/cache checking without blocking UI
    const fetchBackgroundData = async () => {
      try {
        const [surahsData, metaData] = await Promise.all([
          QuranDataService.getSurahsList(),
          QuranDataService.getMeta()
        ]);
        if (surahsData && surahsData.length > 0) setSurahs(surahsData);
        if (metaData) setMeta(metaData);

        await refreshCacheSummary();
      } catch (e) {
        console.warn('Background Quran index check:', e);
      }
    };
    fetchBackgroundData();

    // Load bookmarks, highlights, notes, and wird
    const syncSavedCollections = () => {
      try {
        const savedBookmarks = JSON.parse(localStorage.getItem('quran_bookmarks') || '[]');
        setBookmarks(Array.isArray(savedBookmarks) ? savedBookmarks : []);
      } catch {
        setBookmarks([]);
      }
      setHighlightsMap(loadHighlightsMap());
      setNotesMap(loadNotesMap());
      setWirdStatus(getWirdStatus());
    };
    syncSavedCollections();

    window.addEventListener('quran_highlights_updated', syncSavedCollections);
    window.addEventListener('quran_notes_updated', syncSavedCollections);
    window.addEventListener('quran_wird_updated', syncSavedCollections);
    window.addEventListener('quran_offline_cache_updated', refreshCacheSummary);

    // Load last read position for quick resume access
    try {
      const lastSurah = localStorage.getItem('quran_last_surah');
      const lastAyah = localStorage.getItem('quran_last_ayah');
      const lastPage = localStorage.getItem('quran_last_page');
      if (lastSurah && lastPage) {
        setLastRead({
          surah: parseInt(lastSurah, 10),
          ayah: parseInt(lastAyah || '1', 10),
          page: parseInt(lastPage, 10)
        });
      }
    } catch {
      setLastRead(null);
    }

    return () => {
      window.removeEventListener('quran_highlights_updated', syncSavedCollections);
      window.removeEventListener('quran_notes_updated', syncSavedCollections);
      window.removeEventListener('quran_wird_updated', syncSavedCollections);
      window.removeEventListener('quran_offline_cache_updated', refreshCacheSummary);
    };
  }, []);

  const handleOpenSyncSettings = () => {
    localStorage.setItem('quran_settings_preferred_tab', 'sync');
    setShowSettingsModal(true);
  };

  const handleResumeReading = () => {
    if (lastRead) {
      openReaderAt(lastRead.surah, lastRead.ayah, lastRead.page);
    }
  };

  const handleSurahClick = (surah: any) => {
    openReaderAt(surah.number, 1, SURAH_START_PAGES[surah.number - 1] || 1);
  };

  const handleJuzClick = (juz: any) => {
    setSelectedJuzForSurahs(juz);
  };

  const handleJuzSelectStart = (juz: number) => {
    const startPage = JUZ_START_PAGES[juz - 1] || 1;
    if (meta && meta.juzs) {
      const targetJuz = meta.juzs.references.find((j: any) => j.juz === juz);
      if (targetJuz) {
        openReaderAt(targetJuz.surah, targetJuz.ayah, startPage);
        setSelectedJuzForSurahs(null);
      }
    } else {
      const defaultStartSurahs = [
        1, 2, 2, 3, 4, 4, 5, 6, 7, 8,
        9, 11, 12, 15, 17, 18, 21, 23, 25, 27,
        29, 33, 36, 39, 41, 46, 51, 58, 67, 78
      ];
      openReaderAt(defaultStartSurahs[juz - 1] || 1, 1, startPage);
      setSelectedJuzForSurahs(null);
    }
  };

  const handleJuzSelectSurah = (surah: any) => {
    openReaderAt(surah.number, 1, SURAH_START_PAGES[surah.number - 1] || 1);
    setSelectedJuzForSurahs(null);
  };

  const handleBookmarkClick = async (surahNum: number, ayahNum: number) => {
    let targetPage = SURAH_START_PAGES[surahNum - 1] || 1;
    try {
      const surah = await QuranDataService.getSurah(surahNum);
      if (surah && surah.ayahs) {
        const ayahObj = surah.ayahs.find((a: any) => a.numberInSurah === ayahNum);
        if (ayahObj && ayahObj.page) {
          targetPage = ayahObj.page;
        }
      }
    } catch {}
    openReaderAt(surahNum, ayahNum, targetPage);
  };

  // Process category filtering (Meccan / Medinan)
  const processedSurahs = surahs
    .filter(s => {
      const matchesType = typeFilter === 'all' 
        ? true 
        : typeFilter === 'meccan' 
        ? s.revelationType === 'Meccan' 
        : s.revelationType === 'Medinan';
      return matchesType;
    })
    .sort((a, b) => a.number - b.number);

  const meccanCount = surahs.filter(s => s.revelationType === 'Meccan').length;
  const medinanCount = surahs.filter(s => s.revelationType === 'Medinan').length;

  const getSurahName = (num: number) => {
    const s = surahs.find(s => s.number === num);
    return s ? s.name : `سورة ${num}`;
  };

  const juzsList = Array.from({ length: 30 }, (_, i) => i + 1);

  return (
    <div className="p-2 sm:p-3 lg:p-4 xl:p-5 max-w-7xl xl:max-w-[1440px] mx-auto w-full h-full flex flex-col text-right font-sans" dir="rtl">
      {/* Grand Unified Islamic Portal Hero Card (Collapsible on Scroll) */}
      <AnimatePresence>
        {!isScrolled && (
          <motion.div key="QuranIndex-hero" 
            initial={{ height: 0, opacity: 0, y: -10 }}
            animate={{ height: 'auto', opacity: 1, y: 0 }}
            exit={{ height: 0, opacity: 0, y: -15, overflow: 'hidden' }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="relative z-40 mb-3.5 shrink-0 origin-top"
          >
            <div className="relative rounded-3xl bg-gradient-to-br from-emerald-950 via-teal-950 to-emerald-900 text-white p-3.5 sm:p-5 shadow-xl border border-amber-500/30">
              {/* Clipped decorative backdrop */}
              <div className="absolute inset-0 overflow-hidden rounded-3xl pointer-events-none">
                {/* Subtle Ornamental Geometric Islamic Pattern */}
                <div className="absolute inset-0 opacity-10 bg-[radial-gradient(#f59e0b_1px,transparent_1px)] [background-size:14px_14px]"></div>

                {/* Ambient Warm Golden Glow */}
                <div className="absolute -top-12 -right-12 w-52 h-52 bg-amber-500/15 rounded-full blur-2xl"></div>
              </div>

              <div className="relative z-10 space-y-3.5 sm:space-y-4">
                {/* Header Row: Title & Emblem on Right | Offline Sync on Left */}
                <div className="flex items-center justify-between gap-3">
                  {/* Right: Emblem + Grand Title */}
                  <div className="flex items-center gap-3 min-w-0">
                    {/* Islamic Star Medallion */}
                    <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-br from-amber-400/25 to-amber-600/15 border border-amber-400/50 flex items-center justify-center shrink-0 shadow-xs">
                      <span className="text-amber-300 text-2xl sm:text-3xl font-bold select-none leading-none drop-shadow-sm">۞</span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h1 className="font-['Reem_Kufi',serif] font-black text-lg sm:text-2xl text-transparent bg-clip-text bg-gradient-to-r from-amber-100 via-yellow-200 to-amber-300 drop-shadow-md">
                          فهرس المصحف الشريف
                        </h1>
                        <span className="font-serif text-xs sm:text-sm text-amber-200/90 hidden sm:inline">
                          ﴿وَرَتِّلِ الْقُرْآنَ تَرْتِيلًا﴾
                        </span>
                      </div>
                      <p className="text-[11px] sm:text-xs text-emerald-200/80 font-medium mt-0.5 truncate">
                        تصفح السور والأجزاء، استماع للتلاوات بأعذب الأصوات، وبحث فوري ذكي
                      </p>
                    </div>
                  </div>

                  {/* Left: Offline Cache Download Button with Clear Name */}
                  <button
                    onClick={handleOpenSyncSettings}
                    className={`shrink-0 flex items-center gap-2 px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all shadow-sm border cursor-pointer active:scale-95 ${
                      cacheStatus.isCached 
                        ? 'bg-emerald-800/90 hover:bg-emerald-700/90 border-emerald-400/60 text-emerald-100 ring-1 ring-emerald-400/30' 
                        : 'bg-gradient-to-r from-amber-600/90 to-amber-700/90 hover:from-amber-500 hover:to-amber-600 border-amber-300/60 text-white shadow-md ring-1 ring-amber-400/40'
                    }`}
                    title="إعدادات تحميل المصحف الشريف والتفاسير للعمل بدون إنترنت"
                  >
                    {cacheStatus.isCached ? (
                      <Check size={16} className="text-emerald-300" />
                    ) : (
                      <Cloud size={16} className="text-amber-200 animate-pulse" />
                    )}
                    <span>
                      {cacheStatus.isCached
                        ? 'المصحف والتفاسير محملة ✓'
                        : cacheStatus.mushafReady
                        ? `المصحف جاهز • التفاسير (${cacheStatus.completedScholars}/11)`
                        : 'تحميل المصحف والتفاسير'}
                    </span>
                    <span className={`w-2 h-2 rounded-full ${cacheStatus.isCached ? 'bg-emerald-300' : 'bg-amber-300 animate-ping'}`}></span>
                  </button>
                </div>

                {/* Seamlessly Embedded Smart Search Engine */}
                <div className="pt-0.5">
                  <QuranSearchWidget />
                </div>

                {/* Quick Resume & Daily Wird Strip */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                  {lastRead && (
                    <div
                      onClick={handleResumeReading}
                      className="group relative overflow-hidden rounded-2xl bg-gradient-to-r from-amber-500/25 via-emerald-900/60 to-amber-500/25 border border-amber-400/40 p-2.5 sm:p-3 flex items-center justify-between gap-2.5 shadow-md cursor-pointer hover:bg-amber-500/30 active:scale-99 transition-all"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="p-2 bg-amber-400 text-emerald-950 rounded-xl shrink-0 font-black shadow-xs group-hover:scale-105 transition-transform">
                          <Book size={17} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-[11px] font-black text-amber-300 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping"></span>
                            <span>آخر قراءة لك</span>
                          </span>
                          <p className="text-xs sm:text-sm text-white font-bold mt-0.5 truncate">
                            <span className="font-quran text-amber-200 text-base">سورة {getSurahName(lastRead.surah)}</span>
                            <span className="mx-1.5 text-amber-400/60">•</span>
                            <span>آية {lastRead.ayah}</span>
                            <span className="mx-1.5 text-amber-400/60">•</span>
                            <span>ص {lastRead.page}</span>
                          </p>
                        </div>
                      </div>

                      <button className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-emerald-950 text-xs font-black transition-all shadow-xs cursor-pointer">
                        <span>متابعة</span>
                        <ChevronLeft size={14} className="rtl:rotate-180" />
                      </button>
                    </div>
                  )}

                  <div
                    onClick={() => openReaderAtPage(wirdStatus.nextUnreadWirdPage)}
                    className={`rounded-2xl bg-white/10 border border-emerald-400/35 p-2.5 sm:p-3 flex items-center justify-between gap-2.5 shadow-md cursor-pointer hover:bg-white/15 transition-all ${!lastRead ? 'lg:col-span-2' : ''}`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className={`p-2 rounded-xl shrink-0 ${wirdStatus.isTodayCompleted ? 'bg-emerald-400 text-emerald-950' : 'bg-emerald-700/80 text-emerald-100'}`}>
                        <Calendar size={17} />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-black text-emerald-200">
                            ورد اليوم ({toArabicNumerals(wirdStatus.readCountToday)} / {toArabicNumerals(wirdStatus.plan.pagesPerDay)} صفحة)
                          </span>
                          {wirdStatus.isTodayCompleted && (
                            <span className="px-1.5 py-0.5 rounded-md bg-emerald-400/25 text-emerald-200 text-[10px] font-bold">مكتمل ✓</span>
                          )}
                        </div>
                        <p className="text-xs text-white/90 font-bold mt-0.5 truncate">
                          ص {toArabicNumerals(wirdStatus.wirdStartPage)} ← ص {toArabicNumerals(wirdStatus.wirdEndPage)}
                        </p>
                      </div>
                    </div>

                    <button className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-emerald-950 text-xs font-black transition-all shadow-xs cursor-pointer">
                      <span>{wirdStatus.isTodayCompleted ? 'عرض الورد' : 'متابعة ورد اليوم'}</span>
                      <ChevronLeft size={14} className="rtl:rotate-180" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Sticky Professional Toolbar: View Tabs + Revelation Filters */}
      <div className="sticky top-0 z-30 bg-white/95 dark:bg-gray-900/95 backdrop-blur-md py-2 px-2 sm:px-3 rounded-2xl border border-amber-500/15 shadow-sm transition-all space-y-1.5 mb-3">
        {/* Main Index Tabs Row */}
        <div className="w-full bg-emerald-950/5 dark:bg-gray-800/85 p-1 rounded-xl border border-emerald-900/10 dark:border-gray-700/60 shadow-3xs">
          <div className="grid grid-cols-3 sm:flex items-center gap-1 w-full justify-between sm:justify-start">
            <button
              onClick={() => setActiveTab('surahs')}
              className={`flex-1 sm:flex-none py-1.5 px-3 text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer select-none ${
                activeTab === 'surahs'
                  ? 'bg-emerald-800 dark:bg-emerald-900 text-white shadow-xs rounded-lg'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-emerald-800/10 dark:hover:bg-gray-700/50 rounded-lg'
              }`}
            >
              <Book size={14} className={activeTab === 'surahs' ? 'text-amber-300' : 'text-gray-400'} />
              <span>السُّوَر</span>
            </button>

            <button
              onClick={() => setActiveTab('juzs')}
              className={`flex-1 sm:flex-none py-1.5 px-3 text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer select-none ${
                activeTab === 'juzs'
                  ? 'bg-emerald-800 dark:bg-emerald-900 text-white shadow-xs rounded-lg'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-emerald-800/10 dark:hover:bg-gray-700/50 rounded-lg'
              }`}
            >
              <Layers size={14} className={activeTab === 'juzs' ? 'text-amber-300' : 'text-gray-400'} />
              <span>الأجزاء</span>
            </button>

            <button
              onClick={() => setActiveTab('bookmarks')}
              className={`flex-1 sm:flex-none py-1.5 px-3 text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer select-none ${
                activeTab === 'bookmarks'
                  ? 'bg-emerald-800 dark:bg-emerald-900 text-white shadow-xs rounded-lg'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-emerald-800/10 dark:hover:bg-gray-700/50 rounded-lg'
              }`}
            >
              <Bookmark size={14} className={activeTab === 'bookmarks' ? 'text-amber-400 fill-amber-400' : 'text-gray-400'} />
              <span>المحفوظات والملاحظات</span>
              {(bookmarks.length + Object.keys(highlightsMap).length + Object.keys(notesMap).length) > 0 && (
                <span className="bg-amber-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                  {bookmarks.length + Object.keys(highlightsMap).length + Object.keys(notesMap).length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Sub-Filters Row (Collapses smoothly when scrolled down for maximum space) */}
        {activeTab === 'surahs' && (
          <AnimatePresence>
            {!isScrolled && (
              <motion.div key="QuranIndex-anim-2" 
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0, overflow: 'hidden' }}
                transition={{ duration: 0.15 }}
                className="flex items-center justify-center gap-2 text-xs font-bold py-1"
              >
                <button
                  onClick={() => setTypeFilter('all')}
                  className={`px-3 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                    typeFilter === 'all'
                      ? 'bg-amber-500 text-emerald-950 font-black border-amber-600 shadow-xs scale-105'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-amber-500/10'
                  }`}
                >
                  <span>الكل</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${typeFilter === 'all' ? 'bg-emerald-950/20 text-emerald-950' : 'bg-gray-100 dark:bg-gray-700 text-gray-500'}`}>١١٤</span>
                </button>
                <button
                  onClick={() => setTypeFilter('meccan')}
                  className={`px-3 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                    typeFilter === 'meccan'
                      ? 'bg-amber-500 text-emerald-950 font-black border-amber-600 shadow-xs scale-105'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-amber-500/10'
                  }`}
                >
                  <span>🕋 مكية</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${typeFilter === 'meccan' ? 'bg-emerald-950/20 text-emerald-950' : 'bg-gray-100 dark:bg-gray-700 text-gray-500'}`}>{meccanCount}</span>
                </button>
                <button
                  onClick={() => setTypeFilter('medinan')}
                  className={`px-3 py-1.5 rounded-xl border transition-all cursor-pointer flex items-center gap-1.5 text-xs sm:text-sm font-bold ${
                    typeFilter === 'medinan'
                      ? 'bg-amber-500 text-emerald-950 font-black border-amber-600 shadow-xs scale-105'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-amber-500/10'
                  }`}
                >
                  <span>🕌 مدنية</span>
                  <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${typeFilter === 'medinan' ? 'bg-emerald-950/20 text-emerald-950' : 'bg-gray-100 dark:bg-gray-700 text-gray-500'}`}>{medinanCount}</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        )}
      </div>

      {/* Main Content Area */}
      <div 
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          setIsScrolled((prev) => (prev ? top > 5 : top > 60));
        }}
        className="flex-1 overflow-y-auto pb-24 custom-scrollbar pr-1"
      >
        {loading ? (
          <div className="flex flex-col justify-center items-center h-64 gap-4">
            <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin"></div>
            <p className="text-xs font-bold text-gray-500">جاري تحميل فهرس المصحف الشريف...</p>
          </div>
        ) : activeTab === 'surahs' ? (
          <div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4">
              {processedSurahs.map((surah) => (
                <div
                  key={surah.number}
                  onClick={() => handleSurahClick(surah)}
                  className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-800/80 rounded-xl p-3.5 cursor-pointer hover:shadow-sm transition-all hover:border-amber-500/20 group flex items-center justify-between relative overflow-hidden shadow-3xs"
                >
                  <div className="flex items-center gap-3 pr-1 min-w-0">
                    {/* Rub el Hizb 8-pointed star in dark emerald/teal green */}
                    <div className="relative w-10 h-10 flex items-center justify-center shrink-0 select-none">
                      <div className="absolute w-8 h-8 bg-emerald-800 dark:bg-emerald-900 rounded-xs rotate-0 group-hover:rotate-45 transition-transform duration-300"></div>
                      <div className="absolute w-8 h-8 bg-emerald-800 dark:bg-emerald-900 rounded-xs rotate-45 group-hover:rotate-90 transition-transform duration-300"></div>
                      <span className="relative z-10 font-bold text-xs text-white dark:text-amber-50">
                        {surah.number}
                      </span>
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-quran font-bold text-lg sm:text-xl text-gray-900 dark:text-amber-50 transition-colors truncate leading-none">
                          سورة {getCleanSurahName(surah.name)}
                        </h3>
                        {downloadedSurahs[surah.number] && (
                          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold border border-emerald-500/30" title="محملة بالكامل ومتاحة بدون إنترنت">
                            <CheckCircle size={10} className="text-emerald-600 dark:text-emerald-400" />
                            محملة
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-2 text-xs text-gray-500 dark:text-gray-400 font-semibold">
                        <span className="text-emerald-700 dark:text-emerald-400 font-extrabold">
                          {surah.revelationType === 'Meccan' ? 'مكة المكرمة' : 'المدينة المنورة'}
                        </span>
                        <span className="opacity-50">•</span>
                        <span>{surah.numberOfAyahs} آية</span>
                        <span className="opacity-50">•</span>
                        <span>ص {SURAH_START_PAGES[surah.number - 1]}</span>
                      </div>
                    </div>
                  </div>

                  {/* Options Settings Trigger */}
                  <div className="flex items-center shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        openSurahSettings(surah.number);
                      }}
                      className="p-1.5 rounded-full hover:bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:text-amber-700 dark:hover:text-amber-200 transition-all cursor-pointer flex items-center justify-center"
                      title={`إعدادات وخيارات سورة ${surah.name}`}
                    >
                      <MoreHorizontal size={20} className="text-amber-600 dark:text-amber-400" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : activeTab === 'juzs' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {juzsList.map((juz) => {
              let juzInfo = '';
              if (meta && meta.juzs && meta.juzs.references) {
                const target = meta.juzs.references.find((j: any) => j.juz === juz);
                if (target) {
                   juzInfo = `بداية الجزء: ${getSurahName(target.surah)} (الآية ${target.ayah})`;
                }
              }
              
              return (
                <div
                  key={juz}
                  onClick={() => handleJuzClick(juz)}
                  className="bg-white dark:bg-gray-900 border border-emerald-900/10 dark:border-gray-800 rounded-2xl p-4 cursor-pointer hover:shadow-md transition-all hover:border-emerald-500/50 group flex items-center justify-between"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-100/60 dark:bg-emerald-950/40 border border-emerald-200/50 dark:border-emerald-900/50 flex items-center justify-center text-emerald-900 dark:text-emerald-300 font-extrabold group-hover:bg-emerald-700 group-hover:text-white transition-all shrink-0">
                      {juz}
                    </div>
                    <div>
                      <h3 className="font-extrabold text-base sm:text-lg text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors">
                        الجزء {juz}
                      </h3>
                      {juzInfo && <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-0.5">{juzInfo}</p>}
                      <p className="text-xs sm:text-sm text-emerald-700 dark:text-emerald-400 font-bold mt-1">
                        صفحة رقم {JUZ_START_PAGES[juz - 1]}
                      </p>
                    </div>
                  </div>

                  <div className="p-2 rounded-xl bg-gray-50 dark:bg-gray-800 text-gray-400 group-hover:text-emerald-600 transition-colors">
                    <ArrowUpRight size={18} />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          (() => {
            const highlightEntries = Object.entries(highlightsMap).map(([key, color]) => {
              const [sStr, aStr] = key.split('_');
              return { key, surah: parseInt(sStr, 10), ayah: parseInt(aStr, 10), color };
            }).filter((item) => Number.isFinite(item.surah) && Number.isFinite(item.ayah));

            const noteEntries = Object.entries(notesMap).map(([key, entry]) => {
              const [sStr, aStr] = key.split('_');
              return { key, surah: parseInt(sStr, 10), ayah: parseInt(aStr, 10), ...entry };
            }).filter((item) => Number.isFinite(item.surah) && Number.isFinite(item.ayah));

            const totalSaved = bookmarks.length + highlightEntries.length + noteEntries.length;

            if (totalSaved === 0) {
              return (
                <div className="text-center text-gray-500 py-20 bg-white dark:bg-gray-900 rounded-3xl border border-dashed border-gray-300 dark:border-gray-800 p-8">
                  <Bookmark className="w-14 h-14 mx-auto text-amber-400/60 mb-4" />
                  <h3 className="font-extrabold text-lg text-gray-800 dark:text-gray-200">لا توجد محفوظات أو ملاحظات بعد</h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 max-w-sm mx-auto">
                    أثناء القراءة، يمكنك حفظ الفواصل، تلوين الآيات بأربعة ألوان، أو كتابة ملاحظاتك التدبرية للرجوع إليها فوراً من هنا.
                  </p>
                </div>
              );
            }

            return (
              <div className="space-y-5">
                {/* Filter Chips */}
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: 'all' as SavedFilter, label: `الكل (${totalSaved})` },
                    { id: 'bookmarks' as SavedFilter, label: `الفواصل (${bookmarks.length})` },
                    { id: 'highlights' as SavedFilter, label: `التلوين (${highlightEntries.length})` },
                    { id: 'notes' as SavedFilter, label: `الملاحظات (${noteEntries.length})` }
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSavedFilter(f.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                        savedFilter === f.id
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-800 hover:border-emerald-400'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Bookmarks Section */}
                {(savedFilter === 'all' || savedFilter === 'bookmarks') && bookmarks.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-black text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
                      <Bookmark size={14} className="text-amber-500" />
                      <span>الفواصل المرجعية ({bookmarks.length})</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {bookmarks.map((b, i) => (
                        <div
                          key={`bm-${b.surah}-${b.ayah}-${i}`}
                          onClick={() => handleBookmarkClick(b.surah, b.ayah)}
                          className="bg-white dark:bg-gray-900 border border-emerald-900/10 dark:border-gray-800 rounded-2xl p-4 flex justify-between items-center cursor-pointer hover:shadow-md transition-all group"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
                              <Bookmark size={20} className="fill-current" />
                            </div>
                            <div>
                              <h4 className="font-quran font-bold text-lg text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors leading-none">
                                {getSurahName(b.surah)}
                              </h4>
                              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                الآية رقم <strong className="text-amber-600 dark:text-amber-400">{b.ayah}</strong>
                              </p>
                            </div>
                          </div>
                          <ChevronLeft className="text-gray-400 group-hover:text-emerald-600 transition-colors" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Colored Highlights Section */}
                {(savedFilter === 'all' || savedFilter === 'highlights') && highlightEntries.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-black text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
                      <Highlighter size={14} className="text-emerald-600" />
                      <span>الآيات الملونة ({highlightEntries.length})</span>
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                      {highlightEntries.map((h) => {
                        const opt = HIGHLIGHT_COLOR_OPTIONS.find((o) => o.id === h.color) || HIGHLIGHT_COLOR_OPTIONS[0];
                        return (
                          <div
                            key={`hl-${h.key}`}
                            onClick={() => handleBookmarkClick(h.surah, h.ayah)}
                            className="bg-white dark:bg-gray-900 border border-emerald-900/10 dark:border-gray-800 rounded-2xl p-4 flex justify-between items-center cursor-pointer hover:shadow-md transition-all group"
                          >
                            <div className="flex items-center gap-3">
                              <span className={`w-4 h-4 rounded-full ${opt.dotClass} ring-4 ring-black/5 shrink-0`} />
                              <div>
                                <div className="flex items-center gap-2">
                                  <h4 className="font-quran font-bold text-lg text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-300 transition-colors leading-none">
                                    {getSurahName(h.surah)}
                                  </h4>
                                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-bold ${opt.badgeClass}`}>
                                    {opt.label}
                                  </span>
                                </div>
                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                  الآية رقم <strong>{h.ayah}</strong>
                                </p>
                              </div>
                            </div>
                            <ChevronLeft className="text-gray-400 group-hover:text-emerald-600 transition-colors" />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Personal Notes Section */}
                {(savedFilter === 'all' || savedFilter === 'notes') && noteEntries.length > 0 && (
                  <div className="space-y-2.5">
                    <h4 className="text-xs font-black text-gray-600 dark:text-gray-300 flex items-center gap-1.5">
                      <StickyNote size={14} className="text-sky-600" />
                      <span>ملاحظات التدبر ({noteEntries.length})</span>
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {noteEntries.map((n) => (
                        <div
                          key={`nt-${n.key}`}
                          onClick={() => handleBookmarkClick(n.surah, n.ayah)}
                          className="bg-white dark:bg-gray-900 border border-sky-500/20 dark:border-gray-800 rounded-2xl p-4 cursor-pointer hover:shadow-md transition-all group space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="p-1.5 rounded-lg bg-sky-500/10 text-sky-600">
                                <StickyNote size={14} />
                              </span>
                              <h4 className="font-quran font-bold text-base text-gray-900 dark:text-white group-hover:text-sky-600 transition-colors">
                                {getSurahName(n.surah)} • الآية {n.ayah}
                              </h4>
                            </div>
                            <ChevronLeft size={16} className="text-gray-400 group-hover:text-sky-600" />
                          </div>
                          <p className="text-xs text-gray-700 dark:text-gray-300 leading-relaxed line-clamp-3 bg-sky-50/70 dark:bg-sky-950/20 p-2.5 rounded-xl border border-sky-100 dark:border-sky-900/40">
                            {n.text}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()
        )}
      </div>

      {/* Surah Info Modal */}
      <SurahInfoModal
        isOpen={!!selectedSurahForInfo}
        onClose={() => setSelectedSurahForInfo(null)}
        surah={selectedSurahForInfo}
        onOpenReader={(surahNum) => {
          openReaderAt(surahNum, 1, SURAH_START_PAGES[surahNum - 1] || 1);
        }}
      />

      {/* Juz Surahs Selection Modal */}
      <JuzSurahsModal
        isOpen={!!selectedJuzForSurahs}
        onClose={() => setSelectedJuzForSurahs(null)}
        juz={selectedJuzForSurahs}
        surahs={surahs}
        onSelectSurah={handleJuzSelectSurah}
        onSelectJuzStart={handleJuzSelectStart}
      />
    </div>
  );
};

export default QuranIndex;

