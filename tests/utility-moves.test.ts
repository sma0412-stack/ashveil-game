import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented volatiles and moves. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
// Fixture type chart: Earth moves don't affect Air; moves 1 Fire special 60, 4 Earth physical 80, 7 Normal physical 40.
const VOLATILES: VolatileDef[] = [
  { id: "t-expose", name: "Expose", endMessage: "", negateImmunities: { Earth: ["Air"] }, ignoresEvasion: true },
  { id: "t-target", name: "Target", endMessage: "", duration: 2, sureHitAgainst: true },
  { id: "t-squeeze", name: "Squeeze", endMessage: "", trapsHolder: true, endsWhenSourceLeaves: true, residualStats: { def: -1 } },
  { id: "t-hush", name: "Hush", endMessage: "", suppressesAbility: true },
  { id: "t-zap", name: "Zap", endMessage: "", duration: 1, forceMoveType: "Water" },
  { id: "t-bond", name: "Bond", endMessage: "", endsOnOwnMove: true, faintTakesAttacker: true },
  { id: "t-hex", name: "Hex", startMessage: "{source} hexed {name}!", endMessage: "", residual: { damagePercent: 0.25 } },
];
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("t-expose", [{ type: "volatile", volatile: "t-expose" }]),
  status("t-target", [{ type: "volatile", volatile: "t-target" }]),
  status("t-squeeze", [{ type: "volatile", volatile: "t-squeeze" }]),
  status("t-hush", [{ type: "volatile", volatile: "t-hush" }]),
  status("t-zap", [{ type: "volatile", volatile: "t-zap" }]),
  status("t-bond", [{ type: "volatile", volatile: "t-bond" }], { target: "self" }),
  status("t-hex", [
    { type: "stat", target: "self", stats: { atk: 1 }, notUserTypes: ["Fire"] },
    { type: "volatile", volatile: "t-hex", toFoe: true, hpCost: 0.5, userTypes: ["Fire"] },
  ], { target: "self" }),
  status("t-mend", [{ type: "cureStatus", statuses: ["brn", "psn"] }], { target: "self" }),
  status("t-shift", [{ type: "transferStatus" }]),
  status("t-sap-pp", [{ type: "reducePp", amount: 4 }]),
  status("t-charm", [{ type: "setSideCondition", condition: "t-charm" }], { target: "allySide" }),
  { id: "t-miss", type: "Normal", category: "physical", power: 40, accuracy: 1, target: "normal", flags: [], onHitEffects: [] },
  { id: "t-crit", type: "Normal", category: "physical", power: 40, accuracy: null, critRate: 3, target: "normal", flags: [], onHitEffects: [] },
];

async function duel(mine = "1", foe = "2", rng = new ScriptedRng([], 0.5)) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  data.sideConditions.set("t-charm", { id: "t-charm", name: "Charm", defaultTurns: 5, blocksCrits: true } as never);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, mine, 50, { moves: ["1", "4", "7"], ability: "steady" })], [mon(data, foe, 50, { moves: ["7", "1"], ability: "rain-call" })], {}, rng);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};
const last = (b: { log: string[] }) => b.log[b.log.length - 1];

