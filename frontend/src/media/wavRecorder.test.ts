import { describe, expect, it } from "vitest";
import { downsample, encodeWav } from "./wavRecorder";

describe("downsample", () => {
  it("48 kHz -> 16 kHz keeps duration", () => {
    const out = downsample(new Float32Array(48000), 48000, 16000);
    expect(out.length).toBe(16000);
  });
  it("44.1 kHz (non-integer ratio) -> 16 kHz keeps duration", () => {
    const out = downsample(new Float32Array(44100), 44100, 16000);
    expect(out.length).toBe(16000);
  });
  it("averages a constant signal to the same value", () => {
    const out = downsample(new Float32Array(480).fill(0.5), 48000, 16000);
    expect(Array.from(out).every((v) => Math.abs(v - 0.5) < 1e-6)).toBe(true);
  });
});

describe("encodeWav", () => {
  it("writes a valid 16 kHz mono 16-bit PCM header", async () => {
    const blob = encodeWav(new Float32Array([0, 1, -1, 2]), 16000);
    const v = new DataView(await blob.arrayBuffer());
    const tag = (o: number) => String.fromCharCode(...new Uint8Array(v.buffer, o, 4));
    expect(tag(0)).toBe("RIFF");
    expect(tag(8)).toBe("WAVE");
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint16(34, true)).toBe(16);
    expect(v.getUint32(40, true)).toBe(8); // 4 samples * 2 bytes
    expect(v.getInt16(46, true)).toBe(0x7fff); // 1.0
    expect(v.getInt16(48, true)).toBe(-0x8000); // -1.0
    expect(v.getInt16(50, true)).toBe(0x7fff); // clipped 2.0
  });
});
