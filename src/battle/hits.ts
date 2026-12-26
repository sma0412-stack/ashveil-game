/** How a damaging move is carried out: who it reaches, each of its hits, and everything a hit sets off. */
import { frac } from "../core/forms";
import { chance, randInt } from "../core/rng";
import type { AbilityHooks, MoveDef, MoveEffect } from "../core/types";
import type { Battle } from "./battle";
import type { BattleCreature } from "./creature";
import type { Action, EffectPhase, HitRecord, MoveUse, Strike } from "./types";
import { modify, part } from "./util";

export const hits = part({
  /**
   * Carries a damaging move out. All its targets go through a step before the next one starts: out of reach, protected or
   * absorbing, immune, missed, and then the hits.
   */
  strike(u: MoveUse, targets: BattleCreature[], scale = 1, splash = false): void {
    const { user, move, type } = u;
    let list: Strike[] = targets.map((t) => ({ t, scale, share: 1, guard: null, sub: false, damage: 0, eff: 1, crit: false, veil: null, heals: null, landed: false, dealt: null, after: t.hp, total: 0 }));
    const keep = (ok: (s: Strike) => boolean) => { list = list.filter(ok); };
    const no = (t: BattleCreature) => { this.fail(`It doesn't affect ${t.name}...`); return false; };
    keep(({ t }) => {
      if (this.invulnerableTo(user, t, move)) { this.fail(`${user.name}'s attack missed ${t.name}!`); return false; }
      if (t !== user && t.side === user.side && this.ownSide(user).active.some((g) => g && !g.fainted && !!g.hooks.sparesSide && (!g.hooks.sparesSide.own || g === user) && this.moveMatches(g.hooks.sparesSide, move, type))) return no(t);
      const av = t !== user && t.side === user.side ? this.fieldParts().find((p) => p.mods.alliesAvoid)?.mods.alliesAvoid : undefined;
      if (av) this.msg(av.message.replaceAll("{name}", t.name));
      return !av;
    });
    keep((s) => {
      this.pierced = null;
      if (this.bossImmune(s.t, move) || this.priorityBlocked(user, s.t, move) || this.protectedFrom(user, s.t, move)) return false;
      const through = this.pierced as Battle["pierced"];
      if (through) { s.scale *= through.power; s.share = through.damage; s.guard = through.guard; this.pierced = null; }
      const preview = () => this.computeDamage(user, s.t, move, { moveType: type, ...this.powerNow(u, s), spread: u.spread, crit: false, roll: 15, ignoreTypeChart: u.ignoreTypeChart }).damage;
      if (this.abilityImmune(s.t, move, type, user) || this.absorbs(user, s.t, move, type, preview)) return false;
      if (move.fixedDamage?.kind !== "ohko" || !this.defHooks(user, s.t).sturdy) return true;
      this.fail(`[${this.abilityName(s.t)}] ${s.t.name} can't be knocked out in one hit!`);
      return false;
    });
    keep(({ t }) => {
      if (u.ignoreTypeChart || this.effectiveness(type, t, user, move) !== 0) return true;
      if (this.cycleUsed) { this.fieldCycle++; this.cycleUsed = false; }
      return no(t);
    });
    keep(({ t }) => {
      if (this.flagImmune(t, move, user) || this.needsUnmet(user, t, move)) return false;
      if (move.needsSharedType && !t.types.some((x) => user.types.includes(x))) return no(t);
      if (move.carriesTarget?.immuneTypes?.some((x) => t.types.includes(x))) return no(t);
      return !this.boostBlocked(user, t, move, type);
    });
    if (!splash) keep((s) => this.connects(u, s));
    if (move.breaksProtect) for (const { t } of list) if (t !== user) this.breakGuards(t, move);
    if (move.stealsBoosts && list[0]) this.stealBoosts(user, list[0].t);
    if (!list.length) return;
    // a move that splits its hits gives each target one, unless one of the two fell out on the way: then the other takes them all
    const each = !!move.splitsHits && targets.length > 1 && list.length === targets.length;
    if (!splash) { if (!move.charge) this.takeGulpCatch(user, move); this.useGem(u); }

    const mh = move.multiHit, bonded = user.hooks.parentalBond;
    const pb = typeof bonded === "object" ? (this.moveMatches(bonded, move, type) ? bonded.part : undefined) : bonded;
    u.bond = pb;
    // Beat Up: a hit for each of its trainer's creatures able to fight, with that one's power
    const party = move.partyHits ? this.comrades(user).filter((m) => m === user || (m.able && !m.status)) : null;
    // what nothing makes hit more often
    const once = !!move.isZ || !!party || (["noparentalbond", "charge", "futuremove"].some((f) => move.flags.includes(f)) && !(typeof bonded === "object" && bonded.even?.includes(move.id)));
    const many = once || move.fixedDamage ? undefined : user.hooks.multiplyHits?.find((x) => (!mh || !!x.times) && this.moveMatches(x, move, type));
    u.many = many;
    const bond = !!pb && !mh && !many && !once && !u.spread && !move.charge;
    const rolled = party ? { count: party.length, perHit: false } : bond ? { count: 2, perHit: false } : this.rollHits(mh ?? (many?.max ? { min: many.min ?? 2, max: many.max } : null), user, move);
    const count = rolled.count * (many?.times ?? 1), perHit = rolled.perHit;
    let n = 0;
    while (n < count) {
      if (list.every((s) => s.t.fainted) || (n > 0 && user.status === "slp" && !u.whileAsleep && !user.hooks.unhinderedByStatus)) break;
      if (n > 0 && perHit && !this.laterHitConnects(user, list[0].t, move, n + 1)) break;
      const base = party ? move.partyHits!.base + Math.floor(this.data.getSpecies(party[n].ref.speciesId).baseStats.atk / move.partyHits!.divisor) : undefined;
      if (!this.oneHit(u, each ? [list[n]] : list, n, base, bond, splash)) break;
      n++;
      if (move.costsHp && !u.paid) { u.paid = true; this.payHp(user, move); }
      this.update();
      if (user.fainted && list.length === 1) break;
    }
    this.processFaints();
    u.count = n;
    u.turns = bond && typeof bonded === "object" && bonded.eachIsTurn ? n : 1;
    if (n && (mh || bond || many || party) && !each) this.msg(`Hit ${n} time(s)!`);
    if (!n) return;
    if (list.some((s) => s.landed && s.t.fainted)) u.ko = this.moveKoed = true;
    if (!splash) this.recoilFrom(u, u.dealt);
    if (move.fixedDamage?.kind === "ohko" && list[0].t.fainted) this.msg("It's a one-hit KO!");
    if (move.scattersMoney) for (const s of list) if (s.landed) {
      if (user.mine) this.moneyScattered += move.scattersMoney * user.ref.level;
      this.msg("Coins were scattered everywhere!");
    }
    this.update();
    const struck = list.filter((s) => s.dealt !== null);
    if (!splash) u.struck = struck;
    if (!this.sheered(user, move)) {
      this.afterTargets(u, struck);
      for (const s of list) this.exitIfHurt(s.t, s.after + (list.length === 1 ? s.total : s.dealt ?? 0), user);
    }
    for (const { t } of list) t.healsWait = false;
  },
  /** Sheer Force and a move with added effects: nothing that waits for the end of the move happens. */
  sheered(user: BattleCreature, move: MoveDef): boolean { return !!user.hooks.suppressSecondaries && this.hasSecondary(move); },

  /** The accuracy step: whether the move connects with a target. */
  connects(u: MoveUse, s: Strike): boolean {
    const { user, move } = u, t = s.t, fd = move.fixedDamage;
    if (fd?.kind === "ohko") {
      if (this.fixedDamageFor(user, t, move) === null) { this.fail(`${t.name} is unaffected!`); return false; }
      const base = fd.offTypeAccuracy !== undefined && !user.types.includes(move.type) ? fd.offTypeAccuracy : 30;
      if (this.sureToHit(user, t, move) || this.rng.next() * 100 < base + user.ref.level - t.ref.level) return true;
      this.fail(`${user.name}'s attack missed ${t.name}!`);
      return false;
    }
    if (this.accuracyCheck(user, t, move.accuracy, move)) return true;
    const mr = fd ? undefined : this.fieldParts().find((p) => p.mods.missReflect)?.mods.missReflect;
    if (mr && !u.spread && move.category === "special" && !this.makesContact(user, move) && chance(this.rng, mr.chance / 100)) {
      this.msg(mr.message);
      if (mr.boost?.moveIds.includes(move.id)) { s.scale *= mr.boost.multiplier; if (mr.boost.message) this.msg(mr.boost.message); }
      return true;
    }
    this.fail(`${user.name}'s attack missed ${t.name}!`);
    this.missItem(user);
    return false;
  },
  /** Whether a move that rolls its accuracy for every hit goes on to hit number `no` (Triple Axel). */
  laterHitConnects(user: BattleCreature, t: BattleCreature, move: MoveDef, no: number): boolean {
    const mh = move.multiHit!;
    if (no <= (mh.min ?? 1)) return true;
    const decay = Math.max(0, no - (mh.accuracyDecayStartHit ?? 2) + 1), steps = mh.accuracyDecaySteps;
    const penalty = steps?.length ? (decay > 0 ? steps[Math.min(decay, steps.length) - 1] : 0) : (mh.accuracyDecayPerHit ?? 0) * decay;
    return this.accuracyCheck(user, t, move.accuracy === null ? null : Math.max(0, move.accuracy - penalty), move, true);
  },
  /** A move that breaks protection takes the target's guards down, its side's too (Feint). */
  breakGuards(t: BattleCreature, move: MoveDef): void {
    let broke = false;
    for (const v of [...t.volatiles.keys()]) if (this.data.volatiles.get(v)?.protect) { t.volatiles.delete(v); t.volatileSource.delete(v); broke = true; }
    const conditions = this.sides[t.side].conditions;
    for (const id of [...conditions.keys()]) if (this.data.sideConditions.get(id)?.guards) { conditions.delete(id); broke = true; }
    if (!broke) return;
    t.protectStreak = 0;
    this.msg((move.breaksProtect!.message ?? "It broke through {name}'s protection!").replaceAll("{name}", t.name));
  },
  /** The user takes the target's raised stats before it hits (Spectral Thief). */
  stealBoosts(user: BattleCreature, t: BattleCreature): void {
    const up = Object.entries(t.boosts).filter(([, n]) => n > 0) as [keyof typeof t.boosts, number][];
    if (!up.length) return;
    this.msg(`${user.name} stole ${t.name}'s boosted stats!`);
    this.boost(user, Object.fromEntries(up));
    for (const [k] of up) t.boosts[k] = 0;
  },
  /** What t would soak up a move of this type with, if anything; attack: it isn't a status move. */
  soakFor(user: BattleCreature, t: BattleCreature, type: string, attack = true): { by: NonNullable<AbilityHooks["onTryHit"]>; name: string } | undefined {
    return this.soaksOf(user, t).find((x) => (x.by.absorbType === type || !!x.by.alsoTypes?.includes(type)) && (attack || !x.by.damagingOnly));
  },
  /** The target's field or ability soaks the move up (Volt Absorb, Flash Fire); preview: the damage it would have done, if it is that kind of move. */
  absorbs(user: BattleCreature, t: BattleCreature, move: MoveDef, type: string, preview?: () => number): boolean {
    const fa = t !== user && preview ? this.fieldParts().flatMap((p) => p.mods.typeAbsorb ?? []).find((a) => a.moveType === type && this.creatureOk(t, a)) : undefined;
    if (fa) {
      this.msg(fa.message ? fa.message.replaceAll("{name}", t.name) : `${t.name} had its HP restored.`);
      if (!this.healBlocked(t)) this.healMI(t, t.maxHp * fa.healPercent);
      return true;
    }
    const soak = this.soakFor(user, t, type, move.category !== "status");
    if (!soak) return false;
    const th = soak.by;
    const refl = th.reflectPercent && preview ? Math.floor(preview() * frac(th.reflectPercent)) : 0;
    this.fail(`[${soak.name}] ${t.name} absorbed the attack!`);
    const ri = th.cycle ? this.rollIndex(th.cycle, Math.max(th.cycleStats?.length ?? 0, th.cycleHeal?.length ?? 0, 1)) : -1;
    const heal = ri >= 0 && th.cycleHeal ? th.cycleHeal[ri % th.cycleHeal.length] : th.healPercent;
    const stats = ri >= 0 && th.cycleStats ? th.cycleStats[ri % th.cycleStats.length] : th.stats;
    if (heal) this.healMI(t, t.maxHp * frac(heal));
    if (stats && Object.keys(stats).length) this.boost(t, stats);
    if (th.volatile && !t.volatiles.has(th.volatile)) this.addVolatile(t, t, th.volatile);
    if (refl > 0) { this.msg(`${user.name} was hit by the reflected energy!`); this.applyDamage(user, refl, { indirect: true }); }
    return true;
  },
  /** The power of hit number i on this target and what multiplies it; base: worked out beforehand. */
  powerNow(u: MoveUse, s: Strike, i = 0, base?: number): { power: number; mods: number[]; damageMods: number[] } {
    const more = [u.powerMult, s.scale].filter((x) => x !== 1);
    if (base !== undefined) return { power: base, mods: this.calledBoost ? [...more, this.calledBoost] : more, damageMods: [] };
    const o = this.powerOf(u.user, s.t, u.move);
    for (const f of this.fieldParts()) { const fixed = f.mods.fixedPower?.[u.move.id]; if (fixed !== undefined) { o.power = fixed; o.mods = []; o.damageMods = []; } }
    const doubles = i > 0 && u.move.lockTurns?.doublesEachTurn && typeof u.user.hooks.parentalBond === "object" && u.user.hooks.parentalBond.eachIsTurn;
    const power = (doubles ? 2 ** i : 1) * o.power + (u.move.multiHit?.powerRampPerHit ?? 0) * i, part = u.many?.power;
    return { power: part ? Math.max(1, Math.floor((power * Math.round(part * 100)) / 100)) : power, mods: [...more, ...o.mods], damageMods: o.damageMods };
  },
  /** A gem of the move's type is used up as the first hit lands. */
  useGem(u: MoveUse): void {
    const { user, move } = u, gem = this.heldOf(user)?.typeGem;
    if (!gem || gem.type !== u.type || move.fixedDamage || move.combo || !user.isActive) return;
    this.msg(`The ${this.data.getItem(user.item!).name} strengthened ${move.name}'s power!`);
    this.consumeItem(user);
    this.gemBoost = { user, moveId: move.id, multiplier: gem.multiplier };
  },

  /** One hit on every target still standing. Each phase covers all of them before the next. False if it did nothing to anyone. */
  oneHit(u: MoveUse, list: Strike[], i: number, base: number | undefined, bond: boolean, splash: boolean): boolean {
    const { user, move } = u, live = list.filter((s) => !s.t.fainted);
    const bondMult = bond && i > 0 ? u.bond : undefined;
    // of an attack that hits more often than it should, only the first hits have added effects
    const early = !u.many?.effectHits || i < u.many.effectHits, drains = early || !u.many!.limitsDrain;
    for (const s of list) { s.dealt = null; s.landed = false; }
    if (i === 0 && move.breaksScreens) for (const { t } of live) for (const id of move.breaksScreens)
      if (this.sides[t.side].conditions.delete(id)) this.msg(`The ${this.data.sideConditions.get(id)?.name ?? id} protecting ${t.name}'s team shattered!`);
    // substitutes take their hits first
    for (const s of live) {
      const t = s.t;
      s.sub = !this.healsInstead(u, t) && this.subBlocks(user, t, move);
      if (!s.sub || !this.workOut(u, s, i, base, bondMult)) continue;
      this.announceHit(u, s, i);
      s.landed = true;
      const took = this.hitSubstitute(t, s.damage);
      u.subDealt += took;
      this.recoilFrom(u, took, true);
      if (drains) this.drainFrom(u, t, took, true);
      if (this.heldOf(t)?.airborneUntilHit) this.popBalloon(t);
      if (move.damagesTargetAllies) this.burstOnAllies(u, t);
      const through = splash ? [] : (move.onHitEffects ?? []).filter((e) => (e as { throughSubstitute?: boolean }).throughSubstitute);
      if (through.length) this.applyEffects(user, { ...move, onHitEffects: through }, [t], new Set(), took);
      this.afterHit(u, s, splash);
    }
    // everyone's damage is worked out before anyone takes theirs
    const open = live.filter((s) => !s.sub && this.workOut(u, s, i, base, bondMult));
    for (const s of open) {
      const t = s.t;
      s.landed = true;
      if (s.heals !== null) {
        if (t.hp >= t.maxHp || this.healBlocked(t)) { s.landed = false; this.fail(); }
        else { this.healMI(t, s.heals); this.msg(`${t.name}'s HP was restored.`); }
        continue;
      }
      this.announceHit(u, s, i);
      const cat = move.category;
      if (t.hooks.afterHitBelow) t.healsWait = !move.multiHit && !bond && !this.sheered(user, move);
      s.dealt = this.applyDamage(t, move.leavesOneHp ? Math.min(s.damage, t.hp - 1) : s.damage, { source: user, category: cat });
      if (t !== user) t.timesHit++;
      if (t.side !== user.side) {
        t.lastHits.any = { amount: s.dealt, side: user.side, slot: this.sides[user.side].active.indexOf(user) };
        if (cat !== "status") t.lastHits[cat] = t.lastHits.any;
      }
      s.after = t.hp; s.total += s.dealt; u.dealt += s.dealt;
      if (drains) this.drainFrom(u, t, s.dealt);
    }
    const landed = live.filter((s) => s.landed);
    if (!landed.length) return false;
    u.landed = true;
    const hit = landed.filter((s) => s.dealt !== null), up = () => hit.filter((s) => !s.t.fainted).map((s) => s.t);
    // what the move always does to its targets, and what they do about being hit; what it does to the user; added effects
    const once = new Set<string>(), rolled = new Set<string>();
    for (const s of hit) {
      if (!splash && !s.t.fainted) this.applyEffects(user, move, [s.t], once, u.dealt, "hit");
      if (!splash) this.applyEffects(user, move, [], once, u.dealt, "all");
      this.whenHit(u, s);
    }
    if (!splash) {
      if (early) this.applyEffects(user, move, up(), bond || u.many ? new Set() : u.once, u.dealt, "self");
      if (early) for (const s of landed) {
        this.applyEffects(user, move, s.sub || s.t.fainted ? [] : [s.t], rolled, u.dealt, "chance");
        if (!s.sub && !s.t.fainted) this.addedEffects(u, s.t);
      }
      if (!user.fainted) this.applyEffects(user, move, up(), new Set(), u.dealt, "drag");
    }
    const before = user.hp;
    this.react(u, hit);
    for (const s of hit) this.afterHit(u, s, splash);
    this.exitIfHurt(user, before);
    return true;
  },
  /** The move heals this target instead of hitting it (Pollen Puff on an ally, Present). */
  healsInstead(u: MoveUse, t: BattleCreature): boolean {
    return (!!u.move.healsAllies && t.side === u.user.side && t !== u.user) || (!!u.move.randomPower && this.rolledPower?.healPercent !== undefined);
  },
  /** Works out what one hit does to a target: critical or not, and how much damage. False when it can't do anything. */
  workOut(u: MoveUse, s: Strike, i: number, base?: number, bondMultiplier?: number): boolean {
    const { user, move, type } = u, t = s.t;
    s.damage = 0; s.eff = 1; s.crit = false; s.veil = null; s.heals = null;
    if (this.healsInstead(u, t)) {
      s.heals = move.healsAllies ? Math.floor(t.maxHp * move.healsAllies) : Math.round(t.maxHp * this.rolledPower!.healPercent!);
      return true;
    }
    if (move.fixedDamage) {
      const amount = this.fixedDamageFor(user, t, move);
      if (move.fixedDamage.kind === "userHp") this.faintSelf(user);
      if (amount === null || amount <= 0) { this.fail(); return false; }
      s.damage = s.share < 1 ? Math.ceil(amount * s.share - 0.5) : amount;
      return true;
    }
    const decoy = !s.sub && this.decoyHolds(user, t, move.category);
    const crit = this.rollCrit(move.critRate, user, t, move, type) && !decoy;
    if (crit) this.queueStageEvent("crit");
    const roll = this.fieldRoll(randInt(this.rng, 0, 15));
    const shell = this.defHooks(user, t).resistAllAtFullHp;
    if (shell && !u.ignoreTypeChart && !this.shelled.has(t) && this.shellHolds(this.typeEffectiveness(type, t, user, move), t, user, move)) {
      this.shelled.add(t);
      if (typeof shell === "object") this.msg(shell.message.replaceAll("{name}", t.name));
    }
    this.veilNote = null;
    const { damage, eff } = this.computeDamage(user, t, move, { moveType: type, ...this.powerNow(u, s, i, base), spread: u.spread, crit, roll, ignoreTypeChart: u.ignoreTypeChart, bondMultiplier, sub: s.sub });
    s.damage = s.share < 1 ? Math.max(1, modify(damage, s.share)) : damage; s.eff = decoy ? 1 : eff; s.crit = crit; s.veil = this.veilNote;
    this.veilNote = null;
    // a damage calculation that used the field's cycling type moves it on
    if (this.cycleUsed) { this.fieldCycle++; this.cycleUsed = false; }
    if (eff === 0) { this.fail(`It doesn't affect ${t.name}...`); return false; }
    return true;
  },
  /** The lines that go with a hit, and the berry that weakens it. */
  announceHit(u: MoveUse, s: Strike, i: number): void {
    const { user, move, type } = u, t = s.t;
    if (move.fixedDamage) return;
    if (!u.fieldSaid) { u.fieldSaid = true; this.fieldPowerMessages(user, t, move, type); }
    if (s.veil) this.msg(s.veil.replaceAll("{name}", t.name));
    if (!s.sub && this.resistBerryApplies(t, type, s.eff)) {
      this.msg(`The ${this.data.getItem(t.item!).name} weakened the damage to ${t.name}!`);
      this.consumeItem(t);
    }
    if (s.crit) this.msg("A critical hit!");
    if (i === 0 && s.eff > 1) this.msg("It's super effective!");
    if (i === 0 && s.eff < 1) this.msg("It's not very effective...");
  },
  /** The user is hurt by its own attack: by a share of the damage done, or of its max HP. Damage to a substitute counts right away. */
  recoilFrom(u: MoveUse, dealt: number, sub = false): void {
    const { user, move } = u;
    for (const e of move.onHitEffects ?? []) {
      if (e.type !== "recoil" || user.fainted) continue;
      if (e.direct ? sub : dealt <= 0 || user.hooks.magicGuard || user.hooks.noRecoil) continue;
      const before = user.hp;
      this.msg(`${user.name} was damaged by recoil!`);
      this.applyDamage(user, Math.max(1, Math.round(e.percentOfMaxHp ? user.maxHp * e.percentOfMaxHp : e.percentOfHp ? user.hp * e.percentOfHp : dealt * (e.percentOfDamage ?? 0))), { indirect: !e.direct });
      if (!sub) this.exitIfHurt(user, before);
    }
  },
  drainFrom(u: MoveUse, t: BattleCreature, dealt: number, sub = false): void {
    const { user, move } = u;
    if (dealt <= 0 || user.fainted) return;
    for (const e of move.onHitEffects ?? []) {
      if (e.type !== "drain") continue;
      const n = sub ? Math.ceil(dealt * e.percentOfDamage) : Math.round(dealt * e.percentOfDamage);
      if (t.hooks.drainHurts) this.oozeHurts(user, t, n);
      else this.healMI(user, modify(n, this.drainBoost(user)));
    }
  },
  /** How much more c gets out of draining. */
  drainBoost(c: BattleCreature): number { return (this.heldOf(c)?.drainMultiplier ?? 1) * (c.hooks.drainMultiplier ?? 1); },
  popBalloon(t: BattleCreature): void {
    this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} popped!`);
    t.item = null;
  },
  /** The allies next to the target are caught too (Flame Burst). */
  burstOnAllies(u: MoveUse, t: BattleCreature): void {
    for (const pal of this.ownSide(t).active) if (pal && pal !== t && !pal.fainted) {
      this.msg(`The bursting flame hit ${pal.name}!`);
      this.applyDamage(pal, Math.max(1, Math.floor(pal.maxHp * u.move.damagesTargetAllies!)), { indirect: true });
    }
  },
  /** The target's item can be destroyed by this user's move or, with `gets`, taken; Sticky Hold only guards a holder still standing. */
  itemTakeable(user: BattleCreature, t: BattleCreature, gets = false): boolean {
    return this.itemRemovable(t, gets ? user : undefined) && !(this.defHooks(user, t).stickyHold && !t.fainted);
  },
  /** What a hit does to the target as it lands, besides damage and data effects, then what the target does about it. */
  whenHit(u: MoveUse, s: Strike): void {
    const { user, move } = u, t = s.t;
    t.struck = true;
    if (move.clearsOverlay === "asItHits") this.clearFieldNow();
    const theirs = (move.eatsTargetBerry || move.burnsTargetItem) && this.itemTakeable(user, t) ? this.data.items.get(t.item!)?.held : undefined;
    if (theirs?.berry && move.eatsTargetBerry && !user.fainted) {
      const id = t.item!;
      this.msg(`${user.name} stole and ate ${t.name}'s ${this.data.getItem(id).name}!`);
      t.item = null;
      user.ateBerry = true;
      this.applyBerry(user, id);
    } else if (theirs && move.burnsTargetItem && ((theirs.berry && move.burnsTargetItem.berries) || (theirs.typeGem && move.burnsTargetItem.gems))) {
      this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} was burned up!`);
      t.item = null;
    }
    if (!this.hasSecondary(move)) this.cureHit(move, t);
    if (move.damagesTargetAllies) this.burstOnAllies(u, t);
    const flung = move.flingsItem && user.item && !t.fainted ? this.data.items.get(user.item) : undefined;
    if (flung?.held?.berry) { this.msg(`${t.name} ate the flung ${flung.name}!`); this.applyBerry(t, flung.id); }
    if (flung?.held?.restoresLoweredStats && Object.values(t.boosts).some((x) => x < 0)) {
      this.msg(`${t.name} returned its lowered stats to normal using the flung ${flung.name}!`);
      for (const k of Object.keys(t.boosts) as (keyof typeof t.boosts)[]) if (t.boosts[k] < 0) t.boosts[k] = 0;
    }
    for (const v of flung?.held?.curesVolatiles ?? []) if (t.volatiles.has(v)) this.endVolatile(t, v);

    if (user !== t) for (const v of [...t.volatiles.keys()]) { const bw = this.data.volatiles.get(v)?.boostWhenHit; if (bw) this.boost(t, bw); }
    this.contactStatusFrom(user, t, move);
    if (s.guard) this.guardAnswers(user, t, move, s.guard);
    if (s.crit && t.hooks.onCritTaken) this.boost(t, t.hooks.onCritTaken.stats);
    const h = this.heldOf(t);
    if (h?.superEffectiveHeal && s.eff > 1 && !t.fainted && !t.healsWait && this.canEatBerry(t) && !this.healBlocked(t) && !this.spoils(t)) {
      const name = this.data.getItem(t.item!).name;
      this.consumeItem(t);
      this.healMI(t, t.maxHp * h.superEffectiveHeal * this.berryMult(t));
      this.msg(`${t.name} restored HP using its ${name}!`);
    }
    if (h?.passesOnContact && user !== t && !user.item && !user.fainted && this.makesContact(user, move)) {
      user.item = t.item; t.item = null;
      this.msg(`${t.name}'s ${this.data.getItem(user.item!).name} stuck to ${user.name}!`);
    }
  },
  /** The move cures the target's status (Smelling Salts, Sparkling Aria). */
  cureHit(move: MoveDef, t: BattleCreature): void {
    if (t.fainted || !t.status || !move.curesTargetStatus?.includes(t.status)) return;
    this.msg(t.status === "slp" ? `${t.name} woke up!` : `${t.name} was cured of its status!`);
    t.status = null;
  },
  /** Added effects that don't come from the move itself: a flung item's, and flinching from King's Rock or Stench. */
  addedEffects(u: MoveUse, t: BattleCreature): void {
    const { user, move } = u;
    if (this.defHooks(user, t).blockSecondaries || this.heldOf(t)?.blockSecondaries) return;
    const fl = move.flingsItem && user.item ? this.data.items.get(user.item)?.fling : undefined;
    if (fl?.status && !t.status && !this.statusImmune(t, fl.status, user)) this.inflictStatus(t, fl.status, user);
    if (fl?.volatile) this.addVolatile(user, t, fl.volatile);
    const own = (move.onHitEffects ?? []).some((e) => e.type === "volatile" && e.volatile === "flinch") || fl?.volatile === "flinch";
    const fc = own ? 0 : Math.max(this.heldOf(user)?.flinchChance ?? 0, user.hooks.flinchChance ?? 0);
    if (fc && !t.volatiles.has("flinch") && chance(this.rng, Math.min(100, fc * (user.hooks.secondaryChanceMultiplier ?? 1)) / 100)) this.addVolatile(user, t, "flinch");
  },

  /**
   * What a hit sets off in those it hurt. First everything that hurts the attacker back, abilities before items, then target by
   * target the rest: abilities, items, and last the attacker's own Poison Touch. A target at 0 HP still does its part.
   */
  react(u: MoveUse, hit: Strike[]): void {
    const { user, move, type } = u, contact = this.makesContact(user, move);
    for (const s of hit) this.hurtBack(u, s);
    for (const { t } of hit) {
      const pct = this.heldOf(t)?.contactDamagePercent;
      if (!pct || !contact || user.fainted) continue;
      this.msg(`${user.name} was hurt by ${t.name}'s ${this.data.getItem(t.item!).name}!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * pct)), { indirect: true });
    }
    for (const s of hit) {
      const t = s.t;
      if (t.status === "frz" && type === "Fire" && !t.fainted) { t.status = null; this.msg(`${t.name} thawed out!`); }
      if (!t.fainted) this.breakIllusion(t);
      // both abilities answer the hit as they were when it landed, even if the touch changes them
      const own = this.reactionsOf(t), dealt = user.hooks.onHitDealt;
      this.contactAbility(user, t, move);
      this.spitGulpCatch(user, t);
      for (const r of own) this.hitAbility(user, t, move, type, r.by, r.name);
      this.hitItem(u, s);
      if (dealt) this.touchAbility(user, t, move, dealt);
    }
  },
  /** Abilities that hurt whoever hit their holder (Rough Skin, Aftermath, Innards Out), and those that charge it up (Electromorphosis). */
  hurtBack(u: MoveUse, s: Strike): void {
    const { user, move, type } = u, t = s.t, contact = this.makesContact(user, move);
    const oc = t.hooks.onContact, of = t.hooks.onFainted, back = t.hooks.returnsDamage;
    if (oc?.damagePercent && contact && !user.fainted) {
      this.msg(`${user.name} was hurt by ${t.name}'s ${this.abilityName(t)}!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * frac(oc.damagePercent))), { indirect: true });
    }
    if (of && t.fainted && !user.fainted && (!of.contactOnly || contact) && (of.lastHp || !this.dampActive(user, t))) {
      const amt = of.lastHp ? (move.splitsHits ? s.dealt ?? 0 : s.total) : Math.floor(user.maxHp * (of.damagePercent ?? 0));
      if (amt > 0) { this.msg(`[${this.abilityName(t)}] ${user.name} was hurt!`); this.applyDamage(user, amt, { indirect: true }); }
    }
    const owed = back && t !== user && !user.fainted ? Math.floor(((s.dealt ?? 0) * Math.round(back.part * 100)) / 100) : 0;
    if (back && owed > 0) {
      this.msg((back.message ?? "{foe} was hurt by its own attack!").replaceAll("{name}", t.name).replaceAll("{foe}", user.name));
      const lost = this.applyDamage(user, owed, { indirect: true });
      if (lost > 0 && !t.fainted) this.heal(t, lost);
    }
    for (const { by: dh } of this.reactionsOf(t)) {
      if (dh.selfVolatile && !t.fainted && !t.volatiles.has(dh.selfVolatile) && this.moveMatches(dh, move, type)) this.addVolatile(t, t, dh.selfVolatile);
      const cs = dh.contactStacks;
      if (!cs || !contact || user.fainted) continue;
      t.contactStacks = Math.min(cs.max, t.contactStacks + 1);
      const pct = cs.recoilSteps?.length ? frac(cs.recoilSteps[Math.min(t.contactStacks, cs.recoilSteps.length) - 1]) : frac(cs.recoilPercentPerStack) * t.contactStacks;
      this.msg(`${user.name} was hurt by ${t.name}'s barbs (x${t.contactStacks})!`);
      this.applyDamage(user, Math.floor(user.maxHp * pct), { indirect: true });
    }
  },
  /** Abilities that react to being hit by a contact move, apart from hurting the attacker (Static, Mummy, Gooey...). */
  contactAbility(user: BattleCreature, target: BattleCreature, move: MoveDef): void {
    const oc = target.hooks.onContact;
    if (!oc || !this.makesContact(user, move) || user.fainted) return;
    if (oc.bothVolatile && !user.volatiles.has(oc.bothVolatile)) {
      const def = this.data.volatiles.get(oc.bothVolatile);
      this.msg(`[${this.abilityName(target)}] ${oc.bothMessage ?? "Both creatures will faint in three turns!"}`);
      const turns = oc.bothVolatileTurns ?? (typeof def?.duration === "number" ? def.duration : -1);
      for (const c of [user, target]) if (!c.fainted && !c.volatiles.has(oc.bothVolatile)) c.volatiles.set(oc.bothVolatile, turns);
      if (oc.trapsAttacker && !user.volatiles.has("trapped") && !user.types.includes("Ghost")) this.addVolatile(target, user, "trapped");
    }
    const loose = (c: BattleCreature) => !this.data.abilities.get(c.ability)?.hooks?.[oc.swapAbility ? "cantBeSwapped" : "cantBeReplaced"] && !this.heldOf(c)?.abilityShield;
    if ((oc.giveAbility || oc.swapAbility) && user.ability !== target.ability && loose(user) && (oc.giveAbility || loose(target))) {
      const mine = target.ability, theirs = user.ability;
      this.changeAbility(user, mine);
      if (oc.swapAbility) {
        this.changeAbility(target, theirs);
        this.msg(`[${this.abilityName(user)}] ${target.name} swapped abilities with ${user.name}!`);
        for (const c of [user, target]) if (!c.fainted) this.runSwitchInAbility(c);
      }
      else this.msg(`[${this.abilityName(user)}] ${user.name}'s ability became ${this.abilityName(user)}!`);
    }
    if (oc.blockedByFlag && this.immuneToFlag(user, oc.blockedByFlag)) return;
    if (oc.statusChances && !user.status) {
      let r = this.rng.next() * 100;
      const s = oc.statusChances.find(([, pct]) => (r -= pct) < 0)?.[0];
      if (s && !this.statusImmune(user, s, target)) this.inflictStatus(user, s, target);
    }
    if (!oc.statuses?.length && !oc.attackerStats && !oc.volatile) return;
    if (oc.chance !== undefined && !chance(this.rng, oc.chance / 100)) return;
    if (oc.statuses?.length && !user.status) {
      const s = oc.statuses.length === 1 ? oc.statuses[0] : oc.statuses[randInt(this.rng, 0, oc.statuses.length - 1)];
      if (!this.statusImmune(user, s, target)) this.inflictStatus(user, s, target);
    }
    if (oc.attackerStats) this.boost(user, oc.attackerStats, target);
    if (oc.volatile && !user.volatiles.has(oc.volatile)
        && (oc.volatile !== "infatuation" || this.effectConditionMet("oppositeGender", target, user))) this.addVolatile(target, user, oc.volatile);
  },
  /** Abilities that react to any damaging hit (Justified, Weak Armor, Cursed Body, Sand Spit, Toxic Debris). */
  hitAbility(user: BattleCreature, target: BattleCreature, move: MoveDef, moveType: string, dh: NonNullable<AbilityHooks["onDamagingHit"]>, name: string): void {
    if ((dh.ignorable && this.getsPast(user, target)) || !this.moveMatches(dh, move, moveType)) return;
    if (dh.stats) this.boost(target, dh.stats);
    const av = move.delayed ? undefined : dh.attackerVolatile, pct = av && target.fainted && av.faintChance !== undefined ? av.faintChance : av?.chance;
    if (av && !user.fainted && !user.volatiles.has(av.id) && (pct === undefined || chance(this.rng, pct / 100))) this.addVolatile(target, user, av.id);
    if (dh.attackerStatus && !user.fainted && !user.status && !this.statusImmune(user, dh.attackerStatus, target)) this.inflictStatus(user, dh.attackerStatus, target);
    if (dh.attackerStats) this.boost(user, dh.attackerStats, target);
    if (dh.othersStats) for (const o of this.allActive()) if (o !== target && !o.fainted) this.boost(o, dh.othersStats, target);
    if (dh.setWeather && this.weather?.id !== dh.setWeather) this.setWeather(dh.setWeather, undefined, target);
    if (dh.setTerrain && !this.fieldIs([dh.setTerrain])) this.setTerrain(dh.setTerrain, undefined, target);
    const hz = dh.setHazardOnAttacker ? this.data.hazards.get(dh.setHazardOnAttacker) : undefined;
    if (!hz) return;
    // always on the far side from the holder, even when its own ally hit it
    const side = this.foeSide(target), cur = side.hazards.get(hz.id) ?? 0;
    if (cur < hz.maxLayers) { side.hazards.set(hz.id, cur + 1); this.msg(`[${name}] ${hz.name} scattered around ${side.id === user.side ? `${user.name}'s` : "the opposing"} side!`); }
  },
  /** The target's item reacts to the hit (Air Balloon, Weakness Policy, Absorb Bulb, Jaboca Berry). */
  hitItem(u: MoveUse, s: Strike): void {
    const { user, move, type } = u, t = s.t, h = this.heldOf(t);
    if (!h) return;
    const name = this.data.getItem(t.item!).name;
    const use = (stats: typeof h.superEffectiveStats) => { this.msg(`${t.name}'s ${name} activated!`); this.consumeItem(t); this.boost(t, stats!); };
    if (h.airborneUntilHit) this.popBalloon(t);
    else if (h.superEffectiveStats && s.eff > 1 && !t.fainted) use(h.superEffectiveStats);
    else if (h.onHitStats && !h.berry && !t.fainted && this.onHitStatsApply(h.onHitStats, move, type)) use(h.onHitStats.stats);
    const rt = h.retaliate;
    if (!rt || move.category !== rt.category || user.fainted || user.hooks.magicGuard || !this.canEatBerry(t)) return;
    const pct = rt.percent * this.berryMult(t);
    this.consumeItem(t);
    this.msg(`${user.name} was hurt by ${t.name}'s ${name}!`);
    this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * pct)), { indirect: true });
  },
  onHitStatsApply(o: { categories?: string[]; types?: string[] }, move: MoveDef, type: string): boolean {
    return (!o.categories || o.categories.includes(move.category)) && (!o.types || o.types.includes(type));
  },
  /** The attacker's ability gives those it hits a status (Poison Touch, Toxic Chain). */
  touchAbility(user: BattleCreature, t: BattleCreature, move: MoveDef, hd: NonNullable<AbilityHooks["onHitDealt"]>): void {
    if (t.fainted || (hd.contactOnly && !this.makesContact(user, move))) return;
    if (this.defHooks(user, t).blockSecondaries || this.heldOf(t)?.blockSecondaries || !chance(this.rng, hd.chance / 100)) return;
    if (hd.randomStatus && this.randomStatusBlocked(hd.randomStatus, user, t)) return;
    const only = hd.randomStatus?.onlyFor?.abilities.includes(t.ability) ? hd.randomStatus.onlyFor.status : undefined;
    const st = only ?? (hd.statusOneOf?.length ? hd.statusOneOf[randInt(this.rng, 0, hd.statusOneOf.length - 1)] : hd.status);
    this.statusTypeBypass = !!hd.ignoresTypeImmunity;
    if (!t.status && !this.statusImmune(t, st, user)) this.inflictStatus(t, st, user);
    this.statusTypeBypass = false;
  },
  /** What the move does once the target has reacted: Knock Off, Thief, Rapid Spin, Stone Axe. Only for a user still standing. */
  afterHit(u: MoveUse, s: Strike, splash: boolean): void {
    const { user, move } = u, t = s.t;
    if (user.fainted) return;
    if (!splash && !this.sheered(user, move)) this.applyEffects(user, move, s.sub || t.fainted ? [] : [t], new Set(), u.dealt, "after");
    if (s.sub || !(move.removesTargetItem || move.stealsTargetItem) || !this.itemTakeable(user, t)) return;
    if (move.stealsTargetItem) { if (!user.item && !this.gemBoost) this.stealItem(user, t); return; }
    this.msg(`${user.name} knocked off ${t.name}'s ${this.data.getItem(t.item!).name}!`);
    t.item = null;
  },
  /** Once the whole move is over, those its last hit struck use what waits for that: the Eject Button first, then faster creatures first. */
  afterTargets(u: MoveUse, struck: Strike[]): void {
    const { user, move, type } = u;
    const bySpeed = struck.map((s) => ({ s, spe: this.turnSpeed(s.t) })).sort((a, b) => b.spe - a.spe);
    for (const { s: { t } } of move.delayed ? [] : bySpeed) {
      if (!this.heldOf(t)?.ejectOnHit || t.fainted || t === user || t === this.calledBack || t.commanding || t.commandedBy || this.pendingEjects.length || this.pendingDrags.includes(t) || !this.benchOf(t).length) continue;
      this.msg(`${t.name} is switched out with the ${this.data.getItem(t.item!).name}!`);
      this.consumeItem(t);
      this.pendingEjects.push({ holder: t, by: user, how: "button" });
    }
    for (const { s } of bySpeed) {
      const t = s.t, leaving = this.pendingDrags.includes(t) || this.pendingEjects.some((p) => p.holder === t);
      t.healsWait = false;
      if (t.fainted) continue;
      if (move.thawsTarget && t.status === "frz") { t.status = null; this.msg(`${t.name} thawed out!`); }
      this.takeHitType(t, type);
      const below = t.hooks.afterHitBelow;
      if (below && t.hp <= t.maxHp * below.threshold && t.hp + s.total > t.maxHp * below.threshold) this.boost(t, below.stats);
      if (t.hooks.onContact?.stealItem && move.flags.includes("contact") && !leaving && !t.item) this.stealItem(t, user);
      const h = this.heldOf(t);
      if (h?.dragsAttacker && !user.fainted && user.isActive && t !== user && !this.pendingDrags.includes(user) && !this.pendingDrags.includes(t)
        && (this.opts.wild || this.benchOf(user).length) && !this.fieldParts().some((p) => p.mods.blocksForcedSwitches)) {
        this.msg(`${t.name} held up its ${this.data.getItem(t.item!).name} against ${user.name}!`);
        this.consumeItem(t);
        if (!this.standsFirm(user)) this.pendingDrags.push(user);
      } else if (h?.onHitStats && h.berry && this.onHitStatsApply(h.onHitStats, move, type) && this.canEatBerry(t) && !this.spoils(t)) {
        const m = this.berryMult(t);
        this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} activated!`);
        this.consumeItem(t);
        this.boost(t, Object.fromEntries(Object.entries(h.onHitStats.stats).map(([k, v]) => [k, v * m])));
      }
    }
  },
  /** Can't be forced out of battle (Suction Cups, Ingrain, a boss and those that help it). */
  standsFirm(c: BattleCreature, by?: BattleCreature): boolean { return !!c.boss || c.helper || !!this.defHooks(by, c).anchored || this.hasVolatileWith(c, (d) => !!d.anchored); },

  /** The end of a damaging move that landed: what it leaves behind, then the user's ability and item. */
  afterLanding(u: MoveUse): void {
    const { user, move, type } = u;
    if (user.terastallized === "Stellar" && !user.species.tera?.unlimitedStellar) user.stellarBoosted.add(type);
    const ac = this.activeCombo;
    if (ac?.user === user) {
      const side = ac.side === "user" ? this.ownSide(user) : this.foeSide(user), def = this.data.sideConditions.get(ac.condition);
      if (def && !side.conditions.has(ac.condition)) {
        side.conditions.set(ac.condition, def.defaultTurns);
        const who = side.active.find((x) => x && !x.fainted)?.name ?? "the";
        this.msg((def.startMessage ?? "{cond} surrounds {name}'s team!").replace(/\{name\}/g, who).replace(/\{cond\}/g, def.name));
      }
    }
    if (move.usesUpType && !user.fainted) {
      if (!user.typesSettled) {
        const left = user.ownTypes.filter((t) => t !== type);
        if (move.usesUpType.untilTurnEnd && !user.typeRestore) user.typeRestore = { types: user.typeOverride ? [...user.typeOverride] : null, added: user.addedType };
        user.setTypes(left.length ? left : ["???"]);
      }
      this.msg(move.usesUpType.message.replace(/\{name\}/g, user.name));
    }
    if (move.userFaints === "ifHit") this.faintSelf(user);
    if (!user.fainted) this.applyEffects(user, move, u.struck.filter((s) => !s.t.fainted).map((s) => s.t), u.once, u.dealt, "end");
    const before = user.hp;
    if (!this.sheered(user, move)) {
      if (u.ko && move.koStats) this.boost(user, move.koStats);
      const orders = user.commandedBy ? move.commandedStatsBy?.[user.commandedBy.formId] ?? move.commandedStats : undefined;
      if (orders) this.boost(user, orders);
      if (user.hooks.stealsOnHit && !user.item && !move.flingsItem && !this.gemBoost) { // from the fastest creature it hit that has something to take
        const pace = (c: BattleCreature): number => c.fainted ? c.stats.spe : this.turnSpeed(c); // nothing helps or slows one that is down
        for (const t of u.struck.map((s) => s.t).sort((x, y) => pace(y) - pace(x))) this.stealItem(user, t);
      }
      const held = this.heldOf(user);
      if (held?.recoilPercent && !this.pendingDrags.includes(user)) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * held.recoilPercent)), { indirect: true });
      this.afterMoveItem(user, move);
      if (held?.healOnDamagePercent && u.dealt > 0 && !user.fainted && user.hp < user.maxHp && !this.pendingDrags.includes(user)) {
        this.healMI(user, Math.max(1, Math.floor(u.dealt * held.healOnDamagePercent)));
        this.msg(`${user.name} restored a little HP using its ${this.data.getItem(user.item!).name}!`);
      }
      this.exitIfHurt(user, before);
    }
    const dd = user.hooks.drainsDamage, all = u.dealt + u.subDealt;
    if (dd && all > 0 && !user.fainted && user.hp < user.maxHp) {
      this.heal(user, Math.max(1, Math.round(all * dd.fraction)));
      if (dd.message) this.msg(dd.message.replaceAll("{name}", user.name));
    }
    if (move.recharge && !user.fainted && !this.swift(user, move) && !(u.ko && this.fieldParts().some((p) => p.mods.noRechargeOnKo))) user.volatiles.set("recharge", 2);
    // a cure that counts as an added effect comes last; with one target Shield Dust stops it (Sparkling Aria)
    if (move.curesTargetStatus && this.hasSecondary(move) && !this.sheered(user, move)) for (const { t } of u.struck)
      if (u.struck.length > 1 || !(this.defHooks(user, t).blockSecondaries || this.heldOf(t)?.blockSecondaries)) this.cureHit(move, t);
  },
  /** Moves that go on for several turns count this one, and may end (Uproar, Outrage, Rollout). */
  countLockedMove(user: BattleCreature, move: MoveDef, a: Extract<Action, { kind: "move" }>, continuing: boolean, landed: boolean, turns = 1): void {
    if (user.fainted) return;
    const lt = move.lockTurns;
    if (lt) {
      const say = (m?: string) => { if (m) this.msg(m.replace(/\{name\}/g, user.name)); };
      const lock = (left: number) => { user.locked = { moveId: move.id, kind: "rampage", turns: left, target: a.target, hits: turns }; };
      if (lt.runsOn) { if (landed && !continuing) { lock(lt.turns); say(lt.startMessage); } }
      else if (!landed) user.locked = null;
      else if (!continuing) { if (lt.turns > turns && user.status !== "slp") lock(lt.turns - turns); say(lt.startMessage); }
      else if (user.locked) {
        user.locked.hits = (user.locked.hits ?? 1) + turns;
        user.locked.turns -= turns;
        if (user.locked.turns <= 0) { user.locked = null; say(lt.endMessage); } else say(lt.continueMessage);
      }
      if (lt.blocksSleep && user.locked) this.wakeForUproar();
    }
    if (!move.rampage) return;
    // a miss or a blocked hit ends the rampage without confusion, except on its last turn
    if (!landed && !(continuing && user.locked && user.locked.turns <= 1)) { user.locked = null; return; }
    let left = 0;
    if (!continuing) left = (move.rampageTurns ?? randInt(this.rng, 2, 3)) - 1;
    else if (user.locked) left = user.locked.turns - 1;
    if (left > 0) user.locked = { moveId: move.id, kind: "rampage", turns: left, target: a.target };
    else if (!continuing || user.locked) {
      user.locked = null; // worn out: confused (the volatile's own message says so)
      if (!move.rampageNoConfusion && !user.volatiles.has("confusion")) this.addVolatile(user, user, "confusion");
    }
  },

  /** When in a damaging move one of its effects happens; see oneHit and afterLanding. */
  phaseOf(e: MoveEffect): EffectPhase {
    const x = e as { chance?: number; toSelf?: boolean; toAllies?: boolean; target?: string; ownSide?: boolean; afterMove?: boolean };
    if (e.type === "recoil" || e.type === "drain") return "none"; // recoilFrom, drainFrom
    if (e.type === "selfSwitch" || x.afterMove) return "end";
    if (x.chance !== undefined) return "chance";
    if (e.type === "forceSwitch") return "drag";
    if (e.type === "clearAllBoosts") return e.targetOnly ? "hit" : "all";
    if (e.type === "clearHazards" || e.type === "setHazard") return "after";
    if (e.type === "stat") return x.target === "self" || x.ownSide ? "self" : "hit";
    if (e.type === "volatile") return x.toSelf || x.toAllies ? "self" : "hit";
    if (e.type === "heal") return x.target === "target" ? "hit" : "self";
    return ["cureStatus", "setWeather", "setTerrain", "setPseudo", "setSideCondition", "turnRetype", "cureTeam"].includes(e.type) ? "self" : "hit";
  },
  /** The hit a Counter-style move answers: the last one a foe landed this turn, of the category it asks for. */
  counterRecord(user: BattleCreature, move: MoveDef): HitRecord | undefined {
    if (move.fixedDamage?.kind !== "counter") return undefined;
    const cat = move.fixedDamage.category as "physical" | "special" | undefined;
    return cat ? user.lastHits[cat] : user.lastHits.any;
  },
  /** The damage a decoy still in one piece would take for its holder (Disguise; Ice Face only from physical moves). */
  decoyHolds(user: BattleCreature | undefined, t: BattleCreature, category?: MoveDef["category"]): boolean {
    const dc = this.defHooks(user, t).decoy;
    return !!dc && !t.decoyUsed && !!category && category !== "status" && (!dc.category || dc.category === category);
  },
});
