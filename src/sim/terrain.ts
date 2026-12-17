// Urbsetrus — deterministic terrain generation and derived fields.
//
// One biome (north-Pacific coast): ocean + a bay to the west, a calm green
// plain and river terrace in the centre/south, and a rough snow-capped spine to
// the north and east. The seed changes the figures, never the structure.
//
// The heightmap is generated from coarse noise lattices bilinearly upscaled to
// 1025x1025 so a full generation stays well under the 150 ms budget. No erosion
// simulation. Everything here is pure and deterministic; no Math.random.

import { mulberry32 } from "./prng";
import { makeNoise } from "./noise";
import {
  MAP_METERS,
  GRID,
  CELL_M,
  HEIGHTMAP,
  type Genesis,
  type Economy,
  type Government,
} from "./types";
import {
  lerp,
  clamp,
  DEV_ELEV_MIN,
  DEV_ELEV_MAX,
  DEV_SLOPE_MAX,
  DEV_SLOPE_HIGH_ELEV,
  DEV_SLOPE_HIGH_MAX,
  SNOW_LINE,
  FLOOD_FULL,
  FLOOD_NONE,
  AMENITY_VIEW_WATER_LO,
  AMENITY_VIEW_WATER_HI,
  AMENITY_OUTLOOK_LO,
  AMENITY_OUTLOOK_HI,
  HARBOR_REACH_M,
  HARBOR_PREF_LO,
  HARBOR_PREF_HI,
  ROAD_MIN_M,
  ROAD_MAX_M,
  ROAD_REFUSE_SLOPE,
  ROAD_PREFER_SLOPE_LO,
  ROAD_PREFER_SLOPE_HI,
  AXIS_QUANTUM_DEG,
  TERRACE_LO,
  TERRACE_HI,
  ISLAND_MAX_H,
  BAY_DEPTH_TARGET,
  SHORE_BUFFER_CELLS,
  RIPARIAN_BUFFER_CELLS,
  WEDGE_BUFFER_CELLS,
  PARK_RESERVE_FRACTION,
  LF_BUILD_ON_PROTECTED,
  GOVERNMENT,
} from "./coefficients";

const WATER_LEVEL = 0.2; // water plane sits here (rendering), submerged below it
const HS = HEIGHTMAP - 1; // heightmap index max (1024)
const S = 257; // coarse noise lattice resolution

export type Harbor = { i: number; j: number; x: number; z: number; elevation: number };

export type TerrainBase = {
  seed: number;
  height: Float32Array; // HEIGHTMAP*HEIGHTMAP, metres (can be negative)
  cellHeight: Float32Array; // GRID*GRID
  slope: Float32Array; // degrees
  aspectX: Float32Array; // dh/dx (m/m)
  aspectZ: Float32Array; // dh/dz
  moisture: Float32Array; // 0..1
  snow: Float32Array; // 0..1
  forest: Float32Array; // 0..1
  flood: Float32Array; // 0..1
  amenity: Float32Array; // 0..1
  waterDistC: Float32Array; // cells to nearest submerged water
  submerged: Uint8Array; // h < WATER_LEVEL (ocean, bay, low river)
  channel: Uint8Array; // river channel / gorge (disqualifies developable)
  baseDevelopable: Uint8Array; // nature 0, before protection
  onPlain: Uint8Array;
  componentId: Int32Array; // -1 if not baseDevelopable
  componentSize: Int32Array;
  riverPath: Int32Array; // cell ids, foothills -> bay
  riverSide: number; // +1/-1, chosen side of the river for the wedge
  landCellCount: number;
  baseDevCount: number;
  largestComponent: number; // largest 8-connected developable component (nature 0)
  maxElev: number;
  westOceanTouch: boolean;
  genTimeMs: number;
};

export type Terrain = TerrainBase & {
  nature: number;
  government: Government;
  protected: Uint8Array;
  devFinal: Uint8Array; // developable after protection (what the 80% counts against)
  devCount: number;
  harbor: Harbor | null;
  firstRoad: Int32Array; // cell ids, harbor -> inland target
  firstRoadLenM: number;
  principalAxisDeg: number;
  quayCells: Int32Array; // working-waterfront shore cells (empty if none)
  valid: boolean;
  validity: Validity;
};

export type Validity = {
  devPctN0: number;
  devPctN100: number;
  maxElev: number;
  westOceanTouch: boolean;
  largestComponentN0: number;
  hasHarbor: boolean;
  ok: boolean;
};

export type TerrainSummary = {
  landCellCount: number;
  devCount: number;
  protectedShare: number;
  maxElev: number;
};

// ---------------------------------------------------------------------------
// small helpers
// ---------------------------------------------------------------------------
function smoothstep(e0: number, e1: number, x: number): number {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function band(x: number, lo: number, hi: number): number {
  return smoothstep(lo - (hi - lo) * 0.25, lo, x) * (1 - smoothstep(hi, hi + (hi - lo) * 0.25, x));
}

function cellIdx(i: number, j: number): number {
  return j * GRID + i;
}

// ---------------------------------------------------------------------------
// coarse noise fields
// ---------------------------------------------------------------------------
function buildCoarseFields(seed: number) {
  const n = makeNoise(seed >>> 0);
  const n2 = makeNoise((seed ^ 0x9e3779b9) >>> 0);
  const mk = (fn: (x: number, y: number) => number): Float32Array => {
    const f = new Float32Array(S * S);
    for (let y = 0; y < S; y++) {
      const w = y / (S - 1);
      for (let x = 0; x < S; x++) {
        const u = x / (S - 1);
        f[y * S + x] = fn(u, w);
      }
    }
    return f;
  };
  const mask = mk((u, w) => {
    const mN = smoothstep(0.42, 0.82, w);
    const mE = smoothstep(0.5, 0.9, u);
    const mD = smoothstep(0.32, 0.96, 0.55 * u + 0.45 * w);
    let m = Math.max(mN, mE, mD);
    const rough = n.fbm(u * 3.5 + 4.4, w * 3.5 + 1.7, 2, 2, 0.5);
    m *= 0.6 + 0.75 * rough;
    return clamp(m, 0, 1.4);
  });
  const hills = mk((u, w) => (n.fbm(u * 2.3 + 13.3, w * 2.3 + 5.1, 3, 2, 0.5) - 0.5) * 2);
  const detail = mk((u, w) => (n.fbm(u * 11 + 3.3, w * 11 + 9.9, 2, 2, 0.5) - 0.5) * 2);
  const ridge = mk((u, w) => n.ridged(u * 6.0 + 3.1, w * 6.0 + 7.7, 4, 2.0, 0.5));
  const moist = mk((u, w) => n2.fbm(u * 3.2 + 21.1, w * 3.2 + 8.8, 2, 2, 0.5));
  const forestNoise = mk((u, w) => n2.fbm(u * 7.5 + 2.2, w * 7.5 + 3.9, 2, 2, 0.5));
  // precomputed so the per-pixel pass samples the plain mask instead of
  // rebuilding a smoothstep per pixel
  const plain = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) plain[i] = 1 - smoothstep(0.04, 0.5, mask[i]);
  return { mask, plain, hills, detail, ridge, moist, forestNoise };
}

