import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { MatchTracker, NO_MATCH, type Detection, type MatchState } from '../audio/useDetector.ts';
import { VOICINGS, displayName, getVoicing } from '../music/chords.ts';
import { ChordDiagram } from '../components/ChordDiagram.tsx';
import { LevelMeter, Stat } from '../components/Meters.tsx';
import { pickChord } from './picker.ts';
import { useFocusMode } from '../hooks.ts';
import { load, save, usePersistent, type Stats } from './storage.ts';

export interface Settings {
  chords: string[];
  seconds: number;
  rounds: number;
}

export const DEFAULT_SETTINGS: Settings = { chords: ['Em', 'Am', 'C', 'G', 'D', 'A', 'E'], seconds: 5, rounds: 20 };
const FEEDBACK_MS = 800;

type Phase = 'setup' | 'countdown' | 'play' | 'feedback' | 'done';

interface RoundResult {
  chord: string;
  hit: boolean;
  ms: number;
}

interface GameState {
  phase: Phase;
  countdown: number;
  current: string | null;
  next: string | null;
  roundStart: number;
  results: RoundResult[];
  score: number;
  streak: number;
  bestStreak: number;
  lastPoints: number;
}

const INITIAL: GameState = {
  phase: 'setup',
  countdown: 3,
  current: null,
  next: null,
  roundStart: 0,
  results: [],
  score: 0,
  streak: 0,
  bestStreak: 0,
  lastPoints: 0,
};

type Action =
  | { type: 'start'; first: string }
  | { type: 'tick' }
  | { type: 'begin'; next: string; at: number }
  | { type: 'finish'; hit: boolean; at: number; limitMs: number }
  | { type: 'end' }
  | { type: 'quit' };

/** Every 5 chords in a row raises the multiplier by one. */
export const multiplier = (streak: number) => 1 + Math.floor(streak / 5);

function reducer(s: GameState, a: Action): GameState {
  switch (a.type) {
    case 'start':
      return { ...INITIAL, phase: 'countdown', next: a.first };
    case 'tick':
      return { ...s, countdown: s.countdown - 1 };
    case 'begin':
      return { ...s, phase: 'play', current: s.next, next: a.next, roundStart: a.at };
    case 'finish': {
      // Guard: a timeout and a match can land in the same tick.
      if (s.phase !== 'play' || !s.current) return s;
      const ms = a.at - s.roundStart;
      const speedBonus = 100 * Math.max(0, 1 - ms / a.limitMs);
      const points = a.hit ? Math.round((100 + speedBonus) * multiplier(s.streak)) : 0;
      const streak = a.hit ? s.streak + 1 : 0;
      return {
        ...s,
        phase: 'feedback',
        streak,
        bestStreak: Math.max(s.bestStreak, streak),
        score: s.score + points,
        lastPoints: points,
        results: [...s.results, { chord: s.current, hit: a.hit, ms }],
      };
    }
    case 'end':
      return { ...s, phase: 'done' };
    case 'quit':
      return INITIAL;
  }
}

export interface GameProps {
  detection: Detection;
  running: boolean;
  start: () => Promise<boolean>;
  gate: number;
  threshold: number;
  /** Shown at the top of the setup and results screens (the game-mode switch). */
  header?: ReactNode;
}

