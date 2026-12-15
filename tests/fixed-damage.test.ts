import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Moves here are invented for the test. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air.
async function setup(moves: Partial<MoveDef>[]) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of moves) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  return data;
}
const MOVES: Partial<MoveDef>[] = [
  { id: "level-hit", fixedDamage: { kind: "userLevel" } },
  { id: "halver", fixedDamage: { kind: "targetHpFraction", value: 0.5 } },
  { id: "evener", fixedDamage: { kind: "hpDifference" } },
  { id: "all-in", fixedDamage: { kind: "userHp" } },
  { id: "one-shot", fixedDamage: { kind: "ohko", immuneTypes: ["Fire"] } },
  { id: "ground-level", type: "Earth", fixedDamage: { kind: "userLevel" } },
  { id: "trip", variablePower: { kind: "targetWeight" } },
  { id: "slam", variablePower: { kind: "weightRatio" } },
  { id: "desperate", variablePower: { kind: "userHpLow" } },
  { id: "squeeze", variablePower: { kind: "targetHpHigh", max: 120 } },
  { id: "spin", variablePower: { kind: "slowerIsStronger" } },
  { id: "zap", variablePower: { kind: "fasterIsStronger" } },
];
const ids = MOVES.map((m) => m.id!);

async function duel(userLevel = 30, foeLevel = 30, foeSpecies = "2", rng = new ScriptedRng([], 0)) {
  const data = await setup(MOVES);
  const b = battle(data, [mon(data, "3", userLevel, { moves: ids.slice(0, 4) })], [mon(data, foeSpecies, foeLevel, { moves: ids.slice(0, 4) })], {}, rng);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const hit = (b: Awaited<ReturnType<typeof duel>>["b"], id: string) => {
  const me = active(b, 0);
  me.ref.moves[0] = { id, pp: 10, maxPp: 10 };
  b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
};

describe("fixed damage", () => {
  it("deals the user's level, ignoring the damage formula", async () => {
    const { b, foe } = await duel(37);
    const before = foe.hp;
    hit(b, "level-hit");
    expect(before - foe.hp).toBe(37);
  });
  it("still respects type immunity", async () => {
    const { b, foe } = await duel(30, 30, "5");
    hit(b, "ground-level");
    expect(foe.hp).toBe(foe.maxHp);
    expect(b.log.some((l) => l.includes("doesn't affect"))).toBe(true);
  });
  it("halves the target's current HP, at least 1", async () => {
    const { b, foe } = await duel();
    foe.hp = 41;
    hit(b, "halver");
    expect(foe.hp).toBe(21);
    foe.hp = 1;
    hit(b, "halver");
    expect(foe.fainted).toBe(true);
  });
  it("brings the target down to the user's HP, and fails if the user has more", async () => {
    const { b, me, foe } = await duel();
    me.hp = 12;
    hit(b, "evener");
    expect(foe.hp).toBe(12);
    me.hp = 50;
    hit(b, "evener");
    expect(foe.hp).toBe(12);
    expect(b.log.at(-1)).toBe("But it failed!");
  });
  it("trades the user's HP for the same damage and makes the user faint", async () => {
    const { b, me, foe } = await duel();
    me.hp = 20;
    const before = foe.hp;
    hit(b, "all-in");
    expect(before - foe.hp).toBe(20);
    expect(me.fainted).toBe(true);
  });
  it("one-hit KO: fails on a higher level or an immune type, otherwise knocks out", async () => {
    const higher = await duel(30, 31);
    hit(higher.b, "one-shot");
    expect(higher.foe.hp).toBe(higher.foe.maxHp);
    const immune = await duel(30, 30, "1");
    hit(immune.b, "one-shot");
    expect(immune.foe.hp).toBe(immune.foe.maxHp);
    const ko = await duel(30, 30);
    hit(ko.b, "one-shot");
    expect(ko.foe.fainted).toBe(true);
    expect(ko.b.log).toContain("It's a one-hit KO!");
  });
  it("one-hit KO accuracy is 30 plus the level difference", async () => {
    const miss = await duel(40, 30, "2", new ScriptedRng([0.41], 0));
    hit(miss.b, "one-shot");
    expect(miss.foe.fainted).toBe(false);
    const land = await duel(40, 30, "2", new ScriptedRng([0.39], 0));
    hit(land.b, "one-shot");
    expect(land.foe.fainted).toBe(true);
  });
});

describe("variable power", () => {
  it("weight tables", async () => {
    const { data, b, me, foe } = await duel();
    const mv = (id: string) => data.getMove(id);
    const setW = (c: typeof me, w: number) => { (c.species as { weightKg?: number }).weightKg = w; };
    for (const [w, p] of [[9.9, 20], [10, 40], [30, 60], [99, 80], [150, 100], [200, 120]] as const) {
      setW(foe, w);
      expect(b.basePowerFor(me, foe, mv("trip"))).toBe(p);
    }
    setW(foe, 10);
    for (const [w, p] of [[50, 120], [40, 100], [30, 80], [20, 60], [19, 40]] as const) {
      setW(me, w);
      expect(b.basePowerFor(me, foe, mv("slam"))).toBe(p);
    }
  });
  it("HP and speed rules", async () => {
    const { data, b, me, foe } = await duel();
    const mv = (id: string) => data.getMove(id);
    me.hp = me.maxHp;
    expect(b.basePowerFor(me, foe, mv("desperate"))).toBe(20);
    me.hp = 1;
    expect(b.basePowerFor(me, foe, mv("desperate"))).toBe(200);
    foe.hp = foe.maxHp;
    expect(b.basePowerFor(me, foe, mv("squeeze"))).toBe(120);
    foe.hp = Math.ceil(foe.maxHp / 4);
    expect(b.basePowerFor(me, foe, mv("squeeze"))).toBe(Math.floor((120 * foe.hp) / foe.maxHp));
    const spin = b.basePowerFor(me, foe, mv("spin"));
    expect(spin).toBe(Math.min(150, Math.floor((25 * b.speed(foe)) / b.speed(me)) + 1));
    const r = b.speed(me) / b.speed(foe);
    expect(b.basePowerFor(me, foe, mv("zap"))).toBe(r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40);
  });
});
