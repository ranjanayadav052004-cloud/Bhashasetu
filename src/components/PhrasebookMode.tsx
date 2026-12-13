'use client';

import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Search, Star, Volume2, WifiOff } from 'lucide-react';
import { PHRASE_CATEGORIES, PHRASEBOOK } from '@/data/phrasebook';
import { speakTranslatedAudio, unlockSpeechAudio } from '@/lib/speech';
import {
  getServerSavedPhrasesSnapshot,
  loadSavedPhrases,
  subscribeSavedPhrases,
} from '@/lib/storage';
import type { PhraseEntry, UserPreferences } from '@/types/bhashasetu';

interface PhrasebookModeProps {
  prefs: UserPreferences;
  onOpenSavedTab?: () => void;
}

export function PhrasebookMode({ prefs, onOpenSavedTab }: PhrasebookModeProps) {
  const [selectedCategory, setSelectedCategory] = useState<PhraseEntry['category'] | 'all'>('all');
  const [query, setQuery] = useState<string>('');
  const [playingKey, setPlayingKey] = useState<string>('');

  const savedPhrases = useSyncExternalStore(
    subscribeSavedPhrases,
    loadSavedPhrases,
    getServerSavedPhrasesSnapshot
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return PHRASEBOOK.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        item.translations['hi-IN'].toLowerCase().includes(q) ||
        item.translations['tr-TR'].toLowerCase().includes(q) ||
        item.translations['en-US'].toLowerCase().includes(q) ||
        item.turkishPhoneticInHindi.toLowerCase().includes(q)
      );
    });
  }, [query, selectedCategory]);

  const handlePlay = async (id: string, lang: 'hi-IN' | 'tr-TR' | 'en-US', text: string) => {
    unlockSpeechAudio();
    const key = `${id}-${lang}`;
    setPlayingKey(key);
    await speakTranslatedAudio(text, lang, prefs, { interrupt: true });
    setPlayingKey('');
  };

  return (
    <div className="flex flex-col gap-3">
      {/* ⭐ मेरे सेव वाक्य Quick Section at top of Phrasebook */}
      <section className="rounded-2xl border border-amber-500/35 bg-amber-950/25 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" />
            <h2 className="text-sm font-extrabold text-amber-200">
              ⭐ मेरे सेव वाक्य / My Saved Phrases ({savedPhrases.length})
            </h2>
          </div>
          {onOpenSavedTab && (
            <button
              type="button"
              onClick={onOpenSavedTab}
              className="inline-flex items-center gap-1 rounded-xl bg-amber-500/20 px-2.5 py-1 text-xs font-bold text-amber-200 hover:bg-amber-500/30"
            >
              सभी देखें
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {savedPhrases.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-300">
            बातचीत या कॉल में ⭐ Save दबाएँ — आपके रोज़ के वाक्य यहाँ दिखेंगे।
          </p>
        ) : (
          <div className="mt-2.5 space-y-2">
            {savedPhrases.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-950/70 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-white">
                    {item.translations['hi-IN']}
                  </div>
                  <div className="truncate text-xs font-semibold text-emerald-300">
                    {item.translations['tr-TR']} • {item.translations['en-US']}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePlay(item.id, 'tr-TR', item.translations['tr-TR'])}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white hover:bg-emerald-500"
                  aria-label="Play Turkish saved phrase"
                >
                  <Volume2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Offline Ready Header */}
      <div className="flex items-center justify-between rounded-2xl border border-emerald-500/30 bg-emerald-950/30 px-4 py-2.5 text-xs text-emerald-200">
        <span className="flex items-center gap-2 font-bold">
          <WifiOff className="h-4 w-4 text-emerald-400" />
          ऑफ़लाइन तैयार वाक्यांश / Offline Ready 3-Language Phrasebook
        </span>
        <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-bold">
          {filtered.length} वाक्य
        </span>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="खोजें: पानी, डॉक्टर, वेतन, Taksi, Yardım..."
          className="w-full rounded-2xl border border-slate-700 bg-slate-900 py-3 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:border-orange-500 focus:outline-none"
        />
      </div>

      {/* Category Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedCategory('all')}
          className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition ${
            selectedCategory === 'all'
              ? 'bg-orange-600 text-white'
              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
          }`}
        >
          सभी / All
        </button>
        {PHRASE_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(cat.id)}
            className={`shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition ${
              selectedCategory === cat.id
                ? 'bg-orange-600 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {cat.icon} {cat.labelHindi} ({cat.labelTurkish})
          </button>
        ))}
      </div>

      {/* Quick-Tap Phrase Cards */}
      <div className="space-y-3 pb-4">
        {filtered.map((phrase) => (
          <article
            key={phrase.id}
            className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 shadow-md"
          >
            {/* Hindi Primary */}
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-orange-400">
                  IN • हिंदी (Hindi)
                </div>
                <p className="mt-0.5 text-lg font-extrabold text-white">
                  {phrase.translations['hi-IN']}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(phrase.id, 'hi-IN', phrase.translations['hi-IN'])}
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl transition ${
                  playingKey === `${phrase.id}-hi-IN`
                    ? 'bg-orange-500 text-white'
                    : 'bg-orange-600/20 text-orange-300 hover:bg-orange-600 hover:text-white'
                }`}
                aria-label="Play Hindi audio"
              >
                <Volume2 className="h-5 w-5" />
              </button>
            </div>

            {/* Turkish Big Card + Phonetic Guide in Hindi */}
            <div className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/35 p-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-emerald-400">
                  TR • Türkçe (तुर्की)
                </div>
                <p className="mt-0.5 text-xl font-extrabold text-white">
                  {phrase.translations['tr-TR']}
                </p>
                <p className="mt-1 text-xs font-semibold text-emerald-200/90">
                  बोलें: {phrase.turkishPhoneticInHindi}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(phrase.id, 'tr-TR', phrase.translations['tr-TR'])}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl transition ${
                  playingKey === `${phrase.id}-tr-TR`
                    ? 'bg-emerald-500 text-white'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                }`}
                aria-label="Play Turkish audio"
              >
                <Volume2 className="h-6 w-6" />
              </button>
            </div>

            {/* English Row */}
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl bg-slate-950/70 px-3 py-2">
              <div>
                <span className="text-xs font-bold text-sky-400">GB • English: </span>
                <span className="text-sm font-semibold text-slate-200">
                  {phrase.translations['en-US']}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handlePlay(phrase.id, 'en-US', phrase.translations['en-US'])}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-600/20 text-sky-300 hover:bg-sky-600 hover:text-white"
                aria-label="Play English audio"
              >
                <Volume2 className="h-4 w-4" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
