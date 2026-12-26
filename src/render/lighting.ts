/**
 * Light inside the mountain. Each area has an ambient darkness (deep in the caves, a dusk in town,
 * a green gloom in the forest); light sources cut holes in it and add a coloured glow: brazier fire,
 * house windows, the Hearthspring doors, waystones, pools, and the crystals and fungi that grow in
 * natural walls. Shafts of pale light fall through cracks in the rock from far above.
 *
 * Sources are found from the map data once per map; the light map is redrawn each frame at half
 * resolution (light is soft, so that costs nothing visible).
 */
import type { MapDef, TileDef } from "../core/types";
import { propsOf } from "./props";

const T = 32;
export type LightTheme = "cave" | "town" | "industrial" | "forest" | "shrine" | "field" | "sanctuary";

export interface Light {
  /** World position in logical pixels. */
  x: number; y: number;
  /** Radius of the lit area. */
  r: number;
  rgb: [number, number, number];
  /** How strongly the glow is added on top (0..1). */
  glow: number;
  /** Fire flickers, crystals and waystones breathe. */
  kind: "fire" | "steady" | "pulse";
  seed: number;
}

/** Ambient darkness laid over the whole view, and the colour of the player's own lantern, if any. */
const AMBIENT: Record<LightTheme, { dark: string; lantern?: { r: number; rgb: [number, number, number] } }> = {
  cave: { dark: "rgba(6,4,20,0.66)", lantern: { r: 105, rgb: [255, 190, 120] } },
  forest: { dark: "rgba(4,22,18,0.16)" },
  shrine: { dark: "rgba(8,22,34,0.12)" },
  town: { dark: "rgba(34,22,58,0.26)" },
  industrial: { dark: "rgba(10,14,26,0.34)", lantern: { r: 80, rgb: [220, 230, 255] } },
  sanctuary: { dark: "rgba(24,10,4,0.2)" },
  field: { dark: "rgba(0,0,0,0)" },
};

function h01(a: number, b: number, s: number) { const x = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return x - Math.floor(x); }
const tileAt = (m: MapDef, x: number, y: number): TileDef | undefined => { const ch = m.tiles[y]?.[x]; return ch === undefined ? undefined : m.legend[ch]; };

/** Crystal and fungus colours: one family per map, chosen from its id. */
export const CRYSTAL_HUES: [number, number, number][] = [[180, 140, 255], [127, 232, 255], [255, 154, 213], [140, 255, 200]];

/** Light sources that come from the map itself. Decorations add their own (see overworld.ts). */
export function mapLights(m: MapDef, theme: LightTheme): Light[] {
  const out: Light[] = [];
  const w = m.tiles[0].length, h = m.tiles.length, seen = new Set<string>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = tileAt(m, x, y);
    if (!t) continue;
    const cx = (x + 0.5) * T, cy = (y + 0.5) * T, s = x * 31 + y;
    if ((t.look === "house" || t.look === "sanctuary") && !seen.has(`${x},${y}`)) {
      const ch = m.tiles[y][x];
      let x1 = x; while (m.tiles[y][x1 + 1] === ch) x1++;
      let y1 = y; while (m.tiles[y1 + 1]?.[x] === ch) y1++;
      for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen.add(`${xx},${yy}`);
      const bx = ((x + x1 + 1) / 2) * T, by = (y1 + 1) * T - 8;
      if (t.look === "sanctuary") out.push({ x: bx, y: by, r: 120, rgb: [255, 170, 90], glow: 0.35, kind: "fire", seed: s });
      else out.push({ x: bx, y: by - 4, r: 95, rgb: [255, 200, 120], glow: 0.22, kind: "steady", seed: s });
    } else if (t.look === "lamp") out.push({ x: cx + 7, y: cy - 22, r: 70, rgb: [150, 240, 225], glow: 0.3, kind: "steady", seed: s });
    else if (t.look === "brazier") out.push({ x: cx, y: cy - 6, r: 110, rgb: [255, 150, 70], glow: 0.4, kind: "fire", seed: s });
    else if (t.exit && t.exit !== "door") out.push({ x: cx, y: cy, r: 60, rgb: [230, 240, 255], glow: 0.08, kind: "steady", seed: s });
    else if ((t.look === "water" || t.look === "spring") && (theme === "cave" || theme === "sanctuary" || theme === "forest") && (x + y * 3) % 4 === 0)
      out.push({ x: cx, y: cy, r: 60, rgb: t.look === "spring" ? [110, 230, 210] : [90, 170, 220], glow: 0.1, kind: "pulse", seed: s });
  }
  for (const p of propsOf(m)) for (const l of p.prop.lights) {
    const n = parseInt(l.c.slice(1), 16);
    out.push({ x: (p.x + l.x) * T, y: (p.y + l.z - l.y * 0.8) * T, r: l.range * 20, rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], glow: Math.min(0.45, 0.12 + l.power * 0.05), kind: l.flicker > 0.15 ? "fire" : "steady", seed: p.x * 31 + p.y });
  }
  const f = m.fastTravelNode;
  if (f) out.push({ x: (f.x + 0.5) * T, y: (f.y + 0.2) * T, r: 90, rgb: [130, 220, 255], glow: 0.3, kind: "pulse", seed: 7 });
  return out;
}

/** Brightness multiplier over time for a light. */
function strength(l: Light, t: number): number {
  if (l.kind === "fire") return 0.9 + 0.07 * Math.sin(t * 9 + l.seed) + 0.05 * Math.sin(t * 23 + l.seed * 3);
  if (l.kind === "pulse") return 0.82 + 0.18 * Math.sin(t * 1.6 + l.seed);
  return 1;
}

