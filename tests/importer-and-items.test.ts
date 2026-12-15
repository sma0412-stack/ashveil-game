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
});
