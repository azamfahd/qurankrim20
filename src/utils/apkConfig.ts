// Centralized configuration and helpers for external APK downloading
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';

export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.1.42';

export const GITHUB_RELEASE_APK_URL = 'https://github.com/azamfahd/qurankrim20/releases/download/latest/app-release.apk';
export const NETLIFY_MIRROR_APK_URL = 'https://qurankrim20.netlify.app/app-release.apk';

const DEFAULT_FALLBACK_APK_URL = GITHUB_RELEASE_APK_URL;

/**
 * Opens an external APK download URL reliably on both Capacitor Android and web browsers.
 */
export async function openExternalApkUrl(targetUrl: string): Promise<void> {
  const safeUrl = (targetUrl && targetUrl.trim().length > 0) ? targetUrl.trim() : DEFAULT_FALLBACK_APK_URL;

  if (Capacitor.isNativePlatform()) {
    try {
      await Browser.open({ url: safeUrl });
      return;
    } catch {
      // Fallback to system browser if Capacitor Browser plugin fails
    }
    window.open(safeUrl, '_system', 'noopener,noreferrer');
    return;
  }

  const a = document.createElement('a');
  a.href = safeUrl;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Gets the configured APK download URL.
 * Priority order:
 * 1. Saved custom URL in localStorage ('anis_custom_apk_url')
 * 2. Environment variable VITE_APK_DOWNLOAD_URL (e.g., set in Netlify dashboard)
 * 3. Official GitHub Releases Latest APK download URL
 */
export function getApkDownloadUrl(): string {
  if (typeof window !== 'undefined') {
    const customUrl = localStorage.getItem('anis_custom_apk_url');
    if (customUrl && customUrl.trim().length > 0 && !customUrl.includes('quramkrim20.netlify.app')) {
      return customUrl.trim();
    }
  }

  const envUrl = import.meta.env.VITE_APK_DOWNLOAD_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim().length > 0) {
    return envUrl.trim();
  }

  return DEFAULT_FALLBACK_APK_URL;
}

/**
 * Sets a custom external APK download URL (e.g. from GitHub Releases, Netlify CDN, etc.)
 */
export function setCustomApkUrl(url: string): void {
  if (typeof window !== 'undefined') {
    if (url && url.trim().length > 0) {
      localStorage.setItem('anis_custom_apk_url', url.trim());
    } else {
      localStorage.removeItem('anis_custom_apk_url');
    }
  }
}

export const ANDROID_APP_PACKAGE = 'com.anisalqulub.app';
export const APP_LINKS_OPEN_URL = 'https://qurankrim20.netlify.app/?open=app';

/**
 * Returns true only when running inside an Android web browser (never inside the native Capacitor APK).
 */
export function isAndroidBrowser(): boolean {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return false;
  return /android/i.test(window.navigator.userAgent || '');
}

/**
 * Attempts to open the installed Android app via verified Android App Links / Intent URI.
 * If the app is not installed on the device, stays on the web page and invokes onNotInstalled.
 */
export function openInstalledAndroidApp(onNotInstalled?: () => void): void {
  if (typeof window === 'undefined' || Capacitor.isNativePlatform()) return;

  const origin =
    window.location.origin && window.location.protocol.startsWith('http')
      ? window.location.origin.replace(/\/$/, '')
      : 'https://qurankrim20.netlify.app';
  const fallbackUrl = `${origin}/?app_not_installed=1`;

  if (isAndroidBrowser()) {
    let settled = false;
    const cleanup = () => {
      settled = true;
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('pagehide', cleanup);
    };
    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        cleanup();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('pagehide', cleanup);

    window.setTimeout(() => {
      if (!settled && document.visibilityState === 'visible') {
        cleanup();
        onNotInstalled?.();
      }
    }, 1800);

    const intentUrl = `intent://qurankrim20.netlify.app/?open=app#Intent;scheme=https;package=${ANDROID_APP_PACKAGE};S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end`;
    window.location.href = intentUrl;
    return;
  }

  window.open(APP_LINKS_OPEN_URL, '_blank', 'noopener,noreferrer');
}

/**
 * Triggers the download or opens the external link for the APK file.
 */
export function triggerApkDownload(
  onShowToast?: (message: string, type?: 'success' | 'info' | 'error') => void,
  version: string = APP_VERSION,
  overrideUrl?: string
): void {
  const apkUrl = (overrideUrl && overrideUrl.trim().length > 0) ? overrideUrl.trim() : getApkDownloadUrl();

  if (typeof window !== 'undefined') {
    if (apkUrl.startsWith('http://') || apkUrl.startsWith('https://')) {
      void openExternalApkUrl(apkUrl);
      if (onShowToast) {
        onShowToast(`تم فتح رابط تنزيل حزمة APK الرسمية (v${version}). بعد التنزيل أكّد التثبيت في Android.`, 'info');
      }
    } else {
      const link = document.createElement('a');
      link.href = apkUrl;
      link.download = `أنيس القلوب - القرآن الذكي ${version}.apk`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      if (onShowToast) {
        onShowToast(`جاري تنزيل ملف APK (v${version}). بعد التنزيل أكّد التثبيت في Android.`, 'info');
      }
    }
  }
}
