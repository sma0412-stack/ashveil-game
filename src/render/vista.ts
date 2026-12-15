/**
 * The title vista: the mountain of Ashveil at night, seen from far off. Layered ranges fade into
 * haze, an aurora moves over the stars, and the mountain itself is lit from inside: amber points
 * where towns are carved into it, a green band where the forest level breaks the surface, blue
 * veins of underground water, and a glow at the summit. Everything is procedural.
 */
const TAU = Math.PI * 2;
function h(n: number) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

/** A ridge line: smooth hills plus jagged detail, as y at each x. */
function ridge(w: number, base: number, amp: number, seed: number, rough: number) {
  const pts: number[] = [];
  for (let x = 0; x <= w; x += 4) {
    let y = base;
    for (let k = 1; k <= 4; k++) y -= Math.sin(x * 0.004 * k * (1 + h(seed + k) * 0.6) + h(seed * 3 + k) * TAU) * amp / k;
    y += (h(seed + x * 0.37) - 0.5) * rough;
    pts.push(y);
  }
  return pts;
}

let cache: { w: number; h: number; far: number[][] } | null = null;

export function drawVista(c: CanvasRenderingContext2D, w: number, hgt: number, t: number) {
  if (!cache || cache.w !== w || cache.h !== hgt) cache = { w, h: hgt, far: [ridge(w, hgt * 0.62, 26, 3, 3), ridge(w, hgt * 0.7, 20, 7, 4), ridge(w, hgt * 0.86, 14, 11, 5)] };
  // sky: deep indigo above, a violet band, a warm ember glow at the horizon behind the mountain
  const sky = c.createLinearGradient(0, 0, 0, hgt);
  sky.addColorStop(0, "#070818"); sky.addColorStop(0.45, "#1a1440"); sky.addColorStop(0.7, "#3a2350"); sky.addColorStop(1, "#5a3040");
  c.fillStyle = sky; c.fillRect(0, 0, w, hgt);
  // stars
  for (let i = 0; i < 140; i++) {
    const x = h(i) * w, y = h(i + 500) * hgt * 0.6, tw = 0.5 + 0.5 * Math.sin(t * (1 + h(i + 900) * 2) + i);
    c.fillStyle = `rgba(235,235,255,${(0.25 + 0.6 * h(i + 77)) * tw})`;
    c.fillRect(x, y, h(i + 33) > 0.92 ? 1.6 : 1, h(i + 33) > 0.92 ? 1.6 : 1);
  }
  // aurora: three ribbons drifting sideways
  c.save(); c.globalCompositeOperation = "lighter";
  for (let r = 0; r < 3; r++) {
    const col = r === 1 ? "150,110,255" : "90,240,190";
    for (let x = 0; x < w; x += 3) {
      const y = hgt * (0.14 + r * 0.06) + Math.sin(x * 0.012 + t * 0.25 + r * 2) * 14 + Math.sin(x * 0.031 - t * 0.4 + r) * 6;
      const len = 34 + 26 * Math.sin(x * 0.02 + t * 0.3 + r * 3);
      const a = 0.05 + 0.04 * Math.sin(x * 0.05 + t + r);
      const g = c.createLinearGradient(0, y, 0, y + len);
      g.addColorStop(0, `rgba(${col},0)`); g.addColorStop(0.3, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g; c.fillRect(x, y, 3, len);
    }
  }
  c.restore();
  // the horizon glow behind the mountain
  const cx = w * 0.5, peakY = hgt * 0.12, baseY = hgt * 0.9;
  const halo = c.createRadialGradient(cx, hgt * 0.55, 10, cx, hgt * 0.55, w * 0.55);
  halo.addColorStop(0, "rgba(255,150,90,0.28)"); halo.addColorStop(1, "rgba(255,150,90,0)");
  c.fillStyle = halo; c.fillRect(0, 0, w, hgt);
  // far ranges, each paler with distance
  const layer = (pts: number[], fill: string) => {
    c.fillStyle = fill; c.beginPath(); c.moveTo(0, hgt);
    pts.forEach((y, i) => c.lineTo(i * 4, y)); c.lineTo(w, hgt); c.closePath(); c.fill();
  };
  layer(cache.far[0], "#3a2c5a");
  // the mountain: broad shoulders rising to one peak
  const mtn: [number, number][] = [];
  for (let i = 0; i <= 60; i++) {
    const u = i / 60, x = w * (0.08 + u * 0.84);
    const d = Math.abs(u - 0.5) * 2;
    let y = peakY + (baseY - peakY) * Math.pow(d, 1.25);
    y += Math.sin(u * 40) * 3 * d + (h(i * 3.3) - 0.5) * 6 * d + (d < 0.08 ? 0 : Math.sin(u * 13) * 8 * d);
    mtn.push([x, y]);
  }
  const mg = c.createLinearGradient(0, peakY, 0, baseY);
  mg.addColorStop(0, "#5a4a7a"); mg.addColorStop(0.35, "#2e2446"); mg.addColorStop(1, "#140f22");
  c.fillStyle = mg; c.beginPath(); c.moveTo(mtn[0][0], hgt);
  for (const [x, y] of mtn) c.lineTo(x, y);
  c.lineTo(mtn[mtn.length - 1][0], hgt); c.closePath(); c.fill();
  // the lit side and ridgelines
  c.save(); c.clip();
  c.fillStyle = "rgba(255,190,150,0.08)";
  c.beginPath(); c.moveTo(cx, peakY); c.lineTo(cx - w * 0.1, baseY); c.lineTo(cx - w * 0.42, baseY); c.closePath(); c.fill();
  c.strokeStyle = "rgba(200,180,255,0.12)"; c.lineWidth = 1;
  for (let k = 0; k < 7; k++) {
    c.beginPath(); c.moveTo(cx + (k - 3) * 4, peakY + 10 + k * 6);
    for (let s = 1; s < 10; s++) c.lineTo(cx + (k - 3) * (12 + s * 9) + Math.sin(s + k) * 6, peakY + 10 + k * 6 + s * 22);
    c.stroke();
  }
  // snow and ash on the upper slopes
  c.fillStyle = "rgba(235,230,255,0.75)";
  c.beginPath(); c.moveTo(cx, peakY);
  for (let s = 0; s <= 12; s++) { const u = s / 12; c.lineTo(cx - 40 + u * 80, peakY + 26 + Math.sin(u * 19) * 6 + (h(s) - 0.5) * 6); }
  c.closePath(); c.fill();
  // the levels inside: a green band where the forest breaks out, blue water veins, amber settlements
  const band = (y: number, rgb: string, a: number) => {
    const g = c.createLinearGradient(0, y - 10, 0, y + 10);
    g.addColorStop(0, `rgba(${rgb},0)`); g.addColorStop(0.5, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.fillRect(0, y - 10, w, 20);
  };
  band(hgt * 0.5, "120,230,150", 0.16 + 0.04 * Math.sin(t * 0.8));
  band(hgt * 0.66, "110,170,255", 0.12 + 0.04 * Math.sin(t * 0.6 + 1));
  for (let v = 0; v < 5; v++) {
    c.strokeStyle = `rgba(130,200,255,${0.25 + 0.15 * Math.sin(t + v)})`; c.lineWidth = 1.2;
    c.beginPath(); let x = cx + (h(v + 40) - 0.5) * w * 0.4, y = hgt * 0.58; c.moveTo(x, y);
    for (let s = 0; s < 8; s++) { x += (h(v * 9 + s) - 0.5) * 22; y += 8; c.lineTo(x, y); }
    c.stroke();
  }
  c.restore();
  // settlements: amber points that flicker, more of them low on the mountain
  c.save(); c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 46; i++) {
    const u = h(i + 200), v = 0.3 + h(i + 300) * 0.65;
    const y = peakY + (baseY - peakY) * v, half = (w * 0.42) * Math.pow(v, 0.8) * 0.85;
    const x = cx + (u - 0.5) * 2 * half;
    const f = 0.6 + 0.4 * Math.sin(t * (2 + h(i) * 3) + i);
    const g = c.createRadialGradient(x, y, 0, x, y, 3.5);
    g.addColorStop(0, `rgba(255,200,120,${0.55 * f})`); g.addColorStop(1, "rgba(255,200,120,0)");
    c.fillStyle = g; c.fillRect(x - 4, y - 4, 8, 8);
    c.fillStyle = `rgba(255,235,180,${0.9 * f})`; c.fillRect(Math.round(x), Math.round(y), 1, 1);
  }
  // the summit's crown of light
  const crown = c.createRadialGradient(cx, peakY, 0, cx, peakY, 60);
  const p = 0.75 + 0.25 * Math.sin(t * 1.1);
  crown.addColorStop(0, `rgba(255,230,170,${0.55 * p})`); crown.addColorStop(0.4, `rgba(255,170,110,${0.2 * p})`); crown.addColorStop(1, "rgba(255,170,110,0)");
  c.fillStyle = crown; c.fillRect(cx - 60, peakY - 60, 120, 120);
  c.fillStyle = `rgba(255,240,200,${0.08 * p})`;
  c.beginPath(); c.moveTo(cx - 3, peakY); c.lineTo(cx + 3, peakY); c.lineTo(cx + 24, 0); c.lineTo(cx - 24, 0); c.closePath(); c.fill();
  c.restore();
  // drifting cloud across the shoulders
  for (let i = 0; i < 9; i++) {
    const x = ((i * 97 + t * (6 + i)) % (w + 160)) - 80, y = hgt * (0.42 + (i % 3) * 0.07);
    const g = c.createRadialGradient(x, y, 0, x, y, 60);
    g.addColorStop(0, "rgba(200,180,230,0.14)"); g.addColorStop(1, "rgba(200,180,230,0)");
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, 70, 14, 0, 0, TAU); c.fill();
  }
  // near ranges, dark against the mountain's foot
  layer(cache.far[1], "#1c1530");
  layer(cache.far[2], "#0d0a18");
  // embers rising from the foreground
  for (let i = 0; i < 24; i++) {
    const u = (t * 0.06 + h(i + 50)) % 1, x = h(i + 60) * w + Math.sin(t + i) * 8, y = hgt - u * hgt * 0.6;
    c.fillStyle = `rgba(255,170,100,${0.7 * Math.sin(u * Math.PI)})`; c.fillRect(x, y, 1.5, 1.5);
  }
}
