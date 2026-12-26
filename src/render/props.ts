/**
 * Scenery: what stands on a map besides rock, trees, water and houses. Each kind is a short recipe of plain
 * solids (boxes, posts, balls...), so the lit 3D view and the flat 2D view draw the same thing, and a map only
 * names it (`look` in its legend). Coordinates are tiles from the top left of the thing: x right, z down the
 * map, y up from the ground (`y` is where a part's foot is).
 */
import type { MapDef, PropLook, TileDef } from "../core/types";

export type Shape = "box" | "post" | "taper" | "cone" | "ball" | "dome" | "gem" | "ring" | "roof";
export type Finish = "matte" | "metal" | "gloss" | "glow";
export interface Part { s: Shape; x: number; z: number; y: number; w: number; h: number; d: number; c: string; m: Finish; rx: number; ry: number; rz: number }
export interface PropLight { x: number; z: number; y: number; c: string; power: number; range: number; flicker: number }
export interface Prop { parts: Part[]; lights: PropLight[] }
interface Site {
  /** Size in tiles: more than one for things made as one block. */
  w: number; h: number; color: string | undefined; accent: string;
  /** Colour of what shines on it, or null while it is dark (`glow: ""`). */
  glow: string | null;
  r: () => number;
  /** The same look stands there (from the thing's first tile). */
  near: (dx: number, dy: number) => boolean;
  at: (dx: number, dy: number) => TileDef | undefined;
}
type Extra = Partial<Pick<Part, "m" | "rx" | "ry" | "rz">>;

const BLOCKS = new Set<PropLook>(["boiler", "boat", "furnace", "tent", "telescope", "orrery", "heart", "wreck"]);
/** Looks that are only painted on the ground (src/render/overworld.ts), some with a few raised parts. */
export const FLOOR_LOOKS = new Set<string>(["planks", "ice", "grate", "rail", "rug", "steps", "stars", "lava", "flowers"]);

class Kit implements Prop {
  parts: Part[] = []; lights: PropLight[] = [];
  private add(s: Shape, x: number, z: number, y: number, w: number, h: number, d: number, c: string, o: Extra = {}): this {
    this.parts.push({ s, x, z, y, w, h, d, c, m: "matte", rx: 0, ry: 0, rz: 0, ...o }); return this;
  }
  box(x: number, z: number, y: number, w: number, h: number, d: number, c: string, o?: Extra) { return this.add("box", x, z, y, w, h, d, c, o); }
  roof(x: number, z: number, y: number, w: number, h: number, d: number, c: string, o?: Extra) { return this.add("roof", x, z, y, w, h, d, c, o); }
  post(x: number, z: number, y: number, w: number, h: number, c: string, o?: Extra) { return this.add("post", x, z, y, w, h, w, c, o); }
  taper(x: number, z: number, y: number, w: number, h: number, c: string, o?: Extra) { return this.add("taper", x, z, y, w, h, w, c, o); }
  cone(x: number, z: number, y: number, w: number, h: number, c: string, o?: Extra) { return this.add("cone", x, z, y, w, h, w, c, o); }
  ball(x: number, z: number, y: number, w: number, c: string, o?: Extra & { h?: number }) { return this.add("ball", x, z, y, w, o?.h ?? w, w, c, o); }
  dome(x: number, z: number, y: number, w: number, h: number, c: string, o?: Extra) { return this.add("dome", x, z, y, w, h, w, c, o); }
  gem(x: number, z: number, y: number, w: number, h: number, c: string, o?: Extra) { return this.add("gem", x, z, y, w, h, w, c, o); }
  ring(x: number, z: number, y: number, w: number, c: string, o?: Extra & { d?: number }) { return this.add("ring", x, z, y, w, w, o?.d ?? w, c, o); }
  light(x: number, z: number, y: number, c: string, power: number, range: number, flicker = 0.05) { this.lights.push({ x, z, y, c, power, range, flicker }); return this; }
}

/** Lighter (f > 0) or darker (f < 0). */
export function tone(c: string, f: number): string {
  const n = parseInt(c.slice(1), 16), ch = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, "0")).join("");
}
const metal: Extra = { m: "metal" }, shine: Extra = { m: "glow" }, gloss: Extra = { m: "gloss" };

const wood = "#7a5636", iron = "#4a5058", stone = "#9a948a";
const crate = (k: Kit, x: number, z: number, y: number, s: number, c: string, ry: number) => k.box(x, z, y, s, s * 0.9, s, c, { ry }).box(x, z, y + s * 0.34, s * 1.04, s * 0.1, s * 1.04, tone(c, -0.35), { ry }).box(x, z, y + s * 0.8, s * 1.04, s * 0.1, s * 1.04, tone(c, -0.35), { ry });
const cluster = (k: Kit, s: Site, c: string, n: number, tall: number) => {
  for (let i = 0; i < n; i++) k.gem(0.5 + (s.r() - 0.5) * 0.5, 0.55 + (s.r() - 0.5) * 0.35, -0.2, 0.26 + s.r() * 0.2, tall * (0.45 + s.r() * 0.75), tone(c, s.r() * 0.35 - 0.1), { m: s.glow === null ? "gloss" : "glow", rx: (s.r() - 0.5) * 0.5, rz: (s.r() - 0.5) * 0.7, ry: s.r() * 3 });
};
/** A person cut in stone or built from steel, about a tile and a half tall. */
const figure = (k: Kit, c: string, y: number, o?: Extra) => k.taper(0.5, 0.55, y, 0.42, 0.72, c, o).box(0.5, 0.55, y + 0.62, 0.52, 0.16, 0.24, tone(c, 0.06), o)
  .post(0.25, 0.58, y + 0.2, 0.12, 0.5, c, { ...o, rz: 0.14 }).post(0.75, 0.58, y + 0.2, 0.12, 0.5, c, { ...o, rz: -0.14 }).ball(0.5, 0.55, y + 0.78, 0.28, tone(c, 0.08), o);

