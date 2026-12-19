// Turns the call's sound into what live transcription wants: 16 kHz, 16-bit, a tenth of a second at a time.
class RoomPcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.sum = 0;
    this.n = 0;
    this.next = this.step;
    this.pos = 0;
    this.out = new Int16Array(1600);
    this.len = 0;
  }
  process([input]) {
    const ch = input[0];
    for (let i = 0; i < 128; i++) {
      // Averaging the samples in between keeps high sounds from folding into speech
      this.sum += ch ? ch[i] : 0;
      this.n++;
      this.pos++;
      if (this.pos < this.next) continue;
      this.next += this.step;
      const s = Math.max(-1, Math.min(1, this.sum / this.n));
      this.sum = this.n = 0;
      this.out[this.len++] = s < 0 ? s * 32768 : s * 32767;
      if (this.len === this.out.length) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Int16Array(1600);
        this.len = 0;
      }
    }
    return true;
  }
}
registerProcessor("room-pcm", RoomPcm);
