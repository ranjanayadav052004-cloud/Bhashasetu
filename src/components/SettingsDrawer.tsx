'use client';

import React from 'react';
import { X, Key, Volume2, Sparkles, CheckCircle2, Radio } from 'lucide-react';
import type { UserPreferences } from '@/types/bhashasetu';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  prefs: UserPreferences;
  onChangePrefs: (next: UserPreferences) => void;
  supabaseReady: boolean;
}

export function SettingsDrawer({
  open,
  onClose,
  prefs,
  onChangePrefs,
  supabaseReady,
}: SettingsDrawerProps) {
  if (!open) return null;

  const updateKey = (field: keyof UserPreferences['apiKeys'], value: string) => {
    onChangePrefs({
      ...prefs,
      apiKeys: {
        ...prefs.apiKeys,
        [field]: value,
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
      <div
        className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-slate-800 bg-slate-950 text-slate-100 shadow-2xl"
        role="dialog"
        aria-label="Settings"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-950/95 px-5 py-4 backdrop-blur">
          <div>
            <h2 className="text-xl font-bold text-white">सेटिंग्स / Settings</h2>
            <p className="text-xs text-slate-400">आवाज़, फ़ॉन्ट और AI API कुंजी (Ayarlar)</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-800 text-slate-200 hover:bg-slate-700"
            aria-label="Close settings"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="space-y-6 p-5">
          {/* Status Summary */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-slate-300">
                <Radio className="h-4 w-4 text-emerald-400" />
                WebRTC Signaling
              </span>
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  supabaseReady
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/20 text-amber-300'
                }`}
              >
                {supabaseReady ? 'Supabase Realtime' : 'Local Demo Fallback'}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-slate-300">
                <Sparkles className="h-4 w-4 text-orange-400" />
                Translation Engine
              </span>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                {prefs.apiKeys.geminiApiKey
                  ? 'Gemini 3.5 Flash-Lite'
                  : prefs.apiKeys.openaiApiKey
                    ? 'OpenAI GPT-4o-mini'
                    : 'Gemini AI / Free Fallback'}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2 text-slate-300">
                <Volume2 className="h-4 w-4 text-sky-400" />
                Voice Playback
              </span>
              <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-semibold text-slate-200">
                {prefs.apiKeys.elevenlabsApiKey
                  ? 'ElevenLabs Neural'
                  : prefs.apiKeys.openaiApiKey
                    ? 'OpenAI TTS'
                    : 'Browser Web Speech'}
              </span>
            </div>
          </div>

          {/* Accessibility & Voice Controls */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-400">
              आवाज़ और टेक्स्ट / Voice & Display
            </h3>

            <label className="flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-white">बड़ा टेक्स्ट (Large Subtitles)</div>
                <div className="text-xs text-slate-400">शोर वाली जगहों के लिए साफ़ बड़े अक्षर</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.largeText}
                onChange={(e) => onChangePrefs({ ...prefs, largeText: e.target.checked })}
                className="h-6 w-6 accent-orange-500"
              />
            </label>

            <label className="flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-white">ऑटो स्पीक (Auto-Speak Reply)</div>
                <div className="text-xs text-slate-400">अनुवाद होते ही आवाज़ सुनाएँ</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.autoSpeak}
                onChange={(e) => onChangePrefs({ ...prefs, autoSpeak: e.target.checked })}
                className="h-6 w-6 accent-orange-500"
              />
            </label>

            <label className="flex items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-white">ऑटो-सेव रोज़मर्रा के वाक्य (Auto-Save)</div>
                <div className="text-xs text-slate-400">उपयोगी वाक्य तीनों भाषाओं में सेव करें</div>
              </div>
              <input
                type="checkbox"
                checked={prefs.autoSaveDailyPhrases}
                onChange={(e) =>
                  onChangePrefs({ ...prefs, autoSaveDailyPhrases: e.target.checked })
                }
                className="h-6 w-6 accent-amber-500"
              />
            </label>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="font-semibold text-white">बोलने की गति / Speech Speed</span>
                <span className="font-mono text-orange-400">{prefs.speechRate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.25}
                step={0.05}
                value={prefs.speechRate}
                onChange={(e) =>
                  onChangePrefs({ ...prefs, speechRate: parseFloat(e.target.value) })
                }
                className="w-full accent-orange-500"
              />
            </div>
          </div>

          {/* Optional Neural API Key Upgrades */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center gap-2">
              <Key className="h-4 w-4 text-orange-400" />
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-300">
                Optional AI / Neural Voice Keys
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              App works immediately with free browser speech &amp; built-in fallback. Paste API keys
              below (stored only in your browser) to upgrade to ultra-low-latency neural translation
              and voices.
            </p>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                Gemini API Key (Fastest Hindi ↔ Turkish Translation)
              </label>
              <input
                type="password"
                value={prefs.apiKeys.geminiApiKey}
                onChange={(e) => updateKey('geminiApiKey', e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                ElevenLabs API Key (Natural Multilingual Voice)
              </label>
              <input
                type="password"
                value={prefs.apiKeys.elevenlabsApiKey}
                onChange={(e) => updateKey('elevenlabsApiKey', e.target.value)}
                placeholder="sk_..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-orange-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-300">
                OpenAI API Key (Optional Translation + TTS Fallback)
              </label>
              <input
                type="password"
                value={prefs.apiKeys.openaiApiKey}
                onChange={(e) => updateKey('openaiApiKey', e.target.value)}
                placeholder="sk-..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-600 focus:border-orange-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-orange-600 py-3.5 text-base font-bold text-white hover:bg-orange-500"
          >
            <CheckCircle2 className="h-5 w-5" />
            हो गया / Save &amp; Close
          </button>
        </div>
      </div>
    </div>
  );
}
