/**
 * Turn the outdoor maps into wide caverns. Each map is padded with open ground on every side, its
 * outer border walls are opened onto that ground where it is safe, and the new edge becomes a
 * ledge: a cliff lip looking out over the depths of the mountain (drawn as a parallax vista).
 *
 * What it must never do is change how the map plays:
 *  - every coordinate that points into the map moves with it (NPCs, warps, triggers, items, the
 *    waystone, the start point, other maps' warp destinations, script warps);
 *  - the new ground joins only the map's free "hub": the walkable area you can cross without
 *    passing an NPC, a trigger or a warp. So there is no way round a gate, a guard or a maze;
 *  - exits keep their place and are closed off from the new ground by spurs of rock, so you
 *    cannot step onto a warp from behind;
 *  - anything placed in the new ground (trees, rocks, grass) never cuts it apart, and open
 *    pockets that end up unreachable are filled.
 *
 * One-shot per map: run again and it pads again.
 *   npx tsx tools/expand-maps.mts [--map id] [--x 7] [--y 4] [--dry]
 */
import fs from "node:fs";

type Tile = { solid?: boolean; look?: string; exit?: string; grass?: boolean; color?: string };
type Rect = { x: number; y: number; w?: number; h?: number };
type MapDef = { id: string; battleBackdrop?: string; tiles: string[]; legend: Record<string, Tile>; npcs?: Rect[]; warps?: (Rect & { toMap: string; toX: number; toY: number })[]; triggers?: Rect[]; items?: Rect[]; fastTravelNode?: Rect; [k: string]: unknown };
const file = new URL("../data/world.json", import.meta.url);
const world = JSON.parse(fs.readFileSync(file, "utf8")) as { startMap: string; startX: number; startY: number; maps: MapDef[] };
const args = process.argv.slice(2);
const arg = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
const only = arg("--map"), MX = Number(arg("--x") ?? 7), MY = Number(arg("--y") ?? 4), dry = args.includes("--dry");

function hash(x: number, y: number, s: number) { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); }
function noise(x: number, y: number, s: number, sc = 0.3) {
  const X = x * sc, Y = y * sc, x0 = Math.floor(X), y0 = Math.floor(Y), tx = X - x0, ty = Y - y0;
  const sm = (t: number) => t * t * (3 - 2 * t), f = (a: number, b: number) => hash(a, b, s);
  const a = f(x0, y0) + (f(x0 + 1, y0) - f(x0, y0)) * sm(tx), b = f(x0, y0 + 1) + (f(x0 + 1, y0 + 1) - f(x0, y0 + 1)) * sm(tx);
  return a + (b - a) * sm(ty);
}
function strHash(s: string) { let h = 0; for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return (h >>> 0) % 1000; }
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

