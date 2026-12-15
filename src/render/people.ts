/**
 * People in the overworld, drawn as small pixel-art figures in the manner of classic JRPG sprites:
 * a big head on a short body, three-tone shading lit from the upper left, and a dark outline
 * hugging the silhouette. Each figure is painted pixel by pixel into a small buffer, outlined,
 * cached per outfit, direction and walk frame, and then blitted unsmoothed, so one art pixel is one
 * logical pixel (two screen pixels).
 *
 * Nothing here knows about any particular character: the look comes from an Outfit, which comes
 * from the NPC's optional `outfit` data or, failing that, from a hash of its id.
 */

import type { OutfitSpec } from "../core/types";
export type { OutfitSpec };
export type OutfitStyle = NonNullable<OutfitSpec["style"]>;
export interface Outfit {
  skin: string; hair: string; top: string; bottom: string; accent: string;
  /** Body and headgear archetype. */
  style?: OutfitStyle;
  /** 0 short, 1 long, 2 tied back, 3 spiky. */
  hairStyle: number;
  /** Kept for older data: a cap like the player's. */
  hat?: boolean;
}

const SKINS = ["#f2c9a0", "#e0ac7e", "#c68a5c", "#9a6440", "#6e4428", "#f6d7b8"];
const HAIRS = ["#2a1e18", "#5a3a22", "#a8662e", "#d8b46a", "#7a7a86", "#e8e4dc", "#3a2a4a", "#8a2a22"];
const TOPS = ["#3a6ea8", "#a83a3a", "#3a8a5a", "#8a6a2a", "#6a3a8a", "#2a7a8a", "#c88a2a", "#5a5a6a", "#e0d8c8"];
const BOTTOMS = ["#2a2e3a", "#4a3a2a", "#3a4a5a", "#5a4a3a", "#2a3a2a"];
const STYLES: OutfitStyle[] = ["villager", "villager", "villager", "apron", "hood", "robe"];

function strHash(s: string): number { let h = 0; for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return h >>> 0; }
const pick = <A>(arr: A[], h: number) => arr[h % arr.length];

/** An outfit for an id, with anything given in `spec` taking priority. */
export function outfitFor(id: string, spec?: OutfitSpec): Outfit {
  const h = strHash(id);
  const base: Outfit = {
    skin: pick(SKINS, h), hair: pick(HAIRS, h >>> 3), top: pick(TOPS, h >>> 6), bottom: pick(BOTTOMS, h >>> 10),
    accent: pick(TOPS, h >>> 13), hairStyle: (h >>> 17) % 4, style: pick(STYLES, h >>> 20),
  };
  return { ...base, ...(spec ?? {}) };
}
export const PLAYER_OUTFIT: Outfit = { skin: "#f0c49a", hair: "#3a2418", top: "#c8473a", bottom: "#2e3446", accent: "#f2e6c8", style: "hero", hairStyle: 3 };

// ---------------------------------------------------------------- colour helpers
type RGB = [number, number, number];
function hex(h: string): RGB {
  const n = parseInt(h.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function tone(c: RGB, f: number): RGB {
  return c.map((v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))))) as RGB;
}
/** Three tones: light, base, dark. Shadows lean slightly cool, highlights slightly warm. */
function ramp(h: string): [RGB, RGB, RGB] {
  const b = hex(h);
  const lt = tone(b, 0.28), dk = tone(b, -0.32);
  return [[Math.min(255, lt[0] + 6), lt[1], Math.max(0, lt[2] - 4)], b, [dk[0], dk[1], Math.min(255, dk[2] + 10)]];
}

// ---------------------------------------------------------------- the pixel painter
export const PERSON_W = 26, PERSON_H = 36;
/** Where the feet are inside the buffer. */
const FOOT_X = 13, FOOT_Y = 34;

