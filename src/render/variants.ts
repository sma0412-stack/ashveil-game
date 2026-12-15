/**
 * Regional-form looks made from the base species' sprite, until real art exists.
 *
 * A recipe in data/sprite_variants.json says how: the sprite's colours are split into its main hue
 * and everything else, and each group is gradient-mapped onto a colour ramp (shading is kept,
 * because each pixel's brightness picks its place on the ramp). Outlines stay dark. Then overlays
 * that suit the form's types are added: an aura, crystal shards, sparks, embers, glints, drips,
 * glowing spots, stripes, orbiting stones, mist. Positions come from the id, so every frame of an
 * animation gets the same decorations in the same places relative to the body.
 *
 * Nothing here is an image file: it runs on whatever base sprite the player has locally.
 */
export interface VariantRecipe {
  id: string;
  /** Sprite to start from (default: the number before the first dash). */
  from?: string;
  /** Dark-to-light colours for the main hue, and for the other colours. */
  ramp: string[];
  accent?: string[];
  /** How much of the original colour shows through, 0-1 (default 0.15). */
  keep?: number;
  /** Swap the ramps: the main hue takes `accent`, the other colours take `ramp`. */
  swap?: boolean;
  /** Greys and whites: how far they move toward the main ramp, 0-1 (default 0.35). */
  neutrals?: number;
  overlays?: { kind: OverlayKind; color?: string; count?: number; size?: number }[];
  /** What a real sprite should look like (for an artist). Not used by the code. */
  brief?: string;
}
export type OverlayKind = "aura" | "crystals" | "sparks" | "embers" | "glints" | "drips" | "spots" | "stripes" | "orbit" | "mist" | "runes";

/** Room around the body for overlays, in source pixels. */
export const VARIANT_MARGIN = 10;

