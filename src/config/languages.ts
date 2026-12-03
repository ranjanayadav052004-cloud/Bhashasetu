/**
 * Modular Language Registry for BhashaSetu
 *
 * Designed so new languages (e.g., Arabic, Marathi, Tamil, German) can be
 * added in one place without touching UI or translation pipeline code.
 */

export type LanguageCode = 'hi-IN' | 'tr-TR' | 'en-US';

export interface LanguageConfig {
  /** BCP-47 locale identifier used as the canonical key */
  id: LanguageCode;
  /** ISO 639-1 two-letter translation code */
  shortCode: 'hi' | 'tr' | 'en';
  /** ISO 3166-1 alpha-2 country code */
  countryCode: 'IN' | 'TR' | 'GB';
  /** Display flag emoji */
  flag: string;
  /** Name in English */
  nameEnglish: string;
  /** Native script name */
  nativeName: string;
  /** Dual label for quick scanning */
  dualLabel: string;
  /** Web Speech API SpeechRecognition language locale */
  speechRecognitionLang: string;
  /** Web Speech API speechSynthesis language locale */
  ttsLang: string;
  /** Preferred browser TTS voice name substrings in priority order */
  ttsVoiceHints: string[];
  /** Default ElevenLabs Multilingual v2 voice ID */
  elevenLabsVoiceId: string;
  /** OpenAI TTS voice preference */
  openAiVoice: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer';
  /** Button labels shown on the large thumb mic buttons */
  speakButton: {
    native: string;
    hindiHint: string;
    englishHint: string;
  };
  /** Status text shown while listening in this language */
  listeningText: string;
  /** Theme accent classes (high-contrast accessible palette) */
  theme: {
    bg: string;
    bgHover: string;
    ring: string;
    badge: string;
    bubbleBg: string;
    bubbleBorder: string;
    hex: string;
  };
  /** Optional Unicode range regex for fast client-side script detection */
  scriptPattern?: RegExp;
}

export const LANGUAGE_REGISTRY: Record<LanguageCode, LanguageConfig> = {
  'hi-IN': {
    id: 'hi-IN',
    shortCode: 'hi',
    countryCode: 'IN',
    flag: '🇮🇳',
    nameEnglish: 'Hindi',
    nativeName: 'हिंदी',
    dualLabel: 'हिंदी (Hindi)',
    speechRecognitionLang: 'hi-IN',
    ttsLang: 'hi-IN',
    ttsVoiceHints: ['Google हिन्दी', 'Microsoft Madhur', 'Microsoft Swara', 'Lekha', 'hi-IN', 'Hindi'],
    elevenLabsVoiceId: 'pNInz6obpgDQGcFmaJgB', // Adam (Multilingual v2 handles Hindi clearly)
    openAiVoice: 'nova',
    speakButton: {
      native: 'हिंदी में बोलें',
      hindiHint: 'बोलने के लिए दबाएं',
      englishHint: 'Speak Hindi',
    },
    listeningText: 'सुन रहा हूँ... बोलिए',
    theme: {
      bg: 'bg-gradient-to-br from-orange-500 via-orange-600 to-amber-600 border border-orange-300/30 shadow-lg shadow-orange-600/30',
      bgHover: 'hover:from-orange-400 hover:to-amber-500 active:from-orange-700 active:to-amber-700',
      ring: 'ring-orange-300/80',
      badge: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
      bubbleBg: 'bg-orange-950/50',
      bubbleBorder: 'border-orange-500/40',
      hex: '#ea580c',
    },
    scriptPattern: /[\u0900-\u097F]/,
  },
  'tr-TR': {
    id: 'tr-TR',
    shortCode: 'tr',
    countryCode: 'TR',
    flag: '🇹🇷',
    nameEnglish: 'Turkish',
    nativeName: 'Türkçe',
    dualLabel: 'Türkçe (तुर्की)',
    speechRecognitionLang: 'tr-TR',
    ttsLang: 'tr-TR',
    ttsVoiceHints: ['Google Türkçe', 'Microsoft Emel', 'Microsoft Ahmet', 'Yelda', 'tr-TR', 'Turkish'],
    elevenLabsVoiceId: 'EXAVITQu4vr4xnSDxMaL', // Sarah (Multilingual v2)
    openAiVoice: 'alloy',
    speakButton: {
      native: 'Türkçe Konuş',
      hindiHint: 'तुर्की में बोलें',
      englishHint: 'Speak Turkish',
    },
    listeningText: 'Dinliyorum... Konuşun',
    theme: {
      bg: 'bg-gradient-to-br from-emerald-500 via-emerald-600 to-teal-600 border border-emerald-300/30 shadow-lg shadow-emerald-600/30',
      bgHover: 'hover:from-emerald-400 hover:to-teal-500 active:from-emerald-700 active:to-teal-700',
      ring: 'ring-emerald-300/80',
      badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
      bubbleBg: 'bg-emerald-950/50',
      bubbleBorder: 'border-emerald-500/40',
      hex: '#059669',
    },
    scriptPattern: /[ğüşıöçĞÜŞİÖÇ]/,
  },
  'en-US': {
    id: 'en-US',
    shortCode: 'en',
    countryCode: 'GB',
    flag: '🇬🇧',
    nameEnglish: 'English',
    nativeName: 'English',
    dualLabel: 'English (अंग्रेज़ी)',
    speechRecognitionLang: 'en-US',
    ttsLang: 'en-US',
    ttsVoiceHints: ['Google US English', 'Google UK English', 'Microsoft Jenny', 'Samantha', 'en-US', 'en-IN'],
    elevenLabsVoiceId: '21m00Tcm4TlvDq8ikWAM', // Rachel
    openAiVoice: 'shimmer',
    speakButton: {
      native: 'Speak English',
      hindiHint: 'अंग्रेज़ी में बोलें',
      englishHint: 'Tap to speak',
    },
    listeningText: 'Listening... Speak now',
    theme: {
      bg: 'bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 border border-sky-300/30 shadow-lg shadow-sky-600/30',
      bgHover: 'hover:from-sky-400 hover:to-indigo-500 active:from-sky-700 active:to-indigo-700',
      ring: 'ring-sky-300/80',
      badge: 'bg-sky-500/20 text-sky-300 border-sky-500/40',
      bubbleBg: 'bg-sky-950/50',
      bubbleBorder: 'border-sky-500/40',
      hex: '#0284c7',
    },
  },
};

