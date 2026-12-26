import { describe, expect, it } from "vitest";
import type { MoveDef } from "../src/core/types";
import { active } from "./helpers";
import { at, lab, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const waltz = (stats: Record<string, number>, o: Partial<MoveDef> = {}): Partial<MoveDef> => ({ category: "status", target: "self", flags: ["dance", "snatch"], onHitEffects: [{ type: "stat", target: "self", stats }], ...o });
const PARTS = {
  moves: {
    waltz: waltz({ atk: 1 }), jig: waltz({ spe: 1 }),
    brood: { target: "self", storesDamage: { turns: 2, multiplier: 2 } } as Partial<MoveDef>,
    hush: { category: "status", target: "field", priority: 1, onHitEffects: [{ type: "setPseudo", pseudo: "hushed" }] } as Partial<MoveDef>,
    trade: { category: "status", onHitEffects: [{ type: "setAbility", mode: "swap" }] } as Partial<MoveDef>,
    barter: { category: "status", onHitEffects: [{ type: "swapItems" }] } as Partial<MoveDef>,
    encore: { category: "status", onHitEffects: [{ type: "volatile", volatile: "again" }] } as Partial<MoveDef>,
    grab: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "grabbing" }] } as Partial<MoveDef>,
    frenzy: { power: 40, rampage: true, rampageTurns: 3 } as Partial<MoveDef>,
    snack: { category: "status", target: "field", onHitEffects: [{ type: "eatBerries" }] } as Partial<MoveDef>,
    chew: { category: "status", target: "self", needsBerry: true, onHitEffects: [{ type: "eatBerries", ownOnly: true }] } as Partial<MoveDef>,
  },
  abilities: { dancer: { copiesDanceMoves: true }, stubborn: { locksMove: true }, clumsy: { klutz: true }, scary: { blocksFoeBerries: true } },
  items: { band: { lockMove: true }, sash: { lockMove: true }, fruit: { berry: true, pinchHeal: { amount: 20 } } },
  volatiles: { again: { locksLastMove: true, minTurns: 3, maxTurns: 3 }, grabbing: { snatches: true, duration: 1 } },
};
async function parts() {
  const l = await lab(PARTS as never);
  l.data.pseudo.set("hushed", { id: "hushed", name: "Hush", defaultTurns: 5, suppressesItems: true } as never);
  return l;
}

describe("locks on one move", () => {
  it("a move of several turns that such a lock stops is over", async () => {
    const { one, singles } = await parts();
    const b = singles([one("1", ["hit", "brood", "idle"], { item: "band" })], [one("4", ["hush", "idle"])]), me = active(b, 0);
    turn(b, [use(0)], [use(1)]);
    turn(b, [use(0)], [use(0)]);
    expect(turn(b, [use(1)], [use(1)])).toContain("Emberkit is storing energy!");
    expect(turn(b, [use(1)], [use(0)])).toEqual(expect.arrayContaining(["Hush ended.", "But it failed!"]));
    expect([me.locked, b.validMoves(me)]).toEqual([null, [0]]);
  });
  it("a new item starts without one, also if it is the same one again", async () => {
    const { one, singles } = await parts();
    const b = singles([one("1", ["hit", "idle", "touch"], { item: "band" })], [one("4", ["barter", "idle"])]), me = active(b, 0);
    turn(b, [use(0)], [use(1)]);
    expect(b.validMoves(me)).toEqual([0]);
    turn(b, [use(0)], [use(0)]); // taken away
    expect(b.validMoves(me)).toEqual([0, 1, 2]);
    turn(b, [use(2)], [use(0)]); // and given back
    expect([me.item, b.validMoves(me)]).toEqual(["band", [0, 1, 2]]);
  });
  it("an ability's lock and an item's lock are two things: each goes with what made it", async () => {
    const { one, singles } = await parts();
    const make = () => singles([one("1", ["hit", "idle", "touch"], { item: "band", ability: "stubborn" })], [one("4", ["trade", "barter", "idle"], { item: "sash" })]);
    let b = make();
    turn(b, [use(0)], [use(0)]); // the ability is gone, the item still holds it
    expect([active(b, 0).ability, b.validMoves(active(b, 0))]).toEqual(["none", [0]]);
    b = make();
    turn(b, [use(0)], [use(1)]); // another item of the kind, but the ability still holds it
    expect([active(b, 0).item, b.validMoves(active(b, 0))]).toEqual(["sash", [0]]);
    turn(b, [use(0)], [use(0)]); // the new item has seen that move used by now
    expect([active(b, 0).ability, b.validMoves(active(b, 0))]).toEqual(["none", [0]]);
  });
});

