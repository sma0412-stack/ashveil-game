// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_runTurn(const V& self, const Args& a) {
  const V& actions0_ = a[0]; const V& actions1_ = a[1];
  if (self.get(k_ended).b()) { return V(); }
  self.inc(k_turn, 1.0);
  Battle_msg(self, {js::cat({"--- Turn ", self.get(k_turn), " ---"})});
  Battle_noteMatchups(self, {});
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    c_.inc(k_activeTurns, 1.0);
  }
  const V queue_ = V::arr({});
  const V zTaken_ = V::arr({});
  self.put(k_chosen, V::map());
  for (js::Iter it2(V::arr({V::arr({V(0.0), actions0_}), V::arr({V(1.0), actions1_})})); it2.next();) { const V sid_ = it2.at(0); const V acts_ = it2.at(1);
    for (js::Iter it3(acts_); it3.next();) { const V act_ = it3.value();
      V a_ = Battle_lockedAction(self, {sid_, act_});
      const V side_ = self.get(k_sides).at(sid_); const V c_ = side_.get(k_active).at(a_.get(k_slot));
      if ((!c_.b() || c_.get(k_fainted).b())) { continue; }
      const V ball_ = acts_.find([&](const V& x_, const V&) -> bool { return (x_.get(k_kind).is(s_capture) && side_.get(k_active).at(x_.get(k_slot)).oget(k_team).eq(c_.get(k_team))); });
      if (((ball_.b() && !act_.eq(ball_)) && !c_.get(k_noChoice).b())) {
        if ((act_.get(k_kind).is(s_item) || act_.get(k_kind).is(s_capture))) { self.get(k_unused).push({act_.get(k_itemId)}); }
        continue;
      }
      if ((a_.get(k_kind).is(s_move) && a_.get(k_z).b())) {
        const V team_ = Battle_teamOf(self, {c_});
        if ((zTaken_.includes(team_) || !Battle_canZ(self, {c_, a_.get(k_moveIndex)}).b())) { a_ = V::rec().spread(a_).p(k_z, V(false)); } else { zTaken_.push({team_}); }
      }
      self.get(k_chosen).mSet(c_, a_);
      const bool amongMoves_ = (a_.get(k_kind).is(s_move) || (a_.get(k_kind).is(s_switch) && Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_switchInMoveOrder).b(); })));
      const V order_ = (amongMoves_ ? c_ORDER().get(k_move) : ((a_.get(k_kind).is(s_item) || a_.get(k_kind).is(s_capture)) ? c_ORDER().get(k_item) : (a_.get(k_kind).is(s_call) ? c_ORDER().get(k_call) : c_ORDER().get(k_leave))));
      queue_.push({V::rec().p(k_a, a_).p(k_c, c_).p(k_side, side_).p(k_order, order_).p(k_stuck, V((a_.get(k_kind).is(s_switch) && !Battle_canSwitchOut(self, {c_}).b()))).p(k_edge, (a_.get(k_kind).is(s_move) ? Battle_turnEdge(self, {c_, a_}) : V(0.0))).p(k_prio, V(0.0)).p(k_spe, V(0.0)).p(k_tie, self.get(k_rng).get(k_next)({})).p(k_at, ((a_.get(k_kind).is(s_move) && a_.get(k_target).b()) ? self.get(k_sides).at(a_.get(k_target).get(k_side)).get(k_active).at(a_.get(k_target).get(k_slot)) : V::null()))});
    }
  }
  Battle_clearTurnFlags(self, {});
  self.put(k_turnQueue, queue_);
  self.put(k_turnPos, V(0.0));
  self.put(k_turnStep, V(0.0));
  self.put(k_movesBegun, V(false));
  Battle_sortQueue(self, {V(0.0)});
  Battle_goOn(self, {}); return V();
}

V Battle_goOn(const V& self, const Args& a) {
  while ((self.get(k_turnQueue).b() && !self.get(k_ended).b())) {
    const V queue_ = self.get(k_turnQueue);
    if (self.get(k_turnStep).eqN(0.0)) {
      if ((!self.get(k_movesBegun).b() && !(queue_.at(self.get(k_turnPos)).oget(k_order).n() < c_ORDER().get(k_move).n()))) {
        self.put(k_movesBegun, V(true));
        Battle_beforeMoves(self, {queue_});
        Battle_sortQueue(self, {self.get(k_turnPos)});
      }
      const V q_ = queue_.at(self.get(k_turnPos));
      if ((!q_.b() || self.get(k_ended).b())) { break; }
      if (!Battle_act(self, {q_}).b()) {
        self.inc(k_turnPos, 1.0);
        continue;
      }
      self.put(k_turnStep, V(1.0));
    }
    if (Battle_runExits(self, {}).b()) { return V(); }
    if (self.get(k_turnStep).eqN(1.0)) {
      Battle_activationItems(self, {});
      Battle_settleBoosts(self, {});
      self.put(k_turnStep, V(2.0));
      if (Battle_runExits(self, {}).b()) { return V(); }
    }
    Battle_callHelp(self, {});
    Battle_seekTraces(self, {});
    Battle_checkEnd(self, {});
    Battle_update(self, {});
    self.inc(k_turnPos, 1.0);
    self.put(k_turnStep, V(0.0));
    if (self.get(k_movesBegun).b()) { Battle_sortQueue(self, {self.get(k_turnPos)}); }
  }
  if (self.get(k_turnQueue).b()) {
    if (self.get(k_ended).b()) { Battle_returnItems(self, {}); }
    self.put(k_turnQueue, V::null());
    self.put(k_turnPos, V(-1.0));
    if (!self.get(k_ended).b()) { Battle_endOfTurn(self, {}); }
  }
  if (Battle_runExits(self, {}).b()) { return V(); }
  if (!self.get(k_ended).b()) { Battle_activationItems(self, {}); }
  Battle_checkEnd(self, {});
  Battle_fillGaps(self, {});
  if (!self.get(k_awaiting).b()) { Battle_clearTurnFlags(self, {}); } return V();
}

V Battle_act(const V& self, const Args& a) {
  const V& q_ = a[0];
  const V a_ = q_.get(k_a); const V c_ = q_.get(k_c); const V side_ = q_.get(k_side);
  if ((c_.get(k_fainted).b() || !side_.get(k_active).at(a_.get(k_slot)).eq(c_))) { return V(false); }
  if (a_.get(k_kind).is(s_prepare)) { return Battle_prepare(self, {c_, a_.get(k_what)}); }
  c_.put(k_movedThisTurn, V(true));
  if ((!a_.get(k_kind).is(s_move) && c_.get(k_volatiles).has(s_recharge))) {
    c_.get(k_volatiles).del(s_recharge);
    Battle_msg(self, {js::cat({c_.get(k_name), " must recharge!"})});
    return V(false);
  }
  { static const js::Cases cases1{"switch", "item", "capture", "run", "call", "move"};
    const V on2 = a_.get(k_kind);
    switch (cases1.of(on2)) {
      case 0: {
        if ((((q_.get(k_stuck).b() || c_.get(k_commandedBy).b()) || c_.get(k_commanding).b()) || c_.get(k_carriedBy).b())) {
          Battle_msg(self, {js::cat({c_.get(k_name), " can't be switched out!"})});
          break;
        }
        Battle_pursue(self, {c_, V(true)});
        if ((c_.get(k_fainted).b() || self.get(k_ended).b())) { break; }
        Battle_doSwitch(self, {side_, a_.get(k_slot), a_.get(k_partyIndex)});
        break;
      }
      case 1: {
        Battle_useItem(self, {c_, a_.get(k_itemId), a_.get(k_partyIndex), a_.get(k_moveIndex)});
        break;
      }
      case 2: {
        Battle_tryCapture(self, {c_, a_.get(k_itemId), a_.get(k_target)});
        break;
      }
      case 3: {
        Battle_tryRun(self, {c_});
        break;
      }
      case 4: {
        Battle_callOut(self, {c_});
        break;
      }
      case 5: {
        c_.inc(k_moveActions, 1.0);
        Battle_useMove(self, {c_, Battle_tracking(self, {q_, a_})});
        if ((c_.get(k_locked).b() && a_.get(k_target).b())) { c_.get(k_locked).put(k_target, a_.get(k_target)); }
        break;
      }
    } }
  return V(true); return V();
}

