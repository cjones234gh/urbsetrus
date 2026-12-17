// Urbsetrus — application entry point.
//
// Two doors in: the URL (autoplay is only ever granted by a `g`/`at`/`shot`
// flag — capture and refresh land directly in the world) or the launch panel,
// whose Begin writes the genesis to the URL and continues in the same scene,
// year 0 walking on that coast.
// Simulation lives in src/sim and is read, never written, by the renderer.

import { readFlags, writeGenesisToUrl, defaultGenesis } from "./url";
import {
  generateTerrain,
  finalizeTerrain,
  terrainSummary,
  type Terrain,
  type TerrainSummary,
  type TerrainBase,
} from "./sim/terrain";
import { create, step, type CityState } from "./sim/model";
import { createWorld, type World } from "./render/world";
import { mountLaunchPanel } from "./ui/launchPanel";
import { mountInstruments, PACES, type Pace, type Instruments } from "./ui/instruments";
import type { Genesis } from "./sim/types";

/** One year per two seconds at 1×. */
const YEAR_MS = 2000;

function canvasOf(): HTMLCanvasElement {
  const c = document.getElementById("view") as HTMLCanvasElement | null;
  if (!c) throw new Error("missing #view");
  return c;
}

export type Pacer = {
  setPace: (p: Pace) => void;
  togglePause: () => void;
  current: () => Pace;
  destroy: () => void;
};

/**
 * The clock. The first step lands year 0 (the road and outpost) at once;
 * years 0–2 hold 4 s each unless the run arrived fast-forwarded; after that
 * the user's pace applies (1 year per 2 s at 1×). Pace never changes
 * outcomes, only how fast years step.
 */
function startPacing(
  world: World,
  city: CityState,
  fastForwarded: boolean,
  instruments?: Instruments,
): Pacer {
  let pace: Pace = 1;
  let lastNonZero: Pace = 1;
  let timer = 0;
  let stopped = false;

  const stepOnce = (): void => {
    world.stepCity?.(true);
    world.setYear(city.year, city.complete);
    instruments?.refresh();
  };
  const schedule = (): void => {
    if (stopped || city.complete) {
      instruments?.refresh();
      return;
    }
    const intro = !fastForwarded && city.year <= 2;
    const delay = intro ? 4000 : Math.round(YEAR_MS / Math.max(1, pace));
    timer = window.setTimeout(() => {
      stepOnce();
      schedule();
    }, delay);
  };

  if (!city.complete) stepOnce(); // year 0 starts on that coast, immediately
  schedule();

  return {
    setPace(p: Pace) {
      window.clearTimeout(timer);
      pace = p;
      if (p !== 0) lastNonZero = p;
      stopped = p === 0;
      schedule();
    },
    togglePause() {
      this.setPace(pace === 0 ? lastNonZero || 1 : 0);
    },
    current: () => pace,
    destroy() {
      stopped = true;
      window.clearTimeout(timer);
    },
  };
}

/** Build the terrain and city, mount the world, and let time walk. */
function startRun(g: Genesis, at: number, shot: "aerial" | "harbor" | "near" | "skyline" | null): void {
  const terrain = finalizeTerrain(generateTerrain(g.seed >>> 0), g);
  const city: CityState = create(g);
  const target = Math.min(at, 400);
  while (city.year < target && !city.complete) step(city);

  const world: World = createWorld(canvasOf(), terrain, {
    shot,
    year: at || undefined,
    complete: city.complete,
    city,
    stepCityFn: (s: CityState) => step(s),
  });
  world.setYear(city.year, city.complete);
  world.start();
  (window as unknown as { __urb: World }).__urb = world;

  // Year 0 starts walking on that coast — frozen when the URL set a year.
  if (at === 0) startPacing(world, city, false);
}

