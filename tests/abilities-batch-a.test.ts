import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { BattleCreature } from "../src/battle/battle";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities, moves and volatiles. Fixture species: 1 Fire, 2 Water, 3 Grass.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-sting", type: "Normal", category: "physical", power: 40, target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "status", status: "psn", chance: 100 }] },
  { id: "t-growl", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] },
  { id: "t-numb", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "status", status: "par" }] },
  { id: "t-gust", type: "Air", category: "special", power: 40, target: "normal", accuracy: null, flags: ["wind"], onHitEffects: [] },
];
const ABILITIES: Record<string, AbilityHooks> = {
  "t-rival": { basePower: [{ vsGender: "same", multiplier: 1.25 }, { vsGender: "opposite", multiplier: 0.75 }] },
  "t-ambush": { basePower: [{ targetSwitchedIn: true, multiplier: 2 }] },
  "t-nightmare": { damagesSleepingFoes: 0.125 },
  "t-gust-charge": { onDamagingHit: { flags: ["wind"], selfVolatile: "t-charged" } },
  "t-puppeteer": { onPoisonInflicted: { volatile: "t-dizzy" } },
  "t-shudder": { onSwitchIn: { anticipation: true } },
  "t-warn": { onSwitchIn: { forewarn: true } },
  "t-glare": { onSwitchIn: { foeStats: { atk: -1 } } },
  "t-loyal": { anchored: true, intimidateReversed: { atk: 1 } },
  "t-mimic-ally": { onSwitchIn: { copyAllyBoosts: true } },
  "t-seize": { copyFoeBoosts: true },
  "t-petals": { allyGuard: { types: ["Grass"] } },
  "t-none": {},
};

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  for (const [id, hooks] of Object.entries(ABILITIES)) data.abilities.set(id, { id, name: id, hooks } as never);
  data.volatiles.set("t-charged", { id: "t-charged", name: "Charged", startMessage: "{name} is charged!", endMessage: "" } as never);
  data.volatiles.set("t-dizzy", { id: "t-dizzy", name: "Dizzy", startMessage: "{name} is dizzy!", endMessage: "" } as never);
  return data;
}
const mv = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("power against the target", () => {
  async function hit(ability: string, foeGender: "M" | "F" | "N", activeTurns = 1) {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"], ability, gender: "M" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none", gender: foeGender })]);
    const foe = active(b, 1);
    foe.activeTurns = activeTurns;
    b.useMove(active(b, 0), mv(0));
    return foe.maxHp - foe.hp;
  }
  it("hits the same gender harder and the opposite gender softer", async () => {
    const same = await hit("t-rival", "M"), neutral = await hit("t-rival", "N"), opp = await hit("t-rival", "F");
    expect(same).toBeGreaterThan(neutral);
    expect(opp).toBeLessThan(neutral);
    expect(neutral).toBe(await hit("t-none", "M"));
  });
  it("doubles power against a target that has not finished a turn on the field", async () => {
    const fresh = await hit("t-ambush", "M", 0), settled = await hit("t-ambush", "M", 1);
    expect(fresh).toBeGreaterThan(settled * 1.8);
    expect(settled).toBe(await hit("t-none", "M", 1));
  });
});

describe("end of turn and reactions", () => {
  it("hurts sleeping foes by an eighth", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-nightmare" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })]);
    const foe = active(b, 1);
    foe.status = "slp"; foe.sleepTurns = 3;
    b.runTurn([mv(0)], [mv(0)]);
    expect(foe.hp).toBe(foe.maxHp - Math.floor(foe.maxHp / 8));
  });
  it("gains a volatile when hit by a matching move, not by others", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-gust-charge" })], [mon(data, "2", 50, { moves: ["7", "t-gust"], ability: "t-none" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(foe, mv(0));
    expect(me.volatiles.has("t-charged")).toBe(false);
    b.useMove(foe, mv(1));
    expect(me.volatiles.has("t-charged")).toBe(true);
  });
  it("adds a volatile to targets its own moves poison", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-sting"], ability: "t-puppeteer" })], [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })]);
    const foe = active(b, 1);
    b.useMove(active(b, 0), mv(0));
    expect(foe.status).toBe("psn");
    expect(foe.volatiles.has("t-dizzy")).toBe(true);
  });
});

describe("switch-in announcements and stat copying", () => {
  it("shudders when a foe has a super-effective move, and names the strongest move", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-shudder" })], [mon(data, "2", 50, { moves: ["2"], ability: "t-none" })]);
    expect(b.log.some((l) => l.endsWith("shuddered!"))).toBe(true);
    const b2 = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-warn" })], [mon(data, "2", 50, { moves: ["1", "4"], ability: "t-none" })]);
    expect(b2.log.some((l) => l.endsWith(`'s ${data.getMove("4").name}!`) && l.includes("alerted"))).toBe(true);
  });
  it("turns an entry stat drop into a rise", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-loyal" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-glare" })]);
    expect(active(b, 0).boosts.atk).toBe(1);
  });
  it("copies the ally's stat stages on entry", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-mimic-ally" }), mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })],
      [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" }), mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })], { format: "doubles" });
    const [me, pal] = b.sides[0].active as BattleCreature[];
    pal.boosts.spe = 2;
    b.runSwitchInAbility(me);
    expect(me.boosts.spe).toBe(2);
  });
  it("copies a foe's stat rises", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-seize" })], [mon(data, "2", 50, { moves: ["15"], ability: "t-none" })]);
    b.useMove(active(b, 1), mv(0));
    expect(active(b, 1).boosts.def).toBe(2);
    expect(active(b, 0).boosts.def).toBe(2);
  });
  it("shields Grass creatures on its side from stat drops and statuses", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-wait"], ability: "t-petals" })], [mon(data, "2", 50, { moves: ["t-growl", "t-numb"], ability: "t-none" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.useMove(foe, mv(0));
    b.useMove(foe, mv(1));
    expect(me.boosts.atk).toBe(0);
    expect(me.status).toBeNull();
    const b2 = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-petals" })], [mon(data, "2", 50, { moves: ["t-growl"], ability: "t-none" })]);
    b2.useMove(active(b2, 1), mv(0));
    expect(active(b2, 0).boosts.atk).toBe(-1);
  });
});
