/** Using a move: which can be chosen, whether the user can act, its targets, everything up to the hits, and status moves. */
import { chance, randInt } from "../core/rng";
import type { AbilityHooks, Id, MoveDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { Action, FieldTrigger, MoveUse, SideId, SlotRef } from "./types";
import { part } from "./util";

export const moves = part({
  /** The creature whose ability stops a move with raised priority outright: one aimed at its side (Queenly Majesty). */
  priorityWard(user: BattleCreature, move: MoveDef, targets: BattleCreature[]): BattleCreature | undefined {
    if (move.priority + this.priorityBonus(user, move) <= 0) return undefined;
    if (!move.stoppedByWards && (move.target === "all" || !targets.some((t) => t.side !== user.side))) return undefined;
    return this.foeSide(user).active.find((f): f is BattleCreature => !!f && !f.fainted && !!this.defHooks(user, f).blocksPriority);
  },
  /** The terrain or field shields the target from moves with raised priority (Psychic Terrain). */
  priorityBlocked(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target.side === user.side || move.priority + this.priorityBonus(user, move) <= 0) return false;
    const terrain = this.terrain && this.data.terrains.get(this.terrain.id);
    if (terrain && terrain.blockPriority && this.isGrounded(target) && !user.hooks.priorityIgnoresTerrain) {
      this.msg(`${target.name} is protected by the ${terrain.name}!`);
      return true;
    }
    for (const p of this.fieldParts()) {
      const ps = p.mods.priorityShield;
      if (!ps || !this.creatureOk(target, ps)) continue;
      this.msg((ps.message ?? "{name} is protected by the {field}!").replaceAll("{name}", target.name).replaceAll("{field}", p.field.name));
      return true;
    }
    return false;
  },
  /** A foe of a type that shrugs off moves whose priority an ability raised (Prankster against Dark). */
  boostBlocked(user: BattleCreature, target: BattleCreature, move: MoveDef, type: string): boolean {
    if (target.side === user.side) return false;
    for (const p of user.hooks.priority ?? []) {
      if (!p.blockedByTypes?.some((t) => target.types.includes(t)) || !this.condOk(user, p) || !this.moveMatches(p, move, type)) continue;
      this.fail(`It doesn't affect ${target.name}...`);
      return true;
    }
    return false;
  },
  validMoves(c: BattleCreature): number[] {
    return c.ref.moves.map((_, i) => i).filter((i) => this.canUseMove(c, i).ok);
  },
  /** The name of a volatile on c that stops this move by its flags (Throat Chop, Heal Block), or undefined. */
  flagDisabledBy(c: BattleCreature, mv: MoveDef): string | undefined {
    for (const [v] of c.volatiles) {
      const d = this.data.volatiles.get(v);
      if (d?.disablesFlags?.some((f) => mv.flags.includes(f))) return d.name;
    }
    return undefined;
  },
  /** A foe holding Imprison knows this move too. */
  imprisoned(c: BattleCreature, moveId: Id): boolean {
    return this.foeSide(c).active.some((f) => !!f && !f.fainted && this.hasVolatileWith(f, (d) => !!d.imprisons) && f.ref.moves.some((m) => m.id === moveId));
  },
  canUseMove(c: BattleCreature, i: number): { ok: boolean; reason?: string } {
    const slot = c.ref.moves[i];
    if (!slot) return { ok: false, reason: "no move" };
    if (slot.pp <= 0) return { ok: false, reason: "no PP" };
    const mv = this.data.getMove(slot.id);
    if (c.volatiles.has("taunt") && mv.category === "status") return { ok: false, reason: "taunted" };
    if (this.flagDisabledBy(c, mv)) return { ok: false, reason: "disabled by a condition" };
    if (c.volatiles.has("torment") && c.lastMoveId === mv.id) return { ok: false, reason: "tormented" };
    if (c.disabledMove === mv.id) return { ok: false, reason: "disabled" };
    if (this.imprisoned(c, mv.id)) return { ok: false, reason: "imprisoned" };
    if (mv.flags.includes("cantusetwice") && c.lastMoveId === mv.id) return { ok: false, reason: "can't be used twice in a row" };
    if (mv.needsBerryEaten && !c.ateBerry) return { ok: false, reason: "no berry eaten yet" };
    if (mv.needsBerry && !(c.item && this.data.items.get(c.item)?.held?.berry)) return { ok: false, reason: "no berry held" };
    if (c.encoreMove && c.encoreMove !== mv.id && c.ref.moves.some((m) => m.id === c.encoreMove && m.pp > 0)) return { ok: false, reason: "encored" };
    if (mv.category === "status" && this.heldOf(c)?.blocksStatusMoves) return { ok: false, reason: "its item prevents status moves" };
    if (c.moveLock && c.moveLock !== mv.id && c.ref.moves.some((m) => m.id === c.moveLock && m.pp > 0)) return { ok: false, reason: "locked into its move" };
    if (c.lockedMove && c.lockedMove !== mv.id && this.heldOf(c)?.lockMove && c.ref.moves.some((m) => m.id === c.lockedMove && m.pp > 0)) {
      return { ok: false, reason: "locked in by its item" };
    }
    for (const id of this.activePseudo()) {
      if (this.data.pseudo.get(id)?.disabledFlags?.some((f) => mv.flags.includes(f))) return { ok: false, reason: "disabled by field" };
    }
    return { ok: true };
  },
  /** A creature locked into a two-turn move or rampage repeats that move whatever was chosen. */
  lockedAction(side: SideId, a: Action): Action {
    const c = this.sides[side].active[a.slot];
    if (!c?.locked || c.fainted) return a;
    const idx = c.ref.moves.findIndex((m) => m.id === c.locked!.moveId);
    if (idx < 0) { c.locked = null; return a; }
    return { kind: "move", slot: a.slot, moveIndex: idx, target: c.locked.target };
  },
  /** The target is out of reach (flying, underground...) and this move can't follow it there. */
  /** Lets go of whatever `carrier` holds in the air; say: it was interrupted. */
  freeCarried(carrier: BattleCreature, say: boolean) {
    for (const s of this.sides) for (const c of s.party) if (c.carriedBy === carrier) {
      c.carriedBy = null;
      const ct = this.data.moves.get(c.carriedMove)?.carriesTarget;
      if (say && !c.fainted) this.msg((ct?.freeMessage ?? "{name} was freed!").replaceAll("{name}", c.name));
    }
  },
  invulnerableTo(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target.commanding && target !== user) return true;
    if (move.sureHitForTypes?.some((t) => user.types.includes(t))) return false;
    const carrier = target.carriedBy;
    const tag = target.locked?.kind === "charge" ? target.locked.invulnerable : carrier?.locked?.kind === "charge" ? carrier.locked.invulnerable : undefined;
    if (!tag || target === user) return false;
    if (move.hitsInvulnerable?.includes(tag)) return false;
    return !(user.hooks.noGuard || target.hooks.noGuard);
  },
  moveFor(c: BattleCreature, a: Extract<Action, { kind: "move" }>): MoveDef {
    if (!this.canUseMove(c, a.moveIndex).ok && this.validMoves(c).length === 0) return this.fallbackMove;
    const slot = c.ref.moves[a.moveIndex];
    if (!slot) return this.fallbackMove;
    const m = this.data.getMove(slot.id);
    return m.naturePower ? this.naturePowerMove(m) : this.fieldMove(m);
  },
  /**
   * Doubles redirection: a foe with the "redirect" volatile, or an onRedirect ability matching the
   * move's type, draws in single-target moves aimed at its side. Moves flagged "snipe" ignore it.
   */
  redirect(user: BattleCreature, move: MoveDef, moveType: string, target: BattleCreature): BattleCreature {
    if (this.format !== "doubles" || target.side === user.side || move.flags.includes("snipe") || user.hooks.ignoresRedirection) return target;
    const foes = this.foeSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    const to = foes.find((f) => f.volatiles.has("redirect"))
      ?? foes.find((f) => { const r = f.hooks.onRedirect; return !!r && (!r.types || r.types.includes(moveType)); });
    if (!to || to === target) return target;
    this.drewIn = to;
    return to;
  },
  resolveTargets(user: BattleCreature, move: MoveDef, chosen?: SlotRef, moveType = move.type): BattleCreature[] {
    this.drewIn = null;
    const single = (t: BattleCreature | undefined): BattleCreature[] => (t ? [this.redirect(user, move, moveType, t)] : []);
    const foes = this.foeSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    const ally = this.allyOf(user);
    switch (move.target) {
      case "self": return [user];
      case "ally": return ally ? [ally] : [];
      case "allAdjacentFoes": return foes;
      case "allAdjacent": return ally ? [...foes, ally] : foes;
      case "all": return this.allActive().filter((c) => !c.fainted);
      case "allySide": case "foeSide": case "field": return [];
      case "normal": case "any": default: {
        if (chosen) {
          const t = this.sides[chosen.side].active[chosen.slot];
          if (t && !t.fainted && t !== user) return single(t);
          if (chosen.side === user.side) return ally ? [ally] : single(foes[0]); // ally fainted -> no redirect to self
        }
        return single(foes[0]);
      }
    }
  },
  /** Pre-move checks for status conditions and volatiles. Returns false if the creature can't act. */
  canAct(c: BattleCreature, move: MoveDef): boolean {
    // Same order as the games: recharge, sleep, freeze, flinch, taunt/torment, confusion, infatuation, paralysis.
    if (c.carriedBy || c.commanding) return false;
    if (c.volatiles.has("recharge")) { c.volatiles.delete("recharge"); this.msg(`${c.name} must recharge!`); return false; }
    if (c.status === "slp") {
      if (c.sleepTurns > 0) { c.sleepTurns--; this.msg(`${c.name} is fast asleep.`); if (!move.callsMove?.whileAsleep && !move.asleepOnly) return false; }
      else { c.status = null; this.msg(`${c.name} woke up!`); }
    }
    if (c.status === "frz") {
      if (move.flags.includes("defrost") || chance(this.rng, 0.2)) { c.status = null; this.msg(`${c.name} thawed out!`); }
      else { this.msg(`${c.name} is frozen solid!`); return false; }
    }
    if (c.hooks.truant && c.truantLoaf) { c.truantLoaf = false; this.msg(`${c.name} is loafing around!`); return false; }
    const fir = this.fieldParts().find((p) => p.mods.flinchImmuneIfRaised)?.mods.flinchImmuneIfRaised;
    if (fir && c.volatiles.has("flinch") && c.boosts[fir] > 0) c.volatiles.delete("flinch");
    if (c.volatiles.has("flinch")) {
      this.msg(`${c.name} flinched and couldn't move!`);
      if (c.hooks.onFlinch) this.boost(c, c.hooks.onFlinch.stats);
      for (const p of this.fieldParts()) {
        const fd = p.mods.flinchDamage;
        if (fd && !c.fainted && !c.hooks.magicGuard && !fd.exemptAbilities?.includes(c.ability)) this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * fd.percent)), { indirect: true });
      }
      return false;
    }
    if (c.disabledMove === move.id) { this.msg(`${c.name}'s ${move.name} is disabled!`); return false; }
    if (c.volatiles.has("taunt") && move.category === "status") { this.msg(`${c.name} can't use ${move.name} after the taunt!`); return false; }
    { const v = this.flagDisabledBy(c, move); if (v) { this.msg(`${c.name} can't use ${move.name} because of ${v}!`); return false; } }
    if (this.imprisoned(c, move.id)) { this.msg(`${c.name} can't use its sealed ${move.name}!`); return false; }
    if (c.volatiles.has("torment") && c.lastMoveId === move.id) { this.msg(`${c.name} can't use the same move twice in a row due to the torment!`); return false; }
    for (const [v, n] of [...c.volatiles]) {
      const def = this.data.volatiles.get(v);
      if (!def?.selfHit) continue;
      if (def.countOnMove && n > 0) {
        if (n <= 1) { this.endVolatile(c, v); continue; }
        c.volatiles.set(v, n - 1);
      }
      this.msg(this.fmtVolatile(def.selfHit.message ?? "{name} is affected by {volatile}!", c, def));
      if (chance(this.rng, def.selfHit.chance)) {
        this.msg(this.fmtVolatile(def.selfHit.hitMessage ?? "It hurt itself!", c, def));
        const selfMove: MoveDef = { ...this.fallbackMove, id: "__self-hit", name: def.name, type: "???", category: "physical", power: def.selfHit.power, onHitEffects: [], flags: [], multiHit: null, fixedDamage: undefined, variablePower: undefined };
        const { damage } = this.computeDamage(c, c, selfMove, { moveType: "???", power: def.selfHit.power, spread: false, crit: false, roll: randInt(this.rng, 0, 15), ignoreTypeChart: true });
        this.applyDamage(c, damage, {});
        return false;
      }
    }
    if (c.volatiles.has("infatuation") && chance(this.rng, 0.5)) { this.msg(`${c.name} is immobilized by love!`); return false; }
    if (c.status === "par" && chance(this.rng, 0.25)) { this.msg(`${c.name} is paralyzed! It can't move!`); return false; }
    return true;
  },
  useMove(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    if (user.fainted) return;
    this.fieldTrigger = null;
    user.repeatGuard = null;
    for (const [v] of [...user.volatiles]) if (this.data.volatiles.get(v)?.endsOnOwnMove) {
      user.volatiles.delete(v); user.volatileSource.delete(v);
      if (this.data.volatiles.get(v)?.failsIfRepeated) user.repeatGuard = v;
    }
    const failBefore = this.failSaid;
    this.failSaid = false;
    this.moveAborted = this.moveReached = false;
    this.shelled.clear();
    this.moveLanded = null;
    this.moveKoed = false;
    const prevUser = this.currentMoveUser;
    this.currentMoveUser = user;
    this.faintHold++;
    try { this.useMoveInner(user, a); } finally { this.faintHold--; this.currentMoveUser = prevUser; this.abilityIgnorer = null; this.powerRoll = null; this.gemBoost = null; this.volatileBoosts = null; this.rolledPower = null; this.levelRoll = null; this.calledBoost = null; this.categoryShift = null; this.activeCombo = null; }
    // not being able to move counts as failing; being stopped by a guard or an ability doesn't
    user.failedTurn = this.moveAborted || (this.failSaid && !this.moveLanded) ? this.turn : -1;
    const worked = this.moveLanded ?? (this.moveReached && !this.failSaid);
    this.moveLanded = null;
    this.failSaid = failBefore;
    this.processFaints();
    if (worked) this.dance(user, a);
    const ft = this.fieldTrigger as FieldTrigger | null;
    this.fieldTrigger = null;
    if (ft?.used) this.afterMoveField(ft);
    this.flushStageEvents();
    this.petrifyDrain(user);
    this.update();
    this.runSymbiosis();
    if (this.pendingDrags.includes(user) || this.pendingEjects.some((p) => p.by === user || p.holder === user)) this.selfSwitch = null;
    this.runDrags();
    this.finishSelfSwitch(user, a);
    this.runEjects();
  },
  /** After a dance-flagged move works, each creature with copiesDanceMoves uses it too, fastest first (Dancer). */
  dance(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    const id = this.lastMoveUsedId;
    if (this.dancing || this.ended || !id || !this.data.moves.has(id)) return;
    const move = this.data.getMove(id);
    if (!move.flags.includes("dance")) return;
    const dancers = this.allActive().filter((d) => d !== user && !d.fainted && d.hooks.copiesDanceMoves).sort((x, y) => this.speed(y) - this.speed(x));
    for (const d of dancers) {
      if (d.fainted || this.ended) continue;
      const aim = d.side === user.side && a.target && a.target.side !== d.side ? a.target : { side: user.side, slot: this.sides[user.side].active.indexOf(user) };
      this.msg(`[${this.abilityName(d)}] ${d.name} joined in the dance!`);
      this.dancing = true;
      this.externalMove = { user: d, move };
      try { this.useMove(d, { kind: "move", slot: this.sides[d.side].active.indexOf(d), moveIndex: -1, target: aim.slot >= 0 ? aim : undefined }); }
      finally { this.dancing = false; this.externalMove = null; }
    }
  },
  /** Foes that chose a hitsSwitchingTarget move aimed at c and haven't acted strike it now, before it leaves (Pursuit). */
  pursue(c: BattleCreature) {
    const q = this.turnQueue;
    if (!q) return;
    const slot = this.sides[c.side].active.indexOf(c);
    for (let i = this.turnPos + 1; i < q.length && !c.fainted && !this.ended; i++) {
      const e = q[i];
      if (e.a.kind !== "move" || e.c.side === c.side || e.c.fainted || e.side.active[e.a.slot] !== e.c) continue;
      if (!this.moveFor(e.c, e.a).hitsSwitchingTarget || (e.a.target && (e.a.target.side !== c.side || e.a.target.slot !== slot))) continue;
      q.splice(i, 1); i--;
      e.c.movedThisTurn = true;
      e.c.moveActions++;
      this.pursued = c;
      try { this.useMove(e.c, { ...e.a, target: { side: c.side, slot } }); } finally { this.pursued = null; }
      this.runEjects();
    }
  },
  /** Says that a move (or part of one) failed, and remembers it for moves that care how the last one went (Stomping Tantrum). */
  fail(text = "But it failed!") { this.msg(text); this.failSaid = true; },
  /** Someone in battle has Damp (seen through `user`'s Mold Breaker); `except` doesn't count. */
  dampActive(user: BattleCreature, except?: BattleCreature): boolean {
    return this.allActive().some((o) => o !== except && !o.fainted && this.defHooks(user, o).preventsSelfKO);
  },
  /** The HP a move costs its user however it goes (Mind Blown). */
  payHp(user: BattleCreature, move: MoveDef) {
    if (!move.costsHp || user.fainted || user.hooks.magicGuard) return;
    this.msg(`${user.name} was damaged by recoil!`);
    this.applyDamage(user, Math.max(1, Math.round(user.maxHp * move.costsHp)), { indirect: true });
  },
  /** Picks the move a move-calling move (Metronome, Sleep Talk, Copycat, Mirror Move, Assist) uses, or null if there is none. */
  calledMove(user: BattleCreature, move: MoveDef, a: Extract<Action, { kind: "move" }>): MoveDef | null {
    const cm = move.callsMove!;
    let pool: Id[] = [];
    if (cm.from === "any") pool = [...this.data.moves.keys()].sort();
    else if (cm.from === "ownMoves") pool = user.status === "slp" ? user.ref.moves.map((m) => m.id) : [];
    else if (cm.from === "party") pool = this.sides[user.side].party.filter((p) => p !== user).flatMap((p) => p.ref.moves.map((m) => m.id));
    else if (cm.from === "lastUsed") pool = this.lastMoveUsedId ? [this.lastMoveUsedId] : [];
    else if (cm.from === "targetChosen") {
      const t = a.target ? this.sides[a.target.side].active[a.target.slot] : this.foeSide(user).active.find((f) => f && !f.fainted);
      const ta = t ? this.chosen.get(t) : undefined;
      const tm = t && !t.fainted && !t.movedThisTurn && ta?.kind === "move" ? this.moveFor(t, ta) : undefined;
      pool = tm && tm.category !== "status" ? [tm.id] : [];
    } else {
      const t = a.target ? this.sides[a.target.side].active[a.target.slot] : this.foeSide(user).active.find((f) => f && !f.fainted);
      pool = t && !t.fainted && t.lastMoveId ? [t.lastMoveId] : [];
    }
    const list = pool.filter((id) => this.data.moves.has(id)).map((id) => this.data.getMove(id)).filter((m) => m.id !== this.fallbackMove.id
      && !m.callsMove && !m.charge && !m.rampage && !m.recharge
      && (!cm.requireFlag || m.flags.includes(cm.requireFlag)) && (!cm.excludeFlag || !m.flags.includes(cm.excludeFlag))
      && (!cm.minPower || m.power >= cm.minPower));
    if (!list.length) return null;
    return list.length === 1 ? list[0] : list[randInt(this.rng, 0, list.length - 1)];
  },
  useMoveInner(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    this.selfSwitch = null;
    this.syncWeatherTypes();
    const ext = this.externalMove?.user === user ? this.externalMove.move : null;
    this.externalMove = null;
    let move = ext ? this.fieldMove(ext) : this.moveFor(user, a);
    if (!move.onHitEffects?.some((e) => (e.type === "volatile" && this.isGuard(e.volatile)) || (e.type === "swapPositions" && e.stall))) user.protectStreak = 0;
    const continuing = user.locked?.moveId === move.id;
    if (user.locked && !continuing) user.locked = null;
    const resting = !!user.carriedBy || !!user.commanding || user.volatiles.has("recharge");
    if (!this.canAct(user, move)) {
      this.moveAborted = !resting;
      if (user.locked?.kind === "rampage" && !this.lockRunsOn(user)) {
        // stopped on what would have been its last turn, a rampage still ends in confusion, at the end of the turn
        if (move.rampage && !move.rampageNoConfusion && user.locked.turns <= 1) user.rampageOver = true;
        user.locked = null;
      } else if (user.locked?.kind !== "rampage") user.locked = null;
      this.freeCarried(user, true);
      return;
    }
    if (user.hooks.truant) user.truantLoaf = true;

    // onBeforeMove: stance changes and automatic mega evolution
    const bm = user.hooks.onBeforeMove;
    if (bm?.autoMega) this.megaEvolve(user);
    if (bm?.stance) {
      const { offensiveForm, defensiveForm, defensiveFlag, defensiveMoves } = bm.stance;
      const goDefensive = move.category === "status" && (!defensiveFlag || move.flags.includes(defensiveFlag)) && (!defensiveMoves || defensiveMoves.includes(move.id));
      const wantKey = move.category !== "status" ? offensiveForm : goDefensive ? defensiveForm : null;
      const want = wantKey ? user.resolveForm(wantKey) : null;
      if (!user.megaEvolved && !user.transformed && want && want !== user.formId) {
        user.changeForm(want, false);
        this.msg(`${user.name} changed to ${user.species.name}!`);
        const sw = move.category !== "status" ? bm.stance.toOffensiveStats : bm.stance.toDefensiveStats;
        if (sw) this.boost(user, sw);
      }
    }

    if (move.failsIfHit && user.hitBy.size) { this.msg(move.failsIfHit.message.replace(/\{name\}/g, user.name)); this.moveAborted = true; return; }
    const slot = ext ? undefined : user.ref.moves[a.moveIndex];
    // the second turn of a two-turn move and the later turns of a rampage use no PP
    if (move.id !== this.fallbackMove.id && slot && !continuing) slot.pp = Math.max(0, slot.pp - 1);
    user.consecutiveUses = user.lastMoveId === move.id ? user.consecutiveUses + 1 : 0;
    user.lastMoveId = move.id;
    user.movesUsed.add(move.id);
    if (move.needsSprung && !user.sprung) { this.fail(move.needsSprung.message.replace(/\{name\}/g, user.name)); return; }
    let whileAsleep = !!move.asleepOnly;
    if (move.callsMove) {
      whileAsleep ||= !!move.callsMove.whileAsleep;
      const moveCaller = move;
      const called = this.calledMove(user, move, a);
      this.msg(`${user.name} used ${move.name}!`);
      if (!called) { this.fail(); this.lastMoveUsedId = move.id; return; }
      if (move.callsMove.message) this.msg(move.callsMove.message.replace(/\{name\}/g, user.name).replace(/\{move\}/g, called.name));
      if (move.callsMove.selfStats) this.boost(user, move.callsMove.selfStats);
      move = called.naturePower ? this.naturePowerMove(called) : this.fieldMove(called);
      if (move.callsMove === undefined && moveCaller.callsMove!.powerMultiplier) this.calledBoost = moveCaller.callsMove!.powerMultiplier;
      if (moveCaller.callsMove!.from !== "targetChosen") a = { ...a, target: undefined };
    }
    this.lastMoveUsedId = move.id;
    const streakBefore = user.moveStreak?.id === move.id ? user.moveStreak.n : 0;
    if (user.moveStreak && user.moveStreak.id !== move.id) user.moveStreak = null;
    if (this.heldOf(user)?.lockMove && !user.lockedMove && move.id !== this.fallbackMove.id) user.lockedMove = slot?.id ?? move.id;
    if (move.locksUser && slot) user.moveLock = slot.id;

    // Z-crystal: single-use power-up, consumes the crystal
    let zPower: number | null = null;
    if (a.z && this.canZ(user, move)) {
      const z = this.data.items.get(user.item!)!.zCrystal!;
      zPower = z.powerTable.find(([max]) => move.power <= max)?.[1] ?? z.powerTable[z.powerTable.length - 1][1];
      this.ownSide(user).zUsed = true;
      this.msg(`${user.name} unleashed its full power with the ${this.data.getItem(user.item!).name}!`);
      user.item = null;
      user.ref.item = null;
    }
    if (move.charge && !continuing && !zPower) {
      const ch = move.charge, ct = move.carriesTarget;
      // a field that makes the move fail stops it before it charges (Dig on a water surface)
      for (const p of this.fieldParts()) {
        const fm = (p.mods.failMoves ?? []).find((f) => this.fieldFilterOk(f, user, undefined, move, move.type));
        if (fm) { this.msg(`${user.name} used ${move.name}!`); this.msg((fm.message ?? "But it failed!").replaceAll("{name}", user.name).replaceAll("{field}", p.field.name)); return; }
      }
      let carried: BattleCreature | undefined;
      if (ct) {
        carried = this.resolveTargets(user, move, a.target)[0];
        if (!carried || carried.fainted || carried.side === user.side || this.hasVolatileWith(carried, (d) => !!d.substitute)
          || (ct.weightLimit !== undefined && this.weightOf(carried) >= ct.weightLimit) || carried.locked?.kind === "charge" || carried.carriedBy) {
          this.msg(`${user.name} used ${move.name}!`);
          this.fail();
          return;
        }
        if (this.protectedFrom(user, carried, move)) return;
      }
      this.takeGulpCatch(user, move);
      this.msg(ch.message.replaceAll("{name}", user.name).replaceAll("{target}", carried?.name ?? ""));
      if (ch.selfDamagePercent && !user.hooks.magicGuard) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * ch.selfDamagePercent)), { indirect: true });
      if (ch.targetDamagePercent && carried && !carried.fainted && !carried.hooks.magicGuard) this.applyDamage(carried, Math.max(1, Math.floor(carried.maxHp * ch.targetDamagePercent)), { indirect: true });
      if (user.fainted) { if (carried) this.freeCarried(user, false); return; }
      if (ch.selfStats) this.boost(user, ch.selfStats);
      const inWeather = !!ch.skip || (!!this.activeWeather && !!ch.skipInWeather?.includes(this.activeWeather.id));
      if (!inWeather && this.heldOf(user)?.skipCharge) {
        this.msg(`${user.name} became fully charged due to its ${this.data.getItem(user.item!).name}!`);
        user.item = null;
      } else if (!inWeather) {
        user.locked = { moveId: move.id, kind: "charge", turns: 1, target: a.target, invulnerable: ch.invulnerable };
        if (carried) { carried.carriedBy = user; carried.carriedMove = move.id; }
        return;
      }
    }
    if (continuing && user.locked?.kind === "charge") { user.locked = null; this.freeCarried(user, false); }
    if (move.storesDamage) {
      const sd = move.storesDamage;
      if (!continuing || !user.stored) {
        user.stored = { damage: 0, from: null };
        user.locked = { moveId: move.id, kind: "store", turns: sd.turns, target: a.target };
        this.msg(`${user.name} is storing energy!`);
        return;
      }
      if (user.locked && --user.locked.turns > 0) { this.msg(`${user.name} is storing energy!`); return; }
      user.locked = null;
      const st = user.stored;
      user.stored = null;
      this.msg(`${user.name} unleashed its energy!`);
      const t = st.from;
      if (!st.damage || !t || t.fainted || !t.isActive) { this.fail(); return; }
      this.applyDamage(t, st.damage * sd.multiplier, { source: user, category: move.category === "status" ? "physical" : move.category });
      return;
    }
    this.cycleUsed = false;
    const cbFrom = this.comboWaiting.get(user);
    this.comboWaiting.delete(user);
    const cbPart = cbFrom ? this.data.moves.get(cbFrom)?.combo?.partners[move.id] : undefined;
    if (cbPart) this.activeCombo = { user, ...cbPart };
    else if (move.combo && this.turnQueue) {
      const q = this.turnQueue;
      for (let i = this.turnPos + 1; i < q.length; i++) {
        const e = q[i];
        if (e.c.side !== user.side || e.c === user || e.c.fainted || e.a.kind !== "move") continue;
        const m2 = this.moveFor(e.c, e.a);
        if (m2.id === move.id || !move.combo.partners[m2.id]) continue;
        this.actNext(e);
        this.comboWaiting.set(e.c, move.id);
        this.msg(move.combo.waitMessage.replaceAll("{name}", user.name).replaceAll("{ally}", e.c.name));
        return;
      }
    }
    if (move.randomType && this.data.typechart.types.length) this.rolledMoveType = { id: move.id, type: this.data.typechart.types[randInt(this.rng, 0, this.data.typechart.types.length - 1)] };
    const resolved = this.resolveMoveType(user, move);
    const { type, ignoreTypeChart } = resolved;
    let powerMult = resolved.powerMult;
    if (this.teraBlastActive(user, move)) move = this.teraBlastFor(user, move);
    if (move.categoryByAttack && this.attacksPhysically(user)) move = { ...move, category: "physical" };
    // a damaging move that changes the field hits 1.3x harder
    const transition = this.fieldTransition(user, move, type);
    if (transition && transition.to !== undefined && move.category !== "status") powerMult *= 1.3;
    this.abilityIgnorer = move.ignoresAbility || (move.category === "status" && user.hooks.statusMovesIgnoreAbilities) ? user : null;
    let targets = this.resolveTargets(user, move, a.target, type);
    const drewIn = this.drewIn;
    // Counter-style moves strike whoever last hurt the user this turn
    const struckBy = this.counterRecord(user, move), counterTarget = struckBy && this.sides[struckBy.side].active[struckBy.slot];
    if (counterTarget && !counterTarget.fainted) targets = [this.redirect(user, move, type, counterTarget)];
    if (!continuing && slot && move.id !== this.fallbackMove.id)
      for (const t of targets) if (t.side !== user.side && !t.fainted && t.hooks.pressure) slot.pp = Math.max(0, slot.pp - (typeof t.hooks.pressure === "number" ? t.hooks.pressure - 1 : 1));
    // an ability on the field stops the whole move before it is made
    const damp = move.explodes ? this.allActive().find((o) => this.defHooks(user, o).preventsSelfKO) : undefined;
    const stopper = damp ?? this.priorityWard(user, move, targets);
    if (stopper) { this.fail(`[${this.abilityName(stopper)}] ${user.name} cannot use ${move.name}!`); return; }

    this.usingMove = { user, move, type };
    const called = slot && slot.id !== move.id ? this.data.getMove(slot.id) : null;
    if (called?.naturePower) { this.msg(`${user.name} used ${called.name}!`); this.msg(`${called.name} turned into ${move.name}!`); }
    this.msg(`${user.name} used ${zPower ? "Z-" : ""}${move.name}!`);
    this.usingMove = null;
    if (drewIn) this.msg(`${drewIn.name} drew in the attack!`);
    if (this.activeCombo?.user === user && move.combo) this.msg(move.combo.comboMessage);
    this.precedingMove = this.lastAnnounced;
    this.lastAnnounced = { id: move.id, turn: this.turn };
    this.chanceBoost = 1;
    if (move.powerChance && chance(this.rng, move.powerChance.chance / 100)) {
      this.chanceBoost = move.powerChance.multiplier;
      this.msg(move.powerChance.message.replaceAll("{name}", user.name));
    }
    const wb = this.rawWeatherDef?.blocksMoveTypes;
    if (wb && move.category !== "status" && wb.types.includes(type)) { this.fail(wb.message); return; }
    if (move.flags.includes("snatch") && !this.snatching) {
      const thief = this.allActive().find((o) => o !== user && !o.fainted && this.hasVolatileWith(o, (d) => !!d.snatches));
      if (thief) {
        for (const [v] of [...thief.volatiles]) if (this.data.volatiles.get(v)?.snatches) { thief.volatiles.delete(v); thief.volatileSource.delete(v); }
        this.msg(`${thief.name} snatched ${user.name}'s move!`);
        this.snatching = true;
        this.externalMove = { user: thief, move: this.data.getMove(move.id) };
        try { this.useMove(thief, { kind: "move", slot: this.sides[thief.side].active.indexOf(thief), moveIndex: -1 }); }
        finally { this.snatching = false; this.externalMove = null; }
        return;
      }
    }
    if (move.chainsWithAllies && this.turnQueue) {
      const pulled = this.turnQueue.slice(this.turnPos + 1).filter((e) => e.c.side === user.side && e.c !== user && !e.c.fainted && e.a.kind === "move" && this.moveFor(e.c, e.a).id === move.id);
      for (const e of pulled) { this.actNext(e); this.chained.add(e.c); }
    }
    for (const [v] of user.volatiles) {
      const bu = this.data.volatiles.get(v)?.blowsUpOnType;
      if (!bu || bu.type !== type) continue;
      this.fail((bu.message ?? "{name} exploded!").replaceAll("{name}", user.name));
      if (!user.hooks.magicGuard) this.applyDamage(user, Math.max(1, Math.round(user.maxHp * bu.damagePercent)), { indirect: true });
      return;
    }
    for (const p of this.fieldParts()) {
      const fm = (p.mods.failMoves ?? []).find((f) => this.fieldFilterOk(f, user, undefined, move, type));
      if (fm) { this.fail((fm.message ?? "But it failed!").replaceAll("{name}", user.name).replaceAll("{field}", p.field.name)); return; }
    }
    for (const p of this.fieldParts()) {
      const om = p.mods.moveOverrides?.[move.id]?.message;
      if (om) this.msg(om.replaceAll("{name}", user.name).replaceAll("{field}", p.field.name));
    }
    this.fieldTrigger = { user, move, type, transition };
    // from Gen 5 the user faints the moment the move is used; the hits still use its stats
    if (move.userFaints === "always") this.faintSelf(user);
    if (targets.length === 0 && move.category !== "status") { this.fail("But there was no target..."); this.payHp(user, move); return; }
    if (this.wontWork(user, move, type, targets)) { this.fail(); return; }
    // Protean: only the user's own move, once it is really being made
    if (user.hooks.protean && !user.proteanUsed && !user.terastallized && !this.snatching && !move.delayed && type !== "???" && !(user.types.length === 1 && user.types[0] === type)) {
      user.setTypes([type]);
      user.proteanUsed = true;
      this.msg(`[${this.abilityName(user)}] ${user.name} transformed into the ${type} type!`);
    }
    if (move.categoryByBetterStat && targets[0] && move.category !== "status") {
      const t = targets[0], base = Math.floor((2 * user.ref.level) / 5 + 2) * move.power;
      const phys = Math.floor(Math.floor(base * this.stat(user, "atk")) / this.stat(t, "def"));
      const spec = Math.floor(Math.floor(base * this.stat(user, "spa")) / this.stat(t, "spd"));
      this.categoryShift = { user, moveId: move.id, category: phys > spec || (phys === spec && randInt(this.rng, 0, 1) === 0) ? "physical" : "special" };
    }
    if (move.category === "status") { this.fieldTrigger.used = true; this.applyStatusMove(user, move, targets, type); return; }
    if (move.delayed && !zPower) {
      const t = targets[0], slot = this.sides[t.side].active.indexOf(t);
      if (this.futureAttacks.some((f) => f.side === t.side && f.slot === slot)) { this.fail(); return; }
      this.futureAttacks.push({ side: t.side, slot, user, moveId: move.id, type, turns: move.delayed.turns });
      this.msg(move.delayed.message.replace(/\{name\}/g, user.name));
      return;
    }

    if (move.fieldStreakPower) {
      const st = this.moveTurnStreaks.get(move.id);
      const n = !st || st.turn < this.turn - 1 ? 1 : st.turn === this.turn - 1 ? Math.min(move.fieldStreakPower.maxMultiplier, st.n + 1) : st.n;
      this.moveTurnStreaks.set(move.id, { turn: this.turn, n });
    }
    if (move.fixedDamage?.kind === "levelRandom") this.levelRoll = randInt(this.rng, move.fixedDamage.min ?? 50, move.fixedDamage.max ?? 150);
    if (move.randomPower?.length) {
      let r = Math.floor(this.rng.next() * move.randomPower.reduce((n, o) => n + o.weight, 0));
      for (const o of move.randomPower) { if (r < o.weight) { this.rolledPower = o; break; } r -= o.weight; }
    }
    this.rollFieldPower(user, move, type);
    // volatiles that power up the next move (Charge, Helping Hand); Charge is used up by the move
    for (const [v] of [...user.volatiles]) {
      const pb = this.data.volatiles.get(v)?.powerBoost;
      if (!pb || (pb.types && !pb.types.includes(type))) continue;
      (this.volatileBoosts ??= { user, moveId: move.id, multipliers: [] }).multipliers.push(pb.multiplier);
      if (pb.consumedOnUse) { user.volatiles.delete(v); user.volatileSource.delete(v); }
    }
    const spread = this.format === "doubles" && targets.length > 1;
    if (spread) this.queueStageEvent("spread");
    this.protectStopped = false;
    this.rolledSubType = null;
    for (const p of this.fieldParts()) for (const st of p.mods.subTypes ?? [])
      if (st.type === "random" && st.randomFrom?.length && this.fieldFilterOk(st, user, undefined, move, type))
        this.rolledSubType = st.randomFrom[randInt(this.rng, 0, st.randomFrom.length - 1)];

    const u: MoveUse = { user, move, type, powerMult, ignoreTypeChart, zPower, spread, whileAsleep, dealt: 0, subDealt: 0, landed: false, ko: false, fieldSaid: false, paid: false, once: new Set(), struck: [] };
    this.strike(u, targets);
    if (!u.paid) this.payHp(user, move);
    // Doubles splash: single-target hits also strike the target's ally at reduced power
    const splash = user.hooks.onModifyDamage?.doublesSplash;
    if (splash && this.format === "doubles" && (move.target === "normal" || move.target === "any")) {
      const partner = this.ownSide(targets[0]).active.find((x) => x && x !== targets[0] && !x.fainted && x !== user);
      if (partner) { this.msg(`The blast splashed onto ${partner.name}!`); this.strike(u, [partner], splash.powerMultiplier, true); }
    }
    this.moveLanded = u.landed;
    if (u.landed) this.fieldTrigger.used = true;
    if (move.consecutivePower) user.moveStreak = u.landed ? { id: move.id, n: streakBefore + 1 } : null;
    if (move.stockpilePower) this.releaseStockpile(user);
    if ((move.flingsItem || move.naturalGift) && user.item) { user.lastConsumed = user.item; user.itemUsedTurn = this.turn; user.item = null; }
    if (u.landed) this.afterLanding(u);
    // a miss, an immunity or a Protect: the user crashes down
    else if (move.crashOnMiss && !user.fainted && !move.crashExemptAbilities?.includes(user.ability) && !(move.crashSparedByProtect && this.protectStopped)) {
      this.msg(move.crashMessage ? move.crashMessage.replaceAll("{name}", user.name) : `${user.name} kept going and crashed!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * move.crashOnMiss * (move.crashMultiplierFor?.[user.ability] ?? 1))), { indirect: true });
    }
    this.countLockedMove(user, move, a, continuing, u.landed);
  },
  /** Conditions of the move itself that aren't met, so it fails before it gets to anyone (Fake Out, Sucker Punch, Counter...). */
  wontWork(user: BattleCreature, move: MoveDef, type: string, targets: BattleCreature[]): boolean {
    if (move.firstTurnOnly && user.moveActions > 1) return true;
    if (move.failsIfUserHas?.some((v) => user.volatiles.has(v))) return true;
    if (move.fixedDamage?.kind === "counter" && !this.counterRecord(user, move)) return true;
    const others = user.ref.moves.filter((x) => x.id !== move.id);
    if (move.needsOtherMovesUsed && (!others.length || others.some((x) => !user.movesUsed.has(x.id)))) return true;
    if ((move.needsBerryEaten && !user.ateBerry) || (move.needsStockpile && !user.stockpile) || (move.needsBerry && !(this.heldOf(user)?.berry && this.canEatBerry(user)))) return true;
    if (move.usesUpType && !user.types.includes(type)) return true;
    if (move.needsTargetItem && !targets[0]?.item) return true;
    if (move.asleepOnly && !this.asleep(user)) return true;
    if (move.needsTerrain && !this.terrain && !this.overlay) return true;
    if (move.usableBy && !move.usableBy.some((id) => id === user.species.id || id === user.species.baseSpecies || (user.species.baseDexId != null && id === String(user.species.baseDexId)))) return true;
    if (move.needsBench && !this.benchFor(user.side).length) return true;
    if ((move.flingsItem && !(this.usableItem(user)?.fling && this.itemRemovable(user))) || (move.naturalGift && !this.usableItem(user)?.naturalGift)) return true;
    if (move.needsTargetPriority || move.needsTargetAttacking) {
      const t = targets[0], ta = t ? this.chosen.get(t) : undefined;
      if (!t || t.movedThisTurn || ta?.kind !== "move") return true;
      const tm = this.moveFor(t, ta);
      if (tm.category === "status" || (move.needsTargetPriority && tm.priority + this.priorityBonus(t, tm) <= 0)) return true;
    }
    return false;
  },
  /** The target is behind Protect (or similar) and this move is stopped by it. */
  protectedFrom(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target === user || move.breaksProtect || !move.flags.includes("protect")) return false;
    if (user.side !== target.side) for (const [id] of this.sides[target.side].conditions) {
      const g = this.data.sideConditions.get(id)?.guards;
      if (!g) continue;
      if ((g.priority && move.priority > 0) || (g.spread && (move.target === "allAdjacentFoes" || move.target === "allAdjacent")) || (g.status && move.category === "status") || (g.damaging && move.category !== "status")) {
        this.msg(`${this.data.sideConditions.get(id)!.name} protected ${target.name}!`);
        return true;
      }
    }
    if (user.hooks.contactIgnoresProtect && move.flags.includes("contact")) return false;
    for (const [v] of target.volatiles) {
      const p = this.data.volatiles.get(v)?.protect;
      if (!p || (p.damagingOnly && move.category === "status")) continue;
      this.protectStopped = true;
      if (move.piercesProtect && move.category !== "status") {
        this.protectStopped = false;
        this.msg(`${target.name} couldn't fully protect itself and got hurt!`);
        this.pierceScale = move.piercesProtect;
        return false;
      }
      this.msg(`${target.name} protected itself!`);
      const k = p.contact;
      if (k && this.makesContact(user, move) && !user.fainted) {
        if (k.damagePercent) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * k.damagePercent)), { indirect: true });
        if (k.status && !user.fainted && !user.status && !this.statusImmune(user, k.status, target)) this.inflictStatus(user, k.status, target);
        if (k.stats && !user.fainted) this.boost(user, k.stats, target);
      }
      return true;
    }
    return false;
  },
  /** A substitute takes this move instead of the target (sound moves and bypasssub moves go through). */
  subBlocks(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    return target !== user && target.substituteHp > 0 && !move.flags.includes("sound") && !move.flags.includes("bypasssub") && !user.hooks.infiltrator;
  },
  hitSubstitute(target: BattleCreature, damage: number): number {
    const dealt = Math.min(target.substituteHp, Math.max(0, Math.floor(damage)));
    target.substituteHp -= dealt;
    this.msg(`The substitute took damage for ${target.name}!`);
    if (target.substituteHp <= 0) {
      for (const [v] of [...target.volatiles]) if (this.data.volatiles.get(v)?.substitute) { target.volatiles.delete(v); target.volatileSource.delete(v); }
      target.substituteHp = 0;
      this.msg(`${target.name}'s substitute faded!`);
    }
    return dealt;
  },
  /** Ability-based immunity by move flag or type. Logs, applies any boost, and returns true if blocked. */
  abilityImmune(target: BattleCreature, move: MoveDef, moveType: string, user?: BattleCreature): boolean {
    const im = this.defHooks(user, target).onImmunity;
    if (!im) return false;
    const blocked = (im.flags ?? []).some((f) => move.flags.includes(f)) || this.typeImmune(im, target, move, moveType)
      || (!!im.statusMoves && move.category === "status" && !!user && user !== target)
      || (!!im.onlySuperEffective && move.category !== "status" && moveType !== "???" && this.effectiveness(moveType, target, user, move) <= 1)
      || (!!im.allyMoves && move.category !== "status" && !!user && user !== target && user.side === target.side);
    if (!blocked) return false;
    this.msg(`[${this.data.abilities.get(target.ability)?.name}] It doesn't affect ${target.name}...`);
    if (im.airborne) this.failSaid = true;
    if (im.stats) this.boost(target, im.stats);
    return true;
  },
  /**
   * Whether a move can affect the target at all (boss, ability, flag and status-move type
   * immunities). No messages and no side effects: the AI uses it to avoid wasted moves.
   * Damaging moves' type immunity comes from computeDamage's `eff` instead.
   */
  wouldAffect(user: BattleCreature, target: BattleCreature, move: MoveDef, moveType: string): boolean {
    if (target.boss?.immunities?.moves?.includes(move.id)) return false;
    const im = this.defHooks(user, target).onImmunity;
    if (im && ((im.flags ?? []).some((f) => move.flags.includes(f)) || this.typeImmune(im, target, move, moveType))) return false;
    if (im?.statusMoves && move.category === "status" && user !== target) return false;
    if (im?.onlySuperEffective && move.category !== "status" && moveType !== "???" && this.effectiveness(moveType, target, user, move) <= 1) return false;
    if (im?.allyMoves && move.category !== "status" && user !== target && user.side === target.side) return false;
    const fi = this.data.typechart.flagImmunities;
    if (fi && move.flags.some((f) => fi[f]?.some((t) => target.types.includes(t)))) return false;
    if (move.category === "status" && move.flags.includes("checkImmunity") && this.effectiveness(moveType, target, user) === 0) return false;
    return true;
  },
  /** An ability's type immunity. One that comes from floating (Levitate) is lost while grounded and pierced by hitsAirborne moves. */
  typeImmune(im: NonNullable<AbilityHooks["onImmunity"]>, target: BattleCreature, move: MoveDef, moveType: string): boolean {
    return (im.types ?? []).includes(moveType) && !(im.airborne && (move.hitsAirborne || this.forcedGrounded(target)));
  },
  /** Asleep, or counted as asleep because of its ability (Comatose). */
  asleep(c: BattleCreature): boolean { return c.status === "slp" || !!c.hooks.countsAsleep; },
  /** The move only affects creatures in a certain state, and the target isn't in it (Dream Eater, Captivate). */
  needsUnmet(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    const ok = (!move.needsTargetAsleep || this.asleep(target)) && (!move.needsOppositeGender || this.effectConditionMet("oppositeGender", user, target));
    if (!ok) this.fail(`It doesn't affect ${target.name}...`);
    return !ok;
  },
  /** Type immunity to a move flag (typechart flagImmunities, e.g. powder vs Grass). */
  flagImmune(target: BattleCreature, move: MoveDef): boolean {
    const fi = this.data.typechart.flagImmunities, hi = this.heldOf(target)?.flagImmunities;
    const cfi = this.fieldParts().flatMap((p) => p.mods.conditionalFlagImmunities ?? [])
      .filter((r) => (r.ifRaised && target.boosts[r.ifRaised] > 0) || (r.ifSubstitute && target.substituteHp > 0));
    if (!move.flags.some((f) => fi?.[f]?.some((t) => target.types.includes(t)) || hi?.includes(f) || cfi.some((r) => r.flags.includes(f)))) return false;
    this.fail(`It doesn't affect ${target.name}...`);
    return true;
  },
  /** Status moves ignore type immunities unless flagged "checkImmunity" (a paralysis move against a type immune to its type). */
  statusMoveTypeImmune(user: BattleCreature, target: BattleCreature, move: MoveDef, moveType: string): boolean {
    if (!move.flags.includes("checkImmunity") || this.effectiveness(moveType, target, user) !== 0) return false;
    this.fail(`It doesn't affect ${target.name}...`);
    return true;
  },
  applyStatusMove(user: BattleCreature, move: MoveDef, targets: BattleCreature[], moveType = move.type, bounced = false) {
    const aimed = ["normal", "any", "allAdjacentFoes", "allAdjacent", "ally"].includes(move.target);
    const keep = (ok: (t: BattleCreature) => boolean) => { targets = targets.filter(ok); };
    if (aimed && !targets.length) { this.fail(); return; }
    const reflects = (t: BattleCreature) => !bounced && t !== user && t.side !== user.side && !t.fainted && move.flags.includes("reflectable") && (!!this.defHooks(user, t).reflectsStatusMoves || this.hasVolatileWith(t, (d) => !!d.reflectsStatusMoves));
    const bounce = (t: BattleCreature) => {
      // Magic Bounce names the ability; Magic Coat (a volatile) does not
      this.msg(`${this.hasVolatileWith(t, (d) => !!d.reflectsStatusMoves) ? "" : `[${this.abilityName(t)}] `}${t.name} bounced the ${move.name} back!`);
      this.bounceBoost(t);
      // now the holder uses it, aimed at whoever used it first; how that goes is not the first user's failure
      const said = this.failSaid;
      this.applyStatusMove(t, move, this.resolveTargets(t, move, { side: user.side, slot: this.sides[user.side].active.indexOf(user) }, moveType), moveType, true);
      this.failSaid = said;
    };
    if (move.target === "foeSide") {
      const mirror = this.foeSide(user).active.find((f): f is BattleCreature => !!f && reflects(f));
      if (mirror) { bounce(mirror); return; }
    }
    if (aimed) {
      const miss = (t: BattleCreature) => { this.fail(`${user.name}'s move missed ${t.name}!`); return false; };
      keep((t) => !this.invulnerableTo(user, t, move) || miss(t));
      keep((t) => t === user || (!this.bossImmune(t, move) && !this.priorityBlocked(user, t, move) && !this.protectedFrom(user, t, move)));
      keep((t) => { if (!reflects(t)) return true; bounce(t); return false; });
      keep((t) => t === user || (!this.abilityImmune(t, move, moveType, user) && !this.statusMoveTypeImmune(user, t, move, moveType) && !this.flagImmune(t, move)
        && !this.needsUnmet(user, t, move) && !this.boostBlocked(user, t, move, moveType)));
      const n = targets.length;
      keep((t) => t === user || this.accuracyCheck(user, t, move.accuracy, move) || miss(t));
      if (targets.length < n) this.missItem(user);
      keep((t) => { if (!this.subBlocks(user, t, move)) return true; this.fail(); return false; });
      if (!targets.length) return;
    }
    if (!bounced) this.moveReached = true;
    this.applyEffects(user, move, targets, new Set(), 0);
    if (move.userFaints === "ifHit" && !bounced) this.faintSelf(user);
    if (!aimed || targets.some((t) => t !== user)) this.afterMoveItem(user, move);
  },
});
