/** What medicine from the bag does to a creature, in battle or outside it. */
import { type Creature, changeFriendship, friendshipOf, maxHp } from "./creature";
import type { GameData } from "./data";
import type { Id, ItemDef, MajorStatus } from "./types";

export const NO_EFFECT = "It won't have any effect.";
type MoveSlot = Creature["moves"][number];
/** What a creature's battle adds to it: its maximum HP there, the moves it has of its own, and its temporary conditions. */
export interface Patient { maxHp: number; moves: MoveSlot[]; conditions: string[] }

const cures = (item: ItemDef, status: MajorStatus | null) => {
  const c = item.heal!.cureStatus;
  return !!status && (Array.isArray(c) ? c.includes(status) : !!c);
};

/** Why this medicine would do nothing for c, as a line to show, or null if it helps. `move`: which of its moves is to get PP back. */
export function medicineFails(item: ItemDef, c: Creature, at: Patient, move?: number): string | null {
  const h = item.heal, down = c.hp <= 0;
  if (!h || down !== !!h.revive) return NO_EFFECT;
  if (down) return null;
  if ((h.hp || h.percent) && c.hp < at.maxHp) return null;
  if (cures(item, c.status) || h.cureVolatiles?.some((v) => at.conditions.includes(v))) return null;
  if (h.pp && at.moves.some((m, i) => (h.everyMove || i === move) && m.pp < m.maxPp)) return null;
  return NO_EFFECT;
}

/** Gives c the medicine and returns the lines about it. Temporary conditions are the battle's business. */
export function takeMedicine(data: GameData, item: ItemDef, c: Creature, name: string, at: Patient, move?: number): string[] {
  const h = item.heal!, lines: string[] = [];
  if (h.revive) {
    c.hp = Math.max(1, Math.floor(at.maxHp * (h.percent ?? 0.5)));
    c.status = null;
    lines.push(`${name} was revived!`);
  } else {
    const more = (h.hp ?? 0) + Math.floor(at.maxHp * (h.percent ?? 0));
    if (more > 0 && c.hp < at.maxHp) {
      c.hp = Math.min(at.maxHp, c.hp + more);
      lines.push(`${name}'s HP was restored.`);
    }
    if (cures(item, c.status)) {
      c.status = null;
      c.sleepTurns = 0;
      lines.push(`${name} was cured of its status!`);
    }
  }
  if (h.pp) {
    const low = at.moves.filter((m, i) => (h.everyMove || i === move) && m.pp < m.maxPp);
    for (const m of low) m.pp = h.pp === "all" ? m.maxPp : Math.min(m.maxPp, m.pp + h.pp);
    if (low.length) lines.push(`${name}'s PP was restored.`);
  }
  if (item.friendship) changeFriendship(data, c, item.friendship[friendshipOf(c) < 100 ? 0 : friendshipOf(c) < 200 ? 1 : 2]);
  return lines;
}

/** Medicine and scents used outside battle: the lines about it, or null if it would do nothing (nothing changes then). */
export function treat(data: GameData, itemId: Id, c: Creature, name: string, move?: number): string[] | null {
  const item = data.getItem(itemId), at: Patient = { maxHp: maxHp(data, c), moves: c.moves, conditions: [] };
  if (item.inBattle?.calms) {
    if (!c.hyper) return null;
    c.hyper = false;
    if (item.friendship) changeFriendship(data, c, item.friendship[friendshipOf(c) < 100 ? 0 : friendshipOf(c) < 200 ? 1 : 2]);
    return [`${name} calmed down.`];
  }
  if (c.hyper || medicineFails(item, c, at, move)) return null;
  return takeMedicine(data, item, c, name, at, move);
}
