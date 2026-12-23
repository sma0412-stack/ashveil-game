import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { Action, BattleCreature } from "../src/battle/battle";
import type { MoveDef, VolatileDef } from "../src/core/types";
import { battle, FIXTURE_DIR, mon } from "./helpers";

// Invented moves and volatiles. Fixture species 1 to 4 have different names; species 2 is Water.
const VOLATILES: VolatileDef[] = [
  { id: "t-hot", name: "Hot", startMessage: "", endMessage: "", duration: 1, endsOnOwnMove: true, contactStatus: "brn" },
  { id: "t-snare", name: "Snare", startMessage: "", endMessage: "", duration: 1, springsOnHit: { categories: ["physical"] } },
];
const hit = (id: string, o: Partial<MoveDef>): Partial<MoveDef> =>
  ({ id, type: "Normal", category: "physical", power: 20, accuracy: null, target: "normal", flags: [], onHitEffects: [], ...o });
const MOVES: Partial<MoveDef>[] = [
  hit("t-focus", { power: 60, priority: -3, preTurn: { message: "{name} is focusing!" }, failsIfHit: { message: "{name} lost focus!" } }),
  hit("t-heat", { priority: -3, preTurn: { volatile: "t-hot", message: "{name} heats up!" } }),
  hit("t-snare", { category: "special", priority: -3, preTurn: { volatile: "t-snare" }, needsSprung: { message: "{name}'s snare failed!" } }),
  hit("t-jab", { flags: ["contact"] }),
  hit("t-ray", { category: "special" }),
  { id: "t-wait", category: "status", target: "self", accuracy: null, flags: [], onHitEffects: [] },
];

async function setup(format: "singles" | "doubles" = "singles") {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const v of VOLATILES) data.volatiles.set(v.id, v);
  for (const m of MOVES) data.moves.set(m.id!, { name: m.id, type: "Normal", category: "status", power: 0, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  const moves = ["t-focus", "t-heat", "t-snare", "t-jab", "t-ray", "t-wait"];
  const p0 = format === "singles" ? [mon(data, "1", 50, { moves })] : [mon(data, "1", 50, { moves }), mon(data, "3", 50, { moves })];
  const p1 = format === "singles" ? [mon(data, "2", 50, { moves })] : [mon(data, "2", 50, { moves }), mon(data, "4", 50, { moves })];
  const b = battle(data, p0, p1, { format }, new ScriptedRng([], 0.5));
  return { b, mine: b.sides[0].active as BattleCreature[], foes: b.sides[1].active as BattleCreature[] };
}
const M = (id: string) => ["t-focus", "t-heat", "t-snare", "t-jab", "t-ray", "t-wait"].indexOf(id);
const act = (slot: number, id: string, target?: { side: 0 | 1; slot: number }): Action => ({ kind: "move", slot, moveIndex: M(id), target });

describe("moves that set up before the turn", () => {
  it("a focusing move announces itself first and fails if the user is hit before it acts", async () => {
    const { b, mine, foes } = await setup();
    const start = b.log.length;
    b.runTurn([act(0, "t-focus")], [act(0, "t-jab")]);
    const turn = b.log.slice(start);
    expect(turn.indexOf(`${mine[0].name} is focusing!`)).toBeLessThan(turn.findIndex((l) => l.includes("used t-jab")));
    expect(turn).toContain(`${mine[0].name} lost focus!`);
    const hp = foes[0].hp;
    b.runTurn([act(0, "t-focus")], [act(0, "t-wait")]);
    expect(foes[0].hp).toBeLessThan(hp);
  });

  it("a heated user burns a foe that makes contact before it moves", async () => {
    const { b, foes } = await setup();
    b.runTurn([act(0, "t-heat")], [act(0, "t-jab")]);
    expect(foes[0].status).toBe("brn");
  });

  it("a heated user does not burn a foe whose move makes no contact", async () => {
    const { b, foes } = await setup();
    b.runTurn([act(0, "t-heat")], [act(0, "t-ray")]);
    expect(foes[0].status).toBeNull();
  });

  it("a snare fails unless a physical hit set it off", async () => {
    const { b, mine } = await setup();
    b.runTurn([act(0, "t-snare")], [act(0, "t-ray")]);
    expect(b.log).toContain(`${mine[0].name}'s snare failed!`);
  });

  it("a snare set off by a physical hit acts at once, ahead of slower creatures", async () => {
    const { b, mine, foes } = await setup("doubles");
    mine[0].stats.spe = 10; mine[1].stats.spe = 50; foes[0].stats.spe = 100; foes[1].stats.spe = 40;
    const start = b.log.length;
    // snare (priority -3) would normally go last; the fast foe's jab sets it off
    b.runTurn([act(0, "t-snare"), act(1, "t-wait")], [act(0, "t-jab", { side: 0, slot: 0 }), act(1, "t-wait")]);
    const used = b.log.slice(start).filter((l) => l.includes(" used "));
    expect(used[0]).toContain(`${foes[0].name} used t-jab`);
    expect(used[1]).toContain(`${mine[0].name} used t-snare`);
  });
});
