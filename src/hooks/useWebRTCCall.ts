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
import type { ConversationEntry, UserPreferences } from '@/types/bhashasetu';

export type CallStatus = 'idle' | 'connecting' | 'waiting' | 'connected' | 'ended';

interface SignalMessage {
  type: 'offer' | 'answer' | 'ice-candidate' | 'peer-hello' | 'peer-ack' | 'utterance' | 'call-end';
  senderId: string;
  targetId?: string;
  lang?: LanguageCode;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  utterance?: {
    id: string;
    originalText: string;
    translatedText: string;
    sourceLang: LanguageCode;
    targetLang: LanguageCode;
    engine: ConversationEntry['engine'];
  };
}

interface UseWebRTCCallOptions {
  prefs: UserPreferences;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
}

export function useWebRTCCall({ prefs, remoteAudioRef }: UseWebRTCCallOptions) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [roomId, setRoomId] = useState<string>('');
  const [myLang, setMyLang] = useState<LanguageCode>('hi-IN');
  const [peerLang, setPeerLang] = useState<LanguageCode>('tr-TR');
  const [peerConnected, setPeerConnected] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isListeningCaptions, setIsListeningCaptions] = useState<boolean>(false);
  const [signalingMode, setSignalingMode] = useState<'supabase' | 'local-broadcast'>('local-broadcast');
  const [captions, setCaptions] = useState<ConversationEntry[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const myPeerIdRef = useRef<string>('');
  const remotePeerIdRef = useRef<string | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const supabaseChannelRef = useRef<RealtimeChannel | null>(null);
  const broadcastChannelRef = useRef<BroadcastChannel | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const shouldKeepListeningRef = useRef<boolean>(false);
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

  const stopCaptionRecognition = useCallback(() => {
    shouldKeepListeningRef.current = false;
    setIsListeningCaptions(false);
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop error
      }
      recognitionRef.current = null;
    }
  }, []);

  const cleanupCallResources = useCallback(() => {
    stopCaptionRecognition();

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
    setPeerConnected(false);
  }, [stopCaptionRecognition]);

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
        void remoteAudioRef.current.play().catch(() => undefined);
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        setStatus('connected');
        setPeerConnected(true);
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
        setPeerConnected(false);
      }
    };

    pcRef.current = pc;
    return pc;
  }, [remoteAudioRef, sendSignal]);

  const handleIncomingSignal = useCallback(
    async (msg: SignalMessage) => {
      if (!msg || msg.senderId === myPeerIdRef.current) return;

      if (msg.type === 'peer-hello' || msg.type === 'peer-ack') {
        remotePeerIdRef.current = msg.senderId;
        if (msg.lang) setPeerLang(msg.lang);
        setPeerConnected(true);
        setStatus('connected');

        if (msg.type === 'peer-hello') {
          sendSignal({ type: 'peer-ack', lang: myLangRef.current });
        }

        const pc = ensurePeerConnection();
        // Tie-breaker: lexicographically larger peer ID creates the WebRTC offer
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

      if (msg.type === 'utterance' && msg.utterance) {
        const u = msg.utterance;
        // Re-translate to myLang if remote translated to a different language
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
          timestamp: Date.now(),
          sourceLang: u.sourceLang,
          targetLang: finalTarget,
          originalText: u.originalText,
          translatedText: displayTranslated,
          engine: u.engine,
          speakerSide: 'remote',
        };
        setCaptions((prev) => [...prev, entry]);

        if (prefsRef.current.autoSpeak) {
          void speakTranslatedAudio(displayTranslated, finalTarget, prefsRef.current);
        }
        return;
      }

      if (msg.type === 'call-end') {
        setPeerConnected(false);
        setStatus('waiting');
      }
    },
    [ensurePeerConnection, sendSignal]
  );

  const sendLiveUtterance = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      const src = myLangRef.current;
      const tgt = peerLangRef.current === src ? (src === 'hi-IN' ? 'tr-TR' : 'hi-IN') : peerLangRef.current;
      const result = await requestTranslate(clean, src, tgt, prefsRef.current);

      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const entry: ConversationEntry = {
        id,
        timestamp: Date.now(),
        sourceLang: src,
        targetLang: tgt,
        originalText: clean,
        translatedText: result.translatedText,
        engine: result.engine,
        speakerSide: 'local',
      };
      setCaptions((prev) => [...prev, entry]);

      sendSignal({
        type: 'utterance',
        utterance: {
          id,
          originalText: clean,
          translatedText: result.translatedText,
          sourceLang: src,
          targetLang: tgt,
          engine: result.engine,
        },
      });
    },
    [sendSignal]
  );

  const startCaptionRecognition = useCallback(() => {
    const SR = getSpeechRecognitionConstructor();
    if (!SR) return;

    shouldKeepListeningRef.current = true;
    setIsListeningCaptions(true);

    const launch = () => {
      if (!shouldKeepListeningRef.current) return;
      const rec = new SR();
      rec.lang = getLanguageConfig(myLangRef.current).speechRecognitionLang;
      rec.continuous = true;
      rec.interimResults = false;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const item = event.results[i];
          if (item.isFinal) {
            const transcript = item[0]?.transcript?.trim();
            if (transcript) {
              void sendLiveUtterance(transcript);
            }
          }
        }
      };

      rec.onerror = () => {
        // Auto-restart handled on end
      };

      rec.onend = () => {
        if (shouldKeepListeningRef.current) {
          setTimeout(launch, 300);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        setIsListeningCaptions(false);
      }
    };

    launch();
  }, [sendLiveUtterance]);

  const joinRoom = useCallback(
    async (targetRoomId: string, selectedLang: LanguageCode, defaultPeerLang: LanguageCode) => {
      cleanupCallResources();
      setErrorMsg('');
      setCaptions([]);
      const normalizedRoom = targetRoomId.trim().toUpperCase() || `BS-${Math.floor(1000 + Math.random() * 9000)}`;
      setRoomId(normalizedRoom);
      setMyLang(selectedLang);
      setPeerLang(defaultPeerLang);
      myLangRef.current = selectedLang;
      peerLangRef.current = defaultPeerLang;
      myPeerIdRef.current = `peer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setStatus('connecting');

      // Acquire microphone stream (gracefully continue caption-only if mic denied/unavailable)
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          localStreamRef.current = stream;
        } catch {
          setErrorMsg('Mic permission unavailable — running in live text/caption translation mode.');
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

        channel
          .on('broadcast', { event: 'webrtc-signal' }, ({ payload }) => {
            void handleIncomingSignal(payload as SignalMessage);
          })
          .on('presence', { event: 'join' }, ({ newPresences }) => {
            for (const p of newPresences) {
              const pData = p as unknown as { peerId?: string; lang?: LanguageCode };
              if (pData.peerId && pData.peerId !== myPeerIdRef.current) {
                if (pData.lang) setPeerLang(pData.lang);
                setPeerConnected(true);
                setStatus('connected');
              }
            }
          })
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

      startCaptionRecognition();
    },
    [cleanupCallResources, handleIncomingSignal, sendSignal, startCaptionRecognition]
  );

  const leaveRoom = useCallback(() => {
    sendSignal({ type: 'call-end' });
    cleanupCallResources();
    setStatus('ended');
  }, [cleanupCallResources, sendSignal]);

  const toggleMute = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = isMuted;
      });
    }
    setIsMuted((prev) => !prev);
  }, [isMuted]);

  const toggleCaptionMic = useCallback(() => {
    unlockSpeechAudio();
    if (isListeningCaptions) {
      stopCaptionRecognition();
    } else {
      startCaptionRecognition();
    }
  }, [isListeningCaptions, startCaptionRecognition, stopCaptionRecognition]);

  const updateMyLang = useCallback(
    (nextLang: LanguageCode) => {
      setMyLang(nextLang);
      myLangRef.current = nextLang;
      sendSignal({ type: 'peer-ack', lang: nextLang });
      if (shouldKeepListeningRef.current) {
        stopCaptionRecognition();
        setTimeout(() => {
          startCaptionRecognition();
        }, 150);
      }
    },
    [sendSignal, startCaptionRecognition, stopCaptionRecognition]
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
    isMuted,
    isListeningCaptions,
    signalingMode,
    captions,
    errorMsg,
    joinRoom,
    leaveRoom,
    toggleMute,
    toggleCaptionMic,
    sendLiveUtterance,
  };
}
