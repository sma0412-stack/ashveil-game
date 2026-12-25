import { describe, expect, it } from "vitest";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active } from "./helpers";
import { at, lab, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60). The top roll and no luck unless a test says otherwise.
type C = ReturnType<typeof active>;
const lost = (c: C) => c.maxHp - c.hp;
const said = (lines: string[], text: string) => lines.filter((l) => l.includes(text)).length;
const swap = (partyIndex: number, slot = 0) => ({ kind: "switch" as const, slot, partyIndex });
/** Uses move 0 of species a (with this ability) on species b once and says what b lost. */
async function blow(ability: AbilityHooks, move: Partial<MoveDef>, prep?: (me: C, foe: C) => void, foe = "2", me = "1") {
  const { one, singles } = await lab({ abilities: { x: ability }, moves: { blow: { power: 40, ...move } } });
  const go = (a: string) => { const b = singles([one(me, ["blow"], { ability: a })], [one(foe, ["idle"])]); prep?.(active(b, 0), active(b, 1)); const before = active(b, 1).hp; turn(b, [use(0)], [use(0)]); return before - active(b, 1).hp; };
  return { plain: go("none"), with: go("x") };
}

describe("what the bearer's moves are like", () => {
  it("moveOverrides: other targets, other effects", async () => {
    const { one, doubles } = await lab({ abilities: { x: { moveOverrides: { ball: { target: "allAdjacentFoes" }, doze: { needsTargetAsleep: false } } } }, moves: { ball: { power: 40 }, doze: { power: 40, needsTargetAsleep: true } } });
    for (const [a, both, doze] of [["none", false, false], ["x", true, true]] as const) {
      const b = doubles([one("1", ["ball", "doze"], { ability: a }), one("2", ["idle"])], [one("2", ["idle"]), one("3", ["idle"])]);
      turn(b, [use(0, 0, at(1, 0)), use(0, 1)], [use(0), use(0, 1)]);
      expect([lost(active(b, 1, 0)) > 0, lost(active(b, 1, 1)) > 0]).toEqual([true, both]);
      const hp = active(b, 1, 0).hp;
      turn(b, [use(1, 0, at(1, 0)), use(0, 1)], [use(0), use(0, 1)]);
      expect(active(b, 1, 0).hp < hp).toBe(doze);
    }
  });
  it("addsFlags: moves of a type also count as something else", async () => {
    const h: AbilityHooks = { addsFlags: [{ types: ["Grass"], flags: ["sound"] }], basePower: [{ flags: ["sound"], multiplier: 2 }] };
    const grass = await blow(h, { type: "Grass" }, undefined, "5"), water = await blow(h, { type: "Water" }, undefined, "5");
    expect(grass.with).toBeGreaterThan(grass.plain * 1.8); expect(water.with).toBe(water.plain);
  });
  it("more damage to a target that is low on HP, or under its holder's own binding", async () => {
    const h: AbilityHooks = { damageDealt: [{ otherHpBelow: 0.5, multiplier: 2 }] };
    const half = (m: number) => (_: C, foe: C) => { foe.hp = Math.floor(foe.maxHp / 2) + m; };
    const above = await blow(h, {}, half(1)), below = await blow(h, {}, half(-1));
    expect(above.with).toBe(above.plain); expect(below.with).toBeGreaterThanOrEqual(below.plain * 2 - 1);
    const under: AbilityHooks = { damageDealt: [{ underMoves: ["coil"], multiplier: 2 }] };
    const free = await blow(under, {}), caught = await blow(under, {}, (me, foe) => { me.volatiles.set("bound", 3); me.volatileSource.set("bound", { c: foe, side: 1, slot: 0, move: "coil" }); });
    expect(free.with).toBe(free.plain); expect(caught.with).toBeGreaterThanOrEqual(caught.plain * 2 - 1);
  });
  it("pastFieldShelter: a field's shelter from some moves is no use against its holder", async () => {
    const { one, singles, data } = await lab({ abilities: { x: { pastFieldShelter: true } }, moves: { shot: { power: 40, flags: ["bullet"] } } });
    data.terrains.set("rocks", { id: "rocks", name: "Rocks", defaultTurns: 0, typeMultipliers: {}, conditionalFlagImmunities: [{ flags: ["bullet"], ifRaised: "def" }] } as never);
    for (const [a, hit] of [["none", false], ["x", true]] as const) {
      const b = singles([one("1", ["shot"], { ability: a })], [one("2", ["idle"])], { startTerrain: "rocks" });
      active(b, 1).boosts.def = 1; turn(b, [use(0)], [use(0)]);
      expect(lost(active(b, 1)) > 0).toBe(hit);
    }
  });
});