const RECIPES: Record<Exclude<PropLook, "ice" | "grate" | "rug" | "steps" | "stars" | "lava" | "fall">, (s: Site, k: Kit) => void> = {
  planks: (s, k) => {
    const c = s.color ?? wood, along = s.near(-1, 0) || s.near(1, 0), open = (t?: TileDef) => t?.look === "water" || t?.look === "ledge" || t?.look === "lava";
    for (let i = 0; i < 4; i++) { const u = (i + 0.5) / 4, col = tone(c, (s.r() - 0.5) * 0.3); if (along) k.box(u, 0.5, 0, 0.22, 0.05, 1.02, col); else k.box(0.5, u, 0, 1.02, 0.05, 0.22, col); }
    const rail = (x: number, z: number, w: number, d: number) => k.box(x, z, 0.42, w, 0.05, d, tone(c, 0.15)).post(x - (w > d ? 0.45 : 0), z - (w > d ? 0 : 0.45), 0, 0.09, 0.5, tone(c, -0.25));
    if (open(s.at(0, -1))) rail(0.5, 0.04, 1, 0.04); if (open(s.at(0, 1))) rail(0.5, 0.97, 1, 0.04);
    if (open(s.at(-1, 0))) rail(0.04, 0.5, 0.04, 1); if (open(s.at(1, 0))) rail(0.96, 0.5, 0.04, 1);
  },
  rail: (s, k) => {
    const c = s.color ?? "#8a8f98", across = s.near(-1, 0) || s.near(1, 0);
    for (let i = 0; i < 3; i++) { const u = (i + 0.5) / 3; if (across) k.box(u, 0.5, 0, 0.14, 0.04, 0.8, "#5a4430"); else k.box(0.5, u, 0, 0.8, 0.04, 0.14, "#5a4430"); }
    for (const o of [0.24, 0.76]) if (across) k.box(0.5, o, 0.03, 1, 0.06, 0.06, c, metal); else k.box(o, 0.5, 0.03, 0.06, 0.06, 1, c, metal);
  },
  flowers: (s, k) => { const cols = s.color ? [s.color, tone(s.color, 0.35), "#fff4e0"] : ["#e84a5a", "#f4d24a", "#fff4e0", "#c890ff"]; for (let i = 0; i < 7; i++) { const x = 0.1 + s.r() * 0.8, z = 0.1 + s.r() * 0.8, h = 0.12 + s.r() * 0.12; k.post(x, z, 0, 0.025, h, "#4f8a3a").ball(x, z, h - 0.03, 0.11, cols[Math.floor(s.r() * cols.length)]); } },
  pipe: (s, k) => {
    const c = s.color ?? "#9a6a48", l = s.near(-1, 0), r = s.near(1, 0), u = s.near(0, -1), d = s.near(0, 1);
    for (const [y, w] of [[0.12, 0.34], [0.62, 0.22]]) {
      if (l || r || (!u && !d)) k.post(0.5, 0.45, y + w / 2 - 0.5, w, 1.02, c, { m: "metal", rz: Math.PI / 2 });
      if (u || d) k.post(0.5, 0.5, y + w / 2 - 0.5, w, 1.02, c, { m: "metal", rx: Math.PI / 2 });
    }
    k.ring(0.5, 0.45, 0.06, 0.52, tone(c, -0.3), { m: "metal", ry: u || d ? 0 : Math.PI / 2 }).post(0.5, 0.45, 0, 0.12, 0.7, tone(c, -0.4), metal);
    if (s.r() < 0.3) k.ring(0.5, 0.62, 0.78, 0.3, "#c0392b", { m: "metal", rx: Math.PI / 2 }).post(0.5, 0.62, 0.6, 0.06, 0.32, tone(c, -0.4), metal);
  },
  pump: (s, k) => {
    const c = s.color ?? "#5f7480";
    k.box(0.5, 0.5, 0, 0.92, 0.3, 0.8, tone(c, -0.3), metal).post(0.36, 0.48, 0.3, 0.48, 0.8, c, metal).dome(0.36, 0.48, 1.1, 0.48, 0.2, tone(c, 0.15), metal)
      .box(0.78, 0.5, 0.3, 0.26, 0.62, 0.4, tone(c, -0.12), metal).ring(0.78, 0.74, 0.44, 0.32, "#b04a3a", metal);
    if (s.glow !== null) k.ball(0.36, 0.72, 0.64, 0.16, s.glow, shine).light(0.36, 0.95, 0.8, s.glow, 1.6, 3);
    else k.ball(0.36, 0.72, 0.64, 0.16, "#22282c", gloss);
  },
  boiler: (s, k) => {
    const c = s.color ?? "#6a5a50", r = Math.min(1.5, s.h * 0.85);
    k.post(s.w / 2, s.h / 2, r / 2 + 0.12 - s.w / 2 + 0.1, r, s.w - 0.2, c, { m: "metal", rz: Math.PI / 2 });
    for (let i = 0; i <= s.w; i++) k.ring(0.15 + (i / s.w) * (s.w - 0.3), s.h / 2, 0.05, r * 1.12, tone(c, -0.35), { m: "metal", ry: Math.PI / 2 });
    k.post(s.w - 0.6, s.h / 2 - 0.1, r, 0.26, 1.1, tone(c, -0.25), metal).box(s.w / 2, s.h / 2, 0, s.w - 0.5, 0.2, s.h * 0.6, "#3a3632", metal);
    if (s.glow !== null) for (let i = 0; i < s.w; i++) k.ball(i + 0.5, s.h / 2 + r * 0.5, r * 0.5, 0.18, s.glow, shine);
    if (s.glow !== null) k.light(s.w / 2, s.h + 0.3, 0.8, s.glow, 2.4, 4, 0.12);
  },
  gear: (s, k) => {
    const c = s.color ?? "#a8804a", big = 0.9 + s.r() * 0.35;
    k.ring(0.5, 0.45, 0, big, c, { m: "metal", d: 1.4, rx: -0.15 }).post(0.5, 0.45, big / 2 - 0.09, 0.2, 0.18, tone(c, -0.3), { m: "metal", rx: Math.PI / 2 });
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; k.box(0.5 + Math.cos(a) * big * 0.5, 0.45, big / 2 - 0.07 + Math.sin(a) * big * 0.5, 0.15, 0.14, 0.16, tone(c, -0.1), { m: "metal", rz: a }); }
    for (const a of [0.4, 1.45, 2.5]) k.box(0.5, 0.45, big / 2 - 0.04, big * 0.8, 0.08, 0.08, tone(c, -0.2), { m: "metal", rz: a });
  },
  beacon: (s, k) => {
    const c = s.color ?? "#7c868c";
    k.taper(0.5, 0.55, 0, 0.6, 1.1, c).ring(0.5, 0.55, 0.87, 0.5, tone(c, -0.3), { m: "metal", rx: Math.PI / 2 }).cone(0.5, 0.55, 1.52, 0.5, 0.26, tone(c, -0.35), metal);
    for (const a of [0.8, 2.36, 3.93, 5.5]) k.post(0.5 + Math.cos(a) * 0.17, 0.55 + Math.sin(a) * 0.17, 1.1, 0.04, 0.44, tone(c, -0.4), metal);
    if (s.glow !== null) k.ball(0.5, 0.55, 1.14, 0.34, s.glow, shine).light(0.5, 0.8, 1.4, s.glow, 7, 8, 0.03);
    else k.ball(0.5, 0.55, 1.14, 0.3, "#2a3238", gloss);
  },
  boat: (s, k) => {
    const c = s.color ?? "#7a4e34", L = s.w - 0.3, D = Math.min(1.1, s.h * 0.75), z = s.h / 2;
    k.box(s.w / 2, z, 0.05, L * 0.8, 0.12, D * 0.7, tone(c, -0.25));
    for (const q of [-1, 1]) k.box(s.w / 2, z + q * D * 0.42, 0.1, L * 0.82, 0.36, 0.08, c, { rx: q * 0.25 }).box(s.w / 2, z + q * D * 0.47, 0.42, L * 0.86, 0.06, 0.12, tone(c, 0.25), { rx: q * 0.25 });
    k.gem(0.3 + L * 0.02, z, 0.08, 0.7, 0.42, c, { rz: 0 }).gem(s.w - 0.3 - L * 0.02, z, 0.08, 0.7, 0.42, c).box(s.w * 0.4, z, 0.34, 0.2, 0.05, D * 0.85, tone(c, 0.3)).box(s.w * 0.65, z, 0.34, 0.2, 0.05, D * 0.85, tone(c, 0.3));
    k.post(s.w * 0.82, z, 0.2, 0.06, 0.95, tone(c, -0.3)); if (s.glow !== null) k.ball(s.w * 0.82, z + 0.06, 1.1, 0.2, s.glow, shine).light(s.w * 0.82, z + 0.4, 1.1, s.glow, 2.6, 4);
  },
  wreck: (s, k) => {
    const c = s.color ?? "#5c5248", z = s.h / 2;
    k.box(s.w / 2, z, 0, s.w * 0.8, 0.5, s.h * 0.55, c, { rz: 0.12, ry: 0.2 }).box(s.w * 0.3, z + 0.2, 0.3, s.w * 0.3, 0.6, 0.12, tone(c, -0.2), { rz: 0.5 }).post(s.w * 0.7, z, 0.3, 0.12, 1.2, tone(c, -0.3), { rz: -0.6 });
    for (let i = 0; i < 5; i++) k.box(0.3 + s.r() * (s.w - 0.6), s.h * (0.6 + s.r() * 0.35), 0, 0.3 + s.r() * 0.3, 0.14, 0.2, tone(c, s.r() * 0.3 - 0.2), { ry: s.r() * 3, rz: s.r() * 0.4 });
  },
  crate: (s, k) => {
    const c = s.color ?? "#9a7044", n = 1 + Math.floor(s.r() * 3);
    crate(k, n > 1 ? 0.32 : 0.5, 0.56, 0, 0.6, c, (s.r() - 0.5) * 0.3); if (n > 1) crate(k, 0.8, 0.5, 0, 0.42, tone(c, 0.1), (s.r() - 0.5) * 0.5); if (n > 2) crate(k, 0.36, 0.52, 0.55, 0.42, tone(c, -0.08), 0.3 + s.r() * 0.5);
  },
  barrel: (s, k) => {
    const c = s.color ?? "#80583a", one = (x: number, z: number) => k.post(x, z, 0, 0.44, 0.62, c).ring(x, z, 0.0, 0.5, "#50565c", { m: "metal", rx: Math.PI / 2 }).ring(x, z, 0.24, 0.5, "#50565c", { m: "metal", rx: Math.PI / 2 }).post(x, z, 0.62, 0.36, 0.03, tone(c, -0.35));
    one(0.34, 0.45); if (s.r() < 0.6) one(0.74, 0.68);
    if (s.glow && s.glow !== s.accent) k.ball(0.34, 0.45, 0.58, 0.3, s.glow, { m: "glow", h: 0.12 }).light(0.4, 0.8, 0.7, s.glow, 1.4, 2.6);
  },
  cart: (s, k) => {
    const c = s.color ?? "#6a5a4c";
    k.box(0.5, 0.52, 0.2, 0.86, 0.08, 0.56, tone(c, -0.3), metal);
    for (const q of [-1, 1]) k.box(0.5, 0.52 + q * 0.28, 0.26, 0.9, 0.4, 0.05, c, { m: "metal", rx: q * 0.2 }).box(0.5 + q * 0.42, 0.52, 0.26, 0.05, 0.4, 0.56, c, { m: "metal", rz: -q * 0.2 });
    for (const [x, z] of [[0.24, 0.84], [0.76, 0.84], [0.24, 0.22], [0.76, 0.22]]) k.post(x, z, 0.02, 0.24, 0.06, "#30343a", { m: "metal", rx: Math.PI / 2 });
    for (let i = 0; i < 6; i++) k.gem(0.24 + s.r() * 0.52, 0.36 + s.r() * 0.32, 0.5 + s.r() * 0.08, 0.24, 0.24, i % 3 ? "#5a5450" : s.glow ?? "#c87a3a", { m: i % 3 || !s.glow ? "matte" : "glow", ry: s.r() * 3, rx: s.r() });
  },
  fence: (s, k) => {
    const c = s.color ?? "#3a4246", l = s.near(-1, 0), r = s.near(1, 0), u = s.near(0, -1), d = s.near(0, 1);
    k.post(0.5, 0.5, 0, 0.1, 0.72, tone(c, -0.1), metal).ball(0.5, 0.5, 0.68, 0.14, tone(c, 0.2), metal);
    for (const y of [0.2, 0.52]) { if (l) k.box(0.25, 0.5, y, 0.5, 0.05, 0.04, c, metal); if (r) k.box(0.75, 0.5, y, 0.5, 0.05, 0.04, c, metal); if (u) k.box(0.5, 0.25, y, 0.04, 0.05, 0.5, c, metal); if (d) k.box(0.5, 0.75, y, 0.04, 0.05, 0.5, c, metal); }
    for (const [on, x, z] of [[l, 0.12, 0.5], [l, 0.3, 0.5], [r, 0.7, 0.5], [r, 0.88, 0.5], [u, 0.5, 0.12], [u, 0.5, 0.3], [d, 0.5, 0.7], [d, 0.5, 0.88]] as [boolean, number, number][]) if (on) k.post(x, z, 0.02, 0.035, 0.66, c, metal);
  },
  sign: (s, k) => { const c = s.color ?? "#8a6440"; k.post(0.5, 0.55, 0, 0.09, 0.85, tone(c, -0.35)).box(0.5, 0.6, 0.5, 0.78, 0.36, 0.07, c, { rz: 0.03 }).box(0.5, 0.65, 0.66, 0.52, 0.03, 0.02, tone(c, -0.5)).box(0.46, 0.65, 0.58, 0.44, 0.03, 0.02, tone(c, -0.5)); },
  pillar: (s, k) => {
    const c = s.color ?? stone, broken = s.r() < 0.3, h = broken ? 0.7 + s.r() * 0.6 : 2.1;
    k.box(0.5, 0.52, 0, 0.86, 0.16, 0.8, tone(c, -0.12)).post(0.5, 0.52, 0.16, 0.62, h, c).ring(0.5, 0.52, 0.16 - 0.24, 0.72, tone(c, -0.15), { rx: Math.PI / 2 });
    if (broken) k.gem(0.5, 0.52, h + 0.02, 0.56, 0.3, tone(c, 0.06), { ry: s.r() * 3 }).box(0.86, 0.92, 0, 0.3, 0.2, 0.26, tone(c, -0.06), { ry: s.r() * 2 }); else k.box(0.5, 0.52, h + 0.16, 0.84, 0.2, 0.78, tone(c, 0.08));
  },
  statue: (s, k) => { const c = s.color ?? "#a8a296"; k.box(0.5, 0.55, 0, 0.86, 0.36, 0.76, tone(c, -0.22)).box(0.5, 0.55, 0.36, 0.7, 0.07, 0.62, tone(c, -0.05)); figure(k, c, 0.42).post(0.82, 0.62, 0.42, 0.06, 1.15, tone(c, -0.15)); },
  automaton: (s, k) => { const c = s.color ?? "#8b939c"; figure(k, c, 0.04, metal).ring(0.5, 0.55, 0.34, 0.5, "#b08a4a", { m: "metal", rx: Math.PI / 2 }); if (s.glow !== null) k.ball(0.5, 0.68, 0.89, 0.12, s.glow, shine).ball(0.5, 0.68, 0.5, 0.14, s.glow, shine).light(0.5, 0.9, 0.9, s.glow, 1.2, 2.4); },
  banner: (s, k) => { const c = s.color ?? s.accent; k.post(0.5, 0.45, 0, 0.07, 1.9, "#4a4038").box(0.5, 0.48, 1.78, 0.74, 0.06, 0.06, "#c8a050", metal).box(0.5, 0.5, 0.72, 0.62, 1.06, 0.035, c).box(0.5, 0.52, 0.66, 0.62, 0.08, 0.03, tone(c, -0.35)).gem(0.5, 0.53, 1.12, 0.26, 0.34, "#f0d890").ball(0.5, 0.45, 1.86, 0.13, "#e0b860", metal); },
  crystal: (s, k) => { const c = s.color ?? s.accent; cluster(k, s, c, 6, 1.5); if (s.glow !== null) k.light(0.5, 0.9, 0.7, c, 3.2, 4.5, 0.12); },
  coral: (s, k) => {
    const c = s.glow ?? s.color ?? s.accent;
    for (let i = 0; i < 7; i++) { const x = 0.15 + s.r() * 0.7, z = 0.25 + s.r() * 0.6, h = 0.25 + s.r() * 0.6, l = (s.r() - 0.5) * 0.5; k.taper(x, z, 0, 0.08, h, tone(c, -0.55), { rz: l }).ball(x - Math.sin(l) * h * 0.5, z, h - 0.04, 0.12 + s.r() * 0.08, tone(c, s.r() * 0.3), s.glow === null ? gloss : shine); }
    if (s.glow !== null) k.light(0.5, 0.8, 0.5, c, 1.8, 3, 0.2);
  },
  mushroom: (s, k) => {
    const c = s.glow ?? s.color ?? s.accent;
    for (let i = 0; i < 3; i++) { const x = [0.5, 0.2, 0.8][i], z = [0.5, 0.72, 0.68][i], h = [1, 0.45, 0.6][i] * (0.8 + s.r() * 0.4), w = [0.85, 0.42, 0.5][i]; k.taper(x, z, 0, w * 0.24, h, "#e6dcc4").dome(x, z, h - 0.03, w, w * 0.42, c, i === 0 && s.glow !== null ? shine : {}).ring(x, z, h - w * 0.5, w * 0.98, tone(c, -0.3), { rx: Math.PI / 2 }); }
    if (s.glow !== null) k.light(0.5, 0.9, 0.7, c, 2.2, 3.6, 0.1);
  },
  anvil: (s, k) => { k.taper(0.5, 0.55, 0, 0.6, 0.32, "#5a4430").box(0.5, 0.55, 0.32, 0.34, 0.14, 0.24, "#3a3e46", metal).box(0.5, 0.55, 0.46, 0.72, 0.16, 0.32, s.color ?? "#565c66", metal).cone(0.93, 0.55, 0.38, 0.28, 0.32, s.color ?? "#565c66", { m: "metal", rz: -Math.PI / 2 }); },
  furnace: (s, k) => {
    const c = s.color ?? "#6e4a3c", g = s.glow;
    k.box(s.w / 2, s.h / 2, 0, s.w - 0.1, 1.5, s.h - 0.2, c).box(s.w / 2, s.h / 2, 1.5, s.w * 0.72, 0.5, s.h * 0.7, tone(c, -0.15)).box(s.w / 2, s.h * 0.4, 2, 0.6, 1, 0.5, tone(c, -0.3));
    for (let i = 0; i < s.w * 2; i++) k.box(0.3 + i * 0.5, s.h - 0.08, 0.5 + (i % 2) * 0.5, 0.36, 0.12, 0.04, tone(c, 0.12));
    k.box(s.w / 2, s.h - 0.12, 0.12, 0.98, 0.78, 0.08, "#241814").dome(s.w / 2, s.h - 0.12, 0.88, 1, 0.3, tone(c, -0.35));
    if (g !== null) k.box(s.w / 2, s.h - 0.07, 0.14, 0.78, 0.6, 0.04, g, shine).box(s.w / 2, s.h - 0.05, 0.14, 0.5, 0.36, 0.04, tone(g, 0.5), shine).light(s.w / 2, s.h + 0.5, 0.6, g, 6, 6, 0.25);
  },
  grave: (s, k) => { const c = s.color ?? "#8c8a90", l = (s.r() - 0.5) * 0.16; k.box(0.5, 0.5, 0, 0.7, 0.12, 0.5, tone(c, -0.25)).box(0.5, 0.45, 0.1, 0.5, 0.56, 0.14, c, { rz: l }).post(0.5, 0.45, 0.41, 0.5, 0.14, tone(c, 0.05), { rx: Math.PI / 2, rz: l }); if (s.glow !== null) k.post(0.28, 0.76, 0.02, 0.08, 0.16, "#f0e6d0").ball(0.28, 0.76, 0.18, 0.09, s.glow, shine).light(0.3, 0.9, 0.5, s.glow, 1, 2.2, 0.3); },
  marker: (s, k) => { const c = s.color ?? "#8a6a4c", h = 0.6 + s.r() * 0.3; k.box(0.5, 0.52, 0, 0.18, h, 0.06, c, { rz: (s.r() - 0.5) * 0.12 }).roof(0.5, 0.52, h, 0.34, 0.12, 0.2, tone(c, -0.4)).box(0.5, 0.56, h * 0.35, 0.05, h * 0.45, 0.01, "#2a2020"); if (s.glow !== null && s.r() < 0.5) k.ball(0.74, 0.7, 0.02, 0.1, s.glow, shine); },
  torii: (s, k) => {
    const c = s.color ?? "#b83a30";
    k.post(0.5, 0.5, 0, 0.24, 2.3, c).post(0.5, 0.5, 0, 0.34, 0.2, "#2c2628");
    let n = 0; for (let i = 1; i <= 6; i++) if (s.near(i, 0)) { n = i; break; }
    if (n > 1 && !s.near(-n, 0)) k.box(0.5 + n / 2, 0.5, 1.75, n + 0.5, 0.16, 0.18, c).box(0.5 + n / 2, 0.5, 2.3, n + 1.3, 0.2, 0.34, "#2c2628").box(0.5 + n / 2, 0.5, 2.18, n + 1, 0.14, 0.26, c).box(0.5 + n / 2, 0.5, 1.9, 0.34, 0.3, 0.1, "#e0c070");
  },
  lantern: (s, k) => { const c = s.color ?? "#94908a"; k.box(0.5, 0.55, 0, 0.5, 0.12, 0.46, tone(c, -0.2)).post(0.5, 0.55, 0.12, 0.2, 0.52, c).box(0.5, 0.55, 0.64, 0.46, 0.08, 0.42, tone(c, -0.1)).box(0.5, 0.55, 1.0, 0.36, 0.05, 0.34, tone(c, -0.1)).cone(0.5, 0.55, 1.03, 0.78, 0.26, tone(c, -0.25)).ball(0.5, 0.55, 1.26, 0.12, c); if (s.glow !== null) k.box(0.5, 0.55, 0.72, 0.3, 0.28, 0.28, s.glow, shine).light(0.5, 0.85, 0.95, s.glow, 2.8, 4, 0.12); else k.box(0.5, 0.55, 0.72, 0.28, 0.28, 0.26, "#2c2a2c"); },
  shrine: (s, k) => { const c = s.color ?? "#7a4a3a"; k.box(0.5, 0.5, 0, 0.92, 0.22, 0.8, stone).box(0.5, 0.45, 0.22, 0.66, 0.6, 0.52, c).box(0.5, 0.72, 0.3, 0.34, 0.44, 0.03, s.glow ?? "#241c1c", s.glow === null ? {} : shine).roof(0.5, 0.48, 0.82, 1.06, 0.42, 0.95, "#3c3a44").box(0.5, 0.48, 1.18, 1.1, 0.08, 0.12, "#d0a850"); if (s.glow !== null) k.light(0.5, 1.05, 0.6, s.glow, 2, 3, 0.15); },
  deadtree: (s, k) => { const c = s.color ?? "#5a4c44", l = (s.r() - 0.5) * 0.2; k.taper(0.5, 0.6, 0, 0.3, 1.2, c, { rz: l }); for (let i = 0; i < 6; i++) { const a = (i % 2 ? 1 : -1) * (0.5 + s.r() * 0.7), h = 0.55 + s.r() * 0.6, y = 0.6 + s.r() * 0.55; k.taper(0.5 - Math.sin(a) * h * 0.45, 0.6 + (s.r() - 0.5) * 0.3, y, 0.1, h, tone(c, s.r() * 0.15), { rz: a, rx: (s.r() - 0.5) * 0.6 }); } },
  root: (s, k) => { const c = s.color ?? "#6a5038"; for (let i = 0; i < 3; i++) { const w = 0.34 + s.r() * 0.3; k.taper(0.2 + s.r() * 0.6, 0.3 + s.r() * 0.5, -0.2, w, 1.3 + s.r() * 0.9, tone(c, s.r() * 0.3 - 0.15), { rz: (s.r() - 0.5) * 1.5, rx: (s.r() - 0.5) * 0.7 }); } k.post(0.5, 0.55, -0.32, 0.5, 1.1, tone(c, -0.15), { rz: Math.PI / 2, ry: s.r() * 0.8 }); if (s.glow && s.glow !== s.accent) k.ball(0.5, 0.7, 0.6, 0.14, s.glow, shine).light(0.5, 0.9, 0.7, s.glow, 1.4, 2.6, 0.2); },
  icicle: (s, k) => { const c = s.color ?? "#bfe6f5"; for (let i = 0; i < 5; i++) k.gem(0.5 + (s.r() - 0.5) * 0.6, 0.55 + (s.r() - 0.5) * 0.4, -0.3, 0.24 + s.r() * 0.26, i ? 0.8 + s.r() * 0.9 : 2.3, tone(c, s.r() * 0.4 - 0.1), { m: "gloss", rz: (s.r() - 0.5) * 0.35, ry: s.r() * 3 }); },
  tent: (s, k) => { const c = s.color ?? "#a8926a"; k.roof(s.w / 2, s.h / 2, 0, s.h - 0.2, 0.55 + s.w * 0.4, s.w - 0.1, c, { ry: Math.PI / 2 }).roof(s.w / 2, s.h - 0.14, 0, 0.1, 0.4 + s.w * 0.2, s.w * 0.34, "#2c2420", { ry: Math.PI / 2 }).box(s.w / 2, s.h / 2, 0.5 + s.w * 0.4, 0.08, 0.08, s.h, tone(c, -0.3)).post(s.w / 2, s.h - 0.1, 0, 0.07, 0.7 + s.w * 0.4, wood); },
  telescope: (s, k) => {
    const c = s.color ?? "#b08a4a", x = s.w / 2, z = s.h / 2;
    k.post(x, z, 0, 1.3, 0.3, "#6a6474").post(x, z, 0.3, 0.7, 0.5, "#54505e").ring(x, z, 0.35, 1.5, tone(c, -0.2), { m: "metal", ry: 0.5 }).post(x + 0.35, z, 0.4, 0.55, 2.5, c, { m: "metal", rz: -0.75 }).post(x + 1.05, z, 1.55, 0.72, 0.6, tone(c, 0.2), { m: "metal", rz: -0.75 }).post(x - 0.55, z, 0.5, 0.34, 0.6, tone(c, -0.25), { m: "metal", rz: -0.75 });
    if (s.glow !== null) k.ball(x + 1.3, z, 2.0, 0.42, s.glow, shine).light(x + 1.2, z + 0.6, 2, s.glow, 2.6, 5);
  },
  orrery: (s, k) => {
    const c = s.color ?? "#c8a050", x = s.w / 2, z = s.h / 2, R = Math.min(s.w, s.h);
    k.post(x, z, 0, 0.9, 0.24, "#5c5668").post(x, z, 0.2, 0.12, 0.9, c, metal).ball(x, z, 1, 0.5, s.glow ?? "#6a6078", s.glow === null ? gloss : shine);
    for (const [i, w] of [R * 0.55, R * 0.78, R].entries()) { const a = 1.2 + i * 2.1, p = w * 0.4; k.ring(x, z, 1.25 - w / 2, w, tone(c, -0.1 * i), { m: "metal", rx: Math.PI / 2 + (i - 1) * 0.22, ry: 0, rz: 0 }).ball(x + Math.cos(a) * p, z + Math.sin(a) * p, 1.16, 0.16 + i * 0.06, ["#e07a5a", "#6ab0e0", "#a8e090"][i], gloss); }
    if (s.glow !== null) k.light(x, z + 0.5, 1.5, s.glow, 4, 6);
  },
  console: (s, k) => { const c = s.color ?? "#59626c"; k.box(0.5, 0.45, 0, 0.94, 0.5, 0.6, c, metal).box(0.5, 0.5, 0.46, 0.94, 0.08, 0.66, tone(c, 0.15), { m: "metal", rx: 0.35 }).box(0.5, 0.2, 0.5, 0.86, 0.6, 0.12, tone(c, -0.25), metal); if (s.glow !== null) k.box(0.5, 0.28, 0.6, 0.7, 0.4, 0.03, s.glow, shine).ball(0.22, 0.62, 0.52, 0.09, "#ffb050", shine).ball(0.42, 0.62, 0.52, 0.09, s.glow, shine).light(0.5, 0.9, 0.9, s.glow, 1.8, 3); else k.box(0.5, 0.28, 0.6, 0.7, 0.4, 0.03, "#1c2226", gloss); },
  barricade: (s, k) => { const c = s.color ?? "#a89468"; if (s.r() < 0.6) for (const [x, z, y] of [[0.24, 0.6, 0], [0.74, 0.6, 0], [0.5, 0.45, 0], [0.38, 0.55, 0.2], [0.68, 0.55, 0.2], [0.52, 0.55, 0.38]]) k.ball(x, z, y, 0.5, tone(c, s.r() * 0.2 - 0.1), { h: 0.26, ry: s.r() }); else { for (const a of [0.7, -0.7]) k.box(0.5, 0.5, 0.02, 0.1, 1, 0.1, wood, { rz: a }); k.box(0.5, 0.5, 0.42, 1, 0.1, 0.1, tone(wood, 0.15)); } },
  rubble: (s, k) => { const c = s.color ?? "#8a8278"; for (let i = 0; i < 7; i++) { const w = 0.2 + s.r() * 0.4; k.gem(0.15 + s.r() * 0.7, 0.3 + s.r() * 0.55, -w * 0.25, w * 1.3, w * 1.1, tone(c, s.r() * 0.3 - 0.2), { ry: s.r() * 3, rx: s.r() * 1.5 }); } if (s.r() < 0.4) k.box(0.5, 0.55, 0.12, 1, 0.12, 0.12, wood, { rz: 0.4, ry: s.r() * 2 }); },
  bench: (s, k) => { const c = s.color ?? wood; k.box(0.5, 0.55, 0.26, s.near(1, 0) || s.near(-1, 0) ? 1 : 0.9, 0.08, 0.36, c).box(0.2, 0.55, 0, 0.1, 0.26, 0.3, tone(c, -0.3)).box(0.8, 0.55, 0, 0.1, 0.26, 0.3, tone(c, -0.3)); },
  table: (s, k) => { const c = s.color ?? wood, l = s.near(-1, 0), r = s.near(1, 0); k.box(0.5, 0.5, 0.42, l || r ? 1.01 : 0.92, 0.08, 0.72, c); if (!l) k.box(0.12, 0.5, 0, 0.1, 0.42, 0.56, tone(c, -0.3)); if (!r) k.box(0.88, 0.5, 0, 0.1, 0.42, 0.56, tone(c, -0.3)); const q = s.r(); if (q < 0.35) k.box(0.45, 0.5, 0.5, 0.34, 0.02, 0.26, "#e8dcc0", { ry: q * 3 }); else if (q < 0.65) k.post(0.6, 0.45, 0.5, 0.14, 0.16, "#b8603a"); else k.box(0.4, 0.45, 0.5, 0.22, 0.12, 0.16, "#4a6a8a", { ry: q }); },
  shelf: (s, k) => { const c = s.color ?? "#6a4a32"; k.box(0.5, 0.35, 0, 1, 1.5, 0.4, c); for (let r = 0; r < 3; r++) { k.box(0.5, 0.56, 0.12 + r * 0.46, 0.9, 0.36, 0.02, tone(c, -0.5)); for (let i = 0; i < 6; i++) if (s.r() < 0.85) k.box(0.14 + i * 0.145, 0.58, 0.12 + r * 0.46, 0.1, 0.2 + s.r() * 0.13, 0.05, ["#a8483a", "#3f6a8a", "#c8a050", "#5a7a4a", "#8a6a9a", "#d8ccb0"][Math.floor(s.r() * 6)]); } },
  bed: (s, k) => { const c = s.color ?? s.accent; k.box(0.5, 0.55, 0, 0.8, 0.24, 0.95, wood).box(0.5, 0.62, 0.24, 0.74, 0.12, 0.78, tone(c, 0.1)).box(0.5, 0.2, 0.24, 0.6, 0.14, 0.2, "#f0ead8").box(0.5, 0.06, 0, 0.84, 0.5, 0.07, tone(wood, -0.2)); },
  throne: (s, k) => { const c = s.color ?? stone; k.box(0.5, 0.52, 0, 0.9, 0.16, 0.86, tone(c, -0.25)).box(0.5, 0.55, 0.16, 0.6, 0.26, 0.5, c).box(0.5, 0.28, 0.16, 0.66, 1.3, 0.14, tone(c, 0.05)).box(0.5, 0.37, 0.4, 0.46, 0.8, 0.03, s.accent).box(0.18, 0.55, 0.3, 0.1, 0.24, 0.5, c).box(0.82, 0.55, 0.3, 0.1, 0.24, 0.5, c).gem(0.5, 0.3, 1.4, 0.26, 0.34, s.glow ?? "#e0b860", s.glow === null ? metal : shine); },
  stand: (s, k) => {
    // seats round an arena, rising away from it, with people on some of them
    const c = s.color ?? stone; let far = 4; for (let d = 1; d <= 4 && far === 4; d++) for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) { const t = s.at(dx, dy); if (t && !t.solid) far = d; }
    const y = 0.3 + (far - 1) * 0.42; k.box(0.5, 0.5, 0, 1.01, y, 1.01, tone(c, -0.08 * far)).box(0.5, 0.5, y, 1.01, 0.06, 0.5, tone(c, 0.12));
    if (far < 4) for (const x of [0.27, 0.73]) if (s.r() < 0.62) { const p = ["#b84a3a", "#3f6a9a", "#c8a050", "#5a8a5a", "#8a5a9a", "#d8d0c0"][Math.floor(s.r() * 6)]; k.taper(x, 0.52, y, 0.28, 0.36, p).ball(x, 0.52, y + 0.32, 0.2, ["#e8c09a", "#c08a60", "#8a5a3c", "#f0d0b0"][Math.floor(s.r() * 4)]); }
  },
  window: (s, k) => {
    // tall coloured glass set in the wall behind it
    const c = s.color ?? "#8e98a8", g = s.glow ?? s.accent; k.box(0.5, 0.5, 0, 1, 2.6, 0.7, c).box(0.5, 0.86, 0.36, 0.72, 1.6, 0.04, tone(c, -0.45)).dome(0.5, 0.84, 1.94, 0.74, 0.34, tone(c, -0.45));
    const cols = [g, tone(g, 0.4), "#ffd890", "#e08ab0"]; for (let r = 0; r < 4; r++) for (let i = 0; i < 2; i++) k.box(0.35 + i * 0.3, 0.9, 0.42 + r * 0.38, 0.26, 0.34, 0.02, cols[(r + i * 2 + Math.floor(s.r() * 2)) % 4], shine);
    k.light(0.5, 1.5, 1, g, 1.8, 3.5, 0.02);
  },
  heart: (s, k) => {
    const x = s.w / 2, z = s.h / 2, c = s.color ?? s.accent; k.gem(x, z, 0.3, s.w * 0.62, 2.4, c, s.glow === null ? gloss : shine).gem(x, z, 0.1, s.w * 0.36, 2.9, tone(c, 0.45), s.glow === null ? gloss : shine);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; k.taper(x + Math.cos(a) * s.w * 0.36, z + Math.sin(a) * s.h * 0.36, -0.2, 0.34, 1.5 + s.r() * 0.8, tone("#6a5038", s.r() * 0.3 - 0.15), { rz: Math.cos(a) * 0.7, rx: -Math.sin(a) * 0.7 }); }
    if (s.glow !== null) k.light(x, z + 1, 1.5, c, 8, 9, 0.25);
  },
};

