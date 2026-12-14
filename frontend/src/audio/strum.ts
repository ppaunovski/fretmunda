import { OPEN_STRINGS, midiToFreq } from '../music/chords.ts';

/**
 * Plays a chord shape with a Karplus–Strong plucked-string synth: a burst of noise fed through
 * a short delay line with a low-pass in the loop rings like a string. Strings are strummed
 * low to high, a few tens of milliseconds apart.
 */
let ctx: AudioContext | null = null;
const buffers = new Map<number, { buffer: AudioBuffer; freq: number }>();

const DURATION = 2.5;
const STRUM_GAP = 0.035;

/** A plucked-string recording of `midi` and the exact frequency it actually rings at. */
function pluckBuffer(context: AudioContext, midi: number): { buffer: AudioBuffer; freq: number } {
  const cached = buffers.get(midi);
  if (cached) return cached;
  const sr = context.sampleRate;
  const length = Math.floor(sr * DURATION);
  const buffer = context.createBuffer(1, length, sr);
  const out = buffer.getChannelData(0);
  // The two-point average in the loop adds half a sample of delay, so the loop rings at sr / (n + 0.5).
  const period = sr / midiToFreq(midi);
  const n = Math.max(2, Math.round(period - 0.5));
  const line = new Float32Array(n);
  for (let i = 0; i < n; i++) line[i] = Math.random() * 2 - 1;
  // Higher notes decay faster on a real guitar.
  const damping = 0.996 - (midi - 40) * 0.00004;
  let idx = 0;
  let prev = 0;
  for (let i = 0; i < length; i++) {
    const cur = line[idx];
    out[i] = cur;
    line[idx] = damping * 0.5 * (cur + prev);
    prev = cur;
    idx = (idx + 1) % n;
  }
  const result = { buffer, freq: sr / (n + 0.5) };
  buffers.set(midi, result);
  return result;
}

/** Source node playing `midi` at exactly the right pitch (the delay line is whole samples only). */
function noteSource(context: AudioContext, midi: number, a4 = 440): AudioBufferSourceNode {
  const { buffer, freq } = pluckBuffer(context, midi);
  const src = context.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = (440 * 2 ** ((midi - 69) / 12) * (a4 / 440)) / freq;
  return src;
}

export function strumChord(frets: number[], direction: 'down' | 'up' = 'down'): void {
  ctx ??= new AudioContext();
  void ctx.resume();
  const master = ctx.createGain();
  master.gain.value = 0.22;
  master.connect(ctx.destination);
  const order = frets.map((f, s) => ({ f, s })).filter((x) => x.f >= 0);
  if (direction === 'up') order.reverse();
  const t0 = ctx.currentTime + 0.02;
  order.forEach(({ f, s }, i) => {
    const src = noteSource(ctx!, OPEN_STRINGS[s] + f);
    src.connect(master);
    src.start(t0 + i * STRUM_GAP);
  });
}

/** Play one plucked note, e.g. a tuner reference tone. */
export function playNote(midi: number, a4 = 440): void {
  ctx ??= new AudioContext();
  void ctx.resume();
  const gain = ctx.createGain();
  gain.gain.value = 0.35;
  gain.connect(ctx.destination);
  const src = noteSource(ctx, midi, a4);
  src.connect(gain);
  src.start();
}
