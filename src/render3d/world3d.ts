/**
 * The overworld as a small lit diorama: the painted ground laid flat, with rock, foliage, trees,
 * water and buildings standing on it in 3D under a low sun that casts real shadows. People and
 * creatures stay 2D figures, stood up as cards facing the camera (the HD-2D look).
 *
 * World units are tiles: x right, z down the map (data y), y up. Nothing here touches game rules;
 * it only reads the map and the figures the 2D renderer would have drawn.
 */
import * as THREE from "three";
import type { MapDef, TileDef } from "../core/types";
import { themeOf, groundFor3D, type Theme, type FigureDraw } from "../render/overworld";
import { seeded } from "../render/foliage";
import { CRYSTAL_HUES } from "../render/lighting";
import { FLOOR_LOOKS, inWater, isProp, propsOf, tone, type Finish, type Part, type Shape } from "../render/props";

const T = 32;
/** Camera: vertical field of view, pitch below the horizon, and how many tiles fill the width. */
const FOV = 30, PITCH = (52 * Math.PI) / 180, FRAME_TILES = 13;
/** Instanced things are kept in squares of this many tiles, so the ones out of view are skipped. */
const CHUNK = 12;

// A point light only reaches as far as its range; past it the lighting sum for that light is skipped.
{
  const from = "getPointLightInfo( pointLight, geometryPosition, directLight );";
  const chunk = THREE.ShaderChunk.lights_fragment_begin, at = chunk.indexOf(from), call = "RE_Direct( directLight,";
  const j = at < 0 ? -1 : chunk.indexOf(call, at);
  if (j >= 0) THREE.ShaderChunk.lights_fragment_begin = `${chunk.slice(0, j)}if ( directLight.visible ) ${chunk.slice(j)}`;
}

type RGB = [number, number, number];
const hex = (s: string): THREE.Color => {
  const m = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(s);
  return m ? new THREE.Color(+m[1] / 255, +m[2] / 255, +m[3] / 255) : new THREE.Color(s);
};
const strHash = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

interface Mood {
  sun: number; sunColor: string; sunDir: [number, number, number];
  sky: string; ground: string; hemi: number;
  fog: string; fogNear: number; fogFar: number;
  exposure: number; figureTint: number; lantern: boolean;
}
const MOODS: Record<Theme, Mood> = {
  cave:       { sun: 0.9, sunColor: "#a9bcff", sunDir: [-0.5, 1, 0.35], sky: "#56648c", ground: "#2a2418", hemi: 0.55, fog: "#0e0d16", fogNear: 24, fogFar: 52, exposure: 1.05, figureTint: 0.82, lantern: true },
  town:       { sun: 3.2, sunColor: "#ffd49a", sunDir: [-0.75, 0.85, 0.5], sky: "#cfe0ff", ground: "#7a6440", hemi: 1.15, fog: "#e6cfa0", fogNear: 26, fogFar: 70, exposure: 1.0, figureTint: 1, lantern: false },
  industrial: { sun: 2.4, sunColor: "#f1e6d4", sunDir: [-0.6, 0.9, 0.45], sky: "#c4cede", ground: "#5a5448", hemi: 1.0, fog: "#bfc6d2", fogNear: 22, fogFar: 60, exposure: 1.0, figureTint: 0.97, lantern: false },
  forest:     { sun: 3.0, sunColor: "#ffd28e", sunDir: [-0.8, 0.8, 0.45], sky: "#b8dcff", ground: "#3e4c22", hemi: 0.95, fog: "#d8d6a8", fogNear: 26, fogFar: 66, exposure: 1.15, figureTint: 1, lantern: false },
  shrine:     { sun: 2.6, sunColor: "#ffe2b4", sunDir: [-0.7, 0.9, 0.4], sky: "#c8e6ff", ground: "#3c5030", hemi: 1.05, fog: "#d4e4d0", fogNear: 26, fogFar: 66, exposure: 1.15, figureTint: 1, lantern: false },
  field:      { sun: 3.2, sunColor: "#ffd9a0", sunDir: [-0.8, 0.85, 0.5], sky: "#c4e0ff", ground: "#5a6030", hemi: 1.1, fog: "#e2dcb4", fogNear: 28, fogFar: 72, exposure: 1.15, figureTint: 1, lantern: false },
  sanctuary:  { sun: 1.5, sunColor: "#ffc890", sunDir: [-0.4, 1, 0.5], sky: "#ffd2a0", ground: "#5a3a28", hemi: 0.9, fog: "#2a1a12", fogNear: 24, fogFar: 60, exposure: 1.0, figureTint: 1, lantern: false },
};

// ------------------------------------------------------------------ shared textures

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  return [cv, cv.getContext("2d")!];
}
function tex(cv: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(cv);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

let leafTex: THREE.Texture | null = null;
/** A cluster of small leaves, white so each card takes its colour from the instance. */
function leafTexture(): THREE.Texture {
  if (leafTex) return leafTex;
  const [cv, c] = canvas(128, 128), r = seeded(7);
  for (let i = 0; i < 44; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 46;
    const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, rot = r() * Math.PI * 2, s = 0.45 + r() * 0.4;
    const l = 175 + Math.floor(r() * 80);
    c.save(); c.translate(x, y); c.rotate(rot); c.scale(s, s);
    c.fillStyle = `rgb(${l},${l},${l})`;
    c.beginPath(); c.moveTo(0, -16); c.quadraticCurveTo(11, -4, 0, 16); c.quadraticCurveTo(-11, -4, 0, -16); c.fill();
    c.strokeStyle = `rgba(120,120,120,0.35)`; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -13); c.lineTo(0, 13); c.stroke();
    c.restore();
  }
  leafTex = tex(cv);
  return leafTex;
}

let bladeTex: THREE.Texture | null = null;
/** Grass blades, dark at the root and bright at the tip. */
function bladeTexture(): THREE.Texture {
  if (bladeTex) return bladeTex;
  const [cv, c] = canvas(64, 64), r = seeded(11);
  for (let i = 0; i < 16; i++) {
    const x = 6 + r() * 52, h = 34 + r() * 28, lean = (r() - 0.5) * 18, w = 2 + r() * 2.5;
    const g = c.createLinearGradient(0, 64, 0, 64 - h);
    g.addColorStop(0, "rgb(150,150,150)"); g.addColorStop(0.6, "rgb(215,215,215)"); g.addColorStop(1, "rgb(255,255,235)");
    c.fillStyle = g;
    c.beginPath(); c.moveTo(x - w, 64); c.quadraticCurveTo(x + lean * 0.3, 64 - h * 0.6, x + lean, 64 - h); c.quadraticCurveTo(x + lean * 0.3 + 1, 64 - h * 0.6, x + w, 64); c.fill();
  }
  bladeTex = tex(cv);
  return bladeTex;
}

let rippleTex: THREE.Texture | null = null;
/** A tiling normal map of soft ripples, for the sun to sparkle on. */
function rippleNormals(): THREE.Texture {
  if (rippleTex) return rippleTex;
  const N = 128, [cv, c] = canvas(N, N), img = c.createImageData(N, N), r = seeded(5);
  const waves = Array.from({ length: 7 }, () => ({ kx: Math.round((r() - 0.5) * 8), ky: Math.round((r() - 0.5) * 8) || 1, p: r() * 6.28, a: 0.4 + r() * 0.6 }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let dx = 0, dy = 0;
    for (const w of waves) { const ph = ((w.kx * x + w.ky * y) / N) * Math.PI * 2 + w.p, d = Math.cos(ph) * w.a; dx += d * w.kx; dy += d * w.ky; }
    const nx = -dx * 0.05, ny = -dy * 0.05, nz = 1, l = Math.hypot(nx, ny, nz), i = (y * N + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  rippleTex = tex(cv, false);
  rippleTex.wrapS = rippleTex.wrapT = THREE.RepeatWrapping;
  return rippleTex;
}

/** A lumpy, faceted stone: an icosphere pushed about by seeded noise, mossy on top if asked. */
function rockGeometry(seed: number, moss: THREE.Color | null, rockCol: THREE.Color): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.5, 1).toNonIndexed();
  const r = seeded(seed), pos = g.getAttribute("position") as THREE.BufferAttribute;
  const bumps = new Map<string, number>();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!bumps.has(k)) bumps.set(k, 0.78 + r() * 0.42);
    v.multiplyScalar(bumps.get(k)!);
    if (v.y < 0) v.y *= 0.5; // a flatter underside so it sits
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const n = g.getAttribute("normal") as THREE.BufferAttribute, cols = new Float32Array(pos.count * 3);
  for (let f = 0; f < pos.count; f += 3) {
    const up = (n.getY(f) + n.getY(f + 1) + n.getY(f + 2)) / 3;
    const j = 0.86 + r() * 0.22;
    const col = moss && up > 0.72 ? moss.clone().multiplyScalar(0.85 + r() * 0.3) : rockCol.clone().multiplyScalar(j);
    for (let k = 0; k < 3; k++) col.toArray(cols, (f + k) * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  return g;
}

// ------------------------------------------------------------------ map scene

interface Emitter { x: number; y: number; z: number; color: THREE.Color; power: number; range: number; flicker: number }

const tileAt = (m: MapDef, x: number, y: number): TileDef | undefined => { const ch = m.tiles[y]?.[x]; return ch === undefined ? undefined : m.legend[ch]; };
const walkable = (t?: TileDef) => !!t && !t.solid && t.look !== "ledge" && t.look !== "wall";

/** Wind for leaves and grass: a sway that grows with height above the card's root. */
function addWind(mat: THREE.Material, uTime: { value: number }, strength: number) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    // both faces of a card are lit as its front, so a leaf's back is not a black hole
    sh.fragmentShader = sh.fragmentShader.replace("float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;", "float faceDirection = 1.0;");
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
        float sway = sin(uTime * 1.3 + ip.x * 0.9 + ip.z * 0.7) + 0.5 * sin(uTime * 2.7 + ip.x * 2.1);
        transformed.x += sway * ${strength.toFixed(3)} * (position.y + 0.5);
      #endif`);
  };
}

