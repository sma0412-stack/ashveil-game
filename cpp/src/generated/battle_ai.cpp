// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_chooseActions(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& tier_ = a[2]; const V& only_ = a[3]; const V& begun_ = a[4];
  const V actions_ = V::arr({});
  const V s_ = b_.get(k_sides).at(side_); const V bags_ = s_.get(k_teams).mapV([&](const V& t_, const V&) -> V { return V::arr().spread(t_.get(k_items)); });
  const V reservedSwitch_ = V::set(); const V planned_ = V::arr({});
  s_.get(k_active).forEach([&](const V& c_, const V& slot_) -> void { if (((!c_.b() || c_.get(k_fainted).b()) || (!only_.isUndef() && !c_.get(k_team).eq(only_)))) { return; }
    const V bag_ = bags_.at(c_.get(k_team)); const V level_ = (c_.get(k_team).b() ? s_.get(k_teams).at(c_.get(k_team)).get(k_trainer).get(k_aiTier) : tier_);
    const V item_ = (js::truthy(bag_.len()) ? f_itemFor({b_, c_, slot_, bag_}) : V::null());
    if (item_.oget(k_kind).is(s_item)) { bag_.splice({V(bag_.indexOf(item_.get(k_itemId))), V(1.0)}); }
    if ((level_.n() >= 3.0)) { planned_.push({V::rec().p(k_slot, slot_).p(k_team, c_.get(k_team)).p(k_item, item_)}); } else { actions_.push({item_.nnV([&] { return f_chooseFor({b_, c_, slot_, level_, reservedSwitch_}); })}); } });
  for (js::Iter it1(V::set(planned_.mapV([&](const V& p_, const V&) -> V { return p_.get(k_team); }))); it1.next();) { const V team_ = it1.value();
    const V plan_ = (planned_.every([&](const V& p_, const V&) -> bool { return (!p_.get(k_team).eq(team_) || p_.get(k_item).b()); }) ? V::arr({}) : f_expertActions({b_, side_, ((s_.get(k_teams).len() > 1.0) ? team_ : V()), begun_}));
    for (js::Iter it2(planned_); it2.next();) { const V p_ = it2.value();
      if (p_.get(k_team).eq(team_)) { actions_.push({p_.get(k_item).nnV([&] { return plan_.find([&](const V& a_, const V&) -> bool { return a_.get(k_slot).eq(p_.get(k_slot)); }); }).nnV([&] { return f_chooseFor({b_, s_.get(k_active).at(p_.get(k_slot)), p_.get(k_slot), V(2.0), reservedSwitch_}); })}); }
    }
  }
  return actions_; return V();
}

