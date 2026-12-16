import { describe, expect, it } from "vitest";
import { active, battle, fixtureData, mon } from "./helpers";

// The fields used here are invented fixtures (tests/fixtures/data/fields.json):
// "mire-test" (permanent, most rules), "prism-test" (5 turns, can overlay) and "still-test" (blocks changes).
// Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air (airborne).
const ctx = (type: string, power: number) => ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });

async function pair(user: string, target: string, startTerrain?: string, moves?: string[]) {
  const data = await fixtureData();
  // a neutral ability: the species' default one starts rain, which would muddle the comparisons
  const b = battle(data, [mon(data, user, 50, { moves, ability: "thorn-counter" })], [mon(data, target, 50, { ability: "thorn-counter" })], { startTerrain });
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}

describe("field power and type rules", () => {
  it("raise a move type's base power (Water 1.5x on the mire)", async () => {
    const plain = await pair("2", "3");
    const mire = await pair("2", "3", "mire-test");
    const mv = plain.data.getMove("2");
    expect(mire.b.computeDamage(mire.me, mire.foe, mv, ctx("Water", 60)).damage)
      .toBe(plain.b.computeDamage(plain.me, plain.foe, mv, ctx("Water", 90)).damage);
  });
  it("can depend on the target being grounded", async () => {
    const plain = await pair("1", "3");
    const mire = await pair("1", "3", "mire-test");
    const mv = plain.data.getMove("1");
    expect(mire.b.computeDamage(mire.me, mire.foe, mv, ctx("Fire", 60)).damage)
      .toBe(plain.b.computeDamage(plain.me, plain.foe, mv, ctx("Fire", 30)).damage);
    // an airborne target is out of the rule
    const plainAir = await pair("1", "5");
    const mireAir = await pair("1", "5", "mire-test");
    expect(mireAir.b.computeDamage(mireAir.me, mireAir.foe, mv, ctx("Fire", 60)).damage)
      .toBe(plainAir.b.computeDamage(plainAir.me, plainAir.foe, mv, ctx("Fire", 60)).damage);
  });
  it("can depend on the user's types", async () => {
    const mire = await pair("3", "1", "mire-test");
    const plain = await pair("3", "1");
    const mv = plain.data.getMove("3");
    expect(mire.b.computeDamage(mire.me, mire.foe, mv, ctx("Grass", 60)).damage)
      .toBe(plain.b.computeDamage(plain.me, plain.foe, mv, ctx("Grass", 48)).damage);
  });
  it("add a second type whose effectiveness multiplies in", async () => {
    const { b, me, foe, data } = await pair("4", "1", "mire-test");
    // Earth hits Fire for 2, the added Water type hits it for 2 more
    expect(b.effectiveness("Earth", foe, me, data.getMove("4"))).toBe(4);
  });
  it("replace type chart cells", async () => {
    const { b } = await pair("2", "2", "mire-test");
    expect(b.typeCell("Water", "Water")).toBe(1);
    expect(b.typeCell("Water", "Grass")).toBe(0.5);
  });
  it("can invert the type chart, immunities included", async () => {
    const { b } = await pair("2", "2", "still-test");
    expect(b.typeCell("Water", "Fire")).toBe(0.5);
    expect(b.typeCell("Water", "Grass")).toBe(2);
    expect(b.typeCell("Earth", "Air")).toBe(2);
    expect(b.typeCell("Water", "Normal")).toBe(1);
  });
});

describe("field rules for moves, abilities and items", () => {
  it("make listed moves fail with the field's message", async () => {
    const { b, me, foe } = await pair("4", "3", "mire-test", ["6"]);
    const before = foe.hp;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.log.at(-1)).toBe(`${me.name}'s attack sank into the Test Mire!`);
    expect(foe.hp).toBe(before);
  });
  it("patch a move's data while the field is active", async () => {
    const { b, me } = await pair("4", "3", "mire-test", ["7"]);
    const mv = b.moveFor(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(mv.power).toBe(70);
    expect(mv.onHitEffects).toHaveLength(1);
    const off = await pair("4", "3", undefined, ["7"]);
    expect(off.b.moveFor(off.me, { kind: "move", slot: 0, moveIndex: 0 }).power).toBe(40);
  });
  it("change an ability's hooks, or turn the ability off", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "4", 50, { ability: "steady" })], [mon(data, "3", 50, { ability: "rain-call" })], { startTerrain: "mire-test" });
    expect(active(b, 0).hooks.statMultipliers).toEqual([{ stats: { def: 1.5 } }]);
    expect(active(b, 1).hooks).toEqual({});
    expect(b.weather).toBeNull(); // the switch-in weather never started
  });
  it("change a held item's effects", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "2", 50, { item: "regen-moss" })], [mon(data, "3")], { startTerrain: "mire-test" });
    expect(b.heldOf(active(b, 0))?.endOfTurnHealPercent).toBe(0.125);
  });
});

