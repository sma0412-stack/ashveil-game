import { describe, expect, it } from "vitest";
import { loadGameData, type JsonReader } from "../src/core/data";
import { fsReader } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import { Resolver, convertTeam, parsePaste, parseTeamTitle, type NameIndex } from "../tools/pokepaste-lib";
import { FIXTURE_DIR, active, battle, mon } from "./helpers";

// ---------------------------------------------------------------- importer
const index: NameIndex = {
  species: [
    { id: "10", name: "Basemon", abilities: ["plain"], hiddenAbility: null },
    { id: "10-mega", name: "Basemon (Mega)", baseSpecies: "10", requiredItem: "basemonite", abilities: ["mega-only"] },
    { id: "11", name: "Othermon", abilities: ["plain"] },
    { id: "11-local", name: "Local Othermon", baseSpecies: "11", abilities: ["plain"] },
    { id: "12-custom", name: "Customon", abilities: ["plain"] },
  ],
  moves: [{ id: "hit", name: "Hit" }, { id: "shift-hit", name: "Shift Hit" }],
  abilities: [{ id: "plain", name: "Plain" }, { id: "mega-only", name: "Mega Only" }],
  items: [{ id: "basemonite", name: "Basemonite" }, { id: "band", name: "Band" }],
  natures: [{ id: "hardy", name: "Hardy", plus: null, minus: null }],
};
const idMap = { species: { "Regional +Odd (Othermon)": "11-local" } };
const convert = (paste: string) => {
  const r = new Resolver(idMap as never, index);
  const [team] = parsePaste(paste);
  return { t: convertTeam(team, r, { id: "x", name: "X", defaultNature: "hardy", defaultLevel: 50 }), r };
};

