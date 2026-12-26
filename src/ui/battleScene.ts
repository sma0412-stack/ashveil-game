import { hit, pickWith, type Pick } from "./pointer";
import type { GameData } from "../core/data";
import { expForLevel, type Creature } from "../core/creature";
import type { Id, TrainerDef } from "../core/types";
import type { Battle, BattleCreature } from "../battle/battle";
import type { SpriteCache, Box } from "../render/sprites";
import {
  g, W, H, PAL, text, outlined, fillRound, roundRect, vgrad, hpBar, expBar, statusBadge, genderMark, typeColor, ease, clamp01, darkPanel, wrap, ppText, textWidth, SHADOW_GLOW, auraGlow,
} from "./gfx";

/**
 * The battle screen: backdrop, platforms, sprites, HP boxes and animations.
 *
 * The engine runs a whole turn at once and writes a log. Through Battle.observer the scene records,
 * for every log line, a snapshot of the field at the moment the line was written. While a line is on
 * screen the field shows that snapshot, with HP already moving toward the next line's snapshot: so a
 * hit drains the bar during "X used Y!", and a creature faints on its own "fainted!" line, as in the
 * games. Animations are picked from the line (move type and category, stat changes, statuses).
 */

export interface SlotView {
  /** full: its name as the battle's lines have it ("Foe X"). owner: whose it is, where a side has two trainers; ally: a partner's. */
  uid: string; name: string; full: string; owner?: string; ally: boolean; formId: string; gender?: string; level: number; hp: number; maxHp: number;
  status: string | null; fainted: boolean; shields: number; shieldMax: number; expFrac: number; boss: boolean;
  /** A Shadow creature, and whether it is in Hyper Mode. */
  shadow?: boolean; hyper?: boolean; aura?: boolean;
}
/** balls: how each creature is doing, by side and trainer. */
export interface Snap { slots: (SlotView | null)[][]; weather: string | null; terrain: string | null; balls: ("ok" | "st" | "fnt")[][][] }
export interface Line {
  text: string; snap: Snap;
  /** A level-up move offer: the UI asks which move to forget when this line is dismissed. */
  offer?: { creature: Creature; move: Id };
  move?: { uid: string; side: number; type: string; category: string; power: number; selfTarget: boolean; contact: boolean };
  /** The creature this line announces as it comes in. */
  enters?: string;
  /** An orb flies on this line: at whom, how many times it shakes, and whether it stays shut. */
  ball?: { uid: string; itemId: Id; shakes: number; caught: boolean };
}

type AnimKind = "move" | "sendOut" | "faint" | "stat" | "status" | "heal" | "flash" | "shake" | "throw";
interface Anim {
  kind: AnimKind; t0: number; dur: number; side: number; slot: number;
  // move
  toSide?: number; toSlot?: number; type?: string; category?: string; power?: number; contact?: boolean;
  up?: boolean; color?: string; amount?: number;
  // throw
  ball?: NonNullable<Line["ball"]>;
}
/** An orb's way: it flies (until 0.5 s), draws the creature in (0.8), drops (1.05), shakes (0.55 s each time), and opens or stays shut. */
const THROW = { fly: 0.5, draw: 0.8, drop: 1.05, shake: 0.55, end: 0.4 };

/** Its name without "Foe" or "Ally". */
export const plainName = (c: BattleCreature) => (c.mine ? c.name : c.name.slice(c.name.indexOf(" ") + 1));
export const trainerLabel = (t: TrainerDef) => `${t.class ? t.class + " " : ""}${t.name}`;

export function takeSnap(b: Battle): Snap {
  return {
    slots: b.sides.map((s) => s.active.map((c) => {
      if (!c) return null;
      const lv = c.ref.level, base = expForLevel(lv), next = expForLevel(lv + 1);
      return {
        uid: c.ref.uid, name: plainName(c), full: c.name, ally: c.side === 0 && !c.mine, formId: c.formId,
        owner: s.teams.length > 1 ? s.teams[c.team].trainer?.name : undefined, gender: c.ref.gender, level: lv, hp: c.hp, maxHp: c.maxHp,
        status: c.status, fainted: c.fainted, shields: c.shields, shieldMax: c.shieldMax,
        expFrac: next > base ? (c.ref.exp - base) / (next - base) : 0, boss: !!c.boss,
        shadow: c.ref.shadow, hyper: !!b.hyperOf(c), aura: !!c.item && b.data.items.get(c.item)?.aura,
      };
    })),
    weather: b.weather?.id ?? null,
    terrain: b.terrain?.id ?? null,
    balls: b.sides.map((s) => s.teams.map((_, t) => s.party.filter((c) => c.team === t && !c.helper).map((c) => (!c.able ? "fnt" : c.status ? "st" : "ok")))),
  };
}

/** Where each creature stands: centre x, the ground line its feet rest on, and its sprite size. */
function placement(side: number, slot: number, count: number) {
  if (side === 1) {
    const xs = count > 1 ? [318, 410] : [356];
    return { cx: xs[slot] ?? 356, ground: 140, size: count > 1 ? 74 : 86, platform: { x: count > 1 ? 364 : 356, y: 138, rx: count > 1 ? 104 : 82, ry: 17 } };
  }
  const xs = count > 1 ? [92, 196] : [128];
  return { cx: xs[slot] ?? 128, ground: 256, size: count > 1 ? 100 : 118, platform: { x: count > 1 ? 144 : 128, y: 240, rx: count > 1 ? 132 : 104, ry: 21 } };
}

const STATUS_COLOR: Record<string, string> = { psn: "#b04ac8", tox: "#7a2aa8", brn: "#ff7a2a", par: "#ffe040", slp: "#b8c0d8", frz: "#8ee8ff", ptr: "#9a9a9a" };

export class BattleScene {
  /** Lines written by the engine and not yet shown. main.ts moves them into its message queue. */
  incoming: Line[] = [];
  private shown: Snap;
  /** Creatures already announced; the engine places everyone first and announces them one line at a time. */
  private revealed = new Set<string>();
  private hp = new Map<string, number>();
  private anims: Anim[] = [];
  private textStart = 0;
  private lineText = "";
  private lastNow = performance.now() / 1000;
  private hpTarget = new Map<string, number>();
  private born = performance.now() / 1000;
  /** Creatures caught and not yet off the field, with the orb they are in. */
  private inBall = new Map<string, Id>();

