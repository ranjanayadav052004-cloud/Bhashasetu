import { SUPPORTED_LANGUAGES, type LanguageCode } from '@/config/languages';
import { requestTranslate } from '@/lib/speech';
import { loadSavedPhrases, writeSavedPhrases } from '@/lib/storage';
import type { SavedPhraseItem, UserPreferences } from '@/types/bhashasetu';

const TRIVIAL_FILLERS = new Set([
  'hello',
  'hi',
  'hey',
  'ok',
  'okay',
  'yes',
  'no',
  'yeah',
  'yep',
  'nope',
  'thanks',
  'thank you',
  'haan',
  'han',
  'nahi',
  'nahin',
  'theek hai',
  'thik hai',
  'achha',
  'accha',
  'namaste',
  'नमस्ते',
  'हाँ',
  'नहीं',
  'ठीक है',
  'अच्छा',
  'धन्यवाद',
  'शुक्रिया',
  'merhaba',
  'selam',
  'evet',
  'hayır',
  'hayir',
  'tamam',
  'teşekkürler',
  'tesekkurler',
  'sağol',
  'sagol',
]);

const USEFUL_TOPIC_PATTERN =
  /(work|factory|site|salary|overtime|helmet|glove|shift|manager|boss|break|time|clock|hour|where|left|right|straight|stop|bus|metro|taxi|address|hospital|doctor|medicine|fever|pain|ambulance|police|help|water|food|tea|bread|vegetarian|meat|price|much|money|buy|shop|room|toilet|restroom|काम|फैक्ट्री|साइट|तनख्वाह|वेतन|हेलमेट|दस्ताने|कहाँ|किधर|रुकिए|टैक्सी|बस|मेट्रो|पता|अस्पताल|डॉक्टर|दवाई|बुखार|दर्द|मदद|पानी|खाना|चाय|रोटी|शाकाहारी|कितना|पैसा|बजे|समय|दुकान|कब|कृपया|iş|fabrika|şantiye|maaş|mesai|baret|eldiven|nerede|sağ|sol|düz|dur|taksi|otobüs|metro|adres|hastane|doktor|ilaç|ateş|ağrı|yardım|su|yemek|çay|ekmek|vejetaryen|ne kadar|para|saat|kaçta|lütfen)/i;

const sessionPhraseCounts = new Map<string, number>();

export function normalizePhraseKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[।.,!?;:'"’‘()\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPhraseSaved(text: string, savedList: SavedPhraseItem[]): boolean {
  const norm = normalizePhraseKey(text);
  if (!norm) return false;
  return savedList.some((item) =>
    SUPPORTED_LANGUAGES.some((l) => normalizePhraseKey(item.translations[l.id]) === norm)
  );
}

/**
 * Tracks repetition and filters out trivial filler words so only useful daily
 * phrases (work, directions, health, shopping, time, requests, or repeated phrases)
 * are auto-saved.
 */
export function shouldAutoSavePhrase(
  originalText: string,
  translatedText: string
): boolean {
  const normOrig = normalizePhraseKey(originalText);
  const normTrans = normalizePhraseKey(translatedText);
  if (!normOrig || !normTrans) return false;

  if (TRIVIAL_FILLERS.has(normOrig) || TRIVIAL_FILLERS.has(normTrans)) {
    return false;
  }

  const nextCount = (sessionPhraseCounts.get(normOrig) ?? 0) + 1;
  sessionPhraseCounts.set(normOrig, nextCount);

  if (nextCount >= 2) {
    return true;
  }

  const wordCount = normOrig.split(' ').filter(Boolean).length;
  if (wordCount <= 1 && normOrig.length < 10) {
    return false;
  }

  if (USEFUL_TOPIC_PATTERN.test(originalText) || USEFUL_TOPIC_PATTERN.test(translatedText)) {
    return true;
  }

  return wordCount >= 3 && normOrig.length >= 12;
}

/**
 * Populates all 3 languages (hi-IN, tr-TR, en-US) and saves deduplicated to localStorage.
 */
export async function saveTrilingualPhrase(options: {
  originalText: string;
  translatedText: string;
  sourceLang: LanguageCode;
  targetLang: LanguageCode;
  prefs: UserPreferences;
  source: 'manual' | 'auto';
}): Promise<SavedPhraseItem> {
  const { originalText, translatedText, sourceLang, targetLang, prefs, source } = options;
  const cleanOrig = originalText.trim();
  const cleanTrans = translatedText.trim();

  const existing = loadSavedPhrases();
  const normOrig = normalizePhraseKey(cleanOrig);
  const normTrans = normalizePhraseKey(cleanTrans);

  const matchIdx = existing.findIndex((item) => {
    const values = Object.values(item.translations).map(normalizePhraseKey);
    return values.includes(normOrig) || values.includes(normTrans);
  });

  if (matchIdx >= 0) {
    const current = existing[matchIdx];
    const updatedItem: SavedPhraseItem = {
      ...current,
      updatedAt: Date.now(),
      useCount: current.useCount + 1,
      source: source === 'manual' ? 'manual' : current.source,
    };
    const nextList = [updatedItem, ...existing.filter((_, i) => i !== matchIdx)];
    writeSavedPhrases(nextList);
    return updatedItem;
  }

  const translations: Record<LanguageCode, string> = {
    'hi-IN': '',
    'tr-TR': '',
    'en-US': '',
  };
  translations[sourceLang] = cleanOrig;
  translations[targetLang] = cleanTrans;

  const missingLangs = SUPPORTED_LANGUAGES.map((l) => l.id).filter(
    (id) => !translations[id]
  );

  // Use English or Hindi as the pivot when generating the 3rd translation for high accuracy
  const pivotLang: LanguageCode = translations['en-US']
    ? 'en-US'
    : sourceLang;
  const pivotText = translations[pivotLang] || cleanOrig;

  await Promise.all(
    missingLangs.map(async (missing) => {
      const res = await requestTranslate(pivotText, pivotLang, missing, prefs);
      translations[missing] = res.translatedText;
    })
  );

  const newItem: SavedPhraseItem = {
    id: `saved-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    useCount: 1,
    source,
    translations,
  };

  const nextList = [newItem, ...existing].slice(0, 120);
  writeSavedPhrases(nextList);
  return newItem;
}
