// Collect contiguous 40 ms frames on the audio thread. Never route the mic to speakers.
class VoiceInput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Float32Array(Math.round(sampleRate * .04));
    this.offset = 0;
  }

  process(inputs) {
    const channel = inputs[0][0];
    if (!channel) return true;
    for (const sample of channel) {
      this.frame[this.offset++] = sample;
      if (this.offset === this.frame.length) {
        this.port.postMessage(this.frame, [this.frame.buffer]);
        this.frame = new Float32Array(this.offset);
        this.offset = 0;
      }
    }
    return true;
  }
}
registerProcessor("voice-input", VoiceInput);
