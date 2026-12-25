/** Shadow creatures in battle: Hyper Mode, orders they take no notice of, and the trainer's call. */
import { chance, randInt } from "../core/rng";
import type { MoveDef, VolatileDef } from "../core/types";
import type { BattleCreature } from "./creature";
import { part } from "./util";

/** What a creature does instead when it won't listen at all. */
const REFUSALS = ["{name} won't obey!", "{name} turned away!", "{name} is loafing around!", "{name} pretended not to notice!"];

export const shadow = part({
  /** The rules of Hyper Mode, if c is in it. */
  hyperOf(c: BattleCreature): VolatileDef["hyper"] {
    const mode = this.data.typechart.shadow?.mode;
    return mode && !c.fainted && c.volatiles.has(mode) ? this.data.volatiles.get(mode)?.hyper : undefined;
  },
  /** c has just used a move of this type: a Shadow creature may get carried away by its own Shadow moves. */
  stirUp(c: BattleCreature, type: string): void {
    const dark = this.data.typechart.shadow, mode = dark?.mode;
    if (!mode || type !== dark!.type || !c.ref.shadow || c.fainted || !c.isActive || this.ended || c.volatiles.has(mode)) return;
    if (!chance(this.rng, this.data.volatiles.get(mode)?.hyper?.chance ?? 0)) return;
    this.addVolatile(c, c, mode);
    c.ref.hyper = c.volatiles.has(mode);
  },
  /** One that was still in Hyper Mode after its last battle comes in that way. */
  stillStirred(c: BattleCreature): void {
    const mode = this.data.typechart.shadow?.mode;
    if (c.ref.hyper && mode) c.volatiles.set(mode, -1);
  },
  calmDown(c: BattleCreature, message: string): void {
    const mode = this.data.typechart.shadow?.mode;
    if (mode) { c.volatiles.delete(mode); c.volatileSource.delete(mode); }
    c.ref.hyper = false;
    this.msg(message.replaceAll("{name}", c.name));
  },
  /** End of the turn: Hyper Mode takes its toll on a creature that was told to use a move. Nothing prevents that. */
  hyperCosts(c: BattleCreature): void {
    const h = this.hyperOf(c), n = h ? Math.floor(c.maxHp / h.costsOneIn) : 0;
    if (n <= 0 || this.chosen.get(c)?.kind !== "move") return;
    this.applyDamage(c, n);
    this.msg(h!.costMessage.replaceAll("{name}", c.name));
  },
  hyperPasses(c: BattleCreature): void {
    const h = this.hyperOf(c);
    if (!h) return;
    if (chance(this.rng, h.passes)) this.calmDown(c, h.passMessage);
    else this.msg(h.stayMessage.replaceAll("{name}", c.name));
  },
  /**
   * c is about to do as it was told. In Hyper Mode the player's creature often won't, unless it is a Shadow move or it is in the middle of something.
   * False if it does nothing after all; it may also have picked another of its moves itself (ownWill).
   */
  obeys(c: BattleCreature, move: MoveDef): boolean {
    const h = this.hyperOf(c);
    if (!h || c.side !== 0 || c.locked || move.type === this.data.typechart.shadow!.type || chance(this.rng, h.obeys)) return true;
    if (c.status === "slp" && (move.callsMove?.whileAsleep || move.asleepOnly)) { this.msg(`${c.name} ignored orders and kept sleeping!`); return false; }
    const upTo = this.levelCap, level = c.ref.level;
    if (Math.floor(((level + upTo) * randInt(this.rng, 0, 255)) / 256) < upTo) {
      this.msg(`${c.name} ignored orders!`);
      const others = this.validMoves(c).filter((i) => c.ref.moves[i].id !== move.id);
      if (!others.length) return false;
      this.ownWill = others[randInt(this.rng, 0, others.length - 1)];
      return true;
    }
    // the further above that level it is, the more likely it dozes off or hurts itself
    const over = level - upTo, r = randInt(this.rng, 0, 255);
    if (r < over && !c.status && !this.statusImmune(c, "slp", c) && !this.statusShield(c, "slp")) {
      this.msg(`${c.name} began to nap!`);
      this.inflictStatus(c, "slp");
    } else if (r - over < over && r >= over && c.status !== "slp") {
      this.msg(`${c.name} won't obey! It hurt itself in its confusion!`);
      this.applyDamage(c, this.selfHitDamage(c, 40, randInt(this.rng, 0, 15)), { selfHit: true });
    } else this.msg(REFUSALS[randInt(this.rng, 0, REFUSALS.length - 1)].replaceAll("{name}", c.name));
    return false;
  },
  /** The trainer calls out to c: that brings a Shadow creature out of Hyper Mode, wakes one that is asleep, and otherwise sharpens its aim. */
  callOut(c: BattleCreature): void {
    const h = this.hyperOf(c);
    this.msg(`${c.side === 0 ? "You" : this.sides[1].trainer?.name ?? "The foe"} called out to ${c.name}!`);
    if (h) this.calmDown(c, h.callMessage);
    else if (c.ref.shadow) this.msg("But nothing happened!");
    else if (c.status === "slp") { c.status = null; c.sleepTurns = 0; this.msg(`${c.name} woke up!`); }
    else if (c.boosts.acc < 6) this.boost(c, { acc: 1 });
    else this.msg("But nothing happened!");
  },
});
