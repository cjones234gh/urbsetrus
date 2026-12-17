// Urbsetrus — deterministic pseudo-random streams.
// mulberry32 only. No Math.random anywhere in the simulation.

/** mulberry32. Returns a function producing floats in [0,1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function (): number {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Terrain stream. */
export function terrainRng(seed: number): () => number {
  return mulberry32(seed >>> 0);
}

/** Simulation stream. */
export function simRng(seed: number): () => number {
  return mulberry32((seed + 1) >>> 0);
}

export function nextInt(rng: () => number, n: number): number {
  return Math.floor(rng() * n);
}

export function nextRange(rng: () => number, lo: number, hi: number): number {
  return lo + rng() * (hi - lo);
}

/** Deterministic integer hash for per-cell jitter, stable across runs. */
export function hash2(i: number, j: number, salt: number): number {
  let h = (i * 374761393 + j * 668265263 + salt * 2147483647) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
