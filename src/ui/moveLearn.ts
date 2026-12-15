import type { GameData } from "../core/data";
import type { Id } from "../core/types";
import { type Creature, displayName, replaceMove } from "../core/creature";
import type { SpriteCache } from "../render/sprites";
import { g, W, H, PAL, text, outlined, fillRound, roundRect, vgrad, typeBadge, typeColor, cursorArrow, wrap, panel } from "./gfx";
import { pickHit } from "./pointer";
import { shade } from "./battleScene";
import type { Screen } from "./party";

const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";
const up = (k: string) => k === "ArrowUp" || k === "w", down = (k: string) => k === "ArrowDown" || k === "s";

/** What happened: the move forgotten (by name) to make room, or null when the new move was not learned. */
export type LearnResult = { learned: true; forgot: string } | { learned: false };

/** The lines the games print after the choice. */
export function learnLines(data: GameData, c: Creature, move: Id, r: LearnResult): string[] {
  const who = displayName(data, c), mv = data.getMove(move).name;
  return r.learned
    ? ["1, 2, and... ... ... Poof!", `${who} forgot how to use ${r.forgot}.`, `And... ${who} learned ${mv}!`]
    : [`${who} did not learn ${mv}.`];
}

/**
 * A creature that knows four moves wants a fifth, as in the mainline games: first "Forget a move
 * to make room?", then a list of the four moves and the new one with their details. Picking an old
 * move replaces it; picking the new one, or backing out, asks "Stop trying to teach it?".
 * Used mid-battle right after the level-up line, and in the field (evolution, items).
 */
export class MoveLearnScreen implements Screen {
  private step: "ask" | "pick" | "stop" = "ask";
  private yes = 0;      // 0 = Yes, 1 = No on the two questions
  private cursor = 0;   // 0..3 the known moves, 4 the new one
  constructor(private data: GameData, private sprites: SpriteCache, private c: Creature, private move: Id,
    private onDone: (r: LearnResult) => void) {}

  key(k: string) {
    if (this.step === "pick") {
      if (up(k)) this.cursor = (this.cursor + 4) % 5;
      if (down(k)) this.cursor = (this.cursor + 1) % 5;
      if (isBack(k) || (isOk(k) && this.cursor === 4)) { this.step = "stop"; this.yes = 0; return; }
      if (isOk(k)) {
        const old = this.data.getMove(this.c.moves[this.cursor].id).name;
        if (replaceMove(this.data, this.c, this.cursor, this.move)) this.onDone({ learned: true, forgot: old });
      }
      return;
    }
    if (up(k) || down(k) || k === "ArrowLeft" || k === "ArrowRight" || k === "a" || k === "d") this.yes = 1 - this.yes;
    const no = isBack(k) || (isOk(k) && this.yes === 1);
    if (this.step === "ask") {
      if (no) { this.step = "stop"; this.yes = 0; }
      else if (isOk(k)) { this.step = "pick"; this.cursor = 0; }
    } else { // stop trying?
      if (no) { this.step = "ask"; this.yes = 0; }
      else if (isOk(k)) this.onDone({ learned: false });
    }
  }

  draw() {
    const c = g(), d = this.data, cr = this.c, who = displayName(d, cr), mv = d.getMove(this.move);
    const sp = d.getSpecies(cr.speciesId), col = typeColor(sp.types[0] ?? "Normal");
    c.fillStyle = vgrad(0, H, [[0, shade(col, -0.35)], [1, shade(col, -0.65)]]); c.fillRect(0, 0, W, H);
    // the creature on the left
    outlined(who, 14, 26, "#fff", 15);
    outlined(`Lv${cr.level}`, 14, 44, PAL.accent, 12);
    c.fillStyle = "rgba(255,255,255,0.15)"; c.beginPath(); c.ellipse(88, 196, 62, 12, 0, 0, Math.PI * 2); c.fill();
    this.sprites.drawStanding(c, cr.speciesId, "front", 88, 196, 110, { gender: cr.gender });
    sp.types.forEach((t, i) => typeBadge(t, 22 + i * 56, 214, 50));

    // the moves on the right: the four it knows, then the new one
    const x = 186, w = W - x - 10;
    fillRound(x - 8, 8, w + 8, H - 16, 10, "#fbf8ef");
    text(this.step === "pick" ? "Forget which move?" : "Moves", x + 4, 28, PAL.ink, 13, "left", "bold");
    const rows = [...cr.moves.map((m) => ({ id: m.id, pp: `${m.pp}/${m.maxPp}`, isNew: false })), { id: this.move, pp: `${mv.pp}/${mv.pp}`, isNew: true }];
    rows.forEach((r, i) => {
      const m = d.getMove(r.id), y = 38 + i * 31 + (r.isNew ? 6 : 0), sel = this.step === "pick" && this.cursor === i;
      if (this.step === "pick") pickHit(x, y, w - 8, 27, i, (j) => (this.cursor = j), () => this.key("z"));
      fillRound(x, y, w - 8, 27, 7, r.isNew ? "#fff1c8" : sel ? "#fff" : "rgba(44,58,79,0.06)");
      if (sel) { roundRect(x - 0.5, y - 0.5, w - 7, 28, 7); c.strokeStyle = PAL.frame; c.lineWidth = 1.5; c.stroke(); cursorArrow(x + 2, y + 13); }
      typeBadge(cr.moveTypes?.[r.id] ?? m.type, x + 12, y + 7, 48);
      text(m.name, x + 68, y + 18, PAL.ink, 12, "left", "bold");
      if (r.isNew) outlined("NEW", x + w - 74, y + 18, "#e08a1a", 10, "right");
      text(`PP ${r.pp}`, x + w - 16, y + 18, PAL.ink, 11, "right");
    });
    // details of the move under the cursor (the new move while asking)
    const shown = d.getMove(this.step === "pick" ? rows[this.cursor].id : this.move);
    const dy = 208;
    const cat = shown.category === "physical" ? ["PHYSICAL", "#e8603a"] : shown.category === "special" ? ["SPECIAL", "#5a7ae8"] : ["STATUS", "#8a8aa0"];
    fillRound(x + 4, dy, 66, 14, 4, cat[1]); outlined(cat[0], x + 37, dy + 11, "#fff", 9, "center");
    text(`Power ${shown.power || "—"}`, x + 82, dy + 11, PAL.ink, 11, "left", "bold");
    text(`Accuracy ${shown.accuracy ?? "—"}`, x + 162, dy + 11, PAL.ink, 11, "left", "bold");
    wrap(shown.description || "No description.", w - 20, 11).slice(0, 3).forEach((l, i) => text(l, x + 4, dy + 30 + i * 14, "#3a4458", 11));

    // the question box along the bottom of the left column
    if (this.step !== "pick") {
      const q = this.step === "ask"
        ? `${who} wants to learn ${mv.name}, but already knows four moves. Forget a move to make room?`
        : `Stop trying to teach ${mv.name}?`;
      panel(6, 230, 172, 84);
      wrap(q, 152, 10).slice(0, 4).forEach((l, i) => text(l, 16, 246 + i * 12, PAL.ink, 10));
      ["Yes", "No"].forEach((o, i) => {
        const ox = 40 + i * 70;
        pickHit(ox - 18, 288, 62, 22, i, (j) => (this.yes = j), () => this.key("z"));
        if (this.yes === i) cursorArrow(ox - 10, 300);
        text(o, ox, 304, PAL.ink, 12, "left", "bold");
      });
    } else outlined("A: forget it   X: give up", 14, 306, PAL.textDim, 9);
  }
}