class Px {
  readonly d = new Uint8ClampedArray(PERSON_W * PERSON_H * 4);
  /** Mirror every write horizontally (to draw facing left from the facing-right art). */
  flip = false;
  set(x: number, y: number, c: RGB) {
    x = Math.round(x); y = Math.round(y);
    if (this.flip) x = PERSON_W - 1 - x;
    if (x < 0 || y < 0 || x >= PERSON_W || y >= PERSON_H) return;
    const i = (y * PERSON_W + x) * 4;
    this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255;
  }
  rect(x: number, y: number, w: number, h: number, c: RGB) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  /** A filled rectangle shaded from the upper left: a light left column and a dark right column and bottom row. */
  block(x: number, y: number, w: number, h: number, r: [RGB, RGB, RGB], lightLeft = true) {
    this.rect(x, y, w, h, r[1]);
    if (w >= 3) { this.rect(lightLeft ? x : x + w - 1, y, 1, h, lightLeft ? r[0] : r[2]); this.rect(lightLeft ? x + w - 1 : x, y, 1, h, lightLeft ? r[2] : r[0]); }
    if (h >= 4) this.rect(x + (w >= 3 ? 1 : 0), y + h - 1, Math.max(1, w - (w >= 3 ? 2 : 0)), 1, r[2]);
  }
  opaque(x: number, y: number) { return x >= 0 && y >= 0 && x < PERSON_W && y < PERSON_H && this.d[(y * PERSON_W + x) * 4 + 3] > 0; }
  /**
   * Outline: every empty pixel touching the figure takes a very dark version of its neighbour's colour,
   * so the outline reads as part of each material rather than a flat black line.
   */
  outline() {
    const src = new Uint8ClampedArray(this.d);
    const at = (x: number, y: number) => (y * PERSON_W + x) * 4;
    for (let y = 0; y < PERSON_H; y++) for (let x = 0; x < PERSON_W; x++) {
      if (src[at(x, y) + 3]) continue;
      let n = -1;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < PERSON_W && yy < PERSON_H && src[at(xx, yy) + 3]) { n = at(xx, yy); break; }
      }
      if (n < 0) continue;
      const i = at(x, y);
      this.d[i] = 18 + src[n] * 0.16; this.d[i + 1] = 12 + src[n + 1] * 0.12; this.d[i + 2] = 24 + src[n + 2] * 0.16; this.d[i + 3] = 255;
    }
  }
}

const EYE: RGB = [28, 20, 34], WHITE: RGB = [250, 246, 236], BLUSH: RGB = [232, 128, 120], BOOT = ramp("#4a3020"), METAL = ramp("#a8b0bc");

interface Pose { dir: number; frame: number }

