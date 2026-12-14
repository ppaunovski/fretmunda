import { useEffect, useRef, useState } from 'react';
import { AudioListener, ONSET_HOP, captureTabAudio } from '../audio/listener.ts';
import { FRAME_MS } from '../audio/useDetector.ts';
import { displayName, transpose } from '../music/chords.ts';
import { ChordDiagram } from '../components/ChordDiagram.tsx';
import { LevelMeter, Stat } from '../components/Meters.tsx';
import { ChordSegmenter, chordChart, chordDurations, detectKey, suggestCapo, type Segment } from './segmenter.ts';
import { TempoTracker } from './tempo.ts';

/** Captured tab audio is clean digital sound, so a fixed low gate (-50 dBFS) works. */
const TAB_GATE = 0.003;
/** The 340 ms analysis window plus smoothing makes us hear changes this late; shift times back. */
const ANALYSIS_LAG = 0.35;
const PX_PER_SECOND = 36;

interface View {
  segments: Segment[];
  current: string | null;
  rms: number;
  elapsed: number;
  bpm: number | null;
  key: string | null;
}

const EMPTY_VIEW: View = { segments: [], current: null, rms: 0, elapsed: 0, bpm: null, key: null };

interface Props {
  onPractise: (chords: string[]) => void;
  /** Lets the app keep the screen awake while a tab is being analysed. */
  onListeningChange?: (listening: boolean) => void;
}

