import React, { useState, useEffect, useCallback, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { Download, Smartphone } from 'lucide-react';
import { AppUpdateService, UpdateCheckResult, AppVersionInfo, ApkDownloadState } from '../services/appUpdateService';
import { AppSync, AppSyncCheckResult } from '../services/appSyncService';
import { downloadAndStageOtaUpdate } from '../services/nativeOtaService';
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
  const dismissedKeyRef = useRef<string | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  const showUpdateResult = useCallback((syncResult: AppSyncCheckResult, forceOpen = false) => {
    if (!syncResult.hasUpdate || !syncResult.data) return;

    const otaUrl = syncResult.data.otaUrl;
    const otaMirrorUrl = syncResult.data.otaMirrorUrl;

    // Automatically download & stage compatible Native OTA bundles silently in background on Android APK
    if (syncResult.isNativeOta && otaUrl) {
      void downloadAndStageOtaUpdate(
        otaUrl,
        syncResult.remoteVersion,
        undefined,
        syncResult.data.otaSha256,
        otaMirrorUrl
      ).then((res) => {
        if (res.success && !res.alreadyDownloaded) {
          window.dispatchEvent(new CustomEvent('app-ota-ready', { detail: { version: syncResult.remoteVersion, bundleId: res.bundleId } }));
        }
      });
    }

    const candidateKey = `${syncResult.remoteVersion}:${syncResult.data.versionCode || 0}`;
    if (!forceOpen && dismissedKeyRef.current === candidateKey) {
      return;
    }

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
  }, []);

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
    onShowToast?.('جاري فحص التحديثات من الخادم الرسمي (qurankrim20.netlify.app)... 🔍', 'info');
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

  // Track background in-app APK downloads even when the update modal is minimized
  useEffect(() => {
    setApkState(AppUpdateService.getInAppApkDownloadState());
    return AppUpdateService.subscribeToApkDownloadProgress((next) => {
      setApkState(next);
    });
  }, []);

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

  const loadedMb = (apkState.loadedBytes / (1024 * 1024)).toFixed(1);
  const totalMb = (apkState.totalBytes / (1024 * 1024)).toFixed(1);

  return (
    <>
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

      {updateResult && updateResult.details && (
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
