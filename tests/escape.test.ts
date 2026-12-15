import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { active, battle, fixtureData, mon } from "./helpers";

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
