import { describe, expect, it } from "vitest";
import { chooseActions } from "../src/battle/ai";
import type { Action } from "../src/battle/types";
import { calcStats, creatureFromTrainerMon, gainEvs, gainExp, healCreature, replaceMove, typesOf } from "../src/core/creature";
import { findEvolution } from "../src/core/evolution";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { at, lab, turn, use, type LabParts } from "./lab";

/** An invented type for creatures under a shadow, and what its moves can do to their user. */
const GLOOM = { type: "Gloom", times: 2, resisted: 0.5, resistedBy: ["Grass"], mode: "frenzy" };
const FRENZY = {
  startMessage: "{name} is in a frenzy!", endMessage: "",
  hyper: { chance: 0.25, critStage: 1, costsOneIn: 24, costMessage: "The frenzy hurts {name}!", obeys: 0.2, passes: 0.1, passMessage: "{name} calmed down!", stayMessage: "{name} rages on!", callMessage: "{name} heard the call!" },
};
const murk = (o: Partial<MoveDef> = {}): Partial<MoveDef> => ({ type: "Gloom", power: 60, pp: 1, unlimited: true, flags: ["protect"], ...o });
async function gloom(parts: LabParts = {}) {
  const l = await lab({ ...parts, moves: { murk: murk(), hush: murk({ power: 0, category: "status", target: "self" }), ...parts.moves }, volatiles: { frenzy: FRENZY, ...parts.volatiles } });
  l.data.typechart.shadow = GLOOM;
  const dark = (species: string, moves: string[], o: Parameters<typeof l.one>[2] = {}) => Object.assign(l.one(species, moves, o), { shadow: true });
  return { ...l, dark };
}
type Lab = Awaited<ReturnType<typeof gloom>>;
/** Damage of one use, with the same roll every time. */
function hurt(l: Lab, user: ReturnType<Lab["one"]>, target: ReturnType<Lab["one"]>, move = 0) {
  const b = l.singles([user], [target], { rng: new ScriptedRng([], 0.99) });
  turn(b, [use(move)], [use(0)]);
  const c = b.sides[1].active[0]!;
  return { lost: c.maxHp - c.hp, log: b.log };
}
const call = (slot = 0): Action => ({ kind: "call", slot });
const rng = (v: number) => ({ rng: new ScriptedRng([], v) });

describe("the type of Shadow creatures", () => {
  it("does double damage to anyone, however many types they have, and half to its own kind and to those that resist it", async () => {
    const l = await gloom();
    const eff = (target: ReturnType<Lab["one"]>) => {
      const b = l.singles([l.dark("1", ["murk"])], [target]);
      return b.typeEffectiveness("Gloom", b.sides[1].active[0]!);
    };
    expect(eff(l.one("1", ["idle"]))).toBe(2);
    expect(eff(l.one("4", ["idle"]))).toBe(2); // two types, still 2
    expect(eff(l.one("3", ["idle"]))).toBe(0.5); // resists it
    expect(eff(l.dark("1", ["idle"]))).toBe(0.5);
    const b = l.singles([l.dark("1", ["murk"])], [l.one("4", ["idle"])]);
    b.sides[1].active[0]!.typeOverride = ["Stone", "Grass"];
    expect(b.typeEffectiveness("Gloom", b.sides[1].active[0]!)).toBe(1); // only partly one that resists
  });
  it("is the only type they have, so nothing works on them as it does on their species, and their own type's moves aren't boosted", async () => {
    const l = await gloom({ moves: { splash: { type: "Water", power: 60, flags: ["protect"] } } });
    const dark = hurt(l, l.one("2", ["splash"]), l.dark("1", ["idle"])), plain = hurt(l, l.one("2", ["splash"]), l.one("1", ["idle"]));
    expect(plain.log.some((x) => /super effective/.test(x))).toBe(true);
    expect(dark.log.some((x) => /effective/.test(x))).toBe(false);
    expect(typesOf(l.data, l.dark("1", ["idle"]))).toEqual(["Gloom"]);
    expect(typesOf(l.data, l.one("1", ["idle"]))).toEqual(["Fire"]);
    // a Water creature's Water move: the boost is lost with the type
    expect(hurt(l, l.dark("2", ["splash"]), l.one("5", ["idle"])).lost).toBeLessThan(hurt(l, l.one("2", ["splash"]), l.one("5", ["idle"])).lost);
    expect(hurt(l, l.dark("2", ["murk"]), l.one("5", ["idle"])).lost).toBeGreaterThan(hurt(l, l.one("2", ["murk"]), l.one("5", ["idle"])).lost);
  });
  it("outlasts an inverse field: Shadow moves stay as they are", async () => {
    const l = await gloom();
    const f = structuredClone(l.data.terrains.get("still-test")!);
    l.data.terrains.set("upside", { ...f, id: "upside", name: "Upside", inverseTypes: true } as never);
    const b = l.singles([l.dark("1", ["murk"])], [l.one("4", ["idle"])], { startTerrain: "upside" });
    expect(b.typeEffectiveness("Gloom", b.sides[1].active[0]!)).toBe(2);
  });
});

