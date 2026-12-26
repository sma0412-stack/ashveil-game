import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { active, battle, fixtureData, mon, moveIdx } from "./helpers";
import type { BattleCreature } from "../src/battle/battle";

const ctxFor = (type: string, power: number, extra: object = {}) =>
  ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false, ...extra });

describe("type override + neutral-damage ability (onModifyMoveType)", async () => {
  const data = await fixtureData();
  const ability = [...data.abilities.values()].find((a) => a.hooks.onModifyMoveType?.ignoreTypeChart)!;
  const toType = ability.hooks.onModifyMoveType!.toType;

  it("converts the move type and ignores resistances", () => {
    // species 4 is Stone/Earth: the chart resists both the original and the converted type
    const b = battle(data, [mon(data, "1", 50, { ability: ability.id })], [mon(data, "4")]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("1");
    expect(data.typeEffectiveness(mv.type, t.types)).toBeLessThan(1);
    expect(data.typeEffectiveness(toType, t.types)).toBeLessThan(1);
    const r = b.resolveMoveType(u, mv);
    expect(r.type).toBe(toType);
    expect(r.ignoreTypeChart).toBe(true);
    const expected = b.computeDamage(u, t, mv, ctxFor(toType, mv.power, { ignoreTypeChart: true }));
    expect(expected.eff).toBe(1);
    const before = t.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "1") });
    expect(before - t.hp).toBe(expected.damage);
  });

  it("bypasses immunities too", () => {
    const b = battle(data, [mon(data, "1", 50, { ability: ability.id, moves: ["4"] })], [mon(data, "5")]);
    const t = active(b, 1);
    expect(data.typeEffectiveness("Earth", t.types)).toBe(0);
    const before = t.hp;
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBeLessThan(before);
  });

  it("does not grant STAB when the converted type is not the user's", () => {
    const b = battle(data, [mon(data, "1", 50, { ability: ability.id })], [mon(data, "4")]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("1");
    const withAbility = b.computeDamage(u, t, mv, ctxFor(toType, mv.power, { ignoreTypeChart: true })).damage;
    const ownStab = b.computeDamage(u, t, mv, ctxFor("Fire", mv.power, { ignoreTypeChart: true })).damage;
    expect(ownStab).toBeGreaterThan(withAbility);
  });
});

describe("HP threshold form shift (onHpThreshold)", async () => {
  const data = await fixtureData();
  const ab = data.getAbility("fracture-shift").hooks.onHpThreshold!;

  it("shifts form at the configured HP fraction, preserving HP %, exactly once", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "4")]);
    const t = active(b, 1);
    const startTypes = [...t.types];
    const limit = Math.floor(t.maxHp * ab.threshold);
    b.applyDamage(t, t.hp - (limit + 1)); // one HP above the threshold
    expect(t.formId).toBe("4");
    b.applyDamage(t, 1); // now exactly at threshold
    expect(t.formId).toBe(ab.formChange);
    expect(t.types).toEqual(data.getSpecies(ab.formChange!).types);
    expect(t.types).not.toEqual(startTypes);
    expect(t.hp / t.maxHp).toBeCloseTo(limit / t.maxHp, 1);
    expect(t.thresholdFired).toBe(true);
    expect(b.log.some((l) => l.includes("transformed"))).toBe(true);
  });

  it("stats are recomputed from the new form's base stats", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "4")]);
    const t = active(b, 1);
    const atkBefore = t.stats.atk;
    b.applyDamage(t, Math.ceil(t.maxHp * 0.6));
    const formAtk = data.getSpecies(ab.formChange!).baseStats.atk;
    const baseAtk = data.getSpecies("4").baseStats.atk;
    expect(Math.sign(t.stats.atk - atkBefore)).toBe(Math.sign(formAtk - baseAtk));
  });
});

describe("stance swap (onBeforeMove)", async () => {
  const data = await fixtureData();
  const stance = data.getAbility("dual-stance").hooks.onBeforeMove!.stance!;

  it("swaps to the offensive form before attacking and damage uses those stats", () => {
    const b = battle(data, [mon(data, "5")], [mon(data, "3", 50, { ability: "mirror-bloom" })]);
    const u = active(b, 0), t = active(b, 1);
    expect(u.formId).toBe(stance.defensiveForm);
    const mv = data.getMove("16"); // fixed 2-hit contact move
    const before = t.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "16") });
    expect(u.formId).toBe(stance.offensiveForm);
    const perHit = b.computeDamage(u, t, mv, ctxFor(mv.type, mv.power)).damage;
    expect(before - t.hp).toBe(perHit * 2);
  });

  it("swaps back to the defensive form before a guard move", () => {
    const b = battle(data, [mon(data, "5")], [mon(data, "3")]);
    const u = active(b, 0);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "16") });
    expect(u.formId).toBe(stance.offensiveForm);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "15") });
    expect(u.formId).toBe(stance.defensiveForm);
    expect(u.boosts.def).toBe(2);
  });

  it("reverts to the base form on switch-out", () => {
    const b = battle(data, [mon(data, "5"), mon(data, "1")], [mon(data, "3")]);
    const u = active(b, 0);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "16") });
    b.doSwitch(b.sides[0], 0, 1);
    expect(u.formId).toBe("5");
  });
});

