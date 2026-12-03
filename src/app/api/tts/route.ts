import { NextResponse } from 'next/server';
import { getLanguageConfig, isSupportedLanguage } from '@/config/languages';

interface TtsRequestBody {
  text?: string;
  lang?: string;
  clientKeys?: {
    elevenlabsApiKey?: string;
    openaiApiKey?: string;
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as TtsRequestBody;
    const text = body.text?.trim() ?? '';
    const lang = body.lang ?? 'hi-IN';

    if (!text) {
      return NextResponse.json({ error: 'Text is required' }, { status: 400 });
    }

    const langConfig = isSupportedLanguage(lang)
      ? getLanguageConfig(lang)
      : getLanguageConfig('hi-IN');

    // 1. ElevenLabs Neural Voice (ultra-low-latency multilingual v2)
    const elevenLabsKey =
      body.clientKeys?.elevenlabsApiKey?.trim() || process.env.ELEVENLABS_API_KEY?.trim();

    if (elevenLabsKey) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch(
          `https://api.elevenlabs.io/v1/text-to-speech/${langConfig.elevenLabsVoiceId}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'xi-api-key': elevenLabsKey,
              Accept: 'audio/mpeg',
            },
            signal: controller.signal,
            body: JSON.stringify({
              text,
              model_id: 'eleven_multilingual_v2',
              voice_settings: {
                stability: 0.5,
                similarity_boost: 0.75,
              },
            }),
          }
        );

        if (res.ok) {
          const audioBuffer = await res.arrayBuffer();
          return new Response(audioBuffer, {
            status: 200,
            headers: {
              'Content-Type': 'audio/mpeg',
              'X-TTS-Provider': 'elevenlabs',
            },
          });
        }
      } catch {
        // Fall through to next provider
      } finally {
        clearTimeout(timeout);
      }
    }

    // 2. OpenAI TTS fallback
    const openaiKey =
      body.clientKeys?.openaiApiKey?.trim() || process.env.OPENAI_API_KEY?.trim();

    if (openaiKey) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${openaiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: 'tts-1',
            input: text,
            voice: langConfig.openAiVoice,
          }),
        });

        if (res.ok) {
          const audioBuffer = await res.arrayBuffer();
          return new Response(audioBuffer, {
            status: 200,
            headers: {
              'Content-Type': 'audio/mpeg',
              'X-TTS-Provider': 'openai',
            },
          });
        }
      } catch {
        // Fall through to browser speechSynthesis
      } finally {
        clearTimeout(timeout);
      }
    }

    // 3. Zero-blocker fallback signal so client speaks using native Web Speech API
    return NextResponse.json({
      fallback: 'browser_tts',
      ttsLang: langConfig.ttsLang,
    });
  } catch {
    return NextResponse.json({ fallback: 'browser_tts' });
  }
}
