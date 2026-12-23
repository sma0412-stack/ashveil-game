import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves. An attack that drags the target out (or lays a hazard) fails silently when it can't.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-hurl", type: "Normal", category: "physical", power: 20, accuracy: null, target: "normal", flags: [], onHitEffects: [{ type: "forceSwitch" }] },
  { id: "t-shoo", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "forceSwitch" }] },
];

async function duel(foes = ["2"]) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["t-hurl", "t-shoo"] })], foes.map((id) => mon(data, id, 60, { moves: ["7"] })), {}, new ScriptedRng([], 0.5));
  return { b, me: active(b, 0) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], i: number) => b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: i });

describe("dragging attacks", () => {
  it("an attack with nobody to drag in hits and says nothing more", async () => {
    const { b } = await duel();
    use(b, 0);
    expect(b.log).not.toContain("But it failed!");
    use(b, 1);
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });

  it("an attack drags the target out when there is a bench", async () => {
    const { b } = await duel(["2", "3"]);
    const first = active(b, 1);
    use(b, 0);
    expect(active(b, 1)).not.toBe(first);
  });
});
