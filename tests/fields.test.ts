import { describe, expect, it } from "vitest";
import { modify } from "../src/battle/battle";
import { active, battle, fixtureData, mon, moveIdx } from "./helpers";

const ctx = (type: string, power: number) => ({ moveType: type, power, spread: false, crit: false, roll: 15, ignoreTypeChart: false });

describe("Confluence field effects", async () => {
  const data = await fixtureData();
  const field = data.terrains.get("ember-confluence")!;

  it("applies type damage multipliers", () => {
    const plain = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const fielded = battle(data, [mon(data, "1")], [mon(data, "3")], { startTerrain: field.id });
    const mv = data.getMove("1");
    const d0 = plain.computeDamage(active(plain, 0), active(plain, 1), mv, ctx(mv.type, mv.power)).damage;
    const d1 = fielded.computeDamage(active(fielded, 0), active(fielded, 1), mv, ctx(mv.type, mv.power)).damage;
    expect(d1 / d0).toBeCloseTo(field.typeMultipliers[mv.type], 1);
  });

  it("modifies stats of matching types", () => {
    const plain = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const fielded = battle(data, [mon(data, "1")], [mon(data, "3")], { startTerrain: field.id });
    const mult = field.statModifiers![0].stats.spe!;
    expect(fielded.speed(active(fielded, 0))).toBe(Math.floor(plain.speed(active(plain, 0)) * mult));
    expect(fielded.speed(active(fielded, 1))).toBe(plain.speed(active(plain, 1)));
  });

  it("transforms move types with a power multiplier", () => {
    const tr = field.moveTransforms![0];
    const b = battle(data, [mon(data, "4", 50, { moves: ["4"] })], [mon(data, "5")], { startTerrain: field.id });
    const r = b.resolveMoveType(active(b, 0), data.getMove("4"));
    expect(r.type).toBe(tr.toType);
    expect(r.powerMult).toBeCloseTo(tr.powerMultiplier!);
    // the original type could not touch this target; the transformed one can
    const t = active(b, 1);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBeLessThan(t.maxHp);
  });

  it("deals end-of-turn damage to non-exempt types", () => {
    const rule = field.endOfTurn![0];
    const b = battle(data, [mon(data, "1")], [mon(data, "3")], { startTerrain: field.id });
    b.endOfTurn();
    expect(active(b, 0).hp).toBe(active(b, 0).maxHp); // exempt type
    const t = active(b, 1);
    expect(t.maxHp - t.hp).toBe(Math.floor(t.maxHp * rule.damagePercent!));
  });
});

describe("weather", async () => {
  const data = await fixtureData();
  it("boosts and weakens move types and expires", () => {
    const w = data.weather.get("downpour")!;
    const b = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const mv = data.getMove("1");
    const before = b.computeDamage(active(b, 0), active(b, 1), mv, ctx(mv.type, mv.power)).damage;
    b.setWeather(w.id);
    const after = b.computeDamage(active(b, 0), active(b, 1), mv, ctx(mv.type, mv.power)).damage;
    expect(after / before).toBeCloseTo(w.typeMultipliers[mv.type], 1);
    for (let i = 0; i < w.defaultTurns; i++) b.endOfTurn();
    expect(b.weather).toBeNull();
  });
  it("chip weather spares immune types", () => {
    const b = battle(data, [mon(data, "4")], [mon(data, "3")]);
    b.setWeather("sandgale");
    b.endOfTurn();
    expect(active(b, 0).hp).toBe(active(b, 0).maxHp);
    expect(active(b, 1).hp).toBeLessThan(active(b, 1).maxHp);
  });
});

describe("speed control: trick room, tailwind, priority", async () => {
  const data = await fixtureData();
  const order = (log: string[], a: string, b: string) => log.findIndex((l) => l.includes(a)) < log.findIndex((l) => l.includes(b));

  it("faster acts first normally; slower acts first under the reverse-speed pseudo field", () => {
    const fast = () => mon(data, "1", 50, { moves: ["1"], nickname: "Fasty" });
    const slow = () => mon(data, "4", 50, { moves: ["6"], nickname: "Slowy" });
    const b = battle(data, [fast()], [slow()]);
    expect(b.speed(active(b, 0))).toBeGreaterThan(b.speed(active(b, 1)));
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(order(b.log, "Fasty used", "Slowy used")).toBe(true);

    const tr = battle(data, [fast()], [slow()]);
    tr.setPseudo("trick-warp", undefined);
    tr.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(order(tr.log, "Slowy used", "Fasty used")).toBe(true);
  });

  it("the room move itself toggles the field and moves last (negative priority)", () => {
    const b = battle(data, [mon(data, "4", 50, { moves: ["8"] })], [mon(data, "1", 50, { moves: ["1"] })]);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(b.trickRoom).toBe(true);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(b.trickRoom).toBe(false);
  });

  it("priority beats speed", () => {
    const b = battle(data, [mon(data, "4", 50, { moves: ["7"], nickname: "Slowy" })], [mon(data, "1", 50, { moves: ["1"], nickname: "Fasty" })]);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(order(b.log, "Slowy used", "Foe Fasty used")).toBe(true);
  });

  it("tailwind doubles speed for its side and expires", () => {
    const tw = data.sideConditions.get("tailwind-gust")!;
    const b = battle(data, [mon(data, "5", 50, { moves: ["10"] })], [mon(data, "1")]);
    const s0 = b.speed(active(b, 0));
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.speed(active(b, 0))).toBe(Math.floor(s0 * tw.speedMultiplier!));
    for (let i = 0; i < tw.defaultTurns; i++) b.endOfTurn();
    expect(b.speed(active(b, 0))).toBe(s0);
  });
});

