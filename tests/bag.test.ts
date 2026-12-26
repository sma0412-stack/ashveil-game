import { describe, expect, it } from "vitest";
import { chooseActions } from "../src/battle/ai";
import type { Battle, BattleCreature } from "../src/battle/battle";
import type { Action, SlotRef } from "../src/battle/types";
import { medicineFails, treat } from "../src/core/bag";
import { gainExp, expForLevel } from "../src/core/creature";
import { ScriptedRng } from "../src/core/rng";
import type { ItemDef, TrainerDef } from "../src/core/types";
import { GameState } from "../src/overworld/gameState";
import { at, lab, order, turn, use, type LabParts } from "./lab";

const NOTHING = "It won't have any effect.";
const give = (itemId: string, partyIndex = 0, slot = 0, moveIndex?: number): Action => ({ kind: "item", slot, itemId, partyIndex, moveIndex });
const orb = (itemId: string, slot = 0, target?: SlotRef): Action => ({ kind: "capture", slot, itemId, target });
const rng = (rest: number, rolls: number[] = []) => ({ rng: new ScriptedRng(rolls, rest) });
const mine = (b: Battle, slot = 0) => b.sides[0].active[slot]!, foe = (b: Battle, slot = 0) => b.sides[1].active[slot]!;
const BAG: Record<string, Partial<ItemDef>> = {
  sip: { heal: { hp: 20 } }, gulp: { heal: { hp: 200 } }, tonic: { heal: { percent: 1, cureStatus: true, cureVolatiles: ["dizzy"] } },
  salve: { heal: { cureStatus: ["brn"] } }, panacea: { heal: { cureStatus: true, cureVolatiles: ["dizzy"] } }, chime: { heal: { cureVolatiles: ["dizzy"] }, sound: true, reusable: true },
  drop: { heal: { pp: 10 } }, flask: { heal: { pp: "all", everyMove: true } }, ash: { heal: { revive: true, percent: 0.5 } },
  "atk-pep": { inBattle: { stats: { atk: 2 } } }, "big-pep": { inBattle: { stats: { atk: 6 } } }, sharpener: { inBattle: { volatile: "keen" } }, veil: { inBattle: { sideCondition: "haze" } },
  doll: { inBattle: { escape: true } }, horn: { inBattle: { wakesAll: true }, sound: true, reusable: true }, scent: { inBattle: { calms: true } },
};
const bagLab = (parts: LabParts = {}) => lab({
  ...parts, bag: { ...BAG, ...parts.bag },
  volatiles: { dizzy: { startMessage: "{name} is dizzy!", endMessage: "{name} is steady again!" }, keen: { startMessage: "{name} is keen!", critStage: 2 }, bar: { suppressesItem: true, name: "Bar" }, ...parts.volatiles },
  sides: { haze: { name: "Haze", defaultTurns: 5, startMessage: "A haze protects {name}'s team!" }, ...parts.sides },
});

