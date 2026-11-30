/**
 * TTS queue: one clip at a time, in order. Pause / Resume / Stop.
 * Never starts while the local user is holding a talk button.
 * Caches the last 10 delivered clips per (message, language, pace) for replay.
 */
import { ApiError, postTts } from "../lib/api";

export type TtsRequest = { key: string; text: string; language_code: string; pace: number };
export type TtsState = { playing: boolean; paused: boolean; queued: number };

type Item = TtsRequest & { audio: Promise<string> };

const CACHE_SIZE = 10;

export class TtsQueue {
  private queue: Item[] = [];
  private current: HTMLAudioElement | null = null;
  private paused = false;
  private holding = false;
  private pumping = false;
  private cache = new Map<string, string>(); // cacheKey -> object URL (insertion order = LRU)

  onState: (s: TtsState) => void = () => {};
  onError: (message: string) => void = () => {};

  enqueue(req: TtsRequest): void {
    this.queue.push({ ...req, audio: this.fetchClip(req) });
    this.emit();
    void this.pump();
  }

  pause(): void {
    this.paused = true;
    this.current?.pause();
    this.emit();
  }

  resume(): void {
    this.paused = false;
    if (this.current && !this.holding) void this.current.play().catch(() => {});
    this.emit();
    void this.pump();
  }

  /** Stop current playback and drop everything queued. */
  stop(): void {
    this.queue = [];
    if (this.current) {
      this.current.pause();
      this.current.dispatchEvent(new Event("ended"));
    }
    this.paused = false;
    this.emit();
  }

  /** While true, nothing starts and the current clip is paused (resumes on release). */
  setHolding(holding: boolean): void {
    this.holding = holding;
    if (holding) this.current?.pause();
    else if (this.current && !this.paused) void this.current.play().catch(() => {});
    this.emit();
    if (!holding) void this.pump();
  }

  get state(): TtsState {
    return {
      playing: !!this.current && !this.paused && !this.holding,
      paused: this.paused,
      queued: this.queue.length,
    };
  }

  dispose(): void {
    this.stop();
    this.cache.forEach((url) => URL.revokeObjectURL(url));
    this.cache.clear();
  }

  private emit(): void {
    this.onState(this.state);
  }

  private cacheKey(r: TtsRequest): string {
    return `${r.key}|${r.language_code}|${r.pace}`;
  }

  private async fetchClip(r: TtsRequest): Promise<string> {
    const ck = this.cacheKey(r);
    const hit = this.cache.get(ck);
    if (hit) {
      this.cache.delete(ck);
      this.cache.set(ck, hit);
      return hit;
    }
    let res;
    try {
      res = await postTts(r.text, r.language_code, r.pace);
    } catch (e) {
      throw new Error(e instanceof ApiError ? e.message : "Read-aloud failed.");
    }
    if (res.status !== "success" || !res.audio_base64) {
      throw new Error(res.message ?? "Read-aloud unavailable.");
    }
    const bytes = Uint8Array.from(atob(res.audio_base64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: res.mime_type ?? "audio/wav" }));
    this.cache.set(ck, url);
    while (this.cache.size > CACHE_SIZE * 2) {
      const [oldKey, oldUrl] = this.cache.entries().next().value as [string, string];
      this.cache.delete(oldKey);
      URL.revokeObjectURL(oldUrl);
    }
    return url;
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queue.length && !this.current) {
        if (this.paused || this.holding) return;
        const item = this.queue.shift()!;
        let url: string;
        try {
          url = await item.audio;
        } catch (e) {
          this.onError((e as Error).message);
          this.emit();
          continue;
        }
        if (this.paused || this.holding) {
          this.queue.unshift(item);
          return;
        }
        await this.play(url);
      }
    } finally {
      this.pumping = false;
      this.emit();
    }
  }

  private play(url: string): Promise<void> {
    return new Promise((resolve) => {
      const audio = new Audio(url);
      this.current = audio;
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        audio.onerror = null;
        if (this.current === audio) this.current = null;
        this.emit();
        resolve();
      };
      // stop() dispatches a synthetic "ended" to finish early.
      audio.addEventListener("ended", done);
      audio.onerror = () => {
        this.onError("Could not play the audio.");
        done();
      };
      this.emit();
      audio.play().catch(() => {
        this.onError("The browser blocked audio playback. Press Repeat to play it.");
        done();
      });
    });
  }
}
