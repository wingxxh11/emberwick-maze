// audio.js — small synthesized sounds, no audio files: a soft step, the
// key chime, the flare whoomph, the catch sting and the gate opening.
// The context starts on the first input, as browsers require.

let context = null;
let muted = false;

export function setMuted(value) {
  muted = value;
}

export function isMuted() {
  return muted;
}

function ensureContext() {
  if (context) return context;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  context = new AudioCtor();
  return context;
}

function tone(freqFrom, freqTo, seconds, type, volume, delay = 0) {
  if (muted) return;
  const ctx = ensureContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') ctx.resume();
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqFrom, start);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqTo), start + seconds);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + seconds + 0.02);
}

export function playStep() {
  tone(190, 150, 0.05, 'triangle', 0.03);
}

export function playShard() {
  tone(1180, 1560, 0.09, 'sine', 0.06);
}

export function playKey() {
  tone(880, 880, 0.12, 'sine', 0.09);
  tone(1318, 1318, 0.18, 'sine', 0.09, 0.09);
}

export function playFlare() {
  tone(240, 980, 0.28, 'sawtooth', 0.05);
  tone(1200, 1800, 0.2, 'sine', 0.05, 0.05);
}

export function playCatch() {
  tone(320, 70, 0.4, 'sawtooth', 0.12);
  tone(160, 55, 0.45, 'square', 0.07, 0.03);
}

export function playGateOpen() {
  tone(523, 523, 0.16, 'triangle', 0.1);
  tone(659, 659, 0.16, 'triangle', 0.1, 0.12);
  tone(784, 1046, 0.3, 'triangle', 0.11, 0.24);
}

export function playLevelClear() {
  const notes = [523, 659, 784, 1046, 1318];
  notes.forEach((freq, i) => tone(freq, freq, 0.22, 'triangle', 0.1, i * 0.11));
}

export function playGameOver() {
  const notes = [392, 330, 262, 196];
  notes.forEach((freq, i) => tone(freq, freq * 0.94, 0.3, 'triangle', 0.1, i * 0.16));
}