  private hpDelayUntil = 0;
  /** True until the first line that isn't a creature being announced. */
  private opening = true;
  /** Whose entry has been announced: tells two of the same name apart. */
  private announced = new Set<string>();
  /** Where each creature and each side's ground is drawn just now: they move over when somebody joins them. */
  private spots = new Map<string, number[]>();
  private dt = 0;
  constructor(private data: GameData, private sprites: SpriteCache, private b: Battle, private backdrop: string,
    private opts: { wild: boolean; boss?: boolean } = { wild: true }) {
    b.observer = (raw) => {
      const comes = this.entrant(raw), line = comes ? this.entryText(comes) : /^--- Turn \d+ ---$/.test(raw) ? null : raw; // turn markers are for logs, not the player
      if (comes) this.announced.add(comes.ref.uid);
      if (line === null) return;
      const u = b.usingMove;
      const target = u?.move.target ?? "normal";
      // the opening is announced foe first ("A wild X appeared!"), then whoever stands beside the player, then "Go! Y!", as in the games;
      // the engine goes by speed, so an entry moves ahead of those that come after it here
      if (this.opening && !comes) this.opening = false;
      const rank = (uid?: string) => { const c = b.sides.flatMap((s) => s.party).find((x) => x.ref.uid === uid); return !c || c.side === 1 ? 0 : c.mine ? 2 : 1; };
      const at = this.opening ? this.incoming.findIndex((l) => l.enters && rank(l.enters) > rank(comes!.ref.uid)) : -1;
      this.incoming.splice(at >= 0 ? at : this.incoming.length, 0, {
        text: line, snap: takeSnap(b), enters: comes?.ref.uid,
        offer: / wants to learn .+, but it already knows four moves\.$/.test(line) ? this.offerNow(b) : undefined,
        move: u ? {
          uid: u.user.ref.uid, side: u.user.side, type: u.type, category: u.move.category, power: u.move.power,
          selfTarget: ["self", "ally", "selfOrAlly", "allies", "allySide", "field", "all"].includes(target),
          contact: u.move.flags.includes("contact"),
        } : undefined,
        // a critical capture is announced on a line of its own before the orb flies
        ball: b.thrown && (b.thrown.critical ? /critical capture/ : /^You threw /).test(line)
          ? { uid: b.thrown.at.ref.uid, itemId: b.thrown.itemId, shakes: b.thrown.critical ? 1 : Math.min(3, b.thrown.shakes), caught: b.thrown.shakes === 4 } : undefined,
      });
    };
    this.shown = takeSnap(b);
  }

  /** The move offer a line announces. One for a creature using borrowed moves (Transform, Mimic) waits until after the battle,
   *  when it has its own back: replacing one now would be undone with the copy. */
  private offerNow(b: Battle) {
    const o = b.moveOffers[b.moveOffers.length - 1], c = o && b.sides[0].party.find((x) => x.ref === o.creature);
    return c && (c.savedMoves || c.mimicked.length) ? undefined : o;
  }
  /** The creature a line of the engine's announces, if it is one of those. */
  private entrant(t: string): BattleCreature | undefined {
    const name = /^(.+) (?:entered the battle|was sent out)[.!]$/.exec(t)?.[1];
    const known = name ? this.b.sides.flatMap((s) => s.active).filter((c): c is BattleCreature => !!c && c.name === name) : [];
    return known.find((c) => !this.announced.has(c.ref.uid)) ?? known[0];
  }
  /** What the games say as it comes in. */
  private entryText(c: BattleCreature): string | null {
    if (c.mine) return `Go! ${plainName(c)}!`;
    const by = this.b.sides[c.side].teams[c.team].trainer;
    if (c.side === 1 && this.opts.wild) return this.opts.boss ? null : `A wild ${plainName(c)} appeared!`; // a boss's own entry text has announced it
    return `${by ? trainerLabel(by) : "The foe"} sent out ${plainName(c)}!`;
  }

  get now() { return performance.now() / 1000; }

  /** Puts a log line on screen (or, with null, the live field between turns) and starts its animations. */
  show(line: Line | null, ahead: Snap[]) {
    const now = this.now;
    const prev = this.shown;
    const ident = line ? line.snap : takeSnap(this.b);
    const live = takeSnap(this.b);
    // HP heads for the next line's state; a move's line looks further ahead to where its hit lands,
    // because the engine prints "It's super effective!" and critical-hit lines before the damage
    let hpFrom = line ? ahead[0] ?? live : ident;
    if (line?.move) {
      const changed = (sn: Snap) => sn.slots.some((row, side) => row.some((v, slot) => { const o = ident.slots[side]?.[slot]; return !!v && !!o && o.uid === v.uid && o.hp !== v.hp; }));
      hpFrom = [...ahead, live].find(changed) ?? hpFrom;
    }
    // identities come from this line; HP from the next one if the same creature is still there
    this.shown = ident;
    ident.slots.forEach((row, side) => row.forEach((v, slot) => {
      if (!v) return;
      const n = hpFrom.slots[side]?.[slot];
      this.hpTarget.set(v.uid, n && n.uid === v.uid ? n.hp : v.hp);
      const p = prev.slots[side]?.[slot];
      if (!this.hp.has(v.uid) || !p || p.uid !== v.uid) this.hp.set(v.uid, v.hp);
      if (p && p.uid === v.uid && !p.fainted && v.fainted) this.anims.push({ kind: "faint", t0: now, dur: 0.55, side, slot });
    }));
    // an entry line reveals the creature it is about; any other line reveals whoever is already out
    ident.slots.forEach((row, side) => row.forEach((v, slot) => {
      if (!v || v.fainted || this.revealed.has(v.uid)) return;
      if (line?.enters && v.uid !== line.enters) return;
      this.revealed.add(v.uid);
      if (line) this.anims.push({ kind: "sendOut", t0: now, dur: 0.45, side, slot });
    }));
    this.lineText = line?.text ?? "";
    this.textStart = now;
    if (!line) return;

    const find = (uid: string) => {
      for (const [side, row] of ident.slots.entries()) for (const [slot, v] of row.entries()) if (v?.uid === uid) return { side, slot };
      return null;
    };
    const byName = (t: string) => {
      let best: { side: number; slot: number; len: number } | null = null;
      ident.slots.forEach((row, side) => row.forEach((v, slot) => {
        if (!v) return;
        if (t.startsWith(v.full) && (!best || v.full.length > best.len)) best = { side, slot, len: v.full.length };
      }));
      return best as { side: number; slot: number } | null;
    };

    if (line.ball) {
      const at = find(line.ball.uid);
      if (at) this.anims.push({ kind: "throw", t0: now, dur: THROW.drop + line.ball.shakes * THROW.shake + THROW.end, ...at, ball: line.ball });
      if (line.ball.caught) this.inBall.set(line.ball.uid, line.ball.itemId);
      return;
    }
    if (line.move) {
      const from = find(line.move.uid);
      if (from) {
        // the target is whoever loses HP on this line; otherwise the first foe opposite
        let to: { side: number; slot: number } | null = null;
        ident.slots.forEach((row, side) => row.forEach((v, slot) => {
          const n = hpFrom.slots[side]?.[slot];
          if (!to && v && n && n.uid === v.uid && n.hp < v.hp && !(side === from.side && slot === from.slot)) to = { side, slot };
        }));
        if (!to && !line.move.selfTarget) {
          const os = 1 - from.side, idx = ident.slots[os].findIndex((v) => v && !v.fainted);
          if (idx >= 0) to = { side: os, slot: idx };
        }
        const t = to ?? from;
        const dur = line.move.category === "status" ? 0.7 : line.move.category === "physical" ? 0.6 : 0.75;
        this.hpDelayUntil = now + dur * (line.move.category === "physical" ? 0.35 : 0.55);
        this.anims.push({ kind: "move", t0: now, dur,
          side: from.side, slot: from.slot, toSide: t.side, toSlot: t.slot, type: line.move.type, category: line.move.category, power: line.move.power, contact: line.move.contact });
        if ((line.move.type === "Ground" || line.move.type === "Rock" || line.move.power >= 110) && line.move.category !== "status")
          this.anims.push({ kind: "shake", t0: now + 0.3, dur: 0.35, side: 0, slot: 0, amount: line.move.power >= 110 ? 4 : 3 });
      }
      return;
    }
    const who = byName(line.text);
    if (/ (rose|fell)( sharply| harshly| drastically)?!$/.test(line.text) && who) this.anims.push({ kind: "stat", t0: now, dur: 0.7, ...who, up: / rose/.test(line.text) });
    else if (/critical hit/.test(line.text)) this.anims.push({ kind: "flash", t0: now, dur: 0.18, side: 0, slot: 0 });
    else if (who && /was (badly )?poisoned|was burned|is paralyzed|was paralyzed|fell asleep|was frozen|is hurt by (poison|its burn)/.test(line.text)) {
      const st = /burn/.test(line.text) ? "brn" : /paraly/.test(line.text) ? "par" : /asleep/.test(line.text) ? "slp" : /frozen/.test(line.text) ? "frz" : /petrified/.test(line.text) ? "ptr" : /badly/.test(line.text) ? "tox" : "psn";
      this.anims.push({ kind: "status", t0: now, dur: 0.6, ...who, color: STATUS_COLOR[st] });
    } else if (who && /restored|regained|healed|recovered|absorbed/.test(line.text)) this.anims.push({ kind: "heal", t0: now, dur: 0.7, ...who });
  }