/** Paints one figure. dir: 0 down, 1 left, 2 right, 3 up. frame: 0 stand, 1 left foot forward, 2 stand, 3 right foot forward. */
function paint(o: Outfit, pose: Pose): Px {
  const p = new Px();
  const style = o.style ?? (o.hat ? "hero" : "villager");
  const skin = ramp(o.skin), hair = ramp(o.hair), top = ramp(o.top), bot = ramp(o.bottom), acc = ramp(o.accent);
  const { dir } = pose;
  const side = dir === 1 || dir === 2;
  p.flip = dir === 1;
  const step = pose.frame === 1 ? 1 : pose.frame === 3 ? -1 : 0;
  const bob = step ? -1 : 0;
  const child = style === "child", robe = style === "robe" || style === "hood" || style === "elder";
  // vertical layout (rows), measured up from the feet
  const legH = child ? 4 : 6, torsoH = child ? 7 : 9;
  const footY = FOOT_Y;
  const hipY = footY - legH + bob;          // top of the legs
  const chestY = hipY - torsoH;             // top of the torso
  const headB = chestY + 1, headT = headB - 12; // head rows headT..headB-1 (12 tall)
  const cx = FOOT_X;

  // ---- legs and boots
  if (!robe) {
    if (side) {
      const front = (k: number) => { const lx = cx - 1 + k * 2; p.block(lx, hipY, 3, legH - 2, bot); p.block(lx, footY - 2, k > 0 ? 4 : 3, 2, BOOT); };
      if (step) { front(-1); front(1); } else { p.block(cx - 1, hipY, 3, legH - 2, bot); p.block(cx - 1, footY - 2, 4, 2, BOOT); }
    } else {
      for (const k of [-1, 1]) {
        const lift = step === k ? 1 : 0, lx = k < 0 ? cx - 4 : cx + 1;
        p.block(lx, hipY, 3, legH - 2 - lift, bot);
        p.block(lx, footY - 2 - lift, 3, 2, BOOT);
      }
    }
  }

  // ---- torso (and robe skirt)
  const tw = side ? 7 : 10, tx = side ? cx - 3 : cx - 5;
  if (robe) {
    // a skirt widening to the ground
    for (let y = chestY; y < footY; y++) {
      const k = (y - chestY) / (footY - chestY);
      const half = Math.round((side ? 3.5 : 5) + k * (side ? 2 : 2.5));
      const x0 = cx - half + (side ? 0 : 0), w = half * 2 + (side ? 0 : 0);
      p.rect(x0, y, w, 1, top[1]); p.set(x0, y, top[0]); p.set(x0 + w - 1, y, top[2]);
      if (!side && (y - chestY) > 4 && (y - chestY) % 4 === 0) p.set(cx + (y % 8 ? 2 : -3), y, top[2]); // folds
    }
    p.rect(cx - (side ? 4 : 6), footY - 1, side ? 9 : 13, 1, top[2]);
    // boot tips peeking out when walking
    if (step && !side) p.rect(step > 0 ? cx - 4 : cx + 1, footY, 3, 1, BOOT[2]);
    if (dir === 0) { p.rect(cx - 1, chestY + 1, 2, footY - chestY - 2, acc[1]); p.rect(cx - 1, chestY + 1, 1, footY - chestY - 2, acc[0]); } // a front panel
  } else {
    p.block(tx, chestY, tw, torsoH, top);
    if (style === "apron" && dir !== 3) { const ax = side ? cx - 1 : cx - 3; p.block(ax, chestY + 2, side ? 4 : 6, torsoH + 1, acc); }
    if (style === "miner" && dir !== 3) { p.rect(tx + 2, chestY, 1, torsoH, bot[1]); p.rect(tx + tw - 3, chestY, 1, torsoH, bot[1]); p.block(cx - 2, chestY + 3, 4, torsoH - 3, bot); }
    // belt
    p.rect(tx, hipY - 2, tw, 1, BOOT[2]);
    if (dir === 0) p.set(cx, hipY - 2, [230, 196, 92]);
    if (style === "guard") { p.block(tx, chestY + 1, tw, 4, METAL); }
    if (style === "hero" && dir !== 3) {
      // scarf knotted at the neck, tails trailing with the walk
      p.rect(tx, chestY, tw, 2, acc[1]); p.rect(tx, chestY, tw, 1, acc[0]);
      if (dir === 0) p.rect(cx + 1, chestY + 2, 2, 3, acc[2]);
      if (side) p.rect(cx - 5 - (step ? 1 : 0), chestY + 1, 3, 2 + (step ? 0 : 1), acc[1]);
    }
    if (style === "hero" && dir === 3) { p.rect(tx, chestY, tw, 2, acc[1]); p.rect(cx - 3, chestY + 2, 2, 4, acc[2]); }
    // a strap across the chest (the player's satchel)
    if (style === "hero" && dir === 0) for (let k = 0; k < torsoH - 2; k++) p.set(tx + 1 + k, chestY + 2 + k, BOOT[1]);
  }

  // ---- arms
  const armY = chestY + 1, armH = child ? 5 : 6;
  const armOf = (ax: number, swing: number, near: boolean) => {
    p.block(ax, armY + swing, 2, armH, top);
    p.rect(ax, armY + swing + armH, 2, 2, near ? skin[1] : skin[2]);
    if (style === "guard") p.rect(ax - (ax < cx ? 1 : 0), armY - 1, 3, 2, METAL[0]);
  };
  if (side) armOf(cx + 1 + step, 0, true);
  else { armOf(tx - 2, step > 0 ? 1 : 0, true); armOf(tx + tw, step < 0 ? 1 : 0, true); }
  if (style === "elder" && dir !== 3) {
    // a walking staff in the near hand
    const sx = side ? cx + 3 + step : tx + tw + 1;
    for (let y = headT + 4; y < footY; y++) p.set(sx, y, [122, 84, 50]);
    p.rect(sx - 1, headT + 2, 3, 3, [150, 108, 64]); p.set(sx, headT + 3, [255, 220, 120]);
  }

  // ---- head: a 12x12 rounded block
  const hx = cx - 6;
  const headRow = (y: number) => { const r = y - headT; return r === 0 || r === 11 ? 2 : r === 1 || r === 10 ? 1 : 0; };
  for (let y = headT; y < headB; y++) {
    const ins = headRow(y);
    p.rect(hx + ins, y, 12 - ins * 2, 1, skin[1]);
    p.set(hx + 11 - ins, y, skin[2]);
  }
  p.rect(hx + 2, headB - 1, 8, 1, skin[2]); // chin shadow

  // ---- face
  const eyeY = headT + 6;
  if (dir === 0) {
    for (const ex of [cx - 3, cx + 2]) { p.rect(ex, eyeY, 1, 2, EYE); p.set(ex, eyeY, style === "hero" ? WHITE : EYE); p.rect(ex - (ex < cx ? 0 : 0), eyeY, 1, 2, EYE); }
    p.set(cx - 3, eyeY, EYE); p.set(cx + 2, eyeY, EYE);
    p.set(cx - 4, eyeY + 2, BLUSH); p.set(cx + 3, eyeY + 2, BLUSH);
    p.rect(cx - 1, eyeY + 3, 2, 1, skin[2]); // mouth
  } else if (side) {
    p.rect(cx + 3, eyeY, 1, 2, EYE);
    p.set(cx + 6, eyeY + 2, skin[1]); // nose
    p.set(cx + 2, eyeY + 2, BLUSH);
  }

  // ---- hair and headgear
  const hs = o.hairStyle;
  const hairRow = (y: number, x0: number, w: number, shadeIdx = 1) => p.rect(x0, y, w, 1, hair[shadeIdx]);
  const crown = () => {
    for (let y = headT - 1; y < headT + 4; y++) { const ins = Math.max(0, headRow(Math.max(y, headT)) - (y < headT ? -1 : 0)); hairRow(y, hx + ins, 12 - ins * 2); }
    hairRow(headT - 1, hx + 3, 6, 0); hairRow(headT, hx + 2, 4, 0);
    if (hs === 3) {
      // three swept tufts rising from the crown
      for (const [bx, ht] of [[hx + 2, 2], [hx + 5, 3], [hx + 8, 2]] as const) for (let k = 1; k <= ht; k++) p.rect(bx + Math.floor(k / 2), headT - 1 - k, 3 - Math.min(2, k - 1), 1, hair[k === 1 ? 1 : 0]);
    }
  };
  const helmet = (r: [RGB, RGB, RGB], plume?: RGB) => {
    for (let y = headT - 2; y < headT + 4; y++) { const ins = y < headT ? 3 - (y - headT + 2) : headRow(y); p.rect(hx + ins - 1, y, 14 - ins * 2, 1, r[1]); }
    p.rect(hx - 1, headT + 3, 14, 1, r[2]); p.rect(hx + 2, headT - 1, 3, 2, r[0]);
    if (plume) for (let y = headT - 5; y < headT - 1; y++) p.rect(cx - 1 + (y - headT + 5 > 2 ? -1 : 0), y, 2, 1, plume);
  };

  if (style === "hood") {
    // hood, lowered over the brow
    const hood = acc;
    for (let y = headT - 1; y < headB + 1; y++) {
      const ins = y < headT ? 2 : headRow(y) === 2 ? 1 : 0;
      if (dir === 0 && y > headT + 3 && y < headB) { p.rect(hx - 1 + ins, y, 2, 1, hood[1]); p.rect(hx + 11 - ins, y, 2, 1, hood[2]); continue; }
      if (side && y > headT + 3 && y < headB) { p.rect(hx - 1 + ins, y, 6, 1, hood[1]); continue; }
      if (dir === 3 || y <= headT + 3) p.rect(hx - 1 + ins, y, 14 - ins * 2, 1, hood[1]);
    }
    p.rect(hx + 1, headT - 1, 5, 1, hood[0]);
    if (dir === 0) { p.rect(hx, headT + 4, 12, 1, hood[2]); }
  } else if (style === "guard") {
    helmet(METAL, acc[1]);
    if (dir === 3) for (let y = headT + 4; y < headB; y++) p.rect(hx, y, 12, 1, hair[1]);
  } else if (style === "miner") {
    helmet(ramp("#d8a830"));
    if (dir !== 3) { const lx = side ? cx + 3 : cx - 1; p.rect(lx, headT, 2, 2, [255, 248, 200]); }
    if (dir === 3) for (let y = headT + 4; y < headB; y++) p.rect(hx, y, 12, 1, hair[1]);
    else if (side) for (let y = headT + 4; y < headT + 8; y++) p.rect(hx, y, 4, 1, hair[1]);
  } else {
    // bare hair
    crown();
    if (dir === 0) {
      // fringe with a parting, and side locks
      hairRow(headT + 4, hx, 3); hairRow(headT + 4, hx + 5, 2); hairRow(headT + 4, hx + 9, 3);
      const lock = hs === 1 ? 9 : 3;
      for (let y = headT + 4; y < headT + 4 + lock; y++) { p.set(hx, y, hair[1]); p.set(hx + 11, y, hair[2]); if (hs === 1) { p.set(hx - 1, y, hair[2]); p.set(hx + 12, y, hair[2]); } }
    } else if (side) {
      // hair covers the back half of the head
      // hair over the back of the head, tapering down the nape; an ear marks where the face begins
      const end = hs === 1 ? headB + 3 : headB - 2;
      for (let y = headT + 4; y < end; y++) {
        const w = y < headT + 7 ? 6 : hs === 1 ? 5 : 4;
        p.rect(hx + headRow(Math.min(y, headB - 1)) - (hs === 1 && y >= headB ? 0 : 0), y, w, 1, hair[y >= end - 2 ? 2 : 1]);
      }
      hairRow(headT + 4, hx + 6, 5); p.set(hx + 11, headT + 5, hair[1]);
      p.set(hx + 6, eyeY + 1, skin[2]); p.set(hx + 6, eyeY + 2, skin[2]);
    } else {
      for (let y = headT + 4; y < headB + (hs === 1 ? 4 : 0); y++) { const ins = y >= headB ? 2 : headRow(y); p.rect(hx + ins, y, 12 - ins * 2, 1, hair[y > headB - 3 ? 2 : 1]); }
      p.rect(hx + 2, headT + 1, 3, 1, hair[0]); // a highlight on the crown
    }
    if (hs === 2) {
      // a tail tied at the back: a knot and a short hanging lock
      if (side) { p.rect(hx - 2, headT + 4, 3, 3, hair[1]); p.set(hx - 2, headT + 4, hair[0]); p.rect(hx - 2, headT + 7, 2, 4, hair[2]); }
      else if (dir === 3) { p.rect(cx - 1, headT + 6, 3, 2, hair[2]); p.rect(cx - 1, headB, 2, 4, hair[1]); }
      else { p.set(hx - 1, headT + 6, hair[2]); p.set(hx + 12, headT + 6, hair[2]); }
    }
  }
  if (style === "elder" && dir === 0) {
    // a long white beard
    const b = ramp("#e8e4dc");
    for (let y = eyeY + 2; y < chestY + 6; y++) { const w = y < headB ? 8 : 6 - Math.floor((y - headB) / 2); p.rect(cx - Math.ceil(w / 2), y, Math.max(2, w), 1, b[(y % 2) as 0 | 1]); }
    p.rect(cx - 3, eyeY - 1, 2, 1, b[0]); p.rect(cx + 1, eyeY - 1, 2, 1, b[0]); // brows
  }
  if (style === "elder" && side) {
    const b = ramp("#e8e4dc");
    for (let y = eyeY + 2; y < chestY + 5; y++) { const k = y - eyeY - 2; p.rect(cx + 1 + Math.floor(k / 3), y, Math.max(1, 5 - Math.floor(k / 2)), 1, b[(y % 2) as 0 | 1]); }
    p.rect(cx + 2, eyeY - 1, 3, 1, b[0]);
  }
  if (style === "hero") {
    // the player's cap: crown in the outfit colour, a band, a short brim
    for (let y = headT - 1; y < headT + 4; y++) { const ins = y < headT ? 2 : headRow(y); p.rect(hx + ins - (y > headT + 1 ? 1 : 0), y, 12 - ins * 2 + (y > headT + 1 ? 2 : 0), 1, top[y === headT - 1 ? 0 : 1]); }
    p.rect(hx - 1, headT + 3, 14, 1, acc[1]);
    if (dir === 0) p.rect(hx + 1, headT + 4, 10, 1, top[2]);
    else if (side) p.rect(cx + 2, headT + 3, 6, 2, top[2]);
    p.set(hx + 3, headT, top[0]); p.set(hx + 4, headT, top[0]);
  }

  // ---- the near arm again for side views, over the body
  if (side) { /* already drawn in front; nothing more */ }
  p.outline();
  return p;
}