V Battle_turnEdge(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& a_ = a[1];
  const bool status_ = Battle_chosenMove(self, {c_, a_}).get(k_category).is(s_status); const V held_ = Battle_heldOf(self, {c_});
  const bool late_ = (!!c_.get(k_hooks).get(k_statusMovesLast).b() && status_);
  if ((((!late_ && c_.get(k_hooks).get(k_quickDraw).b()) && !status_) && f_chance({self.get(k_rng), V((c_.get(k_hooks).get(k_quickDraw).n() / 100.0))}).b())) {
    c_.put(k_quickDrawTurn, self.get(k_turn));
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " can act faster than normal!"})});
    return V(0.1);
  }
  const V pp_ = held_.oget(k_pinchPriority);
  if ((!late_ && ((held_.oget(k_quickChance).b() && f_chance({self.get(k_rng), V((held_.get(k_quickChance).n() / 100.0))}).b()) || ((pp_.b() && js::NN{c_.get(k_hp).n(), js::NN{c_.get(k_maxHp).n(), Battle_pinchAt(self, {c_, pp_.get(k_belowPercent)}).n()}.mul()}.le()) && Battle_canEatBerry(self, {c_}).b())))) {
    Battle_msg(self, {js::cat({c_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " let it move first!"})});
    if (pp_.b()) { Battle_consumeItem(self, {c_}); }
    return V(0.1);
  }
  return (((late_ || c_.get(k_hooks).get(k_stall).b()) || held_.oget(k_movesLast).b()) ? V(-0.1) : V(0.0)); return V();
}

V Battle_sortQueue(const V& self, const Args& a) {
  const V& from_ = a[0];
  const V q_ = self.get(k_turnQueue); const V rest_ = q_.splice({from_});
  for (js::Iter it1(rest_); it1.next();) { const V e_ = it1.value();
    e_.put(k_spe, Battle_turnSpeed(self, {e_.get(k_c)}));
    if (!e_.get(k_a).get(k_kind).is(s_move)) { continue; }
    const V mv_ = Battle_chosenMove(self, {e_.get(k_c), e_.get(k_a)});
    e_.put(k_prio, (e_.get(k_c).get(k_volatiles).has(s_recharge) ? V(0.0) : mv_.get(k_priority).add(Battle_priorityBonus(self, {e_.get(k_c), mv_}))).add(e_.get(k_edge)));
  }
  q_.spread(rest_.sort([&](const V& x_, const V& y_) -> double { return V((x_.get(k_order).n() - y_.get(k_order).n())).orV([&] { return V((y_.get(k_prio).n() - x_.get(k_prio).n())); }).orV([&] { return V((y_.get(k_spe).n() - x_.get(k_spe).n())); }).orV([&] { return V((x_.get(k_tie).n() - y_.get(k_tie).n())); }).n(); })); return V();
}

V Battle_cancelMove(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V q_ = self.get(k_turnQueue).nnV([&] { return V::arr({}); });
  { double i_ = (q_.len() - 1.0); for (; (i_ > self.get(k_turnPos).n()); i_--) { if ((q_.at(i_).get(k_c).eq(c_) && q_.at(i_).get(k_a).get(k_kind).is(s_move))) { q_.splice({V(i_), V(1.0)}); } } } return V();
}

V Battle_actNext(const V& self, const Args& a) {
  const V& e_ = a[0];
  const V q_ = self.get(k_turnQueue);
  e_.put(k_order, c_ORDER().get(k_next));
  q_.splice({V(q_.indexOf(e_)), V(1.0)});
  q_.splice({self.get(k_turnPos).add(V(1.0)), V(0.0), e_}); return V();
}

V Battle_tracking(const V& self, const Args& a) {
  const V& q_ = a[0]; const V& a_ = a[1];
  const V t_ = q_.get(k_at);
  const V m_ = Battle_moveFor(self, {q_.get(k_c), a_});
  if (((!t_.oget(k_isActive).b() || t_.get(k_fainted).b()) || !((q_.get(k_c).get(k_hooks).get(k_ignoresRedirection).b() || m_.get(k_flags).includes(s_snipe)) || m_.get(k_carriesTarget).b()))) { return a_; }
  return V::rec().spread(a_).p(k_target, V::rec().p(k_side, t_.get(k_side)).p(k_slot, V(self.get(k_sides).at(t_.get(k_side)).get(k_active).indexOf(t_)))); return V();
}

V Battle_beforeMoves(const V& self, const Args& a) {
  const V& queue_ = a[0];
  for (js::Iter it1(queue_.slice(self.get(k_turnPos).n())); it1.next();) { const V q_ = it1.value();
    const V a_ = q_.get(k_a); const V c_ = q_.get(k_c);
    if (((!a_.get(k_kind).is(s_move) || c_.get(k_fainted).b()) || !q_.get(k_side).get(k_active).at(a_.get(k_slot)).eq(c_))) { continue; }
    const auto add_ = [&](const Args& a) -> double { const V& order_ = a[0]; const V& what_ = a[1]; return queue_.push({V::rec().p(k_a, V::rec().p(k_kind, s_prepare).p(k_slot, a_.get(k_slot)).p(k_what, what_)).p(k_c, c_).p(k_side, q_.get(k_side)).p(k_order, order_).p(k_edge, V(0.0)).p(k_prio, V(0.0)).p(k_spe, V(0.0)).p(k_tie, q_.get(k_tie))}); };
    if (c_.get(k_hooks).get(k_modeByCategory).b()) { add_({c_ORDER().get(k_mode), s_mode}); }
    if (a_.get(k_mega).b()) { add_({c_ORDER().get(k_mega), s_mega}); }
    if (a_.get(k_tera).b()) { add_({c_ORDER().get(k_tera), s_tera}); }
    if ((!c_.get(k_volatiles).has(s_recharge) && Battle_moveFor(self, {c_, a_}).get(k_preTurn).b())) { add_({c_ORDER().get(k_ready), s_ready}); }
  } return V();
}

