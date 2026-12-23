import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { chooseActions } from "../src/battle/ai";
import type { MoveDef } from "../src/core/types";
import { battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves: a strong move that fails if the user is hit first, and a plain weaker one.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-focus", type: "Normal", category: "physical", power: 110, target: "normal", accuracy: 100, flags: [], onHitEffects: [], failsIfHit: { message: "lost focus" } } as never,
  { id: "t-plain", type: "Normal", category: "physical", power: 70, target: "normal", accuracy: 100, flags: [], onHitEffects: [] },
  { id: "t-poke", type: "Normal", category: "special", power: 40, target: "normal", accuracy: 100, flags: [], onHitEffects: [] },
];

describe("AI and moves that tend to fail", () => {
  it("prefers a reliable move over a stronger one that fails if the user is hit", async () => {
    const data = await loadGameDataFromDir(FIXTURE_DIR);
    for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-poke"] })], [mon(data, "3", 50, { moves: ["t-focus", "t-plain"] })]);
    b.sides[0].active[0]!.hp = b.sides[0].active[0]!.maxHp; // full HP so neither move is a KO
    const [a] = chooseActions(b, 1, 2);
    expect(a.kind === "move" && a.moveIndex).toBe(1);
  });
});
