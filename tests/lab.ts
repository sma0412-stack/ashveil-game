import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, CrestDef, ItemDef, MoveDef, SideConditionDef, VolatileDef } from "../src/core/types";
import type { Battle } from "../src/battle/battle";
import type { Action, BattleOptions, SlotRef } from "../src/battle/types";
import { battle, FIXTURE_DIR, mon } from "./helpers";

/** Invented pieces for one test: they are added to a fresh copy of the fixture data. A move only needs what differs from a plain one. */
export interface LabParts {
  moves?: Record<string, Partial<MoveDef>>;
  abilities?: Record<string, AbilityHooks>;
  items?: Record<string, NonNullable<ItemDef["held"]>>;
  /** Things for the bag: medicine (heal), battle items (inBattle), orbs (capture). */
  bag?: Record<string, Partial<ItemDef>>;
  crests?: Record<string, CrestDef[]>;
  crystals?: Record<string, NonNullable<ItemDef["zCrystal"]>>;
  volatiles?: Record<string, Partial<VolatileDef>>;
  sides?: Record<string, Partial<SideConditionDef>>;
}
const PLAIN = { type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [] };
/** Always there: idle (does nothing), hit (60), touch (40, contact), beam (60, special), quick (40, priority 1), guard (protects). */
const BASICS: Record<string, Partial<MoveDef>> = {
  idle: { category: "status", target: "self" }, hit: { power: 60, flags: ["protect"] }, touch: { power: 40, flags: ["contact", "protect"] },
  beam: { power: 60, category: "special", flags: ["protect"] }, quick: { power: 40, priority: 1, flags: ["protect"] }, guard: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "protect" }] },
};
export async function lab(parts: LabParts = {}) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const [id, m] of Object.entries({ ...BASICS, ...parts.moves })) data.moves.set(id, { id, name: id, ...PLAIN, ...m } as never);
  for (const [id, hooks] of Object.entries({ none: {}, ...parts.abilities })) data.abilities.set(id, { id, name: id, hooks } as never);
  for (const [id, held] of Object.entries(parts.items ?? {})) data.items.set(id, { id, name: id, category: "held", held } as never);
  for (const [id, it] of Object.entries(parts.bag ?? {})) data.items.set(id, { id, name: id, category: it.capture ? "capture" : it.inBattle ? "battle" : "healing", ...it } as never);
  for (const [id, crest] of Object.entries(parts.crests ?? {})) data.items.set(id, { id, name: id, category: "held", crest } as never);
  for (const [id, zCrystal] of Object.entries(parts.crystals ?? {})) data.items.set(id, { id, name: id, category: "zCrystal", zCrystal } as never);
  const shield = { protect: { name: "Protect", startMessage: "{name} protected itself!", duration: 1, protect: {} } };
  for (const [id, v] of Object.entries({ ...shield, ...parts.volatiles })) data.volatiles.set(id, { id, name: id, ...(v as object) } as never);
  for (const [id, v] of Object.entries(parts.sides ?? {})) data.sideConditions.set(id, { id, name: id, ...v } as never);
  /** A creature: species, moves, then anything else createCreature takes. No ability unless given. */
  const one = (species: string, moves: string[], o: Parameters<typeof mon>[3] = {}) => mon(data, species, 50, { ability: "none", moves, ...o });
  return {
    data, one, singles: (a: Mon[], b: Mon[], o: Partial<BattleOptions> = {}) => battle(data, a, b, o),
    doubles: (a: Mon[], b: Mon[], o: Partial<BattleOptions> = {}) => battle(data, a, b, { format: "doubles", ...o }),
  };
}
type Mon = ReturnType<typeof mon>;

/** use(1) = move 1 in slot 0; use(0, 1, foe(1)) = move 0 of slot 1 at the foe in slot 1. */
export const use = (moveIndex: number, slot = 0, target?: SlotRef): Extract<Action, { kind: "move" }> => ({ kind: "move", slot, moveIndex, ...(target ? { target } : {}) });
/** Runs a turn and gives the lines it wrote. */
export function turn(b: Battle, a0: Action[], a1: Action[]): string[] {
  const from = b.log.length;
  b.runTurn(a0, a1);
  return b.log.slice(from);
}
export const at = (side: 0 | 1, slot = 0): SlotRef => ({ side, slot });
/** Where the first line matching each text stands, to compare orders; -1 = not there. */
export const order = (lines: string[], ...texts: string[]) => texts.map((t) => lines.findIndex((l) => l.includes(t)));
