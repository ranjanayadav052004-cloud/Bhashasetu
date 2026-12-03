import { NextResponse } from 'next/server';
import { isSupabaseConfigured } from '@/lib/supabase';

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'bhashasetu',
    supabaseConfigured: isSupabaseConfigured(),
    aiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim()),
    ttsConfigured: Boolean(process.env.ELEVENLABS_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim()),
    twilioConfigured: Boolean(
      process.env.TWILIO_ACCOUNT_SID?.trim() &&
        process.env.TWILIO_AUTH_TOKEN?.trim() &&
        process.env.TWILIO_PHONE_NUMBER?.trim()
    ),
  });
}
