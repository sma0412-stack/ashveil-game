import { describe, expect, it } from "vitest";
import { ScriptedRng } from "../src/core/rng";
import { active, battle } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const swap = (partyIndex: number, slot = 0) => ({ kind: "switch" as const, slot, partyIndex });

describe("when abilities act", () => {
  it("Berserk waits for the whole move, and the healing berry waits for it", async () => {
    const { one, singles } = await lab({
      moves: { twin: { power: 20, multiHit: { min: 2, max: 2 } as never } },
      abilities: { rager: { afterHitBelow: { threshold: 0.5, stats: { spa: 1 } } } },
      items: { berry: { pinchHeal: { belowPercent: 50, amount: 10 } } },
    });
    const b = singles([one("1", ["twin", "hit"])], [one("3", ["idle"], { ability: "rager", item: "berry" })]);
    const t = active(b, 1), half = Math.floor(t.maxHp / 2);
    t.hp = half + 1;
    const [rose, ate] = order(turn(b, [use(1)], [use(0)]), "Sp. Atk rose", "berry");
    expect(rose >= 0 && rose < ate).toBe(true);
    t.hp = half;
    turn(b, [use(0)], [use(0)]);
    expect(t.boosts.spa).toBe(1); // it was already below
    t.hp = half + 1;
    const [hits, late] = order(turn(b, [use(0)], [use(0)]), "Hit 2 time", "Sp. Atk rose");
    expect(hits >= 0 && hits < late).toBe(true);
    expect(t.boosts.spa).toBe(2); // once for the two hits
  });
  it("an ability that can't have a status or a confusion shakes it off when its holder comes in or is given it", async () => {
    const { one, singles } = await lab({
      moves: { gift: { category: "status", onHitEffects: [{ type: "setAbility", ability: "calm" }] } },
      abilities: { limber: { statusImmunities: ["par"], shedsBlocked: true }, calm: { volatileImmunities: ["confusion"], shedsBlocked: true } },
    });
    const b = singles([one("1", ["idle"]), one("3", ["gift"], { ability: "limber" })], [one("4", ["idle"])]);
    active(b, 1).volatiles.set("confusion", 9);
    b.sides[0].party[1].status = "par";
    turn(b, [swap(1)], [use(0)]);
    expect(active(b, 0).status).toBeNull();
    expect(active(b, 1).volatiles.has("confusion")).toBe(true);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).volatiles.has("confusion")).toBe(false);
  });
  it("a creature that counts as asleep can be hit by moves for sleepers and can use its own", async () => {
    const { one, singles } = await lab({
      moves: { feast: { power: 60, needsTargetAsleep: true }, snore: { power: 40, asleepOnly: true } },
      abilities: { dozy: { countsAsleep: true, statusImmunities: ["slp"] } },
    });
    const b = singles([one("1", ["feast"])], [one("4", ["snore"], { ability: "dozy" })]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).hp).toBeLessThan(active(b, 1).maxHp);
    expect(active(b, 0).hp).toBeLessThan(active(b, 0).maxHp);
    const c = singles([one("1", ["feast"])], [one("4", ["snore"])]);
    turn(c, [use(0)], [use(0)]);
    expect([active(c, 0), active(c, 1)].every((x) => x.hp === x.maxHp)).toBe(true);
  });
  it("Pastel Veil cures its ally when either of them comes in", async () => {
    const { one, doubles } = await lab({ abilities: { veil: { allyStatusImmunities: ["psn", "tox"], curesAllies: true, shedsBlocked: true } } });
    const b = doubles([one("1", ["idle"]), one("1", ["idle"]), one("3", ["idle"], { ability: "veil" }), one("2", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    active(b, 0, 0).status = "psn";
    b.sides[0].party[3].status = "tox";
    turn(b, [use(0), swap(2, 1)], [use(0), use(0, 1)]);
    expect(active(b, 0, 0).status).toBeNull();
    turn(b, [swap(3), use(0, 1)], [use(0), use(0, 1)]);
    expect(active(b, 0, 0).ref.speciesId).toBe("2");
    expect(active(b, 0, 0).status).toBeNull();
  });
  it("Slow Start counts whole turns and not the one it was sent in on", async () => {
    const { one, singles } = await lab({ abilities: { slow: { statMultipliers: [{ stats: { spe: 0.5 }, activeTurnsBelow: 2 }] } } });
    const b = singles([one("4", ["idle"]), one("1", ["idle"], { ability: "slow" })], [one("4", ["idle"])]);
    turn(b, [swap(1)], [use(0)]);
    const first = () => turn(b, [use(0)], [use(0)]).find((l) => l.includes("used"))!.startsWith("Foe") ? "foe" : "own";
    expect([first(), first(), first()]).toEqual(["foe", "foe", "own"]);
  });
  it("Effect Spore decides between its statuses with one roll, and not for those immune to powder", async () => {
    const { data, one } = await lab({ abilities: { spores: { onContact: { statusChances: [["slp", 11], ["par", 10], ["psn", 9]], blockedByFlag: "powder" } }, sealed: { onImmunity: { flags: ["powder"] } as never } } });
    const after = (roll: number, ability = "none") => {
      const b = battle(data, [one("1", ["touch"], { ability })], [one("4", ["idle"], { ability: "spores" })], {}, new ScriptedRng([], roll));
      turn(b, [use(0)], [use(0)]);
      return active(b, 0).status;
    };
    expect([0.1, 0.2, 0.29, 0.31].map((r) => after(r))).toEqual(["slp", "par", "psn", null]);
    expect(after(0.1, "sealed")).toBeNull();
  });
  it("Mold Breaker only counts while its holder's own move is carried out", async () => {
    const { one, singles } = await lab({
      moves: {
        spikes: { category: "status", target: "self", priority: 4, onHitEffects: [{ type: "volatile", volatile: "spiky" }] }, grip: { category: "status", onHitEffects: [{ type: "volatile", volatile: "gripped" }] },
        sneer: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] }, omen: { power: 60, delayed: { turns: 2, message: "{name} foresaw an attack!" } }, flame: { type: "Fire", power: 20 },
      },
      volatiles: { spiky: { duration: 1, protect: { contact: { stats: { atk: -1 } } } }, gripped: { residualStats: { def: -1 } } },
      abilities: { breaker: { moldBreaker: true }, firm: { preventStatDrops: true }, wall: { damageTaken: [{ multiplier: 0.5 }] },
        hot: { onDamagingHit: { types: ["Fire"], stats: { atk: 1 }, ignorable: true } }, proud: { onDamagingHit: { types: ["Fire"], stats: { atk: 1 } } } },
    });
    const b = singles([one("2", ["sneer", "spikes", "grip"], { ability: "breaker" })], [one("4", ["touch", "idle"], { ability: "firm" })]), foe = active(b, 1);
    turn(b, [use(1)], [use(0)]);
    expect(foe.boosts.atk).toBe(0); // it ran into the guard with a move of its own
    turn(b, [use(2)], [use(1)]);
    expect(foe.boosts.def).toBe(0); // the end of the turn is nobody's move
    turn(b, [use(0)], [use(1)]);
    expect(foe.boosts.atk).toBe(-1);
    const taken = (mine: string) => { const c = singles([one("2", ["omen", "idle"], { ability: mine })], [one("4", ["idle"], { ability: "wall" })]); turn(c, [use(0)], [use(0)]); turn(c, [use(1)], [use(0)]); return active(c, 1).maxHp - active(c, 1).hp; };
    expect(taken("breaker")).toBe(taken("none"));
    const raised = (theirs: string) => { const c = singles([one("2", ["flame"], { ability: "breaker" })], [one("4", ["idle"], { ability: theirs })]); turn(c, [use(0)], [use(0)]); return active(c, 1).boosts.atk; };
    expect([raised("hot"), raised("proud")]).toEqual([0, 1]);
  });
  it("a second hit by Parental Bond stays weak when the first one cost the user the ability", async () => {
    const { one, singles } = await lab({ abilities: { bond: { parentalBond: 0.25 }, spread: { onContact: { giveAbility: true } } } });
    const dealt = (foe: string) => {
      const b = singles([one("1", ["touch"], { ability: "bond" })], [one("4", ["idle"], { ability: foe })]);
      turn(b, [use(0)], [use(0)]);
      return { dealt: active(b, 1).maxHp - active(b, 1).hp, ability: active(b, 0).ability };
    };
    const plain = dealt("none"), touched = dealt("spread");
    expect([plain.ability, touched.ability]).toEqual(["bond", "spread"]);
    expect(touched.dealt).toBe(plain.dealt);
  });
  it("standing firm against a scare, and an Adrenaline Orb, answer only a drop in Attack", async () => {
    const { one, singles } = await lab({
      abilities: { scare: { onSwitchIn: { foeStats: { atk: -1 } } }, sweet: { onSwitchIn: { foeStats: { eva: -1 } } }, guard: { intimidateReversed: { atk: 1 } }, calm: { intimidateImmune: true } },
      items: { orb: { onIntimidatedStats: { spe: 1 } } },
    });
    const met = (foe: string, ability: string) => {
      const b = singles([one("1", ["idle"], { ability, item: "orb" })], [one("4", ["idle"], { ability: foe })]), c = active(b, 0);
      return [c.boosts.atk, c.boosts.eva, c.boosts.spe, c.item];
    };
    expect(met("scare", "guard")).toEqual([1, 0, 1, null]);
    expect(met("scare", "calm")).toEqual([0, 0, 1, null]); // the orb goes off even when the ability kept the Attack up
    expect(met("scare", "none")).toEqual([-1, 0, 1, null]);
    expect(met("sweet", "guard")).toEqual([0, -1, 0, "orb"]);
    expect(met("sweet", "none")).toEqual([0, -1, 0, "orb"]);
  });
  it("an ability made for one species does nothing for another", async () => {
    const { one, singles } = await lab({ abilities: { own: { onlyFor: ["1"], onSwitchIn: { selfStats: { def: 1 } } } } });
    const b = singles([one("1", ["idle"], { ability: "own" })], [one("4", ["idle"], { ability: "own" })]);
    expect([active(b, 0).boosts.def, active(b, 1).boosts.def]).toEqual([1, 0]);
  });
  it("Long Reach and a Punching Glove take the contact away altogether, Protective Pads only its consequences", async () => {
    const { one, singles } = await lab({
      moves: { fist: { power: 40, flags: ["contact", "protect", "punch"] } },
      abilities: { reach: { noContact: true }, fluff: { damageTaken: [{ contact: true, multiplier: 0.5 }] } },
      items: { glove: { flagPower: { flag: "punch", multiplier: 1, noContact: true } }, pads: { noContact: true } },
    });
    const dealt = (o: object, foe: string) => {
      const b = singles([one("1", ["fist"], o)], [one("4", ["idle"], { ability: foe })]);
      turn(b, [use(0)], [use(0)]);
      return active(b, 1).maxHp - active(b, 1).hp;
    };
    const full = dealt({}, "none"), half = dealt({}, "fluff");
    expect(half).toBeLessThan(full);
    expect([dealt({ ability: "reach" }, "fluff"), dealt({ item: "glove" }, "fluff"), dealt({ item: "pads" }, "fluff")]).toEqual([full, full, half]);
  });
  it("Flash Fire's boost belongs to the ability: no use while that is off, gone when it is lost", async () => {
    const { one, singles } = await lab({
      moves: { flame: { type: "Fire", power: 20 }, hush: { category: "status", onHitEffects: [{ type: "volatile", volatile: "hushed" }] }, gift: { category: "status", onHitEffects: [{ type: "setAbility", ability: "other" }] } },
      volatiles: { lit: { powerBoost: { types: ["Fire"], multiplier: 1.5, as: "stat" }, ofAbility: true }, hushed: { suppressesAbility: true } },
      abilities: { flash: { onTryHit: { absorbType: "Fire", volatile: "lit" } }, other: {}, gas: { neutralizesAbilities: true } },
    });
    const has = (foeMoves: string[], then: number) => {
      const b = singles([one("1", ["idle", "flame"], { ability: "flash" })], [one("4", foeMoves)]);
      turn(b, [use(0)], [use(0)]);
      expect(active(b, 0).volatiles.has("lit")).toBe(true);
      turn(b, [use(0)], [use(then)]);
      return active(b, 0).volatiles.has("lit");
    };
    expect([has(["flame", "idle"], 1), has(["flame", "hush"], 1), has(["flame", "gift"], 1)]).toEqual([true, false, false]);
    const dealt = (gas: boolean, lit: boolean) => {
      const b = singles([one("1", ["flame"], { ability: "flash" })], [one("4", ["idle"], gas ? { ability: "gas" } : {})]);
      if (lit) active(b, 0).volatiles.set("lit", -1);
      turn(b, [use(0)], [use(0)]);
      return active(b, 1).maxHp - active(b, 1).hp;
    };
    expect(dealt(false, true)).toBeGreaterThan(dealt(false, false));
    expect(dealt(true, true)).toBe(dealt(true, false));
  });
  it("an ability that can't be suppressed also works for whoever takes over a suppression by Baton Pass", async () => {
    const { one, singles } = await lab({
      moves: { pass: { category: "status", target: "self", onHitEffects: [{ type: "selfSwitch", passBoosts: true }] } },
      volatiles: { hushed: { suppressesAbility: true, passable: true } },
      abilities: { firm: { cantBeReplaced: true, statMultipliers: [{ stats: { atk: 2 } }] }, soft: { statMultipliers: [{ stats: { atk: 2 } }] } },
    });
    for (const [ability, works] of [["firm", true], ["soft", false]] as const) {
      const b = singles([one("1", ["pass"]), one("2", ["idle"], { ability })], [one("4", ["idle"])]);
      active(b, 0).volatiles.set("hushed", -1);
      turn(b, [use(0)], [use(0)]);
      expect([ability, active(b, 0).volatiles.has("hushed"), !!active(b, 0).hooks.statMultipliers]).toEqual([ability, true, works]);
    }
  });
  it("Gorilla Tactics holds the holder to its first move until it leaves", async () => {
    const { one, singles } = await lab({ abilities: { stubborn: { locksMove: true } } });
    const b = singles([one("1", ["hit", "quick"], { ability: "stubborn" }), one("2", ["idle"])], [one("4", ["idle"])]);
    turn(b, [use(1)], [use(0)]);
    expect(b.validMoves(active(b, 0))).toEqual([1]);
    turn(b, [swap(1)], [use(0)]);
    turn(b, [swap(0)], [use(0)]);
    expect(b.validMoves(active(b, 0))).toEqual([0, 1]);
  });
  it("Corrosion can be limited to some statuses", async () => {
    const st = (s: string) => ({ category: "status", onHitEffects: [{ type: "status", status: s, chance: 100 }] }) as never;
    const { one, singles, data } = await lab({ moves: { venom: st("psn"), burn: st("brn") }, abilities: { acid: { ignoreStatusImmunity: ["psn", "tox"] } } });
    data.typechart.statusImmunities = { ...data.typechart.statusImmunities, psn: ["Fire"], brn: ["Fire"] };
    for (const [ability, mv, want] of [["none", 0, null], ["acid", 0, "psn"], ["acid", 1, null]] as const) {
      const b = singles([one("2", ["venom", "burn"], { ability })], [one("1", ["idle"])]);
      turn(b, [use(mv)], [use(0)]);
      expect(active(b, 1).status).toBe(want);
    }
  });
});

