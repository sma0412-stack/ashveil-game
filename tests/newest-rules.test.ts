import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { at, lab, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const said = (lines: string[], text: string) => lines.filter((l) => l.includes(text)).length;

describe("damaging moves with an effect on the whole side or field", () => {
  const moves = {
    wall: { power: 20, onHitEffects: [{ type: "setSideCondition" as const, condition: "screen" }] },
    clear: { power: 40, flags: ["protect"], onHitEffects: [{ type: "clearAllBoosts" as const }] },
    tonic: { power: 20, onHitEffects: [{ type: "cureTeam" as const, message: "Fresh air!" }] },
  };
  const sides = { screen: { defaultTurns: 5 } as never };
  it("putting up a screen that stands already says nothing and doesn't renew it", async () => {
    const { one, singles } = await lab({ moves, sides });
    const b = singles([one("1", ["wall"])], [one("4", ["idle"])]), left = () => b.sides[0].conditions.get("screen");
    turn(b, [use(0)], [use(0)]);
    expect(left()).toBe(4);
    const again = turn(b, [use(0)], [use(0)]);
    expect([left(), said(again, "failed"), said(again, "used wall!")]).toEqual([3, 0, 1]);
  });
  it("clears everyone's stat changes also when the target goes down, but not from a substitute", async () => {
    const { one, singles } = await lab({ moves, volatiles: { angry: { boostWhenHit: { spa: 1 } } } });
    const go = (prep: (foe: ReturnType<typeof active>) => void) => {
      const b = singles([one("1", ["clear"])], [one("4", ["idle"]), one("4", ["idle"])]), me = active(b, 0), foe = active(b, 1);
      me.boosts.atk = 2; foe.boosts.def = -1; prep(foe);
      turn(b, [use(0)], [use(0)]);
      if (foe.volatiles.has("angry")) expect(foe.boosts.spa).toBe(1);
      return [me.boosts.atk, foe.boosts.def];
    };
    expect(go(() => {})).toEqual([0, 0]);
    expect(go((foe) => { foe.hp = 1; })[0]).toBe(0);
    // what being hit makes rise comes after that
    expect(go((foe) => { foe.volatiles.set("angry", { id: "angry", turns: -1 } as never); })).toEqual([0, 0]);
    expect(go((foe) => { foe.substituteHp = 500; })).toEqual([2, -1]);
  });
  it("cures the whole party, a partner behind a substitute too", async () => {
    const { one, doubles } = await lab({ moves });
    const b = doubles([one("1", ["tonic"]), one("2", ["idle"]), one("3", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    for (const c of b.sides[0].party) c.status = "par";
    active(b, 0, 1).substituteHp = 20;
    active(b, 0).status = "psn";
    turn(b, [use(0, 0, at(1)), use(0, 1)], [use(0), use(0, 1)]);
    expect(b.sides[0].party.map((c) => c.status)).toEqual([null, null, null]);
  });
});

describe("newer ability hooks", () => {
  it("contactIgnoresProtect as a number: touches get that share of the damage through, and the guard doesn't answer them", async () => {
    const { one, singles } = await lab({
      abilities: { drill: { contactIgnoresProtect: 0.25 } },
      moves: { spikes: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "spiked" }] }, lunge: { power: 80, flags: ["contact", "protect"] } },
      volatiles: { spiked: { duration: 1, protect: { contact: { damagePercent: 0.125 } } } as never },
    });
    const go = (ability: string, mine: number, theirs: number) => {
      const b = singles([one("5", ["lunge", "beam"], { ability })], [one("2", ["idle", "spikes"])]), me = active(b, 0), foe = active(b, 1);
      const lines = turn(b, [use(mine)], [use(theirs)]);
      return { taken: foe.maxHp - foe.hp, back: me.maxHp - me.hp, note: said(lines, "couldn't fully protect itself") };
    };
    const open = go("drill", 0, 0).taken, through = go("drill", 0, 1);
    expect([Math.abs(through.taken - open / 4) <= 1, through.back, through.note]).toEqual([true, 0, 1]);
    expect(go("drill", 1, 1)).toEqual({ taken: 0, back: 0, note: 0 });
    expect([go("none", 0, 1).taken, go("none", 0, 1).back > 0]).toEqual([0, true]);
  });
  it("attackerStatus: any damaging hit gives it to whoever dealt it", async () => {
    const { one, singles } = await lab({ abilities: { oily: { onDamagingHit: { attackerStatus: "brn" } }, wet: { statusImmunities: ["brn"] } } });
    const go = (ability: string, move: string, prep?: (c: ReturnType<typeof active>) => void) => { const b = singles([one("5", [move], { ability })], [one("4", ["idle"], { ability: "oily" })]); prep?.(active(b, 0)); turn(b, [use(0)], [use(0)]); return active(b, 0).status; };
    expect([go("none", "beam"), go("none", "touch"), go("none", "idle"), go("wet", "beam"), go("none", "beam", (c) => { c.status = "par"; })]).toEqual(["brn", "brn", null, null, "par"]);
  });
  it("a move that works as in another weather doesn't meet the defenses the real one gives", async () => {
    const { one, singles, data } = await lab({ abilities: { sunny: { actsIn: { weather: "glow" } } } });
    data.weather.set("glow", { id: "glow", name: "Glow", typeMultipliers: {} } as never);
    data.weather.set("dust", { id: "dust", name: "Dust", typeMultipliers: {}, statModifiers: [{ types: ["Stone"], stats: { spd: 1.5 } }] } as never);
    const taken = (ability: string, weather?: string) => { const b = singles([one("5", ["beam"], { ability })], [one("4", ["idle"])]); if (weather) b.setWeather(weather, 5); turn(b, [use(0)], [use(0)]); const foe = active(b, 1); return foe.maxHp - foe.hp; };
    expect([taken("none", "dust") < taken("none"), taken("sunny", "dust") === taken("sunny")]).toEqual([true, true]);
  });
});
