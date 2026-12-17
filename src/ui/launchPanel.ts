// Urbsetrus — the launch panel: a machined instrument over the picture, not a
// game menu. The live coast sits full-bleed behind the slab (main.ts owns the
// world); this module owns only the slab, its state, and the forecast readout.

import type { Genesis } from "../sim/types";
import { forecast, type Forecast } from "../sim/forecast";
import type { TerrainSummary } from "../sim/terrain";
import { MAPS } from "../sim/maps";

export type PanelHooks = {
  /** The current preview terrain summary (reseeded when the seed changes). */
  summary: () => TerrainSummary;
  /** Whether the current preview coast is valid (can hold a city). */
  valid: () => boolean;
  /** The seed changed; regenerate the coast behind the slab. */
  onSeed: (seed: number) => void;
  /** Any force changed; recompute derived preview state (nature wash). */
  onForces?: (genesis: Genesis) => void;
  /** Begin pressed, after the history beat. The app takes it from here. */
  onBegin: (genesis: Genesis) => void;
};

type Row =
  | { kind: "seg"; key: keyof Genesis; label: string; options: { value: string; label: string; sentence: string }[] }
  | { kind: "slider"; key: keyof Genesis; label: string; sentence: string };

const ROWS: Row[] = [
  {
    kind: "seg",
    key: "economy",
    label: "Economy",
    options: [
      { value: "heavy_industry", label: "Heavy industry", sentence: "Mills and plants lead. Housing follows the work." },
      { value: "port_commerce", label: "Port", sentence: "The waterfront works. Trade feeds the rest." },
      { value: "knowledge", label: "Knowledge", sentence: "Offices gather where people can reach them." },
      { value: "tourism", label: "Tourism", sentence: "The shore and the views are the economy." },
      { value: "balanced", label: "Balanced", sentence: "No single trade is allowed to dominate." },
    ],
  },
  {
    kind: "seg",
    key: "government",
    label: "Government",
    options: [
      { value: "laissez_faire", label: "Laissez-faire", sentence: "Building goes where land is cheap, and uses sit close together." },
      { value: "municipal", label: "Municipal planning", sentence: "A grid, buffers between uses, and a belt that holds for a while." },
      { value: "developmental", label: "Developmental state", sentence: "Corridors and districts are laid down ahead of demand." },
      { value: "localist", label: "Localist", sentence: "Several small centers, short streets, short buildings." },
    ],
  },
  {
    kind: "seg",
    key: "architecture",
    label: "Architecture",
    options: [
      { value: "curtain_wall", label: "Curtain wall", sentence: "Glass and metal. A tall skyline once the city can carry it." },
      { value: "masonry", label: "Masonry", sentence: "Brick and pitched roofs, and nothing very tall." },
      { value: "brutalist", label: "Brutalist", sentence: "Concrete masses, deep shadow, civic weight." },
      { value: "timber", label: "Timber", sentence: "Low wooden buildings, with trees left in the lots." },
      { value: "monumental", label: "Monumental", sentence: "An axis, plazas, and a few towers to mark the center." },
      { value: "eclectic", label: "Eclectic", sentence: "Brick, then concrete, then glass, as the years pass." },
    ],
  },
  {
    kind: "slider",
    key: "nature",
    label: "Nature",
    sentence: "How much of the shore, the river, and the wedge stay countryside.",
  },
  {
    kind: "seg",
    key: "transport",
    label: "Transport",
    options: [
      { value: "automobile", label: "Automobile", sentence: "Highways, larger blocks, a city spread along them." },
      { value: "transit", label: "Transit", sentence: "Rail, and more city within a walk of the stations." },
      { value: "walkable", label: "Walkable", sentence: "Small blocks, no highway, short distances." },
      { value: "freight", label: "Freight", sentence: "Rail and highway reach the works before the houses." },
    ],
  },
  {
    kind: "seg",
    key: "housing",
    label: "Housing",
    options: [
      { value: "market_sprawl", label: "Market sprawl", sentence: "Detached lots, moving outward." },
      { value: "mixed", label: "Mixed neighborhoods", sentence: "Homes and shops along the same streets." },
      { value: "social_dense", label: "Social dense", sentence: "Taller housing, smaller footprints, people closer in." },
      { value: "garden", label: "Garden suburbs", sentence: "Low houses and planted gaps between them." },
    ],
  },
  {
    kind: "slider",
    key: "growth",
    label: "Growth",
    sentence: "How hard the city pushes outward each year.",
  },
];

