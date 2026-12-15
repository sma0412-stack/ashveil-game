import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import type { Creature } from "../src/core/creature";

const mon = (id: string, hp: number) => ({ speciesId: id, hp, level: 5 }) as unknown as Creature;

describe("box", () => {
  it("never leaves the party without a creature able to fight", () => {
    const s = new GameState({ party: [], box: [] } as never);
    s.d.party = [mon("a", 10), mon("b", 0)];
    s.d.box = [mon("c", 0)];
    expect(s.deposit(0)).toMatch(/last/);
    expect(s.swapWithBox(0, 0)).toMatch(/last/);
    expect(s.deposit(1)).toBeNull();
    expect(s.d.party.map((c) => c.speciesId)).toEqual(["a"]);
    expect(s.d.box.map((c) => c.speciesId)).toEqual(["c", "b"]);
  });
  it("withdraws only into a party with room, and swaps when full", () => {
    const s = new GameState({ party: [], box: [] } as never);
    s.d.party = Array.from({ length: 6 }, (_, i) => mon(`p${i}`, 10));
    s.d.box = [mon("x", 10)];
    expect(s.withdraw(0)).toMatch(/full/);
    expect(s.swapWithBox(2, 0)).toBeNull();
    expect(s.d.party[2].speciesId).toBe("x");
    expect(s.d.box[0].speciesId).toBe("p2");
    s.d.party.pop();
    expect(s.withdraw(0)).toBeNull();
    expect(s.d.party).toHaveLength(6);
  });
});
