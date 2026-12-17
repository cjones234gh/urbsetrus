// Urbsetrus — traffic.
//
// Cars are a pool of low boxes on lane offsets of cells that carry traffic;
// people are a pool of simple figures on sidewalk offsets, drawn only when
// the camera is close enough that they read. Neither pool simulates lives:
// counts follow each cell's relative traffic (frontage value), positions
// advance along corridors, and both pools vanish when the camera is too high.

import * as THREE from "three";
import { CELL_M, GRID } from "../sim/types";
import type { CityState } from "../sim/model";
import type { Terrain } from "../sim/terrain";

const CAR_CAP = 2200;
const PEOPLE_CAP = 1500;
const PEOPLE_R = 350; // draw radius around the camera
const CAR_MAX_Y = 1200; // hide cars from hero altitudes
const PERSON_MAX_Y = 420;

const DX = [1, -1, 0, 0];
const DZ = [0, 0, 1, -1];

function hashF(n: number): number {
  const s = Math.sin(n * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

type Agent = { k: number; dir: number; t: number; speed: number; alive: number };

export type CityTraffic = {
  mesh: THREE.Group;
  rebuild: (s: CityState) => void;
  tick: (dt: number, camPos: THREE.Vector3, time: number) => void;
  dispose: () => void;
};

export function createTraffic(terrain: Terrain): CityTraffic {
  const group = new THREE.Group();
  group.name = "urb-traffic";
  const cellHeight = terrain.cellHeight;

  // ---- weight field: frontage value per road cell --------------------------
  const weight = new Float32Array(GRID * GRID);
  const isRoad = new Uint8Array(GRID * GRID);
  let hotCells: number[] = []; // road cells sorted-ish by weight, for spawns
  const dirsOf = new Uint8Array(GRID * GRID);

  function rebuild(s: CityState): void {
    weight.fill(0);
    const b = s.buildings;
    for (let i = 0; i < s.buildingCount; i++) {
      const v = b.value[i] * (b.use[i] === 8 ? 0.5 : 1); // residents trip less
      if (v <= 0) continue;
      const cell = b.cell[i];
      const ci = cell % GRID,
        cj = (cell / GRID) | 0;
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const ni = ci + di,
            nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
          const k = nj * GRID + ni;
          if (s.roadClass[k] && !s.railClass[k]) {
            const d = Math.abs(di) + Math.abs(dj);
            weight[k] += v / (1 + d * d);
          }
        }
      }
    }
    hotCells = [];
    for (let k = 0; k < GRID * GRID; k++) {
      isRoad[k] = s.roadClass[k] !== 0 && s.railClass[k] === 0 ? 1 : 0;
      let d = 0;
      if (isRoad[k]) {
        const i = k % GRID,
          j = (k / GRID) | 0;
        if (i < GRID - 1 && s.roadClass[k + 1]) d |= 1;
        if (i > 0 && s.roadClass[k - 1]) d |= 2;
        if (j < GRID - 1 && s.roadClass[k + GRID]) d |= 4;
        if (j > 0 && s.roadClass[k - GRID]) d |= 8;
      }
      dirsOf[k] = d;
    }
    // bucketed sample of the road cells weighted by traffic
    let total = 0;
    for (let k = 0; k < GRID * GRID; k++) total += weight[k];
    if (total > 0) {
      const target = Math.min(CAR_CAP, Math.max(80, Math.round(s.urbanizedCount * 0.35)));
      for (let k = 0; k < GRID * GRID; k++) {
        if (!isRoad[k]) continue;
        const p = (weight[k] / Math.max(1e-6, total)) * target * 6 + 0.002;
        const n = Math.min(6, Math.floor(p) + (hashF(k) < p % 1 ? 1 : 0));
        for (let q = 0; q < n; q++) hotCells.push(k);
      }
    }
    for (const a of carAgents) a.alive = 0;
    for (const a of peopleAgents) a.alive = 0;
  }

  // ---- meshes ---------------------------------------------------------------
  const carGeo = new THREE.BoxGeometry(4.5, 1.4, 1.9);
  carGeo.translate(0, 0.7, 0);
  const carMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.45, metalness: 0.35 });
  const cars = new THREE.InstancedMesh(carGeo, carMat, CAR_CAP);
  cars.frustumCulled = false;
  group.add(cars);

  const personGeo = new THREE.CapsuleGeometry(0.28, 1.1, 2, 5);
  personGeo.translate(0, 0.95, 0);
  const personMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const people = new THREE.InstancedMesh(personGeo, personMat, PEOPLE_CAP);
  people.frustumCulled = false;
  group.add(people);

  const carAgents: Agent[] = Array.from({ length: CAR_CAP }, () => ({ k: -1, dir: 0, t: 0, speed: 0, alive: 0 }));
  const peopleAgents: Agent[] = Array.from({ length: PEOPLE_CAP }, () => ({ k: -1, dir: 0, t: 0, speed: 0, alive: 0 }));
  const carCols = [0.42, 0.5, 0.52, 0.16, 0.09, 0.55, 0.3, 0.5].map((v) => v);
  const m4 = new THREE.Matrix4();
  const rot = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();
  let rng = 0x2f6b24 >>> 0;
  function rnd(): number {
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    rng >>>= 0;
    return rng / 4294967296;
  }

  function spawn(a: Agent, near?: THREE.Vector3, peopleMode = false): void {
    if (!hotCells.length) {
      a.alive = 0;
      return;
    }
    let k = -1;
    if (near) {
      // search a few hot cells for one near the camera
      for (let tries = 0; tries < 24; tries++) {
        const cand = hotCells[(rnd() * hotCells.length) | 0];
        const i = cand % GRID,
          j = (cand / GRID) | 0;
        const dx = (i + 0.5) * CELL_M - near.x,
          dz = (j + 0.5) * CELL_M - near.z;
        if (dx * dx + dz * dz < (peopleMode ? PEOPLE_R : 900) ** 2) {
          k = cand;
          break;
        }
      }
    } else {
      k = hotCells[(rnd() * hotCells.length) | 0];
    }
    if (k < 0 || !dirsOf[k]) {
      a.alive = 0;
      return;
    }
    a.k = k;
    a.dir = (rnd() * 4) | 0;
    if (!(dirsOf[k] & (1 << a.dir))) a.dir = [0, 1, 2, 3].find((d) => dirsOf[k] & (1 << d)) ?? 0;
    a.t = rnd();
    a.speed = peopleMode ? 1.4 : 7 + rnd() * 7;
    a.alive = 1;
  }

  function placeAgent(
    m: THREE.InstancedMesh,
    n: number,
    a: Agent,
    lane: number, // metres off centreline; sign flips with side of street
    hide: boolean,
  ): void {
    if (!a.alive || hide || a.k < 0) {
      m4.makeScale(0, 0, 0);
      m.setMatrixAt(n, m4);
      return;
    }
    const i = a.k % GRID,
      j = (a.k / GRID) | 0;
    const cx = (i + 0.5) * CELL_M,
      cz = (j + 0.5) * CELL_M;
    const d = a.dir;
    const px = cx + DX[d] * (a.t - 0.5) * CELL_M + DZ[d] * lane;
    const pz = cz + DZ[d] * (a.t - 0.5) * CELL_M + DX[d] * -lane;
    const y = Math.max(cellHeight[a.k], 0.2) + 0.2;
    m4.makeRotationY(Math.atan2(-DZ[d], DX[d]));
    m4.scale(one);
    m4.setPosition(px, y, pz);
    m.setMatrixAt(n, m4);
  }

  function advance(a: Agent, dt: number): void {
    a.t += (a.speed * dt) / CELL_M;
    while (a.t >= 1) {
      const i = a.k % GRID,
        j = (a.k / GRID) | 0;
      const ni = i + DX[a.dir],
        nj = j + DZ[a.dir];
      const nk = ni >= 0 && nj >= 0 && ni < GRID && nj < GRID ? nj * GRID + ni : -1;
      a.t -= 1;
      if (nk < 0 || !dirsOf[nk]) {
        a.alive = 0;
        return;
      }
      a.k = nk;
      // prefer straight, else any legal turn
      const back = a.dir ^ 1; // 0<->1, 2<->3 only for our E,W,S,N order
      const straight = dirsOf[nk] & (1 << a.dir);
      if (!straight) {
        const opts: number[] = [];
        for (let d = 0; d < 4; d++) if (d !== back && dirsOf[nk] & (1 << d)) opts.push(d);
        if (!opts.length) {
          a.alive = 0;
          return;
        }
        a.dir = opts[(rnd() * opts.length) | 0];
      }
      void back;
    }
  }

  return {
    mesh: group,
    rebuild,
    tick: (dt, camPos, time) => {
      const high = camPos.y > CAR_MAX_Y;
      const veryHigh = camPos.y > PERSON_MAX_Y;
      let nCar = 0;
      for (const a of carAgents) {
        if (!a.alive) {
          if (!high && rnd() < 0.08) spawn(a);
        } else advance(a, dt);
        placeAgent(cars, nCar++, a, a.dir % 2 === 0 ? 2.2 : -2.2, high);
        if (a.alive && !high) {
          const cIdx = (a.k * 1.7 + a.dir) | 0;
          col.setScalar(carCols[Math.abs(cIdx) % carCols.length]);
          cars.setColorAt(nCar - 1, col);
        }
      }
      cars.count = high ? 0 : CAR_CAP;
      cars.instanceMatrix.needsUpdate = true;
      if (cars.instanceColor) cars.instanceColor.needsUpdate = true;

      let nP = 0;
      if (!veryHigh) {
        for (const a of peopleAgents) {
          if (!a.alive) {
            if (rnd() < 0.05) spawn(a, camPos, true);
          } else advance(a, dt);
          // a little stride wobble so they read alive at close range
          const bob = a.alive ? Math.sin(time * 9 + a.k) * 0.03 : 0;
          const hide = a.alive
            ? (() => {
                const i = a.k % GRID,
                  j = (a.k / GRID) | 0;
                const dx = (i + 0.5) * CELL_M - camPos.x,
                  dz = (j + 0.5) * CELL_M - camPos.z;
                return dx * dx + dz * dz > (PEOPLE_R + 60) ** 2;
              })()
            : true;
          placeAgent(people, nP, a, a.dir % 2 === 0 ? 4.6 : -4.6, hide);
          if (a.alive) {
            col.setHSL(0.08 + 0.9 * hashF(a.k), 0.35, 0.32 + 0.2 * hashF(a.k * 3));
            people.setColorAt(nP, col);
            if (bob) {
              const mm = new THREE.Matrix4();
              people.getMatrixAt(nP, mm);
              mm.elements[13] += bob;
              people.setMatrixAt(nP, mm);
            }
          }
          nP++;
        }
        people.count = PEOPLE_CAP;
      } else {
        people.count = 0;
      }
      people.instanceMatrix.needsUpdate = true;
      if (people.instanceColor) people.instanceColor.needsUpdate = true;
    },
    dispose: () => {
      carGeo.dispose();
      carMat.dispose();
      personGeo.dispose();
      personMat.dispose();
    },
  };
}
