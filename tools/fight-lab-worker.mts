/** One process of tools/fight-lab.mjs: works out what the player can own at a point of the story, looks for good teams and plays them against a fight. */
import { Battle } from "../src/battle/battle";
import { chooseActions, pickReplacement } from "../src/battle/ai";
import { type Creature, createCreature, creatureFromTrainerMon, STAT_KEYS } from "../src/core/creature";
import type { GameData } from "../src/core/data";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import { randInt, SeededRng } from "../src/core/rng";
import { rememberable, tabletFails } from "../src/core/training";
import type { Id, MoveDef, StatKey, TrainerDef, TrainerMon } from "../src/core/types";

interface Adds { maps?: Id[]; species?: Id[]; oneOf?: Id[]; held?: Record<Id, number>; tablets?: Id[]; stones?: Id[]; inherited?: boolean; mints?: boolean; training?: boolean; hidden?: boolean; mega?: boolean }
export interface Checkpoint { id: Id; trainer?: Id; boss?: Id; second?: Id; partner?: Id; level: number; size?: number; map?: Id; adds?: Adds }
interface Build { line: Id; group: number; id: Id; abilities: Id[]; moves: { m: MoveDef; w: number }[] }
interface Pool { builds: Build[]; held: Record<Id, number>; mints: boolean; training: boolean }
interface Entry { team: TrainerMon[]; n: number; sum: number; wins: number }

const job = JSON.parse(process.argv[2]) as { checkpoints: Checkpoint[]; id: Id; phase: "search" | "confirm"; seed: number; seconds: number; teams?: TrainerMon[][]; pilot?: number };
const data: GameData = await loadGameDataFromDir("data");
const rng = new SeededRng(job.seed), until = performance.now() + job.seconds * 1000;
const pick = <T,>(a: T[]): T => a[randInt(rng, 0, a.length - 1)];
const weighted = <T,>(a: T[], w: (x: T) => number): T => { let r = rng.next() * a.reduce((s, x) => s + w(x), 0); for (const x of a) { r -= w(x); if (r <= 0) return x; } return a[a.length - 1]; };

function moveWeight(sp: Id, m: MoveDef): number {
  const s = data.getSpecies(sp);
  if (m.category === "status") return 18;
  const hits = m.multiHit ? m.multiHit.hits ?? ((m.multiHit.min ?? 2) + (m.multiHit.max ?? 5)) / 2 : 1;
  const stat = m.category === "physical" ? s.baseStats.atk : s.baseStats.spa, best = Math.max(s.baseStats.atk, s.baseStats.spa);
  return (((m.power || 50) * hits * (m.accuracy ?? 100)) / 100) * (s.types.includes(m.type) ? 1.5 : 1) * (stat / best) * (m.charge || m.recharge || m.userFaints ? 0.5 : 1) * ((m.priority ?? 0) > 0 ? 1.3 : 1);
}

function buildPool(): { cp: Checkpoint; pool: Pool } {
  const at = job.checkpoints.findIndex((c) => c.id === job.id);
  if (at < 0) throw new Error(`no fight ${job.id} in tools/fight-lab.json`);
  const cp = job.checkpoints[at], base = new Map<Id, number>(), held: Record<Id, number> = {}, tablets = new Set<Id>(), stones = new Set<Id>();
  let inherited = false, mints = false, training = false, hidden = false, group = 0;
  for (const { adds: a } of job.checkpoints.slice(0, at + 1)) {
    if (!a) continue;
    for (const m of a.maps ?? []) for (const e of data.getMap(m).encounters?.table ?? []) if (!base.has(String(e.speciesId))) base.set(String(e.speciesId), 0);
    for (const s of a.species ?? []) base.set(s, 0);
    if (a.oneOf) { group++; for (const s of a.oneOf) base.set(s, group); }
    for (const [i, n] of Object.entries(a.held ?? {})) { data.getItem(i); held[i] = (held[i] ?? 0) + n; }
    for (const t of a.tablets ?? []) { data.getMove(t); tablets.add(t); }
    for (const s of a.stones ?? []) { data.getItem(s); stones.add(s); }
    inherited ||= !!a.inherited; mints ||= !!a.mints; training ||= !!a.training; hidden ||= !!a.hidden;
  }
  const builds: Build[] = [];
  for (const [line, g] of base) {
    // every stage it can have reached, each with the moves of the stages before
    const go = (id: Id, before: Id[]) => {
      const c = createCreature(data, { speciesId: id, level: cp.level, rng }); c.moves = [];
      const moves = new Set([...before, ...rememberable(data, c, inherited), ...[...tablets].filter((t) => !tabletFails(data, c, t))]);
      const next = data.getSpecies(id).evolutions.filter((e) => data.species.has(String(e.to)) && (e.method === "level" || e.method === "level_gender" ? cp.level >= (e.level ?? 1) : e.method === "item" ? stones.has(String(e.item)) : e.method === "happiness" ? cp.level >= 20 : false));
      if (!next.length || held.eviolite) {
        const sp = data.getSpecies(id), list = [...moves].map((m) => ({ m: data.getMove(m), w: moveWeight(id, data.getMove(m)) }));
        builds.push({ line, group: g, id, abilities: [...sp.abilities, ...(hidden && sp.hiddenAbility ? [sp.hiddenAbility] : [])], moves: list });
      }
      for (const e of next) go(String(e.to), [...moves]);
    };
    go(line, []);
  }
  return { cp, pool: { builds, held, mints, training } };
}
const { cp, pool } = buildPool();
const size = cp.size ?? Math.min(6, new Set(pool.builds.map((b) => b.group || b.line)).size);

