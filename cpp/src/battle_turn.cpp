/** The order of a turn, and everything at its end. Mirrors src/battle/turn.ts. */
#include "battle_internal.h"

namespace ashveil {

void Battle::runTurn(const std::vector<Action>& actions0, const std::vector<Action>& actions1) {
  if (ended) return;
  turn++;
  msg("--- Turn " + std::to_string(turn) + " ---");
  noteMatchups();
  using Q = TurnEntry;
  std::vector<Q> queue;
  std::vector<Action> fixed0, fixed1;
  for (const auto& a : actions0) fixed0.push_back(lockedAction(0, a));
  for (const auto& a : actions1) fixed1.push_back(lockedAction(1, a));
  const std::vector<Action>* all[2] = {&fixed0, &fixed1};

  // Mega evolution happens before anything else, so speed order uses the new form.
  for (int sid = 0; sid < 2; ++sid)
    for (const auto& a : *all[sid]) {
      if (a.slot < 0 || a.slot >= static_cast<int>(sides[sid].active.size())) continue;
      BattleCreature* c = sides[sid].active[a.slot];
      if (a.kind == Action::Move && a.mega && c && !c->fainted()) megaEvolve(*c);
    }
  // then Terastallization, still before anyone moves
  for (int sid = 0; sid < 2; ++sid)
    for (const auto& a : *all[sid]) {
      if (a.slot < 0 || a.slot >= static_cast<int>(sides[sid].active.size())) continue;
      BattleCreature* c = sides[sid].active[a.slot];
      if (a.kind == Action::Move && a.tera && c && !c->fainted()) terastallize(*c);
    }
  for (int sid = 0; sid < 2; ++sid)
    for (const auto& a : *all[sid]) {
      if (a.slot < 0 || a.slot >= static_cast<int>(sides[sid].active.size())) continue;
      BattleCreature* c = sides[sid].active[a.slot];
      if (!c || c->fainted()) continue;
      double prio = 0;
      if (a.kind == Action::Switch) prio = firstFieldMod("switchInMoveOrder") && truthy(firstFieldMod("switchInMoveOrder")) ? 0 : 7;
      else if (a.kind == Action::Run) prio = 7;
      else if (a.kind == Action::Item || a.kind == Action::Capture) prio = 6;
      else { const MoveDef& mv = moveFor(*c, a); prio = mv.priority + priorityBonus(*c, mv) - (truthy(get(c->hooks(), "stall")) || (truthy(get(c->hooks(), "statusMovesLast")) && mv.category == "status") ? 0.1 : 0); }
      if (const json* ih = heldOf(*c); a.kind == Action::Move && truthy(get(ih, "movesLast"))) prio -= 0.1;
      else if (a.kind == Action::Move && truthy(get(ih, "quickChance")) && chance(rng, num(get(ih, "quickChance"), 0) / 100)) {
        prio += 0.1;
        msg(c->name() + "'s " + itemName(c->item) + " let it move first!");
      } else if (a.kind == Action::Move && truthy(get(c->hooks(), "quickDraw")) && moveFor(*c, a).category != "status" && chance(rng, num(get(c->hooks(), "quickDraw"), 0) / 100)) {
        prio += 0.1;
        c->quickDrawTurn = turn;
        msg("[" + abilityName(*c) + "] " + c->name() + " can act faster than normal!");
      }
      double spe = speed(*c);
      const json* pp = get(heldOf(*c), "pinchPriority");
      if (a.kind == Action::Move && pp && c->hp() <= c->maxHp() * pinchAt(*c, get(pp, "belowPercent")) && canEatBerry(*c)) {
        spe = trickRoom() ? -INF : INF;
        msg(c->name() + "'s " + itemName(c->item) + " let it move first!");
        consumeItem(*c);
      }
      queue.push_back({a, c, sid, prio, spe, rng.next()});
    }
  bool tr = trickRoom();
  // the reference sorts with `a || b || c` on differences, where 0 and NaN fall through
  auto cmp = [tr](const Q& x, const Q& y) {
    double d = y.prio - x.prio;
    if (d != 0 && !std::isnan(d)) return d;
    d = tr && x.prio < 6 ? x.spe - y.spe : y.spe - x.spe;
    if (d != 0 && !std::isnan(d)) return d;
    return x.tie - y.tie;
  };
  std::stable_sort(queue.begin(), queue.end(), [&](const Q& x, const Q& y) { return cmp(x, y) < 0; });

  chosen.clear();
  for (auto& q : queue) chosen[q.c] = q.a;
  clearTurnFlags();
  for (const auto& q : queue) {
    if (q.a.kind != Action::Move || q.c->fainted()) continue;
    const json* pt = get(&moveFor(*q.c, q.a).raw, "preTurn");
    if (!pt) continue;
    if (const json* m = get(pt, "message")) msg(replaceAll(m->get<std::string>(), "{name}", q.c->name()));
    if (const json* v = get(pt, "volatile")) addVolatile(*q.c, *q.c, v->get<std::string>(), std::nullopt);
  }
  turnQueue = &queue;
  for (turnPos = 0; turnPos < static_cast<int>(queue.size()); ++turnPos) {
    Q q = queue[static_cast<size_t>(turnPos)];
    if (ended) break;
    Side& side = sides[q.side];
    if (q.c->fainted() || side.active[q.a.slot] != q.c) continue;
    q.c->movedThisTurn = true;
    if (q.a.kind != Action::Move && q.c->volatiles.has("recharge")) { q.c->volatiles.erase("recharge"); msg(q.c->name() + " must recharge!"); continue; }
    switch (q.a.kind) {
      case Action::Switch:
        if (!canSwitchOut(*q.c)) { msg(q.c->name() + " can't be switched out!"); break; }
        pursue(*q.c);
        if (q.c->fainted() || ended) break;
        doSwitch(side, q.a.slot, q.a.partyIndex);
        break;
      case Action::Item: useItem(side, q.a.itemId, q.a.partyIndex); break;
      case Action::Capture: tryCapture(*q.c, q.a.itemId); break;
      case Action::Run: tryRun(*q.c); break;
      case Action::Move: q.c->moveActions++; useMove(*q.c, q.a); break;
    }
    runEjects();
    activationItems();
    seekTraces();
    checkEnd();
  }
  turnQueue = nullptr;
  turnPos = -1;
  if (!ended) { endOfTurn(); activationItems(); }
  checkEnd();
  if (!ended) autoReplace(1);
  clearTurnFlags();  // so the AI's power estimates between turns don't see last turn's order
}

void Battle::clearTurnFlags() {
  for (auto& s : sides) for (auto& c : s.party) { c->movedThisTurn = false; c->hitBy.clear(); c->damagedThisTurn = false; c->lastHit.reset(); c->sprung = false; }
}

void Battle::landWishes() {
  auto pending = wishes;
  for (const auto& snap : pending) {
    auto it = std::find_if(wishes.begin(), wishes.end(), [&](const Wish& w) { return w.side == snap.side && w.slot == snap.slot; });
    if (it == wishes.end()) continue;
    if (--it->turns > 0) continue;
    Wish w = *it;
    wishes.erase(it);
    BattleCreature* t = sides[w.side].active[w.slot];
    if (!t || t->fainted() || t->hp() >= t->maxHp()) continue;
    msg(w.from + "'s wish came true!");
    healMI(*t, w.amount);
  }
}

void Battle::landFutureAttacks() {
  auto pending = futureAttacks;
  for (const auto& snap : pending) {
    auto it = std::find_if(futureAttacks.begin(), futureAttacks.end(), [&](const FutureAttack& f) { return f.side == snap.side && f.slot == snap.slot; });
    if (it == futureAttacks.end()) continue;
    if (--it->turns > 0) continue;
    FutureAttack f = *it;
    futureAttacks.erase(it);
    BattleCreature* t = sides[f.side].active[f.slot];
    if (!t || t->fainted()) continue;
    const MoveDef& move = data.getMove(f.moveId);
    msg(t->name() + " took the " + move.name + " attack!");
    int roll = fieldRoll(randInt(rng, 0, 15));
    DamageResult r = computeDamage(*f.user, *t, move, {f.type, move.power, false, false, roll, false});
    if (r.eff == 0) { msg("It doesn't affect " + t->name() + "..."); continue; }
    if (r.eff > 1) msg("It's super effective!");
    if (r.eff < 1) msg("It's not very effective...");
    applyDamage(*t, r.damage, {false, f.user});
  }
}

void Battle::endOfTurn() {
  chained.clear();
  for (auto& side : sides) for (auto& c : side.party)
    if (c->carriedBy && !(c->carriedBy->locked && c->carriedBy->locked->kind == "charge" && c->carriedBy->isActive && !c->carriedBy->fainted())) c->carriedBy = nullptr;
  comboWaiting.clear();
  auto order = allActive();
  std::stable_sort(order.begin(), order.end(), [&](BattleCreature* a, BattleCreature* b) { return speed(*b) - speed(*a) < 0; });
  const json* w = activeWeather() ? data.weather.find(activeWeather()->id) : nullptr;
  if (truthy(get(w, "endOfTurnDamagePercent"))) {
    double wpct = num(get(w, "endOfTurnDamagePercent"), 0);
    for (const auto& p : fieldParts()) wpct = num(get(get(p.mods, "weatherDamage"), activeWeather()->id), wpct);
    for (auto* c : order) {
      bool immune = false;
      if (auto it = get(w, "immuneTypes")) for (auto& t : *it) if (c->hasType(t.get<std::string>())) immune = true;
      if (c->fainted() || truthy(get(c->hooks(), "magicGuard")) || immune || truthy(get(heldOf(*c), "weatherImmune"))) continue;
      msg(c->name() + " is buffeted by the " + str(get(w, "name")) + "!");
      applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() * wpct)), {true, nullptr});
    }
  }
  for (auto& side : sides) for (const auto& [id, n] : side.conditions.snapshot()) {
    const json* r = get(data.sideConditions.find(id), "residual");
    if (r) for (auto* c : order) {
      if (c->side != side.id || c->fainted() || truthy(get(c->hooks(), "magicGuard"))) continue;
      bool immune = false;
      if (const json* it = get(r, "immuneTypes")) for (const auto& t : *it) if (c->hasType(t.get<std::string>())) immune = true;
      if (immune) continue;
      msg(replaceAll(str(get(r, "message")), "{name}", c->name()));
      applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() * num(get(r, "damagePercent"), 0))), {true, nullptr});
    }
  }
  landFutureAttacks();
  landWishes();
  const json* terr = terrain ? data.terrains.find(terrain->id) : nullptr;
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* rules = get(p.mods, "endOfTurn")) for (auto& rule : *rules) applyFieldRule(rule, str(get(p.field, "name")), order);
  burstSwallowedHazards(order);
  if (terr) {
    std::string tname = str(get(terr, "name"));
    const json* ph = currentPhase();
    std::string phaseId = ph ? str(get(ph, "id")) : "";
    if (auto evs = get(terr, "events")) {
      for (auto& ev : *evs) {
        int every = static_cast<int>(num(get(ev, "every"), 0));
        int first = static_cast<int>(num(get(ev, "firstTurn"), every));
        const json* evPhase = get(ev, "phase");
        if (every > 0 && turn >= first && (turn - first) % every == 0 && (!truthy(evPhase) || (ph && evPhase->get<std::string>() == phaseId)))
          applyFieldRule(ev, tname, order);
      }
    }
  }
  runPendingFieldChanges();
  weatherTransition();
  for (auto* c : order) {
    if (c->fainted()) continue;
    const json* hh = heldOf(*c);
    const json* healTypes = get(hh, "endOfTurnHealTypes");
    bool healsThis = !healTypes;
    if (healTypes) for (auto& t : *healTypes) if (c->hasType(t.get<std::string>())) healsThis = true;
    std::string iname = itemName(c->item);
    if (truthy(get(hh, "endOfTurnHealPercent")) && healsThis && c->hp() < c->maxHp()) {
      healMI(*c, c->maxHp() * num(get(hh, "endOfTurnHealPercent"), 0));
      msg(c->name() + " restored a little HP using its " + iname + ".");
    } else if (truthy(get(hh, "endOfTurnDamagePercent")) && !healsThis && !truthy(get(c->hooks(), "magicGuard"))) {
      msg(c->name() + " is hurt by its " + iname + "!");
      applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() * num(get(hh, "endOfTurnDamagePercent"), 0))), {true, nullptr});
    }
    const bool guarded = truthy(get(c->hooks(), "magicGuard"));
    if (c->hasStatus("brn") && !guarded) {
      msg(c->name() + " is hurt by its burn!");
      double bmult = num(get(c->hooks(), "burnDamageMultiplier"), 1);
      for (const auto& p : fieldParts()) bmult *= num(get(p.mods, "burnDamageMultiplier"), 1);
      const double dmg = jsFloor(std::max(1.0, jsFloor(c->maxHp() / 16.0)) * bmult);
      if (dmg > 0) applyDamage(*c, dmg, {true, nullptr});
    }
    if ((c->hasStatus("psn") || c->hasStatus("tox")) && truthy(get(c->hooks(), "poisonHeal")) && !c->fainted()) {
      if (c->hp() < c->maxHp()) { heal(*c, std::max(1.0, jsFloor(c->maxHp() / 8.0))); msg("[" + abilityName(*c) + "] " + c->name() + " restored HP."); }
    } else {
      if (c->hasStatus("psn") && !c->fainted() && !guarded) { msg(c->name() + " is hurt by poison!"); applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() / 8.0)), {true, nullptr}); }
      if (c->hasStatus("tox") && !c->fainted() && !guarded) {
        c->toxicCounter = std::min(15, c->toxicCounter + 1);
        msg(c->name() + " is hurt by poison!");
        applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() / 16.0)) * c->toxicCounter, {true, nullptr});
      }
    }
    if (c->typeRestore) { c->typeOverride = c->typeRestore->types; c->addedType = c->typeRestore->added; c->typeRestore.reset(); }
    if (auto res = get(c->hooks(), "onResidual")) {
      for (auto& r : *res) {
        if (c->fainted() || !condOk(*c, r)) continue;
        if (truthy(get(r, "healPercent")) && c->hp() < c->maxHp()) {
          heal(*c, c->maxHp() * frac(get(r, "healPercent")));
          const json* rm = get(r, "message");
          msg(rm && rm->is_string() ? replaceAll(rm->get<std::string>(), "{name}", c->name()) : "[" + abilityName(*c) + "] " + c->name() + " restored HP.");
        }
        if (truthy(get(r, "cureStatusChance")) && c->status() && chance(rng, num(get(r, "cureStatusChance"), 0) / 100)) {
          c->setStatus(std::nullopt);
          msg("[" + abilityName(*c) + "] " + c->name() + " cured its status!");
          if (const json* oc = get(r, "onCure")) {
            if (truthy(get(oc, "healPercent")) && c->hp() < c->maxHp()) heal(*c, c->maxHp() * frac(get(oc, "healPercent")));
            if (const json* os = get(oc, "stats")) boost(*c, *os);
          }
        }
        if (auto st = get(r, "stats")) boost(*c, *st);
        if (const json* rv = get(r, "volatile")) if (!c->fainted() && !c->volatiles.has(rv->get<std::string>())) addVolatile(*c, *c, rv->get<std::string>(), std::nullopt);
      }
    }
    checkThreshold(*c, 2);
    if (truthy(get(c->hooks(), "moody")) && !c->fainted()) moody(*c);
    if (truthy(get(c->hooks(), "randomBoostEachTurn")) && !c->fainted()) {
      std::vector<const char*> keys;
      for (const char* k : {"atk", "def", "spa", "spd", "spe", "acc", "eva"}) if (c->boosts[boostIndex(k)] < 6) keys.push_back(k);
      if (!keys.empty()) boost(*c, json{{keys[static_cast<size_t>(randInt(rng, 0, static_cast<int>(keys.size()) - 1))], 1}});
    }
    if (truthy(get(c->hooks(), "randomTypeEachTurn")) && !c->fainted()) setRandomType(*c);
    if (truthy(get(c->hooks(), "fetchesFailedBall")) && !c->fainted() && !c->item && c->side == 0 && failedBall && !ballFetched) {
      c->item = failedBall; ballFetched = true;
      msg("[" + abilityName(*c) + "] " + c->name() + " found a " + itemName(c->item) + "!");
    }
    if (truthy(get(c->hooks(), "fixedAltMode"))) holdAltMode(*c);
    if (truthy(get(c->hooks(), "alternatesMode")) && !c->fainted() && !c->terastallized) {
      c->altMode = !c->altMode;
      if (const json* amf = get(c->hooks(), "altModeForm")) {
        auto mf = c->resolveForm(c->altMode ? amf->get<std::string>() : std::string("base"));
        if (mf && *mf != c->formId && !c->megaEvolved) c->changeForm(*mf, false);
      }
    }
    if (truthy(get(c->hooks(), "picksUpItems")) && !c->fainted() && !c->item) {
      std::vector<BattleCreature*> from;
      for (auto* o : allActive()) if (o != c && o->lastConsumed && o->itemUsedTurn == turn) from.push_back(o);
      if (!from.empty()) {
        BattleCreature* o = from.size() == 1 ? from[0] : from[randInt(rng, 0, static_cast<int>(from.size()) - 1)];
        c->item = o->lastConsumed; o->lastConsumed.reset();
        msg("[" + abilityName(*c) + "] " + c->name() + " found one " + itemName(c->item) + "!");
      }
    }
    if (const json* bd = get(c->hooks(), "damagesSleepingFoes"); bd && !c->fainted()) for (auto* f : sides[1 - c->side].active) {
      if (!f || f->fainted() || !f->hasStatus("slp") || truthy(get(f->hooks(), "magicGuard"))) continue;
      msg("[" + abilityName(*c) + "] " + f->name() + " is tormented!");
      applyDamage(*f, std::max(1.0, jsFloor(f->maxHp() * bd->get<double>())), {true});
    }
    if (const json* hc = get(c->hooks(), "healsAllyStatusChance")) {
      BattleCreature* pal = allyOf(*c);
      if (!c->fainted() && pal && pal->status() && chance(rng, hc->get<double>() / 100)) { pal->setStatus(std::nullopt); msg("[" + abilityName(*c) + "] " + c->name() + " cured " + pal->name() + "'s status!"); }
    }
    if (const json* dcy = get(c->hooks(), "decoy"))
      if (c->decoyUsed && !c->fainted() && activeWeather() && jsonHas(get(dcy, "restoreInWeather"), activeWeather()->id)) {
        c->decoyUsed = false;
        msg("[" + abilityName(*c) + "] " + c->name() + " restored its " + abilityName(*c) + "!");
        decoyForm(*c);
      }
    berryUpkeep(*c);
    if (const json* orb = get(heldOf(*c), "endOfTurnStatus"); orb && !c->fainted() && !c->status() && !statusImmune(*c, orb->get<std::string>(), nullptr)) {
      msg(c->name() + "'s " + itemName(c->item) + " activated!");
      inflictStatus(*c, orb->get<std::string>());
    }
    if (!c->fainted()) c->activeTurns++;
    c->volatiles.erase("flinch");
    volatileResiduals(*c);
    for (const auto& [v, t] : c->volatiles.snapshot()) {
      if (t < 0 || c->fainted() || !c->volatiles.has(v)) continue;
      const json* def = data.volatiles.find(v);
      if (truthy(get(def, "countOnMove"))) continue;
      if (const json* cm = get(def, "countdownMessage")) msg(replaceAll(fmtVolatile(cm->get<std::string>(), *c, *def), "{n}", std::to_string(t - 1)));
      if (t <= 1) endVolatile(*c, v);
      else c->volatiles.set(v, t - 1);
    }
  }
  auto tick = [&](OrderedMap<int>& m, const Table<json>& defs) {
    for (const auto& [id, t] : m.snapshot()) {
      if (t < 0) continue;
      if (t <= 1) {
        m.erase(id);
        const json* def = defs.find(id);
        if (!truthy(get(def, "silentEnd"))) msg((def && get(def, "name") ? str(get(def, "name")) : id) + " ended.");
      } else m.set(id, t - 1);
    }
  };
  tick(pseudo, data.pseudo);
  for (auto& s : sides) tick(s.conditions, data.sideConditions);
  if (weather && weather->turns > 0) {
    if (--weather->turns == 0) { msg((w && get(w, "name") ? str(get(w, "name")) : std::string("The weather")) + " subsided."); weather.reset(); syncWeatherTypes(); }
  }
  if (overlay && overlay->turns > 0 && --overlay->turns == 0) {
    const json* od = data.terrains.find(overlay->id);
    msg((od && get(od, "name") ? str(get(od, "name")) : std::string("The overlay")) + " faded.");
    overlay.reset();
  }
  if (terrain && terrain->turns > 0 && --terrain->turns == 0) endField();
  const json* phases = get(terr, "phases");
  if (terrain && terr && terrain->id == str(get(terr, "id")) && phases && !phases->empty() && terrain->phaseLeft) {
    terrain->phaseLeft = *terrain->phaseLeft - 1;
    if (*terrain->phaseLeft <= 0) {
      terrain->phase = (terrain->phase.value_or(0) + 1) % static_cast<int>(phases->size());
      const json& ph = (*phases)[*terrain->phase];
      terrain->phaseLeft = optInt(get(ph, "turns"));
      msg(get(ph, "message") ? str(get(ph, "message")) : str(get(ph, "name")) + " began.");
    }
  }
  syncWeatherTypes();
}

}  // namespace ashveil
