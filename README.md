# Monster Tamer Engine (Phase 1)

A data-driven 2D top-down monster-taming RPG engine in TypeScript, Vite and HTML5 Canvas. The engine knows no creatures, moves, abilities or items. Everything is read at runtime from `./data/*.json`, and sprites come from `./assets/sprites/{id}.png`, with a generated placeholder when a file is missing.

## Commands

```bash
npm install
npm run dev          # play at http://localhost:5173
npm test             # vitest, 118 tests
npm run typecheck
npm run build        # dist/ with data/ and assets/ copied alongside
npx tsx tools/import-pokepaste.ts tools/examples/sample-team.txt --dry-run
npx tsx tools/convert-ashveil.ts            # merge data/ashveil_*.json into the canonical files
python3 tools/fetch_1025_species.py        # on your own machine: base data from PokeAPI, then the converter
```

Controls: arrows or WASD to move, Z or Enter to confirm or talk, X or Esc to go back, M for the pause menu (party, bag, save, load, fast travel, flags). Evolution items are used from the Bag; level, gender and friendship evolutions happen after a battle in which the creature levelled up. In battle, M toggles mega evolution and C toggles the crystal power-up on the move screen.

## Layout

```
data/                 live game data (replace with your region)
  species.json moves.json abilities.json items.json fields.json trainers.json
  progression.json world.json typechart.json natures.json id-map.json
assets/sprites/       {id}.png, optional
src/core/             data types + loader + validator, creature model, RNG
src/battle/           battle.ts (engine), ai.ts (trainer AI tiers 0-2)
src/overworld/        gameState.ts (flags), save.ts, script.ts (NPC events), overworld.ts
src/render/           sprite loader with fallback
src/main.ts           browser UI (title, overworld, dialogue, menus, battle screens)
src/core/evolution.ts evolution checks and application
src/core/forms.ts     form-key resolution shared by engine, validator and converter
tools/                paste importer, Ashveil converter, PokeAPI fetch script
tests/                engine tests run against tests/fixtures/data (frozen mock data) and
                      tests/fixtures/ashveil (frozen copy of the Ashveil authoring files)
```

Engine tests use `tests/fixtures/data`, not `./data`, so you can replace `./data` with your real content without breaking them. A separate test runs the cross-reference validator over `./data` and fails if any id points at something that doesn't exist. The browser also logs validator problems to the console at startup.

Two files go beyond your original list. `typechart.json` holds the type list, effectiveness chart and which types count as airborne. `natures.json` holds nature names and stat modifiers. Both live in data so that no type or nature is hardcoded.

## Ability hook vocabulary (abilities.json)

Each ability has a `hooks` object, and the engine interprets these keys:

| Hook | Keys | What it does |
|---|---|---|
| `onSwitchIn` | `setWeather`, `setTerrain`, `setPseudo`, `turns`, `allowRefresh`, `foeStats` | Field setup or stat drops on entry; `allowRefresh: false` leaves an active field's timer alone |
| `onImmunity` | `flags`, `types`, `stats` | Moves with a listed flag or type don't affect the holder; optional boost when one is blocked |
| `onAllyTailwind` | `stats` | Boost when a speed-multiplying side condition starts on the holder's side |
| `onRedirect` | `types?` | Doubles: draws in single-target foe moves of these types (all if omitted) |
| `onModifyMoveType` | `fromTypes?`, `toType`, `ignoreTypeChart`, `powerMultiplier` | Type override; with `ignoreTypeChart` the move is always 1x, immunities included |
| `onModifyDamage` | `doublesSplash.powerMultiplier`, `singlesStabMultiplier`, `damageMultiplier` | Doubles splash onto the target's ally; STAB override in singles |
| `onTryHit` | `absorbType`, `healPercent`, `reflectPercent`, `stats` | Absorbs a type; heals, boosts, and/or reflects part of the would-be damage |
| `onDamagingHit` | `contactStacks {max, recoilPercentPerStack \| recoilSteps}`, `stats` | Contact counter; recoil is per-stack or a step table like `[0.125, 0.1667, 0.25]` |
| `onHpThreshold` | `threshold`, `formChange`, `aboveForm`, `belowForm`, `stats`, `once` | One-way (`formChange`) or two-way (`aboveForm`/`belowForm`) form switching at an HP fraction |
| `onBeforeMove` | `stance {offensiveForm, defensiveForm, defensiveFlag}`, `autoMega` | Stance swap before acting; automatic mega evolution |

I added `onTryHit` to your list because absorption has to happen before damage is calculated, which `onDamagingHit` is too late for. Percentages written as whole numbers (`healPercent: 25`) are read as 25% by both the engine and the converter.

**Form keys.** Abilities shared by several species can name forms by key instead of id. A key resolves against the holder's root species: an exact species id first, then `"base"` (the root itself), then `{root}-{key}`, then the root species if its name contains `({key})`. That last rule is how `"coffin"` maps to a base entry named "... (Coffin)".

