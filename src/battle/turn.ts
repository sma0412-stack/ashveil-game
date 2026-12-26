/** The order of a turn, and everything at its end. */
import { frac } from "../core/forms";
import { chance, randInt } from "../core/rng";
import type { Id, ItemDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { Action, DelayedAttack, DelayedHeal, Prepare, SideId, Team, TurnEntry } from "./types";
import { ORDER, modify, part } from "./util";

export const turn = part({
  /**
   * Runs one full turn. `actions[side]` lists one action per active slot.
   * Fainted foes are replaced automatically by the AI side; check `pendingReplacements()` for side 0. With `opts.asksWhoComesIn`
   * the turn can also stop in the middle for the same question.
   */
  runTurn(actions0: Action[], actions1: Action[]) {
    if (this.ended) return;
    this.turn++;
    this.msg(`--- Turn ${this.turn} ---`);
    this.noteMatchups();
    for (const c of this.allActive()) c.activeTurns++;
    const queue: TurnEntry[] = [];
    const zTaken: Team[] = [];
    this.chosen = new Map();
    for (const [sid, acts] of [[0, actions0], [1, actions1]] as const) for (const act of acts) {
      let a = this.lockedAction(sid, act);
      const side = this.sides[sid], c = side.active[a.slot];
      if (!c || c.fainted) continue;
      // throwing a ball is all its trainer does in a turn, but for a creature in the middle of something
      const ball = acts.find((x) => x.kind === "capture" && side.active[x.slot]?.team === c.team);
      if (ball && act !== ball && !c.noChoice) { if (act.kind === "item" || act.kind === "capture") this.unused.push(act.itemId); continue; }
      // one Z-Move a trainer: the first that asks for it
      if (a.kind === "move" && a.z) {
        const team = this.teamOf(c);
        if (zTaken.includes(team) || !this.canZ(c, a.moveIndex)) a = { ...a, z: false }; else zTaken.push(team);
      }
      this.chosen.set(c, a);
      const amongMoves = a.kind === "move" || (a.kind === "switch" && this.fieldParts().some((p) => p.mods.switchInMoveOrder));
      const order = amongMoves ? ORDER.move : a.kind === "item" || a.kind === "capture" ? ORDER.item : a.kind === "call" ? ORDER.call : ORDER.leave;
      queue.push({ a, c, side, order, stuck: a.kind === "switch" && !this.canSwitchOut(c), edge: a.kind === "move" ? this.turnEdge(c, a) : 0, prio: 0, spe: 0, tie: this.rng.next(), at: a.kind === "move" && a.target ? this.sides[a.target.side].active[a.target.slot] : null });
    }
    this.clearTurnFlags();
    this.turnQueue = queue;
    this.turnPos = 0;
    this.turnStep = 0;
    this.movesBegun = false;
    this.sortQueue(0);
    this.goOn();
  },
  /** Carries the turn on from where it stands, until it is over or the player has to say who comes in. */
  goOn(): void {
    while (this.turnQueue && !this.ended) {
      const queue = this.turnQueue;
      if (this.turnStep === 0) {
        if (!this.movesBegun && !(queue[this.turnPos]?.order < ORDER.move)) {
          this.movesBegun = true;
          this.beforeMoves(queue);
          this.sortQueue(this.turnPos);
        }
        const q = queue[this.turnPos];
        if (!q || this.ended) break;
        if (!this.act(q)) { this.turnPos++; continue; }
        this.turnStep = 1;
      }
      if (this.runExits()) return;
      if (this.turnStep === 1) {
        this.activationItems();
        this.settleBoosts();
        this.turnStep = 2;
        if (this.runExits()) return;
      }
      this.callHelp();
      this.seekTraces();
      this.checkEnd();
      this.update();
      this.turnPos++;
      this.turnStep = 0;
      // whoever is fastest now goes next, whatever the order was when the turn began
      if (this.movesBegun) this.sortQueue(this.turnPos);
    }
    if (this.turnQueue) {
      if (this.ended) this.returnItems();
      this.turnQueue = null;
      this.turnPos = -1;
      if (!this.ended) this.endOfTurn();
    }
    if (this.runExits()) return;
    if (!this.ended) this.activationItems();
    this.checkEnd();
    this.fillGaps();
    if (!this.awaiting) this.clearTurnFlags(); // so the AI's power estimates between turns don't see last turn's order
  },
  /** Carries out one entry of the turn's order. False if its creature isn't there to do it, or has to rest. */
  act(q: TurnEntry): boolean {
    const { a, c, side } = q;
    if (c.fainted || side.active[a.slot] !== c) return false;
    if (a.kind === "prepare") return this.prepare(c, a.what);
    c.movedThisTurn = true;
    if (a.kind !== "move" && c.volatiles.has("recharge")) { c.volatiles.delete("recharge"); this.msg(`${c.name} must recharge!`); return false; }
    switch (a.kind) {
      case "switch":
        // whatever comes in to trap it later in the turn is too late: the command has been given
        if (q.stuck || c.commandedBy || c.commanding || c.carriedBy) { this.msg(`${c.name} can't be switched out!`); break; }
        this.pursue(c, true);
        if (c.fainted || this.ended) break;
        this.doSwitch(side, a.slot, a.partyIndex); break;
      case "item": this.useItem(c, a.itemId, a.partyIndex, a.moveIndex); break;
      case "capture": this.tryCapture(c, a.itemId, a.target); break;
      case "run": this.tryRun(c); break;
      case "call": this.callOut(c); break;
      case "move":
        c.moveActions++;
        this.useMove(c, this.tracking(q, a));
        if (c.locked && a.target) c.locked.target = a.target; // what takes several turns goes for the place first chosen, whoever is there
        break;
    }
    return true;
  },
  /** The nudge inside a priority bracket, decided as the turn begins: last (Stall, Lagging Tail) or first (Quick Claw, Quick Draw, Custap Berry). */
  turnEdge(c: BattleCreature, a: Extract<Action, { kind: "move" }>): number {
    const status = this.chosenMove(c, a).category === "status", held = this.heldOf(c);
    const late = !!c.hooks.statusMovesLast && status;
    if (!late && c.hooks.quickDraw && !status && chance(this.rng, c.hooks.quickDraw / 100)) {
      c.quickDrawTurn = this.turn;
      this.msg(`[${this.abilityName(c)}] ${c.name} can act faster than normal!`);
      return 0.1;
    }
    const pp = held?.pinchPriority;
    if (!late && ((held?.quickChance && chance(this.rng, held.quickChance / 100))
      || (pp && c.hp <= c.maxHp * this.pinchAt(c, pp.belowPercent) && this.canEatBerry(c)))) {
      this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} let it move first!`);
      if (pp) this.consumeItem(c);
      return 0.1;
    }
    return late || c.hooks.stall || held?.movesLast ? -0.1 : 0;
  },
  /** Puts the actions from position `from` on in order, by speed and priority as they are now. */
  sortQueue(from: number) {
    const q = this.turnQueue!, rest = q.splice(from);
    for (const e of rest) {
      e.spe = this.turnSpeed(e.c);
      if (e.a.kind !== "move") continue;
      const mv = this.chosenMove(e.c, e.a);
      e.prio = (e.c.volatiles.has("recharge") ? 0 : mv.priority + this.priorityBonus(e.c, mv)) + e.edge;
    }
    q.push(...rest.sort((x, y) => x.order - y.order || y.prio - x.prio || y.spe - x.spe || x.tie - y.tie));
  },
  /** A creature knocked out of the air loses the move it had coming this turn (Gravity, Smack Down). */
  cancelMove(c: BattleCreature) {
    const q = this.turnQueue ?? [];
    for (let i = q.length - 1; i > this.turnPos; i--) if (q[i].c === c && q[i].a.kind === "move") q.splice(i, 1);
  },
  /** Moves a waiting action up to right after the current one. */
  actNext(e: TurnEntry) {
    const q = this.turnQueue!;
    e.order = ORDER.next;
    q.splice(q.indexOf(e), 1);
    q.splice(this.turnPos + 1, 0, e);
  },
  /** A move that can't be drawn away stays with whoever it was aimed at as the turn began, wherever they stand now (Snipe Shot, Stalwart). */
  tracking(q: TurnEntry, a: Extract<Action, { kind: "move" }>): Extract<Action, { kind: "move" }> {
    const t = q.at;
    const m = this.moveFor(q.c, a);
    if (!t?.isActive || t.fainted || !(q.c.hooks.ignoresRedirection || m.flags.includes("snipe") || m.carriesTarget)) return a;
    return { ...a, target: { side: t.side, slot: this.sides[t.side].active.indexOf(t) } };
  },
  /**
   * Between the switches and the moves: whoever does something ahead of its move gets an entry of its own for it. Mega Evolution comes
   * first, then Terastallization, then moves that show themselves early (Focus Punch).
   */
  beforeMoves(queue: TurnEntry[]) {
    for (const q of queue.slice(this.turnPos)) {
      const a = q.a, c = q.c;
      if (a.kind !== "move" || c.fainted || q.side.active[a.slot] !== c) continue;
      const add = (order: number, what: Prepare["what"]) => queue.push({ a: { kind: "prepare", slot: a.slot, what }, c, side: q.side, order, edge: 0, prio: 0, spe: 0, tie: q.tie });
      if (c.hooks.modeByCategory) add(ORDER.mode, "mode");
      if (a.mega) add(ORDER.mega, "mega");
      if (a.tera) add(ORDER.tera, "tera");
      if (!c.volatiles.has("recharge") && this.moveFor(c, a).preTurn) add(ORDER.ready, "ready");
    }
  },
  prepare(c: BattleCreature, what: Prepare["what"]): boolean {
    const mine = this.turnQueue!.find((e) => e.c === c && e.a.kind === "move"), a = mine?.a;
    if (!mine || a?.kind !== "move") return false;
    if (what === "mode") this.takeMode(c, this.chosenMove(c, a).category);
    else if (what === "mega") {
      // a crystal that has just made its holder burst has its Z-Move only from the next turn on
      if (this.megaEvolve(c) && a.z) mine.a = { ...a, z: false };
    } else if (what === "tera") this.terastallize(c);
    else {
      const pt = this.moveFor(c, a).preTurn;
      if (pt?.message) this.msg(pt.message.replace(/\{name\}/g, c.name));
      if (pt?.volatile) this.addVolatile(c, c, pt.volatile);
    }
    return true;
  },
  /** Someone still has a move or a switch to come this turn; guards fail without one. True outside a turn. */
  willAct(): boolean {
    return !this.turnQueue || this.turnQueue.some((e, i) => i > this.turnPos && (e.a.kind === "move" || e.a.kind === "switch"));
  },
  /** The creature has a move to come this turn. */
  willMove(c: BattleCreature): boolean {
    return !!this.turnQueue?.some((e, i) => i > this.turnPos && e.c === c && e.a.kind === "move");
  },
  /** Things that wait for a quiet moment (after each hit, each action, the weather and the end of the turn): berries, abilities shaking off a status. */
  update() {
    if (this.ended) return;
    this.primalCheck();
    for (const c of this.bySpeed()) {
      if (c.fainted) continue;
      this.syncBestStat(c);
      if (c.decoyBreaking) {
        c.decoyBreaking = false;
        const pct = c.hooks.decoy?.damagePercent;
        this.decoyForm(c);
        if (pct) this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * pct)), { indirect: true });
        if (c.fainted) continue;
      }
      const hk = c.hooks;
      if (hk.shedsBlocked) {
        const blocked = (st: string) => !![...hk.statusImmunities ?? [], ...hk.allyStatusImmunities ?? []].some((x) => x === st || (x === "psn" && st === "tox"));
        if (c.status && blocked(c.status)) { c.status = null; this.msg(`[${this.abilityName(c)}] ${c.name} was cured of its status!`); }
        for (const v of hk.volatileImmunities ?? []) if (c.volatiles.has(v)) this.endVolatile(c, v);
      }
      this.checkPinchHeal(c);
      this.cureVolatiles(c);
      const h = this.heldOf(c), cure = h?.curesStatus;
      if (c.status && (cure === true || (Array.isArray(cure) && cure.includes(c.status))) && this.canEatBerry(c) && !this.spoils(c)) {
        this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} cured its status!`);
        this.consumeItem(c);
        c.status = null;
      }
      // a move with no PP left gets some back (Leppa Berry)
      const empty = h?.ppRestore ? c.ref.moves.find((m) => m.pp === 0) : undefined;
      if (empty && this.canEatBerry(c)) {
        this.msg(`${c.name} restored ${this.data.getMove(empty.id).name}'s PP using its ${this.data.getItem(c.item!).name}!`);
        this.consumeItem(c);
        empty.pp = Math.min(empty.maxPp, h!.ppRestore!);
      }
    }
  },
  clearTurnFlags() {
    for (const s of this.sides) for (const c of s.party) { c.movedThisTurn = c.struck = false; c.hitBy.clear(); c.damagedThisTurn = false; c.lastHits = {}; c.sprung = false; }
  },
  /** A delayed heal that is due: it goes to whoever stands in that position now. */
  landWish(w: DelayedHeal): void {
    const t = this.sides[w.side].active[w.slot];
    if (!t || t.fainted || t.hp >= t.maxHp || this.healBlocked(t)) return;
    this.msg(`${w.from}'s wish came true!`);
    this.healMI(t, w.amount);
  },
  /** A delayed attack that is due: it hits whoever stands in that position now, unless that is its own user. */
  landFutureAttack(f: DelayedAttack): void {
    const t = this.sides[f.side].active[f.slot];
    if (!t || t.fainted || t === f.user) return;
    const move = this.data.getMove(f.moveId), user = f.user;
    this.msg(`${t.name} took the ${move.name} attack!`);
    // guards don't stop it; everything else about a hit goes as usual (Endure holds against it)
    const u = this.moveUse(user, move, f.type);
    if (user.fainted) user.resetOnSwitchOut(); // back in its own form
    user.away = user.fainted || !user.isActive;
    try { this.strike(u, [t]); } finally { user.away = false; }
    const orb = this.heldOf(user)?.recoilPercent;
    if (orb && u.landed && user.isActive && !user.fainted) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * orb)), { indirect: true });
  },
  /**
   * End of turn. Every effect has its place (`at`; volatiles, side conditions and pseudo-weathers name theirs in the data as
   * turnEnd). Within one place faster creatures go first, then `sub` decides. What runs out ends in its place, without acting.
   */
  endOfTurn() {
    const order = this.bySpeed(), hpAtStart = order.map((c) => c.hp), twice = order.some((c) => c.hooks.doublesTurnEnd);
    this.due = order.filter((c) => c.nextCall === this.turn && this.helpReady(c));
    this.turnSteps();
    if (twice && !this.ended) this.turnSteps();
    this.sendHelp(order);
    if (this.ended) return;
    for (const s of this.sides) for (const c of s.party) {
      if (c.guardTurn !== this.turn) c.protectStreak = 0;
      if (c.swapTurn !== this.turn) c.swapStreak = 0;
      // the lock went with the item, also if that comes back later
      if (c.lockedMove && !c.hooks.locksMove && !(c.item && this.data.items.get(c.item)?.held?.lockMove)) c.lockedMove = null;
    }
    this.syncWeatherTypes();
    this.update();
    order.forEach((c, i) => this.exitIfHurt(c, hpAtStart[i]));
  },
  /** The bosses among them whose wait is over call for help. */
  sendHelp(order: BattleCreature[]): void {
    const due = this.due;
    this.due = [];
    for (const c of order) if (c.nextCall === this.turn && this.turn) {
      if (due.includes(c) && !this.ended) this.summon(c, false);
      // on it goes, also if nobody could come this time
      const every = c.boss?.helpers?.every;
      c.nextCall = every ? this.turn + every : 0;
    }
    this.callHelp();
    this.checkEnd();
  },
  /** One round of everything that happens as a turn ends. */
  turnSteps(): void {
    this.chained.clear();
    for (const s of this.sides) for (const c of s.party) if (c.carriedBy && !(c.carriedBy.locked?.kind === "charge" && c.carriedBy.isActive && !c.carriedBy.fainted)) c.carriedBy = null;
    this.comboWaiting.clear();
    const order = this.bySpeed(), spe = new Map(order.map((c) => [c, this.turnSpeed(c)]));
    // a step that returns true only ran something out: whoever that takes down (Perish Song) waits for the next step to be dealt with
    const steps: { at: number; sub: number; spe: number; c: BattleCreature | null; run: () => unknown }[] = [];
    const all = (at: number, sub: number, run: () => unknown) => steps.push({ at, sub, spe: 0, c: null, run });
    const one = (c: BattleCreature, at: number, sub: number, run: () => unknown) => steps.push({ at, sub, spe: spe.get(c)!, c, run });
    all(1, 0, () => this.weatherTurnEnd(order));
    // delayed attacks and heals that are due go one by one, those for faster creatures first
    const at = (side: SideId, slot: number): number => { const c = this.sides[side].active[slot]; return (c ? spe.get(c) : undefined) ?? 0; };
    for (const f of this.futureAttacks) if (--f.turns <= 0) steps.push({ at: 3, sub: 0, spe: at(f.side, f.slot), c: null, run: () => this.landFutureAttack(f) });
    for (const w of this.wishes) if (--w.turns <= 0) steps.push({ at: 4, sub: 0, spe: at(w.side, w.slot), c: null, run: () => this.landWish(w) });
    this.futureAttacks = this.futureAttacks.filter((f) => f.turns > 0);
    this.wishes = this.wishes.filter((w) => w.turns > 0);
    all(5.2, 0, () => this.fieldTurnEnd(order));
    for (const c of order) {
      one(c, 5, 0, () => this.sideTurnEnd(c));
      one(c, 5.3, 0, () => this.recoverTurnEnd(c));
      one(c, 8.5, 0, () => this.hyperCosts(c));
      one(c, 9, 0, () => this.poisonTurnEnd(c));
      one(c, 10, 0, () => this.burnTurnEnd(c));
      one(c, 25, 0, () => { if (c.typeRestore) { c.typeOverride = c.typeRestore.types; c.addedType = c.typeRestore.added; c.typeRestore = null; } });
      one(c, 28, 0, () => this.hyperPasses(c));
      one(c, 28, 1, () => this.lockTurnEnd(c));
      one(c, 28, 2, () => this.abilityTurnEnd(c));
      one(c, 28, 3, () => this.orbTurnEnd(c));
      one(c, 29, 0, () => this.formTurnEnd(c));
      one(c, 29, 1, () => this.settleBoosts(c));
      one(c, 100, 0, () => {
        // whoever falls asleep in the middle of a rampage calms down, without the confusion
        if (c.status === "slp" && c.locked?.kind === "rampage" && this.data.getMove(c.locked.moveId).rampage) c.locked = null;
        if (c.rampageOver && !c.volatiles.has("confusion")) this.addVolatile(c, c, "confusion");
        c.rampageOver = false;
      });
      for (const v of c.volatiles.keys()) one(c, this.data.volatiles.get(v)?.turnEnd ?? 100, 0, () => this.volatileTurnEnd(c, v));
    }
    const tick = (m: Map<Id, number>, id: Id, name: string, silent = false) => {
      const t = m.get(id);
      if (t === undefined || t < 0) return;
      if (t <= 1) { m.delete(id); if (!silent) this.msg(`${name} ended.`); } else m.set(id, t - 1);
    };
    for (const side of this.sides) for (const id of side.conditions.keys()) {
      const d = this.data.sideConditions.get(id);
      all(26, d?.turnEnd ?? 50, () => tick(side.conditions, id, d?.name ?? id, !!d?.silentEnd));
    }
    for (const id of this.pseudo.keys()) { const d = this.data.pseudo.get(id); all(27, d?.turnEnd ?? 50, () => tick(this.pseudo, id, d?.name ?? id)); }
    all(27.7, 0, () => this.fieldTick());
    steps.sort((x, y) => x.at - y.at || y.spe - x.spe || x.sub - y.sub);
    for (const st of steps) {
      if (st.c && (st.c.fainted || !st.c.isActive)) continue;
      this.faintHold++;
      this.betweenMoves = true;
      let ranOut: unknown;
      try { ranOut = st.run(); } finally { this.faintHold--; this.betweenMoves = false; }
      if (ranOut === true) continue;
      this.processFaints();
      this.checkEnd();
      if (this.ended) return;
    }
    this.processFaints();
    this.checkEnd();
  },
  /** The weather counts down; while it lasts it hurts creatures and feeds weather abilities (Rain Dish, Solar Power). */
  weatherTurnEnd(order: BattleCreature[]) {
    if (this.weather && this.weather.turns > 0 && --this.weather.turns === 0) {
      this.msg(`${this.data.weather.get(this.weather.id)?.name ?? "The weather"} subsided.`);
      this.weather = null;
      this.syncWeatherTypes();
    }
    const w = this.activeWeather && this.data.weather.get(this.activeWeather.id);
    if (!w) return;
    let pct = w.endOfTurnDamagePercent ?? 0;
    if (pct) for (const p of this.fieldParts()) pct = p.mods.weatherDamage?.[w.id] ?? pct;
    for (const c of order) {
      if (c.fainted) continue;
      this.residualHooks(c, "weather");
      const spared = w.immuneTypes?.some((t) => c.types.includes(t)) && !this.hasVolatileWith(c, (d) => !!d.weatherHurts?.includes(w.id));
      if (!pct || c.fainted || c.hooks.magicGuard || c.hooks.weatherImmunities?.includes(w.id) || spared || this.heldOf(c)?.weatherImmune) continue;
      if (c.locked?.invulnerable && w.sparesInvulnerable?.includes(c.locked.invulnerable)) continue;
      this.msg(`${c.name} is buffeted by the ${w.name}!`);
      this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * pct)), { indirect: true });
    }
    this.update();
  },
  /** Damage from conditions on the creature's side (Sea of Fire). */
  sideTurnEnd(c: BattleCreature) {
    for (const [id] of this.ownSide(c).conditions) {
      const r = this.data.sideConditions.get(id)?.residual;
      if (!r || c.fainted || c.hooks.magicGuard || r.immuneTypes?.some((t) => c.types.includes(t))) continue;
      this.msg(r.message.replaceAll("{name}", c.name));
      this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * r.damagePercent)), { indirect: true });
    }
  },
  /** What the field does each turn: its rules, swallowed hazards, timed events and pending changes. */
  fieldTurnEnd(order: BattleCreature[]) {
    const terr = this.terrain && this.data.terrains.get(this.terrain.id);
    for (const p of this.fieldParts()) for (const rule of p.mods.endOfTurn ?? []) this.applyFieldRule(rule, p.field.name, order);
    this.burstSwallowedHazards(order);
    if (terr) {
      const phaseId = this.currentPhase()?.id;
      for (const ev of terr.events ?? []) {
        const first = ev.firstTurn ?? ev.every;
        if (ev.every > 0 && this.turn >= first && (this.turn - first) % ev.every === 0 && (!ev.phase || ev.phase === phaseId)) this.applyFieldRule(ev, terr.name, order);
      }
    }
    this.runPendingFieldChanges();
    this.weatherTransition();
    this.pseudoTransition();
  },
  /** The field, its overlay and its phase count down. */
  fieldTick() {
    const terr = this.terrain && this.data.terrains.get(this.terrain.id);
    if (this.overlay && this.overlay.turns > 0 && --this.overlay.turns === 0) {
      this.msg(`${this.data.terrains.get(this.overlay.id)?.name ?? "The overlay"} faded.`);
      this.overlay = null;
      this.fieldMoveCache.clear();
    }
    if (this.terrain && this.terrain.turns > 0 && --this.terrain.turns === 0) this.endField();
    if (this.terrain && this.terrain.id === terr?.id && terr.phases?.length && this.terrain.phaseLeft !== undefined) {
      if (--this.terrain.phaseLeft <= 0) {
        this.terrain.phase = ((this.terrain.phase ?? 0) + 1) % terr.phases.length;
        const ph = terr.phases[this.terrain.phase];
        this.terrain.phaseLeft = ph.turns;
        this.msg(ph.message ?? `${ph.name} began.`);
      }
    }
  },
  /** onResidual hooks by when they act: with the weather, while creatures recover, or late (Speed Boost). */
  residualHooks(c: BattleCreature, when: "weather" | "recover" | "late") {
    for (const r of c.hooks.onResidual ?? []) {
      const heals = r.healPercent !== undefined || r.damagePercent !== undefined;
      if (when !== (heals && r.weather ? "weather" : heals || r.cureStatusChance ? "recover" : "late")) continue;
      if (c.fainted || !this.condOk(c, r) || (when === "late" && !c.activeTurns)) continue;
      const name = this.hookName(c, "onResidual", r), times = r.perFaintedFoe ? this.foeSide(c).party.filter((f) => f.fainted).length : 1;
      if (r.healPercent && times) for (const t of r.allies ? [c, ...this.ownSide(c).active.filter((o) => o !== c)] : [c]) if (t && !t.fainted && t.hp < t.maxHp) {
        this.heal(t, t.maxHp * frac(r.healPercent) * times);
        this.msg(r.message ? r.message.replaceAll("{name}", t.name) : `[${name}] ${t.name} restored HP.`);
      }
      if (r.damagePercent && !c.hooks.magicGuard) {
        this.msg(r.message ? r.message.replaceAll("{name}", c.name) : `[${name}] ${c.name} was hurt!`);
        this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * frac(r.damagePercent))), { indirect: true });
      }
      if (r.cureStatusChance && c.status && chance(this.rng, r.cureStatusChance / 100)) {
        c.status = null;
        this.msg(`[${name}] ${c.name} cured its status!`);
        if (r.onCure?.healPercent && c.hp < c.maxHp) this.heal(c, c.maxHp * frac(r.onCure.healPercent));
        if (r.onCure?.stats) this.boost(c, r.onCure.stats);
      }
      if (r.stats) this.boost(c, r.stats);
      if (r.volatile && !c.fainted && !c.volatiles.has(r.volatile)) this.addVolatile(c, c, r.volatile);
      if (r.status && !c.fainted && !c.status && !this.statusImmune(c, r.status)) this.inflictStatus(c, r.status);
      if (r.useMove && !c.fainted && !(c.movedThisTurn && !!c.lastMoveId && r.unlessUsed?.includes(c.lastMoveId))) {
        const move = this.data.getMove(r.useMove), full = move.onHitEffects.find((e) => e.type === "stockpile");
        if (!(full?.type === "stockpile" && c.stockpile >= full.max) && !this.wontWork(c, move, move.type, [c])) this.useExtra(c, move);
      }
    }
  },
  /** Shed Skin and its kind, Healer, then Leftovers and Black Sludge. */
  recoverTurnEnd(c: BattleCreature) {
    this.residualHooks(c, "recover");
    const healer = c.hooks.healsAllyStatusChance, pal = this.allyOf(c);
    if (healer && pal?.status && chance(this.rng, healer / 100)) { pal.status = null; this.msg(`[${this.abilityName(c)}] ${c.name} cured ${pal.name}'s status!`); }
    const hh = this.heldOf(c);
    if (hh?.endOfTurnHealPercent) this.itemTurnEnd(c, hh);
  },
  itemTurnEnd(c: BattleCreature, hh: NonNullable<ItemDef["held"]>) {
    const name = this.data.getItem(c.item!).name, healsThis = !hh.endOfTurnHealTypes || hh.endOfTurnHealTypes.some((t) => c.types.includes(t));
    if (hh.endOfTurnHealPercent && healsThis && c.hp < c.maxHp) {
      this.healMI(c, c.maxHp * hh.endOfTurnHealPercent);
      this.msg(`${c.name} restored a little HP using its ${name}.`);
    } else if (hh.endOfTurnDamagePercent && !healsThis && !c.hooks.magicGuard) {
      this.msg(`${c.name} is hurt by its ${name}!`);
      this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * hh.endOfTurnDamagePercent)), { indirect: true });
    }
  },
  poisonTurnEnd(c: BattleCreature) {
    if (c.status !== "psn" && c.status !== "tox") return;
    if (c.status === "tox") c.toxicCounter = Math.min(15, c.toxicCounter + 1);
    if (c.hooks.poisonHeal) {
      if (c.hp < c.maxHp) { this.heal(c, Math.max(1, Math.floor(c.maxHp / 8))); this.msg(`[${this.hookName(c, "poisonHeal")}] ${c.name} restored HP.`); }
    } else if (!c.hooks.magicGuard && !c.hooks.unhinderedByStatus) {
      this.msg(`${c.name} is hurt by poison!`);
      const lost = this.applyDamage(c, c.status === "psn" ? Math.max(1, Math.floor(c.maxHp / 8)) : Math.max(1, Math.floor(c.maxHp / 16)) * c.toxicCounter, { indirect: true });
      const eaten = lost > 0 ? this.allActive().find((o) => !o.fainted && o.hooks.onPoisonDamage)?.hooks.onPoisonDamage : undefined;
      if (eaten && !c.fainted) this.boost(c, eaten);
    }
  },
  burnTurnEnd(c: BattleCreature) {
    if (c.status !== "brn" || c.hooks.magicGuard || c.hooks.unhinderedByStatus) return;
    this.msg(`${c.name} is hurt by its burn!`);
    let mult = c.hooks.burnDamageMultiplier ?? 1;
    for (const p of this.fieldParts()) mult *= p.mods.burnDamageMultiplier ?? 1;
    const dmg = Math.floor(Math.max(1, Math.floor(c.maxHp / 16)) * mult);
    if (dmg > 0) this.applyDamage(c, dmg, { indirect: true });
  },
  /** The turn something counts for: what happens as the battle opens belongs to the first turn. */
  thisTurn(): number { return Math.max(1, this.turn); },
  /** The creature is locked into a move that keeps counting down whatever happens to it (Uproar). */
  lockRunsOn(c: BattleCreature) { return !!c.locked && !!this.data.moves.get(c.locked.moveId)?.lockTurns?.runsOn; },
  /** A lock that runs on whether or not the move gets through (Uproar) counts down here. It is over when the move is kept from being used (Throat Chop). */
  lockTurnEnd(c: BattleCreature) {
    const move = c.locked ? this.data.moves.get(c.locked.moveId) : undefined, lt = move?.lockTurns;
    if (!lt?.runsOn || !c.locked) return;
    const over = --c.locked.turns <= 0 || !!this.flagDisabledBy(c, move!), line = over ? lt.endMessage : lt.continueMessage;
    if (over) c.locked = null;
    if (line) this.msg(line.replaceAll("{name}", c.name));
  },
  /** Abilities that act late in the turn: Speed Boost, Moody, Bad Dreams, Harvest, Cud Chew, Pickup, Ball Fetch. */
  abilityTurnEnd(c: BattleCreature) {
    this.residualHooks(c, "late");
    if (c.fainted) return;
    if (c.hooks.moody) this.moody(c);
    if (c.hooks.randomBoostEachTurn) {
      const keys = (["atk", "def", "spa", "spd", "spe", "acc", "eva"] as const).filter((k) => c.boosts[k] < 6);
      if (keys.length) this.boost(c, { [keys[randInt(this.rng, 0, keys.length - 1)]]: 1 });
    }
    if (c.hooks.randomTypeEachTurn) this.setRandomType(c);
    const bd = c.hooks.damagesSleepingFoes;
    if (bd) for (const f of this.foeSide(c).active) {
      if (!f || f.fainted || !this.asleep(f) || f.hooks.magicGuard) continue;
      this.msg(`[${this.abilityName(c)}] ${f.name} is tormented!`);
      this.applyDamage(f, Math.max(1, Math.floor(f.maxHp * bd)), { indirect: true });
    }
    if (c.hooks.foeTurnEnd) this.wearDownFoes(c);
    if (c.fainted) return;
    if (c.hooks.randomWeather) this.stirWeather(c);
    if (c.hooks.castsDelayed) this.castDelayed(c);
    const rg = c.hooks.regrowBerry;
    if (rg && !c.item && c.lastBerry) {
      const always = !!this.activeWeather && !!rg.alwaysInWeather?.includes(this.activeWeather.id);
      if (always || chance(this.rng, rg.chance / 100)) {
        c.item = c.lastBerry;
        this.msg(`[${this.abilityName(c)}] ${c.name} harvested one ${this.data.items.get(c.item)?.name ?? c.item}!`);
      }
    }
    if (c.cudChew && this.turn >= c.cudChew.due) { const id = c.cudChew.item; c.cudChew = null; this.eatBerryAgain(c, id); }
    if (c.hooks.picksUpItems && !c.item) {
      const from = this.allActive().filter((o) => o !== c && o.lastConsumed && o.itemUsedTurn === this.thisTurn());
      if (from.length) {
        const o = from.length === 1 ? from[0] : from[randInt(this.rng, 0, from.length - 1)];
        c.item = o.lastConsumed; o.lastConsumed = null;
        this.msg(`[${this.abilityName(c)}] ${c.name} found one ${this.data.getItem(c.item!).name}!`);
      }
    }
    if (c.hooks.fetchesFailedBall && !c.item && c.side === 0 && this.failedBall && !this.ballFetched) {
      c.item = this.failedBall; this.ballFetched = true;
      this.msg(`[${this.abilityName(c)}] ${c.name} found a ${this.data.getItem(c.item).name}!`);
    }
  },
  /** What c's foeTurnEnd takes from each foe. */
  wearDownFoes(c: BattleCreature): void {
    for (const f of this.foeSide(c).active) {
      if (!f || f.fainted || c.fainted || f.hooks.magicGuard) continue;
      const r = c.hooks.foeTurnEnd?.find((x) => this.condOk(c, x) && (!x.foe || this.condOk(f, x.foe)));
      if (!r) continue;
      if (r.cycle && c.cycleAt < 0) c.cycleAt = randInt(this.rng, 0, r.cycle.length - 1);
      const part = r.cycle ? r.cycle[c.cycleAt % r.cycle.length] : (r.percent ?? 0) * (r.upTo ? f.activeTurns : 1);
      if (part <= 0) continue;
      this.msg((r.message ?? `[${this.hookName(c, "foeTurnEnd", r)}] {foe} is losing its strength!`).replaceAll("{name}", c.name).replaceAll("{foe}", f.name));
      const lost = this.applyDamage(f, Math.max(1, Math.floor(f.maxHp * (r.upTo ? Math.min(r.upTo, part) : part))), { indirect: true });
      if (!r.drains || lost <= 0) continue;
      if (f.hooks.drainHurts) this.oozeHurts(c, f, lost); else this.healMI(c, modify(lost, this.drainBoost(c)));
    }
    if (c.cycleAt >= 0) c.cycleAt++;
  },
  /** Items that act last: Sticky Barb, Flame Orb, Toxic Orb. */
  orbTurnEnd(c: BattleCreature) {
    const hh = this.heldOf(c);
    if (hh?.endOfTurnDamagePercent && !hh.endOfTurnHealPercent) this.itemTurnEnd(c, hh);
    const orb = hh?.endOfTurnStatus;
    if (orb && !c.fainted && !c.status && !this.statusImmune(c, orb, c)) {
      this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} activated!`);
      this.inflictStatus(c, orb, c);
    }
  },
  /** Abilities that change the holder's form or mode as the turn ends (Zen Mode, Schooling, Hunger Switch). */
  formTurnEnd(c: BattleCreature) {
    this.checkThreshold(c, "turnEnd");
    if (c.hooks.fixedAltMode) this.holdAltMode(c);
    if (c.hooks.alternatesMode && !c.terastallized) {
      c.altMode = !c.altMode;
      const mf = c.hooks.altModeForm ? c.resolveForm(c.altMode ? c.hooks.altModeForm : "base") : null;
      if (mf && mf !== c.formId && !c.megaEvolved) c.changeForm(mf, false);
    }
  },
});
