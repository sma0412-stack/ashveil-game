import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import type { Battle, BattleCreature } from "../src/battle/battle";
import { active, battle, refStat } from "./helpers";
import { lab, turn, use } from "./lab";

// Fixture species: 1 Fire (atk 60, def 45, spa 70, spd 50), 3 Grass (atk 60, def 60, spa 50, spd 55), 4 Stone/Earth. Level 50, best roll, no crit.
const ATK = refStat(60, 50), DEF = refStat(60, 50);
/** The formula without any multiplier. */
const plain = (power: number, a = ATK, d = DEF) => Math.trunc(Math.trunc(Math.trunc(22 * power * a) / d) / 50) + 2;
/** Multipliers chained in 4096ths, then used once: halves are rounded down. */
const chained = (v: number, ...m: number[]) => Math.trunc((v * m.reduce((c, x) => Math.floor((c * Math.round(x * 4096) + 2048) / 4096), 4096) + 2047) / 4096);
const lost = (c: BattleCreature) => c.maxHp - c.hp;
const hitFor = (b: Battle, move = 0) => { const t = active(b, 1); t.hp = t.maxHp; turn(b, [use(move)], [use(0)]); return lost(t); };

describe("how damage is worked out", () => {
  const smack: Partial<MoveDef> = { power: 55 };
  it("multipliers on the damage are chained and applied once", async () => {
    const { data, one, singles } = await lab({ moves: { smack }, abilities: { angry: { damageDealt: [{ multiplier: 1.2 }] } }, items: { orb: { damageMultiplier: 1.3 } } });
    let apart = 0;
    for (const power of [40, 45, 50, 55, 60, 65, 70, 75, 80]) {
      data.moves.get("smack")!.power = power;
      expect(hitFor(singles([one("1", ["smack"], { ability: "angry", item: "orb" })], [one("3", ["idle"])]))).toBe(chained(plain(power), 1.3, 1.2));
      if (chained(chained(plain(power), 1.3), 1.2) !== chained(plain(power), 1.3, 1.2)) apart++;
    }
    expect(apart).toBeGreaterThan(0); // one after the other would sometimes give something else
  });
  it("a multiplier can sit on the power, on the attacking stat or on the damage", async () => {
    const hooks: Record<string, AbilityHooks> = { power: { basePower: [{ multiplier: 1.5 }] }, stat: { basePower: [{ multiplier: 1.5, as: "stat" }] }, damage: { damageDealt: [{ multiplier: 1.5 }] } };
    const { one, singles } = await lab({ moves: { smack }, abilities: hooks });
    const want = { power: plain(chained(55, 1.5)), stat: plain(55, chained(ATK, 1.5)), damage: chained(plain(55), 1.5) };
    for (const ability of ["power", "stat", "damage"] as const) expect(hitFor(singles([one("1", ["smack"], { ability })], [one("3", ["idle"])]))).toBe(want[ability]);
    // the same on the receiving end
    const soft: Record<string, AbilityHooks> = { stat: { damageTaken: [{ multiplier: 0.5, as: "stat" }] }, power: { damageTaken: [{ multiplier: 1.25, as: "power" }] } };
    const l = await lab({ moves: { smack }, abilities: soft });
    expect(hitFor(l.singles([l.one("1", ["smack"])], [l.one("3", ["idle"], { ability: "stat" })]))).toBe(plain(55, chained(ATK, 0.5)));
    expect(hitFor(l.singles([l.one("1", ["smack"])], [l.one("3", ["idle"], { ability: "power" })]))).toBe(plain(chained(55, 1.25)));
  });
  it("an ability for weak moves looks at a doubled base power, not at a multiplier that comes later", async () => {
    const pb = (as?: "base"): Partial<MoveDef> => ({ power: 50, powerBoost: [{ when: "userStatus", multiplier: 2, ...(as ? { as } : {}) }] });
    const { one, singles } = await lab({ moves: { early: pb("base"), later: pb(), late: { power: 50, powerBoost: [{ when: "userStatus", multiplier: 2, as: "damage" }] } }, abilities: { deft: { basePower: [{ maxPower: 60, multiplier: 1.5 }] } } });
    const b = singles([one("1", ["early", "later", "late"], { ability: "deft" })], [one("3", ["idle"])]);
    active(b, 0).status = "par";
    b.rng = new ScriptedRng() as never;
    expect(hitFor(b, 0)).toBe(plain(100));
    expect(hitFor(b, 1)).toBe(plain(chained(50, 1.5, 2)));
    expect(hitFor(b, 2)).toBe(chained(plain(chained(50, 1.5)), 2));
  });
  it("Mold Breaker gets past what an ability does for the defenses, unless it can't be ignored", async () => {
    const wall = { statMultipliers: [{ stats: { def: 2 } }], damageTaken: [{ multiplier: 0.5 }] };
    const { one, singles } = await lab({ moves: { smack }, abilities: { wall, fort: { ...wall, notIgnorable: true }, breaker: { moldBreaker: true } } });
    const run = (mine: string, theirs: string) => hitFor(singles([one("1", ["smack"], { ability: mine })], [one("3", ["idle"], { ability: theirs })]));
    const held = chained(plain(55, ATK, 2 * DEF), 0.5);
    expect(run("none", "wall")).toBe(held);
    expect(run("breaker", "wall")).toBe(plain(55));
    expect(run("breaker", "fort")).toBe(held);
  });
  it("Hustle's boost is applied by itself before the others are chained", async () => {
    const { one, singles } = await lab({ moves: { smack }, abilities: { eager: { statMultipliers: [{ stats: { atk: 1.5 }, alone: true }] } }, items: { band: { statMultipliers: { atk: 1.1 } } } });
    expect(hitFor(singles([one("1", ["smack"], { ability: "eager", item: "band" })], [one("3", ["idle"])]))).toBe(plain(55, chained(chained(ATK, 1.5), 1.1)));
  });
  it("Photon Geyser hits physically when Attack with its stages is higher", async () => {
    const { one, singles } = await lab({ moves: { geyser: { power: 55, category: "special", categoryByAttack: true } } });
    const b = singles([one("1", ["geyser"])], [one("3", ["idle"])]);
    expect(hitFor(b)).toBe(plain(55, refStat(70, 50), refStat(55, 50)));
    active(b, 0).boosts.atk = 2;
    expect(hitFor(b)).toBe(plain(55, 2 * ATK, DEF));
  });
  it("a move called by another goes by that one's PP, and Me First strengthens every hit", async () => {
    const { one, singles } = await lab({ moves: {
      trump: { power: 0, variablePower: { kind: "ppLeft" } }, copy: { category: "status", callsMove: { from: "targetChosen" } }, first: { category: "status", callsMove: { from: "targetChosen", powerMultiplier: 1.5 } },
      gang: { power: 0, partyHits: { base: 5, divisor: 10 } },
    } });
    const b = singles([one("1", ["copy", "trump"])], [one("3", ["trump"])]), run = (mv: number) => { const t = active(b, 1); t.hp = t.maxHp; turn(b, [use(mv)], [use(0)]); return lost(t); };
    active(b, 0).ref.moves[1].pp = 1;
    expect(run(0)).toBe(plain(40));
    expect(run(1)).toBe(plain(200)); // its own last PP
    const c = singles([one("1", ["copy", "first"])], [one("3", ["gang"])]), gang = (mv: number) => { const t = active(c, 1); t.hp = t.maxHp; turn(c, [use(mv)], [use(0)]); return lost(t); };
    expect([gang(0), gang(1)]).toEqual([plain(5 + 6), plain(chained(5 + 6, 1.5))]);
  });
  it("a charge and Flash Fire keep their own places", async () => {
    const { one, singles } = await lab({
      moves: { smack, juice: { category: "status", target: "self", onHitEffects: [{ type: "volatile", volatile: "juiced" }] }, spark: { category: "status", target: "self", onHitEffects: [{ type: "volatile", volatile: "lit" }] } },
      volatiles: { juiced: { powerBoost: { multiplier: 1.5, consumedOnUse: true } }, lit: { powerBoost: { multiplier: 1.5, as: "stat" } } },
    });
    const b = singles([one("1", ["smack", "juice", "spark"])], [one("3", ["idle"])]);
    turn(b, [use(1)], [use(0)]);
    expect(hitFor(b)).toBe(plain(chained(55, 1.5)));
    turn(b, [use(2)], [use(0)]);
    expect(hitFor(b)).toBe(plain(55, chained(ATK, 1.5)));
    expect(hitFor(b)).toBe(plain(55, chained(ATK, 1.5))); // this one stays
  });
});

