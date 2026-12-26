import { drawDepths } from "./depths";
import { treeSprite, boulder, leafClump, leafRampFor, flowerSpeckles, dappleTexture, seeded } from "./foliage";
import type { MapDef, MapMood, NpcDef, TileDef } from "../core/types";
import type { SpriteCache } from "./sprites";
import { makeField, maskOf, applyMask, ringOf } from "./organic";
import { drawProp2D, FLOOR_LOOKS, inWater, isProp, propsOf } from "./props";
import { Lighting, drawShafts, mapLights, mapShafts, CRYSTAL_HUES, type Light } from "./lighting";

/**
 * Overworld art for the 2D prototype, in a three-quarter view: the ground of each map is drawn
 * once into a cache (textured floors, walls with front faces, cast shadows, shorelines), then
 * buildings, trees, stones, people and following creatures are drawn back to front so things
 * nearer the bottom of the screen overlap things behind them. Water, exits and the area's
 * lighting are animated every frame.
 *
 * Everything is procedural and driven by the map data: the legend's colours and `look`, the map's
 * `battleBackdrop` (which doubles as the area's theme) and each NPC's `look`. No art assets.
 */
export type Theme = "cave" | "town" | "industrial" | "forest" | "shrine" | "field" | "sanctuary";
const T = 32;
const THEMES: Theme[] = ["cave", "town", "industrial", "forest", "shrine", "field", "sanctuary"];
export const themeOf = (m: MapDef): Theme => (THEMES as string[]).includes(m.battleBackdrop ?? "") ? (m.battleBackdrop as Theme) : "field";

// ---------------------------------------------------------------- colour and noise helpers
function rgb(hex: string): [number, number, number] {
  if (hex.startsWith("rgb")) { const v = hex.match(/[\d.]+/g)!.map(Number); return [v[0], v[1], v[2]]; }
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
/** Lighter (f > 0) or darker (f < 0). */
export function shade(hex: string, f: number): string {
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  const [r, g, b] = rgb(hex);
  return `rgb(${ch(r)},${ch(g)},${ch(b)})`;
}
function mix(a: string, b: string, k: number): string {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b);
  return `rgb(${Math.round(r1 + (r2 - r1) * k)},${Math.round(g1 + (g2 - g1) * k)},${Math.round(b1 + (b2 - b1) * k)})`;
}
const hexOf = (s: string) => {
  if (s.startsWith("#")) return s;
  const m = s.match(/\d+/g)!.map(Number);
  return "#" + m.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("");
};
/** Deterministic noise in [0, 1) for a tile and a salt. */
function rnd(x: number, y: number, s = 0): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function strHash(s: string): number { let h = 0; for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return h >>> 0; }
const pick = <A>(arr: A[], h: number) => arr[h % arr.length];

function rr(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
function ellipse(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string) {
  c.fillStyle = fill; c.beginPath(); c.ellipse(x, y, Math.max(0, rx), Math.max(0, ry), 0, 0, Math.PI * 2); c.fill();
}

// ---------------------------------------------------------------- map cache
interface Thing { /** sort key: the y (in tiles) where it touches the ground */ y: number; draw: (c: CanvasRenderingContext2D, ox: number, oy: number, t: number) => void }
interface MapArt { id: string; hasDepths: boolean; ground: HTMLCanvasElement; things: Thing[]; water: [number, number][]; exits: [number, number][]; lights: Light[]; shafts: ReturnType<typeof mapShafts> }

function tileAt(m: MapDef, x: number, y: number): TileDef | undefined {
  const ch = m.tiles[y]?.[x];
  return ch === undefined ? undefined : m.legend[ch];
}
const isWall = (t?: TileDef) => !!t && t.look === "wall";
const isTall = (t?: TileDef) => !!t && (t.look === "wall" || t.look === "house" || t.look === "sanctuary" || t.look === "tree" || t.look === "stone" || t.look === "vine" || t.look === "lamp" || t.look === "planter");
/** Open water and the warm pools of a Hearthspring are drawn alike. */
const isWaterLook = (t?: TileDef) => !!t && (t.look === "water" || t.look === "spring");

/** Themes whose walls and water are natural rock, foliage and pools, drawn with soft edges. */
const NATURAL: Theme[] = ["cave", "forest", "shrine", "field"];

function buildArt(m: MapDef, flat = false): MapArt {
  const w = m.tiles[0].length, h = m.tiles.length, theme = themeOf(m);
  const cv = newLayer(m);
  const c = cv.getContext("2d")!;
  const floorColor = m.legend["."]?.color ?? "#808080";
  const natural = NATURAL.includes(theme), softGrass = theme !== "sanctuary";
  // every outdoor wall is rock or foliage with a soft outline; only healer interiors are built rooms
  const softWalls = theme !== "sanctuary";
  const water: [number, number][] = [], exits: [number, number][] = [];
  const walls: [number, number][] = [], pools: [number, number][] = [], pits: [number, number][] = [], voids: [number, number][] = [];
  const grass = new Map<string, string>(); // "x,y" -> grass colour
  const moss = new Map<string, string>();
  const plainNear = (x: number, y: number) => [[0, 1], [-1, 0], [1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]
    .map(([dx, dy]) => tileAt(m, x + dx, y + dy)).find((n) => n && !n.solid && !n.exit && !n.look && !n.grass)?.color ?? floorColor;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = tileAt(m, x, y);
    const px = x * T, py = y * T;
    if (t?.exit) { exits.push([x, y]); drawExitGround(c, m, theme, t, x, y, px, py); continue; }
    switch (t?.look) {
      case "wall":
        if (softWalls) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); walls.push([x, y]); }
        else drawWall(c, m, theme, t, x, y, px, py);
        break;
      case "water": case "spring":
        water.push([x, y]);
        if (natural) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); pools.push([x, y]); }
        else drawWaterBase(c, m, theme, t, x, y, px, py);
        break;
      case "ledge":
        // ground right up to the lip; the drop itself is cut out afterwards (cutLedges)
        drawFloor(c, theme, plainNear(x, y), x, y, px, py); voids.push([x, y]);
        break;
      case "pit":
        if (natural) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); pits.push([x, y]); }
        else drawPit(c, m, t, x, y, px, py);
        break;
      case "moss":
        if (softGrass) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); moss.set(`${x},${y}`, t.color ?? floorColor); }
        else { drawFloor(c, theme, t.color ?? floorColor, x, y, px, py); drawMoss(c, t.color ?? floorColor, x, y, px, py); }
        break;
      // tall things stand on the floor; the floor under them is drawn here, the thing later
      case "house": case "sanctuary": case "tree": case "stone": case "vine": case "counter": case "brazier": case "lamp": case "planter": {
        // the ground under it matches its surroundings (tall grass around a tree, cobbles around a house)
        const near = [[0, 1], [-1, 0], [1, 0], [0, -1], [1, 1], [-1, 1]].map(([dx, dy]) => tileAt(m, x + dx, y + dy))
          .find((n) => n && !n.solid && !n.exit && !n.look);
        if (near?.grass && softGrass) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); grass.set(`${x},${y}`, near.color ?? floorColor); }
        else if (near?.grass) drawTallGrass(c, theme, near.color ?? floorColor, x, y, px, py);
        else drawFloor(c, theme, near?.color ?? floorColor, x, y, px, py);
        break;
      }
      default:
        if (isProp(t?.look)) {
          if (inWater(m, x, y)) {
            water.push([x, y]);
            if (natural) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); pools.push([x, y]); } else drawWaterBase(c, m, theme, { ...t, color: Object.values(m.legend).find((l) => l.look === "water")?.color }, x, y, px, py);
            break;
          }
          if (FLOOR_LOOKS.has(t.look) && t.look !== "flowers") { paintFloorLook(c, m, theme, t, x, y, px, py, plainNear(x, y)); if (t.look === "lava") water.push([x, y]); break; }
          const near = [[0, 1], [-1, 0], [1, 0], [0, -1], [1, 1], [-1, 1]].map(([dx, dy]) => tileAt(m, x + dx, y + dy)).find((n) => n && !n.exit && (!n.look || (FLOOR_LOOKS.has(n.look) && n.look !== "lava")));
          if (near?.grass) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); grass.set(`${x},${y}`, near.color ?? floorColor); }
          else if (near?.look && near.look !== "flowers") paintFloorLook(c, m, theme, near, x, y, px, py, plainNear(x, y));
          else drawFloor(c, theme, near?.look ? plainNear(x, y) : near?.color ?? plainNear(x, y), x, y, px, py);
          break;
        }
        if (t?.grass && softGrass) { drawFloor(c, theme, plainNear(x, y), x, y, px, py); grass.set(`${x},${y}`, t.color ?? floorColor); }
        else if (t?.grass) drawTallGrass(c, theme, t.color ?? floorColor, x, y, px, py);
        else drawFloor(c, theme, t?.color ?? floorColor, x, y, px, py);
    }
  }
  const seed = strHash(m.id);
  // natural walls standing in grass stand on grass, so a wall's rounded edge never shows bare floor
  if (grass.size && natural) for (const [x, y] of [...walls, ...pools]) {
    const g = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => grass.get(`${x + dx},${y + dy}`)).find(Boolean);
    if (g) grass.set(`${x},${y}`, g);
  }
  if (grass.size) softGrassLayer(c, m, theme, grass, seed);
  if (moss.size) softMossLayer(c, m, theme, moss, seed + 3);
  if (pools.length) softWaterLayer(c, m, theme, pools, seed + 1);
  if (pits.length) softPitLayer(c, m, pits, seed + 4);
  // soft shadow cast onto open ground by whatever stands just above it (the 3D view casts real ones)
  if (!flat) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = tileAt(m, x, y), px = x * T, py = y * T;
    if (t?.exit || t?.solid || isWall(t)) continue;
    const above = tileAt(m, x, y - 1);
    // natural walls cast a soft shadow of their own shape (softWallLayer), not a tile-shaped one
    if (isTall(above) && !(softWalls && isWall(above))) {
      const deep = above?.look === "wall" ? 0.32 : 0.24;
      const gr = c.createLinearGradient(0, py, 0, py + 12); gr.addColorStop(0, `rgba(0,0,0,${deep})`); gr.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = gr; c.fillRect(px, py, T, 12);
    }
    if (!softWalls && isWall(tileAt(m, x - 1, y))) { const gr = c.createLinearGradient(px, 0, px + 7, 0); gr.addColorStop(0, "rgba(0,0,0,0.18)"); gr.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = gr; c.fillRect(px, py, 7, T); }
  }
  if (walls.length && !flat) softWallLayer(c, m, theme, walls, seed + 2);
  if (voids.length && !flat) cutLedges(cv, m, theme, voids, seed + 6);
  if (theme === "sanctuary") drawMosaic(c, m);
  const decor = buildDecor(m, theme);
  // the working layers are as big as the map; let their memory go now rather than whenever
  for (const l of layers) if (l !== cv) l.width = l.height = 0;
  layers = [];
  return { id: m.id, hasDepths: voids.length > 0, ground: cv, things: [...buildThings(m, theme), ...decor.things], water, exits, lights: [...mapLights(m, theme), ...decor.lights], shafts: mapShafts(m, theme) };
}

/** Floors that are more than bare ground: boards, ice, gratings, rails, carpet, steps, inlaid stars, molten rock. */
function paintFloorLook(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, t: TileDef, x: number, y: number, px: number, py: number, plain: string) {
  const same = (dx: number, dy: number) => tileAt(m, x + dx, y + dy)?.look === t.look, accent = m.mood?.accent ?? "#7fe0d0";
  switch (t.look) {
    case "planks": {
      const col = t.color ?? "#7a5636", along = same(-1, 0) || same(1, 0);
      c.fillStyle = shade(col, -0.55); c.fillRect(px, py, T, T);
      for (let i = 0; i < 4; i++) {
        c.fillStyle = shade(col, (rnd(x, y, i) - 0.5) * 0.3); if (along) c.fillRect(px + i * 8 + 0.6, py, 6.8, T); else c.fillRect(px, py + i * 8 + 0.6, T, 6.8);
        c.fillStyle = "rgba(0,0,0,0.18)"; const a = 4 + rnd(x, y, i + 9) * 20; if (along) c.fillRect(px + i * 8 + 3, py + a, 0.8, 7); else c.fillRect(px + a, py + i * 8 + 3, 7, 0.8);
      }
      return;
    }
    case "ice": {
      const col = t.color ?? "#a8d8ec";
      c.fillStyle = col; c.fillRect(px, py, T, T);
      ellipse(c, px + rnd(x, y, 1) * T, py + rnd(x, y, 2) * T, 14, 7, "rgba(255,255,255,0.16)"); ellipse(c, px + rnd(x, y, 3) * T, py + rnd(x, y, 4) * T, 10, 6, "rgba(30,90,140,0.10)");
      c.strokeStyle = "rgba(255,255,255,0.45)"; c.lineWidth = 0.7;
      if (rnd(x, y, 5) < 0.5) { let a = px + rnd(x, y, 6) * T, b = py + rnd(x, y, 7) * T; c.beginPath(); c.moveTo(a, b); for (let i = 0; i < 3; i++) { a = Math.max(px, Math.min(px + T, a + (rnd(x, y, 10 + i) - 0.5) * 22)); b = Math.max(py, Math.min(py + T, b + (rnd(x, y, 14 + i) - 0.5) * 18)); c.lineTo(a, b); } c.stroke(); }
      c.fillStyle = "rgba(255,255,255,0.35)"; c.fillRect(px + rnd(x, y, 20) * 26, py + rnd(x, y, 21) * 28, 5, 1);
      return;
    }
    case "grate": {
      const col = t.color ?? "#6a727a"; c.fillStyle = shade(col, -0.65); c.fillRect(px, py, T, T);
      c.fillStyle = col; for (let i = 0; i < 5; i++) { c.fillRect(px + i * 6.4 + 1.6, py, 2, T); } c.fillStyle = shade(col, 0.2); for (let i = 0; i < 3; i++) c.fillRect(px, py + i * 11 + 3, T, 2.2);
      return;
    }
    case "rug": {
      const col = t.color ?? accent; c.fillStyle = col; c.fillRect(px, py, T, T);
      c.fillStyle = "rgba(0,0,0,0.08)"; for (let i = 0; i < 8; i++) c.fillRect(px, py + i * 4, T, 1);
      c.fillStyle = "#e0c070"; if (!same(-1, 0)) c.fillRect(px + 2.5, py, 1.6, T); if (!same(1, 0)) c.fillRect(px + T - 4, py, 1.6, T); if (!same(0, -1)) c.fillRect(px, py + 2.5, T, 1.6); if (!same(0, 1)) c.fillRect(px, py + T - 4, T, 1.6);
      if ((x + y) % 2 === 0) { c.fillStyle = "rgba(240,216,144,0.55)"; c.beginPath(); c.moveTo(px + 16, py + 10); c.lineTo(px + 21, py + 16); c.lineTo(px + 16, py + 22); c.lineTo(px + 11, py + 16); c.closePath(); c.fill(); }
      return;
    }
    case "steps": {
      const col = t.color ?? plain, across = !(same(-1, 0) || same(1, 0)) && (same(0, -1) || same(0, 1)) && !!tileAt(m, x - 1, y)?.solid === !!tileAt(m, x + 1, y)?.solid;
      void across; for (let i = 0; i < 4; i++) { const v = -0.22 + i * 0.11; c.fillStyle = shade(col, v); c.fillRect(px, py + i * 8, T, 8); c.fillStyle = "rgba(255,255,255,0.22)"; c.fillRect(px, py + i * 8, T, 1.2); c.fillStyle = "rgba(0,0,0,0.28)"; c.fillRect(px, py + i * 8 + 6.6, T, 1.4); }
      return;
    }
    case "stars": {
      const col = t.color ?? plain; c.fillStyle = col; c.fillRect(px, py, T, T); c.fillStyle = "rgba(255,255,255,0.05)"; if ((x + y) % 2) c.fillRect(px, py, T, T);
      for (let i = 0; i < 3; i++) { const a = px + 3 + rnd(x, y, i) * 26, b = py + 3 + rnd(x, y, i + 5) * 26, r = 0.7 + rnd(x, y, i + 9) * 1.5; ellipse(c, a, b, r * 3, r * 3, "rgba(200,220,255,0.12)"); c.fillStyle = i ? "#e8f0ff" : "#ffe6a0"; c.fillRect(a - r, b - 0.35, r * 2, 0.7); c.fillRect(a - 0.35, b - r, 0.7, r * 2); }
      if (rnd(x, y, 30) < 0.3 && same(1, 0)) { c.strokeStyle = "rgba(220,230,255,0.35)"; c.lineWidth = 0.6; c.beginPath(); c.moveTo(px + 6, py + 8 + rnd(x, y, 31) * 14); c.lineTo(px + T, py + 6 + rnd(x, y, 32) * 18); c.stroke(); }
      return;
    }
    case "rail": drawFloor(c, theme, plain, x, y, px, py); ellipse(c, px + 16, py + 16, 17, 13, "rgba(30,24,20,0.20)"); return;
    case "lava": {
      c.fillStyle = t.color ?? "#e0501c"; c.fillRect(px, py, T, T);
      for (let i = 0; i < 4; i++) ellipse(c, px + rnd(x, y, i) * T, py + rnd(x, y, i + 4) * T, 5 + rnd(x, y, i + 8) * 8, 3 + rnd(x, y, i + 12) * 5, i % 2 ? "rgba(255,210,90,0.55)" : "rgba(70,16,8,0.45)");
      return;
    }
    default: drawFloor(c, theme, plain, x, y, px, py);
  }
}

