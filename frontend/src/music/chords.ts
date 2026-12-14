export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export type QualityGroup = 'Triads' | 'Sevenths' | 'Added & extended';

export interface QualityDef {
  /** Appended to the root: "" = major, "m" = minor, "maj7", ... */
  suffix: string;
  name: string;
  /** Semitones above the root. Notes above the octave are folded (9th = 2). */
  intervals: number[];
  formula: string;
  group: QualityGroup;
}

export const QUALITIES: QualityDef[] = [
  { suffix: '', name: 'major', intervals: [0, 4, 7], formula: '1 3 5', group: 'Triads' },
  { suffix: 'm', name: 'minor', intervals: [0, 3, 7], formula: '1 ♭3 5', group: 'Triads' },
  { suffix: '5', name: 'power chord', intervals: [0, 7], formula: '1 5', group: 'Triads' },
  { suffix: 'sus2', name: 'suspended 2nd', intervals: [0, 2, 7], formula: '1 2 5', group: 'Triads' },
  { suffix: 'sus4', name: 'suspended 4th', intervals: [0, 5, 7], formula: '1 4 5', group: 'Triads' },
  { suffix: 'dim', name: 'diminished', intervals: [0, 3, 6], formula: '1 ♭3 ♭5', group: 'Triads' },
  { suffix: 'aug', name: 'augmented', intervals: [0, 4, 8], formula: '1 3 ♯5', group: 'Triads' },
  { suffix: '7', name: 'dominant 7th', intervals: [0, 4, 7, 10], formula: '1 3 5 ♭7', group: 'Sevenths' },
  { suffix: 'maj7', name: 'major 7th', intervals: [0, 4, 7, 11], formula: '1 3 5 7', group: 'Sevenths' },
  { suffix: 'm7', name: 'minor 7th', intervals: [0, 3, 7, 10], formula: '1 ♭3 5 ♭7', group: 'Sevenths' },
  { suffix: '7sus4', name: '7th suspended 4th', intervals: [0, 5, 7, 10], formula: '1 4 5 ♭7', group: 'Sevenths' },
  { suffix: 'm7b5', name: 'half-diminished', intervals: [0, 3, 6, 10], formula: '1 ♭3 ♭5 ♭7', group: 'Sevenths' },
  { suffix: 'dim7', name: 'diminished 7th', intervals: [0, 3, 6, 9], formula: '1 ♭3 ♭5 ♭♭7', group: 'Sevenths' },
  { suffix: '6', name: 'major 6th', intervals: [0, 4, 7, 9], formula: '1 3 5 6', group: 'Added & extended' },
  { suffix: 'm6', name: 'minor 6th', intervals: [0, 3, 7, 9], formula: '1 ♭3 5 6', group: 'Added & extended' },
  { suffix: 'add9', name: 'added 9th', intervals: [0, 4, 7, 2], formula: '1 3 5 9', group: 'Added & extended' },
  { suffix: '9', name: 'dominant 9th', intervals: [0, 4, 7, 10, 2], formula: '1 3 5 ♭7 9', group: 'Added & extended' },
  { suffix: 'maj9', name: 'major 9th', intervals: [0, 4, 7, 11, 2], formula: '1 3 5 7 9', group: 'Added & extended' },
  { suffix: 'm9', name: 'minor 9th', intervals: [0, 3, 7, 10, 2], formula: '1 ♭3 5 ♭7 9', group: 'Added & extended' },
];

const QUALITY_BY_SUFFIX = new Map(QUALITIES.map((q) => [q.suffix, q]));

export interface ChordTemplate {
  name: string;
  root: number;
  suffix: string;
  pitchClasses: number[];
  /** Expected 12-bin chroma of a guitar playing this chord (L2-normalised). */
  template: Float32Array;
}

/**
 * A plucked string puts energy at its harmonics too: the 3rd harmonic lands a fifth
 * above, the 5th a major third above, and so on. Building those into the template
 * means a minor chord isn't penalised for the major third its root's 5th harmonic adds.
 */
const HARMONICS = 6;
const HARMONIC_DECAY = 0.6;
const ROOT_WEIGHT = 1.3;

export function normalize(v: Float32Array): Float32Array {
  let sum = 0;
  for (let i = 0; i < v.length; i++) sum += v[i] * v[i];
  const norm = Math.sqrt(sum);
  if (norm > 0) for (let i = 0; i < v.length; i++) v[i] /= norm;
  return v;
}

