import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves built from the generic effects. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
// Fixture abilities: steady (no hooks), rain-call (switch-in weather), fracture-shift (made unreplaceable here).
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("t-give", [{ type: "setAbility", ability: "steady" }]),
  status("t-entrain", [{ type: "setAbility", mode: "giveUsers" }]),
  status("t-mimicry", [{ type: "setAbility", mode: "copyTarget" }]),
  status("t-trade", [{ type: "setAbility", mode: "swap" }]),
  status("t-drench", [{ type: "setTypes", types: ["Water"] }]),
  status("t-curse", [{ type: "setTypes", addType: "Grass" }]),
  status("t-mirror-type", [{ type: "setTypes", copyTarget: true }]),
  status("t-convert", [{ type: "setTypes", fromFirstMove: true }], { target: "self" }),
  status("t-chime", [{ type: "cureTeam", message: "Chime!" }], { target: "allySide" }),
  status("t-drum", [{ type: "stat", target: "self", stats: { atk: 12 }, hpCost: 0.5, message: "{name} drummed!" }], { target: "self" }),
  status("t-poke", [{ type: "randomStat", stats: ["atk", "def"], amount: 2 }], { target: "self" }),
  status("t-swap-guard", [{ type: "swapBoosts", stats: ["def", "spd"] }]),
  status("t-copy", [{ type: "copyBoosts" }]),
  status("t-flip", [{ type: "invertBoosts" }]),
  status("t-split", [{ type: "splitStats", stats: ["def", "spd"] }]),
  status("t-speed-swap", [{ type: "swapStats", stats: ["spe"] }]),
  status("t-trick", [{ type: "swapStats", own: ["atk", "def"] }], { target: "self" }),
  status("t-pain", [{ type: "splitHp" }]),
];

