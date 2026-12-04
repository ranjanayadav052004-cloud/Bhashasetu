'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getLanguageConfig, type LanguageCode } from '@/config/languages';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import {
  getSpeechRecognitionConstructor,
  requestTranslate,
  speakTranslatedAudio,
  unlockSpeechAudio,
  type BrowserSpeechRecognition,
} from '@/lib/speech';
import { startVadRecorder, type VadController } from '@/lib/vadRecorder';
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

export type CallStatus = 'idle' | 'connecting' | 'waiting' | 'connected' | 'ended';

interface SignalMessage {
  type:
    | 'offer'
    | 'answer'
    | 'ice-candidate'
    | 'peer-hello'
    | 'peer-ack'
    | 'speaking-start'
    | 'speaking-stop'
    | 'utterance'
    | 'call-end';
  senderId: string;
  targetId?: string;
  lang?: LanguageCode;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  utterance?: {
    id: string;
    senderId: string;
    originalText: string;
    translatedText: string;
    sourceLang: LanguageCode;
    targetLang: LanguageCode;
    timestamp: number;
    engine: ConversationEntry['engine'];
  };
}

interface PresencePayload {
  peerId?: string;
  lang?: LanguageCode;
  joinedAt?: number;
}

interface UseWebRTCCallOptions {
  prefs: UserPreferences;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
}

const CALL_TTS_RATE = 1.08;

