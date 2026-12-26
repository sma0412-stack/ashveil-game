import { describe, expect, it } from "vitest";
import { chooseActions } from "../src/battle/ai";
import type { Battle } from "../src/battle/battle";
import { active } from "./helpers";
import { at, type LabParts, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const Z = { isZ: true, power: 1, pp: 1 };
const PARTS: LabParts = {
  moves: { smash: { ...Z }, blaze: { ...Z, type: "Fire" }, flood: { ...Z, type: "Water" }, cheer: { category: "status", target: "self" } },
  crystals: { plain: { type: "Normal", move: "smash" }, flame: { type: "Fire", move: "blaze" }, wave: { type: "Water", move: "flood" } },
};
const zlab = (parts: LabParts = {}) => lab({
  ...parts, moves: { ...PARTS.moves, ...parts.moves }, crystals: { ...PARTS.crystals, ...parts.crystals },
});
const plain = { item: "plain" };
const z = (moveIndex: number, slot = 0, target?: Parameters<typeof use>[2]) => ({ ...use(moveIndex, slot, target), z: true });
const said = (lines: string[], text: string) => lines.filter((l) => l.includes(text)).length;
const pp = (b: Battle, side: 0 | 1, i = 0, slot = 0) => active(b, side, slot).ref.moves[i].pp;

describe("Z-Moves from damaging moves", () => {
  it("their power follows from the move's, unless it names one; the category is the move's own", async () => {
    const powers = [0, 40, 60, 75, 80, 90, 100, 110, 120, 130, 140, 250];
    const { one, singles } = await zlab({ moves: { ...Object.fromEntries(powers.map((p) => [`p${p}`, { power: p }])), odd: { power: 25, zPower: 185, category: "special" } } });
    const of = (id: string) => singles([one("1", [id], plain)], [one("4", ["idle"])]);
    const form = (id: string) => { const b = of(id), m = b.zForm(active(b, 0), 0)!; return [m.id, m.power, m.category]; };
    expect(powers.map((p) => form(`p${p}`)[1])).toEqual([100, 100, 120, 140, 160, 175, 180, 185, 190, 195, 200, 200]);
    expect(form("odd")).toEqual(["smash", 185, "special"]);
  });
  it("only moves of the crystal's type have one, once per battle and side, and the crystal stays", async () => {
    const { one, singles, doubles } = await zlab({ moves: { ember: { type: "Fire", power: 40 } } });
    const b = singles([one("1", ["hit", "ember"], plain)], [one("4", ["idle"])]), me = active(b, 0);
    expect([b.canZ(me, 0), b.canZ(me, 1)]).toEqual([true, false]);
    expect(said(turn(b, [z(0)], [use(0)]), "used smash!")).toBe(1);
    expect([b.canZ(me, 0), me.item, pp(b, 0)]).toEqual([false, "plain", 9]);
    expect(said(turn(b, [z(0)], [use(0)]), "used hit!")).toBe(1);
    // two on one side ask for it in the same turn: the first gets it
    const d = doubles([one("1", ["hit"], plain), one("2", ["hit"], plain)], [one("4", ["idle"]), one("4", ["idle"])]);
    const lines = turn(d, [z(0, 0, at(1)), z(0, 1, at(1))], [use(0), use(0, 1)]);
    expect([said(lines, "used smash!"), said(lines, "used hit!")]).toEqual([1, 1]);
  });
  it("goes at normal priority, whatever the move's own", async () => {
    const { one, singles } = await zlab();
    const go = (a: ReturnType<typeof use>) => { const b = singles([one("4", ["quick"], plain)], [one("1", ["hit"])]); return order(turn(b, [a], [use(0)]), active(b, 0).name + " used", active(b, 1).name + " used"); };
    const [q1, q2] = go(use(0)), [s1, s2] = go(z(0));
    expect([q1 < q2, s1 > s2]).toEqual([true, true]);
  });
  it("never misses, hits once, and its type isn't changed by the user's ability", async () => {
    const { one, singles } = await zlab({ moves: { wild: { power: 60, accuracy: 0.0001 }, twice: { power: 60, multiHit: { hits: 2 } } }, abilities: { twin: { parentalBond: { part: 0.25 } }, burner: { onModifyMoveType: { fromTypes: ["Normal"], toType: "Fire", powerMultiplier: 1.2 } } } });
    const dealt = (move: string, ability = "none") => { const b = singles([one("5", [move], { ...plain, ability })], [one("4", ["idle"])]), t = active(b, 1), hp = t.hp, lines = turn(b, [z(0)], [use(0)]); return [hp - t.hp, said(lines, "Hit ")]; };
    const base = dealt("hit");
    expect(base[0]).toBeGreaterThan(0);
    expect([dealt("wild"), dealt("twice"), dealt("hit", "twin"), dealt("hit", "burner")]).toEqual([base, base, base, base]);
  });
  it("isn't spent when something keeps the user from moving, or when it fainted first", async () => {
    const { one, singles } = await zlab({ moves: { scare: { priority: 3, onHitEffects: [{ type: "volatile", volatile: "flinch" }], power: 1 } } });
    const b = singles([one("1", ["hit"], plain)], [one("4", ["scare", "idle"])]);
    turn(b, [z(0)], [use(0)]);
    expect([b.sides[0].teams[0].zUsed, pp(b, 0)]).toEqual([false, 10]);
    expect(said(turn(b, [z(0)], [use(1)]), "used smash!")).toBe(1);
  });
  it("taunts, disables and seals don't stop it, and Encore doesn't turn it into another move", async () => {
    const { one, singles } = await zlab({ volatiles: { gag: { name: "Gag", duration: 3, disablesFlags: ["loud"] } }, moves: { shout: { power: 60, flags: ["loud"] } } });
    const b = singles([one("1", ["shout", "idle"], plain)], [one("4", ["idle"])]), me = active(b, 0);
    b.addVolatile(active(b, 1), me, "gag");
    me.disabledMove = "shout"; me.encoreMove = "idle";
    expect(b.canUseMove(me, 0).ok).toBe(false);
    expect(said(turn(b, [z(0)], [use(0)]), "used smash!")).toBe(1);
  });
  it("doesn't tie the user to the move through a Choice item's ability, and ends an illusion", async () => {
    const { one, singles } = await zlab({ abilities: { stubborn: { locksMove: true }, mask: { illusion: true } } });
    const b = singles([one("1", ["hit", "beam"], { ...plain, ability: "stubborn" })], [one("4", ["idle"])]), me = active(b, 0);
    turn(b, [z(0)], [use(0)]);
    expect([me.lockedMove, b.canUseMove(me, 1).ok]).toEqual([null, true]);
    const m = singles([one("1", ["hit"], { ...plain, ability: "mask" }), one("2", ["idle"])], [one("4", ["idle"])]);
    expect(active(m, 0).illusionOf).not.toBeNull();
    const lines = turn(m, [z(0)], [use(0)]), [off, used] = order(lines, "illusion wore off", "used smash!");
    expect([active(m, 0).illusionOf, off >= 0 && off < used]).toEqual([null, true]);
  });
  it("counts as something no move can repeat, copy or lock", async () => {
    const { one, singles } = await zlab({
      volatiles: { shut: { name: "Shut", duration: 4, disablesLastMove: true }, again: { name: "Again", duration: 3, locksLastMove: true } },
      moves: {
        shutter: { category: "status", onHitEffects: [{ type: "volatile", volatile: "shut" }] }, repeat: { category: "status", onHitEffects: [{ type: "volatile", volatile: "again" }] },
        copy: { category: "status", target: "self", callsMove: { from: "lastUsed" } }, mirror: { category: "status", callsMove: { from: "targetLast" } }, order: { category: "status", onHitEffects: [{ type: "repeatMove" }] },
      },
    });
    const after = (move: string, a: ReturnType<typeof use>) => { const b = singles([one("1", ["hit"], plain)], [one("4", [move])]); return turn(b, [a], [use(0)]).some((l) => l.includes("But it failed") || l.includes("nothing happened")); };
    const all = ["shutter", "repeat", "copy", "mirror", "order"];
    expect(all.map((m) => after(m, use(0)))).toEqual(all.map(() => false));
    expect(all.map((m) => after(m, z(0)))).toEqual(all.map(() => true));
  });
});

describe("Z-Moves and guards", () => {
  const guards = { spikes: { name: "Spikes", duration: 1, protect: { contact: { damagePercent: 0.125, stats: { atk: -1 } } } } } as unknown as LabParts["volatiles"];
  const setup = () => zlab({ volatiles: guards, moves: {
    spiky: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "spikes" }] },
    rush: { ...Z, flags: ["contact"] }, dent: { ...Z, power: 0, fixedDamage: { kind: "targetHpFraction", value: 0.75 } },
  }, crystals: { fist: { moves: ["rush", "dent"] } } });
  it("a guard lets a quarter of the damage through, and says so", async () => {
    const { one, singles } = await setup();
    const go = (foe: string) => { const b = singles([one("1", ["hit"], plain)], [one("4", [foe])]), t = active(b, 1), lines = turn(b, [z(0)], [use(0)]); return { lost: t.maxHp - t.hp, lines }; };
    const open = go("idle"), shut = go("guard");
    expect(Math.abs(shut.lost - open.lost / 4)).toBeLessThanOrEqual(1);
    expect([said(shut.lines, "couldn't fully protect itself"), said(open.lines, "couldn't fully")]).toEqual([1, 0]);
  });
  it("the guard still answers a touch, and a move that takes a share of the HP takes a quarter of it", async () => {
    const { one, singles } = await setup();
    const b = singles([one("1", ["idle"], { item: "fist" })], [one("4", ["spiky"])]), me = active(b, 0);
    turn(b, [z(0)], [use(0)]);
    expect([me.maxHp - me.hp, me.boosts.atk]).toEqual([Math.floor(me.maxHp / 8), -1]);
    const share = (foe: string) => { const d = singles([one("1", ["idle"], { item: "fist" })], [one("4", [foe])]), t = active(d, 1); turn(d, [z(1)], [use(0)]); return t.maxHp - t.hp; };
    const whole = share("idle");
    expect([whole, share("guard")]).toEqual([Math.floor(active(b, 1).maxHp * 0.75), Math.ceil(whole / 4 - 0.5)]);
  });
  it("a status move used with a crystal's power is stopped as usual", async () => {
    const { one, singles } = await zlab({ moves: { slow: { category: "status", flags: ["protect"], onHitEffects: [{ type: "stat", target: "target", stats: { spe: -1 } }], zEffects: [{ stats: { def: 1 } }] } } });
    const b = singles([one("1", ["slow"], plain)], [one("4", ["guard"])]);
    turn(b, [z(0)], [use(0)]);
    expect([active(b, 1).boosts.spe, active(b, 0).boosts.def, b.sides[0].teams[0].zUsed]).toEqual([0, 1, true]);
  });
});

