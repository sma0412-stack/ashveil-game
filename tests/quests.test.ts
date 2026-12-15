import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import { questLog, questStatus } from "../src/overworld/quests";
import type { QuestDef } from "../src/core/types";
import { fixtureData } from "./helpers";

// Invented quests over invented switches: the log logic alone.
describe("quest log", async () => {
  const data = await fixtureData();
  const main: QuestDef = { id: "q-main", kind: "main", title: "Main", steps: [
    { text: "first", doneIf: { switch: "a" } },
    { text: "second", doneIf: { switch: "b" } },
  ] };
  const side: QuestDef = { id: "q-side", kind: "side", title: "Side", startIf: { switch: "side-start" }, steps: [
    { text: "only", doneIf: { var: "count", op: ">=", value: 3 } },
  ] };
  data.quests = [main, side];

  it("a quest with no start condition is active from the beginning, with its first step next", () => {
    const s = GameState.fresh(data);
    expect(questStatus(main, s)).toMatchObject({ state: "active", next: 0, done: [false, false] });
    expect(questStatus(side, s).state).toBe("hidden");
  });

  it("the next step is the first one not done, and all steps done completes it", () => {
    const s = GameState.fresh(data);
    s.setSwitch("a", true);
    expect(questStatus(main, s)).toMatchObject({ state: "active", next: 1 });
    s.setSwitch("b", true);
    expect(questStatus(main, s)).toMatchObject({ state: "complete", next: -1 });
    // done out of order still counts; the earliest undone step is what the log asks for
    const t = GameState.fresh(data);
    t.setSwitch("b", true);
    expect(questStatus(main, t)).toMatchObject({ state: "active", next: 0, done: [false, true] });
  });

  it("a quest starts when its start condition holds, or as soon as any step is done", () => {
    const s = GameState.fresh(data);
    s.setSwitch("side-start", true);
    expect(questStatus(side, s).state).toBe("active");
    const t = GameState.fresh(data);
    t.setVar("count", 3);
    expect(questStatus(side, t).state).toBe("complete");
  });

  it("the log splits main and side into in progress and completed", () => {
    const s = GameState.fresh(data);
    s.setSwitch("a", true); s.setSwitch("b", true); s.setSwitch("side-start", true);
    const log = questLog(data, s);
    expect(log.mainDone.map((x) => x.quest.id)).toEqual(["q-main"]);
    expect(log.mainActive).toEqual([]);
    expect(log.sideActive.map((x) => x.quest.id)).toEqual(["q-side"]);
    expect(log.sideDone).toEqual([]);
  });
});
