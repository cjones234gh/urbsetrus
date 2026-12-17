// One-off diagnostic: composition of a completed city (why is pop so low?)
import { PRESETS } from "../src/sim/presets";
import { create, step, type CityState } from "../src/sim/model";
import { LandUse } from "../src/sim/types";

const wanted = process.argv[2] ?? "glass";
const p = PRESETS.find((x) => x.id === wanted);
if (!p) throw new Error("no preset " + wanted);
const s = create(p.genesis);
let guard = 0;
while (!s.complete && guard++ < 4000) step(s);

let resCells = 0,
  resPeople = 0,
  resB = 0,
  jobB = 0,
  jobVal = 0,
  civB = 0,
  parks = 0;
const floorsHist = new Map<number, number>();
const B = s.buildings;
for (let b = 0; b < s.buildingCount; b++) {
  const use = B.use[b];
  const fl = B.floors[b];
  const fp = B.footprint[b];
  const v = B.value[b];
  if (use === LandUse.Residential) {
    resB++;
    resPeople += v;
    resCells += fl * fp;
    floorsHist.set(fl, (floorsHist.get(fl) ?? 0) + 1);
  } else if (use === LandUse.Civic) civB++;
  else if (use === LandUse.Park) parks++;
  else if (use === LandUse.Residential) {
    // unreachable (handled above)
  } else if (use >= LandUse.Industrial && use <= LandUse.Civic) {
    jobB++;
    jobVal += v;
  }
}
console.log(
  JSON.stringify(
    {
      preset: p.id,
      year: s.year,
      population: s.population,
      buildingCount: s.buildingCount,
      urbanized: s.urbanizedCount,
      dev: s.terrain.devCount,
      resB,
      resPeople,
      jobB,
      jobVal,
      civB,
      parks,
      floors: [...floorsHist.entries()].sort((a, b) => a[0] - b[0]).slice(0, 14),
    },
    null,
    1,
  ),
);
