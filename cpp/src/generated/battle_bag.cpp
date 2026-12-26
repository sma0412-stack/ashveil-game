// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_one(const Args& a) {
  const V& name_ = a[0];
  return js::cat({(l_A_E_I_O_U().includes(name_.slice(0.0, 1.0)) ? s_an : s_a), " ", name_});
}

const V& c_PRACTICE() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({V::arr({V(600.0), V(5.0)}), V::arr({V(450.0), V(4.0)}), V::arr({V(300.0), V(3.0)}), V::arr({V(150.0), V(2.0)}), V::arr({V(30.0), V(1.0)})}); }(); return v; }

const V& c_BROKE_FREE() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_Oh_no_It_broke_free, s_Aw_It_looked_caught_for_a_moment, s_Argh_It_was_nearly_caught, s_So_close_It_only_just_got_out}); }(); return v; }

V Battle_trainerName(const V& self, const Args& a) {
  const V& c_ = a[0];
  return (c_.get(k_mine).b() ? s_You : Battle_teamOf(self, {c_}).get(k_trainer).oget(k_name).nn(s_The_foe)); return V();
}

V Battle_asPatient(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V::rec().p(k_maxHp, c_.get(k_maxHp)).p(k_moves, c_.get(k_savedMoves).nnV([&] { return c_.get(k_ref).get(k_moves); })).p(k_conditions, (c_.get(k_isActive).b() ? V::arr().spread(c_.get(k_volatiles).keys()) : V::arr({}))); return V();
}

V Battle_deafTo(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& item_ = a[1];
  return (!!item_.get(k_sound).b() ? c_.get(k_isActive) : V(false)).andV([&] { return V(!!js::optB(c_.get(k_hooks).get(k_onImmunity).oget(k_flags), [&](const V& o1) { return o1.includes(s_sound); })); }); return V();
}

V Battle_itemFails(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& itemId_ = a[1]; const V& partyIndex_ = a[2]; const V& moveIndex_ = a[3]; const V& at_ = a[4];
  const V item_ = GameData_getItem(self.get(k_data), {itemId_}); const V use_ = item_.get(k_inBattle); const V side_ = Battle_ownSide(self, {user_});
  if (Battle_get_formal(self).b()) { return s_Nothing_from_the_bag_in_a_formal; }
  if (item_.get(k_capture).b()) { return Battle_ballFails(self, {user_, at_}); }
  if (use_.oget(k_escape).b()) { return ((!self.get(k_opts).get(k_wild).b() || !user_.get(k_mine).b()) ? s_There_s_no_running_from_a_traine : (Battle_get_isBossBattle(self).b() ? s_You_can_t_run_from_this_fight : V::null())); }
  if (use_.oget(k_wakesAll).b()) { return (Battle_allActive(self, {}).some([&](const V& c2_, const V&) -> bool { return (c2_.get(k_status).is(s_slp) && !Battle_deafTo(self, {c2_, item_}).b()); }) ? V::null() : c_NO_EFFECT()); }
  const V c_ = side_.get(k_party).at(partyIndex_);
  if ((!c_.b() || !c_.get(k_team).eq(user_.get(k_team)))) { return c_NO_EFFECT(); }
  const V stops_ = ((c_.get(k_isActive).b() && !c_.get(k_fainted).b()) ? V::arr().spread(c_.get(k_volatiles).keys()).mapV([&](const V& v_, const V&) -> V { return self.get(k_data).get(k_volatiles).mGet(v_); }).find([&](const V& d_, const V&) -> bool { return d_.oget(k_suppressesItem).b(); }) : V());
  if (stops_.b()) { return js::cat({stops_.get(k_name), " keeps items from working on ", c_.get(k_name), "!"}); }
  if (((use_.oget(k_calms).b() || c_.get(k_ref).get(k_hyper).b()) || Battle_hyperOf(self, {c_}).b())) { return ((use_.oget(k_calms).b() && (c_.get(k_ref).get(k_hyper).b() || Battle_hyperOf(self, {c_}).b())) ? V::null() : c_NO_EFFECT()); }
  if (Battle_deafTo(self, {c_, item_}).b()) { return c_NO_EFFECT(); }
  if ((item_.get(k_heal).b() && !f_medicineFails({item_, c_.get(k_ref), Battle_asPatient(self, {c_}), moveIndex_}).b())) { return V::null(); }
  if (((use_.b() && c_.get(k_isActive).b()) && !c_.get(k_fainted).b())) {
    const V way_ = c_.get(k_hooks).get(k_statChangeMultiplier).nn(V(1.0));
    if ((use_.get(k_stats).b() && js::objEntries(use_.get(k_stats)).some([&](const V& p1, const V&) -> bool { const V k_ = p1.at(0.0); const V n_ = p1.at(1.0); return (((n_.n() * way_.n()) > 0.0) ? (c_.get(k_boosts).at(k_).n() < 6.0) : (c_.get(k_boosts).at(k_).n() > -6.0)); }))) { return V::null(); }
    if ((use_.get(k_volatile).b() && !c_.get(k_volatiles).has(use_.get(k_volatile)))) { return V::null(); }
    if ((use_.get(k_sideCondition).b() && !side_.get(k_conditions).has(use_.get(k_sideCondition)))) { return V::null(); }
  }
  return c_NO_EFFECT(); return V();
}

