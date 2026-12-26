import { beforeAll, describe, expect, it } from "vitest";
import { chooseActions } from "../src/battle/ai";
import type { Battle } from "../src/battle/battle";
import { expertActions, fork, ponder, ponderAll, think } from "../src/battle/expert";
import { copyTree } from "../src/core/copy";
import { ScriptedRng, SeededRng } from "../src/core/rng";
import type { GameData } from "../src/core/data";
import { active, battle, fixtureData, mon } from "./helpers";
import { lab } from "./lab";

let data: GameData;
beforeAll(async () => { data = await fixtureData(); });

/** Everything both battles lead to that isn't plain: what they have in common by mistake would let a try-out change the real one. */
function thingsOf(b: Battle, skip: Set<string>): Set<object> {
  const out = new Set<object>(), walk = (v: unknown, key = "") => {
    if (typeof v !== "object" || v === null || skip.has(key) || out.has(v)) return;
    out.add(v);
    if (v instanceof Map) for (const [k, w] of v) { walk(k); walk(w); }
    else if (v instanceof Set || Array.isArray(v)) for (const w of v) walk(w);
    else for (const [k, w] of Object.entries(v)) walk(w, k);
  };
  walk(b);
  return out;
}

describe("copyTree", () => {
  it("copies each thing once, keeps rings and classes, and leaves shared properties alone", () => {
    class Node { next: Node | null = null; list = [1, 2]; data = { big: true }; get two() { return this.list.length; } }
    const a = new Node(), b = new Node();
    a.next = b; b.next = a;
    const c = copyTree({ a, again: a, map: new Map([[a, "x"]]), set: new Set([b]) }, new Set(["data"]));
    expect(c.a).not.toBe(a);
    expect(c.again).toBe(c.a);
    expect(c.a.next!.next).toBe(c.a);
    expect(c.a.two).toBe(2);
    expect(c.a.data).toBe(a.data);
    expect(c.a.list).not.toBe(a.list);
    expect(c.map.get(c.a)).toBe("x");
    expect(c.set.has(c.a.next!)).toBe(true);
  });
});

describe("the expert opponent", () => {
  const fight = (seed = 7) => battle(data, [mon(data, "1"), mon(data, "4")], [mon(data, "4"), mon(data, "3")], {}, new SeededRng(seed));

  it("tries things out on a copy that shares nothing that changes, and leaves the real battle alone", () => {
    const b = fight(), f = fork(b, 1);
    const constant = new Set(["data", "opts", "boss", "trainer", "rng", "observer", "hooksOverlay", "gassed", "fieldHooksCache", "fieldHeldCache", "partsCache", "roleCache", "crested", "hooksThen", "log", "book", "stats", "evs", "ivs", "bagCrests"]);
    const mine = thingsOf(b, constant);
    for (const x of thingsOf(f, constant)) if (mine.has(x)) throw new Error("shared: " + JSON.stringify(x).slice(0, 80));
    const before = JSON.stringify([b.sides.map((s) => s.party.map((c) => [c.ref, c.boosts, [...c.volatiles]])), b.log.length]);
    for (let i = 0; i < 5 && !f.ended; i++) f.runTurn(chooseActions(f, 0, 2), chooseActions(f, 1, 2));
    expect(JSON.stringify([b.sides.map((s) => s.party.map((c) => [c.ref, c.boosts, [...c.volatiles]])), b.log.length])).toBe(before);
  });

  it("chooses the same again for the same battle, whether it thinks in one go or bit by bit", () => {
    const once = expertActions(fight(), 1), b = fight(), t = ponderAll(b, 1, 3);
    expect(t).toHaveLength(1);
    let steps = 0;
    while (!think(t[0])) steps++;
    expect(steps).toBeGreaterThan(5);
    expect(chooseActions(b, 1, 3, undefined, t)).toEqual(once);
    expect(expertActions(fight(), 1)).toEqual(once);
  });

  it("only trainers of tier 3 think ahead", () => {
    expect(ponderAll(fight(), 1, 2)).toEqual([]);
  });

  it("takes the knock-out instead of a move the target is immune to or one that does less", async () => {
    const x = await lab({ moves: { small: { power: 20 }, big: { power: 120 }, useless: { type: "Earth", power: 200 } } });
    const b = x.singles([x.one("5", ["small"])], [x.one("5", ["useless", "small", "big"])]);
    active(b, 0).hp = Math.floor(active(b, 0).maxHp * 0.3);
    expect(chooseActions(b, 1, 3)[0]).toMatchObject({ kind: "move", moveIndex: 2 });
  });

  it("two partners finish off two foes in one turn", async () => {
    const x = await lab({ moves: { big: { power: 120 } } });
    const b = x.doubles([x.one("5", ["hit"]), x.one("5", ["hit"])], [x.one("5", ["big"]), x.one("5", ["big"])]);
    for (const c of b.sides[0].active) c!.hp = 10;
    b.runTurn(chooseActions(b, 0, 1), chooseActions(b, 1, 3));
    expect(b.winner).toBe(1);
  });

  it("has one choice only: takes it without thinking", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "4", 50, { moves: [mon(data, "4").moves[0].id] })], {}, new SeededRng(3));
    const t = ponder(b, 1);
    expect(t.mine).toHaveLength(1);
    expect(think(t)).toBe(true);
  });
});
