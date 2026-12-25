import { describe, expect, it } from "vitest";
import { calcStats } from "../src/core/creature";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { AbilityHooks, MoveDef, SpeciesDef } from "../src/core/types";
import { active, battle, FIXTURE_DIR, mon } from "./helpers";

// Forms over a whole battle: what lasts, what a switch undoes, what fainting undoes. All species and moves are invented.
async function load() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  const ability = (id: string, hooks: AbilityHooks) => data.abilities.set(id, { id, name: id, description: "", hooks } as never);
  const species = (id: string, o: Partial<SpeciesDef>) => data.species.set(id, { ...data.species.get("1")!, id, name: id, types: ["Normal"], altForms: [], evolutions: [], ...o } as never);
  const move = (id: string, o: Partial<MoveDef>) => data.moves.set(id, { id, name: id, type: "Normal", category: "physical", power: 40, accuracy: null, pp: 10, priority: 0,
    target: "normal", critRate: 0, multiHit: null, onHitEffects: [], flags: [], ...o } as never);
  ability("t-plain", {});
  ability("t-grow", { onHpThreshold: { threshold: 0.5, formChange: "big", atEndOfTurn: true } });
  ability("t-first", { onSwitchIn: { firstTime: { selfStats: { atk: 1 } }, selfStats: { def: 1 } } });
  ability("t-aspect", { onSwitchIn: { when: { terastallized: true }, oncePerEntry: true, selfStats: { spe: 1 } } });
  ability("t-zero", { onTerastallize: { clearWeather: true } });
  ability("t-shell", { resistAllAtFullHp: { message: "{name}'s shell gleamed!" } });
  ability("t-modes", { alternatesMode: true, altModeForm: "big" });
  ability("t-arrive", { onSwitchIn: { foeStats: { atk: -1 } } });
  const base = data.species.get("1")!.baseStats;
  species("t-kin", { abilities: ["t-plain"] });
  species("t-kin-big", { abilities: ["t-plain"], baseSpecies: "t-kin", baseStats: { ...base, hp: base.hp * 2 } });
  species("t-kin-mega", { abilities: ["t-arrive"] });
  species("t-mask", { abilities: ["t-plain"], tera: { type: "Water", ability: "t-aspect" } });
  species("t-star", { abilities: ["t-plain"], tera: { type: "Stellar", form: "final" } });
  species("t-star-final", { abilities: ["t-zero"], tera: { type: "Stellar", unlimitedStellar: true }, baseStats: { ...base, hp: base.hp * 2 } });
  data.items.set("t-stone", { id: "t-stone", name: "Stone", category: "held", description: "", megaStone: { baseForm: "t-kin", megaForm: "t-kin-mega" } } as never);
  data.items.set("t-blade", { id: "t-blade", name: "Blade", category: "held", description: "", held: { species: ["t-kin"], entryForm: { form: "big", moveSwap: { "t-hit": "t-club" }, message: "{name} drew its blade!" } } } as never);
  move("t-wait", { category: "status", power: 0, target: "self" });
  move("t-hit", {});
  move("t-double", { multiHit: { hits: 2 } as never });
  move("t-club", { typeByForm: { "t-mask": "Water" } });
  move("t-storm", { category: "special", teraBlast: true, teraForms: ["t-star-final"], teraStellarPlain: true, teraTarget: "allAdjacentFoes" });
  return data;
}
type Data = Awaited<ReturnType<typeof load>>;
const mv = (i = 0, o = {}) => ({ kind: "move" as const, slot: 0, moveIndex: i, ...o });
const sw = (i: number) => ({ kind: "switch" as const, slot: 0, partyIndex: i });
const foe = (data: Data) => mon(data, "2", 50, { ability: "t-plain", moves: ["t-wait"] });
const bench = (data: Data) => mon(data, "3", 50, { ability: "t-plain", moves: ["t-wait"] });
/** Out and straight back in. */
const swap = (b: ReturnType<typeof battle>) => { b.runTurn([sw(1)], [mv()]); b.runTurn([sw(0)], [mv()]); };

