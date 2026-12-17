// Normative values from PROMPT.md. Change both together, and write the reason in docs/JOURNAL.md.
//
// Every number the spec locks lives here so that PROMPT.md and code can be kept
// in step. Terrain *shape* parameters (noise amplitudes, frequencies, mask
// placement) are implementation detail and live in terrain.ts, not here.

import type {
  Economy,
  Government,
  Architecture,
  Transport,
  Housing,
} from "./types";

/** lerp(a,b,t) = a + (b-a)*t. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---------------------------------------------------------------------------
// Coordinate system and scale (see also types.ts grid constants)
// ---------------------------------------------------------------------------
export const CELL_AREA_M2 = 32 * 32; // 1024

// ---------------------------------------------------------------------------
// Completion and land budget
// ---------------------------------------------------------------------------
export const COMPLETE_FRACTION = 0.8;
export const YEAR_CAP = 160;

export const STAGE_MULTIPLIER = [1.4, 1.6, 2.2, 2.8] as const; // settlement..metropolis
export const MIN_CELLS_A = 18;
export const MIN_CELLS_B = 92;
export const MAX_CELLS_A = 80;
export const MAX_CELLS_B = 280;
export const MIN_JOBS_PER_BUILDING = 2; // do not site a workplace for a single job

// ---------------------------------------------------------------------------
// Terrain thresholds (validity, developable, derived fields)
// ---------------------------------------------------------------------------
export const DEV_ELEV_MIN = 2;
export const DEV_ELEV_MAX = 280;
export const DEV_SLOPE_MAX = 12; // degrees
export const DEV_SLOPE_HIGH_ELEV = 180; // above this, slope limit tightens
export const DEV_SLOPE_HIGH_MAX = 8;

export const SNOW_LINE = 1300;
export const MIN_PEAK = 1500;

export const FLOOD_FULL = 4; // risk 1 at or below
export const FLOOD_NONE = 8; // risk 0 by
export const AMENITY_VIEW_WATER_LO = 15;
export const AMENITY_VIEW_WATER_HI = 80;
export const AMENITY_OUTLOOK_LO = 80;
export const AMENITY_OUTLOOK_HI = 200;

export const VALID_DEV_PCT_N0 = 0.12; // of land cells developable at nature 0
export const VALID_DEV_PCT_N100 = 0.06; // remain developable at nature 100
export const VALID_MIN_COMPONENT = 1500; // contiguous developable at nature 0

export const HARBOR_REACH_M = 1500;
export const HARBOR_PREF_LO = 4;
export const HARBOR_PREF_HI = 20;

export const ROAD_MIN_M = 700;
export const ROAD_MAX_M = 1000;
export const ROAD_PREFER_SLOPE_LO = 1; // percent
export const ROAD_PREFER_SLOPE_HI = 4;
export const ROAD_REFUSE_SLOPE = 8; // percent
export const AXIS_QUANTUM_DEG = 5;

export const TERRACE_LO = 2;
export const TERRACE_HI = 15;
export const ISLAND_MAX_H = 30;
export const BAY_DEPTH_TARGET = 40;

// ---------------------------------------------------------------------------
// Nature protection
// ---------------------------------------------------------------------------
export const SHORE_BUFFER_CELLS = 6; // at nature 100
export const RIPARIAN_BUFFER_CELLS = 4; // at nature 100
export const WEDGE_BUFFER_CELLS = 10; // at nature 100
export const PARK_RESERVE_FRACTION = 0.08; // * nature/100 * developableCount
export const LF_BUILD_ON_PROTECTED = 0.45; // laissez-faire may build on this share

// ---------------------------------------------------------------------------
// Government
// ---------------------------------------------------------------------------
export type GovProfile = {
  gridBias: number;
  industryBuffer: number; // cells
  contiguity: number;
  leapfrog: "no" | "three_nodes" | "hamlets";
  greenbelt: boolean;
  coreFarBias: number;
  honorNature: number;
};

export const GOVERNMENT: Record<Government, GovProfile> = {
  laissez_faire: {
    gridBias: 0.15,
    industryBuffer: 0,
    contiguity: 0.45,
    leapfrog: "no",
    greenbelt: false,
    coreFarBias: 1.0,
    honorNature: 0.55,
  },
  municipal: {
    gridBias: 0.75,
    industryBuffer: 2,
    contiguity: 0.85,
    leapfrog: "no",
    greenbelt: true,
    coreFarBias: 1.4,
    honorNature: 1,
  },
  developmental: {
    gridBias: 0.85,
    industryBuffer: 2,
    contiguity: 0.55,
    leapfrog: "three_nodes",
    greenbelt: false,
    coreFarBias: 1.8,
    honorNature: 0.85,
  },
  localist: {
    gridBias: 0.3,
    industryBuffer: 1,
    contiguity: 0.7,
    leapfrog: "hamlets",
    greenbelt: false,
    coreFarBias: 0.8,
    honorNature: 1,
  },
};

/** Road-step cost multipliers for gridBias. */
export function gridAlignedCost(gridBias: number): number {
  return 1 - 0.75 * gridBias;
}
export function gridOffCost(gridBias: number): number {
  return 1 + gridBias;
}

