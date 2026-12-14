import { useEffect, useMemo, useRef, useState } from 'react';
import { NOTE_NAMES, OPEN_STRINGS, displayName, getVoicing, noteName } from '../music/chords.ts';
import {
  SCALES,
  SCALE_BY_ID,
  degreeOf,
  notesOnNeck,
  parentMajorRoot,
  scalePositions,
  type FretNote,
  type ScaleFamily,
} from '../music/scales.ts';
import { playNote, strumChord } from '../audio/strum.ts';
import { usePersistent } from '../game/storage.ts';
import { Fretboard, type FretCell } from './Fretboard.tsx';

const FAMILIES: ScaleFamily[] = ['Pentatonic & blues', 'Modes of the major scale', 'Other minor scales'];
const NOTE_MS = 190;
const octaveOf = (midi: number) => Math.floor(midi / 12) - 1;

interface Prefs {
  mode: 'scales' | 'octaves';
  root: number;
  scaleId: string;
  /** -1 = whole neck, otherwise index into the scale's positions. */
  position: number;
  labels: 'notes' | 'degrees';
  octaveNote: number;
}

const DEFAULT_PREFS: Prefs = { mode: 'scales', root: 9, scaleId: 'minor-pentatonic', position: -1, labels: 'notes', octaveNote: 9 };

export function ScalesTab() {
  const [prefs, setPrefs] = usePersistent('scales', DEFAULT_PREFS);
  const set = (patch: Partial<Prefs>) => setPrefs((p) => ({ ...p, ...patch }));

  return (
    <div className="scales">
      <div className="segmented">
        <button className={prefs.mode === 'scales' ? 'on' : ''} onClick={() => set({ mode: 'scales' })}>
          Scales &amp; modes
        </button>
        <button className={prefs.mode === 'octaves' ? 'on' : ''} onClick={() => set({ mode: 'octaves' })}>
          Octave finder
        </button>
      </div>
      {prefs.mode === 'scales' ? <ScaleView prefs={prefs} set={set} /> : <OctaveView prefs={prefs} set={set} />}
    </div>
  );
}

interface ViewProps {
  prefs: Prefs;
  set: (patch: Partial<Prefs>) => void;
}

function RootPicker({ value, onChange }: { value: number; onChange: (pc: number) => void }) {
  return (
    <div className="chips scroll-row">
      {NOTE_NAMES.map((_, pc) => (
        <button key={pc} className={`chip ${pc === value ? 'on' : ''}`} onClick={() => onChange(pc)}>
          {noteName(pc)}
        </button>
      ))}
    </div>
  );
}

const TRIAD_SUFFIX: Record<string, string> = { '4,7': '', '3,7': 'm', '3,6': 'dim', '4,8': 'aug' };

