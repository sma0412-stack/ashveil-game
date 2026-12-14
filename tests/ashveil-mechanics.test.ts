import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { Battle } from "../src/battle/battle";
import { active, battle, mon, moveIdx } from "./helpers";
import { convertedData } from "./ashveil-helpers";

const { data } = convertedData();
const ctx = (type: string, power: number, extra: object = {}) => ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false, ...extra });
const hitCount = (log: string[]) => Number(log.find((l) => l.startsWith("Hit "))?.match(/Hit (\d+)/)?.[1] ?? 0);

describe("onImmunity by move flag + onAllyTailwind (Turbine)", () => {
  it("is immune to Wind-flagged moves and gains the boost", () => {
    const b = battle(data, [mon(data, "5", 50, { moves: ["17"] })], [mon(data, "81-ashveil", 50, { ability: "turbine" })]);
    const t = active(b, 1);
    expect(data.getMove("17").flags).toContain("wind");
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBe(t.maxHp);
    expect(t.boosts.spa).toBe(1);
  });
  it("non-wind moves still hit", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "81-ashveil", 50, { ability: "turbine" })]);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: moveIdx(active(b, 0), "1") });
    expect(active(b, 1).hp).toBeLessThan(active(b, 1).maxHp);
  });
  it("tailwind starting on its own side boosts it; the foe's tailwind does not", () => {
    const b = battle(data, [mon(data, "5", 50, { moves: ["10"] }), mon(data, "81-ashveil", 50, { ability: "turbine" })],
      [mon(data, "5", 50, { moves: ["10"] }), mon(data, "81-ashveil", 50, { ability: "turbine" })], { format: "doubles" });
    b.useMove(active(b, 0, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(b, 0, 1).boosts.spa).toBe(1);
    expect(active(b, 1, 1).boosts.spa).toBe(0);
  });
});

describe("type absorb + reflect (Conductor) and absorb + boost (Amassing)", () => {
  it("absorbs Electric: heals 25% and reflects half the calculated damage", () => {
    const b = battle(data, [mon(data, "407-ashveil", 50, { moves: ["voltaic-snipe"] })], [mon(data, "81-ashveil", 50, { ability: "conductor" })]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("voltaic-snipe");
    t.hp = Math.floor(t.maxHp / 2);
    const before = t.hp;
    const would = b.computeDamage(u, t, mv, ctx(mv.type, mv.power)).damage;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBe(before + Math.floor(t.maxHp * 0.25));
    expect(u.maxHp - u.hp).toBe(Math.floor(would * 0.5));
  });
  it("absorbs Grass with an Attack boost and no damage", () => {
    const b = battle(data, [mon(data, "3")], [mon(data, "526-ashveil-2", 50, { ability: "amassing" })]);
    const t = active(b, 1);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: moveIdx(active(b, 0), "3") });
    expect(t.hp).toBe(t.maxHp);
    expect(t.boosts.atk).toBe(1);
  });
});

describe("two-way HP threshold forms (aboveForm / belowForm)", () => {
  it("cluster form above 50%, solo at or below, and back again when healed", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "525-ashveil-2", 50, { ability: "schooling-50" })]);
    const t = active(b, 1);
    expect(t.formId).toBe("525-ashveil-2-schooled"); // settles on entry
    b.applyDamage(t, t.hp - Math.floor(t.maxHp * 0.5));
    expect(t.formId).toBe("525-ashveil-2-solo");
    b.heal(t, t.maxHp);
    expect(t.formId).toBe("525-ashveil-2-schooled");
  });
  it("'base' as a form key means the root species", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "526-ashveil-2", 50, { ability: "amassing" })]);
    const t = active(b, 1);
    expect(t.formId).toBe("526-ashveil-2");
    b.applyDamage(t, Math.ceil(t.maxHp * 0.6));
    expect(t.formId).toBe("526-ashveil-2-amassed");
    b.heal(t, t.maxHp);
    expect(t.formId).toBe("526-ashveil-2");
  });
});

describe("field condition without refresh (Gravitic Pull)", () => {
  it("sets the field on entry and a second holder can't reset its timer", () => {
    const b = battle(data, [mon(data, "524-ashveil-1", 50, { ability: "gravitic-pull" }), mon(data, "524-ashveil-1", 50, { ability: "gravitic-pull" })], [mon(data, "5")]);
    expect(b.pseudo.get("gravity")).toBe(5);
    b.endOfTurn(); b.endOfTurn();
    expect(b.pseudo.get("gravity")).toBe(3);
    b.doSwitch(b.sides[0], 0, 1);
    expect(b.pseudo.get("gravity")).toBe(3);
    expect(b.log.some((l) => l.includes("already in effect"))).toBe(true);
    expect(b.isGrounded(active(b, 1))).toBe(true); // stubbed field still grounds airborne types
  });
});

