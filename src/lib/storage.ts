import type { SavedContact, UserPreferences } from '@/types/bhashasetu';

const PREFS_KEY = 'bhashasetu_preferences_v1';
const CONTACTS_KEY = 'bhashasetu_contacts_v1';

export const DEFAULT_PREFERENCES: UserPreferences = {
  speechRate: 0.95,
  largeText: true,
  autoSpeak: true,
  apiKeys: {
    geminiApiKey: '',
    openaiApiKey: '',
    elevenlabsApiKey: '',
  },
};

export const DEFAULT_CONTACTS: SavedContact[] = [
  {
    id: 'demo-supervisor',
    name: 'Ahmet Usta (Site Supervisor)',
    phone: '+90 532 000 0101',
    preferredLang: 'tr-TR',
    isFavorite: true,
  },
  {
    id: 'demo-friend',
    name: 'Ramesh Kumar (Site Buddy)',
    phone: '+91 98100 00202',
    preferredLang: 'hi-IN',
    isFavorite: true,
  },
  {
    id: 'demo-manager',
    name: 'HR Office / Manager',
    phone: '+90 212 000 0303',
    preferredLang: 'en-US',
  },
];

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

let cachedContactsSnapshot: SavedContact[] | null = null;
const contactsListeners = new Set<() => void>();

export function subscribeContacts(listener: () => void): () => void {
  contactsListeners.add(listener);
  return () => {
    contactsListeners.delete(listener);
  };
}

export function getServerContactsSnapshot(): SavedContact[] {
  return DEFAULT_CONTACTS;
}

export function loadContacts(): SavedContact[] {
  if (typeof window === 'undefined') return DEFAULT_CONTACTS;
  if (cachedContactsSnapshot) return cachedContactsSnapshot;
  try {
    const raw = window.localStorage.getItem(CONTACTS_KEY);
    if (!raw) {
      cachedContactsSnapshot = DEFAULT_CONTACTS;
      return cachedContactsSnapshot;
    }
    const parsed = JSON.parse(raw) as SavedContact[];
    cachedContactsSnapshot =
      Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_CONTACTS;
    return cachedContactsSnapshot;
  } catch {
    cachedContactsSnapshot = DEFAULT_CONTACTS;
    return cachedContactsSnapshot;
  }
}

export function saveContacts(contacts: SavedContact[]): void {
  cachedContactsSnapshot = contacts;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts));
    } catch {
      // Ignore storage quota errors
    }
  }
  contactsListeners.forEach((listener) => listener());
}
