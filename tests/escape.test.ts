import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { active, battle, fixtureData, mon } from "./helpers";
import { at, lab, turn, use } from "./lab";

describe("running from wild battles", () => {
  it("a slower creature escapes on floor(speed*128/foeSpeed) + 30 per earlier attempt, against a 0-255 roll", async () => {
    const data = await fixtureData();
    const rng = new ScriptedRng([0.99, 0.99, 0.99], 0.99);
    const b = battle(data, [mon(data, "4", 20)], [mon(data, "5", 60)], { wild: true }, rng);
    const me = active(b, 0), foe = active(b, 1);
    expect(b.speed(me)).toBeLessThan(b.speed(foe));
    const base = Math.floor((b.speed(me) * 128) / b.speed(foe));
    // roll 253 (0.99 * 256): escapes once the odds pass it
    const attemptsNeeded = Math.max(1, Math.ceil((254 - base) / 30) + 1);
    let tries = 0;
    while (!b.fled && tries < 20) { b.tryRun(me); tries++; }
    expect(b.fled).toBe(true);
    expect(tries).toBe(Math.min(attemptsNeeded, Math.ceil((256 - base) / 30) + 1));
  });

  it("the faster creature always escapes, and trainers can't be run from", async () => {
    const data = await fixtureData();
    const w = battle(data, [mon(data, "5", 60)], [mon(data, "4", 20)], { wild: true }, new ScriptedRng([], 0.99));
    w.tryRun(active(w, 0));
    expect(w.fled).toBe(true);
    const t = battle(data, [mon(data, "5", 60)], [mon(data, "4", 20)], {}, new ScriptedRng([], 0));
    t.tryRun(active(t, 0));
    expect(t.fled).toBe(false);
  });
});

// Fixture species: 1 Fire "Emberkit" (Speed 65), 4 Stone/Earth "Pebblor" (30), 5 Normal/Air "Galewing" (60).
describe("running instead of sending somebody out", async () => {
  const l = await lab();
  const downed = (speciesId: string, o: { luck?: number; foes?: string[]; options?: object } = {}) => {
    const foes = (o.foes ?? ["5"]).map((s) => l.one(s, ["hit"], { level: 60 }));
    const mine = [l.one(speciesId, ["idle"]), l.one("4", ["idle"]), l.one("3", ["idle"])];
    const b = (foes.length > 1 ? l.doubles : l.singles)(foes.length > 1 ? mine : mine.slice(0, 2), foes, { wild: true, rng: new ScriptedRng([], o.luck ?? 0.5), ...o.options });
    active(b, 0).hp = 1;
    turn(b, [use(0), ...(foes.length > 1 ? [use(0, 1)] : [])], foes.map((_, i) => use(0, i, at(0, 0))));
    return b;
  };

  it("works out by the same odds, once for each that goes down", () => {
    const quick = downed("1", { foes: ["4"] });
    expect([quick.pendingReplacements(0), quick.canRunInstead(0)]).toEqual([[0], true]);
    quick.runInstead(0);
    expect([quick.fled, quick.ended, quick.log.at(-1)]).toEqual([true, true, "Got away safely!"]);

    const slow = downed("4", { luck: 0.99 });
    slow.runInstead(0);
    expect([slow.fled, slow.log.at(-1), slow.canRunInstead(0), slow.pendingReplacements(0), slow.runAttempts]).toEqual([false, "Couldn't get away!", false, [0], 0]);
    expect(() => slow.runInstead(0)).toThrow();
    slow.replace(0, 0, 1);
    active(slow, 0).hp = 1;
    expect(slow.canRunInstead(0)).toBe(false); // nobody is down
  });
  it("not from trainers or bosses", () => {
    expect(downed("1", { options: { wild: false } }).canRunInstead(0)).toBe(false);
    expect(downed("1", { options: { foeBosses: [{ id: "x", shields: 1 }] } }).canRunInstead(0)).toBe(false);
  });
  it("against two wild creatures the faster one counts", () => {
    const b = downed("1", { foes: ["4", "5"], luck: 0.99 });
    expect(b.speed(b.sides[1].active[1]!)).toBeGreaterThan(b.speed(b.sides[1].active[0]!));
    b.runInstead(0);
    expect(b.fled).toBe(false);
  });
});

describe("an item that makes wild creatures stronger", async () => {
  const l = await lab({ items: { prism: { wildEntry: { stats: { atk: 2, spe: 2 }, message: "{name} shines!" } } } });
  const met = (wild: boolean, ability?: string) => {
    const b = l.singles([l.one("1", ["idle"], { item: "prism" })], [l.one("2", ["idle"], { item: "prism", ability })], { wild });
    return { mine: active(b, 0).boosts, foe: active(b, 1).boosts, lines: b.log.filter((x) => x.includes("shines") || x.includes("rose")) };
  };
  it("raises its stats as it comes in, told by one line", () => {
    const { mine, foe, lines } = met(true);
    expect([foe.atk, foe.spe, foe.def, mine.atk]).toEqual([2, 2, 0, 0]);
    expect(lines).toEqual(["Foe Rillfin shines!"]);
  });
  it("does nothing for a trainer's creature", () => expect(met(false)).toMatchObject({ foe: { atk: 0, spe: 0 }, lines: [] }));
});
