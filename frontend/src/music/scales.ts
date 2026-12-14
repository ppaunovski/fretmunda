import { OPEN_STRINGS } from './chords.ts';

export type ScaleFamily = 'Pentatonic & blues' | 'Modes of the major scale' | 'Other minor scales';

export interface ScaleDef {
  id: string;
  name: string;
  family: ScaleFamily;
  /** Semitones above the root. */
  intervals: number[];
  /** Degree labels matching `intervals` (1, ♭3, ♯4, ...). */
  degrees: string[];
  /** Notes per string in the position shapes: 2 for pentatonic boxes, 3 for 7-note scales. */
  notesPerString: 2 | 3;
  /** Scale the position shapes are built from, if different (blues = minor pentatonic + ♭5). */
  shapeIntervals?: number[];
  description: string;
  /** For modes: which degree of the parent major scale this mode starts on (0 = Ionian). */
  modeOf?: number;
  /** The note that gives a mode its flavour. */
  character?: string;
}

const MAJOR = [0, 2, 4, 5, 7, 9, 11];

/** Label each degree relative to the major scale: 3 semitones on degree 3 = ♭3. */
function degreesOf(intervals: number[]): string[] {
  return intervals.map((iv, i) => {
    const diff = iv - MAJOR[i];
    return (diff === -1 ? '♭' : diff === 1 ? '♯' : diff === -2 ? '♭♭' : '') + (i + 1);
  });
}

const MODES: { id: string; name: string; description: string; character: string }[] = [
  { id: 'ionian', name: 'Ionian (major)', description: 'The major scale. Bright, happy and resolved.', character: '7' },
  { id: 'dorian', name: 'Dorian', description: 'Minor with a raised 6th. Soulful, jazzy and funky; a favourite for minor jams.', character: '6' },
  { id: 'phrygian', name: 'Phrygian', description: 'Minor with a flat 2nd. Dark, Spanish/flamenco and metal flavours.', character: '♭2' },
  { id: 'lydian', name: 'Lydian', description: 'Major with a raised 4th. Dreamy and floating; common in film music.', character: '♯4' },
  { id: 'mixolydian', name: 'Mixolydian', description: 'Major with a flat 7th. Bluesy rock, country and jam-band sound; fits dominant 7 chords.', character: '♭7' },
  { id: 'aeolian', name: 'Aeolian (natural minor)', description: 'The natural minor scale. Sad, serious and epic.', character: '♭6' },
  { id: 'locrian', name: 'Locrian', description: 'Flat 2nd and flat 5th. Tense and unstable; fits half-diminished (m7♭5) chords.', character: '♭5' },
];

export const SCALES: ScaleDef[] = [
  {
    id: 'minor-pentatonic',
    name: 'Minor pentatonic',
    family: 'Pentatonic & blues',
    intervals: [0, 3, 5, 7, 10],
    degrees: ['1', '♭3', '4', '5', '♭7'],
    notesPerString: 2,
    description: 'Five notes, no wrong ones. The backbone of rock and blues soloing.',
  },
  {
    id: 'major-pentatonic',
    name: 'Major pentatonic',
    family: 'Pentatonic & blues',
    intervals: [0, 2, 4, 7, 9],
    degrees: ['1', '2', '3', '5', '6'],
    notesPerString: 2,
    description: 'Sweet and open; country, pop and southern rock. Same shapes as the minor pentatonic of its relative minor.',
  },
  {
    id: 'blues',
    name: 'Blues',
    family: 'Pentatonic & blues',
    intervals: [0, 3, 5, 6, 7, 10],
    degrees: ['1', '♭3', '4', '♭5', '5', '♭7'],
    notesPerString: 2,
    shapeIntervals: [0, 3, 5, 7, 10],
    description: 'Minor pentatonic plus the ♭5 "blue note" (gold). Use it as a passing note.',
  },
  ...MODES.map((m, i): ScaleDef => {
    const intervals = MAJOR.map((_, j) => (MAJOR[(i + j) % 7] - MAJOR[i] + 12) % 12);
    return {
      id: m.id,
      name: m.name,
      family: 'Modes of the major scale',
      intervals,
      degrees: degreesOf(intervals),
      notesPerString: 3,
      description: m.description,
      modeOf: i,
      character: m.character,
    };
  }),
  {
    id: 'harmonic-minor',
    name: 'Harmonic minor',
    family: 'Other minor scales',
    intervals: [0, 2, 3, 5, 7, 8, 11],
    degrees: degreesOf([0, 2, 3, 5, 7, 8, 11]),
    notesPerString: 3,
    description: 'Natural minor with a raised 7th. Exotic, neoclassical; pulls strongly to the root.',
  },
  {
    id: 'melodic-minor',
    name: 'Melodic minor',
    family: 'Other minor scales',
    intervals: [0, 2, 3, 5, 7, 9, 11],
    degrees: degreesOf([0, 2, 3, 5, 7, 9, 11]),
    notesPerString: 3,
    description: 'Minor with a raised 6th and 7th. Smooth, jazzy minor sound.',
  },
];

