type Listener = (...args: any[]) => void;

class EventEmitter {
  private events: Record<string, Listener[]> = {};
  on(event: string, listener: Listener) {
    if (!this.events[event]) this.events[event] = [];
    this.events[event].push(listener);
  }
  off(event: string, listener: Listener) {
    if (!this.events[event]) return;
    this.events[event] = this.events[event].filter(l => l !== listener);
  }
  emit(event: string, ...args: any[]) {
    if (!this.events[event]) return;
    this.events[event].forEach(listener => listener(...args));
  }
}

export interface DownloadTask {
  id: string;
  title: string;
  type:
    | 'adhan'
    | 'quran-surah'
    | 'quran-full-surah'
    | 'quran-batch-surahs'
    | 'quran-text'
    | 'quran-tafsir'
    | 'adhan-all';
  payload: any;
  progress: number;
  status: 'pending' | 'downloading' | 'paused' | 'error' | 'completed';
  pausedByUser?: boolean;
  errorMsg?: string;
  loadedBytes?: number;
  totalBytes?: number;
  totalItems: number;
  completedItems: number;
  autoRetryCount?: number;
  abortController?: AbortController;
  execute: (task: DownloadTask, signal: AbortSignal) => Promise<void>;
}

interface PersistedQueueEntry {
  id: string;
  title: string;
  type: DownloadTask['type'];
  payload: any;
  progress: number;
  loadedBytes?: number;
  totalBytes?: number;
  totalItems?: number;
  pausedByUser?: boolean;
}

interface NativeBackgroundDownloadBridge {
  start?: (title: string, detail: string) => void;
  update?: (title: string, detail: string) => void;
  stop?: () => void;
  isActive?: () => boolean;
  isNetworkAvailable?: () => boolean;
}

const PERSISTENT_QUEUE_KEY = 'quran_persistent_download_queue_v1';
const PERSISTABLE_TYPES = new Set<DownloadTask['type']>([
  'quran-full-surah',
  'quran-batch-surahs',
  'quran-text',
  'quran-tafsir'
]);

class DownloadManagerService extends EventEmitter {
  private tasks: Map<string, DownloadTask> = new Map();
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private wakeLockSentinel: any = null;
  private autoRetryTimer: ReturnType<typeof setInterval> | null = null;
  private lastNativeUpdateAt = 0;
  private nativeDownloadStarted = false;

