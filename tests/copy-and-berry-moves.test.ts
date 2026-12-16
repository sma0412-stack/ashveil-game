import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented items, volatiles and moves. Fixture species: 1 Fire, 2 Water; move 1 is Fire special 60, 7 Normal physical 40.
const ITEMS = [
  { id: "t-snack", name: "Snack", category: "held", held: { berry: true, pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } } },
  { id: "t-zest", name: "Zest", category: "held", held: { berry: true, pinchStats: { belowPercent: 0.25, stats: { atk: 1 } } } },
  { id: "t-shard", name: "Shard", category: "held", held: { typeGem: { type: "Normal", multiplier: 1.3 } } },
  { id: "t-band", name: "Band", category: "held", held: { statMultipliers: { atk: 1.5 } } },
];
const VOLATILES: VolatileDef[] = [
  { id: "t-spite", name: "Spite", endMessage: "", endsOnOwnMove: true, faintDrainsPp: true },
  { id: "t-cheer", name: "Cheer", endMessage: "", critStage: 1, critStageIfTypes: { types: ["Fire"], stage: 2 } },
];
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("t-tea", [{ type: "eatBerries", message: "Snack time!" }], { target: "field" }),
  status("t-spite", [{ type: "volatile", volatile: "t-spite" }], { target: "self" }),
  status("t-cheer", [{ type: "volatile", volatile: "t-cheer", toAllies: true }], { target: "allySide" }),
  status("t-copy", [{ type: "copyMove" }]),
  status("t-draw", [{ type: "copyMove", permanent: true }]),
  { id: "t-bite", type: "Normal", category: "physical", power: 20, accuracy: null, target: "normal", flags: [], onHitEffects: [], eatsTargetBerry: true },
  { id: "t-scorch", type: "Fire", category: "special", power: 20, accuracy: null, target: "normal", flags: [], onHitEffects: [], burnsTargetItem: { berries: true, gems: true } },
];

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const it of ITEMS) data.items.set(it.id, it as never);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  return data;
}
async function duel(myItem: string | null = null, foeItem: string | null = null) {
  const data = await setup();
  const b = battle(data, [mon(data, "1", 50, { moves: ["1"], ability: "steady", item: myItem })],
    [mon(data, "2", 50, { moves: ["7"], ability: "steady", item: foeItem })], {}, new ScriptedRng([], 0.999));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string, slot = 0) => {
  const c = b.sides[side].active[slot]!;
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot, moveIndex: i });
};

describe("berry-eating moves", () => {
  it("everyone on the field eats their berry at once, whatever its trigger", async () => {
    const { b, me, foe } = await duel("t-snack", "t-snack");
    me.hp = me.maxHp - 30; foe.hp = foe.maxHp - 30;
    use(b, 0, "t-tea");
    expect(b.log).toContain("Snack time!");
    expect(me.item).toBeNull(); expect(foe.item).toBeNull();
    expect(me.lastBerry).toBe("t-snack");
    expect(me.hp).toBeGreaterThan(me.maxHp - 30);
    expect(foe.hp).toBeGreaterThan(foe.maxHp - 30);
    use(b, 0, "t-tea");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });

  it("a biting move steals the target's berry and the user gets its effect", async () => {
    const { b, me, foe } = await duel(null, "t-zest");
    use(b, 0, "t-bite");
    expect(foe.item).toBeNull();
    expect(me.boosts.atk).toBe(1);
    expect(b.log.some((l) => l.includes("stole and ate"))).toBe(true);
  });

  it("a scorching move burns up a berry or a gem but leaves other items", async () => {
    const gem = await duel(null, "t-shard");
    use(gem.b, 0, "t-scorch");
    expect(gem.foe.item).toBeNull();
    const band = await duel(null, "t-band");
    use(band.b, 0, "t-scorch");
    expect(band.foe.item).toBe("t-band");
  });
});

describe("grudge and cheer volatiles", () => {
  it("a foe's move that knocks out a grudge holder loses all its PP", async () => {
    const { b, me, foe } = await duel();
    use(b, 1, "t-spite");
    foe.hp = 1;
    use(b, 0, "1");
    expect(foe.fainted).toBe(true);
    expect(me.ref.moves.find((m) => m.id === "1")!.pp).toBe(0);
  });

  it("the grudge ends when the holder moves again", async () => {
    const { b, me, foe } = await duel();
    use(b, 1, "t-spite");
    use(b, 1, "7");
    foe.hp = 1;
    use(b, 0, "1");
    expect(me.ref.moves.find((m) => m.id === "1")!.pp).toBeGreaterThan(0);
  });

  it("a cheer reaches only allies, and helps allies of a listed type more", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"] }), mon(data, "2", 50, { moves: ["7"] })],
      [mon(data, "2", 50, { moves: ["7"] }), mon(data, "2", 50, { moves: ["7"] })], { format: "doubles" }, new ScriptedRng([0.4, 0.4], 0.999));
    const [fire, water] = b.sides[0].active as NonNullable<(typeof b.sides)[0]["active"][number]>[];
    use(b, 0, "t-cheer", 1); // the water creature cheers its Fire ally
    expect(fire.volatiles.has("t-cheer")).toBe(true);
    expect(water.volatiles.has("t-cheer")).toBe(false);
    expect(b.rollCrit(0, fire)).toBe(true); // stage 2: 1/2 chance, 0.4 passes
    water.volatiles.set("t-cheer", 1);
    expect(b.rollCrit(0, water)).toBe(false); // stage 1: 1/8 chance, 0.4 fails
  });

  it("a cheer fails with no ally", async () => {
    const { b } = await duel();
    use(b, 0, "t-cheer");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });
});

describe("move-copying moves", () => {
  it("a temporary copy replaces the move's slot until the user leaves the field", async () => {
    const { b, me, data } = await duel();
    use(b, 1, "7");
    use(b, 0, "t-copy");
    const idx = me.ref.moves.findIndex((m) => m.id === "7");
    expect(idx).toBeGreaterThan(-1);
    expect(me.ref.moves[idx].maxPp).toBe(data.getMove("7").pp);
    expect(me.ref.moves.some((m) => m.id === "t-copy")).toBe(false);
    me.resetOnSwitchOut();
    expect(me.ref.moves.map((m) => m.id)).toEqual(["1", "t-copy"]);
  });

  it("the battle ending also puts a temporary copy back", async () => {
    const { b, me } = await duel();
    use(b, 1, "7");
    use(b, 0, "t-copy");
    b.finish();
    expect(me.ref.moves.map((m) => m.id)).toEqual(["1", "t-copy"]);
  });

  it("a permanent copy stays, and copying a move the user knows fails", async () => {
    const { b, me } = await duel();
    use(b, 1, "7");
    use(b, 0, "t-draw");
    me.resetOnSwitchOut();
    expect(me.ref.moves.map((m) => m.id)).toEqual(["1", "7"]);
    use(b, 1, "1");
    use(b, 0, "t-copy");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });
});
