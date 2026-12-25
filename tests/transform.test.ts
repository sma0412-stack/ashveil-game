import { describe, expect, it } from "vitest";
import { calcStats, expForLevel } from "../src/core/creature";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented move and ability. Fixture species 1 Fire, 3 Grass; fixture moves 1 (Fire) and 3 (Grass).
const COPY: Partial<MoveDef> = { id: "t-copy", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "transform" }] };

async function setup(myAbility = "steady") {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.moves.set("t-copy", { name: "t-copy", type: "Normal", power: 0, pp: 10, priority: 0, critRate: 0, multiHit: null, ...COPY } as never);
  data.abilities.set("t-mimicry", { id: "t-mimicry", name: "Mimicry Test", hooks: { onSwitchIn: { transform: true } } } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["t-copy", "7"], ability: myAbility }), mon(data, "1", 40, { moves: ["7"] })],
    [mon(data, "3", 60, { moves: ["3", "1"], ability: "steady" })], {}, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}

describe("transforming", () => {
  it("copies form, stats but HP, types, ability, stages and moves at 5 PP", async () => {
    const { b, me, foe } = await setup();
    foe.boosts.atk = 2;
    const myHp = me.maxHp, myMoves = me.ref.moves;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(me.transformed).toBe(true);
    expect(me.formId).toBe(foe.formId);
    expect(me.stats.atk).toBe(foe.stats.atk);
    expect(me.maxHp).toBe(myHp);
    expect(me.types).toEqual(foe.types);
    expect(me.ability).toBe(foe.ability);
    expect(me.boosts.atk).toBe(2);
    expect(me.ref.moves.map((m) => [m.id, m.pp])).toEqual([["3", 5], ["1", 5]]);
    expect(b.transformInto(me, foe)).toBe(false);
    me.resetOnSwitchOut();
    expect(me.ref.moves).toBe(myMoves);
    expect(me.formId).toBe("1");
    expect(me.types).toEqual(["Fire"]);
  });

  it("an ability can transform on entry, but not when it is only regained on the field", async () => {
    const { b, me, foe } = await setup("t-mimicry");
    expect(me.formId).toBe(foe.formId); // it came in at the start of the battle
    expect(b.log.some((l) => l.includes("transformed into"))).toBe(true);
    me.resetOnSwitchOut();
    b.runSwitchInAbility(me);
    expect(me.transformed).toBe(false);
  });

  it("runs the copied ability's entry effect when it is a new ability, and copies crit boosts and hits taken", async () => {
    const { data, b, me, foe } = await setup();
    data.abilities.set("t-glare", { id: "t-glare", name: "Glare", hooks: { onSwitchIn: { foeStats: { atk: -1 } } } } as never);
    data.volatiles.set("t-pumped", { id: "t-pumped", name: "Pumped", startMessage: "", endMessage: "", critStage: 2, copiedWithBoosts: true, duration: 3 } as never);
    data.volatiles.set("t-other", { id: "t-other", name: "Other", startMessage: "", endMessage: "" } as never);
    foe.ability = "t-glare";
    foe.timesHit = 2;
    foe.volatiles.set("t-pumped", 1).set("t-other", -1);
    b.transformInto(me, foe);
    expect(foe.boosts.atk).toBe(-1);
    expect(me.timesHit).toBe(2);
    expect([...me.volatiles]).toEqual([["t-pumped", 3]]);
  });

  it("fails with an illusion on either side, for a Stellar user, and next to Tera rules of the species' own", async () => {
    const { data, b, me, foe } = await setup();
    foe.illusionOf = foe.ref;
    expect(b.transformInto(me, foe)).toBe(false);
    foe.illusionOf = null;
    me.terastallized = "Stellar";
    expect(b.transformInto(me, foe)).toBe(false);
    me.terastallized = null;
    data.species.set("t-masked", { ...data.species.get("3")!, id: "t-masked", tera: { type: "Water" } } as never);
    foe.formId = "t-masked";
    foe.terastallized = "Water";
    expect(b.transformInto(me, foe)).toBe(false);
    foe.terastallized = null;
    expect(b.transformInto(me, foe)).toBe(true);
    b.opts.teraAllowed = [true, true];
    expect(b.canTera(me)).toBe(false);
    expect(b.canTera(foe)).toBe(true);
  });

  it("an inertWhenTransformed ability does nothing for the copy, and a copy keeps its form", async () => {
    const { data, b, me, foe } = await setup();
    data.abilities.set("t-inert", { id: "t-inert", name: "Inert", hooks: { inertWhenTransformed: true, statMultipliers: { atk: 2 } } } as never);
    data.abilities.set("t-shift", { id: "t-shift", name: "Shift", hooks: { onHpThreshold: { threshold: 0.5, aboveForm: "base", belowForm: "warden-boss" } } } as never);
    foe.ability = "t-inert";
    b.transformInto(me, foe);
    expect(foe.hooks.inertWhenTransformed).toBe(true);
    expect(me.hooks).toEqual({});
    me.ability = "t-shift";
    me.hp = 1;
    b.checkThreshold(me);
    expect(me.formId).toBe("3");
  });

  it("a species' held item works for that species, not for a copy of it", async () => {
    const { data, b, me, foe } = await setup();
    data.items.set("t-own", { id: "t-own", name: "Own", category: "held", description: "", held: { species: ["3"], critStage: 1 } } as never);
    data.items.set("t-dust", { id: "t-dust", name: "Dust", category: "held", description: "", held: { species: ["1"], notWhenTransformed: true, critStage: 1 } } as never);
    foe.item = "t-own";
    me.item = "t-dust";
    expect([b.heldOf(foe)?.critStage, b.heldOf(me)?.critStage]).toEqual([1, 1]);
    b.transformInto(me, foe);
    expect(b.heldOf(me)).toBeUndefined();
    me.item = "t-own";
    expect(b.heldOf(me)).toBeUndefined();
  });

  it("levelling up while transformed: only HP grows, and new moves go to its own set", async () => {
    const { data, b, me, foe } = await setup();
    data.species.set("1", { ...data.species.get("1")!, learnset: [{ level: 51, move: "2" }] } as never);
    b.transformInto(me, foe);
    const atk = me.stats.atk, hp = me.maxHp;
    me.ref.exp = expForLevel(51) - 1;
    b.levelCap = 100;
    foe.facedBy.add(me.partyIndex);
    b.awardExp(foe);
    expect(me.ref.level).toBe(51);
    expect(me.stats.atk).toBe(atk);
    expect(me.maxHp).toBeGreaterThan(hp);
    expect(me.maxHp).toBe(calcStats(data, me.ref, "1").hp);
    expect(me.ref.moves.map((m) => m.id)).toEqual(["3", "1"]);
    me.resetOnSwitchOut();
    expect(me.ref.moves.map((m) => m.id)).toEqual(["t-copy", "7", "2"]);
  });
});

