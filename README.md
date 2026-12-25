# Monster Tamer Engine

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

Controls: arrows or WASD to move, Shift to run, Z or Enter to confirm or talk, X or Esc to go back, M for the pause menu (party, bag, save, load, fast travel, flags). Evolution items are used from the Bag; level, gender and friendship evolutions happen after a battle in which the creature levelled up. In battle, M toggles mega evolution and C toggles the crystal power-up on the move screen.

A standard-mapping gamepad also works: the left stick or d-pad moves, A confirms, B goes back and is held to run, and Start opens the menu.

Overworld movement is analog and free, in any direction. A part-tilted stick walks proportionally slower (radial dead zone 0.2). Speed eases in and out over about a tenth of a second. The player faces the exact input angle and is drawn facing the nearest of 8 directions. The camera trails the player with a slight lead in the walking direction. Up to three living party members walk single file along the leader's path (`FOLLOW_GAP` tiles apart); they don't collide with anything, and the line resets on warping. The tuning constants are at the top of `src/overworld/overworld.ts` and in `drawOverworld` in `src/main.ts`.

Battle mechanics were checked against the main series games and Showdown; what was fixed and what is still missing is listed in `docs/battle-mechanics-audit.md`.

## Unreal and the C++ core

The rules also exist as engine-independent C++20 in `cpp/` (battle, AI, creatures, scripts, saves,
evolution, encounters, waystones). `npm run conformance:export` records seeded results from the
TypeScript engine and `npm run cpp:test` checks the C++ reproduces them exactly. The Unreal project
is `unreal/Ashveil/`; `npm run unreal:sync` copies the core and the data into it. Start with
`docs/UNREAL_HANDOFF.md`. `docs/CLAUDE_HANDOFF_PROMPT.md` is a ready-made first prompt for an AI
assistant, and `CLAUDE.md` holds the rules it reads automatically.

## Layout

