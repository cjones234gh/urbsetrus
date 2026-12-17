import { describe, expect, it } from "vitest";
import { create, runCity, step, type CityState } from "../../src/sim/model";
import { computeMetrics, type Metrics } from "../../src/sim/metrics";
import { forecast } from "../../src/sim/forecast";
import { hashCity } from "../../src/sim/hash";
import { PRESETS, presetById, DEFAULT_GENESIS } from "../../src/sim/presets";
import { terrainSummary } from "../../src/sim/terrain";
import { eclecticEra, TOWER_FLOORS, LABOR_FRACTION, FORM_SENTENCES } from "../../src/sim/coefficients";
import type { Genesis } from "../../src/sim/types";
import { LandUse } from "../../src/sim/types";

// The relational tests need one map where the prelude can actually happen: the
// smallest seed 1..30 whose terrain is valid.
function pickTestSeed(): number {
  for (let seed = 1; seed <= 30; seed++) {
    if (create({ ...DEFAULT_GENESIS, seed }).terrain.valid) return seed;
  }
  throw new Error("no valid seed found among 1..30");
}
const SEED = pickTestSeed();

function presetGenesis(id: string, seed = SEED): Genesis {
  const p = presetById(id);
  if (!p) throw new Error(`unknown preset ${id}`);
  return { ...p.genesis, seed };
}

type Run = { state: CityState; metrics: Metrics };
const runCache = new Map<string, Run>();
function presetRun(id: string, seed = SEED): Run {
  const key = `${id}@${seed}`;
  const hit = runCache.get(key);
  if (hit) return hit;
  const state = create(presetGenesis(id, seed));
  runCity(state);
  const run: Run = { state, metrics: computeMetrics(state) };
  runCache.set(key, run);
  return run;
}

function industryJobShare(m: Metrics): number {
  return m.totalJobs > 0 ? m.jobsIndustry / m.totalJobs : 0;
}

describe("determinism", () => {
  it("the same genesis run twice hashes equal, each full run under a second", () => {
    const g = presetGenesis("glass");
    const t0 = performance.now();
    const a = create(g);
    runCity(a);
    const t1 = performance.now();
    const b = create(g);
    runCity(b);
    const t2 = performance.now();

    expect(hashCity(a)).toBe(hashCity(b));
    expect(a.population).toBe(b.population);
    expect(a.buildingCount).toBe(b.buildingCount);
    expect(a.samples.length).toBe(b.samples.length);
    expect(t1 - t0).toBeLessThan(1000);
    expect(t2 - t1).toBeLessThan(1000);
  });

  it("changing the seed changes the city hash", () => {
    const a = presetRun("glass", SEED).state;
    const b = create(presetGenesis("glass", SEED + 77));
    runCity(b);
    expect(hashCity(a)).not.toBe(hashCity(b));
  });
});

describe("completion and scale", () => {
  for (const p of PRESETS) {
    it(`${p.label} fills its land course inside the horizon`, () => {
      const { state, metrics } = presetRun(p.id);
      expect(state.complete).toBe(true);
      expect(state.year).toBeLessThan(160);
      expect(state.urbanizedCount / state.terrain.devCount).toBeGreaterThanOrEqual(0.8);
      expect(metrics.population).toBeGreaterThan(8000);
      expect(metrics.population).toBeLessThan(2_000_000);
    });
  }
});

describe("employment", () => {
  for (const p of PRESETS) {
    it(`${p.label} ends with jobs between 0.70 and 1.15 times the labor force`, () => {
      const m = presetRun(p.id).metrics;
      const rate = m.totalJobs / (LABOR_FRACTION * m.population);
      expect(rate).toBeGreaterThanOrEqual(0.7);
      expect(rate).toBeLessThanOrEqual(1.15);
    });
  }
});

describe("economies leave different signatures", () => {
  it("Forge's industry job share exceeds Glass's by at least 0.10", () => {
    const f = industryJobShare(presetRun("forge").metrics);
    const g = industryJobShare(presetRun("glass").metrics);
    expect(f - g).toBeGreaterThanOrEqual(0.1);
  });

  it("highways exist exactly where the transport policy allows them", () => {
    expect(presetRun("forge").metrics.kmHighway).toBeGreaterThan(0);
    expect(presetRun("beltway").metrics.kmHighway).toBeGreaterThan(0);
    expect(presetRun("glass").metrics.kmHighway).toBe(0);
    expect(presetRun("garden").metrics.kmHighway).toBe(0);
  });

  it("rail follows policy: Garden none, Glass passenger only, Beltway freight only", () => {
    const garden = presetRun("garden").metrics;
    expect(garden.kmPassengerRail).toBe(0);
    expect(garden.kmFreightRail).toBe(0);
    const glass = presetRun("glass").metrics;
    expect(glass.kmPassengerRail).toBeGreaterThan(0);
    expect(glass.kmFreightRail).toBe(0);
    const belt = presetRun("beltway").metrics;
    expect(belt.kmFreightRail).toBeGreaterThan(0);
    expect(belt.kmPassengerRail).toBe(0);
  });
});

