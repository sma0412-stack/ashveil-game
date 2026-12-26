import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GameData } from "../src/core/data";
import { findEvolution } from "../src/core/evolution";
import type { SpeciesDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";
import { lab, order, turn, use } from "./lab";

/** The fixture data with invented forms of species 2, and the stones and crystals for them. */
function withForms() {
  const read = (n: string) => JSON.parse(readFileSync(join(FIXTURE_DIR, `${n}.json`), "utf8"));
  const raw = Object.fromEntries(["species", "moves", "abilities", "items", "fields", "progression", "world", "typechart", "natures", "trainers"].map((n) => [n, read(n)]));
  const two = raw.species.find((s: SpeciesDef) => s.id === "2"), stats = (n: number) => ({ hp: 60, atk: n, def: n, spa: n, spd: n, spe: n });
  const form = (id: string, base: string, more: object = {}) => ({
    id, name: `Rillfin ${id}`, types: ["Water"], baseStats: stats(100), abilities: ["steady"], genderRatio: 0.5, evolutions: [], altForms: [], baseSpecies: base, ...more,
  });
  // the form of a form stands first, so its base doesn't have its learnset yet when its turn comes
  raw.species.push(form("2-frost-mega", "2-frost"), form("2-frost", "2"), form("2-silt", "2", { learnset: [] }), form("2-oath", "2", { requiredMove: "2" }), form("2-dawn", "2"), form("2-dusk", "2"), form("2-blaze", "2"));
  two.altForms = ["2-mega", "2-frost", "2-silt", "2-oath", "2-dawn", "2-dusk", "2-blaze"];
  const z = { ...raw.moves[0], id: "blast", name: "Blast", isZ: true, power: 200, accuracy: null, pp: 1 };
  raw.moves.push(z);
  raw.items.push(
    { id: "twin-stone", name: "Twin Stone", category: "megaStone", megaStone: { baseForm: "2-frost", megaForm: "2-frost-mega", others: [{ baseForm: "2-silt", megaForm: "2-blaze" }], moveSwap: { "1": "2" } } },
    { id: "burst-crystal", name: "Burst Crystal", category: "zCrystal", zCrystal: { from: "1", move: "blast", species: ["2-blaze"] },
      megaStone: { baseForm: "2-dusk", megaForm: "2-blaze", others: [{ baseForm: "2-dawn", megaForm: "2-blaze" }], burst: true } },
  );
  return new GameData(raw as never);
}

describe("forms", () => {
  it("take their base species' learnset if they don't state one", () => {
    const data = withForms(), base = data.getSpecies("2").learnset;
    expect(base.length).toBeGreaterThan(0);
    expect(data.getSpecies("2-frost").learnset).toEqual(base);
    expect(data.getSpecies("2-frost-mega").learnset).toEqual(base);
    expect(data.getSpecies("2-silt").learnset).toEqual([]);
  });

  it("can be bound to natures when a creature evolves", () => {
    const data = withForms(), s = data.getSpecies("2");
    s.evolutions = [{ to: "2-frost", method: "level", level: 20, natures: ["timid", "modest"] }, { to: "2-silt", method: "level", level: 20 }];
    const at = (nature: string) => findEvolution(data, mon(data, "2", 20, { nature }), { kind: "levelUp" })?.to;
    expect(at("modest")).toBe("2-frost");
    expect(at("hardy")).toBe("2-silt");
  });

  it("or to a move it knows and its gender, whatever sets it off", () => {
    const data = withForms(), s = data.getSpecies("2");
    s.evolutions = [{ to: "2-frost", method: "level", level: 1, knows: "2" }, { to: "2-silt", method: "item", item: "twin-stone", gender: "F" }, { to: "2-dawn", method: "item", item: "twin-stone" }];
    const levels = (moves: string[]) => findEvolution(data, mon(data, "2", 20, { moves }), { kind: "levelUp" })?.to;
    expect([levels(["1", "2"]), levels(["1", "3"])]).toEqual(["2-frost", undefined]);
    const stone = (gender: "M" | "F") => findEvolution(data, mon(data, "2", 20, { gender }), { kind: "item", item: "twin-stone" })?.to;
    expect([stone("F"), stone("M")]).toEqual(["2-silt", "2-dawn"]);
  });
});

describe("Mega Evolution", () => {
  const moves = ["1", "3"];
  it("one stone can serve several forms, and turn moves into others", () => {
    const data = withForms();
    for (const [from, to] of [["2-frost", "2-frost-mega"], ["2-silt", "2-blaze"]]) {
      const b = battle(data, [mon(data, from, 50, { moves, item: "twin-stone" })], [mon(data, "3", 50, { moves })]);
      expect(b.canMega(active(b, 0))).toBe(to);
      const pp = active(b, 0).ref.moves[0].pp;
      b.runTurn([{ ...use(1), mega: true }], [use(1)]);
      expect(active(b, 0).formId).toBe(to);
      expect(active(b, 0).ref.moves[0]).toMatchObject({ id: "2", pp });
    }
    const other = battle(data, [mon(data, "2", 50, { moves, item: "twin-stone" })], [mon(data, "3", 50, { moves })]);
    expect(other.canMega(active(other, 0))).toBeNull();
  });

  it("can come from knowing a move, with any item but a Z-Crystal", () => {
    const data = withForms();
    const can = (item?: string, known = ["2"]) => { const b = battle(data, [mon(data, "2", 50, { moves: known, item })], [mon(data, "3", 50, { moves })]); return b.canMega(active(b, 0)); };
    expect(can()).toBe("2-oath");
    expect(can("twin-stone")).toBe("2-oath");
    expect(can("burst-crystal")).toBeNull();
    expect(can(undefined, ["1"])).toBeNull();
  });

  it("whoever its new ability drives out leaves before the moves, also when the player is asked who comes in", async () => {
    const { data, one } = await lab({
      abilities: { frighten: { onSwitchIn: { foeStats: { atk: -1 } } } },
      items: { "bail-pack": { ejectOnStatDrop: true } },
    });
    data.abilities.get("splash-zone")!.hooks = data.abilities.get("frighten")!.hooks; // the Mega's own ability
    const team = () => [one("4", ["hit"], { item: "bail-pack" }), one("5", ["idle"])], evolver = () => [one("2", ["hit"], { item: "rillfin-stone" })];
    const foe = battle(data, evolver(), team());
    const lines = turn(foe, [{ ...use(0), mega: true }], [use(0)]);
    expect(order(lines, "mega evolved", "Attack fell", "Foe Galewing was sent out", "Rillfin used hit")).toEqual([1, 2, 5, 6]);
    expect(lines.join()).not.toContain("Pebblor used");
    const mine = battle(data, team(), evolver(), { asksWhoComesIn: true });
    const first = turn(mine, [use(0)], [{ ...use(0), mega: true }]);
    expect(mine.pendingReplacements(0)).toEqual([0]);
    expect(first.join()).not.toContain(" used ");
    mine.replace(0, 0, 1);
    expect(active(mine, 0).formId).toBe("5");
    expect(mine.log.join()).toContain("used hit");
    expect(mine.log.join()).not.toContain("Pebblor used");
  });

  it("Ultra Burst leaves the side its Mega Evolution, works once, and gives the Z-Move from the next turn on", () => {
    const data = withForms(), burst = (id: string) => mon(data, id, 50, { moves, item: "burst-crystal" });
    const b = battle(data, [burst("2-dusk"), burst("2-dawn"), mon(data, "2-frost", 50, { moves, item: "twin-stone" })], [mon(data, "4", 100, { moves })], { format: "doubles" });
    const [dusk, dawn] = [active(b, 0), active(b, 0, 1)];
    expect(b.canMega(dusk)).toBe("2-blaze");
    expect(b.canZ(dusk, 0)).toBe(false);
    const lines = turn(b, [{ ...use(0), mega: true, z: true }, { ...use(1, 1), mega: true }], [use(1)]);
    expect(lines.filter((l) => l.includes("Ultra Burst"))).toHaveLength(1);
    expect(lines.join()).not.toContain("full power");
    expect([dusk, dawn].map((c) => c.formId).sort()).not.toEqual(["2-blaze", "2-blaze"]);
    expect(b.sides[0].teams[0]).toMatchObject({ burstUsed: true, megaUsed: false, zUsed: false });
    const one = [dusk, dawn].find((c) => c.formId === "2-blaze")!, slot = b.sides[0].active.indexOf(one);
    expect(b.canZ(one, 0)).toBe(true);
    expect(b.canMega(one === dusk ? dawn : dusk)).toBeNull();
    expect(turn(b, [{ ...use(0, slot), z: true }, use(1, 1 - slot)], [use(1)]).join()).toContain("full power");
    expect(b.canMega(b.sides[0].party[2])).toBe("2-frost-mega");
  });
});

describe("a form that a status undoes", () => {
  it("is over once the creature has the status, with the ability that belongs to it, and stays over", async () => {
    const { data, one } = await lab({ moves: { chill: { category: "status", onHitEffects: [{ type: "status", status: "frz" }] } } });
    data.species.get("2-mega")!.undoneBy = { status: "frz", form: "2" };
    const c = one("2-mega", ["idle"]);
    const b = battle(data, [one("1", ["chill"])], [c]);
    const lines = turn(b, [use(0)], [use(0)]);
    expect(order(lines, "is frozen", "changed to Rillfin")).not.toContain(-1);
    const it2 = active(b, 1);
    expect([it2.formId, it2.ability]).toEqual(["2", data.getSpecies("2").abilities[0]]);
    it2.status = null;
    it2.resetOnSwitchOut();
    expect(it2.formId).toBe("2");
  });
});
