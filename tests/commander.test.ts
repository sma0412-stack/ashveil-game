import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { battle, FIXTURE_DIR, mon } from "./helpers";

// Invented ability and moves. Fixture species: 1 Fire, 2 Water, 3 Grass.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-jab", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-order", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [], commandedStats: { atk: 1 } },
  { id: "t-order-by", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [], commandedStats: { atk: 1 }, commandedStatsBy: { "1": { spe: 1 } } },
];
const ABILITIES: Record<string, AbilityHooks> = {
  "t-pilot": { commander: { partnerSpecies: ["2"], partnerStats: { atk: 2, spe: 2 }, message: "{name} hopped into {partner}!" } },
  "t-none": {},
};

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  for (const [id, hooks] of Object.entries(ABILITIES)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}

describe("commanding an ally", () => {
  it("hides the holder inside its partner, boosts the partner and ends when the partner faints", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-jab"], ability: "t-pilot" }), mon(data, "2", 50, { moves: ["t-order", "t-order-by"], ability: "t-none" })],
      [mon(data, "3", 50, { moves: ["t-jab"], ability: "t-none" }), mon(data, "3", 50, { moves: ["t-jab"], ability: "t-none" })], { format: "doubles" });
    const [pilot, big] = [b.sides[0].active[0]!, b.sides[0].active[1]!];
    const foe = b.sides[1].active[0]!;
    expect(pilot.commanding).toBe(big);
    expect(b.log).toContain(`${pilot.name} hopped into ${big.name}!`);
    expect(big.boosts.atk).toBe(2);
    expect(b.canSwitchOut(pilot)).toBe(false);
    expect(b.canSwitchOut(big)).toBe(false);
    expect(b.invulnerableTo(foe, pilot, data.getMove("t-jab"))).toBe(true);
    b.useMove(big, { kind: "move", slot: 1, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(big.boosts.atk).toBe(3);
    // what it gets can depend on who gives the orders
    b.useMove(big, { kind: "move", slot: 1, moveIndex: 1, target: { side: 1, slot: 0 } });
    expect([big.boosts.atk, big.boosts.spe]).toEqual([3, 3]);
    big.hp = 0; b.onFaint(big);
    expect(pilot.commanding).toBeNull();
    expect(b.invulnerableTo(foe, pilot, data.getMove("t-jab"))).toBe(false);
  });

  it("does nothing without the partner species", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-jab"], ability: "t-pilot" }), mon(data, "3", 50, { moves: ["t-jab"], ability: "t-none" })],
      [mon(data, "3", 50, { moves: ["t-jab"], ability: "t-none" }), mon(data, "3", 50, { moves: ["t-jab"], ability: "t-none" })], { format: "doubles" });
    expect(b.sides[0].active[0]!.commanding).toBeNull();
  });
});
