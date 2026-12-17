// Urbsetrus — metrics measured from the final state, for the instruments and tests.
// Everything here is read from the city that was built, never copied from the
// genesis controls. Tests assert these measurements, not the prose label.

import { GRID, CELL_M, NO_BUILDING, LandUse, RoadClass, RailClass } from "./types";
import { LABOR_FRACTION } from "./coefficients";
import type { CityState } from "./model";

export type LandShares = {
  residential: number;
  industrial: number;
  office: number;
  retail: number;
  civic: number;
  park: number;
  roadRail: number;
  yard: number;
};

export type Metrics = {
  population: number;
  jobsIndustry: number;
  jobsOffice: number;
  jobsRetail: number;
  jobsCivic: number;
  totalJobs: number;
  employment: number;
  landShares: LandShares;
  entropy: number;
  meanHousingFloors: number;
  maxFloors: number;
  skyline: "low" | "mid" | "high";
  far: number;
  kmStreet: number;
  kmArterial: number;
  kmHighway: number;
  kmPassengerRail: number;
  kmFreightRail: number;
  commuteProxy: number;
  stationShare: number | null; // null == no passenger rail
  greenPerPerson: number;
  sprawl: number; // urbanised hectares per 1000 people
  conflict: number;
  protectedFraction: number;
  gridAlignment: number;
  nucleiCount: number;
  highwayShare: number;
  morphologyLabel: string;
};

const CELL_AREA = CELL_M * CELL_M;

