import { describe, expect, it } from "vitest";
import { EV_STAT_MAX, EV_TOTAL_MAX, evYieldOf, gainEvs } from "../src/core/creature";
import { battle, fixtureData, mon } from "./helpers";

// Invented fixture yields: species 1 gives 1 Sp. Atk, 3 gives 1 Atk + 1 HP, 4 gives 2 Def.
describe("effort values", () => {
  it("a defeated foe's yield goes to the creature that beat it, wild or trainer", async () => {
    const data = await fixtureData();
    for (const wild of [true, false]) {
      const c = mon(data, "1", 20, { moves: ["1"] });
      const foe = mon(data, "3", 5); foe.hp = 1;
      const b = battle(data, [c], [foe], { wild, levelCap: 100 });
      b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
      expect(c.evs).toMatchObject({ atk: 1, hp: 1, def: 0, spa: 0 });
    }
  });

  it("with Exp. Share the benched creatures earn EVs too; without it they don't", async () => {
    const data = await fixtureData();
    for (const expShare of [true, false]) {
      const lead = mon(data, "1", 20, { moves: ["1"] }), bench = mon(data, "2", 20);
      const foe = mon(data, "4", 5); foe.hp = 1;
      const b = battle(data, [lead, bench], [foe], { wild: true, levelCap: 100, expShare });
      b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
      expect(lead.evs.def).toBe(2);
      expect(bench.evs.def).toBe(expShare ? 2 : 0);
    }
  });

  it("EVs are still earned at the level cap", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 20, { moves: ["1"] });
    const foe = mon(data, "4", 5); foe.hp = 1;
    const b = battle(data, [c], [foe], { wild: true, levelCap: 20 });
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(c.level).toBe(20);
    expect(c.evs.def).toBe(2);
  });

  it("caps at 252 in a stat and 510 in total", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 20);
    c.evs = { hp: 0, atk: 0, def: 251, spa: 0, spd: 0, spe: 0 };
    expect(gainEvs(data, c, { def: 2 })).toEqual({ def: 1 });
    expect(c.evs.def).toBe(EV_STAT_MAX);
    c.evs = { hp: 252, atk: 252, def: 5, spa: 0, spd: 0, spe: 0 };
    expect(gainEvs(data, c, { spa: 3 })).toEqual({ spa: 1 });
    expect(Object.values(c.evs).reduce((a, b) => a + b, 0)).toBe(EV_TOTAL_MAX);
    expect(gainEvs(data, c, { spe: 3 })).toEqual({});
  });

  it("held items: a bonus in one stat, a multiplier on the total", async () => {
    const data = await fixtureData();
    const a = mon(data, "1", 20); a.item = "vigor-band";
    expect(gainEvs(data, a, { atk: 1 })).toEqual({ hp: 8, atk: 1 });
    const b = mon(data, "1", 20); b.item = "effort-brace";
    expect(gainEvs(data, b, { def: 2 })).toEqual({ def: 4 });
  });

  it("a form with no yield of its own uses its base dex species'", async () => {
    const data = await fixtureData();
    const form = { ...data.getSpecies("4"), id: "4-test-form", evYield: undefined, baseDexId: 4 };
    data.species.set(form.id, form);
    expect(evYieldOf(data, "4-test-form")).toEqual({ def: 2 });
    data.species.delete(form.id);
  });
});