V Battle_prepare(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& what_ = a[1];
  const V mine_ = self.get(k_turnQueue).find([&](const V& e_, const V&) -> bool { return (e_.get(k_c).eq(c_) && e_.get(k_a).get(k_kind).is(s_move)); }); const V a_ = mine_.oget(k_a);
  if ((!mine_.b() || !a_.oget(k_kind).is(s_move))) { return V(false); }
  if (what_.is(s_mode)) { Battle_takeMode(self, {c_, Battle_chosenMove(self, {c_, a_}).get(k_category)}); } else if (what_.is(s_mega)) {
    if ((Battle_megaEvolve(self, {c_}).b() && a_.get(k_z).b())) { mine_.put(k_a, V::rec().spread(a_).p(k_z, V(false))); }
  } else if (what_.is(s_tera)) { Battle_terastallize(self, {c_}); } else {
    const V pt_ = Battle_moveFor(self, {c_, a_}).get(k_preTurn);
    if (pt_.oget(k_message).b()) { Battle_msg(self, {pt_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
    if (pt_.oget(k_volatile).b()) { Battle_addVolatile(self, {c_, c_, pt_.get(k_volatile)}); }
  }
  return V(true); return V();
}

V Battle_willAct(const V& self, const Args& a) {
  return V((!self.get(k_turnQueue).b() || self.get(k_turnQueue).some([&](const V& e_, const V& i_) -> bool { return ((i_.n() > self.get(k_turnPos).n()) && (e_.get(k_a).get(k_kind).is(s_move) || e_.get(k_a).get(k_kind).is(s_switch))); }))); return V();
}

V Battle_willMove(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V(!!js::optB(self.get(k_turnQueue), [&](const V& o1) { return o1.some([&](const V& e_, const V& i_) -> bool { return (((i_.n() > self.get(k_turnPos).n()) && e_.get(k_c).eq(c_)) && e_.get(k_a).get(k_kind).is(s_move)); }); })); return V();
}

V Battle_update(const V& self, const Args& a) {
  if (self.get(k_ended).b()) { return V(); }
  Battle_primalCheck(self, {});
  for (js::Iter it1(Battle_bySpeed(self, {})); it1.next();) { const V c_ = it1.value();
    if (c_.get(k_fainted).b()) { continue; }
    Battle_syncBestStat(self, {c_});
    if (c_.get(k_decoyBreaking).b()) {
      c_.put(k_decoyBreaking, V(false));
      const V pct_ = c_.get(k_hooks).get(k_decoy).oget(k_damagePercent);
      Battle_decoyForm(self, {c_});
      if (pct_.b()) { Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * pct_.n()))})), V::rec().p(k_indirect, V(true))}); }
      if (c_.get(k_fainted).b()) { continue; }
    }
    const V hk_ = c_.get(k_hooks);
    if (hk_.get(k_shedsBlocked).b()) {
      const auto blocked_ = [&](const Args& a) -> bool { const V& st_ = a[0]; return !!V::arr().spread(hk_.get(k_statusImmunities).nnV([&] { return V::arr({}); })).spread(hk_.get(k_allyStatusImmunities).nnV([&] { return V::arr({}); })).some([&](const V& x_, const V&) -> bool { return (x_.eq(st_) || (x_.is(s_psn) && st_.is(s_tox))); }); };
      if ((c_.get(k_status).b() && blocked_({c_.get(k_status)}))) {
        c_.put(k_status, V::null());
        Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " was cured of its status!"})});
      }
      for (js::Iter it2(hk_.get(k_volatileImmunities).nnV([&] { return V::arr({}); })); it2.next();) { const V v_ = it2.value();
        if (c_.get(k_volatiles).has(v_)) { Battle_endVolatile(self, {c_, v_}); }
      }
    }
    Battle_checkPinchHeal(self, {c_});
    Battle_cureVolatiles(self, {c_});
    const V h_ = Battle_heldOf(self, {c_}); const V cure_ = h_.oget(k_curesStatus);
    if ((((c_.get(k_status).b() && (cure_.eqB(true) || (cure_.isArr() && cure_.includes(c_.get(k_status))))) && Battle_canEatBerry(self, {c_}).b()) && !Battle_spoils(self, {c_}).b())) {
      Battle_msg(self, {js::cat({c_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " cured its status!"})});
      Battle_consumeItem(self, {c_});
      c_.put(k_status, V::null());
    }
    const V empty_ = (h_.oget(k_ppRestore).b() ? c_.get(k_ref).get(k_moves).find([&](const V& m_, const V&) -> bool { return m_.get(k_pp).eqN(0.0); }) : V());
    if ((empty_.b() && Battle_canEatBerry(self, {c_}).b())) {
      Battle_msg(self, {js::cat({c_.get(k_name), " restored ", GameData_getMove(self.get(k_data), {empty_.get(k_id)}).get(k_name), "'s PP using its ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})});
      Battle_consumeItem(self, {c_});
      empty_.put(k_pp, V(js::minOf({empty_.get(k_maxPp).n(), h_.get(k_ppRestore).n()})));
    }
  } return V();
}

V Battle_clearTurnFlags(const V& self, const Args& a) {
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(s_.get(k_party)); it2.next();) { const V c_ = it2.value();
      c_.put(k_movedThisTurn, c_.set(k_struck, V(false)));
      c_.get(k_hitBy).clear();
      c_.put(k_damagedThisTurn, V(false));
      c_.put(k_lastHits, V::rec());
      c_.put(k_sprung, V(false));
    }
  } return V();
}

V Battle_landWish(const V& self, const Args& a) {
  const V& w_ = a[0];
  const V t_ = self.get(k_sides).at(w_.get(k_side)).get(k_active).at(w_.get(k_slot));
  if ((((!t_.b() || t_.get(k_fainted).b()) || (t_.get(k_hp).n() >= t_.get(k_maxHp).n())) || Battle_healBlocked(self, {t_}).b())) { return V(); }
  Battle_msg(self, {js::cat({w_.get(k_from), "'s wish came true!"})});
  Battle_healMI(self, {t_, w_.get(k_amount)}); return V();
}

V Battle_landFutureAttack(const V& self, const Args& a) {
  const V& f_ = a[0];
  const V t_ = self.get(k_sides).at(f_.get(k_side)).get(k_active).at(f_.get(k_slot));
  if (((!t_.b() || t_.get(k_fainted).b()) || t_.eq(f_.get(k_user)))) { return V(); }
  const V move_ = GameData_getMove(self.get(k_data), {f_.get(k_moveId)}); const V user_ = f_.get(k_user);
  Battle_msg(self, {js::cat({t_.get(k_name), " took the ", move_.get(k_name), " attack!"})});
  const V u_ = Battle_moveUse(self, {user_, move_, f_.get(k_type)});
  if (user_.get(k_fainted).b()) { BattleCreature_resetOnSwitchOut(user_, {}); }
  user_.put(k_away, user_.get(k_fainted).orV([&] { return V(!user_.get(k_isActive).b()); }));
  { const auto end1 = js::finally([&] {
      user_.put(k_away, V(false));
    });
    Battle_strike(self, {u_, V::arr({t_})});
  }
  const V orb_ = Battle_heldOf(self, {user_}).oget(k_recoilPercent);
  if ((((orb_.b() && u_.get(k_landed).b()) && user_.get(k_isActive).b()) && !user_.get(k_fainted).b())) { Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * orb_.n()))})), V::rec().p(k_indirect, V(true))}); } return V();
}

