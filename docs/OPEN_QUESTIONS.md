# Open design questions

Decisions the project owner hadn't made at handoff. Nothing here blocks the code; each item says
what the game does right now.

1. **Torque Screw hit count.** Currently 4 to 8 hits with accuracy decay from hit 4. The alternative
   discussed was 6 to 10. Data only: `data/ashveil_moves.json`, then the converter.
2. **Cluster base forms.** Should the base Cluster forms lose their physical stats? Not changed yet.
3. **Running from bosses.** Currently you can't run from a wild boss. Confirm that's intended.
4. **Early-game balance.** In simulated solo fights at the intended levels, the Slaking starter line
   wins 0% against the trainer Nessa and the Verdant Keeper, the Exploud line about 4% against the
   Keeper, Chandelure about 58% against the first Driller. The starters beat Corwin and the first
   boss 100% of the time. Either the early trainers are too strong for a lone starter, or the
   player is expected to have caught a team by then. Needs a playtest decision.
5. **Credits wording.** Whether to name Pokemon Rejuvenation in the README as an inspiration.
6. **Official franchise data (legal).** `data/species.json`, `moves.json` and friends contain data
   fetched from community sources about an existing commercial franchise. The engine never
   hardcodes it, but shipping it publicly is a legal question for the owner (and ideally a lawyer)
   before any release. Not legal advice.
7. **Reference sprites.** `tools/fetch-sprites.mjs` downloads the official front and back sprites
   into `assets/sprites/official/` so battles show real art while the custom sprites are made.
   That folder is in `.gitignore` and must not ship. The Mac test build made from a local `dist/`
   does include them, so keep that build private.
8. **Player name.** There is no naming screen yet; the player is called "Pilgrim" (a placeholder
   chosen without guidance) and gets a random 5-digit trainer ID on a new game or first load.
9. **Soft-Boiled / Milk Drink outside battle.** The user loses the full 20% of its max HP even when
   the target needs less. I'm not certain whether the mainline games charge only what was
   transferred; check against a mainline game and change `useFieldMove` in `src/main.ts` if so.
10. **Field moves and badges.** Fly, Teleport and the healing moves work from the party menu with
   no badge or story requirement. Add a requirement in `progression.json` if wanted.
11. **Healing halls.** Healers now live inside "Hearthsprings" (domed bathhouses over a hot spring,
   my invention for the Pokemon Centre role) in the Underlevels, Hearthfall and Verdant Hollow.
   The old open-air healers are gone, including the Gardener inside the Verdant Confluence, so the
   player now walks back through the vine maze to rest before the Keeper. Put a healer back in
   the Confluence if that walk feels like a chore. Wellspring Outer Terminal has no Hearthspring.
12. **Regional form sprites are stand-ins.** The 34 custom forms with no drawn art now get a look
   generated at runtime from `data/sprite_variants.json`: the base creature's sprite is recoloured
   onto new palettes and given overlays (crystals, embers, runes, mist and so on). Each recipe has a
   `brief` field that describes the intended design, meant as an art brief for whoever draws the
   real sprites. They are recolours, not redesigns, so silhouettes match the base creature. They
   also depend on the private official sprites being present, so a public build shows nothing new.
   Drop a real PNG into `assets/sprites/` named by id (for example `289-ashveil.png`) and it takes priority over the recipe.
13. **Rejuvenation's changed numbers.** Rejuvenation changes about 62 ordinary moves. Our data keeps the official numbers. Its values, with ours in brackets where I noted them:
   night-daze 90 (85), night-slash PP 20 (15), magma-storm 120 (100), bone-rush 30 (25), hail, sandstorm and snowscape PP 5 (10), growth Grass type, protect, kings-shield, spiky-shield,
   baneful-bunker and obstruct PP 5 (10), synchronoise PP 15, gear-grind 60 power 90 accuracy, crabhammer accuracy 95, clamp PP 10, infestation PP 35, power-up-punch PP 30, anchor-shot 90,
   beak-blast 120 PP 5, dragon-hammer 100, fire-lash 90, first-impression 100, purify PP 5, revelation-dance 100, shell-trap PP 10, trop-kick 85, spirit-shackle 90, snipe-shot 85, bolt-beak and
   fishious-rend 80, snap-trap Steel type, apple-acid and grav-apple 90, scorching-sands PP 15, triple-axel PP 20, astral-barrage 110, eerie-spell PP 10, infernal-parade 65, psyshield-bash 90,
   raging-fury aims at a chosen target, mountain-gale 120, take-heart PP 20, blood-moon 130, hydro-steam PP 5, hyper-drill 120, make-it-rain accuracy 95, spin-out PP 10, syrup-bomb accuracy 90,
   tera-blast PP 5, tidy-up PP 20, triple-dive 35, nihil-light 200 PP 16; future-sight, doom-desire, powder, octolock, court-change, clangorous-soul and corrosive-gas never miss there.
   Taking them over is a change of data only. Say so if you want them.
14. **Forms nobody can get yet.** These regional forms exist but nothing evolves into them here: 26-alola, 103-alola, 105-alola, 157-hisui, 503-hisui, 549-hisui, 628-hisui, 705-hisui,
   713-hisui, 724-hisui, 110-galar, 122-galar. Give them an evolution, a wild place or an in-game trade when the story reaches a fitting spot.
