# Ashveil handoff guide

This is for the developer taking the project over in Unreal. It covers getting the project, the first
build, how the code is split, how to use it from Blueprints, how Blender fits in, and what is left.
`CLAUDE.md` in the repository root is the short version for an AI assistant.

## 1. Getting the project

The repository is on GitHub (`sma0412-stack/ashveil-game`). The owner adds you as a collaborator
(repository Settings, Collaborators, Add people); you accept the email invite.

On Windows:

1. Install Git for Windows and Git LFS (Git for Windows usually includes LFS). Then run once:
   ```bash
   git lfs install
   ```
2. Clone, either with GitHub Desktop (File, Clone repository) or:
   ```bash
   git clone https://github.com/sma0412-stack/ashveil-game.git
   ```
3. If the work is still on the branch `claude/boss-shields-torque-forms` rather than `main`, switch to it:
   ```bash
   git checkout claude/boss-shields-torque-forms
   ```
4. Install Node.js 22 (LTS) if you want the browser prototype, the tests and the sync script. Then
   `npm install` in the repository folder.

A ZIP download from GitHub also works, but you lose the history and can't push back, so prefer a clone.

## 2. First build in Unreal

What you need: Unreal Engine 5.x from the Epic Games Launcher, and Visual Studio 2022 with the
"Game development with C++" workload (it brings the Windows SDK and the Unreal integration). Rider
works too.

1. Go to `unreal/Ashveil/`.
2. If your engine isn't 5.5, right-click `Ashveil.uproject` and choose "Switch Unreal Engine
   version", pick yours.
3. Right-click `Ashveil.uproject` and choose "Generate Visual Studio project files".
4. Open `Ashveil.sln`, set the configuration to "Development Editor", build the `Ashveil` project.
5. Double-click `Ashveil.uproject` to open the editor. Make an empty level, press Play: you should
   be an invisible capsule that walks with WASD or the left stick and runs with Shift or gamepad B.
   The Output Log should not show "Game data failed to load".

### Honest status of the Unreal code

The plain C++ core (`cpp/`, copied into `Plugins/AshveilCore`) is tested: it compiles with gcc and
clang in C++20 with strict warnings, and reproduces 300 recorded battles, 80 creature rolls and 554
world-logic cases from the TypeScript engine exactly (thousands more battles are replayed while it is worked on).
The battle engine in it (`cpp/src/generated/`) is not written by hand: a tool translates it from the TypeScript.

The Unreal-facing code (`Source/Ashveil/*`, the `.Build.cs` and `.Target.cs` files, the `.uplugin`)
has NOT been compiled by Unreal yet. It was written against the UE 5.x API from memory. Expect a few
small fixes on the first build. The most likely ones:

| Symptom | Fix |
| --- | --- |
| Errors inside `nlohmann/json.hpp` such as C4668 "is not defined as a preprocessor macro" | In `AshveilCore.Build.cs` add `bEnableUndefinedIdentifierWarnings = false;` (on newer engines the setting may be `CppCompileWarningSettings.UndefinedIdentifierWarningLevel = WarningLevel.Off;`) |
| "declaration hides class member" / shadowing errors in the core | In `AshveilCore.Build.cs` add `ShadowVariableWarningLevel = WarningLevel.Warning;` (or `CppCompileWarningSettings.ShadowVariableWarningLevel`) |
| Warnings about `int` to `size_t` conversions treated as errors | Same place: lower that warning level, or add casts in `cpp/src` and re-sync |
| Crash or error creating Input Actions in `AAshveilCharacter`'s constructor | Move the body of `BuildInput()` into `BeginPlay()` and use `NewObject<...>(this)` instead of `CreateDefaultSubobject`. Better long term: make real Input Action assets in the editor |
| `FString(int32, const TCHAR*)` constructor missing in `AshveilCoreBridge.h` | Use `FString(UTF8_TO_TCHAR(S.c_str()))` instead |

The hand-written code of the battle session and the game subsystem has at least been through an ordinary compiler: `node
tools/check-unreal.mjs` checks it against the real core and small stand-ins for Unreal's own types (`tools/unreal-stand-ins/`). That finds
typos and calls that no longer fit the core, not what Unreal's own headers would object to. The character class isn't covered.