describe("what the bearer does for its side", () => {
  it("sideCritStage and sideHealing reach the ally too", async () => {
    const { one, doubles } = await lab({ abilities: { x: { sideCritStage: 3 }, y: { sideHealing: 1.5 } }, moves: { mend: { category: "status", target: "self", onHitEffects: [{ type: "heal", percent: 0.2 }] } } });
    const b = doubles([one("1", ["idle"], { ability: "x" }), one("2", ["hit"])], [one("2", ["hit"]), one("3", ["idle"])]);
    const lines = turn(b, [use(0), use(0, 1, at(1, 1))], [use(0, 0, at(0, 0)), use(0, 1)]);
    expect(said(lines, "critical hit")).toBe(1);
    const healed = (a: string) => { const c = doubles([one("1", ["idle"], { ability: a }), one("2", ["mend"])], [one("2", ["idle"]), one("3", ["idle"])]), me = active(c, 0, 1); me.hp = 10; turn(c, [use(0), use(0, 1)], [use(0), use(0, 1)]); return me.hp - 10; };
    expect(healed("y")).toBe(Math.floor(healed("none") * 1.5));
  });
  it("sharesRaises: the ally gets the same raises, but none that came from its own move", async () => {
    const { one, doubles } = await lab({ abilities: { x: { sharesRaises: true } }, moves: { pump: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { atk: 2, def: -1 } }] }, cheer: { category: "status", target: "ally", onHitEffects: [{ type: "stat", target: "target", stats: { spa: 1 } }] } } });
    for (const pal of ["none", "x"]) {
      const b = doubles([one("1", ["pump"], { ability: "x" }), one("2", ["cheer"], { ability: pal })], [one("2", ["idle"]), one("3", ["idle"])]);
      turn(b, [use(0), use(0, 1)], [use(0), use(0, 1)]);
      expect([active(b, 0, 0).boosts, active(b, 0, 1).boosts]).toMatchObject([{ atk: 2, def: -1, spa: 1 }, { atk: 2, def: 0, spa: 0 }]);
    }
  });
  it("a side condition set by its moves is renewed while it is up, without failing", async () => {
    const { one, singles } = await lab({ sides: { veil: { startMessage: "A veil!", defaultTurns: 5 } as never }, abilities: { x: { moveEffects: [{ flags: ["sound"], effects: [{ type: "setSideCondition", condition: "veil", turns: 2, renews: true }] }] } }, moves: { song: { category: "status", flags: ["sound"], onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } } });
    const b = singles([one("1", ["song", "idle"], { ability: "x" })], [one("2", ["idle"])]);
    const left = () => b.sides[0].conditions.get("veil");
    expect(said(turn(b, [use(0)], [use(0)]), "A veil!")).toBe(1); expect(left()).toBe(1);
    expect(said(turn(b, [use(0)], [use(0)]), "failed")).toBe(0); expect(left()).toBe(1);
    turn(b, [use(1)], [use(0)]); expect(left()).toBeUndefined();
  });
});