V Battle_endOfTurn(const V& self, const Args& a) {
  const V order_ = Battle_bySpeed(self, {}); const V hpAtStart_ = order_.mapV([&](const V& c_, const V&) -> V { return c_.get(k_hp); }); const bool twice_ = order_.some([&](const V& c_, const V&) -> bool { return c_.get(k_hooks).get(k_doublesTurnEnd).b(); });
  self.put(k_due, order_.filter([&](const V& c_, const V&) -> bool { return (c_.get(k_nextCall).eq(self.get(k_turn)) && Battle_helpReady(self, {c_}).b()); }));
  Battle_turnSteps(self, {});
  if ((twice_ && !self.get(k_ended).b())) { Battle_turnSteps(self, {}); }
  Battle_sendHelp(self, {order_});
  if (self.get(k_ended).b()) { return V(); }
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(s_.get(k_party)); it2.next();) { const V c_ = it2.value();
      if (!c_.get(k_guardTurn).eq(self.get(k_turn))) { c_.put(k_protectStreak, V(0.0)); }
      if (!c_.get(k_swapTurn).eq(self.get(k_turn))) { c_.put(k_swapStreak, V(0.0)); }
      if (((c_.get(k_lockedMove).b() && !c_.get(k_hooks).get(k_locksMove).b()) && !(c_.get(k_item).b() && self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_held).oget(k_lockMove).b()))) { c_.put(k_lockedMove, V::null()); }
    }
  }
  Battle_syncWeatherTypes(self, {});
  Battle_update(self, {});
  order_.forEach([&](const V& c_, const V& i_) -> void { Battle_exitIfHurt(self, {c_, hpAtStart_.at(i_)}); }); return V();
}

V Battle_sendHelp(const V& self, const Args& a) {
  const V& order_ = a[0];
  const V due_ = self.get(k_due);
  self.put(k_due, V::arr({}));
  for (js::Iter it1(order_); it1.next();) { const V c_ = it1.value();
    if ((c_.get(k_nextCall).eq(self.get(k_turn)) && self.get(k_turn).b())) {
      if ((due_.includes(c_) && !self.get(k_ended).b())) { Battle_summon(self, {c_, V(false)}); }
      const V every_ = c_.get(k_boss).oget(k_helpers).oget(k_every);
      c_.put(k_nextCall, (every_.b() ? self.get(k_turn).add(every_) : V(0.0)));
    }
  }
  Battle_callHelp(self, {});
  Battle_checkEnd(self, {}); return V();
}

V Battle_turnSteps(const V& self, const Args& a) {
  self.get(k_chained).clear();
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(s_.get(k_party)); it2.next();) { const V c_ = it2.value();
      if ((c_.get(k_carriedBy).b() && !((c_.get(k_carriedBy).get(k_locked).oget(k_kind).is(s_charge) && c_.get(k_carriedBy).get(k_isActive).b()) && !c_.get(k_carriedBy).get(k_fainted).b()))) { c_.put(k_carriedBy, V::null()); }
    }
  }
  self.get(k_comboWaiting).clear();
  const V order_ = Battle_bySpeed(self, {}); const V spe_ = V::map(order_.mapV([&](const V& c_, const V&) -> V { return V::arr({c_, Battle_turnSpeed(self, {c_})}); }));
  const V steps_ = V::arr({});
  const auto all_ = [&](const Args& a) -> double { const V& at2_ = a[0]; const V& sub_ = a[1]; const V& run_ = a[2]; return steps_.push({V::rec().p(k_at, at2_).p(k_sub, sub_).p(k_spe, V(0.0)).p(k_c, V::null()).p(k_run, run_)}); };
  const auto one_ = [&](const Args& a) -> double { const V& c_ = a[0]; const V& at2_ = a[1]; const V& sub_ = a[2]; const V& run_ = a[3]; return steps_.push({V::rec().p(k_at, at2_).p(k_sub, sub_).p(k_spe, spe_.mGet(c_)).p(k_c, c_).p(k_run, run_)}); };
  all_({V(1.0), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_weatherTurnEnd(self, {order_}); })});
  const auto at_ = [=](const Args& a) -> V { const V& side_ = a[0]; const V& slot_ = a[1]; const V c_ = self.get(k_sides).at(side_).get(k_active).at(slot_);
    return (c_.b() ? spe_.mGet(c_) : V()).nn(V(0.0)); return V(); };
  for (js::Iter it3(self.get(k_futureAttacks)); it3.next();) { const V f_ = it3.value();
    if ((f_.inc(k_turns, -1.0) <= 0.0)) { steps_.push({V::rec().p(k_at, V(3.0)).p(k_sub, V(0.0)).p(k_spe, at_({f_.get(k_side), f_.get(k_slot)})).p(k_c, V::null()).p(k_run, V::fn([=](const Args& a) -> V {  return Battle_landFutureAttack(self, {f_}); }))}); }
  }
  for (js::Iter it4(self.get(k_wishes)); it4.next();) { const V w_ = it4.value();
    if ((w_.inc(k_turns, -1.0) <= 0.0)) { steps_.push({V::rec().p(k_at, V(4.0)).p(k_sub, V(0.0)).p(k_spe, at_({w_.get(k_side), w_.get(k_slot)})).p(k_c, V::null()).p(k_run, V::fn([=](const Args& a) -> V {  return Battle_landWish(self, {w_}); }))}); }
  }
  self.put(k_futureAttacks, self.get(k_futureAttacks).filter([&](const V& f_, const V&) -> bool { return (f_.get(k_turns).n() > 0.0); }));
  self.put(k_wishes, self.get(k_wishes).filter([&](const V& w_, const V&) -> bool { return (w_.get(k_turns).n() > 0.0); }));
  all_({V(5.2), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_fieldTurnEnd(self, {order_}); })});
  for (js::Iter it5(order_); it5.next();) { const V c_ = it5.value();
    one_({c_, V(5.0), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_sideTurnEnd(self, {c_}); })});
    one_({c_, V(5.3), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_recoverTurnEnd(self, {c_}); })});
    one_({c_, V(8.5), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_hyperCosts(self, {c_}); })});
    one_({c_, V(9.0), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_poisonTurnEnd(self, {c_}); })});
    one_({c_, V(10.0), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_burnTurnEnd(self, {c_}); })});
    one_({c_, V(25.0), V(0.0), V::fn([=](const Args& a) -> V {  if (c_.get(k_typeRestore).b()) {
          c_.put(k_typeOverride, c_.get(k_typeRestore).get(k_types));
          c_.put(k_addedType, c_.get(k_typeRestore).get(k_added));
          c_.put(k_typeRestore, V::null());
        } return V(); })});
    one_({c_, V(28.0), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_hyperPasses(self, {c_}); })});
    one_({c_, V(28.0), V(1.0), V::fn([=](const Args& a) -> V {  return Battle_lockTurnEnd(self, {c_}); })});
    one_({c_, V(28.0), V(2.0), V::fn([=](const Args& a) -> V {  return Battle_abilityTurnEnd(self, {c_}); })});
    one_({c_, V(28.0), V(3.0), V::fn([=](const Args& a) -> V {  return Battle_orbTurnEnd(self, {c_}); })});
    one_({c_, V(29.0), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_formTurnEnd(self, {c_}); })});
    one_({c_, V(29.0), V(1.0), V::fn([=](const Args& a) -> V {  return Battle_settleBoosts(self, {c_}); })});
    one_({c_, V(100.0), V(0.0), V::fn([=](const Args& a) -> V {  if (((c_.get(k_status).is(s_slp) && c_.get(k_locked).oget(k_kind).is(s_rampage)) && GameData_getMove(self.get(k_data), {c_.get(k_locked).get(k_moveId)}).get(k_rampage).b())) { c_.put(k_locked, V::null()); }
        if ((c_.get(k_rampageOver).b() && !c_.get(k_volatiles).has(s_confusion))) { Battle_addVolatile(self, {c_, c_, s_confusion}); }
        c_.put(k_rampageOver, V(false)); return V(); })});
    for (js::Iter it6(c_.get(k_volatiles), js::Iter::Keys); it6.next();) { const V v_ = it6.value();
      one_({c_, self.get(k_data).get(k_volatiles).mGet(v_).oget(k_turnEnd).nn(V(100.0)), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_volatileTurnEnd(self, {c_, v_}); })});
    }
  }
  const auto tick_ = [&](const Args& a) -> V { const V& m_ = a[0]; const V& id_ = a[1]; const V& name_ = a[2]; const V silent_ = a[3].isUndef() ? V(false) : a[3]; const V t_ = m_.mGet(id_);
    if ((t_.isUndef() || (t_.n() < 0.0))) { return V(); }
    if ((t_.n() <= 1.0)) {
      m_.del(id_);
      if (!silent_.b()) { Battle_msg(self, {js::cat({name_, " ended."})}); }
    } else { m_.mSet(id_, V((t_.n() - 1.0))); } return V(); };
  for (js::Iter it7(self.get(k_sides)); it7.next();) { const V side_ = it7.value();
    for (js::Iter it8(side_.get(k_conditions), js::Iter::Keys); it8.next();) { const V id_ = it8.value();
      const V d_ = self.get(k_data).get(k_sideConditions).mGet(id_);
      all_({V(26.0), d_.oget(k_turnEnd).nn(V(50.0)), V::fn([=](const Args& a) -> V {  return tick_({side_.get(k_conditions), id_, d_.oget(k_name).nn(id_), V(!!d_.oget(k_silentEnd).b())}); })});
    }
  }
  for (js::Iter it9(self.get(k_pseudo), js::Iter::Keys); it9.next();) { const V id_ = it9.value();
    const V d_ = self.get(k_data).get(k_pseudo).mGet(id_);
    all_({V(27.0), d_.oget(k_turnEnd).nn(V(50.0)), V::fn([=](const Args& a) -> V {  return tick_({self.get(k_pseudo), id_, d_.oget(k_name).nn(id_)}); })});
  }
  all_({V(27.7), V(0.0), V::fn([=](const Args& a) -> V {  return Battle_fieldTick(self, {}); })});
  steps_.sort([&](const V& x_, const V& y_) -> double { return V((x_.get(k_at).n() - y_.get(k_at).n())).orV([&] { return V((y_.get(k_spe).n() - x_.get(k_spe).n())); }).orV([&] { return V((x_.get(k_sub).n() - y_.get(k_sub).n())); }).n(); });
  for (js::Iter it10(steps_); it10.next();) { const V st_ = it10.value();
    if ((st_.get(k_c).b() && (st_.get(k_c).get(k_fainted).b() || !st_.get(k_c).get(k_isActive).b()))) { continue; }
    self.inc(k_faintHold, 1.0);
    self.put(k_betweenMoves, V(true));
    V ranOut_;
    { const auto end11 = js::finally([&] {
        self.inc(k_faintHold, -1.0);
        self.put(k_betweenMoves, V(false));
      });
      ranOut_ = st_.get(k_run)({});
    }
    if (ranOut_.eqB(true)) { continue; }
    Battle_processFaints(self, {});
    Battle_checkEnd(self, {});
    if (self.get(k_ended).b()) { return V(); }
  }
  Battle_processFaints(self, {});
  Battle_checkEnd(self, {}); return V();
}

