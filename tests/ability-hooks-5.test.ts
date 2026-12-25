import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Invented abilities for the fifth batch: contact ability swaps, item theft, Perish Body and Cursed Body styles.
const MOVES: Partial<MoveDef>[] = [
  { id: "jab", power: 30, flags: ["contact"] },
  { id: "beam", category: "special", power: 30 },
];
async function setup(abilities: Record<string, AbilityHooks>) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const m of MOVES) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 0, accuracy: null, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  data.volatiles.set("doom", { id: "doom", name: "doom", endMessage: "", duration: 4, faintOnEnd: true } as never);
  data.volatiles.set("disable", { id: "disable", name: "Disable", startMessage: "{name}'s {move} was disabled!", duration: 4, disablesLastMove: true } as never);
  return data;
}
const use = (i: number) => ({ kind: "move" as const, slot: 0, moveIndex: i });
const pair = async (mine: AbilityHooks, theirs: AbilityHooks, o: { myItem?: string; theirItem?: string } = {}) => {
  const data = await setup({ mine, theirs, plain: {}, fixed: { cantBeSwapped: true } });
  const b = battle(data, [mon(data, "3", 50, { ability: "mine", moves: ["jab", "beam"], item: o.myItem ?? null })],
    [mon(data, "1", 50, { ability: "theirs", moves: ["jab", "beam"], item: o.theirItem ?? null })]);
  return { data, b, me: active(b, 0), foe: active(b, 1) };
};

describe("ability hooks, fifth batch", () => {
  it("Mummy-style: contact passes the holder's ability on; it reverts when the attacker leaves", async () => {
    const { b, me } = await pair({}, { onContact: { giveAbility: true } });
    b.useMove(me, use(1));
    expect(me.ability).toBe("mine");
    b.useMove(me, use(0));
    expect(me.ability).toBe("theirs");
    me.resetOnSwitchOut();
    expect(me.ability).toBe("mine");
  });
  it("Wandering Spirit-style swap, refused for abilities that can't be swapped", async () => {
    let { b, me, foe } = await pair({}, { onContact: { swapAbility: true } });
    b.useMove(me, use(0));
    expect([me.ability, foe.ability]).toEqual(["theirs", "mine"]);
    ({ b, me, foe } = await pair({}, { onContact: { swapAbility: true } }));
    me.ability = "fixed";
    b.useMove(me, use(0));
    expect([me.ability, foe.ability]).toEqual(["fixed", "theirs"]);
  });
  it("Perish Body-style: contact starts the countdown on both", async () => {
    const { b, me, foe } = await pair({}, { onContact: { bothVolatile: "doom" } });
    b.useMove(me, use(0));
    expect(me.volatiles.get("doom")).toBe(4);
    expect(foe.volatiles.get("doom")).toBe(4);
  });
  it("Pickpocket- and Magician-style theft", async () => {
    let { b, me, foe } = await pair({}, { onContact: { stealItem: true } }, { myItem: "bright-charm" });
    b.useMove(me, use(0));
    expect([me.item, foe.item]).toEqual([null, "bright-charm"]);
    ({ b, me, foe } = await pair({ stealsOnHit: true }, {}, { theirItem: "regen-moss" }));
    b.useMove(me, use(1));
    expect([me.item, foe.item]).toEqual(["regen-moss", null]);
  });
  it("Cursed Body-style: a chance to disable the move that hit it", async () => {
    const { b, me } = await pair({}, { onDamagingHit: { attackerVolatile: { id: "disable", chance: 30 } } });
    (b as { rng: unknown }).rng = new ScriptedRng([], 0.1);
    b.useMove(me, use(1));
    expect(me.disabledMove).toBe("beam");
  });
});
