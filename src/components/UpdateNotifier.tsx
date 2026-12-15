import React, { useState, useEffect, useCallback, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Download, Rocket, ShieldAlert, Smartphone, Zap } from 'lucide-react';
import { AppUpdateService, UpdateCheckResult, AppVersionInfo, ApkDownloadState } from '../services/appUpdateService';
import { AppSync, AppSyncCheckResult } from '../services/appSyncService';
import { getStagedOtaBundle, subscribeToOtaProgress } from '../services/nativeOtaService';
import { GITHUB_RELEASE_APK_URL } from '../utils/apkConfig';
import { InAppUpdateModal } from './InAppUpdateModal';

interface UpdateNotifierProps {
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const UpdateNotifier: React.FC<UpdateNotifierProps> = ({ onShowToast }) => {
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [apkState, setApkState] = useState<ApkDownloadState>(() =>
    AppUpdateService.getInAppApkDownloadState()
  );
  const [otaProgress, setOtaProgress] = useState<{ progress: number; statusText: string } | null>(null);
  const [otaReadyVersion, setOtaReadyVersion] = useState<string | null>(
    () => getStagedOtaBundle()?.version || null
  );
  const [otaFailedMsg, setOtaFailedMsg] = useState<string | null>(null);
  const dismissedKeyRef = useRef<string | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  const showUpdateResult = useCallback((syncResult: AppSyncCheckResult, forceOpen = false) => {
    if (!syncResult.hasUpdate || !syncResult.data) return;

    const otaUrl = syncResult.data.otaUrl;
    const otaMirrorUrl = syncResult.data.otaMirrorUrl;

    const details: AppVersionInfo = {
      version: syncResult.remoteVersion,
      versionCode: syncResult.data.versionCode,
      minNativeVersionCode: syncResult.data.minNativeVersionCode,
      releaseDate: syncResult.data.apkUpdated ? syncResult.data.apkUpdated.split('T')[0] : new Date().toISOString().split('T')[0],
      updateType: syncResult.data.updateType || 'smart',
      title: syncResult.data.title || `تحديث جديد متوفر للتطبيق (v${syncResult.remoteVersion})`,
      releaseNotes: syncResult.data.releaseNotes || 'تحديث تراكمي يتضمن تحسينات في الأداء والتنبيهات وإصلاحات مستمرة.',
      features: syncResult.data.features || [
        'مزامنة فورية كاملة بين التطبيق والموقع الرسمي',
        'استقرار عالي بدون أي فقدان للبيانات والمصاحف المحملة'
      ],
      updateUrl: syncResult.data.updateUrl || syncResult.data.downloadUrl || GITHUB_RELEASE_APK_URL,
      downloadUrl: syncResult.data.downloadUrl || syncResult.data.updateUrl || GITHUB_RELEASE_APK_URL,
      otaUrl,
      otaMirrorUrl,
      otaSizeFormatted: syncResult.data.otaSizeFormatted,
      apkSha256: syncResult.data.apkSha256,
      otaSha256: syncResult.data.otaSha256,
      apkSize: syncResult.data.apkSize || 'APK رسمي',
      sizeFormatted: syncResult.data.sizeFormatted || 'تحميل وتثبيت مباشر داخل التطبيق',
      timestamp: syncResult.data.timestamp || Date.now()
    };

    // On Web / Browser: update silently in background without popping up an update modal
    if (!Capacitor.isNativePlatform()) {
      void AppUpdateService.applyInAppHotUpdate(undefined, details).then((ok) => {
        if (ok && forceOpen) {
          onShowToast?.(`تم تحديث الموقع إلى أحدث إصدار (v${syncResult.remoteVersion}) بنجاح ✨`, 'success');
        }
      });
      return;
    }

    // On Android APK: do NOT auto-download or auto-update without asking; prompt user via InAppUpdateModal first
    const candidateKey = `${syncResult.remoteVersion}:${syncResult.data.versionCode || 0}`;
    if (!forceOpen && dismissedKeyRef.current === candidateKey) {
      return;
    }

    setUpdateResult({
      hasUpdate: true,
      isHotUpdate: syncResult.isHotUpdate,
      isNativeOta: syncResult.isNativeOta,
      isApkUpdate: syncResult.isApkUpdate,
      requiresFullApk: syncResult.requiresFullApk,
      currentVersion: syncResult.currentVersion,
      currentBuildNumber: syncResult.currentBuildNumber,
      remoteVersion: syncResult.remoteVersion,
      details
    });
    setIsModalOpen(true);
  }, [onShowToast]);

  const checkAutomatically = useCallback(async (forceFresh = true, bypassCooldown = false) => {
    const now = Date.now();
    if (!bypassCooldown && now - lastCheckAtRef.current < 8000) {
      return;
    }
    lastCheckAtRef.current = now;

    try {
      const syncResult = await AppSync.checkForUpdates(forceFresh);
      showUpdateResult(syncResult, false);
    } catch (error) {
      console.warn('[UpdateNotifier] Automatic update check failed:', error);
    }
  }, [showUpdateResult]);

  const handleManualCheck = useCallback(async () => {
    dismissedKeyRef.current = null;
    if (!Capacitor.isNativePlatform()) {
      onShowToast?.('جاري مزامنة الموقع مع أحدث نسخة من الخادم... 🔍', 'info');
      try {
        const syncResult = await AppSync.checkForUpdates(true);
        if (syncResult.hasUpdate && syncResult.data) {
          showUpdateResult(syncResult, true);
        } else {
          onShowToast?.(`أنت تستخدم أحدث إصدار من الموقع (v${syncResult.currentVersion}) ✨`, 'success');
        }
      } catch {
        onShowToast?.('تعذر التحقق من التحديثات حالياً.', 'error');
      }
      return;
    }

    onShowToast?.('جاري فحص التحديثات من الدومين والمستودع الرسمي... 🔍', 'info');
    try {
      const syncResult = await AppSync.checkForUpdates(true);
      if (syncResult.hasUpdate && syncResult.data) {
        showUpdateResult(syncResult, true);
        onShowToast?.(`تم العثور على تحديث جديد (v${syncResult.remoteVersion})! 🎉`, 'success');
      } else {
        const buildBadge = syncResult.currentBuildNumber ? ` • البناء ${syncResult.currentBuildNumber}` : '';
        onShowToast?.(`أنت تستخدم أحدث إصدار متاح (v${syncResult.currentVersion}${buildBadge}) ✨`, 'success');
      }
    } catch {
      onShowToast?.('تعذر الاتصال بخادم التحديثات حالياً، يرجى التحقق من اتصال الإنترنت.', 'error');
    }
  }, [onShowToast, showUpdateResult]);

  // Track background in-app APK & OTA download results even when modal is hidden
  useEffect(() => {
    setApkState(AppUpdateService.getInAppApkDownloadState());
    const unsubApk = AppUpdateService.subscribeToApkDownloadProgress((next) => {
      setApkState(next);
    });

    const unsubOtaProgress = subscribeToOtaProgress((progress, statusText) => {
      if (!Capacitor.isNativePlatform()) return;
      setOtaFailedMsg(null);
      if (progress >= 100) {
        setOtaProgress(null);
      } else {
        setOtaProgress({ progress, statusText });
      }
    });

    const onOtaReady = (event: Event) => {
      const ver = (event as CustomEvent<{ version?: string }>)?.detail?.version || getStagedOtaBundle()?.version || '';
      setOtaProgress(null);
      setOtaFailedMsg(null);
      if (ver) {
        setOtaReadyVersion(ver);
      }
      onShowToast?.(
        `اكتمل تجهيز التحديث (v${ver || 'الجديد'}) بالخلفية! اضغط لتفعيله الآن أو سيتفعل عند إعادة فتح التطبيق.`,
        'success'
      );
    };

    const onOtaFailed = (event: Event) => {
      const errMsg = (event as CustomEvent<{ error?: string }>)?.detail?.error || 'تعذر تنزيل التحديث السريع بالخلفية.';
      setOtaProgress(null);
      setOtaFailedMsg(errMsg);
      onShowToast?.('تعذر التحديث السريع بالخلفية — اضغط للتحديث الكامل داخل التطبيق.', 'error');
    };

    window.addEventListener('app-ota-ready', onOtaReady);
    window.addEventListener('app-ota-failed', onOtaFailed);

    return () => {
      unsubApk();
      unsubOtaProgress();
      window.removeEventListener('app-ota-ready', onOtaReady);
      window.removeEventListener('app-ota-failed', onOtaFailed);
    };
  }, [onShowToast]);

  // 1. Check on launch, shortly after launch, on Android foreground resume, and on tab visibility
  useEffect(() => {
    const unsubscribeSync = AppSync.subscribeToUpdates((syncResult) => {
      showUpdateResult(syncResult, false);
    });

    const followUpTimer = window.setTimeout(() => {
      void checkAutomatically(true, true);
    }, Capacitor.isNativePlatform() ? 1500 : 2200);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          void checkAutomatically(true, false);
        }
      }).then(handle => { appStateHandle = handle; }).catch(() => {});
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void checkAutomatically(true, false);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      unsubscribeSync();
      window.clearTimeout(followUpTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      appStateHandle?.remove().catch(() => {});
    };
  }, [checkAutomatically, showUpdateResult]);

  // 2. Manual check listener (Sidebar, AboutModal, etc.)
  useEffect(() => {
    window.addEventListener('check-for-app-updates', handleManualCheck);
    return () => {
      window.removeEventListener('check-for-app-updates', handleManualCheck);
    };
  }, [handleManualCheck]);

  const handleClose = () => {
    if (updateResult?.details) {
      dismissedKeyRef.current = `${updateResult.remoteVersion}:${updateResult.details.versionCode || 0}`;
    }
    setIsModalOpen(false);
  };

  const showFloatingApkChip =
    !isModalOpen &&
    (apkState.status === 'downloading' ||
      apkState.status === 'ready' ||
      apkState.status === 'permission_required');

  const showTopOtaProgressChip =
    Capacitor.isNativePlatform() &&
    !isModalOpen &&
    !showFloatingApkChip &&
    otaProgress !== null &&
    !otaReadyVersion;

  const showFloatingOtaReadyChip =
    Capacitor.isNativePlatform() &&
    !isModalOpen &&
    !showFloatingApkChip &&
    Boolean(otaReadyVersion);

  const showFloatingOtaErrorChip =
    Capacitor.isNativePlatform() &&
    !isModalOpen &&
    !showFloatingApkChip &&
    !showTopOtaProgressChip &&
    !showFloatingOtaReadyChip &&
    Boolean(otaFailedMsg && updateResult?.details);

  const loadedMb = (apkState.loadedBytes / (1024 * 1024)).toFixed(1);
  const totalMb = (apkState.totalBytes / (1024 * 1024)).toFixed(1);

  return (
    <>
      {showTopOtaProgressChip && otaProgress && (
        <button
          type="button"
          onClick={() => updateResult?.details && setIsModalOpen(true)}
          dir="rtl"
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-40 w-[min(92vw,340px)] px-3.5 py-2 rounded-2xl bg-[#022c22]/95 text-white border border-amber-400/60 shadow-2xl backdrop-blur-md cursor-pointer hover:brightness-110 transition-all"
        >
          <div className="flex items-center justify-between gap-2 text-[11px] font-black">
            <span className="flex items-center gap-1.5 text-amber-200 truncate">
              <Zap size={14} className="text-amber-400 animate-pulse shrink-0" />
              <span className="truncate">جاري التحديث السريع بالخلفية...</span>
            </span>
            <span className="font-mono text-amber-300 shrink-0" dir="ltr">
              {otaProgress.progress}%
            </span>
          </div>
          <div className="mt-1.5 w-full h-1.5 rounded-full bg-emerald-950 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-all duration-300"
              style={{ width: `${Math.max(8, otaProgress.progress)}%` }}
            />
          </div>
        </button>
      )}

      {showFloatingApkChip && (
        <button
          type="button"
          onClick={() => {
            if (apkState.status === 'ready') {
              AppUpdateService.installDownloadedApk();
            } else if (apkState.status === 'permission_required') {
              AppUpdateService.openInstallPermissionSettings();
            } else if (updateResult?.details) {
              setIsModalOpen(true);
            }
          }}
          dir="rtl"
          className="fixed bottom-20 left-3 z-40 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#022c22]/95 text-white border border-amber-400/60 shadow-2xl backdrop-blur-md cursor-pointer hover:brightness-110 transition-all"
        >
          {apkState.status === 'downloading' ? (
            <>
              <Download size={16} className="text-amber-400 animate-bounce shrink-0" />
              <span className="text-xs font-black text-amber-100">
                {apkState.totalBytes > 0
                  ? `جاري تحميل التحديث: ${loadedMb}/${totalMb} MB (${apkState.percent}%)`
                  : `جاري تحميل التحديث: ${loadedMb} MB`}
              </span>
            </>
          ) : apkState.status === 'permission_required' ? (
            <>
              <Smartphone size={16} className="text-amber-400 shrink-0" />
              <span className="text-xs font-black text-amber-200">
                اضغط لتفعيل إذن التثبيت المباشر
              </span>
            </>
          ) : (
            <>
              <Smartphone size={16} className="text-emerald-400 shrink-0" />
              <span className="text-xs font-black text-emerald-200">
                التحديث جاهز — اضغط للتثبيت الآن
              </span>
            </>
          )}
        </button>
      )}

      {showFloatingOtaReadyChip && (
        <button
          type="button"
          onClick={() => AppUpdateService.reloadApp()}
          dir="rtl"
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#022c22]/95 text-white border border-emerald-400/75 shadow-2xl backdrop-blur-md cursor-pointer hover:brightness-110 transition-all max-w-[92vw]"
        >
          <Rocket size={16} className="text-emerald-400 shrink-0" />
          <span className="text-xs font-black text-emerald-200 truncate">
            {`اكتمل التحديث (v${otaReadyVersion}) — اضغط للتفعيل الآن`}
          </span>
        </button>
      )}

      {showFloatingOtaErrorChip && (
        <button
          type="button"
          onClick={() => {
            setOtaFailedMsg(null);
            setIsModalOpen(true);
          }}
          dir="rtl"
          className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#022c22]/95 text-white border border-amber-400/75 shadow-2xl backdrop-blur-md cursor-pointer hover:brightness-110 transition-all max-w-[92vw]"
        >
          <ShieldAlert size={16} className="text-amber-400 shrink-0" />
          <span className="text-xs font-black text-amber-200 truncate">
            اضغط للتحديث الكامل داخل التطبيق
          </span>
        </button>
      )}

      {Capacitor.isNativePlatform() && updateResult && updateResult.details && (
        <InAppUpdateModal
          isOpen={isModalOpen}
          onClose={handleClose}
          updateInfo={updateResult.details}
          isHotUpdate={updateResult.isHotUpdate}
          isNativeOta={updateResult.isNativeOta}
          isApkUpdate={updateResult.isApkUpdate}
          requiresFullApk={updateResult.requiresFullApk}
          currentVersion={updateResult.currentVersion}
          currentBuildNumber={updateResult.currentBuildNumber}
          onShowToast={onShowToast}
        />
      )}
    </>
  );
};
