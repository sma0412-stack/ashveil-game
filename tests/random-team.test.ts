import { describe, expect, it } from "vitest";
import { randomTeam } from "../src/core/randomTeam";
import { creatureFromTrainerMon } from "../src/core/creature";
import { SeededRng } from "../src/core/rng";
import { loadGameDataFromDir } from "../src/core/nodeReader";

describe("a random team for test battles", () => {
  it("is six different grown species with moves they can know, at least one of them an attack, and abilities of their own", async () => {
    const data = await loadGameDataFromDir("data");
    for (let seed = 1; seed <= 12; seed++) {
      const level = 5 + seed * 7, rng = new SeededRng(seed), team = randomTeam(data, rng, level);
      expect(new Set(team.map((m) => m.speciesId)).size).toBe(6);
      for (const m of team) {
        const sp = data.getSpecies(m.speciesId), legal = data.legalMoves(m.speciesId, level);
        expect([sp.evolutions.length, m.moves!.every((x) => legal.includes(x)), new Set(m.moves).size, m.moves!.some((x) => data.getMove(x).category !== "status")]).toEqual([0, true, m.moves!.length, true]);
        expect([...sp.abilities, sp.hiddenAbility]).toContain(m.ability);
        expect(creatureFromTrainerMon(data, m, rng).level).toBe(level);
      }
    }
  });
});
