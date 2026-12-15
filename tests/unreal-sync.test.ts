import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The Unreal project builds its own copy of the C++ core and the game data. If this fails, run
// `npm run unreal:sync` after changing cpp/ or data/.
describe("unreal project copies", () => {
  it("match cpp/ and data/", () => {
    const run = () => execFileSync(process.execPath, [join(__dirname, "..", "tools", "sync-unreal.mjs"), "--check"], { stdio: "pipe" });
    expect(run).not.toThrow();
  });
});
