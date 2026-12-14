import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioListener } from './listener.ts';
import { DETECT_TEMPLATES, beatsCompetitors, scoreChroma, scoreFor, type ChordScore } from './dsp.ts';

export const FRAME_MS = 50;

export interface Detection {
  chroma: Float32Array;
  rms: number;
  /** Loud enough to be a strum rather than room noise. */
  active: boolean;
  scores: ChordScore[];
  best: ChordScore | null;
  /** Increments every analysis frame, so effects can react to new frames. */
  seq: number;
}

const EMPTY: Detection = { chroma: new Float32Array(12), rms: 0, active: false, scores: [], best: null, seq: 0 };

export function useDetector(gate: number) {
  const listener = useRef<AudioListener | null>(null);
  if (!listener.current) listener.current = new AudioListener();
  const gateRef = useRef(gate);
  gateRef.current = gate;

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detection, setDetection] = useState<Detection>(EMPTY);

  const start = useCallback(async (deviceId?: string): Promise<boolean> => {
    setError(null);
    try {
      await listener.current!.startMic(deviceId);
      setRunning(true);
      return true;
    } catch (e) {
      setRunning(false);
      setError(describeMicError(e));
      return false;
    }
  }, []);

  const stop = useCallback(() => {
    listener.current!.stop();
    setRunning(false);
    setDetection(EMPTY);
  }, []);

  useEffect(() => {
    if (!running) return;
    let seq = 0;
    const id = window.setInterval(() => {
      const frame = listener.current!.read();
      if (!frame) return;
      const scores = scoreChroma(frame.chroma, DETECT_TEMPLATES);
      setDetection({
        chroma: frame.chroma,
        rms: frame.rms,
        active: frame.rms >= gateRef.current,
        scores,
        best: scores[0] ?? null,
        seq: ++seq,
      });
    }, FRAME_MS);
    return () => window.clearInterval(id);
  }, [running]);

  useEffect(() => () => listener.current?.stop(), []);

  /** Raw samples for the tuner; returns the sample rate, or null when the mic is off. */
  const readSamples = useCallback((out: Float32Array<ArrayBuffer>): number | null => {
    const l = listener.current!;
    return l.readSamples(out) ? l.sampleRate : null;
  }, []);

  return { running, error, detection, start, stop, readSamples };
}

function describeMicError(e: unknown): string {
  if (e instanceof DOMException) {
    if (e.name === 'NotAllowedError') return 'Microphone access was blocked. Allow it in the browser address bar and try again.';
    if (e.name === 'NotFoundError') return 'No microphone found. Plug one in (or an audio interface) and try again.';
    if (e.name === 'OverconstrainedError') return 'The selected input device is no longer available.';
  }
  return `Could not start the microphone: ${e instanceof Error ? e.message : String(e)}`;
}

/** How many of the recent frames must match before a chord counts (~4 × 50 ms over a 340 ms window). */
const WINDOW = 6;
const REQUIRED = 4;

export interface MatchState {
  targetScore: number;
  frameOk: boolean;
  /** 0..1 progress towards a confirmed match. */
  progress: number;
  matched: boolean;
}

export const NO_MATCH: MatchState = { targetScore: 0, frameOk: false, progress: 0, matched: false };

/**
 * Strums are noisy at the attack and decay fast, so a single frame is unreliable.
 * The tracker only confirms a chord once it has matched in most of the recent frames.
 */
export class MatchTracker {
  private history: boolean[] = [];

  reset(): void {
    this.history = [];
  }

  push(det: Detection, target: string, threshold: number): MatchState {
    const targetScore = scoreFor(det.chroma, det.scores, target);
    const frameOk = det.active && targetScore >= threshold && beatsCompetitors(target, targetScore, det.best);
    this.history.push(frameOk);
    if (this.history.length > WINDOW) this.history.shift();
    const count = this.history.filter(Boolean).length;
    return { targetScore, frameOk, progress: Math.min(1, count / REQUIRED), matched: count >= REQUIRED };
  }
}
