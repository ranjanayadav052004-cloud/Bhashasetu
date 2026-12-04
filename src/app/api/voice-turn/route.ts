import dns from 'node:dns';
import { NextResponse } from 'next/server';
import { POST as translatePost } from '@/app/api/translate/route';
import { getLanguageConfig, isSupportedLanguage, type LanguageCode } from '@/config/languages';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore
}

let geminiVoiceRegionBlocked = false;

interface GeminiVoiceResult {
  detectedLang?: LanguageCode;
  transcript?: string;
  translatedText?: string;
  error?: string;
}

async function transcribeAndTranslateWithGemini(
  audioBase64: string,
  mimeType: string,
  langA: LanguageCode,
  langB: LanguageCode,
  autoDetectPair: boolean,
  apiKey: string
): Promise<GeminiVoiceResult> {
  if (geminiVoiceRegionBlocked) {
    return { error: 'region_blocked' };
  }

  const metaA = getLanguageConfig(langA);
  const metaB = getLanguageConfig(langB);

  const prompt = autoDetectPair
    ? [
        `Listen to this short spoken audio. The speaker is using either ${metaA.nameEnglish} (${metaA.id}) OR ${metaB.nameEnglish} (${metaB.id}).`,
        `1. Identify which language was spoken ("${metaA.id}" or "${metaB.id}").`,
        `2. Transcribe the exact spoken words in that language. If silent or noise only, set transcript to "".`,
        `3. Translate naturally into the OTHER language (${metaB.id} if ${metaA.id} was spoken, or ${metaA.id} if ${metaB.id} was spoken).`,
        `Respond ONLY with valid JSON: {"detectedLang":"${metaA.id}","transcript":"...","translatedText":"..."}`,
      ].join('\n')
    : [
        `Listen to this short spoken audio in ${metaA.nameEnglish} (${metaA.id}).`,
        `1. Transcribe the exact spoken words in ${metaA.nameEnglish}. If silent or noise only, set transcript to "".`,
        `2. Translate it naturally into ${metaB.nameEnglish} (${metaB.id}).`,
        `Respond ONLY with valid JSON: {"detectedLang":"${metaA.id}","transcript":"...","translatedText":"..."}`,
      ].join('\n');

  let lastError = '';
  for (const model of ['gemini-2.5-flash', 'gemini-3.5-flash-lite']) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2200);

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
                      mimeType: mimeType || 'audio/webm',
                      data: audioBase64,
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
        const errText = await res.text().catch(() => '');
        lastError = `${model}:HTTP_${res.status}`;
        if (res.status === 400 && errText.includes('location is not supported')) {
          geminiVoiceRegionBlocked = true;
          return { error: 'region_blocked' };
        }
        if (res.status === 404) continue;
        return { error: lastError };
      }

      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!rawText) {
        lastError = `${model}:empty_response`;
        continue;
      }

      const cleanedJson = rawText.replace(/^```json\s*|\s*```$/g, '').trim();
      const parsed = JSON.parse(cleanedJson) as {
        detectedLang?: string;
        transcript?: string;
        translatedText?: string;
      };

      const resolvedLang: LanguageCode =
        parsed.detectedLang && isSupportedLanguage(parsed.detectedLang)
          ? parsed.detectedLang
          : langA;

      return {
        detectedLang: resolvedLang,
        transcript: parsed.transcript?.trim() ?? '',
        translatedText: parsed.translatedText?.trim() ?? '',
      };
    } catch (err) {
      lastError = `${model}:${err instanceof Error ? err.message : 'audio_error'}`;
    } finally {
      clearTimeout(timeout);
    }
  }
  return { error: lastError || 'gemini_unavailable' };
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') ?? '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const audioFile = formData.get('audio');
      const rawSource = String(formData.get('sourceLang') ?? 'hi-IN');
      const rawTarget = String(formData.get('targetLang') ?? 'tr-TR');
      const autoDetectPair = String(formData.get('autoDetectPair') ?? 'false') === 'true';
      const clientGeminiKey = String(formData.get('geminiApiKey') ?? '').trim();

      const sourceLang: LanguageCode = isSupportedLanguage(rawSource) ? rawSource : 'hi-IN';
      const targetLang: LanguageCode = isSupportedLanguage(rawTarget) ? rawTarget : 'tr-TR';

      if (!(audioFile instanceof Blob) || audioFile.size < 350) {
        return NextResponse.json({
          ok: true,
          originalText: '',
          transcript: '',
          translatedText: '',
          empty: true,
        });
      }

      const geminiKey = clientGeminiKey || process.env.GEMINI_API_KEY?.trim();
      if (!geminiKey) {
        return NextResponse.json({
          ok: false,
          fallback: 'browser_speech',
          reason: 'no_gemini_key',
        });
      }

      const arrayBuffer = await audioFile.arrayBuffer();
      const base64 = Buffer.from(arrayBuffer).toString('base64');
      const mimeType = audioFile.type ? audioFile.type.split(';')[0] : 'audio/webm';

      const result = await transcribeAndTranslateWithGemini(
        base64,
        mimeType,
        sourceLang,
        targetLang,
        autoDetectPair,
        geminiKey
      );

      if (result.error) {
        return NextResponse.json({
          ok: false,
          fallback: 'browser_speech',
          reason: result.error,
        });
      }

      const detected = result.detectedLang ?? sourceLang;
      const computedTarget =
        autoDetectPair && detected === targetLang ? sourceLang : targetLang;
      const textOut = result.transcript ?? '';

      return NextResponse.json({
        ok: true,
        detectedLang: detected,
        targetLang: computedTarget,
        originalText: textOut,
        transcript: textOut,
        translatedText: result.translatedText ?? '',
        engine: 'gemini',
      });
    }

    // JSON fast-path: invoke /api/translate directly in-process
    const body = (await request.json()) as {
      transcript?: string;
      text?: string;
      sourceLang?: string;
      targetLang?: string;
    };
    const transcript = (body.transcript ?? body.text ?? '').trim();
    if (!transcript) {
      return NextResponse.json({
        ok: true,
        originalText: '',
        transcript: '',
        translatedText: '',
      });
    }

    const internalReq = new Request('http://internal/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: transcript,
        sourceLang: body.sourceLang,
        targetLang: body.targetLang,
      }),
    });
    const translateRes = await translatePost(internalReq);
    const translated = (await translateRes.json()) as {
      translatedText?: string;
      engine?: string;
    };

    return NextResponse.json({
      ok: true,
      originalText: transcript,
      transcript,
      translatedText: translated.translatedText ?? transcript,
      engine: translated.engine ?? 'offline-fallback',
    });
  } catch {
    return NextResponse.json({ ok: false, fallback: 'browser_speech' });
  }
}
