import React, { useState, useEffect, useCallback } from 'react';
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

  const handleManualCheck = useCallback(async () => {
    onShowToast?.('جاري فحص التحديثات من الخادم الرسمي (qurankrim20.netlify.app)... 🔍', 'info');
    try {
      const syncResult = await AppSync.checkForUpdates(true);
      if (syncResult.hasUpdate && syncResult.data) {
        const details: AppVersionInfo = {
          version: syncResult.remoteVersion,
          versionCode: syncResult.data.versionCode || 1,
          releaseDate: syncResult.data.apkUpdated ? syncResult.data.apkUpdated.split('T')[0] : new Date().toISOString().split('T')[0],
          updateType: syncResult.data.updateType || 'smart',
          title: syncResult.data.title || `تحديث جديد متوفر للتطبيق (v${syncResult.remoteVersion})`,
          releaseNotes: syncResult.data.releaseNotes || 'تحديث تراكمي يتضمن تحسينات في الأداء والتنبيهات وإصلاحات مستمرة.',
          features: syncResult.data.features || [
            'مزامنة فورية ودائمة بين التطبيق والموقع الرسمي (qurankrim20.netlify.app)',
            'استقرار عالي في الأداء ودقة متناهية للبوصلة والتنبيهات'
          ],
          updateUrl: syncResult.data.updateUrl || syncResult.data.downloadUrl || GITHUB_RELEASE_APK_URL,
          downloadUrl: syncResult.data.downloadUrl || syncResult.data.updateUrl || GITHUB_RELEASE_APK_URL,
          apkSize: syncResult.data.apkSize || '20 MB',
          sizeFormatted: syncResult.data.sizeFormatted || '20 MB • تحميل وتثبيت مباشر',
          timestamp: syncResult.data.timestamp || Date.now()
        };

        const result: UpdateCheckResult = {
          hasUpdate: true,
          isHotUpdate: syncResult.isHotUpdate,
          isApkUpdate: syncResult.isApkUpdate,
          currentVersion: syncResult.currentVersion,
          remoteVersion: syncResult.remoteVersion,
          details
        };

        setUpdateResult(result);
        setIsModalOpen(true);
        onShowToast?.(`تم العثور على تحديث جديد (v${result.remoteVersion})! 🎉`, 'success');
      } else {
        onShowToast?.(`أنت تستخدم أحدث إصدار متاح (v${syncResult.currentVersion}) ✨`, 'success');
      }
    } catch (err) {
      onShowToast?.('تعذر الاتصال بخادم التحديثات حالياً، يرجى التحقق من اتصال الإنترنت.', 'error');
    }
  }, [onShowToast]);

  // 1. Initial background check and real-time subscription via AppSync
  useEffect(() => {
    const unsubscribeSync = AppSync.subscribeToUpdates((syncResult) => {
      if (syncResult.hasUpdate && syncResult.data) {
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
      }
    });

    return () => unsubscribeSync();
  }, []);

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
