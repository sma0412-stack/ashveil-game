import type { Action, Battle, BattleCreature, SideId, SlotRef } from "./battle";

/**
 * Trainer AI. Tier 0: random legal move. Tier 1: highest expected damage.
 * Tier 2: tier 1 plus KO awareness, priority when slower, field/setup moves on turn 1,
 * mega/Z usage, and switching out of hopeless matchups.
 */
export function chooseActions(b: Battle, side: SideId, tier: number): Action[] {
  const actions: Action[] = [];
  const s = b.sides[side];
  const reservedSwitch = new Set<number>();
  s.active.forEach((c, slot) => {
    if (!c || c.fainted) return;
    actions.push(chooseFor(b, c, slot, tier, reservedSwitch));
  });
  return actions;
}

function expected(b: Battle, user: BattleCreature, target: BattleCreature, moveIndex: number) {
  const mv = b.data.getMove(user.ref.moves[moveIndex].id);
  if (mv.category === "status") return 0;
  const { type, powerMult, ignoreTypeChart } = b.resolveMoveType(user, mv);
  const hits = mv.multiHit ? (mv.multiHit.hits ?? ((mv.multiHit.min ?? 2) + (mv.multiHit.max ?? 5)) / 2) : 1;
  const { damage } = b.computeDamage(user, target, mv, {
    moveType: type, power: Math.floor(mv.power * powerMult), spread: false, crit: false, roll: 7, ignoreTypeChart,
  });
  const absorbed = target.hooks.onTryHit?.absorbType === type;
  return absorbed ? -1 : damage * hits * ((mv.accuracy ?? 100) / 100);
}

function chooseFor(b: Battle, c: BattleCreature, slot: number, tier: number, reserved: Set<number>): Action {
  const valid = b.validMoves(c);
  const foes = b.foeSide(c).active.filter((x): x is BattleCreature => !!x && !x.fainted);
  if (valid.length === 0 || foes.length === 0) return { kind: "move", slot, moveIndex: 0 };
  const ref = (t: BattleCreature): SlotRef => ({ side: t.side, slot: b.sides[t.side].active.indexOf(t) });
  const mega = !!b.canMega(c);

  if (tier <= 0) {
    const mi = valid[Math.floor(b.rng.next() * valid.length)];
    return { kind: "move", slot, moveIndex: mi, target: ref(foes[Math.floor(b.rng.next() * foes.length)]), mega };
  }

  let best = { score: -Infinity, moveIndex: valid[0], target: foes[0] };
  for (const mi of valid) {
    const mv = b.data.getMove(c.ref.moves[mi].id);
    for (const t of foes) {
      let score = expected(b, c, t, mi);
      if (tier >= 2) {
        if (score >= t.hp) score = 10000 + (mv.priority > 0 ? 500 : 0) + score / 100; // prefer the KO, priority if possible
        if (mv.category === "status") score = statusMoveScore(b, c, mv.id);
        if (c.volatiles.has("torment") && c.lastMoveId === mv.id) score = -Infinity;
      }
      if (score > best.score) best = { score, moveIndex: mi, target: t };
    }
  }

  if (tier >= 2 && best.score <= 0) {
    // nothing useful to do: switch to a bench creature if any
    const bench = b.benchFor(c.side).filter((i) => !reserved.has(i));
    if (bench.length) { reserved.add(bench[0]); return { kind: "switch", slot, partyIndex: bench[0] }; }
  }
  const mv = b.data.getMove(c.ref.moves[best.moveIndex].id);
  const z = tier >= 2 && b.canZ(c, mv) && best.score < best.target.hp * 2;
  return { kind: "move", slot, moveIndex: best.moveIndex, target: ref(best.target), mega: tier >= 1 && mega, z };
}

function statusMoveScore(b: Battle, c: BattleCreature, moveId: string): number {
  const mv = b.data.getMove(moveId);
  let score = 0;
  for (const e of mv.onHitEffects) {
    if (e.type === "setPseudo" && !b.pseudo.has(e.pseudo)) score += b.turn <= 1 ? 120 : 40;
    if (e.type === "setSideCondition" && !b.ownSide(c).conditions.has(e.condition)) score += b.turn <= 1 ? 110 : 30;
    if (e.type === "setWeather" && b.weather?.id !== e.weather) score += 60;
    if (e.type === "setHazard") score += 50;
    if (e.type === "stat" && e.target === "self") score += Object.values(e.stats).some((v) => (v ?? 0) > 0) ? 45 : 0;
    if (e.type === "volatile") score += 35;
    if (e.type === "status") score += 55;
  }
  return score;
}