/** The plain solids that scenery is put together from, one tile in size, centred. */
const SOLIDS: Record<Shape, () => THREE.BufferGeometry> = {
  box: () => new THREE.BoxGeometry(1, 1, 1),
  post: () => new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
  taper: () => new THREE.CylinderGeometry(0.32, 0.5, 1, 8),
  cone: () => new THREE.ConeGeometry(0.5, 1, 8),
  ball: () => new THREE.SphereGeometry(0.5, 10, 8),
  dome: () => new THREE.SphereGeometry(0.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 2, 1).translate(0, -0.5, 0),
  gem: () => new THREE.OctahedronGeometry(0.5, 0),
  ring: () => new THREE.TorusGeometry(0.43, 0.07, 6, 18),
  roof: () => new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-0.5, -0.5), new THREE.Vector2(0.5, -0.5), new THREE.Vector2(0, 0.5)]), { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5).rotateY(Math.PI / 2),
};
const FINISH: Record<Finish, () => THREE.Material> = {
  matte: () => new THREE.MeshStandardMaterial({ roughness: 0.88, flatShading: true }),
  metal: () => new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.45 }),
  gloss: () => new THREE.MeshStandardMaterial({ roughness: 0.12, metalness: 0.05, flatShading: true }),
  glow: () => new THREE.MeshBasicMaterial({ toneMapped: false }),
};

let lavaTex: THREE.Texture | null = null;
/** Molten rock: bright cracks between darker, cooling plates. */
function lavaTexture(): THREE.Texture {
  if (lavaTex) return lavaTex;
  const N = 128, [cv, c] = canvas(N, N), r = seeded(17);
  // plates round scattered points: the nearer a spot is to two of them at once, the hotter
  const pts = Array.from({ length: 22 }, () => [r() * N, r() * N, r()]), img = c.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let a = 1e9, b = 1e9, v = 0;
    for (const [px, py, k] of pts) { const dx = Math.min(Math.abs(x - px), N - Math.abs(x - px)), dy = Math.min(Math.abs(y - py), N - Math.abs(y - py)), d = Math.hypot(dx, dy * 1.25); if (d < a) { b = a; a = d; v = k; } else if (d < b) b = d; }
    const heat = Math.max(0, 1 - (b - a) / (5 + v * 5)), i = (y * N + x) * 4, warm = 0.25 + v * 0.3 + Math.max(0, 1 - (b - a) / 20) * 0.35;
    img.data[i] = Math.min(255, 90 + 150 * warm + 190 * heat); img.data[i + 1] = Math.min(235, 16 + 46 * warm + 190 * heat * heat); img.data[i + 2] = Math.min(150, 8 + 12 * warm + 110 * heat * heat * heat); img.data[i + 3] = 255;
  }
  c.putImageData(img, 0, 0);
  lavaTex = tex(cv); lavaTex.wrapS = lavaTex.wrapT = THREE.RepeatWrapping;
  return lavaTex;
}
let fallTex: THREE.Texture | null = null;
/** Streaks of falling water. */
function fallTexture(): THREE.Texture {
  if (fallTex) return fallTex;
  const [cv, c] = canvas(64, 128), r = seeded(23);
  c.fillStyle = "rgba(150,210,230,0.55)"; c.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 60; i++) { const x = r() * 64, y = r() * 128, l = 20 + r() * 50; c.fillStyle = `rgba(255,255,255,${0.12 + r() * 0.4})`; for (const o of [0, -128]) c.fillRect(x, y + o, 1 + r() * 2, l); }
  fallTex = tex(cv); fallTex.wrapS = fallTex.wrapT = THREE.RepeatWrapping;
  return fallTex;
}

class MapScene {
  scene = new THREE.Scene();
  /** Textures that move by themselves (lava, waterfalls): tiles a second, sideways and down. */
  flows: { t: THREE.Texture; u: number; v: number }[] = [];
  private parts: { x: number; z: number; p: Part }[] = [];
  emitters: Emitter[] = [];
  disposables: { dispose(): void }[] = [];
  water: THREE.Mesh | null = null;
  readonly w: number; readonly h: number; readonly theme: Theme; readonly mood: Mood;
  exits: [number, number, number][] = []; // x, y, direction (0 up, 1 down, 2 left, 3 right)

  constructor(readonly m: MapDef, private uTime: { value: number }) {
    this.w = m.tiles[0].length; this.h = m.tiles.length;
    this.theme = themeOf(m); this.mood = { ...MOODS[this.theme], ...m.mood };
    this.build();
  }

  private keep<X extends { dispose(): void }>(x: X): X { this.disposables.push(x); return x; }

  private build() {
    const { m, w, h, theme } = this;
    const seed = strHash(m.id), rand = seeded(seed);
    // how far each wall is from open ground: walls deeper in grow taller
    const depth = new Int16Array(w * h).fill(-1);
    const q: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (walkable(tileAt(m, x, y)) || tileAt(m, x, y)?.exit) { depth[y * w + x] = 0; q.push(y * w + x); }
    for (let i = 0; i < q.length; i++) {
      const p = q[i], x = p % w, y = (p / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h || depth[ny * w + nx] >= 0) continue;
        depth[ny * w + nx] = depth[p] + 1; q.push(ny * w + nx);
      }
    }
    const D = (x: number, y: number) => Math.max(0, depth[y * w + x]);

    this.buildGround();

    // the map's wall colour is the dark top of the old 2D walls; stone in the light is much paler
    const wallCol = m.mood?.rock ? hex(m.mood.rock) : hex(m.legend["#"]?.color ?? Object.values(m.legend).find((t) => t.look === "wall")?.color ?? "#6a6a6a")
      .lerp(new THREE.Color(theme === "cave" ? "#8a8090" : "#a39d92"), 0.62);
    const walls = m.mood?.walls ?? (theme === "forest" || theme === "shrine" || theme === "field" ? "leaf" : "rock"), leafy = walls === "leaf";
    const wallHex = `#${wallCol.getHexString()}`, accent = m.mood?.accent ?? "#7fe0d0";
    const part = (s: Shape, x: number, z: number, y: number, pw: number, ph: number, pd: number, c: string, o: Partial<Part> = {}) => this.parts.push({ x: 0, z: 0, p: { s, x, z, y, w: pw, h: ph, d: pd, c, m: "matte", rx: 0, ry: 0, rz: 0, ...o } });
    const leaves: { p: THREE.Vector3; n: THREE.Vector3; col: THREE.Color; s: number }[] = [];
    const cores: { p: THREE.Vector3; r: number; col: THREE.Color }[] = [];
    const rocks: { p: THREE.Vector3; s: THREE.Vector3; ry: number; col: THREE.Color }[] = [];
    const sun = new THREE.Vector3(...this.mood.sunDir).normalize();

