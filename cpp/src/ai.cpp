#include "ashveil/ai.h"

#include <algorithm>
#include <limits>
#include <set>

namespace ashveil {

namespace {

double expected(Battle& b, BattleCreature& user, BattleCreature& target, int moveIndex) {
  const MoveDef& mv = b.data.getMove(user.ref->moves[moveIndex].id);
  if (mv.category == "status") return 0;
  ResolvedType rt = b.resolveMoveType(user, mv);
  double hits = 1;
  if (mv.multiHit) hits = mv.multiHit->hits ? *mv.multiHit->hits : (mv.multiHit->min.value_or(2) + mv.multiHit->max.value_or(5)) / 2.0;
  DamageResult r = b.computeDamage(user, target, mv, {rt.type, jsFloor(mv.power * rt.powerMult), false, false, 7, rt.ignoreTypeChart});
  bool absorbed = str(get(get(target.hooks(), "onTryHit"), "absorbType"), "\x01") == rt.type;
  return absorbed ? -1 : r.damage * hits * (mv.accuracy.value_or(100) / 100);
}

double statusMoveScore(Battle& b, BattleCreature& c, const MoveDef& mv) {
  double score = 0;
  for (const auto& e : mv.onHitEffects) {
    std::string t = str(get(e, "type"));
    if (t == "setPseudo" && !b.pseudo.has(idOf(e["pseudo"]))) score += b.turn <= 1 ? 120 : 40;
    if (t == "setSideCondition" && !b.ownSide(c).conditions.has(idOf(e["condition"]))) score += b.turn <= 1 ? 110 : 30;
    if (t == "setWeather" && (!b.weather || b.weather->id != idOf(e["weather"]))) score += 60;
    if (t == "setHazard") score += 50;
    if (t == "stat" && str(get(e, "target")) == "self") {
      bool raises = false;
      if (auto st = get(e, "stats")) for (auto& [k, v] : st->items()) if (v.is_number() && v.get<double>() > 0) raises = true;
      score += raises ? 45 : 0;
    }
    if (t == "volatile") score += 35;
    if (t == "status") score += 55;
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

  if (tier <= 0) {
    int mi = valid[static_cast<size_t>(jsFloor(b.rng.next() * static_cast<double>(valid.size())))];
    BattleCreature* t = foes[static_cast<size_t>(jsFloor(b.rng.next() * static_cast<double>(foes.size())))];
    return Action::move(slot, mi, ref(t), mega);
  }

  double bestScore = -std::numeric_limits<double>::infinity();
  int bestMove = valid[0];
  BattleCreature* bestTarget = foes[0];
  for (int mi : valid) {
    const MoveDef& mv = b.data.getMove(c.ref->moves[mi].id);
    for (auto* t : foes) {
      double score = expected(b, c, *t, mi);
      if (tier >= 2) {
        if (score >= t->hp()) score = 10000 + (mv.priority > 0 ? 500 : 0) + score / 100;  // prefer the KO, priority if possible
        if (mv.category == "status") score = statusMoveScore(b, c, mv);
        if (c.volatiles.has("torment") && c.lastMoveId && *c.lastMoveId == mv.id) score = -std::numeric_limits<double>::infinity();
      }
      if (score > bestScore) { bestScore = score; bestMove = mi; bestTarget = t; }
    }
  }

  if (tier >= 2 && bestScore <= 0) {
    // nothing useful to do: switch to a bench creature if any
    for (int i : b.benchFor(c.side)) {
      if (reserved.count(i)) continue;
      reserved.insert(i);
      return Action::switchTo(slot, i);
    }
  }
  const MoveDef& mv = b.data.getMove(c.ref->moves[bestMove].id);
  bool z = tier >= 2 && b.canZ(c, mv) && bestScore < bestTarget->hp() * 2;
  return Action::move(slot, bestMove, ref(bestTarget), tier >= 1 && mega, z);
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
