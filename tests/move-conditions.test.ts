import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves for data fields that change power, the stats used, or whether a move works at all.
// Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air.
const MOVES: Partial<MoveDef>[] = [
  { id: "plain", power: 60 },
  { id: "spite-hit", power: 60, powerBoost: [{ when: "targetStatus", multiplier: 2 }] },
  { id: "toxin-hit", power: 60, powerBoost: [{ when: "targetStatus", statuses: ["psn", "tox"], multiplier: 2 }] },
  { id: "grit-hit", power: 70, powerBoost: [{ when: "userStatus", multiplier: 2 }], flags: ["ignoresBurn"] },
  { id: "brine-hit", power: 65, powerBoost: [{ when: "targetBelowHalf", multiplier: 2 }] },
  { id: "light-hit", power: 55, powerBoost: [{ when: "userNoItem", multiplier: 2 }] },
  { id: "swipe", power: 65, powerBoost: [{ when: "targetHasItem", multiplier: 1.5 }], removesTargetItem: true },
  { id: "pride", power: 20, powerPerBoost: 20 },
  { id: "turnabout", power: 95, statSource: { attacker: "target" } },
  { id: "bulk-slam", power: 80, statSource: { attackStat: "def" } },
  { id: "mind-blade", power: 80, category: "special", statSource: { defenseStat: "def" } },
  { id: "opener", power: 40, priority: 3, firstTurnOnly: true },
  { id: "ambush", power: 70, priority: 1, needsTargetAttacking: true },
  { id: "chill", power: 0, category: "status", target: "self" },
  { id: "blast", power: 150, recharge: true },
  { id: "payback-hit", power: 50, powerBoost: [{ when: "targetMoved", multiplier: 2 }] },
  { id: "revenge-hit", power: 60, priority: -4, powerBoost: [{ when: "userHitByTarget", multiplier: 2 }] },
  { id: "beak-hit", power: 85, powerBoost: [{ when: "targetNotMoved", multiplier: 2 }] },
  { id: "assure-hit", power: 60, powerBoost: [{ when: "targetDamaged", multiplier: 2 }] },
];

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  return data;
}
async function duel(myMoves: string[] = ["plain"], foeMoves: string[] = ["plain"]) {
  const data = await setup();
  const b = battle(data, [mon(data, "3", 50, { moves: myMoves })], [mon(data, "2", 50, { moves: foeMoves })]);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const power = (b: Awaited<ReturnType<typeof duel>>["b"], id: string) => b.basePowerFor(active(b, 0), active(b, 1), b.data.getMove(id));
const move = (i = 0) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("conditional power", () => {
  it("doubles against any status, or only the listed ones", async () => {
    const { b, foe } = await duel();
    expect(power(b, "spite-hit")).toBe(60);
    foe.status = "par";
    expect(power(b, "spite-hit")).toBe(120);
    expect(power(b, "toxin-hit")).toBe(60);
    foe.status = "tox";
    expect(power(b, "toxin-hit")).toBe(120);
  });
  it("doubles when the user has a status, and the ignoresBurn flag skips the burn halving", async () => {
    const { b, me, foe } = await duel();
    me.status = "brn";
    expect(power(b, "grit-hit")).toBe(140);
    const mv = b.data.getMove("grit-hit");
    const burned = b.computeDamage(me, foe, mv, { moveType: "Normal", power: 140, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    me.status = null;
    const healthy = b.computeDamage(me, foe, mv, { moveType: "Normal", power: 140, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    expect(burned).toBe(healthy);
  });
  it("doubles against a target at or below half HP", async () => {
    const { b, foe } = await duel();
    foe.hp = Math.floor(foe.maxHp / 2) + 1;
    expect(power(b, "brine-hit")).toBe(65);
    foe.hp = Math.floor(foe.maxHp / 2);
    expect(power(b, "brine-hit")).toBe(130);
  });
  it("doubles when the user holds nothing", async () => {
    const { b, me } = await duel();
    me.item = "potion";
    expect(power(b, "light-hit")).toBe(55);
    me.item = null;
    expect(power(b, "light-hit")).toBe(110);
  });
  it("adds power per positive stat stage, ignoring drops", async () => {
    const { b, me } = await duel();
    expect(power(b, "pride")).toBe(20);
    me.boosts.atk = 2; me.boosts.spe = 1; me.boosts.def = -3;
    expect(power(b, "pride")).toBe(80);
  });
});

describe("knocking off items", () => {
  it("gets 1.5x power and removes a normal held item", async () => {
    const { b, me, foe } = await duel(["swipe"]);
    foe.item = "regen-moss";
    expect(power(b, "swipe")).toBe(97); // 65 * 1.5 = 97.5, and the games round .5 down here
    b.useMove(me, move());
    expect(foe.item).toBeNull();
    expect(b.log.some((l) => l.includes("knocked off") && l.includes("Regen Moss"))).toBe(true);
  });
  it("cannot remove a Mega Stone and gets no boost for it", async () => {
    const { b, me, foe } = await duel(["swipe"]);
    foe.item = "rillfin-stone";
    expect(power(b, "swipe")).toBe(65);
    b.useMove(me, move());
    expect(foe.item).toBe("rillfin-stone");
  });

  it("a wild creature caught after losing its item stays without it", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["swipe"] })], [mon(data, "2", 50, { moves: ["chill"], item: "regen-moss" })], { wild: true });
    const foe = active(b, 1);
    foe.stats.hp = 999; foe.hp = 999;
    b.useMove(active(b, 0), move());
    expect(foe.item).toBeNull();
    b.rng = new ScriptedRng([], 0);
    b.tryCapture(active(b, 0), "capture-orb");
    expect(b.captured?.item ?? null).toBeNull();
  });
});

