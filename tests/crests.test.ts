import { describe, expect, it } from "vitest";
import type { CrestDef } from "../src/core/types";
import { active } from "./helpers";
import { type LabParts, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
/** A lab where species 1 and 2 have the Crest "badge". */
const crested = (crest: Partial<CrestDef>, parts: LabParts = {}) => lab({ ...parts, crests: { badge: [{ species: ["1", "2"], ...crest }], ...parts.crests } });
const badge = { item: "badge" };

describe("a Crest", () => {
  it("works like a second ability for its own species alone", async () => {
    const { one, singles } = await crested({ hooks: { statMultipliers: [{ stats: { atk: 2 } }], critStage: 1 } }, { abilities: { strong: { statMultipliers: [{ stats: { atk: 1.5 } }], critStage: 1 } } });
    const hooks = (species: string, o = {}) => active(singles([one(species, ["idle"], { ability: "strong", ...o })], [one("4", ["idle"])]), 0).hooks;
    expect([hooks("1").critStage, hooks("1", badge).critStage, hooks("3", badge).critStage]).toEqual([1, 2, 1]);
    expect(hooks("1", badge).statMultipliers).toEqual([{ stats: { atk: 1.5 } }, { stats: { atk: 2 } }]);
  });
  it("can't be ignored, suppressed or switched off, except for what is marked breakable", async () => {
    const { one, singles } = await crested({ hooks: { damageTaken: [{ multiplier: 0.5 }], sturdy: true }, breakable: ["sturdy"] }, {
      volatiles: { hushed: { suppressesAbility: true } }, abilities: { gas: { neutralizesAbilities: true }, mold: { moldBreaker: true }, wall: { critImmune: true } },
    });
    const b = singles([one("1", ["idle"], { ability: "wall", ...badge })], [one("4", ["idle"], { ability: "mold" })]), c = active(b, 0), foe = active(b, 1);
    expect(Object.keys(b.defHooks(foe, c))).toEqual(["damageTaken"]);
    expect(Object.keys(b.defHooks(undefined, c)).sort()).toEqual(["critImmune", "damageTaken", "sturdy"]);
    c.volatiles.set("hushed", -1);
    expect(Object.keys(c.hooks).sort()).toEqual(["damageTaken", "sturdy"]);
    c.volatiles.clear();
    foe.ability = "gas";
    expect(Object.keys(c.hooks).sort()).toEqual(["damageTaken", "sturdy"]);
  });
  it("stays with its holder, and goes from anyone else", async () => {
    const { one, singles } = await crested({}, { moves: { knock: { power: 10, removesTargetItem: true }, thief: { power: 10, stealsTargetItem: true } } });
    const held = (user: string, move: string, target: string) => {
      const b = singles([one(user, [move])], [one(target, ["idle"], badge)]);
      turn(b, [use(0)], [use(0)]);
      return active(b, 1).item;
    };
    expect([held("3", "knock", "1"), held("3", "thief", "1"), held("1", "thief", "4"), held("3", "thief", "4"), held("1", "knock", "4")]).toEqual(["badge", "badge", "badge", null, null]);
  });
  it("changes how one of its holder's abilities works", async () => {
    const { one, singles } = await crested({ abilities: { bloom: { statMultipliers: [{ stats: { atk: 1.5 } }] } } }, { abilities: { bloom: { statMultipliers: [{ stats: { atk: 1.5 }, weather: ["sun"] }], sturdy: true }, other: {} } });
    const h = (ability: string) => active(singles([one("1", ["idle"], { ability, ...badge })], [one("4", ["idle"])]), 0).hooks;
    expect(h("bloom")).toEqual({ statMultipliers: [{ stats: { atk: 1.5 } }], sturdy: true });
    expect(h("other")).toEqual({});
  });
  it("does its part as the holder comes in, once, under its own name", async () => {
    const { one, singles } = await crested({ hooks: { onSwitchIn: { message: "{name} feels {ability}!", foeStats: { atk: -1 } } } }, { abilities: { proud: { onSwitchIn: { selfStats: { spe: 1 } } } }, moves: { gift: { category: "status", target: "self", onHitEffects: [{ type: "setAbility", ability: "proud" }] } } });
    const b = singles([one("1", ["gift"], { ability: "proud", ...badge })], [one("4", ["idle"])]);
    expect([active(b, 0).boosts.spe, active(b, 1).boosts.atk]).toEqual([1, -1]);
    expect(b.log.some((l) => l.includes("feels badge!"))).toBe(true);
    active(b, 0).ability = "none";
    turn(b, [use(0)], [use(0)]);
    expect([active(b, 0).ability, active(b, 0).boosts.spe, active(b, 1).boosts.atk]).toEqual(["proud", 2, -1]);
  });
  it("can work from the bag, whatever its owner holds", async () => {
    const { one, singles } = await crested({ hooks: { sturdy: true } });
    const h = (crests?: [string[], string[]]) => { const b = singles([one("1", ["idle"], { item: "stone-crystal" })], [one("1", ["idle"])], { crests }); return [!!active(b, 0).hooks.sturdy, !!active(b, 1).hooks.sturdy]; };
    expect([h(), h([["badge"], []]), h([[], ["badge"]])]).toEqual([[false, false], [true, false], [false, true]]);
  });
});

describe("a Crest that changes its holder's own stats", () => {
  it("multiplies, swaps, evens out and shares them, in that order", async () => {
    const stats = async (s: CrestDef["stats"]) => {
      const { one, singles } = await crested({ stats: s });
      const plain = active(singles([one("1", ["idle"])], [one("4", ["idle"])]), 0).stats, b = singles([one("1", ["idle"], badge), one("3", ["idle"])], [one("4", ["idle"])]);
      return [plain, active(b, 0).stats, b.sides[0].party[1].stats, b] as const;
    };
    const [p, times] = await stats({ times: { atk: 1.25, spd: 1.35 } });
    expect(times).toEqual({ ...p, atk: Math.floor((p.atk * 125) / 100), spd: Math.floor((p.spd * 135) / 100) });
    expect((await stats({ swap: ["def", "spe"] }))[1]).toEqual({ ...p, def: p.spe, spe: p.def });
    const hi = Math.max(p.atk, p.def);
    expect((await stats({ level: [["atk", "def"]] }))[1]).toEqual({ ...p, atk: hi, def: hi });
    const spd = Math.floor((p.spd * 120) / 100), tenth = Math.floor(spd / 10);
    expect((await stats({ times: { spd: 1.2 }, share: { from: "spd", part: 0.1, to: ["atk", "spe"] } }))[1]).toEqual({ ...p, spd, atk: p.atk + tenth, spe: p.spe + tenth });
    const { one, singles } = await crested({});
    const other = active(singles([one("5", ["idle"])], [one("4", ["idle"])]), 0).stats;
    expect((await stats({ of: "5" }))[1]).toEqual({ ...other, hp: p.hp });
  });
  it("draws on its friends when it comes in, until it leaves", async () => {
    const { one, singles } = await crested({ stats: { fromParty: { part: 0.1, message: "{name} thinks of its friends!" } } });
    const b = singles([one("1", ["idle"], badge), one("3", ["idle"]), one("4", ["idle"])], [one("4", ["idle"])]);
    const [me, pal, down] = b.sides[0].party, own = me.statsAs("1");
    const gained = (list: typeof b.sides[0]["party"]) => ({ hp: own.hp, ...Object.fromEntries((["atk", "def", "spa", "spd", "spe"] as const).map((k) => [k, own[k] + list.reduce((n, c) => n + Math.floor(c.stats[k] / 10), 0)])) });
    expect(me.stats).toEqual(gained([pal, down]));
    expect(b.log.some((l) => l.includes("thinks of its friends!"))).toBe(true);
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 1 }], [use(0)]);
    expect(me.stats).toEqual(own);
    down.hp = 0;
    turn(b, [{ kind: "switch", slot: 0, partyIndex: 0 }], [use(0)]);
    expect(me.stats).toEqual(gained([pal]));
  });
});

