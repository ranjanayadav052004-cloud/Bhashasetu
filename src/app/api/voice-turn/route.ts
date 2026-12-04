import dns from 'node:dns';
import { NextResponse } from 'next/server';
import { getLanguageConfig, isSupportedLanguage, type LanguageCode } from '@/config/languages';

try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore
}

let geminiVoiceRegionBlocked = false;

async function transcribeAndTranslateWithGemini(
  audioBase64: string,
  mimeType: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  apiKey: string
): Promise<{ transcript?: string; translatedText?: string; error?: string }> {
  if (geminiVoiceRegionBlocked) {
    return { error: 'region_blocked' };
  }

  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);

  const prompt = [
    `Listen to this short spoken audio in ${source.nameEnglish} (${source.id}).`,
    `1. Transcribe the exact spoken words in ${source.nameEnglish}. If the audio is silent or background noise only, set transcript to "".`,
    `2. Translate it naturally into ${target.nameEnglish} (${target.id}).`,
    `Respond ONLY with valid JSON: {"transcript":"...","translatedText":"..."}`,
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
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
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 256,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      if (res.status === 400 && errText.includes('location is not supported')) {
        geminiVoiceRegionBlocked = true;
      }
      return { error: `HTTP_${res.status}` };
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!rawText) return { error: 'empty_response' };

    const cleanedJson = rawText.replace(/^```json\s*|\s*```$/g, '').trim();
    const parsed = JSON.parse(cleanedJson) as {
      transcript?: string;
      translatedText?: string;
    };
    return {
      transcript: parsed.transcript?.trim() ?? '',
      translatedText: parsed.translatedText?.trim() ?? '',
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'gemini_audio_error' };
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') ?? '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const audioFile = formData.get('audio');
      const rawSource = String(formData.get('sourceLang') ?? 'hi-IN');
      const rawTarget = String(formData.get('targetLang') ?? 'tr-TR');
      const clientGeminiKey = String(formData.get('geminiApiKey') ?? '').trim();

      const sourceLang: LanguageCode = isSupportedLanguage(rawSource) ? rawSource : 'hi-IN';
      const targetLang: LanguageCode = isSupportedLanguage(rawTarget) ? rawTarget : 'tr-TR';

      if (!(audioFile instanceof Blob) || audioFile.size < 400) {
        return NextResponse.json({ ok: true, transcript: '', translatedText: '', empty: true });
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
        geminiKey
      );

      if (result.error) {
        return NextResponse.json({
          ok: false,
          fallback: 'browser_speech',
          reason: result.error,
        });
      }

      return NextResponse.json({
        ok: true,
        transcript: result.transcript ?? '',
        translatedText: result.translatedText ?? '',
        engine: 'gemini',
      });
    }

    // JSON fallback: translate an already-transcribed string via /api/translate
    const body = (await request.json()) as {
      transcript?: string;
      sourceLang?: string;
      targetLang?: string;
    };
    const transcript = body.transcript?.trim() ?? '';
    if (!transcript) {
      return NextResponse.json({ ok: true, transcript: '', translatedText: '' });
    }

    const origin = new URL(request.url).origin;
    const translateRes = await fetch(`${origin}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: transcript,
        sourceLang: body.sourceLang,
        targetLang: body.targetLang,
      }),
    });
    const translated = (await translateRes.json()) as {
      translatedText?: string;
      engine?: string;
    };

    return NextResponse.json({
      ok: true,
      transcript,
      translatedText: translated.translatedText ?? transcript,
      engine: translated.engine ?? 'offline-fallback',
    });
  } catch {
    return NextResponse.json({ ok: false, fallback: 'browser_speech' });
  }
}
