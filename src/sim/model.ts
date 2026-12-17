// Urbsetrus — the city model.
//
// create(genesis) builds terrain, protection, the harbor and an empty city.
// step(state) advances one year in place (the hot path copies nothing). The
// renderer reads state; it never decides placement. Deterministic: two streams,
// mulberry32 only, cells iterated in (j, i) order.

import {
  GRID,
  CELL_M,
  NO_BUILDING,
  BUILDING_CAP,
  LandUse,
  RoadClass,
  RailClass,
  Archetype,
  Stage,
  type StageValue,
  type Genesis,
  type AnnualSample,
} from "./types";
import { generateTerrain, finalizeTerrain, type Terrain } from "./terrain";
import { mulberry32 } from "./prng";
import {
  lerp,
  clamp,
  GOVERNMENT,
  ECONOMY,
  TRANSPORT,
  HOUSING,
  WORKPLACE,
  ARCHITECTURE,
  resolveGrammar,
  eclecticEra,
  SERVICES,
  type ServiceKind,
  BASIC_OFFICE_SHARE,
  BASIC_RETAIL_SHARE,
  LABOR_FRACTION,
  DEMAND_JOBS_FRACTION,
  POP_SLACK,
  growthRate,
  BASIC_SIT_SHORTFALL,
  STAGE_POP,
  STAGE_MULTIPLIER,
  MIN_CELLS_A,
  MIN_CELLS_B,
  MAX_CELLS_A,
  MAX_CELLS_B,
  COMPLETE_FRACTION,
  YEAR_CAP,
  GREENBELT_TRIGGER_POP,
  GREENBELT_RADIUS_M,
  GREENBELT_RELIEF_URBAN,
  GREENBELT_DIVISOR,
  HAMLET_POP_THRESHOLDS,
  HAMLET_MIN_FROM_CENTERS_M,
  HIGHWAY_GATE_POP,
  HIGHWAY_GATE_YEAR,
  HIGHWAY_MAX_CORRIDORS,
  AVENUE_SPACING_M,
  AVENUE_EVERY_YEARS,
  AVENUE_MAX,
  MIN_JOBS_PER_BUILDING,
  STATION_SPACING_M,
  STATION_BONUS_RADIUS_M,
  STATION_BONUS,
  TOWER_FLOORS,
  CURTAIN_WALL_FLOORS,
  HEAVY_MIN_SLOPE_DEG,
  HEAVY_NEED_WITHIN_CELLS,
  CANDIDATE_VACANT_SAMPLE,
  CANDIDATE_FRONTIER_CAP,
  CANDIDATE_TOP_PER_USE,
  wantsFreightRail,
  wantsPassengerRail,
  HARD_MAX,
  RES_W,
  IND_W,
  OFFICE_W,
  RETAIL_W,
  CONTIG_NEAR,
  CONTIG_MID,
  CONTIG_FAR,
  SHARED_EDGE_CONFLICT,
  dwellingPeople,
  workplaceJobs,
  CELL_AREA_M2,
} from "./coefficients";

const N = GRID * GRID;
const DIST = 5; // district-tracked uses: res, ind, office, retail, civic
const DISTW = GRID / 8; // 32 x 32 districts

export type BuildingTable = {
  use: Uint8Array;
  cell: Uint16Array;
  floors: Uint16Array;
  footprint: Uint16Array;
  floorArea: Float32Array;
  value: Uint32Array; // people (dwellings) or jobs (workplaces)
  year: Uint16Array;
  archetype: Uint8Array;
  style: Uint8Array; // resolved architecture grammar index for the renderer
  glass: Float32Array;
  metal: Float32Array;
  rough: Float32Array;
};

export type CityState = {
  genesis: Genesis;
  terrain: Terrain;
  rng: () => number;

  landUse: Uint8Array;
  roadClass: Uint8Array;
  railClass: Uint8Array;
  buildingId: Uint16Array;
  urbanized: Uint8Array;

  devMask: Uint8Array; // developable after protection (cached view of terrain.devFinal)
  distanceToRoad: Float32Array;
  cbdAccess: Float32Array;
  nearStation: Uint8Array;
  nearHighway: Uint8Array;
  nearRail: Uint8Array;
  industryHazard: Float32Array;
  district: Uint16Array; // DISTW*DISTW*DIST

  buildings: BuildingTable;
  buildingCount: number;
  roadCellList: number[]; // every road/rail cell, for graph rebuilds
  civicCells: number[]; // civic sites, for coverage checks
  civicCoarse: Float32Array; // 64x64 lattice, cells to nearest civic site
  coarseUrban: Int32Array; // 64x64 lattice, urbanized cells per coarse cell
  civicDirty: boolean;
  pendingHighway: number[];
  pendingRail: number[];

  // running totals
  population: number;
  jobsIndustry: number;
  jobsOffice: number;
  jobsRetail: number;
  jobsCivic: number;
  urbanizedCount: number;
  roadCells: Int32Array; // index = RoadClass
  railCells: Int32Array; // index = RailClass
  heavyIndustry: Uint8Array;
  urbanDist: Uint8Array; // Chebyshev cells to nearest urbanised cell, capped 255
  frontierList: number[]; // empty developable cells touching built land
  frontierSeen: Uint8Array;
  frontierCursor: number;
  passengerStations: number[];

  year: number;
  stage: StageValue;
  complete: boolean;
  status: string;
  serviceRadius: number;
  preferredBlock: number;
  freightLaid: boolean;
  freightTries: number;
  highwayCorridors: number;
  highwayTries: number;
  avenuesLaid: number;
  parkCells: number;

  civicCenter: number;
  outpost: number;
  greenbeltActive: boolean;
  greenbeltDrawn: boolean;
  greenbeltCenter: number;
  greenbeltRadiusCells: number;
  greenbeltRelieved: boolean;

  nodesPlaced: boolean;
  nodeIndustry: number;
  nodeCivic: number;
  nodeHousing: number;
  nodesConnected: { industry: boolean; civic: boolean; housing: boolean };
  hamletThresholdIdx: number;
  hamletCenters: number[];
  accessTopDecile: number;

  lastBasicSitedFrac: number;
  samples: AnnualSample[];

  // scratch + incremental bookkeeping (not part of the hash)
  _pathG: Float64Array;
  _pathParent: Int32Array;
  _seen: Int32Array;
  _closed: Int32Array;
  _gen: number;
  _heapK: Int32Array;
  _heapF: Float64Array;
  _svcQueue: Int32Array;
  _svcStamp: Int32Array;
  _svcDist: Float32Array;
  _svcGen: number;
  _gcG: Float64Array;
  _gcSeen: Int32Array;
  _gcClosed: Int32Array;
  _gcGen: number;
  _gcHeapK: Int32Array;
  _gcHeapF: Float64Array;
  _urbanQ: Int32Array;
  _nodeG: Float64Array;
  _nodeSeen: Int32Array;
  _nodeClosed: Int32Array;
  _nodeGen: number;
  _nodeHeapK: Int32Array;
  _nodeHeapF: Float64Array;
  accessDirty: boolean;
  nearDirty: boolean;
};

// ---------------------------------------------------------------------------
// terrain cache (same seed => same base) so presets and replays stay fast
// ---------------------------------------------------------------------------
const baseCache = new Map<number, ReturnType<typeof generateTerrain>>();
function baseFor(seed: number): ReturnType<typeof generateTerrain> {
  let b = baseCache.get(seed);
  if (!b) {
    b = generateTerrain(seed);
    baseCache.set(seed, b);
  }
  return b;
}

const idx = (i: number, j: number): number => j * GRID + i;
const cx = (i: number): number => (i + 0.5) * CELL_M;
const cz = (j: number): number => (j + 0.5) * CELL_M;

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------
export function create(genesis: Genesis): CityState {
  const base = baseFor(genesis.seed);
  const terrain = finalizeTerrain(base, genesis);
  const rng = mulberry32((genesis.seed + 1) >>> 0);

  const landUse = new Uint8Array(N);
  const heavyIndustry = new Uint8Array(N);
  for (let k = 0; k < N; k++) {
    if (terrain.submerged[k]) landUse[k] = LandUse.Water;
    else if (terrain.protected[k]) landUse[k] = LandUse.Protected;
    else if (terrain.devFinal[k]) landUse[k] = LandUse.Empty;
    else landUse[k] = LandUse.Unbuildable;
  }

  const buildings: BuildingTable = {
    use: new Uint8Array(BUILDING_CAP),
    cell: new Uint16Array(BUILDING_CAP),
    floors: new Uint16Array(BUILDING_CAP),
    footprint: new Uint16Array(BUILDING_CAP),
    floorArea: new Float32Array(BUILDING_CAP),
    value: new Uint32Array(BUILDING_CAP),
    year: new Uint16Array(BUILDING_CAP),
    archetype: new Uint8Array(BUILDING_CAP),
    style: new Uint8Array(BUILDING_CAP),
    glass: new Float32Array(BUILDING_CAP),
    metal: new Float32Array(BUILDING_CAP),
    rough: new Float32Array(BUILDING_CAP),
  };

  const tp = TRANSPORT[genesis.transport];
  const outpost = terrain.firstRoad.length
    ? terrain.firstRoad[terrain.firstRoad.length - 1]
    : (terrain.harbor?.j ?? 128) * GRID + (terrain.harbor?.i ?? 128);

  const state: CityState = {
    genesis,
    terrain,
    rng,
    landUse,
    roadClass: new Uint8Array(N),
    railClass: new Uint8Array(N),
    buildingId: new Uint16Array(N).fill(NO_BUILDING),
    urbanized: new Uint8Array(N),
    devMask: terrain.devFinal,
    distanceToRoad: new Float32Array(N).fill(Infinity),
    cbdAccess: new Float32Array(N),
    nearStation: new Uint8Array(N),
    nearHighway: new Uint8Array(N),
    nearRail: new Uint8Array(N),
    industryHazard: new Float32Array(N),
    district: new Uint16Array(DISTW * DISTW * DIST),
    buildings,
    buildingCount: 0,
    roadCellList: [],
    civicCells: [],
    civicCoarse: new Float32Array(4096).fill(Infinity),
    coarseUrban: new Int32Array(4096),
    civicDirty: true,
    pendingHighway: [],
    pendingRail: [],
    population: 0,
    jobsIndustry: 0,
    jobsOffice: 0,
    jobsRetail: 0,
    jobsCivic: 0,
    urbanizedCount: 0,
    roadCells: new Int32Array(4),
    railCells: new Int32Array(3),
    heavyIndustry,
    urbanDist: new Uint8Array(N).fill(255),
    frontierList: [],
    frontierSeen: new Uint8Array(N),
    frontierCursor: 0,
    passengerStations: [],
    year: -1,
    stage: Stage.Settlement,
    complete: false,
    status: "Pre-city",
    serviceRadius: tp.serviceRadiusM,
    preferredBlock: tp.preferredBlockM,
    freightLaid: false,
    freightTries: 0,
    highwayCorridors: 0,
    highwayTries: 0,
    avenuesLaid: 0,
    parkCells: 0,
    civicCenter: outpost,
    outpost,
    greenbeltActive: false,
    greenbeltDrawn: false,
    greenbeltCenter: -1,
    greenbeltRadiusCells: Math.ceil(GREENBELT_RADIUS_M / CELL_M),
    greenbeltRelieved: false,
    nodesPlaced: false,
    nodeIndustry: -1,
    nodeCivic: -1,
    nodeHousing: -1,
    nodesConnected: { industry: false, civic: false, housing: false },
    hamletThresholdIdx: 0,
    hamletCenters: [],
    accessTopDecile: 1,
    lastBasicSitedFrac: 1,
    samples: [],
    _pathG: new Float64Array(N),
    _pathParent: new Int32Array(N),
    _seen: new Int32Array(N),
    _closed: new Int32Array(N),
    _gen: 0,
    _heapK: new Int32Array(N),
    _heapF: new Float64Array(N),
    _svcQueue: new Int32Array(N),
    _svcStamp: new Int32Array(N),
    _svcDist: new Float32Array(N),
    _svcGen: 0,
    _gcG: new Float64Array(4096),
    _gcSeen: new Int32Array(4096),
    _gcClosed: new Int32Array(4096),
    _gcGen: 0,
    _gcHeapK: new Int32Array(4096),
    _gcHeapF: new Float64Array(4096),
    _urbanQ: new Int32Array(N),
    _nodeG: new Float64Array(N),
    _nodeSeen: new Int32Array(N),
    _nodeClosed: new Int32Array(N),
    _nodeGen: 0,
    _nodeHeapK: new Int32Array(N),
    _nodeHeapF: new Float64Array(N),
    accessDirty: true,
    nearDirty: true,
  };
  return state;
}

