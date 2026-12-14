import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import { deserializeSave, serializeSave, SaveError } from "../src/overworld/save";
import { runScript, type ScriptRequest } from "../src/overworld/script";
import { Overworld } from "../src/overworld/overworld";
import { ScriptedRng } from "../src/core/rng";
import { expForLevel, gainExp } from "../src/core/creature";
import { fixtureData, mon } from "./helpers";

describe("save / load integrity", async () => {
  const data = await fixtureData();
  const populated = () => {
    const s = GameState.fresh(data);
    s.setSwitch("intro-done", true);
    s.setVar("coins", 42);
    s.addRep("wardens", 15);
    s.addRep("drifters", -5);
    s.unlockFastTravel("emberrest-pad");
    s.setPuzzle("grove-gate", "open");
    s.addItem("potion", 3);
    s.addCreature(mon(data, "1", 7));
    s.addCreature(mon(data, "4", 9, { item: "stone-crystal" }));
    s.d.party[0].hp = 3;
    s.d.party[1].status = "brn";
    s.d.position = { map: "route-1", x: 3, y: 4, facing: "left" };
    return s;
  };

  it("round-trips every field exactly", () => {
    const s = populated();
    const back = deserializeSave(serializeSave(s));
    expect(back.d).toEqual(s.d);
    expect(back.getRep("wardens")).toBe(15);
    expect(back.hasFastTravel("emberrest-pad")).toBe(true);
    expect(back.d.party[1].item).toBe("stone-crystal");
  });

  it("is stable across repeated save/load cycles", () => {
    let s = populated();
    const first = JSON.parse(serializeSave(s)).payload;
    for (let i = 0; i < 3; i++) s = deserializeSave(serializeSave(s));
    expect(JSON.parse(serializeSave(s)).payload).toBe(first);
  });

  it("rejects tampered, truncated and foreign files", () => {
    const text = serializeSave(populated());
    const env = JSON.parse(text);
    env.payload = env.payload.replace('"coins":42', '"coins":9999');
    expect(() => deserializeSave(JSON.stringify(env))).toThrow(SaveError);
    expect(() => deserializeSave(text.slice(0, text.length / 2))).toThrow(SaveError);
    expect(() => deserializeSave('{"hello":1}')).toThrow(SaveError);
  });

  it("rejects saves from a newer build", () => {
    const env = JSON.parse(serializeSave(populated()));
    env.version = 999;
    expect(() => deserializeSave(JSON.stringify(env))).toThrow(/newer/);
  });
});

describe("event scripts, flags, reputation, chapters", async () => {
  const data = await fixtureData();
  const drive = (gen: Generator<ScriptRequest, any, any>, answers: { choice?: number; battle?: boolean }) => {
    const seen: ScriptRequest[] = [];
    let r = gen.next();
    while (!r.done) {
      seen.push(r.value);
      const v = r.value.kind === "choice" ? answers.choice : r.value.kind === "battle" ? answers.battle : undefined;
      r = gen.next(v);
    }
    return { seen, result: r.value };
  };
  const npc = (map: string, id: string) => data.getMap(map).npcs.find((n) => n.id === id)!;

  it("dialogue choices set reputation and switches", () => {
    const s = GameState.fresh(data);
    const { seen } = drive(runScript(npc("town-1", "elder").script, s, data), { choice: 0 });
    expect(seen.some((r) => r.kind === "choice")).toBe(true);
    expect(s.getRep("wardens")).toBeGreaterThan(0);
    expect(s.getSwitch("sided-wardens")).toBe(true);
    const s2 = GameState.fresh(data);
    drive(runScript(npc("town-1", "elder").script, s2, data), { choice: 2 });
    expect(s2.getVar("elder-refusals")).toBe(1);
    expect(s2.getRep("wardens")).toBe(0);
  });

  it("trainer battles set win switches; a loss aborts the rest of the script", () => {
    const s = GameState.fresh(data);
    drive(runScript(npc("route-1", "warden").script, s, data), { battle: false });
    expect(s.getSwitch("beat-warden")).toBe(false);
    expect(s.d.chapter).toBe(1);
    const { result } = drive(runScript(npc("route-1", "warden").script, s, data), { battle: true });
    expect(result).toBe("done");
    expect(s.getSwitch("beat-warden")).toBe(true);
    expect(s.d.chapter).toBe(2);
  });

  it("chapter level caps come from progression data and gate experience", () => {
    const s = GameState.fresh(data);
    const cap = s.levelCap(data);
    expect(cap).toBe(data.progression.chapters[0].levelCap);
    expect(s.setChapter(data, 2)).toBe(false); // unlock switch not set
    const c = mon(data, "1", cap - 1);
    gainExp(data, c, 10_000_000, cap);
    expect(c.level).toBe(cap);
    expect(c.exp).toBe(expForLevel(cap));
    s.setSwitch(data.progression.chapters[1].unlockSwitch!, true);
    expect(s.setChapter(data, 2)).toBe(true);
    expect(s.levelCap(data)).toBe(data.progression.chapters[1].levelCap);
  });
});

describe("overworld movement, warps, encounters, puzzles, fast travel", async () => {
  const data = await fixtureData();

  it("walls block, warps connect maps", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    s.d.position = { map: "town-1", x: 1, y: 1, facing: "down" };
    expect(ow.step("up").kind).toBe("blocked");
    s.d.position = { map: "town-1", x: 6, y: 8, facing: "down" };
    const r = ow.step("down");
    expect(r).toEqual({ kind: "warped", map: "route-1" });
    expect(s.d.position.map).toBe("route-1");
  });

  it("tall grass rolls encounters from the map's table", () => {
    const s = GameState.fresh(data);
    s.d.position = { map: "route-1", x: 1, y: 3, facing: "up" }; // (1,2) is grass
    const ow = new Overworld(data, s, new ScriptedRng([0.0, 0.0, 0.0, 0.0]));
    const r = ow.step("up");
    expect(r.kind).toBe("encounter");
    if (r.kind === "encounter") {
      const entry = data.getMap("route-1").encounters!.table[0];
      expect(r.wild.speciesId).toBe(String(entry.speciesId));
      expect(r.wild.level).toBeGreaterThanOrEqual(entry.minLevel);
    }
    const ow2 = new Overworld(data, s, new ScriptedRng([], 0.99));
    s.d.position = { map: "route-1", x: 1, y: 3, facing: "up" };
    expect(ow2.step("up").kind).toBe("moved");
  });

  it("puzzle state controls NPC visibility; fast travel unlocks by stepping on the node", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("route-1", 1, 8);
    expect(ow.visibleNpcs().some((n) => n.id === "warden")).toBe(false);
    s.setPuzzle("grove-gate", "open");
    expect(ow.visibleNpcs().some((n) => n.id === "warden")).toBe(true);

    ow.warpTo("town-1", 7, 5);
    const r = ow.step("right");
    expect(r).toEqual({ kind: "moved", fastTravelUnlocked: "emberrest-pad" });
    ow.warpTo("route-1", 1, 8);
    expect(ow.fastTravel("emberrest-pad")).toBe(true);
    expect(s.d.position.map).toBe("town-1");
  });
});
