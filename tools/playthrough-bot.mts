/**
 * Plays the opening of the game the way a player would, using the real engine: walks with the
 * overworld movement code (pathfinding over tiles), talks to NPCs, runs every script, fights every
 * battle with the battle AI choosing the player's moves, catches a couple of wild creatures, grinds
 * in grass after a loss, and heals at healers. It reports where it got stuck, which battles it lost
 * and the party's levels at each story battle, so balance problems and softlocks show up.
 *
 *   npx tsx tools/playthrough-bot.mts [--starter 0|1|2] [--seed N] [--quiet]
 */
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { GameState } from "../src/overworld/gameState";
import { Overworld } from "../src/overworld/overworld";
import { runScript, type ScriptRequest } from "../src/overworld/script";
import { SeededRng } from "../src/core/rng";
import { Battle, type Action } from "../src/battle/battle";
import { chooseActions } from "../src/battle/ai";
import { createCreature, creatureFromTrainerMon, healCreature, displayName, calcStats, replaceMove, type Creature } from "../src/core/creature";
import { tryEvolve } from "../src/core/evolution";
import type { MapDef, ScriptCmd } from "../src/core/types";

const argv = process.argv.slice(2);
const arg = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d; };
const STARTER = Number(arg("starter", "0"));
const SEED = Number(arg("seed", "12345"));
const QUIET = argv.includes("--quiet");

const data = await loadGameDataFromDir("data");
const state = GameState.fresh(data, SEED);
const rng = new SeededRng(SEED);
const ow = new Overworld(data, state, rng);
const ng = data.world.newGame;
for (const [id, n] of Object.entries(ng?.items ?? {})) state.addItem(id, n);
state.d.money = ng?.money ?? 0;

const report: string[] = [];
const problems: string[] = [];
const log = (s: string) => { if (!QUIET) console.log(s); };
const partyStr = () => state.d.party.map((c) => `${displayName(data, c)} L${c.level} ${c.hp}/${calcStats(data, c).hp}`).join(", ");
let frames = 0;

/** The bot's answer to "forget a move?": drop the weakest move if the new one hits harder. */
function decideMove(c: Creature, moveId: string) {
  const power = (id: string) => data.getMove(id).power || 0;
  let weakest = 0;
  c.moves.forEach((m, i) => { if (power(m.id) < power(c.moves[weakest].id)) weakest = i; });
  if (power(moveId) > power(c.moves[weakest].id)) {
    const old = data.getMove(c.moves[weakest].id).name;
    if (replaceMove(data, c, weakest, moveId)) report.push(`  ${displayName(data, c)} forgot ${old} for ${data.getMove(moveId).name}`);
  }
}

