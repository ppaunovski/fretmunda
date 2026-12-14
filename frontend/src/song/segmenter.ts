import { scoreChroma } from '../audio/dsp.ts';
import { NOTE_NAMES, TEMPLATES, VOICINGS, normalize, transpose } from '../music/chords.ts';

/** Songs: recognise major and minor triads only. Richer chords in a full mix are too easily confused. */
const SONG_TEMPLATES = TEMPLATES.filter((t) => t.suffix === '' || t.suffix === 'm');

/** EMA weight per 50 ms frame: ~150 ms time constant, on top of the 340 ms FFT window. */
const SMOOTHING = 0.3;
/** A new chord must win this many frames in a row (~200 ms) before we switch to it. */
const SWITCH_FRAMES = 4;
/** Below this the music is too ambiguous to name a chord; keep the current one. */
const MIN_SCORE = 0.6;
/** Frames of silence (~300 ms) before we mark "no chord". */
const SILENCE_FRAMES = 6;

export interface Segment {
  /** null = silence / no chord. */
  chord: string | null;
  start: number;
  end: number;
}

/**
 * Turns a stream of chroma frames into chord segments. Raw per-frame guesses flicker on
 * passing notes, vocals and drum hits, so we smooth the chroma and only change chord when
 * a new one wins consistently (hysteresis).
 */
export class ChordSegmenter {
  segments: Segment[] = [];
  /** Accumulated chroma of the whole song, for key detection. */
  readonly songChroma = new Float32Array(12);
  private ema = new Float32Array(12);
  private candidate: string | null = null;
  private candidateFrames = 0;
  private candidateSince = 0;
  private silentFrames = 0;

  get current(): string | null {
    return this.segments.at(-1)?.chord ?? null;
  }

  push(chroma: Float32Array, active: boolean, t: number): void {
    const last = this.segments.at(-1);
    if (last) last.end = t;

    if (!active) {
      if (++this.silentFrames === SILENCE_FRAMES) this.switchTo(null, t);
      return;
    }
    this.silentFrames = 0;

    for (let i = 0; i < 12; i++) {
      this.ema[i] = this.ema[i] * (1 - SMOOTHING) + chroma[i] * SMOOTHING;
      this.songChroma[i] += chroma[i];
    }
    const best = scoreChroma(normalize(Float32Array.from(this.ema)), SONG_TEMPLATES)[0];
    if (!best || best.score < MIN_SCORE) return;
    const name = best.chord.name;

    if (name === this.current) {
      this.candidate = null;
      this.candidateFrames = 0;
      return;
    }
    if (name !== this.candidate) {
      this.candidate = name;
      this.candidateFrames = 0;
      this.candidateSince = t;
    }
    if (++this.candidateFrames >= SWITCH_FRAMES) {
      this.switchTo(name, this.candidateSince);
      this.candidate = null;
      this.candidateFrames = 0;
    }
  }

  private switchTo(chord: string | null, at: number): void {
    const last = this.segments.at(-1);
    if (last && last.chord === chord) return;
    if (last) last.end = at;
    this.segments.push({ chord, start: at, end: at });
  }
}

/** Chord segments long enough to matter, with neighbouring repeats merged. */
export function chordChart(segments: Segment[], minSeconds = 0.4): Segment[] {
  const out: Segment[] = [];
  for (const s of segments) {
    if (!s.chord || s.end - s.start < minSeconds) continue;
    const last = out.at(-1);
    if (last && last.chord === s.chord) last.end = s.end;
    else out.push({ ...s });
  }
  return out;
}

/** Total seconds per chord, most-played first. */
export function chordDurations(segments: Segment[]): [string, number][] {
  const totals = new Map<string, number>();
  for (const s of segments) if (s.chord) totals.set(s.chord, (totals.get(s.chord) ?? 0) + s.end - s.start);
  return [...totals].sort((a, b) => b[1] - a[1]);
}

// Krumhansl–Kessler key profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlate(a: number[], b: ArrayLike<number>): number {
  const ma = a.reduce((s, v) => s + v, 0) / 12;
  let mb = 0;
  for (let i = 0; i < 12; i++) mb += b[i];
  mb /= 12;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < 12; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

/** Most likely key, e.g. "G major", from the song's accumulated chroma. */
export function detectKey(chroma: Float32Array): string | null {
  if (chroma.every((v) => v === 0)) return null;
  let best = { score: -Infinity, name: '' };
  for (let tonic = 0; tonic < 12; tonic++) {
    const rotated = Array.from({ length: 12 }, (_, i) => chroma[(i + tonic) % 12]);
    const major = correlate(MAJOR_PROFILE, rotated);
    const minor = correlate(MINOR_PROFILE, rotated);
    if (major > best.score) best = { score: major, name: `${NOTE_NAMES[tonic]} major` };
    if (minor > best.score) best = { score: minor, name: `${NOTE_NAMES[tonic]} minor` };
  }
  return best.name;
}

const OPEN_SHAPES = new Set(VOICINGS.map((v) => v.name));

export interface CapoSuggestion {
  capo: number;
  /** Share of the song's chord time playable with open shapes at this capo, 0..1. */
  coverage: number;
}

/**
 * With a capo on fret N, a shape called X sounds N semitones higher. So for each capo we
 * look up the shape that produces each song chord and count how much of the song becomes
 * open chords. Returns the best capo, or capo 0 if a capo doesn't help.
 */
export function suggestCapo(durations: [string, number][]): CapoSuggestion {
  const total = durations.reduce((s, [, d]) => s + d, 0);
  if (!total) return { capo: 0, coverage: 0 };
  let best: CapoSuggestion = { capo: 0, coverage: -1 };
  for (let capo = 0; capo <= 7; capo++) {
    const covered = durations.reduce((s, [c, d]) => s + (OPEN_SHAPES.has(transpose(c, -capo)) ? d : 0), 0);
    const coverage = covered / total;
    // A capo must clearly help to be worth suggesting over playing without one.
    if (coverage > best.coverage + (capo === 0 ? 0 : 0.1)) best = { capo, coverage };
  }
  return best;
}
