import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities for the hooks added with the second ability batch.
// Fixture species: 1 Fire, 2 Water (Rain Call), 3 Grass, 4 Stone/Earth, 5 Normal/Air.
const MOVES: Partial<MoveDef>[] = [
  { id: "plain", power: 60 },
  { id: "jab", power: 40, flags: ["contact"] },
  { id: "ember-hit", type: "Fire", power: 60 },
  { id: "kick-back", power: 120, onHitEffects: [{ type: "recoil", percentOfDamage: 0.33 }] },
  { id: "doze", category: "status", onHitEffects: [{ type: "status", status: "slp" }] },
  { id: "zap-wave", category: "status", onHitEffects: [{ type: "status", status: "par" }] },
  { id: "chill", category: "status", target: "self" },
  { id: "swipe", power: 65, removesTargetItem: true },
  { id: "gust-away", category: "status", onHitEffects: [{ type: "forceSwitch" }] },
];
async function setup(abilities: Record<string, AbilityHooks>) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}
const move = (i = 0) => ({ kind: "move" as const, slot: 0, moveIndex: i });
const ctx = (moveType: string, power = 60) => ({ moveType, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });

describe("ability hooks, second batch", () => {
  it("statuses and terrain conditions", async () => {
    const data = await setup({ "poison-power": { basePower: [{ statuses: ["psn", "tox"], category: "physical", multiplier: 1.5 }] } });
    const b = battle(data, [mon(data, "3", 50, { ability: "poison-power" })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1), plain = data.getMove("plain");
    const d0 = b.computeDamage(me, foe, plain, ctx("Normal")).damage;
    me.status = "par";
    expect(b.computeDamage(me, foe, plain, ctx("Normal")).damage).toBe(d0);
    me.status = "tox";
    expect(b.computeDamage(me, foe, plain, ctx("Normal")).damage).toBeGreaterThan(d0);
    expect(b.condOk(me, { terrain: ["x"] })).toBe(false);
    b.terrain = { id: "x", turns: 5 };
    expect(b.condOk(me, { terrain: ["x"] })).toBe(true);
  });
  it("onDamagingHit can be limited to a move type", async () => {
    const data = await setup({ "fire-rage": { onDamagingHit: { types: ["Fire"], stats: { atk: 1 } } } });
    const b = battle(data, [mon(data, "1", 50, { moves: ["plain", "ember-hit"] })], [mon(data, "4", 50, { ability: "fire-rage" })]);
    b.useMove(active(b, 0), move(0));
    expect(active(b, 1).boosts.atk).toBe(0);
    b.useMove(active(b, 0), move(1));
    expect(active(b, 1).boosts.atk).toBe(1);
  });
  it("Klutz-style: the held item does nothing", async () => {
    const data = await setup({ butterfingers: { klutz: true } });
    const b = battle(data, [mon(data, "3", 50, { ability: "butterfingers", item: "leftovers" })], [mon(data, "1", 50)]);
    expect(b.heldOf(active(b, 0))).toBeUndefined();
    // end-of-turn healing items do nothing either
    const me = active(b, 0);
    me.item = "regen-moss"; me.hp = 50;
    b.endOfTurn();
    expect(me.hp).toBe(50);
    me.ability = "plain-ability";
    b.endOfTurn();
    expect(me.hp).toBeGreaterThan(50);
  });
  it("weight multiplier, no recoil, sticky item, can't be forced out", async () => {
    const data = await setup({ heavy: { weightMultiplier: 2 }, hardhead: { noRecoil: true }, glue: { stickyHold: true }, roots: { anchored: true } });
    const b = battle(data, [mon(data, "3", 50, { ability: "hardhead", moves: ["kick-back", "swipe", "gust-away"] })],
      [mon(data, "1", 50, { ability: "heavy" }), mon(data, "2", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    const w = data.species.get("1")!.weightKg ?? 1;
    expect(b.weightOf(foe)).toBe(w * 2 * 10); // in tenths of a kg
    foe.stats.hp = 999; foe.hp = 999;
    b.useMove(me, move(0));
    expect(me.hp).toBe(me.maxHp);
    foe.ability = "glue"; foe.item = "leftovers";
    b.useMove(me, move(1));
    expect(foe.item).toBe("leftovers");
    foe.ability = "roots";
    b.useMove(me, move(2));
    expect(active(b, 1)).toBe(foe);
  });
  it("flinch and crit boosts", async () => {
    const data = await setup({ steady: { onFlinch: { stats: { spe: 1 } } }, fury: { onCritTaken: { stats: { atk: 12 } } } });
    const b = battle(data, [mon(data, "3", 50, { ability: "steady", moves: ["plain"] })], [mon(data, "1", 50, { ability: "fury" })]);
    const me = active(b, 0), foe = active(b, 1);
    me.volatiles.set("flinch", 1);
    b.useMove(me, move());
    expect(me.boosts.spe).toBe(1);
    me.volatiles.delete("flinch");
    b.rollCrit = () => true;
    b.useMove(me, move());
    expect(foe.boosts.atk).toBe(6);
  });
  it("Synchronize-style: the status goes back to the foe that caused it", async () => {
    const data = await setup({ mirror: { synchronize: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["zap-wave"] })], [mon(data, "1", 50, { ability: "mirror" })]);
    b.useMove(active(b, 0), move());
    expect(active(b, 1).status).toBe("par");
    expect(active(b, 0).status).toBe("par");
  });
  it("Early Bird-style: sleep is halved", async () => {
    const data = await setup({ lark: { earlyBird: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["doze"] })], [mon(data, "1", 50, { ability: "lark" })]);
    b.useMove(active(b, 0), move()); // the test RNG rolls 0.999: it stays asleep for 3 attempts, each of which counts twice
    const lark = active(b, 1);
    expect([lark.sleepTurns, b.canAct(lark, data.getMove("doze")), b.canAct(lark, data.getMove("doze"))]).toEqual([3, false, true]);
  });
  it("Stench and Poison Touch-style hit effects", async () => {
    const data = await setup({ reek: { flinchChance: 100 }, venom: { onHitDealt: { status: "psn", chance: 100, contactOnly: true } } });
    const b = battle(data, [mon(data, "3", 50, { ability: "reek", moves: ["plain", "jab"] })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    foe.stats.hp = 999; foe.hp = 999;
    b.useMove(me, move(0));
    expect(foe.volatiles.has("flinch")).toBe(true);
    me.ability = "venom";
    b.useMove(me, move(0));
    expect(foe.status).toBeNull();
    b.useMove(me, move(1));
    expect(foe.status).toBe("psn");
  });
});
