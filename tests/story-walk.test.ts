import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { walkStory } from "../tools/story-walker.mts";

// The real story, walked from the first step to the last chapter that is built (battles count as won).
describe("the story from start to end", async () => {
  const data = await loadGameDataFromDir("data");
  const walk = walkStory(data);
  it("everybody can be met, every scene plays, every quest can be finished", () => {
    expect({ npcs: walk.missedNpcs, scenes: walk.missedTriggers, quests: walk.openQuests, problems: walk.problems }).toEqual({ npcs: [], scenes: [], quests: [], problems: [] });
  });
  it("it leads to the last chapter that is built", () => {
    let last = 1;
    JSON.stringify(data.world, (k, v) => { if (v?.cmd === "setChapter") last = Math.max(last, v.chapter); return v; });
    expect(walk.chapter).toBe(last);
  });
});
