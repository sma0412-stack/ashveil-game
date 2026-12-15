/**
 * Painters for the stylised-diorama look: leafy canopies built from hundreds of small leaves lit from
 * the upper left, faceted boulders with moss caps, flower speckles in grass, and dappled sunlight.
 * Everything is seeded so the same map always grows the same things, and the expensive pieces are
 * cached as small canvases drawn at twice the logical resolution.
 */
type RGB = [number, number, number];
const TAU = Math.PI * 2;

function rgb(hex: string): RGB {
  if (hex.startsWith("rgb")) { const v = hex.match(/[\d.]+/g)!.map(Number); return [v[0], v[1], v[2]]; }
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const css = ([r, g, b]: RGB, a = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
const lerp = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** A small seeded random generator (mulberry32). */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** The colours a leaf can take, from the shaded underside to a sunlit tip. */
export function leafRampFor(base: string): RGB[] { return leafRamp(base); }
function leafRamp(base: string): RGB[] {
  const b = rgb(base);
  const deep = lerp(b, [10, 30, 20], 0.62), shadow = lerp(b, [20, 50, 30], 0.32);
  const lit = lerp(b, [190, 230, 80], 0.45), sun = lerp(b, [250, 250, 150], 0.7);
  return [deep, shadow, b, lit, sun];
}
function rampAt(ramp: RGB[], k: number): RGB {
  const x = Math.max(0, Math.min(0.999, k)) * (ramp.length - 1), i = Math.floor(x);
  return lerp(ramp[i], ramp[i + 1], x - i);
}

/**
 * Paint a clump of leaves into c: a dark silhouette, then leaves sorted dark to light so the
 * sunlit ones sit on top. (cx, cy) is the clump centre, r its radius, and `lift` how much more
 * light this clump gets than the canopy's average (top clumps catch more sun).
 */
export function leafClump(c: CanvasRenderingContext2D, ramp: [number, number, number][], cx: number, cy: number, r: number, lift: number, rand: () => number, density = 1) {
  c.fillStyle = css(ramp[0]);
  c.beginPath(); c.arc(cx, cy + r * 0.12, r * 0.98, 0, TAU); c.fill();
  const n = Math.round(r * r * 0.55 * density);
  const leaves: [number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU, d = Math.sqrt(rand()) * r;
    const x = Math.cos(a) * d, y = Math.sin(a) * d * 0.92;
    // light from the upper left: dot product of the surface normal with the light direction
    const nx = x / r, ny = y / r, nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const l = Math.max(0, -nx * 0.55 - ny * 0.62 + nz * 0.56);
    leaves.push([x, y, l * 0.85 + lift + (rand() - 0.5) * 0.22, rand() * TAU]);
  }
  leaves.sort((p, q) => p[2] - q[2]);
  for (const [x, y, l, ang] of leaves) {
    const col = rampAt(ramp, l);
    c.fillStyle = css(col);
    const len = 2.1 + rand() * 1.3;
    c.beginPath(); c.ellipse(cx + x, cy + y, len, len * 0.5, ang, 0, TAU); c.fill();
    if (l > 0.78) { c.fillStyle = css(rampAt(ramp, 1), 0.7); c.beginPath(); c.ellipse(cx + x - 0.4, cy + y - 0.3, len * 0.45, len * 0.22, ang, 0, TAU); c.fill(); }
  }
}

const treeCache = new Map<string, { cv: HTMLCanvasElement; ax: number; ay: number }>();
/**
 * A broadleaf tree: a trunk with a root flare, then a canopy of six to nine leaf clumps. The result
 * is cached; (ax, ay) is where the trunk meets the ground, in the canvas's logical pixels.
 */
export function treeSprite(base: string, variant: number) {
  const key = `${base}|${variant}`;
  const hit = treeCache.get(key);
  if (hit) return hit;
  const W = 64, H = 76, S = 2, ax = 32, ay = 72;
  const cv = document.createElement("canvas"); cv.width = W * S; cv.height = H * S;
  const c = cv.getContext("2d")!; c.scale(S, S);
  const rand = seeded(variant * 7919 + 17);
  const ramp = leafRamp(base);
  // trunk: tapered, darker on the right, a fork near the top
  const bark: RGB = [92, 62, 40];
  c.fillStyle = css(lerp(bark, [30, 20, 15], 0.5));
  c.beginPath(); c.moveTo(ax - 6, ay); c.quadraticCurveTo(ax - 3, ay - 4, ax - 3, ay - 14); c.lineTo(ax - 2, ay - 32); c.lineTo(ax + 3, ay - 32); c.lineTo(ax + 3.5, ay - 14); c.quadraticCurveTo(ax + 4, ay - 4, ax + 7, ay); c.closePath(); c.fill();
  c.fillStyle = css(bark);
  c.beginPath(); c.moveTo(ax - 5, ay - 0.5); c.quadraticCurveTo(ax - 2.5, ay - 4, ax - 2.5, ay - 14); c.lineTo(ax - 1.5, ay - 32); c.lineTo(ax + 0.8, ay - 32); c.lineTo(ax + 0.6, ay - 14); c.quadraticCurveTo(ax + 0.5, ay - 4, ax + 1, ay - 0.5); c.closePath(); c.fill();
  c.strokeStyle = css(lerp(bark, [30, 20, 15], 0.4)); c.lineWidth = 2;
  c.beginPath(); c.moveTo(ax, ay - 24); c.quadraticCurveTo(ax + 6, ay - 30, ax + 10, ay - 38); c.stroke();
  c.beginPath(); c.moveTo(ax - 1, ay - 26); c.quadraticCurveTo(ax - 7, ay - 31, ax - 11, ay - 37); c.stroke();
  // canopy clumps, from the back and bottom to the front and top
  const cy = ay - 44;
  const clumps: [number, number, number][] = [];
  const n = 6 + Math.floor(rand() * 4);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand() * 0.6, d = 7 + rand() * 7;
    clumps.push([Math.cos(a) * d * 1.25, Math.sin(a) * d * 0.85, 9 + rand() * 4]);
  }
  clumps.push([0, -3, 12 + rand() * 2]);
  // seen from above at an angle the canopy top faces the viewer: bottom clumps first, so the
  // upper, sunlit ones overlap them
  clumps.sort((p, q) => q[1] - p[1]);
  for (const [dx, dy, r] of clumps) leafClump(c, ramp, ax + dx, cy + dy, r, -0.1 - dy / 40, rand);
  // a few loose leaves around the silhouette soften it
  for (let i = 0; i < 26; i++) {
    const a = rand() * TAU, d = 18 + rand() * 6;
    const x = ax + Math.cos(a) * d * 1.2, y = cy + Math.sin(a) * d * 0.9;
    c.fillStyle = css(rampAt(ramp, 0.25 + (Math.sin(a) < 0 ? 0.4 : 0) + rand() * 0.2));
    c.beginPath(); c.ellipse(x, y, 2, 1, rand() * TAU, 0, TAU); c.fill();
  }
  const out = { cv, ax, ay };
  treeCache.set(key, out);
  return out;
}

const bushCache = new Map<string, HTMLCanvasElement>();
/** A low shrub, about one tile wide, cached by colour and variant. Anchor at its bottom centre (14, 22). */
export function bushSprite(base: string, variant: number) {
  const key = `${base}|${variant}`;
  const hit = bushCache.get(key);
  if (hit) return hit;
  const cv = document.createElement("canvas"); cv.width = 56; cv.height = 48;
  const c = cv.getContext("2d")!; c.scale(2, 2);
  const rand = seeded(variant * 131 + 7), ramp = leafRamp(base);
  const parts: [number, number, number][] = [[-6, -8, 7], [6, -8, 7], [0, -12, 8]];
  for (const [dx, dy, r] of parts) leafClump(c, ramp, 14 + dx + rand() * 2, 22 + dy, r, -0.05 - dy / 60, rand);
  bushCache.set(key, cv);
  return cv;
}

/**
 * A faceted boulder: a lit top facet, a mid left face, a dark right face, sometimes a moss cap.
 * Drawn straight into c (used when baking map layers).
 */
export function boulder(c: CanvasRenderingContext2D, x: number, y: number, r: number, base: string, rand: () => number, moss?: string) {
  const b = rgb(base);
  const k = 5 + Math.floor(rand() * 3);
  const pts: [number, number][] = [];
  for (let i = 0; i < k; i++) {
    const a = (i / k) * TAU + rand() * 0.5, d = r * (0.8 + rand() * 0.3);
    pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.72]);
  }
  const top: [number, number] = [x - r * 0.18, y - r * 0.38];
  // contact shadow
  c.fillStyle = "rgba(0,0,0,0.28)"; c.beginPath(); c.ellipse(x + 1, y + r * 0.55, r * 1.05, r * 0.35, 0, 0, TAU); c.fill();
  // each side triangle is shaded by which way it faces
  for (let i = 0; i < k; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % k];
    const mx = (ax + bx) / 2 - x, my = (ay + by) / 2 - y;
    const l = (-mx * 0.6 - my * 0.8) / r;
    const col = lerp(b, l > 0 ? [235, 235, 225] : [20, 24, 34], Math.min(0.75, Math.abs(l) * 0.55 + (l > 0 ? 0 : 0.1)));
    c.fillStyle = css(col);
    c.beginPath(); c.moveTo(top[0], top[1]); c.lineTo(ax, ay); c.lineTo(bx, by); c.closePath(); c.fill();
    c.strokeStyle = css(col); c.lineWidth = 0.4; c.stroke();
  }
  if (moss && rand() < 0.55) {
    const m = rgb(moss);
    c.fillStyle = css(lerp(m, [210, 230, 110], 0.25));
    c.beginPath(); c.ellipse(top[0] - r * 0.05, top[1] - r * 0.05, r * 0.55, r * 0.28, -0.2, 0, TAU); c.fill();
    c.fillStyle = css(lerp(m, [240, 250, 160], 0.45), 0.8);
    c.beginPath(); c.ellipse(top[0] - r * 0.2, top[1] - r * 0.14, r * 0.25, r * 0.11, -0.2, 0, TAU); c.fill();
  }
}

