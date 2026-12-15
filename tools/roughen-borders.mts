/**
 * Roughen the walls that ring each outdoor map, so its outline wanders instead of running in
 * straight lines. Open tiles next to the border walls are turned into wall where a seeded noise
 * field says so, in two growth passes (bumps of one or two tiles).
 *
 * Nothing that matters moves: a tile is never filled if it is, or touches, an NPC, a warp, a
 * trigger area, a puzzle, a waystone, the start point or any arrival point (warp or script
 * destination). A fill that would split the walkable area in two is skipped. Healer interiors
 * (battleBackdrop "sanctuary") are rooms and are left alone.
 *
 * One-shot: each run grows the walls further. Run it on new maps with --map <id>.
 *   npx tsx tools/roughen-borders.mts [--map id] [--dry]
 */
import fs from "node:fs";

type Tile = { solid?: boolean; look?: string; exit?: string; grass?: boolean };
type MapDef = { id: string; battleBackdrop?: string; tiles: string[]; legend: Record<string, Tile>; [k: string]: unknown };
const path = new URL("../data/world.json", import.meta.url);
const world = JSON.parse(fs.readFileSync(path, "utf8")) as { startMap: string; startX: number; startY: number; maps: MapDef[] };
const args = process.argv.slice(2);
const only = args.includes("--map") ? args[args.indexOf("--map") + 1] : null;
const dry = args.includes("--dry");

function hash(x: number, y: number, s: number) { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); }
/** Smooth value noise, so bumps come in runs rather than salt and pepper. */
function noise(x: number, y: number, s: number) {
  const f = (gx: number, gy: number) => hash(gx, gy, s);
  const sc = 0.45, X = x * sc, Y = y * sc, x0 = Math.floor(X), y0 = Math.floor(Y), tx = X - x0, ty = Y - y0;
  const sm = (t: number) => t * t * (3 - 2 * t);
  const a = f(x0, y0) + (f(x0 + 1, y0) - f(x0, y0)) * sm(tx), b = f(x0, y0 + 1) + (f(x0 + 1, y0 + 1) - f(x0, y0 + 1)) * sm(tx);
  return 0.7 * (a + (b - a) * sm(ty)) + 0.3 * hash(x, y, s + 9);
}
function strHash(s: string) { let h = 0; for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return (h >>> 0) % 1000; }

/** Every coordinate in the data that points into a given map. */
function arrivals(): Map<string, [number, number][]> {
  const out = new Map<string, [number, number][]>();
  const add = (m: string, x: number, y: number) => { if (!out.has(m)) out.set(m, []); out.get(m)!.push([x, y]); };
  add(world.startMap, world.startX, world.startY);
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.toMap === "string" && typeof o.toX === "number") add(o.toMap, o.toX as number, o.toY as number);
    if (o.cmd === "warp" && typeof o.map === "string") add(o.map, o.x as number, o.y as number);
    Object.values(o).forEach(walk);
  };
  walk(world.maps);
  return out;
}