export const isProp = (look?: string): look is PropLook => !!look && (look in RECIPES || look === "fall" || FLOOR_LOOKS.has(look));

/** Scenery that stands in water (a moored boat, a beacon on a rock): there is more water than ground round it. */
export function inWater(m: MapDef, x: number, y: number): boolean {
  const look = (i: number, j: number) => m.legend[m.tiles[y + j]?.[x + i] ?? ""], own = m.tiles[y]?.[x], t = look(0, 0);
  if (!t || !isProp(t.look) || FLOOR_LOOKS.has(t.look) || t.look === "fall") return false;
  let wet = 0, dry = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const n = look(i, j); if (!n || m.tiles[y + j]?.[x + i] === own) continue; if (n.look === "water") wet++; else dry++; }
  return wet > dry;
}

function dice(x: number, y: number, s: number): () => number {
  let h = (Math.imul(x + 11, 374761393) ^ Math.imul(y + 7, 668265263) ^ s) >>> 0;
  return () => { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9e3779b9) >>> 0; const v = Math.imul(h ^ (h >>> 13), 3266489917); return ((v ^ (v >>> 16)) >>> 0) / 4294967296; };
}

export interface Placed { x: number; y: number; w: number; h: number; look: PropLook; prop: Prop }
const placed = new WeakMap<MapDef, Placed[]>();
/** Everything of this kind that stands on a map, once per block for the things made as one. */
export function propsOf(m: MapDef): Placed[] {
  const hit = placed.get(m); if (hit) return hit;
  const out: Placed[] = [], seen = new Set<string>(), accent = m.mood?.accent ?? "#7fe0d0"; let seed = 0;
  for (const ch of m.id) seed = (Math.imul(seed, 31) + ch.charCodeAt(0)) | 0;
  const at = (x: number, y: number): TileDef | undefined => { const ch = m.tiles[y]?.[x]; return ch === undefined ? undefined : m.legend[ch]; };
  m.tiles.forEach((row, y) => [...row].forEach((ch, x) => {
    const t = m.legend[ch], look = t?.look as PropLook, make = RECIPES[look as keyof typeof RECIPES];
    if (!make || seen.has(`${x},${y}`)) return;
    let w = 1, h = 1;
    if (BLOCKS.has(look)) {
      while (m.tiles[y][x + w] === ch) w++;
      while (m.tiles[y + h]?.[x] === ch) h++;
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) seen.add(`${x + i},${y + j}`);
    }
    const k = new Kit();
    make({ w, h, color: t.color, accent, glow: t.glow === undefined ? accent : t.glow || null, r: dice(x, y, seed), near: (dx, dy) => at(x + dx, y + dy)?.look === look, at: (dx, dy) => at(x + dx, y + dy) }, k);
    out.push({ x, y, w, h, look, prop: { parts: k.parts, lights: k.lights } });
  }));
  placed.set(m, out);
  return out;
}

