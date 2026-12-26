import { describe, expect, it } from "vitest";
import type { BattleOptions } from "../src/battle/types";
import type { BossDef, HelperDef } from "../src/core/types";
import { active } from "./helpers";
import { at, lab, turn, use, type LabParts } from "./lab";

// Fixture species: 1 Fire "Emberkit" (Speed 65), 2 Water "Rillfin" (60), 3 Grass "Sproutle" (45), 4 Stone/Earth "Pebblor" (30), 5 Normal/Air "Galewing" (60).
type Help = Partial<HelperDef>;
/** One creature (or two) against a boss, a Pebblor called Titan, that calls Sproutle and then Galewing. */
async function fight(helpers: Help, o: Partial<BattleOptions> & { shields?: number; doubles?: boolean; boss?: Partial<BossDef>; rest?: string[] } = {}, parts: LabParts = {}) {
  const l = await lab({ ...parts, moves: { smash: { power: 3000, flags: ["protect"] }, quake: { power: 60, target: "allAdjacentFoes" }, ...parts.moves } });
  const { shields, doubles, boss: more, rest, ...opts } = o;
  const boss = { id: "titan", name: "Titan", shields: shields ?? 2, helpers: { mons: [], ...helpers }, ...more } as BossDef;
  const b = (doubles ? l.doubles : l.singles)([l.one("1", ["smash", "idle", "quake"]), ...(doubles ? [l.one("2", ["idle"])] : [])], [l.one("4", ["idle", "hit"]), ...(rest ?? []).map((s) => l.one(s, ["idle"]))], {
    wild: true, foeBosses: [boss], helpers: [[l.one("3", ["idle", "hit"]), l.one("5", ["idle", "hit"])]], ...opts,
  });
  const foes = () => b.sides[1].active.map((c) => (c && !c.fainted ? c.ref.speciesId : "-")).join("");
  const wait = (n: number) => { const out: string[] = []; for (let i = 0; i < n; i++) { turn(b, [use(1), ...(doubles ? [use(0, 1)] : [])], [use(0), use(0, 1)]); out.push(foes()); } return out; };
  return { ...l, b, foes, wait, boss: active(b, 1) };
}

describe("a boss that calls for help", () => {
  it("gets it as a shield breaks: one at a time, in order, each once", async () => {
    const { b, foes, wait } = await fight({}, { shields: 3 });
    expect([foes(), wait(2)]).toEqual(["4", ["4", "4"]]);
    const lines = turn(b, [use(0)], [use(0)]);
    expect(lines).toContain("Foe Titan called for help! Foe Sproutle appeared!");
    expect(foes()).toBe("43");
    turn(b, [use(0, 0, at(1, 0))], [use(0), use(0, 1)]); // the second shield, with the first helper still there
    expect([foes(), b.sides[1].party.length]).toEqual(["43", 2]);
    turn(b, [use(0, 0, at(1, 1))], [use(0), use(0, 1)]);
    expect(foes()).toBe("4-");
    turn(b, [use(0, 0, at(1, 0))], [use(0), use(0, 1)]);
    expect([foes(), b.sides[1].party[2].name]).toEqual(["45", "Foe Galewing"]);
    b.sides[1].party[2].hp = 0;
    expect(wait(6)).toEqual(Array(6).fill("4-"));
  });
  it("from a number of shields on, and with every further one", async () => {
    const { b, foes } = await fight({ from: 1 }, { shields: 3 });
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) { turn(b, [use(0, 0, at(1, 0))], [use(0), use(0, 1)]); seen.push(foes()); if (b.sides[1].party[1]) b.sides[1].party[1].hp = 0; }
    expect(seen).toEqual(["4", "43", "45"]);
  });
  it("every third turn, counting the one in which the shield broke, over and over if there is no end to them", async () => {
    const { b, foes, wait } = await fight({ every: 3, limit: 0 });
    wait(1);
    turn(b, [use(0)], [use(0)]); // turn 2
    expect(foes()).toBe("43");
    b.sides[1].party[1].hp = 0;
    expect(wait(2)).toEqual(["4-", "45"]);
    expect(wait(3)).toEqual(["45", "45", "45"]); // it is still there when the boss calls again
    b.sides[1].party[2].hp = 0;
    expect(wait(3)).toEqual(["4-", "4-", "43"]);
  });
  it("as the battle opens, or at the end of the first turn", async () => {
    const early = await fight({ from: "start", every: 3 });
    expect(early.foes()).toBe("43");
    early.b.sides[1].party[1].hp = 0;
    expect(early.wait(3)).toEqual(["4-", "4-", "45"]);
    const later = await fight({ from: "turnEnd", every: 3 });
    expect([later.foes(), later.wait(1)]).toEqual(["4", ["43"]]);
    later.b.sides[1].party[1].hp = 0;
    expect(later.wait(3)).toEqual(["4-", "4-", "45"]);
  });
  it("the battle ends with the last of them, and a boss that goes down as it is about to call still does", async () => {
    const { b, foes } = await fight({ every: 3 }, { shields: 1 });
    turn(b, [use(0)], [use(0)]);
    active(b, 1).hp = 0;
    turn(b, [use(1)], [use(0), use(0, 1)]);
    expect([b.ended, foes()]).toEqual([false, "-3"]);
    turn(b, [use(0, 0, at(1, 1))], [use(0, 1)]);
    expect([b.ended, b.winner]).toEqual([true, 0]);
    const last = await fight({ every: 3 }, { shields: 1 });
    turn(last.b, [use(0)], [use(0)]);
    last.b.sides[1].party[1].hp = 0;
    turn(last.b, [use(1)], [use(0)]);
    active(last.b, 1).hp = 1;
    active(last.b, 1).status = "psn";
    const lines = turn(last.b, [use(1)], [use(0)]); // the third turn
    expect(lines.slice(-2)).toEqual(["Foe Titan fainted!", "Foe Titan called for help! Foe Galewing appeared!"]);
    expect([last.b.ended, last.foes()]).toEqual([false, "-5"]);
  });
});

