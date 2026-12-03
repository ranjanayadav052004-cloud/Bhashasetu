import type { LanguageCode } from '@/config/languages';

export type AppMode = 'conversation' | 'phrasebook' | 'call';

export interface ClientApiKeys {
  geminiApiKey: string;
  openaiApiKey: string;
  elevenlabsApiKey: string;
}

export interface UserPreferences {
  speechRate: number;
  largeText: boolean;
  autoSpeak: boolean;
  apiKeys: ClientApiKeys;
}

export interface ConversationEntry {
  id: string;
  timestamp: number;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  originalText: string;
  translatedText: string;
  engine: 'phrasebook' | 'gemini' | 'openai' | 'mymemory' | 'offline-fallback';
  speakerSide: 'left' | 'right' | 'local' | 'remote';
}

export interface SavedContact {
  id: string;
  name: string;
  phone: string;
  preferredLang: LanguageCode;
  isFavorite?: boolean;
}

export interface PhraseEntry {
  id: string;
  category: 'workplace' | 'travel' | 'food' | 'medical' | 'emergency';
  translations: Record<LanguageCode, string>;
  /** Hindi Devanagari phonetic guide for speaking Turkish aloud */
  turkishPhoneticInHindi: string;
  /** Simple Latin phonetic guide for speaking Hindi aloud */
  hindiPhoneticInLatin: string;
}
