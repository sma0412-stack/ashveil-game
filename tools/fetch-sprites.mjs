#!/usr/bin/env node
/**
 * Downloads front and back battle sprites for every species and official form in data/species.json
 * from the PokeAPI sprites repository into assets/sprites/official/{front,back}/{id}.png, and the
 * animated versions (the repository's "showdown" GIFs) into assets/sprites/official/anim/{front,back}/{id}.gif.
 * Animations are missing for some newer species; the game then shows the still image.
 *
 *   node tools/fetch-sprites.mjs            # skips files already downloaded
 *   node tools/fetch-sprites.mjs --force    # downloads everything again
 *
 * These images are fan-community copies of official artwork. They are NOT committed (see .gitignore):
 * each developer fetches them locally, and whether they may ship in a public build is a legal question
 * for the project owner (docs/OPEN_QUESTIONS.md). Ashveil's own art stays in assets/sprites/{id}.png
 * and always takes priority over these files (src/render/sprites.ts).
 */
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(root, "assets", "sprites", "official");
const SPRITES = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon";
const ANIM = `${SPRITES}/other/showdown`;
const POKEMON_CSV = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon.csv";
const force = process.argv.includes("--force");

const species = JSON.parse(readFileSync(join(root, "data", "species.json"), "utf8"));
const csv = (await (await fetch(POKEMON_CSV)).text()).trim().split("\n").slice(1).map((l) => l.split(","));
const rows = csv.map(([id, identifier, speciesId]) => ({ id: Number(id), identifier, speciesId: Number(speciesId) }));

/** Our id -> the numeric id the sprites repository uses. Base species keep their number; official forms
 * ("373-mega", "555-galar-standard") are matched by species number plus the identifier's suffix. */
const targets = new Map();
for (const s of species) {
  const m = /^(\d+)(?:-(.+))?$/.exec(s.id);
  if (!m) continue;
  const num = Number(m[1]), suffix = m[2];
  if (!suffix) { targets.set(s.id, num); continue; }
  const row = rows.find((r) => r.speciesId === num && r.identifier.endsWith(`-${suffix}`));
  if (row) targets.set(s.id, row.id); // custom Ashveil forms have no match and use their own art
}

mkdirSync(join(OUT, "front"), { recursive: true });
mkdirSync(join(OUT, "back"), { recursive: true });
mkdirSync(join(OUT, "anim", "front"), { recursive: true });
mkdirSync(join(OUT, "anim", "back"), { recursive: true });
const jobs = [];
for (const [id, num] of targets) {
  jobs.push({ url: `${SPRITES}/${num}.png`, file: join(OUT, "front", `${id}.png`) });
  jobs.push({ url: `${SPRITES}/back/${num}.png`, file: join(OUT, "back", `${id}.png`) });
  jobs.push({ url: `${ANIM}/${num}.gif`, file: join(OUT, "anim", "front", `${id}.gif`) });
  jobs.push({ url: `${ANIM}/back/${num}.gif`, file: join(OUT, "anim", "back", `${id}.gif`) });
}
let done = 0, skipped = 0;
const missing = [];
async function worker() {
  for (let j; (j = jobs.shift()); ) {
    if (!force && existsSync(j.file)) { skipped++; continue; }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch(j.url);
        if (r.status === 404) { missing.push(j.url); break; }
        if (!r.ok) throw new Error(String(r.status));
        writeFileSync(j.file, Buffer.from(await r.arrayBuffer()));
        done++;
        break;
      } catch (e) {
        if (attempt === 2) missing.push(`${j.url} (${e.message})`);
      }
    }
  }
}
await Promise.all(Array.from({ length: 16 }, worker));
console.log(`Sprites: ${done} downloaded, ${skipped} already present, ${missing.length} unavailable.`);
if (missing.length) writeFileSync(join(OUT, "missing.txt"), missing.join("\n") + "\n");