describe("copied dances", () => {
  it("one held to another move by its item tries and fails, at no cost in PP", async () => {
    const { one, singles } = await parts();
    const b = singles([one("1", ["idle", "waltz"], { ability: "dancer", item: "band" })], [one("4", ["waltz", "jig"])]), me = active(b, 0);
    expect(turn(b, [use(0)], [use(0)])).toEqual(expect.arrayContaining(["[dancer] Emberkit joined in the dance!", "Emberkit used waltz!", "But it failed!"]));
    expect([me.boosts.atk, me.ref.moves.map((m) => m.pp)]).toEqual([0, [9, 10]]);
  });
  it("one held to that same dance joins in", async () => {
    const { one, singles } = await parts();
    const b = singles([one("1", ["idle", "waltz"], { ability: "dancer", item: "band" })], [one("4", ["waltz", "jig"])]), me = active(b, 0);
    turn(b, [use(1)], [use(0)]);
    expect([me.boosts.atk, me.ref.moves.map((m) => m.pp)]).toEqual([2, [10, 9]]);
  });
  it("a dance copied before its own move doesn't count as its choice", async () => {
    const { one, singles } = await parts();
    const b = singles([one("4", ["hit", "idle"], { ability: "dancer", item: "band" })], [one("1", ["waltz", "jig"])]), me = active(b, 0);
    const hp = active(b, 1).hp;
    turn(b, [use(0)], [use(0)]);
    expect([me.boosts.atk, active(b, 1).hp < hp, b.validMoves(me)]).toEqual([1, true, [0]]);
    expect(turn(b, [use(0)], [use(1)])).toContain("But it failed!"); // now it has chosen
    expect(me.boosts.spe).toBe(0);
  });
  it("an encore or a rampage holds it back in the same way, a plain turn doesn't", async () => {
    const { one, singles } = await parts();
    const dance = (what: "encore" | "frenzy" | "idle") => {
      const b = singles([one("1", [what === "frenzy" ? "frenzy" : "idle", "hit"], { ability: "dancer" })], [one("4", ["waltz", "encore", "idle"])]), me = active(b, 0);
      turn(b, [use(0)], [use(what === "encore" ? 1 : 2)]);
      turn(b, [use(0)], [use(0)]);
      return [what, me.boosts.atk];
    };
    expect([dance("encore"), dance("frenzy"), dance("idle")]).toEqual([["encore", 0], ["frenzy", 0], ["idle", 1]]);
  });
  it("nobody copies a dance that was snatched", async () => {
    const { one, singles } = await parts();
    const b = singles([one("1", ["waltz"], { ability: "dancer" })], [one("4", ["grab", "idle"])]);
    const lines = turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).boosts.atk, active(b, 1).boosts.atk, lines.some((l) => l.includes("joined in"))]).toEqual([0, 1, false]);
  });
});

describe("berries eaten because a move says so", () => {
  it("are eaten whatever keeps items from working or berries from being eaten", async () => {
    const { one, singles } = await parts();
    for (const [mine, foes, hush] of [["clumsy", "none", false], ["none", "scary", false], ["none", "none", true]] as const) for (const how of ["snack", "chew"]) {
      const b = singles([one("1", [how], { item: "fruit", ability: mine })], [one("4", ["hush", "idle"], { ability: foes })]), me = active(b, 0);
      me.hp = 60;
      turn(b, [use(0)], [use(hush ? 0 : 1)]);
      expect([how, mine, foes, hush, me.item, me.hp]).toEqual([how, mine, foes, hush, null, 80]);
    }
  });
  it("not by one that is out of reach", async () => {
    const { one, doubles } = await lab({ ...PARTS, moves: { ...PARTS.moves, soar: { power: 60, charge: { message: "{name} flew up!", invulnerable: "air" } } } } as never);
    const b = doubles([one("1", ["soar"], { item: "fruit" }), one("2", ["idle"], { item: "fruit" })], [one("4", ["snack"]), one("3", ["idle"])]);
    turn(b, [use(0, 0, at(1)), use(0, 1)], [use(0), use(0, 1)]);
    expect([active(b, 0).item, active(b, 0, 1).item]).toEqual(["fruit", null]);
  });
});
