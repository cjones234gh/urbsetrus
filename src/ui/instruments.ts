// Urbsetrus — the instruments. A thin top bar (year, status, population, the
// pace, Instruments) and a glass drawer that slides in from the right: the
// measured metrics with a gloss each, a population sparkline from the annual
// samples, a land-use stacked bar, the measured morphology, the genesis as
// inert text, and the observation-only sun. Same inks as the launch slab.

import type { CityState } from "../sim/model";
import { computeMetrics, type Metrics } from "../sim/metrics";
import type { Genesis } from "../sim/types";

export const PACES = [0, 1, 4, 16, 64] as const;
export type Pace = (typeof PACES)[number];

export type InstrumentHooks = {
  onPace: (p: Pace) => void;
  onResumeCinematic: () => void;
  onSun: (t: number | null) => void;
  onNewCity: () => void;
};

export type Instruments = {
  refresh: () => void;
  setPace: (p: Pace) => void;
  setDrawerOpen: (open: boolean) => void;
  destroy: () => void;
};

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

function metricRow(parent: HTMLElement, name: string, gloss: string, value: string): HTMLElement {
  const row = el("div", "m-row");
  const head = el("div", "m-head");
  head.appendChild(el("span", "m-name", name));
  head.appendChild(el("span", "m-gloss", gloss));
  row.appendChild(head);
  const v = el("div", "m-val mono", value);
  row.appendChild(v);
  parent.appendChild(row);
  return v;
}

const LAND_SHARES: { key: keyof Metrics["landShares"]; label: string; color: string }[] = [
  { key: "residential", label: "residential", color: "#9a8f6f" },
  { key: "industrial", label: "industrial", color: "#5d5a63" },
  { key: "office", label: "office", color: "#7f97ab" },
  { key: "retail", label: "retail", color: "#b58b62" },
  { key: "civic", label: "civic", color: "#8a9a8c" },
  { key: "park", label: "park", color: "#4e7a4e" },
  { key: "roadRail", label: "road/rail", color: "#2f333a" },
  { key: "yard", label: "yards", color: "#6b6257" },
];

