// One-off helper (phase 8): measure full deterministic runs for the journal's
// performance record. Run: esbuild bundle → node.
import { PRESETS } from "../src/sim/presets";
import { create, step, type CityState } from "../src/sim/model";

function runToCompletion(state: CityState): number {
  let years = 0;
  while (!state.complete) {
    step(state);
    years++;
    if (years > 4000) throw new Error("did not complete");
  }
  return years;
}

for (const p of PRESETS) {
  const t0 = performance.now();
  const s = create(p.genesis);
  const years = runToCompletion(s);
  const t1 = performance.now();
  console.log(
    `${p.id.padEnd(8)} year ${String(s.year).padStart(3)} pop ${String(s.population).padStart(7)} in ${(t1 - t0).toFixed(0)} ms`,
  );
}