function harmonicTemplate(root: number, pcs: number[]): Float32Array {
  const t = new Float32Array(12);
  for (const pc of pcs) {
    const w = pc === root ? ROOT_WEIGHT : 1;
    for (let h = 1; h <= HARMONICS; h++) {
      const offset = Math.round(12 * Math.log2(h));
      t[(pc + offset) % 12] += w * HARMONIC_DECAY ** (h - 1);
    }
  }
  return normalize(t);
}

export const TEMPLATES: ChordTemplate[] = [];
for (let root = 0; root < 12; root++) {
  for (const q of QUALITIES) {
    const pitchClasses = q.intervals.map((i) => (root + i) % 12);
    TEMPLATES.push({
      name: NOTE_NAMES[root] + q.suffix,
      root,
      suffix: q.suffix,
      pitchClasses,
      template: harmonicTemplate(root, pitchClasses),
    });
  }
}

export const TEMPLATE_BY_NAME = new Map(TEMPLATES.map((t) => [t.name, t]));

/**
 * True when every note of `inner` is also in `outer` (Am is inside C6, A5 is inside A).
 * Such chords can't be told apart reliably by ear, so detection treats them as compatible.
 */
export function chordContains(outer: string, inner: string): boolean {
  const o = TEMPLATE_BY_NAME.get(outer)?.pitchClasses;
  const i = TEMPLATE_BY_NAME.get(inner)?.pitchClasses;
  return !!o && !!i && i.every((pc) => o.includes(pc));
}

export interface Voicing {
  name: string;
  /** Low E string first. -1 = muted, 0 = open. */
  frets: number[];
  /** Finger number per string (0 = none). */
  fingers: number[];
  /** 1 = open chords, 2 = open 7ths, 3 = other hand-picked open shapes, 4 = generated. */
  level: 1 | 2 | 3 | 4;
}

const v = (name: string, frets: number[], fingers: number[], level: Voicing['level']): Voicing => ({ name, frets, fingers, level });

