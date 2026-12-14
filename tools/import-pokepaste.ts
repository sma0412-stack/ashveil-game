#!/usr/bin/env -S npx tsx
// Usage:
//   npx tsx tools/import-pokepaste.ts <paste.txt> [options]
//
// Options:
//   --id <trainer-id>        Trainer id (default: slug of team name or file name). Ignored for multi-team files.
//   --name <display name>    Trainer name (default: team name or file name)
//   --class <trainer class>
//   --format singles|doubles (default: from "=== [format] ===" header, else singles)
//   --ai <0|1|2>             AI tier (default 1)
//   --level <n>              Level for sets without a Level line (default 100)
//   --shields <n>            Give slot 0 this many boss shield bars
//   --data <dir>             Data directory (default ./data)
//   --out <file>             Output file (default <data>/trainers.json, merged by id)
//   --dry-run                Print JSON instead of writing
//
// Team titles like "Folder/Warden Talia Roe - Ground Flying (Doubles)" become the name
// "Warden Talia Roe", id "warden-talia-roe", doubles format. "Label (Species)" sets whose label
// is a species name or an id-map key use that species (regional forms). "X-Mega @ X-ite" sets
// start as X and mega evolve in battle. "Move [Type]" records the move's type for that creature.
//   --allow-unmapped         Write even if some names could not be resolved
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { Resolver, convertTeam, mergeTrainers, parsePaste, parseTeamTitle, slugify, type NameIndex } from "./pokepaste-lib";
import type { IdMapFile, NatureDef, SpeciesDef, TrainerDef } from "../src/core/types";

function args(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const k = a.slice(2);
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) opt[k] = true; else { opt[k] = v; i++; }
    } else pos.push(a);
  }
  return { pos, opt };
}

const { pos, opt } = args(process.argv.slice(2));
if (!pos[0]) { console.error("usage: import-pokepaste <paste.txt> [--id x --name y --format singles|doubles --ai 2 --shields 3]"); process.exit(2); }

const dataDir = String(opt.data ?? "./data");
const readJson = <T>(f: string): T => JSON.parse(readFileSync(join(dataDir, f), "utf8"));
const idMap = readJson<IdMapFile>("id-map.json");
const species = readJson<SpeciesDef[]>("species.json");
const natures = readJson<NatureDef[]>("natures.json");
const index: NameIndex = {
  species: species.map((s) => ({
    id: String(s.id), name: s.name, baseSpecies: s.baseSpecies != null ? String(s.baseSpecies) : null,
    requiredItem: s.requiredItem, abilities: s.abilities.map(String), hiddenAbility: s.hiddenAbility ?? null,
  })),
  moves: readJson<{ id: string; name: string }[]>("moves.json"),
  abilities: readJson<{ id: string; name: string }[]>("abilities.json"),
  items: readJson<{ id: string; name: string }[]>("items.json"),
  natures,
};
const neutral = natures.find((n) => !n.plus && !n.minus)?.id ?? natures[0]?.id;

const text = readFileSync(pos[0], "utf8");
const teams = parsePaste(text);
if (!teams.length) { console.error("No sets found in paste."); process.exit(1); }

const resolver = new Resolver(idMap, index);
const fileBase = basename(pos[0]).replace(/\.[^.]+$/, "");
const trainers: TrainerDef[] = teams.map((team, i) => {
  const title = team.name ? parseTeamTitle(team.name).name : undefined;
  const name = teams.length === 1 && opt.name ? String(opt.name) : title ?? (opt.name ? `${opt.name} ${i + 1}` : fileBase);
  const id = teams.length === 1 && opt.id ? String(opt.id) : slugify(title ?? `${fileBase}-${i + 1}`);
  return convertTeam(team, resolver, {
    id, name,
    format: opt.format as "singles" | "doubles" | undefined,
    aiTier: opt.ai !== undefined ? Number(opt.ai) : undefined,
    defaultLevel: opt.level !== undefined ? Number(opt.level) : undefined,
    bossShields: opt.shields !== undefined ? Number(opt.shields) : undefined,
    trainerClass: opt.class ? String(opt.class) : undefined,
    defaultAbility: (sid) => species.find((s) => String(s.id) === sid)?.abilities[0],
    defaultNature: neutral,
  });
});

resolver.notes.forEach((n) => console.log("note: " + n));
if (resolver.errors.length) {
  console.error(`Unresolved names (${resolver.errors.length}):`);
  resolver.errors.forEach((e) => console.error("  - " + e));
  if (!opt["allow-unmapped"]) process.exit(1);
}

if (opt["dry-run"]) { console.log(JSON.stringify(trainers, null, 2)); process.exit(0); }
const outFile = String(opt.out ?? join(dataDir, "trainers.json"));
let existing: TrainerDef[] = [];
try { existing = JSON.parse(readFileSync(outFile, "utf8")); } catch { /* new file */ }
writeFileSync(outFile, JSON.stringify(mergeTrainers(existing, trainers), null, 2) + "\n");
console.log(`Wrote ${trainers.length} trainer(s) to ${outFile}: ${trainers.map((t) => t.id).join(", ")}`);
