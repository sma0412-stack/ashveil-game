import type { GameData } from "./data";
import type { Id, ItemDef, StatKey } from "./types";
import type { Rng } from "./rng";
import { type Creature, EV_STAT_MAX, EV_TOTAL_MAX, STAT_KEYS, displayName, expForLevel, gainExp, maxHp, replaceMove } from "./creature";

/**
 * What creatures can do between battles to get ready for the next one: remember moves, learn from tablets, catch up with the others, train.
 * (cpp/src/training.cpp has the same rules.)
 */

/** Somebody who catches up stays this many levels below the strongest. */
export const CATCH_UP_GAP = 2;

/**
 * The moves a creature can be reminded of: what its species learns up to its level, and with `inherited` also what its line hands down (egg
 * moves). Not the ones it knows.
 */
export function rememberable(data: GameData, c: Creature, inherited = false): Id[] {
  const out: Id[] = [];
  if (c.shadow) return out;
  const add = (id: Id): void => { if (data.moves.has(id) && !out.includes(id) && !c.moves.some((m) => m.id === id)) out.push(id); };
  for (const l of data.getSpecies(c.speciesId).learnset) if (l.level <= c.level) add(l.move);
  if (inherited) for (const t of data.teachableMoves(c.speciesId)) if (t.method === "egg") add(t.move);
  return out;
}

/** Why a tablet can't teach this creature its move, or null if it can: tablets hold what a species learns by machine, tutor or level. */
export function tabletFails(data: GameData, c: Creature, move: Id): string | null {
  const name = displayName(data, c), mv = data.getMove(move).name;
  if (c.moves.some((m) => m.id === move)) return `${name} already knows ${mv}.`;
  const able = data.teachableMoves(c.speciesId).some((t) => t.move === move && t.method !== "egg") || data.getSpecies(c.speciesId).learnset.some((l) => l.move === move);
  return able && !c.shadow ? null : `${name} can't learn ${mv}.`;
}

/** Teaches a move, in place of the one at `forget` when there are four already. False if that isn't possible. */
export function learnMove(data: GameData, c: Creature, move: Id, forget = -1): boolean {
  if (c.shadow || c.moves.some((m) => m.id === move)) return false;
  if (c.moves.length >= 4) return replaceMove(data, c, forget, move);
  const mv = data.getMove(move);
  c.moves.push({ id: mv.id, pp: mv.pp, maxPp: mv.pp });
  return true;
}

/** Brings a creature up to a level, with everything that growing brings (moves learned, moves offered). Never down, never above the cap. */
export function catchUp(data: GameData, c: Creature, level: number, levelCap: number): { levelsGained: number; learned: Id[]; offered: Id[] } {
  const fainted = c.hp <= 0, r = gainExp(data, c, Math.max(0, expForLevel(Math.min(level, levelCap)) - c.exp), levelCap);
  if (fainted) c.hp = 0; // growing doesn't wake it
  return r;
}

/** Sets how much a creature is trained in one stat, in steps of four and within the caps (252 in one, 510 in all). Returns what it has then. */
export function train(data: GameData, c: Creature, stat: StatKey, value: number): number {
  if (c.shadow) return c.evs[stat];
  const others = STAT_KEYS.reduce((s, k) => s + (k === stat ? 0 : c.evs[k]), 0), before = maxHp(data, c);
  c.evs[stat] = Math.floor(Math.max(0, Math.min(value, EV_STAT_MAX, EV_TOTAL_MAX - others)) / 4) * 4;
  const after = maxHp(data, c);
  if (c.hp > 0) c.hp = Math.max(1, Math.min(after, c.hp + after - before));
  return c.evs[stat];
}

/** What an ability item makes of a creature's ability, or null if it does nothing for it. */
export function newAbility(data: GameData, c: Creature, item: ItemDef): Id | null {
  const sp = data.getSpecies(c.speciesId), hidden = sp.hiddenAbility;
  if (item.changesAbility === "hidden") return hidden && c.ability !== hidden ? hidden : null;
  const at = sp.abilities.indexOf(c.ability);
  return item.changesAbility && at >= 0 && sp.abilities.length > 1 ? sp.abilities[(at + 1) % sp.abilities.length] : null;
}

/** A wild creature has one of its species' ordinary abilities, once in a while the hidden one. */
export function wildAbility(data: GameData, speciesId: Id, rng: Rng): Id {
  const sp = data.getSpecies(speciesId), chance = data.progression.wildHiddenAbility ?? 0;
  if (sp.hiddenAbility && chance > 0 && rng.next() < chance) return sp.hiddenAbility;
  return sp.abilities[sp.abilities.length > 1 ? Math.floor(rng.next() * sp.abilities.length) : 0];
}
