import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { AbilityHooks, MoveDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Every ability and move here is invented for the test and added to a fresh copy of the fixtures.
// Fixture species: 1 Fire, 2 Water, 3 Grass, 4 Stone/Earth, 5 Normal/Air.
// Fixture moves: 1 Fire special 60, 2 Water special 60, 3 Grass physical 60 contact, 7 Normal physical 40 contact +1.

async function setup(abilities: Record<string, AbilityHooks> = {}, moves: Partial<MoveDef>[] = []) {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  for (const [id, hooks] of Object.entries(abilities)) data.abilities.set(id, { id, name: id, hooks } as never);
  for (const m of moves) {
    data.moves.set(m.id!, { name: m.id, type: "Normal", category: "physical", power: 50, accuracy: 100, pp: 10, priority: 0, target: "normal",
      critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
  }
  return data;
}
const ctx = (type: string, power: number, crit = false) => ({ moveType: type, power, spread: false, crit, roll: 15, ignoreTypeChart: false });
const use = (b: ReturnType<typeof battle>, side: 0 | 1, moveIndex = 0) => b.useMove(active(b, side), { kind: "move", slot: 0, moveIndex });

describe("stat and power hooks", () => {
  it("statMultipliers scale a stat, optionally only in a weather or while statused", async () => {
    const data = await setup({ power: { statMultipliers: [{ stats: { atk: 2 } }] }, swim: { statMultipliers: [{ weather: ["downpour"], stats: { spe: 2 } }] },
      gut: { statMultipliers: [{ statused: true, stats: { atk: 1.5 } }] } });
    const plain = battle(data, [mon(data, "2")], [mon(data, "3")]);
    const base = plain.stat(active(plain, 0), "atk");
    const b = battle(data, [mon(data, "2", 50, { ability: "power" })], [mon(data, "3")]);
    expect(b.stat(active(b, 0), "atk")).toBe(base * 2);
    const s = battle(data, [mon(data, "2", 50, { ability: "swim" })], [mon(data, "3")]);
    const spe = s.speed(active(s, 0));
    s.setWeather("downpour");
    expect(s.speed(active(s, 0))).toBe(spe * 2);
    const g = battle(data, [mon(data, "2", 50, { ability: "gut" })], [mon(data, "3")]);
    expect(g.stat(active(g, 0), "atk")).toBe(base);
    active(g, 0).status = "par";
    expect(g.stat(active(g, 0), "atk")).toBe(Math.floor(base * 1.5));
  });

  it("basePower multiplies matching moves only (Technician-style cap, flags, low-HP types)", async () => {
    const data = await setup({ tech: { basePower: [{ maxPower: 60, multiplier: 1.5 }] }, claw: { basePower: [{ flags: ["contact"], multiplier: 1.3 }] },
      pinch: { basePower: [{ types: ["Water"], hpAtMost: 0.33334, multiplier: 1.5 }] } });
    const plain = battle(data, [mon(data, "5")], [mon(data, "3")]);
    const b = battle(data, [mon(data, "5", 50, { ability: "tech" })], [mon(data, "3")]);
    const dmg = (x: typeof b, move: string, power: number, type = "Normal") => x.computeDamage(active(x, 0), active(x, 1), data.getMove(move), ctx(type, power)).damage;
    expect(dmg(b, "7", 40)).toBe(dmg(plain, "7", 60)); // 40 * 1.5
    expect(dmg(b, "4", 80, "Earth")).toBe(dmg(plain, "4", 80, "Earth")); // 80 is over the cap
    const c = battle(data, [mon(data, "5", 50, { ability: "claw" })], [mon(data, "3")]);
    expect(dmg(c, "7", 40)).toBe(dmg(plain, "7", 52));
    expect(dmg(c, "1", 60, "Fire")).toBe(dmg(plain, "1", 60, "Fire")); // no contact
    const p = battle(data, [mon(data, "2", 50, { ability: "pinch" })], [mon(data, "1")]);
    const full = dmg(p, "2", 60, "Water");
    active(p, 0).hp = Math.floor(active(p, 0).maxHp / 3);
    expect(dmg(p, "2", 60, "Water")).toBeGreaterThan(full);
  });

  it("stabMultiplier replaces 1.5x and ignoreBurnDrop keeps physical damage under a burn", async () => {
    const data = await setup({ adapt: { stabMultiplier: 2 }, guts: { ignoreBurnDrop: true }, none: {} });
    const plain = battle(data, [mon(data, "2", 50, { ability: "none" })], [mon(data, "3")]);
    const b = battle(data, [mon(data, "2", 50, { ability: "adapt" })], [mon(data, "3")]);
    const d0 = plain.computeDamage(active(plain, 0), active(plain, 1), data.getMove("2"), ctx("Water", 60)).damage;
    const d1 = b.computeDamage(active(b, 0), active(b, 1), data.getMove("2"), ctx("Water", 60)).damage;
    expect(d1).toBeGreaterThan(d0);
    expect(d1 / d0).toBeCloseTo(2 / 1.5, 1);
    const g = battle(data, [mon(data, "3", 50, { ability: "guts" })], [mon(data, "2")]);
    const before = g.computeDamage(active(g, 0), active(g, 1), data.getMove("3"), ctx("Grass", 60)).damage;
    active(g, 0).status = "brn";
    expect(g.computeDamage(active(g, 0), active(g, 1), data.getMove("3"), ctx("Grass", 60)).damage).toBe(before);
  });

  it("damageTaken and damageDealt apply on matching hits (Multiscale, Filter, Tinted Lens, Sniper)", async () => {
    const data = await setup({ scale: { damageTaken: [{ fullHp: true, multiplier: 0.5 }] }, filt: { damageTaken: [{ superEffective: true, multiplier: 0.75 }] },
      tint: { damageDealt: [{ notVeryEffective: true, multiplier: 2 }] }, snipe: { damageDealt: [{ crit: true, multiplier: 1.5 }] } });
    const d = (b: ReturnType<typeof battle>, move: string, type: string, crit = false) => b.computeDamage(active(b, 0), active(b, 1), data.getMove(move), ctx(type, 60, crit)).damage;
    const plain = battle(data, [mon(data, "2")], [mon(data, "1")]);
    const ms = battle(data, [mon(data, "2")], [mon(data, "1", 50, { ability: "scale" })]);
    expect(d(ms, "2", "Water")).toBeLessThan(d(plain, "2", "Water"));
    active(ms, 1).hp -= 1;
    expect(d(ms, "2", "Water")).toBe(d(plain, "2", "Water"));
    const f = battle(data, [mon(data, "2")], [mon(data, "1", 50, { ability: "filt" })]);
    expect(d(f, "2", "Water")).toBeLessThan(d(plain, "2", "Water")); // Water on Fire is super effective
    const t0 = battle(data, [mon(data, "1")], [mon(data, "2")]);
    const t1 = battle(data, [mon(data, "1", 50, { ability: "tint" })], [mon(data, "2")]);
    expect(d(t1, "1", "Fire")).toBeGreaterThanOrEqual(d(t0, "1", "Fire") * 2 - 1);
    const s0 = battle(data, [mon(data, "1")], [mon(data, "3")]);
    const s1 = battle(data, [mon(data, "1", 50, { ability: "snipe" })], [mon(data, "3")]);
    expect(d(s1, "1", "Fire", false)).toBe(d(s0, "1", "Fire", false));
    expect(d(s1, "1", "Fire", true)).toBeGreaterThan(d(s0, "1", "Fire", true));
  });

  it("unaware ignores the other side's stages, and mold breaker ignores the target's ability", async () => {
    const data = await setup({ aware: { unaware: true }, breaker: { moldBreaker: true }, floaty: { onImmunity: { types: ["Earth"] } } });
    const b = battle(data, [mon(data, "3")], [mon(data, "2", 50, { ability: "aware" })]);
    const before = b.computeDamage(active(b, 0), active(b, 1), data.getMove("3"), ctx("Grass", 60)).damage;
    active(b, 0).boosts.atk = 6;
    expect(b.computeDamage(active(b, 0), active(b, 1), data.getMove("3"), ctx("Grass", 60)).damage).toBe(before);
    const m = battle(data, [mon(data, "3", 50, { ability: "breaker" })], [mon(data, "2", 50, { ability: "aware" })]);
    active(m, 0).boosts.atk = 6;
    expect(m.computeDamage(active(m, 0), active(m, 1), data.getMove("3"), ctx("Grass", 60)).damage).toBeGreaterThan(before);

    const im = battle(data, [mon(data, "4", 50, { moves: ["4"] })], [mon(data, "1", 50, { ability: "floaty" })]);
    use(im, 0);
    expect(active(im, 1).hp).toBe(active(im, 1).maxHp);
    const mb = battle(data, [mon(data, "4", 50, { ability: "breaker", moves: ["4"] })], [mon(data, "1", 50, { ability: "floaty" })]);
    use(mb, 0);
    expect(active(mb, 1).hp).toBeLessThan(active(mb, 1).maxHp);
  });
});

describe("survival, indirect damage and contact hooks", () => {
  it("sturdy survives a knockout hit from full HP; magic guard blocks burn and recoil", async () => {
    const data = await setup({ sturdy: { sturdy: true }, guard: { magicGuard: true } }, [{ id: "nuke", power: 250, type: "Water", category: "special" },
      { id: "crash", power: 60, onHitEffects: [{ type: "recoil", percentOfDamage: 0.5 }] } as never]);
    const b = battle(data, [mon(data, "2", 80, { moves: ["nuke"] })], [mon(data, "1", 5, { ability: "sturdy" })]);
    use(b, 0);
    expect(active(b, 1).hp).toBe(1);
    expect(b.log.some((l) => l.includes("endured the hit"))).toBe(true);
    use(b, 0);
    expect(active(b, 1).fainted).toBe(true); // only from full HP

    const g = battle(data, [mon(data, "3", 50, { ability: "guard", moves: ["crash"] })], [mon(data, "2", 50)]);
    active(g, 0).status = "brn";
    g.endOfTurn();
    expect(active(g, 0).hp).toBe(active(g, 0).maxHp);
    use(g, 0);
    expect(active(g, 0).hp).toBe(active(g, 0).maxHp);
    expect(active(g, 1).hp).toBeLessThan(active(g, 1).maxHp);
  });

  it("contact abilities hurt or status the attacker; a status needs the chance roll", async () => {
    const data = await setup({ barbs: { onContact: { damagePercent: 0.125 } }, shock: { onContact: { statuses: ["par"], chance: 30 } },
      goo: { onContact: { attackerStats: { spe: -1 } } } });
    const b = battle(data, [mon(data, "3", 50, { moves: ["3", "1"] })], [mon(data, "2", 50, { ability: "barbs" })]);
    use(b, 0);
    const atk = active(b, 0);
    expect(atk.hp).toBe(atk.maxHp - Math.floor(atk.maxHp / 8));
    const hp = atk.hp;
    use(b, 0, 1); // no contact
    expect(atk.hp).toBe(hp);

    const miss = battle(data, [mon(data, "3", 50, { moves: ["3"] })], [mon(data, "2", 50, { ability: "shock" })]);
    use(miss, 0); // default rng 0.999: the 30% roll fails
    expect(active(miss, 0).status).toBeNull();
    const rng = new ScriptedRng([], 0.1);
    const hit = battle(data, [mon(data, "3", 50, { moves: ["3"] })], [mon(data, "2", 50, { ability: "shock" })], {}, rng);
    use(hit, 0);
    expect(active(hit, 0).status).toBe("par");

    const g = battle(data, [mon(data, "3", 50, { moves: ["3"] })], [mon(data, "2", 50, { ability: "goo" })]);
    use(g, 0);
    expect(active(g, 0).boosts.spe).toBe(-1);
  });

  it("onKO boosts the attacker after a knockout", async () => {
    const data = await setup({ moxie: { onKO: { stats: { atk: 1 } } } }, [{ id: "nuke", power: 250, type: "Water", category: "special" }]);
    const b = battle(data, [mon(data, "2", 80, { ability: "moxie", moves: ["nuke"] })], [mon(data, "1", 5), mon(data, "1", 5)]);
    use(b, 0);
    expect(active(b, 0).boosts.atk).toBe(1);
  });
});

describe("immunity and stat-change hooks", () => {
  it("status and volatile immunities block those effects", async () => {
    const data = await setup({ limber: { statusImmunities: ["par"] }, focus: { volatileImmunities: ["taunt"] } },
      [{ id: "zap", category: "status", power: 0, onHitEffects: [{ type: "status", status: "par" }] }]);
    const b = battle(data, [mon(data, "2", 50, { moves: ["zap", "11"] })], [mon(data, "3", 50, { ability: "limber" })]);
    use(b, 0);
    expect(active(b, 1).status).toBeNull();
    const t = battle(data, [mon(data, "2", 50, { moves: ["11"] })], [mon(data, "3", 50, { ability: "focus" })]);
    use(t, 0);
    expect(active(t, 1).volatiles.has("taunt")).toBe(false);
  });

  it("foes can't lower protected stats, self-inflicted drops still apply, and a drop by a foe triggers onStatDropped", async () => {
    const data = await setup({ clear: { preventStatDrops: true }, defiant: { onStatDropped: { stats: { atk: 2 } } }, scare: { onSwitchIn: { foeStats: { atk: -1 } } } },
      [{ id: "growl", category: "status", power: 0, onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] },
       { id: "overheat", power: 60, onHitEffects: [{ type: "stat", target: "self", stats: { spa: -2 } }] } as never]);
    const b = battle(data, [mon(data, "2", 50, { moves: ["growl"] })], [mon(data, "3", 50, { ability: "clear", moves: ["overheat"] })]);
    use(b, 0);
    expect(active(b, 1).boosts.atk).toBe(0);
    use(b, 1);
    expect(active(b, 1).boosts.spa).toBe(-2);
    const d = battle(data, [mon(data, "2", 50, { ability: "scare" })], [mon(data, "3", 50, { ability: "defiant" })]);
    expect(active(d, 1).boosts.atk).toBe(1); // -1 then +2
  });

  it("statChangeMultiplier doubles (Simple) or reverses (Contrary) stat changes", async () => {
    const data = await setup({ simple: { statChangeMultiplier: 2 }, contrary: { statChangeMultiplier: -1 } });
    const b = battle(data, [mon(data, "4", 50, { ability: "simple", moves: ["15"] })], [mon(data, "4", 50, { ability: "contrary", moves: ["15"] })]);
    use(b, 0);
    use(b, 1);
    expect(active(b, 0).boosts.def).toBe(4);
    expect(active(b, 1).boosts.def).toBe(-2);
  });

  it("selfStats boosts the holder on entry", async () => {
    const data = await setup({ sword: { onSwitchIn: { selfStats: { atk: 1 } } } });
    const b = battle(data, [mon(data, "2", 50, { ability: "sword" })], [mon(data, "3")]);
    expect(active(b, 0).boosts.atk).toBe(1);
  });
});

describe("priority, accuracy, secondary-effect, crit and multi-hit hooks", () => {
  it("priority bonuses reorder the turn, and a type can block the boosted move", async () => {
    const data = await setup({ prank: { priority: [{ category: "status", amount: 1, blockedByTypes: ["Fire"] }] } });
    // the slow Stone/Earth creature taunts first thanks to the bonus
    const b = battle(data, [mon(data, "4", 50, { ability: "prank", moves: ["11"] })], [mon(data, "2", 50, { moves: ["2"] })]);
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    const jeer = b.log.findIndex((l) => l.includes("used Jeer"));
    expect(jeer).toBeGreaterThanOrEqual(0);
    expect(jeer).toBeLessThan(b.log.findIndex((l) => l.includes("used Tide Jet")));
    const f = battle(data, [mon(data, "4", 50, { ability: "prank", moves: ["11"] })], [mon(data, "1")]);
    use(f, 0);
    expect(active(f, 1).volatiles.has("taunt")).toBe(false);
    expect(f.log.some((l) => l.includes("doesn't affect"))).toBe(true);
  });

  it("no guard makes moves hit, evasion in weather and accuracy multipliers change the roll", async () => {
    const data = await setup({ sure: { noGuard: true }, veil: { evasion: [{ weather: ["downpour"], multiplier: 0.5 }] }, eyes: { accuracy: [{ multiplier: 2 }] } },
      [{ id: "wild", accuracy: 50 }]);
    const roll = (v: number, a: string, d: string, weather = false) => {
      const b = battle(data, [mon(data, "2", 50, { ability: a, moves: ["wild"] })], [mon(data, "3", 50, { ability: d })], {}, new ScriptedRng([], v));
      if (weather) b.setWeather("downpour");
      return b.accuracyCheck(active(b, 0), active(b, 1), 50, data.getMove("wild"));
    };
    expect(roll(0.6, "", "")).toBe(false);
    expect(roll(0.99, "sure", "")).toBe(true);
    expect(roll(0.99, "eyes", "")).toBe(true);
    expect(roll(0.3, "", "veil", false)).toBe(true);
    expect(roll(0.3, "", "veil", true)).toBe(false);
  });

  it("secondary effects: chance multiplier, suppression and shielding", async () => {
    const data = await setup({ grace: { secondaryChanceMultiplier: 2 }, force: { suppressSecondaries: true }, dust: { blockSecondaries: true } },
      [{ id: "jolt", type: "Water", category: "special", power: 60, onHitEffects: [{ type: "status", status: "par", chance: 30 }] }]);
    const run = (a: string, d: string, v: number) => {
      const b = battle(data, [mon(data, "2", 50, { ability: a, moves: ["jolt"] })], [mon(data, "3", 50, { ability: d })], {}, new ScriptedRng([], v));
      use(b, 0);
      return active(b, 1).status;
    };
    expect(run("", "", 0.5)).toBeNull();
    expect(run("grace", "", 0.5)).toBe("par");
    expect(run("force", "", 0.01)).toBeNull();
    expect(run("", "dust", 0.01)).toBeNull();
    expect(run("", "", 0.01)).toBe("par");
  });

  it("multiHitMax always hits the maximum; critImmune prevents critical hits; critStage raises the rate", async () => {
    const data = await setup({ link: { multiHitMax: true }, armor: { critImmune: true }, luck: { critStage: 2 } },
      [{ id: "flurry", power: 20, multiHit: { min: 2, max: 5 } } as never]);
    const b = battle(data, [mon(data, "2", 50, { ability: "link", moves: ["flurry"] })], [mon(data, "4", 50)], {}, new ScriptedRng([], 0.01));
    use(b, 0);
    expect(b.log).toContain("Hit 5 time(s)!");
    const c = battle(data, [mon(data, "2")], [mon(data, "3", 50, { ability: "armor" })], {}, new ScriptedRng([], 0));
    expect(c.rollCrit(3, active(c, 0), active(c, 1))).toBe(false);
    const l = battle(data, [mon(data, "2", 50, { ability: "luck" })], [mon(data, "3")], {}, new ScriptedRng([], 0.4));
    expect(l.rollCrit(0, active(l, 0), active(l, 1))).toBe(true); // stage 2 = 1/2
    expect(l.rollCrit(0)).toBe(false);
  });
});

describe("switch-out and end-of-turn hooks", () => {
  it("onSwitchOut heals and cures when the holder is withdrawn", async () => {
    const data = await setup({ regen: { onSwitchOut: { healPercent: 0.33334, cureStatus: true } } });
    const b = battle(data, [mon(data, "2", 50, { ability: "regen" }), mon(data, "3")], [mon(data, "1")]);
    const c = active(b, 0);
    c.hp = 1; c.status = "psn";
    b.runTurn([{ kind: "switch", slot: 0, partyIndex: 1 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(c.hp).toBe(1 + Math.floor(c.maxHp * 0.33334));
    expect(c.status).toBeNull();
  });

  it("onResidual boosts, heals in weather and cures; poison heal reverses poison damage", async () => {
    const data = await setup({ boost: { onResidual: [{ stats: { spe: 1 } }] }, dish: { onResidual: [{ weather: ["downpour"], healPercent: 0.0625 }] },
      shed: { onResidual: [{ cureStatusChance: 100 }] }, pheal: { poisonHeal: true } });
    const b = battle(data, [mon(data, "2", 50, { ability: "boost" })], [mon(data, "3", 50, { ability: "dish" })]);
    active(b, 1).hp = 10;
    b.endOfTurn();
    expect(active(b, 0).boosts.spe).toBe(0); // not on the turn it came in
    active(b, 0).activeTurns = 1;
    b.endOfTurn();
    expect(active(b, 0).boosts.spe).toBe(1);
    expect(active(b, 1).hp).toBe(10); // no rain yet
    b.setWeather("downpour");
    b.endOfTurn();
    expect(active(b, 1).hp).toBeGreaterThan(10);
    const s = battle(data, [mon(data, "2", 50, { ability: "shed" })], [mon(data, "3", 50, { ability: "pheal" })], {}, new ScriptedRng([], 0.5));
    active(s, 0).status = "brn";
    active(s, 1).status = "tox";
    active(s, 1).hp = 10;
    s.endOfTurn();
    expect(active(s, 0).status).toBeNull();
    expect(active(s, 1).hp).toBe(10 + Math.floor(active(s, 1).maxHp / 8));
  });
});
