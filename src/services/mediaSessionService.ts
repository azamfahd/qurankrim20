export interface MediaMetadataInfo {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
}

export interface MediaSessionCallbacks {
  onPlay?: () => void;
  onPause?: () => void;
  onSeek?: (details: MediaSessionActionDetails) => void;
  onPrevious?: () => void;
  onNext?: () => void;
  onStop?: () => void;
}

interface NativeBackgroundAudioBridge {
  start?: (title: string, artist: string) => void;
  update?: (title: string, artist: string, playing: boolean) => void;
  stop?: () => void;
}

/**
 * Service to manage Background Audio Playback, Android MediaSession integration,
 * and native Android Foreground Media Service bridge so audio continues seamlessly
 * when exiting the app or turning off the phone screen.
 */
export class MediaSessionService {
  private static isPlaying = false;
  private static lastInfo: MediaMetadataInfo = {
    title: 'أنيس القلوب',
    artist: 'القرآن الكريم',
    album: 'أنيس القلوب - رفيقك القرآني',
  };

  private static getNativeBridge(): NativeBackgroundAudioBridge | null {
    if (typeof window === 'undefined') return null;
    const bridge = (window as any).AnisBackgroundAudio as NativeBackgroundAudioBridge | undefined;
    return bridge || null;
  }

  private static resolveDefaultArtwork(): string {
    if (typeof window !== 'undefined' && window.location?.origin && window.location.origin.startsWith('http')) {
      return `${window.location.origin}/icons/icon-512.png`;
    }
    return 'icons/icon-512.png';
  }

  /**
   * Set up MediaSession metadata & action handlers for Android/Web Lock Screen controls
   */
  public static updateMetadata(info: MediaMetadataInfo, callbacks?: MediaSessionCallbacks) {
    this.lastInfo = {
      title: info.title || 'أنيس القلوب',
      artist: info.artist || 'القرآن الكريم والأذكار',
      album: info.album || 'أنيس القلوب - رفيقك القرآني',
      artworkUrl: info.artworkUrl,
    };

    if (this.isPlaying) {
      try {
        this.getNativeBridge()?.update?.(this.lastInfo.title, this.lastInfo.artist, true);
      } catch {}
    }

    if (!('mediaSession' in navigator)) return;

    try {
      const defaultArtwork = info.artworkUrl || this.resolveDefaultArtwork();

      navigator.mediaSession.metadata = new MediaMetadata({
        title: this.lastInfo.title,
        artist: this.lastInfo.artist,
        album: this.lastInfo.album,
        artwork: [
          { src: defaultArtwork, sizes: '96x96', type: 'image/png' },
          { src: defaultArtwork, sizes: '128x128', type: 'image/png' },
          { src: defaultArtwork, sizes: '192x192', type: 'image/png' },
          { src: defaultArtwork, sizes: '512x512', type: 'image/png' },
        ],
      });

      if (callbacks) {
        this.setActionHandlers(callbacks);
      }
    } catch (e) {
      console.warn('MediaSession metadata error:', e);
    }
  }

  /**
   * Register system lock screen media controls (Play, Pause, Seek, Next, Prev)
   */
  public static setActionHandlers(callbacks: MediaSessionCallbacks) {
    if (!('mediaSession' in navigator)) return;

    const actionMap: [MediaSessionAction, ((details: MediaSessionActionDetails) => void) | undefined][] = [
      ['play', callbacks.onPlay],
      ['pause', callbacks.onPause],
      ['stop', callbacks.onStop || callbacks.onPause],
      ['previoustrack', callbacks.onPrevious],
      ['nexttrack', callbacks.onNext],
      ['seekto', callbacks.onSeek],
    ];

    for (const [action, handler] of actionMap) {
      try {
        if (handler) {
          navigator.mediaSession.setActionHandler(action, handler);
        } else {
          navigator.mediaSession.setActionHandler(action, null);
        }
      } catch {
        // Some actions might not be supported on all browser engines
      }
    }
  }

  /**
   * Update current playback position state in Android/Web Lock Screen bar
   */
  public static updatePositionState(duration: number, currentTime: number, playbackRate = 1.0) {
    if (!('mediaSession' in navigator) || !('setPositionState' in navigator.mediaSession)) return;
    try {
      if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0 && typeof currentTime === 'number' && Number.isFinite(currentTime) && currentTime >= 0) {
        navigator.mediaSession.setPositionState({
          duration: Math.max(0, duration),
          playbackRate: Math.max(0.5, Math.min(2.0, playbackRate)),
          position: Math.min(currentTime, duration),
        });
      }
    } catch {
      // Ignore position state errors
    }
  }

  /**
   * Update playback state (playing / paused / none) and synchronize native Android Foreground Service
   */
  public static setPlaybackState(state: 'playing' | 'paused' | 'none') {
    this.isPlaying = state === 'playing';

    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = state;
      } catch {}
    }

    try {
      const bridge = this.getNativeBridge();
      if (!bridge) return;
      if (state === 'playing') {
        bridge.start?.(this.lastInfo.title, this.lastInfo.artist);
      } else {
        bridge.stop?.();
      }
    } catch {}
  }
}
