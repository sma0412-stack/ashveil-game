import { frac } from "../core/forms";
import type { MoveDef } from "../core/types";
import { expected } from "./ai";
import type { Battle, BattleCreature, SideId } from "./battle";

/**
 * How a battle will probably end from where it stands, for the expert opponent. What everybody's moves do to everybody is worked out once with
 * the real rules (the book); the rest of the battle is then fought out on those numbers alone: who is faster, who falls after how many hits,
 * who comes in next. That is quick enough to be done for every line the expert considers.
 */
export interface Book {
  /** What each move of one creature takes off another on average, as a share of its full HP: by who, whom and in what state of the field. */
  tolls: Map<string, number[]>;
  kits: Map<string, Kit[]>;
}
/** Stats whose stages count here; a creature's stages are a list in this order. */
const STATS = ["atk", "def", "spa", "spd", "spe"] as const;
/** What the reckoning needs to know of a move. raise: the stages a boosting move gives its user; mend: the share of its HP a healing move gives back. */
interface Kit { physical: boolean; offense: number; theirs: boolean; defense: number; quick: number; wide: boolean; recoil: number; drain: number; raise: number[] | null; mend: number }

interface Fighter {
  c: BattleCreature;
  label: string;
  /** Shares of its full HP: what it has left, and what coming in costs it. */
  hp: number;
  entry: number;
  speed: number;
  /** HP won or lost each turn, and by how much that gets worse from turn to turn. */
  drift: number;
  worse: number;
  /** Turns before it can act, and how often it does act after that. */
  idle: number;
  rate: number;
  /** It survives whatever hits it at full HP. */
  tough: boolean;
  stages: number[];
  kit: Kit[];
  /** The attacks it can choose from. */
  moves: number[];
  /** The stages its best boosting move gives, if it has one, and what its best healing move gives back. */
  raise: number[] | null;
  mend: number;
  /** [foe][move]: what its moves do to each foe. */
  tolls: number[][];
}
interface Arena {
  sides: Fighter[][];
  /** Who stands in each place: an index into the side's list, or -1. */
  at: number[][];
  /** What reduces physical and special damage to each side, and for how many turns. */
  walls: { physical: number; special: number; turns: number }[];
  /** Turns of doubled speed left (the speeds have it in them). */
  wind: number[];
  /** Turns in which the slower goes first. */
  reversed: number;
}
/** One fight on those numbers: what changes in the course of it, by side and creature. */
interface Bout { hp: number[][]; drift: number[][]; idle: number[][]; tough: boolean[][]; stages: number[][][]; raised: number[][]; at: number[][]; turn: number; scale: number[] }

const EVEN = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 };

function stageFactor(n: number): number { return n >= 0 ? (2 + n) / 2 : 2 / (2 - n); }

export function newBook(): Book { return { tolls: new Map(), kits: new Map() }; }

function kitOf(b: Battle, mv: MoveDef): Kit {
  let recoil = 0, drain = 0;
  for (const e of mv.onHitEffects) { if (e.type === "recoil") recoil += frac(e.percentOfDamage ?? 0); else if (e.type === "drain") drain += frac(e.percentOfDamage); }
  const physical = mv.category === "physical", from = mv.statSource, own = mv.category === "status";
  let raise: number[] | null = null, mend = 0;
  if (own) for (const e of mv.onHitEffects) {
    if (e.type === "stat" && e.target === "self" && !e.chance) { const list = STATS.map((k) => e.stats[k] ?? 0); if (list.some((n) => n > 0)) raise = list; }
    else if (e.type === "heal" && e.target !== "target") mend = frac(e.percent); else if (e.type === "rest") mend = 0.4;
  }
  return {
    physical, offense: STATS.findIndex((k) => k === (from?.attackStat ?? (physical ? "atk" : "spa"))), theirs: from?.attacker === "target",
    defense: STATS.findIndex((k) => k === (from?.defenseStat ?? (physical ? "def" : "spd"))), quick: mv.priority, wide: mv.target === "allAdjacent" || mv.target === "allAdjacentFoes", recoil, drain, raise, mend,
  };
}