function sampleCoarse(f: Float32Array, u: number, w: number): number {
  const fx = clamp(u, 0, 1) * (S - 1);
  const fy = clamp(w, 0, 1) * (S - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const x1 = Math.min(x0 + 1, S - 1);
  const y1 = Math.min(y0 + 1, S - 1);
  const a = f[y0 * S + x0];
  const b = f[y0 * S + x1];
  const c = f[y1 * S + x0];
  const d = f[y1 * S + x1];
  return lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
}

// ---------------------------------------------------------------------------
// shape (seeded) parameters
// ---------------------------------------------------------------------------
type Shape = {
  coastBase: number;
  coastAmp: number;
  bayAxisW0: number;
  bayTipX: number;
  hw0: number;
  meanderPhase: number;
  meanderAmp: number;
  peaks: Array<{ cu: number; cw: number; sig: number; amp: number }>;
  islands: Array<{ cx: number; cz: number; sig: number; amp: number }>;
  riverSide: number;
};

function buildShape(seed: number): Shape {
  const rng = mulberry32((seed ^ 0x1234abcd) >>> 0);
  const rr = (a: number, b: number) => a + rng() * (b - a);
  const ri = (a: number, b: number) => a + Math.floor(rng() * (b - a + 1));

  // A guaranteed anchor peak in the far NE keeps maxElev >= 1500 by construction.
  const peaks = [{ cu: 0.79, cw: 0.86, sig: 0.1, amp: 1280 }];
  const extraPeaks = ri(2, 3);
  for (let k = 0; k < extraPeaks; k++) {
    peaks.push({
      cu: rr(0.55, 0.93),
      cw: rr(0.56, 0.96),
      sig: rr(0.055, 0.11),
      amp: rr(700, 1300),
    });
  }

  const coastBase = rr(1050, 1450);
  const coastAmp = rr(360, 560);
  const bayAxisW0 = rr(0.4, 0.58);
  const bayTipX = rr(2600, 3400);
  const hw0 = rr(720, 920);
  const meanderPhase = rr(0, 6.28);
  const meanderAmp = rr(300, 520);

  // Islands in the bay mouth, none higher than ISLAND_MAX_H.
  const islands: Shape["islands"] = [];
  const nIsles = ri(1, 3);
  for (let k = 0; k < nIsles; k++) {
    const cx = rr(coastBase * 0.35, bayTipX * 0.62);
    const cz = (bayAxisW0 + rr(-0.14, 0.14)) * MAP_METERS;
    islands.push({
      cx,
      cz,
      sig: rr(120, 260),
      amp: rr(11, ISLAND_MAX_H - 2),
    });
  }

  return {
    coastBase,
    coastAmp,
    bayAxisW0,
    bayTipX,
    hw0,
    meanderPhase,
    meanderAmp,
    peaks,
    islands,
    riverSide: rng() < 0.5 ? 1 : -1,
  };
}

function coastEdgeAt(sh: Shape, n: ReturnType<typeof makeNoise>, w: number): number {
  const c = n.fbm(w * 2.4 + 40.1, 7.7, 3, 2, 0.5); // 0..1
  return sh.coastBase + (c - 0.5) * 2 * sh.coastAmp;
}

function bayCenterZAt(sh: Shape, x: number): number {
  const t = x / sh.bayTipX;
  const meander = Math.sin(t * 3.1 + sh.meanderPhase) * sh.meanderAmp * t;
  return sh.bayAxisW0 * MAP_METERS + meander;
}

function bayHalfWidthAt(sh: Shape, x: number): number {
  if (x >= sh.bayTipX) return 0;
  return sh.hw0 * (1 - x / sh.bayTipX);
}

// ---------------------------------------------------------------------------
// height generation (no river yet)
// ---------------------------------------------------------------------------
function computeHeight(
  sh: Shape,
  fields: ReturnType<typeof buildCoarseFields>,
  coastByB: Float32Array, // coast edge (m) by heightmap row b
  bcByA: Float32Array, // bay centerline z (m) by heightmap column a
  hwByA: Float32Array, // bay half-width (m) by heightmap column a
  tiltByA: Float32Array, // tilt contribution by column
  tiltByB: Float32Array, // tilt contribution by row
  sampleP: (f: Float32Array, a: number, b: number) => number,
  a: number,
  b: number,
  x: number,
  z: number,
): number {
  const ce = coastByB[b];
  const bc = bcByA[a];
  const hw = hwByA[a];
  const inOcean = x < ce;
  const inBay = x < sh.bayTipX && Math.abs(z - bc) < hw;

  if (inOcean || inBay) {
    const od = clamp((ce + 160 - x) / (ce + 160), 0, 1);
    let depth = od * 62;
    if (inBay) {
      const bx = clamp(1 - x / sh.bayTipX, 0, 1);
      const bcen = clamp(1 - Math.abs(z - bc) / Math.max(hw, 1), 0, 1);
      depth = Math.max(depth, bx * (0.35 + 0.65 * bcen) * BAY_DEPTH_TARGET);
    }
    // Islands poke up above the water in the bay.
    for (const is of sh.islands) {
      const dx = x - is.cx;
      const dz = z - is.cz;
      const r3 = is.sig * 3;
      const d2 = dx * dx + dz * dz;
      if (d2 < r3 * r3) {
        const q = 1 - d2 / (r3 * r3);
        depth -= is.amp * q * q;
      }
    }
    const hh = -clamp(depth, 0.5, 70);
    return hh + sampleP(fields.detail, a, b) * 3 * (hh < -6 ? 1 : 0.3);
  }

  const plainMask = sampleP(fields.plain, a, b);
  let h = tiltByA[a] + tiltByB[b];
  if (plainMask > 0.02) {
    h += sampleP(fields.hills, a, b) * 26 * plainMask;
  }
  if (plainMask < 0.9) {
    const mask = sampleP(fields.mask, a, b);
    if (mask > 0.05) {
      // Tall mountain: the ridged field already carries the crest detail.
      const r = sampleP(fields.ridge, a, b);
      h += mask * Math.sqrt(mask) * (0.3 + 0.7 * r) * 1450;
    } else {
      h += sampleP(fields.detail, a, b) * 42 * (1 - plainMask);
    }
  }
  // (Grand peaks are added in a bounded post-pass after the heightmap fill.)
  if (plainMask > 0.02) {
    // Coastal taper: a gentle low shelf where the plain meets the sea or bay,
    // so developable land reaches the waterline and a quay can exist.
    let dWater = x - ce;
    const ab = Math.abs(z - bc);
    if (ab < hw * 1.8) {
      const dBay = hw - ab;
      if (dBay > 0 && dBay < dWater) dWater = dBay;
    }
    h = lerp(3, h, smoothstep(0, 480, dWater));
    if (h < 1.0) h = 1.0;
  }
  return h;
}

/** Add grand peaks over bounded boxes so the per-pixel pass stays cheap. */
function addPeaks(height: Float32Array, sh: Shape): void {
  for (const p of sh.peaks) {
    const rad = p.sig * 3;
    const a0 = Math.max(0, Math.floor((p.cu - rad) * HS));
    const a1 = Math.min(HS, Math.ceil((p.cu + rad) * HS));
    const b0 = Math.max(0, Math.floor((p.cw - rad) * HS));
    const b1 = Math.min(HS, Math.ceil((p.cw + rad) * HS));
    const invR2 = 1 / (rad * rad);
    for (let b = b0; b <= b1; b++) {
      const w = b / HS;
      const dw = w - p.cw;
      const row = b * HEIGHTMAP;
      for (let a = a0; a <= a1; a++) {
        const du = a / HS - p.cu;
        const d2 = du * du + dw * dw;
        if (d2 >= rad * rad) continue;
        const q = 1 - d2 * invR2;
        const idx = row + a;
        if (height[idx] < WATER_LEVEL) continue;
        const nh = height[idx] + p.amp * q * q;
        height[idx] = nh > 2600 ? 2600 : nh;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// main base generation
// ---------------------------------------------------------------------------
export function generateTerrain(seed: number): TerrainBase {
  const t0 = now();
  const sh = buildShape(seed);
  const fields = buildCoarseFields(seed);
  const noiseForCoast = makeNoise((seed ^ 0x51ed7) >>> 0);

  // Precompute coast edge per row and the bay centerline / half-width per column.
  const coastByB = new Float32Array(HS + 1);
  for (let b = 0; b <= HS; b++) coastByB[b] = coastEdgeAt(sh, noiseForCoast, b / HS);
  const bcByA = new Float32Array(HS + 1);
  const hwByA = new Float32Array(HS + 1);
  for (let a = 0; a <= HS; a++) {
    const x = (a / HS) * MAP_METERS;
    bcByA[a] = bayCenterZAt(sh, x);
    hwByA[a] = bayHalfWidthAt(sh, x);
  }

  // Fast coarse sampler: precompute bilinear indices per heightmap row/column.
  const cxA0 = new Int32Array(HS + 1);
  const cxA1 = new Int32Array(HS + 1);
  const ctxA = new Float32Array(HS + 1);
  for (let a = 0; a <= HS; a++) {
    const fx = (a / HS) * (S - 1);
    const x0 = fx | 0;
    cxA0[a] = x0;
    cxA1[a] = x0 + 1 < S ? x0 + 1 : S - 1;
    ctxA[a] = fx - x0;
  }
  const ry0 = new Int32Array(HS + 1);
  const ry1 = new Int32Array(HS + 1);
  const ctyB = new Float32Array(HS + 1);
  for (let b = 0; b <= HS; b++) {
    const fy = (b / HS) * (S - 1);
    const y0 = fy | 0;
    ry0[b] = y0 * S;
    ry1[b] = (y0 + 1 < S ? y0 + 1 : S - 1) * S;
    ctyB[b] = fy - y0;
  }
  const sampleP = (f: Float32Array, a: number, b: number): number => {
    const r0 = ry0[b];
    const r1 = ry1[b];
    const tx = ctxA[a];
    const ty = ctyB[b];
    const a00 = f[r0 + cxA0[a]];
    const a01 = f[r0 + cxA1[a]];
    const a10 = f[r1 + cxA0[a]];
    const a11 = f[r1 + cxA1[a]];
    const ab = a00 + (a01 - a00) * tx;
    const cd = a10 + (a11 - a10) * tx;
    return ab + (cd - ab) * ty;
  };

  // Heightmap pass.
  const tiltByA = new Float32Array(HS + 1);
  const tiltByB = new Float32Array(HS + 1);
  for (let a = 0; a <= HS; a++) tiltByA[a] = 0.1 * 85 + 0.45 * (a / HS) * 85;
  for (let b = 0; b <= HS; b++) tiltByB[b] = 0.55 * (b / HS) * 85;
  const height = new Float32Array(HEIGHTMAP * HEIGHTMAP);
  for (let b = 0; b < HEIGHTMAP; b++) {
    const z = (b / HS) * MAP_METERS;
    const row = b * HEIGHTMAP;
    for (let a = 0; a < HEIGHTMAP; a++) {
      const x = (a / HS) * MAP_METERS;
      height[row + a] = computeHeight(
        sh,
        fields,
        coastByB,
        bcByA,
        hwByA,
        tiltByA,
        tiltByB,
        sampleP,
        a,
        b,
        x,
        z,
      );
    }
  }
  addPeaks(height, sh);

  // Sample to cell grid (pre-river).
  const cellHeight = new Float32Array(GRID * GRID);
  const hmAt = (a: number, b: number): number =>
    height[clamp(b, 0, HS) * HEIGHTMAP + clamp(a, 0, HS)];
  const sampleHeightAt = (x: number, z: number): number => {
    const fa = (x / MAP_METERS) * HS;
    const fb = (z / MAP_METERS) * HS;
    const a0 = Math.floor(fa);
    const b0 = Math.floor(fb);
    const ta = fa - a0;
    const tb = fb - b0;
    return lerp(
      lerp(hmAt(a0, b0), hmAt(a0 + 1, b0), ta),
      lerp(hmAt(a0, b0 + 1), hmAt(a0 + 1, b0 + 1), ta),
      tb,
    );
  };

  const submerged = new Uint8Array(GRID * GRID);
  const markSubmerged = (): void => {
    for (let j = 0; j < GRID; j++) {
      const z = (j + 0.5) * CELL_M;
      for (let i = 0; i < GRID; i++) {
        const x = (i + 0.5) * CELL_M;
        submerged[j * GRID + i] = sampleHeightAt(x, z) < WATER_LEVEL ? 1 : 0;
      }
    }
  };
  markSubmerged();

  // River: carve a deterministic downhill channel from the foothills to the bay.
  const channel = new Uint8Array(GRID * GRID);
  const riverPath = carveRiver(sh, height, sampleHeightAt, channel, submerged);

  // Re-read cell heights after the river carve.
  for (let j = 0; j < GRID; j++) {
    const z = (j + 0.5) * CELL_M;
    for (let i = 0; i < GRID; i++) {
      const x = (i + 0.5) * CELL_M;
      cellHeight[j * GRID + i] = sampleHeightAt(x, z);
    }
  }
  markSubmerged();
  const waterDist = computeWaterDist(submerged);

  // Derived fields.
  const slope = new Float32Array(GRID * GRID);
  const aspectX = new Float32Array(GRID * GRID);
  const aspectZ = new Float32Array(GRID * GRID);
  const moisture = new Float32Array(GRID * GRID);
  const snow = new Float32Array(GRID * GRID);
  const forest = new Float32Array(GRID * GRID);
  const flood = new Float32Array(GRID * GRID);
  const amenity = new Float32Array(GRID * GRID);
  const baseDevelopable = new Uint8Array(GRID * GRID);
  const onPlain = new Uint8Array(GRID * GRID);

  let maxElev = -Infinity;
  let landCellCount = 0;
  let baseDevCount = 0;
  let westOceanTouch = false;

  for (let j = 0; j < GRID; j++) {
    const w = ((j + 0.5) * CELL_M) / MAP_METERS;
    for (let i = 0; i < GRID; i++) {
      const idx = j * GRID + i;
      const x = (i + 0.5) * CELL_M;
      const u = x / MAP_METERS;
      const h = cellHeight[idx];
      if (h > maxElev) maxElev = h;
      const isWater = submerged[idx] === 1;
      if (!isWater) landCellCount++;
      if (i === 0 && isWater) westOceanTouch = true;

      // gradient (central differences on the cell grid, ~32 m spacing)
      const iE = i < GRID - 1 ? i + 1 : i;
      const iW = i > 0 ? i - 1 : i;
      const jN = j < GRID - 1 ? j + 1 : j;
      const jS = j > 0 ? j - 1 : j;
      const spanX = (iE - iW) * CELL_M || CELL_M;
      const spanZ = (jN - jS) * CELL_M || CELL_M;
      const gx = (cellHeight[j * GRID + iE] - cellHeight[j * GRID + iW]) / spanX;
      const gz = (cellHeight[jN * GRID + i] - cellHeight[jS * GRID + i]) / spanZ;
      aspectX[idx] = gx;
      aspectZ[idx] = gz;
      const slopeDeg = (Math.atan(Math.sqrt(gx * gx + gz * gz)) * 180) / Math.PI;
      slope[idx] = slopeDeg;

      const wd = waterDist[idx];

      // moisture: near water & west-facing & low-freq
      const westFacing = gx > 0 ? clamp(gx * 2.2, 0, 0.35) : 0; // faces -X (seaward)
      const nearWater = 1 - clamp(wd / 26, 0, 1);
      const mbase = sampleCoarse(fields.moist, u, w);
      let m = 0.34 + nearWater * 0.34 + westFacing + (mbase - 0.5) * 0.5;
      m = clamp(m, 0, 1);
      moisture[idx] = m;

      // snow: north-facing holds lower; steep sheds snow
      const northFacing = gz > 0 ? 120 : 0;
      const effLine = SNOW_LINE - northFacing;
      let sn = smoothstep(effLine - 80, effLine + 160, h);
      sn *= 1 - clamp((slopeDeg - 34) / 44, 0, 1) * 0.75;
      snow[idx] = clamp(sn, 0, 1);

      // forest: moist slopes, not snow, not beach, not water
      let f = 0;
      if (!isWater && channel[idx] === 0) {
        const beach = h < 4 && wd <= 1;
        if (!beach && snow[idx] < 0.5) {
          const dry = 1 - clamp((h - 300) / 700, 0, 1);
          f = (m - 0.34) * 1.7 - (slopeDeg / 60) * 0.5 + (sampleCoarse(fields.forestNoise, u, w) - 0.5) * 0.55;
          f *= dry;
          f = clamp(f, 0, 1);
        }
      }
      forest[idx] = f;

      // flood risk
      if (isWater) flood[idx] = 1;
      else flood[idx] = clamp((FLOOD_NONE - h) / (FLOOD_NONE - FLOOD_FULL), 0, 1);

      // amenity (cheap view test: distance to water + elevation band + slope)
      const gentle = 1 - clamp(slopeDeg / 25, 0, 1);
      const viewR = h >= AMENITY_VIEW_WATER_LO && h <= AMENITY_VIEW_WATER_HI && wd < 40 ? 1 : 0;
      const outlookR = h >= AMENITY_OUTLOOK_LO && h <= AMENITY_OUTLOOK_HI && wd < 60 ? 1 : 0;
      const moistComfort = 1 - Math.abs(m - 0.55) * 1.2;
      const aScore =
        0.35 * gentle +
        0.3 * viewR +
        0.25 * outlookR +
        0.1 * clamp(moistComfort, 0, 1) -
        0.25 * flood[idx] -
        0.2 * clamp(slopeDeg / 25, 0, 1);
      amenity[idx] = clamp(aScore, 0, 1);

      // developable (nature 0)
      const inChan = channel[idx] === 1;
      const slopeLimit = h > DEV_SLOPE_HIGH_ELEV ? DEV_SLOPE_HIGH_MAX : DEV_SLOPE_MAX;
      const dev =
        !isWater &&
        !inChan &&
        h >= DEV_ELEV_MIN &&
        h <= DEV_ELEV_MAX &&
        slopeDeg <= slopeLimit
          ? 1
          : 0;
      baseDevelopable[idx] = dev;
      if (dev) baseDevCount++;
      onPlain[idx] = sampleCoarse(fields.mask, u, w) < 0.22 ? 1 : 0;
    }
  }

  // Connected components of baseDevelopable (8-connectivity).
  const { componentId, componentSize, largest } = labelComponents(baseDevelopable);

  const genTimeMs = now() - t0;

  return {
    seed,
    height,
    cellHeight,
    slope,
    aspectX,
    aspectZ,
    moisture,
    snow,
    forest,
    flood,
    amenity,
    waterDistC: waterDist,
    submerged,
    channel,
    baseDevelopable,
    onPlain,
    componentId,
    componentSize,
    riverPath,
    riverSide: sh.riverSide,
    landCellCount,
    baseDevCount,
    largestComponent: largest,
    maxElev,
    westOceanTouch,
    genTimeMs,
  };
}

function now(): number {
  // Determinism-safe monotonic timer if present, else Date.
  const g = globalThis as { performance?: { now(): number } };
  if (g.performance && typeof g.performance.now === "function") return g.performance.now();
  return Date.now();
}

// ---------------------------------------------------------------------------
// river helpers
// ---------------------------------------------------------------------------

/** Carve a deterministic downhill river from the foothills to the bay. */
function carveRiver(
  sh: Shape,
  height: Float32Array,
  sampleHeightAt: (x: number, z: number) => number,
  channel: Uint8Array,
  submerged: Uint8Array,
): Int32Array {
  const rng = mulberry32((sh.bayTipX * 2654435761) >>> 0);
  // Find a source: a high-ish land cell in the foothills heading.
  let bestIdx = -1;
  let bestScore = -Infinity;
  for (let s = 0; s < 900; s++) {
    const i = Math.floor(0.5 * GRID + rng() * 0.3 * GRID);
    const j = Math.floor(0.42 * GRID + rng() * 0.35 * GRID);
    const idx = j * GRID + i;
    if (submerged[idx]) continue;
    const h = sampleHeightAt((i + 0.5) * CELL_M, (j + 0.5) * CELL_M);
    if (h < 250 || h > 1400) continue;
    // prefer a local high point that can drain west to the bay
    const score = h - i * 2; // higher, more easterly
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  if (bestIdx < 0) {
    for (let j = 0; j < GRID; j++)
      for (let i = GRID / 2; i < GRID; i++) {
        const idx = j * GRID + i;
        if (!submerged[idx]) {
          bestIdx = idx;
          break;
        }
      }
  }

  const path: number[] = [];
  let ci = bestIdx % GRID;
  let cj = Math.floor(bestIdx / GRID);
  const visited = new Set<number>();
  const neigh = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ];
  let guard = 0;
  while (guard++ < 6000) {
    const idx = cj * GRID + ci;
    if (submerged[idx]) break; // reached the bay
    if (visited.has(idx)) break;
    visited.add(idx);
    path.push(idx);
    // meander offset
    const wob = Math.sin(path.length * 0.35 + sh.meanderPhase) * 0.5;
    // choose steepest-descent neighbour
    let ni = -1;
    let nj = -1;
    let bestH = sampleHeightAt((ci + 0.5) * CELL_M, (cj + 0.5) * CELL_M);
    let bestKey = Infinity;
    for (const [dx, dz] of neigh) {
      const ii = ci + dx;
      const jj = cj + dz;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const nh = sampleHeightAt((ii + 0.5) * CELL_M, (jj + 0.5) * CELL_M);
      // bias west (drain to the bay) + slight seeded wobble
      const key = nh + dx * -3 + (dz - wob) * 1.5 + rng() * 1.2;
      if (key < bestKey) {
        bestKey = key;
        bestH = nh;
        ni = ii;
        nj = jj;
      }
    }
    if (ni < 0) break;
    // if no downhill available, force westward progress
    if (bestH >= sampleHeightAt((ci + 0.5) * CELL_M, (cj + 0.5) * CELL_M) - 0.01) {
      if (ci > 0) {
        ni = ci - 1;
        nj = cj;
      } else break;
    }
    ci = ni;
    cj = nj;
  }

  const pathArr = Int32Array.from(path);
  const n = path.length;
  // Stamp the channel: carve and flatten toward the mouth.
  for (let k = 0; k < n; k++) {
    const idx = path[k];
    const i = idx % GRID;
    const j = Math.floor(idx / GRID);
    channel[idx] = 1;
    const t = 1 - k / Math.max(1, n - 1); // 1 at source, 0 at mouth
    const a0 = Math.floor(i * (HS / GRID));
    const b0 = Math.floor(j * (HS / GRID));
    const a1 = Math.ceil((i + 1) * (HS / GRID));
    const b1 = Math.ceil((j + 1) * (HS / GRID));
    // carve a notch; near the mouth flatten to a floodplain just above sea
    for (let b = b0; b <= b1; b++) {
      if (b < 0 || b > HS) continue;
      for (let a = a0; a <= a1; a++) {
        if (a < 0 || a > HS) continue;
        const p = b * HEIGHTMAP + a;
        const cur = height[p];
        if (cur < WATER_LEVEL) continue;
        const carve = lerp(0.4, 7, t); // deeper upstream gorge
        let target = cur - carve;
        if (t < 0.25) target = Math.min(target, lerp(0.6, 3, t / 0.25)); // floodplain near mouth
        height[p] = Math.max(0.05, target);
      }
    }
  }
  return pathArr;
}

// BFS multi-source distance to submerged water (cells).
function computeWaterDist(submerged: Uint8Array): Float32Array {
  const dist = new Float32Array(GRID * GRID).fill(Infinity);
  const queue = new Int32Array(GRID * GRID);
  let head = 0;
  let tail = 0;
  for (let k = 0; k < GRID * GRID; k++) {
    if (submerged[k]) {
      dist[k] = 0;
      queue[tail++] = k;
    }
  }
  while (head < tail) {
    const k = queue[head++];
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const d = dist[k] + 1;
    // 4-neighbours
    if (i > 0 && dist[k - 1] > d) {
      dist[k - 1] = d;
      queue[tail++] = k - 1;
    }
    if (i < GRID - 1 && dist[k + 1] > d) {
      dist[k + 1] = d;
      queue[tail++] = k + 1;
    }
    if (j > 0 && dist[k - GRID] > d) {
      dist[k - GRID] = d;
      queue[tail++] = k - GRID;
    }
    if (j < GRID - 1 && dist[k + GRID] > d) {
      dist[k + GRID] = d;
      queue[tail++] = k + GRID;
    }
  }
  // Cap far distance so downstream math is bounded.
  for (let k = 0; k < dist.length; k++) if (!Number.isFinite(dist[k])) dist[k] = 1e3;
  return dist;
}

function labelComponents(dev: Uint8Array): {
  componentId: Int32Array;
  componentSize: Int32Array;
  largest: number;
} {
  const id = new Int32Array(GRID * GRID).fill(-1);
  const stack = new Int32Array(GRID * GRID);
  const sizes: number[] = [];
  let comp = 0;
  let largest = 0;
  for (let start = 0; start < GRID * GRID; start++) {
    if (dev[start] === 0 || id[start] !== -1) continue;
    let top = 0;
    stack[top++] = start;
    id[start] = comp;
    let size = 0;
    while (top > 0) {
      const k = stack[--top];
      size++;
      const i = k % GRID;
      const j = (k / GRID) | 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (di === 0 && dj === 0) continue;
          const ii = i + di;
          const jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
          const nk = jj * GRID + ii;
          if (dev[nk] === 1 && id[nk] === -1) {
            id[nk] = comp;
            stack[top++] = nk;
          }
        }
      }
    }
    sizes[comp] = size;
    if (size > largest) largest = size;
    comp++;
  }
  return { componentId: id, componentSize: Int32Array.from(sizes), largest };
}

// ---------------------------------------------------------------------------
// protection (depends on genesis nature + government)
// ---------------------------------------------------------------------------
function computeProtection(
  base: TerrainBase,
  nature: number,
  government: Government,
): Uint8Array {
  const honor = GOVERNMENT[government].honorNature;
  const n = nature / 100;
  const protectedMask = new Uint8Array(GRID * GRID);
  const dev = base.baseDevelopable;

  const shoreCells = lerp(0, SHORE_BUFFER_CELLS, n); // not scaled by honor (the sea)
  const ripCells = lerp(0, RIPARIAN_BUFFER_CELLS, n) * honor;
  const wedgeCells = lerp(0, WEDGE_BUFFER_CELLS, n) * honor;

  // Shoreline buffer (distance to water).
  if (shoreCells > 0) {
    for (let k = 0; k < GRID * GRID; k++) {
      if (dev[k] && base.waterDistC[k] <= shoreCells) protectedMask[k] = 1;
    }
  }

  // Riparian buffer: distance to channel <= ripCells.
  if (ripCells > 0) {
    const chDist = distanceToMask(base.channel, Math.ceil(ripCells) + 1);
    for (let k = 0; k < GRID * GRID; k++) {
      if (dev[k] && chDist[k] <= ripCells) protectedMask[k] = 1;
    }
  }

  // Wedge: a one-side band along the river from foothills to bay.
  if (wedgeCells > 0) {
    buildWedge(base.riverPath, base.riverSide, wedgeCells, dev, protectedMask, base);
  }

  // Parks on the best-amenity plain cells.
  const parkCount = Math.round(n * PARK_RESERVE_FRACTION * base.baseDevCount * honor);
  if (parkCount > 0) reserveParks(base, dev, parkCount, protectedMask);

  return protectedMask;
}

function distanceToMask(mask: Uint8Array, maxR: number): Float32Array {
  const dist = new Float32Array(GRID * GRID).fill(Infinity);
  const queue = new Int32Array(GRID * GRID);
  let head = 0;
  let tail = 0;
  for (let k = 0; k < GRID * GRID; k++) {
    if (mask[k]) {
      dist[k] = 0;
      queue[tail++] = k;
    }
  }
  while (head < tail) {
    const k = queue[head++];
    const i = k % GRID;
    const j = (k / GRID) | 0;
    if (dist[k] >= maxR) continue;
    const d = dist[k] + 1;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const nk = jj * GRID + ii;
        if (dist[nk] > d) {
          dist[nk] = d;
          queue[tail++] = nk;
        }
      }
  }
  for (let k = 0; k < dist.length; k++) if (!Number.isFinite(dist[k])) dist[k] = 1e3;
  return dist;
}

function buildWedge(
  riverPath: Int32Array,
  side: number,
  widthCells: number,
  dev: Uint8Array,
  protectedMask: Uint8Array,
  base: TerrainBase,
): void {
  const n = riverPath.length;
  if (n < 2) return;
  for (let k = 0; k < n; k++) {
    const idx = riverPath[k];
    const i = idx % GRID;
    const j = (idx / GRID) | 0;
    const a = riverPath[Math.max(0, k - 1)];
    const b = riverPath[Math.min(n - 1, k + 1)];
    const dx = (b % GRID) - (a % GRID);
    const dz = ((b / GRID) | 0) - ((a / GRID) | 0);
    const len = Math.hypot(dx, dz) || 1;
    // perpendicular, chosen side
    const px = (-dz / len) * side;
    const pz = (dx / len) * side;
    for (let s = 1; s <= Math.ceil(widthCells); s++) {
      const ii = Math.round(i + px * s);
      const jj = Math.round(j + pz * s);
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) break;
      const nk = jj * GRID + ii;
      if (dev[nk] && base.waterDistC[nk] > 1) protectedMask[nk] = 1;
    }
  }
}

function reserveParks(
  base: TerrainBase,
  dev: Uint8Array,
  count: number,
  protectedMask: Uint8Array,
): void {
  // Select the highest-amenity developable plain cells that are not yet protected.
  // Partial selection by amenity with deterministic (j,i) tie-break.
  const cand: number[] = [];
  for (let k = 0; k < GRID * GRID; k++) {
    if (dev[k] && base.onPlain[k] && !protectedMask[k]) cand.push(k);
  }
  if (cand.length === 0) return;
  const take = Math.min(count, cand.length);
  // index by amenity descending; sort is one-time and bounded to plain candidates
  cand.sort((a, b) => base.amenity[b] - base.amenity[a] || a - b);
  for (let t = 0; t < take; t++) protectedMask[cand[t]] = 1;
}

// ---------------------------------------------------------------------------
// harbor + first road
// ---------------------------------------------------------------------------
function computeHarbor(devMask: Uint8Array, base: TerrainBase): Harbor | null {
  let best = -1;
  let bestComp = -1;
  let bestPref = -1;
  let bestI = Infinity;
  let bestJ = Infinity;
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      if (!devMask[k]) continue;
      if (!hasWaterNeighbor(k, base.submerged)) continue;
      const comp = base.componentSize[base.componentId[k]] || 0;
      const h = base.cellHeight[k];
      const pref = h >= HARBOR_PREF_LO && h <= HARBOR_PREF_HI ? 1 : 0;
      const better =
        comp > bestComp ||
        (comp === bestComp && pref > bestPref) ||
        (comp === bestComp && pref === bestPref && (i < bestI || (i === bestI && j < bestJ)));
      if (better) {
        best = k;
        bestComp = comp;
        bestPref = pref;
        bestI = i;
        bestJ = j;
      }
    }
  }
  if (best < 0) return null;
  const i = best % GRID;
  const j = (best / GRID) | 0;
  return { i, j, x: (i + 0.5) * CELL_M, z: (j + 0.5) * CELL_M, elevation: base.cellHeight[best] };
}