describe("medicine in battle", () => {
  it("gives HP back up to the maximum, and isn't used up by a creature that needs none", async () => {
    const l = await bagLab(), b = l.singles([l.one("1", ["idle"]), l.one("3", ["idle"])], [l.one("2", ["idle"])]);
    mine(b).hp = 30;
    expect(turn(b, [give("sip")], [use(0)])).toEqual(expect.arrayContaining(["You used a sip!", "Emberkit's HP was restored."]));
    expect(mine(b).hp).toBe(50);
    turn(b, [give("gulp")], [use(0)]);
    expect(mine(b).hp).toBe(mine(b).maxHp);
    expect(b.unused).toEqual([]);
    expect(turn(b, [give("sip")], [use(0)])).toContain(NOTHING);
    expect(b.unused).toEqual(["sip"]);
    expect(b.itemFails(mine(b), "sip", 1)).toBe(NOTHING);
  });
  it("cures the statuses it is for, and what only battles do to a creature", async () => {
    const l = await bagLab(), b = l.singles([l.one("1", ["idle"]), l.one("3", ["idle"])], [l.one("2", ["idle"])]);
    const c = mine(b), bench = b.sides[0].party[1];
    c.status = "par"; bench.status = "brn";
    expect(b.itemFails(c, "salve", 0)).toBe(NOTHING);
    b.useItem(c, "salve", 1);
    expect(bench.status).toBeNull();
    b.addVolatile(c, c, "dizzy");
    b.useItem(c, "panacea", 0);
    expect([c.status, c.volatiles.has("dizzy")]).toEqual([null, false]);
    expect(b.log.at(-1)).toBe("Emberkit is steady again!");
    b.addVolatile(c, c, "dizzy");
    expect(b.itemFails(c, "tonic", 0)).toBeNull(); // full HP and no status, but dizzy
  });
  it("gives PP back to the move that was picked, or to all of them, and to its own moves under a copy", async () => {
    const l = await bagLab(), b = l.singles([l.one("1", ["idle", "hit", "beam"])], [l.one("2", ["idle"])]), c = mine(b);
    c.ref.moves.forEach((m) => (m.pp = 0));
    expect(b.itemFails(c, "drop", 0)).toBe(NOTHING); // no move picked
    b.useItem(c, "drop", 0, 1);
    expect(c.ref.moves.map((m) => m.pp)).toEqual([0, 10, 0]);
    expect(b.itemFails(c, "drop", 0, 1)).toBe(NOTHING);
    b.useItem(c, "flask", 0);
    expect(c.ref.moves.map((m) => m.pp)).toEqual([10, 10, 10]);
    c.savedMoves = [{ id: "idle", pp: 3, maxPp: 10 }];
    c.ref.moves = [{ id: "hit", pp: 1, maxPp: 5 }];
    b.useItem(c, "flask", 0);
    expect([c.savedMoves[0].pp, c.ref.moves[0].pp]).toEqual([10, 1]);
  });
  it("brings a fallen creature back, straight onto the field if it still has its place there, too late to act", async () => {
    const l = await bagLab({ abilities: { greet: { onSwitchIn: { selfStats: { spe: 1 } } } } });
    const b = l.doubles([l.one("5", ["idle"]), l.one("3", ["hit"], { ability: "greet" })], [l.one("2", ["idle"]), l.one("2", ["idle"])]);
    const c = mine(b, 1);
    expect(b.itemFails(mine(b), "ash", 1)).toBe(NOTHING);
    c.hp = 0; c.status = "brn"; c.boosts.def = 2;
    const log = turn(b, [give("ash", 1)], [use(0), use(0, 1)]);
    expect(log).toContain("Sproutle was revived!");
    expect([c.hp, c.status, c.boosts.def, c.boosts.spe]).toEqual([Math.floor(c.maxHp / 2), null, 0, 1]);
    expect(log.some((x) => /Sproutle used/.test(x))).toBe(false);
  });
  it("is no use to a creature that can't use items, nor a tune to one that hears nothing", async () => {
    const l = await bagLab({ abilities: { deaf: { onImmunity: { flags: ["sound"] } } } }), b = l.singles([l.one("1", ["idle"], { ability: "deaf" })], [l.one("2", ["idle"])]), c = mine(b);
    c.hp = 5;
    b.addVolatile(c, c, "dizzy");
    expect(b.itemFails(c, "chime", 0)).toBe(NOTHING);
    expect(b.itemFails(c, "panacea", 0)).toBeNull();
    b.addVolatile(c, c, "bar");
    expect(b.itemFails(c, "sip", 0)).toBe("Bar keeps items from working on Emberkit!");
  });
  it("changes how fond the creature is of its trainer, less the fonder it is", async () => {
    const l = await bagLab({ bag: { bitter: { heal: { hp: 20 }, friendship: [-5, -5, -10] }, sweet: { heal: { hp: 20 }, friendship: [5, 3, 2] } } });
    const c = l.one("1", ["idle"]), b = l.singles([c], [l.one("2", ["idle"])]);
    const after = (item: string, from: number) => { c.friendship = from; c.hp = 5; b.useItem(mine(b), item, 0); return c.friendship; };
    expect([after("sweet", 70), after("sweet", 150), after("sweet", 254), after("bitter", 70), after("bitter", 230), after("bitter", 3)]).toEqual([75, 153, 255, 65, 220, 0]);
  });
});

