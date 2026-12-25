import { describe, expect, it } from "vitest";
import { active, battle, fixtureData, mon } from "./helpers";
import { ScriptedRng } from "../src/core/rng";
import type { Battle } from "../src/battle/battle";
import type { BattleCreature } from "../src/battle/creature";
import { modify } from "../src/battle/util";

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
    // the override's speed drop, then the mire's patch for contact priority moves
    expect(mv.onHitEffects.map((e) => e.type)).toEqual(["stat", "stat"]);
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
    expect(mire.stat(active(mire, 0), "spe")).toBe(modify(plain.stat(active(plain, 0), "spe"), 0.75));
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

describe("field-dependent moves and counters", () => {
  const hit = { kind: "move" as const, slot: 0, moveIndex: 0, target: { side: 1 as const, slot: 0 } };
  it("a natural-type move takes the field's type, the overlay's first, and keeps its own with no field", async () => {
    const { b, me, foe, data } = await pair("3", "2", "mire-test");
    const mv = data.getMove("20"), now = (x: { b: Battle; me: BattleCreature; foe: BattleCreature }) => [x.b.resolveMoveType(x.me, mv).type, x.b.basePowerFor(x.me, x.foe, mv) / mv.power];
    expect(now({ b, me, foe })).toEqual(["Water", 2]);
    b.setTerrain("prism-test");
    expect(b.resolveMoveType(me, mv).type).toBe("Air");
    const plain = await pair("3", "2");
    expect(now(plain)).toEqual(["Normal", 1]);
  });
  it("a field-type move turns the user into the field's natural type", async () => {
    const { b, me } = await pair("3", "2", "mire-test", ["21"]);
    b.useMove(me, hit);
    expect(me.types).toEqual(["Water"]);
    expect(b.log).toContain(`${me.name} became the Water type!`);
  });
  it("a Nature Power style move becomes the field's move, or its own fallback", async () => {
    const { b, me, foe } = await pair("3", "1", "mire-test", ["22"]);
    b.useMove(me, hit);
    expect(b.log).toContain("Wild Call turned into Tide Jet!");
    expect(b.log).toContain(`${me.name} used Tide Jet!`);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(me.ref.moves[0].pp).toBe(me.ref.moves[0].maxPp - 1);
    const plain = await pair("3", "1", undefined, ["22"]);
    plain.b.useMove(plain.me, hit);
    expect(plain.b.log).toContain("Wild Call turned into Quick Jab!");
  });
  it("a Secret Power style move uses the field's added effect", async () => {
    const { b, me, data } = await pair("3", "2", "mire-test", ["23"]);
    expect(b.moveFor(me, hit).onHitEffects).toEqual([{ type: "stat", target: "target", stats: { spe: -1 }, chance: 30 }]);
    const plain = await pair("3", "2", undefined, ["23"]);
    expect(plain.b.moveFor(plain.me, hit).onHitEffects).toEqual(data.getMove("23").onHitEffects);
  });
  it("an overlay-clearing move removes the overlay and leaves the field", async () => {
    const { b, me } = await pair("5", "3", "mire-test", ["24"]);
    b.setTerrain("prism-test");
    b.useMove(me, hit);
    expect(b.overlay).toBeNull();
    expect(b.terrain?.id).toBe("mire-test");
    expect(b.log).toContain("The Test Prism was cleared away!");
  });
  it("a counted transition needs enough uses, and only the use that completes it gets the boost", async () => {
    const { b, me, data } = await pair("5", "3", "mire-test", ["17"]);
    const mv = data.getMove("17");
    expect(b.fieldTransition(me, mv, "Air")).toBeNull();
    b.useMove(me, hit);
    expect(b.terrain?.id).toBe("mire-test");
    expect(b.fieldCounters.get("drain")).toBe(1);
    expect(b.fieldTransition(me, mv, "Air")?.to).toBe("still-test");
    b.useMove(me, hit);
    expect(b.terrain?.id).toBe("still-test");
    expect(b.log).toContain("The wind dried the mire out!");
    expect(b.fieldCounters.size).toBe(0);
  });
  it("a move worth the whole count changes the field at once", async () => {
    const { b, me } = await pair("2", "3", "mire-test", ["2"]);
    b.useMove(me, hit);
    expect(b.terrain?.id).toBe("still-test");
  });
  it("prints a field power message once when the move hits", async () => {
    const { b, me } = await pair("2", "3", "prism-test", ["2"]);
    b.setTerrain("mire-test", undefined, undefined, true);
    const n = b.log.length;
    b.fieldPowerMessages(me, active(b, 1), b.data.getMove("2"), "Water");
    expect(b.log.slice(n)).toEqual(["The mire strengthened the attack!"]);
  });
  it("a combo move used again while its field is up refreshes the turns; a field change forgets half a combo", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"], ability: "thorn-counter" })], [mon(data, "2", 50, { moves: ["2"], ability: "thorn-counter" })]);
    const fire = active(b, 0), water = active(b, 1);
    b.useMove(water, { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 0 } });
    b.useMove(fire, hit);
    expect(b.terrain).toMatchObject({ id: "prism-test", turns: 4 });
    b.terrain!.turns = 1;
    b.useMove(fire, hit);
    expect(b.terrain).toMatchObject({ id: "prism-test", turns: 4 });
    expect(b.log).toContain("The prism shone brighter!");
    const c = battle(data, [mon(data, "1", 50, { moves: ["1"], ability: "thorn-counter" })], [mon(data, "2", 50, { moves: ["2"], ability: "thorn-counter" })]);
    c.useMove(active(c, 1), { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 0 } });
    c.setTerrain("ember-confluence");
    c.useMove(active(c, 0), hit);
    expect(c.terrain?.id).toBe("ember-confluence");
  });
});