/** Hand-picked shapes with the fingerings teachers use. Generated alternatives are added after these. */
export const VOICINGS: Voicing[] = [
  v('Em', [0, 2, 2, 0, 0, 0], [0, 2, 3, 0, 0, 0], 1),
  v('Am', [-1, 0, 2, 2, 1, 0], [0, 0, 2, 3, 1, 0], 1),
  v('E', [0, 2, 2, 1, 0, 0], [0, 2, 3, 1, 0, 0], 1),
  v('A', [-1, 0, 2, 2, 2, 0], [0, 0, 1, 2, 3, 0], 1),
  v('D', [-1, -1, 0, 2, 3, 2], [0, 0, 0, 1, 3, 2], 1),
  v('G', [3, 2, 0, 0, 0, 3], [2, 1, 0, 0, 0, 3], 1),
  v('C', [-1, 3, 2, 0, 1, 0], [0, 3, 2, 0, 1, 0], 1),
  v('Dm', [-1, -1, 0, 2, 3, 1], [0, 0, 0, 2, 3, 1], 1),
  v('E7', [0, 2, 0, 1, 0, 0], [0, 2, 0, 1, 0, 0], 2),
  v('A7', [-1, 0, 2, 0, 2, 0], [0, 0, 2, 0, 3, 0], 2),
  v('D7', [-1, -1, 0, 2, 1, 2], [0, 0, 0, 2, 1, 3], 2),
  v('G7', [3, 2, 0, 0, 0, 1], [3, 2, 0, 0, 0, 1], 2),
  v('C7', [-1, 3, 2, 3, 1, 0], [0, 3, 2, 4, 1, 0], 2),
  v('B7', [-1, 2, 1, 2, 0, 2], [0, 2, 1, 3, 0, 4], 2),
  v('Am7', [-1, 0, 2, 0, 1, 0], [0, 0, 2, 0, 1, 0], 3),
  v('Em7', [0, 2, 2, 0, 3, 0], [0, 1, 2, 0, 4, 0], 3),
  v('Dm7', [-1, -1, 0, 2, 1, 1], [0, 0, 0, 2, 1, 1], 3),
  v('Cmaj7', [-1, 3, 2, 0, 0, 0], [0, 3, 2, 0, 0, 0], 3),
  v('Fmaj7', [-1, -1, 3, 2, 1, 0], [0, 0, 3, 2, 1, 0], 3),
  v('Gmaj7', [3, 2, 0, 0, 0, 2], [3, 2, 0, 0, 0, 1], 3),
  v('Dmaj7', [-1, -1, 0, 2, 2, 2], [0, 0, 0, 1, 1, 1], 3),
  v('Amaj7', [-1, 0, 2, 1, 2, 0], [0, 0, 2, 1, 3, 0], 3),
  v('Emaj7', [0, 2, 1, 1, 0, 0], [0, 3, 1, 2, 0, 0], 3),
  v('Dsus2', [-1, -1, 0, 2, 3, 0], [0, 0, 0, 1, 3, 0], 3),
  v('Dsus4', [-1, -1, 0, 2, 3, 3], [0, 0, 0, 1, 3, 4], 3),
  v('Asus2', [-1, 0, 2, 2, 0, 0], [0, 0, 1, 2, 0, 0], 3),
  v('Asus4', [-1, 0, 2, 2, 3, 0], [0, 0, 1, 2, 3, 0], 3),
  v('Esus4', [0, 2, 2, 2, 0, 0], [0, 2, 3, 4, 0, 0], 3),
  v('Cadd9', [-1, 3, 2, 0, 3, 0], [0, 2, 1, 0, 3, 0], 3),
  v('Gsus4', [3, 3, 0, 0, 1, 3], [2, 3, 0, 0, 1, 4], 3),
  v('E5', [0, 2, 2, -1, -1, -1], [0, 1, 2, 0, 0, 0], 3),
  v('A5', [-1, 0, 2, 2, -1, -1], [0, 0, 1, 2, 0, 0], 3),
  v('D5', [-1, -1, 0, 2, 3, -1], [0, 0, 0, 1, 2, 0], 3),
  v('G5', [3, 5, 5, -1, -1, -1], [1, 3, 4, 0, 0, 0], 3),
  v('C5', [-1, 3, 5, 5, -1, -1], [0, 1, 3, 4, 0, 0], 3),
  v('F5', [1, 3, 3, -1, -1, -1], [1, 3, 4, 0, 0, 0], 3),
  // Standard barre shapes, so common chords default to what teachers show.
  v('F', [1, 3, 3, 2, 1, 1], [1, 3, 4, 2, 1, 1], 3),
  v('Fm', [1, 3, 3, 1, 1, 1], [1, 3, 4, 1, 1, 1], 3),
  v('F#m', [2, 4, 4, 2, 2, 2], [1, 3, 4, 1, 1, 1], 3),
  v('Gm', [3, 5, 5, 3, 3, 3], [1, 3, 4, 1, 1, 1], 3),
  v('A#', [-1, 1, 3, 3, 3, 1], [0, 1, 2, 3, 4, 1], 3),
  v('B', [-1, 2, 4, 4, 4, 2], [0, 1, 2, 3, 4, 1], 3),
  v('Bm', [-1, 2, 4, 4, 3, 2], [0, 1, 3, 4, 2, 1], 3),
  v('Cm', [-1, 3, 5, 5, 4, 3], [0, 1, 3, 4, 2, 1], 3),
  v('C#m', [-1, 4, 6, 6, 5, 4], [0, 1, 3, 4, 2, 1], 3),
  v('D#', [-1, 6, 8, 8, 8, 6], [0, 1, 2, 3, 4, 1], 3),
  v('G#', [4, 6, 6, 5, 4, 4], [1, 3, 4, 2, 1, 1], 3),
  v('F#', [2, 4, 4, 3, 2, 2], [1, 3, 4, 2, 1, 1], 3),
  v('Bm7', [-1, 2, 0, 2, 0, 2], [0, 1, 0, 2, 0, 3], 3),
];

export const VOICING_BY_NAME = new Map(VOICINGS.map((x) => [x.name, x]));

/** MIDI note numbers of the open strings, low E first. */
export const OPEN_STRINGS = [40, 45, 50, 55, 59, 64];

