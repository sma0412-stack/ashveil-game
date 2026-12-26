import { copyTree, scratch } from "../core/copy";
import type { Rng } from "../core/rng";
import type { MoveDef } from "../core/types";
import { chooseFor, expected, matchUp, statusMoveScore } from "./ai";
import type { Action, Battle, BattleCreature, SideId, SlotRef } from "./battle";
import { newBook, outlook, standIn } from "./outlook";

/**
 * The expert opponent (aiTier 3). It tries its options out on copies of the battle, with the real rules, against what the other side is likely
 * to do, and asks after each how the battle will probably end (outlook.ts). Then it takes what does best against a foe that partly does the
 * obvious and partly whatever is hardest to answer.
 *
 * It knows both teams, as players do in tournaments with open team sheets, but never what the other side has chosen for this turn.
 *
 * ponder() sets it up, think() tries one thing at a time (so a game can spread the work over the time the player takes), decide() gives the
 * actions.
 */
interface Option { acts: Action[]; hint: number }
export interface Thinking {
  side: SideId;
  /** In a tag battle: the trainer whose creatures it is about. */
  only?: number;
  /** The battle as it stood; everything is tried on copies of it. */
  root: Battle;
  mine: Option[];
  theirs: Option[];
  /** [mine][theirs]: this side's chances after it, added up, and how often it was tried. */
  value: number[][];
  tried: number[][];
  todo: { i: number; j: number }[];
  round: number;
  /** The options of either side that are still in it after the first round. */
  rows: number[];
  cols: number[];
  seed: number;
}

/** What a copied battle has in common with the one it was copied from: the game's data, what is worked out from it, and what is only ever replaced as a whole. */
const SHARED = new Set(["data", "opts", "boss", "trainer", "rng", "observer", "hooksOverlay", "gassed", "fieldHooksCache", "fieldHeldCache", "partsCache", "roleCache", "crested", "hooksThen", "log", "book", "stats", "evs", "ivs", "bagCrests"]);
/** Switching has to be this much better than staying: the other side's surprises cost whoever comes in the most. */
const SWITCH_COST = 0.04;
/** How often the other side is taken to do what looks best. */
const OBVIOUS = 0.7;
/** Options this close to the best are as good as it. */
const CLOSE = 0.01;

/** A copy of the battle to try things out on. Nobody is asked anything in it, and its luck is its own. */
export function fork(b: Battle, seed: number): Battle {
  const f = copyTree(b, SHARED);
  f.log = [];
  f.observer = undefined;
  f.partsCache = null;
  f.roleCache = null;
  f.levelCap = 1; // nobody learns from what never happened
  f.rng = evenLuck(seed);
  f.opts = { ...b.opts, rng: f.rng, asksWhoComesIn: false, offersShift: false };
  for (const s of f.sides) for (const c of s.party) f.tie(c);
  return f;
}

/** Luck as a careful player reckons with it: neither a critical hit nor the miss of a move that hardly ever misses. */
function evenLuck(seed: number): Rng {
  const r = { at: 1 + (seed % 2147483646) };
  return { next: () => { r.at = (r.at * 16807) % 2147483647; return 0.1 + (r.at / 2147483647) * 0.8; } };
}

/** Sends in whoever is needed on the player's side of a copy (the battle itself does it for the other one). */
function fillIn(b: Battle): void {
  for (let k = 0; k < 6 && !b.ended; k++) {
    const gaps = b.pendingReplacements(0);
    if (!gaps.length) return;
    const bench = b.benchFor(0, b.teamAt(0, gaps[0]));
    if (!bench.length) return;
    b.replace(0, gaps[0], standIn(b, 0, bench));
  }
}

