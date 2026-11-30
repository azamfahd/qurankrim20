import React, { useState, useEffect } from 'react';
import {
  Download, RefreshCw, Smartphone, Sparkles, X,
  CheckCircle2, Zap, Check, Rocket, ExternalLink, ShieldAlert
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { AppUpdateService, AppVersionInfo } from '../services/appUpdateService';
import { getStagedOtaBundle } from '../services/nativeOtaService';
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

  // Reflect background pre-staged Native OTA bundle automatically if already downloaded, or reset for a new version
  useEffect(() => {
    if (!isOpen || !updateInfo?.version) return;

    const syncStaged = () => {
      if (isNativeOta) {
        const staged = getStagedOtaBundle();
        if (staged && staged.version === updateInfo.version) {
          setIsUpdatingHot(true);
          setHotProgress(100);
          setHotStatusText('تم تنزيل التحديث في الخلفية بنجاح وجاهز للتفعيل!');
          setIsHotUpdateCompleted(true);
          return;
        }
      }
      setIsUpdatingHot(false);
      setHotProgress(0);
      setHotStatusText('');
      setIsHotUpdateCompleted(false);
    };

    syncStaged();
    const onOtaReady = () => syncStaged();
    window.addEventListener('app-ota-ready', onOtaReady);
    return () => window.removeEventListener('app-ota-ready', onOtaReady);
  }, [isOpen, isNativeOta, updateInfo?.version]);

  if (!isOpen || !updateInfo) return null;

  const apkDownloadHref = updateInfo.downloadUrl || updateInfo.updateUrl || GITHUB_RELEASE_APK_URL;

  const handleApplyHotUpdate = async () => {
    setIsUpdatingHot(true);
    setHotProgress(10);
    setHotStatusText(
      isNativeOta
        ? 'جاري تنزيل حزمة التحديث الهوائي داخل التطبيق...'
        : 'جاري بدء تحديث الميزات داخل التطبيق...'
    );

    const success = await AppUpdateService.applyInAppHotUpdate((progress, statusText) => {
      setHotProgress(progress);
      setHotStatusText(statusText);
    }, updateInfo);

    if (success) {
      const newVer = updateInfo.version || currentVersion;
      if (!isNativeOta) {
        localStorage.setItem('anis_hot_updated_version', newVer);
      }
      window.dispatchEvent(new CustomEvent('app-update-completed', { detail: { version: newVer } }));
      setIsHotUpdateCompleted(true);
      onShowToast?.('تم تجهيز التحديث والميزات الجديدة بنجاح!', 'success');
    } else {
      setIsUpdatingHot(false);
      onShowToast?.('تعذر إكمال التحديث الفوري، يمكنك تحميل ملف الـ APK بدلاً من ذلك.', 'error');
    }
  };

  const handleDownloadApk = () => {
    AppUpdateService.downloadApk(apkDownloadHref);
    onShowToast?.('جاري فتح رابط تنزيل APK من GitHub. بعد اكتمال التنزيل أكّد التثبيت في Android.', 'info');
  };

  const handleFinishAndReload = () => {
    AppUpdateService.reloadApp();
  };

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

          {/* Close button */}
          {(!isUpdatingHot || isHotUpdateCompleted) && (
            <button
              onClick={onClose}
              className="absolute top-4 left-4 p-2 text-emerald-200/70 hover:text-white hover:bg-white/10 rounded-full transition-colors cursor-pointer z-10"
              aria-label="إغلاق"
            >
              <X size={20} />
            </button>
          )}

          {/* Header */}
          <div className="flex items-start gap-4">
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center font-black shrink-0 text-slate-950 shadow-lg"
              style={{
                background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)',
                boxShadow: '0 6px 16px rgba(0,0,0,0.3), inset 0 1px 2px rgba(255,255,255,0.8)'
              }}
            >
              {isHotUpdateCompleted ? (
                <Check size={28} className="stroke-[3] text-slate-950" />
              ) : (
                <Sparkles size={28} className="text-slate-950" />
              )}
            </div>

            <div className="flex-1 min-w-0 pr-1">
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
          {updateInfo.features && updateInfo.features.length > 0 && (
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

          {/* Live In-App Update Progress (Native OTA or Web OTA) */}
          {isUpdatingHot && (
            <div className="mt-5 p-4 rounded-2xl bg-black/40 border border-amber-400/40 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-amber-200 flex items-center gap-2">
                  <RefreshCw size={14} className={isHotUpdateCompleted ? '' : 'animate-spin text-amber-400'} />
                  <span>{hotStatusText}</span>
                </span>
                <span className="font-black text-amber-400 font-mono text-sm">
                  {hotProgress}%
                </span>
              </div>

              <div className="w-full h-3 rounded-full bg-emerald-950 overflow-hidden p-0.5 border border-emerald-600/40">
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 shadow-sm"
                  initial={{ width: 0 }}
                  animate={{ width: `${hotProgress}%` }}
                  transition={{ duration: 0.3 }}
                />
              </div>

              {isHotUpdateCompleted && (
                <p className="text-xs text-emerald-300 font-bold text-center pt-1">
                  ✨ تم تنزيل التحديث بنجاح! اضغط الزر أدناه لتفعيله فوراً دون متصفح أو إعادة تثبيت.
                </p>
              )}
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-5 pt-3 border-t border-emerald-500/30 flex flex-col gap-2.5">
            {isHotUpdateCompleted && isHotUpdate ? (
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
                  تفعيله تلقائياً عند إغلاق التطبيق لاحقاً
                </button>
              </>
            ) : !isUpdatingHot ? (
              <>
                {isHotUpdate && (
                  <button
                    onClick={handleApplyHotUpdate}
                    className="w-full flex items-center justify-center gap-2.5 py-3 px-5 rounded-2xl text-slate-950 font-black text-sm shadow-xl cursor-pointer hover:brightness-110 active:scale-98 transition-all border border-amber-200"
                    style={{
                      background: 'linear-gradient(135deg, #fef08a 0%, #eab308 50%, #ca8a04 100%)'
                    }}
                  >
                    <Zap size={18} className="stroke-[2.5] text-slate-950" />
                    <div className="flex flex-col items-start leading-tight">
                      <span>
                        {isNativeOta
                          ? `تحديث التطبيق تلقائياً الآن (v${updateInfo.version})`
                          : 'تحديث موارد الموقع الآن'}
                      </span>
                      <span className="text-[10px] font-bold text-slate-800 opacity-90">
                        {isNativeOta
                          ? `تحديث هوائي مباشر داخل التطبيق بدون متصفح${updateInfo.otaSizeFormatted ? ` • ${updateInfo.otaSizeFormatted}` : ''}`
                          : 'تحديث واجهة الويب دون استبدال ملف APK'}
                      </span>
                    </div>
                  </button>
                )}

                {isApkUpdate && (
                  <div className="space-y-2">
                    <button
                      onClick={handleDownloadApk}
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
                        {showFullApkPrimary
                          ? `تنزيل APK الجديد (v${updateInfo.version})`
                          : `أو تنزيل ملف APK الكامل يدوياً (v${updateInfo.version})`}
                      </span>
                      <Download size={16} />
                    </button>

                    {showFullApkPrimary && (
                      <div className="rounded-xl bg-black/25 border border-emerald-500/20 p-2.5 space-y-1.5">
                        <div className="flex items-start gap-2 text-[11px] text-amber-200/95 leading-relaxed">
                          <ShieldAlert size={14} className="text-amber-300 shrink-0 mt-0.5" />
                          <span>
                            ملاحظة مهمة: تنزيل ملف APK لا يثبته تلقائياً؛ بعد انتهاء التحميل افتح الملف وأكّد خيار <strong>التثبيت / التحديث</strong> في Android. (بعد هذه الترقية ستصلك التحديثات القادمة تلقائياً داخل التطبيق!).
                          </span>
                        </div>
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
            {!isUpdatingHot && !isHotUpdate && !isApkUpdate && (
              <p className="text-xs text-amber-200 text-center">لا يتوفر رابط تثبيت لهذا التحديث حاليًا.</p>
            )}
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
