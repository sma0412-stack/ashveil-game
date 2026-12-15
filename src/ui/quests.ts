/**
 * The quest log: four tabs. "Main" and "Side" each have a "Next" tab (quests in progress, with the
 * step to do now) and a "Done" tab (every quest you have made progress on, with the steps finished).
 * The list is worked out from the game state each time it is drawn (src/overworld/quests.ts).
 */
import type { GameData } from "../core/data";
import type { GameState } from "../overworld/gameState";
import { questLog, questStatus, type QuestStatus } from "../overworld/quests";
import type { Screen } from "./party";
import { H, PAL, W, fillRound, g, outlined, panel, text, vgrad, wrap, cursorArrow } from "./gfx";
import { hit } from "./pointer";

const TABS = ["Main · Next", "Main · Done", "Side · Next", "Side · Done"];
const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace" || k === "m";
const up = (k: string) => k === "ArrowUp" || k === "w", down = (k: string) => k === "ArrowDown" || k === "s";
const left = (k: string) => k === "ArrowLeft" || k === "a", right = (k: string) => k === "ArrowRight" || k === "d";
const ROWS = 7;

export class QuestScreen implements Screen {
  tab = 0;
  cursor = 0;
  constructor(private data: GameData, private state: GameState, private onClose: () => void) {}

  /** The quests on the current tab. */
  entries(): QuestStatus[] {
    const log = questLog(this.data, this.state);
    const progressed = (kind: "main" | "side") => this.data.quests.map((q) => questStatus(q, this.state)).filter((s) => s.quest.kind === kind && s.done.some(Boolean));
    switch (this.tab) {
      case 0: return log.mainActive;
      case 1: return progressed("main");
      case 2: return log.sideActive;
      default: return progressed("side");
    }
  }

  key(k: string) {
    if (isBack(k)) { this.onClose(); return; }
    if (left(k)) { this.tab = (this.tab + TABS.length - 1) % TABS.length; this.cursor = 0; }
    if (right(k)) { this.tab = (this.tab + 1) % TABS.length; this.cursor = 0; }
    const n = this.entries().length;
    if (n && up(k)) this.cursor = (this.cursor + n - 1) % n;
    if (n && down(k)) this.cursor = (this.cursor + 1) % n;
    if (isOk(k) && n) this.cursor = (this.cursor + 1) % n;
  }

  draw() {
    const c = g();
    c.fillStyle = vgrad(0, H, [[0, "#2b3a4c"], [1, "#16202c"]]); c.fillRect(0, 0, W, H);
    // tabs
    TABS.forEach((t, i) => {
      const tx = 8 + i * 117, sel = i === this.tab;
      hit(tx, 8, 113, 24, () => { this.tab = i; this.cursor = 0; });
      fillRound(tx, 8, 113, 24, 7, sel ? "#fff6dc" : "rgba(255,255,255,0.14)");
      text(t, tx + 56, 25, sel ? PAL.ink : "#e8eef8", 11, "center", "bold");
    });
    const list = this.entries();
    if (this.cursor >= list.length) this.cursor = Math.max(0, list.length - 1);
    const done = this.tab % 2 === 1;
    // left: quest titles
    panel(8, 40, 176, H - 64);
    if (!list.length) {
      const msg = done ? "Nothing finished here yet." : this.tab === 0 ? "No main quest right now. The next chapter is not in this build yet." : "No side quests in progress. People around the mountain may need a hand.";
      wrap(msg, 150, 11).forEach((l, i) => text(l, 20, 64 + i * 15, "#5a6478", 11));
    }
    const first = Math.max(0, Math.min(this.cursor - Math.floor(ROWS / 2), list.length - ROWS));
    list.slice(first, first + ROWS).forEach((s, j) => {
      const i = first + j, y = 48 + j * 36, sel = i === this.cursor;
      hit(12, y, 168, 34, () => (this.cursor = i));
      if (sel) fillRound(12, y, 168, 34, 6, "rgba(255,207,74,0.28)");
      if (sel) cursorArrow(16, y + 13, PAL.ink);
      const t = wrap(s.quest.title, 140, 11);
      text(t[0], 28, y + 14, PAL.ink, 11, "left", "bold");
      if (t[1]) text(t[1], 28, y + 27, PAL.ink, 11, "left", "bold");
      else text(s.state === "complete" ? "Complete" : `${s.done.filter(Boolean).length}/${s.done.length} steps`, 28, y + 27, "#5a6478", 10);
    });
    if (first > 0) text("▲", 170, 52, "#a33", 10);
    if (first + ROWS < list.length) text("▼", 170, H - 30, "#a33", 10);
    // right: the selected quest
    const px = 192, pw = W - px - 8;
    panel(px, 40, pw, H - 64);
    const s = list[this.cursor];
    if (s) {
      let y = 62;
      for (const l of wrap(s.quest.title, pw - 28, 13)) { text(l, px + 14, y, PAL.ink, 13, "left", "bold"); y += 16; }
      if (s.quest.summary) for (const l of wrap(s.quest.summary, pw - 28, 10)) { text(l, px + 14, y, "#5a6478", 10); y += 13; }
      y += 8;
      if (!done && s.next >= 0) {
        // the step to do now, set apart
        fillRound(px + 10, y - 4, pw - 20, 18 + wrap(s.quest.steps[s.next].text, pw - 44, 12).length * 15, 6, "#fff1c2");
        text("NEXT", px + 18, y + 10, "#a0601a", 9, "left", "bold");
        y += 14;
        for (const l of wrap(s.quest.steps[s.next].text, pw - 44, 12)) { text(l, px + 22, y + 9, PAL.ink, 12); y += 15; }
        y += 14;
      }
      // finished steps, ticked; steps still to come stay hidden, so the log never spoils the story
      s.quest.steps.forEach((st, i) => {
        if (y > H - 40) return;
        const isDone = s.done[i];
        if (!isDone) return;
        const lines = wrap(st.text, pw - 48, 11);
        text(isDone ? "✓" : "·", px + 18, y + 9, isDone ? "#2f8f4f" : "#8a93a3", 12, "left", "bold");
        lines.forEach((l, k) => text(l, px + 34, y + 9 + k * 13, isDone ? "#3c4658" : "#8a93a3", 11));
        y += lines.length * 13 + 6;
      });
    }
    outlined("◀ ▶ tabs   ▲ ▼ quest   X back", 12, H - 8, PAL.textDim, 9);
  }
}