// ------------------------------------------------------------------ battles
function fight(b: Battle, label: string, wild: boolean): boolean {
  b.start();
  let turns = 0;
  const levels = new Map(state.d.party.map((c) => [c.uid, c.level]));
  while (!b.ended && turns < 300) {
    for (const slot of b.pendingReplacements(0)) {
      const i = b.sides[0].party.findIndex((c) => !c.fainted && !c.isActive);
      if (i >= 0) b.replace(0, slot, i);
    }
    if (b.ended) break;
    let mine: Action[] = chooseActions(b, 0, 2);
    // catch new species while the party is small
    const foe = b.sides[1].active[0];
    if (wild && foe && !b.isBossBattle && state.d.party.length + state.d.box.length < 4 && (state.d.bag["capture-orb"] ?? 0) > 0
        && !state.d.party.some((c) => c.speciesId === foe.ref.speciesId) && foe.hp < foe.maxHp * 0.6) {
      state.removeItem("capture-orb");
      mine = [{ kind: "capture", slot: 0, itemId: "capture-orb" }];
    }
    b.runTurn(mine, chooseActions(b, 1, 1));
    turns++;
  }
  if (b.captured) { state.addCreature(b.captured); report.push(`  caught ${displayName(data, b.captured)} L${b.captured.level}`); }
  const won = b.winner === 0 || !!b.captured;
  for (const o of b.moveOffers) decideMove(o.creature, o.move);
  for (const c of state.d.party) if (c.hp > 0 && c.level > (levels.get(c.uid) ?? c.level)) {
    const r = tryEvolve(data, c, { kind: "levelUp", switches: state.d.switches });
    if (r) report.push(`  evolved into ${data.getSpecies(r.to).name}`);
    for (const m of r?.offered ?? []) decideMove(c, m);
  }
  if (!won && !b.fled) {
    state.d.money = Math.floor(state.d.money / 2);
    state.d.party.forEach((c) => healCreature(data, c));
    const r = state.d.respawn;
    if (r) ow.warpTo(r.map, Math.floor(r.x), Math.floor(r.y)); else ow.warpTo(String(data.world.startMap), Math.floor(data.world.startX), Math.floor(data.world.startY));
  }
  if (!wild || b.isBossBattle) report.push(`${won ? "WON " : "LOST"} ${label} in ${turns} turns; party after: ${partyStr()}`);
  if (turns >= 300) problems.push(`${label}: battle did not end in 300 turns`);
  return won;
}
function trainerBattle(id: string) {
  const t = data.getTrainer(id);
  const foe = t.party.map((p) => creatureFromTrainerMon(data, p, rng));
  const b = new Battle(data, state.d.party, foe, { format: t.format, rng, foeTrainer: t, levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.map.battleTerrain });
  const won = fight(b, `trainer ${t.name} (${t.party.map((p) => `L${p.level}`).join("/")})`, false);
  if (won && t.reward) state.d.money += t.reward;
  return won;
}
function bossBattle(id: string) {
  const def = data.getBoss(id);
  const foe = creatureFromTrainerMon(data, def.mon!, rng);
  const b = new Battle(data, state.d.party, [foe], { format: "singles", rng, wild: true, foeBosses: [def], levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.map.battleTerrain });
  return fight(b, `boss ${id} (L${def.mon!.level})`, true);
}

// ------------------------------------------------------------------ scripts
function play(script: ScriptCmd[], choices: number[] = []): "done" | "aborted" {
  const gen = runScript(script, state, data);
  let input: unknown;
  for (;;) {
    const r = gen.next(input);
    if (r.done) return r.value;
    const req: ScriptRequest = r.value;
    input = undefined;
    if (req.kind === "say") log(`    "${req.text.slice(0, 90)}"`);
    else if (req.kind === "choice") input = choices.shift() ?? 0;
    else if (req.kind === "battle") input = trainerBattle(String(req.trainerId));
    else if (req.kind === "bossBattle") input = bossBattle(req.bossId);
    else if (req.kind === "warp") ow.warpTo(String(req.map), req.x, req.y);
  }
}

