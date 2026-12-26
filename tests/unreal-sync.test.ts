import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The Unreal project builds its own copy of the C++ core and the game data. If this fails, run
// `npm run unreal:sync` after changing cpp/ or data/.
describe("unreal project copies", () => {
  it("match cpp/ and data/", () => {
    const run = () => execFileSync(process.execPath, [join(__dirname, "..", "tools", "sync-unreal.mjs"), "--check"], { stdio: "pipe" });
    expect(run).not.toThrow();
  });
  // skipped where there is no C++ compiler
  it.skipIf(spawnSync(process.env.CXX || "c++", ["--version"]).status !== 0)("the hand-written code fits the core", () => {
    const r = spawnSync(process.execPath, [join(__dirname, "..", "tools", "check-unreal.mjs")], { encoding: "utf8" });
    expect(r.stderr + r.stdout).toBe("Checked 2 files.\n");
  }, 60000);
});