/** What u's moves take off t, stages and screens aside (those change from turn to turn). */
function tollsOn(b: Battle, u: BattleCreature, t: BattleCreature): number[] {
  const ub = u.boosts, tb = t.boosts, side = b.ownSide(t), kept = side.conditions;
  u.boosts = { ...EVEN };
  t.boosts = { ...EVEN };
  side.conditions = new Map();
  const out = u.ref.moves.map((m) => {
    const mv = b.data.getMove(m.id);
    return mv.category === "status" || mv.userFaints || mv.firstTurnOnly || mv.fixedDamage?.kind === "userHp" || mv.fixedDamage?.kind === "counter" ? 0 : expected(b, u, t, mv) / t.maxHp;
  });
  u.boosts = ub;
  t.boosts = tb;
  side.conditions = kept;
  return out;
}

function fighter(b: Battle, book: Book, c: BattleCreature, index: number, active: boolean): Fighter {
  const moves = c.transformed ? c.ref.moves.map((m) => m.id).join(",") : "", held = b.heldOf(c), safe = !!c.hooks.magicGuard;
  const label = `${c.side}${index}:${c.formId}:${c.ability}:${c.item ?? ""}:${c.types.join("")}:${c.status ?? ""}${moves}`, kits = `${c.side}${index}${moves}`;
  let kit = book.kits.get(kits);
  if (!kit) { kit = c.ref.moves.map((m) => kitOf(b, b.data.getMove(m.id))); book.kits.set(kits, kit); }
  let drift = 0, worse = 0, rate = 1, idle = 0;
  if (c.hooks.poisonHeal && (c.status === "psn" || c.status === "tox")) drift += 1 / 8;
  else if (!safe && c.status === "psn") drift -= 1 / 8;
  else if (!safe && c.status === "tox") { drift -= (1 + (active ? c.toxicCounter : 0)) / 16; worse = 1 / 16; }
  else if (!safe && c.status === "brn") drift -= 1 / 16;
  if (c.status === "par") rate *= 0.75;
  if (c.status === "slp") idle = Math.max(1, c.sleepTurns); else if (c.status === "frz") idle = 3;
  if (held?.endOfTurnHealPercent && (!held.endOfTurnHealTypes || held.endOfTurnHealTypes.some((t) => c.types.includes(t)))) drift += frac(held.endOfTurnHealPercent);
  let entry = 0;
  if (active) {
    for (const id of c.volatiles.keys()) {
      const d = b.data.volatiles.get(id);
      if (d?.residual?.damagePercent && !safe) drift -= frac(d.residual.damagePercent);
      if (d?.residual?.healPercent) drift += frac(d.residual.healPercent);
      if (d?.selfHit) rate *= 1 - frac(d.selfHit.chance);
    }
    if (c.volatiles.has("recharge")) idle++;
  } else if (!safe && !held?.hazardImmune) {
    for (const [id, layers] of b.ownSide(c).hazards) {
      const d = b.data.hazards.get(id);
      if (!d || (d.groundedOnly && !b.isGrounded(c))) continue;
      entry += d.kind === "typeScaled" ? (d.basePercent ?? 0) * b.effectiveness(d.type ?? "", c) : d.layerPercents?.[Math.min(layers, d.layerPercents.length) - 1] ?? 0.04;
    }
  }
  const usable = active ? b.validMoves(c) : c.ref.moves.map((_, i) => i).filter((i) => c.ref.moves[i].pp > 0);
  const hits = (physical: boolean): boolean => c.ref.moves.some((m) => b.data.moves.get(m.id)?.category === (physical ? "physical" : "special"));
  let raise: number[] | null = null, mend = 0, most = 0;
  for (const i of usable) {
    const k = kit[i], up = k.raise;
    mend = Math.max(mend, k.mend);
    if (!up) continue;
    const worth = (hits(true) ? up[0] : 0) + (hits(false) ? up[2] : 0) + 0.6 * (up[1] + up[3]) + 0.8 * up[4];
    if (worth > most) { most = worth; raise = up; }
  }
  return {
    c, label, hp: c.hp / c.maxHp + c.shields, entry, speed: b.speed(c) / stageFactor(c.boosts.spe), drift, worse, idle, rate, tough: c.hp === c.maxHp && (!!c.hooks.sturdy || !!held?.surviveAtFullHp),
    stages: STATS.map((k) => c.boosts[k]), kit, moves: usable.filter((i) => c.ref.moves[i] && b.data.getMove(c.ref.moves[i].id).category !== "status"), raise, mend, tolls: [],
  };
}

