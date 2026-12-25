// Converts Showdown-style team exports ("pastes") into trainers.json entries.
// Names in the paste are resolved to ids through data/id-map.json first, then by
// matching the `name` field in the data files. Nothing here knows any real content.
import type { Gender, IdMapFile, NatureDef, Stats, TrainerDef, TrainerMon } from "../src/core/types";

export interface ParsedSet {
  nickname?: string;
  species: string;
  gender?: Gender;
  item?: string;
  ability?: string;
  level?: number;
  shiny?: boolean;
  nature?: string;
  evs: Partial<Stats>;
  ivs: Partial<Stats>;
  moves: string[];
}
export interface ParsedTeam { name?: string; format?: string; sets: ParsedSet[] }

/**
 * Splits a team title like "Folder/Warden Talia Roe - Ground Flying (Doubles)" into its parts.
 * The folder prefix and the " - ..." subtitle are dropped from the display name.
 */
export function parseTeamTitle(title: string): { name: string; subtitle?: string; doubles: boolean } {
  let t = title.trim();
  const doubles = /\(doubles\)/i.test(t);
  t = t.replace(/\s*\(doubles\)\s*/gi, " ").trim();
  const slash = t.lastIndexOf("/");
  if (slash >= 0) t = t.slice(slash + 1).trim();
  const dash = t.indexOf(" - ");
  const subtitle = dash >= 0 ? t.slice(dash + 3).trim() : undefined;
  if (dash >= 0) t = t.slice(0, dash).trim();
  return { name: t, subtitle, doubles };
}

const STAT_ALIASES: Record<string, keyof Stats> = {
  hp: "hp", atk: "atk", def: "def", spa: "spa", spd: "spd", spe: "spe",
  attack: "atk", defense: "def", "sp. atk": "spa", "sp. def": "spd", speed: "spe",
};

function parseSpread(text: string): Partial<Stats> {
  const out: Partial<Stats> = {};
  for (const part of text.split("/")) {
    const m = part.trim().match(/^(\d+)\s+(.+)$/);
    if (!m) continue;
    const key = STAT_ALIASES[m[2].trim().toLowerCase()];
    if (key) out[key] = Number(m[1]);
  }
  return out;
}

function parseHeader(line: string): Pick<ParsedSet, "nickname" | "species" | "gender" | "item"> {
  let left = line, item: string | undefined;
  const at = line.lastIndexOf(" @ ");
  if (at >= 0) { left = line.slice(0, at); item = line.slice(at + 3).trim(); }
  left = left.trim();
  let gender: Gender | undefined;
  const g = left.match(/\s\((M|F)\)$/);
  if (g) { gender = g[1] as Gender; left = left.slice(0, g.index).trim(); }
  const nick = left.match(/^(.*\S)\s+\(([^()]+)\)$/);
  if (nick) return { nickname: nick[1], species: nick[2].trim(), gender, item };
  return { species: left, gender, item };
}

/** Parses one paste. Multiple teams are separated by `=== [format] Name ===` headers. */
export function parsePaste(text: string): ParsedTeam[] {
  const teams: ParsedTeam[] = [];
  let team: ParsedTeam | null = null;
  let cur: ParsedSet | null = null;
  const flush = () => { if (cur && team) team.sets.push(cur); cur = null; };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    const hdr = line.match(/^===\s*(?:\[([^\]]*)\])?\s*(.*?)\s*===$/);
    if (hdr) { flush(); team = { format: hdr[1], name: hdr[2] || undefined, sets: [] }; teams.push(team); continue; }
    if (!line) { flush(); continue; }
    if (!team) { team = { sets: [] }; teams.push(team); }
    if (!cur) { cur = { ...parseHeader(line), evs: {}, ivs: {}, moves: [] }; continue; }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^Ability:\s*(.+)$/i))) cur.ability = m[1].trim();
    else if ((m = line.match(/^Level:\s*(\d+)/i))) cur.level = Number(m[1]);
    else if ((m = line.match(/^Shiny:\s*(yes|true)/i))) cur.shiny = true;
    else if ((m = line.match(/^EVs:\s*(.+)$/i))) cur.evs = parseSpread(m[1]);
    else if ((m = line.match(/^IVs:\s*(.+)$/i))) cur.ivs = parseSpread(m[1]);
    else if ((m = line.match(/^(\S+)\s+Nature$/i))) cur.nature = m[1];
    else if ((m = line.match(/^[-~]\s*(.+)$/))) cur.moves.push(m[1].trim());
    // Other lines (Tera Type, Happiness, Dynamax Level, ...) are ignored.
  }
  flush();
  return teams.filter((t) => t.sets.length > 0);
}

