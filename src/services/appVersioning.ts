import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';

export interface InstalledAppInfo {
  versionName: string | null;
  buildNumber: number | null;
}

let cachedNativeAppInfo: InstalledAppInfo | null = null;

/**
 * Reads Android's installed versionName and versionCode from native package metadata.
 * Local-storage markers are intentionally not trusted for native APKs because they can
 * be stale or written before the user confirms Android's package installer.
 */
export async function getInstalledAppInfo(): Promise<InstalledAppInfo> {
  if (!Capacitor.isNativePlatform()) {
    return { versionName: null, buildNumber: null };
  }

  try {
    const appInfo = await App.getInfo();
    const parsedBuild = Number.parseInt(appInfo.build, 10);
    const resolved: InstalledAppInfo = {
      versionName: appInfo.version ? String(appInfo.version).replace(/^v/i, '').trim() : null,
      buildNumber: Number.isSafeInteger(parsedBuild) && parsedBuild > 0 ? parsedBuild : null
    };
    cachedNativeAppInfo = resolved;
    return resolved;
  } catch (error) {
    console.warn('[AppVersioning] Could not read installed Android App.getInfo():', error);
    return cachedNativeAppInfo || { versionName: null, buildNumber: null };
  }
}

export function getCachedNativeAppInfo(): InstalledAppInfo | null {
  return cachedNativeAppInfo;
}

/**
 * Reads Android's installed versionCode from the native package metadata.
 */
export async function getInstalledBuildNumber(): Promise<number | null> {
  const info = await getInstalledAppInfo();
  return info.buildNumber;
}
