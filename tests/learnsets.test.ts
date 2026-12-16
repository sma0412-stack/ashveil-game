import { describe, expect, it } from "vitest";
import { fixtureData } from "./helpers";

describe("teachable moves", () => {
  it("lists TM, egg and tutor moves with how each is learned", async () => {
    const data = await fixtureData();
    expect(data.teachableMoves("1")).toEqual([
      { move: "8", method: "machine" }, { move: "20", method: "machine" },
      { move: "23", method: "egg" }, { move: "24", method: "tutor" },
    ]);
    expect(data.teachableMoves("2")).toEqual([]);
  });
  it("legal moves are level-up moves by the level plus every teachable move", async () => {
    const data = await fixtureData();
    expect(data.legalMoves("1", 5).sort()).toEqual(["1", "20", "23", "24", "7", "8"].sort());
    expect(data.legalMoves("1", 100)).toContain("4");
  });
  it("a form without its own list uses its base species'", async () => {
    const data = await fixtureData();
    const s = data.species.get("2-mega")!;
    const saved = s.baseSpecies;
    s.baseSpecies = "1";
    try { expect(data.teachableMoves("2-mega").map((t) => t.move)).toContain("23"); } finally { s.baseSpecies = saved; }
  });
});
