# urbsetrus

A city and countryside simulator. You set the map and the forces that will shape the city — economy, government, architecture, nature, movement, housing — and then you watch. The choices stay fixed. The city grows from a single road and an outpost until it has used about 80% of the land it is allowed to build on. You fly over the result.

The landscape is always a north-Pacific coast: a bay, wet green lowlands, and mountains that keep their snow. What changes is the city.

This repository is the MIT-licensed project. The application is specified in [PROMPT.md](PROMPT.md) and has not been written yet. [docs/DECISIONS.md](docs/DECISIONS.md) records the choices already made (TypeScript, Three.js, procedural cities, no engine install beyond Node.js). [docs/STATUS.md](docs/STATUS.md) is where a build session marks its place.

## Build it

In a fresh agent session, say:

> Read docs/CONTEXT.md, docs/STATUS.md, and PROMPT.md. Continue the Urbsetrus build from the recorded phase. Do not reopen locked decisions.

If a session ends, say the same thing again. The status file is the handoff.

The only install the build should ask for is [Node.js 22 LTS](https://nodejs.org/) or newer. Nothing from an asset store, and no game engine.
