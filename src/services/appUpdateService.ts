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

export const PUBLISHED_DOMAIN_URL = 'https://qurankrim20.netlify.app';
export const FALLBACK_DOMAIN_URL = 'https://qurankrim20.netlify.app';
export const GITHUB_RAW_VERSION_URL = 'https://raw.githubusercontent.com/azamfahd/qurankrim20/main/public/version.json';

export interface AppVersionInfo {
  version: string;
  versionCode?: number;
  releaseDate?: string;
  updateType?: 'hot' | 'apk' | 'both' | 'smart';
  title?: string;
  releaseNotes?: string;
  features?: string[];
  updateUrl?: string;
  downloadUrl?: string;
  apkSize?: string;
  sizeFormatted?: string;
  timestamp?: number;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  isHotUpdate: boolean;
  isApkUpdate: boolean;
  currentVersion: string;
  currentBuildNumber: number | null;
  remoteVersion: string;
  details: AppVersionInfo | null;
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
   * Fetch latest version info checking Netlify version.json first (cache: 'no-store' + cache busting),
   * then GitHub raw public/version.json, with Supabase system_config as secondary metadata.
   */
  public static async fetchLatestVersionInfo(): Promise<{ info: AppVersionInfo | null; source: string }> {
    const cacheBuster = `t=${Date.now()}`;
    let jsonVersionInfo: AppVersionInfo | null = null;
    let resolvedSource = 'none';

    const endpoints = Capacitor.isNativePlatform()
      ? this.VERSION_ENDPOINTS
      : [...this.VERSION_ENDPOINTS, '/version.json'];

    for (const endpoint of endpoints) {
      try {
        const url = endpoint.includes('?') ? `${endpoint}&${cacheBuster}` : `${endpoint}?${cacheBuster}`;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 4500);
        const res = await fetch(url, {
          cache: 'no-store',
          headers: { 'Cache-Control': 'no-cache, no-store', 'Pragma': 'no-cache' },
          signal: controller.signal
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          const contentType = (res.headers.get('content-type') || '').toLowerCase();
          if (contentType.includes('text/html')) {
            continue;
          }
          const data: any = await res.json();
          if (data && data.version) {
            const downloadUrl = this.sanitizeDownloadUrl(data.downloadUrl || data.updateUrl || GITHUB_RELEASE_APK_URL);
            const updateUrl = this.sanitizeDownloadUrl(data.updateUrl || data.downloadUrl || GITHUB_RELEASE_APK_URL);
            jsonVersionInfo = {
              version: String(data.version).replace(/^v/i, '').trim(),
              versionCode: Number(data.versionCode) > 0 ? Number(data.versionCode) : undefined,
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
              apkSize: data.apkSize || data.sizeFormatted || 'APK رسمي',
              sizeFormatted: data.sizeFormatted || data.apkSize || 'APK رسمي • تحميل وتثبيت مباشر',
              timestamp: data.timestamp || Date.now()
            };
            resolvedSource = endpoint;
            break;
          }
        }
      } catch {
        // Try next endpoint silently
      }
    }

    // Secondary metadata check from Supabase (only if newer than JSON or JSON unreachable)
    let supabaseVersionInfo: AppVersionInfo | null = null;
    try {
      const remoteConfig = await AdminService.getVersionConfig();
      if (remoteConfig && remoteConfig.latestVersion) {
        const cleanRemoteVer = String(remoteConfig.latestVersion).replace(/^v/i, '').trim();
        const safeApkUrl = this.sanitizeDownloadUrl(remoteConfig.apkDownloadUrl || GITHUB_RELEASE_APK_URL);
        supabaseVersionInfo = {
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
          apkSize: 'APK رسمي',
          sizeFormatted: 'تحميل مباشر عبر GitHub Release',
          timestamp: remoteConfig.updatedAt ? new Date(remoteConfig.updatedAt).getTime() : Date.now()
        };
      }
    } catch (e) {
      console.warn('Supabase version check note:', e);
    }

    if (jsonVersionInfo && supabaseVersionInfo) {
      if (this.isNewer(jsonVersionInfo.version, supabaseVersionInfo.version)) {
        return {
          info: {
            ...jsonVersionInfo,
            ...supabaseVersionInfo,
            versionCode: supabaseVersionInfo.versionCode ?? jsonVersionInfo.versionCode,
            updateUrl: supabaseVersionInfo.updateUrl || jsonVersionInfo.updateUrl,
            downloadUrl: supabaseVersionInfo.downloadUrl || jsonVersionInfo.downloadUrl
          },
          source: `${resolvedSource}+supabase`
        };
      }
      return { info: jsonVersionInfo, source: resolvedSource };
    }

    if (jsonVersionInfo) {
      return { info: jsonVersionInfo, source: resolvedSource };
    }

    if (supabaseVersionInfo) {
      return { info: supabaseVersionInfo, source: 'supabase_system_config' };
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
        isApkUpdate: false,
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

    const lastInstalledTimestamp = parseInt(localStorage.getItem('anis_last_update_ts') || '0', 10);
    const hasNewerTimestamp = !isNative &&
      Boolean(remoteInfo.timestamp) &&
      Number(remoteInfo.timestamp) > lastInstalledTimestamp &&
      lastInstalledTimestamp > 0;

    const hasUpdate = hasNewerVersion || hasNewerBuild || Boolean(hasNewerTimestamp);
    const updateType = remoteInfo.updateType || 'smart';

    return {
      hasUpdate,
      isHotUpdate: !isNative && updateType !== 'apk',
      isApkUpdate: isNative || Boolean(remoteInfo.updateUrl || remoteInfo.downloadUrl),
      currentVersion: currentVer,
      currentBuildNumber,
      remoteVersion: remoteInfo.version,
      details: remoteInfo
    };
  }

  /**
   * Performs Live In-App Hot Update (Over The Air) on Web/PWA only:
   * Synchronizes assets, clears outdated caches (preserving downloaded Quran & audio),
   * fetches the latest app bundle directly from https://qurankrim20.netlify.app.
   */
  public static async applyInAppHotUpdate(
    onProgress?: (progress: number, statusText: string) => void
  ): Promise<boolean> {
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

  /**
   * Direct APK Download linked to GitHub Release (requires Android user confirmation after download).
   */
  public static downloadApk(customUrl?: string): void {
    const targetUrl = this.sanitizeDownloadUrl(customUrl || GITHUB_RELEASE_APK_URL);
    try {
      void openExternalApkUrl(targetUrl);
    } catch {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }

  /**
   * Reload the application cleanly to apply hot updates
   */
  public static reloadApp(): void {
    try {
      sessionStorage.setItem('anis_update_applied', 'true');
      window.location.reload();
    } catch {
      window.location.href = window.location.origin;
    }
  }
}