export function Game({ detection, running, start, gate, threshold, header }: GameProps) {
  const [settings, setSettings] = usePersistent('settings', DEFAULT_SETTINGS);
  const [highScore, setHighScore] = usePersistent('highscore', { score: 0, streak: 0 });
  const [state, dispatch] = useReducer(reducer, INITIAL);
  useFocusMode(state.phase === 'countdown' || state.phase === 'play' || state.phase === 'feedback');
  const [now, setNow] = useState(0);
  const [match, setMatch] = useState<MatchState>(NO_MATCH);
  const tracker = useRef(new MatchTracker());
  const stats = useRef<Stats>(load('stats', {}));

  const limitMs = settings.seconds * 1000;
  const pool = settings.chords;

  const begin = (exclude: string | null) =>
    dispatch({ type: 'begin', next: pickChord(pool, stats.current, [exclude]), at: performance.now() });

  const startGame = async () => {
    if (!running && !(await start())) return;
    dispatch({ type: 'start', first: pickChord(pool, stats.current, []) });
  };

  // Countdown 3, 2, 1, then the first chord.
  useEffect(() => {
    if (state.phase !== 'countdown') return;
    const id = window.setTimeout(() => {
      if (state.countdown > 1) dispatch({ type: 'tick' });
      else begin(state.next);
    }, 1000);
    return () => window.clearTimeout(id);
  }, [state.phase, state.countdown]);

  // New round: forget frames heard for the previous chord.
  useEffect(() => {
    tracker.current.reset();
    setMatch(NO_MATCH);
  }, [state.roundStart]);

  // Clock for the timer bar and timeouts.
  useEffect(() => {
    if (state.phase !== 'play') return;
    const id = window.setInterval(() => setNow(performance.now()), 50);
    return () => window.clearInterval(id);
  }, [state.phase]);

  useEffect(() => {
    if (state.phase === 'play' && now - state.roundStart >= limitMs) {
      dispatch({ type: 'finish', hit: false, at: now, limitMs });
    }
  }, [now, state.phase, state.roundStart, limitMs]);

  // Listen: each analysis frame either moves us closer to a confirmed match or not.
  useEffect(() => {
    if (state.phase !== 'play' || !state.current || !detection.seq) return;
    const m = tracker.current.push(detection, state.current, threshold);
    setMatch(m);
    if (m.matched) dispatch({ type: 'finish', hit: true, at: performance.now(), limitMs });
  }, [detection.seq]);

  // After each round: record stats, then move on.
  useEffect(() => {
    if (state.phase !== 'feedback') return;
    const r = state.results[state.results.length - 1];
    const s = stats.current[r.chord] ?? { attempts: 0, hits: 0, totalHitMs: 0 };
    stats.current = {
      ...stats.current,
      [r.chord]: { attempts: s.attempts + 1, hits: s.hits + (r.hit ? 1 : 0), totalHitMs: s.totalHitMs + (r.hit ? r.ms : 0) },
    };
    save('stats', stats.current);

    const id = window.setTimeout(() => {
      if (state.results.length >= settings.rounds) dispatch({ type: 'end' });
      else begin(state.next);
    }, FEEDBACK_MS);
    return () => window.clearTimeout(id);
  }, [state.phase]);

  useEffect(() => {
    if (state.phase !== 'done') return;
    if (state.score > highScore.score || state.bestStreak > highScore.streak) {
      setHighScore({ score: Math.max(state.score, highScore.score), streak: Math.max(state.bestStreak, highScore.streak) });
    }
  }, [state.phase]);

  if (state.phase === 'setup') {
    return (
      <div className="panel setup">
        {header}
        <ChordPoolPicker pool={pool} onChange={(chords) => setSettings((s) => ({ ...s, chords }))} />
        <label className="field">
          Time per chord
          <input
            type="range"
            min={2}
            max={10}
            step={0.5}
            value={settings.seconds}
            onChange={(e) => setSettings((s) => ({ ...s, seconds: Number(e.target.value) }))}
          />
          <span className="value">{settings.seconds}s</span>
        </label>
        <label className="field">
          Rounds
          <select value={settings.rounds} onChange={(e) => setSettings((s) => ({ ...s, rounds: Number(e.target.value) }))}>
            {[10, 20, 30, 50].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {highScore.score > 0 && (
          <p className="muted">
            Best: {highScore.score} points · longest streak {highScore.streak}
          </p>
        )}
        <button className="primary big" disabled={pool.length < 2} onClick={startGame}>
          {pool.length < 2 ? 'Pick at least 2 chords' : 'Start'}
        </button>
      </div>
    );
  }

  if (state.phase === 'countdown') {
    return (
      <div className="panel center">
        <p className="muted">Get ready. First chord:</p>
        <div className="chord-name">{state.next && displayName(state.next)}</div>
        <div className="countdown">{state.countdown}</div>
      </div>
    );
  }

  if (state.phase === 'done') {
    const hits = state.results.filter((r) => r.hit);
    const avgMs = hits.length ? hits.reduce((a, r) => a + r.ms, 0) / hits.length : 0;
    const byChord = pool
      .map((c) => {
        const rs = state.results.filter((r) => r.chord === c);
        return { chord: c, total: rs.length, hits: rs.filter((r) => r.hit).length };
      })
      .filter((r) => r.total > 0)
      .sort((a, b) => a.hits / a.total - b.hits / b.total);
    const newBest = state.score >= highScore.score && state.score > 0;
    return (
      <div className="panel done">
        {header}
        <h2>{newBest ? 'New high score!' : 'Session complete'}</h2>
        <div className="stats-row">
          <Stat label="Score" value={state.score} />
          <Stat label="Accuracy" value={`${Math.round((hits.length / state.results.length) * 100)}%`} />
          <Stat label="Best streak" value={state.bestStreak} />
          <Stat label="Avg change" value={hits.length ? `${(avgMs / 1000).toFixed(1)}s` : '–'} />
        </div>
        <table className="breakdown">
          <tbody>
            {byChord.map((r) => (
              <tr key={r.chord}>
                <td>{displayName(r.chord)}</td>
                <td>
                  <div className="score-track">
                    <div className="score-bar" style={{ width: `${(r.hits / r.total) * 100}%` }} />
                  </div>
                </td>
                <td className="value">
                  {r.hits}/{r.total}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="actions">
          <button className="primary" onClick={startGame}>
            Play again
          </button>
          <button onClick={() => dispatch({ type: 'quit' })}>Change settings</button>
        </div>
      </div>
    );
  }

  // play / feedback
  const elapsed = state.phase === 'play' ? Math.max(0, now - state.roundStart) : limitMs;
  const remaining = Math.max(0, 1 - elapsed / limitMs);
  const last = state.results[state.results.length - 1];
  const heard = detection.active && detection.best ? detection.best.chord.name : null;

  return (
    <div className="play">
      <div className="hud">
        <Stat label="Score" value={state.score} />
        <Stat label="Streak" value={state.streak > 0 ? `${state.streak} ×${multiplier(state.streak)}` : '0'} />
        <Stat label="Round" value={`${Math.min(state.results.length + 1, settings.rounds)}/${settings.rounds}`} />
      </div>

      <div className={`stage ${state.phase === 'feedback' ? (last?.hit ? 'hit' : 'miss') : ''}`}>
        <div className="chord-name">{state.current && displayName(state.current)}</div>
        {state.current && <ChordDiagram name={state.current} size={1.4} />}
        {state.phase === 'feedback' && last && (
          <div className="feedback">{last.hit ? `✓ +${state.lastPoints}` : "✗ Time's up"}</div>
        )}
      </div>

      <div className="timer">
        <div className="timer-fill" style={{ width: `${remaining * 100}%` }} />
      </div>

      <div className="listen">
        <LevelMeter rms={detection.rms} gate={gate} active={detection.active} />
        <div className="progress">
          <div className="progress-fill" style={{ width: `${match.progress * 100}%` }} />
        </div>
        <span className={`heard ${heard && heard === state.current ? 'ok' : ''}`}>
          {heard ? `Hearing ${heard}` : 'Listening…'}
        </span>
      </div>

      <div className="footer">
        <div className="up-next">
          <span className="muted">Up next</span>
          <strong>{state.next && displayName(state.next)}</strong>
          {state.next && <ChordDiagram name={state.next} size={0.55} />}
        </div>
        <div className="actions">
          <button onClick={() => dispatch({ type: 'finish', hit: false, at: performance.now(), limitMs })}>Skip</button>
          <button onClick={() => dispatch({ type: 'quit' })}>Quit</button>
        </div>
      </div>
    </div>
  );
}

/** Chord chips grouped by difficulty, for choosing which chords a game uses. */
export function ChordPoolPicker({ pool, onChange }: { pool: string[]; onChange: (chords: string[]) => void }) {
  const toggle = (name: string) => onChange(pool.includes(name) ? pool.filter((c) => c !== name) : [...pool, name]);
  return (
    <>
      <h2>Chords to practise</h2>
      {chipGroups(pool).map(([label, names]) => (
        <div key={label} className="level-group">
          <span className="muted">{label}</span>
          <div className="chips">
            {names.map((name) => (
              <button key={name} className={`chip ${pool.includes(name) ? 'on' : ''}`} onClick={() => toggle(name)}>
                {displayName(name)}
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

/** Common barre chords offered in setup (stored with sharps: A# = Bb). */
const BARRE_CHIPS = ['F', 'Bm', 'F#m', 'B', 'C#m', 'A#', 'Gm', 'Cm'];

function chipGroups(pool: string[]): [string, string[]][] {
  const groups: [string, string[]][] = [
    ['Open chords', VOICINGS.filter((v) => v.level === 1).map((v) => v.name)],
    ['Dominant 7ths', VOICINGS.filter((v) => v.level === 2).map((v) => v.name)],
    ['Barre chords', BARRE_CHIPS],
  ];
  const listed = new Set(groups.flatMap(([, names]) => names));
  // Chords added from the Library or Song mode that aren't in any group above.
  const others = pool.filter((c) => !listed.has(c) && getVoicing(c));
  if (others.length) groups.push(['From library & songs', others]);
  return groups;
}