function hasWaterNeighbor(k: number, submerged: Uint8Array): boolean {
  const i = k % GRID;
  const j = (k / GRID) | 0;
  if (i > 0 && submerged[k - 1]) return true;
  if (i < GRID - 1 && submerged[k + 1]) return true;
  if (j > 0 && submerged[k - GRID]) return true;
  if (j < GRID - 1 && submerged[k + GRID]) return true;
  return false;
}

function computeFirstRoad(
  base: TerrainBase,
  devMask: Uint8Array,
  harbor: Harbor,
): { path: Int32Array; lenM: number; axisDeg: number } {
  const rng = mulberry32((base.seed ^ 0xabcdef1) >>> 0);
  // Inland direction = away from water at the harbor (gradient of waterDistC).
  const hi = harbor.i;
  const hj = harbor.j;
  const wd = base.waterDistC;
  let dirX = 1;
  let dirZ = 0;
  const gx = (wd[cellIdx(Math.min(hi + 1, GRID - 1), hj)] - wd[cellIdx(Math.max(hi - 1, 0), hj)]) || 1;
  const gz =
    (wd[cellIdx(hi, Math.min(hj + 1, GRID - 1))] - wd[cellIdx(hi, Math.max(hj - 1, 0))]) || 0;
  const dl = Math.hypot(gx, gz) || 1;
  dirX = gx / dl;
  dirZ = gz / dl;
  if (dirX < 0.2) {
    dirX = 0.95;
    dirZ = dirZ >= 0 ? 0.3 : -0.3;
  }

  const targetLen = lerp(ROAD_MIN_M, ROAD_MAX_M, rng());
  const neigh = [
    [1, 0],
    [1, 1],
    [1, -1],
    [0, 1],
    [0, -1],
    [2, 0],
    [2, 1],
    [2, -1],
    [-1, 1],
    [-1, -1],
    [-1, 0],
  ];
  const path: number[] = [cellIdx(hi, hj)];
  let ci = hi;
  let cj = hj;
  let acc = 0;
  const visited = new Set<number>([path[0]]);
  let guard = 0;
  const maxSteps = Math.ceil(targetLen / CELL_M) + 6;
  while (acc < targetLen && guard++ < maxSteps) {
    let bestScore = -Infinity;
    let ni = -1;
    let nj = -1;
    let ndist = 0;
    // seeded heading perturbation bends the walk
    const headingBias = (rng() - 0.5) * 0.6;
    for (const [dx, dz] of neigh) {
      const ii = ci + dx;
      const jj = cj + dz;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const nk = jj * GRID + ii;
      if (visited.has(nk)) continue;
      if (!devMask[nk]) continue;
      const h = base.cellHeight[nk];
      if (h < 2 || h > 90) continue; // prefer the terrace, allow gentle rise
      const pct = Math.tan((base.slope[nk] * Math.PI) / 180) * 100;
      if (pct > ROAD_REFUSE_SLOPE) continue;
      const stepX = dx * CELL_M;
      const stepZ = dz * CELL_M;
      const stepLen = Math.hypot(stepX, stepZ);
      // alignment with inland direction
      const align = (stepX * dirX + stepZ * dirZ) / (stepLen || 1);
      const slopePref =
        1 - Math.min(1, Math.abs(pct - (ROAD_PREFER_SLOPE_LO + ROAD_PREFER_SLOPE_HI) / 2) / 6);
      const score =
        align * 1.4 + slopePref * 0.9 + headingBias * 0.4 - Math.abs(dx < 0 ? 1.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        ni = ii;
        nj = jj;
        ndist = stepLen;
      }
    }
    if (ni < 0) break;
    ci = ni;
    cj = nj;
    acc += ndist;
    visited.add(cellIdx(ci, cj));
    path.push(cellIdx(ci, cj));
  }

  const pathArr = Int32Array.from(path);
  const last = pathArr[pathArr.length - 1];
  const li = last % GRID;
  const lj = (last / GRID) | 0;
  let axis = (Math.atan2((lj - hj) * CELL_M, (li - hi) * CELL_M) * 180) / Math.PI;
  axis = Math.round(axis / AXIS_QUANTUM_DEG) * AXIS_QUANTUM_DEG;
  return { path: pathArr, lenM: acc, axisDeg: axis };
}

