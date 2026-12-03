import { getLanguageConfig, type LanguageCode } from '@/config/languages';
import { PHRASEBOOK } from '@/data/phrasebook';

export interface OfflineTranslationResult {
  translatedText: string;
  engine: 'phrasebook' | 'offline-fallback';
}

interface BilingualEntry {
  'hi-IN': string;
  'tr-TR': string;
  'en-US': string;
}

const COMMON_PHRASES: BilingualEntry[] = [
  { 'hi-IN': 'नमस्ते', 'tr-TR': 'Merhaba', 'en-US': 'Hello' },
  { 'hi-IN': 'सुप्रभात', 'tr-TR': 'Günaydın', 'en-US': 'Good morning' },
  { 'hi-IN': 'शुभ रात्रि', 'tr-TR': 'İyi geceler', 'en-US': 'Good night' },
  { 'hi-IN': 'धन्यवाद', 'tr-TR': 'Teşekkür ederim', 'en-US': 'Thank you' },
  { 'hi-IN': 'शुक्रिया', 'tr-TR': 'Teşekkürler', 'en-US': 'Thanks' },
  { 'hi-IN': 'हाँ', 'tr-TR': 'Evet', 'en-US': 'Yes' },
  { 'hi-IN': 'नहीं', 'tr-TR': 'Hayır', 'en-US': 'No' },
  { 'hi-IN': 'ठीक है', 'tr-TR': 'Tamam', 'en-US': 'Okay' },
  { 'hi-IN': 'कृपया', 'tr-TR': 'Lütfen', 'en-US': 'Please' },
  { 'hi-IN': 'माफ़ कीजिए', 'tr-TR': 'Özür dilerim', 'en-US': 'Excuse me / Sorry' },
  { 'hi-IN': 'आप कैसे हैं?', 'tr-TR': 'Nasılsınız?', 'en-US': 'How are you?' },
  { 'hi-IN': 'मैं ठीक हूँ', 'tr-TR': 'İyiyim', 'en-US': 'I am fine' },
  { 'hi-IN': 'पानी', 'tr-TR': 'Su', 'en-US': 'Water' },
  { 'hi-IN': 'खाना', 'tr-TR': 'Yemek', 'en-US': 'Food' },
  { 'hi-IN': 'चाय', 'tr-TR': 'Çay', 'en-US': 'Tea' },
  { 'hi-IN': 'अस्पताल', 'tr-TR': 'Hastane', 'en-US': 'Hospital' },
  { 'hi-IN': 'दवाई', 'tr-TR': 'İlaç', 'en-US': 'Medicine' },
  { 'hi-IN': 'पुलिस', 'tr-TR': 'Polis', 'en-US': 'Police' },
  { 'hi-IN': 'मदद', 'tr-TR': 'Yardım', 'en-US': 'Help' },
  { 'hi-IN': 'काम', 'tr-TR': 'İş', 'en-US': 'Work' },
  { 'hi-IN': 'पैसा', 'tr-TR': 'Para', 'en-US': 'Money' },
  { 'hi-IN': 'तनख्वाह', 'tr-TR': 'Maaş', 'en-US': 'Salary' },
  { 'hi-IN': 'रुको', 'tr-TR': 'Dur', 'en-US': 'Stop' },
  { 'hi-IN': 'चलो', 'tr-TR': 'Hadi gidelim', 'en-US': 'Let us go' },
  { 'hi-IN': 'यहाँ', 'tr-TR': 'Burada', 'en-US': 'Here' },
  { 'hi-IN': 'वहाँ', 'tr-TR': 'Orada', 'en-US': 'There' },
  { 'hi-IN': 'कहाँ है?', 'tr-TR': 'Nerede?', 'en-US': 'Where is it?' },
  { 'hi-IN': 'कितना है?', 'tr-TR': 'Ne kadar?', 'en-US': 'How much?' },
  { 'hi-IN': 'मैं भारत से हूँ', 'tr-TR': 'Ben Hindistan’dan geldim', 'en-US': 'I am from India' },
  { 'hi-IN': 'मुझे मदद चाहिए', 'tr-TR': 'Yardıma ihtiyacım var', 'en-US': 'I need help' },
  { 'hi-IN': 'नमस्ते भाई, काम कैसा चल रहा है?', 'tr-TR': 'Merhaba arkadaşım, işler nasıl gidiyor?', 'en-US': 'Hello brother, how is work going?' },
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[।.,!?;:'"’‘()]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchOfflineTranslation(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): OfflineTranslationResult | null {
  const normalized = normalizeText(text);
  if (!normalized) return null;

  for (const phrase of PHRASEBOOK) {
    if (normalizeText(phrase.translations[sourceLang]) === normalized) {
      return {
        translatedText: phrase.translations[targetLang],
        engine: 'phrasebook',
      };
    }
  }

  for (const entry of COMMON_PHRASES) {
    if (normalizeText(entry[sourceLang]) === normalized) {
      return {
        translatedText: entry[targetLang],
        engine: 'phrasebook',
      };
    }
  }

  return null;
}

export function offlineWordFallback(
  text: string,
  sourceLang: LanguageCode,
  targetLang: LanguageCode
): OfflineTranslationResult {
  const exact = matchOfflineTranslation(text, sourceLang, targetLang);
  if (exact) return exact;

  const words = text.split(/\s+/);
  const wordMap = new Map<string, string>();
  for (const entry of COMMON_PHRASES) {
    wordMap.set(normalizeText(entry[sourceLang]), entry[targetLang]);
  }

  let matchedAny = false;
  const translatedTokens = words.map((token) => {
    const clean = normalizeText(token);
    const hit = wordMap.get(clean);
    if (hit) {
      matchedAny = true;
      return hit;
    }
    return token;
  });

  if (matchedAny) {
    return {
      translatedText: translatedTokens.join(' '),
      engine: 'offline-fallback',
    };
  }

  const targetMeta = getLanguageConfig(targetLang);
  return {
    translatedText: `[${targetMeta.nativeName} Demo] ${text}`,
    engine: 'offline-fallback',
  };
}
