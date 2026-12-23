import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves. Fixture: species 1 Fire, 2 Water, 3 Grass; terrain "ember-confluence". Fire hits Grass for 2.
const hit = (id: string, o: Partial<MoveDef>): Partial<MoveDef> =>
  ({ id, type: "Normal", category: "physical", power: 40, accuracy: null, target: "normal", flags: [], onHitEffects: [], ...o });
const MOVES: Partial<MoveDef>[] = [
  hit("t-rouse", { powerBoost: [{ when: "targetStatus", statuses: ["slp"], multiplier: 2 }], curesTargetStatus: ["slp"] }),
  hit("t-flare", { type: "Fire", usesUpType: { message: "{name} burned out!" } }),
  hit("t-haunt", { needsTargetItem: true }),
  hit("t-jab", { needsTargetPriority: true }),
  hit("t-quick", { priority: 1 }),
  hit("t-sulk", { powerBoost: [{ when: "userLoweredThisTurn", multiplier: 2 }] }),
  hit("t-surge", { powerBoost: [{ when: "terrain", terrains: ["ember-confluence"], grounded: "target", multiplier: 2 }] }),
  hit("t-glide", { priorityInTerrain: { terrains: ["ember-confluence"], amount: 1 } }),
  hit("t-crash", { type: "Fire", powerBoost: [{ when: "superEffective", multiplier: 1.5 }] }),
  hit("t-mourn", { power: 50, powerPerFaintedAlly: 50 }),
  hit("t-punish", { power: 0, variablePower: { kind: "targetBoosts", max: 200 } }),
  hit("t-trump", { power: 0, variablePower: { kind: "ppLeft" } }),
  hit("t-tantrum", { powerBoost: [{ when: "userFailedLastTurn", multiplier: 2 }] }),
];

async function duel(foe = "3", opts: Record<string, unknown> = {}) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["7"], ability: "steady" }), mon(data, "2", 50, { moves: ["7"] })],
    [mon(data, foe, 60, { moves: ["t-quick", "1"], ability: "steady" })], opts, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], id: string) => {
  const c = active(b, 0);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};

describe("conditional move rules", () => {
  it("a rousing hit doubles on a sleeping target and wakes it", async () => {
    const { b, me, foe, data } = await duel();
    foe.status = "slp"; foe.sleepTurns = 3;
    expect(b.basePowerFor(me, foe, data.getMove("t-rouse"))).toBe(80);
    use(b, "t-rouse");
    expect(foe.status).toBeNull();
    expect(b.log).toContain(`${foe.name} woke up!`);
  });

  it("a type-spending move fails without the type and strips it after hitting", async () => {
    const { b, me } = await duel();
    use(b, "t-flare");
    expect(me.types).toEqual(["???"]);
    use(b, "t-flare");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });

  it("a move that needs the target's item fails on an empty-handed target", async () => {
    const { b } = await duel();
    use(b, "t-haunt");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });

  it("a counter-priority jab works only against a chosen priority move", async () => {
    const { b, foe } = await duel();
    b.chosen.set(foe, { kind: "move", slot: 0, moveIndex: 1 });
    use(b, "t-jab");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    b.chosen.set(foe, { kind: "move", slot: 0, moveIndex: 0 });
    const hp = foe.hp;
    use(b, "t-jab");
    expect(foe.hp).toBeLessThan(hp);
  });

  it("power doubles after the user's stats fell this turn", async () => {
    const { b, me, foe, data } = await duel();
    expect(b.basePowerFor(me, foe, data.getMove("t-sulk"))).toBe(40);
    b.boost(me, { atk: -1 });
    expect(b.basePowerFor(me, foe, data.getMove("t-sulk"))).toBe(80);
  });

  it("terrain boosts power and priority for grounded creatures", async () => {
    const { b, me, foe, data } = await duel("3", { startTerrain: "ember-confluence" });
    expect(b.basePowerFor(me, foe, data.getMove("t-surge"))).toBe(80);
    expect(b.priorityBonus(me, data.getMove("t-glide"))).toBe(1);
    const plain = await duel();
    expect(plain.b.basePowerFor(plain.me, plain.foe, data.getMove("t-surge"))).toBe(40);
    expect(plain.b.priorityBonus(plain.me, data.getMove("t-glide"))).toBe(0);
  });

  it("super-effective, fainted-ally, target-boost and PP-based power", async () => {
    const { b, me, foe, data } = await duel();
    expect(b.basePowerFor(me, foe, data.getMove("t-crash"))).toBe(60);
    b.sides[0].party[1].hp = 0;
    expect(b.basePowerFor(me, foe, data.getMove("t-mourn"))).toBe(100);
    foe.boosts.atk = 2; foe.boosts.spe = 1;
    expect(b.basePowerFor(me, foe, data.getMove("t-punish"))).toBe(120);
    me.ref.moves.push({ id: "t-trump", pp: 1, maxPp: 5 });
    expect(b.basePowerFor(me, foe, data.getMove("t-trump"))).toBe(80);
  });

  it("power doubles after the user's move failed on the previous turn", async () => {
    const { b, me, foe, data } = await duel();
    use(b, "t-haunt"); // fails: the target holds nothing
    expect(me.failedTurn).toBe(b.turn);
    expect(b.basePowerFor(me, foe, data.getMove("t-tantrum"))).toBe(40);
    b.turn++;
    expect(b.basePowerFor(me, foe, data.getMove("t-tantrum"))).toBe(80);
    use(b, "t-tantrum");
    b.turn++;
    expect(b.basePowerFor(me, foe, data.getMove("t-tantrum"))).toBe(40);
  });

  it("a successful protection move is not a failure", async () => {
    const { b, me, data } = await duel();
    data.volatiles.set("t-guard", { id: "t-guard", name: "Guard", startMessage: "{name} protected itself!", endMessage: "", duration: 1, protect: {} } as never);
    data.moves.set("t-guard", { ...data.getMove("t-haunt"), id: "t-guard", name: "t-guard", category: "status", target: "self", power: 0, needsTargetItem: undefined,
      onHitEffects: [{ type: "volatile", volatile: "t-guard" }] });
    use(b, "t-guard");
    expect(b.log).toContain(`${me.name} protected itself!`);
    expect(me.failedTurn).toBe(-1);
  });
});
