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
  type: 'adhan' | 'quran-surah' | 'quran-full-surah' | 'quran-text' | 'quran-tafsir' | 'adhan-all';
  payload: any;
  progress: number;
  status: 'pending' | 'downloading' | 'paused' | 'error' | 'completed';
  pausedByUser?: boolean;
  errorMsg?: string;
  loadedBytes?: number;
  totalBytes?: number;
  totalItems: number;
  completedItems: number;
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
  pausedByUser?: boolean;
}

const PERSISTENT_QUEUE_KEY = 'quran_persistent_download_queue_v1';

class DownloadManagerService extends EventEmitter {
  private tasks: Map<string, DownloadTask> = new Map();
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private wakeLockSentinel: any = null;

  constructor() {
    super();
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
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

      // Restore interrupted full-surah downloads from previous session without losing progress
      setTimeout(() => {
        this.hydratePersistentQueue();
      }, 600);
    }
  }

  private async updateWakeLock() {
    const hasActive = Array.from(this.tasks.values()).some(t => t.status === 'downloading');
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
        if (task.type === 'quran-full-surah' && task.status !== 'completed') {
          serializable.push({
            id: task.id,
            title: task.title,
            type: task.type,
            payload: task.payload,
            progress: task.progress,
            loadedBytes: task.loadedBytes,
            totalBytes: task.totalBytes,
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

  private createRestoredFullSurahExecutor(surahNumber: number, reciterId: string): DownloadTask['execute'] {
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
            this.pauseTask(task.id, prog.error || 'انقطع الاتصال — محفوظ للمواصلة', false);
          }
        },
        signal
      );
      if (!ok && !signal.aborted) {
        const partial = await AudioCacheService.getPartialDownloadStatus(reciterId, surahNumber);
        if (partial && partial.loadedBytes > 0) {
          this.pauseTask(task.id, 'توقف مؤقت — اضغط للمواصلة من حيث توقف', false);
          return;
        }
        throw new Error('تعذر إكمال التحميل');
      }
    };
  }

  private async hydratePersistentQueue() {
    try {
      const raw = localStorage.getItem(PERSISTENT_QUEUE_KEY);
      if (!raw) return;
      const entries: PersistedQueueEntry[] = JSON.parse(raw);
      if (!Array.isArray(entries) || entries.length === 0) return;

      const { AudioCacheService } = await import('../quran-platform/services/audioCacheService');

      for (const entry of entries) {
        if (entry.type !== 'quran-full-surah' || !entry.payload?.surahNumber || !entry.payload?.reciterId) continue;
        if (this.tasks.has(entry.id)) continue;

        const { surahNumber, reciterId } = entry.payload;
        const doneStatus = await AudioCacheService.getFullSurahOfflineStatus(reciterId, surahNumber);
        if (doneStatus.isDownloaded) continue;

        const partial = await AudioCacheService.getPartialDownloadStatus(reciterId, surahNumber);
        const loadedBytes = partial?.loadedBytes ?? entry.loadedBytes ?? 0;
        const totalBytes = partial?.totalBytes ?? entry.totalBytes ?? 0;
        const pct = totalBytes > 0 ? Math.min(99, Math.round((loadedBytes / totalBytes) * 100)) : entry.progress || 0;

        const restoredTask: DownloadTask = {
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
          execute: this.createRestoredFullSurahExecutor(surahNumber, reciterId)
        };

        this.tasks.set(restoredTask.id, restoredTask);
        if (this.isOnline && !restoredTask.pausedByUser) {
          this.startTaskExecution(restoredTask.id);
        }
      }
      this.emit('update', this.getTasks());
      this.persistQueue();
    } catch (e) {
      console.warn('Persistent download queue hydration skipped:', e);
    }
  }

  private handleOnline = () => {
    this.isOnline = true;
    this.tasks.forEach(task => {
      if ((task.status === 'paused' && !task.pausedByUser) || task.status === 'error') {
        this.resumeTask(task.id);
      }
    });
  };

  private handleOffline = () => {
    this.isOnline = false;
    this.tasks.forEach(task => {
      if (task.status === 'downloading') {
        this.pauseTask(task.id, 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
      }
    });
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      this.isOnline = navigator.onLine;
      if (this.isOnline) {
        this.tasks.forEach(task => {
          if (task.status === 'paused' && !task.pausedByUser) {
            this.resumeTask(task.id);
          }
        });
      }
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
      completedItems: task.initialProgress || 0,
      totalItems: task.totalItems || 100
    };
    this.tasks.set(task.id, newTask);
    this.persistQueue();
    this.emit('update', this.getTasks());

    if (this.isOnline) {
      this.startTaskExecution(task.id);
    } else {
      this.pauseTask(task.id, 'بانتظار توفر الإنترنت...', false);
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
    task.progress = percent !== undefined ? percent : Math.floor((completedItems / totalItems) * 100);
    if (loadedBytes !== undefined) task.loadedBytes = loadedBytes;
    if (totalBytes !== undefined) task.totalBytes = totalBytes;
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

    setTimeout(() => {
      if (this.tasks.get(taskId)?.status === 'completed') {
        this.tasks.delete(taskId);
        this.persistQueue();
        this.emit('update', this.getTasks());
      }
    }, 4500);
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

    if (!this.isOnline) {
      task.pausedByUser = false;
      task.status = 'paused';
      task.errorMsg = 'بانتظار عودة الإنترنت للمواصلة...';
      this.persistQueue();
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

    // Trigger optional browser-native Background Fetch if available (Chrome Android PWA)
    this.tryRegisterBackgroundFetch(task);

    try {
      await task.execute(task, abortController.signal);
      const latest = this.tasks.get(taskId);
      if (!abortController.signal.aborted && latest && latest.status === 'downloading') {
        this.completeTask(taskId);
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || e?.message === 'Aborted' || abortController.signal.aborted) {
        // Paused or cancelled cleanly; partial chunks are preserved in IndexedDB
      } else if (!navigator.onLine) {
        this.pauseTask(taskId, 'انقطع الإنترنت — محفوظ للمواصلة تلقائياً', false);
      } else {
        this.errorTask(taskId, e?.message || 'فشل التحميل');
      }
    } finally {
      this.updateWakeLock();
    }
  }

  private async tryRegisterBackgroundFetch(task: DownloadTask) {
    // Only register native SW BackgroundFetch for single full-surah audio if browser exposes it cleanly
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
      // Keep active stream in app, SW backgroundfetch acts strictly when supported on supported PWAs
      // We avoid duplicate bandwidth consumption by checking if get() already exists only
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
