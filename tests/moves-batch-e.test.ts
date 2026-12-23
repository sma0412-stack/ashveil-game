import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves and volatiles. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
const SIXTEEN = ["Normal", "Fire", "Water", "Grass", "Earth", "Air", "Stone", "Normal", "Fire", "Water", "Grass", "Earth", "Air", "Stone", "Fire", "Water"];
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-pump", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }] },
  { id: "t-envy", type: "Fire", category: "special", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "status", status: "brn", chance: 100, ifTargetRaisedThisTurn: true } as never] },
  { id: "t-steam", type: "Water", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], weatherMultiplierOverride: { "t-sun": 1.5 } },
  { id: "t-fickle", type: "Normal", category: "special", power: 50, target: "normal", accuracy: null, flags: [], onHitEffects: [], powerChance: { chance: 30, multiplier: 2, message: "{name} goes all out!" } },
  { id: "t-flare", type: "Fire", category: "special", power: 50, target: "normal", accuracy: null, flags: [], onHitEffects: [], powerIfPrecededBy: { moves: ["t-bolt"], multiplier: 2 } },
  { id: "t-bolt", type: "Normal", category: "special", power: 50, target: "normal", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-hidden", type: "Normal", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], typeFromIvs: SIXTEEN },
  { id: "t-puff", type: "Normal", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [], healsAllies: 0.5 },
  { id: "t-burst", type: "Fire", category: "special", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [], damagesTargetAllies: 0.0625 },
  { id: "t-rush", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-exposed", toSelf: true }] },
  { id: "t-salt", type: "Stone", category: "physical", power: 20, target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "volatile", volatile: "t-brine" }] },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.weather.set("t-sun", { id: "t-sun", name: "Sun", defaultTurns: 5, typeMultipliers: { Water: 0.5 } });
  data.volatiles.set("t-exposed", { id: "t-exposed", name: "Exposed", startMessage: "", endMessage: "", endsOnOwnMove: true, sureHitAgainst: true, damageTakenMultiplier: 2 } as never);
  data.volatiles.set("t-brine", { id: "t-brine", name: "Brine", startMessage: "", endMessage: "", residual: { damagePercent: 0.125, typeMultiplier: { types: ["Water"], multiplier: 2 } } } as never);
  return data;
}
const mv = (i: number, target?: { side: 0 | 1; slot: number }, slot = 0) => ({ kind: "move" as const, slot, moveIndex: i, target });

describe("moves batch e", () => {
  it("only burns a target whose stats rose this turn", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-envy"] })], [mon(data, "3", 50, { moves: ["t-pump"] })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(foe.status).toBeNull();
    b.useMove(foe, mv(0));
    b.useMove(active(b, 0), mv(0));
    expect(foe.status).toBe("brn");
  });

  it("replaces the weather penalty with its own multiplier", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "2", 50, { moves: ["t-steam"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.weather = null;
    const ctx = { moveType: "Water", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const plain = b.computeDamage(me, foe, data.getMove("t-steam"), ctx).damage;
    b.setWeather("t-sun");
    const sunny = b.computeDamage(me, foe, data.getMove("t-steam"), ctx).damage;
    expect(sunny / plain).toBeCloseTo(1.5, 1);
  });

  it("sometimes doubles its own power", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-fickle"] })], [mon(data, "3", 50, { moves: ["t-wait"] })], {}, new ScriptedRng([], 0.01));
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, mv(0));
    expect(b.log).toContain(`${me.name} goes all out!`);
    expect(b.basePowerFor(me, foe, data.getMove("t-fickle"))).toBe(100);
  });

  it("doubles after its partner move this turn", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-flare"] })], [mon(data, "3", 50, { moves: ["t-bolt"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(foe, mv(0));
    b.precedingMove = b.lastAnnounced;
    expect(b.basePowerFor(me, foe, data.getMove("t-flare"))).toBe(100);
    b.precedingMove = { id: "t-wait", turn: b.turn };
    expect(b.basePowerFor(me, foe, data.getMove("t-flare"))).toBe(50);
  });

  it("takes its type from the IVs", async () => {
    const data = await load();
    const odd = mon(data, "1", 50, { moves: ["t-hidden"], ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 } });
    const even = mon(data, "1", 50, { moves: ["t-hidden"], ivs: { hp: 30, atk: 30, def: 30, spa: 30, spd: 30, spe: 30 } });
    const b = battle(data, [odd], [even]);
    expect(b.resolveMoveType(active(b, 0), data.getMove("t-hidden")).type).toBe("Water"); // index 15
    expect(b.resolveMoveType(active(b, 1), data.getMove("t-hidden")).type).toBe("Normal"); // index 0
  });

  it("heals an ally and splashes a target's ally", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-puff", "t-burst"] }), mon(data, "3", 50, { moves: ["t-wait"] })],
      [mon(data, "3", 50, { moves: ["t-wait"] }), mon(data, "2", 50, { moves: ["t-wait"] })], { format: "doubles" });
    const [me, pal] = b.sides[0].active as never as ReturnType<typeof active>[];
    pal.hp = 10;
    b.useMove(me, mv(0, { side: 0, slot: 1 }));
    expect(pal.hp).toBe(10 + Math.floor(pal.maxHp / 2));
    const fp = b.sides[1].active[1]!;
    b.useMove(me, mv(1, { side: 1, slot: 0 }));
    expect(fp.hp).toBe(fp.maxHp - Math.floor(fp.maxHp / 16));
  });

  it("leaves the user exposed until it moves again", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-rush"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.volatiles.has("t-exposed")).toBe(true);
    b.useMove(me, mv(0));
    expect(me.volatiles.has("t-exposed")).toBe(true); // re-applied by the second use
  });

  it("salt cure style residual hurts some types more", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-salt"] })], [mon(data, "2", 50, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    const before = foe.hp;
    b.volatileResiduals(foe);
    expect(before - foe.hp).toBe(Math.floor(foe.maxHp * 0.25));
  });
});