V Battle_weatherTurnEnd(const V& self, const Args& a) {
  const V& order_ = a[0];
  if (((self.get(k_weather).b() && (self.get(k_weather).get(k_turns).n() > 0.0)) && (self.get(k_weather).inc(k_turns, -1.0) == 0.0))) {
    Battle_msg(self, {js::cat({self.get(k_data).get(k_weather).mGet(self.get(k_weather).get(k_id)).oget(k_name).nn(s_The_weather), " subsided."})});
    self.put(k_weather, V::null());
    Battle_syncWeatherTypes(self, {});
  }
  const V w_ = Battle_get_activeWeather(self).andV([&] { return self.get(k_data).get(k_weather).mGet(Battle_get_activeWeather(self).get(k_id)); });
  if (!w_.b()) { return V(); }
  V pct_ = w_.get(k_endOfTurnDamagePercent).nn(V(0.0));
  if (pct_.b()) { for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
      pct_ = js::opt(p_.get(k_mods).get(k_weatherDamage), [&](const V& o2) { return o2.at(w_.get(k_id)); }).nnV([&] { return pct_; });
    } }
  for (js::Iter it3(order_); it3.next();) { const V c_ = it3.value();
    if (c_.get(k_fainted).b()) { continue; }
    Battle_residualHooks(self, {c_, s_weather});
    const V spared_ = js::opt(w_.get(k_immuneTypes), [&](const V& o11) { return o11.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }).andV([&] { return V(!Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!js::optB(d_.get(k_weatherHurts), [&](const V& o12) { return o12.includes(w_.get(k_id)); })); })}).b()); });
    if ((((((!pct_.b() || c_.get(k_fainted).b()) || c_.get(k_hooks).get(k_magicGuard).b()) || js::optB(c_.get(k_hooks).get(k_weatherImmunities), [&](const V& o18) { return o18.includes(w_.get(k_id)); })) || spared_.b()) || Battle_heldOf(self, {c_}).oget(k_weatherImmune).b())) { continue; }
    if ((c_.get(k_locked).oget(k_invulnerable).b() && js::optB(w_.get(k_sparesInvulnerable), [&](const V& o19) { return o19.includes(c_.get(k_locked).get(k_invulnerable)); }))) { continue; }
    Battle_msg(self, {js::cat({c_.get(k_name), " is buffeted by the ", w_.get(k_name), "!"})});
    Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * pct_.n()))})), V::rec().p(k_indirect, V(true))});
  }
  Battle_update(self, {}); return V();
}

V Battle_sideTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  for (js::Iter it1(Battle_ownSide(self, {c_}).get(k_conditions)); it1.next();) { const V id_ = it1.at(0);
    const V r_ = self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_residual);
    if ((((!r_.b() || c_.get(k_fainted).b()) || c_.get(k_hooks).get(k_magicGuard).b()) || js::optB(r_.get(k_immuneTypes), [&](const V& o2) { return o2.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }))) { continue; }
    Battle_msg(self, {r_.get(k_message).replaceAll(s_name, c_.get(k_name))});
    Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * r_.get(k_damagePercent).n()))})), V::rec().p(k_indirect, V(true))});
  } return V();
}