export const SUPPORTED_LANGUAGES: LanguageConfig[] = Object.values(LANGUAGE_REGISTRY);

export const DEFAULT_SOURCE_LANG: LanguageCode = 'hi-IN';
export const DEFAULT_TARGET_LANG: LanguageCode = 'tr-TR';

export function getLanguageConfig(code: string): LanguageConfig {
  if (code in LANGUAGE_REGISTRY) {
    return LANGUAGE_REGISTRY[code as LanguageCode];
  }
  return LANGUAGE_REGISTRY[DEFAULT_SOURCE_LANG];
}

export function isSupportedLanguage(code: string): code is LanguageCode {
  return code in LANGUAGE_REGISTRY;
}

export function getAlternativeLanguages(exclude: LanguageCode): LanguageConfig[] {
  return SUPPORTED_LANGUAGES.filter((lang) => lang.id !== exclude);
}

/**
 * Lightweight client-side heuristic to detect which of two active languages
 * was likely spoken in Auto-Conversation Mode.
 */
const TURKISH_COMMON_WORDS = new Set([
  'merhaba', 'selam', 'evet', 'hayır', 'hayir', 'teşekkür', 'tesekkur', 'teşekkürler',
  'tamam', 'lütfen', 'lutfen', 'nerede', 'ne', 'kadar', 'nasıl', 'nasil', 'iyi',
  'güzel', 'guzel', 'çalış', 'calis', 'iş', 'is', 'su', 'yemek', 'hastane', 'polis',
  'yardım', 'yardim', 'dur', 'gel', 'git', 'para', 'maaş', 'maas', 'patron', 'usta',
  'arkadaş', 'arkadas', 'günaydın', 'gunaydin', 'akşamlar', 'aksamlar', 'sağol', 'sagol',
  'anlamadım', 'anlamadim', 'yavaş', 'yavas', 'konuş', 'konus', 'bir', 'iki', 'üç',
]);

const HINDI_ROMANIZED_WORDS = new Set([
  'namaste', 'haan', 'han', 'nahi', 'nahin', 'dhanyavad', 'shukriya', 'theek', 'thik',
  'kahan', 'kaise', 'kitna', 'paani', 'pani', 'khana', 'kaam', 'paisa', 'paise', 'madad',
  'ruko', 'chalo', 'aao', 'jao', 'bhai', 'sahab', 'malik', 'dawai', 'dard', 'bukhar',
  'samajh', 'dheere', 'bolo', 'boliye', 'kya', 'hai', 'mera', 'meri', 'mujhe', 'aap',
]);

export function detectSpokenLanguageBetweenPair(
  transcript: string,
  langA: LanguageCode,
  langB: LanguageCode,
  fallbackLang: LanguageCode
): LanguageCode {
  const clean = transcript.trim();
  if (!clean) return fallbackLang;

  const hasDevanagari = /[\u0900-\u097F]/.test(clean);
  if (hasDevanagari && (langA === 'hi-IN' || langB === 'hi-IN')) {
    return 'hi-IN';
  }

  const hasTurkishChars = /[ğüşıöçĞÜŞİÖÇ]/.test(clean);
  if (hasTurkishChars && (langA === 'tr-TR' || langB === 'tr-TR')) {
    return 'tr-TR';
  }

  const words = clean.toLowerCase().split(/\s+/);
  let trScore = 0;
  let hiScore = 0;

  for (const w of words) {
    const stripped = w.replace(/[.,!?]/g, '');
    if (TURKISH_COMMON_WORDS.has(stripped)) trScore += 1;
    if (HINDI_ROMANIZED_WORDS.has(stripped)) hiScore += 1;
  }

  if (trScore > hiScore && (langA === 'tr-TR' || langB === 'tr-TR')) {
    return 'tr-TR';
  }
  if (hiScore > trScore && (langA === 'hi-IN' || langB === 'hi-IN')) {
    return 'hi-IN';
  }

  return fallbackLang;
}
