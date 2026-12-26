/** Items from the bag, catching and running away. */
import { type Patient, NO_EFFECT, medicineFails, takeMedicine } from "../core/bag";
import { calcStats, changeFriendship, friendshipOf, healCreature } from "../core/creature";
import { rootSpecies } from "../core/forms";
import { randInt } from "../core/rng";
import type { BoostKey, CaptureDef, CaptureRule, Id, ItemDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { SideId, SlotRef } from "./types";
import { part } from "./util";

/** Critical captures are likelier the more species the player has caught: more than so many, this much. */
const PRACTICE: [number, number][] = [[600, 5], [450, 4], [300, 3], [150, 2], [30, 1]];
/** What is said when a ball fails, by how often it shook. */
const BROKE_FREE = ["Oh no! It broke free!", "Aw! It looked caught for a moment!", "Argh! It was nearly caught!", "So close! It only just got out!"];
/** The name of a thing with "a" or "an" before it. */
const one = (name: string): string => `${["A", "E", "I", "O", "U"].includes(name.slice(0, 1)) ? "an" : "a"} ${name}`;

export const bag = part({
  /** Who gives c its orders, as a line names them. */
  trainerName(c: BattleCreature): string { return c.mine ? "You" : this.teamOf(c).trainer?.name ?? "The foe"; },
  /** c as medicine finds it: a creature that has turned into another gets PP back for its own moves. */
  asPatient(c: BattleCreature): Patient {
    return { maxHp: c.maxHp, moves: c.savedMoves ?? c.ref.moves, conditions: c.isActive ? [...c.volatiles.keys()] : [] };
  },
  /** What a sound does nothing to (flutes). */
  deafTo(c: BattleCreature, item: ItemDef): boolean { return !!item.sound && c.isActive && !!c.hooks.onImmunity?.flags?.includes("sound"); },
  /**
   * Why user's trainer would get nothing out of this item now, as a line to show, or null if it would do something. partyIndex: whom it is
   * for; moveIndex: which of its moves; at: where a ball is thrown.
   */
  itemFails(user: BattleCreature, itemId: Id, partyIndex: number, moveIndex?: number, at?: SlotRef): string | null {
    const item = this.data.getItem(itemId), use = item.inBattle, side = this.ownSide(user);
    if (this.formal) return "Nothing from the bag in a formal battle!";
    if (item.capture) return this.ballFails(user, at);
    if (use?.escape) return !this.opts.wild || !user.mine ? "There's no running from a trainer battle!" : this.isBossBattle ? "You can't run from this fight!" : null;
    if (use?.wakesAll) return this.allActive().some((c) => c.status === "slp" && !this.deafTo(c, item)) ? null : NO_EFFECT;
    const c = side.party[partyIndex];
    if (!c || c.team !== user.team) return NO_EFFECT; // each trainer sees to its own
    const stops = c.isActive && !c.fainted ? [...c.volatiles.keys()].map((v) => this.data.volatiles.get(v)).find((d) => d?.suppressesItem) : undefined;
    if (stops) return `${stops.name} keeps items from working on ${c.name}!`;
    // nothing but a scent reaches a creature in Hyper Mode
    if (use?.calms || c.ref.hyper || this.hyperOf(c)) return use?.calms && (c.ref.hyper || this.hyperOf(c)) ? null : NO_EFFECT;
    if (this.deafTo(c, item)) return NO_EFFECT;
    if (item.heal && !medicineFails(item, c.ref, this.asPatient(c), moveIndex)) return null;
    if (use && c.isActive && !c.fainted) {
      const way = c.hooks.statChangeMultiplier ?? 1;
      if (use.stats && (Object.entries(use.stats) as [BoostKey, number][]).some(([k, n]) => (n * way > 0 ? c.boosts[k] < 6 : c.boosts[k] > -6))) return null;
      if (use.volatile && !c.volatiles.has(use.volatile)) return null;
      if (use.sideCondition && !side.conditions.has(use.sideCondition)) return null;
    }
    return NO_EFFECT;
  },
  /** user's trainer uses something from the bag in place of user's turn. */
  useItem(user: BattleCreature, itemId: Id, partyIndex: number, moveIndex?: number): void {
    const item = this.data.getItem(itemId), use = item.inBattle, side = this.ownSide(user);
    this.msg(`${this.trainerName(user)} used ${one(item.name)}!`);
    // things may have changed since it was picked
    const why = this.itemFails(user, itemId, partyIndex, moveIndex);
    const own = this.teamOf(user).items;
    if (why) { this.msg(why); if (user.mine) this.unused.push(itemId); return; }
    if (!user.mine && !item.reusable) own.splice(own.indexOf(itemId), 1);
    if (use?.escape) { this.msg("You got away safely!"); this.fled = true; this.finish(); return; }
    if (use?.wakesAll) {
      for (const c of this.allActive()) if (c.status === "slp" && !this.deafTo(c, item)) { c.status = null; c.sleepTurns = 0; }
      this.msg("The tune woke everyone up!");
      return;
    }
    const c = side.party[partyIndex];
    if (use?.calms) { c.ref.hyper = false; this.calmDown(c, "{name} calmed down."); }
    if (item.heal) {
      const patient = this.asPatient(c), back = c.fainted && side.active.includes(c);
      const lines = takeMedicine(this.data, item, c.ref, c.name, patient, moveIndex);
      if (back) c.resetOnSwitchOut();
      for (const line of lines) this.msg(line);
      if (back) this.comeBack(c);
      else if (c.isActive) {
        for (const v of item.heal.cureVolatiles ?? []) if (c.volatiles.has(v)) this.endVolatile(c, v);
        this.checkThreshold(c);
      }
    } else if (item.friendship) changeFriendship(this.data, c.ref, item.friendship[friendshipOf(c.ref) < 100 ? 0 : friendshipOf(c.ref) < 200 ? 1 : 2]);
    if (use?.stats) this.boost(c, use.stats);
    if (use?.volatile) this.addVolatile(c, c, use.volatile);
    if (use?.sideCondition) this.raiseSide(c, use.sideCondition, this.data.sideConditions.get(use.sideCondition)!.defaultTurns);
  },
  /** A creature that was brought back while it still had its place on the field (doubles) comes in again, and sits out what it had chosen. */
  comeBack(c: BattleCreature): void {
    const q = this.turnQueue ?? [];
    for (let i = q.length - 1; i > this.turnPos; i--) if (q[i].c === c) q.splice(i, 1);
    this.disguise(c);
    this.onEntry(c);
  },
  /** Items the player chose whose turn never came, because the battle was over first. */
  returnItems(): void {
    for (const { a, c } of (this.turnQueue ?? []).slice(this.turnPos)) if (c.mine && (a.kind === "item" || a.kind === "capture")) this.unused.push(a.itemId);
  },

  /** Whom a ball thrown there reaches: the creature aimed at, or one that still stands. */
  ballTarget(user: BattleCreature, at?: SlotRef): BattleCreature | undefined {
    const foes = this.foeSide(user).active, aimed = at ? foes[at.slot] : undefined;
    return aimed && !aimed.fainted ? aimed : foes.find((f): f is BattleCreature => !!f && !f.fainted);
  },
  ballFails(user: BattleCreature, at?: SlotRef): string | null {
    const t = this.ballTarget(user, at);
    if (!t) return "There is nothing to catch!";
    if (!this.opts.wild) {
      if (!this.opts.snags || !t.ref.shadow) return "You can't capture another trainer's creature!";
      if (this.teamOf(t).trainer?.noSnagging) return "Something keeps you from throwing it!";
    } else if (this.foeSide(user).active.filter((f) => f && !f.fainted).length > 1) return "You can't take aim while there are two of them!";
    if (this.hiddenIn(t)) return "You can't take aim at something out of sight!";
    if (t.helper || (t.boss && !t.boss.capturable)) return "It can't be caught!";
    if (t.shields > 0) return `${t.name} is shielded and can't be caught yet!`;
    return null;
  },
  /** The battle takes place somewhere like this: the map says so, or the field that is up. */
  placeIs(place: string): boolean { return !!this.opts.places?.includes(place) || this.fieldParts().some((p) => p.mods.places?.includes(place)); },
  /** Someone in its evolution family evolves with this item. */
  familyUses(id: Id, itemId: Id): boolean {
    const family = new Set<Id>([id]);
    for (let grew = true; grew;) {
      grew = false;
      for (const s of this.data.species.values()) for (const e of s.evolutions ?? []) if (family.has(s.id) !== family.has(e.to)) { family.add(s.id); family.add(e.to); grew = true; }
    }
    return [...family].some((f) => (this.data.species.get(f)?.evolutions ?? []).some((e) => e.item === itemId));
  },
  captureRuleFits(r: CaptureRule, user: BattleCreature, t: BattleCreature): boolean {
    const own = this.ownSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted), level = t.ref.level;
    if (r.types && !r.types.some((x) => t.types.includes(x))) return false;
    if (r.species && !t.isOf(r.species)) return false;
    if (r.status && !(t.status && r.status.includes(t.status))) return false;
    if (r.untilTurn !== undefined && this.turn > r.untilTurn) return false;
    if (r.maxLevel !== undefined && level > r.maxLevel) return false;
    if (r.levelRatio !== undefined && !own.some((c) => (r.levelRatio! > 1 ? c.ref.level >= level * r.levelRatio! : c.ref.level > level))) return false;
    if (r.baseSpeed !== undefined && this.data.getSpecies(t.ref.speciesId).baseStats.spe < r.baseSpeed) return false;
    if (r.owned && !this.opts.caught?.includes(t.rootId)) return false;
    if (r.place && !this.placeIs(r.place)) return false;
    if (r.mate && !own.some((c) => c.rootId === t.rootId && c.ref.gender !== t.ref.gender && c.ref.gender !== "N" && t.ref.gender !== "N")) return false;
    return !r.evolvesWith || this.familyUses(t.ref.speciesId, r.evolvesWith);
  },
  /** How many times easier the ball makes it to catch t. */
  ballTimes(ball: CaptureDef, user: BattleCreature, t: BattleCreature): number {
    const r = ball.when?.find((x) => this.captureRuleFits(x, user, t));
    if (!r) return ball.rate;
    if (r.perTurn) return Math.min(r.max ?? 255, 1 + r.perTurn * Math.max(0, this.turn - 1));
    if (r.perLevelBelow) return Math.max(1, (r.perLevelBelow - t.ref.level) / 10);
    return r.times ?? 1;
  },
  /** How easily t is caught with this ball as things are, from 1 to 255 (certain) or more. */
  captureValue(user: BattleCreature, itemId: Id, t: BattleCreature): number {
    const ball = this.data.getItem(itemId).capture!, sp = this.data.getSpecies(t.ref.speciesId);
    let rate = this.trainerMon(t)?.catchRate ?? sp.catchRate ?? this.data.getSpecies(rootSpecies(this.data.species, sp.id)).catchRate ?? 45;
    // some creatures shake off every ball that wasn't made for them (Ultra Beasts)
    if (sp.caughtWith && sp.caughtWith !== itemId) rate = rate / 10;
    else {
      rate = rate * this.ballTimes(ball, user, t) + (ball.byWeight?.find((w) => this.weightOf(t) >= w.from * 10)?.add ?? 0);
      if (ball.cap) rate = Math.max(1, Math.min(ball.cap, rate));
    }
    const whole = 3 * t.maxHp;
    let x = ((whole - 2 * t.hp) * rate) / whole;
    if (t.status) x = x * (t.status === "slp" || t.status === "frz" ? 2.5 : 1.5);
    return ball.sure ? 255 : Math.max(1, Math.floor(x));
  },
  /** The chance of one shake, out of 65536, and of a critical capture (one shake decides), out of 256. */
  captureOdds(value: number): { shake: number; critical: number } {
    // (255 / value) to the power of 3/16, by way of square roots
    const r = Math.sqrt(Math.sqrt(Math.sqrt(Math.sqrt(255 / value)))), known = this.opts.caught?.length ?? 0;
    const practice = PRACTICE.find(([n]) => known > n)?.[1] ?? 0;
    return { shake: Math.floor(65536 / (r * r * r)), critical: Math.floor((value * practice * (this.opts.criticalCapture ?? 1)) / 12) };
  },
  /** The chance (0 to 1) that this ball catches t now, as far as the throw itself goes. */
  captureChance(user: BattleCreature, itemId: Id, t: BattleCreature): number {
    const value = this.captureValue(user, itemId, t);
    if (value >= 255) return 1;
    const { shake, critical } = this.captureOdds(value), p = shake / 65536, c = Math.min(1, critical / 256);
    return c * p + (1 - c) * p * p * p * p;
  },
  tryCapture(user: BattleCreature, itemId: Id, at?: SlotRef): void {
    const why = this.ballFails(user, at);
    if (why) { this.msg(why); this.unused.push(itemId); return; }
    const t = this.ballTarget(user, at)!, value = this.captureValue(user, itemId, t);
    let shakes = 4, critical = false;
    if (value < 255) {
      const odds = this.captureOdds(value);
      critical = odds.critical > 0 && randInt(this.rng, 0, 255) < odds.critical;
      const rounds = critical ? 1 : 4;
      shakes = 0;
      while (shakes < rounds && randInt(this.rng, 0, 65535) < odds.shake) shakes++;
      if (critical) shakes = shakes ? 4 : 0;
    }
    this.thrown = { itemId, at: t, shakes, critical };
    this.msg(`You threw ${one(this.data.getItem(itemId).name)}!`);
    if (critical) this.msg("It's a critical capture!");
    if (shakes === 4) this.getCaught(t, itemId);
    else { this.msg(BROKE_FREE[shakes]); this.failedBall ??= itemId; }
    this.thrown = null;
  },
  /** The ball has closed for good: t leaves its side, and the player's party learns from it as if it had been beaten. */
  getCaught(t: BattleCreature, itemId: Id): void {
    const ball = this.data.getItem(itemId).capture!, side = this.sides[t.side];
    this.msg(`Caught! ${t.name.replace("Foe ", "")} joined you.`);
    this.awardExp(t);
    t.taken = true;
    const over = !side.party.some((c) => c.able);
    if (!over) {
      this.primalCheck(t);
      this.freeCarried(t, true);
      this.endGas(t, this.gasOf(t));
      this.releaseHeld(t);
    }
    t.carriedBy = null;
    t.ref.item = t.item; // a knocked-off or used-up item stays gone
    this.asItself(t);
    t.resetOnSwitchOut();
    side.active[side.active.indexOf(t)] = null;
    if (t.boss) this.releaseBoss(t);
    t.ref.ball = itemId;
    if (ball.heals) healCreature(this.data, t.ref);
    if (ball.friendship !== undefined) t.ref.friendship = ball.friendship;
    if (ball.shiny) t.ref.shiny = true;
    this.caught.push(t.ref);
    if (over && this.opts.wild) { this.finish(); this.winner = 0; }
  },
  /** A caught boss keeps its level and nickname but loses battle-only boss changes. */
  releaseBoss(c: BattleCreature) {
    if (c.originalMoves) c.ref.moves = c.originalMoves;
    c.ref.item = null;
    c.ref.evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    c.ref.hp = Math.min(c.ref.hp, calcStats(this.data, c.ref).hp);
  },
  /** instead: in place of sending somebody out for the one that went down. Nothing holds the player back then, and it isn't counted. */
  tryRun(c: BattleCreature, instead = false) {
    if (!this.opts.wild) { this.msg("There's no running from a trainer battle!"); return; }
    if (this.isBossBattle) { this.msg("You can't run from this fight!"); return; }
    const sure = !instead && (!!c.hooks.alwaysEscape || !!this.heldOf(c)?.alwaysEscape);
    if (!instead && !sure && !this.canSwitchOut(c)) { this.msg("Can't escape!"); return; }
    // the games' escape formula: faster than every foe always escapes; otherwise odds grow with each failed attempt
    const own = this.speed(c), foes = this.sides[1].active.filter((x): x is BattleCreature => !!x && !x.fainted), fastest = Math.max(0, ...foes.map((x) => this.speed(x)));
    const odds = Math.floor((own * 128) / Math.max(1, fastest)) + 30 * this.runAttempts;
    if (!instead) this.runAttempts++;
    if (!foes.length || sure || own >= fastest || odds > 255 || randInt(this.rng, 0, 255) < odds) {
      this.msg("Got away safely!"); this.fled = true; this.finish();
    } else this.msg("Couldn't get away!");
  },
  /** Against wild creatures the player may run instead of sending somebody out for the one that went down at this place. */
  canRunInstead(slot: number): boolean {
    return !!this.opts.wild && !this.isBossBattle && !this.ended && !this.triedToRun && !!this.sides[0].active[slot]?.fainted;
  },
  /** If it fails, somebody has to come in. */
  runInstead(slot: number): void {
    const c = this.sides[0].active[slot];
    if (!c || !this.canRunInstead(slot)) throw new Error("Can't run now");
    this.triedToRun = true;
    this.tryRun(c, true);
    if (this.ended) this.returnItems();
  },
});