  /** Text still typing, an animation or HP bar still moving: the next line waits. */
  busy(): boolean {
    const now = this.now;
    if (this.typed() < this.lineText.length) return true;
    if (this.anims.some((a) => a.kind !== "shake" && now < a.t0 + a.dur)) return true;
    for (const [uid, t] of this.hpTarget) if (Math.abs((this.hp.get(uid) ?? t) - t) > 0.01) return true;
    return false;
  }
  /** First press while text is typing shows the whole line. */
  finishText() { this.textStart = -1e9; }
  typed() { return Math.floor((this.now - this.textStart) * 75); }
  get text() { return this.lineText.slice(0, Math.max(0, this.typed())); }

  // ------------------------------------------------------------------ drawing
  draw() {
    const now = this.now, dt = (this.dt = Math.min(0.1, now - this.lastNow));
    this.lastNow = now;
    this.anims = this.anims.filter((a) => now < a.t0 + a.dur + 0.05);
    // HP drains at a steady speed, a full bar in about 0.8 seconds
    for (const row of this.shown.slots) for (const v of row) {
      if (!v || now < this.hpDelayUntil) continue;
      const cur = this.hp.get(v.uid) ?? v.hp, t = this.hpTarget.get(v.uid) ?? v.hp;
      const step = Math.max(1, v.maxHp) * dt / 0.8;
      this.hp.set(v.uid, Math.abs(t - cur) <= step ? t : cur + Math.sign(t - cur) * step);
    }

    const c = g();
    c.save();
    const shake = this.anims.find((a) => a.kind === "shake" && now >= a.t0 && now < a.t0 + a.dur);
    if (shake) { const k = 1 - (now - shake.t0) / shake.dur; c.translate(Math.sin(now * 70) * (shake.amount ?? 3) * k, Math.cos(now * 55) * 1.5 * k); }
    this.drawBackdrop(now);
    const counts = this.shown.slots.map((r) => r.length);
    // platforms
    for (const side of [1, 0]) {
      const p = placement(side, 0, counts[side]).platform, [x, rx] = this.glide(`ground${side}`, [p.x, p.rx]);
      drawPlatform(x, p.y, rx, p.ry, this.backdrop, this.shown.terrain);
    }
    // creatures, far side first
    const boxes: (Box | null)[][] = [[], []];
    for (const side of [1, 0]) this.shown.slots[side].forEach((v, slot) => { boxes[side][slot] = v && this.revealed.has(v.uid) ? this.drawCreature(v, side, slot, counts, now) : null; });
    this.drawWeather(now);
    for (const a of this.anims) if (a.kind === "move" && now >= a.t0) this.drawMoveFx(a, now, counts);
    for (const a of this.anims) if ((a.kind === "stat" || a.kind === "heal") && now >= a.t0) this.drawAuraFx(a, now, counts);
    for (const a of this.anims) if (a.kind === "throw") this.drawThrow(a, now, counts);
    c.restore();
    this.drawHud();
    const flash = this.anims.find((a) => a.kind === "flash" && now >= a.t0);
    if (flash) { c.fillStyle = `rgba(255,255,255,${0.7 * (1 - (now - flash.t0) / flash.dur)})`; c.fillRect(0, 0, W, H); }
    // fade in from black when the battle opens
    const age = now - this.born;
    if (age < 0.35) { c.fillStyle = `rgba(0,0,0,${1 - age / 0.35})`; c.fillRect(0, 0, W, H); }
  }