describe("paste importer", () => {
  it("splits team titles: folder, subtitle and (Doubles)", () => {
    expect(parseTeamTitle("Region/Captain Ana Bell - Fire Ice (Doubles)")).toEqual({ name: "Captain Ana Bell", subtitle: "Fire Ice", doubles: true });
    expect(parseTeamTitle("Plain Name")).toEqual({ name: "Plain Name", subtitle: undefined, doubles: false });
  });

  it("takes doubles format from '(Doubles)' in the team title", () => {
    const { t } = convert("=== [anyformat] Folder/Team - A B (Doubles) ===\nBasemon\nAbility: Plain\n- Hit\n\nOthermon\nAbility: Plain\n- Hit\n");
    expect(t.format).toBe("doubles");
  });

  it("a label that names a species wins over the species in brackets, and isn't kept as a nickname", () => {
    const { t, r } = convert("Customon (+Extra) (Basemon) @ Band\nAbility: Plain\n- Hit\n");
    expect(r.errors).toEqual([]);
    expect(t.party[0].speciesId).toBe("12-custom");
    expect(t.party[0].nickname).toBeUndefined();
  });

  it("an id-map key 'Label (Species)' resolves regional labels", () => {
    const { t } = convert("Regional +Odd (Othermon) (F)\nAbility: Plain\n- Hit\n");
    expect(t.party[0].speciesId).toBe("11-local");
    expect(t.party[0].gender).toBe("F");
  });

  it("an ordinary nickname stays a nickname", () => {
    const { t } = convert("Sparky (Basemon)\nAbility: Plain\n- Hit\n");
    expect(t.party[0]).toMatchObject({ speciesId: "10", nickname: "Sparky" });
  });

  it("'X-Mega @ stone' starts as the base form; a Mega-only ability is swapped with a note", () => {
    const { t, r } = convert("Basemon (Mega) @ Basemonite\nAbility: Mega Only\n- Hit\n");
    expect(t.party[0]).toMatchObject({ speciesId: "10", item: "basemonite", ability: "plain" });
    expect(r.notes.join()).toMatch(/Mega form's ability/);
  });

  it("'Move [Type]' records a per-creature move type", () => {
    const { t } = convert("Basemon\nAbility: Plain\n- Shift Hit [Ice]\n- Hit\n");
    expect(t.party[0].moves).toEqual(["shift-hit", "hit"]);
    expect(t.party[0].moveTypes).toEqual({ "shift-hit": "Ice" });
  });
});

// ---------------------------------------------------------------- held items
const TEST_ITEMS = [
  { id: "t-lock", name: "Lock", category: "held", held: { statMultipliers: { atk: 1.5 }, lockMove: true } },
  { id: "t-evo", name: "Evo", category: "held", held: { statMultipliers: { def: 1.5 }, onlyIfCanEvolve: true } },
  { id: "t-sludge", name: "Sludge", category: "held", held: { endOfTurnHealPercent: 0.0625, endOfTurnHealTypes: ["Fire"], endOfTurnDamagePercent: 0.125 } },
  { id: "t-berry", name: "Berry", category: "held", held: { pinchHeal: { belowPercent: 0.5, healPercent: 0.25 } } },
  { id: "t-quick", name: "Quick", category: "held", held: { pinchPriority: { belowPercent: 0.25 } } },
  { id: "t-policy", name: "Policy", category: "held", held: { superEffectiveStats: { atk: 2, spa: 2 } } },
  { id: "t-balloon", name: "Balloon", category: "held", held: { airborneUntilHit: true } },
  { id: "t-boots", name: "Boots", category: "held", held: { hazardImmune: true } },
  { id: "t-rock", name: "Rock", category: "held", held: { flinchChance: 100 } },
  { id: "t-helmet", name: "Helmet", category: "held", held: { contactDamagePercent: 1 / 6 } },
  { id: "t-lens", name: "Lens", category: "held", held: { accuracyMultiplier: 1.1 } },
  { id: "t-orb", name: "Orb", category: "held", held: { endOfTurnStatus: "brn" } },
  { id: "t-band", name: "Band", category: "held", held: { surviveChance: 10 } },
  { id: "t-bell", name: "Bell", category: "held", held: { healOnDamagePercent: 0.125 } },
  { id: "t-powder", name: "Powder", category: "held", held: { evasionMultiplier: 0.9 } },
  { id: "t-zoom", name: "Zoom", category: "held", held: { accuracyIfMovingLast: 1.2 } },
  { id: "t-bulb", name: "Bulb", category: "held", held: { onHitStats: { types: ["Fire"], stats: { spa: 1 } } } },
  { id: "t-kee", name: "Kee", category: "held", held: { berry: true, onHitStats: { categories: ["special"], stats: { spd: 1 } } } },
  { id: "t-jab", name: "Jab", category: "held", held: { berry: true, retaliate: { category: "physical", percent: 0.125 } } },
  { id: "t-claw", name: "Claw", category: "held", held: { quickChance: 20 } },
  { id: "t-tail", name: "Tail", category: "held", held: { movesLast: true } },
  { id: "t-gem", name: "Gem", category: "held", held: { typeGem: { type: "Fire", multiplier: 1.3 } } },
  { id: "t-herb", name: "Herb", category: "held", held: { restoresLoweredStats: true } },
  { id: "t-amulet", name: "Amulet", category: "held", held: { blocksFoeStatDrops: true } },
  { id: "t-dice", name: "Dice", category: "held", held: { loadedDice: true } },
  { id: "t-goggles", name: "Goggles", category: "held", held: { flagImmunities: ["powder"], weatherImmune: true } },
  { id: "t-cloak", name: "Cloak", category: "held", held: { blockSecondaries: true } },
  { id: "t-pads", name: "Pads", category: "held", held: { noContact: true } },
  { id: "t-glove", name: "Glove", category: "held", held: { flagPower: { flag: "punch", multiplier: 1.1, noContact: true } } },
  { id: "t-spray", name: "Spray", category: "held", held: { afterMoveStats: { flag: "sound", stats: { spa: 1 } } } },
  { id: "t-blunder", name: "Blunder", category: "held", held: { onMissStats: { spe: 2 } } },
  { id: "t-seed", name: "Seed", category: "held", held: { whenActive: { fields: ["t-field"], pseudo: ["trick-warp"], stats: { def: 1 } } } },
  { id: "t-lansat", name: "Lansat", category: "held", held: { berry: true, pinchVolatile: { belowPercent: 0.25, volatile: "t-focus" } } },
  { id: "t-starf", name: "Starf", category: "held", held: { berry: true, pinchStats: { belowPercent: 0.25, randomStat: 2 } } },
  { id: "t-enigma", name: "Enigma", category: "held", held: { berry: true, superEffectiveHeal: 0.25 } },
  { id: "t-leppa", name: "Leppa", category: "held", held: { berry: true, ppRestore: 10 } },
  { id: "t-ball", name: "Ball", category: "held", held: { species: ["1"], statMultipliers: { atk: 2 } } },
  { id: "t-orbit", name: "Orbit", category: "held", held: { powerBoost: { types: ["Fire"], multiplier: 1.2 } } },
  { id: "t-iron", name: "Iron", category: "held", held: { grounds: true, statMultipliers: { spe: 0.5 } } },
  { id: "t-float", name: "Float", category: "held", held: { weightMultiplier: 0.5 } },
  { id: "t-grip", name: "Grip", category: "held", held: { volatileTurns: { "t-bind": 7 }, volatileDamage: { "t-bind": 1 / 6 } } },
  { id: "t-umbrella", name: "Umbrella", category: "held", held: { ignoresWeather: ["downpour"] } },
  { id: "t-ring", name: "Ring", category: "held", held: { noTypeImmunities: true } },
  { id: "t-shell", name: "Shell", category: "held", held: { ignoresTrapping: true } },
  { id: "t-knot", name: "Knot", category: "held", held: { sharesVolatiles: ["t-bind"] } },
  { id: "t-shield", name: "Shield", category: "held", held: { abilityShield: true } },
  { id: "t-mirror", name: "Mirror", category: "held", held: { copiesFoeBoosts: true } },
  { id: "t-eject", name: "Eject", category: "held", held: { ejectOnHit: true } },
  { id: "t-pack", name: "Pack", category: "held", held: { ejectOnStatDrop: true } },
  { id: "t-card", name: "Card", category: "held", held: { dragsAttacker: true } },
  { id: "t-booster", name: "Booster", category: "held", held: { boostsHighestStat: true } },
  { id: "t-micle", name: "Micle", category: "held", held: { berry: true, pinchVolatile: { belowPercent: 0.25, volatile: "t-aim" } } },
  { id: "t-tablet", name: "Tablet", category: "held", held: { itemType: "Water" } },
  { id: "t-fseed", name: "FSeed", category: "held", held: { fieldSeeds: {
    "t-field": { rule: { boosts: { def: 1 }, status: "psn" }, moves: ["15"], types: ["Earth"], effects: [{ type: "volatile", volatile: "t-heavy" }], recharge: true, hazardsBothSides: ["shards"] },
  } } },
  { id: "t-fseed2", name: "FSeed2", category: "held", held: { fieldSeeds: { "still-test": { hazardsBothSides: ["shards"] } } } },
  { id: "t-fseed3", name: "FSeed3", category: "held", held: { fieldSeeds: { "mire-test": { rule: { boosts: { def: 1 } }, change: { to: "still-test", message: "The seed stilled the field!" } } } } },
  { id: "t-amp", name: "Amp", category: "held", held: { extendsTurns: { "trick-warp": 8 } } },
  { id: "t-figy", name: "Figy", category: "held", held: { berry: true, pinchHeal: { belowPercent: 0.25, healPercent: 1 / 3, confuseIfLowers: "atk" } } },
];
const base = fsReader(FIXTURE_DIR);
const reader: JsonReader = async (name) => {
  const v = await base(name);
  if (name === "items") return [...(v as unknown[]), ...TEST_ITEMS];
  // give one species an evolution so "can still evolve" has something to test
  if (name === "species") return (v as { id: string; evolutions: unknown[] }[]).map((s) => s.id === "1" ? { ...s, evolutions: [{ to: "2", method: "level", level: 99 }] } : s);
  return v;
};
const data = await loadGameData(reader);
const testMove = (m: Record<string, unknown>) => data.moves.set(m.id as string, { name: m.id, type: "Normal", category: "physical", power: 40, accuracy: 100, pp: 10,
  priority: 0, target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...m } as never);
testMove({ id: "t-powder", type: "Grass", category: "status", power: 0, flags: ["powder"], onHitEffects: [{ type: "status", status: "slp" }] });
testMove({ id: "t-judge", typeFromItem: true });
testMove({ id: "t-sound", category: "special", flags: ["sound"] });
testMove({ id: "t-punch", flags: ["contact", "punch"] });
testMove({ id: "t-wild", accuracy: 1 });
testMove({ id: "t-shock", onHitEffects: [{ type: "status", status: "par", chance: 100 }] });
data.volatiles.set("t-bind", { id: "t-bind", name: "Bind", duration: [4, 5], trapsHolder: true, residual: { damagePercent: 0.125 } } as never);
data.volatiles.set("t-aim", { id: "t-aim", name: "Aim", nextAccuracyMultiplier: 1.2 } as never);
data.volatiles.set("t-heavy", { id: "t-heavy", name: "Heavy", startMessage: "", weightMultiplier: 2 } as never);
data.volatiles.set("t-focus", { id: "t-focus", name: "Focus", critStage: 2 } as never);

describe("held items", () => {
  it("lockMove: after the first move the holder can't pick another until it switches out", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["1", "7"], item: "t-lock" })], [mon(data, "3", 50)]);
    const me = active(b, 0);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.canUseMove(me, 1).ok).toBe(false);
    expect(b.canUseMove(me, 0).ok).toBe(true);
    me.resetOnSwitchOut();
    expect(b.canUseMove(me, 1).ok).toBe(true);
  });

  it("onlyIfCanEvolve: the stat boost needs a creature that can still evolve", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-evo" })], [mon(data, "3", 50, { item: "t-evo", ability: "steady" })]);
    const a = active(b, 0), f = active(b, 1);
    expect(b.stat(a, "def")).toBe(Math.floor(a.stats.def * 1.5));
    expect(b.stat(f, "def")).toBe(f.stats.def);
  });

  it("type-gated end-of-turn item heals matching holders and hurts the rest", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-sludge" })], [mon(data, "3", 50, { item: "t-sludge" })]);
    const fire = active(b, 0), grass = active(b, 1);
    fire.hp -= 20;
    const before = fire.hp;
    b.endOfTurn();
    expect(fire.hp).toBe(before + Math.floor(fire.maxHp * 0.0625));
    expect(grass.hp).toBe(grass.maxHp - Math.floor(grass.maxHp * 0.125));
  });

  it("pinch heal: consumed once HP drops to the threshold", () => {
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50, { item: "t-berry" })]);
    const t = active(b, 1);
    b.applyDamage(t, Math.ceil(t.maxHp * 0.6));
    b.update();
    expect(t.item).toBeNull();
    expect(t.hp).toBe(t.maxHp - Math.ceil(t.maxHp * 0.6) + Math.floor(t.maxHp * 0.25));
  });

  it("pinch priority: a low-HP holder moves first in its bracket, consuming the item", () => {
    const slow = mon(data, "3", 5, { moves: ["3"], item: "t-quick" });
    const b = battle(data, [mon(data, "1", 80, { moves: ["1"] })], [slow]);
    const s = active(b, 1);
    s.hp = 1;
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    const firstUse = b.log.findIndex((l) => l.includes(" used "));
    expect(b.log[firstUse]).toContain(s.name);
    expect(s.item).toBeNull();
  });

  it("super-effective trigger: boosts and is consumed", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"] })], [mon(data, "3", 80, { item: "t-policy" })]);
    const t = active(b, 1);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 }); // Fire into Grass
    expect(t.boosts.atk).toBe(2);
    expect(t.item).toBeNull();
  });

  it("airborne item: immune to the type airborne creatures ignore, popped by any damaging hit", () => {
    const b = battle(data, [mon(data, "4", 50, { moves: ["4", "6"] })], [mon(data, "1", 50, { item: "t-balloon" })]);
    const t = active(b, 1), me = active(b, 0);
    expect(b.effectiveness("Earth", t)).toBe(0);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 1 });
    expect(t.item).toBeNull();
    expect(b.effectiveness("Earth", t)).toBeGreaterThan(0);
  });

  it("hazard immunity: no damage on entry", () => {
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50), mon(data, "4", 50, { item: "t-boots" })]);
    b.sides[1].hazards.set("shards", 1);
    b.doSwitch(b.sides[1], 0, 1);
    const inc = active(b, 1);
    expect(inc.hp).toBe(inc.maxHp);
  });

  it("flinch item: damaging hits can flinch", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"], item: "t-rock" })], [mon(data, "3", 80)], {}, new ScriptedRng([], 0));
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(b, 1).volatiles.has("flinch")).toBe(true);
  });

  it("contact damage item: hurts attackers that make contact", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["3"] })], [mon(data, "3", 80, { item: "t-helmet", ability: "steady" })]);
    const me = active(b, 0);
    const contact = data.getMove("3").flags.includes("contact");
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(me.hp).toBe(contact ? me.maxHp - Math.floor(me.maxHp / 6) : me.maxHp);
  });

  it("accuracy item: multiplies the hit chance", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-lens" })], [mon(data, "3", 50)], {}, new ScriptedRng([0.97]));
    expect(b.accuracyCheck(active(b, 0), active(b, 1), 90)).toBe(true); // 97 < 99
  });

  it("per-creature move type overrides the move's own type", () => {
    const c = mon(data, "1", 50, { moves: ["7"] });
    c.moveTypes = { "7": "Water" };
    const b = battle(data, [c], [mon(data, "3", 50)]);
    expect(b.resolveMoveType(active(b, 0), data.getMove("7")).type).toBe("Water");
  });

  it("status orb: the holder gets the status at the end of the turn, unless it already has one", () => {
    const b = battle(data, [mon(data, "3", 50, { item: "t-orb" })], [mon(data, "1", 50, { item: "t-orb" })]);
    active(b, 1).status = "par";
    b.endOfTurn();
    expect(active(b, 0).status).toBe("brn");
    expect(active(b, 1).status).toBe("par");
  });

  it("survive chance: a lucky holder hangs on at 1 HP from a move, keeps the item", () => {
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50, { item: "t-band" })], {}, new ScriptedRng([0.05]));
    const t = active(b, 1);
    t.hp = 10;
    b.applyDamage(t, 50, { source: active(b, 0), category: "physical" });
    expect(t.hp).toBe(1);
    expect(t.item).toBe("t-band");
    b.applyDamage(t, 50); // indirect damage is not survived
    expect(t.fainted).toBe(true);
  });

  it("heal on damage: the holder heals a share of what its move dealt", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"], item: "t-bell" })], [mon(data, "3", 80, { ability: "steady" })]);
    const me = active(b, 0), t = active(b, 1);
    me.hp = 1;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(me.hp).toBe(1 + Math.max(1, Math.floor((t.maxHp - t.hp) / 8)));
  });

  it("evasion and moving-last accuracy items", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-zoom" })], [mon(data, "3", 50, { item: "t-powder" })], {}, new ScriptedRng([0.85, 0.85]));
    const me = active(b, 0), t = active(b, 1);
    expect(b.accuracyCheck(me, t, 100)).toBe(true); // 85 < 90
    t.movedThisTurn = true;
    expect(b.accuracyCheck(me, t, 80)).toBe(true); // 80 * 1.2 * 0.9 = 86.4
  });

  it("on-hit stat items: by move type, and a berry by category", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["1", "7"] })], [mon(data, "4", 80, { item: "t-bulb", ability: "steady" })]);
    const me = active(b, 0), t = active(b, 1);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 1 });
    expect(t.item).toBe("t-bulb");
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.boosts.spa).toBe(1);
    expect(t.item).toBeNull();
  });

  it("retaliation berry: hurts a physical attacker, even if the holder faints", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"] })], [mon(data, "3", 50, { item: "t-jab", ability: "steady" })]);
    const me = active(b, 0), t = active(b, 1);
    const physical = data.getMove("7").category === "physical";
    t.hp = 1;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.fainted).toBe(true);
    expect(me.hp).toBe(physical ? me.maxHp - Math.floor(me.maxHp / 8) : me.maxHp);
  });

  it("quick and lagging items change the order within a priority bracket", () => {
    // a slow holder of the quick item goes first when the roll succeeds
    const b = battle(data, [mon(data, "1", 80, { moves: ["1"] })], [mon(data, "3", 5, { moves: ["3"], item: "t-claw" })], {}, new ScriptedRng([], 0.1));
    b.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(b.log.find((l) => l.includes(" used "))).toContain(active(b, 1).name);
    const b2 = battle(data, [mon(data, "1", 80, { moves: ["1"], item: "t-tail" })], [mon(data, "3", 5, { moves: ["3"] })]);
    b2.runTurn([{ kind: "move", slot: 0, moveIndex: 0 }], [{ kind: "move", slot: 0, moveIndex: 0 }]);
    expect(b2.log.find((l) => l.includes(" used "))).toContain(active(b2, 1).name);
  });

  it("gem: boosts the first move of its type and is used up", () => {
    const plain = battle(data, [mon(data, "1", 50, { moves: ["1"] })], [mon(data, "4", 80, { ability: "steady" })], {}, new ScriptedRng([], 0.5));
    plain.useMove(active(plain, 0), { kind: "move", slot: 0, moveIndex: 0 });
    const dPlain = active(plain, 1).maxHp - active(plain, 1).hp;
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"], item: "t-gem" })], [mon(data, "4", 80, { ability: "steady" })], {}, new ScriptedRng([], 0.5));
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(b, 0).item).toBeNull();
    expect(active(b, 1).maxHp - active(b, 1).hp).toBeGreaterThan(dPlain);
  });

  it("stat items: lowered stats are restored once, foes can't lower an amulet holder's stats", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-herb" })], [mon(data, "3", 50, { item: "t-amulet" })]);
    const me = active(b, 0), foe = active(b, 1);
    b.boost(me, { atk: -2, spe: 1 }, foe);
    expect(me.boosts.atk).toBe(-2); // the item waits until the move is over
    b.settleBoosts();
    expect(me.boosts.atk).toBe(0);
    expect(me.boosts.spe).toBe(1);
    expect(me.item).toBeNull();
    b.boost(foe, { def: -1 }, me);
    expect(foe.boosts.def).toBe(0);
    b.boost(foe, { def: -1 }, foe); // its own drops still happen
    expect(foe.boosts.def).toBe(-1);
  });

  it("loaded dice: 2-5 hit moves hit 4 or 5 times", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-dice" })], [mon(data, "3", 50)], {}, new ScriptedRng([0, 0.99]));
    const me = active(b, 0);
    expect(b.rollHits({ min: 2, max: 5 } as never, me).count).toBe(4);
    expect(b.rollHits({ min: 2, max: 5 } as never, me).count).toBe(5);
  });

  it("flavour pinch berry: heals a third and confuses a holder whose nature lowers the stat", () => {
    const minus = [...data.natures.values()].find((n) => n.minus === "atk")!;
    const other = [...data.natures.values()].find((n) => n.minus !== "atk")!;
    for (const [nat, confused] of [[minus, true], [other, false]] as const) {
      const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50, { item: "t-figy", nature: nat.id })]);
      const t = active(b, 1);
      b.applyDamage(t, t.maxHp - Math.floor(t.maxHp / 5));
      b.update();
      expect(t.item).toBeNull();
      expect(t.volatiles.has("confusion")).toBe(confused);
    }
  });

  it("protective items: powder and weather immunity, blocked added effects", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-powder", "t-shock"] })], [mon(data, "3", 50, { item: "t-goggles", ability: "steady" })]);
    const me = active(b, 0), t = active(b, 1);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(t.status).toBeNull();
    t.item = "t-cloak";
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 1 });
    expect(t.status).toBeNull();
    t.item = null;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 1 });
    expect(t.status).toBe("par");
  });

  it("contact items: pads and a punching item stop contact, the glove also adds power", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-pads" })], [mon(data, "3", 50)]);
    const me = active(b, 0);
    expect(b.makesContact(me, data.getMove("7"))).toBe(false);
    me.item = "t-glove";
    expect(b.makesContact(me, data.getMove("7"))).toBe(true);
    expect(b.makesContact(me, data.getMove("t-punch"))).toBe(false);
    const dGlove = b.computeDamage(me, active(b, 1), data.getMove("t-punch"), { moveType: "Normal", power: 40, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    me.item = null;
    const dBare = b.computeDamage(me, active(b, 1), data.getMove("t-punch"), { moveType: "Normal", power: 40, spread: false, crit: false, roll: 15, ignoreTypeChart: false }).damage;
    expect(dGlove).toBeGreaterThan(dBare);
  });

  it("move-triggered items: a sound move uses the spray, a miss uses the policy", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-sound", "t-wild"], item: "t-spray" })], [mon(data, "3", 80, { ability: "steady" })], {}, new ScriptedRng([], 0.5));
    const me = active(b, 0);
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(me.boosts.spa).toBe(1);
    expect(me.item).toBeNull();
    me.item = "t-blunder";
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 1 });
    expect(me.boosts.spe).toBe(2);
    expect(me.item).toBeNull();
  });

  it("activation items fire once their field or pseudo-weather is up", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-seed" })], [mon(data, "3", 50, { item: "t-seed" })]);
    b.activationItems();
    expect(active(b, 0).item).toBe("t-seed");
    b.pseudo.set("trick-warp", 5);
    b.activationItems();
    expect(active(b, 0).boosts.def).toBe(1);
    expect(active(b, 1).item).toBeNull();
  });

  it("pinch berries that give a volatile or raise a random stat", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-lansat" })], [mon(data, "3", 50, { item: "t-starf" })], {}, new ScriptedRng([0.99], 0.5));
    const me = active(b, 0), t = active(b, 1);
    b.applyDamage(me, me.maxHp - 2);
    b.update();
    expect(me.volatiles.has("t-focus")).toBe(true);
    b.applyDamage(t, t.maxHp - 2);
    b.update();
    expect(t.boosts.spe).toBe(2); // the last of the five stats for a roll of 0.99
  });

  it("super-effective healing berry and PP restoring berry", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["1"], item: "t-leppa" })], [mon(data, "3", 80, { item: "t-enigma", ability: "steady" })]);
    const me = active(b, 0), t = active(b, 1);
    me.ref.moves[0].pp = 1;
    b.useMove(me, { kind: "move", slot: 0, moveIndex: 0 });
    expect(me.ref.moves[0].pp).toBe(10);
    expect(me.item).toBeNull();
    expect(t.item).toBeNull();
    expect(b.log.some((l) => l.includes("restored HP using its Enigma"))).toBe(true);
  });

  it("species items only work for their species", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-ball" })], [mon(data, "3", 50, { item: "t-ball" })]);
    expect(b.stat(active(b, 0), "atk")).toBe(active(b, 0).stats.atk * 2);
    expect(b.heldOf(active(b, 1))).toBeUndefined();
  });

  it("power boost item: raises the base power of its types", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-orbit" })], [mon(data, "4", 50)]);
    const me = active(b, 0), t = active(b, 1), ctx = { moveType: "Fire", power: 100, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    const boosted = b.computeDamage(me, t, data.getMove("1"), ctx).damage;
    me.item = null;
    expect(boosted).toBeGreaterThan(b.computeDamage(me, t, data.getMove("1"), ctx).damage);
  });

  it("grounding and weight items", () => {
    const b = battle(data, [mon(data, "5", 50, { item: "t-iron" })], [mon(data, "3", 50, { item: "t-float" })]);
    const air = active(b, 0);
    expect(b.isGrounded(air)).toBe(true);
    expect(b.effectiveness("Earth", air)).toBe(1);
    expect(b.speed(air)).toBe(Math.floor(air.stats.spe * 0.5));
    const t = active(b, 1), w = b.weightOf(t);
    t.item = null;
    expect(b.weightOf(t)).toBe(w * 2);
  });

  it("binding items: longer binding that hurts more; shed item escapes; knot shares it back", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-grip" })], [mon(data, "3", 50, { item: "t-shell", ability: "steady" })]);
    const me = active(b, 0), t = active(b, 1);
    b.addVolatile(me, t, "t-bind");
    expect(t.volatiles.get("t-bind")).toBe(7);
    expect(b.canSwitchOut(t)).toBe(true);
    b.volatileResiduals(t);
    expect(t.hp).toBe(t.maxHp - Math.floor(t.maxHp / 6));
    t.item = "t-knot";
    t.volatiles.delete("t-bind");
    b.addVolatile(me, t, "t-bind");
    expect(me.volatiles.has("t-bind")).toBe(true);
  });

  it("umbrella and ring target", () => {
    const b = battle(data, [mon(data, "2", 50)], [mon(data, "1", 50, { item: "t-umbrella" })]);
    const me = active(b, 0), t = active(b, 1), ctx = { moveType: "Water", power: 60, spread: false, crit: false, roll: 15, ignoreTypeChart: false };
    b.weather = { id: "downpour", turns: 5 };
    const shaded = b.computeDamage(me, t, data.getMove("2"), ctx).damage;
    t.item = null;
    expect(b.computeDamage(me, t, data.getMove("2"), ctx).damage).toBeGreaterThan(shaded);
    const air = mon(data, "5", 50, { item: "t-ring" });
    const b2 = battle(data, [mon(data, "4", 50)], [air]);
    expect(b2.effectiveness("Earth", active(b2, 1))).toBe(1);
  });

  it("ability shield: a mold-breaking attacker still faces the ability", () => {
    data.abilities.set("t-breaker", { id: "t-breaker", name: "Breaker", hooks: { moldBreaker: true } } as never);
    data.abilities.set("t-wall", { id: "t-wall", name: "Wall", hooks: { sturdy: true } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-breaker" })], [mon(data, "3", 50, { ability: "t-wall", item: "t-shield" })]);
    expect(b.defHooks(active(b, 0), active(b, 1)).sturdy).toBe(true);
    active(b, 1).item = null;
    expect(b.defHooks(active(b, 0), active(b, 1)).sturdy).toBeUndefined();
  });

  it("mirror herb: copies a foe's stat rises once", () => {
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50, { item: "t-mirror" })]);
    const me = active(b, 0), t = active(b, 1);
    b.boost(me, { atk: 2, def: -1 });
    b.settleBoosts();
    expect(t.boosts.atk).toBe(2);
    expect(t.boosts.def).toBe(0);
    expect(t.item).toBeNull();
    b.boost(me, { spe: 1 });
    b.settleBoosts();
    expect(t.boosts.spe).toBe(0);
  });

  it("eject item: the holder switches out after a damaging hit", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"] })], [mon(data, "3", 80, { item: "t-eject", ability: "steady" }), mon(data, "4", 50)]);
    const holder = active(b, 1);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(b, 1)).not.toBe(holder);
    expect(holder.item).toBeNull();
  });

  it("eject pack: the holder switches out after a stat drop; no bench, no switch", () => {
    const b = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50, { item: "t-pack" }), mon(data, "4", 50)]);
    const holder = active(b, 1);
    b.boost(holder, { def: -1 }, active(b, 0));
    b.settleBoosts();
    b.runEjects();
    expect(active(b, 1)).not.toBe(holder);
    const b2 = battle(data, [mon(data, "1", 50)], [mon(data, "3", 50, { item: "t-pack" })]);
    b2.boost(active(b2, 1), { def: -1 }, active(b2, 0));
    b2.settleBoosts();
    b2.runEjects();
    expect(active(b2, 1).item).toBe("t-pack");
  });

  it("red card: the attacker is dragged out", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["7"] }), mon(data, "2", 50)], [mon(data, "3", 80, { item: "t-card", ability: "steady" })]);
    const attacker = active(b, 0);
    b.useMove(attacker, { kind: "move", slot: 0, moveIndex: 0 });
    expect(active(b, 0)).not.toBe(attacker);
    expect(active(b, 1).item).toBeNull();
  });

  it("booster item: powers a boost-highest ability without its weather", () => {
    data.abilities.set("t-sunboost", { id: "t-sunboost", name: "Sunboost", hooks: { boostHighestStat: { weather: ["downpour"], multiplier: 1.3, speMultiplier: 1.5 } } } as never);
    const b = battle(data, [mon(data, "1", 50, { ability: "t-sunboost", item: "t-booster" })], [mon(data, "3", 50)]);
    const me = active(b, 0);
    expect(me.boosterActive).toBe(true);
    expect(me.item).toBeNull();
    const k = b.highestStat(me);
    expect(b.stat(me, k)).toBeGreaterThan(me.stats[k]);
    me.resetOnSwitchOut();
    expect(me.boosterActive).toBe(false);
  });

  it("micle-style volatile: the next accuracy check is raised once", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-micle" })], [mon(data, "3", 50)], {}, new ScriptedRng([0.9, 0.9]));
    const me = active(b, 0);
    b.applyDamage(me, me.maxHp - 2);
    b.update();
    expect(me.volatiles.has("t-aim")).toBe(true);
    expect(b.accuracyCheck(me, active(b, 1), 80)).toBe(true); // 90 < 96
    expect(me.volatiles.has("t-aim")).toBe(false);
    expect(b.accuracyCheck(me, active(b, 1), 80)).toBe(false);
  });

  it("item-typed moves and abilities take the held item's type", () => {
    data.abilities.set("t-shifter", { id: "t-shifter", name: "Shifter", hooks: { typeFromItem: true } } as never);
    const b = battle(data, [mon(data, "1", 50, { moves: ["t-judge"], item: "t-tablet", ability: "t-shifter" })], [mon(data, "3", 50)]);
    const me = active(b, 0);
    expect(b.resolveMoveType(me, data.getMove("t-judge")).type).toBe("Water");
    expect(me.types).toEqual(["Water"]);
    me.item = null;
    expect(b.resolveMoveType(me, data.getMove("t-judge")).type).toBe("Normal");
  });

  it("field seed: only on its field, applies every part of its effect to the holder", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-fseed" })], [mon(data, "3", 50)]);
    const me = active(b, 0), w = b.weightOf(me);
    b.activationItems();
    expect(me.item).toBe("t-fseed");
    b.terrain = { id: "t-field", turns: 5 };
    b.activationItems();
    expect(me.item).toBeNull();
    expect(me.boosts.def).toBe(3); // 1 from the rule, 2 from the move
    expect(me.status).toBe("psn");
    expect(me.types).toEqual(["Earth"]);
    expect(b.weightOf(me)).toBe(w * 2);
    expect(me.volatiles.has("recharge")).toBe(true);
    expect(b.sides[0].hazards.has("shards") && b.sides[1].hazards.has("shards")).toBe(true);
  });

  it("a field seed can change the field it goes off on, once its other effects are done", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-fseed3" })], [mon(data, "3", 50)], { startTerrain: "mire-test" });
    expect([active(b, 0).item, active(b, 0).boosts.def, b.terrain?.id]).toEqual([null, 1, "still-test"]);
    expect(b.log).toContain("The seed stilled the field!");
  });

  it("hazards a field seed lays at the start of a battle wait for later switch-ins", () => {
    const b = battle(data, [mon(data, "1", 50, { item: "t-fseed2" })], [mon(data, "3", 50), mon(data, "4", 50)], { startTerrain: "still-test" });
    const foe = active(b, 1);
    expect(b.sides[1].hazards.has("shards")).toBe(true);
    expect(foe.hp).toBe(foe.maxHp);
    b.doSwitch(b.sides[1], 0, 1);
    expect(active(b, 1).hp).toBeLessThan(active(b, 1).maxHp);
  });

  it("an item can extend the pseudo-weather its holder starts", () => {
    const b = battle(data, [mon(data, "1", 50, { moves: ["8"], item: "t-amp" })], [mon(data, "3", 50)]);
    b.useMove(active(b, 0), { kind: "move", slot: 0, moveIndex: 0 });
    expect(b.pseudo.get("trick-warp")).toBe(8);
  });
});
