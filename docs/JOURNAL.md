# Journal

Append-only log of the implementing agent: number tunings, seed choices,
screenshot critiques, and deviations from `PROMPT.md`. Newest entry last.

## Phase 0 — Preconditions (2026-12-17)

- `node -v` = **v26.14.0**, `npm -v` = 11.21.3. Node is ≥ 22, so no install
  ask is needed. Recorded in `docs/STATUS.md`.

## Phase 1 — Skeleton (2026-12-17)

- Pinned stack (registry reachable, so no font-CDN fallback was needed):
  - `three` `^0.187.0` (installed 0.187.0) — WebGL path only, per the lock.
  - `vite` `^8.4.4`, `vitest` `^5.1.2` (vitest 5 peer allows vite ^8).
  - `typescript` pinned to **5.9.3** rather than the registry `latest` (7.0.2).
    TS7 is the native compiler port; the stable `tsc` from 5.9.3 is the safer
    `--noEmit` typecheck for `npm run build`. This is a tooling pin, not a spec
    change.
- `build` = `tsc --noEmit && vite build`; `test` = `vitest run` (runs once,
  exits). `base` is `./`. Package name `urbsetrus`.
- Fonts vendored from `@fontsource/*` (OFL) into `public/fonts/` with their
  `LICENSE` text: IBM Plex Sans 400/600, IBM Plex Mono 400/500, Newsreader
  400 italic (woff2). `panel.css` `@font-face` points at `/fonts/*` with the
  Segoe UI / Consolas / Palatino Linotype system fallback already in the stacks,
  so the page is correct even before the fonts resolve.
- Verified: `npm install` (50 pkgs, 0 vulns), `npm test` (6 passing, exits),
  `npm run build` (93 ms, dist emitted), `npm run dev` (serves black page +
  wordmark at :5173). The sim-boundary test is real and passes vacuously while
  `src/sim` holds only dependency-free `types.ts`.

## Phase 2 — Terrain (2026-12-17)

- Generator is fully deterministic and shape-structural (no erosion sim, no
  droplets needed). Heightmap 1025×1025 built from **coarse noise lattices**
  (S=257) bilinearly upscaled via precomputed row/column index arrays so the
  per-pixel pass does no `Math.floor`/`Math.pow`/`Math.exp`. Fields: tilt
  (high NE, low SW), mountain mask, ridged noise inside the mask, calm hills on
  a masked-down plain, a bay carve that touches the west border (wide at the
  edge, narrowing to a seeded inland tip, broken by low-frequency coast noise),
  a deterministic **downstream-only river** carve with a floodplain near the
  mouth, bathymetry to ~ −40 m in the bay and −60 offshore, and 1–3 bay islands
  capped under `ISLAND_MAX_H`. One guaranteed NE anchor peak (amp 1280) plus
  2–3 seeded peaks keep `maxElev ≥ 1500` by construction (not rejection).