// ------------------------------------------------------------------ movement
const map = (): MapDef => ow.map;
function walkable(tx: number, ty: number) {
  const t = map().legend[map().tiles[ty]?.[tx] ?? ""];
  if (!t || t.solid) return false;
  return !ow.visibleNpcs().some((n) => n.x === tx && n.y === ty);
}
function path(goal: (x: number, y: number) => boolean): [number, number][] | null {
  const p = state.d.position;
  const start: [number, number] = [Math.floor(p.x), Math.floor(p.y)];
  const prev = new Map<string, string | null>([[start.join(","), null]]);
  const q: [number, number][] = [start];
  while (q.length) {
    const [x, y] = q.shift()!;
    if (goal(x, y)) {
      const out: [number, number][] = [];
      let k: string | null = `${x},${y}`;
      while (k) { const [a, b] = k.split(",").map(Number); out.unshift([a, b]); k = prev.get(k)!; }
      return out;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, nk = `${nx},${ny}`;
      if (prev.has(nk) || !walkable(nx, ny)) continue;
      // don't stroll through doors and exits on the way somewhere else
      if (!goal(nx, ny) && map().warps.some((w) => nx >= w.x && nx < w.x + (w.w ?? 1) && ny >= w.y && ny < w.y + (w.h ?? 1))) continue;
      prev.set(nk, `${x},${y}`);
      q.push([nx, ny]);
    }
  }
  return null;
}
/** Feeds movement input toward (x, y) until reached; handles any event on the way. Returns false on a warp or event (replan). */
function stepTo(x: number, y: number, mapId: string): boolean {
  for (let f = 0; f < 600; f++) {
    const p = state.d.position;
    if (p.map !== mapId) return false;
    const dx = x - p.x, dy = y - p.y;
    if (Math.abs(dx) < 0.06 && Math.abs(dy) < 0.06) return true;
    const ix = Math.abs(dx) > 0.05 ? Math.sign(dx) : 0, iy = Math.abs(dy) > 0.05 ? Math.sign(dy) : 0;
    frames++;
    const ev = ow.update(1 / 60, ix, iy, false);
    if (!ev) continue;
    if (ev.kind === "warped") return false;
    if (ev.kind === "encounter") {
      const b = new Battle(data, state.d.party, [ev.wild], { format: "singles", rng, wild: true, levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.map.battleTerrain });
      fight(b, `wild ${displayName(data, ev.wild)}`, true);
      return false;
    }
    if (ev.kind === "trigger") { log(`  trigger ${ev.id}`); play(ev.script); return false; }
  }
  problems.push(`stuck walking to ${x.toFixed(1)},${y.toFixed(1)} on ${mapId} at ${state.d.position.x.toFixed(2)},${state.d.position.y.toFixed(2)}`);
  return false;
}
function walkPath(goal: (x: number, y: number) => boolean, what: string): boolean {
  for (let attempt = 0; attempt < 60; attempt++) {
    const route = path(goal);
    if (!route) { problems.push(`no path on ${map().id} to ${what} from ${state.d.position.x.toFixed(1)},${state.d.position.y.toFixed(1)}`); return false; }
    const mapId = String(map().id);
    let ok = true;
    for (const [tx, ty] of route.slice(1)) if (!stepTo(tx + 0.5, ty + 0.5, mapId)) { ok = false; break; }
    if (ok) return true;
    if (state.d.position.map !== mapId) return true; // warped (maybe intended), let the caller check
    if (problems.at(-1)?.startsWith("stuck")) return false;
  }
  return false;
}

