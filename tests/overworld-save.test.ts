import { describe, expect, it } from "vitest";
import { GameState } from "../src/overworld/gameState";
import { deserializeSave, serializeSave, SaveError } from "../src/overworld/save";
import { runScript, type ScriptRequest } from "../src/overworld/script";
import type { ScriptCmd } from "../src/core/types";
import { FOLLOW_GAP, NPC_HALF, Overworld, PLAYER_HALF, RUN_SPEED, WALK_SPEED, octant } from "../src/overworld/overworld";
import { ScriptedRng } from "../src/core/rng";
import { expForLevel, gainExp } from "../src/core/creature";
import { fixtureData, mon } from "./helpers";

describe("somebody who fights beside the player", async () => {
  const data = await fixtureData();
  const [a, b] = [...data.trainers.keys()];
  const first = (cmds: ScriptCmd[], s = GameState.fresh(data)) => runScript(cmds, s, data).next().value;

  it("a battle can have a second trainer on either side", () => {
    expect(first([{ cmd: "battle", trainer: a, second: b }])).toEqual({ kind: "battle", trainerId: a, secondId: b });
    expect(first([{ cmd: "battle", trainer: a, partner: b }])).toEqual({ kind: "battle", trainerId: a, partnerId: b });
    expect(first([{ cmd: "bossBattle", boss: "grove-titan", partner: b }])).toEqual({ kind: "bossBattle", bossId: "grove-titan", partnerId: b });
  });
  it("whoever travels along joins in unless there is only one creature to fight, or the script says no", () => {
    const s = GameState.fresh(data), sizes = [...data.trainers.values()].map((t) => [t.id, t.party.length] as const);
    const team = sizes.find(([, n]) => n > 1)![0], lone = sizes.find(([, n]) => n === 1)?.[0];
    expect(first([{ cmd: "partner", trainer: b }, { cmd: "battle", trainer: team }], s)).toEqual({ kind: "battle", trainerId: team, partnerId: b });
    expect(deserializeSave(serializeSave(s)).d.partner).toBe(b);
    if (lone) {
      expect(first([{ cmd: "battle", trainer: lone }], s)).toEqual({ kind: "battle", trainerId: lone });
      expect(first([{ cmd: "battle", trainer: lone, second: lone }], s)).toEqual({ kind: "battle", trainerId: lone, secondId: lone, partnerId: b });
    }
    expect(first([{ cmd: "battle", trainer: team, partner: null }], s)).toEqual({ kind: "battle", trainerId: team });
    expect(first([{ cmd: "bossBattle", boss: "grove-titan" }], s)).toEqual({ kind: "bossBattle", bossId: "grove-titan" });
    expect(first([{ cmd: "partner", trainer: null }, { cmd: "battle", trainer: team }], s)).toEqual({ kind: "battle", trainerId: team });
    expect(s.d.partner).toBeUndefined();
  });
  it("one wild creature in so many holds the rare item", async () => {
    const own = await fixtureData(), s = GameState.fresh(own), map = [...own.maps.values()].find((m) => m.encounters)!;
    s.addCreature(mon(own, "1", 7));
    s.d.position = { map: map.id, x: 1.5, y: 1.5, facing: "down" };
    own.progression.wildItem = { item: "leftover-crumbs", chance: 0.01 };
    expect([new Overworld(own, s, new ScriptedRng([], 0)).pickWild()!.item, new Overworld(own, s, new ScriptedRng([], 0.5)).pickWild()!.item]).toEqual(["leftover-crumbs", null]);
  });
});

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

