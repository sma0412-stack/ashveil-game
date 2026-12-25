import { describe, expect, it } from "vitest";
import type { CrestDef } from "../src/core/types";
import { active } from "./helpers";
import { at, type LabParts, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
/** A lab where species 1 and 2 have the Crest "badge". */
const crested = (crest: Partial<CrestDef>, parts: LabParts = {}) => lab({ ...parts, crests: { badge: [{ species: ["1", "2"], ...crest }], ...parts.crests } });
const badge = { item: "badge" };
const hooked = (hooks: NonNullable<CrestDef["hooks"]>, parts: LabParts = {}) => crested({ hooks }, parts);
const said = (lines: string[], text: string) => lines.filter((l) => l.includes(text)).length;

describe("Crests and the rest of the game", () => {
  it("a field rule that spares the holders of a Crest spares only those it is made for", async () => {
    const { one, singles, data } = await crested({});
    data.terrains.set("acid", { id: "acid", name: "Acid", typeMultipliers: {}, defaultTurns: 5, endOfTurn: [{ damagePercent: 0.125, creature: { exemptItems: ["badge"] } }] } as never);
    const hurt = (species: string, o: Record<string, unknown>) => { const b = singles([one(species, ["idle"], o)], [one("5", ["idle"])], { startTerrain: "acid" }); turn(b, [use(0)], [use(0)]); return active(b, 0).hp < active(b, 0).maxHp; };
    expect([hurt("1", badge), hurt("1", {}), hurt("4", badge)]).toEqual([false, true, true]);
  });
  it("Crests can work from the bag, for one side only, without being held", async () => {
    const { one, singles } = await crested({ stats: { times: { atk: 2 } } });
    const atk = (crests: [string[], string[]], side: 0 | 1) => { const b = singles([one("1", ["idle"])], [one("1", ["idle"])], { crests }), c = active(b, side); return c.stats.atk / c.ref.level; };
    const plain = atk([[], []], 0);
    expect([atk([["badge"], []], 0) / plain, atk([["badge"], []], 1) / plain, atk([[], ["badge"]], 1) / plain]).toEqual([2, 1, 2]);
  });
});

describe("hooks first made for Crests: hits", () => {
  const moves: LabParts["moves"] = {
    tap: { power: 60 }, pair: { power: 20, multiHit: { hits: 2 } }, jab: { power: 40, flags: ["punch"] }, leech: { power: 60, onHitEffects: [{ type: "drain", percentOfDamage: 0.5 }] },
    wear: { power: 10, onHitEffects: [{ type: "stat", target: "target", stats: { spe: -1 }, chance: 100 }] }, tire: { power: 10, onHitEffects: [{ type: "stat", target: "self", stats: { spe: -1 } }] },
  };
  /** Species 1 with these hooks uses `move` on species 4: what it did, and the lines of the turn. */
  const strike = async (hooks: NonNullable<CrestDef["hooks"]>, move: string, before: (b: ReturnType<Awaited<ReturnType<typeof lab>>["singles"]>) => void = () => {}) => {
    const { one, singles } = await hooked(hooks, { moves });
    const b = singles([one("1", [move], badge)], [one("4", ["idle"])]), me = active(b, 0), foe = active(b, 1), hp = foe.hp;
    before(b);
    const lines = turn(b, [use(0)], [use(0)]);
    return { b, me, foe, lines, dealt: hp - foe.hp };
  };
  it("multiplyHits: an attack that hits once strikes 2 to 5 times for part of its power, and only the first hits have added effects", async () => {
    const many = { multiplyHits: [{ min: 2, max: 5, power: 0.4, effectHits: 2, limitsDrain: true }] };
    const plain = await strike({}, "tap"), often = await strike(many, "tap");
    expect([said(plain.lines, "Hit "), said(often.lines, "Hit 5 time(s)!")]).toEqual([0, 1]);
    expect(Math.abs(often.dealt - plain.dealt * 2)).toBeLessThan(plain.dealt * 0.35);
    // two of five hits lower the foe's Speed, and the user's own, and two drain
    expect([(await strike(many, "wear")).foe.boosts.spe, (await strike(many, "tire")).me.boosts.spe]).toEqual([-2, -2]);
    const drained = await strike(many, "leech", (b) => { active(b, 0).hp = 1; });
    expect(Math.abs(drained.me.hp - 1 - (drained.dealt * 2) / 5 / 2)).toBeLessThan(2.5);
    // moves that hit several times anyway are left alone
    expect(said((await strike(many, "pair")).lines, "Hit 2 time(s)!")).toBe(1);
  });
  it("multiplyHits with times: matching moves hit that many times as often", async () => {
    const four = { multiplyHits: [{ flags: ["punch"], times: 4, effectHits: 2 }] };
    const plain = await strike({}, "jab"), often = await strike(four, "jab");
    expect([said(often.lines, "Hit 4 time(s)!"), Math.abs(often.dealt - plain.dealt * 4) <= 4, said((await strike(four, "tap")).lines, "Hit ")]).toEqual([1, true, 0]);
  });
  it("parentalBond for matching moves only, with its own share, and each hit a turn of a move that grows", async () => {
    const { one, singles } = await hooked({ parentalBond: { flags: ["contact"], part: 0.3, eachIsTurn: true } }, { moves: {
      roll: { power: 30, flags: ["contact", "noparentalbond"], lockTurns: { turns: 5, doublesEachTurn: true } }, spin: { power: 30, flags: ["contact"], lockTurns: { turns: 5, doublesEachTurn: true } },
    } });
    const go = (move: string, turns: number) => { const b = singles([one("1", [move], badge)], [one("4", ["idle"], { ivs: { hp: 31 } as never })]); active(b, 1).hp = active(b, 1).maxHp; const all: string[] = []; for (let i = 0; i < turns; i++) all.push(...turn(b, [use(0)], [use(0)])); return { b, all }; };
    expect([said(go("touch", 1).all, "Hit 2 time(s)!"), said(go("hit", 1).all, "Hit "), said(go("roll", 1).all, "Hit ")]).toEqual([1, 0, 0]);
    const b = go("spin", 1).b;
    expect([active(b, 0).locked?.turns, active(b, 0).locked?.hits]).toEqual([3, 2]);
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).locked?.turns, active(b, 0).locked?.hits]).toEqual([1, 4]);
    // moves that are normally left out can be named
    const named = await hooked({ parentalBond: { flags: ["contact"], part: 0.3, eachIsTurn: true, even: ["roll"] } }, { moves: { roll: { power: 30, flags: ["contact", "noparentalbond"], lockTurns: { turns: 5, doublesEachTurn: true } } } });
    const c = named.singles([named.one("1", ["roll"], badge)], [named.one("4", ["idle"])]);
    expect([said(turn(c, [use(0)], [use(0)]), "Hit 2 time(s)!"), active(c, 0).locked?.turns]).toEqual([1, 3]);
  });
  it("returnsDamage: whoever hurts the holder loses part of it, and the holder gets as much back", async () => {
    const { one, singles } = await hooked({ returnsDamage: { part: 0.5 } }, { abilities: { hard: { noRecoil: true }, calm: { magicGuard: true } } });
    const go = (ability: string) => { const b = singles([one("1", ["idle"], badge)], [one("4", ["hit"], { ability })]), me = active(b, 0), foe = active(b, 1); turn(b, [use(0)], [use(0)]); return [me.maxHp - me.hp, foe.maxHp - foe.hp]; };
    const [left, lost] = go("hard"), [all, none] = go("calm");
    expect([lost, left, none]).toEqual([Math.floor(all / 2), all - Math.floor(all / 2), 0]);
  });
  it("enduresOnce: one knockout a battle leaves 1 HP, coming back in or not", async () => {
    const { one, singles } = await hooked({ enduresOnce: { message: "{name} hung on!" } }, { moves: { smash: { power: 250 } } });
    const b = singles([one("1", ["idle"], badge), one("3", ["idle"])], [one("4", ["smash", "idle"])]), me = active(b, 0);
    expect(said(turn(b, [use(0)], [use(0)]), "hung on!")).toBe(1);
    expect(me.hp).toBe(1);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(1)]);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 0 }], [use(0)]);
    expect(me.fainted).toBe(true);
  });
  it("moveEffects: matching moves do more than they say", async () => {
    const { one, singles } = await hooked({ moveEffects: [{ ids: ["hit"], effects: [{ type: "stat", target: "target", stats: { def: -1 } }] }] });
    const b = singles([one("1", ["hit", "beam"], badge)], [one("4", ["idle"])]);
    turn(b, [use(1)], [use(0)]); expect(active(b, 1).boosts.def).toBe(0);
    turn(b, [use(0)], [use(0)]); expect(active(b, 1).boosts.def).toBe(-1);
  });
  it("drainMultiplier: draining gives more, on top of an item that does the same", async () => {
    const drained = async (hooks: NonNullable<CrestDef["hooks"]>) => { const r = await strike(hooks, "leech", (b) => { active(b, 0).hp = 1; }); return [r.me.hp - 1, r.dealt]; };
    const [plain, d] = await drained({}), [more] = await drained({ drainMultiplier: 1.3 });
    expect([plain, Math.abs(more - (d / 2) * 1.3) <= 1]).toEqual([Math.max(1, Math.round(d / 2)), true]);
  });
  it("sparesSide: matching attacks do nothing to partners", async () => {
    const { one, doubles } = await hooked({ sparesSide: { flags: ["sound"] } }, { moves: { shout: { power: 40, flags: ["sound"], target: "allAdjacent" }, shake: { power: 40, target: "allAdjacent" } } });
    const go = (move: number, from: number) => {
      const b = doubles([one("1", ["shout", "shake", "idle"], badge), one("3", ["shout", "shake", "idle"])], [one("4", ["idle"]), one("5", ["idle"])]);
      turn(b, [use(from === 0 ? move : 2, 0), use(from === 1 ? move : 2, 1)], [use(0, 0), use(0, 1)]);
      return [b.sides[0].active[1 - from]!, b.sides[1].active[0]!].map((c) => c.hp < c.maxHp);
    };
    expect([go(0, 0), go(0, 1), go(1, 0)]).toEqual([[false, true], [false, true], [true, true]]);
  });
  it("what soaks up moves, or answers being hit, works beside the ability's own", async () => {
    const { one, singles } = await crested({ hooks: { onTryHit: { absorbType: "Fire", healPercent: 0.25 }, onDamagingHit: { stats: { spd: 1 } } }, breakable: ["onTryHit"] }, {
      abilities: { damp: { onTryHit: { absorbType: "Water", stats: { spa: 1 } }, onDamagingHit: { stats: { spe: 1 } } }, mold: { moldBreaker: true } },
      moves: { flame: { type: "Fire", power: 40 }, splash: { type: "Water", power: 40 } },
    });
    const go = (move: number, ability = "none") => { const b = singles([one("2", ["idle"], { ability: "damp", ...badge })], [one("4", ["flame", "splash", "hit"], { ability })]), me = active(b, 0); me.hp = 60; const lines = turn(b, [use(0)], [use(move)]); return [me.hp - 60, me.boosts.spa, me.boosts.spe, me.boosts.spd, said(lines, "[badge]") > 0, said(lines, "[damp]") > 0]; };
    expect(go(0)).toEqual([Math.floor((await crestHp()) / 4), 0, 0, 0, true, false]);
    expect(go(1)).toEqual([0, 1, 0, 0, false, true]);
    expect(go(2).slice(1, 4)).toEqual([0, 1, 1]);
    expect(go(0, "mold")[0]).toBeLessThan(0);
    async function crestHp() { return active(singles([one("2", ["idle"], badge)], [one("4", ["idle"])]), 0).maxHp; }
  });
});

