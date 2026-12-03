import type { PhraseEntry } from '@/types/bhashasetu';

export interface PhraseCategoryMeta {
  id: PhraseEntry['category'];
  labelHindi: string;
  labelTurkish: string;
  labelEnglish: string;
  icon: string;
}

export const PHRASE_CATEGORIES: PhraseCategoryMeta[] = [
  {
    id: 'workplace',
    labelHindi: 'कार्यस्थल / काम',
    labelTurkish: 'İş Yeri',
    labelEnglish: 'Workplace',
    icon: '🏗️',
  },
  {
    id: 'travel',
    labelHindi: 'टैक्सी / यात्रा',
    labelTurkish: 'Taksi & Yol',
    labelEnglish: 'Taxi & Travel',
    icon: '🚕',
  },
  {
    id: 'food',
    labelHindi: 'खाना / पानी',
    labelTurkish: 'Yemek & Su',
    labelEnglish: 'Food & Water',
    icon: '🍽️',
  },
  {
    id: 'medical',
    labelHindi: 'दवाई / डॉक्टर',
    labelTurkish: 'Sağlık',
    labelEnglish: 'Medical',
    icon: '🏥',
  },
  {
    id: 'emergency',
    labelHindi: 'आपातकाल / मदद',
    labelTurkish: 'Acil Durum',
    labelEnglish: 'Emergency',
    icon: '🚨',
  },
];

