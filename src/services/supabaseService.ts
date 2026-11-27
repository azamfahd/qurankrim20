import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ChatSession, UserSettings, Bookmark } from '../types';
import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SyncQueueService } from './syncQueueService';

// Defer Sync Queue Engine initialization past initial mount
if (typeof window !== 'undefined') {
  setTimeout(() => SyncQueueService.init(), 2000);
}

// Official published web URL
export const PUBLISHED_WEB_URL = 'https://qurankrim20.netlify.app';

// Set up Deep Link Listener for Supabase Auth on Android
if (Capacitor.isNativePlatform()) {
  App.addListener('appUrlOpen', async (data) => {
    try {
      try {
        const { Browser } = await import('@capacitor/browser');
        await Browser.close().catch(() => {});
      } catch {}

      const client = getSupabase();
      if (!client || !data.url) return;

      const rawUrl = data.url;
      console.log('App received deep link URL:', rawUrl);

      let code: string | null = null;
      let accessToken: string | null = null;
      let refreshToken: string | null = null;

      // Extract from query string (?...)
      const qIndex = rawUrl.indexOf('?');
      if (qIndex !== -1) {
        const queryStr = rawUrl.substring(qIndex + 1).split('#')[0];
        const searchParams = new URLSearchParams(queryStr);
        code = searchParams.get('code');
        if (!accessToken) accessToken = searchParams.get('access_token');
        if (!refreshToken) refreshToken = searchParams.get('refresh_token');
      }

      // Extract from hash fragment (#...)
      const hIndex = rawUrl.indexOf('#');
      if (hIndex !== -1) {
        const hashStr = rawUrl.substring(hIndex + 1);
        const hashParams = new URLSearchParams(hashStr);
        if (!code) code = hashParams.get('code');
        if (!accessToken) accessToken = hashParams.get('access_token');
        if (!refreshToken) refreshToken = hashParams.get('refresh_token');
      }

      // Exchange code for session (PKCE)
      if (code) {
        const { data: sessionData, error } = await client.auth.exchangeCodeForSession(code);
        if (error) console.error('Supabase code exchange error:', error);
        else console.log('Supabase session established successfully via code:', sessionData);
      } 
      // Set session directly (Implicit Flow)
      else if (accessToken && refreshToken) {
        const { data: sessionData, error } = await client.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken
        });
        if (error) console.error('Supabase setSession error:', error);
        else console.log('Supabase session established successfully via token:', sessionData);
      }
    } catch (e) {
      console.warn('Supabase deep link callback notice:', e);
    }
  });
}

// Default configured Supabase project credentials
const DEFAULT_SUPABASE_URL = 'https://khdqwdndcilpfbuijmtz.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_LAihxpT6MWENehy06nXP1w_jsLFKKZ3';

// Get Supabase credentials dynamically (supports environment variables, user configuration, and built-in defaults)
export const getSupabaseConfig = () => {
  let url = import.meta.env.VITE_SUPABASE_URL || (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_URL : '') || DEFAULT_SUPABASE_URL;
  let key = import.meta.env.VITE_SUPABASE_ANON_KEY || (typeof process !== 'undefined' ? process.env?.VITE_SUPABASE_ANON_KEY : '') || DEFAULT_SUPABASE_ANON_KEY;
  
  // Allow user override from localStorage if not configured in build
  try {
    const storedUrl = localStorage.getItem('supabase_custom_url');
    const storedKey = localStorage.getItem('supabase_custom_key');
    if (storedUrl && storedKey) {
      url = storedUrl;
      key = storedKey;
    }
  } catch {}

  return { url: url.trim(), key: key.trim() };
};

// Save Supabase credentials locally
export const saveSupabaseConfig = (url: string, key: string) => {
  try {
    if (url && key) {
      localStorage.setItem('supabase_custom_url', url.trim());
      localStorage.setItem('supabase_custom_key', key.trim());
    } else {
      localStorage.removeItem('supabase_custom_url');
      localStorage.removeItem('supabase_custom_key');
    }
    // Reset instance to re-initialize with new credentials
    supabaseInstance = null;
  } catch (e) {
    console.error('Failed to save Supabase config to storage:', e);
  }
};

// Lazy initialization of Supabase client
let supabaseInstance: SupabaseClient | null = null;

