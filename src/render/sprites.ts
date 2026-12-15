import type { Id } from "../core/types";

/**
 * Loads ./assets/sprites/{id}.png on demand. A female creature uses {id}-female.png when that file
 * exists (gender differences), else {id}.png. Missing files are remembered and drawn
 * as a generated placeholder (colour derived from the id), so the game never breaks on art gaps.
 */
export class SpriteCache {
  private images = new Map<Id, HTMLImageElement | "missing" | "loading">();
  constructor(private base = "./assets/sprites") {}

  private load(id: Id) {
    const img = new Image();
    this.images.set(id, "loading");
    img.onload = () => this.images.set(id, img);
    img.onerror = () => this.images.set(id, "missing");
    img.src = `${this.base}/${encodeURIComponent(id)}.png`;
  }

  draw(ctx: CanvasRenderingContext2D, id: Id, x: number, y: number, size: number, flip = false, gender?: string) {
    if (gender === "F") {
      const fid = `${id}-female`;
      const f = this.images.get(fid);
      if (f === undefined) this.load(fid);
      if (f !== "missing") { if (f instanceof HTMLImageElement) id = fid; else return; } // wait for it to load or fail
    }
    const e = this.images.get(id);
    if (e === undefined) this.load(id);
    if (e instanceof HTMLImageElement) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      if (flip) { ctx.translate(x + size, y); ctx.scale(-1, 1); ctx.drawImage(e, 0, 0, size, size); }
      else ctx.drawImage(e, x, y, size, size);
      ctx.restore();
      return;
    }
    drawFallback(ctx, id, x, y, size);
  }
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