// Greenbelt (municipal).
export const GREENBELT_TRIGGER_POP = 2500;
export const GREENBELT_RADIUS_M = 1600;
export const GREENBELT_SCORE_DIVISOR = 3;
export const GREENBELT_RELIEF_URBAN = 0.7;

// Developmental nodes (placed end of year 2).
export const NODE_INDUSTRY_MIN_FROM_OUTPOST_M = 800;
export const NODE_CIVIC_MIN_FROM_OUTPOST_M = 400;
export const NODE_CIVIC_MAX_FROM_OUTPOST_M = 1200;
export const NODE_HOUSING_MIN_FROM_INDUSTRY_M = 500;

// Localist hamlets.
export const HAMLET_POP_THRESHOLDS = [4000, 10000, 20000, 40000, 80000];
export const HAMLET_MIN_FROM_CENTERS_M = 700;

// ---------------------------------------------------------------------------
// Economy
// ---------------------------------------------------------------------------
export type EconProfile = {
  industry: number;
  office: number;
  retail: number;
  civic: number;
  amenityWeight: number;
  pollution: number;
};

export const ECONOMY: Record<Economy, EconProfile> = {
  heavy_industry: {
    industry: 0.4,
    office: 0.16,
    retail: 0.24,
    civic: 0.2,
    amenityWeight: 0.35,
    pollution: 1.0,
  },
  port_commerce: {
    industry: 0.3,
    office: 0.28,
    retail: 0.24,
    civic: 0.18,
    amenityWeight: 0.5,
    pollution: 0.65,
  },
  knowledge: {
    industry: 0.08,
    office: 0.5,
    retail: 0.24,
    civic: 0.18,
    amenityWeight: 0.95,
    pollution: 0.15,
  },
  tourism: {
    industry: 0.1,
    office: 0.16,
    retail: 0.48,
    civic: 0.26,
    amenityWeight: 1.0,
    pollution: 0.2,
  },
  balanced: {
    industry: 0.22,
    office: 0.3,
    retail: 0.28,
    civic: 0.2,
    amenityWeight: 0.65,
    pollution: 0.45,
  },
};

// Basic-job siting shares (of that sector's wanted jobs), sited before the rest.
// heavy/port: all industry; port also 0.20 of office (trading houses).
// knowledge: all industry + 0.40 of office (anchors).
// tourism: all industry + 0.25 of retail (inns/piers).
// balanced: all industry.
export const BASIC_OFFICE_SHARE: Record<Economy, number> = {
  heavy_industry: 0,
  port_commerce: 0.2,
  knowledge: 0.4,
  tourism: 0,
  balanced: 0,
};
export const BASIC_RETAIL_SHARE: Record<Economy, number> = {
  heavy_industry: 0,
  port_commerce: 0,
  knowledge: 0,
  tourism: 0.25,
  balanced: 0,
};

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------
export type TransportProfile = {
  allowsHighway: boolean; // "after the gate"
  passengerRail: boolean;
  serviceRadiusM: number;
  preferredBlockM: number;
};

export const TRANSPORT: Record<Transport, TransportProfile> = {
  automobile: {
    allowsHighway: true,
    passengerRail: false,
    serviceRadiusM: 280,
    preferredBlockM: 96,
  },
  transit: {
    allowsHighway: false,
    passengerRail: true,
    serviceRadiusM: 160,
    preferredBlockM: 64,
  },
  walkable: {
    allowsHighway: false,
    passengerRail: false,
    serviceRadiusM: 120,
    preferredBlockM: 48,
  },
  freight: {
    allowsHighway: true,
    passengerRail: false,
    serviceRadiusM: 240,
    preferredBlockM: 80,
  },
};

export const HIGHWAY_GATE_POP = 2500;
export const HIGHWAY_GATE_YEAR = 15;
export const HIGHWAY_MAX_CORRIDORS = 5; // spokes laid one per year after the gate
export const AVENUE_SPACING_M = 900; // imposed axial avenues (high gridBias)
export const AVENUE_EVERY_YEARS = 7;
export const AVENUE_MAX = 8;
export const STATION_SPACING_M = 700;
export const STATION_BONUS_RADIUS_M = 350;
export const STATION_BONUS = 0.45;

