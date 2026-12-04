import { getLanguageConfig, isSupportedLanguage, type LanguageCode } from '@/config/languages';
import type { UserPreferences } from '@/types/bhashasetu';

export interface GeminiAudioTurnResult {
  ok: boolean;
  detectedLang?: LanguageCode;
  originalText: string;
  translatedText: string;
  error?: string;
}

let cachedAiConfigKey: string | null = null;
let preferredGeminiModel: 'gemini-2.5-flash' | 'gemini-3.5-flash-lite' = 'gemini-2.5-flash';

export async function resolveGeminiApiKey(prefs: UserPreferences): Promise<string> {
  const userKey = prefs.apiKeys.geminiApiKey.trim();
  if (userKey) return userKey;
  if (cachedAiConfigKey !== null) return cachedAiConfigKey;

  try {
    const res = await fetch('/api/ai-config', { cache: 'no-store' });
    if (res.ok) {
      const data = (await res.json()) as { geminiApiKey?: string };
      cachedAiConfigKey = data.geminiApiKey?.trim() ?? '';
      return cachedAiConfigKey;
    }
  } catch {
    // Ignore
  }
  return '';
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Sends lightweight MediaRecorder audio directly from the user's phone browser
 * to Google Gemini API, bypassing Render's geo-restricted server IP.
 */
export async function transcribeAndTranslateAudioInBrowser(options: {
  blob: Blob;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  autoDetectPair?: boolean;
  prefs: UserPreferences;
}): Promise<GeminiAudioTurnResult> {
  const { blob, sourceLang, targetLang, autoDetectPair = false, prefs } = options;

  if (blob.size < 350) {
    return { ok: true, originalText: '', translatedText: '' };
  }

  const apiKey = await resolveGeminiApiKey(prefs);
  if (!apiKey) {
    return {
      ok: false,
      originalText: '',
      translatedText: '',
      error: 'Missing Gemini API key',
    };
  }

  const base64Audio = await blobToBase64(blob);
  const mimeType = blob.type ? blob.type.split(';')[0] : 'audio/webm';
  const srcMeta = getLanguageConfig(sourceLang);
  const tgtMeta = getLanguageConfig(targetLang);

  const prompt = autoDetectPair
    ? [
        `Listen to this short audio clip. The speaker is speaking either ${srcMeta.nameEnglish} (${srcMeta.id}) OR ${tgtMeta.nameEnglish} (${tgtMeta.id}).`,
        `1. Detect which language was spoken ("${srcMeta.id}" or "${tgtMeta.id}").`,
        `2. Transcribe the exact spoken words into "originalText". If silent, noise, or unintelligible, return empty strings for both.`,
        `3. Translate naturally into the OTHER language into "translatedText".`,
        `Return ONLY strict JSON: {"detectedLang":"${srcMeta.id}","originalText":"","translatedText":""}`,
      ].join('\n')
    : [
        `Listen to this short audio clip in ${srcMeta.nameEnglish} (${srcMeta.id}).`,
        `1. Transcribe the exact spoken words into "originalText". If silent, noise, or unintelligible, return empty strings for both.`,
        `2. Translate naturally into ${tgtMeta.nameEnglish} (${tgtMeta.id}) into "translatedText".`,
        `Return ONLY strict JSON: {"originalText":"","translatedText":""}`,
      ].join('\n');

  const modelsToTry: Array<'gemini-2.5-flash' | 'gemini-3.5-flash-lite'> =
    preferredGeminiModel === 'gemini-2.5-flash'
      ? ['gemini-2.5-flash', 'gemini-3.5-flash-lite']
      : ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];

  let lastErr = '';
  for (const model of modelsToTry) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.1,
        maxOutputTokens: 220,
        responseMimeType: 'application/json',
      };
      if (model === 'gemini-2.5-flash') {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType,
                      data: base64Audio,
                    },
                  },
                ],
              },
            ],
            generationConfig,
          }),
        }
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        lastErr = `${model} HTTP ${res.status}: ${errBody.slice(0, 90)}`;
        if (res.status === 404) {
          preferredGeminiModel =
            model === 'gemini-2.5-flash' ? 'gemini-3.5-flash-lite' : 'gemini-2.5-flash';
          continue;
        }
        return { ok: false, originalText: '', translatedText: '', error: lastErr };
      }

      preferredGeminiModel = model;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
      if (!rawText) {
        return { ok: true, originalText: '', translatedText: '' };
      }

      const cleanedJson = rawText.replace(/^```json\s*|\s*```$/g, '').trim();
      const parsed = JSON.parse(cleanedJson) as {
        detectedLang?: string;
        originalText?: string;
        translatedText?: string;
      };

      const resolvedDetected =
        parsed.detectedLang && isSupportedLanguage(parsed.detectedLang)
          ? parsed.detectedLang
          : sourceLang;

      return {
        ok: true,
        detectedLang: resolvedDetected,
        originalText: parsed.originalText?.trim() ?? '',
        translatedText: parsed.translatedText?.trim() ?? '',
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : 'Network error';
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    ok: false,
    originalText: '',
    translatedText: '',
    error: lastErr || 'Gemini audio request failed',
  };
}
