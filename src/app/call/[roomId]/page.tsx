import React from 'react';
import { BhashaSetuApp } from '@/components/BhashaSetuApp';
import { isSupportedLanguage, type LanguageCode } from '@/config/languages';

interface CallRoomPageProps {
  params: Promise<{ roomId: string }>;
  searchParams: Promise<{ lang?: string }>;
}

export default async function CallRoomPage({ params, searchParams }: CallRoomPageProps) {
  const { roomId } = await params;
  const query = await searchParams;
  const langParam = query.lang ?? 'tr-TR';
  const initialMyLang: LanguageCode = isSupportedLanguage(langParam) ? langParam : 'tr-TR';

  return (
    <BhashaSetuApp
      initialMode="call"
      initialRoomId={decodeURIComponent(roomId)}
      initialMyLang={initialMyLang}
      autoJoinRoom
    />
  );
}