const nf = new Intl.NumberFormat("en-US");

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function mountLaunchPanel(root: HTMLElement, initial: Genesis, hooks: PanelHooks): void {
  root.innerHTML = "";
  root.style.pointerEvents = "auto";
  let g: Genesis = { ...initial };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const wrap = el("div", "panel-wrap");
  const slab = el("div", "slab");
  slab.setAttribute("role", "form");
  slab.setAttribute("aria-label", "Begin a city");

  const mark = el("div", "mark-block");
  mark.appendChild(el("div", "wordmark", "URBS ET RUS"));
  mark.appendChild(el("div", "submark", "city and countryside"));
  wrap.appendChild(mark);

  const grid = el("div", "slab-grid");

  // ---- Map column ----------------------------------------------------------
  const colMap = el("div", "col col-map");
  colMap.appendChild(el("div", "col-title", "Map"));
  const coastList = el("div", "coast-list");
  coastList.setAttribute("role", "radiogroup");
  coastList.setAttribute("aria-label", "Curated coasts");
  for (const m of MAPS) {
    const b = el("button", "coast");
    b.type = "button";
    b.setAttribute("role", "radio");
    b.dataset.seed = String(m.seed);
    b.title = `seed ${m.seed} — ${m.note}`;
    b.appendChild(el("span", "coast-name", m.name));
    b.appendChild(el("span", "coast-note", m.note));
    b.addEventListener("click", () => chooseSeed(m.seed));
    coastList.appendChild(b);
  }
  colMap.appendChild(coastList);
  const seedRow = el("div", "seed-row");
  const seedInput = el("input", "seed-num") as HTMLInputElement;
  seedInput.type = "number";
  seedInput.min = "0";
  seedInput.max = "4294967295";
  seedInput.value = String(g.seed);
  seedInput.setAttribute("aria-label", "Seed");
  const dice = el("button", "dice", "⚄ Randomize");
  dice.type = "button";
  seedRow.appendChild(seedInput);
  seedRow.appendChild(dice);
  colMap.appendChild(seedRow);
  const mapWarn = el("div", "map-warn", "This coast cannot hold the city.");
  mapWarn.hidden = true;
  colMap.appendChild(mapWarn);
  colMap.appendChild(
    el(
      "div",
      "legend",
      "",
    ),
  );
  const legend = colMap.lastChild as HTMLElement;
  for (const [sw, name] of [
    ["#12303c", "water"],
    ["#7f9357", "plain"],
    ["#3f5a44", "protected"],
    ["#a9a49b", "high country"],
  ] as const) {
    const chip = el("span", "chip");
    const box = el("i", "swatch");
    box.style.background = sw;
    chip.appendChild(box);
    chip.appendChild(document.createTextNode(name));
    legend.appendChild(chip);
  }
  grid.appendChild(colMap);

  // ---- Forces column -------------------------------------------------------
  const colForces = el("div", "col col-forces");
  colForces.appendChild(el("div", "col-title", "Forces"));
  const forcesField = el("fieldset", "forces-field");
  forcesField.removeAttribute("disabled"); // enabled until Begin
  for (const row of ROWS) {
    const line = el("div", "force-row");
    line.appendChild(el("label", "force-label", row.label.toUpperCase()));
    if (row.kind === "seg") {
      const seg = el("div", "seg");
      seg.setAttribute("role", "radiogroup");
      seg.setAttribute("aria-label", row.label);
      for (const opt of row.options) {
        const b = el("button", "seg-btn", opt.label);
        b.type = "button";
        b.dataset.value = opt.value;
        b.setAttribute("role", "radio");
        b.title = opt.sentence;
        if ((g[row.key] as string) === opt.value) b.classList.add("on");
        b.addEventListener("click", () => {
          (g as unknown as Record<string, string>)[row.key] = opt.value;
          for (const sib of seg.children) sib.classList.toggle("on", sib === b);
          consequence.textContent = opt.sentence;
          updateForecast();
        });
        seg.appendChild(b);
      }
      line.appendChild(seg);
      const active = row.options.find((o) => o.value === (g[row.key] as string));
      const consequence = el("div", "consequence", active ? active.sentence : "");
      line.appendChild(consequence);
    } else {
      const sliderWrap = el("div", "slider-wrap");
      const s = el("input", "slider") as HTMLInputElement;
      s.type = "range";
      s.min = "0";
      s.max = "100";
      s.step = "5";
      s.value = String(g[row.key] as number);
      s.setAttribute("aria-label", row.label);
      const out = el("span", "readout", String(g[row.key] as number));
      s.addEventListener("input", () => {
        (g as unknown as Record<string, number>)[row.key] = Number(s.value);
        out.textContent = s.value;
        updateForecast();
      });
      sliderWrap.appendChild(s);
      sliderWrap.appendChild(out);
      line.appendChild(sliderWrap);
      line.appendChild(el("div", "consequence", row.sentence));
    }
    forcesField.appendChild(line);
  }
  colForces.appendChild(forcesField);
  grid.appendChild(colForces);

  // ---- Forecast column -----------------------------------------------------
  const colFcast = el("div", "col col-fcast");
  colFcast.appendChild(el("div", "col-title", "Forecast"));
  colFcast.appendChild(el("div", "est-note", "An estimate. The instruments later show what the city did."));
  const fRows = el("dl", "f-rows");
  const mkRow = (k: string): HTMLElement => {
    fRows.appendChild(el("dt", undefined, k));
    const dd = el("dd", "mono");
    fRows.appendChild(dd);
    return dd;
  };
  const fPop = mkRow("Population");
  const fProt = mkRow("Protected");
  const fHwy = mkRow("Highways");
  const fPrail = mkRow("Pass. rail");
  const fFrail = mkRow("Freight rail");
  const fSky = mkRow("Skyline");
  colFcast.appendChild(fRows);
  const fForm = el("div", "f-form", "");
  colFcast.appendChild(fForm);
  grid.appendChild(colFcast);

  slab.appendChild(grid);

  const begin = el("button", "begin", "Begin the city.");
  begin.type = "button";
  const beat = el("div", "beat", "These choices are now the city's history. They will not change.");
  slab.appendChild(begin);
  slab.appendChild(beat);

  wrap.appendChild(slab);
  root.appendChild(wrap);

  let sealed = false;

  function updateValid(): void {
    const ok = hooks.valid();
    mapWarn.hidden = ok;
    if (!sealed) begin.disabled = !ok;
  }

  function updateForecast(): void {
    hooks.onForces?.(g);
    const f: Forecast = forecast(g, hooks.summary());
    fPop.textContent = `${nf.format(f.bandLow)} – ${nf.format(f.bandHigh)}`;
    fProt.textContent = `${Math.round(f.protectedShare * 100)}%`;
    fHwy.textContent = f.expectsHighway ? "yes" : "none";
    fPrail.textContent = f.expectsPassengerRail ? "yes" : "none";
    fFrail.textContent = f.expectsFreightRail ? "yes" : "none";
    fSky.textContent = f.skyline;
    fForm.textContent = f.formSentence;
    updateValid();
  }
  updateForecast();

  // one path for every seed change: the numeric field, the dice, or a coast
  function chooseSeed(v: number): void {
    const c = Math.max(0, Math.min(0xffffffff, Math.floor(Number(v) || 0)));
    seedInput.value = String(c);
    g.seed = c;
    for (const child of coastList.children) {
      const b = child as HTMLElement;
      const on = Number(b.dataset.seed) === c;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    }
    hooks.onSeed(c);
    updateForecast();
  }
  chooseSeed(g.seed); // light the curated coast the app opened on, if any

  seedInput.addEventListener("change", () => chooseSeed(Number(seedInput.value)));
  dice.addEventListener("click", () => {
    chooseSeed((Math.imul(g.seed + 1, 2654435761) >>> 0) % 100000);
  });

  begin.addEventListener("click", () => {
    sealed = true;
    begin.disabled = true;
    dice.disabled = true;
    seedInput.disabled = true;
    forcesField.disabled = true;
    slab.classList.add("sealed");
    if (reduceMotion) {
      hooks.onBegin({ ...g });
      return;
    }
    window.setTimeout(() => hooks.onBegin({ ...g }), 900);
  });
}
