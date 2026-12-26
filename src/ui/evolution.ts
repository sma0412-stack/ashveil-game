import { type Creature, displayName } from "../core/creature";
import type { GameData } from "../core/data";
import { evolve } from "../core/evolution";
import type { EvolutionDef, Id } from "../core/types";
import type { SpriteCache } from "../render/sprites";
import { shade } from "./battleScene";
import { clamp01, cursorArrow, darkPanel, ease, g, H, outlined, PAL, text, typeBadge, typeColor, W, wrap } from "./gfx";
import type { Screen } from "./party";
import { pickHit } from "./pointer";

const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";

/** When each part of the scene begins, in ms: the creature stands there, turns to light, changes back and forth, and bursts. */
const GLOW = 1500, CHANGE = 2500, BURST = 7600, SHOWN = 8700;
const CX = W / 2, GROUND = 214, SIZE = 132;

/**
 * A creature evolves: it turns to light, its old and new shapes take turns faster and faster, and the new one steps out. Until the burst
 * X stops it, unless something made it evolve that can't be stopped (a stone). Nothing about the creature changes before the burst.
 * Afterwards the lines are read one by one; onDone gets the moves it would need to forget another for, or null if it was stopped.
 */
export class EvolutionScreen implements Screen {
  quiet = true;
  private start = performance.now();
  private state: "going" | "done" | "stopped" = "going";
  private endedAt = 0;
  private lines: string[] = [];
  private before: string;
  private from: Id;
  private to: Id;
  private offered: Id[] = [];
  private motes = Array.from({ length: 46 }, (_, i) => ({ a: (i * 2.399) % (Math.PI * 2), r: 90 + ((i * 53) % 130), s: 0.6 + ((i * 29) % 10) / 12, d: ((i * 37) % 100) / 100 }));

  constructor(private data: GameData, private sprites: SpriteCache, private c: Creature, private evo: EvolutionDef, private canStop: boolean,
    private onDone: (offered: Id[] | null) => void) {
    this.before = displayName(data, c);
    this.from = c.speciesId;
    this.to = String(evo.to);
    // both shapes load while the first line is read
    for (const id of [this.from, this.to]) sprites.get(id, "front", c.gender);
  }

  private at() { return performance.now() - this.start; }
  private finish() {
    const learned = evolve(this.data, this.c, this.evo, this.offered);
    this.state = "done"; this.endedAt = performance.now();
    const now = displayName(this.data, this.c), sp = this.data.getSpecies(this.to).name;
    this.lines = [`Congratulations! Your ${this.before} evolved into ${sp}!`, ...learned.map((m) => `${now} learned ${this.data.getMove(m).name}!`)];
  }

  key(k: string) {
    const t = this.at();
    if (this.state === "going") {
      if (isBack(k) && this.canStop && t > 300 && t < BURST) {
        this.state = "stopped"; this.endedAt = performance.now();
        this.lines = [`Huh? ${this.before} stopped evolving!`];
      } else if (isOk(k) && t > CHANGE + 1500 && t < BURST - 500) this.start -= BURST - 500 - t; // seen enough
      return;
    }
    if ((isOk(k) || isBack(k)) && performance.now() - this.endedAt > (this.state === "done" ? 900 : 500)) {
      this.lines.shift();
      if (!this.lines.length) this.onDone(this.state === "done" ? this.offered : null);
    }
  }