function ScaleView({ prefs, set }: ViewProps) {
  const scale = SCALE_BY_ID.get(prefs.scaleId) ?? SCALES[0];
  const { root } = prefs;
  const positions = useMemo(() => scalePositions(root, scale), [root, scale]);
  const position = prefs.position >= 0 ? positions[prefs.position] ?? null : null;
  const [playing, setPlaying] = useState<string | null>(null);
  const timers = useRef<number[]>([]);

  const stop = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setPlaying(null);
  };
  useEffect(() => stop, []);
  useEffect(stop, [root, scale, prefs.position]);

  const scalePcs = scale.intervals.map((i) => (root + i) % 12);
  const shapePcs = (scale.shapeIntervals ?? scale.intervals).map((i) => (root + i) % 12);
  const label = (n: FretNote) => (prefs.labels === 'notes' ? noteName(n.midi) : degreeOf(root, scale, n.midi));
  const classFor = (n: FretNote) => (n.midi % 12 === root ? 'root' : shapePcs.includes(n.midi % 12) ? 'note' : 'extra');
  const key = (n: FretNote) => `${n.string}-${n.fret}`;

  const shown = position ? position.notes : notesOnNeck(scalePcs);
  const shownKeys = new Set(shown.map(key));
  const cells: FretCell[] = [
    // Rest of the scale, faint, so a position is seen in context.
    ...(position ? notesOnNeck(scalePcs).filter((n) => !shownKeys.has(key(n))) : []).map((n) => ({
      string: n.string,
      fret: n.fret,
      label: label(n),
      className: 'ghost',
    })),
    ...shown.map((n) => ({
      string: n.string,
      fret: n.fret,
      label: label(n),
      className: `${classFor(n)} ${playing === key(n) ? 'playing' : ''}`,
      title: `${noteName(n.midi)}${octaveOf(n.midi)} · ${degreeOf(root, scale, n.midi)}`,
    })),
  ];

  const play = () => {
    stop();
    let seq: FretNote[];
    if (position) {
      const up = [...new Map(position.notes.map((n) => [n.midi, n])).values()].sort((a, b) => a.midi - b.midi);
      seq = [...up, ...up.slice(0, -1).reverse()];
    } else {
      // Two octaves from the root on the low E string, staying near that fret.
      const rootFret = (root - (OPEN_STRINGS[0] % 12) + 12) % 12;
      const start = OPEN_STRINGS[0] + rootFret;
      const all = notesOnNeck(scalePcs);
      seq = [];
      for (let m = start; m <= start + 24; m++) {
        const options = all.filter((n) => n.midi === m);
        if (options.length) seq.push(options.reduce((a, b) => (Math.abs(b.fret - rootFret - 2) < Math.abs(a.fret - rootFret - 2) ? b : a)));
      }
    }
    seq.forEach((n, i) => {
      timers.current.push(
        window.setTimeout(() => {
          setPlaying(key(n));
          playNote(n.midi);
        }, i * NOTE_MS),
      );
    });
    timers.current.push(window.setTimeout(() => setPlaying(null), seq.length * NOTE_MS + 200));
  };

  const parent = parentMajorRoot(root, scale);
  const diatonicChords =
    scale.intervals.length === 7
      ? scale.intervals.map((iv, i) => {
          const third = (scale.intervals[(i + 2) % 7] - iv + 12) % 12;
          const fifth = (scale.intervals[(i + 4) % 7] - iv + 12) % 12;
          const pc = (root + iv) % 12;
          return { degree: scale.degrees[i], name: NOTE_NAMES[pc] + (TRIAD_SUFFIX[`${third},${fifth}`] ?? '?') };
        })
      : [];

  return (
    <>
      <section className="panel picker">
        <div className="level-group">
          <span className="muted">Root</span>
          <RootPicker value={root} onChange={(pc) => set({ root: pc })} />
        </div>
        {FAMILIES.map((family) => (
          <div key={family} className="level-group">
            <span className="muted">{family}</span>
            <div className="chips scroll-row">
              {SCALES.filter((s) => s.family === family).map((s) => (
                <button
                  key={s.id}
                  className={`chip ${s.id === scale.id ? 'on' : ''}`}
                  onClick={() => set({ scaleId: s.id, position: -1 })}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>

      <section className="panel scale-info">
        <div className="scale-title">
          <h3>
            {noteName(root)} {scale.name}
          </h3>
          <button className="primary" onClick={play}>
            ▶ Play {position ? 'shape' : 'scale'}
          </button>
        </div>
        <p>{scale.description}</p>
        <div className="degree-row">
          {scale.intervals.map((iv, i) => (
            <span key={i} className={`degree ${i === 0 ? 'root' : ''} ${scale.character === scale.degrees[i] ? 'character' : ''}`}>
              <strong>{noteName(root + iv)}</strong>
              <span>{scale.degrees[i]}</span>
            </span>
          ))}
        </div>
        {parent !== null && (
          <p className="muted">
            Mode {scale.modeOf! + 1} of the major scale: same notes as <strong>{noteName(parent)} major</strong>, but
            centred on {noteName(root)}.
            {scale.character && (
              <>
                {' '}
                Its signature note is the <strong>{scale.character}</strong> (
                {noteName(root + scale.intervals[scale.degrees.indexOf(scale.character)])}).
              </>
            )}
          </p>
        )}
        {scale.id === 'minor-pentatonic' && (
          <p className="muted">Same notes and shapes as {noteName(root + 3)} major pentatonic.</p>
        )}
        {scale.id === 'major-pentatonic' && (
          <p className="muted">Same notes and shapes as {noteName(root + 9)} minor pentatonic.</p>
        )}
        {diatonicChords.length > 0 && (
          <div className="level-group">
            <span className="muted">Chords in this scale (click to hear)</span>
            <div className="chips">
              {diatonicChords.map((c) => (
                <button
                  key={c.degree}
                  className={`chip ${c.degree === '1' ? 'on' : ''}`}
                  onClick={() => {
                    const v = getVoicing(c.name);
                    if (v) strumChord(v.frets);
                  }}
                >
                  <span className="chip-degree">{c.degree}</span> {displayName(c.name)}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div className="chips scroll-row">
            <button className={`chip ${prefs.position < 0 ? 'on' : ''}`} onClick={() => set({ position: -1 })}>
              Whole neck
            </button>
            {positions.map((p, i) => (
              <button key={i} className={`chip ${prefs.position === i ? 'on' : ''}`} onClick={() => set({ position: i })}>
                Shape {i + 1}
                <span className="chip-sub">
                  {p.minFret}–{p.maxFret}
                </span>
              </button>
            ))}
          </div>
          <div className="segmented small">
            <button className={prefs.labels === 'notes' ? 'on' : ''} onClick={() => set({ labels: 'notes' })}>
              Notes
            </button>
            <button className={prefs.labels === 'degrees' ? 'on' : ''} onClick={() => set({ labels: 'degrees' })}>
              Intervals
            </button>
          </div>
        </div>
        <Fretboard cells={cells} range={position ? [position.minFret, position.maxFret] : null} />
        <p className="muted">
          {scale.notesPerString === 2
            ? 'The 5 pentatonic box shapes, two notes per string. They link up the neck: the right edge of one is the left edge of the next.'
            : 'Three-notes-per-string shapes: one for each scale note on the low E string. Great for speed and legato.'}{' '}
          Roots are highlighted{scale.id === 'blues' ? '; the blue note (♭5) is gold' : ''}.
        </p>
      </section>
    </>
  );
}

function OctaveView({ prefs, set }: ViewProps) {
  const [ref, setRef] = useState<FretNote | null>(null);
  const pc = prefs.octaveNote;
  const notes = notesOnNeck([pc]);

  const select = (string: number, fret: number) => {
    const midi = OPEN_STRINGS[string] + fret;
    setRef({ string, fret, midi });
    set({ octaveNote: midi % 12 });
    playNote(midi);
  };

  const cells: FretCell[] = notes.map((n) => {
    const isRef = ref && n.string === ref.string && n.fret === ref.fret;
    const unison = ref && !isRef && n.midi === ref.midi;
    return {
      string: n.string,
      fret: n.fret,
      label: `${noteName(n.midi)}${octaveOf(n.midi)}`,
      className: `oct-${octaveOf(n.midi)} ${isRef ? 'selected' : ''} ${unison ? 'unison' : ''}`,
      title: `${noteName(n.midi)}${octaveOf(n.midi)} (string ${6 - n.string}, fret ${n.fret})`,
    };
  });

  // Octave shapes within reach of the selected note (≤ 3 frets away, one octave up or down).
  const refCell = ref && cells.find((c) => c.string === ref.string && c.fret === ref.fret);
  const lines: [FretCell, FretCell][] =
    ref && refCell
      ? notes
          .filter((n) => Math.abs(n.midi - ref.midi) === 12 && Math.abs(n.fret - ref.fret) <= 3)
          .map((n) => [refCell, cells.find((c) => c.string === n.string && c.fret === n.fret)!])
      : [];
  const octaves = [...new Set(notes.map((n) => octaveOf(n.midi)))].sort();

  return (
    <>
      <section className="panel picker">
        <div className="level-group">
          <span className="muted">Note</span>
          <RootPicker
            value={pc}
            onChange={(p) => {
              set({ octaveNote: p });
              setRef(null);
            }}
          />
        </div>
        <div className="legend">
          {octaves.map((o) => (
            <span key={o} className={`legend-item oct-${o}`}>
              <i /> {noteName(pc)}
              {o}
            </span>
          ))}
        </div>
      </section>

      <section className="panel">
        <Fretboard cells={cells} lines={lines} onSelect={select} />
        <p className="muted">
          Every {noteName(pc)} on the neck, coloured by octave. Click any fret to hear it and see its octave shapes
          (lines) and the same pitch on other strings (dashed).
        </p>
      </section>

      <section className="panel octave-tips">
        <h2>Octave shapes</h2>
        <ul>
          <li>
            <strong>6th → 4th or 5th → 3rd string:</strong> two strings up, two frets up.
          </li>
          <li>
            <strong>4th → 2nd or 3rd → 1st string:</strong> two strings up, <em>three</em> frets up (the B string is tuned
            a third, not a fourth, so shapes crossing it shift one fret).
          </li>
          <li>
            <strong>6th → 3rd string:</strong> three strings up, three frets <em>down</em>.
          </li>
          <li>
            <strong>6th → 1st string:</strong> same fret, two octaves up. Fret 12 is always one octave above the open
            string.
          </li>
          <li>
            <strong>Same pitch on the next higher string:</strong> five frets lower (four frets when moving from the G
            string to the B string).
          </li>
        </ul>
      </section>
    </>
  );
}
