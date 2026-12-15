import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { CapacitorUpdater, type BundleInfo } from '@capgo/capacitor-updater';

export interface ActiveOtaBundleInfo {
  bundleId: string;
  bundleVersion: string | null;
  nativeVersion: string | null;
  isUsingOta: boolean;
}

export interface OtaDownloadStageResult {
  success: boolean;
  bundleId?: string;
  alreadyDownloaded?: boolean;
  error?: string;
}

type OtaProgressCallback = (progress: number, statusText: string) => void;

let bootNotified = false;
let inFlightOtaDownload: {
  version: string;
  promise: Promise<OtaDownloadStageResult>;
} | null = null;
let stagedOtaBundle: { version: string; bundleId: string } | null = null;
let lastOtaProgress: { version: string; progress: number; statusText: string } | null = null;
const progressSubscribers = new Set<OtaProgressCallback>();

function emitOtaProgress(version: string, progress: number, statusText: string): void {
  lastOtaProgress = { version, progress, statusText };
  progressSubscribers.forEach((cb) => {
    try {
      cb(progress, statusText);
    } catch {}
  });
}

export function subscribeToOtaProgress(cb: OtaProgressCallback): () => void {
  progressSubscribers.add(cb);
  return () => {
    progressSubscribers.delete(cb);
  };
}

export function getLastOtaProgress(version?: string): { version: string; progress: number; statusText: string } | null {
  if (!lastOtaProgress) return null;
  if (version && lastOtaProgress.version !== String(version).replace(/^v/i, '').trim()) {
    return null;
  }
  return lastOtaProgress;
}

export function isOtaDownloadInFlight(version?: string): boolean {
  if (!inFlightOtaDownload) return false;
  if (!version) return true;
  return inFlightOtaDownload.version === String(version).replace(/^v/i, '').trim();
}

/**
 * Checks whether the native @capgo/capacitor-updater plugin is compiled into this APK.
 */
export function isNativeOtaSupported(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('CapacitorUpdater');
  } catch {
    return false;
  }
}

/**
 * Must be called immediately on app startup BEFORE any network requests so
 * CapacitorUpdater knows the current bundle booted cleanly and will not roll back.
 */
export function notifyNativeOtaAppReady(): void {
  if (bootNotified || !isNativeOtaSupported()) return;
  bootNotified = true;
  CapacitorUpdater.notifyAppReady().catch((err) => {
    console.warn('[NativeOTA] notifyAppReady notice:', err);
  });
}

/**
 * Returns the currently active OTA bundle metadata (or builtin if running base APK assets).
 */
export async function getActiveOtaBundleInfo(): Promise<ActiveOtaBundleInfo> {
  if (!isNativeOtaSupported()) {
    return {
      bundleId: 'web',
      bundleVersion: null,
      nativeVersion: null,
      isUsingOta: false,
    };
  }

  try {
    const current = await CapacitorUpdater.current();
    const bundleId = current?.bundle?.id || 'builtin';
    const isUsingOta = bundleId !== 'builtin';
    const rawVer = current?.bundle?.version ? String(current.bundle.version).replace(/^v/i, '').trim() : null;
    const rawNative = current?.native ? String(current.native).replace(/^v/i, '').trim() : null;

    return {
      bundleId,
      bundleVersion: rawVer || null,
      nativeVersion: rawNative || null,
      isUsingOta,
    };
  } catch (err) {
    console.warn('[NativeOTA] Failed to read current bundle:', err);
    return {
      bundleId: 'builtin',
      bundleVersion: null,
      nativeVersion: null,
      isUsingOta: false,
    };
  }
}

export function getStagedOtaBundle(): { version: string; bundleId: string } | null {
  return stagedOtaBundle;
}

/**
 * Downloads a new web bundle zip inside the Capacitor APK and stages it with `next()`
 * so it activates automatically on next app background/restart OR immediately via `activateStagedOtaBundle()`.
 */
