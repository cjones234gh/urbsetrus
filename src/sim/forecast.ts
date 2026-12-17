// Urbsetrus — forecast (an estimate, not a run of the spatial model).
// Uses the normative coefficients plus the real developable area. The panel
// labels this as an estimate; the instruments later show what the city did.

import type { Genesis } from "./types";
import type { TerrainSummary } from "./terrain";
import {
  urbanHectares,
  FORECAST_RESIDENTIAL_SHARE,
  FORECAST_PEOPLE_PER_HA,
  FORECAST_HEIGHT_FACTOR,
  FORECAST_BAND,
  FORM_SENTENCES,
  wantsFreightRail,
  wantsPassengerRail,
  GOVERNMENT,
} from "./coefficients";

export type Forecast = {
  population: number;
  bandLow: number;
  bandHigh: number;
  urbanHa: number;
  protectedShare: number;
  expectsHighway: boolean;
  expectsPassengerRail: boolean;
  expectsFreightRail: boolean;
  skyline: "low" | "mid" | "high";
  formSentence: string;
};

export function forecast(genesis: Genesis, summary: TerrainSummary): Forecast {
  const urbanHa = urbanHectares(summary.devCount);
  const residentialShare = FORECAST_RESIDENTIAL_SHARE[genesis.economy];
  const peoplePerHa = FORECAST_PEOPLE_PER_HA[genesis.housing];
  const heightFactor = FORECAST_HEIGHT_FACTOR[genesis.architecture];
  const population = Math.round(urbanHa * residentialShare * peoplePerHa * heightFactor);

  const skyline: Forecast["skyline"] =
    heightFactor < 1.0 ? "low" : heightFactor < 1.25 ? "mid" : "high";

  // Highways only if the policy allows them (gate is time/pop, not predicted here).
  const gov = GOVERNMENT[genesis.government];
  const allowsHighway =
    genesis.transport === "automobile" || genesis.transport === "freight";

  const parts: string[] = [];
  // The spec pairs the "loose city" sentence with laissez-faire plus automobile;
  // with another transport it is still the closest reading of that government.
  if (genesis.government === "laissez_faire") parts.push(FORM_SENTENCES.laissez_faire_automobile);
  else if (genesis.government === "municipal") parts.push(FORM_SENTENCES.municipal);
  else if (genesis.government === "developmental") parts.push(FORM_SENTENCES.developmental);
  else parts.push(FORM_SENTENCES.localist);
  if (genesis.transport === "transit") parts.push(FORM_SENTENCES.transit);
  if (genesis.nature >= 70) parts.push(FORM_SENTENCES.natureHigh);
  else if (genesis.nature <= 20) parts.push(FORM_SENTENCES.natureLow);

  return {
    population,
    bandLow: Math.round(population * (1 - FORECAST_BAND)),
    bandHigh: Math.round(population * (1 + FORECAST_BAND)),
    urbanHa,
    protectedShare: summary.protectedShare,
    expectsHighway: allowsHighway && genesis.government !== "localist",
    expectsPassengerRail: wantsPassengerRail(genesis.transport),
    expectsFreightRail: wantsFreightRail(genesis.transport, genesis.economy),
    skyline,
    formSentence: parts.join(" "),
  };
}
