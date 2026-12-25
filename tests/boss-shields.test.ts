import { describe, expect, it } from "vitest";
import { Battle } from "../src/battle/battle";
import { loadGameData, type JsonReader } from "../src/core/data";
import { fsReader } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import { GameState } from "../src/overworld/gameState";
import { runScript } from "../src/overworld/script";
import type { BossDef } from "../src/core/types";
import { FIXTURE_DIR, active, battle, fixtureData, mon } from "./helpers";

const data = await fixtureData();

/** Player creature vs one wild boss built from `def`. */
function bossBattle(def: Omit<BossDef, "id">, foe = mon(data, "3", 50, { ability: "steady", moves: ["3"] }), rng = new ScriptedRng()) {
  const b = battle(data, [mon(data, "1", 60, { moves: ["1", "18"] })], [foe], { wild: true, foeBosses: [{ id: "test-boss", ...def }] }, rng);
  return { b, boss: active(b, 1), me: active(b, 0) };
}

describe("shield damage rules", () => {
  it("threshold 0: a lethal hit breaks the shield, refills HP and discards the overflow", () => {
    const { b, boss } = bossBattle({ shields: 2 });
    b.applyDamage(boss, 10);
    const hpBefore = boss.hp;
    expect(b.applyDamage(boss, boss.maxHp * 5)).toBe(hpBefore);
    expect(boss.shields).toBe(1);
    expect(boss.hp).toBe(boss.maxHp);
  });

  it("threshold above 0: HP stops at the threshold, then the shield breaks and HP refills", () => {
    const { b, boss } = bossBattle({ shields: 1, onBreak: { "1": { threshold: 0.5 } } });
    const floorHp = Math.round(boss.maxHp * 0.5);
    b.applyDamage(boss, boss.hp - floorHp - 1); // stays just above the threshold
    expect(boss.shields).toBe(1);
    expect(b.applyDamage(boss, 9999)).toBe(1);
    expect(boss.shields).toBe(0);
    expect(boss.hp).toBe(boss.maxHp);
  });

  it("a threshold written as a percentage means the same thing", () => {
    const { b, boss } = bossBattle({ shields: 1, onBreak: { "1": { threshold: 50 } } });
    b.applyDamage(boss, boss.hp - Math.round(boss.maxHp * 0.5));
    expect(boss.shields).toBe(0);
  });

  it("with no shields left, damage is normal and the boss can faint", () => {
    const { b, boss } = bossBattle({ shields: 1 });
    b.applyDamage(boss, 99999);
    b.applyDamage(boss, 99999);
    expect(boss.fainted).toBe(true);
  });

  it("indirect damage (burn) breaks shields too", () => {
    const { b, boss } = bossBattle({ shields: 1 });
    boss.status = "brn";
    boss.hp = 1;
    b.endOfTurn();
    expect(boss.shields).toBe(0);
    expect(boss.hp).toBe(boss.maxHp);
  });

  it("a survive-at-full-HP item is used before the shield and stops the break", () => {
    const foe = mon(data, "3", 50, { ability: "steady", moves: ["3"], item: "last-thread" });
    const { b, boss, me } = bossBattle({ shields: 1 }, foe);
    b.applyDamage(boss, 99999, { source: me, category: "physical" });
    expect(boss.hp).toBe(1);
    expect(boss.item).toBeNull();
    expect(boss.shields).toBe(1);
  });

  it("each hit of a multi-hit move can break a shield, then keeps hitting the refilled HP", () => {
    const { b, boss, me } = bossBattle({ shields: 2 });
    boss.hp = 1;
    me.ref.moves = [{ id: "16", pp: 10, maxPp: 10 }]; // fixed two-hit move
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(boss.shields).toBe(1);
    expect(boss.hp).toBeLessThan(boss.maxHp);
  });
});