/** The battle as it stands, in numbers. */
function setUp(b: Battle, book: Book): Arena {
  const field = `@${b.weather?.id ?? ""}|${b.partsKey()}|${b.pseudo.size}`;
  const sides = b.sides.map((s) => {
    const list: Fighter[] = [];
    s.party.forEach((c, i) => { if (c.able) list.push(fighter(b, book, c, i, s.active.includes(c))); });
    return list;
  });
  for (const s of [0, 1]) for (const u of sides[s]) for (const t of sides[1 - s]) {
    const key = `${u.label}>${t.label}${field}`;
    let list = book.tolls.get(key);
    if (!list) { list = tollsOn(b, u.c, t.c); book.tolls.set(key, list); }
    u.tolls.push(list);
  }
  const walls = b.sides.map((s) => {
    const w = { physical: 1, special: 1, turns: 0 };
    for (const [id, turns] of s.conditions) {
      const r = b.data.sideConditions.get(id)?.damageReduction;
      if (!r || r.superEffective) continue;
      const m = s.active.length > 1 ? 2 / 3 : r.multiplier;
      if (r.category !== "special") w.physical = m;
      if (r.category !== "physical") w.special = m;
      w.turns = Math.max(w.turns, turns);
    }
    return w;
  });
  const wind = b.sides.map((s) => { let n = 0; for (const [id, turns] of s.conditions) if ((b.data.sideConditions.get(id)?.speedMultiplier ?? 1) > 1) n = Math.max(n, turns); return n; });
  let reversed = 0;
  for (const [id, turns] of b.pseudo) if (b.data.pseudo.get(id)?.reverseSpeedOrder) reversed = Math.max(reversed, turns);
  return { sides, at: b.sides.map((s, k) => s.active.map((c) => sides[k].findIndex((f) => f.c === c))), walls, wind, reversed };
}

/** What move k of i on side s takes off j, `turn` turns from now, with these stages on either. */
function hit(a: Arena, s: number, i: number, j: number, k: number, us: number[], them: number[], turn: number): number {
  const u = a.sides[s][i], kit = u.kit[k], w = a.walls[1 - s];
  return u.tolls[j][k] * (stageFactor((kit.theirs ? them : us)[kit.offense]) / stageFactor(them[kit.defense])) * u.rate * (w.turns > turn ? (kit.physical ? w.physical : w.special) : 1);
}

/** Its speed `turn` turns from now, below 0 while the slower go first. */
function pace(a: Arena, s: number, i: number, us: number[], turn: number): number {
  const wind = a.wind[s], n = (a.sides[s][i].speed * stageFactor(us[4])) / (wind > 0 && turn >= wind ? 2 : 1);
  return a.reversed > turn ? -n : n;
}

/** The move it would use on j, who has `hp` left: the one that takes the most, or a quick one if that is enough. -1: nothing works. */
function pick(a: Arena, s: number, i: number, j: number, hp: number, us: number[], them: number[], scale: number, turn: number): number {
  let best = -1, most = 0;
  for (const k of a.sides[s][i].moves) {
    const n = hit(a, s, i, j, k, us, them, turn) * scale, x = n >= hp ? 2 + a.sides[s][i].kit[k].quick : n;
    if (x > most) { most = x; best = k; }
  }
  return best;
}

