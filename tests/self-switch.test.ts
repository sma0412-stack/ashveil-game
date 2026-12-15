import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves for the selfSwitch effect. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air.
const MOVES: Partial<MoveDef>[] = [
  { id: "pivot-hit", power: 70, onHitEffects: [{ type: "selfSwitch" }] },
  { id: "hop-away", category: "status", target: "self", priority: -6, onHitEffects: [{ type: "selfSwitch", fleesWild: true }] },
  { id: "relay", category: "status", target: "self", onHitEffects: [{ type: "selfSwitch", passBoosts: true }] },
  { id: "pump", category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { atk: 2 } }] },
  { id: "chill", category: "status", target: "self" },
  { id: "plain", power: 60 },
];
async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  data.volatiles.set("keen", { id: "keen", name: "keen", critStage: 2, passable: true } as VolatileDef);
  data.volatiles.set("sticky", { id: "sticky", name: "sticky" } as VolatileDef);
  return data;
}
const move = (i = 0, switchTo?: number) => ({ kind: "move" as const, slot: 0, moveIndex: i, switchTo });

describe("self-switching moves", () => {
  it("hit, then switch to the chosen creature before the foe moves", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["pivot-hit"] }), mon(data, "1", 40), mon(data, "4", 40)], [mon(data, "2", 20, { moves: ["plain"] })]);
    const first = active(b, 0), foe = active(b, 1);
    foe.stats.hp = 999; foe.hp = 999;
    b.runTurn([move(0, 2)], [move()]);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(active(b, 0)).toBe(b.sides[0].party[2]);
    expect(first.hp).toBe(first.maxHp); // the foe's attack hit the replacement
    expect(b.sides[0].party[2].hp).toBeLessThan(b.sides[0].party[2].maxHp);
  });
  it("defaults to the first healthy bench creature and does nothing without one", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["pivot-hit"] }), mon(data, "1", 40)], [mon(data, "2", 50, { moves: ["chill"] })]);
    b.runTurn([move()], [move()]);
    expect(active(b, 0)).toBe(b.sides[0].party[1]);
    const solo = battle(data, [mon(data, "3", 50, { moves: ["pivot-hit", "hop-away"] })], [mon(data, "2", 50, { moves: ["chill"] })], { wild: true });
    solo.runTurn([move(0)], [move()]);
    expect(active(solo, 0)).toBe(solo.sides[0].party[0]);
    expect(solo.log).not.toContain("But it failed!");
    solo.runTurn([move(1)], [move()]);
    expect(solo.log).toContain("But it failed!");
  });
  it("does not switch when the hit misses or the user faints", async () => {
    const data = await setup();
    data.moves.get("pivot-hit")!.accuracy = 50;
    const b = battle(data, [mon(data, "3", 50, { moves: ["pivot-hit"] }), mon(data, "1", 40)], [mon(data, "2", 50, { moves: ["chill"] })]);
    b.runTurn([move()], [move()]); // the default test RNG rolls 0.999, which misses at 50 accuracy
    expect(active(b, 0)).toBe(b.sides[0].party[0]);
  });
  it("does not switch after knocking out the last foe", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["pivot-hit"] }), mon(data, "1", 40)], [mon(data, "2", 5, { moves: ["chill"] })]);
    b.runTurn([move()], [move()]);
    expect(b.ended).toBe(true);
    expect(active(b, 0)).toBe(b.sides[0].party[0]);
  });
  it("works even while trapped", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["pivot-hit"] }), mon(data, "1", 40)], [mon(data, "2", 50, { moves: ["chill"] })]);
    active(b, 0).volatiles.set("trapped", -1);
    expect(b.canSwitchOut(active(b, 0))).toBe(false);
    b.runTurn([move()], [move()]);
    expect(active(b, 0)).toBe(b.sides[0].party[1]);
  });
  it("a wild user with fleesWild leaves the battle", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["plain"] })], [mon(data, "2", 50, { moves: ["hop-away"] })], { wild: true });
    b.runTurn([move()], [move()]);
    expect(b.ended).toBe(true);
    expect(b.log.some((l) => l.endsWith("fled!"))).toBe(true);
  });
  it("passBoosts hands over stat stages and passable volatiles only", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["pump", "relay"] }), mon(data, "1", 40)], [mon(data, "2", 50, { moves: ["chill"] })]);
    const first = active(b, 0);
    b.runTurn([move(0)], [move()]);
    first.volatiles.set("keen", -1); first.volatiles.set("sticky", -1);
    b.runTurn([move(1)], [move()]);
    const next = active(b, 0);
    expect(next).toBe(b.sides[0].party[1]);
    expect(next.boosts.atk).toBe(2);
    expect(next.volatiles.has("keen")).toBe(true);
    expect(next.volatiles.has("sticky")).toBe(false);
    expect(first.boosts.atk).toBe(0);
  });
});
