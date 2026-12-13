import { getLanguageConfig, type LanguageCode } from '@/config/languages';
import { offlineWordFallback } from '@/lib/translator';
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

async function browserGoogleTranslateFallback(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): Promise<string | null> {
  const src = getLanguageConfig(sourceLang).shortCode;
  const tgt = getLanguageConfig(targetLang).shortCode;

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
      src
    )}&tl=${encodeURIComponent(tgt)}&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url);
    if (res.ok) {
      const data = (await res.json()) as unknown;
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const out = (data[0] as unknown[])
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (out) return out;
      }
    }
  } catch {
    // Try MyMemory CORS fallback
  }

  try {
    const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${src}|${tgt}`;
    const mmRes = await fetch(mmUrl);
    if (mmRes.ok) {
      const mmData = (await mmRes.json()) as {
        responseStatus?: number;
        responseData?: { translatedText?: string };
      };
      const out = mmData.responseData?.translatedText?.trim();
      if (mmData.responseStatus === 200 && out && !out.toUpperCase().includes('MYMEMORY WARNING')) {
        return out;
      }
    }
  } catch {
    // Fall through to offline dictionary
  }
  return null;
}

export async function requestTranslate(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  prefs: UserPreferences
): Promise<{ translatedText: string; engine: ConversationEntry['engine'] }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text,
        sourceLang,
        targetLang,
        clientKeys: {
          geminiApiKey: prefs.apiKeys.geminiApiKey,
          openaiApiKey: prefs.apiKeys.openaiApiKey,
        },
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        translatedText?: string;
        engine?: ConversationEntry['engine'];
      };
      if (data.translatedText && data.engine !== 'offline-fallback') {
        return {
          translatedText: data.translatedText,
          engine: data.engine ?? 'gemini',
        };
      }
    }
  } catch {
    // Fall through to browser CORS fallback
  } finally {
    clearTimeout(timeout);
  }

  const browserFree = await browserGoogleTranslateFallback(text, sourceLang, targetLang);
  if (browserFree) {
    return { translatedText: browserFree, engine: 'mymemory' };
  }
  return offlineWordFallback(text, sourceLang, targetLang);
}

let activeAudioElement: HTMLAudioElement | null = null;
// Keep a strong reference so mobile Chrome doesn't GC active utterances mid-speech
let activeUtteranceRef: SpeechSynthesisUtterance | null = null;
let audioUnlocked = false;
let persistentAudioCtx: AudioContext | null = null;
let cachedVoices: SpeechSynthesisVoice[] = [];
let voicesWarmed = false;
// Sequential playback queue so rolling phrases play cleanly without dropping or overlapping
let ttsPlaybackChain: Promise<void> = Promise.resolve();

/**
 * Eagerly warm speechSynthesis.getVoices() on page load so Android Chrome has voices ready
 * without delaying or dropping the first translated utterance.
 */
export function warmBrowserVoices(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || voicesWarmed) return;
  voicesWarmed = true;
  const synth = window.speechSynthesis;
  const refresh = () => {
    const list = synth.getVoices();
    if (list.length > 0) cachedVoices = list;
  };
  refresh();
  synth.addEventListener?.('voiceschanged', refresh);
}

if (typeof window !== 'undefined') {
  warmBrowserVoices();
}

/**
 * Must be called synchronously inside a user tap/click handler on Android Chrome & iOS Safari
 * before async translation fetches, so subsequent TTS playback is permitted by mobile autoplay policies.
 */
export function unlockSpeechAudio(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    warmBrowserVoices();
    if ('speechSynthesis' in window) {
      const synth = window.speechSynthesis;
      const list = synth.getVoices();
      if (list.length > 0) cachedVoices = list;
      if (synth.paused) {
        synth.resume();
      }
      if (!audioUnlocked && !synth.speaking) {
        const primer = new SpeechSynthesisUtterance(' ');
        primer.volume = 0;
        primer.rate = 10;
        synth.speak(primer);
      }
    }

    const WinWithAudio = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    const AudioCtx = WinWithAudio.AudioContext ?? WinWithAudio.webkitAudioContext;
    if (AudioCtx) {
      if (!persistentAudioCtx || persistentAudioCtx.state === 'closed') {
        persistentAudioCtx = new AudioCtx();
      }
      if (persistentAudioCtx.state === 'suspended') {
        void persistentAudioCtx.resume().catch(() => undefined);
      }
    }
    audioUnlocked = true;
    return true;
  } catch {
    return false;
  }
}

export function isSpeechAudioUnlocked(): boolean {
  return audioUnlocked;
}

function getAvailableVoicesQuick(synth: SpeechSynthesis): Promise<SpeechSynthesisVoice[]> {
  const immediate = synth.getVoices();
  if (immediate.length > 0) {
    cachedVoices = immediate;
    return Promise.resolve(immediate);
  }
  if (cachedVoices.length > 0) {
    return Promise.resolve(cachedVoices);
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      synth.removeEventListener?.('voiceschanged', finish);
      const list = synth.getVoices();
      if (list.length > 0) cachedVoices = list;
      resolve(cachedVoices);
    };
    synth.addEventListener?.('voiceschanged', finish);
    // Short 80ms wait so Android never drops or stalls waiting for voiceschanged
    setTimeout(finish, 80);
  });
}

function pickBestBrowserVoice(
  voices: SpeechSynthesisVoice[],
  lang: LanguageCode
): SpeechSynthesisVoice | null {
  const cfg = getLanguageConfig(lang);
  for (const hint of cfg.ttsVoiceHints) {
    const match = voices.find(
      (v) =>
        v.name.toLowerCase().includes(hint.toLowerCase()) ||
        v.lang.toLowerCase() === hint.toLowerCase()
    );
    if (match) return match;
  }
  const exactLang = voices.find((v) => v.lang.toLowerCase() === cfg.ttsLang.toLowerCase());
  if (exactLang) return exactLang;

  const prefixMatch = voices.find((v) =>
    v.lang.toLowerCase().startsWith(cfg.shortCode.toLowerCase())
  );
  return prefixMatch ?? null;
}

export async function speakWithBrowserTts(
  text: string,
  lang: LanguageCode,
  speechRate = 1.08,
  interrupt = false
): Promise<void> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    return;
  }

  const synth = window.speechSynthesis;
  const voices = await getAvailableVoicesQuick(synth);

  await new Promise<void>((resolve) => {
    let finished = false;
    const done = () => {
      if (finished) return;
      finished = true;
      activeUtteranceRef = null;
      resolve();
    };

    if (interrupt && (synth.speaking || synth.pending)) {
      if (activeUtteranceRef) {
        activeUtteranceRef.onend = null;
        activeUtteranceRef.onerror = null;
        activeUtteranceRef = null;
      }
      synth.cancel();
    }

    const startSpeak = () => {
      const cfg = getLanguageConfig(lang);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = cfg.ttsLang;
      utterance.rate = Math.min(1.35, Math.max(0.75, speechRate));
      utterance.pitch = 1;
      utterance.volume = 1;

      const chosenVoice = pickBestBrowserVoice(voices, lang);
      if (chosenVoice) {
        utterance.voice = chosenVoice;
      }

      utterance.onend = done;
      utterance.onerror = done;
      activeUtteranceRef = utterance;

      if (synth.paused) {
        synth.resume();
      }
      synth.speak(utterance);
      if (synth.paused) {
        synth.resume();
      }

      // Safety fallback in case mobile browser fails to fire onend
      setTimeout(done, 12000);
    };

    setTimeout(startSpeak, interrupt ? 40 : 10);
  });
}

export function speakTranslatedAudio(
  text: string,
  lang: LanguageCode,
  prefs: UserPreferences,
  options?: { interrupt?: boolean; rateOverride?: number }
): Promise<'neural' | 'browser'> {
  if (typeof window === 'undefined' || !text.trim()) {
    return Promise.resolve('browser');
  }

  const interrupt = options?.interrupt ?? false;
  const effectiveRate = options?.rateOverride ?? prefs.speechRate;

  const runPlayback = async (): Promise<'neural' | 'browser'> => {
    if (interrupt && activeAudioElement) {
      activeAudioElement.pause();
      activeAudioElement = null;
    }

    const hasNeuralKey = Boolean(
      prefs.apiKeys.elevenlabsApiKey.trim() || prefs.apiKeys.openaiApiKey.trim()
    );

    if (hasNeuralKey) {
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            lang,
            clientKeys: {
              elevenlabsApiKey: prefs.apiKeys.elevenlabsApiKey,
              openaiApiKey: prefs.apiKeys.openaiApiKey,
            },
          }),
        });

        const contentType = res.headers.get('content-type') ?? '';
        if (res.ok && contentType.includes('audio/')) {
          const blob = await res.blob();
          const url = URL.createObjectURL(blob);
          const audio = new Audio(url);
          audio.playbackRate = Math.min(1.25, Math.max(0.85, effectiveRate));
          activeAudioElement = audio;
          await new Promise<void>((resolve) => {
            audio.onended = () => {
              URL.revokeObjectURL(url);
              resolve();
            };
            audio.onerror = () => {
              URL.revokeObjectURL(url);
              resolve();
            };
            audio.play().catch(() => resolve());
          });
          return 'neural';
        }
      } catch {
        // Fall back silently to browser TTS
      }
    }

    await speakWithBrowserTts(text, lang, effectiveRate, interrupt);
    return 'browser';
  };

  if (interrupt) {
    const p = runPlayback();
    ttsPlaybackChain = p.then(
      () => undefined,
      () => undefined
    );
    return p;
  }

  // Enqueue sequentially so back-to-back rolling turns never overlap or drop
  const queued = ttsPlaybackChain.then(runPlayback);
  ttsPlaybackChain = queued.then(
    () => undefined,
    () => undefined
  );
  return queued;
}
