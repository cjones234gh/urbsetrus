// Urbsetrus — deterministic city hash.
//
// Covers land use, road class, and every building's use, cell, floors, and year
// so two identical cities hash equal and two wrong-but-identical cities still
// fail the relational assertions elsewhere. No magic constant is frozen.

import { GRID, NO_BUILDING } from "./types";
import type { CityState } from "./model";

function mix(h: number, x: number): number {
  // 32-bit FNV-style mix.
  h ^= x | 0;
  h = Math.imul(h, 16777619);
  return h >>> 0;
}

export function hashCity(state: CityState): string {
  let ha = 2166136261 >>> 0;
  let hb = 2246822519 >>> 0;
  const { landUse, roadClass, railClass, buildingId, buildings } = state;

  // Cells in (j, i) order so iteration never depends on object keys.
  for (let k = 0; k < GRID * GRID; k++) {
    ha = mix(ha, landUse[k]);
    hb = mix(hb, roadClass[k] | (railClass[k] << 4));
    const bid = buildingId[k];
    if (bid !== NO_BUILDING) {
      // fold the building id + cell so multi-cell footprints are reflected.
      ha = mix(ha, bid + 1);
      hb = mix(hb, k);
    }
  }
  // Buildings table.
  const n = state.buildingCount;
  for (let b = 0; b < n; b++) {
    ha = mix(ha, buildings.use[b]);
    hb = mix(hb, buildings.cell[b]);
    ha = mix(ha, buildings.floors[b]);
    hb = mix(hb, buildings.year[b]);
    ha = mix(ha, buildings.footprint[b]);
  }
  // Population + completion guardrails (so equal maps with different totals differ).
  ha = mix(ha, state.population);
  hb = mix(hb, state.year);
  hb = mix(hb, state.urbanizedCount);
  return (ha >>> 0).toString(16).padStart(8, "0") + (hb >>> 0).toString(16).padStart(8, "0");
}
