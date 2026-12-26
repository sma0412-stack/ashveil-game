import type { Action, Battle, BattleCreature, SideId, SlotRef } from "./battle";
import { chance } from "../core/rng";
import type { Id, ItemDef, MoveDef } from "../core/types";
import { expertActions, type Thinking } from "./expert";
import { standIn } from "./outlook";

/**
 * Trainer AI. Tier 0: random legal move. Tier 1: highest expected damage.
 * Tier 2: tier 1 plus KO awareness, priority when slower, field/setup moves on turn 1,
 * mega/Z usage, and switching out of hopeless matchups. Tiers 1+ skip moves the target is immune
 * to; tier 2 also skips status moves that would fail (status already there, hazard at max layers,
 * weather already up, stats already maxed). Tier 3 looks ahead instead (expert.ts). A trainer of any tier who has items uses them (itemFor).
 * tier is that of the side's first trainer; the second one of a tag battle goes by its own. only: just this trainer's creatures.
 * begun: what the side's experts have thought up to now (ponderAll).
 */
export function chooseActions(b: Battle, side: SideId, tier: number, only?: number, begun?: Thinking[]): Action[] {
  const actions: Action[] = [];
  const s = b.sides[side], bags = s.teams.map((t) => [...t.items]);
  const reservedSwitch = new Set<number>(), planned: { slot: number; team: number; item: Action | null }[] = [];
  s.active.forEach((c, slot) => {
    if (!c || c.fainted || (only !== undefined && c.team !== only)) return;
    const bag = bags[c.team], level = c.team ? s.teams[c.team].trainer!.aiTier : tier;
    const item = bag.length ? itemFor(b, c, slot, bag) : null;
    if (item?.kind === "item") bag.splice(bag.indexOf(item.itemId), 1);
    if (level >= 3) planned.push({ slot, team: c.team, item });
    else actions.push(item ?? chooseFor(b, c, slot, level, reservedSwitch));
  });
  for (const team of new Set(planned.map((p) => p.team))) {
    const plan = planned.every((p) => p.team !== team || p.item) ? [] : expertActions(b, side, s.teams.length > 1 ? team : undefined, begun);
    for (const p of planned) if (p.team === team) actions.push(p.item ?? plan.find((a) => a.slot === p.slot) ?? chooseFor(b, s.active[p.slot]!, p.slot, 2, reservedSwitch));
  }
  return actions;
}

/**
 * What c's trainer takes out of the bag this turn instead of having c do something, by the rule of thumb of the Essentials games: HP when
 * c is down to a quarter (and often enough at half), a cure for sleep or frost (for anything else now and then), sometimes a boost, and
 * a fallen creature brought back when nobody else is left to come in.
 */
function itemFor(b: Battle, c: BattleCreature, slot: number, bag: Id[]): Action | null {
  if (c.noChoice) return null;
  const party = b.ownSide(c).party, me = party.indexOf(c), kinds = [...new Set(bag)];
  const works = kinds.filter((id) => !b.itemFails(c, id, me)).map((id) => b.data.getItem(id));
  const use = (it: ItemDef, partyIndex: number): Action => ({ kind: "item", slot, itemId: it.id, partyIndex });
  const given = (it: ItemDef) => (it.heal?.hp ?? 0) + c.maxHp * (it.heal?.percent ?? 0), lost = c.maxHp - c.hp;
  // not a sleep that is nearly over, nor something c makes use of
  const helps = !!c.status && (!!c.hooks.statMultipliers?.some((m) => m.statused) || !!c.hooks.basePower?.some((m) => m.statuses?.includes(c.status!)) || (!!c.hooks.poisonHeal && (c.status === "psn" || c.status === "tox")));
  const ill = (!!c.status && !helps && !(c.status === "slp" && c.sleepTurns <= 2)) || (c.volatiles.get("confusion") ?? 0) > 1;
  const cures = (it: ItemDef) => !!it.heal && !!(it.heal.cureStatus || it.heal.cureVolatiles?.length);
  // something that does both is for when both are needed, and otherwise the last resort
  const both = ill && c.hp <= (c.maxHp * 2) / 3 ? -1 : 2;

  const potions = lost > 0 ? works.filter((it) => given(it) > 0) : [];
  if (potions.length && (c.hp <= c.maxHp / 4 || (c.hp <= c.maxHp / 2 && chance(b.rng, 0.3)))) {
    const rank = (it: ItemDef) => (cures(it) ? both : 1);
    potions.sort((x, y) => rank(x) - rank(y) || given(x) - given(y));
    return use(potions.find((it) => given(it) >= lost * 0.75) ?? potions[potions.length - 1], me);
  }
  const remedies = ill ? works.filter(cures) : [];
  if (remedies.length && (c.status === "slp" || c.status === "frz" || chance(b.rng, 0.4))) {
    const rank = (it: ItemDef) => (given(it) > 0 ? both : Array.isArray(it.heal!.cureStatus) ? 0 : 1);
    remedies.sort((x, y) => rank(x) - rank(y));
    return use(remedies[0], me);
  }
  // a boost to something it uses: whatever raises the most
  const has = (category: string) => c.ref.moves.some((m) => b.data.getMove(m.id).category === category);
  const boosts = works.filter((it) => it.inBattle && (!it.inBattle.stats || Object.keys(it.inBattle.stats).some((k) => (k === "atk" ? has("physical") : k === "spa" ? has("special") : k !== "acc"))));
  if (boosts.length && chance(b.rng, 0.3)) {
    const worth = (it: ItemDef) => Object.values(it.inBattle!.stats ?? {}).reduce((n, v) => n + (v ?? 0), 0);
    boosts.sort((x, y) => worth(y) - worth(x));
    return use(boosts[0], me);
  }
  const fallen = party.map((p, i) => i).filter((i) => party[i].team === c.team && party[i].fainted && !party[i].isActive);
  const revives = kinds.map((id) => b.data.getItem(id)).filter((it) => it.heal?.revive);
  if (fallen.length && revives.length && (!b.benchOf(c).length || chance(b.rng, 0.4))) {
    revives.sort((x, y) => (y.heal!.percent ?? 0.5) - (x.heal!.percent ?? 0.5));
    return use(revives[0], fallen[fallen.length - 1]);
  }
  return null;
}

