import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

/** Rules that only show when two effects meet. */
describe("moves that meet something", () => {
  it("only a move that would have worked can be snatched", async () => {
    const { one, singles } = await lab({
      moves: { sleepy: { category: "status", target: "self", flags: ["snatch"], onHitEffects: [{ type: "rest" }] }, grab: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "thief" }] } },
      volatiles: { thief: { duration: 1, snatches: true } },
    });
    const tried = (hp: number) => {
      const b = singles([{ ...one("1", ["sleepy"]), hp }], [{ ...one("4", ["grab"]), hp: 5 }]);
      const lines = turn(b, [use(0)], [use(0)]);
      return { taken: lines.some((l) => l.includes("snatched")), failed: lines.some((l) => l.includes("failed")), foe: active(b, 1).status, me: active(b, 0).status };
    };
    expect(tried(20)).toEqual({ taken: true, failed: false, foe: "slp", me: null });
    expect(tried(9999)).toEqual({ taken: false, failed: true, foe: null, me: null }); // nothing to sleep off
  });
  it("a move that takes its target along fails if the target is gone by the second turn", async () => {
    const { one, singles } = await lab({ moves: { lift: { power: 60, flags: ["protect"], charge: { message: "{name} lifts {target}!", invulnerable: "air" }, carriesTarget: { freeMessage: "{name} was freed!" } } } });
    const b = singles([one("4", ["lift"])], [{ ...one("1", ["idle"]), status: "psn", hp: 3 }, one("2", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(b.sides[1].party[0].fainted).toBe(true); // the poison got it on the way up
    const lines = turn(b, [use(0)], [use(0)]);
    expect(lines.some((l) => l.includes("failed"))).toBe(true);
    expect(active(b, 1).hp).toBe(active(b, 1).maxHp);
  });
  const lift = { power: 60, flags: ["protect"], charge: { message: "{name} lifts {target}!", invulnerable: "air" }, carriesTarget: { freeMessage: "{name} was freed!" } };
  it("a move that takes its target along comes down with whoever it took, not on whoever stands where it was aimed", async () => {
    const { one, doubles } = await lab({ moves: { lift } });
    const b = doubles([one("4", ["lift"]), one("1", ["quick"])], [one("1", ["idle"]), { ...one("1", ["idle"]), hp: 1 }, one("2", ["idle"])]);
    // its target falls before it can act, so it takes the other one; the gap is filled before it comes down
    const lines = turn(b, [use(0, 0, at(1, 1)), use(0, 1, at(1, 1))], [use(0), use(0, 1)]);
    const [taken, fresh] = [active(b, 1, 0), active(b, 1, 1)];
    expect([order(lines, "lifts")[0] > 0, taken.carriedBy === active(b, 0, 0), fresh.ref === b.sides[1].party[2].ref]).toEqual([true, true, true]);
    turn(b, [use(0), use(0, 1, at(1, 1))], [use(0), use(0, 1)]);
    expect([taken.carriedBy, taken.hp < taken.maxHp]).toEqual([null, true]);
  });
  it("whoever is held up in the air is out of reach, also one that was preparing a move itself", async () => {
    const { one, doubles } = await lab({ moves: { lift, wind: { power: 80, charge: { message: "{name} winds up!" } }, late: { power: 20, priority: -1, flags: ["protect"] } } });
    const b = doubles([one("4", ["lift"]), one("4", ["late"])], [one("1", ["wind"]), one("1", ["idle"])]);
    const foe = active(b, 1, 0);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1, at(1, 0))], [use(0, 0, at(0, 0)), use(0, 1)]);
    expect([foe.locked?.kind, foe.carriedBy === active(b, 0, 0), foe.hp]).toEqual(["charge", true, foe.maxHp]);
  });
  it("a move Encore forces keeps the chosen one's place in the turn", async () => {
    const { one, doubles } = await lab({
      moves: { late: { power: 20, priority: -3 }, again: { category: "status", target: "normal", onHitEffects: [{ type: "volatile", volatile: "encored" }] } },
      volatiles: { encored: { duration: 3, locksLastMove: true } },
    });
    const b = doubles([one("2", ["hit", "late"]), one("1", ["idle"])], [one("4", ["idle", "again"]), one("3", ["idle", "touch"])]);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], [use(0), use(0, 1)]);
    const lines = turn(b, [use(1, 0, at(1, 0)), use(0, 1)], [use(1, 0, at(0, 0)), use(1, 1, at(0, 0))]);
    expect(lines.some((l) => l.includes("used late"))).toBe(false);
    const [forced, other] = order(lines, "used hit", "used touch");
    expect(other).toBeGreaterThanOrEqual(0);
    expect(forced).toBeGreaterThan(other); // hit itself has the ordinary priority, late had not
  });
  it("a Choice lock goes with the item", async () => {
    const { one, singles } = await lab({ moves: { swat: { power: 20, flags: ["protect"], onHitEffects: [{ type: "removeItem" }] } }, items: { band: { lockMove: true } } });
    const b = singles([one("4", ["touch", "beam"], { item: "band" })], [one("1", ["idle", "swat"])]);
    turn(b, [use(0)], [use(0)]);
    expect(b.canUseMove(active(b, 0), 1).ok).toBe(false);
    turn(b, [use(0)], [use(1)]);
    expect(active(b, 0).item).toBeNull();
    expect(b.canUseMove(active(b, 0), 1).ok).toBe(true);
  });
  it("a move that costs HP can send its own user out", async () => {
    const { one, singles } = await lab({ moves: { burst: { power: 20, flags: ["protect"], costsHp: 0.5 } }, abilities: { timid: { switchOutBelow: 0.5 } } });
    const b = singles([one("1", ["burst"], { ability: "timid" }), one("2", ["idle"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0)).toBe(b.sides[0].party[1]);
    expect(b.sides[0].party[0].hp).toBeGreaterThan(0);
  });
  it("a landing move pulls a flier down, and it loses the move it was up there for", async () => {
    const { one, singles } = await lab({
      moves: { soar: { power: 80, flags: ["protect"], charge: { message: "{name} flew up!", invulnerable: "air" } }, shot: { power: 20, flags: ["protect"], hitsInvulnerable: ["air"], onHitEffects: [{ type: "volatile", volatile: "downed" }] } },
      volatiles: { downed: { grounds: true, endsInvulnerable: ["air"], onlyIfAirborne: true, startMessage: "{name} fell!" } },
    });
    const b = singles([one("1", ["soar"])], [one("4", ["shot"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).locked).toBeNull();
    const lines = turn(b, [use(0)], [use(0)]);
    expect(lines.some((l) => l.includes("flew up"))).toBe(true); // it has to start again
  });
});

describe("healing that is blocked", () => {
  it("a wish that lands on a creature that can't be healed is lost without a word", async () => {
    const { one, singles } = await lab({
      moves: { wish: { category: "status", target: "self", onHitEffects: [{ type: "delayedHeal", percent: 0.5, turns: 2 }] }, bar: { category: "status", onHitEffects: [{ type: "volatile", volatile: "barred" }] } },
      volatiles: { barred: { duration: 5, blocksHealing: true } },
    });
    const wished = (foe: number) => {
      const b = singles([{ ...one("1", ["wish", "idle"]), hp: 10 }], [one("4", ["idle", "bar"])]);
      turn(b, [use(0)], [use(0)]);
      const lines = turn(b, [use(1)], [use(foe)]);
      return [active(b, 0).hp > 10, lines.some((l) => l.includes("came true"))];
    };
    expect([wished(0), wished(1)]).toEqual([[true, true], [false, false]]);
  });
});

describe("abilities that look at a move", () => {
  it("a crash counts as recoil, and a move can count as one with added effects without having any", async () => {
    const { one, singles } = await lab({
      moves: { leap: { power: 60, crashOnMiss: 0.5 }, order: { power: 60, boostedAsSecondary: true } },
      abilities: { rash: { basePower: [{ recoil: true, multiplier: 2 }] }, sheer: { basePower: [{ secondary: true, multiplier: 2 }], suppressSecondaries: true } },
    });
    const dealt = (move: string, ability: string) => {
      const b = singles([one("1", [move], { ability })], [one("4", ["idle"])]);
      turn(b, [use(0)], [use(0)]);
      return active(b, 1).maxHp - active(b, 1).hp;
    };
    for (const [move, ability] of [["leap", "rash"], ["order", "sheer"]]) expect(dealt(move, ability)).toBeGreaterThan(dealt(move, "none") * 1.7);
    expect([dealt("hit", "rash"), dealt("hit", "sheer")]).toEqual([dealt("hit", "none"), dealt("hit", "none")]);
  });
  it("a creature up in the air can't throw back what is laid on its side", async () => {
    const { one, singles } = await lab({
      moves: { soar: { power: 40, flags: ["protect"], charge: { message: "{name} flew up!", invulnerable: "air" } }, lay: { category: "status", target: "foeSide", flags: ["reflectable"], onHitEffects: [{ type: "setHazard", hazard: "shards" }] } },
      abilities: { mirror: { reflectsStatusMoves: true } },
    });
    const laid = (mine: string) => {
      const b = singles([one("1", ["idle", "soar"], { ability: "mirror" })], [one("4", ["lay"])]);
      turn(b, [use(mine === "soar" ? 1 : 0)], [use(0)]);
      return b.sides.map((s) => s.hazards.has("shards"));
    };
    expect([laid("idle"), laid("soar")]).toEqual([[false, true], [true, false]]);
  });
});
