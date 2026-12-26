/**
 * Walks through the whole story by itself: talks to whoever has something new to say, steps into every trigger, takes every open way,
 * tries every answer and counts battles as won. It needs no route: it always goes for the nearest thing that changes the story (a switch,
 * a variable, a puzzle, the chapter, the party). What it could not reach or finish is what a player could not either.
 *   npx tsx tools/story-walker.mts [--log]
 */
import { pathToFileURL } from "node:url";
import type { GameData } from "../src/core/data";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { MapDef, ScriptCmd } from "../src/core/types";
import { GameState } from "../src/overworld/gameState";
import { mapNow } from "../src/overworld/mapState";
import { questStatus } from "../src/overworld/quests";
import { runScript } from "../src/overworld/script";

export interface Walk { chapter: number; steps: number; battles: string[]; maps: string[]; missedNpcs: string[]; missedTriggers: string[]; openQuests: string[]; state: GameState; problems: string[] }
interface Target { path: [number, number][]; script: ScriptCmd[]; answers: number[]; what: string; key: string }

export function walkStory(data: GameData, log: (s: string) => void = () => {}): Walk {
  const state = GameState.fresh(data);
  const battles: string[] = [], problems: string[] = [], maps = new Set<string>(), talked = new Set<string>(), fired = new Set<string>(), known = new Set<string>();
  let inside = new Set<string>(), steps = 0;

  const story = (s: GameState) => {
    const d = s.d, on = (o: Record<string, unknown>) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).sort().join(",");
    return [on(d.switches), on(d.variables), on(d.puzzles), d.chapter, d.partner ?? "", d.party.length + d.box.length].join("|");
  };
  /** Runs a script, with battles won and the answers given (then the first option). Returns how many options each question had. */
  const run = (cmds: ScriptCmd[], s: GameState, answers: number[], real: boolean): number[] => {
    const gen = runScript(cmds, s, data), asked: number[] = []; let input: unknown;
    for (let i = 0; i < 500; i++) {
      const r = gen.next(input as never);
      if (r.done) return asked;
      const q = r.value; input = undefined;
      if (q.kind === "choice") { input = answers[asked.length] ?? 0; asked.push(q.options.length); }
      else if (q.kind === "battle") { input = true; if (real) battles.push(q.trainerId, ...(q.secondId ? [q.secondId] : [])); }
      else if (q.kind === "bossBattle") { input = true; if (real) battles.push(`boss:${q.bossId}`); }
      else if (q.kind === "warp") { Object.assign(s.d.position, { map: q.map, x: q.x + 0.5, y: q.y + 0.5 }); if (real) { inside = arrived(); maps.add(q.map); } }
    }
    throw new Error("a script does not end");
  };
  const copy = () => { const s = GameState.fresh(data); s.bind(data); s.d = structuredClone(state.d); return s; };
  /** Answers with which a script takes the story somewhere it hasn't been, or null. */
  const news = (cmds: ScriptCmd[], before?: (s: GameState) => void, seen = known): { answers: number[]; key: string } | null => {
    const queue: number[][] = [[]], done = new Set<string>();
    while (queue.length && done.size < 60) {
      const answers = queue.shift()!, s = copy(); before?.(s);
      const asked = run(cmds, s, answers, false), key = story(s);
      done.add(answers.join());
      if (!seen.has(key)) return { answers, key };
      for (let i = answers.length; i < asked.length; i++) for (let o = 1; o < asked[i]; o++) queue.push([...answers, ...Array(i - answers.length).fill(0), o]);
    }
    return null;
  };
  const zones = (s: GameState) => { const p = s.d.position, x = Math.floor(p.x), y = Math.floor(p.y); return (data.getMap(p.map).triggers ?? []).filter((t) => t.on === "enter" && x >= t.x && x < t.x + (t.w ?? 1) && y >= t.y && y < t.y + (t.h ?? 1)); };
  const arrived = () => new Set(zones(state).filter((t) => !t.once).map((t) => t.id));
  const seenNpcs = (m: MapDef) => m.npcs.filter((n) => !n.visibleIf || state.check(n.visibleIf));
  const inZone = (z: { x: number; y: number; w?: number; h?: number }, x: number, y: number) => x >= z.x && x < z.x + (z.w ?? 1) && y >= z.y && y < z.y + (z.h ?? 1);

  /** Every tile that can be walked to from (sx, sy), with the way there; warps end a way. */
  const flood = (m: MapDef, sx: number, sy: number) => {
    const from = new Map<string, string | null>([[`${sx},${sy}`, null]]), q: [number, number][] = [[sx, sy]], people = new Set(seenNpcs(m).map((n) => `${n.x},${n.y}`));
    for (let i = 0; i < q.length; i++) {
      const [x, y] = q[i];
      if (i && m.warps.some((w) => inZone(w, x, y) && (!w.requires || state.check(w.requires)))) continue;
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
        const k = `${x + dx},${y + dy}`, t = m.legend[m.tiles[y + dy]?.[x + dx] ?? ""];
        if (t && !t.solid && !from.has(k) && !people.has(k)) { from.set(k, `${x},${y}`); q.push([x + dx, y + dy]); }
      }
    }
    const way = (x: number, y: number) => { const out: [number, number][] = []; for (let k: string | null | undefined = `${x},${y}`; k; k = from.get(k)) out.unshift(k.split(",").map(Number) as [number, number]); return out; };
    return { from, way };
  };
  /** The nearest thing on a map that takes the story on, reached from (sx, sy). */
  const target = (mapId: string, sx: number, sy: number, seen = known): Target | null => {
    const m = mapNow(data.getMap(mapId), state), f = flood(m, sx, sy), found: Target[] = [];
    const add = (tiles: [number, number][], script: ScriptCmd[], what: string, before?: (s: GameState) => void) => {
      const at = tiles.filter(([x, y]) => f.from.has(`${x},${y}`) && !m.warps.some((w) => inZone(w, x, y) && (!w.requires || state.check(w.requires)))); if (!at.length) return;
      const n = news(script, before, seen); if (!n) return;
      found.push({ path: at.map(([x, y]) => f.way(x, y)).sort((a, b) => a.length - b.length)[0], script, answers: n.answers, what, key: n.key });
    };
    for (const n of seenNpcs(m)) {
      const beside: [number, number][] = [];
      for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { beside.push([n.x + dx, n.y + dy]); if (m.legend[m.tiles[n.y + dy]?.[n.x + dx] ?? ""]?.counter) beside.push([n.x + 2 * dx, n.y + 2 * dy]); }
      if (beside.some(([x, y]) => f.from.has(`${x},${y}`))) talked.add(`${mapId}/${n.id}`);
      add(beside, n.script, `talk ${n.id}`);
    }
    for (const t of m.triggers ?? []) {
      if (t.on !== "enter" || (t.requires && !state.check(t.requires)) || (t.once && state.getSwitch(`trigger:${mapId}:${t.id}`))) continue;
      const tiles: [number, number][] = []; for (let y = t.y; y < t.y + (t.h ?? 1); y++) for (let x = t.x; x < t.x + (t.w ?? 1); x++) tiles.push([x, y]);
      add(tiles, [], `trigger ${t.id}`, (s) => { if (t.once) s.setSwitch(`trigger:${mapId}:${t.id}`, true); run(t.script, s, [], false); });
    }
    return found.sort((a, b) => a.path.length - b.path.length)[0] ?? null;
  };
  /** Walks a way tile by tile; false when something on it moved the player elsewhere. */
  const walk = (path: [number, number][]): boolean => {
    const mapId = state.d.position.map;
    for (const [x, y] of path) {
      Object.assign(state.d.position, { x: x + 0.5, y: y + 0.5 }); steps++;
      const now = zones(state), ids = new Set(now.map((t) => t.id));
      for (const t of now) {
        if (inside.has(t.id) || (t.once && state.getSwitch(`trigger:${mapId}:${t.id}`)) || (t.requires && !state.check(t.requires))) continue;
        if (t.once) state.setSwitch(`trigger:${mapId}:${t.id}`, true);
        inside = ids; fired.add(`${mapId}/${t.id}`); log(`${mapId}: trigger ${t.id}`);
        const a = news(t.script)?.answers ?? []; run(t.script, state, a, true); known.add(story(state));
        if (state.d.position.map !== mapId || Math.floor(state.d.position.x) !== x || Math.floor(state.d.position.y) !== y) return false;
      }
      inside = ids;
    }
    return true;
  };
  const here = (): [string, number, number] => [state.d.position.map, Math.floor(state.d.position.x), Math.floor(state.d.position.y)];

  for (const m of data.maps.values()) for (const [k, p] of Object.entries(m.puzzles ?? {})) if (state.getPuzzle(k) === undefined) state.setPuzzle(k, p.initial);
  run(data.world.newGame?.script ?? [], state, [], true); maps.add(state.d.position.map); known.add(story(state));
  for (let round = 0, again = 0; round < 6000; round++) {
    // the nearest map (counted in warps) with something new, and the first warp on the way there
    const [m0, x0, y0] = here(), visited = new Set<string>(), queue: { map: string; x: number; y: number; first: [number, number][] | null }[] = [{ map: m0, x: x0, y: y0, first: null }];
    let goal: { t: Target; first: [number, number][] | null } | null = null;
    // when nothing new is left within reach, a puzzle may need a state it has been in before
    const seen = again ? new Set([story(state)]) : known;
    while (queue.length && !goal) {
      const n = queue.shift()!, key = `${n.map}:${[...flood(mapNow(data.getMap(n.map), state), n.x, n.y).from.keys()].sort()[0]}`;
      if (visited.has(key)) continue;
      visited.add(key);
      const t = target(n.map, n.x, n.y, seen);
      if (t) { goal = { t, first: n.first }; break; }
      const m = mapNow(data.getMap(n.map), state), f = flood(m, n.x, n.y);
      for (const w of m.warps) {
        if (w.requires && !state.check(w.requires)) continue;
        for (let y = w.y, ok = false; y < w.y + (w.h ?? 1) && !ok; y++) for (let x = w.x; x < w.x + (w.w ?? 1) && !ok; x++) if (f.from.has(`${x},${y}`)) { ok = true; queue.push({ map: String(w.toMap), x: w.toX, y: w.toY, first: n.first ?? f.way(x, y) }); }
      }
    }
    if (!goal) { if (again || story(state) === "") break; again = 1; continue; }
    if (again && ++again > 40) break;
    if (goal.first) {
      if (!walk(goal.first)) continue;
      const [, x, y] = here(), w = data.getMap(m0).warps.find((v) => inZone(v, x, y));
      if (!w) { problems.push(`no warp at ${m0} ${x},${y}`); break; }
      Object.assign(state.d.position, { map: String(w.toMap), x: w.toX + 0.5, y: w.toY + 0.5 }); inside = arrived(); maps.add(String(w.toMap));
      log(`-> ${w.toMap}`);
      continue;
    }
    if (!walk(goal.t.path)) continue;
    if (goal.t.what.startsWith("talk")) { log(`${m0}: ${goal.t.what} ${goal.t.answers}`); run(goal.t.script, state, goal.t.answers, true); const k = story(state); if (!known.has(k)) again = 0; known.add(k); }
  }
  const all = [...data.maps.values()], everyone = all.flatMap((m) => m.npcs.map((n) => `${m.id}/${n.id}`)), zonesAll = all.flatMap((m) => (m.triggers ?? []).filter((t) => t.on === "enter" && t.once).map((t) => `${m.id}/${t.id}`));
  return { chapter: state.d.chapter, steps, battles, maps: [...maps], missedNpcs: everyone.filter((n) => !talked.has(n)), missedTriggers: zonesAll.filter((t) => !fired.has(t)),
    openQuests: data.quests.filter((q) => questStatus(q, state).state !== "complete").map((q) => q.id), state, problems };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const data = await loadGameDataFromDir("data"), t0 = performance.now(), w = walkStory(data, process.argv.includes("--log") ? console.log : undefined);
  console.log(`chapter ${w.chapter}, ${w.maps.length} of ${data.maps.size} maps, ${w.steps} tiles walked, ${w.battles.length} battles won, ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  for (const [k, v] of [["never met", w.missedNpcs], ["never triggered", w.missedTriggers], ["quests left open", w.openQuests], ["problems", w.problems]] as const) if (v.length) console.log(`${k}: ${v.join(", ")}`);
}
