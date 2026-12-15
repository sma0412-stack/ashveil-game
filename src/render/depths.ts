/**
 * What you see past a ledge: the depths of the mountain. A cavern far bigger than the area you
 * stand in, drawn in parallax layers that move slower than the ground, so the drop feels deep:
 * a colour wash, far walls with distant lights, falling water, drifting mist and motes.
 * Each theme has its own palette. The far layer is painted once per theme and cached.
 */
type Pal = { top: string; bottom: string; wall: string; wallLit: string; lights: string[]; mist: string; falls: boolean; motes: string };
const PALETTE: Record<string, Pal> = {
  cave: { top: "#070815", bottom: "#191a33", wall: "#11121f", wallLit: "#26284a", lights: ["150,230,255", "200,160,255", "120,255,210"], mist: "120,130,200", falls: true, motes: "170,210,255" },
  town: { top: "#120c1a", bottom: "#3a2232", wall: "#1c1420", wallLit: "#3a2a38", lights: ["255,200,120", "255,170,90", "255,225,160"], mist: "220,150,120", falls: false, motes: "255,200,140" },
  forest: { top: "#06140f", bottom: "#163428", wall: "#0b1d16", wallLit: "#1f4434", lights: ["170,255,170", "220,255,140", "140,240,220"], mist: "150,210,170", falls: true, motes: "220,255,170" },
  shrine: { top: "#06121a", bottom: "#17323a", wall: "#0b1a20", wallLit: "#1f3e48", lights: ["160,255,220", "200,255,240"], mist: "160,220,220", falls: true, motes: "200,255,230" },
  industrial: { top: "#0b0d12", bottom: "#24242c", wall: "#121318", wallLit: "#2b2c36", lights: ["255,150,70", "255,190,110", "200,220,255"], mist: "150,150,170", falls: false, motes: "255,170,110" },
  field: { top: "#0a1a14", bottom: "#24402e", wall: "#10241a", wallLit: "#28503a", lights: ["230,255,170", "255,240,170"], mist: "190,220,170", falls: true, motes: "240,255,190" },
};
const TAU = Math.PI * 2;
function h(n: number) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

const FAR_W = 1024, FAR_H = 420;
const farCache = new Map<string, HTMLCanvasElement>();
/** The far cavern: walls and pillars in silhouette, lit at their edges, with points of light. */
function farLayer(theme: string, p: Pal) {
  const hit = farCache.get(theme);
  if (hit) return hit;
  const cv = document.createElement("canvas"); cv.width = FAR_W; cv.height = FAR_H;
  const c = cv.getContext("2d")!;
  // two ranges of rock: the far one paler, the nearer one darker with lit rims
  for (const [depth, base, amp] of [[0, p.wallLit, 60], [1, p.wall, 90]] as [number, string, number][]) {
    c.fillStyle = base; c.beginPath(); c.moveTo(0, FAR_H);
    for (let x = 0; x <= FAR_W; x += 8) {
      // periodic in x so the layer tiles seamlessly
      const u = (x / FAR_W) * TAU;
      const y = FAR_H * (0.35 + depth * 0.18) - Math.sin(u * 3 + depth) * amp * 0.5 - Math.sin(u * 7 + depth * 2) * amp * 0.25 - Math.sin(u * 13) * amp * 0.1;
      c.lineTo(x, y);
    }
    c.lineTo(FAR_W, FAR_H); c.closePath(); c.fill();
  }
  // pillars that rise from the depths and hang from the dark above
  for (let i = 0; i < 9; i++) {
    const x = h(i + 3) * FAR_W, w = 18 + h(i + 5) * 40, top = FAR_H * (0.1 + h(i + 7) * 0.35);
    c.fillStyle = p.wall;
    c.beginPath(); c.moveTo(x - w, FAR_H); c.lineTo(x - w * 0.4, top); c.lineTo(x + w * 0.3, top - 10); c.lineTo(x + w, FAR_H); c.closePath(); c.fill();
    c.fillStyle = p.wallLit; c.globalAlpha = 0.6;
    c.beginPath(); c.moveTo(x - w * 0.4, top); c.lineTo(x - w * 0.15, top); c.lineTo(x - w * 0.6, FAR_H); c.lineTo(x - w, FAR_H); c.closePath(); c.fill();
    c.globalAlpha = 1;
    // a stalactite curtain above
    c.fillStyle = p.wall;
    c.beginPath(); c.moveTo(x - w * 1.5, 0); c.lineTo(x, top * 0.5 * h(i + 11)); c.lineTo(x + w * 1.5, 0); c.closePath(); c.fill();
  }
  // distant lights: settlements, crystal seams or furnaces, depending on the theme
  for (let i = 0; i < 70; i++) {
    const x = h(i + 100) * FAR_W, y = FAR_H * (0.3 + h(i + 200) * 0.6), col = p.lights[i % p.lights.length];
    const r = 1 + h(i + 300) * 2.5;
    const g = c.createRadialGradient(x, y, 0, x, y, r * 4);
    g.addColorStop(0, `rgba(${col},0.9)`); g.addColorStop(0.3, `rgba(${col},0.35)`); g.addColorStop(1, `rgba(${col},0)`);
    c.fillStyle = g; c.fillRect(x - r * 4, y - r * 4, r * 8, r * 8);
    // wrap lights that straddle the seam
    if (x < r * 4) { c.save(); c.translate(FAR_W, 0); c.fillRect(x - r * 4, y - r * 4, r * 8, r * 8); c.restore(); }
  }
  farCache.set(theme, cv);
  return cv;
}

