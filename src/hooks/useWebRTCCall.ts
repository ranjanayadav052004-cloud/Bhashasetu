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

interface PresencePayload {
  peerId?: string;
  lang?: LanguageCode;
  joinedAt?: number;
}

interface UseWebRTCCallOptions {
  prefs: UserPreferences;
  remoteAudioRef: React.RefObject<HTMLAudioElement | null>;
}

const VAD_RMS_THRESHOLD = 0.025;
const VAD_POLL_MS = 80;
const VAD_SILENCE_STOP_MS = 1100;
const VAD_MAX_UTTERANCE_MS = 10000;

export function useWebRTCCall({ prefs, remoteAudioRef }: UseWebRTCCallOptions) {
  const [status, setStatus] = useState<CallStatus>('idle');
  const [roomId, setRoomId] = useState<string>('');
  const [myLang, setMyLang] = useState<LanguageCode>('hi-IN');
  const [peerLang, setPeerLang] = useState<LanguageCode>('tr-TR');
  const [peerConnected, setPeerConnected] = useState<boolean>(false);
  const [peerCount, setPeerCount] = useState<number>(1);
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

  // Persistent VAD + MediaRecorder + SpeechRecognition fallback refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const serverSttUnavailableRef = useRef<boolean>(false);
  const fallbackRecCooldownUntilRef = useRef<number>(0);

  const isPlayingRemoteTtsRef = useRef<boolean>(false);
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

  const stopVadAndRecorder = useCallback(() => {
    if (vadIntervalRef.current) {
      clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.ondataavailable = null;
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      } catch {
        // Ignore
      }
    }
    mediaRecorderRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setIsVoiceActive(false);
    stopFallbackSpeechRecognition(true);
  }, [stopFallbackSpeechRecognition]);

  const cleanupCallResources = useCallback(() => {
    stopVadAndRecorder();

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
    isPlayingRemoteTtsRef.current = false;
    setPeerConnected(false);
    setPeerCount(1);
  }, [stopVadAndRecorder]);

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
      const entry: ConversationEntry = {
        id,
        timestamp: Date.now(),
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
          originalText,
          translatedText,
          sourceLang,
          targetLang,
          engine,
        },
      });
    },
    [sendSignal]
  );

  const sendLiveUtterance = useCallback(
    async (text: string) => {
      const clean = text.trim();
      if (!clean) return;

      const src = myLangRef.current;
      const tgt =
        peerLangRef.current === src ? (src === 'hi-IN' ? 'tr-TR' : 'hi-IN') : peerLangRef.current;
      const result = await requestTranslate(clean, src, tgt, prefsRef.current);
      emitTranslatedUtterance(clean, result.translatedText, src, tgt, result.engine);
    },
    [emitTranslatedUtterance]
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
      }
    };

    rec.onresult = (event) => {
      if (
        isPlayingRemoteTtsRef.current ||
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
      fallbackRecCooldownUntilRef.current = Date.now() + 1800;
    };

    rec.onend = () => {
      setInterimTranscript('');
      recognitionRef.current = null;
      fallbackRecCooldownUntilRef.current = Date.now() + 1400;
      flush();
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      recognitionRef.current = null;
    }
  }, [sendLiveUtterance]);

  const processRecordedVadAudio = useCallback(
    async (blob: Blob) => {
      if (blob.size < 600 || isPlayingRemoteTtsRef.current || isMutedRef.current) return;

      const src = myLangRef.current;
      const tgt =
        peerLangRef.current === src ? (src === 'hi-IN' ? 'tr-TR' : 'hi-IN') : peerLangRef.current;

      const formData = new FormData();
      formData.append('audio', blob, 'utterance.webm');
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
          transcript?: string;
          translatedText?: string;
          engine?: ConversationEntry['engine'];
        };

        if (data.ok && data.transcript?.trim()) {
          const cleanTranscript = data.transcript.trim();
          if (data.translatedText?.trim()) {
            emitTranslatedUtterance(
              cleanTranscript,
              data.translatedText.trim(),
              src,
              tgt,
              data.engine ?? 'gemini'
            );
          } else {
            await sendLiveUtterance(cleanTranscript);
          }
          return;
        }

        if (data.fallback === 'browser_speech') {
          serverSttUnavailableRef.current = true;
          startSingleFallbackSpeechTurn();
        }
      } catch {
        serverSttUnavailableRef.current = true;
        startSingleFallbackSpeechTurn();
      }
    },
    [emitTranslatedUtterance, sendLiveUtterance, startSingleFallbackSpeechTurn]
  );

  /**
   * Opens Web Audio AnalyserNode VAD on the single persistent MediaStream so
   * the mic stays open silently without Android Chrome's repeated start/stop chime.
   */
  const startPersistentVad = useCallback(
    (stream: MediaStream) => {
      stopVadAndRecorder();

      const WinAudio = window as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const AudioCtx = WinAudio.AudioContext ?? WinAudio.webkitAudioContext;
      if (!AudioCtx) return;

      const audioCtx = new AudioCtx();
      audioCtxRef.current = audioCtx;
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      const timeData = new Float32Array(analyser.fftSize);
      let consecutiveVoiceFrames = 0;
      let speechStartedAt = 0;
      let lastVoiceAt = 0;
      let activeChunks: Blob[] = [];

      const stopActiveRecorder = (discard: boolean) => {
        const rec = mediaRecorderRef.current;
        if (!rec || rec.state === 'inactive') return;
        if (discard) {
          rec.ondataavailable = null;
          rec.onstop = null;
        }
        try {
          rec.stop();
        } catch {
          // Ignore
        }
        mediaRecorderRef.current = null;
        setIsVoiceActive(false);
      };

      vadIntervalRef.current = setInterval(() => {
        const ttsSpeaking =
          isPlayingRemoteTtsRef.current ||
          (typeof window !== 'undefined' && Boolean(window.speechSynthesis?.speaking));

        // Echo guard: pause VAD while muted or while remote TTS speaks
        if (isMutedRef.current || ttsSpeaking) {
          consecutiveVoiceFrames = 0;
          stopActiveRecorder(true);
          stopFallbackSpeechRecognition(true);
          return;
        }

        analyser.getFloatTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i += 1) {
          const sample = timeData[i];
          sumSq += sample * sample;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const now = Date.now();

        if (rms >= VAD_RMS_THRESHOLD) {
          consecutiveVoiceFrames += 1;
          lastVoiceAt = now;

          if (consecutiveVoiceFrames >= 2) {
            setIsVoiceActive(true);

            if (serverSttUnavailableRef.current) {
              startSingleFallbackSpeechTurn();
            } else if (!mediaRecorderRef.current && typeof MediaRecorder !== 'undefined') {
              activeChunks = [];
              speechStartedAt = now;
              try {
                const recorder = new MediaRecorder(stream);
                recorder.ondataavailable = (ev) => {
                  if (ev.data.size > 0) activeChunks.push(ev.data);
                };
                recorder.onstop = () => {
                  const combinedBlob = new Blob(activeChunks, {
                    type: recorder.mimeType || 'audio/webm',
                  });
                  activeChunks = [];
                  void processRecordedVadAudio(combinedBlob);
                };
                mediaRecorderRef.current = recorder;
                recorder.start(250);
              } catch {
                serverSttUnavailableRef.current = true;
                startSingleFallbackSpeechTurn();
              }
            }
          }
        } else {
          consecutiveVoiceFrames = 0;
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            const silentFor = now - lastVoiceAt;
            const totalDuration = now - speechStartedAt;
            if (silentFor >= VAD_SILENCE_STOP_MS || totalDuration >= VAD_MAX_UTTERANCE_MS) {
              stopActiveRecorder(false);
            }
          } else if (now - lastVoiceAt >= VAD_SILENCE_STOP_MS) {
            setIsVoiceActive(false);
          }
        }
      }, VAD_POLL_MS);
    },
    [processRecordedVadAudio, startSingleFallbackSpeechTurn, stopFallbackSpeechRecognition, stopVadAndRecorder]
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

      if (msg.type === 'utterance' && msg.utterance) {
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
          isPlayingRemoteTtsRef.current = true;
          stopFallbackSpeechRecognition(true);
          try {
            await speakTranslatedAudio(displayTranslated, finalTarget, prefsRef.current);
          } finally {
            isPlayingRemoteTtsRef.current = false;
          }
        }
        return;
      }

      if (msg.type === 'call-end') {
        setPeerConnected(false);
        setPeerCount(1);
        setStatus('waiting');
      }
    },
    [ensurePeerConnection, sendSignal, stopFallbackSpeechRecognition]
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

      // Acquire ONE persistent microphone stream for the entire call (no Android beep loop)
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
        const channel = supabase.channel(`bhashasetu-room-${normalizedRoom}`, {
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
        const bc = new BroadcastChannel(`bhashasetu-room-${normalizedRoom}`);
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
