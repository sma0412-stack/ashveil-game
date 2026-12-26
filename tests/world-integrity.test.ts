import { describe, expect, it } from "vitest";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { GameState } from "../src/overworld/gameState";
import { Overworld } from "../src/overworld/overworld";
import { SeededRng } from "../src/core/rng";
import type { Condition, MapDef, ScriptCmd } from "../src/core/types";

// Checks the real world data (./data), not the fixtures: map geometry, warps, reachability and
// script references. These are the mistakes a map author makes by hand.

const data = await loadGameDataFromDir("data");
const maps = new Map<string, MapDef>(data.world.maps.map((m) => [String(m.id), m]));
const tileAt = (m: MapDef, x: number, y: number) => {
  const ch = m.tiles[y]?.[x];
  return ch === undefined ? undefined : m.legend[ch];
};
/** Free as the map stands at the start; `openable`: free at some point (drained water, a bridge that swings over). */
const walkable = (m: MapDef, x: number, y: number) => { const t = tileAt(m, x, y); return !!t && !t.solid && !t.alt?.solid; };
const openable = (m: MapDef, x: number, y: number) => { const t = tileAt(m, x, y); return !!t && (!t.solid || t.alt?.solid === false); };
const zoneTiles = (z: { x: number; y: number; w?: number; h?: number }) => {
  const out: [number, number][] = [];
  for (let y = z.y; y < z.y + (z.h ?? 1); y++) for (let x = z.x; x < z.x + (z.w ?? 1); x++) out.push([x, y]);
  return out;
};

function walkScripts(cmds: ScriptCmd[], fn: (c: ScriptCmd) => void) {
  for (const c of cmds) {
    fn(c);
    if (c.cmd === "choice") c.options.forEach((o) => { fn({ cmd: "if", cond: o.if ?? { all: [] }, then: [] }); walkScripts(o.then, fn); });
    if (c.cmd === "if") { walkScripts(c.then, fn); walkScripts(c.else ?? [], fn); }
  }
}
function walkCond(c: Condition | undefined, fn: (c: Condition) => void) {
  if (!c) return;
  fn(c);
  if ("all" in c) c.all.forEach((x) => walkCond(x, fn));
  if ("any" in c) c.any.forEach((x) => walkCond(x, fn));
}
const allScripts = () => {
  const out: { where: string; script: ScriptCmd[] }[] = [{ where: "newGame", script: data.world.newGame?.script ?? [] }];
  for (const m of maps.values()) {
    for (const n of m.npcs) out.push({ where: `${m.id}/npc:${n.id}`, script: n.script });
    for (const t of m.triggers ?? []) out.push({ where: `${m.id}/trigger:${t.id}`, script: t.script });
  }
  return out;
};

describe("map geometry", () => {
  for (const m of maps.values()) {
    it(`${m.id}: rectangular, every tile in the legend, closed border`, () => {
      const w = m.tiles[0].length;
      const problems: string[] = [];
      m.tiles.forEach((row, y) => {
        if (row.length !== w) problems.push(`row ${y} has ${row.length} tiles, expected ${w}`);
        [...row].forEach((ch, x) => { if (!m.legend[ch]) problems.push(`tile '${ch}' at ${x},${y} is not in the legend`); });
      });
      // the edge must be solid unless it is an exit (a warp): otherwise the player walks off the map
      const warpTiles = new Set(m.warps.flatMap((wp) => zoneTiles(wp).map(([x, y]) => `${x},${y}`)));
      for (let y = 0; y < m.tiles.length; y++) for (let x = 0; x < w; x++) {
        const edge = x === 0 || y === 0 || x === w - 1 || y === m.tiles.length - 1;
        if (edge && openable(m, x, y) && !warpTiles.has(`${x},${y}`)) problems.push(`open edge tile at ${x},${y}`);
      }
      expect(problems).toEqual([]);
    });
  }

  it("water tiles are never walkable (no surfing yet)", () => {
    // tiles drawn as water use a blue-green colour; anything named water must be solid
    const bad: string[] = [];
    for (const m of maps.values()) for (const [ch, t] of Object.entries(m.legend)) {
      if ((ch === "~" || t.look === "water") && !t.solid) bad.push(`${m.id} '${ch}'`);
      if (t.alt?.look === "water" && !(t.alt.solid ?? t.solid)) bad.push(`${m.id} '${ch}' (its other state)`);
    }
    expect(bad).toEqual([]);
  });
});

