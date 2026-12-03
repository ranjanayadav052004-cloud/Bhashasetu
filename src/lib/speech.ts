import { getLanguageConfig, type LanguageCode } from '@/config/languages';
import { offlineWordFallback } from '@/lib/translator';
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

export interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: {
        transcript: string;
        confidence: number;
      };
    };
  };
}

export interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

export interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export async function requestTranslate(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode,
  prefs: UserPreferences
): Promise<{ translatedText: string; engine: ConversationEntry['engine'] }> {
  try {
    const res = await fetch('/api/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    if (!res.ok) {
      return offlineWordFallback(text, sourceLang, targetLang);
    }
    const data = (await res.json()) as {
      translatedText?: string;
      engine?: ConversationEntry['engine'];
    };
    if (!data.translatedText) {
      return offlineWordFallback(text, sourceLang, targetLang);
    }
    return {
      translatedText: data.translatedText,
      engine: data.engine ?? 'offline-fallback',
    };
  } catch {
    return offlineWordFallback(text, sourceLang, targetLang);
  }
}

let activeAudioElement: HTMLAudioElement | null = null;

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
  const prefixMatch = voices.find((v) =>
    v.lang.toLowerCase().startsWith(cfg.shortCode.toLowerCase())
  );
  return prefixMatch ?? null;
}

export function speakWithBrowserTts(
  text: string,
  lang: LanguageCode,
  speechRate = 0.95
): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      resolve();
      return;
    }

    const synth = window.speechSynthesis;
    synth.cancel();

    const cfg = getLanguageConfig(lang);
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = cfg.ttsLang;
    utterance.rate = Math.min(1.35, Math.max(0.7, speechRate));
    utterance.pitch = 1;

    const voices = synth.getVoices();
    const chosenVoice = pickBestBrowserVoice(voices, lang);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }

    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();

    synth.speak(utterance);
  });
}

export async function speakTranslatedAudio(
  text: string,
  lang: LanguageCode,
  prefs: UserPreferences
): Promise<'neural' | 'browser'> {
  if (typeof window === 'undefined' || !text.trim()) return 'browser';

  if (activeAudioElement) {
    activeAudioElement.pause();
    activeAudioElement = null;
  }

  const hasNeuralKey = Boolean(
    prefs.apiKeys.elevenlabsApiKey.trim() || prefs.apiKeys.openaiApiKey.trim()
  );

  // Try /api/tts if client keys exist or server might have env keys
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        lang,
        clientKeys: hasNeuralKey
          ? {
              elevenlabsApiKey: prefs.apiKeys.elevenlabsApiKey,
              openaiApiKey: prefs.apiKeys.openaiApiKey,
            }
          : undefined,
      }),
    });

    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('audio/')) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.playbackRate = Math.min(1.25, Math.max(0.8, prefs.speechRate));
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

  await speakWithBrowserTts(text, lang, prefs.speechRate);
  return 'browser';
}
