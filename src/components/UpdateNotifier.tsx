import React, { useState, useEffect, useCallback, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { UpdateCheckResult, AppVersionInfo } from '../services/appUpdateService';
import { AppSync, AppSyncCheckResult } from '../services/appSyncService';
import { GITHUB_RELEASE_APK_URL } from '../utils/apkConfig';
import { InAppUpdateModal } from './InAppUpdateModal';

interface UpdateNotifierProps {
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const UpdateNotifier: React.FC<UpdateNotifierProps> = ({ onShowToast }) => {
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const dismissedKeyRef = useRef<string | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  const showUpdateResult = useCallback((syncResult: AppSyncCheckResult, forceOpen = false) => {
    if (!syncResult.hasUpdate || !syncResult.data) return;

    const candidateKey = `${syncResult.remoteVersion}:${syncResult.data.versionCode || 0}`;
    if (!forceOpen && dismissedKeyRef.current === candidateKey) {
      return;
    }

    const details: AppVersionInfo = {
      version: syncResult.remoteVersion,
      versionCode: syncResult.data.versionCode,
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
      apkSize: syncResult.data.apkSize || 'APK رسمي',
      sizeFormatted: syncResult.data.sizeFormatted || 'تحميل وتثبيت مباشر عبر GitHub Release',
      timestamp: syncResult.data.timestamp || Date.now()
    };

    setUpdateResult({
      hasUpdate: true,
      isHotUpdate: syncResult.isHotUpdate,
      isApkUpdate: syncResult.isApkUpdate,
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

  // 1. Check on launch, shortly after launch, on Android foreground resume, and on tab visibility
  useEffect(() => {
    const unsubscribeSync = AppSync.subscribeToUpdates((syncResult) => {
      showUpdateResult(syncResult, false);
    });

    // Immediate launch check
    void checkAutomatically(true, true);

    // Follow-up check shortly after startup (after native bridge settles)
    const followUpTimer = window.setTimeout(() => {
      void checkAutomatically(true, true);
    }, Capacitor.isNativePlatform() ? 2200 : 3500);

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

  if (!updateResult || !updateResult.details) {
    return null;
  }

  const handleClose = () => {
    if (updateResult.details) {
      dismissedKeyRef.current = `${updateResult.remoteVersion}:${updateResult.details.versionCode || 0}`;
    }
    setIsModalOpen(false);
  };

  return (
    <InAppUpdateModal
      isOpen={isModalOpen}
      onClose={handleClose}
      updateInfo={updateResult.details}
      isHotUpdate={updateResult.isHotUpdate}
      isApkUpdate={updateResult.isApkUpdate}
      currentVersion={updateResult.currentVersion}
      currentBuildNumber={updateResult.currentBuildNumber}
      onShowToast={onShowToast}
    />
  );
};