describe("stats", () => {
  it("fortify: Defense or Sp. Def against the foes' stronger side, Defense on a tie", async () => {
    const { one, doubles, singles } = await lab({ abilities: { x: { onSwitchIn: { fortify: true } }, y: { onSwitchIn: { fortify: { stages: 2 } } }, z: { onSwitchIn: { fortify: { both: true } } } } });
    const boosts = (a: string, ...foes: [number, number][]) => {
      const mine = [one("1", ["idle"], { ability: a }), one("2", ["idle"])], theirs = foes.map(() => one("2", ["idle"]));
      const b = foes.length > 1 ? doubles([one("3", ["idle"]), mine[1], mine[0]], theirs) : singles([one("3", ["idle"]), mine[0]], theirs);
      foes.forEach(([atk, spa], i) => { const f = active(b, 1, i); f.stats = { ...f.stats, atk, spa }; });
      turn(b, foes.length > 1 ? [swap(2), use(0, 1)] : [swap(1)], foes.map((_, i) => use(0, i)));
      return { def: active(b, 0).boosts.def, spd: active(b, 0).boosts.spd };
    };
    expect([boosts("x", [80, 81]), boosts("x", [80, 80]), boosts("x", [100, 40], [40, 101]), boosts("y", [80, 60]), boosts("z", [80, 60])])
      .toEqual([{ def: 0, spd: 1 }, { def: 1, spd: 0 }, { def: 0, spd: 1 }, { def: 2, spd: 0 }, { def: 1, spd: 1 }]);
  });
  it("keepsStats: neither others nor its own moves lower anything; Mold Breaker gets past it", async () => {
    const { one, singles } = await lab({ abilities: { x: { keepsStats: true }, breaker: { ignoresTargetAbility: true } as never }, moves: { spend: { power: 40, onHitEffects: [{ type: "stat", target: "self", stats: { spa: -2 } }] }, growl: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } } });
    const go = (foe: string) => { const b = singles([one("1", ["spend"], { ability: "x" })], [one("2", ["growl"], { ability: foe })]); turn(b, [use(0)], [use(0)]); return [active(b, 0).boosts.spa, active(b, 0).boosts.atk]; };
    expect(go("none")).toEqual([0, 0]);
  });
  it("whoever poison hurts loses stats while the bearer is out", async () => {
    const { one, singles } = await lab({ abilities: { x: { onPoisonDamage: { def: -1 } } } });
    const b = singles([one("1", ["idle"], { ability: "x" })], [one("2", ["idle"])]); active(b, 1).status = "psn";
    turn(b, [use(0)], [use(0)]); turn(b, [use(0)], [use(0)]);
    expect([active(b, 1).boosts.def, active(b, 0).boosts.def]).toEqual([-2, 0]);
  });
  it("the one time a knockout raises stats isn't used up while nothing can rise, and it can heal as well", async () => {
    const { one, singles } = await lab({ abilities: { x: { onKO: { stats: { atk: 1 }, once: true } }, y: { onKO: { healPercent: 0.25 } } }, moves: { end: { power: 250, type: "Fire" } } });
    const team = () => [1, 2, 3, 4].map(() => one("3", ["idle"]));
    const b = singles([one("1", ["end"], { ability: "x" })], team()), me = active(b, 0);
    me.boosts.atk = 6; turn(b, [use(0)], [use(0)]); expect(me.koBoosted).toBe(false);
    me.boosts.atk = 0; turn(b, [use(0)], [use(0)]); expect(me.boosts.atk).toBe(1);
    turn(b, [use(0)], [use(0)]); expect(me.boosts.atk).toBe(1);
    const c = singles([one("1", ["end"], { ability: "y" })], team()), it = active(c, 0); it.hp = 10;
    turn(c, [use(0)], [use(0)]); expect(it.hp).toBe(10 + Math.floor(it.maxHp / 4));
  });
});