  private drawBackdrop(now: number) {
    const c = g();
    const env = BACKDROPS[this.backdrop] ?? BACKDROPS.field;
    c.fillStyle = vgrad(0, 170, [[0, env.sky[0]], [1, env.sky[1]]]); c.fillRect(0, 0, W, 170);
    // two layers of soft hills / rock shapes for depth
    for (const [layer, col] of env.hills.entries()) {
      c.fillStyle = col;
      c.beginPath(); c.moveTo(0, 170);
      for (let x = 0; x <= W; x += 8) {
        const y = 118 + layer * 18 - Math.sin(x * (0.012 + layer * 0.007) + layer * 2) * (14 - layer * 4) - Math.sin(x * 0.041 + layer) * 4;
        c.lineTo(x, y);
      }
      c.lineTo(W, 170); c.closePath(); c.fill();
    }
    c.fillStyle = vgrad(150, H, [[0, env.ground[0]], [1, env.ground[1]]]); c.fillRect(0, 150, W, H - 150);
    // light horizon haze and slow drifting motes (dust, spores, embers depending on the place)
    c.fillStyle = vgrad(140, 162, [[0, "rgba(255,255,255,0)"], [0.5, env.haze], [1, "rgba(255,255,255,0)"]]); c.fillRect(0, 140, W, 22);
    for (let i = 0; i < 14; i++) {
      const x = (hash(i) * W + now * (6 + hash(i + 9) * 8)) % W, y = 40 + hash(i + 3) * 200 + Math.sin(now + i) * 6;
      c.fillStyle = env.mote; c.globalAlpha = 0.25 + 0.25 * Math.sin(now * 2 + i);
      c.beginPath(); c.arc(x, y, 1 + hash(i + 5) * 1.5, 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 1;
    if (this.shown.terrain) {
      const col = TERRAIN_TINT[this.shown.terrain] ?? "rgba(160,120,255,0.12)";
      c.fillStyle = col; c.fillRect(0, 150, W, H - 150);
    }
  }

  /** Moves what is drawn at `was` toward `to`, a little more with every frame. */
  private glide(key: string, to: number[]): number[] {
    const was = this.spots.get(key), k = 1 - Math.exp(-this.dt * 7), at = was ? was.map((v, i) => v + (to[i] - v) * k) : to;
    this.spots.set(key, at);
    return at;
  }
  private drawCreature(v: SlotView, side: number, slot: number, counts: number[], now: number): Box {
    const p = placement(side, slot, counts[side]);
    [p.cx, p.size] = this.glide(v.uid, [p.cx, p.size]);
    let dx = 0, dy = 0, alpha = 1, scale = 1, tint: string | undefined, tintAmount = 0, clipY: number | undefined;
    const thrown = this.anims.find((a) => a.kind === "throw" && a.side === side && a.slot === slot);
    if (thrown) { // drawn into the orb, and out again if that opens
      const t = now - thrown.t0, open = thrown.dur - THROW.end;
      const k = t < THROW.fly ? 0 : t < THROW.draw ? (t - THROW.fly) / (THROW.draw - THROW.fly) : t < open || thrown.ball!.caught ? 1 : 1 - ease.outBack(clamp01((t - open) / THROW.end));
      if (k >= 1) return { x: p.cx, y: p.ground, w: 0, h: 0 };
      scale = 1 - k; tint = "#ffffff"; tintAmount = Math.min(1, Math.max(0, k * 1.5));
    } else if (this.inBall.has(v.uid)) { orb(p.cx, p.ground - ORB, ORB, 0, this.inBall.get(v.uid)!, 0.75); return { x: p.cx, y: p.ground, w: 0, h: 0 }; }
    for (const a of this.anims) {
      if (now < a.t0) { if (a.kind === "sendOut" && a.side === side && a.slot === slot) return { x: p.cx, y: p.ground, w: 0, h: 0 }; continue; }
      const u = clamp01((now - a.t0) / a.dur);
      if (a.kind === "sendOut" && a.side === side && a.slot === slot) {
        scale = ease.outBack(u); alpha = Math.min(1, u * 2); tint = "#ffffff"; tintAmount = 1 - u;
        if (u < 1) { // white burst behind the creature as it appears
          const c = g(); c.globalAlpha = 1 - u; c.fillStyle = "#fff";
          c.beginPath(); c.arc(p.cx, p.ground - p.size * 0.4, p.size * 0.6 * u, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
        }
      }
      if (a.kind === "faint" && a.side === side && a.slot === slot) { dy = ease.inOut(u) * p.size; alpha = 1 - u * 0.6; clipY = p.ground + 2; }
      if (a.kind === "move" && a.side === side && a.slot === slot && a.category === "physical" && u < 0.45) {
        const to = placement(a.toSide!, a.toSlot!, counts[a.toSide!]), k = Math.sin((u / 0.45) * Math.PI);
        dx = (to.cx - p.cx) * 0.18 * k; dy = (to.ground - p.ground) * 0.12 * k;
      }
      if (a.kind === "move" && a.toSide === side && a.toSlot === slot && a.category !== "status" && !(a.side === side && a.slot === slot)) {
        const hitAt = a.category === "physical" ? 0.35 : 0.55;
        if (u > hitAt && u < hitAt + 0.35) {
          const k = (u - hitAt) / 0.35;
          dx += Math.sin(k * Math.PI * 6) * 4 * (1 - k);
          if (Math.floor(k * 8) % 2 === 0) alpha = Math.min(alpha, 0.35); // blink as the hit lands
          tint = typeColor(a.type ?? "Normal"); tintAmount = 0.45 * (1 - k);
        }
      }
      if (a.kind === "status" && a.side === side && a.slot === slot) { tint = a.color; tintAmount = 0.55 * Math.sin(u * Math.PI); }
      if (a.kind === "stat" && a.side === side && a.slot === slot) { tint = a.up ? "#ff5a3a" : "#3a7aff"; tintAmount = 0.4 * Math.sin(u * Math.PI); }
      if (a.kind === "heal" && a.side === side && a.slot === slot) { tint = "#7aff9a"; tintAmount = 0.35 * Math.sin(u * Math.PI); }
    }
    if (v.fainted && !this.anims.some((a) => a.kind === "faint" && a.side === side && a.slot === slot)) return { x: p.cx, y: p.ground, w: 0, h: 0 };
    // idle breathing, staggered per creature
    const breathe = 1 + Math.sin(now * 2.2 + side * 1.7 + slot) * 0.012;
    const c = g();
    // shadow
    c.fillStyle = "rgba(0,0,0,0.22)";
    c.beginPath(); c.ellipse(p.cx + dx, p.ground - 2, p.size * 0.34 * scale, 6 * scale, 0, 0, Math.PI * 2); c.fill();
    if (v.status && !v.fainted) { tint ??= STATUS_COLOR[v.status]; tintAmount = Math.max(tintAmount, v.status === "frz" ? 0.35 : 0.0); }
    return this.sprites.drawStanding(c, v.formId, side === 1 ? "front" : "back", p.cx + dx, p.ground + dy, p.size,
      { gender: v.gender, alpha, scale: scale * breathe, tint, tintAmount, clipY, glow: v.shadow ? SHADOW_GLOW : v.aura ? auraGlow() : undefined });
  }

  private center(side: number, slot: number, counts: number[]) {
    const p = placement(side, slot, counts[side]);
    return { x: p.cx, y: p.ground - p.size * 0.42, size: p.size };
  }

  /** Move effects, chosen by the move's type and category. */
  private drawMoveFx(a: Anim, now: number, counts: number[]) {
    const c = g();
    const u = clamp01((now - a.t0) / a.dur);
    const from = this.center(a.side, a.slot, counts), to = this.center(a.toSide!, a.toSlot!, counts);
    const col = typeColor(a.type ?? "Normal");
    const type = a.type ?? "Normal";
    const self = a.side === a.toSide && a.slot === a.toSlot;
    c.save();
    if (a.category === "status") {
      if (self) { // rising aura around the user
        for (let i = 0; i < 12; i++) {
          const k = (u * 1.4 + hash(i)) % 1, ang = hash(i + 7) * Math.PI * 2;
          const x = from.x + Math.cos(ang) * from.size * 0.38, y = from.y + from.size * 0.35 - k * from.size * 0.9;
          c.globalAlpha = Math.sin(k * Math.PI) * (1 - u * 0.5);
          particle(type, x, y, 3 + hash(i + 2) * 3, now + i, col);
        }
        c.globalAlpha = 0.25 * Math.sin(u * Math.PI); c.fillStyle = col;
        c.beginPath(); c.ellipse(from.x, from.y, from.size * 0.5, from.size * 0.55, 0, 0, Math.PI * 2); c.fill();
      } else { // waves travelling to the target, then rings closing in on it
        for (let i = 0; i < 4; i++) {
          const k = clamp01(u * 1.6 - i * 0.15);
          if (k <= 0 || k >= 1) continue;
          const x = from.x + (to.x - from.x) * k, y = from.y + (to.y - from.y) * k;
          c.globalAlpha = 0.8 * (1 - k * 0.5); c.strokeStyle = col; c.lineWidth = 2;
          c.beginPath(); c.arc(x, y, 6 + k * 10, 0, Math.PI * 2); c.stroke();
        }
        if (u > 0.55) {
          const k = (u - 0.55) / 0.45;
          c.globalAlpha = 1 - k; c.strokeStyle = col; c.lineWidth = 3;
          c.beginPath(); c.arc(to.x, to.y, to.size * 0.55 * (1 - k) + 4, 0, Math.PI * 2); c.stroke();
        }
      }
      c.restore();
      return;
    }
    const hitAt = a.category === "physical" ? 0.35 : 0.55;
    if (a.category !== "physical") {
      // travel phase
      const k = clamp01(u / hitAt);
      if (u < hitAt + 0.05) {
        if (type === "Electric") bolt(from.x, from.y, to.x, to.y, now, col);
        else if (type === "Psychic" || type === "Dragon" || type === "Fairy") {
          for (let i = 0; i < 5; i++) {
            const q = clamp01(k - i * 0.12);
            if (q <= 0) continue;
            const x = from.x + (to.x - from.x) * q, y = from.y + (to.y - from.y) * q;
            c.globalAlpha = 0.9 - i * 0.15; c.strokeStyle = col; c.lineWidth = 2.5;
            if (type === "Dragon") { c.beginPath(); c.arc(x + Math.cos(now * 14 + i) * 6, y + Math.sin(now * 14 + i) * 6, 5, 0, Math.PI * 2); c.stroke(); }
            else if (type === "Fairy") particle(type, x + Math.sin(i * 2) * 5, y, 5, now + i, col);
            else { c.beginPath(); c.ellipse(x, y, 6 + i * 2, 9 + i * 3, Math.atan2(to.y - from.y, to.x - from.x), 0, Math.PI * 2); c.stroke(); }
          }
        } else if (type === "Ground" || type === "Rock") {
          // rocks fall onto the target
          for (let i = 0; i < 6; i++) {
            const q = clamp01(k * 1.3 - hash(i) * 0.3);
            const x = to.x + (hash(i + 4) - 0.5) * to.size * 0.8, y = to.y - to.size * 0.9 + q * to.size * 0.9;
            c.globalAlpha = q > 0 ? 1 : 0; particle(type, x, y, 4 + hash(i + 1) * 4, now + i, col);
          }
        } else {
          // a stream of type particles along a slight arc
          for (let i = 0; i < 14; i++) {
            const q = clamp01(k - i * 0.05);
            if (q <= 0) continue;
            const x = from.x + (to.x - from.x) * q, y = from.y + (to.y - from.y) * q - Math.sin(q * Math.PI) * 18 + Math.sin(now * 20 + i) * 4;
            c.globalAlpha = 1 - i * 0.06; particle(type, x, y, 9 - i * 0.5, now + i, col);
          }
        }
      }
    }
    // impact
    if (u >= hitAt) {
      const k = clamp01((u - hitAt) / (1 - hitAt));
      c.globalAlpha = 1 - k;
      // starburst
      c.strokeStyle = "#fff"; c.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2 + hash(i) * 0.3, r0 = 6 + k * 10, r1 = r0 + 8 + (a.power ?? 40) / 12;
        c.beginPath(); c.moveTo(to.x + Math.cos(ang) * r0, to.y + Math.sin(ang) * r0); c.lineTo(to.x + Math.cos(ang) * r1, to.y + Math.sin(ang) * r1); c.stroke();
      }
      for (let i = 0; i < 10; i++) {
        const ang = hash(i + 11) * Math.PI * 2, r = ease.outCubic(k) * (to.size * 0.45) * (0.5 + hash(i + 2) * 0.6);
        particle(type, to.x + Math.cos(ang) * r, to.y + Math.sin(ang) * r - (type === "Fire" ? k * 10 : 0), 7 * (1 - k * 0.5), now + i, col);
      }
      if (a.category === "physical" && a.contact) { // a slash across the target
        c.globalAlpha = 1 - k; c.strokeStyle = "#fff"; c.lineWidth = 3;
        c.beginPath(); c.moveTo(to.x - 16 + k * 4, to.y - 16); c.lineTo(to.x + 16 - k * 4, to.y + 16); c.stroke();
      }
    }
    c.restore();
  }

  /** An orb on its way to a creature, shaking on the ground with it, and opening again or staying shut. */
  private drawThrow(a: Anim, now: number, counts: number[]) {
    const c = g(), t = now - a.t0, ball = a.ball!, to = placement(a.side, a.slot, counts[a.side]), mid = this.center(a.side, a.slot, counts), rest = to.ground - ORB;
    const open = a.dur - THROW.end;
    c.save();
    if (t < THROW.fly) {
      const k = clamp01(t / THROW.fly), x = 40 + (mid.x - 40) * k, y = 236 + (mid.y - 236) * k - Math.sin(k * Math.PI) * 70;
      orb(x, y, ORB, k * 9, ball.itemId);
    } else if (t < THROW.draw) {
      const k = (t - THROW.fly) / (THROW.draw - THROW.fly);
      c.globalAlpha = 0.5 * (1 - k); c.fillStyle = "#fff"; c.beginPath(); c.arc(mid.x, mid.y, mid.size * 0.6 * (1 - k * 0.6), 0, Math.PI * 2); c.fill();
      c.globalAlpha = 1; orb(mid.x, mid.y, ORB, 0, ball.itemId);
    } else if (t < THROW.drop) {
      const k = (t - THROW.draw) / (THROW.drop - THROW.draw); // falls, and bounces once
      orb(mid.x, k < 0.6 ? mid.y + (rest - mid.y) * (k / 0.6) ** 2 : rest - Math.sin(((k - 0.6) / 0.4) * Math.PI) * 8, ORB, 0, ball.itemId);
    } else if (t < open) {
      const k = ((t - THROW.drop) % THROW.shake) / THROW.shake, lean = k > 0.4 ? Math.sin(((k - 0.4) / 0.6) * Math.PI * 2) * 0.45 : 0;
      orb(mid.x + lean * 6, rest, ORB, lean, ball.itemId);
    } else {
      const k = clamp01((t - open) / THROW.end);
      if (ball.caught) {
        orb(mid.x, rest, ORB, 0, ball.itemId, 0.75);
        for (let i = 0; i < 3; i++) { c.globalAlpha = 1 - k; particle("Fairy", mid.x + (i - 1) * (8 + 20 * k), rest - 10 - Math.sin(k * Math.PI) * 16 - (i === 1 ? 6 : 0), 5, now + i, "#ffe27a"); }
      } else {
        c.globalAlpha = 1 - k; c.fillStyle = "#fff"; c.beginPath(); c.arc(mid.x, rest - 10 * k, mid.size * 0.6 * ease.outCubic(k), 0, Math.PI * 2); c.fill();
        for (const s of [-1, 1]) orb(mid.x + s * 14 * k, rest - Math.sin(k * Math.PI) * 14, ORB, s * k * 3, ball.itemId, 1, s);
      }
    }
    c.restore();
  }

  private drawAuraFx(a: Anim, now: number, counts: number[]) {
    const c = g();
    const u = clamp01((now - a.t0) / a.dur);
    const p = this.center(a.side, a.slot, counts);
    c.save();
    if (a.kind === "stat") {
      const col = a.up ? "#ff7a5a" : "#5a9aff";
      for (let i = 0; i < 6; i++) {
        const k = (u * 1.5 + hash(i)) % 1, x = p.x + (hash(i + 3) - 0.5) * p.size * 0.7;
        const y = a.up ? p.y + p.size * 0.35 - k * p.size * 0.8 : p.y - p.size * 0.45 + k * p.size * 0.8;
        c.globalAlpha = Math.sin(k * Math.PI);
        arrow(x, y, a.up!, col);
      }
    } else {
      for (let i = 0; i < 10; i++) {
        const k = (u * 1.3 + hash(i)) % 1, x = p.x + (hash(i + 3) - 0.5) * p.size * 0.8, y = p.y + p.size * 0.3 - k * p.size * 0.8;
        c.globalAlpha = Math.sin(k * Math.PI); particle("Fairy", x, y, 4, now + i, "#8affa8");
      }
    }
    c.restore();
  }

  private drawWeather(now: number) {
    const w = this.shown.weather;
    if (!w) return;
    const c = g();
    c.save();
    if (/rain/.test(w)) {
      c.strokeStyle = "rgba(190,215,255,0.55)"; c.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const x = (hash(i) * W + now * 120) % (W + 40) - 20, y = (hash(i + 30) * H + now * 520) % H;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - 4, y + 12); c.stroke();
      }
      c.fillStyle = "rgba(40,60,110,0.15)"; c.fillRect(0, 0, W, H);
    } else if (/sun/.test(w)) {
      const gr = c.createRadialGradient(W - 40, 10, 10, W - 40, 10, 260);
      gr.addColorStop(0, "rgba(255,240,170,0.55)"); gr.addColorStop(1, "rgba(255,200,80,0)");
      c.fillStyle = gr; c.fillRect(0, 0, W, H);
    } else if (/sand/.test(w)) {
      for (let i = 0; i < 80; i++) {
        const x = (hash(i) * W + now * 260) % W, y = (hash(i + 40) * H + Math.sin(now * 3 + i) * 10) % H;
        c.fillStyle = "rgba(200,160,90,0.6)"; c.fillRect(x, y, 2, 1);
      }
      c.fillStyle = "rgba(180,140,70,0.15)"; c.fillRect(0, 0, W, H);
    } else if (/snow|hail/.test(w)) {
      for (let i = 0; i < 50; i++) {
        const x = (hash(i) * W + Math.sin(now + i) * 20 + now * 20) % W, y = (hash(i + 20) * H + now * 60) % H;
        c.fillStyle = "rgba(255,255,255,0.85)"; c.beginPath(); c.arc(x, y, 1.2 + hash(i + 2), 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = "rgba(200,225,255,0.12)"; c.fillRect(0, 0, W, H);
    } else if (/shadow/.test(w)) {
      c.fillStyle = `rgba(50,15,80,${0.26 + 0.06 * Math.sin(now * 1.5)})`; c.fillRect(0, 0, W, H);
    }
    c.restore();
  }

  private drawHud() {
    const s = this.shown;
    const foes = s.slots[1], mine = s.slots[0];
    const out = (v: SlotView | null): v is SlotView => !!v && !v.fainted && this.revealed.has(v.uid);
    foes.forEach((v, i) => { if (out(v)) this.drawInfoBox(v, 10, foes.length > 1 ? 8 + i * 46 : 18, false); });
    mine.forEach((v, i) => { if (out(v)) this.drawInfoBox(v, 270, mine.length > 1 ? 150 + i * 46 : 176, true, mine.length > 1); });
    // two trainers on a side: the second one's follow after a gap
    const rows = (teams: string[][], x: number, y: number, right: boolean) => { let at = x; for (const t of teams) { drawBalls(t, at, y, right); at += (right ? -1 : 1) * (t.length * 12 + 12); } };
    if (!this.opts.wild) rows(s.balls[1], 18, foes.length > 1 ? 102 : 70, false);
    rows(s.balls[0], 462, mine.length > 1 ? 145 : 170, true);
  }

  private drawInfoBox(v: SlotView, x: number, y: number, mine: boolean, compact = false) {
    const w = 200, h = mine && !compact ? 58 : 42;
    const c = g();
    // body with a slanted accent edge facing the field
    fillRound(x, y, w, h, 7, "rgba(12,16,26,0.85)");
    fillRound(x + 2, y + 2, w - 4, h - 4, 6, vgrad(y, y + h, [[0, "#3a4b66"], [1, "#222d40"]]));
    c.fillStyle = v.ally ? "#4fb98a" : mine ? "#4f86d9" : "#e0533d"; c.fillRect(mine ? x + 2 : x + w - 6, y + 6, 4, h - 12);
    const nameX = x + 10;
    outlined(v.name, nameX, y + 15, PAL.text, 12);
    const nw = Math.min(110, c.measureText(v.name).width);
    genderMark(v.gender, nameX + nw + 4, y + 15);
    outlined(`Lv${v.level}`, x + w - 12, y + 15, PAL.accent, 11, "right");
    // boss shields
    for (let i = 0; i < v.shieldMax; i++) {
      c.fillStyle = i < v.shields ? "#5ab8ff" : "#4a5568";
      c.beginPath(); c.moveTo(x + w - 64 - i * 10, y + 7); c.lineTo(x + w - 58 - i * 10, y + 9); c.lineTo(x + w - 58 - i * 10, y + 14); c.lineTo(x + w - 64 - i * 10, y + 17); c.lineTo(x + w - 70 - i * 10, y + 14); c.lineTo(x + w - 70 - i * 10, y + 9); c.closePath(); c.fill();
    }
    let bx = x + 10;
    if (v.status) bx += statusBadge(v.status, bx, y + 21);
    if (v.hyper) bx += statusBadge("hyper", bx, y + 21);
    outlined("HP", bx + 2, y + 30, PAL.accent, 9);
    const hpShown = this.hp.get(v.uid) ?? v.hp;
    hpBar(bx + 20, y + 23, x + w - 12 - (bx + 20), hpShown / Math.max(1, v.maxHp));
    if (mine && !compact) {
      outlined(`${Math.ceil(hpShown)} / ${v.maxHp}`, x + w - 12, y + 44, PAL.text, 11, "right");
      outlined("EXP", x + 10, y + 53, "#8ecbff", 8);
      expBar(x + 32, y + 49, w - 44, v.expFrac);
    } else if (mine) {
      outlined(`${Math.ceil(hpShown)}/${v.maxHp}`, x + w - 12, y + 39, PAL.textDim, 9, "right");
    }
    if (v.owner && (v.ally || !mine)) {
      const room = w - (mine ? 66 : 24);
      let who = v.owner;
      while (textWidth(who, 9, "bold") > room) who = who.replace(/.…?$/, "") + "…";
      outlined(who, x + 12, y + 39, PAL.textDim, 9);
    }
  }
}

function drawBalls(balls: string[], x: number, y: number, rightAligned: boolean) {
  const c = g();
  balls.forEach((st, i) => {
    const bx = rightAligned ? x - i * 12 : x + i * 12;
    c.fillStyle = st === "fnt" ? "#55606e" : st === "st" ? "#e0a030" : "#e04848";
    c.beginPath(); c.arc(bx, y, 4.5, Math.PI, 0); c.fill();
    c.fillStyle = st === "fnt" ? "#3a414b" : "#f4f4f4";
    c.beginPath(); c.arc(bx, y, 4.5, 0, Math.PI); c.fill();
    c.strokeStyle = "#141820"; c.lineWidth = 1; c.beginPath(); c.arc(bx, y, 4.5, 0, Math.PI * 2); c.stroke();
    c.beginPath(); c.moveTo(bx - 4.5, y); c.lineTo(bx + 4.5, y); c.stroke();
  });
}

function drawPlatform(x: number, y: number, rx: number, ry: number, backdrop: string, terrain: string | null) {
  const c = g();
  const env = BACKDROPS[backdrop] ?? BACKDROPS.field;
  c.fillStyle = "rgba(0,0,0,0.18)"; c.beginPath(); c.ellipse(x, y + 5, rx + 6, ry + 4, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = env.platform[1]; c.beginPath(); c.ellipse(x, y + 3, rx, ry, 0, 0, Math.PI * 2); c.fill();
  const gr = c.createRadialGradient(x - rx * 0.2, y - ry * 0.4, 4, x, y, rx);
  gr.addColorStop(0, env.platform[0]); gr.addColorStop(1, env.platform[1]);
  c.fillStyle = gr; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "rgba(255,255,255,0.25)"; c.lineWidth = 1.5; c.beginPath(); c.ellipse(x, y, rx - 6, ry - 4, 0, Math.PI * 1.05, Math.PI * 1.95); c.stroke();
  if (terrain) { c.strokeStyle = TERRAIN_RING[terrain] ?? "rgba(200,160,255,0.5)"; c.lineWidth = 2; c.beginPath(); c.ellipse(x, y, rx - 2, ry - 1, 0, 0, Math.PI * 2); c.stroke(); }
}

/** One particle in a type's style. */
function particle(type: string, x: number, y: number, r: number, seed: number, col: string) {
  const c = g();
  r = Math.max(1, r);
  switch (type) {
    case "Fire": {
      const gr = c.createRadialGradient(x, y, 0, x, y, r * 1.6);
      gr.addColorStop(0, "#fff6b0"); gr.addColorStop(0.4, "#ffb030"); gr.addColorStop(1, "rgba(240,80,20,0)");
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, r * 1.6, 0, Math.PI * 2); c.fill(); break;
    }
    case "Water": case "Poison": case "Bug":
      c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.fillStyle = "rgba(255,255,255,0.7)"; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.35, r * 0.3, 0, Math.PI * 2); c.fill(); break;
    case "Grass": c.fillStyle = col; c.beginPath(); c.ellipse(x, y, r * 1.3, r * 0.6, seed * 3, 0, Math.PI * 2); c.fill(); break;
    case "Ice": case "Steel": case "Rock": case "Ground": {
      c.fillStyle = type === "Ice" ? "#dff8ff" : col; c.save(); c.translate(x, y); c.rotate(seed * 2);
      c.beginPath(); c.moveTo(0, -r * 1.2); c.lineTo(r * 0.8, 0); c.lineTo(0, r * 1.2); c.lineTo(-r * 0.8, 0); c.closePath(); c.fill();
      c.strokeStyle = "rgba(0,0,0,0.25)"; c.lineWidth = 1; c.stroke(); c.restore(); break;
    }
    case "Fairy": case "Electric": case "Psychic":
      c.fillStyle = type === "Electric" ? "#fff4a0" : col; c.save(); c.translate(x, y); c.rotate(seed);
      c.beginPath();
      for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * 0.35 : r * 1.3, a = (i / 8) * Math.PI * 2; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      c.closePath(); c.fill(); c.restore(); break;
    case "Ghost": case "Dark": {
      const gr = c.createRadialGradient(x, y, 0, x, y, r * 1.8);
      gr.addColorStop(0, type === "Ghost" ? "rgba(190,150,255,0.95)" : "rgba(60,40,50,0.95)"); gr.addColorStop(1, "rgba(30,10,40,0)");
      c.fillStyle = gr; c.beginPath(); c.arc(x, y, r * 1.8, 0, Math.PI * 2); c.fill(); break;
    }
    case "Flying": c.strokeStyle = "rgba(255,255,255,0.9)"; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, r * 1.4, seed, seed + 2.2); c.stroke(); break;
    default: c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "rgba(255,255,255,0.8)"; c.lineWidth = 1; c.stroke();
  }
}
function bolt(x0: number, y0: number, x1: number, y1: number, now: number, col: string) {
  const c = g();
  for (const [w, s] of [[5, "rgba(255,240,120,0.35)"], [2, col], [1, "#fff"]] as [number, string][]) {
    c.strokeStyle = s; c.lineWidth = w; c.beginPath(); c.moveTo(x0, y0);
    const seg = 7;
    for (let i = 1; i < seg; i++) {
      const k = i / seg, j = Math.floor(now * 30) + i;
      c.lineTo(x0 + (x1 - x0) * k + (hash(j) - 0.5) * 18, y0 + (y1 - y0) * k + (hash(j + 50) - 0.5) * 18);
    }
    c.lineTo(x1, y1); c.stroke();
  }
}
function arrow(x: number, y: number, up: boolean, col: string) {
  const c = g();
  c.fillStyle = col; c.beginPath();
  const d = up ? -1 : 1;
  c.moveTo(x, y + d * 7); c.lineTo(x + 6, y); c.lineTo(x + 2.5, y); c.lineTo(x + 2.5, y - d * 7); c.lineTo(x - 2.5, y - d * 7); c.lineTo(x - 2.5, y); c.lineTo(x - 6, y);
  c.closePath(); c.fill();
}
function hash(n: number) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

