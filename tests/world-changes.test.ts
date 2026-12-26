import { describe, expect, it } from "vitest";
import type { MapDef, ScriptCmd } from "../src/core/types";
import { SeededRng } from "../src/core/rng";
import { GameState } from "../src/overworld/gameState";
import { Overworld } from "../src/overworld/overworld";
import { runScript } from "../src/overworld/script";
import { fixtureData } from "./helpers";

// Maps that change with the story, and choices that are only offered under a condition.
describe("changing maps and conditional options", async () => {
  const data = await fixtureData();
  const map: MapDef = {
    id: "basin", name: "Basin", tiles: ["#####", "#.w.#", "#####"], warps: [], npcs: [],
    legend: { "#": { solid: true }, ".": {}, w: { solid: true, look: "water", alt: { if: { puzzle: "tide", state: "low" }, solid: false, look: "moss" } } },
    puzzles: { tide: { initial: "high" } },
  };
  data.maps.set("basin", map);
  const at = (x: number) => { const s = GameState.fresh(data); s.d.position = { map: "basin", x: x + 0.5, y: 1.5, facing: "right" }; return s; };

  it("a tile with another state follows its condition", () => {
    const s = at(1), ow = new Overworld(data, s, new SeededRng(1));
    for (let i = 0; i < 90; i++) ow.update(1 / 60, 1, 0, false);
    expect(s.d.position.x).toBeLessThan(2);
    const high = ow.map;
    s.setPuzzle("tide", "low");
    expect(ow.map.legend.w).toMatchObject({ solid: false, look: "moss" });
    for (let i = 0; i < 90; i++) ow.update(1 / 60, 1, 0, false);
    expect(s.d.position.x).toBeGreaterThan(3);
    // the same state gives the same map object, so pictures made of it can be kept
    s.setPuzzle("tide", "high");
    expect(ow.map).toBe(high);
  });

  it("an option with a condition is only offered while it holds, and the answer counts the offered ones", () => {
    const ask: ScriptCmd[] = [{ cmd: "choice", text: "?", options: [
      { label: "a", if: { switch: "a" }, then: [{ cmd: "setSwitch", key: "took-a", value: true }] },
      { label: "b", then: [{ cmd: "setSwitch", key: "took-b", value: true }] },
    ] }];
    const run = (s: GameState) => { const g = runScript(ask, s, data), r = g.next(); g.next(0); return (r.value as { options: string[] }).options; };
    const s = at(1);
    expect(run(s)).toEqual(["b"]);
    expect(s.getSwitch("took-b")).toBe(true);
    s.setSwitch("a", true);
    expect(run(s)).toEqual(["a", "b"]);
    expect(s.getSwitch("took-a")).toBe(true);
  });
});