// ---------------------------------------------------------------------------
// building / road primitives
// ---------------------------------------------------------------------------
function cellFreeForBuilding(s: CityState, k: number): boolean {
  return (
    s.devMask[k] === 1 &&
    s.landUse[k] === LandUse.Empty &&
    s.buildingId[k] === NO_BUILDING
  );
}

function parcelFree(s: CityState, i0: number, j0: number, w: number, h: number): boolean {
  if (i0 + w > GRID || j0 + h > GRID) return false;
  for (let dj = 0; dj < h; dj++)
    for (let di = 0; di < w; di++) if (!cellFreeForBuilding(s, idx(i0 + di, j0 + dj))) return false;
  return true;
}

function styleIndex(s: CityState, year: number, forcedCurtain: boolean): number {
  const arch = s.genesis.architecture;
  if (forcedCurtain) return 0; // curtain_wall materials
  if (arch === "eclectic") {
    const era = eclecticEra(year);
    return era === "masonry" ? 1 : era === "brutalist" ? 2 : 0;
  }
  const order: Record<string, number> = {
    curtain_wall: 0,
    masonry: 1,
    brutalist: 2,
    timber: 3,
    monumental: 4,
    eclectic: 0,
  };
  return order[arch] ?? 0;
}

export function addBuilding(
  s: CityState,
  i0: number,
  j0: number,
  w: number,
  h: number,
  use: number,
  floors: number,
  archetype: number,
  people: number,
  jobs: number,
  isHeavy: boolean,
): boolean {
  if (s.buildingCount >= BUILDING_CAP) {
    s.complete = true;
    return false;
  }
  if (!parcelFree(s, i0, j0, w, h)) return false;
  const footCells = w * h;
  const bid = s.buildingCount++;
  const cov =
    use === LandUse.Residential
      ? HOUSING[s.genesis.housing].coverage
      : use === LandUse.Industrial
        ? WORKPLACE.industry.coverage
        : use === LandUse.Office
          ? WORKPLACE.office.coverage
          : use === LandUse.Retail
            ? WORKPLACE.retail.coverage
            : 0.5;
  const b = s.buildings;
  const forcedCurtain = floors > CURTAIN_WALL_FLOORS;
  const gram = resolveGrammar(s.genesis.architecture, s.year);
  b.use[bid] = use;
  b.cell[bid] = idx(i0, j0);
  b.floors[bid] = floors;
  b.footprint[bid] = footCells;
  b.floorArea[bid] = cov * CELL_AREA_M2 * footCells * floors;
  b.value[bid] = use === LandUse.Residential ? people : jobs;
  b.year[bid] = s.year;
  b.archetype[bid] = archetype;
  b.style[bid] = styleIndex(s, s.year, forcedCurtain);
  b.glass[bid] = forcedCurtain ? 0.9 : gram.glass;
  b.metal[bid] = forcedCurtain ? 0.85 : gram.metal;
  b.rough[bid] = forcedCurtain ? 0.12 : gram.roughness;

  for (let dj = 0; dj < h; dj++)
    for (let di = 0; di < w; di++) {
      const k = idx(i0 + di, j0 + dj);
      s.landUse[k] = use;
      s.buildingId[k] = bid;
      markUrban(s, k);
      addDistrict(s, i0 + di, j0 + dj, use);
      if (isHeavy) {
        s.heavyIndustry[k] = 1;
        stampHazard(s, i0 + di, j0 + dj);
      }
    }
  if (use === LandUse.Residential) {
    // population set separately from capacity; count people for target bookkeeping
  } else if (use === LandUse.Industrial) s.jobsIndustry += jobs;
  else if (use === LandUse.Office) s.jobsOffice += jobs;
  else if (use === LandUse.Retail) s.jobsRetail += jobs;
  else if (use === LandUse.Civic) {
    s.jobsCivic += jobs;
    for (let dj = 0; dj < h; dj++)
      for (let di = 0; di < w; di++) s.civicCells.push(idx(i0 + di, j0 + dj));
    s.civicDirty = true;
  }
  return true;
}

function stampHazard(s: CityState, i: number, j: number): void {
  const B = GOVERNMENT[s.genesis.government].industryBuffer;
  const R = Math.max(2, 2 * B + 1);
  const pol = ECONOMY[s.genesis.economy].pollution;
  for (let dj = -R; dj <= R; dj++)
    for (let di = -R; di <= R; di++) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const d = Math.max(Math.abs(di), Math.abs(dj));
      if (d === 0) continue;
      let conflict: number;
      if (B > 0) conflict = d <= B ? 1 : clamp(1 - (d - B) / Math.max(1, B), 0, 1);
      else conflict = d <= 1 ? SHARED_EDGE_CONFLICT : d <= 2 ? SHARED_EDGE_CONFLICT * 0.5 : 0;
      if (conflict <= 0) continue;
      const k = idx(ii, jj);
      const v = conflict * pol;
      if (v > s.industryHazard[k]) s.industryHazard[k] = v;
    }
}

function addDistrict(s: CityState, i: number, j: number, use: number): void {
  const d = (j >> 3) * DISTW + (i >> 3);
  let slot = -1;
  if (use === LandUse.Residential) slot = 0;
  else if (use === LandUse.Industrial) slot = 1;
  else if (use === LandUse.Office) slot = 2;
  else if (use === LandUse.Retail) slot = 3;
  else if (use === LandUse.Civic) slot = 4;
  if (slot >= 0) s.district[d * DIST + slot]++;
}

function districtCount(s: CityState, i: number, j: number, slot: number): number {
  const d = (j >> 3) * DISTW + (i >> 3);
  return s.district[d * DIST + slot];
}

function markUrban(s: CityState, k: number): void {
  if (s.urbanized[k] === 0) {
    s.urbanized[k] = 1;
    s.urbanizedCount++;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    s.coarseUrban[(j >> 2) * 64 + (i >> 2)]++;
    // neighbours of new build land are the frontier the next year will use
    for (let n = 0; n < 8; n++) {
      const ii = i + NEI_DI[n];
      const jj = j + NEI_DJ[n];
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const nk = jj * GRID + ii;
      if (
        s.frontierSeen[nk] === 0 &&
        s.devMask[nk] === 1 &&
        s.landUse[nk] === LandUse.Empty
      ) {
        s.frontierSeen[nk] = 1;
        s.frontierList.push(nk);
      }
    }
    // keep the frontier field current so contiguity and frontier tests are O(1)
    const q = s._urbanQ;
    let head = 0;
    let tail = 0;
    if (s.urbanDist[k] > 0) {
      s.urbanDist[k] = 0;
      q[tail++] = k;
    }
    while (head < tail) {
      const c = q[head++];
      const d = s.urbanDist[c];
      if (d >= 8) continue;
      const ci = c % GRID;
      const cj = (c / GRID) | 0;
      for (let n = 0; n < 8; n++) {
        const ii = ci + NEI_DI[n];
        const jj = cj + NEI_DJ[n];
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const nk = jj * GRID + ii;
        if (s.urbanDist[nk] > d + 1) {
          s.urbanDist[nk] = d + 1;
          q[tail++] = nk;
        }
      }
    }
  }
}

function addRoadCell(s: CityState, i: number, j: number, cls: number): boolean {
  const k = idx(i, j);
  if (s.landUse[k] === LandUse.Road) return false;
  if (s.landUse[k] !== LandUse.Empty && s.landUse[k] !== LandUse.Unbuildable) {
    // roads may only cross empty land (not water/protected/buildings)
    if (s.landUse[k] !== LandUse.Unbuildable) return false;
  }
  s.landUse[k] = LandUse.Road;
  s.roadClass[k] = cls;
  s.roadCells[cls]++;
  s.buildingId[k] = NO_BUILDING;
  s.roadCellList.push(k);
  if (cls >= RoadClass.Arterial) s.accessDirty = true;
  if (cls === RoadClass.Highway) {
    s.nearDirty = true;
    s.pendingHighway.push(k);
  }
  markUrban(s, k);
  return true;
}

function addRailCell(s: CityState, i: number, j: number, cls: number): boolean {
  const k = idx(i, j);
  if (s.landUse[k] === LandUse.Rail) {
    if (s.railClass[k] === cls) return false;
    s.railClass[k] = cls;
    s.railCells[cls]++;
    s.accessDirty = true;
    s.nearDirty = true;
    s.pendingRail.push(k);
    return true;
  }
  // rail may run in an existing street; it may not cross water, parks, or buildings
  if (s.landUse[k] !== LandUse.Empty && s.landUse[k] !== LandUse.Unbuildable && s.landUse[k] !== LandUse.Road) {
    return false;
  }
  if (s.landUse[k] !== LandUse.Road) {
    s.landUse[k] = LandUse.Rail;
    s.buildingId[k] = NO_BUILDING;
    markUrban(s, k);
    s.roadCellList.push(k);
  }
  s.railClass[k] = cls;
  s.railCells[cls]++;
  s.accessDirty = true;
  s.nearDirty = true;
  s.pendingRail.push(k);
  return true;
}

// ---------------------------------------------------------------------------
// road extension (best-first path with gridBias + water penalty)
// ---------------------------------------------------------------------------
function stepCost(
  s: CityState,
  di: number,
  dj: number,
  k: number,
  gridBias: number,
): number {
  const len = Math.hypot(di, dj);
  // align with principal axis or its perpendicular
  const axis = (s.terrain.principalAxisDeg * Math.PI) / 180;
  const theta = Math.atan2(dj, di);
  let d = Math.abs(theta - axis) % (Math.PI / 2);
  if (d > Math.PI / 4) d = Math.PI / 2 - d;
  const aligned = d <= (15 * Math.PI) / 180;
  let mult = aligned ? 1 - 0.75 * gridBias : 1 + gridBias;
  // terrain / slope penalty
  const sl = s.terrain.slope[k];
  mult *= 1 + clamp(sl / 30, 0, 1.5);
  // water crossing is expensive (the bay stays open)
  if (s.landUse[k] === LandUse.Water) mult += 40;
  // prefer existing roads as corridors (cheap to extend along them)
  if (s.landUse[k] === LandUse.Road || s.landUse[k] === LandUse.Rail) mult *= 0.5;
  return len * mult;
}

// --- scratch binary heap over (f, cell), used by every search in the model --
function heapPush(s: CityState, size: number, k: number, f: number, K: Int32Array, F: Float64Array): number {
  K[size] = k;
  F[size] = f;
  let c = size;
  while (c > 0) {
    const p = (c - 1) >> 1;
    if (F[p] <= F[c]) break;
    const tf = F[p];
    F[p] = F[c];
    F[c] = tf;
    const tk = K[p];
    K[p] = K[c];
    K[c] = tk;
    c = p;
  }
  return size + 1;
}

function heapPop(K: Int32Array, F: Float64Array, size: number): number {
  const top = K[0];
  const n = size - 1;
  if (n > 0) {
    K[0] = K[n];
    F[0] = F[n];
    let p = 0;
    for (;;) {
      const l = 2 * p + 1;
      const r = l + 1;
      let m = p;
      if (l < n && F[l] < F[m]) m = l;
      if (r < n && F[r] < F[m]) m = r;
      if (m === p) break;
      const tf = F[p];
      F[p] = F[m];
      F[m] = tf;
      const tk = K[p];
      K[p] = K[m];
      K[m] = tk;
      p = m;
    }
  }
  return top;
}

