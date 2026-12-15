/**
 * Copies move flags and a few status details from Pokemon Showdown's move data into data/moves.json.
 *
 *   npm pack pokemon-showdown && tar xzf pokemon-showdown-*.tgz
 *   npx tsx tools/import-move-flags.mts package/dist/data/moves.js
 *
 * The Showdown file is read as text and never executed. Moves are matched by id with
 * hyphens removed ("thunder-wave" -> "thunderwave"). What it sets:
 *   - flags: Showdown's flag names (contact, sound, punch, bite, powder, defrost, ...), merged with
 *     any flags already present, so project-only flags such as "snipe" survive.
 *   - "checkImmunity" for status moves that respect type immunity (Showdown's ignoreImmunity: false).
 *   - "tox" in place of "psn" where Showdown's move inflicts bad poison (primary or secondary).
 */
import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2];
if (!src) { console.error("usage: import-move-flags.mts <showdown dist/data/moves.js>"); process.exit(1); }
const text = readFileSync(src, "utf8");

interface Info { flags: string[]; checkImmunity: boolean; tox: boolean }
const info = new Map<string, Info>();
const entry = /^ {2}(\w+): \{\n([\s\S]*?)^ {2}\},?$/gm;
for (const m of text.matchAll(entry)) {
  const body = m[2];
  const flagsLine = body.match(/^ {4}flags: \{([^}]*)\}/m)?.[1] ?? "";
  const flags = [...flagsLine.matchAll(/(\w+): 1/g)].map((f) => f[1]);
  info.set(m[1], {
    flags,
    checkImmunity: /^ {4}ignoreImmunity: false,/m.test(body),
    tox: /status: "tox"/.test(body),
  });
}
if (info.size < 500) { console.error(`Only parsed ${info.size} moves; is this the right file?`); process.exit(1); }

const path = "data/moves.json";
const raw = JSON.parse(readFileSync(path, "utf8"));
const moves: any[] = Array.isArray(raw) ? raw : raw.moves ?? Object.values(raw);
let matched = 0;
const missing: string[] = [];
for (const mv of moves) {
  const i = info.get(String(mv.id).replace(/[^a-z0-9]/g, ""));
  if (!i) { missing.push(mv.id); continue; }
  matched++;
  const flags = new Set<string>([...(mv.flags ?? []), ...i.flags]);
  if (i.checkImmunity && mv.category === "status") flags.add("checkImmunity");
  mv.flags = [...flags].sort();
  if (i.tox) for (const e of mv.onHitEffects ?? []) if (e.type === "status" && e.status === "psn") e.status = "tox";
}
writeFileSync(path, JSON.stringify(raw, null, 2) + "\n");
console.log(`Updated ${matched} of ${moves.length} moves.${missing.length ? ` Not in Showdown data: ${missing.join(", ")}` : ""}`);
