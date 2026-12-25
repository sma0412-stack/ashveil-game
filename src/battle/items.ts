/** Held items, berries, items from the bag, catching and running away. */
import { type Creature, calcStats } from "../core/creature";
import { frac, rootSpecies } from "../core/forms";
import { chance, randInt } from "../core/rng";
import type { BoostKey, FieldSeedEffect, Id, ItemDef, MoveDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { Side } from "./types";
import { part } from "./util";

export const items = part({
  /** A held berry can be eaten now (no foe with Unnerve); non-berries always can be used. */
  canEatBerry(c: BattleCreature): boolean {
    if (!this.heldOf(c)?.berry) return true;
    return !this.foeSide(c).active.some((f) => f && !f.fainted && f.hooks.blocksFoeBerries);
  },
  /** The HP fraction at which a pinch item fires for this holder (Gluttony moves 1/4 up to 1/2 for berries). */
  pinchAt(c: BattleCreature, below: number): number {
    return c.hooks.earlyPinchBerries && this.heldOf(c)?.berry && frac(below) <= 0.25 ? 0.5 : frac(below);
  },
  berryMult(c: BattleCreature) { return c.hooks.berryEffectMultiplier ?? 1; },
  /** Removes the held item; for a berry, remembers it and applies eating bonuses (Cheek Pouch, Cud Chew). */
  consumeItem(c: BattleCreature) {
    const id = c.item;
    const berry = !!this.heldOf(c)?.berry;
    c.item = null;
    if (id) { c.lastConsumed = id; c.itemUsedTurn = this.thisTurn(); }
    if (id && this.allyOf(c)?.hooks.passesItemToAlly && !this.symbiosisQueue.includes(c)) this.symbiosisQueue.push(c);
    if (!id || !berry) return;
    c.lastBerry = id;
    c.ateBerry = true;
    if (c.hooks.reuseBerry) c.cudChew = { item: id, due: this.turn + 1 };
    if (c.hooks.berryHealBonus && !c.fainted && c.hp < c.maxHp) {
      this.heal(c, Math.floor(c.maxHp * c.hooks.berryHealBonus));
      this.msg(`[${this.abilityName(c)}] ${c.name} restored HP.`);
    }
  },
  /** berriesHitFoe: the holder eats its berry, and the foe gets the worst of it. False if c isn't one of them. */
  spoils(c: BattleCreature): boolean {
    const id = c.item;
    if (!id || !c.hooks.berriesHitFoe || !this.heldOf(c)?.berry) return false;
    this.msg(`${c.name} ate its ${this.data.getItem(id).name}!`);
    this.consumeItem(c);
    this.applyBerry(c, id);
    return true;
  },
  /** What a berry eaten by a holder of berriesHitFoe does, turned around, to the foe across from it. */
  spoiledBerry(c: BattleCreature, id: Id): void {
    const h = this.fieldHeld(id), foes = this.foeSide(c).active, f = foes[this.ownSide(c).active.indexOf(c)] ?? foes.find((x) => x && !x.fainted);
    if (!h || !f || f.fainted) return;
    const m = this.berryMult(c), ph = h.pinchHeal, down = (st: Partial<Record<BoostKey, number>>) => Object.fromEntries(Object.entries(st).map(([k, v]) => [k, -v * m]));
    this.msg(`[${this.abilityName(c)}] The berry had the opposite effect on ${f.name}!`);
    const cure = h.curesStatus, passes = c.status;
    if (passes && (cure === true || (Array.isArray(cure) && cure.includes(passes))) && !f.status && !this.statusImmune(f, passes, c)) this.inflictStatus(f, passes, c);
    for (const v of h.curesVolatiles ?? []) if (c.volatiles.has(v) && !f.volatiles.has(v)) this.addVolatile(c, f, v);
    if (h.pinchStats?.stats) this.boost(f, down(h.pinchStats.stats), c);
    if (h.pinchStats?.randomStat) {
      const open = (["atk", "def", "spa", "spd", "spe"] as BoostKey[]).filter((k) => f.boosts[k] > -6);
      if (open.length) this.boost(f, { [open[randInt(this.rng, 0, open.length - 1)]]: -h.pinchStats.randomStat * m }, c);
    }
    if (h.onHitStats) this.boost(f, down(h.onHitStats.stats), c);
    const lost = ph?.amount !== undefined ? ph.amount * m : f.maxHp * (frac(ph?.healPercent ?? 0) + (h.superEffectiveHeal ?? 0)) * m;
    if (lost > 0) this.applyDamage(f, Math.max(1, Math.floor(lost)), { indirect: true });
  },
  /** The effect of eating a berry outside its normal trigger (Cud Chew). */
  eatBerryAgain(c: BattleCreature, id: Id) {
    if (!this.fieldHeld(id) || c.fainted) return;
    this.msg(`[${this.abilityName(c)}] ${c.name} ate its ${this.data.items.get(id)!.name} again!`);
    this.applyBerry(c, id);
  },
  /** A berry's effect whatever its usual trigger: eaten again (Cud Chew), stolen (Bug Bite) or at Teatime. The caller prints what was eaten. */
  applyBerry(c: BattleCreature, id: Id) {
    const h = this.fieldHeld(id);
    if (!h || c.fainted) return;
    if (c.hooks.berriesHitFoe) { this.spoiledBerry(c, id); return; }
    const m = this.berryMult(c);
    const scaled = (st: Partial<Record<BoostKey, number>>) => Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v * m]));
    if (h.pinchHeal) {
      this.healMI(c, h.pinchHeal.amount !== undefined ? h.pinchHeal.amount * m : c.maxHp * frac(h.pinchHeal.healPercent ?? 0) * m);
      if (h.pinchHeal.confuseIfLowers && this.data.natures.get(c.ref.nature)?.minus === h.pinchHeal.confuseIfLowers && !c.volatiles.has("confusion")) this.addVolatile(c, c, "confusion");
    }
    if (h.superEffectiveHeal) this.healMI(c, c.maxHp * h.superEffectiveHeal * m);
    if (h.pinchStats?.stats) this.boost(c, scaled(h.pinchStats.stats));
    if (h.pinchStats?.randomStat) {
      const open = (["atk", "def", "spa", "spd", "spe"] as BoostKey[]).filter((k) => c.boosts[k] < 6);
      if (open.length) this.boost(c, { [open[Math.floor(this.rng.next() * open.length)]]: h.pinchStats.randomStat * m });
    }
    if (h.onHitStats) this.boost(c, scaled(h.onHitStats.stats));
    if (h.pinchVolatile && !c.volatiles.has(h.pinchVolatile.volatile)) this.addVolatile(c, c, h.pinchVolatile.volatile);
    if (h.ppRestore) {
      const slot = c.ref.moves.find((x) => x.pp === 0) ?? c.ref.moves.find((x) => x.pp < x.maxPp);
      if (slot) { slot.pp = Math.min(slot.maxPp, slot.pp + h.ppRestore); this.msg(`${c.name} restored ${this.data.getMove(slot.id).name}'s PP!`); }
    }
    const cure = h.curesStatus;
    if (c.status && (cure === true || (Array.isArray(cure) && cure.includes(c.status)))) { c.status = null; this.msg(`${c.name} was cured of its status!`); }
    for (const v of h.curesVolatiles ?? []) if (c.volatiles.has(v)) this.endVolatile(c, v);
  },
  heldOf(c: BattleCreature) {
    if (c.away) return undefined;
    if (c.item && c.volatiles.size && this.hasVolatileWith(c, (d) => !!d.suppressesItem)) return undefined;
    if (c.item && this.pseudo.size && [...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.suppressesItems)) return undefined;
    const h = c.item ? this.fieldHeld(c.item) : undefined;
    if (h && !h.ignoresKlutz && c.hooks.klutz) return undefined;
    if (h?.species) {
      // a copy of that species doesn't count, only the creature itself
      const sp = c.transformed ? this.data.getSpecies(c.preTransformForm) : c.species;
      if (c.transformed && h.notWhenTransformed) return undefined;
      if (!h.species.some((id) => id === sp.id || id === sp.baseSpecies || (sp.baseDexId != null && id === String(sp.baseDexId)))) return undefined;
    }
    return h;
  },
  /** Consumable pinch heal (checked after HP drops). */
  checkPinchHeal(c: BattleCreature) {
    const held = this.heldOf(c);
    const h = held?.pinchHeal, ps = held?.pinchStats, pv = held?.pinchVolatile;
    if (c.fainted || !this.canEatBerry(c)) return;
    if (h && (c.healsWait || this.healBlocked(c))) return;
    if (h && c.hp <= c.maxHp * this.pinchAt(c, h.belowPercent)) {
      if (this.spoils(c)) return;
      const name = this.data.items.get(c.item!)!.name, m = held?.berry ? this.berryMult(c) : 1;
      this.consumeItem(c);
      this.healMI(c, h.amount !== undefined ? h.amount * m : c.maxHp * frac(h.healPercent ?? 0) * m);
      this.msg(`${c.name} restored HP using its ${name}!`);
      if (h.confuseIfLowers && this.data.natures.get(c.ref.nature)?.minus === h.confuseIfLowers && !c.volatiles.has("confusion")) this.addVolatile(c, c, "confusion");
    } else if (ps && c.hp <= c.maxHp * this.pinchAt(c, ps.belowPercent)) {
      if (this.spoils(c)) return;
      const name = this.data.items.get(c.item!)!.name, m = this.berryMult(c);
      this.consumeItem(c);
      this.msg(`${c.name} used its ${name}!`);
      if (ps.stats) this.boost(c, Object.fromEntries(Object.entries(ps.stats).map(([k, v]) => [k, v * m])));
      if (ps.randomStat) {
        const open = (["atk", "def", "spa", "spd", "spe"] as BoostKey[]).filter((k) => c.boosts[k] < 6);
        if (open.length) this.boost(c, { [open[Math.floor(this.rng.next() * open.length)]]: ps.randomStat * m });
      }
    } else if (pv && c.hp <= c.maxHp * this.pinchAt(c, pv.belowPercent) && !c.volatiles.has(pv.volatile)) {
      const name = this.data.items.get(c.item!)!.name;
      this.consumeItem(c);
      this.msg(`${c.name} used its ${name}!`);
      this.addVolatile(c, c, pv.volatile);
    }
  },
  /** Items that fire as soon as a field or pseudo-weather is up (terrain seeds, Room Service). */
  /** An item that ends conditions of its holder (Mental Herb, Persim Berry): it is used up and ends every one of them it can. */
  cureVolatiles(c: BattleCreature): void {
    const cures = this.heldOf(c)?.curesVolatiles?.filter((v) => c.volatiles.has(v));
    if (!cures?.length || !this.canEatBerry(c) || this.spoils(c)) return;
    this.msg(`${c.name} used its ${this.data.getItem(c.item!).name}!`);
    this.consumeItem(c);
    for (const v of cures) this.endVolatile(c, v);
  },
  activationItems() {
    const fields = [this.terrain?.id, this.overlay?.id];
    for (const c of this.allActive()) {
      const bh = c.hooks.boostHighestStat;
      if (bh && !c.boosterActive && this.heldOf(c)?.boostsHighestStat && !this.condOk(c, bh)) {
        this.msg(`${c.name} used its ${this.data.getItem(c.item!).name} to activate its ${this.abilityName(c)}!`);
        this.consumeItem(c);
        c.boosterActive = true;
        this.syncBestStat(c);
      }
      const fs = this.heldOf(c)?.fieldSeeds;
      const seedField = fs && [this.terrain?.id, this.overlay?.id].find((f) => f && fs[f]);
      if (seedField) { this.useFieldSeed(c, fs[seedField]); continue; }
      const w = this.heldOf(c)?.whenActive;
      if (!w || !(w.fields?.some((f) => fields.includes(f)) || w.pseudo?.some((p) => this.pseudo.has(p)))) continue;
      this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} activated!`);
      this.consumeItem(c);
      this.boost(c, w.stats);
    }
  },
  /** A field seed (Rejuvenation) goes off: it is used up and its effect for this field is applied to the holder. */
  useFieldSeed(c: BattleCreature, s: FieldSeedEffect) {
    const name = this.data.getItem(c.item!).name;
    this.msg(`${c.name}'s ${name} activated!`);
    this.consumeItem(c);
    if (s.rule) this.applyFieldRule(s.rule, name, [c]);
    if (s.types && !c.fainted) { c.setTypes(s.types); this.msg(`${c.name} became ${s.types.join("/")} type!`); }
    if (s.ability && !c.fainted) { this.changeAbility(c, s.ability); this.msg(`${c.name}'s ability became ${this.abilityName(c)}!`); }
    for (const id of s.moves ?? []) if (!c.fainted && this.data.moves.has(id)) this.applyEffects(c, this.data.getMove(id), [c], new Set(), 0);
    if (s.effects?.length && !c.fainted) this.applyEffects(c, { ...this.fallbackMove, id: "field-seed", category: "status", onHitEffects: s.effects }, [c], new Set(), 0);
    for (const h of s.hazardsBothSides ?? []) {
      const def = this.data.hazards.get(h);
      if (!def) continue;
      for (const side of this.sides) if (!side.hazards.has(h)) side.hazards.set(h, 1);
      this.msg(`${def.name} was laid on both sides!`);
    }
    if (s.recharge && !c.fainted) c.volatiles.set("recharge", 2);
    const at = this.fieldParts()[0];
    if (s.change && at && (s.change.to !== undefined || this.stageTarget(s.change) !== null)) this.runTransition(s.change, at, c);
  },
  /** Blunder Policy style: the holder's move missed on accuracy. */
  missItem(user: BattleCreature) {
    this.queueStageEvent("miss");
    const st = this.heldOf(user)?.onMissStats;
    if (!st || user.fainted) return;
    this.msg(`${user.name}'s ${this.data.getItem(user.item!).name} activated!`);
    this.consumeItem(user);
    this.boost(user, st);
  },
  /** Throat Spray style: the holder used a move with the item's flag that hit. */
  afterMoveItem(user: BattleCreature, move: MoveDef) {
    const am = this.heldOf(user)?.afterMoveStats;
    if (am && !user.fainted && move.flags.includes(am.flag)) {
      this.msg(`${user.name}'s ${this.data.getItem(user.item!).name} activated!`);
      this.consumeItem(user);
      this.boost(user, am.stats);
    }
    const ha = user.hooks.afterMoveStats;
    if (ha && !user.fainted && move.flags.includes(ha.flag)) this.boost(user, ha.stats);
  },
  runSymbiosis() {
    while (this.symbiosisQueue.length) {
      const c = this.symbiosisQueue.shift()!;
      const g = this.allyOf(c);
      if (!g || g.fainted || c.fainted || c.item || !g.item || !g.hooks.passesItemToAlly || !this.itemRemovable(g, c)) continue;
      c.item = g.item; g.item = null;
      this.msg(`[${this.abilityName(g)}] ${g.name} shared its ${this.data.getItem(c.item).name} with ${c.name}!`);
    }
  },
  /** Items the holders of afterBattleItem abilities found, for the game to give them once the battle is over (Pickup, Honey Gather). */
  afterBattleFinds(): { creature: Creature; item: Id }[] {
    const out: { creature: Creature; item: Id }[] = [];
    for (const c of this.sides[0].party) {
      const ab = c.hooks.afterBattleItem;
      if (!ab || c.ref.item || !ab.items.length) continue;
      const p = ab.chance ?? (ab.chancePerTenLevels ?? 0) * Math.ceil(c.ref.level / 10);
      if (!chance(this.rng, Math.min(1, p))) continue;
      const item = ab.items.length === 1 ? ab.items[0] : ab.items[randInt(this.rng, 0, ab.items.length - 1)];
      if (this.data.items.has(item)) out.push({ creature: c.ref, item });
    }
    return out;
  },
  /** taker takes from's item (Pickpocket, Magician); Sticky Hold and unremovable items stop it. */
  stealItem(taker: BattleCreature, from: BattleCreature) {
    if (taker.item || taker.fainted || !this.itemTakeable(taker, from, true)) return;
    taker.item = from.item;
    from.item = null;
    this.msg(`${taker.name} stole ${from.name}'s ${this.data.items.get(taker.item!)?.name ?? taker.item}!`);
  },
  /** The holder's item definition unless something switches items off (Klutz, Embargo, Magic Room). */
  usableItem(c: BattleCreature): ItemDef | undefined {
    if (!c.item || c.hooks.klutz || this.hasVolatileWith(c, (d) => !!d.suppressesItem)) return undefined;
    if (this.pseudo.size && [...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.suppressesItems)) return undefined;
    return this.data.items.get(c.item);
  },
  /**
   * The held item can come off its holder; `to`: who would hold it next. What is made for a species stays with it and can't be
   * given to it either (a Plate, a Mega Stone, a Crest); Z-Crystals never move.
   */
  itemRemovable(c: BattleCreature, to?: BattleCreature): boolean {
    const it = c.item ? this.data.items.get(c.item) : undefined;
    if (!it || it.zCrystal || it.crest?.some((k) => k.species.includes(c.formId) || (!!to && k.species.includes(to.formId)))) return false;
    const of = it.megaStone ? [rootSpecies(this.data.species, String(it.megaStone.baseForm))] : it.held?.stuckTo;
    return !of || (!of.includes(c.rootId) && !(to && of.includes(to.rootId)));
  },
  useItem(side: Side, itemId: Id, partyIndex: number) {
    const item = this.data.getItem(itemId);
    const c = side.party[partyIndex];
    if (!c || !item.heal) return;
    if (item.heal.revive) {
      // only a fainted creature that is not holding a place on the field
      if (!c.fainted || side.active.includes(c)) { this.msg("It won't have any effect."); return; }
      c.hp = Math.max(1, Math.floor(c.maxHp * (item.heal.percent ?? 0.5)));
      c.status = null;
      this.msg(`${c.name} was revived!`);
      return;
    }
    if (c.fainted) { this.msg("It won't have any effect."); return; }
    if (item.heal.hp) this.heal(c, item.heal.hp);
    if (item.heal.percent) this.heal(c, c.maxHp * item.heal.percent);
    if (item.heal.cureStatus) c.status = null;
    this.msg(`Used ${item.name} on ${c.name}.`);
  },
  /** Simplified capture: chance = (3M - 2H) * catchRate * ballRate * statusBonus / (3M * 255). */
  captureChance(target: BattleCreature, ballRate: number): number {
    const cr = target.species.catchRate ?? 45;
    const statusBonus = target.status === "slp" || target.status === "frz" ? 2.5 : target.status ? 1.5 : 1;
    const a = ((3 * target.maxHp - 2 * target.hp) * cr * ballRate * statusBonus) / (3 * target.maxHp);
    return Math.min(1, a / 255);
  },
  tryCapture(_user: BattleCreature, itemId: Id) {
    if (!this.opts.wild) { this.msg("You can't capture another trainer's creature!"); return; }
    const target = this.sides[1].active.find((c) => c && !c.fainted);
    const rate = this.data.getItem(itemId).capture?.rate ?? 1;
    if (!target) return;
    if (target.boss && !target.boss.capturable) { this.msg("It can't be caught!"); return; }
    if (target.shields > 0) { this.msg(`${target.name} is shielded and can't be caught yet!`); return; }
    if (this.rng.next() < this.captureChance(target, rate)) {
      this.msg(`Caught! ${target.name.replace("Foe ", "")} joined you.`);
      target.ref.item = target.item; // a knocked-off or used-up item stays gone
      target.resetOnSwitchOut();
      if (target.boss) this.releaseBoss(target);
      this.captured = target.ref;
      this.finish(); this.winner = 0;
    } else { this.msg("Oh no! It broke free!"); this.failedBall ??= itemId; }
  },
  /** A caught boss keeps its level and nickname but loses battle-only boss changes. */
  releaseBoss(c: BattleCreature) {
    if (c.originalMoves) c.ref.moves = c.originalMoves;
    c.ref.item = null;
    c.ref.evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    c.ref.hp = Math.min(c.ref.hp, calcStats(this.data, c.ref).hp);
  },
  tryRun(c: BattleCreature) {
    if (!this.opts.wild) { this.msg("There's no running from a trainer battle!"); return; }
    if (this.isBossBattle) { this.msg("You can't run from this fight!"); return; }
    if (!c.hooks.alwaysEscape && !this.heldOf(c)?.alwaysEscape && !this.canSwitchOut(c)) { this.msg("Can't escape!"); return; }
    const foe = this.sides[1].active.find((x) => x && !x.fainted);
    // the games' escape formula: faster always escapes; otherwise odds grow with each failed attempt
    this.runAttempts++;
    const odds = foe ? Math.floor((this.speed(c) * 128) / Math.max(1, this.speed(foe))) + 30 * (this.runAttempts - 1) : 256;
    if (!foe || c.hooks.alwaysEscape || this.heldOf(c)?.alwaysEscape || this.speed(c) >= this.speed(foe) || odds > 255 || randInt(this.rng, 0, 255) < odds) {
      this.msg("Got away safely!"); this.fled = true; this.finish();
    } else this.msg("Couldn't get away!");
  },
});
