# Ashveil: notes for Claude

A 2D-prototype / Unreal-bound creature-taming RPG. Read this whole file before changing anything.
The human-facing version of this is `docs/UNREAL_HANDOFF.md`.

## The one rule that must never break

Do NOT hardcode official franchise names, copyrighted characters, creature stats, moves, abilities
or artwork into source code or unit tests. All game data loads at runtime from JSON files in `data/`
using numeric ids (`"1"` to `"1025"`) and custom suffix ids (`"462-ashveil"`, `"563-enraged-mega"`,
`"yggrath-boss"`). Engine tests use the invented fixtures in `tests/fixtures/data/`. New behaviour
is driven by data fields and generic hooks, never by `if (id == "some-real-move")`.

## Layout

| Path | What it is |
| --- | --- |
| `data/*.json` | All game content. `species.json` is about 1.5 MB: never read it whole, use `grep`/`jq`/`node -e`. |
| `src/` | TypeScript reference implementation and browser prototype (Vite + Canvas). `src/battle/battle.ts` is the battle engine. |
| `tests/` | Vitest suite (214 tests). `tests/fixtures/data` holds invented data for engine tests. |
| `cpp/` | Engine-independent C++20 port of the rules (battle, AI, creatures, scripts, saves, evolution, encounters, waystones). No Unreal headers. |
| `cpp/tests/conformance/*.json` | Recorded results from the TypeScript engine. The C++ must reproduce them exactly. |
| `unreal/Ashveil/` | The Unreal project. Open `Ashveil.uproject`. |
| `unreal/Ashveil/Plugins/AshveilCore/` | COPY of `cpp/` made by `tools/sync-unreal.mjs`. Never edit the copy. |
| `unreal/Ashveil/Content/GameData/` | COPY of the runtime JSON from `data/`. Never edit the copy. |
| `unreal/Ashveil/Source/Ashveil/` | Unreal-side wrappers: `UAshveilGameSubsystem`, `UAshveilBattleSession`, `AAshveilCharacter`. |
| `tools/` | Converters, importers, conformance exporters, the Unreal sync script. |
| `docs/battle-mechanics-audit.md` | What battle mechanics are done and what is still missing. |
| `ASHVEIL_DESIGN.md` | The region/story design document. |

## Commands

```bash
npm install                 # once
npm test                    # vitest, must stay green
npm run typecheck
npm run dev                 # browser prototype at http://localhost:5173
npm run conformance:export  # re-record TS reference results into cpp/tests/conformance/
npm run cpp:test            # build the C++ core with CMake and replay the conformance cases
npm run unreal:sync         # copy cpp/ and data/ into the Unreal project
```

## How to change a game rule (the workflow that keeps everything in step)

1. Change the TypeScript (`src/`), add or update a Vitest test, `npm test`.
2. Make the same change in `cpp/src` (the files mirror the TS ones: `battle.ts` -> `battle.cpp`, etc.).
3. `npm run conformance:export` then `npm run cpp:test`. A mismatch prints the first differing log line.
4. `npm run unreal:sync`. `tests/unreal-sync.test.ts` fails if you forget.
5. Commit everything together.

Content-only changes (new species, trainers, maps, dialogue) are just JSON: edit `data/`, run
`npm test`, then `npm run unreal:sync`.

## C++ port gotchas

- RNG must be consumed in exactly the same order as the TS, or every later number differs. Keep
  short-circuit order (`a && rng.next() < p` is not `rng.next() < p && a`).
- JS rounding: `Math.round` is `floor(x + 0.5)` (`jsRound`), `Math.trunc` is `jsTrunc`.
- `||` defaulting in TS treats 0 and NaN as missing; the port copies that deliberately.
- JSON key order matters for some messages: the core uses `nlohmann::ordered_json` and `OrderedMap`.
- Never name a function or variable `check`, `verify`, `ensure`, `checkf`, `PI`, `TEXT`: Unreal
  defines these as macros. (`GameState::check` was renamed `checkCondition` for this reason.)
- The core must not include Unreal headers. It throws `std::runtime_error`; both Unreal modules set
  `bEnableExceptions = true`.

## Unreal side

- Engine version in `Ashveil.uproject` is "5.5". If the developer uses another version, right-click
  the `.uproject` and choose "Switch Unreal Engine version". No `.uasset` files exist yet.
- None of the Unreal C++ (`unreal/Ashveil/Source`, the plugin `.Build.cs`) had been compiled by Unreal
  when this was written; it was written against the UE 5.x API from memory and the plain C++ core was
  compiled with gcc and clang. Expect a few small compile fixes on first build. See the
  "First build" section of `docs/UNREAL_HANDOFF.md` for the likely ones.
- Map coordinates in the data are tiles (x right, y down). 1 tile = 100 Unreal units.
  `UAshveilGameSubsystem::TileToWorld` maps data (x, y) to Unreal (X = -y, Y = x).
- Binary assets (`.uasset`, `.umap`, `.fbx`, `.blend`, textures, audio) go through Git LFS
  (`.gitattributes` is set up). Run `git lfs install` once per machine.

## Working style for this repo

- Small steps, test after each, commit often with clear messages.
- Before reading a big file, check its size (`wc -c`). Search instead of reading when you can.
- If a mechanic's real-game behaviour is uncertain, say so and leave a note in
  `docs/battle-mechanics-audit.md` rather than guessing silently.
