import React, { useEffect, useState, useRef, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, BookOpen, Layers, Heart, Settings, Info, Target, BarChart2, Volume2, ChevronDown, Menu, Check } from 'lucide-react';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const QuranReader = lazyWithRetry(() => import('./components/QuranReader'));
const QuranIndex = lazyWithRetry(() => import('./components/QuranIndex'));
const QuranTafsir = lazyWithRetry(() => import('./components/QuranTafsir'));
const QuranInfo = lazyWithRetry(() => import('./components/QuranInfo'));
const QuranMemorize = lazyWithRetry(() => import('./components/QuranMemorize'));
const QuranStats = lazyWithRetry(() => import('./components/QuranStats'));
const QuranSettingsModal = lazyWithRetry(() => import('./components/QuranSettingsModal'), 'QuranSettingsModal');
const SurahSettingsModal = lazyWithRetry(() => import('./components/SurahSettingsModal'), 'SurahSettingsModal');
import { FloatingImmersiveBar } from './components/FloatingImmersiveBar';
import { useQuranContext } from './store/QuranContext';

const ViewSuspenseFallback = () => (
  <div className="flex-1 h-full w-full flex items-center justify-center bg-[#FAFAF8] animate-fade-in">
    <div className="w-6 h-6 border-2 border-[var(--color-primary)] border-t-transparent rounded-full animate-spin"></div>
  </div>
);

interface QuranPlatformModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialSurah?: number;
  initialAyah?: number;
  initialView?: 'index' | 'reader' | 'tafsir' | 'info' | 'memorize' | 'stats';
}

const VIEW_ITEMS: {
  id: 'index' | 'reader' | 'tafsir' | 'info' | 'memorize' | 'stats';
  label: string;
  desc: string;
  Icon: React.ElementType;
  accentClass: string;
}[] = [
  { id: 'index', label: 'فهرس السور والأجزاء', desc: 'تصفح السور الـ 114 والأجزاء', Icon: Layers, accentClass: 'text-emerald-600 bg-emerald-50' },
  { id: 'reader', label: 'قراءة المصحف', desc: 'صفحات المصحف الشريف بالتلاوة', Icon: BookOpen, accentClass: 'text-amber-600 bg-amber-50' },
  { id: 'tafsir', label: 'التفسير والتدبر', desc: 'تفسير الآيات والمعاني', Icon: Heart, accentClass: 'text-rose-600 bg-rose-50' },
  { id: 'info', label: 'معلومات السورة', desc: 'أسباب النزول وفضائل السورة', Icon: Info, accentClass: 'text-indigo-600 bg-indigo-50' },
  { id: 'memorize', label: 'الحفظ والمراجعة', desc: 'تسميع وتثبيت الحفظ', Icon: Target, accentClass: 'text-teal-600 bg-teal-50' },
  { id: 'stats', label: 'الإحصائيات والختمات', desc: 'سجل القراءة ومتابعة الختمة', Icon: BarChart2, accentClass: 'text-orange-600 bg-orange-50' },
];