export function computeMetrics(state: CityState): Metrics {
  const {
    landUse,
    roadClass,
    railClass,
    buildingId,
    buildings,
    heavyIndustry,
  } = state;
  const protMask = state.terrain.protected;
  const N = GRID * GRID;

  const jobsIndustry = state.jobsIndustry;
  const jobsOffice = state.jobsOffice;
  const jobsRetail = state.jobsRetail;
  const jobsCivic = state.jobsCivic;
  const totalJobs = jobsIndustry + jobsOffice + jobsRetail + jobsCivic;
  const population = state.population;
  const employment = population > 0 ? totalJobs / (LABOR_FRACTION * population) : 0;

  // Urbanised land-use shares.
  let sRes = 0,
    sInd = 0,
    sOff = 0,
    sRet = 0,
    sCiv = 0,
    sPark = 0,
    sRR = 0,
    sYard = 0;
  let protectedCount = 0;
  let landCells = 0;
  for (let k = 0; k < N; k++) {
    const lu = landUse[k];
    if (protMask[k]) protectedCount++;
    const isWater = lu === LandUse.Water;
    if (!isWater && lu !== LandUse.Protected && lu !== LandUse.Unbuildable) landCells++;
    switch (lu) {
      case LandUse.Residential:
        sRes++;
        break;
      case LandUse.Industrial:
        sInd++;
        break;
      case LandUse.Office:
        sOff++;
        break;
      case LandUse.Retail:
        sRet++;
        break;
      case LandUse.Civic:
        sCiv++;
        break;
      case LandUse.Park:
        sPark++;
        break;
      case LandUse.Road:
      case LandUse.Rail:
        sRR++;
        break;
      case LandUse.Yard:
        sYard++;
        break;
    }
  }
  const urban = Math.max(1, state.urbanizedCount);
  const landShares: LandShares = {
    residential: sRes / urban,
    industrial: sInd / urban,
    office: sOff / urban,
    retail: sRet / urban,
    civic: sCiv / urban,
    park: sPark / urban,
    roadRail: sRR / urban,
    yard: sYard / urban,
  };
  let entropy = 0;
  for (const v of Object.values(landShares)) {
    if (v > 0) entropy -= v * Math.log(v);
  }

  // Buildings: floors, FAR.
  let floorAreaSum = 0;
  let housingFloorsSum = 0;
  let housingCount = 0;
  let maxFloors = 0;
  for (let b = 0; b < state.buildingCount; b++) {
    const fl = buildings.floors[b];
    if (fl > maxFloors) maxFloors = fl;
    floorAreaSum += buildings.floorArea[b];
    if (buildings.use[b] === LandUse.Residential) {
      housingFloorsSum += fl;
      housingCount++;
    }
  }
  const meanHousingFloors = housingCount > 0 ? housingFloorsSum / housingCount : 0;
  const far = urban > 0 ? floorAreaSum / (urban * CELL_AREA) : 0;
  const skyline: Metrics["skyline"] =
    meanHousingFloors < 5 ? "low" : meanHousingFloors < 12 ? "mid" : "high";

  // Kilometres by mode from incremental counters.
  const kmStreet = (state.roadCells[RoadClass.Street] * CELL_M) / 1000;
  const kmArterial = (state.roadCells[RoadClass.Arterial] * CELL_M) / 1000;
  const kmHighway = (state.roadCells[RoadClass.Highway] * CELL_M) / 1000;
  const kmPassengerRail = (state.railCells[RailClass.Passenger] * CELL_M) / 1000;
  const kmFreightRail = (state.railCells[RailClass.Freight] * CELL_M) / 1000;
  const totalRoadKm = kmStreet + kmArterial + kmHighway;
  const highwayShare = totalRoadKm > 0 ? kmHighway / totalRoadKm : 0;

  // Commute proxy: seeded sample of dwellings -> nearest job cell (BFS cost).
  const commuteProxy = meanCommute(state);

  // Station share (or no passenger rail).
  let stationShare: number | null = null;
  if (kmPassengerRail > 0 && state.passengerStations.length > 0) {
    const near = dwellingsNearStations(state);
    let dwellCount = 0;
    for (let k = 0; k < N; k++) if (landUse[k] === LandUse.Residential) dwellCount++;
    stationShare = dwellCount > 0 ? near / dwellCount : 0;
  }

  // Green space per person.
  let parkCells = 0;
  for (let k = 0; k < N; k++) if (landUse[k] === LandUse.Park) parkCells++;
  const greenPerPerson =
    population > 0 ? ((parkCells + protectedCount) * CELL_AREA) / population : 0;

  const urbanizedHa = (state.urbanizedCount * CELL_AREA) / 10000;
  const sprawl = population > 0 ? (urbanizedHa * 1000) / population : 0;

  // Conflict: residential cells within one cell of heavy industry.
  let resCells = 0;
  let resNearHeavy = 0;
  for (let j = 0; j < GRID; j++) {
    for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i;
      if (landUse[k] !== LandUse.Residential) continue;
      resCells++;
      if (hasHeavyNeighbor(i, j, heavyIndustry)) resNearHeavy++;
    }
  }
  const conflict = resCells > 0 ? resNearHeavy / resCells : 0;
  const protectedFraction = landCells > 0 ? protectedCount / (protectedCount + landCells) : 0;

  // Measured morphology from the streets.
  const gridAlignment = measureGridAlignment(state);
  const nucleiCount = countNuclei(state);

  const morphologyLabel = pickMorphologyLabel(gridAlignment, highwayShare, nucleiCount);

  void buildingId;

  return {
    population,
    jobsIndustry,
    jobsOffice,
    jobsRetail,
    jobsCivic,
    totalJobs,
    employment,
    landShares,
    entropy,
    meanHousingFloors,
    maxFloors,
    skyline,
    far,
    kmStreet,
    kmArterial,
    kmHighway,
    kmPassengerRail,
    kmFreightRail,
    commuteProxy,
    stationShare,
    greenPerPerson,
    sprawl,
    conflict,
    protectedFraction,
    gridAlignment,
    nucleiCount,
    highwayShare,
    morphologyLabel,
  };
}

function hasHeavyNeighbor(i: number, j: number, heavy: Uint8Array): boolean {
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      if (heavy[jj * GRID + ii]) return true;
    }
  }
  return false;
}

