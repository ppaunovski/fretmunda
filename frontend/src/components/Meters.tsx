import { NOTE_NAMES } from '../music/chords.ts';

/** Map RMS to 0..1 on a log scale (-60 dBFS .. 0 dBFS). */
export function levelToUnit(rms: number): number {
  const db = 20 * Math.log10(Math.max(rms, 1e-6));
  return Math.min(1, Math.max(0, (db + 60) / 60));
}

export function LevelMeter({ rms, gate, active }: { rms: number; gate: number; active: boolean }) {
  return (
    <div className="level-meter" title="Input level. The line marks the noise gate.">
      <div className={`level-fill ${active ? 'on' : ''}`} style={{ width: `${levelToUnit(rms) * 100}%` }} />
      <div className="level-gate" style={{ left: `${levelToUnit(gate) * 100}%` }} />
    </div>
  );
}

export function ChromaBars({ chroma, highlight, dim }: { chroma: Float32Array; highlight?: number[]; dim?: boolean }) {
  const max = Math.max(...chroma, 1e-6);
  return (
    <div className={`chroma ${dim ? 'dim' : ''}`}>
      {NOTE_NAMES.map((n, i) => (
        <div key={n} className="chroma-col">
          <div className="chroma-track">
            <div
              className={`chroma-bar ${highlight?.includes(i) ? 'hl' : ''}`}
              style={{ height: `${(chroma[i] / max) * 100}%` }}
            />
          </div>
          <span>{n}</span>
        </div>
      ))}
    </div>
  );
}

export function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="stat">
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}