/** Light shafts: a few per map, fixed in the world, falling from above at a slant. */
export interface Shaft { x: number; width: number; len: number; seed: number }
export function mapShafts(m: MapDef, theme: LightTheme): Shaft[] {
  if (theme !== "cave" && theme !== "forest" && theme !== "shrine") return [];
  const w = m.tiles[0].length * T, n = Math.max(2, Math.round(w / 260));
  const out: Shaft[] = [];
  let s = 0; for (const ch of m.id) s = (s * 31 + ch.charCodeAt(0)) % 9973;
  for (let i = 0; i < n; i++) out.push({ x: ((i + 0.3 + h01(i, s, 1) * 0.5) / n) * w, width: 26 + h01(i, s, 2) * 30, len: 220 + h01(i, s, 3) * 180, seed: i + s });
  return out;
}

/** Beams of pale light falling from cracks far above, with dust turning in them. */
export function drawShafts(c: CanvasRenderingContext2D, theme: LightTheme, shafts: Shaft[], camX: number, camY: number, vw: number, vh: number, t: number, power: number) {
  if (!shafts.length) return;
  c.save(); c.globalCompositeOperation = "lighter";
  const col = theme === "cave" ? "200,215,255" : theme === "shrine" ? "200,255,225" : "255,245,200";
  for (const s of shafts) {
    const sx = s.x - camX, breathe = 0.75 + 0.25 * Math.sin(t * 0.4 + s.seed);
    if (sx < -s.len || sx > vw + s.len) continue;
    const top = -camY * 0.15 - 20, slant = s.len * 0.35;
    const g = c.createLinearGradient(sx, top, sx + slant, top + s.len);
    g.addColorStop(0, `rgba(${col},${0.16 * breathe * power})`); g.addColorStop(0.7, `rgba(${col},${0.06 * breathe * power})`); g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g; c.globalAlpha = 0.3;
    for (const k of [1.25, 0.95, 0.65, 0.35]) { // soft edges
      c.beginPath();
      c.moveTo(sx - (s.width / 2) * k, top); c.lineTo(sx + (s.width / 2) * k, top);
      c.lineTo(sx + slant + s.width * 0.9 * k, top + s.len); c.lineTo(sx + slant - s.width * 0.9 * k, top + s.len);
      c.closePath(); c.fill();
    }
    c.globalAlpha = 1;
    // dust turning slowly in the beam
    for (let k = 0; k < 7; k++) {
      const u = (t * 0.05 + h01(k, s.seed, 4)) % 1, yy = top + u * s.len * 0.9;
      const xx = sx + slant * u + (h01(k, s.seed, 5) - 0.5) * s.width * (0.6 + u) + Math.sin(t + k) * 3;
      c.fillStyle = `rgba(${col},${0.5 * Math.sin(u * Math.PI)})`; c.fillRect(xx, yy, 1.2, 1.2);
    }
  }
  c.restore();
}

export class Lighting {
  private cv: HTMLCanvasElement | null = null;

  /** Draws darkness, light and glow over the scene already on `c` (logical pixels, view at camX, camY). */
  draw(c: CanvasRenderingContext2D, theme: LightTheme, lights: Light[], shafts: Shaft[], camX: number, camY: number, vw: number, vh: number, px: number, py: number, t: number) {
    const amb = AMBIENT[theme];
    const inView = lights.filter((l) => l.x + l.r > camX && l.x - l.r < camX + vw && l.y + l.r > camY && l.y - l.r < camY + vh);
    // shafts first, so the darkness still shades their far ends
    drawShafts(c, theme, shafts, camX, camY, vw, vh, t, 1);
    if (amb.dark !== "rgba(0,0,0,0)") {
      const W2 = Math.ceil(vw / 2), H2 = Math.ceil(vh / 2);
      if (!this.cv || this.cv.width !== W2 || this.cv.height !== H2) { this.cv = document.createElement("canvas"); this.cv.width = W2; this.cv.height = H2; }
      const lc = this.cv.getContext("2d")!;
      lc.setTransform(0.5, 0, 0, 0.5, 0, 0);
      lc.globalCompositeOperation = "source-over";
      lc.clearRect(0, 0, vw, vh);
      lc.fillStyle = amb.dark; lc.fillRect(0, 0, vw, vh);
      lc.globalCompositeOperation = "destination-out";
      const hole = (x: number, y: number, r: number, k: number) => {
        const g = lc.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(0,0,0,${Math.min(1, k)})`); g.addColorStop(0.5, `rgba(0,0,0,${Math.min(1, k) * 0.6})`); g.addColorStop(1, "rgba(0,0,0,0)");
        lc.fillStyle = g; lc.fillRect(x - r, y - r, r * 2, r * 2);
      };
      for (const l of inView) { const k = strength(l, t); hole(l.x - camX, l.y - camY, l.r * k, 0.95 * k); }
      if (amb.lantern) hole(px, py, amb.lantern.r, 0.9);
      for (const s of shafts) hole(s.x - camX + s.len * 0.2, -camY * 0.15 + s.len * 0.55, s.width * 1.6, 0.45);
      c.save(); c.imageSmoothingEnabled = true; c.drawImage(this.cv, 0, 0, vw, vh); c.restore();
    }
    // coloured glow on top
    c.save(); c.globalCompositeOperation = "lighter";
    const glow = (x: number, y: number, r: number, rgb: [number, number, number], a: number) => {
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${rgb.join(",")},${a})`); g.addColorStop(1, `rgba(${rgb.join(",")},0)`);
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    };
    for (const l of inView) { const k = strength(l, t); glow(l.x - camX, l.y - camY, l.r * 0.6 * k, l.rgb, l.glow * k); }
    if (amb.lantern) glow(px, py, amb.lantern.r * 0.75, amb.lantern.rgb, theme === "cave" ? 0.12 : 0.07);
    c.restore();
  }
}
