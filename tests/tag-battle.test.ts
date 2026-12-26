import { describe, expect, it } from "vitest";
import { chooseActions } from "../src/battle/ai";
import type { BattleOptions, Partner } from "../src/battle/types";
import type { TrainerDef } from "../src/core/types";
import { active } from "./helpers";
import { at, lab, turn, use, type LabParts } from "./lab";

// Fixture species: 1 Fire "Emberkit" (Speed 65), 2 Water "Rillfin" (60), 3 Grass "Sproutle" (45), 4 Stone/Earth "Pebblor" (30), 5 Normal/Air "Galewing" (60).
const trainer = (name: string, o: Partial<TrainerDef> = {}): TrainerDef => ({ id: name.toLowerCase(), name, format: "doubles", aiTier: 1, party: [], ...o });
type Lab = Awaited<ReturnType<typeof lab>>;
type Mon = ReturnType<Lab["one"]>;
/** The player's and the partner's creatures against one or two foe trainers'. */
async function tag(parts: LabParts, sides: (l: Lab) => { mine: Mon[]; pal?: Mon[]; foe: Mon[]; foePal?: Mon[]; o?: Partial<BattleOptions>; partner?: Partial<TrainerDef>; foePartner?: Partial<TrainerDef> }) {
  const l = await lab(parts), s = sides(l);
  const second = (first: Mon[], list: Mon[] | undefined, name: string, o?: Partial<TrainerDef>): Partner | undefined => (list ? { trainer: trainer(name, o), from: first.length } : undefined);
  const b = l.doubles([...s.mine, ...(s.pal ?? [])], [...s.foe, ...(s.foePal ?? [])], {
    foeTrainer: trainer("Vex"), partner: second(s.mine, s.pal, "Mira", s.partner), foePartner: second(s.foe, s.foePal, "Oro", s.foePartner), ...s.o,
  });
  return { ...l, b };
}
const both = [use(0), use(0, 1)];

describe("tag battles: whose creatures are whose", () => {
  it("each trainer has a place of its own and fills it with its own creatures; the player is asked only about theirs", async () => {
    const { b } = await tag({}, ({ one }) => ({
      mine: [one("1", ["idle"]), one("2", ["idle"])], pal: [one("3", ["idle"]), one("4", ["idle"])],
      foe: [one("5", ["idle"]), one("1", ["idle"])], foePal: [one("2", ["idle"]), one("3", ["idle"])],
    }));
    expect([0, 1].map((s) => [active(b, 0, s).ref.speciesId, active(b, 1, s).ref.speciesId])).toEqual([["1", "5"], ["3", "2"]]);
    expect([active(b, 0, 0).name, active(b, 0, 1).name, active(b, 1, 1).name]).toEqual(["Emberkit", "Ally Sproutle", "Foe Rillfin"]);
    expect([b.benchFor(0), b.benchFor(0, 1), b.benchFor(1), b.benchFor(1, 1)]).toEqual([[1], [3], [1], [3]]);
    for (const c of [active(b, 0, 1), active(b, 1, 0), active(b, 1, 1)]) c.hp = 0;
    const lines = turn(b, both, both);
    expect(lines.filter((l) => l.includes("was sent out!"))).toEqual(["Ally Pebblor was sent out!", "Foe Emberkit was sent out!", "Foe Sproutle was sent out!"]);
    expect([b.pendingReplacements(0), b.gaps(0), b.gaps(1)]).toEqual([[], [], []]);
    active(b, 0, 0).hp = 0;
    turn(b, both, both);
    expect([b.pendingReplacements(0), b.benchFor(0)]).toEqual([[0], [1]]);
    expect(() => b.replace(0, 0, 3)).toThrow();
    b.replace(0, 0, 1);
    expect(active(b, 0, 0).ref.speciesId).toBe("2");
  });
  it("a place stays empty once its trainer has nobody left, and the battle goes on until the partner is beaten too", async () => {
    const { b } = await tag({}, ({ one }) => ({ mine: [one("1", ["idle"])], pal: [one("3", ["idle"]), one("4", ["idle"])], foe: [one("5", ["idle"]), one("1", ["idle"]), one("2", ["idle"])] }));
    active(b, 0, 0).hp = 0;
    turn(b, both, both);
    expect([b.pendingReplacements(0), b.ended, b.sides[0].active.map((c) => c!.fainted)]).toEqual([[], false, [true, false]]);
    for (const c of b.sides[0].party) c.hp = 0;
    turn(b, [], both);
    expect([b.ended, b.winner]).toEqual([true, 1]);
  });
  it("one trainer can hold both places against two", async () => {
    const { b } = await tag({}, ({ one }) => ({ mine: [one("1", ["idle"])], pal: [one("3", ["idle"])], foe: [one("5", ["idle"]), one("1", ["idle"]), one("2", ["idle"])] }));
    for (const c of [active(b, 1, 0), active(b, 1, 1)]) c.hp = 0;
    turn(b, both, both);
    expect(b.sides[1].active.map((c) => [c!.ref.speciesId, c!.fainted])).toEqual([["2", false], ["1", true]]);
  });
  it("switching, trading places and an illusion stay within a trainer's own creatures", async () => {
    const { b } = await tag({
      moves: { hop: { category: "status", target: "self", onHitEffects: [{ type: "selfSwitch" }] }, trade: { category: "status", target: "self", onHitEffects: [{ type: "swapPositions" }] } },
      abilities: { veil: { illusion: true } },
    }, ({ one }) => ({
      mine: [one("1", ["hop", "trade"], { ability: "veil" })], pal: [one("3", ["idle", "hop"], { ability: "veil" }), one("4", ["idle"]), one("2", ["idle"])],
      foe: [one("5", ["idle"]), one("1", ["idle"])],
    }));
    expect([active(b, 0, 0).illusionOf, active(b, 0, 1).name]).toEqual([null, "Ally Rillfin"]);
    let lines = turn(b, [use(0), use(0, 1)], both);
    expect(lines).toContain("But it failed!");
    lines = turn(b, [use(1), use(1, 1)], both);
    expect(lines).toContain("But it failed!");
    expect(active(b, 0, 1).ref.speciesId).toBe("4");
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }, use(0, 1)], both);
    expect(active(b, 0, 0).ref.speciesId).toBe("1");
  });
});

