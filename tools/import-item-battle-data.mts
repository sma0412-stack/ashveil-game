/**
 * Copies Fling and Natural Gift data from Pokemon Showdown's item data into data/items.json.
 *
 *   npm pack pokemon-showdown && tar xzf pokemon-showdown-*.tgz
 *   npx tsx tools/import-item-battle-data.mts package/dist/data/items.js
 *
 * The Showdown file is read as text and never executed. Items are matched by id with hyphens removed
 * ("oran-berry" -> "oranberry"). What it sets on each matching item:
 *   - fling: { power, status?, volatile? } from Showdown's `fling`; a berry without one gets power 10,
 *     as Showdown gives every berry.
 *   - naturalGift: { power, type } from Showdown's `naturalGift`.
 * Items Showdown gives neither keep what they had.
 */
import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2];
if (!src) { console.error("usage: import-item-battle-data.mts <showdown dist/data/items.js>"); process.exit(1); }
const text = readFileSync(src, "utf8");

interface Info { fling?: { power: number; status?: string; volatile?: string }; naturalGift?: { power: number; type: string } }
const info = new Map<string, Info>();
const entry = /^ {2}(\w+): \{\n([\s\S]*?)^ {2}\},?$/gm;
for (const m of text.matchAll(entry)) {
  const body = m[2];
  const out: Info = {};
  const fl = body.match(/^ {4}fling: \{([\s\S]*?)^ {4}\}/m)?.[1];
  if (fl) {
    const power = Number(fl.match(/basePower: (\d+)/)?.[1] ?? 0);
    const status = fl.match(/status: "(\w+)"/)?.[1];
    const volatile = fl.match(/volatileStatus: "(\w+)"/)?.[1];
    out.fling = { power, ...(status ? { status } : {}), ...(volatile ? { volatile } : {}) };
  } else if (/^ {4}isBerry: true,/m.test(body)) out.fling = { power: 10 };
  const ng = body.match(/^ {4}naturalGift: \{([\s\S]*?)^ {4}\}/m)?.[1];
  if (ng) out.naturalGift = { power: Number(ng.match(/basePower: (\d+)/)?.[1] ?? 0), type: ng.match(/type: "(\w+)"/)?.[1] ?? "Normal" };
  info.set(m[1], out);
}
if (info.size < 300) { console.error(`Only parsed ${info.size} items; is this the right file?`); process.exit(1); }

const path = "data/items.json";
const items: Record<string, unknown>[] = JSON.parse(readFileSync(path, "utf8"));
let fling = 0, gift = 0;
for (const it of items) {
  const i = info.get(String(it.id).replace(/-/g, ""));
  if (!i) continue;
  if (i.fling) { it.fling = i.fling; fling++; }
  if (i.naturalGift) { it.naturalGift = i.naturalGift; gift++; }
}
writeFileSync(path, JSON.stringify(items, null, 2) + "\n");
console.log(`Fling data on ${fling} items, Natural Gift data on ${gift}, of ${items.length}.`);