/**
 * Glowing growths at the foot of natural walls: crystal clusters in the caves, luminous fungi in the
 * forests and shrines. Placed by a seeded hash on wall tiles that face open ground, so each map
 * always grows the same ones; each is also a light.
 */
function buildDecor(m: MapDef, theme: Theme): { things: Thing[]; lights: Light[] } {
  const things: Thing[] = [], lights: Light[] = [];
  if (theme !== "cave" && theme !== "forest" && theme !== "shrine" && !m.mood?.crystals) return { things, lights };
  const w = m.tiles[0].length, h = m.tiles.length, seed = strHash(m.id);
  const hue = m.mood?.crystal ? rgb(m.mood.crystal) : CRYSTAL_HUES[seed % CRYSTAL_HUES.length];
  const chance = m.mood?.crystals ?? (theme === "cave" ? 0.16 : 0.13);
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) {
    if (!isWall(tileAt(m, x, y))) continue;
    const below = tileAt(m, x, y + 1);
    if (!below || below.solid || below.exit || isWall(below)) continue;
    if (rnd(x, y, seed % 997) > chance) continue;
    const cx = (x + 0.3 + rnd(x, y, 3) * 0.4) * T, gy = (y + 1) * T - 3;
    const k = rnd(x, y, 9);
    if (theme === "cave") {
      const col: [number, number, number] = k < 0.75 ? hue : CRYSTAL_HUES[(seed + 1) % CRYSTAL_HUES.length];
      things.push({ y: y + 0.99, draw: (c, ox, oy, tm) => drawCrystals(c, cx - ox, gy - oy, col, x, y, tm) });
      lights.push({ x: cx, y: gy - 8, r: 70, rgb: col, glow: 0.28, kind: "pulse", seed: x * 7 + y });
    } else {
      const col: [number, number, number] = theme === "shrine" ? [150, 255, 210] : k < 0.5 ? [120, 240, 220] : [200, 255, 140];
      things.push({ y: y + 0.99, draw: (c, ox, oy, tm) => drawFungi(c, cx - ox, gy - oy, col, x, y, tm) });
      lights.push({ x: cx, y: gy - 6, r: 55, rgb: col, glow: 0.24, kind: "pulse", seed: x * 7 + y });
    }
  }
  return { things, lights };
}

/** Three to five shards leaning out of the rock, lit from inside, with a breathing glow at the base. */
function drawCrystals(c: CanvasRenderingContext2D, x: number, gy: number, rgb: [number, number, number], tx: number, ty: number, tm: number) {
  const col = `rgb(${rgb.join(",")})`, p = 0.5 + 0.5 * Math.sin(tm * 1.6 + tx * 7 + ty);
  ellipse(c, x, gy, 13, 4, `rgba(${rgb.join(",")},${0.18 + 0.12 * p})`);
  const n = 3 + Math.floor(rnd(tx, ty, 21) * 3);
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.42 + (rnd(tx, ty, 30 + i) - 0.5) * 0.3;
    const len = (i === Math.floor(n / 2) ? 22 : 11 + rnd(tx, ty, 40 + i) * 9), wd = 3.2 + rnd(tx, ty, 50 + i) * 2;
    const bx = x + (i - (n - 1) / 2) * 4, ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
    const tipX = bx + ux * len, tipY = gy + uy * len;
    // two faces: lit and shadowed, then a bright edge
    c.fillStyle = shade(col, 0.15 + 0.15 * p);
    c.beginPath(); c.moveTo(bx - nx * wd, gy - ny * wd); c.lineTo(bx + ux * len * 0.8 - nx * wd * 0.7, gy + uy * len * 0.8 - ny * wd * 0.7); c.lineTo(tipX, tipY); c.lineTo(bx, gy); c.closePath(); c.fill();
    c.fillStyle = shade(col, -0.35);
    c.beginPath(); c.moveTo(bx + nx * wd, gy + ny * wd); c.lineTo(bx + ux * len * 0.8 + nx * wd * 0.7, gy + uy * len * 0.8 + ny * wd * 0.7); c.lineTo(tipX, tipY); c.lineTo(bx, gy); c.closePath(); c.fill();
    c.strokeStyle = `rgba(255,255,255,${0.55 + 0.35 * p})`; c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(bx, gy); c.lineTo(tipX, tipY); c.stroke();
  }
  // a glint that travels up the tallest shard now and then
  const g = (tm * 0.35 + rnd(tx, ty, 60)) % 1;
  if (g < 0.25) { c.fillStyle = `rgba(255,255,255,${Math.sin((g / 0.25) * Math.PI)})`; c.fillRect(x - 0.5, gy - 4 - g * 64, 1.5, 3); }
}

/** A clutch of luminous mushrooms: pale stems, glowing caps with brighter spots, spores drifting up. */
function drawFungi(c: CanvasRenderingContext2D, x: number, gy: number, rgb: [number, number, number], tx: number, ty: number, tm: number) {
  const p = 0.5 + 0.5 * Math.sin(tm * 1.3 + tx * 5 + ty * 3);
  ellipse(c, x, gy, 12, 3.5, `rgba(${rgb.join(",")},${0.14 + 0.1 * p})`);
  const n = 2 + Math.floor(rnd(tx, ty, 71) * 3);
  for (let i = 0; i < n; i++) {
    const bx = x + (i - (n - 1) / 2) * 6 + (rnd(tx, ty, 80 + i) - 0.5) * 3, hgt = 6 + rnd(tx, ty, 90 + i) * 9, r = 3.5 + rnd(tx, ty, 100 + i) * 3;
    c.fillStyle = "#e8e0c8"; c.fillRect(bx - 1, gy - hgt, 2, hgt);
    const cap = `rgb(${rgb.join(",")})`;
    c.fillStyle = shade(cap, -0.3); c.beginPath(); c.ellipse(bx, gy - hgt + 0.8, r, r * 0.55, 0, Math.PI, 0); c.fill();
    c.fillStyle = shade(cap, 0.1 + 0.25 * p); c.beginPath(); c.ellipse(bx, gy - hgt, r, r * 0.55, 0, Math.PI, 0); c.fill();
    c.fillStyle = `rgba(255,255,240,${0.6 + 0.4 * p})`; c.fillRect(bx - r * 0.4, gy - hgt - r * 0.3, 1.2, 1.2); c.fillRect(bx + r * 0.2, gy - hgt - r * 0.15, 1, 1);
  }
  for (let k = 0; k < 3; k++) {
    const u = (tm * 0.12 + rnd(tx, ty, 120 + k)) % 1;
    c.fillStyle = `rgba(${rgb.join(",")},${0.7 * Math.sin(u * Math.PI)})`;
    c.fillRect(x + (rnd(tx, ty, 130 + k) - 0.5) * 16 + Math.sin(tm + k) * 3, gy - 10 - u * 30, 1.2, 1.2);
  }
}

/** Every newLayer since the last map was finished (buildArt frees them). */
let layers: HTMLCanvasElement[] = [];
/** A transparent canvas the size of the map at twice the logical resolution, drawing in logical pixels. */
function newLayer(m: MapDef): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = m.tiles[0].length * T * 2; cv.height = m.tiles.length * T * 2;
  cv.getContext("2d")!.setTransform(2, 0, 0, 2, 0, 0);
  layers.push(cv);
  return cv;
}
const putLayer = (c: CanvasRenderingContext2D, layer: HTMLCanvasElement) => c.drawImage(layer, 0, 0, layer.width / 2, layer.height / 2);

/** Tall grass grows in rounded patches whose edges wander; tufts grow only inside the patch. */
function softGrassLayer(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, grass: Map<string, string>, seed: number) {
  const has = (x: number, y: number) => grass.has(`${x},${y}`);
  const f = makeField(m, has, { outside: false, amp: 0.16, seed });
  const ring = ringOf(m, has).filter(([x, y]) => { const t = tileAt(m, x, y); return t && !t.solid && !t.exit && !isWaterLook(t); });
  const colorAt = (x: number, y: number) => grass.get(`${x},${y}`) ?? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([dx, dy]) => grass.get(`${x + dx},${y + dy}`)).find(Boolean)!;
  const cells: [number, number][] = [...[...grass.keys()].map((k) => k.split(",").map(Number) as [number, number]), ...ring];
  const layer = newLayer(m), lc = layer.getContext("2d")!;
  for (const [x, y] of cells) { lc.fillStyle = shade(colorAt(x, y), -0.06); lc.fillRect(x * T, y * T, T, T); }
  if (theme === "cave" || theme === "industrial") { lc.fillStyle = "rgba(60,40,20,0.12)"; lc.fillRect(0, 0, layer.width, layer.height); }
  applyMask(layer, maskOf(m, f));
  // a darker rim just inside the patch edge gives it a little depth
  const rim = newLayer(m), rc = rim.getContext("2d")!;
  rc.fillStyle = "rgba(20,30,10,0.16)"; rc.fillRect(0, 0, rim.width, rim.height);
  applyMask(rim, maskOf(m, f, 0.5, (v) => 0.5 + Math.min(0.06, v - 0.5) - Math.max(0, v - 0.56) * 4));
  putLayer(c, layer); putLayer(c, rim);
  for (const [x, y] of cells) {
    const px = x * T, py = y * T;
    for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) {
      const bx = px + 1 + k * 8 + (r % 2) * 4 + rnd(x, y, r * 4 + k) * 5, by = py + 7 + r * 10 + rnd(x, y, 70 + r * 4 + k) * 8;
      // patches of lighter and darker growth so the field is not a regular stripe
      const tone = Math.sin(bx * 0.045 + seed) * Math.cos(by * 0.06 - seed * 0.5) * 0.08 + (rnd(x, y, 90 + r * 4 + k) - 0.5) * 0.05;
      if (f(bx, by - 2) > 0.56) tuft(c, bx, by, shade(colorAt(x, y), tone), 7 + rnd(x, y, 50 + r * 4 + k) * 2.5, NATURAL.includes(theme) && theme !== "cave" ? "#e6f08a" : null);
    }
    if (f(px + T / 2, py + T / 2) > 0.6 && (theme === "forest" || theme === "field" || theme === "shrine")) flowerSpeckles(c, px, py, T, T, seeded(x * 31 + y * 7919), 0.06 + rnd(x, y, 95) * 0.12);
  }
}

/** Moss beds spread in soft-edged mats rather than tile squares. */
function softMossLayer(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, moss: Map<string, string>, seed: number) {
  const has = (x: number, y: number) => moss.has(`${x},${y}`);
  const f = makeField(m, has, { outside: false, amp: 0.2, seed });
  const ring = ringOf(m, has).filter(([x, y]) => { const t = tileAt(m, x, y); return t && !t.solid && !t.exit; });
  const colorAt = (x: number, y: number) => moss.get(`${x},${y}`) ?? [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([dx, dy]) => moss.get(`${x + dx},${y + dy}`)).find(Boolean)!;
  const layer = newLayer(m), lc = layer.getContext("2d")!;
  for (const [x, y] of [...[...moss.keys()].map((k) => k.split(",").map(Number) as [number, number]), ...ring]) {
    drawFloor(lc, theme, colorAt(x, y), x, y, x * T, y * T); drawMoss(lc, colorAt(x, y), x, y, x * T, y * T);
  }
  applyMask(layer, maskOf(m, f));
  putLayer(c, layer);
}