/** Freight rail exists for freight transport, or heavy/port economies. */
export function wantsFreightRail(t: Transport, e: Economy): boolean {
  return t === "freight" || e === "heavy_industry" || e === "port_commerce";
}
export function wantsPassengerRail(t: Transport): boolean {
  return t === "transit";
}

// ---------------------------------------------------------------------------
// Housing
// ---------------------------------------------------------------------------
export type HousingProfile = {
  coverage: number;
  m2PerPerson: number;
  housingFloorCap: number | "arch_max";
  yards: boolean;
  parks: "rare" | "few" | "small" | "one_per_8";
};

export const HOUSING: Record<Housing, HousingProfile> = {
  market_sprawl: {
    coverage: 0.34,
    m2PerPerson: 70,
    housingFloorCap: 3,
    yards: true,
    parks: "rare",
  },
  mixed: {
    coverage: 0.48,
    m2PerPerson: 42,
    housingFloorCap: "arch_max",
    yards: false,
    parks: "few",
  },
  social_dense: {
    coverage: 0.42,
    m2PerPerson: 34,
    housingFloorCap: "arch_max",
    yards: false,
    parks: "small",
  },
  garden: {
    coverage: 0.28,
    m2PerPerson: 75,
    housingFloorCap: 2,
    yards: true,
    parks: "one_per_8",
  },
};

// Workplaces: coverage and floor area per job.
export const WORKPLACE: Record<
  "industry" | "office" | "retail",
  { coverage: number; m2PerJob: number }
> = {
  industry: { coverage: 0.55, m2PerJob: 45 },
  office: { coverage: 0.45, m2PerJob: 28 },
  retail: { coverage: 0.5, m2PerJob: 36 },
};

export const LABOR_FRACTION = 0.5; // labor force = 0.50 * population
export const JOB_TARGET_FRACTION = 0.95; // keep jobs near 0.95 * labor
export const DEMAND_JOBS_FRACTION = 0.475; // jobs wanted = 0.475 * target population
export const POP_SLACK = 1.02; // population capped by housing capacity * (1 + 2%)

// people = coverage * 1024 * footprintCells * floors / m2PerPerson, floored, min 1.
export function dwellingPeople(
  coverage: number,
  footprintCells: number,
  floors: number,
  m2PerPerson: number,
): number {
  return Math.max(1, Math.floor((coverage * CELL_AREA_M2 * footprintCells * floors) / m2PerPerson));
}
export function workplaceJobs(
  coverage: number,
  footprintCells: number,
  floors: number,
  m2PerJob: number,
): number {
  return Math.max(1, Math.floor((coverage * CELL_AREA_M2 * footprintCells * floors) / m2PerJob));
}

// ---------------------------------------------------------------------------
// Architecture
// ---------------------------------------------------------------------------
export type ArchProfile = {
  floorsMin: number;
  floorsMax: number;
  roof: "flat" | "pitch" | "setback";
  glass: number;
  metal: number;
  roughness: number;
  footprint: "compact" | "row" | "block" | "small" | "axial";
};

export const ARCHITECTURE: Record<Architecture, ArchProfile> = {
  curtain_wall: {
    floorsMin: 4,
    floorsMax: 55,
    roof: "flat",
    glass: 0.9,
    metal: 0.85,
    roughness: 0.12,
    footprint: "compact",
  },
  masonry: {
    floorsMin: 2,
    floorsMax: 8,
    roof: "pitch",
    glass: 0.25,
    metal: 0.05,
    roughness: 0.75,
    footprint: "row",
  },
  brutalist: {
    floorsMin: 3,
    floorsMax: 16,
    roof: "flat",
    glass: 0.35,
    metal: 0.1,
    roughness: 0.9,
    footprint: "block",
  },
  timber: {
    floorsMin: 1,
    floorsMax: 4,
    roof: "pitch",
    glass: 0.3,
    metal: 0.02,
    roughness: 0.7,
    footprint: "small",
  },
  monumental: {
    floorsMin: 4,
    floorsMax: 40,
    roof: "setback",
    glass: 0.55,
    metal: 0.45,
    roughness: 0.35,
    footprint: "axial",
  },
  eclectic: {
    floorsMin: 2,
    floorsMax: 55,
    roof: "flat",
    glass: 0.9,
    metal: 0.85,
    roughness: 0.12,
    footprint: "compact",
  },
};

/** Eclectic era by the year a building is placed. */
export function eclecticEra(year: number): "masonry" | "brutalist" | "curtain_wall" {
  if (year <= 39) return "masonry";
  if (year <= 89) return "brutalist";
  return "curtain_wall";
}

/** Resolve the effective grammar (floors/materials/roof) for a building year. */
export function resolveGrammar(
  architecture: Architecture,
  year: number,
): ArchProfile {
  if (architecture === "eclectic") return ARCHITECTURE[eclecticEra(year)];
  return ARCHITECTURE[architecture];
}