describe("break effects", () => {
  it("are chosen by shield count, highest first, with '*' as the fallback", () => {
    const { b, boss } = bossBattle({
      shields: 3,
      onBreak: { "3": { message: "first {name}" }, "1": { message: "last {1}" }, "*": { message: "fallback" } },
    });
    for (let i = 0; i < 3; i++) b.applyDamage(boss, 99999);
    const order = b.log.filter((l) => l.startsWith("first") || l.startsWith("last") || l === "fallback");
    expect(order).toEqual([`first ${boss.name}`, "fallback", `last ${boss.name}`]);
  });

  it("change the field: terrain, weather, pseudo field", () => {
    const { b, boss } = bossBattle({
      shields: 1,
      onBreak: { "1": { terrain: "ember-confluence", weather: "downpour", weatherTurns: 3, pseudo: "trick-warp", pseudoTurns: 4 } },
    });
    b.applyDamage(boss, 99999);
    expect(b.terrain?.id).toBe("ember-confluence");
    expect(b.weather).toEqual({ id: "downpour", turns: 3 });
    expect(b.pseudo.get("trick-warp")).toBe(4);
  });

  it("a pseudo field already up stays up (a break never toggles it off)", () => {
    const { b, boss } = bossBattle({ shields: 1, onBreak: { "1": { pseudo: "trick-warp" } } });
    b.setPseudo("trick-warp", 5);
    b.applyDamage(boss, 99999);
    expect(b.pseudo.has("trick-warp")).toBe(true);
  });

  it("change the boss: form, ability (switch-in hook runs), types, moves, item", () => {
    const foe = mon(data, "4", 50, { ability: "steady", moves: ["6"] });
    const { b, boss } = bossBattle({
      shields: 1,
      onBreak: { "1": { form: "shattered", ability: "rain-call", types: ["Air"], moves: ["7", "16"], item: "regen-moss" } },
    }, foe);
    b.applyDamage(boss, 99999);
    expect(boss.formId).toBe("4-shattered");
    expect(boss.ability).toBe("rain-call");
    expect(b.weather?.id).toBe("downpour");
    expect(boss.types).toEqual(["Air"]);
    expect(boss.ref.moves.map((m) => m.id)).toEqual(["7", "16"]);
    expect(boss.item).toBe("regen-moss");
  });

  it("cleanse the boss: status, negative volatiles, stat drops or all stat changes", () => {
    const { b, boss } = bossBattle({ shields: 2, onBreak: { "2": { cureStatus: true, clearVolatiles: true, clearStatDrops: true }, "1": { resetStats: true } } });
    boss.status = "par";
    boss.volatiles.set("torment", 3);
    boss.volatiles.set("redirect", 1);
    boss.boosts.atk = -2; boss.boosts.def = 2;
    b.applyDamage(boss, 99999);
    expect(boss.status).toBeNull();
    expect(boss.volatiles.has("torment")).toBe(false);
    expect(boss.volatiles.has("redirect")).toBe(true); // not a negative effect
    expect(boss.boosts.atk).toBe(0);
    expect(boss.boosts.def).toBe(2);
    b.applyDamage(boss, 99999);
    expect(boss.boosts.def).toBe(0);
  });

  it("an explicit clearVolatiles list clears exactly those", () => {
    const { b, boss } = bossBattle({ shields: 1, onBreak: { "1": { clearVolatiles: ["redirect"] } } });
    boss.volatiles.set("redirect", 1); boss.volatiles.set("torment", 3);
    b.applyDamage(boss, 99999);
    expect([...boss.volatiles.keys()]).toEqual(["torment"]);
  });

  it("hit the player's side: status, volatiles, stats, hazards; and buff the boss side", () => {
    const { b, boss, me } = bossBattle({
      shields: 1,
      onBreak: { "1": {
        foeStatus: "psn", foeVolatiles: [{ volatile: "torment", turns: 2 }], foeStats: { spe: -1 },
        foeSide: [{ id: "caltrops", layers: 2 }], bossSide: [{ id: "barrier-veil", turns: 3 }], bossStats: { spa: 2 },
      } },
    });
    b.applyDamage(boss, 99999);
    expect(me.status).toBe("psn");
    expect(me.volatiles.get("torment")).toBe(2);
    expect(me.boosts.spe).toBe(-1);
    expect(b.sides[0].hazards.get("caltrops")).toBe(2);
    expect(b.sides[1].conditions.get("barrier-veil")).toBe(3);
    expect(boss.boosts.spa).toBe(2);
  });

  it("onEntry applies once when the boss first enters", () => {
    const { b, boss } = bossBattle({ shields: 1, onEntry: { bossStats: { def: 1 }, terrain: "ember-confluence" } });
    expect(boss.boosts.def).toBe(1);
    expect(b.terrain?.id).toBe("ember-confluence");
    b.onEntry(boss);
    expect(boss.boosts.def).toBe(1);
  });
});

