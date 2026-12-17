// One-off helper: prints the canonical `g` URL string for each preset so
// captures can round-trip the exact launch-panel genesis through the URL.
import { encodeGenesis } from "../src/url";
import { PRESETS } from "../src/sim/presets";

for (const p of PRESETS) {
  console.log(p.id + " " + encodeGenesis(p.genesis));
}
