import type { Id } from "../core/types";
import { applyVariant, type VariantRecipe } from "./variants";

/**
 * Battle and menu sprites, loaded on demand.
 *
 * Front view, first file that exists:
 *   assets/sprites/{id}-female.png (female only), assets/sprites/{id}.png    Ashveil's own art
 *   assets/sprites/official/anim/front/{id}.gif                                animated (tools/fetch-sprites.mjs)
 *   assets/sprites/official/front/{id}.png, then the same two for {baseId}      still
 * Back view: assets/sprites/{id}-back.png, official/anim/back/{id}.gif, official/back/{id}.png, the
 * same for {baseId}, then the front image (custom art with no back view is shown from the front).
 * With nothing found a generated placeholder is drawn, so art gaps never break the game.
 *
 * Animated GIFs are decoded with the browser's ImageDecoder (Chromium and the desktop app). Where it
 * is missing the GIF counts as absent and the still image is used. Still sprites get a gentle
 * breathing motion so no creature stands frozen.
 */
/** A decoded animation: its frames, each frame's end time in ms, and the box around every frame's pixels. */
type Anim = { frames: (ImageBitmap | HTMLCanvasElement)[]; ends: number[]; total: number };
/** Memory for decoded animations. One takes about 1 MB, the largest over 3. */
const ANIM_BYTES = 32e6;
type Sprite = { img: CanvasImageSource; w: number; h: number; box: Box; anim?: Anim; key: string };
type Entry = Sprite | "missing" | "loading";
export type Box = { x: number; y: number; w: number; h: number };

export class SpriteCache {
  private files = new Map<string, Entry>();
  /** Decoded animations in the order they were last drawn, so the oldest can be let go. */
  private animUse = new Map<string, number>();
  private variants = new Map<string, VariantRecipe>();
  constructor(private base = "./assets/sprites") {}

  /** Regional-form recipes (data/sprite_variants.json): used for a form with no art of its own. */
  setVariants(list: VariantRecipe[]) {
    this.variants = new Map(list.map((v) => [v.id, v]));
    for (const k of [...this.files.keys()]) if (k.startsWith("variant:")) this.files.delete(k);
  }

  private file(path: string): Entry {
    const e = this.files.get(path);
    if (e) {
      if (typeof e === "object" && e.anim) this.animUse.set(path, performance.now());
      return e;
    }
    if (path.startsWith("variant:")) return this.loadVariant(path);
    if (path.endsWith(".gif")) return this.loadAnim(path);
    this.files.set(path, "loading");
    const img = new Image();
    img.onload = () => this.files.set(path, { img, w: img.width, h: img.height, box: opaqueBox([img], img.width, img.height), key: path });
    img.onerror = () => this.files.set(path, "missing");
    img.src = `${this.base}/${path}`;
    return "loading";
  }

  private loadAnim(path: string): Entry {
    const Decoder = (globalThis as { ImageDecoder?: new (o: { data: ArrayBuffer; type: string }) => ImageDecoderLike }).ImageDecoder;
    if (!Decoder) { this.files.set(path, "missing"); return "missing"; }
    this.files.set(path, "loading");
    (async () => {
      const r = await fetch(`${this.base}/${path}`);
      if (!r.ok) throw new Error(String(r.status));
      const dec = new Decoder({ data: await r.arrayBuffer(), type: "image/gif" });
      await dec.tracks.ready;
      const n = dec.tracks.selectedTrack?.frameCount ?? 1;
      const frames: ImageBitmap[] = [], ends: number[] = [];
      let t = 0;
      for (let i = 0; i < n; i++) {
        const { image } = await dec.decode({ frameIndex: i });
        frames.push(await createImageBitmap(image));
        t += Math.max(20, (image.duration ?? 100000) / 1000); // microseconds; browsers treat tiny delays as 100 ms-ish, 20 is the floor
        ends.push(t);
        image.close();
      }
      dec.close();
      const w = frames[0].width, h = frames[0].height;
      this.files.set(path, { img: frames[0], w, h, box: opaqueBox(frames, w, h), anim: { frames, ends, total: t }, key: path });
      this.animUse.set(path, performance.now());
      this.evictAnims();
    })().catch(() => this.files.set(path, "missing"));
    return "loading";
  }

  /** "variant:{view}:{id}": the recipe applied to the base species' sprite (animated where it can be). */
  private loadVariant(path: string): Entry {
    const [, view, id] = path.split(":");
    const r = this.variants.get(id);
    if (!r) { this.files.set(path, "missing"); return "missing"; }
    const from = encodeURIComponent(r.from ?? id.split("-")[0]);
    const base = this.first([`official/anim/${view}/${from}.gif`, `official/${view}/${from}.png`]);
    if (base === null) return "loading"; // not cached: asked again next frame until the base is in
    if (base === "missing") { this.files.set(path, "missing"); return "missing"; }
    const src = base.anim ? base.anim.frames : [base.img];
    const v = applyVariant(src, base.w, base.h, r);
    const sprite: Sprite = { img: v.frames[0], w: v.w, h: v.h, box: v.body, key: path,
      anim: base.anim ? { frames: v.frames, ends: base.anim.ends, total: base.anim.total } : undefined };
    this.files.set(path, sprite);
    if (sprite.anim) { this.animUse.set(path, performance.now()); this.evictAnims(); }
    return sprite;
  }

