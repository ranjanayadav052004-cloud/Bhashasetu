'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowLeftRight,
  Mic,
  Send,
  Sparkles,
  Square,
  Star,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  getLanguageConfig,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
} from '@/config/languages';
import { captureSingleSpeechFallback } from '@/lib/browserSpeechFallback';
import {
  resolveGeminiApiKey,
  transcribeAndTranslateAudioInBrowser,
} from '@/lib/geminiClient';
import {
  isPhraseSaved,
  saveTrilingualPhrase,
  shouldAutoSavePhrase,
} from '@/lib/savedHistory';
import {
  requestTranslate,
  speakTranslatedAudio,
  unlockSpeechAudio,
  warmBrowserVoices,
} from '@/lib/speech';
import {
  getServerSavedPhrasesSnapshot,
  loadSavedPhrases,
  subscribeSavedPhrases,
} from '@/lib/storage';
import {
  startManualFilteredCapture,
  type ManualCaptureController,
} from '@/lib/vadRecorder';
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

interface FaceToFaceModeProps {
  prefs: UserPreferences;
}

export function FaceToFaceMode({ prefs }: FaceToFaceModeProps) {
  const [langA, setLangA] = useState<LanguageCode>('hi-IN');
  const [langB, setLangB] = useState<LanguageCode>('tr-TR');
  const [recordingSide, setRecordingSide] = useState<'A' | 'B' | null>(null);
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [manualLang, setManualLang] = useState<LanguageCode>('hi-IN');
  const [savingId, setSavingId] = useState<string>('');
  const [messages, setMessages] = useState<ConversationEntry[]>([
    {
      id: 'welcome-sample',
      timestamp: 0,
      sourceLang: 'hi-IN',
      targetLang: 'tr-TR',
      originalText: 'नमस्ते भाई, काम कैसा चल रहा है?',
      translatedText: 'Merhaba arkadaşım, işler nasıl gidiyor?',
      engine: 'phrasebook',
      speakerSide: 'left',
    },
  ]);

  const savedPhrases = useSyncExternalStore(
    subscribeSavedPhrases,
    loadSavedPhrases,
    getServerSavedPhrasesSnapshot
  );

  const captureCtrlRef = useRef<ManualCaptureController | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const listBottomRef = useRef<HTMLDivElement | null>(null);
  const prefsRef = useRef(prefs);
  const langARef = useRef(langA);
  const langBRef = useRef(langB);

  useEffect(() => {
    warmBrowserVoices();
    void resolveGeminiApiKey(prefs);
  }, [prefs]);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    langARef.current = langA;
    langBRef.current = langB;
  }, [langA, langB]);

  useEffect(() => {
    listBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isTranslating]);

  const releaseCaptureResources = useCallback(() => {
    if (captureCtrlRef.current) {
      captureCtrlRef.current.cancel();
      captureCtrlRef.current = null;
    }
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => t.stop());
      activeStreamRef.current = null;
    }
    setRecordingSide(null);
    setAudioLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      releaseCaptureResources();
    };
  }, [releaseCaptureResources]);

  const appendAndSpeakTranslation = useCallback(
    async (
      originalText: string,
      translatedText: string,
      sourceLang: LanguageCode,
      targetLang: LanguageCode,
      engine: ConversationEntry['engine']
    ) => {
      const entry: ConversationEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        sourceLang,
        targetLang,
        originalText,
        translatedText,
        engine,
        speakerSide: sourceLang === langARef.current ? 'left' : 'right',
      };

      setMessages((prev) => [...prev, entry]);

      if (
        prefsRef.current.autoSaveDailyPhrases &&
        shouldAutoSavePhrase(originalText, translatedText)
      ) {
        void saveTrilingualPhrase({
          originalText,
          translatedText,
          sourceLang,
          targetLang,
          prefs: prefsRef.current,
          source: 'auto',
        });
      }

      if (prefsRef.current.autoSpeak) {
        void speakTranslatedAudio(translatedText, targetLang, prefsRef.current, {
          interrupt: true,
          rateOverride: Math.max(1.02, prefsRef.current.speechRate),
        });
      }
    },
    []
  );

  const handleTranslateAndSpeak = useCallback(
    async (rawText: string, sourceLang: LanguageCode, explicitTarget?: LanguageCode) => {
      const clean = rawText.trim();
      if (!clean) return;

      const tgt =
        explicitTarget ?? (sourceLang === langARef.current ? langBRef.current : langARef.current);

      setStatusMessage('');
      setIsTranslating(true);
      try {
        const { translatedText, engine } = await requestTranslate(
          clean,
          sourceLang,
          tgt,
          prefsRef.current
        );
        await appendAndSpeakTranslation(clean, translatedText, sourceLang, tgt, engine);
      } finally {
        setIsTranslating(false);
      }
    },
    [appendAndSpeakTranslation]
  );

  const processCapturedAudio = useCallback(
    async (blob: Blob, src: LanguageCode, tgt: LanguageCode) => {
      setIsTranslating(true);
      setStatusMessage('');

      // Strict 3-second anti-hang failsafe + automatic client fallback
      const failsafeTimer = setTimeout(() => {
        setIsTranslating(false);
      }, 6500);

      try {
        const directRes = await transcribeAndTranslateAudioInBrowser({
          blob,
          sourceLang: src,
          targetLang: tgt,
          autoDetectPair: false,
          prefs: prefsRef.current,
          timeoutMs: 3000,
        });

        if (directRes.ok) {
          if (!directRes.originalText) {
            setStatusMessage('आवाज़ साफ़ नहीं सुनाई दी — दोबारा बोलें या नीचे लिखें।');
            return;
          }
          if (directRes.translatedText) {
            await appendAndSpeakTranslation(
              directRes.originalText,
              directRes.translatedText,
              src,
              tgt,
              'gemini'
            );
          } else {
            await handleTranslateAndSpeak(directRes.originalText, src, tgt);
          }
          return;
        }

        // Automatic fallback: single-turn SpeechRecognition + client Google Translate
        const fallbackTurn = await captureSingleSpeechFallback(src, tgt, src);
        if (fallbackTurn?.transcript) {
          await handleTranslateAndSpeak(fallbackTurn.transcript, src, tgt);
        } else {
          setStatusMessage('आवाज़ समझ नहीं आई — दोबारा बोलें या Quick Text में लिखें।');
        }
      } catch {
        setStatusMessage('दोबारा बोलें या Quick Text का उपयोग करें।');
      } finally {
        clearTimeout(failsafeTimer);
        setIsTranslating(false);
      }
    },
    [appendAndSpeakTranslation, handleTranslateAndSpeak]
  );

  const handleDedicatedMicPress = async (side: 'A' | 'B') => {
    unlockSpeechAudio();

    // If user taps the active button again, immediately stop & translate
    if (recordingSide === side && captureCtrlRef.current) {
      captureCtrlRef.current.stopAndFlush();
      return;
    }

    // Cancel any other active recording cleanly
    releaseCaptureResources();
    setStatusMessage('');

    const src = side === 'A' ? langARef.current : langBRef.current;
    const tgt = side === 'A' ? langBRef.current : langARef.current;

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      // Fallback directly to single-turn browser SpeechRecognition if MediaStream isn't supported
      setRecordingSide(side);
      const speechTurn = await captureSingleSpeechFallback(src, tgt, src);
      setRecordingSide(null);
      if (speechTurn?.transcript) {
        await handleTranslateAndSpeak(speechTurn.transcript, src, tgt);
      } else {
        setStatusMessage('माइक उपलब्ध नहीं — नीचे Quick Text से तुरंत अनुवाद करें।');
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      activeStreamRef.current = stream;
      setRecordingSide(side);

      captureCtrlRef.current = startManualFilteredCapture({
        stream,
        silenceStopMs: 750,
        maxDurationMs: 6000,
        onAudioLevel: (lvl) => setAudioLevel(lvl),
        onRecorded: (blob) => {
          captureCtrlRef.current = null;
          if (activeStreamRef.current) {
            activeStreamRef.current.getTracks().forEach((t) => t.stop());
            activeStreamRef.current = null;
          }
          setRecordingSide(null);
          setAudioLevel(0);
          void processCapturedAudio(blob, src, tgt);
        },
      });
    } catch {
      releaseCaptureResources();
      setStatusMessage('माइक की अनुमति दें (Allow microphone permission in browser).');
    }
  };

  const swapLanguages = () => {
    releaseCaptureResources();
    setLangA(langB);
    setLangB(langA);
    setManualLang(langB);
  };

  const applyPreset = (a: LanguageCode, b: LanguageCode) => {
    releaseCaptureResources();
    setLangA(a);
    setLangB(b);
    setManualLang(a);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    unlockSpeechAudio();
    const text = manualInput;
    setManualInput('');
    await handleTranslateAndSpeak(text, manualLang);
  };

  const handleManualSave = async (msg: ConversationEntry) => {
    setSavingId(msg.id);
    try {
      await saveTrilingualPhrase({
        originalText: msg.originalText,
        translatedText: msg.translatedText,
        sourceLang: msg.sourceLang,
        targetLang: msg.targetLang,
        prefs,
        source: 'manual',
      });
    } finally {
      setSavingId('');
    }
  };

  const cfgA = getLanguageConfig(langA);
  const cfgB = getLanguageConfig(langB);

  return (
    <div className="flex flex-1 flex-col gap-3">
      {/* Clean Top Language Pair Selectors */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/60 p-3 shadow-lg backdrop-blur-md">
        <div className="flex flex-wrap gap-1.5 pb-2.5">
          <button
            type="button"
            onClick={() => applyPreset('hi-IN', 'tr-TR')}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
              langA === 'hi-IN' && langB === 'tr-TR'
                ? 'bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-sm'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            🇮🇳 हिंदी ↔ 🇹🇷 Türkçe
          </button>
          <button
            type="button"
            onClick={() => applyPreset('hi-IN', 'en-US')}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
              langA === 'hi-IN' && langB === 'en-US'
                ? 'bg-gradient-to-r from-orange-500 to-amber-600 text-white shadow-sm'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            🇮🇳 हिंदी ↔ 🇬🇧 English
          </button>
          <button
            type="button"
            onClick={() => applyPreset('tr-TR', 'en-US')}
            className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
              langA === 'tr-TR' && langB === 'en-US'
                ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-sm'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            🇹🇷 Türkçe ↔ 🇬🇧 English
          </button>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <select
            aria-label="Language A"
            value={langA}
            onChange={(e) => {
              const next = e.target.value as LanguageCode;
              releaseCaptureResources();
              if (next === langB) setLangB(langA);
              setLangA(next);
              setManualLang(next);
            }}
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-slate-900/90 px-3 py-2 text-sm font-bold text-white focus:border-orange-500 focus:outline-none"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.countryCode} • {l.dualLabel}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={swapLanguages}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-slate-200 transition hover:bg-white/10 active:scale-95"
            aria-label="Swap languages"
          >
            <ArrowLeftRight className="h-4 w-4" />
          </button>

          <select
            aria-label="Language B"
            value={langB}
            onChange={(e) => {
              const next = e.target.value as LanguageCode;
              releaseCaptureResources();
              if (next === langA) setLangA(langB);
              setLangB(next);
            }}
            className="min-h-[44px] w-full rounded-xl border border-white/10 bg-slate-900/90 px-3 py-2 text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
          >
            {SUPPORTED_LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>
                {l.countryCode} • {l.dualLabel}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Live Status + Noise-Filtered Audio Level Meter */}
      {(recordingSide || isTranslating || statusMessage) && (
        <div
          className={`rounded-2xl border px-3.5 py-2.5 text-sm backdrop-blur ${
            isTranslating
              ? 'border-sky-400/50 bg-sky-950/45 text-sky-200'
              : recordingSide
                ? 'border-emerald-400/50 bg-emerald-950/40 text-emerald-200'
                : 'border-amber-400/40 bg-amber-950/45 text-amber-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2 font-semibold">
            <div className="flex items-center gap-2">
              {(recordingSide || isTranslating) && (
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                    isTranslating ? 'bg-sky-400 animate-ping' : 'bg-emerald-400 animate-ping'
                  }`}
                />
              )}
              <span className="text-xs sm:text-sm">
                {isTranslating
                  ? 'अनुवाद हो रहा है... / Translating...'
                  : recordingSide
                    ? `सुन रहा हूँ (${recordingSide === 'A' ? cfgA.nativeName : cfgB.nativeName})... बोलें या रोकें`
                    : statusMessage}
              </span>
            </div>
            {recordingSide && (
              <button
                type="button"
                onClick={() => captureCtrlRef.current?.stopAndFlush()}
                className="rounded-xl bg-slate-950/90 px-3 py-1 text-xs font-bold text-white"
              >
                Done
              </button>
            )}
          </div>
          {recordingSide && (
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-900/90">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-orange-500 transition-all duration-75"
                style={{ width: `${Math.max(8, Math.round(audioLevel * 100))}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Large Dual-Language Subtitle Bubbles */}
      <section className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/55 p-3.5 backdrop-blur-md min-h-[220px]">
        <div className="flex items-center justify-between border-b border-white/10 pb-2 text-xs text-slate-400">
          <span>बड़े अक्षरों में अनुवाद / Live Subtitles</span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Clear
            </button>
          )}
        </div>

        {messages.length === 0 && (
          <div className="flex h-36 flex-col items-center justify-center text-center text-slate-400">
            <Sparkles className="mb-2 h-8 w-8 text-orange-400" />
            <p className="text-base font-bold text-slate-200">
              नीचे किसी भी माइक बटन को दबाकर बोलें
            </p>
            <p className="mt-1 text-xs text-slate-400">
              300Hz–3400Hz noise filter enabled for loud workplaces
            </p>
          </div>
        )}

        {messages.map((msg) => {
          const srcCfg = getLanguageConfig(msg.sourceLang);
          const tgtCfg = getLanguageConfig(msg.targetLang);
          const isLeft = msg.speakerSide === 'left';
          const savedAlready = isPhraseSaved(msg.originalText, savedPhrases);

          return (
            <article
              key={msg.id}
              className={`rounded-2xl border p-4 shadow-md backdrop-blur transition ${
                isLeft
                  ? 'border-orange-500/35 bg-gradient-to-br from-orange-950/50 to-slate-900/70'
                  : 'border-emerald-500/35 bg-gradient-to-br from-emerald-950/50 to-slate-900/70'
              }`}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-slate-950/75 px-2.5 py-1 text-xs font-bold text-slate-200">
                  {srcCfg.countryCode} {srcCfg.nativeName} → {tgtCfg.countryCode} {tgtCfg.nativeName}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleManualSave(msg)}
                    disabled={savingId === msg.id}
                    className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-bold transition ${
                      savedAlready
                        ? 'border-amber-400/40 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-slate-900/95 text-slate-200 hover:bg-slate-800'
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
                      void speakTranslatedAudio(msg.translatedText, msg.targetLang, prefs, {
                        interrupt: true,
                        rateOverride: Math.max(1.02, prefs.speechRate),
                      });
                    }}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-xl border border-amber-400/30 bg-slate-900/95 px-2.5 py-1 text-xs font-extrabold text-amber-200 shadow-sm transition hover:bg-slate-800 active:scale-95"
                    aria-label="Play translated audio"
                  >
                    <Volume2 className="h-4 w-4 text-amber-400" />
                    🔊 Play
                  </button>
                </div>
              </div>

              <p
                className={`font-extrabold leading-snug text-white ${
                  prefs.largeText ? 'text-2xl' : 'text-lg'
                }`}
              >
                {msg.translatedText}
              </p>

              <p className="mt-2 border-t border-white/10 pt-2 text-sm font-medium text-slate-300">
                {msg.originalText}
              </p>
            </article>
          );
        })}

        <div ref={listBottomRef} />
      </section>

      {/* Fast Quick Text Input Bar */}
      <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
        <select
          aria-label="Quick text input language"
          value={manualLang}
          onChange={(e) => setManualLang(e.target.value as LanguageCode)}
          className="min-h-[46px] rounded-xl border border-white/10 bg-slate-950/80 px-2.5 py-2 text-xs font-black text-white focus:border-orange-500 focus:outline-none"
        >
          <option value={langA}>{cfgA.countryCode}</option>
          <option value={langB}>{cfgB.countryCode}</option>
        </select>
        <input
          type="text"
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          placeholder="Quick Text: यहाँ लिखें / Type..."
          className="min-h-[46px] flex-1 rounded-xl border border-white/10 bg-slate-950/80 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!manualInput.trim() || isTranslating}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md transition hover:from-orange-400 hover:to-amber-500 disabled:opacity-40"
          aria-label="Translate quick text"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {/* Two Large Dedicated Mic Buttons */}
      <section className="grid grid-cols-2 gap-3 pt-0.5">
        <button
          type="button"
          onClick={() => void handleDedicatedMicPress('A')}
          disabled={isTranslating && recordingSide !== 'A'}
          className={`flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-[24px] px-3 py-3 text-center text-white transition-all active:scale-[0.97] ${
            recordingSide === 'A'
              ? `ring-4 ${cfgA.theme.ring} ${cfgA.theme.bg} animate-pulse`
              : `${cfgA.theme.bg} ${cfgA.theme.bgHover}`
          }`}
        >
          <div className="flex items-center gap-2">
            {recordingSide === 'A' ? (
              <Square className="h-5 w-5 fill-white" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
            <span className="inline-flex items-center rounded-lg bg-black/25 px-2 py-0.5 text-xs font-black tracking-wider text-white ring-1 ring-white/25">
              {cfgA.countryCode}
            </span>
          </div>
          <span className="text-sm font-black leading-tight sm:text-base">
            {recordingSide === 'A'
              ? 'रोकें / Stop'
              : langA === 'hi-IN'
                ? '🎙️ हिंदी बोलें'
                : cfgA.speakButton.native}
          </span>
          <span className="text-[11px] font-medium text-white/90">
            {langA === 'hi-IN' ? `Speak Hindi → ${cfgB.nativeName}` : `${cfgA.nativeName} → ${cfgB.nativeName}`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void handleDedicatedMicPress('B')}
          disabled={isTranslating && recordingSide !== 'B'}
          className={`flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-[24px] px-3 py-3 text-center text-white transition-all active:scale-[0.97] ${
            recordingSide === 'B'
              ? `ring-4 ${cfgB.theme.ring} ${cfgB.theme.bg} animate-pulse`
              : `${cfgB.theme.bg} ${cfgB.theme.bgHover}`
          }`}
        >
          <div className="flex items-center gap-2">
            {recordingSide === 'B' ? (
              <Square className="h-5 w-5 fill-white" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
            <span className="inline-flex items-center rounded-lg bg-black/25 px-2 py-0.5 text-xs font-black tracking-wider text-white ring-1 ring-white/25">
              {cfgB.countryCode}
            </span>
          </div>
          <span className="text-sm font-black leading-tight sm:text-base">
            {recordingSide === 'B'
              ? 'रोकें / Stop'
              : `सामने वाले की सुनें`}
          </span>
          <span className="text-[11px] font-medium text-white/90">
            Listen ({cfgB.nativeName} → {cfgA.nativeName})
          </span>
        </button>
      </section>
    </div>
  );
}
