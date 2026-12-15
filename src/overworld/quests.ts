import type { GameData } from "../core/data";
import type { QuestDef } from "../core/types";
import type { GameState } from "./gameState";

export interface QuestStatus {
  quest: QuestDef;
  /** Which steps are done, in step order. */
  done: boolean[];
  /** The step to show as "next": the first one not done, or -1 when the quest is complete. */
  next: number;
  state: "hidden" | "active" | "complete";
}

/** Works out every quest's state from the game state alone; nothing about quests is saved. */
export function questStatus(q: QuestDef, state: GameState): QuestStatus {
  const done = q.steps.map((s) => state.check(s.doneIf));
  const next = done.indexOf(false);
  const started = (q.startIf ? state.check(q.startIf) : true) || done.some(Boolean);
  const st = next < 0 ? "complete" : started ? "active" : "hidden";
  return { quest: q, done, next, state: st };
}

/** The four lists of the quest log: main and side, each split into in progress and completed. */
export function questLog(data: GameData, state: GameState) {
  const all = data.quests.map((q) => questStatus(q, state));
  const pick = (kind: "main" | "side", st: "active" | "complete") => all.filter((s) => s.quest.kind === kind && s.state === st);
  return { mainActive: pick("main", "active"), mainDone: pick("main", "complete"), sideActive: pick("side", "active"), sideDone: pick("side", "complete") };
}
