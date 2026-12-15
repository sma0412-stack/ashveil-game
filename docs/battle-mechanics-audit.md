# Battle mechanics audit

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

## Still missing

These are the gaps between this engine and Showdown, roughly in order of how much they matter in competitive play. All of them are real; none is fixed yet.

1. **Abilities.** 142 of 297 abilities now work: the 12 custom ones plus 130 standard abilities written in `data/ability_hooks.json` with generic hooks (see the README). That covers Intimidate, Levitate, Sturdy, Multiscale, Regenerator, Technician, Huge Power, Adaptability, the weather setters, the absorb abilities, the contact abilities, the -ate abilities, Prankster, Unaware, Mold Breaker, Magic Guard and most stat, status and damage modifiers. Simplifications in that set, each a known difference from the games:
   - Blaze, Torrent, Overgrow, Swarm, Thick Fat and similar are applied to base power or final damage instead of to the attack stat, so rounding can differ by a point.
   - Quick Feet doesn't cancel the paralysis speed drop. Speed Boost also fires on the turn the holder switched in.
   - Flash Fire gives immunity but no Fire boost. Dry Skin doesn't hurt in sun; Solar Power doesn't cost HP. Gorilla Tactics doesn't lock the move. Steely Spirit doesn't boost allies. Inner Focus doesn't block Intimidate. Overcoat doesn't block sandstorm damage. Sheer Force doesn't cancel Life Orb recoil. Cute Charm, Static and similar roll on every contact hit of a multi-hit move.
   The other 155 are still stubs: aftermath, air-lock, analytic, anger-point, anger-shell, anticipation, arena-trap, armor-tail, aroma-veil, aura-break, bad-dreams, ball-fetch, battery, beads-of-ruin, beast-boost, berserk, cheek-pouch, cloud-nine, color-change, comatose, commander, costar, cotton-down, cud-chew, cursed-body, damp, dancer, dark-aura, dazzling, disguise, download, early-bird, electric-surge, electromorphosis, emergency-exit, fairy-aura, flare-boost, flower-gift, flower-veil, forecast, forewarn, friend-guard, frisk, gluttony, good-as-gold, grass-pelt, grassy-surge, guard-dog, gulp-missile, hadron-engine, harvest, healer, heavy-metal, honey-gather, hospitality, hunger-switch, ice-face, illuminate, illusion, imposter, infiltrator, innards-out, justified, klutz, leaf-guard, libero, light-metal, lingering-aroma, liquid-ooze, liquid-voice, long-reach, magic-bounce, magician, magnet-pull, merciless, minus, mirror-armor, misty-surge, moody, multitype, mummy, mycelium-might, neutralizing-gas, opportunist, orichalcum-pulse, parental-bond, perish-body, pickpocket, pickup, plus, poison-puppeteer, poison-touch, power-spot, pressure, propeller-tail, protean, protosynthesis, psychic-surge, quark-drive, queenly-majesty, rattled, receiver, ripen, rivalry, rks-system, rock-head, run-away, sand-spit, schooling, screen-cleaner, seed-sower, shadow-tag, shields-down, slow-start, soul-heart, stakeout, stall, stalwart, stance-change, steadfast, steam-engine, stench, sticky-hold, suction-cups, supersweet-syrup, supreme-overlord, sweet-veil, sword-of-ruin, symbiosis, synchronize, tablets-of-ruin, tangled-feet, telepathy, tera-shift, thermal-exchange, toxic-boost, toxic-chain, toxic-debris, trace, truant, unburden, unnerve, unseen-fist, vessel-of-ruin, victory-star, wandering-spirit, water-compaction, weak-armor, wimp-out, wind-power, wind-rider, wonder-guard, wonder-skin, zen-mode, zero-to-hero. Many need mechanics the engine doesn't have yet (terrains, items being removed, confusion, turn counters).