/** What one creature could do this turn, the most promising first. */
function slotOptions(b: Battle, c: BattleCreature, slot: number, most: number): { a: Action; hint: number }[] {
  if (c.noChoice) return [{ a: { kind: "move", slot, moveIndex: 0 }, hint: 0 }];
  const foes = b.foeSide(c).active.filter((x): x is BattleCreature => !!x && !x.fainted), ally = b.allyOf(c);
  const ref = (t: BattleCreature): SlotRef => ({ side: t.side, slot: b.sides[t.side].active.indexOf(t) });
  const share = (u: BattleCreature, t: BattleCreature, mv: MoveDef): number => { const n = expected(b, u, t, mv); return n >= t.hp ? 100 + (mv.priority > 0 ? 30 : 10) : (n / t.hp) * 100; };
  // how much of it the foes could take this turn
  let danger = 0;
  for (const f of foes) { let worst = 0; for (const i of b.validMoves(f)) worst = Math.max(worst, share(f, c, b.data.getMove(f.ref.moves[i].id))); danger += worst; }
  danger = Math.min(100, danger);

  const attacks: { a: Action; hint: number }[] = [], mega = !!b.canMega(c);
  const add = (mv: MoveDef, moveIndex: number, z: boolean) => {
    const wide = mv.target === "allAdjacent" || mv.target === "allAdjacentFoes";
    let spread = 0;
    if (wide && mv.category !== "status") {
      for (const f of foes) spread += Math.min(100, share(c, f, mv)) * (foes.length > 1 ? 0.75 : 1);
      if (ally && mv.target === "allAdjacent") spread -= Math.min(100, share(c, ally, mv)) * 1.1;
    }
    for (const t of foes) {
      const guard = mv.onHitEffects.some((e) => e.type === "volatile" && !!b.data.volatiles.get(e.volatile)?.protect);
      let hint = mv.category === "status" ? statusMoveScore(b, c, mv, t) : wide ? spread : share(c, t, mv);
      if (guard && hint > 0) hint = foes.length > 1 || ally ? 15 + danger * 0.4 : hint + danger * 0.15;
      if (z) hint -= 12; // it is gone afterwards
      if (hint > 0) attacks.push({ a: { kind: "move", slot, moveIndex, target: ref(t), mega, ...(z ? { z: true } : {}) }, hint });
      if (wide || mv.category === "status" && !["normal", "any", "foe"].includes(mv.target)) break;
    }
    // something for its partner (a cure, a boost)
    if (ally && mv.category === "status" && ["normal", "any"].includes(mv.target) && mv.onHitEffects.some((e) => e.type === "heal" && e.target === "target") && ally.hp < ally.maxHp * 0.6) attacks.push({ a: { kind: "move", slot, moveIndex, target: ref(ally), mega }, hint: 60 });
  };
  const valid = b.validMoves(c);
  for (const i of valid) add(b.data.getMove(c.ref.moves[i].id), i, false);
  const crystal = b.crystalOf(c);
  if (crystal) (crystal.moves ?? c.ref.moves).forEach((_, i) => { if (b.canZ(c, i)) add(b.zForm(c, i)!, i, true); });
  attacks.sort((x, y) => y.hint - x.hint);
  const out = attacks.slice(0, most);
  // Terastallizing now or later is a choice of its own, for its best moves
  if (b.canTera(c) && (c.side === 0 || b.teraPlanned(c))) for (const o of attacks.slice(0, 2)) if (o.a.kind === "move" && !o.a.z) out.push({ a: { ...o.a, mega: false, tera: true }, hint: o.hint + 5 });
  if (!out.length) out.push({ a: { kind: "move", slot, moveIndex: valid[0] ?? 0, target: foes[0] ? ref(foes[0]) : undefined, mega }, hint: 0 });

  if (b.canSwitchOut(c) && foes.length) {
    const bench = b.benchOf(c).map((i) => ({ i, worth: foes.reduce((n, f) => n + matchUp(b, b.ownSide(c).party[i], f), 0) / foes.length }));
    bench.sort((x, y) => y.worth - x.worth);
    for (const x of bench.slice(0, 3)) out.push({ a: { kind: "switch", slot, partyIndex: x.i }, hint: 20 * x.worth + danger * 0.45 - 12 });
  }
  return out;
}

