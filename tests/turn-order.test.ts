import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const up = (ls: number[]) => ls.every((x) => x >= 0) && ls.every((x, i) => !i || ls[i - 1] < x);

describe("the order of a turn", () => {
  it("a speed change counts at once for whoever hasn't moved yet", async () => {
    const { one, doubles } = await lab({ moves: { gust: { category: "status", target: "allySide", onHitEffects: [{ type: "setSideCondition", condition: "tailwind-gust" }] } } });
    const b = doubles([one("1", ["gust"]), one("4", ["idle"])], [one("3", ["idle"]), one("3", ["idle"])]);
    const log = turn(b, [use(0), use(0, 1)], [use(0), use(0, 1)]);
    const slow = active(b, 0, 1).name;
    expect(up(order(log, "used gust", `${slow} used idle`, "Foe"))).toBe(true);
  });
  it("whether a creature struggles is settled as the turn begins", async () => {
    const { one, singles } = await lab({ moves: { drain: { category: "status", onHitEffects: [{ type: "reducePp", amount: 10 }] } } });
    const b = singles([one("3", ["hit"])], [one("1", ["drain", "idle"])]);
    turn(b, [use(0)], [use(1)]);
    const log = turn(b, [use(0)], [use(0)]); // it had PP when it chose
    expect(log.some((l) => /no PP/i.test(l))).toBe(true);
    expect(active(b, 0).ref.moves[0].pp).toBe(0);
    const next = turn(b, [use(0)], [use(1)]);
    expect(next.some((l) => l.includes(`used ${b.fallbackMove.name}`))).toBe(true);
  });
  it("end of the turn: each condition has its place, and runs out instead of acting on its last turn", async () => {
    const { one, singles } = await lab({
      moves: { both: { category: "status", target: "self", onHitEffects: [{ type: "volatile", volatile: "late" }, { type: "volatile", volatile: "early" }] } },
      volatiles: {
        early: { duration: 2, turnEnd: 6, residual: { damagePercent: 0.1, message: "early acts" }, endMessage: "early is over" },
        late: { duration: 5, turnEnd: 12, residual: { damagePercent: 0.1, message: "late acts" } },
      },
    });
    const b = singles([one("1", ["both", "idle"])], [one("4", ["idle"])]);
    active(b, 0).status = "brn";
    const first = turn(b, [use(0)], [use(0)]);
    expect(up(order(first, "early acts", "burn", "late acts"))).toBe(true);
    const second = turn(b, [use(1)], [use(0)]);
    expect(second.some((l) => l.includes("early acts"))).toBe(false);
    expect(up(order(second, "early is over", "burn", "late acts"))).toBe(true);
  });
  it("everyone taken down by one move faints before anything else happens", async () => {
    const { one, doubles } = await lab({ moves: { quake: { power: 200, target: "allAdjacentFoes" } } });
    const b = doubles([one("1", ["quake"]), one("1", ["idle"])], [one("3", ["idle"], { level: 5 } as never), one("3", ["idle"], { level: 5 } as never), one("4", ["idle"])]);
    for (const s of [0, 1]) active(b, 1, s).hp = 1;
    const log = turn(b, [use(0), use(0, 1)], [use(0), use(0, 1)]);
    const f = log.map((l, i) => (l.includes("fainted") ? i : -1)).filter((i) => i >= 0);
    expect(f).toHaveLength(2);
    expect(f[1] - f[0]).toBe(1);
  });
  it("a creature that has to recharge loses exactly its next turn, also if it couldn't have acted", async () => {
    const { one, singles } = await lab({ moves: { nova: { power: 20, recharge: true }, zap: { category: "status", onHitEffects: [{ type: "volatile", volatile: "flinch" }], priority: 3 } } });
    const b = singles([one("1", ["nova", "idle"])], [one("4", ["idle", "zap"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).volatiles.has("recharge")).toBe(true);
    turn(b, [use(1)], [use(1)]);
    expect(active(b, 0).volatiles.has("recharge")).toBe(false);
    expect(turn(b, [use(1)], [use(0)]).some((l) => l.includes("used idle") && !l.includes("Foe"))).toBe(true);
  });
  it("once a Choice lock's move is out of PP only the move of last resort is left", async () => {
    const { one, singles } = await lab({ items: { band: { lockMove: true } } });
    const b = singles([one("1", ["hit", "quick"], { item: "band" })], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(b.validMoves(active(b, 0))).toEqual([0]);
    active(b, 0).ref.moves[0].pp = 0;
    expect(b.validMoves(active(b, 0))).toEqual([]);
    expect(turn(b, [use(1)], [use(0)]).some((l) => l.includes(`used ${b.fallbackMove.name}`))).toBe(true);
  });
  it("a revived creature in its own place comes in afresh and sits the turn out", async () => {
    const { one, doubles } = await lab({
      moves: { back: { category: "status", target: "self", onHitEffects: [{ type: "revive", percent: 0.5 }], priority: -1 }, strike: { power: 200, priority: 2 } },
      abilities: { hello: { onSwitchIn: { selfStats: { spe: 1 } } } },
    });
    const b = doubles([one("1", ["back"]), one("3", ["idle"], { ability: "hello" })], [one("4", ["idle"]), one("4", ["strike"])]);
    const c = active(b, 0, 1);
    c.hp = 1; c.status = "brn"; c.boosts.atk = 4; c.boosts.spe = 0; c.volatiles.set("confusion", 3);
    const log = turn(b, [use(0), use(0, 1)], [use(0), use(0, 1, at(0, 1))]);
    expect(order(log, "fainted", "was revived")[0]).toBeLessThan(order(log, "was revived")[0]);
    expect(b.sides[0].active[1]).toBe(c);
    expect(c.hp).toBe(Math.floor(c.maxHp / 2));
    expect([c.status, c.boosts.atk, c.boosts.spe, c.volatiles.size]).toEqual([null, 0, 1, 0]);
    expect(log.some((l) => l.startsWith(`${c.name} used`))).toBe(false);
    expect(b.pendingReplacements(0)).toEqual([]);
  });
});