function talk(npcId: string, choices: number[] = []) {
  const n = ow.visibleNpcs().find((x) => x.id === npcId);
  if (!n) { problems.push(`${npcId} is not visible on ${map().id}`); return false; }
  const counterAt = (x: number, y: number) => !!map().legend[map().tiles[y]?.[x] ?? ""]?.counter;
  // next to the NPC, or straight across a counter from it
  const adj = (x: number, y: number) => Math.abs(x - n.x) + Math.abs(y - n.y) === 1 ||
    (Math.abs(x - n.x) + Math.abs(y - n.y) === 2 && (x === n.x || y === n.y) && counterAt((x + n.x) / 2, (y + n.y) / 2));
  // a lost wild battle on the way wakes the party elsewhere: walk back and try again
  const home = String(map().id);
  let there = false;
  for (let i = 0; i < 4 && !there; i++) {
    if (String(map().id) !== home && !goWarp(home)) continue;
    if (!walkPath(adj, npcId)) return false;
    const q = state.d.position;
    there = String(map().id) === home && adj(Math.floor(q.x), Math.floor(q.y));
  }
  const p = state.d.position;
  const dx = n.x + 0.5 - p.x, dy = n.y + 0.5 - p.y;
  const horiz = Math.abs(dx) > Math.abs(dy);
  for (let i = 0; i < 8; i++) ow.update(1 / 60, horiz ? Math.sign(dx) : 0, horiz ? 0 : Math.sign(dy), false);
  const facing = ow.facingNpc();
  if (facing?.id !== npcId) { problems.push(`facing ${facing?.id ?? "nothing"} instead of ${npcId} at ${state.d.position.x.toFixed(2)},${state.d.position.y.toFixed(2)} heading ${ow.heading.toFixed(2)}`); return false; }
  log(` talk ${npcId}`);
  return play(facing.script, choices) === "done";
}
function goWarp(toMap: string) {
  const w = map().warps.find((x) => String(x.toMap) === toMap);
  if (!w) { problems.push(`no warp to ${toMap} on ${map().id}`); return false; }
  const from = String(map().id);
  walkPath((x, y) => x >= w.x && x < w.x + (w.w ?? 1) && y >= w.y && y < w.y + (w.h ?? 1), `warp to ${toMap}`);
  // knocked out by a wild creature on the way: the caller retries from wherever the player woke
  if (String(map().id) !== from && String(map().id) !== toMap) { log(`  (interrupted on the way to ${toMap})`); return false; }
  // step into the zone if the path ended on its edge
  for (let i = 0; i < 120 && state.d.position.map !== toMap; i++) {
    const p = state.d.position;
    ow.update(1 / 60, Math.sign(w.x + (w.w ?? 1) / 2 - p.x), Math.sign(w.y + (w.h ?? 1) / 2 - p.y), false);
  }
  if (state.d.position.map !== toMap) { problems.push(`warp to ${toMap} did not happen (switches?) from ${map().id} ${state.d.position.x.toFixed(1)},${state.d.position.y.toFixed(1)}`); return false; }
  log(`== ${toMap}`);
  return true;
}
function walkTo(tx: number, ty: number) { return walkPath((x, y) => x === tx && y === ty, `${tx},${ty}`); }
/** A Hearthspring: the interior map and the map its door is on. */
type Healer = { spring: string; outside: string; grindVia?: string };
/** Walks into the Hearthspring, rests, and walks back to the map it started on. */
function heal(h: Healer) {
  const home = String(map().id);
  if (home !== h.outside && home !== h.spring) goWarp(h.outside);
  if (String(map().id) !== h.spring) goWarp(h.spring);
  talk("spring-keeper");
  goWarp(h.outside);
  if (String(map().id) !== home && home !== h.spring) goWarp(home);
}
/** After a whiteout the player wakes inside the Hearthspring: walk back out. */
function leaveSpring(h: Healer | null) { if (h && String(map().id) === h.spring) goWarp(h.outside); }
function healIfHurt(healer: Healer | null) {
  const low = state.d.party.some((c) => c.hp < calcStats(data, c).hp * 0.7);
  if (low && healer) heal(healer);
}
/** Walks back and forth in the map's grass for a number of encounters. */
function grind(encounters: number, healer: Healer | null) {
  const grass: [number, number][] = [];
  map().tiles.forEach((row, y) => [...row].forEach((ch, x) => { if (map().legend[ch]?.grass && walkable(x, y)) grass.push([x, y]); }));
  if (!grass.length) return;
  const before = report.length;
  let n = 0;
  const where = String(map().id);
  for (let i = 0; i < 400 && n < encounters; i++) {
    leaveSpring(healer);
    if (String(map().id) !== where) break;
    const [gx, gy] = grass[Math.floor(rng.next() * grass.length)];
    const lenBefore = rng.next(); void lenBefore;
    const hp = state.d.party.map((c) => c.hp).join();
    walkTo(gx, gy);
    if (state.d.party.map((c) => c.hp).join() !== hp) n++;
    if (state.d.party.every((c) => c.hp < calcStats(data, c).hp * 0.4)) { if (healer) { heal(healer); if (String(map().id) !== where) break; } }
  }
  report.splice(before, 0, `  grinded ${n} encounters on ${where}: ${partyStr()}`);
}
/** Talk to a battle NPC; on a loss, grind and retry. */
function beat(npcId: string, sw: string, grindMap: Healer, choices: number[] = []) {
  for (let tries = 0; tries < 6 && !state.getSwitch(sw); tries++) {
    healIfHurt(grindMap);
    leaveSpring(grindMap);
    const npcMap = [...data.maps.values()].find((m) => m.npcs.some((x) => x.id === npcId));
    if (npcMap && String(map().id) !== String(npcMap.id)) goWarp(String(npcMap.id));
    talk(npcId, choices);
    if (state.getSwitch(sw)) return true;
    report.push(`  retry ${npcId} after grinding`);
    leaveSpring(grindMap); // a loss wakes the player in the Hearthspring
    if (grindMap.grindVia) {
      const home = npcMap ? String(npcMap.id) : String(map().id);
      if (String(map().id) !== grindMap.grindVia) goWarp(grindMap.grindVia);
      grind(8, grindMap);
      for (let i = 0; i < 3 && String(map().id) !== home; i++) { leaveSpring(grindMap); if (String(map().id) !== home) goWarp(home); }
      heal(grindMap);
    } else grind(6, grindMap);
  }
  if (!state.getSwitch(sw)) problems.push(`could not beat ${npcId} after 6 tries`);
  return state.getSwitch(sw);
}

