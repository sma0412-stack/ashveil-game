import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves, volatiles and items.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-bond", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-pact" }] },
  { id: "t-swap", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "swapPositions", stall: true }] },
  { id: "t-bless", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "heal", percent: 0.25, withAllies: true }, { type: "cureStatus", quiet: true, withAllies: true }] },
  { id: "t-toss", type: "Normal", category: "physical", power: 0, target: "normal", accuracy: null, flags: [], onHitEffects: [], flingsItem: true },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.volatiles.set("t-pact", { id: "t-pact", name: "Pact", startMessage: "", endMessage: "", endsOnOwnMove: true, failsIfRepeated: true } as never);
  data.items.set("t-herb", { id: "t-herb", name: "Herb", category: "held", description: "", held: { restoresLoweredStats: true }, fling: { power: 10 } } as never);
  return data;
}
const mv = (i: number, slot = 0) => ({ kind: "move" as const, slot, moveIndex: i });
const doubles = { format: "doubles" as const };

describe("leftovers batch", () => {
  it("a failsIfRepeated volatile fails on the very next use, and works again after", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-bond", "t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.volatiles.has("t-pact")).toBe(true);
    b.useMove(me, mv(0));
    expect(me.volatiles.has("t-pact")).toBe(false);
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    b.useMove(me, mv(0));
    expect(me.volatiles.has("t-pact")).toBe(true);
  });

  it("position swapping shares Protect's counter", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-swap"] }), mon(data, "3", 50, { moves: ["t-wait"] })],
      [mon(data, "2", 50, { moves: ["t-wait"] }), mon(data, "2", 50, { moves: ["t-wait"] })], doubles, new ScriptedRng([], 0.9));
    const me = b.sides[0].active[0]!;
    b.useMove(me, mv(0));
    expect(b.sides[0].active[1]).toBe(me);
    b.useMove(me, mv(0, 1));
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    expect(b.sides[0].active[1]).toBe(me);
  });

  it("heals and cures allies too", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-bless"] }), mon(data, "3", 50, { moves: ["t-wait"] })],
      [mon(data, "2", 50, { moves: ["t-wait"] }), mon(data, "2", 50, { moves: ["t-wait"] })], doubles);
    const [me, pal] = [b.sides[0].active[0]!, b.sides[0].active[1]!];
    me.hp = 10; pal.hp = 10; pal.status = "psn";
    b.useMove(me, mv(0));
    expect(me.hp).toBeGreaterThan(10);
    expect(pal.hp).toBe(10 + Math.round(pal.maxHp / 4));
    expect(pal.status).toBeNull();
  });

  it("a flung herb works on the target", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-toss"], item: "t-herb" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    foe.boosts.def = -2;
    b.useMove(active(b, 0), mv(0));
    expect(foe.boosts.def).toBe(0);
  });
});

describe("added effects per hit", () => {
  it("rolls a multi-hit move's added effect after every hit", async () => {
    const data = await load();
    data.moves.set("t-double", { id: "t-double", name: "t-double", type: "Normal", category: "physical", power: 20, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, multiHit: { hits: 2 }, flags: [],
      onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 }, chance: 100 }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-double"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.boosts.atk).toBe(2);
  });
});