  constructor() {
    super();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
      window.addEventListener('anis_app_resumed', this.handleAppResumed);
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
      window.addEventListener('pagehide', this.persistQueue);

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', (event) => {
          const msg = event.data;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'QURAN_BG_FETCH_COMPLETE') {
            const taskId = `quran-full-surah-${msg.surahNumber}-${msg.reciterId}`;
            const existing = this.tasks.get(taskId);
            if (existing) {
              this.completeTask(taskId);
            }
            window.dispatchEvent(
              new CustomEvent('quran_full_surah_cache_changed', {
                detail: { surahNumber: msg.surahNumber, reciterId: msg.reciterId }
              })
            );
          }
        });
      }

      // Restore any unfinished background downloads from previous session automatically
      setTimeout(() => {
        this.hydratePersistentQueue();
      }, 500);
    }
  }

  private getNativeDownloadBridge(): NativeBackgroundDownloadBridge | null {
    if (typeof window === 'undefined') return null;
    return ((window as any).AnisBackgroundDownload as NativeBackgroundDownloadBridge | undefined) || null;
  }

  public checkIsOnline(): boolean {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.isOnline = false;
      return false;
    }
    try {
      const bridge = this.getNativeDownloadBridge();
      if (bridge && typeof bridge.isNetworkAvailable === 'function') {
        const available = Boolean(bridge.isNetworkAvailable());
        this.isOnline = available;
        return available;
      }
    } catch {
      // Ignore native bridge inspection errors
    }
    this.isOnline = true;
    return true;
  }

  private syncNativeBackgroundService(forceUpdate = false) {
    const bridge = this.getNativeDownloadBridge();
    const activeTasks = Array.from(this.tasks.values()).filter(t => t.status === 'downloading');

    if (activeTasks.length > 0) {
      const now = Date.now();
      if (!this.nativeDownloadStarted || forceUpdate || now - this.lastNativeUpdateAt >= 2000) {
        this.lastNativeUpdateAt = now;
        const primary = activeTasks[0];
        const detail =
          activeTasks.length > 1
            ? `جاري حفظ ${activeTasks.length} مهام في الخلفية (${primary.progress}%)`
            : `${primary.title} (${primary.progress}%)`;

        try {
          if (!this.nativeDownloadStarted) {
            bridge?.start?.('أنيس القلوب — تحميل في الخلفية', detail);
            this.nativeDownloadStarted = true;
          } else {
            bridge?.update?.('أنيس القلوب — تحميل في الخلفية', detail);
          }
        } catch {
          // Ignore native bridge invocation issues
        }
      }
    } else if (this.nativeDownloadStarted) {
      this.nativeDownloadStarted = false;
      try {
        bridge?.stop?.();
      } catch {
        // Ignore native stop errors
      }
    }
  }

  private syncAutoRetryTimer() {
    const hasWaiting = Array.from(this.tasks.values()).some(
      t =>
        ((t.status === 'paused' && !t.pausedByUser) || t.status === 'error') &&
        (t.autoRetryCount || 0) < 5
    );

    if (hasWaiting && !this.autoRetryTimer) {
      this.autoRetryTimer = setInterval(() => {
        if (!this.checkIsOnline()) return;
        let stillEligible = false;
        this.tasks.forEach(task => {
          if ((task.status === 'paused' && !task.pausedByUser) || task.status === 'error') {
            const count = task.autoRetryCount || 0;
            if (count < 5) {
              stillEligible = true;
              task.autoRetryCount = count + 1;
              this.resumeTask(task.id);
            }
          }
        });
        if (!stillEligible && this.autoRetryTimer) {
          clearInterval(this.autoRetryTimer);
          this.autoRetryTimer = null;
        }
      }, 6000);
    } else if (!hasWaiting && this.autoRetryTimer) {
      clearInterval(this.autoRetryTimer);
      this.autoRetryTimer = null;
    }
  }

  private async updateWakeLock() {
    const hasActive = Array.from(this.tasks.values()).some(t => t.status === 'downloading');
    this.syncNativeBackgroundService();
    this.syncAutoRetryTimer();

    try {
      if (hasActive && !this.wakeLockSentinel && 'wakeLock' in navigator && document.visibilityState === 'visible') {
        this.wakeLockSentinel = await (navigator as any).wakeLock.request('screen');
        this.wakeLockSentinel.addEventListener?.('release', () => {
          this.wakeLockSentinel = null;
        });
      } else if (!hasActive && this.wakeLockSentinel) {
        await this.wakeLockSentinel.release().catch(() => {});
        this.wakeLockSentinel = null;
      }
    } catch {
      // Ignore WakeLock denials on unsupported WebViews
    }
  }

  private persistQueue = () => {
    try {
      const serializable: PersistedQueueEntry[] = [];
      this.tasks.forEach((task) => {
        if (PERSISTABLE_TYPES.has(task.type) && task.status !== 'completed') {
          serializable.push({
            id: task.id,
            title: task.title,
            type: task.type,
            payload: task.payload,
            progress: task.progress,
            loadedBytes: task.loadedBytes,
            totalBytes: task.totalBytes,
            totalItems: task.totalItems,
            pausedByUser: task.pausedByUser
          });
        }
      });
      if (serializable.length > 0) {
        localStorage.setItem(PERSISTENT_QUEUE_KEY, JSON.stringify(serializable));
      } else {
        localStorage.removeItem(PERSISTENT_QUEUE_KEY);
      }
    } catch {
      // Ignore storage quota issues
    }
  };

  private createMushafExecutor(): DownloadTask['execute'] {
    return async (task, signal) => {
      const { QuranDataService } = await import('../quran-platform/services/QuranDataService');
      await QuranDataService.downloadMushafTextOffline((prog) => {
        this.updateProgress(task.id, prog.completed, prog.total, prog.percentage);
        window.dispatchEvent(new CustomEvent('quran_mushaf_download_progress', { detail: prog }));

        if (prog.status === 'paused' && !signal.aborted) {
          this.pauseTask(task.id, prog.error || 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
        } else if (prog.status === 'completed') {
          window.dispatchEvent(new Event('quran_offline_cache_updated'));
        } else if (prog.status === 'error' && !signal.aborted) {
          if (!this.checkIsOnline()) {
            this.pauseTask(task.id, 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
          } else {
            throw new Error(prog.error || 'تعذر تحميل المصحف الشريف');
          }
        }
      }, signal);
    };
  }

  private createTafsirExecutor(): DownloadTask['execute'] {
    return async (task, signal) => {
      const { QuranDataService } = await import('../quran-platform/services/QuranDataService');
      await QuranDataService.downloadAllTafsirsOffline((prog) => {
        this.updateProgress(task.id, prog.completed, prog.total, prog.percentage);
        window.dispatchEvent(new CustomEvent('quran_tafsir_download_progress', { detail: prog }));

        if (prog.status === 'paused' && !signal.aborted) {
          window.dispatchEvent(new Event('quran_offline_cache_updated'));
          this.pauseTask(task.id, prog.error || 'انقطع الإنترنت — سيكمل من السور المتبقية تلقائياً', false);
        } else if (prog.status === 'completed') {
          window.dispatchEvent(new Event('quran_offline_cache_updated'));
        } else if (prog.status === 'error' && !signal.aborted) {
          window.dispatchEvent(new Event('quran_offline_cache_updated'));
          if (!this.checkIsOnline()) {
            this.pauseTask(task.id, 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
          } else {
            this.pauseTask(task.id, prog.error || 'توقف مؤقت — ستتم المحاولة تلقائياً', false);
          }
        }
      }, signal);
    };
  }

  private createFullSurahExecutor(surahNumber: number, reciterId: string): DownloadTask['execute'] {
    return async (task, signal) => {
      const { AudioCacheService } = await import('../quran-platform/services/audioCacheService');
      const ok = await AudioCacheService.downloadFullSurahFile(
        surahNumber,
        reciterId,
        (prog) => {
          this.updateProgress(task.id, prog.percentage, 100, prog.percentage, prog.loadedBytes, prog.totalBytes);
          window.dispatchEvent(
            new CustomEvent('quran_download_task_progress', {
              detail: { taskId: task.id, surahNumber, reciterId, progress: prog }
            })
          );
          if (prog.status === 'paused' && !signal.aborted) {
            this.pauseTask(task.id, prog.error || 'انقطع الاتصال — محفوظ للمواصلة تلقائياً', false);
          }
        },
        signal
      );
      if (!ok && !signal.aborted) {
        const partial = await AudioCacheService.getPartialDownloadStatus(reciterId, surahNumber);
        if ((partial && partial.loadedBytes > 0) || !this.checkIsOnline()) {
          this.pauseTask(task.id, 'توقف مؤقت — سيكمل تلقائياً من حيث توقف', false);
          return;
        }
        throw new Error('تعذر إكمال التحميل');
      }
    };
  }

  private createBatchSurahsExecutor(surahNumbers: number[], reciterId: string): DownloadTask['execute'] {
    return async (task, signal) => {
      const { AudioCacheService } = await import('../quran-platform/services/audioCacheService');
      const { SURAHS_STATIC_LIST } = await import('../quran-platform/data/surahsData');
      const { isSurahAvailableForReciter } = await import('../utils/quranAudio');

      const ordered = [...surahNumbers].sort((a, b) => a - b);
      const totalSurahs = ordered.length;
      if (totalSurahs === 0) return;

      const downloadedSet = await AudioCacheService.getDownloadedFullSurahNumbers(reciterId);
      const pendingSurahs: number[] = [];
      let completedCount = 0;
      let skippedCount = 0;

      for (const sNum of ordered) {
        if (!isSurahAvailableForReciter(reciterId, sNum)) {
          completedCount++;
          skippedCount++;
        } else if (downloadedSet.has(sNum)) {
          completedCount++;
          skippedCount++;
        } else {
          pendingSurahs.push(sNum);
        }
      }

      const emitBatchUpdate = (extra: Record<string, any> = {}) => {
        const pct = totalSurahs > 0 ? Math.min(100, Math.round((completedCount / totalSurahs) * 100)) : 100;
        this.updateProgress(task.id, completedCount, totalSurahs, pct);
        window.dispatchEvent(
          new CustomEvent('quran_batch_download_progress', {
            detail: {
              taskId: task.id,
              reciterId,
              totalSurahs,
              completedSurahs: completedCount,
              skippedSurahs: skippedCount,
              percentage: pct,
              ...extra
            }
          })
        );
      };

      emitBatchUpdate({ currentSurahNumber: pendingSurahs[0] || ordered[0] });

      if (pendingSurahs.length === 0) {
        emitBatchUpdate({ status: 'completed' });
        return;
      }

      let queueIdx = 0;
      let networkInterrupted = false;
      const CONCURRENCY = 2;

      const worker = async () => {
        while (queueIdx < pendingSurahs.length && !networkInterrupted) {
          if (signal.aborted) throw new Error('Aborted');
          if (!this.checkIsOnline()) {
            networkInterrupted = true;
            break;
          }

          const surahNum = pendingSurahs[queueIdx++];
          const sMeta = SURAHS_STATIC_LIST.find(s => s.number === surahNum);
          const cleanName = (sMeta?.name || `سورة ${surahNum}`).replace(/^سورة\s+/, '');

          try {
            const ok = await AudioCacheService.downloadFullSurahFile(
              surahNum,
              reciterId,
              (prog) => {
                const fractional = prog.status === 'completed' ? 1 : (prog.percentage || 0) / 100;
                const livePct = Math.min(99, Math.round(((completedCount + fractional) / totalSurahs) * 100));
                this.updateProgress(task.id, completedCount, totalSurahs, livePct, prog.loadedBytes, prog.totalBytes);
                window.dispatchEvent(
                  new CustomEvent('quran_batch_download_progress', {
                    detail: {
                      taskId: task.id,
                      reciterId,
                      totalSurahs,
                      completedSurahs: completedCount,
                      skippedSurahs: skippedCount,
                      currentSurahNumber: surahNum,
                      currentSurahName: cleanName,
                      percentage: prog.percentage,
                      loadedBytes: prog.loadedBytes,
                      totalBytes: prog.totalBytes,
                      isPaused: prog.status === 'paused'
                    }
                  })
                );
              },
              signal
            );

            if (signal.aborted) throw new Error('Aborted');

            if (ok) {
              completedCount++;
              emitBatchUpdate({
                currentSurahNumber: surahNum,
                currentSurahName: cleanName,
                surahCompleted: surahNum
              });
            } else if (!this.checkIsOnline()) {
              networkInterrupted = true;
              break;
            }
          } catch (err: any) {
            if (signal.aborted || err?.name === 'AbortError' || err?.message === 'Aborted') throw err;
            if (!this.checkIsOnline()) {
              networkInterrupted = true;
              break;
            }
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pendingSurahs.length) }, () => worker()));

      if (signal.aborted) {
        const abortErr = new Error('Aborted');
        abortErr.name = 'AbortError';
        throw abortErr;
      }

      if (networkInterrupted || !this.checkIsOnline()) {
        emitBatchUpdate({ isPaused: true });
        this.pauseTask(task.id, 'انقطع الإنترنت — محفوظ التقدم للمواصلة تلقائياً', false);
        return;
      }

      if (completedCount < totalSurahs) {
        this.pauseTask(task.id, 'توقف مؤقت عند بعض السور — سيتم استكمال الناقص تلقائياً', false);
      } else {
        emitBatchUpdate({ status: 'completed' });
      }
    };
  }

  public enqueueMushafText() {
    this.addTask({
      id: 'quran-mushaf-text',
      title: 'المصحف الشريف كاملاً',
      type: 'quran-text',
      payload: {},
      totalItems: 720,
      execute: this.createMushafExecutor()
    });
  }

  public enqueueAllTafsirs(totalItems = 1254) {
    this.addTask({
      id: 'quran-tafsirs-all',
      title: 'جميع التفاسير (11 مفسر)',
      type: 'quran-tafsir',
      payload: {},
      totalItems,
      execute: this.createTafsirExecutor()
    });
  }

  public enqueueFullSurah(
    surahNumber: number,
    reciterId: string,
    title: string,
    partial?: { loadedBytes: number; totalBytes: number } | null
  ) {
    const taskId = `quran-full-surah-${surahNumber}-${reciterId}`;
    const initialPct =
      partial && partial.totalBytes > 0
        ? Math.min(99, Math.round((partial.loadedBytes / partial.totalBytes) * 100))
        : 0;

    this.addTask({
      id: taskId,
      title,
      type: 'quran-full-surah',
      payload: { surahNumber, reciterId },
      totalItems: 100,
      initialProgress: initialPct,
      loadedBytes: partial?.loadedBytes || 0,
      totalBytes: partial?.totalBytes || 0,
      execute: this.createFullSurahExecutor(surahNumber, reciterId)
    });
  }

  public enqueueBatchSurahs(surahNumbers: number[], reciterId: string, title: string) {
    const ordered = [...new Set(surahNumbers)].sort((a, b) => a - b);
    if (ordered.length === 0) return;

    const taskId = `quran-batch-surahs-${reciterId}`;
    this.addTask({
      id: taskId,
      title,
      type: 'quran-batch-surahs',
      payload: { surahNumbers: ordered, reciterId },
      totalItems: ordered.length,
      execute: this.createBatchSurahsExecutor(ordered, reciterId)
    });
  }

  private async hydratePersistentQueue() {
    try {
      const raw = localStorage.getItem(PERSISTENT_QUEUE_KEY);
      if (!raw) return;
      const entries: PersistedQueueEntry[] = JSON.parse(raw);
      if (!Array.isArray(entries) || entries.length === 0) return;

      const { AudioCacheService } = await import('../quran-platform/services/audioCacheService');
      const { QuranDataService } = await import('../quran-platform/services/QuranDataService');

      for (const entry of entries) {
        if (this.tasks.has(entry.id)) continue;

        let restoredTask: DownloadTask | null = null;

        if (entry.type === 'quran-full-surah' && entry.payload?.surahNumber && entry.payload?.reciterId) {
          const { surahNumber, reciterId } = entry.payload;
          const doneStatus = await AudioCacheService.getFullSurahOfflineStatus(reciterId, surahNumber);
          if (doneStatus.isDownloaded) continue;

          const partial = await AudioCacheService.getPartialDownloadStatus(reciterId, surahNumber);
          const loadedBytes = partial?.loadedBytes ?? entry.loadedBytes ?? 0;
          const totalBytes = partial?.totalBytes ?? entry.totalBytes ?? 0;
          const pct = totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : entry.progress || 0;

          restoredTask = {
            id: entry.id,
            title: entry.title,
            type: entry.type,
            payload: entry.payload,
            progress: pct,
            loadedBytes,
            totalBytes,
            status: 'paused',
            pausedByUser: Boolean(entry.pausedByUser),
            errorMsg: entry.pausedByUser ? 'متوقف مؤقتاً' : 'جاهز لاستكمال التحميل',
            completedItems: pct,
            totalItems: 100,
            execute: this.createFullSurahExecutor(surahNumber, reciterId)
          };
        } else if (entry.type === 'quran-batch-surahs' && Array.isArray(entry.payload?.surahNumbers) && entry.payload?.reciterId) {
          const { surahNumbers, reciterId } = entry.payload;
          const downloadedSet = await AudioCacheService.getDownloadedFullSurahNumbers(reciterId);
          const completedCount = surahNumbers.filter((n: number) => downloadedSet.has(n)).length;
          if (completedCount >= surahNumbers.length) continue;

          const pct = Math.min(99, Math.round((completedCount / surahNumbers.length) * 100));
          restoredTask = {
            id: entry.id,
            title: entry.title,
            type: entry.type,
            payload: entry.payload,
            progress: pct,
            status: 'paused',
            pausedByUser: Boolean(entry.pausedByUser),
            errorMsg: entry.pausedByUser ? 'متوقف مؤقتاً' : 'جاهز لاستكمال التحميل',
            completedItems: completedCount,
            totalItems: surahNumbers.length,
            execute: this.createBatchSurahsExecutor(surahNumbers, reciterId)
          };
        } else if (entry.type === 'quran-text') {
          const mStatus = await QuranDataService.checkMushafCacheStatus();
          if (mStatus.isExplicitlyCached) continue;

          restoredTask = {
            id: entry.id,
            title: entry.title || 'المصحف الشريف كاملاً',
            type: 'quran-text',
            payload: {},
            progress: entry.progress || 0,
            status: 'paused',
            pausedByUser: Boolean(entry.pausedByUser),
            errorMsg: entry.pausedByUser ? 'متوقف مؤقتاً' : 'جاهز لاستكمال التحميل',
            completedItems: Math.round(((entry.progress || 0) / 100) * 720),
            totalItems: 720,
            execute: this.createMushafExecutor()
          };
        } else if (entry.type === 'quran-tafsir') {
          const tStatus = await QuranDataService.checkTafsirsCacheStatus();
          if (tStatus.isCached) continue;

          const pct = tStatus.totalSurahs > 0 ? Math.min(99, Math.round((tStatus.completedSurahs / tStatus.totalSurahs) * 100)) : entry.progress || 0;
          restoredTask = {
            id: entry.id,
            title: entry.title || 'جميع التفاسير (11 مفسر)',
            type: 'quran-tafsir',
            payload: {},
            progress: pct,
            status: 'paused',
            pausedByUser: Boolean(entry.pausedByUser),
            errorMsg: entry.pausedByUser ? 'متوقف مؤقتاً' : 'جاهز لاستكمال التحميل',
            completedItems: tStatus.completedSurahs,
            totalItems: tStatus.totalSurahs || 1254,
            execute: this.createTafsirExecutor()
          };
        }

        if (restoredTask) {
          this.tasks.set(restoredTask.id, restoredTask);
          if (this.checkIsOnline() && !restoredTask.pausedByUser) {
            this.startTaskExecution(restoredTask.id);
          }
        }
      }

      this.emit('update', this.getTasks());
      this.persistQueue();
      this.syncAutoRetryTimer();
    } catch (e) {
      console.warn('Persistent download queue hydration skipped:', e);
    }
  }

  private resumeWaitingTasks = (resetRetryCount = false) => {
    if (!this.checkIsOnline()) return;
    this.tasks.forEach(task => {
      if ((task.status === 'paused' && !task.pausedByUser) || task.status === 'error') {
        if (resetRetryCount) {
          task.autoRetryCount = 0;
        }
        this.resumeTask(task.id);
      }
    });
  };

  private handleOnline = () => {
    this.isOnline = true;
    this.resumeWaitingTasks(true);
  };

  private handleOffline = () => {
    this.isOnline = false;
    this.tasks.forEach(task => {
      if (task.status === 'downloading') {
        this.pauseTask(task.id, 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
      }
    });
  };

  private handleAppResumed = () => {
    this.resumeWaitingTasks();
    this.updateWakeLock();
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      this.resumeWaitingTasks();
      this.updateWakeLock();
    } else {
      this.persistQueue();
    }
  };

  getTasks(): DownloadTask[] {
    return Array.from(this.tasks.values());
  }

  getTask(taskId: string): DownloadTask | undefined {
    return this.tasks.get(taskId);
  }

  addTask(
    task: Omit<DownloadTask, 'progress' | 'status' | 'completedItems' | 'totalItems' | 'abortController'> & {
      totalItems?: number;
      initialProgress?: number;
      loadedBytes?: number;
      totalBytes?: number;
    }
  ) {
    if (this.tasks.has(task.id)) {
      const existing = this.tasks.get(task.id)!;
      if (existing.status === 'completed' || existing.status === 'error') {
        this.tasks.delete(task.id);
      } else if (existing.status === 'downloading') {
        return;
      } else {
        existing.title = task.title;
        existing.payload = task.payload;
        if (task.totalItems !== undefined) existing.totalItems = task.totalItems;
        existing.autoRetryCount = 0;
        existing.execute = task.execute;
        this.resumeTask(task.id);
        return;
      }
    }

    const newTask: DownloadTask = {
      ...task,
      progress: task.initialProgress || 0,
      loadedBytes: task.loadedBytes || 0,
      totalBytes: task.totalBytes || 0,
      status: 'pending',
      pausedByUser: false,
      autoRetryCount: 0,
      completedItems: task.initialProgress || 0,
      totalItems: task.totalItems || 100
    };
    this.tasks.set(task.id, newTask);
    this.persistQueue();
    this.emit('update', this.getTasks());

    if (this.checkIsOnline()) {
      this.startTaskExecution(task.id);
    } else {
      this.pauseTask(task.id, 'بانتظار توفر الإنترنت — سيكمل تلقائياً...', false);
    }
  }

  updateProgress(
    taskId: string,
    completedItems: number,
    totalItems: number,
    percent?: number,
    loadedBytes?: number,
    totalBytes?: number
  ) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    task.completedItems = completedItems;
    task.totalItems = totalItems;
    task.progress = percent !== undefined ? percent : Math.floor((completedItems / Math.max(1, totalItems)) * 100);
    if (loadedBytes !== undefined) task.loadedBytes = loadedBytes;
    if (totalBytes !== undefined) task.totalBytes = totalBytes;
    this.syncNativeBackgroundService();
    this.emit('update', this.getTasks());
  }

  completeTask(taskId: string) {
    const task = this.tasks.get(taskId);
    if (!task) return;
    task.status = 'completed';
    task.pausedByUser = false;
    task.progress = 100;
    task.abortController = undefined;
    this.persistQueue();
    this.updateWakeLock();
    this.emit('update', this.getTasks());

    if (typeof window !== 'undefined' && PERSISTABLE_TYPES.has(task.type)) {
      window.dispatchEvent(
        new CustomEvent('show_toast', {
          detail: {
            message: `تم حفظ ${task.title} للعمل بدون إنترنت ✓`,
            type: 'success'
          }
        })
      );
    }

    setTimeout(() => {
      if (this.tasks.get(taskId)?.status === 'completed') {
        this.tasks.delete(taskId);
        this.persistQueue();
        this.emit('update', this.getTasks());
      }
    }, 3500);
  }

  errorTask(taskId: string, error: string) {
    const task = this.tasks.get(taskId);
    if (!task) return;
    task.status = 'error';
    task.errorMsg = error;
    task.abortController = undefined;
    this.persistQueue();
    this.updateWakeLock();
    this.emit('update', this.getTasks());
  }

  pauseTask(taskId: string, reason?: string, byUser = true) {
    const task = this.tasks.get(taskId);
    if (!task || task.status === 'completed') return;

    if (task.abortController) {
      task.abortController.abort();
      task.abortController = undefined;
    }
    task.status = 'paused';
    task.pausedByUser = byUser;
    if (reason) task.errorMsg = reason;
    else if (byUser) task.errorMsg = 'متوقف مؤقتاً — تم حفظ التقدم';
    this.persistQueue();
    this.updateWakeLock();
    this.emit('update', this.getTasks());
  }

  cancelTask(taskId: string, clearPartial = false) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    if (task.abortController) {
      task.abortController.abort();
    }
    if (clearPartial && task.type === 'quran-full-surah' && task.payload?.surahNumber && task.payload?.reciterId) {
      import('../quran-platform/services/audioCacheService')
        .then(({ AudioCacheService }) =>
          AudioCacheService.deletePartialDownload(task.payload.reciterId, task.payload.surahNumber)
        )
        .catch(() => {});
    }
    this.tasks.delete(taskId);
    this.persistQueue();
    this.updateWakeLock();
    this.emit('update', this.getTasks());
  }

  resumeTask(taskId: string) {
    const task = this.tasks.get(taskId);
    if (!task || task.status === 'completed' || task.status === 'downloading') return;

    if (!this.checkIsOnline()) {
      task.pausedByUser = false;
      task.status = 'paused';
      task.errorMsg = 'بانتظار عودة الإنترنت للمواصلة...';
      this.persistQueue();
      this.syncAutoRetryTimer();
      this.emit('update', this.getTasks());
      return;
    }

    task.pausedByUser = false;
    this.startTaskExecution(taskId);
  }

  private async startTaskExecution(taskId: string) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    task.status = 'downloading';
    task.errorMsg = undefined;
    const abortController = new AbortController();
    task.abortController = abortController;
    this.persistQueue();
    this.updateWakeLock();
    this.emit('update', this.getTasks());

    this.tryRegisterBackgroundFetch(task);

    try {
      await task.execute(task, abortController.signal);
      const latest = this.tasks.get(taskId);
      if (!abortController.signal.aborted && latest && latest.status === 'downloading') {
        this.completeTask(taskId);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || e?.message === 'Aborted' || abortController.signal.aborted) {
        // Paused or cancelled cleanly; partial chunks/surahs are preserved
      } else if (!this.checkIsOnline() || e?.name === 'NetworkOfflineError') {
        this.pauseTask(taskId, 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
      } else {
        this.pauseTask(taskId, e?.message || 'توقف مؤقت — ستتم إعادة المحاولة تلقائياً', false);
      }
    } finally {
      this.updateWakeLock();
    }
  }

  private async tryRegisterBackgroundFetch(task: DownloadTask) {
    if (
      task.type !== 'quran-full-surah' ||
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('BackgroundFetchManager' in window)
    ) {
      return;
    }
    try {
      const reg: any = await navigator.serviceWorker.ready;
      if (!reg?.backgroundFetch) return;
      const { surahNumber, reciterId } = task.payload || {};
      if (!surahNumber || !reciterId) return;
      const bgId = `qbg__${reciterId}__${surahNumber}`;
      const existingBg = await reg.backgroundFetch.get(bgId);
      if (existingBg && existingBg.result === 'success') {
        this.completeTask(task.id);
      }
    } catch {
      // Graceful no-op when BackgroundFetch isn't permitted
    }
  }
}

export const DownloadManager = new DownloadManagerService();