describe("battle items", () => {
  it("raise stats as a move would, abilities included, unless there is nothing left to raise", async () => {
    const l = await bagLab({ abilities: { contrary: { statChangeMultiplier: -1 } } });
    const b = l.singles([l.one("1", ["idle"]), l.one("3", ["idle"])], [l.one("2", ["idle"])]), c = mine(b);
    b.useItem(c, "atk-pep", 0);
    expect([c.boosts.atk, b.log.at(-1)]).toEqual([2, "Emberkit's Attack rose sharply!"]);
    b.useItem(c, "big-pep", 0);
    expect(c.boosts.atk).toBe(6);
    expect(b.itemFails(c, "atk-pep", 0)).toBe(NOTHING);
    expect(b.itemFails(c, "atk-pep", 1)).toBe(NOTHING); // not in battle
    const odd = l.singles([l.one("1", ["idle"], { ability: "contrary" })], [l.one("2", ["idle"])]);
    odd.useItem(mine(odd), "atk-pep", 0);
    expect(mine(odd).boosts.atk).toBe(-2);
    mine(odd).boosts.atk = -6;
    expect(odd.itemFails(mine(odd), "atk-pep", 0)).toBe(NOTHING);
  });
  it("put a condition on the creature or its side once", async () => {
    const l = await bagLab(), b = l.singles([l.one("1", ["idle"])], [l.one("2", ["idle"])]), c = mine(b);
    b.useItem(c, "sharpener", 0);
    b.useItem(c, "veil", 0);
    expect([c.volatiles.has("keen"), b.sides[0].conditions.get("haze"), b.log.at(-1)]).toEqual([true, 5, "A haze protects Emberkit's team!"]);
    expect([b.itemFails(c, "sharpener", 0), b.itemFails(c, "veil", 0)]).toEqual([NOTHING, NOTHING]);
  });
  it("a doll gets away from any wild creature, and from nobody else", async () => {
    const l = await bagLab({ volatiles: { held: { trapsHolder: true } } });
    const b = l.singles([l.one("1", ["idle"])], [l.one("2", ["idle"])], { wild: true });
    b.addVolatile(foe(b), mine(b), "held");
    turn(b, [give("doll")], [use(0)]);
    expect([b.fled, b.ended]).toEqual([true, true]);
    const t = l.singles([l.one("1", ["idle"])], [l.one("2", ["idle"])]);
    expect(t.itemFails(mine(t), "doll", 0)).toBe("There's no running from a trainer battle!");
  });
  it("a horn wakes everyone on the field", async () => {
    const l = await bagLab(), b = l.singles([l.one("1", ["idle"])], [l.one("2", ["idle"])]);
    expect(b.itemFails(mine(b), "horn", 0)).toBe(NOTHING);
    for (const c of [mine(b), foe(b)]) { c.status = "slp"; c.sleepTurns = 3; }
    b.useItem(mine(b), "horn", 0);
    expect([mine(b).status, foe(b).status]).toEqual([null, null]);
  });
  it("nothing but a scent reaches a creature in Hyper Mode", async () => {
    const l = await bagLab({ volatiles: { frenzy: { startMessage: "", endMessage: "", hyper: { chance: 0, critStage: 1, costsOneIn: 24, costMessage: "", obeys: 0, passes: 0, passMessage: "", stayMessage: "", callMessage: "" } } } });
    l.data.typechart.shadow = { type: "Gloom", times: 2, resisted: 0.5, resistedBy: [], mode: "frenzy" };
    const b = l.singles([Object.assign(l.one("1", ["idle"]), { shadow: true, hyper: true })], [l.one("2", ["idle"])]), c = mine(b);
    c.hp = 5;
    expect(b.hyperOf(c)).toBeTruthy();
    expect(b.itemFails(c, "gulp", 0)).toBe(NOTHING);
    b.useItem(c, "scent", 0);
    expect([!!b.hyperOf(c), !!c.ref.hyper, b.itemFails(c, "gulp", 0), b.itemFails(c, "scent", 0)]).toEqual([false, false, null, NOTHING]);
  });
  it("are used after switches and before moves, and come back if the battle is over first", async () => {
    const l = await bagLab(), b = l.doubles([l.one("4", ["idle"]), l.one("1", ["idle"]), l.one("3", ["idle"])], [l.one("2", ["quick"]), l.one("2", ["idle"])]);
    mine(b).hp = 20;
    const log = turn(b, [give("sip"), { kind: "switch", slot: 1, partyIndex: 2 }], [use(0, 0, at(0, 0)), use(0, 1)]);
    const [out, item, hit] = order(log, "Sproutle", "You used a sip!", "used quick!");
    expect(out < item && item < hit && out >= 0).toBe(true);
    const run = l.doubles([l.one("5", ["idle"]), l.one("1", ["idle"])], [l.one("2", ["idle"]), l.one("2", ["idle"])], { wild: true });
    mine(run).hp = 5;
    turn(run, [give("doll", 1, 1), give("sip")], [use(0), use(0, 1)]);
    expect([run.fled, mine(run).hp, run.unused]).toEqual([true, 5, ["sip"]]);
  });
});

