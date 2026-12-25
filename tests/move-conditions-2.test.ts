import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves exercising field-typed moves, damage returns, Retaliate-style power and grounding.
const MOVES: Partial<MoveDef>[] = [
  { id: "sky-orb", category: "special", power: 50, typeByField: { weather: { rain: "Water" }, terrain: { "spark-field": "Fire" }, groundedOnly: true, powerMultiplier: 2 } },
  { id: "bash", power: 60 },
  { id: "beam", category: "special", power: 60 },
  { id: "payback-x2", category: "physical", power: 0, fixedDamage: { kind: "counter", category: "physical", value: 2 } },
  { id: "payback-any", category: "physical", power: 0, fixedDamage: { kind: "counter", value: 1.5 } },
  { id: "avenge", power: 70, powerBoost: [{ when: "allyFaintedLastTurn", multiplier: 2 }] },
  { id: "pebble", type: "Stone", power: 50, onHitEffects: [{ type: "volatile", volatile: "downed" }] },
  { id: "quake", type: "Earth", power: 60 },
];
async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  data.volatiles.set("downed", { id: "downed", name: "downed", startMessage: "{name} fell straight down!", endMessage: "", grounds: true, onlyIfAirborne: true, endsInvulnerable: ["air"] } as never);
  return data;
}
const use = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("field-typed and situational moves", () => {
  it("takes its type and doubled power from the weather, or the terrain when grounded", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["sky-orb"] })], [mon(data, "1", 50)]);
    const me = active(b, 0), mv = data.getMove("sky-orb");
    expect(b.resolveMoveType(me, mv)).toMatchObject({ type: "Normal", powerMult: 1 });
    b.weather = { id: "rain", turns: 3 };
    expect(b.resolveMoveType(me, mv)).toMatchObject({ type: "Water", powerMult: 2 });
    b.weather = null; b.terrain = { id: "spark-field", turns: 3 };
    expect(b.resolveMoveType(me, mv)).toMatchObject({ type: "Fire", powerMult: 2 });
    me.typeOverride = ["Air"];
    expect(b.resolveMoveType(me, mv).type).toBe("Normal");
  });
  it("Counter-style moves return the last hit of the right category, and fail without one", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["payback-x2", "payback-any"] })], [mon(data, "1", 50, { moves: ["bash", "beam"] })]);
    const me = active(b, 0), foe = active(b, 1);
    foe.stats.hp = 999; foe.hp = 999; me.stats.hp = 999; me.hp = 999;
    b.useMove(me, use(0));
    expect(b.log).toContain("But it failed!");
    b.useMove(foe, use(0));
    const taken = 999 - me.hp;
    b.useMove(me, use(0));
    expect(foe.hp).toBe(999 - taken * 2);
    b.clearTurnFlags();
    b.useMove(foe, use(1));
    const taken2 = me.lastHits.any!.amount;
    const before = foe.hp;
    b.useMove(me, use(0));
    expect(foe.hp).toBe(before);
    b.useMove(me, use(1));
    expect(foe.hp).toBe(before - Math.floor(taken2 * 1.5));
  });
  it("doubles power when an ally fainted on the previous turn", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["avenge"] })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1), mv = data.getMove("avenge");
    b.turn = 5;
    expect(b.basePowerFor(me, foe, mv)).toBe(70);
    b.sides[0].lastFaintTurn = b.turn - 1;
    expect(b.basePowerFor(me, foe, mv)).toBe(140);
    b.sides[0].lastFaintTurn = b.turn - 2;
    expect(b.basePowerFor(me, foe, mv)).toBe(70);
  });
  it("a grounding hit removes an airborne type's Earth immunity, and only starts on airborne targets", async () => {
    const data = await setup();
    const b = battle(data, [mon(data, "3", 50, { moves: ["pebble", "quake"] })], [mon(data, "5", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.effectiveness("Earth", foe)).toBe(0);
    b.useMove(me, use(0));
    expect(foe.volatiles.has("downed")).toBe(true);
    expect(b.isGrounded(foe)).toBe(true);
    expect(b.effectiveness("Earth", foe)).toBe(1);
    const b2 = battle(data, [mon(data, "3", 50, { moves: ["pebble"] })], [mon(data, "1", 50)]);
    b2.useMove(active(b2, 0), use(0));
    expect(active(b2, 1).volatiles.has("downed")).toBe(false);
  });
});