export const getSupabase = (): SupabaseClient | null => {
  const { url, key } = getSupabaseConfig();

  if (!url || !key || url === 'undefined' || key === 'undefined') {
    return null;
  }

  if (!supabaseInstance) {
    try {
      // Validate URL format before creating client
      const finalUrl = url.startsWith('http') ? url : `https://${url}`;
      supabaseInstance = createClient(finalUrl, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
    } catch (e) {
      console.error('Failed to initialize Supabase:', e);
      return null;
    }
  }
  return supabaseInstance;
};

// Exporting for backward compatibility
export const supabase = getSupabase();

export class SupabaseService {
  private static TABLE_SESSIONS = 'chat_sessions';
  private static TABLE_SETTINGS = 'user_settings';
  private static TABLE_BOOKMARKS = 'bookmarks';

  private static logError(context: string, error: any) {
    if (!error) return;
    const errMsg = error.message || String(error);
    const errCode = error.code || '';
    
    // PGRST116 is a "no rows returned" response for .single(), which is not an error we need to warn about
    if (errCode === 'PGRST116') return;

    if (
      errCode === '42P01' || 
      errMsg.includes('does not exist') || 
      errMsg.includes('JWT') ||
      errMsg.includes('API key') ||
      errMsg.includes('network') ||
      errMsg.includes('fetch')
    ) {
      console.warn(`[Supabase Safe Check] ${context} (This is normal if tables/auth are not yet configured in Supabase):`, errMsg);
    } else {
      console.warn(`[Supabase Service Warning] ${context}:`, error);
    }
  }

  static async signInWithGoogle() {
    const client = getSupabase();
    const isNative = Capacitor.isNativePlatform();

    if (!client) {
      // If in native app and Supabase credentials not set, open the published site directly
      if (isNative) {
        try {
          const { Browser } = await import('@capacitor/browser');
          await Browser.open({ url: `${PUBLISHED_WEB_URL}?action=login` });
          return { url: `${PUBLISHED_WEB_URL}?action=login` };
        } catch {
          window.open(`${PUBLISHED_WEB_URL}?action=login`, '_system');
          return { url: `${PUBLISHED_WEB_URL}?action=login` };
        }
      }
      throw new Error("قاعدة بيانات Supabase غير متصلة. يرجى إدخال بيانات الربط في الإعدادات أو فتح الموقع للمزامنة.");
    }

    const isIframe = typeof window !== 'undefined' && window.self !== window.top;

    let redirectTo = PUBLISHED_WEB_URL;
    if (isNative) {
      redirectTo = 'com.anisalqulub.app://auth';
    } else if (typeof window !== 'undefined' && window.location.origin) {
      const origin = window.location.origin;
      if (origin.includes('netlify.app') || origin.includes('localhost') || origin.includes('127.0.0.1')) {
        redirectTo = origin;
      }
    }
        
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        skipBrowserRedirect: isNative || isIframe // In native app or iframe, handle redirect cleanly without frame blocking
      }
    });

    if (error) throw error;

    // In native Android APK, use system browser to authenticate securely with Google
    if (isNative && data?.url) {
      try {
        const { Browser } = await import('@capacitor/browser');
        await Browser.open({ url: data.url });
      } catch (e) {
        window.open(data.url, '_system');
      }
    } else if (isIframe && data?.url) {
      // Inside an iframe, Google OAuth consent is blocked by X-Frame-Options: DENY. Open in a new window for seamless login.
      window.open(data.url, '_blank');
    }

    return data;
  }

  static async signOut() {
    const client = getSupabase();
    if (!client) return;
    const { error } = await client.auth.signOut();
    if (error) throw error;
  }

  static onAuthStateChange(callback: (user: any) => void) {
    const client = getSupabase();
    if (!client) {
      // Trigger callback with null asynchronously to let guest mode load
      setTimeout(() => callback(null), 0);
      return { data: { subscription: { unsubscribe: () => {} } } };
    }
    return client.auth.onAuthStateChange((event, session) => {
      callback(session?.user || null);
    });
  }

  static async saveSessions(userId: string, sessions: ChatSession[]): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client || !navigator.onLine) {
      for (const session of sessions) {
        await SyncQueueService.enqueue('session', session, userId);
      }
      return;
    }

    try {
      for (const session of sessions) {
        const { error } = await client
          .from(this.TABLE_SESSIONS)
          .upsert({
            id: session.id,
            user_id: userId,
            date: session.date || Date.now(),
            preview: session.preview || session.title || '',
            messages: session.messages, // Pass object directly for JSONB compatibility
          });
        if (error) {
          await SyncQueueService.enqueue('session', session, userId);
        }
      }
    } catch (error) {
      this.logError('saveSessions', error);
      for (const session of sessions) {
        await SyncQueueService.enqueue('session', session, userId);
      }
    }
  }

  static async loadSessions(userId: string): Promise<ChatSession[] | null> {
    if (!userId) return null;
    const client = getSupabase();
    if (!client) return null;

    try {
      const { data, error } = await client
        .from(this.TABLE_SESSIONS)
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: false });

      if (error) throw error;

      return data.map(item => {
        const msgs = typeof item.messages === 'string' ? JSON.parse(item.messages) : item.messages;
        const firstUser = Array.isArray(msgs) ? msgs.find((m: any) => m.type === 'user' || m.role === 'user') : null;
        const fallbackTitle = firstUser?.content ? (firstUser.content.length > 50 ? firstUser.content.substring(0, 50) + "..." : firstUser.content) : "حوار وتأمل قرآني";
        
        return {
          id: item.id,
          date: item.date || Date.now(),
          title: item.title || fallbackTitle,
          preview: item.preview || fallbackTitle,
          messages: msgs || [],
          createdAt: item.created_at ? new Date(item.created_at).getTime() : item.date,
          updatedAt: item.updated_at ? new Date(item.updated_at).getTime() : item.date,
        };
      });
    } catch (error) {
      this.logError('loadSessions', error);
      return null;
    }
  }

  static async saveUserSettings(userId: string, settings: UserSettings): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client || !navigator.onLine) {
      await SyncQueueService.enqueue('settings', settings, userId);
      return;
    }

    try {
      const locationData = settings.location ? { ...settings.location } as any : {};
      if (settings.analysisStyle) {
        locationData.analysisStyle = settings.analysisStyle;
      }

      const { error } = await client
        .from(this.TABLE_SETTINGS)
        .upsert({
          user_id: userId,
          username: settings.username,
          email: settings.email,
          model: settings.model,
          creativity_level: settings.creativityLevel,
          reciter: settings.reciter,
          bookmarks: settings.bookmarks || [],
          location: Object.keys(locationData).length > 0 ? locationData : null,
          last_updated: settings.lastUpdated || new Date().toISOString()
        });

      if (error) {
        await SyncQueueService.enqueue('settings', settings, userId);
      }
    } catch (error) {
      this.logError('saveUserSettings', error);
      await SyncQueueService.enqueue('settings', settings, userId);
    }
  }

  static async loadUserSettings(userId: string): Promise<Partial<UserSettings> | null> {
    if (!userId) return null;
    const client = getSupabase();
    if (!client) return null;

    try {
      const { data, error } = await client
        .from(this.TABLE_SETTINGS)
        .select('*')
        .eq('user_id', userId)
        .single();

      if (error) return null;

      const locationObj = typeof data.location === 'string' ? JSON.parse(data.location) : (data.location || undefined);
      let analysisStyle = 'smart_adaptive';
      let realLocation = locationObj;

      if (locationObj && typeof locationObj === 'object' && 'analysisStyle' in locationObj) {
        analysisStyle = locationObj.analysisStyle;
        const { analysisStyle: _, ...rest } = locationObj;
        realLocation = Object.keys(rest).length > 0 ? rest : undefined;
      }

      return {
        username: data.username,
        email: data.email,
        model: data.model,
        creativityLevel: data.creativity_level,
        reciter: data.reciter || 'ar.faresabbad',
        bookmarks: typeof data.bookmarks === 'string' ? JSON.parse(data.bookmarks) : (data.bookmarks || []),
        location: realLocation,
        analysisStyle: analysisStyle,
        lastUpdated: data.last_updated
      };
    } catch (error) {
      this.logError('loadUserSettings', error);
      return null;
    }
  }

  static async deleteSession(sessionId: string): Promise<void> {
    const client = getSupabase();
    if (!client) return;

    try {
      await client
        .from(this.TABLE_SESSIONS)
        .delete()
        .eq('id', sessionId);
    } catch (error) {
      this.logError('deleteSession', error);
    }
  }

  static async clearAllSessions(userId: string): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client) return;

    try {
      await client
        .from(this.TABLE_SESSIONS)
        .delete()
        .eq('user_id', userId);
    } catch (error) {
      this.logError('clearAllSessions', error);
    }
  }

  static async saveBookmark(userId: string, bookmark: Bookmark): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client) return;

    try {
      await client
        .from(this.TABLE_BOOKMARKS)
        .upsert({
          id: bookmark.id,
          user_id: userId,
          verse: bookmark.verse,
          date_added: bookmark.dateAdded,
        });
    } catch (error) {
      this.logError('saveBookmark', error);
    }
  }

  static async getBookmarks(userId: string): Promise<Bookmark[]> {
    if (!userId) return [];
    const client = getSupabase();
    if (!client) return [];

    try {
      const { data, error } = await client
        .from(this.TABLE_BOOKMARKS)
        .select('*')
        .eq('user_id', userId)
        .order('date_added', { ascending: false });

      if (error) throw error;

      return data.map(item => {
        let parsedVerse = item.verse;
        if (typeof item.verse === 'string') {
          try {
            parsedVerse = JSON.parse(item.verse);
          } catch (e) {
            console.error('Error parsing verse JSON:', e);
          }
        }
        
        return {
          id: item.id,
          verse: parsedVerse,
          dateAdded: item.date_added,
        };
      });
    } catch (error) {
      this.logError('getBookmarks', error);
      return [];
    }
  }

  static async deleteBookmark(userId: string, bookmarkId: string): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client) return;

    try {
      await client
        .from(this.TABLE_BOOKMARKS)
        .delete()
        .eq('id', bookmarkId)
        .eq('user_id', userId);
    } catch (error) {
      this.logError('deleteBookmark', error);
    }
  }

  static async migrateLocalGuestData(realUserId: string, localSessions: ChatSession[], localSettings: UserSettings): Promise<void> {
    if (!realUserId) return;

    const client = getSupabase();
    if (!client) return;

    try {
      // 1. Check if the logged-in user already has settings in Supabase
      const { data: existingSettings, error: err } = await client
        .from(this.TABLE_SETTINGS)
        .select('*')
        .eq('user_id', realUserId)
        .single();

      // If user doesn't have settings, we save the migrated settings
      if (err || !existingSettings) {
        await this.saveUserSettings(realUserId, {
          ...localSettings,
          username: localSettings.username === 'زائر مؤقت' ? 'مستخدم جديد' : localSettings.username,
          lastUpdated: new Date().toISOString()
        });
      }

      // 2. Upload any local guest sessions to Supabase
      if (localSessions && localSessions.length > 0) {
        await this.saveSessions(realUserId, localSessions);
      }

      // 3. Upload any local bookmarks to Supabase
      if (localSettings.bookmarks && localSettings.bookmarks.length > 0) {
        for (const b of localSettings.bookmarks) {
          await this.saveBookmark(realUserId, b);
        }
      }
    } catch (error) {
      this.logError('migrateLocalGuestData', error);
    }
  }

  static async registerUser(userId: string, metadata: any, settings: UserSettings): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client) return;

    try {
      const locationData = settings.location ? { ...settings.location } as any : {};
      if (settings.analysisStyle) {
        locationData.analysisStyle = settings.analysisStyle;
      }

      await client
        .from(this.TABLE_SETTINGS)
        .upsert({
          user_id: userId,
          username: settings.username || 'Guest',
          email: settings.email || '',
          model: settings.model || 'gemini-3.5-flash',
          creativity_level: settings.creativityLevel ?? 0.5,
          reciter: settings.reciter || 'ar.faresabbad',
          bookmarks: settings.bookmarks || [],
          location: Object.keys(locationData).length > 0 ? locationData : null,
          last_active: metadata.lastActive,
          user_agent: metadata.userAgent,
          language: metadata.language,
          is_installed: metadata.isInstalled,
          platform: metadata.platform,
          last_updated: new Date().toISOString()
        });
    } catch (error) {
      this.logError('registerUser', error);
    }
  }

  static async updateUserInstallStatus(userId: string, isInstalled: boolean): Promise<void> {
    if (!userId) return;
    const client = getSupabase();
    if (!client) return;

    try {
      await client
        .from(this.TABLE_SETTINGS)
        .update({
          is_installed: isInstalled,
          last_updated: new Date().toISOString()
        })
        .eq('user_id', userId);
    } catch (error) {
      this.logError('updateUserInstallStatus', error);
    }
  }
}
