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

const NETLIFY_OTA_PRIMARY = 'https://qurankrim20.netlify.app/ota-bundle.zip';
const GITHUB_OTA_FALLBACK = 'https://github.com/azamfahd/qurankrim20/releases/download/latest/ota-bundle.zip';

const STALL_INITIAL_MS = 25_000;
const STALL_BETWEEN_UPDATES_MS = 30_000;
const TOTAL_ATTEMPT_TIMEOUT_MS = 90_000;

let bootNotified = false;
let inFlightOtaDownload: {
  version: string;
  promise: Promise<OtaDownloadStageResult>;
  cancel: () => void;
} | null = null;
let stagedOtaBundle: { version: string; bundleId: string } | null = null;
let lastOtaProgress: { version: string; progress: number; statusText: string } | null = null;
let lastOtaError: { version: string; error: string } | null = null;
const progressSubscribers = new Set<OtaProgressCallback>();

function normalizeVersion(version?: string): string {
  return String(version || '').replace(/^v/i, '').trim();
}

function emitOtaProgress(version: string, progress: number, statusText: string): void {
  lastOtaProgress = { version, progress, statusText };
  progressSubscribers.forEach((cb) => {
    try {
      cb(progress, statusText);
    } catch {}
  });
}

function dispatchOtaFailedEvent(version: string, error: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('app-ota-failed', {
    detail: { version, error }
  }));
}

async function cleanupStaleBundlesForVersion(cleanVersion: string, includeDownloading = true): Promise<void> {
  if (!isNativeOtaSupported() || !cleanVersion) return;
  try {
    const { bundles } = await CapacitorUpdater.list();
    for (const bundle of bundles) {
      if (!bundle?.id || bundle.id === 'builtin') continue;
      const bVer = normalizeVersion(bundle.version);
      if (bVer !== cleanVersion) continue;
      if (bundle.status === 'error' || (includeDownloading && bundle.status === 'downloading')) {
        try {
          await CapacitorUpdater.delete({ id: bundle.id });
        } catch {}
      }
    }
  } catch {}
}

export function subscribeToOtaProgress(cb: OtaProgressCallback): () => void {
  progressSubscribers.add(cb);
  return () => {
    progressSubscribers.delete(cb);
  };
}

export function getLastOtaProgress(version?: string): { version: string; progress: number; statusText: string } | null {
  if (!lastOtaProgress) return null;
  if (version && lastOtaProgress.version !== normalizeVersion(version)) {
    return null;
  }
  return lastOtaProgress;
}

export function getLastOtaError(version?: string): { version: string; error: string } | null {
  if (!lastOtaError) return null;
  if (version && lastOtaError.version !== normalizeVersion(version)) {
    return null;
  }
  return lastOtaError;
}

export function isOtaDownloadInFlight(version?: string): boolean {
  if (!inFlightOtaDownload) return false;
  if (!version) return true;
  return inFlightOtaDownload.version === normalizeVersion(version);
}

/**
 * Cancels an active OTA download attempt so the user can switch immediately to full APK download
 * or dismiss without leaving WorkManager stalled in the background.
 */
