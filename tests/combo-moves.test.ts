import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { BattleCreature } from "../src/battle/battle";
import type { MoveDef } from "../src/core/types";
import { battle, FIXTURE_DIR, mon } from "./helpers";

// Invented combination moves and side conditions. Fixture species: 1 Fire, 2 Water, 3 Grass.
const combo = (partners: NonNullable<MoveDef["combo"]>["partners"]) => ({ partners, waitMessage: "{name} waits for {ally}!", comboMessage: "Combined!" });
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-ember-vow", type: "Fire", category: "special", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [],
    combo: combo({ "t-leaf-vow": { type: "Fire", power: 150, condition: "t-blaze", side: "foe" } }) },
  { id: "t-leaf-vow", type: "Grass", category: "special", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [],
    combo: combo({ "t-ember-vow": { type: "Fire", power: 150, condition: "t-blaze", side: "foe" } }) },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.sideConditions.set("t-blaze", { id: "t-blaze", name: "Blaze", defaultTurns: 4, startMessage: "Blaze on {name}'s team!",
    residual: { damagePercent: 0.125, immuneTypes: ["Fire"], message: "{name} is burned by the blaze!" } });
  data.sideConditions.set("t-mire", { id: "t-mire", name: "Mire", defaultTurns: 4, speedMultiplier: 0.25 });
  return data;
}

describe("combination moves", () => {
  it("the first user waits, the ally uses the combined move, and the condition hurts the foes", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-ember-vow"] }), mon(data, "3", 50, { moves: ["t-leaf-vow"] })],
      [mon(data, "3", 50, { moves: ["t-wait"] }), mon(data, "3", 50, { moves: ["t-wait"] })], { format: "doubles" });
    const [A, B] = b.sides[0].active as BattleCreature[];
    const [X, Y] = b.sides[1].active as BattleCreature[];
    A.stats.spe = 300; B.stats.spe = 1; X.stats.spe = 100; Y.stats.spe = 100;
    const t = { side: 1 as const, slot: 0 };
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0, target: t }, { kind: "move", slot: 1, moveIndex: 0, target: t }],
      [{ kind: "move", slot: 0, moveIndex: 0 }, { kind: "move", slot: 1, moveIndex: 0 }]);
    expect(b.log).toContain(`${A.name} waits for ${B.name}!`);
    expect(b.log).not.toContain(`${A.name} used t-ember-vow!`);
    const iB = b.log.indexOf(`${B.name} used t-leaf-vow!`);
    expect(iB).toBeGreaterThan(-1);
    expect(b.log.slice(b.log.indexOf(`${A.name} waits for ${B.name}!`), iB).some((l) => l.includes(" used "))).toBe(false);
    expect(b.log).toContain("Combined!");
    expect(b.sides[1].conditions.has("t-blaze")).toBe(true);
    expect(b.log.some((l) => l === `${Y.name} is burned by the blaze!`)).toBe(true);
  });

  it("combined power and type only apply to the combining user", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-ember-vow"] }), mon(data, "3", 50, { moves: ["t-leaf-vow"] })],
      [mon(data, "3", 50, { moves: ["t-wait"] }), mon(data, "3", 50, { moves: ["t-wait"] })], { format: "doubles" });
    const [A, B] = b.sides[0].active as BattleCreature[];
    const X = b.sides[1].active[0]!;
    b.activeCombo = { user: B, type: "Fire", power: 150, condition: "t-blaze", side: "foe" };
    expect(b.basePowerFor(B, X, data.getMove("t-leaf-vow"))).toBe(150);
    expect(b.resolveMoveType(B, data.getMove("t-leaf-vow")).type).toBe("Fire");
    expect(b.basePowerFor(A, X, data.getMove("t-ember-vow"))).toBe(40);
  });

  it("a speed-cutting side condition slows the side", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const me = b.sides[0].active[0]!;
    const before = b.speed(me);
    b.sides[0].conditions.set("t-mire", 4);
    expect(b.speed(me)).toBe(Math.floor(before * 0.25));
  });
});
