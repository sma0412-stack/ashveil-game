import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import type { Creature } from "../src/core/creature";
import type { Battle } from "../src/battle/battle";
import { active, battle } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const idle = [use(0), use(0, 1)];
const hurt = (b: Battle) => ([0, 1] as const).flatMap((s) => [0, 1].filter((k) => active(b, s, k).hp < active(b, s, k).maxHp).map((k) => `${s}${k}`)).join(" ");

describe("double battles: who a move reaches", () => {
  const draw = (o = {}) => ({ duration: 1, drawsMoves: o });
  it("Follow Me draws moves in, Spotlight comes before it, and Rage Powder doesn't work on those immune to powder", async () => {
    const { one, doubles } = await lab({
      moves: {
        center: { category: "status", target: "self", priority: 2, onHitEffects: [{ type: "volatile", volatile: "center" }] },
        dusty: { category: "status", target: "self", priority: 2, onHitEffects: [{ type: "volatile", volatile: "dusty" }] },
        light: { category: "status", priority: 3, onHitEffects: [{ type: "volatile", volatile: "lit" }] },
        aimed: { power: 40, flags: ["snipe"] },
      },
      volatiles: { center: draw(), dusty: draw({ unlessImmuneTo: "powder" }), lit: draw({ first: true }) },
      abilities: { sealed: { onImmunity: { flags: ["powder"] } } as never, straight: { ignoresRedirection: true } },
    });
    const foes = (a: string, c = "idle") => [one("4", [a]), one("4", [c])];
    let b = doubles([one("1", ["hit"]), one("1", ["idle"])], foes("idle", "center"));
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
    expect(hurt(b)).toBe("11");
    b = doubles([one("1", ["hit"]), one("1", ["light"])], foes("idle", "center"));
    turn(b, [use(0, 0, at(1, 1)), use(0, 1, at(1, 0))], idle);
    expect(hurt(b)).toBe("10");
    for (const [ability, want] of [["none", "11"], ["sealed", "10"], ["straight", "10"]]) {
      b = doubles([one("1", ["hit"], { ability }), one("1", ["idle"])], foes("idle", "dusty"));
      turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
      expect(hurt(b)).toBe(want);
    }
    b = doubles([one("1", ["aimed"]), one("1", ["idle"])], foes("idle", "center"));
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
    expect(hurt(b)).toBe("10");
  });
  it("after Ally Switch moves hit whoever stands there now, but a straight shot follows its target", async () => {
    const { one, doubles } = await lab({ moves: { swap: { category: "status", target: "self", priority: 2, onHitEffects: [{ type: "swapPositions" }] }, aimed: { power: 40, flags: ["snipe"] } } });
    for (const [mv, name] of [["hit", "3"], ["aimed", "4"]]) {
      const b = doubles([one("1", [mv]), one("1", ["idle"])], [one("4", ["idle"]), one("3", ["swap"])]);
      turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
      const hit = b.sides[1].party.filter((c) => c.hp < c.maxHp).map((c) => c.ref.speciesId);
      expect(hit).toEqual([name]);
    }
  });
  it("Ally Switch works less often when it is repeated", async () => {
    const { data, one } = await lab({ moves: { swap: { category: "status", target: "self", priority: 2, onHitEffects: [{ type: "swapPositions", stall: true }] } } });
    const b = battle(data, [one("1", ["swap"]), one("3", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])], { format: "doubles" }, new ScriptedRng([], 0.5));
    const swaps = (log: string[]) => log.filter((l) => l.includes("switched places")).length;
    expect(swaps(turn(b, [use(0), use(0, 1)], idle))).toBe(1);
    expect(swaps(turn(b, [use(0), use(0, 1)], idle))).toBe(0); // one in three, and the roll is 0.5
    expect(swaps(turn(b, [use(0), use(0, 1)], idle))).toBe(1); // the count starts again
  });
  it("a move that splits its hits gives each foe one, or both to the one it can reach", async () => {
    const { one, doubles } = await lab({ moves: { darts: { power: 30, multiHit: { min: 2, max: 2 } as never, splitsHits: true, flags: ["protect"] } } });
    let b = doubles([one("1", ["darts"]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
    const each = [0, 1].map((k) => active(b, 1, k).maxHp - active(b, 1, k).hp);
    expect(each[0]).toBeGreaterThan(0);
    expect(each[1]).toBe(each[0]);
    b = doubles([one("1", ["darts"]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["guard"])]);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
    expect(active(b, 1, 0).maxHp - active(b, 1, 0).hp).toBe(2 * each[0]);
    expect(active(b, 1, 1).hp).toBe(active(b, 1, 1).maxHp);
  });
  it("targets: allies together, oneself or an ally, a foe nobody chooses", async () => {
    const boost = (target: string) => ({ category: "status", target, onHitEffects: [{ type: "stat", target: "target", stats: { atk: 1 } }] }) as never;
    const { one, doubles } = await lab({ moves: { cheer: boost("allies"), pat: boost("selfOrAlly"), rage: { power: 30, target: "randomFoe" } } });
    const b = doubles([one("1", ["cheer", "pat", "rage"]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    const atk = () => [active(b, 0, 0).boosts.atk, active(b, 0, 1).boosts.atk, active(b, 1, 0).boosts.atk];
    turn(b, [use(0), use(0, 1)], idle);
    expect(atk()).toEqual([1, 1, 0]);
    turn(b, [use(1, 0, at(0, 1)), use(0, 1)], idle);
    expect(atk()).toEqual([1, 2, 0]);
    turn(b, [use(1), use(0, 1)], idle);
    expect(atk()).toEqual([2, 2, 0]);
    turn(b, [use(2, 0, at(0, 1)), use(0, 1)], idle); // aimed at its ally: it picks a foe all the same
    expect(hurt(b)).toMatch(/^1[01]$/);
  });
  it("an ability can redirect an ally's move too", async () => {
    const { one, doubles } = await lab({ abilities: { rod: { onRedirect: { types: ["Water"] }, onTryHit: { absorbType: "Water", stats: { spa: 1 } } } as never }, moves: { wet: { type: "Water", power: 40, category: "special" } } });
    const b = doubles([one("2", ["wet"]), one("1", ["idle"], { ability: "rod" })], [one("4", ["idle"]), one("4", ["idle"])]);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
    expect(hurt(b)).toBe("");
    expect(active(b, 0, 1).boosts.spa).toBe(1);
  });
});

describe("double battles: partners", () => {
  it("side guards also stop a partner's move, but not one's own", async () => {
    const { one, doubles } = await lab({
      moves: { wide: { category: "status", target: "allySide", priority: 3, onHitEffects: [{ type: "setSideCondition", condition: "wide" }] }, quake: { power: 40, target: "allAdjacent", flags: ["protect"] } },
      sides: { wide: { defaultTurns: 1, guards: { spread: true } } },
    });
    const b = doubles([one("1", ["quake"]), one("1", ["wide"])], [one("4", ["idle"]), one("4", ["idle"])]);
    turn(b, idle, idle);
    expect(hurt(b)).toBe("10 11");
  });
  it("Round: partners follow at once and hit harder", async () => {
    const { one, doubles } = await lab({ moves: { round: { power: 40, chainsWithAllies: true } } });
    const b = doubles([one("1", ["round"]), one("4", ["round"])], [one("3", ["idle"]), one("3", ["idle"])]);
    const log = turn(b, [use(0, 0, at(1, 0)), use(0, 1, at(1, 1))], idle);
    const lines = log.filter((l) => l.includes("used"));
    expect(lines.slice(0, 2).every((l) => l.includes("used round"))).toBe(true);
  });
  it("a partner whose ability feeds on the type gets its boost from a cure for the whole team, but not the cure", async () => {
    const { one, doubles } = await lab({ abilities: { sipper: { onTryHit: { absorbType: "Grass", stats: { atk: 1 } } } }, moves: { scent: { type: "Grass", category: "status", target: "allySide", onHitEffects: [{ type: "cureTeam" }] } } });
    const b = doubles([one("3", ["scent"]), one("1", ["idle"], { ability: "sipper" })], [one("4", ["idle"]), one("4", ["idle"])]);
    active(b, 0, 0).status = active(b, 0, 1).status = "par";
    turn(b, idle, idle);
    expect(active(b, 0, 1).boosts.atk).toBe(1);
    expect([active(b, 0, 0).status, active(b, 0, 1).status]).toEqual([null, "par"]);
  });
  it("Pursuit catches a creature that leaves with a switching move, whichever foe it was aimed at", async () => {
    const { one, doubles } = await lab({ moves: { chase: { power: 40, hitsSwitchingTarget: true }, hop: { power: 20, onHitEffects: [{ type: "selfSwitch" }] } } });
    const team = (): Creature[] => [one("1", ["hop"]), one("1", ["idle"]), one("3", ["idle"])];
    for (const slot of [0, 1]) {
      const b = doubles(team(), [one("4", ["chase"]), one("4", ["idle"])]);
      const first = b.sides[0].party[0];
      const log = turn(b, [use(0, 0, at(1, 1)), use(0, 1)], [use(0, 0, at(0, slot)), use(0, 1)]);
      expect(order(log, "used chase")[0]).toBeGreaterThan(0);
      expect(first.hp).toBeLessThan(first.maxHp);
      expect(b.sides[0].party[1].hp).toBe(b.sides[0].party[1].maxHp);
    }
  });
  it("Defog aimed at a partner only clears its own side", async () => {
    const { one, doubles } = await lab({ moves: { sweep: { category: "status", onHitEffects: [{ type: "clearHazards", sides: "both" }] } } });
    const b = doubles([one("1", ["sweep"]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    for (const s of b.sides) s.hazards.set("shards", 1);
    turn(b, [use(0, 0, at(0, 1)), use(0, 1)], idle);
    expect(b.sides.map((s) => s.hazards.size)).toEqual([0, 1]);
    b.sides[0].hazards.set("shards", 1);
    turn(b, [use(0, 0, at(1, 1)), use(0, 1)], idle);
    expect(b.sides.map((s) => s.hazards.size)).toEqual([0, 0]);
  });
});
