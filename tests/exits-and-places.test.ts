import { describe, expect, it } from "vitest";
import type { Battle } from "../src/battle/battle";
import type { Action } from "../src/battle/types";
import { active } from "./helpers";
import { at, lab, order, turn, use } from "./lab";

// Fixture species: 1 Fire (Speed 65), 2 Water (60), 3 Grass (45), 4 Stone/Earth (30), 5 Normal/Air (60).
const idle = [use(0), use(0, 1)];
const swap = (partyIndex: number, slot = 0): Action => ({ kind: "switch", slot, partyIndex });
const onField = (b: Battle, side: 0 | 1) => b.sides[side].active.map((c) => c?.ref.speciesId ?? "-").join(" ");
const speeds = (b: Battle, ...list: [0 | 1, number, number][]) => { for (const [side, slot, spe] of list) active(b, side, slot).stats.spe = spe; };

describe("switching out against something that holds a creature back", () => {
  const snare = { trapsFoes: { exceptAbility: "snare" } };
  it("a switch stands once it has been ordered, whatever comes in first to prevent it", async () => {
    const { one, singles } = await lab({ abilities: { snare } });
    const b = singles([one("1", ["idle"]), one("2", ["idle"])], [one("5", ["idle"]), one("3", ["idle"], { ability: "snare" })]);
    speeds(b, [0, 0, 10], [1, 0, 300]);
    const lines = turn(b, [swap(1)], [swap(1)]);
    expect([onField(b, 0), onField(b, 1)]).toEqual(["2", "3"]);
    expect(order(lines, "Foe Sproutle", "Rillfin")[0]).toBeLessThan(order(lines, "Foe Sproutle", "Rillfin was")[1]);
    // from now on it does hold: the same order is refused
    expect(turn(b, [swap(0)], [use(0)])).toContain("Rillfin can't be switched out!");
    expect(onField(b, 0)).toBe("2");
  });
  it("having the same ability only protects while that ability works", async () => {
    const { one, singles } = await lab({ abilities: { snare }, volatiles: { muted: { suppressesAbility: true } } });
    const b = singles([one("1", ["idle"], { ability: "snare" }), one("2", ["idle"])], [one("5", ["idle"], { ability: "snare" })]);
    const me = active(b, 0);
    expect(b.canSwitchOut(me)).toBe(true);
    me.volatiles.set("muted", -1);
    expect([me.hasWorking("snare"), b.canSwitchOut(me)]).toEqual([false, false]);
  });
  it("whoever can do nothing but struggle can't Mega Evolve or Terastallize either", async () => {
    const { one, singles } = await lab();
    for (const [item, can] of [["rillfin-stone", [true, false]], [undefined, [false, true]]] as const) {
      const b = singles([one("2", ["idle"], { item })], [one("5", ["idle"])], { teraAllowed: [true, false] });
      const me = active(b, 0);
      expect([!!b.canMega(me), b.canTera(me)]).toEqual(can);
      me.ref.moves[0].pp = 0;
      expect([!!b.canMega(me), b.canTera(me)]).toEqual([false, false]);
    }
  });
});