/** How a fight between the two alone would end if both only attack: what i has left if it wins, or else what j has left, below 0. */
function brawl(a: Arena, s: number, i: number, j: number, mine: number, theirs: number, us: number[], them: number[], m: number, o: number, turn: number): number {
  if (mine <= 0) return -theirs;
  const u = a.sides[s][i], t = a.sides[1 - s][j], k = pick(a, s, i, j, theirs, us, them, m, turn), l = pick(a, 1 - s, j, i, mine, them, us, o, turn);
  const gives = k < 0 ? 0 : hit(a, s, i, j, k, us, them, turn) * m, takes = l < 0 ? 0 : hit(a, 1 - s, j, i, l, them, us, turn) * o;
  const need = gives > 0 ? Math.ceil(theirs / gives) + u.idle + (t.tough ? 1 : 0) : 99, last = takes > 0 ? Math.ceil(mine / takes) + t.idle + (u.tough ? 1 : 0) : 99;
  if (need >= 99 && last >= 99) return 0;
  const quick = k >= 0 && need === 1 ? u.kit[k].quick : 0, their = l >= 0 && last === 1 ? t.kit[l].quick : 0;
  const first = quick !== their ? quick > their : pace(a, s, i, us, turn) > pace(a, 1 - s, j, them, turn);
  if (first ? need <= last : need < last) return Math.max(0.01, mine - takes * Math.max(0, (first ? need - 1 : need) - t.idle));
  return -Math.max(0.01, theirs - gives * Math.max(0, (first ? last : last - 1) - u.idle));
}

function raisedBy(stages: number[], raise: number[]): number[] { return stages.map((n, k) => Math.max(-6, Math.min(6, n + raise[k]))); }

/** The same when i may boost itself first, once or twice, if that ends better. */
function duel(a: Arena, s: number, i: number, j: number, mine: number, theirs: number, us: number[], them: number[], m: number, o: number, turn: number): number {
  let best = brawl(a, s, i, j, mine, theirs, us, them, m, o, turn);
  const raise = a.sides[s][i].raise;
  if (!raise || a.sides[s][i].idle) return best;
  let hp = mine, now = us;
  for (let k = 0; k < 2 && hp > 0; k++) {
    const l = pick(a, 1 - s, j, i, hp, them, now, o, turn);
    now = raisedBy(now, raise);
    if (l >= 0 && !a.sides[1 - s][j].idle) hp -= hit(a, 1 - s, j, i, l, them, now, turn) * o;
    if (hp > 0) best = Math.max(best, brawl(a, s, i, j, hp, theirs, now, them, m, o, turn));
  }
  return best;
}
/** What it comes to when both may. */
function match(a: Arena, s: number, i: number, j: number, mine: number, theirs: number, us: number[], them: number[], m: number, o: number, turn: number): number {
  const d = duel(a, s, i, j, mine, theirs, us, them, m, o, turn);
  return a.sides[1 - s][j].raise ? (d - duel(a, 1 - s, j, i, theirs, mine, them, us, o, m, turn)) / 2 : d;
}

/** Who comes in for side s: whoever does best against those standing there. -1: nobody is left. */
function nextUp(a: Arena, f: Bout, s: number): number {
  let best = -1, top = -Infinity;
  for (let i = 0; i < a.sides[s].length; i++) {
    if (f.hp[s][i] <= 0 || f.at[s].includes(i)) continue;
    let score = 0, n = 0;
    for (const j of f.at[1 - s]) if (j >= 0 && f.hp[1 - s][j] > 0) { score += duel(a, s, i, j, f.hp[s][i] - a.sides[s][i].entry, f.hp[1 - s][j], f.stages[s][i], f.stages[1 - s][j], f.scale[s], f.scale[1 - s], f.turn); n++; }
    if (!n) score = f.hp[s][i];
    if (score > top) { top = score; best = i; }
  }
  return best;
}

