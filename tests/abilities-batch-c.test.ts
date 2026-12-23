import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import { displayName } from "../src/core/creature";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities and moves. Fixture species: 1 Fire, 2 Water, 3 Grass. Fixture move 14 starts the "downpour" weather.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-jig", category: "status", target: "self", accuracy: null, flags: ["dance"], onHitEffects: [{ type: "stat", target: "self", stats: { spa: 1 } }] },
  { id: "t-wheel", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [], typeByUserMode: ["Fire", "Water"], usableBy: ["1"] },
];
const ABILITIES: Record<string, AbilityHooks> = {
  "t-dancer": { copiesDanceMoves: true },
  "t-mask": { illusion: true },
  "t-sky": { weatherTypes: { downpour: ["Water"] } },
  "t-bloom": { allyStatMultipliers: [{ weather: ["downpour"], stats: { atk: 1.5 } }] },
  "t-moody-belly": { alternatesMode: true },
  "t-fetch": { fetchesFailedBall: true },
  "t-forager": { afterBattleItem: { chance: 1, items: ["capture-orb"] } },
  "t-none": {},
};

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  for (const [id, hooks] of Object.entries(ABILITIES)) data.abilities.set(id, { id, name: id, hooks } as never);
  return data;
}
const mv = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("copying dances", () => {
  it("uses a foe's dance move right after it, without spending PP", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-dancer" })], [mon(data, "2", 50, { moves: ["t-jig"], ability: "t-none" })]);
    const me = active(b, 0);
    b.useMove(active(b, 1), mv(0));
    expect(me.boosts.spa).toBe(1);
    expect(b.log).toContain(`${me.name} used t-jig!`);
    expect(me.ref.moves[0].pp).toBe(me.ref.moves[0].maxPp);
  });
});

describe("disguise", () => {
  it("enters under the last healthy party member's name until a damaging hit", async () => {
    const data = await load();
    const tail = mon(data, "3", 50, { moves: ["t-wait"] });
    const b = battle(data, [mon(data, "2", 50, { moves: ["t-wait"] })], [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-mask" }), tail]);
    const foe = active(b, 1);
    expect(foe.name).toBe(`Foe ${displayName(data, tail)}`);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(foe.illusionOf).not.toBeNull();
    const b2 = battle(data, [mon(data, "2", 50, { moves: ["7"] })], [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-mask" }), mon(data, "3", 50, { moves: ["t-wait"] })]);
    b2.useMove(active(b2, 0), mv(0));
    expect(active(b2, 1).illusionOf).toBeNull();
    expect(b2.log.some((l) => l.endsWith("illusion wore off!"))).toBe(true);
  });
});

describe("weather forms and weather stats", () => {
  it("takes the weather's type and drops it when the weather ends", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["14"], ability: "t-sky" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.types).toEqual(["Water"]);
    b.weather = null;
    b.syncWeatherTypes();
    expect(me.types).toEqual(["Fire"]);
  });
  it("raises its own and its allies' stats in the weather", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["14"], ability: "t-bloom" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })]);
    const me = active(b, 0);
    const before = b.stat(me, "atk");
    b.useMove(me, mv(0));
    expect(b.stat(me, "atk")).toBe(Math.floor(before * 1.5));
  });
});

describe("alternating modes", () => {
  it("flips mode each turn and the mode picks the move's type; others can't use the move", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wheel"], ability: "t-moody-belly" })], [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })]);
    const me = active(b, 0);
    expect(b.resolveMoveType(me, data.getMove("t-wheel")).type).toBe("Fire");
    b.runTurn([mv(0)], [mv(0)]);
    expect(me.altMode).toBe(true);
    expect(b.resolveMoveType(me, data.getMove("t-wheel")).type).toBe("Water");
    const b2 = battle(data, [mon(data, "2", 50, { moves: ["t-wheel"] })], [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })]);
    b2.useMove(active(b2, 0), mv(0));
    expect(b2.log[b2.log.length - 1]).toBe("But it failed!");
  });
});

describe("finding items", () => {
  it("takes the first ball that failed", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-fetch" })], [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })],
      { wild: true }, new ScriptedRng([0.999], 0.5));
    b.tryCapture(active(b, 0), "keen-orb");
    expect(b.failedBall).toBe("keen-orb");
    b.runTurn([mv(0)], [mv(0)]);
    expect(active(b, 0).item).toBe("keen-orb");
  });
  it("reports after-battle finds for holders with no item", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-forager" }), mon(data, "2", 50, { moves: ["t-wait"], ability: "t-forager", item: "keen-orb" })],
      [mon(data, "3", 50, { moves: ["t-wait"] })]);
    const finds = b.afterBattleFinds();
    expect(finds.map((f) => f.item)).toEqual(["capture-orb"]);
    expect(finds[0].creature).toBe(b.sides[0].party[0].ref);
  });
});
