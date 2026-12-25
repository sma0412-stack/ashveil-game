import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { BattleCreature } from "../src/battle/battle";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities, moves and items. Fixture move 7: Normal physical 40 power, +1 priority; move 20: Normal special 50.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
  { id: "t-numb", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "status", status: "par" }] },
  { id: "t-smash", type: "Normal", category: "physical", power: 250, target: "normal", accuracy: null, flags: [], onHitEffects: [] },
];
const ABILITIES: Record<string, AbilityHooks> = {
  "t-twin": { parentalBond: 0.25 },
  "t-skittish": { switchOutBelow: 0.5 },
  "t-spores": { statusMovesLast: true, statusMovesIgnoreAbilities: true },
  "t-numbproof": { statusImmunities: ["par"] },
  "t-fog": { neutralizesAbilities: true },
  "t-glare": { onSwitchIn: { foeStats: { atk: -1 } } },
  "t-giver": { passesItemToAlly: true },
  "t-scavenger": { picksUpItems: true },
  "t-none": {},
};

async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  for (const [id, hooks] of Object.entries(ABILITIES)) data.abilities.set(id, { id, name: id, hooks } as never);
  data.items.set("t-berry", { id: "t-berry", name: "Cure Berry", category: "held", held: { berry: true, curesStatus: true } } as never);
  data.items.set("t-rock", { id: "t-rock", name: "Rock", category: "held", held: {} } as never);
  return data;
}
const mv = (i: number, slot = 0) => ({ kind: "move" as const, slot, moveIndex: i });

describe("hitting twice", () => {
  it("adds a second hit at a quarter of the damage", async () => {
    const data = await load();
    const dmg = (ability: string) => {
      const b = battle(data, [mon(data, "1", 50, { moves: ["20"], ability })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none" })]);
      const foe = active(b, 1);
      b.useMove(active(b, 0), mv(0));
      return { d: foe.maxHp - foe.hp, log: b.log };
    };
    const one = dmg("t-none"), two = dmg("t-twin");
    expect(two.log).toContain("Hit 2 time(s)!");
    expect(two.d - one.d).toBeGreaterThanOrEqual(Math.floor(one.d / 4) - 1);
    expect(two.d - one.d).toBeLessThanOrEqual(Math.ceil(one.d / 4) + 1);
  });
});

describe("retreating at half HP", () => {
  it("switches out when a hit takes it from above half to half or below", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-skittish" }), mon(data, "2", 50, { moves: ["t-wait"] })],
      [mon(data, "3", 50, { moves: ["7"], ability: "t-none" })]);
    const me = active(b, 0);
    me.ref.hp = Math.floor(me.maxHp / 2) + 3;
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log.some((l) => l.endsWith("retreated!"))).toBe(true);
    expect(active(b, 0)).not.toBe(me);
  });
  it("a wild holder flees the battle", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "3", 50, { moves: ["t-smash"] })], [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-skittish" })], { wild: true });
    const foe = active(b, 1);
    foe.stats.hp = 999; foe.ref.hp = 520;
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log.some((l) => l.endsWith("fled!"))).toBe(true);
    expect(b.ended).toBe(true);
  });
});

describe("status moves that go last and ignore abilities", () => {
  it("moves after a slower foe and gets past a status-blocking ability", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-numb"], ability: "t-spores" })], [mon(data, "2", 50, { moves: ["20"], ability: "t-numbproof" })]);
    const me = active(b, 0), foe = active(b, 1);
    me.stats.spe = 300; foe.stats.spe = 10;
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log.findIndex((l) => l.startsWith(`${foe.name} used`))).toBeLessThan(b.log.findIndex((l) => l.startsWith(`${me.name} used`)));
    expect(foe.status).toBe("par");
  });
});

describe("neutralizing other abilities", () => {
  it("turns off other abilities while on the field and restarts them when it leaves", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-numb"], ability: "t-fog" }), mon(data, "1", 50, { moves: ["t-wait"], ability: "t-none" })],
      [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-numbproof" })]);
    const foe = active(b, 1);
    expect(foe.hooks).toEqual({});
    expect(b.log.some((l) => l.endsWith("A strange gas filled the area!"))).toBe(true);
    b.useMove(active(b, 0), mv(0));
    expect(foe.status).toBe("par");
    b.doSwitch(b.sides[0], 0, 1);
    expect(b.log.some((l) => l.includes("wore off!"))).toBe(true);
    expect(foe.hooks.statusImmunities).toEqual(["par"]);
  });
  it("re-runs entry abilities of those left on the field", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-fog" }), mon(data, "1", 50, { moves: ["t-wait"], ability: "t-none" })],
      [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-glare" })]);
    const before = b.log.length;
    b.doSwitch(b.sides[0], 0, 1);
    // they start while the gas's holder is still there: it is the one that gets hit, not the newcomer
    const lines = b.log.slice(before), at = (text: string) => lines.findIndex((l) => l.includes(text));
    expect(at("wore off!")).toBeGreaterThanOrEqual(0);
    expect(at("Attack fell")).toBeGreaterThan(at("wore off!"));
    expect(at("was withdrawn")).toBeGreaterThan(at("Attack fell"));
    expect(active(b, 0).boosts.atk).toBe(0);
  });
});

describe("passing and picking up items", () => {
  it("gives the holder's item to an ally that used up its own", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-wait"], ability: "t-giver", item: "t-rock" }), mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none", item: "t-berry" })],
      [mon(data, "3", 50, { moves: ["t-numb"], ability: "t-none" }), mon(data, "3", 50, { moves: ["t-wait"], ability: "t-none" })], { format: "doubles" });
    const [giver, pal] = b.sides[0].active as BattleCreature[];
    b.useMove(active(b, 1), { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 1 } });
    expect(pal.status).toBeNull();
    expect(pal.item).toBe("t-rock");
    expect(giver.item).toBeNull();
  });
  it("picks up an item another creature used up this turn", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-numb"], ability: "t-scavenger" })], [mon(data, "2", 50, { moves: ["t-wait"], ability: "t-none", item: "t-berry" })]);
    b.runTurn([mv(0)], [mv(0)]);
    expect(active(b, 0).item).toBe("t-berry");
    expect(b.log.some((l) => l.endsWith("found one Cure Berry!"))).toBe(true);
  });
});
