import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented volatiles and moves. Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth.
// Fixture moves: 1 Fire special 60, 4 Earth physical 80, 7 Normal physical 40.
const VOLATILES: VolatileDef[] = [
  { id: "spark", name: "Spark", endMessage: "", powerBoost: { types: ["Fire"], multiplier: 2, consumedOnUse: true } },
  { id: "cheer", name: "Cheer", startMessage: "{source} cheers on {name}!", endMessage: "", duration: 1, powerBoost: { multiplier: 1.5 } },
  { id: "float", name: "Float", endMessage: "{name} came down!", duration: 5, airborne: true },
  { id: "mirror", name: "Mirror", endMessage: "", duration: 1, reflectsStatusMoves: true },
  { id: "keen", name: "Keen", endMessage: "", duration: 2, critStage: 3 },
];
const status = (id: string, effects: MoveDef["onHitEffects"], o: Partial<MoveDef> = {}): Partial<MoveDef> =>
  ({ id, category: "status", target: "self", accuracy: null, flags: [], onHitEffects: effects, ...o });
const MOVES: Partial<MoveDef>[] = [
  status("spark-up", [{ type: "volatile", volatile: "spark" }]),
  status("cheer-on", [{ type: "volatile", volatile: "cheer" }], { target: "ally", priority: 5 }),
  status("float-up", [{ type: "volatile", volatile: "float" }]),
  status("mirror-up", [{ type: "volatile", volatile: "mirror" }], { priority: 4 }),
  status("keen-up", [{ type: "volatile", volatile: "keen" }]),
  status("hope", [{ type: "delayedHeal", turns: 2, percent: 0.5 }]),
  status("singe", [{ type: "status", status: "brn" }], { target: "normal", flags: ["protect", "reflectable"] }),
];

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  return data;
}
async function duel(o: { foe?: string; rng?: ScriptedRng; format?: "singles" | "doubles" } = {}) {
  const data = await setup();
  const mk = (s: string) => mon(data, s, 50, { moves: ["7", "1", "4"] });
  const b = o.format === "doubles"
    ? battle(data, [mk("1"), mk("1")], [mk(o.foe ?? "2"), mk(o.foe ?? "2")], { format: "doubles" }, o.rng ?? new ScriptedRng([], 0.999))
    : battle(data, [mk("1"), mk("2")], [mk(o.foe ?? "2")], {}, o.rng ?? new ScriptedRng([], 0.999));
  return { data, b, me: active(b, 0), foe: active(b, 1) };
}
type B = Awaited<ReturnType<typeof duel>>["b"];
const use = (b: B, side: 0 | 1, id: string, slot = 0, target?: { side: 0 | 1; slot: number }) => {
  const c = b.sides[side].active[slot]!;
  let i = c.ref.moves.findIndex((m) => m.id === id);
  if (i < 0) { c.ref.moves.push({ id, pp: 10, maxPp: 10 }); i = c.ref.moves.length - 1; }
  b.useMove(c, { kind: "move", slot, moveIndex: i, target } as never);
};
const damageOf = async (prep: (b: B) => void, move: string) => {
  const { b, foe } = await duel({ foe: "2" }); // resists Fire, so a doubled hit does not knock it out
  prep(b);
  const before = foe.hp;
  use(b, 0, move);
  return { dealt: before - foe.hp, b };
};

describe("support volatiles", () => {
  it("a type power boost doubles the next move of that type and is used up by it", async () => {
    const plain = await damageOf(() => {}, "1");
    const boosted = await damageOf((b) => use(b, 0, "spark-up"), "1");
    expect(boosted.dealt).toBeGreaterThan(plain.dealt * 1.8);
    expect(active(boosted.b, 0).volatiles.has("spark")).toBe(false);
  });

  it("a move of another type neither gains the boost nor uses it up", async () => {
    const plain = await damageOf(() => {}, "7");
    const boosted = await damageOf((b) => use(b, 0, "spark-up"), "7");
    expect(boosted.dealt).toBe(plain.dealt);
    expect(active(boosted.b, 0).volatiles.has("spark")).toBe(true);
  });

  it("an ally-targeted boost powers up the partner's move and fails with no partner", async () => {
    const { b } = await duel({ format: "doubles", foe: "3" });
    const foe = b.sides[1].active[0]!;
    use(b, 0, "cheer-on", 0, { side: 0, slot: 1 });
    expect(b.log.some((l) => l.includes("cheers on"))).toBe(true);
    const before = foe.hp;
    use(b, 0, "7", 1, { side: 1, slot: 0 });
    const helped = before - foe.hp;
    const { b: b2 } = await duel({ format: "doubles", foe: "3" });
    const foe2 = b2.sides[1].active[0]!, before2 = foe2.hp;
    use(b2, 0, "7", 1, { side: 1, slot: 0 });
    expect(helped).toBeGreaterThan((before2 - foe2.hp) * 1.4);
    const single = await duel();
    use(single.b, 0, "cheer-on");
    expect(single.b.log).toContain("But it failed!");
  });

  it("an airborne volatile dodges ground moves until it ends", async () => {
    const { b, me } = await duel();
    use(b, 0, "float-up");
    const hp = me.hp;
    use(b, 1, "4");
    expect(me.hp).toBe(hp);
    expect(b.isGrounded(me)).toBe(false);
  });

  it("a reflecting volatile bounces a status move without naming an ability", async () => {
    const { b, me, foe } = await duel({ foe: "3" });
    use(b, 0, "mirror-up");
    use(b, 1, "singe");
    expect(me.status).toBeNull();
    expect(foe.status).toBe("brn");
    expect(b.log.some((l) => l.startsWith(`${me.name} bounced the singe back!`))).toBe(true);
  });

  it("a crit-stage volatile of 3 makes every hit critical", async () => {
    const { b } = await duel();
    use(b, 0, "keen-up");
    use(b, 0, "7");
    expect(b.log).toContain("A critical hit!");
  });

  it("a delayed heal lands at the end of the next turn on whoever holds the spot", async () => {
    const { b, me } = await duel();
    me.hp = 10;
    use(b, 0, "hope");
    b.landWishes();
    expect(me.hp).toBe(10);
    b.landWishes();
    expect(me.hp).toBe(10 + Math.floor(me.maxHp / 2));
    expect(b.log).toContain(`${me.name}'s wish came true!`);
    use(b, 0, "hope");
    use(b, 0, "hope");
    expect(b.log[b.log.length - 1]).toBe("But it failed!");
  });
});
