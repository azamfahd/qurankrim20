import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { getActiveOtaBundleInfo, isNativeOtaSupported } from './nativeOtaService';

export interface InstalledAppInfo {
  versionName: string | null;
  nativeVersionName: string | null;
  otaBundleVersion: string | null;
  isUsingOta: boolean;
  buildNumber: number | null;
}

let cachedNativeAppInfo: InstalledAppInfo | null = null;

/**
 * Compares two SemVer strings numerically. Returns true if candidate > base.
 */
function isSemverGreater(candidate: string, base: string): boolean {
  const cParts = candidate.replace(/^v/i, '').trim().split('.').map(n => parseInt(n, 10) || 0);
  const bParts = base.replace(/^v/i, '').trim().split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(cParts.length, bParts.length);
  for (let i = 0; i < len; i++) {
    const c = cParts[i] ?? 0;
    const b = bParts[i] ?? 0;
    if (c > b) return true;
    if (b > c) return false;
  }
  return false;
}

/**
 * Reads Android's installed versionName & versionCode via App.getInfo(), plus the
 * active OTA web bundle version via CapacitorUpdater.current() when OTA is active.
 */
export async function getInstalledAppInfo(): Promise<InstalledAppInfo> {
  if (!Capacitor.isNativePlatform()) {
    return {
      versionName: null,
      nativeVersionName: null,
      otaBundleVersion: null,
      isUsingOta: false,
      buildNumber: null
    };
  }

  try {
    const [appInfo, otaInfo] = await Promise.all([
      App.getInfo(),
      isNativeOtaSupported() ? getActiveOtaBundleInfo() : Promise.resolve(null)
    ]);

    const parsedBuild = Number.parseInt(appInfo.build, 10);
    const nativeVersionName = appInfo.version ? String(appInfo.version).replace(/^v/i, '').trim() : null;
    const otaBundleVersion = otaInfo?.isUsingOta && otaInfo.bundleVersion ? otaInfo.bundleVersion : null;

    // Effective active UI version: prefer OTA bundle version (or compiled __APP_VERSION__) when newer than native shell
    let effectiveVersion = nativeVersionName;
    if (otaBundleVersion && (!nativeVersionName || isSemverGreater(otaBundleVersion, nativeVersionName) || otaBundleVersion === nativeVersionName)) {
      effectiveVersion = otaBundleVersion;
    } else if (typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__) {
      const compiledVer = String(__APP_VERSION__).replace(/^v/i, '').trim();
      if (compiledVer && (!effectiveVersion || isSemverGreater(compiledVer, effectiveVersion))) {
        effectiveVersion = compiledVer;
      }
    }

    const resolved: InstalledAppInfo = {
      versionName: effectiveVersion,
      nativeVersionName,
      otaBundleVersion,
      isUsingOta: Boolean(otaInfo?.isUsingOta),
      buildNumber: Number.isSafeInteger(parsedBuild) && parsedBuild > 0 ? parsedBuild : null
    };
    cachedNativeAppInfo = resolved;
    return resolved;
  } catch (error) {
    console.warn('[AppVersioning] Could not read installed Android App.getInfo():', error);
    return cachedNativeAppInfo || {
      versionName: null,
      nativeVersionName: null,
      otaBundleVersion: null,
      isUsingOta: false,
      buildNumber: null
    };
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
