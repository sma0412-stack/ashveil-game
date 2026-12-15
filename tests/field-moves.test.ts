import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { HazardDef, MoveDef, SideConditionDef, TerrainDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Hazards, side conditions, terrains and moves here are invented for the test.
// Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air (airborne).
// Fixture moves: 1 Fire special 60, 2 Water special 60, 3 Grass physical 60, 7 Normal physical 40 +1 priority.

async function setup(o: { hazards?: HazardDef[]; conditions?: SideConditionDef[]; terrains?: TerrainDef[]; moves?: Partial<MoveDef>[] } = {}) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const h of o.hazards ?? []) data.hazards.set(h.id, h);
  for (const c of o.conditions ?? []) data.sideConditions.set(c.id, c);
  for (const t of o.terrains ?? []) data.terrains.set(t.id, t);
  for (const m of o.moves ?? []) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "field",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  return data;
}
const ctx = (type: string, power: number) => ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });
const use = (b: ReturnType<typeof battle>, side: 0 | 1, moveIndex = 0) => b.useMove(active(b, side), { kind: "move", slot: 0, moveIndex });

describe("entry hazards", () => {
  it("a status hazard poisons by layer count and is absorbed by a grounded creature of the listed type", async () => {
    const data = await setup({ hazards: [{ id: "barbs", name: "Barbs", maxLayers: 2, groundedOnly: true, kind: "layered", statusByLayer: ["psn", "tox"], absorbedByTypes: ["Earth"] }] });
    const b = battle(data, [mon(data, "2"), mon(data, "1"), mon(data, "4")], [mon(data, "3")]);
    b.sides[0].hazards.set("barbs", 1);
    b.doSwitch(b.sides[0], 0, 1);
    expect(active(b, 0).status).toBe("psn");
    b.sides[0].hazards.set("barbs", 2);
    b.doSwitch(b.sides[0], 0, 0);
    expect(active(b, 0).status).toBe("tox");
    b.doSwitch(b.sides[0], 0, 2);
    expect(active(b, 0).status).toBeNull();
    expect(b.sides[0].hazards.has("barbs")).toBe(false);
  });

  it("a stat hazard lowers the grounded entrant's stats and skips airborne ones", async () => {
    const data = await setup({ hazards: [{ id: "web", name: "Web", maxLayers: 1, groundedOnly: true, kind: "layered", boosts: { spe: -1 } }] });
    const b = battle(data, [mon(data, "2"), mon(data, "1"), mon(data, "5")], [mon(data, "3")]);
    b.sides[0].hazards.set("web", 1);
    b.doSwitch(b.sides[0], 0, 1);
    expect(active(b, 0).boosts.spe).toBe(-1);
    b.doSwitch(b.sides[0], 0, 2);
    expect(active(b, 0).boosts.spe).toBe(0);
  });
});

