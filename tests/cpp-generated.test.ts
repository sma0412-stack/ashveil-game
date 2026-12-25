import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The C++ battle engine is written by a tool from src/battle. If this fails, run `npm run cpp:generate`, then
// `npm run unreal:sync`.
describe("generated C++ battle engine", () => {
  it("matches src/battle", () => {
    const run = () => execFileSync(process.execPath, [join(__dirname, "..", "tools", "generate-cpp.mjs"), "--check"], { stdio: "pipe" });
    expect(run).not.toThrow();
  });
});