V Battle_fieldTurnEnd(const V& self, const Args& a) {
  const V& order_ = a[0];
  const V terr_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    for (js::Iter it2(p_.get(k_mods).get(k_endOfTurn).nnV([&] { return V::arr({}); })); it2.next();) { const V rule_ = it2.value();
      Battle_applyFieldRule(self, {rule_, p_.get(k_field).get(k_name), order_});
    }
  }
  Battle_burstSwallowedHazards(self, {order_});
  if (terr_.b()) {
    const V phaseId_ = Battle_currentPhase(self, {}).oget(k_id);
    for (js::Iter it3(terr_.get(k_events).nnV([&] { return V::arr({}); })); it3.next();) { const V ev_ = it3.value();
      const V first_ = ev_.get(k_firstTurn).nnV([&] { return ev_.get(k_every); });
      if (((((ev_.get(k_every).n() > 0.0) && (self.get(k_turn).n() >= first_.n())) && (std::fmod((self.get(k_turn).n() - first_.n()), ev_.get(k_every).n()) == 0.0)) && (!ev_.get(k_phase).b() || ev_.get(k_phase).eq(phaseId_)))) { Battle_applyFieldRule(self, {ev_, terr_.get(k_name), order_}); }
    }
  }
  Battle_runPendingFieldChanges(self, {});
  Battle_weatherTransition(self, {});
  Battle_pseudoTransition(self, {}); return V();
}

V Battle_fieldTick(const V& self, const Args& a) {
  const V terr_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  if (((self.get(k_overlay).b() && (self.get(k_overlay).get(k_turns).n() > 0.0)) && (self.get(k_overlay).inc(k_turns, -1.0) == 0.0))) {
    Battle_msg(self, {js::cat({self.get(k_data).get(k_terrains).mGet(self.get(k_overlay).get(k_id)).oget(k_name).nn(s_The_overlay), " faded."})});
    self.put(k_overlay, V::null());
    self.get(k_fieldMoveCache).clear();
  }
  if (((self.get(k_terrain).b() && (self.get(k_terrain).get(k_turns).n() > 0.0)) && (self.get(k_terrain).inc(k_turns, -1.0) == 0.0))) { Battle_endField(self, {}); }
  if ((((self.get(k_terrain).b() && self.get(k_terrain).get(k_id).eq(terr_.oget(k_id))) && terr_.get(k_phases).oget(k_length).b()) && !self.get(k_terrain).get(k_phaseLeft).isUndef())) {
    if ((self.get(k_terrain).inc(k_phaseLeft, -1.0) <= 0.0)) {
      self.get(k_terrain).put(k_phase, V(std::fmod(self.get(k_terrain).get(k_phase).nn(V(0.0)).add(V(1.0)).n(), terr_.get(k_phases).len())));
      const V ph_ = terr_.get(k_phases).at(self.get(k_terrain).get(k_phase));
      self.get(k_terrain).put(k_phaseLeft, ph_.get(k_turns));
      Battle_msg(self, {ph_.get(k_message).nnV([&] { return js::cat({ph_.get(k_name), " began."}); })});
    }
  } return V();
}

V Battle_residualHooks(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& when_ = a[1];
  for (js::Iter it1(c_.get(k_hooks).get(k_onResidual).nnV([&] { return V::arr({}); })); it1.next();) { const V r_ = it1.value();
    const bool heals_ = (!r_.get(k_healPercent).isUndef() || !r_.get(k_damagePercent).isUndef());
    if (!when_.eq(((heals_ && r_.get(k_weather).b()) ? s_weather : ((heals_ || r_.get(k_cureStatusChance).b()) ? s_recover : s_late)))) { continue; }
    if (((c_.get(k_fainted).b() || !Battle_condOk(self, {c_, r_}).b()) || (when_.is(s_late) && !c_.get(k_activeTurns).b()))) { continue; }
    const V name_ = Battle_hookName(self, {c_, s_onResidual, r_}); const double times_ = (r_.get(k_perFaintedFoe).b() ? Battle_foeSide(self, {c_}).get(k_party).filter([&](const V& f_, const V&) -> bool { return f_.get(k_fainted).b(); }).len() : 1.0);
    if ((r_.get(k_healPercent).b() && js::truthy(times_))) {
      for (js::Iter it2((r_.get(k_allies).b() ? V::arr().a(c_).spread(Battle_ownSide(self, {c_}).get(k_active).filter([&](const V& o_, const V&) -> bool { return !o_.eq(c_); })) : V::arr({c_}))); it2.next();) { const V t_ = it2.value();
        if (((t_.b() && !t_.get(k_fainted).b()) && (t_.get(k_hp).n() < t_.get(k_maxHp).n()))) {
          Battle_heal(self, {t_, V((js::NN{t_.get(k_maxHp).n(), f_frac({r_.get(k_healPercent)}).n()}.mul() * times_))});
          Battle_msg(self, {(r_.get(k_message).b() ? r_.get(k_message).replaceAll(s_name, t_.get(k_name)) : js::cat({"[", name_, "] ", t_.get(k_name), " restored HP."}))});
        }
      }
    }
    if ((r_.get(k_damagePercent).b() && !c_.get(k_hooks).get(k_magicGuard).b())) {
      Battle_msg(self, {(r_.get(k_message).b() ? r_.get(k_message).replaceAll(s_name, c_.get(k_name)) : js::cat({"[", name_, "] ", c_.get(k_name), " was hurt!"}))});
      Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor(js::NN{c_.get(k_maxHp).n(), f_frac({r_.get(k_damagePercent)}).n()}.mul())})), V::rec().p(k_indirect, V(true))});
    }
    if (((r_.get(k_cureStatusChance).b() && c_.get(k_status).b()) && f_chance({self.get(k_rng), V((r_.get(k_cureStatusChance).n() / 100.0))}).b())) {
      c_.put(k_status, V::null());
      Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " cured its status!"})});
      if ((r_.get(k_onCure).oget(k_healPercent).b() && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) { Battle_heal(self, {c_, V(js::NN{c_.get(k_maxHp).n(), f_frac({r_.get(k_onCure).get(k_healPercent)}).n()}.mul())}); }
      if (r_.get(k_onCure).oget(k_stats).b()) { Battle_boost(self, {c_, r_.get(k_onCure).get(k_stats)}); }
    }
    if (r_.get(k_stats).b()) { Battle_boost(self, {c_, r_.get(k_stats)}); }
    if (((r_.get(k_volatile).b() && !c_.get(k_fainted).b()) && !c_.get(k_volatiles).has(r_.get(k_volatile)))) { Battle_addVolatile(self, {c_, c_, r_.get(k_volatile)}); }
    if ((((r_.get(k_status).b() && !c_.get(k_fainted).b()) && !c_.get(k_status).b()) && !Battle_statusImmune(self, {c_, r_.get(k_status)}).b())) { Battle_inflictStatus(self, {c_, r_.get(k_status)}); }
    if (((r_.get(k_useMove).b() && !c_.get(k_fainted).b()) && !((c_.get(k_movedThisTurn).b() && !!c_.get(k_lastMoveId).b()) && js::optB(r_.get(k_unlessUsed), [&](const V& o3) { return o3.includes(c_.get(k_lastMoveId)); })))) {
      const V move_ = GameData_getMove(self.get(k_data), {r_.get(k_useMove)}); const V full_ = move_.get(k_onHitEffects).find([&](const V& e_, const V&) -> bool { return e_.get(k_type).is(s_stockpile); });
      if ((!(full_.oget(k_type).is(s_stockpile) && (c_.get(k_stockpile).n() >= full_.get(k_max).n())) && !Battle_wontWork(self, {c_, move_, move_.get(k_type), V::arr({c_})}).b())) { Battle_useExtra(self, {c_, move_}); }
    }
  } return V();
}