function boot(): void {
  const rootAll = document.getElementById("root");
  const canvas = document.getElementById("view") as HTMLCanvasElement | null;
  if (!rootAll || !canvas) return;
  const root: HTMLElement = rootAll;
  const flags = readFlags();
  // Only `at`/`shot` skip the panel (that is how captures are framed). A bare
  // `g` is a refresh after Begin: the panel comes back filled in, not a run.
  const live = flags.at !== null || flags.shot !== null;
  const g = flags.g ?? defaultGenesis();
  root.dataset.seed = String(g.seed);

  if (live) {
    // The URL already carries the history: run it, no panel.
    startRun(g, flags.at ?? 0, flags.shot);
    return;
  }

  // Panel mode: the live coast full-bleed behind the slab, no city — the
  // preview never shows a finished or ghost city.
  let world: World | null = null;
  let summary: TerrainSummary | null = null;
  let base: TerrainBase | null = null;
  let baseSeed = -1;
  let lastNature = -1;
  let lastValid = true;

  const placeSurvey = (t: Terrain): void => {
    if (!world) return;
    if (!t.harbor) {
      world.setSurvey?.(NaN, NaN, NaN);
      return;
    }
    world.setSurvey?.(t.harbor.x, t.harbor.z, t.harbor.elevation - 0.5);
  };

  const showCoast = (seed: number): void => {
    base = generateTerrain(seed >>> 0);
    baseSeed = seed;
    const t = finalizeTerrain(base, g);
    summary = terrainSummary(t);
    lastValid = t.valid;
    lastNature = g.nature;
    if (world) world.dispose();
    world = createWorld(canvas, t, { shot: null, orbit: true, year: 118, complete: true });
    world.start();
    world.setProtected?.(t.protected);
    placeSurvey(t);
    (window as unknown as { __urb: World }).__urb = world;
  };
  showCoast(g.seed);

  mountLaunchPanel(root, g, {
    summary: () => summary ?? terrainSummary(finalizeTerrain(generateTerrain(g.seed >>> 0), g)),
    valid: () => lastValid,
    onSeed: (seed) => {
      if (base && baseSeed === seed && world) return; // same coast, nothing to rebuild
      g.seed = seed;
      root.dataset.seed = String(seed);
      showCoast(seed);
    },
    onForces: (genesis) => {
      // nature re-decides what is kept wild: re-finalize (the expensive base
      // is cached) and repaint the wash; other forces only move the forecast
      if (!base || baseSeed !== genesis.seed || genesis.nature === lastNature) return;
      const t = finalizeTerrain(base, genesis);
      summary = terrainSummary(t);
      lastValid = t.valid;
      lastNature = genesis.nature;
      world?.setProtected?.(t.protected);
      placeSurvey(t);
    },
    onBegin: (genesis) => {
      const wrap = root.querySelector(".panel-wrap");
      if (wrap) wrap.classList.add("leaving");
      writeGenesisToUrl(genesis);
      window.setTimeout(() => {
        root.innerHTML = "";
        root.style.pointerEvents = "none";
        beginInPlace(genesis);
      }, 550);
    },
  });

  // Begin continues in the same scene: the preview world gains the city,
  // the instruments, the pace, and the keys.
  function beginInPlace(genesis: Genesis): void {
    if (!world || !base) {
      startRun(genesis, 0, "harbor");
      return;
    }
    const w = world;
    w.setProtected?.(null);
    w.setSurvey?.(NaN, NaN, NaN);
    const city: CityState = create(genesis);
    w.setCity?.(city, (s: CityState) => step(s), () => showFlyHelpOnce(root));
    w.setYear(0, false);
    (window as unknown as { __urb: World }).__urb = w;

    let pacer: Pacer | null = null;
    const instruments = mountInstruments(root, city, {
      onPace: (p) => {
        pacer?.setPace(p);
        instruments.setPace(p);
      },
      onResumeCinematic: () => w.resumeCinematic?.(),
      onSun: (t) => w.setSunOverride?.(t),
      onNewCity: () => {
        // a restart, not an edit: same genesis, panel again, editable
        writeGenesisToUrl(genesis);
        window.location.reload();
      },
    });
    pacer = startPacing(w, city, false, instruments);
    instruments.setPace(pacer.current());

    const onKey = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.key >= "0" && e.key <= "4") {
        const p = PACES[Number(e.key)];
        pacer?.setPace(p);
        instruments.setPace(p);
      } else if (e.key.toLowerCase() === "p") {
        pacer?.togglePause();
        instruments.setPace(pacer?.current() ?? 1);
      }
    };
    window.addEventListener("keydown", onKey);
  }
}

/** One line of camera help, the first time the user flies, once per session. */
function showFlyHelpOnce(root: HTMLElement): void {
  try {
    if (window.sessionStorage.getItem("urb.fly-help") === "1") return;
    window.sessionStorage.setItem("urb.fly-help", "1");
  } catch {
    // sessionStorage denied: still show it this once
  }
  const help = document.createElement("div");
  help.className = "fly-help";
  help.textContent =
    "W A S D to move · Q down, E up · Shift fast, Ctrl slow · wheel sets speed · Esc releases the look";
  root.appendChild(help);
  requestAnimationFrame(() => help.classList.add("show"));
  window.setTimeout(() => {
    help.classList.remove("show");
    window.setTimeout(() => help.remove(), 500);
  }, 8000);
}

boot();
