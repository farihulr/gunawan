export type VoiceDestination = 'suster' | 'dokter' | 'apotek';

export interface VoiceCallTarget {
  queueNumber: number;
  patientName: string;
  village: string;
  destination?: VoiceDestination;
}

export interface VoiceCallStatus {
  isSpeaking: boolean;
  currentRepeat: number;
  totalRepeats: number;
  patientName: string;
  queueNumber: number;
  errorMessage?: string;
}

const TOTAL_REPEATS = 3;
const REPEAT_GAP_MS = 650;
const START_WATCHDOG_MS = 2600;
const UTTERANCE_FALLBACK_TIMEOUT_MS = 14000;

let activeCallToken = 0;
let activeGapTimer: number | null = null;
let activeStartWatchdogTimer: number | null = null;
let activeWatchdogTimer: number | null = null;
let sharedAudioCtx: AudioContext | null = null;
// Retained at module scope to prevent Chromium from garbage-collecting utterances mid-speech
let activeUtterance: SpeechSynthesisUtterance | null = null;
let voicesWarmupRegistered = false;

function clearTimers(): void {
  if (activeGapTimer !== null) {
    window.clearTimeout(activeGapTimer);
    activeGapTimer = null;
  }
  if (activeStartWatchdogTimer !== null) {
    window.clearTimeout(activeStartWatchdogTimer);
    activeStartWatchdogTimer = null;
  }
  if (activeWatchdogTimer !== null) {
    window.clearTimeout(activeWatchdogTimer);
    activeWatchdogTimer = null;
  }
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

function ensureVoicesWarmedUp(): void {
  if (voicesWarmupRegistered || !isSpeechSynthesisSupported()) return;
  voicesWarmupRegistered = true;
  try {
    window.speechSynthesis.getVoices();
    if ('addEventListener' in window.speechSynthesis) {
      window.speechSynthesis.addEventListener('voiceschanged', () => {
        window.speechSynthesis.getVoices();
      });
    }
  } catch {
    // Ignore voices warmup errors
  }
}

function getOrCreateAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Call synchronously inside click handler before any async work.
 * Pass `primeSpeech = true` only when speech will start AFTER an `await` (e.g. Firestore write),
 * and `false` when `announcePatient3x` runs synchronously right on the next line.
 */
export function unlockClinicAudio(primeSpeech = false): void {
  if (typeof window === 'undefined') return;
  ensureVoicesWarmedUp();

  const ctx = getOrCreateAudioCtx();
  if (ctx && ctx.state !== 'running') {
    void ctx.resume().catch(() => {});
  }

  if (isSpeechSynthesisSupported()) {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      if (primeSpeech && !window.speechSynthesis.speaking && !window.speechSynthesis.pending) {
        const primer = new SpeechSynthesisUtterance(' ');
        primer.volume = 0;
        primer.rate = 10;
        window.speechSynthesis.speak(primer);
      }
    } catch {
      // Ignore speech warmup errors
    }
  }
}

function scheduleClinicChime(): void {
  const ctx = getOrCreateAudioCtx();
  if (!ctx) return;

  const playNotes = () => {
    try {
      const now = ctx.currentTime + 0.02;
      const notes = [
        { freq: 587.33, start: 0, duration: 0.18 }, // D5
        { freq: 880.0, start: 0.14, duration: 0.28 }, // A5
      ];

      for (const note of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(note.freq, now + note.start);
        gain.gain.setValueAtTime(0.001, now + note.start);
        gain.gain.exponentialRampToValueAtTime(0.28, now + note.start + 0.025);
        gain.gain.exponentialRampToValueAtTime(0.001, now + note.start + note.duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + note.start);
        osc.stop(now + note.start + note.duration + 0.02);
      }
    } catch {
      // Ignore oscillator playback errors
    }
  };

  if (ctx.state !== 'running') {
    void ctx.resume().then(playNotes).catch(() => {});
  } else {
    playNotes();
  }
}

function pickIndonesianVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  // Prefer local/offline Indonesian voice first (more reliable inside iframes), then any id-ID voice
  const localExact = voices.find((v) => v.localService && v.lang.toLowerCase() === 'id-id');
  if (localExact) return localExact;

  const exactId = voices.find((v) => v.lang.toLowerCase() === 'id-id');
  if (exactId) return exactId;

  const prefixId = voices.find((v) => v.lang.toLowerCase().startsWith('id'));
  if (prefixId) return prefixId;

  const namedId = voices.find((v) => v.name.toLowerCase().includes('indonesia'));
  return namedId ?? null;
}

export function stopVoiceAnnouncement(
  onStatusChange?: (status: VoiceCallStatus | null) => void
): void {
  activeCallToken += 1;
  clearTimers();
  activeUtterance = null;
  if (isSpeechSynthesisSupported()) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore synthesis cancel errors
    }
  }
  onStatusChange?.(null);
}

/**
 * Announces the called patient aloud 3 times sequentially in Indonesian.
 */