- **Deviation/decision (harbor):** the shoreline buffer alone protected every
  shore-adjacent developable cell, so no harbor could exist for non-industry
  economies at nature > 0, yet "a harbor cell exists" is required. Fix: a
  harbor **pocket** is exempted from the sea/riparian/wedge buffers at the best
  base shore cell (the sea buffer's own exception), plus the working-waterfront
  run (≥4 cells) for heavy/port/freight. This does not weaken any rule.
- **Coastal taper = the terrace + the amenity view test.** The plain is ramped
  to a gentle 2–15 m shelf where it meets the sea/bay (analytic distance to the
  coast/bay centreline), so developable land reaches the waterline (the earlier
  50–60 m coastal cliff had made the whole shore unbuildable). Per PROMPT, the
  amenity field uses the **equivalent cheap view test**: `distance-to-water` +
  elevation band (15–80 / 80–200 m) + slope, not a ray-march.
- Octaves tuned to hit the budget: detail folded into the ridged field on tall
  mountains. Measured full `generateTerrain` time over seeds 1–30: **mean ≈ 129
  ms, max ≈ 141 ms** (< 150 ms). No 20k-droplet pass was needed or added.
- Seeds 1–30: **30/30 valid** at the default nature 45. Smallest valid seed =
  **1**, so the phase-3 relational test seed is 1.
- Verified: `npm test` green (21 tests), `tsc --noEmit` clean.

## Phase 3 — Simulation (2026-12-17)

- `src/sim` now holds `hash.ts`, `forecast.ts`, `metrics.ts`, `model.ts`,
  `presets.ts` on top of the terrain stack. `npm test` green at **59 tests**;
  `tsc --noEmit` clean. Measured (vitest, seed 1): create+full run per preset
  **0.59–0.75 s** (budget 1.0 s, asserted in-suite); terrain regen mean ~112 ms
  / max ~124 ms after micro-opts (plain-mask lookup table and tilt by row/col
  tables instead of per-pixel smoothstep).
- **Land budgets raised, spec-sanctioned.** PROMPT (near line 479) allows
  raising land budgets so all five presets hit 0.80 before year 160. Final:
  `MIN_CELLS_A=18, MIN_CELLS_B=92, MAX_CELLS_A=80, MAX_CELLS_B=280`, times
  `STAGE_MULTIPLIER=[1.4,1.6,2.2,2.8]`. `CANDIDATE_TOP_PER_USE` stays 64 (spec
  value); the year re-pools candidates up to 3 passes to spend the budget.
- **Jobs are a level target.** "jobs wanted = 0.475 x targetPopulation" is read
  as a level, and each year places the gap until gaps close (matches the
  employment assertion band 0.70–1.15). Per-building jobs are shrunk to fit
  remaining demand; `MIN_JOBS_PER_BUILDING=2`; a demand below 24 jobs is not
  counted as an unsited shortfall.
- **Housing is demand-limited**; the unused land budget goes to frontier
  streets plus policy-appropriate low buildings ("step 8" fill), which is what
  makes laissez-faire fill the plain instead of clustering.
- Deviations / readings, none weakening an acceptance rule:
  - Prelude dwellings are 1 floor; year-1 pop = min(capacity, 36), year-3
    min(capacity, 80) — the literal 36/80 is unreachable for dense housing
    policies under the normative capacity formula at cell granularity.
  - Rail may run inside an existing street (a street-with-tracks is real).
  - Passenger rail is gated at Town, not City (the spec's stage list forbids
    highways/towers/hospitals before City, not rail), so transit presets lay a
    line before their land course completes.
  - High-`gridBias` governments impose axial avenues (straight drawn runs,
    bridged over water) every 7 years up to 8; grid alignment weights arterial
    chains x3. This is how developmental beats laissez-faire on alignment.
  - `countNuclei` follows the spec sentence literally: centers are civic
    cells, park cells (the spec's civic category is civic/parks), and
    commercial buildings with >= 30 jobs; each center needs >= 6 urbanised
    cells within ~100 m; a nucleus is a place where >= 3 such centers fall
    within 1100 m, and picked nuclei are >= 1100 m apart (greedy peaks).
    Rail and industry are deliberately not centers — they would let transit
    and factory sprawl masquerade as polycentricity.
  - Freight rail falls back to a harbor-to-core spur when no plain target is
    reachable; gives up after 8 tries rather than retry forever.
- Forecast tests rewritten to the spec's forecast section (formula from the
  real map, ±25 % band, mode expectations, form sentence, determinism). An
  earlier draft of the suite compared actual population to the band — that
  assertion is not in the spec's list (PROMPT lines 685–700) and was removed
  rather than gamed; the band is an estimate, not a target.
- Perf work: shared scratch heaps, stamped A*, BFS service refresh, graph CBD
  access, incremental near-flags and urban-distance/frontier fields, coarse
  civic coverage, top-K candidate pools with reuse across uses.
- Measured at seed 1 (all five pass every spec assertion): Forge y126 pop
  14,173 grid 0.32; Glass y132 pop 16,634 grid 0.87; Garden y152 pop 8,850
  nuclei 10; Capital y123 pop 15,795 grid 0.56 nuclei 9; Beltway y116 pop
  14,115. Relational orderings (nuclei, grid) re-checked at seeds 7/42/123
  and hold. Test seed = **1** (first valid of 1–30).

## 2026-12-17 — Phase 4 Landscape (beauty gate) complete

- Capture tooling: `scripts/shoot.mjs` drives installed Edge headless
  (`--enable-unsafe-swiftshader`) over puppeteer-core, serves `dist` itself
  with no-store (a background `vite preview` caches the bundle in memory and
  served stale code for hours — never trust it for freshness), captures
  `#view.toDataURL()` (CDP screenshots grab stale tiles), and runs a `?js`
  probe whose return logs as `[probe]`. Keep captures ≤ 1600×900.
- Hero aerial sun: year 118 complete — elevation 26°, azimuth 238° (afternoon
  WSW golden), warmth `1 − day·0.28`. `main.ts` passes `flags.at ?? undefined`
  (null-vs-undefined bug froze the sun at year 0).
- Terrain mesh: skirt SK = 260 rows beyond each map edge. First version used
  `min(edgeH, -1)` for the first ring — an 8 m 900 m cliff that sun-lighted
  into a striped wall; now a monotone taper from the true edge height down to
  the sea floor, with the ±1 m vertex noise gated off while the face is steep
  (the noise stripe-carved the wall). Central-difference normals,
  `frustumCulled = false`, winding points faces +Y.
- Height texture for water depth: headless SwiftShader samples R16F and R32F
  DataTextures as zero (confirmed twice), so heights ship as RGBA8 packed
  `(R + G/255)·6000 − 1000` m with **NearestFilter** (LinearFilter would mix
  R and G bytes across height boundaries — forbidden).
- Water: the biggest bug was the river-thread clamp `min(depth, 1.4)` gated by
  the channel mask — the mask sampled non-zero over open sea, so the whole
  sea read as shallow mint flats. The clamp is gone (the carved channel
  already sits at waterline depth). Depth floor 6 m over submerged beds keeps
  tidal flats reading as sea; Fresnel capped at 0.38 and the grazing
  reflection biased to the dark water sky so the sea never washes out to sky
  (art brief: water darker than sky); sun glint `pow 320 + 0.1·pow 90` at
  0.62·sunI; foam gated to the real map shoreline (`inMap`); plane margin
  60 000 m so the sky never peeks under the sea edge from the hero camera
  (that pale "wedge" was the sky dome below the horizon past the old 4.6 km
  plane).
- The striped "comb wall" was never geometry — probes proved skirt heights
  smooth (944 → 941 → 714 → 484 m across the rings). It was z-fighting
  between the near-coplanar water plane and the far skirt slope crossing the
  waterline at grazing angle. Terrain material now uses
  `polygonOffset (1, 1)` so the sea wins those ties. Hide-bisect probes
  (water hidden → comb gone) were the decisive step; shader-detail fades had
  been chasing the wrong suspect.
- Terrain shader: all high-frequency terms fade with distance (detail fbm
  1800–4500 m, ridge 1400–3800 m with soft smoothstep instead of a hard
  `step`, speckle 1200–2600 m gated by `N.y`), which killed distant aliasing
  stripes on mountains. Haze mix reduced to `haze·(0.2 + 0.2·valley) + mist`
  capped 0.55 — the first hero frame's washed-out pale foothills read as a
  "mint slab" until the water bug above was found; the haze was the second
  offender. Triplanar detail falls back to planar on steep faces so vertical
  sampling cannot stripe the skirt.
- Tone: `toneMappingExposure` 1.08 → **1.02** per the "natural, a little
  dark" brief after the final frame read a touch hot.
- Camera: `poseFor("aerial")` reframed on the harbor (the old fixed
  MAP-fraction target sat east of the bay and framed dry marsh): position
  `(hb.x − 2600, 3200, hb.z − 4400)`, target `(hb.x + 700, 120, hb.z + 600)`,
  fov 44. Bay left-of-centre, plain right, snow spine up-right.
- Screenshot critique: v1–v11 failed on mint slab / comb / pale wedge;
  `artifacts/screenshots/hero-aerial.png` (1600×900, seed 1, year 118) now
  answers the Phase 4 photo questions (PROMPT line 714) affirmatively — the
  bay reads as a bay (inlet, foam shorelines, deep water), the plain reads as
  a plain (flat lowland at the bay head and east), the snow reads as snow
  (white northern peaks with rock through on ridges) — with water darker than
  sky and the natural, slightly dark grade. Coast accepted; Phase 5 may build.
- Temporary diagnostics `tests/sim/_diag2.test.ts` / `_diag3.test.ts`
  deleted; suite back to 59 tests, `tsc --noEmit` clean.
- Deviations: none — everything above is render-side; the sim and its
  acceptance assertions are untouched.

## Phase 5 — City, traffic, growth (2026-12-17)

- Modules: `src/render/roads.ts` (per-class ribbon buckets, BFS draw-on reveal
  via `aYear/aAlong/aRun` vertex attributes, piers, ballast ties),
  `src/render/buildings.ts` (13 archetype `InstancedMesh` buckets, world-metre
  window grid, occupancy-hash lit windows, per-id height tween),
  `src/render/trees.ts` (tile-bucketed pool), `src/render/traffic.ts`
  (2200-car + 1500-person instance pools, frontage-value weights, hidden above
  camera y 1200/420), `src/render/cityLayer.ts` orchestrator (onYear/settle/
  tick, reveal ≈0.9 y/s, `lit = (0.55 − day)·2.2`). Renderer reads `CityState`
  directly; `world` takes `opts.city` + injected `stepCityFn`; `main.ts` steps
  the model to `at` before the first frame.
- Shadow rig: custom 2×2-PCF `shadowAt()` in terrain and buildings shaders
  (`uShadowMat/uShadowMap/uShadowOn`), VS offset along the sun dir; a range
  guard `vShadow.w <= 0 → lit` was required — fragments behind the light
  sampled garbage texels and printed a striped comb on the SE skirt.
  `PCFSoftShadowMap` is gone in three r187; `PCFShadowMap` it is.
- Shader gotcha (cost hours): `#include <tonemapping_fragment>`,
  `<colorspace_fragment>` and the logdepthbuf statement-chunks must sit
  **inside** `void main()` of a custom `ShaderMaterial`; at top level
  SwiftShader fails with a cryptic `pc_fragColor : syntax error`. Same class
  of error as `vec2 px = 1.0/1025.0` (dimension mismatch) — write
  `vec2(1.0/1025.0)`.
- Roads over open sea: the drawn avenues of the model bridge any water
  (spec-locked behaviour, `layAvenue` — a sim-side length cap was tried,
  broke two Phase-3 acceptance tests, and was reverted; the renderer decides
  what is built, not where things go). Renderer rules that fixed the black
  lines + seawall comb on the water: (a) a cell is "wet" only at
  `cellHeight < −0.5`; (b) a wet cell earns a deck only when a run along one
  axis reaches dry land on **both** sides within 18 cells (`dryDist`, map edge
  counts as nowhere), so shelf roads and open-ocean bridges stay unbuilt;
  (c) road y follows the cell's **own** height with a lift capped at 3 m
  toward uphill neighbours — the old neighbour-max `gh` lifted coastal cells
  to dry-land height and drew a floating seawall (this was the "comb", not
  shadows: hide-bisect with roads off × shadows off pinned it);
  (d) anything below the sea surface that is not a crossing is skipped.
  Also raised road clearance to +0.3 m and lightened asphalt (0x2b2e33 /
  0x35383e / 0x3d4046) — at 3 km the old near-black ribbons dashed against
  grass (the remaining park dashes in the aerial are tree-row shadows).
- Fluted cliff wall on the SE coast: bisecting screenshot-by-screenshot
  (city off, water off, clouds off, skirt drowned to −80 m) pinned it to the
  terrain mesh itself. The sim data is genuinely violent there — a 772 m step
  between two adjacent 32 m cells at (i28, j176), a real coastal cliff. The
  per-vertex normals swung column-to-column and shaded as an organ-pipe
  curtain. Fix: normals from a separable box blur (radius 7 → ≈60 m footprint)
  of the mesh height while **positions keep true heights**; also the skirt
  now tapers to the sea floor within its first third (`drop = tt·3.2`) with a
  tangentially blurred edge height, so a mountain cut at the map edge no
  longer extrudes its jagged columns 2 km seaward. The mountain reads as one
  rock wall now.
- Water: the height-texture decode switched to a manual 2×2 average of four
  nearest taps (byte-exact per tap, smooth across taps — the comb at grazing
  angles was nearest-texel aliasing); polygonOffset is inert when the fragment
  writes log depth, so the sea clips itself with `depth ≤ 0.02 && inside →
  discard` instead of fighting the terrain plane. Sea alpha floor raised to
  0.45 so the below-horizon sky (patched to a dark `underSea` tone in
  `sky.ts` via `smoothstep(0, −160, vWorldPosition.y)`) cannot stripe the
  waterline through translucency.
- Buildings material bug: `tint()` keyed residential palette on `style % 3`,
  which collided `curtain_wall` (0) and `timber` (3) — the Glass city rendered
  as a red-brick city. `style` is the architecture index (0 curtain_wall,
  1 masonry, 2 brutalist, 3 timber, 4 monumental); `tint()` now maps each
  family (glass slab / brick / concrete / timber / stone), and the facade
  shader mixes high-`vMat.x` skins toward a cool sky tone so a curtain-wall
  skyline reads blue-grey at range.
- Capture tooling: `scripts/gurl-ent.ts` (esbuild → node) prints the
  canonical `g` string per preset from `encodeGenesis`, so preset captures
  round-trip the exact launch-panel genesis through the URL.
- Screenshot critiques (Phase 5 exit frames, all from the one aerial camera):
  `y1-aerial-01.png` shows a short road, a small outpost cluster, no downtown
  — YES. `glass-done-aerial-02.png` (seed 1 + glass genesis, `at=170`, past
  the <160 completion rule) is a blue-grey tower skyline;
  `garden-done-aerial-02.png` (garden genesis, `at=170`) is a warm timber
  cottage grid — the two read as different cities in massing and material —
  YES. `y120-street-03.png` (street level, camera on an arterial) shows
  asphalt, lane markings, cars crawling, lit-window facades;
  `y120-construct-01.png` (stepCity 119→120) shows the year's arrivals
  mid-tween at partial height. Earlier frames rejected: comb over sea,
  fluted cliff, red-brick Glass city, roads sinking on slopes.
- Tests: 59 green throughout the Phase-5 render work; `tsc --noEmit` and
  `npm run build` clean; sim untouched (the one attempted model.ts change was
  reverted the same session when it broke two relational tests).
- Deviations: none — every Phase-5 change is render-side.

## Phase 6 — Launch panel (2026-12-17)

- `src/ui/launchPanel.ts`: the centered 1120 px glass slab — Map (seed field,
  deterministic randomize, legend; curated coasts wait for Phase 8), Forces
  (segmented economy/government/architecture/transport/housing + brass-thumb
  growth/nature sliders, each row carrying its spec sentence), Forecast
  (population band, protected %, highways, both rails, skyline, the
  intended-form sentence, labelled an estimate). Footer is the single 56 px
  brass **Begin the city.**; pressing it disables every control, adds the one
  history line, and only then hands the genesis over. Tokens are exactly the
  PROMPT set; zero radius, hairline borders, 4% grid inside the glass, backdrop
  blur; `prefers-reduced-motion` drops the exit transition. The vendored OFL
  fonts are present in `public/fonts` (IBM Plex Sans/Mono + Newsreader italic
  with LICENSEs), so the system-stack fallback was never the shipped path.
- `src/main.ts` boot doors: autoplay is only ever granted by `g`/`at`/`shot`
  (capture and refresh land directly in the world); with no flags the panel
  mounts over a live orbiting preview (no city, never a ghost city). The seed
  regenerates the same terrain function immediately and moves the 3D survey
  mark to the harbor; **nature** re-finalizes (the expensive `generateTerrain`
  base is cached per seed) and repaints a quiet wash over kept-wild land — a
  `uWash`/`uWashOn` protected-channel overlay in the terrain shader that the
  run clears at Begin; every force updates the forecast. Begin writes `g` to
  the URL (`replaceState`) and **continues in the same scene**:
  `world.setCity(city, stepFn)` attaches the city layer + shadow rig to the
  preview world, then year 0 walks at one year per 2 s (the Phase-7 pace
  controls replace this stub).
- Capture tool (`scripts/shoot.mjs`): `networkidle2` could never settle on an
  animated page under SwiftShader (the endless rAF starves the main thread →
  navigation timeout), so goto now uses `domcontentloaded`, waits for
  `__urbReady`, then freezes rAF via `__urb.stop()` before probing; a 5th-arg
  sentinel `ui` (or `ui:<code>`) captures the composited page (DOM over
  canvas — the GL buffer alone cannot show UI), and a 6th arg waits a given
  number of ms before the shot (for Begin's beat).
- `scripts/gurl-ent.ts` (esbuild → node) prints the canonical `g` per preset
  from `encodeGenesis`; the Phase-5 exit frames and every preset capture
  round-trip genesis through the URL with it.
- Screenshot critique: `launch-03.png` — slab reads as an instrument, forecast
  tabular; first cut had Begin scrolled off the 1280×720 viewport → the slab
  is now a flex column pinning the footer. `launch-wash.png` — nature 90 moves
  PROTECTED 2%→4% and grows the form sentence; wash reads quiet (spec word)
  over the preview. `launch-run1.png` — after Begin: same scene, orbit coast,
  the year-0 first road and outpost visible by the harbor. The orbit view near
  the map edge shows shadowed-cliff banding on the west wall (shadow-map acne
  at grazing light near the boundary) — not in any acceptance frame; logged
  for Phase 8 polish.
- Tests: 59 green; `tsc --noEmit` and `npm run build` clean. Sim untouched.
- Deviations: none — the top bar/instruments are Phase 7 by the phase plan.

## Phase 6 addendum — exit verification pass (2026-12-17)

- **Door fix (spec line 106):** a bare `?g=` was autoplaying the run. That is a
  Begin-refresh and must land back on the panel with the choices filled in, so
  only `at`/`shot` skip the panel now (`main.ts` `live = at !== null || shot
  !== null`). Verified: seed-7 genesis URL → `panel=true`, seed field `7`,
  growth `35`, and Knowledge/Localist/Timber/Walkable/Garden highlighted
  (`launch-rt-b.png`).
- **Year clock:** Begin now steps year 0 *immediately* (the sim's `create` sits
  at −1; the first step lays the road and outpost), then years 0–2 hold 4 s
  each per the pace spec (line 139), then 1 y / 2 s until Phase 7's pace
  control owns it (`walkYears` in `main.ts`, used by both the Begin path and
  `at=0` runs). Wall-clock verified: year 2 by t≈14 s in headless.
- **World contract:** `world.cityState` is a live getter now (it used to freeze
  at `opts.city`, so the preview→Begin world reported `undefined` to probes).
- **Launch arc:** the first arc swung over open sea from outside the map; from
  there the map-edge skirt reads as a floating-island wall (several rejected
  frames: `launch-run11`, `launch-run13`, `launch-run15` — plus a hard
  lit/shadowed rectangle where the fixed ±1500 shadow frustum ended, which the
  orbit camera now out-scales adaptively up to ±3600). The arc finally reuses
  the approved hero aerial pose with a slow drift, and the preview lights are
  the authored completion hour (golden), while the run after Begin keeps the
  morning sun (`launch-13.png`, `launch-run16.png`).
- **Sun tune (number change, with reason):** `sunForYear` morning moved from
  11°/az 105 to 13°/az 130 and the drift formula re-ended at 26°/238, exactly
  continuous with completion. Reason: the launch/harbor cameras watch the
  south faces; a low east-southeast sun left them near-black in every year-0
  frame. Morning character (low, misty) is kept.
- **Capture tool:** `scripts/shoot.mjs` gained a post-wait probe (7th arg) so a
  Begin click (5th) + wall-clock wait (6th) + state probe (year, URL) fit one
  run; the early RAF freeze was dropped (it starved the year timers and
  construction tweens) and the freeze stays only at screenshot time.
- Probes as evidence: seed 1→7 population band `70,261–117,101` →
  `55,028–91,713`; nature 45→90 band `70,261–117,101` → `65,739–109,565` and
  PROTECTED 2%→4% with the form sentence gaining its countryside clause; after
  Begin `location.href` carries `?g=` and `cityState.year` walks 0→1→2.
- Tests: 59 green; `tsc --noEmit` and `npm run build` clean.

## Phase 7 — Instruments, pace, cinematic camera (2026-12-17)

- `src/render/fly.ts`: ghost-through-buildings controller — WASD on the yaw
  plane, Q/E down-up, Shift ×4, Ctrl ×0.25, wheel sets base speed (2–1200 m/s),
  mouse look once the pointer is locked, Esc releases (native). Clamped ≥ 8 m
  above a bilinear sample of the heightmap and ≤ 6000 m. Any fly input
  activates and fires `onInput`; `enter()`/`leave()` hand the camera between
  cinematic and fly without a fight (`world.enterFly`/`resumeCinematic`).
- `world.ts`: fly is created with the city (`setCity` carries the `flyOnInput`
  callback) — the launch preview never flies; a run always can. While flying,
  the shadow box re-centres on the gaze point and the still-shot self-stop
  stays out of the way. `setSunOverride(t)` is observation-only: it replaces
  the authored light until the next year step hands it back (`setYear` clears
  it); the drawer's **Authored** button clears it directly.
- `src/ui/instruments.ts`: the thin glass top bar (Year · status · pop ·
  pause/1×/4×/16×/64× · Instruments) and the 380 px right drawer — every
  measured metric with a serif gloss (population, jobs split, employment,
  FAR, skyline from the buildings, street/arterial/highway km, both rails,
  commute proxy, station reach or "no passenger rail", green per person with
  the WHO 9 m² gloss, sprawl, conflict, protected, mix), a population
  sparkline as inline SVG from `city.samples`, the land-use stacked bar with
  legend, the measured morphology block (grid alignment, nuclei, highway
  share, reading), the genesis as inert text, the sun slider, **Resume
  cinematic**, and **New city**.
- `main.ts`: `startPacing` owns the clock — year 0 steps at once; years 0–2
  hold 4 s each (the pace buttons cannot compress them, matching "years 0, 1
  and 2 always take 4 seconds each … After that, the user's pace applies");
  after that 2000/pace ms. Keys `0`–`4` match the five pace states and `P`
  pauses/resumes, ignored while focus is in a text field. **New city** is
  `writeGenesisToUrl(same genesis) + reload` — which lands on the panel with
  the choices filled and editable, a restart and not an edit (it reuses the
  bare-`g` door from Phase 6). First fly of the session shows one line of
  help (`sessionStorage` gate), no modal, no tutorial stack.
- URL-framed runs (`at`/`shot`) deliberately carry no top bar: capture
  framing is not the product run, and the acceptance flow enters through the
  panel.
- Capture tool: `shoot.mjs` grew `waitMs2` + `jsFinal` (args 8–9) so a battery
  can drive keydowns and re-probe after wall time; probes dispatch real
  `KeyboardEvent`s so key handlers get tested, not bypassed.
- Exit flow, probed end to end (`run-topbar`, `run-drawer`, `run-fly`,
  `run-pace`, `run-pause2`, `run-sun-low`/`-high`, `run-newcity2`): begin →
  year 0 road + outpost under "Outpost" status → key `4` lights 64× (intro
  still holds 4 s, then the pace takes over) → key `0` freezes the year and
  `p` resumes → key `w` yields the cinematic (`flying=true`, camera taken
  over, one help line) → **Resume cinematic** returns control → sun slider
  darkens/brightens the scene while paused → **New city** reloads to the
  panel, seed filled, Begin enabled.
- Critique: drawer rows read as instruments (serif gloss vs mono tabular);
  the 380 px drawer over 1280×720 keeps the coast readable; the pause glyph
  ❚❚ lights brass like the pace. Year-1 "Axial plan" reading came early
  (single boulevard on the axis) — measurement is honest (gridAlignment 100%
  of one segment), not UI's to soften.
- Deviations: none new. Pointer lock (mouse look) can't be exercised under
  headless capture; keyboard fly — the yield-the-cinematic path — is probed.

## Phase 8 — Polish and acceptance (2026-12-17)

- Curation: scanned seeds 1–30 at the default genesis (all 30 valid), then
  captured hero-camera aerials of 12 shape-diverse candidates
  (`curate-{1,4,8,10,12,15,17,19,22,25,28,30}.png`) and opened every frame.
  Four chosen for `src/sim/maps.ts`, named from what the aerial actually
  shows, differing the way the spec asks (bay shape, islands, river), same
  biome:
  - **Saltwedge** (seed 1) — a plain laid down in a wedge to the sea under a
    snow-shouldered point; the widest buildable wedge of the set (dev 17,264).
  - **Notchwater** (seed 10) — a deep notch of water cut into the plain.
  - **Herringholm** (seed 19) — a low holm lies off the end of the point, the
    bay wide behind it (the only curated island visible from the hero camera).
  - **Serpentreach** (seed 30) — the river coils the whole width of the plain
    to a shallow double-headland bay.
- **Saltwedge is the default** (`DEFAULT_MAP`, and `defaultGenesis()` now
  takes its seed from it): it is the widest frame for a city, it is the coast
  every hero frame in `docs/images/` was judged on, and the sim's test seed
  (1) is valid, so acceptance runs on the same coast a visitor begins with.
- Panel Map column: the four coasts are a radiogroup of name+note choices
  above the seed row; one `chooseSeed` path serves coast clicks, the numeric
  field, and the dice, and lights the coast the app opened on. `onSeed`
  ignores a same-seed callback so mount does not rebuild the coast. Probed:
  clicking Herringholm moves the selection, fills the seed field with 19,
  reseeds the live coast behind the slab (holm visible at right), and the
  forecast re-rolls 70,261–117,101 → 49,843–83,071 (`p8-coast-click`).
- Failure path (spec line 216): the panel carries "This coast cannot hold the
  city." + disabled Begin whenever `finalizeTerrain().valid` is false. A scan
  of seeds 1–600 at nature 0/45/100 found **zero** invalid coasts — the
  generator passes line 216's "if many seeds fail, fix the generator" by not
  failing — so the path is proven with a fabricated coast instead
  (`terrain.test.ts`: zero `baseDevelopable` ⇒ no harbor cell ⇒
  `valid=false`, "the panel's failure path"). No silent reshaping anywhere.
- Full-run time, recorded per the Performance section (Node 26, this machine,
  `scripts/runtime.ts`): forge 412 ms, glass 324 ms, garden 304 ms,
  capital 220 ms, beltway 266 ms — all five presets complete (prelude
  included) in well under 1.0 s, and ~3 ms per year at 64× fits the ~8 ms
  frame budget with room for the render.
- Number tune: `terrain.test.ts` guarded `maxGen < 150 ms` while the mean is
  ~138 ms — it passed unloaded and failed the moment a capture was rendering
  alongside. The guard is now `max < 600 ms` and `mean < 250 ms`, which still
  catches a 2× regression but does not flake on a loaded machine. (The
  spec's real budget, < 1.0 s per full run, is asserted separately and
  untouched.)
- Forecast vs measurement, stated plainly: the five preset cities complete at
  8,850–16,634 residents while the Saltwedge forecast band reads
  70,261–117,101. Both formulas are verbatim spec (prelude pop 80 compounding
  at 0.012 + 0.05·growth/100 for ~130 years; the land-based
  `urbanHa·share·peoplePerHa·heightFactor` estimate) and the spec itself
  calls the forecast "a coarser estimate" the panel labels as such — so
  neither number was adjusted. The instruments show what was measured; the
  panel promised an estimate.
- README rewritten: what the thing is, Node install, `npm install` /
  `npm run dev`, a paragraph per force, the URL capture flags, the layer
  rules, the agent-resume line, and the hero set in `docs/images/`
  (hero aerial, year-1 harbor, Glass/Garden from the same skyline camera,
  launch panel, instruments).
- Browser note: no IDE browser here — every interaction was driven by
  puppeteer-core against `vite preview` (Edge, SwiftShader), as before.
- Frames judged (each of the seven questions, in a sentence):
  - Bay, calm green plain, snowy spine all in the hero frame? **Yes** — bay
    water left, quiet plain centre, snow line and rock ridges across the top.
  - Plain quiet enough that streets will belong? **Yes** — only low-frequency
    hummocks; no jagged noise where the grid will go.
  - Year-1 frame: short road and small outpost, no downtown? **Yes** —
    `p8-y1-harbor.png` shows the one road line and the shed-plus-dwellings
    speck at the inland end; the harbor camera sits low over water, so the
    outpost is small and left-of-frame, but there is no downtown anywhere.
  - Glass and Garden read as different cities in massing and material?
    **Yes** — silver curtain-wall clusters with real height breaks against a
    field of pitched timber cottages that never clears three floors.
  - Towers reflect a bright sky and carry a metal edge? **Yes**, within
    SwiftShader: tower faces read pale silver with a brighter top and a hard
    vertical edge; the reflection nuance is flattened by software GL, not by
    the material.
  - Panel type-like an instrument, brass control, no default form control in
    sight? **Yes** — custom-styled coast list, segmented buttons, brass
    Begin; nothing renders as a browser-default select or spinner.
  - Shadowed slopes readable, snow still shaped? **Yes** — the retuned
    authored sun keeps south faces lit; snow sits above ~1300 m with rock
    showing through on ridges.
- Fix found by the curation loop, not by the eye: `attachCity` was being
  called before the fly/height-map consts existed in `createWorld`, a TDZ
  crash that killed any URL-framed run with a city (`ReferenceError: Cannot
  access 'v' before initialization` in every `?at` capture). The attach moved
  below the declarations; `tdz-check.png` proves `?g&at=1&shot=aerial`
  renders again.
- Tests: 64 green (added the four-coast maps test and the fabricated invalid
  coast); `tsc --noEmit` and `npm run build` clean.
