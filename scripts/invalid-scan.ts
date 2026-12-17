// One-off helper (phase 8): find seeds that FAIL validity at the default
// genesis, so the panel's "cannot hold the city" path can be exercised.
import { generateTerrain, finalizeTerrain, terrainSummary } from "../src/sim/terrain";
import type { Genesis } from "../src/sim/types";

const g: Genesis = {
  v: 1,
  seed: 1,
  growth: 55,
  economy: "balanced",
  government: "municipal",
  architecture: "eclectic",
  nature: Number(process.argv[2] ?? 45),
  transport: "transit",
  housing: "mixed",
};

const bad: number[] = [];
for (let seed = 1; seed <= 600 && bad.length < 8; seed++) {
  const t = finalizeTerrain(generateTerrain(seed), { ...g, seed });
  if (!t.valid) {
    const s = terrainSummary(t);
    bad.push(seed);
    console.log(
      `invalid seed ${seed}: dev=${s.devCount} maxE=${Math.round(s.maxElev)} reason=${JSON.stringify(t.validity)}`,
    );
  }
}
console.log(bad.length ? "found: " + bad.join(",") : "none invalid in 1..600");
