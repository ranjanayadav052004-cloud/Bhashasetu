'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { type LanguageCode } from '@/config/languages';
import {
  resolveGeminiApiKey,
  transcribeAndTranslateAudioInBrowser,
} from '@/lib/geminiClient';
import { saveTrilingualPhrase, shouldAutoSavePhrase } from '@/lib/savedHistory';
import { getSupabaseClient, isSupabaseConfigured } from '@/lib/supabase';
import {
  requestTranslate,
  speakTranslatedAudio,
  unlockSpeechAudio,
  warmBrowserVoices,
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
  const [audioLevel, setAudioLevel] = useState<number>(0);
  const [isProcessingTurn, setIsProcessingTurn] = useState<boolean>(false);
  const [aiStatusPill, setAiStatusPill] = useState<string>('');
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
  const peerTranslatingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statusPillTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeTtsCountRef = useRef<number>(0);
  const isMutedRef = useRef<boolean>(false);
  const remoteAudioMutedRef = useRef<boolean>(true);
  const prefsRef = useRef(prefs);
  const myLangRef = useRef(myLang);
  const peerLangRef = useRef(peerLang);

  useEffect(() => {
    warmBrowserVoices();
  }, []);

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

  const setTransientStatusPill = useCallback((text: string, ttlMs = 4000) => {
    if (statusPillTimerRef.current) {
      clearTimeout(statusPillTimerRef.current);
      statusPillTimerRef.current = null;
    }
    setAiStatusPill(text);
    if (ttlMs > 0 && text) {
      statusPillTimerRef.current = setTimeout(() => {
        setAiStatusPill('');
      }, ttlMs);
    }
  }, []);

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

  const stopVad = useCallback(() => {
    if (vadControllerRef.current) {
      vadControllerRef.current.stop();
      vadControllerRef.current = null;
    }
    setIsVoiceActive(false);
    setAudioLevel(0);
  }, []);

  const cleanupCallResources = useCallback(() => {
    stopVad();
    clearPeerTranslating();
    if (statusPillTimerRef.current) {
      clearTimeout(statusPillTimerRef.current);
      statusPillTimerRef.current = null;
    }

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
    setIsProcessingTurn(false);
    setAiStatusPill('');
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

  const maybeAutoSave = useCallback(
    (
      originalText: string,
      translatedText: string,
      sourceLang: LanguageCode,
      targetLang: LanguageCode
    ) => {
      if (!prefsRef.current.autoSaveDailyPhrases) return;
      if (shouldAutoSavePhrase(originalText, translatedText)) {
        void saveTrilingualPhrase({
          originalText,
          translatedText,
          sourceLang,
          targetLang,
          prefs: prefsRef.current,
          source: 'auto',
        });
      }
    },
    []
  );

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

      maybeAutoSave(originalText, translatedText, sourceLang, targetLang);
    },
    [maybeAutoSave, sendSignal]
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
      setIsProcessingTurn(true);
      setTransientStatusPill('Translating...', 0);
      try {
        const result = await requestTranslate(clean, src, tgt, prefsRef.current);
        emitTranslatedUtterance(clean, result.translatedText, src, tgt, result.engine);
        setTransientStatusPill(`Heard: "${clean.slice(0, 42)}${clean.length > 42 ? '…' : ''}"`, 3500);
      } finally {
        setIsProcessingTurn(false);
      }
    },
    [emitTranslatedUtterance, sendSignal, setTransientStatusPill]
  );

  const processRecordedVadAudio = useCallback(
    async (blob: Blob) => {
      if (blob.size < 350 || activeTtsCountRef.current > 0 || isMutedRef.current) {
        sendSignal({ type: 'speaking-stop' });
        return;
      }

      const src = myLangRef.current;
      const tgt =
        peerLangRef.current === src ? (src === 'hi-IN' ? 'tr-TR' : 'hi-IN') : peerLangRef.current;

      setIsProcessingTurn(true);
      setTransientStatusPill('Translating...', 0);

      try {
        // Direct browser-to-Gemini multimodal call (3s strict timeout, bypasses Render geo-block)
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
            sendSignal({ type: 'speaking-stop' });
            setTransientStatusPill('', 0);
            return;
          }

          setTransientStatusPill(
            `Heard: "${directRes.originalText.slice(0, 42)}${directRes.originalText.length > 42 ? '…' : ''}"`,
            3500
          );

          if (directRes.translatedText) {
            emitTranslatedUtterance(
              directRes.originalText,
              directRes.translatedText,
              src,
              tgt,
              'gemini'
            );
          } else {
            await sendLiveUtterance(directRes.originalText);
          }
          return;
        }

        // Optional /api/voice-turn fallback with strict 3s timeout
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 3000);
        try {
          const formData = new FormData();
          const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
          formData.append('audio', blob, `utterance.${ext}`);
          formData.append('sourceLang', src);
          formData.append('targetLang', tgt);
          if (prefsRef.current.apiKeys.geminiApiKey.trim()) {
            formData.append('geminiApiKey', prefsRef.current.apiKeys.geminiApiKey.trim());
          }
          const srvRes = await fetch('/api/voice-turn', {
            method: 'POST',
            body: formData,
            signal: ctrl.signal,
          });
          const srvData = (await srvRes.json()) as {
            ok?: boolean;
            originalText?: string;
            transcript?: string;
            translatedText?: string;
            reason?: string;
            engine?: ConversationEntry['engine'];
          };
          const rawText = (srvData.originalText ?? srvData.transcript ?? '').trim();
          if (srvData.ok && rawText) {
            setTransientStatusPill(
              `Heard: "${rawText.slice(0, 42)}${rawText.length > 42 ? '…' : ''}"`,
              3500
            );
            if (srvData.translatedText?.trim()) {
              emitTranslatedUtterance(
                rawText,
                srvData.translatedText.trim(),
                src,
                tgt,
                srvData.engine ?? 'gemini'
              );
            } else {
              await sendLiveUtterance(rawText);
            }
            return;
          }
        } finally {
          clearTimeout(timer);
        }

        sendSignal({ type: 'speaking-stop' });
        setTransientStatusPill(`AI Notice: ${directRes.error || 'Voice unclear'}`, 3500);
      } catch (err) {
        sendSignal({ type: 'speaking-stop' });
        const msg = err instanceof Error ? err.message : 'Network error';
        setTransientStatusPill(`AI Notice: ${msg}`, 3500);
      } finally {
        setIsProcessingTurn(false);
      }
    },
    [emitTranslatedUtterance, sendLiveUtterance, sendSignal, setTransientStatusPill]
  );

  const startPersistentVad = useCallback(
    (stream: MediaStream) => {
      stopVad();

      // 300Hz-3400Hz bandpass + adaptive noise-floor VAD (600ms pause, 6s max phrase)
      vadControllerRef.current = startVadRecorder({
        stream,
        silenceStopMs: 600,
        maxUtteranceMs: 6000,
        shouldPause: () =>
          isMutedRef.current ||
          activeTtsCountRef.current > 0 ||
          (typeof window !== 'undefined' && Boolean(window.speechSynthesis?.speaking)),
        onVoiceActivity: (active) => {
          setIsVoiceActive(active);
          if (active) {
            sendSignal({ type: 'speaking-start' });
          }
        },
        onAudioLevel: (lvl) => setAudioLevel(lvl),
        onUtteranceRecorded: (blob) => {
          void processRecordedVadAudio(blob);
        },
      });
    },
    [processRecordedVadAudio, sendSignal, stopVad]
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

        maybeAutoSave(u.originalText, displayTranslated, u.sourceLang, finalTarget);

        if (prefsRef.current.autoSpeak) {
          activeTtsCountRef.current += 1;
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
    [clearPeerTranslating, ensurePeerConnection, maybeAutoSave, sendSignal]
  );

  const joinRoom = useCallback(
    async (targetRoomId: string, selectedLang: LanguageCode, defaultPeerLang: LanguageCode) => {
      cleanupCallResources();
      setErrorMsg('');
      setCaptions([]);
      void resolveGeminiApiKey(prefsRef.current);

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
    },
    [sendSignal]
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
    audioLevel,
    isProcessingTurn,
    aiStatusPill,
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
