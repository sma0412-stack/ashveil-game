import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented move and ability. Fixture species 1 Fire, 3 Grass; fixture moves 1 (Fire) and 3 (Grass).
const COPY: Partial<MoveDef> = { id: "t-copy", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "transform" }] };

async function setup(myAbility = "steady") {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.moves.set("t-copy", { name: "t-copy", type: "Normal", power: 0, pp: 10, priority: 0, critRate: 0, multiHit: null, ...COPY } as never);
  data.abilities.set("t-mimicry", { id: "t-mimicry", name: "Mimicry Test", hooks: { onSwitchIn: { transform: true } } } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["t-copy", "7"], ability: myAbility }), mon(data, "1", 40, { moves: ["7"] })],
    [mon(data, "3", 60, { moves: ["3", "1"], ability: "steady" })], {}, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}

describe("transforming", () => {
  it("copies form, stats but HP, types, ability, stages and moves at 5 PP", async () => {
    const { b, me, foe } = await setup();
    foe.boosts.atk = 2;
    const myHp = me.maxHp, myMoves = me.ref.moves;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(me.transformed).toBe(true);
    expect(me.formId).toBe(foe.formId);
    expect(me.stats.atk).toBe(foe.stats.atk);
    expect(me.maxHp).toBe(myHp);
    expect(me.types).toEqual(foe.types);
    expect(me.ability).toBe(foe.ability);
    expect(me.boosts.atk).toBe(2);
    expect(me.ref.moves.map((m) => [m.id, m.pp])).toEqual([["3", 5], ["1", 5]]);
    expect(b.transformInto(me, foe)).toBe(false);
    me.resetOnSwitchOut();
    expect(me.ref.moves).toBe(myMoves);
    expect(me.formId).toBe("1");
    expect(me.types).toEqual(["Fire"]);
  });

  it("an ability can transform on entry", async () => {
    const { b, me, foe } = await setup("t-mimicry");
    b.runSwitchInAbility(me);
    expect(me.formId).toBe(foe.formId);
    expect(b.log.some((l) => l.includes("transformed into"))).toBe(true);
  });
});