describe("hooks first made for Crests: moves", () => {
  it("followUps: another move after its own, the first that could work, whether or not the first one hit, and only once", async () => {
    const { one, singles } = await hooked({ followUps: [{ ids: ["spit"], move: "spit" }, { exceptIds: ["fill"], move: "fill" }] }, { moves: {
      fill: { category: "status", target: "self", onHitEffects: [{ type: "stockpile", max: 2, stats: { def: 1 } }] }, spit: { power: 0, stockpilePower: 20, needsStockpile: true }, miss: { power: 40, accuracy: 1 },
    } });
    const b = singles([one("1", ["hit", "fill", "miss", "spit"], badge)], [one("4", ["idle"])]), me = active(b, 0);
    expect(order(turn(b, [use(0)], [use(0)]), "used hit!", "used fill!")).toEqual([1, 3]);
    expect([me.stockpile, me.ref.moves[1].pp, me.lastMoveId]).toEqual([1, 10, "hit"]);
    turn(b, [use(2)], [use(0)]);
    expect(me.boosts.def).toBe(2);
    expect(said(turn(b, [use(0)], [use(0)]), "used fill!")).toBe(0); // no room left: nothing is said
    expect(said(turn(b, [use(1)], [use(0)]), "used fill!")).toBe(1);
  });
  it("followUps with typeBestOf: the type that does most to the target", async () => {
    const { one, singles } = await hooked({ followUps: [{ damaging: true, move: "arc", typeBestOf: ["Water", "Grass", "Fire"], otherwise: "Normal" }] }, {
      moves: { arc: { power: 20, multiHit: { hits: 3 } }, wait: { category: "status", target: "self" } }, abilities: { damp: { onTryHit: { absorbType: "Water" } } },
    });
    const go = (foe: string, ability = "none") => { const b = singles([one("1", ["hit", "wait"], badge)], [one(foe, ["idle"], { ability })]); let seen = ""; const real = b.computeDamage.bind(b); b.computeDamage = (u, t, m, o) => { if (m.id === "arc") seen = o.moveType; return real(u, t, m, o); }; turn(b, [use(0)], [use(0)]); return seen; };
    expect([go("4"), go("2"), go("4", "damp")]).toEqual(["Water", "Grass", "Grass"]);
    const b = singles([one("1", ["wait"], badge)], [one("4", ["idle"])]);
    expect(said(turn(b, [use(0)], [use(0)]), "used arc!")).toBe(0);
  });
  it("typeByMove: takes on the type of such a move, every time", async () => {
    const { one, singles } = await hooked({ typeByMove: ["Water", "Grass"] }, { moves: { splash: { type: "Water", power: 10 }, vine: { type: "Grass", power: 10 } } });
    const b = singles([one("1", ["hit", "splash", "vine"], badge)], [one("4", ["idle"])]), seen: string[][] = [];
    for (const i of [0, 1, 2, 1]) { turn(b, [use(i)], [use(0)]); seen.push(active(b, 0).types); }
    expect(seen).toEqual([["Fire"], ["Water"], ["Grass"], ["Water"]]);
  });
  it("modeByCategory: its first move, then the attack it picks, decide its type and which attacking stat is which", async () => {
    const { one, singles } = await hooked({ modeByCategory: { physical: "Earth", special: "Water", trades: ["atk", "spa"] } });
    const b = singles([one("1", ["beam", "hit", "idle"], badge), one("3", ["idle"])], [one("4", ["quick"])]), me = active(b, 0), { atk, spa } = me.stats;
    expect(me.types).toEqual(["Water"]);
    // before anyone moves, even the faster foe
    expect(order(turn(b, [use(1)], [use(0)]), "Earth type!", "used quick!", "used hit!").every((x, i, a) => x >= 0 && (!i || x > a[i - 1]))).toBe(true);
    expect([me.types, me.stats.atk, me.stats.spa]).toEqual([["Earth"], spa, atk]);
    turn(b, [use(2)], [use(0)]); expect(me.types).toEqual(["Earth"]);
    turn(b, [use(0)], [use(0)]); expect([me.types, me.stats.atk, me.stats.spa]).toEqual([["Water"], atk, spa]);
    turn(b, [use(1)], [use(0)]);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    expect([me.types, me.stats.atk]).toEqual([["Fire"], atk]);
  });
  it("skipsWaits: no charging and no recharging for matching moves", async () => {
    const parts: LabParts = { moves: { sunray: { power: 40, charge: { message: "{name} glows!" } }, blast: { power: 40, recharge: true }, dig: { power: 40, charge: { message: "{name} digs!", invulnerable: "underground" } as never } } };
    const { one, singles } = await hooked({ skipsWaits: { ids: ["sunray", "blast"] } }, parts);
    const b = singles([one("1", ["sunray", "blast", "dig"], badge)], [one("4", ["idle"])]), foe = active(b, 1);
    const go = (i: number) => { const hp = foe.hp; turn(b, [use(i)], [use(0)]); return foe.hp < hp; };
    expect([go(0), go(1), go(0), go(2)]).toEqual([true, true, true, false]);
  });
  it("categoryByAttack and usableWithoutBerry name moves", async () => {
    const { one, singles, data } = await hooked({ categoryByAttack: ["beam"], usableWithoutBerry: ["burp"] }, { moves: { burp: { power: 40, needsBerryEaten: true } } });
    const b = singles([one("1", ["beam", "burp"], badge)], [one("4", ["burp", "idle"])]), me = active(b, 0);
    me.stats.atk = 999; expect(b.asUsedBy(me, data.getMove("beam")).category).toBe("physical");
    me.stats.spa = 1000; expect(b.asUsedBy(me, data.getMove("beam")).category).toBe("special");
    turn(b, [use(1)], [use(0)]);
    expect([active(b, 1).hp < active(b, 1).maxHp, me.hp === me.maxHp]).toEqual([true, true]);
  });
  it("stances: attacking on entry, on guard after a guard move, back before the next attack", async () => {
    const { one, singles } = await hooked({ stances: { guardMoves: ["brace"], attack: { atk: 1 }, guard: { def: 1, spd: 1 } }, onResidual: [{ stance: "guard", healPercent: 0.1 }] }, { moves: { brace: { category: "status", target: "self" } } });
    const b = singles([one("1", ["hit", "brace", "idle"], badge)], [one("4", ["idle"])]), me = active(b, 0), now = () => [me.boosts.atk, me.boosts.def, me.boosts.spd, me.stance];
    expect(now()).toEqual([1, 0, 0, "attack"]);
    me.hp = 50;
    turn(b, [use(1)], [use(0)]);
    expect([...now(), me.hp]).toEqual([0, 1, 1, "guard", 50 + Math.floor(me.maxHp * 0.1)]);
    turn(b, [use(2)], [use(0)]); expect(now()[3]).toBe("guard");
    const lines = turn(b, [use(0)], [use(0)]);
    expect([now(), order(lines, "attacking stance", "used hit!")]).toEqual([[1, 0, 0, "attack"], [1, 5]]);
  });
});

