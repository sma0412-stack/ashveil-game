import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active } from "./helpers";
import { at, lab, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const said = (lines: string[], text: string) => lines.filter((l) => l.includes(text)).length;
const lost = (c: ReturnType<typeof active>) => c.maxHp - c.hp;

describe("the type of a move, picked from its user", () => {
  const moves = {
    arrow: { power: 60, category: "special" as const, typeFromUser: { second: true as const, not: ["Air"] } },
    plain: { power: 60, category: "special" as const, typeFromUser: true },
    tool: { power: 60, typeIfUserIs: { Fire: "Water" } },
    mirror: { power: 60, type: "Stone", typeFromReflected: true },
  };
  it("the second type, or the first when there is none or it isn't allowed", async () => {
    const { one, singles, data } = await lab({ moves });
    const type = (species: string, move: string) => { const b = singles([one(species, [move])], [one("2", ["idle"])]); return b.resolveMoveType(active(b, 0), data.moves.get(move)!).type; };
    expect([type("4", "arrow"), type("4", "plain"), type("1", "arrow"), type("5", "arrow"), type("1", "tool"), type("3", "tool")]).toEqual(["Earth", "Stone", "Fire", "Normal", "Water", "Normal"]);
  });
  it("the strongest of the types taken over from a foe and its own, those first on a tie", async () => {
    const { one, singles, data } = await lab({ moves });
    const pick = (user: string, foe: string, reflected: string[]) => {
      const b = singles([one(user, ["mirror"])], [one(foe, ["idle"])]), me = active(b, 0);
      me.reflected = reflected;
      return b.reflectedType(me, active(b, 1), data.moves.get("mirror")!).type;
    };
    // Water beats Fire, Grass beats Water; without anything taken over the move keeps its type
    expect([pick("5", "1", ["Water"]), pick("5", "2", ["Fire", "Grass"]), pick("5", "2", [])]).toEqual(["Water", "Grass", "Stone"]);
    // Normal and Stone do the same to a Water type
    expect(pick("3", "2", ["Normal"])).toBe("Normal");
  });
});

describe("power and critical hits", () => {
  it("grows with the fallen on its own side up to a limit, or with those on the other side", async () => {
    const { one, singles, data } = await lab({ moves: { strings: { power: 50, powerPerFaintedAlly: 10, maxFaintedAllies: 2 }, dread: { power: 50, powerPerFaintedFoe: 15 } } });
    const team = () => [one("1", ["strings", "dread"]), ...[1, 2, 3].map(() => one("2", ["idle"]))];
    const power = (move: string, mine: number, theirs: number) => {
      const b = singles(team(), team());
      b.sides[0].party.slice(1, 1 + mine).forEach((c) => (c.hp = 0)); b.sides[1].party.slice(1, 1 + theirs).forEach((c) => (c.hp = 0));
      return b.powerOf(active(b, 0), active(b, 1), data.moves.get(move)!).power;
    };
    expect([power("strings", 0, 3), power("strings", 1, 0), power("strings", 3, 0), power("dread", 3, 0), power("dread", 0, 3)]).toEqual([50, 60, 70, 50, 95]);
  });
  it("critWhen: always critical while its user meets the condition", async () => {
    const { one, singles } = await lab({ moves: { squall: { power: 40, critWhen: { hpAtMost: 0.5 } } } });
    const go = (share: number) => { const b = singles([one("1", ["squall"])], [one("4", ["idle"])]), me = active(b, 0); me.hp = Math.floor(me.maxHp * share); return said(turn(b, [use(0)], [use(0)]), "critical hit"); };
    expect([go(1), go(0.6), go(0.4)]).toEqual([0, 0, 1]);
  });
  it("two moves can share one chain", async () => {
    const chain = (other: string): Partial<MoveDef> => ({ power: 10, consecutivePower: { multiplier: 2, max: 160, with: [other] } });
    const { one, singles, data } = await lab({ moves: { jab: chain("cut"), cut: chain("jab"), lone: { power: 10, consecutivePower: { multiplier: 2, max: 160 } } } });
    const b = singles([one("5", ["jab", "cut", "lone", "idle"])], [one("4", ["idle"])]), me = active(b, 0), foe = active(b, 1);
    const power = (id: string) => b.powerOf(me, foe, data.moves.get(id)!).power, seen: number[][] = [];
    for (const i of [0, 1, 0, 3]) { turn(b, [use(i)], [use(0)]); seen.push(["jab", "cut", "lone"].map(power)); }
    expect(seen.slice(0, 3)).toEqual([[20, 20, 10], [40, 40, 10], [80, 80, 10]]);
    // a turn with something else ends it
    turn(b, [use(0)], [use(0)]);
    expect(power("jab")).toBe(20);
  });
  it("hitsSwitchingTarget plain: strikes a leaving target first, at its usual power", async () => {
    const { one, singles } = await lab({ moves: { chase: { power: 40, hitsSwitchingTarget: true }, catch: { power: 40, hitsSwitchingTarget: "plain" } } });
    const go = (move: string, leaves: boolean) => {
      const b = singles([one("1", [move])], [one("4", ["idle"]), one("2", ["idle"])]), foe = active(b, 1);
      turn(b, [use(0)], [leaves ? { kind: "switch", slot: 0, partyIndex: 1 } : use(0)]);
      return lost(foe);
    };
    expect([go("catch", true), go("chase", true) > go("chase", false) * 1.8]).toEqual([go("catch", false), true]);
  });
});

describe("other rules of these moves", () => {
  it("wakesUser: usable asleep, and its user wakes", async () => {
    const { one, singles } = await lab({ moves: { riff: { randomPower: [{ weight: 1, power: 50, message: "Louder!" }], wakesUser: true } } });
    const b = singles([one("1", ["riff", "beam"])], [one("4", ["idle"])]), me = active(b, 0), foe = active(b, 1);
    me.status = "slp"; me.sleepTurns = 3;
    turn(b, [use(1)], [use(0)]);
    expect([me.status, lost(foe)]).toEqual(["slp", 0]);
    const lines = turn(b, [use(0)], [use(0)]);
    expect([me.status, lost(foe) > 0, said(lines, "woke up"), said(lines, "Louder!")]).toEqual([null, true, 1, 1]);
  });
  it("physical or special is settled before the field reacts, and effects can go by it", async () => {
    const { one, singles, data } = await lab({
      moves: { gadget: { power: 60, category: "special", categoryByBetterStat: "noContact", onHitEffects: [
        { type: "stat", target: "target", stats: { def: -1 }, ifCategory: "physical" } as never, { type: "stat", target: "target", stats: { spd: -1 }, ifCategory: "special" } as never] } },
    });
    data.terrains.set("works", { id: "works", name: "Works", transitions: [{ moveIds: ["gadget"], category: "physical", to: "ruins" }] } as never);
    data.terrains.set("ruins", { id: "ruins", name: "Ruins" } as never);
    const go = (atk: number, spa: number) => {
      const b = singles([one("5", ["gadget"])], [one("2", ["idle"])], { startTerrain: "works" }), me = active(b, 0);
      me.boosts.atk = atk; me.boosts.spa = spa;
      turn(b, [use(0)], [use(0)]);
      return [b.terrain?.id, active(b, 1).boosts.def, active(b, 1).boosts.spd];
    };
    expect([go(2, 0), go(0, 2)]).toEqual([["ruins", -1, 0], ["works", 0, -1]]);
  });
  it("randomStat for the user of a damaging move, with a chance", async () => {
    const { one, singles } = await lab({ moves: { howl: { power: 40, onHitEffects: [{ type: "randomStat", stats: ["def", "spd"], amount: 1, chance: 60, toSelf: true, quiet: true }] } } });
    const go = (roll: number, start = 0) => {
      const b = singles([one("1", ["howl"])], [one("4", ["idle"])], { rng: new ScriptedRng([], roll) }), me = active(b, 0);
      me.boosts.def = me.boosts.spd = start;
      const lines = turn(b, [use(0)], [use(0)]);
      return [me.boosts.def + me.boosts.spd - 2 * start, active(b, 1).boosts.def, said(lines, "fail")];
    };
    expect([go(0.5), go(0.7), go(0.5, 6)]).toEqual([[1, 0, 0], [0, 0, 0], [0, 0, 0]]);
  });
  it("a mark that makes the target an Earth type still leaves it open to the sandstorm", async () => {
    const { one, singles } = await lab({
      moves: { mark: { category: "status", onHitEffects: [{ type: "setTypes", types: ["Earth"], evenIfAlready: true }, { type: "volatile", volatile: "marked", unlessFailed: true } as never] } },
      volatiles: { marked: { weatherHurts: ["sandgale"] } },
    });
    const b = singles([one("4", ["mark", "idle"])], [one("1", ["idle"]), one("1", ["idle"])], { startWeather: "sandgale" }), foe = active(b, 1);
    const lines = turn(b, [use(0)], [use(0)]);
    expect([foe.types, lost(foe) > 0, lost(active(b, 0)), said(lines, "failed")]).toEqual([["Earth"], true, 0, 0]);
    // once more on a pure Earth type: no failure, and it is still marked
    foe.volatiles.clear();
    const again = turn(b, [use(0)], [use(0)]);
    expect([foe.volatiles.has("marked"), said(again, "failed")]).toEqual([true, 0]);
  });
  it("a wall against super-effective hits adds to a screen, counts in full in doubles and lets critical hits through", async () => {
    const sides = { wall: { damageReduction: { category: "any", multiplier: 0.5, superEffective: true } } as never, screen: { damageReduction: { category: "special", multiplier: 0.5 } } as never };
    const { one, doubles, singles } = await lab({ sides, moves: { splash: { power: 40, type: "Water", category: "special" }, sure: { power: 40, type: "Water", category: "special", critRate: 3 } } });
    const taken = (up: string[], move: number, foe = "1", four = false) => {
      const mine = [one("3", ["splash", "beam", "sure"]), one("3", ["idle"])], theirs = [one(foe, ["idle"]), one("3", ["idle"])];
      const b = four ? doubles(mine, theirs) : singles(mine, theirs);
      for (const id of up) b.sides[1].conditions.set(id, 5);
      turn(b, four ? [use(move, 0, at(1)), use(0, 1)] : [use(move)], four ? [use(0), use(0, 1)] : [use(0)]);
      return lost(active(b, 1));
    };
    const near = (a: number, b: number) => Math.abs(a - b) <= 1;
    const bare = taken([], 0), pair = taken([], 0, "1", true);
    expect([near(taken(["wall"], 0), bare / 2), near(taken(["wall", "screen"], 0), bare / 4), near(taken(["wall"], 0, "1", true), pair / 2)]).toEqual([true, true, true]);
    // not against hits that aren't super effective, and not against critical ones
    expect([taken(["wall"], 1), taken(["wall"], 2)]).toEqual([taken([], 1), taken([], 2)]);
  });
  it("slipsProtect: a share of the damage through any guard, which doesn't answer", async () => {
    const { one, singles } = await lab({
      moves: { claw: { power: 80, flags: ["contact"], slipsProtect: 0.25 }, spikes: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "spiked" }] } },
      volatiles: { spiked: { duration: 1, protect: { contact: { damagePercent: 0.125 } } } as never },
    });
    const go = (guard: number) => { const b = singles([one("5", ["claw"])], [one("2", ["idle", "spikes"])]); turn(b, [use(0)], [use(guard)]); return [lost(active(b, 1)), lost(active(b, 0))]; };
    const [open] = go(0), [through, back] = go(1);
    expect([Math.abs(through - open / 4) <= 1, back]).toEqual([true, 0]);
  });
  it("healsAllies 0: does nothing to an ally, and still hits a foe", async () => {
    const { one, doubles } = await lab({ moves: { salve: { power: 60, healsAllies: 0.5 }, sealed: { power: 60, healsAllies: 0 } } });
    const go = (move: string, to: ReturnType<typeof at>) => {
      const b = doubles([one("1", [move]), one("2", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]), pal = active(b, 0, 1);
      pal.hp = 10;
      turn(b, [use(0, 0, to), use(0, 1)], [use(0), use(0, 1)]);
      return [pal.hp > 10, pal.hp < 10, lost(active(b, 1)) > 0];
    };
    expect([go("salve", at(0, 1)), go("sealed", at(0, 1)), go("sealed", at(1))]).toEqual([[true, false, false], [false, false, false], [false, false, true]]);
  });
});
