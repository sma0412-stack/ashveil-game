# Battle engine: what it covers, what it leaves out, how sure I am

State of December 2026. The long working notes are in `battle-mechanics-history.md`; the details of a single change are in its commit message.

## What it covers

Everything a battle in the main series uses from generation 7 to 9, plus what Pokemon Rejuvenation adds: 962 moves, 362 abilities, 625 items, 1,432 species
entries, 50 battle fields. Singles, doubles, tag battles (a trainer beside the player, two trainers on the other side), bosses with shields and with helpers they call,
wild battles, catching, the bag in battle.

- Damage in 4096ths with the games' rounding, dual types on both sides, STAB, critical hits, IVs, EVs, natures, stat stages.
- Every status and about 100 volatile conditions, priority, speed ties, Trick Room, turn order changes (After You, Quash, Instruct, Dancer), pivoting and exits in the
  middle of a turn, trapping, redirection, delayed attacks, two-turn moves, rampages.
- Mega Evolution, Primal forms, Ultra Burst, Z-Moves (41 of them, 37 crystals), Terastallization with Stellar, all official forms that change in battle. Dynamax is left
  out, and so are Max Moves; the Gigantamax idea lives on as Rejuvenation's "Giga" Mega forms.
- Rejuvenation: its field effects (`fields.md`), 67 Crests, 105 forms, 49 moves, 35 abilities, field seeds and gems, Shadow creatures with Hyper Mode and the call command.

## How it was checked

1. Against Showdown's simulator (`@pkmn/sim` 0.11.3), used only for comparison; none of its code is in this repository. The same teams, choices and random numbers were
   played in both and every turn compared. Last wide runs: singles 6,000 battles with 3 differences, doubles 3,000 with 7; two real mistakes were fixed, the rest are the known
   differences below. Ability, item and move sweeps: about 9,000 battles in which each one was put to use. Z-Moves: 5,105 doubles (36 differed, three mistakes fixed) and
   2,805 singles (4, all explained). Forms: about 9,300 battles, three mistakes fixed.
2. Against the C++ engine: 12,000 random battles per change, all identical, plus the recorded cases in `cpp/tests/conformance`.
3. By `npm test` (1,300 tests on invented data).
4. Not covered by the comparison: everything that is Rejuvenation's own, Shadow moves, items from the bag, tag battles, helpers, Shift. Those follow the Rejuvenation wiki,
   Pokemon Essentials' published scripts (read, not copied) or my own judgement, as marked below. The wiki is about 95% right by its readers' estimate, so expect the odd wrong number.

## What is missing

- TMs, tutors and a move reminder in the world came later than this list; see `world.json` and `items.json`.
- Revival Blessing always revives the first fainted creature instead of asking.
- Moon Field exists only as a place, without rules of its own. Purifying Shadow creatures and Rejuvenation's "Rift" creatures are not in.
- Vitamins, PP Up and candies do nothing yet unless `items.json` says otherwise.
- A few boss-only abilities and moves of Rejuvenation (Jurisdiction, Nymiera's Stop, some unique boss moves). Regional forms without a way to evolve into them here are listed in
  `OPEN_QUESTIONS.md`.

## Where it differs from Showdown on purpose

Confusion's self-hit, Choice locks, Dancer and forced berries follow Bulbapedia where Showdown is known or likely to differ from the cartridge:

- A copied dance does not count as its user's Choice; it fails if the user is held to another move. Showdown locks the copier into the dance.
- Teatime and Stuff Cheeks work through Klutz, Embargo, Magic Room and Unnerve. (Bulbapedia for Unnerve and Magic Room, Smogon for Klutz and Embargo with Stuff Cheeks; Klutz and
  Embargo with Teatime are my inference.) A berry from Bug Bite or Pluck works on a holder that couldn't use its own.
- A Choice item that begins to work in the middle of Bide locks into Bide (as in Essentials). Yawn fails on Misty Terrain.
- A failed Trick, healing at full HP, Teatime, Ally Switch and a few others count differently as "failed" for Stomping Tantrum.
- Small ones: Micle Berry's timing, Delta Stream's weather, Protosynthesis in Desolate Land, a terrain that starts at the end of a turn heals that same turn, who a random Counter hits under
  Pressure, Sky Drop's place, Round with foes, Corrosive Gas on Plates.

## My own rules (nobody else's, change them freely)

- The opponent: whom it sends in, when it spends its Z-crystal, when it uses items from its bag. Its ace comes last.
- Tag battles: the partner decides for itself and never disobeys; Happy Hour and Amulet Coin count for the whole side; Supreme Overlord, Last Respects and chess roles count per trainer.
- Boss helpers: one at a time, in order, another one with each broken shield.
- A creature revived in its own place in doubles comes back at once. A ball a trainer refuses is given back. One scent item instead of Rejuvenation's three. Bag medicine works under Heal Block (as in
  Essentials). No ball while two wild creatures stand (as in Essentials).
- Ordinary creatures don't learn Rejuvenation's 49 moves unless its tables say so. Everstone and Golden Apple only hold back evolutions by level.
- Prism creatures: 1% of wild ones (`progression.json`), +2 to the five main stats. Accuracy and evasion are left out; that is a guess.
- Black-box corners of fields: grounded-only rules on custom fields, Round only pulling allies forward, Steel Roller, Red Card answering an ally's hit, Charge spent by any Electric move,
  Costar, Beak Blast burning allies, called moves taking the caller's priority.

## Guesses worth checking against the games

About 70% sure: Crests are not switched off by Klutz, Embargo, Magic Room, Gastro Acid or Neutralizing Gas; Splintered Stormshards; Iron Ball under Klutz.

Plain guesses: Resuscitation gets up with full HP; Zombie HP is full; details of One Bad Apple, World of Nightmares and Temporal Shift; Vorpal Blade's 30% paralysis without a field; Rift Thrash's "???"
type; Quicksilver Spear; Glitter Orb and friendship amounts; the ball rates of Rejuvenation other than Steam and Mineral Orb; whether running's "30 per earlier attempt" counts the current one; the weights of
the Origin forms and Bloodmoon Ursaluna; the Crests of 219, 301, 351, 555, 570, 571 and 573 (the wiki's overview and its pages disagree or say too little).

## How to check again

`npm test`, `npm run cpp:generate`, `npm run conformance:export`, `npm run cpp:test`. A comparison with Showdown needs a separate folder with the `@pkmn/sim` package and an adapter that plays the same battle in
both; the one used here was never part of the repository. `tools/random-battles.mts` writes readable replays of random battles, which is the quickest way to see a rule at work.
