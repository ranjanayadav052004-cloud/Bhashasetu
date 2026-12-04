export interface VadController {
  stop: () => void;
}

interface StartVadOptions {
  stream: MediaStream;
  shouldPause: () => boolean;
  isServerSttUnavailable?: () => boolean;
  onVoiceActivity: (active: boolean) => void;
  onUtteranceRecorded: (blob: Blob) => void;
  onFallbackSpeechStart?: () => void;
  onFallbackSpeechPause?: () => void;
  silenceStopMs?: number;
  maxUtteranceMs?: number;
}

const VAD_RMS_THRESHOLD = 0.022;
const VAD_POLL_MS = 50;
const DEFAULT_SILENCE_STOP_MS = 450;
const DEFAULT_MAX_UTTERANCE_MS = 3500;
const LOW_BITRATE_BPS = 16000;

export function pickLowBitrateRecorderOptions(): MediaRecorderOptions {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { audioBitsPerSecond: LOW_BITRATE_BPS };
  }

  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
  ];

  for (const mimeType of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return { mimeType, audioBitsPerSecond: LOW_BITRATE_BPS };
    }
  }
  return { audioBitsPerSecond: LOW_BITRATE_BPS };
}

export function startVadRecorder({
  stream,
  shouldPause,
  isServerSttUnavailable = () => false,
  onVoiceActivity,
  onUtteranceRecorded,
  onFallbackSpeechStart = () => undefined,
  onFallbackSpeechPause = () => undefined,
  silenceStopMs = DEFAULT_SILENCE_STOP_MS,
  maxUtteranceMs = DEFAULT_MAX_UTTERANCE_MS,
}: StartVadOptions): VadController {
  const WinAudio = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = WinAudio.AudioContext ?? WinAudio.webkitAudioContext;
  if (!AudioCtx) {
    return { stop: () => undefined };
  }

  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;
  source.connect(analyser);

  const timeData = new Float32Array(analyser.fftSize);
  const recorderOptions = pickLowBitrateRecorderOptions();
  let activeRecorder: MediaRecorder | null = null;
  let activeChunks: Blob[] = [];
  let consecutiveVoiceFrames = 0;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;
  let wasVoiceActive = false;
  let stopped = false;

  const setVoiceActive = (next: boolean) => {
    if (wasVoiceActive !== next) {
      wasVoiceActive = next;
      onVoiceActivity(next);
    }
  };

  const stopRecorder = (discard: boolean) => {
    const rec = activeRecorder;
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
    activeRecorder = null;
    setVoiceActive(false);
  };

  const startRecorder = (now: number) => {
    if (activeRecorder || typeof MediaRecorder === 'undefined') return;
    activeChunks = [];
    speechStartedAt = now;
    try {
      const recorder = new MediaRecorder(stream, recorderOptions);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) activeChunks.push(ev.data);
      };
      recorder.onstop = () => {
        if (stopped) return;
        const blob = new Blob(activeChunks, {
          type: recorder.mimeType || recorderOptions.mimeType || 'audio/webm',
        });
        activeChunks = [];
        onUtteranceRecorded(blob);
      };
      activeRecorder = recorder;
      recorder.start(200);
    } catch {
      onFallbackSpeechStart();
    }
  };

  const intervalId = setInterval(() => {
    if (stopped) return;

    if (shouldPause()) {
      consecutiveVoiceFrames = 0;
      stopRecorder(true);
      onFallbackSpeechPause();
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
        setVoiceActive(true);

        if (isServerSttUnavailable()) {
          onFallbackSpeechStart();
        } else if (!activeRecorder) {
          startRecorder(now);
        } else if (now - speechStartedAt >= maxUtteranceMs) {
          // Rolling 3.5s phrase cap: flush phrase immediately and continue seamlessly
          stopRecorder(false);
          startRecorder(now);
          setVoiceActive(true);
        }
      }
    } else {
      consecutiveVoiceFrames = 0;
      if (activeRecorder && activeRecorder.state === 'recording') {
        if (
          now - lastVoiceAt >= silenceStopMs ||
          now - speechStartedAt >= maxUtteranceMs
        ) {
          stopRecorder(false);
        }
      } else if (now - lastVoiceAt >= silenceStopMs) {
        setVoiceActive(false);
      }
    }
  }, VAD_POLL_MS);

  return {
    stop: () => {
      stopped = true;
      clearInterval(intervalId);
      stopRecorder(true);
      void audioCtx.close().catch(() => undefined);
    },
  };
}
