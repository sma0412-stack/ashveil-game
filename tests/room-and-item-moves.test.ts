import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, PseudoDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented pseudo-weathers, items and moves. Fixture species: 1 Fire, 2 Water; move 1 is Fire special 60, 7 Normal physical 40.
const PSEUDO: PseudoDef[] = [
  { id: "t-null", name: "Null Room", defaultTurns: 5, suppressesItems: true },
  { id: "t-flip", name: "Flip Room", defaultTurns: 5, swapsDefenses: true },
  { id: "t-damp", name: "Damp", defaultTurns: 5, typePowerMultipliers: { Fire: 0.5 }, noToggle: true },
];
const ITEMS = [
  { id: "t-band", name: "Band", category: "held", held: { statMultipliers: { atk: 1.5 } } },
  { id: "t-snack", name: "Snack", category: "held", held: { berry: true, pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } } },
  { id: "t-orb", name: "Orb", category: "held", held: { species: ["2"], stuckTo: ["2"], powerBoost: { multiplier: 1.2 } } },
];
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("t-null", [{ type: "setPseudo", pseudo: "t-null" }], { target: "field" }),
  status("t-flip", [{ type: "setPseudo", pseudo: "t-flip" }], { target: "field" }),
  status("t-damp", [{ type: "setPseudo", pseudo: "t-damp" }], { target: "field" }),
  status("t-swap", [{ type: "swapItems" }]),
  status("t-corrode", [{ type: "removeItem" }]),
  status("t-recycle", [{ type: "restoreItem" }], { target: "self" }),
];

async function duel(myItem: string | null = null, foeItem: string | null = null, foe = "2") {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const p of PSEUDO) data.pseudo.set(p.id, p);
  for (const it of ITEMS) data.items.set(it.id, it as never);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["1", "7"], ability: "steady", item: myItem })],
    [mon(data, foe, 50, { moves: ["7"], ability: "steady", item: foeItem })], {}, new ScriptedRng([], 0.999));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};
const last = (b: { log: string[] }) => b.log[b.log.length - 1];

describe("room pseudo-weathers", () => {
  it("an item-suppressing room turns held items off, and using it again ends it", async () => {
    const { b, me } = await duel("t-band");
    const atk = b.stat(me, "atk");
    use(b, 0, "t-null");
    expect(b.heldOf(me)).toBeUndefined();
    expect(b.stat(me, "atk")).toBeLessThan(atk);
    use(b, 0, "t-null");
    expect(b.pseudo.has("t-null")).toBe(false);
    expect(b.stat(me, "atk")).toBe(atk);
  });

  it("a defense-swapping room trades raw Defense and Sp. Def but not their stages", async () => {
    const { b, me } = await duel();
    me.stats.def = 100; me.stats.spd = 50; me.boosts.def = 2;
    use(b, 0, "t-flip");
    expect(b.stat(me, "def")).toBe(100); // 50 raw at +2
    expect(b.stat(me, "spd")).toBe(100);
  });

  it("a type-weakening room cuts that type's power and can't be toggled off", async () => {
    const plain = await duel(null, null, "1");
    let hp = plain.foe.hp;
    use(plain.b, 0, "1");
    const full = hp - plain.foe.hp;
    const damp = await duel(null, null, "1");
    use(damp.b, 0, "t-damp");
    hp = damp.foe.hp;
    use(damp.b, 0, "1");
    expect(hp - damp.foe.hp).toBeLessThan(full * 0.6);
    use(damp.b, 0, "t-damp");
    expect(damp.b.pseudo.has("t-damp")).toBe(true);
  });
});

describe("item moves", () => {
  it("swaps items, and fails when neither holds one or an item is tied to its holder", async () => {
    const { b, me, foe } = await duel("t-band", "t-snack");
    use(b, 0, "t-swap");
    expect([me.item, foe.item]).toEqual(["t-snack", "t-band"]);
    expect(b.log).toContain(`${me.name} obtained Snack.`);
    const empty = await duel();
    use(empty.b, 0, "t-swap");
    expect(last(empty.b)).toBe("But it failed!");
    const tied = await duel("t-band", "t-orb");
    use(tied.b, 0, "t-swap");
    expect(last(tied.b)).toBe("But it failed!");
    expect(tied.foe.item).toBe("t-orb");
  });

  it("destroys the targets' items", async () => {
    const { b, foe } = await duel(null, "t-band");
    use(b, 0, "t-corrode");
    expect(foe.item).toBeNull();
  });

  it("gets back the last item used up, once", async () => {
    const { b, me } = await duel("t-snack");
    use(b, 0, "t-recycle");
    expect(last(b)).toBe("But it failed!"); // still holding it
    b.consumeItem(me);
    use(b, 0, "t-recycle");
    expect(me.item).toBe("t-snack");
    b.consumeItem(me);
    me.lastConsumed = null;
    use(b, 0, "t-recycle");
    expect(last(b)).toBe("But it failed!");
  });
});