describe("accuracy, weight and comparisons", () => {
  it("accuracy multipliers count before the stages", async () => {
    const { data, one } = await lab({ moves: { lob: { power: 40, accuracy: 85 } }, items: { lens: { accuracyMultiplier: 1.1 } } });
    const hits = (roll: number) => {
      const b = battle(data, [one("1", ["lob"], { item: "lens" })], [one("3", ["idle"])], {}, new ScriptedRng([], roll));
      active(b, 0).boosts.acc = -1;
      return hitFor(b) > 0;
    };
    // 85 -> 94, then three quarters of it: 70. The other way round it would be 69.
    expect(hits(0.695)).toBe(true);
    expect(hits(0.7)).toBe(false);
  });
  it("weights are kept in tenths of a kilogram and cut; what was shed stays off until the creature leaves", async () => {
    const { data, one, singles } = await lab({ moves: { shed: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { spe: 1 } }, { type: "loseWeight", kg: 100, message: "{name} became nimble!" }] } }, abilities: { light: { weightMultiplier: 0.5 }, breaker: { moldBreaker: true } } });
    data.species.get("1")!.weightKg = 6.9;
    data.species.get("4")!.weightKg = 250;
    const b = singles([one("4", ["shed"]), one("1", ["idle"], { ability: "light" })], [one("1", ["idle"], { ability: "light" })]);
    const heavy = active(b, 0);
    expect(b.weightOf(active(b, 1))).toBe(34); // half of 69, cut
    expect(b.weightOf(active(b, 1), heavy)).toBe(34);
    heavy.takeAbility("breaker");
    expect(b.weightOf(active(b, 1), heavy)).toBe(69);
    expect(turn(b, [use(0)], [use(0)]).some((l) => l.includes("became nimble"))).toBe(true);
    expect(b.weightOf(heavy)).toBe(1500);
    turn(b, [use(0)], [use(0)]);
    expect(b.weightOf(heavy)).toBe(500);
    turn(b, [use(0)], [use(0)]);
    expect(b.weightOf(heavy)).toBe(1); // never below 0.1 kg
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 0 }], [use(0)]);
    expect(b.weightOf(active(b, 0))).toBe(2500);
  });
  it("Download compares the foes' defenses with their stages, but without items and abilities", async () => {
    const { one, singles } = await lab({ abilities: { scan: { onSwitchIn: { download: true } }, wall: { statMultipliers: [{ stats: { def: 2 } }] } }, items: { plate: { statMultipliers: { def: 2 } } } });
    // def 60 > spd 55 without help: Sp. Atk
    const run = (o = {}, stage = 0) => {
      const b = singles([one("4", ["idle"]), one("1", ["idle"], { ability: "scan" })], [one("1", ["idle"], o)]); // def 45 < spd 50
      active(b, 1).boosts.def = stage;
      turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
      return [active(b, 0).boosts.atk, active(b, 0).boosts.spa];
    };
    expect(run()).toEqual([1, 0]);
    expect(run({ ability: "wall", item: "plate" })).toEqual([1, 0]);
    expect(run({}, 1)).toEqual([0, 1]);
  });
  it("a weather keeps its effect off a creature that is sheltered from it, for moves that hit it and for its own", async () => {
    const { one, singles } = await lab({ moves: { wet: { type: "Water", power: 55 } }, items: { shade: { ignoresWeather: ["downpour"] } } });
    const run = (mine: object, theirs: object) => { const b = singles([one("1", ["wet"], mine)], [one("5", ["idle"], theirs)]); b.setWeather("downpour", 5); return hitFor(b); };
    const dry = plain(55, ATK, refStat(100, 50)), wet = Math.trunc((dry * 1.5 * 4096 + 2047) / 4096);
    expect(run({}, {})).toBe(wet);
    expect(run({}, { item: "shade" })).toBe(dry);
    expect(run({ item: "shade" }, {})).toBe(wet); // it is the target that counts for damage
  });
});