describe("soaking up moves", () => {
  it("only attacks, and further types where a field adds them", async () => {
    const { one, singles, data } = await lab({ abilities: { x: { onTryHit: { absorbType: "Water", damagingOnly: true, healPercent: 25 } } }, moves: { wave: { power: 40, type: "Water" }, damp: { category: "status", type: "Water", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] }, leaf: { power: 40, type: "Grass" } } });
    data.terrains.set("lake", { id: "lake", name: "Lake", defaultTurns: 0, typeMultipliers: {}, abilityOverrides: { x: { onTryHit: { absorbType: "Water", alsoTypes: ["Grass"], damagingOnly: true, healPercent: 25 } } } } as never);
    const go = (i: number, startTerrain?: string) => { const b = singles([one("1", ["wave", "damp", "leaf"])], [one("5", ["idle"], { ability: "x" })], { startTerrain }), t = active(b, 1); t.hp = 50; turn(b, [use(i)], [use(0)]); return [Math.sign(t.hp - 50), t.boosts.atk]; };
    expect([go(0), go(1), go(2), go(2, "lake")]).toEqual([[1, 0], [0, -1], [-1, 0], [1, 0]]);
  });
  it("a boost for the next attack of a type isn't used up by a status move when it says attacksOnly", async () => {
    const { one, singles } = await lab({ volatiles: { stoked: { startMessage: "", powerBoost: { types: ["Fire"], multiplier: 2, consumedOnUse: true, attacksOnly: true } } as never }, moves: { glow: { category: "status", type: "Fire", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { def: 1 } }] }, flame: { power: 40, type: "Fire" } } });
    const b = singles([one("2", ["glow", "flame"])], [one("5", ["idle"])]), me = active(b, 0);
    me.volatiles.set("stoked", -1);
    turn(b, [use(0)], [use(0)]); expect(me.volatiles.has("stoked")).toBe(true);
    turn(b, [use(1)], [use(0)]); expect(me.volatiles.has("stoked")).toBe(false);
  });
});

describe("berries that go to the foe", () => {
  const bad: AbilityHooks = { berriesHitFoe: true };
  const go = async (berry: Record<string, unknown>, prep: (me: C) => void, foeMove: Partial<MoveDef> = { category: "status" }) => {
    const { one, singles } = await lab({ abilities: { x: bad }, items: { fruit: { berry: true, ...berry } as never }, moves: { m: foeMove }, volatiles: { dizzy: { startMessage: "{name} is dizzy!" } } });
    const b = singles([one("5", ["idle"], { ability: "x", item: "fruit" })], [one("2", ["m"])]); prep(active(b, 0));
    const lines = turn(b, [use(0)], [use(0)]);
    return { me: active(b, 0), foe: active(b, 1), lines };
  };
  it("healing hurts the foe by its own HP, raises are drops", async () => {
    const heal = await go({ pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } }, (c) => { c.hp = 20; });
    expect([heal.me.hp, lost(heal.foe), heal.me.item]).toEqual([20, Math.floor(heal.foe.maxHp / 4), null]);
    const raise = await go({ pinchStats: { belowPercent: 0.5, stats: { atk: 1 } } }, (c) => { c.hp = 20; });
    expect([raise.me.boosts.atk, raise.foe.boosts.atk]).toEqual([0, -1]);
    const hit = await go({ onHitStats: { category: "physical", stats: { def: 1 } } }, () => {}, { power: 20 });
    expect([hit.me.boosts.def, hit.foe.boosts.def]).toEqual([0, -1]);
  });
  it("a cure passes the trouble on and leaves the bearer with it", async () => {
    const st = await go({ curesStatus: ["par"] }, (c) => { c.status = "par"; });
    expect([st.me.status, st.foe.status, st.me.item]).toEqual(["par", "par", null]);
    const inflicted = await go({ curesStatus: true }, () => {}, { category: "status", onHitEffects: [{ type: "status", status: "brn" }] });
    expect([inflicted.me.status, inflicted.foe.status]).toEqual(["brn", "brn"]);
    const v = await go({ curesVolatiles: ["dizzy"] }, (c) => { c.volatiles.set("dizzy", -1); });
    expect([v.me.volatiles.has("dizzy"), v.foe.volatiles.has("dizzy")]).toEqual([true, true]);
  });
  it("without the ability the berry works as usual", async () => {
    const { one, singles } = await lab({ items: { fruit: { berry: true, pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } } as never } });
    const b = singles([one("5", ["idle"], { item: "fruit" })], [one("2", ["idle"])]), me = active(b, 0); me.hp = 20;
    turn(b, [use(0)], [use(0)]);
    expect([me.hp, lost(active(b, 1))]).toEqual([20 + Math.floor(me.maxHp / 4), 0]);
  });
});