const QuranPlatformContent: React.FC<Omit<QuranPlatformModalProps, 'isOpen'>> = ({ onClose, initialSurah, initialAyah, initialView }) => {
  const { currentView, setCurrentView, showSettingsModal, setShowSettingsModal, showSurahSettingsModal, setShowAudioModal, goBackInMushaf, isAudioPlaying, playingAyahNumber, isImmersive, syncExternalOpenTarget } = useQuranContext();
  const [isNavMenuOpen, setIsNavMenuOpen] = useState(false);
  const navMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    syncExternalOpenTarget(initialSurah, initialAyah, initialView);
  }, [initialSurah, initialAyah, initialView, syncExternalOpenTarget]);

  const handleBackStep = useRef<() => boolean>(() => false);
  handleBackStep.current = () => {
    if (isNavMenuOpen) {
      setIsNavMenuOpen(false);
      return true;
    }
    return goBackInMushaf();
  };

  useEffect(() => {
    (window as any).__anisQuranBackHandler = () => handleBackStep.current();
    return () => {
      if ((window as any).__anisQuranBackHandler) {
        (window as any).__anisQuranBackHandler = null;
      }
    };
  }, []);

  // Close dropdown on click outside
  useEffect(() => {
    if (!isNavMenuOpen) return;
    const handleOutsideClick = (e: MouseEvent | TouchEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(e.target as Node)) {
        setIsNavMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isNavMenuOpen]);

  // Handle escape key step-by-step before closing platform modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (handleBackStep.current()) return;
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const renderContent = () => {
    switch (currentView) {
      case 'index':
        return <QuranIndex />;
      case 'reader':
        return <QuranReader />;
      case 'tafsir':
        return <QuranTafsir />;
      case 'info':
        return <QuranInfo />;
      case 'memorize':
        return <QuranMemorize />;
      case 'stats':
        return <QuranStats />;
      default:
        return <QuranIndex />;
    }
  };

  return (
    <motion.div key="QuranPlatformModal-anim-1"
      initial={{ opacity: 0, y: 50 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 50 }}
      className="fixed inset-0 z-[100] flex flex-col bg-[#FAFAF8] overflow-hidden"
    >
      {/* Clean Compact Header Bar with Professional Logo and Dropdown Menu */}
      <AnimatePresence>
        {!(currentView === 'reader' && isImmersive) && (
          <motion.header
            key="quran-platform-header"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            className="border-b border-amber-500/25 bg-gradient-to-r from-emerald-950 via-emerald-900 to-emerald-950 text-amber-50 shadow-lg px-3 sm:px-5 shrink-0 z-45 relative overflow-visible"
            style={{
              paddingTop: 'max(0.45rem, var(--safe-area-top, 0px))',
              paddingBottom: '0.45rem',
            }}
          >
            <div className="flex items-center justify-between gap-2 w-full" dir="rtl">
              {/* Start: Close Button + Audio Playing Indicator */}
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  onClick={onClose}
                  className="min-h-[44px] px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1.5 cursor-pointer select-none bg-red-500/20 hover:bg-red-500/35 text-red-100 hover:text-white border border-red-500/40 shrink-0 active:scale-95 whitespace-nowrap shadow-xs"
                  title="إغلاق قسم المصحف الشريف والعودة للتطبيق"
                >
                  <X size={16} className="text-red-300 shrink-0" />
                  <span className="hidden sm:inline">إغلاق المصحف</span>
                  <span className="sm:hidden">إغلاق</span>
                </button>

                {isAudioPlaying && (
                  <button
                    onClick={() => setShowAudioModal(true)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-100 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap transition-colors shadow-xs"
                    title="التلاوة قيد التشغيل - فتح المشغل"
                  >
                    <Volume2 size={14} className="text-cyan-300 animate-pulse shrink-0" />
                    <span>{playingAyahNumber ? `آية ${playingAyahNumber}` : 'تلاوة متصلة'}</span>
                  </button>
                )}
              </div>

              {/* Center/Left: Professional Quran Emblem Logo Badge (Filling empty header space) */}
              <div className="hidden md:flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-200 shrink-0 shadow-3xs">
                <div className="w-6 h-6 rounded-lg bg-amber-500/20 flex items-center justify-center text-amber-300 shrink-0">
                  <BookOpen size={14} />
                </div>
                <span className="font-serif font-bold text-xs tracking-wide text-amber-100">المصحف الشريف</span>
              </div>

              {/* End: Unified Sections & Settings Dropdown Menu */}
              <div className="relative shrink-0" ref={navMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsNavMenuOpen((prev) => !prev)}
                  aria-expanded={isNavMenuOpen}
                  aria-haspopup="menu"
                  className={`min-h-[44px] px-3.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 cursor-pointer select-none border whitespace-nowrap shrink-0 active:scale-95 shadow-xs ${
                    isNavMenuOpen
                      ? 'bg-amber-500/30 text-amber-100 border-amber-400/70 ring-1 ring-amber-400/40'
                      : 'bg-white/10 hover:bg-white/18 text-amber-50 border-amber-500/35'
                  }`}
                >
                  <Menu size={16} className="text-amber-300 shrink-0" />
                  <span>الأقسام والإعدادات</span>
                  <ChevronDown
                    size={16}
                    className={`text-amber-300 transition-transform duration-200 shrink-0 ${isNavMenuOpen ? 'rotate-180' : ''}`}
                  />
                </button>

                <AnimatePresence>
                  {isNavMenuOpen && (
                    <motion.div
                      key="quran-nav-dropdown"
                      role="menu"
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.97 }}
                      transition={{ duration: 0.16, ease: 'easeOut' }}
                      className="absolute left-0 mt-2.5 w-72 sm:w-80 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-100 rounded-2xl shadow-2xl border border-emerald-900/15 dark:border-gray-700 overflow-hidden z-[9999] text-right"
                      dir="rtl"
                    >
                      <div className="px-3.5 py-2.5 bg-emerald-950/5 dark:bg-gray-800/60 border-b border-gray-100 dark:border-gray-800 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300">أقسام المصحف الشريف</span>
                        <span className="text-[10px] text-gray-400">اختر القسم المطلوب</span>
                      </div>

                      <div className="p-1.5 space-y-0.5 max-h-[65vh] overflow-y-auto custom-scrollbar">
                        {VIEW_ITEMS.map(({ id, label, desc, Icon, accentClass }) => {
                          const isActive = currentView === id;
                          return (
                            <button
                              key={id}
                              role="menuitem"
                              onClick={() => {
                                setCurrentView(id);
                                setIsNavMenuOpen(false);
                              }}
                              className={`w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 transition-colors cursor-pointer text-right ${
                                isActive
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-200 font-bold'
                                  : 'hover:bg-gray-50 dark:hover:bg-gray-800/70 text-gray-700 dark:text-gray-200'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${accentClass}`}>
                                  <Icon size={16} />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-[13px] font-bold truncate">{label}</div>
                                  <div className="text-[10px] text-gray-400 truncate">{desc}</div>
                                </div>
                              </div>
                              {isActive && <Check size={15} className="text-emerald-600 shrink-0" />}
                            </button>
                          );
                        })}

                        <div className="my-1.5 border-t border-gray-100 dark:border-gray-800" />

                        <button
                          role="menuitem"
                          onClick={() => {
                            setIsNavMenuOpen(false);
                            setShowAudioModal(true);
                          }}
                          className="w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 hover:bg-cyan-50/70 dark:hover:bg-cyan-950/30 text-gray-800 dark:text-gray-100 transition-colors cursor-pointer text-right"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-cyan-50 text-cyan-600 flex items-center justify-center shrink-0">
                              <Volume2 size={16} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs sm:text-[13px] font-bold truncate">إعدادات الصوت والتلاوة</div>
                              <div className="text-[10px] text-gray-400 truncate">القراء، التكرار، والمؤقت</div>
                            </div>
                          </div>
                          {isAudioPlaying && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 shrink-0">
                              {playingAyahNumber ? `آية ${playingAyahNumber}` : 'يعمل'}
                            </span>
                          )}
                        </button>

                        <button
                          role="menuitem"
                          onClick={() => {
                            setIsNavMenuOpen(false);
                            setShowSettingsModal(true);
                          }}
                          className="w-full min-h-[46px] px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 hover:bg-purple-50/70 dark:hover:bg-purple-950/30 text-gray-800 dark:text-gray-100 transition-colors cursor-pointer text-right"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                              <Settings size={16} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs sm:text-[13px] font-bold truncate">إعدادات المصحف</div>
                              <div className="text-[10px] text-gray-400 truncate">الخطوط، الطبعات، والنسخ الاحتياطي</div>
                            </div>
                          </div>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <main 
        className="flex-1 overflow-y-auto relative bg-[#FAFAF8] custom-scrollbar flex flex-col"
        style={{
          paddingBottom: 'max(0.5rem, var(--safe-area-bottom, 0px))',
          paddingLeft: 'max(0px, var(--safe-area-left, 0px))',
          paddingRight: 'max(0px, var(--safe-area-right, 0px))'
        }}
      >
        <div
          key={currentView}
          className="flex-1 w-full h-full flex flex-col min-h-full animate-fade-in"
        >
          <Suspense fallback={<ViewSuspenseFallback />}>
            {renderContent()}
          </Suspense>
        </div>
      </main>

      {/* Persistent Audio Engine & On-Demand Settings Modals */}
      <Suspense fallback={null}>
        {showSettingsModal && <QuranSettingsModal />}
        {showSurahSettingsModal && <SurahSettingsModal />}
      </Suspense>

      {/* Floating Immersive Fullscreen Control Bar */}
      <FloatingImmersiveBar />
    </motion.div>
  );
};

const QuranPlatformModal: React.FC<QuranPlatformModalProps> = ({ isOpen, onClose, initialSurah, initialAyah, initialView }) => {
  return (
    <AnimatePresence>
      {isOpen && (
        <QuranPlatformContent
          onClose={onClose}
          initialSurah={initialSurah}
          initialAyah={initialAyah}
          initialView={initialView}
        />
      )}
    </AnimatePresence>
  );
};

export default QuranPlatformModal;
