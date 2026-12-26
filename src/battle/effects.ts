/** What moves do besides damage: every effect in the data (applyEffectsInner), stat changes, statuses and volatiles. */
import { chance, randInt } from "../core/rng";
import type { BoostKey, Id, MajorStatus, MoveDef, RandomStatusRules, VolatileDef, StatKey } from "../core/types";
import type { BattleCreature } from "./creature";
import type { EffectPhase, Side } from "./types";
import { ORDER, STAT_LABEL, VOLATILE_ALIASES, addStats, modify, part, zeroBoosts } from "./util";

export const effects = part({
  /** The stockpile goes, and with it the stat stages it gave. */
  releaseStockpile(c: BattleCreature) {
    if (!c.stockpile) return;
    c.stockpile = 0;
    for (const [k, v] of Object.entries(c.stockpileGains) as [BoostKey, number][]) c.boosts[k] = Math.max(-6, Math.min(6, c.boosts[k] - v));
    c.stockpileGains = {};
    this.msg(`${c.name}'s stockpiled effect wore off!`);
  },
  /** Whoever makes contact with a holder of a contactStatus volatile gets that status (Beak Blast). */
  contactStatusFrom(user: BattleCreature, target: BattleCreature, move: MoveDef) {
    if (user.fainted || user.status || user === target || !this.makesContact(user, move)) return;
    for (const v of [...target.volatiles.keys()]) {
      const cs = this.data.volatiles.get(v)?.contactStatus;
      if (cs && !user.status && !this.statusImmune(user, cs, target)) this.inflictStatus(user, cs, target);
    }
  },
  /** Heal Block keeps c from getting HP back. It has no say over what a Z-Move does. */
  healBlocked(c: BattleCreature): boolean { return !this.zRunning && this.hasVolatileWith(c, (d) => !!d.blocksHealing); },
  heal(c: BattleCreature, amount: number) {
    if (c.fainted || this.healBlocked(c)) return;
    let more = 1;
    if (c.isActive) for (const a of this.ownSide(c).active) if (a && !a.fainted) more = Math.max(more, a.hooks.sideHealing ?? 1);
    c.hp = c.hp + Math.max(1, Math.floor(amount * more));
    this.checkThreshold(c);
  },
  /** Changes c's stats; true if any of them moved (or the change was thrown back at its source). plain: its ability doesn't turn the change around or double it. */
  boost(c: BattleCreature, stats: Partial<Record<BoostKey, number>>, source?: BattleCreature, reflected = false, plain = false): boolean {
    if (c.fainted || !c.isActive) return false;
    const mult = plain ? 1 : this.defHooks(this.currentMoveUser ?? undefined, c).statChangeMultiplier ?? 1;
    let moved = false;
    const gained: Partial<Record<BoostKey, number>> = {};
    for (const [k, v0] of Object.entries(stats) as [BoostKey, number][]) {
      const v = v0 * mult;
      if (v < 0 && source && source !== c && !(this.effectMoveId && this.slipsPast(source, c)) && [...this.ownSide(c).conditions.keys()].some((id) => this.data.sideConditions.get(id)?.blocksStatDrops)) {
        this.msg(`${c.name} is protected by the mist!`); continue;
      }
      if (v < 0 && source && source !== c && this.heldOf(c)?.blocksFoeStatDrops) {
        this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} prevents its stats from being lowered!`); continue;
      }
      if (v < 0 && (source && source !== c ? this.defHooks(source, c) : c.hooks).keepsStats) {
        this.msg(`[${this.hookName(c, "keepsStats")}] ${c.name}'s ${STAT_LABEL[k]} was not lowered!`); continue;
      }
      const veil = v < 0 ? this.allyGuardFor(c, source) : undefined;
      if (veil) { this.msg(`[${this.abilityName(veil)}] ${c.name}'s stats were not lowered!`); continue; }
      if (v < 0 && source && source !== c) {
        const p = this.defHooks(source, c).preventStatDrops;
        if (p === true || p?.includes(k)) { this.msg(`[${this.hookName(c, "preventStatDrops", k)}] ${c.name}'s ${STAT_LABEL[k]} was not lowered!`); continue; }
        if (!reflected && this.defHooks(source, c).mirrorStats) {
          this.msg(`[${this.abilityName(c)}] ${c.name} reflected the stat drop!`);
          this.boost(source, { [k]: v0 }, c, true);
          moved = true;
          continue;
        }
      }
      const before = c.boosts[k];
      c.boosts[k] = Math.max(-6, Math.min(6, before + v));
      const custom = c.boosts[k] !== before && this.boostMessages?.c === c ? this.boostMessages.lines[k] : undefined;
      if (custom !== undefined) { if (custom) this.msg(custom.replaceAll("{name}", c.name)); }
      else if (c.boosts[k] !== before) this.msg(`${c.name}'s ${STAT_LABEL[k]} ${v > 0 ? "rose" : "fell"}${Math.abs(v) > 2 ? " drastically" : Math.abs(v) > 1 ? (v > 0 ? " sharply" : " harshly") : ""}!`);
      else if (v !== 0) this.msg(`${c.name}'s ${STAT_LABEL[k]} won't go any ${v > 0 ? "higher" : "lower"}!`);
      if (c.boosts[k] < before) c.loweredTurn = this.thisTurn();
      if (c.boosts[k] > before) c.raisedTurn = this.thisTurn();
      if ((k === "eva" && c.boosts[k] > before) || ((k === "eva" || k === "acc") && c.boosts[k] < before)) this.queueStageEvent("accuracyEvasion");
      if (c.boosts[k] !== before) moved = true;
      if (c.boosts[k] > before) gained[k] = (gained[k] ?? 0) + c.boosts[k] - before;
      // not when the move that lowered it takes its user out anyway (Parting Shot)
      if (c.boosts[k] < before && !(this.fieldTrigger?.move.category === "status" && this.fieldTrigger.move.onHitEffects.some((e) => e.type === "selfSwitch"))) c.waiting.dropped = true;
      // once for every stat a foe lowers (Defiant)
      if (c.boosts[k] < before && source && source.side !== c.side && c.hooks.onStatDropped) this.boost(c, c.hooks.onStatDropped.stats);
    }
    if (!Object.keys(gained).length) return moved;
    const pal = c.hooks.sharesRaises && !this.sharingRaises && !(source && source !== c && source.side === c.side) ? this.allyOf(c) : null;
    if (pal && !pal.fainted) {
      this.sharingRaises = true;
      try { this.boost(pal, gained); } finally { this.sharingRaises = false; }
    }
    if (this.copyingBoosts) return moved;
    for (const o of this.foeSide(c).active) {
      if (!o || o.fainted) continue;
      if (o.hooks.copyFoeBoosts) o.waiting.ability = addStats(o.waiting.ability, gained);
      if (this.heldOf(o)?.copiesFoeBoosts) o.waiting.item = addStats(o.waiting.item, gained);
    }
    return moved;
  },
  /**
   * What answers stat changes waits until the move (or the entry, the transformation, the turn) is over: lowered stats go back to normal
   * (White Herb), a foe's gains are copied (Opportunist, Mirror Herb), and a holder whose stats fell leaves (Eject Pack).
   */
  settleBoosts(only?: BattleCreature): void {
    const all = only ? [only] : this.bySpeed();
    for (const c of all) {
      if (c.fainted || !this.heldOf(c)?.restoresLoweredStats || !Object.values(c.boosts).some((b) => b < 0)) continue;
      this.msg(`${c.name} returned its lowered stats to normal using its ${this.data.getItem(c.item!).name}!`);
      this.consumeItem(c);
      for (const k of Object.keys(c.boosts) as BoostKey[]) if (c.boosts[k] < 0) c.boosts[k] = 0;
    }
    for (const c of all) {
      const { ability, item } = c.waiting;
      c.waiting.ability = c.waiting.item = undefined;
      if (c.fainted) continue;
      this.copyingBoosts = true;
      try {
        if (ability && c.hooks.copyFoeBoosts) {
          this.msg(`[${this.abilityName(c)}] ${c.name} copied its foe's stat changes!`);
          this.boost(c, ability, c);
        }
        if (item && this.heldOf(c)?.copiesFoeBoosts) {
          this.msg(`${c.name} used its ${this.data.getItem(c.item!).name} to copy its foe's stat changes!`);
          this.consumeItem(c);
          this.boost(c, item);
        }
      } finally { this.copyingBoosts = false; }
    }
    for (const c of all) {
      if (!c.waiting.dropped) continue;
      c.waiting.dropped = false; // it goes now or not at all: only one creature at a time leaves this way
      if (c.fainted || !this.heldOf(c)?.ejectOnStatDrop || c.commanding || c.commandedBy || this.pendingEjects.length || !this.benchOf(c).length) continue;
      this.msg(`${c.name} is switched out with the ${this.data.getItem(c.item!).name}!`);
      this.consumeItem(c);
      this.pendingEjects.push({ holder: c, how: "pack" });
    }
  },
  fmtVolatile(text: string, c: BattleCreature, def: VolatileDef) {
    return text.replace(/\{name\}/g, c.name).replace(/\{volatile\}/g, def.name);
  },
  /** Puts a condition up for c's side (Reflect, Tailwind, Mist). */
  raiseSide(c: BattleCreature, id: string, turns: number): void {
    const def = this.data.sideConditions.get(id)!, side = this.ownSide(c);
    side.conditions.set(id, turns);
    this.msg((def.startMessage ?? "{cond} blew in behind {name}'s team!").replace(/\{name\}/g, c.name).replace(/\{cond\}/g, def.name));
    if ((def.speedMultiplier ?? 1) > 1) for (const x of side.active) if (x && !x.fainted) this.catchTailwind(x);
  },
  hasVolatileWith(c: BattleCreature, test: (d: VolatileDef) => boolean): boolean {
    for (const [v] of c.volatiles) { const d = this.data.volatiles.get(v); if (d && test(d)) return true; }
    return false;
  },
  /** Rolls whether another guard in a row works, and counts it. */
  guardHolds(c: BattleCreature): boolean {
    const ok = c.protectStreak <= 0 || chance(this.rng, Math.pow(1 / 3, Math.min(6, c.protectStreak)));
    if (ok) this.countGuard(c); else c.protectStreak = 0;
    return ok;
  },
  countGuard(c: BattleCreature) { c.protectStreak++; c.guardTurn = this.turn; },
  /** True for a volatile that guards the user this turn (Protect, Endure): they share the repeat penalty. */
  isGuard(v: string) { const d = this.data.volatiles.get(VOLATILE_ALIASES[v] ?? v); return !!(d?.protect || d?.endure); },
  endVolatile(c: BattleCreature, v: string) {
    const def = this.data.volatiles.get(v);
    c.volatiles.delete(v);
    c.volatileSource.delete(v);
    if (def?.disablesLastMove) c.disabledMove = null;
    if (def?.locksLastMove) c.encoreMove = null;
    if (def?.substitute) c.substituteHp = 0;
    const end = def ? def.endMessage : undefined;
    if (end === undefined) this.msg(`${c.name}'s ${def?.name ?? v} wore off.`);
    else if (end) this.msg(this.fmtVolatile(end, c, def!));
    if (def?.onEndStatus && !c.fainted && !c.status && !this.statusImmune(c, def.onEndStatus)) this.inflictStatus(c, def.onEndStatus);
    if (def?.faintOnEnd && !c.fainted) this.applyDamage(c, c.hp, {});
  },
  /** End-of-turn damage and healing from all of a creature's volatiles (Leech Seed, binding, Ingrain), without counting them down. */
  volatileResiduals(c: BattleCreature) { for (const v of [...c.volatiles.keys()]) this.volatileResidual(c, v); },
  /** A volatile's place in the end of the turn: it counts down and may end (true if that is all it did); if not, it does what it does every turn. */
  volatileTurnEnd(c: BattleCreature, v: string): boolean {
    const n = c.volatiles.get(v), def = this.data.volatiles.get(v);
    if (n === undefined) return true;
    if (v === "flinch") { c.volatiles.delete(v); return true; }
    // an encore is over once the move has no PP left
    if (def?.locksLastMove && !c.ref.moves.some((m) => m.id === c.encoreMove && m.pp > 0)) { this.endVolatile(c, v); return true; }
    if (n > 0 && !def?.countOnMove) {
      if (def?.countdownMessage) this.msg(this.fmtVolatile(def.countdownMessage, c, def).replace(/\{n\}/g, String(n - 1)));
      if (n <= 1) { this.endVolatile(c, v); return true; }
      c.volatiles.set(v, n - 1);
    }
    this.volatileResidual(c, v);
    return false;
  },
  volatileResidual(c: BattleCreature, v: string) {
    const def = this.data.volatiles.get(v);
    if (!def || c.fainted) return;
    const src = c.volatileSource.get(v);
    if (def.endsWhenSourceLeaves && (!src || src.c.fainted || !src.c.isActive)) { c.volatiles.delete(v); c.volatileSource.delete(v); return; }
    if (def.needsStatus && !this.hasStatus(c, def.needsStatus) && !this.statusWaived(v)) { c.volatiles.delete(v); c.volatileSource.delete(v); return; }
    let r = def.residual;
    for (const p of this.fieldParts()) {
      const o = p.mods.volatileResiduals?.[v];
      if (o && !o.exceptTypes?.some((t) => c.types.includes(t)) && (!o.moves || (src?.move !== undefined && o.moves.includes(src.move)))) {
        const { moves: _m, exceptTypes: _e, ...rest } = o;
        r = { ...(r ?? {}), ...rest } as typeof r;
      }
    }
    const rstats = (r as { stats?: Partial<Record<BoostKey, number>> } | undefined)?.stats ?? def.residualStats;
    if (rstats) this.boost(c, rstats, src && src.c !== c ? src.c : undefined);
    if (!r || c.fainted) return;
    const healer = r.drainToSource && src ? this.sides[src.side].active[src.slot] : null;
    if (r.drainToSource && (!healer || healer.fainted)) return; // nobody there to drain it
    const rsd = (r as { randomStatDrop?: number }).randomStatDrop;
    if (rsd) {
      const open = (["atk", "def", "spa", "spd", "spe", "acc", "eva"] as BoostKey[]).filter((k) => c.boosts[k] > -6);
      if (open.length) this.boost(c, { [open[randInt(this.rng, 0, open.length - 1)]]: -rsd }, src && src.c !== c ? src.c : undefined);
      if (c.fainted) return;
    }
    if (r.damagePercent) {
      if (r.message) this.msg(this.fmtVolatile(r.message, c, def));
      let pct = src?.damage ?? r.damagePercent;
      if (r.typeMultiplier?.types.some((t) => c.types.includes(t))) pct *= r.typeMultiplier.multiplier;
      const dealt = this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * pct)), { indirect: true });
      if (healer && dealt > 0) {
        if (c.hooks.drainHurts) this.oozeHurts(healer, c, dealt);
        else this.healMI(healer, Math.round(dealt * (r.drainHealMultiplier ?? 1) * (r.rootBoosted ? this.drainBoost(healer) : 1)));
      }
    }
    if (r.healPercent && c.hp < c.maxHp) {
      const rm = r.rootBoosted ? this.drainBoost(c) : 1;
      this.healMI(c, rm === 1 ? c.maxHp * r.healPercent : Math.round(Math.floor(c.maxHp * r.healPercent) * rm));
      if (r.message) this.msg(this.fmtVolatile(r.message, c, def));
    }
  },
  /** A field's random status can't reach this target. */
  randomStatusBlocked(r: RandomStatusRules, user: BattleCreature, t: BattleCreature): boolean {
    if (r.immuneTypes?.some((ty) => t.types.includes(ty)) && !r.immuneTypesIgnoredBy?.includes(user.ability)) return true;
    if (r.immuneAbilities?.includes(this.defHooks(user, t) === t.hooks ? t.ability : "")) return true;
    if (t.item && r.immuneItems?.includes(t.item)) return true;
    return false;
  },
  /** heal() for healing that comes from a move or a held item: a field can scale it. */
  healMI(c: BattleCreature, amount: number) {
    let m = 1;
    for (const p of this.fieldParts()) m *= p.mods.moveItemHealMultiplier ?? 1;
    this.heal(c, m === 1 ? amount : amount * m);
  },
  applyEffects(user: BattleCreature, move: MoveDef, allTargets: BattleCreature[], once: Set<string>, damageDealt: number, phase?: EffectPhase) {
    const prevEffectMove = this.effectMoveId, prevZ = this.zRunning;
    this.effectMoveId = move.id;
    this.zRunning = !!move.isZ;
    try { this.applyEffectsInner(user, move, allTargets, once, damageDealt, phase); } finally { this.effectMoveId = prevEffectMove; this.zRunning = prevZ; }
  },
  applyEffectsInner(user: BattleCreature, move: MoveDef, allTargets: BattleCreature[], once: Set<string>, damageDealt: number, phase?: EffectPhase) {
    let statsMoved = false; // a stat change of this move did something
    const workedBefore = this.effectWorked;
    this.effectWorked = false;
    let over = false; // nothing after this part happens
    // nothing came of it, and a message has said why
    const missed = () => { this.failSaid = this.effectMissed = true; };
    // an effect on several creatures did nothing only if it did nothing to all of them
    const each = (list: BattleCreature[], fn: (t: BattleCreature) => boolean | void) => {
      let ok = false;
      for (const t of list) { this.effectMissed = false; if (fn(t) !== false && !this.effectMissed) ok = true; }
      this.effectMissed = !ok;
    };
    for (const [i, e] of (move.onHitEffects ?? []).entries()) {
      if (over) break;
      if (phase && this.phaseOf(e) !== phase) continue;
      const cat = (e as { ifCategory?: MoveDef["category"] }).ifCategory;
      if (cat && cat !== move.category) continue;
      const key = `${i}`;
      const tf = e as { ifTargetRaisedThisTurn?: boolean; ifTargetMoved?: boolean };
      const targets = allTargets.filter((t) => (!tf.ifTargetRaisedThisTurn || t.raisedTurn === this.thisTurn()) && (!tf.ifTargetMoved || t.movedThisTurn));
      if ((tf.ifTargetRaisedThisTurn || tf.ifTargetMoved) && !targets.length) continue;
      const secondary = move.category !== "status" && (e as { chance?: number }).chance !== undefined;
      if (secondary && user.hooks.suppressSecondaries) continue;
      const sideMult = [...this.ownSide(user).conditions.keys()].reduce((m, id) => m * (this.data.sideConditions.get(id)?.secondaryChanceMultiplier ?? 1), 1);
      const flinchNoAbility = e.type === "volatile" && e.volatile === "flinch" && this.fieldParts().some((p) => p.mods.flinchIgnoresAbilityChance);
      const chanceMult = secondary ? (flinchNoAbility ? 1 : user.hooks.secondaryChanceMultiplier ?? 1) * this.fieldParts().reduce((m, p) => m * (p.mods.secondaryChanceMultiplier ?? 1), 1) * sideMult * (move.widened ? 0.5 : 1) : 1;
      const roll = (p?: number) => p === undefined || chance(this.rng, Math.min(100, p * chanceMult) / 100);
      const shielded = (t: BattleCreature) => secondary && t !== user && (!!this.defHooks(user, t).blockSecondaries || !!this.heldOf(t)?.blockSecondaries);
      const ut = e as { userTypes?: string[]; notUserTypes?: string[]; targetTypes?: string[] };
      if (ut.userTypes && !ut.userTypes.some((x) => user.types.includes(x))) continue;
      if (ut.notUserTypes?.some((x) => user.types.includes(x))) continue;
      const tt = ut.targetTypes;
      if (tt && !targets.some((x) => x !== user && x.types.some((y) => tt.includes(y)))) continue;
      this.effectMissed = false;
      switch (e.type) {
        case "stat":
          if (e.hpCost) {
            if (once.has(key)) break; once.add(key);
            const cost = Math.floor(user.maxHp * e.hpCost);
            const room = Object.entries(e.stats).some(([k, n]) => (n ?? 0) > 0 ? user.boosts[k as BoostKey] < 6 : user.boosts[k as BoostKey] > -6);
            if (user.hp <= cost || !room) { this.fail(); break; }
            user.hp -= cost;
            // the message stands in for the usual lines, unless an ability turns the change around (Contrary)
            const own = (user.hooks.statChangeMultiplier ?? 1) > 0 ? e.message : undefined;
            if (own) this.boostMessages = { c: user, lines: Object.fromEntries(Object.keys(e.stats).map((k, i) => [k, i ? "" : own])) };
            try { if (!this.boost(user, e.stats)) missed(); } finally { if (own) this.boostMessages = null; }
            break;
          }
          if (e.doubledInWeather?.includes(this.weatherAt(user, user) ?? "")) {
            if (!once.has(key) && !this.boost(user, Object.fromEntries(Object.entries(e.stats).map(([k, v]) => [k, v * 2])))) missed();
            once.add(key);
          } else if (e.ownSide) {
            if (once.has(key)) break; once.add(key);
            const pal = this.allyOf(user);
            const hit = [user, ...(pal ? [pal] : [])].filter((c) => !c.fainted && (!e.onlyAbilities || e.onlyAbilities.includes(c.ability)));
            if (!hit.length) { this.fail(); break; }
            each(hit, (c) => {
              const m = e.abilityMultiplier?.abilities.includes(c.ability) ? e.abilityMultiplier.multiplier : 1;
              return this.boost(c, m === 1 ? e.stats : Object.fromEntries(Object.entries(e.stats).map(([k, v]) => [k, v * m])), c === user ? undefined : user);
            });
            if (this.effectMissed) missed();
          } else if (e.allWithTypes) {
            if (once.has(key)) break; once.add(key);
            const types = e.allWithTypes;
            const hit = this.allActive().filter((c) => !c.fainted && ((e.includeUser && c === user) || (types.some((t) => c.types.includes(t)) && (!e.grounded || this.isGrounded(c)))));
            if (!hit.length) { this.fail(); break; }
            each(hit, (c) => this.boost(c, e.stats, c === user ? undefined : user));
            if (this.effectMissed) missed();
          } else if (e.target === "self") { if (!once.has(key) && roll(e.chance) && !this.boost(user, e.stats)) missed(); once.add(key); }
          else {
            let tried = false, moved = false;
            for (const t of targets) {
              if (e.notThroughSubstitute && t.substituteHp > 0 && t !== user && !user.hooks.infiltrator) continue;
              if (t.fainted || shielded(t) || (e.ifTargetStatus && !(t.status && e.ifTargetStatus.includes(t.status)))) continue;
              if (!roll(e.chance)) continue;
              tried = true;
              if (this.boost(t, e.stats, user)) moved = statsMoved = true;
            }
            if (!moved) { if (tried) missed(); else this.effectMissed = true; }
          }
          break;
        case "status":
          each(targets, (t) => {
            if (t.fainted || shielded(t) || !roll(e.chance)) return false;
            if (e.randomStatus && this.randomStatusBlocked(e.randomStatus, user, t)) return false;
            const only = e.randomStatus?.onlyFor?.abilities.includes(t.ability) ? e.randomStatus.onlyFor.status : undefined;
            const pickedS = only ?? (e.statusOneOf?.length ? e.statusOneOf[randInt(this.rng, 0, e.statusOneOf.length - 1)] : e.status);
            if (pickedS === "confusion") { if (t.volatiles.has("confusion")) return false; this.addVolatile(user, t, "confusion"); return; }
            const s = pickedS;
            // only a status move announces failure; a damaging move's added effect fails silently
            if (move.category === "status") { if (t.status) return false; this.inflictStatus(t, s, user); }
            else if (!t.status && !this.statusImmune(t, s, user)) this.inflictStatus(t, s, user);
          });
          break;
        case "volatile": {
          const immune = (c: BattleCreature) => !!this.data.volatiles.get(e.volatile)?.immuneTypes?.some((x) => c.types.includes(x));
          if (e.both) {
            const t = targets[0];
            if (!t || t === user || [t, user].some((c) => c.fainted || c.volatiles.has(e.volatile) || immune(c) || e.unlessHas?.some((v) => c.volatiles.has(v)))) { this.effectMissed = true; break; }
            this.addVolatile(t, user, e.volatile);
            this.addVolatile(user, t, e.volatile);
            break;
          }
          const foe = e.toFoe ? this.foeSide(user).active.find((f): f is BattleCreature => !!f && !f.fainted) : undefined;
          if (e.toFoe && !foe) { this.fail("But there was no target..."); break; }
          const allies = e.toAllies ? this.ownSide(user).active.filter((f): f is BattleCreature => !!f && !f.fainted && f !== user) : [];
          if (e.toAllies && !allies.length) { this.fail(); break; }
          // a move on everyone passes over those who already have it, unless that is all of them (Perish Song)
          if (move.target === "all" && targets.length && targets.every((t) => t.volatiles.has(e.volatile))) { this.fail(); break; }
          each(foe ? [foe] : e.toAllies ? allies : e.toSelf ? [user] : targets, (t) => {
            if (t.fainted || shielded(t) || !this.effectConditionMet(e.condition, user, t)) return false;
            const had = t.volatiles.has(e.volatile);
            if (had && move.target === "all") return false;
            if (had && move.category !== "status" && !this.data.volatiles.get(e.volatile)?.refreshes) {
              this.bringDown(t, e.volatile); // one that took off again after it (Smack Down on Fly)
              return false;
            }
            if (e.unlessHas?.some((v) => t.volatiles.has(v))) return;
            if ((e.unlessFailed && this.failSaid) || (move.category !== "status" && immune(t))) return false;
            if (!roll(e.chance)) return false;
            this.addVolatile(user, t, e.volatile, e.turns, e.substituteCost !== undefined ? { cost: e.substituteCost, hp: e.substituteHp ?? e.substituteCost } : undefined);
            if (e.hpCost && !had && t.volatiles.has(e.volatile) && !user.fainted) {
              const cost = Math.floor(user.maxHp * e.hpCost);
              if (cost >= user.hp) this.faintSelf(user); else user.hp -= cost;
            }
          });
          break;
        }
        case "cureStatus": {
          const cure = (c: BattleCreature) => {
            if (c.fainted || !c.status || (e.statuses && !e.statuses.includes(c.status))) return false;
            c.status = null;
            this.msg(`${c.name}'s status returned to normal!`);
          };
          if (e.target === "target") { each(targets, cure); break; }
          if (once.has(key)) break; once.add(key);
          each([user, ...(e.withAllies ? this.ownSide(user).active.filter((c): c is BattleCreature => !!c && c !== user) : [])], cure);
          if (this.effectMissed && !e.quiet) this.fail();
          break;
        }
        case "transferStatus": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], s = user.status;
          if (!t || t.fainted || !s || t.status || this.statusImmune(t, s, user)) { this.fail(); break; }
          this.inflictStatus(t, s, user);
          if (t.status) { user.status = null; this.msg(`${user.name}'s status returned to normal!`); }
          break;
        }
        case "reducePp": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (t && shielded(t)) break;
          const slot = t && !t.fainted && t.lastMoveId && !t.lastWasZ ? t.ref.moves.find((m) => m.id === t.lastMoveId) : undefined;
          const n = slot ? this.takePp(slot, e.amount) : 0;
          if (!slot || !n) { this.fail(); break; }
          this.msg(`It reduced the PP of ${t!.name}'s ${this.data.getMove(slot.id).name} by ${n}!`);
          break;
        }
        case "setAbility": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          const hk = (id: Id) => this.data.abilities.get(id)?.hooks ?? {};
          const nm = (id: Id) => this.data.abilities.get(id)?.name ?? id;
          const locked = (c: BattleCreature) => !!hk(c.ability).cantBeReplaced || !!this.heldOf(c)?.abilityShield;
          // Truant can't be talked over by a move that would give its holder another ability
          const kept = (c: BattleCreature) => locked(c) || !!hk(c.ability).keepsAgainstMoves;
          const mode = e.mode ?? "give";
          if (mode === "give") {
            if (!e.ability || t.ability === e.ability || kept(t)) { this.fail(); break; }
            this.changeAbility(t, e.ability);
            this.msg(`${t.name} acquired ${nm(t.ability)}!`);
            this.runSwitchInAbility(t);
          } else if (mode === "giveUsers") {
            if (t.ability === user.ability || hk(user.ability).cantBeCopied || kept(t)) { this.fail(); break; }
            this.changeAbility(t, user.ability);
            this.msg(`${t.name} acquired ${nm(t.ability)}!`);
            this.runSwitchInAbility(t);
          } else if (mode === "copyTargetToTeam") {
            if (hk(t.ability).cantBeCopied) { this.fail(); break; }
            const team = this.ownSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted && c.ability !== t.ability && !locked(c));
            if (!team.length) { this.fail(); break; }
            for (const c of team) { this.changeAbility(c, t.ability); this.msg(`${c.name} copied ${t.name}'s ${nm(t.ability)}!`); }
            for (const c of team) this.runSwitchInAbility(c);
          } else if (mode === "copyTarget") {
            if (t.ability === user.ability || hk(t.ability).cantBeCopied || locked(user)) { this.fail(); break; }
            this.changeAbility(user, t.ability);
            this.msg(`${user.name} copied ${t.name}'s ${nm(t.ability)}!`);
            this.runSwitchInAbility(user);
          } else {
            if ([t, user].some((c) => hk(c.ability).cantBeSwapped || this.heldOf(c)?.abilityShield)) { this.fail(); break; }
            const mine = user.ability;
            user.takeAbility(t.ability);
            t.takeAbility(mine);
            this.msg(`${user.name} swapped Abilities with its target!`);
            this.runSwitchInAbility(user);
            this.runSwitchInAbility(t);
          }
          break;
        }
        case "setTypes": {
          if (once.has(key)) break; once.add(key);
          const t = e.copyTarget || e.fromFirstMove || e.resistTargetLast ? user : targets[0];
          const src = targets[0];
          if (!t || t.fainted || ((e.copyTarget || e.resistTargetLast) && !src)) { if (e.resistTargetLast) this.fail(); break; }
          let nt: string[];
          if (e.copyTarget) { nt = src!.bareTypes.filter((x) => x !== "???"); if (!nt.length && src!.addedType) nt = ["Normal"]; }
          else if (e.resistTargetLast) {
            const lm = src && src.lastMoveId && this.data.moves.has(src.lastMoveId) ? this.data.getMove(src.lastMoveId).type : null;
            const opts = lm ? this.data.typechart.types.filter((x) => !user.types.includes(x) && this.typeCell(lm, x) < 1) : [];
            nt = opts.length ? [opts[randInt(this.rng, 0, opts.length - 1)]] : [];
          } else if (e.fromFirstMove) nt = user.ref.moves[0] ? [this.data.getMove(user.ref.moves[0].id).type].filter((x) => !user.types.includes(x)) : [];
          else if (e.addType) nt = t.types.includes(e.addType) ? [] : [e.addType];
          else nt = [...(e.types ?? [])];
          const same = !e.copyTarget && nt.join("/") === t.types.join("/");
          if (same && e.evenIfAlready && !t.terastallized && !t.hooks.typeFromItem) break;
          if (!nt.length || t.terastallized || (t.hooks.typeFromItem && !e.addType) || same) { this.fail(); break; }
          if (e.addType) t.addedType = e.addType;
          else { t.setTypes(nt); if (e.copyTarget) t.addedType = src!.addedType; }
          if (e.copyTarget) this.msg(`${user.name}'s type changed to match ${src!.name}'s!`);
          else if (e.addType) this.msg(`${e.addType} type was added to ${t.name}!`);
          else this.msg(`${t.name} transformed into the ${nt.join("/")} type!`);
          break;
        }
        case "cureTeam":
          if (once.has(key)) break; once.add(key);
          // a partner whose ability feeds on the move's type does so here too, but the scent itself doesn't reach it (Sap Sipper)
          for (const o of this.sides[user.side].active) {
            const ab = o && o !== user && !o.fainted && move.category === "status" ? this.soakFor(user, o, move.type, false) : undefined;
            if (o && ab?.by.stats) this.boost(o, ab.by.stats);
          }
          if (e.message) this.msg(e.message);
          each(this.sides[user.side].party.filter((p) => !p.taken), (p) => {
            if (p.fainted || !p.status) return false;
            // teammates whose ability keeps the move out, or who are behind a substitute, get nothing from it
            if (p !== user && move.category === "status" && (!!this.soakFor(user, p, move.type, false) || this.abilityImmune(p, move, move.type, user) || this.subBlocks(user, p, move))) return false;
            p.status = null;
            this.msg(`${p.name} was cured of its status!`);
          });
          break;
        case "randomStat": {
          if (once.has(key)) break; once.add(key);
          const t = e.toSelf ? user : targets[0] ?? user;
          if (t !== user && shielded(t)) { this.effectMissed = true; break; }
          if (!roll(e.chance)) { this.effectMissed = true; break; }
          const open = e.stats.filter((k) => (e.amount < 0 ? t.boosts[k] > -6 : t.boosts[k] < 6));
          if (t.fainted || !open.length) { if (e.quiet) this.effectMissed = true; else this.fail(); break; }
          if (!this.boost(t, { [open[randInt(this.rng, 0, open.length - 1)]]: e.amount }, user)) missed();
          break;
        }
        case "swapBoosts": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          for (const k of e.stats ?? (Object.keys(t.boosts) as BoostKey[])) [user.boosts[k], t.boosts[k]] = [t.boosts[k], user.boosts[k]];
          this.msg(e.message?.replace(/\{name\}/g, user.name) ?? `${user.name} switched stat changes with its target!`);
          break;
        }
        case "copyBoosts": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          for (const k of Object.keys(t.boosts) as BoostKey[]) user.boosts[k] = t.boosts[k];
          this.copyBoostVolatiles(t, user);
          this.msg(`${user.name} copied ${t.name}'s stat changes!`);
          break;
        }
        case "invertBoosts": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          const keys = Object.keys(t.boosts) as BoostKey[];
          if (keys.every((k) => t.boosts[k] === 0)) { this.fail(); break; }
          for (const k of keys) t.boosts[k] = -t.boosts[k] || 0;
          this.msg(`${t.name}'s stat changes were all reversed!`);
          break;
        }
        case "splitStats": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          for (const k of e.stats) { const avg = Math.floor((user.stats[k] + t.stats[k]) / 2); user.stats[k] = avg; t.stats[k] = avg; }
          user.rawStatsChanged = true; t.rawStatsChanged = true;
          this.msg(e.message?.replace(/\{name\}/g, user.name) ?? `${user.name} shared its power with the target!`);
          break;
        }
        case "swapStats": {
          if (once.has(key)) break; once.add(key);
          if (e.own) {
            this.tradeStats(user, e.own);
          } else {
            const t = targets[0];
            if (!t || t.fainted) break;
            for (const k of e.stats ?? []) [user.stats[k], t.stats[k]] = [t.stats[k], user.stats[k]];
            user.rawStatsChanged = true; t.rawStatsChanged = true;
          }
          if (e.message) this.msg(e.message.replace(/\{name\}/g, user.name));
          break;
        }
        case "splitHp": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          const avg = Math.floor((user.hp + t.hp) / 2);
          user.hp = avg; t.hp = avg;
          this.msg("The battlers shared their pain!");
          break;
        }
        case "healingWish": {
          if (once.has(key)) break; once.add(key);
          const side = this.sides[user.side], slot = side.active.indexOf(user);
          if (slot < 0 || !this.benchOf(user).length) { this.fail(); break; }
          this.healingWishes.push({ side: user.side, slot, restorePp: !!e.restorePp, message: e.message ?? "The healing wish came true for {name}!", stats: e.stats });
          this.faintSelf(user);
          break;
        }
        case "revive": {
          if (once.has(key)) break; once.add(key);
          const p = this.comrades(user).find((m) => m.fainted);
          if (!p) { this.fail(); break; }
          // one that still has its place on the field (doubles) comes in again like a creature sent out, and sits out what it had chosen
          const there = this.sides[user.side].active.includes(p);
          if (there) p.resetOnSwitchOut();
          p.hp = Math.max(1, Math.floor(p.maxHp * e.percent));
          p.status = null;
          this.msg(`${p.name} was revived and is ready to fight again!`);
          if (there) this.comeBack(p);
          break;
        }
        case "clearHazards": {
          if (once.has(key)) break; once.add(key);
          // aimed at an ally, a move that clears both sides only clears its own (Defog)
          const at = targets.find((t) => t !== user) ?? this.foeSide(user).active.find((f): f is BattleCreature => !!f && !f.fainted);
          const sides: [Side, string][] = [[this.ownSide(user), user.name]];
          this.effectMissed = true; // until something goes
          if (e.sides === "both" && at?.side !== user.side) sides.push([this.foeSide(user), at?.name ?? "the foe"]);
          for (const [side, who] of sides) for (const [id] of [...side.hazards]) {
            side.hazards.delete(id);
            this.effectMissed = false;
            this.msg(`The ${this.data.hazards.get(id)?.name ?? id} around ${who}'s team disappeared!`);
          }
          if (at) for (const id of e.conditions ?? []) {
            if (this.sides[at.side].conditions.delete(id)) { this.effectMissed = false; this.msg(`${at.name}'s team's ${this.data.sideConditions.get(id)?.name ?? id} wore off!`); }
          }
          for (const v of e.volatiles ?? []) if (user.volatiles.has(v)) { user.volatiles.delete(v); user.volatileSource.delete(v); this.effectMissed = false; this.msg(`${user.name} was freed from ${this.data.volatiles.get(v)?.name ?? v}!`); }
          if (e.removesSubstitutes) for (const c of this.allActive()) for (const [v] of [...c.volatiles]) {
            if (!this.data.volatiles.get(v)?.substitute) continue;
            c.volatiles.delete(v); c.volatileSource.delete(v); c.substituteHp = 0; this.effectMissed = false;
            this.msg(`${c.name}'s substitute faded!`);
          }
          if (e.message) this.msg(e.message.replaceAll("{name}", user.name));
          break;
        }
        case "clearConditions": {
          if (once.has(key)) break; once.add(key);
          let any = false;
          for (const side of this.sides) if (e.sides === "both" || side.id !== user.side) for (const id of e.conditions) any = side.conditions.delete(id) || any;
          if (!any) this.fail(); else if (e.message) this.msg(e.message);
          break;
        }
        case "cutHp": {
          if (once.has(key)) break; once.add(key);
          const hit = targets.filter((x) => !x.fainted && x.hp > 1);
          if (!hit.length) { this.fail(); break; }
          for (const x of hit) this.applyDamage(x, x.hp * e.percent);
          if (e.message) this.msg(e.message);
          break;
        }
        case "turnOrder": {
          if (once.has(key)) break; once.add(key);
          const t = e.partner ? this.ownSide(user).active.find((x) => !!x && x !== user && !x.fainted) : targets[0], q = this.turnQueue;
          const at = t && q ? q.findIndex((x, i) => i > this.turnPos && x.c === t) : -1;
          if (!t || !q || at < 0) { if (!e.partner) this.fail(); break; }
          if (e.position === "next") this.actNext(q[at]);
          else { const [entry] = q.splice(at, 1); entry.order = ORDER.last; q.push(entry); }
          if (e.message) this.msg(e.message.replace(/\{name\}/g, t.name));
          break;
        }
        case "repeatMove": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], q = this.turnQueue;
          const id = t && !t.fainted && !t.lastWasZ ? t.lastMoveId : null;
          const idx = t && id ? t.ref.moves.findIndex((x) => x.id === id) : -1;
          const mv = id && this.data.moves.has(id) ? this.data.getMove(id) : undefined;
          const next = t && this.willMove(t) ? this.chosen.get(t) : undefined;
          if (!t || !q || !mv || idx < 0 || t.ref.moves[idx].pp <= 0 || t.locked || mv.charge || mv.recharge
            || (next?.kind === "move" && this.moveFor(t, next).preTurn) // busy with something it prepares for (Focus Punch)
            || mv.flags.includes("failinstruct") || mv.flags.includes("charge")) { this.fail(); break; }
          q.splice(this.turnPos + 1, 0, { a: { kind: "move", slot: this.sides[t.side].active.indexOf(t), moveIndex: idx, target: t.lastAim }, c: t, side: this.sides[t.side], order: ORDER.next, edge: 0, prio: 0, spe: 0, tie: 0 });
          this.msg(`${t.name} followed ${user.name}'s instructions!`);
          break;
        }
        case "loseWeight":
          if (once.has(key)) break; once.add(key);
          if (!this.effectWorked || user.weightLost + 1 >= Math.round((user.species.weightKg ?? 0) * 10)) { this.effectMissed = true; break; }
          user.weightLost += e.kg * 10;
          this.msg(e.message.replaceAll("{name}", user.name));
          break;
        case "stockpile": {
          if (once.has(key)) break; once.add(key);
          user.stockpile++;
          this.msg(`${user.name} stockpiled ${user.stockpile}!`);
          const before = { ...user.boosts };
          this.boost(user, e.stats);
          for (const k of Object.keys(e.stats) as BoostKey[]) user.stockpileGains[k] = (user.stockpileGains[k] ?? 0) + user.boosts[k] - before[k];
          break;
        }
        case "releaseStockpile": {
          if (once.has(key)) break; once.add(key);
          const cures = e.curesStatusAt !== undefined && user.stockpile >= e.curesStatusAt && !!user.status;
          if (e.heals?.length) {
            if (user.hp >= user.maxHp && !cures) { this.fail(); this.releaseStockpile(user); break; }
            if (user.hp < user.maxHp) {
              this.healMI(user, modify(user.maxHp, e.heals[Math.min(user.stockpile, e.heals.length) - 1]));
              this.msg(`${user.name} regained health!`);
            }
          }
          if (cures) { user.status = null; this.msg(`${user.name}'s status returned to normal!`); }
          this.releaseStockpile(user);
          break;
        }
        case "eatBerries": {
          if (once.has(key)) break; once.add(key);
          // whatever else keeps a berry from being eaten or items from working doesn't count here
          const eaters = (e.ownOnly ? [user] : this.allActive()).filter((c) => !c.fainted && !!c.item && !!this.fieldHeld(c.item)?.berry && (c === user || !this.hiddenIn(c)));
          if (!eaters.length) { this.fail(); break; }
          if (e.message) this.msg(e.message);
          for (const c of eaters) {
            const id = c.item!;
            this.msg(`${c.name} ate its ${this.data.getItem(id).name}!`);
            this.consumeItem(c);
            this.applyBerry(c, id);
          }
          break;
        }
        case "swapPositions": {
          if (once.has(key)) break; once.add(key);
          const side = this.ownSide(user), i = side.active.indexOf(user);
          const j = side.active.findIndex((c, k) => k !== i && !!c && !c.fainted);
          // again and again it works less often, like a guard; a try without an ally counts too
          if (e.stall) {
            if (user.swapStreak > 0 && !chance(this.rng, Math.pow(1 / 3, Math.min(6, user.swapStreak)))) { user.swapStreak = 0; this.fail(); break; }
            user.swapStreak++; user.swapTurn = this.turn;
          }
          if (i < 0 || j < 0 || side.teams.length > 1) { this.fail(); break; } // each trainer of a tag battle keeps its place
          const ally = side.active[j]!;
          [side.active[i], side.active[j]] = [ally, user];
          for (const q of this.turnQueue ?? []) {
            if (q.c === user) q.a = { ...q.a, slot: j };
            else if (q.c === ally) q.a = { ...q.a, slot: i };
          }
          this.msg(`${user.name} and ${ally.name} switched places!`);
          if (e.castle && !side.castled) {
            side.castled = true;
            this.msg(e.castle.message.replaceAll("{name}", user.name).replaceAll("{ally}", ally.name));
            this.boost(user, e.castle.self);
            this.boost(ally, e.castle.ally, user);
          }
          break;
        }
        case "transform": {
          if (once.has(key)) break; once.add(key);
          const t = targets.find((x) => x !== user && !x.fainted);
          if (!t || !this.transformInto(user, t)) this.fail();
          break;
        }
        case "copyMove": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], idx = user.ref.moves.findIndex((x) => x.id === move.id);
          const id = t && !t.fainted && !t.lastWasZ ? t.lastMoveId : null;
          const mv = id && this.data.moves.has(id) ? this.data.getMove(id) : undefined;
          if (user.transformed || idx < 0 || !mv || mv.flags.includes(e.permanent ? "nosketch" : "failmimic") || user.ref.moves.some((x) => x.id === mv.id)) { this.fail(); break; }
          if (!e.permanent) user.mimicked.push({ index: idx, slot: user.ref.moves[idx] });
          user.ref.moves[idx] = { id: mv.id, pp: mv.pp, maxPp: mv.pp };
          this.msg(e.permanent ? `${user.name} sketched ${mv.name}!` : `${user.name} learned ${mv.name}!`);
          break;
        }
        case "swapSides": {
          if (once.has(key)) break; once.add(key);
          // a guard put up this turn stays where it is
          const [a, b] = this.sides, going = [a, b].map((s) => [...s.conditions].filter(([id]) => !this.data.sideConditions.get(id)?.guards));
          if (!a.hazards.size && !b.hazards.size && !going.some((l) => l.length)) { this.fail(); break; }
          [a.hazards, b.hazards] = [b.hazards, a.hazards];
          for (const [i, s] of [a, b].entries()) for (const [id] of going[i]) s.conditions.delete(id);
          for (const [i, s] of [b, a].entries()) for (const [id, n] of going[i]) s.conditions.set(id, n);
          this.msg(`${user.name} swapped the battle effects affecting each side of the field!`);
          break;
        }
        case "swapItems": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          const goes = (c: BattleCreature, to: BattleCreature) => !c.item || this.itemRemovable(c, to);
          if (!t || t.fainted || (!user.item && !t.item) || !goes(user, t) || !goes(t, user) || (t.item && this.defHooks(user, t).stickyHold)) { this.fail(); break; }
          [user.item, t.item] = [t.item, user.item];
          user.lockedMove = t.lockedMove = null; // a new item starts without a lock
          this.msg(`${user.name} switched items with its target!`);
          if (user.item) this.msg(`${user.name} obtained ${this.data.getItem(user.item).name}.`);
          if (t.item) this.msg(`${t.name} obtained ${this.data.getItem(t.item).name}.`);
          break;
        }
        case "removeItem":
          each(targets, (t) => {
            if (t.fainted || !t.item || !this.itemRemovable(t) || this.defHooks(user, t).stickyHold) return false;
            this.msg(`${user.name} corroded ${t.name}'s ${this.data.getItem(t.item).name}!`);
            t.item = null;
            if (e.statsOnRemoval) this.boost(t, e.statsOnRemoval, user);
          });
          break;
        case "restoreItem":
          if (once.has(key)) break; once.add(key);
          if (user.item || !user.lastConsumed) { this.fail(); break; }
          user.item = user.lastConsumed;
          user.lastConsumed = null;
          this.msg(`${user.name} found one ${this.data.getItem(user.item).name}!`);
          break;
        case "delayedHeal":
          each(targets, (t) => {
            const slot = this.sides[t.side].active.indexOf(t);
            if (t.fainted || slot < 0 || !roll(e.chance)) return false;
            if (this.wishes.some((w) => w.side === t.side && w.slot === slot)) { this.fail(); return; }
            this.wishes.push({ side: t.side, slot, from: user.name, amount: Math.floor(user.maxHp * e.percent), turns: e.turns });
          });
          break;
        case "setHazard": {
          if (once.has(key)) break; once.add(key);
          if (e.bothSides) {
            const def = this.data.hazards.get(e.hazard)!;
            let added = false;
            for (const sd of [this.foeSide(user), this.ownSide(user)]) {
              const cur = sd.hazards.get(e.hazard) ?? 0;
              if (cur < def.maxLayers) { sd.hazards.set(e.hazard, Math.min(def.maxLayers, cur + (e.layers ?? 1))); added = true; }
            }
            if (added) this.msg(e.message ?? `${def.name} scattered around both sides!`); else this.fail(`${def.name} can't be stacked any higher.`);
            break;
          }
          const side = this.foeSide(user);
          const def = this.data.hazards.get(e.hazard)!;
          const cur = side.hazards.get(e.hazard) ?? 0;
          if (cur >= def.maxLayers) { if (move.category === "status") this.fail(`${def.name} can't be stacked any higher.`); break; }
          side.hazards.set(e.hazard, Math.min(def.maxLayers, cur + (e.layers ?? 1)));
          this.msg(`${def.name} scattered around the opposing side!`);
          const sw = this.swallowedHazard(e.hazard);
          if (sw?.message) this.msg(sw.message);
          break;
        }
        case "setWeather":
          if (once.has(key)) break; once.add(key);
          if (this.weather?.id === e.weather) this.fail(); else this.setWeather(e.weather, e.turns, user);
          break;
        case "setTerrain": {
          if (once.has(key)) break; once.add(key);
          const open = e.oneOf?.filter((x) => !this.fieldIs([x])), id = open?.length ? open[randInt(this.rng, 0, open.length - 1)] : e.terrain;
          if (!this.fieldIs([id])) this.setTerrain(id, e.turns, user, false, e.whole ? "layer" : false); else if (move.category === "status") this.fail();
          break;
        }
        case "setPseudo": if (!once.has(key)) { once.add(key); this.setPseudo(e.pseudo, e.turns, true, true, user); } break;
        case "setSideCondition": {
          if (once.has(key)) break; once.add(key);
          const def = this.data.sideConditions.get(e.condition)!;
          const side = this.ownSide(user);
          const left = side.conditions.get(e.condition);
          if (left !== undefined && e.renews) { side.conditions.set(e.condition, left > 0 ? Math.max(left, this.turnsFor(e.condition, e.turns, user, def.defaultTurns)) : left); break; }
          if (left !== undefined) { if (move.category === "status") this.fail(); else this.effectMissed = true; break; }
          if (def.guards?.countsAsGuard) this.countGuard(user);
          this.raiseSide(user, e.condition, this.turnsFor(e.condition, e.turns, user, def.defaultTurns));
          break;
        }
        case "rest":
          if (once.has(key)) break; once.add(key);
          if (user.hp >= user.maxHp || (this.asleep(user) && !e.whileAsleep) || this.statusImmune(user, "slp", user)) { this.fail(); break; }
          user.status = "slp"; user.sleepTurns = 2; user.toxicCounter = 0;
          this.healMI(user, user.maxHp);
          this.msg(`${user.name} slept and became healthy!`);
          break;
        case "clearAllBoosts":
          if (once.has(key)) break; once.add(key);
          if (e.targetOnly) {
            for (const t of targets) if (!t.fainted && t !== user) { t.boosts = zeroBoosts(); this.msg(`${t.name}'s stat changes were removed!`); }
            break;
          }
          for (const c of this.allActive()) c.boosts = zeroBoosts();
          this.msg("All stat changes were eliminated!");
          break;
        case "cureTarget": {
          if (once.has(key)) break; once.add(key);
          const t = targets.find((x) => !x.fainted && x !== user);
          const healUser = () => {
            if (!e.healUser || user.hp >= user.maxHp || this.healBlocked(user)) return false;
            this.healMI(user, Math.ceil(user.maxHp * e.healUser));
            this.msg(`${user.name} regained health!`);
            return true;
          };
          if (!t || !t.status || (e.statuses && !e.statuses.includes(t.status))) { if (e.alwaysHealUser) this.effectMissed = !healUser(); else if (e.quiet) this.effectMissed = true; else this.fail(); break; }
          t.status = null;
          this.msg(e.message ? e.message.replace(/\{name\}/g, t.name) : `${t.name} was cured of its status!`);
          healUser();
          if (e.selfStatsOnCure) this.boost(user, e.selfStatsOnCure);
          break;
        }
        case "healByTargetStat": {
          if (once.has(key)) break; once.add(key);
          const t = targets.find((x) => !x.fainted && x !== user);
          if (!t || t.boosts[e.stat] <= -6) { this.fail(); over = true; break; } // it can't be sapped any further
          const amt = Math.round(this.stagedStat(t, e.stat) * (e.multiplier ?? 1) * this.drainBoost(user));
          if (t.hooks.drainHurts) { this.oozeHurts(user, t, amt); break; }
          if (user.hp >= user.maxHp || this.healBlocked(user)) { this.effectMissed = true; break; }
          this.healMI(user, amt);
          this.msg(`${user.name} regained health!`);
          break;
        }
        case "randomType":
          if (once.has(key)) break; once.add(key);
          this.setRandomType(user, false);
          break;
        case "fieldType": {
          if (once.has(key)) break; once.add(key);
          const nt = this.naturalType() ?? e.fallback;
          if (!nt || user.typesSettled || (user.types.length === 1 && user.types[0] === nt)) { this.fail(); break; }
          user.setTypes([nt]);
          this.msg(`${user.name} became the ${nt} type!`);
          break;
        }
        case "fieldTypeGuard": {
          if (once.has(key)) break; once.add(key);
          const gt = this.fieldParts().reduce<string | undefined>((g, p) => p.mods.guardType ?? g, undefined) ?? this.naturalType();
          if (!gt || user.fainted || (user.typeGuard?.type === gt && user.typeGuard.multiplier === e.multiplier)) { this.effectMissed = true; break; }
          user.typeGuard = { type: gt, multiplier: e.multiplier };
          if (e.message) this.msg(e.message.replaceAll("{name}", user.name).replaceAll("{type}", gt));
          break;
        }
        case "nothing": {
          if (once.has(key)) break; once.add(key);
          const pal = this.allyOf(user);
          if (e.needsAlly && (!pal || pal.fainted)) { this.fail(); break; }
          this.msg(e.message ? e.message.replaceAll("{name}", user.name).replaceAll("{target}", pal?.name ?? "") : "But nothing happened!");
          break;
        }
        case "giveItem": {
          each(targets, (t) => {
            if (!user.item || t.item || t.fainted || !this.itemRemovable(user, t)) { this.fail(); return; }
            t.item = user.item; user.item = null;
            this.msg(`${t.name} received ${this.data.getItem(t.item).name} from ${user.name}!`);
          });
          break;
        }
        case "turnRetype": {
          if (once.has(key)) break; once.add(key);
          if (!this.turnRetypes.some((r) => r.turn === this.turn && r.from === e.from)) this.turnRetypes.push({ turn: this.turn, from: e.from, to: e.to });
          if (e.message) this.msg(e.message);
          break;
        }
        case "prizeMultiplier": {
          if (once.has(key)) break; once.add(key);
          if (user.side === 0) this.raisePrize("move", e.multiplier);
          this.msg(e.message ?? "Everyone is caught up in the happy atmosphere!");
          break;
        }
        case "selfSwitch":
          if (once.has(key)) break; once.add(key);
          if ((e.passSubstitute && this.failSaid) || (e.ifStatsMoved && !statsMoved)) { this.effectMissed = true; break; } // Shed Tail: no substitute, no switch
          if (!this.benchOf(user).length && !(e.fleesWild && this.opts.wild && user.side === 1)) { if (move.category === "status" && !this.effectWorked) this.fail(); else this.effectMissed = true; break; }
          this.selfSwitch = { c: user, passBoosts: e.passSubstitute ? "substitute" : !!e.passBoosts, fleesWild: !!e.fleesWild };
          break;
        case "forceSwitch":
          each(targets, (t) => {
            if (t.fainted || t === user || user.fainted || this.ended) return false;
            const quiet = move.category !== "status";
            const bfs = this.fieldParts().find((p) => p.mods.blocksForcedSwitches)?.mods.blocksForcedSwitches;
            if (bfs && !this.standsFirm(t, user)) { if (!quiet) this.fail(bfs.message?.replaceAll("{name}", t.name)); return false; }
            if (bfs || this.standsFirm(t, user) || !(this.opts.wild || this.benchOf(t).length)) { if (!quiet) this.fail(); return false; }
            if (!this.pendingDrags.includes(t)) this.pendingDrags.push(t);
            if (user.hooks.moldBreaker || this.abilityIgnorer === user) this.dragger = user;
          });
          break;
        case "heal":
          if (once.has(key)) break; once.add(key);
          {
            const w = this.weatherAt(user, user);
            let pct = w && e.weather && w in e.weather ? e.weather[w] : w && e.otherWeather !== undefined ? e.otherWeather : e.percent;
            let rounding = e.rounding;
            for (const [id, tp] of Object.entries(e.terrain ?? {})) if (this.terrainAt([id], user)) { pct = tp; rounding = "halfDown"; }
            const pals = e.withAllies ? this.ownSide(user).active.filter((x): x is BattleCreature => !!x && x !== user && !x.fainted) : [];
            const list = e.target === "target" ? targets.filter((t) => !t.fainted) : [user, ...pals];
            each(list, (c) => {
              if (move.category === "status" && c.hp >= c.maxHp) { this.fail(`${c.name}'s HP is full!`); return; }
              if (this.healBlocked(c)) { this.fail(); return; }
              this.healMI(c, rounding === "up" ? Math.ceil(c.maxHp * pct) : rounding === "halfDown" ? modify(c.maxHp, pct) : Math.round(c.maxHp * pct));
              if (c !== user) this.msg(`${c.name}'s HP was restored.`);
            });
          }
          break;
      }
      if (!this.effectMissed) this.effectWorked = true;
    }
    // a status move of several parts worked if any of them did; if none did and nothing has said why, it says so now
    if (move.category === "status" && move.onHitEffects?.length) { if (this.effectWorked) this.failSaid = false; else if (!this.failSaid) this.fail(); }
    this.effectWorked = workedBefore;
  },
  /** Two of a creature's own stats trade places until it leaves (Power Trick). */
  tradeStats(c: BattleCreature, pair: [Exclude<StatKey, "hp">, Exclude<StatKey, "hp">]) {
    const [a, b] = pair;
    [c.stats[a], c.stats[b]] = [c.stats[b], c.stats[a]];
    c.rawStatsChanged = true;
    c.statTrick = c.statTrick ? null : pair;
  },
  /** True if `t`'s types make it immune to `s` (typechart statusImmunities), unless the source ignores that. */
  /** Why a status cannot be given by a side condition or terrain, or null. */
  /** Infiltrator: screens, Safeguard and Mist don't stop what the user does to a foe. */
  slipsPast(user: BattleCreature, t: BattleCreature): boolean { return !!user.hooks.infiltrator && user.side !== t.side; },
  statusShield(t: BattleCreature, s: MajorStatus, source?: BattleCreature): string | null {
    if (source && source !== t && !this.slipsPast(source, t)) {
      for (const [id] of this.ownSide(t).conditions) {
        const d = this.data.sideConditions.get(id);
        if (d?.blocksStatus) return `${t.name} is protected by ${d.name}!`;
      }
    }
    const td = this.terrain && this.data.terrains.get(this.terrain.id);
    if (td?.preventStatus?.includes(s) && this.isGrounded(t) && !this.hiddenIn(t)) return `${t.name} is protected by the ${td.name}!`;
    return this.fieldStatusShield(t, s);
  },
  /** A field rule keeps this creature from getting the status or volatile; returns the message. */
  fieldStatusShield(t: BattleCreature, s: MajorStatus | Id): string | null {
    for (const p of this.fieldParts()) for (const si of p.mods.statusImmunities ?? []) {
      if ((si.blocks.includes(s) || (s === "tox" && si.blocks.includes("psn"))) && this.creatureOk(t, si))
        return (si.message ?? "{name} is protected by the {field}!").replaceAll("{name}", t.name).replaceAll("{field}", p.field.name);
    }
    return null;
  },
  /** Someone is locked into a move that keeps everyone awake (Uproar). */
  uproarActive(): boolean {
    return this.allActive().some((c) => !c.fainted && !!c.locked && !!this.data.moves.get(c.locked.moveId)?.lockTurns?.blocksSleep);
  },
  wakeForUproar() {
    for (const c of this.allActive()) if (!c.fainted && c.status === "slp") { c.status = null; this.msg(`${c.name} woke up in the uproar!`); }
  },
  /** Its own ability, or an ally's, keeps the status away. */
  statusWarded(t: BattleCreature, s: MajorStatus, source?: BattleCreature): boolean {
    const covers = (list?: MajorStatus[]) => !!list?.some((x) => x === s || (s === "tox" && x === "psn"));
    if (s !== ("confusion" as string) && this.allyGuardFor(t, source)) return true; // a guard against every status is one against the lasting ones (Flower Veil)
    if (this.ownSide(t).active.some((g) => g && !g.fainted && covers(this.defHooks(source, g).allyStatusImmunities))) return true;
    if (this.ownSide(t).active.some((g) => g && !g.fainted && this.defHooks(source, g).sideStatusImmunities?.some((w) => covers(w.blocks) && this.condOk(t, w)))) return true;
    const own = this.defHooks(source, t);
    return covers(own.statusImmunities) || !!own.statusImmunitiesWhen?.some((w) => covers(w.blocks) && this.condOk(t, w));
  },
  statusImmune(t: BattleCreature, s: MajorStatus, source?: BattleCreature): boolean {
    if (s === "slp" && this.uproarActive()) return true;
    if (this.data.weather.get(this.weatherFor(t) ?? "")?.preventsStatus?.includes(s)) return true;
    if (this.statusWarded(t, s, source) || this.statusShield(t, s, source)) return true;
    const past = source?.hooks.ignoreStatusImmunity;
    if (past === true || (past && past.includes(s)) || this.statusTypeBypass) return false;
    const im = this.data.typechart.statusImmunities;
    const list = im?.[s] ?? (s === "tox" ? im?.psn : undefined);
    return !!list?.some((ty) => t.types.includes(ty));
  },
  inflictStatus(t: BattleCreature, s: MajorStatus, source?: BattleCreature) {
    if (t.status || t.fainted) return;
    const shield = this.statusShield(t, s, source);
    if (shield) { if (source) this.fail(shield); return; }
    if (this.statusImmune(t, s, source)) { if (source) this.fail(`It doesn't affect ${t.name}...`); return; }
    t.status = s;
    if (s === "slp") t.sleepTurns = randInt(this.rng, 1, 3);
    if (s === "tox") t.toxicCounter = 0;
    const names: Record<MajorStatus, string> = { brn: "burned", par: "paralyzed", psn: "poisoned", tox: "badly poisoned", slp: "asleep", frz: "frozen", ptr: "petrified" };
    this.msg(`${t.name} is ${names[s]}!`);
    const undone = t.transformed ? undefined : t.species.undoneBy;
    if (undone?.status === s) { t.settleForm(undone.form, true); this.msg(`${t.name} changed to ${t.species.name}!`); }
    const pp = source?.hooks.onPoisonInflicted;
    if (pp && source !== t && (s === "psn" || s === "tox") && this.currentMoveUser === source && !t.volatiles.has(pp.volatile)) this.aside(() => this.addVolatile(source!, t, pp.volatile));
    if (source && source !== t && t.hooks.synchronize && s !== "slp" && s !== "frz" && !source.status && !source.fainted) {
      this.msg(`[${this.abilityName(t)}] ${t.name} passed the status on!`);
      this.aside(() => this.inflictStatus(source, s, t));
    }
    const cure = this.heldOf(t)?.curesStatus;
    if ((cure === true || (Array.isArray(cure) && cure.includes(s))) && this.canEatBerry(t) && !this.spoils(t)) {
      this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} cured its status!`);
      this.consumeItem(t);
      t.status = null;
    }
  },
  effectConditionMet(cond: string | undefined, user: BattleCreature, t: BattleCreature): boolean {
    const g1 = user.ref.gender, g2 = t.ref.gender;
    switch (cond) {
      case undefined: return true;
      case "oppositeGender": return g1 !== "N" && g2 !== "N" && g1 !== g2;
      case "sameGender": return g1 !== "N" && g1 === g2;
      case "targetFemale": return g2 === "F";
      case "targetMale": return g2 === "M";
      default: return false;
    }
  },
  /** Pulls c out of the place a two-turn move took it to, if volatile v does that: the move is off. */
  bringDown(c: BattleCreature, v: string): boolean {
    if (!c.locked?.invulnerable || !this.data.volatiles.get(v)?.endsInvulnerable?.includes(c.locked.invulnerable)) return false;
    c.locked = null;
    this.freeCarried(c, true);
    this.cancelMove(c);
    return true;
  },
  addVolatile(user: BattleCreature, t: BattleCreature, v: string, turns?: number | [number, number], sub?: { cost: number; hp: number }) {
    v = VOLATILE_ALIASES[v] ?? v;
    const turnCount = (d: number | [number, number] | undefined) => Array.isArray(d) ? randInt(this.rng, d[0], d[1]) : d;
    if (this.defHooks(user, t).volatileImmunities?.includes(v)) {
      if (v !== "flinch") this.fail(`[${this.abilityName(t)}] ${t.name} is unaffected!`);
      return;
    }
    const veil = this.ownSide(t).active.find((g) => g && g !== t && !g.fainted && this.defHooks(user, g).allyVolatileImmunities?.includes(v));
    if (veil) { this.fail(`[${this.abilityName(veil)}] ${t.name} is unaffected!`); return; }
    { const why = this.fieldStatusShield(t, v); if (why) { this.fail(why); return; } }
    const def = this.data.volatiles.get(v);
    if (def) {
      if (def.immuneTypes?.some((x) => t.types.includes(x))) { this.fail(`It doesn't affect ${t.name}...`); return; }
      if (def.shieldAs && t !== user) {
        const why = this.statusShield(t, def.shieldAs as MajorStatus, user) ?? (this.statusWarded(t, def.shieldAs as MajorStatus, user) ? `It doesn't affect ${t.name}...` : null);
        if (why) { this.fail(why); return; }
      }
      if (def.needsNoStatus && t.status) { this.fail(); return; }
      if (def.needsStatus && !this.hasStatus(t, def.needsStatus) && !this.statusWaived(v)) { this.fail(); return; }
      if (def.immuneSpecies?.length && t.isOf(def.immuneSpecies)) { this.fail(`It doesn't affect ${t.name}...`); return; }
      // a creature takes aim at one target at a time
      if (def.sureHitAgainst === "source" && this.allActive().some((o) => o.volatileSource.get(v)?.c === user)) { this.fail(); return; }
      if (def.airborne && this.forcedGrounded(t)) { this.fail(); return; }
      if (def.suppressesAbility && (this.data.abilities.get(t.ability)?.hooks?.cantBeReplaced || this.heldOf(t)?.abilityShield)) { this.fail(); return; }
    }
    if (def?.onlyIfAirborne && !this.bringDown(t, v) && this.isGrounded(t, true)) return;
    if (def?.refreshes && typeof def.duration === "number" && t.volatiles.has(v)) {
      t.volatiles.set(v, turnCount(turns) ?? def.duration);
      if (def.startMessage) this.msg(this.fmtVolatile(def.startMessage, t, def).replace(/\{source\}/g, user.name));
      return;
    }
    // nothing to add to what an earlier part of the move did (Defense Curl a second time)
    if (t.volatiles.has(v) && this.effectWorked) { this.effectMissed = true; return; }
    if (t.volatiles.has(v)) { this.fail(def?.substitute ? `${t.name} already has a substitute!` : undefined); return; }
    if (v === "infatuation") {
      const g1 = user.ref.gender, g2 = t.ref.gender;
      if (g1 === "N" || g2 === "N" || g1 === g2) { this.fail(); return; }
    }
    let moveName = "";
    if (def?.substitute) {
      const cost = sub ? Math.ceil(t.maxHp * sub.cost) : Math.floor(t.maxHp * def.substitute.costPercent);
      if (t.hp <= cost) { this.fail("But it does not have enough HP left to make a substitute!"); return; }
      t.hp = t.hp - cost;
      t.substituteHp = sub ? Math.floor(t.maxHp * sub.hp) : cost;
      for (const x of def.endsVolatiles ?? []) if (t.volatiles.delete(x)) t.volatileSource.delete(x);
    }
    if (def?.disablesLastMove || def?.locksLastMove) {
      const last = t.lastWasZ ? null : t.lastMoveId;
      if (!last || last === this.fallbackMove.id || !t.ref.moves.some((m) => m.id === last && m.pp > 0) || (def.notForFlag && this.data.getMove(last).flags.includes(def.notForFlag))) { this.fail(); return; }
      if (def.disablesLastMove) t.disabledMove = last; else t.encoreMove = last;
      moveName = this.data.getMove(last).name;
    }
    const d = def?.duration;
    const fieldTurns = this.fieldParts().reduce<number | undefined>((n, p) => p.mods.volatileTurns?.[v] ?? n, undefined);
    const setTurns = turns ?? (t !== user ? this.heldOf(user)?.volatileTurns?.[v] : undefined) ?? fieldTurns;
    let n = turnCount(setTurns ?? d) ?? -1;
    if (setTurns === undefined && n > 0) {
      const toMove = this.willMove(t);
      if (def?.extraTurnIfMoved && t.activeTurns && !toMove) n++;
      if (def?.shorterIfNotMoved && (toMove || this.currentMoveUser === t)) n--;
    }
    const gas = def?.suppressesAbility ? this.gasOf(t) : null;
    t.volatiles.set(v, n);
    if (def?.suppressesAbility) t.loseAbilityVolatiles();
    if (def?.critStageIfTypes?.types.some((x) => t.types.includes(x))) t.critTyped.add(v); else t.critTyped.delete(v);
    t.volatileSource.set(v, { c: user, side: user.side, slot: this.sides[user.side].active.indexOf(user), move: this.effectMoveId ?? undefined, damage: user === t ? undefined : this.heldOf(user)?.volatileDamage?.[v] });
    const text: Record<string, string> = { taunt: "fell for the taunt", torment: "was subjected to torment", infatuation: "fell in love", flinch: "flinched", redirect: "became the center of attention" };
    if (def?.startMessage !== undefined) { if (def.startMessage) this.msg(this.fmtVolatile(def.startMessage, t, def).replace(/\{move\}/g, moveName).replace(/\{source\}/g, user.name)); }
    else if (v !== "flinch") this.msg(`${t.name} ${text[v] ?? `is affected by ${v}`}!`);
    if (t !== user && !user.fainted && !user.volatiles.has(v) && this.heldOf(t)?.sharesVolatiles?.includes(v)) {
      this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} activated!`);
      this.aside(() => this.addVolatile(t, user, v));
    }
    this.cureVolatiles(t);
    this.endGas(t, gas);
  },
});
