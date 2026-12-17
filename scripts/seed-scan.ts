// One-off helper (phase 8 curation): for seeds 1–30, report terrain validity
// and shape at the default genesis, and print the canonical `g` per seed so
// aerial captures can be scripted. Run: esbuild bundle → node.
import { encodeGenesis } from "../src/url";
import { generateTerrain, finalizeTerrain, terrainSummary } from "../src/sim/terrain";
import type { Genesis } from "../src/sim/types";

function g(seed: number): Genesis {
  return {
    v: 1,
    seed,
    growth: 55,
    economy: "balanced",
    government: "municipal",
    architecture: "eclectic",
    nature: 45,
    transport: "transit",
    housing: "mixed",
  };
}

for (let seed = 1; seed <= 30; seed++) {
  const base = generateTerrain(seed);
  const t = finalizeTerrain(base, g(seed));
  const s = terrainSummary(t);
  const hb = t.harbor;
  console.log(
    [
      seed,
      t.valid ? "VALID" : "invalid",
      "dev=" + s.devCount,
      "prot=" + (s.protectedShare * 100).toFixed(0) + "%",
      "maxE=" + Math.round(s.maxElev),
      "river=" + base.riverPath.length,
      hb ? `hb=(${Math.round(hb.x)},${Math.round(hb.z)})` : "hb=none",
      encodeGenesis(g(seed)),
    ].join(" "),
  );
}
