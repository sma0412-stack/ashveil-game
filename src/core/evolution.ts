import type { GameData } from "./data";
import type { EvolutionDef, Id } from "./types";
import { type Creature, friendshipOf, maxHp } from "./creature";

/** What just happened to the creature: evolution methods only fire on their own trigger. */
export type EvoTrigger =
  | { kind: "levelUp"; switches?: Record<string, boolean> }
  | { kind: "item"; item: Id };

/** Returns the evolution that applies, or null. Uses the first matching entry in species order. */
export function findEvolution(data: GameData, c: Creature, trigger: EvoTrigger): EvolutionDef | null {
  if (c.shadow) return null;
  const held = c.item ? data.items.get(c.item)?.blocksEvolution : undefined;
  if (trigger.kind === "levelUp" && (held === true || (Array.isArray(held) && held.includes(c.speciesId)))) return null;
  for (const e of data.getSpecies(c.speciesId).evolutions) {
    if (!data.species.has(String(e.to)) || (e.natures && !e.natures.includes(c.nature)) || (e.gender && c.gender !== e.gender)) continue;
    if (e.knows && !c.moves.some((m) => m.id === e.knows)) continue;
    switch (e.method) {
      case "level":
      case "level_gender":
        if (trigger.kind === "levelUp" && c.level >= (e.level ?? 1)) return e;
        break;
      case "happiness":
        if (trigger.kind === "levelUp" && friendshipOf(c) >= (e.happiness ?? 220)) return e;
        break;
      case "item":
        if (trigger.kind === "item" && trigger.item === e.item) return e;
        break;
      case "flag":
        if (trigger.kind === "levelUp" && e.flag && trigger.switches?.[e.flag]) return e;
        break;
    }
  }
  return null;
}

/**
 * Evolves in place. Keeps damage taken (not HP %), keeps the ability slot (regular index or hidden),
 * and teaches the evolution move plus any level-0 learnset moves of the new species.
 * Returns the moves learned. A move that would be a fifth is added to `offered` for the player to decide.
 */
export function evolve(data: GameData, c: Creature, evo: EvolutionDef, offered: Id[] = []): Id[] {
  const from = data.getSpecies(c.speciesId);
  const to = data.getSpecies(String(evo.to));
  const damage = maxHp(data, c) - c.hp;
  const wasHidden = from.hiddenAbility && c.ability === from.hiddenAbility;
  const slot = Math.max(0, from.abilities.indexOf(c.ability));
  c.speciesId = to.id;
  if (wasHidden && to.hiddenAbility) c.ability = to.hiddenAbility;
  else if (from.abilities.includes(c.ability) || wasHidden) c.ability = to.abilities[Math.min(slot, to.abilities.length - 1)] ?? c.ability;
  if (to.genderLock) c.gender = to.genderLock;
  c.hp = Math.max(1, maxHp(data, c) - damage);

  const learned: Id[] = [];
  const teach = (id: Id) => {
    if (c.moves.some((m) => m.id === id) || !data.moves.has(id)) return;
    const mv = data.getMove(id);
    const entry = { id: mv.id, pp: mv.pp, maxPp: mv.pp };
    if (c.moves.length < 4) { c.moves.push(entry); learned.push(id); }
    else if (!offered.includes(id)) offered.push(id);
  };
  if (evo.onEvolveMove) teach(String(evo.onEvolveMove));
  for (const l of to.learnset) if (l.level === 0) teach(l.move);
  return learned;
}

/** Convenience: check and apply in one step. */
export function tryEvolve(data: GameData, c: Creature, trigger: EvoTrigger): { from: Id; to: Id; learned: Id[]; offered: Id[] } | null {
  const evo = findEvolution(data, c, trigger);
  if (!evo) return null;
  const from = c.speciesId;
  const offered: Id[] = [];
  const learned = evolve(data, c, evo, offered);
  return { from, to: c.speciesId, learned, offered };
}