const arrive = arrivals();
let total = 0;
for (const m of world.maps) {
  if (m.battleBackdrop === "sanctuary" || (only && m.id !== only)) continue;
  const h = m.tiles.length, w = m.tiles[0].length;
  const grid = m.tiles.map((r) => r.split(""));
  const wallCh = Object.entries(m.legend).find(([, t]) => t.look === "wall")?.[0];
  if (!wallCh) continue;
  const tile = (x: number, y: number) => m.legend[grid[y]?.[x]];
  const open = (x: number, y: number) => { const t = tile(x, y); return !!t && !t.solid; };
  // protected tiles, each with a one-tile margin
  const prot = new Set<string>();
  const guard = (x: number, y: number, ww = 1, hh = 1, margin = 1) => {
    for (let yy = y - margin; yy < y + hh + margin; yy++) for (let xx = x - margin; xx < x + ww + margin; xx++) prot.add(`${xx},${yy}`);
  };
  for (const n of (m.npcs as { x: number; y: number }[] | undefined) ?? []) guard(n.x, n.y);
  for (const wp of (m.warps as { x: number; y: number; w?: number; h?: number }[] | undefined) ?? []) guard(wp.x, wp.y, wp.w ?? 1, wp.h ?? 1, 2);
  for (const tr of (m.triggers as { x: number; y: number; w?: number; h?: number }[] | undefined) ?? []) guard(tr.x, tr.y, tr.w ?? 1, tr.h ?? 1, 0);
  for (const it of (m.items as { x: number; y: number }[] | undefined) ?? []) guard(it.x, it.y);
  const ft = m.fastTravelNode as { x: number; y: number } | undefined;
  if (ft) guard(ft.x, ft.y, 1, 1, 2);
  for (const [x, y] of arrive.get(m.id) ?? []) guard(x, y, 1, 1, 2);
  // exits and anything with a look stand where the designer put them; keep a tile clear around them
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = tile(x, y); if (t?.exit || (t?.look && t.look !== "wall")) guard(x, y); }

  // walls connected to the map edge
  const border = new Set<string>();
  const stack: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x === 0 || y === 0 || x === w - 1 || y === h - 1) && grid[y][x] === wallCh) stack.push([x, y]);
  while (stack.length) {
    const [x, y] = stack.pop()!; const k = `${x},${y}`;
    if (border.has(k) || grid[y]?.[x] !== wallCh) continue;
    border.add(k);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) stack.push([x + dx, y + dy]);
  }
  const reachable = () => {
    let sx = -1, sy = -1;
    for (let y = 0; y < h && sx < 0; y++) for (let x = 0; x < w; x++) if (open(x, y)) { sx = x; sy = y; break; }
    const seen = new Set<string>([`${sx},${sy}`]); const q: [number, number][] = [[sx, sy]];
    while (q.length) { const [x, y] = q.pop()!; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${x + dx},${y + dy}`; if (!seen.has(k) && open(x + dx, y + dy)) { seen.add(k); q.push([x + dx, y + dy]); } } }
    return seen.size;
  };
  // the grass-free paths: a player who keeps to them avoids wild encounters, so they must stay joined
  const pathComponents = () => {
    const seen = new Set<string>(); let n = 0;
    const isPath = (x: number, y: number) => { const t = tile(x, y); return !!t && !t.solid && !t.grass; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!isPath(x, y) || seen.has(`${x},${y}`)) continue;
      n++; const q: [number, number][] = [[x, y]]; seen.add(`${x},${y}`);
      while (q.length) { const [a, b] = q.pop()!; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = `${a + dx},${b + dy}`; if (!seen.has(k) && isPath(a + dx, b + dy)) { seen.add(k); q.push([a + dx, b + dy]); } } }
    }
    return n;
  };
  const openCount = () => { let n = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (open(x, y)) n++; return n; };
  if (reachable() !== openCount()) console.warn(`${m.id}: walkable area is already split; checking each fill against the current count`);
  const seed = strHash(m.id);
  let changed = 0;
  for (const thresh of [0.5, 0.66]) {
    const cands: [number, number][] = [];
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const t = tile(x, y);
      if (!t || t.solid || t.exit || t.look || prot.has(`${x},${y}`)) continue;
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => border.has(`${x + dx},${y + dy}`))) continue;
      if (noise(x, y, seed) > thresh) cands.push([x, y]);
    }
    for (const [x, y] of cands) {
      const before = reachable(), paths = pathComponents(), prev = grid[y][x];
      grid[y][x] = wallCh;
      // a passage must stay at least two tiles wide: never leave an open tile pinched between walls
      const pinched = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const ax = x + dx, ay = y + dy;
        return open(ax, ay) && ((!open(ax + 1, ay) && !open(ax - 1, ay)) || (!open(ax, ay + 1) && !open(ax, ay - 1)));
      });
      if (pinched || reachable() !== before - 1 || pathComponents() > paths) { grid[y][x] = prev; continue; }
      border.add(`${x},${y}`); changed++;
    }
  }
  total += changed;
  console.log(`${m.id}: ${changed} tiles filled`);
  if (!dry) m.tiles = grid.map((r) => r.join(""));
}
if (!dry) fs.writeFileSync(path, JSON.stringify(world, null, 2) + "\n");
console.log(`${total} tiles in all${dry ? " (dry run)" : ""}`);
