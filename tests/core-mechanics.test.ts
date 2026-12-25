import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import { modify } from "../src/battle/battle";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon, moveIdx } from "./helpers";

// Move ids here are invented and added to a fresh copy of the fixtures.
const mv = (id: string, o: Partial<MoveDef>): MoveDef => ({
  id, name: id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
  target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...o,
} as MoveDef);

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of [
    mv("t-spore", { type: "Grass", flags: ["powder"], onHitEffects: [{ type: "status", status: "slp" }] }),
    mv("t-zap", { type: "Earth", flags: ["checkImmunity"], onHitEffects: [{ type: "status", status: "par" }] }),
    mv("t-zap-loose", { type: "Earth", onHitEffects: [{ type: "status", status: "par" }] }),
    mv("t-toxin", { type: "Normal", onHitEffects: [{ type: "status", status: "tox" }] }),
    mv("t-sear", { type: "Normal", category: "physical", power: 40, onHitEffects: [{ type: "status", status: "brn", chance: 100 }] }),
    mv("t-flame", { type: "Fire", category: "special", power: 40 }),
    mv("t-grow", { type: "Normal", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { atk: 2 } }] }),
  ]) data.moves.set(m.id, m);
  data.typechart.statusImmunities = { brn: ["Fire"] };
  data.typechart.flagImmunities = { powder: ["Grass"] };
  return data;
}
const use = (b: ReturnType<typeof battle>, side: 0 | 1, move: string) => {
  const c = active(b, side);
  b.useMove(c, { kind: "move", slot: 0, moveIndex: moveIdx(c, move), target: { side: side === 0 ? 1 : 0, slot: 0 } });
};

describe("damage rounding", () => {
  it("applies multipliers as 4096-based fractions, rounding exact halves down", () => {
    expect(modify(100, 1.5)).toBe(150);
    expect(modify(5, 0.5)).toBe(2); // 2.5 -> 2, where Math.round would give 3
    expect(modify(7, 1.5)).toBe(10); // 10.5 -> 10
    expect(modify(11, 1.5)).toBe(16); // 16.5 -> 16
    expect(modify(101, 1.3)).toBe(131); // 1.3 is 5325/4096 here
  });
});

describe("multi-hit moves", () => {
  it("2-5 hit moves land 2 or 3 hits 35% of the time each, 4 or 5 hits 15% each", async () => {
    const data = await setup();
    const rng = new ScriptedRng();
    const b = battle(data, [mon(data, "1")], [mon(data, "2")], {}, rng);
    const counts = [0.0, 0.349, 0.35, 0.699, 0.7, 0.849, 0.85, 0.999].map((r) => { rng.push(r); return b.rollHits({ min: 2, max: 5 }).count; });
    expect(counts).toEqual([2, 2, 3, 3, 4, 4, 5, 5]);
  });
});

describe("status conditions", () => {
  it("badly poisoned damage grows by 1/16 each turn and the count restarts after switching out", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-toxin"] })], [mon(data, "2", 50)]);
    use(b, 0, "t-toxin");
    const f = active(b, 1);
    expect(f.status).toBe("tox");
    const step = Math.floor(f.maxHp / 16);
    const hp: number[] = [];
    for (let i = 0; i < 3; i++) { b.endOfTurn(); hp.push(f.hp); }
    expect([f.maxHp - hp[0], hp[0] - hp[1], hp[1] - hp[2]]).toEqual([step, 2 * step, 3 * step]);
    f.resetOnSwitchOut();
    expect(f.toxicCounter).toBe(0);
    expect(f.status).toBe("tox");
  });

  it("types listed for a move flag are unaffected (powder against Grass)", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-spore"] })], [mon(data, "3")]);
    use(b, 0, "t-spore");
    expect(active(b, 1).status).toBeNull();
    const c = battle(data, [mon(data, "1", 50, { moves: ["t-spore"] })], [mon(data, "2")]);
    use(c, 0, "t-spore");
    expect(active(c, 1).status).toBe("slp");
  });

  it("status moves ignore type immunity unless flagged checkImmunity", async () => {
    const data = await setup();
    // species 5 is Air, immune to Earth
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-zap", "t-zap-loose"] })], [mon(data, "5")]);
    use(b, 0, "t-zap");
    expect(active(b, 1).status).toBeNull();
    use(b, 0, "t-zap-loose");
    expect(active(b, 1).status).toBe("par");
  });

  it("a damaging move's added status fails silently on an immune target; a status move says it failed", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "2", 50, { moves: ["t-sear", "t-toxin"] })], [mon(data, "1")]);
    const before = b.log.length;
    use(b, 0, "t-sear");
    expect(active(b, 1).status).toBeNull();
    expect(b.log.slice(before).some((l) => l.includes("doesn't affect"))).toBe(false);
    active(b, 1).status = "par";
    use(b, 0, "t-toxin");
    expect(b.log.at(-1)).toBe("But it failed!");
  });

  it("a Fire-type hit thaws a frozen target", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flame"] })], [mon(data, "4", 80)]);
    active(b, 1).status = "frz";
    use(b, 0, "t-flame");
    expect(active(b, 1).status).toBeNull();
  });

  it("a sleeping creature that was flinched reports sleep, as sleep is checked first", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flame"] })], [mon(data, "2")]);
    const c = active(b, 0);
    c.status = "slp"; c.sleepTurns = 2; c.volatiles.set("flinch", 1);
    use(b, 0, "t-flame");
    expect(b.log.at(-1)).toContain("fast asleep");
    // the sleep counter lives on the creature, so it carries into the next battle
    expect(c.ref.sleepTurns).toBe(1);
  });
});

describe("other rules", () => {
  it("the no-PP fallback move costs a quarter of the user's max HP whatever damage it did", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flame"] })], [mon(data, "4", 80)]);
    const u = active(b, 0);
    u.ref.moves[0].pp = 0;
    b.useMove(u, { kind: "move", slot: 0, moveIndex: -1 });
    expect(u.maxHp - u.hp).toBe(Math.round(u.maxHp / 4));
  });

  it("a stat already at +6 reports that it won't go higher", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-grow"] })], [mon(data, "2")]);
    active(b, 0).boosts.atk = 6;
    use(b, 0, "t-grow");
    expect(b.log.at(-1)).toContain("won't go any higher");
  });
});
