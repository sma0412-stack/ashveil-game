import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities for the sixth batch: decoys, slow starts, stalling, ally support and conditional status immunity.
const MOVES: Partial<MoveDef>[] = [
  { id: "jab", power: 40 },
  { id: "beam", category: "special", power: 40 },
];
async function setup(abilities: Record<string, AbilityHooks>) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}
const use = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("ability hooks, sixth batch", () => {
  it("a decoy takes the first matching hit for a chip of max HP, once, and comes back in its weather", async () => {
    const data = await setup({ veil: { decoy: { category: "physical", damagePercent: 0.125, message: "{name} was shielded!", restoreInWeather: ["downpour"] } } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["jab", "beam"] })], [mon(data, "1", 50, { ability: "veil" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, use(1));
    const afterSpecial = foe.hp;
    expect(afterSpecial).toBeLessThan(foe.maxHp);
    b.useMove(me, use(0));
    expect(b.log).toContain("Foe Emberkit was shielded!");
    expect(foe.hp).toBe(afterSpecial - Math.floor(foe.maxHp * 0.125));
    b.useMove(me, use(0));
    expect(foe.hp).toBeLessThan(afterSpecial - Math.floor(foe.maxHp * 0.125));
    expect(foe.decoyUsed).toBe(true);
    b.weather = { id: "downpour", turns: 3 };
    b.endOfTurn();
    expect(foe.decoyUsed).toBe(true); // only the moment the weather starts, or coming in during it
    b.weather = null;
    b.setWeather("downpour");
    expect(foe.decoyUsed).toBe(false);
  });
  it("Slow Start-style: halved stats for the first five turns on the field", async () => {
    const data = await setup({ slow: { statMultipliers: [{ activeTurnsBelow: 5, stats: { atk: 0.5 } }] } });
    const b = battle(data, [mon(data, "3", 50, { ability: "slow" })], [mon(data, "1", 50)]);
    const me = active(b, 0);
    const low = b.stat(me, "atk");
    me.activeTurns = 5;
    expect(b.stat(me, "atk")).toBe(low);
    me.activeTurns = 6;
    expect(b.stat(me, "atk")).toBeGreaterThan(low);
    me.resetOnSwitchOut();
    expect(b.stat(me, "atk")).toBe(low);
  });
  it("Stall-style: moves after a slower creature using a move of the same priority", async () => {
    const data = await setup({ lag: { stall: true } });
    const b = battle(data, [mon(data, "1", 90, { ability: "lag", moves: ["jab"] })], [mon(data, "4", 5, { moves: ["jab"] })]);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    const order = b.log.filter((l) => l.includes(" used "));
    expect(order[0]).toContain("Foe Pebblor");
  });
  it("ally support: power, damage reduction and ally-ability conditions in doubles", async () => {
    const data = await setup({ cell: { allyBasePower: [{ category: "special", multiplier: 1.3 }] }, guard: { allyDamageTaken: 0.75 },
      plus: { statMultipliers: [{ allyAbilities: ["plus"], stats: { spa: 1.5 } }] } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["beam"] }), mon(data, "2", 50)], [mon(data, "1", 50), mon(data, "5", 50)], { format: "doubles" });
    const me = active(b, 0, 0), pal = active(b, 0, 1), foe = active(b, 1, 0), foePal = active(b, 1, 1);
    const mv = data.getMove("beam");
    const dmg = () => b.computeDamage(me, foe, mv, { moveType: "Normal", power: 40, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    const base = dmg();
    pal.ability = "cell";
    const boosted = dmg();
    expect(boosted).toBeGreaterThan(base);
    foePal.ability = "guard";
    expect(dmg()).toBeLessThan(boosted);
    const spa = b.stat(me, "spa");
    me.ability = "plus"; pal.ability = "plus";
    expect(b.stat(me, "spa")).toBe(Math.floor(spa * 1.5));
  });
  it("Leaf Guard-style: status immunity only under its condition", async () => {
    const data = await setup({ leaf: { statusImmunitiesWhen: [{ weather: ["rain"], blocks: ["par"] }] } });
    const b = battle(data, [mon(data, "3", 50, { ability: "leaf" })], [mon(data, "1", 50)]);
    const me = active(b, 0);
    expect(b.statusImmune(me, "par")).toBe(false);
    b.weather = { id: "rain", turns: 3 };
    expect(b.statusImmune(me, "par")).toBe(true);
    expect(b.statusImmune(me, "brn")).toBe(false);
  });
});
