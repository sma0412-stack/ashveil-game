import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented carrying move. Fixture species: 1 Fire, 2 Water, 3 Grass, 5 has the Air type (checked below).
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-jab", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-lift", type: "Air", category: "physical", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [],
    charge: { message: "{name} lifted {target}!", invulnerable: "air" },
    carriesTarget: { weightLimit: 200, immuneTypes: ["Air"], freeMessage: "{name} was dropped!" } },
];

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  return data;
}
const mv = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("carrying moves", () => {
  it("takes the target up, keeps it from acting, then hits it on the second turn", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-lift"] })], [mon(data, "3", 50, { moves: ["t-jab"] })]);
    const me = active(b, 0), foe = active(b, 1);
    me.stats.spe = 300; foe.stats.spe = 1;
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log).toContain(`${me.name} lifted ${foe.name}!`);
    expect(foe.carriedBy).toBe(me);
    expect(b.log).not.toContain(`${foe.name} used t-jab!`);
    expect(b.canSwitchOut(foe)).toBe(false);
    expect(b.hiddenIn(foe)).toBe("air");
    expect(b.invulnerableTo(me, foe, data.getMove("t-jab"))).toBe(false); // its carrier can still reach it, with a delayed attack for one
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log).toContain(`${me.name} used t-lift!`);
    expect(foe.hp).toBeLessThan(foe.maxHp);
    expect(foe.carriedBy).toBeNull();
  });

  it("fails on heavy targets", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-lift"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const foe = active(b, 1);
    foe.species.weightKg = 250;
    b.useMove(active(b, 0), mv(0));
    expect(b.log).toContain("But it failed!");
    expect(foe.carriedBy).toBeNull();
  });

  it("drops the target if the carrier faints", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-lift"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, mv(0));
    expect(foe.carriedBy).toBe(me);
    me.hp = 0; b.onFaint(me);
    expect(foe.carriedBy).toBeNull();
    expect(b.log).toContain(`${foe.name} was dropped!`);
  });
});

describe("gravity-style pseudo fields", () => {
  it("bring down a creature that is carrying another", async () => {
    const data = await load();
    data.pseudo.set("t-heavy", { id: "t-heavy", name: "Heavy", defaultTurns: 5, bringsDown: { invulnerable: ["air"], message: "{name} fell!" } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-lift"] })], [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, mv(0));
    b.setPseudo("t-heavy", undefined);
    expect(me.locked).toBeNull();
    expect(foe.carriedBy).toBeNull();
    expect(b.log).toContain(`${me.name} fell!`);
    expect(b.log).toContain(`${foe.name} fell!`);
  });
});
