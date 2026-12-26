import type {
  AbilityDef, AbilityHooks, FieldsFile, ItemDef, MoveDef, NatureDef, ProgressionFile, SpeciesDef,
  TrainerDef, TypeChartFile, WorldFile, QuestDef, QuestsFile, HazardDef, WeatherDef, TerrainDef, PseudoDef,
  SideConditionDef, VolatileDef, MapDef, Id, BossDef, BossEffect, BossesFile, TrainerMon,
} from "./types";
import { formKeysOf, resolveFormKey, rootSpecies } from "./forms";

export const DATA_FILES = [
  "species", "moves", "abilities", "items", "fields", "trainers",
  "progression", "world", "typechart", "natures",
] as const;
/** Files that may be absent; a missing one loads as empty. */
export const OPTIONAL_DATA_FILES = ["bosses", "quests"] as const;
export type DataFileName = (typeof DATA_FILES)[number] | (typeof OPTIONAL_DATA_FILES)[number];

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

const isTier = (n: number) => Number.isInteger(n) && n >= 0 && n <= 3;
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
  bosses: Map<Id, BossDef>;
  /** Main and side quests, in the order the log lists them (quests.json; optional). */
  quests: QuestDef[];
  weather: Map<Id, WeatherDef>;
  terrains: Map<Id, TerrainDef>;
  hazards: Map<Id, HazardDef>;
  pseudo: Map<Id, PseudoDef>;
  sideConditions: Map<Id, SideConditionDef>;
  volatiles: Map<Id, VolatileDef>;
  /** Pairs of moves that create a field once both have been used (fields.json "fieldCombos"). */
  fieldCombos: NonNullable<FieldsFile["fieldCombos"]>;
  weatherSwapFields: NonNullable<FieldsFile["weatherSwapFields"]>;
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
    this.bosses = indexById(((raw.bosses as BossesFile | undefined)?.bosses ?? []), "bosses");
    this.quests = [...indexById(((raw.quests as QuestsFile | undefined)?.quests ?? []), "quests").values()];
    const f = raw.fields as FieldsFile;
    this.weather = indexById(f.weather ?? [], "fields.weather");
    this.terrains = indexById(f.terrains ?? [], "fields.terrains");
    this.hazards = indexById(f.hazards ?? [], "fields.hazards");
    this.pseudo = indexById(f.pseudo ?? [], "fields.pseudo");
    this.sideConditions = indexById(f.sideConditions ?? [], "fields.sideConditions");
    this.volatiles = indexById(f.volatiles ?? [], "fields.volatiles");
    this.fieldCombos = f.fieldCombos ?? [];
    this.weatherSwapFields = f.weatherSwapFields ?? [];
    this.typechart = raw.typechart as TypeChartFile;
    this.progression = raw.progression as ProgressionFile;
    this.world = raw.world as WorldFile;
    this.maps = indexById(this.world.maps, "world.maps");
    const bare = [...this.species.values()].filter((s) => !s.learnset && s.baseSpecies != null);
    // normalise id references that may have been written as numbers
    for (const s of this.species.values()) {
      s.altForms = (s.altForms ?? []).map(String);
      s.abilities = s.abilities.map(String);
      s.learnset = (s.learnset ?? []).map((l) => ({ level: l.level, move: String(l.move) }));
      if (s.teachable) for (const k of ["machine", "egg", "tutor"] as const) if (s.teachable[k]) s.teachable[k] = s.teachable[k]!.map(String);
      s.evolutions = (s.evolutions ?? []).map((e) => ({
        ...e, to: String(e.to),
        ...(e.item != null ? { item: String(e.item) } : {}),
        ...(e.onEvolveMove != null ? { onEvolveMove: String(e.onEvolveMove) } : {}),
      }));
      if (s.baseSpecies != null) s.baseSpecies = String(s.baseSpecies);
      if (s.hiddenAbility != null) s.hiddenAbility = String(s.hiddenAbility);
    }
    // a form that says nothing about its learnset has its base species'; that one's comes first if it is such a form too
    for (let i = 0; i < 3; i++) for (const s of bare) s.learnset = this.species.get(s.baseSpecies!)?.learnset ?? [];
    const normMon = (p: TrainerMon) => {
      p.speciesId = String(p.speciesId);
      if (p.moves) p.moves = p.moves.map(String);
      if (p.ability != null) p.ability = String(p.ability);
      if (p.item != null) p.item = String(p.item);
    };
    const normBoss = (b: BossDef) => {
      b.id = String(b.id);
      if (b.mon) normMon(b.mon);
      b.helpers?.mons.forEach(normMon);
      if (b.immunities?.moves) b.immunities.moves = b.immunities.moves.map(String);
      for (const e of [b.onEntry, ...Object.values(b.onBreak ?? {})]) {
        if (!e) continue;
        if (e.moves) e.moves = e.moves.map(String);
        if (e.item != null) e.item = String(e.item);
        if (e.ability != null) e.ability = String(e.ability);
        if (e.form != null) e.form = String(e.form);
      }
    };
    for (const b of this.bosses.values()) normBoss(b);
    for (const t of this.trainers.values()) {
      for (const p of t.party) {
        normMon(p);
        if (p.boss != null && typeof p.boss !== "string") normBoss(p.boss);
        else if (p.boss != null) p.boss = String(p.boss);
      }
      // legacy shorthand -> a BossDef on the named slot
      const ls = t.bossShields;
      const slot = t.party[ls?.slot ?? 0];
      if (ls && slot && slot.boss == null) {
        const each: BossEffect = {};
        if (ls.clearStatusOnBreak) { each.cureStatus = true; each.clearVolatiles = true; }
        if (ls.onBreakStats) each.bossStats = ls.onBreakStats;
        slot.boss = { id: `${t.id}#boss`, shields: ls.bars, onBreak: { "*": each } };
      }
    }
  }

  /** Boss definition attached to a trainer party slot, if any. */
  bossFor(p: TrainerMon | undefined): BossDef | null {
    if (!p?.boss) return null;
    return typeof p.boss === "string" ? this.bosses.get(p.boss) ?? null : p.boss;
  }
  getBoss(id: Id | number) { return need(this.bosses, id, "boss"); }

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
  private validateBoss(b: BossDef, where: string, speciesId: Id | undefined, chk: (c: boolean, m: string) => void) {
    chk(Number.isInteger(b.shields) && b.shields >= 0, `${where}: shields must be a whole number >= 0`);
    chk(isTier(b.aiTier ?? 1), `${where}: aiTier must be 0 to 3`);
    (b.immunities?.moves ?? []).forEach((m) => chk(this.moves.has(m), `${where}: unknown immune move ${m}`));
    const effects: [string, BossEffect][] = Object.entries(b.onBreak ?? {}).map(([k, e]) => [`${where} onBreak[${k}]`, e]);
    if (b.onEntry) effects.push([`${where} onEntry`, b.onEntry]);
    for (const k of Object.keys(b.onBreak ?? {})) {
      chk(k === "*" || (/^\d+$/.test(k) && Number(k) >= 1 && Number(k) <= b.shields), `${where}: onBreak key "${k}" must be "*" or 1-${b.shields}`);
    }
    const h = b.helpers;
    if (h) {
      chk(h.mons.length > 0, `${where}: helpers without a creature`);
      h.mons.forEach((m, i) => this.validateMon(m, `${where} helper ${i}`, chk));
      chk(typeof h.from !== "number" || (h.from >= 0 && h.from < b.shields), `${where}: helpers come from ${h.from} shields on, and it has ${b.shields}`);
      chk(h.every === undefined || h.every >= 1, `${where}: helpers every ${h.every} turns`);
    }
    const root = speciesId && this.species.has(speciesId) ? rootSpecies(this.species, speciesId) : undefined;
    for (const [w, e] of effects) {
      const t = e.threshold ?? 0;
      chk(t >= 0 && t < 100, `${w}: threshold must be 0 to under 1 (or a percentage under 100)`);
      if (e.terrain) chk(this.terrains.has(e.terrain), `${w}: unknown terrain ${e.terrain}`);
      if (e.weather) chk(this.weather.has(e.weather), `${w}: unknown weather ${e.weather}`);
      if (e.pseudo) chk(this.pseudo.has(e.pseudo), `${w}: unknown pseudo field ${e.pseudo}`);
      if (e.ability) chk(this.abilities.has(e.ability), `${w}: unknown ability ${e.ability}`);
      if (e.item) chk(this.items.has(e.item), `${w}: unknown item ${e.item}`);
      (e.moves ?? []).forEach((m) => chk(this.moves.has(m), `${w}: unknown move ${m}`));
      if (e.moves) chk(e.moves.length >= 1 && e.moves.length <= 4, `${w}: moves needs 1-4 entries`);
      (e.types ?? []).forEach((ty) => chk(ty in this.typechart.chart, `${w}: unknown type ${ty}`));
      for (const sc of [...(e.foeSide ?? []), ...(e.bossSide ?? [])]) {
        chk(this.hazards.has(sc.id) || this.sideConditions.has(sc.id), `${w}: ${sc.id} is not a hazard or side condition`);
      }
      if (e.form && root) chk(resolveFormKey(this.species, root, e.form) !== null, `${w}: form "${e.form}" not found for ${root}`);
    }
  }

  /** Checks one trainer/boss creature. Omitted moves, ability and nature fall back to defaults. */
  private validateMon(p: TrainerMon, where: string, chk: (c: boolean, m: string) => void) {
    chk(this.species.has(p.speciesId), `${where}: unknown species ${p.speciesId}`);
    if (p.ability != null) chk(this.abilities.has(p.ability), `${where}: unknown ability ${p.ability}`);
    if (p.nature != null) chk(this.natures.has(p.nature), `${where}: unknown nature ${p.nature}`);
    if (p.item) chk(this.items.has(p.item), `${where}: unknown item ${p.item}`);
    if (p.moves) {
      p.moves.forEach((m) => chk(this.moves.has(m), `${where}: unknown move ${m}`));
      chk(p.moves.length >= 1 && p.moves.length <= 4, `${where}: needs 1-4 moves`);
    } else if (this.species.has(p.speciesId)) {
      chk(this.hasMovesAt(p.speciesId, p.level), `${where}: no moves given and none learnable by level ${p.level}`);
    }
  }
  /** True if the species learns at least one known move by level-up at or below `level`. */
  hasMovesAt(speciesId: Id, level: number): boolean {
    return !!this.species.get(speciesId)?.learnset.some((l) => l.level <= level && this.moves.has(l.move));
  }

  /**
   * Moves the species can be taught outside levelling (TM/HM, egg and tutor moves), with how. Forms and
   * custom entries without their own list use their base species' (baseSpecies, then baseDexId).
   */
  teachableMoves(speciesId: Id): { move: Id; method: "machine" | "egg" | "tutor" }[] {
    let s = this.species.get(speciesId);
    if (s && !s.teachable) s = this.species.get(s.baseSpecies ?? "") ?? this.species.get(String(s.baseDexId ?? ""));
    const t = s?.teachable;
    if (!t) return [];
    return (["machine", "egg", "tutor"] as const).flatMap((method) => (t[method] ?? []).map((move) => ({ move, method })));
  }
  /** Every move the species can legally know: its level-up moves up to `level`, then the teachable ones. */
  legalMoves(speciesId: Id, level = 100): Id[] {
    const out = new Set<Id>();
    for (const l of this.species.get(speciesId)?.learnset ?? []) if (l.level <= level) out.add(l.move);
    for (const t of this.teachableMoves(speciesId)) out.add(t.move);
    return [...out].filter((m) => this.moves.has(m));
  }

  /** Checks every id a script names (trainers, bosses, items, species, maps, chapters, factions, nodes). */
  private validateScript(cmds: import("./types").ScriptCmd[], where: string, chk: (c: boolean, m: string) => void) {
    const nodes = new Set<string>([
      ...(this.progression.waystones?.nodes.map((n) => n.id) ?? []),
      ...[...this.maps.values()].flatMap((m) => (m.fastTravelNode ? [m.fastTravelNode.id] : [])),
    ]);
    const factions = this.progression.factions;
    for (const c of cmds) {
      switch (c.cmd) {
        case "battle": for (const t of [c.trainer, c.second, c.partner]) chk(t == null || this.trainers.has(String(t)), `${where}: unknown trainer ${t}`); break;
        case "bossBattle":
          chk(this.bosses.has(String(c.boss)), `${where}: unknown boss ${c.boss}`);
          chk(c.partner == null || this.trainers.has(String(c.partner)), `${where}: unknown trainer ${c.partner}`);
          break;
        case "partner": chk(c.trainer === null || this.trainers.has(String(c.trainer)), `${where}: unknown trainer ${c.trainer}`); break;
        case "giveItem": chk(this.items.has(String(c.item)), `${where}: unknown item ${c.item}`); break;
        case "giveCreature":
          chk(this.species.has(String(c.speciesId)), `${where}: unknown species ${c.speciesId}`);
          if (c.moves) {
            c.moves.forEach((m) => chk(this.moves.has(m), `${where}: unknown move ${m}`));
            chk(c.moves.length >= 1 && c.moves.length <= 4, `${where}: giveCreature needs 1-4 moves`);
          } else if (this.species.has(String(c.speciesId))) chk(this.hasMovesAt(String(c.speciesId), c.level), `${where}: ${c.speciesId} knows no moves at level ${c.level}`);
          if (c.item) chk(this.items.has(String(c.item)), `${where}: unknown item ${c.item}`);
          break;
        case "warp": {
          const m = this.maps.get(String(c.map));
          chk(!!m, `${where}: warp to unknown map ${c.map}`);
          if (m) chk(!!m.legend[m.tiles[c.y]?.[c.x]] && !m.legend[m.tiles[c.y][c.x]].solid, `${where}: warp lands on a solid/missing tile of ${c.map}`);
          break;
        }
        case "shop": chk(!!this.progression.shops?.[c.shop], `${where}: unknown shop ${c.shop}`); break;
        case "service": chk(["remember", "catchUp", "train"].includes(c.service), `${where}: unknown service ${c.service}`); break;
        case "effect": chk(["shake", "flash", "dark", "light"].includes(c.effect), `${where}: unknown effect ${c.effect}`); break;
        case "sheet": chk(this.trainers.has(String(c.trainer)), `${where}: unknown trainer ${c.trainer}`); break;
        case "setChapter": chk(this.progression.chapters.some((ch) => ch.id === c.chapter), `${where}: unknown chapter ${c.chapter}`); break;
        case "addRep": if (factions) chk(factions.some((f) => f.id === c.faction), `${where}: unknown faction ${c.faction}`); break;
        case "unlockFastTravel": chk(nodes.has(c.node), `${where}: unknown fast travel node ${c.node}`); break;
        case "choice": c.options.forEach((o, i) => this.validateScript(o.then, `${where} option ${i}`, chk)); break;
        case "if": this.validateScript(c.then, `${where} then`, chk); if (c.else) this.validateScript(c.else, `${where} else`, chk); break;
      }
    }
  }

  validate(): string[] {
    const errs: string[] = [];
    const chk = (cond: boolean, msg: string) => { if (!cond) errs.push(msg); };
    const places = (list: string[] | undefined, where: string) => { for (const p of list ?? []) chk(["dark", "water", "fishing"].includes(p), `${where}: unknown kind of place ${p}`); };
    const types = new Set(this.typechart.types), dark = this.typechart.shadow;
    if (dark) {
      types.add(dark.type);
      dark.resistedBy.forEach((t) => chk(types.has(t), `typechart: shadow.resistedBy names unknown type ${t}`));
      if (dark.mode) chk(!!this.volatiles.get(dark.mode)?.hyper, `typechart: shadow.mode ${dark.mode} is no volatile with hyper rules`);
    }
    for (const f of this.terrains.values()) {
      const w = `field ${f.id}`;
      const typeList = (ts: string[] | undefined, what: string) => ts?.forEach((t) => chk(types.has(t), `${w}: unknown type ${t} in ${what}`));
      const mods = (m: import("./types").FieldModifiers, where: string) => {
        Object.keys(m.typeMultipliers ?? {}).forEach((t) => chk(types.has(t), `${w}${where}: unknown type ${t} in typeMultipliers`));
        m.statModifiers?.forEach((sm) => typeList(sm.types, "statModifiers"));
        m.endOfTurn?.forEach((r) => rule(r, `${where} endOfTurn`));
        m.moveTransforms?.forEach((tr) => { typeList([tr.toType], "moveTransforms"); if (tr.fromType) typeList([tr.fromType], "moveTransforms"); });
        // the field effect system: every id a rule names must exist
        const filt = (x: import("./types").FieldFilter, what: string) => {
          x.moveIds?.forEach((id) => chk(this.moves.has(id), `${w}${where}: unknown move ${id} in ${what}`));
          x.exceptMoveIds?.forEach((id) => chk(this.moves.has(id), `${w}${where}: unknown move ${id} in ${what}`));
          typeList(x.types, what);
          typeList(x.notTypes, what);
        };
        m.powerMods?.forEach((x) => filt(x, "powerMods"));
        m.subTypes?.forEach((x) => { filt(x, "subTypes"); if (x.type !== "cycle" && x.type !== "random") typeList([x.type], "subTypes"); if (x.randomFrom) typeList(x.randomFrom, "subTypes"); });
        typeList(m.cycleTypes, "cycleTypes");
        m.failMoves?.forEach((x) => filt(x, "failMoves"));
        m.movePatches?.forEach((x) => filt(x, "movePatches"));
        m.cycleSteps?.forEach((x) => filt(x, "cycleSteps"));
        Object.keys(m.hazardMultipliers ?? {}).forEach((id) => chk(this.hazards.has(id), `${w}${where}: unknown hazard ${id} in hazardMultipliers`));
        m.roles?.forEach((r) => r.match.forEach((x) => {
          x.abilities?.forEach((id) => chk(this.abilities.has(id), `${w}${where}: role ${r.id} names unknown ability ${id}`));
          x.items?.forEach((id) => chk(this.items.has(id), `${w}${where}: role ${r.id} names unknown item ${id}`));
        }));
        m.randomPower?.forEach((x) => { filt(x, "randomPower"); x.rollUp?.abilities.forEach((id) => chk(this.abilities.has(id), `${w}${where}: unknown ability ${id} in randomPower`)); });
        m.switchInChanges?.forEach((x) => { if (x.to != null) chk(this.terrains.has(x.to), `${w}${where}: switch-in change to unknown field ${x.to}`); for (const r of [x.rule ?? []].flat()) rule(r, `${where} switch-in change`); });
        m.transitions?.forEach((x) => { filt(x, "transitions"); if (x.to != null) chk(this.terrains.has(x.to), `${w}${where}: transition to unknown field ${x.to}`); for (const r of [x.rule ?? []].flat()) rule(r, `${where} transition`); });
        m.weatherTransitions?.forEach((x) => {
          x.weather.forEach((id) => chk(this.weather.has(id), `${w}${where}: unknown weather ${id} in weatherTransitions`));
          if (x.to != null) chk(this.terrains.has(x.to), `${w}${where}: weather transition to unknown field ${x.to}`);
          for (const r of [x.rule ?? []].flat()) rule(r, `${where} weather transition`);
        });
        m.pseudoTransitions?.forEach((x) => {
          x.pseudo.forEach((id) => chk(this.pseudo.has(id), `${w}${where}: unknown pseudo ${id} in pseudoTransitions`));
          if (x.to != null) chk(this.terrains.has(x.to), `${w}${where}: pseudo transition to unknown field ${x.to}`);
          for (const r of [x.rule ?? []].flat()) rule(r, `${where} pseudo transition`);
        });
        Object.keys(m.moveOverrides ?? {}).forEach((id) => chk(this.moves.has(id), `${w}${where}: unknown move ${id} in moveOverrides`));
        Object.keys(m.abilityOverrides ?? {}).forEach((id) => chk(this.abilities.has(id), `${w}${where}: unknown ability ${id} in abilityOverrides`));
        Object.keys(m.itemOverrides ?? {}).forEach((id) => chk(this.items.has(id), `${w}${where}: unknown item ${id} in itemOverrides`));
        places(m.places, `${w}${where}`);
        m.pseudo?.forEach((id) => chk(this.pseudo.has(id), `${w}${where}: unknown pseudo ${id}`));
        Object.keys(m.weatherTurns ?? {}).forEach((id) => chk(this.weather.has(id), `${w}${where}: unknown weather ${id} in weatherTurns`));
        m.onSwitchIn?.forEach((r) => rule(r, `${where} onSwitchIn`));
        Object.entries(m.typeChart ?? {}).forEach(([a, row]) => { typeList([a, ...Object.keys(row)], "typeChart"); });
        if (m.naturalType && m.naturalType !== "cycle" && m.naturalType !== "???") typeList([m.naturalType], "naturalType");
        if (Array.isArray(m.blocksWeather)) m.blocksWeather.forEach((id) => chk(this.weather.has(id), `${w}${where}: unknown weather ${id} in blocksWeather`));
        m.endsWeather?.forEach((id) => chk(this.weather.has(id), `${w}${where}: unknown weather ${id} in endsWeather`));
        m.blocksOverlays?.forEach((id) => chk(this.terrains.has(id), `${w}${where}: unknown field ${id} in blocksOverlays`));
        if (m.naturePower) chk(this.moves.has(m.naturePower), `${w}${where}: unknown naturePower move ${m.naturePower}`);
      };
      const rule = (r: import("./types").FieldRule, where: string) => {
        for (const k of ["onlyTypes", "exemptTypes", "healTypes"] as const) typeList(r[k], `${where} ${k}`);
        r.weather?.forEach((id) => chk(this.weather.has(id), `${w}${where}: unknown weather ${id}`));
        if (r.status) chk(["brn", "par", "psn", "tox", "slp", "frz", "ptr"].includes(r.status), `${w}${where}: unknown status ${r.status}`);
      };
      mods(f, "");
      if (f.overlay) mods(f.overlay, " overlay");
      const phaseIds = new Set<string>();
      f.phases?.forEach((ph) => {
        chk(ph.turns === undefined || ph.turns > 0, `${w}: phase ${ph.id} must last at least 1 turn`);
        chk(!phaseIds.has(ph.id), `${w}: duplicate phase ${ph.id}`);
        phaseIds.add(ph.id);
        mods(ph, ` phase ${ph.id}`);
      });
      f.events?.forEach((ev) => {
        chk(ev.every > 0, `${w}: event ${ev.id} needs every >= 1`);
        if (ev.phase) chk(phaseIds.has(ev.phase), `${w}: event ${ev.id} names unknown phase ${ev.phase}`);
        rule(ev, ` event ${ev.id}`);
      });
    }
    this.fieldCombos.forEach((c, i) => {
      c.moves.forEach((id) => chk(this.moves.has(id), `fieldCombos[${i}]: unknown move ${id}`));
      for (const id of [c.field, ...(c.notOver ?? [])]) chk(this.terrains.has(id), `fieldCombos[${i}]: unknown field ${id}`);
    });
    this.weatherSwapFields.forEach((c, i) => {
      chk(this.terrains.has(c.field), `weatherSwapFields[${i}]: unknown field ${c.field}`);
      c.between.flat().forEach((w) => chk(this.weather.has(w), `weatherSwapFields[${i}]: unknown weather ${w}`));
    });
    {
      const pr = this.progression;
      const seen = new Set<number>();
      let lastCap = 0;
      for (const ch of pr.chapters) {
        chk(!seen.has(ch.id), `chapter ${ch.id}: duplicate id`);
        seen.add(ch.id);
        if (ch.levelCap !== null) {
          chk(ch.levelCap >= lastCap, `chapter ${ch.id}: level cap ${ch.levelCap} is below an earlier chapter's ${lastCap}`);
          lastCap = Math.max(lastCap, ch.levelCap);
        }
        if (ch.confluenceField) chk(this.terrains.has(ch.confluenceField), `chapter ${ch.id}: unknown confluenceField ${ch.confluenceField}`);
      }
      for (const share of [pr.lossFee, pr.wildHiddenAbility]) chk(share === undefined || (share >= 0 && share <= 1), "progression: lossFee and wildHiddenAbility go from 0 to 1");
      if (pr.wildItem) chk(this.items.has(pr.wildItem.item) && pr.wildItem.chance >= 0 && pr.wildItem.chance <= 1, "progression: wildItem needs a known item and a chance from 0 to 1");
      const facIds = new Set((pr.factions ?? []).map((f) => f.id));
      for (const f of pr.factions ?? []) {
        chk(f.min <= 0 && 0 <= f.max, `faction ${f.id}: range must include 0`);
        f.tiers.forEach((t, i) => i > 0 && chk(t.min > f.tiers[i - 1].min, `faction ${f.id}: tiers must ascend by min`));
        if (f.opposes) chk(facIds.has(f.opposes.faction) && f.opposes.faction !== f.id, `faction ${f.id}: bad opposes ${f.opposes.faction}`);
      }
      const ws = pr.waystones;
      if (ws) {
        ws.lineSpecies.forEach((sp) => chk(this.species.has(String(sp)), `waystones: unknown lineSpecies ${sp}`));
        const ids = new Set<string>();
        ws.nodes.forEach((n) => { chk(!ids.has(n.id), `waystones: duplicate node ${n.id}`); ids.add(n.id); });
      }
    }
    for (const s of this.species.values()) {
      s.types.forEach((t) => chk(types.has(t), `species ${s.id}: unknown type ${t}`));
      s.abilities.forEach((a) => chk(this.abilities.has(a), `species ${s.id}: unknown ability ${a}`));
      s.learnset.forEach((l) => chk(this.moves.has(l.move), `species ${s.id}: unknown move ${l.move}`));
      for (const k of ["machine", "egg", "tutor"] as const) s.teachable?.[k]?.forEach((m) => chk(this.moves.has(m), `species ${s.id}: unknown ${k} move ${m}`));
      s.altForms.forEach((f) => chk(this.species.has(f), `species ${s.id}: unknown altForm ${f}`));
      if (s.hiddenAbility) chk(this.abilities.has(s.hiddenAbility), `species ${s.id}: unknown hiddenAbility ${s.hiddenAbility}`);
      if (s.genderLock != null) chk(["M", "F", "N"].includes(s.genderLock), `species ${s.id}: bad genderLock ${s.genderLock}`);
      if (s.baseSpecies) chk(this.species.has(s.baseSpecies), `species ${s.id}: unknown baseSpecies ${s.baseSpecies}`);
      if (s.undoneBy) chk(this.species.has(s.undoneBy.form), `species ${s.id}: unknown form ${s.undoneBy.form}`);
      if (s.requiredMove) chk(this.moves.has(s.requiredMove), `species ${s.id}: unknown requiredMove ${s.requiredMove}`);
      s.evolutions.forEach((e) => {
        const w = `species ${s.id} evolution -> ${e.to}`;
        chk(this.species.has(String(e.to)), `${w}: unknown target`);
        chk(["level", "level_gender", "happiness", "item", "flag"].includes(e.method), `${w}: unknown method ${e.method}`);
        if (e.knows) chk(this.moves.has(e.knows), `${w}: unknown move ${e.knows}`);
        for (const n of e.natures ?? []) chk(this.natures.has(n), `${w}: unknown nature ${n}`);
        if (e.method === "level" || e.method === "level_gender") chk(typeof e.level === "number", `${w}: needs level`);
        if (e.gender || e.method === "level_gender") chk(e.gender === "M" || e.gender === "F", `${w}: needs gender M/F`);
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
      if (s.caughtWith) chk(!!this.items.get(s.caughtWith)?.capture, `species ${s.id}: caughtWith ${s.caughtWith} is no ball`);
      if (s.tera?.type) chk(s.tera.type === "Stellar" || types.has(s.tera.type), `species ${s.id}: tera.type ${s.tera.type} unknown`);
      if (s.tera?.ability) chk(this.abilities.has(s.tera.ability), `species ${s.id}: tera.ability ${s.tera.ability} unknown`);
      if (s.tera?.form) chk(resolveFormKey(this.species, root, s.tera.form) !== null, `species ${s.id}: tera.form "${s.tera.form}" does not resolve`);
      for (const k of ["hp", "atk", "def", "spa", "spd", "spe"] as const)
        chk(typeof s.baseStats?.[k] === "number", `species ${s.id}: baseStats.${k} missing`);
    }
    const targets = ["normal", "any", "foe", "randomFoe", "allAdjacentFoes", "allAdjacent", "self", "ally", "selfOrAlly", "allies", "allySide", "foeSide", "field", "all"];
    // volatiles the engine knows by name; everything else must be defined in fields.json "volatiles"
    const builtIn = ["flinch", "infatuation", "attract", "torment", "taunt", "redirect", "trapped"];
    for (const m of this.moves.values()) {
      chk(types.has(m.type) || m.type === "???", `move ${m.id}: unknown type ${m.type}`);
      chk(targets.includes(m.target), `move ${m.id}: unknown target ${m.target}`);
      chk(["physical", "special", "status"].includes(m.category), `move ${m.id}: unknown category ${m.category}`);
      chk(Array.isArray(m.flags), `move ${m.id}: flags must be an array`);
      for (const [form, t] of Object.entries(m.typeByForm ?? {})) {
        chk(this.species.has(form), `move ${m.id}: typeByForm names unknown species ${form}`);
        chk(types.has(t), `move ${m.id}: typeByForm names unknown type ${t}`);
      }
      for (const id of m.targetWhen?.terrains ?? []) chk(this.terrains.has(id), `move ${m.id}: targetWhen names unknown field ${id}`);
      if (m.targetWhen) chk(targets.includes(m.targetWhen.target), `move ${m.id}: targetWhen has unknown target ${m.targetWhen.target}`);
      for (const form of Object.keys(m.commandedStatsBy ?? {})) chk(this.species.has(form), `move ${m.id}: commandedStatsBy names unknown species ${form}`);
      for (const form of m.teraForms ?? []) chk(this.species.has(form), `move ${m.id}: teraForms names unknown species ${form}`);
      for (const e of m.onHitEffects ?? []) {
        if (e.type === "setHazard") chk(this.hazards.has(e.hazard), `move ${m.id}: unknown hazard ${e.hazard}`);
        if (e.type === "volatile") chk(builtIn.includes(e.volatile) || this.volatiles.has(e.volatile), `move ${m.id}: unknown volatile ${e.volatile}`);
        if (e.type === "setWeather") chk(this.weather.has(e.weather), `move ${m.id}: unknown weather ${e.weather}`);
        if (e.type === "setTerrain") for (const id of [e.terrain, ...(e.oneOf ?? [])]) chk(this.terrains.has(id), `move ${m.id}: unknown terrain ${id}`);
        if (e.type === "setPseudo") chk(this.pseudo.has(e.pseudo), `move ${m.id}: unknown pseudo ${e.pseudo}`);
        if (e.type === "setSideCondition") chk(this.sideConditions.has(e.condition), `move ${m.id}: unknown side condition ${e.condition}`);
        if (e.type === "clearConditions") for (const id of e.conditions) chk(this.sideConditions.has(id), `move ${m.id}: unknown side condition ${id}`);
      }
      for (const e of m.zEffects ?? []) {
        for (const v of [...(e.volatile ? [e.volatile] : []), ...(e.unlessHas ?? [])]) chk(builtIn.includes(v) || this.volatiles.has(v), `move ${m.id}: zEffects names unknown volatile ${v}`);
        for (const t of [...(e.userTypes ?? []), ...(e.notUserTypes ?? [])]) chk(types.has(t), `move ${m.id}: zEffects names unknown type ${t}`);
      }
    }
    const hooks = (h: AbilityHooks, where: string) => {
      const si = h.onSwitchIn, needs = (known: { has(id: string): boolean }, what: string, ids: (string | undefined)[]) => { for (const id of ids) if (id !== undefined) chk(known.has(id), `${where}: unknown ${what} ${id}`); };
      const lifted = h.liftsWeatherBlock;
      needs(this.weather, "weather", [si?.setWeather, h.actsIn?.weather, ...Object.keys(h.randomWeather?.of ?? {}), ...(Array.isArray(lifted) ? lifted : [])]);
      needs(this.pseudo, "pseudo field", [si?.setPseudo]);
      needs(this.terrains, "terrain", [si?.setTerrain, h.actsIn?.terrain]);
      needs(this.sideConditions, "side condition", [si?.setSide?.id]);
      needs(this.moves, "move", [si?.useMove, ...(si?.useFirstOf ?? []), ...(h.followUps ?? []).map((x) => x.move), ...(h.stances?.guardMoves ?? []), ...(h.usableWithoutBerry ?? []), ...(h.categoryByAttack ?? []),
        si?.countsAsMove, h.castsDelayed?.move, ...Object.keys(h.moveOverrides ?? {}), ...(h.onResidual ?? []).flatMap((x) => [x.useMove, ...(x.unlessUsed ?? [])]), ...(h.foeTurnEnd ?? []).flatMap((x) => x.underMoves ?? [])]);
      const made = Object.values(h.moveOverrides ?? {}).flatMap((x) => x.onHitEffects ?? []).map((e) => (e.type === "volatile" ? e.volatile : undefined));
      for (const id of [si?.selfVolatile, h.onTryHit?.volatile, h.onContact?.volatile, ...(h.onResidual ?? []).map((x) => x.volatile), ...made]) if (id !== undefined) chk(builtIn.includes(id) || this.volatiles.has(id), `${where}: unknown volatile ${id}`);
      const mode = h.modeByCategory;
      needs(types, "type", [...(h.onImmunity?.types ?? []), ...(h.onRedirect?.types ?? []), h.onTryHit?.absorbType, ...(h.onTryHit?.alsoTypes ?? []), ...(h.addsFlags ?? []).flatMap((x) => x.types), ...(h.castsDelayed?.notTypes ?? []), si?.replaceType?.from, si?.replaceType?.to, ...(h.typeByMove ?? []), mode?.physical, mode?.special,
        ...(h.stabTypes ?? []), ...(h.resistsAs ?? []), ...(h.spreadsTypes ?? []), ...Object.keys(h.effectivenessTaken ?? {}), ...(h.followUps ?? []).flatMap((x) => [...(x.typeBestOf ?? []), x.otherwise])]);
    };
    for (const a of this.abilities.values()) hooks(a.hooks, `ability ${a.id}`);
    for (const it of this.items.values()) {
      const use = it.inBattle;
      if (use?.volatile) chk(this.volatiles.has(use.volatile), `item ${it.id}: unknown volatile ${use.volatile}`);
      if (use?.sideCondition) chk(this.sideConditions.has(use.sideCondition), `item ${it.id}: unknown side condition ${use.sideCondition}`);
      for (const v of it.heal?.cureVolatiles ?? []) chk(builtIn.includes(v) || this.volatiles.has(v), `item ${it.id}: unknown volatile ${v}`);
      for (const r of it.capture?.when ?? []) {
        for (const t of r.types ?? []) chk(types.has(t), `item ${it.id}: capture names unknown type ${t}`);
        for (const id of r.species ?? []) chk(this.species.has(String(id)), `item ${it.id}: capture names unknown species ${id}`);
        if (r.evolvesWith) chk(this.items.has(r.evolvesWith), `item ${it.id}: capture names unknown item ${r.evolvesWith}`);
        if (r.place) places([r.place], `item ${it.id}`);
      }
      for (const id of it.held?.stuckTo ?? []) chk(this.species.has(String(id)), `item ${it.id}: stuckTo names unknown species ${id}`);
      for (const k of it.crest ?? []) {
        for (const id of [...k.species, ...(k.stats?.of ? [k.stats.of] : [])]) chk(this.species.has(String(id)), `item ${it.id}: crest names unknown species ${id}`);
        for (const id of Object.keys(k.abilities ?? {})) chk(this.abilities.has(id), `item ${it.id}: crest names unknown ability ${id}`);
        for (const h of k.breakable ?? []) chk(!!k.hooks && h in k.hooks, `item ${it.id}: crest's breakable names ${h}, which it doesn't have`);
        if (k.hooks) hooks(k.hooks, `item ${it.id}: crest`);
        for (const id of [...(k.copiesDisguise?.except ?? []), ...Object.values(k.abilityByItem ?? {}), ...Object.values(k.inWeather ?? {}).map((x) => x.ability)]) chk(this.abilities.has(id), `item ${it.id}: crest names unknown ability ${id}`);
        for (const id of Object.keys(k.abilityByItem ?? {})) chk(id === "none" || this.items.has(id), `item ${it.id}: crest names unknown item ${id}`);
        for (const [w, x] of Object.entries(k.inWeather ?? {})) { chk(this.weather.has(w), `item ${it.id}: crest names unknown weather ${w}`); for (const t of x.types) chk(types.has(t), `item ${it.id}: crest has unknown type ${t}`); }
      }
      const z = it.zCrystal;
      if (z) {
        chk(!!z.moves?.length || (!!z.move && !!(z.type ?? z.from)), `item ${it.id}: a Z-Crystal needs a type or a move to start from, and a Z-Move`);
        if (z.type) chk(types.has(z.type), `item ${it.id}: zCrystal has unknown type ${z.type}`);
        for (const id of [...(z.move ? [z.move] : []), ...(z.moves ?? [])]) chk(!!this.moves.get(id)?.isZ, `item ${it.id}: ${id} is no Z-Move`);
        if (z.from) chk(this.moves.has(z.from) && !!z.species?.length, `item ${it.id}: zCrystal starts from unknown move ${z.from}, or names no species`);
        for (const id of z.species ?? []) chk(this.species.has(String(id)), `item ${it.id}: zCrystal names unknown species ${id}`);
      }
      chk((it.category === "machine") === !!it.teaches && (!it.teaches || this.moves.has(it.teaches)), `item ${it.id}: a tablet teaches one known move (teaches)`);
      if (it.megaStone) {
        for (const p of [it.megaStone, ...(it.megaStone.others ?? [])]) {
          chk(this.species.has(String(p.baseForm)), `item ${it.id}: unknown baseForm ${p.baseForm}`);
          chk(this.species.has(String(p.megaForm)), `item ${it.id}: unknown megaForm ${p.megaForm}`);
        }
        for (const m of Object.entries(it.megaStone.moveSwap ?? {}).flat()) chk(this.moves.has(m), `item ${it.id}: moveSwap names unknown move ${m}`);
      }
    }
    for (const t of this.trainers.values()) {
      chk(t.format !== "doubles" || t.party.length >= 2, `trainer ${t.id}: doubles needs 2+ creatures`);
      chk(isTier(t.aiTier), `trainer ${t.id}: aiTier must be 0 to 3`);
      chk(!t.formal || !t.items?.length, `trainer ${t.id}: nobody uses items in a formal battle`);
      for (const id of t.items ?? []) { const it = this.items.get(id); chk(!!it && !!(it.heal || it.inBattle), `trainer ${t.id}: item ${id} ${it ? "is of no use in battle" : "is unknown"}`); }
      t.party.forEach((p, i) => {
        const where = `trainer ${t.id} slot ${i}`;
        this.validateMon(p, where, chk);
        for (const [m, ty] of Object.entries(p.moveTypes ?? {})) {
          chk(!!p.moves?.includes(m), `${where}: moveTypes names ${m}, which it doesn't know`);
          chk(ty in this.typechart.chart, `${where}: moveTypes ${m} has unknown type ${ty}`);
        }
        if (typeof p.boss === "string") chk(this.bosses.has(p.boss), `${where}: unknown boss ${p.boss}`);
        else if (p.boss) this.validateBoss(p.boss, `${where} boss`, p.speciesId, chk);
      });
    }
    for (const b of this.bosses.values()) {
      const where = `boss ${b.id}`;
      if (b.mon) {
        this.validateMon(b.mon, where, chk);
      }
      this.validateBoss(b, where, b.mon?.speciesId, chk);
    }
    this.validateScript(this.world.newGame?.script ?? [], "newGame", chk);
    for (const map of this.maps.values()) {
      const w = map.tiles[0]?.length ?? 0;
      map.tiles.forEach((row, y) => chk(row.length === w, `map ${map.id}: row ${y} width ${row.length} != ${w}`));
      for (const row of map.tiles) for (const ch of row) chk(ch in map.legend, `map ${map.id}: tile '${ch}' not in legend`);
      map.warps.forEach((wp) => chk(this.maps.has(String(wp.toMap)), `map ${map.id}: warp to unknown map ${wp.toMap}`));
      if (map.battleTerrain) chk(this.terrains.has(map.battleTerrain), `map ${map.id}: unknown battleTerrain ${map.battleTerrain}`);
      places(map.places, `map ${map.id}`);
      if (map.fastTravelNode) chk(!!map.tiles[map.fastTravelNode.y]?.[map.fastTravelNode.x], `map ${map.id}: fast travel node off-map`);
      map.npcs.forEach((n) => chk(!!map.legend[map.tiles[n.y]?.[n.x]] && (n.look === "none" || !map.legend[map.tiles[n.y][n.x]].solid), `map ${map.id}: npc ${n.id} placed on a solid/missing tile`));
      map.encounters?.table.forEach((e) => {
        chk(this.species.has(String(e.speciesId)), `map ${map.id}: unknown encounter ${e.speciesId}`);
        chk(e.minLevel <= e.maxLevel, `map ${map.id}: encounter ${e.speciesId} minLevel > maxLevel`);
        if (this.species.has(String(e.speciesId))) chk(this.hasMovesAt(String(e.speciesId), e.minLevel), `map ${map.id}: encounter ${e.speciesId} knows no moves at level ${e.minLevel}`);
      });
      map.warps.forEach((wp) => {
        const dest = this.maps.get(String(wp.toMap));
        if (dest) chk(!!dest.legend[dest.tiles[wp.toY]?.[wp.toX]] && !dest.legend[dest.tiles[wp.toY][wp.toX]].solid, `map ${map.id}: warp lands on a solid/missing tile of ${wp.toMap} (${wp.toX},${wp.toY})`);
      });
      map.npcs.forEach((n) => this.validateScript(n.script, `map ${map.id} npc ${n.id}`, chk));
      map.triggers?.forEach((t) => this.validateScript(t.script, `map ${map.id} trigger ${t.id}`, chk));
    }
    return errs;
  }
}

export async function loadGameData(read: JsonReader): Promise<GameData> {
  const entries = await Promise.all([
    ...DATA_FILES.map(async (n) => [n, await read(n)] as const),
    ...OPTIONAL_DATA_FILES.map(async (n) => [n, await read(n).catch((e) => {
      if (isMissingFile(e)) return undefined; // optional file not present
      throw e;                                // present but broken: report it
    })] as const),
  ]);
  return new GameData(Object.fromEntries(entries) as Record<DataFileName, any>);
}

/** True for "file not found" from either reader (Node ENOENT or an HTTP 404). */
export function isMissingFile(e: unknown): boolean {
  const err = e as { code?: string; message?: string };
  return err?.code === "ENOENT" || /\(404\)/.test(err?.message ?? "");
}

/** Browser reader: fetches ./data/{name}.json at runtime. */
export const fetchReader = (base = "./data"): JsonReader => async (name) => {
  const res = await fetch(`${base}/${name}.json`);
  if (!res.ok) throw new Error(`Failed to load ${base}/${name}.json (${res.status})`);
  // Dev servers and many static hosts answer unknown paths with index.html and status 200.
  // Treat that as "not found" so optional files stay optional.
  if ((res.headers.get("content-type") ?? "").includes("text/html")) throw new Error(`Failed to load ${base}/${name}.json (404)`);
  return res.json();
};