V f_itemFor(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& slot_ = a[2]; const V& bag_ = a[3];
  if (c_.get(k_noChoice).b()) { return V::null(); }
  const V party_ = Battle_ownSide(b_, {c_}).get(k_party); const double me_ = party_.indexOf(c_); const V kinds_ = V::arr().spread(V::set(bag_));
  const V works_ = kinds_.filter([&](const V& id_, const V&) -> bool { return !Battle_itemFails(b_, {c_, id_, V(me_)}).b(); }).mapV([&](const V& id_, const V&) -> V { return GameData_getItem(b_.get(k_data), {id_}); });
  const auto use_ = [&](const Args& a) -> V { const V& it_ = a[0]; const V& partyIndex_ = a[1]; return V::rec().p(k_kind, s_item).p(k_slot, slot_).p(k_itemId, it_.get(k_id)).p(k_partyIndex, partyIndex_); };
  const auto given_ = [&](const Args& a) -> V { const V& it_ = a[0]; return it_.get(k_heal).oget(k_hp).nn(V(0.0)).add(V((c_.get(k_maxHp).n() * js::nnN(it_.get(k_heal).oget(k_percent), 0.0)))); }; const double lost_ = (c_.get(k_maxHp).n() - c_.get(k_hp).n());
  const bool helps_ = (!!c_.get(k_status).b() && ((!!js::optB(c_.get(k_hooks).get(k_statMultipliers), [&](const V& o1) { return o1.some([&](const V& m_, const V&) -> bool { return m_.get(k_statused).b(); }); }) || !!js::optB(c_.get(k_hooks).get(k_basePower), [&](const V& o4) { return o4.some([&](const V& m_, const V&) -> bool { return js::optB(m_.get(k_statuses), [&](const V& o5) { return o5.includes(c_.get(k_status)); }); }); })) || (!!c_.get(k_hooks).get(k_poisonHeal).b() && (c_.get(k_status).is(s_psn) || c_.get(k_status).is(s_tox)))));
  const bool ill_ = (((!!c_.get(k_status).b() && !helps_) && !(c_.get(k_status).is(s_slp) && (c_.get(k_sleepTurns).n() <= 2.0))) || (js::nnN(c_.get(k_volatiles).mGet(s_confusion), 0.0) > 1.0));
  const auto cures_ = [=](const Args& a) -> bool { const V& it_ = a[0]; return (!!it_.get(k_heal).b() && !!(it_.get(k_heal).get(k_cureStatus).b() || it_.get(k_heal).get(k_cureVolatiles).oget(k_length).b())); };
  const double both_ = ((ill_ && (c_.get(k_hp).n() <= ((c_.get(k_maxHp).n() * 2.0) / 3.0))) ? -1.0 : 2.0);
  const V potions_ = ((lost_ > 0.0) ? works_.filter([&](const V& it_, const V&) -> bool { return (given_({it_}).n() > 0.0); }) : V::arr({}));
  if ((js::truthy(potions_.len()) && ((c_.get(k_hp).n() <= (c_.get(k_maxHp).n() / 4.0)) || ((c_.get(k_hp).n() <= (c_.get(k_maxHp).n() / 2.0)) && f_chance({b_.get(k_rng), V(0.3)}).b())))) {
    const auto rank_ = [&](const Args& a) -> double { const V& it_ = a[0]; return (cures_({it_}) ? both_ : 1.0); };
    potions_.sort([&](const V& x_, const V& y_) -> double { return V(js::NN{rank_({x_}), rank_({y_})}.sub()).orV([&] { return V(js::NN{given_({x_}).n(), given_({y_}).n()}.sub()); }).n(); });
    return use_({potions_.find([&](const V& it_, const V&) -> bool { return (given_({it_}).n() >= (lost_ * 0.75)); }).nnV([&] { return potions_.at((potions_.len() - 1.0)); }), V(me_)});
  }
  const V remedies_ = (ill_ ? works_.filter([&](const V& x12, const V& i13) -> bool { return cures_({x12, i13}); }) : V::arr({}));
  if ((js::truthy(remedies_.len()) && ((c_.get(k_status).is(s_slp) || c_.get(k_status).is(s_frz)) || f_chance({b_.get(k_rng), V(0.4)}).b()))) {
    const auto rank_ = [&](const Args& a) -> double { const V& it_ = a[0]; return ((given_({it_}).n() > 0.0) ? both_ : (it_.get(k_heal).get(k_cureStatus).isArr() ? 0.0 : 1.0)); };
    remedies_.sort([&](const V& x_, const V& y_) -> double { return js::NN{rank_({x_}), rank_({y_})}.sub(); });
    return use_({remedies_.at(0.0), V(me_)});
  }
  const auto has_ = [&](const Args& a) -> bool { const V& category_ = a[0]; return c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return GameData_getMove(b_.get(k_data), {m_.get(k_id)}).get(k_category).eq(category_); }); };
  const V boosts_ = works_.filter([&](const V& it_, const V&) -> bool { return (it_.get(k_inBattle).b() && (!it_.get(k_inBattle).get(k_stats).b() || js::objKeys(it_.get(k_inBattle).get(k_stats)).some([&](const V& k_, const V&) -> bool { return (k_.is(s_atk) ? has_({s_physical}) : (k_.is(s_spa) ? has_({s_special}) : !k_.is(s_acc))); }))); });
  if ((js::truthy(boosts_.len()) && f_chance({b_.get(k_rng), V(0.3)}).b())) {
    const auto worth_ = [&](const Args& a) -> V { const V& it_ = a[0]; return js::objValues(it_.get(k_inBattle).get(k_stats).nnV([&] { return V::rec(); })).reduce([&](const V& n_, const V& v_, const V&) -> V { return n_.add(v_.nn(V(0.0))); }, V(0.0)); };
    boosts_.sort([&](const V& x_, const V& y_) -> double { return js::NN{worth_({y_}).n(), worth_({x_}).n()}.sub(); });
    return use_({boosts_.at(0.0), V(me_)});
  }
  const V fallen_ = party_.mapV([&](const V& p_, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { return ((party_.at(i_).get(k_team).eq(c_.get(k_team)) && party_.at(i_).get(k_fainted).b()) && !party_.at(i_).get(k_isActive).b()); });
  const V revives_ = kinds_.mapV([&](const V& id_, const V&) -> V { return GameData_getItem(b_.get(k_data), {id_}); }).filter([&](const V& it_, const V&) -> bool { return it_.get(k_heal).oget(k_revive).b(); });
  if (((js::truthy(fallen_.len()) && js::truthy(revives_.len())) && (!js::truthy(Battle_benchOf(b_, {c_}).len()) || f_chance({b_.get(k_rng), V(0.4)}).b()))) {
    revives_.sort([&](const V& x_, const V& y_) -> double { return (js::nnN(y_.get(k_heal).get(k_percent), 0.5) - js::nnN(x_.get(k_heal).get(k_percent), 0.5)); });
    return use_({revives_.at(0.0), fallen_.at((fallen_.len() - 1.0))});
  }
  return V::null(); return V();
}