export function drawDepths(c: CanvasRenderingContext2D, theme: string, camX: number, camY: number, vw: number, vh: number, t: number) {
  const p = PALETTE[theme] ?? PALETTE.cave;
  const g = c.createLinearGradient(0, 0, 0, vh);
  g.addColorStop(0, p.top); g.addColorStop(1, p.bottom);
  c.fillStyle = g; c.fillRect(0, 0, vw, vh);
  // a glow far below: the heart of the mountain
  const glow = c.createRadialGradient(vw / 2, vh * 1.1, 10, vw / 2, vh * 1.1, vw * 0.8);
  glow.addColorStop(0, `rgba(${p.lights[0]},0.16)`); glow.addColorStop(1, `rgba(${p.lights[0]},0)`);
  c.fillStyle = glow; c.fillRect(0, 0, vw, vh);
  // far walls at a fifth of the ground's speed
  const far = farLayer(theme, p);
  const fx = -(((camX * 0.2) % FAR_W) + FAR_W) % FAR_W, fy = vh - FAR_H * 0.9 - camY * 0.08;
  for (let x = fx; x < vw; x += FAR_W) c.drawImage(far, x, fy);
  c.save(); c.globalCompositeOperation = "lighter";
  // falling water: thin pale strands far off, moving at the far layer's speed
  if (p.falls) for (let i = 0; i < 5; i++) {
    const wx = ((h(i + 40) * FAR_W - camX * 0.2) % FAR_W + FAR_W) % FAR_W, top = vh * (0.05 + h(i + 41) * 0.2);
    for (let k = 0; k < 3; k++) {
      const a = 0.05 + 0.04 * Math.sin(t * 3 + i + k);
      c.fillStyle = `rgba(200,230,255,${a})`; c.fillRect(wx + k * 2, top, 1.5, vh);
    }
    c.fillStyle = "rgba(220,240,255,0.06)"; c.beginPath(); c.ellipse(wx + 2, vh * 0.92, 20, 6, 0, 0, TAU); c.fill();
  }
  // shafts of light from openings far above
  for (let i = 0; i < 3; i++) {
    const sx = ((h(i + 60) * 900 - camX * 0.3) % 900 + 900) % 900 - 100;
    const sg = c.createLinearGradient(sx, 0, sx + 80, vh);
    sg.addColorStop(0, `rgba(${p.mist},0.10)`); sg.addColorStop(1, `rgba(${p.mist},0)`);
    c.fillStyle = sg; c.beginPath(); c.moveTo(sx, 0); c.lineTo(sx + 30, 0); c.lineTo(sx + 140, vh); c.lineTo(sx + 70, vh); c.closePath(); c.fill();
  }
  c.restore();
  // mist banks at half the ground's speed, drifting slowly
  for (let i = 0; i < 5; i++) {
    const my = vh * (0.45 + i * 0.12) - camY * 0.05;
    const mx = ((t * (4 + i * 2) + h(i) * 800 - camX * 0.45) % 900 + 900) % 900 - 200;
    // a soft ellipse: a round gradient squashed vertically, so it fades on every side
    c.save(); c.translate(mx, my); c.scale(1, 0.18);
    const mg = c.createRadialGradient(0, 0, 0, 0, 0, 240);
    mg.addColorStop(0, `rgba(${p.mist},0.13)`); mg.addColorStop(1, `rgba(${p.mist},0)`);
    c.fillStyle = mg; c.fillRect(-240, -240, 480, 480);
    c.restore();
  }
  // motes rising out of the depths
  for (let i = 0; i < 30; i++) {
    const u = (t * (0.03 + h(i + 80) * 0.04) + h(i + 81)) % 1;
    const x = ((h(i + 82) * 1000 - camX * 0.6) % 1000 + 1000) % 1000 - 20 + Math.sin(t + i) * 6, y = vh - u * vh * 1.2;
    c.fillStyle = `rgba(${p.motes},${0.6 * Math.sin(u * Math.PI)})`; c.fillRect(x, y, 1.4, 1.4);
  }
}