    /** A ball of leaf cards; the lit side and the outer edge are bright, the shaded heart dark. */
    const clump = (cx: number, cy: number, cz: number, r: number, base: THREE.Color, n: number) => {
      const dark = base.clone().multiplyScalar(0.45), lit = base.clone().lerp(new THREE.Color("#d8f070"), 0.55);
      // a dark heart fills the gaps between the cards
      cores.push({ p: new THREE.Vector3(cx, cy, cz), r: r * 0.78, col: base.clone().multiplyScalar(0.55) });
      n = Math.round(n * 1.25);
      for (let i = 0; i < n; i++) {
        const u = rand() * 2 - 1, a = rand() * Math.PI * 2, s = Math.sqrt(1 - u * u);
        const dir = new THREE.Vector3(Math.cos(a) * s, u * 0.8 + 0.12, Math.sin(a) * s).normalize();
        const d = r * (0.62 + rand() * 0.42);
        const p = new THREE.Vector3(cx + dir.x * d, cy + dir.y * d * 0.85, cz + dir.z * d);
        const light = Math.max(0, dir.dot(sun)) * 0.8 + Math.max(0, dir.y) * 0.35;
        const col = dark.clone().lerp(base, Math.min(1, 0.55 + light)).lerp(lit, Math.max(0, light - 0.45));
        col.multiplyScalar(0.9 + rand() * 0.2);
        leaves.push({ p, n: dir, col, s: 0.4 + rand() * 0.26 });
      }
    };

    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      if (t?.look !== "wall") continue;
      const d = D(x, y), tall = 0.7 + Math.min(d, 3) * 0.45 + rand() * 0.25;
      if (walls === "ice") {
        // blades of ice leaning out of a frozen heap
        for (let k = 0, n = d <= 1 ? 3 : 2; k < n; k++) part("gem", x + 0.2 + rand() * 0.6, y + 0.3 + rand() * 0.5, -0.5, 0.55 + rand() * 0.4, tall * (1.3 + rand() * 0.9), 0.55 + rand() * 0.4, tone(wallHex, rand() * 0.4 - 0.12), { m: "gloss", ry: rand() * 3, rz: (rand() - 0.5) * 0.5, rx: (rand() - 0.5) * 0.4 });
        rocks.push({ p: new THREE.Vector3(x + 0.5, tall * 0.3, y + 0.5), s: new THREE.Vector3(1.2, tall * 0.9, 1.15), ry: rand() * 6, col: wallCol.clone().multiplyScalar(0.8 + rand() * 0.16) });
      } else if (walls === "panel") {
        // plated walls: panels of slightly different height, seams, and a lit strip now and then
        const hgt = 0.95 + Math.min(d, 3) * 0.42, c0 = tone(wallHex, (rand() - 0.5) * 0.14);
        part("box", x + 0.5, y + 0.5, 0, 1, hgt, 1, c0, { m: "metal" });
        part("box", x + 0.5, y + 0.5, hgt, 0.94, 0.05, 0.94, tone(wallHex, 0.12), { m: "metal" });
        if (d <= 1) { part("box", x + 0.03, y + 1.0, 0.05, 0.05, hgt - 0.1, 0.05, tone(wallHex, -0.4)); part("box", x + 0.5, y + 1.0, 0.16, 0.9, 0.06, 0.04, tone(wallHex, -0.35)); if (rand() < 0.22) part("box", x + 0.5, y + 1.01, hgt * 0.62, 0.62, 0.07, 0.03, accent, { m: "glow" }); }
      } else if (walls === "brick") {
        // laid stone: two blocks a tile, some sunk, some gone
        const hgt = 0.8 + Math.min(d, 3) * 0.45;
        for (let k = 0; k < 2; k++) { const lost = d === 1 && rand() < 0.18 ? 0.35 : 0; part("box", x + 0.25 + k * 0.5, y + 0.5, 0, 0.49, hgt - lost - rand() * 0.08, 1, tone(wallHex, (rand() - 0.5) * 0.2)); }
        for (let r = 0.3; r < hgt - 0.1; r += 0.3) part("box", x + 0.5, y + 0.995, r, 1, 0.025, 0.02, tone(wallHex, -0.45));
        if (d <= 1 && rand() < 0.12) part("gem", x + 0.4 + rand() * 0.4, y + 1.1, -0.05, 0.34, 0.3, 0.3, tone(wallHex, 0.05), { ry: rand() * 3 });
      } else if (walls === "root") {
        // thick roots wound over earth
        rocks.push({ p: new THREE.Vector3(x + 0.5, tall * 0.35, y + 0.5), s: new THREE.Vector3(1.15, tall * 0.8, 1.1), ry: rand() * 6, col: wallCol.clone().multiplyScalar(0.55 + rand() * 0.12) });
        for (let k = 0, n = d <= 1 ? 3 : 1; k < n; k++) part("taper", x + 0.2 + rand() * 0.6, y + 0.3 + rand() * 0.6, -0.4, 0.34 + rand() * 0.34, 1.4 + tall * (0.5 + rand() * 0.5), 0.34 + rand() * 0.34, tone(wallHex, rand() * 0.36 - 0.2), { rz: (rand() - 0.5) * 1.9, rx: (rand() - 0.5) * 0.9 });
      } else if (leafy) {
        // a rocky foot under a dense mass of foliage
        if (d <= 1 && rand() < 0.55) rocks.push({ p: new THREE.Vector3(x + 0.3 + rand() * 0.4, 0.12, y + 0.5 + rand() * 0.4), s: new THREE.Vector3(0.55 + rand() * 0.3, 0.5 + rand() * 0.3, 0.5 + rand() * 0.3), ry: rand() * 6, col: wallCol.clone().multiplyScalar(0.9) });
        const base = hex(t.color ?? "#3f6a2a").lerp(new THREE.Color("#3f7a2c"), 0.35).multiplyScalar(0.9 + rand() * 0.2);
        clump(x + 0.5 + (rand() - 0.5) * 0.3, tall * 0.75, y + 0.5 + (rand() - 0.5) * 0.3, 0.72 + Math.min(d, 2) * 0.12, base, d === 0 ? 30 : d === 1 ? 26 : 14);
      } else {
        // a pile of faceted stone; one big piece and a smaller one leaning on it
        const big = 0.9 + rand() * 0.25;
        rocks.push({ p: new THREE.Vector3(x + 0.5 + (rand() - 0.5) * 0.25, tall * 0.42, y + 0.5 + (rand() - 0.5) * 0.25), s: new THREE.Vector3(big * 1.15, tall, big * 1.1), ry: rand() * 6, col: wallCol.clone().multiplyScalar(0.92 + rand() * 0.16) });
        if (d <= 1 && rand() < 0.6) rocks.push({ p: new THREE.Vector3(x + rand(), 0.15, y + 0.6 + rand() * 0.5), s: new THREE.Vector3(0.5 + rand() * 0.3, 0.4 + rand() * 0.3, 0.45 + rand() * 0.3), ry: rand() * 6, col: wallCol.clone().multiplyScalar(0.85 + rand() * 0.2) });
      }
    }
    // the ledge lip: a band of tall stone falling away into the depths
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (tileAt(m, x, y)?.look !== "ledge") continue;
      const nearGround = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].some(([dx, dy]) => { const n = tileAt(m, x + dx, y + dy); return !!n && n.look !== "ledge"; });
      if (!nearGround) continue;
      for (let k = 0; k < 2; k++) rocks.push({ p: new THREE.Vector3(x + 0.25 + rand() * 0.5, -1.6 - rand() * 0.5, y + 0.25 + rand() * 0.5), s: new THREE.Vector3(0.9 + rand() * 0.4, 3.4 + rand() * 0.8, 0.9 + rand() * 0.4), ry: rand() * 6, col: wallCol.clone().multiplyScalar(0.62 + rand() * 0.2) });
    }

    // standing things
    const seen = new Set<string>();
    const trunkMat = this.keep(new THREE.MeshStandardMaterial({ color: "#5a4030", roughness: 0.9 }));
    const trunkGeo = this.keep(new THREE.CylinderGeometry(0.07, 0.13, 1, 7).translate(0, 0.5, 0));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      if (!t || seen.has(`${x},${y}`)) continue;
      const ch = m.tiles[y][x];
      const block = () => {
        let x1 = x; while (m.tiles[y][x1 + 1] === ch) x1++;
        let y1 = y; while (m.tiles[y1 + 1]?.[x] === ch) y1++;
        for (let yy = y; yy <= y1; yy++) for (let xx = x; xx <= x1; xx++) seen.add(`${xx},${yy}`);
        return { x1, y1 };
      };
      switch (t.look) {
        case "tree": {
          let big = false;
          if (m.tiles[y][x + 1] === ch && m.tiles[y + 1]?.[x] === ch && m.tiles[y + 1]?.[x + 1] === ch && !seen.has(`${x + 1},${y}`)) {
            for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) seen.add(`${x + dx},${y + dy}`);
            big = true;
          }
          const cx = big ? x + 1 : x + 0.5, cz = big ? y + 1.2 : y + 0.6, s = big ? 1.7 : 1;
          const trunk = new THREE.Mesh(trunkGeo, trunkMat);
          trunk.position.set(cx, 0, cz); trunk.scale.set(s, 1.25 * s, s); trunk.castShadow = true;
          this.scene.add(trunk);
          const base = hex(t.color ?? "#3f7a3a").multiplyScalar(0.95 + rand() * 0.1);
          const top = 1.25 * s;
          clump(cx, top + 0.15 * s, cz, 0.62 * s, base, Math.round(38 * s));
          clump(cx - 0.35 * s, top - 0.1 * s, cz + 0.1, 0.45 * s, base, Math.round(22 * s));
          clump(cx + 0.38 * s, top - 0.05 * s, cz - 0.05, 0.45 * s, base, Math.round(22 * s));
          clump(cx + 0.05, top + 0.55 * s, cz - 0.05, 0.4 * s, base, Math.round(18 * s));
          break;
        }
        case "vine": clump(x + 0.5, 0.35, y + 0.5, 0.42, hex(t.color ?? "#2f5a2a").lerp(new THREE.Color("#4a8a30"), 0.4), 16); break;
        case "house": { const b = block(); this.house(x, y, b.x1, b.y1, t, seed); break; }
        case "sanctuary": { const b = block(); this.sanctuary(x, y, b.x1, b.y1, t); break; }
        case "lamp": this.lamp(x, y); break;
        case "planter": this.planter(x, y, t, rand, clump); break;
        case "stone": this.waystone(x, y, t, m.fastTravelNode?.x === x && m.fastTravelNode?.y === y); break;
        case "brazier": this.brazier(x, y); break;
        case "counter": { const box = new THREE.Mesh(new THREE.BoxGeometry(1, 0.55, 0.7), this.keep(new THREE.MeshStandardMaterial({ color: hex(t.color ?? "#6b4a33"), roughness: 0.8 }))); box.position.set(x + 0.5, 0.275, y + 0.5); box.castShadow = box.receiveShadow = true; this.scene.add(box); break; }
      }
    }
    // scenery made from recipes
    for (const pl of propsOf(m)) {
      for (const p of pl.prop.parts) this.parts.push({ x: pl.x, z: pl.y, p });
      for (const l of pl.prop.lights) this.emitters.push({ x: pl.x + l.x, y: l.y, z: pl.y + l.z, color: new THREE.Color(l.c), power: l.power, range: l.range, flicker: l.flicker });
    }
    // boulders sitting in the shallows round natural pools
    if (theme !== "town" && theme !== "industrial" && walls !== "panel" && walls !== "brick") for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      if (t?.look !== "water") continue;
      const bank = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const n = tileAt(m, x + dx, y + dy); return n && n.look !== "water"; });
      if (bank && rand() < 0.45) rocks.push({ p: new THREE.Vector3(x + 0.2 + rand() * 0.6, 0.05, y + 0.2 + rand() * 0.6), s: new THREE.Vector3(0.45 + rand() * 0.3, 0.38 + rand() * 0.25, 0.4 + rand() * 0.3), ry: rand() * 6, col: new THREE.Color("#8d8f88").multiplyScalar(0.9 + rand() * 0.2) });
    }
    // crystals and glowing fungi at the foot of the walls
    this.glowGrowths(rand);

    this.buildRocks(rocks, seed);
    this.buildParts();
    this.buildFlows();
    this.buildLeaves(leaves);
    this.buildCores(cores);
    this.buildGrass(rand);
    this.buildWater();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (tileAt(m, x, y)?.exit !== "path") continue;
      const d = [y, h - 1 - y, x, w - 1 - x];
      this.exits.push([x, y, d.indexOf(Math.min(...d))]);
    }
  }

  /** The painted ground, with the ledges cut away in ragged holes and soft contact shadow under walls. */
  private buildGround() {
    const { m, w, h } = this;
    const cv = groundFor3D(m), c = cv.getContext("2d")!;
    c.setTransform(2, 0, 0, 2, 0, 0);
    // contact shadow (ambient occlusion) round everything that stands
    const rand = seeded(strHash(m.id) + 9);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      const tallish = (isProp(t?.look) && !FLOOR_LOOKS.has(t!.look!)) || t?.look === "wall" || t?.look === "house" || t?.look === "sanctuary" || t?.look === "tree";
      if (!tallish) continue;
      const g = c.createRadialGradient((x + 0.5) * T, (y + 0.55) * T, 4, (x + 0.5) * T, (y + 0.55) * T, T * 1.05);
      g.addColorStop(0, "rgba(10,14,6,0.32)"); g.addColorStop(1, "rgba(10,14,6,0)");
      c.fillStyle = g; c.fillRect((x - 0.6) * T, (y - 0.5) * T, T * 2.2, T * 2.1);
    }
    // ledges: punch the void out with overlapping discs so the lip is ragged, not square
    c.globalCompositeOperation = "destination-out";
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (tileAt(m, x, y)?.look !== "ledge") continue;
      c.fillStyle = "#000";
      for (let k = 0; k < 3; k++) { c.beginPath(); c.arc((x + 0.2 + rand() * 0.6) * T, (y + 0.2 + rand() * 0.6) * T, T * (0.52 + rand() * 0.22), 0, Math.PI * 2); c.fill(); }
    }
    c.globalCompositeOperation = "source-over";
    const map = this.keep(tex(cv));
    map.anisotropy = 8;
    map.onUpdate = () => { map.onUpdate = null; cv.width = cv.height = 0; }; // it is on the graphics card now
    const mat = this.keep(new THREE.MeshStandardMaterial({ map, roughness: 1, metalness: 0, alphaTest: 0.5 }));
    const geo = this.keep(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).translate(w / 2, 0, h / 2));
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    ground.renderOrder = 2; // last: most of it is behind something
    this.scene.add(ground);
  }

  /**
   * One InstancedMesh per square of the map, so the camera and the sun can each skip what they don't
   * see. Within a square the nearest instances come first: what they hide is then never lit.
   */
  private instances<I extends { p: THREE.Vector3 }>(geo: THREE.BufferGeometry, mat: THREE.Material, list: I[], place: (o: THREE.Object3D, it: I, i: number) => THREE.Color, shadow: { cast: boolean; receive: boolean }, order = 0) {
    const o = new THREE.Object3D(), m = new THREE.Matrix4();
    const near = (p: THREE.Vector3) => p.z * Math.cos(PITCH) + p.y * Math.sin(PITCH);
    const chunks = new Map<string, { m: THREE.Matrix4; c: THREE.Color; d: number }[]>();
    list.forEach((it, i) => {
      o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.scale.set(1, 1, 1);
      const c = place(o, it, i).clone();
      o.updateMatrix(); m.copy(o.matrix);
      const k = `${Math.floor(it.p.x / CHUNK)},${Math.floor(it.p.z / CHUNK)}`;
      if (!chunks.has(k)) chunks.set(k, []);
      chunks.get(k)!.push({ m: m.clone(), c, d: near(it.p) });
    });
    for (const inst of chunks.values()) {
      inst.sort((a, b) => b.d - a.d);
      const mesh = new THREE.InstancedMesh(geo, mat, inst.length);
      inst.forEach((x, i) => { mesh.setMatrixAt(i, x.m); mesh.setColorAt(i, x.c); });
      mesh.computeBoundingSphere();
      mesh.castShadow = shadow.cast; mesh.receiveShadow = shadow.receive; mesh.renderOrder = order;
      this.keep(mesh); this.scene.add(mesh);
    }
  }

  private buildRocks(rocks: { p: THREE.Vector3; s: THREE.Vector3; ry: number; col: THREE.Color }[], seed: number) {
    if (!rocks.length) return;
    const own = this.m.mood?.moss;
    const moss = own !== undefined ? (own === null ? null : hex(own)) : this.theme === "cave" ? null : this.theme === "industrial" ? new THREE.Color("#7c8a5c") : new THREE.Color("#6c9a3c");
    const variants = 4, per: typeof rocks[] = Array.from({ length: variants }, () => []);
    rocks.forEach((r, i) => per[i % variants].push(r));
    const mat = this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 }));
    per.forEach((list, v) => {
      if (!list.length) return;
      const geo = this.keep(rockGeometry(seed + v * 31, moss, new THREE.Color(1, 1, 1)));
      this.instances(geo, mat, list, (o, r) => { o.position.copy(r.p); o.rotation.set(0, r.ry, 0); o.scale.copy(r.s); return r.col; }, { cast: true, receive: true });
    });
  }

  /** Scenery: every solid of one kind and finish is drawn together. */
  private buildParts() {
    const groups = new Map<string, { p: THREE.Vector3; x: Part }[]>();
    for (const { x, z, p } of this.parts) {
      const k = `${p.s} ${p.m}`; if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push({ p: new THREE.Vector3(x + p.x, p.y + p.h / 2, z + p.z), x: p });
    }
    const mats = new Map<string, THREE.Material>(), col = new THREE.Color();
    for (const [k, list] of groups) {
      const [s, m] = k.split(" ") as [Shape, Finish];
      if (!mats.has(m)) mats.set(m, this.keep(FINISH[m]()));
      this.instances(this.keep(SOLIDS[s]()), mats.get(m)!, list, (o, it) => { o.position.copy(it.p); o.rotation.set(it.x.rx, it.x.ry, it.x.rz); o.scale.set(it.x.w, it.x.h, it.x.d); return col.set(it.x.c); }, { cast: m !== "glow", receive: m !== "glow" });
    }
    this.parts = [];
  }

  /** Lava and waterfalls: sheets whose picture moves. */
  private buildFlows() {
    const { m, w, h } = this, lava: THREE.BufferGeometry[] = [], falls: THREE.BufferGeometry[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      if (t?.look === "lava") {
        const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(x + 0.5, 0.03, y + 0.5), uv = g.getAttribute("uv") as THREE.BufferAttribute, p = g.getAttribute("position") as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 3, -p.getZ(i) / 3);
        lava.push(g);
        if ((x * 3 + y * 5) % 7 === 0) this.emitters.push({ x: x + 0.5, y: 0.5, z: y + 0.5, color: new THREE.Color("#ff7a30"), power: 3.4, range: 4.5, flicker: 0.15 });
      } else if (t?.look === "fall") {
        const g = new THREE.PlaneGeometry(1, 3.4).translate(x + 0.5, 1.6, y + 0.98), uv = g.getAttribute("uv") as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, x * 0.5 + uv.getX(i) * 0.5, uv.getY(i) * 1.7);
        falls.push(g);
      }
    }
    const sheet = (gs: THREE.BufferGeometry[], map: THREE.Texture, mat: THREE.Material, u: number, v: number) => {
      if (!gs.length) return;
      const geo = this.keep(mergeGeometries(gs)); gs.forEach((g) => g.dispose());
      this.scene.add(new THREE.Mesh(geo, this.keep(mat))); this.flows.push({ t: map, u, v });
    };
    sheet(lava, lavaTexture(), new THREE.MeshBasicMaterial({ map: lavaTexture() }), 0.012, 0.02);
    sheet(falls, fallTexture(), new THREE.MeshLambertMaterial({ map: fallTexture(), transparent: true, opacity: 0.85, emissive: new THREE.Color("#28505c"), side: THREE.DoubleSide, depthWrite: false }), 0, 0.8);
  }

  private buildCores(cores: { p: THREE.Vector3; r: number; col: THREE.Color }[]) {
    if (!cores.length) return;
    const geo = this.keep(new THREE.IcosahedronGeometry(1, 1));
    const mat = this.keep(new THREE.MeshLambertMaterial({ flatShading: true }));
    this.instances(geo, mat, cores, (o, c, i) => { o.position.copy(c.p); o.rotation.set(0, i, 0); o.scale.set(c.r, c.r * 0.85, c.r); return c.col; }, { cast: true, receive: true });
  }

  private buildLeaves(leaves: { p: THREE.Vector3; n: THREE.Vector3; col: THREE.Color; s: number }[]) {
    if (!leaves.length) return;
    const geo = this.keep(new THREE.PlaneGeometry(1, 1));
    const mat = this.keep(new THREE.MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide }));
    addWind(mat, this.uTime, 0.025);
    const r = seeded(leaves.length);
    // after the hearts, which hide the leaves on the far side
    this.instances(geo, mat, leaves, (o, l) => {
      o.position.copy(l.p);
      o.lookAt(l.p.clone().add(l.n));
      o.rotateZ(r() * Math.PI * 2); o.rotateX((r() - 0.5) * 0.9);
      o.scale.setScalar(l.s);
      return l.col;
    }, { cast: true, receive: true }, 1);
  }

  /** Tufts of tall grass on every patch where wild creatures hide. */
  private buildGrass(rand: () => number) {
    const { m, w, h } = this;
    const tufts: { p: THREE.Vector3; col: THREE.Color; s: number }[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      if (!t?.grass) continue;
      const base = hex(t.color ?? "#4a7a32");
      const bright = base.clone().lerp(new THREE.Color(this.theme === "cave" || this.theme === "industrial" ? "#a89ca8" : "#9cc850"), 0.45);
      for (let k = 0; k < 4; k++) tufts.push({ p: new THREE.Vector3(x + 0.1 + rand() * 0.8, 0, y + 0.1 + rand() * 0.8), col: bright.clone().lerp(new THREE.Color("#d8e870"), rand() * 0.2).multiplyScalar(1 + rand() * 0.3), s: 0.36 + rand() * 0.2 });
    }
    if (!tufts.length) return;
    // three crossed cards make one tuft
    const parts = [0, Math.PI / 3, (2 * Math.PI) / 3].map((a) => new THREE.PlaneGeometry(0.8, 0.6).translate(0, 0.3, 0).rotateY(a));
    const merged = this.keep(mergeGeometries(parts));
    parts.forEach((p) => p.dispose());
    // unlit, dimmed to the area's light: lit thin cards came out black under the sun's grazing angle
    const mat = this.keep(new THREE.MeshBasicMaterial({ map: bladeTexture(), alphaTest: 0.4, side: THREE.DoubleSide }));
    mat.color.setScalar(this.theme === "cave" ? 0.42 : this.theme === "industrial" ? 0.75 : 0.92);
    addWind(mat, this.uTime, 0.06);
    this.instances(merged, mat, tufts, (o, tf) => {
      o.position.copy(tf.p); o.rotation.set(0, rand() * Math.PI, 0); o.scale.set(tf.s, tf.s * (0.85 + rand() * 0.35), tf.s);
      return tf.col;
    }, { cast: false, receive: false }, 1);
  }

  /** A clear, glossy skin over the painted water so the sun glints off moving ripples. */
  private buildWater() {
    const { m, w, h } = this;
    const quads: THREE.BufferGeometry[] = [];
    let col = "#3a8a9a";
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = tileAt(m, x, y);
      const wet = t?.look === "water" || t?.look === "spring";
      if (!wet && !inWater(m, x, y)) continue;
      if (wet) col = t!.color ?? col;
      quads.push(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(x + 0.5, 0.03, y + 0.5));
    }
    if (!quads.length) return;
    const geo = this.keep(mergeGeometries(quads));
    quads.forEach((q) => q.dispose());
    const normals = rippleNormals();
    const mat = this.keep(new THREE.MeshStandardMaterial({ color: hex(col).lerp(new THREE.Color("#4fd0d0"), 0.4), transparent: true, opacity: 0.42, roughness: 0.06, metalness: 0.1, normalMap: normals, normalScale: new THREE.Vector2(0.9, 0.9) }));
    this.water = new THREE.Mesh(geo, mat);
    this.water.receiveShadow = true;
    this.scene.add(this.water);
  }

  private house(x: number, y: number, x1: number, y1: number, t: TileDef, seed: number) {
    const bw = x1 - x + 1, bd = y1 - y + 1, hs = strHash(`${this.m.id}${x},${y}`);
    const cave = this.theme === "cave" || this.theme === "industrial";
    const roofs = cave ? ["#5b5f6e", "#6e5446", "#4f6670"] : ["#b4473f", "#3f6fb4", "#3f8f72", "#8f5fae", "#c27a2e"];
    const roofCol = roofs[hs % roofs.length];
    const wallH = 1.15 + (hs % 3) * 0.12, W = bw - 0.15, Dp = bd - 0.25;
    // front wall: plaster, a timber frame, lit windows and a door
    const PX = 64;
    const [fc, f] = canvas(Math.round(W * PX), Math.round(wallH * PX));
    const [ec, e] = canvas(fc.width, fc.height);
    e.fillStyle = "#000"; e.fillRect(0, 0, ec.width, ec.height);
    const plaster = cave ? "#8a8478" : "#ece0c4", timber = cave ? "#4a4038" : "#6a4630";
    f.fillStyle = plaster; f.fillRect(0, 0, fc.width, fc.height);
    const rr = seeded(hs);
    for (let i = 0; i < 400; i++) { f.fillStyle = `rgba(${rr() < 0.5 ? "0,0,0" : "255,255,255"},0.05)`; f.fillRect(rr() * fc.width, rr() * fc.height, 2, 2); }
    f.fillStyle = timber;
    f.fillRect(0, 0, fc.width, 5); f.fillRect(0, fc.height - 7, fc.width, 7); f.fillRect(0, 0, 5, fc.height); f.fillRect(fc.width - 5, 0, 5, fc.height);
    const cols = Math.max(1, Math.round(W));
    const door = Math.floor(cols / 2);
    for (let i = 0; i < cols; i++) {
      const cx = ((i + 0.5) / cols) * fc.width;
      if (i > 0) f.fillRect((i / cols) * fc.width - 2, 0, 4, fc.height);
      if (i === door) {
        f.fillStyle = "#4a3022"; f.fillRect(cx - 11, fc.height - 46, 22, 40);
        f.fillStyle = "#2e1c12"; f.fillRect(cx - 1, fc.height - 46, 2, 40);
        f.fillStyle = "#e8c060"; f.fillRect(cx + 5, fc.height - 26, 3, 3);
        f.fillStyle = timber;
      } else {
        f.fillStyle = "#3a2a20"; f.fillRect(cx - 12, 16, 24, 22);
        f.fillStyle = "#ffcf7a"; f.fillRect(cx - 10, 18, 9, 8); f.fillRect(cx + 1, 18, 9, 8); f.fillRect(cx - 10, 28, 9, 8); f.fillRect(cx + 1, 28, 9, 8);
        e.fillStyle = "#ffb050"; e.fillRect(cx - 10, 18, 20, 18);
        // a flower box under the window
        f.fillStyle = "#6a4630"; f.fillRect(cx - 13, 38, 26, 5);
        for (let k = 0; k < 7; k++) { f.fillStyle = ["#e84a5a", "#f4d24a", "#ffffff", "#e87ad8"][(k + i) % 4]; f.fillRect(cx - 12 + k * 4, 34 + (k % 2) * 2, 3, 3); }
        f.fillStyle = timber;
      }
    }
    const side = new THREE.MeshStandardMaterial({ color: plaster, roughness: 0.9 });
    const front = new THREE.MeshStandardMaterial({ map: this.keep(tex(fc)), emissiveMap: this.keep(tex(ec)), emissive: new THREE.Color(cave ? 1.2 : 0.35, cave ? 0.9 : 0.25, cave ? 0.5 : 0.12), roughness: 0.9 });
    this.keep(side); this.keep(front);
    const body = new THREE.Mesh(this.keep(new THREE.BoxGeometry(W, wallH, Dp)), [side, side, side, side, front, side]);
    body.position.set(x + bw / 2, wallH / 2, y + bd / 2 + 0.05);
    body.castShadow = body.receiveShadow = true;
    this.scene.add(body);
    // a gabled roof, ridge running left to right, with a little overhang
    const ov = 0.18, rw = W + ov * 2, rd = Dp + ov * 2, rh = 0.55 + Dp * 0.18;
    const shape = new THREE.Shape([new THREE.Vector2(-rd / 2, 0), new THREE.Vector2(rd / 2, 0), new THREE.Vector2(0, rh)]);
    const roofGeo = this.keep(new THREE.ExtrudeGeometry(shape, { depth: rw, bevelEnabled: false }).translate(0, 0, -rw / 2).rotateY(Math.PI / 2));
    const [rc, r] = canvas(64, 64);
    r.fillStyle = roofCol; r.fillRect(0, 0, 64, 64);
    for (let yy = 0; yy < 64; yy += 8) { r.fillStyle = "rgba(0,0,0,0.25)"; r.fillRect(0, yy, 64, 2); for (let xx = (yy / 8) % 2 ? 0 : 8; xx < 64; xx += 16) r.fillRect(xx, yy, 2, 8); }
    const roofTex = this.keep(tex(rc)); roofTex.wrapS = roofTex.wrapT = THREE.RepeatWrapping; roofTex.repeat.set(1.5, 1.5);
    const roof = new THREE.Mesh(roofGeo, this.keep(new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.8, flatShading: true })));
    roof.position.set(x + bw / 2, wallH, y + bd / 2 + 0.05);
    roof.castShadow = roof.receiveShadow = true;
    this.scene.add(roof);
    // a chimney on the larger houses
    if (bw >= 3) {
      const ch = new THREE.Mesh(this.keep(new THREE.BoxGeometry(0.28, 0.6, 0.28)), this.keep(new THREE.MeshStandardMaterial({ color: "#8a6a5a", roughness: 0.9 })));
      ch.position.set(x + bw * 0.72, wallH + rh * 0.75, y + bd / 2 - 0.1); ch.castShadow = true; this.scene.add(ch);
    }
    if (cave) this.emitters.push({ x: x + bw / 2, y: 0.8, z: y1 + 1.3, color: new THREE.Color("#ffb060"), power: 3, range: 4, flicker: 0.1 });
    void t; void seed;
  }

  /** A Hearthspring: a domed stone hall with a sun-disc door under a round arch. */
  private sanctuary(x: number, y: number, x1: number, y1: number, t: TileDef) {
    const bw = x1 - x + 1, bd = y1 - y + 1;
    let door = (x + x1) / 2 + 0.5;
    for (let xx = x; xx <= x1; xx++) if (tileAt(this.m, xx, y1)?.exit) door = xx + 0.5;
    const stone = hex(t.color ?? "#b89470").lerp(new THREE.Color("#d8cbb0"), 0.4);
    const [sc, s] = canvas(128, 128);
    s.fillStyle = `#${stone.getHexString()}`; s.fillRect(0, 0, 128, 128);
    const rr = seeded(3);
    for (let yy = 0; yy < 128; yy += 16) for (let xx = (yy / 16) % 2 ? -16 : 0; xx < 128; xx += 32) {
      s.fillStyle = `rgba(0,0,0,${0.06 + rr() * 0.08})`; s.fillRect(xx + 1, yy + 1, 30, 14);
      s.strokeStyle = "rgba(60,40,30,0.35)"; s.lineWidth = 2; s.strokeRect(xx, yy, 32, 16);
    }
    const stoneTex = this.keep(tex(sc)); stoneTex.wrapS = stoneTex.wrapT = THREE.RepeatWrapping; stoneTex.repeat.set(bw / 1.5, 1);
    const stoneMat = this.keep(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.85 }));
    const H = 1.35, Wd = bw - 0.2, Dp = bd - 0.3;
    const body = new THREE.Mesh(this.keep(new THREE.BoxGeometry(Wd, H, Dp)), stoneMat);
    body.position.set(x + bw / 2, H / 2, y + bd / 2); body.castShadow = body.receiveShadow = true; this.scene.add(body);
    const cornice = new THREE.Mesh(this.keep(new THREE.BoxGeometry(Wd + 0.2, 0.14, Dp + 0.2)), stoneMat);
    cornice.position.set(x + bw / 2, H, y + bd / 2); cornice.castShadow = true; this.scene.add(cornice);
    const dome = new THREE.Mesh(this.keep(new THREE.SphereGeometry(Math.min(Wd, Dp) * 0.42, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2)),
      this.keep(new THREE.MeshStandardMaterial({ color: "#3fb3a6", roughness: 0.35, metalness: 0.3, emissive: new THREE.Color("#0c3a34") })));
    dome.position.set(x + bw / 2, H + 0.07, y + bd / 2); dome.castShadow = true; this.scene.add(dome);
    // the door: a round-topped arch of pale stone round a dark door with a golden sun disc
    const fz = y + bd / 2 + Dp / 2 + 0.01;
    const arch = new THREE.Mesh(this.keep(new THREE.TorusGeometry(0.38, 0.09, 6, 16, Math.PI)), this.keep(new THREE.MeshStandardMaterial({ color: "#e8dcc0", roughness: 0.7 })));
    arch.position.set(door, 0.75, fz + 0.04); arch.castShadow = true; this.scene.add(arch);
    for (const sx of [-0.38, 0.38]) { const p = new THREE.Mesh(this.keep(new THREE.BoxGeometry(0.18, 0.75, 0.18)), arch.material); p.position.set(door + sx, 0.375, fz + 0.04); p.castShadow = true; this.scene.add(p); }
    const [dc, d] = canvas(64, 96);
    d.fillStyle = "#2c3a40"; d.fillRect(0, 0, 64, 96);
    d.fillStyle = "#1c262a"; d.beginPath(); d.arc(32, 32, 32, Math.PI, 0); d.fill();
    d.strokeStyle = "#e8c060"; d.lineWidth = 3; d.beginPath(); d.arc(32, 46, 15, 0, Math.PI * 2); d.stroke();
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; d.beginPath(); d.moveTo(32 + Math.cos(a) * 18, 46 + Math.sin(a) * 18); d.lineTo(32 + Math.cos(a) * 25, 46 + Math.sin(a) * 25); d.stroke(); }
    d.fillStyle = "#f4d878"; d.beginPath(); d.arc(32, 46, 6, 0, Math.PI * 2); d.fill();
    const doorTex = this.keep(tex(dc));
    const doorMesh = new THREE.Mesh(this.keep(new THREE.PlaneGeometry(0.62, 0.95)), this.keep(new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.6, metalness: 0.2, emissive: new THREE.Color("#3a2a08"), emissiveMap: doorTex })));
    doorMesh.position.set(door, 0.47, fz + 0.02); this.scene.add(doorMesh);
    this.emitters.push({ x: door, y: 1.1, z: fz + 0.4, color: new THREE.Color("#7fe8d8"), power: 2.2, range: 3.5, flicker: 0.05 });
  }

  private lamp(x: number, y: number) {
    const iron = this.keep(new THREE.MeshStandardMaterial({ color: "#2a3134", roughness: 0.5, metalness: 0.6 }));
    const post = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.04, 0.06, 1.5, 8)), iron);
    post.position.set(x + 0.5, 0.75, y + 0.55); post.castShadow = true; this.scene.add(post);
    const cap = new THREE.Mesh(this.keep(new THREE.ConeGeometry(0.17, 0.14, 4)), iron);
    cap.position.set(x + 0.5, 1.72, y + 0.55); cap.rotation.y = Math.PI / 4; cap.castShadow = true; this.scene.add(cap);
    const glass = new THREE.Mesh(this.keep(new THREE.BoxGeometry(0.2, 0.24, 0.2)), this.keep(new THREE.MeshStandardMaterial({ color: "#9ff0e0", emissive: new THREE.Color("#5fe0c8"), emissiveIntensity: 1.4, roughness: 0.2 })));
    glass.position.set(x + 0.5, 1.55, y + 0.55); this.scene.add(glass);
    this.emitters.push({ x: x + 0.5, y: 1.55, z: y + 0.55, color: new THREE.Color("#ffd9a0"), power: 3.5, range: 4.5, flicker: 0.04 });
  }

  private planter(x: number, y: number, t: TileDef, rand: () => number, clump: (cx: number, cy: number, cz: number, r: number, base: THREE.Color, n: number) => void) {
    const box = new THREE.Mesh(this.keep(new THREE.BoxGeometry(0.8, 0.38, 0.8)), this.keep(new THREE.MeshStandardMaterial({ color: hex(t.color ?? "#8a5a3a"), roughness: 0.85 })));
    box.position.set(x + 0.5, 0.19, y + 0.5); box.castShadow = box.receiveShadow = true; this.scene.add(box);
    clump(x + 0.5, 0.55, y + 0.5, 0.32, new THREE.Color("#4f8f34"), 14);
    const petals = ["#e84a5a", "#f4d24a", "#ffffff", "#e87ad8"];
    const geo = this.keep(new THREE.SphereGeometry(0.05, 6, 4));
    for (let k = 0; k < 6; k++) {
      const f = new THREE.Mesh(geo, this.keep(new THREE.MeshStandardMaterial({ color: petals[k % 4], roughness: 0.6 })));
      f.position.set(x + 0.25 + rand() * 0.5, 0.62 + rand() * 0.15, y + 0.3 + rand() * 0.5); this.scene.add(f);
    }
  }

  private waystone(x: number, y: number, t: TileDef, node: boolean) {
    const geo = this.keep(new THREE.CylinderGeometry(0.16, 0.26, 1.5, 6).translate(0, 0.75, 0));
    const mat = this.keep(new THREE.MeshStandardMaterial({ color: hex(t.color ?? "#8a8a8a"), roughness: 0.7, flatShading: true }));
    const s = new THREE.Mesh(geo, mat); s.position.set(x + 0.5, 0, y + 0.55); s.castShadow = s.receiveShadow = true; this.scene.add(s);
    if (node) {
      const rune = new THREE.Mesh(this.keep(new THREE.OctahedronGeometry(0.13)), this.keep(new THREE.MeshStandardMaterial({ color: "#ffe6a0", emissive: new THREE.Color("#ffc860"), emissiveIntensity: 1.6 })));
      rune.position.set(x + 0.5, 1.78, y + 0.55); this.scene.add(rune);
      this.emitters.push({ x: x + 0.5, y: 1.7, z: y + 0.7, color: new THREE.Color("#ffd080"), power: 2.5, range: 3.5, flicker: 0.02 });
    }
  }

  private brazier(x: number, y: number) {
    const b = new THREE.Mesh(this.keep(new THREE.CylinderGeometry(0.25, 0.15, 0.5, 8)), this.keep(new THREE.MeshStandardMaterial({ color: "#6a5040", metalness: 0.5, roughness: 0.5 })));
    b.position.set(x + 0.5, 0.25, y + 0.5); b.castShadow = true; this.scene.add(b);
    const fire = new THREE.Mesh(this.keep(new THREE.ConeGeometry(0.18, 0.4, 7)), this.keep(new THREE.MeshBasicMaterial({ color: "#ffb040" })));
    fire.position.set(x + 0.5, 0.7, y + 0.5); this.scene.add(fire);
    this.emitters.push({ x: x + 0.5, y: 0.9, z: y + 0.5, color: new THREE.Color("#ff9a40"), power: 4, range: 5, flicker: 0.25 });
  }

  private glowGrowths(rand: () => number) {
    const { m, w, h, theme } = this;
    const often = m.mood?.crystals ?? (theme === "cave" ? 0.16 : theme === "forest" || theme === "shrine" ? 0.1 : 0);
    if (!often) return;
    const hue: RGB = CRYSTAL_HUES[strHash(m.id) % CRYSTAL_HUES.length], own = m.mood?.crystal, tall = theme === "cave" || !!own;
    const shards: { p: THREE.Vector3; s: THREE.Vector3; r: THREE.Euler; c: THREE.Color }[] = [];
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w; x++) {
      if (tileAt(m, x, y)?.look !== "wall") continue;
      const below = tileAt(m, x, y + 1);
      if (!walkable(below) || rand() > often) continue;
      const col = own ? hex(own) : theme === "cave" ? new THREE.Color(hue[0] / 255, hue[1] / 255, hue[2] / 255) : new THREE.Color(theme === "shrine" ? "#96ffd2" : "#a0f0c0");
      const cx = x + 0.3 + rand() * 0.4, cz = y + 1.02;
      const n = tall ? 3 + Math.floor(rand() * 3) : 4;
      for (let k = 0; k < n; k++) {
        const big = tall ? 0.35 + rand() * 0.45 : 0.12 + rand() * 0.1;
        shards.push({ p: new THREE.Vector3(cx + (rand() - 0.5) * 0.4, 0, cz + (rand() - 0.5) * 0.2), s: new THREE.Vector3(0.09 + rand() * 0.06, big, 0.09 + rand() * 0.06), r: new THREE.Euler((rand() - 0.2) * 0.6, rand() * 3, (rand() - 0.5) * 0.9), c: col });
      }
      this.emitters.push({ x: cx, y: 0.4, z: cz + 0.2, color: col, power: tall ? 2.2 : 1.2, range: tall ? 4 : 2.5, flicker: 0.15 });
    }
    if (!shards.length) return;
    const geo = this.keep(new THREE.OctahedronGeometry(1, 0).scale(1, 1, 1).translate(0, 0.9, 0));
    const mat = this.keep(new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: new THREE.Color("#ffffff"), emissiveIntensity: 0.55, roughness: 0.2, flatShading: true, transparent: true, opacity: 0.92 }));
    const mesh = new THREE.InstancedMesh(geo, mat, shards.length);
    const o = new THREE.Object3D();
    shards.forEach((s, i) => { o.position.copy(s.p); o.rotation.copy(s.r); o.scale.copy(s.s); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); mesh.setColorAt(i, s.c); });
    // the emissive takes the instance colour too
    mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("vec3 totalEmissiveRadiance = emissive;", "vec3 totalEmissiveRadiance = emissive * vColor.rgb;"); };
    this.keep(mesh); this.scene.add(mesh);
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}

