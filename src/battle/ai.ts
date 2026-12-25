import type { Action, Battle, BattleCreature, SideId, SlotRef } from "./battle";
import type { MoveDef } from "../core/types";

/**
 * Trainer AI. Tier 0: random legal move. Tier 1: highest expected damage.
 * Tier 2: tier 1 plus KO awareness, priority when slower, field/setup moves on turn 1,
 * mega/Z usage, and switching out of hopeless matchups. Tiers 1+ skip moves the target is immune
 * to; tier 2 also skips status moves that would fail (status already there, hazard at max layers,
 * weather already up, stats already maxed).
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
  const mv = b.asUsedBy(user, b.data.getMove(user.ref.moves[moveIndex].id));
  if (mv.category === "status") return 0;
  if (mv.firstTurnOnly && user.moveActions > 0) return 0;
  const { type, powerMult, ignoreTypeChart } = b.resolveMoveType(user, mv);
  const hits = mv.multiHit ? (mv.multiHit.hits ?? ((mv.multiHit.min ?? 2) + (mv.multiHit.max ?? 5)) / 2) : 1;
  if (!b.wouldAffect(user, target, mv, type)) return 0;
  if (mv.fixedDamage) {
    if (!ignoreTypeChart && b.effectiveness(type, target, user, mv) === 0) return 0;
    const d = b.fixedDamageFor(user, target, mv);
    if (d === null || d <= 0) return 0;
    if (mv.fixedDamage.kind === "ohko") {
      if (b.defHooks(user, target).sturdy) return 0;
      return d * Math.max(0, 30 + user.ref.level - target.ref.level) / 100;
    }
    // a move that makes the user faint is only worth it as a finisher
    const worth = mv.fixedDamage.kind === "userHp" && d < target.hp ? d / 2 : d;
    return worth * ((mv.accuracy ?? 100) / 100);
  }
  const own = b.powerOf(user, target, mv);
  const { damage, eff } = b.computeDamage(user, target, mv, {
    moveType: type, power: own.power, mods: [powerMult, ...own.mods], damageMods: own.damageMods, spread: false, crit: false, roll: 7, ignoreTypeChart,
  });
  if (eff === 0) return 0;
  const absorbed = target.hooks.onTryHit?.absorbType === type;
  if (absorbed) return -1;
  let v = damage * hits * ((mv.accuracy ?? 100) / 100);
  // Losing the next turn is only worth it for a knockout; a move that fails on a non-attacking foe is a gamble.
  if (mv.recharge && damage * hits < target.hp) v *= 0.6;
  if (mv.needsTargetAttacking) v *= 0.75;
  // A move that fails if the user is hit first (Focus Punch) is a gamble unless a substitute shields the user;
  // one that only works after being struck (Shell Trap) needs the foe to attack with a physical move.
  if (mv.failsIfHit && !b.hasVolatileWith(user, (d) => !!d.substitute)) v *= 0.5;
  if (mv.needsSprung) v *= target.ref.moves.some((m) => b.data.moves.get(m.id)?.category === "physical") ? 0.6 : 0.1;
  // A two-turn move is about half as good unless it strikes at once; a target out of reach may still be there.
  const instant = !mv.charge || user.locked?.moveId === mv.id || (!!b.heldOf(user)?.skipCharge && !mv.carriesTarget) || !!mv.charge.skipInWeather?.includes(b.weatherFor(user) ?? "");
  if (!instant) v *= 0.5;
  if (b.invulnerableTo(user, target, mv)) v *= 0.3;
  // A delayed attack lands later and fails while one is already pending on that position.
  if (mv.delayed) v = b.futureAttacks.some((f) => f.side === target.side && f.slot === b.sides[target.side].active.indexOf(target)) ? 0 : v * 0.5;
  return v;
}

function chooseFor(b: Battle, c: BattleCreature, slot: number, tier: number, reserved: Set<number>): Action {
  const valid = b.validMoves(c);
  const foes = b.foeSide(c).active.filter((x): x is BattleCreature => !!x && !x.fainted);
  if (valid.length === 0 || foes.length === 0) return { kind: "move", slot, moveIndex: 0 };
  const ref = (t: BattleCreature): SlotRef => ({ side: t.side, slot: b.sides[t.side].active.indexOf(t) });
  const mega = !!b.canMega(c);
  // a trainer's ace Terastallizes the first time it attacks
  const tera = b.canTera(c) && b.teraPlanned(c);

  if (tier <= 0) {
    const mi = valid[Math.floor(b.rng.next() * valid.length)];
    return { kind: "move", slot, moveIndex: mi, target: ref(foes[Math.floor(b.rng.next() * foes.length)]), mega, tera };
  }

  let best = { score: -Infinity, moveIndex: valid[0], target: foes[0] };
  for (const mi of valid) {
    const mv = b.data.getMove(c.ref.moves[mi].id);
    for (const t of foes) {
      let score = expected(b, c, t, mi);
      if (tier >= 2) {
        // damage counts as the share of the target's remaining HP (0-100) so it compares with status scores
        if (score >= t.hp) score = 10000 + (mv.priority > 0 ? 500 : 0) + score / 100; // prefer the KO, priority if possible
        else if (score > 0) score = (score / t.hp) * 100;
        if (mv.category === "status") score = statusMoveScore(b, c, mv, t);
        if (c.volatiles.has("torment") && c.lastMoveId === mv.id) score = -Infinity;
      }
      if (score > best.score) best = { score, moveIndex: mi, target: t };
    }
  }

  if (tier >= 2 && best.score <= 0 && b.canSwitchOut(c)) {
    // nothing useful to do: switch to a bench creature if any
    const bench = b.benchFor(c.side).filter((i) => !reserved.has(i));
    if (bench.length) { reserved.add(bench[0]); return { kind: "switch", slot, partyIndex: bench[0] }; }
  }
  const mv = b.data.getMove(c.ref.moves[best.moveIndex].id);
  const z = tier >= 2 && b.canZ(c, mv) && best.score < best.target.hp * 2;
  return { kind: "move", slot, moveIndex: best.moveIndex, target: ref(best.target), mega: tier >= 1 && mega, z, tera };
}

/** Moves that go for foes, and moves that go for the user, its ally or both. */
const AT_FOES = ["normal", "any", "foe", "randomFoe", "allAdjacentFoes", "allAdjacent"];
const AT_OWN = ["self", "ally", "selfOrAlly", "allies"];