/** A chasm: a pale lip, the far wall lit from above, then darkness. */
function softPitLayer(c: CanvasRenderingContext2D, m: MapDef, pits: [number, number][], seed: number) {
  const set = new Set(pits.map(([x, y]) => `${x},${y}`));
  const f = makeField(m, (x, y) => set.has(`${x},${y}`), { outside: false, amp: 0.14, seed });
  const base = tileAt(m, pits[0][0], pits[0][1])?.color ?? "#1a1614";
  const lip = newLayer(m), lc = lip.getContext("2d")!;
  lc.fillStyle = shade(base, 0.55); lc.fillRect(0, 0, lip.width, lip.height);
  applyMask(lip, maskOf(m, f, 0.42));
  putLayer(c, lip);
  const mask = maskOf(m, f, 0.5);
  const hole = newLayer(m), hc = hole.getContext("2d")!;
  hc.fillStyle = shade(base, -0.45); hc.fillRect(0, 0, hole.width, hole.height);
  applyMask(hole, mask);
  putLayer(c, hole);
  // the far wall: the top band of the hole, where the hole shifted down 14px does not reach
  const face = newLayer(m), fc = face.getContext("2d")!;
  const ys = pits.map(([, y]) => y), top = Math.min(...ys) * T - 6, bottom = (Math.max(...ys) + 1) * T;
  const gr = fc.createLinearGradient(0, top, 0, bottom);
  gr.addColorStop(0, shade(base, 0.4)); gr.addColorStop(0.35, shade(base, -0.1)); gr.addColorStop(1, shade(base, -0.4));
  fc.fillStyle = gr; fc.fillRect(0, 0, face.width / 2, face.height / 2);
  applyMask(face, mask);
  fc.save(); fc.setTransform(1, 0, 0, 1, 0, 0); fc.globalCompositeOperation = "destination-out";
  fc.drawImage(mask, 0, 28, face.width, face.height); fc.restore();
  putLayer(c, face);
}

/** Natural pools: a rounded bank of earth or stone, then the water inside it. */
function softWaterLayer(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, pools: [number, number][], seed: number) {
  const set = new Set(pools.map(([x, y]) => `${x},${y}`));
  const has = (x: number, y: number) => set.has(`${x},${y}`);
  const f = makeField(m, has, { outside: false, amp: 0.1, seed });
  const cells = [...pools, ...ringOf(m, has)];
  const waterAt = (x: number, y: number) => {
    const t = tileAt(m, x, y);
    if (isWaterLook(t)) return t!.color ?? "#3a6a9a";
    for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) { const n = tileAt(m, x + dx, y + dy); if (isWaterLook(n)) return n!.color ?? "#3a6a9a"; }
    return "#3a6a9a";
  };
  const rimCol = theme === "cave" ? "#5e554c" : "#6a5438";
  const bank = newLayer(m), bc = bank.getContext("2d")!;
  bc.fillStyle = shade(rimCol, -0.2); bc.fillRect(0, 0, bank.width, bank.height);
  for (let i = 0; i < 120; i++) { const rx = rnd(i, seed, 1) * m.tiles[0].length * T, ry = rnd(i, seed, 2) * m.tiles.length * T; ellipse(bc, rx, ry, 3, 1.6, shade(rimCol, 0.12)); }
  applyMask(bank, maskOf(m, f, 0.4));
  putLayer(c, bank);
  const pool = newLayer(m), pc = pool.getContext("2d")!;
  for (const [x, y] of cells) {
    const base = waterAt(x, y);
    pc.fillStyle = shade(base, -0.1); pc.fillRect(x * T, y * T, T, T);
    for (let i = 0; i < 2; i++) ellipse(pc, x * T + rnd(x, y, i + 300) * T, y * T + rnd(x, y, i + 310) * T, 9, 5, "rgba(0,10,30,0.10)");
  }
  // deeper toward the middle: darken where the field is high
  const deep = newLayer(m), dc = deep.getContext("2d")!;
  dc.fillStyle = "rgba(0,12,40,0.22)"; dc.fillRect(0, 0, deep.width, deep.height);
  applyMask(deep, maskOf(m, f, 0.8));
  pc.drawImage(deep, 0, 0, deep.width / 2, deep.height / 2);
  applyMask(pool, maskOf(m, f, 0.5));
  putLayer(c, pool);
  // boulders crowd the bank, half in the water, the way stones collect along a real shore
  const rand = seeded(seed * 31 + 9);
  const stone = theme === "cave" ? "#6e6874" : "#7c8088", mossCol = theme === "cave" ? undefined : "#5d8c3a";
  const xs = cells.map(([x]) => x), ys = cells.map(([, y]) => y);
  const stones: [number, number][] = [];
  for (let yy = Math.min(...ys) * T; yy < (Math.max(...ys) + 1) * T; yy += 5) for (let xx = Math.min(...xs) * T; xx < (Math.max(...xs) + 1) * T; xx += 5) {
    const v = f(xx, yy);
    if (v > 0.4 && v < 0.52 && rand() < 0.55) stones.push([xx + rand() * 3, yy + rand() * 3]);
  }
  stones.sort((p, q) => p[1] - q[1]);
  for (const [x, y] of stones) boulder(c, x, y, 3.5 + rand() * 5, stone, rand, mossCol);
}

/**
 * The map's edge: a lip of pale rock, a cliff face dropping away under it, and then nothing, so the
 * depths (drawn behind the ground by drawDepths) show through. The outline wanders like the walls.
 */
function cutLedges(cv: HTMLCanvasElement, m: MapDef, theme: Theme, voids: [number, number][], seed: number) {
  const set = new Set(voids.map(([x, y]) => `${x},${y}`));
  const f = makeField(m, (x, y) => set.has(`${x},${y}`), { outside: true, amp: 0.22, bias: -0.04, seed });
  const rock = theme === "town" ? "#6a5a50" : theme === "industrial" ? "#55525c" : theme === "cave" ? "#4a4450" : "#5a5446";
  const c = cv.getContext("2d")!;
  const hole = maskOf(m, f, 0.5);
  // the lip: a pale band just inside the ground's edge, with a little grass hanging over it
  const lip = newLayer(m), lc = lip.getContext("2d")!;
  lc.fillStyle = shade(rock, 0.35); lc.fillRect(0, 0, lip.width, lip.height);
  applyMask(lip, maskOf(m, f, 0.44));
  putLayer(c, lip);
  // the cliff face: the top band of the hole, where the hole shifted down does not reach
  const face = newLayer(m), fc = face.getContext("2d")!;
  const gr = fc.createLinearGradient(0, 0, 0, T * 1.2);
  fc.fillStyle = shade(rock, -0.1); fc.fillRect(0, 0, face.width, face.height);
  // vertical strata and cracks
  const rand = seeded(seed);
  for (let i = 0; i < m.tiles[0].length * 6; i++) {
    const x = rand() * m.tiles[0].length * T;
    fc.fillStyle = rand() < 0.5 ? shade(rock, -0.35) : shade(rock, 0.12);
    fc.fillRect(x, 0, 1 + rand() * 1.5, m.tiles.length * T);
  }
  void gr;
  applyMask(face, hole);
  fc.save(); fc.setTransform(1, 0, 0, 1, 0, 0); fc.globalCompositeOperation = "destination-out";
  // above the map counts as more drop, so no face shows along the top edge
  fc.drawImage(hole, 0, 44, face.width, face.height); fc.fillRect(0, 0, face.width, 44); fc.restore();
  // the face darkens as it drops
  const shadeL = newLayer(m), sc = shadeL.getContext("2d")!;
  sc.fillStyle = "rgba(0,0,0,0.45)"; sc.fillRect(0, 0, shadeL.width, shadeL.height);
  applyMask(shadeL, hole);
  sc.save(); sc.setTransform(1, 0, 0, 1, 0, 0); sc.globalCompositeOperation = "destination-out";
  sc.drawImage(hole, 0, 16, shadeL.width, shadeL.height); sc.fillRect(0, 0, shadeL.width, 16); sc.restore();
  fc.drawImage(shadeL, 0, 0, shadeL.width / 2, shadeL.height / 2);
  // cut the hole out of the ground, then put the face back in its top band
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "destination-out";
  c.drawImage(hole, 0, 0, cv.width, cv.height); c.restore();
  putLayer(c, face);
}

/** Natural rock or foliage walls with rounded corners and edges that wander inward a little. */
function softWallLayer(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, walls: [number, number][], seed: number) {
  const has = (x: number, y: number) => isWall(tileAt(m, x, y));
  const f = makeField(m, has, { outside: true, amp: 0.2, bias: -0.06, seed });
  const layer = newLayer(m), lc = layer.getContext("2d")!;
  for (const [x, y] of walls) drawWall(lc, m, theme, tileAt(m, x, y)!, x, y, x * T, y * T);
  const mask = maskOf(m, f);
  applyMask(layer, mask);
  // a soft contact shadow where rock meets the ground
  const sh = newLayer(m), sc = sh.getContext("2d")!;
  sc.fillStyle = "rgba(0,0,0,0.35)"; sc.fillRect(0, 0, sh.width, sh.height);
  applyMask(sh, mask);
  c.save(); c.filter = "blur(2px)"; c.drawImage(sh, 0, 3, sh.width / 2, sh.height / 2); c.restore();
  putLayer(c, layer);
}

/** The Hearthspring floor: a sunburst of inlaid stone in the middle of the hall, a flame at its heart. */
function drawMosaic(c: CanvasRenderingContext2D, m: MapDef) {
  const w = m.tiles[0].length, h = m.tiles.length;
  const cx = (w / 2) * T, cy = (h / 2 + 0.4) * T;
  c.save();
  c.globalAlpha = 0.85;
  for (let ring = 3; ring >= 1; ring--) {
    const r = ring * 10;
    c.strokeStyle = ring % 2 ? "#c9955a" : "#7a4e32"; c.lineWidth = 3;
    c.beginPath(); c.ellipse(cx, cy, r * 1.3, r * 0.85, 0, 0, Math.PI * 2); c.stroke();
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, r0 = 11, r1 = k % 2 ? 28 : 34;
    c.strokeStyle = k % 2 ? "rgba(122,78,50,0.8)" : "rgba(214,160,92,0.85)"; c.lineWidth = k % 2 ? 1.2 : 2;
    c.beginPath(); c.moveTo(cx + Math.cos(a) * r0 * 1.25, cy + Math.sin(a) * r0 * 0.8); c.lineTo(cx + Math.cos(a) * r1 * 1.25, cy + Math.sin(a) * r1 * 0.8); c.stroke();
  }
  // the flame emblem
  c.fillStyle = "#e0883a";
  c.beginPath(); c.moveTo(cx, cy - 10); c.quadraticCurveTo(cx + 8, cy - 1, cx + 4, cy + 6); c.quadraticCurveTo(cx, cy + 8, cx - 4, cy + 6); c.quadraticCurveTo(cx - 8, cy - 1, cx, cy - 10); c.fill();
  c.fillStyle = "#ffd27a";
  c.beginPath(); c.moveTo(cx, cy - 4); c.quadraticCurveTo(cx + 4, cy + 1, cx + 2, cy + 5); c.quadraticCurveTo(cx, cy + 6, cx - 2, cy + 5); c.quadraticCurveTo(cx - 4, cy + 1, cx, cy - 4); c.fill();
  c.restore();
}

