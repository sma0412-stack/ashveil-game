import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { TerrainDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, fixtureData, mon } from "./helpers";

// Fields here are invented for the tests and added to the fixture data at runtime.
const ctx = (type: string, power: number) => ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });

const tidal: TerrainDef = {
  id: "t-tidal", name: "Test Tide", typeMultipliers: { Fire: 1.2 }, defaultTurns: 0,
  phases: [
    { id: "high", name: "High", turns: 2, message: "Tide in!", typeMultipliers: { Water: 1.5 }, statModifiers: [{ types: ["Water"], stats: { spe: 2 } }] },
    { id: "low", name: "Low", turns: 1, typeMultipliers: { Water: 0.5 }, accuracyMultiplier: 0.8 },
  ],
  events: [{ id: "surge", every: 1, phase: "low", onlyTypes: ["Grass"], boosts: { atk: 1 } }],
};
const quaking: TerrainDef = {
  id: "t-quake", name: "Test Quake", typeMultipliers: {}, defaultTurns: 0,
  events: [{ id: "tremor", every: 3, message: "Quake!", groundedOnly: true, exemptTypes: ["Stone"], damagePercent: 0.1 }],
};
const pulsing: TerrainDef = {
  id: "t-pulse", name: "Test Pulse", typeMultipliers: {}, defaultTurns: 0,
  events: [{ id: "pulse", every: 2, firstTurn: 1, exemptTypes: ["Grass"], damagePercent: 0.0625, healTypes: ["Grass"], healPercent: 0.125 }],
};
const hazy: TerrainDef = {
  id: "t-haze", name: "Test Haze", typeMultipliers: {}, defaultTurns: 0, accuracyMultiplier: 0.9,
  endOfTurn: [{ exemptTypes: ["Stone"], status: "psn", statusChance: 10 }],
};

