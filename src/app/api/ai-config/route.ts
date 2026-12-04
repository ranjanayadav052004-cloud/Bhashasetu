import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json({
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
  });
}