// ---------------------------------------------------------------- ground tiles
function drawFloor(c: CanvasRenderingContext2D, theme: Theme, base: string, x: number, y: number, px: number, py: number) {
  c.fillStyle = base; c.fillRect(px, py, T, T);
  if (theme === "town") {
    // cobbles in staggered rows
    c.fillStyle = shade(base, -0.22); c.fillRect(px, py, T, T);
    for (let r = 0; r < 3; r++) {
      const off = (y * 3 + r) % 2 ? 5 : 0;
      for (let k = -1; k < 3; k++) {
        const sx = px + k * 11 + off, sy = py + r * 11 - 0.5;
        const cx0 = Math.max(px, sx + 0.8), cx1 = Math.min(px + T, sx + 10.2);
        if (cx1 <= cx0) continue;
        const v = (rnd(x * 7 + k, y * 5 + r, 3) - 0.5) * 0.14;
        c.fillStyle = shade(base, v); rr(c, cx0, sy + 1, cx1 - cx0, 9.4, 2.5); c.fill();
        c.fillStyle = "rgba(255,255,255,0.10)"; c.fillRect(cx0 + 1, sy + 1.6, Math.max(0, cx1 - cx0 - 2), 1);
      }
    }
    return;
  }
  if (theme === "sanctuary") {
    // big warm flagstones, two to a tile, with worn edges
    c.fillStyle = shade(base, -0.3); c.fillRect(px, py, T, T);
    const off = y % 2 ? T / 2 : 0;
    for (let k = -1; k < 2; k++) {
      const sx = px + k * T + off, x0 = Math.max(px, sx + 1), x1 = Math.min(px + T, sx + T - 1);
      if (x1 <= x0) continue;
      const v = (rnd(x * 3 + k, y, 7) - 0.5) * 0.12;
      c.fillStyle = shade(base, v); rr(c, x0, py + 1, x1 - x0, T - 2, 3); c.fill();
      c.fillStyle = "rgba(255,230,190,0.10)"; c.fillRect(x0 + 1, py + 1.5, Math.max(0, x1 - x0 - 2), 1);
    }
    return;
  }
  if (theme === "industrial") {
    c.fillStyle = shade(base, -0.18); c.fillRect(px, py + T - 1, T, 1); c.fillRect(px + T - 1, py, 1, T);
    c.fillStyle = shade(base, 0.12); c.fillRect(px, py, T, 1); c.fillRect(px, py, 1, T);
    c.fillStyle = shade(base, -0.3);
    for (const [ax, ay] of [[3, 3], [T - 4, 3], [3, T - 4], [T - 4, T - 4]]) { c.beginPath(); c.arc(px + ax, py + ay, 0.9, 0, Math.PI * 2); c.fill(); }
    if (rnd(x, y, 9) < 0.25) ellipse(c, px + 8 + rnd(x, y, 10) * 16, py + 8 + rnd(x, y, 11) * 16, 5 + rnd(x, y, 12) * 5, 3 + rnd(x, y, 13) * 3, "rgba(20,15,25,0.12)");
    return;
  }
  if (theme === "cave") {
    for (let i = 0; i < 3; i++) ellipse(c, px + rnd(x, y, i) * T, py + rnd(x, y, i + 5) * T, 6 + rnd(x, y, i + 9) * 8, 3 + rnd(x, y, i + 13) * 4, i % 2 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)");
    for (let i = 0; i < 3; i++) {
      if (rnd(x, y, 20 + i) > 0.55) continue;
      const sx = px + 3 + rnd(x, y, 30 + i) * (T - 6), sy = py + 3 + rnd(x, y, 40 + i) * (T - 6), r = 1.2 + rnd(x, y, 50 + i) * 1.6;
      ellipse(c, sx, sy + 0.8, r, r * 0.6, "rgba(0,0,0,0.25)");
      ellipse(c, sx, sy, r, r * 0.7, shade(base, 0.12));
    }
    return;
  }
  // grassy ground (forest, shrine, field): short blades and the odd flower
  for (let i = 0; i < 14; i++) {
    const bx = px + rnd(x, y, i) * T, by = py + rnd(x, y, i + 40) * T;
    c.fillStyle = i % 3 === 0 ? shade(base, 0.16) : shade(base, -0.14);
    c.fillRect(bx, by, 1, 2.5);
  }
  // broad light and dark patches so the meadow is not one flat colour
  ellipse(c, px + rnd(x, y, 60) * T, py + rnd(x, y, 61) * T, 10 + rnd(x, y, 62) * 8, 6 + rnd(x, y, 63) * 5, rnd(x, y, 64) < 0.5 ? "rgba(255,240,150,0.07)" : "rgba(10,40,20,0.08)");
  // flowers grow in drifts: a slow wave decides where they gather
  const drift = Math.max(0, Math.sin(x * 0.7 + y * 0.3) * Math.cos(y * 0.55 - x * 0.2));
  flowerSpeckles(c, px, py, T, T, seeded(x * 9173 + y * 131 + 5), 0.05 + drift * drift * 0.9);
  if (rnd(x, y, 99) < 0.1) {
    const fx = px + 6 + rnd(x, y, 98) * (T - 12), fy = py + 6 + rnd(x, y, 97) * (T - 12);
    const col = pick(["#fff4e0", "#ffd84a", "#ff9ec0", "#c8b8ff"], Math.floor(rnd(x, y, 96) * 4));
    c.fillStyle = col;
    for (const [dx, dy] of [[-1.3, 0], [1.3, 0], [0, -1.3], [0, 1.3]]) { c.beginPath(); c.arc(fx + dx, fy + dy, 1.1, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = "#e8a020"; c.beginPath(); c.arc(fx, fy, 0.8, 0, Math.PI * 2); c.fill();
  }
}

function drawTallGrass(c: CanvasRenderingContext2D, theme: Theme, base: string, x: number, y: number, px: number, py: number) {
  c.fillStyle = shade(base, -0.18); c.fillRect(px, py, T, T);
  // three rows of tufts, back to front
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < 4; k++) {
      const bx = px + 2 + k * 8 + (r % 2) * 4 + rnd(x, y, r * 4 + k) * 2, by = py + 10 + r * 9;
      tuft(c, bx, by, base, 7 + rnd(x, y, 50 + r * 4 + k) * 2);
    }
  }
  if (theme === "cave" || theme === "industrial") { c.fillStyle = "rgba(60,40,20,0.12)"; c.fillRect(px, py, T, T); }
}
/** One clump of grass blades with its base at (x, y). */
function tuft(c: CanvasRenderingContext2D, x: number, y: number, base: string, h: number, tipTint: string | null = "#e6f08a") {
  // a soft shadow at the root, then curved blades, the sunlit ones on the left, with pale tips
  ellipse(c, x + 0.5, y, 3.4, 1, "rgba(10,30,10,0.1)");
  const blades: [number, number, number][] = [[-3, -0.9, 0.02], [-1, -0.4, 0.26], [1, 0.3, 0.14], [2.6, 0.8, 0.06]];
  for (const [dx, lean, tone] of blades) {
    const col = shade(base, tone), tipX = x + dx + lean * h * 0.5, tipY = y - h * (0.75 + Math.abs(tone));
    c.fillStyle = col;
    c.beginPath(); c.moveTo(x + dx - 1.1, y); c.quadraticCurveTo(x + dx - 0.6, y - h * 0.5, tipX, tipY); c.quadraticCurveTo(x + dx + 0.6, y - h * 0.45, x + dx + 1.1, y); c.fill();
    if (tone > 0) { c.fillStyle = tipTint ? mix(col, tipTint, 0.45) : shade(col, 0.3); c.beginPath(); c.arc(tipX, tipY + 0.8, 0.7, 0, Math.PI * 2); c.fill(); }
  }
}

function drawWall(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, t: TileDef, x: number, y: number, px: number, py: number) {
  const base = t.color ?? "#555555";
  const below = tileAt(m, x, y + 1), above = tileAt(m, x, y - 1);
  const front = !isWall(below) && below !== undefined; // a visible face toward the camera
  // inside a Hearthspring the back wall stands a full tile tall under a dark timber ceiling
  const faceH = front ? (theme === "sanctuary" ? T : 20) : 0, topH = T - faceH;
  if (theme === "sanctuary" && !front) {
    c.fillStyle = "#1c1412"; c.fillRect(px, py, T, T);
    c.fillStyle = "#2c201a"; if (x % 4 === 0) c.fillRect(px + 12, py, 8, T);
    return;
  }
  if (theme === "forest" || theme === "shrine") {
    // a dense wall of foliage: overlapping leaf clumps, the ones nearer the open ground catching light
    const leafBase = mix(base, theme === "shrine" ? "#4f9a62" : "#4f9a34", 0.8);
    c.fillStyle = shade(leafBase, -0.42); c.fillRect(px, py, T, T);
    const leaf = leafRampFor(leafBase);
    const rand = seeded(x * 7349 + y * 1931 + 3);
    for (let i = 0; i < 5; i++) {
      // stratified so the clumps cover the whole tile: one per quarter, one anywhere
      const qx = i < 4 ? (i % 2) * 0.5 : 0.25, qy = i < 4 ? Math.floor(i / 2) * 0.5 : 0.25;
      const bx = px + (qx + rand() * 0.5) * T, by = py + (qy + rand() * 0.5) * (T - (front ? 10 : 0)), r = 8 + rand() * 5;
      leafClump(c, leaf, bx, by, r, front ? 0.18 : 0.02, rand, 0.9);
    }
    if (front) {
      const gr = c.createLinearGradient(0, py + T - 12, 0, py + T);
      gr.addColorStop(0, shade(base, -0.3)); gr.addColorStop(1, shade(base, -0.6));
      c.fillStyle = gr; c.fillRect(px, py + T - 10, T, 10);
      c.fillStyle = shade(base, -0.65);
      for (let i = 0; i < 3; i++) c.fillRect(px + 4 + rnd(x, y, 60 + i) * 24, py + T - 8, 2, 8);
    }
    return;
  }
  // stone: a lit top surface and, where it faces the camera, a face of blocks
  const top = theme === "cave" ? shade(base, 0.1) : shade(base, 0.18);
  c.fillStyle = top; c.fillRect(px, py, T, topH);
  if (theme === "cave") {
    for (let i = 0; i < 4; i++) ellipse(c, px + rnd(x, y, i) * T, py + rnd(x, y, i + 4) * topH, 5 + rnd(x, y, i + 8) * 6, 3 + rnd(x, y, i + 12) * 3, i % 2 ? shade(base, 0.2) : shade(base, -0.05));
  } else {
    // outdoor rock: a jumble of faceted boulders, mossy in the town where rain reaches them
    const rand = seeded(x * 5153 + y * 877 + 1);
    const n = Math.max(1, Math.round(topH / 11));
    for (let i = 0; i < n + 1; i++) boulder(c, px + 6 + rand() * (T - 12), py + 5 + rand() * Math.max(2, topH - 8), 6 + rand() * 5, shade(base, 0.15), rand, theme === "town" ? "#5d8c3a" : undefined);
  }
  if (!isWall(above)) { c.fillStyle = shade(base, 0.4); c.fillRect(px, py, T, 1.5); }
  if (!isWall(tileAt(m, x - 1, y))) { c.fillStyle = "rgba(0,0,0,0.18)"; c.fillRect(px, py, 1.5, T); }
  if (!isWall(tileAt(m, x + 1, y))) { c.fillStyle = "rgba(0,0,0,0.18)"; c.fillRect(px + T - 1.5, py, 1.5, T); }
  if (front) {
    const fy = py + topH;
    const gr = c.createLinearGradient(0, fy, 0, py + T);
    gr.addColorStop(0, shade(base, -0.15)); gr.addColorStop(1, shade(base, -0.45));
    c.fillStyle = gr; c.fillRect(px, fy, T, faceH);
    c.fillStyle = shade(base, 0.3); c.fillRect(px, fy, T, 1);
    c.fillStyle = shade(base, -0.5);
    if (theme === "cave" || theme === "town" || theme === "industrial") {
      for (let i = 0; i < 4; i++) { const sx = px + rnd(x, y, 70 + i) * T; c.fillRect(sx, fy + 2 + rnd(x, y, 80 + i) * 6, 1, 6 + rnd(x, y, 90 + i) * 8); }
    } else if (theme === "sanctuary") {
      // plastered face with a timber rail, and now and then a niche holding an ember crystal
      c.fillStyle = shade(base, 0.25); c.fillRect(px, fy, T, faceH - 9);
      c.fillStyle = shade(base, -0.45); c.fillRect(px, fy + faceH - 9, T, 9);      // wainscot
      c.fillStyle = shade(base, -0.6); c.fillRect(px, fy + faceH - 9, T, 1.2);
      c.fillStyle = shade(base, 0.05); for (let r = fy + 6; r < fy + faceH - 10; r += 6) c.fillRect(px, r, T, 0.6);
      if (x % 3 === 1) {
        c.fillStyle = shade(base, -0.55); rr(c, px + 9, fy + 4, 14, 15, 7); c.fill();
        c.fillStyle = "#ffb25a";
        c.beginPath(); c.moveTo(px + 16, fy + 7); c.lineTo(px + 19.5, fy + 12); c.lineTo(px + 16, fy + 17); c.lineTo(px + 12.5, fy + 12); c.closePath(); c.fill();
        c.fillStyle = "#fff0c0"; c.fillRect(px + 15.5, fy + 9, 1, 5);
      } else if (x % 3 === 2 && x % 2 === 0) {
        // a hanging banner with the flame mark
        c.fillStyle = "#8a2f24"; c.fillRect(px + 9, fy + 2, 14, 18);
        c.beginPath(); c.moveTo(px + 9, fy + 20); c.lineTo(px + 16, fy + 16); c.lineTo(px + 23, fy + 20); c.fill();
        c.fillStyle = "#e8b450"; c.beginPath(); c.moveTo(px + 16, fy + 5); c.quadraticCurveTo(px + 20, fy + 11, px + 16, fy + 15); c.quadraticCurveTo(px + 12, fy + 11, px + 16, fy + 5); c.fill();
      }
    } else {
      for (let r = 0; r < 3; r++) {
        const ry = fy + 1 + r * 6.5;
        c.fillRect(px, ry + 6, T, 0.8);
        const off = (r + x) % 2 ? 8 : 0;
        for (let k = off; k < T; k += 16) c.fillRect(px + k, ry, 0.8, 6.5);
      }
    }
  }
}

function drawWaterBase(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, t: TileDef, x: number, y: number, px: number, py: number) {
  const base = t.color ?? "#3a6a9a";
  c.fillStyle = shade(base, -0.1); c.fillRect(px, py, T, T);
  for (let i = 0; i < 2; i++) ellipse(c, px + rnd(x, y, i + 300) * T, py + rnd(x, y, i + 310) * T, 9, 5, "rgba(0,10,30,0.10)");
  // the rim where water meets land: a stone curb in built-up places, an earth bank elsewhere
  const isW = (dx: number, dy: number) => isWaterLook(tileAt(m, x + dx, y + dy)) || tileAt(m, x + dx, y + dy) === undefined;
  const built = theme === "town" || theme === "industrial" || theme === "sanctuary";
  const rim = theme === "sanctuary" ? "#c8a27a" : built ? "#b9ad98" : theme === "cave" ? "#5e554c" : "#6a5438";
  const rw = built ? 4 : 3;
  const edge = (rx: number, ry: number, w: number, h: number, lit: boolean) => {
    c.fillStyle = shade(rim, -0.25); c.fillRect(rx, ry, w, h);
    c.fillStyle = lit ? shade(rim, 0.15) : rim; c.fillRect(rx, ry, w - (w > h ? 0 : 1), h - (w > h ? 1 : 0));
  };
  if (!isW(0, -1)) { edge(px, py, T, rw, true); c.fillStyle = "rgba(0,0,0,0.28)"; c.fillRect(px, py + rw, T, 4); }
  if (!isW(0, 1)) edge(px, py + T - rw, T, rw, false);
  if (!isW(-1, 0)) edge(px, py, rw, T, true);
  if (!isW(1, 0)) edge(px + T - rw, py, rw, T, false);
  if (built) {
    c.fillStyle = shade(rim, -0.35);
    if (!isW(0, -1)) for (let k = 8; k < T; k += 10) c.fillRect(px + k, py, 0.8, rw);
    if (!isW(0, 1)) for (let k = 3; k < T; k += 10) c.fillRect(px + k, py + T - rw, 0.8, rw);
  }
}
function drawPit(c: CanvasRenderingContext2D, m: MapDef, t: TileDef, x: number, y: number, px: number, py: number) {
  const base = t.color ?? "#1a1614";
  c.fillStyle = shade(base, -0.4); c.fillRect(px, py, T, T);
  const isP = (dx: number, dy: number) => tileAt(m, x + dx, y + dy)?.look === "pit";
  if (!isP(0, -1)) {
    // the far wall of the hole, lit from above
    const gr = c.createLinearGradient(0, py, 0, py + 14);
    gr.addColorStop(0, shade(base, 0.45)); gr.addColorStop(1, shade(base, -0.4));
    c.fillStyle = gr; c.fillRect(px, py, T, 14);
  }
  if (!isP(-1, 0)) { c.fillStyle = shade(base, 0.15); c.fillRect(px, py, 2, T); }
  if (!isP(1, 0)) { c.fillStyle = shade(base, 0.05); c.fillRect(px + T - 2, py, 2, T); }
  if (!isP(0, 1)) { c.fillStyle = shade(base, 0.35); c.fillRect(px, py + T - 2, T, 2); }
}
function drawMoss(c: CanvasRenderingContext2D, base: string, x: number, y: number, px: number, py: number) {
  for (let i = 0; i < 5; i++) {
    const bx = px + rnd(x, y, i + 200) * T, by = py + rnd(x, y, i + 210) * T, r = 3 + rnd(x, y, i + 220) * 4;
    ellipse(c, bx, by, r, r * 0.7, shade(base, 0.12 + rnd(x, y, i + 230) * 0.1));
  }
}
function drawExitGround(c: CanvasRenderingContext2D, m: MapDef, theme: Theme, t: TileDef, x: number, y: number, px: number, py: number) {
  const base = t.color ?? "#888888";
  if (t.exit === "path") { drawFloor(c, theme, base, x, y, px, py); return; }
  if (t.exit === "door") {
    drawFloor(c, theme, m.legend["."]?.color ?? base, x, y, px, py);
    c.fillStyle = "#3a2414"; rr(c, px + 5, py + 1, T - 10, T - 1, 4); c.fill();
    c.fillStyle = "#6a4426"; rr(c, px + 7, py + 3, T - 14, T - 3, 3); c.fill();
    c.fillStyle = "#4a2e18"; c.fillRect(px + T / 2 - 0.5, py + 3, 1, T - 3);
    c.fillStyle = "#e8c070"; c.beginPath(); c.arc(px + T - 11, py + T / 2 + 2, 1.3, 0, Math.PI * 2); c.fill();
    return;
  }
  if (t.exit === "stairs") {
    for (let i = 0; i < 5; i++) {
      c.fillStyle = shade(base, -0.05 - i * 0.08); c.fillRect(px, py + i * 6.4, T, 6.4);
      c.fillStyle = shade(base, 0.25); c.fillRect(px, py + i * 6.4, T, 1);
    }
    return;
  }
  if (t.exit === "ladder") {
    c.fillStyle = "#120e10"; c.fillRect(px, py, T, T);
    c.fillStyle = shade(base, -0.1); c.fillRect(px + 7, py, 2.5, T); c.fillRect(px + T - 9.5, py, 2.5, T);
    for (let i = 0; i < 5; i++) { c.fillStyle = shade(base, 0.1); c.fillRect(px + 7, py + 3 + i * 6.4, T - 14, 2); }
    return;
  }
  // lift: a metal platform with a grate
  c.fillStyle = shade(base, -0.45); c.fillRect(px, py, T, T);
  c.fillStyle = shade(base, -0.15); c.fillRect(px + 2, py + 2, T - 4, T - 4);
  c.fillStyle = shade(base, -0.5);
  for (let i = 0; i < 6; i++) c.fillRect(px + 4, py + 5 + i * 4.2, T - 8, 1.4);
  c.fillStyle = shade(base, 0.35); c.fillRect(px + 2, py + 2, T - 4, 1);
}

