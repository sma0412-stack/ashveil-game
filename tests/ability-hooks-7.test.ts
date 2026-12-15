import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities for the seventh batch.
const MOVES: Partial<MoveDef>[] = [
  { id: "jab", power: 40, flags: ["contact"] },
  { id: "hum", category: "special", power: 40, flags: ["sound"] },
  { id: "growl-x", category: "status", target: "normal", onHitEffects: [{ type: "stat", stats: { atk: -1 } }] as never },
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
const dmgOf = (b: Awaited<ReturnType<typeof battle>>, u: never, t: never, mv: MoveDef, type = "Normal") =>
  b.computeDamage(u, t, mv, { moveType: type, power: mv.power, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;

describe("ability hooks, seventh batch", () => {
  it("auras raise a type's power for everyone, Aura Break turns them down", async () => {
    const data = await setup({ aura: { aura: "Normal" }, breaker: { auraBreak: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["jab"] })], [mon(data, "1", 50)]);
    const me = active(b, 0), foe = active(b, 1), mv = data.getMove("jab");
    const base = dmgOf(b, me as never, foe as never, mv);
    foe.ability = "aura";
    const up = dmgOf(b, me as never, foe as never, mv);
    me.ability = "breaker";
    const down = dmgOf(b, me as never, foe as never, mv);
    expect(up).toBeGreaterThan(base);
    expect(down).toBeLessThan(base);
  });
  it("a flag-filtered type change, and moves that never make contact", async () => {
    const data = await setup({ voice: { onModifyMoveType: { flags: ["sound"], toType: "Water" } }, reach: { noContact: true }, spikes: { onContact: { damagePercent: 0.125 } } });
    const b = battle(data, [mon(data, "3", 50, { ability: "voice", moves: ["jab", "hum"] })], [mon(data, "1", 50, { ability: "spikes" })]);
    const me = active(b, 0);
    expect(b.resolveMoveType(me, data.getMove("hum")).type).toBe("Water");
    expect(b.resolveMoveType(me, data.getMove("jab")).type).toBe("Normal");
    me.ability = "reach";
    b.useMove(me, use(0));
    expect(me.hp).toBe(me.maxHp);
  });
  it("Mirror Armor-style: stat drops from a foe bounce back once", async () => {
    const data = await setup({ mirror: { mirrorStats: true } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["growl-x"] })], [mon(data, "1", 50, { ability: "mirror" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(me, use(0));
    expect(foe.boosts.atk).toBe(0);
    expect(me.boosts.atk).toBe(-1);
  });
  it("Soul-Heart and Receiver: reactions to a creature fainting", async () => {
    const data = await setup({ soul: { onAnyFaint: { stats: { spa: 1 } } }, heir: { inheritsAllyAbility: true }, gift: { critStage: 1 } });
    const b = battle(data, [mon(data, "3", 50, { ability: "heir" }), mon(data, "2", 50, { ability: "gift" })], [mon(data, "1", 50, { ability: "soul" }), mon(data, "5", 50)], { format: "doubles" });
    const heir = active(b, 0, 0), giver = active(b, 0, 1), soul = active(b, 1, 0);
    b.applyDamage(giver, giver.hp);
    expect(soul.boosts.spa).toBe(1);
    expect(heir.ability).toBe("gift");
  });
  it("entry effects: clearing screens, healing the ally, and frisking", async () => {
    const data = await setup({ clean: { onSwitchIn: { clearScreens: true, allyHealPercent: 0.25, frisk: true } } });
    const b = battle(data, [mon(data, "3", 50), mon(data, "2", 50), mon(data, "4", 50, { ability: "clean" })], [mon(data, "1", 50, { item: "bright-charm" }), mon(data, "5", 50)], { format: "doubles" });
    const screen = [...data.sideConditions.values()].find((d) => d.damageReduction);
    if (screen) b.sides[1].conditions.set(screen.id, 3);
    const pal = active(b, 0, 1);
    pal.hp = 1;
    b.doSwitch(b.sides[0], 0, 2);
    expect(pal.hp).toBe(1 + Math.floor(pal.maxHp * 0.25));
    if (screen) expect(b.sides[1].conditions.has(screen.id)).toBe(false);
    expect(b.log.some((l) => l.includes("frisked"))).toBe(true);
  });
  it("highest-stat boost under its condition", async () => {
    const data = await setup({ proto: { boostHighestStat: { weather: ["rain"], multiplier: 1.3, speMultiplier: 1.5 } } });
    const b = battle(data, [mon(data, "4", 50, { ability: "proto" })], [mon(data, "1", 50)]);
    const me = active(b, 0);
    expect(b.highestStat(me)).toBe("def");
    const def = b.stat(me, "def");
    b.weather = { id: "rain", turns: 3 };
    expect(b.stat(me, "def")).toBe(Math.floor(def * 1.3));
  });
  it("ally-move immunity", async () => {
    const data = await setup({ tele: { onImmunity: { allyMoves: true } } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["jab"] }), mon(data, "2", 50, { ability: "tele" })], [mon(data, "1", 50), mon(data, "5", 50)], { format: "doubles" });
    const me = active(b, 0, 0), pal = active(b, 0, 1);
    expect(b.abilityImmune(pal, data.getMove("jab"), "Normal", me)).toBe(true);
    expect(b.abilityImmune(pal, data.getMove("jab"), "Normal", active(b, 1, 0))).toBe(false);
  });
});
