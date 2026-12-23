import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves, volatiles and side conditions. Fixture species: 1 Fire, 2 Water, 3 Grass. Fixture move 1: Fire special 60;
// move 7: Normal physical 40 (+1 priority); move 20: Normal special 50.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-gift", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "giveItem" }] },
  { id: "t-cheer", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "nothing", message: "{name} cheered!" }] },
  { id: "t-party", category: "status", target: "allySide", accuracy: null, flags: [], onHitEffects: [{ type: "prizeMultiplier", multiplier: 2 }] },
  { id: "t-coins", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [], scattersMoney: 5 },
  { id: "t-spark-rain", category: "status", target: "field", accuracy: null, priority: 1, flags: [], onHitEffects: [{ type: "turnRetype", from: "Normal", to: "Fire" }] },
  { id: "t-mirror-dance", type: "Normal", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], typeFromUser: true },
  { id: "t-kin", type: "Normal", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], needsSharedType: true },
  { id: "t-shell", type: "Normal", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], categoryByBetterStat: true },
  { id: "t-mat", category: "status", target: "allySide", accuracy: null, flags: [], firstTurnOnly: true, onHitEffects: [{ type: "setSideCondition", condition: "t-mat" }] },
  { id: "t-jab", type: "Normal", category: "special", power: 50, target: "normal", accuracy: null, flags: ["protect"], onHitEffects: [] },
  { id: "t-dust", category: "status", target: "normal", accuracy: null, priority: 1, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-dust" }] },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.sideConditions.set("t-mat", { id: "t-mat", name: "Mat", defaultTurns: 1, guards: { damaging: true }, silentEnd: true, startMessage: "A mat went up!" } as never);
  data.volatiles.set("t-dust", { id: "t-dust", name: "Dust", startMessage: "{name} is dusty!", endMessage: "", duration: 1,
    blowsUpOnType: { type: "Fire", damagePercent: 0.25, message: "{name} went up in flames!" } } as never);
  data.items.set("t-rock", { id: "t-rock", name: "Rock", category: "held", held: {} } as never);
  return data;
}
const mv = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("items, messages and money", () => {
  it("hands the user's item to a target with none, and fails otherwise", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-gift"], item: "t-rock" })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    b.useMove(active(b, 0), mv(0));
    expect(active(b, 1).item).toBe("t-rock");
    expect(active(b, 0).item).toBeNull();
    b.useMove(active(b, 0), mv(0));
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });
  it("shows a custom message, scatters money and multiplies the prize", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-cheer", "t-party", "t-coins"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(b.log).toContain(`${me.name} cheered!`);
    b.useMove(me, mv(1));
    b.useMove(me, mv(2));
    expect(b.prizeMultiplier).toBe(2);
    expect(b.moneyScattered).toBe(250);
  });
});

describe("types", () => {
  it("retypes moves for the rest of the turn only", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-spark-rain", "t-wait"] })], [mon(data, "1", 50, { moves: ["20"] })]);
    const foe = active(b, 1);
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log).toContain("It's super effective!");
    const from = b.log.length;
    b.runTurn([mv(1)], [mv(0)]);
    expect(b.log.slice(from)).not.toContain("It's super effective!");
    expect(b.log.slice(from).some((l) => l.startsWith(`${foe.name} used`))).toBe(true);
  });
  it("takes the user's primary type, and needs a shared type", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-mirror-dance", "t-kin"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    expect(b.resolveMoveType(me, data.getMove("t-mirror-dance")).type).toBe("Fire");
    const foe = active(b, 1);
    b.useMove(me, mv(1));
    expect(foe.hp).toBe(foe.maxHp);
    expect(b.log[b.log.length - 1]).toBe(`It doesn't affect ${foe.name}...`);
  });
  it("turns physical and contact when the user's Attack side is stronger", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-shell"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    me.stats.atk = 300; me.stats.spa = 50;
    const hp = foe.hp;
    b.useMove(me, mv(0));
    const physDmg = hp - foe.hp;
    me.stats.atk = 50; me.stats.spa = 300; foe.ref.hp = foe.maxHp;
    b.useMove(me, mv(0));
    expect(physDmg).toBeGreaterThan(0);
    expect(Math.abs(physDmg - (foe.maxHp - foe.hp))).toBeLessThan(physDmg); // both sides do real damage
  });
});

describe("guards and powder", () => {
  it("blocks damaging moves on the first turn only", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-mat"] })], [mon(data, "2", 50, { moves: ["t-jab"] })]);
    const me = active(b, 0);
    me.stats.spe = 999;
    b.runTurn([mv(0)], [mv(0)]);
    expect(me.hp).toBe(me.maxHp);
    expect(b.log).toContain(`Mat protected ${me.name}!`);
    b.runTurn([mv(0)], [mv(0)]);
    expect(me.hp).toBeLessThan(me.maxHp);
  });
  it("a powdered creature that tries a Fire move hurts itself instead", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "2", 50, { moves: ["t-dust"] })], [mon(data, "1", 50, { moves: ["1"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.runTurn([mv(0)], [mv(0)]);
    expect(me.hp).toBe(me.maxHp);
    expect(foe.hp).toBe(foe.maxHp - Math.round(foe.maxHp / 4));
    expect(b.log).toContain(`${foe.name} went up in flames!`);
  });
});