// Multi-source BFS from every job cell (road cells cheaper) -> mean distance for
// a seeded sample of dwellings. Deterministic.
function meanCommute(state: CityState): number {
  const N = GRID * GRID;
  const dist = new Float32Array(N).fill(Infinity);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;
  const lu = state.landUse;
  for (let k = 0; k < N; k++) {
    const u = lu[k];
    if (
      u === LandUse.Industrial ||
      u === LandUse.Office ||
      u === LandUse.Retail ||
      u === LandUse.Civic
    ) {
      dist[k] = 0;
      queue[tail++] = k;
    }
  }
  if (tail === 0) return 0;
  while (head < tail) {
    const k = queue[head++];
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const base = dist[k];
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (di === 0 && dj === 0) continue;
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const nk = jj * GRID + ii;
        const step = lu[nk] === LandUse.Water ? 6 : lu[nk] === LandUse.Road ? 1 : 2;
        const nd = base + step * CELL_M;
        if (nd < dist[nk]) {
          dist[nk] = nd;
          queue[tail++] = nk;
        }
      }
    }
  }
  // Seeded sample of dwellings.
  let sum = 0;
  let cnt = 0;
  let sampled = 0;
  let s = (state.genesis.seed ^ 0x9aa3) >>> 0;
  const rng = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  while (sampled < 400 && cnt < 400) {
    sampled++;
    const k = Math.floor(rng() * N);
    if (lu[k] === LandUse.Residential && Number.isFinite(dist[k])) {
      sum += dist[k];
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : 0;
}

function dwellingsNearStations(state: CityState): number {
  const st = state.passengerStations;
  const N = GRID * GRID;
  const R = 350 / CELL_M; // station bonus radius in cells
  const near = new Uint8Array(N);
  for (const s of st) {
    const si = s % GRID;
    const sj = (s / GRID) | 0;
    for (let dj = -Math.ceil(R); dj <= Math.ceil(R); dj++) {
      for (let di = -Math.ceil(R); di <= Math.ceil(R); di++) {
        if (di * di + dj * dj > R * R) continue;
        const ii = si + di;
        const jj = sj + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        near[jj * GRID + ii] = 1;
      }
    }
  }
  let c = 0;
  for (let k = 0; k < N; k++) if (state.landUse[k] === LandUse.Residential && near[k]) c++;
  return c;
}

// Street alignment is measured along corridors, not per cell: a road that
// follows the principal axis across a square lattice does so as a staircase, so
// the test is the net bearing of each corridor run, weighted by its length.
function measureGridAlignment(state: CityState): number {
  const lu = state.landUse;
  const rc = state.roadClass;
  const N = GRID * GRID;
  const axis = (state.terrain.principalAxisDeg * Math.PI) / 180;
  const DI = [1, -1, 0, 0, 1, 1, -1, -1];
  const DJ = [0, 0, 1, -1, 1, -1, 1, -1];
  const isR = (k: number): boolean => lu[k] === LandUse.Road && rc[k] !== RoadClass.Highway;
  const degree = (k: number): number => {
    const i = k % GRID;
    const j = (k / GRID) | 0;
    let d = 0;
    for (let n = 0; n < 8; n++) {
      const ii = i + DI[n];
      const jj = j + DJ[n];
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      if (isR(jj * GRID + ii)) d++;
    }
    return d;
  };

  const starts: number[] = [];
  for (let k = 0; k < N; k++) {
    if (!isR(k)) continue;
    if (degree(k) !== 2) starts.push(k);
  }
  if (starts.length === 0) for (let k = 0; k < N; k++) if (isR(k)) starts.push(k);

  const mark = new Int32Array(N);
  let gen = 0;
  let total = 0;
  let aligned = 0;
  const tol = (12 * Math.PI) / 180;

  for (const st of starts) {
    for (let d = 0; d < 8; d++) {
      let ci = st % GRID;
      let cj = (st / GRID) | 0;
      const oi = ci;
      const oj = cj;
      gen++;
      mark[cj * GRID + ci] = gen;
      let steps = 0;
      let dir = d;
      for (let guard = 0; guard < 90; guard++) {
        const ni = ci + DI[dir];
        const nj = cj + DJ[dir];
        if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) break;
        const nk = nj * GRID + ni;
        if (!isR(nk) || mark[nk] === gen) break;
        mark[nk] = gen;
        ci = ni;
        cj = nj;
        steps++;
        // continue along the corridor's overall trend, not one lattice step
        const ax = ci - oi;
        const az = cj - oj;
        const alen = Math.hypot(ax, az) || 1;
        let bestDir = -1;
        let bestDot = 0.55;
        for (let n = 0; n < 8; n++) {
          const bi = ci + DI[n];
          const bj = cj + DJ[n];
          if (bi < 0 || bj < 0 || bi >= GRID || bj >= GRID) continue;
          const bk = bj * GRID + bi;
          if (!isR(bk) || mark[bk] === gen) continue;
          const dot = (DI[n] * ax + DJ[n] * az) / alen;
          if (dot > bestDot) {
            bestDot = dot;
            bestDir = n;
          }
        }
        if (bestDir < 0) break;
        dir = bestDir;
      }
      if (steps < 8) continue;
      const bx = ci - oi;
      const bz = cj - oj;
      if (Math.hypot(bx, bz) < 8) continue;
      // the backbone counts most: the grid is what follows an axis
      const weight = rc[st] === RoadClass.Arterial ? 3 : 1;
      total += steps * weight;
      let dd = Math.abs(Math.atan2(bz, bx) - axis) % (Math.PI / 2);
      if (dd > Math.PI / 4) dd = Math.PI / 2 - dd;
      if (dd <= tol) aligned += steps * weight;
    }
  }
  return total > 0 ? aligned / total : 0;
}

