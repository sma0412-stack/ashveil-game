import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented side conditions, pseudo-weather, volatile and moves. Fixture species: 1 Fire, 2 Water, 3 Grass.
// Fixture moves: 1 Fire special 60, 7 Normal physical 40 with +1 priority.
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "normal", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("t-qguard", [{ type: "setSideCondition", condition: "t-qguard" }], { target: "allySide" }),
  status("t-sguard", [{ type: "setSideCondition", condition: "t-sguard" }], { target: "allySide" }),
  status("t-seal", [{ type: "volatile", volatile: "t-seal" }], { target: "self" }),
  status("t-lock", [{ type: "setPseudo", pseudo: "t-lock" }], { target: "field" }),
  status("t-wish", [{ type: "healingWish", restorePp: true, message: "{name} was restored!" }], { target: "self" }),
  status("t-resist", [{ type: "setTypes", resistTargetLast: true }]),
  status("t-revive", [{ type: "revive", percent: 0.5 }], { target: "self" }),
  status("t-court", [{ type: "swapSides" }], { target: "field" }),
  status("t-poke", [{ type: "status", status: "par" }], { flags: ["protect"] }),
];

async function duel(rng = new ScriptedRng([], 0.999)) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.sideConditions.set("t-qguard", { id: "t-qguard", name: "Quick Ward", defaultTurns: 1, guards: { priority: true }, silentEnd: true } as never);
  data.sideConditions.set("t-sguard", { id: "t-sguard", name: "Status Ward", defaultTurns: 1, guards: { status: true }, silentEnd: true } as never);
  data.pseudo.set("t-lock", { id: "t-lock", name: "Lock", defaultTurns: 2, preventsSwitching: true, noToggle: true });
  data.volatiles.set("t-seal", { id: "t-seal", name: "Seal", endMessage: "", imprisons: true });
  for (const id of ["1", "7"]) { const m = data.moves.get(id)!; data.moves.set(id, { ...m, flags: [...m.flags, "protect"] }); }
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const b = battle(data, [mon(data, "1", 50, { moves: ["7", "1"], ability: "steady" }), mon(data, "2", 50, { moves: ["7"], ability: "steady" })],
    [mon(data, "3", 50, { moves: ["7", "1", "3"], ability: "steady" })], {}, rng);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};
const last = (b: { log: string[] }) => b.log[b.log.length - 1];

describe("side guards", () => {
  it("a priority guard blocks raised-priority moves for the turn and ends silently", async () => {
    const { b, me } = await duel();
    use(b, 0, "t-qguard");
    const hp = me.hp;
    use(b, 1, "7"); // +1 priority
    expect(me.hp).toBe(hp);
    expect(last(b)).toBe(`Quick Ward protected ${me.name}!`);
    use(b, 1, "1"); // normal priority goes through
    expect(me.hp).toBeLessThan(hp);
    const n = b.log.length;
    b.endOfTurn();
    expect(b.sides[0].conditions.has("t-qguard")).toBe(false);
    expect(b.log.slice(n).some((l) => l.includes("Quick Ward"))).toBe(false);
  });

  it("a status guard blocks status moves from foes", async () => {
    const { b, me } = await duel();
    use(b, 0, "t-sguard");
    use(b, 1, "t-poke");
    expect(me.status).toBeNull();
  });
});

describe("sealing, locking and swapping", () => {
  it("foes can't pick or use moves the sealer also knows", async () => {
    const { b, foe } = await duel();
    use(b, 0, "t-seal");
    expect(b.canUseMove(foe, 0)).toEqual({ ok: false, reason: "imprisoned" });
    use(b, 1, "7");
    expect(last(b)).toBe(`${foe.name} can't use its sealed ${b.data.getMove("7").name}!`);
  });

  it("a switch-locking pseudo-weather stops switching and can't be renewed", async () => {
    const { b, me } = await duel();
    use(b, 0, "t-lock");
    expect(b.canSwitchOut(me)).toBe(false);
    use(b, 0, "t-lock");
    expect(b.pseudo.get("t-lock")).toBe(2);
  });

  it("swaps hazards and side conditions between the sides", async () => {
    const { b } = await duel();
    b.sides[0].hazards.set("shards", 1);
    b.sides[1].conditions.set("barrier-veil", 3);
    b.sides[1].conditions.set("t-qguard", 1);
    use(b, 0, "t-court");
    expect(b.sides[1].hazards.get("shards")).toBe(1);
    expect(b.sides[0].conditions.get("barrier-veil")).toBe(3);
    expect(b.sides[1].conditions.has("t-qguard")).toBe(true); // a guard put up this turn stays where it is
    expect(b.sides[0].hazards.size).toBe(0);
    b.sides[1].hazards.clear(); b.sides[0].conditions.clear();
    use(b, 0, "t-court");
    expect(b.log.at(-1)).toBe("But it failed!"); // nothing to swap
  });
});

describe("wishes and revival", () => {
  it("the user faints and the next creature in its place is restored, PP included", async () => {
    const { b, me } = await duel();
    const bench = b.sides[0].party[1];
    bench.hp = 1; bench.status = "brn"; bench.ref.moves[0].pp = 0;
    use(b, 0, "t-wish");
    expect(me.fainted).toBe(true);
    b.doSwitch(b.sides[0], 0, 1);
    expect(bench.hp).toBe(bench.maxHp);
    expect(bench.status).toBeNull();
    expect(bench.ref.moves[0].pp).toBe(bench.ref.moves[0].maxPp);
    expect(b.log).toContain(`${bench.name} was restored!`);
  });

  it("fails with no one to come in", async () => {
    const { b, me } = await duel();
    b.sides[0].party[1].hp = 0;
    use(b, 0, "t-wish");
    expect(last(b)).toBe("But it failed!");
    expect(me.fainted).toBe(false);
  });

  it("revives the first fainted party member to half HP", async () => {
    const { b } = await duel();
    use(b, 0, "t-revive");
    expect(last(b)).toBe("But it failed!");
    const bench = b.sides[0].party[1];
    bench.hp = 0;
    use(b, 0, "t-revive");
    expect(bench.hp).toBe(Math.floor(bench.maxHp / 2));
  });

  it("takes a type that resists the target's last move", async () => {
    const { b, me } = await duel(new ScriptedRng([], 0));
    use(b, 0, "t-resist");
    expect(last(b)).toBe("But it failed!");
    use(b, 1, "1"); // Fire
    use(b, 0, "t-resist");
    expect(b.typeCell("Fire", me.types[0])).toBeLessThan(1);
    expect(me.types).not.toContain("Fire");
  });
});