const offsets = new Map<string, [number, number]>();
for (const m of world.maps) {
  if (m.battleBackdrop === "sanctuary" || (only && m.id !== only)) continue;
  const h0 = m.tiles.length, w0 = m.tiles[0].length;
  const old = m.tiles.map((r) => r.split(""));
  const L = m.legend;
  const wallCh = Object.entries(L).find(([, t]) => t.look === "wall")?.[0];
  if (!wallCh) continue;
  const free = (set: Set<string>) => { for (const c of "^%&*+=;:<>!?") if (!L[c] && !set.has(c)) return c; throw new Error("no free legend char"); };
  const count = new Map<string, number>();
  for (const r of old) for (const ch of r) count.set(ch, (count.get(ch) ?? 0) + 1);
  const floorCh = [...count.entries()].filter(([ch]) => { const t = L[ch]; return t && !t.solid && !t.look && !t.exit && !t.grass; }).sort((a, b) => b[1] - a[1])[0][0];
  const grassCh = Object.entries(L).find(([, t]) => t.grass && !t.solid)?.[0];
  const ledgeCh = free(new Set());
  L[ledgeCh] = { solid: true, look: "ledge", color: L[wallCh].color };
  const seed = strHash(m.id);

  // 1. the hub: open tiles reachable from each other without crossing an NPC, a trigger or a warp
  const blocked = new Set<string>();
  const mark = (r: Rect, pad = 0) => { for (let y = r.y - pad; y < r.y + (r.h ?? 1) + pad; y++) for (let x = r.x - pad; x < r.x + (r.w ?? 1) + pad; x++) blocked.add(`${x},${y}`); };
  for (const n of m.npcs ?? []) mark(n);
  for (const t of m.triggers ?? []) mark(t);
  for (const w of m.warps ?? []) mark(w);
  const openOld = (x: number, y: number) => { const t = L[old[y]?.[x]]; return !!t && !t.solid && !t.exit && !blocked.has(`${x},${y}`); };
  const comp = new Map<string, number>(); const sizes: number[] = [];
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) {
    if (!openOld(x, y) || comp.has(`${x},${y}`)) continue;
    const id = sizes.length; let n = 0; const q: [number, number][] = [[x, y]]; comp.set(`${x},${y}`, id);
    while (q.length) { const [a, b] = q.pop()!; n++; for (const [dx, dy] of N4) { const k = `${a + dx},${b + dy}`; if (!comp.has(k) && openOld(a + dx, b + dy)) { comp.set(k, id); q.push([a + dx, b + dy]); } } }
    sizes.push(n);
  }
  const hub = sizes.indexOf(Math.max(...sizes));
  // any open tile that is not the hub's (a gated room, a maze, a trigger zone, an exit) keeps its walls
  const nearOther = (x: number, y: number, r: number) => {
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) {
      const t = L[old[yy]?.[xx]];
      if (!t || t.solid) continue;
      if (comp.get(`${xx},${yy}`) !== hub) return true;
    }
    return false;
  };

  // 2. the new grid: old map in the middle, unknown ground around it
  const W = w0 + 2 * MX, H = h0 + 2 * MY;
  const g: string[][] = Array.from({ length: H }, () => Array(W).fill(floorCh));
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) g[y + MY][x + MX] = old[y][x];
  const T = (x: number, y: number) => L[g[y]?.[x]];
  const isOpen = (x: number, y: number) => { const t = T(x, y); return !!t && !t.solid; };

  // 3. open the old border band (up to three tiles deep) where only the hub lies behind it
  const border = new Set<string>();
  { const st: [number, number][] = []; for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) if ((x === 0 || y === 0 || x === w0 - 1 || y === h0 - 1) && old[y][x] === wallCh) st.push([x, y]);
    while (st.length) { const [x, y] = st.pop()!; const k = `${x},${y}`; if (border.has(k) || old[y]?.[x] !== wallCh) continue; border.add(k); for (const [dx, dy] of N4) st.push([x + dx, y + dy]); } }
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) {
    const depth = Math.min(x, y, w0 - 1 - x, h0 - 1 - y);
    if (depth > 2 || !border.has(`${x},${y}`)) continue;
    if (nearOther(x, y, 2)) continue;
    if (noise(x + MX, y + MY, seed + 5, 0.4) < 0.28) continue; // keep a few rocky stubs
    g[y + MY][x + MX] = floorCh;
  }

  // 4. seal exits from the new ground: rock around each exit tile and out to the edge behind it
  const exits: [number, number][] = [];
  for (let y = 0; y < h0; y++) for (let x = 0; x < w0; x++) if (L[old[y][x]]?.exit) exits.push([x + MX, y + MY]);
  for (const [ex, ey] of exits) {
    const ox = ex - MX, oy = ey - MY;
    const dirs: [number, number][] = [];
    if (oy <= 1) dirs.push([0, -1]); if (oy >= h0 - 2) dirs.push([0, 1]); if (ox <= 1) dirs.push([-1, 0]); if (ox >= w0 - 2) dirs.push([1, 0]);
    for (let yy = ey - 1; yy <= ey + 1; yy++) for (let xx = ex - 1; xx <= ex + 1; xx++) {
      if (xx - MX < 0 || yy - MY < 0 || xx - MX >= w0 || yy - MY >= h0) g[yy][xx] = wallCh; // only new ground around it
      else if (old[yy - MY][xx - MX] === wallCh) g[yy][xx] = wallCh; // old walls beside an exit stay
    }
    for (const [dx, dy] of dirs) {
      // a spur of rock from the exit to the edge, two tiles wider than the exit on each side
      for (let k = 1; k < Math.max(W, H); k++) {
        const cx = ex + dx * k, cy = ey + dy * k;
        if (cx < 0 || cy < 0 || cx >= W || cy >= H) break;
        for (let s = -2; s <= 2; s++) { const sx = cx + (dy !== 0 ? s : 0), sy = cy + (dx !== 0 ? s : 0); if (g[sy]?.[sx] !== undefined && (sx - MX < 0 || sy - MY < 0 || sx - MX >= w0 || sy - MY >= h0) && !L[g[sy][sx]]?.exit) g[sy][sx] = wallCh; }
      }
    }
  }

  // 5. the ledge: an uneven lip one to three tiles deep along the new edge, with bays and points
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= MX && y >= MY && x < MX + w0 && y < MY + h0) continue;
    const d = Math.min(x, y, W - 1 - x, H - 1 - y);
    const deep = 1 + noise(x, y, seed + 11, 0.22) * 3.2;
    if (d < deep && g[y][x] !== wallCh) g[y][x] = ledgeCh;
  }
  // the very edge is always ledge or rock, so the map stays closed
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x === 0 || y === 0 || x === W - 1 || y === H - 1) && g[y][x] !== wallCh) g[y][x] = ledgeCh;

  // 6. scatter: trees in green themes, grass meadows, the odd rock outcrop; never splitting the ground
  const theme = m.battleBackdrop ?? "field";
  const treeCh = Object.entries(L).find(([, t]) => t.look === "tree")?.[0] ?? (["forest", "shrine", "field", "town"].includes(theme) ? (() => { const c = free(new Set([ledgeCh])); L[c] = { solid: true, look: "tree", color: theme === "town" ? "#4f8f34" : "#4f8f34" }; return c; })() : undefined);
  const reach = () => {
    let sx = -1, sy = -1; let total = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (isOpen(x, y)) { total++; if (sx < 0) { sx = x; sy = y; } }
    const seen = new Set([`${sx},${sy}`]); const q: [number, number][] = [[sx, sy]];
    while (q.length) { const [a, b] = q.pop()!; for (const [dx, dy] of N4) { const k = `${a + dx},${b + dy}`; if (!seen.has(k) && isOpen(a + dx, b + dy)) { seen.add(k); q.push([a + dx, b + dy]); } } }
    return { seen, total };
  };
  const newGround = (x: number, y: number) => (x < MX || y < MY || x >= MX + w0 || y >= MY + h0) && g[y][x] === floorCh;
  const spacious = (x: number, y: number) => { for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) if (!isOpen(xx, yy)) return false; return true; };
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (!newGround(x, y)) continue;
    const n = noise(x, y, seed + 21, 0.35), r = hash(x, y, seed + 3);
    if (grassCh && n > 0.62) g[y][x] = grassCh;
    else if (treeCh && n < 0.3 && r < 0.22 && spacious(x, y)) { const before = reach().seen.size; g[y][x] = treeCh; if (reach().seen.size !== before - 1) g[y][x] = floorCh; }
    else if (n > 0.45 && n < 0.5 && r < 0.3 && spacious(x, y)) { const before = reach().seen.size; g[y][x] = wallCh; if (reach().seen.size !== before - 1) g[y][x] = floorCh; }
  }

  // 7. fill any open pocket that the hub cannot reach (it would only be scenery you could not visit)
  const hubTile = [...comp.entries()].find(([, c]) => c === hub)![0].split(",").map(Number);
  {
    const sx = hubTile[0] + MX, sy = hubTile[1] + MY;
    const seen = new Set([`${sx},${sy}`]); const q: [number, number][] = [[sx, sy]];
    // walk through everything walkable, NPC and trigger tiles included, as the player can
    while (q.length) { const [a, b] = q.pop()!; for (const [dx, dy] of N4) { const k = `${a + dx},${b + dy}`; if (!seen.has(k) && isOpen(a + dx, b + dy)) { seen.add(k); q.push([a + dx, b + dy]); } } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const inOld = x >= MX && y >= MY && x < MX + w0 && y < MY + h0;
      if (!inOld && isOpen(x, y) && !seen.has(`${x},${y}`)) g[y][x] = wallCh;
    }
  }

  offsets.set(m.id, [MX, MY]);
  console.log(`${m.id}: ${w0}x${h0} -> ${W}x${H}`);
  if (!dry) m.tiles = g.map((r) => r.join(""));
}

