/** Weather, terrains and field effects: what is up, what it changes, and how it changes itself. */
import { chance, randInt } from "../core/rng";
import type { AbilityHooks, BoostKey, CreatureFilter, FieldChange, FieldCounter, FieldFilter, FieldModifiers, FieldPhase, FieldRole, FieldRule, Id, ItemDef, MoveDef, RoleMatch, StageEvent, TerrainDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { FieldPart, FieldTrigger } from "./types";
import { joinHooks, part, tr } from "./util";

export const fields = part({
  queueStageEvent(k: StageEvent) { if (!this.stageEventQueue.includes(k)) this.stageEventQueue.push(k); },
  flushStageEvents() {
    const q = this.stageEventQueue;
    this.stageEventQueue = [];
    for (const k of q) for (const p of [...this.fieldParts()]) {
      const tr = p.mods.stageEvents?.[k];
      if (tr && this.stageTarget(tr) !== null) { this.runTransition(tr, p); break; }
    }
  },
  /** One of these terrain or overlay field ids is up. */
  terrainUp(ids: Id[]): boolean {
    const sup = this.suppressedParts();
    return (!!this.terrain && !(sup & 1) && ids.includes(this.terrain.id)) || (!!this.overlay && !(sup & 2) && ids.includes(this.overlay.id));
  },
  /** Turns for something `source` starts: explicit turns, else its item's extension, else the default. */
  turnsFor(id: Id, turns: number | undefined, source: BattleCreature | undefined, def: number): number {
    return turns ?? (source ? this.heldOf(source)?.extendsTurns?.[id] : undefined) ?? def;
  },
  /** An item's held effects as the active field changes them (itemOverrides). */
  fieldHeld(id: Id): ItemDef["held"] {
    const base = this.data.items.get(id)?.held;
    const parts = this.fieldParts();
    if (!parts.some((p) => p.mods.itemOverrides?.[id])) return base;
    const key = `${this.partsKey()}|${id}`;
    let h = this.fieldHeldCache.get(key);
    if (!h) {
      h = { ...(base ?? {}) };
      for (const p of parts) Object.assign(h, p.mods.itemOverrides?.[id] ?? {});
      this.fieldHeldCache.set(key, h);
    }
    return h;
  },
  /** An ability's hooks as the active field changes them (abilityOverrides; null turns it off), or undefined if unchanged. */
  fieldHooks(id: Id, role?: FieldRole | null, c?: BattleCreature): AbilityHooks | undefined {
    const parts = this.fieldParts();
    const extra = role?.hooks;
    if (!extra && !parts.length) return undefined;
    let ih: AbilityHooks | undefined, ihKey = "";
    if (c?.item) for (let j = 0; j < parts.length; j++) {
      const p = parts[j];
      const i = p.mods.itemHooks?.findIndex((e) => e.items.includes(c.item!) && (!e.species || e.species.includes(c.rootId))) ?? -1;
      if (i >= 0) { ih = p.mods.itemHooks![i].hooks; ihKey = `|${j}#${i}`; break; }
    }
    if (!extra && !ih && !parts.some((p) => p.mods.abilityOverrides && id in p.mods.abilityOverrides)) return undefined;
    const key = `${this.partsKey()}|${id}|${extra ? role!.id : ""}${ihKey}`;
    let h = this.fieldHooksCache.get(key);
    if (!h) {
      h = { ...(this.data.abilities.get(id)?.hooks ?? {}) };
      for (const p of parts) {
        const o = p.mods.abilityOverrides;
        if (!o || !(id in o)) continue;
        if (o[id] === null) h = {}; else Object.assign(h, o[id]);
      }
      if (extra) h = joinHooks(h, extra);
      if (ih) Object.assign(h, ih);
      this.fieldHooksCache.set(key, h);
    }
    return h;
  },
  /** The active field's roles: the first field part that lists any. */
  fieldRoles(): FieldRole[] | undefined {
    for (const p of this.fieldParts()) if (p.mods.roles?.length) return p.mods.roles;
    return undefined;
  },
  /** The creature's role under the active field, if it has one. */
  roleOf(c: BattleCreature): FieldRole | null {
    if (!this.started) return null;
    const roles = this.fieldRoles();
    if (!roles) return null;
    // each trainer's creatures have roles of their own
    if (this.roleCache?.roles !== roles) this.roleCache = { roles, by: this.sides.map((sd) => sd.teams.map((_, t) => this.assignRoles(sd.party.filter((o) => o.team === t), roles))) };
    return this.roleCache.by[c.side][c.team].get(c) ?? null;
  },
  assignRoles(party: BattleCreature[], roles: FieldRole[]): Map<BattleCreature, FieldRole> {
    const out = new Map<BattleCreature, FieldRole>();
    for (const r of roles) for (const m of r.match) {
      const hits = party.filter((c) => !out.has(c) && this.roleMatch(c, m, party));
      for (const c of r.single ? hits.slice(0, 1) : hits) out.set(c, r);
      if (r.single && hits.length) break;
    }
    return out;
  },
  roleMatch(c: BattleCreature, m: RoleMatch, party: BattleCreature[]): boolean {
    if (m.lastSlot && c !== party[party.length - 1]) return false;
    if (m.lead && !c.startedActive) return false;
    if (m.abilities && !m.abilities.includes(c.ability)) return false;
    if (m.items && !(c.item && m.items.includes(c.item))) return false;
    if (m.lowestMaxHp) {
      let low = party[0];
      for (const o of party) if (o.maxHp < low.maxHp) low = o;
      if (low !== c) return false;
    }
    if (m.highestStat && !m.highestStat.includes(this.highestStat(c))) return false;
    return true;
  },
  /** Records which player creatures have been on the field with which foes. */
  noteMatchups() {
    const foes = this.sides[1].active.filter((c): c is BattleCreature => !!c && !c.fainted);
    for (const c of this.sides[0].active) if (c && !c.fainted) for (const f of foes) f.facedBy.add(c.partyIndex);
  },
  setWeather(id: Id, turns?: number, source?: BattleCreature) {
    for (const p of this.fieldParts()) id = p.mods.weatherReplacements?.[id] ?? id;
    const def = this.data.weather.get(id);
    if (!def) return;
    const cur = this.weather ? this.data.weather.get(this.weather.id) : undefined;
    // a move that can't change the weather has failed; an ability only says so
    const no = (text: string) => { if (source && source === this.currentMoveUser) this.fail(text); else this.msg(text); };
    if (cur?.primal && !def.primal) { no(cur.blockMessage ?? "But it failed!"); return; }
    if ((cur?.primal || source) && cur?.id === id) return; // already up
    if (this.weatherBlocked(id)) { no(this.fieldParts().find((p) => p.mods.blockedWeatherMessage)?.mods.blockedWeatherMessage ?? `The ${def.name} couldn't start here!`); return; }
    let fieldTurns: number | undefined;
    for (const p of this.fieldParts()) fieldTurns = p.mods.weatherTurns?.[id] ?? fieldTurns;
    this.startWeather(id, turns ?? this.randomTurns("weather") ?? (source ? this.heldOf(source)?.extendsTurns?.[id] : undefined) ?? fieldTurns ?? def.defaultTurns, `${def.name} began.`);
  },
  /** This weather is up from now on, whatever was there before. */
  startWeather(id: Id, turns: number, message: string): void {
    const prev = this.weather?.id;
    this.weather = { id, turns };
    this.msg(message);
    this.syncWeatherTypes();
    for (const c of this.bySpeed()) this.restoreDecoy(c);
    if (prev) this.weatherSwapField(prev, id);
  },
  /** A weather swap that makes a field (sun replacing rain makes a rainbow): start or refresh it. */
  weatherSwapField(prev: Id, now: Id) {
    const rule = this.data.weatherSwapFields.find(({ between: [a, b] }) => (a.includes(prev) && b.includes(now)) || (b.includes(prev) && a.includes(now)));
    if (!rule || !this.weather) return;
    const turns = this.weather.turns > 0 ? this.weather.turns : -1;
    const on = this.overlay?.id === rule.field ? this.overlay : this.terrain?.id === rule.field ? this.terrain : null;
    if (on) { on.turns = turns; if (rule.refreshMessage) this.msg(rule.refreshMessage); return; }
    if (rule.message) this.msg(rule.message);
    this.setTerrain(rule.field, turns);
  },
  /**
   * Starts a field. An `overlayable` one set while a different, non-overlayable field is active goes on
   * top of it as an overlay; otherwise it replaces the field, and a permanent field it covers for a
   * limited time comes back afterwards. A field with `blocksFields` stops all of this unless `force`.
   */
  /** `replace`: a transition transforms the field, so a permanent field isn't kept underneath to return. */
  setTerrain(id: Id, turns?: number, source?: BattleCreature, force = false, replace: boolean | "layer" = false): boolean {
    const def = this.data.terrains.get(id);
    if (!def) return false;
    const cur = this.terrain && this.data.terrains.get(this.terrain.id);
    if (!force && this.fieldParts().some((p) => p.mods.blocksFields)) { this.msg(this.fieldParts().find((p) => p.mods.blockedFieldMessage)?.mods.blockedFieldMessage ?? `The ${cur?.name ?? "field"} can't be changed!`); return false; }
    const t = this.turnsFor(id, turns, source, def.defaultTurns || -1);
    this.fieldMoveCache.clear();
    if (!replace && def.overlayable && cur && !cur.overlayable && cur.id !== id) {
      if (cur.blocksOverlays?.includes(id)) { this.msg(cur.blockedOverlayMessage ?? `The ${cur.name} kept the ${def.name} away!`); return false; }
      this.overlay = { id, turns: (turns === undefined ? this.randomTurns("overlay") : undefined) ?? (turns === undefined && !(source && this.heldOf(source)?.extendsTurns?.[id]) ? cur.overlayTurns?.[id] : undefined) ?? t };
      this.msg(`${def.name} spread across the battlefield.`);
      this.endBlockedWeather();
      this.syncWeatherTypes();
      return true;
    }
    if (replace !== true && this.terrain && this.terrain.turns <= 0 && t > 0 && this.terrain.id !== id) this.fieldLayers.push(this.terrain);
    const prev = this.terrain;
    this.terrain = this.newTerrainState(id, t);
    if (def.remembersBelow && prev) this.terrain.below = prev.id === id ? prev.below : prev.id;
    this.fieldChanged();
    if (this.overlay && (def.blocksOverlays?.includes(this.overlay.id) || def.overlayable)) this.overlay = null;
    for (const fid of def.freezesOnArrival ?? []) {
      if (this.pseudo.has(fid)) this.pseudo.set(fid, -1);
      if (this.overlay?.id === fid) this.overlay.turns = -1;
    }
    this.msg(`${def.name} spread across the battlefield.`);
    const ph = this.currentPhase();
    if (ph) this.msg(ph.message ?? `${ph.name} began.`);
    this.endBlockedWeather();
    this.syncWeatherTypes();
    this.introduceField();
    return true;
  },
  newTerrainState(id: Id, turns: number) {
    const def = this.data.terrains.get(id);
    if (!def?.phases?.length) return { id, turns };
    const i = Math.max(0, Math.min(def.phases.length - 1, def.startStage ?? 0));
    return { id, turns, phase: i, phaseLeft: def.phases[i].turns };
  },
  /** The active phase of a cycling field, if any. */
  currentPhase(): FieldPhase | null {
    const def = this.terrain && this.data.terrains.get(this.terrain.id);
    return def?.phases?.[this.terrain!.phase ?? -1] ?? null;
  },
  /**
   * The active field's effect blocks: the field, its current phase, then an overlay (its `overlay`
   * block, or the whole def if it has none). `grounded` is the owning field's groundedAttackerOnly.
   */
  fieldParts(): FieldPart[] {
    const t = this.terrain, ph = t?.phase, o = this.overlay, c = this.partsCache, sup = this.suppressedParts();
    if (c && c.t === t && c.ph === ph && c.o === o && c.sup === sup) return c.parts;
    const parts = this.buildFieldParts(sup);
    this.partsCache = { t, ph, o, sup, parts };
    return parts;
  },
  /** The same for user's moves: a field they work on without it being there (actsIn) counts like an overlay. */
  partsFor(user: BattleCreature): FieldPart[] {
    const parts = this.fieldParts(), lent = this.actsIn(user, "terrain"), def = lent && !this.fieldIs([lent]) ? this.data.terrains.get(lent) : undefined;
    return def ? [...parts, { mods: def.overlay ?? def, field: def, grounded: !!def.groundedAttackerOnly, isOverlay: true }] : parts;
  },
  /** Bit 1: the base field is suppressed (suppressedByPseudo); bit 2: the overlay is. */
  suppressedParts(): number {
    if (!this.pseudo.size) return 0;
    const off = (id: Id | undefined) => !!id && !!this.data.terrains.get(id)?.suppressedByPseudo?.some((p) => this.pseudo.has(p));
    return (off(this.terrain?.id) ? 1 : 0) | (off(this.overlay?.id) ? 2 : 0);
  },
  /** Identifies the field state, for caches. */
  partsKey() { const s = this.suppressedParts(); return `${this.terrain?.id}|${this.terrain?.phase}|${this.overlay?.id}${s ? `|s${s}` : ""}${this.terrain?.below ? `|b${this.terrain.below}` : ""}`; },
  buildFieldParts(sup: number): FieldPart[] {
    const out: { mods: FieldModifiers; field: TerrainDef; grounded: boolean; isOverlay: boolean }[] = [];
    const def = this.terrain && this.data.terrains.get(this.terrain.id);
    if (def && !(sup & 1)) {
      out.push({ mods: def, field: def, grounded: !!def.groundedAttackerOnly, isOverlay: false });
      const ph = this.currentPhase();
      if (ph) out.push({ mods: ph, field: def, grounded: !!def.groundedAttackerOnly, isOverlay: false });
    }
    const ov = this.overlay && this.data.terrains.get(this.overlay.id);
    if (ov && !(sup & 2)) out.push({ mods: ov.overlay ?? ov, field: ov, grounded: !!ov.groundedAttackerOnly, isOverlay: true });
    return out;
  },
  /** The active field's effects with the current phase and any overlay layered on top (multipliers stack, lists concatenate). */
  fieldMods() {
    const parts = this.fieldParts().map((p) => p.mods);
    return {
      typeMultipliers: parts.map((p) => p.typeMultipliers ?? {}),
      statModifiers: parts.flatMap((p) => p.statModifiers ?? []),
      moveTransforms: parts.flatMap((p) => p.moveTransforms ?? []),
      endOfTurn: parts.flatMap((p) => p.endOfTurn ?? []),
      accuracyMultiplier: parts.reduce((m, p) => m * (p.accuracyMultiplier ?? 1), 1),
    };
  },
  /** The field (or overlay) id is one of these: hook conditions and typeByField read it. */
  fieldIs(ids: Id[]): boolean {
    return (!!this.terrain && ids.includes(this.terrain.id)) || (!!this.overlay && ids.includes(this.overlay.id));
  },
  /** The overlay's id if there is one, else the field's (Terrain Pulse style moves look at the top one). */
  topFieldId(): Id | null { return this.overlay?.id ?? this.terrain?.id ?? null; },
  /** A creature passes a field rule's creature filter. */
  creatureOk(c: BattleCreature, f?: CreatureFilter): boolean {
    if (!f) return true;
    if (f.types && !f.types.some((t) => c.types.includes(t))) return false;
    if (f.notTypes && f.notTypes.some((t) => c.types.includes(t))) return false;
    // what is underground, underwater or high in the air isn't touching the field
    if (f.grounded !== undefined && (this.isGrounded(c) && !(f.grounded && this.hiddenIn(c))) !== f.grounded) return false;
    if (f.exemptAbilities && f.exemptAbilities.includes(c.ability)) return false;
    if (f.abilities && !f.abilities.includes(c.ability)) return false;
    if (f.statuses && !(c.status && f.statuses.includes(c.status))) return false;
    if (f.noStatus && c.status) return false;
    if (f.hpAtMost !== undefined && c.hp > c.maxHp * f.hpAtMost) return false;
    if (f.volatiles && !f.volatiles.some((v) => c.volatiles.has(v))) return false;
    if (f.exemptVolatiles && f.exemptVolatiles.some((v) => c.volatiles.has(v))) return false;
    if (f.items && !(c.item && f.items.includes(c.item))) return false;
    if (f.exemptItems && c.item && f.exemptItems.includes(c.item) && (!this.data.items.get(c.item)?.crest || c.crest)) return false; // a Crest only for those it is made for
    if (f.boosted && !(c.boosts[f.boosted] > 0)) return false;
    if (f.weather && !(this.activeWeather && f.weather.includes(this.activeWeather.id))) return false;
    if (f.exemptSideAbilities && this.sides[c.side].active.some((a) => a && !a.fainted && f.exemptSideAbilities!.includes(a.ability))) return false;
    if (f.exemptFieldAbilities && this.allActive().some((a) => !a.fainted && f.exemptFieldAbilities!.includes(a.ability))) return false;
    if (f.notWeather && this.activeWeather && f.notWeather.includes(this.activeWeather.id)) return false;
    if (f.fullHp !== undefined && (c.hp >= c.maxHp) !== f.fullHp) return false;
    if (f.notInvulnerable && c.locked?.kind === "charge" && c.locked.invulnerable) return false;
    return true;
  },
  /** A move use passes a field rule's filter. Target conditions fail when there is no target. */
  fieldFilterOk(f: FieldFilter, user: BattleCreature | undefined, target: BattleCreature | undefined, move: MoveDef, type: string): boolean {
    if (f.moveIds && !f.moveIds.includes(move.id)) return false;
    if (f.exceptMoveIds && f.exceptMoveIds.includes(move.id)) return false;
    if (!this.moveMatches(f, move, type)) return false;
    if (f.notFlags && f.notFlags.some((x) => move.flags.includes(x))) return false;
    if (f.notTypes && f.notTypes.includes(type)) return false;
    if (f.noContact && move.flags.includes("contact")) return false;
    if (f.priority === "positive" && !(move.priority > 0)) return false;
    if (f.priority === "negative" && !(move.priority < 0)) return false;
    if (f.weather && !(this.activeWeather && f.weather.includes(this.activeWeather.id))) return false;
    if (f.noWeather && this.activeWeather && !f.noWeatherExcept?.includes(this.activeWeather.id)) return false;
    if (f.below && !(this.terrain?.below && f.below.includes(this.terrain.below))) return false;
    if (f.notBelow && this.terrain?.below && f.notBelow.includes(this.terrain.below)) return false;
    if (f.user && !(user && this.creatureOk(user, f.user))) return false;
    if (f.target && !(target && this.creatureOk(target, f.target))) return false;
    return true;
  },
  /** One type chart cell with the field's replacements and inversion applied. */
  /** upright: as if the field didn't turn the chart around. */
  typeCell(atk: string, def: string, upright = false): number {
    let e = this.data.typechart.chart[atk]?.[def] ?? 1;
    let inverse = false;
    for (const p of this.fieldParts()) {
      const v = p.mods.typeChart?.[atk]?.[def];
      if (v !== undefined) e = v;
      if (p.mods.inverse) inverse = true;
    }
    if (inverse && !upright) e = e < 1 ? 2 : e > 1 ? 0.5 : 1;
    return e;
  },
  /** The move as the active field changes it (moveOverrides), cached per field state. */
  /** The active field's natural type: the overlay's first, then the phase's, then the field's. */
  naturalType(): string | null {
    const parts = this.fieldParts();
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; const t = p.mods.naturalType ?? (p.isOverlay ? p.field.naturalType : undefined); if (t) return this.cycleResolve(t); }
    const t = parts[0]?.field.naturalType;
    return t ? this.cycleResolve(t) : null;
  },
  /** A type a field names: "cycle" is the current entry of the top field part's `cycleTypes` (null without one). */
  cycleResolve(t: string): string | null {
    if (t !== "cycle") return t;
    const parts = this.fieldParts();
    for (let i = parts.length - 1; i >= 0; i--) {
      const list = parts[i].mods.cycleTypes ?? (parts[i].isOverlay ? parts[i].field.cycleTypes : undefined);
      if (list?.length) { this.cycleUsed = true; return list[this.fieldCycle % list.length]; }
    }
    return null;
  },
  /** The first field-set value of `key`, overlay first. */
  topFieldValue<K extends "naturePower" | "secretPower">(key: K): FieldModifiers[K] | undefined {
    const parts = this.fieldParts();
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; const v = p.mods[key] ?? (p.isOverlay ? p.field[key] : undefined); if (v !== undefined) return v; }
    return undefined;
  },
  /** What a Nature Power style move turns into here. */
  naturePowerMove(move: MoveDef): MoveDef {
    const id = this.topFieldValue("naturePower") ?? move.naturePower!;
    return this.fieldMove(this.data.getMove(this.data.moves.has(id) ? id : move.naturePower!));
  },
  fieldMove(move: MoveDef): MoveDef {
    const parts = this.fieldParts();
    const secret = move.secretPower ? this.topFieldValue("secretPower") : undefined;
    if (secret) {
      const key = `${this.partsKey()}|${move.id}|secret`;
      let m = this.fieldMoveCache.get(key);
      if (!m) { m = { ...this.fieldMoveNoSecret(move, parts), onHitEffects: [secret] }; this.fieldMoveCache.set(key, m); }
      return m;
    }
    return this.fieldMoveNoSecret(move, parts);
  },
  fieldMoveNoSecret(move: MoveDef, parts: FieldPart[]): MoveDef {
    const patched = (p: FieldPart) => p.mods.movePatches?.some((x) => this.fieldFilterOk(x, undefined, undefined, move, move.type));
    if (!parts.some((p) => p.mods.moveOverrides?.[move.id] || patched(p))) return move;
    const key = `${this.partsKey()}|${move.id}`;
    let m = this.fieldMoveCache.get(key);
    if (!m) {
      m = { ...move };
      for (const p of parts) {
        const o = p.mods.moveOverrides?.[move.id];
        if (o) { const { message: _m, ...rest } = o; Object.assign(m, rest); }
      }
      for (const p of parts) for (const x of p.mods.movePatches ?? []) {
        if (!this.fieldFilterOk(x, undefined, undefined, move, move.type)) continue;
        if (x.patch) Object.assign(m, x.patch);
        if (x.addEffects) m.onHitEffects = [...m.onHitEffects, ...x.addEffects];
      }
      this.fieldMoveCache.set(key, m);
    }
    return m;
  },
  /** Changes the field as a transition says; `from` is the part (field, phase or overlay) it came from. */
  runTransition(tr: FieldChange & FieldCounter, from: FieldPart, user?: BattleCreature, quiet = false) {
    if (tr.message && !quiet) this.msg(user ? tr.message.replaceAll("{name}", user.name) : tr.message);
    if (tr.counter) this.fieldCounters.delete(tr.counter);
    if (tr.to === undefined) {
      const st = this.stageTarget(tr);
      if (st !== null) {
        const ph = this.data.terrains.get(this.terrain!.id)!.phases![st];
        this.terrain!.phase = st;
        this.terrain!.phaseLeft = ph.turns;
        this.fieldMoveCache.clear();
        if (ph.message) this.msg(ph.message);
      }
    } else if (tr.to === null) {
      if (from.isOverlay) { this.msg(`The ${from.field.name} disappeared.`); this.overlay = null; this.fieldMoveCache.clear(); }
      else if (this.terrain) this.endField();
    } else {
      const below = this.terrain?.below;
      const to = below && tr.toBelow?.includes(below) ? below : tr.to;
      this.setTerrain(to, tr.keepTurns && this.terrain ? this.terrain.turns : tr.turns, user, true, true);
    }
    if (tr.rule) {
      const order = this.allActive().sort((a, b) => this.speed(b) - this.speed(a));
      for (const r of Array.isArray(tr.rule) ? tr.rule : [tr.rule]) this.applyFieldRule(r, from.field.name, order);
    }
  },
  /** Rolls the first matching randomPower entry for a damaging move as it is used. */
  rollFieldPower(user: BattleCreature, move: MoveDef, type: string) {
    for (const p of this.fieldParts()) for (const r of p.mods.randomPower ?? []) {
      if (!this.fieldFilterOk(r, user, undefined, move, type)) continue;
      let roll = Math.floor(this.rng.next() * r.sides) + 1;
      if (r.rollUp && this.creatureOk(user, { abilities: r.rollUp.abilities })) roll = roll < r.rollUp.below ? r.rollUp.low : r.rollUp.high;
      const total = roll + (r.addBoost ? user.boosts[r.addBoost] : 0);
      const tier = r.tiers.find((t) => t.min === undefined || total >= t.min);
      if (r.message) this.msg(r.message);
      if (tier?.message) this.msg(tier.message);
      this.powerRoll = { user, moveId: move.id, multiplier: tier?.multiplier ?? 1 };
      return;
    }
  },
  /** The stage a `stage`/`toStage` field change would move the field to, or null when it wouldn't move. */
  stageTarget(tr: FieldChange): number | null {
    if (tr.stage === undefined && tr.toStage === undefined) return null;
    const n = (this.terrain && this.data.terrains.get(this.terrain.id)?.phases?.length) || 0;
    if (!n) return null;
    const cur = this.terrain!.phase ?? 0;
    const next = Math.max(0, Math.min(n - 1, tr.toStage ?? cur + tr.stage!));
    return next === cur ? null : next;
  },
  /** A creature coming in: the first field switchInChanges entry it sets off, if any (an ability growing a garden). */
  fieldSwitchIn(c: BattleCreature) {
    for (const p of this.fieldParts()) {
      const tr = p.mods.switchInChanges?.find((t) => (!t.creature || this.creatureOk(c, t.creature)) && (t.to !== undefined || this.stageTarget(t) !== null));
      if (tr) { this.runTransition({ ...tr, message: tr.message?.replaceAll("{ability}", this.abilityName(c)) }, p, c); return; }
    }
  },
  /** At the end of a turn: the delayed field changes, in the order they were set off. */
  runPendingFieldChanges() {
    this.flushStageEvents();
    const list = this.pendingFieldChanges;
    this.pendingFieldChanges = [];
    for (const { tr, from } of list) this.runTransition(tr, from, undefined, true);
  },
  /** At the end of a turn: a room or gravity that is up changes the field (pseudoTransitions). */
  pseudoTransition(): void {
    for (const p of this.fieldParts()) {
      const tr = p.mods.pseudoTransitions?.find((x) => x.pseudo.some((id) => this.pseudo.has(id)));
      if (tr) { this.runTransition(tr, p); return; }
    }
  },
  /** At the end of a turn: the first field part whose weatherTransitions match the weather changes the field. */
  weatherTransition() {
    const w = this.activeWeather?.id;
    const rv = this.weatherRevert;
    if (rv && this.terrain?.id !== rv.field) this.weatherRevert = null;
    else if (rv && !(w && rv.weather.includes(w))) {
      this.weatherRevert = null;
      this.msg(rv.message);
      this.setTerrain(rv.to, this.terrain!.turns, undefined, true, true);
      if (!w) this.weatherAge = null;
      return;
    }
    if (!w) { this.weatherAge = null; return; }
    this.weatherAge = this.weatherAge?.id === w ? { id: w, turns: this.weatherAge.turns + 1 } : { id: w, turns: 1 };
    const age = this.weatherAge.turns;
    for (const p of this.fieldParts()) {
      const tr = p.mods.weatherTransitions?.find((x) => x.weather.includes(w) && age >= (x.afterTurns ?? 0));
      if (tr) {
        this.runTransition(tr, p);
        if (tr.revertMessage && tr.to && !p.isOverlay && this.terrain?.id === tr.to) this.weatherRevert = { field: tr.to, to: p.field.id, weather: tr.weather, message: tr.revertMessage };
        return;
      }
    }
  },
  /** The messages of the field power changes that apply to this hit, one per field part. */
  /** A powerMods entry's multiplier and message now: with `cycle`, the entries at the roll's current position. */
  /** Where a named field roll stands, out of n steps; an overlay can hold it (rollFixedBy). */
  rollIndex(cycle: Id, n: number): number {
    for (const p of this.fieldParts()) {
      const fx = p.mods.rollFixedBy;
      if (fx && fx.cycle === cycle && this.overlay?.id === fx.overlay) return fx.index % n;
    }
    return (this.fieldRolls.get(cycle) ?? 0) % n;
  },
  powerModNow(pm: NonNullable<FieldModifiers["powerMods"]>[number]): { multiplier: number; message?: string } {
    if (!pm.cycle || !pm.cycleMultipliers?.length) return pm;
    const i = this.rollIndex(pm.cycle, pm.cycleMultipliers.length);
    return { multiplier: pm.cycleMultipliers[i], message: pm.cycleMessages?.[i] ?? pm.message };
  },
  /** The base field mutes this overlay power mod (mutedOverlayTypes). */
  overlayPmMuted(p: FieldPart, pm: { types?: string[] }): boolean {
    if (!p.isOverlay || !pm.types || !this.terrain) return false;
    const muted = this.data.terrains.get(this.terrain.id)?.mutedOverlayTypes?.[p.field.id];
    return !!muted && pm.types.some((t) => muted.includes(t));
  },
  fieldPowerMessages(user: BattleCreature, target: BattleCreature, move: MoveDef, type: string) {
    for (const p of this.fieldParts()) {
      const pm = (p.mods.powerMods ?? []).find((x) => this.powerModNow(x).message && !this.overlayPmMuted(p, x) && this.fieldFilterOk(x, user, target, move, type));
      if (pm) this.msg(this.powerModNow(pm).message!.replaceAll("{name}", user.name).replaceAll("{target}", target.name).replaceAll("{field}", p.field.name));
      else {
        const bm = (p.mods.powerMods ?? []).find((x) => x.blockedMessage && x.noWeather && !this.fieldFilterOk(x, user, target, move, type) && this.fieldFilterOk({ ...x, noWeather: false }, user, target, move, type));
        if (bm) this.msg(bm.blockedMessage!);
      }
    }
  },
  /** The first field transition this move use triggers, if any. */
  fieldTransition(user: BattleCreature, move: MoveDef, type: string) {
    for (const p of this.fieldParts()) for (const t of p.mods.transitions ?? []) {
      if (!this.fieldFilterOk(t, user, undefined, move, type)) continue;
      if (t.counter && (this.fieldCounters.get(t.counter) ?? 0) + (t.add ?? 1) < (t.needs ?? 1)) continue;
      if ((t.stage !== undefined || t.toStage !== undefined) && this.stageTarget(t) === null) continue;
      return { ...t, from: p, src: t };
    }
    return null;
  },
  /** After a move goes through: the field transition it triggers, then any field combo it completes. */
  clearOverlay() {
    if (!this.overlay) return;
    this.msg(`The ${this.data.terrains.get(this.overlay.id)?.name ?? "overlay"} was cleared away!`);
    this.overlay = null;
    this.fieldMoveCache.clear();
  },
  /** A move takes the field away right as it hits (Steel Roller), not once it is over. */
  clearFieldNow() {
    this.clearOverlay();
    const ft = this.fieldTrigger, tr = ft?.transition;
    if (!tr || tr.delayed) return;
    ft.transition = null;
    this.runTransition(tr, tr.from, ft.user);
  },
  afterMoveField(ft: FieldTrigger) {
    // named rolls move on once the move is done, each once
    const stepped = new Set<Id>();
    for (const p of this.fieldParts()) for (const st of p.mods.cycleSteps ?? []) {
      if (stepped.has(st.cycle) || !this.fieldFilterOk(st, ft.user, undefined, ft.move, ft.type)) continue;
      stepped.add(st.cycle);
      this.fieldRolls.set(st.cycle, (this.fieldRolls.get(st.cycle) ?? 0) + 1);
    }
    if (ft.move.clearsOverlay === true) this.clearOverlay();
    const tr = ft.transition;
    if (!tr) {
      // moves that count toward a transition without reaching it yet: each counter once per use
      const seen = new Set<Id>();
      for (const p of this.fieldParts()) for (const t of p.mods.transitions ?? []) {
        if (!t.counter || seen.has(t.counter) || !this.fieldFilterOk(t, ft.user, undefined, ft.move, ft.type)) continue;
        seen.add(t.counter);
        this.fieldCounters.set(t.counter, (this.fieldCounters.get(t.counter) ?? 0) + (t.add ?? 1));
        if (t.countMessage) this.msg(t.countMessage.replaceAll("{name}", ft.user.name));
      }
    }
    if (tr && tr.delayed) {
      if (tr.message) this.msg(tr.message.replaceAll("{name}", ft.user.name));
      if (tr.counter) this.fieldCounters.delete(tr.counter);
      if (!this.pendingFieldChanges.some((x) => x.tr === tr.src)) this.pendingFieldChanges.push({ tr: tr.src, from: tr.from });
      return;
    }
    if (tr) {
      this.runTransition(tr, tr.from, ft.user);
      return;
    }
    const combo = this.data.fieldCombos.find((c) => c.moves.includes(ft.move.id));
    if (!combo || this.fieldParts().some((p) => p.mods.blocksCombos)) return;
    if ((ft.user.item && combo.blockedByItems?.includes(ft.user.item) && this.usableItem(ft.user)) || (this.terrain && combo.notOver?.includes(this.terrain.id))) return;
    const ext = this.heldOf(ft.user)?.extendsTurns?.[combo.field];
    const turns = (ext !== undefined && combo.extendedTurns !== undefined ? combo.extendedTurns : ext) ?? combo.turns ?? 4;
    if (combo.moves.length === 1) {
      if (this.fieldIs([combo.field])) return;
      if (combo.message) this.msg(combo.message);
      this.setTerrain(combo.field, turns, ft.user);
      return;
    }
    if (this.terrain?.id === combo.field && this.terrain.turns > 0) {
      // either move again while the field it made is up: its turns start over
      this.terrain.turns = turns;
      if (combo.refreshMessage) this.msg(combo.refreshMessage);
      return;
    }
    const other = combo.moves[0] === ft.move.id ? combo.moves[1] : combo.moves[0];
    if (!this.comboMoves.has(other)) {
      this.comboMoves.add(ft.move.id);
      if (combo.firstMessage) this.msg(combo.firstMessage);
      return;
    }
    this.comboMoves.delete(other);
    if (combo.message) this.msg(combo.message);
    this.setTerrain(combo.field, turns, ft.user);
  },
  /** A field that fixes the damage roll (always the highest or lowest) overrides the one rolled. */
  fieldRoll(roll: number): number {
    let r = roll;
    for (const p of this.fieldParts()) if (p.mods.damageRoll) r = p.mods.damageRoll === "max" ? 15 : 0;
    return r;
  },
  /** The battle-wide pseudo effects active now: those started by moves plus those a field keeps up. */
  activePseudo(): Id[] {
    const ids = [...this.pseudo.keys()];
    for (const p of this.fieldParts()) for (const id of p.mods.pseudo ?? []) if (!ids.includes(id)) ids.push(id);
    return ids;
  },
  /** A field blocks the weather from starting. */
  weatherBlocked(id: Id): boolean {
    if (this.allActive().some((c) => { const l = c.fainted ? undefined : c.hooks.liftsWeatherBlock; return l === true || !!l?.includes(id); })) return false;
    return this.fieldParts().some((p) => p.mods.blocksWeather === "all" || p.mods.blocksWeather?.includes(id) || p.mods.endsWeather?.includes(id));
  },
  /** Ends a weather the new field doesn't allow. */
  endBlockedWeather() {
    if (this.weather && this.weatherBlocked(this.weather.id)) {
      this.msg(`The ${this.data.weather.get(this.weather.id)?.name ?? "weather"} stopped.`);
      this.weather = null;
    }
  },
  /** The base field changed: half-done combos and transition counters start again. */
  fieldChanged() {
    this.comboMoves.clear();
    this.fieldCounters.clear();
    this.pendingFieldChanges = [];
  },
  /** Ends the active field: a covered permanent field comes back, else there is none. The overlay stays. */
  endField() {
    const def = this.terrain && this.data.terrains.get(this.terrain.id);
    this.msg(`${def?.name ?? "The field"} faded.`);
    this.terrain = this.fieldLayers.pop() ?? null;
    this.fieldMoveCache.clear();
    this.fieldChanged();
    const back = this.terrain && this.data.terrains.get(this.terrain.id);
    if (back) { this.msg(`The ${back.name} returned.`); this.endBlockedWeather(); }
  },
  /** Applies one field rule to every active creature it covers, fastest first. */
  applyFieldRule(rule: FieldRule, fieldName: string, order: BattleCreature[]) {
    if (rule.weather && !(this.activeWeather && rule.weather.includes(this.activeWeather.id))) return;
    if (rule.whileAbilityActive && !this.allActive().some((o) => !o.fainted && rule.whileAbilityActive!.includes(o.ability) && Object.keys(o.hooks).length)) return;
    const has = (c: BattleCreature, ts?: string[]) => !!ts?.some((t) => c.types.includes(t));
    if (rule.clearHazards) {
      if (!this.sides.some((s) => s.hazards.size > 0)) return;
      for (const s of this.sides) s.hazards.clear();
    }
    // what comes from the ground passes by a creature that is flying, underground or underwater, unless the rule says what it does there
    const inReach = (c: BattleCreature) => { const at = this.hiddenIn(c); return !at || !!rule.invulnerableMultipliers?.[at]; };
    const covered = order.filter((c) => !c.fainted && (!rule.onlyTypes || has(c, rule.onlyTypes)) && (!rule.groundedOnly || (this.isGrounded(c) && inReach(c))) && this.creatureOk(c, rule.creature)
      && (!rule.weakOnly || !rule.typeScaled || this.effectiveness(rule.typeScaled, c) > 1));
    // a message naming the creature is said for each one affected, in place of the default lines
    const each = !!rule.message?.includes("{name}");
    if (rule.message && !each && covered.length) this.msg(rule.message);
    for (const c of covered) {
      if (c.fainted) continue;
      const im = rule.immune;
      if (im && (im.abilities?.includes(c.ability) || im.volatiles?.some((v) => c.volatiles.has(v)) || im.sideConditions?.some((s) => this.ownSide(c).conditions.has(s)))) {
        if (im.message) this.msg(im.message.replaceAll("{name}", c.name));
        continue;
      }
      let said = false;
      const say = () => { if (each && !said) { said = true; this.msg(rule.message!.replaceAll("{name}", c.name)); } };
      if (rule.addVolatile && !c.volatiles.has(rule.addVolatile)) this.addVolatile(c, c, rule.addVolatile);
      const exempt = has(c, rule.exemptTypes);
      if (rule.damagePercent && !exempt) {
        let pct = rule.damagePercent * (rule.typeScaled ? this.effectiveness(rule.typeScaled, c) : 1) * (rule.abilityMultipliers?.[c.ability] ?? 1);
        for (const [v, m] of Object.entries(rule.volatileMultipliers ?? {})) if (c.volatiles.has(v)) pct *= m;
        const ivm = c.locked?.kind === "charge" && c.locked.invulnerable ? rule.invulnerableMultipliers?.[c.locked.invulnerable] : undefined;
        if (ivm) pct *= ivm.multiplier;
        if (pct > 0) {
          if (ivm?.message) this.msg(ivm.message.replaceAll("{name}", c.name));
          else if (each) say(); else if (!rule.message) this.msg(`${c.name} is hurt by the ${fieldName}!`);
          let amt = Math.max(1, Math.floor(c.maxHp * pct));
          if (amt >= c.hp && rule.survivors?.some((f) => this.creatureOk(c, f))) { amt = c.hp - 1; if (amt <= 0) continue; }
          this.applyDamage(c, amt, { indirect: true });
          if (c.fainted) continue;
        }
      }
      if (rule.healPercent && (!rule.healTypes || has(c, rule.healTypes)) && c.hp < c.maxHp) {
        this.heal(c, c.maxHp * rule.healPercent);
        if (each) say(); else this.msg(`${c.name} was restored by the ${fieldName}.`);
      }
      if (rule.clearAllBoosts) {
        this.msg(rule.clearAllBoosts);
        for (const o of this.allActive()) for (const k of Object.keys(o.boosts) as BoostKey[]) o.boosts[k] = 0;
      }
      if (rule.boosts && !exempt) {
        say();
        this.boostMessages = rule.boostMessages ? { c, lines: rule.boostMessages } : null;
        try { this.boost(c, rule.boosts); } finally { this.boostMessages = null; }
      }
      if (rule.status && !exempt && !c.status && chance(this.rng, (rule.statusChance ?? 100) / 100)) { say(); this.inflictStatus(c, rule.status); }
      if (rule.cureStatuses && c.status && rule.cureStatuses.includes(c.status)) { say(); c.status = null; }
      if (rule.removeVolatiles) {
        let any = false;
        for (const v of rule.removeVolatiles) any = c.volatiles.delete(v) || any;
        if (any) say();
      }
    }
  },
  /** Pseudo-weathers toggle: using one while active ends it (room-style). */
  setPseudo(id: Id, turns: number | undefined, toggle = true, allowRefresh = true, source?: BattleCreature) {
    const def = this.data.pseudo.get(id);
    if (!def) return;
    if (toggle && !def.noToggle && this.pseudo.has(id)) { this.pseudo.delete(id); this.msg(`${def.name} ended.`); return; }
    if ((!allowRefresh || def.noToggle) && this.pseudo.has(id)) { this.fail(`${def.name} is already in effect.`); return; }
    let fieldTurns: number | undefined;
    for (const p of this.fieldParts()) fieldTurns = p.mods.pseudoTurns?.[id] ?? fieldTurns;
    this.pseudo.set(id, turns ?? this.randomTurns(id) ?? (source ? this.heldOf(source)?.extendsTurns?.[id] : undefined) ?? fieldTurns ?? def.defaultTurns);
    this.msg(`${def.name} took effect.`);
    const bd = def.bringsDown;
    if (bd) for (const c of this.allActive()) {
      if (c.fainted) continue;
      let down = false;
      if (c.locked?.kind === "charge" && c.locked.invulnerable && bd.invulnerable?.includes(c.locked.invulnerable)) {
        c.locked = null; down = true;
      }
      if (down) this.cancelMove(c);
      if (c.carriedBy) { c.carriedBy = null; down = true; } // back on its feet, and free to act if its turn is still to come
      for (const v of bd.volatiles ?? []) if (c.volatiles.has(v)) { c.volatiles.delete(v); c.volatileSource.delete(v); down = true; }
      if (down) this.msg(bd.message.replaceAll("{name}", c.name));
    }
  },
  /** A random turn count from the field's randomTurns, for weather ("weather"), an overlay ("overlay") or a pseudo-weather id. */
  randomTurns(kind: string): number | undefined {
    const rt = this.fieldParts().find((p) => p.mods.randomTurns)?.mods.randomTurns;
    if (!rt) return undefined;
    const on = kind === "weather" ? rt.weather : kind === "overlay" ? rt.overlays : rt.pseudo?.includes(kind);
    return on ? randInt(this.rng, rt.min, rt.max) : undefined;
  },
  /** The field's swallowsHazards entry for this hazard, if a field part has one. */
  swallowedHazard(hz: Id) {
    for (const p of this.fieldParts()) { const sw = p.mods.swallowsHazards?.[hz]; if (sw) return sw; }
    return undefined;
  },
  /** End of turn: each swallowed hazard acts once on the creatures of its side, then is gone. */
  burstSwallowedHazards(order: BattleCreature[]) {
    for (const side of this.sides) for (const [hz, layers] of [...side.hazards]) {
      const sw = this.swallowedHazard(hz);
      if (!sw) continue;
      side.hazards.delete(hz);
      if (sw.burstMessage) this.msg(sw.burstMessage);
      const rule = sw.byLayer[Math.min(layers, sw.byLayer.length) - 1];
      if (rule) this.applyFieldRule(rule, this.terrain ? this.data.terrains.get(this.terrain.id)?.name ?? "field" : "field", order.filter((c) => c.side === this.sides.indexOf(side)));
    }
  },
  /** After a petrified creature's move: it loses 1/8 of max HP and the first active foe gets that much back. */
  petrifyDrain(c: BattleCreature) {
    if (c.status !== "ptr" || c.fainted || this.moveKoed || c.hooks.magicGuard || c.hooks.unhinderedByStatus) return;
    if (this.fieldParts().some((p) => p.mods.petrifyDrainExempt && this.creatureOk(c, p.mods.petrifyDrainExempt))) return;
    const amt = Math.max(1, Math.floor(c.maxHp / 8));
    this.msg(`${c.name}'s petrification drained its HP!`);
    this.applyDamage(c, amt, { indirect: true });
    const foe = this.foeSide(c).active.find((f): f is BattleCreature => !!f && !f.fainted);
    if (!foe || foe.hp >= foe.maxHp) return;
    let mult = this.drainBoost(foe);
    for (const p of this.fieldParts()) mult *= p.mods.petrifyHealMultiplier ?? 1;
    this.heal(foe, mult === 1 ? amt : Math.round(amt * mult));
  },
  /** A field lets this volatile stay without its needsStatus (waivesStatusFor). */
  statusWaived(v: Id): boolean {
    return this.fieldParts().some((p) => !!p.mods.waivesStatusFor?.includes(v));
  },
});
