import type { BoostKey } from "../core/types";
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
