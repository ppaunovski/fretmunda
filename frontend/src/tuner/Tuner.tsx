import { useEffect, useRef, useState } from 'react';
import { rms } from '../audio/dsp.ts';
import { playNote } from '../audio/strum.ts';
import { noteName } from '../music/chords.ts';
import { usePersistent } from '../game/storage.ts';
import { centsBetween, detectPitch, freqToMidi, midiToFreqWithA4 } from './pitch.ts';
import { TUNINGS, TUNING_BY_ID } from './tunings.ts';

/** ~85 ms at 48 kHz: 3.5 periods of low E, enough for a stable reading. */
const WINDOW = 4096;
const FRAME_MS = 50;
const MIN_CLARITY = 0.9;
/** Median over this many frames steadies the needle without lagging much. */
const SMOOTH_FRAMES = 5;
const SILENCE_FRAMES = 8;
/** Within this many cents counts as in tune. */
const IN_TUNE_CENTS = 5;
/** In tune for this many frames in a row (~400 ms) marks the string done. */
const TUNED_FRAMES = 8;
const GAUGE_RANGE = 50;

interface Reading {
  freq: number;
  cents: number;
  targetMidi: number;
  /** Which string of the tuning this is (null in chromatic mode). */
  string: number | null;
}

interface Props {
  running: boolean;
  start: () => Promise<boolean>;
  readSamples: (out: Float32Array<ArrayBuffer>) => number | null;
  gate: number;
}

