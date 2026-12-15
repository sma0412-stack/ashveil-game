import { describe, expect, it } from "vitest";
import { expForLevel, gainExp, replaceMove } from "../src/core/creature";
import { fixtureData, mon } from "./helpers";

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
