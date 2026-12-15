#!/usr/bin/env -S npx tsx
// Usage: npx tsx tools/convert-ashveil.ts [--data ./data] [--dry-run] [--allow-errors] [--quiet]
//
// Reads data/ashveil_{species,moves,abilities}.json, merges them into the canonical
// species/moves/abilities/items/fields/typechart files (upsert by id, so re-running is safe),
// stubs anything referenced but undefined, then runs the startup validator over the result.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeAshveil, type Bundle } from "./ashveil-lib";
import { GameData, DATA_FILES, OPTIONAL_DATA_FILES } from "../src/core/data";

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(`--${n}`);
const opt = (n: string, d: string) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const dir = opt("data", "./data");
const read = (f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));
const readOpt = (f: string, d: unknown) => (existsSync(join(dir, f)) ? read(f) : d);

const bundle: Bundle = {
  species: read("species.json"), moves: read("moves.json"), abilities: read("abilities.json"),
  items: read("items.json"), fields: read("fields.json"), typechart: read("typechart.json"),
};
const ash = {
  species: readOpt("ashveil_species.json", []),
  moves: readOpt("ashveil_moves.json", {}),
  abilities: readOpt("ashveil_abilities.json", {}),
};

const { bundle: out, report } = mergeAshveil(bundle, ash);

// Validate exactly what the game will load.
const raw: Record<string, unknown> = {};
for (const n of DATA_FILES) raw[n] = n in out ? (out as any)[n] : read(`${n}.json`);
// optional files the game also loads, so cross-references to them validate
for (const n of OPTIONAL_DATA_FILES) if (existsSync(join(dir, `${n}.json`))) raw[n] = read(`${n}.json`);
let validation: string[] = [];
try { validation = new GameData(JSON.parse(JSON.stringify(raw)) as any).validate(); }
catch (e) { validation = [String((e as Error).message)]; }
const errors = [...report.errors, ...validation];

const log = (s: string) => { if (!flag("quiet")) console.log(s); };
const c = report.converted;
log(`Converted ${c.species} species + ${c.forms} forms, ${c.moves} moves, ${c.abilities} abilities, ${c.megaItems} new mega stones.`);
const byKind = new Map<string, string[]>();
for (const s of report.stubs) byKind.set(s.kind, [...(byKind.get(s.kind) ?? []), s.id]);
for (const [k, ids] of byKind) log(`Stubbed ${ids.length} ${k}(s): ${ids.join(", ")}`);
const totalStubs = [...out.abilities, ...out.moves, ...out.items, ...out.species].filter((x: any) => x.stub).length;
log(`Entries still marked "stub": true across species/moves/abilities/items: ${totalStubs}`);
report.warnings.forEach((w) => log(`warning: ${w}`));

if (errors.length) {
  console.error(`\n${errors.length} error(s):`);
  errors.forEach((e) => console.error("  - " + e));
  if (!flag("allow-errors")) { console.error("Nothing written."); process.exit(1); }
}
if (flag("dry-run")) { log("Dry run: nothing written."); process.exit(0); }
const write = (f: string, v: unknown) => writeFileSync(join(dir, f), JSON.stringify(v, null, 2) + "\n");
write("species.json", out.species);
write("moves.json", out.moves);
write("abilities.json", out.abilities);
write("items.json", out.items);
write("fields.json", out.fields);
write("typechart.json", out.typechart);
log(`Wrote canonical files to ${dir}. Validator: ${errors.length ? errors.length + " error(s)" : "0 errors"}.`);
