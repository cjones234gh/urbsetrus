# Status

Phase: 8 (Polish and acceptance) — complete. All eight phases checked.
App: runnable — `npm install`, `npm run dev`, open the printed URL: the launch
panel over a live coast, four curated coasts + survey a seed, forces, forecast,
Begin walks year 0 on that coast; top bar, pace keys, fly, drawer, sun, New
city all work. `npm test` passes (64 tests) and `npm run build` succeeds. Full
runs to completion: 220–412 ms (< 1.0 s). README tells the story and the
forces; heroes live in `docs/images/`.
Node: v26.14.0 (≥ 22 confirmed).
Last updated: 2026-12-17 (Phase 8 verified — four named coasts curated and
picked as default, invalid-coast path proven, full-run times recorded, README
and hero set written, all seven photo questions answered in the journal;
64 tests green, build clean)

## Phases

- [x] 0. Preconditions — Node v26.14.0 recorded.
- [x] 1. Skeleton — package/ts/vite/vitest, canvas, gitignore confirmed,
  journal created, `npm install` / `npm test` / `npm run dev` all work.
- [x] 2. Terrain — deterministic generator (mean 129 ms / max 141 ms), derived
  fields, protection, harbor pocket, first road, principal axis. Seeds 1–30:
  30/30 valid at default nature. Smallest valid test seed = 1.
- [x] 3. Simulation — create/step/run, hash, metrics, forecast, presets. All
  five presets pass every spec assertion at seed 1; full runs 0.59–0.75 s each
  (< 1.0 s, asserted); `npm test` green at 59 tests. See journal for tunings.
- [x] 4. Landscape (beauty gate) — Sky + sun + IBL, terrain shader, water,
  fog, hero camera; `artifacts/screenshots/hero-aerial.png` (seed 1, year 118)
  passes the bay/plain/snow photo questions with water darker than sky. Coast
  accepted before any building. See journal for the skirt/z-fight/RGBA8 work.
- [x] 5. City, traffic, growth — roads/buildings/trees/traffic renderers +
  `cityLayer` orchestrator; construction draw-on and per-id height tweens;
  authored sun with shadow rig (2×2-PCF, sun-dir VS bias). Exit frames from
  one aerial camera: `y1-aerial-01` (short road, outpost, no downtown),
  `glass-done-aerial-02` (blue curtain-wall towers) and `garden-done-aerial-02`
  (warm timber cottage grid) read as different cities. 59 tests green. See
  journal for the road-on-sea and fluted-cliff work.
- [x] 6. Launch panel — instrument UI bound to genesis (tokens exact, fonts
  vendored OFL), live coast behind it in the hero framing, seed regenerates +
  survey mark moves, nature wash, forecast reacts to every force (probed),
  Begin locks the forces, writes `g`, and continues in the same scene — year 0
  at once, years 0–2 at 4 s, then 1 y / 2 s; a bare `g` refresh returns the
  filled panel, only `at`/`shot` autoplay. See journal for the arc, sun, and
  capture-tool work.
- [x] 7. Instruments, time, cinematic camera — thin top bar (year, status,
  pop, pause/1×/4×/16×/64×, Instruments; keys `0`–`4` and `P`), 380 px glass
  drawer (measured metrics with glosses, SVG population sparkline, land-use
  stacked bar, morphology, inert genesis, sun slider + Authored, Resume
  cinematic, New city), keyboard fly that yields the cinematic with a
  once-a-session help line, completion statuses shown from the model. See
  journal for probes.
- [x] 8. Polish and acceptance — four curated coasts (Saltwedge / Notchwater /
  Herringholm / Serpentreach) named from looked-at aerials, differing in bay,
  island, and river; Saltwedge default (widest plain, the judged hero coast,
  and the valid test seed). `src/sim/maps.ts` + panel radiogroup wired;
  invalid-coast path proven with a fabricated coast (0/600 seeds fail
  naturally). Full runs 220–412 ms recorded; README + `docs/images/` hero set
  written; all seven photo questions answered. 64 tests green, build clean.
  See journal.

## Deviations

- Phase 2 harbor pocket (see journal): the sea/riparian/wedge buffers never
  remove every shore-adjacent developable cell, so "a harbor cell exists" holds.
  Implementation detail; no acceptance rule weakened.
- Tooling pin only (not a spec change): `typescript` pinned to the stable 5.9.3
  `tsc` instead of registry `latest` 7.x — see the journal.

## Curated maps

Not chosen yet (Phase 8). Terrain seeds 1–30 are all valid; curation will pick
four by looking at the rendered coasts.

## Blocked on the human

Nothing. Node is present and sufficient; the registry is reachable.
