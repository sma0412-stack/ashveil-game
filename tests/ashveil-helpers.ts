import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_FILES, GameData } from "../src/core/data";
import { mergeAshveil, type AshveilInput, type Bundle } from "../tools/ashveil-lib";
import { FIXTURE_DIR } from "./helpers";

export const ASHVEIL_DIR = join(FIXTURE_DIR, "..", "ashveil");
const readJ = (dir: string, f: string) => JSON.parse(readFileSync(join(dir, f), "utf8"));

export const fixtureBundle = (): Bundle => ({
  species: readJ(FIXTURE_DIR, "species.json"), moves: readJ(FIXTURE_DIR, "moves.json"), abilities: readJ(FIXTURE_DIR, "abilities.json"),
  items: readJ(FIXTURE_DIR, "items.json"), fields: readJ(FIXTURE_DIR, "fields.json"), typechart: readJ(FIXTURE_DIR, "typechart.json"),
});
export const ashveilInput = (): AshveilInput => ({
  species: readJ(ASHVEIL_DIR, "ashveil_species.json"), moves: readJ(ASHVEIL_DIR, "ashveil_moves.json"), abilities: readJ(ASHVEIL_DIR, "ashveil_abilities.json"),
});

/** Mock fixture data with the frozen Ashveil authoring files converted in. */
export function convertedData() {
  const { bundle, report } = mergeAshveil(fixtureBundle(), ashveilInput());
  const raw: Record<string, unknown> = {};
  for (const n of DATA_FILES) raw[n] = n in bundle ? JSON.parse(JSON.stringify((bundle as any)[n])) : readJ(FIXTURE_DIR, `${n}.json`);
  return { data: new GameData(raw as any), bundle, report };
}