// ---------------------------------------------------------------------------
// finalize (per genesis): protection, devFinal, harbor, road, axis, validity
// ---------------------------------------------------------------------------
export function finalizeTerrain(base: TerrainBase, genesis: Genesis): Terrain {
  let protectedMask = computeProtection(base, genesis.nature, genesis.government);

  // Laissez-faire frees the lowest-amenity 45% of a municipal protected set.
  if (genesis.government === "laissez_faire") {
    const muni = computeProtection(base, genesis.nature, "municipal");
    const muniCount = count1(muni);
    const freeCount = Math.round(LF_BUILD_ON_PROTECTED * muniCount);
    const cand: number[] = [];
    for (let k = 0; k < GRID * GRID; k++) if (muni[k]) cand.push(k);
    cand.sort((a, b) => base.amenity[a] - base.amenity[b] || a - b); // lowest amenity first
    for (let t = 0; t < Math.min(freeCount, cand.length); t++) protectedMask[cand[t]] = 0;
  }

  // Harbor pocket: the sea buffer (and riparian/wedge) must never remove every
  // shore-adjacent developable cell, because "a harbor cell exists" is required.
  // Exempt the best base shore cell and its near neighbourhood from protection.
  const harborBase = computeHarbor(base.baseDevelopable, base);
  if (harborBase) {
    const R = Math.max(2, Math.ceil(lerp(0, SHORE_BUFFER_CELLS, genesis.nature / 100)) + 1);
    clearHarborPocket(base, protectedMask, harborBase, R);
  }

  // devA for the pre-harbor (to locate the quay before punching the exception).
  const devA = new Uint8Array(GRID * GRID);
  for (let k = 0; k < GRID * GRID; k++)
    devA[k] = base.baseDevelopable[k] && !protectedMask[k] ? 1 : 0;

  let harborPre = computeHarbor(devA, base);

  // Working waterfront exception: heavy/port/freight keep >=4 contiguous shore cells.
  const quay = new Int32Array(0);
  const wantsWF = wantsWorkingWaterfront(genesis.economy, genesis.transport);
  let protectedFinal = protectedMask;
  if (wantsWF && harborPre) {
    protectedFinal = punchWaterfront(base, protectedMask, harborPre);
  }

  const devFinal = new Uint8Array(GRID * GRID);
  let devCount = 0;
  for (let k = 0; k < GRID * GRID; k++) {
    const d = base.baseDevelopable[k] && !protectedFinal[k] ? 1 : 0;
    devFinal[k] = d;
    if (d) devCount++;
  }

  const harbor = computeHarbor(devFinal, base) ?? harborPre ?? null;
  if (!harbor) {
    return {
      ...base,
      nature: genesis.nature,
      government: genesis.government,
      protected: protectedFinal,
      devFinal,
      devCount,
      harbor: null,
      firstRoad: new Int32Array(0),
      firstRoadLenM: 0,
      principalAxisDeg: 0,
      quayCells: quay,
      valid: false,
      validity: computeValidity(base, false),
    };
  }

  const road = computeFirstRoad(base, devFinal, harbor);
  const validity = computeValidity(base, true);

  return {
    ...base,
    nature: genesis.nature,
    government: genesis.government,
    protected: protectedFinal,
    devFinal,
    devCount,
    harbor,
    firstRoad: road.path,
    firstRoadLenM: road.lenM,
    principalAxisDeg: road.axisDeg,
    quayCells: quay,
    valid: validity.ok,
    validity,
  };
}

