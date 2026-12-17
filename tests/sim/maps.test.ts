// The curated coasts (phase 8): each must be a valid coast that can hold the
// city, they must be distinguishable, and the default must be one of them.
import { describe, expect, it } from "vitest";
import { MAPS, DEFAULT_MAP, mapForSeed } from "../../src/sim/maps";
import { generateTerrain, finalizeTerrain } from "../../src/sim/terrain";
import { DEFAULT_GENESIS } from "../../src/sim/presets";

describe("curated coasts", () => {
  it("lists four valid coasts with distinct seeds", () => {
    expect(MAPS).toHaveLength(4);
    expect(new Set(MAPS.map((m) => m.seed)).size).toBe(4);
    for (const m of MAPS) {
      const t = finalizeTerrain(generateTerrain(m.seed), { ...DEFAULT_GENESIS, seed: m.seed });
      expect(t.valid, `${m.name} (seed ${m.seed}) holds the city`).toBe(true);
      expect(m.note.length, `${m.name} says what you see`).toBeGreaterThan(12);
    }
  });

  it("defaults to one of them and maps seeds back to coasts", () => {
    expect(MAPS).toContain(DEFAULT_MAP);
    expect(mapForSeed(DEFAULT_MAP.seed)).toBe(DEFAULT_MAP);
    expect(mapForSeed(123456)).toBeNull();
  });
});