```
data/                 live game data (replace with your region)
  species.json moves.json abilities.json items.json fields.json trainers.json
  progression.json world.json typechart.json natures.json id-map.json
assets/sprites/       {id}.png, optional
src/core/             data types + loader + validator, creature model, RNG
src/battle/           the engine, one file per topic (list in CLAUDE.md), ai.ts (trainer AI tiers 0-2)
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
| `onSwitchIn` | `setWeather`, `setTerrain`, `setPseudo`, `turns`, `allowRefresh`, `foeStats`, `selfStats`, `download`, `trace` | Field setup or stat changes on entry; `allowRefresh: false` leaves an active field's timer alone; `download` raises Attack or Sp. Atk by the foes' weaker defence; `trace` copies a foe's ability unless it is `cantBeCopied` |
| `onImmunity` | `flags`, `types`, `airborne`, `statusMoves`, `onlySuperEffective`, `stats` | Moves with a listed flag or type don't affect the holder; `statusMoves` blocks other creatures' status moves (Good as Gold); `onlySuperEffective` lets only super-effective damaging moves through (Wonder Guard); `airborne` marks a floating immunity (Levitate) that also keeps the holder off the ground and is cancelled by Gravity and Smack Down; optional boost when one is blocked |
| `onAllyTailwind` | `stats` | Boost when a speed-multiplying side condition starts on the holder's side |
| `onRedirect` | `types?` | Doubles: draws in single-target foe moves of these types (all if omitted) |
| `onModifyMoveType` | `fromTypes?`, `toType`, `ignoreTypeChart`, `powerMultiplier` | Type override; with `ignoreTypeChart` the move is always 1x, immunities included |
| `onModifyEffectiveness` | `negateImmunities: {moveType: [targetTypes]}` | The listed immunities become 1x for this user's moves (Scrappy) |
| `ignoreStatusImmunity` | `true` | Can poison Poison and Steel types (Corrosion). Type-based status immunities come from `statusImmunities` in typechart.json |
| `onModifyDamage` | `doublesSplash.powerMultiplier`, `singlesStabMultiplier`, `damageMultiplier` | Doubles splash onto the target's ally; STAB override in singles |
| `onTryHit` | `absorbType`, `healPercent`, `reflectPercent`, `stats` | Absorbs a type; heals, boosts, and/or reflects part of the would-be damage |
| `onDamagingHit` | move filter, `contactStacks {max, recoilPercentPerStack \| recoilSteps}`, `stats`, `othersStats`, `setWeather`, `setTerrain`, `setHazardOnAttacker` | After a matching damaging hit: contact counter (recoil per stack or a step table like `[0.125, 0.1667, 0.25]`), boosts to the holder or to everyone else, or field effects (Sand Spit, Seed Sower, Toxic Debris); `attackerVolatile {id, chance}` (Cursed Body) |
| `onHpThreshold` | `threshold`, `formChange`, `aboveForm`, `belowForm`, `stats`, `once` | One-way (`formChange`) or two-way (`aboveForm`/`belowForm`) form switching at an HP fraction |
| `onBeforeMove` | `stance {offensiveForm, defensiveForm, defensiveFlag}`, `autoMega` | Stance swap before acting; automatic mega evolution |

Standard abilities use a second set of generic hooks, written in `data/ability_hooks.json` and merged into `abilities.json` by `npx tsx tools/apply-battle-data.mts` (re-run it after a fetch). Most take a list of entries; an entry applies when all its conditions hold. Conditions: `weather` (list of weather ids), `terrain` (list of terrain ids), `statused`, `statuses` (list), `hpAtMost` (fraction), `fullHp`, `itemLost`, `volatiles` (list), `movesLast`, `activeTurnsBelow`, `allyAbilities` (list). Move filters: `types`, `flags` (any of), `category`, `maxPower`, `recoil`, `secondary`, `healing`, and for damage hooks `superEffective`, `notVeryEffective`, `crit`, `contact`.

| Hook | What it does |
|---|---|
| `statMultipliers` | Multiplies the holder's stats (Huge Power, Swift Swim, Guts) |
| `basePower` | Multiplies the base power of matching moves (Technician, Iron Fist, Blaze) |
| `damageDealt` / `damageTaken` | Final multiplier on damage dealt / taken by matching hits (Tinted Lens, Sniper / Multiscale, Filter, Thick Fat) |
| `stabMultiplier`, `ignoreBurnDrop` | Replaces the 1.5x same-type bonus; a burn doesn't halve physical damage |
| `unaware`, `moldBreaker` | Ignore the other side's stat stages; ignore the target's defensive hooks |
| `onSwitchOut` | `healPercent`, `cureStatus` when withdrawn (Regenerator, Natural Cure) |
| `onResidual` | End of turn: `stats`, `healPercent`, `cureStatusChance` (Speed Boost, Rain Dish, Shed Skin) |
| `onContact` | Hit by contact: `statuses` + `chance`, `damagePercent`, `attackerStats`, `volatile` (Static, Rough Skin, Gooey); `bothVolatile` (Perish Body), `giveAbility` (Mummy), `swapAbility` (Wandering Spirit), `stealItem` (Pickpocket) |
| `stealsOnHit` | Takes the target's item after a hit when the holder has none (Magician) |
| `onKO`, `onStatDropped` | Boost after a knockout (`stats`, or `highestStat` for Beast Boost) / after a foe lowers a stat (Defiant) |
| `statusImmunities`, `volatileImmunities`, `preventStatDrops` | Can't get these statuses / volatiles; foes can't lower these stats (`true` = all) |
| `statChangeMultiplier` | Multiplies received stat changes (Simple 2, Contrary -1) |
| `priority` | Adds priority to matching moves; `blockedByTypes` makes foes of those types immune (Prankster) |
| `accuracy`, `evasion`, `noGuard` | Accuracy multipliers for the holder's moves / moves aimed at it; everything hits |
| `secondaryChanceMultiplier`, `suppressSecondaries`, `blockSecondaries` | Serene Grace, Sheer Force, Shield Dust |
| `multiHitMax`, `critStage`, `critImmune` | Skill Link, Super Luck, Battle Armor |
| `sturdy`, `magicGuard`, `poisonHeal` | Survive a hit from full HP; no indirect damage; poison heals |
| `onSwitchIn.selfStats` | Boosts the holder on entry (Intrepid Sword) |
| `onFainted` | `damagePercent`, `contactOnly`, `lastHp`: hurts the attacker that knocked the holder out (Aftermath, Innards Out) |
| `onHitDealt`, `onFlinch`, `onCritTaken` | Status chance on the holder's hits (Poison Touch); boost when it flinches (Steadfast) or takes a crit (Anger Point) |
| `ruin` | One stat (`"def"` etc.) of every other creature on the field x0.75 (the Ruin abilities) |
| `trapsFoes` | `types?`, `groundedOnly?`, `exceptAbility?`: foes can't switch or run (Shadow Tag, Arena Trap, Magnet Pull) |
| `blocksPriority`, `contactIgnoresProtect` | Priority moves fail against the holder and its ally (Queenly Majesty); contact moves go through Protect (Unseen Fist) |
| `protean`, `becomeHitType` | Becomes its move's type once per switch-in (Protean, Libero); becomes the type of the move that hit it (Color Change) |
| `truant`, `pressure`, `suppressesWeather` | Acts every other turn; foes' moves aimed at it cost an extra PP; weather has no effect while it is out (Cloud Nine) |
| `drainHurts`, `statusMoveAccuracy`, `moody`, `powerPerFaintedAlly` | Liquid Ooze, Wonder Skin, Moody, Supreme Overlord |
| `klutz`, `weightMultiplier`, `noRecoil`, `stickyHold`, `anchored`, `synchronize`, `earlyBird`, `flinchChance`, `alwaysCritAgainst` | Klutz, Heavy/Light Metal, Rock Head, Sticky Hold, Suction Cups, Synchronize, Early Bird, Stench, Merciless |
| `decoy`, `stall` | First matching hit does no damage, once per battle (Disguise, Ice Face); moves last in its priority bracket (Stall) |
| `allyBasePower`, `allyDamageTaken`, `statusImmunitiesWhen` | Battery, Power Spot; Friend Guard; Leaf Guard |
| `aura`, `auraBreak`, `noContact`, `ignoresRedirection`, `mirrorStats` | Dark/Fairy Aura, Aura Break, Long Reach, Propeller Tail, Mirror Armor |
| `onAnyFaint`, `inheritsAllyAbility`, `healsAllyStatusChance`, `boostHighestStat` | Soul-Heart, Receiver, Healer, Protosynthesis/Quark Drive. Also `onSwitchIn.clearScreens`, `allyHealPercent`, `frisk`, `onImmunity.allyMoves`, `onModifyMoveType.flags` |
| `earlyPinchBerries`, `berryEffectMultiplier`, `berryHealBonus`, `blocksFoeBerries`, `regrowBerry`, `reuseBerry` | Gluttony, Ripen, Cheek Pouch, Unnerve, Harvest, Cud Chew. They act on items whose `held.berry` is true |
| `cantBeCopied` | Trace and similar can't copy it; on its own this does not make an ability count as working |

I added `onTryHit` to your list because absorption has to happen before damage is calculated, which `onDamagingHit` is too late for. Percentages written as whole numbers (`healPercent: 25`) are read as 25% by both the engine and the converter.

**Form keys.** Abilities shared by several species can name forms by key instead of id. A key resolves against the holder's root species: an exact species id first, then `"base"` (the root itself), then `{root}-{key}`, then the root species if its name contains `({key})`. That last rule is how `"coffin"` maps to a base entry named "... (Coffin)".

**Moves.** Multi-hit moves support `accuracyDecayStartHit`: once the first hit connects, hits up to `min` land automatically, and from the start hit onward each hit rolls at `accuracy - decay × (hit - start + 1)`. `accuracyDecaySteps` replaces the fixed amount with a list of penalties, each measured from base accuracy (Torque Screw uses `[10, 25, 40, 60, 100]` from hit 4, so hit 8 onward can never land). Situational move fields (all in `data/move_effects.json`, read by `src/core/types.ts` `MoveDef`): `powerBoost` (conditions such as `targetStatus`, `weather`, `targetInvulnerable`, `allyFaintedLastTurn`), `powerPerBoost`, `statSource`, `firstTurnOnly`, `needsTargetAttacking`, `removesTargetItem`, `recharge`, `charge` (two-turn moves, with `invulnerable` tags that `hitsInvulnerable` can reach), `rampage`, `sureHitForTypes`, `typeByField` (Weather Ball, Terrain Pulse), `delayed` (Future Sight), `breaksProtect` (Feint, Shadow Force), `hitsAirborne` (Thousand Arrows), and `fixedDamage` kinds including `counter` (Counter, Mirror Coat, Metal Burst). On-hit effects can carry `condition` (`oppositeGender`, `sameGender`, `targetFemale`, `targetMale`), and `setHazard` takes `layers`. The `any` target behaves like `normal` in 2v2. Moves flagged `snipe` ignore redirection.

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

The model follows the boss system in the fan game Pokemon Rejuvenation, as read from its battle scripts. A boss has a number of shields. While a shield is up, damage that would take HP to the shield's threshold (0 by default, meaning a KO) stops there: the shield breaks, HP refills to full, the rest of the damage is discarded, and that shield's break effect runs. This applies to all damage, including burn, weather and recoil. A survive-at-full-HP item is checked before the shield. Once the shields are gone the boss takes damage normally.

Bosses live in an optional `data/bosses.json`:

```json
{ "bosses": [{
  "id": "grove-titan", "name": "Grove Titan", "shields": 2,
  "capturable": true, "entryText": "{name} blocks the path!",
  "immunities": { "moves": ["some-move-id"] },
  "mon": { "speciesId": "3", "level": 20, "ability": "steady", "nature": "hardy", "evs": {}, "ivs": {}, "moves": ["3"] },
  "onEntry": { "terrain": "ember-confluence" },
  "onBreak": {
    "2": { "threshold": 0.5, "message": "{name} cracks!", "bossStats": { "def": 1 } },
    "1": { "form": "shattered", "cureStatus": true, "foeSide": [{ "id": "caltrops", "layers": 2 }] }
  }
}]}
```

`onBreak` is keyed by the shield count at the moment it breaks, so the highest key breaks first. `"*"` covers any shield without its own entry. `onEntry` takes the same fields and runs once when the boss first enters. Effect fields, applied in this order: `message`, `terrain`/`terrainTurns`, `bossVolatiles`, `foeVolatiles`, `form`, `ability` (its switch-in hook runs), `weather`/`weatherTurns`, `cureStatus`, `clearVolatiles` (`true` for the built-in negative set, or a list of ids), `clearStatDrops`, `resetStats`, `foeStatus`, `bossSideStatus`, `foeSide`, `bossSide` (hazard or side-condition ids), `pseudo`/`pseudoTurns`, `types`, `moves`, `item`, `bossStats`, `foeStats`.

A wild boss is started from an NPC script with `{ "cmd": "bossBattle", "boss": "grove-titan", "winSwitch": "titan-down" }`. You can't run from it. It can only be caught if `capturable` is true and every shield is gone; a caught boss loses its held item, EVs and any moves a break effect gave it. A trainer creature becomes a boss with `"boss": "<id>"` (or an inline definition) on its party entry. The older `bossShields: { bars, clearStatusOnBreak, onBreakStats, slot }` on a trainer still works and becomes a boss whose every shield has the same effect. The HP box shows shields as pips.

Not carried over from that system: summoned allies (SOS), delayed or repeating effects, music changes, custom script hooks, and the special "can't break" threshold.

## Field effects (fields.json `terrains`)

A field is active for a whole battle when the map sets `battleTerrain`, or when a move, ability or boss effect sets it. Besides `typeMultipliers`, `statModifiers`, `moveTransforms`, `accuracyMultiplier` and `endOfTurn` rules, a field can have:

`phases`, which run in order and loop, each lasting `turns` end-of-turn ticks. A phase adds its own multipliers, stat modifiers, rules and accuracy on top of the base field (multipliers stack). The Luminae Grotto tide is two phases.

`events`, which fire at the end of turn `firstTurn` (default `every`) and every `every` turns after that, optionally only during one `phase`. Tremors and the Root Heart pulse are events.

A rule or event can filter with `onlyTypes` and `groundedOnly`, then apply `damagePercent`, `boosts` and `status` (with `statusChance` in percent) to everyone covered except `exemptTypes`, and `healPercent` to `healTypes` (or to everyone covered). `message` replaces the per-creature damage line.

The twelve `confluence-*` fields are my own design: the design doc describes each Confluence but gives no numbers, so every multiplier, interval and percentage in them is a first pass to tune in playtesting.

## Chapters, factions and waystones (progression.json)

`chapters` carry the level cap (`null` means uncapped, used for Chapter 16 and the Epilogue), the switch that unlocks them (the previous chapter's last milestone), and optionally the Confluence field and side quest. Scripts can test `{ "chapter": ">=", "value": 3 }`.

`factions` clamp reputation to `min`..`max` and name standings with `tiers`. With `opposes`, gaining reputation with one faction costs the rival `ratio` of that amount (0.5 for the Concord and Choir, which is my placeholder, not something the design doc specifies). Scripts can test `{ "repTier": "choir", "atLeast": "trusted" }`.

`waystones` lists the 13 waystones (Wellspring upper terminal plus one per Confluence) and `lineSpecies` (`50`, `51`). A map's `fastTravelNode` with a waystone id is only attuned by touching it, travel needs a party member of that line (alternate forms count), and travel starts from a waystone rather than the pause menu. `blockedIf` makes a waystone unusable while a condition holds (Wasteland Bastion uses the switch `bastion-tunnel-collapsed` as the example).

## Chapters 1-3 (world.json)

The mock world is gone. `world.json` now has the Underlevels, Hearthfall, the Wellspring outer terminal, Verdant Hollow and its Confluence hall. Maps can have `triggers`: zones that run a script on `enter`, or on `run` (running while inside). The Verdant vine maze uses a `run` zone, so rushing resets it and walking past the blooms opens it. Script command `giveCreature` adds a creature. Losing a battle returns you to the last place your team was healed.

Content the design doc does not specify, so I wrote it: the starter choice (Ashveil regional lines of Litwick (Psychic/Poison), Whismur (Dark/Fairy) and Slakoth (Fighting/Ground), each ending at a base stat total of 535, given from a nest box with fixed starting moves; their stats, learnsets, abilities and evolution levels 16 and 36 are my design), all wild encounter tables, every trainer team and level, the distorted creature (a level 4 Rattata boss with one shield), dialogue, the names Odile, Driller Hask, Driller Venn, Acolyte Lisle and Acolyte Bram, and the side-quest rewards. The Verdant Keeper is left unnamed ("Keeper of Verdant Hollow"), as in the doc.

Ashveil regional species have no learnsets in `ashveil_species.json` yet, so they can't appear wild or as gifts (they would know no moves). The validator now rejects that, and the early chapters use official species that have no Ashveil variant and no Dragon types.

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