describe("side conditions", () => {
  it("a screen covering any category halves both kinds of hit, and two screens do not stack", async () => {
    const data = await setup({ conditions: [
      { id: "veil", name: "Veil", defaultTurns: 5, damageReduction: { category: "any", multiplier: 0.5 } },
      { id: "wall", name: "Wall", defaultTurns: 5, damageReduction: { category: "special", multiplier: 0.5 } },
    ] });
    const b = battle(data, [mon(data, "2")], [mon(data, "3")]);
    const d = (move: string, type: string) => b.computeDamage(active(b, 0), active(b, 1), data.getMove(move), ctx(type, 60)).damage;
    const sp = d("2", "Water");
    b.sides[1].conditions.set("veil", 5);
    const veiled = d("2", "Water");
    expect(veiled).toBeLessThan(sp);
    b.sides[1].conditions.set("wall", 5);
    expect(d("2", "Water")).toBe(veiled);
  });

  it("a condition that needs a weather fails without it and uses its own start message", async () => {
    const data = await setup({
      conditions: [{ id: "frostveil", name: "Frost Veil", defaultTurns: 5, requiresWeather: ["downpour"], startMessage: "{name} raised a veil!" }],
      moves: [{ id: "raise-veil", target: "allySide", onHitEffects: [{ type: "setSideCondition", condition: "frostveil" }] }],
    });
    const b = battle(data, [mon(data, "1", 50, { moves: ["raise-veil"] })], [mon(data, "3")]);
    use(b, 0);
    expect(b.sides[0].conditions.has("frostveil")).toBe(false);
    expect(b.log.at(-1)).toBe("But it failed!");
    b.setWeather("downpour");
    use(b, 0);
    expect(b.sides[0].conditions.get("frostveil")).toBe(5);
    expect(b.log).toContain(`${active(b, 0).name} raised a veil!`);
  });

  it("status and stat-drop guards block the other side only", async () => {
    const data = await setup({
      conditions: [{ id: "guard", name: "Guard", defaultTurns: 5, blocksStatus: true }, { id: "fog", name: "Fog", defaultTurns: 5, blocksStatDrops: true }],
    });
    const b = battle(data, [mon(data, "2")], [mon(data, "3")]);
    const me = active(b, 0), foe = active(b, 1);
    b.sides[0].conditions.set("guard", 5);
    b.inflictStatus(me, "par", foe);
    expect(me.status).toBeNull();
    expect(b.log.at(-1)).toBe(`${me.name} is protected by Guard!`);
    b.sides[0].conditions.set("fog", 5);
    b.boost(me, { atk: -1 }, foe);
    expect(me.boosts.atk).toBe(0);
    b.boost(me, { atk: -1 }, me);
    expect(me.boosts.atk).toBe(-1);
  });
});

describe("terrains", () => {
  // species 1 (grounded) is used as the attacker because species 2's ability starts a weather
  const glow: TerrainDef = { id: "glow", name: "Glow Field", defaultTurns: 5, typeMultipliers: { Fire: 1.3 }, groundedAttackerOnly: true,
    groundedTargetTypeMultipliers: { Water: 0.5 }, preventStatus: ["slp"], blockPriority: true };

  it("boosts only grounded attackers and weakens a type against grounded targets", async () => {
    const data = await setup({ terrains: [glow] });
    const b = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const air = battle(data, [mon(data, "5")], [mon(data, "3")]);
    const d = (x: ReturnType<typeof battle>, move: string, type: string) => x.computeDamage(active(x, 0), active(x, 1), data.getMove(move), ctx(type, 60)).damage;
    const fire = d(b, "1", "Fire"), water = d(b, "2", "Water"), airFire = d(air, "1", "Fire");
    b.setTerrain("glow");
    air.setTerrain("glow");
    expect(d(b, "1", "Fire")).toBeGreaterThan(fire);
    expect(d(b, "2", "Water")).toBeLessThan(water);
    expect(d(air, "1", "Fire")).toBe(airFire); // airborne attacker: no boost
  });

  it("stops listed statuses and foes' priority moves against grounded creatures", async () => {
    const data = await setup({ terrains: [glow] });
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"] })], [mon(data, "3")]);
    b.setTerrain("glow");
    b.inflictStatus(active(b, 1), "slp", active(b, 0));
    expect(active(b, 1).status).toBeNull();
    const hp = active(b, 1).hp;
    use(b, 0);
    expect(active(b, 1).hp).toBe(hp);
    expect(b.log.at(-1)).toBe(`${active(b, 1).name} is protected by the Glow Field!`);
  });

  it("a weather or terrain move fails when the same one is already up", async () => {
    const data = await setup({ terrains: [glow], moves: [
      { id: "call-rain", onHitEffects: [{ type: "setWeather", weather: "downpour" }] },
      { id: "call-glow", onHitEffects: [{ type: "setTerrain", terrain: "glow" }] },
    ] });
    const b = battle(data, [mon(data, "1", 50, { moves: ["call-rain", "call-glow"] })], [mon(data, "3")]);
    use(b, 0, 0);
    expect(b.weather?.id).toBe("downpour");
    use(b, 0, 0);
    expect(b.log.at(-1)).toBe("But it failed!");
    use(b, 0, 1);
    expect(b.terrain?.id).toBe("glow");
    use(b, 0, 1);
    expect(b.log.at(-1)).toBe("But it failed!");
  });
});
