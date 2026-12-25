import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { modify } from "../src/battle/util";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities for the third batch of generic ability hooks.
// Fixture species: 1 Fire, 2 Water (Rain Call), 3 Grass, 4 Stone/Earth, 5 Normal/Air.
const MOVES: Partial<MoveDef>[] = [
  { id: "plain", power: 60, flags: ["protect"] },
  { id: "jab", power: 40, flags: ["contact", "protect"] },
  { id: "quick-jab", power: 40, priority: 1, flags: ["contact", "protect"] },
  { id: "ember-hit", type: "Fire", power: 60 },
  { id: "chill", category: "status", target: "self" },
  { id: "zap-wave", category: "status", onHitEffects: [{ type: "status", status: "par" }] },
];
async function setup(abilities: Record<string, AbilityHooks>) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  data.volatiles.set("guard", { id: "guard", name: "guard", duration: 1, protect: {} } as never);
  return data;
}
const move = (i = 0) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("ability hooks, third batch", () => {
  it("ruin lowers everyone else's stat, not the holder's", async () => {
    const data = await setup({ "ruin-def": { ruin: "def" } });
    const b = battle(data, [mon(data, "3", 50)], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1);
    const fd = b.stat(foe, "def"), md = b.stat(me, "def");
    me.ability = "ruin-def";
    expect(b.stat(foe, "def")).toBe(modify(fd, 0.75));
    expect(b.stat(me, "def")).toBe(md);
  });
  it("trapping abilities, with their type, grounded and same-ability exceptions", async () => {
    const data = await setup({ snare: { trapsFoes: { exceptAbility: "snare" } }, pit: { trapsFoes: { groundedOnly: true } }, lode: { trapsFoes: { types: ["Stone"] } } });
    const b = battle(data, [mon(data, "3", 50)], [mon(data, "1", 50, { ability: "snare" })]);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.canSwitchOut(me)).toBe(false);
    me.ability = "snare";
    expect(b.canSwitchOut(me)).toBe(true);
    me.ability = "steady"; foe.ability = "pit";
    expect(b.canSwitchOut(me)).toBe(false);
    me.typeOverride = ["Air"];
    expect(b.canSwitchOut(me)).toBe(true);
    me.typeOverride = null; foe.ability = "lode";
    expect(b.canSwitchOut(me)).toBe(true);
    me.typeOverride = ["Stone"];
    expect(b.canSwitchOut(me)).toBe(false);
  });
  it("priority moves fail against a blocksPriority holder", async () => {
    const data = await setup({ regal: { blocksPriority: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["quick-jab", "jab"] })], [mon(data, "1", 50, { ability: "regal" })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), move(0));
    expect(foe.hp).toBe(foe.maxHp);
    b.useMove(active(b, 0), move(1));
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
  it("status-move immunity, contact through Protect", async () => {
    const data = await setup({ gilded: { onImmunity: { statusMoves: true } }, fist: { contactIgnoresProtect: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["zap-wave", "jab", "plain"] })], [mon(data, "1", 50, { ability: "gilded" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, move(0));
    expect(foe.status).toBeNull();
    me.ability = "fist";
    foe.volatiles.set("guard", 1);
    b.useMove(me, move(2));
    expect(foe.hp).toBe(foe.maxHp);
    b.useMove(me, move(1));
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
  it("Protean-style: the user becomes its move's type once per switch-in", async () => {
    const data = await setup({ shift: { protean: true } });
    const b = battle(data, [mon(data, "3", 50, { ability: "shift", moves: ["ember-hit", "plain"] })], [mon(data, "4", 50)]);
    const me = active(b, 0);
    b.useMove(me, move(0));
    expect(me.types).toEqual(["Fire"]);
    b.useMove(me, move(1));
    expect(me.types).toEqual(["Fire"]);
    me.resetOnSwitchOut();
    expect(me.types).toEqual(["Grass"]);
  });
  it("Color Change-style, Truant-style and Pressure-style", async () => {
    const data = await setup({ chroma: { becomeHitType: true }, lazy: { truant: true }, heavy: { pressure: true } });
    const b = battle(data, [mon(data, "3", 50, { ability: "lazy", moves: ["ember-hit"] })], [mon(data, "4", 50, { ability: "chroma" })]);
    const me = active(b, 0), foe = active(b, 1);
    foe.stats.hp = 999; foe.hp = 999;
    b.useMove(me, move());
    expect(foe.types).toEqual(["Fire"]);
    const hp = foe.hp;
    b.useMove(me, move());
    expect(foe.hp).toBe(hp);
    expect(b.log).toContain("Sproutle is loafing around!");
    foe.ability = "heavy";
    const pp = me.ref.moves[0].pp;
    b.useMove(me, move());
    expect(me.ref.moves[0].pp).toBe(pp - 2);
  });
  it("Download and Trace on entry", async () => {
    const data = await setup({ dl: { onSwitchIn: { download: true } }, copy: { onSwitchIn: { trace: true } }, fixed: { cantBeCopied: true, critStage: 1 } });
    const b = battle(data, [mon(data, "3", 50, { ability: "dl" })], [mon(data, "1", 50)]);
    const foe = active(b, 1);
    const expectAtk = b.stat(foe, "def") < b.stat(foe, "spd");
    expect(active(b, 0).boosts[expectAtk ? "atk" : "spa"]).toBe(1);
    const b2 = battle(data, [mon(data, "3", 50, { ability: "copy" })], [mon(data, "1", 50, { ability: "steady" })]);
    expect(active(b2, 0).ability).toBe("steady");
    const b3 = battle(data, [mon(data, "3", 50, { ability: "copy" })], [mon(data, "1", 50, { ability: "fixed" })]);
    expect(active(b3, 0).ability).toBe("copy");
  });
});

describe("weather suppression", () => {
  it("an ability on the field cancels weather effects while the weather still counts down", async () => {
    const data = await setup({ calm: { suppressesWeather: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["plain"] })], [mon(data, "1", 50)]);
    const me = active(b, 0);
    b.weather = { id: "rain", turns: 3 };
    expect(b.activeWeather?.id).toBe("rain");
    me.ability = "calm";
    expect(b.activeWeather).toBeNull();
    expect(b.weather?.id).toBe("rain");
    me.ability = "steady";
    expect(b.activeWeather?.id).toBe("rain");
  });
});
