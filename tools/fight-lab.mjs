#!/usr/bin/env node
/**
 * How hard is a story fight for what the player can own when it comes? For each fight named (default: all in tools/fight-lab.json):
 *   careless    whatever was caught, with the moves it happens to have, nothing held, simple play
 *   reasonable  sensible moves and items at random, good play
 *   best        the best teams a search finds, both sides played by the expert AI (the foe by its own tier)
 * tools/fight-lab.json lists the fights in story order with what each stretch before them adds (species of a map, gifts, items, tablets).
 * An AI is no person: read the numbers as "is there a team that beats this, and how much does building one matter".
 *   node tools/fight-lab.mjs [fight ids...] [--search seconds] [--confirm seconds] [--procs 4] [--team: show the best team]
 */
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";

const args = process.argv.slice(2), opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? Number(args.splice(i, 2)[1]) : d; };
const search = opt("search", 22), confirm = opt("confirm", 26), procs = opt("procs", 4), show = args.includes("--team"), ids = args.filter((a) => !a.startsWith("--"));
const checkpoints = JSON.parse(readFileSync("tools/fight-lab.json", "utf8"));
const dir = mkdtempSync(join(tmpdir(), "fight-lab-")), file = join(dir, "worker.mjs");
await build({ entryPoints: ["tools/fight-lab-worker.mts"], bundle: true, platform: "node", format: "esm", external: ["node:*"], outfile: file, logLevel: "error" });
const run = (job) => new Promise((ok, no) => {
  const p = spawn(process.execPath, [file, JSON.stringify(job)], { stdio: ["ignore", "pipe", "inherit"] }); let out = "";
  p.stdout.on("data", (d) => (out += d)); p.on("close", (c) => (c ? no(new Error(`${job.id}: worker ended with ${c}`)) : ok(JSON.parse(out))));
});
const all = (job) => Promise.all(Array.from({ length: procs }, (_, i) => run({ ...job, checkpoints, seed: i + 1 })));
const pc = (w, n) => (n ? `${((100 * w) / n).toFixed(0)}%` : "-").padStart(4);
try {
  for (const c of checkpoints.filter((c) => !ids.length || ids.includes(c.id))) {
    const s = await all({ id: c.id, phase: "search", seconds: search });
    const sum = (k) => s.reduce((n, r) => [n[0] + r[k][0], n[1] + r[k][1]], [0, 0]), top = s.flatMap((r) => r.top).sort((a, b) => b.score - a.score).slice(0, 5);
    const f = await all({ id: c.id, phase: "confirm", seconds: confirm, teams: top.map((t) => t.team) });
    const res = top.map((t, i) => f.reduce((n, r) => ({ n: n.n + r.res[i].n, wins: n.wins + r.res[i].wins, turns: n.turns + r.res[i].turns, left: Object.entries(r.res[i].left).reduce((l, [k, v]) => ({ ...l, [k]: (l[k] ?? 0) + v }), n.left) }), { n: 0, wins: 0, turns: 0, left: {} }));
    const order = res.map((_, i) => i).sort((a, b) => res[b].wins / res[b].n - res[a].wins / res[a].n), b = res[order[0]], tot = res.reduce((n, r) => [n[0] + r.wins, n[1] + r.n], [0, 0]);
    console.log(`${c.id.padEnd(26)} L${c.level}  careless ${pc(...sum("careless"))}  reasonable ${pc(...sum("reasonable"))}  top five ${pc(...tot)}  best ${pc(b.wins, b.n)} of ${b.n}  (${(b.turns / Math.max(1, b.n)).toFixed(0)} turns, ${s.reduce((n, r) => n + r.tried, 0)} teams tried from ${s[0].builds} builds)`);
    if (show) for (const i of order.slice(0, 2)) {
      console.log(`   ${pc(res[i].wins, res[i].n)} of ${res[i].n}; left standing when it loses: ${Object.entries(res[i].left).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} x${v}`).join(", ")}`);
      for (const m of top[i].team) console.log(`      ${m.speciesId} ${m.ability} @ ${m.item ?? "-"} ${m.nature !== "hardy" ? m.nature : ""} ${Object.entries(m.evs ?? {}).map(([k, v]) => `${v}${k}`).join("/")}: ${m.moves.join(", ")}`);
    }
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