describe("multi-hit with per-hit accuracy decay", async () => {
  const data = await fixtureData();
  const mv = data.getMove("5");
  const mh = mv.multiHit!;
  const hitCount = (log: string[]) => Number(log.find((l) => l.startsWith("Hit "))!.match(/Hit (\d+)/)![1]);
  const setup = (rng: ScriptedRng) => {
    // weak attacker vs bulky target so every hit lands without a KO
    const b = battle(data, [mon(data, "4", 5, { moves: ["5"] })], [mon(data, "5", 100)], {}, rng);
    return { b, u: active(b, 0) };
  };

  it("data defines a decaying variable multi-hit", () => {
    expect(mh.perHitAccuracy).toBe(true);
    expect(mh.accuracyDecayPerHit).toBeGreaterThan(0);
    expect(mh.max).toBeGreaterThan(2);
  });

  it("each hit checks a lower accuracy and the chain stops at the first miss", () => {
    const acc = (i: number) => mv.accuracy! - mh.accuracyDecayPerHit! * i;
    // rolls per hit: accuracy, crit, damage roll. Roll just under hit 0 and hit 1 thresholds, just over hit 2's.
    const rng = new ScriptedRng([
      (acc(0) - 1) / 100, 0.99, 0.99,
      (acc(1) - 1) / 100, 0.99, 0.99,
      (acc(2) + 1) / 100,
    ]);
    const { b, u } = setup(rng);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(hitCount(b.log)).toBe(2);
  });

  it("the same roll that hits early misses later (decay is applied)", () => {
    const r = (mv.accuracy! - mh.accuracyDecayPerHit! - 1) / 100; // passes hit 0 and 1, fails hit 2
    const rng = new ScriptedRng([r, 0.99, 0.99, r, 0.99, 0.99, r]);
    const { b, u } = setup(rng);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(hitCount(b.log)).toBe(2);
  });

  it("perfect rolls still stop once accuracy decays to zero", () => {
    const { b, u } = setup(new ScriptedRng([], 0));
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    const maxHitsBeforeZero = Math.min(mh.max!, Math.ceil(mv.accuracy! / mh.accuracyDecayPerHit!));
    expect(hitCount(b.log)).toBe(maxHitsBeforeZero);
  });

  it("a first-hit miss deals no damage", () => {
    const { b, u } = setup(new ScriptedRng([0.999]));
    const t = active(b, 1);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBe(t.maxHp);
  });
});

describe("doubles splash / singles STAB modifier (onModifyDamage)", async () => {
  const data = await fixtureData();
  const hook = data.getAbility("splash-zone").hooks.onModifyDamage!;

  it("in doubles, a single-target hit splashes the target's ally at reduced power", () => {
    const b = battle(data, [mon(data, "2", 50, { ability: "splash-zone" }), mon(data, "1")], [mon(data, "1"), mon(data, "4")], { format: "doubles" });
    const u = active(b, 0, 0), main = active(b, 1, 0), splash = active(b, 1, 1);
    const mv = data.getMove("2");
    const expSplash = b.computeDamage(u, splash, mv, ctxFor(mv.type, Math.floor(mv.power * hook.doublesSplash!.powerMultiplier))).damage;
    const hp = splash.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "2"), target: { side: 1, slot: 0 } });
    expect(main.hp).toBeLessThan(main.maxHp);
    expect(hp - splash.hp).toBe(Math.min(hp, expSplash));
  });

  it("in singles, STAB uses the ability multiplier instead", () => {
    const withAb = battle(data, [mon(data, "2", 50, { ability: "splash-zone" })], [mon(data, "1")]);
    const without = battle(data, [mon(data, "2", 50, { ability: "steady" })], [mon(data, "1")]); // no weather-setting ability
    const mv = data.getMove("2");
    const d1 = withAb.computeDamage(active(withAb, 0), active(withAb, 1), mv, ctxFor(mv.type, mv.power)).damage;
    const d0 = without.computeDamage(active(without, 0), active(without, 1), mv, ctxFor(mv.type, mv.power)).damage;
    expect(d1 / d0).toBeCloseTo(hook.singlesStabMultiplier! / 1.5, 1);
  });

  it("does not splash in singles", () => {
    const b = battle(data, [mon(data, "2", 50, { ability: "splash-zone" })], [mon(data, "1"), mon(data, "4")]);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: moveIdx(active(b, 0), "2") });
    expect(b.sides[1].party[1].hp).toBe(b.sides[1].party[1].maxHp);
  });
});