describe("hooks first made for Crests: the end of a turn", () => {
  it("onResidual heals allies too, by the number of fainted foes, or gives a status", async () => {
    const both = await hooked({ onResidual: [{ allies: true, healPercent: 0.1 }] });
    const d = both.doubles([both.one("1", ["idle"], badge), both.one("3", ["idle"])], [both.one("4", ["idle"]), both.one("5", ["idle"])]), pair = d.sides[0].active.map((c) => c!);
    for (const c of pair) c.hp = 10;
    turn(d, [use(0, 0), use(0, 1)], [use(0, 0), use(0, 1)]);
    expect(pair.map((c) => c.hp)).toEqual(pair.map((c) => 10 + Math.floor(c.maxHp / 10)));
    const count = await hooked({ onResidual: [{ perFaintedFoe: true, healPercent: 0.05 }] });
    const s = count.singles([count.one("1", ["idle"], badge)], [count.one("4", ["idle"]), count.one("3", ["idle"]), count.one("5", ["idle"])]), me = active(s, 0);
    me.hp = 10; turn(s, [use(0)], [use(0)]); expect(me.hp).toBe(10);
    s.sides[1].party[1].hp = s.sides[1].party[2].hp = 0;
    turn(s, [use(0)], [use(0)]); expect(me.hp).toBe(10 + Math.floor(me.maxHp * 0.1));
    const ill = await hooked({ onResidual: [{ status: "psn" }], poisonHeal: true });
    const p = ill.singles([ill.one("1", ["idle"], badge)], [ill.one("4", ["idle"])]);
    active(p, 0).hp = 10; turn(p, [use(0)], [use(0)]); expect([active(p, 0).status, active(p, 0).hp]).toEqual(["psn", 10]);
    turn(p, [use(0)], [use(0)]); expect(active(p, 0).hp).toBe(10 + Math.floor(active(p, 0).maxHp / 8));
  });
  it("foeTurnEnd: takes HP from the foes it fits, by the first entry that does, and can give it to the holder", async () => {
    const { one, singles } = await hooked({ foeTurnEnd: [{ percent: 0.125, foe: { statuses: ["par"] }, drains: true, message: "{foe} feeds {name}!" }, { percent: 0.0625, foe: { statuses: ["psn"] } }] }, { abilities: { calm: { magicGuard: true } } });
    const go = (status: "par" | "psn" | null, ability = "none") => { const b = singles([one("1", ["idle"], badge)], [one("4", ["idle"], { ability })]), me = active(b, 0), foe = active(b, 1); me.hp = 10; foe.status = status; const lines = turn(b, [use(0)], [use(0)]); return [Math.round(((foe.maxHp - foe.hp) / foe.maxHp) * 16), me.hp > 10, said(lines, "feeds Emberkit!")]; };
    expect([go(null), go("par"), go("psn"), go("par", "calm")]).toEqual([[0, false, 0], [2, true, 1], [3, false, 0], [0, false, 0]]); // poison itself takes 2/16
  });
  it("foeTurnEnd by the turns a foe has been out, or in a cycle that starts anywhere", async () => {
    const lost = async (hooks: NonNullable<CrestDef["hooks"]>, first?: number) => { // which of the three shares it is, each turn
      const { one, singles } = await hooked(hooks);
      const b = singles([one("1", ["idle"], badge)], [one("4", ["idle"])]), foe = active(b, 1), all: number[] = [];
      if (first !== undefined) b.rng.next = () => first;
      for (let i = 0; i < 4; i++) { const hp = foe.hp; turn(b, [use(0)], [use(0)]); all.push([0.05, 0.1, 0.15].findIndex((x) => Math.floor(foe.maxHp * x) === hp - foe.hp)); }
      return all;
    };
    expect(await lost({ foeTurnEnd: [{ percent: 0.05, upTo: 0.15 }] })).toEqual([0, 1, 2, 2]);
    expect(await lost({ foeTurnEnd: [{ cycle: [0.05, 0.1, 0.15] }] }, 0.5)).toEqual([1, 2, 0, 1]);
  });
  it("doublesTurnEnd: what happens then happens twice, though the turn is over once", async () => {
    const { one, singles } = await hooked({ doublesTurnEnd: true }, { items: { crumbs: { endOfTurnHealPercent: 0.0625 } }, sides: { calm: { name: "Calm", defaultTurns: 5 } as never } });
    const go = (species: string) => { const b = singles([one(species, ["idle"], badge)], [one("4", ["idle"], { item: "crumbs" })]), me = active(b, 0), foe = active(b, 1); foe.hp = 20; me.status = "psn"; b.sides[1].conditions.set("calm", { turns: 5 } as never); turn(b, [use(0)], [use(0)]); return [foe.hp - 20, Math.round(((me.maxHp - me.hp) / me.maxHp) * 8), foe.maxHp, b.turn]; };
    const [once, hurt, max, n] = go("3"), [twice, more, , m] = go("1");
    expect([once, hurt, twice, more, m]).toEqual([Math.floor(max / 16), 1, Math.floor(max / 16) * 2, 2, n]);
  });
  it("unhinderedByStatus: it can have a status, which then does nothing to it", async () => {
    const { one, singles, data } = await hooked({ unhinderedByStatus: true });
    const go = (species: string, status: "brn" | "par" | "psn" | "slp" | "frz") => {
      const b = singles([one(species, ["hit"], badge)], [one("4", ["idle"])]), me = active(b, 0), foe = active(b, 1);
      b.rng.next = () => 0.21; me.status = status; me.sleepTurns = 2;
      const speed = b.stat(me, "spe") / me.stats.spe, power = b.computeDamage(me, foe, data.getMove("hit"), { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
      turn(b, [use(0)], [use(0)]);
      return { acted: foe.hp < foe.maxHp, whole: me.hp === me.maxHp, speed, power, status: me.status };
    };
    for (const s of ["brn", "par", "psn", "slp", "frz"] as const) expect(go("1", s)).toMatchObject({ acted: true, whole: true, speed: 1, status: s });
    expect([go("3", "par").acted, go("3", "slp").acted, go("3", "psn").whole, go("1", "brn").power > go("3", "brn").power * 1.5]).toEqual([false, false, false, true]);
  });
});

describe("hooks first made for Crests: coming in", () => {
  it("replaceType, setSide and selfStatus", async () => {
    const { one, singles } = await hooked({ onSwitchIn: { replaceType: { from: "Fire", to: "Grass" }, setSide: { id: "breeze", turns: 1 }, selfStatus: "psn" } }, { sides: { breeze: { name: "Breeze", defaultTurns: 4 } as never }, abilities: { pure: { statusImmunities: ["psn", "tox"] } } });
    const b = singles([one("1", ["idle"], badge), one("3", ["idle"])], [one("4", ["idle"])]), me = active(b, 0);
    expect([me.types, me.status, b.sides[0].conditions.has("breeze"), b.sides[1].conditions.has("breeze")]).toEqual([["Grass"], "psn", true, false]);
    turn(b, [use(0)], [use(0)]); expect(b.sides[0].conditions.has("breeze")).toBe(false);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]); expect(me.types).toEqual(["Fire"]);
    expect(active(singles([one("1", ["idle"], { ability: "pure", ...badge })], [one("4", ["idle"])]), 0).status).toBe(null);
  });
  it("useMove and useFirstOf: a move of its own accord, without PP or being its last move", async () => {
    const parts: LabParts = { moves: { brace: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { def: 1 } }] }, rush: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { spe: 1 } }] } } };
    const a = await hooked({ onSwitchIn: { useMove: "brace" } }, parts), b1 = a.singles([a.one("1", ["idle"], badge)], [a.one("4", ["idle"])]);
    expect([active(b1, 0).boosts.def, active(b1, 0).lastMoveId, said(b1.log, "used brace!")]).toEqual([1, null, 1]);
    const c = await hooked({ onSwitchIn: { useFirstOf: ["brace", "rush"] } }, parts), b2 = c.singles([c.one("1", ["idle", "rush", "brace"], badge)], [c.one("4", ["idle"])]);
    expect([active(b2, 0).boosts.spe, active(b2, 0).boosts.def, active(b2, 0).ref.moves[1].pp]).toEqual([1, 0, 10]);
    expect(said(c.singles([c.one("1", ["idle"], badge)], [c.one("4", ["idle"])]).log, "used")).toBe(0);
  });
  it("inWeather: other base stats, types and ability while the weather lasts, the same share of HP", async () => {
    const wet = { hp: 100, atk: 70, def: 80, spa: 70, spd: 80, spe: 70 };
    const { one, singles } = await crested({ inWeather: { downpour: { baseStats: wet, types: ["Water"], ability: "swim" } } }, { abilities: { swim: {}, own: {} } });
    const b = singles([one("1", ["idle"], { ability: "own", ...badge }), one("3", ["idle"])], [one("4", ["idle"])]), me = active(b, 0), dry = { ...me.stats };
    me.hp = Math.floor(me.maxHp / 2);
    b.setWeather("downpour", 2);
    b.syncWeatherTypes();
    expect([me.types, me.ability, me.stats.def > dry.def, me.maxHp - dry.hp, Math.abs(me.hp / me.maxHp - 0.5) < 0.01]).toEqual([["Water"], "swim", true, 55, true]);
    turn(b, [use(0)], [use(0)]); turn(b, [use(0)], [use(0)]);
    expect([b.weather, me.types, me.ability, me.stats]).toEqual([null, ["Fire"], "own", dry]);
    b.setWeather("downpour", 5); b.syncWeatherTypes();
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    expect([me.stats, me.ability, me.types]).toEqual([dry, "own", ["Fire"]]);
  });
  it("copiesDisguise: the disguise lends its ability and the bonus of its types", async () => {
    const { one, singles } = await crested({ copiesDisguise: { except: ["rare"] } }, { abilities: { mask: { illusion: true }, brisk: { statMultipliers: [{ stats: { spe: 2 } }] }, rare: {} } });
    const go = (last: string) => { const b = singles([one("1", ["idle"], { ability: "mask", ...badge }), one("4", ["idle"]), one("2", ["idle"], { ability: last })], [one("4", ["idle", "hit"])]), me = active(b, 0); return { b, me }; };
    const { b, me } = go("brisk");
    expect([me.name, me.ability, ["Fire", "Water", "Grass"].map((t) => b.stabFor(me, t))]).toEqual(["Rillfin", "brisk", [1.5, 1.5, 1]]);
    turn(b, [use(0)], [use(1)]);
    expect([me.name, me.ability]).toEqual(["Emberkit", "brisk"]);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    expect([me.ability, me.lentTypes]).toEqual(["mask", []]);
    expect([go("rare").me.ability, go("rare").b.stabFor(go("rare").me, "Water")]).toEqual(["mask", 1.5]);
  });
  it("abilityByItem: a second ability by what it holds, which Mold Breaker gets past", async () => {
    const parts: LabParts = {
      crests: { emblem: [{ species: ["1"], abilityByItem: { none: "sharp", "stone-crystal": "proud" } }] },
      abilities: { sharp: { critStage: 1 }, proud: { onSwitchIn: { selfStats: { spe: 1 } }, sturdy: true }, plain: { critStage: 1 }, mold: { moldBreaker: true } },
    };
    const { one, singles } = await lab(parts);
    const go = (item?: string) => { const b = singles([one("1", ["idle"], { ability: "plain", item })], [one("4", ["idle"], { ability: "mold" })], { crests: [["emblem"], []] }); return { b, me: active(b, 0) }; };
    expect([go().me.hooks.critStage, go().me.secondAbility]).toEqual([2, "sharp"]);
    const { b, me } = go("stone-crystal");
    expect([me.hooks.critStage, me.boosts.spe, !!me.hooks.sturdy, !!b.defHooks(active(b, 1), me).sturdy, b.hookName(me, "sturdy")]).toEqual([1, 1, true, false, "proud"]);
    me.item = null;
    expect(me.hooks.critStage).toBe(2);
  });
});