V Battle_recoverTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  Battle_residualHooks(self, {c_, s_recover});
  const V healer_ = c_.get(k_hooks).get(k_healsAllyStatusChance); const V pal_ = Battle_allyOf(self, {c_});
  if (((healer_.b() && pal_.oget(k_status).b()) && f_chance({self.get(k_rng), V((healer_.n() / 100.0))}).b())) {
    pal_.put(k_status, V::null());
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " cured ", pal_.get(k_name), "'s status!"})});
  }
  const V hh_ = Battle_heldOf(self, {c_});
  if (hh_.oget(k_endOfTurnHealPercent).b()) { Battle_itemTurnEnd(self, {c_, hh_}); } return V();
}

V Battle_itemTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& hh_ = a[1];
  const V name_ = GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name); const bool healsThis_ = (!hh_.get(k_endOfTurnHealTypes).b() || hh_.get(k_endOfTurnHealTypes).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }));
  if (((hh_.get(k_endOfTurnHealPercent).b() && healsThis_) && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) {
    Battle_healMI(self, {c_, V((c_.get(k_maxHp).n() * hh_.get(k_endOfTurnHealPercent).n()))});
    Battle_msg(self, {js::cat({c_.get(k_name), " restored a little HP using its ", name_, "."})});
  } else if (((hh_.get(k_endOfTurnDamagePercent).b() && !healsThis_) && !c_.get(k_hooks).get(k_magicGuard).b())) {
    Battle_msg(self, {js::cat({c_.get(k_name), " is hurt by its ", name_, "!"})});
    Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * hh_.get(k_endOfTurnDamagePercent).n()))})), V::rec().p(k_indirect, V(true))});
  } return V();
}

V Battle_poisonTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  if ((!c_.get(k_status).is(s_psn) && !c_.get(k_status).is(s_tox))) { return V(); }
  if (c_.get(k_status).is(s_tox)) { c_.put(k_toxicCounter, V(js::minOf({15.0, c_.get(k_toxicCounter).add(V(1.0)).n()}))); }
  if (c_.get(k_hooks).get(k_poisonHeal).b()) {
    if ((c_.get(k_hp).n() < c_.get(k_maxHp).n())) {
      Battle_heal(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() / 8.0))}))});
      Battle_msg(self, {js::cat({"[", Battle_hookName(self, {c_, s_poisonHeal}), "] ", c_.get(k_name), " restored HP."})});
    }
  } else if ((!c_.get(k_hooks).get(k_magicGuard).b() && !c_.get(k_hooks).get(k_unhinderedByStatus).b())) {
    Battle_msg(self, {js::cat({c_.get(k_name), " is hurt by poison!"})});
    const V lost_ = Battle_applyDamage(self, {c_, (c_.get(k_status).is(s_psn) ? V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() / 8.0))})) : V((js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() / 16.0))}) * c_.get(k_toxicCounter).n()))), V::rec().p(k_indirect, V(true))});
    const V eaten_ = ((lost_.n() > 0.0) ? Battle_allActive(self, {}).find([&](const V& o_, const V&) -> bool { return (!o_.get(k_fainted).b() && o_.get(k_hooks).get(k_onPoisonDamage).b()); }).oget(k_hooks).oget(k_onPoisonDamage) : V());
    if ((eaten_.b() && !c_.get(k_fainted).b())) { Battle_boost(self, {c_, eaten_}); }
  } return V();
}

V Battle_burnTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (((!c_.get(k_status).is(s_brn) || c_.get(k_hooks).get(k_magicGuard).b()) || c_.get(k_hooks).get(k_unhinderedByStatus).b())) { return V(); }
  Battle_msg(self, {js::cat({c_.get(k_name), " is hurt by its burn!"})});
  V mult_ = c_.get(k_hooks).get(k_burnDamageMultiplier).nn(V(1.0));
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    mult_ = V(mult_.n() * js::nnN(p_.get(k_mods).get(k_burnDamageMultiplier), 1.0));
  }
  const double dmg_ = std::floor((js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() / 16.0))}) * mult_.n()));
  if ((dmg_ > 0.0)) { Battle_applyDamage(self, {c_, V(dmg_), V::rec().p(k_indirect, V(true))}); } return V();
}

V Battle_thisTurn(const V& self, const Args& a) {
  return V(js::maxOf({1.0, self.get(k_turn).n()})); return V();
}

V Battle_lockRunsOn(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V((!!c_.get(k_locked).b() && !!self.get(k_data).get(k_moves).mGet(c_.get(k_locked).get(k_moveId)).oget(k_lockTurns).oget(k_runsOn).b())); return V();
}

V Battle_lockTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V move_ = (c_.get(k_locked).b() ? self.get(k_data).get(k_moves).mGet(c_.get(k_locked).get(k_moveId)) : V()); const V lt_ = move_.oget(k_lockTurns);
  if ((!lt_.oget(k_runsOn).b() || !c_.get(k_locked).b())) { return V(); }
  const bool over_ = ((c_.get(k_locked).inc(k_turns, -1.0) <= 0.0) || !!Battle_flagDisabledBy(self, {c_, move_}).b()); const V line_ = (over_ ? lt_.get(k_endMessage) : lt_.get(k_continueMessage));
  if (over_) { c_.put(k_locked, V::null()); }
  if (line_.b()) { Battle_msg(self, {line_.replaceAll(s_name, c_.get(k_name))}); } return V();
}

