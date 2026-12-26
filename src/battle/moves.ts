/** Using a move: which can be chosen, whether the user can act, its targets, everything up to the hits, and status moves. */
import { chance, randInt } from "../core/rng";
import type { MajorStatus, AbilityHooks, Id, MoveDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { Battle } from "./battle";
import type { Action, FieldTrigger, MoveUse, SideId, SlotRef } from "./types";
import { part } from "./util";

export const moves = part({
  /** The priority a move being used counts as having: a called one goes by the move that called it. */
  priorityOf(user: BattleCreature, move: MoveDef): number {
    const m = this.calledBy?.user === user ? this.calledBy.move : move;
    return m.priority + this.priorityBonus(user, m);
  },
  /** The creature whose ability stops a move with raised priority outright: one aimed at its side (Queenly Majesty). */
  priorityWard(user: BattleCreature, move: MoveDef, targets: BattleCreature[]): BattleCreature | undefined {
    if (this.priorityOf(user, move) <= 0) return undefined;
    if (!move.stoppedByWards && (move.target === "all" || !targets.some((t) => t.side !== user.side))) return undefined;
    return this.foeSide(user).active.find((f): f is BattleCreature => !!f && !f.fainted && !!this.defHooks(user, f).blocksPriority);
  },
  /** The terrain or field shields the target from moves with raised priority (Psychic Terrain). */
  priorityBlocked(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target.side === user.side || this.priorityOf(user, move) <= 0) return false;
    const terrain = this.terrain && this.data.terrains.get(this.terrain.id);
    if (terrain && terrain.blockPriority && this.isGrounded(target) && !this.hiddenIn(target) && !user.hooks.priorityIgnoresTerrain) {
      this.fail(`${target.name} is protected by the ${terrain.name}!`);
      return true;
    }
    for (const p of this.fieldParts()) {
      const ps = p.mods.priorityShield;
      if (!ps || !this.creatureOk(target, ps)) continue;
      this.fail((ps.message ?? "{name} is protected by the {field}!").replaceAll("{name}", target.name).replaceAll("{field}", p.field.name));
      return true;
    }
    return false;
  },
  /** A foe of a type that shrugs off moves whose priority an ability raised (Prankster against Dark). */
  boostBlocked(user: BattleCreature, target: BattleCreature, move: MoveDef, type: string): boolean {
    if (target.side === user.side) return false;
    const caller = this.calledBy?.user === user ? this.calledBy.move : undefined;
    for (const p of user.hooks.priority ?? []) {
      if (!p.blockedByTypes?.some((t) => target.types.includes(t)) || !this.condOk(user, p) || !this.moveMatches(p, caller ?? move, caller?.type ?? type)) continue;
      this.fail(`It doesn't affect ${target.name}...`);
      return true;
    }
    return false;
  },
  validMoves(c: BattleCreature): number[] {
    return c.ref.moves.map((_, i) => i).filter((i) => this.canUseMove(c, i).ok);
  },
  /** What stops this move for c by one of its flags: a volatile on c (Throat Chop, Heal Block) or a condition of the whole field (Gravity). */
  flagDisabledBy(c: BattleCreature, mv: MoveDef): string | undefined {
    for (const [v] of c.volatiles) {
      const d = this.data.volatiles.get(v);
      if (d?.disablesFlags?.some((f) => mv.flags.includes(f))) return d.name;
    }
    for (const id of this.activePseudo()) {
      const d = this.data.pseudo.get(id);
      if (d?.disabledFlags?.some((f) => mv.flags.includes(f))) return d.name;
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
    if (c.volatiles.has("taunt") && this.passive(mv)) return { ok: false, reason: "taunted" };
    const stopped = this.flagDisabledBy(c, mv);
    if (stopped) return { ok: false, reason: `prevented by ${stopped}` };
    if (c.volatiles.has("torment") && c.lastMoveId === mv.id) return { ok: false, reason: "tormented" };
    if (c.disabledMove === mv.id) return { ok: false, reason: "disabled" };
    if (this.imprisoned(c, mv.id)) return { ok: false, reason: "imprisoned" };
    if (mv.flags.includes("cantusetwice") && c.lastMoveId === mv.id) return { ok: false, reason: "can't be used twice in a row" };
    if (mv.needsBerryEaten && !c.ateBerry && !c.hooks.usableWithoutBerry?.includes(mv.id)) return { ok: false, reason: "no berry eaten yet" };
    if (mv.needsBerry && !(c.item && this.data.items.get(c.item)?.held?.berry)) return { ok: false, reason: "no berry held" };
    if (c.encoreMove && c.encoreMove !== mv.id && c.ref.moves.some((m) => m.id === c.encoreMove && m.pp > 0)) return { ok: false, reason: "encored" };
    const bans = mv.category === "status" ? this.heldOf(c)?.blocksStatusMoves : undefined;
    if (bans && (bans === true || !bans.except.includes(mv.id))) return { ok: false, reason: "its item prevents status moves" };
    if (c.moveLock && c.moveLock !== mv.id && c.ref.moves.some((m) => m.id === c.moveLock && m.pp > 0)) return { ok: false, reason: "locked into its move" };
    // once the locked move is out of PP only Struggle is left
    const lock = this.choiceLock(c, mv);
    if (lock) return { ok: false, reason: `locked in by ${lock === "item" ? "its item" : this.abilityName(c)}` };
    return { ok: true };
  },
  /** What holds a creature to another move than this one: its Choice item or an ability like it. */
  choiceLock(c: BattleCreature, move: MoveDef): "item" | "ability" | null {
    const other = (id: Id | null): boolean => !!id && id !== move.id && c.ref.moves.some((m) => m.id === id);
    if (other(c.lockedMove) && this.heldOf(c)?.lockMove) return "item";
    return other(c.abilityLock) && c.hooks.locksMove ? "ability" : null;
  },
  /**
   * The action a creature really takes this turn, settled as the turn begins: one locked into a two-turn move or a rampage repeats that
   * move whatever was chosen, and one that can't use any of its moves struggles (move index -1).
   */
  lockedAction(side: SideId, a: Action): Action {
    const c = this.sides[side].active[a.slot];
    if (!c || c.fainted) return a;
    if (c.locked) return { kind: "move", slot: a.slot, moveIndex: c.ref.moves.findIndex((m) => m.id === c.locked!.moveId), target: c.locked.target };
    return a.kind === "move" && !this.canUseMove(c, a.moveIndex).ok && !this.validMoves(c).length ? { ...a, moveIndex: -1 } : a;
  },
  /** Lets go of whatever `carrier` holds in the air; say: it was interrupted. */
  freeCarried(carrier: BattleCreature, say: boolean) {
    for (const s of this.sides) for (const c of s.party) if (c.carriedBy === carrier) {
      c.carriedBy = null;
      const ct = this.data.moves.get(c.carriedMove)?.carriesTarget;
      if (say && !c.fainted) this.msg((ct?.freeMessage ?? "{name} was freed!").replaceAll("{name}", c.name));
    }
  },
  /** Where a creature is while it can't be reached ("air", "ground"...): by its own two-turn move, or by that of whoever is holding it. */
  hiddenIn(c: BattleCreature): string | undefined {
    const by = c.carriedBy ?? c;
    return by.locked?.kind === "charge" ? by.locked.invulnerable : undefined;
  },
  /** The target is out of reach (flying, underground...) and this move can't follow it there. */
  invulnerableTo(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target.commanding && target !== user) return !move.hitsInvulnerable?.includes("commanding");
    if (move.sureHitForTypes?.some((t) => user.types.includes(t))) return false;
    const tag = this.hiddenIn(target);
    if (!tag || target === user || target.carriedBy === user || this.aimedBy(user, target)) return false;
    if (move.hitsInvulnerable?.includes(tag)) return false;
    return !(user.hooks.noGuard || target.hooks.noGuard);
  },
  moveFor(c: BattleCreature, a: Extract<Action, { kind: "move" }>): MoveDef {
    const z = this.zMoveOf(c, a);
    if (z && !z.naturePower) return z;
    const slot = c.ref.moves[a.moveIndex];
    // tied to a move it was only lent (Metronome calling a two-turn move)
    if (!slot) return a.moveIndex < 0 && c.locked ? this.fieldMove(this.data.getMove(c.locked.moveId)) : this.fallbackMove;
    const m = this.data.getMove(slot.id);
    if (!m.naturePower) return this.fieldMove(m);
    const called = this.naturePowerMove(m);
    return (z && called.category !== "status" ? this.asZ(called, called.type) : null) ?? called;
  },
  /** The move as it was picked: one that becomes another as it is used (Nature Power) is still itself for the turn order and for what stops moves. */
  chosenMove(c: BattleCreature, a: Extract<Action, { kind: "move" }>): MoveDef {
    const slot = c.ref.moves[a.moveIndex], m = slot && this.data.getMove(slot.id);
    return m?.naturePower ? this.zMoveOf(c, a) ?? this.fieldMove(m) : this.moveFor(c, a);
  },
  /** Powder and the like don't work on this creature (by its type, item or ability). */
  immuneToFlag(c: BattleCreature, flag: string): boolean {
    return !!this.data.typechart.flagImmunities?.[flag]?.some((t) => c.types.includes(t)) || !!this.heldOf(c)?.flagImmunities?.includes(flag)
      || !!c.hooks.onImmunity?.flags?.includes(flag);
  },
  /**
   * Doubles: someone else draws in a move aimed at a single creature. A foe that is the center of attention does (Spotlight before Follow
   * Me), and so does an ability that draws in moves of that type, an ally's too (Lightning Rod). Moves flagged "snipe" ignore it.
   * counter: the move strikes back at somebody, so an ability that keeps to its user's own choice of target has no say.
   */
  redirect(user: BattleCreature, move: MoveDef, moveType: string, target: BattleCreature, counter = false): BattleCreature {
    if (!this.multi || move.flags.includes("snipe") || (user.hooks.ignoresRedirection && !counter) || this.pursued === target) return target;
    const others = this.bySpeed().filter((c) => c !== user && !c.carriedBy);
    const draws = (first: boolean) => others.find((c) => c.side !== user.side && this.hasVolatileWith(c, (d) => !!d.drawsMoves && !!d.drawsMoves.first === first
      && !(d.drawsMoves.unlessImmuneTo && this.immuneToFlag(user, d.drawsMoves.unlessImmuneTo))));
    const to = draws(true) ?? draws(false)
      ?? (move.flags.includes("pledgecombo") ? undefined : others.find((c) => { const r = this.defHooks(user, c).onRedirect; return !!r && (!r.types || r.types.includes(moveType)); }));
    if (!to || to === target) return target;
    this.drewIn = to;
    return to;
  },
  /** A foe still standing, at random if there are two. */
  randomFoe(user: BattleCreature): BattleCreature | undefined {
    const foes = this.foeSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    return foes.length > 1 ? foes[randInt(this.rng, 0, foes.length - 1)] : foes[0];
  },
  /** Who a move for one creature goes for, before anyone draws it in. A foe that has fainted is swapped for another one, an ally isn't. */
  aimFor(user: BattleCreature, move: MoveDef, chosen?: SlotRef): BattleCreature | undefined {
    const t = chosen && move.target !== "randomFoe" ? this.sides[chosen.side].active[chosen.slot] ?? undefined : undefined, own = t?.side === user.side;
    if (move.target === "selfOrAlly") return own && !t!.fainted ? t : user;
    // a delayed attack only needs the position, whoever stands there when it lands
    if (own && move.target !== "foe" && !(move.splitsHits && t!.fainted)) return !move.delayed && (t === user || t!.fainted) ? undefined : t;
    if (t && !own && !t.fainted) return t;
    return this.randomFoe(user) ?? (move.delayed ? this.foeSide(user).active[chosen && !own ? chosen.slot : 0] ?? undefined : undefined);
  },
  /** Everyone a move goes for, in the order it reaches them: the user's side before the foes. */
  resolveTargets(user: BattleCreature, move: MoveDef, chosen?: SlotRef, moveType = move.type): BattleCreature[] {
    this.drewIn = null;
    const foes = this.foeSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    const ally = this.allyOf(user), team = this.ownSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    switch (move.target) {
      case "self": return [user];
      case "ally": return ally ? [ally] : [];
      case "allies": return team;
      case "allAdjacentFoes": return foes;
      case "allAdjacent": return ally ? [ally, ...foes] : foes;
      case "all": return [...team, ...foes];
      case "allySide": case "foeSide": case "field": return [];
      default: {
        const aim = this.aimFor(user, move, chosen);
        if (!aim || move.target === "selfOrAlly") return aim ? [aim] : [];
        const t = this.redirect(user, move, moveType, aim);
        const pal = move.splitsHits && t === aim ? this.sides[t.side].active.find((x) => x && x !== t && x !== user && !x.fainted) : undefined;
        return pal ? [t, pal] : [t];
      }
    }
  },
  /** Whom a Counter-style move strikes back at: whoever last hurt the user this turn, wherever the choice was aimed. Undefined for other moves. */
  counterTargets(user: BattleCreature, move: MoveDef, type: string): BattleCreature[] | undefined {
    const by = this.counterRecord(user, move);
    if (!by) return undefined;
    this.drewIn = null;
    let t: BattleCreature | null | undefined = this.sides[by.side].active[by.slot];
    // one that answers a single category (Counter) goes for that position only; one that answers any hit finds another foe
    if ((!t || t.fainted) && !move.fixedDamage!.category) t = this.randomFoe(user);
    return t && !t.fainted ? [this.redirect(user, move, type, t, true)] : [];
  },
  /** The foes whose Pressure costs this move extra PP: those it was aimed at, or all of them for a move on the whole field. */
  pressuring(user: BattleCreature, move: MoveDef, targets: BattleCreature[]): BattleCreature[] {
    const all = move.target === "field" || move.flags.includes("mustpressure");
    return (all ? this.foeSide(user).active : targets).filter((t): t is BattleCreature => !!t && t.side !== user.side && !t.fainted && !!t.hooks.pressure);
  },
  /** The extra PP a move costs when it is aimed at creatures with Pressure. */
  pressPp(user: BattleCreature, move: MoveDef, slot: { id: Id; pp: number }, targets: BattleCreature[]): void {
    for (const t of this.pressuring(user, move, targets)) this.takePp(slot, typeof t.hooks.pressure === "number" ? t.hooks.pressure - 1 : 1);
  },
  /** Takes up to n PP from a move slot and says how many went. A move that never runs out keeps its own. */
  takePp(slot: { id: Id; pp: number }, n: number): number {
    const took = this.data.moves.get(slot.id)?.unlimited ? 0 : Math.min(n, slot.pp);
    slot.pp -= took;
    return took;
  },
  /** Protean: only for the user's own move, once it is really being made (or charged). */
  proteanShift(user: BattleCreature, move: MoveDef, type: string): void {
    if (user.hooks.typeByMove?.includes(type) && !user.typesSettled && !this.snatching && !(user.types.length === 1 && user.types[0] === type)) {
      user.setTypes([type]);
      this.msg(`[${this.hookName(user, "typeByMove")}] ${user.name} transformed into the ${type} type!`);
      return;
    }
    if (!user.hooks.protean || user.proteanUsed || user.typesSettled || this.snatching || move.delayed || type === "???" || (user.types.length === 1 && user.types[0] === type)) return;
    user.setTypes([type]);
    user.proteanUsed = true;
    this.msg(`[${this.abilityName(user)}] ${user.name} transformed into the ${type} type!`);
  },
  /** Pre-move checks for status conditions and volatiles. Returns false if the creature can't act. */
  canAct(c: BattleCreature, move: MoveDef): boolean {
    // The order is the games': recharge, sleep and freeze, loafing, flinch, Disable, then what stops moves by flag, Taunt, Imprison, confusion,
    // infatuation, paralysis. Torment only limits what can be chosen.
    if (c.carriedBy || c.commanding) { if (c.carriedBy) c.moveActions--; return false; }
    if (c.volatiles.has("recharge")) {
      // being asked to join a dance doesn't spare it its own lost turn
      if (!this.dancing || !this.stillToMove(c)) c.volatiles.delete("recharge");
      c.truantLoaf = false;
      this.msg(`${c.name} must recharge!`);
      return false;
    }
    const freely = !!c.hooks.unhinderedByStatus;
    if (c.status === "slp") {
      const step = c.hooks.earlyBird ? 2 : 1;
      if (c.sleepTurns >= step) { c.sleepTurns -= step; this.msg(`${c.name} is fast asleep.`); if (!move.callsMove?.whileAsleep && !move.asleepOnly && !move.wakesUser && !freely) return false; }
      else { c.status = null; this.msg(`${c.name} woke up!`); }
    }
    // a move that thaws its user does so as it is made, if nothing else gets in the way
    if (c.status === "frz" && !freely && !this.thawsUser(c, move)) {
      if (chance(this.rng, 0.2)) { c.status = null; this.msg(`${c.name} thawed out!`); }
      else { this.msg(`${c.name} is frozen solid!`); return false; }
    }
    if (!this.obeys(c, move)) return false;
    if (this.ownWill !== null) move = this.data.getMove(c.ref.moves[this.ownWill].id);
    if (c.hooks.truant) {
      c.truantLoaf = !c.truantLoaf;
      if (!c.truantLoaf) { this.msg(`${c.name} is loafing around!`); return false; }
    }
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
    if (!move.isZ) {
      if (c.disabledMove === move.id) { this.msg(`${c.name}'s ${move.name} is disabled!`); return false; }
      const v = this.flagDisabledBy(c, move);
      if (v) { this.msg(`${c.name} can't use ${move.name} because of ${v}!`); return false; }
      if (c.volatiles.has("taunt") && this.passive(move)) { this.msg(`${c.name} can't use ${move.name} after the taunt!`); return false; }
      if (this.imprisoned(c, move.id)) { this.msg(`${c.name} can't use its sealed ${move.name}!`); return false; }
    }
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
        this.applyDamage(c, this.selfHitDamage(c, def.selfHit.power, randInt(this.rng, 0, 15)), { selfHit: true });
        return false;
      }
    }
    if (c.volatiles.has("infatuation") && chance(this.rng, 0.5)) { this.msg(`${c.name} is immobilized by love!`); return false; }
    if (c.status === "par" && !freely && chance(this.rng, 0.25)) { this.msg(`${c.name} is paralyzed! It can't move!`); return false; }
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
    this.usedAs = null;
    const callerBefore = this.calledBy;
    this.calledBy = null;
    this.shelled.clear();
    this.moveLanded = null;
    this.moveKoed = false;
    const prevUser = this.currentMoveUser, lock = this.externalMove?.user === user ? null : user.locked, lockLeft = lock?.turns;
    this.currentMoveUser = user;
    this.faintHold++;
    try { this.useMoveInner(user, a); this.settleBoosts(); } finally { this.faintHold--; this.currentMoveUser = prevUser; this.calledBy = callerBefore; this.abilityIgnorer = null; this.powerRoll = null; this.gemBoost = null; this.volatileBoosts = null; this.rolledPower = null; this.levelRoll = null; this.calledBoost = null; this.activeCombo = null; }
    this.spendBoosts(user, this.usedAs ?? { move: this.moveFor(user, a), type: this.moveFor(user, a).type });
    // a rampage that never got as far as hitting (no target, a ward) is over
    if (lock?.kind === "rampage" && user.locked === lock && lock.turns === lockLeft) this.stopRampage(user);
    // not being able to move counts as failing; being stopped by a guard or an ability doesn't
    user.failedTurn = this.moveAborted || (this.failSaid && !this.moveLanded) ? this.turn : -1;
    const worked = this.moveLanded ?? (this.moveReached && !this.failSaid), done = this.moveAborted ? null : (this.usedAs as Battle["usedAs"]), aimedAt = this.lastTarget;
    if (worked) user.workedTurn = this.turn; else if (user.workedTurn === this.turn) user.workedTurn = -1;
    this.moveLanded = null;
    this.failSaid = failBefore;
    this.precedingMove = worked && this.lastMoveUsedId ? { id: this.lastMoveUsedId, turn: this.turn } : null;
    this.processFaints();
    // what the move does to the field comes before anyone copies it: a copied dance has its own part to do there
    const ft = this.fieldTrigger as FieldTrigger | null;
    this.fieldTrigger = null;
    if (ft?.used) this.afterMoveField(ft);
    if (worked && !this.snatching) this.dance(user); // a snatched dance is not copied
    this.flushStageEvents();
    this.petrifyDrain(user);
    this.update();
    this.runSymbiosis();
    if (done) this.stirUp(user, done.type);
    // whoever the move takes out leaves first: the user, or a foe that sent the move back (Parting Shot)
    const out = this.selfSwitch;
    this.selfSwitch = null;
    if (done) this.followUp(user, done, aimedAt);
    if (out && !this.pendingDrags.includes(out.c) && !this.pendingEjects.some((p) => p.by === out.c || p.holder === out.c)) {
      this.pendingEjects.unshift({ holder: out.c, how: "move", pass: out.passBoosts, fleesWild: out.fleesWild, to: out.c === user ? a.switchTo : undefined });
    }
    if (!this.turnQueue && !this.extraMove) this.runExits();
  },
  /** c uses a move on top of its own turn: no PP, nothing that keeps c from acting stops it, and it leaves no trace in what counts c's moves. */
  useExtra(c: BattleCreature, move: MoveDef, target?: SlotRef): void {
    const was = { failed: c.failedTurn, worked: c.workedTurn, streak: c.moveStreak, uses: c.consecutiveUses, held: c.usedWith, last: c.lastUsedId }, last = this.lastMoveUsedId, lastZ = this.lastMoveUsedZ, prior = this.precedingMove, before = this.extraMove;
    this.extraMove = true;
    this.externalMove = { user: c, move };
    try { this.useMove(c, { kind: "move", slot: this.sides[c.side].active.indexOf(c), moveIndex: -1, target }); }
    finally { this.extraMove = before; this.externalMove = null; }
    c.failedTurn = was.failed; c.workedTurn = was.worked; c.moveStreak = was.streak; c.consecutiveUses = was.uses; c.usedWith = was.held; c.lastUsedId = was.last;
    this.lastMoveUsedId = last;
    this.lastMoveUsedZ = lastZ;
    this.precedingMove = prior;
  },
  /** The move that c's followUps add to the one it has just made, which went for `at` last. */
  followUp(c: BattleCreature, done: { move: MoveDef; type: string }, at: BattleCreature | null): void {
    if (c.fainted || !c.isActive || this.ended || this.extraMove) return;
    for (const f of c.hooks.followUps ?? []) {
      if (!this.data.moves.has(f.move) || !this.moveMatches(f, done.move, done.type)) continue;
      const move = this.data.getMove(f.move), to = at && at.side !== c.side && !at.fainted && at.isActive ? { side: at.side, slot: this.sides[at.side].active.indexOf(at) } : undefined;
      const targets = this.resolveTargets(c, move, to, move.type).filter((t) => !t.fainted);
      if ((this.aimed(move) && !targets.length) || this.wontWork(c, move, move.type, targets)) continue;
      let type = move.type;
      if (f.typeBestOf) {
        let top = 0;
        type = f.otherwise ?? type;
        for (const t of f.typeBestOf) {
          const worth = this.soakFor(c, targets[0], t) ? 0 : this.effectiveness(t, targets[0], c, move) * this.stabFor(c, t);
          if (worth > top) { top = worth; type = t; }
        }
      }
      this.useExtra(c, type === move.type ? move : { ...move, type }, to);
      return;
    }
  },
  /** The move thaws a frozen user (Scald); one that burns up a type only if the user has that type. */
  thawsUser(c: BattleCreature, move: MoveDef): boolean {
    return move.flags.includes("defrost") && (!move.usesUpType || c.types.includes(move.type));
  },
  /** A rampage cut short; on what would have been its last turn it still ends in confusion, at the end of the turn. */
  stopRampage(user: BattleCreature): void {
    if (!user.locked || this.lockRunsOn(user)) return;
    const move = this.data.moves.get(user.locked.moveId);
    if (move?.rampage && !move.rampageNoConfusion && user.locked.turns <= 1) user.rampageOver = true;
    user.locked = null;
  },
  /** After a dance-flagged move works, each creature with copiesDanceMoves uses it too, the one with the lowest Speed stat first (Dancer). */
  dance(user: BattleCreature) {
    const id = this.lastMoveUsedId;
    if (this.dancing || this.ended || !id || !this.data.moves.has(id)) return;
    const move = this.data.getMove(id);
    if (!move.flags.includes("dance")) return;
    const danced = this.lastTarget;
    const dancers = this.allActive().filter((d) => d !== user && d.hooks.copiesDanceMoves && !this.hiddenIn(d)).sort((x, y) => x.stats.spe - y.stats.spe);
    for (const d of dancers) {
      if (d.fainted || this.ended) continue;
      // an ally of the first dancer goes for the same target, anyone else for the first dancer
      const aim = d.side === user.side && danced && danced.side !== d.side ? danced : user, slot = this.sides[aim.side].active.indexOf(aim);
      this.msg(`[${this.abilityName(d)}] ${d.name} joined in the dance!`);
      this.dancing = true;
      this.externalMove = { user: d, move };
      try { this.useMove(d, { kind: "move", slot: this.sides[d.side].active.indexOf(d), moveIndex: -1, target: slot >= 0 ? { side: aim.side, slot } : undefined }); }
      finally { this.dancing = false; this.externalMove = null; }
    }
  },
  /** Foes that chose a hitsSwitchingTarget move and haven't acted strike c now, before it leaves, whoever they were aiming at (Pursuit). */
  pursue(c: BattleCreature, calledBack = false) {
    const q = this.turnQueue;
    if (!q) return;
    const slot = this.sides[c.side].active.indexOf(c);
    for (let i = this.turnPos + 1; i < q.length && !c.fainted && !this.ended; i++) {
      const e = q[i];
      if (e.a.kind !== "move" || e.c.side === c.side || e.c.fainted || e.side.active[e.a.slot] !== e.c) continue;
      if (!this.moveFor(e.c, e.a).hitsSwitchingTarget) continue;
      q.splice(i, 1); i--;
      if (e.a.mega) this.megaEvolve(e.c);
      if (e.a.tera) this.terastallize(e.c);
      e.c.movedThisTurn = true;
      e.c.moveActions++;
      this.pursued = c;
      this.calledBack = calledBack ? c : null;
      try { this.useMove(e.c, { ...e.a, target: { side: c.side, slot } }); } finally { this.pursued = this.calledBack = null; }
    }
  },
  /** c still has a move coming this turn. */
  stillToMove(c: BattleCreature): boolean {
    if (c.fainted) return false;
    const q = this.turnQueue;
    return q ? q.some((e, i) => i > this.turnPos && e.c === c && e.a.kind === "move" && e.side.active[e.a.slot] === c) : !c.movedThisTurn;
  },
  /** Says that a move (or part of one) failed, and remembers it for moves that care how the last one went (Stomping Tantrum). */
  fail(text = "But it failed!") { this.msg(text); this.failSaid = this.effectMissed = true; },
  /** Does something on the side: how that goes doesn't count for the move being used. */
  aside(fn: () => void) { const said = this.failSaid, missed = this.effectMissed; fn(); this.failSaid = said; this.effectMissed = missed; },
  /** Someone in battle has Damp (seen through `user`'s Mold Breaker); `except` doesn't count. */
  dampActive(user: BattleCreature, except?: BattleCreature): boolean {
    return this.allActive().some((o) => o !== except && !o.fainted && this.defHooks(user, o).preventsSelfKO);
  },
  /** The form a creature takes for the move it is about to make (Stance Change). */
  takeStance(user: BattleCreature, move: MoveDef): void {
    const way = user.hooks.stances;
    if (way && move.category !== "status") this.enterStance(user, "attack"); else if (way?.guardMoves.includes(move.id)) this.enterStance(user, "guard");
    const st = user.hooks.onBeforeMove?.stance;
    if (!st || user.megaEvolved || user.transformed) return;
    const attacks = move.category !== "status";
    const guards = !attacks && (!st.defensiveFlag || move.flags.includes(st.defensiveFlag)) && (!st.defensiveMoves || st.defensiveMoves.includes(move.id));
    const key = attacks ? st.offensiveForm : guards ? st.defensiveForm : null;
    const want = key ? user.resolveForm(key) : null;
    if (!want || want === user.formId) return;
    user.changeForm(want, false);
    this.msg(`${user.name} changed to ${user.species.name}!`);
    const stats = attacks ? st.toOffensiveStats : st.toDefensiveStats;
    if (stats) this.boost(user, stats);
  },
  /** The user's skipsWaits spares it this move's turn of charging or recharging. */
  swift(user: BattleCreature, move: MoveDef): boolean { const s = user.hooks.skipsWaits; return !!s && this.moveMatches(s, move, move.type); },
  /** The HP a move costs its user however it goes (Mind Blown). */
  payHp(user: BattleCreature, move: MoveDef) {
    if (!move.costsHp || user.fainted || user.hooks.magicGuard) return;
    const before = user.hp;
    this.msg(`${user.name} was damaged by recoil!`);
    this.applyDamage(user, Math.max(1, Math.round(user.maxHp * move.costsHp)), { indirect: true });
    this.exitIfHurt(user, before);
  },
  /** Picks the move a move-calling move (Metronome, Sleep Talk, Copycat, Mirror Move, Assist) uses, or null if there is none. t: who it was aimed at. */
  calledMove(user: BattleCreature, move: MoveDef, t: BattleCreature | undefined): MoveDef | null {
    const cm = move.callsMove!;
    let pool: Id[] = [];
    if (cm.from === "any") pool = [...this.data.moves.keys()].sort();
    else if (cm.from === "ownMoves") pool = this.asleep(user) ? user.ref.moves.map((m) => m.id) : [];
    else if (cm.from === "party") pool = this.sides[user.side].party.filter((p) => p !== user && !p.taken).flatMap((p) => p.ref.moves.map((m) => m.id));
    else if (cm.from === "lastUsed") pool = this.lastMoveUsedId && !this.lastMoveUsedZ ? [this.lastMoveUsedId] : [];
    else if (cm.from === "targetChosen") {
      const ta = t ? this.chosen.get(t) : undefined;
      const tm = t && !t.movedThisTurn && !t.volatiles.has("recharge") && ta?.kind === "move" ? this.chosenMove(t, ta) : undefined;
      pool = tm && tm.category !== "status" && !tm.isZ ? [tm.id] : [];
    } else pool = t?.lastMoveId && !t.lastWasZ ? [t.lastMoveId] : [];
    const list = pool.filter((id) => this.data.moves.has(id)).map((id) => this.data.getMove(id)).filter((m) => m.id !== this.fallbackMove.id
      && !m.callsMove && !m.isZ
      && (!cm.requireFlag || m.flags.includes(cm.requireFlag)) && (!cm.excludeFlag || !m.flags.includes(cm.excludeFlag))
      && (!cm.minPower || m.power >= cm.minPower));
    if (!list.length) return null;
    return list.length === 1 ? list[0] : list[randInt(this.rng, 0, list.length - 1)];
  },
  /**
   * Held to another move by its Choice item (or an ability like it), a creature gets nowhere with this one, at no cost: it was picked while the item
   * did nothing, or it is a copied dance (Dancer), which Encore and a rampage stop too.
   */
  heldBack(c: BattleCreature, move: MoveDef, copied: boolean): boolean {
    const other = (id: Id | null): boolean => !!id && id !== move.id && c.ref.moves.some((m) => m.id === id);
    if (move.id === this.fallbackMove.id) return false;
    if (!this.choiceLock(c, move) && !(copied && (other(c.encoreMove) || (!!c.locked && c.locked.kind !== "charge" && other(c.locked.moveId))))) return false;
    this.msg(`${c.name} used ${move.name}!`);
    this.fail();
    return true;
  },
  useMoveInner(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    this.selfSwitch = null;
    this.syncWeatherTypes();
    const ext = this.externalMove?.user === user ? this.externalMove.move : null;
    this.externalMove = null;
    // with a crystal's power; one that brings its own moves leaves the holder's alone
    const z = !ext && !!this.zMoveOf(user, a), lent = z && !!this.crystalOf(user)?.moves;
    let move = ext ? this.fieldMove(ext) : this.moveFor(user, a);
    // Encore takes the place of whatever move was chosen, at a random target; when in the turn it comes stays as it was
    const encored = !ext && !z && user.encoreMove && move.id !== this.fallbackMove.id && user.ref.moves[a.moveIndex]?.id !== user.encoreMove ? user.ref.moves.findIndex((m) => m.id === user.encoreMove) : -1;
    if (encored >= 0) {
      this.calledBy = { user, move: this.chosenMove(user, a), encored: true };
      a = { ...a, moveIndex: encored, target: undefined };
      move = this.moveFor(user, a);
    }
    if (!ext && !move.onHitEffects?.some((e) => (e.type === "volatile" && this.isGuard(e.volatile)) || (e.type === "swapPositions" && e.stall)
      || (e.type === "setSideCondition" && this.data.sideConditions.get(e.condition)?.guards?.countsAsGuard))) user.protectStreak = 0;
    const continuing = !ext && user.locked?.moveId === move.id, lockBefore = user.locked;
    if (user.locked && !continuing && !ext) user.locked = null;
    const resting = !!user.carriedBy || !!user.commanding || user.volatiles.has("recharge");
    const picked = ext ? move : this.chosenMove(user, a);
    // a snatched move just happens; what could keep its new user from moving was settled when it used Snatch
    const settled = this.snatching || this.extraMove || this.headstrong;
    this.headstrong = false;
    if (!settled) {
      const able = this.canAct(user, picked), will = this.ownWill;
      this.ownWill = null;
      if (!able || (!z && will === null && this.heldBack(user, move, !!ext))) {
        this.moveAborted = !resting;
        if (ext) return;
        if (user.locked?.kind !== "rampage") user.locked = null; else this.stopRampage(user);
        this.freeCarried(user, true);
        return;
      }
      // it does what it wants, at whoever happens to be there
      if (will !== null) {
        this.headstrong = true;
        this.useMoveInner(user, { kind: "move", slot: a.slot, moveIndex: will });
        return;
      }
    }
    if (user.status === "frz" && (!user.hooks.unhinderedByStatus || this.thawsUser(user, move))) { user.status = null; this.msg(`${user.name} thawed out!`); }
    if (user.status === "slp" && move.wakesUser) { user.status = null; user.sleepTurns = 0; this.msg(`${user.name} woke up!`); }

    // onBeforeMove: stance changes and automatic mega evolution
    const bm = user.hooks.onBeforeMove;
    if (bm?.autoMega) this.megaEvolve(user);
    if (move.failsIfHit && user.struck) { this.msg(move.failsIfHit.message.replace(/\{name\}/g, user.name)); this.moveAborted = true; return; }
    const slot = ext || lent ? undefined : user.ref.moves[a.moveIndex];
    // the second turn of a two-turn move and the later turns of a rampage use no PP
    if (move.id !== this.fallbackMove.id && slot && !continuing) {
      if (slot.pp <= 0) { this.msg(`${user.name} has no PP left for ${move.name}!`); this.moveAborted = true; return; }
      this.takePp(slot, 1);
    }
    if (!ext) { user.lastMoveId = z ? picked.id : slot?.id ?? move.id; user.lastWasZ = z; user.lastAim = a.target; }
    user.movesUsed.add(slot?.id ?? move.id);
    // from here on a Choice item holds it to this move, whatever comes of it (to a copied dance only if it knows that move itself)
    if (!z && !this.snatching && !this.extraMove && move.id !== this.fallbackMove.id && (!ext || user.ref.moves.some((m) => m.id === move.id))) {
      if (this.heldOf(user)?.lockMove) user.lockedMove ??= slot?.id ?? move.id;
      if (user.hooks.locksMove) user.abilityLock ??= slot?.id ?? move.id;
    }
    if (z) this.unleash(user);
    let bonus = z; // the crystal's part of a status move is still to come
    if (!move.callsMove) this.takeStance(user, move);
    if (move.needsSprung && !user.sprung) {
      if (slot) this.pressPp(user, move, slot, this.resolveTargets(user, move, a.target));
      this.msg(move.needsSprung.message.replace(/\{name\}/g, user.name));
      return;
    }
    let whileAsleep = !!move.asleepOnly;
    if (move.callsMove) {
      whileAsleep ||= !!move.callsMove.whileAsleep;
      const moveCaller = move, aim = move.callsMove.from.startsWith("target") ? this.resolveTargets(user, move, a.target)[0] : undefined;
      const called = this.calledMove(user, move, aim);
      this.calledBy ??= { user, move };
      this.msg(`${user.name} used ${move.name}!`);
      if (bonus) { bonus = false; this.zBonus(user, picked); }
      // one that goes by its target has to get to it first
      if (aim && aim !== user && this.invulnerableTo(user, aim, move)) { this.fail(`${user.name}'s move missed ${aim.name}!`); return; }
      if (aim && aim !== user && (this.priorityBlocked(user, aim, move) || this.protectedFrom(user, aim, move) || this.abilityImmune(aim, move, move.type, user) || this.boostBlocked(user, aim, move, move.type))) return;
      if (!called) { this.fail(); this.lastMoveUsedId = move.id; this.lastMoveUsedZ = z; return; }
      if (move.callsMove.message) this.msg(move.callsMove.message.replace(/\{name\}/g, user.name).replace(/\{move\}/g, called.name));
      if (move.callsMove.selfStats) this.boost(user, move.callsMove.selfStats);
      move = called.naturePower ? this.naturePowerMove(called) : this.fieldMove(called);
      if (z && move.category !== "status") move = this.asZ(move, move.type) ?? move;
      if (move.callsMove === undefined && moveCaller.callsMove!.powerMultiplier) this.calledBoost = moveCaller.callsMove!.powerMultiplier;
      a = { ...a, target: aim ? { side: aim.side, slot: this.sides[aim.side].active.indexOf(aim) } : undefined };
      const stopped = z ? undefined : this.flagDisabledBy(user, move);
      if (stopped) { this.lastMoveUsedId = move.id; this.lastMoveUsedZ = false; this.fail(`${user.name} can't use ${move.name} because of ${stopped}!`); return; }
      this.takeStance(user, move);
    }
    this.lastMoveUsedId = move.id;
    this.lastMoveUsedZ = !!move.isZ;
    // broken by another move, a miss, or a turn without it
    const streakBefore = this.streakGoesOn(user, move) && user.moveStreak!.turn >= this.turn - 1 ? user.moveStreak!.n : 0;
    if (!streakBefore) user.moveStreak = null;
    if (move.locksUser && slot) user.moveLock = slot.id;

    // Ally Switch has put the user itself where the move was aimed: one already under way finds somebody else
    const ownPlace = !!a.target && !move.delayed && move.target !== "selfOrAlly" && this.aimed(move) && this.sides[a.target.side].active[a.target.slot] === user;
    if (ownPlace && continuing) a = { ...a, target: undefined };
    if (ownPlace && move.charge && !continuing) { this.msg(`${user.name} used ${move.name}!`); this.fail("But there was no target..."); return; }
    if (move.charge && !continuing) {
      if (bonus) { bonus = false; this.zBonus(user, picked); }
      const ch = move.charge, ct = move.carriesTarget;
      // a field that makes the move fail stops it before it charges (Dig on a water surface)
      for (const p of this.fieldParts()) {
        const fm = (p.mods.failMoves ?? []).find((f) => this.fieldFilterOk(f, user, undefined, move, move.type));
        if (fm) { this.msg(`${user.name} used ${move.name}!`); this.msg((fm.message ?? "But it failed!").replaceAll("{name}", user.name).replaceAll("{field}", p.field.name)); return; }
      }
      let carried: BattleCreature | undefined;
      if (ct) {
        carried = this.aimFor(user, move, a.target);
        if (!carried || carried.fainted || carried.side === user.side || this.hasVolatileWith(carried, (d) => !!d.substitute)
          || (ct.weightLimit !== undefined && this.weightOf(carried, user) >= ct.weightLimit * 10) || this.hiddenIn(carried)) {
          this.msg(`${user.name} used ${move.name}!`);
          this.fail();
          return;
        }
        // picking the target up makes no contact, dropping it does
        if (this.protectedFrom(user, carried, { ...move, flags: move.flags.filter((f) => f !== "contact") })) return;
      }
      this.takeGulpCatch(user, move);
      this.msg(ch.message.replaceAll("{name}", user.name).replaceAll("{target}", carried?.name ?? ""));
      const spared = (c: BattleCreature) => !!c.hooks.magicGuard || !!ch.exemptTypes?.some((t) => c.types.includes(t));
      if (ch.selfDamagePercent && !spared(user)) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * ch.selfDamagePercent)), { indirect: true });
      if (ch.targetDamagePercent && carried && !carried.fainted && !spared(carried)) this.applyDamage(carried, Math.max(1, Math.floor(carried.maxHp * ch.targetDamagePercent)), { indirect: true });
      if (user.fainted) { if (carried) this.freeCarried(user, false); return; }
      if (ch.selfStats) this.boost(user, ch.selfStats);
      const inWeather = !!ch.skip || this.swift(user, move) || !!ch.skipInWeather?.includes(this.weatherAt(user, user) ?? "");
      if (!inWeather && !move.carriesTarget && this.heldOf(user)?.skipCharge) {
        this.msg(`${user.name} became fully charged due to its ${this.data.getItem(user.item!).name}!`);
        this.consumeItem(user);
      } else if (!inWeather) {
        if (slot) this.pressPp(user, move, slot, carried ? [carried] : this.resolveTargets(user, move, a.target));
        this.proteanShift(user, move, this.resolveMoveType(user, move).type);
        user.locked = { moveId: move.id, kind: "charge", turns: 1, target: a.target, invulnerable: ch.invulnerable };
        if (carried) { carried.carriedBy = user; carried.carriedMove = move.id; }
        return;
      }
    }
    this.countUse(user, move, continuing && lockBefore?.kind === "charge");
    if (continuing && user.locked?.kind === "charge") {
      const passenger = move.carriesTarget ? this.allActive().find((c) => c.carriedBy === user && !c.fainted) : undefined;
      user.locked = null;
      this.freeCarried(user, false);
      if (move.carriesTarget) {
        if (!passenger) { this.msg(`${user.name} used ${move.name}!`); this.fail(); return; } // what it carried is gone
        a = { ...a, target: { side: passenger.side, slot: this.sides[passenger.side].active.indexOf(passenger) } };
      }
    }
    if (move.storesDamage) {
      const sd = move.storesDamage;
      if (!continuing || !user.stored) {
        this.proteanShift(user, move, move.type);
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
      // what it took goes back, multiplied, to whoever hurt it last (or another foe, if that one has left), as a plain hit that can't miss
      const t = st.from?.isActive && !st.from.fainted ? st.from : this.randomFoe(user);
      if (!st.damage || !st.from || !t || t.fainted) { this.fail(); return; }
      const blow: MoveDef = { ...move, target: "normal", accuracy: null, onHitEffects: [], storesDamage: undefined, fixedDamage: { kind: "amount", value: st.damage * sd.multiplier } };
      this.fieldTrigger = { user, move: blow, type: blow.type, transition: null }; // for whoever goes down and answers it (Destiny Bond, Grudge)
      const u = this.moveUse(user, blow, blow.type);
      this.strike(u, [t]);
      this.moveLanded = u.landed;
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
    if (move.typeFromReflected) move = this.reflectedType(user, this.resolveTargets(user, move, a.target, move.type)[0], move);
    const resolved = this.resolveMoveType(user, move);
    const { type, ignoreTypeChart } = resolved;
    let powerMult = resolved.powerMult;
    move = this.asUsedBy(user, move);
    this.abilityIgnorer = move.ignoresAbility || (move.category === "status" && user.hooks.statusMovesIgnoreAbilities) ? user : null;
    const targets = this.counterTargets(user, move, type) ?? this.resolveTargets(user, move, a.target, type), drewIn = this.drewIn;
    move = this.betterCategory(user, move, targets[0]);
    // a damaging move that changes the field hits 1.3x harder
    const transition = this.fieldTransition(user, move, type);
    if (transition && transition.to !== undefined && move.category !== "status") powerMult *= 1.3;
    this.lastTarget = targets[targets.length - 1] ?? null;
    if (!continuing && slot && move.id !== this.fallbackMove.id) this.pressPp(user, move, slot, targets);
    // an ability on the field stops the whole move before it is made
    const damp = move.explodes ? this.allActive().find((o) => this.defHooks(user, o).preventsSelfKO) : undefined;
    const stopper = damp ?? this.priorityWard(user, move, targets);
    if (stopper && bonus) this.zBonus(user, picked);
    if (stopper) { this.fail(`[${this.abilityName(stopper)}] ${user.name} cannot use ${move.name}!`); return; }

    this.usedAs = { move, type };
    this.usingMove = { user, move, type };
    const called = slot && slot.id !== move.id ? this.data.getMove(slot.id) : null;
    if (picked.naturePower) this.calledBy ??= { user, move: picked };
    if (called?.naturePower) {
      const aim = this.aimFor(user, called, a.target);
      this.msg(`${user.name} used ${z ? picked.name : called.name}!`);
      if (aim && aim !== user && this.abilityImmune(aim, called, called.type, user)) { this.usingMove = null; return; }
      this.msg(`${called.name} turned into ${move.name}!`);
    }
    this.msg(`${user.name} used ${move.name}!`);
    if (bonus) this.zBonus(user, picked);
    this.usingMove = null;
    if (drewIn) this.msg(`${drewIn.name} drew in the attack!`);
    if (this.activeCombo?.user === user && move.combo) this.msg(move.combo.comboMessage);
    this.chanceBoost = 1;
    if (move.powerChance && chance(this.rng, move.powerChance.chance / 100)) {
      this.chanceBoost = move.powerChance.multiplier;
      this.msg(move.powerChance.message.replaceAll("{name}", user.name));
    }
    const wb = this.rawWeatherDef?.blocksMoveTypes;
    if (wb && move.category !== "status" && wb.types.includes(type)) { this.fail(wb.message); return; }
    if (move.chainsWithAllies && this.turnQueue) {
      const pulled = this.turnQueue.slice(this.turnPos + 1).filter((e) => e.c.side === user.side && e.c !== user && !e.c.fainted && e.a.kind === "move" && this.moveFor(e.c, e.a).id === move.id);
      for (const e of pulled) { this.actNext(e); this.chained.add(e.c); }
    }
    for (const [v] of user.volatiles) {
      const bu = this.data.volatiles.get(v)?.blowsUpOnType;
      if (!bu || bu.type !== type || (move.usesUpType && !user.types.includes(type))) continue; // without the type, Burn Up fails before anything catches fire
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
    if (move.fieldStreakPower) {
      const st = this.moveTurnStreaks.get(move.id);
      const n = !st || st.turn < this.turn - 1 ? 1 : st.turn === this.turn - 1 ? Math.min(move.fieldStreakPower.maxMultiplier, st.n + 1) : st.n;
      this.moveTurnStreaks.set(move.id, { turn: this.turn, n });
    }
    if (!targets.length && move.category !== "status") { this.fail("But there was no target..."); return; }
    if (!targets.length && this.aimed(move)) { this.fail(); return; }
    const why = this.wontWork(user, move, type, targets);
    if (why) { this.fail(why); return; }
    this.proteanShift(user, move, type);
    if (move.flags.includes("snatch") && !this.snatching && !move.isZ) {
      const thief = this.allActive().find((o) => o !== user && !o.fainted && this.hasVolatileWith(o, (d) => !!d.snatches));
      if (thief) {
        for (const [v] of [...thief.volatiles]) if (this.data.volatiles.get(v)?.snatches) { thief.volatiles.delete(v); thief.volatileSource.delete(v); }
        this.msg(`${thief.name} snatched ${user.name}'s move!`);
        this.fieldTrigger = null;
        this.snatching = true;
        this.externalMove = { user: thief, move: this.data.getMove(move.id) };
        try { this.useMove(thief, { kind: "move", slot: this.sides[thief.side].active.indexOf(thief), moveIndex: -1 }); }
        finally { this.snatching = false; this.externalMove = null; }
        this.failSaid = true;
        return;
      }
    }
    if (move.category === "status") { this.applyStatusMove(user, move, targets, type); return; }
    if (move.delayed) {
      const t = targets[0], slot = this.sides[t.side].active.indexOf(t);
      if (this.futureAttacks.some((f) => !f.auto && f.side === t.side && f.slot === slot)) { this.fail(); return; }
      this.futureAttacks.push({ side: t.side, slot, user, moveId: move.id, type, turns: move.delayed.turns });
      this.msg(move.delayed.message.replace(/\{name\}/g, user.name));
      return;
    }

    if (move.fixedDamage?.kind === "levelRandom") this.levelRoll = randInt(this.rng, move.fixedDamage.min ?? 50, move.fixedDamage.max ?? 150);
    if (move.randomPower?.length) {
      let r = Math.floor(this.rng.next() * move.randomPower.reduce((n, o) => n + o.weight, 0));
      for (const o of move.randomPower) { if (r < o.weight) { this.rolledPower = o; break; } r -= o.weight; }
      if (this.rolledPower?.message) this.msg(this.rolledPower.message);
    }
    this.rollFieldPower(user, move, type);
    // volatiles that power up the next move (Charge, Helping Hand)
    for (const [v] of [...user.volatiles]) {
      const def = this.data.volatiles.get(v), pb = def?.powerBoost;
      if (!pb || (pb.types && !pb.types.includes(type)) || (def?.ofAbility && !user.hooks.onTryHit && !user.hooks.onSwitchIn)) continue;
      (this.volatileBoosts ??= { user, moveId: move.id, power: [], stat: [] })[pb.as ?? "power"].push(pb.multiplier);
    }
    const spread = targets.length > 1 && !move.splitsHits;
    if (spread) this.queueStageEvent("spread");
    this.protectStopped = false;
    this.rolledSubType = null;
    for (const p of this.fieldParts()) for (const st of p.mods.subTypes ?? [])
      if (st.type === "random" && st.randomFrom?.length && this.fieldFilterOk(st, user, undefined, move, type))
        this.rolledSubType = st.randomFrom[randInt(this.rng, 0, st.randomFrom.length - 1)];

    const u = this.moveUse(user, move, type, { powerMult, ignoreTypeChart, spread, whileAsleep });
    this.strike(u, targets);
    if (!u.paid) this.payHp(user, move);
    // Doubles splash: single-target hits also strike the target's ally at reduced power
    const splash = user.hooks.onModifyDamage?.doublesSplash;
    if (splash && this.multi && (move.target === "normal" || move.target === "any")) {
      const partner = this.ownSide(targets[0]).active.find((x) => x && x !== targets[0] && !x.fainted && x !== user);
      if (partner) { this.msg(`The blast splashed onto ${partner.name}!`); this.strike(u, [partner], splash.powerMultiplier, true); }
    }
    this.moveLanded = u.landed;
    if (u.landed) this.fieldTrigger.used = true;
    if (move.consecutivePower) user.moveStreak = u.landed ? { id: move.id, n: streakBefore + 1, turn: this.turn } : null;
    if (move.stockpilePower && (u.landed || !this.extraMove)) this.releaseStockpile(user);
    if ((move.flingsItem || move.naturalGift) && user.item) { user.lastConsumed = user.item; user.itemUsedTurn = this.thisTurn(); user.item = null; }
    if (u.landed) this.afterLanding(u);
    // a miss, an immunity or a Protect: the user crashes down
    else if (move.crashOnMiss && !user.fainted && !move.crashExemptAbilities?.includes(user.ability) && !(move.crashSparedByProtect && this.protectStopped)) {
      const before = user.hp;
      this.msg(move.crashMessage ? move.crashMessage.replaceAll("{name}", user.name) : `${user.name} kept going and crashed!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * move.crashOnMiss * (move.crashMultiplierFor?.[user.ability] ?? 1))), { indirect: true });
      this.exitIfHurt(user, before);
    }
    this.countLockedMove(user, move, a, continuing, u.landed, u.turns);
    if (ext) user.locked = lockBefore; // a copied dance doesn't tie the dancer to it
  },
  /** Shell Side Arm and its kind: physical or special by which would hurt the target more, from the stats and their stages alone. */
  betterCategory(user: BattleCreature, move: MoveDef, t: BattleCreature | undefined): MoveDef {
    if (!move.categoryByBetterStat || !t || move.category === "status") return move;
    const base = Math.floor((2 * user.ref.level) / 5 + 2) * move.power;
    const phys = Math.floor(Math.floor((base * this.stagedStat(user, "atk")) / this.weighedStat(t, "def")) / 50);
    const spec = Math.floor(Math.floor((base * this.stagedStat(user, "spa")) / this.weighedStat(t, "spd")) / 50);
    if (phys < spec || (phys === spec && randInt(this.rng, 0, 1) !== 0)) return { ...move, category: "special" };
    return { ...move, category: "physical", flags: move.categoryByBetterStat === "noContact" ? move.flags : [...move.flags, "contact"] };
  },
  /** A move about to be carried out on its targets. */
  moveUse(user: BattleCreature, move: MoveDef, type: string, more: Partial<MoveUse> = {}): MoveUse {
    return { user, move, type, powerMult: 1, ignoreTypeChart: false, spread: false, whileAsleep: false, dealt: 0, subDealt: 0,
      landed: false, ko: false, fieldSaid: false, paid: false, once: new Set(), struck: [], ...more };
  },
  /** Conditions of the move itself that aren't met, so it fails before it gets to anyone (Fake Out, Sucker Punch, Counter...). */
  wontWork(user: BattleCreature, move: MoveDef, type: string, targets: BattleCreature[]): string | null {
    const no = "But it failed!";
    if (move.firstTurnOnly && user.moveActions > 1) return no;
    if (move.failsIfUserHas?.some((v) => user.volatiles.has(v))) return no;
    if (move.fixedDamage?.kind === "counter" && !this.counterRecord(user, move)) return no;
    const others = user.ref.moves.filter((x) => x.id !== move.id);
    if (move.needsOtherMovesUsed && (!others.length || others.some((x) => !user.movesUsed.has(x.id)))) return no;
    if ((move.needsBerryEaten && !user.ateBerry && !user.hooks.usableWithoutBerry?.includes(move.id)) || (move.needsStockpile && !user.stockpile) || (move.needsBerry && !(user.item && this.fieldHeld(user.item)?.berry))) return no;
    if (move.usesUpType && !user.types.includes(type)) return no;
    if (move.needsTargetItem && !targets[0]?.item) return no;
    if (move.healsAllies !== undefined && targets[0]?.side === user.side && (!move.healsAllies || this.healBlocked(user))) return no;
    if (move.asleepOnly && !this.asleep(user)) return no;
    if (move.needsTerrain && !this.terrain && !this.overlay) return no;
    if (move.usableBy && !user.isOf(move.usableBy)) return no;
    if (move.needsDoubles && this.ownSide(user).active.length < 2 && move.target === "self") return no;
    if (move.needsBench && !this.benchOf(user).length) return no;
    if ((move.flingsItem && !(this.usableItem(user)?.fling && this.itemRemovable(user))) || (move.naturalGift && !this.usableItem(user)?.naturalGift)) return no;
    if (move.needsHpOver !== undefined && user.hp <= user.maxHp * move.needsHpOver) return no;
    for (const e of move.onHitEffects ?? []) {
      if (e.type === "rest" && (user.hp >= user.maxHp || (this.asleep(user) && !e.whileAsleep) || user.hooks.statusImmunities?.includes("slp"))) return no;
      if (e.type === "stockpile" && user.stockpile >= e.max) return `${user.name} can't stockpile any more!`;
      if (e.type === "setSideCondition") {
        const d = this.data.sideConditions.get(e.condition)!;
        if (d.guards && !this.willAct()) return no;
        if (d.requiresWeather && !e.anyWeather && !d.requiresWeather.includes(this.activeWeather?.id ?? "") && !this.fieldParts().some((p) => p.mods.waivesWeatherFor?.includes(e.condition))) return no;
      }
      if (e.type === "volatile" && move.target === "self") {
        const d = this.data.volatiles.get(e.volatile);
        if (d?.airborne && this.forcedGrounded(user)) return no;
        if (user.repeatGuard === e.volatile && !this.fieldParts().some((p) => p.mods.allowsRepeats)) return no;
        if (this.isGuard(e.volatile) && (!this.willAct() || !this.guardHolds(user))) return no;
      }
    }
    if (move.needsTargetPriority || move.needsTargetAttacking) {
      const t = targets[0], ta = t ? this.chosen.get(t) : undefined;
      if (!t || t.movedThisTurn || ta?.kind !== "move") return no;
      const tm = this.chosenMove(t, ta);
      if (move.needsTargetAttacking && t.volatiles.has("recharge")) return no;
      if (this.passive(tm) || (move.needsTargetPriority && tm.priority + this.priorityBonus(t, tm) <= 0)) return no;
    }
    return null;
  },
  /** What powers up one move of its type is gone once such a move was chosen, whether or not anything came of it (Charge). */
  spendBoosts(user: BattleCreature, used: { move: MoveDef; type: string }): void {
    for (const [v] of [...user.volatiles]) {
      const pb = this.data.volatiles.get(v)?.powerBoost;
      if (!pb?.consumedOnUse || (pb.types && !pb.types.includes(used.type)) || (pb.attacksOnly && used.move.category === "status")) continue;
      if (used.move.onHitEffects?.some((e) => e.type === "volatile" && e.volatile === v)) continue; // the move that gives it
      user.volatiles.delete(v); user.volatileSource.delete(v);
    }
  },
  /** Not an attack. A move that takes over the target's attack counts as one (Me First). */
  passive(move: MoveDef): boolean { return move.category === "status" && move.callsMove?.from !== "targetChosen"; },
  /** The target is behind Protect (or similar) and this move is stopped by it. */
  protectedFrom(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target === user || move.breaksProtect) return false;
    // a Z-Move gets a quarter of its damage through any guard, whatever could or couldn't get past it; an ability can do the same for touches
    const z = !!move.isZ && move.category !== "status", touch = move.flags.includes("contact") ? user.hooks.contactIgnoresProtect : undefined;
    const share = z ? 0.25 : move.slipsProtect ?? (typeof touch === "number" && move.flags.includes("protect") ? touch : 0);
    let slips = false;
    const open = !share && (!move.flags.includes("protect") || !!touch);
    // what guards a whole side does so against its own members too (Wide Guard and an ally's Earthquake)
    for (const [id] of this.sides[target.side].conditions) {
      const g = this.data.sideConditions.get(id)?.guards;
      if (!g) continue;
      if (g.status ? move.category === "status" : !open && ((g.priority && this.priorityOf(user, move) > 0)
        || (g.spread && (move.target === "allAdjacentFoes" || move.target === "allAdjacent")) || (g.damaging && move.category !== "status"))) {
        if (share) { slips = true; continue; }
        this.msg(`${this.data.sideConditions.get(id)!.name} protected ${target.name}!`);
        return true;
      }
    }
    if (open) return false;
    for (const [v] of target.volatiles) {
      const p = this.data.volatiles.get(v)?.protect;
      if (!p || (p.damagingOnly && move.category === "status")) continue;
      // the guard's own answer to a touch only comes for a Z-Move
      if (share) { slips = true; this.pierced = { power: 1, damage: share, guard: z ? v : null }; continue; }
      this.protectStopped = true;
      if (move.piercesProtect && move.category !== "status") {
        this.protectStopped = false;
        this.msg(`${target.name} couldn't fully protect itself and got hurt!`);
        this.pierced = { power: move.piercesProtect, damage: 1, guard: null };
        return false;
      }
      this.msg(`${target.name} protected itself!`);
      this.guardAnswers(user, target, move, v);
      return true;
    }
    if (slips) {
      this.pierced ??= { power: 1, damage: share, guard: null };
      this.msg(`${z || move.slipsProtect ? "" : `[${this.abilityName(user)}] `}${target.name} couldn't fully protect itself and got hurt!`);
    }
    return false;
  },
  /** What a guard does to whoever touches it (King's Shield, Spiky Shield). */
  guardAnswers(user: BattleCreature, target: BattleCreature, move: MoveDef, guard: string): void {
    const k = this.data.volatiles.get(guard)?.protect?.contact;
    if (!k || !this.makesContact(user, move) || user.fainted) return;
    if (k.damagePercent) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * k.damagePercent)), { indirect: true });
    if (k.status && !user.fainted && !user.status && !this.statusImmune(user, k.status, target)) this.inflictStatus(user, k.status, target);
    if (k.stats && !user.fainted) this.boost(user, k.stats, target);
  },
  /** A substitute takes this move instead of the target (sound moves and bypasssub moves go through). */
  subBlocks(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    return target !== user && target.substituteHp > 0 && !move.flags.includes("bypasssub") && !user.hooks.infiltrator;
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
    this.fail(`[${this.data.abilities.get(target.ability)?.name}] It doesn't affect ${target.name}...`);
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
    return (im.types ?? []).includes(moveType) && !(im.airborne && (move.category === "status" || move.hitsAirborne || this.forcedGrounded(target)));
  },
  /** Asleep, or counted as asleep because of its ability (Comatose). */
  asleep(c: BattleCreature): boolean { return c.status === "slp" || !!c.hooks.countsAsleep; },
  hasStatus(c: BattleCreature, s: MajorStatus): boolean { return c.status === s || (s === "slp" && this.asleep(c)); },
  /** The creature is one of these species, in any of its forms. */
  /** The move only affects creatures in a certain state, and the target isn't in it (Dream Eater, Captivate). */
  needsUnmet(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    const ok = (!move.needsTargetAsleep || this.asleep(target)) && (!move.needsOppositeGender || this.effectConditionMet("oppositeGender", user, target));
    if (!ok) this.fail(`It doesn't affect ${target.name}...`);
    return !ok;
  },
  /** `user` has taken aim at the target: its moves can't miss it, even out of reach (Lock-On). */
  aimedBy(user: BattleCreature, target: BattleCreature): boolean {
    for (const [v, src] of target.volatileSource) if (src.c === user && this.data.volatiles.get(v)?.sureHitAgainst === "source" && target.volatiles.has(v)) return true;
    return false;
  },
  /** Type immunity to a move flag (typechart flagImmunities, e.g. powder vs Grass). */
  flagImmune(target: BattleCreature, move: MoveDef, user?: BattleCreature): boolean {
    const fi = this.data.typechart.flagImmunities, hi = this.heldOf(target)?.flagImmunities;
    const cfi = (user?.hooks.pastFieldShelter ? [] : this.fieldParts()).flatMap((p) => p.mods.conditionalFlagImmunities ?? [])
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
  /** Counts uses of one move in a row (Metronome), as long as each one worked. Charging up isn't one, but the strike after it counts for both. */
  countUse(user: BattleCreature, move: MoveDef, charged: boolean): void {
    const again = user.lastUsedId === move.id;
    const newItem = !!this.heldOf(user)?.consecutiveBoost && user.item !== user.usedWith; // from when the item was got
    user.usedWith = user.item;
    if (charged) user.consecutiveUses = again && !newItem ? user.consecutiveUses + 1 : 1;
    else if (again && !newItem && user.workedTurn >= 0 && user.workedTurn >= this.turn - 1) user.consecutiveUses++;
    else user.consecutiveUses = 0;
    user.lastUsedId = move.id;
  },
  /** The move goes at one creature or several, not at its user, a side or the whole field. */
  aimed(move: MoveDef): boolean { return !["self", "allySide", "foeSide", "field", "all"].includes(move.target); },
  applyStatusMove(user: BattleCreature, move: MoveDef, targets: BattleCreature[], moveType = move.type, bounced = false) {
    const aimed = this.aimed(move);
    const keep = (ok: (t: BattleCreature) => boolean) => { targets = targets.filter(ok); };
    if (aimed && !targets.length) { this.fail(); return; }
    const reflects = (t: BattleCreature) => !bounced && t !== user && !t.fainted && move.flags.includes("reflectable") && (!!this.defHooks(user, t).reflectsStatusMoves || this.hasVolatileWith(t, (d) => !!d.reflectsStatusMoves));
    const bounce = (t: BattleCreature) => {
      // Magic Bounce names the ability; Magic Coat (a volatile) does not
      this.msg(`${this.hasVolatileWith(t, (d) => !!d.reflectsStatusMoves) ? "" : `[${this.abilityName(t)}] `}${t.name} bounced the ${move.name} back!`);
      this.bounceBoost(t);
      this.countUse(t, move, false);
      // now the holder uses it, aimed at whoever used it first; however that goes, for the first user it failed
      const mover = this.currentMoveUser;
      this.currentMoveUser = t;
      this.applyStatusMove(t, move, this.resolveTargets(t, move, { side: user.side, slot: this.sides[user.side].active.indexOf(user) }, moveType), moveType, true);
      this.currentMoveUser = mover;
      this.failSaid = true;
    };
    if (move.target === "foeSide") {
      const mirror = this.foeSide(user).active.find((f): f is BattleCreature => !!f && !this.hiddenIn(f) && reflects(f));
      if (mirror) { bounce(mirror); return; }
    }
    if (aimed) {
      const miss = (t: BattleCreature) => { this.fail(`${user.name}'s move missed ${t.name}!`); return false; };
      keep((t) => !this.invulnerableTo(user, t, move) || miss(t));
      keep((t) => t === user || (!this.bossImmune(t, move) && !this.priorityBlocked(user, t, move) && !this.protectedFrom(user, t, move)));
      keep((t) => { if (!reflects(t)) return true; bounce(t); return false; });
      keep((t) => t === user || (!this.abilityImmune(t, move, moveType, user) && !this.absorbs(user, t, move, moveType) && !this.statusMoveTypeImmune(user, t, move, moveType)
        && !this.flagImmune(t, move, user) && !this.needsUnmet(user, t, move) && !this.boostBlocked(user, t, move, moveType)));
      const n = targets.length;
      keep((t) => t === user || this.accuracyCheck(user, t, move.accuracy, move) || miss(t));
      if (targets.length < n) this.missItem(user);
      // too late for this one, or nobody to do it with
      if ((move.needsDoubles && !this.multi) || (move.needsTargetToMove && targets[0]?.activeTurns && !this.willMove(targets[0]))) { this.fail(); return; }
      keep((t) => { if (!this.subBlocks(user, t, move)) return true; this.msg("But it failed!"); return false; });
      if (!targets.length) return;
    } else if (move.target === "all") {
      // everyone it can get to: not those out of reach, nor those immune to it
      keep((t) => t === user || !(this.invulnerableTo(user, t, move) || this.bossImmune(t, move) || this.abilityImmune(t, move, moveType, user)));
    }
    if (!bounced) this.moveReached = true;
    if (this.fieldTrigger) this.fieldTrigger.used = true; // one that got nowhere does nothing to the field either
    this.applyEffects(user, move, targets, new Set(), 0);
    if (move.recharge && !this.failSaid && !user.fainted) user.volatiles.set("recharge", 2);
    if (move.userFaints === "ifHit" && !bounced) this.faintSelf(user);
    if (!this.failSaid && (!aimed || targets.length)) this.afterMoveItem(user, move);
  },
});
