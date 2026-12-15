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