describe("status moves with a crystal's power", () => {
  it("adds its bonus before the move, and no ability turns that around or doubles it", async () => {
    const { one, singles } = await zlab({ abilities: { upside: { statChangeMultiplier: -1 } }, moves: { ready: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }], zEffects: [{ stats: { spe: 1 } }] } } });
    const b = singles([one("1", ["ready"], { ...plain, ability: "upside" })], [one("4", ["idle"])]), me = active(b, 0);
    const lines = turn(b, [z(0)], [use(0)]), [used, spe, atk] = order(lines, "used Z-ready!", "Speed rose", "Attack fell");
    expect([me.boosts.spe, me.boosts.atk, pp(b, 0)]).toEqual([1, -1, 9]);
    expect(used >= 0 && used < spe && spe < atk).toBe(true);
  });
  it("lowered stats go back to normal and the raised ones stay; HP comes back even when healing is blocked", async () => {
    const { one, singles } = await zlab({ volatiles: { ban: { name: "Ban", duration: 5, blocksHealing: true } }, moves: { calm: { category: "status", target: "self", zEffects: [{ resetsLowered: true }, { heals: true }] } } });
    const b = singles([one("1", ["calm"], plain)], [one("4", ["idle"])]), me = active(b, 0);
    me.boosts.atk = -2; me.boosts.spe = 1; me.hp = 1;
    b.addVolatile(active(b, 1), me, "ban");
    turn(b, [z(0)], [use(0)]);
    expect([me.boosts.atk, me.boosts.spe, me.hp]).toEqual([0, 1, me.maxHp]);
  });
  it("whoever comes in next gets its HP back, also when it had lost none", async () => {
    const { one, singles } = await zlab({ moves: { bye: { category: "status", target: "self", zEffects: [{ healsNext: true }], onHitEffects: [{ type: "selfSwitch" }] } as never } });
    const b = singles([one("1", ["bye"], plain), one("2", ["idle"])], [one("4", ["idle"])]), next = b.sides[0].party[1];
    next.hp = 5;
    turn(b, [z(0)], [use(0)]);
    expect([active(b, 0).name, next.hp, b.healingWishes.length]).toEqual([next.name, next.maxHp, 0]);
    const c = singles([one("1", ["bye"], plain), one("2", ["idle"])], [one("4", ["idle"])]);
    turn(c, [z(0)], [use(0)]);
    expect(c.healingWishes.length).toBe(0);
  });
  it("some of it goes by the user's types, and what the user has already it isn't given twice", async () => {
    const { one, singles } = await zlab({ volatiles: { focus: { name: "Focus", critStage: 2 }, dragon: { name: "Dragon", critStage: 1 } }, moves: { hex: { category: "status", target: "self", zEffects: [{ userTypes: ["Fire"], heals: true }, { notUserTypes: ["Fire"], stats: { atk: 1 } }, { volatile: "focus", unlessHas: ["dragon"] }] } } });
    const go = (species: string, before = "") => { const b = singles([one(species, ["hex"], plain)], [one("4", ["idle"])]), me = active(b, 0); me.hp = 5; if (before) b.addVolatile(me, me, before); const lines = turn(b, [z(0)], [use(0)]); return [me.hp > 5, me.boosts.atk, me.volatiles.has("focus"), said(lines, "But it failed")]; };
    expect([go("1"), go("2"), go("2", "dragon"), go("2", "focus")]).toEqual([[true, 0, true, 0], [false, 1, true, 0], [false, 1, false, 0], [false, 1, true, 0]]);
  });
  it("keeps its own priority, can't be snatched, and a move it calls becomes a Z-Move", async () => {
    const { one, singles } = await zlab({ moves: {
      grab: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "snatch" }] }, puff: { category: "status", target: "self", flags: ["snatch"], onHitEffects: [{ type: "stat", target: "self", stats: { def: 1 } }] },
      call: { category: "status", target: "self", callsMove: { from: "party" }, zEffects: [{ stats: { spa: 1 } }] }, early: { category: "status", target: "self", priority: 2 },
    }, volatiles: { snatch: { name: "Snatch", duration: 1, stealsMoves: true } as never } });
    const b = singles([one("1", ["puff"], plain)], [one("4", ["grab"])]);
    turn(b, [z(0)], [use(0)]);
    expect([active(b, 0).boosts.def, active(b, 1).boosts.def]).toEqual([1, 0]);
    const c = singles([one("1", ["call"], plain), one("2", ["hit"])], [one("4", ["idle"])]), lines = turn(c, [z(0)], [use(0)]);
    expect([active(c, 0).boosts.spa, said(lines, "used smash!"), pp(c, 0)]).toEqual([1, 1, 9]);
    const d = singles([one("4", ["early"], plain)], [one("1", ["quick"])]), [first, second] = order(turn(d, [z(0)], [use(0)]), "used Z-early!", "used quick!");
    expect(first < second).toBe(true);
  });
});

