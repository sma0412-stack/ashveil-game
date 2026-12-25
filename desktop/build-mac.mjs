// Builds Ashveil.app for Apple Silicon Macs (or, with ASHVEIL_PLATFORM=win32, Ashveil.exe for
// Windows) into desktop/out/. Run from the repo root:
//   npm run build && (cd desktop && npm install && npm run package:mac)
// On a Mac the result is ad-hoc signed by packager's default behaviour only if you sign it; see
// docs/MAC_APP.md for the one Terminal command that makes macOS accept an unsigned build.
import { packager } from "@electron/packager";
import { cpSync, rmSync, existsSync, mkdirSync, readdirSync } from "node:fs";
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
  platform: process.env.ASHVEIL_PLATFORM ?? "darwin", arch: process.env.ASHVEIL_ARCH ?? "arm64", asar: true, prune: false,
  appCategoryType: "public.app-category.role-playing-games",
  osxSign: false,
});
// Electron's own menus and dialogs come in 50-odd languages, about 45 MB; the game is in English.
const contents = join(out[0], "Ashveil.app", "Contents");
const languages = [
  [join(out[0], "locales"), ".pak"], // Windows
  [join(contents, "Resources"), ".lproj"], // macOS
  [join(contents, "Frameworks/Electron Framework.framework/Versions/A/Resources"), ".lproj"],
];
for (const [dir, ext] of languages) if (existsSync(dir)) for (const f of readdirSync(dir)) {
  if (f.endsWith(ext) && !["en", "en-US"].includes(f.slice(0, -ext.length))) rmSync(join(dir, f), { recursive: true, force: true });
}
console.log("Built:", out.join(", "));

// Optional: ad-hoc sign and zip on a non-Mac machine with rcodesign (RCODESIGN=/path/to/rcodesign).
if (process.env.RCODESIGN && (process.env.ASHVEIL_PLATFORM ?? "darwin") === "darwin") {
  const { execFileSync } = await import("node:child_process");
  const appPath = join(out[0], "Ashveil.app");
  execFileSync(process.env.RCODESIGN, ["sign", appPath], { stdio: "ignore" });
  rmSync(join(here, "out", "Ashveil-mac-arm64.zip"), { force: true });
  execFileSync("zip", ["-qry", join(here, "out", "Ashveil-mac-arm64.zip"), "Ashveil.app"], { cwd: out[0] });
  console.log("Signed (ad-hoc) and zipped: desktop/out/Ashveil-mac-arm64.zip");
}

// Windows: ASHVEIL_PLATFORM=win32 ASHVEIL_ARCH=x64 node build-mac.mjs builds and zips the folder.
if (process.env.ASHVEIL_PLATFORM === "win32") {
  const { execFileSync } = await import("node:child_process");
  const name = `Ashveil-windows-${process.env.ASHVEIL_ARCH ?? "x64"}.zip`;
  rmSync(join(here, "out", name), { force: true });
  execFileSync("zip", ["-qry", join(here, "out", name), "."], { cwd: out[0] });
  console.log(`Zipped: desktop/out/${name}`);
}
