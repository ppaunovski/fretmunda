import { useEffect, useReducer, useRef, useState } from 'react';
import { MatchTracker, NO_MATCH, type MatchState } from '../audio/useDetector.ts';
import { displayName } from '../music/chords.ts';
import { ChordDiagram } from '../components/ChordDiagram.tsx';
import { LevelMeter, Stat } from '../components/Meters.tsx';
import { ChordPoolPicker, DEFAULT_SETTINGS, type GameProps } from './Game.tsx';
import { pickChord } from './picker.ts';
import { useFocusMode } from '../hooks.ts';
import { load, save, usePersistent, type Stats } from './storage.ts';

/**
 * Survival: one shared clock instead of fixed rounds. The pool drains while you play;
 * every few correct chords in a row win time back, so a good player can go forever.
 * Each level (every 10 chords) multiplies points but shrinks the time bonus.
 */

interface SurvivalSettings {
  startSeconds: number;
  bonusSeconds: number;
  /** Correct chords in a row needed for a time bonus. */
  bonusEvery: number;
}

const DEFAULT_SURVIVAL: SurvivalSettings = { startSeconds: 20, bonusSeconds: 5, bonusEvery: 3 };

const CHORDS_PER_LEVEL = 10;
/** Time bonus shrinks this much per level, down to MIN_BONUS. */
const BONUS_DECAY = 0.5;
const MIN_BONUS = 2;
/** Changing within this time earns an extra second. */
const QUICK_MS = 1500;
const QUICK_BONUS = 1;
const SKIP_PENALTY = 3;
/** The pool can't grow beyond this, so there's always pressure. */
const MAX_POOL_SECONDS = 60;
const FEEDBACK_MS = 350;
const LOW_TIME_MS = 5000;

type Phase = 'setup' | 'countdown' | 'play' | 'feedback' | 'over';

interface Hit {
  chord: string;
  ms: number;
}

interface Popup {
  id: number;
  text: string;
  kind: 'gain' | 'loss' | 'level';
}

interface State {
  phase: Phase;
  countdown: number;
  current: string | null;
  next: string | null;
  roundStart: number;
  poolMs: number;
  elapsedMs: number;
  streak: number;
  bestStreak: number;
  score: number;
  hits: Hit[];
  skips: string[];
  popups: Popup[];
  lastHit: boolean;
}

const INITIAL: State = {
  phase: 'setup',
  countdown: 3,
  current: null,
  next: null,
  roundStart: 0,
  poolMs: 0,
  elapsedMs: 0,
  streak: 0,
  bestStreak: 0,
  score: 0,
  hits: [],
  skips: [],
  popups: [],
  lastHit: false,
};

type Action =
  | { type: 'start'; first: string; poolMs: number }
  | { type: 'tick' }
  | { type: 'begin'; next: string; at: number }
  | { type: 'drain'; ms: number }
  | { type: 'hit'; at: number; cfg: SurvivalSettings }
  | { type: 'skip' }
  | { type: 'remove-popup'; id: number }
  | { type: 'quit' };

export const levelOf = (chords: number) => 1 + Math.floor(chords / CHORDS_PER_LEVEL);
export const bonusAt = (level: number, base: number) => Math.max(MIN_BONUS, base - BONUS_DECAY * (level - 1));

