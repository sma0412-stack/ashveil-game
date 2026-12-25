import { describe, expect, it } from "vitest";
import type { MoveDef } from "../src/core/types";
import { ScriptedRng } from "../src/core/rng";
import { active, battle, refStat } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const put = (volatile: string, o: object = {}, move: Partial<MoveDef> = {}): Partial<MoveDef> => ({ category: "status", onHitEffects: [{ type: "volatile", volatile, ...o } as never], ...move });

describe("volatiles: starting and lasting", () => {
  it("Jaw Lock holds both or neither, and No Retreat can be repeated by one a move already holds", async () => {
    const { one, singles } = await lab({
      moves: { lock: { power: 20, onHitEffects: [{ type: "volatile", volatile: "held", both: true, unlessHas: ["rooted"] }] }, stand: put("rooted", { unlessHas: ["held"] }, { target: "self" }) },
      volatiles: { held: { trapsHolder: true }, rooted: { trapsHolder: true } },
    });
    const has = (b: ReturnType<typeof singles>) => [0, 1].map((s) => active(b, s as 0 | 1).volatiles.has("held"));
    const b = singles([one("1", ["lock"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(has(b)).toEqual([true, true]);
    const c = singles([one("1", ["lock"])], [one("4", ["idle"])]);
    active(c, 1).volatiles.set("held", -1);
    turn(c, [use(0)], [use(0)]);
    expect(has(c)).toEqual([false, true]);
    const d = singles([one("1", ["stand"])], [one("4", ["idle"])]);
    active(d, 0).volatiles.set("held", -1);
    turn(d, [use(0)], [use(0)]);
    expect(active(d, 0).volatiles.has("rooted")).toBe(false);
  });
  it("Encore and Taunt last a turn longer on one that has moved, Disable a turn shorter on one that hasn't", async () => {
    const { one, singles } = await lab({ moves: { slowly: put("longer"), curtly: put("shorter") }, volatiles: { longer: { duration: 3, extraTurnIfMoved: true }, shorter: { duration: 4, shorterIfNotMoved: true } } });
    const left = (mv: number, me: string, foe: string) => { const b = singles([one(me, ["slowly", "curtly", "idle"])], [one(foe, ["idle"])]); turn(b, [use(2)], [use(0)]); turn(b, [use(mv)], [use(0)]); return [...active(b, 1).volatiles.values()][0]; };
    // the turn it starts in counts
    expect([left(0, "1", "4"), left(0, "4", "1")]).toEqual([2, 3]);
    expect([left(1, "1", "4"), left(1, "4", "1")]).toEqual([2, 3]);
  });
  it("Laser Focus starts over, other volatiles fail on one that has them", async () => {
    const { one, singles } = await lab({ moves: { focus: put("sharp", {}, { target: "self" }), other: put("dull", {}, { target: "self" }) }, volatiles: { sharp: { duration: 3, refreshes: true }, dull: { duration: 3 } } });
    const b = singles([one("1", ["focus", "other"])], [one("4", ["idle"])]);
    for (const [mv, v, want] of [[0, "sharp", 2], [1, "dull", 1]] as const) {
      turn(b, [use(mv)], [use(0)]);
      const log = turn(b, [use(mv)], [use(0)]);
      expect(active(b, 0).volatiles.get(v)).toBe(want);
      expect(log.some((l) => /failed/i.test(l))).toBe(want === 1);
    }
  });
  it("a substitute frees its maker from a bind", async () => {
    const { one, singles } = await lab({ moves: { doll: put("substitute", {}, { target: "self" }) }, volatiles: { substitute: { substitute: { costPercent: 0.25 }, endsVolatiles: ["coiled"] }, coiled: { duration: 5, trapsHolder: true } } });
    const b = singles([one("1", ["doll"])], [one("4", ["idle"])]);
    active(b, 0).volatiles.set("coiled", 4);
    turn(b, [use(0)], [use(0)]);
    expect([...active(b, 0).volatiles.keys()]).toEqual(["substitute"]);
  });
  it("Lock-On: the next move of the one who aimed can't miss, and only one target at a time", async () => {
    const { data, one } = await lab({ moves: { aim: put("aimed"), lob: { power: 40, accuracy: 1 } }, volatiles: { aimed: { duration: 2, sureHitAgainst: "source" } } });
    const b = battle(data, [one("1", ["aim", "lob"]), one("2", ["lob"])], [one("4", ["idle"]), one("4", ["idle"])], { format: "doubles" }, new ScriptedRng([], 0.5));
    turn(b, [use(0, 0, at(1, 0)), use(0, 1, at(1, 0))], [use(0), use(0, 1)]);
    expect(active(b, 1, 0).hp).toBe(active(b, 1, 0).maxHp); // the partner's attack missed all the same
    turn(b, [use(1, 0, at(1, 0)), use(0, 1, at(1, 0))], [use(0), use(0, 1)]);
    expect(active(b, 1, 0).hp).toBeLessThan(active(b, 1, 0).maxHp);
  });
  it("Telekinesis leaves some species alone, and doesn't make one-hit knockouts sure", async () => {
    const { data, one, singles } = await lab({ moves: { lift: put("lifted"), fell: { fixedDamage: { kind: "ohko" }, accuracy: 30 }, lob: { power: 20, accuracy: 1 } }, volatiles: { lifted: { duration: 3, airborne: true, sureHitAgainst: true, exceptOhko: true, immuneSpecies: ["4"] } } });
    const b = singles([one("1", ["lift"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).volatiles.has("lifted")).toBe(false);
    const c = battle(data, [one("1", ["fell", "lob"])], [one("3", ["idle"])], {}, new ScriptedRng([], 0.9));
    active(c, 1).volatiles.set("lifted", 3);
    turn(c, [use(0)], [use(0)]);
    expect(active(c, 1).fainted).toBe(false);
    turn(c, [use(1)], [use(0)]);
    expect(active(c, 1).hp).toBeLessThan(active(c, 1).maxHp);
  });
  it("an Encore that forces a flagged move or one without PP doesn't take hold", async () => {
    const { one, singles } = await lab({ moves: { again: put("stuck"), shy: { category: "status", target: "self", flags: ["noagain"] } }, volatiles: { stuck: { duration: 3, locksLastMove: true, notForFlag: "noagain" } } });
    for (const [mv, pp, holds] of [["shy", 10, false], ["idle", 10, true], ["idle", 1, false]] as const) {
      const b = singles([one("4", ["idle", "again"])], [one("1", [mv, "hit"])]);
      active(b, 1).ref.moves[0].pp = pp;
      turn(b, [use(1)], [use(0)]); // the foe is faster
      expect(active(b, 1).volatiles.has("stuck")).toBe(holds);
    }
  });
  it("Roost doesn't take the wings off if it couldn't heal", async () => {
    const { one, singles } = await lab({ moves: { rest: { category: "status", target: "self", onHitEffects: [{ type: "heal", percent: 0.5 }, { type: "volatile", volatile: "landed", unlessFailed: true }] } }, volatiles: { landed: { losesTypes: ["Air"] } } });
    const b = singles([one("5", ["rest"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).volatiles.has("landed")).toBe(false);
    active(b, 0).hp = 1;
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).volatiles.has("landed")).toBe(true);
  });
  it("Uproar goes on through a miss or a guard and wakes everyone", async () => {
    const { one, singles } = await lab({ moves: { din: { power: 20, target: "randomFoe", flags: ["protect"], lockTurns: { turns: 3, runsOn: true, blocksSleep: true, startMessage: "{name} caused an uproar!", endMessage: "{name} calmed down." } }, lull: { category: "status", onHitEffects: [{ type: "status", status: "slp", chance: 100 }] } } });
    const b = singles([one("1", ["din", "idle"])], [one("4", ["idle", "guard", "lull"])]);
    active(b, 1).status = "slp"; active(b, 1).sleepTurns = 3;
    const log = turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).status).toBeNull();
    log.push(...turn(b, [use(1)], [use(1)]), ...turn(b, [use(1)], [use(2)]));
    expect(active(b, 0).status).toBeNull();
    expect(log.filter((l) => l.includes("used din"))).toHaveLength(3);
    expect(log.some((l) => l.includes("calmed down"))).toBe(true);
  });
});

describe("statuses, guards and passing things on", () => {
  it("Endure holds against a delayed attack, Protect doesn't", async () => {
    const { one, singles } = await lab({ moves: { omen: { power: 200, delayed: { turns: 2, message: "{name} foresaw an attack!" } }, brace: put("braced", {}, { target: "self", priority: 4 }) }, volatiles: { braced: { duration: 1, endure: true } } });
    for (const [mv, hp] of [["brace", 1], ["guard", 0]] as const) {
      const b = singles([one("1", ["omen", "idle"])], [one("4", ["idle", mv])]);
      const t = active(b, 1);
      turn(b, [use(0)], [use(0)]);
      t.hp = 5;
      turn(b, [use(1)], [use(1)]);
      expect(t.hp).toBe(hp);
    }
  });
  it("nobody freezes in the sun", async () => {
    const { data, one, singles } = await lab({ moves: { chill: { category: "status", onHitEffects: [{ type: "status", status: "frz", chance: 100 }] } } });
    data.weather.get("downpour")!.preventsStatus = ["frz"];
    const b = singles([one("1", ["chill"])], [one("4", ["idle"])]);
    b.setWeather("downpour", 1);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).status).toBeNull();
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).status).toBe("frz");
  });
  it("weather doesn't hurt creatures hidden where it can't reach", async () => {
    const { data, one, singles } = await lab({ moves: { burrow: { power: 20, charge: { message: "{name} dug down!", invulnerable: "ground" } } } });
    data.weather.get("sandgale")!.sparesInvulnerable = ["ground"];
    const b = singles([one("1", ["burrow"])], [one("3", ["idle"])]);
    b.setWeather("sandgale", 5);
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).hp === active(b, 0).maxHp, active(b, 1).hp === active(b, 1).maxHp]).toEqual([true, false]);
  });
  it("Power Trick goes along with Baton Pass, and stages don't outlive a faint", async () => {
    const { one, singles } = await lab({ moves: { relay: { category: "status", target: "self", onHitEffects: [{ type: "selfSwitch", passBoosts: true }] } } });
    const b = singles([one("1", ["idle", "relay"]), one("4", ["idle"])], [one("4", ["idle"])]);
    const c = active(b, 0);
    b.tradeStats(c, ["atk", "def"]);
    c.boosts.atk = 2;
    turn(b, [use(1)], [use(0)]);
    const n = active(b, 0);
    expect([n.ref.speciesId, n.boosts.atk]).toEqual(["4", 2]);
    expect([n.stats.atk, n.stats.def]).toEqual([refStat(90, 50), refStat(70, 50)]); // the other way round
    b.faintSelf(n);
    b.processFaints();
    expect(n.boosts.atk).toBe(0);
  });
  it("Spectral Thief takes the raises before it hits, and Scald thaws its target afterwards", async () => {
    const { one, singles } = await lab({ moves: { heist: { power: 20, stealsBoosts: true }, scald: { power: 20, thawsTarget: true } } });
    const b = singles([one("1", ["heist", "scald"])], [one("4", ["idle"])]);
    const [me, foe] = [active(b, 0), active(b, 1)];
    foe.boosts.def = 3; foe.boosts.atk = -2; foe.status = "frz";
    const log = turn(b, [use(0)], [use(0)]);
    expect([me.boosts.def, foe.boosts.def, foe.boosts.atk, foe.status]).toEqual([3, 0, -2, "frz"]);
    expect(log.length).toBeGreaterThan(0);
    turn(b, [use(1)], [use(0)]);
    expect(foe.status).toBeNull();
  });
  it("Captivate needs the opposite gender, Expanding Force hits both foes on its terrain", async () => {
    const { data, one, singles, doubles } = await lab({ moves: { charm: { category: "status", needsOppositeGender: true, onHitEffects: [{ type: "stat", target: "target", stats: { spa: -2 } }] }, wave: { power: 30, targetWhen: { terrains: ["still-test"], grounded: true, target: "allAdjacentFoes" } } } });
    for (const [gender, want] of [["M", 0], ["F", -2], ["N", 0]] as const) {
      const b = singles([one("1", ["charm"])], [one("4", ["idle"], { gender })]);
      turn(b, [use(0)], [use(0)]);
      expect(active(b, 1).boosts.spa).toBe(want);
    }
    expect(data.terrains.has("still-test")).toBe(true);
    for (const [species, field, want] of [["1", true, 2], ["1", false, 1], ["5", true, 1]] as const) {
      const b = doubles([one(species, ["wave"]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
      if (field) b.setTerrain("still-test", 5);
      turn(b, [use(0, 0, at(1, 0)), use(0, 1)], [use(0), use(0, 1)]);
      expect([0, 1].filter((k) => active(b, 1, k).hp < active(b, 1, k).maxHp)).toHaveLength(want);
    }
  });
  it("an ability that wards off priority stops a move like Perish Song too, but only when that has priority", async () => {
    const { one, singles } = await lab({ moves: { dirge: { category: "status", target: "all", priority: 1, stoppedByWards: true, onHitEffects: [{ type: "volatile", volatile: "doomed" }] } }, volatiles: { doomed: { duration: 4 } }, abilities: { queen: { blocksPriority: true } } });
    for (const [ability, want] of [["none", 1], ["queen", 0]] as const) {
      const b = singles([one("1", ["dirge"])], [one("4", ["idle"], { ability })]);
      const log = turn(b, [use(0)], [use(0)]);
      expect(active(b, 1).volatiles.size).toBe(want);
      expect(order(log, "cannot use dirge")[0] >= 0).toBe(want === 0);
    }
  });
  it("Infiltrator goes past the screens, veils and safeguards of a foe, not of its own side", async () => {
    const { one, singles } = await lab({
      moves: { daze: { category: "status", onHitEffects: [{ type: "status", status: "par", chance: 100 }] }, sap: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } },
      sides: { ward: { blocksStatus: true, blocksStatDrops: true, damageReduction: { category: "any", multiplier: 0.5 } } }, abilities: { sneaky: { infiltrator: true } },
    });
    const run = (ability: string) => {
      const b = singles([one("1", ["daze", "sap", "hit"], { ability })], [one("4", ["idle"])]);
      b.sides[1].conditions.set("ward", 9);
      for (const m of [0, 1, 2]) turn(b, [use(m)], [use(0)]);
      const t = active(b, 1);
      return [t.status, t.boosts.atk, t.maxHp - t.hp] as const;
    };
    const [held, past] = [run("none"), run("sneaky")];
    expect([held[0], held[1], past[0], past[1]]).toEqual([null, 0, "par", -1]);
    expect(past[2]).toBeGreaterThan(held[2] * 1.7);
  });
});
