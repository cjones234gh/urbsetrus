// Urbsetrus — roads, highways, and rail as ribbons from the grid.
//
// Streets are 8 m asphalt, arterials carry a pale centre line, highways are
// 16 m with a median raised 1.5 m so they read from altitude, and rail is a
// narrow ballast ribbon with repeating ties. A segment built this year draws
// on along its length: vertices carry (buildYear, metres-along-run, runLength)
// and the fragment discards past the reveal front. Water crossings get a deck
// above the sea and simple piers.

import * as THREE from "three";
import { CELL_M, GRID } from "../sim/types";
import type { CityState } from "../sim/model";
import type { Terrain } from "../sim/terrain";

const ROAD_VS = /* glsl */ `
attribute float aYear;
attribute float aAlong;
attribute float aRun;
uniform float uRevealYear;
varying vec2 vUv;
varying float vLocal;
varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_vertex>
void main() {
  vUv = uv;
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  float y0 = floor(uRevealYear);
  vLocal = 1.0;
  if (aYear > y0 + 0.0001) {
    vLocal = 0.0; // not built yet
  } else if (y0 > 0.0 && abs(aYear - y0) < 0.0001) {
    // built this year: fill along the run as the fraction advances
    vLocal = step(aAlong, (uRevealYear - y0) * max(aRun, 1.0) + 0.5);
  }
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`;

