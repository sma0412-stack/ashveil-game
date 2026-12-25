import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Moves and abilities here are invented for the test.
// Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air.
async function setup(moves: Partial<MoveDef>[], abilities: Record<string, AbilityHooks> = {}) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of moves) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 80, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}
const MOVES: Partial<MoveDef>[] = [
  { id: "blow-up", power: 200, userFaints: "always", explodes: true },
  { id: "earth-blow-up", type: "Earth", power: 200, userFaints: "always", explodes: true },
  { id: "full-tank", category: "special", power: 150, variablePower: { kind: "userHpHigh", max: 150 } },
  { id: "odd-sting", onHitEffects: [{ type: "status", status: "brn", statusOneOf: ["slp"], chance: 100 }] },
  { id: "leap", type: "Earth", crashOnMiss: 0.5 },
  { id: "true-cut", ignoresTargetBoosts: true },
  { id: "plain-cut" },
  { id: "breaker", ignoresAbility: true },
  { id: "wave-punch", extraType: "Water" },
];
const ABILITIES = { soggy: { preventsSelfKO: true }, padded: { damageTaken: [{ multiplier: 0.5 }] }, smasher: { moldBreaker: true } } as Record<string, AbilityHooks>;

async function duel(foeSpecies = "2", o: { myAbility?: string; foeAbility?: string } = {}) {
  const data = await setup(MOVES, ABILITIES);
  const b = battle(data, [mon(data, "3", 40, { moves: ["plain-cut"], ability: o.myAbility })], [mon(data, foeSpecies, 40, { moves: ["plain-cut"], ability: o.foeAbility })]);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], id: string) => {
  const me = active(b, 0);
  me.ref.moves[0] = { id, pp: 10, maxPp: 10 };
  b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
};

describe("self-destructing moves", () => {
  it("knock out the user and still hit with its full power", async () => {
    const { b, me, foe } = await duel();
    use(b, "blow-up");
    expect(me.fainted).toBe(true);
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
  it("knock out the user even when the target is immune", async () => {
    const { b, me, foe } = await duel("5");
    use(b, "earth-blow-up");
    expect(foe.hp).toBe(foe.maxHp);
    expect(me.fainted).toBe(true);
  });
  it("can't be used while something has a Damp-style ability, and the user survives", async () => {
    const { b, me, foe } = await duel("2", { foeAbility: "soggy" });
    use(b, "blow-up");
    expect(me.fainted).toBe(false);
    expect(foe.hp).toBe(foe.maxHp);
    expect(b.log.some((l) => l.includes("cannot use blow-up"))).toBe(true);
  });
  it("go through Damp for a Mold Breaker user", async () => {
    const { b, me } = await duel("2", { myAbility: "smasher", foeAbility: "soggy" });
    use(b, "blow-up");
    expect(me.fainted).toBe(true);
  });
});

describe("power from the user's HP", () => {
  it("is the maximum at full HP and falls in step with it", async () => {
    const { data, b, me, foe } = await duel();
    const mv = data.moves.get("full-tank")!;
    expect(b.variableBase(me, foe, mv)).toBe(150);
    me.hp = Math.floor(me.maxHp / 2);
    expect(b.variableBase(me, foe, mv)).toBe(Math.floor((150 * me.hp) / me.maxHp));
    me.hp = 1;
    expect(b.variableBase(me, foe, mv)).toBe(1);
  });
});

describe("added effects", () => {
  it("pick the status from statusOneOf", async () => {
    const { b, foe } = await duel();
    use(b, "odd-sting");
    expect(foe.status).toBe("slp");
  });
});

describe("crash damage", () => {
  it("costs half the user's max HP when the target is immune", async () => {
    const { b, me } = await duel("5");
    use(b, "leap");
    expect(me.hp).toBe(me.maxHp - Math.floor(me.maxHp / 2));
    expect(b.log.some((l) => l.includes("crashed"))).toBe(true);
  });
  it("costs nothing on a hit", async () => {
    const { b, me } = await duel("1");
    use(b, "leap");
    expect(me.hp).toBe(me.maxHp);
  });
});

describe("moves that look past the target", () => {
  it("ignore its Defense stages", async () => {
    const a = await duel();
    use(a.b, "true-cut");
    const plain = a.foe.maxHp - a.foe.hp;
    const c = await duel();
    c.foe.boosts.def = 6;
    use(c.b, "true-cut");
    expect(c.foe.maxHp - c.foe.hp).toBe(plain);
    const d = await duel();
    d.foe.boosts.def = 6;
    use(d.b, "plain-cut");
    expect(d.foe.maxHp - d.foe.hp).toBeLessThan(plain);
  });
  it("ignore its ability for that move only", async () => {
    const a = await duel("2", { foeAbility: "padded" });
    use(a.b, "plain-cut");
    const padded = a.foe.maxHp - a.foe.hp;
    const c = await duel("2", { foeAbility: "padded" });
    use(c.b, "breaker");
    expect(c.foe.maxHp - c.foe.hp).toBeGreaterThan(padded);
    expect(c.b.abilityIgnorer).toBe(null); // cleared once the move is over
  });
});

describe("moves with a second type", () => {
  it("multiply both types' effectiveness against each of the target's types", async () => {
    const { data, b, me } = await duel();
    const mv = data.moves.get("wave-punch")!;
    const vs = async (sp: string) => { const d = await duel(sp); return d.b.effectiveness("Normal", active(d.b, 1), me, mv); };
    expect(await vs("1")).toBe(2); // Normal 1 x Water vs Fire 2
    expect(await vs("4")).toBe(2); // Normal vs Stone 0.5 x Water vs Stone 2 x Water vs Earth 2
    expect(await vs("3")).toBe(0.5); // Water vs Grass 0.5
    void b;
  });
});