If you fix something in the core, fix it in `cpp/` (not the copy), run `npm run cpp:test`, then
`npm run unreal:sync`. For the generated battle files that means changing the tool (`tools/generate-cpp.mjs`) or the runtime
under them (`cpp/include/ashveil/js.h`), then `npm run cpp:generate`. If a compiler complains about a warning in them, silence it in
the list at the top of `names.h` (also written by the tool).

## 3. How the code is split

```
src/battle/                  the battle rules (TypeScript)
cpp/                         plain C++ rules, no Unreal (source of the copy below)
cpp/src/generated/           the battle engine in C++, written by tools/generate-cpp.mjs from src/battle
unreal/Ashveil/
  Ashveil.uproject
  Config/                    default game mode = AAshveilGameMode, Enhanced Input on,
                             Content/GameData staged as loose files in packaged builds
  Content/GameData/*.json    copy of data/ that the game reads at runtime
  Plugins/AshveilCore/       copy of cpp/ built as an Unreal module (no PCH, no unity build)
  Source/Ashveil/
    AshveilGameSubsystem     the game's state and rules, reachable from any Blueprint
    AshveilBattleSession     one battle in progress
    AshveilCharacter         player pawn with the prototype's movement and camera
    AshveilTypes             Blueprint structs (creature view, script request, ...)
```

The idea: Unreal owns everything you see, hear and touch (levels, collision, characters, UI,
cameras, effects). The core owns what the rules say happens (damage, AI choices, script branches,
encounters, evolution, saves). Unreal asks the subsystem, shows the result, and reports back.

## 4. Using it from Blueprints

Get it anywhere with Get Game Instance, then Get Subsystem (class AshveilGameSubsystem).

**Talking to an NPC.** On interact: `StartNpcScript(MapId, NpcId)` returns a request. Loop:

- `Say`: show `Text` (and `Speaker`) in your dialogue box, then `ResumeScript(0)`.
- `Choice`: show `Options`, then `ResumeScript(chosenIndex)`.
- `Battle` / `BossBattle`: `StartTrainerBattle(TrainerId, MapId, SecondTrainerId, PartnerId)` or
  `StartBossBattle(BossId, MapId, PartnerId)` with the ids from the request (`SecondTrainerId` and `PartnerId` may be
  empty), run the battle (below), then `ResumeScript(Outcome.bWon ? 1 : 0)`. A loss aborts the script.
- `Warp`: open level `Map`, place the player at `TileToWorld(Tile)`, then `ResumeScript(0)`.
- Status `Done` or `Aborted`: close the dialogue.

**Trigger zones.** Put a box volume per entry in the map's `"triggers"` list, tagged with its id.
When the player moves, collect the ids they overlap and call `UpdateTriggers`. If it returns true,
run `StartTriggerScript` with the returned id. After loading a level call `ArriveInMap`.

**Encounters.** Each tick the player moves, call `AddWalkDistance(MapId, distanceInTiles, onGrass)`.
It returns true with a battle session when an encounter starts.

