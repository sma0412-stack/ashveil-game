import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

/** opts.asksWhoComesIn: the turn stops for the player to say who comes in, and goes on from there. */
const asks = { asksWhoComesIn: true };
const parts = {
  moves: {
    pivot: { power: 20, flags: ["protect"], onHitEffects: [{ type: "selfSwitch" }] },
    pass: { category: "status", target: "self", onHitEffects: [{ type: "selfSwitch", passBoosts: true }] },
    chase: { power: 40, flags: ["protect"], hitsSwitchingTarget: true },
    growl: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] },
    boast: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { spa: 2 } }] },
  },
  items: { button: { ejectOnHit: true }, pack: { ejectOnStatDrop: true } },
  abilities: { timid: { switchOutBelow: 0.5 }, scare: { onSwitchIn: { foeStats: { atk: -1 } } } },
} as Parameters<typeof lab>[0];

describe("who comes in, in the middle of a turn", () => {
  it("after a switching move: the turn waits, then goes on with the foe's move", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([one("1", ["pivot"]), one("2", ["idle"]), one("3", ["idle"])], [one("4", ["touch"])], asks);
    const first = turn(b, [use(0)], [use(0)]);
    expect(first.some((l) => l.includes("used touch"))).toBe(false);
    expect([b.pendingReplacements(0), b.pendingReplacements(1), b.benchFor(0)]).toEqual([[0], [], [1, 2]]);
    expect(active(b, 0)).toBe(b.sides[0].party[0]); // it is still there while the question is open
    expect(() => b.replace(0, 0, 0)).toThrow();
    b.replace(0, 0, 2);
    expect(b.pendingReplacements(0)).toEqual([]);
    expect(active(b, 0)).toBe(b.sides[0].party[2]);
    expect(active(b, 0).hp).toBeLessThan(active(b, 0).maxHp); // it took the foe's move
    expect(b.sides[0].party[0].hp).toBe(b.sides[0].party[0].maxHp);
    turn(b, [use(0)], [use(0)]);
    expect(b.turn).toBe(2);
  });
  it("without the question the first creature able to fight comes in, or the one named with the move", async () => {
    const { one, singles } = await lab(parts);
    const party = () => [one("1", ["pivot"]), one("2", ["idle"]), one("3", ["idle"])];
    const b = singles(party(), [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0)).toBe(b.sides[0].party[1]);
    const c = singles(party(), [one("4", ["idle"])], asks);
    turn(c, [{ ...use(0), switchTo: 2 }], [use(0)]);
    expect(active(c, 0)).toBe(c.sides[0].party[2]);
  });
  it("the foe is never asked, and nobody is when there is nobody to come in", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([one("1", ["pivot"])], [one("4", ["pivot"]), one("2", ["idle"])], asks);
    turn(b, [use(0)], [use(0)]);
    expect([b.pendingReplacements(0), active(b, 1) === b.sides[1].party[1], b.awaiting]).toEqual([[], true, null]);
  });
  it("Baton Pass hands its boosts to whoever is picked", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([one("4", ["boast", "pass"]), one("2", ["idle"]), one("3", ["idle"])], [one("4", ["idle"])], asks);
    turn(b, [use(0)], [use(0)]);
    turn(b, [use(1)], [use(0)]);
    b.replace(0, 0, 2);
    expect([active(b, 0) === b.sides[0].party[2], active(b, 0).boosts.spa]).toEqual([true, 2]);
  });
  it("an Eject Button, an Eject Pack and an ability that flees ask too", async () => {
    const { one, singles } = await lab(parts);
    for (const [o, foe] of [[{ item: "button" }, "touch"], [{ item: "pack" }, "growl"], [{ ability: "timid" }, "touch"]] as const) {
      const me = one("1", ["idle"], o);
      if ("ability" in o) me.hp = Math.floor(active(singles([me], [one("4", ["idle"])]), 0).maxHp / 2) + 1;
      const b = singles([me, one("2", ["idle"]), one("3", ["idle"])], [one("4", [foe])], asks);
      turn(b, [use(0)], [use(0)]);
      expect(b.pendingReplacements(0)).toEqual([0]);
      b.replace(0, 0, 2);
      expect([active(b, 0) === b.sides[0].party[2], b.pendingReplacements(0)]).toEqual([true, []]);
    }
  });
  it("Pursuit strikes as the creature leaves, so after the choice; if it falls, the choice is asked again at the end of the turn", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([{ ...one("1", ["pivot"]), hp: 5 }, one("2", ["idle"]), one("3", ["idle"])], [one("4", ["chase"])], asks);
    const lines = turn(b, [use(0)], [use(0)]);
    expect(lines.some((l) => l.includes("used chase"))).toBe(false);
    b.replace(0, 0, 2);
    expect(b.sides[0].party[0].fainted).toBe(true);
    expect([b.pendingReplacements(0), active(b, 0) === b.sides[0].party[0]]).toEqual([[0], true]);
    b.replace(0, 0, 1);
    expect([active(b, 0) === b.sides[0].party[1], b.pendingReplacements(0)]).toEqual([true, []]);
  });
  it("in doubles one question comes after the other, and the rest of the turn keeps its order", async () => {
    const { one, doubles } = await lab(parts);
    const b = doubles([one("1", ["pivot"]), one("1", ["pivot"]), one("2", ["idle"]), one("3", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])], asks);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1, at(1, 1))], [use(0), use(0, 1)]);
    const [slot] = b.pendingReplacements(0);
    b.replace(0, slot, 3);
    expect(b.pendingReplacements(0)).toEqual([1 - slot]);
    expect(b.benchFor(0)).toEqual([slot, 2]); // the first to leave could come straight back in
    b.replace(0, 1 - slot, 2);
    expect([active(b, 0, slot) === b.sides[0].party[3], active(b, 0, 1 - slot) === b.sides[0].party[2]]).toEqual([true, true]);
    const lines = b.log.slice(b.log.findIndex((l) => l.includes("Turn 1")));
    expect(order(lines, "used idle").every((i) => i > 0)).toBe(true);
  });
  it("as the battle begins and at the end of a turn", async () => {
    const { one, singles } = await lab({ ...parts, volatiles: { leak: { residual: { percent: 0.2 }, turnEnd: 10 } } as never });
    const b = singles([one("1", ["idle"], { item: "pack" }), one("2", ["idle"]), one("3", ["idle"])], [one("4", ["idle"], { ability: "scare" })], asks);
    expect(b.pendingReplacements(0)).toEqual([0]);
    b.replace(0, 0, 2);
    expect([active(b, 0) === b.sides[0].party[2], active(b, 0).boosts.atk, b.turn]).toEqual([true, 0, 0]);
    const c = singles([{ ...one("1", ["idle"], { ability: "timid" }), status: "psn" }, one("2", ["idle"]), one("3", ["idle"])], [one("4", ["idle"])], asks);
    active(c, 0).hp = Math.floor(active(c, 0).maxHp / 2) + 1;
    const lines = turn(c, [use(0)], [use(0)]);
    expect(lines.at(-1)).toContain("retreated!");
    expect(c.pendingReplacements(0)).toEqual([0]);
    c.replace(0, 0, 1);
    expect([active(c, 0) === c.sides[0].party[1], c.pendingReplacements(0)]).toEqual([true, []]);
  });
});