V f_chooseFor(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& slot_ = a[2]; const V& tier_ = a[3]; const V& reserved_ = a[4];
  const V valid_ = Battle_validMoves(b_, {c_});
  const V foes_ = Battle_foeSide(b_, {c_}).get(k_active).filter([&](const V& x_, const V&) -> bool { return (!!x_.b() && !x_.get(k_fainted).b()); });
  if (((valid_.len() == 0.0) || (foes_.len() == 0.0))) { return V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, V(0.0)); }
  const auto ref_ = [=](const Args& a) -> V { const V& t_ = a[0]; return V::rec().p(k_side, t_.get(k_side)).p(k_slot, V(b_.get(k_sides).at(t_.get(k_side)).get(k_active).indexOf(t_))); };
  const bool mega_ = !!Battle_canMega(b_, {c_}).b();
  const V tera_ = Battle_canTera(b_, {c_}).andV([&] { return Battle_teraPlanned(b_, {c_}); });
  if ((tier_.n() <= 0.0)) {
    const V mi_ = valid_.at(std::floor(js::NN{b_.get(k_rng).get(k_next)({}).n(), valid_.len()}.mul()));
    const V target_ = ref_({foes_.at(std::floor(js::NN{b_.get(k_rng).get(k_next)({}).n(), foes_.len()}.mul()))});
    const V zs_ = (Battle_crystalOf(b_, {c_}).b() ? Battle_crystalOf(b_, {c_}).get(k_moves).nnV([&] { return c_.get(k_ref).get(k_moves); }).mapV([&](const V& __, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { return Battle_canZ(b_, {c_, i_}).b(); }) : V::arr({}));
    if ((js::truthy(zs_.len()) && (b_.get(k_rng).get(k_next)({}).n() < 0.3))) { return V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, zs_.at(std::floor(js::NN{b_.get(k_rng).get(k_next)({}).n(), zs_.len()}.mul()))).p(k_target, target_).p(k_mega, V(mega_)).p(k_z, V(true)).p(k_tera, tera_); }
    return V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, mi_).p(k_target, target_).p(k_mega, V(mega_)).p(k_tera, tera_);
  }
  V best_ = V::rec().p(k_score, V(-INFINITY)).p(k_moveIndex, valid_.at(0.0)).p(k_target, foes_.at(0.0));
  for (js::Iter it1(valid_); it1.next();) { const V mi_ = it1.value();
    const V mv_ = GameData_getMove(b_.get(k_data), {c_.get(k_ref).get(k_moves).at(mi_).get(k_id)});
    for (js::Iter it2(foes_); it2.next();) { const V t_ = it2.value();
      V score_ = f_expected({b_, c_, t_, mv_});
      if ((tier_.n() >= 2.0)) {
        if ((score_.n() >= t_.get(k_hp).n())) { score_ = V(((10000.0 + ((mv_.get(k_priority).n() > 0.0) ? 500.0 : 0.0)) + (score_.n() / 100.0))); } else if ((score_.n() > 0.0)) { score_ = V(((score_.n() / t_.get(k_hp).n()) * 100.0)); }
        if (mv_.get(k_category).is(s_status)) { score_ = f_statusMoveScore({b_, c_, mv_, t_}); }
        if ((c_.get(k_volatiles).has(s_torment) && c_.get(k_lastMoveId).eq(mv_.get(k_id)))) { score_ = V(-INFINITY); }
      }
      if ((score_.n() > best_.get(k_score).n())) { best_ = V::rec().p(k_score, score_).p(k_moveIndex, mi_).p(k_target, t_); }
    }
  }
  if ((((tier_.n() >= 2.0) && (best_.get(k_score).n() <= 0.0)) && Battle_canSwitchOut(b_, {c_}).b())) {
    const V bench_ = Battle_benchOf(b_, {c_}).filter([&](const V& i_, const V&) -> bool { return !reserved_.has(i_); });
    if (js::truthy(bench_.len())) {
      const V to_ = f_pickReplacement({b_, c_.get(k_side), bench_, tier_});
      reserved_.add1(to_);
      return V::rec().p(k_kind, s_switch).p(k_slot, slot_).p(k_partyIndex, to_);
    }
  }
  const V zm_ = ((tier_.n() >= 2.0) ? f_bestZ({b_, c_, foes_, best_}) : V::null());
  if (zm_.b()) { return V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, zm_.get(k_moveIndex)).p(k_target, ref_({zm_.get(k_target)})).p(k_mega, V(mega_)).p(k_z, V(true)).p(k_tera, tera_); }
  return V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, best_.get(k_moveIndex)).p(k_target, ref_({best_.get(k_target)})).p(k_mega, V(((tier_.n() >= 1.0) && mega_))).p(k_tera, tera_); return V();
}