describe("borrowed stats", () => {
  it("uses the target's attack stat and stages", async () => {
    const { b, me, foe } = await duel();
    const mv = b.data.getMove("turnabout");
    const ctx = { moveType: "Normal", power: 95, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const base = b.computeDamage(me, foe, mv, ctx).damage;
    me.boosts.atk = 6;
    expect(b.computeDamage(me, foe, mv, ctx).damage).toBe(base);
    foe.boosts.atk = 2;
    expect(b.computeDamage(me, foe, mv, ctx).damage).toBeGreaterThan(base);
  });
  it("can attack with Defense, or hit the physical Defense with a special move", async () => {
    const { b, me, foe } = await duel();
    const ctx = { moveType: "Normal", power: 80, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const slam = b.data.getMove("bulk-slam"), blade = b.data.getMove("mind-blade");
    const s0 = b.computeDamage(me, foe, slam, ctx).damage, m0 = b.computeDamage(me, foe, blade, ctx).damage;
    me.boosts.def = 2;
    expect(b.computeDamage(me, foe, slam, ctx).damage).toBeGreaterThan(s0);
    foe.boosts.spd = 6;
    expect(b.computeDamage(me, foe, blade, ctx).damage).toBe(m0);
    foe.boosts.def = 2;
    expect(b.computeDamage(me, foe, blade, ctx).damage).toBeLessThan(m0);
  });
});

describe("moves that only work at the right moment", () => {
  it("first-turn moves work on the first action after entering, then fail", async () => {
    const { b, foe } = await duel(["opener"], ["chill"]);
    b.runTurn([move()], [move()]);
    const after1 = foe.hp;
    expect(after1).toBeLessThan(foe.maxHp);
    b.runTurn([move()], [move()]);
    expect(foe.hp).toBe(after1);
    expect(b.log.filter((l) => l === "But it failed!").length).toBe(1);
  });
  it("a creature that switched in can still use a first-turn move on its next turn", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["plain"] }), mon(data, "1", 50, { moves: ["opener"] })], [mon(data, "2", 50, { moves: ["chill"] })]);
    b.runTurn([{ kind: "switch", slot: 0, partyIndex: 1 }], [move()]);
    const foe = active(b, 1), hp = foe.hp;
    b.runTurn([move()], [move()]);
    expect(foe.hp).toBeLessThan(hp);
  });
  it("ambush moves need the target to be about to attack", async () => {
    const { b, foe } = await duel(["ambush"], ["chill", "plain"]);
    b.runTurn([move()], [move(0)]);
    expect(foe.hp).toBe(foe.maxHp);
    expect(b.log).toContain("But it failed!");
    b.runTurn([move()], [move(1)]);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
});

