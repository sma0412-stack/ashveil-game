import { describe, expect, it } from "vitest";
import { active, applyMods, battle, fixtureData, mon, moveIdx, refStat } from "./helpers";

// Base damage before modifiers: floor(floor(floor(2L/5+2) * P * A / D) / 50) + 2
const baseDmg = (L: number, P: number, A: number, D: number) =>
  Math.floor(Math.floor((Math.floor((2 * L) / 5 + 2) * P * A) / D) / 50) + 2;

describe("singles damage math", async () => {
  const data = await fixtureData();

  it("matches the reference formula (special, STAB, super effective, max roll)", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const user = active(b, 0), target = active(b, 1);
    const ember = data.getMove("1");
    const A = refStat(data.getSpecies("1").baseStats.spa, 50);
    const D = refStat(data.getSpecies("3").baseStats.spd, 50);
    const eff = data.typeEffectiveness(ember.type, target.types);
    expect(eff).toBe(2);
    // random factor 100/100, STAB 1.5, eff 2
    const expected = applyMods(baseDmg(50, ember.power, A, D), [100 / 100, 1.5, eff]);
    const before = target.hp;
    b.useMove(user, { kind: "move", slot: 0, moveIndex: moveIdx(user, "1") });
    expect(before - target.hp).toBe(expected);
  });

  it("minimum roll is 85% and crits are 1.5x", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("1");
    const ctx = { moveType: mv.type, power: mv.power, spread: false, crit: false, roll: 0, ignoreTypeChart: false };
    const lo = b.computeDamage(u, t, mv, ctx).damage;
    const hi = b.computeDamage(u, t, mv, { ...ctx, roll: 15 }).damage;
    const crit = b.computeDamage(u, t, mv, { ...ctx, roll: 15, crit: true }).damage;
    const base = baseDmg(50, mv.power, refStat(70, 50), refStat(55, 50));
    expect(lo).toBe(applyMods(base, [0.85, 1.5, 2]));
    expect(hi).toBe(applyMods(base, [1, 1.5, 2]));
    expect(crit).toBe(applyMods(base, [1.5, 1, 1.5, 2]));
  });

  it("type immunity deals 0 and is reported", () => {
    const b = battle(data, [mon(data, "4", 50, { moves: ["4"] })], [mon(data, "5")]);
    const t = active(b, 1);
    const before = t.hp;
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBe(before);
    expect(b.log.join("\n")).toMatch(/doesn't affect/);
  });

  it("burn halves physical damage", () => {
    const b = battle(data, [mon(data, "3")], [mon(data, "4")]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("3");
    const ctx = { moveType: mv.type, power: mv.power, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const normal = b.computeDamage(u, t, mv, ctx).damage;
    u.status = "brn";
    expect(b.computeDamage(u, t, mv, ctx).damage).toBe(Math.floor(normal / 2));
  });
});

describe("doubles damage math", async () => {
  const data = await fixtureData();

  it("spread moves deal 0.75x to every adjacent target, ally included", () => {
    const b = battle(data, [mon(data, "4", 50, { moves: ["4"] }), mon(data, "1")], [mon(data, "1"), mon(data, "3")], { format: "doubles" });
    const user = active(b, 0, 0);
    const quake = data.getMove("4");
    const targets = [active(b, 1, 0), active(b, 1, 1), active(b, 0, 1)];
    const expected = targets.map((t) =>
      b.computeDamage(user, t, quake, { moveType: quake.type, power: quake.power, spread: true, crit: false, roll: 15, ignoreTypeChart: false }).damage);
    const singleTarget = b.computeDamage(user, targets[0], quake, { moveType: quake.type, power: quake.power, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    expect(expected[0]).toBeLessThan(singleTarget);
    const before = targets.map((t) => t.hp);
    b.useMove(user, { kind: "move", slot: 0, moveIndex: 0 });
    targets.forEach((t, i) => expect(Math.min(before[i], before[i] - t.hp)).toBe(Math.min(before[i], expected[i])));
  });

  it("single-target moves in doubles are not reduced", () => {
    const b = battle(data, [mon(data, "1"), mon(data, "2")], [mon(data, "3"), mon(data, "4")], { format: "doubles" });
    const u = active(b, 0, 0), t = active(b, 1, 1), mv = data.getMove("1");
    const exp = b.computeDamage(u, t, mv, { moveType: "Fire", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    const before = t.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "1"), target: { side: 1, slot: 1 } });
    expect(before - t.hp).toBe(Math.min(before, exp));
    expect(active(b, 1, 0).hp).toBe(active(b, 1, 0).maxHp);
  });

  it("redirects a single-target move when the chosen foe has fainted", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "3"), mon(data, "4")], { format: "doubles" });
    // side 0 has one creature only: slot 1 empty
    active(b, 1, 0).hp = 0;
    const other = active(b, 1, 1);
    const before = other.hp;
    b.useMove(active(b, 0, 0), { kind: "move", slot: 0, moveIndex: moveIdx(active(b, 0, 0), "1"), target: { side: 1, slot: 0 } });
    expect(other.hp).toBeLessThan(before);
  });
});

describe("fallback move when out of PP", async () => {
  const data = await fixtureData();
  it("uses the typeless fallback with recoil and does not crash", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "4")]);
    const u = active(b, 0), t = active(b, 1);
    u.ref.moves.forEach((m) => (m.pp = 0));
    b.useMove(u, b.lockedAction(0, { kind: "move", slot: 0, moveIndex: 0 }) as never); // settled as the turn begins
    expect(t.hp).toBeLessThan(t.maxHp);
    expect(u.hp).toBeLessThan(u.maxHp);
    expect(b.log.some((l) => l.includes(b.fallbackMove.name))).toBe(true);
  });
});