describe("priority shields, pseudo lengths and inherited timers", () => {
  it("a field can stop foes' priority moves against creatures that pass its filter", async () => {
    const { b, me, foe, data } = await pair("2", "3", "still-test");
    expect(b.priorityBlocked(me, foe, data.getMove("7"))).toBe(true);
    expect(b.log.at(-1)).toBe(`${foe.name} is shielded by the Test Stillness!`);
    const air = await pair("2", "5", "still-test");
    expect(air.b.priorityBlocked(air.me, air.foe, data.getMove("7"))).toBe(false);
  });
  it("sets how long a battle-wide effect lasts when it starts here", async () => {
    const { b } = await pair("2", "3", "still-test");
    b.setPseudo("trick-warp", undefined);
    expect(b.pseudo.get("trick-warp")).toBe(8);
    b.setPseudo("heavy-gravity", undefined);
    expect(b.pseudo.get("heavy-gravity")).toBe(5);
  });
  it("a transition can hand the new field the old one's remaining turns", async () => {
    const { b, me } = await pair("3", "2", undefined, ["3"]);
    b.setTerrain("prism-test");
    b.terrain!.turns = 3;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.terrain).toMatchObject({ id: "mire-test", turns: 3 });
  });
});

describe("weather transitions and rules that hit everyone", () => {
  it("a field ends at the end of a turn while a listed weather is active", async () => {
    const { b } = await pair("2", "3", "prism-test");
    b.setWeather("downpour");
    b.endOfTurn();
    expect(b.terrain).toBeNull();
    expect(b.log).toContain("The rain washed the prism away!");
  });
  it("a transition can carry a rule applied to every active creature", async () => {
    const { b, me, foe } = await pair("1", "3", "mire-test", ["1"]);
    const hp = me.hp; // the mire already hurt the Fire type on entry
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.log).toContain(`${foe.name} was scalded by the steam!`);
    expect(b.log).not.toContain(`${me.name} was scalded by the steam!`);
    expect(me.hp).toBe(hp);
  });
  it("an end-of-turn rule can need a weather, and a message naming the creature is said per creature", async () => {
    const { b, me, foe } = await pair("1", "3", "mire-test");
    b.endOfTurn();
    expect(b.log).not.toContain(`${me.name} is drenched in the mire!`);
    b.weather = { id: "downpour", turns: 5 };
    const hp = me.hp;
    b.endOfTurn();
    expect(b.log).toContain(`${me.name} is drenched in the mire!`);
    expect(me.hp).toBeLessThan(hp);
    expect(b.log).not.toContain(`${foe.name} is drenched in the mire!`);
  });
});

