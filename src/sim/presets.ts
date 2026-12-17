// Urbsetrus — the five acceptance presets, defined once and shared by the
// launch panel, the instruments, and the tests. The control combinations come
// straight from the spec's acceptance table; unlisted fields use the defaults.

import type { Genesis } from "./types";

export type Preset = {
  id: string;
  label: string;
  blurb: string;
  genesis: Genesis;
};

/** The default genesis every control starts from. */
export const DEFAULT_GENESIS: Genesis = {
  v: 1,
  seed: 1,
  growth: 50,
  economy: "balanced",
  government: "municipal",
  architecture: "curtain_wall",
  nature: 45,
  transport: "automobile",
  housing: "mixed",
};

function preset(
  id: string,
  label: string,
  blurb: string,
  over: Partial<Genesis>,
): Preset {
  return { id, label, blurb, genesis: { ...DEFAULT_GENESIS, ...over } };
}

export const PRESETS: Preset[] = [
  preset("forge", "Forge", "Smokestacks on the waterfront, low and heavy.", {
    economy: "heavy_industry",
    government: "laissez_faire",
    architecture: "brutalist",
    nature: 15,
    transport: "automobile",
    housing: "market_sprawl",
    growth: 70,
  }),
  preset("glass", "Glass", "A knowledge city of towers along a transit line.", {
    economy: "knowledge",
    government: "municipal",
    architecture: "curtain_wall",
    nature: 55,
    transport: "transit",
    housing: "social_dense",
    growth: 60,
  }),
  preset("garden", "Garden", "Timber cottages, hedgerows, no through traffic.", {
    economy: "tourism",
    government: "localist",
    architecture: "timber",
    nature: 85,
    transport: "walkable",
    housing: "garden",
    growth: 40,
  }),
  preset("capital", "Capital", "Monumental blocks poured by a developmental state.", {
    economy: "balanced",
    government: "developmental",
    architecture: "monumental",
    nature: 40,
    transport: "transit",
    housing: "mixed",
    growth: 65,
  }),
  preset("beltway", "Beltway", "Port money, low rises, and a ring road.", {
    economy: "port_commerce",
    government: "laissez_faire",
    architecture: "eclectic",
    nature: 20,
    transport: "automobile",
    housing: "market_sprawl",
    growth: 80,
  }),
];

export function presetById(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}