**A battle.** Loop: show `GetNewLog()` lines one by one. If `IsOver()`, call `FinishBattle` and
handle `bWhitedOut` (teleport to `RespawnMap`/`RespawnTile`), `Evolutions` and `MoveOffers`. If
`GetPendingReplacements()` isn't empty, let the player pick from `GetBench()`, call
`ReplaceFainted` and go back to the start of the loop. Otherwise for each player slot pick `ChooseMove` /
`ChooseSwitch` / `ChooseItem` / `ChooseCatch` / `ChooseRun` / `ChooseCall`, then `CommitTurn()`. The foe's AI runs inside
`CommitTurn`. An expert opponent (aiTier 3) needs up to about a second for that, so call `ThinkAhead()` every frame while the player is choosing: it
works a few milliseconds at a time and `CommitTurn` uses what it found. `ChooseCall` (calling out to one's own creature) takes the place of `ChooseRun` in trainer battles: it ends a
Shadow creature's Hyper Mode, wakes a sleeper, or else raises accuracy by one stage.

**Who comes in.** `GetPendingReplacements()` isn't only for creatures that fainted. When one of the player's leaves
in the middle of a turn (U-turn, Baton Pass, Eject Button, Emergency Exit), the turn stops there and waits for the same
answer; `ReplaceFainted` then plays the rest of the turn, so there are new log lines afterwards. It can also happen
right as the battle starts. The foe's own replacement comes in once the player's gaps are filled, at the same moment.

**Tag battles.** With a second trainer or a partner each trainer has one place on its side. `GetPartner()` says who travels with
the player. `IsPartnerSlot(Slot)` is true for the partner's place: don't show commands for it, it decides for itself. Each
creature's view has a `Team` (0 or 1) that says whose it is.

**Shift.** With `bOffersShift` on, the battle stops after a foe goes down and `GetShiftOffer` names who comes next. Ask the player
whether to change, then `AnswerShift(PartyIndex)`, or `AnswerShift(-1)` to stay. When one of the player's own faints in a wild battle and `CanRunInstead()` is true, offer
running as well: `RunInstead()`.

**Command menu checks.** Before showing a slot's commands, call `SkipsCommand(Slot)`: if true the
creature has no choice this turn (recharging after Hyper Beam, or locked into Fly, Solar Beam, Outrage
and similar), so skip the menu and call `ChooseMove(Slot, 0)`; the core replaces or skips it.
Hide or refuse Switch and Run when `CanSwitchOut(Slot)` is false (trapped). A switching move (U-turn, Volt
Switch, Baton Pass...) needs nothing special: the question comes after the hit, as above. `SwitchInAfter` names
someone beforehand instead, and then nobody is asked.

**Mega Evolution, Tera and Z-Moves.** Show those buttons only when `CanMegaEvolve(Slot)`, `CanTerastallize(Slot)` or a
non-empty `GetZMoves(Slot)` says so, and pass at most one of them on to `ChooseMove`. `GetZMoves` has one name per move ("" where
the held crystal does nothing for that move). A crystal that brings moves of its own gives four names of its own instead, and then
`MoveIndex` counts in that list. Each side has one Z-Move per battle; after that the list is empty.

**The bag in battle.** `GetBag()` lists everything with its `Pocket`: `medicine` and `battle` items go through `ChooseItem`, `orb`
items through `ChooseCatch`. Ask `WhyItemFails(Slot, ItemId, PartyIndex, MoveIndex, TargetSlot)` first: it returns the line to show when the
item would do nothing (then stay in the menu), or an empty text. An item with `bForOneMove` (an Ether) needs the player to pick a move
as well. Throwing an orb is all the player's side does that turn, so go straight on to `CommitTurn`; `TargetSlot` matters only
against a trainer with two creatures out. `CommitTurn` takes the chosen items out of the bag and puts back what was not used up in
the end, so the Blueprint never touches the counts. Only wild creatures can be caught, and a trainer's Shadow creatures once the
bag holds an item with `snags`. Whatever was caught joins the party or the box in `FinishBattle`, which gives the lines to show
afterwards in `Messages` (who joined, what Pickup found, money).

**The bag outside battle.** `UseItem(ItemId, PartyIndex, MoveIndex)` covers medicine, mints and items that give levels or make a creature
evolve, and those that change an ability. `bUsed` is false, and the item still there, when it would have done nothing.

**Maps that change.** A tile in a map's `legend` may have an `alt`: `{ "if": <condition>, "solid": false, "look": ... }`. While the condition holds the
tile is that instead (water that has run off, a bridge that has swung over). Check the conditions after every script (`EvaluateCondition`-style through
`GameState::checkCondition`) and swap the meshes and collision. `newGame.script` in `world.json` is the scene that opens a new game: run it after `NewGame`.
A trigger with `once` also fires for a player who arrives inside it.

**Getting ready between battles.** A script can stop at a request of kind `Service`: `remember` (list `GetRememberableMoves(PartyIndex,
bInherited)`, then `LearnMove`), `catchUp` (`GetCatchUpLevel()`, then `CatchUp(PartyIndex)`) or `train` (`Train(PartyIndex, Stat, Points)`,
which returns what the stat has afterwards). Tablets (pocket `tablet` in `GetBag()`) teach the same way: `WhyTabletFails(ItemId, PartyIndex)`
says who can't learn the move, `LearnMove` teaches it, and the tablet stays in the bag. `LearnMove` returns false when four moves are known and
no `ForgetIndex` was given: ask the player and call it again. A request of kind `Sheet` wants a trainer's team shown (`GetTrainerSheet`). When
that function says `bFormal`, the battle allows no bag and no switch between two of the foe's creatures, so show both teams before
`StartTrainerBattle` and let the player change the order: whoever is first (in doubles the first two) leads. The prototype's screens for all of
this are in `src/ui/prepare.ts` and `src/ui/bag.ts`.

**Evolutions.** The subsystem evolves creatures at once and tells you (`Evolutions`). The prototype asks first (`src/ui/evolution.ts`: the
player can stop it). To offer that in Unreal, `tryEvolve` has to move behind a call the evolution screen makes when it is done.

**Learning a fifth move.** A creature that already knows four moves never loses one on its own.
Each entry in `Outcome.MoveOffers` (and each `Evolutions[i].OfferedMoves`) is a question for the
player: "forget which move?". Answer with `TeachMove(Uid, ForgetIndex, MoveId)`, or do nothing if
they choose not to learn it.

**Box.** A creature caught with six in the party goes to the box (`GetBox()`). `DepositToBox`,
`WithdrawFromBox` and `SwapWithBox` return an empty string when done, or the reason they refused
(for example, it was the last creature able to fight). Creatures put in the box are healed.

**Saves.** Call `SetPlayerPosition` first, then `SaveGame("slot1")`. Files go to
`Saved/SaveGames/slot1.json` in the same format as the browser prototype, so a browser save can be
loaded in Unreal.

**Waystones / fast travel.** `UseWaystone(NodeId)` attunes it and returns `Ready` with `Targets`,
`NoCarrier` (no creature from the waystone line in the party) or `Blocked` with `Text`.

## 5. Building the maps

The prototype's maps live in `data/world.json` (tile grids with NPCs, warps, triggers, encounter
tables, fast-travel nodes, puzzles). Use them as layout blueprints: `GetMapJson(MapId)` returns one
map's JSON. 1 tile = 100 units. Data x goes to Unreal +Y, data y goes to Unreal -X (so the camera,
which looks along +X, shows the map the same way round as the prototype).

