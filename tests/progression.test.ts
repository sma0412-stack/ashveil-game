import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { FactionDef, ProgressionFile } from "../src/core/types";
import { GameState } from "../src/overworld/gameState";
import { Overworld } from "../src/overworld/overworld";
import { runScript } from "../src/overworld/script";
import { FIXTURE_DIR, mon } from "./helpers";

// Factions, tiers and waystones here are invented for the tests and added to a fresh copy of the fixtures.
const tiers = [{ id: "low", name: "Low", min: -10 }, { id: "mid", name: "Mid", min: 0 }, { id: "high", name: "High", min: 5 }];
const factions: FactionDef[] = [
  { id: "alpha", name: "Alpha", min: -10, max: 10, tiers, opposes: { faction: "beta", ratio: 0.5 } },
  { id: "beta", name: "Beta", min: -10, max: 10, tiers },
];

async function setup() {
  const data = await loadGameDataFromDir(FIXTURE_DIR);
  data.progression.factions = factions;
  data.progression.waystones = {
    lineSpecies: ["2"],
    nodes: [
      { id: "emberrest-pad", name: "Ember Stone", location: "town" },
      { id: "route-stone", name: "Route Stone", location: "route", blockedIf: { switch: "cave-in" }, blockedText: "Rubble!" },
    ],
  };
  data.getMap("route-1").fastTravelNode = { id: "route-stone", x: 1, y: 8 };
  const state = GameState.fresh(data);
  const ow = new Overworld(data, state, new ScriptedRng([], 0.99));
  return { data, state, ow };
}

describe("faction reputation", () => {
  it("clamps to the faction's range and pushes the rival the other way", async () => {
    const { state } = await setup();
    state.addRep("alpha", 4);
    expect(state.getRep("alpha")).toBe(4);
    expect(state.getRep("beta")).toBe(-2);
    state.addRep("alpha", 50);
    expect(state.getRep("alpha")).toBe(10);
    expect(state.getRep("beta")).toBe(-10); // clamped too
    state.addRep("beta", 3); // beta has no opposes: alpha untouched
    expect(state.getRep("alpha")).toBe(10);
    state.addRep("alpha", -3); // losing alpha rep gives beta 1 (trunc of 1.5)
    expect(state.getRep("beta")).toBe(-6);
  });

  it("reports named tiers and supports repTier conditions in scripts", async () => {
    const { state, data } = await setup();
    expect(state.repTier("alpha")?.id).toBe("mid");
    state.addRep("alpha", 6);
    expect(state.repTier("alpha")?.id).toBe("high");
    expect(state.check({ repTier: "alpha", atLeast: "mid" })).toBe(true);
    expect(state.check({ repTier: "beta", atLeast: "mid" })).toBe(false); // beta is -3: low
    expect(state.check({ repTier: "alpha", atLeast: "nonsense" })).toBe(false);
    const gen = runScript([{ cmd: "if", cond: { repTier: "alpha", atLeast: "high" }, then: [{ cmd: "setSwitch", key: "trusted", value: true }] }], state, data);
    gen.next();
    expect(state.getSwitch("trusted")).toBe(true);
  });

  it("factions without data still work as plain counters", () => {
    const s = new GameState({ ...GameState.fresh({ progression: { chapters: [] }, world: { startMap: "x", startX: 0, startY: 0 } } as never).d });
    s.addRep("anyone", 500);
    expect(s.getRep("anyone")).toBe(500);
  });
});

describe("chapters", () => {
  it("chapter conditions and uncapped chapters", async () => {
    const { state, data } = await setup();
    expect(state.check({ chapter: ">=", value: 1 })).toBe(true);
    expect(state.check({ chapter: ">", value: 1 })).toBe(false);
    data.progression.chapters.push({ id: 99, name: "Endgame", levelCap: null, milestones: [] });
    state.setChapter(data, 99);
    expect(state.levelCap(data)).toBe(100);
  });
});