describe("crystals for one species, and ones with moves of their own", () => {
  const parts: LabParts = { moves: { nova: { ...Z, power: 190, type: "Fire", category: "special" }, mend: { ...Z, category: "status", power: 0, target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { def: 1, spd: 1 } }] } },
    crystals: { emblem: { species: ["1"], from: "beam", move: "nova" }, prism: { moves: ["nova", "mend"] } } };
  it("a species' crystal works for its one move and only for that species", async () => {
    const { one, singles } = await zlab(parts);
    const can = (species: string) => { const b = singles([one(species, ["hit", "beam"], { item: "emblem" })], [one("4", ["idle"])]), c = active(b, 0); return [b.canZ(c, 0), b.canZ(c, 1), b.zForm(c, 1)?.power]; };
    expect([can("1"), can("2")]).toEqual([[false, true, 190], [false, false, undefined]]);
  });
  it("one with its own moves gives them to any holder and costs no PP", async () => {
    const { one, singles } = await zlab(parts);
    const b = singles([one("3", ["idle"], { item: "prism" })], [one("4", ["idle"])]), me = active(b, 0);
    expect([b.canZ(me, 0), b.canZ(me, 1), b.canZ(me, 2)]).toEqual([true, true, false]);
    turn(b, [z(1)], [use(0)]);
    expect([me.boosts.def, me.boosts.spd, pp(b, 0), b.canZ(me, 0)]).toEqual([1, 1, 10, false]);
  });
  it("no Z-Move for a creature that could only struggle", async () => {
    const { one, singles } = await zlab(parts);
    const b = singles([one("3", ["idle"], { item: "prism" })], [one("4", ["idle"])]), me = active(b, 0);
    me.ref.moves[0].pp = 0;
    expect(b.canZ(me, 0)).toBe(false);
  });
});

