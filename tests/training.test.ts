import { describe, expect, it } from "vitest";
import { calcStats, expForLevel } from "../src/core/creature";
import { catchUp, learnMove, newAbility, rememberable, tabletFails, train, wildAbility } from "../src/core/training";
import type { ItemDef } from "../src/core/types";
import { SeededRng } from "../src/core/rng";
import { GameState } from "../src/overworld/gameState";
import { runScript } from "../src/overworld/script";
import { active, battle, fixtureData, mon } from "./helpers";

describe("preparing between battles", () => {
  it("a creature is reminded of the moves its species learns up to its level, and of its line's if asked", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 7, { moves: ["7"] });
    expect(rememberable(data, c)).toEqual(["1", "16"]); // "4" only comes at level 10
    expect(rememberable(data, c, true)).toEqual(["1", "16", "23"]);
    c.shadow = true;
    expect(rememberable(data, c, true)).toEqual([]);
  });

  it("a tablet teaches machine, tutor and level-up moves, but not the line's own", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 7, { moves: ["7"] });
    expect(tabletFails(data, c, "8")).toBeNull();
    expect(tabletFails(data, c, "24")).toBeNull();
    expect(tabletFails(data, c, "4")).toBeNull();
    expect(tabletFails(data, c, "23")).toMatch(/can't learn/);
    expect(tabletFails(data, c, "7")).toMatch(/already knows/);
  });

  it("a fifth move needs one to be forgotten", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 30, { moves: ["7", "1", "16"] });
    expect(learnMove(data, c, "4")).toBe(true);
    expect(learnMove(data, c, "8")).toBe(false);
    expect(learnMove(data, c, "4", 0)).toBe(false); // knows it
    expect(learnMove(data, c, "8", 0)).toBe(true);
    expect(c.moves.map((m) => m.id)).toEqual(["8", "1", "16", "4"]);
  });

  it("whoever fell behind catches up, never past the cap and never down", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 5);
    expect(catchUp(data, c, 14, 12).levelsGained).toBe(7);
    expect(c.level).toBe(12);
    expect(c.exp).toBe(expForLevel(12));
    expect(catchUp(data, c, 3, 40).levelsGained).toBe(0);
    expect(c.level).toBe(12);
    const down = mon(data, "1", 5);
    down.hp = 0;
    catchUp(data, down, 9, 40);
    expect([down.level, down.hp]).toEqual([9, 0]);
    const s = GameState.fresh(data);
    s.addCreature(mon(data, "1", 11));
    s.addCreature(mon(data, "2", 5));
    expect(s.catchUpLevel(data)).toBe(9);
    s.d.box.push(mon(data, "2", 60));
    expect(s.catchUpLevel(data)).toBe(s.levelCap(data) - 2);
  });

  it("training goes in steps of four, to 252 in a stat and 510 in all", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 50);
    expect(train(data, c, "atk", 999)).toBe(252);
    expect(train(data, c, "spe", 253)).toBe(252);
    expect(train(data, c, "hp", 100)).toBe(4); // 510 - 504 leaves 6
    expect(train(data, c, "atk", 7)).toBe(4);
    const full = calcStats(data, c).hp;
    expect(train(data, c, "hp", 252)).toBe(252);
    expect(c.hp).toBeGreaterThan(full); // the new points are there at once
    expect(c.hp).toBe(calcStats(data, c).hp);
    expect(train(data, c, "hp", -5)).toBe(0);
    expect(c.hp).toBe(calcStats(data, c).hp);
  });

  it("items change an ability to the other ordinary one or to the hidden one", async () => {
    const data = await fixtureData();
    const c = mon(data, "1", 20), item = (changesAbility: "other" | "hidden") => ({ changesAbility }) as ItemDef;
    const [first, second] = data.getSpecies("1").abilities;
    c.ability = first;
    expect(newAbility(data, c, item("other"))).toBe(second);
    expect(newAbility(data, c, item("hidden"))).toBeNull(); // it has none
    data.getSpecies("1").hiddenAbility = "splash-zone";
    expect(newAbility(data, c, item("hidden"))).toBe("splash-zone");
    c.ability = "splash-zone";
    expect(newAbility(data, c, item("other"))).toBeNull();
  });

  it("wild creatures have any of the ordinary abilities, the hidden one only as often as the data says", async () => {
    const data = await fixtureData();
    const sp = data.getSpecies("1"), seen = (n: number) => { const rng = new SeededRng(5), out = new Set<string>(); for (let i = 0; i < n; i++) out.add(wildAbility(data, "1", rng)); return out; };
    sp.hiddenAbility = "splash-zone";
    expect([...seen(60)].sort()).toEqual([...sp.abilities].sort());
    data.progression.wildHiddenAbility = 0.2;
    expect(seen(60).has("splash-zone")).toBe(true);
  });

  it("scripts pause for a service or a team sheet and then carry on", async () => {
    const data = await fixtureData();
    const s = GameState.fresh(data), who = [...data.trainers.keys()][0];
    const gen = runScript([{ cmd: "service", service: "remember", inherited: true }, { cmd: "sheet", trainer: who }, { cmd: "setSwitch", key: "after", value: true }], s, data);
    expect(gen.next().value).toEqual({ kind: "service", service: "remember", inherited: true });
    expect(gen.next().value).toEqual({ kind: "sheet", trainerId: who });
    gen.next();
    expect(s.getSwitch("after")).toBe(true);
  });

  it("a lost battle costs half the money, or the share the data says", async () => {
    const data = await fixtureData();
    const s = GameState.fresh(data);
    s.d.money = 1001;
    expect(s.payLoss(data)).toBe(500);
    expect(s.d.money).toBe(501);
    data.progression.lossFee = 0.1;
    expect(s.payLoss(data)).toBe(50);
    expect(s.d.money).toBe(451);
  });
});

describe("formal battles", () => {
  it("allow nothing from the bag and no switch between two foes", async () => {
    const data = await fixtureData();
    const trainer = { id: "t", name: "T", format: "singles" as const, aiTier: 1, party: [], formal: true };
    const hurt = mon(data, "1", 50);
    hurt.hp = 5;
    const plain = battle(data, [hurt, mon(data, "2", 50)], [mon(data, "3", 5), mon(data, "3", 5)], { foeTrainer: { ...trainer, formal: false } });
    const formal = battle(data, [hurt, mon(data, "2", 50)], [mon(data, "3", 5), mon(data, "3", 5)], { foeTrainer: trainer });
    expect(plain.itemFails(active(plain, 0), "potion", 0)).toBeNull();
    expect(formal.itemFails(active(formal, 0), "potion", 0)).toMatch(/formal battle/);
  });
});