V f_pickReplacement(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& bench_ = a[2]; const V& tier_ = a[3];
  const V party_ = b_.get(k_sides).at(side_).get(k_party); const V team_ = party_.at(bench_.at(0.0)).get(k_team);
  const V others_ = bench_.filter([&](const V& i_, const V&) -> bool { return party_.some([&](const V& p_, const V& k_) -> bool { return (((k_.n() > i_.n()) && p_.get(k_team).eq(team_)) && !p_.get(k_helper).b()); }); });
  const V options_ = (js::truthy(others_.len()) ? others_ : bench_);
  const V foes_ = b_.get(k_sides).at((side_.eqN(0.0) ? 1.0 : 0.0)).get(k_active).filter([&](const V& f_, const V&) -> bool { return ((!!f_.b() && !f_.get(k_fainted).b()) && !b_.get(k_arriving).includes(f_)); });
  if (((tier_.n() < 2.0) || !js::truthy(foes_.len()))) { return options_.at(0.0); }
  if ((tier_.n() >= 3.0)) { return f_standIn({b_, side_, options_}); }
  V best_ = options_.at(0.0); V top_ = V(-INFINITY);
  for (js::Iter it1(options_); it1.next();) { const V i_ = it1.value();
    const V score_ = foes_.reduce([&](const V& n_, const V& f_, const V&) -> V { return n_.add(f_matchUp({b_, party_.at(i_), f_})); }, V(0.0));
    if ((score_.n() > top_.n())) {
      top_ = score_;
      best_ = i_;
    }
  }
  return best_; return V();
}

