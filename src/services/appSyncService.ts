/**
 * AppSync Service (خدمة المزامنة الشاملة وتوحيد القنوات)
 * Unifies update signals, announcements, and alert dispatch channels between Web and APK.
 * Consumes 'version.json' primarily from: https://qurankrim20.netlify.app/version.json
 * Uses AppUpdateService as the single source of truth for version detection so Web & APK never diverge.
 */

import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { AdminService, SystemAnnouncement, AppVersionConfig } from './adminService';
import { AppUpdateService, PUBLISHED_DOMAIN_URL, NETLIFY_OTA_URL, GITHUB_RELEASE_OTA_URL } from './appUpdateService';
import { getInstalledAppInfo } from './appVersioning';
import { GITHUB_RELEASE_APK_URL } from '../utils/apkConfig';

export const PRIMARY_DOMAIN_URL = PUBLISHED_DOMAIN_URL;
export const MIRROR_DOMAIN_URL = PUBLISHED_DOMAIN_URL;

export const STORAGE_KEYS = {
  VERSION_CACHE: 'anis_appsync_version_cache',
  ALERT_CACHE: 'anis_appsync_alert_cache',
  DISMISSED_ALERT_ID: 'anis_dismissed_alert_id',
  LAST_CHECK_TS: 'anis_appsync_last_check_ts',
  SYNCED_HOT_VERSION: 'anis_hot_updated_version',
  SYNCED_APK_VERSION: 'anis_apk_installed_version'
};

export const BROADCAST_CHANNEL_NAME = 'anis_appsync_channel';

export interface AppSyncVersionData {
  version: string;
  versionCode?: number;
  minNativeVersionCode?: number;
  title?: string;
  releaseNotes?: string;
  sizeFormatted?: string;
  apkSize?: string;
  otaUrl?: string;
  otaMirrorUrl?: string;
  otaSizeFormatted?: string;
  apkSha256?: string;
  otaSha256?: string;
  downloadUrl?: string;
  updateUrl?: string;
  mirrorUrl?: string;
  timestamp?: number;
  apkUpdated?: string;
  updateType?: 'hot' | 'apk' | 'both' | 'smart';
  features?: string[];
}

export interface AppSyncCheckResult {
  hasUpdate: boolean;
  isHotUpdate: boolean;
  isNativeOta?: boolean;
  isApkUpdate: boolean;
  requiresFullApk?: boolean;
  currentVersion: string;
  currentBuildNumber: number | null;
  remoteVersion: string;
  sourceDomain: string;
  data: AppSyncVersionData | null;
  checkedAt: number;
}

export interface AppSyncAlertPayload {
  id: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'update' | 'blessing' | 'maintenance';
  active: boolean;
  allowDismiss: boolean;
  actionUrl?: string;
  actionText?: string;
  createdAt: string;
  updatedBy?: string;
}

export type AppSyncUpdateListener = (result: AppSyncCheckResult) => void;
export type AppSyncAlertListener = (alert: AppSyncAlertPayload | null) => void;

export class AppSyncService {
  private static broadcastChannel: BroadcastChannel | null = null;
  private static isInitialized = false;
  private static inFlightCheck: Promise<AppSyncCheckResult> | null = null;
  private static lastDispatchedVersionKey: string | null = null;

  private static updateListeners = new Set<AppSyncUpdateListener>();
  private static alertListeners = new Set<AppSyncAlertListener>();
  private static latestAlert: AppSyncAlertPayload | null = null;

  /**
   * Unified endpoints to fetch version.json with Netlify domain prioritized
   */
  public static readonly VERSION_ENDPOINTS = [
    `${PRIMARY_DOMAIN_URL}/version.json`,
    'https://raw.githubusercontent.com/azamfahd/qurankrim20/main/public/version.json',
    '/version.json'
  ];