describe("massing follows housing and architecture", () => {
  it("Garden is lower than Glass, and Garden never rises past four floors", () => {
    const g = presetRun("garden").metrics;
    const gl = presetRun("glass").metrics;
    expect(g.meanHousingFloors).toBeLessThan(gl.meanHousingFloors);
    expect(gl.maxFloors).toBeGreaterThan(g.maxFloors);
    expect(g.maxFloors).toBeLessThanOrEqual(4);
  });

  it("nature protects Garden and not Beltway", () => {
    expect(presetRun("garden").metrics.protectedFraction).toBeGreaterThan(
      presetRun("beltway").metrics.protectedFraction,
    );
  });

  it("Capital's streets follow its axis better than Forge's", () => {
    expect(presetRun("capital").metrics.gridAlignment).toBeGreaterThan(
      presetRun("forge").metrics.gridAlignment,
    );
  });

  it("Garden has more centers than Capital", () => {
    expect(presetRun("garden").metrics.nucleiCount).toBeGreaterThan(
      presetRun("capital").metrics.nucleiCount,
    );
  });

  it("Beltway's eclectic skyline holds both a masonry and a curtain-wall era", () => {
    const { state } = presetRun("beltway");
    expect(state.year).toBeGreaterThan(90);
    let masonry = 0;
    let curtain = 0;
    for (let b = 0; b < state.buildingCount; b++) {
      const era = eclecticEra(state.buildings.year[b]);
      if (era === "masonry") masonry++;
      if (era === "curtain_wall") curtain++;
    }
    expect(masonry).toBeGreaterThan(0);
    expect(curtain).toBeGreaterThan(0);
  });
});

describe("the gates hold early", () => {
  it("no preset has highway kilometers at the year-10 snapshot", () => {
    for (const p of PRESETS) {
      const s = create(presetGenesis(p.id));
      while (s.year < 10 && !s.complete) step(s);
      const m = computeMetrics(s);
      expect(m.kmHighway, `${p.id} highway km at year 10`).toBe(0);
    }
  });

  it("the year-1 snapshot is a small outpost, not a town", () => {
    for (const p of PRESETS) {
      const s = create(presetGenesis(p.id));
      step(s);
      step(s);
      expect(s.year).toBe(1);
      expect(s.buildingCount).toBeLessThan(30);
      let dwellings = 0;
      for (let b = 0; b < s.buildingCount; b++) {
        if (s.buildings.use[b] === LandUse.Residential) dwellings++;
        expect(s.buildings.floors[b]).toBeLessThanOrEqual(TOWER_FLOORS);
      }
      expect(dwellings).toBeGreaterThan(0);
    }
  });
});

describe("policy results survive a different map", () => {
  it("a walkable preset still has no highways on another valid seed", () => {
    let alt = -1;
    for (let seed = SEED + 1; seed < SEED + 30; seed++) {
      if (create({ ...DEFAULT_GENESIS, seed }).terrain.valid) {
        alt = seed;
        break;
      }
    }
    expect(alt).toBeGreaterThan(0);
    const garden = presetRun("garden", alt).metrics;
    expect(garden.kmHighway).toBe(0);
    const forge = presetRun("forge", alt).metrics;
    expect(forge.kmHighway).toBeGreaterThan(0);
  });
});

describe("the forecast", () => {
  for (const p of PRESETS) {
    it(`${p.label}: the estimate uses the real map and states its band`, () => {
      const g = presetGenesis(p.id);
      const fresh = create(g);
      const fc = forecast(g, terrainSummary(fresh.terrain));
      const summary = terrainSummary(fresh.terrain);
      expect(fc.population).toBeGreaterThan(0);
      // urbanHa = developableCells * 0.80 * (32*32) / 10000
      expect(fc.urbanHa).toBeCloseTo((summary.devCount * 0.8 * 1024) / 10000, 6);
      expect(fc.bandLow).toBe(Math.round(fc.population * 0.75));
      expect(fc.bandHigh).toBe(Math.round(fc.population * 1.25));
      expect(fc.protectedShare).toBe(terrainSummary(fresh.terrain).protectedShare);
      // mode expectations follow the controls, never the map
      const allowsHighway = p.genesis.transport === "automobile" || p.genesis.transport === "freight";
      expect(fc.expectsHighway).toBe(allowsHighway && p.genesis.government !== "localist");
      expect(fc.expectsPassengerRail).toBe(p.genesis.transport === "transit");
      expect(fc.expectsFreightRail).toBe(
        p.genesis.transport === "freight" ||
          p.genesis.economy === "heavy_industry" ||
          p.genesis.economy === "port_commerce",
      );
      // the intended-form sentence is a reading of the settings
      const govSentence =
        p.genesis.government === "laissez_faire"
          ? FORM_SENTENCES.laissez_faire_automobile
          : p.genesis.government === "municipal"
            ? FORM_SENTENCES.municipal
            : p.genesis.government === "developmental"
              ? FORM_SENTENCES.developmental
              : FORM_SENTENCES.localist;
      expect(fc.formSentence).toContain(govSentence);
      if (p.genesis.transport === "transit") expect(fc.formSentence).toContain("Rail gathers the density.");
      if (p.genesis.nature >= 70) expect(fc.formSentence).toContain("A wide countryside stays empty.");
      if (p.genesis.nature <= 20) expect(fc.formSentence).toContain("The shore is mostly put to work.");
      // determinism
      const again = forecast(g, terrainSummary(create(g).terrain));
      expect(again.population).toBe(fc.population);
      expect(again.formSentence).toBe(fc.formSentence);
    });
  }

  it("the estimate reads the map, so a different coast gives a different number", () => {
    const g = presetGenesis("glass");
    const a = forecast(g, terrainSummary(create(g).terrain));
    const b = forecast({ ...g, seed: SEED + 13 }, terrainSummary(create({ ...g, seed: SEED + 13 }).terrain));
    expect(a.urbanHa).not.toBe(b.urbanHa);
  });
});
