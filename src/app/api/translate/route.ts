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

// Cache geo-restriction detection so subsequent calls don't waste latency on blocked regions
let geminiRegionBlocked = false;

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
  if (geminiRegionBlocked) {
    return { text: null, error: 'gemini:region_blocked_cached' };
  }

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
    const timeout = setTimeout(() => controller.abort(), 2500);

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
        if (res.status === 400 && errBody.includes('location is not supported')) {
          geminiRegionBlocked = true;
          return { text: null, error: lastError };
        }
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
  const timeout = setTimeout(() => controller.abort(), 3000);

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
): Promise<{ text: string | null; error?: string }> {
  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);

  const endpoints = [
    `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(
      source.shortCode
    )}&tl=${encodeURIComponent(target.shortCode)}&q=${encodeURIComponent(text)}`,
    `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      source.shortCode
    )}&tl=${encodeURIComponent(target.shortCode)}&dt=t&q=${encodeURIComponent(text)}`,
  ];

  let lastErr = '';
  for (const url of endpoints) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
      });
      if (!res.ok) {
        lastErr = `google:HTTP_${res.status}`;
        continue;
      }
      const data = (await res.json()) as unknown;
      if (Array.isArray(data)) {
        if (typeof data[0] === 'string') {
          return { text: data[0].trim() };
        }
        if (Array.isArray(data[0])) {
          const parts = (data[0] as unknown[])
            .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
            .join('')
            .trim();
          if (parts) return { text: parts };
        }
      }
      lastErr = 'google:empty';
    } catch (err) {
      lastErr = `google:${err instanceof Error ? err.message : 'err'}`;
    } finally {
      clearTimeout(timeout);
    }
  }
  return { text: null, error: lastErr };
}

async function translateWithMyMemory(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<{ text: string | null; error?: string }> {
  const source = getLanguageConfig(sourceLang);
  const target = getLanguageConfig(targetLang);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${source.shortCode}|${target.shortCode}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'BhashaSetu/1.0',
      },
    });
    if (!res.ok) return { text: null, error: `mm:HTTP_${res.status}` };
    const data = (await res.json()) as {
      responseStatus?: number;
      responseData?: { translatedText?: string };
    };
    if (data.responseStatus !== 200) {
      return { text: null, error: `mm:status_${data.responseStatus}` };
    }
    const out = data.responseData?.translatedText?.trim();
    if (!out || out.toUpperCase().includes('MYMEMORY WARNING')) {
      return { text: null, error: 'mm:rate_limit' };
    }
    return { text: out };
  } catch (err) {
    return { text: null, error: `mm:${err instanceof Error ? err.message : 'err'}` };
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

    // 2. Gemini API with strict 2.5s timeout (skipped if geo-blocked on host region)
    const geminiKey = body.clientKeys?.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
    if (geminiKey) {
      const geminiRes = await translateWithGemini(text, sourceLang, targetLang, geminiKey);
      if (geminiRes.text) {
        return NextResponse.json({ translatedText: geminiRes.text, engine: 'gemini' });
      }
      geminiError = geminiRes.error;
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
    if (googleFree.text) {
      return NextResponse.json({ translatedText: googleFree.text, engine: 'mymemory' });
    }

    // 5. Free MyMemory API fallback
    const freeTranslated = await translateWithMyMemory(text, sourceLang, targetLang);
    if (freeTranslated.text) {
      return NextResponse.json({ translatedText: freeTranslated.text, engine: 'mymemory' });
    }

    // 6. Guaranteed offline dictionary/demo fallback (client automatically runs browser CORS translation)
    const fallback = offlineWordFallback(text, sourceLang, targetLang);
    return NextResponse.json({
      ...fallback,
      fallbackReason: [geminiError, googleFree.error, freeTranslated.error]
        .filter(Boolean)
        .join(' | '),
    });
  } catch {
    return NextResponse.json({ error: 'Invalid translation request' }, { status: 400 });
  }
}
