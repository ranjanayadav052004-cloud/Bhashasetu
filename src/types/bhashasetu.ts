import type { LanguageCode } from '@/config/languages';

export type AppMode = 'conversation' | 'call' | 'phrasebook' | 'saved';

export interface ClientApiKeys {
  geminiApiKey: string;
  openaiApiKey: string;
  elevenlabsApiKey: string;
}

export interface UserPreferences {
  speechRate: number;
  largeText: boolean;
  autoSpeak: boolean;
  autoSaveDailyPhrases: boolean;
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

export interface SavedPhraseItem {
  id: string;
  createdAt: number;
  updatedAt: number;
  useCount: number;
  source: 'manual' | 'auto';
  translations: Record<LanguageCode, string>;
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
