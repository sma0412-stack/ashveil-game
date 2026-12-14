// Node-only JSON reader (tests, tools). Not imported by browser code.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { JsonReader } from "./data";
import { loadGameData } from "./data";

export const fsReader = (dir: string): JsonReader => async (name) =>
  JSON.parse(await readFile(join(dir, `${name}.json`), "utf8"));

export const loadGameDataFromDir = (dir: string) => loadGameData(fsReader(dir));
