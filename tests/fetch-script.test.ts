import { describe, expect, it } from "vitest";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { FIXTURE_DIR } from "./helpers";

// A miniature offline copy of the API, shaped like its JSON responses, with invented content.
// This checks the script's parsing/merging logic end to end; it can't prove the live API still
// has these exact shapes, so a first real run should be watched.
const en = (name: string) => [{ language: { name: "en" }, name }];
const stats = (v: number) => ["hp", "attack", "defense", "special-attack", "special-defense", "speed"].map((s) => ({ base_stat: v, stat: { name: s } }));
const lvl = (move: string, level: number, vg: string) => ({ move: { name: move }, version_group_details: [{ level_learned_at: level, move_learn_method: { name: "level-up" }, version_group: { name: vg } }] });
const meta = (o: object = {}) => ({ ailment: { name: "none" }, ailment_chance: 0, category: { name: "damage" }, crit_rate: 0, drain: 0, flinch_chance: 0, healing: 0, min_hits: null, max_hits: null, stat_chance: 0, ...o });
const move = (name: string, o: object) => ({
  name, names: en(name.toUpperCase()), type: { name: "normal" }, damage_class: { name: "physical" }, power: 40, accuracy: 100, pp: 35, priority: 0,
  target: { name: "selected-pokemon" }, meta: meta(), stat_changes: [], effect_entries: [{ language: { name: "en" }, short_effect: "Test effect." }], effect_chance: null, ...o,
});

const API: Record<string, unknown> = {
  "pokemon/1": {
    id: 1, name: "testmon", base_experience: 64, types: [{ slot: 1, type: { name: "normal" } }], stats: stats(50),
    abilities: [{ slot: 1, is_hidden: false, ability: { name: "test-ability" } }, { slot: 3, is_hidden: true, ability: { name: "test-hidden" } }],
    moves: [lvl("test-tackle", 1, "sword-shield"), lvl("test-growl", 9, "ultra-sun-ultra-moon")],
  },
  "pokemon/2": {
    id: 2, name: "testevo", base_experience: 142, types: [{ slot: 1, type: { name: "normal" } }], stats: stats(80),
    abilities: [{ slot: 1, is_hidden: false, ability: { name: "test-ability" } }],
    moves: [lvl("test-flurry", 0, "scarlet-violet"), lvl("test-tackle", 1, "scarlet-violet"), lvl("test-growl", 7, "scarlet-violet")],
  },
  "pokemon-species/1": { id: 1, name: "testmon", names: en("Testmon"), gender_rate: 1, capture_rate: 45, evolution_chain: { url: "https://pokeapi.co/api/v2/evolution-chain/1/" } },
  "pokemon-species/2": { id: 2, name: "testevo", names: en("Testevo"), gender_rate: 8, capture_rate: 45, evolution_chain: { url: "https://pokeapi.co/api/v2/evolution-chain/1/" } },
  "evolution-chain/1": {
    chain: {
      species: { name: "testmon", url: "https://pokeapi.co/api/v2/pokemon-species/1/" },
      evolves_to: [{
        species: { name: "testevo", url: "https://pokeapi.co/api/v2/pokemon-species/2/" },
        evolution_details: [{ trigger: { name: "level-up" }, min_level: 16, gender: null, min_happiness: null, item: null, time_of_day: "" }],
        evolves_to: [],
      }],
    },
  },
  "move/test-tackle": move("test-tackle", {}),
  "move/test-growl": move("test-growl", {
    damage_class: { name: "status" }, power: null, target: { name: "all-opponents" },
    meta: meta({ category: { name: "net-good-stats" } }), stat_changes: [{ change: -1, stat: { name: "attack" } }],
  }),
  "move/test-flurry": move("test-flurry", { power: 15, meta: meta({ min_hits: 2, max_hits: 5 }) }),
  "ability/test-ability": { name: "test-ability", names: en("Test Ability"), effect_entries: [{ language: { name: "en" }, short_effect: "Does a test thing." }] },
  "type/1": { name: "normal", damage_relations: { double_damage_to: [], half_damage_to: [{ name: "rock" }], no_damage_to: [{ name: "ghost" }] } },
  "type/19": { name: "stellar", damage_relations: { double_damage_to: [], half_damage_to: [], no_damage_to: [] } },
  "nature/1": { name: "hardy", names: en("Hardy"), increased_stat: { name: "attack" }, decreased_stat: { name: "attack" } },
  "nature/2": { name: "testy", names: en("Testy"), increased_stat: { name: "speed" }, decreased_stat: { name: "special-attack" } },
};

