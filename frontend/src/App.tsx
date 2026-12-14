import { useState, type ReactNode } from 'react';
import { useDetector } from './audio/useDetector.ts';
import { Calibrate } from './components/Calibrate.tsx';
import { Game, DEFAULT_SETTINGS, type Settings } from './game/Game.tsx';
import { Survival } from './game/Survival.tsx';
import { load, save, usePersistent } from './game/storage.ts';
import { SongMode } from './song/SongMode.tsx';
import { Library } from './library/Library.tsx';
import { Tuner } from './tuner/Tuner.tsx';
import { ScalesTab } from './fretboard/ScalesTab.tsx';
import { useWakeLock } from './hooks.ts';

type Tab = 'train' | 'song' | 'library' | 'scales' | 'tuner' | 'calibrate';

const icon = (d: ReactNode) => (
  <svg className="tab-icon" viewBox="0 0 24 24" aria-hidden="true">
    {d}
  </svg>
);

/** `short` is the label under the icon in the phone tab bar. */
const TABS: { id: Tab; label: string; short: string; icon: ReactNode }[] = [
  { id: 'train', label: 'Train', short: 'Train', icon: icon(<><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l6-3.5z" /></>) },
  { id: 'song', label: 'Song', short: 'Song', icon: icon(<><path d="M9 18V5l11-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="17" cy="16" r="3" /></>) },
  { id: 'library', label: 'Library', short: 'Chords', icon: icon(<><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M9 3v18M14 3v18M4 9h16M4 15h16" /></>) },
  { id: 'scales', label: 'Scales', short: 'Scales', icon: icon(<><path d="M3 6h18M3 10h18M3 14h18M3 18h18" /><circle cx="8" cy="10" r="1.6" /><circle cx="15" cy="14" r="1.6" /><circle cx="11" cy="6" r="1.6" /></>) },
  { id: 'tuner', label: 'Tuner', short: 'Tuner', icon: icon(<><path d="M4 17a8 8 0 1 1 16 0" /><path d="M12 17l4-6" /></>) },
  { id: 'calibrate', label: 'Mic & calibration', short: 'Setup', icon: icon(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M6 11a6 6 0 0 0 12 0M12 17v4" /></>) },
];

export function App() {
  const [tab, setTab] = useState<Tab>('train');
  const [audio, setAudio] = usePersistent('audio', { gate: 0.01, threshold: 0.82, keepAwake: true });
  const [gameMode, setGameMode] = usePersistent<{ mode: 'classic' | 'survival' }>('game-mode', { mode: 'classic' });
  const [songListening, setSongListening] = useState(false);
  const { running, error, detection, start, stop, readSamples } = useDetector(audio.gate);
  // Keep the phone screen on whenever the app is listening (mic or a captured tab).
  const wakeLock = useWakeLock(audio.keepAwake && (running || songListening));

  const practise = (chords: string[]) => {
    save<Settings>('settings', { ...load('settings', DEFAULT_SETTINGS), chords });
    setTab('train');
  };

  const gameProps = {
    detection,
    running,
    start: () => start(),
    gate: audio.gate,
    threshold: audio.threshold,
    header: (
      <div className="segmented mode-switch">
        <button className={gameMode.mode === 'classic' ? 'on' : ''} onClick={() => setGameMode({ mode: 'classic' })}>
          Classic <span className="hide-narrow">· fixed rounds</span>
        </button>
        <button className={gameMode.mode === 'survival' ? 'on' : ''} onClick={() => setGameMode({ mode: 'survival' })}>
          Survival <span className="hide-narrow">· beat the clock</span>
        </button>
      </div>
    ),
  };

  return (
    <div className="app">
      <header>
        <h1>Chord Trainer</h1>
        <nav className="tabs">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)} aria-label={t.label}>
              {t.icon}
              <span className="tab-label">{t.label}</span>
              <span className="tab-short">{t.short}</span>
            </button>
          ))}
        </nav>
        <button
          className={`mic ${running ? 'live' : ''}`}
          onClick={() => (running ? stop() : start())}
          title={wakeLock === 'on' ? 'Screen stays on while listening' : undefined}
        >
          {running ? '● Mic on' : 'Mic off'}
          {wakeLock === 'on' && <span className="awake" aria-label="Screen kept awake">☀</span>}
        </button>
      </header>

      {error && <div className="error">{error}</div>}

      <main>
        {/* Song mode stays mounted so a capture keeps running and its chart survives tab switches. */}
        <div hidden={tab !== 'song'}>
          <SongMode onPractise={practise} onListeningChange={setSongListening} />
        </div>
        {tab === 'library' && <Library />}
        {tab === 'scales' && <ScalesTab />}
        {tab === 'tuner' && <Tuner running={running} start={() => start()} readSamples={readSamples} gate={audio.gate} />}
        {tab === 'train' &&
          (gameMode.mode === 'survival' ? <Survival key="survival" {...gameProps} /> : <Game key="classic" {...gameProps} />)}
        {tab === 'calibrate' && (
          <Calibrate
            detection={detection}
            running={running}
            start={start}
            gate={audio.gate}
            setGate={(gate) => setAudio((a) => ({ ...a, gate }))}
            threshold={audio.threshold}
            setThreshold={(threshold) => setAudio((a) => ({ ...a, threshold }))}
            keepAwake={audio.keepAwake}
            setKeepAwake={(keepAwake) => setAudio((a) => ({ ...a, keepAwake }))}
            wakeLock={wakeLock}
          />
        )}
      </main>
    </div>
  );
}
