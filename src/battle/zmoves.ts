/** Z-Moves: what a crystal makes of its holder's moves, and what its power adds to a status move. */
import type { Id, ItemDef, MoveDef } from "../core/types";
import type { BattleCreature } from "./creature";
import type { Action } from "./types";
import { part } from "./util";

/** The power of a Z-Move by that of the damaging move it comes from: [from this power up, power]. */
const Z_POWER: [number, number][] = [[140, 200], [130, 195], [120, 190], [110, 185], [100, 180], [90, 175], [80, 160], [70, 140], [60, 120], [0, 100]];

export const zmoves = part({
  crystalOf(c: BattleCreature): ItemDef["zCrystal"] { return c.item ? this.data.items.get(c.item)?.zCrystal : undefined; },
  /** What c's move number i becomes with the crystal it holds (a crystal with moves of its own: number i of those), or null. */
  zForm(c: BattleCreature, i: number): MoveDef | null {
    const z = this.crystalOf(c);
    if (!z) return null;
    if (z.moves) return z.moves[i] ? this.fieldMove(this.data.getMove(z.moves[i])) : null;
    const slot = c.ref.moves[i];
    if (!slot || slot.pp <= 0) return null;
    const m = this.data.getMove(slot.id);
    if (z.from) return z.move && m.id === z.from && z.species?.includes(c.formId) ? this.fieldMove(this.data.getMove(z.move)) : null;
    if ((c.ref.moveTypes?.[m.id] ?? m.type) !== z.type) return null;
    if (m.category === "status") return { ...this.fieldMove(m), isZ: true, name: `Z-${m.name}` };
    // one that takes its type from the weather goes by the type it has right now
    return this.asZ(m, (m.typeByField?.weather ? this.typeFromField(c, m) : undefined) ?? z.type!);
  },
  /** The Z-Move of a type with the power and category it gets from a damaging move, or null if no crystal knows one. */
  asZ(move: MoveDef, type: string): MoveDef | null {
    const base = this.data.getMove(move.id);
    let id: Id | undefined;
    for (const it of this.data.items.values()) if (it.zCrystal?.type === type && it.zCrystal.move) id = it.zCrystal.move;
    if (!id) return null;
    return { ...this.fieldMove(this.data.getMove(id)), category: base.category, power: base.zPower ?? Z_POWER.find(([from]) => base.power >= from)![1] };
  },
  /** c's side still has its Z-Move, and c can make one of its move number i. Not if all it could do otherwise is struggle. */
  canZ(c: BattleCreature, i: number): boolean {
    return !this.ownSide(c).zUsed && !c.noChoice && !!this.crystalOf(c) && this.validMoves(c).length > 0 && !!this.zForm(c, i);
  },
  /** The Z-Move this action stands for, or null. */
  zMoveOf(c: BattleCreature, a: Extract<Action, { kind: "move" }>): MoveDef | null {
    return a.z && !this.ownSide(c).zUsed ? this.zForm(c, a.moveIndex) : null;
  },
  /** The crystal's power is let loose: gone for the rest of the battle, whatever comes of the move. */
  unleash(c: BattleCreature): void {
    this.breakIllusion(c);
    this.ownSide(c).zUsed = true;
    this.msg(`${c.name} unleashed its full power with the ${this.data.getItem(c.item!).name}!`);
  },
  /** What the crystal's power does for the user of a status move, before the move itself gets going. How that goes says nothing about the move. */
  zBonus(c: BattleCreature, move: MoveDef): void {
    const said = this.failSaid, missed = this.effectMissed;
    for (const e of move.zEffects ?? []) {
      if ((e.userTypes && !e.userTypes.some((t) => c.types.includes(t))) || e.notUserTypes?.some((t) => c.types.includes(t))) continue;
      if (e.stats) this.boost(c, e.stats, c, false, true);
      if (e.resetsLowered && Object.values(c.boosts).some((n) => n < 0)) {
        for (const k of Object.keys(c.boosts) as (keyof typeof c.boosts)[]) if (c.boosts[k] < 0) c.boosts[k] = 0;
        this.msg(`${c.name}'s lowered stats returned to normal!`);
      }
      if (e.heals && c.hp < c.maxHp) { c.hp = c.maxHp; this.msg(`${c.name}'s HP was fully restored!`); }
      if (e.healsNext) this.healingWishes.push({ side: c.side, slot: this.sides[c.side].active.indexOf(c), restorePp: false, message: "{name}'s HP was fully restored!", hpOnly: true });
      if (e.volatile && !c.volatiles.has(e.volatile) && !e.unlessHas?.some((v) => c.volatiles.has(v))) this.addVolatile(c, c, e.volatile);
    }
    this.failSaid = said;
    this.effectMissed = missed;
  },
});
