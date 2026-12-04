'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Mic,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  detectSpokenLanguageBetweenPair,
  getLanguageConfig,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
} from '@/config/languages';
import {
  getSpeechRecognitionConstructor,
  requestTranslate,
  speakTranslatedAudio,
  unlockSpeechAudio,
  type BrowserSpeechRecognition,
} from '@/lib/speech';
import { startVadRecorder, type VadController } from '@/lib/vadRecorder';
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

interface FaceToFaceModeProps {
  prefs: UserPreferences;
}

export function FaceToFaceMode({ prefs }: FaceToFaceModeProps) {
  const [langA, setLangA] = useState<LanguageCode>('hi-IN');
  const [langB, setLangB] = useState<LanguageCode>('tr-TR');
  const [isConversationActive, setIsConversationActive] = useState<boolean>(false);
  const [isVoiceActive, setIsVoiceActive] = useState<boolean>(false);
  const [isSpeakingTts, setIsSpeakingTts] = useState<boolean>(false);
  const [singleTurnMicLang, setSingleTurnMicLang] = useState<LanguageCode | null>(null);
  const [interimText, setInterimText] = useState<string>('');
  const [manualInput, setManualInput] = useState<string>('');
  const [manualLang, setManualLang] = useState<LanguageCode>('hi-IN');
  const [isTranslating, setIsTranslating] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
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

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const vadControllerRef = useRef<VadController | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const serverSttUnavailableRef = useRef<boolean>(false);
  const fallbackRecCooldownUntilRef = useRef<number>(0);
  const isSpeakingTtsRef = useRef<boolean>(false);
  const isConversationActiveRef = useRef<boolean>(false);
  const autoTurnLangRef = useRef<LanguageCode>('hi-IN');
  const listBottomRef = useRef<HTMLDivElement | null>(null);
  const prefsRef = useRef(prefs);
  const langARef = useRef(langA);
  const langBRef = useRef(langB);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    langARef.current = langA;
    langBRef.current = langB;
    autoTurnLangRef.current = langA;
  }, [langA, langB]);

  useEffect(() => {
    listBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimText]);

  const stopBrowserRecognition = useCallback((abortImmediately = true) => {
    setSingleTurnMicLang(null);
    setInterimText('');
    if (recognitionRef.current) {
      try {
        if (abortImmediately) {
          recognitionRef.current.onresult = null;
          recognitionRef.current.onend = null;
          recognitionRef.current.abort();
        } else {
          recognitionRef.current.stop();
        }
      } catch {
        // Ignore stop errors
      }
      if (abortImmediately) {
        recognitionRef.current = null;
      }
    }
  }, []);

  const stopConversation = useCallback(() => {
    isConversationActiveRef.current = false;
    setIsConversationActive(false);
    setIsVoiceActive(false);
    stopBrowserRecognition(true);

    if (vadControllerRef.current) {
      vadControllerRef.current.stop();
      vadControllerRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
  }, [stopBrowserRecognition]);

  useEffect(() => {
    return () => {
      stopConversation();
    };
  }, [stopConversation]);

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
      autoTurnLangRef.current = targetLang;

      if (prefsRef.current.autoSpeak) {
        isSpeakingTtsRef.current = true;
        setIsSpeakingTts(true);
        stopBrowserRecognition(true);
        try {
          await speakTranslatedAudio(translatedText, targetLang, prefsRef.current);
        } finally {
          isSpeakingTtsRef.current = false;
          setIsSpeakingTts(false);
        }
      }
    },
    [stopBrowserRecognition]
  );

  const handleTranslateAndSpeak = useCallback(
    async (rawText: string, detectedOrChosenSource: LanguageCode) => {
      const clean = rawText.trim();
      if (!clean) return;

      const src = detectedOrChosenSource;
      const tgt = src === langARef.current ? langBRef.current : langARef.current;

      setIsTranslating(true);
      const { translatedText, engine } = await requestTranslate(
        clean,
        src,
        tgt,
        prefsRef.current
      );
      setIsTranslating(false);

      await appendAndSpeakTranslation(clean, translatedText, src, tgt, engine);
    },
    [appendAndSpeakTranslation]
  );

  const startSingleBrowserSpeechTurn = useCallback(
    (listenLang: LanguageCode, autoDetectPair: boolean) => {
      if (recognitionRef.current) return;
      if (autoDetectPair && Date.now() < fallbackRecCooldownUntilRef.current) return;

      const SR = getSpeechRecognitionConstructor();
      if (!SR) {
        setStatusMessage('इस ब्राउज़र में माइक उपलब्ध नहीं है — नीचे टाइप करके अनुवाद करें।');
        return;
      }

      setStatusMessage('');
      if (!autoDetectPair) {
        setSingleTurnMicLang(listenLang);
      }

      const rec = new SR();
      rec.lang = getLanguageConfig(listenLang).speechRecognitionLang;
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      let finalBuffer = '';
      let interimBuffer = '';
      let sentThisTurn = false;

      const flush = () => {
        if (sentThisTurn) return;
        const combined = (finalBuffer || interimBuffer).trim();
        if (!combined) return;
        sentThisTurn = true;
        const resolvedLang = autoDetectPair
          ? detectSpokenLanguageBetweenPair(
              combined,
              langARef.current,
              langBRef.current,
              listenLang
            )
          : listenLang;
        void handleTranslateAndSpeak(combined, resolvedLang);
      };

      rec.onresult = (event) => {
        if (
          isSpeakingTtsRef.current ||
          (typeof window !== 'undefined' && window.speechSynthesis?.speaking)
        ) {
          return;
        }

        let latestInterim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          const transcript = item[0]?.transcript ?? '';
          if (item.isFinal) {
            finalBuffer += `${transcript} `;
          } else {
            latestInterim += transcript;
          }
        }
        interimBuffer = latestInterim.trim();
        setInterimText((finalBuffer + interimBuffer).trim());

        if (finalBuffer.trim() && !sentThisTurn) {
          flush();
        }
      };

      rec.onerror = (ev) => {
        if (ev.error === 'not-allowed') {
          setStatusMessage('माइक की अनुमति दें (Allow microphone permission in browser).');
          stopConversation();
        }
        setSingleTurnMicLang(null);
        setInterimText('');
        recognitionRef.current = null;
        fallbackRecCooldownUntilRef.current = Date.now() + 1400;
      };

      rec.onend = () => {
        setSingleTurnMicLang(null);
        setInterimText('');
        recognitionRef.current = null;
        fallbackRecCooldownUntilRef.current = Date.now() + 900;
        flush();
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        setSingleTurnMicLang(null);
        recognitionRef.current = null;
      }
    },
    [handleTranslateAndSpeak, stopConversation]
  );

  const processVadBlob = useCallback(
    async (blob: Blob) => {
      if (
        !isConversationActiveRef.current ||
        blob.size < 600 ||
        isSpeakingTtsRef.current
      ) {
        return;
      }

      const a = langARef.current;
      const b = langBRef.current;

      const formData = new FormData();
      formData.append('audio', blob, 'turn.webm');
      formData.append('sourceLang', a);
      formData.append('targetLang', b);
      formData.append('autoDetectPair', 'true');
      if (prefsRef.current.apiKeys.geminiApiKey.trim()) {
        formData.append('geminiApiKey', prefsRef.current.apiKeys.geminiApiKey.trim());
      }

      try {
        setIsTranslating(true);
        const res = await fetch('/api/voice-turn', {
          method: 'POST',
          body: formData,
        });
        const data = (await res.json()) as {
          ok?: boolean;
          fallback?: string;
          detectedLang?: LanguageCode;
          targetLang?: LanguageCode;
          transcript?: string;
          translatedText?: string;
          engine?: ConversationEntry['engine'];
        };
        setIsTranslating(false);

        if (data.ok && data.transcript?.trim()) {
          const cleanTranscript = data.transcript.trim();
          const detected =
            data.detectedLang === a || data.detectedLang === b
              ? data.detectedLang
              : detectSpokenLanguageBetweenPair(
                  cleanTranscript,
                  a,
                  b,
                  autoTurnLangRef.current
                );
          const target = detected === a ? b : a;

          if (data.translatedText?.trim()) {
            await appendAndSpeakTranslation(
              cleanTranscript,
              data.translatedText.trim(),
              detected,
              target,
              data.engine ?? 'gemini'
            );
          } else {
            await handleTranslateAndSpeak(cleanTranscript, detected);
          }
          return;
        }

        if (data.fallback === 'browser_speech') {
          serverSttUnavailableRef.current = true;
          startSingleBrowserSpeechTurn(autoTurnLangRef.current, true);
        }
      } catch {
        setIsTranslating(false);
        serverSttUnavailableRef.current = true;
        startSingleBrowserSpeechTurn(autoTurnLangRef.current, true);
      }
    },
    [appendAndSpeakTranslation, handleTranslateAndSpeak, startSingleBrowserSpeechTurn]
  );

  const toggleAutoConversation = async () => {
    unlockSpeechAudio();

    if (isConversationActive) {
      stopConversation();
      return;
    }

    stopBrowserRecognition(true);
    setStatusMessage('');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setStatusMessage('इस ब्राउज़र में लगातार माइक उपलब्ध नहीं है — नीचे लिखकर अनुवाद करें।');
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

      micStreamRef.current = stream;
      isConversationActiveRef.current = true;
      autoTurnLangRef.current = langARef.current;
      setIsConversationActive(true);

      vadControllerRef.current = startVadRecorder({
        stream,
        shouldPause: () =>
          !isConversationActiveRef.current ||
          isSpeakingTtsRef.current ||
          (typeof window !== 'undefined' && Boolean(window.speechSynthesis?.speaking)),
        isServerSttUnavailable: () => serverSttUnavailableRef.current,
        onVoiceActivity: (active) => setIsVoiceActive(active),
        onUtteranceRecorded: (blob) => {
          void processVadBlob(blob);
        },
        onFallbackSpeechStart: () => {
          startSingleBrowserSpeechTurn(autoTurnLangRef.current, true);
        },
        onFallbackSpeechPause: () => {
          stopBrowserRecognition(true);
        },
      });
    } catch {
      setStatusMessage('माइक की अनुमति दें (Please allow microphone access).');
      stopConversation();
    }
  };

  const handleManualSingleTurn = (lang: LanguageCode) => {
    unlockSpeechAudio();
    if (isConversationActive) {
      stopConversation();
    }
    if (singleTurnMicLang === lang) {
      stopBrowserRecognition(false);
    } else {
      startSingleBrowserSpeechTurn(lang, false);
    }
  };

  const swapLanguages = () => {
    stopConversation();
    setLangA(langB);
    setLangB(langA);
    setManualLang(langB);
  };

  const applyPreset = (a: LanguageCode, b: LanguageCode) => {
    stopConversation();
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
              stopConversation();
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
              stopConversation();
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

      {/* Live Conversation Status Banner */}
      {(isConversationActive || singleTurnMicLang || isTranslating || statusMessage) && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-amber-950/45 px-3.5 py-2.5 text-sm text-amber-200 backdrop-blur">
          <div className="flex items-center gap-2 font-semibold">
            {(isConversationActive || singleTurnMicLang) && (
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  isSpeakingTts
                    ? 'bg-emerald-400 animate-pulse'
                    : isVoiceActive || singleTurnMicLang
                      ? 'bg-amber-400 animate-ping'
                      : 'bg-emerald-400'
                }`}
              />
            )}
            <span>
              {isSpeakingTts
                ? 'बोल रहा हूँ... (माइक रुका है) / Speaking reply...'
                : isTranslating
                  ? 'अनुवाद हो रहा है... / Translating...'
                  : singleTurnMicLang
                    ? `${getLanguageConfig(singleTurnMicLang).countryCode} • ${getLanguageConfig(singleTurnMicLang).listeningText}`
                    : isConversationActive
                      ? isVoiceActive
                        ? 'सुन रहा हूँ... / Listening to speech...'
                        : `चालू है: ${cfgA.nativeName} ↔ ${cfgB.nativeName} • बोलिए`
                      : statusMessage}
            </span>
          </div>
        </div>
      )}

      {/* Large Dual-Language Subtitle Bubbles */}
      <section className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/55 p-3.5 backdrop-blur-md min-h-[240px]">
        <div className="flex items-center justify-between border-b border-white/10 pb-2 text-xs text-slate-400">
          <span>बड़े अक्षरों में अनुवाद / Conversation Subtitles</span>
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

        {messages.length === 0 && !interimText && (
          <div className="flex h-40 flex-col items-center justify-center text-center text-slate-400">
            <Sparkles className="mb-2 h-8 w-8 text-orange-400" />
            <p className="text-base font-bold text-slate-200">
              नीचे &quot;बातचीत शुरू करें&quot; दबाकर बोलें
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Auto-detects {cfgA.nativeName} &amp; {cfgB.nativeName} continuously
            </p>
          </div>
        )}

        {messages.map((msg) => {
          const srcCfg = getLanguageConfig(msg.sourceLang);
          const tgtCfg = getLanguageConfig(msg.targetLang);
          const isLeft = msg.speakerSide === 'left';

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
                <button
                  type="button"
                  onClick={() => {
                    unlockSpeechAudio();
                    void speakTranslatedAudio(msg.translatedText, msg.targetLang, prefs);
                  }}
                  className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl border border-amber-400/30 bg-slate-900/95 px-2.5 py-1.5 text-amber-300 shadow-sm transition hover:bg-slate-800 active:scale-95"
                  aria-label="Replay audio"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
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

        {interimText && (
          <div className="rounded-2xl border border-dashed border-amber-400/60 bg-amber-950/25 p-3.5 text-lg font-semibold text-amber-200">
            {interimText}...
          </div>
        )}

        <div ref={listBottomRef} />
      </section>

      {/* Quick Text Fallback Bar */}
      <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
        <select
          aria-label="Text input language"
          value={manualLang}
          onChange={(e) => setManualLang(e.target.value as LanguageCode)}
          className="min-h-[44px] rounded-xl border border-white/10 bg-slate-950/80 px-2.5 py-2 text-xs font-black text-white focus:border-orange-500 focus:outline-none"
        >
          <option value={langA}>{cfgA.countryCode}</option>
          <option value={langB}>{cfgB.countryCode}</option>
        </select>
        <input
          type="text"
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          placeholder="या यहाँ लिखें / Type to translate..."
          className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-slate-950/80 px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!manualInput.trim() || isTranslating}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md transition hover:from-orange-400 hover:to-amber-500 disabled:opacity-40"
          aria-label="Send and translate text"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>

      {/* Compact Single-Turn Manual Option */}
      <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-400">
        <span>एक बार बोलें (Single turn):</span>
        <div className="flex gap-1.5">
          {[cfgA, cfgB].map((cfg) => (
            <button
              key={cfg.id}
              type="button"
              onClick={() => handleManualSingleTurn(cfg.id)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                singleTurnMicLang === cfg.id
                  ? 'border-amber-400 bg-amber-500/25 text-amber-200'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Mic className="h-3 w-3" />
              {cfg.countryCode} {cfg.nativeName}
            </button>
          ))}
        </div>
      </div>

      {/* Single Prominent Google-Translate-Style Auto Conversation Toggle Button */}
      <button
        type="button"
        onClick={() => void toggleAutoConversation()}
        className={`flex min-h-[68px] w-full items-center justify-center gap-3 rounded-[24px] px-5 py-4 text-center text-white shadow-xl transition-all active:scale-[0.98] ${
          isConversationActive
            ? 'border border-red-300/40 bg-gradient-to-r from-red-600 via-rose-600 to-orange-600 ring-4 ring-red-500/35 animate-pulse'
            : 'border border-white/20 bg-gradient-to-r from-orange-500 via-amber-500 to-emerald-500 hover:brightness-110'
        }`}
      >
        {isConversationActive ? (
          <>
            <Square className="h-6 w-6 fill-white shrink-0" />
            <div className="text-left">
              <div className="text-lg font-black leading-tight">⏹️ रोकें / Stop</div>
              <div className="text-xs font-semibold text-white/90">
                ऑटो अनुवाद चालू है • Auto Conversation Active
              </div>
            </div>
          </>
        ) : (
          <>
            <Mic className="h-7 w-7 shrink-0" />
            <div className="text-left">
              <div className="text-lg font-black leading-tight">
                🎙️ बातचीत शुरू करें / Start Conversation
              </div>
              <div className="text-xs font-semibold text-white/90">
                {cfgA.nativeName} ↔ {cfgB.nativeName} • Auto-detect &amp; speak
              </div>
            </div>
          </>
        )}
      </button>
    </div>
  );
}
