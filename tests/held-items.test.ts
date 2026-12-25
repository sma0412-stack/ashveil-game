import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { ItemDef, MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented items for the held-item hooks. Fixture species: 1 Fire, 2 Water (Rain Call), 3 Grass, 4 Stone/Earth, 5 Normal/Air.
const ITEMS: ItemDef[] = [
  { id: "sharp-sash", name: "Sharp Sash", category: "held", held: { superEffectiveMultiplier: 1.2 } },
  { id: "plated-coat", name: "Plated Coat", category: "held", held: { statMultipliers: { spd: 1.5 }, blocksStatusMoves: true } },
  { id: "long-clay", name: "Long Clay", category: "held", held: { extendsTurns: { "barrier-veil": 8, downpour: 8 } } },
  { id: "fire-berry", name: "Fire Berry", category: "held", held: { resistBerry: { type: "Fire" } } },
  { id: "tempo-ring", name: "Tempo Ring", category: "held", held: { consecutiveBoost: { step: 0.2, max: 2 } } },
  { id: "calm-herb", name: "Calm Herb", category: "held", held: { curesVolatiles: ["taunt"] } },
  { id: "rush-orb", name: "Rush Orb", category: "held", held: { onIntimidatedStats: { spe: 1 } } },
  { id: "cure-berry", name: "Cure Berry", category: "held", held: { curesStatus: true } },
  { id: "burn-berry", name: "Burn Berry", category: "held", held: { curesStatus: ["brn"] } },
  { id: "strong-band", name: "Strong Band", category: "held", held: { categoryBoost: { category: "physical", multiplier: 1.1 } } },
] as ItemDef[];
const MOVES: Partial<MoveDef>[] = [
  { id: "plain", power: 60 },
  { id: "ember-hit", type: "Fire", power: 60 },
  { id: "chill", category: "status", target: "self" },
  { id: "veil", category: "status", target: "allySide", onHitEffects: [{ type: "setSideCondition", condition: "barrier-veil" }] },
  { id: "rain-up", category: "status", target: "field", onHitEffects: [{ type: "setWeather", weather: "downpour" }] },
  { id: "jeer", category: "status", onHitEffects: [{ type: "volatile", volatile: "taunt" }] },
  { id: "zap-wave", category: "status", onHitEffects: [{ type: "status", status: "par" }] },
  { id: "spark", power: 60, category: "special" },
];
async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const it of ITEMS) data.items.set(it.id, it);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  data.volatiles.set("taunt", { id: "taunt", name: "Taunt", duration: 3 } as VolatileDef);
  data.abilities.set("glare", { id: "glare", name: "Glare", hooks: { onSwitchIn: { foeStats: { atk: -1 } } } } as never);
  return data;
}
const ctx = (moveType: string, power = 60) => ({ moveType, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });
const move = (i = 0) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("held items", () => {
  it("Expert Belt style: 1.2x only on super-effective hits", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["ember-hit", "plain"] })], [mon(data, "3", 50)]);
    const me = active(b, 0), foe = active(b, 1), ember = data.getMove("ember-hit"), plain = data.getMove("plain");
    const e0 = b.computeDamage(me, foe, ember, ctx("Fire")).damage, p0 = b.computeDamage(me, foe, plain, ctx("Normal")).damage;
    me.item = "sharp-sash";
    expect(b.computeDamage(me, foe, ember, ctx("Fire")).damage).toBeGreaterThan(e0);
    expect(b.computeDamage(me, foe, plain, ctx("Normal")).damage).toBe(p0);
  });
  it("Assault Vest style: status moves can't be chosen", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["plain", "chill"], item: "plated-coat" })], [mon(data, "1", 50)]);
    expect(b.canUseMove(active(b, 0), 1).ok).toBe(false);
    expect(b.validMoves(active(b, 0))).toEqual([0]);
  });
  it("extends side conditions and weather the holder starts", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["veil", "rain-up"], item: "long-clay" })], [mon(data, "1", 50, { moves: ["chill"] })]);
    b.useMove(active(b, 0), move(0));
    expect(b.sides[0].conditions.get("barrier-veil")).toBe(8);
    b.useMove(active(b, 0), move(1));
    expect(b.weather).toEqual({ id: "downpour", turns: 8 });
    const plain = battle(data, [mon(data, "3", 50, { moves: ["veil"] })], [mon(data, "1", 50)]);
    plain.useMove(active(plain, 0), move(0));
    expect(plain.sides[0].conditions.get("barrier-veil")).toBe(5);
  });
  it("resist berries halve one super-effective hit of their type, then are gone", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["ember-hit"] })], [mon(data, "3", 50, { item: "fire-berry" })]);
    const me = active(b, 0), foe = active(b, 1);
    foe.stats.hp = 999; foe.hp = 999;
    const withBerry = b.computeDamage(me, foe, data.getMove("ember-hit"), ctx("Fire")).damage;
    b.useMove(me, move());
    expect(999 - foe.hp).toBe(withBerry);
    expect(foe.item).toBeNull();
    expect(b.log.some((l) => l.includes("weakened the damage"))).toBe(true);
    expect(b.computeDamage(me, foe, data.getMove("ember-hit"), ctx("Fire")).damage).toBeGreaterThan(withBerry);
  });
  it("Metronome style: repeated use of one move hits harder", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["plain"], item: "tempo-ring" })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1), plain = data.getMove("plain");
    me.lastUsedId = "plain";
    me.consecutiveUses = 0;
    const d0 = b.computeDamage(me, foe, plain, ctx("Normal")).damage;
    me.consecutiveUses = 2;
    expect(b.computeDamage(me, foe, plain, ctx("Normal")).damage).toBeGreaterThan(d0);
    foe.stats.hp = 999; foe.hp = 999;
    const use = () => { b.useMove(me, move()); b.turn++; };
    use(); use(); use();
    expect(me.consecutiveUses).toBe(2);
    // a use that doesn't get through ends the row
    data.volatiles.set("t-guard", { id: "t-guard", name: "Guard", startMessage: "", endMessage: "", duration: 1, protect: {} } as never);
    plain.flags = ["protect"];
    foe.volatiles.set("t-guard", 1);
    use();
    foe.volatiles.delete("t-guard");
    use();
    expect(me.consecutiveUses).toBe(0);
  });
  it("Mental Herb style: the volatile is removed at once and the herb used", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["jeer"] })], [mon(data, "1", 50, { item: "calm-herb" })]);
    b.useMove(active(b, 0), move());
    expect(active(b, 1).volatiles.has("taunt")).toBe(false);
    expect(active(b, 1).item).toBeNull();
  });
  it("Adrenaline Orb style: a foe's stat-lowering entry ability raises Speed", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { item: "rush-orb" })], [mon(data, "1", 50, { ability: "glare" })]);
    expect(active(b, 0).boosts.atk).toBe(-1);
    expect(active(b, 0).boosts.spe).toBe(1);
    expect(active(b, 0).item).toBeNull();
  });
  it("Lum Berry style: a new status is cured at once; a listed-status berry only cures that one", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["zap-wave"] })], [mon(data, "1", 50, { item: "cure-berry" })]);
    b.useMove(active(b, 0), move());
    expect(active(b, 1).status).toBeNull();
    expect(active(b, 1).item).toBeNull();
    const b2 = battle(data, [mon(data, "3", 50, { moves: ["zap-wave"] })], [mon(data, "1", 50, { item: "burn-berry" })]);
    b2.useMove(active(b2, 0), move());
    expect(active(b2, 1).status).toBe("par");
    expect(active(b2, 1).item).toBe("burn-berry");
  });
  it("category boosts raise only that category's power", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50)], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    const p0 = b.computeDamage(me, foe, data.getMove("plain"), ctx("Normal", 100)).damage;
    const s0 = b.computeDamage(me, foe, data.getMove("spark"), ctx("Normal", 100)).damage;
    me.item = "strong-band";
    expect(b.computeDamage(me, foe, data.getMove("plain"), ctx("Normal", 100)).damage).toBeGreaterThan(p0);
    expect(b.computeDamage(me, foe, data.getMove("spark"), ctx("Normal", 100)).damage).toBe(s0);
  });
  it("held crit boosters raise the crit stage", async () => {
    const data = await setup();
    data.items.set("keen-lens", { id: "keen-lens", name: "Keen Lens", category: "held", held: { critStage: 2 } } as ItemDef);
    const b = battle(data, [mon(data, "3", 50)], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    (b.rng as unknown as { push: (...v: number[]) => void }).push(0.4); // misses at stage 0 (1/24), hits at stage 2 (1/2)
    expect(b.rollCrit(0, me, foe)).toBe(false);
    me.item = "keen-lens";
    (b.rng as unknown as { push: (...v: number[]) => void }).push(0.4);
    expect(b.rollCrit(0, me, foe)).toBe(true);
  });
});

