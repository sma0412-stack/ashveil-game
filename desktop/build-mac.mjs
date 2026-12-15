// Builds Ashveil.app for Apple Silicon Macs into desktop/out/. Run from the repo root:
//   npm run build && (cd desktop && npm install && npm run package:mac)
// On a Mac the result is ad-hoc signed by packager's default behaviour only if you sign it; see
// docs/MAC_APP.md for the one Terminal command that makes macOS accept an unsigned build.
import { packager } from "@electron/packager";
import { cpSync, rmSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, "..", "dist");
if (!existsSync(join(dist, "index.html"))) { console.error("Run `npm run build` in the repo root first."); process.exit(1); }
const stage = join(here, "stage");
rmSync(stage, { recursive: true, force: true });
mkdirSync(stage);
for (const f of ["main.cjs", "package.json"]) cpSync(join(here, f), join(stage, f));
cpSync(dist, join(stage, "game"), { recursive: true });

const out = await packager({
  dir: stage, out: join(here, "out"), overwrite: true,
  name: "Ashveil", executableName: "Ashveil", appBundleId: "dev.ashveil.prototype",
  platform: "darwin", arch: "arm64", asar: true, prune: false,
  appCategoryType: "public.app-category.role-playing-games",
  osxSign: false,
});
console.log("Built:", out.join(", "));
