import {
  detectSpokenLanguageBetweenPair,
  getLanguageConfig,
  type LanguageCode,
} from '@/config/languages';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

/**
 * Runs a single non-looping browser SpeechRecognition turn ONLY when direct
 * Gemini audio transcription fails, so FaceToFaceMode never hangs or drops words.
 */
export function captureSingleSpeechFallback(
  langA: LanguageCode,
  langB: LanguageCode,
  expectedLang: LanguageCode
): Promise<{ transcript: string; detectedLang: LanguageCode } | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  const Ctor = win.SpeechRecognition ?? win.webkitSpeechRecognition;
  if (!Ctor) return Promise.resolve(null);

  return new Promise((resolve) => {
    let settled = false;
    const rec = new Ctor();
    rec.lang = getLanguageConfig(expectedLang).speechRecognitionLang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalText = '';
    let interimText = '';

    const finish = () => {
      if (settled) return;
      settled = true;
      const combined = (finalText || interimText).trim();
      if (!combined) {
        resolve(null);
        return;
      }
      resolve({
        transcript: combined,
        detectedLang: detectSpokenLanguageBetweenPair(combined, langA, langB, expectedLang),
      });
    };

    rec.onresult = (ev) => {
      let interim = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const res = ev.results[i];
        const t = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalText += `${t} `;
        } else {
          interim += t;
        }
      }
      interimText = interim.trim();
    };

    rec.onerror = () => finish();
    rec.onend = () => finish();

    try {
      rec.start();
    } catch {
      finish();
    }

    setTimeout(() => {
      try {
        rec.stop();
      } catch {
        finish();
      }
    }, 5500);
  });
}