describe("contact counters and absorb/reflect", async () => {
  const data = await fixtureData();

  it("stacks contact recoil up to the cap", () => {
    const cfg = data.getAbility("thorn-counter").hooks.onDamagingHit!.contactStacks!;
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 100)]);
    const u = active(b, 0), t = active(b, 1);
    const losses: number[] = [];
    for (let i = 0; i < cfg.max + 1; i++) {
      u.hp = u.maxHp; // isolate each hit's recoil
      b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "7") });
      losses.push(u.maxHp - u.hp);
    }
    const per = (n: number) => Math.floor(u.maxHp * cfg.recoilPercentPerStack! * n);
    expect(losses).toEqual([...Array(cfg.max).keys()].map((i) => per(i + 1)).concat(per(cfg.max)));
    expect(t.contactStacks).toBe(cfg.max);
  });

  it("absorbs a typed move, heals, and reflects damage", () => {
    const cfg = data.getAbility("mirror-bloom").hooks.onTryHit!;
    const b = battle(data, [mon(data, "2")], [mon(data, "3", 50, { ability: "mirror-bloom" })]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("2");
    expect(mv.type).toBe(cfg.absorbType);
    t.hp = Math.floor(t.maxHp / 2);
    const tBefore = t.hp;
    const wouldDeal = b.computeDamage(u, t, mv, ctxFor(mv.type, mv.power)).damage;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "2") });
    expect(t.hp).toBe(Math.min(t.maxHp, tBefore + Math.floor(t.maxHp * cfg.healPercent!)));
    expect(u.maxHp - u.hp).toBe(Math.floor(wouldDeal * cfg.reflectPercent!));
  });
});

describe("switch-in hooks, mega evolution and Z-crystals", async () => {
  const data = await fixtureData();

  it("onSwitchIn sets weather", () => {
    const b = battle(data, [mon(data, "2")], [mon(data, "1")]);
    expect(b.weather?.id).toBe(data.getAbility("rain-call").hooks.onSwitchIn!.setWeather);
  });

  it("mega evolves mid-battle via action, adopts the mega ability, once per side", () => {
    const stone = data.getItem("rillfin-stone").megaStone!;
    const b = battle(data, [mon(data, "2", 50, { item: "rillfin-stone" }), mon(data, "2", 50, { item: "rillfin-stone" })], [mon(data, "3", 60)]);
    const u: BattleCreature = active(b, 0);
    expect(b.canMega(u)).toBe(stone.megaForm);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: moveIdx(u, "7"), mega: true }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(u.formId).toBe(stone.megaForm);
    expect(u.ability).toBe(data.getSpecies(stone.megaForm).abilities[0]);
    expect(u.types).toEqual(data.getSpecies(stone.megaForm).types);
    expect(b.sides[0].teams[0].megaUsed).toBe(true);
    b.doSwitch(b.sides[0], 0, 1);
    expect(b.canMega(active(b, 0))).toBeNull();
    expect(u.formId).toBe(stone.megaForm); // megas persist through switching
  });

  it("auto-mega ability triggers before the first move", () => {
    const b = battle(data, [mon(data, "2", 50, { ability: "ascend-instinct", item: "rillfin-stone" })], [mon(data, "3")]);
    const u = active(b, 0);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "7") });
    expect(u.megaEvolved).toBe(true);
  });

  it("a Z-Crystal turns a move of its type into a Z-Move, once per battle, and stays", () => {
    const b = battle(data, [mon(data, "4", 50, { item: "stone-crystal", moves: ["6"] })], [mon(data, "5", 80)]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("6");
    const expected = b.computeDamage(u, t, mv, ctxFor(mv.type, 100)).damage; // power 50 becomes 100
    const before = t.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0, z: true });
    expect(before - t.hp).toBe(Math.min(before, expected));
    expect([u.item, u.ref.item]).toEqual(["stone-crystal", "stone-crystal"]);
    expect([b.sides[0].teams[0].zUsed, b.canZ(u, 0), b.log.some((l) => l.includes("used Mountain Verdict!"))]).toEqual([true, false, true]);
  });
});

describe("volatile statuses", async () => {
  const data = await fixtureData();

  it("taunt blocks status moves; torment blocks repeats; infatuation needs opposite genders", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["11", "13", "12", "7"] })], [mon(data, "5", 50, { gender: "F" })]);
    const u = active(b, 0), t = active(b, 1);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.volatiles.has("taunt")).toBe(true);
    expect(b.canUseMove(t, moveIdx(t, "15")).ok).toBe(false);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 1 });
    t.lastMoveId = "16";
    expect(b.canUseMove(t, moveIdx(t, "16")).ok).toBe(false);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 2 });
    expect(t.volatiles.has("infatuation")).toBe(true);

    const same = battle(data, [mon(data, "1", 50, { moves: ["12"] })], [mon(data, "5", 50, { gender: "M" })]);
    same.useMove(active(same, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(same, 1).volatiles.has("infatuation")).toBe(false);
  });
});