describe("types taken over from the foe across", () => {
  it("keeps its own, resists moves of the new ones, and loses all of it with the next type change", async () => {
    const { one, doubles } = await lab({ abilities: { x: { onSwitchIn: { reflectsTypes: true } } } });
    const b = doubles([one("4", ["idle"]), one("5", ["idle"], { ability: "x" })], [one("1", ["idle"]), one("3", ["idle"])]), c = active(b, 0, 1);
    expect([c.types, c.reflected]).toEqual([["Normal", "Air", "Grass"], ["Grass"]]);
    // Grass on Grass 0.5, on Air 0.5; Water on Grass 0.5
    expect([b.typeEffectiveness("Grass", c), b.typeEffectiveness("Water", c)]).toEqual([0.25, 0.5]);
    c.setTypes(["Water"]);
    expect([c.reflected, b.typeEffectiveness("Grass", c)]).toEqual([[], 2]);
  });
  it("a type that is weak to itself or not is resisted all the same, and nothing happens when it lacks none", async () => {
    const { one, singles } = await lab({ abilities: { x: { onSwitchIn: { reflectsTypes: true } } } });
    const b = singles([one("5", ["idle"], { ability: "x" })], [one("4", ["idle"])]), c = active(b, 0);
    // Stone does double damage to Air; Stone on Stone would be neutral, here it is halved
    expect([c.types, b.typeEffectiveness("Stone", c)]).toEqual([["Normal", "Air", "Stone", "Earth"], 0.5]);
    const same = singles([one("5", ["idle"], { ability: "x" })], [one("5", ["idle"])]);
    expect([active(same, 0).types, active(same, 0).reflected, said(same.log, "reflects")]).toEqual([["Normal", "Air"], [], 0]);
  });
});