  /**
   * Initialize AppSync listeners and unified channels.
   * Update checks themselves are orchestrated uniformly by UpdateNotifier on startup, resume, and manual click.
   */
  public static init(): void {
    if (this.isInitialized) return;
    this.isInitialized = true;

    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.broadcastChannel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        this.broadcastChannel.onmessage = (event) => {
          this.handleBroadcastMessage(event.data);
        };
      } catch (err) {
        console.warn('[AppSync] BroadcastChannel not supported:', err);
      }
    }

    this.bindAdminSyncListeners();
  }

  /**
   * Determine platform characteristics
   */
  public static getPlatformInfo() {
    const isApk = Capacitor.isNativePlatform();
    const isStandalone = typeof window !== 'undefined' && (
      window.matchMedia('(display-mode: standalone)').matches ||
      ('standalone' in window.navigator && (window.navigator as any).standalone) ||
      document.referrer.includes('android-app://')
    );
    return {
      isApk,
      isPwa: isStandalone && !isApk,
      isWeb: !isApk && !isStandalone,
      platform: isApk ? 'android_apk' : isStandalone ? 'pwa' : 'web_browser',
      currentVersion: this.getCurrentVersion()
    };
  }

  /**
   * Retrieve current active version
   */
  public static getCurrentVersion(): string {
    return AppUpdateService.getCurrentVersion();
  }

  /** Return the package build number actually installed on Android. */
  public static async getCurrentBuildNumber(): Promise<number | null> {
    const info = await getInstalledAppInfo();
    return info.buildNumber;
  }

  /**
   * Compare version strings (SemVer)
   */
  public static isNewer(local: string, remote: string): boolean {
    return AppUpdateService.isNewer(local, remote);
  }

  /**
   * Unified route delegating to AppUpdateService.fetchLatestVersionInfo() with local fallback cache.
   */
  public static async fetchVersionJson(_forceFresh = false): Promise<{ data: AppSyncVersionData | null; source: string }> {
    const { info, source } = await AppUpdateService.fetchLatestVersionInfo();
    if (info && info.version) {
      const normalized: AppSyncVersionData = {
        version: info.version,
        versionCode: info.versionCode,
        minNativeVersionCode: info.minNativeVersionCode,
        title: info.title,
        releaseNotes: info.releaseNotes,
        sizeFormatted: info.sizeFormatted,
        apkSize: info.apkSize,
        otaUrl: info.otaUrl || undefined,
        otaMirrorUrl: info.otaMirrorUrl || undefined,
        otaSizeFormatted: info.otaSizeFormatted,
        apkSha256: info.apkSha256,
        otaSha256: info.otaSha256,
        downloadUrl: info.downloadUrl || GITHUB_RELEASE_APK_URL,
        updateUrl: info.updateUrl || GITHUB_RELEASE_APK_URL,
        mirrorUrl: `${MIRROR_DOMAIN_URL}/app-release.apk`,
        timestamp: info.timestamp,
        apkUpdated: info.releaseDate,
        updateType: info.updateType,
        features: info.features
      };

      try {
        localStorage.setItem(STORAGE_KEYS.VERSION_CACHE, JSON.stringify(normalized));
      } catch {}

      return { data: normalized, source };
    }

    try {
      const cached = localStorage.getItem(STORAGE_KEYS.VERSION_CACHE);
      if (cached) {
        return { data: JSON.parse(cached), source: 'local_cache' };
      }
    } catch {}

    return { data: null, source: 'none' };
  }

  /**
   * Check for application updates uniformly for both Web and APK (deduplicates concurrent calls).
   */
  public static async checkForUpdates(forceFresh = false): Promise<AppSyncCheckResult> {
    if (this.inFlightCheck && !forceFresh) {
      return this.inFlightCheck;
    }

    const runCheck = async (): Promise<AppSyncCheckResult> => {
      const coreResult = await AppUpdateService.checkForUpdates();
      const checkTimestamp = Date.now();

      try {
        localStorage.setItem(STORAGE_KEYS.LAST_CHECK_TS, checkTimestamp.toString());
      } catch {}

      if (!coreResult.details || !coreResult.details.version) {
        const emptyResult: AppSyncCheckResult = {
          hasUpdate: false,
          isHotUpdate: false,
          isNativeOta: false,
          isApkUpdate: false,
          requiresFullApk: false,
          currentVersion: coreResult.currentVersion,
          currentBuildNumber: coreResult.currentBuildNumber,
          remoteVersion: coreResult.currentVersion,
          sourceDomain: 'none',
          data: null,
          checkedAt: checkTimestamp
        };
        this.notifyUpdateListeners(emptyResult);
        return emptyResult;
      }

      const d = coreResult.details;
      const normalizedData: AppSyncVersionData = {
        version: d.version,
        versionCode: d.versionCode,
        minNativeVersionCode: d.minNativeVersionCode,
        title: d.title,
        releaseNotes: d.releaseNotes,
        sizeFormatted: d.sizeFormatted,
        apkSize: d.apkSize,
        otaUrl: d.otaUrl || undefined,
        otaMirrorUrl: d.otaMirrorUrl || undefined,
        otaSizeFormatted: d.otaSizeFormatted,
        apkSha256: d.apkSha256,
        otaSha256: d.otaSha256,
        downloadUrl: d.downloadUrl || GITHUB_RELEASE_APK_URL,
        updateUrl: d.updateUrl || GITHUB_RELEASE_APK_URL,
        mirrorUrl: `${MIRROR_DOMAIN_URL}/app-release.apk`,
        timestamp: d.timestamp,
        apkUpdated: d.releaseDate,
        updateType: d.updateType,
        features: d.features
      };

      try {
        localStorage.setItem(STORAGE_KEYS.VERSION_CACHE, JSON.stringify(normalizedData));
      } catch {}

      const updateResult: AppSyncCheckResult = {
        hasUpdate: coreResult.hasUpdate,
        isHotUpdate: coreResult.isHotUpdate,
        isNativeOta: coreResult.isNativeOta,
        isApkUpdate: coreResult.isApkUpdate,
        requiresFullApk: coreResult.requiresFullApk,
        currentVersion: coreResult.currentVersion,
        currentBuildNumber: coreResult.currentBuildNumber,
        remoteVersion: coreResult.remoteVersion,
        sourceDomain: PUBLISHED_DOMAIN_URL,
        data: normalizedData,
        checkedAt: checkTimestamp
      };

      if (updateResult.hasUpdate) {
        this.dispatchUpdateSignal(updateResult);
      }

      this.notifyUpdateListeners(updateResult);
      return updateResult;
    };

    const promise = runCheck().finally(() => {
      if (this.inFlightCheck === promise) {
        this.inFlightCheck = null;
      }
    });

    this.inFlightCheck = promise;
    return promise;
  }

  /**
   * Dispatch update signals across local window, BroadcastChannel, and native notification if on APK
   */
  public static dispatchUpdateSignal(update: AppSyncCheckResult): void {
    const versionKey = `${update.remoteVersion}:${update.data?.versionCode || 0}`;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-update-available', {
        detail: {
          version: update.remoteVersion,
          versionCode: update.data?.versionCode,
          source: update.sourceDomain,
          details: update.data
        }
      }));
    }

    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        type: 'UPDATE_AVAILABLE',
        payload: update
      });
    }

    // Avoid spamming duplicate Android status-bar notifications on repeated resume checks for same build
    if (Capacitor.isNativePlatform() && update.hasUpdate && this.lastDispatchedVersionKey !== versionKey) {
      this.lastDispatchedVersionKey = versionKey;
      void this.triggerNativeNotification(
        `تحديث جديد متوفر (v${update.remoteVersion}) 🚀`,
        update.data?.releaseNotes || 'يتوفر إصدار جديد في أنيس القلوب، افتح التطبيق لتنزيله وتأكيد التثبيت.'
      );
    }
  }

  /**
   * Dispatch announcement signals across Web and APK uniformly
   */
  public static async broadcastAnnouncement(announcement: AppSyncAlertPayload): Promise<void> {
    await AdminService.publishAnnouncement(announcement as unknown as SystemAnnouncement);

    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        type: 'ANNOUNCEMENT_DISPATCHED',
        payload: announcement
      });
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-sync-alert', { detail: announcement }));
      window.dispatchEvent(new CustomEvent('admin-announcement-updated', { detail: announcement }));
    }

    if (announcement.active && Capacitor.isNativePlatform()) {
      await this.triggerNativeNotification(
        announcement.title || 'تنبيه من إدارة التطبيق 👑',
        announcement.message
      );
    }
  }

  /**
   * Broadcast version configuration update across Web and APK uniformly
   */
  public static async broadcastVersionUpdate(config: AppVersionConfig): Promise<void> {
    await AdminService.publishVersionConfig(config);

    if (this.broadcastChannel) {
      this.broadcastChannel.postMessage({
        type: 'VERSION_CONFIG_PUBLISHED',
        payload: config
      });
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('app-update-available', {
        detail: { version: config.latestVersion, details: config }
      }));
    }

    if (Capacitor.isNativePlatform()) {
      await this.triggerNativeNotification(
        `تحديث جديد معتمد من الإدارة (v${config.latestVersion}) 🚀`,
        config.releaseNotes || 'تم نشر تحديث جديد لتطبيق أنيس القلوب.'
      );
    }
  }

  /**
   * Trigger native Android status-bar notification for APK users
   */
  public static async triggerNativeNotification(title: string, body: string): Promise<boolean> {
    try {
      if (!Capacitor.isNativePlatform()) {
        if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification(title, { body, icon: '/icons/icon-192.png' });
          return true;
        }
        return false;
      }

      const perm = await LocalNotifications.checkPermissions();
      if (perm.display !== 'granted') {
        const req = await LocalNotifications.requestPermissions();
        if (req.display !== 'granted') return false;
      }

      const notifId = Math.floor(Date.now() % 1000000);
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notifId,
            title,
            body,
            schedule: { at: new Date(Date.now() + 500) },
            sound: 'beep.wav',
            smallIcon: 'ic_stat_name',
            channelId: 'appsync_general_channel'
          }
        ]
      });
      return true;
    } catch (e) {
      console.warn('[AppSync] Error triggering native notification:', e);
      return false;
    }
  }

  /**
   * Listen for updates
   */
  public static subscribeToUpdates(listener: AppSyncUpdateListener): () => void {
    this.init();
    this.updateListeners.add(listener);
    return () => {
      this.updateListeners.delete(listener);
    };
  }

  /**
   * Listen for announcements / alerts
   */
  public static subscribeToAlerts(listener: AppSyncAlertListener): () => void {
    this.init();
    this.alertListeners.add(listener);

    if (this.latestAlert !== null) {
      try {
        listener(this.latestAlert);
      } catch {}
    }

    return () => {
      this.alertListeners.delete(listener);
    };
  }

  /**
   * Apply hot in-app update
   */
  public static async applyInAppHotUpdate(onProgress?: (progress: number, text: string) => void): Promise<boolean> {
    return AppUpdateService.applyInAppHotUpdate(onProgress);
  }

  /**
   * Download APK directly
   */
  public static downloadApk(customUrl?: string): void {
    const url = customUrl || GITHUB_RELEASE_APK_URL;
    AppUpdateService.downloadApk(url);
  }

  /**
   * Reload app cleanly
   */
  public static reloadApp(): void {
    AppUpdateService.reloadApp();
  }

  // --- Internal Handlers ---

  private static adminListenersBound = false;

  private static bindAdminSyncListeners(): void {
    if (this.adminListenersBound) return;
    this.adminListenersBound = true;

    // Immediately hydrate any cached announcement from localStorage without opening sockets yet
    try {
      const cachedAnn = localStorage.getItem('anis_system_announcement_cache');
      if (cachedAnn) {
        const parsed = JSON.parse(cachedAnn) as AppSyncAlertPayload;
        this.latestAlert = parsed;
        this.alertListeners.forEach((l) => {
          try { l(parsed); } catch {}
        });
      }
    } catch {}

    // Defer Realtime WebSocket subscriptions until initial paint & hydration settle
    setTimeout(() => {
      AdminService.subscribeToVersionConfig((versionConfig) => {
      if (!versionConfig?.latestVersion) return;

      void (async () => {
        const result = await this.checkForUpdates(true);
        if (result.hasUpdate) return;

        // If remote version.json has not propagated yet but admin realtime pushed a strictly newer version, emit smart signal
        const { version: currentVer, buildNumber: currentBuildNumber } = await AppUpdateService.getCurrentAppMetadata();
        const remoteVer = String(versionConfig.latestVersion).replace(/^v/i, '').trim();
        const remoteVersionCode = Number(versionConfig.versionCode) > 0 ? Number(versionConfig.versionCode) : undefined;

        const hasNewerVersion = this.isNewer(currentVer, remoteVer);
        const hasNewerBuild = currentBuildNumber !== null &&
          remoteVersionCode !== undefined &&
          remoteVersionCode > currentBuildNumber;

        if (hasNewerVersion || hasNewerBuild) {
          const safeApkUrl = (versionConfig.apkDownloadUrl || GITHUB_RELEASE_APK_URL)
            .replace(/quramkrim20\.netlify\.app/g, 'qurankrim20.netlify.app');

          const updateResult: AppSyncCheckResult = {
            hasUpdate: true,
            isHotUpdate: !Capacitor.isNativePlatform(),
            isNativeOta: false,
            isApkUpdate: true,
            requiresFullApk: Capacitor.isNativePlatform(),
            currentVersion: currentVer,
            currentBuildNumber,
            remoteVersion: remoteVer,
            sourceDomain: 'admin_realtime',
            data: {
              version: remoteVer,
              versionCode: remoteVersionCode,
              title: `تحديث جديد متوفر للتطبيق (v${remoteVer})`,
              releaseNotes: versionConfig.releaseNotes,
              downloadUrl: safeApkUrl,
              updateUrl: safeApkUrl,
              otaUrl: NETLIFY_OTA_URL,
              otaMirrorUrl: GITHUB_RELEASE_OTA_URL,
              timestamp: versionConfig.updatedAt ? new Date(versionConfig.updatedAt).getTime() : Date.now()
            },
            checkedAt: Date.now()
          };

          this.dispatchUpdateSignal(updateResult);
          this.notifyUpdateListeners(updateResult);
        }
      })();
    });

    AdminService.subscribeToAnnouncement((ann) => {
      const payload = (ann as unknown as AppSyncAlertPayload) || null;
      this.latestAlert = payload;

      if (payload && payload.active && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('app-sync-alert', { detail: payload }));
      }
        this.alertListeners.forEach((l) => {
          try {
            l(payload);
          } catch {}
        });
      });
    }, 2500);
  }

  private static handleBroadcastMessage(message: any): void {
    if (!message || !message.type) return;

    if (message.type === 'UPDATE_AVAILABLE' && message.payload) {
      this.notifyUpdateListeners(message.payload);
    } else if (message.type === 'ANNOUNCEMENT_DISPATCHED' && message.payload) {
      this.alertListeners.forEach((l) => {
        try {
          l(message.payload);
        } catch {}
      });
    }
  }

  private static notifyUpdateListeners(result: AppSyncCheckResult): void {
    this.updateListeners.forEach((listener) => {
      try {
        listener(result);
      } catch (err) {
        console.error('[AppSync] Listener execution error:', err);
      }
    });
  }
}

if (typeof window !== 'undefined') {
  setTimeout(() => {
    AppSyncService.init();
  }, 2500);
}

export const AppSync = AppSyncService;
export default AppSyncService;
