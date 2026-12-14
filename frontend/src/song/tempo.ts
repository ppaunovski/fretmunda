/**
 * Real-time tempo estimate from an onset-strength envelope: autocorrelate the last few
 * seconds of onsets and pick the strongest beat period between 60 and 180 BPM, gently
 * preferring tempos near 110 BPM (where most pop songs sit) to avoid half/double errors.
 */
export class TempoTracker {
  private readonly frameRate: number;
  private readonly env: Float32Array;
  private pos = 0;
  private filled = 0;
  private prevLog = 0;
  private history: number[] = [];

  constructor(sampleRate: number, hop: number, seconds = 8) {
    this.frameRate = sampleRate / hop;
    this.env = new Float32Array(Math.round(this.frameRate * seconds));
  }

  /** Feed one energy value from the onset worklet. */
  push(energy: number): void {
    const log = Math.log(energy + 1e-10);
    const flux = Math.max(0, log - this.prevLog);
    this.prevLog = log;
    this.env[this.pos] = flux;
    this.pos = (this.pos + 1) % this.env.length;
    this.filled = Math.min(this.filled + 1, this.env.length);
  }

  /** Current BPM estimate (median of recent estimates), or null until there's enough signal. */
  estimate(): number | null {
    const n = this.filled;
    if (n < this.frameRate * 4) return null;

    const x = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i++) {
      x[i] = this.env[(this.pos - n + i + this.env.length) % this.env.length];
      mean += x[i];
    }
    mean /= n;
    for (let i = 0; i < n; i++) x[i] -= mean;

    const minLag = Math.floor((60 / 180) * this.frameRate);
    const maxLag = Math.ceil((60 / 60) * this.frameRate);
    const ac = new Float32Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let sum = 0;
      for (let i = lag; i < n; i++) sum += x[i] * x[i - lag];
      ac[lag] = sum / (n - lag);
    }

    let bestLag = 0;
    let bestVal = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      const bpm = (60 * this.frameRate) / lag;
      const prior = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.6) ** 2);
      const v = ac[lag] * prior;
      if (v > bestVal) {
        bestVal = v;
        bestLag = lag;
      }
    }
    if (bestVal <= 0) return null;

    // Parabolic interpolation for a sub-frame period.
    const a = ac[bestLag - 1];
    const b = ac[bestLag];
    const c = ac[bestLag + 1];
    const denom = a - 2 * b + c;
    const lag = bestLag + (denom !== 0 ? (0.5 * (a - c)) / denom : 0);
    const bpm = (60 * this.frameRate) / lag;

    this.history.push(bpm);
    if (this.history.length > 9) this.history.shift();
    const sorted = [...this.history].sort((p, q) => p - q);
    return sorted[Math.floor(sorted.length / 2)];
  }

  reset(): void {
    this.env.fill(0);
    this.pos = 0;
    this.filled = 0;
    this.history = [];
  }
}