export function expected(b: Battle, user: BattleCreature, target: BattleCreature, move: MoveDef) {
  const mv = b.reflectedType(user, target, b.asUsedBy(user, move));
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
  const absorbed = !!b.soakFor(user, target, type);
  if (absorbed) return -1;
  let v = damage * hits * ((mv.accuracy ?? 100) / 100);
  // Losing the next turn is only worth it for a knockout; a move that fails on a non-attacking foe is a gamble.
  if (mv.recharge && !b.swift(user, mv) && damage * hits < target.hp) v *= 0.6;
  if (mv.needsTargetAttacking) v *= 0.75;
  // A move that fails if the user is hit first (Focus Punch) is a gamble unless a substitute shields the user;
  // one that only works after being struck (Shell Trap) needs the foe to attack with a physical move.
  if (mv.failsIfHit && !b.hasVolatileWith(user, (d) => !!d.substitute)) v *= 0.5;
  if (mv.needsSprung) v *= target.ref.moves.some((m) => b.data.moves.get(m.id)?.category === "physical") ? 0.6 : 0.1;
  // A two-turn move is about half as good unless it strikes at once; a target out of reach may still be there.
  const instant = !mv.charge || b.swift(user, mv) || user.locked?.moveId === mv.id || (!!b.heldOf(user)?.skipCharge && !mv.carriesTarget) || !!mv.charge.skipInWeather?.includes(b.weatherAt(user, user) ?? "");
  if (!instant) v *= 0.5;
  if (b.invulnerableTo(user, target, mv)) v *= 0.3;
  // A delayed attack lands later and fails while one is already pending on that position.
  if (mv.delayed) v = b.futureAttacks.some((f) => f.side === target.side && f.slot === b.sides[target.side].active.indexOf(target)) ? 0 : v * 0.5;
  return v;
}

