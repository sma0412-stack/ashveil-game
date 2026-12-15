#!/usr/bin/env node
/**
 * Adds `evYield` (the effort values a creature gives when it is defeated) to every species and
 * official form in data/species.json, from PokeAPI's pokemon_stats.csv ("effort" column).
 * Only non-zero stats are written, e.g. { "spa": 1 }.
 *
 *   node tools/backfill-ev-yields.mjs            # fills species that have no evYield yet
 *   node tools/backfill-ev-yields.mjs --force    # overwrites every official entry
 *
 * Custom Ashveil forms ("462-ashveil") have no PokeAPI entry and are left alone; the engine then
 * uses the yield of their base dex species (src/core/creature.ts evYieldOf). Give one its own
 * yield by adding evYield to its entry by hand.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CSV = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv";
const force = process.argv.includes("--force");
const STAT = { 1: "hp", 2: "atk", 3: "def", 4: "spa", 5: "spd", 6: "spe" };

const rowsOf = async (name) => (await (await fetch(`${CSV}/${name}.csv`)).text()).trim().split("\n").slice(1).map((l) => l.split(","));
const pokemon = (await rowsOf("pokemon")).map(([id, identifier, speciesId]) => ({ id: Number(id), identifier, speciesId: Number(speciesId) }));
const effort = new Map();
for (const [pid, statId, , ev] of await rowsOf("pokemon_stats")) {
  if (Number(ev) <= 0) continue;
  const y = effort.get(Number(pid)) ?? {};
  y[STAT[statId]] = Number(ev);
  effort.set(Number(pid), y);
}

const path = join(root, "data", "species.json");
const species = JSON.parse(readFileSync(path, "utf8"));
let added = 0, custom = 0;
for (const s of species) {
  if (s.evYield && !force) continue;
  const m = /^(\d+)(?:-(.+))?$/.exec(s.id);
  if (!m) { custom++; continue; }
  const num = Number(m[1]), suffix = m[2];
  const row = suffix ? pokemon.find((r) => r.speciesId === num && r.identifier.endsWith(`-${suffix}`)) : pokemon.find((r) => r.id === num);
  const y = row && effort.get(row.id);
  if (!y) { custom++; continue; }
  s.evYield = y;
  added++;
}
writeFileSync(path, JSON.stringify(species, null, 2) + "\n");
console.log(`EV yields added: ${added}; without one (custom forms use their base species): ${custom}`);