describe("abilities in double battles", () => {
  it("Aroma Veil keeps volatiles off the ally, Victory Star helps its accuracy", async () => {
    const { data, one, doubles } = await lab({
      moves: { nag: { category: "status", onHitEffects: [{ type: "volatile", volatile: "nagged" }] }, lob: { power: 40, accuracy: 60 } },
      volatiles: { nagged: { duration: 3 } },
      abilities: { aroma: { volatileImmunities: ["nagged"], allyVolatileImmunities: ["nagged"] }, star: { accuracy: [{ multiplier: 1.1 }] as never, allyAccuracy: 1.1 } },
    });
    const b = doubles([one("1", ["nag"]), one("1", ["idle"])], [one("4", ["idle"]), one("4", ["idle"], { ability: "aroma" })]);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], [use(0), use(0, 1)]);
    expect(active(b, 1, 0).volatiles.has("nagged")).toBe(false);
    const hits = (ability: string) => {
      const c = battle(data, [one("1", ["lob"]), one("1", ["idle"], { ability })], [one("4", ["idle"]), one("4", ["idle"])], { format: "doubles" }, new ScriptedRng([], 0.63));
      turn(c, [use(0, 0, at(1, 0)), use(0, 1)], [use(0), use(0, 1)]);
      return active(c, 1, 0).hp < active(c, 1, 0).maxHp;
    };
    expect([hits("none"), hits("star")]).toEqual([false, true]);
  });
  it("Truant can't be overwritten by a move, Wonder Guard can only be traced", async () => {
    const { one, singles } = await lab({
      moves: { gift: { category: "status", onHitEffects: [{ type: "setAbility", ability: "shy" }] } },
      abilities: { lazy: { truant: true, keepsAgainstMoves: true }, trace: { onSwitchIn: { trace: true } }, shy: { cantBeCopied: true }, wonder: { cantBeCopied: true, traceable: true, onImmunity: { onlySuperEffective: true } as never } },
    });
    for (const [theirs, want] of [["shy", "trace"], ["wonder", "wonder"]]) {
      const b = singles([one("1", ["idle"], { ability: "trace" })], [one("4", ["idle"], { ability: theirs })]);
      expect(active(b, 0).ability).toBe(want);
    }
    for (const [theirs, want] of [["none", "shy"], ["lazy", "lazy"]]) {
      const b = singles([one("1", ["gift"])], [one("4", ["idle"], { ability: theirs })]);
      turn(b, [use(0)], [use(0)]);
      expect(active(b, 1).ability).toBe(want);
    }
  });
});

