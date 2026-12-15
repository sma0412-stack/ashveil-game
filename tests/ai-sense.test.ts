import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { chooseActions } from "../src/battle/ai";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves; fixture species 3 is Grass, 2 is Water.
async function setup(moves: Partial<MoveDef>[]) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of moves) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  return data;
}
const pick = (b: ReturnType<typeof battle>) => {
  const a = chooseActions(b, 0, 2)[0];
  return a.kind === "move" ? active(b, 0).ref.moves[a.moveIndex].id : a.kind;
};

describe("AI avoids moves that can't work", () => {
  it("skips a powder status move against a type immune to powder", async () => {
    const data = await setup([{ id: "dust", flags: ["powder"], onHitEffects: [{ type: "status", status: "par" }] }]);
    data.typechart.flagImmunities = { powder: ["Grass"] };
    // with nothing else useful to do, the AI switches out rather than waste the turn
    const b = battle(data, [mon(data, "2", 50, { moves: ["dust"] }), mon(data, "1")], [mon(data, "3")]);
    expect(pick(b)).toBe("switch");
    const ok = battle(data, [mon(data, "2", 50, { moves: ["dust"] }), mon(data, "1")], [mon(data, "1")]);
    expect(pick(ok)).toBe("dust");
  });

  it("stops laying a hazard once it is at its maximum layers, and won't status a statused foe", async () => {
    const data = await setup([
      { id: "lay", target: "foeSide", onHitEffects: [{ type: "setHazard", hazard: "shards" }] },
      { id: "zap", onHitEffects: [{ type: "status", status: "par" }] },
    ]);
    const b = battle(data, [mon(data, "2", 50, { moves: ["lay", "zap", "2"] })], [mon(data, "3"), mon(data, "1")]);
    b.sides[1].hazards.set("shards", 1);
    active(b, 1).status = "brn";
    expect(pick(b)).toBe("2");
  });
});