V f_expected(const Args& a) {
  const V& b_ = a[0]; const V& user_ = a[1]; const V& target_ = a[2]; const V& move_ = a[3];
  const V mv_ = Battle_reflectedType(b_, {user_, target_, Battle_asUsedBy(b_, {user_, move_})});
  if (mv_.get(k_category).is(s_status)) { return V(0.0); }
  if ((mv_.get(k_firstTurnOnly).b() && (user_.get(k_moveActions).n() > 0.0))) { return V(0.0); }
  const V t1 = Battle_resolveMoveType(b_, {user_, mv_}); const V type_ = t1.get(k_type); const V powerMult_ = t1.get(k_powerMult); const V ignoreTypeChart_ = t1.get(k_ignoreTypeChart);
  const V hits_ = (mv_.get(k_multiHit).b() ? mv_.get(k_multiHit).get(k_hits).nnV([&] { return V((mv_.get(k_multiHit).get(k_min).nn(V(2.0)).add(mv_.get(k_multiHit).get(k_max).nn(V(5.0))).n() / 2.0)); }) : V(1.0));
  if (!Battle_wouldAffect(b_, {user_, target_, mv_, type_}).b()) { return V(0.0); }
  if (mv_.get(k_fixedDamage).b()) {
    if ((!ignoreTypeChart_.b() && Battle_effectiveness(b_, {type_, target_, user_, mv_}).eqN(0.0))) { return V(0.0); }
    const V d_ = Battle_fixedDamageFor(b_, {user_, target_, mv_});
    if ((d_.isNull() || (d_.n() <= 0.0))) { return V(0.0); }
    if (mv_.get(k_fixedDamage).get(k_kind).is(s_ohko)) {
      if (Battle_defHooks(b_, {user_, target_}).get(k_sturdy).b()) { return V(0.0); }
      return V(((d_.n() * js::maxOf({0.0, (V(30.0).add(user_.get(k_ref).get(k_level)).n() - target_.get(k_ref).get(k_level).n())})) / 100.0));
    }
    const V worth_ = ((mv_.get(k_fixedDamage).get(k_kind).is(s_userHp) && (d_.n() < target_.get(k_hp).n())) ? V((d_.n() / 2.0)) : d_);
    return V((worth_.n() * (js::nnN(mv_.get(k_accuracy), 100.0) / 100.0)));
  }
  const V own_ = Battle_powerOf(b_, {user_, target_, mv_});
  const V t2 = Battle_computeDamage(b_, {user_, target_, mv_, V::rec().p(k_moveType, type_).p(k_power, own_.get(k_power)).p(k_mods, V::arr().a(powerMult_).spread(own_.get(k_mods))).p(k_damageMods, own_.get(k_damageMods)).p(k_spread, V(false)).p(k_crit, V(false)).p(k_roll, V(7.0)).p(k_ignoreTypeChart, ignoreTypeChart_)}); const V damage_ = t2.get(k_damage); const V eff_ = t2.get(k_eff);
  if (eff_.eqN(0.0)) { return V(0.0); }
  const bool absorbed_ = !!Battle_soakFor(b_, {user_, target_, type_}).b();
  if (absorbed_) { return V(-1.0); }
  double v_ = ((damage_.n() * hits_.n()) * (js::nnN(mv_.get(k_accuracy), 100.0) / 100.0));
  if (((mv_.get(k_recharge).b() && !Battle_swift(b_, {user_, mv_}).b()) && ((damage_.n() * hits_.n()) < target_.get(k_hp).n()))) { v_ = v_ * 0.6; }
  if (mv_.get(k_needsTargetAttacking).b()) { v_ = v_ * 0.75; }
  if ((mv_.get(k_failsIfHit).b() && !Battle_hasVolatileWith(b_, {user_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_substitute).b()); })}).b())) { v_ = v_ * 0.5; }
  if (mv_.get(k_needsSprung).b()) { v_ = v_ * (target_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return b_.get(k_data).get(k_moves).mGet(m_.get(k_id)).oget(k_category).is(s_physical); }) ? 0.6 : 0.1); }
  const V instant_ = (!mv_.get(k_charge).b() ? V(true) : Battle_swift(b_, {user_, mv_})).orV([&] { return V(user_.get(k_locked).oget(k_moveId).eq(mv_.get(k_id))); }).orV([&] { return V((!!Battle_heldOf(b_, {user_}).oget(k_skipCharge).b() && !mv_.get(k_carriesTarget).b())); }).orV([&] { return V(!!js::optB(mv_.get(k_charge).get(k_skipInWeather), [&](const V& o6) { return o6.includes(Battle_weatherAt(b_, {user_, user_}).nn(s_)); })); });
  if (!instant_.b()) { v_ = v_ * 0.5; }
  if (Battle_invulnerableTo(b_, {user_, target_, mv_}).b()) { v_ = v_ * 0.3; }
  if (mv_.get(k_delayed).b()) { v_ = (b_.get(k_futureAttacks).some([&](const V& f_, const V&) -> bool { return (f_.get(k_side).eq(target_.get(k_side)) && f_.get(k_slot).eqN(b_.get(k_sides).at(target_.get(k_side)).get(k_active).indexOf(target_))); }) ? 0.0 : (v_ * 0.5)); }
  return V(v_); return V();
}