let popupId = 0;
const popup = (text: string, kind: Popup['kind']): Popup => ({ id: ++popupId, text, kind });

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'start':
      return { ...INITIAL, phase: 'countdown', next: a.first, poolMs: a.poolMs };
    case 'tick':
      return { ...s, countdown: s.countdown - 1 };
    case 'begin':
      return { ...s, phase: 'play', current: s.next, next: a.next, roundStart: a.at };
    case 'drain': {
      if (s.phase !== 'play') return s;
      const poolMs = Math.max(0, s.poolMs - a.ms);
      return { ...s, poolMs, elapsedMs: s.elapsedMs + a.ms, phase: poolMs === 0 ? 'over' : s.phase };
    }
    case 'hit': {
      if (s.phase !== 'play' || !s.current) return s;
      const ms = a.at - s.roundStart;
      const hits = [...s.hits, { chord: s.current, ms }];
      const streak = s.streak + 1;
      const level = levelOf(hits.length);
      const popups = [...s.popups];
      let gain = 0;
      if (streak % a.cfg.bonusEvery === 0) {
        const bonus = bonusAt(level, a.cfg.bonusSeconds);
        gain += bonus;
        popups.push(popup(`+${bonus}s streak bonus`, 'gain'));
      }
      if (ms < QUICK_MS) {
        gain += QUICK_BONUS;
        popups.push(popup(`+${QUICK_BONUS}s quick change`, 'gain'));
      }
      if (level > levelOf(s.hits.length)) popups.push(popup(`Level ${level}!`, 'level'));
      const points = Math.round((100 + (ms < QUICK_MS ? 50 : 0)) * level);
      return {
        ...s,
        phase: 'feedback',
        hits,
        streak,
        bestStreak: Math.max(s.bestStreak, streak),
        score: s.score + points,
        poolMs: Math.min(MAX_POOL_SECONDS * 1000, s.poolMs + gain * 1000),
        popups,
        lastHit: true,
      };
    }
    case 'skip': {
      if (s.phase !== 'play' || !s.current) return s;
      const poolMs = Math.max(0, s.poolMs - SKIP_PENALTY * 1000);
      return {
        ...s,
        // A skip that empties the clock ends the run.
        phase: poolMs === 0 ? 'over' : 'feedback',
        streak: 0,
        skips: [...s.skips, s.current],
        poolMs,
        popups: [...s.popups, popup(`−${SKIP_PENALTY}s skipped`, 'loss')],
        lastHit: false,
      };
    }
    case 'remove-popup':
      return { ...s, popups: s.popups.filter((p) => p.id !== a.id) };
    case 'quit':
      return INITIAL;
  }
}

interface Best {
  chords: number;
  score: number;
  seconds: number;
}

