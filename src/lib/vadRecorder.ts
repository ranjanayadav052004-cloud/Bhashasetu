export interface VadController {
  stop: () => void;
}

interface StartVadOptions {
  stream: MediaStream;
  shouldPause: () => boolean;
  isServerSttUnavailable: () => boolean;
  onVoiceActivity: (active: boolean) => void;
  onUtteranceRecorded: (blob: Blob) => void;
  onFallbackSpeechStart: () => void;
  onFallbackSpeechPause: () => void;
}

const VAD_RMS_THRESHOLD = 0.025;
const VAD_POLL_MS = 80;
const VAD_SILENCE_STOP_MS = 1050;
const VAD_MAX_UTTERANCE_MS = 10000;

export function startVadRecorder({
  stream,
  shouldPause,
  isServerSttUnavailable,
  onVoiceActivity,
  onUtteranceRecorded,
  onFallbackSpeechStart,
  onFallbackSpeechPause,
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
  let activeRecorder: MediaRecorder | null = null;
  let activeChunks: Blob[] = [];
  let consecutiveVoiceFrames = 0;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;
  let stopped = false;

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
    onVoiceActivity(false);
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
        onVoiceActivity(true);

        if (isServerSttUnavailable()) {
          onFallbackSpeechStart();
        } else if (!activeRecorder && typeof MediaRecorder !== 'undefined') {
          activeChunks = [];
          speechStartedAt = now;
          try {
            const recorder = new MediaRecorder(stream);
            recorder.ondataavailable = (ev) => {
              if (ev.data.size > 0) activeChunks.push(ev.data);
            };
            recorder.onstop = () => {
              if (stopped) return;
              const blob = new Blob(activeChunks, {
                type: recorder.mimeType || 'audio/webm',
              });
              activeChunks = [];
              onUtteranceRecorded(blob);
            };
            activeRecorder = recorder;
            recorder.start(250);
          } catch {
            onFallbackSpeechStart();
          }
        }
      }
    } else {
      consecutiveVoiceFrames = 0;
      if (activeRecorder && activeRecorder.state === 'recording') {
        if (
          now - lastVoiceAt >= VAD_SILENCE_STOP_MS ||
          now - speechStartedAt >= VAD_MAX_UTTERANCE_MS
        ) {
          stopRecorder(false);
        }
      } else if (now - lastVoiceAt >= VAD_SILENCE_STOP_MS) {
        onVoiceActivity(false);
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
