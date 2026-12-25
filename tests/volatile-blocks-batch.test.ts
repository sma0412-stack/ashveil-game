import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves, volatiles and an item. Fixture: species 1 Fire, 2 Water, 3 Grass. Fire hits Grass for 2.
const VOLATILES: VolatileDef[] = [
  { id: "t-hush", name: "Hush", startMessage: "", endMessage: "", duration: 2, disablesFlags: ["loud"] },
  { id: "t-sealwound", name: "Seal Wound", startMessage: "", endMessage: "", blocksHealing: true, disablesFlags: ["mend"] },
  { id: "t-tar", name: "Tar", startMessage: "", endMessage: "", typeWeakness: { Fire: 2 } },
  { id: "t-ban", name: "Ban", startMessage: "", endMessage: "", suppressesItem: true },
  { id: "t-perch", name: "Perch", startMessage: "", endMessage: "", duration: 1, losesTypes: ["Fire"], typeIfNoneLeft: "Normal" },
  { id: "t-dread", name: "Dread", startMessage: "", endMessage: "", needsStatus: "slp", residual: { damagePercent: 0.25 } },
] as VolatileDef[];
const st = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  { id: "t-shout", type: "Normal", category: "special", power: 40, accuracy: null, target: "normal", flags: ["loud"], onHitEffects: [] },
  st("t-mend", [{ type: "heal", percent: 0.5 }], { target: "self", flags: ["mend"] }),
  st("t-soothe", [{ type: "heal", percent: 0.5, target: "target" }]),
  st("t-sap", [{ type: "healByTargetStat", stat: "atk" }, { type: "stat", target: "target", stats: { atk: -1 } }]),
  { id: "t-smog", type: "Normal", category: "special", power: 20, accuracy: null, target: "normal", flags: [], onHitEffects: [{ type: "clearAllBoosts", targetOnly: true }] },
  st("t-drench", [{ type: "stat", target: "target", stats: { spe: -1 }, ifTargetStatus: ["psn"] }]),
  st("t-dreadful", [{ type: "volatile", volatile: "t-dread" }]),
  st("t-perch", [{ type: "volatile", volatile: "t-perch" }], { target: "self" }),
  { id: "t-mumble", type: "Normal", category: "special", power: 40, accuracy: null, target: "normal", flags: [], onHitEffects: [], asleepOnly: true },
  st("t-cleanse", [{ type: "cureTarget", healUser: 0.5 }]),
  { id: "t-wave", type: "Normal", category: "special", power: 0, accuracy: null, target: "normal", flags: [], onHitEffects: [], fixedDamage: { kind: "levelRandom" } },
];

async function duel() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  data.items.set("t-band", { id: "t-band", name: "Band", category: "held", held: { statMultipliers: { atk: 2 } } } as never);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["7"], ability: "steady" })],
    [mon(data, "3", 50, { moves: ["7"], ability: "steady", item: "t-band" })], {}, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], id: string) => {
  const c = active(b, 0);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
  return i;
};

describe("volatiles that block moves, healing and items", () => {
  it("a hush stops flagged moves from being chosen or used", async () => {
    const { b, me } = await duel();
    me.volatiles.set("t-hush", 2);
    const i = use(b, "t-shout");
    expect(b.canUseMove(me, i).ok).toBe(false);
    expect(b.log[b.log.length - 1]).toBe(`${me.name} can't use t-shout because of Hush!`);
  });

  it("a healing seal blocks healing moves and every other source of HP", async () => {
    const { b, me } = await duel();
    me.hp = 10;
    me.volatiles.set("t-sealwound", 5);
    b.heal(me, 50);
    expect(me.hp).toBe(10);
    const i = use(b, "t-mend");
    expect(b.canUseMove(me, i).ok).toBe(false);
    expect(me.hp).toBe(10);
  });

  it("tar makes Fire twice as effective", async () => {
    const { b, me, foe } = await duel();
    expect(b.effectiveness("Fire", foe, me)).toBe(2);
    foe.volatiles.set("t-tar", -1);
    expect(b.effectiveness("Fire", foe, me)).toBe(4);
  });

  it("a ban switches off the held item", async () => {
    const { b, foe } = await duel();
    const atk = b.stat(foe, "atk");
    foe.volatiles.set("t-ban", 5);
    expect(b.stat(foe, "atk")).toBe(atk / 2);
  });

  it("dread needs sleep, hurts each turn and ends on waking", async () => {
    const { b, foe } = await duel();
    use(b, "t-dreadful");
    expect(foe.volatiles.has("t-dread")).toBe(false);
    foe.status = "slp"; foe.sleepTurns = 3;
    use(b, "t-dreadful");
    expect(foe.volatiles.has("t-dread")).toBe(true);
    const hp = foe.hp;
    b.volatileResiduals(foe);
    expect(foe.hp).toBe(hp - Math.floor(foe.maxHp / 4));
    foe.status = null;
    b.volatileResiduals(foe);
    expect(foe.volatiles.has("t-dread")).toBe(false);
  });
});

describe("healing and stat effects aimed at the target", () => {
  it("a soothing move heals the target", async () => {
    const { b, foe } = await duel();
    foe.hp = 1;
    use(b, "t-soothe");
    expect(foe.hp).toBe(1 + Math.floor(foe.maxHp / 2));
  });

  it("sap heals by the target's Attack before lowering it", async () => {
    const { b, me, foe } = await duel();
    me.hp = 1;
    const atk = b.stagedStat(foe, "atk"); // with its stages, without what its ability adds
    use(b, "t-sap");
    expect(me.hp).toBe(Math.min(me.maxHp, 1 + atk));
    expect(foe.boosts.atk).toBe(-1);
  });

  it("smog clears only the target's stat changes", async () => {
    const { b, me, foe } = await duel();
    me.boosts.atk = 2; foe.boosts.def = 3;
    use(b, "t-smog");
    expect(foe.boosts.def).toBe(0);
    expect(me.boosts.atk).toBe(2);
  });

  it("a drench lowers stats only on a poisoned target", async () => {
    const { b, foe } = await duel();
    use(b, "t-drench");
    expect(foe.boosts.spe).toBe(0);
    foe.status = "psn";
    use(b, "t-drench");
    expect(foe.boosts.spe).toBe(-1);
  });

  it("perching drops the type for the turn, leaving the fallback type", async () => {
    const { b, me } = await duel();
    use(b, "t-perch");
    expect(me.types).toEqual(["Normal"]);
    me.volatiles.delete("t-perch");
    expect(me.types).toEqual(["Fire"]);
  });

  it("a sleep-only move works only while asleep", async () => {
    const { b, me, foe } = await duel();
    use(b, "t-mumble");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    me.status = "slp"; me.sleepTurns = 3;
    const hp = foe.hp;
    use(b, "t-mumble");
    expect(foe.hp).toBeLessThan(hp);
  });

  it("cleansing cures the target and heals the user", async () => {
    const { b, me, foe } = await duel();
    use(b, "t-cleanse");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    foe.status = "brn"; me.hp = 1;
    use(b, "t-cleanse");
    expect(foe.status).toBeNull();
    expect(me.hp).toBe(1 + Math.floor(me.maxHp / 2));
  });

  it("a level wave deals between half and one and a half times the user's level", async () => {
    const { b, foe } = await duel();
    const hp = foe.hp;
    use(b, "t-wave");
    expect(hp - foe.hp).toBeGreaterThanOrEqual(25);
    expect(hp - foe.hp).toBeLessThanOrEqual(75);
  });
});
