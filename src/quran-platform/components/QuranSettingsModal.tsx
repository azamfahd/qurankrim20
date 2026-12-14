import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  X, BookOpen, Palette, Type, Check, Settings, ChevronLeft, ChevronRight, Hash, 
  Volume2, Target, BarChart2, RefreshCw, Cloud, Database, Sparkles, 
  Loader2, ArrowDownToLine, Trash2, BookText, Library, ChevronDown, ChevronUp,
  CheckCircle2, AlertCircle
} from 'lucide-react';
import { useQuranContext } from '../store/QuranContext';
import { QuranSyncService } from '../services/quranSyncService';
import {
  QuranDataService,
  TextCacheProgress,
  MushafCacheStatus,
  TafsirsCacheStatus,
  TafsirCacheProgress
} from '../services/QuranDataService';
import { DownloadManager } from '../../services/DownloadManager';
import { QURAN_RECITERS, normalizeReciterId } from '../../utils/quranAudio';
import { MUSHAF_THEMES } from '../constants/mushafThemes';

export { MUSHAF_THEMES };

export const RECITERS = QURAN_RECITERS;

export type SettingsTab = 'display' | 'khatmah_stats' | 'sync';

export const QuranSettingsModal: React.FC = () => {
  const { 
    showSettingsModal, 
    setShowSettingsModal, 
    mushafTheme, 
    setMushafTheme,
    fontSize,
    setFontSize,
    readerLayout,
    setReaderLayout,
    currentPage,
    setCurrentPage,
    reciter,
    setReciter,
    setCurrentView
  } = useQuranContext();

  const [activeTab, setActiveTab] = useState<SettingsTab>('display');

  const [memorizationStats, setMemorizationStats] = useState<{ memorizedAyahs: number; stars: number; streak: number }>({ memorizedAyahs: 0, stars: 0, streak: 1 });
  const [khatmasList, setKhatmasList] = useState<any[]>([]);
  const [overallStats, setOverallStats] = useState<{ readAyahs: number; readMinutes: number; streakDays: number; khatmas: number }>({
    readAyahs: 0,
    readMinutes: 0,
    streakDays: 1,
    khatmas: 0
  });
  const [showAddKhatmaInput, setShowAddKhatmaInput] = useState<boolean>(false);
  const [newKhatmaTitle, setNewKhatmaTitle] = useState<string>('ختمة تلاوة جديدة');
  const [isLoggedIn, setIsLoggedIn] = useState<boolean>(false);
  const [userProfile, setUserProfile] = useState<{ email: string; name: string } | null>(null);
  const [syncLoading, setSyncLoading] = useState<boolean>(false);
  const [syncMessage, setSyncMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const [mushafCacheStatus, setMushafCacheStatus] = useState<MushafCacheStatus>({
    isCached: false,
    isExplicitlyCached: false,
    isBundledReady: false,
    count: 0,
    total: 720
  });
  const [mushafDownloadProgress, setMushafDownloadProgress] = useState<TextCacheProgress | null>(null);
  const [mushafMessage, setMushafMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const [tafsirsCacheStatus, setTafsirsCacheStatus] = useState<TafsirsCacheStatus>({
    isCached: false,
    completedSurahs: 0,
    totalSurahs: 1254,
    completedScholars: 0,
    totalScholars: 11,
    scholars: []
  });
  const [tafsirsDownloadProgress, setTafsirsDownloadProgress] = useState<TafsirCacheProgress | null>(null);
  const [tafsirsMessage, setTafsirsMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [showTafsirDetails, setShowTafsirDetails] = useState<boolean>(true);
  const [backupMessage, setBackupMessage] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const refreshOfflineStatuses = async () => {
    const [mStatus, tStatus] = await Promise.all([
      QuranDataService.checkMushafCacheStatus(),
      QuranDataService.checkTafsirsCacheStatus()
    ]);
    setMushafCacheStatus(mStatus);
    setTafsirsCacheStatus(tStatus);
  };

  useEffect(() => {
    if (showSettingsModal) {
      const preferredTab = localStorage.getItem('quran_settings_preferred_tab');
      if (preferredTab) {
        if (preferredTab === 'stats' || preferredTab === 'memorize') {
          setActiveTab('khatmah_stats');
        } else if (preferredTab === 'display' || preferredTab === 'khatmah_stats' || preferredTab === 'sync') {
          setActiveTab(preferredTab);
        }
        localStorage.removeItem('quran_settings_preferred_tab');
      }

      let qStats: any = { memorizedAyahs: 0, readAyahs: 0, readMinutes: 0, streakDays: 1, khatmas: 0 };
      let quizStats: any = { score: 0 };
      let streakStats: any = { currentStreak: 1 };
      try {
        const parsedQ = JSON.parse(localStorage.getItem('quran_stats') || '{}');
        if (parsedQ && typeof parsedQ === 'object') qStats = { ...qStats, ...parsedQ };
      } catch {}
      try {
        const parsedQuiz = JSON.parse(localStorage.getItem('quran_quiz_stats') || '{}');
        if (parsedQuiz && typeof parsedQuiz === 'object') quizStats = { ...quizStats, ...parsedQuiz };
      } catch {}
      try {
        const parsedStreak = JSON.parse(localStorage.getItem('quran_user_streak') || '{}');
        if (parsedStreak && typeof parsedStreak === 'object') streakStats = { ...streakStats, ...parsedStreak };
      } catch {}

      setMemorizationStats({
        memorizedAyahs: qStats.memorizedAyahs || 0,
        stars: quizStats.score || 0,
        streak: streakStats.currentStreak || 1
      });

      setOverallStats({
        readAyahs: qStats.readAyahs || 142,
        readMinutes: qStats.readMinutes || 35,
        streakDays: streakStats.currentStreak || qStats.streakDays || 1,
        khatmas: qStats.khatmas || 0
      });

      let savedKhatmas: any[] = [];
      try {
        const parsedKhatmas = JSON.parse(localStorage.getItem('quran_khatmas_list') || '[]');
        if (Array.isArray(parsedKhatmas)) savedKhatmas = parsedKhatmas;
      } catch {}
      if (savedKhatmas.length === 0) {
        const initialKhatma = [{
          id: 'khatma_' + Date.now(),
          title: 'ختمة التلاوة الأولى للمصحف الشريف',
          type: 'tilawah',
          currentPage: currentPage || 1,
          totalPages: 604,
          startDate: new Date().toLocaleDateString('ar-EG'),
          isCompleted: false
        }];
        setKhatmasList(initialKhatma);
        localStorage.setItem('quran_khatmas_list', JSON.stringify(initialKhatma));
      } else {
        setKhatmasList(savedKhatmas);
      }

      const checkUser = async () => {
        const logged = await QuranSyncService.isUserLoggedIn();
        setIsLoggedIn(logged);
        if (logged) {
          const profile = await QuranSyncService.getUserProfile();
          setUserProfile(profile);
        }
      };
      checkUser();
      refreshOfflineStatuses();

      const activeMushafTask = DownloadManager.getTask('quran-mushaf-text');
      if (activeMushafTask && activeMushafTask.status === 'downloading') {
        setMushafDownloadProgress({
          completed: activeMushafTask.completedItems,
          total: activeMushafTask.totalItems || 720,
          percentage: activeMushafTask.progress,
          status: 'downloading'
        });
      }
      const activeTafsirTask = DownloadManager.getTask('quran-tafsirs-all');
      if (activeTafsirTask && activeTafsirTask.status === 'downloading') {
        setTafsirsDownloadProgress((prev) =>
          prev || {
            completed: activeTafsirTask.completedItems,
            total: activeTafsirTask.totalItems || 1254,
            percentage: activeTafsirTask.progress,
            completedScholars: 0,
            totalScholars: 11,
            currentScholarName: 'جاري تحميل التفاسير...',
            status: 'downloading',
            scholars: []
          }
        );
      }
    }
  }, [showSettingsModal]);

  useEffect(() => {
    if (!showSettingsModal) return;

    const onMushafProg = (e: Event) => {
      const detail = (e as CustomEvent<TextCacheProgress>).detail;
      if (detail) setMushafDownloadProgress(detail);
    };
    const onTafsirProg = (e: Event) => {
      const detail = (e as CustomEvent<TafsirCacheProgress>).detail;
      if (detail) setTafsirsDownloadProgress(detail);
    };
    const onCacheUpdated = () => {
      refreshOfflineStatuses();
    };
    const onManagerUpdate = () => {
      const mTask = DownloadManager.getTask('quran-mushaf-text');
      if (!mTask || (mTask.status !== 'downloading' && mTask.status !== 'pending')) {
        setMushafDownloadProgress((prev) => (prev?.status === 'downloading' ? null : prev));
      }
      const tTask = DownloadManager.getTask('quran-tafsirs-all');
      if (!tTask || (tTask.status !== 'downloading' && tTask.status !== 'pending')) {
        setTafsirsDownloadProgress((prev) => (prev?.status === 'downloading' ? null : prev));
        refreshOfflineStatuses();
      }
    };

    window.addEventListener('quran_mushaf_download_progress', onMushafProg);
    window.addEventListener('quran_tafsir_download_progress', onTafsirProg);
    window.addEventListener('quran_offline_cache_updated', onCacheUpdated);
    DownloadManager.on('update', onManagerUpdate);

    return () => {
      window.removeEventListener('quran_mushaf_download_progress', onMushafProg);
      window.removeEventListener('quran_tafsir_download_progress', onTafsirProg);
      window.removeEventListener('quran_offline_cache_updated', onCacheUpdated);
      DownloadManager.off('update', onManagerUpdate);
    };
  }, [showSettingsModal]);

  const handleAddNewKhatma = () => {
    if (!newKhatmaTitle.trim()) return;
    const newK = {
      id: 'khatma_' + Date.now(),
      title: newKhatmaTitle.trim(),
      type: 'tilawah',
      currentPage: currentPage || 1,
      totalPages: 604,
      startDate: new Date().toLocaleDateString('ar-EG'),
      isCompleted: false
    };
    const updated = [newK, ...khatmasList];
    setKhatmasList(updated);
    localStorage.setItem('quran_khatmas_list', JSON.stringify(updated));
    setNewKhatmaTitle('ختمة جديدة');
    setShowAddKhatmaInput(false);
  };

  const handleToggleKhatmaComplete = (id: string) => {
    const updated = khatmasList.map((item) => {
      if (item.id === id) {
        const isComp = !item.isCompleted;
        return {
          ...item,
          isCompleted: isComp,
          completedDate: isComp ? new Date().toLocaleDateString('ar-EG') : undefined
        };
      }
      return item;
    });
    setKhatmasList(updated);
    localStorage.setItem('quran_khatmas_list', JSON.stringify(updated));
    const completedCount = updated.filter(k => k.isCompleted).length;
    setOverallStats(prev => ({ ...prev, khatmas: completedCount }));
    let existingStats = {};
    try {
      existingStats = JSON.parse(localStorage.getItem('quran_stats') || '{}') || {};
    } catch {}
    try {
      localStorage.setItem('quran_stats', JSON.stringify({ ...existingStats, khatmas: completedCount }));
    } catch {}
  };

  const handleDeleteKhatma = (id: string) => {
    const updated = khatmasList.filter(k => k.id !== id);
    setKhatmasList(updated);
    localStorage.setItem('quran_khatmas_list', JSON.stringify(updated));
  };

  const handlePushSync = async () => {
    setSyncLoading(true);
    setSyncMessage({ text: 'جاري رفع البيانات إلى السحابة...', type: 'info' });
    const success = await QuranSyncService.pushToCloud();
    setSyncLoading(false);
    if (success) {
      setSyncMessage({ text: 'تمت المزامنة وحفظ بياناتك بنجاح!', type: 'success' });
    } else {
      setSyncMessage({ text: 'فشلت المزامنة. تحقق من الاتصال بالإنترنت.', type: 'error' });
    }
  };

  const handlePullSync = async () => {
    setSyncLoading(true);
    setSyncMessage({ text: 'جاري جلب البيانات من السحابة...', type: 'info' });
    const res = await QuranSyncService.pullFromCloud();
    setSyncLoading(false);
    if (res.success) {
      setSyncMessage({ text: 'تمت المزامنة ودمج بياناتك بنجاح!', type: 'success' });
    } else {
      setSyncMessage({ text: 'فشلت المزامنة. تحقق من الاتصال بالإنترنت.', type: 'error' });
    }
  };

  const handleDownloadMushaf = async () => {
    if (mushafCacheStatus.isExplicitlyCached) {
      setMushafMessage({
        text: 'المصحف الشريف (114 سورة و604 صفحة) محمل ومخزن بالكامل لديك وجاهز للعمل بدون إنترنت. يمكنك مسحه لإعادة التحميل.',
        type: 'info'
      });
      setTimeout(() => setMushafMessage(null), 7000);
      return;
    }

    setMushafMessage(null);

    DownloadManager.addTask({
      id: 'quran-mushaf-text',
      title: 'تحميل المصحف الشريف كاملاً (114 سورة • 604 صفحة)',
      type: 'quran-text',
      payload: {},
      totalItems: 720,
      execute: async (task, signal) => {
        await QuranDataService.downloadMushafTextOffline((prog) => {
          DownloadManager.updateProgress(task.id, prog.completed, prog.total, prog.percentage);
          window.dispatchEvent(new CustomEvent('quran_mushaf_download_progress', { detail: prog }));
          setMushafDownloadProgress(prog);

          if (prog.status === 'completed') {
            setMushafMessage({
              text: 'تم تحميل وحفظ المصحف الشريف كاملاً (114 سورة و604 صفحة) بنجاح للعمل أوفلاين!',
              type: 'success'
            });
            refreshOfflineStatuses();
            window.dispatchEvent(new Event('quran_offline_cache_updated'));
            setTimeout(() => {
              setMushafDownloadProgress(null);
              setMushafMessage(null);
            }, 5000);
          } else if (prog.status === 'error') {
            setMushafMessage({
              text: prog.error || 'حدث خطأ أثناء تحميل المصحف الشريف.',
              type: 'error'
            });
            refreshOfflineStatuses();
            setTimeout(() => {
              setMushafDownloadProgress(null);
            }, 4000);
          }
        }, signal);
      }
    });
  };

  const handleDeleteMushafCache = async () => {
    if (window.confirm('هل أنت متأكد من مسح نسخة المصحف الشريف المحفوظة في الكاش المؤقت؟ (لن يتأثر قسم التفاسير المحملة)')) {
      await QuranDataService.deleteMushafTextCache();
      await refreshOfflineStatuses();
      window.dispatchEvent(new Event('quran_offline_cache_updated'));
      setMushafMessage({ text: 'تم مسح نسخة المصحف الشريف المؤقتة بنجاح دون المساس بالتفاسير.', type: 'info' });
      setTimeout(() => setMushafMessage(null), 5000);
    }
  };

  const handleDownloadAllTafsirs = async () => {
    if (tafsirsCacheStatus.isCached) {
      setTafsirsMessage({
        text: 'جميع التفاسير والتراجم الـ 11 (لكل السور الـ 114 والآيات الـ 6,236) محملة ومكتملة بالكامل وجاهزة للعمل بدون إنترنت.',
        type: 'info'
      });
      setTimeout(() => setTafsirsMessage(null), 7000);
      return;
    }

    setTafsirsMessage(null);
    setShowTafsirDetails(true);

    DownloadManager.addTask({
      id: 'quran-tafsirs-all',
      title: 'تحميل جميع التفاسير للقرآن كاملاً (11 مفسر • 114 سورة)',
      type: 'quran-tafsir',
      payload: {},
      totalItems: tafsirsCacheStatus.totalSurahs || 1254,
      execute: async (task, signal) => {
        await QuranDataService.downloadAllTafsirsOffline((prog) => {
          DownloadManager.updateProgress(task.id, prog.completed, prog.total, prog.percentage);
          window.dispatchEvent(new CustomEvent('quran_tafsir_download_progress', { detail: prog }));
          setTafsirsDownloadProgress(prog);

          if (prog.status === 'completed') {
            setTafsirsMessage({
              text: 'تم بحمد الله تحميل جميع التفاسير والتراجم الـ 11 للقرآن الكريم كاملاً (114 سورة و6,236 آية) بنجاح!',
              type: 'success'
            });
            refreshOfflineStatuses();
            window.dispatchEvent(new Event('quran_offline_cache_updated'));
            setTimeout(() => {
              setTafsirsDownloadProgress(null);
            }, 4500);
          } else if (prog.status === 'error') {
            setTafsirsMessage({
              text: prog.error || 'تعذر إكمال بعض التفاسير. يمكنك الضغط على "استكمال التفاسير الناقصة" للمتابعة.',
              type: 'error'
            });
            refreshOfflineStatuses();
            window.dispatchEvent(new Event('quran_offline_cache_updated'));
            setTimeout(() => {
              setTafsirsDownloadProgress(null);
            }, 4500);
          }
        }, signal);
      }
    });
  };

  const handleDeleteTafsirsCache = async () => {
    if (window.confirm('هل أنت متأكد من حذف جميع التفاسير والتراجم المحفوظة أوفلاين لتوفير المساحة؟ (لن يتأثر نص المصحف الشريف)')) {
      await QuranDataService.deleteTafsirsCache();
      await refreshOfflineStatuses();
      window.dispatchEvent(new Event('quran_offline_cache_updated'));
      setTafsirsMessage({ text: 'تم مسح جميع التفاسير المحفوظة أوفلاين بنجاح. يمكنك إعادة تحميلها في أي وقت.', type: 'info' });
      setTimeout(() => setTafsirsMessage(null), 5000);
    }
  };

  const handleExportBackup = () => {
    try {
      const backupData = {
        version: '1.1.0',
        timestamp: new Date().toISOString(),
        localStorage: {
          quran_bookmarks: localStorage.getItem('quran_bookmarks'),
          quran_highlights: localStorage.getItem('quran_highlights'),
          quran_marked_verses: localStorage.getItem('quran_marked_verses'),
          quran_notes: localStorage.getItem('quran_notes'),
          quran_stats: localStorage.getItem('quran_stats'),
          quran_quiz_stats: localStorage.getItem('quran_quiz_stats'),
          quran_reciter: localStorage.getItem('quran_reciter'),
          quran_theme: localStorage.getItem('quran_theme'),
          quran_reader_layout: localStorage.getItem('quran_reader_layout'),
          quran_khatmas_list: localStorage.getItem('quran_khatmas_list'),
          quran_khatma_daily_plan: localStorage.getItem('quran_khatma_daily_plan'),
          quran_daily_history: localStorage.getItem('quran_daily_history'),
        }
      };
      const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `anis_al_qulub_backup_${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setBackupMessage({ text: 'تم تصدير النسخة الاحتياطية لجميع البيانات والإعدادات والمحفوظات بنجاح.', type: 'success' });
      setTimeout(() => setBackupMessage(null), 5000);
    } catch (e) {
      setBackupMessage({ text: 'فشل تصدير النسخة الاحتياطية.', type: 'error' });
    }
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const json = JSON.parse(event.target?.result as string);
        if (json && json.localStorage) {
          Object.entries(json.localStorage).forEach(([key, value]) => {
            if (value !== null && value !== undefined) {
              localStorage.setItem(key, value as string);
            }
          });
          setBackupMessage({ text: 'تمت استعادة كافة البيانات والإعدادات بنجاح! سيتم إعادة تحميل التطبيق...', type: 'success' });
          setTimeout(() => window.location.reload(), 1500);
        } else {
          setBackupMessage({ text: 'ملف النسخة الاحتياطية غير صالح.', type: 'error' });
        }
      } catch (err) {
        setBackupMessage({ text: 'حدث خطأ أثناء قراءة ملف النسخة الاحتياطية.', type: 'error' });
      }
    };
    reader.readAsText(file);
  };

  const jumpToView = (view: 'index' | 'reader' | 'tafsir' | 'info' | 'memorize' | 'stats') => {
    setCurrentView(view);
    setShowSettingsModal(false);
  };

  if (!showSettingsModal) return null;

  return (
    <AnimatePresence>
      <motion.div 
        key="quran-settings-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
        style={{
          paddingTop: 'max(0.75rem, var(--safe-area-top, 0px))',
          paddingBottom: 'max(0.75rem, var(--safe-area-bottom, 0px))'
        }}
      >
        <motion.div key="QuranSettingsModal-anim-1"
          initial={{ opacity: 0, scale: 0.96, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 12 }}
          transition={{ duration: 0.18 }}
          className="bg-white dark:bg-gray-900 rounded-2xl shadow-2xl border border-gray-100 dark:border-gray-800 w-full max-w-2xl overflow-hidden text-right flex flex-col max-h-[88vh]"
          dir="rtl"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3.5 border-b border-gray-100 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-800/80 shrink-0">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[var(--color-primary)]/10 text-[var(--color-primary)] flex items-center justify-center shadow-xs">
                <Settings size={20} />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 dark:text-white text-base">إعدادات المصحف الشريف والتخصيص</h3>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">تخصيص خطوط وثيمات العرض، وسجل الختمات ومزامنة البيانات أوفلاين</p>
              </div>
            </div>
            <button 
              onClick={() => setShowSettingsModal(false)}
              className="w-8 h-8 flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-200/50 dark:hover:bg-gray-800 transition-colors"
            >
              <X size={18} />
            </button>
          </div>

          {/* Settings Tabs Bar */}
          <div className="flex border-b border-gray-100 dark:border-gray-800 bg-gray-50/30 dark:bg-gray-900/40 p-1.5 gap-1 overflow-x-auto shrink-0 no-scrollbar">
            <button
              onClick={() => setActiveTab('display')}
              className={`py-2 px-3.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'display' ? 'bg-white dark:bg-gray-800 text-[var(--color-primary-dark)] dark:text-emerald-300 shadow-xs border border-gray-200/70 dark:border-gray-700' : 'text-gray-500 hover:bg-white/50 dark:hover:bg-gray-800/40'}`}
            >
              <BookOpen size={15} />
              <span>تخصيص المصحف والعرض</span>
            </button>
            <button
              onClick={() => setActiveTab('khatmah_stats')}
              className={`py-2 px-3.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'khatmah_stats' ? 'bg-white dark:bg-gray-800 text-amber-700 dark:text-amber-300 shadow-xs border border-amber-200/70 dark:border-gray-700' : 'text-gray-500 hover:bg-white/50 dark:hover:bg-gray-800/40'}`}
            >
              <BarChart2 size={15} className="text-amber-500" />
              <span>سجل الختمات والإحصائيات</span>
            </button>
            <button
              onClick={() => setActiveTab('sync')}
              className={`py-2 px-3.5 text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 whitespace-nowrap ${activeTab === 'sync' ? 'bg-white dark:bg-gray-800 text-[var(--color-primary-dark)] dark:text-emerald-300 shadow-xs border border-gray-200/70 dark:border-gray-700' : 'text-gray-500 hover:bg-white/50 dark:hover:bg-gray-800/40'}`}
            >
              <RefreshCw size={15} />
              <span>المزامنة والتحميل أوفلاين</span>
            </button>
          </div>

          {/* Tab Content Area */}
          <div className="p-4 space-y-4 overflow-y-auto flex-1 custom-scrollbar">

            {/* TAB 1: DISPLAY & MUSHAF */}
            {activeTab === 'display' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3.5">
                {/* Jump to Page */}
                <div className="bg-gray-50/80 dark:bg-gray-800/50 p-3 rounded-xl border border-gray-100 dark:border-gray-800 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Hash size={15} className="text-[var(--color-primary)]" />
                    <span className="text-xs font-bold text-gray-800 dark:text-gray-200">الانتقال المباشر لصفحة في المصحف:</span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                      className="w-8 h-8 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center justify-center text-gray-700 dark:text-gray-300 hover:bg-gray-100 text-xs cursor-pointer"
                      aria-label="الصفحة السابقة"
                    >
                      <ChevronRight size={14} />
                    </button>

                    <input
                      type="number"
                      min={1}
                      max={604}
                      value={currentPage}
                      onChange={(e) => {
                        const page = Math.max(1, Math.min(604, Number(e.target.value) || 1));
                        setCurrentPage(page);
                      }}
                      className="w-16 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg py-1 px-1.5 text-center text-xs font-bold text-[var(--color-primary-dark)] dark:text-emerald-300 outline-none tabular-nums"
                    />

                    <button
                      onClick={() => setCurrentPage(Math.min(604, currentPage + 1))}
                      className="w-8 h-8 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 flex items-center justify-center text-gray-700 dark:text-gray-300 hover:bg-gray-100 text-xs cursor-pointer"
                      aria-label="الصفحة التالية"
                    >
                      <ChevronLeft size={14} />
                    </button>
                  </div>
                </div>

                {/* Mushaf Themes */}
                <div>
                  <label className="block text-xs font-bold text-gray-800 dark:text-gray-200 mb-2 flex items-center gap-1.5">
                    <Palette size={15} className="text-[var(--color-primary)]" />
                    طبعة وثيم المصحف الشريف:
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {MUSHAF_THEMES.map((theme) => {
                      const isSelected = mushafTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          onClick={() => {
                            setMushafTheme(theme.id);
                            localStorage.setItem('quran_mushaf_theme', theme.id);
                          }}
                          className={`p-2 rounded-xl border text-right transition-all flex items-center gap-2.5 relative ${isSelected ? 'border-[var(--color-primary)] ring-1 ring-[var(--color-primary)]/40 bg-[var(--color-primary)]/5' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300'}`}
                        >
                          <div className={`w-10 h-11 rounded ${theme.previewBg} border ${theme.previewBorder} flex flex-col justify-between p-0.5 shrink-0 overflow-hidden`}>
                            <div className={`text-[6px] font-bold ${theme.previewHeader} rounded text-center truncate`}>
                              الفاتحة
                            </div>
                            <div className="text-[8px] text-center font-serif leading-tight opacity-90" style={{ color: theme.accent }}>
                              بِسْمِ ٱللَّهِ
                            </div>
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between">
                              <span className={`text-xs font-bold ${isSelected ? 'text-[var(--color-primary-dark)] dark:text-white' : 'text-gray-800 dark:text-gray-200'}`}>
                                {theme.name}
                              </span>
                              {isSelected && <Check size={14} className="text-[var(--color-primary)]" />}
                            </div>
                            <p className="text-[10px] text-gray-400 line-clamp-1">{theme.sub}</p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Reader Layout Mode: Flexible vs Printed Medina 15-Line */}
                <div className="bg-gray-50/80 dark:bg-gray-800/50 p-3 rounded-xl border border-gray-100 dark:border-gray-800 space-y-2">
                  <span className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                    <BookOpen size={15} className="text-[var(--color-primary)]" />
                    نمط عرض صفحات المصحف:
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setReaderLayout('flexible')}
                      className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                        readerLayout === 'flexible'
                          ? 'bg-[var(--color-primary)]/10 border-[var(--color-primary)] text-[var(--color-primary-dark)] dark:text-emerald-300 font-bold'
                          : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <div className="text-xs font-bold">العرض المرن (الافتراضي)</div>
                      <div className="text-[10px] text-gray-400 font-normal mt-0.5">يتكيف مع مقاس الشاشة والخط المكبر</div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setReaderLayout('printed')}
                      className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                        readerLayout === 'printed'
                          ? 'bg-[var(--color-primary)]/10 border-[var(--color-primary)] text-[var(--color-primary-dark)] dark:text-emerald-300 font-bold'
                          : 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-300'
                      }`}
                    >
                      <div className="text-xs font-bold">المصحف الموزون (طابع مصحف المدينة)</div>
                      <div className="text-[10px] text-gray-400 font-normal mt-0.5">إطار مزدوج وشريط السورة والجزء المتوازن</div>
                    </button>
                  </div>
                </div>

                {/* Font Size */}
                <div className="bg-gray-50/80 dark:bg-gray-800/50 p-3 rounded-xl border border-gray-100 dark:border-gray-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                      <Type size={15} className="text-[var(--color-primary)]" />
                      حجم خط الآيات:
                    </span>
                    
                    <div className="flex items-center gap-2 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-lg p-0.5">
                      <button
                        onClick={() => setFontSize(Math.max(16, fontSize - 2))}
                        className="w-7 h-7 rounded-md flex items-center justify-center text-xs font-bold hover:bg-gray-100 dark:hover:bg-gray-800"
                      >
                        A-
                      </button>
                      <span className="text-xs font-bold w-5 text-center text-[var(--color-primary-dark)] dark:text-emerald-400">
                        {fontSize}
                      </span>
                      <button
                        onClick={() => setFontSize(Math.min(48, fontSize + 2))}
                        className="w-7 h-7 rounded-md flex items-center justify-center text-xs font-bold hover:bg-gray-100 dark:hover:bg-gray-800"
                      >
                        A+
                      </button>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-gray-900 p-2.5 rounded-lg border border-gray-100 dark:border-gray-800 text-center overflow-hidden">
                    <span className="font-serif leading-relaxed" style={{ fontSize: `${Math.min(32, fontSize)}px`, fontFamily: "'Amiri', 'Uthmani', serif" }}>
                      ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ ﴿٢﴾
                    </span>
                  </div>
                </div>

                {/* Reciter Picker in Quran Settings */}
                <div className="bg-gray-50/80 dark:bg-gray-800/50 p-3 rounded-xl border border-gray-100 dark:border-gray-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1.5">
                      <Volume2 size={15} className="text-[var(--color-primary)]" />
                      القارئ المفضل لتلاوة المصحف:
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-md bg-[var(--color-primary)]/10 text-[var(--color-primary-dark)] dark:text-emerald-300 font-bold">
                      {RECITERS.find(r => normalizeReciterId(r.id) === normalizeReciterId(reciter))?.name || 'فارس عباد'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                    {RECITERS.map((r) => {
                      const isSelected = normalizeReciterId(reciter) === normalizeReciterId(r.id);
                      return (
                        <button
                          key={r.id}
                          onClick={() => {
                            setReciter(r.id);
                            localStorage.setItem('quran_reciter', r.id);
                          }}
                          className={`p-2 rounded-xl border text-right transition-all flex items-center justify-between ${
                            isSelected
                              ? 'bg-[var(--color-primary)]/10 border-[var(--color-primary)] text-[var(--color-primary-dark)] dark:text-emerald-300 font-bold'
                              : 'bg-white dark:bg-gray-900 border-gray-100 dark:border-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-100/60 dark:hover:bg-gray-800'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block text-xs truncate">{r.name}</span>
                            <span className="text-[10px] text-gray-400 font-normal truncate block">{r.desc}</span>
                          </div>
                          {isSelected && <Check size={14} className="text-[var(--color-primary)] shrink-0 mr-1.5" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </motion.div>
            )}

            {/* TAB 3: KHATMAH & OVERALL STATS */}
            {activeTab === 'khatmah_stats' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
                {/* 4 Metrics Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 p-2.5 rounded-2xl text-center">
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 block font-bold">التتابع اليومي</span>
                    <span className="text-base sm:text-lg font-bold text-amber-700 dark:text-amber-300 mt-0.5 block">
                      🔥 {overallStats.streakDays} أيام
                    </span>
                  </div>

                  <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50 p-2.5 rounded-2xl text-center">
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 block font-bold">الآيات المقروءة</span>
                    <span className="text-base sm:text-lg font-bold text-emerald-700 dark:text-emerald-300 mt-0.5 block">
                      📖 {overallStats.readAyahs} آية
                    </span>
                  </div>

                  <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/50 p-2.5 rounded-2xl text-center">
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 block font-bold">وقت التلاوة</span>
                    <span className="text-base sm:text-lg font-bold text-blue-700 dark:text-blue-300 mt-0.5 block">
                      ⏱️ {overallStats.readMinutes} دقيقة
                    </span>
                  </div>

                  <div className="bg-purple-50 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/50 p-2.5 rounded-2xl text-center">
                    <span className="text-[10px] text-gray-500 dark:text-gray-400 block font-bold">الختمات المكتملة</span>
                    <span className="text-base sm:text-lg font-bold text-purple-700 dark:text-purple-300 mt-0.5 block">
                      🏆 {overallStats.khatmas} ختمة
                    </span>
                  </div>
                </div>

                {/* Khatmas List Section */}
                <div className="bg-gray-50 dark:bg-gray-800/40 border border-gray-200/80 dark:border-gray-800 p-3.5 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Target size={18} className="text-amber-600 dark:text-amber-400" />
                      <div>
                        <h4 className="font-bold text-xs text-gray-900 dark:text-white">سجل الختمات الشاملة للمصحف</h4>
                        <p className="text-[10px] text-gray-400">تتبع تقدمك في قراءة وختم القرآن الكريم كاملاً</p>
                      </div>
                    </div>

                    <button
                      onClick={() => setShowAddKhatmaInput(!showAddKhatmaInput)}
                      className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl transition-all flex items-center gap-1 shadow-xs"
                    >
                      <Sparkles size={13} />
                      <span>+ ختمة جديدة</span>
                    </button>
                  </div>

                  {showAddKhatmaInput && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={newKhatmaTitle}
                        onChange={(e) => setNewKhatmaTitle(e.target.value)}
                        placeholder="اسم الختمة (مثلاً: ختمة رمضان)"
                        className="flex-1 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-xl px-3 py-1.5 text-xs text-gray-900 dark:text-white font-medium focus:outline-none focus:border-amber-500"
                      />
                      <button
                        onClick={handleAddNewKhatma}
                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl transition-all"
                      >
                        إضافة
                      </button>
                    </motion.div>
                  )}

                  <div className="space-y-2 max-h-52 overflow-y-auto custom-scrollbar pr-1">
                    {khatmasList.map((item, idx) => {
                      const curPg = item.currentPage || 1;
                      const pct = Math.round((curPg / 604) * 100);

                      return (
                        <div
                          key={item.id || `khatma-${item.title || ''}-${idx}`}
                          className={`p-3 rounded-xl border transition-all text-right ${
                            item.isCompleted 
                              ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40' 
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <div className="flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full ${item.isCompleted ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`}></span>
                              <span className="font-bold text-xs text-gray-900 dark:text-white">{item.title}</span>
                            </div>

                            <span className="text-[10px] text-gray-400 font-medium">
                              بدأت {item.startDate}
                            </span>
                          </div>

                          {/* Progress Bar */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11px] font-bold">
                              <span className="text-gray-600 dark:text-gray-300">
                                الصفحة {curPg} من 604
                              </span>
                              <span className={item.isCompleted ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                                {item.isCompleted ? 'مكتملة 100% 🏆' : `${pct}%`}
                              </span>
                            </div>

                            <div className="w-full bg-gray-200 dark:bg-gray-700 h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full transition-all duration-300 ${item.isCompleted ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                style={{ width: `${item.isCompleted ? 100 : pct}%` }}
                              />
                            </div>
                          </div>

                          {/* Actions */}
                          <div className="flex items-center justify-between mt-2.5 pt-2 border-t border-gray-100 dark:border-gray-700/60">
                            <button
                              onClick={() => {
                                setCurrentPage(curPg);
                                jumpToView('reader');
                                setShowSettingsModal(false);
                              }}
                              className="text-[11px] font-bold text-[var(--color-primary-dark)] dark:text-emerald-300 hover:underline flex items-center gap-1"
                            >
                              <BookOpen size={13} />
                              <span>الانتقال لصفحة الختمة ({curPg})</span>
                            </button>

                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleToggleKhatmaComplete(item.id)}
                                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition-all border ${
                                  item.isCompleted
                                    ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                                }`}
                              >
                                {item.isCompleted ? 'إعادة فتح الختمة' : 'تعليم كمكتملة 🏆'}
                              </button>

                              <button
                                onClick={() => handleDeleteKhatma(item.id)}
                                className="text-gray-400 hover:text-rose-500 p-1"
                                title="حذف الختمة"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Open Full Stats Button */}
                <button
                  onClick={() => {
                    jumpToView('stats');
                    setShowSettingsModal(false);
                  }}
                  className="w-full p-3 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition-all"
                >
                  <BarChart2 size={16} />
                  <span>فتح لوحة الإحصائيات الشاملة والرسوم البيانية</span>
                </button>
              </motion.div>
            )}

            {/* TAB 4: OFFLINE CACHE & BACKUP */}
            {activeTab === 'sync' && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-3.5">
                {/* SECTION 1: INDEPENDENT MUSHAF TEXT DOWNLOAD */}
                <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/80 dark:border-emerald-900/50 p-3.5 rounded-2xl space-y-2.5 text-right">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <BookText size={18} />
                      </div>
                      <div>
                        <h4 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white">
                          تحميل المصحف الشريف كاملاً (أوفلاين)
                        </h4>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
                          نص المصحف الشريف بالرسم العثماني (114 سورة • 604 صفحة) منفصل تماماً عن التفاسير لسرعة التصفح والبحث دون إنترنت.
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                      mushafCacheStatus.isExplicitlyCached
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                        : mushafCacheStatus.isBundledReady
                        ? 'bg-teal-100 text-teal-800 dark:bg-teal-900/50 dark:text-teal-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                    }`}>
                      {mushafCacheStatus.isExplicitlyCached
                        ? 'محمل بالكامل ✓'
                        : mushafCacheStatus.isBundledReady
                        ? 'جاهز (مدمج)'
                        : `${mushafCacheStatus.count}/${mushafCacheStatus.total}`}
                    </span>
                  </div>

                  {mushafDownloadProgress?.status === 'downloading' ? (
                    <div className="space-y-1.5 pt-1">
                      <div className="flex justify-between text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        <span className="flex items-center gap-1.5">
                          <Loader2 size={12} className="animate-spin" />
                          <span>جاري حفظ السور والصفحات ({mushafDownloadProgress.completed}/{mushafDownloadProgress.total})...</span>
                        </span>
                        <span className="tabular-nums">{mushafDownloadProgress.percentage}%</span>
                      </div>
                      <div className="w-full bg-emerald-100 dark:bg-gray-800 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-emerald-600 h-full transition-all duration-300 rounded-full"
                          style={{ width: `${mushafDownloadProgress.percentage}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleDownloadMushaf}
                        className={`flex-1 py-2 px-3 font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs ${
                          mushafCacheStatus.isExplicitlyCached
                            ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {mushafCacheStatus.isExplicitlyCached ? <CheckCircle2 size={14} /> : <ArrowDownToLine size={14} />}
                        <span>{mushafCacheStatus.isExplicitlyCached ? 'المصحف محمل بالكامل' : 'تحميل المصحف كاملاً'}</span>
                      </button>

                      {(mushafCacheStatus.isExplicitlyCached || mushafCacheStatus.count > 0) && (
                        <button
                          type="button"
                          onClick={handleDeleteMushafCache}
                          className="py-2 px-3 bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/30 dark:hover:bg-red-950/50 dark:text-red-400 font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer"
                          title="مسح نسخة المصحف المؤقتة فقط"
                        >
                          <Trash2 size={13} />
                          <span>مسح المصحف</span>
                        </button>
                      )}
                    </div>
                  )}

                  {mushafMessage && (
                    <div className={`text-[11px] font-bold p-2.5 rounded-xl border text-right leading-relaxed ${
                      mushafMessage.type === 'success' ? 'bg-green-50/80 border-green-200 text-green-800 dark:bg-green-950/30 dark:border-green-900/40 dark:text-green-300' :
                      mushafMessage.type === 'error' ? 'bg-red-50/80 border-red-200 text-red-800 dark:bg-red-950/30 dark:border-red-900/40 dark:text-red-300' :
                      'bg-emerald-50/80 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900/40 dark:text-emerald-300'
                    }`}>
                      {mushafMessage.text}
                    </div>
                  )}
                </div>

                {/* SECTION 2: INDEPENDENT ALL-SCHOLARS TAFSIR DOWNLOAD */}
                <div className="bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-900/50 p-3.5 rounded-2xl space-y-3 text-right">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <div className="w-9 h-9 rounded-xl bg-blue-600/15 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                        <Library size={18} />
                      </div>
                      <div>
                        <h4 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white">
                          تحميل جميع التفاسير للقرآن كاملاً (11 مفسر ومصدر)
                        </h4>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5 leading-relaxed">
                          يحمل جميع التفاسير والتراجم كاملة لكل السور (114 سورة) ولكل الآيات (6,236 آية) لجميع المفسرين الـ 11 بشكل تفصيلي وسريع للعمل أوفلاين 100%.
                        </p>
                      </div>
                    </div>
                    <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-lg tabular-nums ${
                      tafsirsCacheStatus.isCached
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300'
                        : tafsirsCacheStatus.completedSurahs > 0
                        ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                    }`}>
                      {tafsirsCacheStatus.isCached
                        ? 'مكتمل 11/11 ✓'
                        : `${tafsirsCacheStatus.completedScholars}/11 مفسر`}
                    </span>
                  </div>

                  {tafsirsDownloadProgress?.status === 'downloading' ? (
                    <div className="space-y-2 pt-1 bg-white/70 dark:bg-gray-900/60 p-2.5 rounded-xl border border-blue-100 dark:border-blue-900/40">
                      <div className="flex items-center justify-between text-[11px] font-bold text-blue-700 dark:text-blue-300 gap-2">
                        <span className="flex items-center gap-1.5 truncate">
                          <Loader2 size={13} className="animate-spin shrink-0" />
                          <span className="truncate">جاري تحميل: {tafsirsDownloadProgress.currentScholarName}</span>
                        </span>
                        <span className="tabular-nums shrink-0">{tafsirsDownloadProgress.percentage}%</span>
                      </div>
                      <div className="w-full bg-blue-100 dark:bg-gray-800 h-2 rounded-full overflow-hidden">
                        <div
                          className="bg-blue-600 h-full transition-all duration-300 rounded-full"
                          style={{ width: `${tafsirsDownloadProgress.percentage}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-gray-500 dark:text-gray-400 font-semibold tabular-nums">
                        <span>المفسرين المكتملين: {tafsirsDownloadProgress.completedScholars} / {tafsirsDownloadProgress.totalScholars}</span>
                        <span>السور: {tafsirsDownloadProgress.completed} / {tafsirsDownloadProgress.total} سورة</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={handleDownloadAllTafsirs}
                        className={`flex-1 py-2 px-3 font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs ${
                          tafsirsCacheStatus.isCached
                            ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                            : 'bg-blue-600 hover:bg-blue-700 text-white'
                        }`}
                      >
                        {tafsirsCacheStatus.isCached ? <CheckCircle2 size={14} /> : <ArrowDownToLine size={14} />}
                        <span>
                          {tafsirsCacheStatus.isCached
                            ? 'كل التفاسير محملة بالكامل (11/11)'
                            : tafsirsCacheStatus.completedSurahs > 0
                            ? 'استكمال تحميل التفاسير الناقصة'
                            : 'تحميل كل التفاسير كاملة'}
                        </span>
                      </button>

                      {tafsirsCacheStatus.completedSurahs > 0 && (
                        <button
                          type="button"
                          onClick={handleDeleteTafsirsCache}
                          className="py-2 px-3 bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/30 dark:hover:bg-red-950/50 dark:text-red-400 font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer"
                          title="مسح التفاسير المحفوظة فقط"
                        >
                          <Trash2 size={13} />
                          <span>مسح التفاسير</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Per-Scholar Detailed Progress Accordion */}
                  {(() => {
                    const scholarsList =
                      tafsirsDownloadProgress?.scholars && tafsirsDownloadProgress.scholars.length > 0
                        ? tafsirsDownloadProgress.scholars
                        : tafsirsCacheStatus.scholars;
                    if (!scholarsList || scholarsList.length === 0) return null;

                    const doneCount = scholarsList.filter((s) => s.completedSurahs >= 114).length;

                    return (
                      <div className="border-t border-blue-200/70 dark:border-blue-900/40 pt-2">
                        <button
                          type="button"
                          onClick={() => setShowTafsirDetails((prev) => !prev)}
                          className="w-full flex items-center justify-between text-[11px] font-bold text-blue-900 dark:text-blue-200 py-1 px-1.5 rounded-lg hover:bg-blue-100/60 dark:hover:bg-blue-900/30 transition-colors cursor-pointer"
                        >
                          <span>تفاصيل المفسرين الـ 11 ({doneCount}/11 مكتمل — 114 سورة لكل مفسر)</span>
                          {showTafsirDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>

                        {showTafsirDetails && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-2 max-h-56 overflow-y-auto custom-scrollbar pr-0.5">
                            {scholarsList.map((scholar) => {
                              const pct = Math.round((scholar.completedSurahs / (scholar.totalSurahs || 114)) * 100);
                              const isDone = scholar.completedSurahs >= 114;
                              const isDownloadingScholar = scholar.status === 'downloading';
                              const isError = scholar.status === 'error' && !isDone;

                              return (
                                <div
                                  key={scholar.id}
                                  className={`p-2 rounded-xl border text-right transition-all ${
                                    isDone
                                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-800/50'
                                      : isDownloadingScholar
                                      ? 'bg-white dark:bg-gray-900 border-blue-400 dark:border-blue-600 shadow-xs'
                                      : isError
                                      ? 'bg-red-50/70 dark:bg-red-950/20 border-red-200 dark:border-red-800/50'
                                      : 'bg-white/80 dark:bg-gray-900/60 border-blue-100 dark:border-gray-800'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1.5 mb-1">
                                    <div className="min-w-0 flex-1">
                                      <p className="text-[11px] font-bold text-gray-900 dark:text-white truncate">
                                        {scholar.name}
                                      </p>
                                      <p className="text-[9px] text-gray-400 truncate">{scholar.author}</p>
                                    </div>
                                    <span className={`shrink-0 flex items-center gap-1 text-[10px] font-bold tabular-nums ${
                                      isDone
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : isDownloadingScholar
                                        ? 'text-blue-600 dark:text-blue-400'
                                        : isError
                                        ? 'text-red-600 dark:text-red-400'
                                        : 'text-gray-500 dark:text-gray-400'
                                    }`}>
                                      {isDone && <CheckCircle2 size={11} />}
                                      {isDownloadingScholar && <Loader2 size={11} className="animate-spin" />}
                                      {isError && <AlertCircle size={11} />}
                                      <span>{scholar.completedSurahs}/114</span>
                                    </span>
                                  </div>
                                  <div className="w-full h-1 bg-gray-200 dark:bg-gray-800 rounded-full overflow-hidden">
                                    <div
                                      className={`h-full transition-all duration-300 ${
                                        isDone
                                          ? 'bg-emerald-500'
                                          : isError
                                          ? 'bg-red-500'
                                          : 'bg-blue-500'
                                      }`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {tafsirsMessage && (
                    <div className={`text-[11px] font-bold p-2.5 rounded-xl border text-right leading-relaxed ${
                      tafsirsMessage.type === 'success' ? 'bg-green-50/80 border-green-200 text-green-800 dark:bg-green-950/30 dark:border-green-900/40 dark:text-green-300' :
                      tafsirsMessage.type === 'error' ? 'bg-red-50/80 border-red-200 text-red-800 dark:bg-red-950/30 dark:border-red-900/40 dark:text-red-300' :
                      'bg-blue-50/80 border-blue-200 text-blue-800 dark:bg-blue-950/30 dark:border-blue-900/40 dark:text-blue-300'
                    }`}>
                      {tafsirsMessage.text}
                    </div>
                  )}
                </div>

                {/* Data Backup & Restore */}
                <div className="bg-amber-50/60 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/40 p-3 rounded-xl space-y-2.5 text-right">
                  <div className="flex items-center gap-2">
                    <Database size={18} className="text-amber-600 dark:text-amber-400" />
                    <div>
                      <h4 className="font-bold text-xs text-gray-900 dark:text-white">النسخ الاحتياطي واستعادة البيانات والمحفوظات</h4>
                      <p className="text-[10px] text-gray-400">احفظ نسخة احتياطية لجميع علاماتك، ختماتك، وإعداداتك واستعادتها في أي وقت بأمان تام</p>
                    </div>
                  </div>

                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={handleExportBackup}
                      className="flex-1 py-1.5 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles size={12} />
                      <span>تصدير نسخة احتياطية</span>
                    </button>
                    <label className="flex-1 py-1.5 px-3 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-200 dark:border-gray-700 font-bold text-xs rounded-lg transition-all flex items-center justify-center gap-1 cursor-pointer">
                      <RefreshCw size={12} />
                      <span>استعادة نسخة</span>
                      <input type="file" accept=".json" onChange={handleImportBackup} className="hidden" />
                    </label>
                  </div>

                  {backupMessage && (
                    <div className={`text-[11px] font-bold p-2.5 rounded-lg border text-right leading-relaxed ${
                      backupMessage.type === 'success' ? 'bg-green-50/70 border-green-100 text-green-800 dark:bg-green-950/20 dark:border-green-900/40 dark:text-green-300' :
                      backupMessage.type === 'error' ? 'bg-red-50/70 border-red-100 text-red-800 dark:bg-red-950/20 dark:border-red-900/40 dark:text-red-300' :
                      'bg-amber-50/70 border-amber-100 text-amber-800 dark:bg-amber-950/20 dark:border-amber-900/40 dark:text-amber-300'
                    }`}>
                      {backupMessage.text}
                    </div>
                  )}
                </div>
              </motion.div>
            )}

          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-gray-100 dark:border-gray-800 bg-gray-50/80 dark:bg-gray-800/80 flex items-center justify-between shrink-0">
            <span className="text-[10px] text-gray-400">أنيس القلوب - المصحف الذكي</span>
            <button
              onClick={() => setShowSettingsModal(false)}
              className="px-4 py-1.5 bg-[var(--color-primary)] hover:bg-[var(--color-primary-dark)] text-white font-bold text-xs rounded-lg transition-all shadow-xs"
            >
              تم
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