V Battle_useItem(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& itemId_ = a[1]; const V& partyIndex_ = a[2]; const V& moveIndex_ = a[3];
  const V item_ = GameData_getItem(self.get(k_data), {itemId_}); const V use_ = item_.get(k_inBattle); const V side_ = Battle_ownSide(self, {user_});
  Battle_msg(self, {js::cat({Battle_trainerName(self, {user_}), " used ", f_one({item_.get(k_name)}), "!"})});
  const V why_ = Battle_itemFails(self, {user_, itemId_, partyIndex_, moveIndex_});
  const V own_ = Battle_teamOf(self, {user_}).get(k_items);
  if (why_.b()) {
    Battle_msg(self, {why_});
    if (user_.get(k_mine).b()) { self.get(k_unused).push({itemId_}); }
    return V();
  }
  if ((!user_.get(k_mine).b() && !item_.get(k_reusable).b())) { own_.splice({V(own_.indexOf(itemId_)), V(1.0)}); }
  if (use_.oget(k_escape).b()) {
    Battle_msg(self, {s_You_got_away_safely});
    self.put(k_fled, V(true));
    Battle_finish(self, {});
    return V();
  }
  if (use_.oget(k_wakesAll).b()) {
    for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c2_ = it1.value();
      if ((c2_.get(k_status).is(s_slp) && !Battle_deafTo(self, {c2_, item_}).b())) {
        c2_.put(k_status, V::null());
        c2_.put(k_sleepTurns, V(0.0));
      }
    }
    Battle_msg(self, {s_The_tune_woke_everyone_up});
    return V();
  }
  const V c_ = side_.get(k_party).at(partyIndex_);
  if (use_.oget(k_calms).b()) {
    c_.get(k_ref).put(k_hyper, V(false));
    Battle_calmDown(self, {c_, s_name_calmed_down});
  }
  if (item_.get(k_heal).b()) {
    const V patient_ = Battle_asPatient(self, {c_}); const V back_ = c_.get(k_fainted).andV([&] { return V(side_.get(k_active).includes(c_)); });
    const V lines_ = f_takeMedicine({self.get(k_data), item_, c_.get(k_ref), c_.get(k_name), patient_, moveIndex_});
    if (back_.b()) { BattleCreature_resetOnSwitchOut(c_, {}); }
    for (js::Iter it2(lines_); it2.next();) { const V line_ = it2.value();
      Battle_msg(self, {line_});
    }
    if (back_.b()) { Battle_comeBack(self, {c_}); } else if (c_.get(k_isActive).b()) {
      for (js::Iter it3(item_.get(k_heal).get(k_cureVolatiles).nnV([&] { return V::arr({}); })); it3.next();) { const V v_ = it3.value();
        if (c_.get(k_volatiles).has(v_)) { Battle_endVolatile(self, {c_, v_}); }
      }
      Battle_checkThreshold(self, {c_});
    }
  } else if (item_.get(k_friendship).b()) { f_changeFriendship({self.get(k_data), c_.get(k_ref), item_.get(k_friendship).at(((f_friendshipOf({c_.get(k_ref)}).n() < 100.0) ? 0.0 : ((f_friendshipOf({c_.get(k_ref)}).n() < 200.0) ? 1.0 : 2.0)))}); }
  if (use_.oget(k_stats).b()) { Battle_boost(self, {c_, use_.get(k_stats)}); }
  if (use_.oget(k_volatile).b()) { Battle_addVolatile(self, {c_, c_, use_.get(k_volatile)}); }
  if (use_.oget(k_sideCondition).b()) { Battle_raiseSide(self, {c_, use_.get(k_sideCondition), self.get(k_data).get(k_sideConditions).mGet(use_.get(k_sideCondition)).get(k_defaultTurns)}); } return V();
}

