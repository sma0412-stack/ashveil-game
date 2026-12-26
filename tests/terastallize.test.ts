import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Moves and abilities here are invented for the test.
// Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air.
async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  const moves: Partial<MoveDef>[] = [
    { id: "grass-hit", type: "Grass", power: 80 },
    { id: "water-hit", type: "Water", power: 80 },
    { id: "fire-hit", type: "Fire", power: 80 },
    { id: "weak-water", type: "Water", power: 40 },
    { id: "quick-water", type: "Water", power: 40, priority: 1 },
    { id: "prism-shot", type: "Normal", category: "special", power: 80, teraBlast: true },
  ];
  for (const m of moves) {
    data.moves.set(m.id!, { name: m.id, category: "physical", accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  const abilities: Record<string, AbilityHooks> = { adapt: { stabMultiplier: 2 }, shifty: { protean: true } };
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}

async function duel(teraType: string, o: { ability?: string; allowed?: [boolean, boolean]; foe?: string } = {}) {
  const data = await setup();
  const me = mon(data, "3", 50, { moves: ["grass-hit", "water-hit", "fire-hit", "prism-shot"], ability: o.ability });
  me.teraType = teraType;
  const b = battle(data, [me], [mon(data, o.foe ?? "5", 50, { moves: ["grass-hit"] })], { teraAllowed: o.allowed ?? [true, false] });
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}

describe("Terastallizing", () => {
  it("changes the user's type to its Tera type and is used up for the side", async () => {
    const { b, me } = await duel("Water");
    expect(b.canTera(me)).toBe(true);
    b.terastallize(me);
    expect(me.types).toEqual(["Water"]);
    expect(me.baseTypes).toEqual(["Grass"]);
    expect(b.sides[0].teams[0].teraUsed).toBe(true);
    expect(b.canTera(me)).toBe(false);
  });
  it("is not allowed unless the battle lets that side do it", async () => {
    const { b, me, foe } = await duel("Water", { allowed: [false, false] });
    expect(b.canTera(me)).toBe(false);
    expect(b.canTera(foe)).toBe(false);
  });
  it("happens before moves when the action asks for it", async () => {
    const { b, me } = await duel("Water");
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0, tera: true }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(me.terastallized).toBe("Water");
    const teraLine = b.log.findIndex((l) => l.includes("Terastallized into the Water type"));
    const firstMove = b.log.findIndex((l) => l.includes(" used "));
    expect(teraLine).toBeGreaterThanOrEqual(0);
    expect(teraLine).toBeLessThan(firstMove);
  });
  it("changes what hits it: a Grass creature turned Water resists Fire and is weak to Grass", async () => {
    const { b, me } = await duel("Water");
    expect(b.effectiveness("Fire", me)).toBe(2);
    b.terastallize(me);
    expect(b.effectiveness("Fire", me)).toBe(0.5);
    expect(b.effectiveness("Grass", me)).toBe(2);
  });
  it("is cleared when the creature faints", async () => {
    const { b, me } = await duel("Water");
    b.terastallize(me);
    me.hp = 0;
    b.onFaint(me);
    expect(me.terastallized).toBeNull();
  });
});

describe("STAB after Terastallizing", () => {
  it("keeps 1.5 on the original types and gives 1.5 on a new Tera type", async () => {
    const { b, me } = await duel("Water");
    b.terastallize(me);
    expect(b.stabFor(me, "Grass")).toBe(1.5);
    expect(b.stabFor(me, "Water")).toBe(1.5);
    expect(b.stabFor(me, "Fire")).toBe(1);
  });
  it("is 2 when the Tera type is one of the original types", async () => {
    const { b, me } = await duel("Grass");
    b.terastallize(me);
    expect(b.stabFor(me, "Grass")).toBe(2);
  });
  it("with Adaptability: 2.25 on a matching Tera type, 2 on a new one, and 1.5 on an original type it has lost", async () => {
    const same = await duel("Grass", { ability: "adapt" });
    same.b.terastallize(same.me);
    expect(same.b.stabFor(same.me, "Grass")).toBe(2.25);
    const other = await duel("Water", { ability: "adapt" });
    other.b.terastallize(other.me);
    expect(other.b.stabFor(other.me, "Water")).toBe(2);
    expect(other.b.stabFor(other.me, "Grass")).toBe(1.5);
  });
  it("Stellar: types keep their defences, and each type gets one boosted hit (2 on its own types, about 1.2 otherwise)", async () => {
    const { b, me } = await duel("Stellar");
    b.terastallize(me);
    expect(me.types).toEqual(["Grass"]);
    expect(b.stabFor(me, "Grass")).toBe(2);
    expect(b.stabFor(me, "Fire")).toBeCloseTo(4915 / 4096);
    me.ref.moves[0] = { id: "grass-hit", pp: 10, maxPp: 10 };
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0, target: { side: 1, slot: 0 } });
    expect(b.stabFor(me, "Grass")).toBe(1.5);
    expect(b.stabFor(me, "Fire")).toBeCloseTo(4915 / 4096);
  });
});

