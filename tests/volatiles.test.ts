import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Volatiles and moves here are invented for the test. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
// Fixture move 7: Normal physical 40, contact, +1 priority; move 1: Fire special 60.
const VOLATILES: VolatileDef[] = [
  { id: "daze", name: "daze", startMessage: "{name} is dazed!", endMessage: "{name} is clear-headed!", duration: 3, countOnMove: true,
    selfHit: { chance: 0.5, power: 40, message: "{name} is dazed!", hitMessage: "It stumbled!" } },
  { id: "wall", name: "Wall", endMessage: "", duration: 1, protect: {} },
  { id: "spines", name: "Spines", endMessage: "", duration: 1, protect: { contact: { damagePercent: 0.125 } } },
  { id: "decoy", name: "Decoy", endMessage: "", substitute: { costPercent: 0.25 } },
  { id: "sap", name: "Sap", endMessage: "", immuneTypes: ["Grass"], residual: { damagePercent: 0.125, drainToSource: true } },
  { id: "coil", name: "coil", duration: 4, trapsHolder: true, endsWhenSourceLeaves: true, residual: { damagePercent: 0.125 } },
  { id: "drowsy", name: "drowsy", endMessage: "", duration: 2, needsNoStatus: true, onEndStatus: "slp" },
  { id: "lockout", name: "lockout", duration: 2, disablesLastMove: true },
];
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: ["protect"], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("daze-ray", [{ type: "volatile", volatile: "daze" }]),
  status("wall-up", [{ type: "volatile", volatile: "wall" }], { target: "self", priority: 4, flags: [] }),
  status("spine-up", [{ type: "volatile", volatile: "spines" }], { target: "self", priority: 4, flags: [] }),
  status("decoy-up", [{ type: "volatile", volatile: "decoy" }], { target: "self", flags: [] }),
  status("sap-seed", [{ type: "volatile", volatile: "sap" }]),
  status("drowse", [{ type: "volatile", volatile: "drowsy" }]),
  status("lock-out", [{ type: "volatile", volatile: "lockout" }]),
  status("singe", [{ type: "status", status: "brn" }]),
  status("nap", [{ type: "rest" }], { target: "self", flags: [] }),
  status("calm", [{ type: "clearAllBoosts" }], { target: "field", flags: [] }),
  status("gust-out", [{ type: "forceSwitch" }], { flags: [] }),
  { id: "coil-hit", type: "Normal", category: "physical", power: 15, accuracy: null, target: "normal", flags: ["protect", "contact"], onHitEffects: [{ type: "volatile", volatile: "coil" }] },
];

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  return data;
}
async function duel(o: { mine?: string[]; foes?: string[]; wild?: boolean; rng?: ScriptedRng } = {}) {
  const data = await setup();
  const p1 = (o.foes ?? ["2"]).map((s) => mon(data, s, 30, { moves: ["7", "1"] }));
  const b = battle(data, [mon(data, "1", 30, { moves: ["7", "1"] }), mon(data, "2", 30, { moves: ["7"] })], p1, { wild: o.wild }, o.rng ?? new ScriptedRng([], 0.999));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  const i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) c.ref.moves.push({ id, pp: 10, maxPp: 10 });
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i < 0 ? c.ref.moves.length - 1 : i });
};

