# Urbsetrus — build prompt

You are the implementing agent. The human has approved this document. Build the product it describes, through the acceptance section, without stopping between phases to ask whether to continue.

`PROMPT.md` is normative. `docs/DECISIONS.md` explains why the locks exist and does not add requirements. `docs/STATUS.md` is the handoff. `docs/JOURNAL.md` is an append-only log you create on the first phase and update whenever you tune a number, choose a seed, reject a screenshot, or deviate.

If a rule here is impossible to carry out, write the replacement in `docs/DECISIONS.md`, record the reason in `docs/JOURNAL.md`, and continue. Do not weaken an acceptance test to make a run pass. Do not open a second specification. Do not commit or push unless the human asks.

At the start of the project there is no application code. If `docs/STATUS.md` disagrees with that, trust the status file.

## How to work

1. Read `docs/STATUS.md`. Begin at the first unfinished phase.
2. Finish the phase, including its exit criteria.
3. Update `docs/STATUS.md` before starting the next phase: phase number, whether the app runs, deviations, and anything you are blocked on.
4. Keep going until the acceptance section is met and phase 8 is checked.
5. Ask the human for something only in the situations under "Asking the human." Design questions are already answered here. Choose, record the choice in the journal, and proceed.

The interaction surface is small and listed in this document. Build it and test it once, end to end. Do not invent a second mode of play.

## Product

Urbsetrus (Latin *urbs et rus*, city and countryside) is a creative instrument, not a game. The user composes a city by choosing a coast and a set of forces, then watches those forces play out. They fly. They may pause, change the pace, change the light, and open the instruments. They may abandon the run and begin a different city. They cannot edit the forces of a city that has already begun.

The picture is a helicopter view of a massive city on a beautiful coast, growing slowly enough to read: first a road, then an outpost, then streets, houses, works, shops, civic buildings, and — when the forces allow — a reflective skyline. Tiny cars and tiny people are visible when the camera comes nearer. The zoom is never required to reach a doorway.

When about 80% of the *developable* land is in use, growth stops. The finished city stays open to fly through. Developable land is defined below. Ocean, peaks, and protected countryside are not unfinished city. They are the rus.

Two different genesis settings on the same coast must produce visibly and measurably different cities. Two runs with the same genesis must produce the same city.

## Locked technical decisions

- TypeScript, strict mode, Vite, npm. Node.js 22 LTS or newer.
- Simulation in `src/sim`. It imports neither `three`, nor `src/render`, nor `src/ui`, nor the DOM. A test enforces this by reading the source.
- Rendering in Three.js through `WebGLRenderer`, with `logarithmicDepthBuffer: true`, output color space sRGB, and ACES filmic tone mapping. Follow the lighting model of the installed Three.js. Do not set flags that the installed version has removed.
- UI is DOM and CSS, in TypeScript modules, over the canvas. No React, no UI kit, no font CDN, no chart library.
- Tests are Vitest, `npm test` runs once and exits. The simulation's deterministic full run is what they exercise.
- Geometry, materials, trees, cars, and people are procedures. Do not download meshes, textures, or city kits. Do not import OSM or map tiles. Do not add an asset-store, API key, or network fetch at runtime.
- Fonts are vendored OFL files (Newsreader, IBM Plex Sans, IBM Plex Mono) with their license text in `public/fonts/`. If the download cannot be done, use the system stack named in the interface section and record that in the journal.
- The WebGL path is the one that must work. Do not switch the project to Unity, Unreal, Godot, or WebGPU.
- Package name `urbsetrus`. `vite` `base` is `./`. `npm run build` succeeds. `npm run dev` serves the app.

## Asking the human

Ask only to install software you cannot install yourself.

If `node` is missing or older than 22, stop and send this and nothing else about the design:

> Install Node.js 22 LTS or newer from https://nodejs.org/ and tell me when `node -v` reports 22 or higher. That is the only install Urbsetrus needs.