describe("effects first made for Z-Moves", () => {
  it("a random field out of a list, never the one that is up", async () => {
    const { one, singles, data } = await zlab({ moves: { shift: { category: "status", target: "field", onHitEffects: [{ type: "setTerrain", terrain: "north", oneOf: ["north", "south"], turns: 5, whole: true }] } as never } });
    for (const id of ["north", "south", "east"]) data.terrains.set(id, { id, name: id, typeMultipliers: {}, defaultTurns: 5 } as never);
    const b = singles([one("1", ["shift"])], [one("4", ["idle"])], { startTerrain: "east" });
    turn(b, [use(0)], [use(0)]);
    const first = b.terrain?.id;
    turn(b, [use(0)], [use(0)]);
    expect([["north", "south"].includes(first!), ["north", "south"].includes(b.terrain!.id), b.terrain!.id !== first]).toEqual([true, true, true]);
  });
  it("turnOrder with partner lets the user's partner go next", async () => {
    const { one, doubles } = await zlab({ moves: { lead: { power: 20, priority: 2, target: "normal", onHitEffects: [{ type: "turnOrder", position: "next", partner: true }] } } });
    const b = doubles([one("1", ["lead"]), one("4", ["hit"])], [one("2", ["hit"]), one("3", ["hit"])]);
    const lines = turn(b, [use(0, 0, at(1)), use(0, 1, at(1))], [use(0, 0, at(0)), use(0, 1, at(0))]), slow = active(b, 0, 1).name;
    const mine = lines.findIndex((l) => l.startsWith(`${slow} used`)), theirs = lines.findIndex((l) => l.includes("Foe") && l.includes("used"));
    expect([mine >= 0, mine < theirs]).toEqual([true, true]);
    // and says nothing if there is nobody
    const s = doubles([one("1", ["lead"])], [one("2", ["idle"])]);
    expect(said(turn(s, [use(0, 0, at(1))], [use(0)]), "failed")).toBe(0);
  });
});