describe("fields that allow repeats", () => {
  it("lets a failsIfRepeated volatile be set again", async () => {
    const data = await load();
    data.terrains.set("t-spooky", { id: "t-spooky", name: "Spooky", defaultTurns: 0, typeMultipliers: {}, allowsRepeats: true } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-bond"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.setTerrain("t-spooky", 0, undefined, true, true);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    b.useMove(me, mv(0));
    expect(me.volatiles.has("t-pact")).toBe(true);
  });
});

describe("field volatile residuals", () => {
  it("replaces a volatile's residual while the field is up, except for exceptTypes", async () => {
    const data = await load();
    data.volatiles.set("t-roots", { id: "t-roots", name: "Roots", startMessage: "", endMessage: "", residual: { healPercent: 0.0625, message: "{name} drank." } } as never);
    data.terrains.set("t-sour", { id: "t-sour", name: "Sour", defaultTurns: 0, typeMultipliers: {},
      volatileResiduals: { "t-roots": { healPercent: 0, damagePercent: 0.125, message: "{name} drank something sour!", exceptTypes: ["t-nope"] } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.setTerrain("t-sour", 0, undefined, true, true);
    const me = active(b, 0);
    me.volatiles.set("t-roots", 0);
    const hp = me.hp;
    b.volatileResiduals(me);
    expect(me.hp).toBe(hp - Math.floor(me.maxHp * 0.125));
    expect(b.log.join("\n")).toContain("drank something sour!");
  });
});

describe("field volatile turns", () => {
  it("sets a volatile's length from the field", async () => {
    const data = await load();
    data.volatiles.set("t-float", { id: "t-float", name: "Float", startMessage: "", endMessage: "", duration: 5 } as never);
    data.terrains.set("t-long", { id: "t-long", name: "Long", defaultTurns: 0, typeMultipliers: {}, volatileTurns: { "t-float": 8 } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.addVolatile(me, me, "t-float");
    expect(me.volatiles.get("t-float")).toBe(5);
    me.volatiles.delete("t-float");
    b.setTerrain("t-long", 0, undefined, true, true);
    b.addVolatile(me, me, "t-float");
    expect(me.volatiles.get("t-float")).toBe(8);
  });
});

describe("field volatile residuals by move", () => {
  it("only patches a volatile set by one of the listed moves", async () => {
    const data = await load();
    data.volatiles.set("t-held", { id: "t-held", name: "Held", startMessage: "", endMessage: "", residual: { damagePercent: 0.125, message: "{name} is squeezed." } } as never);
    for (const id of ["t-squeeze", "t-hug"]) data.moves.set(id, { id, name: id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-held" }] } as never);
    data.terrains.set("t-tight", { id: "t-tight", name: "Tight", defaultTurns: 0, typeMultipliers: {},
      volatileResiduals: { "t-held": { damagePercent: 0.25, moves: ["t-squeeze"] } } } as never);
    const run = (move: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: [move] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
      b.setTerrain("t-tight", 0, undefined, true, true);
      const foe = active(b, 1);
      b.useMove(active(b, 0), mv(0));
      const hp = foe.hp;
      b.volatileResiduals(foe);
      return (hp - foe.hp) / foe.maxHp;
    };
    expect(run("t-squeeze")).toBeCloseTo(0.25, 1);
    expect(run("t-hug")).toBeCloseTo(0.125, 1);
  });
});

describe("natural field type", () => {
  it("gives a naturalFieldType holder the field's natural type", async () => {
    const data = await load();
    data.abilities.set("t-copycolor", { id: "t-copycolor", name: "Copycolor", description: "", hooks: { naturalFieldType: true } } as never);
    data.terrains.set("t-glow", { id: "t-glow", name: "Glow", defaultTurns: 0, typeMultipliers: {}, naturalType: "Fire" } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-copycolor" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    b.setTerrain("t-glow", 0, undefined, true, true);
    expect(active(b, 0).types).toEqual(["Fire"]);
  });
});

describe("field type guard", () => {
  it("halves damage from the field's natural type until switch-out, and does nothing with no field", async () => {
    const data = await load();
    data.moves.set("t-hunker", { id: "t-hunker", name: "t-hunker", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
      target: "self", critRate: 0, flags: [], onHitEffects: [{ type: "fieldTypeGuard", multiplier: 0.5 }] } as never);
    data.terrains.set("t-glow", { id: "t-glow", name: "Glow", defaultTurns: 0, typeMultipliers: {}, naturalType: "Fire" } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-hunker"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.typeGuard).toBeNull();
    b.setTerrain("t-glow", 0, undefined, true, true);
    b.useMove(me, mv(0));
    expect(me.typeGuard).toEqual({ type: "Fire", multiplier: 0.5 });
    me.resetOnSwitchOut();
    expect(me.typeGuard).toBeNull();
  });
});

describe("fields that waive a weather requirement", () => {
  it("lets a weather-bound side condition be set without the weather", async () => {
    const data = await load();
    data.sideConditions.set("t-shimmer", { id: "t-shimmer", name: "Shimmer", defaultTurns: 5, requiresWeather: ["t-frost"], startMessage: "" } as never);
    data.moves.set("t-veil", { id: "t-veil", name: "t-veil", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
      target: "self", critRate: 0, flags: [], onHitEffects: [{ type: "setSideCondition", condition: "t-shimmer" }] } as never);
    data.terrains.set("t-prism", { id: "t-prism", name: "Prism", defaultTurns: 0, typeMultipliers: {}, waivesWeatherFor: ["t-shimmer"] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-veil"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(b.sides[0].conditions.has("t-shimmer")).toBe(false);
    b.setTerrain("t-prism", 0, undefined, true, true);
    b.useMove(me, mv(0));
    expect(b.sides[0].conditions.has("t-shimmer")).toBe(true);
  });
});

describe("field hazard types", () => {
  it("makes a type-scaled hazard use the field's type and message", async () => {
    const data = await load();
    data.hazards.set("t-shards", { id: "t-shards", name: "Shards", kind: "typeScaled", type: "Normal", basePercent: 0.125 } as never);
    data.terrains.set("t-kiln", { id: "t-kiln", name: "Kiln", defaultTurns: 0, typeMultipliers: {},
      hazardTypes: { "t-shards": { type: "Fire", message: "{name} was hurt by hot shards!" } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] }), mon(data, "2", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    b.setTerrain("t-kiln", 0, undefined, true, true);
    b.sides[0].hazards.set("t-shards", 1);
    b.onEntry(active(b, 0));
    expect(b.log.join("\n")).toContain("was hurt by hot shards!");
  });
});

describe("gulp missile", () => {
  it("catches on its move and spits the catch at the next attacker", async () => {
    const data = await load();
    data.moves.set("t-dunk", { id: "t-dunk", name: "t-dunk", type: "Normal", category: "special", power: 10, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, flags: [], onHitEffects: [] } as never);
    data.moves.set("t-jab", { id: "t-jab", name: "t-jab", type: "Normal", category: "physical", power: 10, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, flags: [], onHitEffects: [] } as never);
    data.abilities.set("t-gulp", { id: "t-gulp", name: "Gulp", description: "", hooks: { gulpMissile: { moves: ["t-dunk"], catches: [
      { minHpPercent: 0.5, damagePercent: 0.25, stats: { def: -1 }, catchMessage: "{name} caught one!" }, { damagePercent: 0.25, status: "par" }] } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-dunk"], ability: "t-gulp" })], [mon(data, "2", 50, { moves: ["t-jab"] })]);
    b.weather = null;
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, mv(0));
    expect(me.gulpCatch?.stats).toEqual({ def: -1 });
    const hp = foe.hp;
    b.useMove(foe, mv(0));
    expect(foe.hp).toBe(hp - Math.floor(foe.maxHp * 0.25));
    expect(foe.boosts.def).toBe(-1);
    expect(me.gulpCatch).toBeNull();
    me.hp = Math.floor(me.maxHp / 2);
    b.useMove(me, mv(0));
    expect(me.gulpCatch?.status).toBe("par");
  });
});

describe("failsIfUserHas", () => {
  it("fails when the user already has the volatile", async () => {
    const data = await load();
    data.volatiles.set("t-stand", { id: "t-stand", name: "Stand", startMessage: "{name} stands firm!", endMessage: "", trapsHolder: true } as never);
    data.moves.set("t-dig-in", { id: "t-dig-in", name: "t-dig-in", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
      target: "self", critRate: 0, flags: [], failsIfUserHas: ["t-stand"], onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }, { type: "volatile", volatile: "t-stand" }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-dig-in"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    b.useMove(me, mv(0));
    expect(me.boosts.atk).toBe(1);
    expect(b.log.join("\n")).toContain("But it failed!");
  });
});

describe("countsAsSecondary", () => {
  it("makes a move count as having an added effect", async () => {
    const data = await load();
    const base = { id: "t-chip", name: "t-chip", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, flags: [], onHitEffects: [] };
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    expect(b.hasSecondary(base as never)).toBe(false);
    expect(b.hasSecondary({ ...base, countsAsSecondary: true } as never)).toBe(true);
  });
});

describe("download amounts and liquid ooze multiplier", () => {
  it("raises by stages or both stats", async () => {
    const data = await load();
    for (const [id, dl, want] of [["t-dl2", { stages: 2 }, 2], ["t-dlb", { both: true }, 1]] as const) {
      data.abilities.set(id, { id, name: id, description: "", hooks: { onSwitchIn: { download: dl } } } as never);
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: id })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
      const me = active(b, 0);
      me.boosts.atk = 0; me.boosts.spa = 0;
      b.runSwitchInAbility(me);
      if ("both" in dl) { expect(me.boosts.atk).toBe(1); expect(me.boosts.spa).toBe(1); }
      else expect(me.boosts.atk + me.boosts.spa).toBe(want);
    }
  });
  it("multiplies Liquid Ooze damage", async () => {
    const data = await load();
    data.abilities.set("t-ooze2", { id: "t-ooze2", name: "Ooze2", description: "", hooks: { drainHurts: 2 } } as never);
    data.moves.set("t-sip", { id: "t-sip", name: "t-sip", type: "Normal", category: "special", power: 60, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, flags: [], onHitEffects: [{ type: "drain", percentOfDamage: 0.5 }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-sip"] })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-ooze2" })]);
    b.weather = null;
    const me = active(b, 0), foe = active(b, 1);
    const hp0 = me.hp, fhp = foe.hp;
    b.useMove(me, mv(0));
    const dealt = fhp - foe.hp;
    expect(hp0 - me.hp).toBe(Math.floor(Math.round(dealt * 0.5) * 2));
  });
});

describe("grounded hook condition", () => {
  it("applies only while the holder is on the ground", async () => {
    const data = await load();
    data.abilities.set("t-ground-fast", { id: "t-ground-fast", name: "t-ground-fast", description: "", hooks: { statMultipliers: [{ stats: { spe: 2 }, grounded: true }] } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-ground-fast" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    const fast = b.stat(me, "spe");
    data.volatiles.set("t-float", { id: "t-float", name: "Float", startMessage: "", endMessage: "", airborne: true } as never);
    b.addVolatile(me, me, "t-float");
    expect(b.isGrounded(me)).toBe(false);
    expect(b.stat(me, "spe")).toBeLessThan(fast);
  });
});

describe("residual heal message", () => {
  it("uses the entry's message", async () => {
    const data = await load();
    data.abilities.set("t-soak", { id: "t-soak", name: "t-soak", description: "", hooks: { onResidual: [{ healPercent: 0.125, statused: false, message: "{name} soaked it up!" }] } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-soak" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    const me = active(b, 0);
    me.hp = 1;
    b.endOfTurn();
    expect(me.hp).toBe(1 + Math.floor(me.maxHp / 8));
    expect(b.log.join("\n")).toContain(`${me.name} soaked it up!`);
  });
});

describe("alwaysCrit and critStageByTargetHp", () => {
  it("always crits, and scales crit stage by target HP", async () => {
    const data = await load();
    data.abilities.set("t-ruthless", { id: "t-ruthless", name: "t-ruthless", description: "", hooks: { alwaysCrit: { grounded: true } } } as never);
    data.abilities.set("t-finisher", { id: "t-finisher", name: "t-finisher", description: "", hooks: { critStageByTargetHp: [{ below: 0.8, stage: 1 }, { below: 0.4, stage: 3 }] } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-ruthless" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-finisher" })]);
    const me = active(b, 0), foe = active(b, 1);
    for (let i = 0; i < 20; i++) expect(b.rollCrit(0, me, foe)).toBe(true);
    foe.hp = foe.maxHp; me.hp = me.maxHp;
    let n = 0;
    for (let i = 0; i < 200; i++) if (b.rollCrit(0, foe, me)) n++;
    expect(n).toBeLessThan(40);
    me.hp = Math.floor(me.maxHp * 0.3);
    for (let i = 0; i < 20; i++) expect(b.rollCrit(0, foe, me)).toBe(true);
  });
});

describe("neutralizesWeaknessOf, pressure count and minPriority", () => {
  it("cancels weaknesses of the holder's listed types", async () => {
    const data = await load();
    data.abilities.set("t-scale", { id: "t-scale", name: "t-scale", description: "", hooks: { neutralizesWeaknessOf: ["Water"] } } as never);
    const hit = { id: "t-leaf", name: "t-leaf", type: "Grass", category: "special", power: 50, accuracy: null, pp: 5, priority: 0, target: "normal", critRate: 0, flags: [] } as never;
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-scale" })]);
    const b2 = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    expect(active(b, 1).types).toEqual(["Water"]);
    expect(b.effectiveness("Grass", active(b, 1), undefined, hit)).toBe(1);
    expect(b2.effectiveness("Grass", active(b2, 1), undefined, hit)).toBe(2);
  });
  it("uses the given PP count and matches only the move's own priority", async () => {
    const data = await load();
    data.abilities.set("t-press3", { id: "t-press3", name: "t-press3", description: "", hooks: { pressure: 3 } } as never);
    data.moves.set("t-jab", { id: "t-jab", name: "t-jab", type: "Normal", category: "physical", power: 20, accuracy: null, pp: 20, priority: 1, target: "normal", critRate: 0, flags: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-jab"] })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-press3" })]);
    b.weather = null;
    b.runTurn([mv(0)], [mv(0)]);
    expect(active(b, 0).ref.moves[0].pp).toBe(17);
    expect(b.moveMatches({ minPriority: 1 }, data.moves.get("t-jab")!, "Normal")).toBe(true);
    expect(b.moveMatches({ minPriority: 2 }, data.moves.get("t-jab")!, "Normal")).toBe(false);
  });
});

describe("field volatileResiduals stats", () => {
  it("replaces the volatile's residual stat changes", async () => {
    const data = await load();
    data.volatiles.set("t-squeeze", { id: "t-squeeze", name: "Squeeze", startMessage: "", endMessage: "", residualStats: { def: -1 } } as never);
    const tid = [...data.terrains.keys()][0];
    const t = data.terrains.get(tid)!;
    (t as { volatileResiduals?: unknown }).volatileResiduals = { "t-squeeze": { stats: { def: -2, spd: -2 } } };
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.addVolatile(me, me, "t-squeeze");
    b.volatileResiduals(me);
    expect(me.boosts.def).toBe(-1);
    b.setTerrain(tid, 0, undefined, true, true);
    b.volatileResiduals(me);
    expect(me.boosts.def).toBe(-3);
    expect(me.boosts.spd).toBe(-2);
  });
});

describe("absorb volatile and switch-in self volatile", () => {
  it("adds the volatile when absorbing and on entry", async () => {
    const data = await load();
    data.volatiles.set("t-kindled", { id: "t-kindled", name: "Kindled", startMessage: "{name} is kindled!", endMessage: "", powerBoost: { types: ["Fire"], multiplier: 1.5 } } as never);
    data.abilities.set("t-soak-fire", { id: "t-soak-fire", name: "t-soak-fire", description: "", hooks: { onTryHit: { absorbType: "Fire", volatile: "t-kindled" } } } as never);
    data.abilities.set("t-lit", { id: "t-lit", name: "t-lit", description: "", hooks: { onSwitchIn: { selfVolatile: "t-kindled" } } } as never);
    data.moves.set("t-ember", { id: "t-ember", name: "t-ember", type: "Fire", category: "special", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, flags: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-ember"] })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-soak-fire" })]);
    const me = active(b, 0), foe = active(b, 1);
    const hp = foe.hp;
    b.useMove(me, mv(0));
    expect(foe.hp).toBe(hp);
    expect(foe.volatiles.has("t-kindled")).toBe(true);
    const b2 = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-lit" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b2.runSwitchInAbility(active(b2, 0));
    expect(active(b2, 0).volatiles.has("t-kindled")).toBe(true);
  });
});

describe("residual volatile", () => {
  it("adds the volatile at the end of the turn", async () => {
    const data = await load();
    data.volatiles.set("t-glow", { id: "t-glow", name: "Glow", startMessage: "{name} glows!", endMessage: "" } as never);
    data.abilities.set("t-glower", { id: "t-glower", name: "t-glower", description: "", hooks: { onResidual: [{ grounded: true, volatile: "t-glow" }] } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-glower" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    active(b, 0).activeTurns = 1;
    b.endOfTurn();
    expect(active(b, 0).volatiles.has("t-glow")).toBe(true);
  });
});

describe("intimidate immunity, onIntimidated and burn damage multiplier", () => {
  it("blocks only the Attack drop and reacts to it", async () => {
    const data = await load();
    data.abilities.set("t-scare", { id: "t-scare", name: "t-scare", description: "", hooks: { onSwitchIn: { foeStats: { atk: -1 } } } } as never);
    data.abilities.set("t-calm", { id: "t-calm", name: "t-calm", description: "", hooks: { intimidateImmune: true } } as never);
    data.abilities.set("t-jumpy", { id: "t-jumpy", name: "t-jumpy", description: "", hooks: { onIntimidated: { spe: 1 } } } as never);
    for (const [ab, atk, spe] of [["t-calm", 0, 0], ["t-jumpy", -1, 1]] as const) {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-scare" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: ab })]);
      const foe = active(b, 1);
      foe.boosts.atk = 0; foe.boosts.spe = 0;
      b.runSwitchInAbility(active(b, 0));
      expect(foe.boosts.atk).toBe(atk);
      expect(foe.boosts.spe).toBe(spe);
    }
  });
  it("scales burn damage", async () => {
    const data = await load();
    data.abilities.set("t-coolskin", { id: "t-coolskin", name: "t-coolskin", description: "", hooks: { burnDamageMultiplier: 0.5 } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-coolskin" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    const me = active(b, 0);
    me.status = "brn";
    const hp = me.hp;
    b.endOfTurn();
    expect(hp - me.hp).toBe(Math.floor(Math.max(1, Math.floor(me.maxHp / 16)) * 0.5));
  });
});

describe("end-of-turn HP forms, minLevel, regional form keys and inForm", () => {
  const addForms = (data: Awaited<ReturnType<typeof load>>) => {
    const base = data.species.get("1")!;
    for (const [id, bs] of [["1-calm", "1"], ["1-region", "1"], ["1-region-calm", "1"]] as const)
      data.species.set(id, { ...base, id, name: `${base.name} ${id}`, baseSpecies: bs, baseStats: { ...base.baseStats, def: base.baseStats.def + 40 } } as never);
    data.abilities.set("t-mood", { id: "t-mood", name: "t-mood", description: "", hooks: {
      onHpThreshold: { threshold: 0.5, aboveForm: "base", belowForm: "calm", atEndOfTurn: true, minLevel: 20 },
      statusImmunitiesWhen: [{ inForm: "calm", blocks: ["par"] }] } } as never);
  };
  it("changes only at the end of the turn and respects minLevel", async () => {
    const data = await load(); addForms(data);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-mood" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    const me = active(b, 0);
    b.applyDamage(me, me.hp - 1);
    expect(me.formId).toBe("1");
    b.endOfTurn();
    expect(me.formId).toBe("1-calm");
    const low = battle(data, [mon(data, "1", 10, { moves: ["t-wait"], ability: "t-mood" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    low.weather = null;
    const lm = active(low, 0);
    b.applyDamage(lm, lm.hp - 1);
    low.endOfTurn();
    expect(lm.formId).toBe("1");
  });
  it("finds a regional form's own forms and checks inForm", async () => {
    const data = await load(); addForms(data);
    const b = battle(data, [mon(data, "1-region", 50, { moves: ["t-wait"], ability: "t-mood" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.weather = null;
    const me = active(b, 0);
    expect(me.resolveForm("calm")).toBe("1-region-calm");
    expect(me.resolveForm("base")).toBe("1-region");
    expect(b.condOk(me, { inForm: "calm" })).toBe(false);
    b.applyDamage(me, me.hp - 1);
    b.endOfTurn();
    expect(me.formId).toBe("1-region-calm");
    expect(b.condOk(me, { inForm: "calm" })).toBe(true);
  });
});

describe("stance defensiveMoves", () => {
  it("returns to the defensive form only for listed moves", async () => {
    const data = await load();
    const base = data.species.get("1")!;
    data.species.set("1-sharp", { ...base, id: "1-sharp", name: "Sharp", baseSpecies: "1" } as never);
    data.abilities.set("t-stance", { id: "t-stance", name: "t-stance", description: "", hooks: { onBeforeMove: { stance: { offensiveForm: "sharp", defensiveForm: "base", defensiveMoves: ["t-guard"] } } } } as never);
    const st = (id: string) => ({ id, name: id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, flags: [], onHitEffects: [] });
    data.moves.set("t-guard", st("t-guard") as never);
    data.moves.set("t-other", st("t-other") as never);
    data.moves.set("t-cut", { ...st("t-cut"), category: "physical", power: 40, target: "normal" } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-cut", "t-other", "t-guard"], ability: "t-stance" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0)); expect(me.formId).toBe("1-sharp");
    b.useMove(me, mv(1)); expect(me.formId).toBe("1-sharp");
    b.useMove(me, mv(2)); expect(me.formId).toBe("1");
  });
});

describe("decoy brokenForm", () => {
  it("switches form when the decoy breaks and keeps it", async () => {
    const data = await load();
    const base = data.species.get("1")!;
    data.species.set("1-cracked", { ...base, id: "1-cracked", name: "Cracked", baseSpecies: "1" } as never);
    data.abilities.set("t-mask", { id: "t-mask", name: "t-mask", description: "", hooks: { decoy: { message: "The mask took it!", brokenForm: "cracked" } } } as never);
    data.moves.set("t-tap", { id: "t-tap", name: "t-tap", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, flags: [] } as never);
    const b = battle(data, [mon(data, "2", 50, { moves: ["t-tap"] })], [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-mask" })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(foe.decoyUsed).toBe(true);
    expect(foe.formId).toBe("1-cracked");
    foe.resetOnSwitchOut();
    expect(foe.formId).toBe("1");
    b.onEntry(foe);
    expect(foe.formId).toBe("1-cracked");
  });
});

describe("altModeForm and heroForm", () => {
  it("follows the mode and turns heroic after switching out", async () => {
    const data = await load();
    const base = data.species.get("1")!;
    for (const id of ["1-hungry", "1-champ"]) data.species.set(id, { ...base, id, name: id, baseSpecies: "1" } as never);
    data.abilities.set("t-moody2", { id: "t-moody2", name: "t-moody2", description: "", hooks: { alternatesMode: true, altModeForm: "hungry" } } as never);
    data.abilities.set("t-champ", { id: "t-champ", name: "t-champ", description: "", hooks: { heroForm: { form: "champ", message: "{name} rose up!" } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-moody2" })], [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-champ" })]);
    b.weather = null;
    const me = active(b, 0), foe = active(b, 1);
    b.endOfTurn();
    expect(me.formId).toBe("1-hungry");
    b.endOfTurn();
    expect(me.formId).toBe("1");
    foe.resetOnSwitchOut();
    b.onEntry(foe);
    expect(foe.formId).toBe("1-champ");
    expect(b.log.join("\n")).toContain(`${foe.name} rose up!`);
    foe.resetOnSwitchOut();
    b.onEntry(foe);
    expect(foe.formId).toBe("1-champ");
    expect(b.log.filter((l) => l.includes("rose up!")).length).toBe(1);
  });
});

describe("gulp catch form", () => {
  it("wears the catch's form until it spits it", async () => {
    const data = await load();
    const base = data.species.get("1")!;
    data.species.set("1-full", { ...base, id: "1-full", name: "Full", baseSpecies: "1" } as never);
    data.moves.set("t-scoop", { id: "t-scoop", name: "t-scoop", type: "Water", category: "special", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, flags: [] } as never);
    data.moves.set("t-tap", { id: "t-tap", name: "t-tap", type: "Normal", category: "physical", power: 20, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, flags: [] } as never);
    data.abilities.set("t-gulp", { id: "t-gulp", name: "t-gulp", description: "", hooks: { gulpMissile: { moves: ["t-scoop"], catches: [{ damagePercent: 0.1, form: "full" }] } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-scoop"], ability: "t-gulp" })], [mon(data, "3", 50, { moves: ["t-tap"] })]);
    b.weather = null;
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.formId).toBe("1-full");
    b.useMove(active(b, 1), mv(0));
    expect(me.formId).toBe("1");
  });
});

describe("entryForm", () => {
  it("takes the held item's form and ability on entry", async () => {
    const data = await load();
    const base = data.species.get("1")!;
    data.species.set("1-ancient", { ...base, id: "1-ancient", name: "Ancient", baseSpecies: "1", abilities: ["t-ancient-ab"], baseStats: { ...base.baseStats, atk: base.baseStats.atk + 50 } } as never);
    data.abilities.set("t-ancient-ab", { id: "t-ancient-ab", name: "t-ancient-ab", description: "", hooks: {} } as never);
    data.items.set("t-relic", { id: "t-relic", name: "Relic", category: "held", held: { species: ["1"], entryForm: { form: "ancient", adoptAbility: true, message: "{name} awakened!" } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], item: "t-relic" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.onEntry(me);
    expect(me.formId).toBe("1-ancient");
    expect(me.ability).toBe("t-ancient-ab");
    expect(b.log.join("\n")).toContain(`${me.name} awakened!`);
    const other = battle(data, [mon(data, "2", 50, { moves: ["t-wait"], item: "t-relic" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    other.onEntry(active(other, 0));
    expect(active(other, 0).formId).toBe("2");
  });
});

describe("entryForm moveSwap", () => {
  it("swaps moves for the battle and carries PP back", async () => {
    const data = await load();
    const base = data.species.get("1")!;
    data.species.set("1-crown", { ...base, id: "1-crown", name: "Crown", baseSpecies: "1" } as never);
    data.moves.set("t-old", { id: "t-old", name: "t-old", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, flags: [] } as never);
    data.moves.set("t-new", { id: "t-new", name: "t-new", type: "Normal", category: "physical", power: 90, accuracy: null, pp: 5, priority: 0, target: "normal", critRate: 0, flags: [] } as never);
    data.items.set("t-crown", { id: "t-crown", name: "Crown", category: "held", held: { species: ["1"], entryForm: { form: "crown", moveSwap: { "t-old": "t-new" } } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-old"], item: "t-crown" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.onEntry(me);
    expect(me.ref.moves[0].id).toBe("t-new");
    me.ref.moves[0].pp -= 1;
    me.resetOnSwitchOut();
    expect(me.ref.moves[0].id).toBe("t-old");
    expect(me.ref.moves[0].pp).toBe(me.ref.moves[0].maxPp - 1);
  });
});

describe("field move and ability tweaks (batch 2)", () => {
  const atk = (id: string, extra: Record<string, unknown>) => ({ id, name: id, type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...extra });
  it("rampageTurns 1 ends the rampage at once; rampageNoConfusion skips the confusion", async () => {
    const data = await load();
    data.moves.set("t-rage", atk("t-rage", { rampage: true, rampageTurns: 1 }) as never);
    data.moves.set("t-calm", atk("t-calm", { rampage: true, rampageTurns: 1, rampageNoConfusion: true }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-rage", "t-calm"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.locked).toBe(null);
    expect(me.volatiles.has("confusion")).toBe(true);
    me.volatiles.delete("confusion");
    b.useMove(me, mv(1));
    expect(me.locked).toBe(null);
    expect(me.volatiles.has("confusion")).toBe(false);
  });
  it("charge.skip lands a charging move the same turn", async () => {
    const data = await load();
    data.moves.set("t-zap", atk("t-zap", { charge: { message: "{name} charged!", skip: true } }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-zap"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, mv(0));
    expect(me.locked).toBe(null);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
  it("usesUpType untilTurnEnd gives the type back at the end of the turn", async () => {
    const data = await load();
    const own = active(battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]), 0).types[0];
    data.moves.set("t-flare", atk("t-flare", { type: own, usesUpType: { message: "{name} burned out!", untilTurnEnd: true } }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flare"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.types).not.toContain(own);
    b.endOfTurn();
    expect(me.types).toContain(own);
  });
  it("decoy meltsOnEntry breaks the decoy as the holder enters", async () => {
    const data = await load();
    data.abilities.set("t-ice", { id: "t-ice", name: "Ice", description: "", hooks: { decoy: { category: "physical", message: "x", meltsOnEntry: "{name} melted!" } } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-ice" })], [mon(data, "2", 50, {})]);
    const me = active(b, 0);
    b.onEntry(me);
    expect(me.decoyUsed).toBe(true);
    expect(b.log).toContain(`${me.name} melted!`);
  });
  it("volatileMultipliers scale field damage for creatures under a volatile", async () => {
    const data = await load();
    data.volatiles.set("t-tar", { id: "t-tar", name: "Tar", startMessage: "", endMessage: "" } as never);
    data.terrains.set("t-hot", { id: "t-hot", name: "Hot", defaultTurns: 0, typeMultipliers: {},
      endOfTurn: [{ damagePercent: 0.125, volatileMultipliers: { "t-tar": 2 } }] } as never);
    const lost = (tar: boolean) => {
      const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
      b.setTerrain("t-hot", 0, undefined, true, true);
      const me = active(b, 0);
      if (tar) me.volatiles.set("t-tar", -1);
      b.endOfTurn();
      return me.maxHp - me.hp;
    };
    expect(lost(true)).toBe(2 * lost(false));
  });
  it("trapsFoes status and ghosts", async () => {
    const data = await load();
    data.abilities.set("t-dream", { id: "t-dream", name: "Dream", description: "", hooks: { trapsFoes: { status: "slp" } } } as never);
    data.abilities.set("t-tag", { id: "t-tag", name: "Tag", description: "", hooks: { trapsFoes: { ghosts: true } } } as never);
    data.abilities.set("t-tag2", { id: "t-tag2", name: "Tag2", description: "", hooks: { trapsFoes: {} } } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { ability: "t-dream" })]);
    const me = active(b, 0);
    expect(b.canSwitchOut(me)).toBe(true);
    me.status = "slp";
    expect(b.canSwitchOut(me)).toBe(false);
    for (const [ab, out] of [["t-tag", false], ["t-tag2", true]] as const) {
      const g = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { ability: ab })]);
      const c = active(g, 0);
      c.typeOverride = ["Ghost"];
      expect(g.canSwitchOut(c)).toBe(out);
    }
  });
  it("waivesStatusFor lets a needsStatus volatile go on anyone", async () => {
    const data = await load();
    data.volatiles.set("t-night", { id: "t-night", name: "Night", startMessage: "{name} dreams!", endMessage: "", needsStatus: "slp" } as never);
    data.moves.set("t-scare", atk("t-scare", { category: "status", power: 0, onHitEffects: [{ type: "volatile", volatile: "t-night" }] }) as never);
    data.terrains.set("t-dark", { id: "t-dark", name: "Dark", defaultTurns: 0, typeMultipliers: {}, waivesStatusFor: ["t-night"] } as never);
    const run = (field: boolean) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-scare"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
      if (field) b.setTerrain("t-dark", 0, undefined, true, true);
      b.useMove(active(b, 0), mv(0));
      return active(b, 1).volatiles.has("t-night");
    };
    expect(run(false)).toBe(false);
    expect(run(true)).toBe(true);
  });
  it("onContact bothVolatileTurns and trapsAttacker", async () => {
    const data = await load();
    data.volatiles.set("t-doom", { id: "t-doom", name: "Doom", startMessage: "", endMessage: "", duration: 4, faintOnEnd: true } as never);
    if (!data.volatiles.has("trapped")) data.volatiles.set("trapped", { id: "trapped", name: "trapped", startMessage: "{name} can no longer escape!", endMessage: "", trapsHolder: true } as never);
    data.abilities.set("t-body", { id: "t-body", name: "Body", description: "", hooks: { onContact: { bothVolatile: "t-doom", bothVolatileTurns: 2, bothMessage: "Soon!", trapsAttacker: true } } } as never);
    data.moves.set("t-jab", atk("t-jab", { flags: ["contact"], power: 10 }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-jab"] })], [mon(data, "2", 100, { ability: "t-body", moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.volatiles.get("t-doom")).toBe(2);
    expect(me.volatiles.has("trapped")).toBe(true);
    expect(b.log.some((l) => l.endsWith("Soon!"))).toBe(true);
  });
});

describe("fixed damage, Metronome floor and quiet target cures", () => {
  const atk = (id: string, extra: Record<string, unknown>) => ({ id, name: id, type: "Normal", category: "special", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...extra });
  it("userLevel takes a multiplier", async () => {
    const data = await load();
    data.moves.set("t-shade", atk("t-shade", { fixedDamage: { kind: "userLevel", value: 1.5 } }) as never);
    const b = battle(data, [mon(data, "1", 31, { moves: ["t-shade"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(foe.maxHp - foe.hp).toBe(46);
  });
  it("levelRandom uses its min and max", async () => {
    const data = await load();
    data.moves.set("t-wave", atk("t-wave", { fixedDamage: { kind: "levelRandom", min: 200, max: 200 } }) as never);
    const b = battle(data, [mon(data, "1", 20, { moves: ["t-wave"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(foe.maxHp - foe.hp).toBe(40);
  });
  it("callsMove minPower leaves out weaker moves", async () => {
    const data = await load();
    data.moves.set("t-weak", atk("t-weak", { power: 40, category: "physical", flags: ["t-pick"] }) as never);
    data.moves.set("t-strong", atk("t-strong", { power: 90, category: "physical", flags: ["t-pick"] }) as never);
    data.moves.set("t-wag", atk("t-wag", { category: "status", callsMove: { from: "any", requireFlag: "t-pick", minPower: 70 } }) as never);
    for (let i = 0; i < 5; i++) {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-wag"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
      expect(b.calledMove(active(b, 0), data.moves.get("t-wag")!, undefined)?.id).toBe("t-strong");
    }
  });
  it("cureTarget statuses, quiet and message", async () => {
    const data = await load();
    data.moves.set("t-kiss", atk("t-kiss", { category: "status", onHitEffects: [{ type: "cureTarget", statuses: ["slp"], quiet: true, message: "{name} woke up!" }] }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-kiss"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    foe.status = "par";
    b.useMove(active(b, 0), mv(0));
    expect(foe.status).toBe("par");
    expect(b.log.at(-1)).toBe("But it failed!"); // a status move that does nothing at all still says so
    foe.status = "slp";
    b.useMove(active(b, 0), mv(0));
    expect(foe.status).toBe(null);
    expect(b.log).toContain(`${foe.name} woke up!`);
  });
});

describe("random drops and field-scaled weather and burn damage", () => {
  it("randomStat with a negative amount lowers a stat; as an added effect it says nothing when none can fall", async () => {
    const data = await load();
    data.moves.set("t-sap", { id: "t-sap", name: "t-sap", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "randomStat", stats: ["atk", "def"], amount: -1, quiet: true }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-sap"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(foe.boosts.atk + foe.boosts.def).toBe(-1);
    foe.boosts.atk = -6; foe.boosts.def = -6;
    b.applyEffects(active(b, 0), { ...data.getMove("t-sap"), category: "physical" }, [foe], new Set(), 0);
    expect(b.log).not.toContain("But it failed!");
    b.useMove(active(b, 0), mv(0));
    expect(b.log.at(-1)).toBe("But it failed!");
  });
  it("weatherDamage and burnDamageMultiplier change with the field", async () => {
    const data = await load();
    data.terrains.set("t-dune", { id: "t-dune", name: "Dune", defaultTurns: 0, typeMultipliers: {}, weatherDamage: { "t-sand": 0.25 }, burnDamageMultiplier: 0.5 } as never);
    data.weather.set("t-sand", { id: "t-sand", name: "Sand", defaultTurns: 5, typeMultipliers: {}, endOfTurnDamagePercent: 0.0625 } as never);
    const lost = (field: boolean, burn: boolean) => {
      const b = battle(data, [mon(data, "1", 100, {})], [mon(data, "2", 100, {})]);
      if (field) b.setTerrain("t-dune", 0, undefined, true, true);
      const me = active(b, 0);
      if (burn) me.status = "brn"; else b.weather = { id: "t-sand", turnsLeft: 5 } as never;
      b.endOfTurn();
      hp = me.maxHp;
      return me.maxHp - me.hp;
    };
    let hp = 0;
    expect(lost(false, false)).toBe(Math.floor(hp * 0.0625));
    expect(lost(true, false)).toBe(Math.floor(hp * 0.25));
    expect(lost(true, true)).toBe(Math.floor(lost(false, true) * 0.5));
  });
});

describe("crit and effectiveness hooks", () => {
  it("takesCrits makes every hit on the holder critical unless crit-immune", async () => {
    const data = await load();
    data.abilities.set("t-shy", { id: "t-shy", name: "Shy", description: "", hooks: { takesCrits: true } } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { ability: "t-shy" })]);
    expect(b.rollCrit(0, active(b, 0), active(b, 1))).toBe(true);
    data.abilities.set("t-shy2", { id: "t-shy2", name: "Shy2", description: "", hooks: { takesCrits: true, critImmune: true } } as never);
    const g = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { ability: "t-shy2" })]);
    expect(g.rollCrit(0, active(g, 0), active(g, 1))).toBe(false);
  });
  it("quickDrawCrit crits on the turn Quick Draw fired", async () => {
    const data = await load();
    data.abilities.set("t-draw", { id: "t-draw", name: "Draw", description: "", hooks: { quickDraw: 30, quickDrawCrit: true } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-draw" })], [mon(data, "2", 50, {})]);
    const me = active(b, 0);
    me.quickDrawTurn = b.turn;
    expect(b.rollCrit(0, me, active(b, 1))).toBe(true);
  });
  it("MoveFilter multiHit and the effectivenessOverride hook", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    const single = { power: 50, multiHit: null, flags: [], category: "physical", priority: 0, type: "Normal" } as unknown as MoveDef;
    const multi = { ...single, multiHit: { min: 2, max: 5 } } as unknown as MoveDef;
    expect(b.moveMatches({ multiHit: true }, single, "Normal")).toBe(false);
    expect(b.moveMatches({ multiHit: true }, multi, "Normal")).toBe(true);
    data.abilities.set("t-reach", { id: "t-reach", name: "Reach", description: "", hooks: { effectivenessOverride: { Water: 2 } } } as never);
    const g = battle(data, [mon(data, "1", 50, { ability: "t-reach" })], [mon(data, "2", 50, {})]);
    const me = active(g, 0), foe = active(g, 1);
    expect(foe.types).toContain("Water");
    const hit = { ...single, type: "Stone" } as MoveDef;
    expect(g.effectiveness("Stone", foe, me, hit)).toBe(2 * g.effectiveness("Stone", foe, active(b, 0), hit));
  });
});

describe("allyGuard without types", () => {
  it("guards allies of any type", async () => {
    const data = await load();
    data.abilities.set("t-veil", { id: "t-veil", name: "Veil", description: "", hooks: { allyGuard: {} } } as never);
    data.abilities.set("t-veil2", { id: "t-veil2", name: "Veil2", description: "", hooks: { allyGuard: { types: ["Stone"] } } } as never);
    for (const [ab, guarded] of [["t-veil", true], ["t-veil2", false]] as const) {
      const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, { ability: ab })], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
      expect(!!b.allyGuardFor(active(b, 0, 0), active(b, 1, 0))).toBe(guarded);
    }
  });
});

describe("timed primal weather and fullHp false", () => {
  it("a primal weather set with turns isn't ended by primalCheck", async () => {
    const data = await load();
    data.weather.set("t-gale", { id: "t-gale", name: "Gale", defaultTurns: 0, typeMultipliers: {}, primal: true } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setWeather("t-gale", 3);
    b.primalCheck();
    expect(b.weather?.id).toBe("t-gale");
    b.setWeather("t-gale");
    b.weather = { id: "t-gale", turns: 0 } as never;
    b.primalCheck();
    expect(b.weather).toBe(null);
  });
  it("fullHp false matches only below full HP", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    const me = active(b, 0);
    expect(b.condOk(me, { fullHp: false })).toBe(false);
    me.hp -= 1;
    expect(b.condOk(me, { fullHp: false })).toBe(true);
    expect(b.condOk(me, { fullHp: true })).toBe(false);
  });
});

describe("field weight and gravity floating", () => {
  it("weightMultiplier and weightRatioMultiplier", async () => {
    const data = await load();
    data.terrains.set("t-deep", { id: "t-deep", name: "Deep", defaultTurns: 0, typeMultipliers: {}, weightMultiplier: 2, weightRatioMultiplier: 2 } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    const me = active(b, 0);
    const w = b.weightOf(me);
    b.setTerrain("t-deep", 0, undefined, true, true);
    expect(b.weightOf(me)).toBe(2 * w);
  });
  it("floatsThroughGravity keeps a levitating holder up under a groundsAll pseudo", async () => {
    const data = await load();
    data.pseudo.set("t-heavy", { id: "t-heavy", name: "Heavy", startMessage: "", endMessage: "", groundsAll: true } as never);
    data.abilities.set("t-float", { id: "t-float", name: "Float", description: "", hooks: { onImmunity: { types: ["Earth"], airborne: true }, floatsThroughGravity: true } } as never);
    data.abilities.set("t-lev", { id: "t-lev", name: "Lev", description: "", hooks: { onImmunity: { types: ["Earth"], airborne: true } } } as never);
    for (const [ab, grounded] of [["t-float", false], ["t-lev", true]] as const) {
      const b = battle(data, [mon(data, "1", 50, { ability: ab })], [mon(data, "2", 50, {})]);
      b.setPseudo("t-heavy", 5, true, true);
      expect(b.isGrounded(active(b, 0))).toBe(grounded);
    }
  });
});

describe("suppressedByPseudo", () => {
  it("turns the field off while the pseudo-weather lasts", async () => {
    const data = await load();
    data.pseudo.set("t-mud", { id: "t-mud", name: "Mud", startMessage: "", endMessage: "" } as never);
    data.terrains.set("t-zap", { id: "t-zap", name: "Zap", defaultTurns: 0, typeMultipliers: { Normal: 1.5 }, suppressedByPseudo: ["t-mud"] } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-zap", 0, undefined, true, true);
    expect(b.fieldParts().length).toBe(1);
    expect(b.terrainUp(["t-zap"])).toBe(true);
    b.setPseudo("t-mud", 5, true, true);
    expect(b.fieldParts().length).toBe(0);
    expect(b.terrainUp(["t-zap"])).toBe(false);
    expect(b.fieldIs(["t-zap"])).toBe(true);
    b.pseudo.delete("t-mud");
    expect(b.fieldParts().length).toBe(1);
  });
});

describe("healing multipliers and wish boosts", () => {
  it("rootBoosted residual heals use the holder's drainMultiplier", async () => {
    const data = await load();
    data.volatiles.set("t-ring", { id: "t-ring", name: "Ring", startMessage: "", endMessage: "", residual: { healPercent: 0.0625, rootBoosted: true } } as never);
    data.items.set("t-root", { id: "t-root", name: "Root", category: "held", description: "", held: { drainMultiplier: 1.3 } } as never);
    const healed = (item?: string) => {
      const b = battle(data, [mon(data, "1", 100, { item })], [mon(data, "2", 50, {})]);
      const me = active(b, 0);
      me.hp = 1; me.volatiles.set("t-ring", -1);
      b.volatileResiduals(me);
      return { got: me.hp - 1, base: Math.floor(me.maxHp * 0.0625) };
    };
    const plain = healed(), rooted = healed("t-root");
    expect(plain.got).toBe(plain.base);
    expect(rooted.got).toBe(Math.round(rooted.base * 1.3));
  });
  it("drainHealMultiplier scales a drain-to-source residual", async () => {
    const data = await load();
    data.volatiles.set("t-seed", { id: "t-seed", name: "Seed", startMessage: "", endMessage: "", residual: { damagePercent: 0.125, drainToSource: true, drainHealMultiplier: 2 } } as never);
    const b = battle(data, [mon(data, "1", 100, {})], [mon(data, "2", 100, {})]);
    const me = active(b, 0), foe = active(b, 1);
    me.hp = 1;
    b.addVolatile(me, foe, "t-seed");
    b.volatileResiduals(foe);
    expect(me.hp - 1).toBe(2 * Math.floor(foe.maxHp * 0.125));
  });
  it("healByTargetStat multiplier and healingWish stats", async () => {
    const data = await load();
    data.moves.set("t-sap2", { id: "t-sap2", name: "t-sap2", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "healByTargetStat", stat: "atk", multiplier: 1.5 }] } as never);
    const b = battle(data, [mon(data, "1", 100, { moves: ["t-sap2"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    me.hp = 1;
    b.useMove(me, mv(0));
    expect(me.hp - 1).toBe(Math.round(b.stat(foe, "atk") * 1.5));
    data.moves.set("t-wish", { id: "t-wish", name: "t-wish", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "healingWish", stats: { atk: 1 } }] } as never);
    const g = battle(data, [mon(data, "1", 50, { moves: ["t-wish"] }), mon(data, "3", 50, {})], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    g.useMove(active(g, 0), mv(0));
    const pal = g.sides[0].party[1];
    pal.hp -= 5;
    g.doSwitch(g.sides[0], 0, 1);
    expect(active(g, 0).boosts.atk).toBe(1);
  });
});

describe("noRechargeOnKo", () => {
  it("skips the recharge when the move knocks out its target", async () => {
    const data = await load();
    data.moves.set("t-beam", { id: "t-beam", name: "t-beam", type: "Normal", category: "special", power: 250, accuracy: null, pp: 5, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [], recharge: true } as never);
    data.terrains.set("t-bug", { id: "t-bug", name: "Bug", defaultTurns: 0, typeMultipliers: {}, noRechargeOnKo: true } as never);
    for (const field of [false, true]) {
      const b = battle(data, [mon(data, "1", 100, { moves: ["t-beam"] })], [mon(data, "2", 1, { moves: ["t-wait"] }), mon(data, "3", 1, {})]);
      if (field) b.setTerrain("t-bug", 0, undefined, true, true);
      const me = active(b, 0);
      b.useMove(me, mv(0));
      expect(active(b, 1).fainted).toBe(true);
      expect(me.volatiles.has("recharge")).toBe(!field);
    }
  });
});

describe("petrification", () => {
  const hit = (id: string, power: number) => ({ id, name: id, type: "Normal", category: "physical", power, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] });
  it("drains 1/8 after the petrified creature's move and heals the foe", async () => {
    const data = await load();
    data.moves.set("t-tap", hit("t-tap", 10) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-tap"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.inflictStatus(me, "ptr");
    expect(me.status).toBe("ptr");
    expect(b.log).toContain(`${me.name} is petrified!`);
    const before = me.hp;
    b.useMove(me, mv(0));
    expect(foe.fainted).toBe(false);
    expect(me.hp).toBe(before - Math.floor(me.maxHp / 8));
  });
  it("heals the foe by the drained amount, scaled by petrifyHealMultiplier", async () => {
    const data = await load();
    data.moves.set("t-pass", { ...hit("t-pass", 0), category: "status", target: "self" } as never);
    data.terrains.set("t-waste", { id: "t-waste", name: "Waste", defaultTurns: 0, typeMultipliers: {}, petrifyHealMultiplier: 2 } as never);
    for (const field of [false, true]) {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-pass"] })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
      if (field) b.setTerrain("t-waste", 0, undefined, true, true);
      const me = active(b, 0), foe = active(b, 1);
      b.inflictStatus(me, "ptr");
      foe.hp = 1;
      b.useMove(me, mv(0));
      expect(foe.hp - 1).toBe(Math.floor(me.maxHp / 8) * (field ? 2 : 1));
    }
  });
  it("no drain after a knockout or with Magic Guard; type immunity from the chart", async () => {
    const data = await load();
    data.moves.set("t-smash", hit("t-smash", 250) as never);
    const b = battle(data, [mon(data, "1", 100, { moves: ["t-smash"] })], [mon(data, "2", 1, { moves: ["t-wait"] }), mon(data, "3", 1, {})]);
    const me = active(b, 0);
    b.inflictStatus(me, "ptr");
    b.useMove(me, mv(0));
    expect(active(b, 1).fainted).toBe(true);
    expect(me.hp).toBe(me.maxHp);
    data.abilities.set("t-guard", { id: "t-guard", name: "Guard", description: "", hooks: { magicGuard: true } } as never);
    data.moves.set("t-tap2", hit("t-tap2", 1) as never);
    const g = battle(data, [mon(data, "1", 50, { moves: ["t-tap2"], ability: "t-guard" })], [mon(data, "2", 100, { moves: ["t-wait"] })]);
    g.inflictStatus(active(g, 0), "ptr");
    g.useMove(active(g, 0), mv(0));
    expect(active(g, 0).hp).toBe(active(g, 0).maxHp);
    data.typechart.statusImmunities = { ...(data.typechart.statusImmunities ?? {}), ptr: ["Water"] };
    const r = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    expect(r.statusImmune(active(r, 1), "ptr")).toBe(true);
  });
});

describe("otherStatuses and exemptSideAbilities", () => {
  it("damageDealt and damageTaken can depend on the other creature's status", async () => {
    const data = await load();
    data.moves.set("t-thump", { id: "t-thump", name: "t-thump", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.abilities.set("t-beads", { id: "t-beads", name: "Beads", description: "", hooks: { damageDealt: [{ otherStatuses: ["ptr"], multiplier: 2 }] } } as never);
    data.abilities.set("t-vessel", { id: "t-vessel", name: "Vessel", description: "", hooks: { damageTaken: [{ otherStatuses: ["ptr"], category: "physical", multiplier: 0.5 }] } } as never);
    const dmg = (ab: string, who: "user" | "target") => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-thump"], ability: ab === "t-beads" ? ab : undefined })], [mon(data, "2", 50, { ability: ab === "t-vessel" ? ab : undefined })]);
      const u = active(b, 0), t = active(b, 1);
      if (who === "target") t.status = "ptr"; else u.status = "ptr";
      return b.computeDamage(u, t, data.getMove("t-thump"), { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false } as never).damage;
    };
    const base = (() => { const b = battle(data, [mon(data, "1", 50, { moves: ["t-thump"] })], [mon(data, "2", 50, {})]); return b.computeDamage(active(b, 0), active(b, 1), data.getMove("t-thump"), { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false } as never).damage; })();
    expect(dmg("t-beads", "target")).toBeGreaterThan(base * 1.8);
    expect(dmg("t-beads", "user")).toBe(base);
    expect(dmg("t-vessel", "user")).toBeLessThan(base * 0.6);
    expect(dmg("t-vessel", "target")).toBe(base);
  });
  it("exemptSideAbilities leaves the whole side out of a field rule", async () => {
    const data = await load();
    data.abilities.set("t-aura", { id: "t-aura", name: "Aura", description: "", hooks: {} } as never);
    data.terrains.set("t-sink", { id: "t-sink", name: "Sink", defaultTurns: 0, typeMultipliers: {}, endOfTurn: [{ creature: { statuses: ["ptr"], exemptSideAbilities: ["t-aura"] }, boosts: { spe: -1 } }] } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, { ability: "t-aura" })], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    b.setTerrain("t-sink", 0, undefined, true, true);
    active(b, 0, 0).status = "ptr"; active(b, 1, 0).status = "ptr";
    b.endOfTurn();
    expect(active(b, 0, 0).boosts.spe).toBe(0);
    expect(active(b, 1, 0).boosts.spe).toBe(-1);
  });
});

describe("deux finalis engine pieces", () => {
  it("notWeather and exemptFieldAbilities switch a stat mod off", async () => {
    const data = await load();
    data.abilities.set("t-damp", { id: "t-damp", name: "Damp", description: "", hooks: {} } as never);
    data.terrains.set("t-salt", { id: "t-salt", name: "Salt", defaultTurns: 0, typeMultipliers: {}, statMods: [{ stats: { def: 2 }, notWeather: ["t-wet"], exemptFieldAbilities: ["t-damp"] }] } as never);
    data.weather.set("t-wet", { id: "t-wet", name: "Wet", defaultTurns: 5, typeMultipliers: {} } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    const me = active(b, 0);
    const plain = b.stat(me, "def");
    b.setTerrain("t-salt", 0, undefined, true, true);
    expect(b.stat(me, "def")).toBe(plain * 2);
    b.weather = { id: "t-wet", turns: 5 } as never;
    expect(b.stat(me, "def")).toBe(plain);
    b.weather = null;
    active(b, 1).ability = "t-damp";
    expect(b.stat(me, "def")).toBe(plain);
  });
  it("ruinSparesAllies and clearAllBoosts", async () => {
    const data = await load();
    data.abilities.set("t-ruin", { id: "t-ruin", name: "Ruin", description: "", hooks: { ruin: "def" } } as never);
    data.abilities.set("t-gas", { id: "t-gas", name: "Gas", description: "", hooks: {} } as never);
    data.terrains.set("t-final", { id: "t-final", name: "Final", defaultTurns: 0, typeMultipliers: {}, ruinSparesAllies: true,
      onSwitchIn: [{ creature: { abilities: ["t-gas"] }, clearAllBoosts: "All stat changes have been cleared!" }] } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-ruin" }), mon(data, "3", 50, {}), mon(data, "5", 50, { ability: "t-gas" })], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    const ally = active(b, 0, 1), foe = active(b, 1, 0);
    const a0 = b.stat(ally, "def"), f0 = b.stat(foe, "def");
    b.setTerrain("t-final", 0, undefined, true, true);
    expect(b.stat(ally, "def")).toBeGreaterThan(a0);
    expect(b.stat(foe, "def")).toBe(f0);
    foe.boosts.atk = 2; ally.boosts.spe = -1;
    b.doSwitch(b.sides[0], 1, 2);
    expect(b.log).toContain("All stat changes have been cleared!");
    expect(foe.boosts.atk).toBe(0);
  });
});

describe("petrification blockers", () => {
  it("field statusImmunities and petrifyDrainExempt", async () => {
    const data = await load();
    data.items.set("t-coin", { id: "t-coin", name: "Coin", category: "held", description: "", held: {} } as never);
    data.abilities.set("t-wg", { id: "t-wg", name: "WG", description: "", hooks: {} } as never);
    data.moves.set("t-pass2", { id: "t-pass2", name: "t-pass2", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.terrains.set("t-den", { id: "t-den", name: "Den", defaultTurns: 0, typeMultipliers: {}, statusImmunities: [{ items: ["t-coin"], blocks: ["ptr"] }], petrifyDrainExempt: { abilities: ["t-wg"] } } as never);
    const b = battle(data, [mon(data, "1", 50, { item: "t-coin" })], [mon(data, "2", 50, { ability: "t-wg", moves: ["t-pass2"] })]);
    b.setTerrain("t-den", 0, undefined, true, true);
    b.inflictStatus(active(b, 0), "ptr");
    expect(active(b, 0).status).toBe(null);
    const foe = active(b, 1);
    b.inflictStatus(foe, "ptr");
    expect(foe.status).toBe("ptr");
    b.useMove(foe, mv(0));
    expect(foe.hp).toBe(foe.maxHp);
  });
});

describe("critShieldsSide", () => {
  it("a crit on the holder's side does no extra damage", async () => {
    const data = await load();
    data.items.set("t-amulet", { id: "t-amulet", name: "Amulet", category: "held", description: "", held: { critShieldsSide: true } } as never);
    data.moves.set("t-cut", { id: "t-cut", name: "t-cut", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    const dmg = (item: string | undefined, crit: boolean) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-cut"] })], [mon(data, "2", 50, { item })]);
      return b.computeDamage(active(b, 0), active(b, 1), data.getMove("t-cut"), { moveType: "Normal", power: 60, spread: false, crit, roll: 15, ignoreTypeChart: false } as never).damage;
    };
    expect(dmg(undefined, true)).toBeGreaterThan(dmg(undefined, false));
    expect(dmg("t-amulet", true)).toBe(dmg("t-amulet", false));
  });
});

describe("sureHit, drainsDamage and aurasOwnSide", () => {
  const hit = (id: string, type = "Normal", accuracy: number | null = null) => ({ id, name: id, type, category: "physical", power: 60, accuracy, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] });
  it("drains a fraction of the damage and never misses", async () => {
    const data = await load();
    data.abilities.set("t-dark", { id: "t-dark", name: "Dark", description: "", hooks: { sureHit: true, drainsDamage: { fraction: 0.5, message: "{name} drank!" } } } as never);
    data.moves.set("t-miss", hit("t-miss", "Normal", 1) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-miss"], ability: "t-dark" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    me.hp = 1;
    b.useMove(me, mv(0));
    const dealt = foe.maxHp - foe.hp;
    expect(dealt).toBeGreaterThan(0);
    expect(me.hp - 1).toBe(Math.round(dealt * 0.5));
    expect(b.log).toContain(`${me.name} drank!`);
  });
  it("aurasOwnSide stops a foe's aura boosting your moves", async () => {
    const data = await load();
    data.abilities.set("t-aura2", { id: "t-aura2", name: "Aura", description: "", hooks: { aura: "Normal" } } as never);
    data.moves.set("t-norm", hit("t-norm") as never);
    data.terrains.set("t-own", { id: "t-own", name: "Own", defaultTurns: 0, typeMultipliers: {}, aurasOwnSide: true } as never);
    const ctx = { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false } as never;
    const dmg = (field: boolean, holder: 0 | 1) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-norm"], ability: holder === 0 ? "t-aura2" : undefined })], [mon(data, "2", 50, { ability: holder === 1 ? "t-aura2" : undefined })]);
      if (field) b.setTerrain("t-own", 0, undefined, true, true);
      return b.computeDamage(active(b, 0), active(b, 1), data.getMove("t-norm"), ctx).damage;
    };
    expect(dmg(true, 1)).toBeLessThan(dmg(false, 1));
    expect(dmg(true, 0)).toBe(dmg(false, 0));
  });
});

describe("typeDamageTaken", () => {
  it("scales damage from moves of the listed type", async () => {
    const data = await load();
    data.items.set("t-ice", { id: "t-ice", name: "Ice", category: "held", description: "", held: { typeDamageTaken: { Fire: 0.5 } } } as never);
    data.moves.set("t-burn", { id: "t-burn", name: "t-burn", type: "Fire", category: "special", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    const dmg = (item?: string, type = "Fire") => {
      const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { item })]);
      return b.computeDamage(active(b, 0), active(b, 1), data.getMove("t-burn"), { moveType: type, power: 80, spread: false, crit: false, roll: 15, ignoreTypeChart: true } as never).damage;
    };
    expect(dmg("t-ice")).toBeLessThan(dmg() * 0.6);
    expect(dmg("t-ice", "Water")).toBe(dmg(undefined, "Water"));
  });
});

describe("flinchDamage, hazardBoosts and confusion in statusOneOf", () => {
  it("a flinch costs max HP; exempt abilities are spared", async () => {
    const data = await load();
    data.moves.set("t-tap3", { id: "t-tap3", name: "t-tap3", type: "Normal", category: "physical", power: 10, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.abilities.set("t-stead", { id: "t-stead", name: "Stead", description: "", hooks: {} } as never);
    data.terrains.set("t-rock", { id: "t-rock", name: "Rock", defaultTurns: 0, typeMultipliers: {}, flinchDamage: { percent: 0.25, exemptAbilities: ["t-stead"] } } as never);
    for (const ab of [undefined, "t-stead"]) {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-tap3"], ability: ab })], [mon(data, "2", 50, {})]);
      b.setTerrain("t-rock", 0, undefined, true, true);
      const me = active(b, 0);
      me.volatiles.set("flinch", 1);
      b.useMove(me, mv(0));
      expect(me.hp).toBe(ab ? me.maxHp : me.maxHp - Math.floor(me.maxHp / 4));
    }
  });
  it("hazardBoosts replace a hazard's entry boosts", async () => {
    const data = await load();
    data.terrains.set("t-wood", { id: "t-wood", name: "Wood", defaultTurns: 0, typeMultipliers: {}, hazardBoosts: { "t-web": { spe: -2 } } } as never);
    data.hazards.set("t-web", { id: "t-web", name: "Web", maxLayers: 1, kind: "layered", boosts: { spe: -1 } } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-wood", 0, undefined, true, true);
    b.sides[0].hazards.set("t-web", 1);
    b.doSwitch(b.sides[0], 0, 1);
    expect(active(b, 0).boosts.spe).toBe(-2);
  });
  it("statusOneOf can confuse", async () => {
    const data = await load();
    data.moves.set("t-mix", { id: "t-mix", name: "t-mix", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "status", status: "brn", statusOneOf: ["confusion"] }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-mix"] })], [mon(data, "2", 50, {})]);
    b.useMove(active(b, 0), mv(0));
    expect(active(b, 1).volatiles.has("confusion")).toBe(true);
    expect(active(b, 1).status).toBe(null);
  });
});

describe("field rule survivors and notInvulnerable", () => {
  it("survivors stay at 1 HP; creatures in the air are left out", async () => {
    const data = await load();
    data.abilities.set("t-sturdy", { id: "t-sturdy", name: "Sturdy", description: "", hooks: {} } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-sturdy" }), mon(data, "3", 50, {})], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    const rule = { damagePercent: 1, creature: { notInvulnerable: true }, survivors: [{ abilities: ["t-sturdy"], fullHp: true }] };
    const [a, flyer] = [active(b, 0, 0), active(b, 1, 0)];
    flyer.locked = { moveId: "t-wait", kind: "charge", turns: 1, invulnerable: "flying" } as never;
    b.applyFieldRule(rule as never, "Cave", [a, active(b, 0, 1), flyer]);
    expect(a.hp).toBe(1);
    expect(active(b, 0, 1).fainted).toBe(true);
    expect(flyer.hp).toBe(flyer.maxHp);
  });
});

describe("moveItemHealMultiplier", () => {
  it("scales move and held-item healing", async () => {
    const data = await load();
    data.moves.set("t-mend", { id: "t-mend", name: "t-mend", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: ["heal"],
      onHitEffects: [{ type: "heal", percent: 0.5 }] } as never);
    data.terrains.set("t-alley", { id: "t-alley", name: "Alley", defaultTurns: 0, typeMultipliers: {}, moveItemHealMultiplier: 0.5 } as never);
    const healed = (field: boolean) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-mend"] })], [mon(data, "2", 50, {})]);
      if (field) b.setTerrain("t-alley", 0, undefined, true, true);
      const me = active(b, 0); me.hp = 1;
      b.useMove(me, mv(0));
      return me.hp - 1;
    };
    expect(healed(false)).toBeGreaterThan(10);
    expect(healed(true)).toBe(Math.floor(healed(false) / 2));
  });
});

describe("powerBoost canSteal", () => {
  it("doubles only when the user can take the target's item", async () => {
    const data = await load();
    data.items.set("t-trinket", { id: "t-trinket", name: "Trinket", category: "held", description: "", held: {} } as never);
    data.moves.set("t-grab", { id: "t-grab", name: "t-grab", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [],
      stealsTargetItem: true, powerBoost: [{ when: "canSteal", multiplier: 2 }] } as never);
    const pow = (mine?: string, theirs?: string) => {
      const b = battle(data, [mon(data, "1", 50, { item: mine, moves: ["t-grab"] })], [mon(data, "2", 100, { item: theirs })]);
      let got = 0;
      for (let i = 0; i < 20; i++) { const t = active(b, 1); t.hp = t.maxHp; t.item = theirs ?? null; active(b, 0).item = mine ?? null; b.useMove(active(b, 0), mv(0)); got += t.maxHp - t.hp; }
      return got;
    };
    expect(pow(undefined, "t-trinket")).toBeGreaterThan(pow(undefined, undefined) * 1.5);
    expect(pow("t-trinket", "t-trinket")).toBeLessThan(pow(undefined, undefined) * 1.3);
  });
});

describe("stageEvents", () => {
  const phased = { id: "t-gig", name: "Gig", defaultTurns: 0, typeMultipliers: {}, startStage: 1,
    phases: [{ id: "a", name: "A" }, { id: "b", name: "B" }, { id: "c", name: "C" }],
    stageEvents: { miss: { stage: -1, message: "Boo!" }, accuracyEvasion: { stage: -1, message: "Boo!" }, crit: { stage: 1, message: "Yeah!" } } };
  it("a miss moves the stage down once, after the move", async () => {
    const data = await load();
    data.terrains.set("t-gig", phased as never);
    data.moves.set("t-wild", { id: "t-wild", name: "t-wild", type: "Normal", category: "physical", power: 40, accuracy: 1, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wild"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-gig", 0, undefined, true, true);
    b.terrain!.phase = 1;
    b.useMove(active(b, 0), mv(0));
    expect(b.terrain!.phase).toBe(0);
    expect(b.log).toContain("Boo!");
  });
  it("evasion rising counts, attack rising doesn't; crits raise it", async () => {
    const data = await load();
    data.terrains.set("t-gig", phased as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-gig", 0, undefined, true, true);
    b.terrain!.phase = 1;
    b.boost(active(b, 0), { atk: 1 });
    b.flushStageEvents();
    expect(b.terrain!.phase).toBe(1);
    b.boost(active(b, 0), { eva: 1 });
    b.flushStageEvents();
    expect(b.terrain!.phase).toBe(0);
    b.queueStageEvent("crit"); b.queueStageEvent("crit");
    b.flushStageEvents();
    expect(b.terrain!.phase).toBe(1);
  });
});

describe("fixedPower", () => {
  it("replaces a move's worked-out power", async () => {
    const data = await load();
    data.moves.set("t-heft", { id: "t-heft", name: "t-heft", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.terrains.set("t-loud", { id: "t-loud", name: "Loud", defaultTurns: 0, typeMultipliers: {}, damageRoll: "max", fixedPower: { "t-heft": 120 } } as never);
    data.terrains.set("t-quiet", { id: "t-quiet", name: "Quiet", defaultTurns: 0, typeMultipliers: {}, damageRoll: "max" } as never);
    const hp = (field: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-heft"] })], [mon(data, "2", 100, {})]);
      b.setTerrain(field, 0, undefined, true, true);
      b.rollCrit = () => false;
      b.useMove(active(b, 0), mv(0));
      return active(b, 1).maxHp - active(b, 1).hp;
    };
    expect(hp("t-loud")).toBeGreaterThan(hp("t-quiet") * 2.3);
  });
});

describe("onSwitchIn message and field consecutiveBoost", () => {
  it("says the switch-in message before the boost", async () => {
    const data = await load();
    data.abilities.set("t-rocker", { id: "t-rocker", name: "Rocker", description: "", hooks: { onSwitchIn: { message: "{name} rocks with {ability}!", selfStats: { def: 1 } } } } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, { ability: "t-rocker" })], [mon(data, "2", 50, {})]);
    b.doSwitch(b.sides[0], 0, 1);
    const c = active(b, 0);
    const i = b.log.indexOf(`${c.name} rocks with Rocker!`);
    expect(i).toBeGreaterThan(-1);
    expect(b.log.slice(i).some((l) => l.includes("Defense rose"))).toBe(true);
  });
  it("a field's consecutiveBoost works without the item", async () => {
    const data = await load();
    data.moves.set("t-rep", { id: "t-rep", name: "t-rep", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 30, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.terrains.set("t-encore", { id: "t-encore", name: "Encore", defaultTurns: 0, typeMultipliers: {}, consecutiveBoost: { step: 0.5, max: 2 } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-rep"] })], [mon(data, "2", 50, {})]);
    const me = active(b, 0), foe = active(b, 1);
    const ctx = { moveType: "Normal", power: 40, spread: false, crit: false, roll: 15, ignoreTypeChart: false } as never;
    me.lastUsedId = "t-rep"; me.consecutiveUses = 2;
    const plain = b.computeDamage(me, foe, data.getMove("t-rep"), ctx).damage;
    b.setTerrain("t-encore", 0, undefined, true, true);
    expect(b.computeDamage(me, foe, data.getMove("t-rep"), ctx).damage).toBeGreaterThan(plain * 1.8);
  });
});

describe("chess board hooks", () => {
  const hit = (id: string) => ({ id, name: id, type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] });
  const ctx = { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false } as never;
  it("lowHpDamage scales in a straight line", async () => {
    const data = await load();
    data.abilities.set("t-comp", { id: "t-comp", name: "Comp", description: "", hooks: { lowHpDamage: { max: 2, at: 0.2 } } } as never);
    data.moves.set("t-h", hit("t-h") as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-comp" })], [mon(data, "2", 50, {})]);
    const me = active(b, 0), foe = active(b, 1), m = data.getMove("t-h");
    const full = b.computeDamage(me, foe, m, ctx).damage;
    me.hp = Math.round(me.maxHp * 0.1);
    expect(b.computeDamage(me, foe, m, ctx).damage).toBeGreaterThan(full * 1.85);
  });
  it("spreadModifier replaces the spread cut; exceptUserRoles", async () => {
    const data = await load();
    data.abilities.set("t-knight", { id: "t-knight", name: "Kn", description: "", hooks: { spreadModifier: 1.25 } } as never);
    data.moves.set("t-h", hit("t-h") as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-knight" })], [mon(data, "2", 50, {})]);
    const s = { moveType: "Normal", power: 60, spread: true, crit: false, roll: 15, ignoreTypeChart: false } as never;
    expect(b.computeDamage(active(b, 0), active(b, 1), data.getMove("t-h"), s).damage).toBeGreaterThan(b.computeDamage(active(b, 0), active(b, 1), data.getMove("t-h"), ctx).damage);
  });
  it("critStageAgainst and critStageAgainstLastMove raise crits on the holder", async () => {
    const data = await load();
    data.abilities.set("t-gt", { id: "t-gt", name: "GT", description: "", hooks: { critStageAgainst: 3 } } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { ability: "t-gt" })]);
    let all = true;
    for (let i = 0; i < 30; i++) all &&= b.rollCrit(0, active(b, 0), active(b, 1));
    expect(all).toBe(true);
    data.terrains.set("t-rage", { id: "t-rage", name: "Rage", defaultTurns: 0, typeMultipliers: {}, critStageAgainstLastMove: { moves: ["t-mad"], stage: 3 } } as never);
    const g = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    g.setTerrain("t-rage", 0, undefined, true, true);
    active(g, 1).lastMoveId = "t-mad";
    let all2 = true;
    for (let i = 0; i < 30; i++) all2 &&= g.rollCrit(0, active(g, 0), active(g, 1));
    expect(all2).toBe(true);
  });
});

describe("piercesProtect", () => {
  it("hits through Protect at the given fraction", async () => {
    const data = await load();
    data.moves.set("t-cleave", { id: "t-cleave", name: "t-cleave", type: "Normal", category: "physical", power: 120, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [], piercesProtect: 0.25 } as never);
    data.volatiles.set("t-guard", { id: "t-guard", name: "Guard", startMessage: "", endMessage: "", duration: 1, protect: {} } as never);
    const dealt = (guard: boolean) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-cleave"] })], [mon(data, "2", 100, {})]);
      b.rollCrit = () => false;
      if (guard) active(b, 1).volatiles.set("t-guard", 1);
      b.useMove(active(b, 0), mv(0));
      return { d: active(b, 1).maxHp - active(b, 1).hp, log: b.log };
    };
    const g = dealt(true), n = dealt(false);
    expect(g.d).toBeGreaterThan(0);
    expect(g.d).toBeLessThan(n.d * 0.4);
    expect(g.log.some((l) => l.includes("couldn't fully protect itself"))).toBe(true);
  });
});

describe("castle, priorityIgnoresTerrain, illusionActive", () => {
  it("castling boosts both once per side", async () => {
    const data = await load();
    data.moves.set("t-castle", { id: "t-castle", name: "t-castle", type: "Psychic", category: "status", power: 0, accuracy: null, pp: 15, priority: 2, target: "self", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "swapPositions", castle: { self: { def: 1 }, ally: { atk: 1 }, message: "{name} castled with {ally}!" } }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-castle"] }), mon(data, "3", 50, {})], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    const me = active(b, 0, 0), pal = active(b, 0, 1);
    b.useMove(me, mv(0));
    expect(me.boosts.def).toBe(1); expect(pal.boosts.atk).toBe(1);
    b.useMove(me, mv(0));
    expect(me.boosts.def).toBe(1);
    expect(b.log.filter((l) => l.includes("castled with")).length).toBe(1);
  });
  it("priorityIgnoresTerrain and illusionActive", async () => {
    const data = await load();
    data.abilities.set("t-king", { id: "t-king", name: "King", description: "", hooks: { priorityIgnoresTerrain: true } } as never);
    data.terrains.set("t-psy", { id: "t-psy", name: "Psy", defaultTurns: 0, typeMultipliers: {}, blockPriority: true } as never);
    data.moves.set("t-quick", { id: "t-quick", name: "t-quick", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 1, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    for (const ab of [undefined, "t-king"]) {
      const b = battle(data, [mon(data, "1", 50, { ability: ab })], [mon(data, "2", 50, {})]);
      b.setTerrain("t-psy", 0, undefined, true, true);
      const t = active(b, 1);
      const blocked = b.isGrounded(t) && b.priorityBlocked(active(b, 0), t, data.getMove("t-quick"));
      expect(blocked).toBe(ab ? false : b.isGrounded(t));
    }
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    const c = active(b, 0);
    expect(b.condOk(c, { illusionActive: true })).toBe(false);
    c.illusionOf = b.sides[1].party[0].ref;
    expect(b.condOk(c, { illusionActive: true })).toBe(true);
  });
});

describe("swallowsHazards", () => {
  it("does nothing on entry, then acts once at the end of the turn by layer", async () => {
    const data = await load();
    data.hazards.set("t-spk", { id: "t-spk", name: "Spk", maxLayers: 3, kind: "layered", layerPercents: [0.125, 0.25, 0.5] } as never);
    data.terrains.set("t-waste2", { id: "t-waste2", name: "Waste", defaultTurns: 0, typeMultipliers: {},
      swallowsHazards: { "t-spk": { message: "Gulp!", burstMessage: "Burst!", byLayer: [{ damagePercent: 0.1 }, { damagePercent: 0.5 }] } } } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-waste2", 0, undefined, true, true);
    b.sides[0].hazards.set("t-spk", 2);
    b.doSwitch(b.sides[0], 0, 1);
    const c = active(b, 0);
    expect(c.hp).toBe(c.maxHp);
    b.endOfTurn();
    expect(b.log).toContain("Burst!");
    expect(c.hp).toBe(c.maxHp - Math.floor(c.maxHp * 0.5));
    expect(b.sides[0].hazards.has("t-spk")).toBe(false);
  });
});

describe("randomStatus rules and Swallow's cure", () => {
  it("blocks by type, ability and item, and forces poison for onlyFor", async () => {
    const data = await load();
    data.abilities.set("t-tboost", { id: "t-tboost", name: "TB", description: "", hooks: {} } as never);
    data.abilities.set("t-corr", { id: "t-corr", name: "Corr", description: "", hooks: {} } as never);
    data.abilities.set("t-shield", { id: "t-shield", name: "Sh", description: "", hooks: {} } as never);
    const rs = { immuneTypes: ["Fire"], immuneTypesIgnoredBy: ["t-corr"], immuneAbilities: ["t-shield"], immuneItems: ["t-cloak"], onlyFor: { abilities: ["t-tboost"], status: "psn" } };
    data.moves.set("t-sludge", { id: "t-sludge", name: "t-sludge", type: "Normal", category: "special", power: 20, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"],
      onHitEffects: [{ type: "status", status: "par", statusOneOf: ["brn", "par", "frz"], chance: 100, randomStatus: rs }] } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-corr", moves: ["t-sludge"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0), t = active(b, 1);
    t.typeOverride = ["Fire"];
    expect(b.randomStatusBlocked(rs as never, u, t)).toBe(false);
    u.ability = "t-other";
    expect(b.randomStatusBlocked(rs as never, u, t)).toBe(true);
    t.typeOverride = ["Water"];
    expect(b.randomStatusBlocked(rs as never, u, t)).toBe(false);
    t.ability = "t-shield";
    expect(b.randomStatusBlocked(rs as never, u, t)).toBe(true);
    t.ability = "t-x"; t.item = "t-cloak";
    expect(b.randomStatusBlocked(rs as never, u, t)).toBe(true);
    t.item = null; t.ability = "t-tboost";
    b.useMove(u, mv(0));
    expect(t.status).toBe("psn");
  });
  it("Swallow at curesStatusAt cures the status even at full HP", async () => {
    const data = await load();
    data.moves.set("t-swallow", { id: "t-swallow", name: "t-swallow", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "releaseStockpile", heals: [0.25, 0.5, 1], curesStatusAt: 3 }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-swallow"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    u.status = "brn"; u.stockpile = 3;
    b.useMove(u, mv(0));
    expect(u.status).toBe(null);
  });
});

describe("Mirror Arena mechanics", () => {
  const field = (extra: object) => ({ id: "t-mirror", name: "Mirror", defaultTurns: 0, typeMultipliers: {}, ...extra });
  it("critStageFromAccEva makes accuracy boosts crit", async () => {
    const data = await load();
    data.terrains.set("t-mirror", field({ critStageFromAccEva: true }) as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-mirror", 0, undefined, true, true);
    const u = active(b, 0), t = active(b, 1);
    u.boosts.acc = 2; t.boosts.eva = -1;
    let n = 0;
    for (let i = 0; i < 40; i++) if (b.rollCrit(0, u, t)) n++;
    expect(n).toBe(40);
  });
  it("missReflect hits anyway and boosts listed moves; crash message and exemptions", async () => {
    const data = await load();
    data.terrains.set("t-mirror", field({ missReflect: { chance: 100, message: "Reflected!", boost: { moveIds: ["t-beam"], multiplier: 2, message: "Focused!" } } }) as never);
    data.moves.set("t-beam", { id: "t-beam", name: "t-beam", type: "Normal", category: "special", power: 40, accuracy: 1, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.moves.set("t-kick", { id: "t-kick", name: "t-kick", type: "Normal", category: "physical", power: 40, accuracy: 1, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect", "contact"], onHitEffects: [],
      crashOnMiss: 0.25, crashMessage: "{name} hit a mirror!", crashExemptAbilities: ["t-armor"] } as never);
    data.abilities.set("t-armor", { id: "t-armor", name: "Armor", description: "", hooks: {} } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-beam", "t-kick"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-mirror", 0, undefined, true, true);
    const u = active(b, 0), t = active(b, 1);
    t.boosts.eva = 6;
    b.useMove(u, mv(0));
    expect(b.log).toContain("Reflected!"); expect(b.log).toContain("Focused!");
    expect(t.hp).toBeLessThan(t.maxHp);
    b.useMove(u, mv(1));
    expect(b.log.some((l) => l.includes("hit a mirror!"))).toBe(true);
    const hp = u.hp;
    u.ability = "t-armor";
    b.useMove(u, mv(1));
    expect(u.hp).toBe(hp);
  });
  it("onBounce boosts the bouncer; callsMove selfStats boosts the caller", async () => {
    const data = await load();
    data.abilities.set("t-bounce", { id: "t-bounce", name: "Bounce", description: "", hooks: { reflectsStatusMoves: true, onBounce: { stats: { eva: 1 }, message: "{name} shone!" } } } as never);
    data.moves.set("t-growl", { id: "t-growl", name: "t-growl", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect", "reflectable"],
      onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } as never);
    data.moves.set("t-call", { id: "t-call", name: "t-call", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [], callsMove: { from: "targetLast", selfStats: { spa: 1 } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-growl", "t-call"] })], [mon(data, "2", 50, { ability: "t-bounce" })]);
    const u = active(b, 0), t = active(b, 1);
    b.useMove(u, mv(0));
    expect(t.boosts.eva).toBe(1); expect(u.boosts.atk).toBe(-1);
    t.lastMoveId = "t-growl";
    b.useMove(u, mv(1));
    if (u.boosts.spa !== 1) console.log(b.log.slice(-5));
    expect(u.boosts.spa).toBe(1);
  });
});

describe("Rainbow mechanics", () => {
  it("random sub-type, sideTypeDamageTaken, randomBoostEachTurn, flinchIgnoresAbilityChance", async () => {
    const data = await load();
    data.terrains.set("t-rain", { id: "t-rain", name: "Rainbow", defaultTurns: 0, typeMultipliers: {}, flinchIgnoresAbilityChance: true,
      subTypes: [{ types: ["Normal"], category: "special", type: "random", randomFrom: ["Fire"] }] } as never);
    data.moves.set("t-ray", { id: "t-ray", name: "t-ray", type: "Normal", category: "special", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-ray"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-rain", 0, undefined, true, true);
    const u = active(b, 0), t = active(b, 1);
    b.useMove(u, mv(0));
    expect(b.rolledSubType).toBe("Fire");
    t.typeOverride = ["Grass"];
    expect(b.effectiveness("Normal", t, u, data.getMove("t-ray"))).toBe(2);

    data.abilities.set("t-veil", { id: "t-veil", name: "Veil", description: "", hooks: { sideTypeDamageTaken: { types: ["Poison"], multiplier: 0.5 }, randomBoostEachTurn: true } } as never);
    data.moves.set("t-tox", { id: "t-tox", name: "t-tox", type: "Poison", category: "special", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const dmg = (ab?: string) => {
      const b2 = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, { ability: ab })]);
      return b2.computeDamage(active(b2, 0), active(b2, 1), data.getMove("t-tox"), { moveType: "Poison", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    };
    expect(dmg("t-veil")).toBeLessThan(dmg() * 0.6);
    const b3 = battle(data, [mon(data, "1", 50, { ability: "t-veil" })], [mon(data, "2", 50, {})]);
    b3.endOfTurn();
    const c = active(b3, 0);
    expect(Object.values(c.boosts).reduce((s, v) => s + v, 0)).toBe(1);
  });
});

describe("weatherSwapFields", () => {
  it("rain replaced by sun starts the field for the weather's turns, and refreshes it", async () => {
    const data = await load();
    const w = [...data.weather.keys()];
    data.terrains.set("t-bow", { id: "t-bow", name: "Bow", defaultTurns: 0, typeMultipliers: {}, overlayable: true } as never);
    data.weatherSwapFields = [{ between: [[w[0]], [w[1]]], field: "t-bow", message: "Bow!", refreshMessage: "Bow again!" }];
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setWeather(w[0], 5);
    expect(b.log).not.toContain("Bow!");
    b.setWeather(w[1], 5);
    expect(b.log).toContain("Bow!");
    expect([b.terrain?.id, b.overlay?.id]).toContain("t-bow");
    b.setWeather(w[0], 8);
    expect(b.log).toContain("Bow again!");
  });
});

describe("Glitch mechanics", () => {
  it("specialStatsUseHigher, halvesTargetDefense, critStageIfFaster, setType", async () => {
    const data = await load();
    data.terrains.set("t-glitch", { id: "t-glitch", name: "Glitch", defaultTurns: 0, typeMultipliers: {}, specialStatsUseHigher: true, critStageIfFaster: 3 } as never);
    data.moves.set("t-sp", { id: "t-sp", name: "t-sp", type: "Normal", category: "special", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.moves.set("t-boom", { id: "t-boom", name: "t-boom", type: "Normal", category: "physical", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [], halvesTargetDefense: true } as never);
    data.moves.set("t-phys", { id: "t-phys", name: "t-phys", type: "Normal", category: "physical", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    const u = active(b, 0), t = active(b, 1);
    const ctx = { moveType: "Normal", power: 80, spread: false, crit: false, roll: 15, ignoreTypeChart: true };
    const before = b.computeDamage(u, t, data.getMove("t-sp"), ctx).damage;
    b.setTerrain("t-glitch", 0, undefined, true, true);
    u.boosts.spd = 6;
    const after = b.computeDamage(u, t, data.getMove("t-sp"), ctx).damage;
    expect(after).toBeGreaterThan(before);
    expect(b.computeDamage(u, t, data.getMove("t-boom"), ctx).damage).toBeGreaterThan(b.computeDamage(u, t, data.getMove("t-phys"), ctx).damage);
    const fast = b.stat(u, "spe", "all") > b.stat(t, "spe", "all") ? u : t, slow = fast === u ? t : u;
    if (b.stat(fast, "spe", "all") > b.stat(slow, "spe", "all")) expect(b.rollCrit(0, fast, slow)).toBe(true);
    data.abilities.set("t-rks", { id: "t-rks", name: "RKS", description: "", hooks: { onSwitchIn: { setType: "???" } } } as never);
    const b2 = battle(data, [mon(data, "1", 50, { ability: "t-rks" })], [mon(data, "2", 50, {})]);
    expect(active(b2, 0).types).toEqual(["???"]);
  });
});

describe("locksUser and rest whileAsleep", () => {
  it("locks the user into the move until it switches; Rest works while asleep", async () => {
    const data = await load();
    data.moves.set("t-rage", { id: "t-rage", name: "t-rage", type: "Normal", category: "physical", power: 20, accuracy: null, pp: 20, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [], locksUser: true } as never);
    data.moves.set("t-nap", { id: "t-nap", name: "t-nap", type: "Psychic", category: "status", power: 0, accuracy: null, pp: 5, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "rest", whileAsleep: true }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-rage", "t-nap"] }), mon(data, "3", 50, {})], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(b.canUseMove(u, 1).ok).toBe(false);
    expect(b.canUseMove(u, 0).ok).toBe(true);
    b.doSwitch(b.sides[0], 0, 1); b.doSwitch(b.sides[0], 0, 0);
    expect(b.canUseMove(u, 1).ok).toBe(true);
    u.status = "slp"; u.sleepTurns = 1; u.hp = 1;
    b.applyEffects(u, data.getMove("t-nap"), [u], new Set(), 0);
    expect(u.hp).toBe(u.maxHp);
  });
});

describe("typed layered hazards and crashMultiplierFor", () => {
  it("a field hazard type scales a layered hazard and can hit airborne creatures", async () => {
    const data = await load();
    data.hazards.set("t-spk2", { id: "t-spk2", name: "Spk", maxLayers: 3, groundedOnly: true, kind: "layered", layerPercents: [0.125, 0.25, 0.5] } as never);
    data.terrains.set("t-zap", { id: "t-zap", name: "Zap", defaultTurns: 0, typeMultipliers: {}, hazardTypes: { "t-spk2": { type: "Water", hitsAirborne: true, message: "{name} got zapped!" } } } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-zap", 0, undefined, true, true);
    b.sides[0].hazards.set("t-spk2", 1);
    b.doSwitch(b.sides[0], 0, 1);
    const c = active(b, 0);
    const eff = b.effectiveness("Water", c);
    expect(c.maxHp - c.hp).toBe(Math.floor(c.maxHp * 0.125 * eff));
    if (eff > 0) expect(b.log.some((l) => l.includes("got zapped!"))).toBe(true);
  });
  it("crash damage is multiplied for listed abilities", async () => {
    const data = await load();
    data.abilities.set("t-gorilla", { id: "t-gorilla", name: "G", description: "", hooks: {} } as never);
    data.moves.set("t-kick2", { id: "t-kick2", name: "t-kick2", type: "Normal", category: "physical", power: 40, accuracy: 1, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect", "contact"], onHitEffects: [],
      crashOnMiss: 0.125, crashMultiplierFor: { "t-gorilla": 2 } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-kick2"], ability: "t-gorilla" })], [mon(data, "2", 50, {})]);
    const u = active(b, 0); active(b, 1).boosts.eva = 6;
    b.useMove(u, mv(0));
    expect(u.maxHp - u.hp).toBe(Math.floor(u.maxHp * 0.25));
  });
});

describe("conditionalFlagImmunities and flinchImmuneIfRaised", () => {
  it("raised Defense or a substitute blocks flagged moves; raised Defense stops flinching", async () => {
    const data = await load();
    data.terrains.set("t-rock", { id: "t-rock", name: "Rock", defaultTurns: 0, typeMultipliers: {}, flinchImmuneIfRaised: "def",
      conditionalFlagImmunities: [{ flags: ["t-ball"], ifRaised: "def" }, { flags: ["t-ball"], ifSubstitute: true }] } as never);
    data.moves.set("t-ballmove", { id: "t-ballmove", name: "t-ballmove", type: "Normal", category: "special", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect", "t-ball"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-rock", 0, undefined, true, true);
    const t = active(b, 1), m = data.getMove("t-ballmove");
    expect(b.flagImmune(t, m)).toBe(false);
    t.boosts.def = 1;
    expect(b.flagImmune(t, m)).toBe(true);
    t.boosts.def = 0; t.substituteHp = 10;
    expect(b.flagImmune(t, m)).toBe(true);
    t.substituteHp = 0;
    const u = active(b, 0);
    u.boosts.def = 1; u.volatiles.set("flinch", 1);
    b.useMove(u, mv(0));
    expect(b.log.some((l) => l.includes("flinched"))).toBe(false);
  });
});

describe("vanishingHazards and failMoves on the charge turn", () => {
  it("hazards vanish on the next switch-in; a failing charge move doesn't charge", async () => {
    const data = await load();
    data.hazards.set("t-spk3", { id: "t-spk3", name: "Spk", maxLayers: 3, groundedOnly: true, kind: "layered", layerPercents: [0.125, 0.25, 0.5] } as never);
    data.terrains.set("t-water", { id: "t-water", name: "Water", defaultTurns: 0, typeMultipliers: {}, vanishingHazards: { hazards: ["t-spk3"], message: "Sank!" },
      failMoves: [{ moveIds: ["t-burrow"], message: "No ground!" }] } as never);
    data.moves.set("t-burrow", { id: "t-burrow", name: "t-burrow", type: "Normal", category: "physical", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [],
      charge: { message: "{name} dug in!", invulnerable: "ground" } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-burrow"] }), mon(data, "3", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-water", 0, undefined, true, true);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(b.log).toContain("No ground!");
    expect(u.locked).toBeFalsy();
    b.sides[0].hazards.set("t-spk3", 2);
    b.doSwitch(b.sides[0], 0, 1);
    expect(b.log).toContain("Sank!");
    expect(active(b, 0).hp).toBe(active(b, 0).maxHp);
    expect(b.sides[0].hazards.has("t-spk3")).toBe(false);
  });
});

describe("FieldRule immune, addVolatile, whileAbilityActive", () => {
  it("only runs while the ability is out, spares immune creatures with a message, adds volatiles", async () => {
    const data = await load();
    data.abilities.set("t-desolate", { id: "t-desolate", name: "Desolate", description: "", hooks: { cantBeCopied: true } } as never);
    data.abilities.set("t-armor2", { id: "t-armor2", name: "Armor", description: "", hooks: {} } as never);
    data.volatiles.set("t-fire-up", { id: "t-fire-up", name: "Fire up", startMessage: "", endMessage: "" } as never);
    data.terrains.set("t-volc", { id: "t-volc", name: "Volc", defaultTurns: 0, typeMultipliers: {}, endOfTurn: [
      { damagePercent: 0.25, message: "{name} is hurt by the eruption!", whileAbilityActive: ["t-desolate"], immune: { abilities: ["t-armor2"], message: "{name} is immune!" } },
      { addVolatile: "t-fire-up", whileAbilityActive: ["t-desolate"] },
    ] } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-armor2" })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-volc", 0, undefined, true, true);
    const u = active(b, 0), t = active(b, 1);
    b.endOfTurn();
    expect(t.hp).toBe(t.maxHp);
    t.ability = "t-desolate";
    b.endOfTurn();
    expect(u.hp).toBe(u.maxHp);
    expect(b.log.some((l) => l.includes("is immune!"))).toBe(true);
    expect(t.maxHp - t.hp).toBe(Math.floor(t.maxHp * 0.25));
    expect(t.volatiles.has("t-fire-up")).toBe(true);
  });
});

describe("overlayTurns", () => {
  it("an overlay laid over this field lasts the field's overlayTurns", async () => {
    const data = await load();
    data.terrains.set("t-woods", { id: "t-woods", name: "Woods", defaultTurns: 0, typeMultipliers: {}, overlayTurns: { "t-grass": 8 } } as never);
    data.terrains.set("t-grass", { id: "t-grass", name: "Grass", defaultTurns: 5, typeMultipliers: {}, overlayable: true } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-woods", 0, undefined, true, true);
    b.setTerrain("t-grass");
    expect(b.overlay).toEqual({ id: "t-grass", turns: 8 });
    b.setTerrain("t-grass", 3);
    expect(b.overlay?.turns).toBe(3);
  });
});

describe("ability afterMoveStats and onSwitchIn.when", () => {
  it("boosts after a flagged move; switch-in effects wait for the condition", async () => {
    const data = await load();
    data.abilities.set("t-dancer", { id: "t-dancer", name: "Dancer", description: "", hooks: { afterMoveStats: { flag: "t-dance", stats: { spe: 1 } } } } as never);
    data.moves.set("t-jig", { id: "t-jig", name: "t-jig", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: ["t-dance"], onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }] } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-dancer", moves: ["t-jig"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(u.boosts.spe).toBe(1);
    data.abilities.set("t-hero", { id: "t-hero", name: "Hero", description: "", hooks: { onSwitchIn: { when: { grounded: false }, selfStats: { def: 1 } } } } as never);
    const b2 = battle(data, [mon(data, "1", 50, { ability: "t-hero" })], [mon(data, "2", 50, {})]);
    const c = active(b2, 0);
    expect(c.boosts.def).toBe(b2.isGrounded(c) ? 0 : 1);
  });
});

describe("randomTurns and charge selfDamagePercent", () => {
  it("weather started here lasts min..max turns; the charge turn costs HP", async () => {
    const data = await load();
    const w = [...data.weather.keys()][0];
    data.terrains.set("t-dim", { id: "t-dim", name: "Dim", defaultTurns: 0, typeMultipliers: {}, randomTurns: { min: 3, max: 8, weather: true } } as never);
    data.moves.set("t-soar", { id: "t-soar", name: "t-soar", type: "Normal", category: "physical", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [],
      charge: { message: "{name} flew up!", invulnerable: "air", selfDamagePercent: 0.25 } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-soar"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-dim", 0, undefined, true, true);
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) { b.setWeather(w); seen.add(b.weather!.turns); }
    expect([...seen].every((t) => t >= 3 && t <= 8)).toBe(true);
    b.setWeather(w, 2);
    expect(b.weather!.turns).toBe(2);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(u.maxHp - u.hp).toBe(Math.floor(u.maxHp * 0.25));
    expect(u.locked?.kind).toBe("charge");
  });
});

describe("weatherReplacements, fixedAltMode, freezesOnArrival", () => {
  it("replaces a weather, holds the second mode, and freezes pseudo-weathers already up", async () => {
    const data = await load();
    const [w1, w2] = [...data.weather.keys()];
    const ps = [...data.pseudo.keys()][0];
    data.abilities.set("t-hangry", { id: "t-hangry", name: "Hangry", description: "", hooks: { fixedAltMode: true } } as never);
    data.terrains.set("t-frozen", { id: "t-frozen", name: "Frozen", defaultTurns: 0, typeMultipliers: {}, weatherReplacements: { [w1]: w2 }, freezesOnArrival: [ps] } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-hangry" })], [mon(data, "2", 50, {})]);
    expect(active(b, 0).altMode).toBe(true);
    b.setPseudo(ps, 5);
    b.setTerrain("t-frozen", 0, undefined, true, true);
    expect(b.pseudo.get(ps)).toBe(-1);
    b.setWeather(w1, 5);
    expect(b.weather?.id).toBe(w2);
    b.endOfTurn();
    expect(active(b, 0).altMode).toBe(true);
    expect(b.pseudo.get(ps)).toBe(-1);
  });
});

describe("onTryHit cycleStats/cycleHeal and rollFixedBy", () => {
  it("absorb effects follow the field roll; an overlay can hold the roll", async () => {
    const data = await load();
    data.abilities.set("t-rod", { id: "t-rod", name: "Rod", description: "", hooks: { onTryHit: { absorbType: "Fire", cycle: "t-roll", cycleStats: [{ spa: 1 }, { spa: 3 }] } } } as never);
    data.terrains.set("t-ov", { id: "t-ov", name: "Ov", defaultTurns: 5, typeMultipliers: {}, overlayable: true } as never);
    data.terrains.set("t-sc", { id: "t-sc", name: "SC", defaultTurns: 0, typeMultipliers: {}, rollFixedBy: { cycle: "t-roll", overlay: "t-ov", index: 1 } } as never);
    data.moves.set("t-burn", { id: "t-burn", name: "t-burn", type: "Fire", category: "special", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-burn"] })], [mon(data, "2", 50, { ability: "t-rod" })]);
    b.setTerrain("t-sc", 0, undefined, true, true);
    const t = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(t.boosts.spa).toBe(1);
    b.fieldRolls.set("t-roll", 1);
    b.useMove(active(b, 0), mv(0));
    expect(t.boosts.spa).toBe(4);
    b.fieldRolls.set("t-roll", 0);
    expect(b.rollIndex("t-roll", 2)).toBe(0);
    b.setTerrain("t-ov", 5);
    expect(b.overlay?.id).toBe("t-ov");
    expect(b.rollIndex("t-roll", 2)).toBe(1);
  });
});

describe("attackerVolatile faintChance", () => {
  it("uses the faint chance when the hit knocks the holder out", async () => {
    const data = await load();
    const vol = [...data.volatiles.keys()].find((v) => !data.volatiles.get(v)!.passable) ?? [...data.volatiles.keys()][0];
    data.abilities.set("t-cursed", { id: "t-cursed", name: "Cursed", description: "", hooks: { onDamagingHit: { attackerVolatile: { id: vol, chance: 0, faintChance: 100 } } } } as never);
    data.moves.set("t-smash", { id: "t-smash", name: "t-smash", type: "Normal", category: "physical", power: 250, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 100, { moves: ["t-smash"] })], [mon(data, "2", 5, { ability: "t-cursed" })]);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(active(b, 1).fainted).toBe(true);
    expect(u.volatiles.has(vol)).toBe(true);
  });
});

describe("ignoresAccEvaStages and onDamagingHit.attackerStats", () => {
  it("ignores accuracy and evasion stages unless the target has a listed ability; lowers the attacker's stats", async () => {
    const data = await load();
    data.abilities.set("t-flat", { id: "t-flat", name: "Flat", description: "", hooks: { ignoresAccEvaStages: { unlessTargetAbilities: ["t-nerve"] } } } as never);
    data.abilities.set("t-nerve", { id: "t-nerve", name: "Nerve", description: "", hooks: {} } as never);
    data.abilities.set("t-spit", { id: "t-spit", name: "Spit", description: "", hooks: { onDamagingHit: { attackerStats: { acc: -1 } } } } as never);
    data.moves.set("t-tap", { id: "t-tap", name: "t-tap", type: "Normal", category: "physical", power: 10, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-flat", moves: ["t-tap"] })], [mon(data, "2", 50, { ability: "t-spit" })], {}, new ScriptedRng([], 0.99));
    const u = active(b, 0), t = active(b, 1);
    t.boosts.eva = 6;
    u.boosts.acc = -6;
    expect(b.accuracyCheck(u, t, 100)).toBe(true);
    u.boosts.acc = 0;
    t.boosts.eva = 6;
    b.useMove(u, mv(0));
    expect(u.boosts.acc).toBe(-1);
    t.ability = "t-nerve";
    t.boosts.eva = 6;
    expect(b.accuracyCheck(u, t, 100)).toBe(false);
  });
});

describe("onSwitchIn.clearWeather", () => {
  it("ends the weather on entry", async () => {
    const data = await load();
    const w = [...data.weather.keys()][0];
    data.abilities.set("t-clear", { id: "t-clear", name: "Clear", description: "", hooks: { onSwitchIn: { clearWeather: "{name} cleared the sky!" } } } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, { ability: "t-clear" })], [mon(data, "2", 50, {})]);
    b.setWeather(w, 5);
    expect(b.weather?.id).toBe(w);
    b.doSwitch(b.sides[0], 0, 1);
    expect(b.weather).toBeNull();
    expect(b.log.some((l) => l.endsWith("cleared the sky!"))).toBe(true);
  });
});

describe("onSwitchIn.friskSteals", () => {
  it("an empty-handed frisker takes the foe's item", async () => {
    const data = await load();
    const item = [...data.items.keys()].find((i) => data.items.get(i)!.held) ?? [...data.items.keys()][0];
    data.abilities.set("t-thief", { id: "t-thief", name: "Thief", description: "", hooks: { onSwitchIn: { frisk: true, friskSteals: true } } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-thief" })], [mon(data, "2", 50, { item })]);
    expect(active(b, 0).item).toBe(item);
    expect(active(b, 1).item).toBeNull();
  });
});

describe("weatherTransitions revertMessage and onResidual onCure", () => {
  it("a weather-made field turns back once the weather goes; a residual cure can heal and boost", async () => {
    const data = await load();
    const w = [...data.weather.keys()][0];
    data.terrains.set("t-dark", { id: "t-dark", name: "Dark", defaultTurns: 0, typeMultipliers: {}, weatherTransitions: [{ weather: [w], to: "t-lit", keepTurns: true, message: "lit", revertMessage: "dark again" }] } as never);
    data.terrains.set("t-lit", { id: "t-lit", name: "Lit", defaultTurns: 0, typeMultipliers: {} } as never);
    data.abilities.set("t-shed", { id: "t-shed", name: "Shed", description: "", hooks: { onResidual: [{ cureStatusChance: 100, onCure: { healPercent: 0.25, stats: { spe: 1 } } }] } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-shed" })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-dark", 0, undefined, true, true);
    b.setWeather(w, 5);
    b.weatherTransition();
    expect(b.terrain?.id).toBe("t-lit");
    b.weatherTransition();
    expect(b.terrain?.id).toBe("t-lit");
    b.weather = null;
    b.weatherTransition();
    expect(b.terrain?.id).toBe("t-dark");
    expect(b.log).toContain("dark again");
    const c = active(b, 0);
    c.status = "brn";
    c.hp = Math.floor(c.maxHp / 2);
    b.endOfTurn();
    expect(c.status).toBeNull();
    expect(c.boosts.spe).toBe(1);
  });
});

describe("single-move fieldCombos", () => {
  it("one move makes a field, over another one if it can lie on top, unless that one is named or the user's item stops it", async () => {
    const data = await load();
    data.terrains.set("t-fog", { id: "t-fog", name: "Fog", defaultTurns: 5, typeMultipliers: {} } as never);
    data.terrains.set("t-other", { id: "t-other", name: "Other", defaultTurns: 0, typeMultipliers: {} } as never);
    data.moves.set("t-mist", { id: "t-mist", name: "t-mist", type: "Ice", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "stat", target: "self", stats: { def: 1 } }] } as never);
    data.fieldCombos.push({ moves: ["t-mist"], field: "t-fog", turns: 3 });
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-mist"] })], [mon(data, "2", 50, {})]);
    b.useMove(active(b, 0), mv(0));
    expect(b.terrain?.id).toBe("t-fog");
    expect(b.terrain?.turns).toBe(3);
    b.setTerrain("t-other", 0, undefined, true, true);
    data.terrains.get("t-fog")!.overlayable = true;
    b.useMove(active(b, 0), mv(0));
    expect([b.terrain?.id, b.overlay]).toEqual(["t-other", { id: "t-fog", turns: 3 }]);
    b.useMove(active(b, 0), mv(0));
    expect(b.overlay!.turns).toBe(3);
    b.overlay = null;
    data.fieldCombos.at(-1)!.notOver = ["t-other"];
    b.useMove(active(b, 0), mv(0));
    expect(b.overlay).toBeNull();
    data.fieldCombos.at(-1)!.notOver = [];
    data.fieldCombos.at(-1)!.blockedByItems = ["t-stone"];
    data.items.set("t-stone", { id: "t-stone", name: "Stone", category: "held" } as never);
    active(b, 0).item = "t-stone";
    b.useMove(active(b, 0), mv(0));
    expect(b.overlay).toBeNull();
  });
  it("a pair says so after the first move, and a user holding a blocking item counts for neither", async () => {
    const data = await load();
    data.terrains.set("t-fog", { id: "t-fog", name: "Fog", defaultTurns: 5, typeMultipliers: {} } as never);
    data.items.set("t-stone", { id: "t-stone", name: "Stone", category: "held" } as never);
    for (const id of ["t-one", "t-two"]) data.moves.set(id, { ...data.getMove("15"), id, name: id });
    data.fieldCombos.push({ moves: ["t-one", "t-two"], field: "t-fog", turns: 3, firstMessage: "Something is left...", blockedByItems: ["t-stone"] });
    const go = (item?: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-one", "t-two"], item })], [mon(data, "2", 50, {})]);
      b.useMove(active(b, 0), mv(0)); active(b, 0).item = null; b.useMove(active(b, 0), mv(1));
      return [b.terrain?.id, b.log.filter((l) => l === "Something is left...").length];
    };
    expect([go(), go("t-stone")]).toEqual([["t-fog", 1], [undefined, 1]]);
  });
});

describe("statMods ignoredByAttackerAbilities and cureTarget alwaysHealUser", () => {
  it("an attacker with a listed ability skips the field's defense boost; the cure move heals anyway", async () => {
    const data = await load();
    data.abilities.set("t-sword", { id: "t-sword", name: "Sword", description: "", hooks: {} } as never);
    data.terrains.set("t-wall", { id: "t-wall", name: "Wall", defaultTurns: 0, typeMultipliers: {}, statMods: [{ stats: { def: 2 }, ignoredByAttackerAbilities: ["t-sword"] }] } as never);
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.moves.set("t-purge", { id: "t-purge", name: "t-purge", type: "Poison", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "cureTarget", healUser: 0.5, alwaysHealUser: true, selfStatsOnCure: { def: 1 } }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-hit", "t-purge"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0), t = active(b, 1);
    const ctx = { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const plain = b.computeDamage(u, t, data.moves.get("t-hit")!, ctx).damage;
    b.setTerrain("t-wall", 0, undefined, true, true);
    const walled = b.computeDamage(u, t, data.moves.get("t-hit")!, ctx).damage;
    expect(walled).toBeLessThan(plain);
    u.ability = "t-sword";
    expect(b.computeDamage(u, t, data.moves.get("t-hit")!, ctx).damage).toBe(plain);
    expect(b.stat(t, "def")).toBe(Math.floor(t.stats.def) * 2);
    u.hp = 10;
    b.useMove(u, mv(1));
    expect(u.hp).toBeGreaterThan(10);
    expect(u.boosts.def).toBe(0);
    t.status = "psn";
    b.useMove(u, mv(1));
    expect(t.status).toBeNull();
    expect(u.boosts.def).toBe(1);
  });
});

describe("stat effect allWithTypes", () => {
  it("boosts every active creature of the types (grounded only if asked), the user too with includeUser", async () => {
    const data = await load();
    const tp = data.species.get("2")!.types[0];
    data.moves.set("t-till", { id: "t-till", name: "t-till", type: "Ground", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "field", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "stat", target: "target", stats: { atk: 1 }, allWithTypes: [tp] }] } as never);
    data.moves.set("t-till2", { id: "t-till2", name: "t-till2", type: "Ground", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "field", critRate: 0, multiHit: null, flags: [],
      onHitEffects: [{ type: "stat", target: "target", stats: { spa: 1 }, allWithTypes: [tp], includeUser: true }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-till", "t-till2"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0), t = active(b, 1);
    const userTyped = u.types.includes(tp);
    b.useMove(u, mv(0));
    expect(t.boosts.atk).toBe(1);
    expect(u.boosts.atk).toBe(userTyped ? 1 : 0);
    b.useMove(u, mv(1));
    expect(u.boosts.spa).toBe(1);
    expect(t.boosts.spa).toBe(1);
  });
});

describe("allyDamageTakenTypes", () => {
  it("the ally guard only covers allies of the listed types", async () => {
    const data = await load();
    const tp = data.species.get("1")!.types[0];
    expect(data.species.get("4")!.types.includes(tp)).toBe(false);
    data.abilities.set("t-veil", { id: "t-veil", name: "Veil", description: "", hooks: { allyDamageTaken: 0.5, allyDamageTakenTypes: [tp] } } as never);
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const ctx = { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const mvDef = data.moves.get("t-hit")!;
    const dmg = (a0?: string, a1?: string) => {
      const b = battle(data, [mon(data, "4", 50, {}), mon(data, "4", 50, {})], [mon(data, "1", 50, { ability: a0 }), mon(data, "4", 50, { ability: a1 })], doubles);
      return [b.computeDamage(active(b, 0), active(b, 1, 0), mvDef, ctx).damage, b.computeDamage(active(b, 0), active(b, 1, 1), mvDef, ctx).damage];
    };
    const base = dmg(undefined, undefined);
    expect(dmg(undefined, "t-veil")[0]).toBeLessThan(base[0]);
    expect(dmg("t-veil", undefined)[1]).toBe(base[1]);
  });
});

describe("blocksForcedSwitches", () => {
  it("forcing moves fail on the field; damaging ones still hit", async () => {
    const data = await load();
    data.terrains.set("t-arena", { id: "t-arena", name: "Arena", defaultTurns: 0, typeMultipliers: {}, blocksForcedSwitches: { message: "{name} holds firm!" } } as never);
    data.moves.set("t-roar", { id: "t-roar", name: "t-roar", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "forceSwitch" }] } as never);
    data.moves.set("t-tail", { id: "t-tail", name: "t-tail", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [{ type: "forceSwitch" }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-roar", "t-tail"] })], [mon(data, "2", 50, {}), mon(data, "3", 50, {})]);
    const first = active(b, 1);
    b.setTerrain("t-arena", 0, undefined, true, true);
    b.useMove(active(b, 0), mv(0));
    expect(active(b, 1)).toBe(first);
    expect(b.log.some((l) => l.endsWith("holds firm!"))).toBe(true);
    b.useMove(active(b, 0), mv(1));
    expect(active(b, 1)).toBe(first);
    expect(first.hp).toBeLessThan(first.maxHp);
  });
});

describe("onHitDealt ignoresTypeImmunity", () => {
  it("the on-hit status reaches a type that is normally immune", async () => {
    const data = await load();
    const tp = data.species.get("2")!.types[0];
    (data.typechart as { statusImmunities?: Record<string, string[]> }).statusImmunities = { psn: [tp] };
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 10, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    for (const [ignores, want] of [[false, null], [true, "psn"]] as const) {
      data.abilities.set("t-chain", { id: "t-chain", name: "Chain", description: "", hooks: { onHitDealt: { status: "psn", chance: 100, ignoresTypeImmunity: ignores } } } as never);
      const b = battle(data, [mon(data, "1", 50, { ability: "t-chain", moves: ["t-hit"] })], [mon(data, "2", 50, {})]);
      b.useMove(active(b, 0), mv(0));
      expect(active(b, 1).status).toBe(want);
    }
  });
});

describe("volatileResiduals randomStatDrop", () => {
  it("lowers a random stat each turn for volatiles set by the listed moves", async () => {
    const data = await load();
    const vol = [...data.volatiles.keys()].find((v) => !data.volatiles.get(v)!.residual && !data.volatiles.get(v)!.duration) ?? [...data.volatiles.keys()][0];
    data.moves.set("t-web", { id: "t-web", name: "t-web", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "volatile", volatile: vol }] } as never);
    data.terrains.set("t-swamp", { id: "t-swamp", name: "Swamp", defaultTurns: 0, typeMultipliers: {}, volatileResiduals: { [vol]: { moves: ["t-web"], randomStatDrop: 1 } } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-web"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-swamp", 0, undefined, true, true);
    const t = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(t.volatiles.has(vol)).toBe(true);
    b.endOfTurn();
    expect(Object.values(t.boosts).reduce((a, n) => a + n, 0)).toBe(-1);
  });
});

describe("field typeAbsorb", () => {
  it("creatures passing the filter absorb the move type and heal", async () => {
    const data = await load();
    const tp = data.species.get("2")!.types[0];
    data.terrains.set("t-dry", { id: "t-dry", name: "Dry", defaultTurns: 0, typeMultipliers: {}, typeAbsorb: [{ moveType: "Normal", healPercent: 0.25, types: [tp] }] } as never);
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-hit"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-dry", 0, undefined, true, true);
    const t = active(b, 1);
    t.hp = Math.floor(t.maxHp / 2);
    b.useMove(active(b, 0), mv(0));
    expect(t.hp).toBe(Math.floor(t.maxHp / 2) + Math.floor(t.maxHp * 0.25));
  });
});

describe("stance toOffensiveStats / toDefensiveStats", () => {
  it("swaps stats when the stance form changes", async () => {
    const data = await load();
    data.abilities.set("t-stance", { id: "t-stance", name: "Stance", description: "", hooks: { onBeforeMove: { stance: { offensiveForm: "blade", defensiveForm: "base", toOffensiveStats: { atk: 1, def: -1 }, toDefensiveStats: { atk: -1, def: 1 } } } } } as never);
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 10, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.moves.set("t-guard", { id: "t-guard", name: "t-guard", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "5", 50, { ability: "t-stance", moves: ["t-hit", "t-guard"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(u.formId).toBe("5-blade");
    expect([u.boosts.atk, u.boosts.def]).toEqual([1, -1]);
    b.useMove(u, mv(0));
    expect([u.boosts.atk, u.boosts.def]).toEqual([1, -1]);
    b.useMove(u, mv(1));
    expect([u.boosts.atk, u.boosts.def]).toEqual([0, 0]);
  });
});

describe("field rule invulnerableMultipliers", () => {
  it("a creature hidden in the listed state takes the multiplied damage with its own message", async () => {
    const data = await load();
    data.moves.set("t-dive", { id: "t-dive", name: "t-dive", type: "Normal", category: "physical", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [],
      charge: { message: "{name} dove!", invulnerable: "water" } } as never);
    data.terrains.set("t-murk", { id: "t-murk", name: "Murk", defaultTurns: 0, typeMultipliers: {},
      endOfTurn: [{ groundedOnly: true, damagePercent: 0.0625, message: "{name} was hurt!", invulnerableMultipliers: { water: { multiplier: 4, message: "{name} choked!" } } }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-dive"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-murk", 0, undefined, true, true);
    const u = active(b, 0), t = active(b, 1);
    b.useMove(u, mv(0));
    const before = u.hp;
    b.endOfTurn();
    expect(before - u.hp).toBe(Math.floor(u.maxHp * 0.25));
    expect(b.log).toContain(`${u.name} choked!`);
    expect(t.maxHp - t.hp).toBe(Math.floor(t.maxHp * 0.0625));
  });
});

describe("setRandomType and randomTypeEachTurn", () => {
  it("picks a type from the chart on entry and again at each turn's end", async () => {
    const data = await load();
    data.abilities.set("t-dl", { id: "t-dl", name: "DL", description: "", hooks: { onSwitchIn: { setRandomType: true }, randomTypeEachTurn: true } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-dl" })], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    expect(u.typeOverride?.length).toBe(1);
    expect(data.typechart.types).toContain(u.typeOverride![0]);
    const n = b.log.filter((l) => l.includes("became the")).length;
    b.endOfTurn();
    expect(b.log.filter((l) => l.includes("became the")).length).toBe(n + 1);
  });
});

describe("setHazard bothSides", () => {
  it("lays a layer on each side with its own message", async () => {
    const data = await load();
    const hz = [...data.hazards.keys()][0];
    data.moves.set("t-quake", { id: "t-quake", name: "t-quake", type: "Normal", category: "physical", power: 10, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.terrains.set("t-ice", { id: "t-ice", name: "Ice", defaultTurns: 0, typeMultipliers: {}, movePatches: [{ moveIds: ["t-quake"], addEffects: [{ type: "setHazard", hazard: hz, bothSides: true, message: "Shards!" }] }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-quake"] })], [mon(data, "2", 50, {})]);
    b.setTerrain("t-ice", 0, undefined, true, true);
    b.useMove(active(b, 0), mv(0));
    expect(b.sides[0].hazards.get(hz)).toBe(1);
    expect(b.sides[1].hazards.get(hz)).toBe(1);
    expect(b.log).toContain("Shards!");
  });
});

describe("stat effect ownSide", () => {
  const flux = (extra: object) => ({ id: "t-flux", name: "t-flux", type: "Electric", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "allySide", critRate: 0, multiHit: null, flags: [],
    onHitEffects: [{ type: "stat", target: "self", stats: { def: 1 }, ownSide: true, ...extra }] });
  it("onlyAbilities: only holders on the user's side are raised, and it fails without one", async () => {
    const data = await load();
    data.abilities.set("t-plus", { id: "t-plus", name: "Plus", description: "", hooks: {} } as never);
    data.moves.set("t-flux", flux({ onlyAbilities: ["t-plus"] }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flux"] }), mon(data, "3", 50, { ability: "t-plus" })], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    b.useMove(active(b, 0, 0), mv(0));
    expect([active(b, 0, 0).boosts.def, active(b, 0, 1).boosts.def]).toEqual([0, 1]);
    const b2 = battle(data, [mon(data, "1", 50, { moves: ["t-flux"] })], [mon(data, "2", 50, {})]);
    b2.useMove(active(b2, 0), mv(0));
    expect(b2.log).toContain("But it failed!");
  });
  it("abilityMultiplier scales the stages for its holders", async () => {
    const data = await load();
    data.abilities.set("t-plus", { id: "t-plus", name: "Plus", description: "", hooks: {} } as never);
    data.moves.set("t-flux", flux({ abilityMultiplier: { abilities: ["t-plus"], multiplier: 2 } }) as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flux"] }), mon(data, "3", 50, { ability: "t-plus" })], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    b.useMove(active(b, 0, 0), mv(0));
    expect([active(b, 0, 0).boosts.def, active(b, 0, 1).boosts.def]).toEqual([1, 2]);
  });
});

describe("unabsorbedHazards and removeItem statsOnRemoval", () => {
  it("a type that normally soaks up the hazard takes it instead", async () => {
    const data = await load();
    const tp = data.species.get("3")!.types[0];
    data.hazards.set("t-barbs", { id: "t-barbs", name: "Barbs", maxLayers: 2, groundedOnly: false, kind: "layered", statusByLayer: ["psn", "tox"], absorbedByTypes: [tp] } as never);
    data.terrains.set("t-acid", { id: "t-acid", name: "Acid", defaultTurns: 0, typeMultipliers: {}, unabsorbedHazards: ["t-barbs"] } as never);
    const b = battle(data, [mon(data, "1", 50, {}), mon(data, "3", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-acid", 0, undefined, true, true);
    b.sides[0].hazards.set("t-barbs", 1);
    b.doSwitch(b.sides[0], 0, 1);
    expect(b.sides[0].hazards.get("t-barbs")).toBe(1);
    expect(b.log.some((l) => l.includes("absorbed"))).toBe(false);
  });
  it("lowers the target's stats when its item is destroyed", async () => {
    const data = await load();
    data.moves.set("t-gas", { id: "t-gas", name: "t-gas", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "removeItem", statsOnRemoval: { atk: -1, spe: -1 } }] } as never);
    const item = [...data.items.keys()][0];
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-gas"] })], [mon(data, "2", 50, { item })]);
    const t = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(t.item).toBeNull();
    expect([t.boosts.atk, t.boosts.spe]).toEqual([-1, -1]);
  });
});

describe("extraTypeNoResist", () => {
  it("the extra type's resistances count as neutral but its weaknesses still apply", async () => {
    const data = await load();
    const target = mon(data, "1", 50, {});
    const b = battle(data, [mon(data, "2", 50, {})], [target]);
    const t = active(b, 1);
    t.typeOverride = ["Stone"];
    const press = { ...data.moves.get([...data.moves.keys()][0])!, type: "Normal", extraType: "Fire" };
    expect(b.effectiveness("Normal", t, active(b, 0), press as never)).toBeCloseTo(0.25);
    expect(b.effectiveness("Normal", t, active(b, 0), { ...press, extraTypeNoResist: true } as never)).toBeCloseTo(0.5);
    t.typeOverride = ["Grass"];
    expect(b.effectiveness("Normal", t, active(b, 0), { ...press, extraTypeNoResist: true } as never)).toBeCloseTo(2);
  });
});

describe("field alliesAvoid", () => {
  it("a spread move skips the user's ally but still hits the foes", async () => {
    const data = await load();
    data.moves.set("t-quake", { id: "t-quake", name: "t-quake", type: "Normal", category: "physical", power: 60, accuracy: null, pp: 10, priority: 0, target: "allAdjacent", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.terrains.set("t-holy", { id: "t-holy", name: "Holy", defaultTurns: 0, typeMultipliers: {}, alliesAvoid: { message: "{name} avoided it!" } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-quake"] }), mon(data, "3", 50, {})], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    b.setTerrain("t-holy", 0, undefined, true, true);
    const pal = active(b, 0, 1);
    b.useMove(active(b, 0, 0), mv(0));
    expect(pal.hp).toBe(pal.maxHp);
    expect(b.log).toContain(`${pal.name} avoided it!`);
    expect(active(b, 1, 0).hp).toBeLessThan(active(b, 1, 0).maxHp);
  });
});

describe("onSwitchIn allyVolatile", () => {
  it("gives the ally the volatile only if it has a listed ability", async () => {
    const data = await load();
    const vol = [...data.volatiles.keys()][0];
    data.abilities.set("t-shine", { id: "t-shine", name: "Shine", description: "", hooks: { onSwitchIn: { allyVolatile: { volatile: vol, allyAbilities: ["t-mirror"], message: "{name} shone!" } } } } as never);
    data.abilities.set("t-mirror", { id: "t-mirror", name: "Mirror", description: "", hooks: {} } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-shine" }), mon(data, "3", 50, { ability: "t-mirror" })], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    expect(active(b, 0, 1).volatiles.has(vol)).toBe(true);
    expect(b.log).toContain(`${active(b, 0, 0).name} shone!`);
    const b2 = battle(data, [mon(data, "1", 50, { ability: "t-shine" }), mon(data, "3", 50, {})], [mon(data, "2", 50, {}), mon(data, "4", 50, {})], doubles);
    expect(active(b2, 0, 1).volatiles.has(vol)).toBe(false);
  });
});

describe("afterBattleItem reads field ability overrides", () => {
  it("a field can make the find certain, for benched creatures too", async () => {
    const data = await load();
    const item = [...data.items.keys()][0];
    data.abilities.set("t-gather", { id: "t-gather", name: "Gather", description: "", hooks: { afterBattleItem: { chance: 0, items: [item] } } } as never);
    data.terrains.set("t-wood", { id: "t-wood", name: "Wood", defaultTurns: 0, typeMultipliers: {}, abilityOverrides: { "t-gather": { afterBattleItem: { chance: 1, items: [item] } } } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-gather" }), mon(data, "3", 50, { ability: "t-gather" })], [mon(data, "2", 50, {})]);
    expect(b.afterBattleFinds().length).toBe(0);
    b.setTerrain("t-wood", 0, undefined, true, true);
    expect(b.afterBattleFinds().map((f) => f.item)).toEqual([item, item]);
  });
});

describe("field itemHooks", () => {
  it("adds hooks to holders of the item of the listed species only", async () => {
    const data = await load();
    const item = [...data.items.keys()][0];
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Water", category: "special", power: 60, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.terrains.set("t-glitch", { id: "t-glitch", name: "Glitch", defaultTurns: 0, typeMultipliers: {},
      itemHooks: [{ items: [item], species: ["2"], hooks: { onTryHit: { absorbType: "Water", healPercent: 25 } } }] } as never);
    const run = (sp: string, held: string | undefined) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-hit"] })], [mon(data, sp, 50, { item: held })]);
      b.setTerrain("t-glitch", 0, undefined, true, true);
      const t = active(b, 1);
      t.hp = Math.floor(t.maxHp / 2);
      const before = t.hp;
      b.useMove(active(b, 0), mv(0));
      return t.hp - before;
    };
    expect(run("2", item)).toBeGreaterThan(0);
    expect(run("2", undefined)).toBeLessThan(0);
    expect(run("3", item)).toBeLessThan(0);
  });
});

describe("onSwitchIn selfStatsMessages", () => {
  it("replaces the rise message per stat, and an empty line hides it", async () => {
    const data = await load();
    data.abilities.set("t-armor", { id: "t-armor", name: "Armor", description: "", hooks: { onSwitchIn: { selfStats: { def: 1, spd: 1 }, selfStatsMessages: { def: "{name} shone!", spd: "" } } } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-armor" })], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    expect([u.boosts.def, u.boosts.spd]).toEqual([1, 1]);
    expect(b.log).toContain(`${u.name} shone!`);
    expect(b.log.some((l) => l.includes("rose"))).toBe(false);
  });
});

describe("sturdyMessage", () => {
  it("replaces the endured line", async () => {
    const data = await load();
    data.abilities.set("t-wall", { id: "t-wall", name: "Wall", description: "", hooks: { sturdy: true, sturdyMessage: "{name} held on!" } } as never);
    data.moves.set("t-nuke", { id: "t-nuke", name: "t-nuke", type: "Normal", category: "physical", power: 250, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 100, { moves: ["t-nuke"] })], [mon(data, "2", 5, { ability: "t-wall" })]);
    b.useMove(active(b, 0), mv(0));
    expect(active(b, 1).hp).toBe(1);
    expect(b.log).toContain(`${active(b, 1).name} held on!`);
  });
});

describe("veilMessage", () => {
  it("is shown when the holder's own damageTaken or its ally cover softens a hit", async () => {
    const data = await load();
    data.abilities.set("t-veil", { id: "t-veil", name: "Veil", description: "", hooks: { damageTaken: [{ multiplier: 0.5 }], allyDamageTaken: 0.5, veilMessage: "Softened for {name}!" } } as never);
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-hit"] }), mon(data, "3", 50, {})], [mon(data, "2", 50, { ability: "t-veil" }), mon(data, "4", 50, {})], doubles);
    b.useMove(active(b, 0, 0), { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } } as never);
    expect(b.log).toContain(`Softened for ${active(b, 1, 0).name}!`);
    b.useMove(active(b, 0, 0), { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 1 } } as never);
    expect(b.log).toContain(`Softened for ${active(b, 1, 1).name}!`);
  });
});

describe("powerMods blockedMessage and noWeatherExcept", () => {
  it("shows the blocked line in weather, and a listed weather doesn't block", async () => {
    const data = await load();
    const wx = [...data.weather.keys()];
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.terrains.set("t-stars", { id: "t-stars", name: "Stars", defaultTurns: 0, typeMultipliers: {},
      powerMods: [{ types: ["Normal"], noWeather: true, noWeatherExcept: [wx[1]], multiplier: 1.5, message: "Stars!", blockedMessage: "Blocked!" }] } as never);
    const run = (w: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-hit"] })], [mon(data, "2", 50, {})]);
      b.setTerrain("t-stars", 0, undefined, true, true);
      b.weather = { id: w, turns: 5 };
      b.useMove(active(b, 0), mv(0));
      return b.log;
    };
    expect(run(wx[0])).toContain("Blocked!");
    expect(run(wx[1])).toContain("Stars!");
  });
});

describe("randomType move and effect", () => {
  it("a randomType move uses the rolled type, and the randomType effect retypes the user", async () => {
    const data = await load();
    data.moves.set("t-pulse", { id: "t-pulse", name: "t-pulse", type: "Normal", category: "special", power: 50, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: [], onHitEffects: [], randomType: true } as never);
    data.moves.set("t-camo", { id: "t-camo", name: "t-camo", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [{ type: "randomType" }] } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-pulse", "t-camo"] })], [mon(data, "2", 50, {})]);
    const u = active(b, 0);
    b.useMove(u, mv(0));
    expect(b.rolledMoveType?.id).toBe("t-pulse");
    expect(b.resolveMoveType(u, data.moves.get("t-pulse")!).type).toBe(b.rolledMoveType!.type);
    b.useMove(u, mv(1));
    expect(data.typechart.types).toContain(u.types[0]);
    expect(b.log).toContain(`${u.name} became the ${u.types[0]} type!`);
  });
});

describe("blocked field, overlay and weather messages", () => {
  it("replace the engine's lines", async () => {
    const data = await load();
    const wx = [...data.weather.keys()][0];
    const ov = [...data.terrains.values()].find((t) => t.overlayable)!;
    data.terrains.set("t-void", { id: "t-void", name: "Void", defaultTurns: 0, typeMultipliers: {}, blocksWeather: "all", blocksOverlays: [ov.id],
      blockedWeatherMessage: "No weather!", blockedOverlayMessage: "No overlay!" } as never);
    data.terrains.set("t-lock", { id: "t-lock", name: "Lock", defaultTurns: 0, typeMultipliers: {}, blocksFields: true, blockedFieldMessage: "No field!" } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-void", 0, undefined, true, true);
    b.setWeather(wx, 5);
    b.setTerrain(ov.id, 5);
    b.setTerrain("t-lock", 0, undefined, true, true);
    b.setTerrain("t-void", 5);
    expect(b.log).toEqual(expect.arrayContaining(["No weather!", "No overlay!", "No field!"]));
  });
});

describe("field endOfTurn boostMessages", () => {
  it("replaces the stat-drop message", async () => {
    const data = await load();
    data.terrains.set("t-bog", { id: "t-bog", name: "Bog", defaultTurns: 0, typeMultipliers: {}, endOfTurn: [{ boosts: { spe: -1 }, boostMessages: { spe: "{name} sank!" } }] } as never);
    const b = battle(data, [mon(data, "1", 50, {})], [mon(data, "2", 50, {})]);
    b.setTerrain("t-bog", 0, undefined, true, true);
    b.endOfTurn();
    const u = active(b, 0);
    expect(u.boosts.spe).toBe(-1);
    expect(b.log).toContain(`${u.name} sank!`);
    expect(b.log.some((l) => l.includes("Speed fell"))).toBe(false);
  });
});

describe("mutedOverlayTypes", () => {
  it("an overlay's type boost is off on top of the muting field, its other boosts stay", async () => {
    const data = await load();
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.terrains.set("t-zap", { id: "t-zap", name: "Zap", defaultTurns: 5, typeMultipliers: {}, overlayable: true,
      powerMods: [{ types: ["Normal"], multiplier: 1.5, message: "Zapped!" }, { moveIds: ["t-hit"], multiplier: 1.2, message: "Charged!" }] } as never);
    data.terrains.set("t-circuit", { id: "t-circuit", name: "Circuit", defaultTurns: 0, typeMultipliers: {}, mutedOverlayTypes: { "t-zap": ["Normal"] } } as never);
    data.terrains.set("t-plain", { id: "t-plain", name: "Plain", defaultTurns: 0, typeMultipliers: {} } as never);
    const run = (base: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-hit"] })], [mon(data, "2", 50, {})]);
      b.setTerrain(base, 0, undefined, true, true);
      b.setTerrain("t-zap", 5);
      b.useMove(active(b, 0), mv(0));
      return b.log;
    };
    expect(run("t-plain")).toContain("Zapped!");
    const muted = run("t-circuit");
    expect(muted).not.toContain("Zapped!");
    expect(muted).toContain("Charged!");
  });
});

describe("switchInMoveOrder", () => {
  it("a slower switch waits for a faster foe's move", async () => {
    const data = await load();
    data.moves.set("t-hit", { id: "t-hit", name: "t-hit", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["protect"], onHitEffects: [] } as never);
    data.terrains.set("t-arena", { id: "t-arena", name: "Arena", defaultTurns: 0, typeMultipliers: {}, switchInMoveOrder: true } as never);
    const run = (arena: boolean) => {
      const b = battle(data, [mon(data, "1", 5, { moves: ["t-hit"] }), mon(data, "3", 5, {})], [mon(data, "2", 90, { moves: ["t-hit"] })]);
      if (arena) b.setTerrain("t-arena", 0, undefined, true, true);
      const lead = active(b, 0);
      b.runTurn([{ kind: "switch", slot: 0, partyIndex: 1 } as never], [mv(0)]);
      return lead.hp < lead.maxHp;
    };
    expect(run(false)).toBe(false);
    expect(run(true)).toBe(true);
  });
});

describe("field sub-layers (remembersBelow, toBelow, below)", () => {
  it("a field made over another goes back to it and filters on it", async () => {
    const data = await load();
    data.moves.set("t-freeze", { id: "t-freeze", name: "t-freeze", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.moves.set("t-melt", { id: "t-melt", name: "t-melt", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "self", critRate: 0, multiHit: null, flags: [], onHitEffects: [] } as never);
    data.terrains.set("t-lake", { id: "t-lake", name: "Lake", defaultTurns: 0, typeMultipliers: {}, transitions: [{ moveIds: ["t-freeze"], to: "t-ice" }] } as never);
    data.terrains.set("t-rock", { id: "t-rock", name: "Rock", defaultTurns: 0, typeMultipliers: {}, transitions: [{ moveIds: ["t-freeze"], to: "t-ice" }] } as never);
    data.terrains.set("t-ice", { id: "t-ice", name: "Ice", defaultTurns: 0, typeMultipliers: {}, remembersBelow: true,
      transitions: [{ moveIds: ["t-melt"], to: "t-rock", toBelow: ["t-lake"] }],
      powerMods: [{ types: ["Normal"], below: ["t-lake"], multiplier: 1.5 }] } as never);
    const run = (start: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["t-freeze", "t-melt"] })], [mon(data, "2", 50, {})]);
      b.setTerrain(start, 0, undefined, true, true);
      b.useMove(active(b, 0), mv(0));
      const mid = { id: b.terrain?.id, below: b.terrain?.below, boosted: b.fieldFilterOk({ below: ["t-lake"] }, undefined, undefined, data.moves.get("t-melt")!, "Normal") };
      b.useMove(active(b, 0), mv(1));
      return { ...mid, end: b.terrain?.id };
    };
    expect(run("t-lake")).toEqual({ id: "t-ice", below: "t-lake", boosted: true, end: "t-lake" });
    expect(run("t-rock")).toEqual({ id: "t-ice", below: "t-rock", boosted: false, end: "t-rock" });
  });
});