// 8. move every coordinate that points into a padded map
if (!dry) {
  const sh = (id: string) => offsets.get(id);
  for (const m of world.maps) {
    const o = sh(m.id);
    if (!o) continue;
    const mv = (r?: { x: number; y: number }) => { if (r) { r.x += o[0]; r.y += o[1]; } };
    (m.npcs ?? []).forEach(mv); (m.warps ?? []).forEach(mv); (m.triggers ?? []).forEach(mv); (m.items ?? []).forEach(mv); mv(m.fastTravelNode);
  }
  const s0 = sh(world.startMap); if (s0) { world.startX += s0[0]; world.startY += s0[1]; }
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (typeof o.toMap === "string" && sh(o.toMap)) { const d = sh(o.toMap)!; o.toX = (o.toX as number) + d[0]; o.toY = (o.toY as number) + d[1]; }
    if (o.cmd === "warp" && typeof o.map === "string" && sh(o.map)) { const d = sh(o.map)!; o.x = (o.x as number) + d[0]; o.y = (o.y as number) + d[1]; }
    Object.values(o).forEach(walk);
  };
  walk(world.maps); walk((world as Record<string, unknown>).newGame);
  fs.writeFileSync(file, JSON.stringify(world, null, 2) + "\n");
}
console.log(JSON.stringify(Object.fromEntries(offsets)));