describe("two against one", () => {
  it("both act, a move at all foes hits both for less, and the helper can be aimed at", async () => {
    const { b, boss } = await fight({ from: "start" });
    const me = active(b, 0), before = b.computeDamage(me, boss, b.data.getMove("quake"), { moveType: "Normal", power: 60, spread: true, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    const lines = turn(b, [use(2)], [use(1, 0, at(0, 0)), use(1, 1, at(0, 0))]);
    expect([lines.filter((l) => l.includes("used hit")).length, boss.maxHp - boss.hp <= before, b.sides[1].party[1].hp < b.sides[1].party[1].maxHp]).toEqual([2, true, true]);
    expect([b.format, b.multi, b.allyOf(boss) === b.sides[1].party[1]]).toEqual(["singles", true, true]);
  });
  it("a helper belongs to nobody's team: it isn't replaced, dragged out or caught", async () => {
    const { b, foes, wait } = await fight({ from: "start" }, { wild: false, rest: ["2"] }, { moves: { gust: { category: "status", onHitEffects: [{ type: "forceSwitch" }] } } });
    expect([foes(), b.benchFor(1), b.benchOf(b.sides[1].party[2])]).toEqual(["43", [1], []]);
    b.sides[1].party[2].hp = 0;
    expect(wait(1)).toEqual(["4-"]);
    active(b, 1).hp = 0; active(b, 1).shields = 0;
    expect(wait(1)).toEqual(["2-"]);
    const w = await fight({ from: "start" }, { boss: { capturable: true }, shields: 0 }, { bag: { orb: { capture: { rate: 1 } } }, moves: { gust: { category: "status", onHitEffects: [{ type: "forceSwitch" }] } } });
    const me = active(w.b, 0), help = w.b.sides[1].party[1];
    expect(w.b.itemFails(me, "orb", 0, undefined, at(1, 1))).toBe("You can't take aim while there are two of them!");
    expect(w.b.standsFirm(help)).toBe(true);
    w.b.sides[1].party[0].hp = 0;
    expect(w.b.itemFails(me, "orb", 0, undefined, at(1, 1))).toBe("It can't be caught!");
  });
  it("in a double battle it takes the empty place beside the boss, if there is one", async () => {
    const alone = await fight({ from: "start" }, { doubles: true });
    expect(alone.foes()).toBe("43");
    const paired = await fight({ from: "start", every: 1 }, { doubles: true, wild: false, rest: ["2"] });
    expect(paired.foes()).toBe("42");
    paired.b.sides[1].party[1].hp = 0;
    expect(paired.wait(1)).toEqual(["43"]);
  });
});
