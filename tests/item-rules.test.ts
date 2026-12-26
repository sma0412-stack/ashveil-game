import { describe, expect, it } from "vitest";
import { active } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
describe("when items are used", () => {
  it("a lock on one move that starts to work again in the middle of a turn stops any other move, at no cost in PP", async () => {
    const { data, one, singles } = await lab({ moves: { hush: { category: "status", target: "field", priority: 1, onHitEffects: [{ type: "setPseudo", pseudo: "hushed" }] } }, items: { band: { lockMove: true } } });
    data.pseudo.set("hushed", { id: "hushed", name: "Hush", defaultTurns: 5, suppressesItems: true } as never);
    const b = singles([one("1", ["hit", "touch"], { item: "band" })], [one("4", ["hush", "idle"])]);
    const me = active(b, 0), foe = active(b, 1), pp = () => me.ref.moves.map((m) => m.pp).join(" ");
    turn(b, [use(0)], [use(1)]); // locked into the first move
    turn(b, [use(0)], [use(0)]);
    turn(b, [use(1)], [use(1)]); // the item does nothing now, so another move works
    expect(pp()).toBe("8 9");
    const hp = foe.hp;
    expect(turn(b, [use(1)], [use(0)])).toEqual(expect.arrayContaining(["Hush ended.", "Emberkit used touch!", "But it failed!"]));
    expect([pp(), foe.hp, me.failedTurn === b.turn - 1 || me.failedTurn === b.turn]).toEqual(["8 9", hp, true]);
    expect(b.validMoves(me)).toEqual([0]);
    turn(b, [use(0)], [use(1)]);
    expect([pp(), foe.hp < hp]).toEqual(["7 9", true]);
  });
  it("Heal Block keeps healing berries and the like from being eaten", async () => {
    const { one, singles } = await lab({
      volatiles: { blocked: { blocksHealing: true } },
      items: { berry: { pinchHeal: { belowPercent: 50, amount: 10 }, berry: true }, enigma: { superEffectiveHeal: 0.25, berry: true } },
      moves: { flame: { type: "Fire", power: 20 } },
    });
    for (const item of ["berry", "enigma"]) for (const blocked of [false, true]) {
      const b = singles([one("1", ["flame"])], [one("3", ["idle"], { item })]);
      const t = active(b, 1);
      if (item === "berry") t.hp = Math.floor(t.maxHp / 2);
      if (blocked) t.volatiles.set("blocked", 5);
      turn(b, [use(0)], [use(0)]);
      expect([item, blocked, t.item]).toEqual([item, blocked, blocked ? item : null]);
    }
  });
  it("a Binding Band counts for a bind that starts while it is held, whatever happens to it later", async () => {
    const { one, singles } = await lab({
      moves: { coil: { power: 10, onHitEffects: [{ type: "volatile", volatile: "coiled" }] } },
      volatiles: { coiled: { duration: 5, residual: { damagePercent: 0.125 } } },
      items: { band: { volatileDamage: { coiled: 0.25 } } },
    });
    for (const held of [true, false]) {
      const b = singles([one("4", ["coil", "idle"], held ? { item: "band" } : {})], [one("3", ["idle"])]);
      turn(b, [use(0)], [use(0)]);
      active(b, 0).item = held ? null : "band";
      const t = active(b, 1), hp = t.hp;
      turn(b, [use(1)], [use(0)]);
      expect(hp - t.hp).toBe(Math.floor(t.maxHp / (held ? 4 : 8)));
    }
  });
  it("an Eject Button answers a hit, but not a delayed attack that lands later", async () => {
    const { one, singles } = await lab({ moves: { omen: { power: 40, delayed: { turns: 2, message: "{name} foresaw an attack!" } } }, items: { button: { ejectOnHit: true } } });
    const b = singles([one("1", ["omen", "idle"])], [one("4", ["idle"], { item: "button" }), one("3", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    const log = turn(b, [use(1)], [use(0)]);
    expect(log.some((l) => l.includes("took the omen attack"))).toBe(true);
    expect(active(b, 1).item).toBe("button");
    expect(b.pendingReplacements(1)).toEqual([]);
  });
  it("a Power Herb speeds up a charging move, but not one that takes its target along", async () => {
    const charge = { message: "{name} charges!" };
    const { one, singles } = await lab({ moves: { ray: { power: 40, charge }, lift: { power: 40, charge: { message: "{name} lifts {target}!", invulnerable: "air" }, carriesTarget: {} as never } }, items: { herb: { skipCharge: true } } });
    for (const [mv, used] of [[0, true], [1, false]] as const) {
      const b = singles([one("1", ["ray", "lift"], { item: "herb" })], [one("4", ["idle"])]);
      turn(b, [use(mv)], [use(0)]);
      expect(active(b, 0).item === null).toBe(used);
      expect(active(b, 1).hp < active(b, 1).maxHp).toBe(used);
    }
  });
  it("an Iron Ball lets Ground moves hit a flier for neutral damage, a landing move for the usual", async () => {
    const { one, singles } = await lab({ moves: { quake: { type: "Earth", power: 60 } }, items: { ball: { grounds: true } }, volatiles: { down: { grounds: true } } });
    const eff = (o: object, v?: string) => { const b = singles([one("1", ["quake"])], [one("5", ["idle"], o)]); if (v) active(b, 1).volatiles.set(v, 3); return b.effectiveness("Earth", active(b, 1), active(b, 0), b.data.getMove("quake")); };
    expect(eff({})).toBe(0);
    expect(eff({ item: "ball" })).toBe(1);
    expect(eff({}, "down")).toBe(1);
  });
  it("an Assault Vest rules out status moves, apart from the exceptions it names", async () => {
    const { one, singles } = await lab({ moves: { first: { category: "status" }, hush: { category: "status" } }, items: { vest: { blocksStatusMoves: { except: ["first"] } } } });
    const b = singles([one("1", ["hit", "first", "hush"], { item: "vest" })], [one("4", ["idle"])]);
    expect(b.validMoves(active(b, 0))).toEqual([0, 1]);
  });
  it("a Metronome counts the uses since it was picked up", async () => {
    const { one, singles } = await lab({ items: { beat: { consecutiveBoost: { step: 0.5, max: 2 } } } });
    const b = singles([one("1", ["hit"])], [one("4", ["idle"])]);
    const t = active(b, 1), hit = () => { t.hp = t.maxHp; turn(b, [use(0)], [use(0)]); return t.maxHp - t.hp; };
    const plain = hit();
    expect(hit()).toBe(plain);
    active(b, 0).item = "beat";
    expect(hit()).toBe(plain);
    expect(hit()).toBeGreaterThan(plain * 1.4);
  });
  it("a Metronome counts a charged move once, and starts over after a move its holder threw back", async () => {
    const { one, singles } = await lab({
      moves: { dive: { power: 40, flags: ["protect"], charge: { message: "{name} dove!" } }, jeer: { category: "status", flags: ["reflectable"], onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } },
      items: { ticker: { consecutiveBoost: { step: 0.2, max: 2 } } },
      abilities: { mirror: { reflectsStatusMoves: true } },
    });
    let b = singles([one("4", ["dive"], { item: "ticker" })], [one("1", ["idle"])]);
    const uses: number[] = [];
    for (let i = 0; i < 6; i++) { turn(b, [use(0)], [use(0)]); active(b, 1).hp = active(b, 1).maxHp; uses.push(active(b, 0).consecutiveUses); }
    expect(uses).toEqual([0, 1, 1, 2, 2, 3]); // charging up is not a use, the strike after it counts for both
    b = singles([one("4", ["hit"], { item: "ticker", ability: "mirror" })], [one("1", ["idle", "jeer"])]);
    turn(b, [use(0)], [use(0)]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).consecutiveUses).toBe(1);
    turn(b, [use(0)], [use(1)]);
    expect(active(b, 0).consecutiveUses).toBe(0);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).consecutiveUses).toBe(0);
  });
  it("Klutz doesn't undo an item that says so, and Ripen only helps berries", async () => {
    const { one, singles } = await lab({
      abilities: { clumsy: { klutz: true }, ripe: { berryEffectMultiplier: 2 } },
      items: { belt: { statMultipliers: { spe: 0.5 }, ignoresKlutz: true }, scarf: { statMultipliers: { spe: 1.5 } }, juice: { pinchHeal: { belowPercent: 0.5, amount: 20 } }, nut: { berry: true, pinchHeal: { belowPercent: 0.5, amount: 20 } } },
    });
    const speed = (item?: string) => { const b = singles([one("1", ["idle"], { ability: "clumsy", item })], [one("4", ["idle"])]); return b.speed(active(b, 0)); };
    expect(speed("belt")).toBe(Math.floor(speed() / 2));
    expect(speed("scarf")).toBe(speed());
    const healed = (item: string) => {
      const me = { ...one("1", ["idle"], { ability: "ripe", item }), hp: 10 };
      return active(singles([me], [one("4", ["idle"])]), 0).hp - 10;
    };
    expect([healed("juice"), healed("nut")]).toEqual([20, 40]);
  });
  it("Cud Chew brings a berry back at the end of the next turn, also one eaten as its holder came in", async () => {
    const { one, singles } = await lab({ abilities: { cud: { reuseBerry: true } }, items: { nut: { berry: true, pinchHeal: { belowPercent: 0.5, amount: 5 } } } });
    const b = singles([{ ...one("1", ["idle"], { ability: "cud", item: "nut" }), hp: 10 }], [one("4", ["idle"])]);
    expect(active(b, 0).hp).toBe(15);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).hp).toBe(20);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).hp).toBe(20);
  });
  it("a Sticky Barb sticks to an attacker that touches the holder with empty hands", async () => {
    const { one, singles } = await lab({ items: { barb: { passesOnContact: true, endOfTurnDamagePercent: 0.125 }, other: {} } });
    for (const [mv, item, gone] of [["touch", undefined, true], ["hit", undefined, false], ["touch", "other", false]] as const) {
      const b = singles([one("1", [mv], item ? { item } : {})], [one("4", ["idle"], { item: "barb" })]);
      turn(b, [use(0)], [use(0)]);
      expect([active(b, 0).item, active(b, 1).item]).toEqual(gone ? ["barb", null] : [item ?? null, "barb"]);
    }
  });
  it("a Mental Herb frees its holder of everything it cures at once", async () => {
    const { one, singles } = await lab({
      moves: { nag: { category: "status", onHitEffects: [{ type: "volatile", volatile: "nagged" }, { type: "volatile", volatile: "mocked" }] }, tick: { category: "status", onHitEffects: [{ type: "volatile", volatile: "mocked" }] } },
      volatiles: { nagged: { duration: 3 }, mocked: { duration: 3 } }, items: { herb: { curesVolatiles: ["nagged", "mocked"] } },
    });
    const b = singles([one("1", ["tick"])], [one("4", ["idle"], { item: "herb" })]);
    active(b, 1).volatiles.set("nagged", 3);
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 1).item, active(b, 1).volatiles.size]).toEqual([null, 0]);
  });
  it("Throat Spray follows any sound move that worked, also one without damage", async () => {
    const { one, singles } = await lab({
      moves: { song: { category: "status", flags: ["sound"], onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] } },
      items: { spray: { afterMoveStats: { flag: "sound", stats: { spa: 1 } } } },
    });
    const run = (ability: string) => { const b = singles([one("1", ["song"], { item: "spray" })], [one("4", ["idle"], { ability })]); turn(b, [use(0)], [use(0)]); return active(b, 0).boosts.spa; };
    expect(run("none")).toBe(1);
  });
  it("Judgment takes its type from a held plate only, a move without that limit from any such item", async () => {
    const { one, singles } = await lab({
      moves: { verdict: { power: 40, typeFromItem: "plate" }, any: { power: 40, typeFromItem: true } },
      items: { plate: { itemType: "Water", itemTypeKind: "plate" } as never, disc: { itemType: "Water", itemTypeKind: "memory" } as never },
    });
    const type = (item: string, mv: string) => { const b = singles([one("1", ["verdict", "any"], { item })], [one("4", ["idle"])]); return b.resolveMoveType(active(b, 0), b.data.getMove(mv)).type; };
    expect([type("plate", "verdict"), type("disc", "verdict"), type("disc", "any")]).toEqual(["Water", "Normal", "Water"]);
  });
});

