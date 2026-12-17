# Context for a fresh session

Urbsetrus is a watchable city simulation. The product is specified. The application is not started until `docs/STATUS.md` says otherwise.

## Read in this order

1. `docs/STATUS.md` — where the work stopped.
2. `docs/JOURNAL.md` — if it exists. Append-only notes from the implementing agent: seeds, timings, screenshot critiques, any deviation.
3. `docs/DECISIONS.md` — why the stack and the scope are locked.
4. `PROMPT.md` — the normative spec. Read "How to use this document," then the phase you are on, then every section that phase names. Do not skim the acceptance tests.

If a sentence in this folder disagrees with the code, trust the code for behavior and trust `PROMPT.md` for what still must be true. If a sentence here disagrees with `PROMPT.md`, trust `PROMPT.md`.

## Resume sentence

The human can start or continue the build by saying:

> Read docs/CONTEXT.md, docs/STATUS.md, and PROMPT.md. Continue the Urbsetrus build from the recorded phase. Do not reopen locked decisions.

## Rules that survive compaction

- Carry out `PROMPT.md` until its acceptance section passes. Do not stop between phases to ask whether to continue.
- Do not reopen the engine, the language, the asset approach, or the parameter list.
- Ask the human only to install Node.js 22 LTS or newer, or to approve a system install that cannot be done from the repo. The ask is specified in `PROMPT.md`.
- Do not create a second specification. Record deviations in `docs/DECISIONS.md` and `docs/JOURNAL.md`.
- Do not commit or push unless the human asks.
- After every phase, update `docs/STATUS.md` before doing anything else. A session that ends without that update strands the next one.