export const SCALE_BY_ID = new Map(SCALES.map((s) => [s.id, s]));

/** For a mode, the major scale it shares its notes with (D Dorian → C major). */
export function parentMajorRoot(root: number, scale: ScaleDef): number | null {
  return scale.modeOf === undefined ? null : (root - MAJOR[scale.modeOf] + 12) % 12;
}

export const NECK_FRETS = 17;

export interface FretNote {
  string: number;
  fret: number;
  midi: number;
}

export interface ScalePosition {
  notes: FretNote[];
  minFret: number;
  maxFret: number;
}

/** Every place on the neck (frets 0..NECK_FRETS) where a note of the given pitch classes sits. */
export function notesOnNeck(pitchClasses: number[]): FretNote[] {
  const out: FretNote[] = [];
  OPEN_STRINGS.forEach((open, string) => {
    for (let fret = 0; fret <= NECK_FRETS; fret++) {
      if (pitchClasses.includes((open + fret) % 12)) out.push({ string, fret, midi: open + fret });
    }
  });
  return out;
}

/**
 * Position shapes the way they're usually taught: start on each scale note on the low E
 * string and walk up the scale, taking N consecutive notes per string (2 for pentatonic
 * boxes, 3 for "three notes per string" 7-note shapes). Gives the 5 pentatonic boxes and
 * the 7 three-notes-per-string shapes, sorted up the neck.
 */
export function scalePositions(root: number, scale: ScaleDef): ScalePosition[] {
  const shapeIntervals = scale.shapeIntervals ?? scale.intervals;
  const pcs = shapeIntervals.map((i) => (root + i) % 12);
  const ladder: number[] = [];
  for (let m = OPEN_STRINGS[0]; m <= OPEN_STRINGS[5] + NECK_FRETS + 12; m++) if (pcs.includes(m % 12)) ladder.push(m);

  const extraPcs = scale.intervals.filter((i) => !shapeIntervals.includes(i)).map((i) => (root + i) % 12);
  const positions: ScalePosition[] = [];

  // ladder[0..pcs.length-1] are the scale notes in the first octave of the low E string.
  for (let k = 0; k < pcs.length; k++) {
    let idx = k;
    let notes: FretNote[] = [];
    OPEN_STRINGS.forEach((open, string) => {
      for (let j = 0; j < scale.notesPerString; j++) {
        const midi = ladder[idx++];
        notes.push({ string, fret: midi - open, midi });
      }
    });
    let frets = notes.map((n) => n.fret);
    if (Math.max(...frets) > NECK_FRETS && Math.min(...frets) >= 12) {
      notes = notes.map((n) => ({ ...n, fret: n.fret - 12, midi: n.midi - 12 }));
      frets = notes.map((n) => n.fret);
    }
    const minFret = Math.min(...frets);
    const maxFret = Math.max(...frets);
    // Extra notes (the blues ♭5) that fall inside the shape.
    for (const pc of extraPcs) {
      OPEN_STRINGS.forEach((open, string) => {
        for (let fret = minFret; fret <= maxFret; fret++) {
          if ((open + fret) % 12 === pc) notes.push({ string, fret, midi: open + fret });
        }
      });
    }
    positions.push({ notes, minFret, maxFret });
  }
  return positions.sort((a, b) => a.minFret - b.minFret);
}

/** Degree label for a note in a scale, e.g. "♭3". */
export function degreeOf(root: number, scale: ScaleDef, midi: number): string {
  const i = scale.intervals.indexOf((midi - root + 120) % 12);
  return i >= 0 ? scale.degrees[i] : '';
}
