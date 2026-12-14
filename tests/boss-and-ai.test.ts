import { describe, expect, it } from "vitest";
import { Battle } from "../src/battle/battle";
import { chooseActions } from "../src/battle/ai";
import { creatureFromTrainerMon } from "../src/core/creature";
import { SeededRng, ScriptedRng } from "../src/core/rng";
import { active, battle, fixtureData, mon } from "./helpers";

describe("boss shields", async () => {
  const data = await fixtureData();
  const trainer = [...data.trainers.values()].find((t) => t.bossShields)!;
  const shield = trainer.bossShields!;
  const makeBoss = () => {
    const party = trainer.party.map((p) => creatureFromTrainerMon(data, p, new ScriptedRng()));
    return new Battle(data, [mon(data, "1", 60)], party, { format: trainer.format, rng: new ScriptedRng(), foeTrainer: trainer });
  };

  it("each lethal hit breaks one bar, refills HP and discards overflow", () => {
    const b = makeBoss(); b.start();
    const boss = active(b, 1);
    expect(boss.shields).toBe(shield.bars);
    for (let bar = shield.bars; bar > 0; bar--) {
      boss.status = "brn";
      b.applyDamage(boss, boss.maxHp * 10);
      expect(boss.shields).toBe(bar - 1);
      expect(boss.hp).toBe(boss.maxHp);
      expect(boss.fainted).toBe(false);
      if (shield.clearStatusOnBreak) expect(boss.status).toBeNull();
    }
    for (const [k, v] of Object.entries(shield.onBreakStats ?? {})) expect(boss.boosts[k as "def"]).toBe(v! * shield.bars);
    b.applyDamage(boss, boss.maxHp * 10);
    expect(boss.fainted).toBe(true);
  });

  it("non-lethal hits only reduce HP", () => {
    const b = makeBoss(); b.start();
    const boss = active(b, 1);
    b.applyDamage(boss, 5);
    expect(boss.shields).toBe(shield.bars);
    expect(boss.hp).toBe(boss.maxHp - 5);
  });

  it("battle against the boss ends only after every bar and the final HP are gone", () => {
    const b = makeBoss(); b.start();
    const boss = active(b, 1);
    let hits = 0;
    while (!b.ended && hits < 20) { b.applyDamage(boss, 99999); b.checkEnd(); hits++; }
    expect(hits).toBe(shield.bars + 1);
    expect(b.winner).toBe(0);
  });
});

describe("AI and full-battle smoke tests", async () => {
  const data = await fixtureData();

  for (const trainer of data.trainers.values()) {
    it(`plays a complete ${trainer.format} battle vs "${trainer.id}" without errors`, () => {
      for (let seed = 1; seed <= 5; seed++) {
        const rng = new SeededRng(seed);
        const foe = trainer.party.map((p) => creatureFromTrainerMon(data, p, rng));
        const player = [mon(data, "1", 14), mon(data, "2", 14, { item: "rillfin-stone" }), mon(data, "3", 14), mon(data, "4", 14)];
        const b = new Battle(data, player, foe, { format: trainer.format, rng, foeTrainer: trainer });
        b.start();
        let guard = 0;
        while (!b.ended && guard++ < 300) {
          b.runTurn(chooseActions(b, 0, 2), chooseActions(b, 1, trainer.aiTier));
          if (!b.ended) b.autoReplace(0);
        }
        expect(b.ended).toBe(true);
        expect(b.winner === 0 || b.winner === 1).toBe(true);
      }
    });
  }

  it("tier-2 AI picks a super-effective move over a resisted one", () => {
    const b = battle(data, [mon(data, "3")], [mon(data, "1", 50, { moves: ["7", "1"] })]);
    const [a] = chooseActions(b, 1, 2);
    expect(a.kind).toBe("move");
    if (a.kind === "move") expect(active(b, 1).ref.moves[a.moveIndex].id).toBe("1");
  });

  it("AI avoids a move the target absorbs", () => {
    const b = battle(data, [mon(data, "3", 50, { ability: "mirror-bloom" })], [mon(data, "2", 50, { moves: ["2", "7"] })]);
    const [a] = chooseActions(b, 1, 1);
    if (a.kind === "move") expect(active(b, 1).ref.moves[a.moveIndex].id).toBe("7");
  });
});
