import dns from 'node:dns';
import { NextResponse } from 'next/server';
import { getLanguageConfig, isSupportedLanguage, type LanguageCode } from '@/config/languages';
import { matchOfflineTranslation, offlineWordFallback } from '@/lib/translator';

// Ensure Node prefers IPv4 on cloud containers where IPv6 egress may stall
try {
  dns.setDefaultResultOrder('ipv4first');
} catch {
  // Ignore if unsupported
}

interface TranslateRequestBody {
  text?: string;
  sourceLang?: string;
  targetLang?: string;
  clientKeys?: {
    geminiApiKey?: string;
    openaiApiKey?: string;
  };
}

async function translateWithGemini(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  apiKey: string
): Promise<{ text: string | null; error?: string }> {
  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);

  const prompt = [
    `You are a real-time spoken voice interpreter between ${source.nameEnglish} (${source.id}) and ${target.nameEnglish} (${target.id}).`,
    `Translate the user's utterance accurately, naturally, and concisely for live voice playback in a workplace, travel, or daily-life setting.`,
    `Return ONLY the translated text in ${target.nameEnglish} (${target.nativeName}) with zero quotes, notes, or explanations.`,
    `Utterance: """${text}"""`,
  ].join('\n');

  let lastError = '';
  for (const model of ['gemini-3.5-flash-lite', 'gemini-2.5-flash']) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 256,
            },
          }),
        }
      );

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        lastError = `${model}:HTTP_${res.status}:${errBody.slice(0, 120)}`;
        if (res.status === 404) continue;
        return { text: null, error: lastError };
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const out = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (out) return { text: out };
      lastError = `${model}:empty_candidate`;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'fetch_error';
      lastError = `${model}:${msg}`;
    } finally {
      clearTimeout(timeout);
    }
  }
  return { text: null, error: lastError };
}

async function translateWithOpenAI(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  apiKey: string
): Promise<string | null> {
  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.2,
        max_tokens: 256,
        messages: [
          {
            role: 'system',
            content: `Translate spoken ${source.nameEnglish} to natural spoken ${target.nameEnglish}. Output ONLY the translated text.`,
          },
          { role: 'user', content: text },
        ],
      }),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const out = data.choices?.[0]?.message?.content?.trim();
    return out || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function translateWithGoogleFree(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<string | null> {
  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      source.shortCode
    )}&tl=${encodeURIComponent(target.shortCode)}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
    const parts = (data[0] as unknown[])
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    return parts || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function translateWithMyMemory(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<string | null> {
  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${source.shortCode}|${target.shortCode}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    if (data.responseStatus !== 200) return null;
    const out = data.responseData?.translatedText?.trim();
    if (!out || out.toUpperCase().includes('MYMEMORY WARNING')) return null;
    return out;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TranslateRequestBody;
    const text = body.text?.trim() ?? '';
    const sourceLang = body.sourceLang ?? 'hi-IN';
    const targetLang = body.targetLang ?? 'tr-TR';

    if (!text) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 });
    }
    if (!isSupportedLanguage(sourceLang) || !isSupportedLanguage(targetLang)) {
      return NextResponse.json({ error: 'Unsupported language code' }, { status: 400 });
    }

    if (sourceLang === targetLang) {
      return NextResponse.json({ translatedText: text, engine: 'offline-fallback' });
    }

    // 1. Instant Phrasebook / Common Dictionary match
    const exactMatch = matchOfflineTranslation(text, sourceLang, targetLang);
    if (exactMatch) {
      return NextResponse.json(exactMatch);
    }

    let geminiError: string | undefined;

    // 2. Gemini 3.5 Flash-Lite API (client override or server env)
    const geminiKey = body.clientKeys?.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      const geminiRes = await translateWithGemini(text, sourceLang, targetLang, geminiKey);
      if (geminiRes.text) {
        return NextResponse.json({ translatedText: geminiRes.text, engine: 'gemini' });
      }
      geminiError = geminiRes.error;
      console.error('[translate] gemini failed:', geminiError);
    }

    // 3. OpenAI API (client override or server env)
    const openaiKey = body.clientKeys?.openaiApiKey?.trim() || process.env.OPENAI_API_KEY?.trim();
    if (openaiKey) {
      const translated = await translateWithOpenAI(text, sourceLang, targetLang, openaiKey);
      if (translated) {
        return NextResponse.json({ translatedText: translated, engine: 'openai' });
      }
    }

    // 4. Free Google Translate fallback
    const googleFree = await translateWithGoogleFree(text, sourceLang, targetLang);
    if (googleFree) {
      return NextResponse.json({ translatedText: googleFree, engine: 'mymemory' });
    }

    // 5. Free MyMemory API fallback
    const freeTranslated = await translateWithMyMemory(text, sourceLang, targetLang);
    if (freeTranslated) {
      return NextResponse.json({ translatedText: freeTranslated, engine: 'mymemory' });
    }

    // 6. Guaranteed offline dictionary/demo fallback
    const fallback = offlineWordFallback(text, sourceLang, targetLang);
    return NextResponse.json({ ...fallback, fallbackReason: geminiError ?? 'upstream_unavailable' });
  } catch {
    return NextResponse.json({ error: 'Invalid translation request' }, { status: 400 });
  }
}