const ROAD_FS = /* glsl */ `
uniform vec3 uColor;
uniform vec3 uLine;
uniform float uLineOn;   // 1 = pale centre line (arterial / highway median)
uniform float uTiesOn;   // 1 = rail ties and rails
uniform vec3 uBallast;
varying vec2 vUv;
varying float vLocal;
varying vec3 vW;
#include <common>
#include <logdepthbuf_pars_fragment>

float hash21(vec2 p) {
  p = fract(p * vec2(233.34, 851.73));
  p += dot(p, p + 23.45);
  return fract(p.x * p.y);
}

void main() {
  if (vLocal < 0.5) discard;
  #include <logdepthbuf_fragment>
  vec2 g = floor(vW.xz * 0.5);
  float grit = 0.9 + 0.2 * hash21(g);
  vec3 col = uColor * grit;
  if (uTiesOn > 0.5) {
    col = uBallast * (0.92 + 0.16 * hash21(floor(vW.xz * 2.0)));
    float tie = fract(vUv.x / 0.62);
    float band = smoothstep(0.0, 0.18, tie) * (1.0 - smoothstep(0.5, 0.68, tie));
    float across = smoothstep(0.92, 0.72, abs(vUv.y));
    col = mix(col, vec3(0.16, 0.12, 0.09), band * across);
    float rail = smoothstep(0.34, 0.28, abs(abs(vUv.y) - 0.46));
    col = mix(col, vec3(0.42, 0.43, 0.44), rail * 0.9);
  }
  if (uLineOn > 0.5) {
    float lane = smoothstep(0.075, 0.045, abs(vUv.y));
    float dash = step(0.35, fract(vUv.x / 6.0));
    col = mix(col, uLine, lane * dash * 0.85);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CELL = CELL_M;
const DX = [1, -1, 0, 0];
const DZ = [0, 0, 1, -1];

type Bucket = {
  pos: number[];
  nor: number[];
  uv: number[];
  year: number[];
  along: number[];
  run: number[];
  piers: number[];
};

function emptyBucket(): Bucket {
  return { pos: [], nor: [], uv: [], year: [], along: [], run: [], piers: [] };
}

/** One axis-aligned quad: dir 0=E 1=W 2=S 3=N, -1 = centre junction patch. */
function quad(
  b: Bucket,
  cx: number,
  cz: number,
  y: number,
  dir: number,
  half: number,
  along0: number,
  along1: number,
  year: number,
  run: number,
): void {
  let x0: number, x1: number, z0: number, z1: number;
  if (dir === -1) {
    x0 = cx - half;
    x1 = cx + half;
    z0 = cz - half;
    z1 = cz + half;
  } else if (dir === 0 || dir === 1) {
    const s = dir === 0 ? 1 : -1;
    x0 = s === 1 ? cx : cx - CELL / 2;
    x1 = s === 1 ? cx + CELL / 2 : cx;
    z0 = cz - half;
    z1 = cz + half;
  } else {
    const s = dir === 2 ? 1 : -1;
    z0 = s === 1 ? cz : cz - CELL / 2;
    z1 = s === 1 ? cz + CELL / 2 : cz;
    x0 = cx - half;
    x1 = cx + half;
  }
  const push = (px: number, pz: number, u: number, v: number) => {
    b.pos.push(px, y, pz);
    b.nor.push(0, 1, 0);
    b.uv.push(u, v);
    b.year.push(year);
    b.along.push(u);
    b.run.push(run);
  };
  // winding points +Y
  push(x0, z0, along0, -1);
  push(x0, z1, along0, 1);
  push(x1, z1, along1, 1);
  push(x0, z0, along0, -1);
  push(x1, z1, along1, 1);
  push(x1, z0, along1, -1);
}

export type CityRoads = {
  mesh: THREE.Group;
  /** 0..1 of the current year draws on along its segments. */
  setReveal: (yearFrac: number) => void;
  rebuild: (s: CityState) => void;
  dispose: () => void;
};

export function createRoads(terrain: Terrain): CityRoads {
  const group = new THREE.Group();
  group.name = "urb-roads";
  const cellHeight = terrain.cellHeight;

  const prevRoad = new Uint8Array(GRID * GRID);
  const prevRail = new Uint8Array(GRID * GRID);
  const cellYearRoad = new Int32Array(GRID * GRID);
  const cellYearRail = new Int32Array(GRID * GRID);
  let primed = false;

  const materials = new Map<string, THREE.ShaderMaterial>();
  function material(kind: string, color: number, line: number, ties: number, ballast: number) {
    let m = materials.get(kind);
    if (!m) {
      m = new THREE.ShaderMaterial({
        vertexShader: ROAD_VS,
        fragmentShader: ROAD_FS,
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uLine: { value: new THREE.Color(0.55, 0.55, 0.5) },
          uLineOn: { value: line },
          uTiesOn: { value: ties },
          uBallast: { value: new THREE.Color(ballast) },
          uRevealYear: { value: 1e9 },
        },
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      materials.set(kind, m);
    }
    return m;
  }

  function groundAt(i: number, j: number): number {
    const k = j * GRID + i;
    let h = cellHeight[k];
    if (i > 0) h = Math.max(h, cellHeight[k - 1]);
    if (i < GRID - 1) h = Math.max(h, cellHeight[k + 1]);
    if (j > 0) h = Math.max(h, cellHeight[k - GRID]);
    if (j < GRID - 1) h = Math.max(h, cellHeight[k + GRID]);
    return h;
  }

  function rebuild(s: CityState): void {
    const year = s.year;
    const dirsRoad = new Uint8Array(GRID * GRID);
    const dirsRail = new Uint8Array(GRID * GRID);
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        const r = s.roadClass[k] !== 0 ? 1 : 0;
        const rl = s.railClass[k] !== 0 ? 1 : 0;
        if (primed) {
          if (r && !prevRoad[k]) cellYearRoad[k] = year;
          if (rl && !prevRail[k]) cellYearRail[k] = year;
        }
        prevRoad[k] = r;
        prevRail[k] = rl;
        if (r) {
          if (i < GRID - 1 && s.roadClass[k + 1]) dirsRoad[k] |= 1;
          if (i > 0 && s.roadClass[k - 1]) dirsRoad[k] |= 2;
          if (j < GRID - 1 && s.roadClass[k + GRID]) dirsRoad[k] |= 4;
          if (j > 0 && s.roadClass[k - GRID]) dirsRoad[k] |= 8;
        }
        if (rl) {
          if (i < GRID - 1 && s.railClass[k + 1]) dirsRail[k] |= 1;
          if (i > 0 && s.railClass[k - 1]) dirsRail[k] |= 2;
          if (j < GRID - 1 && s.railClass[k + GRID]) dirsRail[k] |= 4;
          if (j > 0 && s.railClass[k - GRID]) dirsRail[k] |= 8;
        }
      }
    }
    primed = true;

    // build order along each fresh segment: BFS from the old-network edge
    const along = new Float32Array(GRID * GRID);
    const runLen = new Float32Array(GRID * GRID);
    {
      const q: number[] = [];
      for (let k = 0; k < GRID * GRID; k++) {
        if (cellYearRoad[k] !== year || s.roadClass[k] === 0) continue;
        const i = k % GRID,
          j = (k / GRID) | 0;
        for (let d = 0; d < 4; d++) {
          const ni = i + DX[d],
            nj = j + DZ[d];
          if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
          const nk = nj * GRID + ni;
          if (s.roadClass[nk] !== 0 && cellYearRoad[nk] !== year) {
            along[k] = 0;
            q.push(k);
            break;
          }
        }
      }
      for (let h = 0; h < q.length; h++) {
        const k = q[h];
        const i = k % GRID,
          j = (k / GRID) | 0;
        for (let d = 0; d < 4; d++) {
          const ni = i + DX[d],
            nj = j + DZ[d];
          if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
          const nk = nj * GRID + ni;
          if (s.roadClass[nk] !== 0 && cellYearRoad[nk] === year && nk !== k && q.indexOf(nk) < 0 && along[nk] === 0) {
            along[nk] = along[k] + CELL;
            q.push(nk);
          }
        }
      }
      for (let k = 0; k < GRID * GRID; k++) runLen[k] = Math.max(CELL, along[k] + CELL);
    }

    // A wet cell only earns a deck when it is water deep enough to need one
    // AND sits on a crossing that reaches dry land on BOTH sides within a
    // bay's width: a shelf road parallel to the coast has open sea on one
    // flank and decking those reads as a comb wall at the waterline.
    const isWet = (i: number, j: number): boolean =>
      j >= 0 && i >= 0 && i < GRID && j < GRID && terrain.cellHeight[j * GRID + i] < -0.5;
    // steps to dry ground along (di,dj); Infinity when the water never ends
    const dryDist = (i: number, j: number, di: number, dj: number): number => {
      let n = 1;
      let ci = i + di;
      let cj = j + dj;
      while (isWet(ci, cj)) {
        if (n > 18) return Infinity;
        n++;
        ci += di;
        cj += dj;
      }
      // the map edge is not a shore: a run ending there reaches nowhere
      if (ci < 0 || cj < 0 || ci >= GRID || cj >= GRID) return Infinity;
      return n;
    };
    const isCrossing = (i: number, j: number): boolean => {
      const a = dryDist(i, j, 1, 0);
      const b = dryDist(i, j, -1, 0);
      if (a !== Infinity && b !== Infinity && a + b <= 20) return true;
      const c = dryDist(i, j, 0, 1);
      const d = dryDist(i, j, 0, -1);
      return c !== Infinity && d !== Infinity && c + d <= 20;
    };

    const buckets: Record<string, Bucket> = {
      street: emptyBucket(),
      arterial: emptyBucket(),
      highway: emptyBucket(),
      rail: emptyBucket(),
    };
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        const isRail = s.roadClass[k] === 0 && s.railClass[k] !== 0;
        const cls = isRail ? s.railClass[k] : s.roadClass[k];
        if (!cls) continue;
        const dirs = (isRail ? dirsRail : dirsRoad)[k];
        const bits = (dirs & 1 ? 1 : 0) + (dirs & 2 ? 1 : 0) + (dirs & 4 ? 1 : 0) + (dirs & 8 ? 1 : 0);
        const cx = (i + 0.5) * CELL,
          cz = (j + 0.5) * CELL;
        const own = terrain.cellHeight[k];
        const gh = groundAt(i, j);
        const wet = own < -0.5;
        // below the sea surface a road exists only as a crossing deck —
        // anything else there is the model's bridged sea, not a street
        if (own < 0.45 && !isCrossing(i, j)) continue;
        // follow the cell's own height, lifted toward uphill neighbours so
        // slopes do not swallow the ribbon (cell-average height sits below
        // corner vertices on slopes) — capped so a coastal cell never climbs
        // to dry-land height and walls the shore
        const lift = Math.min(Math.max(gh - own, 0), 3);
        let y: number, half: number, key: string;
        if (isRail) {
          y = Math.max(own, 0.2) + lift + 0.35;
          half = 2.6;
          key = "rail";
        } else if (cls === 3) {
          y = (wet ? 0.2 : own + lift) + 1.5;
          half = 8;
          key = "highway";
        } else if (cls === 2) {
          y = own + lift + 0.32;
          half = 5.5;
          key = "arterial";
        } else {
          y = own + lift + 0.3;
          half = 4;
          key = "street";
        }
        if (wet && !isRail) {
          y = Math.max(y, 1.1);
          if ((i + j) % 2 === 0) buckets[key].piers.push(cx, cz, y, Math.min(gh, -0.5));
        }
        const by = isRail ? cellYearRail[k] : cellYearRoad[k];
        const al = isRail ? 0 : along[k];
        const rn = isRail ? CELL : runLen[k];
        const b = buckets[key];
        if (bits !== 1) quad(b, cx, cz, y - 0.01, -1, half, al, al + CELL, by, rn);
        for (let d = 0; d < 4; d++) {
          if (dirs & (1 << d)) {
            const a0 = al + (d === 0 || d === 2 ? CELL / 2 : 0);
            const a1 = al + (d === 0 || d === 2 ? CELL : CELL / 2);
            quad(b, cx, cz, y, d, half, a0, a1, by, rn);
          }
        }
      }
    }

    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    group.clear();
    const specs: [string, THREE.ShaderMaterial][] = [
      ["street", material("street", 0x2b2e33, 0, 0, 0.2)],
      ["arterial", material("arterial", 0x35383e, 1, 0, 0.2)],
      ["highway", material("highway", 0x3d4046, 1, 0, 0.2)],
      ["rail", material("rail", 0x454545, 0, 1, 0.28)],
    ];
    for (const [key, mat] of specs) {
      const b = buckets[key];
      if (!b.pos.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(b.nor, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
      geo.setAttribute("aYear", new THREE.Float32BufferAttribute(b.year, 1));
      geo.setAttribute("aAlong", new THREE.Float32BufferAttribute(b.along, 1));
      geo.setAttribute("aRun", new THREE.Float32BufferAttribute(b.run, 1));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = "urb-road-" + key;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    const pierVals = buckets.highway.piers.concat(buckets.street.piers, buckets.arterial.piers);
    if (pierVals.length) {
      const count = pierVals.length / 4;
      const geo = new THREE.BoxGeometry(1.6, 1, 1.6);
      const mat = new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.9 });
      const inst = new THREE.InstancedMesh(geo, mat, count);
      const m4 = new THREE.Matrix4();
      for (let n = 0; n < count; n++) {
        const x = pierVals[n * 4],
          z = pierVals[n * 4 + 1],
          top = pierVals[n * 4 + 2],
          bot = pierVals[n * 4 + 3];
        const h = Math.max(1, top - bot + 1);
        m4.makeScale(1, h, 1);
        m4.setPosition(x, top - h / 2, z);
        inst.setMatrixAt(n, m4);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.name = "urb-road-piers";
      group.add(inst);
    }
  }

  return {
    mesh: group,
    setReveal: (yearFrac: number) => {
      for (const m of materials.values()) m.uniforms.uRevealYear.value = yearFrac;
    },
    rebuild,
    dispose: () => {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      for (const m of materials.values()) m.dispose();
    },
  };
}
