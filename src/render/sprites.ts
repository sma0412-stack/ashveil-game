import type { Id } from "../core/types";

/**
 * Battle and menu sprites, loaded on demand.
 *
 * Front view, first file that exists:
 *   assets/sprites/{id}-female.png (female only), assets/sprites/{id}.png    Ashveil's own art
 *   assets/sprites/official/front/{id}.png, .../front/{baseId}.png             tools/fetch-sprites.mjs
 * Back view: assets/sprites/{id}-back.png, official/back/{id}.png, official/back/{baseId}.png, then the
 * front image (custom art with no back view is shown from the front).
 * With nothing found a generated placeholder is drawn, so art gaps never break the game.
 */
type Entry = { img: HTMLImageElement; box: Box } | "missing" | "loading";
export type Box = { x: number; y: number; w: number; h: number };

export class SpriteCache {
  private files = new Map<string, Entry>();
  constructor(private base = "./assets/sprites") {}

  private file(path: string): Entry {
    const e = this.files.get(path);
    if (e) return e;
    this.files.set(path, "loading");
    const img = new Image();
    img.onload = () => this.files.set(path, { img, box: opaqueBox(img) });
    img.onerror = () => this.files.set(path, "missing");
    img.src = `${this.base}/${path}`;
    return "loading";
  }

  /** Walks the candidate files in order; returns null while one of them is still loading. */
  private first(paths: string[]): { img: HTMLImageElement; box: Box } | "missing" | null {
    for (const p of paths) {
      const e = this.file(p);
      if (e === "loading") return null;
      if (e !== "missing") return e;
    }
    return "missing";
  }

  get(id: Id, view: "front" | "back", gender?: string) {
    const baseId = id.split("-")[0];
    const enc = (s: string) => encodeURIComponent(s);
    const front = [...(gender === "F" ? [`${enc(id)}-female.png`] : []), `${enc(id)}.png`, `official/front/${enc(id)}.png`, `official/front/${enc(baseId)}.png`];
    const paths = view === "front" ? front
      : [`${enc(id)}-back.png`, `official/back/${enc(id)}.png`, `official/back/${enc(baseId)}.png`, ...front];
    return this.first(paths);
  }

  /**
   * Draws a sprite standing on (cx, groundY): the visible pixels are scaled to fit `size` and their
   * bottom edge rests on the ground line. Returns the drawn rectangle (for effects and hit flashes).
   */
  drawStanding(ctx: CanvasRenderingContext2D, id: Id, view: "front" | "back", cx: number, groundY: number, size: number,
    o: { gender?: string; alpha?: number; scale?: number; tint?: string; tintAmount?: number; flip?: boolean; clipY?: number } = {}): Box {
    const e = this.get(id, view, o.gender);
    const scale = o.scale ?? 1;
    if (!e) return { x: cx - size / 2, y: groundY - size, w: size, h: size };
    if (e === "missing") {
      const s = size * 0.8 * scale;
      ctx.save(); ctx.globalAlpha = o.alpha ?? 1;
      drawFallback(ctx, id, cx - s / 2, groundY - s, s);
      ctx.restore();
      return { x: cx - s / 2, y: groundY - s, w: s, h: s };
    }
    const { img, box } = e;
    // fit the opaque area, but never blow small sprites up past 2x their source size
    const k = Math.min(size / Math.max(box.w, box.h, 1), (size * 2) / Math.max(img.width, 1)) * scale;
    const dw = box.w * k, dh = box.h * k;
    const dx = cx - dw / 2, dy = groundY - dh;
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1;
    ctx.imageSmoothingEnabled = false;
    if (o.clipY !== undefined) { ctx.beginPath(); ctx.rect(dx - 50, dy - 50, dw + 100, o.clipY - (dy - 50)); ctx.clip(); }
    const src = o.tint && o.tintAmount ? tinted(img, o.tint, o.tintAmount) : img;
    if (o.flip) { ctx.translate(dx + dw, dy); ctx.scale(-1, 1); ctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, dw, dh); }
    else ctx.drawImage(src, box.x, box.y, box.w, box.h, dx, dy, dw, dh);
    ctx.restore();
    return { x: dx, y: dy, w: dw, h: dh };
  }

  /** Small icon for menus: the front sprite fitted into a square. */
  drawIcon(ctx: CanvasRenderingContext2D, id: Id, x: number, y: number, size: number, gender?: string, alpha = 1) {
    this.drawStanding(ctx, id, "front", x + size / 2, y + size, size, { gender, alpha });
  }
}

/** The bounding box of the non-transparent pixels (sprites carry a lot of empty margin). */
function opaqueBox(img: HTMLImageElement): Box {
  try {
    const cv = document.createElement("canvas");
    cv.width = img.width; cv.height = img.height;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      if (d[(y * cv.width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return { x: 0, y: 0, w: img.width, h: img.height };
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  } catch {
    return { x: 0, y: 0, w: img.width, h: img.height };
  }
}

const tintCache = new Map<string, HTMLCanvasElement>();
/** The image with a colour washed over its opaque pixels (status flashes, stat-change glows). */
function tinted(img: HTMLImageElement, color: string, amount: number): HTMLCanvasElement {
  const q = Math.round(amount * 8) / 8;
  const key = `${img.src}|${color}|${q}`;
  let cv = tintCache.get(key);
  if (cv) return cv;
  cv = document.createElement("canvas");
  cv.width = img.width; cv.height = img.height;
  const g = cv.getContext("2d")!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = "source-atop";
  g.globalAlpha = q;
  g.fillStyle = color;
  g.fillRect(0, 0, cv.width, cv.height);
  if (tintCache.size > 400) tintCache.clear();
  tintCache.set(key, cv);
  return cv;
}

export function idColor(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 55% 55%)`;
}

export function drawFallback(ctx: CanvasRenderingContext2D, id: Id, x: number, y: number, size: number) {
  ctx.save();
  ctx.fillStyle = idColor(id);
  ctx.beginPath();
  ctx.ellipse(x + size / 2, y + size * 0.55, size * 0.4, size * 0.38, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#222";
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.fillRect(x + size * 0.32, y + size * 0.42, size * 0.1, size * 0.1);
  ctx.fillRect(x + size * 0.58, y + size * 0.42, size * 0.1, size * 0.1);
  ctx.fillStyle = "#111";
  ctx.font = `${Math.max(8, Math.floor(size / 6))}px monospace`;
  ctx.textAlign = "center";
  ctx.fillText(id, x + size / 2, y + size * 0.85);
  ctx.restore();
}
