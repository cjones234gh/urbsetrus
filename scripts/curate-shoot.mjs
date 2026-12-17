// One-off helper (phase 8 curation): capture an aerial of the chosen candidate
// seeds at year 1. Run: node scripts/curate-shoot.mjs
import { spawnSync } from "node:child_process";

const gOf = (seed) => {
  const obj = {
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
  return Buffer.from(JSON.stringify(obj)).toString("base64url");
};

const seeds = [1, 4, 8, 10, 12, 15, 17, 19, 22, 25, 28, 30];
for (const s of seeds) {
  const url = `http://localhost:4173/?g=${gOf(s)}&at=1&shot=aerial`;
  const out = `artifacts/screenshots/curate-${s}.png`;
  console.log(`[curate] seed ${s}`);
  const r = spawnSync("node", ["scripts/shoot.mjs", url, out, "1280", "720"], {
    stdio: "inherit",
  });
  if (r.status !== 0) console.log(`[curate] seed ${s} FAILED`);
}
console.log("[curate] done");
