import { QuranResponse, UserSettings, Verse, ChatMessage } from '../types';
import { Capacitor } from '@capacitor/core';
import { QuranDataService } from './quranDataService';

const LEGACY_SYNCED_KEY_STORAGE = 'anis_synced_default_gemini_key';

// Clean up any legacy cached server key from earlier versions
if (typeof localStorage !== 'undefined') {
  try {
    localStorage.removeItem(LEGACY_SYNCED_KEY_STORAGE);
  } catch {}
}

export class QuranChatSession {
  private model: string;
  private settings: UserSettings;

  constructor(settings: UserSettings) {
    this.settings = settings;
    const smartDefaultModel = 'gemini-3.8-flash';
    this.model = settings.model || settings.geminiModel || smartDefaultModel;
  }

  private getCustomUserKey(): string | undefined {
    const key = this.settings.apiKey;
    if (
      key &&
      typeof key === 'string' &&
      key.trim().length > 0 &&
      key.trim() !== 'undefined' &&
      key.trim() !== 'null'
    ) {
      return key.trim();
    }
    return undefined;
  }

  private resolveServerChatEndpoints(): string[] {
    const isNative = Capacitor.isNativePlatform();
    const publishedEndpoint = 'https://qurankrim20.netlify.app/api/ai/chat';

    if (isNative) {
      return [publishedEndpoint];
    }

    const origin =
      typeof window !== 'undefined' &&
      window.location.origin &&
      !window.location.origin.includes('about:blank') &&
      window.location.protocol.startsWith('http')
        ? window.location.origin.replace(/\/$/, '')
        : null;

    const candidates = [
      '/api/ai/chat',
      origin && origin !== 'https://qurankrim20.netlify.app' ? publishedEndpoint : null,
    ].filter(Boolean) as string[];

    return Array.from(new Set(candidates));
  }

  async sendMessage(
    userMessage: string,
    username?: string,
    history?: ChatMessage[],
    onProgress?: (stage: 'thinking' | 'mapping' | 'verifying' | 'formatting') => void
  ): Promise<QuranResponse> {
    const sanitizedMessage = (userMessage || '').trim();
    if (!sanitizedMessage) {
      throw new Error("لا يمكن إرسال طلب فارغ. يرجى كتابة أطروحتك أو سؤالك القرآني.");
    }
    if (sanitizedMessage.length > 3000) {
      throw new Error("تجاوزت الرسالة الحد الأقصى المسموح به (3000 حرف). يرجى اختصار النص.");
    }

    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (!isOnline) {
      throw new Error("يتطلب المساعد القرآني الذكي اتصالاً نشطاً بالإنترنت لتقديم الإجابة السحابية المباشرة. يرجى الاتصال بالإنترنت والمحاولة مجدداً.");
    }

    if (onProgress) onProgress('thinking');

    const style = this.settings.analysisStyle || 'smart_adaptive';
    const customUserKey = this.getCustomUserKey();
    const uniqueEndpoints = this.resolveServerChatEndpoints();

    let aiResult: any = null;
    let lastServerError: string | null = null;

    for (const endpointUrl of uniqueEndpoints) {
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (customUserKey) {
          headers['x-user-gemini-key'] = customUserKey;
        }

        const controller = new AbortController();
        timeoutId = setTimeout(() => controller.abort(), 45000);

        const response = await fetch(endpointUrl, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            userMessage: sanitizedMessage,
            history: (history || []).map(h => ({
              role: h.type === 'user' ? 'user' : 'model',
              content: h.content,
              data: h.data
            })),
            settings: {
              model: this.model,
              creativityLevel: this.settings.creativityLevel,
              analysisStyle: style
            },
            style,
            username
          })
        });

        clearTimeout(timeoutId);

        const contentType = (response.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html')) {
          continue;
        }

        const jsonResult = await response.json().catch(() => null);

        if (response.ok && jsonResult && jsonResult.success && jsonResult.data) {
          aiResult = jsonResult.data;
          break;
        }

        if (jsonResult?.error) {
          if (jsonResult.error === 'INVALID_API_KEY') {
            throw new Error("INVALID_API_KEY");
          }
          if (response.status === 429) {
            throw new Error(jsonResult.error);
          }
          if (jsonResult.error === 'NO_API_KEY') {
            lastServerError = "خدمة الذكاء الاصطناعي غير مهيأة بمفتاح خادم حالياً.";
            continue;
          }
          lastServerError = jsonResult.error;
        }
      } catch (endpointErr: any) {
        if (timeoutId) clearTimeout(timeoutId);
        if (
          endpointErr?.message === 'INVALID_API_KEY' ||
          endpointErr?.message?.includes('الحد الأقصى')
        ) {
          throw endpointErr;
        }
        console.warn(`[GeminiService] Server endpoint ${endpointUrl} failed, trying next...`, endpointErr);
        if (endpointErr?.name === 'AbortError') {
          lastServerError = "استغرق الخادم وقتاً طويلاً للاستجابة (timeout).";
        }
      }
    }

    if (!aiResult) {
      throw new Error(
        lastServerError ||
          "تعذر الاتصال بخادم الذكاء الاصطناعي حالياً. يرجى التحقق من اتصالك بالإنترنت والمحاولة مرة أخرى."
      );
    }

    try {
      if (onProgress) onProgress('verifying');

      const verifiedVerses: Verse[] = await Promise.all(
        (aiResult.verseMappings || []).map(async (mapping: any) => {
          try {
            const [arabicText, surahName] = await Promise.all([
              QuranDataService.fetchVerifiedVerse(mapping.surahNumber, mapping.ayahNumber),
              QuranDataService.fetchSurahName(mapping.surahNumber)
            ]);

            const finalArabicText = arabicText || mapping.arabicText || "عذراً، تعذر جلب نص الآية الكريمة.";

            return {
              text: finalArabicText,
              arabicText: finalArabicText,
              surah: surahName,
              surahName,
              number: mapping.ayahNumber,
              surahNumber: mapping.surahNumber,
              ayahNumber: mapping.ayahNumber,
              tafsir: mapping.tafsir,
              tadabbur: mapping.tadabbur,
            };
          } catch {
            const fallbackSurah = await QuranDataService.fetchSurahName(mapping.surahNumber);
            const fallbackText = mapping.arabicText || "عذراً، تعذر جلب نص الآية الكريمة.";
            return {
              text: fallbackText,
              arabicText: fallbackText,
              surah: fallbackSurah,
              surahName: fallbackSurah,
              number: mapping.ayahNumber,
              surahNumber: mapping.surahNumber,
              ayahNumber: mapping.ayahNumber,
              tafsir: mapping.tafsir,
              tadabbur: mapping.tadabbur,
            };
          }
        })
      ).then(results => results.filter(v => v !== null) as Verse[]);

      if (onProgress) onProgress('formatting');

      const finalResult: QuranResponse = {
        title: aiResult.title,
        introMessage: aiResult.introMessage,
        verses: verifiedVerses,
        tafakkur: aiResult.tafakkur,
        summary: aiResult.summary,
        analysisStyle: style
      };

      return finalResult;
    } catch (error: any) {
      console.warn("[GeminiService] Error formatting response:", error);
      throw error;
    }
  }
}
