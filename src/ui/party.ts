import type { GameData } from "../core/data";
import { calcStats, displayName, expForLevel, STAT_KEYS, typesOf, type Creature } from "../core/creature";
import type { SpriteCache } from "../render/sprites";
import type { Id, StatKey } from "../core/types";
import {
  g, W, H, PAL, text, outlined, fillRound, roundRect, vgrad, hpBar, expBar, statusBadge, genderMark, typeBadge, typeColor, cursorArrow, wrap, panel, ppText, textWidth, SHADOW_GLOW, auraGlow,
} from "./gfx";
import { shade } from "./battleScene";
import { hit, pickHit } from "./pointer";

/** Anything that takes over the screen and the keys (party list, summary, item picker). */
export interface Screen {
  key(k: string): void; draw(): void;
  /** Draw the field behind this screen (it is see-through). */
  overField?: boolean;
  /** Short notices wait until this screen has closed. */
  quiet?: boolean;
}

const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";
const up = (k: string) => k === "ArrowUp" || k === "w", down = (k: string) => k === "ArrowDown" || k === "s";
const left = (k: string) => k === "ArrowLeft" || k === "a", right = (k: string) => k === "ArrowRight" || k === "d";

/** What a party slot shows. In battle the numbers come from the battle copy, outside it from the creature. */
export interface PartyEntry {
  creature: Creature; formId: Id; name: string; level: number; hp: number; maxHp: number;
  status: string | null; item: Id | null; gender?: string; fainted: boolean; active?: boolean;
}
export function fieldEntries(data: GameData, party: Creature[]): PartyEntry[] {
  return party.map((c) => ({
    creature: c, formId: c.speciesId, name: displayName(data, c), level: c.level, hp: c.hp, maxHp: calcStats(data, c).hp,
    status: c.status, item: c.item, gender: c.gender, fainted: c.hp <= 0,
  }));
}

export interface MenuOption { label: string; run: () => void }
export interface PartyScreenOpts {
  /** trainer.tera: the player can Terastallize, so the summary shows Tera types. */
  data: GameData; sprites: SpriteCache; trainer: { name: string; id: number; tera?: boolean };
  entries: () => PartyEntry[];
  /** The prompt in the bottom bar. */
  prompt: string;
  /** Options for the chosen creature. Without this, choosing a creature calls onPick directly. */
  options?: (index: number) => MenuOption[];
  onPick?: (index: number) => void;
  /** Back / Cancel. Omit it when a choice is required (replacing a fainted creature). */
  onCancel?: () => void;
  /** What its button says instead of "CANCEL". */
  cancelLabel?: string;
  /** Reorders the party (field only): called with the two indices to swap. */
  onSwap?: (a: number, b: number) => void;
  say: (s: string) => void;
  /** Whether the summary lets moves be reordered (not during a battle). Default true. */
  summaryReorder?: boolean;
  /** Something to say about each creature where its HP would be: whether it can learn a move, how many levels it would rise. */
  note?: (index: number) => { text: string; color: string } | undefined;
}

/** The party screen as in the mainline games: six slots, a Cancel button, a menu for the chosen creature. */
export class PartyScreen implements Screen {
  cursor = 0;
  private sub: { items: MenuOption[]; cursor: number } | null = null;
  private swapFrom: number | null = null;
  child: Screen | null = null;
  prompt: string;
  constructor(public o: PartyScreenOpts, start = 0) { this.cursor = start; this.prompt = o.prompt; }

  /** Starts the "move to where?" step of Switch. */
  beginSwap(i: number) { this.sub = null; this.swapFrom = i; this.prompt = "Move to where?"; }
  closeSub() { this.sub = null; this.prompt = this.o.prompt; }
  openSummary(i: number) {
    this.sub = null;
    this.child = new SummaryScreen(this.o.data, this.o.sprites, this.o.trainer, this.o.entries, i, () => { this.child = null; }, (j) => { this.cursor = j; }, this.o.summaryReorder ?? true);
  }