function sparklineSvg(city: CityState): SVGSVGElement | null {
  const s = city.samples;
  if (s.length < 2) return null;
  const W = 320;
  const H = 56;
  const y0 = s[0].year;
  const y1 = s[s.length - 1].year;
  let maxP = 1;
  for (const a of s) maxP = Math.max(maxP, a.population);
  const pts = s
    .map((a, i) => {
      const x = ((a.year - y0) / Math.max(1, y1 - y0)) * (W - 4) + 2;
      const y = H - 2 - (a.population / maxP) * (H - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "spark");
  const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  line.setAttribute("points", pts);
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", "#c6a15a");
  line.setAttribute("stroke-width", "1.4");
  svg.appendChild(line);
  const base = document.createElementNS("http://www.w3.org/2000/svg", "line");
  base.setAttribute("x1", "2");
  base.setAttribute("y1", String(H - 2));
  base.setAttribute("x2", String(W - 2));
  base.setAttribute("y2", String(H - 2));
  base.setAttribute("stroke", "rgba(190,205,210,0.28)");
  base.setAttribute("stroke-width", "1");
  svg.appendChild(base);
  return svg;
}

export function mountInstruments(
  root: HTMLElement,
  city: CityState,
  hooks: InstrumentHooks,
): Instruments {
  // ---- top bar ------------------------------------------------------------
  const bar = el("header", "topbar");
  const yearOut = el("span", "tb-year mono", "Year —");
  const statusOut = el("span", "tb-status", "");
  const popOut = el("span", "tb-pop mono", "0");
  bar.appendChild(yearOut);
  bar.appendChild(statusOut);
  bar.appendChild(el("span", "tb-label", "pop"));
  bar.appendChild(popOut);

  const spacer = el("span", "tb-spacer");
  bar.appendChild(spacer);

  const paceGroup = el("div", "pace");
  paceGroup.setAttribute("role", "radiogroup");
  paceGroup.setAttribute("aria-label", "Pace");
  const paceBtns = new Map<Pace, HTMLButtonElement>();
  const paceLabel = (p: Pace): string => (p === 0 ? "❚❚" : `${p}×`);
  for (const p of PACES) {
    const b = el("button", "pace-btn", paceLabel(p));
    b.type = "button";
    b.title = p === 0 ? "Pause (0)" : `${p}× (${PACES.indexOf(p)})`;
    b.setAttribute("role", "radio");
    b.addEventListener("click", () => hooks.onPace(p));
    paceGroup.appendChild(b);
    paceBtns.set(p, b);
  }
  bar.appendChild(paceGroup);

  const instrBtn = el("button", "tb-btn", "Instruments");
  instrBtn.type = "button";
  bar.appendChild(instrBtn);
  root.appendChild(bar);

  // ---- drawer -------------------------------------------------------------
  const drawer = el("aside", "drawer");
  drawer.setAttribute("aria-label", "Instruments");

  drawer.appendChild(el("div", "d-title", "Measured"));
  const mBlock = el("div", "d-metrics");
  drawer.appendChild(mBlock);
  const v = {
    pop: metricRow(mBlock, "Population", "everyone who sleeps here", "—"),
    jobs: metricRow(mBlock, "Jobs", "industry · office · retail · civic", "—"),
    emp: metricRow(mBlock, "Employment", "jobs over half the people", "—"),
    far: metricRow(mBlock, "Floor-area ratio", "floor area over ground", "—"),
    sky: metricRow(mBlock, "Skyline", "from the buildings, not the setting", "—"),
    roads: metricRow(mBlock, "Streets", "street · arterial · highway km", "—"),
    rail: metricRow(mBlock, "Rail", "passenger · freight km", "—"),
    commute: metricRow(mBlock, "Commute proxy", "mean road metres home to work", "—"),
    station: metricRow(mBlock, "Station reach", "dwellings within 350 m", "—"),
    green: metricRow(mBlock, "Green per person", "m² — WHO marks 9", "—"),
    sprawl: metricRow(mBlock, "Sprawl", "urbanised ha per 1,000 people", "—"),
    conflict: metricRow(mBlock, "Conflict", "homes beside heavy industry", "—"),
    prot: metricRow(mBlock, "Protected", "share of land cells", "—"),
    entropy: metricRow(mBlock, "Mix", "Shannon entropy of land shares", "—"),
  };

  const sparkWrap = el("div", "d-spark");
  sparkWrap.appendChild(el("div", "d-sub", "Population by year"));
  const sparkBox = el("div", "spark-box");
  sparkWrap.appendChild(sparkBox);
  drawer.appendChild(sparkWrap);

  drawer.appendChild(el("div", "d-sub", "Land use of the urban area"));
  const barWrap = el("div", "landbar");
  const barLegend = el("div", "landlegend");
  drawer.appendChild(barWrap);
  drawer.appendChild(barLegend);

  drawer.appendChild(el("div", "d-sub", "Morphology — measured from the streets"));
  const mBlock2 = el("div", "d-metrics");
  const vGrid = metricRow(mBlock2, "Grid alignment", "segments near the axis", "—");
  const vNuclei = metricRow(mBlock2, "Nuclei", "centers of ≥ 4 cells", "—");
  const vHwy = metricRow(mBlock2, "Highway share", "of road kilometres", "—");
  const vLabel = metricRow(mBlock2, "Reading", "what the streets say", "—");
  drawer.appendChild(mBlock2);

  drawer.appendChild(el("div", "d-sub", "Sun — observation only"));
  const sunRow = el("div", "sun-row");
  const sunSlider = el("input", "slider") as HTMLInputElement;
  sunSlider.type = "range";
  sunSlider.min = "0";
  sunSlider.max = "100";
  sunSlider.value = "50";
  sunSlider.setAttribute("aria-label", "Sun");
  const sunAuthored = el("button", "tiny-btn", "Authored");
  sunAuthored.type = "button";
  sunRow.appendChild(sunSlider);
  sunRow.appendChild(sunAuthored);
  drawer.appendChild(sunRow);

  drawer.appendChild(el("div", "d-sub", "Genesis — inert"));
  const gPre = el("pre", "genesis mono", "");
  drawer.appendChild(gPre);

  const actions = el("div", "d-actions");
  const resumeBtn = el("button", "d-btn", "Resume cinematic");
  resumeBtn.type = "button";
  const newBtn = el("button", "d-btn d-btn-danger", "New city");
  newBtn.type = "button";
  actions.appendChild(resumeBtn);
  actions.appendChild(newBtn);
  drawer.appendChild(actions);
  root.appendChild(drawer);

  let lastMetrics: Metrics | null = null;
  let open = false;

  function refresh(): void {
    yearOut.textContent = city.year < 0 ? "Founding" : `Year ${city.year}`;
    statusOut.textContent = city.status;
    statusOut.classList.toggle("done", city.complete);
    popOut.textContent = nf.format(city.population);
    const m = computeMetrics(city);
    lastMetrics = m;
    v.pop.textContent = nf.format(m.population);
    v.jobs.textContent = `${nf.format(m.totalJobs)}  (${nf.format(m.jobsIndustry)}·${nf.format(
      m.jobsOffice,
    )}·${nf.format(m.jobsRetail)}·${nf.format(m.jobsCivic)})`;
    v.emp.textContent = `${Math.round(m.employment * 100)}%`;
    v.far.textContent = m.far.toFixed(2);
    v.sky.textContent = `${m.skyline} — mean ${m.meanHousingFloors.toFixed(1)}, max ${m.maxFloors}`;
    v.roads.textContent = `${m.kmStreet.toFixed(1)} · ${m.kmArterial.toFixed(1)} · ${m.kmHighway.toFixed(1)}`;
    v.rail.textContent =
      m.kmPassengerRail + m.kmFreightRail > 0
        ? `${m.kmPassengerRail.toFixed(1)} · ${m.kmFreightRail.toFixed(1)}`
        : "none";
    v.commute.textContent = m.commuteProxy > 0 ? `${Math.round(m.commuteProxy)} m` : "—";
    v.station.textContent =
      m.stationShare === null ? "no passenger rail" : `${Math.round(m.stationShare * 100)}%`;
    v.green.textContent = `${m.greenPerPerson.toFixed(0)} m²`;
    v.sprawl.textContent = `${m.sprawl.toFixed(1)} ha`;
    v.conflict.textContent = `${Math.round(m.conflict * 100)}%`;
    v.prot.textContent = `${Math.round(m.protectedFraction * 100)}%`;
    v.entropy.textContent = m.entropy.toFixed(2);
    vGrid.textContent = `${Math.round(m.gridAlignment * 100)}%`;
    vNuclei.textContent = String(m.nucleiCount);
    vHwy.textContent = `${Math.round(m.highwayShare * 100)}%`;
    vLabel.textContent = m.morphologyLabel;

    const spark = sparklineSvg(city);
    sparkBox.replaceChildren();
    if (spark) sparkBox.appendChild(spark);

    const total = LAND_SHARES.reduce((s, l) => s + (m.landShares[l.key] || 0), 0) || 1;
    barWrap.replaceChildren();
    barLegend.replaceChildren();
    for (const l of LAND_SHARES) {
      const share = (m.landShares[l.key] || 0) / total;
      const seg = el("span", "landseg");
      seg.style.flex = `${Math.max(share, 0.0001)}`;
      seg.style.background = l.color;
      seg.title = `${l.label} ${Math.round(share * 100)}%`;
      barWrap.appendChild(seg);
      const chip = el("span", "chip");
      const box = el("i", "swatch");
      box.style.background = l.color;
      chip.appendChild(box);
      chip.appendChild(document.createTextNode(l.label));
      barLegend.appendChild(chip);
    }
    gPre.textContent = JSON.stringify(city.genesis);
  }

  function setPace(p: Pace): void {
    for (const [pp, b] of paceBtns) {
      b.classList.toggle("on", pp === p);
      b.setAttribute("aria-checked", pp === p ? "true" : "false");
    }
  }

  function setDrawerOpen(o: boolean): void {
    open = o;
    drawer.classList.toggle("open", o);
    instrBtn.classList.toggle("on", o);
    if (o) refresh();
  }

  instrBtn.addEventListener("click", () => setDrawerOpen(!open));
  sunSlider.addEventListener("input", () => hooks.onSun(Number(sunSlider.value) / 100));
  sunAuthored.addEventListener("click", () => {
    sunSlider.value = "50";
    hooks.onSun(null);
  });
  resumeBtn.addEventListener("click", () => hooks.onResumeCinematic());
  newBtn.addEventListener("click", () => hooks.onNewCity());

  setPace(1);
  refresh();

  return {
    refresh,
    setPace,
    setDrawerOpen,
    destroy: () => {
      bar.remove();
      drawer.remove();
    },
  };
}