/** An orb thrown by a level 50 Emberkit at one of the fixture's creatures. */
async function hunt(ball: NonNullable<ItemDef["capture"]>, o: { wild?: string; level?: number; prep?: (b: Battle, t: BattleCreature) => void; options?: Parameters<Awaited<ReturnType<typeof lab>>["singles"]>[2]; parts?: LabParts } = {}) {
  const l = await bagLab({ ...o.parts, bag: { orb: { name: "Orb", capture: ball }, ...o.parts?.bag } });
  const wild = l.data.species.get(o.wild ?? "2")!;
  const b = l.singles([l.one("1", ["idle"])], [l.one(wild.id, ["idle"], { level: o.level ?? 50 })], { wild: true, ...o.options });
  o.prep?.(b, foe(b));
  return { l, b, t: foe(b), value: b.captureValue(mine(b), "orb", foe(b)) };
}
describe("how easily a creature is caught", () => {
  it("goes by its catch rate, its HP and its status", async () => {
    expect((await hunt({ rate: 1 })).value).toBe(15); // 45 at full HP: a third
    expect((await hunt({ rate: 2 })).value).toBe(30);
    expect((await hunt({ rate: 1 }, { prep: (_, t) => (t.hp = 1) })).value).toBe(44);
    expect((await hunt({ rate: 1 }, { prep: (_, t) => (t.status = "slp") })).value).toBe(37); // 2.5x
    expect((await hunt({ rate: 1 }, { prep: (_, t) => (t.status = "par") })).value).toBe(22); // 1.5x
    expect((await hunt({ rate: 1, sure: true })).value).toBe(255);
    const { b } = await hunt({ rate: 1 });
    // (65536 / (255/15)^(3/16)) a shake, and four of them
    expect(b.captureOdds(15).shake).toBe(Math.floor(65536 / Math.pow(17, 0.1875)));
    expect(b.captureChance(mine(b), "orb", foe(b))).toBeCloseTo(Math.pow(Math.pow(1 / 17, 0.1875), 4), 4);
  });
  it("depends on what the orb is made for", async () => {
    const times = async (when: NonNullable<ItemDef["capture"]>["when"], o: Parameters<typeof hunt>[1] = {}) => (await hunt({ rate: 1, when }, o)).value / 15;
    expect(await times([{ types: ["Water"], times: 3 }])).toBe(3);
    expect(await times([{ types: ["Fire"], times: 3 }])).toBe(1);
    expect(await times([{ species: ["2"], times: 5 }], { wild: "2" })).toBe(5);
    expect(await times([{ status: ["slp"], times: 4 }])).toBe(1);
    expect(await times([{ untilTurn: 1, times: 5 }], { prep: (b) => (b.turn = 1) })).toBe(5);
    expect(await times([{ untilTurn: 1, times: 5 }], { prep: (b) => (b.turn = 2) })).toBe(1);
    expect(await times([{ perTurn: 0.3, max: 4 }], { prep: (b) => (b.turn = 11) })).toBe(4);
    expect(await times([{ perTurn: 1, max: 4 }], { prep: (b) => (b.turn = 3) })).toBe(3);
    expect(await times([{ maxLevel: 30, perLevelBelow: 41 }], { level: 21 })).toBe(2);
    expect(await times([{ maxLevel: 30, perLevelBelow: 41 }], { level: 31 })).toBe(1);
    const levels = [{ levelRatio: 4, times: 8 }, { levelRatio: 2, times: 4 }, { levelRatio: 1, times: 2 }];
    for (const [level, n] of [[12, 8], [25, 4], [49, 2], [50, 1]]) expect(await times(levels, { level })).toBe(n);
    expect(await times([{ baseSpeed: 60, times: 4 }])).toBe(4);
    expect(await times([{ baseSpeed: 61, times: 4 }])).toBe(1);
    expect(await times([{ owned: true, times: 3 }], { options: { caught: ["2"] } })).toBe(3);
    expect(await times([{ owned: true, times: 3 }], { options: { caught: ["3"] } })).toBe(1);
    expect(await times([{ place: "dark", times: 3 }], { options: { places: ["dark"] } })).toBe(3);
    expect(await times([{ place: "dark", times: 3 }])).toBe(1);
    // the same species and the other gender
    const mate = [{ mate: true, times: 8 }];
    expect(await times(mate, { wild: "1", prep: (_, t) => (t.ref.gender = "F") })).toBe(8);
    expect(await times(mate, { wild: "1" })).toBe(1);
    expect(await times(mate, { prep: (_, t) => (t.ref.gender = "F") })).toBe(1);
  });
  it("counts the field that is up as a place", async () => {
    const { b, l } = await hunt({ rate: 1, when: [{ place: "water", times: 3 }] });
    l.data.terrains.set("pool", { id: "pool", name: "Pool", defaultTurns: 5, places: ["water"] } as never);
    b.setTerrain("pool", 5, undefined, true, true);
    expect(b.captureValue(mine(b), "orb", foe(b))).toBe(45);
  });
  it("goes by the whole family for the items it evolves with, and by weight", async () => {
    const l = await bagLab({ bag: { orb: { capture: { rate: 1, when: [{ evolvesWith: "sip", times: 4 }] } }, heavy: { capture: { rate: 1, byWeight: [{ from: 300, add: 30 }, { from: 100, add: 0 }, { from: 0, add: -20 }], cap: 255 } } } });
    Object.assign(l.data.getSpecies("2"), { evolutions: [{ to: "3", method: "level", level: 60 }], weightKg: 5 });
    Object.assign(l.data.getSpecies("3"), { evolutions: [{ to: "4", method: "item", item: "sip" }], weightKg: 400 });
    l.data.getSpecies("5").weightKg = 100;
    const value = (item: string, wild: string) => { const b = l.singles([l.one("1", ["idle"])], [l.one(wild, ["idle"])], { wild: true }); return b.captureValue(mine(b), item, foe(b)); };
    expect(["2", "3", "4", "5"].map((id) => value("orb", id))).toEqual([60, 60, 60, 15]);
    expect(["2", "3", "5"].map((id) => value("heavy", id))).toEqual([8, 25, 15]); // 45 - 20, 45 + 30, 45: a third of each
  });
  it("is a tenth with every orb but its own for some creatures", async () => {
    const own = async (id: string) => (await hunt({ rate: 1 }, { prep: (b, t) => { b.data.getSpecies(t.ref.speciesId).caughtWith = id; } })).value;
    expect([await own("orb"), await own("other")]).toEqual([15, 1]);
  });
});

