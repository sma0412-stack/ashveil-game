import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { lab, order, turn, use } from "./lab";

/** Coming in: replacements for fainted creatures, entries that happen together, and what starts when. */

describe("replacements", () => {
  it("both sides' new creatures come in at the same time, once the player has chosen", async () => {
    const { one, singles } = await lab({ moves: { boom: { power: 250, userFaints: "always" } }, abilities: { scare: { onSwitchIn: { foeStats: { atk: -1 } } } } });
    const b = singles([one("1", ["boom"]), one("1", ["idle"]), one("3", ["idle"])], [{ ...one("4", ["idle"]), hp: 1 }, one("2", ["idle"], { ability: "scare" })]);
    const lines = turn(b, [use(0)], [use(0)]);
    // nobody is out yet: the foe's pick doesn't show before the player's
    expect(order(lines, "was sent out")).toEqual([-1]);
    expect([b.pendingReplacements(0), b.pendingReplacements(1)]).toEqual([[0], [0]]);
    b.replace(0, 0, 2);
    expect(b.pendingReplacements(1)).toEqual([]);
    expect(active(b, 0).boosts.atk).toBe(-1); // so the foe's entry ability reaches the new creature, whoever is faster
    expect(b.log.filter((l) => l.includes("was sent out")).length).toBe(2);
  });
  it("a replacement that faints on a hazard is replaced in its turn", async () => {
    const { one, singles } = await lab({ moves: { boom: { power: 250, userFaints: "always" } } });
    const b = singles([one("1", ["boom"]), { ...one("1", ["idle"]), hp: 1 }, one("3", ["idle"])], [{ ...one("4", ["idle"]), hp: 1 }, { ...one("1", ["idle"]), hp: 1 }, one("2", ["idle"])]);
    for (const s of b.sides) s.hazards.set("shards", 1);
    b.runTurn([use(0)], [use(0)]);
    b.replace(0, 0, 1);
    // the foe's second creature fell to the hazard too, but its third waits for the player's next pick
    expect(b.pendingReplacements(0)).toEqual([0]);
    expect(b.sides[1].party[1].fainted).toBe(true);
    b.replace(0, 0, 2);
    expect([active(b, 0).fainted, active(b, 1).fainted]).toEqual([false, false]);
    expect(active(b, 1)).toBe(b.sides[1].party[2]);
  });
  it("partners that come in together: a healing entry waits until the other has taken its hazards", async () => {
    const { one, doubles } = await lab({ moves: { boom: { power: 250, userFaints: "always", target: "allAdjacent" } }, abilities: { host: { onSwitchIn: { afterOthers: true, allyHealPercent: 0.25 } } } });
    const fast = one("4", ["idle"], { ability: "host" }), slow = one("1", ["idle"]);
    const b = doubles([one("1", ["boom"]), { ...one("1", ["idle"]), hp: 1 }, fast, slow], [one("2", ["idle"]), one("2", ["idle"]), one("2", ["idle"])]);
    b.sides[0].hazards.set("shards", 1);
    b.runTurn([use(0), use(0, 1)], [use(0), use(0, 1)]);
    const gaps = b.pendingReplacements(0);
    expect(gaps).toEqual([0, 1]);
    b.replace(0, gaps[0], 2);
    expect(b.log.at(-1)).toContain("was sent out"); // it waits for its partner
    b.replace(0, gaps[1], 3);
    const lines = b.log.slice(b.log.findIndex((l) => l.includes("was sent out")));
    expect(active(b, 0, 1).hp).toBe(active(b, 0, 1).maxHp); // hurt first, healed after
    expect(lines.filter((l) => l.includes("was hurt by")).length).toBe(2);
  });
});

describe("what starts when", () => {
  it("an ability traced as the battle begins starts once", async () => {
    const { one, singles } = await lab({ abilities: { lift: { onSwitchIn: { selfStats: { spa: 1 } } }, copy: { onSwitchIn: { trace: true }, cantBeCopied: true } } });
    for (const [mine, foe] of [["4", "1"], ["1", "4"]]) {
      const b = singles([one(mine, ["idle"], { ability: "copy" })], [one(foe, ["idle"], { ability: "lift" })]);
      expect([active(b, 0).boosts.spa, active(b, 1).boosts.spa]).toEqual([1, 1]);
    }
  });
  it("a gas ends as soon as its holder's ability is switched off or replaced", async () => {
    const { one, singles } = await lab({
      moves: { hush: { category: "status", onHitEffects: [{ type: "volatile", volatile: "hushed" }] }, gift: { category: "status", onHitEffects: [{ type: "setAbility", ability: "other" }] } },
      volatiles: { hushed: { suppressesAbility: true, startMessage: "{name} was hushed!" } },
      abilities: { gas: { neutralizesAbilities: true }, lift: { onSwitchIn: { selfStats: { def: 1 } } }, firm: { onSwitchIn: { selfStats: { def: 1 } }, cantBeReplaced: true }, other: {} },
    });
    for (const [m, ability, def] of [["hush", "lift", 1], ["gift", "lift", 1], ["idle", "lift", 0], ["hush", "firm", 1]] as const) {
      const b = singles([one("1", ["idle"], { ability: "gas" })], [one("4", [m], { ability })]);
      expect(active(b, 1).boosts.def).toBe(ability === "firm" ? 1 : 0);
      const lines = turn(b, [use(0)], [use(0)]);
      expect(active(b, 1).boosts.def).toBe(def); // one the gas couldn't get at doesn't start again
      expect(lines.some((l) => l.includes("gas wore off"))).toBe(m !== "idle");
    }
  });
  it("abilities swapped by a touch start at once, but don't answer the hit that swapped them", async () => {
    const { one, singles } = await lab({ abilities: {
      wander: { onContact: { swapAbility: true } }, scare: { onSwitchIn: { foeStats: { atk: -1 } } }, wool: { onDamagingHit: { attackerStats: { spe: -1 } } },
    } });
    let b = singles([one("4", ["touch"], { ability: "scare" })], [one("1", ["idle"], { ability: "wander" })]);
    expect([active(b, 0).boosts.atk, active(b, 1).boosts.atk]).toEqual([0, -1]);
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).ability, active(b, 1).ability]).toEqual(["wander", "scare"]);
    expect([active(b, 0).boosts.atk, active(b, 1).boosts.atk]).toEqual([-1, -1]);
    b = singles([one("4", ["touch"], { ability: "wool" })], [one("1", ["idle"], { ability: "wander" })]);
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 1).ability, active(b, 0).boosts.spe]).toEqual(["wool", 0]);
    turn(b, [use(0)], [use(0)]); // the next touch meets it where it is now
    expect(active(b, 0).boosts.spe).toBe(-1);
  });
  it("an ability taken over from a fainted partner starts at once", async () => {
    const { one, doubles } = await lab({ abilities: { heir: { inheritsAllyAbility: true, cantBeCopied: true }, scare: { onSwitchIn: { foeStats: { atk: -1 } } } } });
    const b = doubles([one("1", ["idle"], { ability: "heir" }), { ...one("1", ["idle"], { ability: "scare" }), hp: 1 }], [one("4", ["hit"]), one("4", ["idle"])]);
    expect(active(b, 1).boosts.atk).toBe(-1);
    turn(b, [use(0), use(0, 1)], [use(0, 0, { side: 0, slot: 1 }), use(0, 1)]);
    expect(active(b, 0).ability).toBe("scare");
    expect(active(b, 1).boosts.atk).toBe(-2);
  });
});
