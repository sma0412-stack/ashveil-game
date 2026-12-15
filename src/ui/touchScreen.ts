/**
 * The lower screen of the two-screen layout (as on dual-screen handhelds): the game scene stays on
 * top, and the bottom carries large buttons that a mouse, touchpad or finger can use, a map of the
 * current area, and the party at a glance. Everything drawn here registers its own hit regions.
 * Layout is in the same 480 x 320 logical pixels as the top screen.
 */
import type { MapDef } from "../core/types";
import { g, W, H, PAL, outlined, fillRound, roundRect, vgrad, text, wrap } from "./gfx";
import { hit } from "./pointer";
import { shade } from "./battleScene";

/** The dark hinge between the two screens, in logical pixels. */
export const HINGE = 10;

/** Night-violet stone with a far mountain, slow embers and a gilt frame: the menus of the mountain. */
export function bottomBackdrop(t: number) {
  const c = g();
  c.fillStyle = vgrad(0, H, [[0, "#1b1734"], [0.55, "#221c3e"], [1, "#120f22"]]); c.fillRect(0, 0, W, H);
  // the mountain, two ranges deep
  c.fillStyle = "rgba(90,70,150,0.22)";
  c.beginPath(); c.moveTo(0, H); c.lineTo(0, 230); c.lineTo(90, 170); c.lineTo(150, 205); c.lineTo(240, 70); c.lineTo(330, 190); c.lineTo(400, 150); c.lineTo(W, 220); c.lineTo(W, H); c.closePath(); c.fill();
  c.fillStyle = "rgba(60,46,110,0.35)";
  c.beginPath(); c.moveTo(0, H); c.lineTo(0, 270); c.lineTo(120, 230); c.lineTo(200, 260); c.lineTo(300, 215); c.lineTo(390, 255); c.lineTo(W, 240); c.lineTo(W, H); c.closePath(); c.fill();
  // a glow at the summit
  const glow = c.createRadialGradient(240, 70, 0, 240, 70, 90);
  glow.addColorStop(0, `rgba(255,200,120,${0.16 + 0.05 * Math.sin(t * 1.3)})`); glow.addColorStop(1, "rgba(255,200,120,0)");
  c.fillStyle = glow; c.fillRect(150, 0, 180, 170);
  // drifting embers
  for (let i = 0; i < 18; i++) {
    const s = (i * 97.13) % 1, x = (i * 53 + t * (6 + (i % 5) * 3)) % W, y = H - ((t * (8 + (i % 7) * 2) + i * 41) % H);
    c.fillStyle = `rgba(255,${180 + (i % 3) * 25},120,${0.25 + 0.35 * Math.abs(Math.sin(t * 2 + i + s))})`;
    c.fillRect(x, y, 1.5, 1.5);
  }
  // gilt frame with corner studs
  roundRect(3.5, 3.5, W - 7, H - 7, 10); c.strokeStyle = "rgba(214,176,98,0.55)"; c.lineWidth = 1; c.stroke();
  for (const [x, y] of [[8, 8], [W - 8, 8], [8, H - 8], [W - 8, H - 8]]) { c.fillStyle = "#d6b062"; c.beginPath(); c.arc(x, y, 2.2, 0, Math.PI * 2); c.fill(); }
}

export interface Btn {
  label: string; color: string; onClick: () => void;
  sub?: string; sel?: boolean; dim?: boolean; onHover?: () => void; size?: number;
}
/** A gem-cut button: drop shadow, two-tone face, a bright upper edge, a white ring when selected. */
export function button(x: number, y: number, w: number, h: number, b: Btn) {
  const c = g(), r = Math.min(12, h / 3);
  fillRound(x, y + 3, w, h, r, "rgba(0,0,0,0.4)");
  fillRound(x, y, w, h, r, vgrad(y, y + h, [[0, shade(b.color, b.sel ? 0.3 : 0.08)], [0.5, shade(b.color, b.sel ? 0.05 : -0.12)], [1, shade(b.color, -0.42)]]));
  fillRound(x + 4, y + 3, w - 8, Math.min(8, h / 4), r / 2, "rgba(255,255,255,0.18)");
  if (b.dim) fillRound(x, y, w, h, r, "rgba(20,18,34,0.6)");
  if (b.sel) { roundRect(x - 2, y - 2, w + 4, h + 4, r + 2); c.strokeStyle = "#fff6dc"; c.lineWidth = 2.5; c.stroke(); }
  const size = b.size ?? Math.min(20, Math.max(12, h / 3));
  outlined(b.label, x + w / 2, y + h / 2 + (b.sub ? -2 : size * 0.36), b.dim ? "#a8a8b8" : "#fff", size, "center");
  if (b.sub) outlined(b.sub, x + w / 2, y + h / 2 + size * 0.36 + 12, b.dim ? "#a8a8b8" : "#f2ecd8", 10, "center", "normal");
  hit(x, y - 1, w, h + 4, b.onClick, b.onHover);
}