/** What a side could do this turn, the most promising first. only: just this trainer's creatures choose, the rest do the obvious thing. */
function sideOptions(b: Battle, side: SideId, most: number, only: number | undefined): Option[] {
  const s = b.sides[side], fixed: Action[] = [];
  // what the other trainer of a tag battle is likely to do
  if (only !== undefined) s.active.forEach((c, slot) => { if (c && !c.fainted && c.team !== only) fixed.push(chooseFor(b, c, slot, 2, new Set())); });
  let list: Option[] = [{ acts: [], hint: 0 }];
  const slots = s.active.map((c, i) => i).filter((i) => { const c = s.active[i]; return !!c && !c.fainted && (only === undefined || c.team === only); });
  for (const slot of slots) {
    const c = s.active[slot]!, own = slotOptions(b, c, slot, slots.length > 1 ? 5 : 6), next: Option[] = [];
    for (const o of list) for (const x of own) {
      const a = x.a, before = o.acts[0];
      if (before && a.kind === "switch" && before.kind === "switch" && before.partyIndex === a.partyIndex) continue;
      if (before && a.kind === "move" && before.kind === "move" && ((a.z && before.z) || (a.tera && before.tera))) continue;
      let hint = o.hint + x.hint;
      // two attacks on the same foe: worth more if only both together take it down, less if one would have been enough
      if (before && a.kind === "move" && before.kind === "move" && a.target && before.target && a.target.side !== side && a.target.side === before.target.side && a.target.slot === before.target.slot) {
        if (o.hint >= 100 && x.hint >= 100) hint -= 70; else if (o.hint < 100 && x.hint < 100 && hint >= 100) hint += 35;
      }
      // both out of the way at once gives the turn away
      if (before && a.kind === "switch" && before.kind === "switch") hint -= 25;
      next.push({ acts: [...o.acts, a], hint });
    }
    list = next;
  }
  list.sort((x, y) => y.hint - x.hint);
  // some of each kind stay in, however unlikely they look
  const kept = list.slice(0, most), leaves = (o: Option) => o.acts.some((a) => a.kind === "switch");
  if (list.length > most) {
    for (const want of [list.filter(leaves), list.filter((o) => !leaves(o))]) if (want.length && !kept.includes(want[0])) kept[kept.length - 1] = want[0];
  }
  return kept.map((o) => ({ acts: [...o.acts, ...fixed], hint: o.hint }));
}

/** Starts working out what to do. only: just this trainer's creatures choose. */
export function ponder(b: Battle, side: SideId, only?: number): Thinking {
  const seed = Math.floor(b.rng.next() * 1000000), root = fork(b, seed);
  root.book = newBook();
  const many = root.multi, mine = sideOptions(root, side, many ? 12 : 9, only), theirs = sideOptions(root, side === 0 ? 1 : 0, many ? 8 : 7, undefined);
  const t: Thinking = { side, only, root, mine, theirs, value: mine.map(() => theirs.map(() => 0)), tried: mine.map(() => theirs.map(() => 0)), todo: [], round: 0, rows: [], cols: [], seed };
  if (mine.length > 1) {
    // first everything against the two likeliest answers, and every answer to the two best-looking options
    mine.forEach((_, i) => theirs.slice(0, 2).forEach((_o, j) => t.todo.push({ i, j })));
    theirs.forEach((_, j) => { if (j >= 2) for (let i = 0; i < Math.min(2, mine.length); i++) t.todo.push({ i, j }); });
  }
  return t;
}

