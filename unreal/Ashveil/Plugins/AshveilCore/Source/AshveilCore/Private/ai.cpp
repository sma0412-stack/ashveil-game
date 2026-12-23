#include "ashveil/ai.h"

#include <algorithm>
#include <limits>
#include <set>

namespace ashveil {

namespace {

double expected(Battle& b, BattleCreature& user, BattleCreature& target, int moveIndex) {
  const MoveDef& mv = b.data.getMove(user.ref->moves[moveIndex].id);
  if (mv.category == "status") return 0;
  if (mv.firstTurnOnly && user.moveActions > 0) return 0;
  ResolvedType rt = b.resolveMoveType(user, mv);
  double hits = 1;
  if (mv.multiHit) hits = mv.multiHit->hits ? *mv.multiHit->hits : (mv.multiHit->min.value_or(2) + mv.multiHit->max.value_or(5)) / 2.0;
  if (!b.wouldAffect(user, target, mv, rt.type)) return 0;
  if (mv.fixedDamage.is_object()) {
    if (!rt.ignoreTypeChart && b.effectiveness(rt.type, target, &user, &mv) == 0) return 0;
    std::optional<double> d = b.fixedDamageFor(user, target, mv);
    if (!d || *d <= 0) return 0;
    const std::string kind = str(get(mv.fixedDamage, "kind"));
    if (kind == "ohko") {
      if (truthy(get(b.defHooks(&user, target), "sturdy"))) return 0;
      return *d * std::max(0, 30 + user.ref->level - target.ref->level) / 100;
    }
    // a move that makes the user faint is only worth it as a finisher
    double worth = kind == "userHp" && *d < target.hp() ? *d / 2 : *d;
    return worth * (mv.accuracy.value_or(100) / 100);
  }
  DamageResult r = b.computeDamage(user, target, mv, {rt.type, jsFloor(b.basePowerFor(user, target, mv) * rt.powerMult), false, false, 7, rt.ignoreTypeChart});
  if (r.eff == 0) return 0;
  bool absorbed = str(get(get(target.hooks(), "onTryHit"), "absorbType"), "\x01") == rt.type;
  if (absorbed) return -1;
  double v = r.damage * hits * (mv.accuracy.value_or(100) / 100);
  // Losing the next turn is only worth it for a knockout; a move that fails on a non-attacking foe is a gamble.
  if (mv.recharge && r.damage * hits < target.hp()) v *= 0.6;
  if (mv.needsTargetAttacking) v *= 0.75;
  // A move that fails if the user is hit first (Focus Punch) is a gamble unless a substitute shields the user;
  // one that only works after being struck (Shell Trap) needs the foe to attack with a physical move.
  if (get(&mv.raw, "failsIfHit") && !b.hasVolatileWith(user, "substitute")) v *= 0.5;
  if (get(&mv.raw, "needsSprung")) {
    bool phys = false;
    for (const auto& m : target.ref->moves) if (b.data.moves.has(m.id) && b.data.getMove(m.id).category == "physical") phys = true;
    v *= phys ? 0.6 : 0.1;
  }
  // A two-turn move is about half as good unless it strikes at once; a target out of reach may still be there.
  bool instant = !mv.charge.is_object() || (user.locked && user.locked->moveId == mv.id) || truthy(get(b.heldOf(user), "skipCharge"))
      || (b.activeWeather() && jsonHas(get(mv.charge, "skipInWeather"), b.activeWeather()->id));
  if (!instant) v *= 0.5;
  if (b.invulnerableTo(user, target, mv)) v *= 0.3;
  // A delayed attack lands later and fails while one is already pending on that position.
  if (mv.delayed.is_object()) {
    const auto& act = b.sides[target.side].active;
    int slot = static_cast<int>(std::find(act.begin(), act.end(), &target) - act.begin());
    bool pending = false;
    for (const auto& f : b.futureAttacks) if (f.side == target.side && f.slot == slot) pending = true;
    v = pending ? 0 : v * 0.5;
  }
  return v;
}

const char* const TARGETED[] = {"normal", "any", "allAdjacentFoes", "allAdjacent"};

/** How useful a status move is right now; 0 when it would fail or do nothing. */
/** How useful putting this volatile on `h` is right now (0 when it would fail). */
double volatileScore(Battle& b, BattleCreature& c, BattleCreature& h, const std::string& v) {
  if (h.volatiles.has(v)) return 0;
  const json* d = b.data.volatiles.find(v);
  if (!d) return 35;
  if (auto im = get(d, "immuneTypes")) for (auto& x : *im) if (h.hasType(x.get<std::string>())) return 0;
  if (truthy(get(d, "needsNoStatus")) && h.status()) return 0;
  if (const json* sa = get(d, "shieldAs")) if (&h != &c && !b.statusShield(h, sa->get<std::string>(), &c).empty()) return 0;
  if ((truthy(get(d, "disablesLastMove")) || truthy(get(d, "locksLastMove"))) && !h.lastMoveId) return 0;
  if (get(d, "protect") || truthy(get(d, "endure"))) return h.protectStreak == 0 ? 8 : 0;
  if (get(d, "substitute")) return h.hp() > h.maxHp() / 2.0 ? 30 : 0;
  if (truthy(get(get(d, "residual"), "healPercent"))) return h.hp() < h.maxHp() * 0.75 ? 25 : 5;
  if (truthy(get(d, "trapsHolder")) && &h != &c) return 10;
  if (truthy(get(d, "critStage"))) return 20;
  return 35;
}

double statusMoveScore(Battle& b, BattleCreature& c, const MoveDef& mv, BattleCreature& t) {
  bool targeted = false;
  for (const char* k : TARGETED) if (mv.target == k) targeted = true;
  if (targeted && !b.wouldAffect(c, t, mv, b.resolveMoveType(c, mv).type)) return 0;
  Side& foeSide = b.foeSide(c);
  int foesLeft = 0;
  for (auto& x : foeSide.party) if (!x->fainted()) ++foesLeft;
  double score = 0;
  for (const auto& e : mv.onHitEffects) {
    std::string ty = str(get(e, "type"));
    if (ty == "setPseudo") { if (!b.pseudo.has(idOf(e["pseudo"]))) score += b.turn <= 1 ? 120 : 40; }
    else if (ty == "setSideCondition") {
      Id cid = idOf(e["condition"]);
      const json* rw = get(b.data.sideConditions.find(cid), "requiresWeather");
      bool weatherOk = !rw || jsonHas(rw, b.activeWeather() ? b.activeWeather()->id : std::string());
      if (!b.ownSide(c).conditions.has(cid) && weatherOk) score += b.turn <= 1 ? 110 : 30;
    } else if (ty == "setWeather") { if (!b.weather || b.weather->id != idOf(e["weather"])) score += 60; }
    else if (ty == "setTerrain") { if (!b.terrain || b.terrain->id != idOf(e["terrain"])) score += 60; }
    else if (ty == "setHazard") {
      Id hz = idOf(e["hazard"]);
      int max = static_cast<int>(num(get(b.data.hazards.find(hz), "maxLayers"), 1));
      int cur = foeSide.hazards.ptr(hz) ? *foeSide.hazards.ptr(hz) : 0;
      if (cur < max) score += foesLeft > 1 ? 50 : 5;
    } else if (ty == "stat") {
      const json* st = get(e, "stats");
      if (str(get(e, "target")) == "self") {
        bool anyRoom = false, allHigh = true, anyUp = false;
        if (st) for (auto& [k, v] : st->items()) {
          int i = boostIndex(k);
          if (i < 0 || !v.is_number() || v.get<double>() <= 0) continue;
          anyUp = true;
          if (c.boosts[i] < 6) anyRoom = true;
          if (c.boosts[i] < 2) allHigh = false;
        }
        if (anyUp && anyRoom) score += allHigh ? 10 : 45;
      } else {
        // lowering a foe's stats is a low priority, and only worth it once
        bool fresh = true;
        if (st) for (auto& [k, v] : st->items()) {
          int i = boostIndex(k);
          if (i >= 0 && v.is_number() && v.get<double>() < 0 && t.boosts[i] < 0) fresh = false;
        }
        if (fresh) score += 10;
      }
    } else if (ty == "volatile") { score += volatileScore(b, c, mv.target == "self" ? c : t, str(get(e, "volatile"))); }
    else if (ty == "rest") { if (c.hp() < c.maxHp() * 0.4 && !c.hasStatus("slp") && !b.statusImmune(c, "slp", &c)) score += 65; }
    else if (ty == "clearAllBoosts") {
      int n = 0;
      for (auto* x : foeSide.active) if (x && !x->fainted()) for (int v : x->boosts) n += std::max(0, v);
      for (int v : c.boosts) n += std::max(0, -v);
      score += 15 * n;
    } else if (ty == "forceSwitch") {
      int boosted = 0;
      for (int v : t.boosts) boosted += std::max(0, v);
      score += boosted >= 2 && foesLeft > 1 ? 40 : 5;
    }
    else if (ty == "selfSwitch") {
      if (!b.benchFor(c.side).empty()) {
        int up = 0;
        for (int v : c.boosts) up += std::max(0, v);
        score += truthy(get(e, "passBoosts")) ? 15 * up : 5;
      }
    }
    else if (ty == "status") { if (!t.status() && !b.statusImmune(t, str(get(e, "status")), &c)) score += 55; }
    else if (ty == "heal") { if (c.hp() < c.maxHp() / 2.0) score += 70; else if (c.hp() < c.maxHp()) score += 15; }
  }
  return score;
}

Action chooseFor(Battle& b, BattleCreature& c, int slot, int tier, std::set<int>& reserved) {
  std::vector<int> valid = b.validMoves(c);
  std::vector<BattleCreature*> foes;
  for (auto* x : b.foeSide(c).active) if (x && !x->fainted()) foes.push_back(x);
  if (valid.empty() || foes.empty()) return Action::move(slot, 0);
  auto ref = [&](BattleCreature* t) {
    auto& act = b.sides[t->side].active;
    return SlotRef{t->side, static_cast<int>(std::find(act.begin(), act.end(), t) - act.begin())};
  };
  bool mega = b.canMega(c).has_value();
  // a trainer's ace Terastallizes the first time it attacks
  bool tera = b.canTera(c) && b.teraPlanned(c);

  if (tier <= 0) {
    int mi = valid[static_cast<size_t>(jsFloor(b.rng.next() * static_cast<double>(valid.size())))];
    BattleCreature* t = foes[static_cast<size_t>(jsFloor(b.rng.next() * static_cast<double>(foes.size())))];
    return Action::move(slot, mi, ref(t), mega, false, tera);
  }

  double bestScore = -std::numeric_limits<double>::infinity();
  int bestMove = valid[0];
  BattleCreature* bestTarget = foes[0];
  for (int mi : valid) {
    const MoveDef& mv = b.data.getMove(c.ref->moves[mi].id);
    for (auto* t : foes) {
      double score = expected(b, c, *t, mi);
      if (tier >= 2) {
        // damage counts as the share of the target's remaining HP (0-100) so it compares with status scores
        if (score >= t->hp()) score = 10000 + (mv.priority > 0 ? 500 : 0) + score / 100;  // prefer the KO, priority if possible
        else if (score > 0) score = (score / t->hp()) * 100;
        if (mv.category == "status") score = statusMoveScore(b, c, mv, *t);
        if (c.volatiles.has("torment") && c.lastMoveId && *c.lastMoveId == mv.id) score = -std::numeric_limits<double>::infinity();
      }
      if (score > bestScore) { bestScore = score; bestMove = mi; bestTarget = t; }
    }
  }

  if (tier >= 2 && bestScore <= 0 && b.canSwitchOut(c)) {
    // nothing useful to do: switch to a bench creature if any
    for (int i : b.benchFor(c.side)) {
      if (reserved.count(i)) continue;
      reserved.insert(i);
      return Action::switchTo(slot, i);
    }
  }
  const MoveDef& mv = b.data.getMove(c.ref->moves[bestMove].id);
  bool z = tier >= 2 && b.canZ(c, mv) && bestScore < bestTarget->hp() * 2;
  return Action::move(slot, bestMove, ref(bestTarget), tier >= 1 && mega, z, tera);
}

}  // namespace

std::vector<Action> chooseActions(Battle& b, int side, int tier) {
  std::vector<Action> actions;
  std::set<int> reserved;
  Side& s = b.sides[side];
  for (size_t slot = 0; slot < s.active.size(); ++slot) {
    BattleCreature* c = s.active[slot];
    if (!c || c->fainted()) continue;
    actions.push_back(chooseFor(b, *c, static_cast<int>(slot), tier, reserved));
  }
  return actions;
}

}  // namespace ashveil