describe("throwing an orb", () => {
  const LINES = ["Oh no! It broke free!", "Aw! It looked caught for a moment!", "Argh! It was nearly caught!", "So close! It only just got out!"];
  it("shakes up to four times, and says how close it was", async () => {
    for (let n = 0; n < 4; n++) {
      const { b } = await hunt({ rate: 1 }, { options: rng(0.999, []) });
      b.rng = new ScriptedRng([...Array.from({ length: n }, () => 0), 0.999], 0.999);
      const seen: unknown[] = [];
      b.observer = () => { if (b.thrown) seen.push(b.thrown.shakes); };
      b.tryCapture(mine(b), "orb");
      expect(b.log.slice(-2)).toEqual(["You threw an Orb!", LINES[n]]);
      expect([seen[0], b.thrown, b.caught, b.ended]).toEqual([n, null, [], false]);
    }
  });
  it("catches it: the battle is won, the party learns from it, and it comes along as it is", async () => {
    const { b, t, l } = await hunt({ rate: 1 }, { prep: (_, x) => { x.hp = 7; x.status = "par"; } });
    b.rng = new ScriptedRng([], 0);
    const exp = mine(b).ref.exp;
    turn(b, [orb("orb")], [use(0)]);
    expect(b.log).toContain("Caught! Rillfin joined you.");
    expect([b.caught, b.winner, b.ended, t.isActive]).toEqual([[t.ref], 0, true, false]);
    expect([t.ref.hp, t.ref.status, t.ref.ball]).toEqual([7, "par", "orb"]);
    expect(mine(b).ref.exp).toBeGreaterThan(exp);
    expect(mine(b).ref.evs.spd).toBe(l.data.getSpecies("2").evYield!.spd);
  });
  it("some orbs heal what they catch, make it fond of its trainer, or turn it shiny", async () => {
    const { b, t } = await hunt({ rate: 1, sure: true, heals: true, friendship: 150, shiny: true }, { prep: (_, x) => { x.hp = 7; x.status = "par"; x.ref.moves[0].pp = 1; } });
    b.tryCapture(mine(b), "orb");
    expect([t.ref.hp, t.ref.status, t.ref.moves[0].pp, t.ref.friendship, t.ref.shiny]).toEqual([t.maxHp, null, 10, 150, true]);
  });
  it("now and then a single shake decides, more often the more species were caught", async () => {
    const many = Array.from({ length: 700 }, (_, i) => `x${i}`);
    const { b } = await hunt({ rate: 1 }, { options: { caught: many } });
    expect(b.captureOdds(15).critical).toBe(6); // 15 x 5 / 12
    b.opts.criticalCapture = 2;
    expect(b.captureOdds(15).critical).toBe(12);
    b.opts.caught = many.slice(0, 30);
    expect(b.captureOdds(15).critical).toBe(0);
    b.opts.caught = many;
    b.rng = new ScriptedRng([0, 0], 0.999); // critical, and the one shake holds
    b.tryCapture(mine(b), "orb");
    expect(b.log).toContain("It's a critical capture!");
    expect(b.caught.length).toBe(1);
  });
  it("can't be aimed at two wild creatures at once, nor at one out of sight", async () => {
    const l = await bagLab({ moves: { soar: { power: 90, charge: { message: "{name} went up high!", invulnerable: "air" } } } });
    const two = l.doubles([l.one("1", ["idle"])], [l.one("2", ["idle"]), l.one("2", ["idle"])], { wild: true });
    turn(two, [orb("keen-orb")], [use(0), use(0, 1)]);
    expect([two.log.includes("You can't take aim while there are two of them!"), two.unused]).toEqual([true, ["keen-orb"]]);
    foe(two, 1).hp = 0;
    expect(two.itemFails(mine(two), "keen-orb", -1)).toBeNull();
    const up = l.singles([l.one("4", ["idle"])], [l.one("2", ["soar"])], { wild: true });
    turn(up, [use(0)], [use(0)]);
    turn(up, [orb("keen-orb")], [use(0)]);
    expect([up.log.includes("You can't take aim at something out of sight!"), up.unused]).toEqual([true, ["keen-orb"]]);
  });
  it("is all the side does that turn, but for a creature in the middle of something", async () => {
    const l = await bagLab({ moves: { rampage: { power: 10, rampage: { turns: [2, 3] } as never } } });
    const b = l.doubles([l.one("5", ["hit"]), l.one("1", ["idle"])], [l.one("2", ["idle"])], { wild: true, ...rng(0.999) });
    mine(b, 1).hp = 5;
    const log = turn(b, [use(0), orb("keen-orb", 1)], [use(0)]);
    expect([log.some((x) => /Galewing used/.test(x)), log.includes("You threw a Keen Orb!")]).toEqual([false, true]);
    turn(b, [give("sip", 1), orb("keen-orb", 1)], [use(0)]);
    expect([mine(b, 1).hp, b.unused]).toEqual([5, ["sip"]]);
  });
});