export function abortOtaDownloadUi(version?: string): void {
  const cleanTarget = normalizeVersion(version);
  if (inFlightOtaDownload && (!cleanTarget || inFlightOtaDownload.version === cleanTarget)) {
    try {
      inFlightOtaDownload.cancel();
    } catch {}
    const versionToClean = inFlightOtaDownload.version;
    inFlightOtaDownload = null;
    void cleanupStaleBundlesForVersion(versionToClean, true);
  } else if (cleanTarget) {
    void cleanupStaleBundlesForVersion(cleanTarget, true);
  }
  lastOtaProgress = null;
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
    const rawVer = current?.bundle?.version ? normalizeVersion(current.bundle.version) : null;
    const rawNative = current?.native ? normalizeVersion(current.native) : null;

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

function buildOtaCandidateUrls(otaUrl: string, cleanVersion: string, mirrorUrl?: string): string[] {
  const versionParam = `v=${encodeURIComponent(cleanVersion)}`;
  const withVersion = (url: string) => (url.includes('?') ? `${url}&${versionParam}` : `${url}?${versionParam}`);

  const candidates: string[] = [
    withVersion(NETLIFY_OTA_PRIMARY)
  ];

  const cleanOtaUrl = typeof otaUrl === 'string' ? otaUrl.trim() : '';
  if (
    cleanOtaUrl &&
    !cleanOtaUrl.startsWith(NETLIFY_OTA_PRIMARY) &&
    !cleanOtaUrl.includes('github.com')
  ) {
    candidates.push(withVersion(cleanOtaUrl));
  }

  const cleanMirrorUrl = typeof mirrorUrl === 'string' ? mirrorUrl.trim() : '';
  if (cleanMirrorUrl) {
    candidates.push(cleanMirrorUrl);
  }

  candidates.push(GITHUB_OTA_FALLBACK);

  return Array.from(new Set(candidates.filter(Boolean)));
}

/**
 * Downloads a new web bundle zip inside the Capacitor APK and stages it with `next()`
 * so it activates automatically on next app background/restart OR immediately via `activateStagedOtaBundle()`.
 */
export async function downloadAndStageOtaUpdate(
  otaUrl: string,
  targetVersion: string,
  onProgress?: OtaProgressCallback,
  expectedChecksum?: string,
  mirrorUrl?: string
): Promise<OtaDownloadStageResult> {
  if (!isNativeOtaSupported()) {
    return { success: false, error: 'CapacitorUpdater plugin is not available in this APK build.' };
  }

  const cleanVersion = normalizeVersion(targetVersion);
  if (!otaUrl || !cleanVersion) {
    return { success: false, error: 'Missing OTA bundle URL or target version.' };
  }

  if (stagedOtaBundle && stagedOtaBundle.version === cleanVersion) {
    lastOtaError = null;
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
      onProgress?.(15, `جاري استكمال تنزيل حزمة التحديث (v${cleanVersion})...`);
    }
    try {
      return await inFlightOtaDownload.promise;
    } finally {
      if (onProgress) {
        progressSubscribers.delete(onProgress);
      }
    }
  }

  lastOtaError = null;
  let aborted = false;
  let cancelCurrentAttempt: (() => void) | null = null;

  const runDownload = async (): Promise<OtaDownloadStageResult> => {
    let downloadListener: PluginListenerHandle | null = null;
    let attemptStartedAt = 0;
    let lastNativeProgressAt = 0;
    let receivedNativeProgress = false;
    let highestNativePercent = -1;

    try {
      emitOtaProgress(cleanVersion, 8, 'فحص الحزم المحلية وتحضير التحديث الفوري...');

      // Reuse already-downloaded bundle for this exact version if present, or clean up stale failed/stuck bundles
      try {
        const { bundles } = await CapacitorUpdater.list();
        const existing = bundles.find(
          (b: BundleInfo) =>
            normalizeVersion(b.version) === cleanVersion &&
            (b.status === 'success' || b.status === 'pending')
        );
        if (existing && existing.id && existing.id !== 'builtin') {
          await CapacitorUpdater.next({ id: existing.id });
          stagedOtaBundle = { version: cleanVersion, bundleId: existing.id };
          lastOtaError = null;
          emitOtaProgress(cleanVersion, 100, 'تم تجهيز التحديث بنجاح! اضغط للتفعيل الآن.');
          return { success: true, bundleId: existing.id, alreadyDownloaded: true };
        }

        for (const stale of bundles) {
          if (
            stale?.id &&
            stale.id !== 'builtin' &&
            normalizeVersion(stale.version) === cleanVersion &&
            (stale.status === 'error' || stale.status === 'downloading')
          ) {
            await CapacitorUpdater.delete({ id: stale.id }).catch(() => {});
          }
        }
      } catch {}

      if (aborted) {
        return { success: false, error: 'تم إلغاء التحديث الهوائي.' };
      }

      const rawChecksum = typeof expectedChecksum === 'string' ? expectedChecksum.trim().toLowerCase() : '';
      const cleanChecksum = /^[0-9a-f]{64}$/.test(rawChecksum) ? rawChecksum : undefined;
      if (!cleanChecksum) {
        const errorMsg = 'تعذر التحقق من بصمة التحديث الذكي. يمكنك التحديث مباشرة عبر التحديث الكامل داخل التطبيق.';
        lastOtaError = { version: cleanVersion, error: errorMsg };
        lastOtaProgress = null;
        dispatchOtaFailedEvent(cleanVersion, errorMsg);
        return { success: false, error: errorMsg };
      }

      emitOtaProgress(cleanVersion, 15, `جاري تنزيل حزمة التحديث (v${cleanVersion}) داخل التطبيق...`);

      downloadListener = await CapacitorUpdater.addListener('download', (event) => {
        if (aborted) return;
        const rawPct = Number(event?.percent || 0);
        const now = Date.now();
        // CapgoUpdater emits an immediate 5% before WorkManager opens any socket; wait for >5% to mark real network progress
        if (rawPct > 5 && (!receivedNativeProgress || rawPct > highestNativePercent)) {
          receivedNativeProgress = true;
          highestNativePercent = rawPct;
          lastNativeProgressAt = now;
        }
        const pct = Math.max(15, Math.min(94, Math.round(15 + rawPct * 0.79)));
        emitOtaProgress(cleanVersion, pct, `جاري تحميل الميزات الجديدة (${Math.round(rawPct)}%)...`);
      });

      const candidateUrls = buildOtaCandidateUrls(otaUrl, cleanVersion, mirrorUrl);

      let downloaded: BundleInfo | null = null;
      let lastDownloadErr: any = null;

      for (let i = 0; i < candidateUrls.length; i++) {
        if (aborted) break;
        const candidateUrl = candidateUrls[i];
        attemptStartedAt = Date.now();
        lastNativeProgressAt = attemptStartedAt;
        receivedNativeProgress = false;
        highestNativePercent = -1;

        if (i > 0) {
          emitOtaProgress(
            cleanVersion,
            12,
            candidateUrl.includes('github.com')
              ? 'جاري التحويل إلى خادم GitHub الاحتياطي...'
              : 'جاري إعادة المحاولة عبر الخادم السريع...'
          );
        }

        let watchdogTimer: ReturnType<typeof setInterval> | null = null;
        try {
          const downloadPromise = CapacitorUpdater.download({
            url: candidateUrl,
            version: cleanVersion,
            checksum: cleanChecksum,
          });
          // Prevent unhandled rejection warning if watchdog wins Promise.race
          downloadPromise.catch(() => {});

          const watchdogPromise = new Promise<never>((_, reject) => {
            cancelCurrentAttempt = () => reject(new Error('تم إلغاء التحديث الهوائي بناءً على طلبك.'));
            watchdogTimer = setInterval(() => {
              if (aborted) {
                reject(new Error('تم إلغاء التحديث الهوائي بناءً على طلبك.'));
                return;
              }
              const now = Date.now();
              if (now - attemptStartedAt > TOTAL_ATTEMPT_TIMEOUT_MS) {
                reject(new Error('انتهت مهلة تحميل حزمة التحديث الهوائي من هذا الخادم.'));
                return;
              }
              if (!receivedNativeProgress && now - attemptStartedAt > STALL_INITIAL_MS) {
                reject(new Error('توقف بدء التنزيل لفترة طويلة من هذا الخادم.'));
                return;
              }
              if (receivedNativeProgress && now - lastNativeProgressAt > STALL_BETWEEN_UPDATES_MS) {
                reject(new Error('انقطع تدفق بيانات التحديث أثناء التنزيل.'));
              }
            }, 2000);
          });

          downloaded = await Promise.race([downloadPromise, watchdogPromise]);
          if (downloaded?.id && downloaded.status !== 'error') {
            break;
          }
          lastDownloadErr = new Error('الحزمة المستلمة غير صالحة.');
          downloaded = null;
        } catch (err) {
          lastDownloadErr = err;
          downloaded = null;
          await cleanupStaleBundlesForVersion(cleanVersion, true);
          await new Promise((r) => setTimeout(r, 300));
        } finally {
          cancelCurrentAttempt = null;
          if (watchdogTimer) {
            clearInterval(watchdogTimer);
            watchdogTimer = null;
          }
        }
      }

      if (aborted) {
        lastOtaProgress = null;
        return { success: false, error: 'تم إلغاء التحديث الهوائي.' };
      }

      if (!downloaded?.id || downloaded.status === 'error') {
        const reason = lastDownloadErr?.message ? ` (${lastDownloadErr.message})` : '';
        const errorMsg = `تعذر تنزيل حزمة التحديث الهوائي${reason}. يمكنك التحديث مباشرة عبر خيار التحديث الكامل داخل التطبيق.`;
        lastOtaError = { version: cleanVersion, error: errorMsg };
        lastOtaProgress = null;
        dispatchOtaFailedEvent(cleanVersion, errorMsg);
        return { success: false, error: errorMsg };
      }

      emitOtaProgress(cleanVersion, 96, 'تجهيز الحزمة للتفعيل الآمن...');
      await CapacitorUpdater.next({ id: downloaded.id });
      stagedOtaBundle = { version: cleanVersion, bundleId: downloaded.id };
      lastOtaError = null;

      emitOtaProgress(cleanVersion, 100, 'اكتمل تنزيل التحديث بنجاح! جاهز للتفعيل الفوري.');
      return { success: true, bundleId: downloaded.id, alreadyDownloaded: false };
    } catch (error: any) {
      console.warn('[NativeOTA] Download/stage failed:', error);
      const errorMsg = error?.message || 'تعذر تنزيل التحديث الهوائي الآن.';
      if (!aborted) {
        lastOtaError = { version: cleanVersion, error: errorMsg };
        dispatchOtaFailedEvent(cleanVersion, errorMsg);
      }
      lastOtaProgress = null;
      return {
        success: false,
        error: errorMsg,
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

  inFlightOtaDownload = {
    version: cleanVersion,
    promise,
    cancel: () => {
      aborted = true;
      cancelCurrentAttempt?.();
    }
  };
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