describe("utility volatiles", () => {
  it("an exposing volatile removes a type immunity and ignores raised evasion", async () => {
    const { b, foe } = await duel("1", "2");
    foe.typeOverride = ["Air"];
    expect(b.effectiveness("Earth", foe)).toBe(0);
    use(b, 0, "t-expose");
    expect(b.effectiveness("Earth", foe)).toBe(1);
    foe.boosts.eva = 6;
    expect(b.accuracyCheck(active(b, 0), foe, 100)).toBe(true); // rng 0.5 would miss at +6 evasion
  });

  it("moves aimed at a marked creature always hit", async () => {
    const { b, foe } = await duel();
    const hp = foe.hp;
    use(b, 0, "t-miss");
    expect(foe.hp).toBe(hp);
    use(b, 0, "t-target");
    use(b, 0, "t-miss");
    expect(foe.hp).toBeLessThan(hp);
  });

  it("a squeezing volatile traps and lowers stats each turn, crediting the source", async () => {
    const { b, foe } = await duel();
    use(b, 0, "t-squeeze");
    b.volatileResiduals(foe);
    expect(foe.boosts.def).toBe(-1);
    expect(b.canSwitchOut(foe)).toBe(false);
  });

  it("a suppressing volatile silences the ability; an unreplaceable ability refuses", async () => {
    const { data, b, foe } = await duel();
    expect(foe.hooks.onSwitchIn).toBeDefined();
    use(b, 0, "t-hush");
    expect(foe.hooks).toEqual({});
    data.abilities.get("rain-call")!.hooks.cantBeReplaced = true;
    foe.volatiles.clear();
    use(b, 0, "t-hush");
    expect(last(b)).toBe("But it failed!");
    delete data.abilities.get("rain-call")!.hooks.cantBeReplaced;
  });

  it("a type-forcing volatile changes the holder's move type", async () => {
    const { b, me } = await duel();
    use(b, 1, "t-zap");
    expect(b.resolveMoveType(me, b.data.getMove("7")).type).toBe("Water");
  });

  it("a bond takes the attacker down, and ends when the holder moves again", async () => {
    const { b, me, foe } = await duel();
    use(b, 0, "t-bond");
    me.hp = 1;
    use(b, 1, "7");
    expect(me.fainted).toBe(true);
    expect(foe.fainted).toBe(true);
    expect(b.log).toContain(`${me.name} took its attacker down with it!`);
    const d2 = await duel();
    use(d2.b, 0, "t-bond");
    use(d2.b, 0, "t-zap"); // moving again ends it
    expect(d2.me.volatiles.has("t-bond")).toBe(false);
  });
});

describe("type-gated and status effects", () => {
  it("user-type filters pick the branch: non-Fire boosts, Fire pays HP and hexes the foe", async () => {
    const water = await duel("2", "3");
    use(water.b, 0, "t-hex");
    expect(water.me.boosts.atk).toBe(1);
    expect(water.foe.volatiles.has("t-hex")).toBe(false);
    const fire = await duel("1", "3");
    const hp = fire.me.hp;
    use(fire.b, 0, "t-hex");
    expect(fire.me.boosts.atk).toBe(0);
    expect(fire.foe.volatiles.has("t-hex")).toBe(true);
    expect(fire.me.hp).toBe(hp - Math.floor(fire.me.maxHp / 2));
    use(fire.b, 0, "t-hex"); // already hexed: no second HP payment
    expect(fire.me.hp).toBe(hp - Math.floor(fire.me.maxHp / 2));
  });

  it("cures only the listed statuses", async () => {
    const { b, me } = await duel();
    me.status = "par"; // not in the list (sleep would wake up before the move)
    use(b, 0, "t-mend");
    expect(me.status).toBe("par");
    expect(last(b)).toBe("But it failed!");
    me.status = "psn";
    use(b, 0, "t-mend");
    expect(me.status).toBeNull();
  });

  it("passes the user's status to the target", async () => {
    const { b, me, foe } = await duel("2", "3");
    me.status = "par";
    use(b, 0, "t-shift");
    expect(foe.status).toBe("par");
    expect(me.status).toBeNull();
    use(b, 0, "t-shift");
    expect(last(b)).toBe("But it failed!");
  });

  it("takes PP from the target's last move", async () => {
    const { b, foe } = await duel();
    use(b, 0, "t-sap-pp");
    expect(last(b)).toBe("But it failed!"); // nothing used yet
    use(b, 1, "7");
    const pp = foe.ref.moves[0].pp;
    use(b, 0, "t-sap-pp");
    expect(foe.ref.moves[0].pp).toBe(pp - 4);
  });

  it("a crit-blocking side condition stops critical hits on that side", async () => {
    const { b, foe } = await duel("1", "2", new ScriptedRng([], 0));
    use(b, 1, "t-charm");
    use(b, 0, "t-crit");
    expect(b.log).not.toContain("A critical hit!");
    expect(foe.hp).toBeLessThan(foe.maxHp);
  });
});
