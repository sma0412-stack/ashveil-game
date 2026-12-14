import { defineConfig, type Plugin } from "vite";
import { cpSync, existsSync } from "node:fs";

// ./data and ./assets are fetched at runtime (never bundled). In dev Vite serves them from the
// project root; for a production build they are copied next to index.html.
const copyRuntimeContent = (): Plugin => ({
  name: "copy-runtime-content",
  apply: "build",
  closeBundle() {
    for (const dir of ["data", "assets"]) if (existsSync(dir)) cpSync(dir, `dist/${dir}`, { recursive: true });
  },
});

export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [copyRuntimeContent()],
  test: { include: ["tests/**/*.test.ts"] },
} as any);