export function SongMode({ onPractise, onListeningChange }: Props) {
  const [status, setStatus] = useState<'idle' | 'listening' | 'stopped'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(EMPTY_VIEW);
  const [useCapo, setUseCapo] = useState(true);
  const listener = useRef(new AudioListener());
  const timeline = useRef<HTMLDivElement>(null);

  const listen = async () => {
    setError(null);
    let stream: MediaStream;
    try {
      stream = await captureTabAudio();
    } catch (e) {
      setError(describeCaptureError(e));
      return;
    }

    const segmenter = new ChordSegmenter();
    let tempo: TempoTracker | null = null;
    let bpm: number | null = null;
    let lastTempoAt = 0;
    const t0 = performance.now();

    await listener.current.attach(stream, (energy) => tempo?.push(energy));
    tempo = new TempoTracker(listener.current.sampleRate, ONSET_HOP);
    setStatus('listening');
    setView(EMPTY_VIEW);

    // "Stop sharing" in Chrome's bar ends the tracks.
    stream.getTracks().forEach((t) => t.addEventListener('ended', () => stop()));

    const id = window.setInterval(() => {
      const frame = listener.current.read();
      if (!frame) return;
      const elapsed = (performance.now() - t0) / 1000;
      const t = Math.max(0, elapsed - ANALYSIS_LAG);
      segmenter.push(frame.chroma, frame.rms >= TAB_GATE, t);
      if (elapsed - lastTempoAt > 1) {
        lastTempoAt = elapsed;
        bpm = tempo?.estimate() ?? bpm;
      }
      setView({
        segments: segmenter.segments.map((s) => ({ ...s })),
        current: segmenter.current,
        rms: frame.rms,
        elapsed,
        bpm,
        key: detectKey(segmenter.songChroma),
      });
    }, FRAME_MS);
    stopTimer.current = () => window.clearInterval(id);
  };

  const stopTimer = useRef<() => void>(() => {});
  const stop = () => {
    stopTimer.current();
    stopTimer.current = () => {};
    listener.current.stop();
    setStatus((s) => (s === 'listening' ? 'stopped' : s));
  };

  useEffect(() => () => stop(), []);
  useEffect(() => onListeningChange?.(status === 'listening'), [status]);

  // Keep the newest chord in view.
  useEffect(() => {
    const el = timeline.current;
    if (el && status === 'listening') el.scrollLeft = el.scrollWidth;
  }, [view, status]);

  if (status === 'idle') {
    return (
      <div className="panel song-intro">
        <h2>Find the chords of a song</h2>
        <ol>
          <li>Open the song in another tab (YouTube, Spotify web, anything that plays audio).</li>
          <li>
            Click <strong>Listen to a tab</strong>, pick that tab, and make sure <strong>Also share tab audio</strong> is on.
          </li>
          <li>Play the song. Chords appear as they're heard. Stop when you're done to see the full chart.</li>
        </ol>
        <p className="muted">
          Works in Chrome and Edge (Firefox and Safari can't share tab audio). Detection covers major and minor chords
          and is most accurate on songs where guitar or piano carries the harmony.
        </p>
        {error && <div className="error">{error}</div>}
        <button className="primary big" onClick={listen}>
          Listen to a tab
        </button>
      </div>
    );
  }

  const durations = chordDurations(view.segments);
  const capo = suggestCapo(durations);
  const capoOn = useCapo && capo.capo > 0;
  /** The shape to play for a sounding chord, given the capo. */
  const shape = (chord: string) => (capoOn ? transpose(chord, -capo.capo) : chord);
  const beatSec = view.bpm ? 60 / view.bpm : null;
  const chart = chordChart(view.segments);
  const previous = chart.filter((s) => s.chord !== view.current).at(-1)?.chord ?? null;

  return (
    <div className="song">
      <div className="hud">
        <Stat label="Time" value={formatTime(view.elapsed)} />
        <Stat label="Tempo" value={view.bpm ? `${Math.round(view.bpm)} BPM` : '…'} />
        <Stat label="Key" value={view.key ? displayName(view.key.split(' ')[0]) + ' ' + view.key.split(' ')[1] : '…'} />
        <Stat label="Capo" value={capo.capo > 0 ? `Fret ${capo.capo}` : 'None'} />
      </div>

      {status === 'listening' && (
        <div className="stage now-playing">
          <div className="now-text">
            <span className="muted">Now</span>
            <div className="chord-name">{view.current ? displayName(shape(view.current)) : '–'}</div>
            {previous && <span className="muted">after {displayName(shape(previous))}</span>}
          </div>
          {view.current && <ChordDiagram name={shape(view.current)} size={1.3} />}
        </div>
      )}

      {status === 'listening' && <LevelMeter rms={view.rms} gate={TAB_GATE} active={view.rms >= TAB_GATE} />}

      <section className="panel">
        <div className="panel-head">
          <h2>Chord timeline</h2>
          {capo.capo > 0 && (
            <label className="toggle">
              <input type="checkbox" checked={useCapo} onChange={(e) => setUseCapo(e.target.checked)} />
              Show shapes for capo {capo.capo}
            </label>
          )}
        </div>
        <div className="timeline" ref={timeline}>
          {chart.length === 0 && <span className="muted">Waiting for music…</span>}
          {chart.map((s, i) => {
            const seconds = s.end - s.start;
            const beats = beatSec ? Math.max(1, Math.round(seconds / beatSec)) : null;
            return (
              <div
                key={i}
                className={`block ${status === 'listening' && i === chart.length - 1 ? 'live' : ''}`}
                style={{ width: Math.max(44, seconds * PX_PER_SECOND) }}
                title={`${formatTime(s.start)} – ${formatTime(s.end)}`}
              >
                <strong>{displayName(shape(s.chord!))}</strong>
                <span>{beats ? `${beats} beat${beats > 1 ? 's' : ''}` : `${seconds.toFixed(1)}s`}</span>
              </div>
            );
          })}
        </div>
      </section>

      {durations.length > 0 && (
        <section className="panel">
          <h2>Chords in this song</h2>
          <div className="song-chords">
            {durations.slice(0, 10).map(([chord, secs]) => (
              <div key={chord} className="song-chord">
                <strong>{displayName(shape(chord))}</strong>
                <ChordDiagram name={shape(chord)} size={0.7} />
                <span className="muted">{Math.round(secs)}s</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="actions">
        {status === 'listening' ? (
          <button onClick={stop}>Stop</button>
        ) : (
          <>
            <button
              className="primary"
              disabled={durations.length < 2}
              onClick={() => onPractise([...new Set(durations.slice(0, 8).map(([c]) => shape(c)))])}
            >
              Practise these chords
            </button>
            <button onClick={() => navigator.clipboard?.writeText(chartText(chart, shape, beatSec))}>Copy chart</button>
            <button onClick={listen}>Listen again</button>
          </>
        )}
      </div>
      {status === 'stopped' && capoOn && (
        <p className="muted">Shapes are shown for capo on fret {capo.capo}; they sound as the original chords.</p>
      )}
    </div>
  );
}

function chartText(chart: Segment[], shape: (c: string) => string, beatSec: number | null): string {
  return chart
    .map((s) => {
      const beats = beatSec ? Math.max(1, Math.round((s.end - s.start) / beatSec)) : null;
      return `${formatTime(s.start)}  ${displayName(shape(s.chord!))}${beats ? ` (${beats})` : ''}`;
    })
    .join('\n');
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function describeCaptureError(e: unknown): string {
  if (e instanceof Error && e.message === 'NO_AUDIO') {
    return 'That share had no audio. Pick a browser tab (not a window or screen) and turn on "Also share tab audio".';
  }
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Sharing was cancelled.';
  if (e instanceof TypeError || (e instanceof DOMException && e.name === 'NotSupportedError')) {
    return 'This browser cannot share tab audio. Use Chrome or Edge.';
  }
  return `Could not capture the tab: ${e instanceof Error ? e.message : String(e)}`;
}