describe("what a Z-Move is taken for", () => {
  it("a move that takes its type from the weather becomes the Z-Move of that type, and a stand-in for the field's move that of its type", async () => {
    const { one, singles } = await zlab({ moves: { orb: { power: 50, typeByField: { weather: { downpour: "Water" } } }, land: { category: "status", naturePower: "beam" } } });
    const b = singles([one("1", ["orb", "land"], plain)], [one("4", ["idle"])]), me = active(b, 0);
    expect(b.zForm(me, 0)!.id).toBe("smash");
    b.setWeather("downpour", 5);
    expect(b.zForm(me, 0)!.id).toBe("flood");
    const c = singles([one("1", ["orb", "land"], plain)], [one("4", ["idle"])]);
    expect(said(turn(c, [z(1)], [use(0)]), "used smash!")).toBe(1);
  });
  it("a move that watches for an attack sees the Z-Move, and one that would use the attack itself can't", async () => {
    const { one, singles } = await zlab({ moves: { ambush: { power: 40, priority: 1, needsTargetAttacking: true }, first: { category: "status", priority: 1, callsMove: { from: "targetChosen" } } } });
    const go = (mine: number, theirs: ReturnType<typeof use>) => turn(singles([one("5", ["ambush", "first"])], [one("4", ["hit", "cheer"], plain)]), [use(mine)], [theirs]);
    expect([said(go(0, z(0)), "failed"), said(go(0, z(1)), "failed")]).toEqual([0, 1]);
    expect([said(go(1, use(0)), "used hit!"), said(go(1, z(0)), "failed")]).toEqual([2, 1]);
  });
  it("whoever joins a dance dances it without the crystal's power", async () => {
    const { one, singles } = await zlab({ moves: { waltz: { category: "status", target: "self", flags: ["dance"], onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }], zEffects: [{ stats: { spe: 1 } }] } }, abilities: { joins: { copiesDanceMoves: true } } });
    const b = singles([one("1", ["waltz"], plain)], [one("4", ["idle"], { ability: "joins" })]);
    turn(b, [z(0)], [use(0)]);
    expect([active(b, 0), active(b, 1)].map((c) => [c.boosts.atk, c.boosts.spe])).toEqual([[1, 1], [1, 0]]);
  });
  it("an ability that takes its type from an item can name several kinds", async () => {
    const { one, singles } = await zlab({ abilities: { shaped: { typeFromItem: ["plate", "crystal"] }, plated: { typeFromItem: "plate" } }, items: { ruby: { itemType: "Fire", itemTypeKind: "crystal" } } });
    const types = (ability: string) => active(singles([one("4", ["hit"], { ability, item: "ruby" })], [one("4", ["idle"])]), 0).types;
    expect([types("shaped"), types("plated")]).toEqual([["Fire"], ["Stone", "Earth"]]);
  });
});

