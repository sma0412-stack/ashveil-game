import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves and ability. Fixture move 7 is a Normal physical 40 power hit with +1 priority.
const MOVES: Partial<MoveDef>[] = [
  { id: "t-brood", type: "Normal", category: "physical", power: 0, accuracy: null, target: "self", flags: [], onHitEffects: [], storesDamage: { turns: 2, multiplier: 2 } },
  { id: "t-molt", category: "status", target: "self", accuracy: null, flags: [], needsBench: true,
    onHitEffects: [{ type: "volatile", volatile: "substitute", substituteCost: 0.5, substituteHp: 0.25 }, { type: "selfSwitch", passSubstitute: true }] },
  { id: "t-sketch", category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: [{ type: "setAbility", mode: "copyTargetToTeam" }] },
];

async function setup(bench = true) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.volatiles.set("substitute", { id: "substitute", name: "Decoy", startMessage: "{name} made a decoy!", endMessage: "", substitute: { costPercent: 0.25 }, passable: true } as never);
  data.abilities.set("t-plain", { id: "t-plain", name: "Plain", hooks: {} } as never);
  const team = [mon(data, "1", 50, { moves: ["t-brood", "t-molt", "t-sketch"], ability: "steady" })];
  if (bench) team.push(mon(data, "2", 50, { moves: ["7"] }));
  const b = battle(data, team, [mon(data, "3", 50, { moves: ["7"], ability: "t-plain" })], {}, new ScriptedRng([], 0.5));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const mv = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });

describe("storing damage", () => {
  it("stores two turns of damage and hits the attacker back for double", async () => {
    const { b, me, foe } = await setup();
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log).toContain(`${me.name} is storing energy!`);
    const h1 = me.hp; // the foe moves first, so its turn-1 hit came before storing began
    foe.stats.hp = 999; foe.ref.hp = 999;
    b.runTurn([mv(0)], [mv(0)]);
    const foeHp = foe.hp;
    b.runTurn([mv(0)], [mv(0)]);
    expect(b.log).toContain(`${me.name} unleashed its energy!`);
    expect(foeHp - foe.hp).toBe(2 * (h1 - me.hp));
    expect(foe.hp).toBeLessThan(foeHp);
    expect(me.locked).toBeNull();
  });
  it("goes to another foe if the one that hurt it is down and nobody has taken its place", async () => {
    const { data } = await setup();
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-brood"] }), mon(data, "2", 50, { moves: ["7"] })], [mon(data, "3", 50, { moves: ["7"] }), mon(data, "4", 50, { moves: ["7"] })], { format: "doubles" }, new ScriptedRng([], 0.5));
    const me = active(b, 0), [by, other] = [active(b, 1, 0), active(b, 1, 1)];
    b.useMove(me, mv(0));
    b.useMove(by, { kind: "move", slot: 0, moveIndex: 0, target: { side: 0, slot: 0 } });
    by.hp = 0;
    b.useMove(me, mv(0));
    b.useMove(me, mv(0));
    expect(other.hp).toBeLessThan(other.maxHp);
  });
  it("what it gives back is its own move to whoever goes down holding a grudge, or taking the attacker along", async () => {
    for (const [vol, pp, down] of [["spite", 0, false], ["bond", 9, true]] as const) {
      const { data, b, me, foe } = await setup();
      data.volatiles.set("spite", { id: "spite", name: "Spite", faintDrainsPp: true } as never);
      data.volatiles.set("bond", { id: "bond", name: "Bond", faintTakesAttacker: true } as never);
      b.runTurn([mv(0)], [mv(0)]);
      b.runTurn([mv(0)], [mv(0)]);
      foe.hp = 1;
      foe.volatiles.set(vol, 1);
      b.useMove(me, mv(0));
      expect([vol, foe.fainted, me.ref.moves[0].pp, me.fainted]).toEqual([vol, true, pp, down]);
    }
  });
});

describe("passing a substitute", () => {
  it("pays half its HP, then hands a quarter-HP substitute and nothing else to the replacement", async () => {
    const { b, me } = await setup();
    me.boosts.atk = 2;
    const full = me.maxHp;
    b.useMove(me, mv(1));
    expect(me.hp).toBe(full - Math.ceil(full / 2));
    const next = active(b, 0);
    expect(next).not.toBe(me);
    expect(next.volatiles.has("substitute")).toBe(true);
    expect(next.substituteHp).toBe(Math.floor(full / 4));
    expect(next.boosts.atk).toBe(0);
  });

  it("fails with no one to switch to", async () => {
    const { b, me } = await setup(false);
    b.useMove(me, mv(1));
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    expect(me.hp).toBe(me.maxHp);
  });
});

describe("copying an ability to the team", () => {
  it("the user takes the target's ability", async () => {
    const { b, me } = await setup();
    b.useMove(me, mv(2));
    expect(me.ability).toBe("t-plain");
  });
});