/** Tries one thing out; true once there is nothing left to try. */
export function think(t: Thinking): boolean {
  const next = t.todo.pop();
  if (next) {
    const { i, j } = next, n = t.tried[i][j];
    t.value[i][j] += scratch(() => playOut(t, i, j, t.seed + 7919 * (n + 1)));
    t.tried[i][j] = n + 1;
    return false;
  }
  if (t.round >= 2 || t.mine.length < 2) return true;
  t.round++;
  // then the best of both against each other, twice
  if (t.round === 1) {
    const known = Math.min(2, t.theirs.length), own = Math.min(2, t.mine.length);
    t.rows = highest(t.mine.map((_, i) => { let n = 0; for (let j = 0; j < known; j++) n += average(t, i, j); return n; }), t.root.multi ? 5 : 4);
    t.cols = highest(t.theirs.map((_, j) => { let n = 0; for (let i = 0; i < own; i++) n -= average(t, i, j); return n; }), 3);
    for (const j of [0, 1]) if (j < t.theirs.length && !t.cols.includes(j)) t.cols.push(j);
  }
  for (const i of t.rows) for (const j of t.cols) for (let k = t.tried[i][j]; k < t.round + 1; k++) t.todo.push({ i, j });
  return false;
}
function average(t: Thinking, i: number, j: number): number { return t.value[i][j] / t.tried[i][j]; }
/** The places of the highest numbers of a list. */
function highest(list: number[], most: number): number[] {
  const order = list.map((n, k) => ({ n, k }));
  order.sort((x, y) => y.n - x.n);
  return order.slice(0, most).map((x) => x.k);
}

/** Plays option i against answer j on a copy, and says how this side's chances stand then. */
function playOut(t: Thinking, i: number, j: number, seed: number): number {
  const f = fork(t.root, seed), a = t.mine[i].acts, o = t.theirs[j].acts;
  if (t.side === 0) f.runTurn(a, o); else f.runTurn(o, a);
  fillIn(f);
  return outlook(f, t.side, f.book!);
}

/** What it settled on. */
export function decide(t: Thinking): Action[] {
  if (t.mine.length < 2) return t.mine[0]?.acts ?? [];
  const value = t.rows.map((i) => { const cost = SWITCH_COST * t.mine[i].acts.filter((a) => a.kind === "switch").length; return t.cols.map((j) => average(t, i, j) - cost); });
  const hardest = hardestMix(value), looks = t.cols.map((j) => { const x = 30 + Math.max(0, Math.min(120, t.theirs[j].hint)); return x * x * x * x; }), all = looks.reduce((n, x) => n + x, 0);
  const theirs = looks.map((x, y) => (OBVIOUS * x) / all + (1 - OBVIOUS) * hardest[y]);
  const worth = value.map((row) => row.reduce((n, v, y) => n + v * theirs[y], 0)), top = Math.max(...worth);
  // which of those that come out about as good it does can't be foreseen
  const good = t.rows.filter((_, x) => worth[x] >= top - CLOSE);
  return t.mine[good[Math.floor(t.root.rng.next() * good.length)]].acts;
}

/**
 * How often the other side should take each column of a table of results so that this side gets the least out of it: both keep giving the best
 * answer to everything the other has done so far, and the shares settle.
 */
function hardestMix(value: number[][]): number[] {
  const turns = 300, gained = value.map(() => 0), lost = value[0].map(() => 0), share = value[0].map(() => 0);
  let j = 0;
  for (let k = 0; k < turns; k++) {
    share[j] += 1 / turns;
    let i = 0;
    for (let x = 0; x < gained.length; x++) { gained[x] += value[x][j]; if (gained[x] > gained[i]) i = x; }
    j = 0;
    for (let y = 0; y < lost.length; y++) { lost[y] += value[i][y]; if (lost[y] < lost[j]) j = y; }
  }
  return share;
}

/** Gets the experts on a side going at the start of a turn. A game works on it with think() and hands the lot to chooseActions(). */
export function ponderAll(b: Battle, side: SideId, tier: number): Thinking[] {
  const s = b.sides[side], out: Thinking[] = [];
  s.teams.forEach((t, i) => {
    if ((i ? t.trainer!.aiTier : tier) >= 3 && s.active.some((c) => !!c && !c.fainted && c.team === i)) out.push(ponder(b, side, s.teams.length > 1 ? i : undefined));
  });
  return out;
}

/** All of it at once, or what is left of it if that has begun already. */
export function expertActions(b: Battle, side: SideId, only?: number, begun?: Thinking[]): Action[] {
  const t = begun?.find((x) => x.only === only) ?? ponder(b, side, only);
  while (!think(t));
  return decide(t);
}