const NEI_DI = [1, -1, 0, 0, 1, 1, -1, -1];
const NEI_DJ = [0, 0, 1, -1, 1, -1, 1, -1];

function findPath(
  s: CityState,
  from: number,
  to: number,
  gridBias: number,
  maxExpand: number,
): number[] {
  const goalI = to % GRID;
  const goalJ = (to / GRID) | 0;
  const g = s._pathG;
  const parent = s._pathParent;
  const seen = s._seen;
  const closed = s._closed;
  const gen = ++s._gen;
  const axis = (s.terrain.principalAxisDeg * Math.PI) / 180;
  const lu = s.landUse;
  const slope = s.terrain.slope;

  seen[from] = gen;
  g[from] = 0;
  parent[from] = -1;
  let size = heapPush(s, 0, from, Math.hypot((from % GRID) - goalI, ((from / GRID) | 0) - goalJ), s._heapK, s._heapF);
  let expanded = 0;
  let found = false;

  while (size > 0 && expanded < maxExpand) {
    const cur = heapPop(s._heapK, s._heapF, size);
    size -= 1;
    if (closed[cur] === gen) continue;
    closed[cur] = gen;
    expanded++;
    if (cur === to) {
      found = true;
      break;
    }
    const ci = cur % GRID;
    const cj = (cur / GRID) | 0;
    const gcur = g[cur];
    for (let n = 0; n < 8; n++) {
      const di = NEI_DI[n];
      const dj = NEI_DJ[n];
      const ii = ci + di;
      const jj = cj + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const nk = jj * GRID + ii;
      if (closed[nk] === gen) continue;
      // never cut across open sea
      if (lu[nk] === LandUse.Water) continue;
      const len = di !== 0 && dj !== 0 ? 1.4142135623730951 : 1;
      let mult: number;
      if (lu[nk] === LandUse.Road || lu[nk] === LandUse.Rail) mult = 0.5;
      else mult = 1;
      let d = Math.abs(Math.atan2(dj, di) - axis) % (Math.PI / 2);
      if (d > Math.PI / 4) d = Math.PI / 2 - d;
      mult *= d <= (15 * Math.PI) / 180 ? 1 - 0.75 * gridBias : 1 + gridBias;
      mult *= 1 + clamp(slope[nk] / 30, 0, 1.5);
      const ng = gcur + len * mult;
      if (seen[nk] !== gen || ng < g[nk]) {
        seen[nk] = gen;
        g[nk] = ng;
        parent[nk] = cur;
        const hi = Math.abs(ii - goalI);
        const hj = Math.abs(jj - goalJ);
        size = heapPush(s, size, nk, ng + Math.hypot(hi, hj), s._heapK, s._heapF);
      }
    }
  }
  if (!found) return [];
  const path: number[] = [];
  let c = to;
  let guard = 0;
  while (c !== -1 && c !== from && guard++ < N) {
    path.push(c);
    c = parent[c];
  }
  path.push(from);
  path.reverse();
  return path;
}

function isRoadConnected(s: CityState, k: number): boolean {
  const i = k % GRID;
  const j = (k / GRID) | 0;
  for (let dj = -1; dj <= 1; dj++)
    for (let di = -1; di <= 1; di++) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      if (s.landUse[idx(ii, jj)] === LandUse.Road) return true;
    }
  return false;
}

function connectPath(s: CityState, from: number, to: number, preferArterial: boolean): void {
  const gridBias = GOVERNMENT[s.genesis.government].gridBias;
  const path = findPath(s, from, to, gridBias, 4000);
  if (path.length < 2) return;
  const cls = preferArterial ? RoadClass.Arterial : RoadClass.Street;
  let prevRoad = from;
  if (s.landUse[from] === LandUse.Road || s.landUse[from] === LandUse.Rail) {
    /* start on network */
  }
  for (const k of path) {
    const i = k % GRID;
    const j = (k / GRID) | 0;
    addRoadCell(s, i, j, cls);
    void prevRoad;
    prevRoad = k;
  }
  updateServiceFromPath(s, path);
  if (preferArterial) s.accessDirty = true;
}

// ---------------------------------------------------------------------------
// service + accessibility
// ---------------------------------------------------------------------------
function updateServiceFromPath(s: CityState, path: number[]): void {
  const R = Math.ceil(s.serviceRadius / CELL_M);
  const q = s._svcQueue;
  const stamp = s._svcStamp;
  const gen = ++s._svcGen;
  let head = 0;
  let tail = 0;
  for (const k of path) {
    if (stamp[k] === gen) continue;
    stamp[k] = gen;
    s._svcDist[k] = 0;
    q[tail++] = k;
  }
  while (head < tail) {
    const k = q[head++];
    const d = s._svcDist[k];
    if (d > R) continue;
    const dm = d * CELL_M;
    if (dm < s.distanceToRoad[k]) s.distanceToRoad[k] = dm;
    if (d >= R) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    for (let n = 0; n < 8; n++) {
      const ii = i + NEI_DI[n];
      const jj = j + NEI_DJ[n];
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const nk = jj * GRID + ii;
      if (stamp[nk] === gen) continue;
      stamp[nk] = gen;
      s._svcDist[nk] = d + 1;
      q[tail++] = nk;
    }
  }
}

// Accessibility from the civic centre along the street network. Nodes are road
// cells where the network crosses, bends, ends, or changes class; edges are the
// straight runs between them (the intersection graph, not every cell). Off-
// street distance comes from the incremental distance-to-road field.
function isStreet(s: CityState, k: number): boolean {
  const u = s.landUse[k];
  return u === LandUse.Road || u === LandUse.Rail;
}

function isRoadNode(s: CityState, k: number): boolean {
  const i = k % GRID;
  const j = (k / GRID) | 0;
  const railHere = s.landUse[k] === LandUse.Rail;
  let deg = 0;
  let si = 0;
  let sj = 0;
  for (let m = 0; m < 8; m++) {
    const ii = i + NEI_DI[m];
    const jj = j + NEI_DJ[m];
    if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
    const nk = jj * GRID + ii;
    if (!isStreet(s, nk)) continue;
    deg++;
    si += NEI_DI[m];
    sj += NEI_DJ[m];
    if ((s.landUse[nk] === LandUse.Rail) !== railHere) return true; // rail/road boundary
  }
  if (deg !== 2) return true; // end or crossing
  return si !== 0 || sj !== 0; // bend
}

function recomputeAccess(s: CityState): void {
  const nodeCells: number[] = [];
  const idOf = new Map<number, number>();
  for (const k of s.roadCellList) {
    if (!isStreet(s, k)) continue;
    if (isRoadNode(s, k) && !idOf.has(k)) {
      idOf.set(k, nodeCells.length);
      nodeCells.push(k);
    }
  }
  const src = s.civicCenter >= 0 ? s.civicCenter : s.outpost;
  if (!idOf.has(src)) {
    idOf.set(src, nodeCells.length);
    nodeCells.push(src);
  }
  const n = nodeCells.length;
  if (n === 0) {
    s.cbdAccess.fill(0);
    s.accessTopDecile = 1;
    return;
  }
  const adj: number[][] = new Array(n);
  const wts: number[][] = new Array(n);
  for (let a = 0; a < n; a++) {
    adj[a] = [];
    wts[a] = [];
    const k = nodeCells[a];
    const i = k % GRID;
    const j = (k / GRID) | 0;
    for (let m = 0; m < 8; m++) {
      const di = NEI_DI[m];
      const dj = NEI_DJ[m];
      let ci = i;
      let cj = j;
      let w = 0;
      for (let guard = 0; guard < GRID * 2; guard++) {
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) break;
        const nk = nj * GRID + ni;
        if (!isStreet(s, nk)) break;
        w += di !== 0 && dj !== 0 ? 1.4142135623730951 : 1;
        ci = ni;
        cj = nj;
        const id = idOf.get(nk);
        if (id !== undefined) {
          if (id !== a) {
            adj[a].push(id);
            wts[a].push(w);
          }
          break;
        }
      }
    }
  }

  // Dijkstra over the intersection graph.
  const g = s._nodeG;
  const seen = s._nodeSeen;
  const closed = s._nodeClosed;
  const gen = ++s._nodeGen;
  const srcId = idOf.get(src) ?? 0;
  seen[srcId] = gen;
  g[srcId] = 0;
  let size = heapPush(s, 0, srcId, 0, s._nodeHeapK, s._nodeHeapF);
  while (size > 0) {
    const cur = heapPop(s._nodeHeapK, s._nodeHeapF, size);
    size -= 1;
    if (closed[cur] === gen) continue;
    closed[cur] = gen;
    const gcur = g[cur];
    const na = adj[cur];
    const wa = wts[cur];
    for (let e = 0; e < na.length; e++) {
      const nb = na[e];
      const ng = gcur + wa[e];
      if (seen[nb] !== gen || ng < g[nb]) {
        seen[nb] = gen;
        g[nb] = ng;
        size = heapPush(s, size, nb, ng, s._nodeHeapK, s._nodeHeapF);
      }
    }
  }

  // Spread onto a 64x64 lattice so the whole grid is not searched per cell.
  const CS = 4; // coarse cell = 4 grid cells
  const CW = GRID / CS; // 64
  const gc = s._gcG;
  const gcSeen = s._gcSeen;
  const gcClosed = s._gcClosed;
  const ggen = ++s._gcGen;
  gc.fill(Infinity);
  gcSeen.fill(0);
  gcClosed.fill(0);
  let gsize = 0;
  for (let a = 0; a < n; a++) {
    const k = nodeCells[a];
    if (seen[a] !== gen || !Number.isFinite(g[a])) continue;
    const c = (((k / GRID) | 0) >> 2) * CW + ((k % GRID) >> 2);
    if (g[a] < gc[c]) {
      gc[c] = g[a];
      gcSeen[c] = ggen;
      gsize = heapPush(s, gsize, c, g[a], s._gcHeapK, s._gcHeapF);
    }
  }
  while (gsize > 0) {
    const cur = heapPop(s._gcHeapK, s._gcHeapF, gsize);
    gsize -= 1;
    if (gcClosed[cur] === ggen) continue;
    gcClosed[cur] = ggen;
    const ci = cur % CW;
    const cj = (cur / CW) | 0;
    const gcur = gc[cur];
    for (let m = 0; m < 8; m++) {
      const ni = ci + NEI_DI[m];
      const nj = cj + NEI_DJ[m];
      if (ni < 0 || nj < 0 || ni >= CW || nj >= CW) continue;
      const nc = nj * CW + ni;
      const step = (NEI_DI[m] !== 0 && NEI_DJ[m] !== 0 ? 1.4142135623730951 : 1) * CS * 2.2;
      const nd = gcur + step;
      if (gcSeen[nc] !== ggen || nd < gc[nc]) {
        gcSeen[nc] = ggen;
        gc[nc] = nd;
        gsize = heapPush(s, gsize, nc, nd, s._gcHeapK, s._gcHeapF);
      }
    }
  }

  const REF = 4000 / CELL_M;
  const sample: number[] = [];
  for (let j = 0; j < GRID; j++) {
    const row = j * GRID;
    const cc = (j >> 2) * CW;
    for (let i = 0; i < GRID; i++) {
      const k = row + i;
      const base = gc[cc + (i >> 2)];
      const a = Number.isFinite(base)
        ? Math.exp(-(base + s.distanceToRoad[k] / CELL_M) / REF)
        : 0;
      s.cbdAccess[k] = a;
      if (s.devMask[k] && (k & 7) === 0) sample.push(a);
    }
  }
  sample.sort((x, y) => x - y);
  s.accessTopDecile = sample.length ? sample[Math.floor(sample.length * 0.9)] : 1;
}

