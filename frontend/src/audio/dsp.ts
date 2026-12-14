import { TEMPLATES, TEMPLATE_BY_NAME, chordContains, normalize, type ChordTemplate } from '../music/chords.ts';

/** Lowest guitar note is E2 (82 Hz); the top of the useful harmonic range is ~1.6 kHz. */
const MIN_FREQ = 70;
const MAX_FREQ = 1600;
/** Spectral peaks quieter than this (dB below the loudest peak) are treated as noise. */
const PEAK_RANGE_DB = 30;

export function rms(buf: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  return Math.sqrt(sum / buf.length);
}

/**
 * Fold a dB magnitude spectrum (as returned by AnalyserNode.getFloatFrequencyData)
 * into a 12-bin pitch-class profile. Only local spectral peaks count, and each peak's
 * frequency is refined with parabolic interpolation so low notes land in the right bin
 * even though the FFT bins are only a few Hz apart.
 */
export function chromaFromSpectrum(db: Float32Array, sampleRate: number, fftSize: number): Float32Array {
  const chroma = new Float32Array(12);
  const binHz = sampleRate / fftSize;
  const kMin = Math.max(2, Math.floor(MIN_FREQ / binHz));
  const kMax = Math.min(db.length - 2, Math.ceil(MAX_FREQ / binHz));

  let maxDb = -Infinity;
  for (let k = kMin; k <= kMax; k++) if (db[k] > maxDb) maxDb = db[k];
  if (!Number.isFinite(maxDb)) return chroma;
  const floor = maxDb - PEAK_RANGE_DB;

  for (let k = kMin; k <= kMax; k++) {
    const a = db[k - 1];
    const b = db[k];
    const c = db[k + 1];
    if (b < floor || b <= a || b < c) continue;
    const denom = a - 2 * b + c;
    const p = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
    const freq = (k + p) * binHz;
    const midi = 69 + 12 * Math.log2(freq / 440);
    const pc = ((Math.round(midi) % 12) + 12) % 12;
    chroma[pc] += 10 ** ((b - maxDb) / 20);
  }
  return normalize(chroma);
}

export interface ChordScore {
  chord: ChordTemplate;
  /** Cosine similarity between the heard chroma and the chord template, 0..1. */
  score: number;
}

export function scoreChroma(chroma: Float32Array, candidates: ChordTemplate[] = TEMPLATES): ChordScore[] {
  const scores = candidates.map((chord) => {
    let dot = 0;
    for (let i = 0; i < 12; i++) dot += chroma[i] * chord.template[i];
    return { chord, score: dot };
  });
  return scores.sort((x, y) => y.score - x.score);
}

/**
 * Chords offered as "what I hear". Power chords (root + fifth) are left out: a strummed triad's
 * third is quieter than its root and fifth, so the sparse power-chord template would win too often.
 */
export const DETECT_TEMPLATES = TEMPLATES.filter((t) => t.suffix !== '5');

/** The target may trail the top guess by this much and still count. */
export const MATCH_MARGIN = 0.02;

/** Similarity of the heard chroma to a specific chord, even one not in DETECT_TEMPLATES. */
export function scoreFor(chroma: Float32Array, scores: ChordScore[], name: string): number {
  const found = scores.find((s) => s.chord.name === name);
  if (found) return found.score;
  const t = TEMPLATE_BY_NAME.get(name);
  if (!t) return 0;
  let dot = 0;
  for (let i = 0; i < 12; i++) dot += chroma[i] * t.template[i];
  return dot;
}

/**
 * Does the target hold its own against the best guess? Yes if it's (nearly) the top match, or if the
 * top match's notes are all inside the target (hearing Am while C6 is asked for is fine: C6 = Am + C).
 */
export function beatsCompetitors(target: string, targetScore: number, best: ChordScore | null): boolean {
  if (!best) return true;
  return targetScore >= best.score - MATCH_MARGIN || chordContains(target, best.chord.name);
}
