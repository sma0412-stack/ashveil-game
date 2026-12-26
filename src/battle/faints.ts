/** Losing HP, boss shields, fainting, experience and the end of the battle. */
import { calcStats, evYieldOf, gainEvs, gainExp } from "../core/creature";
import { frac } from "../core/forms";
import { chance } from "../core/rng";
import type { BoostKey, BossEffect, BossSideChange, MoveDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { Side } from "./types";
import { BOOST_KEYS, NEGATIVE_VOLATILES, VOLATILE_ALIASES, part, zeroBoosts } from "./util";

export const faints = part({
  /**
   * Applies damage. Returns HP actually removed. Overflow past current HP is always discarded.
   * Order: what lets the target hold on first, then boss shields, then normal HP loss.
   * source: whose move it was; selfHit: it struck itself in its confusion, which counts as a move without a category.
   */
  applyDamage(target: BattleCreature, amount: number, opts: { indirect?: boolean; source?: BattleCreature; category?: "physical" | "special" | "status"; selfHit?: boolean } = {}): number {
    if (amount <= 0 || target.fainted) return 0;
    if (opts.indirect && target.hooks.magicGuard) return 0;
    const byMove = !!opts.selfHit || (!!opts.source && !opts.indirect);
    const decoy = target.hooks.decoy;
    if (byMove && (opts.selfHit ? !!decoy && !target.decoyUsed && !decoy.category : this.decoyHolds(opts.source, target, opts.category))) {
      target.decoyUsed = target.decoyBreaking = true;
      this.msg(target.hooks.decoy!.message.replace(/\{name\}/g, target.name));
      return 0;
    }
    let amt = Math.min(Math.floor(amount), target.hp);
    if (byMove && amt >= target.hp && target.hp === target.maxHp && this.defHooks(opts.source, target).sturdy) {
      amt = target.hp - 1;
      const sm = this.defHooks(opts.source, target).sturdyMessage;
      this.msg(sm ? sm.replaceAll("{name}", target.name) : `[${this.hookName(target, "sturdy")}] ${target.name} endured the hit!`);
    }
    if (byMove && amt >= target.hp && this.hasVolatileWith(target, (d) => !!d.endure)) {
      amt = target.hp - 1;
      this.msg(`${target.name} endured the hit!`);
    }
    const once = byMove && !target.enduredOnce && amt >= target.hp ? this.defHooks(opts.source, target).enduresOnce : undefined;
    if (once) {
      amt = target.hp - 1;
      target.enduredOnce = true;
      this.msg(once.message.replaceAll("{name}", target.name));
    }
    const held = this.heldOf(target) ? this.data.items.get(target.item!) : undefined;
    if (byMove && amt >= target.hp && target.hp === target.maxHp && held && this.heldOf(target)?.surviveAtFullHp) {
      amt = target.hp - 1;
      target.item = null;
      this.msg(`${target.name} hung on using its ${held.name}!`);
    }
    const sc = held ? this.heldOf(target)?.surviveChance : undefined;
    if (sc && byMove && amt >= target.hp && chance(this.rng, sc / 100)) {
      amt = target.hp - 1;
      this.msg(`${target.name} hung on using its ${held!.name}!`);
    }
    if (amt > 0) {
      target.damagedThisTurn = true;
      if (opts.source && !opts.indirect) target.hitBy.add(opts.source);
      if (target.stored && opts.source && !opts.indirect && opts.source !== target) { target.stored.damage += amt; target.stored.from = opts.source; }
      if (opts.source && !opts.indirect && opts.category && opts.source.side !== target.side) {
        const cat = opts.category;
        if (!target.sprung && this.hasVolatileWith(target, (d) => !!d.springsOnHit?.categories.includes(cat as "physical"))) {
          target.sprung = true;
          const q = this.turnQueue, at = q ? q.findIndex((x, i) => i > this.turnPos && x.c === target) : -1;
          if (q && at >= 0) this.actNext(q[at]);
        }
      }
    }
    if (target.shields > 0) {
      const eff = this.breakEffect(target);
      const floorHp = Math.round(target.maxHp * frac(eff?.threshold ?? 0));
      if (target.hp - amt <= floorHp) {
        const removed = Math.max(0, target.hp - floorHp);
        this.breakShield(target, eff);
        return removed;
      }
    }
    const before = target.hp;
    target.hp = target.hp - amt;
    const dealt = before - target.hp;
    const struck = !!opts.source && !opts.indirect && opts.source !== target;
    if (target.fainted) this.goDown(target, struck ? opts.source : undefined);
    else this.checkThreshold(target);
    return dealt;
  },
  /** The effect for the shield that would break next. */
  breakEffect(c: BattleCreature): BossEffect | undefined {
    return c.boss?.onBreak?.[String(c.shields)] ?? c.boss?.onBreak?.["*"];
  },
  breakShield(c: BattleCreature, eff: BossEffect | undefined) {
    c.hp = c.maxHp;
    c.shields--;
    this.msg(`${c.name}'s shield shattered! (${c.shields} left)`);
    if (eff) this.applyBossEffect(c, eff);
    const h = c.boss?.helpers;
    if (h && (c.nextCall || c.helpersCame || h.from === undefined || (typeof h.from === "number" && c.shields <= h.from))) this.callers.push({ c, counts: true });
    if (!c.fainted) this.checkThreshold(c);
  },
  bossImmune(target: BattleCreature, move: MoveDef): boolean {
    if (!target.boss?.immunities?.moves?.includes(move.id)) return false;
    this.fail(`${target.name} resisted the attack!`);
    return true;
  },
  bossSideChange(side: Side, ch: BossSideChange) {
    const hz = this.data.hazards.get(ch.id);
    if (hz) {
      const cur = side.hazards.get(ch.id) ?? 0;
      side.hazards.set(ch.id, Math.min(hz.maxLayers, cur + (ch.layers ?? 1)));
      this.msg(`${hz.name} surrounded ${side.id === 0 ? "your" : "the opposing"} side!`);
      return;
    }
    const sc = this.data.sideConditions.get(ch.id);
    if (!sc) return;
    side.conditions.set(ch.id, ch.turns ?? sc.defaultTurns);
    this.msg(`${sc.name} took hold on ${side.id === 0 ? "your" : "the opposing"} side!`);
    if ((sc.speedMultiplier ?? 1) > 1) {
      for (const a of side.active) if (a && !a.fainted) this.catchTailwind(a);
    }
  },
  /** Applies a boss effect (on entry or on a shield break), in BossEffect field order. */
  applyBossEffect(c: BattleCreature, e: BossEffect) {
    const foes = () => this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
    const own = () => this.ownSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
    if (e.message) this.msg(e.message.replace(/\{name\}|\{1\}/g, c.name));
    if (e.terrain) this.setTerrain(e.terrain, e.terrainTurns, undefined, true);
    for (const v of e.bossVolatiles ?? []) { c.volatiles.delete(v.volatile); this.addVolatile(c, c, v.volatile, v.turns); }
    for (const v of e.foeVolatiles ?? []) for (const f of foes()) this.addVolatile(c, f, v.volatile, v.turns);
    if (e.form) {
      const id = c.resolveForm(e.form);
      if (id && id !== c.formId) {
        c.settleForm(id, true, false); // a boss's next form keeps its HP percentage
        this.msg(`${c.name} transformed into ${c.species.name}!`);
      }
    }
    if (e.ability) {
      this.changeAbility(c, e.ability);
      this.msg(`${c.name} gained ${this.data.abilities.get(e.ability)?.name ?? e.ability}!`);
      this.runSwitchInAbility(c);
    }
    if (e.weather) this.setWeather(e.weather, e.weatherTurns);
    if (e.cureStatus && c.status) { c.status = null; this.msg(`${c.name} recovered from its status!`); }
    if (e.clearVolatiles) {
      const list = e.clearVolatiles === true ? NEGATIVE_VOLATILES : e.clearVolatiles;
      let any = false;
      for (const v of list) any = c.volatiles.delete(VOLATILE_ALIASES[v] ?? v) || any;
      if (any) this.msg(`${c.name} cleared itself of negative effects!`);
    }
    if (e.clearStatDrops) {
      for (const k of BOOST_KEYS) if (c.boosts[k] < 0) c.boosts[k] = 0;
      this.msg(`${c.name} cleared itself of stat drops!`);
    }
    if (e.resetStats) {
      c.boosts = zeroBoosts();
      this.msg(`${c.name} cleared itself of stat changes!`);
    }
    if (e.foeStatus) for (const f of foes()) this.inflictStatus(f, e.foeStatus);
    if (e.bossSideStatus) for (const f of own()) this.inflictStatus(f, e.bossSideStatus);
    for (const ch of e.foeSide ?? []) this.bossSideChange(this.foeSide(c), ch);
    for (const ch of e.bossSide ?? []) this.bossSideChange(this.ownSide(c), ch);
    if (e.pseudo) this.setPseudo(e.pseudo, e.pseudoTurns, false);
    if (e.types) { c.setTypes(e.types); this.msg(`${c.name} became ${e.types.join("/")} type!`); }
    if (e.moves) {
      c.originalMoves ??= c.ref.moves.map((m) => ({ ...m }));
      c.ref.moves = e.moves.map((id) => { const pp = this.data.getMove(id).pp; return { id, pp, maxPp: pp }; });
      this.msg(`${c.name} changed its moves!`);
    }
    if (e.item !== undefined) {
      c.item = e.item;
      if (e.item) this.msg(`${c.name} is now holding ${this.data.items.get(e.item)?.name ?? e.item}!`);
    }
    if (e.bossStats) this.boost(c, e.bossStats);
    if (e.foeStats) for (const f of foes()) this.boost(f, e.foeStats, c);
  },
  /** c's HP has run out. */
  goDown(c: BattleCreature, by?: BattleCreature) {
    c.falling = true;
    this.faintQueue.push({ c, by });
    if (!this.faintHold) this.processFaints();
  },
  /** Deals with the creatures that have run out of HP, in the order they did: Destiny Bond, Soul-Heart, exp and so on, then Moxie-type boosts once for all of them. */
  processFaints() {
    const downed: { c: BattleCreature; by?: BattleCreature }[] = [];
    while (this.faintQueue.length) {
      const { c, by } = this.faintQueue.shift()!;
      if (this.getsUp(c)) continue;
      // only a move being used right now is answered, not one from turns ago that lands (Future Sight)
      const killer = by && by !== c && this.fieldTrigger?.user === by ? by : undefined;
      const takesDown = !!killer && killer.side !== c.side && this.hasVolatileWith(c, (d) => !!d.faintTakesAttacker);
      const grudge = !!killer && this.hasVolatileWith(c, (d) => !!d.faintDrainsPp);
      this.onFaint(c);
      if (takesDown && !killer!.fainted) { this.msg(`${c.name} took its attacker down with it!`); this.faintSelf(killer!); }
      const ft = this.fieldTrigger;
      if (grudge && ft?.user === killer && !killer!.fainted) {
        const slot = killer!.ref.moves.find((x) => x.id === ft!.move.id);
        if (slot && this.takePp(slot, slot.pp) > 0) { this.msg(`${killer!.name}'s ${ft!.move.name} lost all its PP due to the grudge!`); }
      }
      downed.push({ c, by });
    }
    if (downed.length) this.koRewards(downed);
  },
  /** The first time a creature with revivesOnce goes down it gets up again, healed. */
  getsUp(c: BattleCreature): boolean {
    let r = this.data.abilities.get(c.ref.ability)?.hooks?.revivesOnce;
    if (!r || c.revived) return false;
    for (const p of this.fieldParts()) r = p.mods.abilityOverrides?.[c.ref.ability]?.revivesOnce ?? r;
    const form = r.form ? c.resolveForm(r.form) : null;
    if (r.form && !form) return false;
    c.revived = true;
    c.falling = false;
    if (form && form !== c.formId) c.settleForm(form, false);
    c.status = null;
    c.hp = Math.max(1, Math.floor(c.maxHp * frac(r.healPercent ?? 1)));
    if (r.restoresStats) for (const k of BOOST_KEYS) if (c.boosts[k] < 0) c.boosts[k] = 0;
    this.msg((r.message ?? "{name} went down... and got up again!").replaceAll("{name}", c.name));
    return true;
  },
  /** What a creature gets for striking others down: Moxie-type boosts scaled by how many went down together, and a field's koBoost for each. */
  koRewards(downed: { c: BattleCreature; by?: BattleCreature }[]) {
    const src = downed[downed.length - 1].by, n = downed.length;
    let ko = src && !src.fainted && src.isActive ? src.hooks.onKO : undefined;
    // the one time isn't used up while none of the stats can rise
    if (ko?.once) { if (src!.koBoosted || (ko.stats && !(Object.keys(ko.stats) as BoostKey[]).some((k) => src!.boosts[k] < 6))) ko = undefined; else src!.koBoosted = true; }
    if (ko?.stats) this.boost(src!, ko.once ? ko.stats : Object.fromEntries(Object.entries(ko.stats).map(([k, v]) => [k, v! * n])));
    if (ko?.highestStat) this.boost(src!, { [this.highestStat(src!)]: ko.highestStat * n });
    if (ko?.healPercent && src!.hp < src!.maxHp && !this.healBlocked(src!)) {
      this.heal(src!, Math.floor(src!.maxHp * ko.healPercent) * n);
      this.msg(`[${this.hookName(src!, "onKO")}] ${src!.name} restored HP.`);
    }
    let kb = 0;
    for (const p of this.fieldParts()) kb += p.mods.koBoost ?? 0;
    if (kb) for (const { c, by } of downed) if (by && !by.fainted && by.isActive) this.boost(by, { [this.highestStat(c)]: kb });
  },
  onFaint(c: BattleCreature) {
    c.falling = false;
    this.lastFainted = c;
    this.msg(`${c.name} fainted!`);
    this.endGas(c, this.gasOf(c));
    this.primalCheck(c);
    this.freeCarried(c, true);
    this.releaseHeld(c);
    c.carriedBy = null;
    if (c.commandedBy) { c.commandedBy.commanding = null; c.commandedBy = null; }
    if (c.commanding) { c.commanding.commandedBy = null; c.commanding = null; }
    c.terastallized = null;
    if (c.ref.hyper) c.ref.hyper = false;
    this.sides[c.side].lastFaintTurn = this.turn;
    c.status = null;
    c.boosts = zeroBoosts(); // an attack of its that is still to land goes without them (Future Sight)
    for (const o of this.allActive()) if (o !== c && o.hooks.onAnyFaint) this.boost(o, o.hooks.onAnyFaint.stats);
    const heir = this.allyOf(c);
    if (heir?.hooks.inheritsAllyAbility && !this.data.abilities.get(c.ability)?.hooks?.cantBeCopied && heir.ability !== c.ability) {
      heir.takeAbility(c.ability);
      this.msg(`${heir.name} took over ${c.name}'s ${this.abilityName(heir)}!`);
      this.runSwitchInAbility(heir);
    }
    if (c.side === 1) this.awardExp(c);
  },
  awardExp(defeated: BattleCreature) {
    const base = defeated.baseExp;
    const amount = Math.floor((base * defeated.ref.level) / 7 * (this.opts.wild ? 1 : 1.5));
    const evYield = evYieldOf(this.data, defeated.formId);
    // everyone who battled this foe gets full exp; with Exp. Share the rest of the party gets half
    for (const c of this.sides[0].party) {
      if (c.fainted || !c.mine) continue;
      const share = defeated.facedBy.has(c.partyIndex) ? amount : this.opts.expShare ? Math.floor(amount / 2) : 0;
      if (share <= 0) continue;
      // effort values first (as in the games), from everyone who earns exp, even at the level cap
      gainEvs(this.data, c.ref, evYield);
      // a transformed creature learns moves into its own set, and only its HP grows: the copied stats stay
      const copied = c.savedMoves ? c.ref.moves : null;
      if (copied) c.ref.moves = c.savedMoves!;
      const r = gainExp(this.data, c.ref, share, this.levelCap);
      if (copied) c.ref.moves = copied;
      if (r.levelsGained > 0) {
        c.stats = c.transformed ? { ...c.stats, hp: calcStats(this.data, c.ref, c.preTransformForm).hp } : c.statsAs(c.formId);
        this.msg(`${c.name} grew to level ${c.ref.level}!`);
      }
      r.learned.forEach((m) => this.msg(`${c.name} learned ${this.data.getMove(m).name}!`));
      for (const m of r.offered) {
        // recorded before the line so whoever watches the log can tie the line to its offer
        this.moveOffers.push({ creature: c.ref, move: m });
        this.msg(`${c.name} wants to learn ${this.data.getMove(m).name}, but it already knows four moves.`);
      }
    }
  },
  /** The user of a self-destructing move faints outright: no Sturdy, Endure or Magic Guard. */
  faintSelf(c: BattleCreature) {
    if (c.fainted) return;
    c.hp = 0;
    this.goDown(c);
  },
  /** Ends the battle and undoes battle-only changes to the creatures' lasting data (Mimic). */
  finish() {
    this.ended = true;
    for (const side of this.sides) for (const c of side.party) if (!c.taken) this.asItself(c);
  },
  /** Undoes what the battle did to c for its own time only. */
  asItself(c: BattleCreature): void {
    c.restoreMimicked();
    c.leaveWeatherForm();
    // back in its own form it keeps the HP it has, up to that form's maximum
    if (c.formId !== c.ref.speciesId) c.ref.hp = Math.min(c.ref.hp, calcStats(this.data, c.ref).hp);
  },
  checkEnd() {
    if (this.ended) return;
    const out0 = !this.sides[0].party.some((c) => c.able);
    const out1 = !this.sides[1].party.some((c) => c.able) && !this.due.length;
    if (out0 || out1) {
      this.finish();
      this.winner = out1 && !out0 ? 0 : out0 && !out1 ? 1 : this.lastFainted ? this.lastFainted.side : (this.sides[1].party.some((c) => c.fainted) ? 0 : 1);
      this.msg(this.winner === 0 ? "You won the battle!" : "You were defeated...");
    }
  },
});