V Battle_comeBack(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V q_ = self.get(k_turnQueue).nnV([&] { return V::arr({}); });
  { double i_ = (q_.len() - 1.0); for (; (i_ > self.get(k_turnPos).n()); i_--) { if (q_.at(i_).get(k_c).eq(c_)) { q_.splice({V(i_), V(1.0)}); } } }
  Battle_disguise(self, {c_});
  Battle_onEntry(self, {c_}); return V();
}

V Battle_returnItems(const V& self, const Args& a) {
  for (js::Iter it1(self.get(k_turnQueue).nnV([&] { return V::arr({}); }).slice(self.get(k_turnPos).n())); it1.next();) { const V t2 = it1.value(); const V a_ = t2.get(k_a); const V c_ = t2.get(k_c);
    if ((c_.get(k_mine).b() && (a_.get(k_kind).is(s_item) || a_.get(k_kind).is(s_capture)))) { self.get(k_unused).push({a_.get(k_itemId)}); }
  } return V();
}

V Battle_ballTarget(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& at_ = a[1];
  const V foes_ = Battle_foeSide(self, {user_}).get(k_active); const V aimed_ = (at_.b() ? foes_.at(at_.get(k_slot)) : V());
  return ((aimed_.b() && !aimed_.get(k_fainted).b()) ? aimed_ : foes_.find([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); })); return V();
}

V Battle_ballFails(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& at_ = a[1];
  const V t_ = Battle_ballTarget(self, {user_, at_});
  if (!t_.b()) { return s_There_is_nothing_to_catch; }
  if (!self.get(k_opts).get(k_wild).b()) {
    if ((!self.get(k_opts).get(k_snags).b() || !t_.get(k_ref).get(k_shadow).b())) { return s_You_can_t_capture_another_traine; }
    if (Battle_teamOf(self, {t_}).get(k_trainer).oget(k_noSnagging).b()) { return s_Something_keeps_you_from_throwin; }
  } else if ((Battle_foeSide(self, {user_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return (f_.b() && !f_.get(k_fainted).b()); }).len() > 1.0)) { return s_You_can_t_take_aim_while_there_a; }
  if (Battle_hiddenIn(self, {t_}).b()) { return s_You_can_t_take_aim_at_something_; }
  if ((t_.get(k_helper).b() || (t_.get(k_boss).b() && !t_.get(k_boss).get(k_capturable).b()))) { return s_It_can_t_be_caught; }
  if ((t_.get(k_shields).n() > 0.0)) { return js::cat({t_.get(k_name), " is shielded and can't be caught yet!"}); }
  return V::null(); return V();
}

V Battle_placeIs(const V& self, const Args& a) {
  const V& place_ = a[0];
  return V((!!js::optB(self.get(k_opts).get(k_places), [&](const V& o1) { return o1.includes(place_); }) || Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return js::optB(p_.get(k_mods).get(k_places), [&](const V& o4) { return o4.includes(place_); }); }))); return V();
}

