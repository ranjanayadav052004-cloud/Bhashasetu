import { getLanguageConfig, isSupportedLanguage, type LanguageCode } from '@/config/languages';
import type { UserPreferences } from '@/types/bhashasetu';

export interface GeminiAudioTurnResult {
  ok: boolean;
  detectedLang?: LanguageCode;
  originalText: string;
  translatedText: string;
  error?: string;
}

type GeminiAudioModel = 'gemini-2.5-flash' | 'gemini-2.5-flash-lite' | 'gemini-3.5-flash-lite';

let cachedAiConfigKey: string | null = null;
let preferredGeminiModel: GeminiAudioModel = 'gemini-2.5-flash';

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
 * Sends noise-filtered MediaRecorder audio directly from the user's phone browser
 * to Google Gemini API (3s strict timeout), bypassing Render's geo-restricted server IP.
 */
export async function transcribeAndTranslateAudioInBrowser(options: {
  blob: Blob;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  autoDetectPair?: boolean;
  prefs: UserPreferences;
  timeoutMs?: number;
}): Promise<GeminiAudioTurnResult> {
  const {
    blob,
    sourceLang,
    targetLang,
    autoDetectPair = false,
    prefs,
    timeoutMs = 3000,
  } = options;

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

  const noiseInstructions =
    'Ignore background machinery, traffic, wind, and crowd noise. Focus ONLY on the primary foreground human speaker. If there is only background noise or silence, return empty strings.';

  const prompt = autoDetectPair
    ? [
        `Listen to this short audio clip. The primary speaker is speaking either ${srcMeta.nameEnglish} (${srcMeta.id}) OR ${tgtMeta.nameEnglish} (${tgtMeta.id}).`,
        noiseInstructions,
        `1. Detect which language was spoken ("${srcMeta.id}" or "${tgtMeta.id}").`,
        `2. Transcribe the exact foreground spoken words into "originalText".`,
        `3. Translate naturally into the OTHER language into "translatedText".`,
        `Return ONLY strict JSON: {"detectedLang":"${srcMeta.id}","originalText":"","translatedText":""}`,
      ].join('\n')
    : [
        `Listen to this short audio clip spoken in ${srcMeta.nameEnglish} (${srcMeta.id}).`,
        noiseInstructions,
        `1. Transcribe the exact foreground spoken words into "originalText".`,
        `2. Translate naturally into ${tgtMeta.nameEnglish} (${tgtMeta.id}) into "translatedText".`,
        `Return ONLY strict JSON: {"originalText":"","translatedText":""}`,
      ].join('\n');

  const allModels: GeminiAudioModel[] = [
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
  ];
  const modelsToTry: GeminiAudioModel[] = [
    preferredGeminiModel,
    ...allModels.filter((m) => m !== preferredGeminiModel),
  ];

  const deadlineAt = Date.now() + timeoutMs;
  let lastErr = '';

  for (const model of modelsToTry) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 350) {
      lastErr = lastErr || 'Timed out (3s)';
      break;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remainingMs);

    try {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.1,
        maxOutputTokens: 220,
        responseMimeType: 'application/json',
      };
      if (model.startsWith('gemini-2.5')) {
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
        if (res.status === 404 || res.status === 400) {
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
      lastErr =
        err instanceof Error && err.name === 'AbortError'
          ? 'Timed out (3s)'
          : err instanceof Error
            ? err.message
            : 'Network error';
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    originalText: '',
    translatedText: '',
    error: lastErr || 'Gemini audio request failed',
  };
}
