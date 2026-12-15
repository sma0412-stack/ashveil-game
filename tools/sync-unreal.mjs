/**
 * Copies the tested C++ core and the game data into the Unreal project:
 *   cpp/include/ashveil/*.h      -> unreal/Ashveil/Plugins/AshveilCore/Source/AshveilCore/Public/ashveil/
 *   cpp/third_party/nlohmann/*   -> .../Public/nlohmann/
 *   cpp/src/*.cpp                -> .../Private/
 *   data/<runtime files>.json    -> unreal/Ashveil/Content/GameData/
 *
 *   node tools/sync-unreal.mjs           copy
 *   node tools/sync-unreal.mjs --check   exit 1 if the Unreal copies are out of date (used by the tests)
 *
 * Edit the originals (cpp/, data/), never the copies: the next sync overwrites them.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync, unlinkSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const project = join(root, "unreal", "Ashveil");
const core = join(project, "Plugins", "AshveilCore", "Source", "AshveilCore");
// the files GameData reads (cpp/src/data.cpp); the ashveil_*.json authoring files are already merged into these
const DATA_FILES = ["abilities", "bosses", "fields", "items", "moves", "natures", "progression", "quests", "species", "trainers", "typechart", "world"];

const plan = [];
const addDir = (from, to, filter) => {
  for (const f of readdirSync(from)) if (filter(f)) plan.push([join(from, f), join(to, f)]);
};
addDir(join(root, "cpp", "include", "ashveil"), join(core, "Public", "ashveil"), (f) => f.endsWith(".h"));
addDir(join(root, "cpp", "third_party", "nlohmann"), join(core, "Public", "nlohmann"), (f) => f.endsWith(".hpp"));
addDir(join(root, "cpp", "src"), join(core, "Private"), (f) => f.endsWith(".cpp"));
for (const f of DATA_FILES) plan.push([join(root, "data", f + ".json"), join(project, "Content", "GameData", f + ".json")]);

const check = process.argv.includes("--check");
let stale = 0;
for (const [from, to] of plan) {
  const src = readFileSync(from);
  const same = existsSync(to) && Buffer.compare(readFileSync(to), src) === 0;
  if (same) continue;
  stale++;
  if (check) { console.error(`out of date: ${to.slice(root.length + 1)}`); continue; }
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, src);
}
// core .cpp files that were deleted from cpp/src
const wanted = new Set(plan.map(([, to]) => to));
const priv = join(core, "Private");
if (existsSync(priv)) for (const f of readdirSync(priv)) {
  const p = join(priv, f);
  if (f.endsWith(".cpp") && f !== "AshveilCoreModule.cpp" && !wanted.has(p)) {
    stale++;
    if (check) console.error(`no longer in cpp/src: ${p.slice(root.length + 1)}`); else unlinkSync(p);
  }
}
if (check) {
  if (stale) { console.error(`${stale} file(s) out of date. Run: node tools/sync-unreal.mjs`); process.exit(1); }
  console.log("Unreal copies are up to date.");
} else console.log(stale ? `Updated ${stale} file(s) in unreal/Ashveil.` : "Already up to date.");
