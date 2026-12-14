// Runs on the audio thread. Every `hop` samples, posts the energy of the first-difference
// signal (a cheap high-pass, so drums and strums stand out over sustained bass and pads).
class OnsetProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.hop = options.processorOptions?.hop ?? 512;
    this.acc = 0;
    this.n = 0;
    this.prev = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (let i = 0; i < channel.length; i++) {
      const d = channel[i] - this.prev;
      this.prev = channel[i];
      this.acc += d * d;
      if (++this.n >= this.hop) {
        this.port.postMessage(this.acc / this.n);
        this.acc = 0;
        this.n = 0;
      }
    }
    return true;
  }
}

registerProcessor('onset-processor', OnsetProcessor);