const cache = new Map<string, HTMLCanvasElement>();
function figure(o: Outfit, dir: number, frame: number): HTMLCanvasElement {
  const key = `${o.skin}${o.hair}${o.top}${o.bottom}${o.accent}${o.style}${o.hairStyle}${o.hat ? 1 : 0}:${dir}:${frame}`;
  let cv = cache.get(key);
  if (!cv) {
    const px = paint(o, { dir, frame });
    cv = document.createElement("canvas");
    cv.width = PERSON_W; cv.height = PERSON_H;
    const img = new ImageData(PERSON_W, PERSON_H);
    img.data.set(px.d);
    cv.getContext("2d")!.putImageData(img, 0, 0);
    if (cache.size > 600) cache.clear();
    cache.set(key, cv);
  }
  return cv;
}

/** Walk frame from a running phase in radians: two steps per cycle with a standing frame between. */
export function walkFrame(phase: number, moving: boolean): number {
  if (!moving) return 0;
  const q = Math.floor((((phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 2));
  return [1, 2, 3, 0][q];
}

/** A person standing with their feet at (x, fy). `phase` drives the walk cycle. */
export function drawPerson(c: CanvasRenderingContext2D, x: number, fy: number, dir: number, phase: number, moving: boolean, o: Outfit) {
  c.fillStyle = "rgba(0,0,0,0.3)"; c.beginPath(); c.ellipse(x, fy, 8, 2.8, 0, 0, Math.PI * 2); c.fill();
  const cv = figure(o, dir, walkFrame(phase, moving));
  const smooth = c.imageSmoothingEnabled;
  c.imageSmoothingEnabled = false;
  c.drawImage(cv, Math.round(x - FOOT_X - 0.5), Math.round(fy - FOOT_Y - 0.5) + 1);
  c.imageSmoothingEnabled = smooth;
}

/** For tests and tools: the painted pixels of one figure, without a DOM. */
export function paintPerson(o: Outfit, dir: number, frame: number): Uint8ClampedArray { return paint(o, { dir, frame }).d; }