describe("transitions transform the field", () => {
  it("a permanent field changed by a transition doesn't come back when the new field ends", async () => {
    const { b } = await pair("2", "3", "mire-test");
    b.runTransition({ to: "prism-test" }, b.fieldParts()[0]);
    expect(b.terrain).toMatchObject({ id: "prism-test", turns: 5 });
    expect(b.fieldLayers).toEqual([]);
    expect(b.overlay).toBeNull(); // an overlayable field reached by a transition replaces, it doesn't overlay
  });
});

describe("move patches, counted events, hazards and weather filters", () => {
  const hit = { kind: "move" as const, slot: 0, moveIndex: 0, target: { side: 1 as const, slot: 0 } };
  it("a patch reaches every move that passes the filter", async () => {
    const { b, me, data } = await pair("4", "5", "mire-test", ["4", "7"]);
    expect(b.moveFor(me, hit).hitsAirborne).toBe(true);
    expect(data.getMove("4").hitsAirborne).toBeFalsy();
    const jab = b.moveFor(me, { ...hit, moveIndex: 1 });
    expect(jab.onHitEffects.at(-1)).toEqual({ type: "stat", target: "self", stats: { spe: 1 } });
    const plain = await pair("4", "5", undefined, ["4"]);
    expect(plain.b.moveFor(plain.me, hit).hitsAirborne).toBeFalsy();
  });
  it("a counted event without a new field keeps the field, says its count message, and resets", async () => {
    const { b, me, foe } = await pair("4", "3", "mire-test", ["4"]);
    b.useMove(me, hit);
    expect(b.log).toContain("The mire trembles...");
    expect(b.log).not.toContain("The mire swallowed everyone!");
    const hp = foe.hp;
    b.useMove(me, hit);
    expect(b.log).toContain("The mire swallowed everyone!");
    expect(b.log).toContain(`${foe.name} sank into the mire!`);
    expect(foe.hp).toBeLessThan(hp);
    expect(b.terrain?.id).toBe("mire-test");
    expect(b.fieldCounters.has("quake")).toBe(false);
  });
  it("hazard damage can be multiplied by the field", async () => {
    const data = await fixtureData();
    const mk = (terrain?: string) => {
      const b = battle(data, [mon(data, "2", 50, { ability: "thorn-counter" })], [mon(data, "3", 50, { ability: "thorn-counter" }), mon(data, "1", 50, { ability: "thorn-counter" })], { startTerrain: terrain });
      b.sides[1].hazards.set("shards", 1);
      const c = active(b, 1);
      c.hp = c.maxHp;
      b.onEntry(c);
      return c.maxHp - c.hp;
    };
    const plain = mk(), doubled = mk("still-test");
    expect(plain).toBeGreaterThan(0);
    expect(doubled).toBeGreaterThanOrEqual(2 * plain);
    expect(doubled).toBeLessThanOrEqual(2 * plain + 1);
  });
  it("creature filters can need a weather", async () => {
    const { b, me } = await pair("2", "3", "mire-test");
    const def = b.stat(me, "def");
    b.weather = { id: "downpour", turns: 5 };
    expect(b.stat(me, "def")).toBe(Math.floor(def * 1.5));
  });
});