describe("the 60 power floor", () => {
  it("raises a weak move of the Tera type to 60, but not a priority move", async () => {
    const data = await setup();
    const mk = (tera: boolean, moveId: string) => {
      const me = mon(data, "3", 50, { moves: [moveId] });
      me.teraType = "Water";
      const b = battle(data, [me], [mon(data, "5", 50, { moves: ["grass-hit"] })], { teraAllowed: [true, false] });
      const c = active(b, 0);
      if (tera) b.terastallize(c);
      return b.computeDamage(c, active(b, 1), data.moves.get(moveId)!, { moveType: "Water", power: 40, roll: 15, spread: false, crit: false, ignoreTypeChart: false }).damage;
    };
    const sixty = (() => {
      const me = mon(data, "3", 50, { moves: ["water-hit"] });
      me.teraType = "Water";
      const b = battle(data, [me], [mon(data, "5", 50, { moves: ["grass-hit"] })], { teraAllowed: [true, false] });
      const c = active(b, 0);
      b.terastallize(c);
      return b.computeDamage(c, active(b, 1), data.moves.get("water-hit")!, { moveType: "Water", power: 60, roll: 15, spread: false, crit: false, ignoreTypeChart: false }).damage;
    })();
    expect(mk(true, "weak-water")).toBe(sixty);
    expect(mk(true, "quick-water")).toBeLessThan(sixty);
  });
});

describe("a Tera Blast style move", () => {
  it("takes the Tera type once Terastallized", async () => {
    const { b, me, data } = await duel("Fire");
    const mv = data.moves.get("prism-shot")!;
    expect(b.resolveMoveType(me, mv).type).toBe("Normal");
    b.terastallize(me);
    expect(b.resolveMoveType(me, mv).type).toBe("Fire");
  });
  it("turns physical when Attack (with stages) is higher than Sp. Atk", async () => {
    const { b, me, data } = await duel("Fire");
    b.terastallize(me);
    const mv = data.moves.get("prism-shot")!;
    me.boosts.atk = 0; me.boosts.spa = 0;
    const atk = me.stats.atk, spa = me.stats.spa;
    expect(b.teraBlastFor(me, mv).category).toBe(atk > spa ? "physical" : "special");
    me.boosts.spa = 6;
    expect(b.teraBlastFor(me, mv).category).toBe("special");
    me.boosts.spa = -6; me.boosts.atk = 6;
    expect(b.teraBlastFor(me, mv).category).toBe("physical");
  });
  it("as Stellar: 100 power, lowers the user's Attack and Sp. Atk, and is super effective only on Terastallized targets", async () => {
    const { b, me, foe, data } = await duel("Stellar");
    b.terastallize(me);
    const mv = b.teraBlastFor(me, data.moves.get("prism-shot")!);
    expect(mv.power).toBe(100);
    expect(b.resolveMoveType(me, mv).type).toBe("Stellar");
    expect(b.effectiveness("Stellar", foe)).toBe(1);
    foe.terastallized = "Grass";
    expect(b.effectiveness("Stellar", foe)).toBe(2);
    me.ref.moves[3] = { id: "prism-shot", pp: 10, maxPp: 10 };
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 3, target: { side: 1, slot: 0 } });
    expect(me.boosts.atk).toBe(-1);
    expect(me.boosts.spa).toBe(-1);
  });
});

describe("type-changing abilities", () => {
  it("a Protean-style ability does nothing once Terastallized", async () => {
    const { b, me } = await duel("Water", { ability: "shifty" });
    b.terastallize(me);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 2, target: { side: 1, slot: 0 } });
    expect(me.types).toEqual(["Water"]);
  });
});

describe("trainer AI", () => {
  it("Terastallizes a party member its trainer marked", async () => {
    const data = await setup();
    const foe = mon(data, "2", 50, { moves: ["water-hit"] });
    foe.teraType = "Fire";
    const b = battle(data, [mon(data, "3", 50, { moves: ["grass-hit"] })], [foe], { teraAllowed: [false, true], aiTerastallizesAll: true });
    expect(b.teraPlanned(active(b, 1))).toBe(true);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0, tera: b.canTera(active(b, 1)) }]);
    expect(active(b, 1).terastallized).toBe("Fire");
  });
});
