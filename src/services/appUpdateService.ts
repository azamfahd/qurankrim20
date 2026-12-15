/**
 * In-App Smart Update Service for Anis Al-Qulub
 * Directly connected to published deployment: https://qurankrim20.netlify.app
 * Synchronized with GitHub Releases, Netlify version.json, and Supabase database
 * for unified Web & Android APK updates.
 */

import { Capacitor } from '@capacitor/core';
import { AdminService } from './adminService';
import {
  getInstalledAppInfo,
  getCachedNativeAppInfo,
  InstalledAppInfo
} from './appVersioning';
import {
  GITHUB_RELEASE_APK_URL,
  openExternalApkUrl
} from '../utils/apkConfig';
import {
  isNativeOtaSupported,
  downloadAndStageOtaUpdate,
  activateStagedOtaBundle,
  getStagedOtaBundle
} from './nativeOtaService';

export const PUBLISHED_DOMAIN_URL = 'https://qurankrim20.netlify.app';
export const FALLBACK_DOMAIN_URL = 'https://qurankrim20.netlify.app';
export const GITHUB_RAW_VERSION_URL = 'https://raw.githubusercontent.com/azamfahd/qurankrim20/main/public/version.json';
export const NETLIFY_OTA_URL = `${PUBLISHED_DOMAIN_URL}/ota-bundle.zip`;
export const GITHUB_RELEASE_OTA_URL = 'https://github.com/azamfahd/qurankrim20/releases/download/latest/ota-bundle.zip';

export interface AppVersionInfo {
  version: string;
  versionCode?: number;
  minNativeVersionCode?: number;
  releaseDate?: string;
  updateType?: 'hot' | 'apk' | 'both' | 'smart';
  title?: string;
  releaseNotes?: string;
  features?: string[];
  updateUrl?: string;
  downloadUrl?: string;
  otaUrl?: string;
  otaMirrorUrl?: string;
  otaSizeFormatted?: string;
  apkSha256?: string;
  otaSha256?: string;
  apkSize?: string;
  sizeFormatted?: string;
  timestamp?: number;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  isHotUpdate: boolean;
  isNativeOta?: boolean;
  isApkUpdate: boolean;
  requiresFullApk?: boolean;
  currentVersion: string;
  currentBuildNumber: number | null;
  remoteVersion: string;
  details: AppVersionInfo | null;
}

export type ApkDownloadStatus =
  | 'idle'
  | 'downloading'
  | 'ready'
  | 'permission_required'
  | 'installing'
  | 'error'
  | 'cancelled';

export interface ApkDownloadState {
  status: ApkDownloadStatus;
  url: string;
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  error?: string;
  canInstall?: boolean;
}

interface NativeApkUpdaterBridge {
  isAvailable?: () => boolean;
  startDownload: (url: string, autoInstall: boolean) => void;
  startDownloadVerified?: (url: string, autoInstall: boolean, expectedSha256: string) => void;
  cancelDownload: () => void;
  installApk: () => void;
  canRequestPackageInstalls: () => boolean;
  openInstallPermissionSettings: () => void;
  getStateJson: () => string;
}

export class AppUpdateService {
  private static readonly VERSION_ENDPOINTS = [
    `${PUBLISHED_DOMAIN_URL}/version.json`,
    GITHUB_RAW_VERSION_URL
  ];

  private static sanitizeDownloadUrl(candidate?: string): string {
    if (!candidate || typeof candidate !== 'string') return GITHUB_RELEASE_APK_URL;
    const trimmed = candidate.trim();
    if (!trimmed) return GITHUB_RELEASE_APK_URL;
    if (trimmed.includes('quramkrim20.netlify.app')) {
      return trimmed.replace(/quramkrim20\.netlify\.app/g, 'qurankrim20.netlify.app');
    }
    return trimmed;
  }