describe("hooks first made for Crests: damage", () => {
  type Hooks = NonNullable<CrestDef["hooks"]>;
  const moves: LabParts["moves"] = {
    tap: { power: 50 }, ray: { power: 50, category: "special" }, flame: { type: "Fire", power: 50, category: "special" }, splash: { type: "Water", power: 50, category: "special" }, quake: { type: "Earth", power: 50 },
    vine: { type: "Grass", power: 50, category: "special" }, gust: { type: "Air", power: 50, category: "special" }, flurry: { power: 20, multiHit: { min: 2, max: 5 } }, double: { power: 20, multiHit: { hits: 2 } },
  };
  /** The highest roll without a critical hit, of `move` by species 1 (with these hooks) on species 4, or the other way round. */
  const setup = async (hooks: Hooks, parts: LabParts = {}) => {
    const { one, singles, data } = await crested({ hooks }, { ...parts, moves: { ...moves, ...parts.moves } });
    const known = Object.keys(moves);
    const b = singles([one("1", known.slice(0, 4), badge)], [one("4", known.slice(0, 4))]), me = active(b, 0), foe = active(b, 1);
    const hit = (id: string, user = me, target = foe) => {
      const mv = b.asUsedBy(user, data.getMove(id)), { type, powerMult } = b.resolveMoveType(user, mv), o = b.powerOf(user, target, mv);
      return b.computeDamage(user, target, mv, { moveType: type, power: o.power, mods: [powerMult, ...o.mods], damageMods: o.damageMods, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    };
    return { b, me, foe, hit, data, taken: (id: string) => hit(id, foe, me) };
  };
  it("attackStat: matching moves strike with another stat and its stages", async () => {
    const { me, hit } = await setup({ attackStat: [{ category: "special", stat: "def" }] });
    const before = [hit("tap"), hit("ray")];
    me.boosts.def = 2;
    expect([hit("tap"), hit("ray") > before[1] * 1.8]).toEqual([before[0], true]);
    me.boosts.def = 0; me.boosts.spa = 6;
    expect(hit("ray")).toBe(before[1]);
    me.stats.def = me.stats.def * 2;
    expect(hit("ray")).toBeGreaterThan(before[1] * 1.8);
  });
  it("targetStatMultipliers: the target's Defense counts for less", async () => {
    const a = await setup({}), b = await setup({ targetStatMultipliers: [{ stats: { def: 0.5 } }] });
    expect([b.hit("ray"), b.hit("tap") > a.hit("tap") * 1.8]).toEqual([a.hit("ray"), true]);
  });
  it("stabTypes and resistsAs: another type's bonus and resistances, not its weaknesses", async () => {
    const a = await setup({}), b = await setup({ stabTypes: ["Water"], resistsAs: ["Water"] });
    expect([b.b.stabFor(b.me, "Water"), b.b.stabFor(b.me, "Fire"), b.b.stabFor(b.me, "Grass")]).toEqual([1.5, 1.5, 1]);
    // Fire takes double from Water; Water resists that and Fire, and is weak to Grass
    const eff = (x: typeof a, t: string) => x.b.typeEffectiveness(t, x.me);
    expect([eff(a, "Water"), eff(b, "Water"), eff(a, "Fire"), eff(b, "Fire"), eff(b, "Grass")]).toEqual([2, 1, 0.5, 0.25, eff(a, "Grass")]);
    b.me.terastallized = "Grass";
    expect(eff(b, "Water")).toBe(0.5);
  });
  it("effectivenessTaken and swapsMatchups change what the holder is weak to", async () => {
    const a = await setup({}), fixed = await setup({ effectivenessTaken: { Water: 0.5 } }), swapped = await setup({ swapsMatchups: true });
    const eff = (x: typeof a, t: string) => x.b.typeEffectiveness(t, x.me);
    expect([eff(a, "Water"), eff(fixed, "Water"), eff(swapped, "Water"), eff(swapped, "Fire"), eff(swapped, "Normal")]).toEqual([2, 0.5, 0.5, 2, 1]);
    // the field's own reversal changes nothing for it
    swapped.data.terrains.set("mirror", { id: "mirror", name: "Mirror", typeMultipliers: {}, defaultTurns: 0, inverse: true } as never);
    swapped.b.setTerrain("mirror");
    expect([eff(swapped, "Water"), swapped.b.typeEffectiveness("Water", swapped.foe)]).toEqual([0.5, 0.25]);
  });
  it("damage that goes with HP, its own or the target's", async () => {
    const plain = await setup({}), own = await setup({ damageByHp: { perHp: 0.002, min: 1.1, max: 1.3 } }), theirs = await setup({ damageByTargetHp: 0.5 });
    const about = (got: number, m: number) => expect(Math.abs(got - plain.hit("tap") * m)).toBeLessThan(1.5);
    own.me.hp = own.me.maxHp; about(own.hit("tap"), Math.min(1.3, 1 + 0.002 * own.me.maxHp));
    own.me.hp = 1; about(own.hit("tap"), 1.1);
    about(theirs.hit("tap"), 1.5);
    theirs.foe.hp = Math.floor(theirs.foe.maxHp / 2); about(theirs.hit("tap"), 1.25);
  });
  it("friendshipPower: the holder's friendship is the power of its moves", async () => {
    const { me, foe, b, data } = await setup({ friendshipPower: { max: 250, multiHitPart: 0.2 }, multiHitMax: { exceptIds: ["double"] } });
    const power = (id: string) => b.powerOf(me, foe, data.getMove(id)).power;
    me.ref.friendship = 255; expect([power("tap"), power("flurry"), power("double")]).toEqual([250, 50, 250]);
    me.ref.friendship = 100; expect([power("tap"), power("flurry")]).toEqual([100, 20]);
    expect(b.rollHits({ min: 2, max: 5 }, me, data.getMove("flurry")).count).toBe(5);
  });
  it("conditions: hurt this turn, first move, faster foe, before the target, own type, any of several", async () => {
    const twice = (k: object) => setup({ basePower: [{ multiplier: 2, ...k }] });
    const plain = (await setup({})).hit("tap"), doubled = (x: number) => x > plain * 1.8;
    const hurt = await twice({ hurtThisTurn: true });
    expect(doubled(hurt.hit("tap"))).toBe(false);
    hurt.me.damagedThisTurn = true; expect(doubled(hurt.hit("tap"))).toBe(true);
    const first = await twice({ firstMove: true });
    expect(doubled(first.hit("tap"))).toBe(true);
    first.me.moveActions = 1; expect(doubled(first.hit("tap"))).toBe(false);
    const before = await twice({ beforeTarget: true });
    expect(doubled(before.hit("tap"))).toBe(true);
    before.foe.movedThisTurn = true; expect(doubled(before.hit("tap"))).toBe(false);
    const type = await twice({ ownTypes: ["Water"] });
    expect(doubled(type.hit("tap"))).toBe(false);
    type.me.setTypes(["Water"]); expect(doubled(type.hit("tap"))).toBe(true);
    const any = await twice({ anyOf: [{ hpAtMost: 0.5 }, { statused: true }] });
    expect(doubled(any.hit("tap"))).toBe(false);
    any.me.status = "par"; expect(doubled(any.hit("tap"))).toBe(true);
    const wary = await setup({ damageTaken: [{ otherFaster: true, multiplier: 0.5 }] }), all = wary.taken("tap");
    wary.foe.stats.spe = 999; expect(wary.taken("tap")).toBeLessThan(all * 0.6);
  });
  it("filters: by id, by type left out, by slot, attacks only", async () => {
    const { me, foe, b, data } = await setup({});
    const m = (f: object, id: string, u = me) => b.moveMatches(f, data.getMove(id), data.getMove(id).type, undefined, 50, u);
    expect([m({ ids: ["tap"] }, "tap"), m({ ids: ["tap"] }, "ray"), m({ exceptIds: ["tap"] }, "tap"), m({ exceptTypes: ["Fire"] }, "flame"), m({ exceptTypes: ["Fire"] }, "splash")]).toEqual([true, false, false, false, true]);
    expect([m({ damaging: true }, "tap"), m({ damaging: true }, "idle"), m({ slot: 0 }, "tap"), m({ slot: 0 }, "ray"), m({ slot: 1 }, "ray", foe)]).toEqual([true, false, true, false, true]);
  });
  it("criticals: by the target's stages, or for matching moves only", async () => {
    const { b, me, foe, data } = await setup({ alwaysCritAgainstStages: { spe: -1 } });
    b.rng.next = () => 0.999;
    expect(b.rollCrit(0, me, foe, data.getMove("tap"))).toBe(false);
    foe.boosts.spe = -1; expect(b.rollCrit(0, me, foe, data.getMove("tap"))).toBe(true);
    const only = await setup({ alwaysCrit: { ids: ["ray"] } });
    only.b.rng.next = () => 0.999;
    expect(["tap", "ray"].map((id) => only.b.rollCrit(0, only.me, only.foe, only.data.getMove(id)))).toEqual([false, true]);
  });
  it("powerPerFaintedAlly can count whoever has fainted by now", async () => {
    const { one, singles, data } = await crested({ hooks: { powerPerFaintedAlly: { step: 0.5, max: 5, now: true } } }, { moves });
    const b = singles([one("1", ["tap"], badge), one("3", ["tap"])], [one("4", ["tap"])]), me = active(b, 0), foe = active(b, 1);
    const hit = () => b.computeDamage(me, foe, data.getMove("tap"), { moveType: "Normal", power: 50, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    const before = hit();
    b.sides[0].party[1].hp = 0;
    expect(hit()).toBeGreaterThan(before * 1.4);
  });
});

describe("hooks first made for Crests: partners, weather and fields", () => {
  it("spreadsTypes: one foe's move becomes everyone's, at full power, with half the chance of its added effect", async () => {
    const { one, doubles, data } = await crested({ hooks: { spreadsTypes: ["Fire"] } }, { moves: { flame: { type: "Fire", power: 20, category: "special", onHitEffects: [{ type: "status", status: "brn", chance: 100 }] }, tap: { power: 20 } } });
    data.typechart.statusImmunities = {} as never;
    const b = doubles([one("1", ["flame", "tap"], badge), one("5", ["idle"])], [one("2", ["idle"]), one("4", ["idle"])]);
    const m = b.asUsedBy(active(b, 0), data.getMove("flame"));
    expect([m.target, m.widened, b.asUsedBy(active(b, 0), data.getMove("tap")).target]).toEqual(["allAdjacentFoes", true, "normal"]);
    const [x, y] = b.sides[1].active;
    turn(b, [use(0, 0, { side: 1, slot: 0 }), use(0, 1)], [use(0, 0), use(0, 1)]);
    expect([x!.hp < x!.maxHp, y!.hp < y!.maxHp]).toEqual([true, true]);
    y!.hp = 0;
    expect(b.asUsedBy(active(b, 0), data.getMove("flame")).target).toBe("normal");
  });
  it("partnerNotNeeded: an ability that wants a partner works without", async () => {
    const parts: LabParts = { abilities: { plus: { statMultipliers: [{ stats: { spa: 1.5 }, allyAbilities: ["minus"] }] }, minus: {} } };
    const { one, doubles } = await crested({ hooks: { partnerNotNeeded: ["plus"] } }, parts);
    const spa = (holder: string, ability: string) => { const b = doubles([one(holder, ["idle"], badge), one("3", ["idle"], { ability })], [one("4", ["idle"]), one("5", ["idle"])]), c = b.sides[0].active[1]!; return b.stat(c, "spa") / c.stats.spa; };
    expect([spa("1", "plus") > 1.4, spa("4", "plus"), spa("1", "minus")]).toEqual([true, 1, 1]);
  });
  it("allyDamageTakenBy: only what matches is softened for the ally", async () => {
    const { one, doubles, data } = await crested({ hooks: { allyDamageTakenBy: [{ category: "physical", multiplier: 0.5 }] } }, { moves: { tap: { power: 60 }, ray: { power: 60, category: "special" } } });
    const dealt = (holder: string, id: string) => { const b = doubles([one(holder, ["idle"], badge), one("3", ["idle"])], [one("4", ["idle"]), one("5", ["idle"])]); return b.computeDamage(b.sides[1].active[0]!, b.sides[0].active[1]!, data.getMove(id), { moveType: "Normal", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage; };
    expect([dealt("1", "tap") < dealt("4", "tap") * 0.6, dealt("1", "ray") === dealt("4", "ray")]).toEqual([true, true]);
  });
  it("actsIn: the holder's moves work in a weather and on a field that aren't there, with side its ally's too", async () => {
    const parts: LabParts = { moves: {
      flame: { type: "Fire", power: 60, category: "special" }, ball: { power: 50, category: "special", typeByField: { weather: { sun: "Fire" }, powerMultiplier: 2 } as never }, sprout: { type: "Grass", power: 60, category: "special" },
    } };
    const dealt = async (holder: string, side: boolean, id: string, from: 0 | 1) => {
      const { one, doubles, data } = await crested({ hooks: { actsIn: { weather: "sun", terrain: "meadow", side } } }, parts);
      data.weather.set("sun", { id: "sun", name: "Sun", typeMultipliers: { Fire: 1.5 }, defaultTurns: 5 } as never);
      data.terrains.set("meadow", { id: "meadow", name: "Meadow", typeMultipliers: { Grass: 1.3 }, groundedAttackerOnly: true, defaultTurns: 5 } as never);
      const b = doubles([one(holder, ["idle"], badge), one("3", ["idle"])], [one("4", ["idle"]), one("5", ["idle"])]), u = b.sides[0].active[from]!;
      const mv = data.getMove(id), t = b.resolveMoveType(u, mv).type;
      return [t, b.computeDamage(u, b.sides[1].active[0]!, mv, { moveType: t, power: b.powerOf(u, b.sides[1].active[0]!, mv).power, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage] as const;
    };
    const ratio = async (side: boolean, id: string, from: 0 | 1) => { const a = await dealt("1", side, id, from), z = await dealt("4", side, id, from); return from === 0 ? a[0] : Math.round((a[1] / z[1]) * 10) / 10; };
    expect(await Promise.all([ratio(false, "ball", 0), ratio(false, "flame", 1), ratio(true, "flame", 1), ratio(true, "sprout", 1), ratio(false, "sprout", 1)])).toEqual(["Fire", 1, 1.5, 1.3, 1]);
    // what a field does to certain moves comes along too, in the form it has as an overlay
    const { one, singles, data } = await crested({ hooks: { actsIn: { terrain: "meadow" } } }, parts);
    const boost = (multiplier: number) => ({ powerMods: [{ moveIds: ["flame"], multiplier }], subTypes: [{ moveIds: ["flame"], type: "Grass" }] });
    data.terrains.set("meadow", { id: "meadow", name: "Meadow", typeMultipliers: {}, defaultTurns: 5, ...boost(3), overlay: boost(2) } as never);
    const deal = (item?: Record<string, unknown>) => { const b = singles([one("1", ["flame"], item)], [one("2", ["idle"])]), u = b.sides[0].active[0]!; return b.computeDamage(u, b.sides[1].active[0]!, data.getMove("flame"), { moveType: "Fire", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false }); };
    const plain = deal(), as = deal(badge); // Fire on Water is 0.5, Fire and Grass together 1
    expect([plain.eff, as.eff, Math.round(as.damage / plain.damage)]).toEqual([0.5, 1, 4]);
  });
});
