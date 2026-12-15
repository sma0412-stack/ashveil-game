import type { GameData } from "../core/data";
import type { Id } from "../core/types";
import { GameState } from "../overworld/gameState";
import { g, W, H, PAL, text, outlined, fillRound, panel, darkPanel, cursorArrow, wrap, vgrad } from "./gfx";
import { hit, pickHit } from "./pointer";
import type { Screen } from "./party";

const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";
const up = (k: string) => k === "ArrowUp" || k === "w", down = (k: string) => k === "ArrowDown" || k === "s";
const left = (k: string) => k === "ArrowLeft" || k === "a", right = (k: string) => k === "ArrowRight" || k === "d";

/**
 * A shop from progression.json: Buy (the stock unlocked so far), Sell (anything with a price, for
 * half), Leave. Choosing an item asks how many, showing the total, as in the mainline marts.
 */
export class ShopScreen implements Screen {
  overField = true;
  private page: "top" | "buy" | "sell" = "top";
  private top = 0;
  private cursor = 0;
  private qty: { id: Id; n: number } | null = null;
  private note = "";
  constructor(private data: GameData, private state: GameState, private shopId: Id, private onClose: () => void) {}

  private stock(): Id[] { return this.state.shopStock(this.data, this.shopId); }
  private sellable(): Id[] { return Object.keys(this.state.d.bag).filter((id) => this.state.d.bag[id] > 0 && GameState.sellPrice(this.data, id) > 0); }
  private rows(): Id[] { return this.page === "buy" ? this.stock() : this.sellable(); }
  private each(id: Id) { return this.page === "buy" ? this.data.items.get(id)?.price ?? 0 : GameState.sellPrice(this.data, id); }
  private maxQty(id: Id) {
    if (this.page === "sell") return this.state.d.bag[id] ?? 0;
    const p = this.each(id);
    return p > 0 ? Math.max(0, Math.min(99, Math.floor(this.state.d.money / p))) : 0;
  }

  key(k: string) {
    if (this.qty) {
      const mx = this.maxQty(this.qty.id);
      if (right(k)) this.qty.n = this.qty.n >= mx ? 1 : this.qty.n + 1;
      if (left(k)) this.qty.n = this.qty.n <= 1 ? mx : this.qty.n - 1;
      if (up(k)) this.qty.n = Math.min(mx, this.qty.n + 10);
      if (down(k)) this.qty.n = Math.max(1, this.qty.n - 10);
      if (isBack(k)) this.qty = null;
      else if (isOk(k)) {
        const { id, n } = this.qty;
        const name = this.data.items.get(id)?.name ?? id;
        const err = this.page === "buy" ? this.state.buy(this.data, id, n) : this.state.sell(this.data, id, n);
        this.note = err ?? (this.page === "buy" ? `Bought ${n} ${name}.` : `Sold ${n} ${name} for ${n * this.each(id)}.`);
        this.qty = null;
        if (this.page === "sell") this.cursor = Math.min(this.cursor, Math.max(0, this.sellable().length - 1));
      }
      return;
    }
    if (this.page === "top") {
      if (up(k)) this.top = (this.top + 2) % 3;
      if (down(k)) this.top = (this.top + 1) % 3;
      if (isBack(k)) this.onClose();
      else if (isOk(k)) {
        if (this.top === 2) this.onClose();
        else { this.page = this.top === 0 ? "buy" : "sell"; this.cursor = 0; this.note = ""; }
      }
      return;
    }
    const rows = this.rows(), n = rows.length;
    if (up(k) && n) this.cursor = (this.cursor - 1 + n) % n;
    if (down(k) && n) this.cursor = (this.cursor + 1) % n;
    if (isBack(k)) { this.page = "top"; this.note = ""; return; }
    if (isOk(k) && n) {
      const id = rows[this.cursor];
      if (this.maxQty(id) <= 0) { this.note = this.page === "buy" ? "You don't have enough money." : "You don't have any."; return; }
      this.qty = { id, n: 1 };
    }
  }

