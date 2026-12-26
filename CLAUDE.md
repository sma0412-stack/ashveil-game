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
| `data/*.json` | All game content. `species.json` is about 3 MB: never read it whole, use `grep`/`jq`/`node -e`. Moves and items added by hand are in `extra.json` (one entry per line), what the imported ones do in battle is in `move_effects.json`, `ability_hooks.json`, `species_effects.json` and `z_effects.json`; `npx tsx tools/apply-battle-data.mts` writes them into `moves.json`, `abilities.json` and so on. |
| `src/` | TypeScript reference implementation and browser prototype (Vite + Canvas). `src/battle/` is the battle engine, one file per topic (see below). |
| `tests/` | Vitest suite (about 1,300 tests). `tests/fixtures/data` holds invented data for engine tests. `tests/world-integrity.test.ts` checks every map (walls, water, warps on exit tiles, reachability, a random-walk collision fuzz). |
| `cpp/` | Engine-independent C++17 core (battle, AI, creatures, scripts, saves, evolution, encounters, waystones). No Unreal headers. |
| `cpp/src/generated/` | The C++ battle engine and AI, WRITTEN BY `tools/generate-cpp.mjs` from `src/battle`. Never edit or read it: change the TypeScript. |
| `cpp/tests/conformance/*.json` | Recorded results from the TypeScript engine. The C++ must reproduce them exactly. |
| `unreal/Ashveil/` | The Unreal project. Open `Ashveil.uproject`. |
| `unreal/Ashveil/Plugins/AshveilCore/` | COPY of `cpp/` made by `tools/sync-unreal.mjs`. Never edit the copy. |
| `unreal/Ashveil/Content/GameData/` | COPY of the runtime JSON from `data/`. Never edit the copy. |
| `unreal/Ashveil/Source/Ashveil/` | Unreal-side wrappers: `UAshveilGameSubsystem`, `UAshveilBattleSession`, `AAshveilCharacter`. |
| `tools/` | Converters, importers, conformance exporters, the Unreal sync script. `tools/story-walker.mts` walks the whole story by itself and lists what nobody could reach (`npx tsx tools/story-walker.mts --log`; a test runs it too). `tools/fight-lab.mjs` measures how hard a fight is for what the player can own by then (`node tools/fight-lab.mjs <fight id> --team`, fights in `tools/fight-lab.json`). |
| `desktop/` | Electron wrapper that packages `dist/` as a Mac app (`npm run build`, then `node desktop/build-mac.mjs`). See `docs/MAC_APP.md`. |
| `docs/battle-mechanics-audit.md` | What the battle engine covers, what is missing and how sure we are of each rule. `battle-mechanics-history.md` is the old log: search it, don't read it. |
| `ASHVEIL_DESIGN.md` | The region/story design document. |

## Commands

```bash
npm install                 # once
npm test                    # vitest, must stay green
npm run typecheck
npm run dev                 # browser prototype at http://localhost:5173
npm run cpp:generate        # write the C++ battle engine from src/battle
npm run conformance:export  # re-record TS reference results into cpp/tests/conformance/
npm run cpp:test            # build the C++ core with CMake and replay the conformance cases
npm run unreal:sync         # copy cpp/ and data/ into the Unreal project
```

## How to change a game rule (the workflow that keeps everything in step)

1. Change the TypeScript (`src/`), add or update a Vitest test, `npm test`.
2. Battle rules (`src/battle/`): `npm run cpp:generate`. The C++ writes itself; `tests/cpp-generated.test.ts` fails if you forget.
   Everything else (creatures, data loading, evolution, scripts, saves, encounters, getting ready between battles in `src/core/training.ts`) is
   still written twice: make the same change by hand in `cpp/src/*.cpp`.
3. `npm run conformance:export` then `npm run cpp:test`. A mismatch prints the first differing log line.
4. `npm run unreal:sync`. `tests/unreal-sync.test.ts` fails if you forget.
5. Commit everything together.

Learnsets: `species.json` `learnset` is level-up moves; `teachable` holds TM/HM, egg and tutor moves
(re-import with `python3 tools/import-learnsets.py --mirror`). Use `GameData.legalMoves()` for "a move this
species can know".

Content-only changes (new species, trainers, maps, dialogue) are just JSON: edit `data/`, run
`npm test`, then `npm run unreal:sync`.

## Where battle code lives

The Battle class is split over files by topic (`src/battle/<topic>.ts`). Open only the file you need; to find a method,
`grep -n "^  name(" src/battle/*.ts`.