describe("items that take their holder out", () => {
  const items = { pack: { ejectOnStatDrop: true }, button: { ejectOnHit: true } };
  const moves = {
    chill: { category: "status" as const, target: "allAdjacentFoes" as const, onHitEffects: [{ type: "stat" as const, target: "target" as const, stats: { def: -1 } }] },
    wave: { power: 20, target: "allAdjacentFoes" as const }, chase: { power: 20, accuracy: 100, hitsSwitchingTarget: true },
    hop: { power: 10, priority: 1, onHitEffects: [{ type: "selfSwitch" as const }] },
    lure: { category: "status" as const, target: "self" as const, priority: 2, onHitEffects: [{ type: "volatile" as const, volatile: "redirect" }] },
  };
  it("only one creature leaves at a time: the other keeps its Eject Pack, or its Eject Button", async () => {
    const { one, doubles } = await lab({ moves, items });
    for (const [move, item] of [["chill", "pack"], ["wave", "button"]]) {
      const b = doubles([one("4", [move]), one("4", ["idle"])], [one("1", ["idle"], { item }), one("2", ["idle"], { item }), one("3", ["idle"]), one("5", ["idle"])]);
      speeds(b, [1, 0, 50], [1, 1, 90]);
      const [first, second] = [active(b, 1, 1), active(b, 1, 0)];
      turn(b, idle, idle);
      expect([first.isActive, first.item, second.isActive, second.item]).toEqual([false, null, true, item]); // the faster one goes
    }
  });
  it("the last one on the bench isn't taken from a switch that has already called for it", async () => {
    const growl = { onSwitchIn: { foeStats: { atk: -1 } } };
    const { one, singles } = await lab({ items, abilities: { growl } });
    for (const bench of [1, 2]) {
      const b = singles([one("1", ["idle"], { item: "pack" }), ...["2", "3"].slice(0, bench).map((s) => one(s, ["idle"]))], [one("5", ["idle"]), one("4", ["idle"], { ability: "growl" })]);
      const me = active(b, 0);
      speeds(b, [0, 0, 10], [1, 0, 300]);
      turn(b, [swap(1)], [swap(1)]);
      expect([me.isActive, me.item, onField(b, 0)]).toEqual([false, bench === 1 ? "pack" : null, bench === 1 ? "2" : "3"]);
    }
  });
  it("a creature its trainer calls back keeps its Eject Button when it is chased, one that leaves by a move doesn't", async () => {
    const { one, singles } = await lab({ moves, items });
    for (const [order0, left] of [[swap(1), "button"], [use(1), null]] as [Action, string | null][]) {
      const b = singles([one("1", ["idle", "hop"], { item: "button" }), one("2", ["idle"]), one("3", ["idle"])], [one("4", ["chase"])]);
      const me = active(b, 0);
      turn(b, [order0], [use(0)]);
      expect([me.isActive, me.item, me.hp < me.maxHp]).toEqual([false, left, true]);
    }
  });
  it("a chase can't miss the one that leaves, and nobody else can draw it in", async () => {
    const { data, one, doubles } = await lab({ moves });
    data.volatiles.set("redirect", { id: "redirect", name: "redirect", duration: 1, drawsMoves: {} } as never);
    const b = doubles([one("1", ["idle"]), one("2", ["lure"]), one("3", ["idle"])], [one("4", ["chase"]), one("4", ["idle"])]);
    const me = active(b, 0), pal = active(b, 0, 1);
    active(b, 1).boosts.acc = -6;
    turn(b, [{ kind: "move", slot: 1, moveIndex: 0 }, use(0)], idle); // out of the way: with this much against it, it misses
    expect(me.hp + pal.hp).toBe(me.maxHp + pal.maxHp);
    turn(b, [swap(2), use(0, 1)], [use(0, 0, at(0, 0)), use(0, 1)]);
    expect([me.hp < me.maxHp, pal.hp]).toEqual([true, pal.maxHp]);
  });
});