describe("forms over a battle", () => {
  it("a one-way threshold form keeps the damage taken, survives switching out, and ends with the battle", async () => {
    const data = await load();
    const me = mon(data, "t-kin", 50, { ability: "t-grow", moves: ["t-wait", "t-hit"] });
    const b = battle(data, [me, bench(data)], [foe(data)]);
    const u = active(b, 0), small = u.maxHp;
    u.hp = Math.floor(small * 0.4);
    const lost = small - u.hp;
    b.runTurn([mv()], [mv()]);
    expect(u.formId).toBe("t-kin-big");
    expect(u.maxHp).toBeGreaterThan(small);
    expect(u.maxHp - u.hp).toBe(lost);
    u.hp = u.maxHp - 3;
    swap(b);
    expect(active(b, 0).formId).toBe("t-kin-big");
    expect(u.maxHp - u.hp).toBe(3);
    active(b, 1).hp = 1;
    b.runTurn([mv(1)], [mv()]);
    expect(b.ended).toBe(true);
    // back to itself, it can't have more than its own maximum
    expect(me.hp).toBe(small);
    expect(calcStats(data, me).hp).toBe(small);
  });

  it("an entry form still applies after Terastallizing and switching, move swap included, and its message shows once", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "t-kin", 50, { ability: "t-plain", item: "t-blade", moves: ["t-hit"] }), bench(data)], [foe(data)], { teraAllowed: [true, false] });
    const u = active(b, 0);
    expect([u.formId, u.ref.moves[0].id]).toEqual(["t-kin-big", "t-club"]);
    b.terastallize(u);
    swap(b);
    expect([u.formId, u.ref.moves[0].id]).toEqual(["t-kin-big", "t-club"]);
    expect(b.log.filter((l) => l.includes("drew its blade"))).toHaveLength(1);
  });

  it("species Tera rules: a fixed type and an ability that runs on Terastallizing and once on each later entry", async () => {
    const data = await load();
    const me = mon(data, "t-mask", 50, { ability: "t-plain", moves: ["t-club"] });
    me.teraType = "Grass";
    const b = battle(data, [me, bench(data)], [foe(data)], { teraAllowed: [true, false] });
    const u = active(b, 0);
    expect(u.teraType).toBe("Water");
    expect(b.resolveMoveType(u, data.moves.get("t-club")!).type).toBe("Water");
    b.terastallize(u);
    expect([u.terastallized, u.ability, u.boosts.spe]).toEqual(["Water", "t-aspect", 1]);
    b.runSwitchInAbility(u); // an ability restarting on the field gives nothing more
    expect(u.boosts.spe).toBe(1);
    swap(b);
    expect([u.ability, u.boosts.spe]).toEqual(["t-aspect", 1]);
  });

  it("species Tera rules: a Tera form is kept with its ability, runs onTerastallize, and gates a Tera move", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "t-star", 50, { ability: "t-plain", moves: ["t-storm"] }), bench(data)], [foe(data)], { teraAllowed: [true, false] });
    b.setWeather("rain", 5);
    const u = active(b, 0), storm = data.moves.get("t-storm")!, small = u.maxHp;
    expect(b.teraBlastActive(u, storm)).toBe(false);
    u.hp = small - 7;
    b.terastallize(u);
    expect([u.formId, u.ability, u.terastallized]).toEqual(["t-star-final", "t-zero", "Stellar"]);
    expect(u.maxHp - u.hp).toBe(7);
    expect(b.weather).toBeNull();
    expect(b.teraBlastActive(u, storm)).toBe(true);
    expect(b.teraBlastFor(u, storm)).toMatchObject({ target: "allAdjacentFoes", power: 40, onHitEffects: [] });
    expect(b.resolveMoveType(u, storm).type).toBe("Stellar");
    b.useMove(u, mv());
    expect(u.stellarBoosted.size).toBe(0); // unlimitedStellar
    swap(b);
    expect([u.formId, u.ability, u.terastallized]).toEqual(["t-star-final", "t-zero", "Stellar"]);
  });

  it("a mode-switching creature stays in its mode once Terastallized", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "t-kin", 50, { ability: "t-modes", moves: ["t-wait"] }), bench(data)], [foe(data)], { teraAllowed: [true, false] });
    const u = active(b, 0);
    b.runTurn([mv()], [mv()]);
    expect([u.altMode, u.formId]).toEqual([true, "t-kin-big"]);
    b.terastallize(u);
    swap(b);
    expect([u.altMode, u.formId]).toEqual([true, "t-kin-big"]);
  });

  it("mega evolving runs the new ability's entry effect; fainting undoes the form, a revived creature is itself again", async () => {
    const data = await load();
    const me = mon(data, "t-kin", 50, { ability: "t-plain", item: "t-stone", moves: ["t-wait"] });
    const b = battle(data, [me, bench(data)], [foe(data)]);
    const u = active(b, 0);
    b.runTurn([mv(0, { mega: true })], [mv()]);
    expect([u.formId, u.ability, active(b, 1).boosts.atk]).toEqual(["t-kin-mega", "t-arrive", -1]);
    swap(b);
    expect([u.formId, u.ability]).toEqual(["t-kin-mega", "t-arrive"]);
    b.applyDamage(u, 9999, { indirect: true });
    b.replace(0, 0, 1);
    expect([u.formId, u.ability, u.megaEvolved, u.fainted]).toEqual(["t-kin", "t-plain", false, true]);
  });

  it("firstTime entry stats come once per battle, plain ones on every entry", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { ability: "t-first", moves: ["t-wait"] }), bench(data)], [foe(data)]);
    const u = active(b, 0);
    expect([u.boosts.atk, u.boosts.def]).toEqual([1, 1]);
    swap(b);
    expect([u.boosts.atk, u.boosts.def]).toEqual([0, 1]);
  });

  it("resistAllAtFullHp covers every hit of the move that found it at full HP, and no later move", async () => {
    const data = await load();
    const b = battle(data, [mon(data, "1", 50, { ability: "t-plain", moves: ["t-double"] })], [mon(data, "t-kin", 90, { ability: "t-shell", moves: ["t-wait"] })]);
    const me = active(b, 0), t = active(b, 1), hits: number[] = [];
    const real = b.applyDamage.bind(b);
    b.applyDamage = (c, n, o) => { const before = c.hp, r = real(c, n, o); if (c === t) hits.push(before - c.hp); return r; };
    b.useMove(me, mv());
    b.useMove(me, mv());
    expect(hits[1]).toBe(hits[0]);
    expect(hits[2]).toBeGreaterThan(hits[0]);
    expect(hits[3]).toBe(hits[2]);
    expect(b.log.filter((l) => l.includes("shell gleamed"))).toHaveLength(1);
  });
});