/** What one creature does with its turn: attack whoever it does the most to, or both foes with a wide move; or heal or boost itself while it can afford to. */
function acts(a: Arena, f: Bout, s: number, i: number): void {
  const o = 1 - s, foes = f.at[o].filter((j) => j >= 0 && f.hp[o][j] > 0), u = a.sides[s][i], share = foes.length > 1 ? 0.75 : 1, us = f.stages[s][i];
  let best = -1, on = -1, most = 0, fells = false;
  for (const j of foes) {
    const k = pick(a, s, i, j, f.hp[o][j], us, f.stages[o][j], f.scale[s], f.turn);
    if (k < 0) continue;
    let n = 0, ko = false;
    for (const x of u.kit[k].wide ? foes : [j]) { const h = hit(a, s, i, x, k, us, f.stages[o][x], f.turn) * f.scale[s] * (u.kit[k].wide ? share : 1); if (h >= f.hp[o][x]) ko = true; n += h >= f.hp[o][x] ? f.hp[o][x] + 0.4 : h; }
    if (n > most) { most = n; best = k; on = j; fells = ko; }
  }
  if (!fells && (u.raise || u.mend)) {
    let takes = 0;
    for (const j of foes) { const l = pick(a, o, j, i, f.hp[s][i], f.stages[o][j], us, f.scale[o], f.turn); if (l >= 0) takes += hit(a, o, j, i, l, f.stages[o][j], us, f.turn) * f.scale[o]; }
    if (u.mend > takes && f.hp[s][i] < 0.55) { f.hp[s][i] = Math.min(1, f.hp[s][i] + u.mend); return; }
    if (u.raise && f.raised[s][i] < 2 && f.hp[s][i] > takes * 2.2) { f.stages[s][i] = raisedBy(us, u.raise); f.raised[s][i]++; return; }
  }
  if (best < 0) return;
  const kit = u.kit[best];
  let dealt = 0;
  for (const j of kit.wide ? foes : [on]) {
    const h = Math.min(f.hp[o][j], hit(a, s, i, j, best, us, f.stages[o][j], f.turn) * f.scale[s] * (kit.wide ? share : 1)), holds = f.tough[o][j] && h >= f.hp[o][j];
    dealt += (h * a.sides[o][j].c.maxHp) / u.c.maxHp;
    f.hp[o][j] = holds ? 0.01 : f.hp[o][j] - h;
    f.tough[o][j] = false;
  }
  f.hp[s][i] = Math.min(Math.max(1, f.hp[s][i]), f.hp[s][i] + dealt * (kit.drain - kit.recoil));
}

/** What a side has left: a creature counts for something by being there at all. */
function left(hp: number[]): number { let n = 0; for (const h of hp) if (h > 0) n += 0.35 + 0.65 * h; return n; }

/** Fights it out, with the damage of either side scaled: about how many creatures side 0 has left over at the end (below 0: side 1). */
function fightOut(a: Arena, m: number, o: number): number {
  const f: Bout = {
    hp: a.sides.map((l) => l.map((x) => x.hp)), drift: a.sides.map((l) => l.map((x) => x.drift)), idle: a.sides.map((l) => l.map((x) => x.idle)), tough: a.sides.map((l) => l.map((x) => x.tough)),
    stages: a.sides.map((l) => l.map((x) => x.stages)), raised: a.sides.map((l) => l.map(() => 0)), at: a.at.map((l) => l.slice()), turn: 0, scale: [m, o],
  };
  for (; f.turn < 30; f.turn++) {
    for (let s = 0; s < 2; s++) for (let p = 0; p < f.at[s].length; p++) {
      const i = f.at[s][p];
      if (i >= 0 && f.hp[s][i] > 0) continue;
      const next = nextUp(a, f, s);
      f.at[s][p] = next;
      if (next >= 0 && a.sides[s][next].entry > 0) { f.hp[s][next] = Math.max(0.01, f.hp[s][next] - a.sides[s][next].entry); f.tough[s][next] = false; }
    }
    if (!f.at[0].some((i) => i >= 0) || !f.at[1].some((i) => i >= 0)) break;
    const order: { s: number; i: number; quick: number; speed: number }[] = [];
    for (let s = 0; s < 2; s++) for (const i of f.at[s]) {
      if (i < 0) continue;
      if (f.idle[s][i] > 0) { f.idle[s][i]--; continue; }
      let quick = 0;
      for (const j of f.at[1 - s]) if (j >= 0) { const k = pick(a, s, i, j, f.hp[1 - s][j], f.stages[s][i], f.stages[1 - s][j], f.scale[s], f.turn); if (k >= 0) quick = Math.max(quick, a.sides[s][i].kit[k].quick); }
      order.push({ s, i, quick, speed: pace(a, s, i, f.stages[s][i], f.turn) });
    }
    order.sort((x, y) => y.quick - x.quick || y.speed - x.speed);
    for (const x of order) if (f.hp[x.s][x.i] > 0) acts(a, f, x.s, x.i);
    for (let s = 0; s < 2; s++) for (const i of f.at[s]) if (i >= 0 && f.hp[s][i] > 0) {
      f.hp[s][i] = Math.min(Math.max(1, f.hp[s][i]), f.hp[s][i] + f.drift[s][i]);
      f.drift[s][i] -= a.sides[s][i].worse;
    }
  }
  const n = left(f.hp[0]) - left(f.hp[1]);
  return n + (n > 0 ? 0.5 : n < 0 ? -0.5 : 0);
}