V Battle_familyUses(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& itemId_ = a[1];
  const V family_ = V::set(V::arr({id_}));
  { bool grew_ = true; for (; grew_; ) {
      grew_ = false;
      for (js::Iter it1(self.get(k_data).get(k_species), js::Iter::Values); it1.next();) { const V s_ = it1.value();
        for (js::Iter it2(s_.get(k_evolutions).nnV([&] { return V::arr({}); })); it2.next();) { const V e_ = it2.value();
          if (!(family_.has(s_.get(k_id)) == family_.has(e_.get(k_to)))) {
            family_.add1(s_.get(k_id));
            family_.add1(e_.get(k_to));
            grew_ = true;
          }
        }
      }
    } }
  return V(V::arr().spread(family_).some([&](const V& f_, const V&) -> bool { return self.get(k_data).get(k_species).mGet(f_).oget(k_evolutions).nnV([&] { return V::arr({}); }).some([&](const V& e_, const V&) -> bool { return e_.get(k_item).eq(itemId_); }); })); return V();
}

V Battle_captureRuleFits(const V& self, const Args& a) {
  const V& r_ = a[0]; const V& user_ = a[1]; const V& t_ = a[2];
  const V own_ = Battle_ownSide(self, {user_}).get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.get(k_fainted).b()); }); const V level_ = t_.get(k_ref).get(k_level);
  if ((r_.get(k_types).b() && !r_.get(k_types).some([&](const V& x_, const V&) -> bool { return t_.get(k_types).includes(x_); }))) { return V(false); }
  if ((r_.get(k_species).b() && !BattleCreature_isOf(t_, {r_.get(k_species)}).b())) { return V(false); }
  if ((r_.get(k_status).b() && !(t_.get(k_status).b() && r_.get(k_status).includes(t_.get(k_status))))) { return V(false); }
  if ((!r_.get(k_untilTurn).isUndef() && (self.get(k_turn).n() > r_.get(k_untilTurn).n()))) { return V(false); }
  if ((!r_.get(k_maxLevel).isUndef() && (level_.n() > r_.get(k_maxLevel).n()))) { return V(false); }
  if ((!r_.get(k_levelRatio).isUndef() && !own_.some([&](const V& c_, const V&) -> bool { return ((r_.get(k_levelRatio).n() > 1.0) ? (c_.get(k_ref).get(k_level).n() >= (level_.n() * r_.get(k_levelRatio).n())) : (c_.get(k_ref).get(k_level).n() > level_.n())); }))) { return V(false); }
  if ((!r_.get(k_baseSpeed).isUndef() && js::NN{GameData_getSpecies(self.get(k_data), {t_.get(k_ref).get(k_speciesId)}).get(k_baseStats).get(k_spe).n(), r_.get(k_baseSpeed).n()}.lt())) { return V(false); }
  if ((r_.get(k_owned).b() && !js::optB(self.get(k_opts).get(k_caught), [&](const V& o1) { return o1.includes(t_.get(k_rootId)); }))) { return V(false); }
  if ((r_.get(k_place).b() && !Battle_placeIs(self, {r_.get(k_place)}).b())) { return V(false); }
  if ((r_.get(k_mate).b() && !own_.some([&](const V& c_, const V&) -> bool { return (((c_.get(k_rootId).eq(t_.get(k_rootId)) && !c_.get(k_ref).get(k_gender).eq(t_.get(k_ref).get(k_gender))) && !c_.get(k_ref).get(k_gender).is(s_N)) && !t_.get(k_ref).get(k_gender).is(s_N)); }))) { return V(false); }
  return (!r_.get(k_evolvesWith).b() ? V(true) : Battle_familyUses(self, {t_.get(k_ref).get(k_speciesId), r_.get(k_evolvesWith)})); return V();
}

