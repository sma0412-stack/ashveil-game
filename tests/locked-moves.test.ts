import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { Action } from "../src/battle/battle";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves and a marker volatile. Fixture species: 1 Fire, 2 Water.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-roll", type: "Normal", category: "physical", power: 10, accuracy: null, target: "normal", flags: [], onHitEffects: [],
    lockTurns: { turns: 5, doublesEachTurn: true, doubledByVolatile: "t-curled" } },
  { id: "t-din", type: "Normal", category: "special", power: 10, accuracy: null, target: "normal", flags: [], onHitEffects: [],
    lockTurns: { turns: 3, blocksSleep: true, startMessage: "{name} made a din!", endMessage: "{name} quieted down." } },
  { id: "t-curl", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-curled" }] },
  { id: "t-lull", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "status", status: "slp" }] },
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
];

async function duel() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.volatiles.set("t-curled", { id: "t-curled", name: "Curled", startMessage: "", endMessage: "" });
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const moves = ["t-roll", "t-din", "t-curl", "t-lull", "t-wait"];
  const b = battle(data, [mon(data, "1", 50, { moves, ability: "steady" })], [mon(data, "2", 100, { moves, ability: "steady" })], {}, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const M = (id: string) => ["t-roll", "t-din", "t-curl", "t-lull", "t-wait"].indexOf(id);
const act = (id: string): Action => ({ kind: "move", slot: 0, moveIndex: M(id) });

describe("moves that lock the user in for several turns", () => {
  it("a rolling move locks for five uses, doubling each time, then stops without confusion", async () => {
    const { b, me, foe, data } = await duel();
    const roll = data.getMove("t-roll");
    b.runTurn([act("t-roll")], [act("t-wait")]);
    expect(me.locked?.moveId).toBe("t-roll");
    expect(b.basePowerFor(me, foe, roll)).toBe(20);
    for (let i = 0; i < 3; i++) b.runTurn([act("t-wait")], [act("t-wait")]); // forced to keep rolling
    expect(b.basePowerFor(me, foe, roll)).toBe(160);
    b.runTurn([act("t-wait")], [act("t-wait")]);
    expect(me.locked).toBeNull();
    expect(me.volatiles.has("confusion")).toBe(false);
    expect(b.log.filter((l) => l.includes("used t-roll")).length).toBe(5);
  });

  it("the marker volatile doubles a rolling move", async () => {
    const { b, me, foe, data } = await duel();
    b.runTurn([act("t-curl")], [act("t-wait")]);
    expect(b.basePowerFor(me, foe, data.getMove("t-roll"))).toBe(20);
  });

  it("a din wakes sleepers and keeps everyone awake while it lasts", async () => {
    const { b, me, foe } = await duel();
    foe.status = "slp"; foe.sleepTurns = 5;
    b.runTurn([act("t-din")], [act("t-wait")]);
    expect(b.log).toContain(`${me.name} made a din!`);
    expect(foe.status).toBeNull();
    b.runTurn([act("t-wait")], [act("t-lull")]);
    expect(me.status).toBeNull();
    b.runTurn([act("t-wait")], [act("t-wait")]);
    expect(b.log).toContain(`${me.name} quieted down.`);
    expect(me.locked).toBeNull();
    b.runTurn([act("t-wait")], [act("t-lull")]);
    expect(me.status).toBe("slp");
  });
});
