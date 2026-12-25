import { defineConfig, type Plugin } from "vite";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_FILES, OPTIONAL_DATA_FILES } from "./src/core/data";

// ./data and ./assets are fetched at runtime (never bundled). In dev Vite serves them from the project
// root; for a production build the files the game reads are copied next to index.html, the JSON without
// its line breaks. (The rest of data/ is input for the tools.)
const copyRuntimeContent = (): Plugin => {
  let out = "dist";
  return {
    name: "copy-runtime-content",
    apply: "build",
    configResolved(c) { out = c.build.outDir; },
    closeBundle() {
      mkdirSync(join(out, "data"), { recursive: true });
      for (const n of [...DATA_FILES, ...OPTIONAL_DATA_FILES, "sprite_variants"]) {
        const f = join("data", `${n}.json`);
        if (existsSync(f)) writeFileSync(join(out, f), JSON.stringify(JSON.parse(readFileSync(f, "utf8"))));
      }
      if (existsSync("assets")) cpSync("assets", join(out, "assets"), { recursive: true });
    },
  };
};

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [copyRuntimeContent()],
  test: { include: ["tests/**/*.test.ts"] },
} as any);