V Battle_ballTimes(const V& self, const Args& a) {
  const V& ball_ = a[0]; const V& user_ = a[1]; const V& t_ = a[2];
  const V r_ = js::opt(ball_.get(k_when), [&](const V& o2) { return o2.find([&](const V& x_, const V&) -> bool { return Battle_captureRuleFits(self, {x_, user_, t_}).b(); }); });
  if (!r_.b()) { return ball_.get(k_rate); }
  if (r_.get(k_perTurn).b()) { return V(js::minOf({js::nnN(r_.get(k_max), 255.0), (1.0 + (r_.get(k_perTurn).n() * js::maxOf({0.0, (self.get(k_turn).n() - 1.0)})))})); }
  if (r_.get(k_perLevelBelow).b()) { return V(js::maxOf({1.0, ((r_.get(k_perLevelBelow).n() - t_.get(k_ref).get(k_level).n()) / 10.0)})); }
  return r_.get(k_times).nn(V(1.0)); return V();
}

V Battle_captureValue(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& itemId_ = a[1]; const V& t_ = a[2];
  const V ball_ = GameData_getItem(self.get(k_data), {itemId_}).get(k_capture); const V sp_ = GameData_getSpecies(self.get(k_data), {t_.get(k_ref).get(k_speciesId)});
  V rate_ = Battle_trainerMon(self, {t_}).oget(k_catchRate).nnV([&] { return sp_.get(k_catchRate); }).nnV([&] { return GameData_getSpecies(self.get(k_data), {f_rootSpecies({self.get(k_data).get(k_species), sp_.get(k_id)})}).get(k_catchRate); }).nn(V(45.0));
  if ((sp_.get(k_caughtWith).b() && !sp_.get(k_caughtWith).eq(itemId_))) { rate_ = V((rate_.n() / 10.0)); } else {
    rate_ = V(js::NN{rate_.n(), Battle_ballTimes(self, {ball_, user_, t_}).n()}.mul()).add(js::opt(ball_.get(k_byWeight), [&](const V& o1) { return o1.find([&](const V& w_, const V&) -> bool { return js::NN{Battle_weightOf(self, {t_}).n(), (w_.get(k_from).n() * 10.0)}.ge(); }); }).oget(k_add).nn(V(0.0)));
    if (ball_.get(k_cap).b()) { rate_ = V(js::maxOf({1.0, js::minOf({ball_.get(k_cap).n(), rate_.n()})})); }
  }
  const double whole_ = (3.0 * t_.get(k_maxHp).n());
  double x_ = (((whole_ - (2.0 * t_.get(k_hp).n())) * rate_.n()) / whole_);
  if (t_.get(k_status).b()) { x_ = (x_ * ((t_.get(k_status).is(s_slp) || t_.get(k_status).is(s_frz)) ? 2.5 : 1.5)); }
  return (ball_.get(k_sure).b() ? V(255.0) : V(js::maxOf({1.0, std::floor(x_)}))); return V();
}

V Battle_captureOdds(const V& self, const Args& a) {
  const V& value_ = a[0];
  const double r_ = std::sqrt(std::sqrt(std::sqrt(std::sqrt((255.0 / value_.n()))))); const V known_ = self.get(k_opts).get(k_caught).oget(k_length).nn(V(0.0));
  const V practice_ = c_PRACTICE().find([&](const V& p2, const V&) -> bool { const V n_ = p2.at(0.0); return (known_.n() > n_.n()); }).oat(V(1.0)).nn(V(0.0));
  return V::rec().p(k_shake, V(std::floor((65536.0 / ((r_ * r_) * r_))))).p(k_critical, V(std::floor((((value_.n() * practice_.n()) * js::nnN(self.get(k_opts).get(k_criticalCapture), 1.0)) / 12.0)))); return V();
}

