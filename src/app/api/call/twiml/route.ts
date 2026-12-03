import { getLanguageConfig, isSupportedLanguage } from '@/config/languages';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  const callerLang = isSupportedLanguage(url.searchParams.get('callerLang') ?? '')
    ? url.searchParams.get('callerLang')!
    : 'hi-IN';
  const calleeLang = isSupportedLanguage(url.searchParams.get('calleeLang') ?? '')
    ? url.searchParams.get('calleeLang')!
    : 'tr-TR';

  const callee = getLanguageConfig(calleeLang);
  const caller = getLanguageConfig(callerLang);

  let spokenSpeech = '';
  try {
    const formData = await request.formData();
    spokenSpeech = String(formData.get('SpeechResult') ?? '').trim();
  } catch {
    spokenSpeech = '';
  }

  let replyLine =
    callee.id === 'tr-TR'
      ? `Merhaba. BhashaSetu sesli çeviri araması bağlandı. ${caller.nativeName} konuşan bir arkadaşınız sizinle konuşmak istiyor. Lütfen konuşun.`
      : callee.id === 'hi-IN'
        ? `नमस्ते। भाषासेतु लाइव अनुवाद कॉल जुड़ी है। कृपया बोलिए।`
        : `Hello. You are connected via BhashaSetu live voice translation. Please speak after the tone.`;

  if (spokenSpeech) {
    replyLine = `Heard: ${spokenSpeech}. Please continue speaking.`;
  }

  const actionUrl = `${url.origin}/api/call/twiml?callerLang=${encodeURIComponent(callerLang)}&calleeLang=${encodeURIComponent(calleeLang)}`;

  const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say language="${escapeXml(callee.ttsLang)}">${escapeXml(replyLine)}</Say>
  <Gather input="speech" language="${escapeXml(callee.speechRecognitionLang)}" speechTimeout="auto" action="${escapeXml(actionUrl)}" method="POST">
    <Pause length="1"/>
  </Gather>
</Response>`;

  return new Response(twiml, {
    status: 200,
    headers: { 'Content-Type': 'text/xml; charset=utf-8' },
  });
}

export async function GET(request: Request) {
  return POST(request);
}