describe("getting past the ability that keeps a creature off the ground", () => {
  const abilities = { breaker: { moldBreaker: true }, floaty: { onImmunity: { types: ["Earth"], airborne: true } }, firm: { preventStatDrops: true as const } };
  const moves = {
    daze: { category: "status" as const, onHitEffects: [{ type: "status" as const, status: "slp" as const }] }, gust: { category: "status" as const, onHitEffects: [{ type: "forceSwitch" as const }] },
    fell: { power: 30, onHitEffects: [{ type: "volatile" as const, volatile: "downed" }] },
  };
  it("the ground's own protection then covers it too", async () => {
    const { data, one, singles } = await lab({ abilities, moves });
    data.terrains.set("moss", { id: "moss", name: "Moss", defaultTurns: 5, typeMultipliers: {}, statusImmunities: [{ grounded: true, blocks: ["slp"] }] } as never);
    for (const [ability, asleep] of [["none", true], ["breaker", false]] as const) {
      const b = singles([one("1", ["daze"], { ability })], [one("2", ["idle"], { ability: "floaty" })], { startTerrain: "moss" });
      turn(b, [use(0)], [use(0)]);
      expect(active(b, 1).status === "slp").toBe(asleep);
    }
  });
  it("a move that pulls down what is in the air still works on it", async () => {
    const { one, singles } = await lab({ abilities, moves, volatiles: { downed: { grounds: true, onlyIfAirborne: true, startMessage: "{name} fell!" } } });
    for (const ability of ["none", "breaker"]) {
      const b = singles([one("1", ["fell"], { ability })], [one("2", ["idle"], { ability: "floaty" })]);
      expect(turn(b, [use(0)], [use(0)])).toContain("Foe Rillfin fell!");
      expect(b.isGrounded(active(b, 1))).toBe(true);
    }
  });
  it("whoever it drags out lands in what lies on the ground, and its ability doesn't keep its stats up", async () => {
    const { data, one, singles } = await lab({ abilities, moves });
    data.hazards.set("goo", { id: "goo", name: "Goo", maxLayers: 1, groundedOnly: true, kind: "layered", boosts: { spe: -1 } } as never);
    for (const [ability, hurt, slowed] of [["none", false, 0], ["breaker", true, -1]] as const) {
      let b = singles([one("1", ["gust"], { ability })], [one("4", ["idle"]), one("2", ["idle"], { ability: "floaty" })]);
      b.sides[1].hazards.set("caltrops", 1);
      turn(b, [use(0)], [use(0)]);
      expect([onField(b, 1), active(b, 1).hp < active(b, 1).maxHp]).toEqual(["2", hurt]);
      b = singles([one("1", ["gust"], { ability })], [one("4", ["idle"]), one("2", ["idle"], { ability: "firm" })]);
      b.sides[1].hazards.set("goo", 1);
      turn(b, [use(0)], [use(0)]);
      expect([onField(b, 1), active(b, 1).boosts.spe]).toEqual(["2", slowed]);
    }
    // coming in by itself it has its ability, breaker or not
    const b = singles([one("1", ["idle"], { ability: "breaker" })], [one("4", ["idle"]), one("2", ["idle"], { ability: "floaty" })]);
    b.sides[1].hazards.set("caltrops", 1);
    turn(b, [use(0)], [swap(1)]);
    expect(active(b, 1).hp).toBe(active(b, 1).maxHp);
  });
});

