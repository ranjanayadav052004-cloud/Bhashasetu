import type { SavedPhraseItem, UserPreferences } from '@/types/bhashasetu';

const PREFS_KEY = 'bhashasetu_preferences_v1';
const SAVED_PHRASES_KEY = 'bhashasetu_saved_phrases_v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  speechRate: 0.95,
  largeText: true,
  autoSpeak: true,
  autoSaveDailyPhrases: true,
  apiKeys: {
    geminiApiKey: '',
    openaiApiKey: '',
    elevenlabsApiKey: '',
  },
};

let cachedPrefsSnapshot: UserPreferences | null = null;
const prefsListeners = new Set<() => void>();

export function subscribePreferences(listener: () => void): () => void {
  prefsListeners.add(listener);
  return () => {
    prefsListeners.delete(listener);
  };
}

export function getServerPreferencesSnapshot(): UserPreferences {
  return DEFAULT_PREFERENCES;
}

export function loadPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  if (cachedPrefsSnapshot) return cachedPrefsSnapshot;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) {
      cachedPrefsSnapshot = DEFAULT_PREFERENCES;
      return cachedPrefsSnapshot;
    }
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    cachedPrefsSnapshot = {
      speechRate:
        typeof parsed.speechRate === 'number' ? parsed.speechRate : DEFAULT_PREFERENCES.speechRate,
      largeText:
        typeof parsed.largeText === 'boolean' ? parsed.largeText : DEFAULT_PREFERENCES.largeText,
      autoSpeak:
        typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : DEFAULT_PREFERENCES.autoSpeak,
      autoSaveDailyPhrases:
        typeof parsed.autoSaveDailyPhrases === 'boolean'
          ? parsed.autoSaveDailyPhrases
          : DEFAULT_PREFERENCES.autoSaveDailyPhrases,
      apiKeys: {
        geminiApiKey: parsed.apiKeys?.geminiApiKey ?? '',
        openaiApiKey: parsed.apiKeys?.openaiApiKey ?? '',
        elevenlabsApiKey: parsed.apiKeys?.elevenlabsApiKey ?? '',
      },
    };
    return cachedPrefsSnapshot;
  } catch {
    cachedPrefsSnapshot = DEFAULT_PREFERENCES;
    return cachedPrefsSnapshot;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  cachedPrefsSnapshot = prefs;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }
  prefsListeners.forEach((listener) => listener());
}

const EMPTY_SAVED_PHRASES: SavedPhraseItem[] = [];
let cachedSavedSnapshot: SavedPhraseItem[] | null = null;
const savedListeners = new Set<() => void>();

export function subscribeSavedPhrases(listener: () => void): () => void {
  savedListeners.add(listener);
  return () => {
    savedListeners.delete(listener);
  };
}

export function getServerSavedPhrasesSnapshot(): SavedPhraseItem[] {
  return EMPTY_SAVED_PHRASES;
}

export function loadSavedPhrases(): SavedPhraseItem[] {
  if (typeof window === 'undefined') return EMPTY_SAVED_PHRASES;
  if (cachedSavedSnapshot) return cachedSavedSnapshot;
  try {
    const raw = window.localStorage.getItem(SAVED_PHRASES_KEY);
    if (!raw) {
      cachedSavedSnapshot = EMPTY_SAVED_PHRASES;
      return cachedSavedSnapshot;
    }
    const parsed = JSON.parse(raw) as SavedPhraseItem[];
    cachedSavedSnapshot = Array.isArray(parsed) ? parsed : EMPTY_SAVED_PHRASES;
    return cachedSavedSnapshot;
  } catch {
    cachedSavedSnapshot = EMPTY_SAVED_PHRASES;
    return cachedSavedSnapshot;
  }
}

export function writeSavedPhrases(items: SavedPhraseItem[]): void {
  cachedSavedSnapshot = items;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(SAVED_PHRASES_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }
  savedListeners.forEach((listener) => listener());
}

export function removeSavedPhrase(id: string): void {
  const next = loadSavedPhrases().filter((item) => item.id !== id);
  writeSavedPhrases(next);
}

export function clearAllSavedPhrases(): void {
  writeSavedPhrases([]);
}