function recomputeNearFlags(s: CityState): void {
  // Stamped outward from newly built highway and rail cells only; the flags
  // never need a full-grid rebuild because the network only grows.
  const R = HEAVY_NEED_WITHIN_CELLS;
  const stamp = (list: number[], target: Uint8Array): void => {
    for (const k of list) {
      const i = k % GRID;
      const j = (k / GRID) | 0;
      for (let dj = -R; dj <= R; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= GRID) continue;
        for (let di = -R; di <= R; di++) {
          const ii = i + di;
          if (ii < 0 || ii >= GRID) continue;
          target[jj * GRID + ii] = 1;
        }
      }
    }
  };
  stamp(s.pendingHighway, s.nearHighway);
  stamp(s.pendingRail, s.nearRail);
  s.pendingHighway.length = 0;
  s.pendingRail.length = 0;
}

function recomputeStations(s: CityState): void {
  s.nearStation.fill(0);
  const R = Math.ceil(STATION_BONUS_RADIUS_M / CELL_M);
  for (const st of s.passengerStations) {
    const si = st % GRID;
    const sj = (st / GRID) | 0;
    for (let dj = -R; dj <= R; dj++)
      for (let di = -R; di <= R; di++) {
        if (di * di + dj * dj > R * R) continue;
        const ii = si + di;
        const jj = sj + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        s.nearStation[idx(ii, jj)] = 1;
      }
  }
}

// ---------------------------------------------------------------------------
// floors + materials
// ---------------------------------------------------------------------------
function chooseWorkplaceFloors(
  s: CityState,
  k: number,
  use: number,
): { floors: number; style: number } {
  const arch = s.genesis.architecture;
  const gram = resolveGrammar(arch, s.year);
  let maxF = gram.floorsMax;
  if (arch === "brutalist") maxF = Math.min(maxF, HARD_MAX.brutalist);
  let minF = gram.floorsMin;
  const topDecile = s.cbdAccess[k] >= s.accessTopDecile && s.accessTopDecile < 1;
  let floors: number;
  if (use === LandUse.Industrial) floors = clamp(Math.round(lerp(1, 4, s.rng())), 1, 6);
  else if (use === LandUse.Retail) floors = Math.round(lerp(1, 4, s.rng()));
  else {
    floors = Math.round(lerp(minF, maxF, s.rng() * s.rng())); // skew low
    if (topDecile && s.stage >= Stage.City) floors = Math.round(floors * GOVERNMENT[s.genesis.government].coreFarBias);
  }
  if (use === LandUse.Office && s.stage < Stage.City && floors > TOWER_FLOORS) floors = TOWER_FLOORS;
  if (!topDecile && floors > TOWER_FLOORS) floors = TOWER_FLOORS;
  floors = clamp(floors, 1, maxF);
  if (arch === "brutalist") floors = Math.min(floors, 16);
  if (arch === "masonry") floors = Math.min(floors, 8);
  if (arch === "timber") floors = Math.min(floors, 4);
  return { floors, style: styleIndex(s, s.year, floors > CURTAIN_WALL_FLOORS) };
}

function chooseDwellingFloors(s: CityState): number {
  const hp = HOUSING[s.genesis.housing];
  const archMax = resolveGrammar(s.genesis.architecture, s.year).floorsMax;
  const cap = hp.housingFloorCap === "arch_max" ? archMax : hp.housingFloorCap;
  let lo = 1;
  const archMin = resolveGrammar(s.genesis.architecture, s.year).floorsMin;
  if (cap >= archMin) lo = archMin;
  const hi = Math.min(archMax, cap);
  if (hi < 1) return 1;
  lo = Math.min(lo, hi);
  return Math.round(lerp(lo, hi, s.rng()));
}

// ---------------------------------------------------------------------------
// scoring
// ---------------------------------------------------------------------------
function contiguityTerm(s: CityState, i: number, j: number): number {
  const d = s.urbanDist[idx(i, j)];
  if (d <= 1) return CONTIG_NEAR;
  if (d <= 3) return CONTIG_MID;
  return CONTIG_FAR;
}

function streetCloseness(s: CityState, k: number): number {
  return 1 - clamp(s.distanceToRoad[k] / s.serviceRadius, 0, 1);
}

function residentialScore(s: CityState, i: number, j: number): number {
  const k = idx(i, j);
  const ew = ECONOMY[s.genesis.economy].amenityWeight;
  const stationBonus = s.nearStation[k] ? STATION_BONUS : 0;
  const conflict = s.industryHazard[k];
  let base =
    RES_W.amenity * s.terrain.amenity[k] * ew +
    RES_W.street * streetCloseness(s, k) +
    stationBonus -
    RES_W.pollution * conflict -
    RES_W.flood * s.terrain.flood[k];
  const contig = GOVERNMENT[s.genesis.government].contiguity;
  const score = base * (1 - contig + contig * contiguityTerm(s, i, j));
  return beltScale(s, i, j, score);
}

function beltScale(s: CityState, i: number, j: number, score: number): number {
  if (s.greenbeltActive && !s.greenbeltRelieved) {
    const ci = s.greenbeltCenter % GRID;
    const cj = (s.greenbeltCenter / GRID) | 0;
    const d = Math.hypot((i - ci) * CELL_M, (j - cj) * CELL_M);
    if (d > GREENBELT_RADIUS_M) return score / GREENBELT_DIVISOR;
  }
  return score;
}

function industryScore(s: CityState, i: number, j: number): number {
  const k = idx(i, j);
  const econ = s.genesis.economy;
  const waterAccess = s.terrain.waterDistC[k] <= HEAVY_NEED_WITHIN_CELLS ? 1 : 0;
  const hw = s.nearHighway[k] ? 1 : 0;
  const rail = s.nearRail[k] ? 1 : 0;
  const large = parcelFree(s, i, j, 2, 2) ? 1 : 0;
  const aggl = clamp(districtCount(s, i, j, 1) / 6, 0, 1);
  const slopePen = clamp(s.terrain.slope[k] / 15, 0, 1);
  const freightMult = s.genesis.transport === "freight" ? 1.4 : 1;
  let bufferPenalty = 0;
  const B = GOVERNMENT[s.genesis.government].industryBuffer;
  if (B > 0 && districtCount(s, i, j, 0) > 6) bufferPenalty = 0.3; // near housing
  let w = econ === "tourism" ? 0 : IND_W.water * waterAccess;
  let score =
    w +
    IND_W.highway * hw * freightMult +
    IND_W.rail * rail * freightMult +
    IND_W.largeParcel * large +
    IND_W.agglomeration * aggl -
    IND_W.slope * slopePen -
    bufferPenalty;
  return beltScale(s, i, j, score);
}

/** How far the government concentrates commerce in the core (0..1). */
function centralBias(s: CityState): number {
  return clamp((GOVERNMENT[s.genesis.government].coreFarBias - 0.8) / 1.0, 0, 1);
}

function officeScore(s: CityState, i: number, j: number): number {
  const k = idx(i, j);
  const ew = ECONOMY[s.genesis.economy].amenityWeight;
  const aggl = clamp(districtCount(s, i, j, 2) / 6, 0, 1);
  const cb = centralBias(s);
  const pull = 0.6 + 1.5 * cb;
  let score =
    OFFICE_W.cbd * s.cbdAccess[k] * pull +
    OFFICE_W.agglomeration * aggl * pull +
    OFFICE_W.amenity * s.terrain.amenity[k] * ew -
    OFFICE_W.pollution * s.industryHazard[k] -
    cb * 0.3 * (1 - s.cbdAccess[k]) -
    cb * 0.22 * (aggl === 0 ? 1 : 0) - // a centralizing state keeps offices together
    (1 - cb) * 0.1 * (1 - s.cbdAccess[k]);
  if (s.nearStation[k]) score += STATION_BONUS;
  return beltScale(s, i, j, score);
}

function retailScore(s: CityState, i: number, j: number): number {
  const k = idx(i, j);
  const nearbyHousing = clamp(districtCount(s, i, j, 0) / 10, 0, 1);
  const frontage = streetCloseness(s, k);
  const aggl = clamp(districtCount(s, i, j, 3) / 8, 0, 1);
  const cb = centralBias(s);
  let score =
    RETAIL_W.housing * nearbyHousing * (1.35 - 0.5 * cb) +
    RETAIL_W.frontage * frontage +
    RETAIL_W.cbd * s.cbdAccess[k] * (0.6 + 1.2 * cb) +
    RETAIL_W.agglomeration * aggl * (0.7 + 0.9 * cb) -
    cb * 0.55 * (1 - s.cbdAccess[k]) -
    cb * 0.4 * (aggl === 0 ? 1 : 0); // a centralizing state keeps its shops in rows
  // saturation penalty vs local housing: strong where shops serve their own patch
  const ret = districtCount(s, i, j, 3);
  const res = districtCount(s, i, j, 0);
  if (ret > res * 0.6 && res > 4) score -= 0.2 + 0.25 * (1 - cb);
  // highway: auto-retail accepts interchange; others penalise facing a highway
  if (s.nearHighway[k]) {
    if (s.genesis.transport === "automobile") score += 0.05;
    else score -= 0.15;
  }
  if (s.genesis.housing === "mixed" && frontage > 0.5) score += 0.05;
  if (s.genesis.economy === "tourism" && s.terrain.waterDistC[k] <= 2) score += 0.2;
  if (s.nearStation[k]) score += STATION_BONUS;
  return beltScale(s, i, j, score);
}

// ---------------------------------------------------------------------------
// candidate collection
// ---------------------------------------------------------------------------
type Cand = { k: number; i: number; j: number; score: number };

// Keep the best K per use by sorted insertion: no full-grid sort, no re-sort
// per year (the spec's "top 64 per use", done cheaply).
function pushTop(a: Cand[], c: Cand): void {
  const K = CANDIDATE_TOP_PER_USE;
  if (a.length >= K && c.score <= a[0].score) return;
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid].score <= c.score) lo = mid + 1;
    else hi = mid;
  }
  a.splice(lo, 0, c);
  if (a.length > K) a.shift();
}

function collectCandidates(s: CityState): {
  res: Cand[];
  off: Cand[];
  ret: Cand[];
  ind: Cand[];
} {
  const res: Cand[] = [];
  const off: Cand[] = [];
  const ret: Cand[] = [];
  const ind: Cand[] = [];
  const seen = new Uint8Array(N);

  const consider = (k: number): void => {
    if (seen[k]) return;
    if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) return;
    seen[k] = 1;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const rs = residentialScore(s, i, j);
    if (rs > 0) pushTop(res, { k, i, j, score: rs });
    pushTop(off, { k, i, j, score: officeScore(s, i, j) });
    pushTop(ret, { k, i, j, score: retailScore(s, i, j) });
    if (s.genesis.economy !== "knowledge" || s.jobsIndustry < 40) {
      pushTop(ind, { k, i, j, score: industryScore(s, i, j) });
    }
  };

  // seeded random sample of vacant developable cells
  let tries = 0;
  let placed = 0;
  while (placed < CANDIDATE_VACANT_SAMPLE && tries < CANDIDATE_VACANT_SAMPLE * 4) {
    tries++;
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] === 1 && s.landUse[k] === LandUse.Empty) {
      consider(k);
      placed++;
    }
  }
  // frontier: built-land neighbours kept in a rolling list, no grid scan
  let frontier = 0;
  const L = s.frontierList.length;
  if (L > 0) {
    const start = s.frontierCursor % L;
    for (let n = 0; n < L && frontier < CANDIDATE_FRONTIER_CAP; n++) {
      const k = s.frontierList[(start + n) % L];
      if (seen[k]) continue;
      if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) continue;
      if (s.urbanDist[k] > 1) continue;
      consider(k);
      frontier++;
    }
    s.frontierCursor = (start + Math.max(1, frontier)) % L;
  }
  res.reverse();
  off.reverse();
  ret.reverse();
  ind.reverse();
  return { res, off, ret, ind };
}

