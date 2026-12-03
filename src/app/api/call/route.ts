import { NextResponse } from 'next/server';
import { getLanguageConfig, isSupportedLanguage } from '@/config/languages';

interface OutboundCallRequest {
  to?: string;
  callerLang?: string;
  calleeLang?: string;
  roomId?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as OutboundCallRequest;
    const to = body.to?.trim() ?? '';
    const callerLang = isSupportedLanguage(body.callerLang ?? '') ? body.callerLang! : 'hi-IN';
    const calleeLang = isSupportedLanguage(body.calleeLang ?? '') ? body.calleeLang! : 'tr-TR';
    const roomId = body.roomId?.trim() || `BS-${Math.floor(1000 + Math.random() * 9000)}`;

    if (!to) {
      return NextResponse.json({ error: 'Phone number is required' }, { status: 400 });
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim();
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim();
    const fromNumber = process.env.TWILIO_PHONE_NUMBER?.trim();
    const appUrl =
      process.env.NEXT_PUBLIC_APP_URL?.trim() ||
      request.headers.get('origin') ||
      'http://localhost:3000';

    if (!accountSid || !authToken || !fromNumber) {
      const calleeMeta = getLanguageConfig(calleeLang);
      return NextResponse.json({
        configured: false,
        mode: 'webrtc-fallback',
        roomId,
        shareUrl: `${appUrl}/call/${encodeURIComponent(roomId)}?lang=${encodeURIComponent(calleeLang)}`,
        message: `Twilio credentials are not set in .env.local yet. Share the free WebRTC room link on WhatsApp for ${calleeMeta.nativeName} voice translation, or dial directly using your phone.`,
      });
    }

    const twimlUrl = `${appUrl}/api/call/twiml?callerLang=${encodeURIComponent(callerLang)}&calleeLang=${encodeURIComponent(calleeLang)}&roomId=${encodeURIComponent(roomId)}`;

    const formData = new URLSearchParams();
    formData.set('To', to);
    formData.set('From', fromNumber);
    formData.set('Url', twimlUrl);

    const basicAuth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
    const twilioRes = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Calls.json`,
      {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: formData.toString(),
      }
    );

    const twilioPayload = (await twilioRes.json()) as {
      sid?: string;
      status?: string;
      message?: string;
    };

    if (!twilioRes.ok) {
      return NextResponse.json(
        {
          configured: true,
          error: twilioPayload.message || 'Twilio call initiation failed',
        },
        { status: twilioRes.status }
      );
    }

    return NextResponse.json({
      configured: true,
      mode: 'twilio-pstn',
      callSid: twilioPayload.sid,
      status: twilioPayload.status ?? 'queued',
      roomId,
    });
  } catch {
    return NextResponse.json({ error: 'Invalid call request' }, { status: 400 });
  }
}
