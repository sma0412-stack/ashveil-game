import { describe, expect, it } from "vitest";
import { active, battle, fixtureData, mon } from "./helpers";

describe("experience", () => {
  it("goes in full to every creature that faced the foe, even if it switched out", async () => {
    const data = await fixtureData();
    const a = mon(data, "2", 20), b = mon(data, "3", 20);
    const bt = battle(data, [a, b], [mon(data, "4", 10)], { wild: true });
    bt.doSwitch(bt.sides[0], 0, 1); // the first creature faced the foe, then left
    const before = [a.exp, b.exp];
    const foe = active(bt, 1);
    foe.ref.hp = 0;
    bt.onFaint(foe);
    expect(a.exp - before[0]).toBeGreaterThan(0);
    expect(a.exp - before[0]).toBe(b.exp - before[1]);
  });

  it("gives the rest of the party half with Exp. Share, and nothing without it", async () => {
    const data = await fixtureData();
    for (const share of [true, false]) {
      const a = mon(data, "2", 20), b = mon(data, "3", 20);
      const bt = battle(data, [a, b], [mon(data, "4", 10)], { wild: true, expShare: share });
      const before = [a.exp, b.exp];
      const foe = active(bt, 1);
      foe.ref.hp = 0;
      bt.onFaint(foe);
      const full = a.exp - before[0], bench = b.exp - before[1];
      expect(full).toBeGreaterThan(0);
      expect(bench).toBe(share ? Math.floor(full / 2) : 0);
    }
  });
});
