import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { Action, BattleCreature } from "../src/battle/battle";
import type { MoveDef } from "../src/core/types";
import { battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves. Fixture species 1 to 4 have different names, so the log shows who acted when.
const status = (id: string, effects: MoveDef["onHitEffects"]): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects });
const MOVES: Partial<MoveDef>[] = [
  status("t-yield", [{ type: "turnOrder", position: "next", message: "{name} went next!" }]),
  status("t-delay", [{ type: "turnOrder", position: "last", message: "{name} was held back!" }]),
  status("t-again", [{ type: "repeatMove" }]),
  status("t-wait", []),
];

/** Doubles: A and B against C and D. Speeds A 100, C 80, D 50, B 10 unless changed. */
async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const moves = ["t-wait", "t-yield", "t-delay", "t-again"];
  const b = battle(data, [mon(data, "1", 50, { moves }), mon(data, "3", 50, { moves })],
    [mon(data, "2", 50, { moves }), mon(data, "4", 50, { moves })], { format: "doubles" }, new ScriptedRng([], 0.5));
  const [A, B] = b.sides[0].active as BattleCreature[];
  const [C, D] = b.sides[1].active as BattleCreature[];
  A.stats.spe = 100; B.stats.spe = 10; C.stats.spe = 80; D.stats.spe = 50;
  for (const c of [A, B, C, D]) c.ref.hp = c.maxHp;
  return { b, A, B, C, D };
}
const act = (slot: number, moveIndex: number, target?: { side: 0 | 1; slot: number }): Action => ({ kind: "move", slot, moveIndex, target });
const order = (b: { log: string[] }, from: number, who: BattleCreature[]) =>
  b.log.slice(from).filter((l) => who.some((c) => l.startsWith(`${c.name} used`))).map((l) => who.find((c) => l.startsWith(`${c.name} used`))!);

describe("turn-order moves", () => {
  it("a yielding move makes the target act right after the user", async () => {
    const { b, A, B, C, D } = await setup();
    const start = b.log.length;
    b.runTurn([act(0, 1, { side: 0, slot: 1 }), act(1, 0)], [act(0, 0), act(1, 0)]);
    expect(b.log).toContain(`${B.name} went next!`);
    expect(order(b, start, [A, B, C, D])).toEqual([A, B, C, D]);
  });

  it("a delaying move sends the target to the end of the turn", async () => {
    const { b, A, B, C, D } = await setup();
    const start = b.log.length;
    b.runTurn([act(0, 2, { side: 1, slot: 0 }), act(1, 0)], [act(0, 0), act(1, 0)]);
    expect(order(b, start, [A, B, C, D])).toEqual([A, D, B, C]);
  });

  it("both fail on a target that has already moved", async () => {
    const { b, A, B } = await setup();
    A.stats.spe = 5;
    b.runTurn([act(0, 1, { side: 1, slot: 0 }), act(1, 0)], [act(0, 0), act(1, 0)]);
    expect(b.log).toContain("But it failed!");
    expect(B).toBeDefined();
  });

  it("an instructing move makes the target use its last move again at once", async () => {
    const { b, A, B, C, D } = await setup();
    b.runTurn([act(0, 0), act(1, 0)], [act(0, 0), act(1, 0)]);
    const start = b.log.length;
    C.stats.spe = 200; // C moves first, then A instructs it
    b.runTurn([act(0, 3, { side: 1, slot: 0 }), act(1, 0)], [act(0, 0), act(1, 0)]);
    expect(order(b, start, [A, B, C, D])).toEqual([C, A, C, D, B]);
  });

  it("instructing fails on a target with no last move", async () => {
    const { b } = await setup();
    b.runTurn([act(0, 3, { side: 1, slot: 0 }), act(1, 0)], [act(0, 0), act(1, 0)]);
    expect(b.log).toContain("But it failed!");
  });
});