interface Backdrop { sky: [string, string]; hills: string[]; ground: [string, string]; platform: [string, string]; haze: string; mote: string }
/** Battle backdrops by map setting (`battleBackdrop` on a map in world.json). */
export const BACKDROPS: Record<string, Backdrop> = {
  field: { sky: ["#8fcdf2", "#e6f4fb"], hills: ["#9fcf8f", "#83bb71"], ground: ["#a6d585", "#79b35c"], platform: ["#c8e6a4", "#7fae5e"], haze: "rgba(255,255,255,0.5)", mote: "#ffffff" },
  forest: { sky: ["#5d9a7a", "#b9dcb8"], hills: ["#3f7a4e", "#2f6340"], ground: ["#6fa857", "#4d8640"], platform: ["#a3cf7e", "#5a8f45"], haze: "rgba(220,255,220,0.35)", mote: "#e8ffb0" },
  cave: { sky: ["#2a2838", "#4a4558"], hills: ["#3b3748", "#2f2c3b"], ground: ["#5a5262", "#3c3644"], platform: ["#8a7f8e", "#564c5c"], haze: "rgba(160,140,200,0.18)", mote: "#c9b8ff" },
  town: { sky: ["#f0b98a", "#fbe6cf"], hills: ["#b9a08c", "#a08672"], ground: ["#c9b9a0", "#a89478"], platform: ["#e2d4bb", "#a8977a"], haze: "rgba(255,240,220,0.45)", mote: "#fff3d8" },
  industrial: { sky: ["#5b6878", "#a7b3bf"], hills: ["#4a5563", "#3a4452"], ground: ["#7d8590", "#5d6570"], platform: ["#a9b0b8", "#6c747e"], haze: "rgba(230,230,240,0.3)", mote: "#ffb070" },
  shrine: { sky: ["#3b2f5c", "#8d79b8"], hills: ["#4b3d6e", "#3a2f58"], ground: ["#5f6c8a", "#454f6b"], platform: ["#a8b4d8", "#626f96"], haze: "rgba(200,180,255,0.3)", mote: "#d8c8ff" },
};
const TERRAIN_TINT: Record<string, string> = {
  "electric-terrain": "rgba(255,230,80,0.12)", "grassy-terrain": "rgba(90,220,90,0.12)",
  "misty-terrain": "rgba(255,170,220,0.14)", "psychic-terrain": "rgba(200,90,255,0.12)",
};
const TERRAIN_RING: Record<string, string> = {
  "electric-terrain": "rgba(255,230,80,0.8)", "grassy-terrain": "rgba(90,220,90,0.8)",
  "misty-terrain": "rgba(255,170,220,0.8)", "psychic-terrain": "rgba(200,90,255,0.8)",
};