describe("field rules for creatures", () => {
  it("multiply stats of creatures that pass the filter", async () => {
    const data = await fixtureData();
    const plain = battle(data, [mon(data, "3")], [mon(data, "2")]);
    const mire = battle(data, [mon(data, "3")], [mon(data, "2")], { startTerrain: "mire-test" });
    expect(mire.stat(active(mire, 0), "spe")).toBe(Math.floor(plain.stat(active(plain, 0), "spe") * 0.75));
    // Water types and the exempt ability are left alone
    expect(mire.stat(active(mire, 1), "spe")).toBe(plain.stat(active(plain, 1), "spe"));
    const ex = battle(data, [mon(data, "3", 50, { ability: "steady" })], [mon(data, "2")], { startTerrain: "mire-test" });
    expect(ex.stat(active(ex, 0), "spe")).toBe(plain.stat(active(plain, 0), "spe"));
  });
  it("keep statuses away from creatures that pass the filter", async () => {
    const { b, me, foe } = await pair("2", "3", "mire-test");
    expect(b.statusImmune(me, "brn")).toBe(true);
    expect(b.fieldStatusShield(me, "brn")).toBe(`${me.name} is soaked by the Test Mire!`);
    expect(b.statusImmune(foe, "brn")).toBe(false);
    // volatiles named in blocks are kept away too
    b.addVolatile(foe, me, "confusion");
    expect(me.volatiles.has("confusion")).toBe(false);
    expect(b.log.at(-1)).toBe(`${me.name} is soaked by the Test Mire!`);
    b.addVolatile(me, foe, "confusion");
    expect(foe.volatiles.has("confusion")).toBe(true);
  });
  it("hurt grounded creatures on entry, scaled by type", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "1")], [mon(data, "5")], { startTerrain: "mire-test" });
    const fire = active(b, 0), air = active(b, 1);
    // Water hits Fire for 2: 2 x 1/8 of max HP
    expect(fire.maxHp - fire.hp).toBe(Math.floor(fire.maxHp * 0.25));
    expect(air.hp).toBe(air.maxHp);
  });
  it("apply end-of-turn rules to creatures that pass the filter, with ability multipliers", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "5")], [mon(data, "5", 50, { ability: "mirror-bloom" })], { startTerrain: "mire-test" });
    const a = active(b, 0), d = active(b, 1);
    a.status = "slp"; a.sleepTurns = 3;
    d.status = "slp"; d.sleepTurns = 3;
    b.endOfTurn();
    expect(a.maxHp - a.hp).toBe(Math.floor(a.maxHp * 0.0625));
    expect(d.hp).toBe(d.maxHp);
  });
});

describe("field rules for weather", () => {
  it("make a weather last longer, and end and block the weather the field forbids", async () => {
    const { b } = await pair("2", "3", "mire-test");
    b.setWeather("downpour");
    expect(b.weather).toEqual({ id: "downpour", turns: 8 });
    b.setWeather("sandgale");
    expect(b.weather?.id).toBe("downpour");
    expect(b.log.at(-1)).toBe("The Sandgale couldn't start here!");
  });
  it("end a forbidden weather when the field starts", async () => {
    const { b } = await pair("2", "3");
    b.setWeather("sandgale");
    b.setTerrain("mire-test");
    expect(b.weather).toBeNull();
  });
  it("block every weather and every field change (still field)", async () => {
    const { b } = await pair("2", "3", "still-test");
    b.setWeather("downpour");
    expect(b.weather).toBeNull();
    expect(b.setTerrain("mire-test")).toBe(false);
    expect(b.terrain?.id).toBe("still-test");
    expect(b.setTerrain("prism-test")).toBe(false);
    expect(b.overlay).toBeNull();
  });
});

