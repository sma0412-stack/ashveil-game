import { describe, expect, it } from "vitest";
import { expForLevel, gainExp, replaceMove } from "../src/core/creature";
import { battle, fixtureData, mon } from "./helpers";

describe("learning a fifth move", () => {
  it("is offered instead of overwriting a move", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 9, { moves: ["7", "1", "16", "2"] });
    const before = c.moves.map((m) => m.id);
    const r = gainExp(data, c, expForLevel(10) - c.exp, 100);
    expect(r.levelsGained).toBe(1);
    expect(r.learned).toEqual([]);
    expect(r.offered).toEqual(["4"]);
    expect(c.moves.map((m) => m.id)).toEqual(before);
    expect(replaceMove(data, c, 2, "4")).toBe(true);
    expect(c.moves.map((m) => m.id)).toEqual(["7", "1", "4", "2"]);
    expect(replaceMove(data, c, 0, "4")).toBe(false); // already known
  });
  it("is learned straight away with a free slot", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 9, { moves: ["7", "1"] });
    const r = gainExp(data, c, expForLevel(10) - c.exp, 100);
    expect(r.learned).toEqual(["4"]);
    expect(r.offered).toEqual([]);
  });
});

describe("learning a move mid-battle", () => {
  it("the offer is recorded before its line, so the battle UI can ask as the line is shown", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 9, { moves: ["7", "1", "16", "2"] });
    c.exp = expForLevel(10) - 1;
    const foe = mon(data, "3", 5);
    foe.hp = 1;
    const b = battle(data, [c], [foe], { wild: true, levelCap: 100 });
    const seen: number[] = [];
    b.observer = (line) => { if (/wants to learn/.test(line)) seen.push(b.moveOffers.length); };
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 1 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(c.level).toBe(10);
    expect(seen).toEqual([1]);
    expect(b.moveOffers[0]).toEqual({ creature: c, move: "4" });
  });
});

describe("the forget-a-move screen", () => {
  it("Yes, then a move, replaces it; No, then Yes to stopping, keeps the old moves", async () => {
    const data = await fixtureData();
    const { MoveLearnScreen } = await import("../src/ui/moveLearn");
    const c = mon(data, "1", 10, { moves: ["7", "1", "16", "2"] });
    const results: unknown[] = [];
    const s = new MoveLearnScreen(data, {} as never, c, "4", (r) => results.push(r));
    s.key("z");            // Yes, forget a move
    s.key("ArrowDown");    // the second move
    s.key("z");
    expect(results).toEqual([{ learned: true, forgot: data.getMove("1").name }]);
    expect(c.moves.map((m) => m.id)).toEqual(["7", "4", "16", "2"]);

    const c2 = mon(data, "1", 10, { moves: ["7", "1", "16", "2"] });
    const r2: unknown[] = [];
    const s2 = new MoveLearnScreen(data, {} as never, c2, "4", (r) => r2.push(r));
    s2.key("x");           // No -> "Stop trying to teach it?"
    s2.key("z");           // Yes
    expect(r2).toEqual([{ learned: false }]);
    expect(c2.moves.map((m) => m.id)).toEqual(["7", "1", "16", "2"]);
  });
});