describe("recharging", () => {
  it("loses the next turn after a hit, then acts normally", async () => {
    const { b, me, foe } = await duel(["blast", "plain"], ["chill"]);
    foe.stats.hp = 999; foe.hp = 999; // survive both hits
    b.runTurn([move(0)], [move()]);
    expect(me.volatiles.has("recharge")).toBe(true);
    const hp = foe.hp;
    b.runTurn([move(1)], [move()]);
    expect(foe.hp).toBe(hp);
    expect(b.log.some((l) => l.endsWith("must recharge!"))).toBe(true);
    b.runTurn([move(1)], [move()]);
    expect(foe.hp).toBeLessThan(hp);
  });
  it("a switch chosen while recharging is lost too", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["blast"] }), mon(data, "1", 50)], [mon(data, "2", 50, { moves: ["chill"] })]);
    const first = active(b, 0);
    first.volatiles.set("recharge", -1);
    b.runTurn([{ kind: "switch", slot: 0, partyIndex: 1 }], [move()]);
    expect(active(b, 0)).toBe(first);
    expect(first.volatiles.has("recharge")).toBe(false);
  });
});

describe("turn-order power", () => {
  // The battle log doesn't print power, so these read it at the moment the move runs.
  function spy(b: Awaited<ReturnType<typeof duel>>["b"], id: string) {
    const seen: number[] = [];
    const orig = b.powerOf.bind(b);
    b.powerOf = (u, t, m) => { const o = orig(u, t, m); if (m.id === id) seen.push(o.mods.reduce((p, x) => p * x, o.power)); return o; };
    return seen;
  }
  it("Payback doubles only if the target already moved", async () => {
    const { b, foe } = await duel(["payback-hit"], ["plain"]);
    foe.stats.hp = 999; foe.hp = 999;
    const seen = spy(b, "payback-hit");
    foe.stats.spe = 1; // slower foe: it hasn't moved yet
    b.runTurn([move()], [move()]);
    foe.stats.spe = 999;
    b.runTurn([move()], [move()]);
    expect(seen).toEqual([50, 100]);
  });
  it("Revenge doubles only after the target hurt the user this turn", async () => {
    const { b, foe } = await duel(["revenge-hit"], ["chill", "plain"]);
    foe.stats.hp = 999; foe.hp = 999;
    const seen = spy(b, "revenge-hit");
    b.runTurn([move()], [move(0)]);
    b.runTurn([move()], [move(1)]);
    expect(seen).toEqual([60, 120]);
  });
  it("Bolt Beak doubles when moving first, and Assurance after the target took damage", async () => {
    const { b, me, foe } = await duel(["beak-hit", "assure-hit"], ["chill"]);
    foe.stats.hp = 999; foe.hp = 999;
    const beak = spy(b, "beak-hit");
    me.stats.spe = 999;
    b.runTurn([move(0)], [move()]);
    me.stats.spe = 1;
    b.runTurn([move(0)], [move()]);
    expect(beak).toEqual([170, 85]);
    expect(b.basePowerFor(me, foe, b.data.getMove("assure-hit"))).toBe(60); // flags are cleared between turns
    foe.damagedThisTurn = true;
    expect(b.basePowerFor(me, foe, b.data.getMove("assure-hit"))).toBe(120);
  });
});

