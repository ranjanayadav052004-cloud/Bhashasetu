'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Copy,
  MessageCircle,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getLanguageConfig,
  isSupportedLanguage,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
} from '@/config/languages';
import { useWebRTCCall } from '@/hooks/useWebRTCCall';
import { isPhraseSaved, saveTrilingualPhrase } from '@/lib/savedHistory';
import {
  getServerSavedPhrasesSnapshot,
  loadSavedPhrases,
  subscribeSavedPhrases,
} from '@/lib/storage';
import { isSpeechAudioUnlocked, speakTranslatedAudio, unlockSpeechAudio } from '@/lib/speech';
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

interface CallModeProps {
  prefs: UserPreferences;
  initialRoomId?: string;
  initialMyLang?: LanguageCode;
  autoJoinRoom?: boolean;
}

const emptySubscribe = () => () => {};

function generateRoomId(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `BS-${num}`;
}

export function CallMode({
  prefs,
  initialRoomId,
  initialMyLang,
  autoJoinRoom = false,
}: CallModeProps) {
  const [myLang, setMyLang] = useState<LanguageCode>(initialMyLang ?? 'hi-IN');
  const [calleeLang, setCalleeLang] = useState<LanguageCode>(
    initialMyLang === 'tr-TR' ? 'hi-IN' : 'tr-TR'
  );
  const [roomInput, setRoomInput] = useState<string>(() => initialRoomId || generateRoomId());
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [callTextInput, setCallTextInput] = useState<string>('');
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => isSpeechAudioUnlocked());
  const [savingId, setSavingId] = useState<string>('');
  const originUrl = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => 'http://localhost:3000'
  );
  const savedPhrases = useSyncExternalStore(
    subscribeSavedPhrases,
    loadSavedPhrases,
    getServerSavedPhrasesSnapshot
  );
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  const call = useWebRTCCall({ prefs, remoteAudioRef });

  useEffect(() => {
    if (autoJoinRoom && initialRoomId && call.status === 'idle') {
      const myChosen = initialMyLang && isSupportedLanguage(initialMyLang) ? initialMyLang : 'tr-TR';
      const peerChosen = myChosen === 'hi-IN' ? 'tr-TR' : 'hi-IN';
      void call.joinRoom(initialRoomId, myChosen, peerChosen);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoJoinRoom, initialRoomId]);

  const activeRoomId = call.roomId || roomInput;

  const shareUrl = useMemo(() => {
    return `${originUrl}/call/${encodeURIComponent(activeRoomId)}?lang=${encodeURIComponent(calleeLang)}`;
  }, [activeRoomId, calleeLang, originUrl]);

  const whatsappShareHref = useMemo(() => {
    const calleeMeta = getLanguageConfig(calleeLang);
    const text = [
      `BhashaSetu Live Voice Translation Call (${calleeMeta.nativeName})`,
      `Tap link in browser (No app download needed): ${shareUrl}`,
    ].join('\n');
    return `https://wa.me/?text=${encodeURIComponent(text)}`;
  }, [calleeLang, shareUrl]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleStartWebRtcCall = useCallback(
    async (customRoom?: string) => {
      unlockSpeechAudio();
      setAudioUnlocked(true);
      const targetRoom = customRoom || roomInput || generateRoomId();
      setRoomInput(targetRoom);
      await call.joinRoom(targetRoom, myLang, calleeLang);
    },
    [call, calleeLang, myLang, roomInput]
  );

  const handleStartLiveCallWithWhatsApp = useCallback(async () => {
    unlockSpeechAudio();
    setAudioUnlocked(true);
    const freshRoom = generateRoomId();
    setRoomInput(freshRoom);

    const calleeMeta = getLanguageConfig(calleeLang);
    const link = `${originUrl}/call/${encodeURIComponent(freshRoom)}?lang=${encodeURIComponent(calleeLang)}`;
    const inviteText = [
      `BhashaSetu Live Voice Translation Call (${calleeMeta.nativeName})`,
      `Tap link in browser (No app download needed): ${link}`,
    ].join('\n');
    const waHref = `https://wa.me/?text=${encodeURIComponent(inviteText)}`;

    window.open(waHref, '_blank', 'noopener,noreferrer');
    await call.joinRoom(freshRoom, myLang, calleeLang);
  }, [call, calleeLang, myLang, originUrl]);

  const handleCallTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callTextInput.trim()) return;
    unlockSpeechAudio();
    setAudioUnlocked(true);
    const msg = callTextInput;
    setCallTextInput('');
    await call.sendLiveUtterance(msg);
  };

  const handleManualSave = async (c: ConversationEntry) => {
    setSavingId(c.id);
    try {
      await saveTrilingualPhrase({
        originalText: c.originalText,
        translatedText: c.translatedText,
        sourceLang: c.sourceLang,
        targetLang: c.targetLang,
        prefs,
        source: 'manual',
      });
    } finally {
      setSavingId('');
    }
  };

  const isInCall = call.status === 'connecting' || call.status === 'waiting' || call.status === 'connected';

  // Active Call Screen (Clean, minimal native-phone layout)
  if (isInCall) {
    const isPeerReady = call.peerConnected || call.peerCount >= 2;
    const displayCount = isPeerReady ? Math.max(2, call.peerCount) : 1;

    return (
      <div className="flex flex-1 flex-col gap-3">
        <audio
          ref={remoteAudioRef}
          autoPlay
          playsInline
          muted={call.remoteAudioMuted}
          className="hidden"
        />

        {/* Minimal Top Bar: Connection Badge, My Language Dropdown, Original Voice Toggle */}
        <section className="rounded-2xl border border-white/10 bg-slate-950/75 p-3 shadow-lg backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-slate-900/90 px-3 py-1.5 text-xs font-extrabold">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isPeerReady ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400 animate-ping'
                }`}
              />
              <span className={isPeerReady ? 'text-emerald-300' : 'text-amber-200'}>
                {isPeerReady ? `Connected (${displayCount}/2)` : `Waiting (${displayCount}/2)`}
              </span>
            </div>

            <select
              aria-label="My call language"
              value={call.myLang}
              onChange={(e) => call.setMyLang(e.target.value as LanguageCode)}
              className="min-h-[36px] rounded-full border border-white/10 bg-slate-900 px-3 py-1 text-xs font-extrabold text-white focus:border-orange-500 focus:outline-none"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id} className="bg-slate-900">
                  {l.countryCode} • {l.nativeName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={call.toggleRemoteAudio}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition ${
                call.remoteAudioMuted
                  ? 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                  : 'border-sky-400/50 bg-sky-600/30 text-sky-200'
              }`}
              title="Toggle raw peer voice pass-through"
            >
              {call.remoteAudioMuted ? (
                <VolumeX className="h-3.5 w-3.5 text-slate-400" />
              ) : (
                <Volume2 className="h-3.5 w-3.5 text-sky-300" />
              )}
              <span>Original Voice</span>
            </button>
          </div>

          {!isPeerReady && (
            <div className="mt-2.5 flex items-center gap-2 border-t border-white/10 pt-2.5">
              <span className="font-mono text-[11px] font-bold text-slate-400">
                {call.roomId}
              </span>
              <button
                type="button"
                onClick={handleCopyShareLink}
                className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedLink ? 'Copied' : 'Copy Link'}
              </button>
              <a
                href={whatsappShareHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex flex-1 items-center justify-center gap-1 rounded-xl bg-green-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-green-500"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                WhatsApp
              </a>
            </div>
          )}
        </section>

        {/* Single Large Clear Audio Unlock Button for Mobile Browsers */}
        {!audioUnlocked && (
          <button
            type="button"
            onClick={() => {
              unlockSpeechAudio();
              setAudioUnlocked(true);
            }}
            className="flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl border border-amber-400/60 bg-gradient-to-r from-amber-500/30 via-orange-500/30 to-emerald-500/30 px-4 py-3.5 text-base font-black text-white shadow-lg transition hover:brightness-110 active:scale-[0.98]"
          >
            <Volume2 className="h-6 w-6 text-amber-300" />
            <span>🔊 आवाज़ चालू करें / Tap to Enable Speaker</span>
          </button>
        )}

        {call.errorMsg && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
            {call.errorMsg}
          </div>
        )}

        {/* Center: Large Readable Dual-Language Subtitles */}
        <section className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/60 p-3.5 min-h-[250px] backdrop-blur-md">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2 text-xs text-slate-400">
            <span className="flex items-center gap-2 font-bold">
              <span
                className={`h-2 w-2 rounded-full ${
                  call.peerTranslating || call.isProcessingTurn
                    ? 'bg-sky-400 animate-ping'
                    : call.isMuted
                      ? 'bg-red-400'
                      : call.isVoiceActive
                        ? 'bg-emerald-400 animate-ping'
                        : 'bg-emerald-500/70'
                }`}
              />
              {call.isProcessingTurn || call.peerTranslating
                ? 'Translating...'
                : call.isMuted
                  ? 'माइक बंद / Mic Muted'
                  : call.isVoiceActive
                    ? 'सुन रहा हूँ... / Speaking...'
                    : 'हैंड्स-फ़्री चालू / Hands-Free Ready'}
            </span>
            <div className="flex items-center gap-2">
              {call.aiStatusPill && (
                <span className="max-w-[165px] truncate rounded-full border border-sky-400/30 bg-sky-950/60 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                  {call.aiStatusPill}
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                <Radio className="h-3 w-3 text-emerald-400" />
                {call.signalingMode === 'supabase' ? 'Live' : 'Local'}
              </span>
            </div>
          </div>

          {/* Subtle Noise-Filtered Audio Level Meter */}
          {!call.isMuted && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-400 transition-all duration-75"
                style={{ width: `${Math.round(call.audioLevel * 100)}%` }}
              />
            </div>
          )}

          {call.captions.length === 0 && (
            <div className="py-12 text-center text-base font-bold text-slate-300">
              सीधे बोलिए — अपने आप अनुवाद होगा।
              <div className="mt-1.5 text-xs font-medium text-slate-400">
                Just speak naturally. Noise-filtered voice is translated &amp; spoken aloud.
              </div>
            </div>
          )}

          {call.captions.map((c) => {
            const isLocal = c.speakerSide === 'local';
            const savedAlready = isPhraseSaved(c.originalText, savedPhrases);

            return (
              <div
                key={c.id}
                className={`rounded-2xl border p-4 shadow-md ${
                  isLocal
                    ? 'border-orange-500/35 bg-gradient-to-br from-orange-950/45 to-slate-900/70'
                    : 'border-emerald-500/40 bg-gradient-to-br from-emerald-950/50 to-slate-900/70'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs text-slate-300">
                  <span className="font-bold">
                    {isLocal ? 'आप / You' : 'कॉलर / Peer'} ({getLanguageConfig(c.sourceLang).countryCode} →{' '}
                    {getLanguageConfig(c.targetLang).countryCode})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleManualSave(c)}
                      disabled={savingId === c.id}
                      className={`inline-flex min-h-[32px] items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                        savedAlready
                          ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-slate-900/90 text-slate-200 hover:bg-slate-800'
                      }`}
                      aria-label="Save phrase"
                    >
                      <Star className={`h-3.5 w-3.5 ${savedAlready ? 'fill-amber-400 text-amber-400' : ''}`} />
                      {savedAlready ? 'Saved' : 'Save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        unlockSpeechAudio();
                        setAudioUnlocked(true);
                        void speakTranslatedAudio(c.translatedText, c.targetLang, prefs, {
                          interrupt: true,
                          rateOverride: 1.08,
                        });
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-xl border border-white/10 bg-slate-900/90 px-2.5 py-1 text-xs font-bold text-amber-300 hover:bg-slate-800"
                      aria-label="Replay audio"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <p className="text-2xl font-extrabold leading-snug text-white">
                  {c.translatedText}
                </p>
                <p className="mt-1.5 border-t border-white/10 pt-1.5 text-sm text-slate-300">
                  {c.originalText}
                </p>
              </div>
            );
          })}
        </section>

        {/* Subtle 1-Line Text Input for Noisy Environments */}
        <form onSubmit={handleCallTextSubmit} className="flex gap-2">
          <input
            type="text"
            value={callTextInput}
            onChange={(e) => setCallTextInput(e.target.value)}
            placeholder="लिखकर भेजें / Type message..."
            className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-slate-950/75 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!callTextInput.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40"
            aria-label="Send message"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>

        {/* Bottom: ONLY Two Simple Buttons — Mute Mic & Red End Call */}
        <div className="grid grid-cols-2 gap-3 pt-0.5">
          <button
            type="button"
            onClick={call.toggleMute}
            className={`flex min-h-[64px] items-center justify-center gap-2.5 rounded-[22px] px-4 py-3.5 text-base font-extrabold shadow-lg transition active:scale-[0.98] ${
              call.isMuted
                ? 'bg-amber-600 text-white'
                : 'border border-white/10 bg-slate-800 text-white hover:bg-slate-700'
            }`}
          >
            {call.isMuted ? <MicOff className="h-6 w-6" /> : <Mic className="h-6 w-6" />}
            <span>{call.isMuted ? 'Unmute Mic' : 'Mute Mic'}</span>
          </button>

          <button
            type="button"
            onClick={call.leaveRoom}
            className="flex min-h-[64px] items-center justify-center gap-2.5 rounded-[22px] bg-gradient-to-r from-red-600 to-rose-600 px-4 py-3.5 text-base font-extrabold text-white shadow-lg shadow-red-600/30 transition hover:from-red-500 hover:to-rose-500 active:scale-[0.98]"
          >
            <PhoneOff className="h-6 w-6" />
            <span>End Call</span>
          </button>
        </div>
      </div>
    );
  }

  // Clean WhatsApp-Only Pre-Call Setup (Zero SIM Dialer / Contact Picker Clutter)
  return (
    <div className="flex flex-1 flex-col justify-between gap-4 pb-2">
      <div className="space-y-4">
        {/* Primary High-Contrast Live Translated Call CTA */}
        <button
          type="button"
          onClick={() => void handleStartLiveCallWithWhatsApp()}
          className="flex min-h-[68px] w-full items-center justify-center gap-3 rounded-[24px] border border-emerald-300/30 bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-600 px-5 py-4 text-center text-base font-black text-white shadow-xl shadow-emerald-600/30 transition hover:from-emerald-400 hover:to-teal-500 active:scale-[0.98]"
        >
          <MessageCircle className="h-6 w-6 shrink-0" />
          <div className="text-left">
            <div className="text-base font-black leading-tight">
              Start Live Translated Call (WhatsApp Link)
            </div>
            <div className="text-xs font-semibold text-white/90">
              WhatsApp पर लिंक भेजें और तुरंत कॉल शुरू करें
            </div>
          </div>
        </button>

        {/* Clean Browser Call Room Card */}
        <section className="rounded-2xl border border-white/10 bg-slate-950/65 p-4 shadow-lg backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-white">
                लाइव अनुवाद कॉल रूम / Live Browser Call
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                बिना ऐप डाउनलोड किए दूसरे फ़ोन से अपनी-अपनी भाषा में बात करें
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
              WhatsApp Call
            </span>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">
                आपकी भाषा / You
              </label>
              <select
                aria-label="Your language"
                value={myLang}
                onChange={(e) => setMyLang(e.target.value as LanguageCode)}
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm font-bold text-white focus:border-orange-500 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.countryCode} • {l.nativeName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-300">
                सामने वाले की भाषा / Peer
              </label>
              <select
                aria-label="Peer language"
                value={calleeLang}
                onChange={(e) => setCalleeLang(e.target.value as LanguageCode)}
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.countryCode} • {l.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <input
              type="text"
              aria-label="Room ID"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
              placeholder="Room ID (e.g. BS-4829)"
              className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-slate-900 px-3 py-2 font-mono text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setRoomInput(generateRoomId())}
              className="min-h-[44px] rounded-xl border border-white/10 bg-white/5 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-white/10"
            >
              New ID
            </button>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/5 py-2 text-xs font-bold text-white hover:bg-white/10"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'लिंक कॉपी हुआ' : 'लिंक कॉपी करें'}
            </button>

            <button
              type="button"
              onClick={() => void handleStartWebRtcCall()}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600/25 border border-emerald-500/40 py-2 text-xs font-extrabold text-emerald-200 hover:bg-emerald-600/35"
            >
              <PhoneCall className="h-4 w-4" />
              कॉल रूम खोलें / Join Room
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