describe("gravity-style pseudo field", async () => {
  const data = await fixtureData();
  it("removes listed immunities, grounds airborne types, disables flagged moves, boosts accuracy", () => {
    const g = data.pseudo.get("heavy-gravity")!;
    const b = battle(data, [mon(data, "4", 50, { moves: ["4", "9"] })], [mon(data, "5")]);
    const t = active(b, 1);
    expect(b.effectiveness("Earth", t)).toBe(0);
    expect(b.isGrounded(t)).toBe(false);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 1 });
    expect(b.pseudo.has(g.id)).toBe(true);
    expect(b.effectiveness("Earth", t)).toBe(1);
    expect(b.isGrounded(t)).toBe(true);
    expect(b.canUseMove(t, moveIdx(t, "17")).ok).toBe(false); // flagged move
    const hp = t.hp;
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.hp).toBeLessThan(hp);
  });
});

describe("entry hazards", async () => {
  const data = await fixtureData();

  it("an attack sets a type-scaled hazard that damages switch-ins by effectiveness", () => {
    const hz = data.hazards.get("shards")!;
    const b = battle(data, [mon(data, "4", 50, { moves: ["6"] })], [mon(data, "3", 50), mon(data, "5", 50)]);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.sides[1].hazards.get(hz.id)).toBe(1);
    b.doSwitch(b.sides[1], 0, 1);
    const inc = active(b, 1);
    const eff = data.typeEffectiveness(hz.type!, inc.types);
    expect(inc.maxHp - inc.hp).toBe(Math.floor(inc.maxHp * hz.basePercent! * eff));
  });

  it("layered grounded-only hazards stack and skip airborne creatures", () => {
    const hz = data.hazards.get("caltrops")!;
    const b = battle(data, [mon(data, "4", 50, { moves: ["18"] })], [mon(data, "1"), mon(data, "5"), mon(data, "3")]);
    for (let i = 0; i < hz.maxLayers + 1; i++) b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.sides[1].hazards.get(hz.id)).toBe(hz.maxLayers);
    b.doSwitch(b.sides[1], 0, 1);
    expect(active(b, 1).hp).toBe(active(b, 1).maxHp); // airborne
    b.doSwitch(b.sides[1], 0, 2);
    const g = active(b, 1);
    expect(g.maxHp - g.hp).toBe(Math.floor(g.maxHp * hz.layerPercents![hz.maxLayers - 1]));
  });
});

describe("held items", async () => {
  const data = await fixtureData();
  it("damage boost with recoil", () => {
    const it_ = data.getItem("bright-charm").held!;
    const b = battle(data, [mon(data, "1", 50, { item: "bright-charm" })], [mon(data, "4", 70)]);
    const plain = battle(data, [mon(data, "1", 50)], [mon(data, "4", 70)]);
    const mv = data.getMove("7");
    const d1 = b.computeDamage(active(b, 0), active(b, 1), mv, ctx(mv.type, mv.power)).damage;
    const d0 = plain.computeDamage(active(plain, 0), active(plain, 1), mv, ctx(mv.type, mv.power)).damage;
    expect(d1).toBe(modify(d0, it_.damageMultiplier!));
    const u = active(b, 0);
    b.useMove(u, { kind: "move", slot: 0, moveIndex: moveIdx(u, "7") });
    expect(u.maxHp - u.hp).toBe(Math.floor(u.maxHp * it_.recoilPercent!));
  });
  it("end-of-turn healing and survive-at-full-HP", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "regen-moss" })], [mon(data, "3", 50, { item: "last-thread" })]);
    const u = active(b, 0), t = active(b, 1);
    u.hp = 10;
    b.endOfTurn();
    expect(u.hp).toBe(10 + Math.floor(u.maxHp * data.getItem("regen-moss").held!.endOfTurnHealPercent!));
    b.applyDamage(t, 9999, { source: u, category: "physical" });
    expect(t.hp).toBe(1);
    expect(t.item).toBeNull();
  });
});
