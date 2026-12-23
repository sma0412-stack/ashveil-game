import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves and items. Fixture: species 1 Fire, 2 Water, 3 Grass. Fire hits Grass for 2.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-toss", type: "Normal", category: "physical", power: 0, accuracy: null, target: "normal", flags: [], onHitEffects: [], flingsItem: true },
  { id: "t-gift", type: "Normal", category: "physical", power: 0, accuracy: null, target: "normal", flags: [], onHitEffects: [], naturalGift: true },
];
const ITEMS = [
  { id: "t-rock", name: "Rock", category: "held", held: {}, fling: { power: 90, status: "brn" } },
  { id: "t-plum", name: "Plum", category: "held", held: { berry: true, pinchHeal: { belowPercent: 0.5, amount: 10 } }, fling: { power: 10 }, naturalGift: { power: 80, type: "Fire" } },
  { id: "t-pebble", name: "Pebble", category: "held", held: {} },
];

async function duel(item: string | null) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const it of ITEMS) data.items.set(it.id, it as never);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["t-toss", "t-gift"], ability: "steady", item })],
    [mon(data, "3", 50, { moves: ["7"], ability: "steady" })], {}, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], i: number) => b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: i });

describe("moves that use the held item", () => {
  it("a toss throws the item with its power and status, and the item is gone", async () => {
    const { b, me, foe, data } = await duel("t-rock");
    expect(b.basePowerFor(me, foe, data.getMove("t-toss"))).toBe(90);
    use(b, 0);
    expect(foe.status).toBe("brn");
    expect(me.item).toBeNull();
    use(b, 0);
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });

  it("a thrown berry is eaten by the target", async () => {
    const { b, foe } = await duel("t-plum");
    foe.hp = 30;
    use(b, 0);
    expect(b.log).toContain(`${foe.name} ate the flung Plum!`);
  });

  it("an item with no throwing data can't be thrown", async () => {
    const { b, me } = await duel("t-pebble");
    use(b, 0);
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    expect(me.item).toBe("t-pebble");
  });

  it("a gift takes its type and power from the berry and uses it up", async () => {
    const { b, me, foe, data } = await duel("t-plum");
    expect(b.resolveMoveType(me, data.getMove("t-gift")).type).toBe("Fire");
    expect(b.basePowerFor(me, foe, data.getMove("t-gift"))).toBe(80);
    use(b, 1);
    expect(b.log).toContain("It's super effective!");
    expect(me.item).toBeNull();
  });
});