/** Either side's luck, up and down. */
const LUCK = [[1, 1], [0.8, 1.2], [1.2, 0.8], [0.9, 1.1], [1.1, 0.9]];

/**
 * The chance that `side` wins, 0 to 1, from three things: what both sides have left, what they would have left if it were fought out (with a bit
 * of luck either way), and how good an answer each side has to each of the other's creatures. Their weights were fitted to 11,600
 * positions from battles between random teams.
 */
export function outlook(b: Battle, side: SideId, book: Book): number {
  if (b.ended) return b.winner === side ? 1 : b.winner === null ? 0.5 : 0;
  const a = setUp(b, book), mine = a.sides[0], theirs = a.sides[1];
  let out = 0, answers = 0, asked = 0;
  for (const [m, o] of LUCK) out += fightOut(a, m, o) / LUCK.length;
  const top = theirs.map(() => -1), against = mine.map(() => -1);
  for (let i = 0; i < mine.length; i++) for (let j = 0; j < theirs.length; j++) {
    const d = match(a, 0, i, j, mine[i].hp, theirs[j].hp, mine[i].stages, theirs[j].stages, 1, 1, 0);
    top[j] = Math.max(top[j], d);
    against[i] = Math.max(against[i], -d);
  }
  for (const d of top) answers += d / top.length;
  for (const d of against) asked += d / against.length;
  // a curve from 0 to 1 made of nothing but a square root, so that every machine agrees on it to the last digit
  const n = (0.8 * (left(mine.map((x) => x.hp)) - left(theirs.map((x) => x.hp))) + 0.5 * out + 1.5 * (answers - asked)) / 2, p = 0.5 * (1 + n / Math.sqrt(1 + n * n));
  return side === 0 ? p : 1 - p;
}

/**
 * Who of `bench` (party indexes) should come in for `side`. In a battle that is only being tried out (it has a book): whoever does best against
 * those standing there. For real: whoever leaves the side with the best chances.
 */
export function standIn(b: Battle, side: SideId, bench: number[]): number {
  if (bench.length < 2) return bench[0];
  const s = b.sides[side], book = b.book ?? newBook(), place = s.active.findIndex((c) => !c || c.fainted);
  let best = bench[0], top = -Infinity;
  if (b.book || place < 0) {
    const a = setUp(b, book), foes = a.at[1 - side].filter((j) => j >= 0);
    for (const i of bench) {
      const at = a.sides[side].findIndex((f) => f.c === s.party[i]), f = a.sides[side][at];
      let score = foes.length ? 0 : f.hp;
      for (const j of foes) { const t = a.sides[1 - side][j]; score += duel(a, side, at, j, f.hp - f.entry, t.hp, f.stages, t.stages, 1, 1, 0); }
      if (score > top) { top = score; best = i; }
    }
    return best;
  }
  const was = s.active[place];
  for (const i of bench) {
    s.active[place] = s.party[i];
    const n = outlook(b, side, book);
    if (n > top) { top = n; best = i; }
  }
  s.active[place] = was;
  return best;
}
