import { readdirSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";

// Sprite files are named after species/form ids; a typo silently falls back to a placeholder.
describe("sprite files", () => {
  it("every assets/sprites/*.png is named after a species or form id (optionally -female)", async () => {
    const data = await loadGameDataFromDir("data");
    const dir = "assets/sprites";
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".png")) : [];
    const bad = files.filter((f) => {
      const id = f.replace(/\.png$/, "").replace(/-female$/, "");
      return !data.species.has(id);
    });
    expect(bad).toEqual([]);
  });
});