// ------------------------------------------------------------------ the route
const step = (name: string, fn: () => unknown) => { report.push(`-- ${name}`); fn(); };
ow.warpTo(String(data.world.startMap), Math.floor(data.world.startX), Math.floor(data.world.startY));
const UL: Healer = { spring: "underlevels-spring", outside: "underlevels" }, HF: Healer = { spring: "hearthfall-spring", outside: "hearthfall", grindVia: "underlevels" },
  VC: Healer = { spring: "verdant-spring", outside: "verdant-hollow", grindVia: "verdant-hollow" };
step("Chapter 1: Underlevels", () => {
  talk("nest-box", [STARTER]);
  report.push(`  starter: ${partyStr()}`);
  heal(UL);
  beat("corwin", "ch1-beat-corwin", UL);
  grind(4, UL);
  heal(UL);
  beat("distorted", "ch1-distorted-faced", UL);
  talk("iolanthe");
  heal(UL);
  goWarp("hearthfall");
});
step("Chapter 2: Hearthfall", () => {
  talk("concord-rep");
  talk("choir-rep");
  talk("quartermaster");
  heal(HF);
  beat("nessa", "ch2-met-nessa", HF);
  heal(HF);
  goWarp("wellspring-outer");
});
step("Wellspring outer terminal", () => {
  for (let tries = 0; tries < 6 && !state.getSwitch("beat-drillers"); tries++) {
    if (state.d.position.map !== "wellspring-outer") { heal(HF); goWarp("wellspring-outer"); }
    walkTo(20, 11); walkTo(21, 10);
    if (!state.getSwitch("beat-drillers")) { report.push("  lost at the checkpoint, retrying"); if (state.d.position.map === "hearthfall") grind(0, null); }
  }
  if (!state.getSwitch("beat-drillers")) problems.push("could not get past the drillers checkpoint");
  // heal before heading on, as a player would: the checkpoint fights leave the party hurt
  if (state.d.party.some((c) => c.hp < calcStats(data, c).hp)) heal(HF);
  walkTo(18, 5);
  goWarp("verdant-hollow");
});
step("Chapter 3: Verdant Hollow", () => {
  for (const b of ["bloom-1", "bloom-2", "bloom-3"]) talk(b);
  goWarp("verdant-confluence");
  walkTo(8, 13);
  heal(VC);
  beat("acolyte-1", "beat-acolyte-1", VC);
  heal(VC);
  beat("acolyte-2", "beat-acolyte-2", VC);
  heal(VC);
  beat("keeper", "beat-verdant-keeper", VC);
});

console.log(`\nPLAYTHROUGH (starter ${STARTER}, seed ${SEED}), ${Math.round(frames / 60)}s of walking`);
console.log(report.join("\n"));
console.log(`\nchapter ${state.d.chapter}, money ${state.d.money}, mark: ${state.getSwitch("mark-verdant-hollow")}`);
console.log(problems.length ? `\nPROBLEMS:\n- ${problems.join("\n- ")}` : "\nNo problems found.");
process.exitCode = problems.length ? 1 : 0;