// ------------------------------------------------------------------ bottom-of-screen battle UI
export const BOX_Y = 244;
export const COMMANDS = [
  { label: "FIGHT", color: "#e0533d" }, { label: "BAG", color: "#e8a33a" },
  { label: "PARTY", color: "#47b05a" }, { label: "RUN", color: "#4f86d9" },
];
/** Nobody runs from another trainer: there the last command calls out to one's own creature. */
export const CALL = { label: "CALL", color: "#8a5ad0" };

const ORB = 9;
/** A capture orb: a glass ball in its own colour with a bright band. half: only its upper (-1) or lower (1) half, once it has sprung open. */
function orb(x: number, y: number, r: number, turn: number, itemId: Id, light = 1, half = 0) {
  const c = g();
  let n = 0;
  for (const ch of itemId) n = (n * 31 + ch.charCodeAt(0)) % 360;
  c.save();
  c.translate(x, y); c.rotate(turn);
  if (half) { c.beginPath(); c.rect(-r - 2, half < 0 ? -r - 2 : 0, 2 * r + 4, r + 2); c.clip(); }
  const glass = c.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r);
  glass.addColorStop(0, `hsl(${n} 90% ${88 * light}%)`); glass.addColorStop(0.45, `hsl(${n} 75% ${58 * light}%)`); glass.addColorStop(1, `hsl(${n} 70% ${28 * light}%)`);
  c.fillStyle = glass; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  c.strokeStyle = `hsl(45 80% ${70 * light}%)`; c.lineWidth = 2; c.beginPath(); c.ellipse(0, 0, r, r * 0.3, 0, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = "rgba(15,20,30,0.8)"; c.lineWidth = 1; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
  c.restore();
}

