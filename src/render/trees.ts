// Urbsetrus — trees.
//
// Instanced conifers on the slopes and broader trees on the plain, placed
// from the forest density field and cleared where the city built; parks keep
// theirs. A pool around the camera is enough: full trees nearby, simple cones
// at middle distance, and nothing beyond — the terrain shader already carries
// the canopy tint. The live pool stays under 80,000.

import * as THREE from "three";
import { CELL_M, GRID, LandUse } from "../sim/types";
import type { CityState } from "../sim/model";
import type { Terrain } from "../sim/terrain";

const TILE = 8; // cells per tile (256 m)
const NTILE = GRID / TILE;
const FULL_R = 720; // metres: full trees
const CONE_R = 1900; // metres: cones
const FULL_CAP = 24000;
const CONE_CAP = 54000;

function hashF(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

type Cand = { x: number; z: number; y: number; s: number; seed: number; conifer: boolean };

function makeFullGeo(conifer: boolean): THREE.BufferGeometry {
  // low-poly tree: crown + trunk, merged
  const crown = conifer
    ? new THREE.ConeGeometry(1, 3.1, 6)
    : new THREE.IcosahedronGeometry(1.1, 0);
  crown.translate(0, conifer ? 2.4 : 2.0, 0);
  if (!conifer) crown.scale(1, 0.82, 1);
  const trunk = new THREE.CylinderGeometry(0.09, 0.14, 1.2, 4);
  trunk.translate(0, 0.6, 0);
  const geos = [crown, trunk];
  let vc = 0;
  for (const g of geos) vc += g.getAttribute("position").count;
  const pos = new Float32Array(vc * 3);
  const nor = new Float32Array(vc * 3);
  let ic = 0;
  for (const g of geos) if (g.index) ic += g.index.count;
  const idx = new Uint32Array(ic);
  let vo = 0,
    io = 0;
  for (const g of geos) {
    const p = g.getAttribute("position");
    const n = g.getAttribute("normal");
    pos.set(p.array as Float32Array, vo * 3);
    nor.set(n.array as Float32Array, vo * 3);
    if (g.index) {
      for (let k = 0; k < g.index.count; k++) idx[io + k] = g.index.getX(k) + vo;
      io += g.index.count;
    }
    vo += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export type CityTrees = {
  mesh: THREE.Group;
  /** Regather the pool around the camera; returns true if it changed. */
  refresh: (s: CityState | null, camPos: THREE.Vector3, force: boolean) => boolean;
  dispose: () => void;
};

export function createTrees(terrain: Terrain): CityTrees {
  const group = new THREE.Group();
  group.name = "urb-trees";

  // --- candidates over the whole map, bucketed by tile ---------------------
  const tileList: number[][] = Array.from({ length: NTILE * NTILE }, () => []);
  const cands: Cand[] = [];
  {
    const { forest, slope, cellHeight, submerged } = terrain;
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const k = j * GRID + i;
        const d = forest[k];
        if (d < 0.18 || submerged[k]) continue;
        const h = cellHeight[k];
        if (h < 1) continue;
        const r = hashF(k * 1.7 + 3);
        if (r > d * 0.72) continue; // density thinning, deterministic
        const conifer = slope[k] > 16 || h > 380;
        cands.push({
          x: (i + 0.25 + 0.5 * hashF(k * 2.3)) * CELL_M,
          z: (j + 0.25 + 0.5 * hashF(k * 5.1)) * CELL_M,
          y: h,
          s: (conifer ? 0.8 : 0.7) + 0.6 * hashF(k * 3.9),
          seed: hashF(k * 9.7),
          conifer,
        });
        tileList[((j / TILE) | 0) * NTILE + ((i / TILE) | 0)].push(cands.length - 1);
      }
    }
  }

  const treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  const fullConifer = new THREE.InstancedMesh(makeFullGeo(true), treeMat, FULL_CAP);
  const fullBroad = new THREE.InstancedMesh(makeFullGeo(false), treeMat, FULL_CAP);
  const coneGeo = new THREE.ConeGeometry(1, 2.7, 4);
  coneGeo.translate(0, 1.55, 0);
  const cones = new THREE.InstancedMesh(coneGeo, treeMat, CONE_CAP);
  for (const m of [fullConifer, fullBroad, cones]) {
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.count = 0;
    group.add(m);
  }

  let lastTile = -1;
  const m4 = new THREE.Matrix4();
  const col = new THREE.Color();

  function place(m: THREE.InstancedMesh, n: number, c: Cand, flat: boolean): void {
    const s = c.s * (flat ? 1.15 : 1);
    m4.makeScale(s, s * (0.8 + 0.45 * c.seed), s);
    m4.setPosition(c.x, c.y, c.z);
    m.setMatrixAt(n, m4);
    const g = c.conifer ? 0.10 + 0.05 * c.seed : 0.16 + 0.08 * c.seed;
    col.setRGB(0.03 + 0.03 * c.seed, g, 0.03 + 0.02 * c.seed);
    m.setColorAt(n, col);
  }

  function gather(s: CityState | null, camPos: THREE.Vector3): void {
    const ct = ((camPos.z / (TILE * CELL_M)) | 0) * NTILE + ((camPos.x / (TILE * CELL_M)) | 0);
    const city = s?.urbanized;
    const park = s?.landUse;
    let nA = 0,
      nB = 0,
      nC = 0;
    const cx = camPos.x,
      cz = camPos.z;
    const tR = Math.ceil(CONE_R / (TILE * CELL_M));
    const ti = ((camPos.x / (TILE * CELL_M)) | 0), tj = ((camPos.z / (TILE * CELL_M)) | 0);
    for (let dj = -tR; dj <= tR; dj++) {
      for (let di = -tR; di <= tR; di++) {
        const ni = ti + di,
          nj = tj + dj;
        if (ni < 0 || nj < 0 || ni >= NTILE || nj >= NTILE) continue;
        const list = tileList[nj * NTILE + ni];
        for (let q = 0; q < list.length; q++) {
          const c = cands[list[q]];
          const dx = c.x - cx,
            dz = c.z - cz;
          const dist2 = dx * dx + dz * dz;
          if (dist2 > CONE_R * CONE_R) continue;
          // cleared where the city built — parks and timber lots keep trees
          if (city) {
            const gi = Math.min(GRID - 1, Math.max(0, (c.x / CELL_M) | 0));
            const gj = Math.min(GRID - 1, Math.max(0, (c.z / CELL_M) | 0));
            const k = gj * GRID + gi;
            if (city[k] === 1 && park && park[k] !== LandUse.Park) continue;
          }
          if (dist2 < FULL_R * FULL_R) {
            if (c.conifer) {
              if (nA < FULL_CAP) place(fullConifer, nA++, c, false);
            } else {
              if (nB < FULL_CAP) place(fullBroad, nB++, c, true);
            }
          } else if (nC < CONE_CAP) {
            place(cones, nC++, c, false);
          }
        }
      }
    }
    fullConifer.count = nA;
    fullBroad.count = nB;
    cones.count = nC;
    for (const m of [fullConifer, fullBroad, cones]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    lastTile = ct;
  }

  return {
    mesh: group,
    refresh: (s, camPos, force) => {
      const ct = ((camPos.z / (TILE * CELL_M)) | 0) * NTILE + ((camPos.x / (TILE * CELL_M)) | 0);
      if (!force && ct === lastTile) return false;
      gather(s, camPos);
      return true;
    },
    dispose: () => {
      fullConifer.geometry.dispose();
      fullBroad.geometry.dispose();
      coneGeo.dispose();
      treeMat.dispose();
    },
  };
}
