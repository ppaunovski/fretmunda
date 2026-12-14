import { useEffect, useRef } from 'react';
import { NECK_FRETS } from '../music/scales.ts';
import { OPEN_STRINGS, noteName } from '../music/chords.ts';

export interface FretCell {
  string: number;
  fret: number;
  label: string;
  /** CSS class for colour: root, note, extra, ghost, oct-2..oct-6, ... */
  className: string;
  title?: string;
}

interface Props {
  cells: FretCell[];
  /** Pairs of cells to connect with a line (octave shapes). */
  lines?: [FretCell, FretCell][];
  /** Shade this fret range (a scale position). */
  range?: [number, number] | null;
  onSelect?: (string: number, fret: number) => void;
}

const LEFT = 34;
const OPEN_W = 38;
const FRET_W = 50;
const TOP = 22;
const GAP = 30;
const INLAYS = [3, 5, 7, 9, 15, 17];

export const fretX = (fret: number) => (fret === 0 ? LEFT + OPEN_W / 2 : LEFT + OPEN_W + (fret - 0.5) * FRET_W);
/** High e on top, like tab. */
export const stringY = (string: number) => TOP + (5 - string) * GAP;

export function Fretboard({ cells, lines = [], range, onSelect }: Props) {
  const width = LEFT + OPEN_W + NECK_FRETS * FRET_W + 10;
  const height = TOP + 5 * GAP + 34;
  const nutX = LEFT + OPEN_W;
  const midY = stringY(0) + (stringY(5) - stringY(0)) / 2;

  // On narrow screens the neck scrolls sideways: bring the selected shape into view.
  const scroller = useRef<HTMLDivElement>(null);
  const rangeStart = range?.[0];
  useEffect(() => {
    const el = scroller.current;
    if (!el || rangeStart === undefined || el.scrollWidth <= el.clientWidth) return;
    const x = rangeStart === 0 ? 0 : nutX + (rangeStart - 1) * FRET_W - 24;
    el.scrollTo({ left: Math.max(0, x), behavior: 'smooth' });
  }, [rangeStart, nutX]);

  return (
    <div className="fretboard-scroll" ref={scroller}>
      <svg className="fretboard" viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="img" aria-label="Fretboard">
        {range && (
          <rect
            className="fb-range"
            x={range[0] === 0 ? LEFT : nutX + (range[0] - 1) * FRET_W}
            y={stringY(5) - GAP / 2}
            width={(range[0] === 0 ? OPEN_W + range[1] * FRET_W : (range[1] - range[0] + 1) * FRET_W)}
            height={GAP * 6}
            rx={8}
          />
        )}
        {INLAYS.map((f) => (
          <circle key={f} cx={fretX(f)} cy={midY} r={5} className="fb-inlay" />
        ))}
        <circle cx={fretX(12)} cy={midY - GAP} r={5} className="fb-inlay" />
        <circle cx={fretX(12)} cy={midY + GAP} r={5} className="fb-inlay" />
        <line x1={nutX} x2={nutX} y1={stringY(5)} y2={stringY(0)} className="fb-nut" />
        {Array.from({ length: NECK_FRETS }, (_, i) => {
          const x = nutX + (i + 1) * FRET_W;
          return <line key={i} x1={x} x2={x} y1={stringY(5)} y2={stringY(0)} className="fb-fret" />;
        })}
        {OPEN_STRINGS.map((midi, s) => (
          <g key={s}>
            <line x1={nutX - OPEN_W} x2={width - 10} y1={stringY(s)} y2={stringY(s)} className="fb-string" style={{ strokeWidth: 1 + (5 - s) * 0.3 }} />
            <text x={10} y={stringY(s) + 4} className="fb-string-name">
              {noteName(midi)}
            </text>
          </g>
        ))}
        {Array.from({ length: NECK_FRETS + 1 }, (_, f) => (
          <text key={f} x={fretX(f)} y={height - 8} className={`fb-fret-num ${INLAYS.includes(f) || f === 12 ? 'marked' : ''}`}>
            {f}
          </text>
        ))}
        {lines.map(([a, b], i) => (
          <line key={i} x1={fretX(a.fret)} y1={stringY(a.string)} x2={fretX(b.fret)} y2={stringY(b.string)} className="fb-link" />
        ))}
        {onSelect &&
          OPEN_STRINGS.map((_, s) =>
            Array.from({ length: NECK_FRETS + 1 }, (_, f) => (
              <rect
                key={`${s}-${f}`}
                x={f === 0 ? LEFT : nutX + (f - 1) * FRET_W}
                y={stringY(s) - GAP / 2}
                width={f === 0 ? OPEN_W : FRET_W}
                height={GAP}
                className="fb-hit"
                onClick={() => onSelect(s, f)}
              />
            )),
          )}
        {cells.map((c) => (
          <g
            key={`${c.string}-${c.fret}`}
            className={`fb-note ${c.className}`}
            onClick={onSelect ? () => onSelect(c.string, c.fret) : undefined}
          >
            {c.title && <title>{c.title}</title>}
            <circle cx={fretX(c.fret)} cy={stringY(c.string)} r={12} />
            <text x={fretX(c.fret)} y={stringY(c.string) + 4}>
              {c.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