/** Name lists from the data files, used when id-map.json has no entry. */
export interface NameIndex {
  species: { id: string; name: string; baseSpecies?: string | null; requiredItem?: string; abilities?: string[]; hiddenAbility?: string | null }[];
  moves: { id: string; name: string }[];
  abilities: { id: string; name: string }[];
  items: { id: string; name: string; megaStone?: { baseForm: string; megaForm: string; others?: { baseForm: string; megaForm: string }[] } }[];
  natures: NatureDef[];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export class Resolver {
  errors: string[] = [];
  /** Things the importer changed or assumed, worth telling the user about. */
  notes: string[] = [];
  constructor(private idMap: IdMapFile, private index: NameIndex) {}

  /** Looks a name up without recording an error. */
  tryFind(kind: keyof IdMapFile & keyof NameIndex, name: string): string | null {
    const map = this.idMap[kind] ?? {};
    if (name in map) return String(map[name]);
    const n = norm(name);
    if (!n) return null;
    for (const [k, v] of Object.entries(map)) if (norm(k) === n) return String(v);
    const hit = (this.index[kind] as { id: string; name: string }[]).find((e) => norm(e.name) === n || norm(String(e.id)) === n);
    return hit ? String(hit.id) : null;
  }
  private find(kind: keyof IdMapFile & keyof NameIndex, name: string, ctx: string): string | null {
    const id = this.tryFind(kind, name);
    if (id === null) this.errors.push(`${ctx}: no ${kind} id for "${name}" (add it to data/id-map.json)`);
    return id;
  }
  speciesInfo(id: string) { return this.index.species.find((s) => s.id === id); }
  /** Who becomes `megaForm` with this stone. */
  holderOf(stone: string, megaForm: string): string | undefined {
    const ms = this.index.items.find((i) => i.id === stone)?.megaStone;
    return ms && [ms, ...(ms.others ?? [])].find((p) => p.megaForm === megaForm)?.baseForm;
  }
  species(n: string, ctx: string) { return this.find("species", n, ctx); }
  move(n: string, ctx: string) { return this.find("moves", n.replace(/\s*\[.*\]$/, ""), ctx); }
  ability(n: string, ctx: string) { return this.find("abilities", n, ctx); }
  item(n: string, ctx: string) { return this.find("items", n, ctx); }
  nature(n: string, ctx: string) { return this.find("natures", n, ctx); }
}

export interface ConvertOptions {
  id: string;
  name: string;
  format?: "singles" | "doubles";
  aiTier?: number;
  defaultLevel?: number;
  bossShields?: number;
  trainerClass?: string;
  /** Used when a set has no Ability line. */
  defaultAbility?: (speciesId: string) => string | undefined;
  defaultNature?: string;
}

export function convertTeam(team: ParsedTeam, r: Resolver, o: ConvertOptions): TrainerDef {
  const format = o.format ?? ((team.format && /doubles|vgc/i.test(team.format)) || /\(doubles\)/i.test(team.name ?? "") ? "doubles" : "singles");
  const party: TrainerMon[] = team.sets.map((s, i) => {
    const ctx = `${o.id} set ${i + 1} (${s.species})`;
    // "Label (Species)": a label that names a species or an id-map entry (e.g. a regional form)
    // wins over the species in brackets, and is not kept as a nickname.
    let nickname = s.nickname;
    let speciesId: string | null = null;
    if (nickname) {
      const label = nickname.replace(/\s*\([^()]*\)\s*/g, " ").trim();
      speciesId = r.tryFind("species", `${nickname} (${s.species})`) ?? r.tryFind("species", nickname) ?? r.tryFind("species", label);
      if (speciesId) nickname = undefined;
    }
    speciesId ??= r.species(s.species, ctx) ?? "";
    // "X-Mega @ X-ite": the creature starts as X and mega evolves in battle
    let info = r.speciesInfo(speciesId);
    let ability: string | null = null;
    if (info?.requiredItem && info.baseSpecies && s.item && r.tryFind("items", s.item) === info.requiredItem) {
      const megaAbilities = [...(info.abilities ?? []), ...(info.hiddenAbility ? [info.hiddenAbility] : [])];
      speciesId = r.holderOf(info.requiredItem, speciesId) ?? String(info.baseSpecies);
      info = r.speciesInfo(speciesId);
      const given = s.ability ? r.tryFind("abilities", s.ability) : null;
      const baseAbilities = [...(info?.abilities ?? []), ...(info?.hiddenAbility ? [info.hiddenAbility] : [])];
      if (given && megaAbilities.includes(given) && !baseAbilities.includes(given) && baseAbilities[0]) {
        r.notes.push(`${ctx}: ${s.ability} is the Mega form's ability; the base form starts with ${baseAbilities[0]} and gains it on mega evolving`);
        ability = baseAbilities[0];
      }
    }
    ability ??= s.ability ? r.ability(s.ability, ctx) : o.defaultAbility?.(speciesId) ?? null;
    if (!s.ability && !ability) r.errors.push(`${ctx}: no ability given and no default available`);
    const mon: TrainerMon = {
      speciesId,
      level: s.level ?? o.defaultLevel ?? 100,
      ability: ability ?? "",
      item: s.item ? r.item(s.item, ctx) : null,
      nature: s.nature ? r.nature(s.nature, ctx) ?? "" : o.defaultNature ?? "",
      evs: s.evs,
      ivs: s.ivs,
      moves: s.moves.map((m) => r.move(m, ctx)).filter((m): m is string => !!m),
    };
    // "Move [Type]" (e.g. a move whose type varies per creature) sets that move's type
    const moveTypes: Record<string, string> = {};
    s.moves.forEach((m, mi) => {
      const t = m.match(/\[([^\]]+)\]\s*$/);
      const id = mon.moves?.[mi];
      if (t && id) moveTypes[id] = t[1].trim();
    });
    if (Object.keys(moveTypes).length) mon.moveTypes = moveTypes;
    if (nickname) mon.nickname = nickname;
    if (s.gender) mon.gender = s.gender;
    if (s.shiny) mon.shiny = true;
    if ((mon.moves?.length ?? 0) > 4) r.errors.push(`${ctx}: more than 4 moves`);
    return mon;
  });
  const t: TrainerDef = { id: o.id, name: o.name, format, aiTier: o.aiTier ?? 1, party };
  if (o.trainerClass) t.class = o.trainerClass;
  if (o.bossShields && o.bossShields > 0) t.bossShields = { bars: o.bossShields, clearStatusOnBreak: true, slot: 0 };
  return t;
}

/** Inserts or replaces trainers by id, keeping file order stable. */
export function mergeTrainers(existing: TrainerDef[], incoming: TrainerDef[]): TrainerDef[] {
  const out = [...existing];
  for (const t of incoming) {
    const i = out.findIndex((e) => String(e.id) === t.id);
    if (i >= 0) out[i] = t; else out.push(t);
  }
  return out;
}

export const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