describe("cycling and periodic field effects", async () => {
  const data = await fixtureData();
  for (const f of [tidal, quaking, pulsing, hazy]) data.terrains.set(f.id, f);
  const turnEnd = (b: ReturnType<typeof battle>) => { b.turn++; b.endOfTurn(); };

  it("phases run in order, loop, and layer their multipliers on the base field", () => {
    const b = battle(data, [mon(data, "2")], [mon(data, "3")]);
    const mv = data.getMove("1");
    const base = b.computeDamage(active(b, 0), active(b, 1), mv, ctx("Water", 60)).damage;
    b.setTerrain(tidal.id);
    expect(b.log.some((l) => l.includes("Tide in!"))).toBe(true);
    expect(b.currentPhase()?.id).toBe("high");
    const high = b.computeDamage(active(b, 0), active(b, 1), mv, ctx("Water", 60)).damage;
    expect(high / base).toBeCloseTo(1.5, 1);
    turnEnd(b);
    expect(b.currentPhase()?.id).toBe("high");
    turnEnd(b);
    expect(b.currentPhase()?.id).toBe("low");
    expect(b.log.at(-1)).toBe("Low began.");
    const low = b.computeDamage(active(b, 0), active(b, 1), mv, ctx("Water", 60)).damage;
    expect(low / base).toBeCloseTo(0.5, 1);
    // the base field's own multiplier applies in every phase
    const fire = b.computeDamage(active(b, 0), active(b, 1), mv, ctx("Fire", 60)).damage;
    b.terrain = null;
    expect(fire / b.computeDamage(active(b, 0), active(b, 1), mv, ctx("Fire", 60)).damage).toBeCloseTo(1.2, 1);
    b.setTerrain(tidal.id);
    turnEnd(b); turnEnd(b); turnEnd(b);
    expect(b.currentPhase()?.id).toBe("high"); // looped
  });

  it("phase stat modifiers and accuracy apply only while that phase is active", () => {
    const b = battle(data, [mon(data, "2")], [mon(data, "3")], { startTerrain: tidal.id });
    const water = active(b, 0);
    const s0 = b.speed(water);
    expect(b.fieldMods().accuracyMultiplier).toBe(1);
    turnEnd(b); turnEnd(b);
    expect(b.speed(water)).toBe(Math.floor(s0 / 2));
    expect(b.fieldMods().accuracyMultiplier).toBeCloseTo(0.8);
  });

  it("phase-gated events only fire in their phase", () => {
    const b = battle(data, [mon(data, "3")], [mon(data, "2")], { startTerrain: tidal.id });
    turnEnd(b);
    expect(active(b, 0).boosts.atk).toBe(0);
    turnEnd(b); // switches to low after this turn's events
    expect(active(b, 0).boosts.atk).toBe(0);
    turnEnd(b); // low: fires, then cycles back
    expect(active(b, 0).boosts.atk).toBe(1);
    expect(active(b, 1).boosts.atk).toBe(0); // onlyTypes
  });

  it("periodic tremors hit grounded, non-exempt creatures on schedule", () => {
    // Emberkit (Fire, grounded) / Galewing (Air, airborne) / Pebblor (Stone, exempt)
    for (const [id, hit] of [["1", true], ["5", false], ["4", false]] as const) {
      const b = battle(data, [mon(data, id)], [mon(data, "3")], { startTerrain: quaking.id });
      const c = active(b, 0);
      turnEnd(b); turnEnd(b);
      expect(c.hp).toBe(c.maxHp);
      turnEnd(b);
      expect(c.maxHp - c.hp).toBe(hit ? Math.floor(c.maxHp * 0.1) : 0);
      if (hit) expect(b.log).toContain("Quake!");
      const after3 = c.hp;
      turnEnd(b); turnEnd(b);
      expect(c.hp).toBe(after3);
      turnEnd(b);
      expect(after3 - c.hp).toBe(hit ? Math.floor(c.maxHp * 0.1) : 0);
    }
  });

  it("a pulse can heal some types and hurt the rest, starting on firstTurn", () => {
    const b = battle(data, [mon(data, "3")], [mon(data, "1")], { startTerrain: pulsing.id });
    const grass = active(b, 0), other = active(b, 1);
    grass.hp = Math.floor(grass.maxHp / 2);
    turnEnd(b); // turn 1 fires
    expect(grass.hp).toBe(Math.floor(grass.maxHp / 2) + Math.floor(grass.maxHp * 0.125));
    expect(other.maxHp - other.hp).toBe(Math.floor(other.maxHp * 0.0625));
    const g = grass.hp;
    turnEnd(b); // turn 2 doesn't
    expect(grass.hp).toBe(g);
    turnEnd(b); // turn 3 does
    expect(grass.hp).toBeGreaterThan(g);
  });

  it("field status rolls use statusChance and skip exempt types", () => {
    const b = battle(data, [mon(data, "1")], [mon(data, "4")], { startTerrain: hazy.id });
    b.rng = new ScriptedRng([0.5]); // 50 >= 10: no poison
    b.endOfTurn();
    expect(active(b, 0).status).toBeNull();
    b.rng = new ScriptedRng([0.05]);
    b.endOfTurn();
    expect(active(b, 0).status).toBe("psn");
    expect(active(b, 1).status).toBeNull(); // Stone is exempt
    expect(b.fieldMods().accuracyMultiplier).toBeCloseTo(0.9);
  });

  it("the validator reports bad phases, events and types", async () => {
    const d = await loadGameDataFromDir(FIXTURE_DIR);
    d.terrains.set("t-bad", {
      id: "t-bad", name: "Bad", typeMultipliers: { Plasma: 2 }, defaultTurns: 0,
      phases: [{ id: "a", name: "A", turns: 0 }],
      events: [{ id: "e", every: 0, phase: "zzz", status: "doom" as never }],
    });
    const errs = d.validate().filter((e) => e.startsWith("field t-bad"));
    expect(errs.some((e) => e.includes("Plasma"))).toBe(true);
    expect(errs.some((e) => e.includes("phase a must last"))).toBe(true);
    expect(errs.some((e) => e.includes("every >= 1"))).toBe(true);
    expect(errs.some((e) => e.includes("unknown phase zzz"))).toBe(true);
    expect(errs.some((e) => e.includes("unknown status doom"))).toBe(true);
  });
});

describe("Ashveil Confluence field data", () => {
  // Checks the shape of the authored data file, not any particular numbers.
  const fields = JSON.parse(readFileSync(join(__dirname, "..", "data", "fields.json"), "utf8")).terrains as TerrainDef[];
  const conf = fields.filter((f) => f.id.startsWith("confluence-"));

  it("defines one field per Confluence, all permanent", () => {
    expect(conf).toHaveLength(12);
    expect(conf.every((f) => f.defaultTurns === 0 && !!f.description)).toBe(true);
  });
  it("has the tidal cycle, tremors and the Root Heart pulse", () => {
    const by = (id: string) => conf.find((f) => f.id === id)!;
    expect(by("confluence-luminae-grotto").phases?.map((p) => p.id)).toEqual(["high-tide", "low-tide"]);
    expect(by("confluence-verdant-hollow").events?.some((e) => e.id === "tremor")).toBe(true);
    expect(by("confluence-wasteland-bastion").events?.some((e) => e.id === "tremor")).toBe(true);
    expect(by("confluence-rootwyrm-sanctum").events?.some((e) => e.id === "root-heart-pulse")).toBe(true);
  });
});