  /**
   * Synchronous best-known current application version (for initial render before async App.getInfo resolves).
   */
  public static getCurrentVersion(): string {
    if (Capacitor.isNativePlatform()) {
      const nativeInfo = getCachedNativeAppInfo();
      if (nativeInfo?.versionName) {
        return nativeInfo.versionName;
      }
    } else if (typeof localStorage !== 'undefined') {
      const localHotVersion = localStorage.getItem('anis_hot_updated_version');
      if (localHotVersion) {
        return localHotVersion.replace(/^v/i, '').trim();
      }
    }
    if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) {
      return String(__APP_VERSION__).replace(/^v/i, '').trim();
    }
    return '1.1.42';
  }

  /**
   * Asynchronous version & build metadata lookup reading native Android App.getInfo() directly.
   */
  public static async getCurrentAppMetadata(): Promise<{
    version: string;
    buildNumber: number | null;
    nativeInfo: InstalledAppInfo;
  }> {
    const nativeInfo = await getInstalledAppInfo();
    const version = (Capacitor.isNativePlatform() && nativeInfo.versionName)
      ? nativeInfo.versionName
      : this.getCurrentVersion();

    return {
      version,
      buildNumber: nativeInfo.buildNumber,
      nativeInfo
    };
  }

  /**
   * Check if a remote version is strictly newer than local version (SemVer numeric comparison).
   */
  public static isNewer(local: string, remote: string): boolean {
    if (!local || !remote) return false;
    const cleanLocal = local.replace(/^v/i, '').trim();
    const cleanRemote = remote.replace(/^v/i, '').trim();
    if (cleanLocal === cleanRemote) return false;

    const lParts = cleanLocal.split('.').map(n => parseInt(n, 10) || 0);
    const rParts = cleanRemote.split('.').map(n => parseInt(n, 10) || 0);
    const maxLen = Math.max(lParts.length, rParts.length);

    for (let i = 0; i < maxLen; i++) {
      const l = lParts[i] ?? 0;
      const r = rParts[i] ?? 0;
      if (r > l) return true;
      if (l > r) return false;
    }
    return false;
  }

  /**
   * Fetch latest version info from both Netlify domain and GitHub raw public/version.json in parallel,
   * selecting whichever source has the newest version (or Netlify first on equal version),
   * with Supabase system_config as secondary fallback metadata.
   */
  public static async fetchLatestVersionInfo(): Promise<{ info: AppVersionInfo | null; source: string }> {
    const cacheBuster = `t=${Date.now()}`;

    const endpoints = Capacitor.isNativePlatform()
      ? this.VERSION_ENDPOINTS
      : ['/version.json', `${PUBLISHED_DOMAIN_URL}/version.json`];

    const parseVersionPayload = (data: any): AppVersionInfo => {
      const downloadUrl = this.sanitizeDownloadUrl(data.downloadUrl || data.updateUrl || GITHUB_RELEASE_APK_URL);
      const updateUrl = this.sanitizeDownloadUrl(data.updateUrl || data.downloadUrl || GITHUB_RELEASE_APK_URL);
      const otaUrl = data.otaUrl ? this.sanitizeDownloadUrl(data.otaUrl) : undefined;
      const otaMirrorUrl = data.otaMirrorUrl ? this.sanitizeDownloadUrl(data.otaMirrorUrl) : undefined;
      return {
        version: String(data.version).replace(/^v/i, '').trim(),
        versionCode: Number(data.versionCode) > 0 ? Number(data.versionCode) : undefined,
        minNativeVersionCode: Number(data.minNativeVersionCode) > 0 ? Number(data.minNativeVersionCode) : undefined,
        releaseDate: data.releaseDate || (data.apkUpdated ? String(data.apkUpdated).split('T')[0] : new Date().toISOString().split('T')[0]),
        updateType: data.updateType || 'smart',
        title: data.title || `تحديث جديد متاح (v${data.version})`,
        releaseNotes: data.releaseNotes || 'تحديث جديد يتضمن تحسينات للأداء واستقرار التنبيهات والأذكار.',
        features: Array.isArray(data.features) && data.features.length > 0
          ? data.features
          : [
              'مزامنة فورية ودائمة بين التطبيق والموقع الرسمي',
              'تحسين استقرار تنبيهات الأذكار والأذان للعمل بدقة',
              'تسريع التصفح والاستجابة الفورية للمصحف الشريف'
            ],
        updateUrl,
        downloadUrl,
        otaUrl,
        otaMirrorUrl,
        otaSizeFormatted: data.otaSizeFormatted || undefined,
        apkSha256: typeof data.apkSha256 === 'string' ? data.apkSha256.trim().toLowerCase() : undefined,
        otaSha256: typeof data.otaSha256 === 'string' ? data.otaSha256.trim().toLowerCase() : undefined,
        apkSize: data.apkSize || data.sizeFormatted || 'APK رسمي',
        sizeFormatted: data.sizeFormatted || data.apkSize || 'APK رسمي • تحميل وتثبيت مباشر',
        timestamp: data.timestamp || Date.now()
      };
    };

    const settled = await Promise.allSettled(
      endpoints.map(async (endpoint, priorityIndex) => {
        const url = endpoint.includes('?') ? `${endpoint}&${cacheBuster}` : `${endpoint}?${cacheBuster}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4500);
        try {
          const res = await fetch(url, {
            cache: 'no-store',
            signal: controller.signal
          });
          if (!res.ok) return null;
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType.includes('text/html')) return null;
          const data: any = await res.json();
          if (!data || !data.version) return null;
          return {
            info: parseVersionPayload(data),
            source: endpoint,
            priorityIndex
          };
        } finally {
          clearTimeout(timeoutId);
        }
      })
    );

    const candidates = settled
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter((v): v is { info: AppVersionInfo; source: string; priorityIndex: number } => v !== null);

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (this.isNewer(a.info.version, b.info.version)) return 1;
        if (this.isNewer(b.info.version, a.info.version)) return -1;
        const codeA = Number(a.info.versionCode) || 0;
        const codeB = Number(b.info.versionCode) || 0;
        if (codeA !== codeB) return codeB - codeA;
        return a.priorityIndex - b.priorityIndex;
      });
      return { info: candidates[0].info, source: candidates[0].source };
    }

    // Fallback metadata check from Supabase only when remote version.json endpoints were unreachable
    try {
      const remoteConfig = await AdminService.getVersionConfig();
      if (remoteConfig && remoteConfig.latestVersion) {
        const cleanRemoteVer = String(remoteConfig.latestVersion).replace(/^v/i, '').trim();
        const safeApkUrl = this.sanitizeDownloadUrl(remoteConfig.apkDownloadUrl || GITHUB_RELEASE_APK_URL);
        const supabaseVersionInfo: AppVersionInfo = {
          version: cleanRemoteVer,
          versionCode: Number(remoteConfig.versionCode) > 0 ? Number(remoteConfig.versionCode) : undefined,
          releaseDate: remoteConfig.updatedAt ? remoteConfig.updatedAt.split('T')[0] : new Date().toISOString().split('T')[0],
          updateType: remoteConfig.forceUpdate ? 'both' : 'smart',
          title: `تحديث متوفر من إدارة التطبيق (v${cleanRemoteVer})`,
          releaseNotes: remoteConfig.releaseNotes || 'تحديث دوري من إدارة التطبيق يتضمن تحسينات ومميزات جديدة.',
          features: [
            'تحديث فوري لجميع أقسام التطبيق بدون فقدان أي بيانات سابقة',
            'مزامنة مباشرة مع الخادم الرسمي (qurankrim20.netlify.app)',
            'استقرار عالي في الأداء ودقة متناهية للبوصلة والتنبيهات'
          ],
          updateUrl: safeApkUrl,
          downloadUrl: safeApkUrl,
          otaUrl: NETLIFY_OTA_URL,
          otaMirrorUrl: GITHUB_RELEASE_OTA_URL,
          apkSize: 'APK رسمي',
          sizeFormatted: 'تحميل مباشر عبر GitHub Release',
          timestamp: remoteConfig.updatedAt ? new Date(remoteConfig.updatedAt).getTime() : Date.now()
        };
        return { info: supabaseVersionInfo, source: 'supabase_system_config' };
      }
    } catch (e) {
      console.warn('Supabase version check note:', e);
    }

    return { info: null, source: 'none' };
  }

  /**
   * Complete check comparing real installed versionName & versionCode with remote version.json.
   */
  public static async checkForUpdates(): Promise<UpdateCheckResult> {
    const { version: currentVer, buildNumber: currentBuildNumber } = await this.getCurrentAppMetadata();
    const { info: remoteInfo } = await this.fetchLatestVersionInfo();

    if (!remoteInfo || !remoteInfo.version) {
      return {
        hasUpdate: false,
        isHotUpdate: false,
        isNativeOta: false,
        isApkUpdate: false,
        requiresFullApk: false,
        currentVersion: currentVer,
        currentBuildNumber,
        remoteVersion: currentVer,
        details: null
      };
    }

    const isNative = Capacitor.isNativePlatform();
    const hasNewerVersion = this.isNewer(currentVer, remoteInfo.version);
    const remoteBuildNumber = Number(remoteInfo.versionCode);
    const hasNewerBuild = currentBuildNumber !== null &&
      Number.isSafeInteger(remoteBuildNumber) &&
      remoteBuildNumber > currentBuildNumber;

    const minNativeCode = Number(remoteInfo.minNativeVersionCode);
    const hasMinNativeConstraint = Number.isSafeInteger(minNativeCode) && minNativeCode > 0;
    const nativeSupportsOtaPlugin = isNativeOtaSupported();
    const hasOtaPackage = Boolean(remoteInfo.otaUrl);
    const hasValidOtaChecksum =
      typeof remoteInfo.otaSha256 === 'string' &&
      /^[0-9a-f]{64}$/i.test(remoteInfo.otaSha256.trim());
    const isNativeShellCompatibleForOta = currentBuildNumber !== null && (
      !hasMinNativeConstraint || currentBuildNumber >= minNativeCode
    );

    const updateType = remoteInfo.updateType || 'smart';

    if (isNative) {
      const canUseNativeOta =
        nativeSupportsOtaPlugin &&
        hasOtaPackage &&
        hasValidOtaChecksum &&
        isNativeShellCompatibleForOta;

      // Full APK is required if minNativeVersionCode is unmet, OTA isn't available for this release, or updateType is 'apk'
      const requiresFullApk =
        (hasMinNativeConstraint && currentBuildNumber !== null && currentBuildNumber < minNativeCode) ||
        (updateType === 'apk' && (hasNewerVersion || hasNewerBuild)) ||
        (!canUseNativeOta && (hasNewerVersion || hasNewerBuild));

      const isNativeOta =
        !requiresFullApk &&
        hasNewerVersion &&
        canUseNativeOta;

      const hasUpdate = requiresFullApk || isNativeOta;

      return {
        hasUpdate,
        isHotUpdate: isNativeOta,
        isNativeOta,
        isApkUpdate: requiresFullApk || isNativeOta,
        requiresFullApk,
        currentVersion: currentVer,
        currentBuildNumber,
        remoteVersion: remoteInfo.version,
        details: remoteInfo
      };
    }

    const lastInstalledTimestamp = parseInt(localStorage.getItem('anis_last_update_ts') || '0', 10);
    const hasNewerTimestamp = Boolean(remoteInfo.timestamp) &&
      Number(remoteInfo.timestamp) > lastInstalledTimestamp &&
      lastInstalledTimestamp > 0;

    const hasUpdate = hasNewerVersion || hasNewerBuild || Boolean(hasNewerTimestamp);

    return {
      hasUpdate,
      isHotUpdate: updateType !== 'apk',
      isNativeOta: false,
      isApkUpdate: Boolean(remoteInfo.updateUrl || remoteInfo.downloadUrl),
      requiresFullApk: false,
      currentVersion: currentVer,
      currentBuildNumber,
      remoteVersion: remoteInfo.version,
      details: remoteInfo
    };
  }

  /**
   * Performs Live In-App Hot Update (Native OTA zip inside Android APK via CapacitorUpdater,
   * or Web/PWA cache sync on browsers).
   */
  public static async applyInAppHotUpdate(
    onProgress?: (progress: number, statusText: string) => void,
    targetDetails?: AppVersionInfo | null
  ): Promise<boolean> {
    if (Capacitor.isNativePlatform() && isNativeOtaSupported()) {
      const resolvedInfo = targetDetails || (await this.fetchLatestVersionInfo()).info;
      const otaUrl = resolvedInfo?.otaUrl || NETLIFY_OTA_URL;
      const otaMirrorUrl = resolvedInfo?.otaMirrorUrl || GITHUB_RELEASE_OTA_URL;
      const targetVersion = resolvedInfo?.version || this.getCurrentVersion();
      const result = await downloadAndStageOtaUpdate(
        otaUrl,
        targetVersion,
        onProgress,
        resolvedInfo?.otaSha256,
        otaMirrorUrl
      );
      if (result.success) {
        window.dispatchEvent(new CustomEvent('app-update-completed', { detail: { version: targetVersion, nativeOta: true } }));
        return true;
      }
      return false;
    }

    try {
      onProgress?.(15, 'الاتصال بخادم التحديثات الرسمي (qurankrim20.netlify.app)...');

      const domainsToTry = [PUBLISHED_DOMAIN_URL];
      for (const domain of domainsToTry) {
        try {
          const manifestController = new AbortController();
          const manifestTimeout = setTimeout(() => manifestController.abort(), 4000);
          const manifestRes = await fetch(`${domain}/build-assets.json?t=${Date.now()}`, {
            cache: 'no-store',
            signal: manifestController.signal
          });
          clearTimeout(manifestTimeout);
          if (manifestRes.ok) {
            const assets = await manifestRes.json();
            if (Array.isArray(assets) && assets.length > 0) {
              onProgress?.(40, 'تحديث الموارد البرمجية وحزم الميزات...');
              const criticalAssets = assets.filter(a => typeof a === 'string' && (a.endsWith('.js') || a.endsWith('.css'))).slice(0, 15);
              let loaded = 0;
              await Promise.allSettled(
                criticalAssets.map(async (assetUrl) => {
                  try {
                    const resolvedUrl = assetUrl.startsWith('http') ? assetUrl : `${domain}${assetUrl.startsWith('/') ? '' : '/'}${assetUrl}`;
                    const assetController = new AbortController();
                    const assetTimeout = setTimeout(() => assetController.abort(), 4000);
                    await fetch(resolvedUrl, { cache: 'no-cache', signal: assetController.signal });
                    clearTimeout(assetTimeout);
                    loaded++;
                    const pct = 40 + Math.floor((loaded / criticalAssets.length) * 35);
                    onProgress?.(pct, `تحديث الملفات البرمجية (${loaded}/${criticalAssets.length})...`);
                  } catch {}
                })
              );
              break;
            }
          }
        } catch {
          // Try next domain
        }
      }

      onProgress?.(75, 'تحديث ذاكرة التطبيق السريعة وتنظيف النسخ السابقة...');

      if ('caches' in window) {
        try {
          const cacheKeys = await caches.keys();
          for (const key of cacheKeys) {
            if (!key.includes('quran_audio') && !key.includes('mushaf_offline') && !key.includes('permanent')) {
              await caches.delete(key);
            }
          }
        } catch {}
      }

      try {
        await fetch('/index.html', { cache: 'reload' }).catch(() => {});
        await fetch('/', { cache: 'reload' }).catch(() => {});
      } catch {}

      if ('serviceWorker' in navigator) {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          if (reg) {
            await reg.update().catch(() => {});
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
          }
        } catch {}
      }

      const { info: remoteInfo } = await this.fetchLatestVersionInfo();
      if (remoteInfo?.version) {
        localStorage.setItem('anis_hot_updated_version', remoteInfo.version);
        if (remoteInfo.timestamp) {
          localStorage.setItem('anis_last_update_ts', remoteInfo.timestamp.toString());
        }
        window.dispatchEvent(new CustomEvent('app-update-completed', { detail: { version: remoteInfo.version } }));
      }

      onProgress?.(100, 'اكتمل التحديث بنجاح! جاري التفعيل...');
      return true;
    } catch (err) {
      console.error('Error applying hot update:', err);
      return false;
    }
  }

  private static getNativeApkBridge(): NativeApkUpdaterBridge | null {
    if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) return null;
    const bridge = (window as any).AnisApkUpdater as NativeApkUpdaterBridge | undefined;
    if (!bridge || typeof bridge.startDownload !== 'function') return null;
    return bridge;
  }

  /**
   * Returns true when running inside an APK that supports native in-app background download & installer prompt.
   */
  public static isInAppApkInstallerSupported(): boolean {
    return this.getNativeApkBridge() !== null;
  }

  public static getInAppApkDownloadState(): ApkDownloadState {
    const bridge = this.getNativeApkBridge();
    if (!bridge) {
      return { status: 'idle', url: '', loadedBytes: 0, totalBytes: 0, percent: 0 };
    }
    try {
      const parsed = JSON.parse(bridge.getStateJson() || '{}');
      return {
        status: parsed.status || 'idle',
        url: parsed.url || '',
        loadedBytes: Number(parsed.loadedBytes) || 0,
        totalBytes: Number(parsed.totalBytes) || 0,
        percent: Number(parsed.percent) || 0,
        error: parsed.error || undefined,
        canInstall: Boolean(parsed.canInstall)
      };
    } catch {
      return { status: 'idle', url: '', loadedBytes: 0, totalBytes: 0, percent: 0 };
    }
  }

  public static subscribeToApkDownloadProgress(listener: (state: ApkDownloadState) => void): () => void {
    if (typeof window === 'undefined') return () => {};
    const handler = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      if (detail && typeof detail === 'object') {
        listener({
          status: detail.status || 'idle',
          url: detail.url || '',
          loadedBytes: Number(detail.loadedBytes) || 0,
          totalBytes: Number(detail.totalBytes) || 0,
          percent: Number(detail.percent) || 0,
          error: detail.error || undefined,
          canInstall: Boolean(detail.canInstall)
        });
      }
    };
    window.addEventListener('anis_apk_download_progress', handler);
    return () => window.removeEventListener('anis_apk_download_progress', handler);
  }

  public static startInAppApkDownload(customUrl?: string, autoInstall = true, expectedSha256?: string): boolean {
    const bridge = this.getNativeApkBridge();
    const targetUrl = this.sanitizeDownloadUrl(customUrl || GITHUB_RELEASE_APK_URL);
    if (!bridge) return false;
    const cleanHash = typeof expectedSha256 === 'string' ? expectedSha256.trim().toLowerCase() : '';
    if (typeof bridge.startDownloadVerified === 'function' && /^[0-9a-f]{64}$/.test(cleanHash)) {
      bridge.startDownloadVerified(targetUrl, autoInstall, cleanHash);
    } else {
      bridge.startDownload(targetUrl, autoInstall);
    }
    return true;
  }

  public static cancelInAppApkDownload(): void {
    this.getNativeApkBridge()?.cancelDownload();
  }

  public static installDownloadedApk(): boolean {
    const bridge = this.getNativeApkBridge();
    if (!bridge) return false;
    bridge.installApk();
    return true;
  }

  public static openInstallPermissionSettings(): void {
    this.getNativeApkBridge()?.openInstallPermissionSettings();
  }

  /**
   * Direct APK Download: starts native in-app background downloader + installer when supported,
   * otherwise falls back to opening external download URL on older APKs or web browsers.
   */
  public static downloadApk(customUrl?: string, expectedSha256?: string): void {
    const targetUrl = this.sanitizeDownloadUrl(customUrl || GITHUB_RELEASE_APK_URL);
    if (this.startInAppApkDownload(targetUrl, true, expectedSha256)) {
      return;
    }
    try {
      void openExternalApkUrl(targetUrl);
    } catch {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }

  /**
   * Reload the application cleanly to apply hot / Native OTA updates immediately
   */
  public static reloadApp(): void {
    if (Capacitor.isNativePlatform() && isNativeOtaSupported()) {
      const staged = getStagedOtaBundle();
      if (staged?.bundleId) {
        void activateStagedOtaBundle(staged.bundleId);
        return;
      }
    }
    try {
      sessionStorage.setItem('anis_update_applied', 'true');
      window.location.reload();
    } catch {
      window.location.href = window.location.origin;
    }
  }
}