function hasUrbanNeighbor(s: CityState, i: number, j: number): boolean {
  return s.urbanDist[idx(i, j)] <= 1;
}

// ---------------------------------------------------------------------------
// yearly model
// ---------------------------------------------------------------------------
function stageFromPop(pop: number): StageValue {
  if (pop >= STAGE_POP.metropolis) return Stage.Metropolis;
  if (pop >= STAGE_POP.city) return Stage.City;
  if (pop >= STAGE_POP.town) return Stage.Town;
  return Stage.Settlement;
}

export function step(s: CityState): void {
  if (s.complete) return;
  s.year++;
  if (s.year <= 2) {
    preludeYear(s, s.year);
    pushSample(s);
    checkComplete(s);
    return;
  }
  if (s.year >= YEAR_CAP) {
    s.complete = true;
    s.status = "Horizon reached";
    return;
  }

  s.stage = stageFromPop(s.population);

  // 3. network extension
  extendNetwork(s);
  if (s.nearDirty) {
    recomputeNearFlags(s);
    s.nearDirty = false;
  }
  if (s.accessDirty || !s.nodesPlaced || s.year % 6 === 0) {
    recomputeAccess(s);
    s.accessDirty = false;
  }
  if (wantsPassengerRail(s.genesis.transport)) recomputeStations(s);

  // 4/5. demand. Jobs are a level the city is pulled toward, not a yearly grant:
  // jobs wanted = 0.475 * target population, and the year builds the difference.
  const gRate = growthRate(s.genesis.growth) * (s.lastBasicSitedFrac < BASIC_SIT_SHORTFALL ? 0.5 : 1);
  const targetPop = Math.max(1, Math.round(s.population * (1 + gRate)));
  const jobsTarget = Math.round(DEMAND_JOBS_FRACTION * targetPop);
  const currentJobs = s.jobsIndustry + s.jobsOffice + s.jobsRetail + s.jobsCivic;
  const jobShortfall = Math.max(0, jobsTarget - currentJobs);
  const econ = ECONOMY[s.genesis.economy];
  const wantInd = Math.round(jobShortfall * econ.industry);
  const wantOff = Math.round(jobShortfall * econ.office);
  const wantRet = Math.round(jobShortfall * econ.retail);
  const wantCiv = Math.round(jobShortfall * econ.civic);

  const budget = landBudget(s);

  // 6. civic coverage first
  placeCivic(s, targetPop);

  // 7. basic jobs then offices/retail/housing
  const cands0 = collectCandidates(s);
  const offBasic = Math.round(wantOff * BASIC_OFFICE_SHARE[s.genesis.economy]);
  const retBasic = Math.round(wantRet * BASIC_RETAIL_SHARE[s.genesis.economy]);
  const basicWant = wantInd + offBasic + retBasic;
  let basicSited = 0;
  let indLeft = wantInd;
  let offBasicLeft = offBasic;
  let retBasicLeft = retBasic;
  let offLeft = wantOff - offBasic;
  let retLeft = wantRet - retBasic;
  const yearStartUrban = s.urbanizedCount;
  let housingLeft = Math.min(
    budget.max,
    // Housing wanted = the people the target requires, at the policy's occupancy.
    Math.ceil(
      Math.max(0, targetPop - housingCapacity(s)) /
        Math.max(1, dwellingPeople(HOUSING[s.genesis.housing].coverage, 1, 2, HOUSING[s.genesis.housing].m2PerPerson)),
    ) + 8,
  );
  // The candidate pool is capped per use, so the year re-pools up to three
  // times until its land budget is spent or nothing more can be sited.
  for (let pass = 0; pass < 3; pass++) {
    const cands = pass === 0 ? cands0 : collectCandidates(s);
    const before = s.buildingCount;
    if (indLeft > 0) {
      const n = placeJobs(s, cands.ind, LandUse.Industrial, indLeft, true);
      indLeft -= n;
      basicSited += n;
    }
    if (offBasicLeft > 0) {
      const n = placeJobs(s, cands.off, LandUse.Office, offBasicLeft, false);
      offBasicLeft -= n;
      basicSited += n;
    }
    if (retBasicLeft > 0) {
      const n = placeJobs(s, cands.ret, LandUse.Retail, retBasicLeft, false);
      retBasicLeft -= n;
      basicSited += n;
    }
    if (offLeft > 0) offLeft -= placeJobs(s, cands.off, LandUse.Office, offLeft, false);
    if (retLeft > 0) retLeft -= placeJobs(s, cands.ret, LandUse.Retail, retLeft, false);
    if (housingLeft > 0) housingLeft -= placeHousing(s, cands.res, housingLeft);
    if (s.buildingCount === before) break;
  }
  // A demand smaller than the smallest viable building is not a shortfall.
  s.lastBasicSitedFrac = basicWant >= 24 ? clamp(basicSited / basicWant, 0, 1) : 1;
  void wantCiv;

  // 8. Spend the rest of the land budget on frontier streets and the low
  // buildings that policy would actually put there, so the plain fills with
  // fabric instead of stopping in one cluster.
  let rounds = 0;
  while (s.urbanizedCount - yearStartUrban < budget.min && rounds++ < 14) {
    const before = s.urbanizedCount;
    const target = pickRoadTarget(s);
    if (target >= 0) connectToNetwork(s, target);
    placeFrontierFill(s, 12, cands0);
    if (s.urbanizedCount === before) break;
  }

  // 9. neighborhood parks the housing policy requires
  placeParks(s);

  // 10. population capped by placed housing capacity
  const capacity = housingCapacity(s);
  s.population = Math.min(targetPop, Math.round(capacity * POP_SLACK));

  pushSample(s);
  checkComplete(s);
}

function landBudget(s: CityState): { min: number; max: number } {
  const t = s.genesis.growth / 100;
  const m = STAGE_MULTIPLIER[s.stage];
  return {
    min: Math.round(lerp(MIN_CELLS_A, MIN_CELLS_B, t) * m),
    max: Math.round(lerp(MAX_CELLS_A, MAX_CELLS_B, t) * m),
  };
}

function housingCapacity(s: CityState): number {
  let cap = 0;
  for (let b = 0; b < s.buildingCount; b++)
    if (s.buildings.use[b] === LandUse.Residential) cap += s.buildings.value[b];
  return cap;
}

function urbanizedLeft(s: CityState): number {
  return Math.max(0, Math.round(s.terrain.devCount * COMPLETE_FRACTION) - s.urbanizedCount);
}

function checkComplete(s: CityState): void {
  const frac = s.terrain.devCount > 0 ? s.urbanizedCount / s.terrain.devCount : 1;
  if (frac >= COMPLETE_FRACTION || s.buildingCount >= BUILDING_CAP) {
    s.complete = true;
    s.status = "Course complete";
  }
}

// ---------------------------------------------------------------------------
// placement
// ---------------------------------------------------------------------------
function canAffordLand(s: CityState): boolean {
  return urbanizedLeft(s) > 0;
}

function placeJobs(s: CityState, cands: Cand[], use: number, wanted: number, isBasic: boolean): number {
  if (wanted <= 0) return 0;
  let placed = 0;
  const wp =
    use === LandUse.Industrial
      ? WORKPLACE.industry
      : use === LandUse.Office
        ? WORKPLACE.office
        : WORKPLACE.retail;
  const econ = s.genesis.economy;
  const needsHeavyParcel =
    use === LandUse.Industrial && (econ === "heavy_industry" || econ === "port_commerce");
  for (const c of cands) {
    if (placed >= wanted) break;
    if (!canAffordLand(s)) break;
    if (s.buildingCount >= BUILDING_CAP) break;
    // heavy/port industrial needs a 2x2 parcel, slope < 5, water/highway/rail near
    if (needsHeavyParcel) {
      if (!parcelFree(s, c.i, c.j, 2, 2)) continue;
      if (s.terrain.slope[c.k] >= HEAVY_MIN_SLOPE_DEG) continue;
      if (!(s.terrain.waterDistC[c.k] <= HEAVY_NEED_WITHIN_CELLS || s.nearHighway[c.k] || s.nearRail[c.k]))
        continue;
    }
    const w = needsHeavyParcel ? 2 : 1;
    const h = needsHeavyParcel ? 2 : 1;
    if (!parcelFree(s, c.i, c.j, w, h)) continue;
    const room = wanted - placed;
    let { floors } = chooseWorkplaceFloors(s, c.k, use);
    let jobs = workplaceJobs(wp.coverage, w * h, floors, wp.m2PerJob);
    if (jobs > room) {
      // shrink the building rather than overshoot the year's demand
      floors = Math.max(1, Math.floor((floors * room) / Math.max(1, jobs)));
      jobs = workplaceJobs(wp.coverage, w * h, floors, wp.m2PerJob);
    }
    if (jobs < MIN_JOBS_PER_BUILDING) continue;
    const arch =
      use === LandUse.Industrial
        ? Archetype.Warehouse
        : use === LandUse.Office
          ? floors > TOWER_FLOORS
            ? Archetype.Tower
            : Archetype.Slab
          : Archetype.Row;
    const isHeavy =
      use === LandUse.Industrial && (econ === "heavy_industry" || econ === "port_commerce");
    const ok = addBuilding(s, c.i, c.j, w, h, use, floors, arch, 0, jobs, isHeavy);
    if (ok) placed += jobs;
    void isBasic;
  }
  return placed;
}

function placeHousing(s: CityState, cands: Cand[], maxCells: number): number {
  let cells = 0;
  const hp = HOUSING[s.genesis.housing];
  for (const c of cands) {
    if (cells >= maxCells) break;
    if (!canAffordLand(s)) break;
    if (s.buildingCount >= BUILDING_CAP) break;
    if (!parcelFree(s, c.i, c.j, 1, 1)) continue;
    // frontage requirement by transport policy
    if (s.distanceToRoad[c.k] > s.serviceRadius) continue;
    const floors = chooseDwellingFloors(s);
    const people = dwellingPeople(hp.coverage, 1, floors, hp.m2PerPerson);
    let arch: number;
    if (floors > TOWER_FLOORS) arch = Archetype.Tower;
    else if (hp === HOUSING.garden || hp === HOUSING.market_sprawl) arch = Archetype.House;
    else arch = floors > 4 ? Archetype.Slab : Archetype.Row;
    const ok = addBuilding(s, c.i, c.j, 1, 1, LandUse.Residential, floors, arch, people, 0, false);
    if (!ok) continue;
    cells++;
    // sprawl/garden may take an adjacent yard cell
    if (hp.yards && canAffordLand(s)) {
      const yi = c.i + (c.i % 2 === 0 ? 1 : -1);
      if (yi >= 0 && yi < GRID) {
        const yk = idx(yi, c.j);
        if (s.devMask[yk] && s.landUse[yk] === LandUse.Empty && s.buildingId[yk] === NO_BUILDING) {
          s.landUse[yk] = LandUse.Yard;
          markUrban(s, yk);
          cells++;
        }
      }
    }
  }
  return cells;
}