  key(k: string) {
    if (this.child) { this.child.key(k); return; }
    const n = this.o.entries().length;
    if (this.sub) {
      const s = this.sub;
      if (up(k)) s.cursor = (s.cursor - 1 + s.items.length) % s.items.length;
      if (down(k)) s.cursor = (s.cursor + 1) % s.items.length;
      if (isBack(k)) this.closeSub();
      if (isOk(k)) s.items[s.cursor].run();
      return;
    }
    // grid: two columns, then the Cancel button as the last stop
    const total = n + (this.o.onCancel ? 1 : 0);
    if (down(k)) this.cursor = this.cursor >= n ? 0 : this.cursor + 2 < n ? this.cursor + 2 : this.o.onCancel ? n : this.cursor % 2;
    if (up(k)) this.cursor = this.cursor >= n ? Math.max(0, n - 1) : this.cursor - 2 >= 0 ? this.cursor - 2 : this.o.onCancel ? n : this.cursor;
    if (right(k) && this.cursor < n) this.cursor = Math.min(n - 1, this.cursor % 2 === 0 ? this.cursor + 1 : this.cursor);
    if (left(k) && this.cursor < n) this.cursor = this.cursor % 2 === 1 ? this.cursor - 1 : this.cursor;
    this.cursor = Math.min(this.cursor, total - 1);
    if (isBack(k)) {
      if (this.swapFrom !== null) { this.swapFrom = null; this.prompt = this.o.prompt; return; }
      this.o.onCancel?.();
      return;
    }
    if (!isOk(k)) return;
    if (this.cursor >= n) { this.o.onCancel?.(); return; }
    if (this.swapFrom !== null) {
      if (this.swapFrom !== this.cursor) this.o.onSwap?.(this.swapFrom, this.cursor);
      this.swapFrom = null; this.prompt = this.o.prompt;
      return;
    }
    if (this.o.options) {
      const name = this.o.entries()[this.cursor].name;
      this.sub = { items: this.o.options(this.cursor), cursor: 0 };
      this.prompt = `Do what with ${name}?`;
    } else this.o.onPick?.(this.cursor);
  }

  /** Shows a menu of its own in the corner (the Item > Give / Take step and the like). */
  openSubmenu(items: MenuOption[], prompt: string) { this.sub = { items, cursor: 0 }; this.prompt = prompt; }