describe("warps, NPCs and triggers", () => {
  it("every warp sits on walkable tiles and lands on a free, walkable tile outside any warp", () => {
    const bad: string[] = [];
    for (const m of maps.values()) for (const wp of m.warps) {
      for (const [x, y] of zoneTiles(wp)) if (!walkable(m, x, y)) bad.push(`${m.id}: warp tile ${x},${y} is solid or off-map`);
      const to = maps.get(String(wp.toMap));
      if (!to) { bad.push(`${m.id}: warp to unknown map ${wp.toMap}`); continue; }
      if (!walkable(to, wp.toX, wp.toY)) bad.push(`${m.id} -> ${to.id} ${wp.toX},${wp.toY}: lands on a solid tile`);
      if (to.npcs.some((n) => n.x === wp.toX && n.y === wp.toY)) bad.push(`${m.id} -> ${to.id}: lands on an NPC`);
      if (to.warps.some((w2) => zoneTiles(w2).some(([x, y]) => x === wp.toX && y === wp.toY))) bad.push(`${m.id} -> ${to.id}: lands inside a warp`);
      // a way back: some warp in the target map leads to this map (one-way exits are a bug in this game)
      if (!to.warps.some((w2) => String(w2.toMap) === String(m.id))) bad.push(`${m.id} -> ${to.id}: no warp back`);
    }
    expect(bad).toEqual([]);
  });

  it("warps stand on exit tiles, and every exit tile leads somewhere (no hidden or fake doors)", () => {
    const bad: string[] = [];
    for (const m of maps.values()) {
      const warpTiles = new Set(m.warps.flatMap((wp) => zoneTiles(wp).map(([x, y]) => `${x},${y}`)));
      for (const k of warpTiles) { const [x, y] = k.split(",").map(Number); if (!tileAt(m, x, y)?.exit) bad.push(`${m.id}: warp tile ${k} is not drawn as an exit`); }
      m.tiles.forEach((row, y) => [...row].forEach((ch, x) => { if (m.legend[ch]?.exit && !warpTiles.has(`${x},${y}`)) bad.push(`${m.id}: exit tile ${x},${y} has no warp`); }));
    }
    expect(bad).toEqual([]);
  });

  it("script warps land on walkable tiles", () => {
    const bad: string[] = [];
    for (const { where, script } of allScripts()) walkScripts(script, (c) => {
      if (c.cmd !== "warp") return;
      const to = maps.get(String(c.map));
      if (!to) bad.push(`${where}: unknown map ${c.map}`);
      else if (!walkable(to, Math.floor(c.x), Math.floor(c.y))) bad.push(`${where}: warp to solid ${c.map} ${c.x},${c.y}`);
    });
    expect(bad).toEqual([]);
  });

  it("NPCs stand inside the map, each with a walkable tile beside it to talk from", () => {
    const bad: string[] = [];
    for (const m of maps.values()) for (const n of m.npcs) {
      if (!tileAt(m, n.x, n.y)) { bad.push(`${m.id}/${n.id}: off the map`); continue; }
      const sides = [[0, 1], [0, -1], [1, 0], [-1, 0]].filter(([dx, dy]) => openable(m, n.x + dx, n.y + dy));
      if (!sides.length) bad.push(`${m.id}/${n.id}: no walkable tile next to it`);
    }
    expect(bad).toEqual([]);
  });

  it("triggers cover walkable tiles", () => {
    const bad: string[] = [];
    for (const m of maps.values()) for (const t of m.triggers ?? []) {
      if (!zoneTiles(t).some(([x, y]) => openable(m, x, y))) bad.push(`${m.id}/${t.id}: covers no walkable tile`);
    }
    expect(bad).toEqual([]);
  });

  it("every warp and NPC can be reached from where the player arrives", () => {
    const bad: string[] = [];
    for (const m of maps.values()) {
      const starts: [number, number][] = [];
      if (String(data.world.startMap) === String(m.id)) starts.push([Math.floor(data.world.startX), Math.floor(data.world.startY)]);
      for (const other of maps.values()) for (const wp of other.warps) if (String(wp.toMap) === String(m.id)) starts.push([wp.toX, wp.toY]);
      // NPCs block their own tile; gates that open (hidden by visibleIf) are treated as open
      const npcTile = new Set(m.npcs.filter((n) => !n.visibleIf).map((n) => `${n.x},${n.y}`));
      const seen = new Set<string>();
      const q = [...starts];
      while (q.length) {
        const [x, y] = q.pop()!;
        const k = `${x},${y}`;
        if (seen.has(k) || !openable(m, x, y) || npcTile.has(k)) continue;
        seen.add(k);
        q.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
      for (const wp of m.warps) if (!zoneTiles(wp).some(([x, y]) => seen.has(`${x},${y}`))) bad.push(`${m.id}: warp to ${wp.toMap} unreachable`);
      // next to the NPC, or across a counter from it
      const across = (n: { x: number; y: number }, dx: number, dy: number) => tileAt(m, n.x + dx, n.y + dy)?.counter && seen.has(`${n.x + 2 * dx},${n.y + 2 * dy}`);
      for (const n of m.npcs) if (![[0, 1], [0, -1], [1, 0], [-1, 0]].some(([dx, dy]) => seen.has(`${n.x + dx},${n.y + dy}`) || across(n, dx, dy))) bad.push(`${m.id}/${n.id}: can't be reached`);
    }
    expect(bad).toEqual([]);
  });
});

describe("script references", () => {
  it("trainers, bosses, items, species and moves named in scripts exist", () => {
    const bad: string[] = [];
    for (const { where, script } of allScripts()) walkScripts(script, (c) => {
      if (c.cmd === "battle" && !data.trainers.has(String(c.trainer))) bad.push(`${where}: trainer ${c.trainer}`);
      if (c.cmd === "bossBattle" && !data.bosses.has(String(c.boss))) bad.push(`${where}: boss ${c.boss}`);
      if (c.cmd === "giveItem" && !data.items.has(String(c.item))) bad.push(`${where}: item ${c.item}`);
      if (c.cmd === "giveCreature") {
        if (!data.species.has(String(c.speciesId))) bad.push(`${where}: species ${c.speciesId}`);
        for (const mv of c.moves ?? []) if (!data.moves.has(String(mv))) bad.push(`${where}: move ${mv}`);
      }
      if (c.cmd === "warp" && !maps.has(String(c.map))) bad.push(`${where}: map ${c.map}`);
    });
    expect(bad).toEqual([]);
  });

  it("every switch that is checked is set somewhere (catches typos)", () => {
    const set = new Set<string>();
    const checked: { key: string; where: string }[] = [];
    const addCond = (where: string) => (c: Condition) => { if ("switch" in c) checked.push({ key: c.switch, where }); };
    for (const { where, script } of allScripts()) walkScripts(script, (c) => {
      if (c.cmd === "setSwitch") set.add(c.key);
      if ((c.cmd === "battle" || c.cmd === "bossBattle") && c.winSwitch) set.add(c.winSwitch);
      if (c.cmd === "if") walkCond(c.cond, addCond(where));
    });
    for (const m of maps.values()) {
      for (const t of m.triggers ?? []) { if (t.once) set.add(`trigger:${m.id}:${t.id}`); walkCond(t.requires, addCond(`${m.id}/trigger:${t.id}`)); }
      for (const n of m.npcs) walkCond(n.visibleIf, addCond(`${m.id}/npc:${n.id}`));
      for (const wp of m.warps) walkCond(wp.requires, addCond(`${m.id}/warp->${wp.toMap}`));
      for (const [ch, t] of Object.entries(m.legend)) walkCond(t.alt?.if, addCond(`${m.id}/tile '${ch}'`));
    }
    // only chapters the built maps can finish (setChapter N means chapters below N are playable)
    let built = 0;
    for (const { script } of allScripts()) walkScripts(script, (c) => { if (c.cmd === "setChapter") built = Math.max(built, c.chapter); });
    for (const ch of (data.progression?.chapters ?? []).filter((c) => c.id < built)) {
      if (ch.unlockSwitch) checked.push({ key: ch.unlockSwitch, where: `chapter ${ch.id}` });
      for (const ms of ch.milestones ?? []) if (ms.switch) checked.push({ key: ms.switch, where: `chapter ${ch.id} milestone` });
    }
    // the quest log reads switches too: a typo there would leave a step that can never be ticked
    for (const q of data.quests) {
      walkCond(q.startIf, addCond(`quest ${q.id} start`));
      q.steps.forEach((st, i) => walkCond(st.doneIf, addCond(`quest ${q.id} step ${i + 1}`)));
    }
    const missing = checked.filter((c) => !set.has(c.key)).map((c) => `${c.where}: ${c.key}`);
    expect([...new Set(missing)]).toEqual([]);
  });
});

describe("movement never passes through walls, water or NPCs", () => {
  for (const m of maps.values()) {
    it(`${m.id}: 20 seconds of random walking and running stays out of solid tiles`, () => {
      const st = GameState.fresh(data, 7);
      const rng = new SeededRng(99);
      const ow = new Overworld(data, st, rng);
      // start on the first warp landing (or the game start) on this map
      let start: [number, number] | null = null;
      if (String(data.world.startMap) === String(m.id)) start = [data.world.startX, data.world.startY];
      for (const other of maps.values()) for (const wp of other.warps) if (!start && String(wp.toMap) === String(m.id)) start = [wp.toX + 0.5, wp.toY + 0.5];
      Object.assign(st.d.position, { map: m.id, x: start![0], y: start![1] });
      ow.warpTo(String(m.id), Math.floor(start![0]), Math.floor(start![1]));
      st.d.switches = {}; // keep warps closed where they need progress, so the walk stays on this map
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
      let dir = dirs[0];
      for (let f = 0; f < 20 * 60; f++) {
        if (f % 20 === 0) dir = dirs[Math.floor(rng.next() * dirs.length)];
        const ev = ow.update(1 / 60, dir[0], dir[1], f % 120 < 60);
        const pos = st.d.position;
        if (pos.map !== m.id || ev?.kind === "warped") break;
        expect(ow.blocked(pos.x, pos.y, 0.3), `inside something at ${pos.x.toFixed(2)},${pos.y.toFixed(2)} frame ${f}`).toBe(false);
      }
    });
  }
});