describe("rules that came with the crystals' moves", () => {
  it("a damaging move that finds its field up already says nothing of it", async () => {
    const { one, singles, data } = await zlab({ moves: { wake: { power: 20, onHitEffects: [{ type: "setTerrain", terrain: "north" }] } } });
    data.terrains.set("north", { id: "north", name: "North", typeMultipliers: {}, defaultTurns: 5 } as never);
    const b = singles([one("1", ["wake"])], [one("4", ["idle"])]);
    expect([said(turn(b, [use(0)], [use(0)]), "North spread"), b.terrain!.turns]).toEqual([1, 4]);
    const again = turn(b, [use(0)], [use(0)]);
    expect([said(again, "North"), said(again, "failed"), b.terrain!.turns]).toEqual([0, 0, 3]);
  });
  it("a side condition that asks for a weather can be put up without it", async () => {
    const { one, singles } = await zlab({ sides: { veil: { requiresWeather: ["downpour"], defaultTurns: 5 } as never },
      moves: { drape: { category: "status", target: "self", onHitEffects: [{ type: "setSideCondition", condition: "veil" }] }, shroud: { category: "status", target: "self", onHitEffects: [{ type: "setSideCondition", condition: "veil", anyWeather: true }] } } });
    const has = (i: number) => { const b = singles([one("1", ["drape", "shroud"])], [one("4", ["idle"])]); turn(b, [use(i)], [use(0)]); return b.sides[0].conditions.has("veil"); };
    expect([has(0), has(1)]).toEqual([false, true]);
  });
  it("a move that goes by the better attacking stat makes contact as a physical one only if it says so", async () => {
    const { one, singles } = await zlab({ abilities: { barbs: { onContact: { damagePercent: 0.125 } } }, moves: { either: { power: 40, category: "special", categoryByBetterStat: true }, clean: { power: 40, category: "special", categoryByBetterStat: "noContact" } } });
    const hurt = (i: number) => { const b = singles([one("5", ["either", "clean"])], [one("4", ["idle"], { ability: "barbs" })]), me = active(b, 0); me.stats.atk = 300; turn(b, [use(i)], [use(0)]); return me.hp < me.maxHp; };
    expect([hurt(0), hurt(1)]).toEqual([true, false]);
  });
  it("a volatile given for a number of turns ends by itself", async () => {
    const { one, singles } = await zlab({ moves: { vex: { category: "status", priority: 1, onHitEffects: [{ type: "volatile", volatile: "torment", turns: 3 }] } } });
    const b = singles([one("5", ["vex", "idle"])], [one("4", ["idle", "guard"])]), foe = active(b, 1);
    const left: boolean[] = [];
    turn(b, [use(0)], [use(0)]);
    for (let i = 0; i < 3; i++) { left.push(foe.volatiles.has("torment")); turn(b, [use(1)], [use(i % 2 ? 0 : 1)]); }
    expect(left).toEqual([true, true, false]);
  });
  it("prize money goes up once for an item, also if its holder comes in again, and once for a move, together or not", async () => {
    const { one, singles } = await zlab({ items: { coin: { prizeMultiplier: 2 } }, moves: { party: { category: "status", target: "self", onHitEffects: [{ type: "prizeMultiplier", multiplier: 2 }] } } });
    const b = singles([one("1", ["party"], { item: "coin" }), one("2", ["idle"], { item: "coin" })], [one("4", ["idle"], { item: "coin" })]);
    const seen = [b.prizeMultiplier];
    turn(b, [use(0)], [use(0)]); seen.push(b.prizeMultiplier);
    turn(b, [use(0)], [use(0)]); seen.push(b.prizeMultiplier);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]); seen.push(b.prizeMultiplier);
    expect(seen).toEqual([2, 4, 4, 4]);
  });
  it("whoever comes in for a fallen one eats its berry at once, and stays if that keeps it above half", async () => {
    const { one, singles, data } = await zlab({ moves: { crush: { power: 250 } }, items: { snack: { berry: true, pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } } }, abilities: { timid: { switchOutBelow: 0.5 } } });
    const next = one("4", ["idle"], { item: "snack" }); next.hp = Math.floor(next.hp * 0.4);
    const b = singles([one("1", ["crush"])], [one("3", ["idle"], { hp: 1 } as never), next]);
    active(b, 1).hp = 1;
    turn(b, [use(0)], [use(0)]);
    const c = active(b, 1);
    expect([c.ref === next, c.item, c.hp]).toEqual([true, null, Math.floor(c.maxHp * 0.4) + Math.floor(c.maxHp * 0.25)]);
    // hazards take it below half, the berry brings it back above: it has no reason to leave
    data.hazards.set("thorns", { id: "thorns", name: "Thorns", kind: "layered", layers: 1, layerPercents: [0.1] } as never);
    const shy = one("4", ["idle"], { item: "snack", ability: "timid" }); shy.hp = Math.floor(shy.hp * 0.55);
    const d = singles([one("1", ["idle"]), shy, one("2", ["idle"])], [one("4", ["idle"])]);
    d.sides[0].hazards.set("thorns", 1);
    turn(d, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    expect([active(d, 0).ref === shy, active(d, 0).item]).toEqual([true, null]);
  });
});

describe("the opponent's crystal", () => {
  it("is kept for a hit that takes a foe down, or one that beats everything else by far", async () => {
    const { one, singles } = await zlab({ moves: { boost: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { atk: 1 } }] } } });
    const choice = (hp: number, tier: number) => { const b = singles([one("4", ["idle"])], [one("1", ["hit"], plain)]), t = active(b, 0); t.hp = Math.max(1, Math.floor(t.maxHp * hp)); const a = chooseActions(b, 1, tier)[0]; return a.kind === "move" && !!a.z; };
    // almost down: the plain move does it; somewhat hurt: only the Z-Move does; tier 1 doesn't think of it
    expect([choice(0.02, 2), choice(1, 1)]).toEqual([false, false]);
    let used = false;
    for (let share = 0.05; share < 1; share += 0.05) used ||= choice(share, 2);
    expect(used).toBe(true);
  });
});
