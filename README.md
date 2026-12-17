# Urbsetrus

**Urbs et rus** — city and countryside. A creative instrument, not a game.

You choose a coast and a set of forces, and the city that grows there is the
playback of those forces. Nothing is editable after **Begin the city.**: the
choices become the city's history. It grows from one road and an outpost until
it has used most of the land it is allowed to build on — then you fly over it.
Pause, change the pace, drag the sun, open the instruments and read what the
streets measured. Abandon it and begin a different city whenever you like.

The landscape is one biome: a north-Pacific coast with a bay open to the west,
wet green lowlands, and a mountain spine that keeps its snow through summer.
What changes is the city.

![The hero coast](docs/images/hero-aerial.png)

Begin, and the opening is always the opening: one road in year 0, a shed and
eight dwellings in year 1 — a short road and a small outpost on the harbor
water, not a downtown.

![Year 1, from the harbor](docs/images/year1-harbor.png)

## Run it

You need **Node.js 22 or newer**. Check with `node -v`; if it is missing or
older, install it from [nodejs.org](https://nodejs.org) (the LTS installer on
Windows/macOS, or your distro's package manager on Linux).

```sh
npm install
npm run dev
```

Open the printed `http://localhost:5173` URL. The launch panel appears over a
live view of the coast: pick a curated coast or survey a new seed, set the
forces, watch the forecast answer, and press **Begin the city.**

```sh
npm test         # the simulation suite (runs once, exits)
npm run build    # typecheck + production bundle into dist/
```

There is no audio, no network, no account. Everything is generated
deterministically from the seed — the same choices always grow the same city.

## The forces

**Economy** decides what the city works at. Heavy industry lets mills and
plants lead, with housing following the work; port commerce puts the waterfront
first; knowledge gathers offices where transit can reach them; tourism spends
the shore and the views; balanced lets no single trade dominate.

**Government** decides who lays out the streets. Laissez-faire sends building
to wherever land is cheap, mixing uses tightly; municipal planning draws a
grid with buffers between uses and a belt that holds for a while; the
developmental state corridors districts ahead of demand; localists build
several small centres with short streets and short buildings.

**Architecture** is the material grain: curtain-wall glass and metal once the
city can carry a skyline; warm masonry and pitched roofs; brutalist concrete
masses with deep shadow; low timber among trees; monumental axes, plazas and a
few towers; or eclectic, which runs brick → concrete → glass as the years
pass.

**Nature** is how much of the shore, the river and the wedge stays
countryside. It protects a shore band, a riparian belt and a green wedge (plus
parks) before the city begins, and the protection is locked with the genesis.

**Transport** decides highways, rail, block scale, and how far a building may
stand from a street. Automobile spreads the city along highways with larger
blocks; transit concentrates it within a walk of the stations; walkable keeps
blocks small and builds no highway; freight brings rail and highway to the
works before the houses.

**Housing** decides who the neighbourhoods are for: detached lots moving
outward (market sprawl); homes and shops on the same streets (mixed); taller
social housing with smaller footprints (social dense); or low houses with
planted gaps (garden suburbs).

**Growth** is how hard the city pushes outward each year.

![Glass at completion, from the skyline camera](docs/images/glass-skyline.png)
![Garden at completion, from the same skyline camera](docs/images/garden-skyline.png)
![The launch panel, with the forecast](docs/images/launch-panel.png)
![The instruments drawer during a run](docs/images/instruments.png)

## Flying and instruments

While the years walk: keys `0`–`4` set the pace (pause, 1×, 4×, 16×, 64×), `P`
pauses. Click the canvas to lock the pointer and fly — **W A S D**, **Q** down,
**E** up, **Shift** fast, **Ctrl** slow, the wheel changes speed, **Esc**
releases. The instruments drawer (top-right) shows what was actually measured:
population and its sparkline, jobs, the land-use bar, the skyline the buildings
really have, the morphology the streets really made — plus the observation-only
sun slider, **Resume cinematic**, and **New city**, which discards the run and
returns you to the panel, same choices, editable again.

Add `?at=120&shot=aerial` (and `&debug=1`) to the URL for capture-friendly
framing; these flags skip the panel and are how the screenshots here were made.

## How it is built

Two strict layers: `src/sim` is pure deterministic TypeScript (typed arrays,
two mulberry32 streams, no `Math.random`, no DOM, no `three` — a test reads the
files to enforce that), and `src/render` + `src/ui` read from it and paint with
Three.js on a raw WebGL canvas. The app is Vite + vanilla TS; tests run under
Vitest; there is no UI framework and no game engine. The full normative
specification is [PROMPT.md](PROMPT.md); [docs/DECISIONS.md](docs/DECISIONS.md)
records the locked choices; [docs/JOURNAL.md](docs/JOURNAL.md) is the build
log; [docs/STATUS.md](docs/STATUS.md) is the handoff.

### For agent sessions

In a fresh session, say:

> Read docs/CONTEXT.md, docs/STATUS.md, and PROMPT.md. Continue the Urbsetrus
> build from the recorded phase. Do not reopen locked decisions.

If a session ends, say the same thing again. The status file is the handoff.
