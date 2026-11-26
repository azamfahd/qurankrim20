import React, { useState, useEffect, useCallback } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { UpdateCheckResult, AppVersionInfo } from '../services/appUpdateService';
import { AppSync } from '../services/appSyncService';
import { GITHUB_RELEASE_APK_URL } from '../utils/apkConfig';
import { InAppUpdateModal } from './InAppUpdateModal';

interface UpdateNotifierProps {
  onShowToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const UpdateNotifier: React.FC<UpdateNotifierProps> = ({ onShowToast }) => {
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const showUpdateResult = useCallback((syncResult: Awaited<ReturnType<typeof AppSync.checkForUpdates>>) => {
    if (!syncResult.hasUpdate || !syncResult.data) return;

    const details: AppVersionInfo = {
      version: syncResult.remoteVersion,
      versionCode: syncResult.data.versionCode || 1,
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
      apkSize: syncResult.data.apkSize || '20 MB',
      sizeFormatted: syncResult.data.sizeFormatted || '20 MB • تحميل وتثبيت مباشر',
      timestamp: syncResult.data.timestamp || Date.now()
    };

    setUpdateResult({
      hasUpdate: true,
      isHotUpdate: syncResult.isHotUpdate,
      isApkUpdate: syncResult.isApkUpdate,
      currentVersion: syncResult.currentVersion,
      remoteVersion: syncResult.remoteVersion,
      details
    });
    setIsModalOpen(true);
  }, []);

  const checkAutomatically = useCallback(async (forceFresh = true) => {
    try {
      const syncResult = await AppSync.checkForUpdates(forceFresh);
      showUpdateResult(syncResult);
    } catch (error) {
      // Automatic checks are silent; the manual button reports connection errors.
      console.warn('[UpdateNotifier] Automatic update check failed:', error);
    }
  }, [showUpdateResult]);

  const handleManualCheck = useCallback(async () => {
    onShowToast?.('جاري فحص التحديثات من الخادم الرسمي (qurankrim20.netlify.app)... 🔍', 'info');
    try {
      const syncResult = await AppSync.checkForUpdates(true);
      if (syncResult.hasUpdate && syncResult.data) {
        showUpdateResult(syncResult);
        onShowToast?.(`تم العثور على تحديث جديد (v${syncResult.remoteVersion})! 🎉`, 'success');
      } else {
        onShowToast?.(`أنت تستخدم أحدث إصدار متاح (v${syncResult.currentVersion}) ✨`, 'success');
      }
    } catch (err) {
      onShowToast?.('تعذر الاتصال بخادم التحديثات حالياً، يرجى التحقق من اتصال الإنترنت.', 'error');
    }
  }, [onShowToast, showUpdateResult]);

  // 1. Initial background check and real-time subscription via AppSync
  useEffect(() => {
    const unsubscribeSync = AppSync.subscribeToUpdates((syncResult) => {
      showUpdateResult(syncResult);
    });

    // Do not rely only on the delayed AppSync timer. APKs are commonly resumed
    // from Android's recent-apps screen and need a fresh check at that moment.
    const startupTimer = window.setTimeout(() => {
      checkAutomatically(true);
    }, Capacitor.isNativePlatform() ? 1500 : 3000);

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) checkAutomatically(true);
      }).then(handle => { appStateHandle = handle; }).catch(() => {});
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkAutomatically(true);
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      unsubscribeSync();
      window.clearTimeout(startupTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      appStateHandle?.remove().catch(() => {});
    };
  }, [checkAutomatically, showUpdateResult]);

  // 2. Listen to manual update check trigger from any component (e.g., Sidebar or About)
  useEffect(() => {
    window.addEventListener('check-for-app-updates', handleManualCheck);

    return () => {
      window.removeEventListener('check-for-app-updates', handleManualCheck);
    };
  }, [handleManualCheck]);

  if (!updateResult || !updateResult.details) {
    return null;
  }

  return (
    <InAppUpdateModal
      isOpen={isModalOpen}
      onClose={() => setIsModalOpen(false)}
      updateInfo={updateResult.details}
      isHotUpdate={updateResult.isHotUpdate}
      isApkUpdate={updateResult.isApkUpdate}
      currentVersion={updateResult.currentVersion}
      onShowToast={onShowToast}
    />
  );
};