/** Tiny flowers scattered over grass: mostly white, some yellow and orange, the way meadows read from above. */
export function flowerSpeckles(c: CanvasRenderingContext2D, px: number, py: number, w: number, h: number, rand: () => number, density: number) {
  const n = Math.floor(density * (w * h) / 64 + rand());
  for (let i = 0; i < n; i++) {
    const x = px + rand() * w, y = py + rand() * h, q = rand();
    const col = q < 0.55 ? "#f6f3e6" : q < 0.8 ? "#ffe066" : q < 0.92 ? "#ff9a3a" : "#d8b0ff";
    c.fillStyle = "rgba(20,40,10,0.35)"; c.fillRect(x + 0.3, y + 0.5, 1, 0.7);
    c.fillStyle = col; c.fillRect(x, y, q < 0.55 ? 0.9 : 1.1, q < 0.55 ? 0.9 : 1.1);
  }
}

let dappleTex: HTMLCanvasElement | null = null;
/**
 * A tiling texture of sun patches and leaf shadow, drawn over sunlit natural maps in world space so
 * it stays put on the ground and drifts only a little, as if a breeze moves the canopy overhead.
 */
export function dappleTexture() {
  if (dappleTex) return dappleTex;
  const S = 256;
  const cv = document.createElement("canvas"); cv.width = S; cv.height = S;
  const c = cv.getContext("2d")!;
  const rand = seeded(424242);
  const blob = (x: number, y: number, r: number, col: string) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = c.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, col); g.addColorStop(1, col.replace(/[\d.]+\)$/, "0)"));
      c.fillStyle = g; c.beginPath(); c.arc(x + ox, y + oy, r, 0, TAU); c.fill();
    }
  };
  // shadow first (alpha encodes darkness), then sun patches cut out of it as bright spots
  for (let i = 0; i < 38; i++) blob(rand() * S, rand() * S, 18 + rand() * 30, "rgba(8,26,20,0.30)");
  for (let i = 0; i < 26; i++) blob(rand() * S, rand() * S, 8 + rand() * 16, "rgba(255,236,160,0.34)");
  dappleTex = cv;
  return cv;
}
