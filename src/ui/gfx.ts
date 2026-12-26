/**
 * Shared drawing helpers and the visual style of the game's screens. Layout is in logical pixels
 * (480 x 320); the canvas backing store is SCALE times larger so text and sprites stay sharp.
 * docs/UI_DESIGN.md describes the palette and layout for the Unreal port.
 */
export const W = 480, H = 320, SCALE = 2;

let c: CanvasRenderingContext2D;
export function setContext(ctx: CanvasRenderingContext2D) { c = ctx; }
export const g = () => c;

export const FONT = `"Trebuchet MS", "Segoe UI", Verdana, sans-serif`;
export const MONO = `Menlo, Consolas, monospace`;

export const PAL = {
  ink: "#1b2230",
  paper: "#f6f3ea",
  frame: "#2c3a4f",
  frameLight: "#8fa6c4",
  boxDark: "#263243",
  boxDarker: "#1a2331",
  text: "#f3f6fb",
  textDim: "#a9b6c9",
  accent: "#ffcf4a",
  hpHigh: ["#5be37a", "#2fb457"],
  hpMid: ["#ffd84a", "#e0a81c"],
  hpLow: ["#ff6a5a", "#d0362b"],
  exp: ["#6fc3ff", "#2f8fe0"],
  male: "#5aa8ff",
  female: "#ff7aa8",
} as const;