describe("boss rules outside damage", () => {
  it("listed moves fail against the boss, damaging or not", () => {
    const { b, boss, me } = bossBattle({ shields: 1, immunities: { moves: ["1", "18"] } });
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(boss.hp).toBe(boss.maxHp);
    expect(b.log.at(-1)).toBe(`${boss.name} resisted the attack!`);
    // the status move targets the foe side, so it is not blocked by a per-target immunity
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 1 });
    expect(b.sides[1].hazards.get("caltrops")).toBe(1);
  });

  it("can't be caught while shielded, and can be once the shields are gone if capturable", () => {
    const { b, boss } = bossBattle({ shields: 1, capturable: true }, undefined, new ScriptedRng([], 0));
    b.tryCapture(boss, "capture-orb");
    expect(b.captured).toBeNull();
    b.applyDamage(boss, 99999);
    b.tryCapture(boss, "capture-orb");
    expect(b.captured).not.toBeNull();
  });

  it("a non-capturable boss can't be caught at all", () => {
    const { b, boss } = bossBattle({ shields: 0 }, undefined, new ScriptedRng([], 0));
    b.tryCapture(boss, "capture-orb");
    expect(b.captured).toBeNull();
  });

  it("a caught boss loses its held item, EVs and battle-only moves", () => {
    const foe = mon(data, "3", 50, { ability: "steady", moves: ["3"], item: "regen-moss", evs: { hp: 252 } });
    const { b, boss } = bossBattle({ shields: 1, capturable: true, onBreak: { "1": { moves: ["7"] } } }, foe, new ScriptedRng([], 0));
    b.applyDamage(boss, 99999);
    b.tryCapture(boss, "capture-orb");
    expect(b.captured!.item).toBeNull();
    expect(b.captured!.evs.hp).toBe(0);
    expect(b.captured!.moves.map((m) => m.id)).toEqual(["3"]);
  });

  it("you can't run from a wild boss", () => {
    const { b, me } = bossBattle({ shields: 1 }, undefined, new ScriptedRng([], 0));
    b.tryRun(me);
    expect(b.fled).toBe(false);
  });

  it("the boss name becomes the nickname", () => {
    const { boss } = bossBattle({ shields: 1, name: "Test Titan" });
    expect(boss.name).toBe("Foe Test Titan");
  });
});

describe("boss data loading", () => {
  const withBosses = (bosses: unknown): JsonReader => {
    const base = fsReader(FIXTURE_DIR);
    return async (name) => (name === "bosses" ? bosses : base(name));
  };
  const goodBoss = {
    id: "grove-titan", shields: 2, capturable: true, entryText: "{name} looms!",
    mon: { speciesId: 3, level: 20, ability: "steady", nature: "hardy", evs: {}, ivs: {}, moves: [3] },
    onBreak: { "2": { form: "base", bossStats: { def: 1 } }, "*": { cureStatus: true } },
  };

  it("bosses.json is optional", async () => {
    expect(data.bosses.size).toBe(0);
  });

  it("a bosses.json that exists but fails to load is an error, not silently skipped", async () => {
    const base = fsReader(FIXTURE_DIR);
    const reader: JsonReader = async (name) => { if (name === "bosses") throw new SyntaxError("Unexpected token"); return base(name); };
    await expect(loadGameData(reader)).rejects.toThrow("Unexpected token");
  });

  it("loads bosses, normalises numeric ids and validates clean", async () => {
    const d = await loadGameData(withBosses({ bosses: [goodBoss] }));
    const b = d.getBoss("grove-titan");
    expect(b.mon!.speciesId).toBe("3");
    expect(b.mon!.moves).toEqual(["3"]);
    expect(d.validate()).toEqual([]);
  });

  it("the validator reports bad boss references", async () => {
    const bad = {
      id: "broken", shields: 1, immunities: { moves: ["nope"] },
      mon: { speciesId: "3", level: 5, ability: "steady", nature: "hardy", evs: {}, ivs: {}, moves: ["3"] },
      onBreak: { "4": {}, "1": { weather: "nope", form: "nope", foeSide: [{ id: "nope" }], types: ["Nope"], threshold: 150 } },
    };
    const errs = (await loadGameData(withBosses({ bosses: [bad] }))).validate().join("\n");
    for (const s of ["immune move nope", 'onBreak key "4"', "unknown weather nope", 'form "nope"', "nope is not a hazard", "unknown type Nope", "threshold"]) {
      expect(errs).toContain(s);
    }
  });

  it("a trainer slot can name a boss by id", async () => {
    const d = await loadGameData(withBosses({ bosses: [goodBoss] }));
    const t = [...d.trainers.values()][0];
    const party = t.party.map((p, i) => ({ ...p, boss: i === 0 ? "grove-titan" : undefined }));
    const trainer = { ...t, party, bossShields: null };
    const creatures = party.map((p) => mon(d, p.speciesId, p.level, { moves: p.moves, ability: p.ability }));
    const b = new Battle(d, [mon(d, "1", 60)], creatures, { format: t.format, rng: new ScriptedRng(), foeTrainer: trainer });
    expect(b.sides[1].party[0].shields).toBe(2);
  });

  it("the legacy trainer shorthand becomes a boss with one effect for every shield", async () => {
    const t = [...data.trainers.values()].find((x) => x.bossShields)!;
    const def = data.bossFor(t.party[t.bossShields!.slot ?? 0])!;
    expect(def.shields).toBe(t.bossShields!.bars);
    expect(Object.keys(def.onBreak!)).toEqual(["*"]);
  });

  it("the bossBattle script command asks for the battle and applies winSwitch on a win", async () => {
    const state = GameState.fresh(data);
    const gen = runScript([{ cmd: "bossBattle", boss: "grove-titan", winSwitch: "titan-down" }], state, data);
    expect(gen.next().value).toEqual({ kind: "bossBattle", bossId: "grove-titan" });
    expect(gen.next(true).value).toBe("done");
    expect(state.getSwitch("titan-down")).toBe(true);
  });
});