export const PHRASEBOOK: PhraseEntry[] = [
  // Workplace
  {
    id: 'wp-1',
    category: 'workplace',
    translations: {
      'hi-IN': 'नमस्ते, मैं भारत से हूँ।',
      'tr-TR': 'Merhaba, ben Hindistan’dan geldim.',
      'en-US': 'Hello, I am from India.',
    },
    turkishPhoneticInHindi: 'मेरहाबा, बेन हिन्दिस्तान-दान गेलदिम',
    hindiPhoneticInLatin: 'Namaste, main Bharat se hoon.',
  },
  {
    id: 'wp-2',
    category: 'workplace',
    translations: {
      'hi-IN': 'कृपया थोड़ा धीरे बोलिए।',
      'tr-TR': 'Lütfen biraz yavaş konuşun.',
      'en-US': 'Please speak a little slowly.',
    },
    turkishPhoneticInHindi: 'ल्युत्फेन बिराज़ यावाश कोनुशुन',
    hindiPhoneticInLatin: 'Kripya thoda dheere boliye.',
  },
  {
    id: 'wp-3',
    category: 'workplace',
    translations: {
      'hi-IN': 'मुझे समझ नहीं आया।',
      'tr-TR': 'Anlamadım, tekrar söyler misiniz?',
      'en-US': 'I did not understand, could you repeat?',
    },
    turkishPhoneticInHindi: 'अनलमदिम, तेकरार सोयलेर मिसिनिज़?',
    hindiPhoneticInLatin: 'Mujhe samajh nahi aaya.',
  },
  {
    id: 'wp-4',
    category: 'workplace',
    translations: {
      'hi-IN': 'सुरक्षा हेलमेट और दस्ताने कहाँ हैं?',
      'tr-TR': 'Baret ve iş eldivenleri nerede?',
      'en-US': 'Where are the safety helmet and gloves?',
    },
    turkishPhoneticInHindi: 'बारेत वे इश एल्दिवेनलेरी नेरेदे?',
    hindiPhoneticInLatin: 'Suraksha helmet aur dastane kahan hain?',
  },
  {
    id: 'wp-5',
    category: 'workplace',
    translations: {
      'hi-IN': 'काम कितने बजे शुरू और खत्म होगा?',
      'tr-TR': 'İş saat kaçta başlayıp bitiyor?',
      'en-US': 'What time does work start and finish?',
    },
    turkishPhoneticInHindi: 'इश साअत काचता बाशलायिप बितियोर?',
    hindiPhoneticInLatin: 'Kaam kitne baje shuru aur khatam hoga?',
  },
  {
    id: 'wp-6',
    category: 'workplace',
    translations: {
      'hi-IN': 'आज की मेरी तनख्वाह / ओवरटाइम कब मिलेगा?',
      'tr-TR': 'Maaşım ve mesai ücretim ne zaman yatacak?',
      'en-US': 'When will my salary and overtime be paid?',
    },
    turkishPhoneticInHindi: 'माआशिम वे मेसाई उजरेतिम ने ज़मान याताजाक?',
    hindiPhoneticInLatin: 'Aaj ki meri tankhwah / overtime kab milega?',
  },
  {
    id: 'wp-7',
    category: 'workplace',
    translations: {
      'hi-IN': 'रुकिए! यहाँ खतरा है।',
      'tr-TR': 'Durun! Burada tehlike var.',
      'en-US': 'Stop! There is danger here.',
    },
    turkishPhoneticInHindi: 'दुरुन! बुरादा तेहलिके वार',
    hindiPhoneticInLatin: 'Rukiye! Yahan khatra hai.',
  },

  // Travel / Taxi
  {
    id: 'tr-1',
    category: 'travel',
    translations: {
      'hi-IN': 'मुझे इस पते पर जाना है।',
      'tr-TR': 'Bu adrese gitmek istiyorum.',
      'en-US': 'I want to go to this address.',
    },
    turkishPhoneticInHindi: 'बु आदरेसे गितमेक इस्तियोरुम',
    hindiPhoneticInLatin: 'Mujhe is pate par jana hai.',
  },
  {
    id: 'tr-2',
    category: 'travel',
    translations: {
      'hi-IN': 'यहाँ रोक दीजिए, धन्यवाद।',
      'tr-TR': 'Burada durabilir misiniz, teşekkürler.',
      'en-US': 'Please stop here, thank you.',
    },
    turkishPhoneticInHindi: 'बुरादा दुराबिलिर मिसिनिज़, तेशेक्क्युर्लेर',
    hindiPhoneticInLatin: 'Yahan rok dijiye, dhanyavad.',
  },
  {
    id: 'tr-3',
    category: 'travel',
    translations: {
      'hi-IN': 'यहाँ से किराया कितना होगा?',
      'tr-TR': 'Buradan oraya ücret ne kadar tutar?',
      'en-US': 'How much will the fare be from here?',
    },
    turkishPhoneticInHindi: 'बुरादान ओराया उजरेत ने कादार तुतार?',
    hindiPhoneticInLatin: 'Yahan se kiraya kitna hoga?',
  },
  {
    id: 'tr-4',
    category: 'travel',
    translations: {
      'hi-IN': 'बस स्टॉप / मेट्रो स्टेशन कहाँ है?',
      'tr-TR': 'Otobüs durağı veya metro nerede?',
      'en-US': 'Where is the bus stop or metro station?',
    },
    turkishPhoneticInHindi: 'ओतोब्युस दुराई वेया मेत्रो नेरेदे?',
    hindiPhoneticInLatin: 'Bus stop / metro station kahan hai?',
  },

  // Food & Water
  {
    id: 'fd-1',
    category: 'food',
    translations: {
      'hi-IN': 'कृपया पीने का पानी दीजिए।',
      'tr-TR': 'Lütfen içme suyu alabilir miyim?',
      'en-US': 'Please give me drinking water.',
    },
    turkishPhoneticInHindi: 'ल्युत्फेन इचमे सुयु अलाबिलिर मियिम?',
    hindiPhoneticInLatin: 'Kripya peene ka paani dijiye.',
  },
  {
    id: 'fd-2',
    category: 'food',
    translations: {
      'hi-IN': 'मैं शाकाहारी हूँ, बिना मांस का खाना दीजिए।',
      'tr-TR': 'Ben vejetaryenim, etsiz yemek istiyorum.',
      'en-US': 'I am vegetarian, please give me food without meat.',
    },
    turkishPhoneticInHindi: 'बेन वेजेतारयेनिम, एतसिज़ येमेक इस्तियोरुम',
    hindiPhoneticInLatin: 'Main shakahari hoon, bina maans ka khana dijiye.',
  },
  {
    id: 'fd-3',
    category: 'food',
    translations: {
      'hi-IN': 'यह कितने का है?',
      'tr-TR': 'Bunun fiyatı ne kadar?',
      'en-US': 'How much does this cost?',
    },
    turkishPhoneticInHindi: 'बुनून फियाति ने कादार?',
    hindiPhoneticInLatin: 'Yah kitne ka hai?',
  },
  {
    id: 'fd-4',
    category: 'food',
    translations: {
      'hi-IN': 'चाय और रोटी मिल सकती है क्या?',
      'tr-TR': 'Çay ve ekmek alabilir miyim?',
      'en-US': 'Can I get tea and bread?',
    },
    turkishPhoneticInHindi: 'चाय वे एकमेक अलाबिलिर मियिम?',
    hindiPhoneticInLatin: 'Chai aur roti mil sakti hai kya?',
  },

  // Medical
  {
    id: 'md-1',
    category: 'medical',
    translations: {
      'hi-IN': 'मेरी तबीयत ठीक नहीं है, मुझे बुखार और दर्द है।',
      'tr-TR': 'Kendimi iyi hissetmiyorum, ateşim ve ağrım var.',
      'en-US': 'I do not feel well, I have a fever and pain.',
    },
    turkishPhoneticInHindi: 'केन्दिमि इयी हिसेत्मियोरुम, आतेशिम वे आरिम वार',
    hindiPhoneticInLatin: 'Meri tabiyat theek nahi hai, mujhe bukhar aur dard hai.',
  },
  {
    id: 'md-2',
    category: 'medical',
    translations: {
      'hi-IN': 'नजदीकी अस्पताल या दवाई की दुकान कहाँ है?',
      'tr-TR': 'En yakın hastane veya eczane nerede?',
      'en-US': 'Where is the nearest hospital or pharmacy?',
    },
    turkishPhoneticInHindi: 'एन याकिन हस्ताने वेया एग्ज़ाने नेरेदे?',
    hindiPhoneticInLatin: 'Najdiki aspatal ya dawai ki dukaan kahan hai?',
  },
  {
    id: 'md-3',
    category: 'medical',
    translations: {
      'hi-IN': 'कृपया डॉक्टर को बुलाइए।',
      'tr-TR': 'Lütfen bir doktor çağırın.',
      'en-US': 'Please call a doctor.',
    },
    turkishPhoneticInHindi: 'ल्युत्फेन बिर दोक्तोर चारिन',
    hindiPhoneticInLatin: 'Kripya doctor ko bulaiye.',
  },

  // Emergency
  {
    id: 'em-1',
    category: 'emergency',
    translations: {
      'hi-IN': 'मदद कीजिए! यह आपातकाल है।',
      'tr-TR': 'Yardım edin! Acil bir durum var.',
      'en-US': 'Please help! This is an emergency.',
    },
    turkishPhoneticInHindi: 'यारदिम एदिन! आजिल बिर दुरुम वार',
    hindiPhoneticInLatin: 'Madad kijiye! Yah aapatkal hai.',
  },
  {
    id: 'em-2',
    category: 'emergency',
    translations: {
      'hi-IN': 'कृपया एम्बुलेंस (112) को फोन कीजिए।',
      'tr-TR': 'Lütfen hemen 112 ambulansı arayın.',
      'en-US': 'Please call an ambulance (112) immediately.',
    },
    turkishPhoneticInHindi: 'ल्युत्फेन हेमेन 112 आम्बुलांसि अरायिन',
    hindiPhoneticInLatin: 'Kripya ambulance (112) ko phone kijiye.',
  },
  {
    id: 'em-3',
    category: 'emergency',
    translations: {
      'hi-IN': 'मेरा पासपोर्ट / फोन खो गया है, पुलिस को बुलाइए।',
      'tr-TR': 'Pasaportum veya telefonum kayboldu, polisi arayın.',
      'en-US': 'My passport or phone is lost, please call the police.',
    },
    turkishPhoneticInHindi: 'पासापोर्तुम वेया तेलेफोनुम काइबोल्दु, पोलिसि अरायिन',
    hindiPhoneticInLatin: 'Mera passport / phone kho gaya hai, police ko bulaiye.',
  },
  {
    id: 'em-4',
    category: 'emergency',
    translations: {
      'hi-IN': 'मेरे दोस्त से बात करवा दीजिए।',
      'tr-TR': 'Lütfen arkadaşımla telefonla konuşun.',
      'en-US': 'Please speak to my friend on the phone.',
    },
    turkishPhoneticInHindi: 'ल्युत्फेन अर्कादाशिमला तेलेफोन्ला कोनुशुन',
    hindiPhoneticInLatin: 'Mere dost se baat karwa dijiye.',
  },
];
