import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import { fixtureData, mon } from "./helpers";

describe("where a creature was met", () => {
  it("is stamped with the current map and level when it joins, and kept if already set", async () => {
    const data = await fixtureData();
    const s = GameState.fresh(data);
    const a = mon(data, [...data.species.keys()][0], 7);
    s.addCreature(a);
    expect(a.met).toEqual({ map: s.d.position.map, level: 7 });
    const b = mon(data, [...data.species.keys()][0], 9);
    b.met = { map: "elsewhere", level: 3 };
    s.addCreature(b);
    expect(b.met).toEqual({ map: "elsewhere", level: 3 });
  });
});