Keep NPC, trigger and warp ids identical to the data; the scripts and saved switches refer to them.

Each legend entry can say what a tile is: `look` (wall, house, water, tree, pit, stone, vine, moss,
and for the Hearthspring healing halls sanctuary, counter, spring, brazier) tells you which kind of
mesh to place, `counter: true` means the player can talk to an NPC standing on the far side of that
tile (the healer's desk; the 2D prototype adds one tile of reach in `Overworld.facingNpc`), and `exit` (door, stairs, ladder, lift, path) marks tiles
that a warp stands on. Every warp is on an exit tile and every exit tile leads somewhere (a test
checks this), so a door mesh goes exactly where the data has a door. Water and walls are always
solid; put collision on them.

The tile grid is the collision and layout truth, but natural areas (themes cave, forest, shrine,
field) should not look like squares. The prototype draws their walls, pools, chasms, grass and moss
through a smooth field: occupancy interpolated between tile centres plus a little seeded noise
(`src/render/organic.ts`). Straight runs keep their edge on the tile boundary, corners round off by
up to a third of a tile, and long edges wander by a few pixels. In Unreal, do the same with landscape
splines or sculpted meshes that follow the tile outline loosely; keep the collision on the tiles.

Outdoor maps are wide caverns that end in a ledge. The `ledge` look is solid: it is the lip of a
cliff, and past it the ground simply stops over the depths of the mountain. The prototype cuts those
tiles out of the ground, draws a short rock face under the lip, and paints a parallax vista behind
everything (`src/render/depths.ts`: far walls and pillars with distant lights, falling water, light
shafts, mist and rising motes, a palette per theme). In Unreal, build the plateau's edge as a cliff
mesh and put real distant geometry, fog and lights below and beyond it; that drop is what makes the
areas feel open. Two tools shaped these maps and can be rerun on new ones (`--map id`):
`tools/expand-maps.mts` pads a map with open ground and a ledge, shifting every coordinate that
points into it, and joins the new ground only to the part of the map you can cross without passing
an NPC, trigger or warp, so no gate can be walked round; `tools/roughen-borders.mts` lets the
remaining border walls wander. Both are one-shot per map. Old saves whose position became solid are
moved to the nearest open tile on load (`Overworld.settleOnFreeTile`).

Quests live in `data/quests.json`: each has a `kind` (main or side), a title, an optional
`startIf` condition and a list of steps, each with a `doneIf` condition in the same condition
format scripts use. Nothing about quests is saved; progress is worked out from switches and
variables every time (`src/overworld/quests.ts`, `ashveil::questStatuses`, and
`UAshveilGameSubsystem::GetQuests` for Blueprints). The log has four tabs: main in progress (with the
next step), main done, side in progress, side done. Show only finished steps and the next one, never
later steps. When you add story content, add its quest steps against the switches it sets; the
world-integrity test fails if a quest waits on a switch nothing sets.

Town tiles can also be `lamp` (an iron post with a teal lantern, which is a light source) and
`planter` (a flower box); both are solid props.

People can carry an `outfit` in the data (`skin`, `hair`, `top`, `bottom`, `accent` as hex colours,
`style` one of villager, child, elder, robe, hood, guard, miner, apron, hero, and `hairStyle` 0 to 3).
The prototype paints them as small pixel figures from that (`src/render/people.ts`); in Unreal it is
a hint for which character model and material colours to use. Missing fields come from a hash of
the NPC id, so every NPC still looks the same each time.

## 6. Movement and camera

`AAshveilCharacter` reproduces the prototype: walk 4.5 tiles/s, run 7.5, reaches full speed in
0.06 s and stops in 0.05 s, analog stick speed, radial dead zone 0.2, faces the direction of travel,
fixed tilted camera (pitch -38, FOV 30, arm 1400) with lag speed 6 and a 0.25 s look-ahead. All of it
is editable on the Blueprint child of the character. For the HD-2D look, add a post-process volume
with depth of field (tilt-shift style blur), bloom, and use sprite characters (Paper2D flipbooks or
textured planes facing the camera) on 3D sets.

## 7. Blender and other tools

Nothing special is needed: Unreal imports files from Blender like from any other tool.

- **FBX** is the usual route for meshes, skeletal meshes and animations (Blender: File, Export, FBX;
  in Unreal drag the file into the Content Browser). Model in metres; check scale and facing on
  the first import and keep those export settings.
- **glTF/GLB** also imports in Unreal 5.
- **Send to Unreal**: Epic publishes a Blender add-on that pushes assets straight into an open Unreal
  editor. I believe it's distributed through Epic's GitHub (EpicGames/BlenderTools), which needs your
  GitHub account linked to an Epic account. Check the current instructions before relying on it.
- Keep the `.blend` source files in the repository too (for example `art/`), they go through LFS.
  The exception is `assets/sprites/` (the prototype's PNG sprites), which is stored in plain git.
- Textures from Photoshop, Krita, Aseprite and so on import as PNG/TGA/PSD.

## 8. What's done and what isn't

Done: the battle engine (formulas, fields, bosses with shields, AI tiers, Megas and forms, doubles),
creatures, evolution, story scripts, factions and reputation, chapters and level caps, waystone fast
travel, encounters, saves. Chapters 1 to 3 are playable in the browser prototype.

Not done: a few rare battle rules (`docs/battle-mechanics-audit.md` lists them). Unreal: no levels, art, UI, audio or battle scene yet.

Open design questions from the project owner are listed in `docs/OPEN_QUESTIONS.md`.

## 9. Keeping the rules in step

The battle rules exist once, in TypeScript (`src/battle/`, quick to test, runs in a browser). `npm run cpp:generate`
writes the C++ that Unreal runs. The rest of the rules (creatures, data loading, evolution, scripts, saves,
encounters) exist twice, in `src/` and `cpp/src/`, and need the same change on both sides. The conformance
tests prove that the two agree. After a change: a test in TypeScript, `npm run cpp:generate`,
`npm run conformance:export`, `npm run cpp:test`, `npm run unreal:sync`.

If you later decide to drop the TypeScript, keep the generated files as they are and edit them from then on,
or rewrite the battle engine in ordinary C++ with the recorded battles as the check. The generated code is
correct but not pleasant to read.

Run battles on one thread only (the game thread). Several can be open at the same time, but they share a table of
texts and reference counts that are not protected against two threads at once.
