import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import { Overworld } from "../src/overworld/overworld";
import { ScriptedRng } from "../src/core/rng";
import type { MapDef } from "../src/core/types";
import { fixtureData } from "./helpers";

// An invented desk room: a clerk stands behind a counter row ('c'), the player in front of it.
const room: MapDef = {
  id: "desk-room", name: "Desk room",
  tiles: ["#######", "#..k..#", "#ccccc#", "#.....#", "#.....#", "#######"],
  legend: { "#": { solid: true }, ".": {}, k: {}, c: { solid: true, counter: true } },
  warps: [],
  npcs: [{ id: "clerk", name: "Clerk", x: 3, y: 1, script: [{ cmd: "say", text: "Hello." }] }],
};

describe("talking across a counter", () => {
  it("reaches an NPC on the far side of a counter tile, but not across plain floor at the same distance", async () => {
    const data = await fixtureData();
    data.maps.set(room.id, room);
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("desk-room", 3, 3);
    for (let i = 0; i < 10; i++) ow.update(1 / 60, 0, -1); // walk up against the counter
    expect(s.d.position.y).toBeGreaterThan(3);              // the counter stopped us
    expect(ow.facingNpc()?.id).toBe("clerk");

    // the same gap with no counter: out of reach
    const open: MapDef = { ...room, id: "open-room", legend: { ...room.legend, c: {} }, tiles: room.tiles.map((r) => r.replace(/c/g, ".")) };
    data.maps.set(open.id, open);
    ow.warpTo("open-room", 3, 3);
    expect(ow.facingNpc()).toBeNull();
  });
});
