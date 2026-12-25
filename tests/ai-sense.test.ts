import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { chooseActions } from "../src/battle/ai";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";
import { lab, turn, use } from "./lab";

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

describe("who the opponent sends in", () => {
  // Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
  const parts = { moves: { soak: { type: "Water", power: 40, flags: ["protect"] }, vine: { type: "Grass", power: 40, flags: ["protect"] }, hop: { power: 20, onHitEffects: [{ type: "selfSwitch" as const }] } } };
  const against = async (tier: number, foes: string[], first = "idle") => {
    const { one, singles } = await lab(parts);
    const bench = foes.map((s) => one(s, [s === "2" ? "soak" : "vine"]));
    const b = singles([one("1", ["quick"]), one("3", ["idle"])], [{ ...one("4", [first]), ...(first === "idle" ? { hp: 1 } : {}) }, ...bench], { foeTrainer: { id: "t", name: "t", aiTier: tier, party: [], format: "singles" } as never });
    turn(b, [use(0)], [use(0)]);
    return b.sides[1].party.indexOf(active(b, 1));
  };
  it("from tier 2 the one that fits best, below that the next in line", async () => {
    expect(await against(2, ["3", "2", "3"])).toBe(2);
    expect(await against(1, ["3", "2", "3"])).toBe(1);
  });
  it("also when a creature leaves with a switching move", async () => {
    expect(await against(2, ["3", "2", "3"], "hop")).toBe(2);
  });
  it("keeps its last creature for the end, however well it would fit", async () => {
    expect(await against(2, ["3", "2"])).toBe(1);
    expect(await against(2, ["2"])).toBe(1);
  });
  it("doesn't look at whom the player has only just chosen", async () => {
    const { one, singles } = await lab(parts);
    const b = singles([{ ...one("4", ["quick"]), hp: 1, status: "psn" }, one("1", ["idle"])], [{ ...one("4", ["idle"]), hp: 1 }, one("3", ["vine"]), one("2", ["soak"]), one("3", ["vine"])], { foeTrainer: { id: "t", name: "t", aiTier: 2, party: [], format: "singles" } as never });
    turn(b, [use(0)], [use(0)]); // both go down: one to the hit, one to its poison
    expect([b.pendingReplacements(0), b.sides[1].active[0]?.fainted]).toEqual([[0], true]);
    b.replace(0, 0, 1);
    expect(b.sides[1].party.indexOf(active(b, 1))).toBe(1);
  });
});
