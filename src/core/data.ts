import type {
  AbilityDef, FieldsFile, ItemDef, MoveDef, NatureDef, ProgressionFile, SpeciesDef,
  TrainerDef, TypeChartFile, WorldFile, HazardDef, WeatherDef, TerrainDef, PseudoDef,
  SideConditionDef, MapDef, Id,
} from "./types";
import { formKeysOf, resolveFormKey, rootSpecies } from "./forms";

export const DATA_FILES = [
  "species", "moves", "abilities", "items", "fields", "trainers",
  "progression", "world", "typechart", "natures",
] as const;
export type DataFileName = (typeof DATA_FILES)[number];

/** Reads one JSON file by base name ("species" -> ./data/species.json). */
export type JsonReader = (name: DataFileName) => Promise<unknown>;

function indexById<T extends { id: Id | number }>(list: T[], file: string): Map<Id, T> {
  const m = new Map<Id, T>();
  for (const entry of list) {
    const id = String(entry.id);
    if (m.has(id)) throw new Error(`${file}.json: duplicate id "${id}"`);
    (entry as { id: Id }).id = id; // normalise numeric ids to strings
    m.set(id, entry);
  }
  return m;
}

function need<T>(m: Map<Id, T>, id: Id | number, what: string): T {
  const v = m.get(String(id));
  if (!v) throw new Error(`Unknown ${what} id "${id}"`);
  return v;
}

/** All game content, loaded at runtime. The engine only ever reads from here. */
export class GameData {
  species: Map<Id, SpeciesDef>;
  moves: Map<Id, MoveDef>;
  abilities: Map<Id, AbilityDef>;
  items: Map<Id, ItemDef>;
  natures: Map<Id, NatureDef>;
  trainers: Map<Id, TrainerDef>;
  weather: Map<Id, WeatherDef>;
  terrains: Map<Id, TerrainDef>;
  hazards: Map<Id, HazardDef>;
  pseudo: Map<Id, PseudoDef>;
  sideConditions: Map<Id, SideConditionDef>;
  maps: Map<Id, MapDef>;
  typechart: TypeChartFile;
  progression: ProgressionFile;
  world: WorldFile;

  constructor(raw: Record<DataFileName, any>) {
    this.species = indexById(raw.species as SpeciesDef[], "species");
    this.moves = indexById(raw.moves as MoveDef[], "moves");
    this.abilities = indexById(raw.abilities as AbilityDef[], "abilities");
    this.items = indexById(raw.items as ItemDef[], "items");
    this.natures = indexById(raw.natures as NatureDef[], "natures");
    this.trainers = indexById(raw.trainers as TrainerDef[], "trainers");
    const f = raw.fields as FieldsFile;
    this.weather = indexById(f.weather ?? [], "fields.weather");
    this.terrains = indexById(f.terrains ?? [], "fields.terrains");
    this.hazards = indexById(f.hazards ?? [], "fields.hazards");
    this.pseudo = indexById(f.pseudo ?? [], "fields.pseudo");
    this.sideConditions = indexById(f.sideConditions ?? [], "fields.sideConditions");
    this.typechart = raw.typechart as TypeChartFile;
    this.progression = raw.progression as ProgressionFile;
    this.world = raw.world as WorldFile;
    this.maps = indexById(this.world.maps, "world.maps");
    // normalise id references that may have been written as numbers
    for (const s of this.species.values()) {
      s.altForms = (s.altForms ?? []).map(String);
      s.abilities = s.abilities.map(String);
      s.learnset = (s.learnset ?? []).map((l) => ({ level: l.level, move: String(l.move) }));
      s.evolutions = (s.evolutions ?? []).map((e) => ({
        ...e, to: String(e.to),
        ...(e.item != null ? { item: String(e.item) } : {}),
        ...(e.onEvolveMove != null ? { onEvolveMove: String(e.onEvolveMove) } : {}),
      }));
      if (s.baseSpecies != null) s.baseSpecies = String(s.baseSpecies);
      if (s.hiddenAbility != null) s.hiddenAbility = String(s.hiddenAbility);
    }
    for (const t of this.trainers.values()) {
      for (const p of t.party) {
        p.speciesId = String(p.speciesId);
        p.moves = p.moves.map(String);
        p.ability = String(p.ability);
        if (p.item != null) p.item = String(p.item);
      }
    }
  }