/**
 * A touch d-pad and A / B buttons for any screen without its own bottom layout (menus, party,
 * summary, shop, debug). They send the same keys the keyboard does.
 */
export function navPad(press: (k: string) => void, hint = "Tap the top screen too: rows are clickable.") {
  const c = g();
  const cx = 110, cy = 150, s = 46;
  fillRound(cx - s * 1.6, cy - s * 1.6, s * 3.2, s * 3.2, 30, "rgba(0,0,0,0.25)");
  const pad = (dx: number, dy: number, k: string, glyph: string) => {
    const x = cx + dx * s - s / 2, y = cy + dy * s - s / 2;
    button(x, y, s, s, { label: glyph, color: "#4a4470", onClick: () => press(k), size: 18 });
  };
  pad(0, -1, "ArrowUp", "▲"); pad(0, 1, "ArrowDown", "▼"); pad(-1, 0, "ArrowLeft", "◀"); pad(1, 0, "ArrowRight", "▶");
  c.fillStyle = "#2e2a4a"; c.fillRect(cx - s / 2 + 4, cy - s / 2 + 4, s - 8, s - 8);
  const round = (x: number, y: number, label: string, sub: string, color: string, k: string) => {
    c.fillStyle = "rgba(0,0,0,0.4)"; c.beginPath(); c.arc(x, y + 3, 36, 0, Math.PI * 2); c.fill();
    c.fillStyle = vgrad(y - 36, y + 36, [[0, shade(color, 0.15)], [1, shade(color, -0.4)]]); c.beginPath(); c.arc(x, y, 36, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(255,255,255,0.16)"; c.beginPath(); c.ellipse(x, y - 18, 22, 9, 0, 0, Math.PI * 2); c.fill();
    outlined(label, x, y + 6, "#fff", 22, "center");
    outlined(sub, x, y + 52, "#d8d0f0", 11, "center", "normal");
    hit(x - 36, y - 36, 72, 72, () => press(k));
  };
  round(400, 112, "A", "OK", "#c8603a", "z");
  round(320, 196, "B", "Back", "#4a78c8", "x");
  wrap(hint, 200, 10).forEach((l, i) => text(l, 340, 270 + i * 13, "#a8a0c8", 10, "center"));
}

// ---------------------------------------------------------------- the area map
const mapCache = new Map<string, HTMLCanvasElement>();
/** One pixel per tile: walls dark, water blue, grass green, exits gold, floor in its own colour. */
function mapImage(m: MapDef): HTMLCanvasElement {
  let cv = mapCache.get(m.id);
  if (cv) return cv;
  const w = m.tiles[0].length, h = m.tiles.length;
  cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const c = cv.getContext("2d")!;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = m.legend[m.tiles[y][x]];
    let col = "#14121e";
    if (t) {
      if (t.exit) col = "#f2c86a";
      else if (t.look === "water" || t.look === "spring") col = "#3c78c0";
      else if (t.grass) col = "#4f8a3e";
      else if (t.solid) col = shade(t.color ?? "#3a3448", -0.55);
      else col = shade(t.color ?? "#8a8070", 0.08);
    }
    c.fillStyle = col; c.fillRect(x, y, 1, 1);
  }
  mapCache.set(m.id, cv);
  return cv;
}

/** The current area, fitted to the box, with you and the people around you marked. */
export function minimap(m: MapDef, px: number, py: number, npcs: { x: number; y: number }[], x: number, y: number, w: number, h: number, t: number) {
  const c = g();
  fillRound(x, y, w, h, 10, "rgba(10,8,20,0.7)");
  roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 10); c.strokeStyle = "rgba(214,176,98,0.6)"; c.lineWidth = 1; c.stroke();
  outlined(m.name, x + 12, y + 18, PAL.accent, 12);
  const img = mapImage(m), mw = img.width, mh = img.height;
  const k = Math.min((w - 20) / mw, (h - 36) / mh), dw = mw * k, dh = mh * k;
  const ox = x + (w - dw) / 2, oy = y + 26 + (h - 32 - dh) / 2;
  const smooth = c.imageSmoothingEnabled;
  c.imageSmoothingEnabled = false;
  c.drawImage(img, ox, oy, dw, dh);
  c.imageSmoothingEnabled = smooth;
  for (const n of npcs) { c.fillStyle = "#f0e6ff"; c.fillRect(ox + (n.x + 0.5) * k - 1.5, oy + (n.y + 0.5) * k - 1.5, 3, 3); }
  const pulse = 3 + Math.sin(t * 5) * 1.2;
  c.fillStyle = "rgba(255,90,70,0.35)"; c.beginPath(); c.arc(ox + px * k, oy + py * k, pulse + 3, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#ff5a46"; c.beginPath(); c.arc(ox + px * k, oy + py * k, 3, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#fff"; c.lineWidth = 1; c.stroke();
}
