export interface Tuning {
  id: string;
  name: string;
  /** MIDI notes, low (6th) string first. */
  strings: number[];
}

export const TUNINGS: Tuning[] = [
  { id: 'standard', name: 'Standard (E A D G B E)', strings: [40, 45, 50, 55, 59, 64] },
  { id: 'drop-d', name: 'Drop D (D A D G B E)', strings: [38, 45, 50, 55, 59, 64] },
  { id: 'half-down', name: 'Half step down (Eb Ab Db Gb Bb Eb)', strings: [39, 44, 49, 54, 58, 63] },
  { id: 'full-down', name: 'Full step down (D G C F A D)', strings: [38, 43, 48, 53, 57, 62] },
  { id: 'drop-c', name: 'Drop C (C G C F A D)', strings: [36, 43, 48, 53, 57, 62] },
  { id: 'open-g', name: 'Open G (D G D G B D)', strings: [38, 43, 50, 55, 59, 62] },
  { id: 'open-d', name: 'Open D (D A D F# A D)', strings: [38, 45, 50, 54, 57, 62] },
  { id: 'open-e', name: 'Open E (E B E G# B E)', strings: [40, 47, 52, 56, 59, 64] },
  { id: 'dadgad', name: 'DADGAD', strings: [38, 45, 50, 55, 57, 62] },
];

export const TUNING_BY_ID = new Map(TUNINGS.map((t) => [t.id, t]));
