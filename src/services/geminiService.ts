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
    if (key && typeof key === 'string') {
      const cleaned = key.replace(/\s+/g, '').trim();
      if (cleaned.length > 0 && cleaned !== 'undefined' && cleaned !== 'null') {
        return cleaned;
      }
    }
    return undefined;
  }

  private resolveServerChatEndpoints(): string[] {
    const isNative = Capacitor.isNativePlatform();
    const publishedFunctionEndpoint = 'https://qurankrim20.netlify.app/.netlify/functions/ai-chat';
    const publishedApiEndpoint = 'https://qurankrim20.netlify.app/api/ai/chat';

    if (isNative) {
      return [publishedFunctionEndpoint, publishedApiEndpoint];
    }

    const origin =
      typeof window !== 'undefined' &&
      window.location.origin &&
      !window.location.origin.includes('about:blank') &&
      window.location.protocol.startsWith('http')
        ? window.location.origin.replace(/\/$/, '')
        : null;

    const isPublishedOrigin = origin === 'https://qurankrim20.netlify.app';
    const candidates = [
      ...(isPublishedOrigin
        ? ['/.netlify/functions/ai-chat', '/api/ai/chat']
        : ['/api/ai/chat', '/.netlify/functions/ai-chat']),
      !isPublishedOrigin ? publishedFunctionEndpoint : null,
      !isPublishedOrigin ? publishedApiEndpoint : null,
    ].filter(Boolean) as string[];

    return Array.from(new Set(candidates));
  }

  private async callGeminiDirectWithUserKey(
    userApiKey: string,
    sanitizedMessage: string,
    style: string,
    history?: ChatMessage[]
  ): Promise<any> {
    const contents: any[] = [];
    if (history && history.length > 0) {
      for (const msg of history.slice(-6)) {
        if (msg.type === 'user') {
          contents.push({ role: 'user', parts: [{ text: msg.content || '' }] });
        } else if (msg.type === 'ai' && msg.data) {
          contents.push({
            role: 'model',
            parts: [{
              text: JSON.stringify({
                title: msg.data.title,
                summary: msg.data.summary,
                verses: (msg.data.verses || []).map((v: any) => ({
                  surah: v.surahNumber,
                  ayah: v.ayahNumber
                }))
              })
            }]
          });
        }
      }
    }

    contents.push({
      role: 'user',
      parts: [{ text: `${sanitizedMessage}\n\n[النمط المطلوب بدقة: ${style}]` }]
    });

    const systemText =
      'أنت "أنيس القلوب"، رفيق قرآني حكيم ومتدبر. أجب عن سؤال المستخدم بآيات قرآنية دقيقة من المصحف برواية حفص مع تفسير ميسر وتدبر عميق وتطبيق واقعي في JSON مطابق للمخطط المطلوب فقط.';

    const responseSchema = {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING' },
        introMessage: { type: 'STRING' },
        verseMappings: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              surahNumber: { type: 'INTEGER' },
              ayahNumber: { type: 'INTEGER' },
              arabicText: { type: 'STRING' },
              tafsir: { type: 'STRING' },
              tadabbur: { type: 'STRING' }
            },
            required: ['surahNumber', 'ayahNumber', 'arabicText', 'tafsir', 'tadabbur']
          }
        },
        tafakkur: { type: 'STRING' },
        summary: { type: 'STRING' }
      },
      required: ['title', 'introMessage', 'verseMappings', 'tafakkur', 'summary']
    };

    const candidateModels = ['gemini-2.5-flash', 'gemini-3-flash-preview', 'gemini-2.0-flash'];
    let lastErrMsg = '';

    for (const modelName of candidateModels) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 25000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': userApiKey
            },
            signal: controller.signal,
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemText }] },
              contents,
              generationConfig: {
                temperature: this.settings.creativityLevel ?? 0.5,
                responseMimeType: 'application/json',
                responseSchema
              }
            })
          }
        );
        clearTimeout(timer);

        const data = await res.json().catch(() => null);
        if (!res.ok) {
          const apiErr = data?.error?.message || `HTTP ${res.status}`;
          if (
            res.status === 403 ||
            apiErr.includes('API key not valid') ||
            apiErr.includes('API_KEY_INVALID')
          ) {
            throw new Error('INVALID_API_KEY');
          }
          if (res.status === 429) {
            throw new Error('تم تجاوز حصة مفتاح API المدخل حالياً. يرجى المحاولة بعد قليل.');
          }
          lastErrMsg = apiErr;
          continue;
        }

        const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) continue;

        let text = rawText.trim();
        if (text.startsWith('```json')) text = text.slice(7);
        else if (text.startsWith('```')) text = text.slice(3);
        if (text.endsWith('```')) text = text.slice(0, -3);
        const start = text.indexOf('{');
        const end = text.lastIndexOf('}');
        if (start !== -1 && end >= start) text = text.slice(start, end + 1);
        return JSON.parse(text);
      } catch (err: any) {
        clearTimeout(timer);
        if (err?.message === 'INVALID_API_KEY' || err?.message?.includes('حصة مفتاح')) {
          throw err;
        }
        lastErrMsg = err?.message || lastErrMsg;
      }
    }

    throw new Error(lastErrMsg || 'تعذر الاتصال بخدمة Gemini عبر المفتاح المخصص.');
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
        timeoutId = setTimeout(() => controller.abort(), 35000);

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

    // If user explicitly provided their own Gemini API key and all proxy endpoints failed/timed out,
    // fall back directly to Gemini REST API using only the user's own key.
    if (!aiResult && customUserKey) {
      aiResult = await this.callGeminiDirectWithUserKey(
        customUserKey,
        sanitizedMessage,
        style,
        history
      );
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
