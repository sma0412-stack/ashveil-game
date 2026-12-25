import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented two-turn and rampage moves. Fixture species: 1 Fire, 2 Water (sets Downpour on entry), 3 Grass, 4 Stone/Earth, 5 Normal/Air.
const MOVES: Partial<MoveDef>[] = [
  { id: "soar", power: 90, charge: { message: "{name} rose up!", invulnerable: "air" } },
  { id: "sunbeam", power: 120, charge: { message: "{name} gathered light!", skipInWeather: ["downpour"] } },
  { id: "brace-ram", power: 130, charge: { message: "{name} braced!", selfStats: { def: 1 } } },
  { id: "gale", power: 40, hitsInvulnerable: ["air"], powerBoost: [{ when: "targetInvulnerable", tags: ["air"], multiplier: 2 }] },
  { id: "frenzy", power: 120, rampage: true },
  { id: "plain", power: 60 },
  { id: "chill", category: "status", target: "self" },
  { id: "jab", power: 40 },
];
async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  data.items.set("quick-herb", { id: "quick-herb", name: "Quick Herb", category: "held", held: { skipCharge: true } } as never);
  return data;
}
const move = (i = 0) => ({ kind: "move" as const, slot: 0, moveIndex: i });
async function duel(myMoves: string[], foeMoves: string[], o: { foeSpecies?: string; rng?: ScriptedRng } = {}) {
  const data = await setup();
  const b = battle(data, [mon(data, "3", 50, { moves: myMoves })], [mon(data, o.foeSpecies ?? "1", 50, { moves: foeMoves })], {}, o.rng);
  const me = active(b, 0), foe = active(b, 1);
  foe.stats.hp = 999; foe.hp = 999; me.stats.hp = 999; me.hp = 999;
  return { data, b, me, foe };
}

describe("two-turn moves", () => {
  it("charge on turn 1, strike on turn 2 whatever was chosen, PP used once", async () => {
    const { b, me, foe } = await duel(["soar", "plain"], ["chill"]);
    b.runTurn([move(0)], [move()]);
    expect(foe.hp).toBe(999);
    expect(b.log).toContain("Sproutle rose up!");
    expect(me.locked?.moveId).toBe("soar");
    b.runTurn([move(1)], [move()]); // the choice is overridden
    expect(foe.hp).toBeLessThan(999);
    expect(me.locked).toBeNull();
    expect(me.ref.moves[0].pp).toBe(9);
    expect(me.ref.moves[1].pp).toBe(10);
  });
  it("is out of reach while charging, except for moves that can follow it", async () => {
    const { b, me } = await duel(["soar"], ["plain", "gale"]);
    me.stats.spe = 999; // charges before the foe attacks
    b.runTurn([move()], [move(0)]);
    expect(me.hp).toBe(999);
    expect(b.log.some((l) => l.includes("attack missed"))).toBe(true);
    const { b: b2, me: me2 } = await duel(["soar"], ["plain", "gale"]);
    me2.stats.spe = 999;
    const seen: number[] = [];
    const orig = b2.powerOf.bind(b2);
    b2.powerOf = (u, t, m) => { const o = orig(u, t, m); if (m.id === "gale") seen.push(o.mods.reduce((p, x) => p * x, o.power)); return o; };
    b2.runTurn([move()], [move(1)]);
    expect(me2.hp).toBeLessThan(999);
    expect(seen).toEqual([80]);
  });
  it("strikes at once in the listed weather, or with a skipCharge item (used up)", async () => {
    const { b, foe } = await duel(["sunbeam"], ["chill"], { foeSpecies: "2" });
    expect(b.weather?.id).toBe("downpour");
    b.runTurn([move()], [move()]);
    expect(foe.hp).toBeLessThan(999);
    const { b: b2, me: me2, foe: foe2 } = await duel(["soar"], ["chill"]);
    me2.item = "quick-herb";
    b2.runTurn([move()], [move()]);
    expect(foe2.hp).toBeLessThan(999);
    expect(me2.item).toBeNull();
  });
  it("raises stats on the charge turn", async () => {
    const { b, me } = await duel(["brace-ram"], ["chill"]);
    b.runTurn([move()], [move()]);
    expect(me.boosts.def).toBe(1);
  });
  it("is cancelled when the user can't act on the second turn", async () => {
    const { b, me, foe } = await duel(["soar"], ["chill"]);
    b.runTurn([move()], [move()]);
    me.volatiles.set("flinch", 1);
    b.runTurn([move()], [move()]);
    expect(me.locked).toBeNull();
    expect(foe.hp).toBe(999);
  });
});

describe("rampage moves", () => {
  it("locks in for 2 to 3 turns, using PP once, then confuses the user", async () => {
    // The test RNG always rolls 0.999, so the length roll gives 3 turns.
    const { b, me } = await duel(["frenzy", "jab"], ["chill"]);
    b.runTurn([move(0)], [move()]);
    expect(me.locked?.kind).toBe("rampage");
    b.runTurn([move(1)], [move()]); // forced to repeat
    expect(me.ref.moves[0].pp).toBe(9);
    expect(me.ref.moves[1].pp).toBe(10);
    expect(me.locked?.kind).toBe("rampage");
    b.runTurn([move(1)], [move()]);
    expect(me.locked).toBeNull();
    expect(me.volatiles.has("confusion")).toBe(true);
  });
  it("ends without confusion if the hit doesn't land", async () => {
    const { b, me, foe } = await duel(["frenzy"], ["chill"]);
    b.runTurn([move()], [move()]);
    foe.locked = { moveId: "chill", kind: "charge", turns: 1, invulnerable: "air" }; // out of reach this turn
    me.stats.spe = 999;
    b.runTurn([move()], [move()]);
    expect(me.locked).toBeNull();
    expect(me.volatiles.has("confusion")).toBe(false);
  });
});
