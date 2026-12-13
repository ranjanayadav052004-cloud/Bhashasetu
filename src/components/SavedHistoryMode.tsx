'use client';

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { Search, Sparkles, Star, Trash2, Volume2 } from 'lucide-react';
import { speakTranslatedAudio, unlockSpeechAudio } from '@/lib/speech';
import {
  clearAllSavedPhrases,
  getServerSavedPhrasesSnapshot,
  loadSavedPhrases,
  removeSavedPhrase,
  subscribeSavedPhrases,
} from '@/lib/storage';
import type { LanguageCode } from '@/config/languages';
import type { UserPreferences } from '@/types/bhashasetu';

interface SavedHistoryModeProps {
  prefs: UserPreferences;
  onChangePrefs: (next: UserPreferences) => void;
}

export function SavedHistoryMode({ prefs, onChangePrefs }: SavedHistoryModeProps) {
  const savedPhrases = useSyncExternalStore(
    subscribeSavedPhrases,
    loadSavedPhrases,
    getServerSavedPhrasesSnapshot
  );
  const [query, setQuery] = useState<string>('');
  const [playingKey, setPlayingKey] = useState<string>('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return savedPhrases;
    return savedPhrases.filter(
      (item) =>
        item.translations['hi-IN'].toLowerCase().includes(q) ||
        item.translations['tr-TR'].toLowerCase().includes(q) ||
        item.translations['en-US'].toLowerCase().includes(q)
    );
  }, [query, savedPhrases]);

  const handlePlay = async (id: string, lang: LanguageCode, text: string) => {
    unlockSpeechAudio();
    const key = `${id}-${lang}`;
    setPlayingKey(key);
    await speakTranslatedAudio(text, lang, prefs, { interrupt: true });
    setPlayingKey('');
  };

  return (
    <div className="flex flex-col gap-3 pb-4">
      {/* Auto-Save Daily Phrases Toggle Card */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-950/25 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-extrabold text-amber-200">
            <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
            <span>ऑटो-सेव रोज़मर्रा के वाक्य</span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-300">
            Auto-Save Useful Daily Phrases (filters out &quot;ok&quot;, &quot;hello&quot;, etc.)
          </p>
        </div>
        <input
          type="checkbox"
          aria-label="Auto-Save Useful Daily Phrases"
          checked={prefs.autoSaveDailyPhrases}
          onChange={(e) =>
            onChangePrefs({ ...prefs, autoSaveDailyPhrases: e.target.checked })
          }
          className="h-6 w-6 shrink-0 accent-amber-500"
        />
      </div>

      {/* Search + Clear Row */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="सेव वाक्य खोजें (Hindi / Türkçe / English)..."
            className="w-full rounded-2xl border border-white/10 bg-slate-950/80 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
          />
        </div>
        {savedPhrases.length > 0 && (
          <button
            type="button"
            onClick={() => clearAllSavedPhrases()}
            className="flex h-10 items-center gap-1 rounded-2xl border border-white/10 bg-slate-900 px-3 text-xs font-bold text-slate-300 hover:bg-red-950/60 hover:text-red-300"
            title="Clear all saved history"
          >
            <Trash2 className="h-4 w-4" />
            Clear
          </button>
        )}
      </div>

      {/* Empty State */}
      {filtered.length === 0 && (
        <div className="rounded-2xl border border-white/10 bg-slate-950/55 px-5 py-12 text-center">
          <Star className="mx-auto mb-3 h-9 w-9 text-amber-400/70" />
          <p className="text-base font-extrabold text-white">
            {savedPhrases.length === 0
              ? 'अभी कोई वाक्य सेव नहीं है'
              : 'कोई मिलता-जुलता वाक्य नहीं मिला'}
          </p>
          <p className="mt-1.5 text-xs text-slate-400">
            {savedPhrases.length === 0
              ? 'बातचीत या कॉल में ⭐ Save दबाएँ — उपयोगी वाक्य अपने आप तीनों भाषाओं में यहाँ सेव होंगे।'
              : 'Try another search keyword across Hindi, Turkish, or English.'}
          </p>
        </div>
      )}

      {/* Trilingual Saved Cards */}
      <div className="space-y-3">
        {filtered.map((item) => (
          <article
            key={item.id}
            className="rounded-2xl border border-white/10 bg-slate-950/75 p-4 shadow-md backdrop-blur"
          >
            <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-white/10 pb-2">
              <div className="flex items-center gap-2 text-[11px] font-bold text-slate-400">
                <span
                  className={`rounded-full px-2 py-0.5 ${
                    item.source === 'manual'
                      ? 'bg-amber-500/20 text-amber-300'
                      : 'bg-emerald-500/20 text-emerald-300'
                  }`}
                >
                  {item.source === 'manual' ? '⭐ Saved' : '✨ Auto-Saved'}
                </span>
                {item.useCount > 1 && <span>• {item.useCount}x used</span>}
              </div>
              <button
                type="button"
                onClick={() => removeSavedPhrase(item.id)}
                className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-900 text-slate-400 hover:bg-red-950/60 hover:text-red-300"
                aria-label="Delete saved phrase"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            {/* Hindi */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-orange-400">
                  IN • हिंदी (Hindi)
                </div>
                <p className="mt-0.5 text-base font-extrabold text-white">
                  {item.translations['hi-IN']}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(item.id, 'hi-IN', item.translations['hi-IN'])}
                className={`flex h-10 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition ${
                  playingKey === `${item.id}-hi-IN`
                    ? 'bg-orange-500 text-white'
                    : 'bg-orange-600/20 text-orange-300 hover:bg-orange-600 hover:text-white'
                }`}
                aria-label="Play Hindi audio"
              >
                <Volume2 className="h-4 w-4" />
                Play
              </button>
            </div>

            {/* Turkish */}
            <div className="mt-2.5 flex items-start justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-950/30 p-3">
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-400">
                  TR • Türkçe (Turkish)
                </div>
                <p className="mt-0.5 text-lg font-extrabold text-white">
                  {item.translations['tr-TR']}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(item.id, 'tr-TR', item.translations['tr-TR'])}
                className={`flex h-10 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition ${
                  playingKey === `${item.id}-tr-TR`
                    ? 'bg-emerald-500 text-white'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                }`}
                aria-label="Play Turkish audio"
              >
                <Volume2 className="h-4 w-4" />
                Play
              </button>
            </div>

            {/* English */}
            <div className="mt-2 flex items-center justify-between gap-2 rounded-xl bg-slate-900/80 px-3 py-2">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-sky-400">GB • English: </span>
                <span className="text-sm font-semibold text-slate-200">
                  {item.translations['en-US']}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(item.id, 'en-US', item.translations['en-US'])}
                className={`flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition ${
                  playingKey === `${item.id}-en-US`
                    ? 'bg-sky-500 text-white'
                    : 'bg-sky-600/20 text-sky-300 hover:bg-sky-600 hover:text-white'
                }`}
                aria-label="Play English audio"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Play
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