type RGB = [number, number, number];
const hex = (h: string): RGB => { const n = parseInt(h.replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function rampAt(r: RGB[], t: number): RGB {
  t = Math.max(0, Math.min(1, t)) * (r.length - 1);
  const i = Math.min(r.length - 2, Math.floor(t)), f = t - i;
  return [0, 1, 2].map((k) => r[i][k] + (r[i + 1][k] - r[i][k]) * f) as RGB;
}
function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function seeded(s: number) { return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function hashOf(str: string) { let h = 2166136261; for (const ch of str) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

/** The main hue of a set of frames: the fullest bin of a hue histogram over saturated pixels. */
function mainHue(datas: ImageData[]): number {
  const bins = new Array(36).fill(0);
  for (const d of datas) for (let i = 0; i < d.data.length; i += 4) {
    if (d.data[i + 3] < 128) continue;
    const [h, s, l] = hsl(d.data[i], d.data[i + 1], d.data[i + 2]);
    if (s > 0.25 && l > 0.12 && l < 0.92) bins[Math.floor(h / 10) % 36] += 1;
  }
  // smooth over neighbours so a hue split across two bins still wins
  let best = 0, bestV = -1;
  for (let i = 0; i < 36; i++) { const v = bins[(i + 35) % 36] + bins[i] * 2 + bins[(i + 1) % 36]; if (v > bestV) { bestV = v; best = i; } }
  return best * 10 + 5;
}

/**
 * Applies a recipe to the frames of a sprite. Returns new canvases, VARIANT_MARGIN larger on each
 * side, and the box around the recoloured body (overlays may stick out of it).
 */
export function applyVariant(frames: CanvasImageSource[], w: number, h: number, r: VariantRecipe):
  { frames: HTMLCanvasElement[]; w: number; h: number; body: { x: number; y: number; w: number; h: number } } {
  const M = VARIANT_MARGIN, W = w + 2 * M, H = h + 2 * M;
  const ramp = r.ramp.map(hex), accent = (r.accent ?? r.ramp).map(hex);
  const [mainR, otherR] = r.swap ? [accent, ramp] : [ramp, accent];
  const keep = r.keep ?? 0.15, neutrals = r.neutrals ?? 0.35;
  // read every frame once
  const datas = frames.map((f) => {
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(f, M, M);
    return g.getImageData(0, 0, W, H);
  });
  const hue0 = mainHue(datas);
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (const d of datas) {
    const p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      if (p[i + 3] === 0) continue;
      const px = (i / 4) % W, py = Math.floor(i / 4 / W);
      if (p[i + 3] > 16) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
      const [hh, s, l] = hsl(p[i], p[i + 1], p[i + 2]);
      if (l < 0.09) continue; // outlines stay
      let out: RGB;
      if (s < 0.18) {
        // greys and whites lean toward the main ramp, keeping their brightness
        const t = rampAt(ramp, l);
        out = [0, 1, 2].map((k) => p[i + k] + (t[k] - p[i + k]) * neutrals) as RGB;
      } else {
        const dh = Math.min(Math.abs(hh - hue0), 360 - Math.abs(hh - hue0));
        const t = rampAt(dh < 45 ? mainR : otherR, l * 0.9 + 0.05);
        out = [0, 1, 2].map((k) => t[k] * (1 - keep) + p[i + k] * keep) as RGB;
      }
      p[i] = out[0]; p[i + 1] = out[1]; p[i + 2] = out[2];
    }
  }
  const body = x1 < 0 ? { x: M, y: M, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const seed = hashOf(r.id);
  const result = datas.map((d) => {
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const g = cv.getContext("2d")!;
    const body = document.createElement("canvas"); body.width = W; body.height = H;
    body.getContext("2d")!.putImageData(d, 0, 0);
    const edge = edgeFinder(d, W, H);
    for (const o of r.overlays ?? []) if (BEHIND.has(o.kind)) drawOverlay(g, o, body, d, edge, W, H, seed, ramp, accent, false);
    g.drawImage(body, 0, 0);
    for (const o of r.overlays ?? []) if (!BEHIND.has(o.kind) || o.kind === "orbit") drawOverlay(g, o, body, d, edge, W, H, seed, ramp, accent, true);
    return cv;
  });
  return { frames: result, w: W, h: H, body };
}

const BEHIND = new Set<OverlayKind>(["aura", "mist", "orbit"]);

/** Points on the body's outline: for a direction (radians, 0 = right, y down) the last opaque pixel along a ray from the centre. */
function edgeFinder(d: ImageData, W: number, H: number) {
  let sx = 0, sy = 0, n = 0;
  for (let i = 3; i < d.data.length; i += 4) if (d.data[i] > 100) { sx += (i >> 2) % W; sy += Math.floor((i >> 2) / W); n++; }
  const cx = n ? sx / n : W / 2, cy = n ? sy / n : H / 2;
  const at = (a: number) => {
    let lx = cx, ly = cy;
    for (let t = 0; t < Math.max(W, H); t += 0.75) {
      const x = Math.round(cx + Math.cos(a) * t), y = Math.round(cy + Math.sin(a) * t);
      if (x < 0 || y < 0 || x >= W || y >= H) break;
      if (d.data[(y * W + x) * 4 + 3] > 100) { lx = x; ly = y; }
    }
    return { x: lx, y: ly, a };
  };
  /** A random opaque pixel well inside the body. */
  const inside = (rnd: () => number) => {
    for (let k = 0; k < 60; k++) {
      const x = Math.floor(rnd() * W), y = Math.floor(rnd() * H);
      const ok = (xx: number, yy: number) => d.data[(yy * W + xx) * 4 + 3] > 200;
      if (ok(x, y) && ok(Math.min(W - 1, x + 2), y) && ok(Math.max(0, x - 2), y) && ok(x, Math.min(H - 1, y + 2)) && ok(x, Math.max(0, y - 2))) return { x, y };
    }
    return null;
  };
  return { cx, cy, at, inside };
}

const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

function drawOverlay(g: CanvasRenderingContext2D, o: { kind: OverlayKind; color?: string; count?: number; size?: number }, body: HTMLCanvasElement,
  d: ImageData, edge: ReturnType<typeof edgeFinder>, W: number, H: number, seed: number, ramp: RGB[], accent: RGB[], front: boolean) {
  const rnd = seeded(seed ^ hashOf(o.kind));
  const col = o.color ? hex(o.color) : rampAt(accent, 0.75);
  const n = o.count ?? 5, size = o.size ?? 1;
  g.save();
  switch (o.kind) {
    case "aura": {
      // a soft glow in the shape of the body, behind it
      const m = document.createElement("canvas"); m.width = W; m.height = H;
      const mg = m.getContext("2d")!;
      mg.drawImage(body, 0, 0); mg.globalCompositeOperation = "source-in"; mg.fillStyle = css(col); mg.fillRect(0, 0, W, H);
      g.filter = `blur(${2 + size * 1.5}px)`; g.globalAlpha = 0.85;
      g.drawImage(m, 0, 0); g.drawImage(m, 0, 0);
      g.filter = "none";
      break;
    }
    case "mist": {
      for (let i = 0; i < n + 3; i++) {
        const p = edge.at(Math.PI * (0.15 + rnd() * 0.7)); // lower half
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, 6 * size + rnd() * 4);
        gr.addColorStop(0, css(col, 0.45)); gr.addColorStop(1, css(col, 0));
        g.fillStyle = gr; g.fillRect(p.x - 12, p.y - 12, 24, 24);
      }
      break;
    }
    case "orbit": {
      // stones on a tilted ring around the middle; the far half is drawn behind the body, the near half in front
      const rx = (d.width - 2 * VARIANT_MARGIN) * 0.55, ry = rx * 0.25;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rnd() * 0.4;
        const near = Math.sin(a) > 0;
        if (near !== front) continue;
        const x = edge.cx + Math.cos(a) * rx, y = edge.cy + Math.sin(a) * ry, s = (1.6 + rnd() * 1.4) * size;
        g.fillStyle = css(rampAt(ramp, 0.25)); g.beginPath(); g.moveTo(x - s, y); g.lineTo(x, y - s * 1.2); g.lineTo(x + s, y); g.lineTo(x, y + s); g.closePath(); g.fill();
        g.fillStyle = css(col, 0.9); g.fillRect(x - 0.5, y - s * 0.8, 1, 1);
      }
      break;
    }
    case "crystals": {
      for (let i = 0; i < n; i++) {
        const p = edge.at(-Math.PI * (0.1 + 0.8 * ((i + rnd() * 0.6) / n))); // along the top
        const len = (4 + rnd() * 5) * size, wid = (1.6 + rnd() * 1.2) * size;
        const dx = Math.cos(p.a), dy = Math.sin(p.a), nx = -dy, ny = dx;
        const bx = p.x - dx * 1.5, by = p.y - dy * 1.5, tx = bx + dx * len, ty = by + dy * len;
        g.fillStyle = css(rampAt(accent, 0.35));
        g.beginPath(); g.moveTo(bx + nx * wid, by + ny * wid); g.lineTo(tx, ty); g.lineTo(bx - nx * wid, by - ny * wid); g.closePath(); g.fill();
        g.fillStyle = css(col);
        g.beginPath(); g.moveTo(bx + nx * wid * 0.2, by + ny * wid * 0.2); g.lineTo(tx, ty); g.lineTo(bx - nx * wid, by - ny * wid); g.closePath(); g.fill();
        g.fillStyle = "rgba(255,255,255,0.85)"; g.fillRect(Math.round(bx + dx * len * 0.5), Math.round(by + dy * len * 0.5), 1, 1);
      }
      break;
    }
    case "sparks": {
      g.strokeStyle = css(col); g.lineWidth = 1; g.shadowColor = css(col, 0.9); g.shadowBlur = 3;
      for (let i = 0; i < n; i++) {
        const p = edge.at(rnd() * Math.PI * 2);
        let x = p.x + Math.cos(p.a) * 2, y = p.y + Math.sin(p.a) * 2;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 3; k++) { x += Math.cos(p.a) * 2.5 * size + (k % 2 ? 2 : -2) * -Math.sin(p.a); y += Math.sin(p.a) * 2.5 * size + (k % 2 ? 2 : -2) * Math.cos(p.a); g.lineTo(x, y); }
        g.stroke();
      }
      break;
    }
    case "embers": {
      g.shadowColor = css(col, 0.9); g.shadowBlur = 3;
      for (let i = 0; i < n * 2; i++) {
        const p = edge.at(-Math.PI * (0.1 + rnd() * 0.8));
        const x = p.x + (rnd() - 0.5) * 6, y = p.y - 2 - rnd() * 8 * size;
        g.fillStyle = css(i % 3 ? col : [255, 240, 190]); g.fillRect(Math.round(x), Math.round(y), 1 + (rnd() < 0.3 ? 1 : 0), 1);
      }
      break;
    }
    case "glints": {
      g.fillStyle = css(col); g.shadowColor = css(col, 0.9); g.shadowBlur = 2;
      for (let i = 0; i < n; i++) {
        const p = edge.at(rnd() * Math.PI * 2), x = Math.round(p.x + Math.cos(p.a) * (3 + rnd() * 3)), y = Math.round(p.y + Math.sin(p.a) * (3 + rnd() * 3)), s = rnd() < 0.5 ? 2 : 1;
        g.fillRect(x - s, y, 2 * s + 1, 1); g.fillRect(x, y - s, 1, 2 * s + 1);
      }
      break;
    }
    case "drips": {
      g.fillStyle = css(col, 0.9);
      for (let i = 0; i < n; i++) {
        const p = edge.at(Math.PI * (0.2 + rnd() * 0.6));
        const x = Math.round(p.x), y = Math.round(p.y + 2 + rnd() * 3);
        g.fillRect(x, y, 1, 2); g.fillRect(x - 1, y + 2, 3, 2); g.fillStyle = "rgba(255,255,255,0.8)"; g.fillRect(x - 1, y + 2, 1, 1); g.fillStyle = css(col, 0.9);
      }
      break;
    }
    case "spots": {
      g.shadowColor = css(col, 0.9); g.shadowBlur = 3; g.fillStyle = css(col);
      for (let i = 0; i < n; i++) { const p = edge.inside(rnd); if (p) { g.fillRect(p.x, p.y, 2, 2); } }
      break;
    }
    case "stripes": {
      // a few bold slashes of war paint across the body, clipped to it
      const m = document.createElement("canvas"); m.width = W; m.height = H;
      const mg = m.getContext("2d")!;
      mg.strokeStyle = css(col, 0.8); mg.lineWidth = 2.5 * size; mg.lineCap = "round";
      for (let i = 0; i < (o.count ?? 3); i++) {
        const p = edge.inside(rnd); if (!p) continue;
        mg.beginPath(); mg.moveTo(p.x - 5, p.y + 3); mg.lineTo(p.x + 5, p.y - 3); mg.stroke();
      }
      mg.globalCompositeOperation = "destination-in"; mg.drawImage(body, 0, 0);
      g.drawImage(m, 0, 0);
      break;
    }
    case "runes": {
      g.strokeStyle = css(col, 0.9); g.lineWidth = 1; g.shadowColor = css(col, 0.9); g.shadowBlur = 2;
      for (let i = 0; i < n; i++) {
        const p = edge.inside(rnd); if (!p) continue;
        g.beginPath(); g.moveTo(p.x - 1.5, p.y - 2); g.lineTo(p.x + 1.5, p.y); g.lineTo(p.x - 1.5, p.y + 2); g.stroke();
      }
      break;
    }
  }
  g.restore();
}