/**
 * The spec's definition: clusters of >= 3 distinct centers (civic/commercial/
 * transport/industry centers — its civic category is civic/parks, so a green
 * anchors a patch) within 1100 m, where each center has >= 6 urbanised cells
 * within 100 m. That is what separates a polycentric patchwork from a single
 * core with dormitory edges.
 */
function countNuclei(state: CityState): number {
  const N = GRID * GRID;
  const B = 11; // bucket side ~350 m: knots of centers, not the whole urban blob
  const NB = Math.ceil(GRID / B);
  const buckets = new Map<number, number[]>();
  const lu = state.landUse;
  let total = 0;
  for (let k = 0; k < N && total < 40000; k++) {
    if (!state.urbanized[k]) continue;
    const u = lu[k];
    const bld = state.buildingId[k];
    // distinct centers: civic buildings, greens, and the big commercial
    // buildings — the anchors a neighbourhood organises itself around
    const isLandmark =
      u === LandUse.Civic ||
      u === LandUse.Park ||
      ((u === LandUse.Office || u === LandUse.Retail) && bld >= 0 && state.buildings.value[bld] >= 30);
    if (!isLandmark) continue;
    // must sit in real fabric: >= 6 urbanised cells within 100 m
    const i = k % GRID;
    const j = (k / GRID) | 0;
    let fabric = 0;
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const bi = (i >> 2) + di;
        const bj = (j >> 2) + dj;
        if (bi < 0 || bj < 0 || bi >= 64 || bj >= 64) continue;
        fabric += state.coarseUrban[bj * 64 + bi];
      }
    }
    if (fabric < 6) continue;
    const b = ((j / B) | 0) * NB + ((i / B) | 0);
    let arr = buckets.get(b);
    if (!arr) {
      arr = [];
      buckets.set(b, arr);
    }
    arr.push(k);
    total++;
  }

  // Greedy peak picking: a nucleus is a spot where >= 3 centers fall within
  // 1100 m; picked nuclei must themselves be 1100 m apart, so one dense core
  // reads as one nucleus and a scatter of villages reads as many.
  const cellR = Math.round(1100 / CELL_M);
  const cand: { k: number; d: number }[] = [];
  for (const [b, arr] of buckets) {
    if (arr.length < 1) continue;
    const bx = b % NB;
    const by = (b / NB) | 0;
    let d = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const a2 = buckets.get((by + dy) * NB + (bx + dx));
        if (a2) d += a2.length;
      }
    }
    if (d >= 3) cand.push({ k: arr[0], d });
  }
  cand.sort((a, b) => b.d - a.d || a.k - b.k);
  const taken = new Uint8Array(N);
  let nuclei = 0;
  for (const c of cand) {
    if (taken[c.k]) continue;
    nuclei++;
    const ci = c.k % GRID;
    const cj = (c.k / GRID) | 0;
    for (let dj = -cellR; dj <= cellR; dj++) {
      const jj = cj + dj;
      if (jj < 0 || jj >= GRID) continue;
      for (let di = -cellR; di <= cellR; di++) {
        const ii = ci + di;
        if (ii < 0 || ii >= GRID) continue;
        taken[jj * GRID + ii] = 1;
      }
    }
  }
  return nuclei;
}

function pickMorphologyLabel(g: number, h: number, n: number): string {
  if (h > 0.08 && g < 0.45) return "Ribbon and highway";
  if (g > 0.70) return "Axial plan";
  if (g > 0.62 && n <= 2) return "Gridded core";
  if (n >= 4) return "Many centers";
  return "Mixed fabric.";
}