2. **Status moves.** 110 of 239 status moves have no effect, including Protect and Detect, Substitute, Confuse Ray and every confusion source, Leech Seed, Rest, Haze, Roar and Whirlwind, Encore, Disable, Yawn, Trick, Baton Pass and Wish. Full list: acupressure, after-you, ally-switch, aqua-ring, aromatherapy, assist, baneful-bunker, baton-pass, belly-drum, block, burning-bulwark, camouflage, confuse-ray, conversion, conversion-2, copycat, court-change, crafty-shield, curse, destiny-bond, detect, disable, doodle, electrify, encore, endure, entrainment, fairy-lock, focus-energy, follow-me, foresight, forests-curse, gastro-acid, grudge, guard-split, guard-swap, haze, heal-bell, healing-wish, heart-swap, helping-hand, imprison, ingrain, instruct, kings-shield, laser-focus, leech-seed, lock-on, lunar-blessing, lunar-dance, magic-coat, magic-powder, magic-room, magnet-rise, mean-look, metronome, mimic, mind-reader, mirror-move, nature-power, obstruct, octolock, odor-sleuth, pain-split, perish-song, power-split, power-swap, power-trick, protect, psych-up, psycho-shift, quash, quick-guard, rage-powder, recycle, reflect-type, rest, revival-blessing, roar, role-play, shed-tail, simple-beam, sketch, skill-swap, sleep-talk, soak, speed-swap, spiky-shield, spite, splash, substitute, supersonic, sweet-kiss, switcheroo, take-heart, taunt, teatime, teeter-dance, teleport, topsy-turvy, transform, trick, trick-or-treat, water-sport, whirlwind, wide-guard, wish, wonder-room, worry-seed, yawn.
3. **Weather, screens and rooms.** Rain, sun, sandstorm and snow now exist (`data/standard_fields.json`), with the damage multipliers, sandstorm chip damage, the Rock Sp. Def and Ice Def boosts, and 5-turn duration; the weather abilities set them. Weather moves, screens, Tailwind and Trick Room still have no data.
4. **Fixed and variable damage.** Now done for 21 moves through two data fields in `data/move_effects.json`: `fixedDamage` (Seismic Toss, Night Shade, Super Fang, Nature's Madness, Ruination, Endeavor, Final Gambit, and the one-hit KO moves Fissure, Guillotine, Horn Drill, Sheer Cold) and `variablePower` (Low Kick, Grass Knot, Heavy Slam, Heat Crash, Flail, Reversal, Wring Out, Crush Grip, Gyro Ball, Electro Ball). Species weights come from PokeAPI (`weightKg`, added by `tools/backfill-weights.py`); custom Ashveil forms use their base species' weight, which may be wrong for forms that should be heavier or lighter. Known differences: Sheer Cold used by a non-Ice type should have 20 base accuracy, not 30; Heavy Metal, Light Metal and Autotomize don't change weight; Minimize doesn't double Heavy Slam. Still 0 damage: beat-up, bide, counter, fling, metal-burst, mirror-coat, natural-gift, present, spit-up (they need the last hit taken, held items or stockpile counters).
5. **Move-specific behaviour on damaging moves** is absent. Examples:
   - Two-turn and recharge moves (Fly, Dig, Solar Beam, Hyper Beam) act in one turn.
   - U-turn and Volt Switch don't switch.
   - Knock Off doesn't remove items.
   - Sucker Punch and Fake Out never fail.
   - Psyshock doesn't target Defense, and Foul Play and Body Press use the wrong stat.
   - Moves whose power depends on conditions (Facade, Hex, Venoshock, Acrobatics, Revenge, Gyro Ball, Stored Power, Weather Ball and similar) always use base power. Facade also doesn't ignore the burn halving.
   - Binding moves don't trap, and Future Sight hits at once.
   - Added effects on multi-hit moves are rolled once, not per hit.
6. **Items.** Only 17 held items exist in the data, and all 17 work: weakness-policy, leftovers, big-root, eviolite, custap-berry, life-orb, heavy-duty-boots, black-sludge, rocky-helmet, choice-scarf, sitrus-berry, black-glasses, focus-sash, wide-lens, air-balloon, choice-band and kings-rock. The 31 stub items are evolution items with no battle role. Common competitive items that are not in the data at all include Choice Specs, Assault Vest, Expert Belt, Lum Berry, the type-resist berries, Light Clay and Booster Energy.
7. **Smaller rules:**
   - Prankster and Dark immunity are missing.
   - Toxic used by a Poison type can still miss.
   - Critical-hit stage boosters and ability-based speed changes are missing.
   - Switching is not blocked by trapping.
   - Generation-specific clauses (Sleep Clause, Species Clause) are not enforced.

The double-battle targeting, speed ties, priority brackets, Trick Room ordering, Mega Evolution timing (new form's speed counts on the turn it evolves, as from generation 7), critical-hit rates (1/24, 1/8, 1/2, always), paralysis (25% and half speed), burn (1/16 and half physical damage) and poison (1/8) were already correct and are unchanged.

## How sure I am

The 2/3 screen value in doubles and the 35/35/15/15 multi-hit split are well established. The exact damage order and the 4096-based rounding follow my memory of Showdown's `getDamage`/`modifyDamage`; they should be checked against `sim/battle-actions.ts` in the Showdown repository before relying on exact numbers. Rejuvenation-specific behaviour (its field effects, its boss rules) was not checked at all: I don't have its source, and the fields in this project are original designs.
