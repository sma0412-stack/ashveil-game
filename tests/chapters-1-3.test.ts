import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { ScriptedRng } from "../src/core/rng";
import type { ScriptCmd } from "../src/core/types";
import { GameState } from "../src/overworld/gameState";
import { Overworld, type MoveEvent } from "../src/overworld/overworld";
import { runScript } from "../src/overworld/script";
import { questLog } from "../src/overworld/quests";

// Story-flow check of the authored Chapter 1-3 content in ./data. Battles are reported as won;
// the point is that switches, chapters, gates and triggers line up, not battle balance.
describe("Chapters 1-3 story flow", async () => {
  const data = await loadGameDataFromDir(join(__dirname, "..", "data"));
  const state = GameState.fresh(data);
  for (const [id, n] of Object.entries(data.world.newGame?.items ?? {})) state.addItem(id, n);
  const ow = new Overworld(data, state, new ScriptedRng([], 0.99)); // 0.99: no wild encounters
  const battles: string[] = [];

  /** Runs a script to the end. Choices take the next answer from `answers` (default 0). */
  function run(script: ScriptCmd[], answers: number[] = []) {
    const gen = runScript(script, state, data);
    let r = gen.next();
    while (!r.done) {
      const req = r.value;
      if (req.kind === "battle") { battles.push(req.trainerId, ...(req.secondId ? [req.secondId] : [])); r = gen.next(true); }
      else if (req.kind === "bossBattle") { battles.push(`boss:${req.bossId}`); r = gen.next(true); }
      else if (req.kind === "choice") r = gen.next(answers.shift() ?? 0);
      else if (req.kind === "warp") { ow.warpTo(req.map, req.x, req.y); r = gen.next(); }
      else r = gen.next();
    }
    return r.value;
  }
  const talk = (npcId: string, answers: number[] = []) => {
    const n = ow.visibleNpcs().find((x) => x.id === npcId);
    if (!n) throw new Error(`${npcId} is not visible on ${ow.map.id}`);
    return run(n.script, answers);
  };
  const visible = (id: string) => ow.visibleNpcs().some((n) => n.id === id);
  /** Walks toward tile (tx, ty) in 1/60 s steps (straight line, axis by axis) and returns the first event. */
  function walkTo(tx: number, ty: number, running = false): MoveEvent | null {
    for (let i = 0; i < 2000; i++) {
      const p = state.d.position;
      const dx = tx + 0.5 - p.x, dy = ty + 0.5 - p.y;
      if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return null;
      const ix = Math.abs(dx) >= 0.05 ? Math.sign(dx) : 0;
      const iy = ix === 0 ? Math.sign(dy) : 0;
      const ev = ow.update(1 / 60, ix, iy, running);
      if (ev?.kind === "trigger") { run(ev.script); return ev; }
      if (ev) return ev;
    }
    throw new Error(`stuck walking to ${tx},${ty} at ${JSON.stringify(state.d.position)}`);
  }

  it("Chapter 1: starter, Corwin, the tunnels, the heirloom, and becoming a Pilgrim", () => {
    expect(state.d.position.map).toBe("underlevels");
    expect(state.levelCap(data)).toBe(10);
    // the lift is closed and the tunnels turn you back without a creature
    ow.warpTo("underlevels", 33, 7);
    walkTo(33, 5);
    expect(state.d.position.map).toBe("underlevels");
    ow.warpTo("underlevels", 29, 12);
    walkTo(29, 14);
    expect(Math.floor(state.d.position.y)).toBe(12);

    talk("nest-box", [1]);
    expect(state.d.party.map((c) => c.speciesId)).toEqual(["293-ashveil"]);
    expect(state.d.party[0].moves.map((m) => m.id)).toEqual(["pound", "growl", "astonish"]);
    expect(visible("nest-box")).toBe(false);
    talk("corwin");
    expect(battles).toContain("corwin-ch1");

    talk("odile");
    expect(visible("heirloom")).toBe(true);
    talk("heirloom");
    talk("odile");
    expect(state.getSwitch("sq-heirloom-done")).toBe(true);

    expect(visible("distorted")).toBe(true);
    talk("distorted");
    expect(battles).toContain("boss:distorted-tunnel-creature");
    expect(visible("iolanthe")).toBe(true);
    talk("iolanthe");
    expect(state.d.chapter).toBe(2);
    expect(state.levelCap(data)).toBe(12);
    expect(visible("iolanthe")).toBe(false);

    ow.warpTo("underlevels", 33, 7);
    expect(walkTo(33, 5)).toEqual({ kind: "warped", map: "hearthfall" });
  });

  it("Chapter 2: factions, Nessa, the messenger, and the outer terminal", () => {
    expect(visible("nessa")).toBe(false);
    talk("concord-rep", [0]);
    talk("choir-rep", [1]);
    expect(state.getRep("concord")).toBe(5);
    expect(state.getRep("choir")).toBe(-2); // the Concord gain pushed the Choir down by half
    expect(state.getSwitch("ch2-met-factions")).toBe(true);
    expect(visible("nessa")).toBe(true);

    talk("messenger");
    talk("depot-clerk");
    talk("stall-keeper");
    talk("messenger", [1]);
    expect(state.getRep("choir")).toBe(1);
    expect(state.getSwitch("sq-messenger-done")).toBe(true);

    // the east road is shut until Nessa is dealt with
    ow.warpTo("hearthfall", 31, 19);
    walkTo(34, 19);
    expect(state.d.position.map).toBe("hearthfall");
    talk("nessa");
    expect(battles).toContain("nessa-ch2");
    ow.warpTo("hearthfall", 31, 19);
    expect(walkTo(34, 19)).toEqual({ kind: "warped", map: "wellspring-outer" });

    // the Verdant tunnel is shut until the terminal; the checkpoint fights both drillers
    walkTo(21, 14); // the drillers stand mid-corridor; go up its west edge
    walkTo(21, 10);
    expect(battles).toEqual(expect.arrayContaining(["concord-driller-1", "concord-driller-2"]));
    expect(visible("driller-1")).toBe(false);
    walkTo(22, 9);
    walkTo(23, 6);
    expect(state.d.chapter).toBe(3);
    expect(state.levelCap(data)).toBe(16);
  });

  it("Chapter 3: waystone, the patient vine maze, the lost bloom, and the Keeper", () => {
    ow.warpTo("wellspring-outer", 33, 6);
    expect(walkTo(33, 5)).toEqual({ kind: "warped", map: "verdant-hollow" });

    // waystone: attuned by touch; no carrier yet, so no travel
    ow.warpTo("verdant-hollow", 10, 17);
    expect(ow.nearbyWaystone()).toBe("waystone-verdant-hollow");
    expect(ow.useWaystone("waystone-verdant-hollow").kind).toBe("noCarrier");

    // side quest
    talk("worried-acolyte");
    ow.warpTo("verdant-hollow", 35, 14);
    talk("lost-bloom");
    ow.warpTo("verdant-hollow", 20, 19);
    talk("worried-acolyte");
    expect(state.d.party.map((c) => c.speciesId)).toContain("755");

    // running in the maze resets it and puts you back at the entrance
    ow.warpTo("verdant-hollow", 27, 19);
    walkTo(27, 17);
    talk("bloom-1");
    expect(state.getPuzzle("vines-1")).toBe("open");
    const ev = walkTo(29, 17, true);
    expect(ev?.kind).toBe("trigger");
    expect(state.getPuzzle("vines-1")).toBe("closed");
    expect(state.d.position).toMatchObject({ x: 27.5, y: 19.5 });

    // walking patiently: open each gate by its bloom, in order
    walkTo(27, 17); walkTo(25, 17);
    talk("bloom-1");
    walkTo(30, 17); walkTo(30, 14); walkTo(29, 14); walkTo(29, 13);
    talk("bloom-2");
    walkTo(25, 13); walkTo(25, 10); walkTo(29, 10); walkTo(29, 9);
    talk("bloom-3");
    walkTo(28, 9); walkTo(28, 6); walkTo(27, 6);
    expect(walkTo(27, 4)).toEqual({ kind: "warped", map: "verdant-confluence" });

    // the hall: trial passes on entry, acolytes before the Keeper, the field is set
    expect(ow.map.battleTerrain).toBe("confluence-verdant-hollow");
    walkTo(16, 13);
    expect(state.getSwitch("ch3-trial-done")).toBe(true);
    talk("keeper");
    expect(battles).not.toContain("verdant-keeper");
    talk("acolyte-1");
    talk("acolyte-2");
    talk("keeper");
    expect(battles).toContain("verdant-keeper");
    expect(state.getSwitch("mark-verdant-hollow")).toBe(true);
    expect(state.d.chapter).toBe(4);
    expect(state.levelCap(data)).toBe(22);
    // the quest log has followed along: all three chapters done, the side quests walked here too
    const log = questLog(data, state);
    expect(log.mainDone.map((s) => s.quest.id)).toEqual(["ch1-pilgrim", "ch2-hearthfall", "ch3-bloom"]);
    expect(log.mainActive).toEqual([]);
    expect(log.sideActive.map((s) => s.quest.id)).toEqual([]);
  });

  it("the Hearthspring's door leads in, resting there heals, and losing sends you back to it", () => {
    ow.warpTo("verdant-hollow", 35, 18);
    expect(walkTo(35, 17)).toEqual({ kind: "warped", map: "verdant-spring" });
    state.d.party[0].hp = 1;
    talk("spring-keeper", [0]);
    expect(state.d.party[0].hp).toBeGreaterThan(1);
    expect(state.d.respawn?.map).toBe("verdant-spring");
    // "Not now" heals nothing
    state.d.party[0].hp = 1;
    talk("spring-keeper", [1]);
    expect(state.d.party[0].hp).toBe(1);
    // and the door at the bottom of the hall leads back out
    expect(walkTo(7, 9)).toEqual({ kind: "warped", map: "verdant-hollow" });
  });
});