describe("places that change hands", () => {
  const moves = {
    shuffle: { category: "status" as const, target: "self" as const, priority: 2, onHitEffects: [{ type: "swapPositions" as const }] },
    burrow: { power: 60, charge: { message: "{name} dug in!", invulnerable: "ground" } }, omen: { power: 60, delayed: { turns: 2, message: "{name} foresaw an attack!" } },
    lift: { power: 60, charge: { message: "{name} lifted {target}!", invulnerable: "air" }, carriesTarget: { freeMessage: "{name} was freed!" } }, weigh: { category: "status" as const, target: "field" as const, onHitEffects: [{ type: "setPseudo" as const, pseudo: "press" }] },
    back: { fixedDamage: { kind: "counter" as const, category: "physical" as const, multiplier: 2 } },
    lure: { category: "status" as const, target: "self" as const, priority: 2, onHitEffects: [{ type: "volatile" as const, volatile: "redirect" }] },
  };
  it("a two-turn move whose target has changed places with its user gets nowhere, one already under way finds a foe", async () => {
    const { one, doubles } = await lab({ moves });
    let b = doubles([one("1", ["burrow"]), one("3", ["shuffle", "idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    expect(turn(b, [use(0, 0, at(0, 1)), use(0, 1)], idle)).toEqual(expect.arrayContaining(["Emberkit used burrow!", "But there was no target..."]));
    expect(b.sides[0].party[0].locked).toBeNull();
    b = doubles([one("1", ["burrow"]), one("3", ["shuffle", "idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    expect(turn(b, [use(0, 0, at(0, 1)), use(1, 1)], idle)).toContain("Emberkit dug in!");
    turn(b, [use(0, 0, at(0, 1)), use(0, 1)], idle);
    expect(b.sides[1].party.filter((c) => c.hp < c.maxHp)).toHaveLength(1);
    expect(b.sides[0].party[1].hp).toBe(b.sides[0].party[1].maxHp);
  });
  it("when gravity brings a carrier down, whoever it held is free to act", async () => {
    const { data, one, doubles } = await lab({ moves });
    data.pseudo.set("press", { id: "press", name: "Press", defaultTurns: 5, bringsDown: { invulnerable: ["air"], message: "{name} came down!" } } as never);
    const b = doubles([one("1", ["lift"]), one("2", ["weigh"])], [one("4", ["hit"]), one("3", ["idle"])]);
    speeds(b, [0, 0, 300], [0, 1, 200], [1, 0, 10]);
    const lines = turn(b, [use(0, 0, at(1, 0)), use(0, 1)], [use(0, 0, at(0, 0)), use(0, 1)]);
    expect(lines).toEqual(expect.arrayContaining(["Emberkit lifted Foe Pebblor!", "Foe Pebblor came down!", "Emberkit came down!", "Foe Pebblor used hit!"]));
  });
  it("a delayed attack reaches whoever its user is carrying, and may be aimed at the place of a fallen ally", async () => {
    const { one, singles, doubles } = await lab({ moves });
    const b = singles([one("1", ["omen", "lift", "idle"])], [one("4", ["idle"])]);
    turn(b, [use(0)], [use(0)]);
    expect(active(b, 1).hp).toBe(active(b, 1).maxHp);
    expect(turn(b, [use(1)], [use(0)])).toContain("Foe Pebblor took the omen attack!");
    expect(active(b, 1).hp).toBeLessThan(active(b, 1).maxHp);
    const d = doubles([one("1", ["omen", "idle"]), one("3", ["idle"]), one("2", ["idle"])], [one("4", ["idle"]), one("4", ["idle"])]);
    d.sides[0].party[1].hp = 0;
    d.useMove(active(d, 0), use(0, 0, at(0, 1)));
    expect(d.futureAttacks.map((f) => [f.side, f.slot])).toEqual([[0, 1]]);
  });
  it("delayed attacks land one by one, on the faster creature first, and none once the battle is over", async () => {
    const { one, doubles } = await lab({ moves });
    const b = doubles([one("1", ["omen"]), one("2", ["idle"])], [one("4", ["omen"]), one("3", ["idle"]), one("5", ["idle"])]);
    speeds(b, [0, 1, 20], [1, 1, 200]);
    turn(b, [use(0, 0, at(1, 1)), use(0, 1)], [use(0, 0, at(0, 1)), use(0, 1)]);
    const lines = turn(b, idle, idle), [a, c] = order(lines, "Foe Sproutle took", "Rillfin took");
    expect([a > -1, a < c]).toEqual([true, true]);
    const w = doubles([one("1", ["omen", "idle"]), one("2", ["idle"])], [one("4", ["omen", "idle"]), one("3", ["idle"])]);
    speeds(w, [0, 1, 20], [1, 1, 200]);
    turn(w, [use(0, 0, at(1, 1)), use(0, 1)], [use(0, 0, at(0, 1)), use(0, 1)]);
    active(w, 1, 1).hp = 1; active(w, 1, 0).hp = 0;
    expect(order(turn(w, [use(1), use(0, 1)], [use(1), use(0, 1)]), "Rillfin took", "You won")).toEqual([-1, expect.any(Number)]);
    expect([w.ended, active(w, 0, 1).hp]).toEqual([true, active(w, 0, 1).maxHp]);
  });
  it("a creature that keeps to its own choice of target is still led astray when it only strikes back", async () => {
    const { data, one, doubles } = await lab({ moves, abilities: { straight: { ignoresRedirection: true } } });
    data.volatiles.set("redirect", { id: "redirect", name: "redirect", duration: 1, drawsMoves: {} } as never);
    const b = doubles([one("1", ["back"], { ability: "straight" }), one("2", ["idle"])], [one("4", ["hit"]), one("3", ["lure"])]);
    speeds(b, [0, 0, 5], [1, 0, 300]);
    turn(b, [use(0, 0, at(1, 0)), use(0, 1)], [use(0, 0, at(0, 0)), use(0, 1)]);
    expect([active(b, 1, 0).hp === active(b, 1, 0).maxHp, active(b, 1, 1).hp < active(b, 1, 1).maxHp]).toEqual([true, true]);
  });
});
