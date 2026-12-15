import { describe, expect, it } from "vitest";
import { calcStats } from "../src/core/creature";
import { fixtureData, mon } from "./helpers";

describe("nature mints", () => {
  it("stats follow the mint's nature while the creature keeps its own", async () => {
    const data = await fixtureData();
    const own = data.getNature("brave"), other = data.getNature("modest"); // fixture: +Atk -Spe, +SpA -Atk
    const c = mon(data, "1", 50, { nature: own.id });
    const before = calcStats(data, c);
    c.mintNature = other.id;
    const after = calcStats(data, c);
    expect(c.nature).toBe(own.id);
    expect(after[other.plus!]).toBeGreaterThan(before[other.plus!]);
    expect(after[own.plus!]).toBeLessThan(before[own.plus!]);
    expect(after.hp).toBe(before.hp);
    // the same creature with that nature from birth has the same stats
    expect(after).toEqual(calcStats(data, mon(data, "1", 50, { nature: other.id })));
  });

  it("the real data has the 21 mints and none is for sale or placed in the world", async () => {
    const { loadGameDataFromDir } = await import("../src/core/nodeReader");
    const data = await loadGameDataFromDir("data");
    const mints = [...data.items.values()].filter((it) => it.mint);
    expect(mints.length).toBe(21);
    for (const m of mints) {
      expect(data.natures.has(m.mint!.nature)).toBe(true);
      expect(m.price ?? 0).toBe(0);
    }
    const stock = JSON.stringify(data.progression.shops ?? {}), world = JSON.stringify(data.world);
    for (const m of mints) { expect(stock).not.toContain(`"${m.id}"`); expect(world).not.toContain(`"${m.id}"`); }
  });
});