| Topic | What is in it |
| --- | --- |
| `battle` | Battle state and setup only. |
| `turn` | Turn order (`runTurn`), end of turn. |
| `moves` | Choosing and using a move up to the hits, targets, "can it act", protection and immunity, status moves. |
| `hits` | A damaging move: who it reaches, each hit, drain, recoil, contact and item reactions, what follows the move. |
| `damage` | Stats, speed, type match-ups, base power, crits, accuracy, `computeDamage`. |
| `effects` | Every `onHitEffects` type (`applyEffectsInner`), stat changes, statuses, volatiles. |
| `abilities`, `items` | Ability and item behaviour that isn't part of a hit. `items` also has the bag, catching and running. |
| `fields` | Weather, terrain and field effects. |
| `switching` | Entering, leaving, dragging out, Mega Evolution, Terastallizing. |
| `faints` | Losing HP, boss shields, fainting, exp, end of battle. |
| `zmoves`, `shadow`, `bag` | Z-Moves; Shadow creatures and calling; items and orbs used in battle (what an item does is in `src/core/bag.ts`). |
| `creature`, `types`, `util`, `ai` | One creature in battle, shared types, small helpers, the opponent's choices. |
| `expert`, `outlook` | The expert opponent (aiTier 3): tries its options on copies of the battle (`fork`, `src/core/copy.ts`) and judges how each will end. |

Outside battle, `src/core/training.ts` holds what creatures can do to get ready: remember moves, learn from tablets (items with `teaches`),
catch up in level, train effort values, change their ability. Its screens are `src/ui/prepare.ts` (scripts open them with `service` and `sheet`)
and `src/ui/bag.ts`. A trainer with `formal` allows no bag and no Shift, and both teams are shown before the battle.

Story data that changes with the state: `visibleIf` on people, `requires` on warps and triggers, `if` on an option of a choice, `alt` on a tile
(another look, solid or not, while a condition holds: tides, bridges; `mapNow` in `src/overworld/mapState.ts`), `newGame.script` for the opening.

The expert plays real turns on a copy, so a new rule needs nothing there. A new field of the battle that points at game data, or at something
only ever replaced as a whole, goes into `SHARED` in `expert.ts`; a cache that must not follow the copy is cleared in `fork`. It knows the other side's whole
team but never what was chosen for the turn. It takes 0.1 to 1 second a turn, so the app lets it think while the player chooses (`ponderAll`, `think`).

A turn can stop in the middle: when one of the player's leaves (U-turn, Eject Button) and `opts.asksWhoComesIn` is set, `awaiting` holds the exit,
`pendingReplacements(0)` names the slot and `replace` goes on with the turn (`goOn`). So nothing may be kept in local variables from one
action to the next: it belongs in the battle's state. Whoever fills the gaps loops until none is left.

In TS a topic file is `export const topic = part({ ...methods })`; `this` is the Battle. State with an
initial value stays in the class in `battle.ts`. Give methods an explicit return type.

## The generated C++ battle engine

`tools/generate-cpp.mjs` translates the TypeScript to C++ on a small runtime (`cpp/include/ashveil/js.h`, `cpp/src/js.cpp`:
values, records, lists, maps). It knows the part of the language the engine uses; anything else stops it with the file and the
code in question. Then write the rule another way or teach the tool. Things it refuses: `catch`, labels, `for...in`, regular
expressions other than `/\{word\}/g` in `replace`, `switch` on anything but texts, `x++` used as a value on a variable that isn't
plainly a number, a function kept for later that uses a variable which still changes, and methods
named like those of lists and maps (`has`, `get`, `map`, `shift`...).
`cpp/include/ashveil/battle.h` and `cpp/src/battle.cpp` are the hand-written class around it that Unreal talks to. A new thing for
Unreal to see goes there (`writeState`).

## Gotchas in the hand-written C++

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
  (`.gitattributes` is set up). Run `git lfs install` once per machine. `assets/sprites/` is
  deliberately exempt and stored in plain git.

## Rules that follow the mainline games (keep them)

- A fifth move is offered, never forced: `gainExp`/`tryEvolve` return `offered`, the UI asks.
- Exp. Share (`progression.json` `expShare`): creatures that faced the foe get full exp, the rest half.
- Running: `floor(spe*128/foeSpe) + 30*(attempts-1)` out of 256; never from trainer or boss battles. Instead of sending the next creature after one
  faints the player may try to run once.
- Items that would do nothing are refused and not used up. Balls are hidden in trainer battles.
- The box never leaves the party without a creature able to fight; boxed creatures are healed.
- A lost battle costs a tenth of the money (`progression.json` `lossFee`; without it half) and returns you to the last rest point.

## Working style for this repo

- Small steps, test after each, commit often with clear messages.
- Before reading a big file, check its size (`wc -c`). Search instead of reading when you can.
- If a mechanic's real-game behaviour is uncertain, say so and leave a note in
  `docs/battle-mechanics-audit.md` rather than guessing silently.