async function duel(mine = "1", foe = "2") {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  data.abilities.get("fracture-shift")!.hooks.cantBeReplaced = true;
  const b = battle(data, [mon(data, mine, 50, { moves: ["1", "7"], ability: "steady" }), mon(data, "3", 50)],
    [mon(data, foe, 50, { moves: ["7"], ability: foe === "4" ? "fracture-shift" : "rain-call" })], {}, new ScriptedRng([], 0.999));
  return { b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};
const last = (b: { log: string[] }) => b.log[b.log.length - 1];

describe("ability-changing effects", () => {
  it("give, copy, entrain and swap move abilities around and revert on switching out", async () => {
    const { b, me, foe } = await duel();
    use(b, 0, "t-give");
    expect(foe.ability).toBe("steady");
    use(b, 0, "t-give");
    expect(last(b)).toBe("But it failed!"); // already has it
    foe.ability = "rain-call";
    use(b, 0, "t-mimicry");
    expect(me.ability).toBe("rain-call");
    expect(b.weather?.id).toBeDefined(); // the copied ability's entry effect ran
    me.ability = "steady";
    use(b, 0, "t-trade");
    expect([me.ability, foe.ability]).toEqual(["rain-call", "steady"]);
    b.doSwitch(b.sides[0], 0, 1);
    expect(me.ability).toBe("steady");
  });

  it("an unreplaceable ability refuses to be overwritten, and one that can't be swapped refuses that", async () => {
    const { b, me, foe } = await duel("1", "4");
    for (const m of ["t-give", "t-entrain"]) {
      use(b, 0, m);
      expect(last(b)).toBe("But it failed!");
    }
    expect(foe.ability).toBe("fracture-shift");
    const hooks = b.data.abilities.get("fracture-shift")!.hooks;
    hooks.cantBeSwapped = true;
    use(b, 0, "t-trade");
    expect([last(b), foe.ability]).toEqual(["But it failed!", "fracture-shift"]);
    // the two rules are separate: some abilities can change hands but not be written over
    hooks.cantBeSwapped = false;
    use(b, 0, "t-trade");
    expect([me.ability, foe.ability]).toEqual(["fracture-shift", "steady"]);
  });
});

describe("type-changing effects", () => {
  it("set, add, copy and convert types; a Terastallized target refuses", async () => {
    const { b, me, foe } = await duel("1", "3");
    use(b, 0, "t-drench");
    expect(foe.types).toEqual(["Water"]);
    use(b, 0, "t-curse");
    expect(foe.types).toEqual(["Water", "Grass"]);
    use(b, 0, "t-mirror-type");
    expect(me.types).toEqual(["Water", "Grass"]);
    use(b, 0, "t-convert"); // first move is the Fire move
    expect(me.types).toEqual(["Fire"]);
    foe.terastallized = "Stone";
    use(b, 0, "t-drench");
    expect(last(b)).toBe("But it failed!");
  });
});

describe("team and stat effects", () => {
  it("cures the whole side, including the bench", async () => {
    const { b, me } = await duel();
    me.status = "brn";
    b.sides[0].party[1].status = "psn";
    use(b, 0, "t-chime");
    expect(b.log).toContain("Chime!");
    expect(me.status).toBeNull();
    expect(b.sides[0].party[1].status).toBeNull();
  });

  it("an HP-cost boost pays half, maxes the stat, and fails at half HP or less", async () => {
    const { b, me } = await duel();
    const hp = me.hp;
    use(b, 0, "t-drum");
    expect(me.hp).toBe(hp - Math.floor(me.maxHp / 2));
    expect(me.boosts.atk).toBe(6);
    expect(last(b)).toBe(`${me.name} drummed!`);
    me.boosts.atk = 0;
    me.hp = Math.floor(me.maxHp / 2);
    use(b, 0, "t-drum");
    expect(last(b)).toBe("But it failed!");
    expect(me.boosts.atk).toBe(0);
  });

  it("a random-stat boost skips maxed stats", async () => {
    const { b, me } = await duel();
    me.boosts.atk = 6;
    use(b, 0, "t-poke");
    expect(me.boosts.def).toBe(2);
  });

  it("swaps, copies and reverses stat stages", async () => {
    const { b, me, foe } = await duel();
    me.boosts.def = 2; foe.boosts.spd = -1; foe.boosts.atk = 3;
    use(b, 0, "t-swap-guard");
    expect([me.boosts.def, me.boosts.spd, foe.boosts.def, foe.boosts.spd]).toEqual([0, -1, 2, 0]);
    expect(me.boosts.atk).toBe(0); // not in the list
    use(b, 0, "t-copy");
    expect(me.boosts).toEqual(foe.boosts);
    use(b, 0, "t-flip");
    expect(foe.boosts.atk).toBe(-3);
    expect(foe.boosts.def).toBe(-2);
  });

  it("splits and swaps raw stats until the creature switches out", async () => {
    const { b, me, foe } = await duel("1", "4");
    const myDef = me.stats.def, avg = Math.floor((me.stats.def + foe.stats.def) / 2);
    use(b, 0, "t-split");
    expect(me.stats.def).toBe(avg);
    expect(foe.stats.def).toBe(avg);
    const [mySpe, foeSpe] = [me.stats.spe, foe.stats.spe];
    use(b, 0, "t-speed-swap");
    expect([me.stats.spe, foe.stats.spe]).toEqual([foeSpe, mySpe]);
    const [atk, def] = [me.stats.atk, me.stats.def];
    use(b, 0, "t-trick");
    expect([me.stats.atk, me.stats.def]).toEqual([def, atk]);
    const hp = me.hp;
    b.doSwitch(b.sides[0], 0, 1);
    expect(me.stats.def).toBe(myDef);
    expect(me.stats.spe).toBe(mySpe);
    expect(me.hp).toBe(hp);
  });

  it("splits HP evenly between user and target", async () => {
    const { b, me, foe } = await duel();
    me.hp = 10;
    const avg = Math.floor((10 + foe.hp) / 2);
    use(b, 0, "t-pain");
    expect([me.hp, foe.hp]).toEqual([avg, avg]);
    expect(last(b)).toBe("The battlers shared their pain!");
  });
});