describe("weather that lasts", () => {
  it("a weather transition can wait until the weather has been active for some turns", async () => {
    const { b } = await pair("2", "3", "still-test");
    b.weather = { id: "downpour", turns: 5 };
    b.endOfTurn();
    expect(b.terrain?.id).toBe("still-test");
    b.endOfTurn();
    expect(b.terrain?.id).toBe("mire-test");
    expect(b.log).toContain("The rain softened the stillness into a mire.");
  });  it("a delayed change waits for the end of the turn and happens once, with its rules", async () => {
    const { b, me, foe } = await pair("3", "1", "prism-test", ["6"]);
    b.sides[0].hazards.set("shards", 1);
    foe.status = "slp";
    foe.volatiles.set("confusion", 3);
    me.volatiles.set("confusion", 3);
    const target = { side: 1 as const, slot: 0 };
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target });
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target });
    expect(b.log.filter((l) => l === "The prism is about to burst!").length).toBe(2);
    expect(foe.status).toBe("slp");
    // full HP, so the prism's heal for sleepers doesn't muddle the numbers
    foe.hp = foe.maxHp;
    const meHp = me.hp, foeHp = foe.hp;
    b.endOfTurn();
    // only the Fire creature is weak to Water: the Grass one takes nothing
    expect(me.hp).toBe(meHp);
    expect(foeHp - foe.hp).toBe(Math.floor(foe.maxHp * 0.25));
    expect(b.log.filter((l) => l === `${foe.name} is caught in the burst!`).length).toBe(1);
    expect(foe.status).toBe(null);
    expect(b.log).toContain(`${foe.name} woke up in the burst!`);
    expect(foe.volatiles.has("confusion") || me.volatiles.has("confusion")).toBe(false);
    expect(b.log).toContain(`${me.name}'s confusion burned away!`);
    expect(b.sides[0].hazards.size).toBe(0);
    expect(b.log).toContain("The burst cleared the hazards!");
    // nothing waits for the next turn, and with no hazards that rule says nothing
    const n = b.log.length;
    b.endOfTurn();
    expect(b.log.slice(n).some((l) => l.includes("burst"))).toBe(false);
  });
  it("a cycling field type takes turns, moving on after each damage calculation that used it", async () => {
    const { b, me, foe } = await pair("4", "3", "prism-test", ["5"]);
    const move = b.data.getMove("5");
    // Stone x Grass is 1; the crystal type multiplies in: Fire 2, then Water 0.5, then Grass 0.5
    expect(b.effectiveness("Stone", foe, me, move)).toBe(2);
    b.fieldCycle = 1;
    expect(b.effectiveness("Stone", foe, me, move)).toBe(0.5);
    b.fieldCycle = 0;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    const hits = Number(/Hit (\d+) time/.exec(b.log.join("\n"))?.[1] ?? 0);
    expect(hits).toBeGreaterThan(0);
    expect(b.fieldCycle).toBe(hits);
    // with no field naming a cycle, "cycle" adds no type
    b.terrain = null;
    expect(b.effectiveness("Stone", foe, me, move)).toBe(1);
  });
  it("a named roll sets a move's power and message, moves on after each use and keeps its place off the field", async () => {
    const { b, me, foe, data } = await pair("1", "3", "mire-test", ["16"]);
    const mv = data.getMove("16");
    const dmg = () => b.computeDamage(me, foe, mv, ctx("Normal", 200)).damage;
    const low = dmg();
    const target = { side: 1 as const, slot: 0 };
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target });
    expect(b.log).toContain("Fizzle.");
    // one step per use, however many hits
    expect(b.fieldRolls.get("spark")).toBe(1);
    // 0.5x then 2x: four times the damage, give or take rounding
    expect(dmg()).toBeGreaterThan(low * 3.5);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target });
    expect(b.log.filter((l) => l === "Zap!").length).toBe(1);
    // the roll is kept, and doesn't move, while the field is gone
    b.terrain = null;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target });
    expect(b.fieldRolls.get("spark")).toBe(2);
  });
  it("a creature filter can ask for no major status", async () => {
    const { b, me } = await pair("1", "3");
    expect(b.creatureOk(me, { noStatus: true })).toBe(true);
    me.status = "psn";
    expect(b.creatureOk(me, { noStatus: true })).toBe(false);
  });
});