V f_statusMoveScore(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& mv_ = a[2]; const V& t_ = a[3];
  if ((c_AT_FOES().includes(mv_.get(k_target)) && !Battle_wouldAffect(b_, {c_, t_, mv_, Battle_resolveMoveType(b_, {c_, mv_}).get(k_type)}).b())) { return V(0.0); }
  const V on_ = (mv_.get(k_target).is(s_ally_3) ? Battle_allyOf(b_, {c_}) : (c_AT_OWN().includes(mv_.get(k_target)) ? c_ : t_));
  if (!on_.b()) { return V(0.0); }
  const V foeSide_ = Battle_foeSide(b_, {c_});
  const double foesLeft_ = foeSide_.get(k_party).filter([&](const V& x_, const V&) -> bool { return x_.get(k_able).b(); }).len();
  V score_ = V(0.0);
  for (js::Iter it1(mv_.get(k_onHitEffects)); it1.next();) { const V e_ = it1.value();
    { static const js::Cases cases2{"setPseudo", "setSideCondition", "setWeather", "setTerrain", "setHazard", "stat", "volatile", "rest", "clearConditions", "cutHp", "clearAllBoosts", "forceSwitch", "selfSwitch", "status", "heal"};
      const V on3 = e_.get(k_type);
      switch (cases2.of(on3)) {
        case 0: {
          if (!b_.get(k_pseudo).has(e_.get(k_pseudo))) { score_ = score_.add(V(((b_.get(k_turn).n() <= 1.0) ? 120.0 : 40.0))); }
          break;
        }
        case 1: {
          {
            const V def_ = b_.get(k_data).get(k_sideConditions).mGet(e_.get(k_condition));
            const bool weatherOk_ = (!def_.oget(k_requiresWeather).b() || def_.get(k_requiresWeather).includes(b_.get(k_activeWeather).oget(k_id).nn(s_)));
            if ((!Battle_ownSide(b_, {c_}).get(k_conditions).has(e_.get(k_condition)) && weatherOk_)) { score_ = score_.add(V(((b_.get(k_turn).n() <= 1.0) ? 110.0 : 30.0))); }
            break;
          }
        }
        case 2: {
          if (!b_.get(k_weather).oget(k_id).eq(e_.get(k_weather))) { score_ = score_.add(V(60.0)); }
          break;
        }
        case 3: {
          if (!b_.get(k_terrain).oget(k_id).eq(e_.get(k_terrain))) { score_ = score_.add(V(60.0)); }
          break;
        }
        case 4: {
          {
            const V max_ = b_.get(k_data).get(k_hazards).mGet(e_.get(k_hazard)).oget(k_maxLayers).nn(V(1.0));
            if ((js::nnN(foeSide_.get(k_hazards).mGet(e_.get(k_hazard)), 0.0) < max_.n())) { score_ = score_.add(V(((foesLeft_ > 1.0) ? 50.0 : 5.0))); }
            break;
          }
        }
        case 5: {
          {
            const V h_ = (e_.get(k_target).is(s_self) ? c_ : on_);
            if (h_.get(k_side).eq(c_.get(k_side))) {
              const V ups_ = js::objEntries(e_.get(k_stats)).filter([&](const V& p5, const V&) -> bool { const V v_ = p5.at(1.0); return (js::nnN(v_, 0.0) > 0.0); });
              if (ups_.some([&](const V& p6, const V&) -> bool { const V k_ = p6.at(0.0); return (h_.get(k_boosts).at(k_).n() < 6.0); })) { score_ = score_.add(V((ups_.every([&](const V& p7, const V&) -> bool { const V k_ = p7.at(0.0); return (h_.get(k_boosts).at(k_).n() >= 2.0); }) ? 10.0 : 45.0))); }
            } else {
              const V downs_ = js::objEntries(e_.get(k_stats)).filter([&](const V& p9, const V&) -> bool { const V v_ = p9.at(1.0); return (js::nnN(v_, 0.0) < 0.0); });
              if (downs_.every([&](const V& p10, const V&) -> bool { const V k_ = p10.at(0.0); return (t_.get(k_boosts).at(k_).n() >= 0.0); })) { score_ = score_.add(V(10.0)); }
            }
            break;
          }
        }
        case 6: {
          score_ = score_.add(f_volatileScore({b_, c_, on_, e_.get(k_volatile)}));
          break;
        }
        case 7: {
          if ((((c_.get(k_hp).n() < (c_.get(k_maxHp).n() * 0.4)) && !c_.get(k_status).is(s_slp)) && !Battle_statusImmune(b_, {c_, s_slp, c_}).b())) { score_ = score_.add(V(65.0)); }
          break;
        }
        case 8: {
          if (e_.get(k_conditions).some([&](const V& id_, const V&) -> bool { return Battle_foeSide(b_, {c_}).get(k_conditions).has(id_); })) { score_ = score_.add(V(45.0)); }
          break;
        }
        case 9: {
          if (((t_.get(k_hp).n() / t_.get(k_maxHp).n()) > ((c_.get(k_hp).n() / c_.get(k_maxHp).n()) + 0.25))) { score_ = score_.add(V(50.0)); }
          break;
        }
        case 10: {
          {
            const auto up_ = [=](const Args& a) -> V { const V& x_ = a[0]; return js::objValues(x_.get(k_boosts)).reduce([&](const V& n_, const V& v_, const V&) -> V { return n_.add(V(js::maxOf({0.0, v_.n()}))); }, V(0.0)); };
            const auto down_ = [&](const Args& a) -> V { const V& x_ = a[0]; return js::objValues(x_.get(k_boosts)).reduce([&](const V& n_, const V& v_, const V&) -> V { return n_.add(V(js::maxOf({0.0, -v_.n()}))); }, V(0.0)); };
            score_ = score_.add(V((15.0 * foeSide_.get(k_active).reduce([&](const V& n_, const V& x_, const V&) -> V { return n_.add(((x_.b() && !x_.get(k_fainted).b()) ? up_({x_}) : V(0.0))); }, V(0.0)).add(down_({c_})).n())));
            break;
          }
        }
        case 11: {
          {
            const V boosted_ = js::objValues(t_.get(k_boosts)).reduce([&](const V& n_, const V& v_, const V&) -> V { return n_.add(V(js::maxOf({0.0, v_.n()}))); }, V(0.0));
            score_ = score_.add(V((((boosted_.n() >= 2.0) && (foesLeft_ > 1.0)) ? 40.0 : 5.0)));
            break;
          }
        }
        case 12: {
          {
            if (!js::truthy(Battle_benchOf(b_, {c_}).len())) { break; }
            const V up_ = js::objValues(c_.get(k_boosts)).reduce([&](const V& n_, const V& v_, const V&) -> V { return n_.add(V(js::maxOf({0.0, v_.n()}))); }, V(0.0));
            score_ = score_.add(V((e_.get(k_passBoosts).b() ? (15.0 * up_.n()) : 5.0)));
            break;
          }
        }
        case 13: {
          if ((!t_.get(k_status).b() && !Battle_statusImmune(b_, {t_, e_.get(k_status), c_}).b())) { score_ = score_.add(V(55.0)); }
          break;
        }
        case 14: {
          {
            const V h_ = (e_.get(k_target).is(s_target) ? on_ : c_);
            if (h_.get(k_side).eq(c_.get(k_side))) { score_ = score_.add(V(((h_.get(k_hp).n() < (h_.get(k_maxHp).n() / 2.0)) ? 70.0 : ((h_.get(k_hp).n() < h_.get(k_maxHp).n()) ? 15.0 : 0.0)))); }
            break;
          }
        }
      } }
  }
  return score_; return V();
}