export function midiToFreq(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Splits "F#m7" into root pitch class 6 and suffix "m7". Accepts flats too ("Bb"). */
export function parseChord(name: string): { root: number; suffix: string } | null {
  const m = /^([A-G])([#b]?)(.*)$/.exec(name.trim());
  if (!m) return null;
  const natural = NOTE_NAMES.indexOf(m[1]);
  const shift = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return { root: (natural + shift + 12) % 12, suffix: m[3] };
}

export function qualityOf(name: string): QualityDef | null {
  const p = parseChord(name);
  return (p && QUALITY_BY_SUFFIX.get(p.suffix)) || null;
}

/** Canonical (sharp-spelled) name for user input like "bbmaj7" or "Ebm", or null if unknown. */
export function normalizeChordName(input: string): string | null {
  const s = input.trim();
  const p = parseChord(s.charAt(0).toUpperCase() + s.slice(1));
  if (!p) return null;
  const aliases: Record<string, string> = { min: 'm', '-': 'm', M7: 'maj7', Δ: 'maj7', '+': 'aug', '°': 'dim', ø: 'm7b5', sus: 'sus4' };
  const suffix = aliases[p.suffix] ?? p.suffix;
  return QUALITY_BY_SUFFIX.has(suffix) ? NOTE_NAMES[p.root] + suffix : null;
}

export function transpose(name: string, semitones: number): string {
  const p = parseChord(name);
  if (!p) return name;
  return NOTE_NAMES[(((p.root + semitones) % 12) + 12) % 12] + p.suffix;
}

/** Guitarists read Bb, Eb and Ab rather than A#, D#, G#. Names are stored with sharps internally. */
const FLAT_SPELLING: Record<string, string> = { 'A#': 'Bb', 'D#': 'Eb', 'G#': 'Ab' };

export function noteName(pc: number): string {
  const n = NOTE_NAMES[((pc % 12) + 12) % 12];
  return FLAT_SPELLING[n] ?? n;
}

export function displayName(name: string): string {
  const p = parseChord(name);
  return p ? noteName(p.root) + p.suffix : name;
}

/** The notes of a chord in formula order, e.g. Cmaj7 → C E G B. */
export function chordNotes(name: string): string[] {
  const p = parseChord(name);
  const q = qualityOf(name);
  return p && q ? q.intervals.map((i) => noteName(p.root + i)) : [];
}

// ---------------------------------------------------------------------------
// Voicing generator: search the fretboard for playable shapes of any chord.
// ---------------------------------------------------------------------------

const MAX_FRET = 15;
const MAX_VOICINGS = 8;
/** At most this many shapes per neck position, so alternatives cover the whole neck. */
const PER_POSITION = 2;

/**
 * Finger numbers for a shape, or null if it needs more than four fingers.
 * Index finger barres the lowest fret when it appears on several strings; other notes
 * get fingers in order of fret then string, which matches how most shapes are played.
 */
export function fingerShape(frets: number[]): { fingers: number[]; barre: boolean } | null {
  const fingers = frets.map(() => 0);
  const fretted = frets.map((f, s) => (f > 0 ? s : -1)).filter((s) => s >= 0);
  if (!fretted.length) return { fingers, barre: false };
  const minFret = Math.min(...fretted.map((s) => frets[s]));
  const atMin = fretted.filter((s) => frets[s] === minFret);
  const byFret = (a: number, b: number) => frets[a] - frets[b] || a - b;

  // A barre must press every string it crosses at or above its fret. Use one when the shape
  // needs it (5+ fretted notes) or when the index finger flattens across the top strings (e.g. F xx3211).
  // Shapes whose notes are all on one fret (open A: x02220) are played with separate fingers.
  const lo = atMin[0];
  const hi = atMin[atMin.length - 1];
  const highest = frets.findLastIndex((f) => f >= 0);
  const canBarre = atMin.length >= 2 && frets.slice(lo, hi + 1).every((f) => f >= minFret);
  const wantsBarre = fretted.length > 4 || (hi === highest && atMin.length < fretted.length);
  if (canBarre && wantsBarre) {
    const rest = fretted.filter((s) => frets[s] !== minFret).sort(byFret);
    if (rest.length <= 3) {
      atMin.forEach((s) => (fingers[s] = 1));
      rest.forEach((s, i) => (fingers[s] = i + 2));
      return { fingers, barre: true };
    }
  }
  if (fretted.length > 4) return null;
  fretted.sort(byFret).forEach((s, i) => (fingers[s] = i + 1));
  return { fingers, barre: false };
}

interface Candidate {
  frets: number[];
  fingers: number[];
  barre: boolean;
  score: number;
}

function generateVoicings(name: string): Voicing[] {
  const p = parseChord(name);
  const q = qualityOf(name);
  if (!p || !q) return [];
  const pcs = q.intervals.map((i) => (p.root + i) % 12);
  // In 4- and 5-note chords guitarists usually drop the perfect fifth.
  const required = q.intervals.length >= 4 ? pcs.filter((_, i) => q.intervals[i] !== 7) : pcs;
  const minStrings = q.suffix === '5' ? 2 : Math.min(4, q.intervals.length + 1);

  const found = new Map<string, Candidate>();
  const frets = new Array<number>(6).fill(-1);

  const consider = () => {
    const sounding = frets.map((f, s) => (f >= 0 ? s : -1)).filter((s) => s >= 0);
    if (sounding.length < minStrings) return;
    const first = sounding[0];
    const last = sounding[sounding.length - 1];
    if (last - first + 1 !== sounding.length) return; // no muted strings in the middle
    const pcOf = (s: number) => (OPEN_STRINGS[s] + frets[s]) % 12;
    if (pcOf(first) !== p.root) return; // root in the bass
    const present = new Set(sounding.map(pcOf));
    if (!required.every((pc) => present.has(pc))) return;
    const shape = fingerShape(frets);
    if (!shape) return;

    const fretted = frets.filter((f) => f > 0);
    const position = fretted.length ? Math.min(...fretted) : 0;
    const span = fretted.length ? Math.max(...fretted) - position : 0;
    const open = frets.filter((f) => f === 0).length;
    const fingersUsed = new Set(shape.fingers.filter((f) => f > 0)).size;
    // Lower is better: low on the neck, few fingers, many strings ringing, bass on a low string.
    const maxFret = fretted.length ? Math.max(...fretted) : 0;
    // Open strings next to a 4th/5th-fret note mean a stretch from the nut.
    const stretch = open && maxFret > 3 ? (maxFret - 3) * 0.8 : 0;
    const score =
      position * 1.1 + fingersUsed * 0.5 + span * 0.4 + (shape.barre ? 0.3 : 0) + stretch + first * 0.25 - sounding.length * 0.7 - open * 0.25;
    const key = frets.join(',');
    if (!found.has(key)) found.set(key, { frets: [...frets], fingers: shape.fingers, barre: shape.barre, score });
  };

  for (let start = 1; start <= MAX_FRET - 3; start++) {
    // Open strings only combine with first-position shapes (frets 1–4).
    const allowOpen = start === 1;
    const options = OPEN_STRINGS.map((open) => {
      const opts = [-1];
      if (allowOpen && pcs.includes(open % 12)) opts.push(0);
      for (let f = start; f <= start + 3; f++) if (pcs.includes((open + f) % 12)) opts.push(f);
      return opts;
    });
    const walk = (s: number) => {
      if (s === 6) return consider();
      for (const o of options[s]) {
        frets[s] = o;
        walk(s + 1);
      }
      frets[s] = -1;
    };
    walk(0);
  }

  // Drop shapes that are just a fuller shape with strings left out.
  const all = [...found.values()].sort((a, b) => a.score - b.score);
  const kept: Candidate[] = [];
  const perPosition = new Map<number, number>();
  for (const c of all) {
    const isSubset = all.some(
      (o) =>
        o !== c &&
        o.frets.filter((f) => f >= 0).length > c.frets.filter((f) => f >= 0).length &&
        c.frets.every((f, s) => f < 0 || o.frets[s] === f),
    );
    if (isSubset) continue;
    const fretted = c.frets.filter((f) => f > 0);
    const position = c.frets.includes(0) || !fretted.length ? 0 : Math.min(...fretted);
    const n = perPosition.get(position) ?? 0;
    if (n >= PER_POSITION) continue;
    perPosition.set(position, n + 1);
    kept.push(c);
  }
  return kept.map((c) => ({ name, frets: c.frets, fingers: c.fingers, level: 4 }));
}

const voicingsCache = new Map<string, Voicing[]>();

/** All shapes for a chord: hand-picked first, then generated alternatives (best first). */
export function getVoicings(name: string): Voicing[] {
  const cached = voicingsCache.get(name);
  if (cached) return cached;
  const curated = VOICINGS.filter((x) => x.name === name);
  const seen = new Set(curated.map((x) => x.frets.join(',')));
  const generated = generateVoicings(name).filter((x) => !seen.has(x.frets.join(',')));
  const result = [...curated, ...generated].slice(0, MAX_VOICINGS);
  voicingsCache.set(name, result);
  return result;
}

/** The default (easiest) shape for a chord. */
export function getVoicing(name: string): Voicing | null {
  return getVoicings(name)[0] ?? null;
}

/** "Open", "Barre · fret 3", "Fret 7". */
export function describeVoicing(x: Voicing): string {
  const fretted = x.frets.filter((f) => f > 0);
  const position = fretted.length ? Math.min(...fretted) : 0;
  const barre = x.fingers.filter((f, s) => f === 1 && x.frets[s] > 0).length > 1;
  if (x.frets.includes(0) && position <= 4) return 'Open';
  if (barre) return `Barre · fret ${position}`;
  return `Fret ${position}`;
}