/** Type colours (the usual community palette); custom types fall back to a colour from their name. */
export const TYPE_COLORS: Record<string, string> = {
  Normal: "#a8a878", Fire: "#f08030", Water: "#6890f0", Electric: "#f8d030", Grass: "#78c850", Ice: "#98d8d8",
  Fighting: "#c03028", Poison: "#a040a0", Ground: "#e0c068", Flying: "#a890f0", Psychic: "#f85888", Bug: "#a8b820",
  Rock: "#b8a038", Ghost: "#705898", Dragon: "#7038f8", Dark: "#705848", Steel: "#b8b8d0", Fairy: "#ee99ac",
  Shadow: "#4d3a6e",
};
export function typeColor(t: string) {
  if (TYPE_COLORS[t]) return TYPE_COLORS[t];
  let h = 0;
  for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 50% 55%)`;
}
export const STATUS_STYLE: Record<string, { label: string; color: string }> = {
  psn: { label: "PSN", color: "#a040a0" }, tox: { label: "TOX", color: "#6a1f8a" }, brn: { label: "BRN", color: "#e8682a" },
  par: { label: "PAR", color: "#d8b020" }, slp: { label: "SLP", color: "#8a8a9a" }, frz: { label: "FRZ", color: "#58b8d8" }, ptr: { label: "PTR", color: "#8c8478" },
  fnt: { label: "FNT", color: "#c83030" }, hyper: { label: "HYP", color: "#6a35b8" },
};

export function text(s: string, x: number, y: number, color: string = PAL.ink, size = 12, align: CanvasTextAlign = "left", weight = "normal", font = FONT) {
  c.fillStyle = color; c.font = `${weight} ${size}px ${font}`; c.textAlign = align; c.textBaseline = "alphabetic"; c.fillText(s, x, y);
}
/** Text with a dark outline, for labels drawn over the battle scene. */
export function outlined(s: string, x: number, y: number, color = "#fff", size = 12, align: CanvasTextAlign = "left", weight = "bold") {
  c.font = `${weight} ${size}px ${FONT}`; c.textAlign = align; c.textBaseline = "alphabetic";
  c.lineJoin = "round"; c.lineWidth = 3; c.strokeStyle = "rgba(10,14,22,0.85)"; c.strokeText(s, x, y);
  c.fillStyle = color; c.fillText(s, x, y);
}
export function textWidth(s: string, size = 12, weight = "normal") { c.font = `${weight} ${size}px ${FONT}`; return c.measureText(s).width; }

export function roundRect(x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.roundRect(x, y, w, h, r);
}
export function fillRound(x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill();
}
export function vgrad(y0: number, y1: number, stops: [number, string][]) {
  const gr = c.createLinearGradient(0, y0, 0, y1);
  for (const [o, col] of stops) gr.addColorStop(o, col);
  return gr;
}

/** The light panel used by menus and dialog boxes: soft paper fill, dark frame, light inner rule. */
export function panel(x: number, y: number, w: number, h: number) {
  fillRound(x, y, w, h, 8, PAL.frame);
  fillRound(x + 3, y + 3, w - 6, h - 6, 6, vgrad(y, y + h, [[0, "#fffdf6"], [1, "#ece6d6"]]));
  roundRect(x + 5.5, y + 5.5, w - 11, h - 11, 4); c.strokeStyle = "rgba(44,58,79,0.18)"; c.lineWidth = 1; c.stroke();
}
/** The dark panel used inside battle (message box, command box). */
export function darkPanel(x: number, y: number, w: number, h: number) {
  fillRound(x, y, w, h, 8, "#0d1320");
  fillRound(x + 2, y + 2, w - 4, h - 4, 7, PAL.frameLight);
  fillRound(x + 4, y + 4, w - 8, h - 8, 5, vgrad(y, y + h, [[0, "#2e3d55"], [1, "#1b2536"]]));
}

/** HP bar with the usual green / yellow / red colours. */
export function hpBar(x: number, y: number, w: number, frac: number, h = 6) {
  fillRound(x - 1, y - 1, w + 2, h + 2, 3, "#0f1520");
  fillRound(x, y, w, h, 2, "#3a4254");
  const f = Math.max(0, Math.min(1, frac));
  const col = f > 0.5 ? PAL.hpHigh : f > 0.2 ? PAL.hpMid : PAL.hpLow;
  if (f > 0) {
    fillRound(x, y, Math.max(2, w * f), h, 2, vgrad(y, y + h, [[0, col[0]], [1, col[1]]]));
    c.fillStyle = "rgba(255,255,255,0.35)"; c.fillRect(x + 1, y + 1, Math.max(0, w * f - 2), 1);
  }
}
export function expBar(x: number, y: number, w: number, frac: number) {
  fillRound(x, y, w, 3, 1.5, "#1a2233");
  const f = Math.max(0, Math.min(1, frac));
  if (f > 0) fillRound(x, y, w * f, 3, 1.5, vgrad(y, y + 3, [[0, PAL.exp[0]], [1, PAL.exp[1]]]));
}
export function statusBadge(status: string, x: number, y: number) {
  const st = STATUS_STYLE[status];
  if (!st) return 0;
  fillRound(x, y, 26, 11, 3, st.color);
  text(st.label, x + 13, y + 9, "#fff", 8, "center", "bold");
  return 28;
}
/** The dark light around a Shadow creature. */
export const SHADOW_GLOW = "#8a3ff0";
/** The light around whoever holds an item with an aura: it goes through all colours. */
export const auraGlow = () => `hsl(${Math.round(performance.now() / 11) % 360} 95% 65%)`;
/** "12/20", or a dash for moves that never run out. */
export const ppText = (m: { pp: number; maxPp: number; unlimited?: boolean }) => (m.unlimited ? "--" : `${m.pp}/${m.maxPp}`);
export function typeBadge(type: string, x: number, y: number, w = 46) {
  fillRound(x, y, w, 13, 4, typeColor(type));
  roundRect(x + 0.5, y + 0.5, w - 1, 12, 4); c.strokeStyle = "rgba(0,0,0,0.25)"; c.lineWidth = 1; c.stroke();
  outlined(type.toUpperCase(), x + w / 2, y + 10, "#fff", 8, "center");
}
export function genderMark(gender: string | undefined, x: number, y: number, size = 11) {
  if (gender === "M") text("♂", x, y, PAL.male, size, "left", "bold");
  else if (gender === "F") text("♀", x, y, PAL.female, size, "left", "bold");
}
/** A cursor arrow pointing right, bobbing slightly. */
export function cursorArrow(x: number, y: number, color: string = PAL.ink) {
  const t = performance.now() / 1000, dx = Math.round(Math.sin(t * 6) * 1.5);
  c.fillStyle = color; c.beginPath(); c.moveTo(x + dx, y - 5); c.lineTo(x + dx + 6, y); c.lineTo(x + dx, y + 5); c.closePath(); c.fill();
}

export function wrap(s: string, maxWidth: number, size = 12): string[] {
  if (s.includes("\n")) return s.split("\n").flatMap((p) => wrap(p, maxWidth, size));
  const out: string[] = []; let line = "";
  for (const w of s.split(" ")) {
    const next = (line + " " + w).trim();
    if (line && textWidth(next, size) > maxWidth) { out.push(line); line = w; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

export const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
export const ease = {
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  inOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  outBack: (t: number) => { const k = 1.70158; return 1 + (k + 1) * (t - 1) ** 3 + k * (t - 1) ** 2; },
};