describe("tag battles: what each trainer has for itself", () => {
  it("one Mega Evolution, one Z-Move and one Terastallization each", async () => {
    const { b } = await tag({ moves: { blaze: { power: 100, isZ: true } as never }, crystals: { flare: { type: "Normal", move: "blaze" } } }, ({ one }) => ({
      mine: [one("2", ["hit"], { item: "rillfin-stone" }), one("2", ["hit"], { item: "rillfin-stone" })], pal: [one("2", ["hit"], { item: "rillfin-stone" }), one("1", ["hit"], { item: "flare" })],
      foe: [one("4", ["idle"]), one("4", ["idle"])],
    }));
    const [me, pal] = [active(b, 0, 0), active(b, 0, 1)];
    turn(b, [{ ...use(0, 0, at(1, 0)), mega: true }, { ...use(0, 1, at(1, 0)), mega: true }], both);
    expect([me.megaEvolved, pal.megaEvolved]).toEqual([true, true]);
    expect([b.canMega(b.sides[0].party[1]), b.sides[0].teams.map((t) => [t.megaUsed, t.zUsed])]).toEqual([null, [[true, false], [true, false]]]);
    b.sides[0].teams[0].zUsed = true;
    expect([b.canZ(b.sides[0].party[3], 0), b.canTera(b.sides[0].party[3])]).toEqual([true, false]);
  });
  it("a partner's creature Terastallizes if its trainer's list says so", async () => {
    const { b } = await tag({}, ({ one }) => ({
      mine: [one("1", ["hit"])], pal: [one("3", ["hit"])], partner: { party: [{ speciesId: "3", level: 50, terastallize: true }] }, foe: [one("4", ["idle"]), one("4", ["idle"])],
    }));
    expect([b.canTera(active(b, 0, 0)), b.canTera(active(b, 0, 1)), b.teraPlanned(active(b, 0, 1))]).toEqual([false, true, true]);
    expect(chooseActions(b, 0, 0, 1)).toMatchObject([{ kind: "move", slot: 1, tera: true }]);
  });
  it("its own bag: the partner heals its own creature, and each foe trainer uses its own things", async () => {
    const { b } = await tag({ bag: { tonic: { heal: { hp: 60 } } } }, ({ one }) => ({
      mine: [one("1", ["idle"]), one("2", ["idle"])], pal: [one("3", ["idle"])], partner: { items: ["tonic"] }, foe: [one("4", ["idle"])], foePal: [one("5", ["idle"])], foePartner: { items: ["tonic"], aiTier: 0 },
    }));
    for (const c of [active(b, 0, 1), active(b, 1, 0), active(b, 1, 1)]) c.hp = 10;
    expect([b.itemFails(active(b, 0, 0), "tonic", 2), b.itemFails(active(b, 0, 1), "tonic", 2)]).toEqual(["It won't have any effect.", null]);
    const theirs = chooseActions(b, 1, 0), pals = chooseActions(b, 0, 0, 1);
    expect([pals.map((a) => [a.slot, a.kind]), theirs.map((a) => [a.slot, a.kind])]).toEqual([[[1, "item"]], [[0, "move"], [1, "item"]]]);
    const lines = turn(b, [use(0), ...pals], theirs);
    expect(lines.filter((l) => l.includes(" used a tonic"))).toEqual(["Oro used a tonic!", "Mira used a tonic!"]);
    expect([active(b, 0, 1).hp, active(b, 1, 0).hp, active(b, 1, 1).hp, b.unused, b.sides[0].teams[1].items, b.sides[1].teams[1].items]).toEqual([70, 10, 70, [], [], []]);
  });
  it("only the player's own learn from it", async () => {
    const { b } = await tag({ moves: { smash: { power: 250 } } }, ({ one }) => ({ mine: [one("1", ["smash"])], pal: [one("3", ["idle"])], foe: [one("4", ["idle"]), one("4", ["idle"])] }));
    const [me, pal] = [active(b, 0, 0).ref, active(b, 0, 1).ref], before = [me.exp, pal.exp];
    active(b, 1, 0).hp = 1;
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], both);
    expect([me.exp > before[0], pal.exp]).toEqual([true, before[1]]);
  });
  it("throwing an orb is the player's turn, not the partner's", async () => {
    const { b } = await tag({ bag: { orb: { capture: { rate: 1 } } } }, ({ one }) => ({ mine: [one("1", ["idle"])], pal: [one("3", ["hit"])], foe: [one("4", ["idle"]), one("4", ["idle"])], o: { wild: true, foeTrainer: undefined } }));
    active(b, 1, 1).hp = 0;
    const lines = turn(b, [{ kind: "capture", slot: 0, itemId: "orb" }, use(0, 1, at(1, 0))], [use(0)]);
    expect([lines.some((l) => l.startsWith("You threw a")), lines.some((l) => l.includes("Ally Sproutle used hit"))]).toEqual([true, true]);
  });
});