**Moves.** Multi-hit moves support `accuracyDecayStartHit`: once the first hit connects, hits up to `min` land automatically, and from the start hit onward each hit rolls at `accuracy - decay × (hit - start + 1)`. On-hit effects can carry `condition` (`oppositeGender`, `sameGender`, `targetFemale`, `targetMale`), and `setHazard` takes `layers`. The `any` target behaves like `normal` in 2v2. Moves flagged `snipe` ignore redirection.

**Evolution methods:** `level`, `level_gender`, `happiness` (friendship ≥ value on level-up), `item`, and `flag` (a story switch). `onEvolveMove` and level-0 learnset entries are taught on evolving. Species may set `genderLock` and `hiddenAbility`.

Forms are ordinary species entries with suffix ids (`"4-shattered"`, `"2-mega"`), listed in the base species' `altForms`. Form changes keep the HP percentage. Mega forms adopt the form's first ability and persist through switching. Stance and threshold forms revert on switch-out.

## Ashveil authoring format and the converter

Region content is written in `data/ashveil_species.json`, `ashveil_moves.json` and `ashveil_abilities.json` (objects keyed by id, inline `altForms`, `target`/`value` evolutions, whole-number percentages). `tools/convert-ashveil.ts` turns them into the canonical files the engine loads:

- inline forms become separate species entries (`563-enraged-unleashed`) linked by `baseSpecies`, and a form's `requiredItem` becomes a mega stone item
- evolutions, hook names, categories, flags, multi-hit keys and percentages are normalised
- anything referenced but undefined gets a placeholder marked `"stub": true`: abilities (no effect), moves (no-effect status move), items, types (neutral matchups), hazards, field conditions, and forms an ability needs but the authoring file never defined
- the full validator runs on the result; nothing is written if there are errors

It upserts by id, so it is safe to re-run after every edit. To find what still needs real definitions: search the data files for `"stub": true`.

## Base data from PokeAPI

`tools/fetch_1025_species.py` runs on your own machine (this project's cloud container can't reach pokeapi.co). It reads `pokemon`, `pokemon-species`, `evolution-chain`, `move`, `ability`, `type` and `nature`, writes the canonical `species`, `moves`, `abilities`, `typechart` and `natures` files, then runs the converter. Responses are cached in `.pokeapi-cache/`, so re-runs are fast. Existing files are backed up to `data/.backup/<timestamp>/` first. Learnsets come from one version group per species (scarlet-violet, else sword-shield, else ultra-sun-ultra-moon), and `data/fetch-report.json` records which group each species used.

What PokeAPI does not provide, so you must hand-write it:
- **Ability behaviour.** Fetched abilities have a description but empty hooks, and are marked `stub`.
- **Move flags.** Fetched moves get `flags: []`. Contact, wind and other flags must be added by hand where abilities depend on them.
- **Field and hazard effects** for moves such as weather, hazard or tailwind moves.
- **Unusual evolution conditions** (time of day, location, held item...). The script records them in a `note` and maps the evolution to `flag` when there is no level, item or friendship rule to use.

The script merges rather than replaces: fetched ids win, and other entries (Ashveil, and for now the Phase 1 mock content) are kept. Custom types are kept in the type chart so that content still validates.

## Boss shields

`trainers.json` → `bossShields: { bars, clearStatusOnBreak, onBreakStats, slot }`. Each lethal hit while a bar remains removes the bar, refills HP and discards overflow damage. The HP box shows the bars as pips.

## Paste importer

```bash
npx tsx tools/import-pokepaste.ts team.txt --id rival-3 --name "Rival" --format doubles --ai 2 --shields 2
```

Names are resolved through `data/id-map.json` first, then by matching `name` in the data files, ignoring case and punctuation. Any unresolved name stops the import with a list of what to add to `id-map.json`, unless you pass `--allow-unmapped`. The importer merges into `trainers.json` by id. A file with several `=== [format] Name ===` teams produces one trainer per team.

## Simplifications to review

These are choices I made, not franchise-exact behaviour:

- **Damage rounding.** I floor after each multiplier. Reference calculators use 4096-based fixed-point rounding, so results can differ by about 1 HP.
- **Capture.** One probability roll, not the multi-shake check.
- **Experience.** One growth curve (level³) for every species. On level-up, a new move replaces the oldest automatically, with no prompt. The same applies to moves learned on evolution.
- **Friendship.** The only source is +5 per level-up, and the starting value is 70.
- **Redirection.** Only abilities and the `redirect` volatile can redirect moves. Priority among several redirectors is simply the first one found.
- **Turn order.** Speed is computed once at the start of the turn, after megas resolve. It doesn't update mid-turn.
- **Terrain.** Terrain multipliers apply to every creature, not only grounded ones.
- **Missing mechanics.** Protect, confusion, abilities outside the hook table, and more than one weather or terrain at a time are not implemented. The volatile statuses that work are taunt, torment, infatuation and flinch.