  /** Past ANIM_BYTES the least recently drawn animations are freed (and reload when needed), but none still on screen. */
  private evictAnims() {
    const bytes = (path: string) => { const e = this.files.get(path); return typeof e === "object" && e.anim ? e.w * e.h * 4 * e.anim.frames.length : 0; };
    let total = [...this.animUse.keys()].reduce((n, p) => n + bytes(p), 0);
    const now = performance.now();
    for (const [path, used] of [...this.animUse.entries()].sort((a, b) => a[1] - b[1])) {
      if (total <= ANIM_BYTES || now - used < 2000) break;
      total -= bytes(path);
      const e = this.files.get(path);
      if (typeof e === "object" && e.anim) for (const f of e.anim.frames) if ("close" in f) f.close();
      this.files.delete(path);
      this.animUse.delete(path);
    }
  }

  /** Walks the candidate files in order; returns null while one of them is still loading. */
  private first(paths: string[]): Sprite | "missing" | null {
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
    const official = (v: string, i: string) => [`official/anim/${v}/${enc(i)}.gif`, `official/${v}/${enc(i)}.png`];
    // a regional form with a recipe and no art of its own is made from the base species' sprite
    const variant = (v: string) => (this.variants.has(id) ? [`variant:${v}:${id}`] : []);
    const front = [...(gender === "F" ? [`${enc(id)}-female.png`] : []), `${enc(id)}.png`, ...official("front", id), ...variant("front"), ...(baseId !== id ? official("front", baseId) : [])];
    const paths = view === "front" ? front
      : [`${enc(id)}-back.png`, ...official("back", id), ...variant("back"), ...(baseId !== id ? official("back", baseId) : []), ...front];
    return this.first(paths);
  }

  /**
   * Draws a sprite standing on (cx, groundY): the visible pixels are scaled to fit `size` and their
   * bottom edge rests on the ground line. Returns the drawn rectangle (for effects and hit flashes).
   * glow: a pulsing light of this colour around its outline.
   */
  drawStanding(ctx: CanvasRenderingContext2D, id: Id, view: "front" | "back", cx: number, groundY: number, size: number,
    o: { gender?: string; alpha?: number; scale?: number; tint?: string; tintAmount?: number; flip?: boolean; clipY?: number; still?: boolean; glow?: string } = {}): Box {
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
    const { box } = e;
    const now = performance.now();
    let img = e.img, frame = 0;
    if (e.anim && !o.still) {
      const ms = now % e.anim.total;
      while (frame < e.anim.ends.length - 1 && e.anim.ends[frame] <= ms) frame++;
      img = e.anim.frames[frame];
    }
    // fit the opaque area, but never blow small sprites up past 2x their source size
    const k = Math.min(size / Math.max(box.w, box.h, 1), (size * 2) / Math.max(e.w, 1)) * scale;
    let dw = box.w * k, dh = box.h * k;
    if (!e.anim && !o.still) {
      // still art breathes: a slow squash and stretch about the feet, out of step between creatures
      const b = Math.sin(now / 1000 * 2.4 + (strHash(id) % 628) / 100);
      dh *= 1 + 0.025 * b; dw *= 1 - 0.012 * b;
    }
    const dx = cx - dw / 2, dy = groundY - dh;
    ctx.save();
    ctx.globalAlpha = o.alpha ?? 1;
    ctx.imageSmoothingEnabled = false;
    if (o.clipY !== undefined) { ctx.beginPath(); ctx.rect(dx - 50, dy - 50, dw + 100, o.clipY - (dy - 50)); ctx.clip(); }
    const src = o.tint && o.tintAmount ? tinted(img, `${e.key}#${frame}`, e.w, e.h, o.tint, o.tintAmount) : img;
    if (o.flip) { ctx.translate(dx + dw, dy); ctx.scale(-1, 1); }
    const x = o.flip ? 0 : dx, y = o.flip ? 0 : dy;
    if (o.glow) {
      ctx.shadowColor = o.glow; ctx.shadowBlur = 16 + 7 * Math.sin(now / 420);
      for (let i = 0; i < 2; i++) ctx.drawImage(src, box.x, box.y, box.w, box.h, x, y, dw, dh);
      ctx.shadowBlur = 0; ctx.shadowColor = "transparent";
    }
    ctx.drawImage(src, box.x, box.y, box.w, box.h, x, y, dw, dh);
    ctx.restore();
    return { x: dx, y: dy, w: dw, h: dh };
  }

  /** Small icon for menus: the front sprite fitted into a square. */
  drawIcon(ctx: CanvasRenderingContext2D, id: Id, x: number, y: number, size: number, gender?: string, alpha = 1) {
    this.drawStanding(ctx, id, "front", x + size / 2, y + size, size, { gender, alpha });
  }
}

interface ImageDecoderLike {
  tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
  decode(o: { frameIndex: number }): Promise<{ image: VideoFrame & { duration: number | null } }>;
  close(): void;
}
function strHash(s: string): number { let h = 0; for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return h >>> 0; }

/** The bounding box of the non-transparent pixels across all frames (sprites carry a lot of empty margin). */
function opaqueBox(frames: CanvasImageSource[], w: number, h: number): Box {
  try {
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    // every frame drawn over each other: the union of their pixels
    for (const f of frames) g.drawImage(f, 0, 0);
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let x0 = cv.width, y0 = cv.height, x1 = -1, y1 = -1;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      if (d[(y * cv.width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return { x: 0, y: 0, w, h };
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  } catch {
    return { x: 0, y: 0, w, h };
  }
}

const tintCache = new Map<string, HTMLCanvasElement>();
/** The image with a colour washed over its opaque pixels (status flashes, stat-change glows). */
function tinted(img: CanvasImageSource, srcKey: string, w: number, h: number, color: string, amount: number): HTMLCanvasElement {
  const q = Math.round(amount * 8) / 8;
  const key = `${srcKey}|${color}|${q}`;
  let cv = tintCache.get(key);
  if (cv) return cv;
  cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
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
