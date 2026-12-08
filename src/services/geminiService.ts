import { QuranResponse, UserSettings, Verse, ChatMessage } from '../types';
import { Capacitor } from '@capacitor/core';
import { QuranDataService } from './quranDataService';

export const SYNCED_KEY_STORAGE = 'anis_synced_default_gemini_key';

export function getPrioritizedGeminiKey(userCustomKey?: string): string {
  if (userCustomKey && typeof userCustomKey === 'string' && userCustomKey.trim().length > 0 && userCustomKey !== 'undefined' && userCustomKey !== 'null') {
    return userCustomKey.trim();
  }
  const viteKey = (import.meta.env.VITE_GEMINI_API_KEY as string) || '';
  if (viteKey && typeof viteKey === 'string' && viteKey.trim().length > 0 && viteKey !== 'undefined' && viteKey !== 'null') {
    return viteKey.trim();
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const syncedKey = localStorage.getItem(SYNCED_KEY_STORAGE);
      if (syncedKey && typeof syncedKey === 'string' && syncedKey.trim().length > 0) {
        return syncedKey.trim();
      }
    } catch {}
  }
  return '';
}

export async function syncDefaultApiKeyFromWeb(): Promise<string | null> {
  const endpoints = [
    '/api/ai/key',
    'https://qurankrim20.netlify.app/api/ai/key'
  ];

  for (const url of endpoints) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeout);

      if (res.ok) {
        const data = await res.json();
        if (data && data.key && typeof data.key === 'string' && data.key.trim().length > 0) {
          const validKey = data.key.trim();
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(SYNCED_KEY_STORAGE, validKey);
          }
          return validKey;
        }
      }
    } catch {}
  }
  return null;
}

export class QuranChatSession {
  private model: string;
  private settings: UserSettings;

  constructor(settings: UserSettings) {
    this.settings = settings;
    const smartDefaultModel = 'gemini-3.8-flash';
    this.model = settings.model || settings.geminiModel || smartDefaultModel;
  }