  draw() {
    const c = g(), d = this.data;
    c.fillStyle = "rgba(8,12,20,0.35)"; c.fillRect(0, 0, W, H);
    const shopName = d.progression.shops?.[this.shopId]?.name ?? "Shop";
    // money tag, top left
    fillRound(10, 10, 150, 26, 7, "#0d1320");
    fillRound(12, 12, 146, 22, 6, vgrad(12, 34, [[0, "#ffe08a"], [1, "#d6a83a"]]));
    text(`Money  ${this.state.d.money}`, 22, 28, PAL.ink, 12, "left", "bold");
    if (this.page === "top") {
      panel(W - 150, 10, 140, 82);
      ["Buy", "Sell", "Leave"].forEach((s, i) => {
        pickHit(W - 146, 20 + i * 22, 132, 22, i, (j) => (this.top = j), () => this.key("z"));
        if (i === this.top) cursorArrow(W - 136, 30 + i * 22);
        text(s, W - 124, 34 + i * 22, PAL.ink, 13, "left", i === this.top ? "bold" : "normal");
      });
      darkPanel(6, H - 64, W - 12, 58);
      outlined(`${shopName}: "Anything catch your eye?"`, 22, H - 32, PAL.text, 13, "left", "normal");
      return;
    }
    // item list on the right, description underneath, as in the mainline marts
    const rows = this.rows();
    const lx = 176, lw = W - lx - 10, rowH = 20, visible = 9;
    panel(lx, 10, lw, 26 + visible * rowH);
    outlined(this.page === "buy" ? shopName : "Sell", lx + 14, 30, PAL.accent, 12);
    const first = Math.max(0, Math.min(this.cursor - 4, rows.length - visible));
    if (!rows.length) text(this.page === "buy" ? "Nothing for sale." : "Nothing the trader will buy.", lx + 20, 56, PAL.ink, 12);
    rows.slice(first, first + visible).forEach((id, i) => {
      const idx = first + i, y = 54 + i * rowH, sel = idx === this.cursor;
      if (!this.qty) pickHit(lx + 6, y - 14, lw - 12, rowH, idx, (j) => (this.cursor = j), () => this.key("z"));
      if (sel) { fillRound(lx + 8, y - 13, lw - 16, rowH - 2, 4, "rgba(255,207,74,0.35)"); cursorArrow(lx + 16, y - 4); }
      text(d.items.get(id)?.name ?? id, lx + 28, y, PAL.ink, 12, "left", sel ? "bold" : "normal");
      const right = this.page === "buy" ? `${this.each(id)}` : `x${this.state.d.bag[id]}   ${this.each(id)}`;
      text(right, lx + lw - 16, y, PAL.ink, 12, "right");
    });
    if (first > 0) text("▲", lx + lw - 14, 22, "#a33", 9);
    if (first + visible < rows.length) text("▼", lx + lw - 14, 26 + visible * rowH, "#a33", 9);
    // in-bag count on the left
    const id = rows[this.cursor];
    if (id) {
      panel(10, 44, 156, 40);
      text(`In bag: ${this.state.d.bag[id] ?? 0}`, 22, 68, PAL.ink, 12, "left", "bold");
    }
    darkPanel(6, H - 74, W - 12, 68);
    const msg = this.note || (id ? d.items.get(id)?.description ?? "" : "");
    wrap(msg, W - 60, 12).slice(0, 3).forEach((l, i) => outlined(l, 22, H - 48 + i * 16, PAL.text, 12, "left", "normal"));
    if (this.qty) {
      const q = this.qty, total = q.n * this.each(q.id);
      const bx = 10, by = 144;
      panel(bx, by - 52, 156, 52);
      text(`x ${String(q.n).padStart(2, "0")}`, bx + 18, by - 22, PAL.ink, 15, "left", "bold");
      text(`${total}`, bx + 142, by - 22, PAL.ink, 14, "right", "bold");
      text("◀▶ ±1  ▲▼ ±10", bx + 78, by - 8, "#5a6478", 9, "center");
      // pointer: − and + beside the number, OK below
      const btn = (label: string, x: number, y: number, w: number, k: string) => {
        fillRound(x, y, w, 20, 5, "#2c3a4f"); outlined(label, x + w / 2, y + 14, "#fff", 11, "center"); hit(x, y, w, 20, () => this.key(k));
      };
      btn("−10", bx, by + 6, 34, "ArrowDown"); btn("−1", bx + 38, by + 6, 34, "ArrowLeft");
      btn("+1", bx + 84, by + 6, 34, "ArrowRight"); btn("+10", bx + 122, by + 6, 34, "ArrowUp");
      btn(this.page === "buy" ? "Buy" : "Sell", bx, by + 30, 156, "z");
    }
  }
}