describe("field stages", () => {
  const go = (b: Awaited<ReturnType<typeof pair>>["b"], c: Awaited<ReturnType<typeof pair>>["me"], i = 0) =>
    b.useMove(c, { kind: "move", slot: 0, moveIndex: i, target: { side: 1, slot: 0 } });
  it("moves step the stage up and stop at the last one, saying nothing when it can't move", async () => {
    const { b, me } = await pair("3", "2", "bloom-test", ["15"]);
    expect(b.terrain?.phase).toBe(0);
    go(b, me);
    expect(b.terrain?.phase).toBe(1);
    expect(b.log).toContain("It grew.");
    go(b, me);
    expect(b.terrain?.phase).toBe(2);
    expect(b.log).toContain("It bloomed!");
    const n = b.log.filter((l) => l === "It grew.").length;
    go(b, me);
    expect(b.terrain?.phase).toBe(2);
    expect(b.log.filter((l) => l === "It grew.").length).toBe(n);
  });
  it("steps down, can be set outright, and a stage can carry its own changes", async () => {
    const { b, me } = await pair("1", "2", "bloom-test", ["7", "20", "1"]);
    go(b, me, 0);
    expect(b.log).not.toContain("It was cut.");
    b.terrain!.phase = 2;
    go(b, me, 0);
    expect(b.terrain?.phase).toBe(1);
    b.terrain!.phase = 2;
    go(b, me, 1);
    expect(b.terrain?.phase).toBe(0);
    go(b, me, 2); // the stage-3 burn doesn't exist at stage 1
    expect(b.log).not.toContain("It burned.");
    b.terrain!.phase = 2;
    go(b, me, 2);
    expect(b.terrain?.phase).toBe(0);
    expect(b.log).toContain("It burned.");
  });
  it("a user filter picks a bigger step, and stages change the field's rules", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "3", 50, { moves: ["15", "3"], ability: "steady" })], [mon(data, "2", 50, { ability: "thorn-counter" })], { startTerrain: "bloom-test" });
    const me = active(b, 0), foe = active(b, 1);
    const mv = data.getMove("3");
    const doubled = b.computeDamage(me, foe, mv, ctx("Grass", 120)).damage;
    b.terrain!.phase = 1; // the bud stage doubles Grass moves
    expect(b.computeDamage(me, foe, mv, ctx("Grass", 60)).damage).toBe(doubled);
    b.terrain!.phase = 0;
    go(b, me);
    expect(b.terrain?.phase).toBe(2);
    expect(b.log).toContain("It grew a lot.");
  });
  it("an ability coming in can change the stage", async () => {
    const data = await fixtureData();
    const b = battle(data, [mon(data, "2", 50, { ability: "rain-call" })], [mon(data, "3", 50, { ability: "thorn-counter" })], { startTerrain: "bloom-test" });
    expect(b.terrain?.phase).toBe(1);
    const me = active(b, 0);
    expect(b.log).toContain(`${me.name}'s ${data.abilities.get("rain-call")!.name} grew it.`);
  });
});

describe("knock-out boosts", () => {
  it("raise the attacker's stat that was the fallen foe's highest", async () => {
    const { b, me, foe } = await pair("1", "3", "bloom-test", ["1"]);
    const best = b.highestStat(foe);
    foe.hp = 1;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(foe.fainted).toBe(true);
    expect(me.boosts[best]).toBe(1);
  });
});

describe("field start stage", () => {
  it("a staged field can start partway up", async () => {
    const data = await fixtureData();
    const def = data.terrains.get("bloom-test")!;
    def.startStage = 1;
    try {
      const { b } = await pair("3", "2", "bloom-test");
      expect(b.terrain?.phase).toBe(1);
      def.startStage = 9; // clamped to the last stage
      b.setTerrain("prism-test");
      b.setTerrain("bloom-test", undefined, undefined, true, true);
      expect(b.terrain?.phase).toBe(2);
    } finally { delete def.startStage; }
  });
});

describe("field power rolls", () => {
  const setup = async (ability = "thorn-counter") => {
    const data = await fixtureData();
    const rng = new ScriptedRng([], 0.5);
    const b = battle(data, [mon(data, "3", 50, { moves: ["23"], ability })], [mon(data, "2", 50, { ability: "thorn-counter" })], { startTerrain: "bloom-test" }, rng);
    return { data, b, rng, me: active(b, 0), mv: data.getMove("23") };
  };
  it("roll once per use, add the Attack stage and pick a tier", async () => {
    const { b, rng, me, mv } = await setup();
    rng.push(0); // a 1
    b.rollFieldPower(me, mv, mv.type);
    expect(b.powerRoll?.multiplier).toBe(0.5);
    expect(b.log.slice(-2)).toEqual(["Strike!", "Weak!"]);
    me.boosts.atk = 6;
    rng.push(0.6); // a 10, plus 6
    b.rollFieldPower(me, mv, mv.type);
    expect(b.powerRoll?.multiplier).toBe(3);
  });
  it("roll-up abilities lift low and high rolls before the stage is added", async () => {
    const { b, rng, me, mv } = await setup("steady");
    rng.push(0); // a 1 becomes 14
    b.rollFieldPower(me, mv, mv.type);
    expect(b.powerRoll?.multiplier).toBe(1.5);
    me.boosts.atk = -6;
    rng.push(0.9); // a 14 becomes 15, minus 6
    b.rollFieldPower(me, mv, mv.type);
    expect(b.powerRoll?.multiplier).toBe(1.5);
  });
  it("scales the move's power and is gone once the move is done", async () => {
    const { b, rng, me, mv } = await setup();
    const foe = active(b, 1);
    const plain = b.computeDamage(me, foe, mv, ctx(mv.type, 90)).damage;
    rng.push(0.99);
    me.boosts.atk = 6;
    b.rollFieldPower(me, mv, mv.type);
    me.boosts.atk = 0;
    expect(b.computeDamage(me, foe, mv, ctx(mv.type, 30)).damage).toBe(plain);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.powerRoll).toBeNull();
  });
});