describe("tools/fetch_1025_species.py (offline fixture API)", () => {
  it("writes canonical species/moves/abilities/typechart/natures, then the converter validates everything", () => {
    const root = mkdtempSync(join(tmpdir(), "fetch-"));
    const apiDir = join(root, "api");
    for (const [path, body] of Object.entries(API)) {
      const [dir, file] = path.split("/");
      mkdirSync(join(apiDir, dir), { recursive: true });
      writeFileSync(join(apiDir, dir, file), JSON.stringify(body));
    }
    const dataDir = join(root, "data");
    cpSync(FIXTURE_DIR, dataDir, { recursive: true });
    for (const f of ["ashveil_species.json", "ashveil_moves.json", "ashveil_abilities.json"]) cpSync(join(FIXTURE_DIR, "..", "ashveil", f), join(dataDir, f));

    const before = JSON.parse(readFileSync(join(dataDir, "typechart.json"), "utf8"));
    Object.assign(before, { shadow: { type: "Gloom", times: 2, resisted: 0.5, resistedBy: [] }, statusImmunities: { brn: ["Fire"] } });
    before.chart.Normal.Gloom = 2;
    writeFileSync(join(dataDir, "typechart.json"), JSON.stringify(before));

    const out = execFileSync("python3", [
      "tools/fetch_1025_species.py", "--base-url", pathToFileURL(apiDir).href, "--data", dataDir,
      "--limit", "3", "--no-cache", "--no-backup", "--workers", "2",
    ], { encoding: "utf8" });
    expect(out).toMatch(/Validator: 0 errors/);

    const read = (f: string) => JSON.parse(readFileSync(join(dataDir, f), "utf8"));
    const species = read("species.json");
    const s1 = species.find((s: any) => s.id === "1");
    const s2 = species.find((s: any) => s.id === "2");
    expect(s1).toMatchObject({ name: "Testmon", types: ["Normal"], abilities: ["test-ability"], hiddenAbility: "test-hidden", genderRatio: 7 / 8, catchRate: 45 });
    // one version group per species: testmon has no SV data, so sword-shield only (not the USUM move)
    expect(s1.learnset).toEqual([{ level: 1, move: "test-tackle" }]);
    expect(s2.learnset[0]).toEqual({ level: 0, move: "test-flurry" }); // evolution move kept as level 0
    expect(s2.genderRatio).toBe(0);
    expect(s1.evolutions).toEqual([{ to: "2", method: "level", level: 16 }]);
    // Ashveil forms merged in alongside
    expect(species.some((s: any) => s.id === "563-enraged-mega")).toBe(true);

    const moves = read("moves.json");
    expect(moves.find((m: any) => m.id === "test-growl")).toMatchObject({ category: "status", target: "allAdjacentFoes", onHitEffects: [{ type: "stat", target: "target", stats: { atk: -1 } }] });
    expect(moves.find((m: any) => m.id === "test-flurry").multiHit).toEqual({ min: 2, max: 5 });

    const abilities = read("abilities.json");
    expect(abilities.find((a: any) => a.id === "test-ability")).toMatchObject({ name: "Test Ability", stub: true, hooks: {} });
    expect(abilities.find((a: any) => a.id === "test-hidden")?.stub).toBe(true); // 404 -> converter stub

    const tc = read("typechart.json");
    expect(tc.types).toContain("Normal");
    expect(tc.types).not.toContain("Stellar");
    // the official part is written anew; what the project added to the file stays
    expect(tc.chart.Normal).toEqual({ Rock: 0.5, Ghost: 0, Stone: 0.5, Gloom: 2 });
    expect(tc.shadow.type).toBe("Gloom");
    expect(tc.statusImmunities).toEqual({ brn: ["Fire"] });
    const natures = read("natures.json");
    expect(natures.find((n: any) => n.id === "hardy")).toMatchObject({ plus: null, minus: null });
    expect(natures.find((n: any) => n.id === "testy")).toMatchObject({ plus: "spe", minus: "spa" });

    const report = read("fetch-report.json");
    expect(report.versionGroupBySpecies).toEqual({ "1": "sword-shield", "2": "scarlet-violet" });
    expect(report.warnings.join(" ")).toMatch(/404/); // dex id 3 missing from the fixture API
  }, 60_000);

  it("--mirror --extras-only adds named forms (with Mega stones) and extra moves through the static mirror layout", () => {
    const root = mkdtempSync(join(tmpdir(), "fetch-mirror-"));
    const mirror = join(root, "api");
    const put = (path: string, body: unknown) => {
      mkdirSync(join(mirror, path), { recursive: true });
      writeFileSync(join(mirror, path, "index.json"), JSON.stringify(body));
    };
    // the mirror only serves numeric paths, plus one name index per resource
    put("pokemon", { results: [{ name: "testmon-mega", url: "/api/v2/pokemon/10001/" }] });
    put("pokemon/10001", {
      id: 10001, name: "testmon-mega", base_experience: 100, types: [{ slot: 1, type: { name: "normal" } }], stats: stats(99),
      abilities: [{ slot: 1, is_hidden: false, ability: { name: "test-ability" } }], moves: [], species: { url: "/api/v2/pokemon-species/1/" },
    });
    put("pokemon-species/1", { id: 1, name: "testmon", names: en("Testmon"), gender_rate: 4, capture_rate: 45 });
    put("item", { results: [{ name: "testmonite", url: "/api/v2/item/900/" }] });
    put("item/900", { name: "testmonite", names: en("Testmonite") });
    put("move", { results: [{ name: "test-extra", url: "/api/v2/move/77/" }] });
    put("move/77", move("test-extra", {}));
    put("ability", { results: [] });

    const dataDir = join(root, "data");
    cpSync(FIXTURE_DIR, dataDir, { recursive: true });
    for (const f of ["ashveil_species.json", "ashveil_moves.json", "ashveil_abilities.json"]) cpSync(join(FIXTURE_DIR, "..", "ashveil", f), join(dataDir, f));
    const speciesBefore = JSON.parse(readFileSync(join(dataDir, "species.json"), "utf8")).length;

    const out = execFileSync("python3", [
      "tools/fetch_1025_species.py", "--mirror", "--base-url", pathToFileURL(mirror).href, "--data", dataDir,
      "--extras-only", "--forms", "testmon-mega=testmonite,no-such-form", "--moves", "test-extra",
      "--no-cache", "--no-backup", "--workers", "2",
    ], { encoding: "utf8" });
    expect(out).toMatch(/Validator: 0 errors/);
    expect(out).toMatch(/form no-such-form: not found/);

    const read = (f: string) => JSON.parse(readFileSync(join(dataDir, f), "utf8"));
    const species = read("species.json");
    const form = species.find((s: any) => s.id === "1-mega");
    expect(form).toMatchObject({ name: "Testmon (Mega)", baseSpecies: "1", requiredItem: "testmonite", baseStats: { hp: 99 } });
    expect(species.find((s: any) => s.id === "1").altForms).toContain("1-mega");
    expect(species.length).toBeGreaterThan(speciesBefore); // nothing else was replaced or dropped
    expect(read("items.json").find((i: any) => i.id === "testmonite")).toEqual({
      id: "testmonite", name: "Testmonite", category: "megaStone", megaStone: { baseForm: "1", megaForm: "1-mega" },
    });
    expect(read("moves.json").some((m: any) => m.id === "test-extra")).toBe(true);
  }, 60_000);
});