  getSpecies(id: Id | number) { return need(this.species, id, "species"); }
  getMove(id: Id | number) { return need(this.moves, id, "move"); }
  getAbility(id: Id | number) { return need(this.abilities, id, "ability"); }
  getItem(id: Id | number) { return need(this.items, id, "item"); }
  getNature(id: Id | number) { return need(this.natures, id, "nature"); }
  getTrainer(id: Id | number) { return need(this.trainers, id, "trainer"); }
  getMap(id: Id | number) { return need(this.maps, id, "map"); }

  typeEffectiveness(atkType: string, defTypes: string[]): number {
    let m = 1;
    const row = this.typechart.chart[atkType] ?? {};
    for (const t of defTypes) m *= row[t] ?? 1;
    return m;
  }

  /** Cross-reference check: every id mentioned anywhere must exist. Returns a list of problems. */
  validate(): string[] {
    const errs: string[] = [];
    const chk = (cond: boolean, msg: string) => { if (!cond) errs.push(msg); };
    const types = new Set(this.typechart.types);
    for (const s of this.species.values()) {
      s.types.forEach((t) => chk(types.has(t), `species ${s.id}: unknown type ${t}`));
      s.abilities.forEach((a) => chk(this.abilities.has(a), `species ${s.id}: unknown ability ${a}`));
      s.learnset.forEach((l) => chk(this.moves.has(l.move), `species ${s.id}: unknown move ${l.move}`));
      s.altForms.forEach((f) => chk(this.species.has(f), `species ${s.id}: unknown altForm ${f}`));
      if (s.hiddenAbility) chk(this.abilities.has(s.hiddenAbility), `species ${s.id}: unknown hiddenAbility ${s.hiddenAbility}`);
      if (s.genderLock != null) chk(["M", "F", "N"].includes(s.genderLock), `species ${s.id}: bad genderLock ${s.genderLock}`);
      if (s.baseSpecies) chk(this.species.has(s.baseSpecies), `species ${s.id}: unknown baseSpecies ${s.baseSpecies}`);
      s.evolutions.forEach((e) => {
        const w = `species ${s.id} evolution -> ${e.to}`;
        chk(this.species.has(String(e.to)), `${w}: unknown target`);
        chk(["level", "level_gender", "happiness", "item", "flag"].includes(e.method), `${w}: unknown method ${e.method}`);
        if (e.method === "level" || e.method === "level_gender") chk(typeof e.level === "number", `${w}: needs level`);
        if (e.method === "level_gender") chk(e.gender === "M" || e.gender === "F", `${w}: needs gender M/F`);
        if (e.method === "happiness") chk(typeof e.happiness === "number", `${w}: needs happiness`);
        if (e.method === "item") chk(!!e.item && this.items.has(e.item), `${w}: unknown item ${e.item}`);
        if (e.method === "flag") chk(!!e.flag, `${w}: needs flag`);
        if (e.onEvolveMove) chk(this.moves.has(e.onEvolveMove), `${w}: unknown onEvolveMove ${e.onEvolveMove}`);
      });
      // every form key used by this species' abilities must resolve
      const root = rootSpecies(this.species, s.id);
      for (const ab of [...s.abilities, ...(s.hiddenAbility ? [s.hiddenAbility] : [])]) {
        const hooks = this.abilities.get(ab)?.hooks;
        if (!hooks) continue;
        for (const key of formKeysOf(hooks)) {
          chk(resolveFormKey(this.species, root, key) !== null, `species ${s.id}: ability ${ab} form "${key}" does not resolve`);
        }
      }
      for (const k of ["hp", "atk", "def", "spa", "spd", "spe"] as const)
        chk(typeof s.baseStats?.[k] === "number", `species ${s.id}: baseStats.${k} missing`);
    }
    const targets = ["normal", "any", "allAdjacentFoes", "allAdjacent", "self", "ally", "allySide", "foeSide", "field"];
    for (const m of this.moves.values()) {
      chk(types.has(m.type), `move ${m.id}: unknown type ${m.type}`);
      chk(targets.includes(m.target), `move ${m.id}: unknown target ${m.target}`);
      chk(["physical", "special", "status"].includes(m.category), `move ${m.id}: unknown category ${m.category}`);
      chk(Array.isArray(m.flags), `move ${m.id}: flags must be an array`);
      for (const e of m.onHitEffects ?? []) {
        if (e.type === "setHazard") chk(this.hazards.has(e.hazard), `move ${m.id}: unknown hazard ${e.hazard}`);
        if (e.type === "setWeather") chk(this.weather.has(e.weather), `move ${m.id}: unknown weather ${e.weather}`);
        if (e.type === "setTerrain") chk(this.terrains.has(e.terrain), `move ${m.id}: unknown terrain ${e.terrain}`);
        if (e.type === "setPseudo") chk(this.pseudo.has(e.pseudo), `move ${m.id}: unknown pseudo ${e.pseudo}`);
        if (e.type === "setSideCondition") chk(this.sideConditions.has(e.condition), `move ${m.id}: unknown side condition ${e.condition}`);
      }
    }
    for (const a of this.abilities.values()) {
      const h = a.hooks;
      if (h.onSwitchIn?.setWeather) chk(this.weather.has(h.onSwitchIn.setWeather), `ability ${a.id}: unknown weather`);
      if (h.onSwitchIn?.setPseudo) chk(this.pseudo.has(h.onSwitchIn.setPseudo), `ability ${a.id}: unknown pseudo field ${h.onSwitchIn.setPseudo}`);
      for (const t of [...(h.onImmunity?.types ?? []), ...(h.onRedirect?.types ?? []), ...(h.onTryHit ? [h.onTryHit.absorbType] : [])])
        chk(types.has(t), `ability ${a.id}: unknown type ${t}`);
      if (h.onSwitchIn?.setTerrain) chk(this.terrains.has(h.onSwitchIn.setTerrain), `ability ${a.id}: unknown terrain`);
    }
    for (const it of this.items.values()) {
      if (it.megaStone) {
        chk(this.species.has(String(it.megaStone.baseForm)), `item ${it.id}: unknown baseForm`);
        chk(this.species.has(String(it.megaStone.megaForm)), `item ${it.id}: unknown megaForm`);
      }
    }
    for (const t of this.trainers.values()) {
      chk(t.format !== "doubles" || t.party.length >= 2, `trainer ${t.id}: doubles needs 2+ creatures`);
      t.party.forEach((p, i) => {
        const where = `trainer ${t.id} slot ${i}`;
        chk(this.species.has(p.speciesId), `${where}: unknown species ${p.speciesId}`);
        chk(this.abilities.has(p.ability), `${where}: unknown ability ${p.ability}`);
        chk(this.natures.has(p.nature), `${where}: unknown nature ${p.nature}`);
        if (p.item) chk(this.items.has(p.item), `${where}: unknown item ${p.item}`);
        p.moves.forEach((m) => chk(this.moves.has(m), `${where}: unknown move ${m}`));
        chk(p.moves.length >= 1 && p.moves.length <= 4, `${where}: needs 1-4 moves`);
      });
    }
    for (const map of this.maps.values()) {
      const w = map.tiles[0]?.length ?? 0;
      map.tiles.forEach((row, y) => chk(row.length === w, `map ${map.id}: row ${y} width ${row.length} != ${w}`));
      for (const row of map.tiles) for (const ch of row) chk(ch in map.legend, `map ${map.id}: tile '${ch}' not in legend`);
      map.warps.forEach((wp) => chk(this.maps.has(String(wp.toMap)), `map ${map.id}: warp to unknown map ${wp.toMap}`));
      if (map.battleTerrain) chk(this.terrains.has(map.battleTerrain), `map ${map.id}: unknown battleTerrain ${map.battleTerrain}`);
      if (map.fastTravelNode) chk(!!map.tiles[map.fastTravelNode.y]?.[map.fastTravelNode.x], `map ${map.id}: fast travel node off-map`);
      map.npcs.forEach((n) => chk(!map.legend[map.tiles[n.y]?.[n.x]]?.solid, `map ${map.id}: npc ${n.id} placed on a solid/missing tile`));
      map.encounters?.table.forEach((e) => chk(this.species.has(String(e.speciesId)), `map ${map.id}: unknown encounter ${e.speciesId}`));
    }
    return errs;
  }
}

export async function loadGameData(read: JsonReader): Promise<GameData> {
  const entries = await Promise.all(DATA_FILES.map(async (n) => [n, await read(n)] as const));
  return new GameData(Object.fromEntries(entries) as Record<DataFileName, any>);
}

/** Browser reader: fetches ./data/{name}.json at runtime. */
export const fetchReader = (base = "./data"): JsonReader => async (name) => {
  const res = await fetch(`${base}/${name}.json`);
  if (!res.ok) throw new Error(`Failed to load ${base}/${name}.json (${res.status})`);
  return res.json();
};