V Battle_captureChance(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& itemId_ = a[1]; const V& t_ = a[2];
  const V value_ = Battle_captureValue(self, {user_, itemId_, t_});
  if ((value_.n() >= 255.0)) { return V(1.0); }
  const V t1 = Battle_captureOdds(self, {value_}); const V shake_ = t1.get(k_shake); const V critical_ = t1.get(k_critical); const double p_ = (shake_.n() / 65536.0); const double c_ = js::minOf({1.0, (critical_.n() / 256.0)});
  return V(((c_ * p_) + (((((1.0 - c_) * p_) * p_) * p_) * p_))); return V();
}

V Battle_tryCapture(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& itemId_ = a[1]; const V& at_ = a[2];
  const V why_ = Battle_ballFails(self, {user_, at_});
  if (why_.b()) {
    Battle_msg(self, {why_});
    self.get(k_unused).push({itemId_});
    return V();
  }
  const V t_ = Battle_ballTarget(self, {user_, at_}); const V value_ = Battle_captureValue(self, {user_, itemId_, t_});
  double shakes_ = 4.0; bool critical_ = false;
  if ((value_.n() < 255.0)) {
    const V odds_ = Battle_captureOdds(self, {value_});
    critical_ = ((odds_.get(k_critical).n() > 0.0) && js::NN{f_randInt({self.get(k_rng), V(0.0), V(255.0)}).n(), odds_.get(k_critical).n()}.lt());
    const double rounds_ = (critical_ ? 1.0 : 4.0);
    shakes_ = 0.0;
    while (((shakes_ < rounds_) && js::NN{f_randInt({self.get(k_rng), V(0.0), V(65535.0)}).n(), odds_.get(k_shake).n()}.lt())) { shakes_++; }
    if (critical_) { shakes_ = (js::truthy(shakes_) ? 4.0 : 0.0); }
  }
  self.put(k_thrown, V::rec().p(k_itemId, itemId_).p(k_at, t_).p(k_shakes, V(shakes_)).p(k_critical, V(critical_)));
  Battle_msg(self, {js::cat({"You threw ", f_one({GameData_getItem(self.get(k_data), {itemId_}).get(k_name)}), "!"})});
  if (critical_) { Battle_msg(self, {s_It_s_a_critical_capture}); }
  if ((shakes_ == 4.0)) { Battle_getCaught(self, {t_, itemId_}); } else {
    Battle_msg(self, {c_BROKE_FREE().at(shakes_)});
    self.nnUpd(k_failedBall, [&] { return itemId_; });
  }
  self.put(k_thrown, V::null()); return V();
}

V Battle_getCaught(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& itemId_ = a[1];
  const V ball_ = GameData_getItem(self.get(k_data), {itemId_}).get(k_capture); const V side_ = self.get(k_sides).at(t_.get(k_side));
  Battle_msg(self, {js::cat({"Caught! ", t_.get(k_name).replaceFirst(s_Foe_2, s_), " joined you."})});
  Battle_awardExp(self, {t_});
  t_.put(k_taken, V(true));
  const bool over_ = !side_.get(k_party).some([&](const V& c_, const V&) -> bool { return c_.get(k_able).b(); });
  if (!over_) {
    Battle_primalCheck(self, {t_});
    Battle_freeCarried(self, {t_, V(true)});
    Battle_endGas(self, {t_, Battle_gasOf(self, {t_})});
    Battle_releaseHeld(self, {t_});
  }
  t_.put(k_carriedBy, V::null());
  t_.get(k_ref).put(k_item, t_.get(k_item));
  Battle_asItself(self, {t_});
  BattleCreature_resetOnSwitchOut(t_, {});
  side_.get(k_active).putAt(V(side_.get(k_active).indexOf(t_)), V::null());
  if (t_.get(k_boss).b()) { Battle_releaseBoss(self, {t_}); }
  t_.get(k_ref).put(k_ball, itemId_);
  if (ball_.get(k_heals).b()) { f_healCreature({self.get(k_data), t_.get(k_ref)}); }
  if (!ball_.get(k_friendship).isUndef()) { t_.get(k_ref).put(k_friendship, ball_.get(k_friendship)); }
  if (ball_.get(k_shiny).b()) { t_.get(k_ref).put(k_shiny, V(true)); }
  self.get(k_caught).push({t_.get(k_ref)});
  if ((over_ && self.get(k_opts).get(k_wild).b())) {
    Battle_finish(self, {});
    self.put(k_winner, V(0.0));
  } return V();
}