V f_bestZ(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& foes_ = a[2]; const V& best_ = a[3];
  const V crystal_ = Battle_crystalOf(b_, {c_});
  if (!crystal_.b()) { return V::null(); }
  const V options_ = crystal_.get(k_moves).nnV([&] { return c_.get(k_ref).get(k_moves); }).mapV([&](const V& __, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { return Battle_canZ(b_, {c_, i_}).b(); });
  const V attacks_ = options_.filter([&](const V& i_, const V&) -> bool { return !Battle_zForm(b_, {c_, i_}).get(k_category).is(s_status); });
  V pick_ = V::null();
  for (js::Iter it1(foes_); it1.next();) { const V t_ = it1.value();
    const double other_ = js::maxOf(V::arr().a(V(0.0)).spread(Battle_validMoves(b_, {c_}).mapV([&](const V& i_, const V&) -> V { return f_expected({b_, c_, t_, GameData_getMove(b_.get(k_data), {c_.get(k_ref).get(k_moves).at(i_).get(k_id)})}); })));
    if ((other_ >= t_.get(k_hp).n())) { continue; }
    for (js::Iter it2(attacks_); it2.next();) { const V i_ = it2.value();
      const V n_ = f_expected({b_, c_, t_, Battle_zForm(b_, {c_, i_})}); const double worth_ = ((n_.n() >= t_.get(k_hp).n()) ? 2.0 : (n_.n() / t_.get(k_hp).n()));
      if ((((worth_ == 2.0) || ((worth_ >= 0.5) && (n_.n() >= (other_ * 1.5)))) && (!pick_.b() || (worth_ > pick_.get(k_worth).n())))) { pick_ = V::rec().p(k_moveIndex, i_).p(k_target, t_).p(k_worth, V(worth_)); }
    }
  }
  if ((pick_.b() || js::truthy(attacks_.len()))) { return pick_; }
  const V own_ = options_.find([&](const V& i_, const V&) -> bool { return !Battle_zForm(b_, {c_, i_}).get(k_id).eq(c_.get(k_ref).get(k_moves).at(i_).oget(k_id)); });
  if (!own_.isUndef()) { return (((c_.get(k_hp).n() > (c_.get(k_maxHp).n() * 0.6)) && (best_.get(k_score).n() < 10000.0)) ? V::rec().p(k_moveIndex, own_).p(k_target, best_.get(k_target)) : V::null()); }
  return (options_.includes(best_.get(k_moveIndex)) ? V::rec().p(k_moveIndex, best_.get(k_moveIndex)).p(k_target, best_.get(k_target)) : V::null()); return V();
}

V f_matchUp(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& f_ = a[2];
  double hit_ = 0.0; double worst_ = 0.0;
  c_.get(k_ref).get(k_moves).forEach([&](const V& m_, const V&) -> void { if ((m_.get(k_pp).n() > 0.0)) { hit_ = js::maxOf({hit_, js::minOf({1.0, js::NN{f_expected({b_, c_, f_, GameData_getMove(b_.get(k_data), {m_.get(k_id)})}).n(), f_.get(k_hp).n()}.div()})}); } });
  for (js::Iter it1(f_.get(k_types)); it1.next();) { const V t_ = it1.value();
    worst_ = js::maxOf({worst_, Battle_effectiveness(b_, {t_, c_, f_}).n()});
  }
  const double first_ = (((hit_ >= 1.0) && js::NN{Battle_speed(b_, {c_}).n(), Battle_speed(b_, {f_}).n()}.gt()) ? 0.25 : 0.0);
  return V(((hit_ + first_) - ((worst_ / 4.0) * js::minOf({2.0, (c_.get(k_maxHp).n() / c_.get(k_hp).n())})))); return V();
}

const V& c_AT_FOES() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_normal, s_any, s_foe_3, s_randomFoe, s_allAdjacentFoes, s_allAdjacent}); }(); return v; }

