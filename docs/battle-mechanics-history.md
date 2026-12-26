# How the battle rules were built (history)

Working notes from building the engine, in the order things were done. Parts of it are out of date: later work closed most of the gaps it lists,
including the "Still missing" section at the end. For what the engine does today read `battle-mechanics-audit.md`. This file is only useful to find out
why one rule is the way it is: search it, don't read it whole (150 KB).

Checked against how the main series games (generation 7 onward) and Pokemon Showdown resolve a turn. Where I relied on memory of Showdown's simulator code rather than a source I re-read, it says so.

## Field-setting moves (added later)

The weather moves (including Hail as its own damaging weather), the four terrains, Trick Room, Gravity, Reflect, Light Screen, Aurora Veil (fails outside snow or hail), Tailwind, Safeguard, Mist, Stealth Rock, Spikes, Toxic Spikes (absorbed by a grounded Poison type) and Sticky Web now work, as do the four Surge abilities. All of it is data in `data/standard_fields.json` and `data/move_effects.json`. Known simplifications: terrain boosts are applied as a damage modifier after weather rather than as a base-power modifier, so rounding can differ by a point from the games; Grassy Terrain does not halve Earthquake, Bulldoze or Magnitude; Misty Terrain does not yet stop confusion (confusion itself is not implemented); Light Clay and Damp Rock do not extend durations yet; a weather move used while the same weather is up fails, which matches the games.

## Fixed in this pass

The damage formula now rounds the way the games do. Each multiplier is applied as a fraction of 4096 and exact halves round down, instead of flooring after every step. The order is spread, weather, field, critical hit, random roll, STAB, type, burn, then final modifiers (items, abilities, screens). Stats are floored after stat stages are applied. Type-boosting held items now raise base power rather than final damage. Screens give 2732/4096 instead of 1/2 in doubles. Accuracy is floored before the roll.

Moves that hit 2 to 5 times now land 2 or 3 hits 35% of the time each and 4 or 5 hits 15% each. They were uniform.

The struggle-style fallback move now costs a quarter of the user's max HP. Before, it cost a quarter of the damage it dealt.

The checks before a creature acts now run in Showdown's order: sleep, freeze, flinch, taunt and torment, infatuation, paralysis. A frozen creature thaws when hit by a damaging Fire move, or when it uses a move flagged defrost.

Bad poison now exists as its own status ("tox"). It deals 1/16 of max HP times a counter that rises each turn, up to 15. The counter restarts on switching out. The sleep counter is stored on the creature, so a creature that falls asleep in one battle stays asleep into the next.

A damaging move's added status effect now fails silently when the target is immune or already has a status. Before, it printed "It doesn't affect...". A status move aimed at a creature that already has a status prints "But it failed!". A healing move used at full HP fails. Stat changes that are already at +6 or -6 report "won't go any higher/lower". The rise and fall messages now use "harshly" and "drastically" where the games do.

Move flags were imported from Showdown's move data for 715 of 721 moves with `tools/import-move-flags.mts`. Only 1 move had its contact flag before. The other six are the custom moves plus Vice Grip, which Showdown spells "visegrip".

Type rules from the flags:
- Grass types are immune to powder moves (`flagImmunities` in typechart.json).
- Status moves ignore type immunity unless flagged `checkImmunity`. That flag is set on the moves Showdown marks with `ignoreImmunity: false`; in the current data, that's Thunder Wave.
- Toxic and Poison Fang inflict bad poison.

## Effort values (EVs)

Every creature that earns exp from a knocked-out foe (it faced the foe, or Exp. Share is on) also
gains the foe's EV yield, before the exp, in wild and trainer battles alike and even at the level
cap. Caps are 252 per stat and 510 in all (Gen 6 onward; Gen 3 to 5 allowed 255 per stat). Yields
come from PokeAPI's `pokemon_stats.csv` (`tools/backfill-ev-yields.mjs`); custom forms use their base
species' yield until they are given their own. Held items can add a bonus to one stat or multiply
the total (`held.evGain`), but no such item is in `items.json` yet.

Not done, and I am not certain of the mainline behaviour: whether catching a creature gives EVs
(I believe exp for catching arrived in Gen 6, and am unsure about EVs), Pokerus doubling, EV-reducing
berries and vitamins.

## Move data checked against Showdown

`tools/check-moves-vs-showdown.cjs` compares `data/moves.json` with Pokemon Showdown's move data (installed separately; see the comment at the top of the script). The first run found a serious import error: every damaging move's stat change was applied to the target. So Overheat, Draco Meteor, Leaf Storm, Close Combat, Superpower, V-create, Hammer Arm and similar moves lowered the foe's stats instead of the user's, and Flame Charge, Power-Up Punch, Ancient Power, Charge Beam, Metal Claw and others raised the foe's stats. That also meant Defiant and Competitive triggered on the wrong side. 71 moves were corrected through `data/move_effects.json`, so a re-import can't undo it:
   - Stat changes now go to the right creature. Self-drops (Close Combat and the rest) carry no chance, so Sheer Force no longer boosts them, as in the games.
   - Newer moves that came in with no effect at all now have one: Population Bomb (10 hits, each checking accuracy), Triple Dive, Twin Beam and Tachyon Cutter (multi-hit), Bitter Blade and Matcha Gotcha (drain), Wave Crash (recoil), Axe Kick (confusion), Barb Barrage, Malignant Chain, Mortal Spin, Sandsear Storm and Wildbolt Storm (added statuses), Springtide Storm, Bleakwind Storm and Bitter Malice (target drops), Mystical Power and Psyshield Bash (self boosts), Headlong Rush (self-drop).
   - Tachyon Cutter and Burning Bulwark had accuracy 0, meaning they could never hit; they now never miss. Flower Trick always crits; Aqua Cutter and Ivy Cudgel have a raised crit rate. Take Heart has 15 PP.
   - Binding moves (Wrap, Fire Spin and the rest) no longer count their trapping as an added effect, so Sheer Force and Shield Dust don't affect it.
   - Missing "protect" flags were added to Draco Meteor, Vice Grip, Mud Bomb, Poltergeist, Shadow Bone, Trailblaze and Bitter Malice, so Protect now blocks them.
   Differences that remain on purpose, because Showdown runs these moves in code our data only approximates: Syrup Bomb lowers Speed once instead of for three turns; Salt Cure, Sparkling Aria and Psychic Noise's Heal Block do nothing extra; Diamond Storm's 50% Defense boost counts as an added effect (Sheer Force removes it; in Showdown it doesn't); Beat Up stays at a fixed 6 hits. A data test now rejects any damaging move that raises the target's stats or has accuracy 0. Self-drops can't be caught by a shape test, so rerun the comparison script after any re-import.

## Batch checked against Showdown's source (December 2026)

From here on each rule is read from Pokémon Showdown's `data/moves.ts`, `data/abilities.ts` and `sim/battle-actions.ts` (MIT licence) before it is written, and the source is named. Done in the first batch:

- Explosion and Self-Destruct (`userFaints: "always"`): the user faints as soon as the move is used, as from Gen 5, so it faints even if every target is immune or protected; the damage still uses its stats. Damp (`preventsSelfKO`) stops these moves before they are used (no faint) and stops Aftermath. Mold Breaker gets through Damp. Misty Explosion and Mind Blown are not in `moves.json` yet.
- Eruption, Water Spout and Dragon Energy (`variablePower` kind `userHpHigh`): 150 times the user's HP share, rounded down, at least 1.
- Tri Attack (20%: burn, paralysis or freeze) and Dire Claw (50%: poison, paralysis or sleep) through `statusOneOf`. As in Showdown, the status is picked first and then can fail on immunity (a Fire type picked for burn is not burned).
- High Jump Kick, Supercell Slam and Axe Kick (`crashOnMiss`): half the user's max HP, rounded down, after a miss, an immunity or a Protect; not when there was no target at all. Magic Guard prevents it.
- Sacred Sword and Darkest Lariat (`ignoresTargetBoosts`): the target's Defense and evasion stages are ignored. Chip Away is not in the data.
- Sunsteel Strike, Moongeist Beam and Photon Geyser (`ignoresAbility`): the target's ability is ignored for that move, as with Mold Breaker. Like Mold Breaker this ignores only the abilities Showdown flags `breakable` (the others carry `notIgnorable`; custom abilities can always be ignored). Photon Geyser switches to physical when Attack with its stages is higher (`categoryByAttack`).
- Flying Press (`extraType`): the second type's effectiveness multiplies in; immunity comes from the main type only, as in Showdown's `onEffectiveness`.

## Terastallization (December 2026, checked against Showdown's `sim/battle-actions.ts`, `sim/pokemon.ts` and `data/moves.ts`)

Rejuvenation does not have Terastallization as far as I know; this follows Showdown's Gen 9 rules.

- Who can: a battle option `teraAllowed` per side. The player needs a bag item with `enablesTera` (the Tera Orb key item); a trainer side is allowed when one of its party entries has `terastallize: true`, and that entry is the one the AI Terastallizes. A creature's `teraType` defaults to its species' first type. Once per side per battle. As in Showdown it is refused while the creature holds a Z-Crystal or can Mega Evolve.
- When: after Mega Evolution and before any move, so it counts for that turn's moves. It lasts until the end of the battle, switching out included, and is cleared if the creature faints.
- Types: the creature becomes its Tera type alone. Stellar keeps its original types for defence.
- STAB: the original types keep 1.5; the Tera type gets 1.5, or 2 if it was already one of the originals. Adaptability gives 2.25 on a Tera type that matches an original and 2 otherwise, and only to types it has now (an original type it lost keeps 1.5).
- Stellar: each type gets one boosted hit (2 for the original types, 4915/4096 for others), used up when a move of that type lands; after that the normal STAB applies.
- The 60 power floor: a Tera-type move (Stellar: a not yet boosted type) below 60 power hits at 60, except priority moves, multi-hit moves and moves whose power depends on the situation, following Showdown's `basePowerCallback` exception list as far as this engine marks those moves.
- Tera Blast (`teraBlast`): takes the Tera type once Terastallized; physical when Attack beats Sp. Atk, counting stages and nothing else; as Stellar it has 100 power, lowers the user's Attack and Sp. Atk by 1, and is super effective on Terastallized targets and neutral on everything else.
- Protean, Libero and Color Change do nothing while Terastallized.

The summary screen shows the Tera type once the player has a Tera Orb. Not done: choosing Tera types outside the debug and trainer data. The 60 floor is applied after the base power modifiers (Technician and the like), which matches Showdown's `getDamage`, where it comes right after the `BasePower` event.

## Field effects (December 2026, from the Rejuvenation wiki)

The field engine is now general enough for Rejuvenation-style fields: power changes by any move or
creature condition, added types, type chart patches and inversion, moves that fail, per-move,
per-ability and per-item overrides, stat changes, status and volatile immunity, entry and end-of-turn
effects, weather length and blocking, fields that block other fields, overlays on top of a permanent
field, a stack of fields that return when a timed one ends, field-changing moves (with the wiki's 1.3x
boost) and two-move combos. The schema is in `docs/fields.md`. The wiki is the only source; the user
judged it about 95% accurate, and I have not seen Rejuvenation's code.

Not confirmed, my interpretation: a field-changing damaging move changes the field only if it lands;
`endsWeather` also stops that weather starting again on the field.

Written so far (`data/field_effects.json`, 50 fields counting the four terrains): Swamp, Volcanic,
Rainbow, Corrosive, Corrosive Mist, Desert, Cave, Icy, Rocky, Mountain, Snowy Mountain, Forest, Water
Surface, Underwater, Murkwater Surface, Sky, Volcanic Top, Crystal Cavern, Dark Crystal Cavern,
Corrupted Cave, Dragon's Den, Factory, Short-Circuit, City, Back Alley, Wasteland, Blessed, Haunted,
Fairy Tale, Bewitched Woods, Inverse, Glitch, Mirror Arena, Starlight Arena, Beach, Infernal,
Dimensional, Frozen Dimensional, New World, Flower Garden (its five stages are phases that moves and
switch-in abilities step up and down), Colosseum, Concert Venue (hype stages), Big Top (High Striker
power rolls), Chess Board (chess pieces as field roles), Deux Finalis (without Petrification) and Deep
Earth (without weight doubling). Every field page saved from the wiki now has a field. Each field's
`notes` list the wiki effects left out.
The four seeds (`held.fieldSeeds`, every field the saved wiki pages give a seed effect for) and the Amplifield Rock (`extendsTurns`) are done. Not done yet: field-specific heal multipliers beyond the per-move overrides.

## Support moves made generic (December 2026)

Charge, Helping Hand, Laser Focus, Magnet Rise, Magic Coat and Wish now work, each through a data field
rather than a move id:

- `powerBoost` on a volatile multiplies the holder's next damaging moves (of the listed types).
  `consumedOnUse` ends it when such a move is used. Charge is 2x Electric until an Electric move is used
  (the Gen 9 rule; before Gen 9 it lasted only to the end of the next turn), and it also raises Sp. Def
  by 1. Helping Hand is 1.5x on the partner's move this turn, has +5 priority and fails with no partner.
- `airborne` on a volatile makes the holder ungrounded and immune to Ground moves the way Air Balloon does;
  it cannot be given while something forces the holder down. Magnet Rise lasts 5 turns.
- `reflectsStatusMoves` on a volatile bounces reflectable status moves like Magic Bounce, without the
  ability tag in the message. Magic Coat lasts the turn it is used and has +4 priority.
- Laser Focus is a 2-turn volatile with `critStage: 3`, which is a certain critical hit; Battle Armor and
  Shell Armor still block it.
- Wish is a new `delayedHeal` move effect. At the end of the next turn, whoever stands in that position
  heals half of the wisher's max HP, rounded down. I have not checked how the games round an odd max HP,
  so this may be off by 1 HP. It fails if a wish is already waiting
  on that position. The message shows only if HP was actually restored.

A second batch used new move effect types instead of move ids:

- `setAbility`: Worry Seed (Insomnia), Simple Beam (Simple), Entrainment, Role Play and Skill Swap. The new
  ability's switch-in effect runs, and abilities revert on switching out. A new `cantBeReplaced` hook marks
  abilities these moves can't overwrite (Comatose, Commander, Disguise, Gulp Missile, Ice Face, Multitype,
  RKS System, Schooling, Shields Down, Stance Change, Tera Shift, Zen Mode, Zero to Hero). That list is from
  my memory of Showdown's "cantsuppress" flag, so it is worth checking; Battle Bond, Power Construct and the
  As One abilities are not in the data. Ability Shield also blocks these moves. Not modelled: Worry Seed
  waking a sleeping target, Simple Beam and Worry Seed failing on Truant, and the separate Skill Swap and
  Role Play failure lists (they use `cantBeCopied` here).
- `setTypes`: Soak, Forest's Curse, Trick-or-Treat, Reflect Type and Conversion (the user's first move, as
  from Gen 6). They fail on a Terastallized creature or one whose type comes from its item. Simplification:
  a second added type stacks on the first, where the games replace the earlier added type.
- `cureTeam`: Heal Bell and Aromatherapy cure the whole side, bench included. Soundproof and Sap Sipper
  exceptions are not modelled.
- `stat` with `hpCost`: Belly Drum pays half its max HP and sets Attack to +6; it fails at half HP or less,
  or at +6 already. It sets the stage directly, so Contrary and Simple don't change it. I have not checked
  what the games do in that case.
- `randomStat`: Acupressure. `swapBoosts`: Guard Swap, Power Swap, Heart Swap. `copyBoosts`: Psych Up (the
  Focus Energy crit stage is not copied). `invertBoosts`: Topsy-Turvy.
- `splitStats`: Guard Split and Power Split. `swapStats`: Speed Swap and Power Trick (using Power Trick again
  swaps the stats back). Both last until the creature switches out. `splitHp`: Pain Split.

A third batch, again through data fields:

- Follow Me, Rage Powder and Spotlight set the `redirect` volatile that doubles redirection already read.
  Rage Powder's "powder" exemptions (Grass types, Overcoat) are not modelled.
- Foresight and Odor Sleuth: a volatile with `negateImmunities` (Normal and Fighting hit Ghost) and
  `ignoresEvasion`. Lock-On and Mind Reader: a 2-turn `sureHitAgainst` volatile on the target. In the games
  only the user's next move is sure to hit; here any move aimed at the target is, which only differs in
  doubles. Telekinesis: 3 turns of `airborne` plus `sureHitAgainst` (OHKO moves are not excluded).
- Octolock: traps, and `residualStats` lowers Defense and Sp. Def by 1 each turn, credited to the user (so
  Defiant reacts). Gastro Acid: `suppressesAbility` empties the holder's hooks until it switches out
  (Baton Pass passes it); abilities marked `cantBeReplaced` refuse it.
- Electrify: `forceMoveType`. Destiny Bond: `faintTakesAttacker` until the holder next tries to move. It
  fails when used twice in a row (Gen 7+ rule, `failsIfRepeated`).
- Curse: `userTypes` / `notUserTypes` filters on effects pick the branch. Non-Ghost users get -1 Speed,
  +1 Attack, +1 Defense. Ghost users curse the first foe (`toFoe`) and pay half their max HP once it lands;
  the curse takes 1/4 max HP each turn.
- Magic Powder (`setTypes` Psychic), Refresh (`cureStatus` of poison, paralysis and burn), Take Heart (+1
  Sp. Atk and Sp. Def, then cures), Psycho Shift (`transferStatus`), Spite (`reducePp` by 4, the Gen 4+
  amount) and Lucky Chant (a side condition with `blocksCrits`, 5 turns).

The conformance exporter now mixes all the new effect types into its feature move pool. Refresh, Take Heart
and Psycho Shift still did not come up in the recorded battles (the user has to have a status first), so
their C++ path is checked only by reading it against the TypeScript.

A fourth batch:

- Pseudo-weather fields `suppressesItems` (Magic Room), `swapsDefenses` (Wonder Room: raw Defense and Sp. Def
  trade places, stages stay), `typePowerMultipliers` (Water Sport and Mud Sport, 1352/4096 on Fire or
  Electric base power for 5 turns; that is the Gen 6+ value as I remember it, worth checking) and
  `noToggle` (using a Sport again fails instead of ending it). The rooms end early when used again, as in the
  games. Magic Room here switches off every held-item effect, including ones the games keep working (I have
  not checked which those are).
- `swapItems` (Trick, Switcheroo), `removeItem` (Corrosive Gas) and `restoreItem` (Recycle: the last item the
  creature used up, berry or not, kept across switches). Sticky Hold, Mega Stones, Z-Crystals and
  species-tied items (`held.species` matching the holder) block removal. That last check is new, so Knock Off
  no longer removes a Plate from its Multitype user either.

Move-calling moves use one `callsMove` field: Metronome (a random move with the `metronome` flag, chosen from
the ids in sorted order so TypeScript and C++ pick the same one), Sleep Talk (one of the user's own moves,
only while asleep; the sleep check now lets it through), Copycat (the last move anyone used), Mirror Move
(the target's last move, if it has the `mirror` flag) and Assist (a party member's move, without `noassist`).
The caller's PP is paid and its id is what Encore, Torment and similar see; the called move then runs
against a default target. Simplifications: two-turn, rampage and recharge moves are never called (in the
games Metronome can call Fly, for example), and Copycat and Mirror Move don't yet fail on every move the
games exclude (Mirror Move uses the `mirror` flag; Copycat uses `failcopycat`).

Another batch:

- Quick Guard, Wide Guard and Crafty Shield are one-turn side conditions with `guards` (raised priority,
  spread, status) and `silentEnd`. They block only moves with the `protect` flag. Simplification: Quick
  Guard checks the move's listed priority, so Prankster-raised moves are not blocked.
- Imprison: an `imprisons` volatile; foes can neither pick nor use a move the holder knows.
- Fairy Lock: a 2-turn pseudo-weather with `preventsSwitching`; Ghost types and Shed Shell still switch.
- Healing Wish and Lunar Dance (`healingWish`): the user faints; the next creature sent into that position
  that is hurt, statused or (Lunar Dance) missing PP is fully restored. That is the Gen 8+ "waits for
  someone who needs it" rule. It fails with no one able to come in. It happens before entry hazards; I have
  not checked that order against the games.
- Lunar Blessing heals the user and its ally 25% and cures their statuses (`withAllies`).
- Conversion 2 (`setTypes` with `resistTargetLast`): a random type, not already the user's, that resists the
  target's last move (Gen 5+ behaviour).
- Revival Blessing (`revive`): brings back the first fainted party member at half HP. The games let the
  player choose; here it is always the first.
- Court Change (`swapSides`): the sides trade hazards and side conditions.

Berry, copy and grudge batch (December 2026). A new `applyBerry` gives a berry's effect whatever its usual
trigger, and Cud Chew now uses it too, so a re-eaten berry also confuses, restores PP or cures confusion
where the berry would.

- Teatime (`eatBerries`): every active creature holding a berry eats it, in side order (not speed order).
  It fails if no one can. I am not sure whether Unnerve stops it in the games; here it does.
- Bug Bite and Pluck (`eatsTargetBerry`): after a hit the user takes and eats the target's berry. Sticky Hold
  stops it. My understanding is that the games let the stealer eat it even when the target has Unnerve, and
  that is what happens here, but double-check it. Cheek Pouch does not trigger for the stealer.
- Incinerate (`burnsTargetItem`): destroys a held berry or type gem (Gen 6+ rule). Same conditions as Knock
  Off, so it does nothing to a target it knocks out; I have not checked that against the games.
