import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { active, battle } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// What is checked, and in which order, from choosing a move to its hits. Species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30).
describe("the steps of a move", () => {
  it("a move that can't work changes nobody's type, and can't be snatched", async () => {
    const { one, singles } = await lab({
      abilities: { shifty: { protean: true } },
      moves: { sleepy: { type: "Water", category: "status", target: "self", flags: ["snatch"], onHitEffects: [{ type: "rest" }] }, wet: { type: "Water", power: 40 } },
    });
    const b = singles([one("1", ["sleepy", "wet"], { ability: "shifty" })], [one("4", ["idle"])]);
    expect(turn(b, [use(0)], [use(0)]).some((l) => /failed/i.test(l))).toBe(true); // full HP
    expect(active(b, 0).types).toEqual(["Fire"]);
    turn(b, [use(1)], [use(0)]);
    expect(active(b, 0).types).toEqual(["Water"]);
  });
  it("a Choice lock starts with the move that was tried, also if it failed", async () => {
    const { one, singles } = await lab({ items: { band: { lockMove: true } }, moves: { sleepy: { category: "status", target: "self", onHitEffects: [{ type: "rest" }] } } });
    const b = singles([one("1", ["sleepy", "hit"], { item: "band" })], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).lockedMove).toBe("sleepy");
  });
  it("moves with a price in HP: some charge it whatever happens, others need to be able to pay", async () => {
    const { one, singles } = await lab({
      moves: { blast: { power: 50, costsHp: 0.5, explodes: true, flags: ["protect"] }, soul: { category: "status", target: "self", needsHpOver: 0.33, onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }] } },
      abilities: { damp: { preventsSelfKO: true } },
    });
    const b = singles([one("1", ["blast", "soul"])], [one("4", ["guard", "idle"])]);
    const me = active(b, 0);
    turn(b, [use(0)], [use(0)]); // blocked, but paid for
    expect(me.hp).toBe(me.maxHp - Math.round(me.maxHp / 2));
    me.hp = Math.floor(me.maxHp * 0.33);
    turn(b, [use(1)], [use(1)]);
    expect(me.boosts.atk).toBe(0);
    me.hp = me.maxHp;
    active(b, 1).takeAbility("damp");
    turn(b, [use(0)], [use(1)]);
    expect(me.hp).toBe(me.maxHp);
  });
  it("Follow Me and the like need a double battle; a move can need its target not to have moved, or a field", async () => {
    const { data, one, singles } = await lab({ moves: {
      center: { category: "status", target: "self", needsDoubles: true, onHitEffects: [{ type: "volatile", volatile: "redirect" }] },
      rewire: { category: "status", needsTargetToMove: true, onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] },
      roller: { power: 60, needsTerrain: true, clearsOverlay: "asItHits" },
    } });
    const b = singles([one("4", ["center", "rewire", "roller"])], [one("1", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).volatiles.has("redirect")).toBe(false);
    turn(b, [use(1)], [use(0)]); // the foe is faster and has moved
    expect(active(b, 1).boosts.atk).toBe(0);
    const full = active(b, 1).hp;
    turn(b, [use(2)], [use(0)]);
    expect(active(b, 1).hp).toBe(full);
    b.overlay = { id: [...data.terrains.keys()][0], turns: 5 };
    turn(b, [use(2)], [use(0)]);
    expect(active(b, 1).hp).toBeLessThan(full);
    expect(b.overlay).toBeNull();
  });
  it("a called move goes by the priority and the kind of the move that called it", async () => {
    const { one, singles } = await lab({
      moves: { lend: { category: "status", target: "self", callsMove: { from: "ownMoves" } }, rush: { power: 40, priority: 2 } } as never,
      abilities: { prank: { priorityBoost: { category: "status", amount: 1 } } as never },
    });
    const b = singles([one("4", ["lend", "rush"])], [one("1", ["quick"])]);
    const log = turn(b, [use(0)], [use(0)]);
    expect(order(log, "used quick")[0]).toBeLessThan(order(log, "used lend")[0]);
  });
  it("Me First can't borrow from a foe that has to recharge", async () => {
    const { one, singles } = await lab({ moves: { nova: { power: 20, recharge: true }, first: { category: "status", target: "foe", callsMove: { from: "targetChosen", powerMultiplier: 1.5 } } } as never });
    const b = singles([one("1", ["idle", "first"])], [one("4", ["nova"])]);
    turn(b, [use(0)], [use(0)]);
    const full = active(b, 1).hp;
    const log = turn(b, [use(1)], [use(0)]);
    expect(log.some((l) => /failed/i.test(l))).toBe(true);
    expect(active(b, 1).hp).toBe(full);
  });
  it("Instruct fails on a creature that is still preparing its move", async () => {
    const { one, singles } = await lab({ moves: {
      again: { category: "status", onHitEffects: [{ type: "repeatMove" }] }, windup: { power: 40, priority: -3, preTurn: { message: "{name} winds up!" } },
    } });
    const b = singles([one("1", ["idle", "again"])], [one("4", ["hit", "windup"])]);
    turn(b, [use(0)], [use(0)]);
    const log = turn(b, [use(1)], [use(1)]);
    expect(log.some((l) => /failed/i.test(l))).toBe(true);
    expect(log.filter((l) => l.startsWith("Foe") && l.includes("used"))).toHaveLength(1);
  });
  it("Powder doesn't burst under a Fire move that would have failed anyway", async () => {
    const { one, singles } = await lab({
      moves: { dust: { category: "status", priority: 1, onHitEffects: [{ type: "volatile", volatile: "dusty" }] }, spend: { type: "Fire", power: 60, usesUpType: { message: "{name} burned out!" } } },
      volatiles: { dusty: { duration: 1, blowsUpOnType: { type: "Fire", damagePercent: 0.25 } } as never },
    });
    const b = singles([one("2", ["spend"])], [one("4", ["dust"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).hp).toBe(active(b, 0).maxHp);
    const c = singles([one("1", ["spend"])], [one("4", ["dust"])]);
    turn(c, [use(0)], [use(0)]);
    expect(active(c, 0).hp).toBe(active(c, 0).maxHp - Math.round(active(c, 0).maxHp / 4));
  });
  it("accuracy comes after protection and immunity: a blocked move uses no luck for it", async () => {
    const { data, one } = await lab({ moves: { wild: { power: 60, accuracy: 50, flags: ["protect"] } } });
    const rng = new ScriptedRng([], 0.99); // every roll fails
    const b = battle(data, [one("1", ["wild"])], [one("4", ["guard"])], {}, rng);
    const log = turn(b, [use(0)], [use(0)]);
    expect(log.some((l) => l.includes("protected itself"))).toBe(true);
    expect(log.some((l) => /missed/i.test(l))).toBe(false);
  });
  it("a guard that worked makes the next one less likely, and side guards count too", async () => {
    const { data, one } = await lab({
      moves: { wide: { category: "status", target: "allySide", priority: 3, onHitEffects: [{ type: "setSideCondition", condition: "wide" }] } },
      sides: { wide: { defaultTurns: 1, guards: { spread: true, countsAsGuard: true } } },
    });
    const b = battle(data, [one("1", ["wide", "guard"])], [one("4", ["idle", "hit"])], {}, new ScriptedRng([], 0.6));
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).protectStreak).toBe(1);
    const log = turn(b, [use(1)], [use(1)]);
    expect(log.some((l) => l.includes("used guard"))).toBe(true);
    expect(active(b, 0).hp).toBeLessThan(active(b, 0).maxHp);
  });
  it("a move counts as failed for the next turn only if no part of it worked", async () => {
    const { one, singles } = await lab({ moves: {
      two: { category: "status", target: "self", onHitEffects: [{ type: "heal", percent: 0.5 }, { type: "stat", target: "self", stats: { atk: 1 } }] },
      dud: { category: "status", target: "self", onHitEffects: [{ type: "rest" }] },
    } });
    const b = singles([one("1", ["two", "dud"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).failedTurn).not.toBe(b.turn);
    turn(b, [use(1)], [use(0)]);
    expect(active(b, 0).failedTurn).toBe(b.turn);
  });
  it("a charge is spent by the next move of its type, also by one that does no damage", async () => {
    const { one, singles } = await lab({
      moves: { juice: { category: "status", target: "self", onHitEffects: [{ type: "volatile", volatile: "juiced" }] }, warm: { type: "Fire", category: "status", target: "self" } },
      volatiles: { juiced: { powerBoost: { types: ["Fire"], multiplier: 2, consumedOnUse: true } } },
    });
    const b = singles([one("1", ["juice", "warm", "hit"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    turn(b, [use(2)], [use(0)]);
    expect(active(b, 0).volatiles.has("juiced")).toBe(true);
    turn(b, [use(1)], [use(0)]);
    expect(active(b, 0).volatiles.has("juiced")).toBe(false);
  });
  it("a missed status move leaves the field alone", async () => {
    const { data, one } = await lab({ moves: { sweep: { category: "status", accuracy: 50, onHitEffects: [{ type: "clearHazards", sides: "both" }] } } });
    const b = battle(data, [one("1", ["sweep"])], [one("4", ["idle"])], {}, new ScriptedRng([], 0.99));
    b.sides[0].hazards.set("shards", 1);
    turn(b, [use(0)], [use(0)]);
    expect(b.sides[0].hazards.has("shards")).toBe(true);
  });
  it("losing its form lock: a move aimed at nobody left fails without a type change", async () => {
    const { one, doubles } = await lab({ abilities: { shifty: { protean: true } }, moves: { wet: { type: "Water", power: 10 }, finish: { power: 200, priority: 1 } } });
    const b = doubles([one("1", ["wet"], { ability: "shifty" }), one("1", ["finish"])], [one("3", ["idle"]), one("3", ["idle"])]);
    active(b, 1, 0).hp = active(b, 1, 1).hp = 1;
    b.sides[1].active[1]!.hp = 1;
    turn(b, [use(0, 0, at(1, 0)), use(0, 1, at(1, 0))], [use(0), use(0, 1)]);
    expect(active(b, 0).types).toEqual(["Water"]); // it moved on to the other foe
  });
});
