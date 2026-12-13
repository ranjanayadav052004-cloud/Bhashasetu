'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { BookOpen, Languages, Mic, PhoneCall, Settings, Star } from 'lucide-react';
import { CallMode } from '@/components/CallMode';
import { FaceToFaceMode } from '@/components/FaceToFaceMode';
import { PhrasebookMode } from '@/components/PhrasebookMode';
import { SavedHistoryMode } from '@/components/SavedHistoryMode';
import { SettingsDrawer } from '@/components/SettingsDrawer';
import type { LanguageCode } from '@/config/languages';
import {
  getServerPreferencesSnapshot,
  getServerSavedPhrasesSnapshot,
  loadPreferences,
  loadSavedPhrases,
  savePreferences,
  subscribePreferences,
  subscribeSavedPhrases,
} from '@/lib/storage';
import { isSupabaseConfigured } from '@/lib/supabase';
import type { AppMode, UserPreferences } from '@/types/bhashasetu';

interface BhashaSetuAppProps {
  initialMode?: AppMode;
  initialRoomId?: string;
  initialMyLang?: LanguageCode;
  autoJoinRoom?: boolean;
}

export function BhashaSetuApp({
  initialMode = 'conversation',
  initialRoomId,
  initialMyLang,
  autoJoinRoom = false,
}: BhashaSetuAppProps) {
  const [mode, setMode] = useState<AppMode>(initialMode);
  const prefs = useSyncExternalStore(
    subscribePreferences,
    loadPreferences,
    getServerPreferencesSnapshot
  );
  const savedPhrases = useSyncExternalStore(
    subscribeSavedPhrases,
    loadSavedPhrases,
    getServerSavedPhrasesSnapshot
  );
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [supabaseReady] = useState<boolean>(() => isSupabaseConfigured());

  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  const handlePrefsChange = (next: UserPreferences) => {
    savePreferences(next);
  };

  return (
    <div className="min-h-dvh w-full bg-slate-950 bg-[radial-gradient(ellipse_at_top_left,_rgba(234,88,12,0.18),_transparent_45%),radial-gradient(ellipse_at_bottom_right,_rgba(16,185,129,0.16),_transparent_45%)] text-slate-100 sm:flex sm:items-center sm:justify-center sm:px-4 sm:py-5">
      {/* Centered Mobile-First Dark Glass Container (max-width 480px on desktop) */}
      <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col overflow-hidden bg-slate-900/75 backdrop-blur-xl sm:min-h-[820px] sm:max-h-[92dvh] sm:rounded-[32px] sm:border sm:border-white/10 sm:shadow-[0_28px_80px_rgba(0,0,0,0.75)]">
        {/* Sticky High-Contrast Glass Header */}
        <header className="sticky top-0 z-30 border-b border-white/10 bg-slate-950/75 px-3.5 pb-3 pt-3.5 backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 via-amber-500 to-emerald-500 text-white shadow-lg shadow-orange-500/20">
                <Languages className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg font-black leading-tight tracking-tight text-white">
                  भाषासेतु <span className="font-bold text-orange-400">BhashaSetu</span>
                </h1>
                <p className="text-[11px] font-semibold text-slate-400">
                  IN हिंदी • TR Türkçe • GB English
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex h-10 min-w-[44px] items-center justify-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-3 text-xs font-bold text-slate-200 transition hover:bg-white/10 active:scale-95"
              aria-label="Open settings"
            >
              <Settings className="h-4 w-4 text-orange-400" />
              <span>सेटिंग्स</span>
            </button>
          </div>

          {/* 4-Tab Mode Switcher Bar */}
          <nav
            className="mt-3 grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-slate-950/70 p-1"
            aria-label="Primary modes"
          >
            <button
              type="button"
              onClick={() => setMode('conversation')}
              className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition ${
                mode === 'conversation'
                  ? 'bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md shadow-orange-600/30'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Mic className="h-4 w-4" />
              <span className="truncate">बोलकर बात</span>
              <span className="text-[9px] font-medium opacity-85">Talk</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('call')}
              className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition ${
                mode === 'call'
                  ? 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-600/30'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <PhoneCall className="h-4 w-4" />
              <span className="truncate">कॉल</span>
              <span className="text-[9px] font-medium opacity-85">Call</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('phrasebook')}
              className={`flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition ${
                mode === 'phrasebook'
                  ? 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-md shadow-sky-600/30'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span className="truncate">जरूरी वाक्य</span>
              <span className="text-[9px] font-medium opacity-85">Phrases</span>
            </button>

            <button
              type="button"
              onClick={() => setMode('saved')}
              className={`relative flex min-h-[50px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition ${
                mode === 'saved'
                  ? 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-md shadow-amber-600/30'
                  : 'text-slate-300 hover:bg-white/5'
              }`}
            >
              <Star className="h-4 w-4" />
              <span className="truncate">मेरी हिस्ट्री</span>
              <span className="text-[9px] font-medium opacity-85">
                Saved ({savedPhrases.length})
              </span>
            </button>
          </nav>
        </header>

        {/* Main Scrollable Content Area */}
        <main className="flex flex-1 flex-col overflow-y-auto px-4 py-3.5">
          {mode === 'conversation' && <FaceToFaceMode prefs={prefs} />}
          {mode === 'call' && (
            <CallMode
              prefs={prefs}
              initialRoomId={initialRoomId}
              initialMyLang={initialMyLang}
              autoJoinRoom={autoJoinRoom}
            />
          )}
          {mode === 'phrasebook' && (
            <PhrasebookMode prefs={prefs} onOpenSavedTab={() => setMode('saved')} />
          )}
          {mode === 'saved' && (
            <SavedHistoryMode prefs={prefs} onChangePrefs={handlePrefsChange} />
          )}
        </main>
      </div>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        prefs={prefs}
        onChangePrefs={handlePrefsChange}
        supabaseReady={supabaseReady}
      />
    </div>
  );
}
