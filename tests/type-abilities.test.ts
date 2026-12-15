import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Ability ids, the status move and the immunity table are invented for these tests
// and added to a fresh copy of the fixtures.
const ctx = (type: string, power: number) => ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.abilities.set("t-retype", { id: "t-retype", name: "Retype", hooks: { onModifyMoveType: { fromTypes: ["Normal"], toType: "Fire", powerMultiplier: 1.2 } } } as never);
  data.abilities.set("t-grounder", { id: "t-grounder", name: "Grounder", hooks: { onModifyEffectiveness: { negateImmunities: { Earth: ["Air"] } } } } as never);
  data.abilities.set("t-corrode", { id: "t-corrode", name: "Corrode", hooks: { ignoreStatusImmunity: true } } as never);
  data.moves.set("t-burn", { id: "t-burn", name: "Scorch Gaze", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal", critRate: 0, multiHit: null, onHitEffects: [{ type: "status", status: "brn" }], flags: [] } as never);
  data.typechart.statusImmunities = { brn: ["Fire"] };
  return data;
}

describe("type-changing, immunity-negating and status-immunity abilities", () => {
  it("a Normal-to-other-type ability changes the move's type and multiplies its power (Pixilate-style)", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "5", 50, { ability: "t-retype", moves: ["7"] })], [mon(data, "3")]);
    const r = b.resolveMoveType(active(b, 0), data.getMove("7"));
    expect(r).toMatchObject({ type: "Fire", powerMult: 1.2 });
    // the defender is Grass, so the converted move is super effective
    expect(b.effectiveness(r.type, active(b, 1))).toBe(2);
    // other types are left alone
    expect(b.resolveMoveType(active(b, 0), data.getMove("3")).type).toBe("Grass");
  });

  it("an immunity-negating ability lets the holder hit a normally immune type (Scrappy-style)", async () => {
    const data = await setup();
    const plain = battle(data, [mon(data, "4")], [mon(data, "5")]);
    expect(plain.computeDamage(active(plain, 0), active(plain, 1), data.getMove("4"), ctx("Earth", 80)).damage).toBe(0);
    const b = battle(data, [mon(data, "4", 50, { ability: "t-grounder" })], [mon(data, "5")]);
    const r = b.computeDamage(active(b, 0), active(b, 1), data.getMove("4"), ctx("Earth", 80));
    expect(r.eff).toBe(1);
    expect(r.damage).toBeGreaterThan(0);
    // other immunities and multipliers are untouched: Earth on Grass is still resisted
    const g = battle(data, [mon(data, "4", 50, { ability: "t-grounder" })], [mon(data, "3")]);
    expect(g.effectiveness("Earth", active(g, 1), active(g, 0))).toBe(0.5);
  });

  it("status immunities come from the type chart, and a Corrosion-style ability ignores them", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "2", 50, { moves: ["t-burn"] })], [mon(data, "1")], {}, new ScriptedRng([], 0.5));
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(b, 1).status).toBeNull(); // Fire can't be burned
    expect(b.log.some((l) => l.includes("doesn't affect"))).toBe(true);

    const c = battle(data, [mon(data, "2", 50, { ability: "t-corrode", moves: ["t-burn"] })], [mon(data, "1")], {}, new ScriptedRng([], 0.5));
    c.useMove(active(c, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(c, 1).status).toBe("brn");

    // non-immune types are burned as before
    const d = battle(data, [mon(data, "2", 50, { moves: ["t-burn"] })], [mon(data, "3")], {}, new ScriptedRng([], 0.5));
    d.useMove(active(d, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(d, 1).status).toBe("brn");
  });
});