export function useWebRTCCall({ prefs, remoteAudioRef }: UseWebRTCCallOptions) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [roomId, setRoomId] = useState<string>('');
  const [myLang, setMyLang] = useState<LanguageCode>('hi-IN');
  const [peerLang, setPeerLang] = useState<LanguageCode>('tr-TR');
  const [peerConnected, setPeerConnected] = useState<boolean>(false);
  const [peerCount, setPeerCount] = useState<number>(1);
  const [peerTranslating, setPeerTranslating] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [remoteAudioMuted, setRemoteAudioMuted] = useState<boolean>(true);
  const [isVoiceActive, setIsVoiceActive] = useState<boolean>(false);
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const [signalingMode, setSignalingMode] = useState<'supabase' | 'local-broadcast'>('local-broadcast');
  const [captions, setCaptions] = useState<ConversationEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const myPeerIdRef = useRef<string>('');
  const remotePeerIdRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const supabaseChannelRef = useRef<RealtimeChannel | null>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);

  const vadControllerRef = useRef<VadController | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const serverSttUnavailableRef = useRef<boolean>(false);
  const fallbackRecCooldownUntilRef = useRef<number>(0);
  const peerTranslatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeTtsCountRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const remoteAudioMutedRef = useRef<boolean>(true);
  const prefsRef = useRef(prefs);
  const myLangRef = useRef(myLang);
  const peerLangRef = useRef(peerLang);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  useEffect(() => {
    myLangRef.current = myLang;
  }, [myLang]);

  useEffect(() => {
    peerLangRef.current = peerLang;
  }, [peerLang]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    remoteAudioMutedRef.current = remoteAudioMuted;
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = remoteAudioMuted;
      remoteAudioRef.current.volume = remoteAudioMuted ? 0 : 1;
    }
  }, [remoteAudioMuted, remoteAudioRef]);

  const clearPeerTranslating = useCallback(() => {
    if (peerTranslatingTimerRef.current) {
      clearTimeout(peerTranslatingTimerRef.current);
      peerTranslatingTimerRef.current = null;
    }
    setPeerTranslating(false);
  }, []);

  const sendSignal = useCallback((msg: Omit<SignalMessage, 'senderId'>) => {
    const fullMsg: SignalMessage = { ...msg, senderId: myPeerIdRef.current };
    if (supabaseChannelRef.current) {
      void supabaseChannelRef.current.send({
        type: 'broadcast',
        event: 'webrtc-signal',
        payload: fullMsg,
      });
    } else if (broadcastChannelRef.current) {
      broadcastChannelRef.current.postMessage(fullMsg);
    }
  }, []);

  const stopFallbackSpeechRecognition = useCallback((abortImmediately = false) => {
    setInterimTranscript('');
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
        // Ignore stop error
      }
      if (abortImmediately) {
        recognitionRef.current = null;
      }
    }
  }, []);

  const stopVad = useCallback(() => {
    if (vadControllerRef.current) {
      vadControllerRef.current.stop();
      vadControllerRef.current = null;
    }
    setIsVoiceActive(false);
    stopFallbackSpeechRecognition(true);
  }, [stopFallbackSpeechRecognition]);

  const cleanupCallResources = useCallback(() => {
    stopVad();
    clearPeerTranslating();

    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (supabaseChannelRef.current) {
      const sb = getSupabaseClient();
      if (sb) {
        void sb.removeChannel(supabaseChannelRef.current);
      }
      supabaseChannelRef.current = null;
    }
    if (broadcastChannelRef.current) {
      broadcastChannelRef.current.close();
      broadcastChannelRef.current = null;
    }
    remotePeerIdRef.current = null;
    activeTtsCountRef.current = 0;
    setPeerConnected(false);
    setPeerCount(1);
  }, [clearPeerTranslating, stopVad]);

  const ensurePeerConnection = useCallback(() => {
    if (pcRef.current) return pcRef.current;

    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
      ],
    });

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          type: 'ice-candidate',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (event) => {
      if (remoteAudioRef.current && event.streams[0]) {
        remoteAudioRef.current.srcObject = event.streams[0];
        remoteAudioRef.current.muted = remoteAudioMutedRef.current;
        remoteAudioRef.current.volume = remoteAudioMutedRef.current ? 0 : 1;
        void remoteAudioRef.current.play().catch(() => undefined);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('connected');
        setPeerConnected(true);
      }
    };

    pcRef.current = pc;
    return pc;
  }, [remoteAudioRef, sendSignal]);

  const emitTranslatedUtterance = useCallback(
    (
      originalText: string,
      translatedText: string,
      sourceLang: LanguageCode,
      targetLang: LanguageCode,
      engine: ConversationEntry['engine']
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const timestamp = Date.now();
      const entry: ConversationEntry = {
        id,
        timestamp,
        sourceLang,
        targetLang,
        originalText,
        translatedText,
        engine,
        speakerSide: 'local',
      };
      setCaptions((prev) => [...prev, entry]);

      sendSignal({
        type: 'utterance',
        utterance: {
          id,
          senderId: myPeerIdRef.current,
          originalText,
          translatedText,
          sourceLang,
          targetLang,
          timestamp,
          engine,
        },
      });
    },
    [sendSignal]
  );

  const sendLiveUtterance = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) {
        sendSignal({ type: 'speaking-stop' });
        return;
      }

      const src = myLangRef.current;
      const tgt =
        peerLangRef.current === src ? (src === 'hi-IN' ? 'tr-TR' : 'hi-IN') : peerLangRef.current;
      const result = await requestTranslate(clean, src, tgt, prefsRef.current);
      emitTranslatedUtterance(clean, result.translatedText, src, tgt, result.engine);
    },
    [emitTranslatedUtterance, sendSignal]
  );

  const startSingleFallbackSpeechTurn = useCallback(() => {
    if (recognitionRef.current) return;
    if (Date.now() < fallbackRecCooldownUntilRef.current) return;
    const SR = getSpeechRecognitionConstructor();
    if (!SR) return;

    const rec = new SR();
    rec.lang = getLanguageConfig(myLangRef.current).speechRecognitionLang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    let finalBuffer = '';
    let interimBuffer = '';
    let sentThisTurn = false;

    const flush = () => {
      if (sentThisTurn) return;
      const combined = (finalBuffer || interimBuffer).trim();
      if (combined) {
        sentThisTurn = true;
        void sendLiveUtterance(combined);
      } else {
        sendSignal({ type: 'speaking-stop' });
      }
    };

    rec.onresult = (event) => {
      if (
        activeTtsCountRef.current > 0 ||
        isMutedRef.current ||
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
      setInterimTranscript((finalBuffer + interimBuffer).trim());

      if (finalBuffer.trim() && !sentThisTurn) {
        flush();
      }
    };

    rec.onerror = () => {
      setInterimTranscript('');
      recognitionRef.current = null;
      fallbackRecCooldownUntilRef.current = Date.now() + 1400;
      sendSignal({ type: 'speaking-stop' });
    };

    rec.onend = () => {
      setInterimTranscript('');
      recognitionRef.current = null;
      fallbackRecCooldownUntilRef.current = Date.now() + 900;
      flush();
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
    }
  }, [sendLiveUtterance, sendSignal]);

  const processRecordedVadAudio = useCallback(
    async (blob: Blob) => {
      if (blob.size < 350 || activeTtsCountRef.current > 0 || isMutedRef.current) {
        sendSignal({ type: 'speaking-stop' });
        return;
      }

      const src = myLangRef.current;
      const tgt =
        peerLangRef.current === src ? (src === 'hi-IN' ? 'tr-TR' : 'hi-IN') : peerLangRef.current;

      const formData = new FormData();
      const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
      formData.append('audio', blob, `utterance.${ext}`);
      formData.append('sourceLang', src);
      formData.append('targetLang', tgt);
      if (prefsRef.current.apiKeys.geminiApiKey.trim()) {
        formData.append('geminiApiKey', prefsRef.current.apiKeys.geminiApiKey.trim());
      }

      try {
        const res = await fetch('/api/voice-turn', {
          method: 'POST',
          body: formData,
        });
        const data = (await res.json()) as {
          ok?: boolean;
          fallback?: string;
          originalText?: string;
          transcript?: string;
          translatedText?: string;
          engine?: ConversationEntry['engine'];
        };

        const rawText = (data.originalText ?? data.transcript ?? '').trim();
        if (data.ok && rawText) {
          if (data.translatedText?.trim()) {
            emitTranslatedUtterance(
              rawText,
              data.translatedText.trim(),
              src,
              tgt,
              data.engine ?? 'gemini'
            );
          } else {
            await sendLiveUtterance(rawText);
          }
          return;
        }

        if (data.fallback === 'browser_speech') {
          serverSttUnavailableRef.current = true;
          startSingleFallbackSpeechTurn();
        } else {
          sendSignal({ type: 'speaking-stop' });
        }
      } catch {
        serverSttUnavailableRef.current = true;
        startSingleFallbackSpeechTurn();
      }
    },
    [emitTranslatedUtterance, sendLiveUtterance, sendSignal, startSingleFallbackSpeechTurn]
  );

  const startPersistentVad = useCallback(
    (stream: MediaStream) => {
      stopVad();

      vadControllerRef.current = startVadRecorder({
        stream,
        silenceStopMs: 450,
        maxUtteranceMs: 3500,
        shouldPause: () =>
          isMutedRef.current ||
          activeTtsCountRef.current > 0 ||
          (typeof window !== 'undefined' && Boolean(window.speechSynthesis?.speaking)),
        isServerSttUnavailable: () => serverSttUnavailableRef.current,
        onVoiceActivity: (active) => {
          setIsVoiceActive(active);
          if (active) {
            sendSignal({ type: 'speaking-start' });
          }
        },
        onUtteranceRecorded: (blob) => {
          void processRecordedVadAudio(blob);
        },
        onFallbackSpeechStart: () => {
          startSingleFallbackSpeechTurn();
        },
        onFallbackSpeechPause: () => {
          stopFallbackSpeechRecognition(true);
        },
      });
    },
    [
      processRecordedVadAudio,
      sendSignal,
      startSingleFallbackSpeechTurn,
      stopFallbackSpeechRecognition,
      stopVad,
    ]
  );

  const handleIncomingSignal = useCallback(
    async (msg: SignalMessage) => {
      if (!msg || msg.senderId === myPeerIdRef.current) return;

      if (msg.type === 'peer-hello' || msg.type === 'peer-ack') {
        remotePeerIdRef.current = msg.senderId;
        if (msg.lang) setPeerLang(msg.lang);
        setPeerConnected(true);
        setPeerCount((prev) => Math.max(2, prev));
        setStatus('connected');

        if (msg.type === 'peer-hello') {
          sendSignal({ type: 'peer-ack', lang: myLangRef.current });
        }

        const pc = ensurePeerConnection();
        if (myPeerIdRef.current > msg.senderId && pc.signalingState === 'stable') {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal({
            type: 'offer',
            sdp: offer,
            lang: myLangRef.current,
          });
        }
        return;
      }

      if (msg.type === 'offer' && msg.sdp) {
        remotePeerIdRef.current = msg.senderId;
        if (msg.lang) setPeerLang(msg.lang);
        setPeerConnected(true);
        setPeerCount((prev) => Math.max(2, prev));
        setStatus('connected');

        const pc = ensurePeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({
          type: 'answer',
          sdp: answer,
          lang: myLangRef.current,
        });
        return;
      }

      if (msg.type === 'answer' && msg.sdp) {
        const pc = ensurePeerConnection();
        if (pc.signalingState !== 'stable') {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        }
        return;
      }

      if (msg.type === 'ice-candidate' && msg.candidate) {
        const pc = ensurePeerConnection();
        try {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // Ignore stale ICE candidates
        }
        return;
      }

      if (msg.type === 'speaking-start') {
        setPeerTranslating(true);
        if (peerTranslatingTimerRef.current) {
          clearTimeout(peerTranslatingTimerRef.current);
        }
        peerTranslatingTimerRef.current = setTimeout(() => {
          setPeerTranslating(false);
        }, 6000);
        return;
      }

      if (msg.type === 'speaking-stop') {
        clearPeerTranslating();
        return;
      }

      if (msg.type === 'utterance' && msg.utterance) {
        clearPeerTranslating();
        const u = msg.utterance;
        let displayTranslated = u.translatedText;
        let finalTarget = u.targetLang;

        if (u.targetLang !== myLangRef.current && u.sourceLang !== myLangRef.current) {
          const re = await requestTranslate(
            u.originalText,
            u.sourceLang,
            myLangRef.current,
            prefsRef.current
          );
          displayTranslated = re.translatedText;
          finalTarget = myLangRef.current;
        } else if (u.sourceLang === myLangRef.current) {
          displayTranslated = u.originalText;
          finalTarget = myLangRef.current;
        }

        const entry: ConversationEntry = {
          id: u.id,
          timestamp: u.timestamp || Date.now(),
          sourceLang: u.sourceLang,
          targetLang: finalTarget,
          originalText: u.originalText,
          translatedText: displayTranslated,
          engine: u.engine,
          speakerSide: 'remote',
        };
        setCaptions((prev) => [...prev, entry]);

        if (prefsRef.current.autoSpeak) {
          activeTtsCountRef.current += 1;
          stopFallbackSpeechRecognition(true);
          try {
            await speakTranslatedAudio(displayTranslated, finalTarget, prefsRef.current, {
              interrupt: false,
              rateOverride: CALL_TTS_RATE,
            });
          } finally {
            activeTtsCountRef.current = Math.max(0, activeTtsCountRef.current - 1);
          }
        }
        return;
      }

      if (msg.type === 'call-end') {
        clearPeerTranslating();
        setPeerConnected(false);
        setPeerCount(1);
        setStatus('waiting');
      }
    },
    [clearPeerTranslating, ensurePeerConnection, sendSignal, stopFallbackSpeechRecognition]
  );

  const joinRoom = useCallback(
    async (targetRoomId: string, selectedLang: LanguageCode, defaultPeerLang: LanguageCode) => {
      cleanupCallResources();
      setErrorMsg('');
      setCaptions([]);
      const normalizedRoom =
        targetRoomId.trim().toUpperCase() || `BS-${Math.floor(1000 + Math.random() * 9000)}`;
      setRoomId(normalizedRoom);
      setMyLang(selectedLang);
      setPeerLang(defaultPeerLang);
      myLangRef.current = selectedLang;
      peerLangRef.current = defaultPeerLang;
      myPeerIdRef.current = `peer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setStatus('connecting');
      setPeerCount(1);

      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
          localStreamRef.current = stream;
          startPersistentVad(stream);
        } catch {
          setErrorMsg('माइक उपलब्ध नहीं है — आप नीचे लिखकर भी बात कर सकते हैं।');
        }
      }

      const supabase = getSupabaseClient();
      if (supabase && isSupabaseConfigured()) {
        setSignalingMode('supabase');
        const channel = supabase.channel(`bhashasetu-call-${normalizedRoom}`, {
          config: {
            presence: { key: myPeerIdRef.current },
            broadcast: { self: false },
          },
        });

        const syncPresenceState = () => {
          const state = channel.presenceState<PresencePayload>();
          const peerIds = Object.keys(state);
          const count = Math.max(1, peerIds.length);
          setPeerCount(count);

          const otherEntry = peerIds
            .filter((k) => k !== myPeerIdRef.current)
            .flatMap((k) => state[k] ?? [])
            .find((p) => Boolean(p));

          if (otherEntry || count >= 2) {
            if (otherEntry?.lang) {
              setPeerLang(otherEntry.lang);
            }
            setPeerConnected(true);
            setStatus('connected');
          } else {
            setPeerConnected(false);
            setStatus('waiting');
          }
        };

        channel
          .on('broadcast', { event: 'webrtc-signal' }, ({ payload }) => {
            void handleIncomingSignal(payload as SignalMessage);
          })
          .on('presence', { event: 'sync' }, syncPresenceState)
          .on('presence', { event: 'join' }, syncPresenceState)
          .on('presence', { event: 'leave' }, syncPresenceState)
          .subscribe(async (subStatus) => {
            if (subStatus === 'SUBSCRIBED') {
              await channel.track({
                peerId: myPeerIdRef.current,
                lang: selectedLang,
                joinedAt: Date.now(),
              });
              setStatus('waiting');
              sendSignal({ type: 'peer-hello', lang: selectedLang });
            }
          });

        supabaseChannelRef.current = channel;
      } else {
        setSignalingMode('local-broadcast');
        const bc = new BroadcastChannel(`bhashasetu-call-${normalizedRoom}`);
        bc.onmessage = (ev) => {
          void handleIncomingSignal(ev.data as SignalMessage);
        };
        broadcastChannelRef.current = bc;
        setStatus('waiting');
        setTimeout(() => {
          sendSignal({ type: 'peer-hello', lang: selectedLang });
        }, 120);
      }
    },
    [cleanupCallResources, handleIncomingSignal, sendSignal, startPersistentVad]
  );

  const leaveRoom = useCallback(() => {
    sendSignal({ type: 'call-end' });
    cleanupCallResources();
    setStatus('ended');
  }, [cleanupCallResources, sendSignal]);

  const toggleMute = useCallback(() => {
    unlockSpeechAudio();
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = isMuted;
      });
    }
    setIsMuted((prev) => !prev);
  }, [isMuted]);

  const toggleRemoteAudio = useCallback(() => {
    unlockSpeechAudio();
    setRemoteAudioMuted((prev) => !prev);
  }, []);

  const updateMyLang = useCallback(
    (nextLang: LanguageCode) => {
      setMyLang(nextLang);
      myLangRef.current = nextLang;
      sendSignal({ type: 'peer-ack', lang: nextLang });
      if (supabaseChannelRef.current) {
        void supabaseChannelRef.current.track({
          peerId: myPeerIdRef.current,
          lang: nextLang,
          joinedAt: Date.now(),
        });
      }
      stopFallbackSpeechRecognition(true);
    },
    [sendSignal, stopFallbackSpeechRecognition]
  );

  useEffect(() => {
    return () => {
      cleanupCallResources();
    };
  }, [cleanupCallResources]);

  return {
    status,
    roomId,
    myLang,
    peerLang,
    setMyLang: updateMyLang,
    setPeerLang,
    peerConnected,
    peerCount,
    peerTranslating,
    isMuted,
    remoteAudioMuted,
    isVoiceActive,
    interimTranscript,
    signalingMode,
    captions,
    errorMsg,
    joinRoom,
    leaveRoom,
    toggleMute,
    toggleRemoteAudio,
    sendLiveUtterance,
  };
}