export function Survival({ detection, running, start, gate, threshold, header }: GameProps) {
  const [settings, setSettings] = usePersistent('settings', DEFAULT_SETTINGS);
  const [cfg, setCfg] = usePersistent('survival', DEFAULT_SURVIVAL);
  const [best, setBest] = usePersistent<Best>('survival-best', { chords: 0, score: 0, seconds: 0 });
  const [state, dispatch] = useReducer(reducer, INITIAL);
  useFocusMode(state.phase === 'countdown' || state.phase === 'play' || state.phase === 'feedback');
  const [match, setMatch] = useState<MatchState>(NO_MATCH);
  const [record, setRecord] = useState(false);
  const tracker = useRef(new MatchTracker());
  const stats = useRef<Stats>(load('stats', {}));
  const pool = settings.chords;

  const recordStat = (chord: string, hit: boolean, ms: number) => {
    const s = stats.current[chord] ?? { attempts: 0, hits: 0, totalHitMs: 0 };
    stats.current = {
      ...stats.current,
      [chord]: { attempts: s.attempts + 1, hits: s.hits + (hit ? 1 : 0), totalHitMs: s.totalHitMs + (hit ? ms : 0) },
    };
    save('stats', stats.current);
  };

  const begin = (exclude: string | null) =>
    dispatch({ type: 'begin', next: pickChord(pool, stats.current, [exclude]), at: performance.now() });

  const startGame = async () => {
    if (!running && !(await start())) return;
    setRecord(false);
    dispatch({ type: 'start', first: pickChord(pool, stats.current, []), poolMs: cfg.startSeconds * 1000 });
  };

  useEffect(() => {
    if (state.phase !== 'countdown') return;
    const id = window.setTimeout(() => (state.countdown > 1 ? dispatch({ type: 'tick' }) : begin(state.next)), 1000);
    return () => window.clearTimeout(id);
  }, [state.phase, state.countdown]);

  useEffect(() => {
    tracker.current.reset();
    setMatch(NO_MATCH);
  }, [state.roundStart]);

  // The clock only runs while a chord is up, not during the short feedback flash.
  useEffect(() => {
    if (state.phase !== 'play') return;
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      dispatch({ type: 'drain', ms: now - last });
      last = now;
    }, 50);
    return () => window.clearInterval(id);
  }, [state.phase]);

  useEffect(() => {
    if (state.phase !== 'play' || !state.current || !detection.seq) return;
    const m = tracker.current.push(detection, state.current, threshold);
    setMatch(m);
    if (m.matched) dispatch({ type: 'hit', at: performance.now(), cfg });
  }, [detection.seq]);

  useEffect(() => {
    if (state.phase !== 'feedback') return;
    if (state.lastHit) {
      const h = state.hits[state.hits.length - 1];
      recordStat(h.chord, true, h.ms);
    } else {
      recordStat(state.skips[state.skips.length - 1], false, 0);
    }
    const id = window.setTimeout(() => begin(state.next), FEEDBACK_MS);
    return () => window.clearTimeout(id);
  }, [state.phase, state.hits.length, state.skips.length]);

  // Each popup ("+5s streak bonus") removes itself after its animation. No sound: the mic would hear it.
  const scheduled = useRef(new Set<number>());
  useEffect(() => {
    for (const p of state.popups) {
      if (scheduled.current.has(p.id)) continue;
      scheduled.current.add(p.id);
      window.setTimeout(() => {
        scheduled.current.delete(p.id);
        dispatch({ type: 'remove-popup', id: p.id });
      }, 1400);
    }
  }, [state.popups]);

  useEffect(() => {
    if (state.phase !== 'over') return;
    const run = { chords: state.hits.length, score: state.score, seconds: state.elapsedMs / 1000 };
    if (run.chords > best.chords || run.score > best.score) {
      setRecord(true);
      setBest({ chords: Math.max(run.chords, best.chords), score: Math.max(run.score, best.score), seconds: Math.max(run.seconds, best.seconds) });
    }
  }, [state.phase]);

  // Skip from the keyboard with S.
  useEffect(() => {
    if (state.phase !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 's' || e.key === 'S') dispatch({ type: 'skip' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state.phase]);

  if (state.phase === 'setup') {
    return (
      <div className="panel setup">
        {header}
        <p className="muted survival-rules">
          The clock drains while you play. Every <strong>{cfg.bonusEvery}</strong> chords in a row win{' '}
          <strong>+{cfg.bonusSeconds}s</strong>, a change under 1.5 s adds +1s, and skipping costs {SKIP_PENALTY}s. Every{' '}
          {CHORDS_PER_LEVEL} chords you level up: more points, but a smaller time bonus. How long can you last?
        </p>
        <ChordPoolPicker pool={pool} onChange={(chords) => setSettings((s) => ({ ...s, chords }))} />
        <label className="field">
          Starting time
          <input
            type="range"
            min={10}
            max={60}
            step={5}
            value={cfg.startSeconds}
            onChange={(e) => setCfg((c) => ({ ...c, startSeconds: Number(e.target.value) }))}
          />
          <span className="value">{cfg.startSeconds}s</span>
        </label>
        <label className="field">
          Streak bonus
          <input
            type="range"
            min={2}
            max={10}
            step={1}
            value={cfg.bonusSeconds}
            onChange={(e) => setCfg((c) => ({ ...c, bonusSeconds: Number(e.target.value) }))}
          />
          <span className="value">+{cfg.bonusSeconds}s</span>
        </label>
        <label className="field">
          Bonus every
          <select value={cfg.bonusEvery} onChange={(e) => setCfg((c) => ({ ...c, bonusEvery: Number(e.target.value) }))}>
            {[2, 3, 4, 5].map((n) => (
              <option key={n} value={n}>
                {n} chords in a row
              </option>
            ))}
          </select>
        </label>
        {best.chords > 0 && (
          <p className="muted">
            Best run: {best.chords} chords · {best.score} points · {best.seconds.toFixed(0)}s survived
          </p>
        )}
        <button className="primary big" disabled={pool.length < 2} onClick={startGame}>
          {pool.length < 2 ? 'Pick at least 2 chords' : 'Start survival'}
        </button>
      </div>
    );
  }

  if (state.phase === 'countdown') {
    return (
      <div className="panel center">
        <p className="muted">
          {cfg.startSeconds}s on the clock. First chord:
        </p>
        <div className="chord-name">{state.next && displayName(state.next)}</div>
        <div className="countdown">{state.countdown}</div>
      </div>
    );
  }

  if (state.phase === 'over') {
    const avg = state.hits.length ? state.hits.reduce((a, h) => a + h.ms, 0) / state.hits.length : 0;
    const byChord = new Map<string, number[]>();
    for (const h of state.hits) byChord.set(h.chord, [...(byChord.get(h.chord) ?? []), h.ms]);
    const slowest = [...byChord]
      .map(([chord, times]) => ({ chord, avg: times.reduce((a, b) => a + b, 0) / times.length, count: times.length }))
      .sort((a, b) => b.avg - a.avg);
    const maxAvg = slowest[0]?.avg ?? 1;
    return (
      <div className="panel done">
        {header}
        <h2>{record ? 'New record!' : "Time's up"}</h2>
        <div className="stats-row">
          <Stat label="Chords" value={state.hits.length} />
          <Stat label="Score" value={state.score} />
          <Stat label="Survived" value={`${(state.elapsedMs / 1000).toFixed(0)}s`} />
          <Stat label="Level" value={levelOf(state.hits.length)} />
        </div>
        <div className="stats-row">
          <Stat label="Best streak" value={state.bestStreak} />
          <Stat label="Avg change" value={state.hits.length ? `${(avg / 1000).toFixed(1)}s` : '–'} />
          <Stat label="Skipped" value={state.skips.length} />
        </div>
        {slowest.length > 0 && (
          <>
            <span className="muted">Average change time per chord (slowest first: practise these)</span>
            <table className="breakdown">
              <tbody>
                {slowest.map((r) => (
                  <tr key={r.chord}>
                    <td>{displayName(r.chord)}</td>
                    <td>
                      <div className="score-track">
                        <div className="score-bar slow" style={{ width: `${(r.avg / maxAvg) * 100}%` }} />
                      </div>
                    </td>
                    <td className="value">{(r.avg / 1000).toFixed(1)}s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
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
  const level = levelOf(state.hits.length);
  const seconds = state.poolMs / 1000;
  const low = state.poolMs < LOW_TIME_MS;
  const heard = detection.active && detection.best ? detection.best.chord.name : null;
  const towardsBonus = state.streak % cfg.bonusEvery;
  const toNextLevel = CHORDS_PER_LEVEL - (state.hits.length % CHORDS_PER_LEVEL);

  return (
    <div className="play survival">
      <div className="hud">
        <Stat label="Chords" value={state.hits.length} />
        <Stat label="Score" value={state.score} />
        <Stat label={`Level · ${toNextLevel} to next`} value={level} />
        <Stat label="Streak" value={state.streak} />
      </div>

      <div className={`clock ${low ? 'low' : ''}`}>
        <div className="clock-time">{seconds.toFixed(1)}s</div>
        <div className="clock-bar">
          <div className="clock-fill" style={{ width: `${Math.min(100, (state.poolMs / (MAX_POOL_SECONDS * 1000)) * 100)}%` }} />
        </div>
        <div className="bonus-pips" title={`${cfg.bonusEvery} in a row = +${bonusAt(level, cfg.bonusSeconds)}s`}>
          {Array.from({ length: cfg.bonusEvery }, (_, i) => (
            <span key={i} className={i < towardsBonus ? 'on' : ''} />
          ))}
          <span className="muted">+{bonusAt(level, cfg.bonusSeconds)}s</span>
        </div>
        <div className="popups">
          {state.popups.slice(-3).map((p) => (
            <div key={p.id} className={`popup ${p.kind}`}>
              {p.text}
            </div>
          ))}
        </div>
      </div>

      <div className={`stage ${state.phase === 'feedback' ? (state.lastHit ? 'hit' : 'miss') : ''}`}>
        <div className="chord-name">{state.current && displayName(state.current)}</div>
        {state.current && <ChordDiagram name={state.current} size={1.4} />}
      </div>

      <div className="listen">
        <LevelMeter rms={detection.rms} gate={gate} active={detection.active} />
        <div className="progress">
          <div className="progress-fill" style={{ width: `${match.progress * 100}%` }} />
        </div>
        <span className={`heard ${heard && heard === state.current ? 'ok' : ''}`}>
          {heard ? `Hearing ${displayName(heard)}` : 'Listening…'}
        </span>
      </div>

      <div className="footer">
        <div className="up-next">
          <span className="muted">Up next</span>
          <strong>{state.next && displayName(state.next)}</strong>
          {state.next && <ChordDiagram name={state.next} size={0.55} />}
        </div>
        <div className="actions">
          <button onClick={() => dispatch({ type: 'skip' })} title="Skip this chord (S)">
            Skip −{SKIP_PENALTY}s
          </button>
          <button onClick={() => dispatch({ type: 'quit' })}>Quit</button>
        </div>
      </div>
    </div>
  );
}