export const TOWER_FLOORS = 8; // over this is a tower (waits for City stage, top decile)
export const CURTAIN_WALL_FLOORS = 10; // over this, force glass & metal curtain wall
export const HARD_MAX = { brutalist: 16, masonry: 8, timber: 4 } as const;

// ---------------------------------------------------------------------------
// Civic services
// ---------------------------------------------------------------------------
export type ServiceKind = "school" | "clinic" | "fire" | "police" | "hospital";
export type ServiceProfile = {
  firstPop: number;
  jobs: number;
  perPop?: number; // schools: another per 4000
  coverageM?: number; // fire/police re-trigger distance
  secondPop?: number; // hospital second
};

export const SERVICES: Record<ServiceKind, ServiceProfile> = {
  school: { firstPop: 800, jobs: 40, perPop: 4000 },
  clinic: { firstPop: 1500, jobs: 25 },
  fire: { firstPop: 2000, jobs: 20, coverageM: 1400 },
  police: { firstPop: 4000, jobs: 30, coverageM: 1800 },
  hospital: { firstPop: 18000, jobs: 400, secondPop: 120000 },
};

// ---------------------------------------------------------------------------
// Scores (all weights normative)
// ---------------------------------------------------------------------------
export const RES_W = {
  amenity: 0.4,
  street: 0.28,
  pollution: 0.3,
  flood: 0.22,
};
export const IND_W = {
  water: 0.35,
  highway: 0.25,
  rail: 0.2,
  largeParcel: 0.2,
  agglomeration: 0.3,
  slope: 0.4,
};
export const OFFICE_W = {
  cbd: 0.5,
  agglomeration: 0.3,
  amenity: 0.2,
  pollution: 0.3,
};
export const RETAIL_W = {
  housing: 0.4,
  frontage: 0.3,
  cbd: 0.2,
  agglomeration: 0.1,
};
export const CONTIG_NEAR = 1; // 8-neighbor urbanized
export const CONTIG_MID = 0.35; // within 3
export const CONTIG_FAR = 0.05; // otherwise
export const SHARED_EDGE_CONFLICT = 0.6; // conflict when buffer 0, shared edge
export const IND_CONFLICT_FALL_OFF = 2; // falls off over 2x buffer distance
export const GREENBELT_DIVISOR = 3;

// Heavy/port siting hard requirements.
export const HEAVY_MIN_SLOPE_DEG = 5;
export const HEAVY_NEED_WITHIN_CELLS = 2;

// ---------------------------------------------------------------------------
// Model dynamics
// ---------------------------------------------------------------------------
export const GROWTH_BASE = 0.012;
export const GROWTH_RANGE = 0.05;
export function growthRate(growth: number): number {
  return GROWTH_BASE + GROWTH_RANGE * (growth / 100);
}
export const BASIC_SIT_SHORTFALL = 0.7; // if < 70% basic sited last year, halve rate

export const STAGE_POP = { settlement: 0, town: 2500, city: 20000, metropolis: 100000 };

// Candidate sampling budget.
export const CANDIDATE_VACANT_SAMPLE = 2000;
export const CANDIDATE_FRONTIER_CAP = 5000;
export const CANDIDATE_TOP_PER_USE = 64;

// ---------------------------------------------------------------------------
// Forecast (estimate only; does not run the spatial model)
// ---------------------------------------------------------------------------
export const FORECAST_RESIDENTIAL_SHARE: Record<Economy, number> = {
  heavy_industry: 0.45,
  port_commerce: 0.48,
  knowledge: 0.42,
  tourism: 0.5,
  balanced: 0.48,
};
export const FORECAST_PEOPLE_PER_HA: Record<Housing, number> = {
  garden: 40,
  market_sprawl: 55,
  mixed: 120,
  social_dense: 220,
};
export const FORECAST_HEIGHT_FACTOR: Record<Architecture, number> = {
  timber: 0.7,
  masonry: 0.9,
  brutalist: 1.1,
  eclectic: 1.15,
  monumental: 1.3,
  curtain_wall: 1.6,
};
export const FORECAST_BAND = 0.25; // ±25%

export function urbanHectares(developableCells: number): number {
  return (developableCells * COMPLETE_FRACTION * CELL_AREA_M2) / 10000;
}

// Intended-form sentences, normative text.
export const FORM_SENTENCES = {
  laissez_faire_automobile: "A loose city, strung along highways.",
  municipal: "A gridded city that fills its belt, then steps past it.",
  developmental: "Districts and corridors laid down ahead of the people.",
  localist: "Several small centers, none of them tall for long.",
  transit: "Rail gathers the density.",
  natureHigh: "A wide countryside stays empty.",
  natureLow: "The shore is mostly put to work.",
};
