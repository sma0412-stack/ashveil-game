import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented move. Singles: the player has a bench creature to switch to; the foe chases with t-chase.
const CHASE: Partial<MoveDef> = { id: "t-chase", type: "Normal", category: "physical", power: 40, accuracy: null, target: "normal", flags: [], onHitEffects: [], hitsSwitchingTarget: true };

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.moves.set("t-chase", { name: "t-chase", pp: 10, priority: 0, critRate: 0, multiHit: null, ...CHASE } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["7"] }), mon(data, "2", 50, { moves: ["7"] })],
    [mon(data, "3", 50, { moves: ["t-chase"] })], {}, new ScriptedRng([], 0.5));
  active(b, 0).stats.spe = 200; active(b, 1).stats.spe = 10;
  return { b, me: active(b, 0), foe: active(b, 1), data };
}

describe("chasing a switching target", () => {
  it("strikes the creature as it leaves, before the switch, at double power", async () => {
    const { b, me, foe, data } = await setup();
    const hp = me.hp, start = b.log.length;
    b.runTurn([{ kind: "switch", slot: 0, partyIndex: 1 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    const used = b.log.findIndex((l, i) => i >= start && l === `${foe.name} used t-chase!`);
    const sent = b.log.findIndex((l, i) => i >= start && l.startsWith("Go! "));
    expect(used).toBeGreaterThan(-1);
    expect(me.hp).toBeLessThan(hp);
    expect(active(b, 0)).not.toBe(me);
    expect(b.log.filter((l, i) => i >= start && l === `${foe.name} used t-chase!`).length).toBe(1);
    if (sent > -1) expect(used).toBeLessThan(sent);
    b.pursued = me;
    expect(b.basePowerFor(foe, me, data.getMove("t-chase"))).toBe(80);
    b.pursued = null;
    expect(b.basePowerFor(foe, me, data.getMove("t-chase"))).toBe(40);
  });
});
