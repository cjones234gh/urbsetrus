// Urbsetrus — deterministic value noise, fbm, and ridged noise.
// Pure functions over a seeded permutation table. No Math.random.

import { mulberry32 } from "./prng";

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export type Noise = {
  /** raw lattice value in [0,1) at integer coordinates (wraps). */
  value(ix: number, iy: number): number;
  /** smooth value noise in [0,1); x,y are lattice coordinates (can be fractional). */
  noise(x: number, y: number): number;
  /** fractal brownian motion in [0,1]. */
  fbm(x: number, y: number, octaves: number, lacunarity?: number, gain?: number): number;
  /** ridged multifractal in [0,1]; sharp crests, good for mountain spines. */
  ridged(x: number, y: number, octaves: number, lacunarity?: number, gain?: number): number;
};

/** Build a noise field from a seed using a shuffled permutation table. */
export function makeNoise(seed: number): Noise {
  const rng = mulberry32(seed >>> 0);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];

  const value = (ix: number, iy: number): number => {
    // Wrap into a large but periodic domain.
    const x = ix & 255;
    const y = iy & 255;
    return perm[(x + perm[y]) & 255] * (1 / 255);
  };

  const noise = (x: number, y: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const tx = quintic(x - x0);
    const ty = quintic(y - y0);
    const v00 = value(x0, y0);
    const v10 = value(x0 + 1, y0);
    const v01 = value(x0, y0 + 1);
    const v11 = value(x0 + 1, y0 + 1);
    const a = lerp(v00, v10, tx);
    const b = lerp(v01, v11, tx);
    return lerp(a, b, ty);
  };

  const fbm = (
    x: number,
    y: number,
    octaves: number,
    lacunarity = 2,
    gain = 0.5,
  ): number => {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * noise(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return norm > 0 ? sum / norm : 0;
  };

  const ridged = (
    x: number,
    y: number,
    octaves: number,
    lacunarity = 2,
    gain = 0.5,
  ): number => {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const n = noise(x * freq, y * freq);
      const r = 1 - Math.abs(n * 2 - 1);
      sum += amp * r * r; // squared for sharper crests
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return norm > 0 ? sum / norm : 0;
  };

  return { value, noise, fbm, ridged };
}