export async function downloadAndStageOtaUpdate(
  otaUrl: string,
  targetVersion: string,
  onProgress?: OtaProgressCallback,
  expectedChecksum?: string
): Promise<OtaDownloadStageResult> {
  if (!isNativeOtaSupported()) {
    return { success: false, error: 'CapacitorUpdater plugin is not available in this APK build.' };
  }

  const cleanVersion = String(targetVersion || '').replace(/^v/i, '').trim();
  if (!otaUrl || !cleanVersion) {
    return { success: false, error: 'Missing OTA bundle URL or target version.' };
  }

  if (stagedOtaBundle && stagedOtaBundle.version === cleanVersion) {
    onProgress?.(100, 'التحديث جاهز للتفعيل الفوري!');
    return { success: true, bundleId: stagedOtaBundle.bundleId, alreadyDownloaded: true };
  }

  if (onProgress) {
    progressSubscribers.add(onProgress);
  }

  if (inFlightOtaDownload && inFlightOtaDownload.version === cleanVersion) {
    if (onProgress && lastOtaProgress && lastOtaProgress.version === cleanVersion) {
      onProgress(lastOtaProgress.progress, lastOtaProgress.statusText);
    } else {
      onProgress?.(20, 'جاري استكمال تنزيل حزمة التحديث بالخلفية...');
    }
    try {
      return await inFlightOtaDownload.promise;
    } finally {
      if (onProgress) {
        progressSubscribers.delete(onProgress);
      }
    }
  }

  const runDownload = async (): Promise<OtaDownloadStageResult> => {
    let downloadListener: PluginListenerHandle | null = null;
    try {
      emitOtaProgress(cleanVersion, 8, 'فحص الحزم المحلية وتحضير التحديث الفوري...');

      // Reuse already-downloaded bundle for this exact version if present
      try {
        const { bundles } = await CapacitorUpdater.list();
        const existing = bundles.find(
          (b: BundleInfo) =>
            String(b.version || '').replace(/^v/i, '').trim() === cleanVersion &&
            (b.status === 'success' || b.status === 'pending')
        );
        if (existing && existing.id && existing.id !== 'builtin') {
          await CapacitorUpdater.next({ id: existing.id });
          stagedOtaBundle = { version: cleanVersion, bundleId: existing.id };
          emitOtaProgress(cleanVersion, 100, 'تم تجهيز التحديث بنجاح! اضغط للتفعيل الآن.');
          return { success: true, bundleId: existing.id, alreadyDownloaded: true };
        }
      } catch {}

      emitOtaProgress(cleanVersion, 15, `جاري تنزيل حزمة التحديث (v${cleanVersion}) داخل التطبيق...`);

      downloadListener = await CapacitorUpdater.addListener('download', (event) => {
        const pct = Math.max(15, Math.min(94, Math.round(15 + (event.percent || 0) * 0.79)));
        emitOtaProgress(cleanVersion, pct, `جاري تحميل الميزات الجديدة (${Math.round(event.percent || 0)}%)...`);
      });

      const NETLIFY_OTA_MIRROR = 'https://qurankrim20.netlify.app/ota-bundle.zip';
      const candidateUrls = Array.from(
        new Set([
          otaUrl,
          otaUrl.includes('?') ? `${otaUrl}&v=${encodeURIComponent(cleanVersion)}` : `${otaUrl}?v=${encodeURIComponent(cleanVersion)}`,
          NETLIFY_OTA_MIRROR
        ])
      );

      const rawChecksum = typeof expectedChecksum === 'string' ? expectedChecksum.trim().toLowerCase() : '';
      const cleanChecksum = /^[0-9a-f]{64}$/.test(rawChecksum) ? rawChecksum : undefined;

      let downloaded: BundleInfo | null = null;
      let lastDownloadErr: any = null;
      for (const candidateUrl of candidateUrls) {
        try {
          downloaded = await CapacitorUpdater.download({
            url: candidateUrl,
            version: cleanVersion,
            ...(cleanChecksum ? { checksum: cleanChecksum } : {}),
          });
          if (downloaded?.id && downloaded.status !== 'error') {
            break;
          }
        } catch (err) {
          lastDownloadErr = err;
        }
      }

      if (!downloaded?.id || downloaded.status === 'error') {
        const reason = lastDownloadErr?.message ? ` (${lastDownloadErr.message})` : '';
        return { success: false, error: `تعذر تنزيل أو فك ضغط حزمة التحديث الهوائي${reason}.` };
      }

      emitOtaProgress(cleanVersion, 96, 'تجهيز الحزمة للتفعيل الآمن...');
      await CapacitorUpdater.next({ id: downloaded.id });
      stagedOtaBundle = { version: cleanVersion, bundleId: downloaded.id };

      emitOtaProgress(cleanVersion, 100, 'اكتمل تنزيل التحديث بنجاح! جاهز للتفعيل الفوري.');
      return { success: true, bundleId: downloaded.id, alreadyDownloaded: false };
    } catch (error: any) {
      console.warn('[NativeOTA] Download/stage failed:', error);
      return {
        success: false,
        error: error?.message || 'تعذر تنزيل التحديث الهوائي الآن.',
      };
    } finally {
      if (downloadListener) {
        downloadListener.remove().catch(() => {});
      }
    }
  };

  const promise = runDownload().finally(() => {
    if (inFlightOtaDownload?.promise === promise) {
      inFlightOtaDownload = null;
    }
  });

  inFlightOtaDownload = { version: cleanVersion, promise };
  try {
    return await promise;
  } finally {
    if (onProgress) {
      progressSubscribers.delete(onProgress);
    }
  }
}

/**
 * Immediately switches the Capacitor WebView to the staged OTA bundle and reloads the UI.
 */
export async function activateStagedOtaBundle(bundleId?: string): Promise<boolean> {
  if (!isNativeOtaSupported()) return false;

  const targetId = bundleId || stagedOtaBundle?.bundleId;
  try {
    if (targetId) {
      await CapacitorUpdater.set({ id: targetId });
      return true;
    }
    await CapacitorUpdater.reload();
    return true;
  } catch (err) {
    console.warn('[NativeOTA] Activation failed, falling back to reload:', err);
    try {
      await CapacitorUpdater.reload();
      return true;
    } catch {
      return false;
    }
  }
}