const strong = (b: Build) => { const s = data.getSpecies(b.id).baseStats; return STAT_KEYS.reduce((n, k) => n + s[k], 0); };
function moveset(b: Build): Id[] {
  const left = [...b.moves], out: MoveDef[] = [], take = (f: (m: MoveDef) => boolean) => { const l = left.filter((x) => f(x.m)); if (l.length) { const x = weighted(l, (y) => y.w * y.w); left.splice(left.indexOf(x), 1); out.push(x.m); } };
  const types = data.getSpecies(b.id).types, hits = (m: MoveDef) => m.category !== "status";
  take((m) => hits(m) && types.includes(m.type));
  take((m) => hits(m) && !out.some((o) => o.type === m.type));
  if (rng.next() < 0.6) take((m) => !hits(m)); else take((m) => hits(m) && !out.some((o) => o.type === m.type));
  while (out.length < 4 && left.length) take(() => true);
  return out.map((m) => m.id);
}
function spread(b: Build): Partial<Record<StatKey, number>> {
  const s = data.getSpecies(b.id).baseStats, off: StatKey = s.atk >= s.spa ? "atk" : "spa";
  return pick<Partial<Record<StatKey, number>>>([{ [off]: 252, spe: 252, hp: 4 }, { hp: 252, [off]: 252, spd: 4 }, { hp: 252, def: 252, spd: 4 }, { hp: 252, spd: 252, def: 4 }]);
}
function nature(b: Build): Id {
  if (!pool.mints) return "hardy";
  const s = data.getSpecies(b.id).baseStats, off = s.atk >= s.spa ? "atk" : "spa", drop = off === "atk" ? "spa" : "atk";
  const good = [...data.natures.values()].filter((n) => n.minus === drop && n.plus !== drop);
  return pick(good).id;
}
const itemsFree = (team: TrainerMon[]) => Object.keys(pool.held).filter((i) => team.filter((m) => m.item === i).length < pool.held[i]);
function member(team: TrainerMon[]): TrainerMon | null {
  const used = new Set(team.map((m) => (m as { line?: Id }).line)), groups = new Set(team.map((m) => (m as { group?: number }).group).filter(Boolean));
  const free = pool.builds.filter((b) => !used.has(b.line) && !groups.has(b.group || -1) && b.moves.some((x) => x.m.category !== "status"));
  if (!free.length) return null;
  const b = weighted(free, (x) => (strong(x) / 100) ** 4), items = itemsFree(team);
  return { speciesId: b.id, level: cp.level, ability: pick(b.abilities), moves: moveset(b), nature: nature(b), evs: pool.training ? spread(b) : {}, item: items.length ? pick(items) : null, line: b.line, group: b.group } as TrainerMon;
}
function randomTeam(): TrainerMon[] { const t: TrainerMon[] = []; while (t.length < size) { const m = member(t); if (!m) break; t.push(m); } return t; }
/** Whatever was caught, with the moves it happens to have and nothing to hold. */
function carelessTeam(): TrainerMon[] { return randomTeam().map((m) => ({ ...m, moves: undefined, item: null, nature: undefined, evs: {}, ability: undefined })); }
function mutate(t: TrainerMon[]): TrainerMon[] {
  const out: TrainerMon[] = t.map((m) => ({ ...m, moves: [...(m.moves ?? [])] })), i = randInt(rng, 0, out.length - 1), m = out[i], b = pool.builds.find((x) => x.id === m.speciesId && x.line === (m as { line?: Id }).line)!;
  const r = rng.next();
  if (r < 0.28) { const rest = out.filter((_, j) => j !== i), n = member(rest); if (n) out[i] = n; }
  else if (r < 0.62) { const left = b.moves.filter((x) => !m.moves!.includes(x.m.id)); if (left.length) m.moves![randInt(rng, 0, m.moves!.length - 1)] = weighted(left, (x) => x.w).m.id; }
  else if (r < 0.78) { m.item = null; const items = itemsFree(out); if (items.length) m.item = pick(items); }
  else if (r < 0.92) { const j = randInt(rng, 0, out.length - 1); [out[i], out[j]] = [out[j], out[i]]; }
  else { m.ability = pick(b.abilities); m.nature = nature(b); if (pool.training) m.evs = spread(b); }
  return out;
}