describe("waystones", () => {
  it("walking over a waystone doesn't attune it; touching it does", async () => {
    const { state, ow } = await setup();
    ow.warpTo("town-1", 7, 5);
    for (let i = 0; i < 30; i++) ow.update(1 / 60, 1, 0);
    expect(state.hasFastTravel("emberrest-pad")).toBe(false);
    ow.warpTo("town-1", 8, 6);
    expect(ow.nearbyWaystone()).toBe("emberrest-pad");
    expect(ow.useWaystone("emberrest-pad")).toEqual({ kind: "noCarrier", node: "emberrest-pad", newlyAttuned: true });
    expect(state.hasFastTravel("emberrest-pad")).toBe(true);
    ow.warpTo("town-1", 2, 2);
    expect(ow.nearbyWaystone()).toBeNull();
  });

  it("travel needs a creature of the waystone line, including its alternate forms", async () => {
    const { state, data, ow } = await setup();
    state.unlockFastTravel("emberrest-pad");
    state.unlockFastTravel("route-stone");
    state.addCreature(mon(data, "1"));
    expect(ow.fastTravelTargets()).toEqual([]);
    expect(ow.fastTravel("route-stone")).toBe(false);
    state.addCreature(mon(data, "2-mega")); // baseSpecies 2
    expect(ow.hasWaystoneCarrier()).toBe(true);
    const r = ow.useWaystone("emberrest-pad");
    expect(r.kind).toBe("ready");
    if (r.kind === "ready") expect(r.targets.map((t) => t.node)).toEqual(["route-stone"]); // not the one you're at
    expect(ow.fastTravel("route-stone")).toBe(true);
    expect(state.d.position).toMatchObject({ map: "route-1", x: 1.5 });
  });

  it("a blocked waystone can't be attuned or travelled to until it is cleared", async () => {
    const { state, data, ow } = await setup();
    state.addCreature(mon(data, "2"));
    state.setSwitch("cave-in", true);
    expect(ow.useWaystone("route-stone")).toEqual({ kind: "blocked", node: "route-stone", text: "Rubble!" });
    expect(state.hasFastTravel("route-stone")).toBe(false);
    state.unlockFastTravel("route-stone"); // attuned before the collapse
    expect(ow.fastTravelTargets().some((t) => t.node === "route-stone")).toBe(false);
    state.setSwitch("cave-in", false);
    expect(ow.fastTravelTargets().some((t) => t.node === "route-stone")).toBe(true);
  });
});

describe("progression validation", () => {
  it("catches falling caps, bad factions and unknown line species", async () => {
    const { data } = await setup();
    data.progression.chapters.push({ id: 50, name: "Low", levelCap: 3, milestones: [] }, { id: 50, name: "Dup", levelCap: 99, milestones: [] });
    data.progression.factions!.push({ id: "gamma", name: "G", min: 5, max: 10, tiers: [{ id: "b", name: "B", min: 3 }, { id: "a", name: "A", min: 1 }], opposes: { faction: "nobody", ratio: 1 } });
    data.progression.waystones!.lineSpecies.push("no-such-species");
    const errs = data.validate();
    expect(errs).toContain("chapter 50: level cap 3 is below an earlier chapter's 25");
    expect(errs).toContain("chapter 50: duplicate id");
    expect(errs).toContain("faction gamma: range must include 0");
    expect(errs).toContain("faction gamma: tiers must ascend by min");
    expect(errs).toContain("faction gamma: bad opposes nobody");
    expect(errs).toContain("waystones: unknown lineSpecies no-such-species");
  });
});

describe("Ashveil progression data", () => {
  // Checks the authored file against the structure the design asks for.
  const prog = JSON.parse(readFileSync(join(__dirname, "..", "data", "progression.json"), "utf8")) as ProgressionFile;

  it("has 16 chapters and an epilogue with the agreed level caps", () => {
    expect(prog.chapters).toHaveLength(17);
    expect(prog.chapters.map((c) => c.levelCap)).toEqual([10, 12, 16, 22, 28, 34, 36, 42, 48, 54, 60, 65, 70, 75, 80, null, null]);
    // each chapter after the first is unlocked by the previous chapter's last milestone
    for (let i = 1; i < prog.chapters.length; i++) {
      const prev = prog.chapters[i - 1].milestones.at(-1)?.switch;
      expect(prog.chapters[i].unlockSwitch).toBe(prev);
    }
  });
  it("has the two opposed factions and a waystone at the terminal and every Confluence", () => {
    expect(prog.factions?.map((f) => f.id)).toEqual(["concord", "choir"]);
    expect(prog.factions?.[0].opposes?.faction).toBe("choir");
    expect(prog.waystones?.lineSpecies).toEqual(["50", "51"]);
    expect(prog.waystones?.nodes).toHaveLength(13);
  });
});