export function chooseFor(b: Battle, c: BattleCreature, slot: number, tier: number, reserved: Set<number>): Action {
  const valid = b.validMoves(c);
  const foes = b.foeSide(c).active.filter((x): x is BattleCreature => !!x && !x.fainted);
  if (valid.length === 0 || foes.length === 0) return { kind: "move", slot, moveIndex: 0 };
  const ref = (t: BattleCreature): SlotRef => ({ side: t.side, slot: b.sides[t.side].active.indexOf(t) });
  const mega = !!b.canMega(c);
  // a trainer's ace Terastallizes the first time it attacks
  const tera = b.canTera(c) && b.teraPlanned(c);

  if (tier <= 0) {
    const mi = valid[Math.floor(b.rng.next() * valid.length)];
    const target = ref(foes[Math.floor(b.rng.next() * foes.length)]);
    // a crystal's power goes off whenever
    const zs = b.crystalOf(c) ? (b.crystalOf(c)!.moves ?? c.ref.moves).map((_, i) => i).filter((i) => b.canZ(c, i)) : [];
    if (zs.length && b.rng.next() < 0.3) return { kind: "move", slot, moveIndex: zs[Math.floor(b.rng.next() * zs.length)], target, mega, z: true, tera };
    return { kind: "move", slot, moveIndex: mi, target, mega, tera };
  }

  let best = { score: -Infinity, moveIndex: valid[0], target: foes[0] };
  for (const mi of valid) {
    const mv = b.data.getMove(c.ref.moves[mi].id);
    for (const t of foes) {
      let score = expected(b, c, t, mv);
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
    const bench = b.benchOf(c).filter((i) => !reserved.has(i));
    if (bench.length) {
      const to = pickReplacement(b, c.side, bench, tier);
      reserved.add(to);
      return { kind: "switch", slot, partyIndex: to };
    }
  }
  const zm = tier >= 2 ? bestZ(b, c, foes, best) : null;
  if (zm) return { kind: "move", slot, moveIndex: zm.moveIndex, target: ref(zm.target), mega, z: true, tera };
  return { kind: "move", slot, moveIndex: best.moveIndex, target: ref(best.target), mega: tier >= 1 && mega, tera };
}

/**
 * The Z-Move worth its one use now, if there is one: it takes a foe down that nothing else would, or takes at least half of what it has
 * left and half as much again as the best other attack. A status move gets the crystal's power when the crystal has no attack to give it to.
 */
function bestZ(b: Battle, c: BattleCreature, foes: BattleCreature[], best: { score: number; moveIndex: number; target: BattleCreature }): { moveIndex: number; target: BattleCreature } | null {
  const crystal = b.crystalOf(c);
  if (!crystal) return null;
  const options = (crystal.moves ?? c.ref.moves).map((_, i) => i).filter((i) => b.canZ(c, i));
  const attacks = options.filter((i) => b.zForm(c, i)!.category !== "status");
  let pick: { moveIndex: number; target: BattleCreature; worth: number } | null = null;
  for (const t of foes) {
    const other = Math.max(0, ...b.validMoves(c).map((i) => expected(b, c, t, b.data.getMove(c.ref.moves[i].id))));
    if (other >= t.hp) continue;
    for (const i of attacks) {
      const n = expected(b, c, t, b.zForm(c, i)!), worth = n >= t.hp ? 2 : n / t.hp;
      if ((worth === 2 || (worth >= 0.5 && n >= other * 1.5)) && (!pick || worth > pick.worth)) pick = { moveIndex: i, target: t, worth };
    }
  }
  if (pick || attacks.length) return pick;
  // a crystal that turns a move into a boost of its own is for a creature in good shape
  const own = options.find((i) => b.zForm(c, i)!.id !== c.ref.moves[i]?.id);
  if (own !== undefined) return c.hp > c.maxHp * 0.6 && best.score < 10000 ? { moveIndex: own, target: best.target } : null;
  return options.includes(best.moveIndex) ? { moveIndex: best.moveIndex, target: best.target } : null;
}

/**
 * Whom a trainer sends in, out of these party indexes. The last of its own, the ace, waits until nobody else is left. Below tier 2 the
 * rest come in party order, from tier 2 on whoever is best placed against the foes that are out.
 */
export function pickReplacement(b: Battle, side: SideId, bench: number[], tier: number): number {
  const party = b.sides[side].party, team = party[bench[0]].team;
  const others = bench.filter((i) => party.some((p, k) => k > i && p.team === team && !p.helper));
  const options = others.length ? others : bench;
  // a foe that is just being sent out at the same time isn't known yet
  const foes = b.sides[side === 0 ? 1 : 0].active.filter((f): f is BattleCreature => !!f && !f.fainted && !b.arriving.includes(f));
  if (tier < 2 || !foes.length) return options[0];
  if (tier >= 3) return standIn(b, side, options);
  let best = options[0], top = -Infinity;
  for (const i of options) {
    const score = foes.reduce((n, f) => n + matchUp(b, party[i], f), 0);
    if (score > top) { top = score; best = i; }
  }
  return best;
}

/** How well c would stand against f: the share of f's HP its best move takes, less how hard f's own types hit it. */
export function matchUp(b: Battle, c: BattleCreature, f: BattleCreature): number {
  let hit = 0, worst = 0;
  c.ref.moves.forEach((m) => { if (m.pp > 0) hit = Math.max(hit, Math.min(1, expected(b, c, f, b.data.getMove(m.id)) / f.hp)); });
  for (const t of f.types) worst = Math.max(worst, b.effectiveness(t, c, f));
  const first = hit >= 1 && b.speed(c) > b.speed(f) ? 0.25 : 0;
  return hit + first - (worst / 4) * Math.min(2, c.maxHp / c.hp);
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
export function statusMoveScore(b: Battle, c: BattleCreature, mv: MoveDef, t: BattleCreature): number {
  if (AT_FOES.includes(mv.target) && !b.wouldAffect(c, t, mv, b.resolveMoveType(c, mv).type)) return 0;
  // whom the move's effects on its target land on
  const on = mv.target === "ally" ? b.allyOf(c) : AT_OWN.includes(mv.target) ? c : t;
  if (!on) return 0;
  const foeSide = b.foeSide(c);
  const foesLeft = foeSide.party.filter((x) => x.able).length;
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
      case "clearConditions": if (e.conditions.some((id) => b.foeSide(c).conditions.has(id))) score += 45; break;
      case "cutHp": if (t.hp / t.maxHp > c.hp / c.maxHp + 0.25) score += 50; break; // it costs both the same share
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
        if (!b.benchOf(c).length) break;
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
