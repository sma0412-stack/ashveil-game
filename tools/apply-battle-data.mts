/**
 * Merges the hand-written battle data into the generated data files:
 *   data/extra.json            -> moves.json, abilities.json, species.json (whole entries that no importer delivers)
 *   data/ability_hooks.json    -> hooks of abilities.json (clears "stub")
 *   data/standard_fields.json  -> fields.json (weather, terrains, hazards, pseudo, sideConditions; upsert by id)
 *   data/field_effects.json    -> fields.json (Rejuvenation-style fields and fieldCombos). Rules naming a
 *                                 move, ability or item not in the data yet are dropped with a warning,
 *                                 so the authored file can follow the wiki and fill in as data arrives.
 *   data/move_effects.json     -> moves.json (listed fields replace the move's own; clears "stub")
 *   data/z_effects.json        -> moves.json (what a Z-Crystal's power adds to status moves; Z-Move powers off the usual scale)
 *   data/species_effects.json  -> species.json (listed fields replace the species' own)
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

// whole entries first, so that everything below can build on them
const extra: Partial<Record<"moves" | "abilities" | "species", { id: string | number }[]>> = readOpt("extra.json") ?? {};
const withExtra = <T extends { id: string | number }>(kind: "moves" | "abilities" | "species"): T[] => {
  const list: T[] = read(`${kind}.json`);
  for (const e of (extra[kind] ?? []) as T[]) {
    const i = list.findIndex((x) => String(x.id) === String(e.id));
    if (i >= 0) list[i] = structuredClone(e); else list.push(structuredClone(e));
  }
  return list;
};
write("moves.json", withExtra("moves"));

// abilities
const abilities: { id: string; hooks: Record<string, unknown>; stub?: boolean }[] = withExtra("abilities");
for (const a of abilities) a.hooks ??= {};
const hooks: Record<string, Record<string, unknown>> = readOpt("ability_hooks.json") ?? {};
let nAb = 0;
for (const [id, h] of Object.entries(hooks)) {
  if (id.startsWith("_")) continue;
  const a = abilities.find((x) => x.id === id);
  if (!a) { warn.push(`ability_hooks.json: no ability "${id}" in abilities.json`); continue; }
  a.hooks = { ...h }; // the whole set, so a hook taken out of the hand-written file goes away here too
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
// Rejuvenation-style fields, written from the wiki (docs/reference/rejuvenation-fields)
const fe: { terrains?: Record<string, unknown>[]; fieldCombos?: Record<string, unknown>[] } | null = readOpt("field_effects.json");
if (fe) {
  const have = {
    move: new Set((read("moves.json") as { id: string }[]).map((m) => m.id)),
    ability: new Set(abilities.map((a) => a.id)),
    item: new Set((read("items.json") as { id: string }[]).map((i) => i.id)),
  };
  let dropped = 0;
  const note = (fid: string, what: string) => { dropped++; warn.push(`field_effects.json ${fid}: ${what}`); };
  type O = Record<string, unknown>;
  // trims a list of ids to known ones; false when a list that was given became empty (the rule can't match)
  const trim = (o: O, key: string, kind: keyof typeof have, fid: string, mustKeep: boolean): boolean => {
    const v = o[key];
    if (!Array.isArray(v)) return true;
    const kept = v.filter((id) => have[kind].has(id));
    for (const id of v) if (!have[kind].has(id)) note(fid, `unknown ${kind} ${id} in ${key}`);
    if (kept.length) { o[key] = kept; return true; }
    delete o[key];
    return !mustKeep;
  };
  const creatureOk = (c: unknown, fid: string): boolean => {
    if (!c || typeof c !== "object") return true;
    const o = c as O;
    return trim(o, "abilities", "ability", fid, true) && trim(o, "exemptAbilities", "ability", fid, false)
      && trim(o, "items", "item", fid, true) && trim(o, "exemptItems", "item", fid, false);
  };
  const filterOk = (r: O, fid: string): boolean =>
    trim(r, "moveIds", "move", fid, true) && trim(r, "exceptMoveIds", "move", fid, false)
    && creatureOk(r.user, fid) && creatureOk(r.target, fid) && creatureOk(r, fid) && creatureOk(r.creature, fid);
  const keys = (o: O, key: string, kind: keyof typeof have, fid: string) => {
    const m = o[key] as O | undefined;
    if (!m) return;
    for (const k of Object.keys(m)) if (!have[kind].has(k)) { note(fid, `unknown ${kind} ${k} in ${key}`); delete m[k]; }
  };
  const mods = (m: O | undefined, fid: string) => {
    if (!m) return;
    for (const k of ["powerMods", "subTypes", "failMoves", "movePatches", "transitions", "statMods", "statusImmunities", "endOfTurn", "onSwitchIn", "switchInChanges", "randomPower"]) {
      if (Array.isArray(m[k])) m[k] = (m[k] as O[]).filter((r) => filterOk(r, fid));
    }
    for (const r of [...((m.endOfTurn as O[]) ?? []), ...((m.onSwitchIn as O[]) ?? [])]) keys(r, "abilityMultipliers", "ability", fid);
    keys(m, "moveOverrides", "move", fid);
    keys(m, "abilityOverrides", "ability", fid);
    keys(m, "itemOverrides", "item", fid);
    if (typeof m.naturePower === "string" && !have.move.has(m.naturePower)) { note(fid, `unknown move ${m.naturePower} in naturePower`); delete m.naturePower; }
  };
  for (const t of fe.terrains ?? []) {
    const fid = String(t.id);
    mods(t, fid);
    mods(t.overlay as O | undefined, fid);
    for (const ph of (t.phases as O[] | undefined) ?? []) mods(ph, fid);
    fields.terrains ??= [];
    const i = fields.terrains.findIndex((x) => x.id === t.id);
    if (i >= 0) fields.terrains[i] = t as { id: string }; else fields.terrains.push(t as { id: string });
    nF++;
  }
  // transitions to fields that aren't written yet
  const known = new Set((fields.terrains ?? []).map((t) => t.id));
  const dropTo = (m: O | undefined, fid: string) => {
    if (!m) return;
    for (const k of ["transitions", "weatherTransitions", "switchInChanges"]) if (Array.isArray(m[k]))
      m[k] = (m[k] as O[]).filter((r) => r.to == null || known.has(r.to as string) || (note(fid, `transition to unknown field ${r.to}`), false));
  };
  for (const t of fe.terrains ?? []) {
    dropTo(t, String(t.id)); dropTo(t.overlay as O | undefined, String(t.id));
    for (const ph of (t.phases as O[] | undefined) ?? []) dropTo(ph, String(t.id));
  }
  const combos = (fe.fieldCombos ?? []).filter((c) => ((c.moves as string[]).every((id) => have.move.has(id)) && known.has(c.field as string))
    || (note("fieldCombos", `skipped ${(c.moves as string[]).join("+")}: a move or the field is missing`), false));
  (fields as unknown as O).fieldCombos = combos;
  console.log(`field_effects.json: ${fe.terrains?.length ?? 0} fields, ${combos.length} combos, ${dropped} references to data not imported yet.`);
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
// what a Z-Crystal does for each move
const zfx: { zEffects?: { effects: unknown[]; moves: string[] }[]; zPower?: Record<string, string[]> } = readOpt("z_effects.json") ?? {};
let nZ = 0;
for (const m of moves as (typeof moves[number] & { zEffects?: unknown; zPower?: unknown })[]) { delete m.zEffects; delete m.zPower; }
const zSet = (id: string, key: string, value: unknown) => {
  const m = moves.find((x) => x.id === id) as Record<string, unknown> | undefined;
  if (!m) { warn.push(`z_effects.json: no move "${id}" in moves.json`); return; }
  m[key] = value;
  nZ++;
};
for (const g of zfx.zEffects ?? []) for (const id of g.moves) zSet(id, "zEffects", g.effects);
for (const [p, ids] of Object.entries(zfx.zPower ?? {})) for (const id of ids) zSet(id, "zPower", Number(p));
// Moves the import flags "recharge" (the user must rest next turn) get the engine field.
for (const m of moves as { flags?: string[]; recharge?: boolean }[]) if (m.flags?.includes("recharge")) m.recharge = true;
write("moves.json", moves);

// species
const species: { id: string | number }[] = withExtra("species");
const speciesEffects: Record<string, Record<string, unknown>> = readOpt("species_effects.json") ?? {};
let nS = 0;
for (const [id, patch] of Object.entries(speciesEffects)) {
  if (id.startsWith("_")) continue;
  const s = species.find((x) => String(x.id) === id);
  if (!s) { warn.push(`species_effects.json: no species "${id}" in species.json`); continue; }
  Object.assign(s, patch);
  nS++;
}
write("species.json", species);

console.log(`Applied ${nAb} ability hook sets, ${nF} field entries, ${nM} move patches, ${nZ} Z-Crystal effects, ${nS} species patches.`);
for (const w of warn) console.warn("warning:", w);
const stubAbilities = abilities.filter((a) => a.stub).length;
console.log(`Abilities still without effects: ${stubAbilities} of ${abilities.length}.`);
