import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented move-calling moves over the fixture moves (1 Fire special 60, 7 Normal physical 40).
const caller = (id: string, callsMove: MoveDef["callsMove"]): Partial<MoveDef> =>
  ({ id, category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [], callsMove });
const MOVES: Partial<MoveDef>[] = [
  caller("t-wave", { from: "any", requireFlag: "t-callable", message: "{name} waved up {move}!" }),
  caller("t-mumble", { from: "ownMoves", excludeFlag: "t-nocall", whileAsleep: true }),
  caller("t-echo", { from: "lastUsed" }),
  { ...caller("t-mirror", { from: "targetLast" }), target: "normal" },
  caller("t-borrow", { from: "party" }),
];

async function duel(rng = new ScriptedRng([], 0)) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "self", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  // only the Fire move may be waved up
  const fire = data.moves.get("1")!;
  data.moves.set("1", { ...fire, flags: [...fire.flags, "t-callable"] });
  const b = battle(data, [mon(data, "2", 50, { moves: ["7"], ability: "steady" }), mon(data, "3", 50, { moves: ["1"], ability: "steady" })],
    [mon(data, "3", 50, { moves: ["7"], ability: "steady" })], {}, rng);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
const use = (b: Awaited<ReturnType<typeof duel>>["b"], side: 0 | 1, id: string) => {
  const c = active(b, side);
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot: 0, moveIndex: i });
};

describe("move-calling moves", () => {
  it("a random caller picks from moves with its flag and uses it on a foe", async () => {
    const { b, me, foe } = await duel();
    const hp = foe.hp;
    use(b, 0, "t-wave");
    expect(b.log).toContain(`${me.name} waved up Ember Lash!`);
    expect(b.log).toContain(`${me.name} used Ember Lash!`);
    expect(foe.hp).toBeLessThan(hp);
    expect(me.ref.moves.find((m) => m.id === "t-wave")!.pp).toBe(9); // the caller's PP is paid
  });

  it("an own-move caller works only while asleep, and skips excluded moves", async () => {
    const { data, b, me, foe } = await duel();
    use(b, 0, "t-mumble");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
    me.status = "slp"; me.sleepTurns = 2;
    const hp = foe.hp;
    use(b, 0, "t-mumble");
    expect(b.log).toContain(`${me.name} is fast asleep.`);
    expect(foe.hp).toBeLessThan(hp); // called its Normal move
    const tackle = data.moves.get("7")!;
    data.moves.set("7", { ...tackle, flags: [...tackle.flags, "t-nocall"] });
    use(b, 0, "t-mumble");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });

  it("copies the last move anyone used, and the target's last move", async () => {
    const { b, me, foe } = await duel();
    use(b, 0, "t-echo");
    expect(b.log[b.log.length - 1]).toBe("But it failed!"); // nothing used yet
    use(b, 1, "7");
    let hp = foe.hp;
    use(b, 0, "t-echo");
    expect(foe.hp).toBeLessThan(hp);
    hp = foe.hp;
    use(b, 0, "t-mirror");
    expect(foe.hp).toBeLessThan(hp);
    expect(b.lastMoveUsedId).toBe("7");
    expect(me.lastMoveId).toBe("t-mirror");
  });

  it("borrows a move from a party member", async () => {
    const { b, me, foe } = await duel();
    const hp = foe.hp;
    use(b, 0, "t-borrow");
    expect(b.log).toContain(`${me.name} used Ember Lash!`);
    expect(foe.hp).toBeLessThan(hp);
  });
});