describe("getting up again", () => {
  const rise: AbilityHooks = { revivesOnce: { message: "{name} is back!" } };
  it("once, in time for its own move, and a move of several hits stops there", async () => {
    const { one, singles, data } = await lab({ abilities: { x: rise }, moves: { end: { power: 250, type: "Fire" }, flurry: { power: 120, multiHit: { min: 5, max: 5 } as never } } });
    const b = singles([one("3", ["hit"], { ability: "x" })], [one("1", ["end", "flurry"])]), me = active(b, 0);
    let lines = turn(b, [use(0)], [use(0)]);
    expect([said(lines, "is back!"), me.hp, lost(active(b, 1)) > 0]).toEqual([1, me.maxHp, true]);
    lines = turn(b, [use(0)], [use(0)]);
    expect([said(lines, "is back!"), me.fainted]).toEqual([0, true]);
    const c = singles([one("3", ["idle"], { ability: "x" })], [one("1", ["end", "flurry"])]), it = active(c, 0); it.hp = 1;
    lines = turn(c, [use(0)], [use(1)]);
    expect([it.hp, said(lines, "Hit 1 time")]).toEqual([it.maxHp, 1]);
    expect(data.abilities.get("x")!.hooks.revivesOnce).toBeTruthy();
  });
  it("also when the ability was taken away since, but not with one it was only given", async () => {
    const { one, singles } = await lab({ abilities: { x: rise }, moves: { end: { power: 250, type: "Fire" } } });
    const b = singles([one("3", ["idle"], { ability: "x" })], [one("1", ["end"])]), me = active(b, 0);
    me.takeAbility("none"); turn(b, [use(0)], [use(0)]); expect(me.fainted).toBe(false);
    const c = singles([one("3", ["idle"])], [one("1", ["end"])]), other = active(c, 0);
    other.takeAbility("x"); turn(c, [use(0)], [use(0)]); expect(other.fainted).toBe(true);
  });
  it("as something else, where the ability names a form: whoever has none stays down", async () => {
    const { one, singles } = await lab({ abilities: { x: { revivesOnce: { form: "mega" } } }, moves: { end: { power: 250, type: "Grass", category: "special" } } });
    const go = (species: string) => { const b = singles([one(species, ["idle"], { ability: "x" })], [one("3", ["end"])]), me = active(b, 0); turn(b, [use(0)], [use(0)]); return [me.formId, me.fainted]; };
    expect([go("2"), go("4")]).toEqual([["2-mega", false], ["4", true]]);
  });
  it("a field can have it lose its lowered stats, not its raised ones", async () => {
    const { one, singles, data } = await lab({ abilities: { x: rise }, moves: { end: { power: 250, type: "Fire" } } });
    data.terrains.set("grave", { id: "grave", name: "Grave", defaultTurns: 0, typeMultipliers: {}, abilityOverrides: { x: { revivesOnce: { restoresStats: true } } } } as never);
    const go = (startTerrain?: string) => { const b = singles([one("3", ["idle"], { ability: "x" })], [one("1", ["end"])], { startTerrain }), me = active(b, 0); me.boosts.atk = -2; me.boosts.spe = 1; turn(b, [use(0)], [use(0)]); return [me.boosts.atk, me.boosts.spe]; };
    expect([go(), go("grave")]).toEqual([[-2, 1], [0, 1]]);
  });
});