/** How useful putting this volatile on `h` is right now (0 when it would fail). */
function volatileScore(b: Battle, c: BattleCreature, h: BattleCreature, v: string): number {
  if (h.volatiles.has(v)) return 0;
  const d = b.data.volatiles.get(v);
  if (!d) return 35;
  if (d.immuneTypes?.some((x) => h.types.includes(x))) return 0;
  if (d.needsNoStatus && h.status) return 0;
  if (d.shieldAs && h !== c && b.statusShield(h, d.shieldAs as never, c)) return 0;
  if ((d.disablesLastMove || d.locksLastMove) && !h.lastMoveId) return 0;
  if (d.protect || d.endure) return h.protectStreak === 0 ? 8 : 0;
  if (d.substitute) return h.hp > h.maxHp / 2 ? 30 : 0;
  if (d.residual?.healPercent) return h.hp < h.maxHp * 0.75 ? 25 : 5;
  if (d.trapsHolder && h !== c) return 10;
  if (d.critStage) return 20;
  return 35;
}

/** How useful a status move is right now; 0 when it would fail or do nothing. t: the foe being considered. */
function statusMoveScore(b: Battle, c: BattleCreature, mv: MoveDef, t: BattleCreature): number {
  if (AT_FOES.includes(mv.target) && !b.wouldAffect(c, t, mv, b.resolveMoveType(c, mv).type)) return 0;
  // whom the move's effects on its target land on
  const on = mv.target === "ally" ? b.allyOf(c) : AT_OWN.includes(mv.target) ? c : t;
  if (!on) return 0;
  const foeSide = b.foeSide(c);
  const foesLeft = foeSide.party.filter((x) => !x.fainted).length;
  let score = 0;
  for (const e of mv.onHitEffects) {
    switch (e.type) {
      case "setPseudo": if (!b.pseudo.has(e.pseudo)) score += b.turn <= 1 ? 120 : 40; break;
      case "setSideCondition": {
        const def = b.data.sideConditions.get(e.condition);
        const weatherOk = !def?.requiresWeather || def.requiresWeather.includes(b.activeWeather?.id ?? "");
        if (!b.ownSide(c).conditions.has(e.condition) && weatherOk) score += b.turn <= 1 ? 110 : 30;
        break;
      }
      case "setWeather": if (b.weather?.id !== e.weather) score += 60; break;
      case "setTerrain": if (b.terrain?.id !== e.terrain) score += 60; break;
      case "setHazard": {
        const max = b.data.hazards.get(e.hazard)?.maxLayers ?? 1;
        if ((foeSide.hazards.get(e.hazard) ?? 0) < max) score += foesLeft > 1 ? 50 : 5;
        break;
      }
      case "stat": {
        const h = e.target === "self" ? c : on;
        if (h.side === c.side) {
          const ups = Object.entries(e.stats).filter(([, v]) => (v ?? 0) > 0) as [keyof typeof h.boosts, number][];
          if (ups.some(([k]) => h.boosts[k] < 6)) score += ups.every(([k]) => h.boosts[k] >= 2) ? 10 : 45;
        } else {
          const downs = Object.entries(e.stats).filter(([, v]) => (v ?? 0) < 0) as [keyof typeof t.boosts, number][];
          // lowering a foe's stats is a low priority, and only worth it once
          if (downs.every(([k]) => t.boosts[k] >= 0)) score += 10;
        }
        break;
      }
      case "volatile": score += volatileScore(b, c, on, e.volatile); break;
      case "rest": if (c.hp < c.maxHp * 0.4 && c.status !== "slp" && !b.statusImmune(c, "slp", c)) score += 65; break;
      case "clearAllBoosts": {
        const up = (x: BattleCreature) => Object.values(x.boosts).reduce((n, v) => n + Math.max(0, v), 0);
        const down = (x: BattleCreature) => Object.values(x.boosts).reduce((n, v) => n + Math.max(0, -v), 0);
        score += 15 * (foeSide.active.reduce((n, x) => n + (x && !x.fainted ? up(x) : 0), 0) + down(c));
        break;
      }
      case "forceSwitch": {
        const boosted = Object.values(t.boosts).reduce((n, v) => n + Math.max(0, v), 0);
        score += boosted >= 2 && foesLeft > 1 ? 40 : 5;
        break;
      }
      case "selfSwitch": {
        if (!b.benchFor(c.side).length) break;
        const up = Object.values(c.boosts).reduce((n, v) => n + Math.max(0, v), 0);
        score += e.passBoosts ? 15 * up : 5;
        break;
      }
      case "status": if (!t.status && !b.statusImmune(t, e.status, c)) score += 55; break;
      case "heal": {
        const h = e.target === "target" ? on : c;
        if (h.side === c.side) score += h.hp < h.maxHp / 2 ? 70 : h.hp < h.maxHp ? 15 : 0;
        break;
      }
    }
  }
  return score;
}
