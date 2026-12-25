/**
 * Soft shapes over a tile grid. Collision stays on tiles, but natural areas should not look like
 * graph paper, so walls, water and grass patches are drawn through masks made from a smooth field:
 * the tile occupancy interpolated between tile centres (straight runs keep their edge exactly on the
 * tile boundary, corners round off), plus a little seeded noise so long edges wander.
 *
 * Fields are evaluated in logical pixels (1 tile = 32). Everything is deterministic per map.
 */
import type { MapDef } from "../core/types";

const T = 32;

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Value noise in [-1, 1] with features about `cell` pixels across. */
export function valueNoise(seed: number, cell: number) {
  return (x: number, y: number) => {
    const gx = x / cell, gy = y / cell, x0 = Math.floor(gx), y0 = Math.floor(gy);
    const fx = smooth(gx - x0), fy = smooth(gy - y0);
    const a = hash2(x0, y0, seed), b = hash2(x0 + 1, y0, seed), c = hash2(x0, y0 + 1, seed), d = hash2(x0 + 1, y0 + 1, seed);
    return ((a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy) * 2 - 1;
  };
}

export interface Field {
  (x: number, y: number): number;
  /**
   * The least and most the field can be in the square between tile centres (tx, ty) and (tx + 1, ty + 1),
   * when all four corners are alike; null where an edge runs through.
   */
  range(tx: number, ty: number): [number, number] | null;
}
export interface FieldOpts {
  /** Whether tiles beyond the map's edge count as inside (true for walls: the map's rim is rock). */
  outside: boolean;
  /** Noise strength. 0.1 moves a straight edge by about 3 pixels. */
  amp: number;
  /** Added before the noise; negative pulls the shape inward. */
  bias?: number;
  seed: number;
}

/** Above 0.5 is inside the shape. */
export function makeField(m: MapDef, inside: (x: number, y: number) => boolean, o: FieldOpts): Field {
  const w = m.tiles[0].length, h = m.tiles.length;
  const occ = new Float32Array((w + 2) * (h + 2));
  for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
    const out = x < 0 || y < 0 || x >= w || y >= h;
    occ[(y + 1) * (w + 2) + (x + 1)] = out ? (o.outside ? 1 : 0) : inside(x, y) ? 1 : 0;
  }
  const at = (x: number, y: number) => occ[(Math.max(-1, Math.min(h, y)) + 1) * (w + 2) + (Math.max(-1, Math.min(w, x)) + 1)];
  const n1 = valueNoise(o.seed, 9), n2 = valueNoise(o.seed + 17, 23);
  const bias = o.bias ?? 0;
  const f = (px: number, py: number) => {
    const gx = px / T - 0.5, gy = py / T - 0.5, x0 = Math.floor(gx), y0 = Math.floor(gy), fx = gx - x0, fy = gy - y0;
    const v = (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
    return v + bias + o.amp * (0.6 * n1(px, py) + 0.4 * n2(px, py));
  };
  const range = (tx: number, ty: number): [number, number] | null => {
    const v = at(tx, ty);
    return at(tx + 1, ty) === v && at(tx, ty + 1) === v && at(tx + 1, ty + 1) === v ? [v + bias - o.amp, v + bias + o.amp] : null;
  };
  return Object.assign(f, { range });
}

/**
 * How opaque each logical pixel of the map is in a shape: full where the field (after `shape`, if given)
 * is above `threshold`, with a one-pixel soft edge. Squares with no edge in them are filled in one go;
 * working out the field for every pixel of a large map takes most of a second.
 */
export function maskAlpha(m: MapDef, f: Field, threshold = 0.5, shape: (v: number) => number = (v) => v): Uint8ClampedArray {
  const tw = m.tiles[0].length, th = m.tiles.length, w = tw * T, h = th * T, out = new Uint8ClampedArray(w * h);
  // about one pixel of ramp: the field changes by roughly 1/32 per pixel near an edge
  const alpha = (v: number) => (v >= 0.03 ? 255 : v <= -0.03 ? 0 : Math.round(((v + 0.03) / 0.06) * 255));
  for (let ty = -1; ty < th; ty++) for (let tx = -1; tx < tw; tx++) {
    const x0 = Math.max(0, tx * T + T / 2), x1 = Math.min(w, (tx + 1) * T + T / 2), y0 = Math.max(0, ty * T + T / 2), y1 = Math.min(h, (ty + 1) * T + T / 2);
    const r = f.range(tx, ty);
    if (r) {
      const seen = new Set<number>();
      for (let k = 0; k <= 16; k++) seen.add(alpha(shape(r[0] + ((r[1] - r[0]) * k) / 16) - threshold));
      const [a] = seen;
      if (seen.size === 1 && (a === 0 || a === 255)) { if (a) for (let y = y0; y < y1; y++) out.fill(a, y * w + x0, y * w + x1); continue; }
    }
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) out[y * w + x] = alpha(shape(f(x + 0.5, y + 0.5)) - threshold);
  }
  return out;
}

/** maskAlpha as a canvas. Draw it scaled with smoothing for a clean anti-aliased outline. */
export function maskOf(m: MapDef, f: Field, threshold = 0.5, shape?: (v: number) => number): HTMLCanvasElement {
  const w = m.tiles[0].length * T, h = m.tiles.length * T;
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const c = cv.getContext("2d")!;
  const img = c.createImageData(w, h), a = maskAlpha(m, f, threshold, shape);
  for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = a[i];
  c.putImageData(img, 0, 0);
  return cv;
}

/** Keeps `layer` (a 2x canvas) only where `mask` (a 1x canvas) is opaque. */
export function applyMask(layer: HTMLCanvasElement, mask: HTMLCanvasElement) {
  const c = layer.getContext("2d")!;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = "destination-in";
  c.imageSmoothingEnabled = true;
  c.drawImage(mask, 0, 0, layer.width, layer.height);
  c.restore();
}

/** The tiles within one step (8 directions) of a set, not in it: where a shape may bulge out. */
export function ringOf(m: MapDef, inSet: (x: number, y: number) => boolean): [number, number][] {
  const w = m.tiles[0].length, h = m.tiles.length, out: [number, number][] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (inSet(x, y)) continue;
    let near = false;
    for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && inSet(x + dx, y + dy)) { near = true; break; }
    if (near) out.push([x, y]);
  }
  return out;
}