// ---------------------------------------------------------------- standing things
function buildThings(m: MapDef, theme: Theme): Thing[] {
  const things: Thing[] = [];
  const w = m.tiles[0].length, h = m.tiles.length;
  const seen = new Set<string>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = tileAt(m, x, y);
    if (!t) continue;
    if (t.look === "house" && !seen.has(`${x},${y}`)) {
      // one building per connected block of house tiles
      const ch = m.tiles[y][x];
      let x1 = x; while (m.tiles[y][x1 + 1] === ch) x1++;
      let y1 = y; while (m.tiles[y1 + 1]?.[x] === ch) y1++;
      for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen.add(`${xx},${yy}`);
      const bx = x, by = y, bw = x1 - x + 1, bh = y1 - y + 1;
      things.push({ y: y1 + 1, draw: (c, ox, oy, tm) => drawBuilding(c, theme, t.color ?? "#7a5640", bx * T - ox, by * T - oy, bw * T, bh * T, strHash(`${m.id}${bx},${by}`), tm) });
    } else if (t.look === "sanctuary" && !seen.has(`${x},${y}`)) {
      // one Hearthspring per block; its door is the exit tile set into the bottom row
      const ch = m.tiles[y][x];
      let x1 = x; while (m.tiles[y][x1 + 1] === ch) x1++;
      let y1 = y; while (m.tiles[y1 + 1]?.[x] === ch) y1++;
      let door = -1;
      for (let xx = x; xx <= x1; xx++) if (tileAt(m, xx, y1)?.exit) door = xx;
      for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen.add(`${xx},${yy}`);
      const bx = x, by = y, bw = x1 - x + 1, bh = y1 - y + 1;
      things.push({ y: y1 + 1, draw: (c, ox, oy, tm) => drawSanctuary(c, t.color ?? "#b89470", bx * T - ox, by * T - oy, bw * T, bh * T, door < 0 ? bw / 2 : door - bx + 0.5, tm) });
    } else if (t.look === "counter") {
      const left = tileAt(m, x - 1, y)?.look === "counter", right = tileAt(m, x + 1, y)?.look === "counter";
      things.push({ y: y + 0.95, draw: (c, ox, oy) => drawCounter(c, t.color ?? "#6b4a33", x * T - ox, y * T - oy, left, right) });
    } else if (t.look === "lamp") {
      things.push({ y: y + 0.8, draw: (c, ox, oy, tm) => drawLamp(c, t.color ?? "#2f3a3a", x * T - ox + T / 2, y * T - oy + T - 6, x, y, tm) });
    } else if (t.look === "planter") {
      things.push({ y: y + 0.85, draw: (c, ox, oy) => drawPlanter(c, t.color ?? "#8a5a3a", x * T - ox, y * T - oy, x, y) });
    } else if (t.look === "brazier") {
      things.push({ y: y + 0.85, draw: (c, ox, oy, tm) => drawBrazier(c, t.color ?? "#8a6a4a", x * T - ox + T / 2, y * T - oy + T - 4, x, y, tm) });
    } else if (t.look === "tree" && !seen.has(`${x},${y}`)) {
      const ch = m.tiles[y][x];
      if (m.tiles[y][x + 1] === ch && m.tiles[y + 1]?.[x] === ch && m.tiles[y + 1]?.[x + 1] === ch && !seen.has(`${x + 1},${y}`)) {
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) seen.add(`${x + dx},${y + dy}`);
        things.push({ y: y + 1.9, draw: (c, ox, oy, tm) => drawTree(c, t.color ?? "#3f7a3a", (x + 1) * T - ox, (y + 2) * T - oy - 5, x, y, tm, 1.9) });
        continue;
      }
      things.push({ y: y + 0.9, draw: (c, ox, oy, tm) => drawTree(c, t.color ?? "#3f7a3a", x * T - ox + T / 2, y * T - oy + T - 3, x, y, tm) });
    } else if (t.look === "stone") {
      const isNode = m.fastTravelNode?.x === x && m.fastTravelNode?.y === y;
      things.push({ y: y + 0.85, draw: (c, ox, oy, tm) => drawStone(c, t.color ?? "#8a8a8a", x * T - ox + T / 2, y * T - oy + T - 4, isNode, x, y, tm) });
    } else if (t.look === "fall") {
      things.push({ y: y + 0.99, draw: (c, ox, oy, tm) => drawFall(c, t.color ?? "#a8dcee", x * T - ox, y * T - oy, x, y, tm) });
    } else if (t.look === "vine") {
      things.push({ y: y + 0.8, draw: (c, ox, oy, tm) => drawVines(c, t.color ?? "#2f5a2a", x * T - ox, y * T - oy, x, y, tm) });
    }
  }
  for (const p of propsOf(m)) if (!FLOOR_LOOKS.has(p.look) || p.look === "flowers") things.push({ y: p.look === "flowers" ? p.y : p.y + p.h - 0.1, draw: (c, ox, oy) => drawProp2D(c, p.prop, p.x * T - ox, p.y * T - oy) });
  return things;
}

/** Water falling out of the rock above. */
function drawFall(c: CanvasRenderingContext2D, col: string, px: number, py: number, x: number, y: number, tm: number) {
  c.fillStyle = shade(col, -0.25); c.fillRect(px, py - T * 2, T, T * 3);
  for (let i = 0; i < 9; i++) { const u = (tm * 0.9 + rnd(x, y, i)) % 1; c.fillStyle = `rgba(255,255,255,${0.25 + 0.35 * rnd(x, y, i + 20)})`; c.fillRect(px + rnd(x, y, i + 10) * (T - 2), py - T * 2 + u * T * 3, 1.6, 14); }
  for (let i = 0; i < 4; i++) ellipse(c, px + 4 + i * 8, py + T - 2 + Math.sin(tm * 5 + i) * 1.5, 6, 3, "rgba(255,255,255,0.5)");
}

function drawBuilding(c: CanvasRenderingContext2D, theme: Theme, base: string, x: number, y: number, w: number, h: number, hs: number, tm: number) {
  const cave = theme === "cave" || theme === "industrial";
  const roofCol = cave ? pick(["#5b5f6e", "#6e5446", "#4f6670"], hs) : pick(["#b4473f", "#3f6fb4", "#3f8f72", "#8f5fae", "#c27a2e"], hs);
  const wallCol = cave ? shade(base, 0.05) : mix(hexOf(shade(base, 0.55)), "#efe2c4", 0.5);
  const faceTop = y + h * 0.42, roofTop = y - 12, over = 5;
  // ground shadow
  ellipse(c, x + w / 2, y + h + 1, w / 2 + 6, 6, "rgba(0,0,0,0.25)");
  // walls
  c.fillStyle = wallCol; c.fillRect(x + 2, faceTop, w - 4, y + h - faceTop);
  if (!cave) { // timber frame
    c.fillStyle = shade(base, -0.25);
    c.fillRect(x + 2, faceTop, w - 4, 2); c.fillRect(x + 2, y + h - 3, w - 4, 3);
    for (let k = 0; k <= w / T; k++) c.fillRect(Math.min(x + w - 5, x + 2 + k * T), faceTop, 3, y + h - faceTop);
  } else {
    c.fillStyle = shade(base, -0.2);
    for (let r = faceTop + 6; r < y + h; r += 7) c.fillRect(x + 2, r, w - 4, 0.8);
  }
  // windows, lit warm, one per tile column except where the door would be
  const cols = Math.round(w / T), wy = faceTop + (y + h - faceTop) * 0.28;
  for (let k = 0; k < cols; k++) {
    const wx = x + k * T + T / 2 - 6;
    if (cols >= 3 && k === Math.floor(cols / 2)) {
      // a closed door (decoration only; these buildings have no interiors yet)
      c.fillStyle = shade(base, -0.45); rr(c, wx + 1, wy - 2, 10, y + h - wy + 1, 3); c.fill();
      c.fillStyle = shade(base, -0.2); rr(c, wx + 2.5, wy - 0.5, 7, y + h - wy - 1, 2); c.fill();
      continue;
    }
    const glow = 0.75 + 0.25 * Math.sin(tm * 1.3 + k + hs);
    c.fillStyle = shade(base, -0.4); c.fillRect(wx - 1, wy - 1, 14, 12);
    c.fillStyle = `rgba(255,${200 + Math.round(30 * glow)},120,${0.85 * glow + 0.1})`; c.fillRect(wx, wy, 12, 10);
    c.fillStyle = shade(base, -0.4); c.fillRect(wx + 5.5, wy, 1, 10); c.fillRect(wx, wy + 4.5, 12, 1);
  }
  // roof: a gable seen from the front, darker toward the eaves
  const ry1 = faceTop + 3;
  const gr = c.createLinearGradient(0, roofTop, 0, ry1);
  gr.addColorStop(0, shade(roofCol, 0.18)); gr.addColorStop(1, shade(roofCol, -0.25));
  c.fillStyle = gr;
  c.beginPath();
  c.moveTo(x - over, ry1); c.lineTo(x + 6, roofTop); c.lineTo(x + w - 6, roofTop); c.lineTo(x + w + over, ry1); c.closePath(); c.fill();
  // tile rows
  c.strokeStyle = shade(roofCol, -0.35); c.lineWidth = 1;
  for (let r = roofTop + 6; r < ry1; r += 6) {
    const k = (r - roofTop) / (ry1 - roofTop);
    c.beginPath(); c.moveTo(x + 6 - (6 + over) * k, r); c.lineTo(x + w - 6 + (6 + over) * k, r); c.stroke();
  }
  c.fillStyle = shade(roofCol, 0.4); c.fillRect(x + 6, roofTop, w - 12, 2);
  c.fillStyle = shade(roofCol, -0.5); c.fillRect(x - over, ry1, w + over * 2, 2.5);
  // chimney on some
  if (hs % 3 === 0 && !cave) {
    const cx = x + w * 0.72;
    c.fillStyle = shade(base, -0.3); c.fillRect(cx, roofTop - 8, 8, 12);
    c.fillStyle = shade(base, -0.5); c.fillRect(cx - 1, roofTop - 9, 10, 2);
    for (let i = 0; i < 3; i++) {
      const u = ((tm * 0.35 + i / 3 + (hs % 7) / 7) % 1);
      ellipse(c, cx + 4 + Math.sin(u * 6 + i) * 3, roofTop - 12 - u * 22, 3 + u * 5, 2.5 + u * 4, `rgba(230,230,235,${0.35 * (1 - u)})`);
    }
  }
  if (cave) { // a lantern by the door
    const lx = x + w - 8, ly = faceTop + 6;
    ellipse(c, lx, ly + 3, 9, 9, "rgba(255,190,90,0.18)");
    c.fillStyle = "#ffcf6a"; c.fillRect(lx - 2, ly, 4, 5);
  }
}

/**
 * A Hearthspring from outside: a domed bathhouse of warm stone over a hot spring, steam rising from
 * vents, an ember crystal on the spire, and light spilling from its arched door. `doorCol` is the
 * door's column within the building, in tiles (0.5 = the middle of the first column).
 */
