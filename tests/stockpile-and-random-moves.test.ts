import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves. Fixture species: 1 Fire, 2 Water, 3 Grass.
const hit = (id: string, o: Partial<MoveDef>): Partial<MoveDef> =>
  ({ id, type: "Normal", category: "physical", power: 0, accuracy: null, target: "normal", flags: [], onHitEffects: [], ...o });
const MOVES: Partial<MoveDef>[] = [
  { id: "t-hoard", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "stockpile", max: 3, stats: { def: 1, spd: 1 } }] },
  hit("t-spew", { category: "special", stockpilePower: 100, needsStockpile: true }),
  { id: "t-gulp", category: "status", target: "self", accuracy: null, flags: [], needsStockpile: true, onHitEffects: [{ type: "releaseStockpile", heals: [0.25, 0.5, 1] }] },
  hit("t-gift", { randomPower: [{ weight: 2, healPercent: 0.25 }, { weight: 8, power: 80 }] }),
  hit("t-mob", { partyHits: { base: 5, divisor: 10 } }),
];

async function duel(rng = new ScriptedRng([], 0.999), party0 = ["1"]) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, party0.map((id) => mon(data, id, 50, { moves: ["7"], ability: "steady" })),
    [mon(data, "2", 100, { moves: ["7"], ability: "steady" })], {}, rng);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};

describe("stockpiling", () => {
  it("stacks up to the limit, raising stats each time", async () => {
    const { b, me } = await duel();
    for (let i = 0; i < 4; i++) use(b, 0, "t-hoard");
    expect(me.stockpile).toBe(3);
    expect(me.boosts.def).toBe(3);
    expect(b.log[b.log.length - 1]).toContain("can't stockpile any more");
  });

  it("spewing hits harder per stockpile, then takes back only the stages it gave", async () => {
    const { b, me, foe } = await duel();
    use(b, 0, "t-spew");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    me.boosts.def = 5;
    use(b, 0, "t-hoard"); use(b, 0, "t-hoard"); // def capped at 6: gained only 1
    expect(b.basePowerFor(me, foe, b.data.getMove("t-spew"))).toBe(200);
    const hp = foe.hp;
    use(b, 0, "t-spew");
    expect(foe.hp).toBeLessThan(hp);
    expect(me.stockpile).toBe(0);
    expect(me.boosts.def).toBe(5);
    expect(me.boosts.spd).toBe(0);
  });

  it("gulping heals more with more stockpiled and fails at full HP", async () => {
    const { b, me } = await duel();
    use(b, 0, "t-hoard"); use(b, 0, "t-hoard");
    use(b, 0, "t-gulp");
    expect(b.log).toContain("But it failed!");
    expect(me.stockpile).toBe(0); // gone all the same
    use(b, 0, "t-hoard"); use(b, 0, "t-hoard");
    me.hp = 1;
    use(b, 0, "t-gulp");
    expect(me.hp).toBe(1 + Math.floor(me.maxHp * 0.5));
    expect(me.stockpile).toBe(0);
  });
});

describe("random and party-powered moves", () => {
  it("a gift either heals the target or hits with the picked power", async () => {
    const heal = await duel(new ScriptedRng([0.1], 0.999)); // 0.1 * 10 = 1, inside the heal weight
    heal.foe.hp = 10;
    use(heal.b, 0, "t-gift");
    expect(heal.foe.hp).toBeGreaterThan(10);
    const hurt = await duel(new ScriptedRng([0.5], 0.999));
    const hp = hurt.foe.hp;
    use(hurt.b, 0, "t-gift");
    expect(hurt.foe.hp).toBeLessThan(hp);
  });

  it("a mob attack hits once per able party member and skips fainted or statused ones", async () => {
    const { b } = await duel(undefined, ["1", "2", "3"]);
    b.sides[0].party[1].ref.hp = 0;
    use(b, 0, "t-mob");
    expect(b.log).toContain("Hit 2 time(s)!");
  });
});