function wantsWorkingWaterfront(e: Economy, t: Genesis["transport"]): boolean {
  return e === "heavy_industry" || e === "port_commerce" || t === "freight";
}

function clearHarborPocket(
  base: TerrainBase,
  protectedMask: Uint8Array,
  harbor: Harbor,
  radius: number,
): void {
  const hi = harbor.i;
  const hj = harbor.j;
  const dev = base.baseDevelopable;
  for (let dj = -radius; dj <= radius; dj++) {
    for (let di = -radius; di <= radius; di++) {
      const ii = hi + di;
      const jj = hj + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const k = jj * GRID + ii;
      if (dev[k]) protectedMask[k] = 0;
    }
  }
}

function punchWaterfront(
  base: TerrainBase,
  protectedMask: Uint8Array,
  harbor: Harbor,
): Uint8Array {
  const out = Uint8Array.from(protectedMask);
  // Find a contiguous run of developable shore cells near the harbor and free up to 4.
  const dev = base.baseDevelopable;
  const start = cellIdx(harbor.i, harbor.j);
  const freed: number[] = [];
  // BFS on developable shore cells from harbor, freeing protected ones (up to 4).
  const seen = new Uint8Array(GRID * GRID);
  const queue: number[] = [start];
  seen[start] = 1;
  let head = 0;
  while (head < queue.length && freed.length < 4) {
    const k = queue[head++];
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const onShore =
      (i > 0 && base.submerged[k - 1]) ||
      (i < GRID - 1 && base.submerged[k + 1]) ||
      (j > 0 && base.submerged[k - GRID]) ||
      (j < GRID - 1 && base.submerged[k + GRID]);
    if (dev[k] && onShore) {
      if (out[k]) {
        out[k] = 0;
        freed.push(k);
      }
    }
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const nk = jj * GRID + ii;
        if (seen[nk]) continue;
        seen[nk] = 1;
        if (dev[nk]) queue.push(nk);
      }
  }
  return out;
}

