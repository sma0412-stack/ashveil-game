import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities for the fourth batch of generic ability hooks.
const MOVES: Partial<MoveDef>[] = [
  { id: "plain", power: 60 },
  { id: "jab", power: 40, flags: ["contact"] },
  { id: "tide", type: "Water", category: "special", power: 60 },
  { id: "sip", power: 60, onHitEffects: [{ type: "drain", percentOfDamage: 0.5 }] as never },
  { id: "glare", category: "status", accuracy: 100, onHitEffects: [{ type: "status", status: "par" }] as never },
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
const MOVESET = ["plain", "jab", "tide", "sip", "glare"];
const pair = async (mine: AbilityHooks, theirs: AbilityHooks) => {
  const data = await setup({ mine, theirs });
  const b = battle(data, [mon(data, "3", 50, { ability: "mine", moves: MOVESET })], [mon(data, "1", 50, { ability: "theirs", moves: MOVESET })]);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
};

describe("ability hooks, fourth batch", () => {
  it("onFainted: a share of max HP after a contact knockout, or the holder's last HP", async () => {
    let { b, me, foe } = await pair({}, { onFainted: { damagePercent: 0.25, contactOnly: true } });
    foe.hp = 1;
    b.useMove(me, use(0));
    expect(me.hp).toBe(me.maxHp);
    ({ b, me, foe } = await pair({}, { onFainted: { damagePercent: 0.25, contactOnly: true } }));
    foe.hp = 1;
    b.useMove(me, use(1));
    expect(me.hp).toBe(me.maxHp - Math.floor(me.maxHp * 0.25));
    ({ b, me, foe } = await pair({}, { onFainted: { lastHp: true } }));
    foe.hp = 30;
    b.useMove(me, use(0));
    expect(foe.fainted).toBe(true);
    expect(me.hp).toBe(me.maxHp - 30);
  });
  it("Beast Boost-style: raises the highest raw stat on a knockout", async () => {
    const { b, me, foe } = await pair({ onKO: { highestStat: 1 } }, {});
    me.stats.spe = 999;
    foe.hp = 1;
    b.useMove(me, use(0));
    expect(me.boosts.spe).toBe(1);
  });
  it("Liquid Ooze-style: draining hurts instead of healing", async () => {
    const { b, me } = await pair({}, { drainHurts: true });
    me.hp = 50;
    b.useMove(me, use(3));
    expect(me.hp).toBeLessThan(50);
    expect(b.log.some((l) => l.includes("liquid ooze"))).toBe(true);
  });
  it("Wonder Guard-style: only super-effective damaging moves land", async () => {
    const { b, me, foe } = await pair({}, { onImmunity: { onlySuperEffective: true } });
    b.useMove(me, use(0));
    expect(foe.hp).toBe(foe.maxHp);
    b.useMove(me, use(2));
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
  it("Wonder Skin-style: status moves aimed at the holder are at most 50% accurate", async () => {
    const { b, me, foe, data } = await pair({}, { statusMoveAccuracy: 50 });
    (b as { rng: unknown }).rng = new ScriptedRng([], 0.6);
    expect(b.accuracyCheck(me, foe, 100, data.getMove("glare"))).toBe(false);
    expect(b.accuracyCheck(me, foe, 100, data.getMove("plain"))).toBe(true);
  });
  it("Moody-style: one stat +2 and a different one -1", async () => {
    const { b, me } = await pair({ moody: true }, {});
    b.moody(me);
    const vals = Object.values(me.boosts).filter((v) => v !== 0).sort();
    expect(vals).toEqual([-1, 2]);
  });
  it("power per party member that had fainted when the holder came in", async () => {
    const data = await setup({ overlord: { powerPerFaintedAlly: { step: 0.1, max: 5 } } });
    const b = battle(data, [mon(data, "3", 50, { ability: "overlord", moves: ["plain"] }), mon(data, "2", 50), mon(data, "4", 50)], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1), mv = data.getMove("plain");
    const dmg = () => b.computeDamage(me, foe, mv, { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    const base = dmg();
    b.sides[0].party[1].hp = 0; b.sides[0].party[2].hp = 0;
    expect(dmg()).toBe(base); // too late to count
    b.runSwitchInAbility(me, true);
    expect(dmg()).toBeGreaterThan(base);
  });
  it("onDamagingHit field effects: others' stats, a hazard on the attacker's side", async () => {
    let { b, me } = await pair({}, { onDamagingHit: { othersStats: { spe: -1 } } });
    b.useMove(me, use(0));
    expect(me.boosts.spe).toBe(-1);
    ({ b, me } = await pair({}, { onDamagingHit: { category: "physical", setHazardOnAttacker: "shards" } }));
    b.useMove(me, use(2));
    expect(b.sides[0].hazards.get("shards")).toBeUndefined();
    b.useMove(me, use(0));
    expect(b.sides[0].hazards.get("shards")).toBe(1);
  });
  it("conditions: a volatile on the holder, moving last", async () => {
    const { b, me, foe } = await pair({}, {});
    expect(b.condOk(me, { volatiles: ["confusion"] })).toBe(false);
    me.volatiles.set("confusion", 2);
    expect(b.condOk(me, { volatiles: ["confusion"] })).toBe(true);
    expect(b.condOk(me, { movesLast: true })).toBe(false);
    foe.movedThisTurn = true;
    expect(b.condOk(me, { movesLast: true })).toBe(true);
  });
});

describe("Magic Bounce-style reflection", () => {
  it("bounces reflectable status moves and hazards back, once", async () => {
    const data = await setup({ mirror: { reflectsStatusMoves: true } });
    data.moves.set("gaze", { id: "gaze", name: "gaze", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [{ type: "stat", stats: { atk: -1 } }], flags: ["reflectable"] } as never);
    data.moves.set("strew", { id: "strew", name: "strew", type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0, target: "foeSide",
      critRate: 0, multiHit: null, onHitEffects: [{ type: "setHazard", hazard: "shards" }], flags: ["reflectable"] } as never);
    const b = battle(data, [mon(data, "3", 50, { ability: "mirror", moves: ["gaze", "strew"] })], [mon(data, "1", 50, { ability: "mirror" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, use(0));
    expect(me.boosts.atk).toBe(-1);
    expect(foe.boosts.atk).toBe(0);
    b.useMove(me, use(1));
    expect(b.sides[0].hazards.get("shards")).toBe(1);
    expect(b.sides[1].hazards.get("shards")).toBeUndefined();
  });
});