V Battle_abilityTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  Battle_residualHooks(self, {c_, s_late});
  if (c_.get(k_fainted).b()) { return V(); }
  if (c_.get(k_hooks).get(k_moody).b()) { Battle_moody(self, {c_}); }
  if (c_.get(k_hooks).get(k_randomBoostEachTurn).b()) {
    const V keys_ = V::arr({s_atk, s_def, s_spa, s_spd, s_spe, s_acc, s_eva}).filter([&](const V& k_, const V&) -> bool { return (c_.get(k_boosts).at(k_).n() < 6.0); });
    if (js::truthy(keys_.len())) { Battle_boost(self, {c_, V::rec().pv(keys_.at(f_randInt({self.get(k_rng), V(0.0), V((keys_.len() - 1.0))})), V(1.0))}); }
  }
  if (c_.get(k_hooks).get(k_randomTypeEachTurn).b()) { Battle_setRandomType(self, {c_}); }
  const V bd_ = c_.get(k_hooks).get(k_damagesSleepingFoes);
  if (bd_.b()) { for (js::Iter it1(Battle_foeSide(self, {c_}).get(k_active)); it1.next();) { const V f_ = it1.value();
      if ((((!f_.b() || f_.get(k_fainted).b()) || !Battle_asleep(self, {f_}).b()) || f_.get(k_hooks).get(k_magicGuard).b())) { continue; }
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", f_.get(k_name), " is tormented!"})});
      Battle_applyDamage(self, {f_, V(js::maxOf({1.0, std::floor((f_.get(k_maxHp).n() * bd_.n()))})), V::rec().p(k_indirect, V(true))});
    } }
  if (c_.get(k_hooks).get(k_foeTurnEnd).b()) { Battle_wearDownFoes(self, {c_}); }
  if (c_.get(k_fainted).b()) { return V(); }
  if (c_.get(k_hooks).get(k_randomWeather).b()) { Battle_stirWeather(self, {c_}); }
  if (c_.get(k_hooks).get(k_castsDelayed).b()) { Battle_castDelayed(self, {c_}); }
  const V rg_ = c_.get(k_hooks).get(k_regrowBerry);
  if (((rg_.b() && !c_.get(k_item).b()) && c_.get(k_lastBerry).b())) {
    const bool always_ = (!!Battle_get_activeWeather(self).b() && !!js::optB(rg_.get(k_alwaysInWeather), [&](const V& o2) { return o2.includes(Battle_get_activeWeather(self).get(k_id)); }));
    if ((always_ || f_chance({self.get(k_rng), V((rg_.get(k_chance).n() / 100.0))}).b())) {
      c_.put(k_item, c_.get(k_lastBerry));
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " harvested one ", self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_name).nnV([&] { return c_.get(k_item); }), "!"})});
    }
  }
  if ((c_.get(k_cudChew).b() && (self.get(k_turn).n() >= c_.get(k_cudChew).get(k_due).n()))) {
    const V id_ = c_.get(k_cudChew).get(k_item);
    c_.put(k_cudChew, V::null());
    Battle_eatBerryAgain(self, {c_, id_});
  }
  if ((c_.get(k_hooks).get(k_picksUpItems).b() && !c_.get(k_item).b())) {
    const V from_ = Battle_allActive(self, {}).filter([&](const V& o_, const V&) -> bool { return ((!o_.eq(c_) && o_.get(k_lastConsumed).b()) && o_.get(k_itemUsedTurn).eq(Battle_thisTurn(self, {}))); });
    if (js::truthy(from_.len())) {
      const V o_ = ((from_.len() == 1.0) ? from_.at(0.0) : from_.at(f_randInt({self.get(k_rng), V(0.0), V((from_.len() - 1.0))})));
      c_.put(k_item, o_.get(k_lastConsumed));
      o_.put(k_lastConsumed, V::null());
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " found one ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})});
    }
  }
  if (((((c_.get(k_hooks).get(k_fetchesFailedBall).b() && !c_.get(k_item).b()) && c_.get(k_side).eqN(0.0)) && self.get(k_failedBall).b()) && !self.get(k_ballFetched).b())) {
    c_.put(k_item, self.get(k_failedBall));
    self.put(k_ballFetched, V(true));
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " found a ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})});
  } return V();
}

V Battle_wearDownFoes(const V& self, const Args& a) {
  const V& c_ = a[0];
  for (js::Iter it1(Battle_foeSide(self, {c_}).get(k_active)); it1.next();) { const V f_ = it1.value();
    if ((((!f_.b() || f_.get(k_fainted).b()) || c_.get(k_fainted).b()) || f_.get(k_hooks).get(k_magicGuard).b())) { continue; }
    const V r_ = js::opt(c_.get(k_hooks).get(k_foeTurnEnd), [&](const V& o3) { return o3.find([&](const V& x_, const V&) -> bool { return (Battle_condOk(self, {c_, x_}).b() && (!x_.get(k_foe).b() || Battle_condOk(self, {f_, x_.get(k_foe)}).b())); }); });
    if (!r_.b()) { continue; }
    if ((r_.get(k_cycle).b() && (c_.get(k_cycleAt).n() < 0.0))) { c_.put(k_cycleAt, f_randInt({self.get(k_rng), V(0.0), V((r_.get(k_cycle).len() - 1.0))})); }
    const V part2_ = (r_.get(k_cycle).b() ? r_.get(k_cycle).at(std::fmod(c_.get(k_cycleAt).n(), r_.get(k_cycle).len())) : V((js::nnN(r_.get(k_percent), 0.0) * (r_.get(k_upTo).b() ? f_.get(k_activeTurns).n() : 1.0))));
    if ((part2_.n() <= 0.0)) { continue; }
    Battle_msg(self, {r_.get(k_message).nnV([&] { return js::cat({"[", Battle_hookName(self, {c_, s_foeTurnEnd, r_}), "] {foe} is losing its strength!"}); }).replaceAll(s_name, c_.get(k_name)).replaceAll(s_foe, f_.get(k_name))});
    const V lost_ = Battle_applyDamage(self, {f_, V(js::maxOf({1.0, std::floor((f_.get(k_maxHp).n() * (r_.get(k_upTo).b() ? js::minOf({r_.get(k_upTo).n(), part2_.n()}) : part2_.n())))})), V::rec().p(k_indirect, V(true))});
    if ((!r_.get(k_drains).b() || (lost_.n() <= 0.0))) { continue; }
    if (f_.get(k_hooks).get(k_drainHurts).b()) { Battle_oozeHurts(self, {c_, f_, lost_}); } else { Battle_healMI(self, {c_, f_modify({lost_, Battle_drainBoost(self, {c_})})}); }
  }
  if ((c_.get(k_cycleAt).n() >= 0.0)) { c_.inc(k_cycleAt, 1.0); } return V();
}

V Battle_orbTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V hh_ = Battle_heldOf(self, {c_});
  if ((hh_.oget(k_endOfTurnDamagePercent).b() && !hh_.get(k_endOfTurnHealPercent).b())) { Battle_itemTurnEnd(self, {c_, hh_}); }
  const V orb_ = hh_.oget(k_endOfTurnStatus);
  if ((((orb_.b() && !c_.get(k_fainted).b()) && !c_.get(k_status).b()) && !Battle_statusImmune(self, {c_, orb_, c_}).b())) {
    Battle_msg(self, {js::cat({c_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " activated!"})});
    Battle_inflictStatus(self, {c_, orb_, c_});
  } return V();
}

V Battle_formTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0];
  Battle_checkThreshold(self, {c_, s_turnEnd});
  if (c_.get(k_hooks).get(k_fixedAltMode).b()) { Battle_holdAltMode(self, {c_}); }
  if ((c_.get(k_hooks).get(k_alternatesMode).b() && !c_.get(k_terastallized).b())) {
    c_.put(k_altMode, V(!c_.get(k_altMode).b()));
    const V mf_ = (c_.get(k_hooks).get(k_altModeForm).b() ? BattleCreature_resolveForm(c_, {(c_.get(k_altMode).b() ? c_.get(k_hooks).get(k_altModeForm) : s_base)}) : V::null());
    if (((mf_.b() && !mf_.eq(c_.get(k_formId))) && !c_.get(k_megaEvolved).b())) { BattleCreature_changeForm(c_, {mf_, V(false)}); }
  } return V();
}
}  // namespace gen
}  // namespace ashveil
