'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Check,
  Copy,
  Delete,
  ExternalLink,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneOff,
  Plus,
  Radio,
  Send,
  UserPlus,
  Users,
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
import {
  getServerContactsSnapshot,
  loadContacts,
  saveContacts,
  subscribeContacts,
} from '@/lib/storage';
import { isSpeechAudioUnlocked, speakTranslatedAudio, unlockSpeechAudio } from '@/lib/speech';
import type { SavedContact, UserPreferences } from '@/types/bhashasetu';

interface ContactPickerResult {
  name?: string[];
  tel?: string[];
}

interface NavigatorWithContacts extends Navigator {
  contacts?: {
    select: (
      properties: Array<'name' | 'tel'>,
      options?: { multiple?: boolean }
    ) => Promise<ContactPickerResult[]>;
  };
}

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
  const contacts = useSyncExternalStore(
    subscribeContacts,
    loadContacts,
    getServerContactsSnapshot
  );
  const [dialNumber, setDialNumber] = useState<string>('+90 ');
  const [dialContactName, setDialContactName] = useState<string>('');
  const [myLang, setMyLang] = useState<LanguageCode>(initialMyLang ?? 'hi-IN');
  const [calleeLang, setCalleeLang] = useState<LanguageCode>(
    initialMyLang === 'tr-TR' ? 'hi-IN' : 'tr-TR'
  );
  const [roomInput, setRoomInput] = useState<string>(() => initialRoomId || generateRoomId());
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [contactPickerStatus, setContactPickerStatus] = useState<string>('');
  const [pstnStatus, setPstnStatus] = useState<string>('');
  const [isCallingPstn, setIsCallingPstn] = useState<boolean>(false);
  const [callTextInput, setCallTextInput] = useState<string>('');
  const [showDialpad, setShowDialpad] = useState<boolean>(false);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => isSpeechAudioUnlocked());
  const originUrl = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => 'http://localhost:3000'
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

  const handlePickDeviceContact = async () => {
    setContactPickerStatus('');
    const nav = navigator as NavigatorWithContacts;
    if (!nav.contacts || typeof nav.contacts.select !== 'function') {
      setContactPickerStatus(
        'फ़ोन कॉन्टैक्ट पिकर केवल Android Chrome/मोबाइल में उपलब्ध है — नीचे नंबर डालें या सेव कॉन्टैक्ट चुनें।'
      );
      setShowDialpad(true);
      return;
    }

    try {
      const picked = await nav.contacts.select(['name', 'tel'], { multiple: false });
      if (picked && picked.length > 0) {
        const chosen = picked[0];
        const phone = chosen.tel?.[0]?.trim() ?? '';
        const name = chosen.name?.[0]?.trim() || 'Phone Contact';
        if (phone) {
          setDialNumber(phone);
          setDialContactName(name);
          const nextContact: SavedContact = {
            id: `contact-${Date.now()}`,
            name,
            phone,
            preferredLang: phone.startsWith('+90') ? 'tr-TR' : calleeLang,
          };
          const updated = [
            nextContact,
            ...contacts.filter((c) => c.phone !== phone),
          ].slice(0, 12);
          saveContacts(updated);
          setContactPickerStatus(`Selected: ${name} (${phone})`);
        }
      }
    } catch {
      setContactPickerStatus('Contact selection cancelled.');
    }
  };

  const handleSaveCurrentContact = () => {
    const cleanPhone = dialNumber.trim();
    if (!cleanPhone) return;
    const name = dialContactName.trim() || cleanPhone;
    const newEntry: SavedContact = {
      id: `contact-${Date.now()}`,
      name,
      phone: cleanPhone,
      preferredLang: calleeLang,
    };
    const updated = [newEntry, ...contacts.filter((c) => c.phone !== cleanPhone)].slice(0, 12);
    saveContacts(updated);
    setDialContactName('');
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

  const handleDirectPstnCall = async () => {
    const cleanPhone = dialNumber.replace(/\s+/g, '');
    if (!cleanPhone || cleanPhone.length < 5) {
      setPstnStatus('कृपया सही फ़ोन नंबर डालें (Enter a valid phone number).');
      return;
    }

    setIsCallingPstn(true);
    setPstnStatus('');
    try {
      const res = await fetch('/api/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: cleanPhone,
          callerLang: myLang,
          calleeLang,
          roomId: activeRoomId,
        }),
      });
      const data = (await res.json()) as {
        configured?: boolean;
        status?: string;
        callSid?: string;
        message?: string;
        error?: string;
      };
      if (data.configured && data.callSid) {
        setPstnStatus(`Twilio Call Started (${data.status}) • SID: ${data.callSid}`);
      } else if (data.error) {
        setPstnStatus(data.error);
      } else {
        setPstnStatus(
          data.message ||
            'Twilio not configured yet — use the 1-tap WhatsApp WebRTC room link below!'
        );
      }
    } catch {
      setPstnStatus('Network error while checking call route.');
    } finally {
      setIsCallingPstn(false);
    }
  };

  const handleCallTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!callTextInput.trim()) return;
    unlockSpeechAudio();
    setAudioUnlocked(true);
    const msg = callTextInput;
    setCallTextInput('');
    await call.sendLiveUtterance(msg);
  };

  const isInCall = call.status === 'connecting' || call.status === 'waiting' || call.status === 'connected';

  // Active Call Screen
  if (isInCall) {
    const myCfg = getLanguageConfig(call.myLang);
    const peerCfg = getLanguageConfig(call.peerLang);

    return (
      <div className="flex flex-col gap-3">
        <audio
          ref={remoteAudioRef}
          autoPlay
          playsInline
          muted={call.remoteAudioMuted}
          className="hidden"
        />

        {/* Call Header Card */}
        <section className="rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-slate-900 to-emerald-950/50 p-4 shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span
                  className={`h-3 w-3 rounded-full ${
                    call.peerConnected
                      ? 'bg-emerald-400 animate-pulse'
                      : 'bg-amber-400 animate-ping'
                  }`}
                />
                <span className="text-sm font-extrabold text-white">
                  Room: {call.roomId}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-300">
                {call.peerConnected
                  ? `जुड़ गया / Connected (${myCfg.flag} ↔ ${peerCfg.flag})`
                  : 'दूसरे व्यक्ति के जुड़ने का इंतज़ार... / Waiting for peer to join link...'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/80 px-2.5 py-1 text-[11px] font-bold text-slate-300">
              <Radio className="h-3.5 w-3.5 text-emerald-400" />
              {call.signalingMode === 'supabase' ? 'Supabase' : 'Local Demo'}
            </span>
          </div>

          {/* Language selectors inside active call */}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-slate-950/70 p-2">
              <label className="block text-[10px] font-bold uppercase text-slate-400">
                मेरी भाषा / My Language
              </label>
              <select
                value={call.myLang}
                onChange={(e) => call.setMyLang(e.target.value as LanguageCode)}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-white focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id} className="bg-slate-900">
                    {l.flag} {l.nativeName}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-xl bg-slate-950/70 p-2">
              <label className="block text-[10px] font-bold uppercase text-slate-400">
                सामने वाले की भाषा / Peer
              </label>
              <select
                value={call.peerLang}
                onChange={(e) => call.setPeerLang(e.target.value as LanguageCode)}
                className="mt-0.5 w-full bg-transparent text-sm font-bold text-white focus:outline-none"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
                  <option key={l.id} value={l.id} className="bg-slate-900">
                    {l.flag} {l.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Share Link Bar inside call */}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-white hover:bg-slate-700"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'लिंक कॉपी हुआ / Copied' : 'लिंक कॉपी / Copy Link'}
            </button>
            <a
              href={whatsappShareHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-green-600 px-3 py-2 text-xs font-bold text-white hover:bg-green-500"
            >
              <MessageCircle className="h-4 w-4" />
              WhatsApp Share
            </a>
          </div>
        </section>

        {!audioUnlocked && (
          <button
            type="button"
            onClick={() => {
              unlockSpeechAudio();
              setAudioUnlocked(true);
            }}
            className="flex w-full items-center justify-center gap-2 rounded-2xl border border-amber-400/60 bg-gradient-to-r from-amber-500/25 to-orange-500/25 px-4 py-3 text-sm font-extrabold text-amber-200 shadow-md transition hover:from-amber-500/35 hover:to-orange-500/35"
          >
            <Volume2 className="h-5 w-5 text-amber-300" />
            🔊 Tap to Enable Auto Voice Audio / आवाज़ चालू करें
          </button>
        )}

        {call.isListeningCaptions && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/50 bg-amber-950/45 px-3.5 py-2.5 text-sm text-amber-200">
            <div className="flex items-center gap-2 font-bold">
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-amber-400" />
              <span>
                {call.interimTranscript
                  ? `${call.interimTranscript}...`
                  : `${myCfg.countryCode} Listening... (${myCfg.listeningText})`}
              </span>
            </div>
            <button
              type="button"
              onClick={call.toggleCaptionMic}
              className="rounded-xl bg-slate-950/90 px-3 py-1 text-xs font-bold text-white"
            >
              Send
            </button>
          </div>
        )}

        {call.errorMsg && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-200">
            {call.errorMsg}
          </div>
        )}

        {/* Live Dual-Language Call Captions */}
        <section className="flex-1 space-y-2.5 overflow-y-auto rounded-2xl border border-slate-800 bg-slate-950/80 p-3 min-h-[220px] max-h-[42vh]">
          <div className="text-xs font-bold text-slate-400">
            लाइव कॉल अनुवाद / Live Call Captions
          </div>

          {call.captions.length === 0 && (
            <div className="py-10 text-center text-sm text-slate-400">
              बोलिए या नीचे लिखकर भेजें — सामने वाले को अपनी भाषा में सुनाई देगा।
              <div className="mt-1 text-xs text-slate-500">
                Speak normally or type below. Live translations appear here and play as audio.
              </div>
            </div>
          )}

          {call.captions.map((c) => {
            const isLocal = c.speakerSide === 'local';
            return (
              <div
                key={c.id}
                className={`rounded-2xl border p-3.5 ${
                  isLocal
                    ? 'border-orange-500/40 bg-orange-950/30'
                    : 'border-emerald-500/40 bg-emerald-950/35'
                }`}
              >
                <div className="mb-1 flex items-center justify-between text-xs text-slate-300">
                  <span className="font-bold">
                    {isLocal ? 'आप / You' : 'कॉलर / Remote'} ({getLanguageConfig(c.sourceLang).flag} →{' '}
                    {getLanguageConfig(c.targetLang).flag})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      unlockSpeechAudio();
                      setAudioUnlocked(true);
                      void speakTranslatedAudio(c.translatedText, c.targetLang, prefs);
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-amber-400/30 bg-slate-900 px-3 py-1 text-xs font-extrabold text-amber-200 hover:bg-slate-800"
                  >
                    <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                    🔊 Play Audio
                  </button>
                </div>
                <p className="text-xl font-extrabold text-white">{c.translatedText}</p>
                <p className="mt-1 text-xs text-slate-300">{c.originalText}</p>
              </div>
            );
          })}
        </section>

        {/* Send live translated text in call */}
        <form onSubmit={handleCallTextSubmit} className="flex gap-2">
          <input
            type="text"
            value={callTextInput}
            onChange={(e) => setCallTextInput(e.target.value)}
            placeholder="कॉल में लिखकर बोलें / Type in call..."
            className="flex-1 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-3 text-sm text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!callTextInput.trim()}
            className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            <Send className="h-5 w-5" />
          </button>
        </form>

        {/* Tap-to-Speak Primary Mic Button (Zero Beep Loop) */}
        <button
          type="button"
          onClick={() => {
            setAudioUnlocked(true);
            call.toggleCaptionMic();
          }}
          className={`flex min-h-[72px] w-full items-center justify-center gap-3 rounded-[22px] px-4 py-4 text-center text-white shadow-xl transition-all active:scale-[0.98] ${
            call.isListeningCaptions
              ? 'border border-amber-300/60 bg-gradient-to-r from-amber-500 via-orange-600 to-red-600 ring-4 ring-amber-400/50 animate-pulse'
              : `${myCfg.theme.bg} ${myCfg.theme.bgHover}`
          }`}
        >
          {call.isListeningCaptions ? (
            <MicOff className="h-6 w-6 shrink-0" />
          ) : (
            <Mic className="h-6 w-6 shrink-0" />
          )}
          <div className="text-left">
            <div className="text-base font-black leading-tight">
              {call.isListeningCaptions
                ? 'Listening... Tap to Send / सुन रहा हूँ'
                : `${myCfg.countryCode} • बोलें / Tap to Speak (${myCfg.nativeName})`}
            </div>
            <div className="text-[11px] font-medium text-white/90">
              {call.isListeningCaptions
                ? 'बोलने के बाद रुकें या यहाँ दबाएं'
                : `Translates to ${peerCfg.nativeName} & speaks on peer phone`}
            </div>
          </div>
        </button>

        {/* Call Controls */}
        <div className="grid grid-cols-3 gap-2.5 pt-0.5">
          <button
            type="button"
            onClick={call.toggleRemoteAudio}
            className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-3.5 text-xs font-bold ${
              call.remoteAudioMuted
                ? 'bg-slate-800 text-slate-300'
                : 'bg-sky-600 text-white'
            }`}
          >
            {call.remoteAudioMuted ? (
              <VolumeX className="h-5 w-5 text-slate-400" />
            ) : (
              <Volume2 className="h-5 w-5" />
            )}
            {call.remoteAudioMuted ? 'Original Muted' : 'Original Voice'}
          </button>

          <button
            type="button"
            onClick={call.toggleMute}
            className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-3.5 text-xs font-bold ${
              call.isMuted ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-200'
            }`}
          >
            {call.isMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            {call.isMuted ? 'Unmute Mic' : 'Mute Mic'}
          </button>

          <button
            type="button"
            onClick={call.leaveRoom}
            className="flex flex-col items-center justify-center gap-1 rounded-2xl bg-red-600 py-3.5 text-xs font-bold text-white hover:bg-red-500"
          >
            <PhoneOff className="h-5 w-5" />
            कॉल काटें / End
          </button>
        </div>
      </div>
    );
  }

  // Pre-Call Setup: Contacts, Dialer, and 1-Tap WebRTC / WhatsApp Call Room
  return (
    <div className="flex flex-col gap-4 pb-4">
      {/* Primary High-Contrast Live Translated Call CTA */}
      <button
        type="button"
        onClick={() => void handleStartLiveCallWithWhatsApp()}
        className="flex min-h-[64px] w-full items-center justify-center gap-2.5 rounded-[22px] border border-emerald-300/30 bg-gradient-to-r from-emerald-500 via-emerald-600 to-teal-600 px-4 py-4 text-center text-base font-black text-white shadow-xl shadow-emerald-600/30 transition hover:from-emerald-400 hover:to-teal-500 active:scale-[0.98]"
      >
        <MessageCircle className="h-6 w-6 shrink-0" />
        <span>Start Live Translated Call (WhatsApp Link)</span>
      </button>

      {/* 1-Tap Browser WebRTC Translated Call Card */}
      <section className="rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/40 p-4 shadow-lg">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-white">
              लाइव अनुवाद कॉल रूम / WebRTC Voice Call
            </h2>
            <p className="mt-0.5 text-xs text-slate-300">
              बिना किसी ऐप के WhatsApp लिंक भेजकर तुर्की या अंग्रेज़ी में बात करें
            </p>
          </div>
          <span className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-300">
            Free Browser Call
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-300">
              आपकी भाषा / Your Language
            </label>
            <select
              value={myLang}
              onChange={(e) => setMyLang(e.target.value as LanguageCode)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-bold text-white"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.flag} {l.nativeName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold text-slate-300">
              सामने वाले की भाषा / Peer
            </label>
            <select
              value={calleeLang}
              onChange={(e) => setCalleeLang(e.target.value as LanguageCode)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm font-bold text-white"
            >
              {SUPPORTED_LANGUAGES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.flag} {l.nativeName}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2">
          <input
            type="text"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
            placeholder="Room ID (e.g. BS-4829)"
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 font-mono text-sm font-bold text-white"
          />
          <button
            type="button"
            onClick={() => setRoomInput(generateRoomId())}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            New ID
          </button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleCopyShareLink}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
          >
            {copiedLink ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
            {copiedLink ? 'कॉपी हो गया' : 'लिंक कॉपी करें'}
          </button>

          <a
            href={whatsappShareHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-1.5 rounded-xl bg-green-600 py-2.5 text-xs font-bold text-white hover:bg-green-500"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp पर भेजें
          </a>
        </div>

        <button
          type="button"
          onClick={() => void handleStartWebRtcCall()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 py-4 text-base font-extrabold text-white shadow-lg hover:bg-emerald-500 active:scale-[0.99]"
        >
          <PhoneCall className="h-5 w-5" />
          कॉल रूम शुरू करें / Start Live Call Room
        </button>
      </section>

      {/* Default Phone Contacts & Manual Dialer */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-lg">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-white">
            <Users className="h-5 w-5 text-orange-400" />
            फ़ोन नंबर और कॉन्टैक्ट्स / Contacts &amp; Dialer
          </h3>
          <button
            type="button"
            onClick={() => setShowDialpad((v) => !v)}
            className="rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            {showDialpad ? 'डायलपैड छुपाएँ' : 'डायलपैड खोलें'}
          </button>
        </div>

        {/* Contact Picker API Button */}
        <button
          type="button"
          onClick={() => void handlePickDeviceContact()}
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-orange-500/40 bg-orange-600/20 py-3.5 text-sm font-extrabold text-orange-200 hover:bg-orange-600/30"
        >
          <UserPlus className="h-5 w-5 text-orange-400" />
          फ़ोन की कॉन्टैक्ट लिस्ट से चुनें / Pick from Phone Contacts
        </button>

        {contactPickerStatus && (
          <p className="mt-2 rounded-xl bg-slate-950 px-3 py-2 text-xs text-amber-300">
            {contactPickerStatus}
          </p>
        )}

        {/* Country Quick Prefix Chips */}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => {
              setDialNumber('+90 ');
              setCalleeLang('tr-TR');
            }}
            className="rounded-full bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
          >
            🇹🇷 Turkey (+90)
          </button>
          <button
            type="button"
            onClick={() => {
              setDialNumber('+91 ');
              setCalleeLang('hi-IN');
            }}
            className="rounded-full bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
          >
            🇮🇳 India (+91)
          </button>
          <button
            type="button"
            onClick={() => {
              setDialNumber('+1 ');
              setCalleeLang('en-US');
            }}
            className="rounded-full bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-700"
          >
            🇺🇸 Intl (+1)
          </button>
        </div>

        {/* Manual Number & Name Input */}
        <div className="mt-3 space-y-2">
          <div className="flex gap-2">
            <input
              type="tel"
              value={dialNumber}
              onChange={(e) => setDialNumber(e.target.value)}
              placeholder="+90 532 000 0000"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-3 font-mono text-lg font-bold text-white focus:border-orange-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setDialNumber((prev) => prev.slice(0, -1))}
              className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700"
              aria-label="Backspace"
            >
              <Delete className="h-5 w-5" />
            </button>
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={dialContactName}
              onChange={(e) => setDialContactName(e.target.value)}
              placeholder="नाम सेव करें (वैकल्पिक) / Contact name"
              className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSaveCurrentContact}
              className="flex items-center gap-1 rounded-xl bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-white hover:bg-slate-700"
            >
              <Plus className="h-4 w-4" />
              Save
            </button>
          </div>
        </div>

        {/* Optional Touch Dialpad */}
        {showDialpad && (
          <div className="mt-3 grid grid-cols-3 gap-2">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '+', '0', '#'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => setDialNumber((prev) => `${prev}${digit}`)}
                className="rounded-xl bg-slate-800 py-3 text-xl font-extrabold text-white hover:bg-slate-700 active:bg-slate-600"
              >
                {digit}
              </button>
            ))}
          </div>
        )}

        {/* Call Action Buttons */}
        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={isCallingPstn}
            onClick={() => void handleDirectPstnCall()}
            className="flex items-center justify-center gap-2 rounded-2xl bg-orange-600 py-3.5 text-sm font-extrabold text-white hover:bg-orange-500 disabled:opacity-50"
          >
            <Phone className="h-4 w-4" />
            {isCallingPstn ? 'Calling...' : 'AI फ़ोन कॉल (Twilio)'}
          </button>

          <a
            href={`tel:${dialNumber.replace(/\s+/g, '')}`}
            className="flex items-center justify-center gap-2 rounded-2xl border border-slate-700 bg-slate-800 py-3.5 text-sm font-extrabold text-white hover:bg-slate-700"
          >
            <ExternalLink className="h-4 w-4" />
            सीधा फ़ोन डायल (SIM)
          </a>
        </div>

        {pstnStatus && (
          <div className="mt-3 rounded-xl border border-sky-500/30 bg-sky-950/40 p-3 text-xs leading-relaxed text-sky-200">
            {pstnStatus}
          </div>
        )}

        {/* Saved / Quick Contacts */}
        <div className="mt-4 space-y-2">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
            तुरंत कॉल करें / Quick Contacts
          </div>
          {contacts.map((c) => {
            const langCfg = getLanguageConfig(c.preferredLang);
            return (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">{c.name}</div>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-mono">{c.phone}</span>
                    <span>
                      {langCfg.flag} {langCfg.nativeName}
                    </span>
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setDialNumber(c.phone);
                      setCalleeLang(c.preferredLang);
                    }}
                    className="rounded-xl bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
                  >
                    चुनें
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDialNumber(c.phone);
                      setCalleeLang(c.preferredLang);
                      void handleStartWebRtcCall(generateRoomId());
                    }}
                    className="flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Call
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