describe("overlays and layers", () => {
  it("an overlayable field set over another field goes on top with its weaker overlay effects", async () => {
    const { b } = await pair("2", "3", "mire-test");
    expect(b.setTerrain("prism-test")).toBe(true);
    expect(b.terrain?.id).toBe("mire-test");
    expect(b.overlay).toEqual({ id: "prism-test", turns: 5 });
    const parts = b.fieldParts();
    expect(parts.map((p) => p.field.id)).toEqual(["mire-test", "prism-test"]);
    expect(parts[1].mods.powerMods?.[0].multiplier).toBe(1.3);
    expect(b.fieldIs(["prism-test"])).toBe(true);
    for (let i = 0; i < 5; i++) b.endOfTurn();
    expect(b.overlay).toBeNull();
    expect(b.terrain?.id).toBe("mire-test");
  });
  it("on its own, an overlayable field is the full field", async () => {
    const { b } = await pair("2", "3");
    b.setTerrain("prism-test");
    expect(b.terrain?.id).toBe("prism-test");
    expect(b.overlay).toBeNull();
    expect(b.fieldParts()[0].mods.powerMods?.[0].multiplier).toBe(1.5);
    expect(b.fieldRoll(3)).toBe(15);
    expect(b.activePseudo()).toContain("heavy-gravity");
  });
  it("a timed field covering a permanent one gives way to it when it ends", async () => {
    const { b } = await pair("2", "3", "mire-test");
    b.setTerrain("ember-confluence", 2);
    expect(b.terrain?.id).toBe("ember-confluence");
    b.endOfTurn();
    b.endOfTurn();
    expect(b.terrain?.id).toBe("mire-test");
    expect(b.log).toContain("The Test Mire returned.");
  });
});

describe("field transitions and combos", () => {
  it("a listed move changes the field and hits 1.3x harder", async () => {
    const { b, me, data } = await pair("1", "3", "mire-test", ["1"]);
    const t = b.fieldTransition(me, data.getMove("1"), "Fire");
    expect(t?.to).toBe("ember-confluence");
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.log).toContain("The heat boiled the mire away!");
    expect(b.terrain?.id).toBe("ember-confluence");
  });
  it("a transition to null removes an overlay and leaves the field", async () => {
    const { b, me } = await pair("5", "3", "mire-test", ["10"]);
    b.setTerrain("prism-test");
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.overlay).toBeNull();
    expect(b.terrain?.id).toBe("mire-test");
  });
  it("two combo moves, used by anyone in any order, create a field", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"], ability: "thorn-counter" })], [mon(data, "2", 50, { moves: ["2"], ability: "thorn-counter" })]);
    b.useMove(active(b, 1), { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 0 } });
    expect(b.terrain).toBeNull();
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.log).toContain("Fire and water made a prism of light!");
    expect(b.terrain).toMatchObject({ id: "prism-test", turns: 4 });
  });
  it("combos do nothing on a field that blocks them", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"] })], [mon(data, "2", 50, { moves: ["2"] })], { startTerrain: "still-test" });
    b.useMove(active(b, 1), { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 0 } });
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.terrain?.id).toBe("still-test");
  });

  it("the validator names unknown moves, fields, weather and items in field rules", async () => {
    const d = await fixtureData();
    expect(d.validate()).toEqual([]);
    d.terrains.set("t-bad", {
      id: "t-bad", name: "Bad", defaultTurns: 0,
      powerMods: [{ moveIds: ["no-move"], multiplier: 2 }],
      transitions: [{ moveIds: ["1"], to: "no-field" }],
      itemOverrides: { "no-item": {} },
      overlay: { endsWeather: ["no-weather"] },
    } as never);
    d.fieldCombos.push({ moves: ["1", "nope"], field: "prism-test" });
    const errs = d.validate().join("\n");
    expect(errs).toContain("unknown move no-move in powerMods");
    expect(errs).toContain("transition to unknown field no-field");
    expect(errs).toContain("unknown item no-item");
    expect(errs).toContain("overlay: unknown weather no-weather");
    expect(errs).toContain("fieldCombos[1]: unknown move nope");
  });
});