describe("trainers' creatures", () => {
  it("can't be caught, unless they are Shadow creatures and one has the means", async () => {
    const l = await bagLab({ bag: { sureball: { capture: { rate: 1, sure: true } } } });
    const team = () => [Object.assign(l.one("2", ["idle"]), { shadow: true }), l.one("3", ["idle"])];
    const no = l.singles([l.one("1", ["idle"])], team());
    turn(no, [orb("sureball")], [use(0)]);
    expect([no.log.includes("You can't capture another trainer's creature!"), no.unused, no.caught]).toEqual([true, ["sureball"], []]);
    const b = l.singles([l.one("1", ["idle"])], team(), { snags: true });
    const [first, second] = b.sides[1].party;
    turn(b, [orb("sureball")], [use(0)]);
    // the battle goes on with the next one
    expect([b.caught, b.ended, foe(b) === second, first.able, first.hp > 0]).toEqual([[first.ref], false, true, false, true]);
    expect(b.itemFails(mine(b), "sureball", -1)).toBe("You can't capture another trainer's creature!");
    expect(b.benchFor(1)).toEqual([]);
    second.ref.shadow = true;
    turn(b, [orb("sureball")], [use(0)]);
    expect([b.caught.length, b.winner, b.ended]).toEqual([2, 0, true]);
  });
  it("one at a time in a double battle, whichever is aimed at", async () => {
    const l = await bagLab({ bag: { sureball: { capture: { rate: 1, sure: true } } } });
    const b = l.doubles([l.one("1", ["idle"]), l.one("1", ["idle"])], [l.one("2", ["idle"]), Object.assign(l.one("3", ["idle"]), { shadow: true })], { snags: true });
    expect(b.itemFails(mine(b), "sureball", -1, undefined, at(1, 0))).toBe("You can't capture another trainer's creature!");
    turn(b, [orb("sureball", 0, at(1, 1))], [use(0), use(0, 1)]);
    expect([b.caught.map((c) => c.speciesId), b.sides[1].active[1], b.ended]).toEqual([["3"], null, false]);
  });
});

