export interface VadController {
  stop: () => void;
}

export interface ManualCaptureController {
  stopAndFlush: () => void;
  cancel: () => void;
}

interface BandpassPipeline {
  audioCtx: AudioContext;
  analyser: AnalyserNode;
  recordStream: MediaStream;
  cleanup: () => void;
}

const VAD_POLL_MS = 50;
const DEFAULT_SILENCE_STOP_MS = 600;
const DEFAULT_MAX_UTTERANCE_MS = 6000;
const LOW_BITRATE_BPS = 16000;

export function pickLowBitrateRecorderOptions(): MediaRecorderOptions {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { audioBitsPerSecond: LOW_BITRATE_BPS };
  }

  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  for (const mimeType of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return { mimeType, audioBitsPerSecond: LOW_BITRATE_BPS };
    }
  }
  return { audioBitsPerSecond: LOW_BITRATE_BPS };
}

/**
 * Builds a Web Audio 300Hz-3400Hz vocal bandpass pipeline using BiquadFilterNodes
 * to isolate human speech from background machinery, engine, and wind noise.
 */
function createBandpassPipeline(stream: MediaStream): BandpassPipeline | null {
  const WinAudio = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = WinAudio.AudioContext ?? WinAudio.webkitAudioContext;
  if (!AudioCtx) return null;

  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }

  const source = audioCtx.createMediaStreamSource(stream);

  const highpass = audioCtx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 300;
  highpass.Q.value = 0.707;

  const lowpass = audioCtx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = 3400;
  lowpass.Q.value = 0.707;

  const bandpass = audioCtx.createBiquadFilter();
  bandpass.type = 'bandpass';
  bandpass.frequency.value = 1350;
  bandpass.Q.value = 0.45;

  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 1024;

  source.connect(highpass);
  highpass.connect(lowpass);
  lowpass.connect(bandpass);
  bandpass.connect(analyser);

  let recordStream = stream;
  if (typeof audioCtx.createMediaStreamDestination === 'function') {
    const dest = audioCtx.createMediaStreamDestination();
    bandpass.connect(dest);
    if (dest.stream.getAudioTracks().length > 0) {
      recordStream = dest.stream;
    }
  }

  return {
    audioCtx,
    analyser,
    recordStream,
    cleanup: () => {
      try {
        source.disconnect();
        highpass.disconnect();
        lowpass.disconnect();
        bandpass.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      void audioCtx.close().catch(() => undefined);
    },
  };
}

function computeRms(analyser: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  analyser.getFloatTimeDomainData(buffer);
  let sumSq = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = buffer[i];
    sumSq += sample * sample;
  }
  return Math.sqrt(sumSq / buffer.length);
}

interface StartVadOptions {
  stream: MediaStream;
  shouldPause: () => boolean;
  onVoiceActivity: (active: boolean) => void;
  onAudioLevel?: (level0to1: number) => void;
  onUtteranceRecorded: (blob: Blob) => void;
  silenceStopMs?: number;
  maxUtteranceMs?: number;
}

export function startVadRecorder({
  stream,
  shouldPause,
  onVoiceActivity,
  onAudioLevel,
  onUtteranceRecorded,
  silenceStopMs = DEFAULT_SILENCE_STOP_MS,
  maxUtteranceMs = DEFAULT_MAX_UTTERANCE_MS,
}: StartVadOptions): VadController {
  const pipeline = createBandpassPipeline(stream);
  if (!pipeline) {
    return { stop: () => undefined };
  }

  const timeData = new Float32Array(pipeline.analyser.fftSize);
  const recorderOptions = pickLowBitrateRecorderOptions();
  let activeRecorder: MediaRecorder | null = null;
  let activeChunks: Blob[] = [];
  let consecutiveVoiceFrames = 0;
  let speechStartedAt = 0;
  let lastVoiceAt = 0;
  let wasVoiceActive = false;
  let noiseFloor = 0.012;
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
      const recorder = new MediaRecorder(pipeline.recordStream, recorderOptions);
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
      // Recorder unsupported
    }
  };

  const intervalId = setInterval(() => {
    if (stopped) return;

    if (shouldPause()) {
      consecutiveVoiceFrames = 0;
      stopRecorder(true);
      onAudioLevel?.(0);
      return;
    }

    const rms = computeRms(pipeline.analyser, timeData);
    const adaptiveThreshold = Math.min(0.13, Math.max(0.02, noiseFloor * 2.25));
    const normalizedLevel = Math.min(1, rms / Math.max(0.08, adaptiveThreshold * 2.5));
    onAudioLevel?.(normalizedLevel);

    const now = Date.now();

    if (rms >= adaptiveThreshold) {
      consecutiveVoiceFrames += 1;
      lastVoiceAt = now;

      if (consecutiveVoiceFrames >= 2) {
        setVoiceActive(true);
        if (!activeRecorder) {
          startRecorder(now);
        } else if (now - speechStartedAt >= maxUtteranceMs) {
          stopRecorder(false);
          startRecorder(now);
          setVoiceActive(true);
        }
      }
    } else {
      noiseFloor = noiseFloor * 0.92 + rms * 0.08;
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
      onAudioLevel?.(0);
      pipeline.cleanup();
    },
  };
}

