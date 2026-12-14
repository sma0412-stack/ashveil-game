import { join } from "node:path";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { GameData } from "../src/core/data";
import { createCreature, type Creature } from "../src/core/creature";
import { ScriptedRng, type Rng } from "../src/core/rng";
import { Battle, type BattleOptions, type BattleCreature } from "../src/battle/battle";
import type { Id } from "../src/core/types";

// Engine tests run against a frozen copy of the mock data so replacing ./data with
// real region content never breaks them. tests/data-integrity.test.ts checks ./data itself.
export const FIXTURE_DIR = join(__dirname, "fixtures", "data");
let cache: Promise<GameData> | null = null;
/** Fresh, independent copy each call is not needed: tests never mutate GameData. */
export const fixtureData = () => (cache ??= loadGameDataFromDir(FIXTURE_DIR));

export function mon(data: GameData, speciesId: Id, level = 50, o: Partial<Parameters<typeof createCreature>[1]> = {}): Creature {
  return createCreature(data, { speciesId, level, rng: new ScriptedRng([], 0.5), nature: "hardy", gender: "M", ...o });
}

/** Battle with an RNG that, by default, always hits, never crits and rolls max damage. */
export function battle(data: GameData, p0: Creature[], p1: Creature[], o: Partial<BattleOptions> = {}, rng: Rng = new ScriptedRng()) {
  const b = new Battle(data, p0, p1, { format: "singles", rng, ...o });
  b.start();
  return b;
}

export const active = (b: Battle, side: 0 | 1, slot = 0) => b.sides[side].active[slot] as BattleCreature;
export const moveIdx = (c: BattleCreature, moveId: Id) => {
  const i = c.ref.moves.findIndex((m) => m.id === moveId);
  if (i < 0) throw new Error(`creature lacks move ${moveId}`);
  return i;
};

/** Applies multipliers one at a time with flooring, the way the engine does. */
export function applyMods(base: number, mods: number[]) {
  return mods.reduce((d, m) => Math.floor(d * m), base);
}
/** Stat formula reference (non-HP). */
export const refStat = (base: number, level: number, iv = 31, ev = 0, nat = 1) =>
  Math.floor((Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + 5) * nat);
export const refHp = (base: number, level: number, iv = 31, ev = 0) =>
  Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100) + level + 10;
