'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Trash2,
  Volume2,
  Waves,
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
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

interface FaceToFaceModeProps {
  prefs: UserPreferences;
}

export function FaceToFaceMode({ prefs }: FaceToFaceModeProps) {
  const [langA, setLangA] = useState<LanguageCode>('hi-IN');
  const [langB, setLangB] = useState<LanguageCode>('tr-TR');
  const [autoMode, setAutoMode] = useState<boolean>(false);
  const [activeMicLang, setActiveMicLang] = useState<LanguageCode | null>(null);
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
  const autoRestartRef = useRef<boolean>(false);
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

  const stopRecognition = useCallback(() => {
    autoRestartRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop errors
      }
      recognitionRef.current = null;
    }
    setActiveMicLang(null);
    setInterimText('');
  }, []);

  useEffect(() => {
    return () => {
      stopRecognition();
    };
  }, [stopRecognition]);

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

      const entry: ConversationEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: Date.now(),
        sourceLang: src,
        targetLang: tgt,
        originalText: clean,
        translatedText,
        engine,
        speakerSide: src === langARef.current ? 'left' : 'right',
      };

      setMessages((prev) => [...prev, entry]);

      if (prefsRef.current.autoSpeak) {
        await speakTranslatedAudio(translatedText, tgt, prefsRef.current);
      }

      // Alternate expected next speaker in auto mode
      autoTurnLangRef.current = tgt;
    },
    []
  );

  const startListening = useCallback(
    (listenLang: LanguageCode, continuousAuto: boolean) => {
      const SR = getSpeechRecognitionConstructor();
      if (!SR) {
        setStatusMessage(
          'इस ब्राउज़र में माइक उपलब्ध नहीं है — नीचे टाइप करके अनुवाद करें। (SpeechRecognition unsupported)'
        );
        return;
      }

      stopRecognition();
      setStatusMessage('');
      autoRestartRef.current = continuousAuto;
      setActiveMicLang(listenLang);

      const launch = (currentLang: LanguageCode) => {
        const rec = new SR();
        rec.lang = getLanguageConfig(currentLang).speechRecognitionLang;
        rec.continuous = continuousAuto;
        rec.interimResults = true;
        rec.maxAlternatives = 1;

        rec.onresult = (event) => {
          let interim = '';
          let finalTranscript = '';

          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            const text = res[0]?.transcript ?? '';
            if (res.isFinal) {
              finalTranscript += `${text} `;
            } else {
              interim += text;
            }
          }

          setInterimText(interim.trim());

          if (finalTranscript.trim()) {
            setInterimText('');
            const clean = finalTranscript.trim();
            const resolvedLang = continuousAuto
              ? detectSpokenLanguageBetweenPair(
                  clean,
                  langARef.current,
                  langBRef.current,
                  currentLang
                )
              : currentLang;

            void handleTranslateAndSpeak(clean, resolvedLang);
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setStatusMessage('माइक की अनुमति दें (Allow microphone permission in browser).');
            autoRestartRef.current = false;
            setActiveMicLang(null);
          } else if (ev.error !== 'no-speech' && ev.error !== 'aborted') {
            setStatusMessage(`Mic notice: ${ev.error}`);
          }
        };

        rec.onend = () => {
          if (autoRestartRef.current) {
            const nextLang = autoTurnLangRef.current;
            setActiveMicLang(nextLang);
            setTimeout(() => {
              if (autoRestartRef.current) launch(nextLang);
            }, 250);
          } else {
            setActiveMicLang(null);
            setInterimText('');
          }
        };

        recognitionRef.current = rec;
        try {
          rec.start();
        } catch {
          setActiveMicLang(null);
        }
      };

      launch(listenLang);
    },
    [handleTranslateAndSpeak, stopRecognition]
  );

  const toggleMicButton = (lang: LanguageCode) => {
    unlockSpeechAudio();
    if (activeMicLang === lang && !autoMode) {
      stopRecognition();
    } else {
      setAutoMode(false);
      startListening(lang, false);
    }
  };

  const toggleAutoMode = () => {
    unlockSpeechAudio();
    if (autoMode) {
      setAutoMode(false);
      stopRecognition();
    } else {
      setAutoMode(true);
      autoTurnLangRef.current = langA;
      startListening(langA, true);
    }
  };

  const swapLanguages = () => {
    stopRecognition();
    setAutoMode(false);
    setLangA(langB);
    setLangB(langA);
    setManualLang(langB);
  };

  const applyPreset = (a: LanguageCode, b: LanguageCode) => {
    stopRecognition();
    setAutoMode(false);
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
      {/* Top Language Pair + Auto-Conversation Switch */}
      <section className="rounded-2xl border border-white/10 bg-slate-950/60 p-3 backdrop-blur-md shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <div className="flex flex-wrap gap-1.5">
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

          {/* Auto-Conversation Toggle */}
          <button
            type="button"
            onClick={toggleAutoMode}
            className={`flex min-h-[36px] items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition ${
              autoMode
                ? 'border-amber-400/70 bg-amber-500/20 text-amber-200 shadow-sm shadow-amber-500/20'
                : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            <Waves className={`h-4 w-4 ${autoMode ? 'animate-pulse text-amber-300' : ''}`} />
            <span>ऑटो बातचीत / Auto: {autoMode ? 'ON' : 'OFF'}</span>
          </button>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <select
            aria-label="Primary language"
            value={langA}
            onChange={(e) => {
              const next = e.target.value as LanguageCode;
              stopRecognition();
              setAutoMode(false);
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
            aria-label="Target language"
            value={langB}
            onChange={(e) => {
              const next = e.target.value as LanguageCode;
              stopRecognition();
              setAutoMode(false);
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

      {/* Live Status Banner */}
      {(activeMicLang || isTranslating || statusMessage) && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-amber-400/40 bg-amber-950/45 px-3.5 py-2.5 text-sm text-amber-200 backdrop-blur">
          <div className="flex items-center gap-2 font-semibold">
            {activeMicLang && (
              <span className="h-2.5 w-2.5 animate-ping rounded-full bg-amber-400" />
            )}
            <span>
              {isTranslating
                ? 'अनुवाद हो रहा है... / Çevriliyor...'
                : activeMicLang
                  ? `${getLanguageConfig(activeMicLang).flag} ${getLanguageConfig(activeMicLang).listeningText}`
                  : statusMessage}
            </span>
          </div>
          {activeMicLang && (
            <button
              type="button"
              onClick={stopRecognition}
              className="rounded-xl bg-slate-950/90 px-3 py-1.5 text-xs font-bold text-white"
            >
              रोकें / Stop
            </button>
          )}
        </div>
      )}

      {/* Large Dual-Language Subtitle Bubbles */}
      <section className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/55 p-3.5 backdrop-blur-md min-h-[240px]">
        <div className="flex items-center justify-between border-b border-white/10 pb-2 text-xs text-slate-400">
          <span>बड़े अक्षरों में अनुवाद / Live Subtitles</span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setMessages([])}
              className="flex items-center gap-1 rounded-lg px-2 py-1 text-slate-400 transition hover:bg-white/10 hover:text-white"
            >
              <Trash2 className="h-3.5 w-3.5" />
              साफ़ करें / Clear
            </button>
          )}
        </div>

        {messages.length === 0 && !interimText && (
          <div className="flex h-40 flex-col items-center justify-center text-center text-slate-400">
            <Sparkles className="mb-2 h-8 w-8 text-orange-400" />
            <p className="text-base font-bold text-slate-200">
              नीचे किसी भी माइक बटन को दबाकर बोलें
            </p>
            <p className="mt-1 text-xs text-slate-400">
              Tap either mic button below to speak in {cfgA.nativeName} or {cfgB.nativeName}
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
                  {srcCfg.flag} {srcCfg.nativeName} → {tgtCfg.flag} {tgtCfg.nativeName}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    unlockSpeechAudio();
                    void speakTranslatedAudio(msg.translatedText, msg.targetLang, prefs);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-amber-400/30 bg-slate-900/95 px-3.5 py-1.5 text-xs font-extrabold text-amber-200 shadow-sm transition hover:bg-slate-800 active:scale-95"
                  aria-label="Play translated audio"
                >
                  <Volume2 className="h-4 w-4 text-amber-400" />
                  🔊 Play Audio
                </button>
              </div>

              {/* Translated Text — extra large for noisy construction/factory sites */}
              <p
                className={`font-extrabold leading-snug text-white ${
                  prefs.largeText ? 'text-2xl' : 'text-lg'
                }`}
              >
                {msg.translatedText}
              </p>

              {/* Original Spoken Text */}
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
          className="min-h-[48px] rounded-xl border border-white/10 bg-slate-950/80 px-3 py-2 text-sm font-black text-white focus:border-orange-500 focus:outline-none"
        >
          <option value={langA}>{cfgA.countryCode}</option>
          <option value={langB}>{cfgB.countryCode}</option>
        </select>
        <input
          type="text"
          value={manualInput}
          onChange={(e) => setManualInput(e.target.value)}
          placeholder="या यहाँ लिखें / Type to translate..."
          className="min-h-[48px] flex-1 rounded-xl border border-white/10 bg-slate-950/80 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
        />
        <button
          type="submit"
          disabled={!manualInput.trim() || isTranslating}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md transition hover:from-orange-400 hover:to-amber-500 disabled:opacity-40"
          aria-label="Send and translate text"
        >
          <Send className="h-5 w-5" />
        </button>
      </form>

      {/* Dual Large Thumb-Friendly Gradient Mic Buttons */}
      <section className="grid grid-cols-2 gap-3 pt-0.5">
        {[
          { side: 'left', cfg: cfgA },
          { side: 'right', cfg: cfgB },
        ].map(({ side, cfg }) => {
          const isListeningThis = activeMicLang === cfg.id;
          return (
            <button
              key={`${side}-${cfg.id}`}
              type="button"
              onClick={() => toggleMicButton(cfg.id)}
              className={`relative flex min-h-[94px] flex-col items-center justify-center gap-1.5 rounded-[24px] px-3 py-3.5 text-center text-white transition-all active:scale-[0.97] ${
                isListeningThis
                  ? `ring-4 ${cfg.theme.ring} ${cfg.theme.bg} animate-pulse`
                  : `${cfg.theme.bg} ${cfg.theme.bgHover}`
              }`}
            >
              <div className="flex items-center gap-2">
                {isListeningThis ? (
                  <MicOff className="h-6 w-6" />
                ) : (
                  <Mic className="h-6 w-6" />
                )}
                <span className="inline-flex items-center rounded-lg bg-black/25 px-2 py-0.5 text-xs font-black tracking-wider text-white ring-1 ring-white/25">
                  {cfg.countryCode}
                </span>
              </div>
              <span className="text-base font-extrabold leading-tight">
                {isListeningThis ? 'रोकें / Dur' : cfg.speakButton.native}
              </span>
              <span className="text-[11px] font-medium text-white/90">
                {cfg.speakButton.hindiHint} • {cfg.speakButton.englishHint}
              </span>
            </button>
          );
        })}
      </section>
    </div>
  );
}