const T = 32, RISE = 0.82, DEEP = 0.62;
/** The flat view of a thing: every part as its front and its top, back to front. (ox, oy) is the thing's top left on screen. */
export function drawProp2D(c: CanvasRenderingContext2D, prop: Prop, ox: number, oy: number) {
  for (const p of [...prop.parts].sort((a, b) => a.z + a.d * 0.5 - (b.z + b.d * 0.5) || a.y - b.y)) {
    const X = ox + p.x * T, foot = oy + p.z * T - p.y * T * RISE, w = p.w * T, h = p.h * T * RISE, d = p.d * T * DEEP * 0.5;
    c.save(); c.translate(X, foot - h / 2);
    const lying = Math.abs(p.rx) > 1.2; if (p.rz) c.rotate(p.rz);
    c.fillStyle = p.c;
    const oval = (y: number, rx: number, ry: number) => { c.beginPath(); c.ellipse(0, y, Math.max(0.3, rx), Math.max(0.3, ry), 0, 0, Math.PI * 2); c.fill(); };
    if (p.s === "ball" || (p.s === "post" && lying)) oval(0, w / 2, p.s === "ball" ? h / 2 : w / 2 * RISE);
    else if (p.s === "ring") { c.strokeStyle = p.c; c.lineWidth = Math.max(1, w * 0.1); c.beginPath(); c.ellipse(0, 0, w * 0.4, lying ? w * 0.4 * DEEP : w * 0.4 * (Math.abs(p.ry) > 1.2 ? 1 : RISE), 0, 0, Math.PI * 2); c.stroke(); }
    else if (p.s === "cone" || p.s === "gem" || p.s === "roof") {
      c.beginPath(); c.moveTo(-w / 2, p.s === "gem" ? 0 : h / 2); c.lineTo(0, -h / 2); c.lineTo(w / 2, p.s === "gem" ? 0 : h / 2); if (p.s === "gem") c.lineTo(0, h / 2); c.closePath(); c.fill();
      c.fillStyle = "rgba(255,255,255,0.18)"; c.beginPath(); c.moveTo(-w / 2, p.s === "gem" ? 0 : h / 2); c.lineTo(0, -h / 2); c.lineTo(0, h / 2); c.closePath(); c.fill();
    } else if (p.s === "dome") { c.beginPath(); c.ellipse(0, h / 2, w / 2, h, 0, Math.PI, 0); c.fill(); }
    else {
      const top = p.s === "taper" ? 0.35 : 0.5;
      c.beginPath(); c.moveTo(-w / 2, h / 2); c.lineTo(-w * top, -h / 2); c.lineTo(w * top, -h / 2); c.lineTo(w / 2, h / 2); c.closePath(); c.fill();
      if (p.m !== "glow") { c.fillStyle = "rgba(0,0,0,0.18)"; c.fillRect(w * 0.18, -h / 2, w * 0.32, h); c.fillStyle = tone(p.c, 0.18); if (p.s === "box") c.fillRect(-w / 2, -h / 2 - d, w, d); else oval(-h / 2, w * top, Math.max(0.5, d * 0.7)); }
    }
    c.restore();
  }
}