describe("hooks first made for Crests: conditions and wards", () => {
  it("notTypes and stance, and a ward for the whole side", async () => {
    const { one, doubles } = await hooked({ sideStatusImmunities: [{ notTypes: ["Air"], blocks: ["slp"] }] }, { moves: { lull: { category: "status", onHitEffects: [{ type: "status", status: "slp" }] }, sting: { category: "status", onHitEffects: [{ type: "status", status: "psn" }] } } });
    const go = (target: string, move: number) => { const b = doubles([one("1", ["idle"], badge), one(target, ["idle"])], [one("4", ["lull", "sting", "idle"]), one("5", ["idle"])]); turn(b, [use(0, 0), use(0, 1)], [use(move, 0, at(0, 1)), use(0, 1)]); return b.sides[0].active[1]!.status; };
    expect([go("3", 0), go("5", 0), go("3", 1)]).toEqual([null, "slp", "psn"]);
  });
});

describe("a copied dance and the field", () => {
  it("the first dancer's move still does its part to the field", async () => {
    const { one, singles, data } = await lab({ moves: { sway: { category: "status", target: "self", flags: ["dance"] } }, abilities: { mimic: { copiesDanceMoves: true } } });
    data.terrains.set("stage", { id: "stage", name: "Stage", typeMultipliers: {}, defaultTurns: 0, transitions: [{ moveIds: ["sway"], to: null, message: "The stage falls apart!" }] } as never);
    for (const ability of ["none", "mimic"]) {
      const b = singles([one("1", ["sway"])], [one("4", ["idle"], { ability })]);
      b.setTerrain("stage");
      expect(said(turn(b, [use(0)], [use(0)]), "falls apart!")).toBe(1);
      expect(b.terrain).toBe(null);
    }
  });
});
