import type { MapDef, TileDef } from "../core/types";

/**
 * Procedural tile art for the 2D prototype: enough texture to tell walls, water, buildings and
 * exits apart at a glance. Colours come from the map legend; `look` and `exit` pick the pattern.
 */
const shade = (hex: string, f: number) => {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f))));
  return `rgb(${ch((n >> 16) & 255)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
};

export function drawTile(ctx: CanvasRenderingContext2D, map: MapDef, tx: number, ty: number, sx: number, sy: number, T: number, time: number) {
  const ch = map.tiles[ty][tx];
  const t: TileDef | undefined = map.legend[ch];
  const base = t?.color ?? "#888888";
  const same = (dx: number, dy: number) => map.tiles[ty + dy]?.[tx + dx] === ch;
  ctx.fillStyle = base;
  ctx.fillRect(sx, sy, T, T);
  // deterministic speckle so flat floors aren't perfectly flat
  const h = ((tx * 73856093) ^ (ty * 19349663)) >>> 0;

  if (t?.exit) return drawExit(ctx, map, t, tx, ty, sx, sy, T, time);
  switch (t?.look) {
    case "wall": {
      ctx.fillStyle = shade(base, -0.25);
      for (let r = 0; r < 4; r++) {
        const y = sy + r * (T / 4);
        ctx.fillRect(sx, y, T, 1);
        const off = r % 2 ? T / 2 : 0;
        ctx.fillRect(sx + off, y, 1, T / 4);
      }
      if (!same(0, -1) && !(map.legend[map.tiles[ty - 1]?.[tx] ?? ""]?.solid)) { ctx.fillStyle = shade(base, 0.25); ctx.fillRect(sx, sy, T, 3); }
      if (!same(0, 1) && !(map.legend[map.tiles[ty + 1]?.[tx] ?? ""]?.solid)) { ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(sx, sy + T - 4, T, 4); }
      return;
    }
    case "house": {
      const top = !same(0, -1), bottom = !same(0, 1);
      if (top) {
        ctx.fillStyle = shade(base, -0.35);
        ctx.fillRect(sx, sy, T, T * 0.55);
        ctx.fillStyle = shade(base, -0.5);
        for (let i = 0; i < 3; i++) ctx.fillRect(sx, sy + 4 + i * 6, T, 2);
      }
      if (bottom) {
        ctx.fillStyle = "#e8d68a";
        ctx.fillRect(sx + T * 0.3, sy + T * 0.3, T * 0.4, T * 0.3);
        ctx.fillStyle = shade(base, -0.4);
        ctx.fillRect(sx + T * 0.49, sy + T * 0.3, 2, T * 0.3);
        ctx.fillStyle = "rgba(0,0,0,0.35)";
        ctx.fillRect(sx, sy + T - 3, T, 3);
      }
      if (!same(-1, 0)) { ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(sx, sy, 2, T); }
      if (!same(1, 0)) { ctx.fillStyle = "rgba(0,0,0,0.25)"; ctx.fillRect(sx + T - 2, sy, 2, T); }
      return;
    }
    case "water": {
      ctx.fillStyle = shade(base, 0.25);
      for (let i = 0; i < 3; i++) {
        const phase = Math.sin(time * 1.6 + tx * 0.9 + ty * 1.3 + i * 2.1);
        const y = sy + 6 + i * 10 + phase * 1.5;
        ctx.fillRect(sx + 4 + ((i * 7 + Math.round(phase * 3)) % 10), y, 10, 2);
      }
      if (!same(0, -1)) { ctx.fillStyle = shade(base, 0.45); ctx.fillRect(sx, sy, T, 2); }
      return;
    }
    case "tree": {
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.beginPath(); ctx.ellipse(sx + T / 2, sy + T * 0.85, T * 0.38, T * 0.12, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(base, -0.45);
      ctx.fillRect(sx + T * 0.44, sy + T * 0.55, T * 0.12, T * 0.3);
      ctx.fillStyle = shade(base, -0.1);
      ctx.beginPath(); ctx.arc(sx + T / 2, sy + T * 0.42, T * 0.36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(base, 0.25);
      ctx.beginPath(); ctx.arc(sx + T * 0.4, sy + T * 0.32, T * 0.14, 0, Math.PI * 2); ctx.fill();
      return;
    }
    case "pit": {
      ctx.fillStyle = "rgba(0,0,0,0.5)";
      ctx.fillRect(sx + 2, sy + 2, T - 4, T - 4);
      if (!same(0, -1)) { ctx.fillStyle = shade(base, 0.3); ctx.fillRect(sx, sy, T, 2); }
      return;
    }
    case "stone": {
      ctx.fillStyle = "rgba(0,0,0,0.3)";
      ctx.beginPath(); ctx.ellipse(sx + T / 2, sy + T * 0.82, T * 0.4, T * 0.13, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = shade(base, -0.1);
      ctx.fillRect(sx + T * 0.18, sy + T * 0.15, T * 0.64, T * 0.65);
      ctx.fillStyle = shade(base, 0.3);
      ctx.fillRect(sx + T * 0.18, sy + T * 0.15, T * 0.64, 3);
      return;
    }
    case "vine": {
      ctx.fillStyle = shade(base, 0.3);
      for (let i = 0; i < 4; i++) {
        const x = sx + 3 + i * 8;
        for (let y = 0; y < T; y += 4) ctx.fillRect(x + Math.round(Math.sin((y + i * 5) * 0.4) * 2), sy + y, 2, 3);
      }
      return;
    }
    case "moss": {
      ctx.fillStyle = shade(base, 0.18);
      for (let i = 0; i < 5; i++) ctx.fillRect(sx + ((h >> (i * 3)) % (T - 4)), sy + ((h >> (i * 4 + 1)) % (T - 4)), 3, 3);
      return;
    }
  }
  if (t?.grass) {
    ctx.fillStyle = shade(base, -0.25);
    for (let i = 0; i < 4; i++) {
      const x = sx + 3 + i * 8 + ((h >> i) & 3), y = sy + 8 + ((h >> (i + 4)) & 7);
      ctx.fillRect(x, y, 2, 10); ctx.fillRect(x + 3, y + 3, 2, 7);
    }
    return;
  }
  if (!t?.solid) {
    ctx.fillStyle = "rgba(0,0,0,0.07)";
    if (h & 1) ctx.fillRect(sx + (h % 24) + 2, sy + ((h >> 5) % 24) + 2, 2, 2);
    if (h & 2) ctx.fillRect(sx + ((h >> 9) % 24) + 4, sy + ((h >> 13) % 24) + 4, 2, 2);
  }
}

/** Exits: chevrons pointing off the map for paths, a grate for lifts, a doorway or steps otherwise. */
function drawExit(ctx: CanvasRenderingContext2D, map: MapDef, t: TileDef, tx: number, ty: number, sx: number, sy: number, T: number, time: number) {
  const base = t.color ?? "#888888";
  const W = map.tiles[0].length, H = map.tiles.length;
  // point toward the nearest map edge
  const d = [ty, H - 1 - ty, tx, W - 1 - tx];
  const dir = d.indexOf(Math.min(...d)); // 0 up, 1 down, 2 left, 3 right
  const pulse = 0.55 + 0.25 * Math.sin(time * 3);
  if (t.exit === "lift") {
    ctx.fillStyle = shade(base, -0.35);
    for (let i = 0; i < 4; i++) ctx.fillRect(sx + 2, sy + 4 + i * 7, T - 4, 2);
    ctx.fillStyle = shade(base, -0.5);
    ctx.fillRect(sx + 2, sy + 2, 2, T - 4); ctx.fillRect(sx + T - 4, sy + 2, 2, T - 4);
  } else if (t.exit === "door") {
    ctx.fillStyle = "#5a3a22"; ctx.fillRect(sx + 6, sy + 2, T - 12, T - 2);
    ctx.fillStyle = "#e8c070"; ctx.fillRect(sx + T - 11, sy + T / 2, 2, 2);
    return;
  } else if (t.exit === "stairs" || t.exit === "ladder") {
    ctx.fillStyle = shade(base, -0.3);
    for (let i = 0; i < 5; i++) ctx.fillRect(sx + (t.exit === "ladder" ? 8 : 2), sy + 3 + i * 6, t.exit === "ladder" ? T - 16 : T - 4, 2);
    if (t.exit === "ladder") { ctx.fillRect(sx + 7, sy, 2, T); ctx.fillRect(sx + T - 9, sy, 2, T); }
    return;
  }
  ctx.fillStyle = `rgba(255,255,255,${pulse * 0.6})`;
  ctx.save();
  ctx.translate(sx + T / 2, sy + T / 2);
  ctx.rotate([-Math.PI / 2, Math.PI / 2, Math.PI, 0][dir]);
  for (const off of [-5, 3]) {
    ctx.beginPath(); ctx.moveTo(off, -6); ctx.lineTo(off + 6, 0); ctx.lineTo(off, 6); ctx.lineTo(off + 2, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