function drawSanctuary(c: CanvasRenderingContext2D, base: string, x: number, y: number, w: number, h: number, doorCol: number, tm: number) {
  const stone = mix(hexOf(shade(base, 0.35)), "#f3e2c2", 0.35), dark = shade(base, -0.35);
  const baseY = y + h, faceTop = y + h * 0.3;
  ellipse(c, x + w / 2, baseY + 1, w / 2 + 8, 7, "rgba(0,0,0,0.28)");
  // plinth
  c.fillStyle = shade(base, -0.2); c.fillRect(x - 2, baseY - 6, w + 4, 6);
  c.fillStyle = shade(base, 0.15); c.fillRect(x - 2, baseY - 6, w + 4, 1.5);
  // walls, softly rounded at the corners
  const wg = c.createLinearGradient(0, faceTop, 0, baseY - 6);
  wg.addColorStop(0, stone); wg.addColorStop(1, shade(hexOf(stone), -0.18));
  c.fillStyle = wg; rr(c, x + 1, faceTop, w - 2, baseY - 6 - faceTop, 6); c.fill();
  c.fillStyle = dark; for (let r = faceTop + 9; r < baseY - 8; r += 9) c.fillRect(x + 3, r, w - 6, 0.7);
  // arched windows glowing with the spring's light
  const doorX = x + doorCol * T;
  for (let wx = x + T / 2; wx < x + w - 4; wx += T) {
    if (Math.abs(wx - doorX) < T * 0.6) continue;
    const glow = 0.7 + 0.3 * Math.sin(tm * 1.1 + wx * 0.1);
    c.fillStyle = dark; rr(c, wx - 6, faceTop + 8, 12, 16, 6); c.fill();
    c.fillStyle = `rgba(255,${190 + Math.round(40 * glow)},120,${0.9 * glow})`; rr(c, wx - 4.5, faceTop + 9.5, 9, 13, 4.5); c.fill();
    c.fillStyle = dark; c.fillRect(wx - 0.5, faceTop + 10, 1, 12);
  }
  // the door: an arch with warm light spilling onto the steps
  c.fillStyle = shade(base, -0.5); rr(c, doorX - 10, faceTop + 4, 20, baseY - faceTop - 4, 10); c.fill();
  const lg = c.createLinearGradient(0, faceTop + 6, 0, baseY);
  lg.addColorStop(0, "#ffd890"); lg.addColorStop(1, "#ff9a48");
  c.fillStyle = lg; rr(c, doorX - 7.5, faceTop + 7, 15, baseY - faceTop - 7, 7.5); c.fill();
  const pulse = 0.18 + 0.06 * Math.sin(tm * 2);
  ellipse(c, doorX, baseY + 4, 16, 6, `rgba(255,190,110,${pulse})`);
  c.fillStyle = shade(base, 0.25); c.fillRect(doorX - 12, baseY - 2, 24, 2); // the step
  // a banner with the flame mark beside the door
  const bx = doorX + 13;
  if (bx + 6 < x + w) {
    c.fillStyle = "#9a3a2a"; c.fillRect(bx, faceTop + 6, 7, 16);
    c.beginPath(); c.moveTo(bx, faceTop + 22); c.lineTo(bx + 3.5, faceTop + 19); c.lineTo(bx + 7, faceTop + 22); c.fill();
    c.fillStyle = "#ffcf6a"; c.beginPath(); c.moveTo(bx + 3.5, faceTop + 9); c.quadraticCurveTo(bx + 6, faceTop + 14, bx + 3.5, faceTop + 17); c.quadraticCurveTo(bx + 1, faceTop + 14, bx + 3.5, faceTop + 9); c.fill();
  }
  // the dome
  const domeR = w * 0.42, domeCy = faceTop + 2;
  const dg = c.createLinearGradient(0, domeCy - domeR * 0.75, 0, domeCy);
  dg.addColorStop(0, "#7fc4b0"); dg.addColorStop(1, "#3f7f74");
  c.fillStyle = dg; c.beginPath(); c.ellipse(x + w / 2, domeCy, domeR, domeR * 0.75, 0, Math.PI, 0); c.fill();
  c.strokeStyle = "rgba(20,60,55,0.5)"; c.lineWidth = 1;
  for (let k = 1; k < 6; k++) { const a = Math.PI + (k / 6) * Math.PI; c.beginPath(); c.moveTo(x + w / 2, domeCy - domeR * 0.75); c.quadraticCurveTo(x + w / 2 + Math.cos(a) * domeR * 0.7, domeCy - domeR * 0.45, x + w / 2 + Math.cos(a) * domeR, domeCy); c.stroke(); }
  c.fillStyle = "rgba(255,255,255,0.25)"; c.beginPath(); c.ellipse(x + w / 2 - domeR * 0.35, domeCy - domeR * 0.45, domeR * 0.22, domeR * 0.12, -0.4, 0, Math.PI * 2); c.fill();
  // cornice where the dome meets the walls
  c.fillStyle = shade(base, -0.1); c.fillRect(x - 3, domeCy - 1, w + 6, 4);
  c.fillStyle = shade(base, 0.3); c.fillRect(x - 3, domeCy - 1, w + 6, 1);
  // spire and ember crystal
  const sx = x + w / 2, sTop = domeCy - domeR * 0.75;
  c.fillStyle = "#5a4a3a"; c.fillRect(sx - 1.5, sTop - 10, 3, 11);
  const p = 0.5 + 0.5 * Math.sin(tm * 2.3);
  ellipse(c, sx, sTop - 16, 14 + p * 4, 14 + p * 4, `rgba(255,170,80,${0.12 + 0.1 * p})`);
  c.fillStyle = "#ff9a3a"; c.beginPath(); c.moveTo(sx, sTop - 24); c.lineTo(sx + 5, sTop - 16); c.lineTo(sx, sTop - 9); c.lineTo(sx - 5, sTop - 16); c.closePath(); c.fill();
  c.fillStyle = "#ffe6a0"; c.beginPath(); c.moveTo(sx, sTop - 22); c.lineTo(sx + 2, sTop - 16); c.lineTo(sx, sTop - 12); c.closePath(); c.fill();
  // steam from vents on either side of the dome
  for (const vx of [x + 6, x + w - 6]) {
    c.fillStyle = shade(base, -0.3); c.fillRect(vx - 3, domeCy - 5, 6, 5);
    for (let i = 0; i < 3; i++) {
      const u = (tm * 0.3 + i / 3 + vx * 0.01) % 1;
      ellipse(c, vx + Math.sin(u * 6 + i) * 4, domeCy - 8 - u * 28, 3 + u * 6, 2.5 + u * 5, `rgba(245,245,250,${0.38 * (1 - u)})`);
    }
  }
}

/** A long desk of dark wood with a brass rail; neighbours join into one counter. */
function drawCounter(c: CanvasRenderingContext2D, base: string, px: number, py: number, left: boolean, right: boolean) {
  const topY = py + 6, frontY = py + 16;
  ellipse(c, px + T / 2, py + T, 18, 3, "rgba(0,0,0,0.25)");
  c.fillStyle = shade(base, -0.25); c.fillRect(px + (left ? 0 : 2), frontY, T - (left ? 0 : 2) - (right ? 0 : 2), py + T - 1 - frontY);
  c.fillStyle = shade(base, -0.45);
  c.fillRect(px + T / 2 - 0.5, frontY + 2, 1, py + T - frontY - 4); // panel seams
  c.fillStyle = shade(base, 0.15); c.fillRect(px + (left ? 0 : 1), topY, T - (left ? 0 : 1) - (right ? 0 : 1), frontY - topY);
  c.fillStyle = shade(base, 0.35); c.fillRect(px + (left ? 0 : 1), topY, T - (left ? 0 : 1) - (right ? 0 : 1), 1.2);
  c.fillStyle = "#d9b25a"; c.fillRect(px + (left ? 0 : 2), frontY + 1, T - (left ? 0 : 2) - (right ? 0 : 2), 1.2); // brass rail
}

/** A stone bowl on a pedestal holding a fire that never goes out. */
/** A wrought-iron lamp post with a teal glass lantern, lit day and night. */
function drawLamp(c: CanvasRenderingContext2D, iron: string, cx: number, gy: number, x: number, y: number, tm: number) {
  ellipse(c, cx + 2, gy, 7, 2.4, "rgba(0,0,0,0.3)");
  c.fillStyle = shade(iron, -0.3); c.fillRect(cx - 4, gy - 3, 8, 3);
  c.fillStyle = iron; c.fillRect(cx - 1.2, gy - 40, 2.4, 38);
  c.fillStyle = shade(iron, 0.25); c.fillRect(cx - 1.2, gy - 40, 0.8, 38);
  // a curled arm and the lantern hanging from it
  c.strokeStyle = iron; c.lineWidth = 1.4;
  c.beginPath(); c.moveTo(cx, gy - 38); c.quadraticCurveTo(cx + 2, gy - 46, cx + 7, gy - 44); c.stroke();
  const lx = cx + 7, ly = gy - 40, f = 0.85 + 0.15 * Math.sin(tm * 3 + x * 2 + y);
  c.fillStyle = shade(iron, -0.2); c.beginPath(); c.moveTo(lx - 4.5, ly - 2); c.lineTo(lx, ly - 5.5); c.lineTo(lx + 4.5, ly - 2); c.closePath(); c.fill();
  c.fillStyle = `rgba(150,240,225,${0.85 * f})`; c.fillRect(lx - 3, ly - 2, 6, 6);
  c.fillStyle = `rgba(240,255,250,${f})`; c.fillRect(lx - 1, ly - 0.5, 2, 3);
  c.fillStyle = shade(iron, -0.2); c.fillRect(lx - 3.5, ly + 4, 7, 1.4);
}

