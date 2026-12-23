import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves, items and a volatile. Fixture: species 1 Fire, 2 Water, 3 Grass; weather "downpour",
// hazards "shards" and "caltrops", side condition "barrier-veil". Fire hits Water for 0.5.
const hit = (id: string, o: Partial<MoveDef>): Partial<MoveDef> =>
  ({ id, type: "Normal", category: "physical", power: 40, accuracy: null, target: "normal", flags: [], onHitEffects: [], ...o });
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "self", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  hit("t-spin", { onHitEffects: [{ type: "clearHazards", sides: "own", volatiles: ["t-snare"] }] }),
  status("t-gust", [{ type: "clearHazards", sides: "both", conditions: ["barrier-veil"] }], { target: "normal" }),
  hit("t-chop", { breaksScreens: ["barrier-veil"] }),
  hit("t-tap", { power: 250, leavesOneHp: true }),
  hit("t-chill", { type: "Fire", category: "special", effectivenessOverride: { Water: 2 } }),
  status("t-glow", [{ type: "heal", percent: 0.5, weather: { downpour: 0.25 } }]),
  status("t-sprout", [{ type: "stat", target: "self", stats: { atk: 1 }, doubledInWeather: ["downpour"] }]),
  hit("t-bolt", { accuracy: 1, weatherAccuracy: { downpour: null } }),
  hit("t-bond", { power: 0, variablePower: { kind: "friendship" } }),
  hit("t-grab", { stealsTargetItem: true }),
  hit("t-sting", { power: 250, koStats: { atk: 3 } }),
  hit("t-stomp", { accuracy: 1, flags: ["squash"] }),
  hit("t-kicks", { power: 10, accuracy: 100, multiHit: { hits: 3, perHitAccuracy: true, powerRampPerHit: 10 } }),
];
const ITEMS = [{ id: "t-trinket", name: "Trinket", category: "held", held: { statMultipliers: { def: 1 } } }];

async function duel(rng = new ScriptedRng([], 0.5)) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.volatiles.set("t-snare", { id: "t-snare", name: "Snare", endMessage: "" });
  data.volatiles.set("t-flat", { id: "t-flat", name: "Flat", startMessage: "", endMessage: "", vulnerableToFlag: { flag: "squash", powerMultiplier: 2, sureHit: true } });
  for (const it of ITEMS) data.items.set(it.id, it as never);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["7"], ability: "steady" })],
    [mon(data, "2", 60, { moves: ["7"], ability: "steady", item: "t-trinket" }), mon(data, "3", 50, { moves: ["7"] })], {}, rng);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};

describe("hazard clearing and screen breaking", () => {
  it("a spinning attack clears hazards on the user's side and frees it", async () => {
    const { b, me } = await duel();
    b.sides[0].hazards.set("shards", 1); b.sides[1].hazards.set("caltrops", 1);
    me.volatiles.set("t-snare", 3);
    use(b, 0, "t-spin");
    expect(b.sides[0].hazards.size).toBe(0);
    expect(b.sides[1].hazards.size).toBe(1);
    expect(me.volatiles.has("t-snare")).toBe(false);
  });

  it("a clearing gust removes hazards on both sides and the target side's listed conditions", async () => {
    const { b } = await duel();
    b.sides[0].hazards.set("shards", 1); b.sides[1].hazards.set("caltrops", 1);
    b.sides[1].conditions.set("barrier-veil", 3);
    use(b, 0, "t-gust");
    expect(b.sides[0].hazards.size + b.sides[1].hazards.size).toBe(0);
    expect(b.sides[1].conditions.has("barrier-veil")).toBe(false);
  });

  it("a chopping attack breaks the screen before it lands", async () => {
    const { b } = await duel();
    b.sides[1].conditions.set("barrier-veil", 3);
    use(b, 0, "t-chop");
    expect(b.sides[1].conditions.has("barrier-veil")).toBe(false);
  });
});

describe("damage rules", () => {
  it("a gentle attack leaves the target at 1 HP", async () => {
    const { b, foe } = await duel();
    foe.hp = 5;
    use(b, 0, "t-tap");
    expect(foe.hp).toBe(1);
    expect(foe.fainted).toBe(false);
  });

  it("an effectiveness override makes Fire super effective on Water", async () => {
    const { b, me, foe, data } = await duel();
    expect(b.effectiveness("Fire", foe, me, data.getMove("t-chill"))).toBe(2);
    expect(b.effectiveness("Fire", foe, me)).toBe(0.5);
  });

  it("friendship sets the power", async () => {
    const { b, me, foe, data } = await duel();
    me.ref.friendship = 255;
    expect(b.basePowerFor(me, foe, data.getMove("t-bond"))).toBe(102);
    me.ref.friendship = 0;
    expect(b.basePowerFor(me, foe, data.getMove("t-bond"))).toBe(1);
  });

  it("kicks gain power hit by hit", async () => {
    const { b, foe } = await duel();
    const hp = foe.hp;
    use(b, 0, "t-kicks");
    expect(b.log).toContain("Hit 3 time(s)!");
    expect(foe.hp).toBeLessThan(hp);
  });
});

describe("weather rules", () => {
  it("healing, stat raises and accuracy change in the listed weather", async () => {
    const { b, me } = await duel(new ScriptedRng([], 0.99));
    b.setWeather("downpour", 5);
    me.hp = 1;
    use(b, 0, "t-glow");
    expect(me.hp).toBe(1 + Math.floor(me.maxHp * 0.25));
    use(b, 0, "t-sprout");
    expect(me.boosts.atk).toBe(2);
    const foe = active(b, 1), hp = foe.hp;
    use(b, 0, "t-bolt"); // 1% accuracy, but it can't miss in the downpour
    expect(foe.hp).toBeLessThan(hp);
  });
});

describe("item theft, knock-out boosts and vulnerable volatiles", () => {
  it("an attack takes the target's item when the user holds nothing", async () => {
    const { b, me, foe } = await duel();
    use(b, 0, "t-grab");
    expect(me.item).toBe("t-trinket");
    expect(foe.item).toBeNull();
  });

  it("a stinger raises Attack sharply when it knocks the target out", async () => {
    const { b, me, foe } = await duel();
    foe.hp = 5;
    use(b, 0, "t-sting");
    expect(me.boosts.atk).toBe(3);
  });

  it("a flattened target takes double power from flagged moves, which can't miss it", async () => {
    const { b, me, foe, data } = await duel(new ScriptedRng([], 0.99));
    foe.volatiles.set("t-flat", -1);
    expect(b.basePowerFor(me, foe, data.getMove("t-stomp"))).toBe(80);
    const hp = foe.hp;
    use(b, 0, "t-stomp");
    expect(foe.hp).toBeLessThan(hp);
  });
});