// Step 8's fill: the low buildings the policy would actually put on the
// frontier, so a high-rise economy still spreads across the plain and a
// low-rise one spends its budget on houses and yards.
function placeFrontierFill(
  s: CityState,
  cells: number,
  pool: { res: Cand[]; off: Cand[]; ret: Cand[]; ind: Cand[] },
): void {
  if (cells <= 0) return;
  const hp = HOUSING[s.genesis.housing];
  const gram = resolveGrammar(s.genesis.architecture, s.year);
  const lowFloors = Math.max(1, Math.min(2, gram.floorsMax));
  const people = dwellingPeople(hp.coverage, 1, lowFloors, hp.m2PerPerson);
  const houseLike = s.genesis.housing === "garden" || s.genesis.housing === "market_sprawl";
  const arch = houseLike ? Archetype.House : s.genesis.housing === "social_dense" ? Archetype.Slab : Archetype.Row;
  let done = 0;

  const placeAt = (i: number, j: number): boolean => {
    if (!parcelFree(s, i, j, 1, 1)) return false;
    // social dense spends part of its budget on small parks in the fabric
    if (s.genesis.housing === "social_dense" && done % 5 === 4) {
      s.landUse[idx(i, j)] = LandUse.Park;
      markUrban(s, idx(i, j));
      addDistrict(s, i, j, LandUse.Park);
      s.parkCells++;
      return true;
    }
    if (!addBuilding(s, i, j, 1, 1, LandUse.Residential, lowFloors, arch, people, 0, false)) return false;
    if (hp.yards) {
      const yi = i + (i % 2 === 0 ? 1 : -1);
      if (yi >= 0 && yi < GRID) {
        const yk = idx(yi, j);
        if (s.devMask[yk] && s.landUse[yk] === LandUse.Empty && s.buildingId[yk] === NO_BUILDING) {
          s.landUse[yk] = LandUse.Yard;
          markUrban(s, yk);
        }
      }
    }
    return true;
  };

  for (const c of pool.res) {
    if (done >= cells) return;
    if (!hasUrbanNeighbor(s, c.i, c.j)) continue;
    if (placeAt(c.i, c.j)) done++;
  }
  let attempts = 0;
  while (done < cells && attempts++ < 12) {
    let best = -1;
    let bestScore = -Infinity;
    for (let smp = 0; smp < 240; smp++) {
      const k = Math.floor(s.rng() * N);
      if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) continue;
      const i = k % GRID;
      const j = (k / GRID) | 0;
      if (!hasUrbanNeighbor(s, i, j)) continue;
      const sc = s.terrain.amenity[k] + streetCloseness(s, k) * 0.5;
      if (sc > bestScore) {
        bestScore = sc;
        best = k;
      }
    }
    if (best < 0) return;
    if (placeAt(best % GRID, (best / GRID) | 0)) done++;
    else return;
  }
}

function placeParks(s: CityState): void {
  const hp = HOUSING[s.genesis.housing];
  let resCount = 0;
  for (let b = 0; b < s.buildingCount; b++)
    if (s.buildings.use[b] === LandUse.Residential) resCount++;
  let target: number;
  if (hp.parks === "one_per_8") target = Math.ceil(resCount / 8);
  else if (hp.parks === "small") target = Math.ceil(resCount / 16);
  else if (hp.parks === "few") target = Math.ceil(resCount / 40);
  else target = Math.ceil(resCount / 120); // rare
  if (s.genesis.economy === "tourism") target += Math.ceil(resCount / 40);
  let need = target - s.parkCells;
  if (need <= 0) return;
  need = Math.min(need, 6); // a park or two a year, never a flood of them
  for (let round = 0; round < need; round++) {
    // highest-amenity empty developable inside the frontier
    let best = -1;
    let bestScore = -Infinity;
    for (let smp = 0; smp < 400; smp++) {
      const k = Math.floor(s.rng() * N);
      if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) continue;
      const i = k % GRID;
      const j = (k / GRID) | 0;
      if (!hasUrbanNeighbor(s, i, j)) continue;
      const sc = s.terrain.amenity[k];
      if (sc > bestScore) {
        bestScore = sc;
        best = k;
      }
    }
    if (best < 0) return;
    const i = best % GRID;
    const j = (best / GRID) | 0;
    s.landUse[best] = LandUse.Park;
    markUrban(s, best);
    addDistrict(s, i, j, LandUse.Park);
    s.parkCells++;
  }
}

// civic coverage placed by need, not the ordinary score
function placeCivic(s: CityState, targetPop: number): void {
  const pop = Math.max(s.population, targetPop);
  const need = (kind: ServiceKind, count: number): boolean => {
    const p = SERVICES[kind];
    if (pop < p.firstPop) return false;
    if (s.stage < Stage.Town && (kind === "school" || kind === "clinic" || kind === "fire" || kind === "police")) {
      // town services allowed at town
    }
    if (kind === "hospital") {
      const max = pop >= (p.secondPop ?? Infinity) ? 2 : 1;
      return countHospital(s) < max && pop >= p.firstPop;
    }
    if (kind === "school") {
      const target = Math.floor(pop / (p.perPop ?? 4000));
      return countService(s, LandUse.Civic, Archetype.CivicSchool) < Math.max(1, target);
    }
    if (kind === "clinic") return countService(s, LandUse.Civic, Archetype.CivicClinic) < 1 && countHospital(s) === 0;
    if (kind === "fire") {
      if (countService(s, LandUse.Civic, Archetype.CivicFire) < 1) return true;
      return hasFarUrbanCell(s, p.coverageM ?? 1400, Archetype.CivicFire);
    }
    if (kind === "police") {
      if (countService(s, LandUse.Civic, Archetype.CivicPolice) < 1) return true;
      return hasFarUrbanCell(s, p.coverageM ?? 1800, Archetype.CivicPolice);
    }
    return false;
  };
  const order: Array<{ kind: ServiceKind; arch: number; jobs: number; slab: boolean }> = [
    { kind: "school", arch: Archetype.CivicSchool, jobs: SERVICES.school.jobs, slab: false },
    { kind: "clinic", arch: Archetype.CivicClinic, jobs: SERVICES.clinic.jobs, slab: false },
    { kind: "fire", arch: Archetype.CivicFire, jobs: SERVICES.fire.jobs, slab: false },
    { kind: "police", arch: Archetype.CivicPolice, jobs: SERVICES.police.jobs, slab: false },
    { kind: "hospital", arch: Archetype.CivicHospital, jobs: SERVICES.hospital.jobs, slab: true },
  ];
  for (const o of order) {
    if (!need(o.kind, 0)) continue;
    if (o.kind !== "hospital" && s.stage < Stage.Town) continue;
    const k = findCivicSite(s, o.slab);
    if (k < 0) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const w = o.slab ? 2 : 1;
    const h = o.slab ? 2 : 1;
    if (!parcelFree(s, i, j, w, h)) continue;
    addBuilding(s, i, j, w, h, LandUse.Civic, o.slab ? 3 : 2, o.arch, 0, o.jobs, false);
  }
}

function countService(s: CityState, use: number, arch: number): number {
  let c = 0;
  for (let b = 0; b < s.buildingCount; b++)
    if (s.buildings.use[b] === use && s.buildings.archetype[b] === arch) c++;
  return c;
}
function countHospital(s: CityState): number {
  return countService(s, LandUse.Civic, Archetype.CivicHospital);
}
function hasFarUrbanCell(s: CityState, distM: number, _kind: number): boolean {
  if (s.civicDirty) {
    recomputeCivicCoarse(s);
    s.civicDirty = false;
  }
  if (s.civicCells.length === 0) return true;
  const lim = distM / CELL_M;
  for (let c = 0; c < 4096; c++) {
    if (s.coarseUrban[c] === 0) continue;
    if (s.civicCoarse[c] > lim) return true;
  }
  return false;
}

// March the coarse lattice outward from every civic site; coverage triggers
// only need "is any settled block beyond the coverage radius", not a per-cell map.
function recomputeCivicCoarse(s: CityState): void {
  const d = s.civicCoarse;
  d.fill(Infinity);
  const q = new Int32Array(4096);
  let head = 0;
  let tail = 0;
  for (const k of s.civicCells) {
    const c = (((k / GRID) | 0) >> 2) * 64 + ((k % GRID) >> 2);
    if (d[c] === Infinity) {
      d[c] = 0;
      q[tail++] = c;
    }
  }
  while (head < tail) {
    const c = q[head++];
    const ci = c % 64;
    const cj = (c / 64) | 0;
    const base = d[c];
    for (let n = 0; n < 8; n++) {
      const ni = ci + NEI_DI[n];
      const nj = cj + NEI_DJ[n];
      if (ni < 0 || nj < 0 || ni >= 64 || nj >= 64) continue;
      const nc = nj * 64 + ni;
      const nd = base + (NEI_DI[n] !== 0 && NEI_DJ[n] !== 0 ? 1.4142135623730951 : 1);
      if (nd < d[nc]) {
        d[nc] = nd;
        if (tail < q.length) q[tail++] = nc;
      }
    }
  }
}

