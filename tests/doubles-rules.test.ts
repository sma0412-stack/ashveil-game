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
    // aimed at an ally that has gone down, it turns to the foes; an ordinary move finds nobody
    for (const [mv, hit] of [["darts", "10 11"], ["hit", ""]]) {
      b = doubles([one("1", [mv]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
      active(b, 0, 1).hp = 0;
      b.useMove(active(b, 0), use(0, 0, at(0, 1)));
      expect(hurt(b).replace("01", "").trim()).toBe(hit);
    }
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
  it("a thief that hits several takes from the fastest one with something to take, also if it went down", async () => {
    const { one, doubles } = await lab({ moves: { sweep: { power: 30, target: "allAdjacentFoes", flags: ["protect"] } }, abilities: { thief: { stealsOnHit: true } }, items: { charm: {}, stone: {} } });
    for (const [slow, fast, taken] of [["charm", "stone", "stone"], ["charm", undefined, "charm"], [undefined, undefined, null]] as const) {
      const b = doubles([one("1", ["sweep"], { ability: "thief" }), one("4", ["idle"])], [one("4", ["idle"], { item: slow }), one("2", ["idle"], { item: fast })]);
      active(b, 1, 1).hp = 1;
      turn(b, idle, idle);
      expect([active(b, 0).item, active(b, 0).hp]).toEqual([taken, active(b, 0).maxHp]);
      expect(b.sides[1].party.map((c) => c.item)).toEqual([fast ? slow : null, null]);
    }
  });
  it("Grudge answers a partner's hit too, Destiny Bond only a foe's", async () => {
    const { one, doubles } = await lab({ volatiles: { spite: { faintDrainsPp: true }, bond: { faintTakesAttacker: true } } });
    for (const [vol, side, hit] of [["spite", 0, true], ["spite", 1, true], ["bond", 0, false], ["bond", 1, true]] as const) {
      const b = doubles([one("2", ["quick"]), one("4", ["idle"])], [one("2", ["quick"]), one("4", ["idle"])]);
      const victim = active(b, 0, 1), by = active(b, side, 0);
      victim.hp = 1;
      victim.volatiles.set(vol, 1);
      turn(b, side === 0 ? [use(0, 0, at(0, 1)), use(0, 1)] : [], side === 1 ? [use(0, 0, at(0, 1)), use(0, 1)] : []);
      expect([vol, side, victim.fainted, vol === "spite" ? by.ref.moves[0].pp === 0 : by.fainted]).toEqual([vol, side, true, hit]);
    }
  });
  it("an ability that copies its partner's stat changes copies the lack of them too", async () => {
    const { one, doubles } = await lab({ abilities: { twin: { onSwitchIn: { copyAllyBoosts: true } } } });
    const b = doubles([one("1", ["idle"], { ability: "twin" }), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    const [me, pal] = [active(b, 0, 0), active(b, 0, 1)];
    const copied = () => { const n = b.log.length; b.runSwitchInAbility(me); return b.log.length > n; };
    me.boosts.atk = 2;
    expect([copied(), me.boosts.atk]).toEqual([true, 0]);
    expect(copied()).toBe(false); // nothing left to copy
    pal.boosts.def = -1;
    expect([copied(), me.boosts.def]).toEqual([true, -1]);
  });
  it("Infiltrator goes past its own side's screens when it hits its partner", async () => {
    const { one, doubles } = await lab({ sides: { ward: { blocksStatDrops: true, damageReduction: { category: "any", multiplier: 0.5 } } }, abilities: { sneaky: { infiltrator: true } }, moves: { sap: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } } });
    const run = (ability: string) => {
      const b = doubles([one("1", ["hit", "sap"], { ability }), one("4", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
      b.sides[0].conditions.set("ward", 9);
      const pal = active(b, 0, 1);
      for (const m of [0, 1]) turn(b, [use(m, 0, at(0, 1)), use(0, 1)], idle);
      return [pal.maxHp - pal.hp, pal.boosts.atk];
    };
    const [held, past] = [run("none"), run("sneaky")];
    expect(past[0]).toBeGreaterThan(held[0] * 1.4);
    expect([held[1], past[1]]).toEqual([0, 0]); // what else guards the side still does
  });
  it("a partner's guard keeps a hazard from poisoning those it covers", async () => {
    const { data, one, doubles } = await lab({ abilities: { veil: { allyGuard: { types: ["Grass"] } } } });
    data.hazards.set("fumes", { id: "fumes", name: "fumes", maxLayers: 2, groundedOnly: true, kind: "status", statusByLayer: ["psn", "tox"] } as never);
    const comesIn = (species: string, ability: string) => {
      const b = doubles([one("4", ["idle"]), one("1", ["idle"], { ability }), one(species, ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
      b.sides[0].hazards.set("fumes", 1);
      turn(b, [{ kind: "switch", slot: 0, partyIndex: 2 }, use(0, 1)], idle);
      return active(b, 0, 0).status;
    };
    expect([comesIn("3", "none"), comesIn("3", "veil"), comesIn("2", "veil")]).toEqual(["psn", null, "psn"]);
  });
});
describe("double battles: a creature's own turn", () => {
  it("one that is dragged out loses its move, also if it is dragged back in", async () => {
    const { one, doubles } = await lab({ moves: { gust: { category: "status", onHitEffects: [{ type: "forceSwitch" }] } } });
    const b = doubles([one("1", ["idle"]), one("4", ["hit"]), one("3", ["idle"])], [one("1", ["gust"]), one("2", ["gust"])]);
    const slow = active(b, 0, 1);
    const lines = turn(b, [use(0), use(0, 1, at(1, 0))], [use(0, 0, at(0, 1)), use(0, 1, at(0, 1))]);
    expect(active(b, 0, 1).ref).toBe(slow.ref);
    expect(lines.filter((l) => l.includes("was dragged out")).length).toBe(2);
    expect(lines.some((l) => l.includes("used hit"))).toBe(false);
  });
  it("joining in a dance doesn't spare a creature the turn it has to rest", async () => {
    const { one, doubles } = await lab({
      abilities: { joiner: { copiesDanceMoves: true } },
      moves: { waltz: { category: "status", target: "self", flags: ["dance"], onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }] }, blast: { power: 20, recharge: true } },
    });
    const b = doubles([one("4", ["blast", "hit"], { ability: "joiner" }), one("1", ["idle", "waltz"])], [one("4", ["idle"]), one("4", ["idle"])]);
    const me = active(b, 0, 0);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], idle);
    const resting = turn(b, [use(1, 0, at(1, 0)), use(1, 1)], idle);
    expect(resting.filter((l) => l.includes("must recharge")).length).toBe(2);
    expect([resting.some((l) => l.includes("used hit")), me.boosts.atk]).toEqual([false, 0]);
    expect(turn(b, [use(1, 0, at(1, 0)), use(1, 1)], idle).some((l) => l.includes("used hit"))).toBe(true);
    expect(me.boosts.atk).toBe(1);
  });
});
describe("double battles: help for a partner", () => {
  it("reaches it wherever it is, unlike other moves", async () => {
    const { one, doubles } = await lab({
      moves: {
        dig: { power: 80, charge: { message: "{name} dug in!", invulnerable: "ground" } },
        cheer: { category: "status", target: "ally", hitsInvulnerable: ["ground"], onHitEffects: [{ type: "volatile", volatile: "cheered" }] },
        nudge: { category: "status", target: "ally", onHitEffects: [{ type: "volatile", volatile: "cheered" }] },
      },
      volatiles: { cheered: { startMessage: "{name} is ready to go!" } },
    });
    const cheered = (move: string) => {
      const b = doubles([one("1", ["dig"]), one("4", [move])], [one("2", ["idle"]), one("2", ["idle"])]);
      return turn(b, [use(0, 0, at(1, 0)), use(0, 1, at(0, 0))], idle).includes("Emberkit is ready to go!");
    };
    expect([cheered("cheer"), cheered("nudge")]).toEqual([true, false]);
  });
});