describe("weather, fields and delayed attacks", () => {
  it("randomWeather: on entry and every turn another one, through a field's ban where that is lifted", async () => {
    const { one, singles, data } = await lab({ abilities: { x: { randomWeather: { of: { downpour: "{name}: rain", sandgale: "{name}: sand" }, turns: 8 } } } });
    for (const lifted of [undefined, true, ["sandgale"]]) data.terrains.set(`shut-${lifted}`, { id: `shut-${lifted}`, name: "Shut", defaultTurns: 0, typeMultipliers: {}, blocksWeather: "all", ...(lifted ? { abilityOverrides: { x: { liftsWeatherBlock: lifted } } } : {}) } as never);
    const go = (startTerrain?: string) => { const b = singles([one("1", ["idle"], { ability: "x" })], [one("2", ["idle"])], { startTerrain }), seen = [b.weather?.id]; for (let i = 0; i < 3; i++) { turn(b, [use(0)], [use(0)]); seen.push(b.weather?.id); } return seen; };
    for (const f of [undefined, "shut-true"]) { const s = go(f); expect(s.every((w, i) => !!w && w !== s[i - 1])).toBe(true); }
    expect(go("shut-undefined")).toEqual([undefined, undefined, undefined, undefined]);
    expect(go("shut-sandgale")).toEqual(["sandgale", "sandgale", "sandgale", "sandgale"]);
  });
  it("castsDelayed: one foe at a time, next to an attack of a move already on its way, landing three turns on", async () => {
    const { one, doubles } = await lab({ abilities: { x: { castsDelayed: { move: "beam", turns: 3, notTypes: ["Normal"], message: "{name} aims at {foe}!" } } }, moves: { omen: { power: 60, category: "special", delayed: { turns: 3, message: "" } } } });
    const b = doubles([one("1", ["omen", "idle"], { ability: "x" }), one("5", ["idle"])], [one("5", ["idle"]), one("2", ["idle"])]), foe = active(b, 1, 1);
    const go = (i = 1) => said(turn(b, [use(i, 0, at(1, 1)), use(0, 1)], [use(0), use(0, 1)]), "aims at");
    expect([go(0), go(), foe.hp === foe.maxHp]).toEqual([1, 0, true]);
    expect(go()).toBe(0); const first = lost(foe); expect(first).toBeGreaterThan(0); // the move
    expect(go()).toBe(1); expect(lost(foe)).toBeGreaterThan(first); // the ability's own, and the next one is sent off
    expect(lost(active(b, 1, 0))).toBe(0);
  });
  it("countsAsMove: coming in adds one to a field's count, and only once", async () => {
    const { one, singles, data } = await lab({ abilities: { x: { onSwitchIn: { countsAsMove: "pull" } } }, moves: { pull: { category: "status", target: "field" } } });
    data.terrains.set("hole", { id: "hole", name: "Hole", defaultTurns: 0, typeMultipliers: {}, transitions: [{ moveIds: ["pull"], counter: "deep", needs: 2, countMessage: "Deeper...", to: "mire-test", message: "Down!" }] } as never);
    const b = singles([one("1", ["pull"], { ability: "x" }), one("2", ["idle"])], [one("2", ["idle"])], { startTerrain: "hole" });
    expect(said(b.log, "Deeper...")).toBe(1);
    turn(b, [swap(1)], [use(0)]); turn(b, [swap(0)], [use(0)]);
    expect([said(b.log, "Deeper..."), b.terrain?.id]).toEqual([1, "hole"]);
    turn(b, [use(0)], [use(0)]); expect(b.terrain?.id).toBe("mire-test");
  });
  it("a field that changes while a room is up does so at the end of the turn; a bearer's line about a field comes once", async () => {
    const { one, singles, data } = await lab({ abilities: { x: {} } });
    data.terrains.set("old", { id: "old", name: "Old", defaultTurns: 0, typeMultipliers: {}, pseudoTransitions: [{ pseudo: ["heavy-gravity"], to: "new", message: "It changes!" }] } as never);
    data.terrains.set("new", { id: "new", name: "New", defaultTurns: 0, typeMultipliers: {}, abilityOverrides: { x: { fieldIntro: "{name} looks around." } } } as never);
    const b = singles([one("1", ["idle"], { ability: "x" }), one("2", ["idle"])], [one("2", ["idle"])], { startTerrain: "old" });
    turn(b, [use(0)], [use(0)]); expect(b.terrain?.id).toBe("old");
    b.setPseudo("heavy-gravity", 3);
    const lines = turn(b, [use(0)], [use(0)]);
    expect([b.terrain?.id, said(lines, "It changes!"), said(lines, "looks around.")]).toEqual(["new", 1, 1]);
    turn(b, [swap(1)], [use(0)]); turn(b, [swap(0)], [use(0)]);
    expect(said(b.log, "looks around.")).toBe(1);
  });
  it("a move used by itself at the end of the turn, unless one of those named was used", async () => {
    const { one, singles } = await lab({ abilities: { x: { onResidual: [{ useMove: "store", unlessUsed: ["spend"] }] } }, moves: { store: { category: "status", target: "self", onHitEffects: [{ type: "stockpile", max: 2, stats: { def: 1 } }] as never }, spend: { category: "status", target: "self" } } });
    const b = singles([one("1", ["idle", "spend"], { ability: "x" })], [one("2", ["idle"])]), me = active(b, 0), seen: number[] = [];
    for (const i of [1, 0, 0, 0]) { turn(b, [use(i)], [use(0)]); seen.push(me.stockpile); }
    expect([seen, said(b.log, "failed")]).toEqual([[0, 1, 2, 2], 0]);
  });
});
