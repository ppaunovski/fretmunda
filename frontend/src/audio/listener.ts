import { chromaFromSpectrum, rms } from './dsp.ts';

export interface Frame {
  chroma: Float32Array;
  rms: number;
}

/** 16384 samples ≈ 340 ms at 48 kHz, ≈ 2.9 Hz per bin: enough to separate low-E-string notes. */
const FFT_SIZE = 16384;
/** Samples per onset-energy value from the worklet (≈ 10.7 ms at 48 kHz). */
export const ONSET_HOP = 512;

/** Browser voice processing (echo cancellation, noise suppression, auto gain) mangles music. */
const RAW_AUDIO = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

/** Analyses an audio stream (microphone or captured tab): chroma + level on demand, onset energy pushed. */
export class AudioListener {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private freq = new Float32Array(FFT_SIZE / 2);
  private time = new Float32Array(2048);

  get running(): boolean {
    return this.ctx !== null;
  }

  get sampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  async startMic(deviceId?: string): Promise<void> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { ...RAW_AUDIO, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
    });
    await this.attach(stream);
  }

  /**
   * @param onEnergy called ~94×/s with the energy of the high-passed signal, for onset/tempo tracking.
   */
  async attach(stream: MediaStream, onEnergy?: (energy: number) => void): Promise<void> {
    this.stop();
    this.stream = stream;
    const ctx = new AudioContext();
    await ctx.resume();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    analyser.smoothingTimeConstant = 0.2;
    source.connect(analyser);
    if (onEnergy) {
      await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}onset-worklet.js`);
      const node = new AudioWorkletNode(ctx, 'onset-processor', { processorOptions: { hop: ONSET_HOP } });
      node.port.onmessage = (e: MessageEvent<number>) => onEnergy(e.data);
      source.connect(node);
      // Browsers only run nodes that lead to the output. The worklet writes nothing, so this is silent.
      node.connect(ctx.destination);
    }
    this.ctx = ctx;
    this.analyser = analyser;
  }

  read(): Frame | null {
    if (!this.ctx || !this.analyser) return null;
    this.analyser.getFloatTimeDomainData(this.time);
    this.analyser.getFloatFrequencyData(this.freq);
    return {
      chroma: chromaFromSpectrum(this.freq, this.ctx.sampleRate, FFT_SIZE),
      rms: rms(this.time),
    };
  }

  /** Fill `out` with the most recent raw samples (up to 16384). Returns false if not running. */
  readSamples(out: Float32Array<ArrayBuffer>): boolean {
    if (!this.analyser) return false;
    this.analyser.getFloatTimeDomainData(out);
    return true;
  }

  stop(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.stream = null;
    this.ctx = null;
    this.analyser = null;
  }
}

export async function listInputs(): Promise<MediaDeviceInfo[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter((d) => d.kind === 'audioinput');
}

/**
 * Ask the user to share a browser tab with its audio (Chrome / Edge). The tab keeps playing
 * normally; we get a copy of its audio. Throws 'NO_AUDIO' if they didn't tick "share audio".
 */
export async function captureTabAudio(): Promise<MediaStream> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    // Chrome only offers tab audio together with video; we ignore the video.
    video: true,
    audio: { ...RAW_AUDIO, suppressLocalAudioPlayback: false } as MediaTrackConstraints,
    preferCurrentTab: false,
    selfBrowserSurface: 'exclude',
    systemAudio: 'include',
  } as DisplayMediaStreamOptions);
  if (stream.getAudioTracks().length === 0) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Error('NO_AUDIO');
  }
  return stream;
}
