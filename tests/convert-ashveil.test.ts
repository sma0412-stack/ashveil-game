import { describe, expect, it } from "vitest";
import { convertAbility, convertSpecies, mergeAshveil } from "../tools/ashveil-lib";
import { ashveilInput, convertedData, fixtureBundle } from "./ashveil-helpers";

describe("convert-ashveil: canonical output", () => {
  const { data, bundle, report } = convertedData();
  const sp = (id: string) => data.getSpecies(id);

  it("produces data the startup validator accepts with zero errors", () => {
    expect(report.errors).toEqual([]);
    expect(data.validate()).toEqual([]);
  });

  it("flattens inline altForms into separate species entries linked to their base", () => {
    for (const key of ["unleashed", "mega"]) {
      const f = sp(`563-enraged-${key}`);
      expect(f.baseSpecies).toBe("563-enraged");
      expect(sp("563-enraged").altForms).toContain(f.id);
      expect(f.genderLock).toBe("M");
    }
    expect(sp("563-enraged-mega").abilities).toEqual(["no-guard"]);
    expect(sp("563-enraged-unleashed").abilities).toEqual(sp("563-enraged").abilities);
    expect(sp("94-ashveil-mega").requiredItem).toBeTruthy();
  });

  it("creates mega stone items from requiredItem", () => {
    expect(data.getItem(sp("563-enraged-mega").requiredItem!).megaStone).toEqual({ baseForm: "563-enraged", megaForm: "563-enraged-mega" });
    expect(data.getItem(sp("94-ashveil-mega").requiredItem!).megaStone).toEqual({ baseForm: "94-ashveil", megaForm: "94-ashveil-mega" });
  });

  it("skips the mega link when the base dex entry isn't loaded yet, with a warning", () => {
    expect(sp("474-mega").baseSpecies).toBeUndefined();
    expect(data.items.has(sp("474-mega").requiredItem!)).toBe(false);
    expect(report.warnings.some((w) => w.includes("474-mega"))).toBe(true);
  });

  it("normalises evolution keys", () => {
    expect(sp("562-ashveil").evolutions).toEqual([
      { to: "563-enraged", method: "level_gender", level: 34, gender: "M" },
      { to: "563-sorrowful", method: "level_gender", level: 34, gender: "F" },
    ]);
    expect(sp("406-ashveil").evolutions).toEqual([{ to: "315-ashveil", method: "happiness", happiness: 220 }]);
    expect(sp("315-ashveil").evolutions).toEqual([{ to: "407-ashveil", method: "item", item: "shiny-stone", onEvolveMove: "voltaic-snipe" }]);
    expect(sp("81-ashveil").evolutions).toEqual([{ to: "82-ashveil", method: "level", level: 30 }]);
  });

  it("derives genderRatio from genderLock and defaults it to 0.5", () => {
    expect(sp("563-enraged").genderRatio).toBe(1);
    expect(sp("563-sorrowful").genderRatio).toBe(0);
    expect(sp("81-ashveil").genderRatio).toBe(0.5);
    expect(sp("81-ashveil").hiddenAbility).toBe("conductor");
  });

  it("maps ability hooks to canonical names and converts percentages to fractions", () => {
    const h = (id: string) => data.getAbility(id).hooks;
    expect(h("conductor").onTryHit).toEqual({ absorbType: "Electric", healPercent: 0.25, reflectPercent: 0.5 });
    expect(h("amassing").onTryHit).toEqual({ absorbType: "Grass", stats: { atk: 1 } });
    expect(h("amassing").onHpThreshold).toEqual({ threshold: 0.5, aboveForm: "base", belowForm: "amassed" });
    expect(h("turbine").onImmunity).toEqual({ flags: ["wind"], stats: { spa: 1 } });
    expect(h("turbine").onAllyTailwind).toEqual({ stats: { spa: 1 } });
    expect(h("current-flux").onModifyDamage).toEqual({ doublesSplash: { powerMultiplier: 0.5 }, singlesStabMultiplier: 1.75 });
    expect(h("gravitic-pull").onSwitchIn).toEqual({ setPseudo: "gravity", turns: 5, allowRefresh: false });
    expect(h("stance-change-ashveil").onBeforeMove).toEqual({ stance: { offensiveForm: "unleashed", defensiveForm: "coffin" } });
    expect(h("splintered-shards").onDamagingHit).toEqual({ contactStacks: { max: 3, recoilSteps: [0.125, 0.1667, 0.25] } });
    expect(h("neutralise").onModifyMoveType).toEqual({ toType: "Normal", powerMultiplier: 1.2, ignoreTypeChart: true });
  });

  it("maps moves: lowercase category, flag arrays, multi-hit decay, hazards, conditional volatiles", () => {
    const m = (id: string) => data.getMove(id);
    expect(m("torque-screw")).toMatchObject({ category: "physical", flags: ["contact"], critRate: 2 });
    expect(m("torque-screw").multiHit).toEqual({ min: 3, max: 10, perHitAccuracy: true, accuracyDecaySteps: [10, 25, 40, 60, 100], accuracyDecayStartHit: 4 });
    expect(m("voltaic-snipe")).toMatchObject({ target: "any", flags: ["pulse", "snipe"] });
    expect(m("porcelain-debris").onHitEffects).toEqual([{ type: "setHazard", hazard: "spikes", layers: 1 }]);
    expect(m("enraged-cannon").onHitEffects).toEqual([{ type: "volatile", volatile: "taunt", turns: 3 }]);
    expect(m("sorrowful-cannon").onHitEffects).toEqual([
      { type: "volatile", volatile: "infatuation", condition: "oppositeGender" },
      { type: "volatile", volatile: "torment", condition: "targetFemale" },
    ]);
  });

  it("stubs every referenced but undefined ability, move, item, type, hazard, field and form", () => {
    const kinds = new Set(report.stubs.map((s) => s.kind));
    for (const k of ["ability", "move", "item", "type", "hazard", "pseudo", "species-form"]) expect(kinds.has(k)).toBe(true);
    for (const s of report.stubs.filter((x) => x.kind === "ability")) expect(data.getAbility(s.id)).toMatchObject({ stub: true, hooks: {} });
    for (const s of report.stubs.filter((x) => x.kind === "move")) expect(data.getMove(s.id).stub).toBe(true);
    const evoItems = data.getSpecies("82-ashveil").evolutions.map((e) => e.item!);
    for (const i of evoItems) expect(data.getItem(i)).toMatchObject({ category: "evolution", stub: true });
    expect(data.pseudo.get("gravity")).toMatchObject({ groundsAll: true, stub: true });
    expect(data.hazards.get("spikes")).toMatchObject({ kind: "layered", maxLayers: 3, stub: true });
    // forms an ability needs but the authoring file never defined
    expect(sp("525-ashveil-2-schooled").stub).toBe(true);
    expect(sp("526-ashveil-2-amassed").baseSpecies).toBe("526-ashveil-2");
  });

  it("is idempotent: converting already-converted data changes nothing", () => {
    const again = mergeAshveil(bundle, ashveilInput());
    expect(again.bundle).toEqual(bundle);
    expect(again.report.stubs).toEqual([]);
  });

  it("does not overwrite a real definition with a stub", () => {
    const b = fixtureBundle();
    b.abilities.push({ id: "sniper", name: "Real", hooks: {} });
    const { bundle: out } = mergeAshveil(b, ashveilInput());
    expect(out.abilities.find((a) => a.id === "sniper")).toEqual({ id: "sniper", name: "Real", hooks: {} });
  });
});

describe("convert-ashveil: errors are reported, not guessed", () => {
  it("unknown hooks and unsupported evolution methods are errors", () => {
    const r = { errors: [] as string[], warnings: [], stubs: [], converted: { species: 0, forms: 0, moves: 0, abilities: 0, megaItems: 0 } };
    convertAbility("x", { hooks: { onSomethingNew: {} } }, fixtureBundle().fields, r);
    convertSpecies({ id: "y", name: "Y", types: ["Normal"], baseStats: {}, evolutions: [{ target: "z", method: "moon-phase" }] }, r);
    expect(r.errors).toHaveLength(2);
  });
});
