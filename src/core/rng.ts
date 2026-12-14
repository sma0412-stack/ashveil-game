/** Random source. Battles take one so tests can script every roll. */
export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
}

/** Small seeded PRNG (mulberry32). Same seed => same battle. */
export class SeededRng implements Rng {
  private s: number;
  constructor(seed = Date.now()) { this.s = seed >>> 0; }
  next(): number {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}

/** Returns queued values in order, then falls back to `fallback` forever. For tests. */
export class ScriptedRng implements Rng {
  constructor(private queue: number[] = [], private fallback = 0.999) {}
  push(...v: number[]) { this.queue.push(...v); }
  next(): number { return this.queue.length ? this.queue.shift()! : this.fallback; }
}

export const randInt = (rng: Rng, min: number, max: number) => min + Math.floor(rng.next() * (max - min + 1));
export const chance = (rng: Rng, p: number) => rng.next() < p;