/** Joins plain geometries that share the same attributes (position, normal, uv) into one. */
function mergeGeometries(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = ["position", "normal", "uv"];
  const out = new THREE.BufferGeometry();
  const idx: number[] = [];
  let offset = 0;
  for (const name of names) {
    const size = gs[0].getAttribute(name).itemSize;
    const total = gs.reduce((n, g) => n + g.getAttribute(name).count, 0);
    const arr = new Float32Array(total * size);
    let o = 0;
    for (const g of gs) { const a = g.getAttribute(name).array as Float32Array; arr.set(a, o); o += a.length; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  for (const g of gs) {
    const ix = g.getIndex();
    const n = g.getAttribute("position").count;
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + offset);
    else for (let i = 0; i < n; i++) idx.push(i + offset);
    offset += n;
  }
  out.setIndex(idx);
  return out;
}

// ------------------------------------------------------------------ renderer

const CELL_W = 64, CELL_H = 96, FOOT_Y = 84, ATLAS_COLS = 8, ATLAS_ROWS = 3;
const LIGHT_POOL = 8, LANTERN = new THREE.Color("#ffc890");
/** What the camera can see, measured from the sun: the shadow box covers this and no more (tiles). */
const SHADOW_BOX = { left: -9.5, right: 9.5, bottom: -7.75, top: 9 }, SHADOW_PX = 1024;

export class World3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.PerspectiveCamera;
  private sun = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private pool: THREE.PointLight[] = [];
  private uTime = { value: 0 };
  private current: MapScene | null = null;
  private stale = false;
  /** The map just left, let go after the next one is on screen so the shaders they share aren't built twice. */
  private retired: MapScene | null = null;
  private atlas: HTMLCanvasElement;
  private atlasCtx: CanvasRenderingContext2D;
  private atlasTex: THREE.CanvasTexture;
  private cards: THREE.Mesh[] = [];
  /** What the shadow map was last drawn for, and how many frames ago. */
  private shadowKey = "";
  private shadowAge = 0;
  /** The emitters nearest the view, picked again when it has moved a little. */
  private near: { x: number; z: number; list: Emitter[] } | null = null;
  private cardMat: THREE.MeshBasicMaterial;
  private cardTopMat: THREE.MeshBasicMaterial;
  private cardDepth: THREE.MeshDepthMaterial;

  /** Throws if WebGL is not available; the caller falls back to the 2D view. */
  constructor(private pxW: number, private pxH: number) {
    this.canvas = document.createElement("canvas");
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    // after the graphics card was reset, the map is painted and uploaded again
    this.canvas.addEventListener("webglcontextrestored", () => { this.stale = true; });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pxW, pxH, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // drawn again only when something in it has moved
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(FOV, pxW / pxH, 0.5, 120);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_PX, SHADOW_PX);
    const sc = this.sun.shadow.camera;
    Object.assign(sc, SHADOW_BOX); sc.near = 1; sc.far = 60;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3;
    for (let i = 0; i < LIGHT_POOL; i++) { const p = new THREE.PointLight(0xffffff, 0, 4, 2); this.pool.push(p); }
    [this.atlas, this.atlasCtx] = canvas(CELL_W * ATLAS_COLS, CELL_H * ATLAS_ROWS);
    this.atlasTex = tex(this.atlas);
    this.atlasTex.magFilter = THREE.NearestFilter; this.atlasTex.minFilter = THREE.LinearFilter; this.atlasTex.generateMipmaps = false;
    this.cardMat = new THREE.MeshBasicMaterial({ map: this.atlasTex, alphaTest: 0.5, side: THREE.DoubleSide });
    this.cardTopMat = new THREE.MeshBasicMaterial({ map: this.atlasTex, alphaTest: 0.5, depthTest: false, transparent: true });
    this.cardDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.atlasTex, alphaTest: 0.5 });
  }

  /** Maps whose look the 3D view handles; the rest (indoor halls) stay 2D. */
  static handles(m: MapDef): boolean { return themeOf(m) !== "sanctuary"; }

  private sceneFor(m: MapDef): MapScene {
    if (this.current?.m === m && !this.stale) return this.current;
    this.stale = false;
    if (this.current) { for (const l of this.pool) this.current.scene.remove(l); this.retired = this.current; }
    for (const c of this.cards) c.removeFromParent();
    const s = new MapScene(m, this.uTime);
    const mood = s.mood;
    this.sun.color.set(mood.sunColor); this.sun.intensity = mood.sun;
    this.hemi.color.set(mood.sky); this.hemi.groundColor.set(mood.ground); this.hemi.intensity = mood.hemi;
    // every light costs work on every surface, so maps with few lamps get a small pool (three sizes, to share shaders)
    const lamps = s.emitters.length + (mood.lantern ? 1 : 0);
    s.scene.add(this.sun, this.sun.target, this.hemi, ...this.pool.slice(0, lamps > 4 ? LIGHT_POOL : lamps ? 4 : 0));
    this.shadowKey = ""; this.near = null;
    s.scene.fog = new THREE.Fog(mood.fog, mood.fogNear, mood.fogFar);
    this.renderer.toneMappingExposure = mood.exposure;
    this.cardMat.color.setScalar(mood.figureTint);
    this.current = s;
    return s;
  }

  /**
   * Renders the map seen from a camera centred where the 2D camera's view is centred
   * ((camX, camY) is its top-left in world pixels, vw x vh its size). Figures with a ground
   * position are stood up as cards; the rest are ignored (the caller draws them).
   */
  render(m: MapDef, camX: number, camY: number, vw: number, vh: number, t: number, figures: FigureDraw[], player: { x: number; y: number }) {
    const s = this.sceneFor(m);
    this.uTime.value = t;
    // the camera: aim at the middle of the 2D view, from the south, pitched down
    const tx = (camX + vw / 2) / T, tz = (camY + vh / 2) / T + 0.6;
    const halfW = Math.tan((FOV * Math.PI) / 360) * this.camera.aspect;
    const dist = FRAME_TILES / (2 * halfW);
    this.camera.position.set(tx, Math.sin(PITCH) * dist, tz + Math.cos(PITCH) * dist);
    this.camera.lookAt(tx, 0, tz);
    this.camera.updateMatrixWorld();
    // the sun and its shadow box follow the view, in whole shadow pixels so shadow edges stay still
    const Z = new THREE.Vector3(...s.mood.sunDir).normalize(), X = new THREE.Vector3(0, 1, 0).cross(Z).normalize(), Y = Z.clone().cross(X);
    const at = new THREE.Vector3(tx, 0, tz - 2);
    const px = (SHADOW_BOX.right - SHADOW_BOX.left) / SHADOW_PX, py = (SHADOW_BOX.top - SHADOW_BOX.bottom) / SHADOW_PX;
    const u = Math.round(at.dot(X) / px), v = Math.round(at.dot(Y) / py);
    this.sun.target.position.copy(Z).multiplyScalar(at.dot(Z)).addScaledVector(X, u * px).addScaledVector(Y, v * py);
    this.sun.position.copy(this.sun.target.position).addScaledVector(Z, 25);
    this.sun.target.updateMatrixWorld();
    // the nearest lights get the pool; a lantern on the player in the dark
    if (!this.near || Math.hypot(this.near.x - tx, this.near.z - tz) > 0.4) {
      const d = (e: Emitter) => Math.hypot(e.x - tx, e.z - tz);
      this.near = { x: tx, z: tz, list: s.emitters.filter((e) => d(e) <= 16).sort((a, b) => d(a) - d(b)).slice(0, LIGHT_POOL) };
    }
    const want = s.mood.lantern ? [{ x: player.x, y: 1.3, z: player.y + 0.2, color: LANTERN, power: 4, range: 6, flicker: 0.06 }, ...this.near.list] : this.near.list;
    this.pool.forEach((l, i) => {
      const e = want[i];
      if (!e) { l.intensity = 0; return; }
      l.position.set(e.x, e.y, e.z); l.color.copy(e.color); l.distance = e.range;
      l.intensity = e.power * (1 + e.flicker * Math.sin(t * 9 + e.x * 3) * Math.sin(t * 5.3 + e.z));
    });
    for (const f of s.flows) f.t.offset.set((t * f.u) % 1, (t * f.v) % 1);
    if (s.water) { const n = (s.water.material as THREE.MeshStandardMaterial).normalMap!; n.offset.set(t * 0.03, t * 0.017); n.repeat.set(0.6, 0.6); }
    // only the figures in or near the view, which is wider at the back
    const shown = figures.filter((f) => f.wx !== undefined && f.wy !== undefined && Math.abs(f.wx / T - tx) < 10.5 && f.wy / T - tz > -9 && f.wy / T - tz < 7.5);
    this.drawCards(s, camX, camY, shown);
    // shadows: again when the view or a figure moves, and now and then for creatures that breathe in place
    const key = `${m.id}|${u},${v}|${shown.map((f) => `${Math.round(f.wx!)},${Math.round(f.wy!)}`).join(";")}`;
    if (key !== this.shadowKey || ++this.shadowAge >= 8) { this.renderer.shadowMap.needsUpdate = true; this.shadowKey = key; this.shadowAge = 0; }
    this.renderer.render(s.scene, this.camera);
    this.retired?.dispose(); this.retired = null;
  }

  /** Each figure is painted into its own cell of the atlas, then shown on a card facing the camera. */
  private drawCards(s: MapScene, camX: number, camY: number, figures: FigureDraw[]) {
    const c = this.atlasCtx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.atlas.width, this.atlas.height);
    const list = figures.slice(0, ATLAS_COLS * ATLAS_ROWS);
    while (this.cards.length < list.length) {
      const i = this.cards.length, col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS);
      const geo = new THREE.PlaneGeometry(CELL_W / T, CELL_H / T).translate(0, (CELL_H / 2 - (CELL_H - FOOT_Y)) / T, 0);
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (col + uv.getX(k)) / ATLAS_COLS, 1 - (row + 1 - uv.getY(k)) / ATLAS_ROWS);
      const mesh = new THREE.Mesh(geo, this.cardMat);
      mesh.customDepthMaterial = this.cardDepth;
      mesh.castShadow = true;
      this.cards.push(mesh);
    }
    this.cards.forEach((card, i) => {
      const f = list[i];
      if (!f) { card.removeFromParent(); return; }
      if (card.parent !== s.scene) s.scene.add(card);
      const col = i % ATLAS_COLS, row = Math.floor(i / ATLAS_COLS);
      c.save();
      c.beginPath(); c.rect(col * CELL_W, row * CELL_H, CELL_W, CELL_H); c.clip();
      c.translate(col * CELL_W + CELL_W / 2 - (f.wx! - camX), row * CELL_H + FOOT_Y - (f.wy! - camY));
      f.draw(c);
      c.restore();
      card.material = f.top ? this.cardTopMat : this.cardMat;
      card.renderOrder = f.top ? 10 : 0;
      card.castShadow = !f.top;
      // stood on its foot, leaning back to face the camera
      card.position.set(f.wx! / T, 0.01, f.wy! / T - 0.15);
      card.rotation.set(-PITCH * 0.85, 0, 0);
    });
    this.atlasTex.needsUpdate = true;
  }

  /** Where a point on the ground shows on screen, in the view's pixels. */
  project(x: number, z: number): { x: number; y: number } {
    const v = new THREE.Vector3(x, 0, z).project(this.camera);
    return { x: (v.x * 0.5 + 0.5) * this.pxW, y: (-v.y * 0.5 + 0.5) * this.pxH };
  }

  /** Path exits in view, with the way out (0 up, 1 down, 2 left, 3 right). */
  exits(): [number, number, number][] { return this.current?.exits ?? []; }
}