describe("a trainer with items", () => {
  const trainer = (items: string[]): Partial<TrainerDef> => ({ id: "t", name: "Tam", aiTier: 1, format: "singles", party: [], items });
  async function match(items: string[], prep: (b: Battle, c: BattleCreature) => void, roll = 0.999, moves = ["hit"], parts: LabParts = {}) {
    const l = await bagLab(parts), b = l.singles([l.one("1", ["idle"])], [l.one("2", moves), l.one("3", ["idle"])], { foeTrainer: trainer(items) as TrainerDef, ...rng(roll) });
    prep(b, foe(b));
    return { b, act: chooseActions(b, 1, 1)[0] };
  }
  const item = (itemId: string, partyIndex = 0) => ({ kind: "item", slot: 0, itemId, partyIndex });
  it("heals at a quarter of the HP, sometimes at half, with the smallest thing that does the job", async () => {
    const low = (share: number) => (_: Battle, c: BattleCreature) => { c.hp = Math.floor(c.maxHp * share); };
    expect((await match(["gulp", "sip"], low(0.25))).act).toEqual(item("gulp"));
    expect((await match(["sip"], low(0.25))).act).toEqual(item("sip")); // better than nothing
    expect((await match(["gulp"], low(0.5))).act.kind).toBe("move");
    expect((await match(["gulp"], low(0.5), 0)).act).toEqual(item("gulp"));
    expect((await match(["gulp"], low(0.6), 0)).act.kind).toBe("move");
    // one that also cures is for when both are needed
    expect((await match(["tonic", "gulp"], low(0.2))).act).toEqual(item("gulp"));
    expect((await match(["tonic", "gulp"], (b, c) => { low(0.2)(b, c); c.status = "par"; })).act).toEqual(item("tonic"));
  });
  it("wakes its creature up, unless that is about to happen, and cures the rest now and then", async () => {
    const ill = (status: "slp" | "brn", turns = 0) => (_: Battle, c: BattleCreature) => { c.status = status; c.sleepTurns = turns; };
    expect((await match(["panacea"], ill("slp", 3))).act).toEqual(item("panacea"));
    expect((await match(["panacea"], ill("slp", 1), 0)).act.kind).toBe("move");
    expect((await match(["panacea"], ill("brn"))).act.kind).toBe("move");
    expect((await match(["panacea", "salve"], ill("brn"), 0)).act).toEqual(item("salve")); // the cure for just this
    // a creature that is better off burned is left burned
    const spite: LabParts = { abilities: { none: { statMultipliers: [{ statused: true, stats: { atk: 1.5 } }] } as never } };
    expect((await match(["salve"], ill("brn"), 0, ["hit"], spite)).act.kind).toBe("move");
  });
  it("boosts what its creature uses, and revives when nobody else is left", async () => {
    expect((await match(["atk-pep"], () => {}, 0)).act).toEqual(item("atk-pep"));
    expect((await match(["atk-pep"], () => {}, 0, ["beam"])).act.kind).toBe("move"); // only special moves
    expect((await match(["atk-pep"], () => {})).act.kind).toBe("move");
    expect((await match(["ash"], (b) => { b.sides[1].party[1].hp = 0; })).act).toEqual(item("ash", 1));
  });
  it("uses each thing once", async () => {
    const { b } = await match(["gulp"], (_, c) => { c.hp = 10; });
    expect(turn(b, [use(0)], chooseActions(b, 1, 1))).toContain("Tam used a gulp!");
    expect([foe(b).hp, b.sides[1].teams[0].items, b.unused]).toEqual([foe(b).maxHp, [], []]);
    foe(b).hp = 10;
    expect(chooseActions(b, 1, 1)[0].kind).toBe("move");
  });
});