describe("overworld free movement, warps, encounters, puzzles, fast travel", async () => {
  const data = await fixtureData();
  /** Holds a direction for `secs` seconds in 1/60 s frames; returns the first event, if any. */
  const hold = (ow: Overworld, ix: number, iy: number, secs: number, running = false) => {
    for (let t = 0; t < secs; t += 1 / 60) {
      const ev = ow.update(1 / 60, ix, iy, running);
      if (ev) return ev;
    }
    return null;
  };

  /** Runs `secs` of movement in 1/60 s frames. */
  const walk = (ow: Overworld, secs: number, ix: number, iy: number, run = false) => {
    for (let t = 0; t < secs - 1e-9; t += 1 / 60) ow.update(1 / 60, ix, iy, run);
  };

  it("moves continuously, easing up to walk speed and then run speed", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 1, 8);
    ow.update(1 / 60, 1, 0);
    // the first frame is slower than full speed: speed eases in
    expect(s.d.position.x - 1.5).toBeLessThan(WALK_SPEED / 60);
    expect(s.d.position.x - 1.5).toBeGreaterThan(0);
    expect(s.d.position.facing).toBe("right");
    walk(ow, 0.4, 1, 0);
    let x = s.d.position.x;
    walk(ow, 0.1, 1, 0);
    expect(s.d.position.x - x).toBeCloseTo(WALK_SPEED * 0.1, 2);
    walk(ow, 0.4, 1, 0, true);
    x = s.d.position.x;
    walk(ow, 0.1, 1, 0, true);
    expect(s.d.position.x - x).toBeCloseTo(RUN_SPEED * 0.1, 2);
    // positions are not snapped to tiles
    expect(s.d.position.x % 0.5).not.toBe(0);
  });

  it("diagonal input is normalised so it is not faster than straight movement", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 2, 4);
    walk(ow, 0.3, 1, 1);
    const { x, y } = s.d.position;
    walk(ow, 0.1, 1, 1);
    expect(Math.hypot(s.d.position.x - x, s.d.position.y - y)).toBeCloseTo(WALK_SPEED * 0.1, 2);
  });

  it("a part-tilted stick walks proportionally slower and faces the exact stick angle", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 1, 8);
    walk(ow, 0.4, 0.5, 0);
    const x = s.d.position.x;
    walk(ow, 0.1, 0.5, 0);
    expect(s.d.position.x - x).toBeCloseTo(WALK_SPEED * 0.05, 2);
    ow.update(1 / 60, 0.3, 0.3);
    expect(ow.heading).toBeCloseTo(Math.PI / 4, 5);
    expect(octant(ow.heading)).toBe(1); // down-right
  });

  it("releasing the input slides to a stop within a short distance", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 1, 8);
    walk(ow, 0.5, 1, 0);
    const x = s.d.position.x;
    walk(ow, 0.5, 0, 0);
    expect(s.d.position.x - x).toBeGreaterThan(0);
    expect(s.d.position.x - x).toBeLessThan(0.4);
    expect(ow.vel).toEqual({ x: 0, y: 0 });
  });

  it("party members walk the leader's path at a fixed gap and reset on warping", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 1, 8);
    walk(ow, 1, 1, 0);       // right along row 8
    walk(ow, 0.5, 0, -1);    // then up
    const p = s.d.position;
    const [f1, f2, f3] = ow.followers(3);
    // the first follower is FOLLOW_GAP behind along the path, which turned a corner
    expect(f1.x).toBeCloseTo(p.x, 1);
    expect(f1.y - p.y).toBeCloseTo(FOLLOW_GAP, 1);
    expect(f3.x).toBeLessThan(f2.x + 1e-6);
    ow.warpTo("town-1", 5, 5);
    expect(ow.followers().every((f) => f.x === 5.5 && f.y === 5.5)).toBe(true);
  });

  it("walls block and the player slides along them", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 1, 1);
    hold(ow, 0, -1, 1);
    expect(s.d.position.y).toBeCloseTo(1 + PLAYER_HALF, 3); // stopped flush against the top wall
    // pushing diagonally into the top wall still moves along it
    const x0 = s.d.position.x;
    hold(ow, 1, -1, 0.5);
    expect(s.d.position.x).toBeGreaterThan(x0 + 1);
    expect(s.d.position.y).toBeCloseTo(1 + PLAYER_HALF, 3);
  });

  it("straight movement that clips a corner is nudged around it", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    // town-1 has a solid house tile at (3,3). Walking right a little low clips its top corner.
    ow.warpTo("town-1", 1, 2);
    s.d.position.y = 2.75;
    hold(ow, 1, 0, 1);
    expect(s.d.position.x).toBeGreaterThan(4.5);
    expect(s.d.position.y).toBeLessThanOrEqual(2.7 + 1e-6);
    // too far into the obstacle (more than the slack): no nudge, the player stops
    ow.warpTo("town-1", 1, 3);
    hold(ow, 1, 0, 1);
    expect(s.d.position.x).toBeCloseTo(3 - PLAYER_HALF, 3);
  });

  it("NPCs are solid and can be talked to from any point in front of them", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    // elder stands at tile (4,4); approach from below, slightly off-centre
    ow.warpTo("town-1", 4, 6);
    s.d.position.x = 4.75;
    hold(ow, 0, -1, 1);
    expect(s.d.position.y).toBeGreaterThan(4.5 + NPC_HALF);
    expect(s.d.position.facing).toBe("up");
    expect(ow.facingNpc()?.id).toBe("elder");
    // facing away: nobody
    ow.update(0.001, 0, 1);
    expect(ow.facingNpc()).toBeNull();
  });

  it("warp zones connect maps and arrivals don't bounce back", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 6, 8);
    expect(hold(ow, 0, 1, 1)).toEqual({ kind: "warped", map: "route-1" });
    expect(s.d.position.map).toBe("route-1");
    expect(s.d.position.x).toBe(6.5);
    // walking back up reaches the exit zone and returns to town
    expect(hold(ow, 0, -1, 2)).toEqual({ kind: "warped", map: "town-1" });
  });

  it("a player placed on a warp zone must step off it before it triggers", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("town-1", 6, 9);
    expect(ow.update(0.05, 1, 0)).toBeNull(); // moves within the zone, no warp
    expect(s.d.position.map).toBe("town-1");
    hold(ow, 0, -1, 0.5);                     // off the zone
    expect(hold(ow, 0, 1, 1)?.kind).toBe("warped");
  });

  it("tall grass rolls encounters by distance walked, not by tile steps", () => {
    const s = GameState.fresh(data);
    // with nobody to fight, grass never starts a battle
    const empty = new Overworld(data, s, new ScriptedRng([], 0));
    empty.warpTo("route-1", 1, 1);
    expect(hold(empty, 1, 0, 0.6)).toBeNull();
    s.addCreature(mon(data, "1"));
    // route-1 row 1 columns 1-4 are grass; walk right along it
    const ow = new Overworld(data, s, new ScriptedRng([0.0, 0.0, 0.0, 0.0]));
    ow.warpTo("route-1", 1, 1);
    expect(ow.update(0.1, 1, 0)).toBeNull(); // 0.45 tiles: no roll yet
    const r = hold(ow, 1, 0, 1);
    expect(r?.kind).toBe("encounter");
    if (r?.kind === "encounter") {
      const entry = data.getMap("route-1").encounters!.table[0];
      expect(r.wild.speciesId).toBe(String(entry.speciesId));
      expect(r.wild.level).toBeGreaterThanOrEqual(entry.minLevel);
    }
    // with failing rolls the player walks the whole patch freely
    const ow2 = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow2.warpTo("route-1", 1, 1);
    expect(hold(ow2, 1, 0, 0.6)).toBeNull();
    expect(s.d.position.x).toBeGreaterThan(3.5);
  });

  it("puzzle state controls NPC visibility; fast travel unlocks on the node", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([], 0.99));
    ow.warpTo("route-1", 1, 8);
    expect(ow.visibleNpcs().some((n) => n.id === "warden")).toBe(false);
    s.setPuzzle("grove-gate", "open");
    expect(ow.visibleNpcs().some((n) => n.id === "warden")).toBe(true);

    ow.warpTo("town-1", 7, 5);
    expect(hold(ow, 1, 0, 0.5)).toEqual({ kind: "fastTravelUnlocked", node: "emberrest-pad" });
    ow.warpTo("route-1", 1, 8);
    expect(ow.fastTravel("emberrest-pad")).toBe(true);
    expect(s.d.position).toMatchObject({ map: "town-1", x: 8.5, y: 6.5 });
  });

  it("old tile-based saves migrate to centre positions", () => {
    const s = GameState.fresh(data);
    s.d.position = { map: "route-1", x: 3, y: 4, facing: "left" };
    const fixed = JSON.parse(serializeSave(s));
    fixed.version = 1; // the checksum covers the payload only, so the envelope can be relabelled
    const loaded = deserializeSave(JSON.stringify(fixed));
    expect(loaded.d.position).toMatchObject({ map: "route-1", x: 3.5, y: 4.5 });
  });
});

describe("loading onto a reshaped map", async () => {
  const data = await fixtureData();
  it("a player saved inside what is now rock is moved to the nearest free tile", () => {
    const s = GameState.fresh(data);
    const ow = new Overworld(data, s, new ScriptedRng([0.99]));
    ow.warpTo("town-1", 0, 0); // the corner of the map is wall
    expect(ow.blocked(s.d.position.x, s.d.position.y)).toBe(true);
    expect(ow.settleOnFreeTile()).toBe(true);
    expect(ow.blocked(s.d.position.x, s.d.position.y)).toBe(false);
    expect(Math.abs(s.d.position.x - 0.5) + Math.abs(s.d.position.y - 0.5)).toBeLessThanOrEqual(2 + 1e-9);
    // and someone already standing on open ground stays put
    expect(ow.settleOnFreeTile()).toBe(false);
  });
});