function findCivicSite(s: CityState, wantSlab: boolean): number {
  let best = -1;
  let bestScore = -Infinity;
  for (let smp = 0; smp < 600; smp++) {
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const w = wantSlab ? 2 : 1;
    const h = wantSlab ? 2 : 1;
    if (!parcelFree(s, i, j, w, h)) continue;
    if (s.distanceToRoad[k] > s.serviceRadius * 2) continue;
    const sc = s.terrain.amenity[k] + streetCloseness(s, k) * 0.5 - s.terrain.slope[k] * 0.02;
    if (sc > bestScore) {
      bestScore = sc;
      best = k;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// network extension targets
// ---------------------------------------------------------------------------
function extendNetwork(s: CityState): void {
  const gov = GOVERNMENT[s.genesis.government];
  let segs = s.stage === Stage.Settlement ? 2 : 6;

  // connect developmental nodes / hamlets first
  if (s.nodesPlaced) {
    if (!s.nodesConnected.industry && s.nodeIndustry >= 0) {
      if (connectToNetwork(s, s.nodeIndustry)) s.nodesConnected.industry = true;
      segs--;
    }
    if (!s.nodesConnected.civic && s.nodeCivic >= 0) {
      if (connectToNetwork(s, s.nodeCivic)) s.nodesConnected.civic = true;
      segs--;
    }
    if (!s.nodesConnected.housing && s.nodeHousing >= 0) {
      if (connectToNetwork(s, s.nodeHousing)) s.nodesConnected.housing = true;
      segs--;
    }
  }
  for (const hc of s.hamletCenters) {
    if (segs <= 0) break;
    if (isRoadConnected(s, hc)) continue;
    if (connectToNetwork(s, hc)) segs--;
  }

  // passenger rail + stations (transit) — the stage list forbids highways,
  // towers and hospitals before City, not rail, so a town may get its line.
  if (wantsPassengerRail(s.genesis.transport) && s.stage >= Stage.Town && s.year >= 8) {
    layPassengerRail(s);
  }
  // freight rail spur (waterfront -> industrial)
  if (wantsFreightRail(s.genesis.transport, s.genesis.economy) && s.stage >= Stage.Town && !s.freightLaid) {
    layFreightRail(s);
  }
  // imposed axial avenues (developmental and municipal states lay a grid)
  if (gov.gridBias >= 0.55 && s.stage >= Stage.Town && s.year % AVENUE_EVERY_YEARS === 0) {
    if (s.avenuesLaid < AVENUE_MAX) {
      layAvenue(s);
      segs = Math.max(0, segs - 1);
    }
  }

  // highway after the gate: corridors are laid one per year until the network
  // the policy implies exists. A policy without the gate stays at zero.
  const allowsHwy = TRANSPORT[s.genesis.transport].allowsHighway;
  if (
    allowsHwy &&
    s.population >= HIGHWAY_GATE_POP &&
    s.year >= HIGHWAY_GATE_YEAR &&
    s.stage >= Stage.Town &&
    s.highwayCorridors < HIGHWAY_MAX_CORRIDORS
  ) {
    layHighway(s);
  }

  // frontier streets toward high-demand unserved cells
  while (segs > 0) {
    const target = pickRoadTarget(s);
    if (target < 0) break;
    if (connectToNetwork(s, target)) segs--;
    else break;
  }
}

function nearestRoadCell(s: CityState, k: number): number {
  const si = k % GRID;
  const sj = (k / GRID) | 0;
  for (let r = 1; r < 20; r++) {
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = si + di;
        const jj = sj + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const nk = idx(ii, jj);
        if (s.landUse[nk] === LandUse.Road) return nk;
      }
  }
  return -1;
}

function connectToNetwork(s: CityState, target: number): boolean {
  const start = nearestRoadCell(s, target);
  if (start < 0) return false;
  if (start === target) return true;
  const long = Math.abs((target % GRID) - (start % GRID)) + Math.abs(((target / GRID) | 0) - ((start / GRID) | 0)) > 10;
  connectPath(s, start, target, long);
  return true;
}

function pickRoadTarget(s: CityState): number {
  // an unserved empty developable cell with high demand-weighted suitability
  let best = -1;
  let bestScore = -Infinity;
  for (let smp = 0; smp < 500; smp++) {
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) continue;
    if (s.urbanized[k]) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    if (isRoadConnected(s, k)) continue;
    const sc =
      s.terrain.amenity[k] +
      (s.terrain.waterDistC[k] > 1 ? 0 : 0) +
      (s.urbanized[k] ? 0.3 : 0) +
      (hasUrbanNeighbor(s, i, j) ? 0.5 : 0);
    if (sc > bestScore) {
      bestScore = sc;
      best = k;
    }
  }
  return best;
}

// lay a passenger line through the core with stations every ~700 m
function layPassengerRail(s: CityState): void {
  if (s.passengerStations.length > 0) return; // one line
  const a = s.civicCenter;
  const target = pickFarRoadCell(s, a, 1600);
  const path = findPath(s, a, target, GOVERNMENT[s.genesis.government].gridBias, 4000);
  if (path.length < 4) return;
  let sinceStation = 0;
  for (const k of path) {
    const i = k % GRID;
    const j = (k / GRID) | 0;
    if (s.landUse[k] === LandUse.Water) continue;
    addRailCell(s, i, j, RailClass.Passenger);
    sinceStation++;
    if (sinceStation * CELL_M >= STATION_SPACING_M) {
      s.passengerStations.push(k);
      sinceStation = 0;
    }
  }
  if (s.passengerStations.length === 0) s.passengerStations.push(path[path.length >> 1]);
  recomputeStations(s);
  s.accessDirty = true;
}

function layFreightRail(s: CityState): void {
  const harbor = s.terrain.harbor ? idx(s.terrain.harbor.i, s.terrain.harbor.j) : s.outpost;
  const target = s.nodeIndustry >= 0 ? s.nodeIndustry : pickIndustrialTarget(s);
  if (target < 0) return;
  let path = findPath(s, harbor, target, GOVERNMENT[s.genesis.government].gridBias, 4000);
  if (path.length < 6) {
    // A spur that cannot reach the plain still has to run somewhere: aim at
    // the core, which the road network already guarantees is reachable.
    const core = s.civicCenter >= 0 ? s.civicCenter : s.outpost;
    path = findPath(s, harbor, core, GOVERNMENT[s.genesis.government].gridBias, 4000);
  }
  if (path.length < 6) {
    s.freightTries++;
    if (s.freightTries > 8) s.freightLaid = true; // give up rather than retry forever
    return;
  }
  for (const k of path) {
    const i = k % GRID;
    const j = (k / GRID) | 0;
    if (s.landUse[k] === LandUse.Water) continue;
    addRailCell(s, i, j, RailClass.Freight);
  }
  s.freightLaid = true;
  s.accessDirty = true;
  s.nearDirty = true;
}

function layHighway(s: CityState): void {
  const a = s.civicCenter;
  // spokes at spread bearings so the result is a network, not one ribbon
  const bearing = (s.highwayCorridors * 1.17) + (s.terrain.principalAxisDeg * Math.PI) / 180;
  const b = pickBearingTarget(s, a, bearing, 2200, 3600);
  if (b < 0) {
    s.highwayTries++;
    if (s.highwayTries > 10) s.highwayCorridors = HIGHWAY_MAX_CORRIDORS;
    return;
  }
  const start = nearestRoadCell(s, a);
  if (start < 0) return;
  const path = findPath(s, start, b, GOVERNMENT[s.genesis.government].gridBias * 0.3, 5000);
  if (path.length < 8) {
    s.highwayTries++;
    if (s.highwayTries > 10) s.highwayCorridors = HIGHWAY_MAX_CORRIDORS;
    return;
  }
  for (const k of path) {
    if (s.landUse[k] === LandUse.Water) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    if (s.landUse[k] === LandUse.Road) {
      if (s.roadClass[k] !== RoadClass.Highway) {
        const prev = s.roadClass[k];
        s.roadClass[k] = RoadClass.Highway;
        s.roadCells[prev] = Math.max(0, s.roadCells[prev] - 1);
        s.roadCells[RoadClass.Highway]++;
        s.pendingHighway.push(k);
      }
    } else addRoadCell(s, i, j, RoadClass.Highway);
  }
  s.highwayCorridors++;
  s.accessDirty = true;
  s.nearDirty = true;
}

// An imposed avenue: a long arterial along the principal axis or its
// perpendicular, offset from the civic centre, the way a developmental state
// draws a plan instead of waiting for desire lines.
function layAvenue(s: CityState): void {
  const axisRad = (s.terrain.principalAxisDeg * Math.PI) / 180;
  const n = s.avenuesLaid;
  const along = n % 2 === 0 ? axisRad : axisRad + Math.PI / 2;
  const side = n % 4 < 2 ? 1 : -1;
  const rank = Math.floor(n / 4) + 1;
  const anchor = s.civicCenter >= 0 ? s.civicCenter : s.outpost;
  const ci = anchor % GRID;
  const cj = (anchor / GRID) | 0;
  const lenC = 3200 / CELL_M;
  const offC = (side * rank * AVENUE_SPACING_M) / CELL_M / 2;
  const dx = Math.cos(along);
  const dz = Math.sin(along);
  const ti = Math.round(clamp(ci + dx * lenC - dz * offC, 0, GRID - 1));
  const tj = Math.round(clamp(cj + dz * lenC + dx * offC, 0, GRID - 1));
  const si = Math.round(clamp(ci - dx * lenC - dz * offC, 0, GRID - 1));
  const sj = Math.round(clamp(cj - dz * lenC + dx * offC, 0, GRID - 1));
  // An imposed avenue is drawn, not negotiated: a straight run along the plan's
  // axis, bridged where the water is in the way.
  const path = staircasePath(si, sj, ti, tj);
  if (path.length < 8) {
    s.avenuesLaid++;
    return;
  }
  for (const k of path) {
    if (s.landUse[k] === LandUse.Road) {
      if (s.roadClass[k] === RoadClass.Street) {
        const prev = s.roadClass[k];
        s.roadClass[k] = RoadClass.Arterial;
        s.roadCells[prev] = Math.max(0, s.roadCells[prev] - 1);
        s.roadCells[RoadClass.Arterial]++;
      }
    } else if (s.landUse[k] === LandUse.Rail) {
      /* the line stays; the avenue passes beside it */
    } else if (
      s.landUse[k] === LandUse.Empty ||
      s.landUse[k] === LandUse.Unbuildable ||
      s.landUse[k] === LandUse.Water // bridge
    ) {
      s.landUse[k] = LandUse.Road;
      s.roadClass[k] = RoadClass.Arterial;
      s.roadCells[RoadClass.Arterial]++;
      s.buildingId[k] = NO_BUILDING;
      s.roadCellList.push(k);
      markUrban(s, k);
    }
  }
  updateServiceFromPath(s, path);
  s.avenuesLaid++;
  s.accessDirty = true;
}

/** An 8-connected straight run between two cells: how a plan is drawn. */
function staircasePath(i0: number, j0: number, i1: number, j1: number): number[] {
  const path: number[] = [];
  let x = i0;
  let y = j0;
  const dx = Math.abs(i1 - i0);
  const dy = Math.abs(j1 - j0);
  const sx = i0 < i1 ? 1 : -1;
  const sy = j0 < j1 ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < GRID * 4; guard++) {
    path.push(idx(x, y));
    if (x === i1 && y === j1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return path;
}

/** Nearest cell to (i, j) that roads may reach: developable or already built. */
function pickCellNear(s: CityState, i: number, j: number, radius: number): number {
  for (let r = 0; r <= radius; r++) {
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const k = idx(ii, jj);
        if (s.landUse[k] !== LandUse.Water && (s.devMask[k] || s.urbanized[k])) return k;
      }
  }
  return -1;
}

/** A developable cell along a ray from `from`, used to send corridors outward. */
function pickBearingTarget(
  s: CityState,
  from: number,
  bearing: number,
  minM: number,
  maxM: number,
): number {
  const fi = from % GRID;
  const fj = (from / GRID) | 0;
  const dx = Math.cos(bearing);
  const dz = Math.sin(bearing);
  let best = -1;
  let bestScore = Infinity;
  for (let smp = 0; smp < 900; smp++) {
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] !== 1) continue;
    const vx = ((k % GRID) - fi) * CELL_M;
    const vz = (((k / GRID) | 0) - fj) * CELL_M;
    const d = Math.hypot(vx, vz);
    if (d < minM || d > maxM) continue;
    const cos = (vx * dx + vz * dz) / Math.max(1, d);
    if (cos < 0.9) continue;
    const score = d * (1.2 - cos);
    if (score < bestScore) {
      bestScore = score;
      best = k;
    }
  }
  return best;
}

function pickFarRoadCell(s: CityState, from: number, distM: number): number {
  const fi = from % GRID;
  const fj = (from / GRID) | 0;
  let best = -1;
  let bestScore = -Infinity;
  for (let smp = 0; smp < 800; smp++) {
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] !== 1) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    const d = Math.hypot((i - fi) * CELL_M, (j - fj) * CELL_M);
    if (d < distM) continue;
    const sc = d + s.terrain.amenity[k] * 500;
    if (sc > bestScore) {
      bestScore = sc;
      best = k;
    }
  }
  return best >= 0 ? best : from;
}

