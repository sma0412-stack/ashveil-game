import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, cpSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { Resolver, convertTeam, mergeTrainers, parsePaste, type NameIndex } from "../tools/pokepaste-lib";
import { GameData } from "../src/core/data";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { FIXTURE_DIR, fixtureData } from "./helpers";

const readFix = (f: string) => JSON.parse(readFileSync(join(FIXTURE_DIR, f), "utf8"));

// The paste uses only mock names from the fixture data.
const PASTE = `=== [doubles] Test Twins ===

Splashy (Rillfin) (F) @ Rillfin Stone
Ability: Rain Call
Level: 30
Tera Type: Water
EVs: 252 HP / 4 Def / 252 SpA
Modest Nature
IVs: 0 Atk
- Tide Jet
- Cloudburst
- Quick Jab

Galewing @ Bright Charm
Ability: Dual Stance
Level: 31
Jolly Nature
- Twin Fang
- Iron Guard
- Gale Rush
`;

describe("paste importer", async () => {
  const data = await fixtureData();
  const index: NameIndex = {
    species: readFix("species.json"), moves: readFix("moves.json"), abilities: readFix("abilities.json"),
    items: readFix("items.json"), natures: readFix("natures.json"),
  };

  it("parses headers, nicknames, gender, items, spreads, natures and moves", () => {
    const [team] = parsePaste(PASTE);
    expect(team.format).toBe("doubles");
    expect(team.name).toBe("Test Twins");
    expect(team.sets).toHaveLength(2);
    const a = team.sets[0];
    expect(a).toMatchObject({ nickname: "Splashy", species: "Rillfin", gender: "F", item: "Rillfin Stone", ability: "Rain Call", level: 30, nature: "Modest" });
    expect(a.evs).toEqual({ hp: 252, def: 4, spa: 252 });
    expect(a.ivs).toEqual({ atk: 0 });
    expect(a.moves).toEqual(["Tide Jet", "Cloudburst", "Quick Jab"]);
    expect(team.sets[1]).toMatchObject({ species: "Galewing", item: "Bright Charm" });
  });

  it("converts to trainers.json entries that pass data validation", () => {
    const r = new Resolver(readFix("id-map.json"), index);
    const t = convertTeam(parsePaste(PASTE)[0], r, { id: "test-twins", name: "Test Twins", aiTier: 2, bossShields: 1 });
    expect(r.errors).toEqual([]);
    expect(t.format).toBe("doubles");
    expect(t.party[0]).toMatchObject({ speciesId: "2", ability: "rain-call", item: "rillfin-stone", nature: "modest", moves: ["2", "14", "7"] });
    expect(t.bossShields?.bars).toBe(1);
    // Validate in a GameData built from fixtures plus the new trainer
    const raw: any = Object.fromEntries(["species", "moves", "abilities", "items", "fields", "progression", "world", "typechart", "natures"].map((n) => [n, readFix(`${n}.json`)]));
    raw.trainers = mergeTrainers(readFix("trainers.json"), [t]);
    const gd = new GameData(raw);
    expect(gd.validate()).toEqual([]);
    expect(gd.trainers.get("test-twins")).toBeTruthy();
  });

  it("reports unmapped names instead of guessing", () => {
    const r = new Resolver(readFix("id-map.json"), index);
    convertTeam(parsePaste("Mysterymon @ Nothing\nAbility: Who\n- Unknown Move\n")[0], r, { id: "x", name: "x" });
    expect(r.errors.length).toBe(4);
  });

  it("merge replaces by id and appends new trainers", () => {
    const existing = readFix("trainers.json");
    const replaced = mergeTrainers(existing, [{ ...existing[0], name: "Changed" }]);
    expect(replaced).toHaveLength(existing.length);
    expect(replaced[0].name).toBe("Changed");
  });

  it("CLI writes into a trainers.json copy", () => {
    const dir = mkdtempSync(join(tmpdir(), "paste-"));
    cpSync(FIXTURE_DIR, dir, { recursive: true });
    const pasteFile = join(dir, "team.txt");
    writeFileSync(pasteFile, PASTE);
    const out = execFileSync("npx", ["tsx", "tools/import-pokepaste.ts", pasteFile, "--data", dir, "--id", "cli-twins", "--name", "CLI Twins", "--ai", "2"], { encoding: "utf8" });
    expect(out).toMatch(/cli-twins/);
    const trainers = JSON.parse(readFileSync(join(dir, "trainers.json"), "utf8"));
    expect(trainers.find((t: any) => t.id === "cli-twins").party).toHaveLength(2);
    void data;
  }, 30_000);
});

describe("data integrity", () => {
  it("fixture data cross-references cleanly", async () => {
    expect((await fixtureData()).validate()).toEqual([]);
  });
  it("./data (the live game data) cross-references cleanly", async () => {
    const dir = join(__dirname, "..", "data");
    if (!existsSync(join(dir, "species.json"))) return;
    expect((await loadGameDataFromDir(dir)).validate()).toEqual([]);
  });
  it("no damaging move in ./data raises the target's stats or gives a damaging move zero accuracy", () => {
    // An import once put every damaging move's stat change on the target, so self-boosts helped the foe.
    // Self-drops (lowering the user's own stats) can't be told apart from target drops by shape alone:
    // tools/check-moves-vs-showdown.cjs compares those against a reference.
    const f = join(__dirname, "..", "data", "moves.json");
    if (!existsSync(f)) return;
    const bad: string[] = [];
    for (const m of JSON.parse(readFileSync(f, "utf8")) as { id: string; category: string; accuracy: number | null; onHitEffects: { type: string; target?: string; stats?: Record<string, number> }[] }[]) {
      if (m.category === "status") continue;
      if (m.accuracy === 0) bad.push(`${m.id}: accuracy 0`);
      for (const e of m.onHitEffects) if (e.type === "stat" && e.target === "target" && Object.values(e.stats ?? {}).some((v) => v > 0)) bad.push(`${m.id}: raises the target's stats`);
    }
    expect(bad).toEqual([]);
  });
  it("message placeholders in ./data are written {name}, never with spaces inside the braces", () => {
    const dir = join(__dirname, "..", "data");
    const bad: string[] = [];
    for (const f of ["moves.json", "abilities.json", "fields.json", "items.json", "move_effects.json", "ability_hooks.json", "standard_fields.json"]) {
      if (!existsSync(join(dir, f))) continue;
      const walk = (v: unknown, path: string): void => {
        if (typeof v === "string") { if (/\{\s+\w+\s*\}|\{\w+\s+\}/.test(v)) bad.push(`${f} ${path}: ${v}`); }
        else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`);
      };
      walk(JSON.parse(readFileSync(join(dir, f), "utf8")), "");
    }
    expect(bad).toEqual([]);
  });
});