interface ManualCaptureOptions {
  stream: MediaStream;
  onAudioLevel: (level0to1: number) => void;
  onRecorded: (blob: Blob) => void;
  silenceStopMs?: number;
  maxDurationMs?: number;
}

/**
 * Single-turn noise-filtered capture for Face-to-Face dedicated buttons.
 * Auto-flushes on pause after speech OR at maxDurationMs OR on manual stopAndFlush().
 */
export function startManualFilteredCapture({
  stream,
  onAudioLevel,
  onRecorded,
  silenceStopMs = 750,
  maxDurationMs = 6000,
}: ManualCaptureOptions): ManualCaptureController {
  const pipeline = createBandpassPipeline(stream);
  const recorderOptions = pickLowBitrateRecorderOptions();
  const targetStream = pipeline?.recordStream ?? stream;

  let finished = false;
  let chunks: Blob[] = [];
  let recorder: MediaRecorder | null = null;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let maxTimer: ReturnType<typeof setTimeout> | null = null;

  const cleanup = () => {
    if (intervalId) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (maxTimer) {
      clearTimeout(maxTimer);
      maxTimer = null;
    }
    onAudioLevel(0);
    pipeline?.cleanup();
  };

  const finalize = (discard: boolean) => {
    if (finished) return;
    finished = true;

    if (recorder && recorder.state !== 'inactive') {
      if (discard) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
      }
      try {
        recorder.stop();
      } catch {
        cleanup();
      }
    } else {
      cleanup();
    }
  };

  if (typeof MediaRecorder !== 'undefined') {
    try {
      recorder = new MediaRecorder(targetStream, recorderOptions);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunks, {
          type: recorder?.mimeType || recorderOptions.mimeType || 'audio/webm',
        });
        chunks = [];
        cleanup();
        onRecorded(blob);
      };
      recorder.start(200);
    } catch {
      cleanup();
    }
  }

  if (pipeline) {
    const timeData = new Float32Array(pipeline.analyser.fftSize);
    let noiseFloor = 0.014;
    let heardSpeech = false;
    let lastSpeechAt = Date.now();
    const startedAt = Date.now();

    intervalId = setInterval(() => {
      if (finished) return;
      const rms = computeRms(pipeline.analyser, timeData);
      const threshold = Math.min(0.12, Math.max(0.02, noiseFloor * 2.1));
      const level = Math.min(1, rms / Math.max(0.07, threshold * 2.2));
      onAudioLevel(level);

      const now = Date.now();
      if (rms >= threshold) {
        if (now - startedAt > 180) {
          heardSpeech = true;
          lastSpeechAt = now;
        }
      } else {
        noiseFloor = noiseFloor * 0.9 + rms * 0.1;
        if (heardSpeech && now - lastSpeechAt >= silenceStopMs) {
          finalize(false);
        }
      }
    }, VAD_POLL_MS);
  }

  maxTimer = setTimeout(() => finalize(false), maxDurationMs);

  return {
    stopAndFlush: () => finalize(false),
    cancel: () => finalize(true),
  };
}