  draw() {
    const c = g(), t = this.at(), d = this.data, now = performance.now();
    if (this.state === "going" && t >= BURST) this.finish();
    const done = this.state === "done", since = now - this.endedAt;
    const oldCol = typeColor(d.getSpecies(this.from).types[0] ?? "Normal"), newCol = typeColor(d.getSpecies(this.to).types[0] ?? "Normal");
    const col = done ? newCol : oldCol;
    const glow = this.state === "stopped" ? 0 : done ? 1 - ease.outCubic(clamp01(since / (SHOWN - BURST))) : ease.inOut(clamp01((t - GLOW) / (CHANGE - GLOW)));
    pickHit(0, 0, W, H, 0, () => {}, () => this.key("z"));

    // a dark hall with a pool of light, brighter as the change goes on
    const back = c.createRadialGradient(CX, 130, 20, CX, 140, 330);
    back.addColorStop(0, shade(col, -0.15 - 0.35 * (1 - glow))); back.addColorStop(0.55, shade(col, -0.72)); back.addColorStop(1, "#06080e");
    c.fillStyle = back; c.fillRect(0, 0, W, H);

    // slow rays behind the creature
    const rays = this.state === "stopped" ? 0 : done ? clamp01(1.3 - since / 5000) : glow;
    if (rays > 0.01) {
      c.save(); c.translate(CX, 142); c.rotate(now / 6500); c.globalCompositeOperation = "lighter";
      for (let i = 0; i < 12; i++) {
        c.rotate(Math.PI / 6);
        const ray = c.createLinearGradient(0, 0, 0, -260);
        ray.addColorStop(0, `rgba(255,255,255,${0.17 * rays})`); ray.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = ray; c.beginPath(); c.moveTo(-3, 0); c.lineTo(-26 - 8 * Math.sin(now / 700 + i), -260); c.lineTo(26 + 8 * Math.cos(now / 800 + i), -260); c.lineTo(3, 0); c.closePath(); c.fill();
      }
      c.restore();
    }
    c.fillStyle = "rgba(255,255,255,0.10)"; c.beginPath(); c.ellipse(CX, GROUND, 92 + 10 * glow, 15, 0, 0, Math.PI * 2); c.fill();

    // light gathers from all around, and is thrown out again at the burst
    c.save(); c.globalCompositeOperation = "lighter";
    for (const m of this.motes) {
      let r: number, a: number, alpha: number;
      if (done) { const q = clamp01(since / (900 + 900 * m.d)); r = 20 + m.r * 1.5 * ease.outCubic(q); a = m.a + q * 0.6; alpha = 1 - q; }
      else { const q = ((now / 1700) * m.s + m.d) % 1; r = m.r * (1 - q) + 12; a = m.a + q * 2.2; alpha = glow * Math.sin(q * Math.PI); }
      if (alpha <= 0.02) continue;
      const x = CX + Math.cos(a) * r, y = 146 + Math.sin(a) * r * 0.72;
      c.fillStyle = `rgba(255,255,255,${0.8 * alpha})`; c.beginPath(); c.arc(x, y, 1 + 1.4 * m.s, 0, Math.PI * 2); c.fill();
    }
    c.restore();

    // the creature
    const look = { gender: this.c.gender, tint: "#ffffff" };
    if (this.state === "stopped") this.sprites.drawStanding(c, this.from, "front", CX, GROUND, SIZE, { ...look, tintAmount: 1 - clamp01(since / 450) });
    else if (done) {
      const hop = since > 1000 && since < 1450 ? Math.sin(((since - 1000) / 450) * Math.PI) * 14 : 0;
      this.sprites.drawStanding(c, this.to, "front", CX, GROUND - hop, SIZE, { ...look, tintAmount: glow, scale: ease.outBack(clamp01(0.55 + since / 900)) });
    } else if (t < CHANGE) this.sprites.drawStanding(c, this.from, "front", CX, GROUND, SIZE, { ...look, tintAmount: glow });
    else {
      // the two shapes trade places in ever shorter turns; each swells as it takes over
      const q = (t - CHANGE) / (BURST - CHANGE), turns = 1.5 + 11 * q * q, phase = turns * Math.PI * (0.35 + 0.65 * q) * 2;
      const wave = Math.cos(phase), newer = wave < 0, size = 0.45 + 0.55 * Math.abs(wave) ** 0.6;
      this.sprites.drawStanding(c, newer ? this.to : this.from, "front", CX, GROUND, SIZE, { ...look, tintAmount: 1, scale: size, glow: "#ffffff" });
    }

    // one flash and a ring as it bursts
    if (done && since < 900) {
      const q = since / 900;
      c.strokeStyle = `rgba(255,255,255,${0.8 * (1 - q)})`; c.lineWidth = 10 * (1 - q) + 1; c.beginPath(); c.arc(CX, 146, 20 + 260 * ease.outCubic(q), 0, Math.PI * 2); c.stroke();
      c.fillStyle = `rgba(255,255,255,${Math.max(0, 0.95 - q * 1.7)})`; c.fillRect(0, 0, W, H);
    }
    if (done && since > 900) {
      const sp = d.getSpecies(this.to), alpha = clamp01((since - 900) / 400);
      c.save(); c.globalAlpha = alpha; outlined(sp.name, CX, 30, "#fff", 18, "center");
      const w = sp.types.length * 54 - 4; sp.types.forEach((ty, i) => typeBadge(ty, CX - w / 2 + i * 54, 38, 50)); c.restore();
    }

    darkPanel(6, 246, W - 12, 68);
    const line = this.state === "going" ? (t < GLOW ? "What?" : `What? ${this.before} is evolving!`) : this.lines[0] ?? "";
    wrap(line, W - 60, 14).slice(0, 2).forEach((l, i) => text(l, 24, 272 + i * 20, PAL.text, 14));
    if (this.state !== "going" && since > (done ? 900 : 500)) cursorArrow(W - 30, 300, PAL.accent);
    else if (this.state === "going" && this.canStop && t > GLOW) text("X: stop", W - 24, 304, PAL.textDim, 10, "right");
  }
}