describe("small rules", () => {
  it("a sure-hit type never misses with the move; others roll accuracy", async () => {
    const data = await setup();
    data.moves.set("venom", { id: "venom", name: "venom", type: "Fire", category: "status", power: 0, accuracy: 50, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], sureHitForTypes: ["Fire"] } as never);
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50)]);
    expect(b.accuracyCheck(active(b, 0), active(b, 1), 50, data.getMove("venom"))).toBe(true); // RNG 0.999 would miss
    expect(b.accuracyCheck(active(b, 1), active(b, 0), 50, data.getMove("venom"))).toBe(false);
  });
  it("itemLost condition: speed doubles once the starting item is gone", async () => {
    const data = await setup();
    data.abilities.set("lighten", { id: "lighten", name: "Lighten", hooks: { statMultipliers: [{ itemLost: true, stats: { spe: 2 } }] } } as never);
    const b = battle(data, [mon(data, "3", 50, { ability: "lighten", item: "fire-berry" })], [mon(data, "1", 50)]);
    const me = active(b, 0), s0 = b.speed(me);
    me.item = null;
    expect(b.speed(me)).toBe(s0 * 2);
  });
  it("alwaysCritAgainst: every hit on a target with that status is critical", async () => {
    const data = await setup();
    data.abilities.set("cruel", { id: "cruel", name: "Cruel", hooks: { alwaysCritAgainst: ["psn", "tox"] } } as never);
    const b = battle(data, [mon(data, "3", 50, { ability: "cruel" })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.rollCrit(0, me, foe)).toBe(false);
    foe.status = "tox";
    expect(b.rollCrit(0, me, foe)).toBe(true);
  });
});