function pickIndustrialTarget(s: CityState): number {
  let best = -1;
  let bestScore = -Infinity;
  for (let smp = 0; smp < 600; smp++) {
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] !== 1) continue;
    if (s.terrain.waterDistC[k] <= 3 || s.terrain.slope[k] < 6) {
      const sc = s.terrain.slope[k] + s.terrain.waterDistC[k];
      if (sc > bestScore) {
        bestScore = sc;
        best = k;
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// prelude
// ---------------------------------------------------------------------------
function preludeYear(s: CityState, year: number): void {
  const harbor = s.terrain.harbor;
  if (!harbor) {
    s.status = "No harbor";
    s.complete = true;
    return;
  }
  if (year === 0) {
    // draw the first road along the prelude path
    for (const k of s.terrain.firstRoad) {
      const i = k % GRID;
      const j = (k / GRID) | 0;
      if (s.landUse[k] === LandUse.Water) continue;
      addRoadCell(s, i, j, RoadClass.Street);
    }
    updateServiceFromPath(s, Array.from(s.terrain.firstRoad));
    recomputeAccess(s);
    s.status = "Road";
    s.population = 0;
  } else if (year === 1) {
    // shed + 8 dwellings (capacity 36) + pier if working waterfront
    const out = s.outpost;
    const oi = out % GRID;
    const oj = (out / GRID) | 0;
    s.stage = Stage.Settlement;
    // shed
    if (parcelFree(s, oi, oj, 1, 1))
      addBuilding(s, oi, oj, 1, 1, LandUse.Industrial, 1, Archetype.Shed, 0, 12, false);
    // 8 dwellings of 1-2 floors, combined capacity 36 (mixed 1 & 2 floors)
    const cells = ringCells(oi, oj, 3);
    let dwellings = 0;
    let cap = 0;
    const hp = HOUSING[s.genesis.housing];
    const archMax = resolveGrammar(s.genesis.architecture, s.year).floorsMax;
    const cap12 = hp.housingFloorCap === "arch_max" ? archMax : hp.housingFloorCap;
    for (const k of cells) {
      if (dwellings >= 8 && cap >= 36) break;
      if (dwellings >= 10) break;
      const i = k % GRID;
      const j = (k / GRID) | 0;
      if (!parcelFree(s, i, j, 1, 1)) continue;
      // one floor each: the prelude is a row of cottages, not a block
      const floors = 1;
      const people = dwellingPeople(hp.coverage, 1, Math.min(floors, cap12), hp.m2PerPerson);
      const arch = Archetype.House;
      if (addBuilding(s, i, j, 1, 1, LandUse.Residential, Math.min(floors, cap12), arch, people, 0, false)) {
        dwellings++;
        cap += people;
      }
    }
    // pier if working waterfront
    const econ = s.genesis.economy;
    const wf = econ === "heavy_industry" || econ === "port_commerce" || s.genesis.transport === "freight";
    if (wf) addPier(s, harbor);
    // Population 36, bounded by the eight dwellings' capacity (the capacity
    // formula at cell granularity can exceed 36 for dense housing policies).
    s.population = Math.min(preludeCapacity(s), 36);
    s.status = "Outpost";
  } else if (year === 2) {
    // one branch road, six more dwellings, a general store with 8 jobs
    const out = s.outpost;
    const branchTarget = pickFarRoadCell(s, out, 300);
    connectToNetwork(s, branchTarget);
    const oi = out % GRID;
    const oj = (out / GRID) | 0;
    const hp = HOUSING[s.genesis.housing];
    const archMax = resolveGrammar(s.genesis.architecture, s.year).floorsMax;
    const cap12 = hp.housingFloorCap === "arch_max" ? archMax : hp.housingFloorCap;
    let added = 0;
    let cap2 = preludeCapacity(s);
    for (const k of ringCells(oi, oj, 5)) {
      if (added >= 6 && cap2 >= 80) break;
      if (added >= 12) break;
      const i = k % GRID;
      const j = (k / GRID) | 0;
      if (!parcelFree(s, i, j, 1, 1)) continue;
      const floors = added < 3 ? 2 : 1;
      const people = dwellingPeople(hp.coverage, 1, Math.min(floors, cap12), hp.m2PerPerson);
      if (addBuilding(s, i, j, 1, 1, LandUse.Residential, Math.min(floors, cap12), Archetype.House, people, 0, false)) {
        added++;
        cap2 += people;
      }
    }
    // general store
    const sc = nearestEmptyNear(s, out, 4);
    if (sc >= 0) {
      const i = sc % GRID;
      const j = (sc / GRID) | 0;
      addBuilding(s, i, j, 1, 1, LandUse.Retail, 1, Archetype.Store, 0, 8, false);
    }
    s.population = Math.min(preludeCapacity(s), 80); // 80, bounded by capacity
    s.status = "Settlement";
    // developmental nodes at the end of year 2
    placeNodes(s);
  }
}

function addPier(s: CityState, harbor: { i: number; j: number }): void {
  const oi = harbor.i;
  const oj = harbor.j;
  for (let r = 0; r < 4 && r < GRID; r++) {
    const i = oi - r;
    if (i < 0) break;
    const k = idx(i, oj);
    if (s.landUse[k] === LandUse.Water) {
      // pier cells over water: landUse stays water for render but we mark urbanized + building
      if (s.buildingCount < BUILDING_CAP) {
        const b = s.buildingCount++;
        const bt = s.buildings;
        bt.use[b] = LandUse.Civic;
        bt.cell[b] = k;
        bt.floors[b] = 1;
        bt.footprint[b] = 1;
        bt.floorArea[b] = 0.5 * CELL_AREA_M2;
        bt.value[b] = 10;
        bt.year[b] = 1;
        bt.archetype[b] = Archetype.Pier;
        bt.style[b] = styleIndex(s, 1, false);
        bt.glass[b] = 0.3;
        bt.metal[b] = 0.3;
        bt.rough[b] = 0.6;
        s.jobsCivic += 10;
        markUrban(s, k);
      }
      return;
    }
  }
}

function preludeCapacity(s: CityState): number {
  // sum of dwelling capacity currently built (used to keep prelude pop == capacity)
  let cap = 0;
  for (let b = 0; b < s.buildingCount; b++)
    if (s.buildings.use[b] === LandUse.Residential) cap += s.buildings.value[b];
  return cap;
}

function ringCells(i: number, j: number, radius: number): number[] {
  const out: number[] = [];
  for (let dj = -radius; dj <= radius; dj++)
    for (let di = -radius; di <= radius; di++) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      out.push(idx(ii, jj));
    }
  return out;
}

function nearestEmptyNear(s: CityState, center: number, radius: number): number {
  const ci = center % GRID;
  const cj = (center / GRID) | 0;
  for (let r = 1; r <= radius; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++) {
        const ii = ci + di;
        const jj = cj + dj;
        if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
        const k = idx(ii, jj);
        if (s.devMask[k] && s.landUse[k] === LandUse.Empty && s.buildingId[k] === NO_BUILDING) return k;
      }
  return -1;
}

function placeNodes(s: CityState): void {
  if (GOVERNMENT[s.genesis.government].leapfrog !== "three_nodes") {
    s.nodesPlaced = false;
    return;
  }
  const out = s.outpost;
  const oi = out % GRID;
  const oj = (out / GRID) | 0;
  const fromDist = (i: number, j: number) => Math.hypot((i - oi) * CELL_M, (j - oj) * CELL_M);
  // industry: best industrial cell >= 800 m from outpost
  let bi = -1,
    bj = -1,
    bs = -Infinity;
  let ci = -1,
    cj = -1,
    cs = -Infinity;
  let hi = -1,
    hj = -1,
    hs = -Infinity;
  for (let j = 0; j < GRID; j += 2)
    for (let i = 0; i < GRID; i += 2) {
      const k = idx(i, j);
      if (!s.devMask[k]) continue;
      const d = fromDist(i, j);
      if (d >= 800) {
        const iscore = industryScore(s, i, j);
        if (iscore > bs) {
          bs = iscore;
          bi = i;
          bj = j;
        }
      }
      if (d >= 400 && d <= 1200 && s.terrain.slope[k] < 6) {
        const am = s.terrain.amenity[k];
        if (am > cs) {
          cs = am;
          ci = i;
          cj = j;
        }
      }
    }
  for (let j = 0; j < GRID; j += 2)
    for (let i = 0; i < GRID; i += 2) {
      const k = idx(i, j);
      if (!s.devMask[k]) continue;
      if (bi < 0) continue;
      if (Math.hypot((i - bi) * CELL_M, (j - bj) * CELL_M) < 500) continue;
      const am = s.terrain.amenity[k];
      if (am > hs) {
        hs = am;
        hi = i;
        hj = j;
      }
    }
  s.nodeIndustry = bi >= 0 ? idx(bi, bj) : -1;
  s.nodeCivic = ci >= 0 ? idx(ci, cj) : -1;
  s.nodeHousing = hi >= 0 ? idx(hi, hj) : -1;
  s.nodesPlaced = true;
}

// greenbelt + hamlets triggers (called from step via samples)
function maybeTriggers(s: CityState): void {
  // greenbelt (municipal) first year pop >= 2500
  if (
    GOVERNMENT[s.genesis.government].greenbelt &&
    !s.greenbeltDrawn &&
    s.population >= GREENBELT_TRIGGER_POP
  ) {
    s.greenbeltDrawn = true;
    s.greenbeltActive = true;
    s.greenbeltCenter = s.civicCenter;
  }
  if (s.greenbeltActive && !s.greenbeltRelieved && interiorUrbanizedFrac(s) >= GREENBELT_RELIEF_URBAN) {
    s.greenbeltRelieved = true;
  }
  // localist hamlets
  if (GOVERNMENT[s.genesis.government].leapfrog === "hamlets") {
    while (
      s.hamletThresholdIdx < HAMLET_POP_THRESHOLDS.length &&
      s.population >= HAMLET_POP_THRESHOLDS[s.hamletThresholdIdx]
    ) {
      s.hamletThresholdIdx++;
      const c = pickHamletCenter(s);
      if (c >= 0) {
        s.hamletCenters.push(c);
        seedHamletCore(s, c);
      }
    }
  }
}

// A localist hamlet is a center, not a camp: a green, a shop, and a couple of
// houses arrive with it, so the patchwork really is polycentric.
function seedHamletCore(s: CityState, center: number): void {
  const ci = center % GRID;
  const cj = (center / GRID) | 0;
  let placed = 0;
  for (let dj = -1; dj <= 1 && placed < 6; dj++) {
    for (let di = -1; di <= 1 && placed < 6; di++) {
      const i = ci + di;
      const j = cj + dj;
      if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
      const k = idx(i, j);
      if (!s.devMask[k] || s.landUse[k] !== LandUse.Empty || s.buildingId[k] !== NO_BUILDING) continue;
      if (placed === 0) {
        s.landUse[k] = LandUse.Park; // the green
        markUrban(s, k);
        addDistrict(s, i, j, LandUse.Park);
        s.parkCells++;
      } else if (placed < 6) {
        const jobs = 6;
        addBuilding(s, i, j, 1, 1, LandUse.Retail, 1, Archetype.Store, 0, jobs, false);
      } else {
        const hp = HOUSING[s.genesis.housing];
        const people = dwellingPeople(hp.coverage, 1, 1, hp.m2PerPerson);
        addBuilding(s, i, j, 1, 1, LandUse.Residential, 1, Archetype.House, people, 0, false);
      }
      placed++;
    }
  }
  const target = center;
  if (!isRoadConnected(s, target)) connectToNetwork(s, target);
}

function interiorUrbanizedFrac(s: CityState): number {
  const ci = s.greenbeltCenter % GRID;
  const cj = (s.greenbeltCenter / GRID) | 0;
  let total = 0;
  let urb = 0;
  const R = s.greenbeltRadiusCells;
  for (let dj = -R; dj <= R; dj++)
    for (let di = -R; di <= R; di++) {
      if (di * di + dj * dj > R * R) continue;
      const ii = ci + di;
      const jj = cj + dj;
      if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID) continue;
      const k = idx(ii, jj);
      if (!s.devMask[k]) continue;
      total++;
      if (s.urbanized[k]) urb++;
    }
  return total > 0 ? urb / total : 0;
}

function pickHamletCenter(s: CityState): number {
  let best = -1;
  let bestScore = -Infinity;
  for (let smp = 0; smp < 800; smp++) {
    const k = Math.floor(s.rng() * N);
    if (s.devMask[k] !== 1 || s.landUse[k] !== LandUse.Empty) continue;
    const i = k % GRID;
    const j = (k / GRID) | 0;
    let ok = true;
    for (const c of s.hamletCenters) {
      const ci = c % GRID;
      const cj = (c / GRID) | 0;
      if (Math.hypot((i - ci) * CELL_M, (j - cj) * CELL_M) < HAMLET_MIN_FROM_CENTERS_M) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const sc = s.terrain.amenity[k];
    if (sc > bestScore) {
      bestScore = sc;
      best = k;
    }
  }
  return best;
}

function pushSample(s: CityState): void {
  maybeTriggers(s);
  s.samples.push({
    year: s.year,
    population: s.population,
    jobsIndustry: s.jobsIndustry,
    jobsOffice: s.jobsOffice,
    jobsRetail: s.jobsRetail,
    jobsCivic: s.jobsCivic,
    urbanizedFraction: s.terrain.devCount > 0 ? s.urbanizedCount / s.terrain.devCount : 0,
    kmStreet: (s.roadCells[RoadClass.Street] * CELL_M) / 1000,
    kmArterial: (s.roadCells[RoadClass.Arterial] * CELL_M) / 1000,
    kmHighway: (s.roadCells[RoadClass.Highway] * CELL_M) / 1000,
    kmPassengerRail: (s.railCells[RailClass.Passenger] * CELL_M) / 1000,
    kmFreightRail: (s.railCells[RailClass.Freight] * CELL_M) / 1000,
  });
}

// run helper (used by tests and instruments)
export function runCity(s: CityState, maxYears = YEAR_CAP + 5): void {
  let guard = 0;
  while (!s.complete && s.year < maxYears && guard++ < maxYears + 5) step(s);
  if (!s.complete && s.year >= YEAR_CAP) {
    s.complete = true;
    s.status = "Horizon reached";
  }
}