const V& c_AT_OWN() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_self, s_ally_3, s_selfOrAlly, s_allies}); }(); return v; }

V f_volatileScore(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& h_ = a[2]; const V& v_ = a[3];
  if (h_.get(k_volatiles).has(v_)) { return V(0.0); }
  const V d_ = b_.get(k_data).get(k_volatiles).mGet(v_);
  if (!d_.b()) { return V(35.0); }
  if (js::optB(d_.get(k_immuneTypes), [&](const V& o1) { return o1.some([&](const V& x_, const V&) -> bool { return h_.get(k_types).includes(x_); }); })) { return V(0.0); }
  if ((d_.get(k_needsNoStatus).b() && h_.get(k_status).b())) { return V(0.0); }
  if (((d_.get(k_shieldAs).b() && !h_.eq(c_)) && Battle_statusShield(b_, {h_, d_.get(k_shieldAs), c_}).b())) { return V(0.0); }
  if (((d_.get(k_disablesLastMove).b() || d_.get(k_locksLastMove).b()) && !h_.get(k_lastMoveId).b())) { return V(0.0); }
  if ((d_.get(k_protect).b() || d_.get(k_endure).b())) { return (h_.get(k_protectStreak).eqN(0.0) ? V(8.0) : V(0.0)); }
  if (d_.get(k_substitute).b()) { return ((h_.get(k_hp).n() > (h_.get(k_maxHp).n() / 2.0)) ? V(30.0) : V(0.0)); }
  if (d_.get(k_residual).oget(k_healPercent).b()) { return ((h_.get(k_hp).n() < (h_.get(k_maxHp).n() * 0.75)) ? V(25.0) : V(5.0)); }
  if ((d_.get(k_trapsHolder).b() && !h_.eq(c_))) { return V(10.0); }
  if (d_.get(k_critStage).b()) { return V(20.0); }
  return V(35.0); return V();
}
}  // namespace gen
}  // namespace ashveil