describe("field roles", () => {
  const team = async () => {
    const data = await fixtureData();
    const b = battle(data,
      [mon(data, "1", 50, { ability: "thorn-counter" }), mon(data, "2", 50, { ability: "rain-call" }), mon(data, "3", 50, { ability: "thorn-counter" }), mon(data, "4", 50, { ability: "thorn-counter" })],
      [mon(data, "5", 50, { ability: "thorn-counter" })], { startTerrain: "board-test" });
    return { data, b };
  };
  it("are handed out in list order: slot, lead, ability, then highest stat", async () => {
    const { b } = await team();
    const [lead, second, third, last] = b.sides[0].party;
    expect(b.roleOf(last)?.id).toBe("crown");
    expect(b.roleOf(lead)?.id).toBe("vanguard");
    expect(b.roleOf(second)?.id).toBe("herald");
    const byStat: Record<string, string> = { def: "tower", spd: "tower", atk: "blade", spa: "blade", spe: "rider" };
    expect(b.roleOf(third)?.id).toBe(byStat[b.highestStat(third)]);
    // a lone creature is both last and lead: the earlier role wins
    expect(b.roleOf(b.sides[1].party[0])?.id).toBe("crown");
  });
  it("say their message and give their stats on entry, and add hooks to the ability's", async () => {
    const { b } = await team();
    const foe = b.sides[1].party[0];
    expect(b.log).toContain(`${foe.name} took the crown!`);
    expect(foe.boosts.def).toBe(1);
    const lead = b.sides[0].party[0];
    expect(lead.hooks.sturdy).toBe(true);
    const herald = b.sides[0].party[1];
    expect(b.priorityBonus(herald, b.data.getMove("7"))).toBe(1);
    // the ability's own hooks are still there
    expect(herald.hooks.onSwitchIn).toEqual(b.data.abilities.get("rain-call")!.hooks.onSwitchIn);
  });
  it("can hit harder against a role, and are gone on another field", async () => {
    const data = await fixtureData();
    const def = data.terrains.get("board-test")!;
    const saved = def.roles;
    def.roles = [
      { id: "crown", name: "Crown", single: true, match: [{ lastSlot: true }] },
      { id: "rider", name: "Rider", match: [{ lead: true }], hooks: { damageDealt: [{ multiplier: 3, targetRoles: ["crown"] }] } },
    ];
    try {
      const mk = () => battle(data, [mon(data, "1", 50, { ability: "thorn-counter" }), mon(data, "2", 50, { ability: "thorn-counter" })],
        [mon(data, "3", 50, { ability: "thorn-counter" })], { startTerrain: "board-test" });
      const b = mk();
      const me = active(b, 0), foe = active(b, 1);
      expect(b.roleOf(me)?.id).toBe("rider");
      expect(b.roleOf(foe)?.id).toBe("crown");
      const mv = data.getMove("1");
      const boosted = b.computeDamage(me, foe, mv, ctx("Fire", 60)).damage;
      b.setTerrain("mire-test", undefined, undefined, true);
      expect(b.roleOf(me)).toBeNull();
      b.setTerrain("board-test", undefined, undefined, true);
      def.roles = [def.roles[0]]; // no rider any more
      expect(b.roleOf(me)).toBeNull();
      expect(boosted).toBeGreaterThan(b.computeDamage(me, foe, mv, ctx("Fire", 60)).damage * 2.5);
    } finally { def.roles = saved; }
  });
});
