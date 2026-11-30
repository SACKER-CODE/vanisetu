/**
 * Microphone -> 16 kHz mono 16-bit PCM WAV, encoded in the browser.
 * Records at the AudioContext's native rate (Firefox rejects a 16 kHz context fed by a mic)
 * and downsamples in code. Uses an AudioWorklet (ScriptProcessor is deprecated).
 */

const TARGET_RATE = 16000;
const WORKLET_SOURCE = `
class VsCapture extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
}
registerProcessor("vs-capture", VsCapture);
`;

let workletUrl: string | null = null;
function getWorkletUrl(): string {
  if (!workletUrl) workletUrl = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: "application/javascript" }));
  return workletUrl;
}

export type Recording = { blob: Blob; durationSec: number };

export class WavRecorder {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private ownsStream = false;
  private chunks: Float32Array[] = [];
  private node: AudioWorkletNode | null = null;

  get active(): boolean {
    return this.ctx !== null;
  }

  /**
   * Start recording. Pass a live mic track to reuse it (it is cloned, so LiveKit is unaffected);
   * otherwise a separate getUserMedia stream is opened.
   */
  async start(track?: MediaStreamTrack | null): Promise<void> {
    if (this.ctx) return;
    this.chunks = [];
    if (track && track.readyState === "live" && track.enabled && !track.muted) {
      this.stream = new MediaStream([track.clone()]);
    } else {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
    }
    this.ownsStream = true;
    const ctx = new AudioContext();
    this.ctx = ctx;
    await ctx.audioWorklet.addModule(getWorkletUrl());
    const src = ctx.createMediaStreamSource(this.stream);
    const node = new AudioWorkletNode(ctx, "vs-capture");
    node.port.onmessage = (e: MessageEvent<Float32Array>) => this.chunks.push(e.data);
    // Route through a silent gain so the graph is pulled without playing the mic back.
    const silent = ctx.createGain();
    silent.gain.value = 0;
    src.connect(node).connect(silent).connect(ctx.destination);
    this.node = node;
  }

  /** Stop and return the WAV. */
  async stop(): Promise<Recording> {
    const ctx = this.ctx;
    if (!ctx) throw new Error("Not recording");
    const rate = ctx.sampleRate;
    this.teardown();
    const samples = concat(this.chunks);
    this.chunks = [];
    const down = downsample(samples, rate, TARGET_RATE);
    return { blob: encodeWav(down, TARGET_RATE), durationSec: down.length / TARGET_RATE };
  }

  cancel(): void {
    this.teardown();
    this.chunks = [];
  }

  private teardown(): void {
    this.node?.port.close();
    this.node?.disconnect();
    this.node = null;
    if (this.ownsStream) this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.ctx?.close();
    this.ctx = null;
  }
}

function concat(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Float32Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.length;
  }
  return out;
}

/** Box-filter downsampling (averages each output window: simple anti-aliasing). */
export function downsample(input: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.floor(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const str = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true); // PCM chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true); // byte rate
  v.setUint16(32, 2, true); // block align
  v.setUint16(34, 16, true); // bits per sample
  str(36, "data");
  v.setUint32(40, samples.length * 2, true);
  let off = 44;
  for (let i = 0; i < samples.length; i++, off += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([buffer], { type: "audio/wav" });
}
