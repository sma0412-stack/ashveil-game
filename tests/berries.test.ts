import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { AbilityHooks } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented berries and berry abilities, exercising the shared berry rules.
async function setup(abilities: Record<string, AbilityHooks>) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  const add = (id: string, held: object) => data.items.set(id, { id, name: id, category: "held", held: { berry: true, ...held } } as never);
  add("heal-nut", { pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } });
  add("small-nut", { pinchHeal: { belowPercent: 0.5, amount: 10 } });
  add("fury-nut", { pinchStats: { belowPercent: 0.25, stats: { atk: 1 } } });
  add("calm-nut", { curesStatus: ["par"] });
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}

describe("berries and berry abilities", () => {
  it("pinch berries: flat heal, stat boost, and Gluttony-style early use", async () => {
    const data = await setup({ glut: { earlyPinchBerries: true } });
    const b = battle(data, [mon(data, "3", 50, { item: "small-nut" })], [mon(data, "1", 50, { item: "fury-nut" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.applyDamage(me, me.maxHp - Math.floor(me.maxHp / 2));
    expect(me.item).toBe("small-nut"); // eaten once the hit is over
    b.update();
    expect(me.item).toBeNull();
    expect(me.hp).toBe(Math.floor(me.maxHp / 2) + 10);
    b.applyDamage(foe, foe.hp - Math.floor(foe.maxHp * 0.4));
    expect(foe.item).toBe("fury-nut");
    foe.ability = "glut";
    b.checkPinchHeal(foe);
    expect(foe.item).toBeNull();
    expect(foe.boosts.atk).toBe(1);
  });
  it("Ripen doubles, Cheek Pouch adds a heal, Unnerve blocks eating", async () => {
    const data = await setup({ ripe: { berryEffectMultiplier: 2 }, pouch: { berryHealBonus: 0.33334 }, nerve: { blocksFoeBerries: true } });
    let b = battle(data, [mon(data, "3", 50, { item: "heal-nut", ability: "ripe" })], [mon(data, "1", 50)]);
    let me = active(b, 0);
    me.hp = Math.floor(me.maxHp / 2);
    const start = me.hp;
    b.checkPinchHeal(me);
    expect(me.hp).toBe(Math.min(me.maxHp, start + Math.floor(me.maxHp * 0.25 * 2)));
    b = battle(data, [mon(data, "3", 50, { item: "heal-nut", ability: "pouch" })], [mon(data, "1", 50)]);
    me = active(b, 0);
    me.hp = 1;
    b.checkPinchHeal(me);
    expect(me.hp).toBe(1 + Math.floor(me.maxHp * 0.25) + Math.floor(me.maxHp * 0.33334));
    b = battle(data, [mon(data, "3", 50, { item: "heal-nut" })], [mon(data, "1", 50, { ability: "nerve" })]);
    me = active(b, 0);
    me.hp = 1;
    b.checkPinchHeal(me);
    expect(me.item).toBe("heal-nut");
  });
  it("Harvest regrows the berry; Cud Chew eats it again a turn later; status berries also fire at end of turn", async () => {
    const data = await setup({ farm: { regrowBerry: { chance: 50, alwaysInWeather: ["rain"] } }, cud: { reuseBerry: true } });
    let b = battle(data, [mon(data, "3", 50, { item: "calm-nut", ability: "farm" })], [mon(data, "1", 50)]);
    let me = active(b, 0);
    b.inflictStatus(me, "par");
    expect(me.status).toBeNull();
    expect(me.lastBerry).toBe("calm-nut");
    b.weather = { id: "rain", turns: 3 };
    me.status = "par";
    b.endOfTurn();
    expect(me.status).toBeNull();
    expect(me.item).toBeNull();
    (b as { rng: unknown }).rng = new ScriptedRng([], 0.9);
    b.weather = null;
    b.endOfTurn();
    expect(me.item).toBeNull();
    b = battle(data, [mon(data, "3", 50, { item: "fury-nut", ability: "cud" })], [mon(data, "1", 50)]);
    me = active(b, 0);
    me.hp = 1;
    b.checkPinchHeal(me);
    expect(me.boosts.atk).toBe(1);
    b.turn = 1; // eaten in turn 1, so again at the end of turn 2
    me.cudChew!.due = 2;
    b.endOfTurn();
    expect(me.boosts.atk).toBe(1);
    b.turn = 2;
    b.endOfTurn();
    expect(me.boosts.atk).toBe(2);
  });
});