  private cleanAndParseJSON(rawText: string): any {
    let text = rawText.trim();
    if (text.startsWith("```json")) {
      text = text.substring(7);
    } else if (text.startsWith("```")) {
      text = text.substring(3);
    }
    if (text.endsWith("```")) {
      text = text.substring(0, text.length - 3);
    }
    text = text.trim();

    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace >= firstBrace) {
      text = text.substring(firstBrace, lastBrace + 1);
    }
    return JSON.parse(text);
  }

  private async generateDirectClientResponse(
    userMessage: string, 
    username?: string, 
    history?: ChatMessage[],
    style: string = 'smart_adaptive',
    apiKeyToUse?: string
  ): Promise<any> {
    const key = getPrioritizedGeminiKey(apiKeyToUse || this.settings.apiKey);
    if (!key) {
      throw new Error("NO_API_KEY_FOUND");
    }

    const { GoogleGenAI, Type, ThinkingLevel } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey: key });

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: "عنوان احترافي، بليغ، وعميق يلخص جوهر الإجابة أو الحالة الروحية حسب النمط المختار.",
        },
        introMessage: {
          type: Type.STRING,
          description: "المدخل الاستبصاري الذكي (لب الموضوع): ابدأ مباشرة وبدون مقدمات إنشائية بتشخيص دقيق وسريع لجوهر السؤال أو الحالة النفسية/الفكرية في 2 إلى 3 جمل مكثفة وممتلئة بالبصيرة توضح كيف عالج القرآن هذا الأصل بدقة.",
        },
        verseMappings: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              surahNumber: { type: Type.INTEGER },
              ayahNumber: { type: Type.INTEGER },
              arabicText: { type: Type.STRING, description: "نص الآية الكريمة بالكامل بشكل دقيق بالرسم العثماني أو الإملائي الصحيح كنسخة احتياطية سريعة وموثوقة." },
              tafsir: { type: Type.STRING, description: "التفسير: بيان ميسر وواضح لمعاني المفردات وجوهر الآية بأسلوب حديث يفهمه الجميع دون تعقيد." },
              tadabbur: { type: Type.STRING, description: "التدبر: إشراقة وجدانية وتأمل عميق يربط الآية بحال السائل وواقعه." },
            },
            required: ["surahNumber", "ayahNumber", "arabicText", "tafsir", "tadabbur"]
          },
          description: "قائمة منتقاة بعناية بالآيات القرآنية الأكثر صلة ومركزية في صلب الموضوع.",
        },
        tafakkur: {
          type: Type.STRING,
          description: "التفكر والعمل والتطبيق الواقعي: تحويل الآية إلى تطبيق سلوكي ومثال معاش حي.",
        },
        summary: {
          type: Type.STRING,
          description: "القاعدة القرآنية الذهبية والخلاصة العبقرية (The Golden Rule).",
        },
      },
      required: ["title", "introMessage", "verseMappings", "tafakkur", "summary"]
    };

    const systemInstruction = `
      You are "أنيس القلوب" (Anis Al-Qulub), a profoundly wise, deeply compassionate, and masterfully knowledgeable Quranic Companion, Spiritual Strategist, and Classical Arabic Scholar.
      Active Analysis Mode: "${style}".
      GOLDEN RULES:
      1. ONLY recommend verses from the 114 Surahs of the Holy Quran.
      2. Ensure 100% accuracy of Surah names, numbers (1-114), and verse numbers.
      3. Arabic Prose: Eloquent Modern Classical Arabic (فصحى راقية).
    `;

    const contents: any[] = [];
    if (history && history.length > 0) {
      const relevantHistory = history.slice(-8);
      for (const msg of relevantHistory) {
        if (msg.type === 'user' || msg.role === 'user') {
          contents.push({ role: 'user', parts: [{ text: msg.content || '' }] });
        } else if ((msg.type === 'ai' || msg.role === 'ai' || msg.role === 'model') && msg.data) {
          const condensed = {
            title: msg.data.title,
            summary: msg.data.summary,
            verses: (msg.data.verses || []).map((v: any) => ({
              surah: v.surahNumber,
              ayah: v.ayahNumber
            }))
          };
          contents.push({ role: 'model', parts: [{ text: JSON.stringify(condensed) }] });
        }
      }
    }

    contents.push({ role: 'user', parts: [{ text: `${userMessage}\n\n[النمط المطلوب بدقة: ${style}]` }] });

    const normalizeModel = (m?: string) => {
      if (!m) return 'gemini-3.8-flash';
      if (m.includes('pro')) return 'gemini-3.1-pro-preview';
      if (m.includes('3.7')) return 'gemini-3.7-flash';
      if (m.includes('3.6')) return 'gemini-3.6-flash';
      if (m.includes('3.5')) return 'gemini-3.5-flash';
      if (m.includes('lite')) return 'gemini-3.1-flash-lite';
      return 'gemini-3.8-flash';
    };

    const requestedModel = normalizeModel(this.model);
    const candidateModels = Array.from(new Set([
      requestedModel,
      'gemini-3.8-flash',
      'gemini-3.7-flash',
      'gemini-3.6-flash',
      'gemini-3.5-flash',
      'gemini-3.1-flash-lite',
      'gemini-flash-latest',
      'gemini-3.1-pro-preview'
    ]));

    let lastError: any = null;

    for (const modelName of candidateModels) {
      try {
        const modelConfig: any = {
          systemInstruction,
          responseMimeType: "application/json",
          responseSchema,
          temperature: this.settings.creativityLevel ?? 0.5,
        };

        if (modelName.includes('pro')) {
          modelConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.HIGH };
        }

        const response = await ai.models.generateContent({
          model: modelName,
          contents,
          config: modelConfig,
        });

        if (response && response.text) {
          return this.cleanAndParseJSON(response.text);
        }
      } catch (err: any) {
        lastError = err;
      }
    }

    throw lastError || new Error("Failed client generation");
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
    let aiResult: any = null;
    let prioritizedKey = getPrioritizedGeminiKey(this.settings.apiKey);

    if (!prioritizedKey) {
      try {
        const synced = await syncDefaultApiKeyFromWeb();
        if (synced) prioritizedKey = synced;
      } catch {}
    }

    // Try server-side proxy first
    const candidateEndpoints = [
      typeof window !== 'undefined' && window.location.origin && !window.location.origin.includes('about:blank') ? `${window.location.origin.replace(/\/$/, '')}/api/ai/chat` : null,
      '/api/ai/chat',
      'https://qurankrim20.netlify.app/api/ai/chat'
    ].filter(Boolean) as string[];

    const uniqueEndpoints = Array.from(new Set(candidateEndpoints));

    for (const endpointUrl of uniqueEndpoints) {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (prioritizedKey) headers['x-user-gemini-key'] = prioritizedKey;

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 12000);

        const response = await fetch(endpointUrl, {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            userMessage,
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

        if (response.ok) {
          const jsonResult = await response.json();
          if (jsonResult && jsonResult.success && jsonResult.data) {
            aiResult = jsonResult.data;
            break;
          }
        }
      } catch (endpointErr) {
        console.warn(`[GeminiService] Server endpoint ${endpointUrl} failed, trying next...`, endpointErr);
      }
    }

    // If server proxy failed, fallback to direct client-side call if prioritizedKey is available
    if (!aiResult && prioritizedKey) {
      try {
        console.info("[GeminiService] Fallback to direct client AI generation...");
        aiResult = await this.generateDirectClientResponse(userMessage, username, history, style, prioritizedKey);
      } catch (clientFallbackErr) {
        console.warn("[GeminiService] Client fallback also failed:", clientFallbackErr);
      }
    }

    if (!aiResult) {
      throw new Error("لم يتم العثور على مفتاح Gemini API صالح، أو تعذر الاتصال بالخادم. يرجى إدخال مفتاحك في إعدادات التطبيق للاستفادة من المساعد الذكي.");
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
          } catch (e) {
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