describe("data-defined volatiles", () => {
  it("self-hit confusion: rolls on each move attempt, counts down on attempts, then ends", async () => {
    const { b, me, foe } = await duel({ rng: new ScriptedRng([0.1], 0.999) });
    use(b, 0, "daze-ray");
    expect(foe.volatiles.get("daze")).toBe(3);
    const hpBefore = foe.hp;
    use(b, 1, "7"); // 0.1 < 0.5: hits itself
    expect(b.log).toContain("It stumbled!");
    expect(foe.hp).toBeLessThan(hpBefore);
    expect(foe.volatiles.get("daze")).toBe(2);
    const meBefore = me.hp;
    use(b, 1, "7"); // 0.999: acts
    expect(me.hp).toBeLessThan(meBefore);
    use(b, 1, "7"); // count runs out: snaps out first
    expect(b.log).toContain("Foe " + foe.name.replace("Foe ", "") + " is clear-headed!");
    expect(foe.volatiles.has("daze")).toBe(false);
  });

  it("protect blocks moves with the protect flag; a repeat only works a third of the time", async () => {
    const { b, me, foe } = await duel({ rng: new ScriptedRng([0.5], 0.999) });
    use(b, 1, "wall-up");
    use(b, 0, "coil-hit");
    expect(foe.hp).toBe(foe.maxHp);
    expect(b.log).toContain(`${foe.name} protected itself!`);
    b.endOfTurn();
    expect(foe.volatiles.has("wall")).toBe(false);
    use(b, 1, "wall-up"); // 0.5 >= 1/3: fails
    expect(foe.volatiles.has("wall")).toBe(false);
    expect(foe.protectStreak).toBe(0);
    void me;
  });

  it("a spiky protect hurts an attacker that makes contact", async () => {
    const { b, me } = await duel();
    use(b, 1, "spine-up");
    use(b, 0, "coil-hit");
    expect(me.maxHp - me.hp).toBe(Math.floor(me.maxHp / 8));
  });

  it("a substitute costs a quarter of max HP, takes the hits and blocks status moves", async () => {
    const { b, me, foe } = await duel();
    use(b, 1, "decoy-up");
    const cost = Math.floor(foe.maxHp / 4);
    expect(foe.hp).toBe(foe.maxHp - cost);
    const hp = foe.hp;
    use(b, 0, "singe");
    expect(foe.status).toBeNull();
    use(b, 0, "7");
    expect(foe.hp).toBe(hp);
    expect(b.log).toContain(`The substitute took damage for ${foe.name}!`);
    while (foe.substituteHp > 0) use(b, 0, "1");
    expect(b.log).toContain(`${foe.name}'s substitute faded!`);
    expect(foe.volatiles.has("decoy")).toBe(false);
    void me;
  });

  it("a draining seed moves HP to whoever stands in the setter's place; its listed type is immune", async () => {
    const { b, me, foe } = await duel();
    me.hp = 10;
    use(b, 0, "sap-seed");
    b.endOfTurn();
    expect(foe.maxHp - foe.hp).toBe(Math.floor(foe.maxHp / 8));
    expect(me.hp).toBe(10 + Math.floor(foe.maxHp / 8));
    const grass = await duel({ foes: ["3"] });
    use(grass.b, 0, "sap-seed");
    expect(grass.foe.volatiles.has("sap")).toBe(false);
  });

  it("binding traps the holder and ends when the binder leaves", async () => {
    const { b, me, foe } = await duel();
    use(b, 0, "coil-hit");
    expect(foe.volatiles.has("coil")).toBe(true);
    expect(b.canSwitchOut(foe)).toBe(false);
    b.doSwitch(b.sides[0], 0, 1);
    b.endOfTurn();
    expect(foe.volatiles.has("coil")).toBe(false);
    expect(b.canSwitchOut(foe)).toBe(true);
    void me;
  });

  it("drowsiness turns into sleep at the end of the next turn, and fails on a statused target", async () => {
    const { b, foe } = await duel();
    use(b, 0, "drowse");
    b.endOfTurn();
    expect(foe.status).toBeNull();
    b.endOfTurn();
    expect(foe.status).toBe("slp");
    use(b, 0, "drowse");
    expect(b.log.at(-1)).toBe("But it failed!");
  });

  it("disabling locks out the target's last move", async () => {
    const { b, foe } = await duel();
    use(b, 0, "lock-out");
    expect(b.log.at(-1)).toBe("But it failed!"); // nothing used yet
    use(b, 1, "7");
    use(b, 0, "lock-out");
    expect(foe.disabledMove).toBe("7");
    expect(b.validMoves(foe)).toEqual([1]);
    b.endOfTurn(); b.endOfTurn();
    expect(foe.disabledMove).toBeNull();
  });
});

describe("other status effects", () => {
  it("rest heals fully and sleeps two turns; fails at full HP", async () => {
    const { b, me } = await duel();
    use(b, 0, "nap");
    expect(b.log.at(-1)).toBe("But it failed!");
    me.hp = 5; me.status = "brn";
    use(b, 0, "nap");
    expect(me.hp).toBe(me.maxHp);
    expect(me.status).toBe("slp");
    expect(me.sleepTurns).toBe(2);
  });
  it("clearing boosts resets every active creature", async () => {
    const { b, me, foe } = await duel();
    me.boosts.atk = 2; foe.boosts.def = -3;
    use(b, 0, "calm");
    expect(me.boosts.atk).toBe(0);
    expect(foe.boosts.def).toBe(0);
  });
  it("forcing a switch drags in a benched creature, and ends a wild battle", async () => {
    const t = await duel({ foes: ["2", "4"] });
    use(t.b, 0, "gust-out");
    expect(active(t.b, 1).ref.speciesId).toBe("4");
    const w = await duel({ wild: true });
    use(w.b, 0, "gust-out");
    expect(w.b.ended).toBe(true);
  });
});
