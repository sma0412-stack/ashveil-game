import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { Action, BattleCreature } from "../src/battle/battle";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves. Fixture move 1 is a Fire special 60 power hit, move 7 a Normal physical +1 priority hit.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-cut-in", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [], priority: 1,
    callsMove: { from: "targetChosen", powerMultiplier: 1.5, message: "{name} cut in with {move}!" } },
  { id: "t-shuffle", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "swapPositions" }] },
  { id: "t-rest", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  return data;
}

describe("using the target's chosen move first", () => {
  it("copies the foe's chosen damaging move at 1.5x power", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-cut-in"] })], [mon(data, "1", 50, { moves: ["1", "t-rest"] })], {}, new ScriptedRng([], 0.5));
    const me = active(b, 0), foe = active(b, 1);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(b.log).toContain(`${me.name} cut in with ${data.getMove("1").name}!`);
    b.calledBoost = 1.5;
    expect(b.basePowerFor(me, foe, data.getMove("1"))).toBe(90);
    b.calledBoost = null;
  });

  it("fails against a status move", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-cut-in"] })], [mon(data, "1", 50, { moves: ["1", "t-rest"] })], {}, new ScriptedRng([], 0.5));
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 1 }]);
    expect(b.log).toContain("But it failed!");
  });
});

describe("trading places", () => {
  it("swaps the user and its partner, and both still act", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-shuffle", "t-rest"] }), mon(data, "2", 50, { moves: ["t-rest"] })],
      [mon(data, "3", 50, { moves: ["t-rest"] }), mon(data, "4", 50, { moves: ["t-rest"] })], { format: "doubles" }, new ScriptedRng([], 0.5));
    const [A, B] = b.sides[0].active as BattleCreature[];
    A.stats.spe = 200;
    const act = (slot: number, moveIndex: number): Action => ({ kind: "move", slot, moveIndex });
    b.runTurn([act(0, 0), act(1, 0)], [act(0, 0), act(1, 0)]);
    expect(b.sides[0].active).toEqual([B, A]);
    expect(b.log).toContain(`${A.name} and ${B.name} switched places!`);
    expect(b.log).toContain(`${B.name} used t-rest!`);
  });
});
