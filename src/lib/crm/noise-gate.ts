// A noise gate on the caller's microphone for browser calls (Twilio Voice's audio processor hook). The browser's
// own noise suppression removes hum and fans but lets voices through, so someone talking in the room ends up
// on the call and in the recording. The gate opens when you speak into the mic (loud and close) and closes
// to near silence between your words, so quieter voices further away don't get through.
//
// It runs as an AudioWorklet (on the audio thread, unaffected by tab throttling): each 128-sample block's
// loudness opens the gate above OPEN_DB, keeps it open for HOLD_S after you stop, and lets it close below
// CLOSE_DB, with a fast fade in and a slower fade out so words don't get clipped.

export const GATE = { OPEN_DB: -42, CLOSE_DB: -48, HOLD_S: 0.3, FLOOR: 0.03, ATTACK_S: 0.004, RELEASE_S: 0.12 };

const WORKLET = `
class CrmNoiseGate extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const o = options.processorOptions;
    Object.assign(this, o, { gain: 1, open: true, holdUntil: 0, on: true });
    this.attack = 1 - Math.exp(-1 / (o.ATTACK_S * sampleRate));
    this.release = 1 - Math.exp(-1 / (o.RELEASE_S * sampleRate));
    this.port.onmessage = (e) => { if (typeof e.data?.on === "boolean") this.on = e.data.on; };
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!input || !input[0]) return true;
    if (!this.on) {
      for (let c = 0; c < output.length; c++) output[c].set(input[Math.min(c, input.length - 1)]);
      return true;
    }
    const x = input[0];
    let s = 0;
    for (let i = 0; i < x.length; i++) s += x[i] * x[i];
    const db = 10 * Math.log10(s / x.length + 1e-12);
    if (db > this.OPEN_DB) { this.open = true; this.holdUntil = currentTime + this.HOLD_S; }
    else if (db < this.CLOSE_DB && currentTime > this.holdUntil) this.open = false;
    const target = this.open ? 1 : this.FLOOR;
    const k = target > this.gain ? this.attack : this.release;
    for (let i = 0; i < x.length; i++) {
      this.gain += (target - this.gain) * k;
      for (let c = 0; c < output.length; c++) output[c][i] = input[Math.min(c, input.length - 1)][i] * this.gain;
    }
    return true;
  }
}
registerProcessor("crm-noise-gate", CrmNoiseGate);
`;

export type NoiseGate = {
  createProcessedStream(stream: MediaStream): Promise<MediaStream>;
  destroyProcessedStream(stream: MediaStream): Promise<void>;
  /** Turn the gate on or off mid-call (off passes the mic straight through). */
  setOn(on: boolean): void;
};

export function createNoiseGate(on = true): NoiseGate {
  let ctx: AudioContext | null = null;
  let node: AudioWorkletNode | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let current = on;
  return {
    async createProcessedStream(stream) {
      ctx = new AudioContext();
      const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
      try {
        await ctx.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      source = ctx.createMediaStreamSource(stream);
      node = new AudioWorkletNode(ctx, "crm-noise-gate", { processorOptions: GATE, numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.postMessage({ on: current });
      const out = ctx.createMediaStreamDestination();
      source.connect(node).connect(out);
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      return out.stream;
    },
    async destroyProcessedStream() {
      source?.disconnect();
      node?.disconnect();
      await ctx?.close().catch(() => {});
      ctx = null;
      node = null;
      source = null;
    },
    setOn(next) {
      current = next;
      node?.port.postMessage({ on: next });
    },
  };
}

const KEY = "crm-noise-gate";
/** On unless you turned it off (remembered in this browser). */
export const gateSaved = () => (typeof localStorage === "undefined" ? true : localStorage.getItem(KEY) !== "off");
export const saveGate = (on: boolean) => localStorage.setItem(KEY, on ? "on" : "off");