/** A stone planter spilling over with flowers. */
function drawPlanter(c: CanvasRenderingContext2D, base: string, px: number, py: number, x: number, y: number) {
  ellipse(c, px + T / 2 + 2, py + T - 3, 15, 3.5, "rgba(0,0,0,0.28)");
  c.fillStyle = shade(base, -0.25); rr(c, px + 3, py + 14, T - 6, 15, 3); c.fill();
  c.fillStyle = base; rr(c, px + 3, py + 12, T - 6, 8, 3); c.fill();
  c.fillStyle = shade(base, 0.2); c.fillRect(px + 5, py + 13, T - 10, 1.2);
  const rand = seeded(x * 977 + y * 31);
  leafClump(c, leafRampFor("#4f9a34"), px + 10, py + 10, 7, 0.1, rand, 0.9);
  leafClump(c, leafRampFor("#4f9a34"), px + 22, py + 10, 7, 0.1, rand, 0.9);
  const cols = ["#ff6a8a", "#ffd84a", "#fff4e0", "#c890ff"], col = cols[(x * 3 + y) % cols.length];
  for (let i = 0; i < 9; i++) {
    const fx = px + 5 + rand() * (T - 10), fy = py + 4 + rand() * 9;
    c.fillStyle = col; c.beginPath(); c.arc(fx, fy, 1.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(255,255,255,0.6)"; c.fillRect(fx - 0.6, fy - 0.8, 0.8, 0.8);
  }
}

function drawBrazier(c: CanvasRenderingContext2D, base: string, cx: number, gy: number, x: number, y: number, tm: number) {
  ellipse(c, cx, gy, 11, 3.5, "rgba(0,0,0,0.3)");
  c.save(); c.globalCompositeOperation = "lighter";
  const f = 0.8 + 0.2 * Math.sin(tm * 9 + x * 3) * Math.sin(tm * 5.3 + y);
  const g = c.createRadialGradient(cx, gy - 20, 2, cx, gy - 20, 46);
  g.addColorStop(0, `rgba(255,170,80,${0.35 * f})`); g.addColorStop(1, "rgba(255,120,40,0)");
  c.fillStyle = g; c.fillRect(cx - 46, gy - 66, 92, 92);
  c.restore();
  c.fillStyle = shade(base, -0.2); c.fillRect(cx - 3, gy - 14, 6, 14);
  c.fillStyle = shade(base, -0.4); c.fillRect(cx - 6, gy - 3, 12, 3);
  c.fillStyle = shade(base, 0.1); c.beginPath(); c.ellipse(cx, gy - 15, 9, 4, 0, 0, Math.PI); c.fill();
  c.fillStyle = shade(base, -0.35); c.beginPath(); c.ellipse(cx, gy - 15, 9, 2.5, 0, 0, Math.PI * 2); c.fill();
  // flames: three tongues that flicker at their own pace
  for (let i = 0; i < 3; i++) {
    const hgt = 10 + 4 * Math.sin(tm * (7 + i * 2.3) + x + i), fx = cx - 4 + i * 4;
    c.fillStyle = i === 1 ? "#ffb347" : "#ff7a2a";
    c.beginPath(); c.moveTo(fx - 3, gy - 15); c.quadraticCurveTo(fx - 2, gy - 15 - hgt * 0.6, fx + Math.sin(tm * 6 + i) * 1.5, gy - 15 - hgt); c.quadraticCurveTo(fx + 2, gy - 15 - hgt * 0.6, fx + 3, gy - 15); c.fill();
  }
  c.fillStyle = "#fff0b0"; c.beginPath(); c.ellipse(cx, gy - 18, 2.5, 4 + Math.sin(tm * 8) * 1, 0, 0, Math.PI * 2); c.fill();
}

function drawTree(c: CanvasRenderingContext2D, base: string, cx: number, gy: number, x: number, y: number, tm: number, k = 1) {
  const tr = treeSprite(base, Math.floor(rnd(x, y, 77) * 6));
  const s = k * 0.82; // the sprite is drawn a little under a tile and a half wide at k = 1
  ellipse(c, cx + 3 * s, gy, 17 * s, 5 * s, "rgba(10,20,10,0.32)");
  // the canopy leans with the breeze: a shear about the ground point
  const sway = Math.sin(tm * 0.8 + x * 0.7 + y) * 0.025;
  c.save(); c.transform(1, 0, -sway, 1, sway * gy, 0);
  c.drawImage(tr.cv, cx - tr.ax * s, gy - tr.ay * s, tr.cv.width / 2 * s, tr.cv.height / 2 * s);
  c.restore();
}

function drawStone(c: CanvasRenderingContext2D, base: string, cx: number, gy: number, isNode: boolean, x: number, y: number, tm: number) {
  ellipse(c, cx, gy, 13, 4, "rgba(0,0,0,0.3)");
  const w = 20, h = isNode ? 40 : 26;
  const left = cx - w / 2, top = gy - h;
  c.fillStyle = shade(base, -0.25); rr(c, left, top, w, h, 6); c.fill();
  c.fillStyle = shade(base, 0.05); rr(c, left, top, w - 5, h - 2, 6); c.fill();
  c.fillStyle = shade(base, 0.3); c.fillRect(left + 3, top + 3, 2, h - 9);
  if (isNode) {
    // waystone runes pulse
    const p = 0.5 + 0.5 * Math.sin(tm * 2.2);
    ellipse(c, cx, top + h * 0.45, 16, 20, `rgba(120,220,255,${0.08 + 0.1 * p})`);
    c.strokeStyle = `rgba(150,235,255,${0.55 + 0.4 * p})`; c.lineWidth = 1.4;
    c.beginPath(); c.moveTo(cx - 3, top + 9); c.lineTo(cx + 2, top + 15); c.lineTo(cx - 3, top + 21); c.lineTo(cx + 2, top + 27); c.stroke();
    c.beginPath(); c.arc(cx - 0.5, top + 33, 2.5, 0, Math.PI * 2); c.stroke();
  } else {
    c.strokeStyle = shade(base, -0.35); c.lineWidth = 0.8;
    c.beginPath(); c.moveTo(left + 6, top + 8 + rnd(x, y, 1) * 6); c.lineTo(left + 12, top + 14 + rnd(x, y, 2) * 6); c.stroke();
  }
}

function drawVines(c: CanvasRenderingContext2D, base: string, px: number, py: number, x: number, y: number, tm: number) {
  ellipse(c, px + T / 2, py + T - 3, 16, 4, "rgba(0,0,0,0.28)");
  for (let s = 0; s < 4; s++) {
    const sx = px + 5 + s * 7.5, ph = rnd(x, y, s) * 6;
    c.strokeStyle = shade(base, s % 2 ? -0.25 : 0.05); c.lineWidth = 2.6;
    c.beginPath();
    for (let k = 0; k <= 12; k++) {
      const yy = py + T - 2 - k * 3.2, xx = sx + Math.sin(k * 0.8 + ph + tm * 0.6) * 2.2;
      k ? c.lineTo(xx, yy) : c.moveTo(xx, yy);
    }
    c.stroke();
    for (let k = 2; k < 12; k += 3) {
      const yy = py + T - 2 - k * 3.2, xx = sx + Math.sin(k * 0.8 + ph + tm * 0.6) * 2.2;
      ellipse(c, xx + (k % 2 ? 3 : -3), yy, 3, 1.6, shade(base, 0.25));
      c.fillStyle = "#d8d0b8"; c.fillRect(xx + (k % 2 ? -2.5 : 1.5), yy + 1, 1, 1); // thorns
    }
  }
}

// ---------------------------------------------------------------- people and objects
export { outfitFor, PLAYER_OUTFIT, drawPerson, type Outfit, type OutfitSpec } from "./people";

/** 0 down, 1 left, 2 right, 3 up, from a heading in radians (0 = right). */
export function dir4(heading: number): number {
  const cx = Math.cos(heading), sy = Math.sin(heading);
  if (Math.abs(cx) > Math.abs(sy) * 1.05) return cx > 0 ? 2 : 1;
  return sy > 0 ? 0 : 3;
}

/**
 * A trader's towering pack: a wooden frame stacked with bundles and a lantern on a pole. Drawn
 * behind the body (or in front when they face away).
 */
export function drawTraderPack(c: CanvasRenderingContext2D, x: number, fy: number, dir: number, t: number) {
  const top = fy - 44, side = dir === 1 || dir === 2, sgn = dir === 1 ? 1 : -1;
  const px = side ? x + sgn * 7 : x;
  c.strokeStyle = "rgba(24,18,26,0.9)"; c.lineWidth = 1;
  c.fillStyle = "#6a4a2a"; c.fillRect(px - 9, top + 8, 18, 24); c.strokeRect(px - 9, top + 8, 18, 24);
  c.fillStyle = "#8a3a2a"; rr(c, px - 10, top + 2, 20, 9, 3); c.fill(); c.stroke();
  c.fillStyle = "#3a6a6a"; rr(c, px - 7, top - 5, 14, 8, 3); c.fill(); c.stroke();
  c.fillStyle = "#c8a050"; c.fillRect(px - 9, top + 18, 18, 2);
  // lantern on a pole
  const lx = px + (side ? sgn * 3 : 11), sway = Math.sin(t * 2) * 1.2;
  c.fillStyle = "#4a3420"; c.fillRect(lx - 0.6, top - 10, 1.2, 14);
  ellipse(c, lx + sway, top - 8, 7, 7, `rgba(255,200,110,${0.22 + 0.08 * Math.sin(t * 5)})`);
  c.fillStyle = "#ffd27a"; c.fillRect(lx - 2 + sway, top - 11, 4, 5);
}

/** Grass blades in front of the feet of whoever stands in tall grass. */
export function drawGrassOver(c: CanvasRenderingContext2D, x: number, fy: number, base: string, t: number) {
  for (let k = -2; k <= 2; k++) tuft(c, x + k * 4.2 + Math.sin(t * 3 + k) * 0.4, fy + 2, base, 7 + (k & 1) * 2);
}

export function drawObjectNpc(c: CanvasRenderingContext2D, look: NonNullable<NpcDef["look"]>, x: number, fy: number, base: string, t: number, sprites: SpriteCache, spriteId?: string) {
  switch (look) {
    case "box": {
      ellipse(c, x, fy, 11, 3.5, "rgba(0,0,0,0.3)");
      c.fillStyle = "#8a5a32"; c.fillRect(x - 10, fy - 16, 20, 16);
      c.fillStyle = "#6a4224"; c.fillRect(x - 10, fy - 16, 20, 3); c.fillRect(x - 10, fy - 9, 20, 1.5);
      c.fillStyle = "#2a1a10"; c.beginPath(); c.arc(x, fy - 11, 3, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#b8844e"; c.fillRect(x - 10, fy - 16, 20, 1);
      return;
    }
    case "sparkle": {
      const p = (Math.sin(t * 4) + 1) / 2;
      ellipse(c, x, fy - 2, 5, 2, "rgba(0,0,0,0.2)");
      c.fillStyle = `rgba(255,250,210,${0.5 + 0.5 * p})`;
      const r = 3 + p * 3;
      c.beginPath(); c.moveTo(x, fy - 6 - r); c.lineTo(x + 1.2, fy - 6 - 1.2); c.lineTo(x + r, fy - 6); c.lineTo(x + 1.2, fy - 4.8); c.lineTo(x, fy - 6 + r); c.lineTo(x - 1.2, fy - 4.8); c.lineTo(x - r, fy - 6); c.lineTo(x - 1.2, fy - 7.2); c.closePath(); c.fill();
      return;
    }
    case "vines": { drawVines(c, base, x - T / 2, fy - T + 3, Math.round(x), Math.round(fy), t); return; }
    case "flower": {
      const p = (Math.sin(t * 2 + x) + 1) / 2;
      ellipse(c, x, fy, 7, 2.5, "rgba(0,0,0,0.25)");
      ellipse(c, x, fy - 14, 12 + p * 3, 12 + p * 3, `rgba(255,240,170,${0.12 + 0.12 * p})`);
      c.strokeStyle = "#3a6a2a"; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x, fy); c.quadraticCurveTo(x - 3, fy - 7, x, fy - 13); c.stroke();
      ellipse(c, x - 3, fy - 6, 3, 1.4, "#4a8a3a");
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + t * 0.3; ellipse(c, x + Math.cos(a) * 3.2, fy - 14 + Math.sin(a) * 3.2, 2.6, 2.6, shade("#ffe08a", 0.2 * p)); }
      ellipse(c, x, fy - 14, 2, 2, "#e89a2a");
      return;
    }
    case "creature": {
      if (spriteId) { sprites.drawStanding(c, spriteId, "front", x, fy, 30); return; }
      const p = (Math.sin(t * 1.7) + 1) / 2;
      ellipse(c, x, fy, 10, 3, "rgba(0,0,0,0.3)");
      ellipse(c, x, fy - 10 - p, 10, 9, `rgba(${rgb(base).join(",")},0.85)`);
      ellipse(c, x, fy - 10 - p, 14 + p * 2, 13 + p * 2, `rgba(${rgb(base).join(",")},0.18)`);
      c.fillStyle = "#fff6c0"; c.fillRect(x - 4, fy - 12 - p, 2, 2); c.fillRect(x + 2, fy - 12 - p, 2, 2);
      return;
    }
  }
}

// ---------------------------------------------------------------- the renderer
/**
 * Something drawn among the standing things. (wx, wy) is where it touches the ground, in world
 * pixels; the 3D view uses it to stand the figure up as a card. `top` draws it over everything.
 */
export interface FigureDraw { y: number; draw: (c: CanvasRenderingContext2D) => void; wx?: number; wy?: number; top?: boolean }

const depthsOf = new WeakMap<MapDef, boolean>();
/** Whether the map has ledges with a drop below them. */
export function hasDepths(m: MapDef): boolean {
  let d = depthsOf.get(m);
  if (d === undefined) { d = m.tiles.some((row) => [...row].some((ch) => m.legend[ch]?.look === "ledge")); depthsOf.set(m, d); }
  return d;
}
/** The painted ground of a map without walls, cast shadows or ledge cuts: the 3D view builds those itself. */
export function groundFor3D(m: MapDef): HTMLCanvasElement { return buildArt(m, true).ground; }
interface Mote { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number }
type Drift = NonNullable<MapMood["drift"]>;
/** What drifts through a theme's air when the map's mood doesn't say. */
const DRIFT: Record<Theme, Drift> = { cave: "dust", town: "none", industrial: "steam", forest: "leaves", shrine: "fireflies", field: "fireflies", sanctuary: "sparks" };
interface Speck { n: number; life: number; vx: number; vy: number; wild: number; sway: number; near: number; draw: (c: CanvasRenderingContext2D, p: Mote, a: number, t: number) => void }
const glowDot = (c: CanvasRenderingContext2D, p: Mote, r: number, halo: string, core: string) => { ellipse(c, p.x, p.y, r * 3, r * 3, halo); ellipse(c, p.x, p.y, r, r, core); };
const flake = (c: CanvasRenderingContext2D, p: Mote, w: number, h: number, turn: number, col: string) => { c.fillStyle = col; c.save(); c.translate(p.x, p.y); c.rotate(turn); c.fillRect(-w / 2, -h / 2, w, h); c.restore(); };
const SPECKS: Record<Drift, Speck> = {
  none: { n: 0, life: 5, vx: 0, vy: 0, wild: 0, sway: 0, near: 1, draw: () => {} },
  dust: { n: 16, life: 7, vx: 0, vy: -3, wild: 8, sway: 4, near: 1, draw: (c, p, a) => ellipse(c, p.x, p.y, p.size * 0.7, p.size * 0.7, `rgba(255,230,190,${0.5 * a})`) },
  leaves: { n: 16, life: 7, vx: 0, vy: 14, wild: 8, sway: 8, near: 1.05, draw: (c, p, a, t) => flake(c, p, 4, 2, t * 2 + p.max, `rgba(214,170,70,${0.8 * a})`) },
  steam: { n: 10, life: 6, vx: 2, vy: -16, wild: 8, sway: 4, near: 1, draw: (c, p, a) => ellipse(c, p.x, p.y, 3 + p.size * 3, 2 + p.size * 2, `rgba(220,225,235,${0.16 * a})`) },
  sparks: { n: 16, life: 6, vx: 0, vy: -5, wild: 8, sway: 4, near: 1, draw: (c, p, a) => glowDot(c, p, p.size * 0.7, `rgba(255,140,60,${0.2 * a})`, `rgba(255,220,150,${0.95 * a})`) },
  fireflies: { n: 16, life: 7, vx: 0, vy: -3, wild: 10, sway: 6, near: 1, draw: (c, p, a) => glowDot(c, p, p.size * 0.9, `rgba(190,255,170,${0.18 * a})`, `rgba(235,255,210,${0.9 * a})`) },
  embers: { n: 34, life: 4, vx: 6, vy: -34, wild: 18, sway: 12, near: 1.1, draw: (c, p, a) => glowDot(c, p, p.size * 0.8, `rgba(255,110,30,${0.25 * a})`, `rgba(255,${Math.round(150 + 80 * a)},90,${a})`) },
  snow: { n: 70, life: 9, vx: -8, vy: 26, wild: 8, sway: 10, near: 1.15, draw: (c, p, a) => ellipse(c, p.x, p.y, 0.6 + p.size * 0.9, 0.6 + p.size * 0.9, `rgba(245,250,255,${0.85 * Math.min(1, a * 3)})`) },
  ash: { n: 46, life: 9, vx: 5, vy: 15, wild: 8, sway: 9, near: 1.1, draw: (c, p, a, t) => flake(c, p, 1 + p.size * 1.6, 1 + p.size, t + p.max * 3, `rgba(${p.size > 1.1 ? "70,64,64" : "196,186,180"},${0.7 * Math.min(1, a * 2)})`) },
  spores: { n: 30, life: 8, vx: 3, vy: -5, wild: 9, sway: 8, near: 1, draw: (c, p, a) => glowDot(c, p, p.size * 0.9, `rgba(190,120,255,${0.16 * a})`, `rgba(${p.size > 1 ? "210,255,140" : "226,190,255"},${0.8 * a})`) },
  petals: { n: 30, life: 9, vx: 12, vy: 16, wild: 10, sway: 14, near: 1.1, draw: (c, p, a, t) => flake(c, p, 3.4, 2, t * 1.7 + p.max * 2, `rgba(${p.size > 1 ? "255,190,214" : "255,224,232"},${0.85 * Math.min(1, a * 2)})`) },
  bubbles: { n: 22, life: 6, vx: 0, vy: -18, wild: 5, sway: 7, near: 1, draw: (c, p, a) => { const r = 1 + p.size * 1.6; c.strokeStyle = `rgba(190,244,255,${0.6 * a})`; c.lineWidth = 0.7; c.beginPath(); c.arc(p.x, p.y, r, 0, Math.PI * 2); c.stroke(); c.fillStyle = `rgba(255,255,255,${0.7 * a})`; c.fillRect(p.x - r * 0.5, p.y - r * 0.5, 1, 1); } },
  wisps: { n: 9, life: 9, vx: 2, vy: -4, wild: 14, sway: 16, near: 1, draw: (c, p, a, t) => { const r = 2 + p.size * 1.6 + Math.sin(t * 5 + p.max) * 0.5; ellipse(c, p.x, p.y, r * 4, r * 4, `rgba(120,150,255,${0.10 * a})`); ellipse(c, p.x, p.y, r * 1.8, r * 2.2, `rgba(150,190,255,${0.3 * a})`); ellipse(c, p.x, p.y + 0.6, r * 0.8, r, `rgba(240,248,255,${0.85 * a})`); } },
  rain: { n: 80, life: 3, vx: -26, vy: 300, wild: 6, sway: 0, near: 1.2, draw: (c, p) => { c.strokeStyle = "rgba(190,214,235,0.34)"; c.lineWidth = 0.8; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + 1.4, p.y - 9 - p.size * 5); c.stroke(); } },
  stars: { n: 40, life: 6, vx: 0, vy: 0, wild: 0, sway: 1, near: 0.6, draw: (c, p, a, t) => { const r = p.size * (1 + 0.4 * Math.sin(t * 3 + p.max * 9)); c.fillStyle = `rgba(${p.size > 1.1 ? "255,236,190" : "206,222,255"},${0.9 * a})`; c.fillRect(p.x - r * 1.6, p.y - 0.4, r * 3.2, 0.8); c.fillRect(p.x - 0.4, p.y - r * 1.6, 0.8, r * 3.2); } },
};
const shafts = new WeakMap<MapDef, ReturnType<typeof mapShafts>>();
const shaftsOf = (m: MapDef) => { let s = shafts.get(m); if (!s) { s = mapShafts(m, themeOf(m)); shafts.set(m, s); } return s; };

