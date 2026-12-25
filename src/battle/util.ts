import type { AbilityHooks, BoostKey, MoveDef } from "../core/types";
import type { Battle } from "./battle";

/**
 * The Battle class is spread over several files by topic. Each file exports one group of methods wrapped in part(), which only
 * tells TypeScript that `this` is the Battle; battle.ts puts all the groups on the class.
 */
export const part = <T>(methods: T & ThisType<Battle>): T => methods;

export type StatChanges = Partial<Record<BoostKey, number>>;
export const BOOST_KEYS: BoostKey[] = ["atk", "def", "spa", "spd", "spe", "acc", "eva"];

/** Truncation as the games do it (toward zero, 32-bit). */
export const tr = (n: number) => Math.trunc(n);
/** Applies a multiplier the way the games do: as a 4096-based fraction, rounding exact halves down. */
export function modify(value: number, mult: number): number {
  const m = Math.round(mult * 4096);
  return tr((tr(value * m) + 2048 - 1) / 4096);
}

/** Several multipliers on one value are first chained together, rounding to the nearest 1/4096 each time, and then applied once. A chain starts at ONE. */
export const ONE = 4096;
export const link = (chain: number, mult: number) => Math.floor((chain * Math.round(mult * 4096) + 2048) / 4096);
export const applyChain = (value: number, chain: number) => (chain === ONE ? value : tr((tr(value * chain) + 2047) / 4096));

/** Two sets of stat changes added together; undefined when neither is given. */
export const addStats = (a: StatChanges | undefined, b: StatChanges | undefined): StatChanges | undefined => {
  if (!a || !b) return a ?? b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b) as [BoostKey, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
};
/** What an ability that does nothing now comes to. */
export const NO_HOOKS: AbilityHooks = {};
/** Two sets of hooks put together: lists follow each other, critical-hit stages add up, something that holds outright stays so, and in anything else `more` wins. */
export function joinHooks(base: AbilityHooks, more: AbilityHooks): AbilityHooks {
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(more)) {
    const was = out[k];
    if (was === true && typeof v !== "boolean") continue;
    out[k] = Array.isArray(v) && Array.isArray(was) ? [...(was as unknown[]), ...(v as unknown[])] : k === "critStage" && was !== undefined ? (was as number) + (v as number) : v;
  }
  return out as AbilityHooks;
}
/** next: told to act right away (After You); call: the trainer's call; leave: switching and running; last: told to wait (Quash). */
export const ORDER = { next: 3, call: 102, leave: 103, item: 104, mode: 110, mega: 111, tera: 112, ready: 113, move: 200, last: 201 };
/** Alternate names accepted for engine volatiles. */
export const VOLATILE_ALIASES: Record<string, string> = { attract: "infatuation" };
/** Volatiles a boss clears with `clearVolatiles: true`. Data can name any others explicitly. */
export const NEGATIVE_VOLATILES = ["infatuation", "torment", "trapped"];
/** How stat names read in battle messages, as in the games. */
export const STAT_LABEL: Record<BoostKey, string> = { atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed", acc: "accuracy", eva: "evasiveness" };
export const zeroBoosts = () => Object.fromEntries(BOOST_KEYS.map((k) => [k, 0])) as Record<BoostKey, number>;
/**
 * Used when a creature has no usable move. Typeless, so neutral against everything.
 * A moves.json entry with id "__fallback" overrides this built-in version.
 */
export const FALLBACK_MOVE: MoveDef = {
  id: "__fallback", name: "Frantic Swipe", type: "???", category: "physical", power: 50, accuracy: null, pp: 1,
  priority: 0, target: "randomFoe", critRate: 0, multiHit: null, flags: ["contact", "protect"],
  onHitEffects: [{ type: "recoil", percentOfMaxHp: 0.25, direct: true }],
};
