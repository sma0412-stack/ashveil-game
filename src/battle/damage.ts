/** What a move is worth against a target: stats, speed, type match-ups, base power, critical hits, accuracy and the damage formula. */
import { friendshipOf } from "../core/creature";
import { chance, randInt } from "../core/rng";
import type { BoostKey, HookCondition, Id, MoveDef, MoveFilter, StatKey } from "../core/types";
import type { BattleCreature } from "./creature";
import type { DamageContext } from "./types";
import { ONE, applyChain, link, modify, part, tr } from "./util";

export const damage = part({
  stageMult(stage: number) { return stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage); },
  accStageMult(stage: number) { return stage >= 0 ? (3 + stage) / 3 : 3 / (3 - stage); },
  /** A stat with its stages and everything that modifies it; ignoreBoost: stages left out; more: further multipliers. */
  stat(c: BattleCreature, key: Exclude<StatKey, "hp">, ignoreBoost: "none" | "positive" | "negative" | "all" = "none", more?: number[]): number {
    return this.modifiedStat(c, key, this.stagedStat(c, key, this.keptStage(c.boosts[key], ignoreBoost)), more);
  },
  keptStage(stage: number, ignore: "none" | "positive" | "negative" | "all"): number {
    return ignore === "all" || (ignore === "positive" && stage > 0) || (ignore === "negative" && stage < 0) ? 0 : stage;
  },
  /** `value` with everything that modifies this stat of c chained onto it: abilities, items, weather, the field. */
  modifiedStat(c: BattleCreature, key: Exclude<StatKey, "hp">, value: number, more: number[] = []): number {
    // what the weather gives a type comes first, by itself
    const wid = (this.statAttacker && this.actsIn(this.statAttacker, "weather")) ?? this.activeWeather?.id, w = wid ? this.data.weather.get(wid) : undefined;
    for (const sm of w?.statModifiers ?? []) if (sm.types.some((t) => c.types.includes(t))) value = modify(value, sm.stats[key] ?? 1);
    let chain = ONE;
    const by = (m: number | undefined) => { if (m !== undefined && m !== 1) chain = link(chain, m); };
    more.forEach(by);
    // attacked by something that ignores abilities, what an ability does for the defenses doesn't count
    const hooksOf = (x: BattleCreature) => this.statAttacker ? this.defHooks(this.statAttacker, x) : x.hooks;
    for (const sm of hooksOf(c).statMultipliers ?? []) if (sm.stats[key] !== undefined && this.condOk(c, sm)) { if (sm.alone) value = modify(value, sm.stats[key]!); else by(sm.stats[key]); }
    for (const g of this.sides[c.side].active) if (g && !g.fainted) for (const sm of hooksOf(g).allyStatMultipliers ?? []) if (this.condOk(g, sm) && (!sm.species || g.isOf(sm.species))) by(sm.stats[key]);
    const bh = c.hooks.boostHighestStat;
    if (bh && (c.boosterActive || this.condOk(c, bh)) && (c.bestStat ?? this.bestStatNow(c)) === key) by(key === "spe" ? bh.speMultiplier : bh.multiplier);
    const held = this.heldOf(c);
    if (!held?.onlyIfCanEvolve || c.species.evolutions.length > 0) by(held?.statMultipliers?.[key]);
    const spare = c.hooks.ruin !== key && this.fieldParts().some((p) => p.mods.ruinSparesAllies);
    if (c.hooks.ruin !== key && this.present().some((o) => o !== c && o.hooks.ruin === key && !(spare && o.side === c.side))) by(0.75);
    for (const sm of this.fieldMods().statModifiers) if (sm.types.some((t) => c.types.includes(t))) by(sm.stats[key]);
    for (const p of this.fieldParts()) for (const sm of p.mods.statMods ?? []) {
      if (this.statAttacker && sm.ignoredByAttackerAbilities?.includes(this.statAttacker.ability)) continue;
      if (this.creatureOk(c, sm)) by(sm.stats[key]);
    }
    return applyChain(value, chain);
  },
  speed(c: BattleCreature): number {
    // Tailwind chains with the rest; paralysis halves what comes out
    const v = this.stat(c, "spe", "none", [...this.ownSide(c).conditions.keys()].map((id) => this.data.sideConditions.get(id)?.speedMultiplier ?? 1));
    return Math.min(10000, c.status === "par" && !c.hooks.ignoreParalysisDrop && !c.hooks.unhinderedByStatus ? Math.floor(v / 2) : v);
  },
  /** Speed as it decides who goes first: Trick Room turns it around, and as in the games only 13 bits of it count. */
  turnSpeed(c: BattleCreature): number {
    const v = this.speed(c);
    return (this.trickRoom ? 10000 - v : v) & 8191;
  },
  /** The active creatures, first to act first. */
  bySpeed(): BattleCreature[] {
    return this.allActive().map((c) => ({ c, v: this.turnSpeed(c) })).sort((a, b) => b.v - a.v).map((x) => x.c);
  },
  /** Pulled to the ground by Gravity or Smack Down, whatever its type, item or ability. */
  forcedGrounded(c: BattleCreature, byItem = true): boolean {
    if (!c.hooks.floatsThroughGravity) for (const id of this.activePseudo()) if (this.data.pseudo.get(id)?.groundsAll) return true;
    if (byItem && this.heldOf(c)?.grounds) return true;
    return this.hasVolatileWith(c, (d) => !!d.grounds);
  },
  /** asItIs: whatever the move being used gets past. */
  isGrounded(c: BattleCreature, asItIs = false): boolean {
    if (this.forcedGrounded(c)) return true;
    if (this.heldOf(c)?.airborneUntilHit) return false;
    // whoever gets past abilities finds it on the ground, also for what the ground there does (Misty Terrain)
    if ((asItIs ? c.hooks : this.defHooks(this.currentMoveUser ?? undefined, c)).onImmunity?.airborne) return false;
    if (this.hasVolatileWith(c, (d) => !!d.airborne)) return false;
    return !c.types.some((t) => this.data.typechart.airborneTypes.includes(t));
  },
  /** Type effectiveness of a move on a target, everything counted. */
  effectiveness(moveType: string, target: BattleCreature, user?: BattleCreature, move?: MoveDef): number {
    const m = this.typeEffectiveness(moveType, target, user, move);
    return this.shellHolds(m, target, user, move) ? 0.5 : m;
  },
  /** The target's resistAllAtFullHp turns a hit that would have had effectiveness m (Tera Shell). */
  shellHolds(m: number, target: BattleCreature, user?: BattleCreature, move?: MoveDef): boolean {
    return m >= 1 && !!move && move.category !== "status" && move.id !== this.fallbackMove.id && (target.hp >= target.maxHp || this.shelled.has(target))
      && !!this.defHooks(user, target).resistAllAtFullHp;
  },
  /** Type effectiveness with field immunity negation (e.g. gravity grounding airborne types), before resistAllAtFullHp. */
  typeEffectiveness(moveType: string, target: BattleCreature, user?: BattleCreature, move?: MoveDef): number {
    // a Stellar Tera Blast is super effective on anything Terastallized and neutral on everything else
    if (moveType === "Stellar") return target.terastallized ? 2 : 1;
    const dark = this.data.typechart.shadow;
    if (dark && moveType === dark.type) {
      const ts = target.types, holds = ts.filter((t) => dark.resistedBy.includes(t)).length;
      return ts.includes(dark.type) || (holds > 0 && holds === ts.length) ? dark.resisted : holds ? 1 : dark.times;
    }
    // an item or volatile that makes the holder airborne gives the same immunity airborne types have
    if ((this.heldOf(target)?.airborneUntilHit || this.hasVolatileWith(target, (d) => !!d.airborne)) && !this.isGrounded(target) && !move?.hitsAirborne
        && this.data.typechart.airborneTypes.some((a) => this.typeCell(moveType, a) === 0)) return 0;
    // one that reaches airborne targets is neutral on an airborne type still in the air, whatever its other type (Thousand Arrows)
    if (move?.hitsAirborne && !this.isGrounded(target) && target.types.some((t) => this.data.typechart.airborneTypes.includes(t) && this.typeCell(moveType, t) === 0)) return 1;
    // the same goes for one that only its item holds down (Iron Ball)
    if (this.heldOf(target)?.grounds && !this.forcedGrounded(target, false) && target.types.some((t) => this.data.typechart.airborneTypes.includes(t) && this.typeCell(moveType, t) === 0)) return 1;
    let m = 1;
    const th = this.defHooks(user, target), swaps = !!th.swapsMatchups;
    for (const t of target.types) {
      // what it took over from a foe it always resists itself
      let e = t === moveType && target.reflected.includes(t) ? 0.5 : move?.effectivenessOverride?.[t] ?? (move && move.category !== "status" ? user?.hooks.effectivenessOverride?.[t] : undefined) ?? this.typeCell(moveType, t, swaps);
      if (swaps && e > 0) e = 1 / e;
      if (e === 0) {
        for (const id of this.activePseudo()) {
          if (this.data.pseudo.get(id)?.negateImmunities?.[moveType]?.includes(t)) e = 1;
        }
        if (this.hasVolatileWith(target, (d) => !!d.negateImmunities?.[moveType]?.includes(t))) e = 1;
        if (user?.hooks.onModifyEffectiveness?.negateImmunities[moveType]?.includes(t)) e = 1;
        if (this.data.typechart.airborneTypes.includes(t) && (move?.hitsAirborne || this.hasVolatileWith(target, (d) => !!d.grounds) || this.heldOf(target)?.grounds)) e = 1;
        if (e === 0 && this.heldOf(target)?.noTypeImmunities) e = 1;
      }
      if (e > 1 && move && move.category !== "status" && this.rawWeatherDef?.neutralizesWeaknessOf?.includes(t)) e = 1;
      if (e > 1 && move && move.category !== "status" && th.neutralizesWeaknessOf?.includes(t)) e = 1;
      m *= e;
    }
    // what it resists on top of its types, unless a Tera type has taken their place
    if (th.resistsAs && (!target.terastallized || target.terastallized === "Stellar")) for (const t of th.resistsAs) if (!target.types.includes(t)) m *= Math.min(1, this.typeCell(moveType, t));
    if (m !== 0) m = th.effectivenessTaken?.[moveType] ?? m;
    // a second type (Flying Press) multiplies in its own effectiveness; immunity still comes from the main type
    if (move?.extraType && m !== 0) for (const t of target.types) { const x = this.typeCell(move.extraType, t); m *= move.extraTypeNoResist && x > 0 && x < 1 ? 1 : x; }
    if (m !== 0) for (const [v] of target.volatiles) m *= this.data.volatiles.get(v)?.typeWeakness?.[moveType] ?? 1;
    // types a field adds to the move work the same way
    if (move && m !== 0) {
      for (const p of user ? this.partsFor(user) : this.fieldParts()) for (const st of p.mods.subTypes ?? []) {
        if (!this.fieldFilterOk(st, user, target, move, moveType)) continue;
        const sub = st.type === "random" ? this.rolledSubType : this.cycleResolve(st.type);
        if (sub) for (const t of target.types) m *= this.typeCell(sub, t);
      }
    }
    return m;
  },
  /** The weather or field that user's moves work in, whatever is really there, because of its own ability or an ally's. */
  actsIn(user: BattleCreature, what: "weather" | "terrain"): string | undefined {
    const own = user.hooks.actsIn?.[what];
    if (own) return own;
    for (const g of this.ownSide(user).active) if (g && g !== user && !g.fainted && g.hooks.actsIn?.side && g.hooks.actsIn[what]) return g.hooks.actsIn[what];
    return undefined;
  },
  /** The weather that counts for a move of user at c. */
  weatherAt(c: BattleCreature, user: BattleCreature): string | undefined { return this.actsIn(user, "weather") ?? this.weatherFor(c); },
  /** One of these fields is up, or user's moves work as if it were. */
  terrainAt(ids: Id[], user: BattleCreature): boolean { const as = this.actsIn(user, "terrain"); return this.terrainUp(ids) || (!!as && ids.includes(as)); },
  /** The weather as c feels it: none while its item keeps it off (Utility Umbrella in rain or sun). */
  weatherFor(c: BattleCreature): string | undefined {
    const id = this.activeWeather?.id;
    return id && !this.heldOf(c)?.ignoresWeather?.includes(id) ? id : undefined;
  },
  condOk(c: BattleCreature, k: HookCondition): boolean {
    if (k.illusionActive !== undefined && !!c.illusionOf !== k.illusionActive) return false;
    if (k.terastallized !== undefined && !!c.terastallized !== k.terastallized) return false;
    if (k.weather && !k.weather.includes((k.evenSheltered ? this.activeWeather?.id : this.weatherFor(c)) ?? "")) return false;
    if (k.grounded !== undefined && this.isGrounded(c) !== k.grounded) return false;
    if (k.inForm !== undefined && c.resolveForm(k.inForm) !== c.formId) return false;
    if (k.statused !== undefined && !!c.status !== k.statused) return false;
    if (k.hpAtMost !== undefined && c.hp > c.maxHp * k.hpAtMost) return false;
    if (k.fullHp !== undefined && (c.hp >= c.maxHp) !== k.fullHp) return false;
    if (k.itemLost !== undefined && (!!c.ref.item && !c.item) !== k.itemLost) return false;
    if (k.statuses && !(c.status && k.statuses.includes(c.status))) return false;
    if (k.terrain && !this.fieldIs(k.terrain)) return false;
    if (k.volatiles && !k.volatiles.some((v) => c.volatiles.has(v))) return false;
    if (k.movesLast && this.allActive().some((o) => o !== c && this.stillToMove(o))) return false;
    if (k.activeTurnsBelow !== undefined && c.activeTurns - c.abilityFrom > k.activeTurnsBelow) return false;
    if (k.notTypes?.some((t) => c.types.includes(t)) || (k.stance && c.stance !== k.stance)) return false;
    if (k.allyAbilities) {
      const al = this.allyOf(c);
      if (!(al && !al.fainted && k.allyAbilities.includes(al.ability)) && !this.sides[c.side].active.some((g) => g && !g.fainted && g.hooks.partnerNotNeeded?.includes(c.ability))) return false;
    }
    if (k.anyOf && !k.anyOf.some((x) => this.condOk(c, x))) return false;
    if (k.ownTypes && !k.ownTypes.some((t) => c.types.includes(t))) return false;
    if (k.hurtThisTurn && !c.damagedThisTurn) return false;
    if (k.underMoves && ![...c.volatileSource].some(([v, s]) => c.volatiles.has(v) && !!s.move && k.underMoves!.includes(s.move))) return false;
    // the move being made has been counted already
    if (k.firstMove && c.moveActions - (this.currentMoveUser === c ? 1 : 0) > 0) return false;
    return true;
  },
  /** Recoil, or a crash when it misses (Reckless counts both). */
  hasRecoil(move: MoveDef) { return move.crashOnMiss !== undefined || (move.onHitEffects ?? []).some((e) => e.type === "recoil" && !e.percentOfMaxHp); },
  hasSecondary(move: MoveDef) {
    return move.category !== "status" && (!!move.countsAsSecondary || (move.onHitEffects ?? []).some((e) => (e as { chance?: number }).chance !== undefined));
  },
  /** hit: how this hit goes; power: the power maxPower looks at, if it isn't the listed one; user: whose move it is, for `slot`. */
  moveMatches(f: MoveFilter, move: MoveDef, type: string, hit?: { eff: number; crit: boolean }, power = move.power, user?: BattleCreature): boolean {
    if (f.types && !f.types.includes(type)) return false;
    if (f.exceptTypes?.includes(type) || f.exceptIds?.includes(move.id)) return false;
    if (f.ids && !f.ids.includes(move.id)) return false;
    if (f.damaging && move.category === "status") return false;
    if (f.slot !== undefined && user?.ref.moves[f.slot]?.id !== move.id) return false;
    if (f.flags && !f.flags.some((x) => move.flags.includes(x))) return false;
    if (f.category && f.category !== move.category) return false;
    if ((f.maxPower !== undefined && power > f.maxPower) || (f.minPower !== undefined && power < f.minPower)) return false;
    if (f.minPriority !== undefined && move.priority < f.minPriority) return false;
    if (f.multiHit && !move.multiHit) return false;
    if (f.recoil && !this.hasRecoil(move)) return false;
    if (f.secondary && !move.boostedAsSecondary && !this.hasSecondary(move)) return false;
    if (f.healing && !move.flags.includes("heal")) return false;
    if (f.contact && !move.flags.includes("contact")) return false;
    if (f.superEffective && !(hit && hit.eff > 1)) return false;
    if (f.notVeryEffective && !(hit && hit.eff > 0 && hit.eff < 1)) return false;
    if (f.crit && !hit?.crit) return false;
    return true;
  },
  /** The parts of a power or damage hook that look at the other creature in the hit (Rivalry, Stakeout). */
  vsTargetOk(holder: BattleCreature, other: BattleCreature, k: HookCondition): boolean {
    if (k.vsGender) {
      const g1 = holder.ref.gender, g2 = other.ref.gender;
      if (!g1 || !g2 || g1 === "N" || g2 === "N" || (k.vsGender === "same") !== (g1 === g2)) return false;
    }
    if (k.targetSwitchedIn && other.activeTurns > 0) return false;
    if (k.beforeTarget && other.movedThisTurn) return false;
    if (k.otherHpBelow !== undefined && other.hp >= other.maxHp * k.otherHpBelow) return false;
    if (k.otherFaster && this.speed(other) <= this.speed(holder)) return false;
    return !k.otherStatuses || (!!other.status && k.otherStatuses.includes(other.status));
  },
  priorityBonus(c: BattleCreature, move: MoveDef): number {
    let bonus = 0;
    const pt = move.priorityInTerrain;
    if (pt && this.terrainAt(pt.terrains, c) && this.isGrounded(c)) bonus += pt.amount;
    const list = c.hooks.priority;
    if (!list) return bonus;
    const type = this.resolveMoveType(c, move).type;
    for (const p of list) if (this.condOk(c, p) && this.moveMatches(p, move, type)) bonus += p.amount;
    return bonus;
  },
  /**
   * The damage formula. Pure with respect to battle state (no RNG); all randomness is in ctx. As in the games, the multipliers of each
   * kind are chained together and applied once: those on the move's power, those on the attacking stat, and those on the damage at the end.
   */
  computeDamage(user: BattleCreature, target: BattleCreature, move: MoveDef, ctx: DamageContext): { damage: number; eff: number } {
    const type = ctx.moveType, eff = ctx.ignoreTypeChart ? 1 : this.effectiveness(type, target, user, move);
    if (eff === 0 || ctx.power <= 0) return { damage: 0, eff };
    const phys = move.category === "physical", hit = { eff, crit: ctx.crit };
    const tHooks = this.defHooks(user, target), held = this.heldOf(user), uAlly = this.allyOf(user), tAlly = this.allyOf(target);
    const parts = this.partsFor(user), present = this.present();
    const onStat: number[] = [];
    let powerChain = ONE, damageChain = ONE;
    const onPower = (m: number) => { powerChain = link(powerChain, m); }, onDamage = (m: number) => { damageChain = link(damageChain, m); };
    const taken: number[] = [];
    for (const d of tHooks.damageTaken ?? []) {
      if (!this.condOk(target, d) || !this.moveMatches(d, move, type, hit) || !this.vsTargetOk(target, user, d)) continue;
      if (d.as === "stat") onStat.push(d.multiplier); else if (d.as === "power") onPower(d.multiplier); else taken.push(d.multiplier);
      if (tHooks.veilMessage && d.multiplier < 1) this.veilNote = tHooks.veilMessage;
    }

    // the power
    for (const bp of user.hooks.basePower ?? []) {
      if (!this.condOk(user, bp) || !this.vsTargetOk(user, target, bp) || !this.moveMatches(bp, move, type, hit, ctx.power, user)) continue;
      if (bp.as === "stat") onStat.push(bp.multiplier); else onPower(bp.multiplier);
    }
    ctx.mods?.forEach(onPower);
    if (uAlly && !uAlly.fainted) for (const bp of uAlly.hooks.allyBasePower ?? []) if (this.moveMatches(bp, move, type)) onPower(bp.multiplier);
    if (tAlly && !tAlly.fainted) for (const x of this.defHooks(user, tAlly).allyDamageTakenBy ?? []) if (x.as === "power" && this.moveMatches(x, move, type, hit)) onPower(x.multiplier);
    const pfa = user.hooks.powerPerFaintedAlly;
    if (pfa) onPower(1 + pfa.step * Math.min(pfa.max, pfa.now ? this.comrades(user).filter((c) => c.fainted).length : user.fallen));
    const ownAuras = parts.some((p) => p.mods.aurasOwnSide);
    if (present.some((o) => o.hooks.aura === type && (!ownAuras || o.side === user.side))) onPower(present.some((o) => this.defHooks(user, o).auraBreak) ? 3072 / 4096 : 5448 / 4096);
    if (held?.typeBoost?.type === type) onPower(held.typeBoost.multiplier);
    if (held?.powerBoost && (!held.powerBoost.types || held.powerBoost.types.includes(type))) onPower(held.powerBoost.multiplier);
    if (held?.categoryBoost?.category === move.category) onPower(held.categoryBoost.multiplier);
    if (held?.flagPower && move.flags.includes(held.flagPower.flag)) onPower(held.flagPower.multiplier);
    const mine = <T extends { user: BattleCreature; moveId: string }>(x: T | null): T | undefined => (x && x.user === user && x.moveId === move.id ? x : undefined);
    const gem = mine(this.gemBoost), vb = mine(this.volatileBoosts), rolled = mine(this.powerRoll);
    if (gem) onPower(gem.multiplier);
    if (vb) { vb.power.forEach(onPower); onStat.push(...vb.stat); }
    for (const p of parts) for (const pm of p.mods.powerMods ?? []) {
      if (!this.overlayPmMuted(p, pm) && this.fieldFilterOk(pm, user, target, move, type)) onPower(this.powerModNow(pm).multiplier);
    }
    if (rolled) onPower(rolled.multiplier);
    for (const id of this.pseudo.keys()) onPower(this.data.pseudo.get(id)?.typePowerMultipliers?.[type] ?? 1);
    let power = Math.max(1, applyChain(Math.max(1, Math.floor(ctx.power)), powerChain));
    // a Terastallized user's weak moves of its Tera type (or a not yet boosted type, as Stellar) hit at 60 at least
    if (user.terastallized && power < 60 && move.priority <= 0 && !move.multiHit && !(move.variablePower && (move.power === 0 || move.power === 150))
        && (user.terastallized === "Stellar" ? !user.stellarBoosted.has(type) : user.types.includes(type))) power = 60;

    // the stats: another creature's or another stat may be the number used (Foul Play, Body Press), but what modifies it is the user's own Attack or Sp. Atk
    const ss = move.statSource, own = phys ? "atk" : "spa", defKey = ss?.defenseStat ?? (phys ? "def" : "spd");
    const highSpecial = parts.some((p) => p.mods.specialStatsUseHigher);
    const special = (k: Exclude<StatKey, "hp">) => highSpecial && (k === "spa" || k === "spd");
    const attacker = ss?.attacker === "target" ? target : user, ignA = tHooks.unaware ? "all" : ctx.crit ? "negative" : "none";
    const attack = (k: Exclude<StatKey, "hp">, mod: Exclude<StatKey, "hp">) => this.modifiedStat(user, mod, this.stagedStat(attacker, k, this.keptStage(attacker.boosts[k], ignA)), onStat);
    // in Wonder Room, attacking with a defense uses the number it normally would, with the other defense's stages
    const by = ss ? undefined : user.hooks.attackStat?.find((x) => this.moveMatches(x, move, type, hit));
    const atkKey = ss?.attackStat === "def" && this.defensesSwapped() ? "spd" : ss?.attackStat ?? by?.stat ?? own;
    const A = special(atkKey) ? Math.max(attack("spa", "spa"), attack("spd", "spd")) : attack(atkKey, own);
    const ignD = user.hooks.unaware || move.ignoresTargetBoosts ? "all" : ctx.crit ? "positive" : "none";
    this.statAttacker = user;
    let D = special(defKey) ? Math.max(this.stat(target, "spa", ignD), this.stat(target, "spd", ignD)) : this.stat(target, defKey, ignD);
    this.statAttacker = null;
    if (move.halvesTargetDefense && defKey === "def") D = Math.floor(D / 2);
    for (const x of user.hooks.targetStatMultipliers ?? []) if (x.stats[defKey] !== undefined && this.moveMatches(x, move, type, hit)) D = Math.floor(D * x.stats[defKey]!);
    let dmg = tr(tr(tr(tr((2 * user.ref.level) / 5 + 2) * power * A) / Math.max(1, D)) / 50) + 2;

    // then in this order: spread, weather, field, crit, random, STAB, type, burn, and the chained rest
    if (ctx.spread && !move.widened) dmg = modify(dmg, user.hooks.spreadModifier ?? 0.75);
    else if (ctx.bondMultiplier) dmg = modify(dmg, ctx.bondMultiplier);
    const w = this.weatherAt(target, user);
    if (w) dmg = modify(dmg, move.weatherMultiplierOverride?.[w] ?? this.data.weather.get(w)?.typeMultipliers[type] ?? 1);
    for (const p of parts) if (!p.grounded || this.isGrounded(user)) dmg = modify(dmg, p.mods.typeMultipliers?.[type] ?? 1);
    const gt = this.terrain && this.data.terrains.get(this.terrain.id)?.groundedTargetTypeMultipliers?.[type];
    if (gt != null && this.isGrounded(target) && !this.hiddenIn(target)) dmg = modify(dmg, gt);
    if (ctx.crit && !this.sides[target.side].active.some((a) => a && !a.fainted && this.heldOf(a)?.critShieldsSide)) dmg = tr(dmg * 1.5);
    dmg = tr((dmg * (85 + ctx.roll)) / 100);
    dmg = modify(dmg, this.stabFor(user, type));
    dmg = tr(dmg * eff);
    if (phys && user.status === "brn" && !move.flags.includes("ignoresBurn") && !user.hooks.ignoreBurnDrop && !user.hooks.unhinderedByStatus) dmg = modify(dmg, 0.5);

    if (held?.damageMultiplier) onDamage(held.damageMultiplier);
    if (held?.superEffectiveMultiplier && eff > 1) onDamage(held.superEffectiveMultiplier);
    const cb = held?.consecutiveBoost ?? parts.find((p) => p.mods.consecutiveBoost)?.mods.consecutiveBoost;
    if (cb && user.lastUsedId === move.id) onDamage(Math.min(cb.max, Math.floor((1 + cb.step * user.consecutiveUses) * 4096) / 4096));
    if (!ctx.sub && this.resistBerryApplies(target, type, eff)) onDamage(this.berryMult(target) >= 2 ? 0.25 : 0.5);
    onDamage(this.heldOf(target)?.typeDamageTaken?.[type] ?? 1);
    onDamage(user.hooks.onModifyDamage?.damageMultiplier ?? 1);
    const lhd = user.hooks.lowHpDamage;
    if (lhd) onDamage(1 + (lhd.max - 1) * Math.max(0, Math.min(1, (1 - user.hp / user.maxHp) / (1 - lhd.at))));
    const dh = user.hooks.damageByHp;
    if (dh) onDamage(Math.max(dh.min, Math.min(dh.max, 1 + dh.perHp * user.hp)));
    if (user.hooks.damageByTargetHp) onDamage(1 + (user.hooks.damageByTargetHp * target.hp) / target.maxHp);
    for (const d of user.hooks.damageDealt ?? []) {
      if (this.condOk(user, d) && this.moveMatches(d, move, type, hit, move.power, user) && (!d.targetRoles || d.targetRoles.includes(this.roleOf(target)?.id ?? "")) && this.vsTargetOk(user, target, d)
        && (!d.exceptUserRoles || !d.exceptUserRoles.includes(this.roleOf(user)?.id ?? ""))) onDamage(d.multiplier);
    }
    taken.forEach(onDamage);
    for (const v of target.volatiles.keys()) onDamage(this.data.volatiles.get(v)?.damageTakenMultiplier ?? 1);
    if (target.typeGuard?.type === type) onDamage(target.typeGuard.multiplier);
    if (tAlly && !tAlly.fainted) {
      const ah = this.defHooks(user, tAlly);
      if (!ah.allyDamageTakenTypes || ah.allyDamageTakenTypes.some((t) => target.types.includes(t))) {
        onDamage(ah.allyDamageTaken ?? 1);
        if (ah.veilMessage && (ah.allyDamageTaken ?? 1) < 1) this.veilNote = ah.veilMessage;
      }
      for (const x of ah.allyDamageTakenBy ?? []) if (x.as !== "power" && this.moveMatches(x, move, type, hit)) onDamage(x.multiplier);
    }
    for (const c of [target, tAlly]) {
      const sv = c && !c.fainted ? this.defHooks(user, c).sideTypeDamageTaken : undefined;
      if (sv && sv.types.includes(type)) onDamage(sv.multiplier);
    }
    if (!ctx.crit && !user.hooks.infiltrator) {
      let screened = false;
      for (const [id] of this.ownSide(target).conditions) {
        const red = this.data.sideConditions.get(id)?.damageReduction;
        if (red?.superEffective) { if (eff > 1) onDamage(red.multiplier); continue; }
        // screens are weaker when they cover two targets; two screens for the same category do not stack
        if (!screened && red && (red.category === move.category || red.category === "any")) {
          onDamage(this.ownSide(target).active.length > 1 && red.multiplier === 0.5 ? 2732 / 4096 : red.multiplier);
          screened = true;
        }
      }
    }
    ctx.damageMods?.forEach(onDamage);
    return { damage: Math.max(1, applyChain(dmg, damageChain)), eff };
  },
  /**
   * Same-type attack bonus, as in Showdown's getDamage: 1.5 for a move of one of the user's types, its
   * original types included once Terastallized; 2 when the Tera type is also one of the originals;
   * Adaptability makes those 2 and 2.25 for a type it has now. Stellar gives each type a single
   * boost (2 for an original type, about 1.2 otherwise), then the usual 1.5.
   */
  stabFor(user: BattleCreature, type: string): number {
    if (type === "???") return 1;
    const lent = !!user.hooks.stabTypes?.includes(type) || user.lentTypes.includes(type), has = lent || user.types.includes(type), orig = lent || user.baseTypes.includes(type);
    const isStab = has || orig;
    const singlesStab = user.hooks.onModifyDamage?.singlesStabMultiplier;
    const base = this.format === "singles" && singlesStab ? singlesStab : 1.5;
    let stab = isStab ? base : 1;
    if (user.terastallized === "Stellar") {
      if (!user.stellarBoosted.has(type)) stab = isStab ? 2 : 4915 / 4096;
      return stab;
    }
    if (user.terastallized === type && orig) stab = 2;
    if (user.hooks.stabMultiplier && has) stab = stab === 2 ? 2.25 : user.hooks.stabMultiplier;
    return stab;
  },
  resistBerryApplies(target: BattleCreature, moveType: string, eff: number): boolean {
    const rb = this.heldOf(target)?.resistBerry;
    return !!rb && rb.type === moveType && (eff > 1 || !!rb.anyHit) && this.canEatBerry(target);
  },
  /** The type its held item lends a move or ability that asks for one, if the item is of the kind asked for. */
  itemTypeFor(c: BattleCreature, kind: boolean | string | string[]): string | undefined {
    const held = this.heldOf(c);
    return held && (kind === true || (Array.isArray(kind) ? !!held.itemTypeKind && kind.includes(held.itemTypeKind) : held.itemTypeKind === kind)) ? held.itemType : undefined;
  },
  /** Works out the move's final type/power after ability and field transforms. */
  resolveMoveType(user: BattleCreature, move: MoveDef): { type: string; powerMult: number; ignoreTypeChart: boolean } {
    let type = user.ref.moveTypes?.[move.id] ?? move.typeByForm?.[user.formId] ?? move.type;
    if (move.typeFromItem) type = this.itemTypeFor(user, move.typeFromItem) ?? type;
    if (move.naturalGift) type = this.usableItem(user)?.naturalGift?.type ?? type;
    if (this.teraBlastActive(user, move)) type = user.terastallized!;
    if (move.typeByUserMode) type = move.typeByUserMode[user.altMode ? 1 : 0];
    if (move.combo && this.activeCombo?.user === user) type = this.activeCombo.type;
    if (move.typeFromIvs?.length === 16) {
      const iv = user.ref.ivs;
      const bits = (["hp", "atk", "def", "spe", "spa", "spd"] as const).reduce((n, k, i) => n + ((iv[k] % 2) << i), 0);
      type = move.typeFromIvs[Math.floor((bits * 15) / 63)];
    }
    const tu = move.typeFromUser;
    if (tu) {
      const second = tu !== true && user.types[1] && !tu.not?.includes(user.types[1]) ? user.types[1] : undefined;
      type = user.terastallized && user.terastallized !== "Stellar" ? user.terastallized : second ?? user.types[0] ?? "???";
    }
    for (const [own, to] of Object.entries(move.typeIfUserIs ?? {})) if (user.types.includes(own)) type = to;
    let powerMult = 1;
    let ignoreTypeChart = false;
    type = (move.randomType && this.rolledMoveType?.id === move.id ? this.rolledMoveType.type : this.typeFromField(user, move)) ?? type;
    // abilities that change a type leave the moves alone that settle their own (Judgment, Weather Ball), unless they go by flag (Liquid Voice)
    const mt = user.hooks.onModifyMoveType;
    const settled = !!((move.isZ && move.category !== "status") || move.typeFromItem || move.naturalGift || move.typeFromUser || move.typeFromReflected || move.typeByField || move.typeFromIvs || move.id === this.fallbackMove.id || this.teraBlastActive(user, move));
    if (mt && (!settled || mt.flags) && (!mt.fromTypes || mt.fromTypes.includes(type)) && (!mt.flags || mt.flags.some((f) => move.flags.includes(f)))) {
      type = mt.toType;
      powerMult *= mt.powerMultiplier ?? 1;
      ignoreTypeChart = !!mt.ignoreTypeChart;
    }
    for (const tr of this.fieldMods().moveTransforms) {
      if ((tr.moveId && tr.moveId === move.id) || (!tr.moveId && tr.fromType === type)) {
        type = tr.toType;
        powerMult *= tr.powerMultiplier ?? 1;
      }
    }
    for (const r of this.turnRetypes) if (r.turn === this.turn && r.from === type) type = r.to;
    for (const [v] of user.volatiles) { const f = this.data.volatiles.get(v)?.forceMoveType; if (f) type = f; }
    return { type, powerMult, ignoreTypeChart };
  },
  /** The user's last hit was with this move or one that counts along with it. */
  streakGoesOn(user: BattleCreature, move: MoveDef): boolean {
    const id = user.moveStreak?.id;
    return id !== undefined && (id === move.id || !!move.consecutivePower?.with?.includes(id));
  },
  /** For a move that goes by the types its user took over: the one that does most to the target, those first and the move's own last. */
  reflectedType(user: BattleCreature, target: BattleCreature | undefined, move: MoveDef): MoveDef {
    if (!move.typeFromReflected || !target) return move;
    let best = move.type, top = 0;
    for (const t of [...user.reflected, move.type]) {
      if (this.soakFor(user, target, t)) continue;
      const w = this.weatherAt(target, user), by = this.heldOf(user)?.typeBoost;
      let worth = this.effectiveness(t, target, user, move) * this.stabFor(user, t) * (w ? this.data.weather.get(w)?.typeMultipliers[t] ?? 1 : 1) * (by?.type === t ? by.multiplier : 1);
      for (const p of this.fieldParts()) if (!p.grounded || this.isGrounded(user)) worth *= p.mods.typeMultipliers?.[t] ?? 1;
      if (worth > top) { top = worth; best = t; }
    }
    return best === move.type ? move : { ...move, type: best };
  },
  /** The type the weather or the field gives this move now, if any (Weather Ball, Terrain Pulse). */
  typeFromField(user: BattleCreature, move: MoveDef): string | undefined {
    const tf = move.typeByField, ground = !tf?.groundedOnly || this.isGrounded(user);
    if (!tf || (move.randomType && this.rolledMoveType?.id === move.id)) return undefined;
    if (tf.natural) return (ground && this.naturalType()) || undefined;
    return tf.weather?.[this.weatherAt(user, user) ?? ""] || (ground && (tf.terrain?.[this.actsIn(user, "terrain") ?? ""] || (this.overlay && tf.terrain?.[this.overlay.id]) || (this.terrain && tf.terrain?.[this.terrain.id]))) || undefined;
  },
  /** The move makes contact for this user (Long Reach turns contact off). */
  makesContact(user: BattleCreature, move: MoveDef) {
    if (!move.flags.includes("contact") || user.hooks.noContact) return false;
    const h = this.heldOf(user);
    return !h?.noContact && !(h?.flagPower?.noContact && move.flags.includes(h.flagPower.flag));
  },
  /** The highest raw stat (no stages or modifiers); ties go to the earlier one. */
  highestStat(c: BattleCreature): "atk" | "def" | "spa" | "spd" | "spe" {
    let best: "atk" | "def" | "spa" | "spd" | "spe" = "atk";
    for (const k of ["def", "spa", "spd", "spe"] as const) if (c.stats[k] > c.stats[best]) best = k;
    return best;
  },
  defensesSwapped(): boolean { return this.pseudo.size > 0 && [...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.swapsDefenses); },
  /** What an ability or move that weighs one stat against another goes by (Download): Wonder Room leaves the numbers alone but trades their stages. */
  weighedStat(c: BattleCreature, key: Exclude<StatKey, "hp">): number {
    const other = this.defensesSwapped() ? (key === "def" ? "spd" : key === "spd" ? "def" : key) : key;
    return Math.floor(c.stats[key] * this.stageMult(c.boosts[other]));
  },
  /** A stat with its stages and nothing else (Wonder Room swaps the defenses first). */
  stagedStat(c: BattleCreature, key: Exclude<StatKey, "hp">, stage = c.boosts[key]): number {
    const swap = (key === "def" || key === "spd") && this.defensesSwapped();
    return Math.floor(c.stats[swap ? (key === "def" ? "spd" : "def") : key] * this.stageMult(stage));
  },
  /** The highest stat with stages counted: what Protosynthesis raises. */
  bestStatNow(c: BattleCreature): "atk" | "def" | "spa" | "spd" | "spe" {
    let best: "atk" | "def" | "spa" | "spd" | "spe" = "atk";
    for (const k of ["def", "spa", "spd", "spe"] as const) if (this.stagedStat(c, k) > this.stagedStat(c, best)) best = k;
    return best;
  },
  /** An ability that raises its holder's best stat picks it as it starts and keeps to it until it stops. */
  syncBestStat(c: BattleCreature): void {
    const bh = c.hooks.boostHighestStat;
    if (!bh || !(c.boosterActive || this.condOk(c, bh))) c.bestStat = null;
    else c.bestStat ??= this.bestStatNow(c);
  },
  /** What a creature does to itself in its confusion: a hit without a type, from its Attack and Defense with their stages alone. */
  selfHitDamage(c: BattleCreature, power: number, roll: number): number {
    const dmg = tr(tr(tr(tr((2 * c.ref.level) / 5 + 2) * power * this.stagedStat(c, "atk")) / this.stagedStat(c, "def")) / 50) + 2;
    return Math.max(1, tr((dmg * (85 + roll)) / 100));
  },
  /** Tera Blast as a Terastallized user fires it: physical if Attack beats Sp. Atk (stages count, nothing else); Stellar: 100 power and a drop. */
  teraBlastActive(user: BattleCreature, move: MoveDef): boolean {
    return !!move.teraBlast && !!user.terastallized && (!move.teraForms || move.teraForms.includes(user.formId));
  },
  /** Attack is higher than Sp. Atk, counting stages and nothing else. */
  attacksPhysically(user: BattleCreature): boolean {
    return this.stagedStat(user, "atk") > this.stagedStat(user, "spa");
  },
  teraBlastFor(user: BattleCreature, move: MoveDef): MoveDef {
    const out: MoveDef = { ...move, category: this.attacksPhysically(user) ? "physical" : move.category };
    if (move.teraTarget) out.target = move.teraTarget;
    if (user.terastallized === "Stellar" && !move.teraStellarPlain) {
      out.power = 100;
      out.onHitEffects = [...move.onHitEffects, { type: "stat", target: "self", stats: { atk: -1, spa: -1 } }];
    }
    return out;
  },
  /** The move as this user makes it right now: a Terastallized Tera Blast, a wider target on some fields, the category its stats ask for. */
  asUsedBy(user: BattleCreature, move: MoveDef): MoveDef {
    const own = user.hooks.moveOverrides?.[move.id];
    if (own) move = { ...move, ...own };
    if (this.teraBlastActive(user, move)) move = this.teraBlastFor(user, move);
    const tw = move.targetWhen;
    if (tw && (!tw.terrains || this.terrainAt(tw.terrains, user)) && (!tw.grounded || this.isGrounded(user)) && (!tw.userTypes || tw.userTypes.some((t) => user.types.includes(t)))) move = { ...move, target: tw.target };
    const wide = user.hooks.spreadsTypes;
    if (wide && move.category !== "status" && ["normal", "any", "foe", "randomFoe"].includes(move.target) && this.foeSide(user).active.filter((f) => f && !f.fainted).length > 1
      && wide.includes(this.resolveMoveType(user, move).type)) move = { ...move, target: "allAdjacentFoes", widened: true };
    const by = this.heldOf(user)?.flagPower;
    if (move.flags.includes("contact") && (user.hooks.noContact || (by?.noContact && move.flags.includes(by.flag)))) move = { ...move, flags: move.flags.filter((f) => f !== "contact") };
    for (const x of user.hooks.addsFlags ?? []) if (x.types.includes(this.resolveMoveType(user, move).type)) {
      const had = move.flags;
      move = { ...move, flags: [...had, ...x.flags.filter((f) => !had.includes(f))] };
    }
    for (const x of user.hooks.moveEffects ?? []) if (this.moveMatches(x, move, move.type)) move = { ...move, onHitEffects: [...(move.onHitEffects ?? []), ...x.effects] };
    if (user.hooks.categoryByAttack?.includes(move.id)) return { ...move, category: this.attacksPhysically(user) ? "physical" : "special" };
    return move.categoryByAttack && this.attacksPhysically(user) ? { ...move, category: "physical" } : move;
  },
  rollHits(mh: MoveDef["multiHit"] | null | undefined, user?: BattleCreature, move?: MoveDef): { count: number; perHit: boolean } {
    if (!mh) return { count: 1, perHit: false };
    // Skill Link and Loaded Dice do away with the later accuracy checks; Loaded Dice also makes for more hits
    const most = user?.hooks.multiHitMax, dice = !!user && !!this.heldOf(user)?.loadedDice, link = !!most && (most === true || (!!move && this.moveMatches(most, move, move.type)));
    if (mh.perHitAccuracy || mh.hits) {
      const n = (mh.perHitAccuracy ? mh.max ?? mh.hits : mh.hits) ?? 1;
      return { count: dice && n >= 10 ? n - randInt(this.rng, 0, 6) : n, perHit: !!mh.perHitAccuracy && !dice && !link };
    }
    const lo = mh.min ?? 2, hi = mh.max ?? 5;
    if (link) return { count: hi, perHit: false };
    if (lo === 2 && hi === 5) { // 2 and 3 hits 35% each, 4 and 5 hits 15% each
      const r = this.rng.next(), n = r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5;
      return { count: dice && n < 4 ? 5 - randInt(this.rng, 0, 1) : n, perHit: false };
    }
    return { count: randInt(this.rng, lo, hi), perHit: false };
  },
  rollCrit(baseStage: number, user?: BattleCreature, target?: BattleCreature, move?: MoveDef, type = move?.type ?? ""): boolean {
    if (target && this.defHooks(user, target).critImmune) return false;
    if (target && [...this.sides[target.side].conditions.keys()].some((id) => this.data.sideConditions.get(id)?.blocksCrits)) return false;
    if (target && this.defHooks(user, target).takesCrits) return true;
    if (user?.hooks.quickDrawCrit && user.quickDrawTurn === this.turn) return true;
    let stage = baseStage + (user?.hooks.critStage ?? 0) + (user ? this.heldOf(user)?.critStage ?? 0 : 0);
    for (const [v] of user?.volatiles ?? []) {
      const vd = this.data.volatiles.get(v), it = vd?.critStageIfTypes;
      stage += it && user!.critTyped.has(v) ? it.stage : vd?.critStage ?? 0;
      if (vd?.hyper && type === this.data.typechart.shadow?.type) stage += vd.hyper.critStage;
    }
    if (user) for (const a of this.ownSide(user).active) if (a && !a.fainted) stage += a.hooks.sideCritStage ?? 0;
    if (target && user) {
      let best = 0;
      for (const t of user.hooks.critStageByTargetHp ?? []) if (target.hp < target.maxHp * t.below) best = Math.max(best, t.stage);
      stage += best;
    }
    if (target) {
      stage += this.defHooks(user, target).critStageAgainst ?? 0;
      for (const p of this.fieldParts()) { const ca = p.mods.critStageAgainstLastMove; if (ca && target.lastMoveId && ca.moves.includes(target.lastMoveId)) stage += ca.stage; }
      if (user) for (const p of this.fieldParts())
        if (p.mods.critStageIfFaster && this.stat(user, "spe", "all") > this.stat(target, "spe", "all")) stage += p.mods.critStageIfFaster;
      if (user && this.fieldParts().some((p) => p.mods.critStageFromAccEva))
        stage += Math.max(0, user.boosts.acc) + Math.max(0, user.boosts.eva) + Math.max(0, -target.boosts.acc) + Math.max(0, -target.boosts.eva);
    }
    if (target?.status && user?.hooks.alwaysCritAgainst?.includes(target.status)) stage = 3;
    if (user && move?.critWhen && this.condOk(user, move.critWhen)) return true;
    const ac = user?.hooks.alwaysCrit;
    if (ac && (ac === true || (this.condOk(user!, ac) && (!move || this.moveMatches(ac, move, type))))) stage = 3;
    if (target) for (const [k, n] of Object.entries(user?.hooks.alwaysCritAgainstStages ?? {}) as [BoostKey, number][]) if (target.boosts[k] <= n) stage = 3;
    const p = stage <= 0 ? 1 / 24 : stage === 1 ? 1 / 8 : stage === 2 ? 1 / 2 : 1;
    return chance(this.rng, p);
  },
  /** Nothing can make the move miss this target (Lock-On, No Guard, Minimize, or because it is just leaving). */
  sureToHit(user: BattleCreature, target: BattleCreature, move?: MoveDef): boolean {
    const ohko = move?.fixedDamage?.kind === "ohko";
    return this.aimedBy(user, target) || this.pursued === target || this.hasVolatileWith(target, (d) => (d.sureHitAgainst === true && !(ohko && d.exceptOhko)) || (!!move && !!d.vulnerableToFlag?.sureHit && move.flags.includes(d.vulnerableToFlag.flag)))
      || !!user.hooks.noGuard || !!target.hooks.noGuard || !!user.hooks.sureHit || !!move?.sureHitForTypes?.some((t) => user.types.includes(t));
  },
  /** laterHit: one of the further checks of a move that rolls for every hit. */
  accuracyCheck(user: BattleCreature, target: BattleCreature, accuracy: number | null, move?: MoveDef, laterHit = false): boolean {
    const wa = move?.weatherAccuracy, w = this.weatherAt(target, user);
    if (wa && w && w in wa) accuracy = wa[w];
    if (accuracy === null) return true;
    if (this.sureToHit(user, target, move)) return true;
    const tHooks = this.defHooks(user, target), iae = user.hooks.ignoresAccEvaStages;
    const flat = !!iae && !iae.unlessTargetAbilities?.includes(target.ability);
    let eva = flat || user.hooks.unaware || move?.ignoresTargetBoosts ? 0 : target.boosts.eva;
    if (user.hooks.ignoresEvasion || (eva > 0 && this.hasVolatileWith(target, (d) => !!d.ignoresEvasion))) eva = 0;
    const own = flat || tHooks.unaware ? 0 : user.boosts.acc;
    if (move?.category === "status" && tHooks.statusMoveAccuracy !== undefined && target !== user) accuracy = Math.min(accuracy, tHooks.statusMoveAccuracy);
    // the modifiers are chained onto the move's accuracy, then the stages count (the other way round for later hits, in plain fractions)
    let chain = ONE;
    const by = (m: number | undefined) => { if (m !== undefined && m !== 1) chain = link(chain, m); };
    for (const id of this.activePseudo()) by(this.data.pseudo.get(id)?.accuracyMultiplier);
    by(this.fieldMods().accuracyMultiplier);
    if (move) for (const a of user.hooks.accuracy ?? []) if (this.moveMatches(a, move, move.type)) by(a.multiplier);
    by(this.allyOf(user)?.hooks.allyAccuracy);
    for (const e of tHooks.evasion ?? []) if (this.condOk(target, e)) by(e.multiplier);
    by(this.heldOf(user)?.accuracyMultiplier);
    if (target !== user && !this.stillToMove(target)) by(this.heldOf(user)?.accuracyIfMovingLast);
    by(this.heldOf(target)?.evasionMultiplier);
    let acc: number;
    if (laterHit) acc = applyChain(Math.floor(accuracy * this.accStageMult(own) / this.accStageMult(eva)), chain);
    else { const n = Math.max(-6, Math.min(6, own - eva)); acc = applyChain(accuracy, chain); acc = n >= 0 ? tr((acc * (3 + n)) / 3) : tr((acc * 3) / (3 - n)); }
    for (const [v] of [...user.volatiles]) {
      const nm = this.data.volatiles.get(v)?.nextAccuracyMultiplier;
      if (nm) { acc = modify(acc, nm); user.volatiles.delete(v); user.volatileSource.delete(v); }
    }
    return this.rng.next() * 100 < acc;
  },
  /** Weight in tenths of a kg, always a whole number; a custom form without one uses its base dex species. by: whoever goes by it, with a move. */
  weightOf(c: BattleCreature, by?: BattleCreature): number {
    const sp = c.species;
    let m = (this.defHooks(by, c).weightMultiplier ?? 1) * (this.heldOf(c)?.weightMultiplier ?? 1);
    for (const [v] of c.volatiles) m *= this.data.volatiles.get(v)?.weightMultiplier ?? 1;
    for (const p of this.fieldParts()) m *= p.mods.weightMultiplier ?? 1;
    const kg = sp.weightKg || (sp.baseDexId != null ? this.data.species.get(String(sp.baseDexId)) : undefined)?.weightKg || 1;
    return Math.max(1, Math.floor(Math.max(1, Math.round(kg * 10) - c.weightLost) * m));
  },
  /** The move's power with its own conditions counted in: what a player would call its power right now. */
  basePowerFor(user: BattleCreature, target: BattleCreature, move: MoveDef): number {
    const o = this.powerOf(user, target, move);
    return [...o.mods, ...o.damageMods].reduce((p, m) => modify(p, m), o.power);
  },
  /** The base power of a move against this target, and what its own conditions chain onto the power and onto the damage. */
  powerOf(user: BattleCreature, target: BattleCreature, move: MoveDef): { power: number; mods: number[]; damageMods: number[] } {
    const mods: number[] = [], damageMods: number[] = [];
    let p = this.variableBase(user, target, move);
    if (move.combo && this.activeCombo?.user === user) p = this.activeCombo.power;
    if (move.powerPerBoost) p += move.powerPerBoost * Object.values(user.boosts).reduce((n, v) => n + Math.max(0, v), 0);
    if (move.stockpilePower) p = move.stockpilePower * user.stockpile;
    const fp = user.hooks.friendshipPower;
    if (fp) p = Math.floor(Math.min(fp.max, friendshipOf(user.ref)) * (move.multiHit && !move.multiHit.hits ? fp.multiHitPart : 1));
    if (this.typeFromField(user, move)) p *= move.typeByField!.powerMultiplier ?? 1;
    if (this.calledBoost) mods.push(this.calledBoost);
    if (move.chainsWithAllies && this.chained.has(user)) p *= 2;
    if (move.powerChance && this.chanceBoost !== 1) mods.push(this.chanceBoost);
    if (move.powerIfPrecededBy && this.precedingMove?.turn === this.turn && move.powerIfPrecededBy.moves.includes(this.precedingMove.id)) mods.push(move.powerIfPrecededBy.multiplier);
    if (move.hitsSwitchingTarget === true && this.pursued === target) p *= 2;
    if (move.flingsItem) p = this.usableItem(user)?.fling?.power ?? p;
    if (move.naturalGift) p = this.usableItem(user)?.naturalGift?.power ?? p;
    for (const v of target.volatiles.keys()) {
      const vf = this.data.volatiles.get(v)?.vulnerableToFlag;
      if (vf?.powerMultiplier && move.flags.includes(vf.flag)) damageMods.push(vf.powerMultiplier);
    }
    const lt = move.lockTurns;
    if (lt?.doublesEachTurn) {
      p *= 2 ** (user.locked?.moveId === move.id ? user.locked.hits ?? 0 : 0);
      if (lt.doubledByVolatile && user.volatiles.has(lt.doubledByVolatile)) p *= 2;
    }
    if (move.randomPower && this.rolledPower?.power !== undefined) p = this.rolledPower.power;
    if (move.powerPerFaintedAlly) p += move.powerPerFaintedAlly * Math.min(move.maxFaintedAllies ?? 100, this.comrades(user).filter((m) => m.fainted).length);
    if (move.powerPerFaintedFoe) p += move.powerPerFaintedFoe * this.foeSide(user).party.filter((m) => m.fainted).length;
    if (move.powerPerTimesHit) p = Math.min(move.powerPerTimesHit.max, p + move.powerPerTimesHit.step * user.timesHit);
    const cp = move.consecutivePower;
    if (cp) p = Math.min(cp.max, p * cp.multiplier ** (this.streakGoesOn(user, move) ? user.moveStreak!.n : 0));
    if (move.fieldStreakPower) { const st = this.moveTurnStreaks.get(move.id); if (st && st.turn === this.turn) p *= st.n; }
    for (const pb of move.powerBoost ?? []) {
      if (!this.boostApplies(user, target, move, pb)) continue;
      if (pb.as === "base") p *= pb.multiplier; else (pb.as === "damage" ? damageMods : mods).push(pb.multiplier);
    }
    return { power: Math.floor(p), mods, damageMods };
  },
  /** Whether the condition of one of a move's powerBoost entries holds. */
  boostApplies(user: BattleCreature, target: BattleCreature, move: MoveDef, pb: NonNullable<MoveDef["powerBoost"]>[number]): boolean {
    const st = (c: BattleCreature) => (pb.statuses ? pb.statuses.some((s) => this.hasStatus(c, s)) : !!c.status || this.asleep(c));
    switch (pb.when) {
      case "targetStatus": return st(target);
      case "userStatus": return st(user);
      case "targetBelowHalf": return target.hp * 2 <= target.maxHp;
      case "userNoItem": return !user.item;
      case "targetHasItem": return this.itemRemovable(target);
      case "userHitByTarget": return user.hitBy.has(target);
      case "targetMoved": return target.movedThisTurn;
      case "targetNotMoved": return !target.movedThisTurn;
      case "targetDamaged": return target.damagedThisTurn;
      case "targetInvulnerable": { const at = this.hiddenIn(target); return !!at && (!pb.tags || pb.tags.includes(at)); }
      case "weather": { const w = this.weatherAt(user, user); return !!w && (!pb.weathers || pb.weathers.includes(w)); }
      case "allyFaintedLastTurn": { const n = this.sides[user.side].lastFaintTurn; return n >= 0 && n === this.turn - 1; }
      case "userLoweredThisTurn": return user.loweredTurn === this.thisTurn();
      case "userFailedLastTurn": return user.failedTurn >= 0 && user.failedTurn === this.turn - 1;
      case "canSteal": return !user.item && this.itemRemovable(target, user) && !target.hooks.stickyHold;
      case "pseudo": return this.activePseudo().some((id) => !!pb.pseudo?.includes(id));
      case "terrain": return this.terrainAt(pb.terrains ?? [], user) && (!pb.grounded || this.isGrounded(pb.grounded === "user" ? user : target));
      case "superEffective": return this.effectiveness(this.resolveMoveType(user, move).type, target, user, move) > 1;
    }
  },
  variableBase(user: BattleCreature, target: BattleCreature, move: MoveDef): number {
    const vp = move.variablePower;
    if (!vp) return move.power;
    switch (vp.kind) {
      case "targetWeight": {
        const w = this.weightOf(target, user);
        return w < 100 ? 20 : w < 250 ? 40 : w < 500 ? 60 : w < 1000 ? 80 : w < 2000 ? 100 : 120;
      }
      case "weightRatio": {
        let w = this.weightOf(user);
        const than = this.weightOf(target, user);
        for (const p of this.fieldParts()) w *= p.mods.weightRatioMultiplier ?? 1;
        return w >= than * 5 ? 120 : w >= than * 4 ? 100 : w >= than * 3 ? 80 : w >= than * 2 ? 60 : 40;
      }
      case "userHpLow": {
        const p = Math.floor((48 * user.hp) / user.maxHp);
        return p <= 1 ? 200 : p <= 4 ? 150 : p <= 9 ? 100 : p <= 16 ? 80 : p <= 32 ? 40 : 20;
      }
      case "targetHpHigh": return Math.max(1, Math.floor(Math.floor(((vp.max ?? 120) * (100 * Math.floor((target.hp * ONE) / target.maxHp)) + 2047) / ONE) / 100));
      case "targetBoosts": return Math.min(vp.max ?? 200, 60 + 20 * Object.values(target.boosts).reduce((n, b) => n + Math.max(0, b), 0));
      case "ppLeft": {
        // called by another move, it goes by what that one has left
        const by = this.calledBy, id = by && by.user === user && !by.encored ? by.move.id : move.id;
        const pp = user.ref.moves.find((m) => m.id === id)?.pp ?? 4;
        return pp >= 4 ? 40 : pp === 3 ? 50 : pp === 2 ? 60 : pp === 1 ? 80 : 200;
      }
      case "friendship": return Math.max(1, Math.floor((friendshipOf(user.ref) * 10) / 25));
      case "unfriendship": return Math.max(1, Math.floor(((255 - friendshipOf(user.ref)) * 10) / 25));
      case "userHpHigh": return Math.max(1, Math.floor(((vp.max ?? 150) * user.hp) / user.maxHp));
      case "slowerIsStronger": return Math.min(150, Math.floor((25 * this.speed(target)) / Math.max(1, this.speed(user))) + 1);
      case "fasterIsStronger": {
        const ts = this.speed(target);
        const r = ts > 0 ? this.speed(user) / ts : 0;
        return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
      }
    }
    return move.power;
  },
  /** Damage of a fixedDamage move before it is applied, or null when it would fail (no randomness). */
  fixedDamageFor(user: BattleCreature, target: BattleCreature, move: MoveDef): number | null {
    const fd = move.fixedDamage;
    if (!fd) return null;
    switch (fd.kind) {
      case "userLevel": return Math.floor(user.ref.level * (fd.value ?? 1));
      case "levelRandom": return Math.max(1, Math.floor((user.ref.level * (this.levelRoll ?? 100)) / 100));
      case "targetHpFraction": return Math.max(1, Math.floor(target.hp * (fd.value ?? 0.5)));
      case "amount": return fd.value ?? 0;
      case "hpDifference": return target.hp > user.hp ? target.hp - user.hp : null;
      case "userHp": return user.hp;
      case "counter": {
        const h = this.counterRecord(user, move);
        return h ? Math.max(1, Math.floor(h.amount * (fd.value ?? 1))) : null;
      }
      case "ohko": return target.ref.level > user.ref.level || fd.immuneTypes?.some((t) => target.types.includes(t)) ? null : target.maxHp;
    }
    return null;
  },
});