export function Tuner({ running, start, readSamples, gate }: Props) {
  const [prefs, setPrefs] = usePersistent('tuner', { tuningId: 'standard', a4: 440, chromatic: false });
  const [locked, setLocked] = useState<number | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [tuned, setTuned] = useState<boolean[]>(() => Array(6).fill(false));
  const tuning = TUNING_BY_ID.get(prefs.tuningId) ?? TUNINGS[0];

  // Everything the loop needs, kept in refs so the loop doesn't restart on each change.
  const config = useRef({ tuning, a4: prefs.a4, chromatic: prefs.chromatic, locked, gate });
  config.current = { tuning, a4: prefs.a4, chromatic: prefs.chromatic, locked, gate };

  useEffect(() => setTuned(Array(6).fill(false)), [prefs.tuningId, prefs.a4]);

  useEffect(() => {
    if (!running) return;
    const buf = new Float32Array(WINDOW);
    const history: number[] = [];
    const inTuneFrames = Array(6).fill(0);
    let silent = 0;

    const id = window.setInterval(() => {
      const sr = readSamples(buf);
      if (sr === null) return;
      const { tuning, a4, chromatic, locked, gate } = config.current;
      const pitch = rms(buf) >= gate ? detectPitch(buf, sr) : null;

      if (!pitch || pitch.clarity < MIN_CLARITY) {
        if (++silent >= SILENCE_FRAMES) {
          history.length = 0;
          setReading(null);
        }
        return;
      }
      silent = 0;
      history.push(pitch.freq);
      if (history.length > SMOOTH_FRAMES) history.shift();
      const freq = [...history].sort((a, b) => a - b)[Math.floor(history.length / 2)];

      let string: number | null = null;
      let targetMidi: number;
      if (chromatic) {
        targetMidi = Math.round(freqToMidi(freq, a4));
      } else {
        string =
          locked ??
          tuning.strings.reduce(
            (best, midi, i) =>
              Math.abs(centsBetween(freq, midiToFreqWithA4(midi, a4))) <
              Math.abs(centsBetween(freq, midiToFreqWithA4(tuning.strings[best], a4)))
                ? i
                : best,
            0,
          );
        targetMidi = tuning.strings[string];
      }
      const cents = centsBetween(freq, midiToFreqWithA4(targetMidi, a4));
      setReading({ freq, cents, targetMidi, string });

      if (string !== null) {
        const idx = string;
        inTuneFrames[idx] = Math.abs(cents) <= IN_TUNE_CENTS ? inTuneFrames[idx] + 1 : 0;
        if (inTuneFrames[idx] === TUNED_FRAMES) setTuned((t) => t.map((v, i) => (i === idx ? true : v)));
        if (Math.abs(cents) > 15) setTuned((t) => (t[idx] ? t.map((v, i) => (i === idx ? false : v)) : t));
      }
    }, FRAME_MS);
    return () => window.clearInterval(id);
  }, [running, readSamples]);

  const cents = reading?.cents ?? 0;
  const status = !reading
    ? 'idle'
    : Math.abs(cents) <= IN_TUNE_CENTS
      ? 'ok'
      : Math.abs(cents) <= 15
        ? 'close'
        : 'off';
  const allTuned = !prefs.chromatic && tuned.every(Boolean);

  return (
    <div className="tuner">
      <section className="panel tuner-settings">
        <label className="field">
          Tuning
          <select value={prefs.tuningId} onChange={(e) => setPrefs((p) => ({ ...p, tuningId: e.target.value }))}>
            {TUNINGS.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Reference A4
          <input
            type="number"
            min={415}
            max={466}
            step={1}
            value={prefs.a4}
            onChange={(e) => setPrefs((p) => ({ ...p, a4: Math.min(466, Math.max(415, Number(e.target.value) || 440)) }))}
          />
          <span className="value">Hz</span>
        </label>
        <label className="toggle">
          <input
            type="checkbox"
            checked={prefs.chromatic}
            onChange={(e) => setPrefs((p) => ({ ...p, chromatic: e.target.checked }))}
          />
          Chromatic (any note)
        </label>
      </section>

      <section className={`panel tuner-main ${status}`}>
        {!running ? (
          <div className="center">
            <p>Turn on the microphone, then pluck one string at a time.</p>
            <button className="primary" onClick={() => start()}>
              Start microphone
            </button>
          </div>
        ) : (
          <>
            <Gauge cents={reading ? cents : null} status={status} />
            <div className="tuner-note">
              {reading ? (
                <>
                  {noteName(reading.targetMidi)}
                  <sub>{Math.floor(reading.targetMidi / 12) - 1}</sub>
                </>
              ) : (
                <span className="muted">Pluck a string</span>
              )}
            </div>
            <div className="tuner-hint">
              {reading &&
                (status === 'ok'
                  ? '✓ In tune'
                  : cents < 0
                    ? `Tune up ↑  (${Math.round(cents)} ¢)`
                    : `Tune down ↓  (+${Math.round(cents)} ¢)`)}
            </div>
            <div className="muted tuner-freq">
              {reading
                ? `${reading.freq.toFixed(1)} Hz · target ${midiToFreqWithA4(reading.targetMidi, prefs.a4).toFixed(1)} Hz`
                : ' '}
            </div>
          </>
        )}
      </section>

      {!prefs.chromatic && (
        <section className="panel">
          <div className="panel-head">
            <h2>{allTuned ? 'All strings in tune 🎸' : 'Strings'}</h2>
            <button className={`chip ${locked === null ? 'on' : ''}`} onClick={() => setLocked(null)}>
              Auto-detect
            </button>
          </div>
          <div className="strings">
            {tuning.strings.map((midi, i) => (
              <button
                key={i}
                className={`string-btn ${reading?.string === i ? 'active' : ''} ${tuned[i] ? 'tuned' : ''} ${locked === i ? 'locked' : ''}`}
                onClick={() => {
                  setLocked(i);
                  playNote(midi, prefs.a4);
                }}
                title={`String ${6 - i}: lock the tuner to it and play a reference tone`}
              >
                <span className="string-note">
                  {noteName(midi)}
                  <sub>{Math.floor(midi / 12) - 1}</sub>
                </span>
                <span className="string-num">{tuned[i] ? '✓' : `${6 - i}`}</span>
              </button>
            ))}
          </div>
          <p className="muted">
            Click a string to hear its reference note and lock the tuner to it (handy when a string is far off).
          </p>
        </section>
      )}
    </div>
  );
}

/** Semicircular needle gauge: ±50 cents mapped to ±60°. */
function Gauge({ cents, status }: { cents: number | null; status: string }) {
  const cx = 160;
  const cy = 150;
  const r = 120;
  const toAngle = (c: number) => (Math.max(-GAUGE_RANGE, Math.min(GAUGE_RANGE, c)) / GAUGE_RANGE) * 60;
  const point = (deg: number, radius: number) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return [cx + radius * Math.cos(rad), cy + radius * Math.sin(rad)];
  };
  const arc = (from: number, to: number, radius: number) => {
    const [x1, y1] = point(from, radius);
    const [x2, y2] = point(to, radius);
    return `M ${x1} ${y1} A ${radius} ${radius} 0 0 1 ${x2} ${y2}`;
  };
  const okAngle = toAngle(IN_TUNE_CENTS);

  return (
    <svg className={`gauge ${status}`} viewBox="0 0 320 170" role="img" aria-label={cents === null ? 'No pitch' : `${Math.round(cents)} cents`}>
      <path d={arc(-60, 60, r)} className="gauge-track" />
      <path d={arc(-okAngle, okAngle, r)} className="gauge-ok" />
      {Array.from({ length: 11 }, (_, i) => {
        const c = -50 + i * 10;
        const [x1, y1] = point(toAngle(c), r - 10);
        const [x2, y2] = point(toAngle(c), r + (c === 0 ? 8 : 4));
        return <line key={c} x1={x1} y1={y1} x2={x2} y2={y2} className="gauge-tick" />;
      })}
      <text x={point(-60, r + 18)[0]} y={point(-60, r + 18)[1]} className="gauge-label">♭</text>
      <text x={point(60, r + 18)[0]} y={point(60, r + 18)[1]} className="gauge-label">♯</text>
      {cents !== null && (
        <g className="needle" style={{ transform: `rotate(${toAngle(cents)}deg)`, transformOrigin: `${cx}px ${cy}px` }}>
          <line x1={cx} y1={cy} x2={cx} y2={cy - r + 4} />
          <circle cx={cx} cy={cy} r={7} />
        </g>
      )}
    </svg>
  );
}
