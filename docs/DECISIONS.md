# Locked decisions

These choices are made. `PROMPT.md` is the spec that follows from them. An implementing agent changes one only when the spec is impossible to carry out, and then writes the replacement here before continuing.

## The application is a TypeScript program, drawn with Three.js

The city is a Vite application: a pure simulation in TypeScript, and a Three.js view of the same state. The human installs Node.js 22 LTS or newer. The project stays source in git. There is no game-engine project, no binary scene format, and no account or asset-store login.

This matches the way the city is watched. The camera is a helicopter, not a person on the sidewalk. At that distance, a physically based WebGL view — atmosphere, water, instanced buildings, reflective curtain-wall materials, tiny vehicles — can carry the picture. The same language runs the simulation tests and the picture, so an agent can finish the model, prove two policies grow different cities, and then look at the frames.

Unity, Unreal, and Godot were set aside because their scenes are editor products. They can look extraordinary, and they are a poor fit for an agent that has to author, run, and repair the whole program from this repo with almost no human steps. A from-scratch rasterizer was set aside because the months would go into the renderer before a single road existed.

The renderer path is Three.js `WebGLRenderer`. The visual bar is a clear late-day aerial of a coastal city: glass and metal towers where the architecture calls for them, a working waterfront, wet green lowlands, snow still on the high peaks. Street-level photorealism is out of scope. The zoom never needs to reach a doorway. People and cars are small, readable objects, shown when the camera is near enough.

## Geometry is generated, not downloaded

Buildings, trees, cars, and people are procedures. Downloaded city kits would fix one architectural look, fight the architecture control, and drag licenses and file weight into an MIT repo. At helicopter scale, a well-shaded grammar of extrusions, roofs, window grids, and a few distinct civic silhouettes reads more clearly than a hero mesh repeated across eight kilometers.

Fonts are the exception: vendored OFL files, with their license text, so the panel does not depend on a font CDN.

## One landscape family

Every map is a north-Pacific coast: ocean and a bay to the west, a river, a calm green plain, and a snow-capped mountain wall to the north and east. The seed changes the coastline, the islands, the river, and the hills. It does not change the biome. The user still has a real map choice — curated coasts plus any seed — and the promise in the overview stays true for every one of them.

Real map tiles and OSM imports are out. They add licenses, keys, and someone else's street plan, which would fight a simulation whose streets are an outcome.

## The city fills developable land, not the ocean and not the peaks

Completion is 80% of the cells that are allowed to be built on, after water, steepness, and the nature protections implied by the nature control. A high nature setting keeps shore, river, and a green wedge as countryside, and the city still finishes when the land it is allowed to use is mostly in use. Wilderness is the rus in the name. It is not unfinished city.

## The opening is scripted. The rest is a model.

The first road, then the outpost, are a short prelude so that opening is always readable. From year 3 on, growth is a small Lowry-style model: basic jobs are sited first, other jobs and housing follow population, and a cell's score decides where. Government, transport, housing, architecture, and nature change coefficients, hard constraints, and the road grammar. They are not captions painted onto one city.

The academic numbers on the instrument panel are measured from the result (land-use entropy, jobs-housing balance, sprawl, green space per person, commute proxy, a measured morphology). The morphology label is computed from the streets, not copied from the government control.

## The panel is an instrument laid over the landscape

Dark machined glass, cool type, one brass control to begin. The live terrain is behind it. After the city begins, the same panel returns as instruments: the genesis choices are visible and inert. Pause, speed, the sun, and the camera are ways of watching. They do not edit the city. A new city is a full restart.

## Out of scope

Saving a half-built year, disasters, budgets the user can spend, audio, phones, multiplayer, and any control that changes genesis after the city has begun. A seed plus the genesis parameters reproduce the city from year 0. That is the save system, encoded in the URL.