describe("items made for a species", () => {
  // tag: made for species 2 (a Plate), ball: only works for species 2 (Light Ball)
  const parts = {
    moves: {
      knock: { power: 10, removesTargetItem: true, powerBoost: [{ when: "targetHasItem", multiplier: 1.5 }] }, thief: { power: 10, stealsTargetItem: true },
      trick: { category: "status", onHitEffects: [{ type: "swapItems" }] }, gift: { category: "status", onHitEffects: [{ type: "giveItem" }] },
      acid: { category: "status", onHitEffects: [{ type: "removeItem" }] },
    },
    items: { tag: { stuckTo: ["2"] }, ball: { species: ["2"], statMultipliers: { atk: 2 } } },
  } as Parameters<typeof lab>[0];
  /** What user and target hold after the user's move. */
  const after = async (move: string, user: string, mine: string | null, target: string, theirs: string | null) => {
    const { one, singles } = await lab(parts);
    const b = singles([one(user, [move], { item: mine })], [one(target, ["idle"], { item: theirs })]);
    turn(b, [use(0)], [use(0)]);
    return [active(b, 0).item, active(b, 1).item];
  };
  it("stay with it whatever tries to take them, and come off anyone else", async () => {
    for (const [item, stays] of [["tag", true], ["rillfin-stone", true], ["ball", false]] as const) {
      for (const move of ["knock", "acid"]) expect([item, move, await after(move, "1", null, "2", item)]).toEqual([item, move, [null, stays ? item : null]]);
      for (const move of ["thief", "trick"]) expect([item, move, await after(move, "1", null, "2", item)]).toEqual([item, move, stays ? [null, item] : [item, null]]);
      expect([item, await after("gift", "2", item, "1", null)]).toEqual([item, stays ? [item, null] : [null, item]]);
      for (const move of ["knock", "acid"]) expect([item, move, await after(move, "1", null, "3", item)]).toEqual([item, move, [null, null]]);
    }
  });
  it("can't be given to it, though it can knock them off others", async () => {
    for (const item of ["tag", "rillfin-stone"]) {
      for (const move of ["thief", "trick"]) expect([item, move, await after(move, "2", null, "3", item)]).toEqual([item, move, [null, item]]);
      expect([item, await after("gift", "3", item, "2", null)]).toEqual([item, [item, null]]);
      expect([item, await after("knock", "2", null, "3", item)]).toEqual([item, [null, null]]);
    }
  });
  it("stay with it in another shape, and Z-Crystals with everyone", async () => {
    const { one, singles } = await lab({ ...parts, moves: { ...parts!.moves, copy: { category: "status", onHitEffects: [{ type: "transform" }] } } });
    const b = singles([one("2", ["copy"], { item: "tag" })], [one("3", ["knock"])]);
    turn(b, [use(0)], [use(0)]);
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).formId, active(b, 0).item]).toEqual(["3", "tag"]);
    expect(await after("knock", "1", null, "3", "stone-crystal")).toEqual([null, "stone-crystal"]);
  });
  it("types that come with an item can't be changed or used up", async () => {
    const { one, singles } = await lab({
      items: { plate: { itemType: "Fire", itemTypeKind: "plate" } as never },
      abilities: { plated: { typeFromItem: "plate" }, shifter: { typeFromItem: "plate", protean: true }, chameleon: { typeFromItem: "plate", becomeHitType: true }, free: { protean: true } },
      moves: {
        blend: { category: "status", target: "self", onHitEffects: [{ type: "fieldType", fallback: "Normal" }] },
        burnout: { type: "Fire", power: 20, usesUpType: { message: "{name} burned out!" } }, soak: { type: "Water", power: 10 },
      },
    });
    const types = (ability: string, move: string) => {
      const b = singles([one("1", [move], { ability, item: "plate" })], [one("4", ["soak"])]);
      turn(b, [use(0)], [use(0)]);
      return active(b, 0).types;
    };
    expect([types("none", "blend"), types("none", "burnout"), types("free", "soak")]).toEqual([["Normal"], ["???"], ["Water"]]);
    for (const ability of ["plated", "shifter", "chameleon"]) for (const move of ["blend", "burnout", "soak"]) expect([ability, move, types(ability, move)]).toEqual([ability, move, ["Fire"]]);
  });
});

