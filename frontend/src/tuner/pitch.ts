/**
 * Monophonic pitch detection with the McLeod Pitch Method (normalised square difference
 * function). It handles the strong harmonics of a guitar string well and rarely jumps an
 * octave, which is what a tuner needs.
 */

export interface Pitch {
  freq: number;
  /** 0..1: how periodic the signal is. Noise and strums of several strings score low. */
  clarity: number;
}

/** Pick the first NSDF peak at least this fraction of the highest one (avoids octave-down errors). */
const PEAK_THRESHOLD = 0.9;

export function detectPitch(buf: Float32Array, sampleRate: number, minFreq = 60, maxFreq = 1100): Pitch | null {
  const n = buf.length;
  const maxTau = Math.min(Math.floor(sampleRate / minFreq), Math.floor(n / 2));
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));

  // nsdf(τ) = 2·Σ x[i]x[i+τ] / Σ (x[i]² + x[i+τ]²); the denominator is updated incrementally.
  const nsdf = new Float32Array(maxTau + 2);
  let m = 0;
  for (let i = 0; i < n; i++) m += 2 * buf[i] * buf[i];
  for (let tau = 0; tau <= maxTau + 1; tau++) {
    let acf = 0;
    for (let i = 0; i < n - tau; i++) acf += buf[i] * buf[i + tau];
    nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
    m -= buf[n - tau - 1] ** 2 + buf[tau] ** 2;
  }

  // Key maxima: the highest point of each positive lobe after the first zero crossing.
  const peaks: number[] = [];
  let tau = 1;
  while (tau <= maxTau && nsdf[tau] > 0) tau++;
  while (tau <= maxTau) {
    while (tau <= maxTau && nsdf[tau] <= 0) tau++;
    let best = -1;
    while (tau <= maxTau && nsdf[tau] > 0) {
      if (best < 0 || nsdf[tau] > nsdf[best]) best = tau;
      tau++;
    }
    if (best > 0 && best < maxTau) peaks.push(best);
  }
  const candidates = peaks.filter((t) => t >= minTau);
  if (!candidates.length) return null;

  const highest = Math.max(...candidates.map((t) => nsdf[t]));
  const chosen = candidates.find((t) => nsdf[t] >= PEAK_THRESHOLD * highest)!;

  // Parabolic interpolation around the peak for sub-sample precision.
  const a = nsdf[chosen - 1];
  const b = nsdf[chosen];
  const c = nsdf[chosen + 1];
  const denom = a - 2 * b + c;
  const shift = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  const clarity = denom !== 0 ? b - 0.25 * (a - c) * shift : b;
  return { freq: sampleRate / (chosen + shift), clarity: Math.min(1, clarity) };
}

/** Cents from `ref` to `freq` (positive = sharp). */
export function centsBetween(freq: number, ref: number): number {
  return 1200 * Math.log2(freq / ref);
}

export function midiToFreqWithA4(midi: number, a4: number): number {
  return a4 * 2 ** ((midi - 69) / 12);
}

export function freqToMidi(freq: number, a4: number): number {
  return 69 + 12 * Math.log2(freq / a4);
}
