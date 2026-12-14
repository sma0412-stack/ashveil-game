import { describe, expect, it } from "vitest";
import { createCreature, gainExp, maxHp, FRIENDSHIP_PER_LEVEL, friendshipOf } from "../src/core/creature";
import { findEvolution, tryEvolve } from "../src/core/evolution";
import { ScriptedRng } from "../src/core/rng";
import { GameState } from "../src/overworld/gameState";
import { deserializeSave, serializeSave } from "../src/overworld/save";
import { mon } from "./helpers";
import { convertedData } from "./ashveil-helpers";

const { data } = convertedData();

describe("genderLock", () => {
  it("overrides requested and rolled gender", () => {
    for (const r of [0, 0.999]) {
      expect(createCreature(data, { speciesId: "563-enraged", level: 40, rng: new ScriptedRng([], r), gender: "F" }).gender).toBe("M");
      expect(createCreature(data, { speciesId: "563-sorrowful", level: 40, rng: new ScriptedRng([], r) }).gender).toBe("F");
    }
  });
});

describe("evolution methods", () => {
  it("level", () => {
    expect(findEvolution(data, mon(data, "81-ashveil", 29), { kind: "levelUp" })).toBeNull();
    expect(tryEvolve(data, mon(data, "81-ashveil", 30), { kind: "levelUp" })?.to).toBe("82-ashveil");
  });

  it("level_gender picks the branch for the creature's gender", () => {
    expect(tryEvolve(data, mon(data, "562-ashveil", 34, { gender: "M" }), { kind: "levelUp" })?.to).toBe("563-enraged");
    expect(tryEvolve(data, mon(data, "562-ashveil", 34, { gender: "F" }), { kind: "levelUp" })?.to).toBe("563-sorrowful");
    expect(findEvolution(data, mon(data, "562-ashveil", 33, { gender: "M" }), { kind: "levelUp" })).toBeNull();
  });

  it("happiness, with friendship gained on level-up", () => {
    const c = mon(data, "406-ashveil", 10);
    c.friendship = 219;
    expect(findEvolution(data, c, { kind: "levelUp" })).toBeNull();
    gainExp(data, c, 10_000, 100);
    expect(friendshipOf(c)).toBeGreaterThanOrEqual(219 + FRIENDSHIP_PER_LEVEL);
    expect(tryEvolve(data, c, { kind: "levelUp" })?.to).toBe("315-ashveil");
  });

  it("item evolutions need the item, not a level-up, and teach onEvolveMove + level-0 moves once", () => {
    const c = mon(data, "315-ashveil", 40, { moves: ["1", "2"] });
    expect(findEvolution(data, c, { kind: "levelUp" })).toBeNull();
    expect(findEvolution(data, c, { kind: "item", item: "thunder-stone" })).toBeNull();
    const r = tryEvolve(data, c, { kind: "item", item: "shiny-stone" });
    expect(r?.to).toBe("407-ashveil");
    expect(r?.learned).toEqual(["voltaic-snipe"]);
    expect(c.moves.filter((m) => m.id === "voltaic-snipe")).toHaveLength(1);
  });

  it("branching item evolutions", () => {
    expect(tryEvolve(data, mon(data, "169-ashveil", 50), { kind: "item", item: "water-stone" })?.to).toBe("169-ashveil-evo1");
    expect(tryEvolve(data, mon(data, "169-ashveil", 50), { kind: "item", item: "thunder-stone" })?.to).toBe("169-ashveil-evo2");
  });

  it("keeps damage taken and the ability slot (hidden stays hidden)", () => {
    const c = mon(data, "81-ashveil", 30, { ability: "conductor" });
    c.hp -= 10;
    tryEvolve(data, c, { kind: "levelUp" });
    expect(c.hp).toBe(maxHp(data, c) - 10);
    expect(c.ability).toBe("conductor");
    const d = mon(data, "81-ashveil", 30, { ability: "flash-fire" });
    tryEvolve(data, d, { kind: "levelUp" });
    expect(d.ability).toBe("flash-fire");
  });

  it("evolved gender-locked species apply their lock", () => {
    const c = mon(data, "562-ashveil", 34, { gender: "F" });
    tryEvolve(data, c, { kind: "levelUp" });
    expect(c.gender).toBe("F");
    expect(data.getSpecies(c.speciesId).genderLock).toBe("F");
  });
});

describe("friendship persists through save/load", () => {
  it("round-trips, and old saves without the field read as the base value", () => {
    const s = GameState.fresh(data);
    const c = mon(data, "406-ashveil", 10);
    c.friendship = 201;
    s.addCreature(c);
    expect(deserializeSave(serializeSave(s)).d.party[0].friendship).toBe(201);
    delete s.d.party[0].friendship;
    expect(friendshipOf(deserializeSave(serializeSave(s)).d.party[0])).toBe(70);
  });
});
