import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const HEALTH_BODY = '{"status":"ok"}';

const HEALTH_HEADERS = {
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

/** Returns a tiny 15-byte JSON health payload for uptime monitors. */
export async function GET() {
  return new NextResponse(HEALTH_BODY, {
    status: 200,
    headers: HEALTH_HEADERS,
  });
}

/** Handles HTTP HEAD uptime probes with 200 OK and matching cache headers. */
export async function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: HEALTH_HEADERS,
  });
}