export function announcePatient3x(
  target: VoiceCallTarget,
  onStatusChange?: (status: VoiceCallStatus | null) => void
): void {
  const wasSpeaking =
    isSpeechSynthesisSupported() &&
    (window.speechSynthesis.speaking || window.speechSynthesis.pending);

  stopVoiceAnnouncement(onStatusChange);
  ensureVoicesWarmedUp();

  const token = ++activeCallToken;
  scheduleClinicChime();

  if (!isSpeechSynthesisSupported()) {
    onStatusChange?.({
      isSpeaking: false,
      currentRepeat: 0,
      totalRepeats: TOTAL_REPEATS,
      patientName: target.patientName,
      queueNumber: target.queueNumber,
      errorMessage: 'Browser ini tidak mendukung suara otomatis (Text-to-Speech).',
    });
    return;
  }

  const destinationSuffix =
    target.destination === 'suster'
      ? ', silakan masuk ke ruangan cek suster.'
      : target.destination === 'dokter'
        ? ', silakan masuk ke ruangan dokter.'
        : target.destination === 'apotek'
          ? ', silakan menuju loket pengambilan obat.'
          : '.';

  const spokenText = `Pasien dengan antrian nomor ${target.queueNumber}, ${target.patientName}, Desa ${target.village}${destinationSuffix}`;

  const emitVoiceUnavailableError = (round: number) => {
    activeUtterance = null;
    onStatusChange?.({
      isSpeaking: false,
      currentRepeat: round,
      totalRepeats: TOTAL_REPEATS,
      patientName: target.patientName,
      queueNumber: target.queueNumber,
      errorMessage:
        'Suara ucapan otomatis tidak merespons di browser/perangkat ini. Pastikan volume speaker aktif dan fitur suara browser (Text-to-Speech) tersedia.',
    });
  };

  const speakRound = (round: number, fallbackMode: 'id' | 'default' = 'id') => {
    if (token !== activeCallToken) return;

    onStatusChange?.({
      isSpeaking: true,
      currentRepeat: round,
      totalRepeats: TOTAL_REPEATS,
      patientName: target.patientName,
      queueNumber: target.queueNumber,
    });

    const utterance = new SpeechSynthesisUtterance(spokenText);
    activeUtterance = utterance;
    utterance.rate = 0.94;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    if (fallbackMode === 'id') {
      utterance.lang = 'id-ID';
      const preferredVoice = pickIndonesianVoice();
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }
    }

    let settled = false;
    let didStart = false;
    let startedAt = 0;

    const handleRoundFinished = () => {
      if (settled || token !== activeCallToken) return;
      settled = true;
      clearTimers();

      if (round < TOTAL_REPEATS) {
        activeGapTimer = window.setTimeout(() => {
          speakRound(round + 1, fallbackMode);
        }, REPEAT_GAP_MS);
      } else {
        activeUtterance = null;
        onStatusChange?.(null);
      }
    };

    const retryDefaultOrFail = () => {
      if (settled || token !== activeCallToken) return;
      settled = true;
      clearTimers();

      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
        }
      } catch {
        // Ignore cancel errors
      }

      if (fallbackMode === 'id') {
        activeGapTimer = window.setTimeout(() => {
          speakRound(round, 'default');
        }, 120);
      } else {
        emitVoiceUnavailableError(round);
      }
    };

    utterance.onstart = () => {
      if (settled || token !== activeCallToken) return;
      didStart = true;
      startedAt = Date.now();
      if (activeStartWatchdogTimer !== null) {
        window.clearTimeout(activeStartWatchdogTimer);
        activeStartWatchdogTimer = null;
      }
    };

    utterance.onend = () => {
      if (settled || token !== activeCallToken) return;
      const elapsed = didStart ? Date.now() - startedAt : 0;
      // Detect silent instant abort where browser fires onend without speaking
      if (!didStart || elapsed < 120) {
        retryDefaultOrFail();
        return;
      }
      handleRoundFinished();
    };

    utterance.onerror = (event) => {
      if (settled || token !== activeCallToken) return;
      const errCode = event?.error || '';

      if (errCode === 'interrupted' || errCode === 'canceled') {
        return;
      }

      if (errCode === 'not-allowed') {
        settled = true;
        clearTimers();
        activeUtterance = null;
        onStatusChange?.({
          isSpeaking: false,
          currentRepeat: round,
          totalRepeats: TOTAL_REPEATS,
          patientName: target.patientName,
          queueNumber: target.queueNumber,
          errorMessage:
            'Browser memblokir suara otomatis. Pastikan izin suara/speaker perangkat aktif lalu klik Panggil 3x lagi.',
        });
        return;
      }

      if (fallbackMode === 'id') {
        retryDefaultOrFail();
        return;
      }

      emitVoiceUnavailableError(round);
    };

    // Detect hung speechSynthesis engine when onstart never fires
    activeStartWatchdogTimer = window.setTimeout(() => {
      if (!settled && !didStart && token === activeCallToken) {
        retryDefaultOrFail();
      }
    }, START_WATCHDOG_MS);

    activeWatchdogTimer = window.setTimeout(handleRoundFinished, UTTERANCE_FALLBACK_TIMEOUT_MS);

    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utterance);
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {
      retryDefaultOrFail();
    }
  };

  if (wasSpeaking) {
    // Brief gap only if cancel() just interrupted an active utterance
    activeGapTimer = window.setTimeout(() => {
      speakRound(1);
    }, 150);
  } else {
    // Call synchronously inside click gesture when idle so browser never blocks audio/speech
    speakRound(1);
  }
}