  draw() {
    if (this.child) { this.child.draw(); return; }
    const c = g();
    const entries = this.o.entries();
    // backdrop: deep teal with soft diagonal bands
    c.fillStyle = vgrad(0, H, [[0, "#1d4a63"], [1, "#12293b"]]); c.fillRect(0, 0, W, H);
    c.save(); c.globalAlpha = 0.07; c.fillStyle = "#ffffff";
    for (let i = -10; i < 20; i++) { c.beginPath(); c.moveTo(i * 40, 0); c.lineTo(i * 40 + 20, 0); c.lineTo(i * 40 - 140, H); c.lineTo(i * 40 - 160, H); c.closePath(); c.fill(); }
    c.restore();
    outlined("PARTY", 16, 22, PAL.accent, 14);
    const t = performance.now() / 1000;
    entries.forEach((e, i) => {
      const x = 12 + (i % 2) * 234, y = 32 + Math.floor(i / 2) * 68, w = 222, h = 62;
      const sel = i === this.cursor && !this.sub, picked = i === this.swapFrom, chosen = this.sub && i === this.cursor;
      const base = e.fainted ? "#7a3b3b" : e.active ? "#2f8f6f" : "#2f6f9f";
      if (!this.sub) pickHit(x, y, w, h, i, (j) => (this.cursor = j), () => this.key("z"));
      fillRound(x, y + 2, w, h, 9, "rgba(0,0,0,0.35)");
      fillRound(x, y, w, h, 9, vgrad(y, y + h, [[0, shade(base, sel || chosen ? 0.22 : 0.05)], [1, shade(base, -0.3)]]));
      if (sel || chosen || picked) { roundRect(x - 1.5, y - 1.5, w + 3, h + 3, 10); c.strokeStyle = picked ? "#ffb347" : "#ffffff"; c.lineWidth = 2.5; c.stroke(); }
      // icon on a little disc; the highlighted one hops
      c.fillStyle = "rgba(255,255,255,0.12)"; c.beginPath(); c.ellipse(x + 30, y + 50, 22, 6, 0, 0, Math.PI * 2); c.fill();
      const hop = sel || chosen ? Math.abs(Math.sin(t * 8)) * 3 : 0;
      this.o.sprites.drawIcon(c, e.formId, x + 6, y + 4 - hop, 48, e.gender, e.fainted ? 0.5 : 1);
      if (e.item) { c.fillStyle = "#ffd34a"; c.beginPath(); c.arc(x + 48, y + 46, 4.5, 0, Math.PI * 2); c.fill(); c.strokeStyle = "#5a3d00"; c.lineWidth = 1; c.stroke(); }
      outlined(e.name, x + 60, y + 19, "#fff", 13);
      genderMark(e.gender, x + 64 + Math.min(110, c.measureText(e.name).width), y + 19);
      outlined(`Lv${e.level}`, x + w - 10, y + 19, PAL.accent, 11, "right");
      let bx = x + 60;
      const note = this.o.note?.(i);
      if (e.fainted) bx += statusBadge("fnt", bx, y + 26); else if (e.status) bx += statusBadge(e.status, bx, y + 26);
      if (note) outlined(note.text, x + 60, y + 50, note.color, 12);
      else {
        outlined("HP", bx + 2, y + 35, PAL.accent, 9);
        hpBar(bx + 20, y + 28, x + w - 12 - (bx + 20), e.hp / Math.max(1, e.maxHp));
        outlined(`${e.hp} / ${e.maxHp}`, x + w - 10, y + 53, "#fff", 11, "right");
      }
      if (e.active) outlined("IN BATTLE", x + 60, y + 53, "#9ff0c8", 9);
    });
    // bottom bar: prompt and Cancel
    panel(8, 240, this.o.onCancel ? 360 : W - 16, 72);
    wrap(this.prompt, 330, 13).slice(0, 3).forEach((l, i) => text(l, 22, 266 + i * 17, PAL.ink, 13));
    if (this.o.onCancel) {
      const sel = this.cursor >= entries.length && !this.sub;
      if (!this.sub) pickHit(376, 252, 96, 44, entries.length, (j) => (this.cursor = j), () => this.key("z"));
      fillRound(376, 252, 96, 44, 9, vgrad(252, 296, [[0, sel ? "#ff8a7a" : "#d8584a"], [1, sel ? "#d8584a" : "#9c3328"]]));
      if (sel) { roundRect(374.5, 250.5, 99, 47, 10); c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.stroke(); }
      outlined(this.o.cancelLabel ?? "CANCEL", 424, 279, "#fff", 13, "center");
    }
    if (this.sub) {
      const items = this.sub.items, h = 16 + items.length * 20;
      const w = Math.min(W - 16, Math.max(150, ...items.map((it) => 38 + textWidth(it.label, 13, "bold"))));
      const x = W - w - 8, y = 236 - h;
      panel(x, y, w, h);
      // a click outside the little menu closes it
      hit(0, 0, W, H, () => this.key("x"));
      items.forEach((it, i) => {
        pickHit(x + 6, y + 6 + i * 20, w - 12, 20, i, (j) => (this.sub!.cursor = j), () => this.key("z"));
        if (i === this.sub!.cursor) cursorArrow(x + 14, y + 18 + i * 20);
        text(it.label, x + 26, y + 22 + i * 20, PAL.ink, 13, "left", i === this.sub!.cursor ? "bold" : "normal");
      });
    }
  }
}