If a later tool needs a privilege prompt (for example Playwright's Chromium), ask for that specific install once, with the exact command. Do not ask in advance, and do not ask the human to choose an engine, a palette, a parameter, or a library.

## Repository

Create this shape, splitting a file further if it grows unwieldy, without moving responsibilities across the sim/render/ui boundary:

```
index.html
package.json
package-lock.json
tsconfig.json
vite.config.ts
vitest.config.ts
public/favicon.svg
public/fonts/
src/main.ts
src/url.ts
src/sim/types.ts
src/sim/prng.ts
src/sim/coefficients.ts
src/sim/terrain.ts
src/sim/forecast.ts
src/sim/prelude.ts
src/sim/model.ts
src/sim/metrics.ts
src/sim/hash.ts
src/render/scene.ts
src/render/lighting.ts
src/render/sky.ts
src/render/terrainMesh.ts
src/render/water.ts
src/render/roads.ts
src/render/buildings.ts
src/render/trees.ts
src/render/traffic.ts
src/render/camera.ts
src/ui/panel.ts
src/ui/instruments.ts
src/ui/panel.css
tests/sim/boundary.test.ts
tests/sim/terrain.test.ts
tests/sim/model.test.ts
```

`src/sim/coefficients.ts` begins with a comment: `Normative values from PROMPT.md. Change both together, and write the reason in docs/JOURNAL.md.`

A `.gitignore` is already present. Do not commit `node_modules`, `dist`, or `artifacts`.

Debug and capture flags, read from the URL, never shown in the panel:

- `g` — genesis, versioned compact JSON, base64url.
- `at` — fast-forward the simulation to this year before showing it. For tests and screenshots.
- `shot` — place the camera: `aerial`, `harbor`, `near`, `skyline`.
- `debug=1` — tint land use and draw the road graph. Off by default. The finished view never paints zoning colors on the ground.

Changing a slider writes nothing until Begin. Begin calls `history.replaceState` so the URL holds `g` and a refresh returns to the panel with those choices filled in, not to a half-run. Autoplay is forbidden. `at` and `shot` skip the panel and are how captures are framed.

## Coordinate system and scale

- X is east, Y is up, Z is north. Sea level is Y = 0.
- The map is 8192 m on a side, from 0 to 8192 on X and Z.
- Heightmap resolution is 1025 × 1025.
- The simulation grid is 256 × 256 cells, 32 m on a side. Cell `(i, j)` covers X `[i*32, (i+1)*32]`, Z `[j*32, (j+1)*32]`.
- North is high Z. The mountain spine is the north and east. The bay opens through the west edge. The hero camera sits in the southwest, high, looking northeast, so water falls in the lower left of the frame, the plain in the center, and the peaks in the upper right.
- Store the grid in typed arrays, not objects per cell. Buildings live in a pre-sized table addressed by a `uint16` id. `65535` means no building. If the table would overflow, stop growth and treat the course as complete.

## Experience

Opening the app shows the launch panel over a live view of the selected coast. The default genesis, until phase 8 replaces the seed with a curated coast, is:

| Field | Default |
| --- | --- |
| Seed | 1 |
| Growth | 55 |
| Economy | Balanced |
| Government | Municipal planning |
| Architecture | Eclectic |
| Nature | 45 |
| Transport | Transit |
| Housing | Mixed neighborhoods |

The background camera slowly arcs over the empty coast. Changing the seed regenerates *that same* terrain function, immediately, and moves a small survey mark to the harbor. Changing nature updates a quiet wash over the land that will be kept wild. Changing any other force updates the forecast. The preview never shows a finished or ghost city.

**Begin the city** locks the controls, shows the lock sentence, and after a short beat lifts the panel away. The same scene continues without a reload. Years then advance.

Pace:

- The default rate is one year per 2 seconds of wall time.
- Years 0, 1, and 2 always take 4 seconds each, so the road and the outpost can be seen, unless `at` fast-forwards.
- After that, the user's pace applies. Pace buttons: pause, 1×, 4×, 16×, 64×. Keys `0`–`4` match those five states, `0` being pause. Pace never changes outcomes, only how fast years are stepped.
- The cinematic camera plays until the user flies, or until they resume it from the instruments. Any fly input yields the cinematic immediately. The camera must not fight the user.

Flying, once the pointer is locked on the canvas:

- W A S D move on the horizontal plane relative to yaw. Q descends. E climbs. Shift is ×4, Ctrl is ×0.25, the wheel changes the base speed.
- Esc releases the pointer.
- The camera is a ghost through buildings. It stays at least 8 m above the terrain and at most 6000 m above sea level.
- P pauses and resumes. Pause does not unlock genesis.

When the course completes, growth stops, the status reads **Course complete**, and flying remains. If the year cap ends the run first, the status reads **Horizon reached**.

**New city** on the instrument panel discards the run and returns to the launch panel with the same genesis, editable again. It is a restart, not an edit.

## Art direction

The landscape is a north-Pacific coast in clear weather: deep green and wet, rock ochre on the peaks, snow that stays through summer, tea-colored shallows at the river mouth, blue-green sea. Color is natural and a little dark, never poster-bright.

The city is observed from the air. Materials have to read at that distance. Glass towers reflect the sky and carry a metal frame. Windows are a procedural grid, some lit and some dark, so a facade is not a flat tint. Masonry is warm and low, with pitched roofs. Brutalist masses are concrete, large, and shadowed. Timber is low and sits among trees. The ground of the finished view is materials, asphalt, parks, and water. It is not a zoning diagram.

Light is authored across the run, unless the user drags the sun:

- Years 0–8: morning, with a little mist pooled in the valleys and on the bay.
- Then a slow drift toward late day.
- By completion: golden hour, long shadows, glass taking the sun, the first windows lit.

Snow albedo stays near 0.85 so ridges keep their shape. Shadowed valleys stay readable. Water is darker than the sky it reflects. Exposure is judged from screenshots, not from a default Three.js scene.

These are failures, even if the simulation tests pass:

- Untextured boxes, one material on every building, or flat shading.
- Zoning colors on the ground in the normal view.
- A purple or neon instrument panel.
- Snow on the beach, or forest on the sea.
- A heightfield that is high-frequency noise everywhere, with no calm plain and no spine of peaks.
- A skyline of glass towers in a timber, garden, low-rise city.
- Buildings popping in at full size as a group, with no sense that the road came first.
- A panel built from default browser form controls.

Post-processing stays quiet: tone mapping, a gentle vignette, and bloom only if window lights need it and the aerial image stays crisp. Do not add a heavy ambient-occlusion pass. Aerial softness is done with aerial perspective in the terrain and sky, not with blur.

There is no audio.

## Terrain

One biome. The seed changes the figures; it does not change the structure. Every valid seed has all of the following:

- Ocean along the west, and a bay that touches the west border, wider at the edge and narrowing inland, with a shoreline broken by low-frequency noise rather than a smooth oval.
- One to three low islands in the bay, none higher than 30 m.
- A calm coastal plain and a river terrace where a city can sit. High-frequency noise is masked down on the plain. Hills on the plain are low-frequency, tens of meters, not jagged.
- A mountain spine on the north and east, rough, with peaks at or above 1500 m and a snow line near 1300 m. North-facing slopes hold snow a little lower. Rock shows through the snow on ridges.
- A river from the foothills to the bay, meandering, with a carved channel and a flatter floodplain near the mouth.
- A thin beach, a wetter meadow near water, and forest on moist slopes that are not snow and not beach.
- Bathymetry down to about −40 m in the bay, so shallows and deep water can differ. The terrain continues under the water plane.

Shape it structurally: a tilt (high northeast, low southwest), a mountain mask, ridged noise inside that mask, calm hills on the plain, a bay signed-distance carve, a deterministic downhill river carve, then a coastal terrace between roughly 2 m and 15 m so a quay can exist. Generate this in well under 150 ms. Do not start with a large erosion simulation. Add at most 20,000 deterministic hydraulic droplets only if a hero screenshot still looks unformed, and only if generation stays under 150 ms. Measure and record the time.

Derived, once, at heightmap or cell resolution:

- slope
- moisture (closer to water and west-facing slopes wetter, plus low-frequency variation)
- snow
- forest density
- flood risk: 1 at or below 4 m, falling to 0 by 8 m
- a static amenity field in 0..1: gentle slope, a view of the water from elevations about 15–80 m, a outlook from about 80–200 m, moisture comfort, minus flood risk and steepness. A short ray or an equivalent cheap view test is acceptable. Document which one you used.

**Developable** cells have center elevation between 2 m and 280 m, are not water, are not in the river channel, and are not steeper than 12°. Above 180 m the slope limit tightens to 8°. Nature protection, below, removes more cells. Protection is computed from the nature control and is part of genesis, so it is fixed when the city begins.

**Valid map** (the generator must hit this on almost every seed, by construction, not by rejection sampling):

- At least 12% of land cells are developable at nature 0.
- At least 6% of land cells remain developable at nature 100.
- The bay touches the west border. Maximum elevation is at least 1500 m.
- One contiguous developable component contains at least 1500 cells at nature 0.
- A harbor cell exists.

If a seed fails, the panel says this coast cannot hold the city and Begin is disabled. Do not silently reshape a failing seed. If many seeds fail, fix the generator. Seeds 1 through 30 must include at least 27 valid maps at the default nature.

**Harbor:** among developable cells with a 4-neighbor of water, pick the one with the largest developable area reachable within 1500 m, preferring elevations 4–20 m. Ties break toward lower X, then lower Z.

**First road target:** from the harbor, a deterministic gentle walk inland, 700–1000 m, preferring slopes of about 1–4% and refusing slopes over 8%, staying on the terrace. The walk is not a perfect straight line; a small seeded perturbation bends it.

**Principal axis:** the overall direction of that first road, quantized to 5°. The street grid and the monumental boulevard use this axis for the rest of the run.

## Genesis

```ts
type Genesis = {
  v: 1;
  seed: number; // uint32
  growth: number; // 0..100
  economy: "heavy_industry" | "port_commerce" | "knowledge" | "tourism" | "balanced";
  government: "laissez_faire" | "municipal" | "developmental" | "localist";
  architecture: "curtain_wall" | "masonry" | "brutalist" | "timber" | "monumental" | "eclectic";
  nature: number; // 0..100
  transport: "automobile" | "transit" | "walkable" | "freight";
  housing: "market_sprawl" | "mixed" | "social_dense" | "garden";
};
```

Two random streams, both mulberry32: terrain from `seed >>> 0`, simulation from `(seed + 1) >>> 0`. No `Math.random` anywhere in sim or render. Iterate cells in `(j, i)` order when order would otherwise depend on object keys.

### What the controls mean

Growth changes the yearly rate and the yearly land budget. It does not change the morphology.

Economy decides which jobs exist and where basic employment can sit.

Government decides the street grammar, the buffers, whether districts are drawn ahead of demand, and how strictly nature protections are honored.

Architecture decides the building grammar and the materials. Housing decides how people occupy land. A glass architecture with garden housing is low leafy houses and, if the economy wants offices, a glass center. Housing caps apply to dwellings, not to workplaces.

Transport decides highways, rail, block scale, and how far a building may stand from a street.

Nature decides how much of the shore, the river, and a wedge of countryside is refused to the city.

### Nature protection

Computed once, then immutable.

- Shoreline buffer: `lerp(0, 6, nature/100)` cells, except the working waterfront below.
- Riparian buffer: `lerp(0, 4, nature/100)` cells off the channel.
- A wedge from the foothills toward the bay, width `lerp(0, 10, nature/100)` cells, following a deterministic corridor on one side of the river. It stays wild so the mountains and the water remain connected.
- Additional parks reserved on the best amenity cells inside the plain, count `nature/100 * 0.08 * developableCount` before this reservation.
- `honorNature` scales the last three (not the existence of the sea): laissez-faire 0.55, developmental 0.85, municipal 1, localist 1. Laissez-faire may build on 45% of what a municipal map would protect, chosen from the lowest-amenity protected cells, deterministically.
- Working waterfront exception: heavy industry, port commerce, and freight keep at least 4 contiguous shoreline cells for a quay even at nature 100. Tourism and knowledge do not. The exception is punched through the shore buffer at the harbor, not through the mountain wedge.

Protected cells are countryside. They are not developable and do not count toward the 80%.

### Government

| | gridBias | industry buffer (cells) | contiguity | leapfrog | greenbelt | core FAR bias | honorNature |
| --- | --- | --- | --- | --- | --- | --- | --- |
| laissez_faire | 0.15 | 0 | 0.45 | no | no | 1.0 | 0.55 |
| municipal | 0.75 | 2 | 0.85 | no | yes | 1.4 | 1 |
| developmental | 0.85 | 2 | 0.55 | three nodes | no | 1.8 | 0.85 |
| localist | 0.30 | 1 | 0.70 | hamlets | no | 0.8 | 1 |

`gridBias` changes the cost of a road step. A step parallel or perpendicular to the principal axis costs `1 - 0.75 * gridBias` times the base step. Any other direction costs `1 + gridBias` times the base step. Aligned municipal streets therefore cost about 0.44 of base, and aligned laissez-faire streets about 0.89. A 45° diagonal is the mismatch, not a right-angle corner.

`coreFarBias` multiplies workplace floors in the top decile of accessibility, and the result is then clamped to the architecture maximum. It does not raise dwellings above their housing cap.

Municipal greenbelt: the first year the population reaches 2500, every suitability score outside 1600 m of road distance from the civic center is divided by 3. When the interior of that circle is 70% urbanized, the penalty is removed. Record the center and radius at the moment the belt is drawn.

Developmental nodes, placed at the end of year 2, before the model runs:

1. Industry: best industrial cell at least 800 m from the outpost.
2. Civic: a flat, high-amenity cell 400–1200 m from the outpost, close to the principal axis.
3. Housing: a high-amenity cell at least 500 m from the industry node.

Roads in years 3–8 aim at unconnected nodes first.

Localist hamlets: the first time population crosses 4000, then 10000, 20000, 40000, and 80000, mark a center on a high-amenity frontier cell at least 700 m from existing centers, and aim a road at it.

### Economy

Shares of jobs. They sum to 1.

| | industry | office | retail | civic |
| --- | --- | --- | --- | --- |
| heavy_industry | 0.40 | 0.16 | 0.24 | 0.20 |
| port_commerce | 0.30 | 0.28 | 0.24 | 0.18 |
| knowledge | 0.08 | 0.50 | 0.24 | 0.18 |
| tourism | 0.10 | 0.16 | 0.48 | 0.26 |
| balanced | 0.22 | 0.30 | 0.28 | 0.20 |

Basic jobs, sited before the rest:

- heavy industry and port commerce: all industry jobs, plus 0.20 of office jobs for port commerce (trading houses).
- knowledge: all industry jobs plus 0.40 of office jobs (the anchors).
- tourism: all industry jobs (small works) plus 0.25 of retail jobs (the inns and piers).
- balanced: all industry jobs.

`amenityWeight` on offices and housing: heavy 0.35, port 0.50, knowledge 0.95, tourism 1.00, balanced 0.65.

`pollution` of heavy works, used as the industrial conflict penalty: heavy 1.00, port 0.65, balanced 0.45, tourism 0.20, knowledge 0.15.

### Transport

| | highway | passenger rail | freight rail | service radius | preferred block |
| --- | --- | --- | --- | --- | --- |
| automobile | after the gate | no | only if the economy also wants freight | 280 m | 96 m |
| transit | no | yes | only if the economy also wants freight | 160 m | 64 m |
| walkable | no | no | no | 120 m | 48 m |
| freight | after the gate | no | yes | 240 m | 80 m |

Freight rail exists when transport is freight, or the economy is heavy industry, or the economy is port commerce. Passenger rail exists only for transit. A policy with neither stays at zero kilometers of that mode. Do not add decorative highways.

Highway gate: population is at least 2500, the year is at least 15, and the policy allows highways. Limited access: a highway does not itself satisfy street frontage for housing. Interchanges where it crosses an arterial do.

Passenger stations every 700 m along the passenger line. Cells within 350 m of a station get a suitability bonus of 0.45 for housing, retail, and office.

Freight rail is a spur from the working waterfront toward the industrial district and, if one exists, a yard at its inland end. It does not grant a housing bonus.

Water crossings are expensive in the path cost. The bay stays open. A bridge is allowed when the path has no land alternative within a reasonable detour; it does not cut across the mouth of the bay as a shortcut. The port may have a pier.

### Housing

People come from floor area, so height and footprint cannot run away from each other.

| | ground coverage of the parcel | m² per person | housing floor cap | yards | neighborhood parks |
| --- | --- | --- | --- | --- | --- |
| market_sprawl | 0.34 | 70 | 3 | one adjacent yard cell when possible | rare |
| mixed | 0.48 | 42 | architecture max | no | a few |
| social_dense | 0.42 | 34 | architecture max | no | small |
| garden | 0.28 | 75 | 2 | planted gaps | one park cell per 8 housing cells |

A cell is 1024 m². `people = coverage * 1024 * footprintCells * floors / m²PerPerson`, rounded down, at least 1 for a dwelling. Sprawl and garden stay low even under a curtain-wall architecture, because the floor cap is on dwellings. Social dense and mixed can produce towers where architecture and the stage allow. The forecast's people-per-hectare figures are a coarser estimate than this formula, and the panel calls them an estimate.

Workplaces use the same idea:

| Use | ground coverage | floor area per job |
| --- | --- | --- |
| industry | 0.55 | 45 m² |
| office | 0.45 | 28 m² |
| retail | 0.50 | 36 m² |

Civic jobs are the fixed counts in the services table, not a floor-area ratio. Industry that needs a 2×2 parcel uses 4 cells of footprint. Labor force is `0.50 * population`. The model tries to keep jobs near `0.95 * labor force`.

### Architecture

| | housing and workplace floors | roof | glass | metal | roughness | footprint |
| --- | --- | --- | --- | --- | --- | --- |
| curtain_wall | 4–55 once the stage allows | flat, setbacks on towers | 0.90 | 0.85 | 0.12 | compact |
| masonry | 2–8 | pitch | 0.25 | 0.05 | 0.75 | row |
| brutalist | 3–16 | flat | 0.35 | 0.10 | 0.90 | block |
| timber | 1–4 | pitch | 0.30 | 0.02 | 0.70 | small, and half the trees on the lot remain |
| monumental | 4–40 along the axis | setback | 0.55 | 0.45 | 0.35 | axial, with plazas at the civic node |
| eclectic | by era | by era | by era | by era | by era | by era |

Eclectic eras, by the year the building is placed: years 0–39 masonry, 40–89 brutalist, 90 and after curtain wall.

For a dwelling, the floor count is chosen inside `1 .. min(architecture max, housing cap)`. The architecture minimum applies to dwellings only when the housing cap is at least that minimum; otherwise the cap wins and the dwelling stays low. Workplace floors use the architecture range, then `coreFarBias` in the core, then the architecture maximum. Prelude dwellings are the exception: they are one or two floors in the style's materials, whatever the range says.

Any building over 10 floors uses a glass-and-metal curtain wall even in the monumental grammar, with the monumental massing (base, setbacks, plaza) kept. Brutalist buildings stay concrete and never cross 16 floors. Masonry never crosses 8. Timber never crosses 4. Towers — anything over 8 floors — wait until the City stage, and only on cells in the top decile of accessibility.

Seeded variation inside a style is small: a few percent on albedo, a floor or two, a footprint proportion. A district should feel cut from one cloth.

### Civic services

Placed by coverage, not by the ordinary score, once the stage allows. They occupy a small footprint and have a distinct silhouette (pier shed, school with a yard, fire house with a tower, police as a stern low block, hospital as a wider slab with a podium).

| Service | First allowed | Coverage |
| --- | --- | --- |
| School | population ≥ 800 | another per 4000 people, near housing |
| Clinic | population ≥ 1500 | one until the hospital exists |
| Fire | population ≥ 2000 | then any urban cell farther than 1400 m |
| Police | population ≥ 4000 | then any urban cell farther than 1800 m |
| Hospital | population ≥ 18000 | a second when population ≥ 120000 |

Jobs per service, counted as civic: school 40, clinic 25, fire 20, police 30, hospital 400, second hospital 400.

### Scores

Static maps are computed once. Dynamic terms use the district table and the road fields. All weights below are normative.

Residential:

```
base =
  0.40 * amenity * amenityWeight
  + 0.28 * streetCloseness
  + stationBonus
  - 0.30 * pollution * industryConflict
  - 0.22 * floodRisk

score = base * ((1 - contiguity) + contiguity * contiguityTerm)
```

If the municipal belt is active and the cell is outside it, divide the score by 3 after this. Do the same for industry, office, and retail.

`stationBonus` is 0.45 within 350 m of a passenger station and 0 otherwise. `streetCloseness` is 1 on a served street cell and falls to 0 at the service radius. `contiguityTerm` is 1 if an 8-neighbor is urbanized, 0.35 if a cell within 3 is urbanized, and 0.05 otherwise. Leapfrog nodes count as urban for this term. The government `contiguity` value is what makes a municipal city hug existing streets and lets a laissez-faire city string itself outward. `industryConflict` is 1 when heavy industry is inside the government buffer and falls off over twice that distance. With a buffer of 0, a shared edge is still a conflict of 0.6, so laissez-faire mixes uses without forbidding them. A negative base scores as unbuildable for housing.

Industry:

```
0.35 * waterAccess
+ 0.25 * highwayAccess
+ 0.20 * railAccess
+ 0.20 * largeParcel
+ 0.30 * industryAgglomeration
- 0.40 * slopePenalty
- bufferPenalty
```

Tourism sets `waterAccess` to 0 for industry and gives that weight to shoreline retail instead. Freight multiplies the highway and rail terms by 1.4. Heavy industry and port commerce keep the water term. A heavy or port building needs a parcel of at least 2×2 cells, slope under 5°, and water, highway, or rail within 2 cells. If none can be placed, basic employment shorts and growth slows. That is the correct outcome.

Office:

```
0.50 * cbdAccess
+ 0.30 * officeAgglomeration
+ 0.20 * amenity * amenityWeight
- 0.30 * pollution * industryConflict
```

Retail:

```
0.40 * nearbyHousing
+ 0.30 * streetFrontage
+ 0.20 * cbdAccess
+ 0.10 * mildRetailAgglomeration
```

Retail is penalized when its district is already saturated relative to local housing. Mixed housing adds a bonus for retail on a residential street. Automobile retail accepts a site by a highway interchange; other policies penalize retail directly against a highway.

### Forecast

`forecast(genesis, terrainSummary)` lives in `src/sim` and uses these coefficients plus the real developable area. It does not run the spatial model. The panel labels it as an estimate.

```
urbanHa = developableCells * 0.80 * (32 * 32) / 10000
residentialShare = heavy 0.45, port 0.48, knowledge 0.42, tourism 0.50, balanced 0.48
peoplePerHa = garden 40, sprawl 55, mixed 120, social_dense 220
heightFactor = timber 0.7, masonry 0.9, brutalist 1.1, eclectic 1.15, monumental 1.3, curtain_wall 1.6
population = urbanHa * residentialShare * peoplePerHa * heightFactor
```

Show a band of ±25% around that population, whether highways and each kind of rail are expected, the protected share from the actual map, and one intended-form sentence:

- laissez-faire + automobile: "A loose city, strung along highways."
- municipal: "A gridded city that fills its belt, then steps past it."
- developmental: "Districts and corridors laid down ahead of the people."
- localist: "Several small centers, none of them tall for long."
- If transport is transit, append "Rail gathers the density."
- If nature ≥ 70, append "A wide countryside stays empty."
- If nature ≤ 20, append "The shore is mostly put to work."

Use the government sentence that matches, then the appendages that match. This text is a reading of the settings. The instruments later show what the city actually did.

## City model

`create(genesis)` builds terrain, protection, the harbor, and an empty city. `step(state)` advances one year in place. Tests compare two cities built from the same genesis in two separate states, so the hot path does not copy the grid each year. Rendering reads state. It does not decide where things go.

Land-use values: `empty`, `protected`, `water`, `unbuildable`, `road`, `rail`, `yard`, `park`, `residential`, `industrial`, `office`, `retail`, `civic`.

**Urbanized** means a developable cell that has become road, rail, yard, park, or a building footprint. Protected, water, and unbuildable cells are neither developable nor urbanized.

**Complete** when urbanized / developable ≥ 0.80, or the year reaches 160, or the building table is full. All five named presets on the test seed must hit 0.80 before year 160. If one does not, raise the land budgets slightly, record it, and keep the distinction between policies.

### Prelude

Scripted, using the architecture grammar for materials, before demand exists.

- **Year 0.** The first road is drawn, 700–1000 m. No buildings. Population 0. Status: Road.
- **Year 1.** At the inland end, within about 80 m: a shed appropriate to the architecture, eight dwellings of one or two floors, and a pier if the economy has a working waterfront. Population 36, and those dwellings' combined capacity equals 36. The shed has 12 jobs. The pier, if present, has 10. Status: Outpost.
- **Year 2.** One branch road, six more dwellings, a general store with 8 jobs. Population 80, again equal to dwelling capacity. Developmental nodes are marked at the end of this year. Status: Settlement.

The prelude ignores the land budget. It exists so the opening is always the opening the human described.

### A later year

1. If the course is complete, do nothing.
2. Set the stage from population: Settlement below 2500, Town from 2500, City from 20000, Metropolis from 100000. The prelude statuses override years 0 and 1.
3. Extend the network by a few segments. Early settlement adds one or two. Later years add up to six. Targets are unserved cells with high demand-weighted suitability, developmental nodes until connected, and localist hamlets until connected. Path cost is distance, times terrain, times slope, times a heavy water penalty, reduced when the step matches the axis in proportion to `gridBias`. Block scale comes from the transport table: the path prefers to turn at that spacing when gridBias is high. Classify long connectors as arterials. Highways and rail follow their gates and their targets. A segment records the year it was built.
4. Update service. From the new road cells only, walk the grid out to the service radius and write distance-to-road where shorter. Recompute CBD access with Dijkstra on the intersection graph (nodes at crossings and bends, not at every cell) when an arterial, highway, or rail edge is added. Maintain a 32 × 32 district count of each use.
5. Demand. `growthRate = 0.012 + 0.05 * (growth/100)`. If last year sited less than 70% of basic-job demand, halve the rate. `targetPopulation = population * (1 + growthRate)`. Jobs wanted = `0.475 * targetPopulation`, split by the economy table. Housing wanted = the people the target requires, at the housing policy's occupancy.
6. Place civic coverage first if a service is overdue.
7. Place basic-job buildings, then the remaining offices, retail, and housing, until this year's gaps are closed or candidates run out.
8. Spend the rest of the land budget on frontier streets and the low buildings that policy would actually put there, so a high-rise economy still spreads across the plain instead of stopping in one cluster. Garden and sprawl spend it on houses and yards. Social dense spends more of it on streets, small parks, and lower fringe buildings, and keeps its height in the core.
9. Place neighborhood parks the housing policy requires, on high-amenity empty cells inside the frontier.
10. Set population to the minimum of the target and what placed housing can hold, with 2% slack. A shortfall is allowed to show up as a slower city. Do not invent residents with nowhere to live.
11. Append one annual sample: year, population, jobs by sector, urbanized fraction, kilometers by mode.
12. Check completion.

Land budget per year, after the prelude:

```
stageMultiplier = settlement 1, town 1.6, city 2.2, metropolis 2.8
minNewCells = lerp(8, 40, growth/100) * stageMultiplier
maxNewCells = lerp(20, 90, growth/100) * stageMultiplier
```

`lerp(a, b, t)` is `a + (b - a) * t` with `t = growth / 100`. New urbanized cells this year stay inside that band. The year that crosses 80% may add fewer than `minNewCells` if that is all the land left.

Candidate selection must make a full run cheap. Each year, score a seeded sample of 2000 vacant developable cells plus the urban frontier, capped at 5000 frontier cells. Keep a top 64 per use. Do not sort the whole grid. Do not allocate a fresh object graph per cell.

Buildings record id, use, footprint cells, floors, floor area, people or jobs, year built, and archetype. Most are one cell. Industry, hospital, and some offices take a 2×2. The id is written onto every cell of the footprint.

### Stages and what may be built

- Settlement: houses, sheds, a store, local streets. No highway, no tower, no hospital.
- Town: schools, clinic, fire, police, arterials, masonry-scale workplaces. Highways only after the gate.
- City: hospital, offices, rail or highway as policy allows, towers where the grammar and the top decile allow.
- Metropolis: the full grammar, including a second hospital and the tallest curtain-wall floors.

## Metrics

Computed from state, in `src/sim/metrics.ts`, for the instruments and the tests.

- Population, and jobs by industry, office, retail, and civic.
- Employment rate: jobs / (0.50 * population).
- Land shares of the urbanized area: residential, industrial, office, retail, civic, park, road and rail, yards.
- Shannon entropy of those urbanized shares.
- Mean housing floors, maximum floors, and a simple skyline reading (low under 5, mid under 12, high otherwise), from buildings rather than from the setting.
- Floor-area ratio: total floor area over urbanized ground area.
- Kilometers of street, arterial, highway, passenger rail, and freight rail.
- A commute proxy: mean road distance from a seeded sample of dwellings to the nearest job concentration.
- Share of dwellings within 350 m of a passenger station, or "no passenger rail."
- Green space per person: park cells plus protected cells, in square meters, divided by population. The instrument may show the WHO 9 m² figure as a reference mark. It is not a target the model is rewarded for.
- Sprawl: urbanized hectares per 1000 people.
- Conflict: the share of residential cells within one cell of heavy industry.
- Protected fraction of land cells.
- Measured morphology, from the streets, not from the government control:
  - grid alignment: fraction of street segments within 12° of the principal axis or its perpendicular
  - nuclei: office and retail cells clustered by 8-connectivity; a component counts if it has at least 4 cells
  - highway share of road kilometers
  - label, in order: highway share above 0.08 and grid alignment under 0.45 → "Ribbon and highway"; grid alignment above 0.70 and a long axial boulevard → "Axial plan"; grid alignment above 0.62 and nuclei ≤ 2 → "Gridded core"; nuclei ≥ 4 → "Many centers"; otherwise "Mixed fabric."

Tests assert the measurements. They do not assert the prose label.

## Rendering

The first painted frame of an empty coast already uses the real lighting: a sun, an environment map from the sky, logarithmic depth, and tone mapping. A gray mesh with a default directional light is not an intermediate to leave in the project.

**Sky.** An atmospheric gradient (a practical Preetham-style or Rayleigh/Mie shader is appropriate), a sun disc, and one layer of slow cloud on a dome, broken enough that peaks stay readable. Rebuild the PMREM when the sun has moved enough to matter, not every frame. A dim hemisphere may fill if the IBL is not ready on the first frame; it is not the main light.

**Terrain.** One mesh, or a few LOD chunks. Albedo blends sand, wet meadow, lowland grass, forest, rock, and snow by height, slope, moisture, and snow. Use triplanar detail so slopes are not stretched. Distant forest can be canopy color in the shader. Suggested albedo, linear:

| Surface | RGB |
| --- | --- |
| Deep water, seen through | 0.02, 0.08, 0.10 |
| Shallow water | 0.10, 0.22, 0.20 |
| Sand | 0.62, 0.55, 0.40 |
| Lowland grass | 0.18, 0.24, 0.10 |
| Wet meadow | 0.14, 0.22, 0.11 |
| Forest | 0.05, 0.10, 0.05 |
| Rock | 0.32, 0.30, 0.28 |
| Snow | 0.82, 0.84, 0.86 |

**Water.** A plane at about Y = 0.2 covering the map and a margin, plus a ribbon for the river if the plane does not already cover the channel. Depth colors the water, fresnel reflects the sky, normals move slowly, and a thin foam line appears where depth is small. The sun has a specular path. Water does not cast shadow. Terrain under it is visible in the shallows and falls off in the deep.

**Fog.** Height fog in the valleys during the morning, thinning as the day advances, plus aerial perspective so distant mountains go blue.

**Roads.** Ribbons from the graph. Streets about 8 m, asphalt. Arterials get a pale center line. Highways about 16 m with a median, raised about 1.5 m so they read from altitude. Rail is a narrow ballast ribbon with a repeating tie pattern in the shader. A segment built this year draws on along its length. Bridges continue the ribbon over water on simple piers when the span needs them.

**Buildings.** `InstancedMesh`, bucketed by archetype and material, not one draw per building. Archetypes are generated geometries: a tower with setbacks, a slab, a row with a pitched roof, a long warehouse, a house, and the civic silhouettes. The facade shader takes albedo, metalness, roughness, a window grid, and a per-window occupancy hash so lights differ. Lit windows increase as the authored day goes toward evening. A building placed this year eases its height from 0 to full, staggered by a hash of its id. If several years step in one frame, only the newest year's arrivals tween; older ones appear complete.

**Trees.** Instanced, conifers on the slopes and broader trees on the plain, placed from the forest density field, cleared where the city built, kept on timber lots and in parks. A pool around the camera is enough: full trees nearby, simple cones at middle distance, and only the terrain's canopy tint beyond. Cap the live pool near 80,000. Do not instance a tree for every forest cell on the map.

**Traffic.** Cars are a pool of a few thousand low boxes, about 4.5 m long, several paint colors, moving on lane offsets of edges that have traffic. People are a pool of about 1,500 simple figures, about 1.7 m tall, striding on sidewalk offsets, drawn when the camera is within about 350 m of a street that warrants them, and hidden otherwise. Counts follow the edge's relative traffic. Neither pool is a simulation of individual lives. Headlights may glow in the evening. Both pools are culled when the camera is high enough that they would be noise.

**Shadows.** One directional shadow map, 2048 or 4096, with a normal bias that does not crawl. Water is unshadowed. If the frame budget breaks, drop shadow resolution before dropping the building grammar.

**Construction readability.** At 1× the user can see the road lengthen and the outpost rise. Later years keep that language, shorter as the pace increases.

**Cinematic shots**, aimed with real coordinates (harbor, newest construction, skyline centroid), not with magic constants alone:

1. The hero aerial of the empty coast.
2. A descent onto the first road as it draws.
3. The outpost as the first roofs rise.
4. A slow drift that favors the newest district.
5. At completion, a rise to a skyline frame, then release to fly.

**Adaptive quality**, if frame time stays over 20 ms: shorten the tree radius, then the shadow map, then the people. Do not replace the materials with flat color. Cap device pixel ratio at 1.5.

## Interface

The panel is a machined instrument over the picture, not a game menu and not a default form.

Tokens:

```
--ink: #07090b;
--glass: rgba(10, 14, 18, 0.78);
--line: rgba(190, 205, 210, 0.28);
--text: #d5dbe3;
--muted: #8e9894;
--sea: #b7c9c2;
--brass: #c6a15a;
```

Zero border radius. Hairline borders. A cool grid at about 4% opacity inside the glass. Backdrop blur. Labels in IBM Plex Sans, small, tracked out, uppercase. Readouts in IBM Plex Mono with tabular figures. The wordmark "URBS ET RUS" in IBM Plex Sans, tracked. Under it, in Newsreader italic, "city and countryside."

If the OFL files are missing, use Segoe UI, Consolas, and Palatino Linotype in that spirit and record the fallback.

The launch panel is a centered slab, about 1120 px wide, with the live coast full-bleed behind it. Three columns:

- **Map.** The curated coasts, once they exist, and an uncharted seed with a randomize control and a numeric seed. The harbor is the survey mark in the 3D view, not a second map widget. A line of legend: water, plain, protected, high country.
- **Forces.** One row each for economy, government, architecture, transport, housing, growth, and nature. Each row is a label, a segmented control or a thin slider with a brass thumb, and one sentence of consequence. Sentences:

  - Growth: "How hard the city pushes outward each year."
  - Heavy industry: "Mills and plants lead. Housing follows the work."
  - Port commerce: "The waterfront works. Trade feeds the rest."
  - Knowledge: "Offices gather where people can reach them."
  - Tourism: "The shore and the views are the economy."
  - Balanced: "No single trade is allowed to dominate."
  - Laissez-faire: "Building goes where land is cheap, and uses sit close together."
  - Municipal planning: "A grid, buffers between uses, and a belt that holds for a while."
  - Developmental state: "Corridors and districts are laid down ahead of demand."
  - Localist: "Several small centers, short streets, short buildings."
  - Curtain wall: "Glass and metal. A tall skyline once the city can carry it."
  - Masonry: "Brick and pitched roofs, and nothing very tall."
  - Brutalist: "Concrete masses, deep shadow, civic weight."
  - Timber: "Low wooden buildings, with trees left in the lots."
  - Monumental: "An axis, plazas, and a few towers to mark the center."
  - Eclectic: "Brick, then concrete, then glass, as the years pass."
  - Nature: "How much of the shore, the river, and the wedge stay countryside."
  - Automobile: "Highways, larger blocks, a city spread along them."
  - Transit: "Rail, and more city within a walk of the stations."
  - Walkable: "Small blocks, no highway, short distances."
  - Freight: "Rail and highway reach the works before the houses."
  - Market sprawl: "Detached lots, moving outward."
  - Mixed neighborhoods: "Homes and shops along the same streets."
  - Social dense: "Taller housing, smaller footprints, people closer in."
  - Garden suburbs: "Low houses and planted gaps between them."

- **Forecast.** The estimate: population band, protected share, highways, passenger rail, freight rail, skyline tendency, and the intended-form sentence.

The footer is one control, the full width of the slab, 56 px tall, brass, near-black type: **Begin the city.** After it is pressed, the only new line is: "These choices are now the city's history. They will not change." Then the slab leaves. The choices stay disabled through that beat.

During the run, a thin top bar: year, status, population, the pace, pause, and **Instruments**. Instruments slide in from the right, about 380 px, the same glass, scrollable. They show the measured metrics with a short gloss each, a sparkline of population drawn as inline SVG from the annual samples, a stacked bar of land use, the measured morphology, and the genesis as inert text. Also the sun slider (observation only), **Resume cinematic**, and **New city**.

One line of camera help the first time the user flies, and not again that session. No tutorial stack. No modal. Honor `prefers-reduced-motion` for the panel's movement. The city and the camera still move; they are the product.

The layout must hold at 1280 × 720 and at a wide desktop. This is not a phone layout.

`public/favicon.svg` is a small seal: a circle, a horizon, a peak. Simple, in the same inks.

## Performance

A full deterministic run to completion, prelude included, finishes in under 1.0 second in Vitest on the development machine. The frame may spend about 8 ms on simulation; if 64× asks for more years than that, step what fits and let the year counter keep moving, without hitching the camera and without changing results. Profile before guessing. Prefer fewer candidates and a smaller intersection graph to removing a policy.

Record the full-run time in the journal.

## Acceptance

### Simulation tests

- Importing `src/sim` never pulls in `three` or the DOM. The boundary test reads the files.
- The same genesis, run twice, has the same city hash. The hash covers land use, road class, and each building's use, cell, floors, and year. Do not freeze a magic hash constant in the test. Compare the two runs, and use the relational assertions below so two identical wrong cities still fail.
- Seeds 1 through 30: at least 27 are valid.
- On a valid test seed (seed 1 if it is valid, otherwise the smallest valid seed, recorded in the journal), all of the following hold when each preset is run to completion.

Presets, with fields not mentioned taken from the default genesis:

| Name | economy | government | architecture | nature | transport | housing | growth |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Forge | heavy_industry | laissez_faire | brutalist | 15 | automobile | market_sprawl | 70 |
| Glass | knowledge | municipal | curtain_wall | 55 | transit | social_dense | 60 |
| Garden | tourism | localist | timber | 85 | walkable | garden | 40 |
| Capital | balanced | developmental | monumental | 40 | transit | mixed | 65 |
| Beltway | port_commerce | laissez_faire | eclectic | 20 | automobile | market_sprawl | 80 |

Assertions on that seed:

- Each preset reaches an urbanized fraction ≥ 0.80 with year < 160, and a population above 8000 and below 2,000,000.
- Employment rate for each preset is between 0.70 and 1.15.
- Forge's industry job share exceeds Glass's by at least 0.10.
- Forge and Beltway have highway kilometers above 0. Glass and Garden have highway kilometers of 0.
- Garden has passenger-rail kilometers of 0 and freight-rail kilometers of 0. Glass has passenger-rail kilometers above 0 and freight-rail kilometers of 0.
- Beltway has freight-rail kilometers above 0 and passenger-rail kilometers of 0.
- Garden's mean housing floors are below Glass's. Glass's maximum floors are above Garden's, and Garden never exceeds 4.
- Garden's protected fraction exceeds Beltway's.
- Capital's grid alignment exceeds Forge's.
- Garden's nuclei count exceeds Capital's.
- Beltway, run long enough to cross year 90, contains at least one masonry-era building and one curtain-wall-era building.
- A year-10 snapshot of every preset has highway kilometers of 0.
- A year-1 snapshot has fewer than 30 buildings, includes dwellings, and has no tower.
- Changing the seed changes the city hash. The same preset on two valid seeds does not need the same layout, and it does need the same qualitative policy results for highways: a walkable preset still has none.

### Pictures

Capture frames into `artifacts/screenshots/` (gitignored). Then copy a small set of finished heroes into `docs/images/` and refer to them from the README. Frames, at least:

- Hero aerial of the empty default coast (`shot=aerial`).
- The same seed at the end of year 1 (`shot=harbor`).
- Glass and Garden at completion, from the same skyline camera.
- The launch panel, with the forecast visible.
- The instrument panel during a run.

Open the PNG files and look at them. In the journal, answer each of these in a sentence, and recapture after any fix:

- Are the bay, the calm green plain, and the snowy spine all in the hero frame?
- Is the plain quiet enough that streets will belong there?
- Does the year-1 frame show a short road and a small outpost, and not a downtown?
- Do Glass and Garden read as different cities in massing and material?
- Do towers that exist reflect a bright sky and carry a metal edge?
- Is the panel type-like an instrument, with the brass control and without a default form control in sight?
- Are shadowed slopes still readable, and is the snow still shaped?

Use the IDE browser if it is available: load the app, change two forces, watch the forecast change, begin the city, wait through the outpost, fly a short distance, open the instruments, pause, and change the pace. If no browser is available, use Playwright against `vite preview` and say so in the journal. Do not claim the pictures were judged if they were not opened.

### Done

Phase 8 is complete only when `npm test` passes, `npm run build` passes, the frames have been looked at, the README tells a person how to run the app and what the forces do, and `docs/STATUS.md` says the app is runnable and the phase is checked.

## Phases

### 0. Preconditions

Confirm `node -v` is 22 or newer. Record the version in the status. If it is not, ask as specified and stop.

**Exit:** status records the version, or the human has been asked and you have stopped.

### 1. Skeleton

Package, TypeScript, Vite, Vitest, an empty canvas, the gitignore confirmed, `docs/JOURNAL.md` created with a first entry. `npm test` runs a trivial test. `npm run dev` serves a black page with the wordmark only, so the loop is proven. README gains a "not ready" run note if it does not have one.

**Exit:** `npm install`, `npm test`, and `npm run dev` work.

### 2. Terrain

Implement generation, validity, harbor, amenity, and protection. Tests for determinism, the west bay, peak height, the developable ratios at nature 0 and nature 100, the contiguous plain, and seeds 1–30.

**Exit:** terrain tests pass. Generation time is recorded and is under 150 ms.

### 3. Simulation

Prelude, yearly model, forecast, metrics, hash, and the relational tests. No requirement yet that it be beautiful.

**Exit:** `npm test` passes the acceptance assertions for the simulation, and a full run is under 1.0 s. If a coefficient must move to get there, change `PROMPT.md` and `coefficients.ts` together and justify it in the journal. Do not delete an assertion.

### 4. Landscape — beauty gate

Sky, sun, IBL, terrain shader, water, fog, the hero camera. No buildings yet. Capture the aerial and look at it.

**Exit:** the journal's answers to the bay, plain, and snow questions are affirmative, with the frame recaptured after the last fix. Do not start buildings on a coast you have not accepted.

### 5. City, traffic, growth

Roads, buildings, trees, cars, people, construction animation, the authored sun. Capture year 1 and a completed Glass and Garden from the same camera. Look at them.

**Exit:** the year-1 and the Glass-versus-Garden journal answers are affirmative. The simulation tests still pass.

### 6. Launch panel

The instrument UI, bound to genesis, live coast behind it, nature wash, forecast, Begin locking the forces and continuing in the same scene. URL `g` round-trips. Keyboard and pointer behavior as specified.

**Exit:** a person can select a seed and two forces, see the forecast change, begin, and watch year 0 start on that coast.

### 7. Instruments, pace, cinematic camera

The top bar, the drawer, measured metrics, sparklines, pause and pace, the sun slider, cinematic shots and yielding to fly, completion statuses, New city.

**Exit:** the flow in the acceptance section can be performed: begin, outpost, fly, instruments, pause, pace, and a restart that restores editing.

### 8. Polish and acceptance

Curate four valid seeds after looking at them. They should differ in bay shape, islands, or river, and keep the biome. Name them from what you see. Do not use real city names. Put them in `src/sim/maps.ts`. Make the strongest of them the default, and say why in the journal.

Hold the frame budget as well as you can without flattening the picture. Write the README: what the thing is, how to install Node, `npm install`, `npm run dev`, what each force does in a short paragraph, and the hero images. Confirm `npm test` and `npm run build`.

**Exit:** the Done section is true.

## If you are resuming

Trust `docs/STATUS.md` for the phase. Re-read that phase and the normative sections it depends on. Do not redo finished phases unless a regression test fails. Do not reopen the locks in `docs/DECISIONS.md`. Leave the tree compilable. A resume that starts by rewriting the renderer is a mistake; start from the first failing exit criterion.
