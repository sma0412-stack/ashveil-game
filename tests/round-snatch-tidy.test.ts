import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { BattleCreature } from "../src/battle/battle";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves and volatiles.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-chorus", type: "Normal", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], chainsWithAllies: true },
  { id: "t-grab", category: "status", target: "self", accuracy: null, priority: 4, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-grab" }] },
  { id: "t-pump", category: "status", target: "self", accuracy: null, flags: ["snatch"], onHitEffects: [{ type: "stat", target: "self", stats: { atk: 2 } }] },
  { id: "t-sweep", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "clearHazards", sides: "both", removesSubstitutes: true, message: "All tidy!" }] },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.volatiles.set("t-grab", { id: "t-grab", name: "Grab", startMessage: "{name} is lying in wait!", endMessage: "", duration: 1, snatches: true } as never);
  data.volatiles.set("substitute", { id: "substitute", name: "Decoy", startMessage: "", endMessage: "", substitute: { costPercent: 0.25 } } as never);
  return data;
}
const act = (slot: number, moveIndex: number, target?: { side: 0 | 1; slot: number }) => ({ kind: "move" as const, slot, moveIndex, target });

describe("chained moves", () => {
  it("pulls a slower ally's same move forward and doubles its power", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-chorus"] }), mon(data, "2", 50, { moves: ["t-chorus"] })],
      [mon(data, "3", 50, { moves: ["t-wait"] }), mon(data, "4", 50, { moves: ["t-wait"] })], { format: "doubles" });
    const [A, B] = b.sides[0].active as BattleCreature[];
    const [X, Y] = b.sides[1].active as BattleCreature[];
    A.stats.spe = 300; B.stats.spe = 1; X.stats.spe = 100; Y.stats.spe = 100;
    b.runTurn([act(0, 0, { side: 1, slot: 0 }), act(1, 0, { side: 1, slot: 1 })], [act(0, 0), act(1, 0)]);
    const iA = b.log.indexOf(`${A.name} used t-chorus!`), iB = b.log.indexOf(`${B.name} used t-chorus!`);
    expect(iB).toBeGreaterThan(iA);
    expect(b.log.slice(iA, iB).some((l) => l.startsWith(X.name + " used") || l.startsWith(Y.name + " used"))).toBe(false);
    b.chained.add(B);
    expect(b.basePowerFor(B, X, data.getMove("t-chorus"))).toBe(120);
    expect(b.basePowerFor(A, X, data.getMove("t-chorus"))).toBe(60);
  });
});

describe("snatching", () => {
  it("takes the foe's self-boosting move for itself", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-grab"] })], [mon(data, "2", 50, { moves: ["t-pump"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.runTurn([act(0, 0)], [act(0, 0)]);
    expect(b.log).toContain(`${me.name} snatched ${foe.name}'s move!`);
    expect(me.boosts.atk).toBe(2);
    expect(foe.boosts.atk).toBe(0);
  });
});

describe("tidying up", () => {
  it("removes every substitute on the field", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-sweep"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    foe.volatiles.set("substitute", -1); foe.substituteHp = 30;
    b.useMove(active(b, 0), act(0, 0));
    expect(foe.volatiles.has("substitute")).toBe(false);
    expect(b.log).toContain("All tidy!");
  });
});