/** A list of choices on its own screen (the bag's held items when giving one). */
export class ListScreen implements Screen {
  cursor = 0;
  constructor(private title: string, private items: { label: string; detail?: string; run: () => void }[], private onBack: () => void, private underlay?: () => void) {}
  key(k: string) {
    const n = this.items.length;
    if (up(k) && n) this.cursor = (this.cursor - 1 + n) % n;
    if (down(k) && n) this.cursor = (this.cursor + 1) % n;
    if (isBack(k)) this.onBack();
    else if (isOk(k) && n) this.items[this.cursor].run();
  }
  draw() {
    this.underlay?.();
    const c = g();
    c.fillStyle = "rgba(8,14,24,0.55)"; c.fillRect(0, 0, W, H);
    panel(40, 20, 260, 280);
    outlined(this.title, 56, 44, PAL.accent, 13);
    const rows = 12, first = Math.max(0, Math.min(this.cursor - 5, this.items.length - rows));
    if (!this.items.length) text("Nothing to choose.", 60, 74, PAL.ink, 12);
    this.items.slice(first, first + rows).forEach((it, i) => {
      const idx = first + i;
      pickHit(50, 56 + i * 19, 240, 19, idx, (j) => (this.cursor = j), () => this.key("z"));
      if (idx === this.cursor) cursorArrow(58, 66 + i * 19);
      text(it.label, 70, 70 + i * 19, PAL.ink, 12, "left", idx === this.cursor ? "bold" : "normal");
    });
    const d = this.items[this.cursor]?.detail;
    if (d) { panel(306, 20, 164, 160); wrap(d, 140, 11).slice(0, 9).forEach((l, i) => text(l, 318, 42 + i * 15, PAL.ink, 11)); }
  }
}