export class OverworldRenderer {
  /** Painted maps for the 2D view, oldest first; only the last two are kept, they are large. */
  private arts = new Map<MapDef, MapArt>();
  private motes: Mote[] = [];
  private driftKind: Drift | null = null;
  private lastCam: { x: number; y: number } | null = null;
  private small: HTMLCanvasElement | null = null;
  private lighting = new Lighting();
  /** The map and camera of the last drawWorld, for the lighting pass that follows it. */
  private view: { a: MapArt | null; camX: number; camY: number } | null = null;
  constructor(private sprites: SpriteCache) {}

  art(m: MapDef): MapArt {
    let a = this.arts.get(m);
    if (!a) {
      a = buildArt(m);
      this.arts.set(m, a);
      for (const [id, old] of this.arts) if (this.arts.size > 2) { old.ground.width = old.ground.height = 0; this.arts.delete(id); }
    }
    return a;
  }

  /** For the 3D view, which lights the scene itself: the camera the atmosphere's dapple follows. */
  useView(camX: number, camY: number) { this.view = { a: null, camX, camY }; }

  /** Ground, then standing things and figures sorted by where they meet the ground, then water and exits animation. */
  drawWorld(c: CanvasRenderingContext2D, m: MapDef, camX: number, camY: number, vw: number, vh: number, t: number, figures: FigureDraw[]) {
    const a = this.art(m);
    this.view = { a, camX, camY };
    c.imageSmoothingEnabled = false;
    if (a.hasDepths) drawDepths(c, themeOf(m), camX, camY, vw, vh, t);
    else { c.fillStyle = "#0b0a10"; c.fillRect(0, 0, vw, vh); }
    c.drawImage(a.ground, -camX, -camY, a.ground.width / 2, a.ground.height / 2);
    const x0 = Math.floor(camX / T) - 1, x1 = Math.ceil((camX + vw) / T) + 1, y0 = Math.floor(camY / T) - 1, y1 = Math.ceil((camY + vh) / T) + 2;
    const inView = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    for (const [x, y] of a.water) if (inView(x, y)) this.waterFx(c, m, x, y, x * T - camX, y * T - camY, t);
    for (const [x, y] of a.exits) if (inView(x, y)) this.exitFx(c, m, x, y, x * T - camX, y * T - camY, t);
    if (m.fastTravelNode && tileAt(m, m.fastTravelNode.x, m.fastTravelNode.y)?.look !== "stone") {
      const f = m.fastTravelNode, fx = (f.x + 0.5) * T - camX, fy = (f.y + 0.5) * T - camY, p = (Math.sin(t * 2) + 1) / 2;
      c.strokeStyle = `rgba(255,220,120,${0.45 + 0.35 * p})`; c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(fx, fy + 4, 11, 5, 0, 0, Math.PI * 2); c.stroke();
      c.beginPath(); c.ellipse(fx, fy + 4, 6 + p * 3, 2.5 + p, 0, 0, Math.PI * 2); c.stroke();
    }
    const list: FigureDraw[] = [...figures];
    for (const th of a.things) {
      list.push({ y: th.y, draw: (cc) => th.draw(cc, camX, camY, t) });
    }
    list.sort((p, q) => p.y - q.y);
    // things entirely off screen are skipped by the canvas clip; the list is small
    for (const f of list) f.draw(c);
  }

  private waterFx(c: CanvasRenderingContext2D, m: MapDef, x: number, y: number, sx: number, sy: number, t: number) {
    const base = tileAt(m, x, y)?.color ?? "#3a6a9a";
    c.fillStyle = shade(base, 0.3);
    for (let i = 0; i < 3; i++) {
      const ph = Math.sin(t * 1.4 + x * 0.9 + y * 1.3 + i * 2.1);
      const lx = sx + 3 + ((i * 11 + x * 5) % 18) + ph * 2.5, ly = sy + 9 + i * 8 + Math.cos(t + i + x) * 1.2;
      c.globalAlpha = 0.45 + 0.35 * ph; c.fillRect(lx, ly, 8, 1.4); c.fillRect(lx + 2, ly - 1.2, 4, 1.2);
    }
    c.globalAlpha = 1;
    // glints: sun catching the ripples, each flashing briefly
    for (let i = 0; i < 3; i++) {
      const ph = Math.sin(t * (1.6 + rnd(x, y, 600 + i)) + rnd(x, y, 610 + i) * 20);
      if (ph < 0.75) continue;
      const a = (ph - 0.75) * 4, gx = sx + rnd(x, y, 620 + i) * T, gy = sy + rnd(x, y, 630 + i) * T;
      c.fillStyle = `rgba(255,255,240,${0.9 * a})`; c.fillRect(gx - 1.5, gy, 3, 0.8); c.fillRect(gx - 0.4, gy - 1, 0.8, 2.8);
    }
    const isW = (dx: number, dy: number) => isWaterLook(tileAt(m, x + dx, y + dy));
    if (tileAt(m, x, y)?.look === "spring") {
      // warm light from below, and steam curling up off the surface
      const glow = 0.14 + 0.06 * Math.sin(t * 1.7 + x + y * 2);
      c.save(); c.globalCompositeOperation = "lighter";
      c.fillStyle = `rgba(90,200,190,${glow})`; c.fillRect(sx, sy, T, T);
      c.restore();
      // steam: thin curls that rise, widen and fade
      c.lineWidth = 1.6; c.lineCap = "round";
      for (let i = 0; i < 2; i++) {
        const u = (t * 0.22 + rnd(x, y, 500 + i)) % 1, bx = sx + 6 + rnd(x, y, 510 + i) * 20;
        c.strokeStyle = `rgba(250,252,255,${0.3 * Math.sin(u * Math.PI)})`;
        c.beginPath();
        for (let k = 0; k <= 6; k++) { const yy = sy + 20 - u * 26 - k * 2.5, xx = bx + Math.sin(k * 0.9 + t * 2 + i) * (1.5 + u * 3); k ? c.lineTo(xx, yy) : c.moveTo(xx, yy); }
        c.stroke();
      }
    }
    // a soft ripple along the far bank
    if (!isW(0, -1)) {
      c.strokeStyle = `rgba(235,248,255,${0.22 + 0.12 * Math.sin(t * 2 + x)})`; c.lineWidth = 1;
      c.beginPath();
      for (let k = 0; k <= 8; k++) { const xx = sx + k * 4, yy = sy + 10 + Math.sin(t * 2.4 + k * 0.9 + x * 2) * 1.2; k ? c.lineTo(xx, yy) : c.moveTo(xx, yy); }
      c.stroke();
    }
  }

  private exitFx(c: CanvasRenderingContext2D, m: MapDef, x: number, y: number, sx: number, sy: number, t: number) {
    const tl = tileAt(m, x, y);
    if (tl?.exit !== "path") return;
    const W = m.tiles[0].length, H = m.tiles.length;
    const d = [y, H - 1 - y, x, W - 1 - x];
    const dir = d.indexOf(Math.min(...d));
    const pulse = 0.45 + 0.3 * Math.sin(t * 3);
    c.save();
    c.translate(sx + T / 2, sy + T / 2);
    c.rotate([-Math.PI / 2, Math.PI / 2, Math.PI, 0][dir]);
    c.fillStyle = `rgba(255,255,255,${pulse})`;
    for (const off of [-6, 2]) {
      const o = off + ((t * 6) % 3);
      c.beginPath(); c.moveTo(o, -5); c.lineTo(o + 5, 0); c.lineTo(o, 5); c.lineTo(o + 1.8, 0); c.closePath(); c.fill();
    }
    c.restore();
  }

  /**
   * The area's light: darkness with a pool of light around the player in caves, warm sun in town,
   * cool haze in industrial areas, drifting light and leaves in forests, fireflies at shrines.
   * (px, py) is the player on screen.
   */
  drawAtmosphere(c: CanvasRenderingContext2D, m: MapDef, vw: number, vh: number, px: number, py: number, t: number, dt: number, lit = false) {
    const theme = themeOf(m), mood = m.mood;
    if (lit && this.view && (mood?.shafts ?? 1) > 0) drawShafts(c, theme, shaftsOf(m), this.view.camX, this.view.camY, vw, vh, t, mood?.shafts ?? 1);
    if (this.view?.a && !lit) this.lighting.draw(c, theme, this.view.a.lights, this.view.a.shafts, this.view.camX, this.view.camY, vw, vh, px, py, t);
    if (theme === "town") {
      const g = c.createLinearGradient(0, 0, vw, vh);
      g.addColorStop(0, "rgba(255,214,150,0.16)"); g.addColorStop(0.6, "rgba(255,214,150,0)"); g.addColorStop(1, "rgba(60,40,90,0.12)");
      c.fillStyle = g; c.fillRect(0, 0, vw, vh);
    } else if (theme === "industrial") {
      c.fillStyle = "rgba(90,110,140,0.14)"; c.fillRect(0, 0, vw, vh);
      const g = c.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, "rgba(200,205,215,0.18)"); g.addColorStop(0.4, "rgba(200,205,215,0)");
      c.fillStyle = g; c.fillRect(0, 0, vw, vh);
    } else if (theme === "sanctuary") {
      // warm amber light, brightest at the top of the hall where the braziers burn
      const g = c.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, "rgba(255,170,90,0.16)"); g.addColorStop(1, "rgba(120,60,40,0.10)");
      c.fillStyle = g; c.fillRect(0, 0, vw, vh);
    } else if (theme === "forest" || theme === "shrine" || theme === "field") {
      // dappled light through the canopy, fixed to the ground and stirred a little by the breeze
      if (this.view) {
        const tex = dappleTexture(), S = tex.width * 1.5;
        const ox = -(((this.view.camX + Math.sin(t * 0.3) * 6) % S) + S) % S, oy = -(((this.view.camY + Math.cos(t * 0.23) * 4) % S) + S) % S;
        c.save(); c.globalCompositeOperation = "soft-light"; c.globalAlpha = 0.65;
        for (let yy = oy; yy < vh; yy += S) for (let xx = ox; xx < vw; xx += S) c.drawImage(tex, xx, yy, S, S);
        c.restore();
      }
      const g = c.createLinearGradient(0, 0, 0, vh);
      g.addColorStop(0, "rgba(20,40,20,0)"); g.addColorStop(1, "rgba(10,30,20,0.18)");
      c.fillStyle = g; c.fillRect(0, 0, vw, vh);
    }
    if (mood?.tint) { const g = c.createLinearGradient(0, 0, 0, vh); g.addColorStop(0, mood.tint[0]); g.addColorStop(1, mood.tint[1]); c.fillStyle = g; c.fillRect(0, 0, vw, vh); }
    this.particles(c, mood?.drift ?? DRIFT[theme], mood?.driftAmount ?? 1, vw, vh, t, dt);
    // a soft vignette everywhere
    const v = c.createRadialGradient(vw / 2, vh / 2, vh * 0.45, vw / 2, vh / 2, vw * 0.62);
    v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.32)");
    c.fillStyle = v; c.fillRect(0, 0, vw, vh);
  }

  /** What drifts through the air. The specks belong to the place, so they slide past as the camera moves. */
  private particles(c: CanvasRenderingContext2D, kind: Drift, amount: number, vw: number, vh: number, t: number, dt: number) {
    const k = SPECKS[kind], want = Math.round(k.n * amount), cam = this.view;
    dt = Math.min(dt, 0.1);
    if (kind !== this.driftKind) { this.motes = []; this.driftKind = kind; }
    const dx = cam && this.lastCam ? cam.camX - this.lastCam.x : 0, dy = cam && this.lastCam ? cam.camY - this.lastCam.y : 0;
    this.lastCam = cam ? { x: cam.camX, y: cam.camY } : null;
    const jump = Math.abs(dx) + Math.abs(dy) > 200;
    while (this.motes.length < want) {
      const max = k.life * (0.6 + Math.random() * 0.8);
      this.motes.push({ x: Math.random() * vw, y: Math.random() * vh, vx: k.vx + (Math.random() - 0.5) * k.wild, vy: k.vy * (0.6 + Math.random() * 0.8), life: Math.random() * max, max, size: 0.5 + Math.random() });
    }
    if (this.motes.length > want) this.motes.length = want;
    const wrap = (v: number, n: number) => ((((v + 12) % (n + 24)) + n + 24) % (n + 24)) - 12;
    for (const p of this.motes) {
      p.life += dt; p.x += (p.vx + Math.sin(t * 0.9 + p.max * 5) * k.sway) * dt; p.y += p.vy * dt;
      if (!jump) { p.x -= dx * k.near; p.y -= dy * k.near; }
      if (p.life > p.max) { p.life = 0; p.x = Math.random() * vw; p.y = Math.random() * vh; }
      p.x = wrap(p.x, vw); p.y = wrap(p.y, vh);
      k.draw(c, p, Math.sin((p.life / p.max) * Math.PI), t);
    }
  }

  /**
   * Depth of field, the look of the HD-2D games: the top and bottom of the view go soft. A copy at a
   * quarter size, scaled back up with smoothing, is the blur; it is laid over the edges in strips
   * that fade toward the middle.
   */
  tiltShift(dst: CanvasRenderingContext2D, src: HTMLCanvasElement, vw: number, vh: number, top = 64, bottom = 52) {
    const sw = Math.round(src.width / 6), sh = Math.round(src.height / 6);
    if (!this.small) this.small = document.createElement("canvas");
    if (this.small.width !== sw || this.small.height !== sh) { this.small.width = sw; this.small.height = sh; }
    const s = this.small.getContext("2d")!;
    s.imageSmoothingEnabled = true; s.imageSmoothingQuality = "low";
    s.drawImage(src, 0, 0, sw, sh);
    dst.save();
    dst.imageSmoothingEnabled = true;
    const strips = 8;
    const band = (y0: number, h: number, fromEdge: boolean) => {
      for (let i = 0; i < strips; i++) {
        const k = i / strips, yy = y0 + k * h, hh = h / strips;
        dst.globalAlpha = fromEdge ? 1 - k : k + 1 / strips;
        dst.drawImage(this.small!, 0, (yy / vh) * sh, sw, (hh / vh) * sh, 0, yy, vw, hh + 0.5);
      }
    };
    band(0, top, true);
    band(vh - bottom, bottom, false);
    dst.restore();
  }
}