/** The message box with the typed-out line and a bobbing "more" arrow once the line is complete. */
export function drawMessage(textShown: string, complete: boolean, x = 0, w = W) {
  darkPanel(x + 4, BOX_Y, w - 8, H - BOX_Y - 4);
  wrap(textShown, w - 40, 13).slice(0, 3).forEach((l, i) => outlined(l, x + 18, BOX_Y + 24 + i * 18, PAL.text, 13, "left", "normal"));
  if (complete) {
    const t = performance.now() / 1000, c = g();
    c.fillStyle = PAL.accent; c.beginPath();
    const yy = H - 18 + Math.sin(t * 6) * 2;
    c.moveTo(x + w - 26, yy - 4); c.lineTo(x + w - 16, yy - 4); c.lineTo(x + w - 21, yy + 2); c.closePath(); c.fill();
  }
}

const CMD = COMMANDS;
export function drawCommand(prompt: string, cursor: number, last: "run" | "noRun" | "call", pick?: Pick) {
  drawMessage(prompt, false, 0, 250);
  const c = g();
  darkPanel(246, BOX_Y, W - 250, H - BOX_Y - 4);
  CMD.map((b, i) => (i === 3 && last === "call" ? CALL : b)).forEach((b, i) => {
    const bx = 256 + (i % 2) * 108, by = BOX_Y + 10 + Math.floor(i / 2) * 31, bw = 100, bh = 26;
    const sel = i === cursor, dim = i === 3 && last === "noRun";
    pickWith(pick, bx, by, bw, bh, i);
    fillRound(bx, by + 2, bw, bh, 6, "rgba(0,0,0,0.35)");
    fillRound(bx, by, bw, bh, 6, vgrad(by, by + bh, [[0, shade(b.color, sel ? 0.25 : 0)], [1, shade(b.color, sel ? -0.05 : -0.3)]]));
    if (dim) fillRound(bx, by, bw, bh, 6, "rgba(30,30,40,0.55)");
    if (sel) { roundRect(bx - 1.5, by - 1.5, bw + 3, bh + 3, 7); c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke(); }
    outlined(b.label, bx + bw / 2, by + 18, dim ? "#aab" : "#fff", 13, "center");
  });
}

