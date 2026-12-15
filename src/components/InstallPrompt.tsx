import React, { useState, useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  X, Download, CheckCircle2,
  WifiOff, BellRing, ShieldCheck, ExternalLink, Info
} from 'lucide-react';
import { triggerApkDownload, isAndroidBrowser, openInstalledAndroidApp } from '../utils/apkConfig';
import { motion, AnimatePresence } from 'framer-motion';

export const InstallPrompt: React.FC = () => {
  const [showPrompt, setShowPrompt] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [appNotInstalledNotice, setAppNotInstalledNotice] = useState(false);
  const isAndroidWeb = isAndroidBrowser();

  useEffect(() => {
    // Explicitly hide APK install prompt inside the native Android/iOS app itself
    if (Capacitor.isNativePlatform()) {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const cameFromFallback = params.get('app_not_installed') === '1';
    if (cameFromFallback) {
      params.delete('app_not_installed');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      setAppNotInstalledNotice(true);
      setShowPrompt(true);
      return;
    }

    // Older releases marked an APK download as installed before Android completed installation.
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      ('standalone' in window.navigator && (window.navigator as any).standalone);
    const isFromInstalledApp = document.referrer.includes('android-app://');

    // Clear those legacy false-positive markers so affected visitors can see the prompt again.
    if (localStorage.getItem('anis_apk_installed_version')) {
      localStorage.removeItem('anis_apk_installed_version');
      if (!isStandalone && !isFromInstalledApp) {
        localStorage.removeItem('anis_pwa_installed');
      }
    }

    // Hide the prompt only when running standalone/installed PWA or explicitly dismissed on web.
    const isInstalled =
      isStandalone ||
      isFromInstalledApp ||
      Boolean(localStorage.getItem('anis_pwa_installed')) ||
      Boolean(localStorage.getItem('anis_install_dismissed'));

    if (isInstalled) {
      return;
    }

    // Show after 2.5 seconds on initial web visit
    const timer = setTimeout(() => setShowPrompt(true), 2500);

    return () => clearTimeout(timer);
  }, []);

  const handleOpenApp = () => {
    setAppNotInstalledNotice(false);
    openInstalledAndroidApp(() => {
      setAppNotInstalledNotice(true);
    });
  };

  const handleDownloadApk = () => {
    setAppNotInstalledNotice(false);
    setIsDownloading(true);
    triggerApkDownload();

    setTimeout(() => {
      setIsDownloading(false);
      setShowGuide(true);
    }, 1200);
  };

  const handleDismiss = () => {
    localStorage.setItem('anis_install_dismissed', 'true');
    setShowPrompt(false);
  };

  if (Capacitor.isNativePlatform() || !showPrompt) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0, y: 30, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 30, scale: 0.95 }}
        transition={{ type: 'spring', damping: 24, stiffness: 320 }}
        className="fixed left-3 right-3 sm:left-auto sm:right-6 sm:w-[460px] bg-gradient-to-b from-[#022c22] via-[#04362b] to-[#021f19] text-white backdrop-blur-2xl rounded-3xl shadow-[0_20px_50px_rgba(0,0,0,0.6),0_0_30px_rgba(212,175,55,0.2)] border-2 border-amber-400/50 p-4 sm:p-5 z-[100] flex flex-col gap-3"
        style={{ bottom: 'calc(1rem + var(--safe-area-bottom, 0px))' }}
        dir="rtl"
      >
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-12 h-12 bg-gradient-to-br from-amber-400 via-amber-500 to-amber-700 text-slate-950 rounded-2xl flex items-center justify-center shadow-lg border border-amber-300/60 shrink-0">
              <img src="/app-icon.svg" alt="شعار أنيس القلوب" className="h-full w-full rounded-2xl object-cover" />
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="font-black text-sm sm:text-base text-white">
                  تطبيق أنيس القلوب (APK)
                </h4>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black shadow-xs">
                  النسخة الرسمية
                </span>
              </div>
              <p className="text-xs text-emerald-200/90 leading-relaxed mt-0.5">
                إذا كان التطبيق مثبّتًا افتحه مباشرة، أو نزّل ملف APK الرسمي وثبّته على جهازك.
              </p>
            </div>
          </div>

          <button
            onClick={handleDismiss}
            className="p-1.5 text-emerald-300/70 hover:text-white hover:bg-white/10 rounded-xl transition-colors cursor-pointer shrink-0"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        {/* Feature Highlights Grid */}
        <div className="grid grid-cols-3 gap-1.5 py-1">
          <div className="flex flex-col items-center text-center p-2 rounded-xl bg-white/[0.04] border border-white/10">
            <WifiOff size={15} className="text-amber-400 mb-1" />
            <span className="text-[10px] font-bold text-white">يعمل أوفلاين</span>
          </div>
          <div className="flex flex-col items-center text-center p-2 rounded-xl bg-white/[0.04] border border-white/10">
            <BellRing size={15} className="text-amber-400 mb-1" />
            <span className="text-[10px] font-bold text-white">تنبيهات دقيقة</span>
          </div>
          <div className="flex flex-col items-center text-center p-2 rounded-xl bg-white/[0.04] border border-white/10">
            <ShieldCheck size={15} className="text-amber-400 mb-1" />
            <span className="text-[10px] font-bold text-white">تحديث تلقائي</span>
          </div>
        </div>

        {appNotInstalledNotice && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-emerald-500/15 border border-emerald-400/40 rounded-2xl p-2.5 text-[11px] text-emerald-100 flex items-start gap-2 leading-relaxed"
          >
            <Info size={15} className="text-amber-300 shrink-0 mt-0.5" />
            <span>لم يفتح التطبيق لأن النسخة غير مثبّتة على جهازك بعد. اضغط «تنزيل التطبيق» ثم أكّد التثبيت من شاشة Android.</span>
          </motion.div>
        )}

        {/* Post-Download Helper Guide if downloaded */}
        {showGuide && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            className="bg-amber-400/10 p-3 rounded-2xl border border-amber-400/30 text-xs text-amber-200 space-y-1.5"
          >
            <div className="flex items-center gap-1.5 font-black text-amber-300">
              <CheckCircle2 size={15} />
              <span>تم بدء تنزيل ملف APK. لإكمال التثبيت:</span>
            </div>
            <ol className="text-[11px] text-emerald-100/90 list-decimal list-inside space-y-0.5 pr-1">
              <li>افتح قائمة الإشعارات أو التنزيلات في هاتفك بعد اكتمال التحميل.</li>
              <li>اضغط على ملف APK واختر «تثبيت» لتأكيد التثبيت في Android.</li>
              <li>إذا طلب Android الإذن، فعّل السماح للمتصفح بتثبيت التطبيقات من هذا المصدر.</li>
            </ol>
          </motion.div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-1 flex-wrap sm:flex-nowrap">
          {isAndroidWeb && (
            <button
              type="button"
              onClick={handleOpenApp}
              data-testid="open-installed-app-button"
              className="flex-1 min-w-[125px] text-xs sm:text-sm font-black text-white py-3 px-3.5 rounded-2xl transition-all shadow-lg active:scale-98 flex items-center justify-center gap-1.5 text-center cursor-pointer bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-300/50"
            >
              <ExternalLink size={15} className="shrink-0" />
              <span>فتح التطبيق</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadApk}
            disabled={isDownloading}
            data-testid="download-apk-button"
            className="flex-1 min-w-[140px] text-xs sm:text-sm font-black text-slate-950 py-3 px-3.5 rounded-2xl transition-all shadow-xl active:scale-98 flex items-center justify-center gap-1.5 text-center cursor-pointer border border-amber-300/80 hover:brightness-105"
            style={{
              background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
            }}
          >
            {isDownloading ? (
              <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
            ) : (
              <Download size={16} className="stroke-[2.5] shrink-0" />
            )}
            <span>{isDownloading ? 'جاري التنزيل...' : showGuide ? 'إعادة تنزيل APK' : 'تنزيل التطبيق'}</span>
          </button>

          <button
            type="button"
            onClick={handleDismiss}
            className="px-3.5 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-emerald-200 text-xs font-bold transition-all cursor-pointer shrink-0"
          >
            {showGuide ? 'تم' : 'لاحقاً'}
          </button>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