describe("type changes", () => {
  const add = (id: string, e: object, o: Partial<MoveDef> = {}): Partial<MoveDef> => ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "setTypes", ...e } as never], ...o });
  async function typed() {
    const s = await setup();
    for (const m of [add("t-haunt", { addType: "Ghost" }), add("t-sprout", { addType: "Grass" }), add("t-soak", { types: ["Water"] }), add("t-mirror", { copyTarget: true }), add("t-convert", { fromFirstMove: true }, { target: "self" })])
      s.data.moves.set(m.id!, { name: m.id, type: "Normal", power: 0, pp: 10, priority: 0, critRate: 0, multiHit: null, ...m } as never);
    const use = (id: string) => { s.me.ref.moves[0] = { id, pp: 5, maxPp: 5 }; s.b.useMove(s.me, { kind: "move", slot: 0, moveIndex: 0 }); };
    return { ...s, use };
  }

  it("only one type can be added, and a full type change takes it away", async () => {
    const { foe, use } = await typed();
    foe.setTypes(["Normal"]);
    use("t-haunt");
    expect(foe.types).toEqual(["Normal", "Ghost"]);
    use("t-sprout");
    expect(foe.types).toEqual(["Normal", "Grass"]);
    use("t-soak");
    expect(foe.types).toEqual(["Water"]);
  });

  it("copying a target's types copies its added type, and leaves out a missing one", async () => {
    const { b, me, foe, use } = await typed();
    foe.setTypes(["Fire"]);
    foe.addedType = "Ghost";
    use("t-mirror");
    expect(me.types).toEqual(["Fire", "Ghost"]);
    foe.setTypes(["???"]);
    use("t-mirror");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    expect(me.types).toEqual(["Fire", "Ghost"]);
  });

  it("fromFirstMove fails if the user already has that type among its types", async () => {
    const { b, me, use } = await typed();
    me.setTypes(["Normal", "Water"]);
    use("t-convert"); // itself the first move, Normal
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    me.setTypes(["Water"]);
    use("t-convert");
    expect(me.types).toEqual(["Normal"]);
  });

  it("a stat-stage copy also takes crit boosts, with the stage they started with", async () => {
    const { data, b, me, foe, use } = await typed();
    data.volatiles.set("t-roar", { id: "t-roar", name: "Roar", startMessage: "", endMessage: "", critStage: 1, critStageIfTypes: { types: ["Fire"], stage: 2 }, copiedWithBoosts: true } as never);
    data.moves.set("t-psych", { id: "t-psych", name: "t-psych", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, critRate: 0, multiHit: null, target: "normal", flags: [], onHitEffects: [{ type: "copyBoosts" }] } as never);
    foe.setTypes(["Fire"]);
    b.addVolatile(foe, foe, "t-roar");
    foe.setTypes(["Water"]);
    expect(foe.critTyped.has("t-roar")).toBe(true);
    use("t-psych");
    expect([me.volatiles.has("t-roar"), me.critTyped.has("t-roar")]).toEqual([true, true]);
  });
});

describe("copying a foe's ability on entry", () => {
  it("keeps looking until a foe has one that can be copied", async () => {
    const data = await loadGameDataFromDir(FIXTURE_DIR);
    data.abilities.set("t-trace", { id: "t-trace", name: "Trace Test", hooks: { cantBeCopied: true, onSwitchIn: { trace: true } } } as never);
    data.abilities.set("t-fixed", { id: "t-fixed", name: "Fixed", hooks: { cantBeCopied: true } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"], ability: "t-trace" })], [mon(data, "3", 50, { moves: ["7"], ability: "t-fixed" }), mon(data, "2", 50, { moves: ["7"], ability: "steady" })]);
    const me = active(b, 0), wait = { kind: "move" as const, slot: 0, moveIndex: 0 };
    expect(me.ability).toBe("t-trace");
    b.runTurn([wait], [{ kind: "switch", slot: 0, partyIndex: 1 }]);
    expect(me.ability).toBe("steady");
  });
});
