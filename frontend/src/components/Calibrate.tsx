import { useEffect, useRef, useState } from 'react';
import { MatchTracker, NO_MATCH, type Detection, type MatchState } from '../audio/useDetector.ts';
import { listInputs } from '../audio/listener.ts';
import type { WakeLockState } from '../hooks.ts';
import { TEMPLATE_BY_NAME, VOICINGS } from '../music/chords.ts';
import { ChordDiagram } from './ChordDiagram.tsx';
import { ChromaBars, LevelMeter } from './Meters.tsx';

interface Props {
  detection: Detection;
  running: boolean;
  start: (deviceId?: string) => Promise<boolean>;
  gate: number;
  setGate: (v: number) => void;
  threshold: number;
  setThreshold: (v: number) => void;
  keepAwake: boolean;
  setKeepAwake: (v: boolean) => void;
  wakeLock: WakeLockState;
}

const WAKE_STATUS: Record<WakeLockState, string> = {
  on: 'active now',
  off: 'turns on while the mic is listening',
  unsupported: 'not supported in this browser (needs HTTPS and a recent Chrome, Edge or Safari 16.4+)',
};

function KeepAwake({ keepAwake, setKeepAwake, wakeLock }: Pick<Props, 'keepAwake' | 'setKeepAwake' | 'wakeLock'>) {
  return (
    <label className="toggle keep-awake">
      <input type="checkbox" checked={keepAwake} onChange={(e) => setKeepAwake(e.target.checked)} />
      Keep the screen on while listening
      <span className="muted">· {keepAwake ? WAKE_STATUS[wakeLock] : 'off'}</span>
    </label>
  );
}

export function Calibrate({ detection, running, start, gate, setGate, threshold, setThreshold, keepAwake, setKeepAwake, wakeLock }: Props) {
  const [target, setTarget] = useState('G');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [match, setMatch] = useState<MatchState>(NO_MATCH);
  const tracker = useRef(new MatchTracker());

  useEffect(() => {
    if (running) listInputs().then(setDevices).catch(() => setDevices([]));
  }, [running]);

  useEffect(() => tracker.current.reset(), [target]);
  useEffect(() => {
    if (detection.seq) setMatch(tracker.current.push(detection, target, threshold));
  }, [detection, target, threshold]);

  if (!running) {
    return (
      <div className="panel center">
        <p>Turn on the microphone to see what the app hears.</p>
        <button className="primary" onClick={() => start()}>
          Start microphone
        </button>
        <KeepAwake keepAwake={keepAwake} setKeepAwake={setKeepAwake} wakeLock={wakeLock} />
      </div>
    );
  }

  const { best, active } = detection;
  const targetPcs = TEMPLATE_BY_NAME.get(target)?.pitchClasses;

  return (
    <div className="calibrate">
      <section className="panel">
        <h2>Input</h2>
        {devices.length > 1 && (
          <label className="field">
            Device
            <select
              value={deviceId}
              onChange={(e) => {
                setDeviceId(e.target.value);
                void start(e.target.value || undefined);
              }}
            >
              <option value="">Default</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || 'Input ' + d.deviceId.slice(0, 6)}
                </option>
              ))}
            </select>
          </label>
        )}
        <LevelMeter rms={detection.rms} gate={gate} active={active} />
        <label className="field">
          Noise gate <span className="muted">raise it until the bar stays grey while you're silent</span>
          <input
            type="range"
            min={-60}
            max={-10}
            step={1}
            value={Math.round(20 * Math.log10(gate))}
            onChange={(e) => setGate(10 ** (Number(e.target.value) / 20))}
          />
          <span className="value">{Math.round(20 * Math.log10(gate))} dB</span>
        </label>
        <label className="field">
          Strictness <span className="muted">how closely the sound must match the chord</span>
          <input
            type="range"
            min={0.6}
            max={0.95}
            step={0.01}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
          <span className="value">{threshold.toFixed(2)}</span>
        </label>
        <KeepAwake keepAwake={keepAwake} setKeepAwake={setKeepAwake} wakeLock={wakeLock} />
      </section>

      <section className="panel">
        <h2>What I hear</h2>
        <div className={`detected ${active ? '' : 'idle'}`}>{active && best ? best.chord.name : '…'}</div>
        <ChromaBars chroma={detection.chroma} highlight={targetPcs} dim={!active} />
        <ol className="scores">
          {detection.scores.slice(0, 5).map((s) => (
            <li key={s.chord.name} className={s.chord.name === target ? 'target' : ''}>
              <span>{s.chord.name}</span>
              <div className="score-track">
                <div className="score-bar" style={{ width: `${Math.max(0, s.score) * 100}%` }} />
              </div>
              <span className="value">{s.score.toFixed(2)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="panel">
        <h2>Test a chord</h2>
        <div className="chips">
          {VOICINGS.map((v) => (
            <button key={v.name} className={`chip ${v.name === target ? 'on' : ''}`} onClick={() => setTarget(v.name)}>
              {v.name}
            </button>
          ))}
        </div>
        <div className="test-chord">
          <ChordDiagram name={target} />
          <div>
            <div className={`verdict ${match.matched ? 'ok' : ''}`}>{match.matched ? `✓ ${target}` : `Play ${target}`}</div>
            <div className="progress">
              <div className="progress-fill" style={{ width: `${match.progress * 100}%` }} />
            </div>
            <p className="muted">
              Match score {match.targetScore.toFixed(2)} (needs {threshold.toFixed(2)})
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