const trainer = cp.trainer ? data.getTrainer(cp.trainer) : undefined, second = cp.second ? data.getTrainer(cp.second) : undefined, boss = cp.boss ? data.getBoss(cp.boss) : undefined, partner = cp.partner ? data.getTrainer(cp.partner) : undefined;
const foeTier = boss ? boss.aiTier ?? 1 : trainer!.aiTier, mapDef = cp.map ? data.getMap(cp.map) : undefined;
function play(team: TrainerMon[], seed: number, own: number, foeAt: number): { win: number; score: number; turns: number; left: string[] } {
  const r = new SeededRng(seed), make = (l: TrainerMon[]): Creature[] => l.map((m) => creatureFromTrainerMon(data, m, r));
  const party = make(team), foe = boss ? [creatureFromTrainerMon(data, boss.mon!, r)] : make(trainer!.party), from = foe.length;
  if (second) foe.push(...make(second.party));
  const ours = party.length;
  if (partner) party.push(...make(partner.party));
  const b = new Battle(data, party, foe, {
    rng: r, format: partner || second ? "doubles" : boss ? "singles" : (trainer as TrainerDef).format, foeTrainer: trainer, startTerrain: mapDef?.battleTerrain,
    partner: partner ? { trainer: partner, from: ours } : undefined, foePartner: second ? { trainer: second, from } : undefined,
    ...(boss ? { wild: true, foeBosses: [boss], helpers: boss.helpers ? [make(boss.helpers.mons)] : undefined } : {}), teraAllowed: [false, !!trainer?.party.some((p) => p.terastallize)],
  });
  b.start();
  const fill = () => {
    for (let k = 0; k < 12 && !b.ended; k++) {
      const s = [0, 1].map((side) => b.pendingReplacements(side as 0 | 1)), side = s[0].length ? 0 : 1;
      if (!s[side].length) break;
      const bench = b.benchFor(side as 0 | 1, s[side][0]);
      if (!bench.length) break;
      b.replace(side as 0 | 1, s[side][0], pickReplacement(b, side as 0 | 1, bench, side ? foeAt : own));
    }
  };
  fill();
  while (!b.ended && b.turn < 150) { b.runTurn(chooseActions(b, 0, own), chooseActions(b, 1, foeAt)); fill(); }
  const share = (l: Creature[], side: 0 | 1) => l.reduce((n, c, i) => n + Math.max(0, b.sides[side].party[i]?.hp ?? c.hp) / Math.max(1, b.sides[side].party[i]?.maxHp ?? 1), 0) / l.length;
  const win = b.winner === 0 ? 1 : 0;
  return { win, score: win + 0.35 * (share(party, 0) - share(foe, 1)), turns: b.turn, left: foe.filter((_, i) => (b.sides[1].party[i]?.hp ?? 0) > 0).map((c) => c.speciesId) };
}

let seed = job.seed * 100000;
if (job.phase === "search") {
  const add = (e: Entry, games: number) => { for (let i = 0; i < games; i++) { const g = play(e.team, seed++, 2, Math.min(2, foeTier)); e.n++; e.sum += g.score; e.wins += g.win; } return e; };
  const mean = (e: Entry) => e.sum / e.n - 0.25 / Math.sqrt(e.n);
  let careless = 0, cn = 0; const tC = performance.now() + job.seconds * 120;
  while (performance.now() < tC) { careless += play(carelessTeam(), seed++, 1, Math.min(2, foeTier)).win; cn++; }
  let top: Entry[] = [], first = 0, fn = 0; const tF = performance.now() + job.seconds * 200;
  while (performance.now() < tF || top.length < 6) { const e = add({ team: randomTeam(), n: 0, sum: 0, wins: 0 }, 2); first += e.wins; fn += e.n; top.push(e); top.sort((x, y) => mean(y) - mean(x)); top = top.slice(0, 14); }
  let tried = 0;
  while (performance.now() < until) {
    const few = top.reduce((x, y) => (y.n < x.n ? y : x)); if (few.n < 24) add(few, 2);
    const parent = weighted(top, (e) => Math.max(0.02, mean(e) + 0.4) ** 3), e = add({ team: mutate(parent.team), n: 0, sum: 0, wins: 0 }, 2);
    if (mean(e) > mean(top[top.length - 1]) - 0.15) add(e, 3);
    top.push(e); top.sort((x, y) => mean(y) - mean(x)); top = top.slice(0, 14); tried++;
  }
  console.log(JSON.stringify({ careless: [careless, cn], reasonable: [first, fn], tried, builds: pool.builds.length, top: top.filter((e) => e.n >= 6).slice(0, 4).map((e) => ({ team: e.team, n: e.n, rate: e.wins / e.n, score: mean(e) })) }));
} else {
  const res = job.teams!.map(() => ({ n: 0, wins: 0, turns: 0, left: {} as Record<string, number> })); let ms = 0;
  for (let i = 0; performance.now() < until; i = (i + 1) % res.length) {
    const t = performance.now(), g = play(job.teams![i], seed++, job.pilot ?? 3, foeTier), r = res[i]; ms = Math.max(ms, performance.now() - t);
    r.n++; r.wins += g.win; r.turns += g.turns; if (!g.win) for (const s of g.left) r.left[s] = (r.left[s] ?? 0) + 1;
  }
  console.log(JSON.stringify({ res, ms }));
}