V Battle_releaseBoss(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (c_.get(k_originalMoves).b()) { c_.get(k_ref).put(k_moves, c_.get(k_originalMoves)); }
  c_.get(k_ref).put(k_item, V::null());
  c_.get(k_ref).put(k_evs, V::rec().p(k_hp, V(0.0)).p(k_atk, V(0.0)).p(k_def, V(0.0)).p(k_spa, V(0.0)).p(k_spd, V(0.0)).p(k_spe, V(0.0)));
  c_.get(k_ref).put(k_hp, V(js::minOf({c_.get(k_ref).get(k_hp).n(), f_calcStats({self.get(k_data), c_.get(k_ref)}).get(k_hp).n()}))); return V();
}

V Battle_tryRun(const V& self, const Args& a) {
  const V& c_ = a[0]; const V instead_ = a[1].isUndef() ? V(false) : a[1];
  if (!self.get(k_opts).get(k_wild).b()) {
    Battle_msg(self, {s_There_s_no_running_from_a_traine});
    return V();
  }
  if (Battle_get_isBossBattle(self).b()) {
    Battle_msg(self, {s_You_can_t_run_from_this_fight});
    return V();
  }
  const bool sure_ = (!instead_.b() && (!!c_.get(k_hooks).get(k_alwaysEscape).b() || !!Battle_heldOf(self, {c_}).oget(k_alwaysEscape).b()));
  if (((!instead_.b() && !sure_) && !Battle_canSwitchOut(self, {c_}).b())) {
    Battle_msg(self, {s_Can_t_escape});
    return V();
  }
  const V own_ = Battle_speed(self, {c_}); const V foes_ = self.get(k_sides).at(1.0).get(k_active).filter([&](const V& x_, const V&) -> bool { return (!!x_.b() && !x_.get(k_fainted).b()); }); const double fastest_ = js::maxOf(V::arr().a(V(0.0)).spread(foes_.mapV([&](const V& x_, const V&) -> V { return Battle_speed(self, {x_}); })));
  const double odds_ = (std::floor(((own_.n() * 128.0) / js::maxOf({1.0, fastest_}))) + (30.0 * self.get(k_runAttempts).n()));
  if (!instead_.b()) { self.inc(k_runAttempts, 1.0); }
  if (((((!js::truthy(foes_.len()) || sure_) || (own_.n() >= fastest_)) || (odds_ > 255.0)) || (f_randInt({self.get(k_rng), V(0.0), V(255.0)}).n() < odds_))) {
    Battle_msg(self, {s_Got_away_safely});
    self.put(k_fled, V(true));
    Battle_finish(self, {});
  } else { Battle_msg(self, {s_Couldn_t_get_away}); } return V();
}

V Battle_canRunInstead(const V& self, const Args& a) {
  const V& slot_ = a[0];
  return V(((((!!self.get(k_opts).get(k_wild).b() && !Battle_get_isBossBattle(self).b()) && !self.get(k_ended).b()) && !self.get(k_triedToRun).b()) && !!self.get(k_sides).at(0.0).get(k_active).at(slot_).oget(k_fainted).b())); return V();
}

V Battle_runInstead(const V& self, const Args& a) {
  const V& slot_ = a[0];
  const V c_ = self.get(k_sides).at(0.0).get(k_active).at(slot_);
  if ((!c_.b() || !Battle_canRunInstead(self, {slot_}).b())) { js::fail(s_Can_t_run_now); }
  self.put(k_triedToRun, V(true));
  Battle_tryRun(self, {c_, V(true)});
  if (self.get(k_ended).b()) { Battle_returnItems(self, {}); } return V();
}
}  // namespace gen
}  // namespace ashveil