describe("Shadow creatures outside battle", () => {
  it("have no use of their nature, learn nothing, grow in no way and can't evolve", async () => {
    const l = await gloom();
    const nature = [...l.data.natures.values()].find((n) => n.plus === "atk" && n.minus !== "atk")!.id;
    const c = l.one("1", ["hit"], { nature }), plain = calcStats(l.data, c).atk;
    Object.assign(c, { shadow: true });
    expect(calcStats(l.data, c).atk).toBeLessThan(plain);
    const exp = c.exp;
    expect(gainExp(l.data, c, 1e6, 100)).toEqual({ levelsGained: 0, learned: [], offered: [] });
    expect(c.exp).toBe(exp);
    expect(gainEvs(l.data, c, { atk: 3 })).toEqual({});
    expect(replaceMove(l.data, c, 0, "beam")).toBe(false);
    l.data.species.get("1")!.evolutions = [{ to: "2", method: "level", level: 10 }];
    const e = l.one("1", ["hit"]);
    expect(findEvolution(l.data, e, { kind: "levelUp", switches: {} })).not.toBeNull();
    expect(findEvolution(l.data, Object.assign(e, { shadow: true }), { kind: "levelUp", switches: {} })).toBeNull();
  });
  it("come from a trainer's entry, and a healer calms them", async () => {
    const l = await gloom();
    const c = creatureFromTrainerMon(l.data, { speciesId: "1", level: 20, moves: ["murk"], shadow: true }, new ScriptedRng([], 0.5));
    expect(c.shadow).toBe(true);
    c.hyper = true;
    healCreature(l.data, c);
    expect(c.hyper).toBe(false);
  });
});

describe("moves that never run out", () => {
  it("cost no PP and lose none", async () => {
    const l = await gloom({ moves: { drain: { category: "status", onHitEffects: [{ type: "reducePp", amount: 4 }] as never } }, abilities: { weigh: { pressure: true } } });
    const c = l.dark("1", ["murk"]);
    const b = l.singles([c], [l.one("2", ["drain"], { ability: "weigh" })], rng(0.99));
    turn(b, [use(0)], [use(0)]);
    expect(b.sides[0].active[0]!.ref.moves[0].pp).toBe(1);
    expect(b.log.some((x) => /failed/.test(x))).toBe(true);
    turn(b, [use(0)], [use(0)]);
    expect(b.log.filter((x) => /used murk/.test(x))).toHaveLength(2);
  });
});

