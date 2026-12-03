# BhashaSetu (भाषासेतु)

Real-time two-way AI voice translation and calling Progressive Web App (PWA) built for **Hindi (हिंदी)**, **Turkish (Türkçe)**, and **English**.

## Key Features
- **Modular Language Registry (`src/config/languages.ts`)**: Add new languages in one place.
- **Face-to-Face Live Voice Conversation**: Dual thumb-friendly mic buttons, Auto-Conversation detection, large high-contrast dual-language subtitles, and instant TTS playback.
- **Offline-Ready 3-Language Phrasebook (`src/data/phrasebook.ts`)**: Essential phrases for workplace, travel, food, medical, and emergencies with Hindi phonetic guides for Turkish.
- **Live Translated Voice Calls (`src/hooks/useWebRTCCall.ts`)**:
  - Browser-to-browser WebRTC audio + live translated captions powered by **Supabase Realtime** (with zero-blocker `BroadcastChannel` local fallback).
  - 1-tap shareable room URL (`/call/[roomId]`) and **WhatsApp Share** button.
  - Android **Contact Picker API** (`navigator.contacts`) + manual dialer fallback.
  - Ready-to-wire **Twilio PSTN Voice webhook** (`/api/call` & `/api/call/twiml`).
- **Zero-Blocker Fallbacks & Settings Drawer**: Works immediately on `localhost` with browser Web Speech API and offline phrasebook/dictionary fallbacks, with an optional Settings Drawer to add Gemini, OpenAI, or ElevenLabs API keys at runtime.

## Local Development
```bash
npm install
npm run dev
```
Open `http://localhost:3000`.

## Render & Supabase Deployment
1. Copy `.env.example` to `.env.local` for local overrides, or set environment variables in Render (`render.yaml` included).
2. `npm run build` && `npm run start`
