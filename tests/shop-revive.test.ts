import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import { runScript } from "../src/overworld/script";
import { active, battle, fixtureData, mon } from "./helpers";

describe("shops", () => {
  it("stocks each unlocked tier in order, without repeats or unpriced items", async () => {
    const data = await fixtureData();
    const s = GameState.fresh(data);
    expect(s.shopStock(data, "test-shop")).toEqual(["potion", "capture-orb"]);
    s.setSwitch("badge-1", true);
    expect(s.shopStock(data, "test-shop")).toEqual(["potion", "capture-orb", "super-potion", "rekindle-ash"]);
    expect(s.shopStock(data, "no-such-shop")).toEqual([]);
  });

  it("buys only with enough money and sells for half the price", async () => {
    const data = await fixtureData();
    const s = GameState.fresh(data);
    s.d.money = 500;
    expect(s.buy(data, "potion", 3)).toBe("You don't have enough money.");
    expect(s.buy(data, "potion", 2)).toBeNull();
    expect(s.d.money).toBe(100);
    expect(s.d.bag.potion).toBe(2);
    expect(s.buy(data, "bright-charm", 1)).toBe("That isn't for sale.");
    expect(GameState.sellPrice(data, "potion")).toBe(100);
    expect(s.sell(data, "potion", 3)).toBe("You don't have that many.");
    expect(s.sell(data, "potion", 2)).toBeNull();
    expect(s.d.money).toBe(300);
    expect(s.d.bag.potion ?? 0).toBe(0);
  });

  it("the shop script command pauses for the UI and then carries on", async () => {
    const data = await fixtureData();
    const s = GameState.fresh(data);
    const gen = runScript([{ cmd: "shop", shop: "test-shop" }, { cmd: "setSwitch", key: "after", value: true }], s, data);
    expect(gen.next().value).toEqual({ kind: "shop", shopId: "test-shop" });
    expect(s.getSwitch("after")).toBe(false);
    gen.next();
    expect(s.getSwitch("after")).toBe(true);
  });
});

describe("revive items", () => {
  it("bring a fainted bench creature back with part of its HP, and do nothing otherwise", async () => {
    const data = await fixtureData();
    const lead = mon(data, "3", 50), benched = mon(data, "1", 50), healthy = mon(data, "1", 50);
    benched.hp = 0; benched.status = "psn";
    const b = battle(data, [lead, benched, healthy], [mon(data, "1", 50)]);
    b.useItem(active(b, 0), "rekindle-ash", 1);
    const bc = b.sides[0].party[1];
    expect(bc.hp).toBe(Math.floor(bc.maxHp * 0.5));
    expect(bc.status).toBeNull();
    expect(b.log.at(-1)).toContain("was revived!");
    const before = b.sides[0].party[2].hp;
    b.useItem(active(b, 0), "rekindle-ash", 2);
    expect(b.sides[0].party[2].hp).toBe(before);
    expect(b.log.at(-1)).toBe("It won't have any effect.");
    expect(active(b, 0).fainted).toBe(false);
  });
});