const STAT_LABEL: Record<StatKey, string> = { hp: "HP", atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed" };
const TABS = ["INFO", "STATS", "MOVES"];

/** The summary: info, stats with IVs and EVs, and moves, for one creature at a time. */
export class SummaryScreen implements Screen {
  tab = 0;
  private moveCursor: number | null = null;
  private movePicked: number | null = null;
  constructor(private data: GameData, private sprites: SpriteCache, private trainer: { name: string; id: number; tera?: boolean },
    private entries: () => PartyEntry[], private index: number, private onClose: () => void, private onIndex: (i: number) => void,
    private canReorderMoves = true) {}

  key(k: string) {
    const n = this.entries().length;
    const e = this.entries()[this.index];
    if (this.moveCursor !== null) {
      const m = e.creature.moves.length;
      if (up(k)) this.moveCursor = (this.moveCursor - 1 + m) % m;
      if (down(k)) this.moveCursor = (this.moveCursor + 1) % m;
      if (isBack(k)) { if (this.movePicked !== null) this.movePicked = null; else this.moveCursor = null; }
      const mc = this.moveCursor;
      if (isOk(k) && this.canReorderMoves && mc !== null) {
        if (this.movePicked === null) this.movePicked = mc;
        else {
          const mv = e.creature.moves, mp = this.movePicked;
          [mv[mp], mv[mc]] = [mv[mc], mv[mp]];
          this.movePicked = null;
        }
      }
      return;
    }
    if (left(k)) this.tab = (this.tab + TABS.length - 1) % TABS.length;
    if (right(k)) this.tab = (this.tab + 1) % TABS.length;
    if (up(k) && n > 1) { this.index = (this.index - 1 + n) % n; this.onIndex(this.index); }
    if (down(k) && n > 1) { this.index = (this.index + 1) % n; this.onIndex(this.index); }
    if (isOk(k) && this.tab === 2) this.moveCursor = 0;
    if (isBack(k)) this.onClose();
  }

  draw() {
    const c = g(), d = this.data;
    const e = this.entries()[this.index];
    if (!e) { this.onClose(); return; }
    const cr = e.creature, sp = d.getSpecies(e.formId) ?? d.getSpecies(cr.speciesId);
    const types = cr.shadow ? typesOf(d, cr) : sp.types;
    const col = typeColor(types[0] ?? "Normal");
    // left column: the creature on a pedestal
    c.fillStyle = vgrad(0, H, [[0, shade(col, -0.35)], [1, shade(col, -0.65)]]); c.fillRect(0, 0, W, H);
    c.save(); c.globalAlpha = 0.08; c.fillStyle = "#fff";
    for (let i = 0; i < 14; i++) { c.beginPath(); c.arc(80, 150, 30 + i * 22, 0, Math.PI * 2); c.lineWidth = 6; c.strokeStyle = "#fff"; c.stroke(); }
    c.restore();
    outlined(e.name, 14, 26, "#fff", 15);
    genderMark(e.gender, 18 + c.measureText(e.name).width, 26, 13);
    outlined(`Lv${e.level}`, 14, 44, PAL.accent, 12);
    if (cr.nickname) outlined(sp.name, 60, 44, PAL.textDim, 11);
    c.fillStyle = "rgba(255,255,255,0.15)"; c.beginPath(); c.ellipse(88, 214, 62, 12, 0, 0, Math.PI * 2); c.fill();
    const bob = Math.sin(performance.now() / 300) * 1.5;
    this.sprites.drawStanding(c, e.formId, "front", 88, 214 + bob, 118, { gender: e.gender, alpha: e.fainted ? 0.6 : 1, glow: cr.shadow ? SHADOW_GLOW : cr.item && d.items.get(cr.item)?.aura ? auraGlow() : undefined });
    // clicking the creature shows the next one, the arrows beside the name step either way
    hit(20, 90, 136, 130, () => this.key("ArrowDown"));
    outlined("▲", 162, 24, PAL.accent, 12, "center"); outlined("▼", 162, 44, PAL.accent, 12, "center");
    hit(152, 10, 22, 18, () => this.key("ArrowUp")); hit(152, 30, 22, 18, () => this.key("ArrowDown"));
    types.forEach((t, i) => typeBadge(t, 22 + i * 56, 232, 50));
    let by = 252;
    if (e.fainted) statusBadge("fnt", 22, by); else if (e.status) statusBadge(e.status, 22, by);
    if (this.trainer.tera) { outlined("Tera", 78, 264, "#fff", 11); typeBadge(sp.tera?.type ?? cr.teraType ?? d.getSpecies(cr.speciesId).types[0], 106, 252, 50); }
    outlined(`Item: ${e.item ? d.items.get(e.item)?.name ?? e.item : "None"}`, 22, 284, "#fff", 11);
    outlined("◀ ▶ tabs   ▲ ▼ creature   X back", 14, 310, PAL.textDim, 9);

    // right column: tabs and content
    const px = 180, pw = W - px - 8;
    TABS.forEach((t, i) => {
      const tx = px + i * 96, sel = i === this.tab;
      hit(tx, 8, 92, 24, () => { this.tab = i; this.moveCursor = null; this.movePicked = null; });
      fillRound(tx, 8, 92, 24, 7, sel ? "#fff6dc" : "rgba(255,255,255,0.18)");
      text(t, tx + 46, 25, sel ? PAL.ink : "#e8eef8", 12, "center", "bold");
    });
    panel(px, 36, pw, H - 44);
    const x0 = px + 16;
    if (this.tab === 0) this.drawInfo(e, x0);
    else if (this.tab === 1) this.drawStats(e, x0);
    else this.drawMoves(e, x0, pw);
  }

  private row(label: string, value: string, x: number, y: number, valueColor: string = PAL.ink) {
    text(label, x, y, "#5a6478", 11, "left", "bold");
    text(value, x + 92, y, valueColor, 12);
  }

  private drawInfo(e: PartyEntry, x: number) {
    const d = this.data, cr = e.creature;
    const sp = d.getSpecies(cr.speciesId);
    const nat = d.natures.get(cr.mintNature ?? cr.nature);
    let y = 60;
    const line = (l: string, v: string, colr?: string) => { this.row(l, v, x, y, colr); y += 19; };
    line("Dex No.", String(sp.baseDexId ?? cr.speciesId).padStart(3, "0"));
    line("Species", sp.name);
    line("Trainer", cr.ot?.name ?? this.trainer.name);
    line("ID No.", String(cr.ot?.id ?? this.trainer.id).padStart(5, "0"));
    const base = expForLevel(cr.level), next = expForLevel(cr.level + 1);
    line("Exp. Points", String(cr.exp));
    line("To next Lv", cr.level >= 100 || cr.shadow ? "—" : String(Math.max(0, next - cr.exp)));
    expBar(x + 92, y - 14, 160, next > base ? (cr.exp - base) / (next - base) : 1);
    y += 4;
    const plus = nat?.plus ? STAT_LABEL[nat.plus] : null, minus = nat?.minus ? STAT_LABEL[nat.minus] : null;
    // a minted creature keeps its own nature's name; the mint's stat changes are what count
    const own = d.natures.get(cr.nature)?.name ?? cr.nature;
    if (cr.shadow) line("Nature", "Hidden by the shadow"); else line("Nature", `${own}${cr.mintNature ? ` (${nat?.name ?? cr.mintNature} Mint)` : ""}${plus && minus && plus !== minus ? `  +${plus} −${minus}` : ""}`);
    const ab = d.abilities.get(cr.ability);
    line("Ability", ab?.name ?? cr.ability);
    if (ab?.description) { wrap(ab.description, 170, 10).slice(0, 2).forEach((l) => { text(l, x + 92, y - 4, "#5a6478", 10); y += 13; }); y += 4; }
    const met = cr.met ? `Lv${cr.met.level}, ${d.world.maps.find((m) => m.id === cr.met!.map)?.name ?? cr.met.map}` : "Unknown";
    line("Met", met);
    const f = cr.friendship ?? 70;
    line("Friendship", f >= 220 ? "Loves you dearly" : f >= 150 ? "Very friendly" : f >= 70 ? "Friendly" : f >= 30 ? "Wary" : "Distrustful");
  }

  private drawStats(e: PartyEntry, x: number) {
    const d = this.data, cr = e.creature;
    const stats = calcStats(d, cr, e.formId);
    const base = (d.getSpecies(e.formId) ?? d.getSpecies(cr.speciesId)).baseStats;
    const nat = cr.shadow ? undefined : d.natures.get(cr.mintNature ?? cr.nature);
    const c = g();
    text("Stat", x, 58, "#5a6478", 10, "left", "bold");
    text("Value", x + 104, 58, "#5a6478", 10, "right", "bold");
    text("Base", x + 114, 58, "#5a6478", 10, "left", "bold");
    text("IV", x + 232, 58, "#5a6478", 10, "right", "bold");
    text("EV", x + 266, 58, "#5a6478", 10, "right", "bold");
    STAT_KEYS.forEach((k, i) => {
      const y = 78 + i * 22;
      if (i % 2 === 0) { c.fillStyle = "rgba(44,58,79,0.06)"; c.fillRect(x - 6, y - 14, 284, 20); }
      const up = nat?.plus === k && nat.minus !== k, dn = nat?.minus === k && nat.plus !== k;
      text(STAT_LABEL[k] + (up ? " ▲" : dn ? " ▼" : ""), x, y, up ? "#c8382a" : dn ? "#2a5ac8" : PAL.ink, 12, "left", "bold");
      text(k === "hp" ? `${e.hp}/${stats.hp}` : String(stats[k]), x + 104, y, PAL.ink, 12, "right");
      const b = base[k] ?? 0;
      fillRound(x + 114, y - 9, 60, 7, 3, "#d9d3c4");
      fillRound(x + 114, y - 9, Math.max(3, Math.min(60, (b / 180) * 60)), 7, 3, b >= 100 ? "#3cb46e" : b >= 70 ? "#e0b43a" : "#e06a4a");
      text(String(b), x + 178, y - 2, "#5a6478", 9);
      text(String(cr.ivs[k]), x + 232, y, cr.ivs[k] === 31 ? "#c8382a" : PAL.ink, 12, "right");
      text(String(cr.evs[k]), x + 266, y, PAL.ink, 12, "right");
    });
    const evTotal = STAT_KEYS.reduce((s, k) => s + cr.evs[k], 0), bst = STAT_KEYS.reduce((s, k) => s + (base[k] ?? 0), 0);
    text(`Base total ${bst}`, x, 216, "#5a6478", 11);
    text(`EV total ${evTotal} / 510`, x + 266, 216, "#5a6478", 11, "right");
    const ab = d.abilities.get(cr.ability);
    text(`Ability: ${ab?.name ?? cr.ability}`, x, 240, PAL.ink, 12, "left", "bold");
    if (ab?.description) wrap(ab.description, 270, 11).slice(0, 3).forEach((l, i) => text(l, x, 256 + i * 14, "#5a6478", 11));
  }

  private drawMoves(e: PartyEntry, x: number, pw: number) {
    const d = this.data, cr = e.creature;
    const c = g();
    cr.moves.forEach((m, i) => {
      const mv = d.moves.get(m.id);
      const y = 48 + i * 34, sel = this.moveCursor === i, picked = this.movePicked === i;
      // the first click looks at a move, later clicks pick it up and drop it (reorder)
      hit(x - 6, y, pw - 20, 30, () => { if (this.moveCursor === null) this.moveCursor = i; else { this.moveCursor = i; this.key("z"); } }, () => { if (this.moveCursor !== null) this.moveCursor = i; });
      fillRound(x - 6, y, pw - 20, 30, 7, picked ? "#ffe3b0" : sel ? "#fff" : "rgba(44,58,79,0.07)");
      if (sel || picked) { roundRect(x - 6.5, y - 0.5, pw - 19, 31, 7); c.strokeStyle = picked ? "#e08a1a" : PAL.frame; c.lineWidth = 1.5; c.stroke(); }
      if (sel) cursorArrow(x - 2, y + 15);
      typeBadge(cr.moveTypes?.[m.id] ?? mv?.type ?? "Normal", x + 8, y + 9, 50);
      text(mv?.name ?? m.id, x + 66, y + 20, PAL.ink, 13, "left", "bold");
      text(`PP ${ppText({ ...m, unlimited: mv?.unlimited })}`, x + pw - 38, y + 20, m.pp === 0 ? "#c8382a" : PAL.ink, 12, "right");
    });
    const mi = this.moveCursor ?? -1, sm = cr.moves[mi];
    if (sm) {
      const mv = d.moves.get(sm.id);
      const y = 190;
      c.fillStyle = "rgba(44,58,79,0.15)"; c.fillRect(x - 6, y - 8, pw - 20, 1);
      const cat = mv?.category === "physical" ? ["PHYSICAL", "#e8603a"] : mv?.category === "special" ? ["SPECIAL", "#5a7ae8"] : ["STATUS", "#8a8aa0"];
      fillRound(x, y, 66, 14, 4, cat[1]); outlined(cat[0], x + 33, y + 11, "#fff", 9, "center");
      text(`Power ${mv?.power || "—"}`, x + 80, y + 11, PAL.ink, 11, "left", "bold");
      text(`Accuracy ${mv?.accuracy ?? "—"}`, x + 160, y + 11, PAL.ink, 11, "left", "bold");
      wrap(mv?.description || "No description.", pw - 40, 11).slice(0, 5).forEach((l, i) => text(l, x, y + 32 + i * 14, "#3a4458", 11));
      text(this.canReorderMoves ? (this.movePicked === null ? "A: pick up to reorder   X: back" : "A: swap here   X: cancel") : "X: back", x, H - 16, "#5a6478", 10);
    } else text("Press A to look at a move.", x, 200, "#5a6478", 11);
  }
}