describe("stance change with form keys + mega from a stance form", () => {
  const cannon = () => mon(data, "563-enraged", 50, { moves: ["enraged-cannon", "15"], item: data.getSpecies("563-enraged-mega").requiredItem });

  it("attacks in the unleashed form, returns to the base form for status moves", () => {
    const b = battle(data, [cannon()], [mon(data, "4", 60)], {}, new ScriptedRng([0.1]));
    const u = active(b, 0), t = active(b, 1);
    const before = t.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(u.formId).toBe("563-enraged-unleashed");
    const mv = data.getMove("enraged-cannon");
    expect(before - t.hp).toBe(Math.min(before, b.computeDamage(u, t, mv, ctx(mv.type, mv.power)).damage));
    expect(t.volatiles.get("taunt")).toBe(3);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 1 });
    expect(u.formId).toBe("563-enraged"); // "coffin" resolves to the base species by name
  });

  it("can mega evolve while in the unleashed form; the mega ability then stops stance swaps", () => {
    const b = battle(data, [cannon()], [mon(data, "4", 60)], {}, new ScriptedRng([0.1]));
    const u = active(b, 0);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.megaEvolve(u)).toBe(true);
    expect(u.formId).toBe("563-enraged-mega");
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 1 });
    expect(u.formId).toBe("563-enraged-mega");
  });
});

describe("step-array contact recoil (Splintered Shards)", () => {
  it("1/8 -> 1/6 -> 1/4, then stays at 1/4", () => {
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "94-ashveil", 100, { ability: "splintered-shards" })]);
    const u = active(b, 0);
    const losses: number[] = [];
    for (let i = 0; i < 4; i++) {
      u.hp = u.maxHp;
      b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "7") });
      losses.push(u.maxHp - u.hp);
    }
    expect(losses).toEqual([0.125, 0.1667, 0.25, 0.25].map((p) => Math.floor(u.maxHp * p)));
  });
});

describe("type override + power boost + neutral effectiveness (Neutralise)", () => {
  it("converts to the override type, boosts power 1.2x and ignores resistance", () => {
    const b = battle(data, [mon(data, "474-mega", 50, { ability: "neutralise", moves: ["1"] })], [mon(data, "4", 100)]);
    const u = active(b, 0), t = active(b, 1), mv = data.getMove("1");
    expect(data.typeEffectiveness(mv.type, t.types)).toBeLessThan(1);
    const r = b.resolveMoveType(u, mv);
    expect(r).toEqual({ type: "Normal", powerMult: 1.2, ignoreTypeChart: true });
    const expected = b.computeDamage(u, t, mv, ctx("Normal", Math.floor(mv.power * 1.2), { ignoreTypeChart: true }));
    expect(expected.eff).toBe(1);
    const before = t.hp;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(before - t.hp).toBe(expected.damage);
  });
});

describe("singles STAB / doubles splash (Current Flux)", () => {
  it("raises STAB to 1.75x in singles", () => {
    const withAb = battle(data, [mon(data, "407-ashveil", 50, { ability: "current-flux" })], [mon(data, "1")]);
    const without = battle(data, [mon(data, "407-ashveil", 50, { ability: "sniper" })], [mon(data, "1")]);
    const mv = data.getMove("voltaic-snipe");
    const d1 = withAb.computeDamage(active(withAb, 0), active(withAb, 1), mv, ctx(mv.type, mv.power)).damage;
    const d0 = without.computeDamage(active(without, 0), active(without, 1), mv, ctx(mv.type, mv.power)).damage;
    expect(d1 / d0).toBeCloseTo(1.75 / 1.5, 1);
  });
  it("splashes the target's ally at half power in doubles", () => {
    const b = battle(data, [mon(data, "407-ashveil", 50, { ability: "current-flux", moves: ["voltaic-snipe"] }), mon(data, "1")],
      [mon(data, "1"), mon(data, "3")], { format: "doubles" });
    const u = active(b, 0, 0), splash = active(b, 1, 1), mv = data.getMove("voltaic-snipe");
    const exp = b.computeDamage(u, splash, mv, ctx(mv.type, Math.floor(mv.power * 0.5))).damage;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(splash.maxHp - splash.hp).toBe(Math.min(splash.maxHp, exp));
  });
});

describe("multi-hit with guaranteed hits and late accuracy decay (Torque Screw)", () => {
  const setup = (rng: ScriptedRng) => {
    const b = battle(data, [mon(data, "703-ashveil", 5, { moves: ["torque-screw"] })], [mon(data, "5", 100)], {}, rng);
    return { b, u: active(b, 0) };
  };
  it("hits 2-3 land without rolling once hit 1 connects", () => {
    const { b, u } = setup(new ScriptedRng([], 0.999)); // 99.9 passes 100% but fails every decayed check
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(hitCount(b.log)).toBe(3);
  });
  it("hit 4 rolls at 90, hit 5 at 75 (penalties measured from base accuracy)", () => {
    // per hit: [accuracy roll if any], crit roll, damage roll
    const rng = new ScriptedRng([0.5, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.89, 0.99, 0.99, 0.75]);
    const { b, u } = setup(rng);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(hitCount(b.log)).toBe(4); // 89 < 90 hits, 75 is not < 75 so hit 5 misses
  });
  it("hits 6 and 7 roll at 60 and 40", () => {
    const rng = new ScriptedRng([0.5, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0, 0.99, 0.99, 0, 0.99, 0.99, 0.59, 0.99, 0.99, 0.40]);
    const { b, u } = setup(rng);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(hitCount(b.log)).toBe(6);
  });
  it("caps at 7 hits even with perfect rolls: the 100% penalty on hit 8 cannot be passed", () => {
    const { b, u } = setup(new ScriptedRng([], 0));
    b.useMove(u, { kind: "move", slot: 0, moveIndex: 0 });
    expect(hitCount(b.log)).toBe(7);
  });
});