export function drawMoves(moves: { name: string; type: string; pp: number; maxPp: number; unlimited?: boolean; category: string; power: number; accuracy: number | null; disabled: boolean }[],
  cursor: number, hint: string, pick?: Pick) {
  const c = g();
  darkPanel(4, BOX_Y, 330, H - BOX_Y - 4);
  moves.forEach((m, i) => {
    const bx = 14 + (i % 2) * 158, by = BOX_Y + 10 + Math.floor(i / 2) * 31, bw = 150, bh = 26;
    const sel = i === cursor, col = typeColor(m.type);
    pickWith(pick, bx, by, bw, bh, i);
    fillRound(bx, by + 2, bw, bh, 6, "rgba(0,0,0,0.35)");
    fillRound(bx, by, bw, bh, 6, vgrad(by, by + bh, [[0, shade(col, sel ? 0.25 : 0)], [1, shade(col, sel ? -0.05 : -0.35)]]));
    if (m.disabled || m.pp === 0) fillRound(bx, by, bw, bh, 6, "rgba(30,30,40,0.55)");
    if (sel) { roundRect(bx - 1.5, by - 1.5, bw + 3, bh + 3, 7); c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke(); }
    outlined(m.name, bx + 8, by + 17, "#fff", 12);
    outlined(ppText(m), bx + bw - 7, by + 17, m.pp === 0 ? "#ff8a8a" : m.pp <= m.maxPp / 4 ? "#ffd27a" : "#e8eef8", 10, "right");
  });
  // details of the highlighted move
  darkPanel(330, BOX_Y, W - 334, H - BOX_Y - 4);
  const m = moves[cursor];
  if (m) {
    fillRound(342, BOX_Y + 12, 56, 14, 4, typeColor(m.type)); outlined(m.type.toUpperCase(), 370, BOX_Y + 23, "#fff", 9, "center");
    const cat = m.category === "physical" ? ["PHYS", "#e8603a"] : m.category === "special" ? ["SPEC", "#5a7ae8"] : ["STAT", "#a0a0b0"];
    fillRound(404, BOX_Y + 12, 56, 14, 4, cat[1]); outlined(cat[0], 432, BOX_Y + 23, "#fff", 9, "center");
    outlined(`PP  ${ppText(m)}`, 342, BOX_Y + 43, PAL.text, 11);
    outlined(`POW ${m.power || "—"}   ACC ${m.accuracy ?? "—"}`, 342, BOX_Y + 60, PAL.textDim, 10);
  }
  if (hint) outlined(hint, 342, H - 10, PAL.accent, 9);
}

/** A simple list in the bottom box (targets, bag items), with an optional description at the right. turn: the title has arrows to turn to the
 *  list before and after this one. */
export function drawBottomList(title: string, items: string[], cursor: number, detail?: string, pick?: Pick, turn?: (by: number) => void) {
  darkPanel(4, BOX_Y, W - 8, H - BOX_Y - 4);
  outlined(title, 18, BOX_Y + 17, PAL.accent, 11);
  if (turn) { hit(14, BOX_Y + 6, 70, 17, () => turn(-1)); hit(84, BOX_Y + 6, 140, 17, () => turn(1)); }
  const rows = 3, first = Math.max(0, Math.min(cursor - 1, items.length - rows));
  items.slice(first, first + rows).forEach((s, i) => {
    const sel = first + i === cursor;
    pickWith(pick, 14, BOX_Y + 21 + i * 15, 220, 15, first + i);
    if (sel) { fillRound(14, BOX_Y + 21 + i * 15, 220, 15, 4, "rgba(255,255,255,0.16)"); }
    outlined(s, 26, BOX_Y + 33 + i * 15, sel ? "#fff" : PAL.textDim, 12, "left", sel ? "bold" : "normal");
  });
  if (first > 0) outlined("▲", 228, BOX_Y + 18, PAL.accent, 9);
  if (first + rows < items.length) outlined("▼", 228, H - 8, PAL.accent, 9);
  if (detail) wrap(detail, 210, 11).slice(0, 4).forEach((l, i) => outlined(l, 252, BOX_Y + 20 + i * 14, PAL.textDim, 11, "left", "normal"));
}

/** Lightens (k > 0) or darkens (k < 0) a hex colour. */
export function shade(hex: string, k: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k));
  return `rgb(${ch(n >> 16)},${ch((n >> 8) & 255)},${ch(n & 255)})`;
}