- Grudge (`faintDrainsPp`, ends on the holder's next move): a foe's move that knocks the holder out drops to
  0 PP. A move called through Metronome and the like is not in the attacker's moveset, so nothing is drained.
- Dragon Cheer: a volatile given only to allies (`toAllies`; fails with no ally) with `critStageIfTypes`:
  +1 crit stage, +2 for Dragon types, checked at the time of the attack. Whether Baton Pass passes it and
  whether it fails alongside Focus Energy, I don't know; here it passes nothing and does not fail.
- Mimic and Sketch (`copyMove`): the move's own slot becomes the target's last move with that move's base PP.
  Mimic's copy is put back when the user leaves the field or the battle ends; Sketch's stays for good. Both
  fail if the user already knows the move, and on `failmimic` / `nosketch` moves.
- Kee and Maranga style berries (`onHitStats`) now scale with Ripen, as the stat berries already did.

Turn-order batch (December 2026). runTurn now keeps its action list on the battle while it runs
(`turnQueue`, `turnPos`), so a move can rearrange the actions still to come.

- After You (`turnOrder`, "next"): the target's action moves to right after the user's. Quash ("last"):
  it moves to the end of the turn. Both fail on a target that has already acted this turn. Simplification:
  the remaining order is not re-sorted by current speed afterwards (Gen 8 does that); I have not checked
  how often that matters.
- Instruct (`repeatMove`): the target uses its last move again straight after the user, paying PP and with
  the usual sleep and paralysis checks. It aims at whatever the target aimed at this turn if it used that
  move this turn, otherwise at the default target. It fails with no last move, no PP, a charging or
  recharging move, a locked target, or a move flagged `failinstruct`. Instruct only works inside a turn.

Counter batch (December 2026).

- Fury Cutter (`consecutivePower`): power doubles with each hit in a row, capped at 160. A miss or any other
  move resets it; so does switching out.
- Echoed Voice (`fieldStreakPower`): one counter per move for the whole field. It goes up by one each turn
  someone uses the move (up to 5 times power), stays the same for further uses in the same turn, and starts
  over if a turn passes without it. It counts even when the move misses, which I believe matches Showdown.
- Rage Fist (`powerPerTimesHit`): +50 power per time a move has hit the user this battle (kept through
  switching), capped at 350. Hits on a substitute do not count. Each hit of a multi-hit move counts.
- Rage: a self volatile with `boostWhenHit` (+1 Attack when hit) that ends when the user picks another move.
- Last Resort (`needsOtherMovesUsed`): fails unless every other move the user knows has been used since it
  came in, and fails if it is the only move.
- Belch (`needsBerryEaten`): fails unless the user ate a berry this battle (its own, at Teatime, or stolen).
  The flag survives switching; I am not sure every generation does that. In the games Belch cannot even be
  selected; here it is selectable and fails.
- Stuff Cheeks (`needsBerry`, `eatBerries` with `ownOnly`): eats the user's berry, then +2 Defense.
- Conformance runs used Belch, Echoed Voice, Fury Cutter and Last Resort; Rage, Rage Fist and Stuff Cheeks
  are covered only by the unit tests so far.

Start-of-turn batch (December 2026). A move with `preTurn` shows its message and/or gives the user a
volatile after the action order is fixed and before anyone acts.

- Focus Punch (`failsIfHit`): fails with "lost its focus" if any move hurt the user earlier in the turn
  (an ally's too). The failure uses no PP here; I am not sure that matches every generation.
- Beak Blast: a `contactStatus` volatile (burn) lasting until the user moves or the turn ends; a foe that
  makes contact with the user first is burned.
- Shell Trap (`springsOnHit`, `needsSprung`): if a foe's physical move hurts the user, the user's action
  moves up to right after that move; otherwise Shell Trap fails ("shell trap didn't work"). Physical, not
  contact, is the trigger, which is my understanding of the Gen 7 rule.
- The AI does not yet know these moves tend to fail; conformance runs show it picking Shell Trap and Focus
  Punch often and having them fail.

Stockpile batch (December 2026).

- Stockpile (`stockpile`): up to 3, +1 Defense and Sp. Def each. It remembers the stages it actually gave
  (none past +6), and releasing takes back exactly those, quietly, with "stockpiled effect wore off".
- Spit Up (`stockpilePower` 100 per stockpile, `needsStockpile`): releases the stockpile after the move,
  hit or miss. Swallow (`releaseStockpile` with heals 25/50/100%): fails at full HP without using the
  stockpile; I am not sure that matches the games.
- Present (`randomPower`): one roll per use, weights 2 heal 25% / 4 power 40 / 3 power 80 / 1 power 120,
  as I recall Showdown's split. A heal on a full-HP target fails.
- Beat Up (`partyHits`): one hit per party member that can fight and has no status, the user always
  included, each with power 5 + base Attack / 10 and the user's own Attack. Whether a statused user still
  joins in is my reading of Showdown; double-check.
- Fling and Natural Gift read their power and type from the item (`fling`, `naturalGift` in items.json).

Locked-move batch (December 2026). `lockTurns` locks the user into a move for a set number of uses, with
no confusion afterwards; a miss ends it early. It reuses the rampage lock, so later uses cost no PP and
the user's choice is overridden.

- Rollout: 5 uses, power doubling each use (30, 60, 120, 240, 480), doubled again after Defense Curl
  (which now leaves a silent `defense-curl` marker volatile until the user switches out). Ice Ball is not
  in moves.json, so it is not wired up.
- Uproar: 3 uses. While anyone is in an uproar, no one can fall asleep (Rest fails too) and sleeping
  creatures on the field wake when it starts and on each later use. Soundproof does not protect from
  the wake-up here; I don't know if it should.
- Bide is described further down.

Missing-move import (December 2026). Comparing moves.json with Showdown's move list showed 91 moves
absent; 73 were fetched through the usual pipeline (`fetch_1025_species.py --extras-only --mirror
--moves ...`, then `import-move-flags.mts` and `backfill-move-ailments.py --mirror`). Left out: the 16
Hidden Power type variants (Showdown's per-type entries), Struggle (the engine's fallback move) and Vise
Grip (already present as `vice-grip`). No existing move entry changed. fields.json picked up field
references to moves that now exist (Magnet Bomb, Magnitude and others).

Wired up with existing fields: Sonic Boom and Dragon Rage (fixed 20 and 40), Jump Kick (crash), Freeze
Shock and Ice Burn (charge), Eternabeam (recharge), Sky Uppercut (hits Fly users), Chip Away (ignores
boosts), Ice Ball (like Rollout), Magnitude (weighted 10 to 150, the usual 5/10/20/30/20/10/5 percent
split, and double against Dig users; the "Magnitude N!" line is not shown), Miracle Eye (a volatile like
Foresight for Psychic on Dark), Spider Web (trap), Eerie Spell (-3 PP), Triple Arrows, Mountain Gale,
Esper Wing, Infernal Parade, Victory Dance, Shelter, Power Shift (swaps the user's Attack and Defense),
Chilly Reception (snow, then switch), the five torque moves' added effects, Ceaseless Edge (Spikes) and
Stone Axe (Stealth Rock). Older moves fixed at the same time: Dragon Tail and Circle Throw now drag the
target out. A damaging move that can't drag anyone out or add a hazard layer no longer prints a failure
line.

A second comparison lists moves Showdown implements in code whose entry here is still plain: 159, some of
them false positives. Still to do from that list, among others: Psywave, Trump Card, Punishment, Hold Back
and False Swipe, Embargo, Heal Block, Nightmare, Powder, Mat Block, Bestow, Ion Deluge, Sky Drop, Shell
Side Arm, Secret Power, Blood Moon and Gigaton Hammer, Rapid Spin and Defog hazard clearing, Brick Break
and Psychic Fangs, Freeze-Dry, Minimize doubling, weather-dependent healing (Moonlight and the like),
Growth and Blizzard in weather, Roost, Snore, Covet and Thief, Fell Stinger, Return and Frustration,
Triple Kick and Triple Axel, Stomping Tantrum, Pursuit, Round, the Pledges, Transform, Ally Switch,
Shed Tail, Doodle, Snatch, Me First and Bide.

Audit follow-up batch. New generic fields, each with an invented-data test in
`tests/move-hooks-batch.test.ts`: a `clearHazards` effect (Rapid Spin and Mortal Spin clear the user's
side and free it from binding and Leech Seed; Defog clears both sides plus the target side's screens,
Safeguard and Mist; Tidy Up clears both sides; Tidy Up should also remove Substitutes, which it does not
yet), `breaksScreens` (Brick Break, Psychic Fangs, Raging Bull; Raging Bull's type change by form is not
done), `leavesOneHp` (False Swipe, Hold Back), `effectivenessOverride` (Freeze-Dry on Water),
weather-dependent heal fractions (Moonlight, Morning Sun and Synthesis heal 2/3 in sun and 1/4 in any
other weather; Shore Up 2/3 in sandstorm), `doubledInWeather` on stat effects (Growth in sun),
`weatherAccuracy` (Thunder and Hurricane never miss in rain and drop to 50 in sun; Blizzard never misses
in hail or snow; the three Hisuian storm moves never miss in rain), friendship-based power (Return,
Frustration: friendship times 10 / 25), `stealsTargetItem` (Thief, Covet), `koStats` (Fell Stinger +3
Attack) and a `vulnerableToFlag` volatile set by Minimize (moves with the minimize flag deal double
damage and never miss). Triple Kick and Triple Axel now roll accuracy per hit and ramp 10/20/30 and
20/40/60. Things to double-check: the 2/3 heal is stored as 0.667, which rounds like mainline for
normal HP totals but I have not compared every value; the sun accuracy of 50 for Thunder and Hurricane is
from memory of the mainline rule. All of these read `activeWeather`, so a weather-suppressing
ability (Cloud Nine) turns them off.

Conditional-move batch (`tests/move-conditions-batch.test.ts`). `curesTargetStatus` with a status
power boost (Smelling Salts, Wake-Up Slap), `usesUpType` (Burn Up, Double Shock: fail without the type,
lose it after a hit; a pure-type user becomes typeless), `needsTargetItem` (Poltergeist; the "is about to
be attacked by its item" line is not shown), `needsTargetPriority` (Upper Hand, with its flinch), new
powerBoost conditions `userLoweredThisTurn` (Lash Out), `terrain` with a grounded check (Rising Voltage,
Expanding Force; Expanding Force does not become a spread move in doubles yet) and `superEffective`
(Collision Course and Electro Drift, 1.3333), `priorityInTerrain` (Grassy Glide), `powerPerFaintedAlly`
(Last Respects counts party members fainted now, not times fainted, so a revived member no longer
counts; Showdown counts times fainted), and variable power from the target's raised stages (Punishment,
60 + 20 each, at most 200) and from PP left (Trump Card, after the PP for this use is spent). Data only:
Hard Press, Steel Beam and Mind Blown (half max HP; mainline also costs the HP on a miss, which is not
done), Meteor Beam and Razor Wind charge turns, Spirit Shackle and Anchor Shot trap, Jaw Lock traps both
sides. Stomping Tantrum and Temper Flare double after the user's move failed on the previous turn
(powerBoost `userFailedLastTurn`). "Failed" means a damaging move that hit nothing, or, for other moves,
a failure, miss, protection or immunity line after the "used" line. That last part reads the battle log,
which is a heuristic: a status move whose effect silently did nothing is not counted, and being unable
to move (sleep, flinch) is not a failure, matching Showdown as far as I know. A successful protection
move's own "protected itself" line does not count.

Blocking-volatile batch (`tests/volatile-blocks-batch.test.ts`). New volatile fields: `disablesFlags`
(Throat Chop blocks sound moves for 2 turns, Heal Block blocks moves with the heal flag for 5),
`blocksHealing` (Heal Block also stops every other HP gain that goes through the engine's heal routine:
drain, Leftovers, berries, abilities; some of those still print their usual line although nothing is
healed), `typeWeakness` (Tar Shot doubles Fire effectiveness; mainline does not stack it and removes it
on Terastallizing, neither of which is checked here), `suppressesItem` (Embargo, 5 turns) and
`needsStatus` (Nightmare: only on a sleeping target, a quarter of max HP each turn, ends on waking).
Psychic Noise gives a 2-turn Heal Block. New effect options: heal aimed at the target (Heal Pulse, and
Floral Healing at 2/3 in Grassy Terrain), `healByTargetStat` (Strength Sap heals by the target's Attack
with its stages, then lowers it; the engine's stat includes items and abilities, which Showdown does
not, so the heal can differ when the target holds an Attack item), `clearAllBoosts` with `targetOnly`
(Clear Smog) and `ifTargetStatus` on stat effects (Venom Drench affects only poisoned targets). Purify
is a `cureTarget` effect that heals the user.

Small batch: Roost now also removes the user's Flying type until the end of the turn through a volatile
with `losesTypes` (a pure Flying user counts as Normal, from `typeIfNoneLeft`); the volatile is added
even when the heal fails at full HP, which differs from mainline. Snore (`asleepOnly`) is usable while
asleep and fails otherwise. Purify (`cureTarget` effect) cures the target and heals the user by half.
Psywave (`fixedDamage` kind `levelRandom`) deals the user's level times a roll of 50 to 150 percent; the
AI's damage preview assumes 100 percent. Secret Power uses the active field's `secretPower` effect and
otherwise paralyses 30 percent of the time.

Fling and Natural Gift. Item data now carries `fling` (power, plus the status or volatile a thrown
Flame Orb, Toxic Orb, Light Ball, Poison Barb, King's Rock or Razor Fang gives) and `naturalGift` (power
and type per berry), imported from Showdown's item file with `tools/import-item-battle-data.mts`; berries
without explicit Fling data get 10, as in Showdown. The move fields `flingsItem` and `naturalGift` take
power (and for Natural Gift the type) from the held item, fail when the item is missing, can't be
thrown, or is switched off by Klutz, Embargo or Magic Room, and use the item up. A thrown berry is eaten
by the target. Uncertain: here the item is lost whenever the move gets past its failure checks, hit or
miss; I believe Showdown takes it before the accuracy check too, but have not confirmed it. Thrown
herbs (White Herb, Mental Herb) do not yet activate on the target.

Pursuit (`hitsSwitchingTarget`, `tests/pursuit.test.ts`). When a creature's switch comes up in the turn
order, every foe that chose a chasing move aimed at it and has not acted yet uses that move at once, at
double power, and loses its later turn; if the chased creature faints, it is not switched (the usual
end-of-turn replacement follows). The conformance exporter now arms the foe with a chasing move in some
of its scripted-switch battles, so the C++ is checked on this path. It also catches users of U-turn,
Volt Switch and the like, whichever foe it was aimed at, and a Mega Evolution or Terastallization chosen that turn still
happens first. Round: `chainsWithAllies`.

Transform and Imposter (`tests/transform.test.ts`). A `transform` effect and an `onSwitchIn.transform`
ability hook copy the target's form, stats except HP, types, ability and stat stages, and replace the
user's moves with the target's at 5 PP each (less if the move has fewer). Everything is undone on
switching out, and the user's own moves come back at the end of the battle. It fails into a creature
that is already transformed or behind a substitute. Imposter picks the foe directly opposite. Transforming
into a Terastallized target copies its original types, not the Tera type. Checked again in December 2026: see
"Transform, checked against the reference" near the end.

Bide, Shed Tail and Doodle (`tests/store-and-pass.test.ts`). `storesDamage` (Bide): the user is locked
in for two more turns, adds up the direct damage foes' moves deal it from the moment it starts, then hits
the last foe that hurt it for double, ignoring type; it fails if it took nothing or that foe has left.
Whether Bide should respect Ghost immunity varies by generation; here it ignores the type chart. Shed Tail: `needsBench`
(fails without a replacement, before paying HP), a substitute effect with its own cost and size (pays
half of max HP rounded up, the substitute gets a quarter rounded down) and `selfSwitch` with
`passSubstitute`, which hands over only the substitute, not stat stages or other volatiles. Doodle
(`setAbility` mode `copyTargetToTeam`) gives the target's ability to the user and its allies on the field.

Me First and Ally Switch (`tests/me-first-ally-switch.test.ts`). `callsMove` gains `from:
"targetChosen"` (the damaging move the target chose this turn and has not used yet, aimed at that target)
and `powerMultiplier` (1.5 for Me First); moves flagged `failmefirst` are never copied. Ally Switch
(`swapPositions` effect) trades the user's place with its partner's in doubles; both keep their turns,
and foes' moves aimed at a position now hit whoever stands there. It fails in singles. Used repeatedly it
works less and less often, a third as likely each time (Gen 9, `stall`).

Abilities, batch A (`tests/abilities-batch-a.test.ts`): Rivalry and Stakeout (`basePower` entries with
`vsGender` / `targetSwitchedIn`), Bad Dreams (`damagesSleepingFoes`), Electromorphosis and Wind Power
(`onDamagingHit.selfVolatile`), Poison Puppeteer (`onPoisonInflicted`), Anticipation and Forewarn
(switch-in announcements), Guard Dog (`intimidateReversed` plus `anchored`), Costar (`copyAllyBoosts`),
Opportunist (`copyFoeBoosts`) and Flower Veil (`allyGuard`). Differences from Showdown that I know of:
Stakeout doubles base power here, where Showdown doubles the attacking stat, so damage can differ by a
point from rounding; like Showdown it also applies against leads on turn 1, because their active-turn
count is still 0. Opportunist copies each rise at once; Showdown collects them and applies them after the
move ends, so the message order differs and two rises in one move give two messages here. Wind Power does
not trigger from Tailwind starting on its side. Guard Dog reacts to any switch-in ability that lowers
stats through `foeStats`, which covers Intimidate. Flower Veil also blocks the holder's own team from
being statused by a foe's ability (Synchronize, Effect Spore), which I believe matches Showdown but did not
test.

Abilities, batch B (`tests/abilities-batch-b.test.ts`). Parental Bond (`parentalBond`: single-target
damaging moves that are not multi-hit, charging, future or flagged `noparentalbond` hit twice; the second
hit's damage is multiplied by 0.25 where the spread modifier goes, as in Showdown). Emergency Exit and Wimp
Out (`switchOutBelow`): when a foe's move takes the holder from above half to half or below, it switches
out after that move, into the first healthy bench member (the player does not get to choose yet, the same
as Eject Button here); a wild holder flees and the battle ends. Hazards on entry and
damage at the end of the turn set it off too. Mycelium Might (`statusMovesLast`, `statusMovesIgnoreAbilities`).
Neutralizing Gas (`neutralizesAbilities`): while it is on the field every other creature's ability is
switched off except those marked `cantBeReplaced` or holding an Ability Shield; when it leaves or faints,
the others' entry abilities run again, fastest first, after any replacement has come in. Showdown gives the
gas a switch-in priority so it goes before other entry abilities on the same turn; here it uses normal
speed order, so a faster foe's Intimidate can still land at the start of battle. Symbiosis
(`passesItemToAlly`) hands the holder's item over at the end of the move in which the ally used its item up,
not immediately as Showdown does. Pickup (`picksUpItems`) takes an item another creature used up this turn
at the end of the turn; after a won battle it may find an item (`afterBattleFinds`).

Abilities, batch C (`tests/abilities-batch-c.test.ts`). With these every ability in `data/abilities.json`
has an effect (`apply-battle-data` reports 0 of 297 without one). Dancer (`copiesDanceMoves`): after another
creature's dance-flagged move works, each dancer uses it at once, fastest first, without PP; a copy never
sets off another copy. A dancer's attack goes at the dancing foe, or at its ally's target when the dance came
from its own side. I don't know whether a copied dance should update the dancer's last-used move for Encore
and similar moves; here it does. Illusion: the holder enters named as the last healthy party member after it
in party order (the battle log and all messages use that name) until a damaging hit lands on it; types,
sprite choice and the AI are not fooled, because nothing in the engine reads the disguise except names.
Forecast (`weatherTypes`) changes the holder's types to match the weather and back; Castform's alternate
forms are not in the species data, so the sprite and form do not change. Flower Gift
(`allyStatMultipliers`): 1.5x Attack and Special Defense for the holder and allies in sun, again with no
form change. Hunger Switch (`alternatesMode`) flips mode at the end of every turn; Aura Wheel uses
`typeByUserMode` for its type and `usableBy` so only that species can use it. Ball Fetch
(`fetchesFailedBall`) picks up the first ball that failed to catch, once per battle, at the end of the turn.
Pickup's after-battle find and Honey Gather (`afterBattleItem`) run through `Battle.afterBattleFinds()`,
which the game calls after a battle it didn't lose. Honey Gather uses 5% per ten levels, as I remember
mainline doing. Pickup uses a flat 10% and a short list of items that exist in `items.json`, not the
mainline level table: that list is my approximation and should be replaced if you want the real one. I added
a Honey item to `items.json` for Honey Gather to find.

Moves with no effect until now (`tests/moves-batch-misc.test.ts`). Bestow (`giveItem`; fails if the user
has nothing, the target already holds something, or the item can't be removed). Celebrate and Hold Hands
(`nothing` with a `message`; Hold Hands needs a partner, so it fails in singles). Happy Hour
(`prizeMultiplier` 2, player side only, does not stack) and Pay Day (`scattersMoney` 5 times the user's
level per use): the game adds both after any battle the player doesn't lose. Ion Deluge and Plasma Fists
(`turnRetype` Normal to Electric for the rest of the turn; applied after -ate abilities, as in Showdown, so a
Pixilate move stays Fairy). Revelation Dance (`typeFromUser`), Synchronoise (`needsSharedType`), Misty
Explosion (user faints, 1.5x in Misty Terrain while grounded), Shell Side Arm (`categoryByBetterStat`: picks
physical with contact when the Showdown-style estimate is higher, a random pick on a tie), Mat Block (a
first-turn-only side guard against damaging moves) and Powder (a one-turn volatile; a Fire move then fails
and costs a quarter of max HP; in heavy rain the move fizzles before that). Raging Bull's type change is not
possible yet because the Paldean Tauros forms are not in the species data.

Round, Snatch and Tidy Up (`tests/round-snatch-tidy.test.ts`). Round (`chainsWithAllies`): allies who chose
the same move this turn are moved to act right after the user and get double power, as in Showdown, where
only the pulled-forward users are doubled. Snatch (a one-turn `snatches` volatile): the next snatch-flagged
move anyone else uses this turn is used by the snatcher instead, without PP, and the original user's move
does nothing. Tidy Up now also removes every substitute on the field and says "Tidying up complete!".

The last 22 abilities that had no entry at all in `data/abilities.json` (`tests/abilities-batch-d.test.ts`), which
brings the file to 319. Primal weather is now a data feature: a weather with `primal` can only be replaced by
another primal weather, lasts until no creature on the field has an entry ability that sets it, and can block a
move type (`blocksMoveTypes`), count as an ordinary weather for everything else (`countsAs`), or turn a type's
weaknesses neutral (`neutralizesWeaknessOf`). That covers Desolate Land, Primordial Sea and Delta Stream. Other new
hooks: `clearAllyBoosts` (Curious Medicine), `allyStatusImmunities` (Pastel Veil), `quickDraw` (Quick Draw, 30%,
damaging moves only), `resistAllAtFullHp` (Tera Shell), `onTerastallize` (Teraform Zero clears weather and
terrain), `terrainTypes` (Mimicry), `onKO.once` (Battle Bond, which
here is the Gen 9 version: +1 Attack, Sp. Atk and Speed once per battle, no form change) and `ignoresEvasion` on
the attacker (Mind's Eye; I also gave it to Keen Eye, which has ignored evasion boosts since Gen 6). As One is
Unnerve plus the matching Neigh ability; Neuroforce, Surge Surfer and Tangling Hair reuse existing hooks.
Power Construct changes into `718-complete`, which is in the species data now. Mimicry goes back to its
own types when the terrain ends, through the same path Forecast uses (I believe that matches Showdown, not
verified); Tera Shell in Showdown does not apply to fixed-damage moves and
also shows a message, which this does not; Teraform Zero in Showdown is blocked in some cases I have not checked.
Primal weather setters re-entering while it is already up do nothing, and a Cloud Nine holder suppresses primal
weather here as it does in Showdown, as far as I know.

Seventeen damaging moves that had no special behaviour (`tests/moves-batch-e.test.ts`). Fixed: Burning Jealousy
used to burn every target; it now only burns targets whose stats rose this turn (new effect filter
`ifTargetRaisedThisTurn`, also used by Alluring Voice). Core Enforcer suppresses the ability only of targets that
already moved (`ifTargetMoved`). New move fields: `weatherMultiplierOverride` (Hydro Steam: 1.5x in sun instead of
0.5x), `powerChance` (Fickle Beam, 30% for double power, rolled once per use right after the "used" line),
`powerIfPrecededBy` (Fusion Flare and Bolt: doubled when the move announced just before it this turn was the
partner; Showdown requires that move to have succeeded, which this does not check), `typeFromIvs` (Hidden
Power, Gen 3 to 7 formula; power stays 60), `healsAllies` (Pollen Puff heals an ally by half instead of hitting it),
`damagesTargetAllies` (Flame Burst, 1/16 to the target's allies). Volatiles: Glaive Rush (the user takes double
damage and can't be missed until it next moves; `damageTakenMultiplier`), Salt Cure (1/8 a turn, 1/4 for Water and
Steel; `residual.typeMultiplier`). Also Psyblade (1.5x on Electric Terrain), Sparkling Aria (cures burn on
targets it hits), Thousand Waves (traps), Take Heart (cures status, +1 Sp. Atk and Sp. Def) and Snipe Shot
(ignores redirection). Order Up, Ivy Cudgel's type by mask and Tera Starstorm came later. I haven't checked Hydro Steam
used by a holder of a Utility Umbrella.

The Pledge moves (`tests/combo-moves.test.ts`, move field `combo`). When an ally later in the turn has chosen a
different Pledge, it is moved up to act next, the first user only says it is waiting, and the ally's move becomes
the combined one with 150 power: Fire and Grass make a Fire move that leaves a sea of fire on the foe side (1/8 a turn
to non-Fire creatures, 4 turns), Grass and Water make a Grass move that leaves a swamp (foe Speed x0.25), and Water and
Fire make a Water move that leaves a rainbow on the user's side (secondary chances doubled). New side condition
fields: `residual` and `secondaryChanceMultiplier`. Differences from Showdown I know of: the combined move uses the
second user's chosen target rather than re-targeting, and the conformance exporter now sometimes gives two allies a
matching pair so the C++ port is checked on it.

Sky Drop (`tests/sky-drop.test.ts`, move field `carriesTarget`). The charge turn takes the target into the air with
the user: both are out of reach of most moves, the target can't act or switch, and the second turn hits it (no damage
to Flying types). It fails on allies, targets behind a substitute, targets weighing 200 kg or more and targets
already in a charge state. If the user faints, switches out or is stopped from moving on the second turn, the target
is dropped with "was freed from the Sky Drop!"; Gravity ends it as well. Not done: Showdown's rule that the target's
moves that hit the air (Thunder, Hurricane and so on) can still hit the user; here those moves can hit the user, since
it uses the same "air" tag as Fly, but the carried target can't act at all, so that rarely matters.

The AI now discounts moves that tend to fail (`tests/ai-gambles.test.ts`): a `failsIfHit` move (Focus Punch) counts
half unless the user has a substitute, and a `needsSprung` move (Shell Trap) counts 0.6 if the target knows a
physical move and 0.1 if not. The factors are my own guesses, not taken from any game's AI.

Four leftovers noted earlier in this file are now done (`tests/leftovers-batch.test.ts`): Destiny Bond fails
when used twice in a row and the second use ends it (volatile `failsIfRepeated`, as in Showdown's Gen 7+ code);
Ally Switch shares Protect's counter, so a repeat succeeds one time in three (`swapPositions.stall`, Gen 9);
Lunar Blessing heals and cures the user's allies too (`withAllies` on `heal` and `cureStatus`); and a flung White
Herb or Mental Herb now works on the target. The earlier notes saying these were missing are out of date.

Gravity now brings creatures down when it starts (pseudo field `bringsDown`): a creature charging Fly, Bounce or Sky
Drop loses its charge, a creature held by Sky Drop is dropped, and Magnet Rise and Telekinesis end, each with
"couldn't stay airborne because of gravity!". The interrupted creature's queued move this turn then runs fresh, and
since those moves carry the gravity flag it is refused.

Commander and Order Up (`tests/commander.test.ts`, ability hook `commander`, move field `commandedStats`). When the
holder and an ally of a listed partner species (matched by root species) are both on the field, the holder goes
inside the ally: it can't act, can't be hit and can't switch; the ally gets +2 to every stat and can't switch.
It ends when the ally faints or is forced out. Order Up raises the user's Attack while it is commanded. Differences
from Showdown: Order Up's stat should depend on the commander's form (Attack, Defense or Speed), but the forms are
not in the species data, so it is always Attack; Showdown also blocks Roar-style moves from forcing the partner out,
which this does not. The conformance exporter now sometimes builds that pairing.

Two of the smaller rules from the list below: Toxic used by a Poison type now also hits a target in the middle of
Fly, Dig and the like (`sureHitForTypes` now overrides semi-invulnerability, as in Gen 6 and later), and the added
effect of Twineedle and Double Iron Bash rolls after each hit (`secondaryPerHit`). Other multi-hit moves in the
data have no chance-based added effect, so nothing else changes.

Haunted Field lets Destiny Bond be used twice in a row again (field flag `allowsRepeats`, from the wiki's "Destiny
Bond no longer fails when used consecutively"). Several field notes that said Surge Surfer, Pastel Veil, Misty
Explosion or the Pledge moves were missing from the data are corrected. In Rejuvenation the Pledge pairs also make a
field (`fieldCombos`); here both that and the mainline side condition happen, and I don't know whether Rejuvenation
keeps the mainline side conditions.

Field healing amounts. A new field mod, `volatileResiduals`, replaces a volatile's end-of-turn residual while that field
is up. With it, Aqua Ring heals 1/8 on Misty Terrain and the Swamp, Water Surface and Underwater fields, Ingrain
heals 1/8 on Grassy Terrain and the Forest Field, Ingrain hurts non-Poison, non-Steel users for 1/16 on the Corrosive
Field and in the Corrupted Cave, and Aqua Ring hurts for 1/16 in Corrosive Mist. Wish restores 75% on Misty
Terrain and the Rainbow, Fairy Tale, Blessed and Starlight Arena fields (data only, through `moveOverrides`). One
of these is a guess: the wiki gives no amount or message for the Corrupted Cave's Ingrain, so I used the Corrosive
Field's. Flower Garden's
Ingrain heals more on the later stages (1/8, then 1/4).

Field durations: the `volatileTurns` field mod sets how long a volatile lasts while the field is up. Magnet Rise lasts 8
turns on Electric Terrain and the Factory and Short-Circuit fields, and Encore lasts 6 on the Big Top and Concert
Venue. A held item's `volatileTurns` (set by the user) still wins over the field.

Binding damage by field. Each volatile now records the move that set it (the source record's `move`), and a
`volatileResiduals` entry can name `moves`, so only binding from those moves changes. Fire Spin (Volcanic, Haunted),
Whirlpool (Water Surface, Underwater), Sand Tomb (Desert), Magma Storm (Dragon's Den), Thunder Cage (Electric Terrain)
and Infestation (Forest) deal 1/6. Flower Garden's stages are field parts too, so Infestation deals 1/6, 1/4 and 1/3 at
stages 3, 4 and 5, and Ingrain heals 1/8 at stages 2 and 3 and 1/4 at stages 4 and 5. A Binding Band still sets its
own amount, which wins over the field; I don't know how Rejuvenation combines the two.

Mimicry now takes the active field's natural type on every field (hook `naturalFieldType`, read through the same
`naturalType()` that Camouflage and Terrain Pulse use), not only on the four mainline terrains. Fields whose natural
type is random or typeless (New World, Glitch) still have their own notes about that. The exporter now gives Mimicry out more often,
but no recorded C++ case has shown it changing type yet.

Shelter. Besides its +2 Defense, Shelter now halves damage from moves of the field's natural type (effect
`fieldTypeGuard`), as each field page says ("Shelter halves damage from X-type moves", and every listed type matches
the field's natural type). With no field up it does nothing extra. Glitch Field (???) and New World (Dark) have no
natural type in the data, so they name the guarded type with `guardType`. On the Crystal Cavern the guarded type
is the crystal type at the moment Shelter is used; the wiki shows Dragon, and I don't know whether it should cycle.
On the Swamp Field Shelter raises Defense by 3. Two things here are my assumptions, not the wiki's: the guard lasts
until the user switches out, and it keeps the type it took even if the field changes afterwards. No message is
shown for it. Shelter is in 13 recorded C++ cases across the two check seeds.

Glitch Field's natural type is now "???", the engine's typeless type, so Camouflage, Terrain Pulse, Mimicry and Shelter
use it as the wiki says. The field notes no longer list the seeds, or Camouflage and Terrain Pulse on fields that have a
natural type, because those already worked; the notes were older than the code.

Aurora Veil can be set without hail or snow on the eight fields whose pages say so (field mod `waivesWeatherFor`). On the Mirror
Arena it lasts 8 turns and raises the user's evasion. Stealth Rock now deals Fire-type damage on the
Volcanic Top, Dragon's Den and Infernal fields, Poison-type in the Corrupted Cave and the current crystal type in the
Crystal Cavern, each with the wiki's message (field mod `hazardTypes`). Reading the crystal type for Stealth Rock does
not move it on to the next type; I don't know whether it should.

The conformance exporter now arms battles that start on a field with that field's own triggers (the moves that set
its `hazardTypes` hazards, `volatileResiduals` and `volatileTurns` volatiles and `waivesWeatherFor` side conditions,
plus a switch so hazards land). On the two check seeds that gives recorded C++ cases for the field Stealth Rock types
(22), Ingrain and Aqua Ring on the poison fields (44) and Aurora Veil without hail, all matching.

Gulp Missile works now (hook `gulpMissile`). After Surf or Dive the holder catches something: a fish above half HP,
otherwise a sparking creature. The next damaging hit it takes, unless it is underground or underwater at the time,
spits the catch at the attacker for 1/4 of the attacker's max HP, then lowers its Defense (fish) or paralyzes it
(sparking creature), as in Showdown. The form change isn't in the data, so the catch is a flag on the creature and
the catch messages are my own wording. One difference from Showdown: the catch happens when Surf is used, even if it
then misses everything, where Showdown waits for the hit. The six Rejuvenation fields that fix the catch do so
through `abilityOverrides`; on the Underwater Field the fish deals Water-type damage scaled by effectiveness.

Three mainline moves were missing their costs in the data: Clangorous Soul now costs 33% of max HP (it fails at or below
that, as in Showdown), Fillet Away costs 50%, and Chloroblast recoils for 50% of max HP. Chloroblast, Steel Beam and Mind Blown
recoil only when they deal damage, which is what the installed Showdown does too (its applyRecoilDamage runs only
when the move did damage). I think the actual games make them recoil even on a miss or into Protect, but I'm not
sure; check Bulbapedia or a cartridge before changing it.

A batch of field move changes, all data through `moveOverrides`, from the wiki lines: Flash -2 accuracy (Dark Crystal
Cavern, Short-Circuit, New World, Starlight Arena); Venom Drench without poison and Barb Barrage and Venoshock always
doubled (the four poison fields); Take Heart +2/+2 (Water Surface, Underwater); Nature's Madness 75% (Forest, Grassy,
New World) and 66% (Blessed); Miracle Eye +2 Sp. Atk (Blessed, Fairy Tale); Forest's Curse adding a Curse (Fairy Tale,
Bewitched Woods, Forest); Corrosive Gas lowering every stat (City, Back Alley); Magic Powder putting the target to sleep
(Bewitched Woods, Haunted) or making it Psychic/Fairy (Fairy Tale); Psych Up curing status (Beach); Worry Seed -1
Attack (Grassy); Heal Order 66% (Forest); Matcha Gotcha 65% drain (Icy); Crafty Shield and Flower Shield +1 Def/Sp. Def
for the user (Fairy Tale); Clangorous Soul +2 everything for 50% HP (Big Top, Concert Venue, Dragon's Den) and 1/4 HP
(Deux Finalis); Electrify making the target Electric-type (Electric Terrain); Dragon Rage 140 (both Dimensional
fields); Spite 6 PP and Curse costing 25% for Ghost-types (Haunted); Chloroblast 25% recoil (Forest). Through
`volatileResiduals`: Leech Seed 1/4 (Wasteland), Nightmare 1/3 (Haunted), Heal Block 1/16 (Dimensional) and 1/8
(Frozen Dimensional; the wiki says "like a binding move"). The Heal Block damage message is my own wording.

Writing these turned up four existing overrides with mistakes, now fixed: Strength Sap on the Bewitched Woods had lost
its healing, Floral Healing at 100% healed the user instead of the target (Grassy, Fairy Tale, Flower Garden stages
3 to 5), Clangorous Soul on Dragon's Den cost no HP, and Tar Shot in the Corrupted Cave and Murkwater Surface had lost
its Fire weakness. A check of every override that drops one of the move's own effects found three more: Charge on
Electric Terrain had lost its charging (it now gives +2 Sp. Def and still charges), and Mind Reader and Psych Up on
Psychic Terrain only raised Sp. Atk (they now also lock on and copy stat changes, as the wiki's "additionally" says).
The other six drops are what the wiki asks for (Wild Charge without recoil, Octazooka without its accuracy drop,
Roar raising Attack instead, Clanging Scales keeping Defense, Magnet Rise giving Speed instead of levitating).

No Retreat now traps the user and fails if it is used again while that lasts (new move field `failsIfUserHas`; the
message is Showdown's). One difference: Showdown still raises the stats when the user is already trapped by
something else and only skips the No Retreat trap; here the trap is simply added on top.

A scan of every move against Showdown for effect kinds our data lacks (recoil, drain, healing, stat changes,
volatiles, side conditions, secondaries, self-switching, status, weather, terrain, OHKO) found nothing missing beyond
the four moves above. It did find eight moves whose effect always happens but is a 100% secondary in Showdown:
Anchor Shot, Spirit Shackle, Salt Cure, Throat Chop, Psychic Noise, Chilling Water, Pounce and Eerie Spell. They now
carry `chance: 100`, so Sheer Force boosts them (and drops the effect) and Shield Dust blocks it. Stone Axe and
Ceaseless Edge have an empty secondary in Showdown, so Sheer Force boosts them and the hazard still goes down; here
they get the move field `countsAsSecondary`, which does the same. Sparkling Aria gets it too, and under Sheer Force
its burn cure is skipped, as in Showdown. Shield Dust on the target stops that cure too.

Field ability changes through `abilityOverrides`: Download raises by 2 on the Factory, City and Back Alley fields and
raises both Attack and Sp. Atk on the Glitch and Short-Circuit fields (the `download` hook now takes `stages` and
`both`); Liquid Ooze hurts twice as much on the Murkwater Surface, in the Corrupted Cave and on the Wasteland
(`drainHurts` can now be a multiplier); Surge Surfer always doubles Speed on the Water Surface, Murkwater Surface and
Short-Circuit fields. Hook entries can now carry `grounded: true` (or false), checked wherever hook conditions are, so the Water Surface's
Hydration, Swift Swim, Torrent and Surge Surfer, the Swamp's Water Compaction and the Corrosive Field's Toxic Boost
only work for a grounded holder, as the wiki says. The Murkwater Surface's always-on abilities are left ungated
because its page does not mention grounding for them.
Merciless "activated" on the poison fields makes every hit a critical hit here. That is my reading of the wiki, not something I could check.
The exporter's field rig now also hands out abilities that the starting field overrides.

Poison Heal on the poison fields. Where the wiki says it is "activated" (Corrosive Field and Wasteland, grounded
only; Corrosive Mist, with no grounding mentioned) it heals 1/8 at the end of the turn when the holder has no status,
which is my reading of "activated": a poisoned holder already heals through the normal effect, so I did not let it
heal twice. In the Corrupted Cave and on the Murkwater Surface (grounded only) the wiki says it heals 1/8
"additionally", so it heals on top of the normal poison heal. Residual ability entries can now carry their own
`message`, used for the wiki's messages here. I am not sure whether a burned or paralysed holder should also get the
"activated" heal; here it does not.

Merciless on the fields. Two new ability hooks: `alwaysCrit` (true, or a hook condition) and `critStageByTargetHp`.
On the Corrosive Field and Wasteland (grounded only), the Corrosive Mist and the Murkwater Surface, Merciless makes
every hit a critical hit. That is my reading of "activated", i.e. it acts as though every target were poisoned; I am
fairly but not fully sure of it. On the Chess Board it adds 1, 2 or 3 critical-hit stages against targets below 80%,
60% and 40% HP, which is exactly what the wiki says.

More field ability changes: Pressure makes foes use 3 PP on the Dimensional and Deep Earth fields (`pressure` can
be a number); Beast Boost raises by 2 on both Dimensional fields; Ice Scales cancels the weaknesses of the holder's Ice
type on the Icy Field and Snowy Mountain, and Pastel Veil those of its Fairy type in the Bewitched Woods (new hook
`neutralizesWeaknessOf`, per defending type, which gives the wiki's Frosmoth example of three weaknesses and four
resistances; Mold Breaker ignores it); Propeller Tail boosts moves with their own priority of +1 or more by 1.5x on
the Water Surface and Underwater (new move filter `minPriority`, which looks at the move's own priority, so priority
from Gale Wings or Grassy Glide's field bonus doesn't count, as the wiki says).

Octolock lowers Defense and Sp. Def by 2 each turn Underwater: a field's `volatileResiduals` entry can now carry
`stats`, which replaces the volatile's own `residualStats`.

Flash Fire now powers up the holder's Fire moves by 1.5x after it absorbs one (a mainline gap: it used to only
absorb). The absorb hook takes a `volatile`, and the `flash-fire` volatile carries a Fire power boost; it ends on
switch-out like other volatiles. Differences from Showdown: Showdown applies the 1.5x to the attacking stat, not to
power, so rounding can differ by a point; Showdown drops the boost if the holder loses the ability (Skill Swap,
Gastro Acid), which is not done here; and here the absorb message is printed before "The power of ...'s Fire-type
moves rose!". In the Infernal Field Flash Fire is always on: holders get the volatile when they come in (new
switch-in hook `selfVolatile`). A holder already out when the field becomes Infernal doesn't get it until it switches;
I don't know how Rejuvenation handles that. On the Volcanic Field, grounded Flash Fire holders gain the boost at the end of each turn (residual
ability entries can now add a `volatile`), and grounded Well-Baked Body holders gain +2 Defense each turn. That
Well-Baked Body reading is my guess at "activated", matching how the Water Surface treats Water Compaction; I'm not
sure of it.

Mainline fixes found by comparing ability hooks with Showdown's handlers: Inner Focus, Oblivious, Own Tempo and
Scrappy now stop Intimidate's Attack drop (hook `intimidateImmune`; any switch-in ability that lowers Attack counts as
Intimidate, which here is only Intimidate itself); Rattled raises Speed by 1 when Intimidate lowers its Attack (hook
`onIntimidated`); Heatproof halves burn damage (hook `burnDamageMultiplier`; below 32 max HP the halved damage rounds
to 0 and nothing is taken, which I believe matches Showdown but did not test against it).

HP-based form abilities. Twelve battle-only forms were fetched from PokeAPI (School Wishiwashi, Zen and Galar Zen
Darmanitan, Core Minior, Blade Aegislash, Busted Mimikyu, Noice Eiscue, Hangry Morpeko, Hero Palafin, Complete
Zygarde, Gulping and Gorging Cramorant). Schooling (25%, level 20 and up), Zen Mode (50%), Shields Down (50%, with
status immunity in Meteor form through the new hook condition `inForm`) and Power Construct (50%) now change form.
As in Showdown, they are checked at the end of each turn, and Schooling and Shields Down also on entry
(`onHpThreshold.atEndOfTurn`, `onEntry`, `minLevel`). Form keys are now looked up from the creature's own species
first, so Galar Darmanitan goes to Galar Zen and back to Galar Standard, and "base" means the form it came in as.
Known differences: Power Construct keeps the HP fraction instead of keeping the damage taken and raising max HP;
Shields Down doesn't block Yawn; the form-change messages are generic ("changed into ..."). Stance Change now switches Aegislash to
Blade before an attack and back to Shield only before King's Shield (stance `defensiveMoves`). Disguise and Ice Face
switch to Busted and Noice when the decoy breaks, keep that form after switching back in, and Ice Face returns to
the ice form when snow restores it (decoy `brokenForm`). Hunger Switch now also changes Morpeko's form with its
mode (`altModeForm`), and Zero to Hero turns Palafin into its Hero form when it switches out, for the rest of the
battle, with Showdown's message once on its next entry (`heroForm`). Cramorant wears its Gulping or Gorging form while it holds
a catch and goes back when it spits it (catch `form`). Battle sprites for the new forms show the base species until each developer runs
`node tools/fetch-sprites.mjs` (the official sprites are not committed). On the Water Surface,
Underwater and Murkwater Surface, Schooling holds the School form at any HP and level; the Water Surface's "when
grounded" is not applied to it.

Item and entry forms. Twelve more forms were fetched (Origin Giratina, Dialga and Palkia; Ogerpon's three masks;
Crowned Zacian and Zamazenta; Primal Groudon and Kyogre; Terastal and Stellar Terapagos) along with the Rusted Sword,
Rusted Shield, Red Orb and Blue Orb. A new `entryForm` (on an item's held data or on an ability) puts the creature in
that form as it enters: Griseous Core/Orb, Adamant Crystal and Lustrous Globe give the Origin forms, the masks give
Ogerpon's mask forms with their abilities, the Rusted Sword and Shield give the Crowned forms, the orbs trigger Primal
Reversion (adopting Desolate Land or Primordial Sea, with Showdown's message), and Tera Shift turns Terapagos into its
Terastal form with Tera Shell. The form lasts for the battle and the message shows once (the first version put the
creature back in its normal form each time it left, which was wrong); Crowned Zacian's Iron Head becomes Behemoth Blade and Zamazenta's becomes Behemoth Bash for the battle
(entry form `moveSwap`; PP used carries back to Iron Head); Terapagos's Stellar
form on Terastallizing is done (see below). The conformance exporter now pairs these items with their species now and then.

Volcanic, Volcanic Top and Infernal fields: Tar Shot doubles the field burn and the eruption (field rule
`volatileMultipliers`); Ice Face melts as it enters (decoy `meltsOnEntry`; the message "{name}'s ice face melted!" is
mine, the wiki gives none); Burn Up's lost type comes back at the end of the turn, silently (`usesUpType.untilTurnEnd`);
Raging Fury doesn't confuse (`rampageNoConfusion`), and on Volcanic Top it, Outrage, Petal Dance and Thrash last one
turn (`rampageTurns`; the last three still confuse, which is my reading of the wiki listing Raging Fury separately).
Burning Bulwark now lets status moves through, as Showdown does (it was blocking them; a mainline fix).
Infernal Field: Hex is 130 power whatever the status, Infernal Parade always burns, Torment costs 1/8 a turn (the
message is mine), Nightmare works on a creature that's awake (field `waivesStatusFor`), Bad Dreams does 1/4 and traps
sleeping foes (trapsFoes `status`; the switch menu just refuses, without the wiki's message), Perish Body traps the
attacker and uses a count of 1 (I read "a countdown of 1 turn" as fainting at the end of the next turn; it could
mean this turn). Haunted Field: Perish Body traps the attacker. Dimensional Field: Shadow Tag traps Ghost types
(trapsFoes `ghosts`; volatile traps still let Ghost types out). Grassy Terrain: Razor Wind skips its charge. Electric
Terrain: Electro Shot skips its charge but still raises Special Attack (`charge.skip`). Grassy Glide's +1 priority was
already working; the field note was out of date.

Scale Shot now lowers the user's Defense and raises its Speed once per use (it had no effect at all; a mainline
fix; the change happens after the first hit rather than after the last). Field moves: Night Shade (Haunted) and
Seismic Toss (Deep Earth) do 1.5x the level (fixedDamage `value`), Psywave on Deep Earth rolls 100% to 200% of the
level (`min`/`max`), Infernal Parade on Haunted is 120 whatever the status, Fire Spin and Mean Look hit both foes on
Haunted, Spirit Break is super effective on Ghost types (Haunted, Blessed), Bonemerang on Flying types (Sky), Fickle
Beam doubles half the time (Dragon's Den), Scale Shot keeps Defense there, Steel Beam's recoil is 1/4 (Factory) and
it knocks out its user on Short-Circuit (even on a miss, as its recoil does), Focus Energy gives +3 on Beach (a
separate `focus-energy-plus` volatile, so Dragon Cheer-style checks for "focus-energy" won't see it), Sand Tomb
lowers accuracy each turn there, Acrobatics is always 110 on Big Top, Metronome only calls moves of 70 power or more
on Glitch (`callsMove.minPower`; the power read is the base power without field changes), and Draining Kiss and Sweet
Kiss wake the target on Fairy Tale (cureTarget `statuses`/`quiet`/`message`; "{name} woke up!" is my wording).

Swamp Field: draining moves (and Strength Sap, Attack Order, String Shot) lower one random stat of the target
(randomStat with a negative `amount`, `quiet`); the wiki says "one of its stats", and I picked from Attack, Defense,
Special Attack, Special Defense and Speed, leaving out accuracy and evasion. Mirror Arena: Mirror Shot always lowers
accuracy, Flash lowers it by 2, and Light Screen, Reflect and Aurora Veil last 8 turns and raise the user's evasion.
Starlight Arena: Meteor Assault needs no recharge (Flash was already done). Desert: sandstorm does 1/8 (field
`weatherDamage`). Icy: burns do half (field `burnDamageMultiplier`; the result is half of the usual 1/16 rounded down,
which can differ by 1 from a straight 1/32). Electric Terrain: Slow Start ends after 3 turns instead of 5 (my reading
of "counts down twice as fast"). Grassy Terrain becomes a Desert Field at the end of a turn with Desolate Land's sun
(the wiki has it change as the ability activates).

Colosseum: Emergency Exit raises Speed by 2 at half HP instead of switching (onHpThreshold; it fires each time HP
crosses half, from any cause, not only from a foe's hit), Rattled and Wimp Out take a critical hit from every attack
(hook `takesCrits`; Wimp Out still switches out), Quick Draw's move is a critical hit when it activates
(`quickDrawCrit`), Skill Link boosts multi-hit moves 1.2x (MoveFilter `multiHit`). Sky: Long Reach's damaging moves
are super effective on Flying types (hook `effectivenessOverride`, applied to every type of move, as the wiki
words it). Rainbow: Wonder Skin makes status moves aimed at the holder always miss (it can't tell a "beneficial"
status move from another, so a helpful status move from an ally misses too; only moves the user aims at itself are
spared). Big Top: Chilly Reception's snow lasts 8 turns (without the wiki's "Boo! Get off the
stage!" line), Victory Dance gives +2 to each stat, Costar also raises Attack and Special Attack.

Bewitched Woods: Prankster works on Dark types, Flower Veil guards allies of every type (allyGuard without
`types`), Flower Gift is always on. Fairy Tale: Strange Steam always confuses, Power of Alchemy raises Defense and
Special Defense on entry and Stance Change raises Defense on entry (its stat swaps between forms are not done).

Strong Winds from Tailwind: on Mountain, Snowy Mountain and Volcanic Top, Tailwind lasts 6 turns, and on Sky 8, and
it raises strong winds for the same number of turns. A primal weather with a turn count now runs out by itself and
isn't ended by its setter leaving. While it blows: special Flying moves get 1.5x on the three mountain fields, the
wind moves listed for Mountain get another 1.5x ("The wind strengthened the attack!"), wind moves get 1.5x on
Volcanic Top (not stacking with the special Flying boost), Gale Wings works at any HP on the three mountain fields
(HookCondition `fullHp: false`), Wind Power charges and Wind Rider raises Attack each turn on Volcanic Top, and Weather
Ball turns Flying on Sky. The special Flying boost shows no message (the wiki gives none). Tailwind under a different
primal weather (Desolate Land's sun) still sets Tailwind, and the winds fail with that weather's block message.

Deep Earth: every weight is doubled (field `weightMultiplier`, which reaches Low Kick, Grass Knot, Sky Drop's limit and
the rest), and Heavy Slam and Heat Crash also double the user/target ratio (`weightRatioMultiplier`), which matches
the wiki's tables. Contrary, Magnet Pull, Oblivious and Unaware make the holder levitate in spite of the field's
Gravity (hook `floatsThroughGravity`), without the wiki's flavour lines. Iron Ball lowers Speed by 2 on entry and Magnet
raises Special Attack and lowers Speed, both with "{name}'s [item] is affected by the magnetic field!"; Iron Ball's
usual halving still applies too (the wiki doesn't say whether it replaces it). Float Stone gives 1.2x Speed.

Electric Terrain: Mud Sport shorts it out ("The hyper-charged terrain shorted out!") and the field does nothing until
Mud Sport ends (field `suppressedByPseudo`). While off, nothing of the field applies, including priority and
terrain checks, but it still counts as the field for moves that fail when it's already up, and its turns keep
counting down.

Big Root now also boosts Leech Seed, Ingrain, Aqua Ring and Strength Sap, as in Showdown (it only boosted draining
moves before; a mainline fix). The heal is the usual amount rounded down, then times 1.3 rounded to nearest, which is
close to Showdown's 5324/4096 but can differ by 1. Fields: Healing Wish and Lunar Dance give +1 Attack and Special
Attack on Starlight (Healing Wish also on Fairy Tale), Lunar Dance gives +1 to every stat on Big Top and New World
(healingWish `stats`), Lunar Blessing heals 33% on Starlight and New World, Embargo also traps on both Dimensional
fields, Power Trip gets 40 per boost on Frozen Dimensional (on top of its base 20; the wiki doesn't say whether the
base changes), Strength Sap heals 30% more on Forest, Leech Seed drains 30% more on Grassy Terrain, and Big Root gives
60% there.

Glitch: recharge moves skip the recharge when they knock out a target (field `noRechargeOnKo`). Dragon's Den: Good
as Gold makes the Steel type's weaknesses neutral and Multiscale the Dragon type's, at any HP. Back Alley: Pursuit
raises Speed by 1 when it knocks out its target (`koStats`).

Petrification (Rejuvenation's PTR status, from `docs/reference/rejuvenation-fields/Petrification.wiki`) is a new
major status, "ptr". Right after each move the petrified creature uses, it loses 1/8 of its max HP and the first
active foe gets that much back (Big Root on the foe adds 30%, a Wasteland doubles the heal). No drain when that
move knocked out a target, or with Magic Guard. Rock types can't be petrified (type chart `statusImmunities`); the
usual status rules cover Substitute, Safeguard, Misty Terrain, Comatose and an existing status; Synchronize passes
it on. Deux Finalis: Bitter Blade, Bitter Malice, Freezing Glare, Oblivion Wing and Ruination always petrify (and
keep their own effects), Glare petrifies instead of paralysing, Secret Power petrifies (30%, my guess at the
chance), Perish Body petrifies the attacker instead of its usual effect, and petrified creatures lose 1 Speed each
turn ("{name}'s speed sank..."). Dimensional: Ruination petrifies. Not done: the drain message is my wording (the
wiki gives none); "the target's opponent" is read as the first active foe, not necessarily the one that caused it;
the Ruin
abilities ignoring the field's defense boost. In the battle UI it shows as PTR in grey.
On Deux Finalis the Ruin abilities now read it: Beads of Ruin deals 1.3x to petrified targets, Tablets of Ruin and
Vessel of Ruin cut special and physical damage from petrified attackers to 1/1.3 (the wiki says the holder's Special
Defense or Defense is raised 1.3x; I apply it to the damage, which can differ by a point of rounding), and Sword of
Ruin's moves petrify every target they hit (the wiki gives no chance; I read it as always). Fairy Aura stops the
per-turn Speed loss for its whole side. New hook pieces: `otherStatuses` on damageDealt and damageTaken, and
`exemptSideAbilities` on field creature filters.

More Deux Finalis: the field's 1.3x defenses (for Dark, Dragon and Normal types, and for the aura and Purifying Salt
holders) lapse in rain or heavy rain and while any creature on the field has Damp (creature filter `notWeather` and
`exemptFieldAbilities`). The Ruin abilities only weaken foes (field `ruinSparesAllies`). Neutralizing Gas resets every
active creature's stat stages when it comes in (field rule `clearAllBoosts`). Power Spot gives 1.5x, Soul-Heart also
raises Attack, Brine and Smelling Salts always have double power (written as base power 130 and 140, so Smelling
Salts still cures paralysis), Scale Shot keeps its Defense, Dragon Cheer gives +2 crit stages (+3 for Dragon types,
volatile `dragon-cheer-plus`), Lucky Chant also sets Mist, and Salt Cure deals 1/4 per turn (still doubled on Water
and Steel types; the wiki doesn't say whether that doubling stays).

Petrification blockers: Wonder Guard isn't drained on Colosseum (field `petrifyDrainExempt`), and Obstruct (the turn it is
used) on Dimensional blocks it (field `statusImmunities`). On Dragon's Den, Amulet Coin blocks every major status,
Petrification included, with the wiki's message.

Deux Finalis Obstruct also blocks status moves (volatile `obstruct-full`, which shares Obstruct's Defense drop on
contact), and Amulet Coin stops critical hits doing their 1.5x to its holder's side (held `critShieldsSide`; the crit
still ignores stat stages as usual). `obstruct-full` is a guard volatile, so repeated use has the usual Protect odds.

Deux Finalis auras: Dark Aura and Fairy Aura only boost their own side's moves (field `aurasOwnSide`). I left Aura
Break working from either side, because "only affect moves from their own side" reads oddly for an ability that
weakens auras; check this if it matters. Dark Aura's moves never miss (hook `sureHit`, unlike No Guard it doesn't help
moves aimed at the holder) and it recovers 1/3 of the damage it deals after each damaging move (hook `drainsDamage`).

Both Dimensional fields: the Ruin abilities spare allies and Dark Aura recovers 1/4 of the damage it deals (no sure
hit there; the wiki doesn't give a message, so it reuses the Deux Finalis one). Dimensional: Obstruct also blocks status
moves, and Perish Body also traps the attacker. Frozen Dimensional: Never-Melt Ice cuts Fire damage taken to 0.67x
(held `typeDamageTaken`; the wiki says "by 33%").

Black Sludge's heal and damage are doubled on the Corrupted Cave. Crystal Cavern's Secret Power gives a random burn,
freeze, sleep or confusion (30%, `statusOneOf` can now name "confusion"). Sticky Web gives -2 Speed in a forest (field
`hazardBoosts`). On the Rocky Field a creature that flinches loses 1/4 of its max HP unless it has Magic Guard, Steadfast
or Sturdy (field `flinchDamage`; no message, as the wiki gives none). Steadfast still raises Speed there.

Cave collapse: Endure, Stalwart, and Sturdy at full HP leave the creature at 1 HP, and creatures in the air or
underground in a two-turn move are untouched (field rule `survivors`, creature filter `notInvulnerable` and `fullHp`).
Corrosive Mist blast: the same, except Endure also needs full HP (the wiki's wording); Damp stops the blast though the
field still ends, and Neutralizing Gas stops the end-of-turn poisoning.

Back Alley: healing from moves and held items is 0.67x (field `moveItemHealMultiplier`, applied through
`healMI`). Counted as moves or items: healing moves and their added heals, drains, Leech Seed, Ingrain and Aqua Ring,
Wish, Stockpile and Swallow, Present, Pollen Puff, berries, Leftovers, Black Sludge and Shell Bell. Not counted: bag
items (as the wiki says), abilities (Dark Aura, Poison Heal and so on), field heals and Petrification's drain. Which
side some of these fall on is my reading.

Back Alley: Covet and Thief have double power when the user has no item and the target's item can be taken (powerBoost
`canSteal`). A Substitute still blocks the steal after the boosted hit; the wiki says "when successfully stealing", so
the doubling may not apply then in Rejuvenation.

Concert Venue hype: critical hits and spread moves in doubles raise the hype by 1, and a miss, evasion rising, or
evasion or accuracy falling lower it by 1 (field `stageEvents`). Each kind of event counts at most once per move and
takes effect after the move, so a multi-hit move with two crits raises it once; the wiki doesn't say how repeats
count. Events outside a move (an ability on entry lowering accuracy) take effect at the end of the turn. At Hyped and
above, Comatose holders take 1/4 of max HP each turn. The variable-power moves the wiki lists have their highest power
at Super Hyped! and their lowest at No Hype (field `fixedPower`). The numbers are the mainline limits as I know
them: Crush Grip and Wring Out 120 and 1, Electro Ball 150 and 40, Eruption, Water Spout and Dragon Energy 150 and 1,
Flail and Reversal 200 and 20, Grass Knot and Low Kick 120 and 20, Heat Crash and Heavy Slam 120 and 40, Gyro Ball 150
and 1, Magnitude 150 and 10 (its "Magnitude N!" line still shows the rolled number), Return and Frustration 102 and 1,
Spit Up 300 and 100, Trump Card 200 and 40. Fling and Natural Gift, which depend on the item, are left as they are.
Fixed: a field rule's shared message (one without {name}) used to show even when the rule covered nobody, so the
concert's "wake up even the dead" line, for example, showed every turn at Hyped. It now shows only when someone is
covered.

Concert Venue, finished apart from the guesses noted: at Super Hyped! every creature gets the Metronome item's
repeat-use boost (field `consecutiveBoost`; one held Metronome doesn't add a second), and the ability switch-in boosts
show the wiki's lines ("{name} is accustomed to the music due to {ability}!", "{name} wants to get away from the
noise!") through the new `onSwitchIn.message`.

Chess Board: the engine has no tag battles (two trainers on one side), so "roles are assigned separately for the two
teams" can't come up; roles are per side. Knights' spread moves get 1.25x instead of the usual 0.75x (hook
`spreadModifier`; the wiki says "targets both opponents", and I also apply it to spread moves that hit an ally).
Queenly Majesty's 1.5x no longer stacks with the Queen's (damageDealt `exceptUserRoles`). Competitive raises damage in a
straight line from 1x at full HP to 2x at 20% HP and below, and no longer raises Special Attack when a stat is lowered
(hook `lowHpDamage`). Gorilla Tactics and Reckless deal 1.2x more but take +1 crit stage (hook `critStageAgainst`).
Outrage, Raging Fury, Stomping Tantrum and Thrash give +1 crit stage against their user while it was the last move
it used (field `critStageAgainstLastMove`). False Surrender taunts, King's Shield and Obstruct also block status moves
(King's Shield's contact drop is -1 Attack and -1 Special Attack: my reading of "lowers Special Attack"), and
Poltergeist works whatever the target holds.

More Chess Board: Kowtow Cleave goes through Protect-style moves at 1/4 power ("couldn't fully protect itself and got
hurt!", move `piercesProtect`; the wiki says 1/4 of the damage, and scaling the power instead can differ by a point or
two). The King's priority moves aren't stopped by Psychic Terrain (hook `priorityIgnoresTerrain`). Illusion deals 1.2x
while the disguise holds (condition `illusionActive`). Ally Switch castles once per side per battle: the user gets +1
Defense and Special Defense, its partner +1 Attack and Special Attack ("{name} castled with {ally}!",
`swapPositions.castle`); the wiki says "once per team per game", and a battle is as far as the engine can track.
Still open there: Stance Change's swapping boost.

Wasteland swallows entry hazards (field `swallowsHazards`): a hazard laid there says "The waste swallowed up..." and
does nothing to creatures coming in; at the end of the turn it acts once on its side and is gone. Spikes deal 1/3 of
max HP per layer to grounded creatures, Stealth Rock twice its usual damage (1/4 scaled by Rock effectiveness), Sticky
Web -4 Speed to everyone, Toxic Spikes 1/8 per layer plus poison (one layer) or bad poison (two) to grounded creatures
that aren't Poison or Steel. Magic Guard holders and creatures in the air or underground mid-move are spared. Defog
and Rapid Spin still clear them before they act. The swallow line is only said for hazards laid by a move.

Wasteland random statuses now follow the field's resist rules (status effect and onHitDealt `randomStatus`): Poison
and Steel types are spared unless the attacker has Corrosion, Immunity, Shield Dust and Covert Cloak block them, and
Toxic Boost or Poison Heal holders are always poisoned instead of a random pick. Corrosion gets a 10% random status on
any damaging hit (2.5% each), without the message. Gooey also poisons. Swallow heals twice as much (1/2, all, all) and
with three Stockpiles also cures the user's status, which lets it work at full HP. The "The waste joined the attack!"
line comes from those moves' power boost, which is where the wiki shows it; Acid Downpour isn't in the data, so its
version is not done. Secret Power's 30% is my reading of "7.5% chance per status" over four statuses.

Mirror Arena: each accuracy or evasion boost on the attacker and each accuracy or evasion drop on the defender adds a
crit stage (field `critStageFromAccEva`). A missed single-target, non-contact special move "was reflected by the
mirror!" and hits anyway (field `missReflect`); the listed beams then deal 2x. **The wiki gives no chance for the
reflection: I used 50%, which is a guess to check against the game.** A missed physical contact move now says
"{name} hit a mirror instead! The mirror shattered!", and Shell Armor, Battle Armor or a Protect that stopped it spare
the user (move `crashMessage`, `crashExemptAbilities`, `crashSparedByProtect`). Magic Bounce gains +1 evasion each time
it bounces a move (ability `onBounce`; Magic Coat doesn't). Mirror Coat gives +1 Evasion, Defense and Special Defense
when it lands; Mirror Move gives +1 Accuracy, Attack and Special Attack once it calls a move (callsMove `selfStats`).
Lax Incense and Bright Powder holders get +1 evasion on switch-in.

Rainbow: special Normal moves get a random extra type for their effectiveness, rolled once per use (field sub-type
`type: "random"` with `randomFrom`; also in the overlay). **The wiki doesn't list the pool; I used the 17 types other
than Normal.** Serene Grace no longer doubles flinch chances on top of the field (field `flinchIgnoresAbilityChance`).
Cloud Nine raises one random stat (Accuracy and Evasion included, crit rate not) by 1 at the end of each turn (hook
`randomBoostEachTurn`); whether Accuracy and Evasion are in the pool is my reading. Pastel Veil halves Poison damage
to its holder and ally (hook `sideTypeDamageTaken`).

Sun (or harsh sun) replacing rain (or heavy rain), or the reverse, now makes a Rainbow Field for as long as the new
weather lasts: "The weather created a rainbow!", or "The weather refreshed the rainbow!" with the turns reset if one is
already up (field_effects.json `weatherSwapFields`). On top of a normal field it goes on as an overlay; with no field
at all it becomes the field, since the engine's overlays sit on a field. Fields that block rainbows do so through
their usual overlay blocking.

Glitch: in damage, Special Attack and Special Defense both count as the higher of the two after stages and items
(field `specialStatsUseHigher`). An attacker whose Speed before stat stages is above the target's gets +1 crit stage
(field `critStageIfFaster`); I read "unmodified" as "ignoring stages", so items and abilities that change Speed still
count. Explosion and Self-Destruct halve the target's Defense in their damage (move `halvesTargetDefense`). RKS System
and Quark Drive make their holder ??? type on entry (ability `onSwitchIn.setType`), and Quark Drive's boost is always on.

More Glitch: Rage locks its user into Rage until it leaves the field or Rage runs out of PP (move `locksUser`; the
lock is on the move slot chosen, so Rage called by another move locks that move instead). Rest works on a user that
is already asleep, so Sleep Talk into Rest heals and restarts the two-turn sleep (rest `whileAsleep`). Still open: the
Drives giving Genesect abilities.

Psychic Terrain: Magician caps status moves aimed at its holder at 50% accuracy, and Zen Mode is always on (it
switches on entry and at the end of each turn; after the terrain ends the usual 50% HP rule takes over at the end of
a turn). Deep Earth: Gravity becomes a physical spread move on adjacent foes that takes half their current HP;
Topsy-Turvy becomes a physical Ground spread move with weight-based power (Grass Knot's table) that also reverses the
targets' stat changes, and its 1.5x is the field's Ground boost, so it doesn't apply against Ground types; Magnetic
Flux and Rototiller give +2 instead of +1. Those last two keep the engine's simplified targets (Magnetic Flux boosts
only the user, without the Plus/Minus check).

Electric Terrain: Spikes deal damage scaled by Electric effectiveness and hit airborne creatures too, including Spikes
laid before the terrain ("was hurt by the electrified spikes!"; field `hazardTypes` now also works on layered hazards,
with `hitsAirborne`). Teravolt's Electric moves hit Ground types neutrally. Rocky: a missed contact move says "{name}
hit a rock instead!", Rock Head spares the user and Gorilla Tactics doubles the damage to 1/4 (move
`crashMultiplierFor`); Long Reach's accuracy is multiplied by 0.9.

More Rocky: a creature with raised Defense, or behind a Substitute, isn't affected by ball and bomb moves (field
`conditionalFlagImmunities`, using the "bullet" flag), and one with raised Defense can't flinch (field
`flinchImmuneIfRaised`; the flinch is dropped before it acts, so the field's flinch damage doesn't happen either). It
shows the plain "It doesn't affect..." line, not a Bulletproof one. The Hotshot exception isn't done (Hotshot is not in
the data).

Water Surface: Spikes and Toxic Spikes already down vanish the next time a creature switches in on their side
("...The spikes sank into the water and vanished!", field `vanishingHazards`), so they survive a field that comes and
goes before anyone switches, as the wiki says. A field's failMoves now also stop a two-turn move on its charging
turn, so Dig fails before going underground (checked against the move's own type, since its type isn't worked out
until the attack). Life Dew also gives the user Aqua Ring, Splash lowers adjacent creatures' accuracy by 1, and Tar
Shot's weakness wears off at the end of the turn.

Volcanic Top: creatures spared by an eruption now say "{name} is immune to the eruption!" (FieldRule `immune`), and Wide
Guard on a side spares it too (Arenite Wall isn't in the data). Flash Fire switches on after an eruption (FieldRule
`addVolatile`). Blaze "activates" as a new volatile, blaze-surge, giving 1.5x to Fire moves until the creature leaves
the field; **the wiki only says Blaze is activated, so the duration and the line "{name}'s Blaze flared up from the
eruption!" are mine.** While a Desolate Land holder is out, the volcano erupts at the end of every turn (the same
rules, gated by FieldRule `whileAbilityActive`), without the "going to erupt" warning.

Forest: Grassy Terrain laid over it lasts 8 turns (field `overlayTurns`; an explicit turn count or Terrain Extender
still wins). Silk Trap also blocks status moves (volatile silk-trap-full). Sap Sipper's heal says "{name} drank tree
sap to recover!". Honey Gather's guaranteed Honey isn't done: the after-battle item roll doesn't look at the field.

Big Top: Chilly Reception says "Boo! Get off the stage!". Dancer gives +1 Special Attack and Speed after its holder uses
a dance move (ability `afterMoveStats`). Zero to Hero gives Helping Hand on switch-in in its Hero form (switch-in
condition `onSwitchIn.when`); Helping Hand lasts to the end of that turn, so it only helps if the creature still moves
that turn. Spotlight also gives +1 Attack and Special Attack to the user and its target. The money bonus isn't done.

Dimensional: weather, Trick Room, Magic Room, Wonder Room, Gravity and overlays started there last a random 3 to 8
turns unless something gives an exact count (field `randomTurns`; it wins over Damp Rock and similar items, which is
my reading of "randomly last from 3 to 8 turns"). Bounce, Dig, Dive, Fly and Sky Drop cost the user 1/4 of its max HP
on the charge turn, and Sky Drop costs its target the same (charge `selfDamagePercent`, `targetDamagePercent`); Magic
Guard spares it, and there are no Shadow creatures to exempt. Rage becomes a 60 power Dark move that always raises
the user's Attack by 1.

Frozen Dimensional: snow started there becomes hail (field `weatherReplacements`), hail deals 1/8 a turn, Ice Face
blocks moves of either category, Hunger Switch stays in Hangry Mode (hook `fixedAltMode`, set on entry and at each
turn's end), and Rage becomes the same 60 power Dark move as on Dimensional. The rooms, Gravity and terrain overlays
the field makes fail never end if they were already up when it arrived (field `freezesOnArrival`); they then last
until something removes them, even after the field is gone, which the wiki doesn't cover. Shadow Sky isn't in the
data.

Short-Circuit: Lightning Rod, Motor Drive and Volt Absorb follow the field's roll (ability `onTryHit.cycle` with
`cycleStats` and `cycleHeal`): +1/+2/none/+1/+3 for the first two, and 20%, 37.5%, 12.5%, 30% and 50% healing for Volt
Absorb. The wiki lists no Lightning Rod or Motor Drive change on rolls 1 and 4, so those keep the normal +1. With
Electric Terrain overlaid, the roll stays at the 5th (field `rollFixedBy`). Turning off Electric Terrain's own 1.3x in
that case isn't done, so Electric moves there get both boosts.

Haunted: Cursed Body always disables the attacker's move when the hit makes its holder faint (`attackerVolatile.faintChance`),
Shadow Tag also frisks on entry, and Secret Power has a 30% chance to curse. The wiki gives no chance or message for that
curse: 30% is Secret Power's usual chance and "{name} was cursed!" is my wording (volatile `field-curse`, which
otherwise works like Curse). Resuscitation and Soul Eater aren't in the ability data.

Beach: Zen Mode is always on (as on Psychic Terrain); the wiki limits that to the Unovan form, and I haven't added
that limit, so a regional form with a zen form would change too. Sand Spit also lowers the attacker's accuracy by 1
(`onDamagingHit.attackerStats`). Inner Focus, Own Tempo, Pure Power, Sand Veil, Stalwart and Steadfast ignore all
accuracy and evasion stages when attacking, unless the target has Unnerve or As One (hook `ignoresAccEvaStages`; the
check looks at the target's ability id, so a suppressed Unnerve still counts). Shell Bell heals 1/4 of the damage dealt.

Sky: Cloud Nine ends the weather when it enters ("{name}'s Cloud Nine removed all weather effects!", switch-in
`clearWeather`) and no longer suppresses weather set later, which is my reading of "terminates instead of disabling".
Mirror Move raises Attack, Special Attack and Speed by 1. Fairy Tale: Fairy Aura's holder never misses, Soul Heart also
raises Special Defense, and King's Shield blocks status moves too and lowers a contact attacker's Special Attack by 2
(volatile `fairy-kings-shield`, saying "The fairy king's shield protects {name}!"). Starlight Arena: Mirror Armor blocks
priority moves like Queenly Majesty, and Victory Star gives allies a 1.5x power boost. The wiki says damage, and I used
the ally base-power hook, so it applies before the damage formula rather than after.

Psychic Terrain: Esper Wing raises Speed by 2 and Meditate raises Attack and Special Attack by 2. Back Alley: Frisk
steals the first item it finds when its holder has none (switch-in `friskSteals`; Sticky Hold and fixed items stop it),
Switcheroo and Trick also raise the user's Attack (Special Attack for Trick) by 1 and lower the target's by 1, and
Snatch raises a random stat by 2 when used, before anything is snatched. Electric Terrain: Cell Battery is used up to
raise Attack by 1 as soon as its holder is out on the terrain, which also covers the terrain starting later; the wiki
only says "on switch in".

Dark Crystal Cavern: harsh sun as well as sun lights it into Crystal Cavern, and that Crystal Cavern turns back at
the end of a turn with neither weather (weather transition `revertMessage`; the wiki gives no message for turning
back, so "The crystal cavern grew dark again." is mine). A Crystal Cavern that came from anywhere else doesn't turn
back. New World: Victory Star gives allies 1.5x power, as on Starlight Arena. Desert: Sand Spit lowers the attacker's
accuracy by 1, as on Beach. Dragon's Den: Shed Skin cures every turn and, when it does, heals 1/4 of max HP, raises
Special Attack and Speed by 1 and lowers Defense and Special Defense by 1 (residual `onCure`).

Mist makes Misty Terrain for 3 turns (6 with Amplifield Rock) when no field is up, unless the user holds a working
Everstone (a one-move `fieldCombos` entry with `extendedTurns` and `blockedByItems`). It runs after Mist's own effect.
Underwater: Whirlpool also confuses. City: Frisk lowers the Special Defense of every foe by 1 on entry, whether or not
they hold an item (the wiki says "the target"), and Recycle raises a random stat by 1 after restoring the item. The
engine runs the boost even if Recycle restored nothing; the wiki says "if successful", so that part may be wrong. The
"Reduce, reuse, recycle!" line isn't shown. Blessed: Curse ends at the end of the turn it was laid (field
`volatileTurns`). I haven't checked whether its damage lands once or not at all before it ends.

Deux Finalis: Beads of Ruin and Sword of Ruin attack as if the field's 1.3x defense boost weren't there (statMods
`ignoredByAttackerAbilities`). Purify heals its user by half even with nothing to cure, and raises its Defense and
Special Defense by 1 when it does cure (cureTarget `alwaysHealUser`, `selfStatsOnCure`). Judgment, Multi-Attack and
Techno Blast pick whichever category does more damage, using the same rule as Shell Side Arm, so they also make
contact when they go physical; the wiki doesn't say whether they should. New World: Heart Swap also splits HP like Pain
Split, after swapping stat changes.

Fixed: Rototiller and Flower Shield did nothing at all before, because whole-field moves have no targets for their
stat effect. They now boost every active Grass type (only grounded ones for Rototiller) and fail if there is none (stat
effect `allWithTypes`, `grounded`, `includeUser`). Flower Garden: from the second stage, both also boost the user
whatever its type, and Flower Gift's 1.5x Attack and Special Defense for its side is always on, without sun.
Deep Earth: Slow Start's halving no longer applies there (the wiki lists the entry boosts in place of it), and Power
Construct raises every stat by 1 when it changes form. The Telluric Seed note was out of date: it already works there,
and now says "{name}'s weight increased!". Its weight doubling stacks with the field's own, for 4x in all.

Flower Garden: from the third stage, Flower Veil also halves damage to its Grass-type ally (hook `allyDamageTaken` with
`allyDamageTakenTypes`). "The Flower Veil softened the attack!" isn't shown.

Colosseum: nothing can force a foe out (field `blocksForcedSwitches`): Roar, Dragon Tail, Circle Throw and Red Card do
their other effects but no switch, and a status move that tries says "{name} stands their ground in the arena!!",
which is the wiki's Whirlwind line borrowed for the others. (Dragon Tail and Circle Throw did already force switches
elsewhere; the old note saying they didn't was wrong.) King's Shield lowers a contact attacker's Attack and Special
Attack by 2, and Spiky Shield deals 1/4 instead of 1/8. Ejection by Eject Button and Emergency Exit isn't treated as
forced, since the holder's own side switches.

Blessed: RKS System is always Dark. Murkwater Surface: Shore Up also raises Defense by 2 (Water Compaction's effect).
Underwater: Tar Shot put on while the field is up ends at the end of that turn (field `volatileTurns`); tar already on a
creature when the field arrives stays, which the wiki doesn't cover. Grassy Terrain's end-of-turn heal skips creatures
in the semi-invulnerable turn of a move (the existing `notInvulnerable` filter). Grassy Terrain laid over Bewitched
Woods lasts 8 turns, as over a Forest.

Corrosive and Corrosive Mist: Toxic Chain can badly poison Poison and Steel types (onHitDealt `ignoresTypeImmunity`).
Abilities and other immunities still block it.

Swamp: a creature caught by Infestation, Snap Trap or Spider Web has a random stat (one that can still fall) lowered by
1 at each turn's end while trapped (field `volatileResiduals` with `randomStatDrop`, filtered by the move that set it).

Desert: in sun, Grass and Water types without a Utility Umbrella absorb Water moves and heal 1/4 of max HP, saying
"{name} had its HP restored." (field `typeAbsorb`). It's checked just before abilities like Water Absorb, so the field's
heal wins when both apply. Heal Block stops the heal but the move is still absorbed.

Fairy Tale and Chess Board: Stance Change gives +1 Defense on entry, and each change to Blade Forme moves one stage from
Defense to Attack (+1 Attack, -1 Defense), with the reverse on going back to Shield Forme (stance `toOffensiveStats`,
`toDefensiveStats`). That's my reading of "swaps between Attack and Defense": it moves one stage, not the whole boost.

Murkwater Surface: a creature underwater from Dive's charge turn takes 4x the toxic water's damage and the line
"{name} suffocated underneath the toxic water!" (field rule `invulnerableMultipliers`).

Dimensional: Download also makes its holder a random type, on entry (just before its usual stat raise) and at the end of each
turn (switch-in `setRandomType`, hook `randomTypeEachTurn`). The pool is every type in the type chart, the current one
included, so it can land on the same type again.

Icy: Bulldoze, Earthquake, Fissure and Magnitude add a layer of Spikes to both sides, "The quake broke up the ice into
spiky pieces!" (field `movePatches` with a `setHazard` effect using `bothSides`). The wiki skips this when a water field
lies underneath; see the sub-layer note further down. The Z-move Tectonic Rage isn't in the data.

Magnetic Flux and Gear Up were wrong before: they raised only the user, whatever its ability. As in the main games
they now raise the user and its ally, but only those with Plus or Minus, and fail if neither has one (stat effect
`ownSide` with `onlyAbilities`). On Electric Terrain, Magnetic Flux raises both creatures on the side: +2 Defense and
Special Defense with Plus or Minus, +1 without (`abilityMultiplier`).

Corrosive: grounded Poison types no longer soak up Toxic Spikes; the layers stay (field `unabsorbedHazards`). Corrosive
Mist: Corrosive Gas lowers all five battle stats by 1 when it destroys an item (removeItem `statsOnRemoval`). The wiki
says "all of the target's stats"; I took that to mean the five main stats, not accuracy and evasion.

Sky: Flying Press's Flying half ignores resistances (a resisting type counts as neutral; weaknesses still count and
immunity still comes from the Fighting half), through move `extraTypeNoResist`. The Fighting half resists as usual.

Blessed: damaging moves pass over the user's own ally (field `alliesAvoid`). The wiki gives no message, so
"{name} avoided the attack!" is mine. Status moves aimed at an ally still work.

Starlight Arena: Illuminate also puts Spotlight (the one-turn "center of attention" redirect) on a partner with Mirror
Armor when it enters (switch-in `allyVolatile`). The "flared up with starlight" line for the Special Attack boost isn't
shown; the stat message is.

Flower Garden stage 5: Petal Blizzard, Petal Dance, Poison Powder, Powder, Sleep Powder, Spore and Stun Spore hit both
foes (phase moveOverrides with target allAdjacentFoes). Petal Blizzard no longer hits the user's ally there. Petal
Dance keeps its rampage and confusion while spreading; I checked that by hand with the real data, not in a unit test.

After-battle finds (Pickup, Honey Gather) now read the creature's hooks with field overrides, so a field can change
them. Forest: Honey Gather always finds Honey. Snowy Mountain: Ball Fetch always finds a Snowball if its holder has no
item. Both need the field still up when the battle ends, which is how the engine keeps it.

Make It Rain now scatters coins like Pay Day (5 times the user's level per hit). I'm fairly but not fully sure that
matches the main games; check before relying on the amount. On Dragon's Den and Big Top, Pay Day and Make It Rain scatter
100 times as much (field moveOverrides, scattersMoney 500).

Glitch: a Genesect (any form) holding a Drive gets that drive's absorb effect on top of its ability: Douse Drive works
as Water Absorb, Chill Drive absorbs Ice moves the same way, Shock Drive as Motor Drive, Burn Drive as Flash Fire (field
`itemHooks`). Its ability isn't replaced, so the "[ability]" tag in the absorb message names its real ability, and
anything that suppresses its ability also stops the drive effect. Both of those are my choices; the wiki doesn't say.

Colosseum and Fairy Tale switch-in boosts now show the wiki's lines ("shining armor", "magical power", "ferocious
heart", "the fairy king's sword") in place of the stat messages (switch-in `selfStatsMessages`). Where a field adds to
an ability's own boost (Intrepid Sword, Dauntless Shield) the custom line replaces the usual message for the whole rise.
Fairy Tale's extra "The fairy king's shield protects" line for Dauntless Shield isn't shown.

Colosseum: Stalwart's borrowed Sturdy says "{name} hung on with Stalwart in the Colosseum!" (hook `sturdyMessage`).
Swamp: Roar says "What are ya doin' in my swamp?!" as it's used, before the usual effect.

Flower Garden (stages 3 to 5): Flower Veil shows "The Flower Veil softened the attack!" when it halves a hit on its
holder or a Grass-type ally (hook `veilMessage`), after the field's power line.

Starlight Arena: Strong Winds no longer switch off the field's power boosts (filter `noWeatherExcept`), and in any
other weather a move that would have been boosted shows "The weather blocked out the starry sky!" (powerMods
`blockedMessage`).

New World: Multitype and RKS System make their holder a random type on entry and at each turn's end; Mimicry gives a
random type on entry; Camouflage gives the user a random type (effect `randomType`); Terrain Pulse rolls a random type
each time it's used (move `randomType`). The pool is the whole type chart, so a roll can repeat the current type, and
Camouflage then still "changes" it rather than failing. Mimicry doesn't reroll when the field changes.

New World and Underwater now use the wiki's lines when they stop a field, a terrain or a weather (field
`blockedFieldMessage`, `blockedOverlayMessage`, `blockedWeatherMessage`). New World has two weather lines on the wiki;
only "The weather disappeared into space!" is used.

Swamp: the end-of-turn Speed drop says "{name}'s Speed sank...!" in place of the stat message (field rule
`boostMessages`), for both the 1-stage and the trapped 2-stage drop.

Short-Circuit: an Electric Terrain overlay on top loses its boost to Electric-type moves (field `mutedOverlayTypes`);
its other boosted moves keep theirs. That replaces my earlier note that the 1.3x stayed on.

Colosseum: switching happens in speed order alongside priority-0 moves instead of before all moves (field
`switchInMoveOrder`), so a faster foe hits the creature that was about to leave. I treat a switch as priority 0, so
priority moves still go first and Trick Room reverses switches too; the wiki only says "in attacking order".

Field sub-layers: a field marked `remembersBelow` (Icy) remembers the field it was made over. Transitions can go back
to it (`toBelow`) and filters can test it (`below`, `notBelow`). On Icy over Water or Murkwater Surface, fire moves melt
it back into that water field, quakes break through to it ("The quake broke up the ice and revealed the water
beneath!") and lay no Spikes; over Cave, the hot-water moves return it to Cave. Icy started directly (no field before
it) has no sub-layer and uses the wiki's default destinations. I checked these paths by hand with the real data.

Terapagos: it always Terastallizes into the Stellar type and its Terastal form changes to its Stellar form, taking Teraform
Zero, whose weather and terrain clearing then runs (species `tera`, see the next section). Tera Starstorm is
a single-target Normal move except from Terastallized Stellar Terapagos, where it becomes Stellar-type, uses the higher
attacking stat and hits both foes (move `teraForms`, `teraStellarPlain`, `teraTarget`). Before this its data hit both
foes for anyone.

Forms over a whole battle. I ran every form-changing species through hurting, healing, Terastallizing, switching out and
back, fainting and reviving, and compared it with Showdown. This is what was wrong and is fixed:

- A form that should last the battle was undone by a switch: Power Construct's Complete form, the entry forms (Crowned,
  masks, Origin, Primal) once Terastallized, and Terapagos's Stellar form. A creature now has a home form (`homeForm`)
  that Mega Evolution, entry forms, one-way threshold forms and Tera forms move, and that fainting moves back.
- Those forms kept the HP percentage. They now keep the damage already taken, so Complete Zygarde gains the whole
  difference in maximum HP. After the battle the creature keeps its HP up to its own form's maximum (before, it could be
  left with more HP than its maximum). Boss forms and Mega Evolution still go by percentage; Mega Evolution never changes
  HP, and for bosses it's my choice.
- Ogerpon: each mask fixes the Tera type and gives the matching Embody Aspect on Terastallizing (species `tera`, kept in
  `data/species_effects.json`), and Ivy Cudgel takes the mask's type (move `typeByForm`). Embody Aspect raises its stat on
  Terastallizing and again on each later entry, once per entry (`onSwitchIn.oncePerEntry` with `when.terastallized`).
- Terapagos's Stellar form has no once-per-type limit on the Stellar boost (`tera.unlimitedStellar`).
- Tera Shell resists every hit of a multi-hit move that found it at full HP, not only the first; it leaves moves alone that
  are already resisted, and says so once per move. The wording of that message is from memory, so check it.
- Intrepid Sword, Dauntless Shield and Supersweet Syrup work once per battle, the Gen 9 rule (`onSwitchIn.firstTime`).
  On the Colosseum and Fairy Tale fields the field's own boost still comes on every entry and only the ability's part is once
  per battle. Rejuvenation may well let the whole boost repeat; I don't know. Fairy Tale's version now adds up like
  Colosseum's (+2/+1 on the first entry), because the wiki words them the same way.
- Mega Evolving runs the new ability's entry effect at once (a new Drizzle, Intimidate and so on).
- Morpeko stays in the mode it Terastallized in.
- Fainting ends Mega Evolution, Tera and every other form, along with Disguise's and Zero to Hero's used-up state, so a
  revived creature is itself again.

Not reachable with the current data: Zygarde's species entry only lists Aura Break, so Power Construct never comes up
unless it's given directly. Raging Bull's type by form is blocked, because Tauros's Paldean forms aren't in the data.

Transform, checked against the reference (Showdown's code, read only as a description of behaviour). Fixed:

- The copied ability's entry effect now runs if it's a different ability from the user's own, so an Imposter turning into
  an Intimidate or Drizzle user gets the Intimidate or the rain.
- Imposter works only when its holder really comes in, not when it gets its ability back (Neutralizing Gas leaving), and only
  on the foe straight across; before, it fell back to the other foe.
- It fails if either side has an Illusion up, if the user is Terastallized into Stellar, and between a Terastallized creature
  and one with Tera rules of its own (Ogerpon, Terapagos). A copy of one of those can't Terastallize.
- Abilities that do nothing for a copy (hook `inertWhenTransformed`): the form changers, Neutralizing Gas, Protosynthesis,
  Quark Drive, Embody Aspect, Battle Bond, Flower Gift and Forecast. Before, a Ditto that had copied Darmanitan or Minior could
  turn back into "Ditto" halfway through.
- Critical-hit boosts and the number of hits taken (Rage Fist) are copied too. Psych Up and Costar now also copy the
  critical-hit boosts (volatile `copiedWithBoosts`).
- Mimic and Sketch fail for a transformed user, and it can't Mega Evolve.
- Items that work for one species (Light Ball, Thick Club, the orbs) look at the holder itself, not at what it has turned into;
  Metal Powder and Quick Powder stop while transformed. I took this from Showdown and did not find a second source.
- Levelling up while transformed used to recompute every stat from the copied species, and a move learned at that moment was lost
  when the copy ended. Now only HP grows (Pokemon Essentials does the same, as far as I remember its code), the move goes to the
  creature's own set, and a "wants to learn" question waits until the battle is over.

Type changes and Trace, from the same comparison:

- Trick-or-Treat and Forest's Curse add one type between them: the second replaces the first (`addedType`), and any full type
  change removes it. Reflect Type copies the added type too and skips a missing type.
- Conversion fails if the user already has the type among its types. Burn Up and Double Shock leave a Terastallized user's types
  alone, and Roost doesn't ground a Flying type Terastallized into Stellar.
- Color Change happens once, after the last hit, not if the holder already has that type, and not against Sheer Force.
- Dragon Cheer keeps the critical-hit stage it started with if the creature's types change.
- Trace picks at random between two foes and keeps looking until there is something to copy.
- Baton Pass hands over more: Charge, Dragon Cheer, Embargo, Heal Block, Laser Focus, Magnet Rise, No Retreat, Tar Shot, Taunt,
  Telekinesis and Throat Chop. This follows Showdown's list; I'm not sure of Taunt and Throat Chop in the real games.

I have not checked whether Heal Block stops a pending Wish here.

## Still missing

These are the gaps between this engine and Showdown, roughly in order of how much they matter in competitive play. All of them are real; none is fixed yet.

0. **Held items (noted by the project owner, December 2026): in progress.** Batch 1 added 33 items through
   generic `held` keys: Flame and Toxic Orb (`endOfTurnStatus`), Focus Band (`surviveChance`), Shell Bell
   (`healOnDamagePercent`), Bright Powder (`evasionMultiplier`), Zoom Lens (`accuracyIfMovingLast`), Razor Fang,
   Kee, Maranga, Absorb Bulb, Cell Battery, Luminous Moss and Snowball (`onHitStats`), Jaboca and Rowap
   (`retaliate`, which works even when the holder faints, as in Showdown), Quick Claw (`quickChance`) and Lagging
   Tail (`movesLast`), Normal Gem (`typeGem`), White Herb (`restoresLoweredStats`), Clear Amulet
   (`blocksFoeStatDrops`), Loaded Dice (`loadedDice`), the Figy-family berries (`pinchHeal.confuseIfLowers`, heal
   1/3 at 1/4 HP as in Gen 8 and later; confusion uses the creature's own nature, not a mint's), Sticky Barb and
   the six Power items. Known simplifications: a gem is used up when the move is used, even if it then misses
   (in the games it is used on the hit); Focus Band only rolls when a hit would knock the holder out, so the
   random numbers differ from Showdown's (the odds are the same); Sticky Barb never moves to an attacker;
   Loaded Dice does not change the accuracy rolls of moves like Population Bomb; White Herb fires right after
   the stat change, not at the end of the action.

   Batch 2 added 32 more: the other 17 type gems (1.3x, the Gen 6 and later value), Safety Goggles
   (`flagImmunities`, `weatherImmune`), Covert Cloak (`blockSecondaries`; it and Shield Dust now also stop
   King's Rock and Razor Fang flinches, which Showdown treats as added effects), Protective Pads (`noContact`),
   Punching Glove (`flagPower`), Throat Spray (`afterMoveStats`), Blunder Policy (`onMissStats`), Room Service
   and the four terrain seeds (`whenActive`, checked on entry and after every action), Lansat
   (`pinchVolatile`, Focus Energy), Starf (`pinchStats.randomStat`), Enigma (`superEffectiveHeal`) and Leppa
   (`ppRestore`). Known simplifications: the seeds only react to their own terrain; Rejuvenation gives them
   other effects on many fields, which is still to do with the other field items. Blunder Policy also fires on
   a status move that misses one of several targets. Cud Chew does not re-roll Starf's random stat. Leppa only
   restores the move that just ran out.

   Batch 3 added 53: the 17 Plates and the type incenses (`typeBoost`, 1.2x; a Plate does not change
   Judgment or Arceus's type), Full and Lax Incense, the species items through a new `species` gate on the
   whole held effect (Thick Club, Light Ball, Metal Powder, Quick Powder, Deep Sea Tooth and Scale, Leek
   (id `stick`, PokeAPI's), Lucky Punch, Soul Dew, the Dialga, Palkia and Giratina orbs and their Gen 8
   versions, and Ogerpon's masks, using `powerBoost`), Macho Brace, Iron Ball (`grounds`), Float Stone
   (`weightMultiplier`), Binding Band and Grip Claw (`volatileDamage`, `volatileTurns` on the binding
   volatile), Utility Umbrella (`ignoresWeather`), Ring Target (`noTypeImmunities`), Shed Shell
   (`ignoresTrapping`), Destiny Knot (`sharesVolatiles`), Ability Shield (`abilityShield`, also stops Mold
   Breaker style abilities from ignoring the holder's) and Mirror Herb (`copiesFoeBoosts`). Known
   simplifications: no form changes (Griseous Orb, masks, Rusted Sword and Shield), Metal Powder still works
   after Transform, Utility Umbrella only blocks the damage change on the holder (not Chlorophyll-style
   abilities or weather-powered moves), Ability Shield ignores Klutz the same way other items do (in the
   games it works through Klutz), and Mirror Herb copies each rise as it happens instead of at the end of
   the action. 

   Batch 4 added Eject Button (`ejectOnHit`), Eject Pack (`ejectOnStatDrop`), Red Card (`dragsAttacker`),
   Booster Energy (`boostsHighestStat`, sets `boosterActive` until the holder leaves) and Micle Berry (a
   `micle-aim` volatile with the new `nextAccuracyMultiplier`). Item switches wait until the current action
   ends, and an Eject Button or Red Card set off by a U-turn style move stops the attacker's own switch, as
   in Showdown. Known simplifications: an Eject Button or Eject Pack holder is replaced by the first creature
   on the bench, not one its trainer picks; Eject Pack fires for every stat drop, including during the
   same turn as an Eject Button (Showdown has extra rules for those cases); Booster Energy is used as soon
   as the holder is out without its weather or terrain, even if the field would turn it on later that turn.

   Batch 5 added the Memories and Drives and gave the Plates an `itemType`: Judgment, Multi-Attack and Techno
   Blast (`typeFromItem` on the move) take that type, and Multitype and RKS System (`typeFromItem` hook) make
   the holder that type on entry. Berry Juice heals 20 HP at half HP. Known simplifications: the species have
   no Plate, Memory or Drive forms in the data, so only the type changes; Judgment reads the item through
   Klutz-style suppression as other items do (in the games it does not); the item can still be knocked off.

   Rejuvenation's field items are in too. The Elemental, Magical, Synthetic and Telluric Seeds carry a
   `fieldSeeds` table keyed by field id; on entry (or when their field appears) the seed is used up and its
   entry for the current field is applied: stat stages and statuses through the normal field-rule path, a
   list of moves whose effects land on the holder, extra effects (Fire Spin and Sand Tomb as `bound` for 4
   turns, confusion, the trapping volatile), a type or ability change, hazards on both sides, or a forced
   recharge. Deep Earth's "doubled weight" is a new `heavier` volatile with `weightMultiplier: 2`. The base
   field is checked before an overlay. The per-field effects come from the field pages saved in
   `docs/reference/rejuvenation-fields/`, which give exact stages; where the seed pages are vaguer, the field
   page wins. Amplifield Rock is an `extendsTurns` table: terrains and Glitch Field 8 turns, the Pledge
   fields (Swamp, Volcanic, Rainbow) 7, and the rooms and Gravity 8. Topsy-Turvy no longer makes Inverse
   Field in v13.5.6, so the rock does not list it.

   Gaps in the seeds: Shell Trap still has no effect as a move, so the Volcanic Top seed gives only its
   Defense boost. The Electric Terrain seed applies the Charge state without the move's Sp. Def boost,
   since the field page lists only Speed. Dragon's Den's "Flash Fire boost" is skipped because the engine has no Flash Fire state
   that an item can switch on. Flower Garden's seed grows the garden by one stage, after its other effects (`change`). A King's, Spiky or
   Baneful shield from a seed protects through the first turn and then ends (checked by running it). I
   believe Rejuvenation does the same but have not confirmed it in the game's code.

   Hazards a creature lays when the battle starts (the Wasteland seed) no longer hurt the creatures already
   out: they did not switch in. This matches the mainline games, where nobody takes hazard damage on the
   opening send-out. Wasteland's own "hazards are consumed at the end of the turn" rule is a separate item
   I have not re-checked here.

   Held items still without a battle effect: the Red and Blue Orbs and the Rusted Sword and Shield (they need
   Primal and Crowned forms, which the species data does not have), the Gen 2 berries and bows (obsolete
   duplicates of later items), and items that only matter outside battle (EV berries, sweets, bottle caps,
   evolution items, fossils, mail).

   **TM/HM, egg and tutor moves: done.** `species.json` now has a `teachable` list per species
   (`{machine, egg, tutor}`), imported by `tools/import-learnsets.py` from the PokeAPI cache. Each species
   uses the same game (version group) its level-up learnset came from, so its moves are legal together in
   that game; egg moves are inherited down evolution lines. `GameData.legalMoves()` gives level-up moves by
   level plus every teachable move; forms without a list use their base species'. Known gaps: moves an
   evolved form can only get from a pre-evolution's level-up list aren't included, egg-move combinations
   that can't be bred together aren't checked, and the game has no TM items or tutors yet to teach them.

1. **Abilities.** 259 of 297 abilities now work: the 12 custom ones plus 247 standard abilities written in `data/ability_hooks.json` with generic hooks (see the README). That covers Intimidate, Levitate, Sturdy, Multiscale, Regenerator, Technician, Huge Power, Adaptability, the weather setters, the absorb abilities, the contact abilities, the -ate abilities, Prankster, Unaware, Mold Breaker, Magic Guard and most stat, status and damage modifiers. Simplifications in that set, each a known difference from the games:
   - Blaze, Torrent, Overgrow, Swarm, Thick Fat and similar are applied to base power or final damage instead of to the attack stat, so rounding can differ by a point.
   - Quick Feet doesn't cancel the paralysis speed drop. Speed Boost also fires on the turn the holder switched in.
   - Flash Fire gives immunity but no Fire boost. Dry Skin doesn't hurt in sun; Solar Power doesn't cost HP. Gorilla Tactics doesn't lock the move. Steely Spirit doesn't boost allies. Inner Focus doesn't block Intimidate. Overcoat doesn't block sandstorm damage. Sheer Force doesn't cancel Life Orb recoil. Cute Charm, Static and similar roll on every contact hit of a multi-hit move.
   Added in the second batch (new generic hooks in brackets): Toxic Boost and Flare Boost (`statuses` condition), Grass Pelt and Hadron Engine (`terrain` condition), Orichalcum Pulse, Justified, Rattled, Weak Armor, Water Compaction, Thermal Exchange and Steam Engine (`onDamagingHit` filtered by type or category), Klutz, Heavy Metal and Light Metal (`weightMultiplier`), Rock Head (`noRecoil`), Steadfast (`onFlinch`), Anger Point (`onCritTaken`), Sticky Hold, Suction Cups (`anchored`), Synchronize, Early Bird, Stench (`flinchChance`), Poison Touch and Toxic Chain (`onHitDealt`), Unburden, Merciless, and data-only Victory Star (holder only, not allies), Illuminate, Wind Rider (immunity and boost; Tailwind doesn't trigger it), Aroma Veil and Sweet Veil (holder only), Comatose (status immunity; it doesn't count as asleep for Hex), Supersweet Syrup, Berserk and Anger Shell (once per switch-in).
   Added in the third batch: Download and Trace (`onSwitchIn`; Trace skips abilities marked `cantBeCopied`, picks at random between two eligible foes, and keeps looking until there is one), the four Ruin abilities (`ruin`, x0.75 to everyone else's stat), Shadow Tag, Arena Trap and Magnet Pull (`trapsFoes`), Dazzling, Queenly Majesty and Armor Tail (`blocksPriority`, also guards the ally), Good as Gold (`onImmunity.statusMoves`), Unseen Fist (`contactIgnoresProtect`), Protean and Libero (`protean`, once per switch-in as in Gen 9), Color Change (`becomeHitType`), Truant, Pressure, and Cloud Nine and Air Lock (`suppressesWeather`: every weather effect stops while the holder is out, but the weather keeps counting down, as in the games). Known simplifications: Pressure costs one extra PP per foe target but does not affect Imprison or Snatch-style moves (neither exists here); Download compares each foe's Defense and Sp. Def with boosts included, as Showdown does, but here held items, Ruin and weather multipliers also count, which Showdown leaves out; this can flip the result in rare cases.
   Added in the fourth batch: Aftermath and Innards Out (`onFainted`), Beast Boost (`onKO.highestStat`, by raw stat, ties go to the earlier stat), Liquid Ooze (`drainHurts`, also for Leech Seed), Wonder Guard (`onImmunity.onlySuperEffective`, fixed-damage moves included), Wonder Skin (`statusMoveAccuracy`), Moody (Gen 8+ version: never accuracy or evasion), Supreme Overlord (`powerPerFaintedAlly`), Cotton Down, Sand Spit, Seed Sower and Toxic Debris (`onDamagingHit` field effects), Tangled Feet (`volatiles` condition) and Analytic (`movesLast` condition), and Magic Bounce (`reflectsStatusMoves`: moves flagged `reflectable` bounce back once, hazards included; Protect is checked first, Mold Breaker gets through). Known differences: Damp does not stop Aftermath (Damp is still a stub); Supreme Overlord counts fainted party members at the moment it attacks, while the games fix the count when it switches in; Analytic only checks that everyone else has moved, not that the target moved before it.
   Added in the fifth batch: Mummy and Lingering Aroma (`onContact.giveAbility`), Wandering Spirit (`swapAbility`), Perish Body (`bothVolatile`), Pickpocket (`stealItem`), Magician (`stealsOnHit`) and Cursed Body (`onDamagingHit.attackerVolatile`). Abilities changed in battle (Trace, Mummy, Wandering Spirit) now revert when the creature leaves the field, which they did not before; a Mega keeps its Mega ability. Known differences: ability swaps are refused only for abilities marked `cantBeCopied`, which is close to but not exactly the games' list; stolen items are not returned after the battle because items held in battle never write back to the party anyway.
   Added in the sixth batch: Disguise and Ice Face (`decoy`: the first matching hit does no damage, Disguise then costs 1/8 of max HP; Ice Face comes back at the end of a turn in snow), Slow Start (`activeTurnsBelow` condition), Stall (moves last in its priority bracket), Friend Guard (`allyDamageTaken`), Battery and Power Spot (`allyBasePower`), Plus and Minus (`allyAbilities` condition) and Leaf Guard (`statusImmunitiesWhen`). Known differences: there are no busted Disguise or Noice Face forms in the data, so the form does not change (Ice Face's Speed drop is therefore missing); Future Sight damage is not stopped by a decoy; Ice Face is restored only at the end of a turn, not the moment snow starts or on switch-in.
   Added in the seventh batch: Dark Aura, Fairy Aura and Aura Break (`aura`, `auraBreak`), Liquid Voice (`onModifyMoveType.flags`), Long Reach (`noContact`), Propeller Tail and Stalwart (`ignoresRedirection`), Mirror Armor (`mirrorStats`), Soul-Heart (`onAnyFaint`), Receiver (`inheritsAllyAbility`), Screen Cleaner, Hospitality and Frisk (`onSwitchIn.clearScreens`, `allyHealPercent`, `frisk`), Telepathy (`onImmunity.allyMoves`), Healer (`healsAllyStatusChance`), Protosynthesis and Quark Drive (`boostHighestStat`, by raw stat). Known differences: Protosynthesis and Quark Drive ignore Booster Energy (the item has no effect yet); Mirror Armor sends drops back without checking the attacker's own stat-drop protection; Screen Cleaner removes every side condition that reduces damage, which is the screens here.
   Added in the eighth batch (berries): Gluttony (`earlyPinchBerries`), Ripen (`berryEffectMultiplier`, resist berries cut damage to 1/4), Cheek Pouch (`berryHealBonus`), Unnerve (`blocksFoeBerries`), Harvest (`regrowBerry`, always in sun) and Cud Chew (`reuseBerry`, at the end of the next turn). Berries are now marked `berry: true` in items.json, and Oran, Cheri, Chesto, Pecha, Rawst, Aspear, Persim, Liechi, Ganlon, Salac, Petaya and Apicot Berries were added (`pinchHeal.amount`, `pinchStats`). Held items that react to HP or status are now also checked at the end of every turn, so a status picked up while the berry was blocked, or a berry regrown by Harvest, still fires.
   The other 37 are still stubs: anticipation, bad-dreams, ball-fetch, commander, costar, dancer, electromorphosis, emergency-exit, flower-gift, flower-veil, forecast, forewarn, guard-dog, gulp-missile, honey-gather, hunger-switch, illusion, imposter, multitype, mycelium-might, neutralizing-gas, opportunist, parental-bond, pickup, poison-puppeteer, rivalry, rks-system, schooling, shields-down, stakeout, stance-change, symbiosis, tera-shift, wimp-out, wind-power, zen-mode, zero-to-hero.
2. **Status moves.** A data-defined volatile system now exists (`data/standard_fields.json` "volatiles", described by `VolatileDef` in `src/core/types.ts`). Working: confusion from every source (status moves and the added effects of damaging moves such as Psybeam and Water Pulse, 33% self-hit at 40 power, lasting 1 to 4 move attempts, blocked by Safeguard and Misty Terrain), Protect, Detect, Spiky Shield, Baneful Bunker, Burning Bulwark, King's Shield, Obstruct and Silk Trap (with the 1/3 repeat rule), Endure, Substitute, Leech Seed (Grass types immune), binding moves (Wrap, Bind, Fire Spin and the rest: 4 to 5 turns, 1/8 per turn, trapping), Mean Look and Block, Yawn, Ingrain, Aqua Ring, Focus Energy, Disable, Encore, Taunt (3 turns), Perish Song, Rest, Haze, Roar and Whirlwind (they end a wild battle) and Splash. A trapped creature can't switch or run, and the menus say so without using up the turn; Ghost types are never trapped. Known differences: Protect doesn't fail when used last in the turn; Encore doesn't replace a move already chosen that turn; binding damage says "the binding" instead of the move name; a substitute doesn't block Intimidate. Still without effect: acupressure, after-you, ally-switch, aromatherapy, assist, baton-pass, belly-drum, camouflage, conversion, conversion-2, copycat, court-change, crafty-shield, curse, destiny-bond, doodle, electrify, entrainment, fairy-lock, follow-me, foresight, forests-curse, gastro-acid, grudge, guard-split, guard-swap, heal-bell, healing-wish, heart-swap, helping-hand, imprison, instruct, laser-focus, lock-on, lunar-blessing, lunar-dance, magic-coat, magic-powder, magic-room, magnet-rise, metronome, mimic, mind-reader, mirror-move, nature-power, octolock, odor-sleuth, pain-split, power-split, power-swap, power-trick, psych-up, psycho-shift, quash, quick-guard, rage-powder, recycle, reflect-type, revival-blessing, role-play, shed-tail, simple-beam, sketch, skill-swap, sleep-talk, soak, speed-swap, spite, switcheroo, take-heart, teatime, teleport, topsy-turvy, transform, trick, trick-or-treat, water-sport, wide-guard, wish, wonder-room, worry-seed.
3. **Weather, screens and rooms.** Rain, sun, sandstorm and snow now exist (`data/standard_fields.json`), with the damage multipliers, sandstorm chip damage, the Rock Sp. Def and Ice Def boosts, and 5-turn duration; the weather abilities set them. Weather moves, screens, Tailwind and Trick Room still have no data.
4. **Fixed and variable damage.** Now done for 21 moves through two data fields in `data/move_effects.json`: `fixedDamage` (Seismic Toss, Night Shade, Super Fang, Nature's Madness, Ruination, Endeavor, Final Gambit, and the one-hit KO moves Fissure, Guillotine, Horn Drill, Sheer Cold) and `variablePower` (Low Kick, Grass Knot, Heavy Slam, Heat Crash, Flail, Reversal, Wring Out, Crush Grip, Gyro Ball, Electro Ball). Species weights come from PokeAPI (`weightKg`, added by `tools/backfill-weights.py`); custom Ashveil forms use their base species' weight, which may be wrong for forms that should be heavier or lighter. Known differences: Sheer Cold used by a non-Ice type should have 20 base accuracy, not 30; Heavy Metal, Light Metal and Autotomize don't change weight; Minimize doesn't double Heavy Slam. Still 0 damage: beat-up, bide, counter, fling, metal-burst, mirror-coat, natural-gift, present, spit-up (they need the last hit taken, held items or stockpile counters).

5. **Moves whose power, stats or success depend on the situation.** Done through data fields in `data/move_effects.json`. `powerBoost`: Facade (also skips the burn halving through the `ignoresBurn` flag), Hex, Venoshock, Barb Barrage, Brine, Acrobatics, Knock Off (1.5x when the target holds an item it can lose, then removes it for the rest of the battle; Mega Stones and Z-Crystals can't be knocked off). Also through `powerBoost`, following Showdown's turn-order rules: Revenge and Avalanche (the target hurt the user with a move this turn), Payback (the target already moved), Bolt Beak and Fishious Rend (the target hasn't moved yet; a target that switched in this turn counts as not having moved), Assurance (the target took any damage this turn). `powerPerBoost`: Stored Power and Power Trip (+20 per positive stage, accuracy and evasion included). `statSource`: Foul Play (the target's Attack and stages), Body Press (the user's Defense), Psyshock, Psystrike and Secret Sword (the target's Defense). `firstTurnOnly`: Fake Out and First Impression, counted as in Showdown by move actions since the user came in, so a creature that switched in last turn can still use them. `needsTargetAttacking`: Sucker Punch and Thunderclap fail unless the target picked a damaging move and hasn't moved yet. `recharge`: every move the import flags "recharge" (Hyper Beam, Giga Impact and so on) costs the next turn when it deals damage; the player gets no command that turn. The item is only removed from the battle copy, so the player's creature gets it back after battle (as in Gen 5+); a wild creature caught after losing or using up its item stays without it. Known difference: In the games Knock Off also can't remove items tied to a form (Plates, Memories and so on); here only Mega Stones and Z-Crystals are protected. Blast Burn, Hydro Cannon, Frenzy Plant and Eternabeam are not in `moves.json` at all, so they were not checked.

6. **Moves that switch the user out.** A `selfSwitch` move effect: U-turn, Volt Switch and Flip Turn (after a hit that lands, even into a substitute; not after a miss, not if the user fainted, not after the last foe is knocked out), Parting Shot, Teleport (`fleesWild`: a wild user leaves the battle) and Baton Pass (`passBoosts`: stat stages plus volatiles marked `passable`, which are confusion, Focus Energy, Leech Seed, Substitute, Ingrain, Aqua Ring, Perish Song and Mean Look trapping). These moves work while trapped, as in the games. The player picks the incoming creature when choosing the move rather than after the hit; the AI brings in its first healthy bench creature. Known differences: Parting Shot switches even when the stat drops fail (since Gen 7 it shouldn't); Shed Tail and Chilly Reception are not done. I'm not fully sure Baton Pass hands over Mean Look trapping in every generation; Bulbapedia lists it as passed.

7. **Two-turn and rampage moves.** `charge` on a move: Fly and Bounce (in the air), Dig (underground), Dive (underwater), Phantom Force and Shadow Force (vanished), Skull Bash (+1 Defense on the charge turn), Sky Attack, Solar Beam and Solar Blade (no charge in sun, half power in rain, sandstorm, snow and hail), Electro Shot (+1 Special Attack, no charge in rain) and Geomancy. The second turn is forced, uses no PP and is cancelled if the user can't act (sleep, flinch, paralysis). While in the air, underground or underwater the user can only be hit by moves listing that state in `hitsInvulnerable`: Gust and Twister (double power), Thunder, Hurricane and Smack Down reach the air; Earthquake reaches underground (double); Surf and Whirlpool reach underwater (double). No Guard hits anything. Power Herb (`held.skipCharge`, added to `items.json`) skips the charge and is used up. `rampage`: Outrage, Thrash, Petal Dance and Raging Fury lock the user in for 2 to 3 turns (PP used once) and then confuse it; a miss or blocked hit ends the rampage without confusion. Known differences: in the games a rampage disrupted on its last turn still confuses the user, here it doesn't; Meteor Beam, Sky Drop, Freeze Shock, Ice Burn and Razor Wind are not in `moves.json`.
8. **Move-specific behaviour.** Now done: Weather Ball and Terrain Pulse (`typeByField`: type and 2x power from the weather, or from the terrain when the user is grounded), Counter, Mirror Coat, Metal Burst and Comeuppance (`fixedDamage` kind `counter`: the last damage a foe's move did to the user this turn, of the right category, times 2 or 1.5, aimed back at that foe; damage to a substitute does not count), Retaliate (`allyFaintedLastTurn`), and Smack Down (a `grounds` volatile: the target counts as grounded, loses its airborne type's Ground immunity and is knocked out of Fly or Bounce; Ingrain also grounds now). Known gaps in those: after a multi-hit move, Counter returns only the last hit (I am not sure whether the games use the last hit or the total; Showdown should be checked); the AI never picks Counter-style moves, since it cannot predict the hit.
   Future Sight and Doom Desire (`delayed`) now land at the end of the second turn after use on whoever holds that position, using the user's current stats even if it has left or fainted, with no critical hit; a second one on the same position fails. They land right after weather damage; I believe that matches the Gen 5+ end-of-turn order but have not checked it against Showdown.
   Feint, Phantom Force, Shadow Force, Hyperspace Hole and Hyperspace Fury (`breaksProtect`) now remove the target's Protect-style volatile before hitting, so a partner's later move that turn lands too. They already ignored Protect because the import does not give them the "protect" flag. The removal happens when the target list is built, before the accuracy roll; in the games it happens on a hit, which only differs if the move misses through evasion. Feint prints "fell for the feint!"; the others print a generic "It broke through ...'s protection!", which may not be the exact in-game text. Side-wide guards (Wide Guard, Quick Guard, Mat Block) are not in the data, so lifting those is not done.
   Klutz now also blocks Leftovers and Black Sludge, Focus Sash, Life Orb recoil and the type-boosting items. Before this fix only some item reads respected it; the 10000-battle conformance run caught the difference between the TypeScript and C++ engines.
   Thousand Arrows (`hitsAirborne`) hits Flying types for neutral damage on the Flying part (a Flying/Electric target still takes double), goes through Levitate and Air Balloon, and grounds the target with the Smack Down volatile. Levitate is now marked `airborne` in its `onImmunity`, which fixes a real bug: Levitate holders used to count as grounded, so they took Spikes and Toxic Spikes and got terrain effects. They no longer do, and Gravity or Smack Down now cancel Levitate's Ground immunity as in the games.
   Still missing: Stomping Tantrum, Beat Up, Fling and Natural Gift, multi-hit moves rolling added effects per hit, Shed Tail and Chilly Reception.
9. **Items.** 68 items now have a battle effect. Besides the original 17 (weakness-policy, leftovers, big-root, eviolite, custap-berry, life-orb, heavy-duty-boots, black-sludge, rocky-helmet, choice-scarf, sitrus-berry, black-glasses, focus-sash, wide-lens, air-balloon, choice-band, kings-rock): Expert Belt (`superEffectiveMultiplier`), Assault Vest (`blocksStatusMoves`, 1.5x Special Defense), Choice Specs, Light Clay, Damp Rock, Heat Rock, Smooth Rock, Icy Rock and Terrain Extender (`extendsTurns`: 8 turns for screens, weather and terrain the holder starts), all 18 resist berries including Chilan (`resistBerry`), Lum Berry (`curesStatus` plus confusion through `curesVolatiles`), Metronome (`consecutiveBoost`: +20% per repeat, up to 2x), Mental Herb (`curesVolatiles`), Adrenaline Orb (`onIntimidatedStats`), Power Herb (`skipCharge`), Muscle Band and Wise Glasses (`categoryBoost`, 1.1x) and the 17 type boosters such as Charcoal and Mystic Water (`typeBoost`, 1.2x; Metal Coat keeps its evolution use too). Still not in the data: Booster Energy, Throat Spray, Eject Button, Eject Pack, Red Card, Room Service, Blunder Policy, Clear Amulet, Covert Cloak, Loaded Dice, Punching Glove, Mirror Herb, White Herb, Shell Bell, Zoom Lens, Scope Lens, Razor Claw's crit effect, Quick Claw, Bright Powder, Toxic Orb, Flame Orb and the pinch berries other than Sitrus. Known differences: Lum Berry only reacts to statuses given by `inflictStatus`, so Rest's sleep isn't cured (in the games it is); the Metronome counter isn't reset when a move fails; Adrenaline Orb triggers whenever the entry ability tries to lower a stat, which I believe matches the games but have not checked closely.
10. **Smaller rules:**
   - Done since the first audit: Prankster and its Dark-type immunity, Toxic never missing when used by a Poison type (`sureHitForTypes`), crit-stage boosters (Focus Energy, Super Luck, Scope Lens and Razor Claw through `held.critStage`, Merciless through `alwaysCritAgainst`), weather speed abilities (Swift Swim, Chlorophyll, Sand Rush, Slush Rush), Quick Feet and Unburden (the `itemLost` hook condition).
   - Still missing: a Poison type's Toxic hitting a target in the air or underground; Surge Surfer is not in `abilities.json`.
   - Generation-specific clauses (Sleep Clause, Species Clause) are not enforced. Mainline in-game battles don't use them either, so this only matters for a link-battle mode.

The double-battle targeting, speed ties, priority brackets, Trick Room ordering, Mega Evolution timing (new form's speed counts on the turn it evolves, as from generation 7), critical-hit rates (1/24, 1/8, 1/2, always), paralysis (25% and half speed), burn (1/16 and half physical damage) and poison (1/8) were already correct and are unchanged.

## How sure I am

The 2/3 screen value in doubles and the 35/35/15/15 multi-hit split are well established. The exact damage order and the 4096-based rounding follow my memory of Showdown's `getDamage`/`modifyDamage`; they should be checked against `sim/battle-actions.ts` in the Showdown repository before relying on exact numbers. Rejuvenation-specific behaviour (its field effects, its boss rules) was not checked at all: I don't have its source, and the fields in this project are original designs.