describe("delayed attacks", () => {
  it("lands at the end of the third turn on whoever holds the position, and cannot stack", async () => {
    const data = await setup();
    data.moves.set("far-sight", { id: "far-sight", name: "far-sight", type: "Normal", category: "special", power: 80, accuracy: null, pp: 10, priority: 0,
      target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], delayed: { turns: 3, message: "{name} foresaw an attack!" } } as never);
    const b = battle(data, [mon(data, "3", 50, { moves: ["far-sight"] })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, use(0));
    expect(b.log).toContain("Sproutle foresaw an attack!");
    expect(foe.hp).toBe(foe.maxHp);
    b.useMove(me, use(0));
    expect(b.log.at(-1)).toBe("But it failed!");
    b.landFutureAttacks();
    b.landFutureAttacks();
    expect(foe.hp).toBe(foe.maxHp);
    b.landFutureAttacks();
    expect(b.log).toContain("Foe Emberkit took the far-sight attack!");
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(b.futureAttacks).toHaveLength(0);
  });
});

describe("protection-breaking moves", () => {
  it("removes the target's protection and hits, so later moves land too", async () => {
    const data = await setup();
    data.moves.set("trick-jab", { id: "trick-jab", name: "trick-jab", type: "Normal", category: "physical", power: 30, accuracy: null, pp: 10, priority: 2, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], breaksProtect: { message: "{name} was tricked!" } } as never);
    data.moves.set("guarded-bash", { id: "guarded-bash", name: "guarded-bash", type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: ["protect"] } as never);
    data.volatiles.set("guard", { id: "guard", name: "guard", duration: 1, protect: {} } as never);
    const b = battle(data, [mon(data, "3", 50, { moves: ["guarded-bash", "trick-jab"] })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    foe.volatiles.set("guard", 1);
    b.useMove(me, use(0));
    expect(foe.hp).toBe(foe.maxHp);
    b.useMove(me, use(1));
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(foe.volatiles.has("guard")).toBe(false);
    expect(b.log.some((l) => l.includes("was tricked!"))).toBe(true);
    const hp = foe.hp;
    b.useMove(me, use(0));
    expect(foe.hp).toBeLessThan(hp);
  });
});

describe("hitting airborne targets", () => {
  async function setupAir() {
    const data = await setup();
    data.moves.set("arrows", { id: "arrows", name: "arrows", type: "Earth", category: "physical", power: 90, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [{ type: "volatile", volatile: "downed" }], flags: [], hitsAirborne: true } as never);
    data.abilities.set("floaty", { id: "floaty", name: "floaty", hooks: { onImmunity: { types: ["Earth"], airborne: true } } } as never);
    return data;
  }
  it("a floating ability keeps the holder off the ground, and Gravity or a grounding hit cancels it", async () => {
    const data = await setupAir();
    const b = battle(data, [mon(data, "3", 50, { moves: ["quake", "arrows"] })], [mon(data, "1", 50, { ability: "floaty" })]);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.isGrounded(foe)).toBe(false);
    b.useMove(me, use(0));
    expect(foe.hp).toBe(foe.maxHp);
    b.pseudo.set("heavy-gravity", 5);
    expect(b.isGrounded(foe)).toBe(true);
    b.useMove(me, use(0));
    expect(foe.hp).toBeLessThan(foe.maxHp);
    b.pseudo.delete("heavy-gravity");
    foe.hp = foe.maxHp;
    b.useMove(me, use(1));
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(b.isGrounded(foe)).toBe(true);
    const hp = foe.hp;
    b.useMove(me, use(0));
    expect(foe.hp).toBeLessThan(hp);
  });
  it("hits an airborne type for neutral damage and grounds it", async () => {
    const data = await setupAir();
    const b = battle(data, [mon(data, "3", 50, { moves: ["arrows"] })], [mon(data, "5", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.effectiveness("Earth", foe, me, data.getMove("arrows"))).toBe(1);
    expect(b.effectiveness("Earth", foe, me)).toBe(0);
    b.useMove(me, use(0));
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(b.isGrounded(foe)).toBe(true);
  });
});
