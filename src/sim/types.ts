// Urbsetrus — shared types and grid constants.
// This file is the contract between the simulation, the renderer, and the UI.
// It imports nothing: no three, no DOM, no runtime dependency of any kind.

/** The map is 8192 m on a side, 0..8192 on X and Z. */
export const MAP_METERS = 8192;
/** Simulation grid is 256 x 256 cells, 32 m on a side. */
export const GRID = 256;
export const CELL_M = 32;
/** Heightmap is 1025 x 1025 samples. */
export const HEIGHTMAP = 1025;
/** Building table is pre-sized and addressed by a uint16 id. 65535 means none. */
export const NO_BUILDING = 65535;
export const BUILDING_CAP = NO_BUILDING; // 65535 entries addressable 0..65534

/**
 * Land-use values, packed into Uint8Array cells.
 * Order is stable; the renderer and hash depend on it.
 */
export const LandUse = {
  Empty: 0,
  Protected: 1,
  Water: 2,
  Unbuildable: 3,
  Road: 4,
  Rail: 5,
  Yard: 6,
  Park: 7,
  Residential: 8,
  Industrial: 9,
  Office: 10,
  Retail: 11,
  Civic: 12,
} as const;
export type LandUseValue = (typeof LandUse)[keyof typeof LandUse];

/** Road class per road cell. */
export const RoadClass = {
  None: 0,
  Street: 1,
  Arterial: 2,
  Highway: 3,
} as const;
export type RoadClassValue = (typeof RoadClass)[keyof typeof RoadClass];

/** Rail class per rail cell. */
export const RailClass = {
  None: 0,
  Passenger: 1,
  Freight: 2,
} as const;
export type RailClassValue = (typeof RailClass)[keyof typeof RailClass];

/** Building archetypes drive geometry buckets and civic silhouettes. */
export const Archetype = {
  Tower: 0,
  Slab: 1,
  Row: 2,
  Warehouse: 3,
  House: 4,
  CivicSchool: 5,
  CivicClinic: 6,
  CivicFire: 7,
  CivicPolice: 8,
  CivicHospital: 9,
  Pier: 10,
  Shed: 11,
  Store: 12,
} as const;
export type ArchetypeValue = (typeof Archetype)[keyof typeof Archetype];

/** City stage, from population. */
export const Stage = {
  Settlement: 0,
  Town: 1,
  City: 2,
  Metropolis: 3,
} as const;
export type StageValue = (typeof Stage)[keyof typeof Stage];

export type Economy =
  | "heavy_industry"
  | "port_commerce"
  | "knowledge"
  | "tourism"
  | "balanced";
export type Government =
  | "laissez_faire"
  | "municipal"
  | "developmental"
  | "localist";
export type Architecture =
  | "curtain_wall"
  | "masonry"
  | "brutalist"
  | "timber"
  | "monumental"
  | "eclectic";
export type Transport = "automobile" | "transit" | "walkable" | "freight";
export type Housing = "market_sprawl" | "mixed" | "social_dense" | "garden";

export type Genesis = {
  v: 1;
  seed: number; // uint32
  growth: number; // 0..100
  economy: Economy;
  government: Government;
  architecture: Architecture;
  nature: number; // 0..100
  transport: Transport;
  housing: Housing;
};

/** A single annual sample appended each year. */
export type AnnualSample = {
  year: number;
  population: number;
  jobsIndustry: number;
  jobsOffice: number;
  jobsRetail: number;
  jobsCivic: number;
  urbanizedFraction: number;
  kmStreet: number;
  kmArterial: number;
  kmHighway: number;
  kmPassengerRail: number;
  kmFreightRail: number;
};

export const ECONOMIES: Economy[] = [
  "heavy_industry",
  "port_commerce",
  "knowledge",
  "tourism",
  "balanced",
];
export const GOVERNMENTS: Government[] = [
  "laissez_faire",
  "municipal",
  "developmental",
  "localist",
];
export const ARCHITECTURES: Architecture[] = [
  "curtain_wall",
  "masonry",
  "brutalist",
  "timber",
  "monumental",
  "eclectic",
];
export const TRANSPORTS: Transport[] = [
  "automobile",
  "transit",
  "walkable",
  "freight",
];
export const HOUSINGS: Housing[] = [
  "market_sprawl",
  "mixed",
  "social_dense",
  "garden",
];