describe("items that answer stat changes", () => {
  const moves = {
    slam: { power: 30, onHitEffects: [{ type: "stat", target: "self", stats: { def: -1, spd: -1 } }] }, scare: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] },
    leave: { category: "status", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1, spa: -1 } }, { type: "selfSwitch", ifStatsMoved: true }] },
    buff: { category: "status", target: "self", onHitEffects: [{ type: "stat", target: "self", stats: { atk: 2 } }, { type: "stat", target: "self", stats: { spe: 1 } }] },
  } as never;
  it("a White Herb puts every lowered stat back once the move is over", async () => {
    const { one, singles } = await lab({ moves, items: { herb: { restoresLoweredStats: true } } });
    const b = singles([one("1", ["slam"], { item: "herb" })], [one("4", ["idle"])]);
    const log = turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).boosts.def, active(b, 0).boosts.spd, active(b, 0).item]).toEqual([0, 0, null]);
    const [fell, back] = order(log, "Sp. Def fell", "returned its lowered stats");
    expect(fell >= 0 && fell < back).toBe(true);
  });
  it("Mirror Herb and Opportunist copy all of a foe's raises in one go", async () => {
    const { one, singles } = await lab({ moves, items: { mirror: { copiesFoeBoosts: true } }, abilities: { keen: { copyFoeBoosts: true } } });
    for (const o of [{ item: "mirror" }, { ability: "keen" }]) {
      const b = singles([one("1", ["buff"])], [one("4", ["idle"], o)]);
      const log = turn(b, [use(0)], [use(0)]);
      expect([active(b, 1).boosts.atk, active(b, 1).boosts.spe]).toEqual([2, 1]);
      expect(log.filter((l) => /cop(y|ied) its foe's stat changes/.test(l))).toHaveLength(1);
    }
  });
  it("an Eject Pack takes its holder out after a drop, but not when the move that lowered it takes its own user out", async () => {
    const { one, singles } = await lab({ moves, items: { pack: { ejectOnStatDrop: true } } });
    for (const [mv, out] of [["scare", true], ["leave", false]] as const) {
      const b = singles([one("1", [mv]), one("2", ["idle"])], [one("4", ["idle"], { item: "pack" }), one("3", ["idle"])]);
      turn(b, [use(0)], [use(0)]);
      expect(b.sides[1].active[0]!.ref.speciesId).toBe(out ? "3" : "4");
      expect(b.sides[0].active[0]!.ref.speciesId).toBe(out ? "1" : "2");
    }
  });
  it("Parting Shot's user stays if nothing could be lowered", async () => {
    const { one, singles } = await lab({ moves, abilities: { firm: { preventStatDrops: true } } });
    const b = singles([one("1", ["leave"]), one("2", ["idle"])], [one("4", ["idle"], { ability: "firm" })]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 0).ref.speciesId).toBe("1");
  });
  it("stats a foe's entry lowers are left alone behind a substitute", async () => {
    const { one, doubles } = await lab({ abilities: { glare: { onSwitchIn: { foeStats: { atk: -1 } } } } });
    const b = doubles([one("1", ["idle"]), one("1", ["idle"]), one("2", ["idle"], { ability: "glare" })], [one("4", ["idle"]), one("4", ["idle"])]);
    active(b, 1, 0).volatiles.set("substitute", -1);
    active(b, 1, 0).substituteHp = 20;
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 2 }, use(0, 1, at(1, 0))], [use(0), use(0, 1)]);
    expect([active(b, 1, 0).boosts.atk, active(b, 1, 1).boosts.atk]).toEqual([0, -1]);
  });
});