describe("tag battles: moves that ask about a party", () => {
  it("a cure for the whole party reaches the partner's, a revival doesn't", async () => {
    const { b } = await tag({
      moves: { chime: { category: "status", target: "self", onHitEffects: [{ type: "cureTeam" }] }, prayer: { category: "status", target: "self", onHitEffects: [{ type: "revive", percent: 0.5 }] } },
    }, ({ one }) => ({ mine: [one("1", ["chime", "prayer"]), one("2", ["idle"])], pal: [one("3", ["idle"]), one("4", ["idle"])], foe: [one("5", ["idle"]), one("5", ["idle"])] }));
    b.sides[0].party[3].status = "psn";
    turn(b, [use(0), use(0, 1)], both);
    expect(b.sides[0].party[3].status).toBe(null);
    b.sides[0].party[3].hp = 0;
    expect(turn(b, [use(1), use(0, 1)], both)).toContain("But it failed!");
    b.sides[0].party[1].hp = 0;
    turn(b, [use(1), use(0, 1)], both);
    expect([b.sides[0].party[1].fainted, b.sides[0].party[3].fainted]).toEqual([false, true]);
  });
  it("hits and power that count party members count the user's trainer's own", async () => {
    const { b } = await tag({ moves: { gang: { power: 0, partyHits: { base: 5, divisor: 10 } }, avenge: { power: 50, powerPerFaintedAlly: 50 } } }, ({ one }) => ({
      mine: [one("1", ["gang", "avenge"]), one("2", ["idle"])], pal: [one("3", ["idle"]), one("4", ["idle"])], foe: [one("5", ["idle"]), one("5", ["idle"])],
    }));
    expect(turn(b, [use(0, 0, at(1, 0)), use(0, 1)], both)).toContain("Hit 2 time(s)!");
    b.sides[0].party[3].hp = 0;
    const power = () => b.powerOf(active(b, 0, 0), active(b, 1, 0), b.data.getMove("avenge")).power;
    const alone = power();
    b.sides[0].party[1].hp = 0;
    expect([alone, power()]).toEqual([50, 100]);
  });
});