describe("abilities picked up in battle", () => {
  it("a slow start lasts five turns from when it began, not from when its holder came in", async () => {
    const { one, singles } = await lab({
      abilities: { slow: { statMultipliers: [{ activeTurnsBelow: 5, stats: { atk: 0.5 } }] } },
      moves: { trade: { category: "status", onHitEffects: [{ type: "setAbility", mode: "swap" }] } },
    });
    /** On which turns the creature that ends up with it is slowed: as it chooses its move, turns 1 to 9. */
    const slowed = (theirs: string[], swapAt?: number) => {
      const b = singles([one("1", ["idle", "trade"], { ability: swapAt ? "slow" : "none" })], [one("3", theirs, { ability: swapAt ? "none" : "slow" })]);
      const c = active(b, 1), full = c.stats.atk, out: number[] = [];
      for (let t = 1; t <= 9; t++) {
        b.observer = (l) => { if (l.startsWith("Foe Sproutle used") && b.stat(c, "atk") < full) out.push(t); };
        turn(b, [use(t === swapAt ? 1 : 0)], [use(0)]);
      }
      return out;
    };
    expect(slowed(["idle"])).toEqual([1, 2, 3, 4, 5]);
    expect(slowed(["idle"], 3)).toEqual([3, 4, 5, 6, 7]); // the faster one hands it over before it moves
  });
  it("what lets its holder poison anyone lets its own item poison it", async () => {
    const { data, one, singles } = await lab({ abilities: { acid: { ignoreStatusImmunity: ["psn", "tox"] } }, items: { venom: { endOfTurnStatus: "tox" } } });
    data.typechart.statusImmunities = { psn: ["Water"] };
    const after = (ability: string) => { const b = singles([one("2", ["idle"], { ability, item: "venom" })], [one("1", ["idle"])]); turn(b, [use(0)], [use(0)]); return active(b, 0).status; };
    expect([after("none"), after("acid")]).toEqual([null, "tox"]);
  });
});
