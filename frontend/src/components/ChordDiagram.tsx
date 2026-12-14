import { displayName, getVoicing, type Voicing } from '../music/chords.ts';

const STRINGS = 6;
const FRETS = 4;

/** Draws `voicing` if given, otherwise the chord's default shape. */
export function ChordDiagram({ name, voicing, size = 1 }: { name: string; voicing?: Voicing; size?: number }) {
  const v = voicing ?? getVoicing(name);
  if (!v) return null;

  const left = 26;
  const top = 34;
  const sx = 22; // string spacing
  const fy = 30; // fret spacing
  const width = left * 2 + sx * (STRINGS - 1);
  const height = top + fy * FRETS + 14;
  const stringX = (s: number) => left + s * sx;

  // Shapes that fit in the first 4 frets are drawn from the nut; higher ones start at their lowest fret.
  const fretted = v.frets.filter((f) => f > 0);
  const baseFret = Math.max(...fretted) > FRETS ? Math.min(...fretted) : 1;
  const fretY = (fret: number) => top + (fret - baseFret + 0.5) * fy;

  // A barre: index finger holding the same fret on several strings.
  const barreStrings = v.frets
    .map((f, s) => (v.fingers[s] === 1 && f > 0 ? s : -1))
    .filter((s) => s >= 0);
  const barreFret = barreStrings.length > 1 ? v.frets[barreStrings[0]] : null;
  const hasBarre = barreFret !== null && barreStrings.every((s) => v.frets[s] === barreFret);

  return (
    <svg
      className="chord-diagram"
      viewBox={`0 0 ${width} ${height}`}
      width={width * size}
      height={height * size}
      role="img"
      aria-label={`${displayName(name)} chord diagram`}
    >
      {baseFret === 1 ? (
        <rect x={stringX(0)} y={top - 4} width={sx * (STRINGS - 1)} height={5} className="nut" />
      ) : (
        <text x={stringX(0) - 8} y={top + fy * 0.5 + 4} className="base-fret">
          {baseFret}
        </text>
      )}
      {Array.from({ length: FRETS + 1 }, (_, f) => (
        <line key={`f${f}`} x1={stringX(0)} x2={stringX(STRINGS - 1)} y1={top + f * fy} y2={top + f * fy} className="fret" />
      ))}
      {Array.from({ length: STRINGS }, (_, s) => (
        <line key={`s${s}`} x1={stringX(s)} x2={stringX(s)} y1={top} y2={top + FRETS * fy} className="string" />
      ))}
      {hasBarre && (
        <g>
          <rect
            x={stringX(barreStrings[0]) - 9}
            y={fretY(barreFret) - 9}
            width={stringX(barreStrings[barreStrings.length - 1]) - stringX(barreStrings[0]) + 18}
            height={18}
            rx={9}
            className="dot"
          />
          <text x={stringX(barreStrings[0])} y={fretY(barreFret) + 4} className="finger">
            1
          </text>
        </g>
      )}
      {v.frets.map((fret, s) => {
        const x = stringX(s);
        if (fret === -1) {
          return (
            <text key={s} x={x} y={top - 12} className="marker muted">
              ×
            </text>
          );
        }
        if (fret === 0) return <circle key={s} cx={x} cy={top - 16} r={5} className="marker open" />;
        if (hasBarre && barreStrings.includes(s)) return null;
        const y = fretY(fret);
        return (
          <g key={s}>
            <circle cx={x} cy={y} r={9} className="dot" />
            {v.fingers[s] > 0 && (
              <text x={x} y={y + 4} className="finger">
                {v.fingers[s]}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