function count1(m: Uint8Array): number {
  let c = 0;
  for (let k = 0; k < m.length; k++) c += m[k];
  return c;
}

// Seed-level reference developable fraction at nature 100 (strictest, honor=1).
const devPct100Cache = new Map<number, number>();
function devPct100(base: TerrainBase): number {
  const hit = devPct100Cache.get(base.seed);
  if (hit !== undefined) return hit;
  const prot = computeProtection(base, 100, "municipal");
  let c = 0;
  for (let k = 0; k < GRID * GRID; k++) if (base.baseDevelopable[k] && !prot[k]) c++;
  const pct = base.landCellCount > 0 ? c / base.landCellCount : 0;
  devPct100Cache.set(base.seed, pct);
  return pct;
}

function computeValidity(base: TerrainBase, hasHarbor: boolean): Validity {
  const devPctN0 = base.landCellCount > 0 ? base.baseDevCount / base.landCellCount : 0;
  const devPctN100 = devPct100(base);
  const largest = base.largestComponent;
  const ok =
    devPctN0 >= 0.12 &&
    devPctN100 >= 0.06 &&
    base.maxElev >= 1500 &&
    base.westOceanTouch &&
    largest >= 1500 &&
    hasHarbor;
  return {
    devPctN0,
    devPctN100,
    maxElev: base.maxElev,
    westOceanTouch: base.westOceanTouch,
    largestComponentN0: largest,
    hasHarbor,
    ok,
  };
}

export function terrainSummary(t: Terrain): TerrainSummary {
  let protectedCount = 0;
  for (let k = 0; k < t.protected.length; k++) if (t.protected[k]) protectedCount++;
  return {
    landCellCount: t.landCellCount,
    devCount: t.devCount,
    protectedShare: t.landCellCount > 0 ? protectedCount / t.landCellCount : 0,
    maxElev: t.maxElev,
  };
}
