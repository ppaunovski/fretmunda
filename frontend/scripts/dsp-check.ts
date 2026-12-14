/**
 * Offline sanity check for the chord detector: synthesises plucked-string strums for every
 * voicing, runs them through the same spectrum → chroma → template pipeline the browser uses,
 * and reports whether the intended chord comes out on top.
 *
 *   npm run test:dsp
 *
 * Synthetic strings are much cleaner than a real guitar through a laptop mic, so passing here
 * is necessary but not sufficient; tune thresholds on real recordings too.
 */
import { VOICINGS, OPEN_STRINGS, NOTE_NAMES, QUALITIES, getVoicing, midiToFreq } from '../src/music/chords.ts';
import { detectPitch, centsBetween } from '../src/tuner/pitch.ts';
import { DETECT_TEMPLATES, beatsCompetitors, chromaFromSpectrum, scoreChroma, scoreFor } from '../src/audio/dsp.ts';

const SR = 48000;
const N = 16384;

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * wr - im[i + k + len / 2] * wi;
        const vi = re[i + k + len / 2] * wi + im[i + k + len / 2] * wr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
      }
    }
  }
}

/** Mimic AnalyserNode: Blackman window, magnitude in dB. */
function spectrumDb(signal: Float64Array): Float32Array {
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / N) + 0.08 * Math.cos((4 * Math.PI * i) / N);
    re[i] = signal[i] * w;
  }
  fft(re, im);
  const db = new Float32Array(N / 2);
  for (let k = 0; k < N / 2; k++) db[k] = 20 * Math.log10(Math.hypot(re[k], im[k]) / N + 1e-12);
  return db;
}

let seed = 1;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function strum(frets: number[], detuneCents: number, noise: number): Float64Array {
  const out = new Float64Array(N);
  frets.forEach((fret, s) => {
    if (fret < 0) return;
    const f0 = midiToFreq(OPEN_STRINGS[s] + fret) * 2 ** (detuneCents / 1200);
    const start = Math.floor(rand() * 0.02 * SR);
    const gain = 0.6 + rand() * 0.6;
    for (let h = 1; h <= 12; h++) {
      const fh = f0 * h * Math.sqrt(1 + 0.0001 * h * h); // slight string inharmonicity
      if (fh > SR / 2) break;
      const amp = (gain / h) * (0.5 + rand());
      const decay = 1.5 + h * 0.8;
      const phase = rand() * 2 * Math.PI;
      for (let i = start; i < N; i++) {
        const t = (i - start) / SR;
        out[i] += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * fh * t + phase);
      }
    }
  });
  for (let i = 0; i < N; i++) out[i] += (rand() * 2 - 1) * noise;
  return out;
}

const cases = [
  { label: 'clean', detune: 0, noise: 0.01 },
  { label: '+30c detuned', detune: 30, noise: 0.01 },
  { label: 'noisy', detune: -15, noise: 0.15 },
];

let failures = 0;
for (const c of cases) {
  console.log(`\n== ${c.label} ==`);
  for (const v of VOICINGS.filter((x) => x.level <= 2)) {
    const chroma = chromaFromSpectrum(spectrumDb(strum(v.frets, c.detune, c.noise)), SR, N);
    const scores = scoreChroma(chroma, DETECT_TEMPLATES);
    const target = scores.find((s) => s.chord.name === v.name)!;
    const ok = scores[0].chord.name === v.name;
    if (!ok) failures++;
    const top = scores.slice(0, 3).map((s) => `${s.chord.name} ${s.score.toFixed(3)}`).join(', ');
    console.log(`${ok ? 'PASS' : 'FAIL'} ${v.name.padEnd(3)} target=${target.score.toFixed(3)}  top: ${top}`);
  }
}
// Whole library, default shape, using the trainer's pass rule (beatsCompetitors).
console.log('\n== whole library (default shapes, trainer rule) ==');
const byQuality = new Map<string, string[]>();
let libraryTotal = 0;
let libraryFail = 0;
for (const q of QUALITIES) {
  for (let root = 0; root < 12; root++) {
    const name = NOTE_NAMES[root] + q.suffix;
    const v = getVoicing(name)!;
    const chroma = chromaFromSpectrum(spectrumDb(strum(v.frets, 0, 0.01)), SR, N);
    const scores = scoreChroma(chroma, DETECT_TEMPLATES);
    const top = scores[0];
    const ok = beatsCompetitors(name, scoreFor(chroma, scores, name), top);
    libraryTotal++;
    if (!ok) {
      libraryFail++;
      byQuality.set(q.suffix || 'maj', [...(byQuality.get(q.suffix || 'maj') ?? []), `${name}→${top.chord.name}`]);
    }
  }
}
for (const [q, misses] of byQuality) console.log(`  ${q.padEnd(6)} ${misses.length}/12 confused: ${misses.join(', ')}`);
console.log(`library: ${libraryTotal - libraryFail}/${libraryTotal} recognised (informational)`);

// Tuner: single plucked strings, slightly out of tune, at the analysis size the app uses.
console.log('\n== tuner (pitch detection) ==');
const TUNER_N = 4096;
let pitchFailures = 0;
let worst = 0;
for (const midi of [40, 45, 50, 55, 59, 64, 38, 36, 69, 76, 81]) {
  for (const offset of [-40, -10, 0, 12, 35]) {
    const freq = midiToFreq(midi) * 2 ** (offset / 1200);
    const buf = new Float32Array(TUNER_N);
    const start = Math.floor(0.05 * SR); // analyse 50 ms after the pluck
    for (let h = 1; h <= 10; h++) {
      const amp = (h === 1 ? 0.6 : 1) / h; // weak fundamental, like a low string through a small mic
      const phase = rand() * 2 * Math.PI;
      for (let i = 0; i < TUNER_N; i++) {
        const t = (i + start) / SR;
        buf[i] += amp * Math.exp(-(1 + h) * t) * Math.sin(2 * Math.PI * freq * h * Math.sqrt(1 + 0.00005 * h * h) * t + phase);
      }
    }
    for (let i = 0; i < TUNER_N; i++) buf[i] += (rand() * 2 - 1) * 0.01;
    const p = detectPitch(buf, SR);
    const err = p ? Math.abs(centsBetween(p.freq, freq)) : Infinity;
    worst = Math.max(worst, err);
    if (err > 3) {
      pitchFailures++;
      console.log(`FAIL midi ${midi} ${offset >= 0 ? '+' : ''}${offset}c: got ${p ? p.freq.toFixed(2) : 'none'} Hz, want ${freq.toFixed(2)} (${err.toFixed(1)}c off)`);
    }
  }
}
console.log(`tuner: worst error ${worst.toFixed(2)} cents, ${pitchFailures} case(s) over 3 cents`);
failures += pitchFailures;

console.log(`\n${failures} failure(s) in core open chords + tuner`);
process.exit(failures ? 1 : 0);