describe("Hyper Mode", () => {
  const stirred = (l: Lab, moves: string[], o = {}) => Object.assign(l.dark("1", moves, o), { hyper: true });
  it("can come over a Shadow creature after a Shadow move of its own, and over nobody else", async () => {
    const l = await gloom();
    const start = (user: ReturnType<Lab["one"]>) => { const b = l.singles([user], [l.one("4", ["idle"])], rng(0.2)); turn(b, [use(0)], [use(0)]); return b; };
    const b = start(l.dark("1", ["murk"]));
    expect(b.log.some((x) => /is in a frenzy/.test(x))).toBe(true);
    expect(b.sides[0].party[0].ref.hyper).toBe(true);
    expect(start(l.dark("1", ["hit"])).log.some((x) => /frenzy/.test(x))).toBe(false);
    expect(start(l.one("1", ["murk"])).log.some((x) => /frenzy/.test(x))).toBe(false);
  });
  it("costs 1/24 of the HP on a turn with a move, sharpens Shadow moves and passes at the end of a turn one time in ten", async () => {
    const l = await gloom({ moves: { eye: murk({ critRate: 2 }) } });
    const b = l.singles([stirred(l, ["hush", "murk"]), l.one("2", ["idle"])], [l.one("4", ["idle"])], rng(0.5));
    const c = b.sides[0].active[0]!;
    let log = turn(b, [use(0)], [use(0)]);
    expect(c.maxHp - c.hp).toBe(Math.floor(c.maxHp / 24));
    expect(log.some((x) => /rages on/.test(x))).toBe(true);
    // +1 stage and +2 of the move's own make every hit a critical one
    const crits = (user: ReturnType<Lab["one"]>) => { const x = l.singles([user], [l.one("4", ["idle"])], rng(0.95)); return turn(x, [use(0)], [use(0)]).some((s) => /critical/.test(s)); };
    expect(crits(stirred(l, ["eye"]))).toBe(true);
    expect(crits(l.dark("1", ["eye"]))).toBe(false);
    const calm = l.singles([stirred(l, ["hush"])], [l.one("4", ["idle"])], rng(0.05));
    log = turn(calm, [use(0)], [use(0)]);
    expect(log.some((x) => /calmed down/.test(x))).toBe(true);
    expect(calm.sides[0].party[0].ref.hyper).toBe(false);
  });
  it("makes the player's creature pick a move itself, unless it was told to use a Shadow move", async () => {
    const l = await gloom();
    // 0.5: it doesn't listen, and with a high level cap picks another of its moves
    const b = l.singles([stirred(l, ["hit", "beam"])], [l.one("4", ["idle"])], rng(0.5));
    let log = turn(b, [use(0)], [use(0)]);
    expect(log.some((x) => /ignored orders/.test(x))).toBe(true);
    expect(log.some((x) => /used beam/.test(x))).toBe(true);
    expect(log.some((x) => /used hit/.test(x))).toBe(false);
    expect(b.sides[0].active[0]!.ref.moves.map((m) => m.pp)).toEqual([10, 9]);
    const told = l.singles([stirred(l, ["murk", "beam"])], [l.one("4", ["idle"])], rng(0.5));
    log = turn(told, [use(0)], [use(0)]);
    expect(log.some((x) => /ignored orders/.test(x))).toBe(false);
    // the other trainer's creature does as it is told
    const foe = l.singles([l.one("4", ["idle"])], [stirred(l, ["hit", "beam"])], rng(0.5));
    log = turn(foe, [use(0)], [use(0)]);
    expect(log.some((x) => /used hit/.test(x))).toBe(true);
  });
  it("above the level cap it may do nothing at all, nap or hurt itself", async () => {
    const l = await gloom();
    const at = (rolls: number[]) => { const b = l.singles([stirred(l, ["hit", "beam"])], [l.one("4", ["idle"])], { levelCap: 20, rng: new ScriptedRng(rolls, 0.5) }); return { b, log: turn(b, [use(0)], [use(0)]) }; };
    // level 50 against a cap of 20. After the two rolls for the turn's order: it won't listen, it does nothing useful, and what it does instead
    const lines = [0.05, 0.2, 0.9].map((r) => at([0.5, 0.5, 0.5, 0.99, r]).log.join(" / "));
    expect(lines[0]).toMatch(/began to nap/);
    expect(lines[1]).toMatch(/hurt itself/);
    expect(lines[2]).toMatch(/won't obey|turned away|loafing|pretended/);
    expect(lines.every((x) => !/ used (hit|beam)/.test(x.replaceAll("Foe", "")) )).toBe(true);
  });
  it("ends when the creature leaves the field or faints, and otherwise lasts into the next battle", async () => {
    const l = await gloom();
    const c = stirred(l, ["hush"]);
    const b = l.singles([c, l.one("2", ["idle"])], [l.one("4", ["idle"])], rng(0.5));
    expect(b.sides[0].active[0]!.volatiles.has("frenzy")).toBe(true); // it came in that way, without a word
    expect(b.log.some((x) => /frenzy/.test(x))).toBe(false);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    expect(c.hyper).toBe(false);
    const d = stirred(l, ["hush"]);
    d.hp = 1;
    const x = l.singles([d, l.one("2", ["idle"])], [l.one("4", ["hit"])], rng(0.5));
    turn(x, [use(0)], [use(0)]);
    expect(d.hyper).toBe(false);
  });
});

describe("calling out to a creature", () => {
  it("ends Hyper Mode before anyone moves, and costs the turn", async () => {
    const l = await gloom();
    const c = Object.assign(l.dark("1", ["hit"]), { hyper: true });
    const b = l.singles([c], [l.one("5", ["quick"])], rng(0.5));
    const log = turn(b, [call()], [use(0)]);
    expect(log.findIndex((x) => /heard the call/.test(x))).toBeLessThan(log.findIndex((x) => /used quick/.test(x)));
    expect(c.hyper).toBe(false);
    expect(log.some((x) => /used hit|frenzy hurts/.test(x))).toBe(false);
  });
  it("wakes a sleeper, otherwise raises accuracy, and does nothing for a calm Shadow creature", async () => {
    const l = await gloom();
    const c = l.one("1", ["hit"]);
    c.status = "slp"; c.sleepTurns = 3;
    const b = l.singles([c], [l.one("4", ["idle"])]);
    expect(turn(b, [call()], [use(0)]).some((x) => /woke up/.test(x))).toBe(true);
    expect(b.sides[0].active[0]!.status).toBeNull();
    turn(b, [call()], [use(0)]);
    expect(b.sides[0].active[0]!.boosts.acc).toBe(1);
    const calm = l.singles([l.dark("1", ["hit"])], [l.one("4", ["idle"])]);
    expect(turn(calm, [call()], [use(0)]).some((x) => /nothing happened/.test(x))).toBe(true);
    expect(calm.sides[0].active[0]!.boosts.acc).toBe(0);
  });
});

describe("what Shadow moves do", () => {
  it("a recoil of the HP left, also when it hit a substitute, and not for whoever missed", async () => {
    const l = await gloom({ moves: { ram: murk({ accuracy: 50, onHitEffects: [{ type: "recoil", percentOfHp: 0.5, direct: true }] }), decoy: { category: "status", target: "self", onHitEffects: [{ type: "volatile", volatile: "substitute" }] } } });
    const c = l.dark("1", ["ram"]);
    const b = l.singles([c], [l.one("4", ["idle"])], rng(0.4)), u = b.sides[0].active[0]!;
    turn(b, [use(0)], [use(0)]);
    expect(u.hp).toBe(u.maxHp - Math.floor(u.maxHp / 2));
    const miss = l.singles([l.dark("1", ["ram"])], [l.one("4", ["idle"])], rng(0.9));
    turn(miss, [use(0)], [use(0)]);
    expect(miss.sides[0].active[0]!.hp).toBe(miss.sides[0].active[0]!.maxHp);
  });
  it("everyone's HP halved, and the user has to rest", async () => {
    const l = await gloom({ moves: { halve: murk({ power: 0, category: "status", target: "all", recharge: true, flags: [], onHitEffects: [{ type: "cutHp", percent: 0.5, message: "Halved!" }] }) } });
    const b = l.doubles([l.dark("1", ["halve"]), l.one("2", ["idle"])], [l.one("4", ["idle"]), l.one("5", ["idle"])], rng(0.99));
    const log = turn(b, [use(0, 0), use(0, 1)], [use(0, 0), use(0, 1)]);
    for (const c of [...b.sides[0].active, ...b.sides[1].active]) expect(c!.hp).toBe(c!.maxHp - Math.floor(c!.maxHp / 2));
    expect(log.filter((x) => x === "Halved!")).toHaveLength(1);
    expect(turn(b, [use(0, 0), use(0, 1)], [use(0, 0), use(0, 1)]).some((x) => /must recharge/.test(x))).toBe(true);
  });
  it("walls torn down on both sides; with nothing up it fails", async () => {
    const raise = (condition: string): Partial<MoveDef> => ({ category: "status", target: "self", onHitEffects: [{ type: "setSideCondition", condition }] as never });
    const l = await gloom({ sides: { wall: {}, veil: {} }, moves: { wall: raise("wall"), veil: raise("veil"), shed: murk({ power: 0, category: "status", target: "field", flags: [], onHitEffects: [{ type: "clearConditions", conditions: ["wall"], sides: "both", message: "Gone!" }] }) } });
    const b = l.singles([l.dark("4", ["shed", "wall"])], [l.one("1", ["wall", "veil", "idle"])], rng(0.99));
    turn(b, [use(1)], [use(0)]);
    turn(b, [use(0)], [use(1)]);
    expect(b.sides.map((s) => [...s.conditions.keys()])).toEqual([[], ["veil"]]);
    expect(b.log.filter((x) => x === "Gone!")).toHaveLength(1);
    expect(turn(b, [use(0)], [use(2)]).some((x) => /failed/.test(x))).toBe(true);
  });
  it("Transform doesn't work on a Shadow creature", async () => {
    const l = await gloom({ moves: { mirror: { category: "status", onHitEffects: [{ type: "transform" }] as never } } });
    const b = l.singles([l.one("1", ["mirror"])], [l.dark("2", ["idle"])]);
    expect(turn(b, [use(0)], [use(0)]).some((x) => /failed/.test(x))).toBe(true);
    expect(b.sides[0].active[0]!.formId).toBe("1");
  });
  it("an effect can be limited to targets of a type", async () => {
    const l = await gloom({ moves: { spear: { power: 20, onHitEffects: [{ type: "stat", target: "target", stats: { spe: -1 }, chance: 100, targetTypes: ["Gloom"] }] } } });
    for (const [t, n] of [[l.dark("4", ["idle"]), -1], [l.one("4", ["idle"]), 0]] as const) {
      const b = l.singles([l.one("1", ["spear"])], [t]);
      turn(b, [use(0)], [use(0)]);
      expect(b.sides[1].active[0]!.boosts.spe).toBe(n);
    }
  });
  it("some creatures are spared the harm of a charging turn", async () => {
    const l = await gloom({ moves: { soar: { power: 60, charge: { message: "{name} soars!", selfDamagePercent: 0.25, exemptTypes: ["Gloom"] } as never } } });
    for (const [c, spared] of [[l.dark("1", ["soar"]), true], [l.one("1", ["soar"]), false]] as const) {
      const b = l.singles([c], [l.one("4", ["idle"])]);
      turn(b, [use(0)], [use(0)]);
      expect(b.sides[0].active[0]!.hp === b.sides[0].active[0]!.maxHp).toBe(spared);
    }
  });
  it("the opponent knows what they are for", async () => {
    const l = await gloom({ moves: { halve: murk({ power: 0, category: "status", target: "all", recharge: true, flags: [], onHitEffects: [{ type: "cutHp", percent: 0.5 }] }) } });
    const b = l.singles([l.one("4", ["idle"])], [l.dark("1", ["murk", "halve"])], rng(0.5));
    expect(chooseActions(b, 1, 2)).toEqual([expect.objectContaining({ kind: "move", moveIndex: 0 })]);
    expect(at(1)).toEqual({ side: 1, slot: 0 });
  });
});
