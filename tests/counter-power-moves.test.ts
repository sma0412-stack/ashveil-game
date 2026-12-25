import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves, items and a volatile. Fixture species: 1 Fire, 2 Water; move 7 is Normal physical 40.
const VOLATILES: VolatileDef[] = [{ id: "t-fume", name: "Fume", startMessage: "", endMessage: "", endsOnOwnMove: true, boostWhenHit: { atk: 1 } }];
const ITEMS = [{ id: "t-snack", name: "Snack", category: "held", held: { berry: true, pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } } }];
const hit = (id: string, o: Partial<MoveDef>): Partial<MoveDef> =>
  ({ id, type: "Normal", category: "physical", power: 40, accuracy: null, target: "normal", flags: [], onHitEffects: [], ...o });
const MOVES: Partial<MoveDef>[] = [
  hit("t-chain", { consecutivePower: { multiplier: 2, max: 160 } }),
  hit("t-chant", { fieldStreakPower: { maxMultiplier: 5 } }),
  hit("t-grudge-fist", { power: 50, powerPerTimesHit: { step: 50, max: 350 } }),
  hit("t-fume", { onHitEffects: [{ type: "volatile", volatile: "t-fume", toSelf: true }] }),
  hit("t-finale", { needsOtherMovesUsed: true }),
  hit("t-burp", { needsBerryEaten: true }),
  { id: "t-chew", category: "status", target: "self", accuracy: null, flags: [], needsBerry: true,
    onHitEffects: [{ type: "eatBerries", ownOnly: true }, { type: "stat", target: "self", stats: { def: 2 } }] },
];

async function duel(myItem: string | null = null) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  for (const it of ITEMS) data.items.set(it.id, it as never);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["7"], ability: "steady", item: myItem })],
    [mon(data, "2", 100, { moves: ["7"], ability: "steady" })], {}, new ScriptedRng([], 0.999));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};
const power = (b: Awaited<ReturnType<typeof duel>>["b"], id: string) =>
  b.basePowerFor(active(b, 0), active(b, 1), b.data.getMove(id));

describe("power that grows with a counter", () => {
  it("each hit in a row doubles the power up to the cap, and another move resets it", async () => {
    const { b } = await duel();
    expect(power(b, "t-chain")).toBe(40);
    use(b, 0, "t-chain"); expect(power(b, "t-chain")).toBe(80);
    use(b, 0, "t-chain"); expect(power(b, "t-chain")).toBe(160);
    use(b, 0, "t-chain"); expect(power(b, "t-chain")).toBe(160);
    use(b, 0, "7"); expect(power(b, "t-chain")).toBe(40);
  });

  it("a chant grows each turn it is used in a row and stops growing within a turn", async () => {
    const { b } = await duel();
    use(b, 0, "t-chant"); expect(power(b, "t-chant")).toBe(40);
    use(b, 0, "t-chant"); expect(power(b, "t-chant")).toBe(40); // same turn
    b.turn++; use(b, 0, "t-chant"); expect(power(b, "t-chant")).toBe(80);
    b.turn += 2; use(b, 0, "t-chant"); expect(power(b, "t-chant")).toBe(40); // a turn was skipped
  });

  it("a grudge fist gains power for each time the user was hit, kept through switching", async () => {
    const { b, me } = await duel();
    use(b, 1, "7"); use(b, 1, "7");
    expect(me.timesHit).toBe(2);
    me.resetOnSwitchOut();
    expect(power(b, "t-grudge-fist")).toBe(150);
  });

  it("a fuming user gains Attack when hit until it uses another move", async () => {
    const { b, me } = await duel();
    use(b, 0, "t-fume");
    use(b, 1, "7");
    expect(me.boosts.atk).toBe(1);
    use(b, 0, "7");
    me.hp = me.maxHp;
    use(b, 1, "7");
    expect(me.fainted).toBe(false);
    expect(me.boosts.atk).toBe(1);
  });
});

describe("moves with a condition to work", () => {
  it("a finale fails until every other move has been used since coming in", async () => {
    const { b, foe } = await duel();
    let hp = foe.hp;
    use(b, 0, "t-finale");
    expect(foe.hp).toBe(hp);
    use(b, 0, "7");
    hp = foe.hp;
    use(b, 0, "t-finale");
    expect(foe.hp).toBeLessThan(hp);
  });

  it("a burp needs a berry eaten earlier, and chewing eats one and raises Defense", async () => {
    const { b, me, foe } = await duel("t-snack");
    const hp = foe.hp;
    use(b, 0, "t-burp");
    expect(foe.hp).toBe(hp);
    use(b, 0, "t-chew");
    expect(me.item).toBeNull();
    expect(me.ateBerry).toBe(true);
    expect(me.boosts.def).toBe(2);
    use(b, 0, "t-chew");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    use(b, 0, "t-burp");
    expect(foe.hp).toBeLessThan(hp);
  });
});
