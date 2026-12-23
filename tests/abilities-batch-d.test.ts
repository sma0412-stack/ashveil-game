import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { AbilityHooks, MoveDef, WeatherDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities, moves and weathers. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-splash", type: "Water", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-gust", type: "Grass", category: "special", power: 60, target: "normal", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-drizzle", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [{ type: "setWeather", weather: "t-rain" } as never] },
];
const WEATHERS: WeatherDef[] = [
  { id: "t-rain", name: "Rain", defaultTurns: 5, typeMultipliers: {} },
  { id: "t-scorch", name: "Scorch", defaultTurns: 0, typeMultipliers: {}, primal: true, countsAs: "t-sun",
    blocksMoveTypes: { types: ["Water"], message: "It evaporated!" }, blockMessage: "Not lessened!", endMessage: "The scorch faded!" },
  { id: "t-gale", name: "Gale", defaultTurns: 0, typeMultipliers: {}, primal: true, neutralizesWeaknessOf: ["Water"] },
];
const ABILITIES: Record<string, AbilityHooks> = {
  "t-scorcher": { onSwitchIn: { setWeather: "t-scorch" } },
  "t-galer": { onSwitchIn: { setWeather: "t-gale" } },
  "t-medic": { onSwitchIn: { clearAllyBoosts: true } },
  "t-veil": { allyStatusImmunities: ["psn", "tox"] },
  "t-draw": { quickDraw: 100 },
  "t-shell": { resistAllAtFullHp: true },
  "t-zero": { onTerastallize: { clearWeather: true, selfStats: { def: 1 } } },
  "t-bond": { onKO: { stats: { atk: 1 }, once: true } },
  "t-mimic": { terrainTypes: { "t-field": ["Grass"] } },
  "t-none": {},
};

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  for (const [id, hooks] of Object.entries(ABILITIES)) data.abilities.set(id, { id, name: id, hooks } as never);
  for (const w of WEATHERS) data.weather.set(w.id, w);
  return data;
}
const mv = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("primal weather", () => {
  it("blocks ordinary weather, stops its move type, counts as its base weather, and ends when its setter leaves", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-scorcher" }), mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })],
      [mon(data, "2", 50, { moves: ["t-splash", "t-drizzle"], ability: "t-none" })]);
    expect(b.weather?.id).toBe("t-scorch");
    expect(b.activeWeather?.id).toBe("t-sun");
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(foe, mv(0));
    expect(b.log).toContain("It evaporated!");
    expect(me.hp).toBe(me.maxHp);
    b.useMove(foe, mv(1));
    expect(b.log).toContain("Not lessened!");
    expect(b.weather?.id).toBe("t-scorch");
    b.runTurn([{ kind: "switch", slot: 0, partyIndex: 1 }], [mv(0)]);
    expect(b.log).toContain("The scorch faded!");
    expect(b.weather).toBeNull();
  });

  it("strong-wind style weather makes super-effective hits on a type neutral", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "4", 50, { moves: ["t-wait"], ability: "t-galer" })], [mon(data, "2", 50, { moves: ["t-splash"], ability: "t-none" })]);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.effectiveness("Water", me, foe, data.getMove("t-splash"))).toBe(4); // Stone and Earth are still weak; only Water was listed
    const wb = battle(data, [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-galer" })], [mon(data, "3", 50, { moves: ["t-gust"], ability: "t-none" })]);
    expect(wb.effectiveness("Grass", active(wb, 0), active(wb, 1), data.getMove("t-gust"))).toBe(1);
  });
});

describe("abilities batch d", () => {
  it("clears allies' stat changes on entry", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-none" }), mon(data, "3", 50, { moves: ["t-wait"], ability: "t-medic" })],
      [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" }), mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })], { format: "doubles" });
    const pal = b.sides[0].active[0]!;
    pal.boosts.atk = 3;
    b.runSwitchInAbility(b.sides[0].active[1]!);
    expect(pal.boosts.atk).toBe(0);
  });

  it("keeps allies from being poisoned", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-none" }), mon(data, "3", 50, { moves: ["t-wait"], ability: "t-veil" })],
      [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" }), mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })], { format: "doubles" });
    expect(b.statusImmune(b.sides[0].active[0]!, "psn")).toBe(true);
    expect(b.statusImmune(b.sides[0].active[0]!, "brn")).toBe(false);
  });

  it("acts first with a damaging move", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 5, { moves: ["t-gust"], ability: "t-draw" })], [mon(data, "2", 100, { moves: ["t-wait"], ability: "t-none" })], {}, new ScriptedRng([], 0.01));
    const me = active(b, 0), foe = active(b, 1);
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log.indexOf(`${me.name} used t-gust!`)).toBeLessThan(b.log.indexOf(`${foe.name} used t-wait!`));
    expect(b.log.some((l) => l.includes("can act faster than normal"))).toBe(true);
  });

  it("resists everything at full HP", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-shell" })]);
    const foe = active(b, 1), me = active(b, 0);
    expect(b.effectiveness("Grass", foe, me, data.getMove("t-gust"))).toBe(0.5);
    foe.hp -= 1;
    expect(b.effectiveness("Grass", foe, me, data.getMove("t-gust"))).toBe(2);
  });

  it("clears the weather and boosts itself on Terastallizing", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-zero" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })], { teraAllowed: [true, false] });
    const me = active(b, 0);
    b.setWeather("t-rain");
    b.terastallize(me);
    expect(b.weather).toBeNull();
    expect(me.boosts.def).toBe(1);
  });

  it("only boosts on its first knockout", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 100, { moves: ["t-gust"], ability: "t-bond" })],
      [mon(data, "2", 2, { moves: ["t-wait"], ability: "t-none" }), mon(data, "2", 2, { moves: ["t-wait"], ability: "t-none" })]);
    const me = active(b, 0);
    b.useMove(me, mv(0));
    expect(me.boosts.atk).toBe(1);
    b.runTurn([mv(0)], [{ kind: "switch", slot: 0, partyIndex: 1 }]);
    b.useMove(me, mv(0));
    expect(me.boosts.atk).toBe(1);
  });
});