describe("outside battle", () => {
  it("medicine works the same, and does nothing where it is no use", async () => {
    const l = await bagLab(), c = l.one("1", ["idle", "hit"]);
    expect(treat(l.data, "sip", c, "Ember")).toBeNull();
    c.hp = 10; c.status = "brn"; c.moves[1].pp = 0;
    expect(treat(l.data, "sip", c, "Ember")).toEqual(["Ember's HP was restored."]);
    expect(treat(l.data, "tonic", c, "Ember")).toEqual(["Ember's HP was restored.", "Ember was cured of its status!"]);
    expect(treat(l.data, "drop", c, "Ember", 0)).toBeNull();
    expect(treat(l.data, "drop", c, "Ember", 1)).toEqual(["Ember's PP was restored."]);
    expect(treat(l.data, "chime", c, "Ember")).toBeNull(); // nobody is dizzy outside battle
    c.hp = 0;
    expect(medicineFails(l.data.getItem("gulp"), c, { maxHp: 100, moves: c.moves, conditions: [] })).toBe(NOTHING);
    expect(treat(l.data, "ash", c, "Ember")).toEqual(["Ember was revived!"]);
    Object.assign(c, { shadow: true, hyper: true, hp: 10 });
    expect(treat(l.data, "gulp", c, "Ember")).toBeNull();
    expect(treat(l.data, "scent", c, "Ember")).toEqual(["Ember calmed down."]);
    expect(treat(l.data, "scent", c, "Ember")).toBeNull();
  });
  it("a comfortable orb makes its creature fonder with every gain", async () => {
    const l = await bagLab({ bag: { cosy: { capture: { rate: 1, friendlier: 1 } } } });
    const grown = (ball?: string) => { const c = Object.assign(l.one("1", ["idle"]), { ball, friendship: 100 }); gainExp(l.data, c, expForLevel(51) - c.exp, 100); return c.friendship; };
    expect([grown(), grown("cosy")]).toEqual([105, 106]);
  });
  it("the game remembers what was caught and what the key items allow", async () => {
    const l = await bagLab(), s = GameState.fresh(l.data);
    l.data.items.set("snagger", { id: "snagger", name: "Snagger", category: "key", snags: true } as never);
    l.data.items.set("charm", { id: "charm", name: "Charm", category: "key", criticalCapture: 2 } as never);
    s.addCreature(l.one("2", ["idle"]));
    s.d.box.push(l.one("3-warden-boss", ["idle"])); // an older save, which didn't keep a list
    s.d.party[0].speciesId = "4";
    expect(s.caughtDex(l.data)).toEqual(["2", "4", "3"]);
    expect(s.battleRules(l.data)).toMatchObject({ snags: false, criticalCapture: 1, caught: ["2", "4", "3"] });
    s.addItem("snagger"); s.addItem("charm");
    expect(s.battleRules(l.data)).toMatchObject({ snags: true, criticalCapture: 2 });
  });
});