describe("hazard on hit (Porcelain Debris)", () => {
  it("adds one layer per hit and damages grounded switch-ins by layer", () => {
    const b = battle(data, [mon(data, "94-ashveil", 50)], [mon(data, "4", 80), mon(data, "1", 50)]);
    const u = active(b, 0);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "porcelain-debris") });
    expect(b.sides[1].hazards.get("spikes")).toBe(1);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "porcelain-debris") });
    expect(b.sides[1].hazards.get("spikes")).toBe(2);
    b.doSwitch(b.sides[1], 0, 1);
    const inc = active(b, 1);
    expect(inc.maxHp - inc.hp).toBe(Math.floor(inc.maxHp * data.hazards.get("spikes")!.layerPercents![1]));
  });
});

describe("gender-conditional volatiles (Sorrowful Cannon)", () => {
  const run = (targetGender: "M" | "F") => {
    const b = battle(data, [mon(data, "563-sorrowful", 50, { moves: ["sorrowful-cannon"] })], [mon(data, "4", 90, { gender: targetGender })], {}, new ScriptedRng([0.1]));
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    return active(b, 1).volatiles;
  };
  it("opposite-gender target: infatuation only", () => {
    const v = run("M");
    expect(v.has("infatuation")).toBe(true);
    expect(v.has("torment")).toBe(false);
  });
  it("female target: torment only", () => {
    const v = run("F");
    expect(v.has("torment")).toBe(true);
    expect(v.has("infatuation")).toBe(false);
  });
});

describe("redirection and snipe bypass (doubles)", () => {
  const setup = () => {
    const b = battle(data,
      [mon(data, "2", 50, { ability: "lure-rod", moves: ["19", "7"] }), mon(data, "3", 50)],
      [mon(data, "407-ashveil", 50, { moves: ["2", "voltaic-snipe", "1"] }), mon(data, "1")], { format: "doubles" });
    return { b, lure: active(b, 0, 0), partner: active(b, 0, 1), atk: active(b, 1, 0) };
  };
  it("a redirect ability draws in matching-type moves aimed at its ally", () => {
    const { b, lure, partner, atk } = setup();
    b.useMove(atk, { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 1 } });
    expect(partner.hp).toBe(partner.maxHp);
    expect(lure.hp).toBeLessThan(lure.maxHp);
  });
  it("other types are not drawn in", () => {
    const { b, lure, partner, atk } = setup();
    b.useMove(atk, { kind: "move", slot: 0, moveIndex: 2, target: { side: 0, slot: 1 } });
    expect(partner.hp).toBeLessThan(partner.maxHp);
    expect(lure.hp).toBe(lure.maxHp);
  });
  it("the redirect volatile draws in everything except snipe moves, and lasts one turn", () => {
    const { b, lure, partner, atk } = setup();
    b.useMove(lure, { kind: "move", slot: 0, moveIndex: 0 });
    expect(lure.volatiles.has("redirect")).toBe(true);
    b.useMove(atk, { kind: "move", slot: 0, moveIndex: 2, target: { side: 0, slot: 1 } });
    expect(partner.hp).toBe(partner.maxHp);
    b.useMove(atk, { kind: "move", slot: 0, moveIndex: 1, target: { side: 0, slot: 1 } });
    expect(partner.hp).toBeLessThan(partner.maxHp);
    b.endOfTurn();
    expect(lure.volatiles.has("redirect")).toBe(false);
  });
  it("does nothing in singles", () => {
    const b = new Battle(data, [mon(data, "3")], [mon(data, "407-ashveil", 50, { moves: ["2"] })], { format: "singles", rng: new ScriptedRng() });
    b.start();
    expect(b.redirect(active(b, 1), data.getMove("2"), "Water", active(b, 0))).toBe(active(b, 0));
  });
});

describe("healPercent normalisation in the engine", () => {
  it("reads 25 as 25% even if a data file skips the converter", () => {
    const d = convertedData().data;
    d.getAbility("conductor").hooks.onTryHit!.healPercent = 25;
    const b = battle(d, [mon(d, "407-ashveil", 50, { moves: ["voltaic-snipe"] })], [mon(d, "81-ashveil", 50, { ability: "conductor" })]);
    const t = active(b, 1);
    t.hp = 10;
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBe(10 + Math.floor(t.maxHp * 0.25));
  });
});
