import React, { useState, useEffect, useCallback } from 'react';
import {
  Download, RefreshCw, Smartphone, Sparkles, X,
  CheckCircle2, Zap, Check, Rocket, ExternalLink, ShieldAlert, ShieldCheck, Minimize2
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { AppUpdateService, AppVersionInfo, ApkDownloadState } from '../services/appUpdateService';
import {
  getStagedOtaBundle,
  getLastOtaProgress,
  getLastOtaError,
  abortOtaDownloadUi,
  isOtaDownloadInFlight,
  subscribeToOtaProgress
} from '../services/nativeOtaService';
import { GITHUB_RELEASE_APK_URL } from '../utils/apkConfig';

interface InAppUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  updateInfo: AppVersionInfo | null;
  isHotUpdate: boolean;
  isNativeOta?: boolean;
  isApkUpdate: boolean;
  requiresFullApk?: boolean;
  currentVersion: string;
  currentBuildNumber?: number | null;
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0';
  return (bytes / (1024 * 1024)).toFixed(1);
}

export const InAppUpdateModal: React.FC<InAppUpdateModalProps> = ({
  isOpen,
  onClose,
  updateInfo,
  isHotUpdate,
  isNativeOta = false,
  isApkUpdate,
  requiresFullApk = false,
  currentVersion,
  currentBuildNumber,
  onShowToast
}) => {
  const [isUpdatingHot, setIsUpdatingHot] = useState(false);
  const [hotProgress, setHotProgress] = useState(0);
  const [hotStatusText, setHotStatusText] = useState('');
  const [isHotUpdateCompleted, setIsHotUpdateCompleted] = useState(false);
  const [hotFailedError, setHotFailedError] = useState<string | null>(null);

  const [apkState, setApkState] = useState<ApkDownloadState>(() =>
    AppUpdateService.getInAppApkDownloadState()
  );

  const supportsInAppApk = AppUpdateService.isInAppApkInstallerSupported();

  const syncStagedAndProgress = useCallback(() => {
    if (!updateInfo?.version) return;

    if (isNativeOta) {
      const staged = getStagedOtaBundle();
      if (staged && staged.version === updateInfo.version) {
        setIsUpdatingHot(true);
        setHotProgress(100);
        setHotStatusText('تم تنزيل التحديث الفوري بنجاح وجاهز للتفعيل!');
        setIsHotUpdateCompleted(true);
        setHotFailedError(null);
        return;
      }

      if (isOtaDownloadInFlight(updateInfo.version)) {
        const last = getLastOtaProgress(updateInfo.version);
        setIsUpdatingHot(true);
        setHotProgress(last?.progress ?? 15);
        setHotStatusText(last?.statusText ?? 'جاري تنزيل حزمة التحديث الفوري في الخلفية...');
        setIsHotUpdateCompleted(false);
        setHotFailedError(null);
        return;
      }

      const otaErr = getLastOtaError(updateInfo.version);
      if (otaErr) {
        setIsUpdatingHot(false);
        setHotProgress(0);
        setHotStatusText('');
        setIsHotUpdateCompleted(false);
        setHotFailedError(otaErr.error);
        return;
      }
    }

    setIsUpdatingHot(false);
    setHotProgress(0);
    setHotStatusText('');
    setIsHotUpdateCompleted(false);
    setHotFailedError(null);
  }, [isNativeOta, updateInfo?.version]);

  useEffect(() => {
    if (!isOpen || !updateInfo?.version) return;

    setApkState(AppUpdateService.getInAppApkDownloadState());
    syncStagedAndProgress();

    const unsubApk = AppUpdateService.subscribeToApkDownloadProgress((nextState) => {
      setApkState(nextState);
    });

    const unsubOta = subscribeToOtaProgress((progress, statusText) => {
      if (isNativeOta) {
        setIsUpdatingHot(true);
        setHotProgress(progress);
        setHotStatusText(statusText);
        setHotFailedError(null);
      }
    });

    const onOtaReady = () => syncStagedAndProgress();
    const onOtaFailed = (event: Event) => {
      if (!isNativeOta) return;
      const detail = (event as CustomEvent<{ version?: string; error?: string }>)?.detail;
      const cleanModalVer = String(updateInfo.version || '').replace(/^v/i, '').trim();
      const cleanEventVer = String(detail?.version || '').replace(/^v/i, '').trim();
      if (cleanEventVer && cleanModalVer && cleanEventVer !== cleanModalVer) return;
      setIsUpdatingHot(false);
      setHotProgress(0);
      setHotStatusText('');
      setIsHotUpdateCompleted(false);
      setHotFailedError(
        detail?.error || 'تعذر إكمال التحديث الفوري الآن. يمكنك إعادة المحاولة أو التحديث عبر التحميل الداخلي المباشر.'
      );
    };

    window.addEventListener('app-ota-ready', onOtaReady);
    window.addEventListener('app-ota-failed', onOtaFailed);

    return () => {
      unsubApk();
      unsubOta();
      window.removeEventListener('app-ota-ready', onOtaReady);
      window.removeEventListener('app-ota-failed', onOtaFailed);
    };
  }, [isOpen, isNativeOta, updateInfo?.version, syncStagedAndProgress]);

  if (!isOpen || !updateInfo) return null;

  const apkDownloadHref = updateInfo.downloadUrl || updateInfo.updateUrl || GITHUB_RELEASE_APK_URL;

  const handleApplyHotUpdate = async () => {
    setHotFailedError(null);

    if (isNativeOta) {
      // Close the modal immediately so the update runs quietly, fast, and unobtrusively in the background
      onClose();
      onShowToast?.('بدأ تنزيل التحديث في الخلفية بسرعة — يمكنك متابعة استخدام التطبيق بشكل طبيعي.', 'info');
      const success = await AppUpdateService.applyInAppHotUpdate(undefined, updateInfo);
      if (success && updateInfo.version) {
        window.dispatchEvent(new CustomEvent('app-ota-ready', { detail: { version: updateInfo.version } }));
      }
      return;
    }

    setIsUpdatingHot(true);
    setHotProgress(10);
    setHotStatusText('جاري بدء تحديث الميزات داخل التطبيق...');

    const success = await AppUpdateService.applyInAppHotUpdate((progress, statusText) => {
      setHotProgress(progress);
      setHotStatusText(statusText);
    }, updateInfo);

    if (success) {
      const newVer = updateInfo.version || currentVersion;
      localStorage.setItem('anis_hot_updated_version', newVer);
      window.dispatchEvent(new CustomEvent('app-update-completed', { detail: { version: newVer } }));
      setIsHotUpdateCompleted(true);
      onShowToast?.('تم تجهيز التحديث الفوري بنجاح!', 'success');
    } else {
      setIsUpdatingHot(false);
      setHotFailedError(
        'تعذر إكمال التحديث الفوري الآن. يمكنك إعادة المحاولة أو التحديث عبر التحميل الداخلي المباشر.'
      );
      onShowToast?.('تعذر إكمال التحديث الفوري الآن، يمكنك إعادة المحاولة أو استخدام التحديث الداخلي المباشر.', 'error');
    }
  };

  const handleStartInAppApkDownload = () => {
    if (supportsInAppApk) {
      const started = AppUpdateService.startInAppApkDownload(apkDownloadHref, true, updateInfo.apkSha256);
      if (started) {
        onShowToast?.('بدأ التحميل الداخلي في الخلفية — يمكنك متابعة استخدام التطبيق بشكل طبيعي.', 'info');
        return;
      }
    }
    AppUpdateService.downloadApk(apkDownloadHref, updateInfo.apkSha256);
    onShowToast?.('جاري تنزيل ملف التحديث APK. بعد اكتمال التنزيل أكّد التثبيت في Android.', 'info');
  };

  const handleSwitchToFullApkDownload = () => {
    abortOtaDownloadUi(updateInfo.version);
    setIsUpdatingHot(false);
    setHotProgress(0);
    setHotStatusText('');
    setIsHotUpdateCompleted(false);
    setHotFailedError(null);
    handleStartInAppApkDownload();
  };

  const handleInstallApkNow = () => {
    AppUpdateService.installDownloadedApk();
  };

  const handleOpenPermissionSettings = () => {
    AppUpdateService.openInstallPermissionSettings();
  };

  const handleCancelApkDownload = () => {
    AppUpdateService.cancelInAppApkDownload();
    onShowToast?.('تم إلغاء تحميل التحديث.', 'info');
  };

  const handleFinishAndReload = () => {
    AppUpdateService.reloadApp();
  };

  const isApkDownloading = apkState.status === 'downloading';
  const isApkReadyOrInstalling = apkState.status === 'ready' || apkState.status === 'installing';
  const isApkPermissionRequired = apkState.status === 'permission_required';
  const isApkError = apkState.status === 'error';
  const isAnyInAppApkFlowActive = isApkDownloading || isApkReadyOrInstalling || isApkPermissionRequired;

  const loadedMb = formatMb(apkState.loadedBytes);
  const totalMb = formatMb(apkState.totalBytes);
  const remainingBytes = Math.max(0, apkState.totalBytes - apkState.loadedBytes);
  const remainingMb = formatMb(remainingBytes);

  const showFullApkPrimary = !isHotUpdate || requiresFullApk;

  return (
    <AnimatePresence>
      <motion.div
        key="in-app-update-backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/75 backdrop-blur-sm overflow-y-auto"
        dir="rtl"
      >
        <motion.div
          key="in-app-update-card"
          initial={{ opacity: 0, scale: 0.92, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.92, y: 20 }}
          transition={{ type: 'spring', damping: 26, stiffness: 340 }}
          className="relative w-full max-w-lg overflow-hidden rounded-2xl sm:rounded-3xl bg-gradient-to-b from-[#022c22] to-[#043e31] text-white shadow-2xl border border-amber-400/40 p-4 sm:p-6"
          style={{
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 35px rgba(212, 175, 55, 0.25)'
          }}
        >
          {/* Ambient Gold Glow */}
          <div className="absolute top-0 right-0 w-48 h-48 bg-amber-400/10 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-48 h-48 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none" />

          {/* Close / Minimize button (always accessible so user can continue browsing during download) */}
          <button
            onClick={onClose}
            className="absolute top-4 left-4 p-2 text-emerald-200/70 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer z-10 min-w-[40px] min-h-[40px] flex items-center justify-center"
            aria-label={isApkDownloading || isUpdatingHot ? 'تصغير ومتابعة التصفح' : 'إغلاق'}
            title={isApkDownloading || isUpdatingHot ? 'تصغير ومتابعة التصفح بالخلفية' : 'إغلاق'}
          >
            {isApkDownloading ? <Minimize2 size={19} /> : <X size={20} />}
          </button>

          {/* Header */}
          <div className="flex items-start gap-4">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center font-black shrink-0 text-slate-950 shadow-lg"
              style={{
                background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)',
                boxShadow: '0 6px 16px rgba(0,0,0,0.3), inset 0 1px 2px rgba(255,255,255,0.8)'
              }}
            >
              {isHotUpdateCompleted || isApkReadyOrInstalling ? (
                <Check size={28} className="stroke-[3] text-slate-950" />
              ) : (
                <Sparkles size={28} className="text-slate-950" />
              )}
            </div>

            <div className="flex-1 min-w-0 pr-1 pl-8">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-black shadow-xs">
                  {updateInfo.version
                    ? `الجديد: v${updateInfo.version}${updateInfo.versionCode ? ` • البناء ${updateInfo.versionCode}` : ''}`
                    : 'تحديث جديد'}
                </span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-900/80 text-emerald-200 border border-emerald-500/30 font-bold">
                  {`الحالي: v${currentVersion}${currentBuildNumber ? ` • البناء ${currentBuildNumber}` : ''}`}
                </span>
              </div>

              <h3 className="text-lg sm:text-xl font-black text-white mt-1.5 leading-snug">
                {updateInfo.title || 'تحديث جديد متوفر للتطبيق'}
              </h3>
              <p className="text-xs text-emerald-200/90 mt-1 leading-relaxed">
                {updateInfo.releaseNotes || 'يتوفر إصدار أحدث يقدم مميزات وتحسينات جديدة للأداء والتنبيهات.'}
              </p>
            </div>
          </div>

          {/* Features List */}
          {updateInfo.features && updateInfo.features.length > 0 && !isApkDownloading && (
            <div className="mt-4 p-3.5 sm:p-4 rounded-2xl bg-emerald-950/60 border border-emerald-500/20 backdrop-blur-xs">
              <h4 className="text-xs font-black text-amber-300 flex items-center gap-1.5 mb-2.5">
                <Zap size={14} />
                <span>ملاحظات وتفاصيل التحديث:</span>
              </h4>
              <ul className="space-y-2">
                {updateInfo.features.map((feat, idx) => (
                  <li key={`update-feat-${idx}-${feat.substring(0, 15)}`} className="flex items-start gap-2 text-xs text-emerald-100/90 leading-relaxed">
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Live In-App OTA Progress (Native OTA or Web OTA) */}
          {isUpdatingHot && !isAnyInAppApkFlowActive && (
            <div className="mt-5 p-4 rounded-2xl bg-black/40 border border-amber-400/40 space-y-3">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-bold text-amber-200 flex items-center gap-2">
                  <RefreshCw size={14} className={isHotUpdateCompleted ? '' : 'animate-spin text-amber-400'} />
                  <span>{hotStatusText}</span>
                </span>
                <span className="font-black text-amber-400 font-mono text-sm shrink-0">
                  {hotProgress}%
                </span>
              </div>

              <div className="w-full h-3 rounded-full bg-emerald-950 overflow-hidden p-0.5 border border-emerald-600/40">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 shadow-sm"
                  initial={{ width: 0 }}
                  animate={{ width: `${hotProgress}%` }}
                  transition={{ duration: 0.25 }}
                />
              </div>

              {isHotUpdateCompleted ? (
                <p className="text-xs text-emerald-300 font-bold text-center pt-1">
                  ✨ تم تنزيل التحديث الفوري بنجاح! اضغط الزر أدناه لتفعيله خلال ثوانٍ دون تحميل APK كامل.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    onClick={onClose}
                    className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-emerald-900/75 hover:bg-emerald-800 border border-emerald-500/40 text-[11px] font-black text-emerald-100 transition-colors cursor-pointer"
                  >
                    متابعة التصفح بالخلفية
                  </button>
                  {isApkUpdate && (
                    <button
                      onClick={handleSwitchToFullApkDownload}
                      className="flex-1 min-w-[160px] py-2 px-3 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/50 text-[11px] font-black text-amber-200 transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Smartphone size={13} />
                      <span>التحويل للتحديث الكامل داخل التطبيق</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live In-App APK Downloader & Native Installer Panel */}
          {(isApkDownloading || isApkReadyOrInstalling || isApkPermissionRequired || isApkError) && (
            <div className="mt-5 p-4 rounded-2xl bg-black/45 border border-amber-400/45 space-y-3">
              {isApkDownloading && (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-black text-amber-200 flex items-center gap-2">
                      <Download size={15} className="animate-bounce text-amber-400 shrink-0" />
                      <span>جاري التحميل داخل التطبيق...</span>
                    </span>
                    <span className="font-black text-amber-400 font-mono text-sm shrink-0" dir="ltr">
                      {apkState.totalBytes > 0 ? `${apkState.percent}%` : '...'}
                    </span>
                  </div>

                  <div className="w-full h-3.5 rounded-full bg-emerald-950 overflow-hidden p-0.5 border border-emerald-500/40">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400 shadow-sm"
                      initial={{ width: 0 }}
                      animate={{
                        width: apkState.totalBytes > 0 ? `${Math.max(4, apkState.percent)}%` : '35%'
                      }}
                      transition={{ duration: 0.2 }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-bold text-emerald-100/90 flex-wrap gap-1.5">
                    <span>
                      {apkState.totalBytes > 0
                        ? `تم تحميل ${loadedMb} MB من ${totalMb} MB (${apkState.percent}%)`
                        : `تم تحميل ${loadedMb} MB حتى الآن...`}
                    </span>
                    {apkState.totalBytes > 0 && remainingBytes > 0 && (
                      <span className="text-amber-300 font-extrabold">
                        المتبقي {remainingMb} MB
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      onClick={onClose}
                      className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-900/75 hover:bg-emerald-800 border border-emerald-500/40 text-xs font-black text-emerald-100 transition-colors cursor-pointer"
                    >
                      متابعة استخدام التطبيق بالخلفية
                    </button>
                    <button
                      onClick={handleCancelApkDownload}
                      className="py-2.5 px-3 rounded-xl bg-rose-950/60 hover:bg-rose-900/70 border border-rose-500/35 text-xs font-bold text-rose-200 transition-colors cursor-pointer"
                    >
                      إلغاء
                    </button>
                  </div>
                </>
              )}

              {isApkReadyOrInstalling && (
                <div className="space-y-3 text-center">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-black">
                    <CheckCircle2 size={15} className="text-emerald-400" />
                    <span>
                      {`اكتمل التحميل (${loadedMb} MB) — جاهز للتثبيت المباشر!`}
                    </span>
                  </div>
                  <p className="text-xs text-emerald-100/90 leading-relaxed">
                    ستظهر لك نافذة النظام الفورية: <strong>«هل ترغب في تثبيت تحديث لهذا التطبيق؟»</strong>. اضغط <strong>تثبيت</strong> لإتمام الترقية خلال ثوانٍ.
                  </p>
                  <button
                    onClick={handleInstallApkNow}
                    className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-2xl text-slate-950 font-black text-sm shadow-xl cursor-pointer hover:brightness-110 transition-all"
                    style={{
                      background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                    }}
                  >
                    <Smartphone size={18} />
                    <span>تثبيت التحديث الآن</span>
                  </button>
                </div>
              )}

              {isApkPermissionRequired && (
                <div className="space-y-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-200 leading-relaxed">
                    <ShieldCheck size={18} className="text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {apkState.error ||
                        'لتثبيت التحديث مباشرة من داخل التطبيق، فعّل خيار «السماح من هذا المصدر» مرة واحدة، وعند العودة للتطبيق ستظهر نافذة التثبيت تلقائياً.'}
                    </span>
                  </div>
                  <button
                    onClick={handleOpenPermissionSettings}
                    className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-2xl text-slate-950 font-black text-sm shadow-xl cursor-pointer hover:brightness-110 transition-all"
                    style={{
                      background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                    }}
                  >
                    <ShieldCheck size={18} />
                    <span>تفعيل إذن التثبيت المباشر الآن</span>
                  </button>
                </div>
              )}

              {isApkError && (
                <div className="space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-rose-200 leading-relaxed">
                    <ShieldAlert size={16} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>{apkState.error || 'تعذر تحميل التحديث داخل التطبيق.'}</span>
                  </div>
                  <button
                    onClick={handleStartInAppApkDownload}
                    className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-slate-950 font-black text-xs cursor-pointer"
                    style={{
                      background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                    }}
                  >
                    <RefreshCw size={15} />
                    <span>إعادة محاولة التحميل داخل التطبيق</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-5 pt-3 border-t border-emerald-500/30 flex flex-col gap-2.5">
            {isHotUpdateCompleted && isHotUpdate && !isAnyInAppApkFlowActive ? (
              <>
                <button
                  onClick={handleFinishAndReload}
                  className="w-full flex items-center justify-center gap-2.5 py-3 px-5 rounded-2xl text-slate-950 font-black text-sm shadow-xl cursor-pointer hover:brightness-110 active:scale-98 transition-all"
                  style={{
                    background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                  }}
                >
                  <Rocket size={18} className="stroke-[2.5]" />
                  <span>تفعيل التحديث وإعادة التشغيل الآن</span>
                </button>
                <button
                  onClick={onClose}
                  className="w-full py-2 text-center text-xs text-emerald-300/70 hover:text-emerald-100 transition-colors cursor-pointer"
                >
                  تفعيله تلقائياً عند إعادة فتح التطبيق لاحقاً
                </button>
              </>
            ) : !isUpdatingHot && !isAnyInAppApkFlowActive ? (
              <>
                {hotFailedError && (
                  <div className="p-2.5 rounded-xl bg-rose-950/60 border border-rose-500/30 text-[11px] text-rose-200 leading-relaxed">
                    {hotFailedError}
                  </div>
                )}

                {isHotUpdate && (
                  <button
                    onClick={handleApplyHotUpdate}
                    className="w-full flex items-center justify-center gap-2.5 py-3 px-5 rounded-2xl text-slate-950 font-black text-sm shadow-xl cursor-pointer hover:brightness-110 active:scale-98 transition-all border border-amber-200"
                    style={{
                      background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                    }}
                  >
                    <Zap size={18} className="stroke-[2.5] text-slate-950 shrink-0" />
                    <div className="flex flex-col items-start leading-tight text-right">
                      <span>
                        {isNativeOta
                          ? `تحديث فوري الآن (v${updateInfo.version})`
                          : 'تحديث موارد الموقع الآن'}
                      </span>
                      <span className="text-[10px] font-bold text-slate-800 opacity-90">
                        {isNativeOta
                          ? `تحديث ذكي سريع داخل التطبيق بدون إعادة تحميل كامل${updateInfo.otaSizeFormatted ? ` • ${updateInfo.otaSizeFormatted}` : ''}`
                          : 'تحديث واجهة الويب دون استبدال ملف APK'}
                      </span>
                    </div>
                  </button>
                )}

                {isApkUpdate && (
                  <div className="space-y-2">
                    <button
                      onClick={handleStartInAppApkDownload}
                      className={`w-full flex items-center justify-center gap-2.5 py-3 px-5 rounded-2xl font-black text-sm shadow-xl transition-all cursor-pointer ${
                        showFullApkPrimary
                          ? 'text-slate-950 border border-amber-200 hover:brightness-110'
                          : 'text-emerald-100 bg-emerald-900/60 hover:bg-emerald-800/80 border border-emerald-500/30 hover:border-amber-400/50 text-xs py-2.5'
                      }`}
                      style={showFullApkPrimary ? {
                        background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                      } : undefined}
                    >
                      <Smartphone size={17} />
                      <span>
                        {supportsInAppApk
                          ? (showFullApkPrimary
                              ? `تحديث الآن — تحميل وتثبيت داخلي (v${updateInfo.version})`
                              : `أو التحديث الكامل داخل التطبيق (v${updateInfo.version})`)
                          : (showFullApkPrimary
                              ? `تنزيل APK الترقية الذكية (v${updateInfo.version})`
                              : `أو تنزيل ملف APK الكامل (v${updateInfo.version})`)}
                      </span>
                      <Download size={16} />
                    </button>

                    {showFullApkPrimary && (
                      <div className="rounded-xl bg-black/25 border border-emerald-500/20 p-2.5 space-y-1.5">
                        <div className="flex items-start gap-2 text-[11px] text-amber-200/95 leading-relaxed">
                          <ShieldAlert size={14} className="text-amber-300 shrink-0 mt-0.5" />
                          <span>
                            {supportsInAppApk
                              ? 'سيتم تحميل التحديث في الخلفية داخل التطبيق نفسه مع شريط تقدّم مباشر، وبمجرد الاكتمال ستظهر لك نافذة التثبيت الفورية تلقائياً دون مغادرة التطبيق.'
                              : 'هذه النسخة القديمة تفتح رابط التنزيل لترقية التطبيق مرة واحدة؛ وبعد تثبيتها ستعمل جميع التحديثات القادمة داخلياً وفورياً دون أي متصفح خارجي.'}
                          </span>
                        </div>
                        <p className="text-[10px] text-emerald-200/80 leading-relaxed pr-5">
                          تنبيه: إذا ظهرت رسالة «الحزمة تبدو غير صالحة» عند التثبيت بسبب وجود نسخة قديمة بتوقيع مختلف، احذف النسخة القديمة أولاً (وتأكد أن أندرويد الجهاز 7.0 فأحدث)، ثم ثبّت التحديث مرة واحدة.
                        </p>
                        {!supportsInAppApk && (
                          <a
                            href={apkDownloadHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center justify-between gap-2 text-[10px] text-emerald-200/85 hover:text-amber-200 font-mono bg-emerald-950/60 px-2.5 py-1.5 rounded-lg border border-emerald-500/20 truncate"
                            dir="ltr"
                          >
                            <span className="truncate">{apkDownloadHref}</span>
                            <ExternalLink size={12} className="shrink-0" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <button
                  onClick={onClose}
                  className="w-full py-2 text-center text-xs text-emerald-300/70 hover:text-emerald-100 transition-colors cursor-pointer"
                >
                  تذكيري لاحقاً
                </button>
              </>
            ) : null}
            {!isUpdatingHot && !isAnyInAppApkFlowActive && !isHotUpdate && !isApkUpdate && (
              <p className="text-xs text-amber-200 text-center">لا يتوفر رابط تثبيت لهذا التحديث حاليًا.</p>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
