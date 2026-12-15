/**
 * Merges the hand-written battle data into the generated data files:
 *   data/ability_hooks.json    -> hooks of abilities.json (clears "stub")
 *   data/standard_fields.json  -> fields.json (weather, terrains, hazards, pseudo, sideConditions; upsert by id)
 *   data/move_effects.json     -> moves.json (listed fields replace the move's own; clears "stub")
 *
 *   npx tsx tools/apply-battle-data.mts
 *
 * Safe to re-run, and must be re-run after tools/fetch_1025_species.py regenerates the base data.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = join(process.cwd(), "data");
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const readOpt = (f: string) => (existsSync(join(dir, f)) ? read(f) : null);
const write = (f: string, v: unknown) => writeFileSync(join(dir, f), JSON.stringify(v, null, 2) + "\n");
const warn: string[] = [];

// abilities
const abilities: { id: string; hooks: Record<string, unknown>; stub?: boolean }[] = read("abilities.json");
const hooks: Record<string, Record<string, unknown>> = readOpt("ability_hooks.json") ?? {};
let nAb = 0;
for (const [id, h] of Object.entries(hooks)) {
  if (id.startsWith("_")) continue;
  const a = abilities.find((x) => x.id === id);
  if (!a) { warn.push(`ability_hooks.json: no ability "${id}" in abilities.json`); continue; }
  a.hooks = { ...a.hooks, ...h };
  // a marker like cantBeCopied alone doesn't give the ability an effect
  if (Object.keys(h).some((k) => k !== "cantBeCopied")) delete a.stub;
  nAb++;
}
write("abilities.json", abilities);

// fields
const fields: Record<string, { id: string }[]> = read("fields.json");
const std: Record<string, { id: string }[]> = readOpt("standard_fields.json") ?? {};
let nF = 0;
for (const [kind, list] of Object.entries(std)) {
  if (kind.startsWith("_")) continue;
  fields[kind] ??= [];
  for (const e of list) {
    const i = fields[kind].findIndex((x) => x.id === e.id);
    if (i >= 0) fields[kind][i] = e; else fields[kind].push(e);
    nF++;
  }
}
write("fields.json", fields);

// moves
const moves: { id: string; stub?: boolean }[] = read("moves.json");
const effects: Record<string, Record<string, unknown>> = readOpt("move_effects.json") ?? {};
let nM = 0;
for (const [id, patch] of Object.entries(effects)) {
  if (id.startsWith("_")) continue;
  const m = moves.find((x) => x.id === id);
  if (!m) { warn.push(`move_effects.json: no move "${id}" in moves.json`); continue; }
  Object.assign(m, patch);
  delete m.stub;
  nM++;
}
// Moves the import flags "recharge" (the user must rest next turn) get the engine field.
for (const m of moves as { flags?: string[]; recharge?: boolean }[]) if (m.flags?.includes("recharge")) m.recharge = true;
write("moves.json", moves);

console.log(`Applied ${nAb} ability hook sets, ${nF} field entries, ${nM} move patches.`);
for (const w of warn) console.warn("warning:", w);
const stubAbilities = abilities.filter((a) => a.stub).length;
console.log(`Abilities still without effects: ${stubAbilities} of ${abilities.length}.`);
