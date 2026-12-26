// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_stageMult(const V& self, const Args& a) {
  const V& stage_ = a[0];
  return ((stage_.n() >= 0.0) ? V((V(2.0).add(stage_).n() / 2.0)) : V((2.0 / (2.0 - stage_.n())))); return V();
}

V Battle_accStageMult(const V& self, const Args& a) {
  const V& stage_ = a[0];
  return ((stage_.n() >= 0.0) ? V((V(3.0).add(stage_).n() / 3.0)) : V((3.0 / (3.0 - stage_.n())))); return V();
}

V Battle_stat(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& key_ = a[1]; const V ignoreBoost_ = a[2].isUndef() ? s_none : a[2]; const V& more_ = a[3];
  return Battle_modifiedStat(self, {c_, key_, Battle_stagedStat(self, {c_, key_, Battle_keptStage(self, {c_.get(k_boosts).at(key_), ignoreBoost_})}), more_}); return V();
}

V Battle_keptStage(const V& self, const Args& a) {
  const V& stage_ = a[0]; const V& ignore_ = a[1];
  return (((ignore_.is(s_all) || (ignore_.is(s_positive) && (stage_.n() > 0.0))) || (ignore_.is(s_negative) && (stage_.n() < 0.0))) ? V(0.0) : stage_); return V();
}

V Battle_modifiedStat(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& key_ = a[1]; V value_ = a[2]; const V more_ = a[3].isUndef() ? V::arr({}) : a[3];
  const V wid_ = self.get(k_statAttacker).andV([&] { return Battle_actsIn(self, {self.get(k_statAttacker), s_weather}); }).nnV([&] { return Battle_get_activeWeather(self).oget(k_id); }); const V w_ = (wid_.b() ? self.get(k_data).get(k_weather).mGet(wid_) : V());
  for (js::Iter it1(w_.oget(k_statModifiers).nnV([&] { return V::arr({}); })); it1.next();) { const V sm_ = it1.value();
    if (sm_.get(k_types).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); })) { value_ = f_modify({value_, sm_.get(k_stats).at(key_).nn(V(1.0))}); }
  }
  V chain_ = c_ONE();
  const auto by_ = [=, &chain_](const Args& a) -> V { const V& m_ = a[0]; if ((!m_.isUndef() && !m_.eqN(1.0))) { chain_ = f_link({chain_, m_}); } return V(); };
  more_.forEach([&](const V& x2, const V& i3) -> void { by_({x2, i3}); });
  const auto hooksOf_ = [&](const Args& a) -> V { const V& x_ = a[0]; return (self.get(k_statAttacker).b() ? Battle_defHooks(self, {self.get(k_statAttacker), x_}) : x_.get(k_hooks)); };
  for (js::Iter it4(hooksOf_({c_}).get(k_statMultipliers).nnV([&] { return V::arr({}); })); it4.next();) { const V sm_ = it4.value();
    if ((!sm_.get(k_stats).at(key_).isUndef() && Battle_condOk(self, {c_, sm_}).b())) {
      if (sm_.get(k_alone).b()) { value_ = f_modify({value_, sm_.get(k_stats).at(key_)}); } else { by_({sm_.get(k_stats).at(key_)}); }
    }
  }
  for (js::Iter it5(self.get(k_sides).at(c_.get(k_side)).get(k_active)); it5.next();) { const V g_ = it5.value();
    if ((g_.b() && !g_.get(k_fainted).b())) {
      for (js::Iter it6(hooksOf_({g_}).get(k_allyStatMultipliers).nnV([&] { return V::arr({}); })); it6.next();) { const V sm_ = it6.value();
        if ((Battle_condOk(self, {g_, sm_}).b() && (!sm_.get(k_species).b() || BattleCreature_isOf(g_, {sm_.get(k_species)}).b()))) { by_({sm_.get(k_stats).at(key_)}); }
      }
    }
  }
  const V bh_ = c_.get(k_hooks).get(k_boostHighestStat);
  if (((bh_.b() && (c_.get(k_boosterActive).b() || Battle_condOk(self, {c_, bh_}).b())) && c_.get(k_bestStat).nnV([&] { return Battle_bestStatNow(self, {c_}); }).eq(key_))) { by_({(key_.is(s_spe) ? bh_.get(k_speMultiplier) : bh_.get(k_multiplier))}); }
  const V held_ = Battle_heldOf(self, {c_});
  if ((!held_.oget(k_onlyIfCanEvolve).b() || (c_.get(k_species).get(k_evolutions).len() > 0.0))) { by_({held_.oget(k_statMultipliers).oat(key_)}); }
  const bool spare_ = (!c_.get(k_hooks).get(k_ruin).eq(key_) && Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_ruinSparesAllies).b(); }));
  if ((!c_.get(k_hooks).get(k_ruin).eq(key_) && Battle_present(self, {}).some([&](const V& o_, const V&) -> bool { return ((!o_.eq(c_) && o_.get(k_hooks).get(k_ruin).eq(key_)) && !(spare_ && o_.get(k_side).eq(c_.get(k_side)))); }))) { by_({V(0.75)}); }
  for (js::Iter it7(Battle_fieldMods(self, {}).get(k_statModifiers)); it7.next();) { const V sm_ = it7.value();
    if (sm_.get(k_types).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); })) { by_({sm_.get(k_stats).at(key_)}); }
  }
  for (js::Iter it8(Battle_fieldParts(self, {})); it8.next();) { const V p_ = it8.value();
    for (js::Iter it9(p_.get(k_mods).get(k_statMods).nnV([&] { return V::arr({}); })); it9.next();) { const V sm_ = it9.value();
      if ((self.get(k_statAttacker).b() && js::optB(sm_.get(k_ignoredByAttackerAbilities), [&](const V& o10) { return o10.includes(self.get(k_statAttacker).get(k_ability)); }))) { continue; }
      if (Battle_creatureOk(self, {c_, sm_}).b()) { by_({sm_.get(k_stats).at(key_)}); }
    }
  }
  return f_applyChain({value_, chain_}); return V();
}

V Battle_speed(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V v_ = Battle_stat(self, {c_, s_spe, s_none, V::arr().spread(Battle_ownSide(self, {c_}).get(k_conditions).keys()).mapV([&](const V& id_, const V&) -> V { return self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_speedMultiplier).nn(V(1.0)); })});
  return V(js::minOf({10000.0, (((c_.get(k_status).is(s_par) && !c_.get(k_hooks).get(k_ignoreParalysisDrop).b()) && !c_.get(k_hooks).get(k_unhinderedByStatus).b()) ? std::floor((v_.n() / 2.0)) : v_.n())})); return V();
}

V Battle_turnSpeed(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V v_ = Battle_speed(self, {c_});
  return V(double(js::i32((Battle_get_trickRoom(self).b() ? (10000.0 - v_.n()) : v_.n())) & js::i32(8191.0))); return V();
}

V Battle_bySpeed(const V& self, const Args& a) {
  return Battle_allActive(self, {}).mapV([&](const V& c_, const V&) -> V { return V::rec().p(k_c, c_).p(k_v, Battle_turnSpeed(self, {c_})); }).sort([&](const V& a_, const V& b_) -> double { return (b_.get(k_v).n() - a_.get(k_v).n()); }).mapV([&](const V& x_, const V&) -> V { return x_.get(k_c); }); return V();
}

V Battle_forcedGrounded(const V& self, const Args& a) {
  const V& c_ = a[0]; const V byItem_ = a[1].isUndef() ? V(true) : a[1];
  if (!c_.get(k_hooks).get(k_floatsThroughGravity).b()) {
    for (js::Iter it1(Battle_activePseudo(self, {})); it1.next();) { const V id_ = it1.value();
      if (self.get(k_data).get(k_pseudo).mGet(id_).oget(k_groundsAll).b()) { return V(true); }
    }
  }
  if ((byItem_.b() && Battle_heldOf(self, {c_}).oget(k_grounds).b())) { return V(true); }
  return Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_grounds).b()); })}); return V();
}

V Battle_isGrounded(const V& self, const Args& a) {
  const V& c_ = a[0]; const V asItIs_ = a[1].isUndef() ? V(false) : a[1];
  if (Battle_forcedGrounded(self, {c_}).b()) { return V(true); }
  if (Battle_heldOf(self, {c_}).oget(k_airborneUntilHit).b()) { return V(false); }
  if ((asItIs_.b() ? c_.get(k_hooks) : Battle_defHooks(self, {self.get(k_currentMoveUser).nn(V()), c_})).get(k_onImmunity).oget(k_airborne).b()) { return V(false); }
  if (Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_airborne).b()); })}).b()) { return V(false); }
  return V(!c_.get(k_types).some([&](const V& t_, const V&) -> bool { return self.get(k_data).get(k_typechart).get(k_airborneTypes).includes(t_); })); return V();
}

V Battle_effectiveness(const V& self, const Args& a) {
  const V& moveType_ = a[0]; const V& target_ = a[1]; const V& user_ = a[2]; const V& move_ = a[3];
  const V m_ = Battle_typeEffectiveness(self, {moveType_, target_, user_, move_});
  return (Battle_shellHolds(self, {m_, target_, user_, move_}).b() ? V(0.5) : m_); return V();
}

V Battle_shellHolds(const V& self, const Args& a) {
  const V& m_ = a[0]; const V& target_ = a[1]; const V& user_ = a[2]; const V& move_ = a[3];
  return V(((((((m_.n() >= 1.0) && !!move_.b()) && !move_.get(k_category).is(s_status)) && !move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id))) && ((target_.get(k_hp).n() >= target_.get(k_maxHp).n()) || self.get(k_shelled).has(target_))) && !!Battle_defHooks(self, {user_, target_}).get(k_resistAllAtFullHp).b())); return V();
}

V Battle_typeEffectiveness(const V& self, const Args& a) {
  const V& moveType_ = a[0]; const V& target_ = a[1]; const V& user_ = a[2]; const V& move_ = a[3];
  if (moveType_.is(s_Stellar)) { return (target_.get(k_terastallized).b() ? V(2.0) : V(1.0)); }
  const V dark_ = self.get(k_data).get(k_typechart).get(k_shadow);
  if ((dark_.b() && moveType_.eq(dark_.get(k_type)))) {
    const V ts_ = target_.get(k_types); const double holds_ = ts_.filter([&](const V& t_, const V&) -> bool { return dark_.get(k_resistedBy).includes(t_); }).len();
    return ((ts_.includes(dark_.get(k_type)) || ((holds_ > 0.0) && (holds_ == ts_.len()))) ? dark_.get(k_resisted) : (js::truthy(holds_) ? V(1.0) : dark_.get(k_times)));
  }
  if (((((Battle_heldOf(self, {target_}).oget(k_airborneUntilHit).b() || Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_airborne).b()); })}).b()) && !Battle_isGrounded(self, {target_}).b()) && !move_.oget(k_hitsAirborne).b()) && self.get(k_data).get(k_typechart).get(k_airborneTypes).some([&](const V& a_, const V&) -> bool { return Battle_typeCell(self, {moveType_, a_}).eqN(0.0); }))) { return V(0.0); }
  if (((move_.oget(k_hitsAirborne).b() && !Battle_isGrounded(self, {target_}).b()) && target_.get(k_types).some([&](const V& t_, const V&) -> bool { return (self.get(k_data).get(k_typechart).get(k_airborneTypes).includes(t_) && Battle_typeCell(self, {moveType_, t_}).eqN(0.0)); }))) { return V(1.0); }
  if (((Battle_heldOf(self, {target_}).oget(k_grounds).b() && !Battle_forcedGrounded(self, {target_, V(false)}).b()) && target_.get(k_types).some([&](const V& t_, const V&) -> bool { return (self.get(k_data).get(k_typechart).get(k_airborneTypes).includes(t_) && Battle_typeCell(self, {moveType_, t_}).eqN(0.0)); }))) { return V(1.0); }
  V m_ = V(1.0);
  const V th_ = Battle_defHooks(self, {user_, target_}); const bool swaps_ = !!th_.get(k_swapsMatchups).b();
  for (js::Iter it1(target_.get(k_types)); it1.next();) { const V t_ = it1.value();
    V e_ = ((t_.eq(moveType_) && target_.get(k_reflected).includes(t_)) ? V(0.5) : move_.oget(k_effectivenessOverride).oat(t_).nnV([&] { return ((move_.b() && !move_.get(k_category).is(s_status)) ? user_.oget(k_hooks).oget(k_effectivenessOverride).oat(t_) : V()); }).nnV([&] { return Battle_typeCell(self, {moveType_, t_, V(swaps_)}); }));
    if ((swaps_ && (e_.n() > 0.0))) { e_ = V((1.0 / e_.n())); }
    if (e_.eqN(0.0)) {
      for (js::Iter it2(Battle_activePseudo(self, {})); it2.next();) { const V id_ = it2.value();
        if (js::optB(self.get(k_data).get(k_pseudo).mGet(id_).oget(k_negateImmunities).oat(moveType_), [&](const V& o3) { return o3.includes(t_); })) { e_ = V(1.0); }
      }
      if (Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!js::optB(d_.get(k_negateImmunities).oat(moveType_), [&](const V& o4) { return o4.includes(t_); })); })}).b()) { e_ = V(1.0); }
      if (js::optB(user_.oget(k_hooks).oget(k_onModifyEffectiveness).oget(k_negateImmunities).oat(moveType_), [&](const V& o7) { return o7.includes(t_); })) { e_ = V(1.0); }
      if ((self.get(k_data).get(k_typechart).get(k_airborneTypes).includes(t_) && ((move_.oget(k_hitsAirborne).b() || Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_grounds).b()); })}).b()) || Battle_heldOf(self, {target_}).oget(k_grounds).b()))) { e_ = V(1.0); }
      if ((e_.eqN(0.0) && Battle_heldOf(self, {target_}).oget(k_noTypeImmunities).b())) { e_ = V(1.0); }
    }
    if (((((e_.n() > 1.0) && move_.b()) && !move_.get(k_category).is(s_status)) && js::optB(Battle_get_rawWeatherDef(self).oget(k_neutralizesWeaknessOf), [&](const V& o8) { return o8.includes(t_); }))) { e_ = V(1.0); }
    if (((((e_.n() > 1.0) && move_.b()) && !move_.get(k_category).is(s_status)) && js::optB(th_.get(k_neutralizesWeaknessOf), [&](const V& o9) { return o9.includes(t_); }))) { e_ = V(1.0); }
    m_ = V(m_.n() * e_.n());
  }
  if ((th_.get(k_resistsAs).b() && (!target_.get(k_terastallized).b() || target_.get(k_terastallized).is(s_Stellar)))) {
    for (js::Iter it10(th_.get(k_resistsAs)); it10.next();) { const V t_ = it10.value();
      if (!target_.get(k_types).includes(t_)) { m_ = V(m_.n() * js::minOf({1.0, Battle_typeCell(self, {moveType_, t_}).n()})); }
    }
  }
  if (!m_.eqN(0.0)) { m_ = th_.get(k_effectivenessTaken).oat(moveType_).nnV([&] { return m_; }); }
  if ((move_.oget(k_extraType).b() && !m_.eqN(0.0))) { for (js::Iter it11(target_.get(k_types)); it11.next();) { const V t_ = it11.value();
      const V x_ = Battle_typeCell(self, {move_.get(k_extraType), t_});
      m_ = V(m_.n() * (((move_.get(k_extraTypeNoResist).b() && (x_.n() > 0.0)) && (x_.n() < 1.0)) ? 1.0 : x_.n()));
    } }
  if (!m_.eqN(0.0)) { for (js::Iter it12(target_.get(k_volatiles)); it12.next();) { const V v_ = it12.at(0);
      m_ = V(m_.n() * js::nnN(self.get(k_data).get(k_volatiles).mGet(v_).oget(k_typeWeakness).oat(moveType_), 1.0));
    } }
  if ((move_.b() && !m_.eqN(0.0))) {
    for (js::Iter it13((user_.b() ? Battle_partsFor(self, {user_}) : Battle_fieldParts(self, {}))); it13.next();) { const V p_ = it13.value();
      for (js::Iter it14(p_.get(k_mods).get(k_subTypes).nnV([&] { return V::arr({}); })); it14.next();) { const V st_ = it14.value();
        if (!Battle_fieldFilterOk(self, {st_, user_, target_, move_, moveType_}).b()) { continue; }
        const V sub_ = (st_.get(k_type).is(s_random) ? self.get(k_rolledSubType) : Battle_cycleResolve(self, {st_.get(k_type)}));
        if (sub_.b()) { for (js::Iter it15(target_.get(k_types)); it15.next();) { const V t_ = it15.value();
            m_ = V(m_.n() * Battle_typeCell(self, {sub_, t_}).n());
          } }
      }
    }
  }
  return m_; return V();
}

V Battle_actsIn(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& what_ = a[1];
  const V own_ = user_.get(k_hooks).get(k_actsIn).oat(what_);
  if (own_.b()) { return own_; }
  for (js::Iter it1(Battle_ownSide(self, {user_}).get(k_active)); it1.next();) { const V g_ = it1.value();
    if (((((g_.b() && !g_.eq(user_)) && !g_.get(k_fainted).b()) && g_.get(k_hooks).get(k_actsIn).oget(k_side).b()) && g_.get(k_hooks).get(k_actsIn).at(what_).b())) { return g_.get(k_hooks).get(k_actsIn).at(what_); }
  }
  return V(); return V();
}

V Battle_weatherAt(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& user_ = a[1];
  return Battle_actsIn(self, {user_, s_weather}).nnV([&] { return Battle_weatherFor(self, {c_}); }); return V();
}

V Battle_terrainAt(const V& self, const Args& a) {
  const V& ids_ = a[0]; const V& user_ = a[1];
  const V as_ = Battle_actsIn(self, {user_, s_terrain});
  return Battle_terrainUp(self, {ids_}).orV([&] { return V((!!as_.b() && ids_.includes(as_))); }); return V();
}

V Battle_weatherFor(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V id_ = Battle_get_activeWeather(self).oget(k_id);
  return ((id_.b() && !js::optB(Battle_heldOf(self, {c_}).oget(k_ignoresWeather), [&](const V& o1) { return o1.includes(id_); })) ? id_ : V()); return V();
}

V Battle_condOk(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& k_ = a[1];
  if ((!k_.get(k_illusionActive).isUndef() && !k_.get(k_illusionActive).eqB(!!c_.get(k_illusionOf).b()))) { return V(false); }
  if ((!k_.get(k_terastallized).isUndef() && !k_.get(k_terastallized).eqB(!!c_.get(k_terastallized).b()))) { return V(false); }
  if ((k_.get(k_weather).b() && !k_.get(k_weather).includes((k_.get(k_evenSheltered).b() ? Battle_get_activeWeather(self).oget(k_id) : Battle_weatherFor(self, {c_})).nn(s_)))) { return V(false); }
  if ((!k_.get(k_grounded).isUndef() && !Battle_isGrounded(self, {c_}).eq(k_.get(k_grounded)))) { return V(false); }
  if ((!k_.get(k_inForm).isUndef() && !BattleCreature_resolveForm(c_, {k_.get(k_inForm)}).eq(c_.get(k_formId)))) { return V(false); }
  if ((!k_.get(k_statused).isUndef() && !k_.get(k_statused).eqB(!!c_.get(k_status).b()))) { return V(false); }
  if ((!k_.get(k_hpAtMost).isUndef() && (c_.get(k_hp).n() > (c_.get(k_maxHp).n() * k_.get(k_hpAtMost).n())))) { return V(false); }
  if ((!k_.get(k_fullHp).isUndef() && !k_.get(k_fullHp).eqB((c_.get(k_hp).n() >= c_.get(k_maxHp).n())))) { return V(false); }
  if ((!k_.get(k_itemLost).isUndef() && !k_.get(k_itemLost).eqB((!!c_.get(k_ref).get(k_item).b() && !c_.get(k_item).b())))) { return V(false); }
  if ((k_.get(k_statuses).b() && !(c_.get(k_status).b() && k_.get(k_statuses).includes(c_.get(k_status))))) { return V(false); }
  if ((k_.get(k_terrain).b() && !Battle_fieldIs(self, {k_.get(k_terrain)}).b())) { return V(false); }
  if ((k_.get(k_volatiles).b() && !k_.get(k_volatiles).some([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }))) { return V(false); }
  if ((k_.get(k_movesLast).b() && Battle_allActive(self, {}).some([&](const V& o_, const V&) -> bool { return (!o_.eq(c_) && Battle_stillToMove(self, {o_}).b()); }))) { return V(false); }
  if ((!k_.get(k_activeTurnsBelow).isUndef() && ((c_.get(k_activeTurns).n() - c_.get(k_abilityFrom).n()) > k_.get(k_activeTurnsBelow).n()))) { return V(false); }
  if ((js::optB(k_.get(k_notTypes), [&](const V& o1) { return o1.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }) || (k_.get(k_stance).b() && !c_.get(k_stance).eq(k_.get(k_stance))))) { return V(false); }
  if (k_.get(k_allyAbilities).b()) {
    const V al_ = Battle_allyOf(self, {c_});
    if ((!((al_.b() && !al_.get(k_fainted).b()) && k_.get(k_allyAbilities).includes(al_.get(k_ability))) && !self.get(k_sides).at(c_.get(k_side)).get(k_active).some([&](const V& g_, const V&) -> bool { return ((g_.b() && !g_.get(k_fainted).b()) && js::optB(g_.get(k_hooks).get(k_partnerNotNeeded), [&](const V& o2) { return o2.includes(c_.get(k_ability)); })); }))) { return V(false); }
  }
  if ((k_.get(k_anyOf).b() && !k_.get(k_anyOf).some([&](const V& x_, const V&) -> bool { return Battle_condOk(self, {c_, x_}).b(); }))) { return V(false); }
  if ((k_.get(k_ownTypes).b() && !k_.get(k_ownTypes).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }))) { return V(false); }
  if ((k_.get(k_hurtThisTurn).b() && !c_.get(k_damagedThisTurn).b())) { return V(false); }
  if ((k_.get(k_underMoves).b() && !V::arr().spread(c_.get(k_volatileSource)).some([&](const V& p3, const V&) -> bool { const V v_ = p3.at(0.0); const V s_ = p3.at(1.0); return ((c_.get(k_volatiles).has(v_) && !!s_.get(k_move).b()) && k_.get(k_underMoves).includes(s_.get(k_move))); }))) { return V(false); }
  if ((k_.get(k_firstMove).b() && ((c_.get(k_moveActions).n() - (self.get(k_currentMoveUser).eq(c_) ? 1.0 : 0.0)) > 0.0))) { return V(false); }
  return V(true); return V();
}

V Battle_hasRecoil(const V& self, const Args& a) {
  const V& move_ = a[0];
  return V((!move_.get(k_crashOnMiss).isUndef() || move_.get(k_onHitEffects).nnV([&] { return V::arr({}); }).some([&](const V& e_, const V&) -> bool { return (e_.get(k_type).is(s_recoil) && !e_.get(k_percentOfMaxHp).b()); }))); return V();
}

V Battle_hasSecondary(const V& self, const Args& a) {
  const V& move_ = a[0];
  return V((!move_.get(k_category).is(s_status) && (!!move_.get(k_countsAsSecondary).b() || move_.get(k_onHitEffects).nnV([&] { return V::arr({}); }).some([&](const V& e_, const V&) -> bool { return !e_.get(k_chance).isUndef(); })))); return V();
}

V Battle_moveMatches(const V& self, const Args& a) {
  const V& f_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2]; const V& hit_ = a[3]; const V power_ = a[4].isUndef() ? move_.get(k_power) : a[4]; const V& user_ = a[5];
  if ((f_.get(k_types).b() && !f_.get(k_types).includes(type_))) { return V(false); }
  if ((js::optB(f_.get(k_exceptTypes), [&](const V& o1) { return o1.includes(type_); }) || js::optB(f_.get(k_exceptIds), [&](const V& o2) { return o2.includes(move_.get(k_id)); }))) { return V(false); }
  if ((f_.get(k_ids).b() && !f_.get(k_ids).includes(move_.get(k_id)))) { return V(false); }
  if ((f_.get(k_damaging).b() && move_.get(k_category).is(s_status))) { return V(false); }
  if ((!f_.get(k_slot).isUndef() && !js::opt(user_.oget(k_ref).oget(k_moves), [&](const V& o3) { return o3.at(f_.get(k_slot)); }).oget(k_id).eq(move_.get(k_id)))) { return V(false); }
  if ((f_.get(k_flags).b() && !f_.get(k_flags).some([&](const V& x_, const V&) -> bool { return move_.get(k_flags).includes(x_); }))) { return V(false); }
  if ((f_.get(k_category).b() && !f_.get(k_category).eq(move_.get(k_category)))) { return V(false); }
  if (((!f_.get(k_maxPower).isUndef() && (power_.n() > f_.get(k_maxPower).n())) || (!f_.get(k_minPower).isUndef() && (power_.n() < f_.get(k_minPower).n())))) { return V(false); }
  if ((!f_.get(k_minPriority).isUndef() && (move_.get(k_priority).n() < f_.get(k_minPriority).n()))) { return V(false); }
  if ((f_.get(k_multiHit).b() && !move_.get(k_multiHit).b())) { return V(false); }
  if ((f_.get(k_recoil).b() && !Battle_hasRecoil(self, {move_}).b())) { return V(false); }
  if (((f_.get(k_secondary).b() && !move_.get(k_boostedAsSecondary).b()) && !Battle_hasSecondary(self, {move_}).b())) { return V(false); }
  if ((f_.get(k_healing).b() && !move_.get(k_flags).includes(s_heal))) { return V(false); }
  if ((f_.get(k_contact).b() && !move_.get(k_flags).includes(s_contact))) { return V(false); }
  if ((f_.get(k_superEffective).b() && !(hit_.b() && (hit_.get(k_eff).n() > 1.0)))) { return V(false); }
  if ((f_.get(k_notVeryEffective).b() && !((hit_.b() && (hit_.get(k_eff).n() > 0.0)) && (hit_.get(k_eff).n() < 1.0)))) { return V(false); }
  if ((f_.get(k_crit).b() && !hit_.oget(k_crit).b())) { return V(false); }
  return V(true); return V();
}

V Battle_vsTargetOk(const V& self, const Args& a) {
  const V& holder_ = a[0]; const V& other_ = a[1]; const V& k_ = a[2];
  if (k_.get(k_vsGender).b()) {
    const V g1_ = holder_.get(k_ref).get(k_gender); const V g2_ = other_.get(k_ref).get(k_gender);
    if (((((!g1_.b() || !g2_.b()) || g1_.is(s_N)) || g2_.is(s_N)) || !(k_.get(k_vsGender).is(s_same) == g1_.eq(g2_)))) { return V(false); }
  }
  if ((k_.get(k_targetSwitchedIn).b() && (other_.get(k_activeTurns).n() > 0.0))) { return V(false); }
  if ((k_.get(k_beforeTarget).b() && other_.get(k_movedThisTurn).b())) { return V(false); }
  if ((!k_.get(k_otherHpBelow).isUndef() && (other_.get(k_hp).n() >= (other_.get(k_maxHp).n() * k_.get(k_otherHpBelow).n())))) { return V(false); }
  if ((k_.get(k_otherFaster).b() && js::NN{Battle_speed(self, {other_}).n(), Battle_speed(self, {holder_}).n()}.le())) { return V(false); }
  return V((!k_.get(k_otherStatuses).b() || (!!other_.get(k_status).b() && k_.get(k_otherStatuses).includes(other_.get(k_status))))); return V();
}

V Battle_priorityBonus(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1];
  V bonus_ = V(0.0);
  const V pt_ = move_.get(k_priorityInTerrain);
  if (((pt_.b() && Battle_terrainAt(self, {pt_.get(k_terrains), c_}).b()) && Battle_isGrounded(self, {c_}).b())) { bonus_ = bonus_.add(pt_.get(k_amount)); }
  const V list_ = c_.get(k_hooks).get(k_priority);
  if (!list_.b()) { return bonus_; }
  const V type_ = Battle_resolveMoveType(self, {c_, move_}).get(k_type);
  for (js::Iter it1(list_); it1.next();) { const V p_ = it1.value();
    if ((Battle_condOk(self, {c_, p_}).b() && Battle_moveMatches(self, {p_, move_, type_}).b())) { bonus_ = bonus_.add(p_.get(k_amount)); }
  }
  return bonus_; return V();
}

V Battle_computeDamage(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& ctx_ = a[3];
  const V type_ = ctx_.get(k_moveType); const V eff_ = (ctx_.get(k_ignoreTypeChart).b() ? V(1.0) : Battle_effectiveness(self, {type_, target_, user_, move_}));
  if ((eff_.eqN(0.0) || (ctx_.get(k_power).n() <= 0.0))) { return V::rec().p(k_damage, V(0.0)).p(k_eff, eff_); }
  const bool phys_ = move_.get(k_category).is(s_physical); const V hit_ = V::rec().p(k_eff, eff_).p(k_crit, ctx_.get(k_crit));
  const V tHooks_ = Battle_defHooks(self, {user_, target_}); const V held_ = Battle_heldOf(self, {user_}); const V uAlly_ = Battle_allyOf(self, {user_}); const V tAlly_ = Battle_allyOf(self, {target_});
  const V parts_ = Battle_partsFor(self, {user_}); const V present_ = Battle_present(self, {});
  const V onStat_ = V::arr({});
  V powerChain_ = c_ONE(); V damageChain_ = c_ONE();
  const auto onPower_ = [=, &powerChain_](const Args& a) -> V { const V& m_ = a[0]; powerChain_ = f_link({powerChain_, m_}); return V(); }; const auto onDamage_ = [=, &damageChain_](const Args& a) -> V { const V& m_ = a[0]; damageChain_ = f_link({damageChain_, m_}); return V(); };
  const V taken_ = V::arr({});
  for (js::Iter it1(tHooks_.get(k_damageTaken).nnV([&] { return V::arr({}); })); it1.next();) { const V d_ = it1.value();
    if (((!Battle_condOk(self, {target_, d_}).b() || !Battle_moveMatches(self, {d_, move_, type_, hit_}).b()) || !Battle_vsTargetOk(self, {target_, user_, d_}).b())) { continue; }
    if (d_.get(k_as).is(s_stat)) { onStat_.push({d_.get(k_multiplier)}); } else if (d_.get(k_as).is(s_power)) { onPower_({d_.get(k_multiplier)}); } else { taken_.push({d_.get(k_multiplier)}); }
    if ((tHooks_.get(k_veilMessage).b() && (d_.get(k_multiplier).n() < 1.0))) { self.put(k_veilNote, tHooks_.get(k_veilMessage)); }
  }
  for (js::Iter it2(user_.get(k_hooks).get(k_basePower).nnV([&] { return V::arr({}); })); it2.next();) { const V bp_ = it2.value();
    if (((!Battle_condOk(self, {user_, bp_}).b() || !Battle_vsTargetOk(self, {user_, target_, bp_}).b()) || !Battle_moveMatches(self, {bp_, move_, type_, hit_, ctx_.get(k_power), user_}).b())) { continue; }
    if (bp_.get(k_as).is(s_stat)) { onStat_.push({bp_.get(k_multiplier)}); } else { onPower_({bp_.get(k_multiplier)}); }
  }
  js::opt(ctx_.get(k_mods), [&](const V& o3) { o3.forEach([&](const V& x4, const V& i5) -> void { onPower_({x4, i5}); }); return V(); });
  if ((uAlly_.b() && !uAlly_.get(k_fainted).b())) {
    for (js::Iter it6(uAlly_.get(k_hooks).get(k_allyBasePower).nnV([&] { return V::arr({}); })); it6.next();) { const V bp_ = it6.value();
      if (Battle_moveMatches(self, {bp_, move_, type_}).b()) { onPower_({bp_.get(k_multiplier)}); }
    }
  }
  if ((tAlly_.b() && !tAlly_.get(k_fainted).b())) {
    for (js::Iter it7(Battle_defHooks(self, {user_, tAlly_}).get(k_allyDamageTakenBy).nnV([&] { return V::arr({}); })); it7.next();) { const V x_ = it7.value();
      if ((x_.get(k_as).is(s_power) && Battle_moveMatches(self, {x_, move_, type_, hit_}).b())) { onPower_({x_.get(k_multiplier)}); }
    }
  }
  const V pfa_ = user_.get(k_hooks).get(k_powerPerFaintedAlly);
  if (pfa_.b()) { onPower_({V((1.0 + js::NN{pfa_.get(k_step).n(), js::minOf({pfa_.get(k_max).n(), (pfa_.get(k_now).b() ? Battle_comrades(self, {user_}).filter([&](const V& c_, const V&) -> bool { return c_.get(k_fainted).b(); }).len() : user_.get(k_fallen).n())})}.mul()))}); }
  const bool ownAuras_ = parts_.some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_aurasOwnSide).b(); });
  if (present_.some([&](const V& o_, const V&) -> bool { return (o_.get(k_hooks).get(k_aura).eq(type_) && (!ownAuras_ || o_.get(k_side).eq(user_.get(k_side)))); })) { onPower_({(present_.some([&](const V& o_, const V&) -> bool { return Battle_defHooks(self, {user_, o_}).get(k_auraBreak).b(); }) ? V((3072.0 / 4096.0)) : V((5448.0 / 4096.0)))}); }
  if (held_.oget(k_typeBoost).oget(k_type).eq(type_)) { onPower_({held_.get(k_typeBoost).get(k_multiplier)}); }
  if ((held_.oget(k_powerBoost).b() && (!held_.get(k_powerBoost).get(k_types).b() || held_.get(k_powerBoost).get(k_types).includes(type_)))) { onPower_({held_.get(k_powerBoost).get(k_multiplier)}); }
  if (held_.oget(k_categoryBoost).oget(k_category).eq(move_.get(k_category))) { onPower_({held_.get(k_categoryBoost).get(k_multiplier)}); }
  if ((held_.oget(k_flagPower).b() && move_.get(k_flags).includes(held_.get(k_flagPower).get(k_flag)))) { onPower_({held_.get(k_flagPower).get(k_multiplier)}); }
  const auto mine_ = [&](const Args& a) -> V { const V& x_ = a[0]; return (((x_.b() && x_.get(k_user).eq(user_)) && x_.get(k_moveId).eq(move_.get(k_id))) ? x_ : V()); };
  const V gem_ = mine_({self.get(k_gemBoost)}); const V vb_ = mine_({self.get(k_volatileBoosts)}); const V rolled_ = mine_({self.get(k_powerRoll)});
  if (gem_.b()) { onPower_({gem_.get(k_multiplier)}); }
  if (vb_.b()) {
    vb_.get(k_power).forEach([&](const V& x8, const V& i9) -> void { onPower_({x8, i9}); });
    onStat_.spread(vb_.get(k_stat));
  }
  for (js::Iter it10(parts_); it10.next();) { const V p_ = it10.value();
    for (js::Iter it11(p_.get(k_mods).get(k_powerMods).nnV([&] { return V::arr({}); })); it11.next();) { const V pm_ = it11.value();
      if ((!Battle_overlayPmMuted(self, {p_, pm_}).b() && Battle_fieldFilterOk(self, {pm_, user_, target_, move_, type_}).b())) { onPower_({Battle_powerModNow(self, {pm_}).get(k_multiplier)}); }
    }
  }
  if (rolled_.b()) { onPower_({rolled_.get(k_multiplier)}); }
  for (js::Iter it12(self.get(k_pseudo), js::Iter::Keys); it12.next();) { const V id_ = it12.value();
    onPower_({self.get(k_data).get(k_pseudo).mGet(id_).oget(k_typePowerMultipliers).oat(type_).nn(V(1.0))});
  }
  double power_ = js::maxOf({1.0, f_applyChain({V(js::maxOf({1.0, std::floor(ctx_.get(k_power).n())})), powerChain_}).n()});
  if ((((((user_.get(k_terastallized).b() && (power_ < 60.0)) && (move_.get(k_priority).n() <= 0.0)) && !move_.get(k_multiHit).b()) && !(move_.get(k_variablePower).b() && (move_.get(k_power).eqN(0.0) || move_.get(k_power).eqN(150.0)))) && (user_.get(k_terastallized).is(s_Stellar) ? !user_.get(k_stellarBoosted).has(type_) : user_.get(k_types).includes(type_)))) { power_ = 60.0; }
  const V ss_ = move_.get(k_statSource); const V own_ = (phys_ ? s_atk : s_spa); const V defKey_ = ss_.oget(k_defenseStat).nnV([&] { return (phys_ ? s_def : s_spd); });
  const bool highSpecial_ = parts_.some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_specialStatsUseHigher).b(); });
  const auto special_ = [&](const Args& a) -> bool { const V& k_ = a[0]; return (highSpecial_ && (k_.is(s_spa) || k_.is(s_spd))); };
  const V attacker_ = (ss_.oget(k_attacker).is(s_target) ? target_ : user_); const V ignA_ = (tHooks_.get(k_unaware).b() ? s_all : (ctx_.get(k_crit).b() ? s_negative : s_none));
  const auto attack_ = [&](const Args& a) -> V { const V& k_ = a[0]; const V& mod_ = a[1]; return Battle_modifiedStat(self, {user_, mod_, Battle_stagedStat(self, {attacker_, k_, Battle_keptStage(self, {attacker_.get(k_boosts).at(k_), ignA_})}), onStat_}); };
  const V by_ = (ss_.b() ? V() : js::opt(user_.get(k_hooks).get(k_attackStat), [&](const V& o14) { return o14.find([&](const V& x_, const V&) -> bool { return Battle_moveMatches(self, {x_, move_, type_, hit_}).b(); }); }));
  const V atkKey_ = ((ss_.oget(k_attackStat).is(s_def) && Battle_defensesSwapped(self, {}).b()) ? s_spd : ss_.oget(k_attackStat).nnV([&] { return by_.oget(k_stat); }).nn(own_));
  const V A_ = (special_({atkKey_}) ? V(js::maxOf({attack_({s_spa, s_spa}).n(), attack_({s_spd, s_spd}).n()})) : attack_({atkKey_, own_}));
  const V ignD_ = ((user_.get(k_hooks).get(k_unaware).b() || move_.get(k_ignoresTargetBoosts).b()) ? s_all : (ctx_.get(k_crit).b() ? s_positive : s_none));
  self.put(k_statAttacker, user_);
  V D_ = (special_({defKey_}) ? V(js::maxOf({Battle_stat(self, {target_, s_spa, ignD_}).n(), Battle_stat(self, {target_, s_spd, ignD_}).n()})) : Battle_stat(self, {target_, defKey_, ignD_}));
  self.put(k_statAttacker, V::null());
  if ((move_.get(k_halvesTargetDefense).b() && defKey_.is(s_def))) { D_ = V(std::floor((D_.n() / 2.0))); }
  for (js::Iter it15(user_.get(k_hooks).get(k_targetStatMultipliers).nnV([&] { return V::arr({}); })); it15.next();) { const V x_ = it15.value();
    if ((!x_.get(k_stats).at(defKey_).isUndef() && Battle_moveMatches(self, {x_, move_, type_, hit_}).b())) { D_ = V(std::floor((D_.n() * x_.get(k_stats).at(defKey_).n()))); }
  }
  V dmg_ = f_tr({V((f_tr({V(js::NN{f_tr({V((js::NN{f_tr({V((((2.0 * user_.get(k_ref).get(k_level).n()) / 5.0) + 2.0))}).n(), power_}.mul() * A_.n()))}).n(), js::maxOf({1.0, D_.n()})}.div())}).n() / 50.0))}).add(V(2.0));
  if ((ctx_.get(k_spread).b() && !move_.get(k_widened).b())) { dmg_ = f_modify({dmg_, user_.get(k_hooks).get(k_spreadModifier).nn(V(0.75))}); } else if (ctx_.get(k_bondMultiplier).b()) { dmg_ = f_modify({dmg_, ctx_.get(k_bondMultiplier)}); }
  const V w_ = Battle_weatherAt(self, {target_, user_});
  if (w_.b()) { dmg_ = f_modify({dmg_, move_.get(k_weatherMultiplierOverride).oat(w_).nnV([&] { return self.get(k_data).get(k_weather).mGet(w_).oget(k_typeMultipliers).oat(type_); }).nn(V(1.0))}); }
  for (js::Iter it16(parts_); it16.next();) { const V p_ = it16.value();
    if ((!p_.get(k_grounded).b() || Battle_isGrounded(self, {user_}).b())) { dmg_ = f_modify({dmg_, p_.get(k_mods).get(k_typeMultipliers).oat(type_).nn(V(1.0))}); }
  }
  const V gt_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)).oget(k_groundedTargetTypeMultipliers).oat(type_); });
  if (((!gt_.none() && Battle_isGrounded(self, {target_}).b()) && !Battle_hiddenIn(self, {target_}).b())) { dmg_ = f_modify({dmg_, gt_}); }
  if ((ctx_.get(k_crit).b() && !self.get(k_sides).at(target_.get(k_side)).get(k_active).some([&](const V& a_, const V&) -> bool { return ((a_.b() && !a_.get(k_fainted).b()) && Battle_heldOf(self, {a_}).oget(k_critShieldsSide).b()); }))) { dmg_ = f_tr({V((dmg_.n() * 1.5))}); }
  dmg_ = f_tr({V(((dmg_.n() * V(85.0).add(ctx_.get(k_roll)).n()) / 100.0))});
  dmg_ = f_modify({dmg_, Battle_stabFor(self, {user_, type_})});
  dmg_ = f_tr({V((dmg_.n() * eff_.n()))});
  if (((((phys_ && user_.get(k_status).is(s_brn)) && !move_.get(k_flags).includes(s_ignoresBurn)) && !user_.get(k_hooks).get(k_ignoreBurnDrop).b()) && !user_.get(k_hooks).get(k_unhinderedByStatus).b())) { dmg_ = f_modify({dmg_, V(0.5)}); }
  if (held_.oget(k_damageMultiplier).b()) { onDamage_({held_.get(k_damageMultiplier)}); }
  if ((held_.oget(k_superEffectiveMultiplier).b() && (eff_.n() > 1.0))) { onDamage_({held_.get(k_superEffectiveMultiplier)}); }
  const V cb_ = held_.oget(k_consecutiveBoost).nnV([&] { return parts_.find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_consecutiveBoost).b(); }).oget(k_mods).oget(k_consecutiveBoost); });
  if ((cb_.b() && user_.get(k_lastUsedId).eq(move_.get(k_id)))) { onDamage_({V(js::minOf({cb_.get(k_max).n(), (std::floor(((1.0 + (cb_.get(k_step).n() * user_.get(k_consecutiveUses).n())) * 4096.0)) / 4096.0)}))}); }
  if ((!ctx_.get(k_sub).b() && Battle_resistBerryApplies(self, {target_, type_, eff_}).b())) { onDamage_({((Battle_berryMult(self, {target_}).n() >= 2.0) ? V(0.25) : V(0.5))}); }
  onDamage_({Battle_heldOf(self, {target_}).oget(k_typeDamageTaken).oat(type_).nn(V(1.0))});
  onDamage_({user_.get(k_hooks).get(k_onModifyDamage).oget(k_damageMultiplier).nn(V(1.0))});
  const V lhd_ = user_.get(k_hooks).get(k_lowHpDamage);
  if (lhd_.b()) { onDamage_({V((1.0 + ((lhd_.get(k_max).n() - 1.0) * js::maxOf({0.0, js::minOf({1.0, ((1.0 - (user_.get(k_hp).n() / user_.get(k_maxHp).n())) / (1.0 - lhd_.get(k_at).n()))})}))))}); }
  const V dh_ = user_.get(k_hooks).get(k_damageByHp);
  if (dh_.b()) { onDamage_({V(js::maxOf({dh_.get(k_min).n(), js::minOf({dh_.get(k_max).n(), (1.0 + (dh_.get(k_perHp).n() * user_.get(k_hp).n()))})}))}); }
  if (user_.get(k_hooks).get(k_damageByTargetHp).b()) { onDamage_({V((1.0 + ((user_.get(k_hooks).get(k_damageByTargetHp).n() * target_.get(k_hp).n()) / target_.get(k_maxHp).n())))}); }
  for (js::Iter it17(user_.get(k_hooks).get(k_damageDealt).nnV([&] { return V::arr({}); })); it17.next();) { const V d_ = it17.value();
    if (((((Battle_condOk(self, {user_, d_}).b() && Battle_moveMatches(self, {d_, move_, type_, hit_, move_.get(k_power), user_}).b()) && (!d_.get(k_targetRoles).b() || d_.get(k_targetRoles).includes(Battle_roleOf(self, {target_}).oget(k_id).nn(s_)))) && Battle_vsTargetOk(self, {user_, target_, d_}).b()) && (!d_.get(k_exceptUserRoles).b() || !d_.get(k_exceptUserRoles).includes(Battle_roleOf(self, {user_}).oget(k_id).nn(s_))))) { onDamage_({d_.get(k_multiplier)}); }
  }
  taken_.forEach([&](const V& x18, const V& i19) -> void { onDamage_({x18, i19}); });
  for (js::Iter it20(target_.get(k_volatiles), js::Iter::Keys); it20.next();) { const V v_ = it20.value();
    onDamage_({self.get(k_data).get(k_volatiles).mGet(v_).oget(k_damageTakenMultiplier).nn(V(1.0))});
  }
  if (target_.get(k_typeGuard).oget(k_type).eq(type_)) { onDamage_({target_.get(k_typeGuard).get(k_multiplier)}); }
  if ((tAlly_.b() && !tAlly_.get(k_fainted).b())) {
    const V ah_ = Battle_defHooks(self, {user_, tAlly_});
    if ((!ah_.get(k_allyDamageTakenTypes).b() || ah_.get(k_allyDamageTakenTypes).some([&](const V& t_, const V&) -> bool { return target_.get(k_types).includes(t_); }))) {
      onDamage_({ah_.get(k_allyDamageTaken).nn(V(1.0))});
      if ((ah_.get(k_veilMessage).b() && (js::nnN(ah_.get(k_allyDamageTaken), 1.0) < 1.0))) { self.put(k_veilNote, ah_.get(k_veilMessage)); }
    }
    for (js::Iter it21(ah_.get(k_allyDamageTakenBy).nnV([&] { return V::arr({}); })); it21.next();) { const V x_ = it21.value();
      if ((!x_.get(k_as).is(s_power) && Battle_moveMatches(self, {x_, move_, type_, hit_}).b())) { onDamage_({x_.get(k_multiplier)}); }
    }
  }
  for (js::Iter it22(V::arr({target_, tAlly_})); it22.next();) { const V c_ = it22.value();
    const V sv_ = ((c_.b() && !c_.get(k_fainted).b()) ? Battle_defHooks(self, {user_, c_}).get(k_sideTypeDamageTaken) : V());
    if ((sv_.b() && sv_.get(k_types).includes(type_))) { onDamage_({sv_.get(k_multiplier)}); }
  }
  if ((!ctx_.get(k_crit).b() && !user_.get(k_hooks).get(k_infiltrator).b())) {
    bool screened_ = false;
    for (js::Iter it23(Battle_ownSide(self, {target_}).get(k_conditions)); it23.next();) { const V id_ = it23.at(0);
      const V red_ = self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_damageReduction);
      if (red_.oget(k_superEffective).b()) {
        if ((eff_.n() > 1.0)) { onDamage_({red_.get(k_multiplier)}); }
        continue;
      }
      if (((!screened_ && red_.b()) && (red_.get(k_category).eq(move_.get(k_category)) || red_.get(k_category).is(s_any)))) {
        onDamage_({(((Battle_ownSide(self, {target_}).get(k_active).len() > 1.0) && red_.get(k_multiplier).eqN(0.5)) ? V((2732.0 / 4096.0)) : red_.get(k_multiplier))});
        screened_ = true;
      }
    }
  }
  js::opt(ctx_.get(k_damageMods), [&](const V& o24) { o24.forEach([&](const V& x25, const V& i26) -> void { onDamage_({x25, i26}); }); return V(); });
  return V::rec().p(k_damage, V(js::maxOf({1.0, f_applyChain({dmg_, damageChain_}).n()}))).p(k_eff, eff_); return V();
}

V Battle_stabFor(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& type_ = a[1];
  if (type_.is(s__3)) { return V(1.0); }
  const bool lent_ = (!!js::optB(user_.get(k_hooks).get(k_stabTypes), [&](const V& o1) { return o1.includes(type_); }) || user_.get(k_lentTypes).includes(type_)); const bool has_ = (lent_ || user_.get(k_types).includes(type_)); const bool orig_ = (lent_ || user_.get(k_baseTypes).includes(type_));
  const bool isStab_ = (has_ || orig_);
  const V singlesStab_ = user_.get(k_hooks).get(k_onModifyDamage).oget(k_singlesStabMultiplier);
  const V base_ = ((self.get(k_format).is(s_singles) && singlesStab_.b()) ? singlesStab_ : V(1.5));
  V stab_ = (isStab_ ? base_ : V(1.0));
  if (user_.get(k_terastallized).is(s_Stellar)) {
    if (!user_.get(k_stellarBoosted).has(type_)) { stab_ = (isStab_ ? V(2.0) : V((4915.0 / 4096.0))); }
    return stab_;
  }
  if ((user_.get(k_terastallized).eq(type_) && orig_)) { stab_ = V(2.0); }
  if ((user_.get(k_hooks).get(k_stabMultiplier).b() && has_)) { stab_ = (stab_.eqN(2.0) ? V(2.25) : user_.get(k_hooks).get(k_stabMultiplier)); }
  return stab_; return V();
}

V Battle_resistBerryApplies(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& moveType_ = a[1]; const V& eff_ = a[2];
  const V rb_ = Battle_heldOf(self, {target_}).oget(k_resistBerry);
  return (((!!rb_.b() && rb_.get(k_type).eq(moveType_)) && ((eff_.n() > 1.0) || !!rb_.get(k_anyHit).b())) ? Battle_canEatBerry(self, {target_}) : V(false)); return V();
}

V Battle_itemTypeFor(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& kind_ = a[1];
  const V held_ = Battle_heldOf(self, {c_});
  return ((held_.b() && (kind_.eqB(true) || (kind_.isArr() ? (!!held_.get(k_itemTypeKind).b() && kind_.includes(held_.get(k_itemTypeKind))) : held_.get(k_itemTypeKind).eq(kind_)))) ? held_.get(k_itemType) : V()); return V();
}

V Battle_resolveMoveType(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  V type_ = js::opt(user_.get(k_ref).get(k_moveTypes), [&](const V& o3) { return o3.at(move_.get(k_id)); }).nnV([&] { return js::opt(move_.get(k_typeByForm), [&](const V& o4) { return o4.at(user_.get(k_formId)); }); }).nnV([&] { return move_.get(k_type); });
  if (move_.get(k_typeFromItem).b()) { type_ = Battle_itemTypeFor(self, {user_, move_.get(k_typeFromItem)}).nnV([&] { return type_; }); }
  if (move_.get(k_naturalGift).b()) { type_ = Battle_usableItem(self, {user_}).oget(k_naturalGift).oget(k_type).nnV([&] { return type_; }); }
  if (Battle_teraBlastActive(self, {user_, move_}).b()) { type_ = user_.get(k_terastallized); }
  if (move_.get(k_typeByUserMode).b()) { type_ = move_.get(k_typeByUserMode).at((user_.get(k_altMode).b() ? 1.0 : 0.0)); }
  if ((move_.get(k_combo).b() && self.get(k_activeCombo).oget(k_user).eq(user_))) { type_ = self.get(k_activeCombo).get(k_type); }
  if (move_.get(k_typeFromIvs).oget(k_length).eqN(16.0)) {
    const V iv_ = user_.get(k_ref).get(k_ivs);
    const V bits_ = V::arr({s_hp, s_atk, s_def, s_spe, s_spa, s_spd}).reduce([&](const V& n_, const V& k_, const V& i_) -> V { return n_.add(V(double(js::i32(std::fmod(iv_.at(k_).n(), 2.0)) << js::i32(i_.n())))); }, V(0.0));
    type_ = move_.get(k_typeFromIvs).at(std::floor(((bits_.n() * 15.0) / 63.0)));
  }
  const V tu_ = move_.get(k_typeFromUser);
  if (tu_.b()) {
    const V second_ = (((!tu_.eqB(true) && user_.get(k_types).at(1.0).b()) && !js::optB(tu_.get(k_not), [&](const V& o6) { return o6.includes(user_.get(k_types).at(1.0)); })) ? user_.get(k_types).at(1.0) : V());
    type_ = ((user_.get(k_terastallized).b() && !user_.get(k_terastallized).is(s_Stellar)) ? user_.get(k_terastallized) : second_.nnV([&] { return user_.get(k_types).at(0.0); }).nn(s__3));
  }
  for (js::Iter it7(move_.get(k_typeIfUserIs).nnV([&] { return V::rec(); }), js::Iter::Props); it7.next();) { const V own_ = it7.at(0); const V to_ = it7.at(1);
    if (user_.get(k_types).includes(own_)) { type_ = to_; }
  }
  double powerMult_ = 1.0;
  bool ignoreTypeChart_ = false;
  type_ = ((move_.get(k_randomType).b() && self.get(k_rolledMoveType).oget(k_id).eq(move_.get(k_id))) ? self.get(k_rolledMoveType).get(k_type) : Battle_typeFromField(self, {user_, move_})).nnV([&] { return type_; });
  const V mt_ = user_.get(k_hooks).get(k_onModifyMoveType);
  const bool settled_ = !!(((((((((move_.get(k_isZ).b() && !move_.get(k_category).is(s_status)) || move_.get(k_typeFromItem).b()) || move_.get(k_naturalGift).b()) || move_.get(k_typeFromUser).b()) || move_.get(k_typeFromReflected).b()) || move_.get(k_typeByField).b()) || move_.get(k_typeFromIvs).b()) || move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id))) || Battle_teraBlastActive(self, {user_, move_}).b());
  if ((((mt_.b() && (!settled_ || mt_.get(k_flags).b())) && (!mt_.get(k_fromTypes).b() || mt_.get(k_fromTypes).includes(type_))) && (!mt_.get(k_flags).b() || mt_.get(k_flags).some([&](const V& f_, const V&) -> bool { return move_.get(k_flags).includes(f_); })))) {
    type_ = mt_.get(k_toType);
    powerMult_ = powerMult_ * js::nnN(mt_.get(k_powerMultiplier), 1.0);
    ignoreTypeChart_ = !!mt_.get(k_ignoreTypeChart).b();
  }
  for (js::Iter it8(Battle_fieldMods(self, {}).get(k_moveTransforms)); it8.next();) { const V tr2_ = it8.value();
    if (((tr2_.get(k_moveId).b() && tr2_.get(k_moveId).eq(move_.get(k_id))) || (!tr2_.get(k_moveId).b() && tr2_.get(k_fromType).eq(type_)))) {
      type_ = tr2_.get(k_toType);
      powerMult_ = powerMult_ * js::nnN(tr2_.get(k_powerMultiplier), 1.0);
    }
  }
  for (js::Iter it9(self.get(k_turnRetypes)); it9.next();) { const V r_ = it9.value();
    if ((r_.get(k_turn).eq(self.get(k_turn)) && r_.get(k_from).eq(type_))) { type_ = r_.get(k_to); }
  }
  for (js::Iter it10(user_.get(k_volatiles)); it10.next();) { const V v_ = it10.at(0);
    const V f_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_forceMoveType);
    if (f_.b()) { type_ = f_; }
  }
  return V::rec().p(k_type, type_).p(k_powerMult, V(powerMult_)).p(k_ignoreTypeChart, V(ignoreTypeChart_)); return V();
}

V Battle_streakGoesOn(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V id_ = user_.get(k_moveStreak).oget(k_id);
  return V((!id_.isUndef() && (id_.eq(move_.get(k_id)) || !!js::optB(move_.get(k_consecutivePower).oget(k_with), [&](const V& o1) { return o1.includes(id_); })))); return V();
}

V Battle_reflectedType(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  if ((!move_.get(k_typeFromReflected).b() || !target_.b())) { return move_; }
  V best_ = move_.get(k_type); double top_ = 0.0;
  for (js::Iter it1(V::arr().spread(user_.get(k_reflected)).a(move_.get(k_type))); it1.next();) { const V t_ = it1.value();
    if (Battle_soakFor(self, {user_, target_, t_}).b()) { continue; }
    const V w_ = Battle_weatherAt(self, {target_, user_}); const V by_ = Battle_heldOf(self, {user_}).oget(k_typeBoost);
    double worth_ = js::NN{js::NN{js::NN{Battle_effectiveness(self, {t_, target_, user_, move_}).n(), Battle_stabFor(self, {user_, t_}).n()}.mul(), (w_.b() ? js::nnN(self.get(k_data).get(k_weather).mGet(w_).oget(k_typeMultipliers).oat(t_), 1.0) : 1.0)}.mul(), (by_.oget(k_type).eq(t_) ? by_.get(k_multiplier).n() : 1.0)}.mul();
    for (js::Iter it2(Battle_fieldParts(self, {})); it2.next();) { const V p_ = it2.value();
      if ((!p_.get(k_grounded).b() || Battle_isGrounded(self, {user_}).b())) { worth_ = worth_ * js::nnN(p_.get(k_mods).get(k_typeMultipliers).oat(t_), 1.0); }
    }
    if ((worth_ > top_)) {
      top_ = worth_;
      best_ = t_;
    }
  }
  return (best_.eq(move_.get(k_type)) ? move_ : V::rec().spread(move_).p(k_type, best_)); return V();
}

V Battle_typeFromField(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V tf_ = move_.get(k_typeByField); const V ground_ = (!tf_.oget(k_groundedOnly).b() ? V(true) : Battle_isGrounded(self, {user_}));
  if ((!tf_.b() || (move_.get(k_randomType).b() && self.get(k_rolledMoveType).oget(k_id).eq(move_.get(k_id))))) { return V(); }
  if (tf_.get(k_natural).b()) { return ground_.andV([&] { return Battle_naturalType(self, {}); }).orV([&] { return V(); }); }
  return js::opt(tf_.get(k_weather), [&](const V& o1) { return o1.at(Battle_weatherAt(self, {user_, user_}).nn(s_)); }).orV([&] { return ground_.andV([&] { return js::opt(tf_.get(k_terrain), [&](const V& o2) { return o2.at(Battle_actsIn(self, {user_, s_terrain}).nn(s_)); }).orV([&] { return self.get(k_overlay).andV([&] { return js::opt(tf_.get(k_terrain), [&](const V& o3) { return o3.at(self.get(k_overlay).get(k_id)); }); }); }).orV([&] { return self.get(k_terrain).andV([&] { return js::opt(tf_.get(k_terrain), [&](const V& o4) { return o4.at(self.get(k_terrain).get(k_id)); }); }); }); }); }).orV([&] { return V(); }); return V();
}

V Battle_makesContact(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  if ((!move_.get(k_flags).includes(s_contact) || user_.get(k_hooks).get(k_noContact).b())) { return V(false); }
  const V h_ = Battle_heldOf(self, {user_});
  return V((!h_.oget(k_noContact).b() && !(h_.oget(k_flagPower).oget(k_noContact).b() && move_.get(k_flags).includes(h_.get(k_flagPower).get(k_flag))))); return V();
}

V Battle_highestStat(const V& self, const Args& a) {
  const V& c_ = a[0];
  V best_ = s_atk;
  for (js::Iter it1(V::arr({s_def, s_spa, s_spd, s_spe})); it1.next();) { const V k_ = it1.value();
    if ((c_.get(k_stats).at(k_).n() > c_.get(k_stats).at(best_).n())) { best_ = k_; }
  }
  return best_; return V();
}

V Battle_defensesSwapped(const V& self, const Args& a) {
  return V(((self.get(k_pseudo).get(k_size).n() > 0.0) && V::arr().spread(self.get(k_pseudo).keys()).some([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_pseudo).mGet(id_).oget(k_swapsDefenses).b(); }))); return V();
}

V Battle_weighedStat(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& key_ = a[1];
  const V other_ = (Battle_defensesSwapped(self, {}).b() ? (key_.is(s_def) ? s_spd : (key_.is(s_spd) ? s_def : key_)) : key_);
  return V(std::floor(js::NN{c_.get(k_stats).at(key_).n(), Battle_stageMult(self, {c_.get(k_boosts).at(other_)}).n()}.mul())); return V();
}

V Battle_stagedStat(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& key_ = a[1]; const V stage_ = a[2].isUndef() ? c_.get(k_boosts).at(key_) : a[2];
  const V swap_ = ((key_.is(s_def) || key_.is(s_spd)) ? Battle_defensesSwapped(self, {}) : V(false));
  return V(std::floor(js::NN{c_.get(k_stats).at((swap_.b() ? (key_.is(s_def) ? s_spd : s_def) : key_)).n(), Battle_stageMult(self, {stage_}).n()}.mul())); return V();
}

V Battle_bestStatNow(const V& self, const Args& a) {
  const V& c_ = a[0];
  V best_ = s_atk;
  for (js::Iter it1(V::arr({s_def, s_spa, s_spd, s_spe})); it1.next();) { const V k_ = it1.value();
    if (js::NN{Battle_stagedStat(self, {c_, k_}).n(), Battle_stagedStat(self, {c_, best_}).n()}.gt()) { best_ = k_; }
  }
  return best_; return V();
}

V Battle_syncBestStat(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V bh_ = c_.get(k_hooks).get(k_boostHighestStat);
  if ((!bh_.b() || !(c_.get(k_boosterActive).b() || Battle_condOk(self, {c_, bh_}).b()))) { c_.put(k_bestStat, V::null()); } else { c_.nnUpd(k_bestStat, [&] { return Battle_bestStatNow(self, {c_}); }); } return V();
}

V Battle_selfHitDamage(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& power_ = a[1]; const V& roll_ = a[2];
  const V dmg_ = f_tr({V((f_tr({V(js::NN{f_tr({V(js::NN{(f_tr({V((((2.0 * c_.get(k_ref).get(k_level).n()) / 5.0) + 2.0))}).n() * power_.n()), Battle_stagedStat(self, {c_, s_atk}).n()}.mul())}).n(), Battle_stagedStat(self, {c_, s_def}).n()}.div())}).n() / 50.0))}).add(V(2.0));
  return V(js::maxOf({1.0, f_tr({V(((dmg_.n() * V(85.0).add(roll_).n()) / 100.0))}).n()})); return V();
}

V Battle_teraBlastActive(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  return V(((!!move_.get(k_teraBlast).b() && !!user_.get(k_terastallized).b()) && (!move_.get(k_teraForms).b() || move_.get(k_teraForms).includes(user_.get(k_formId))))); return V();
}

V Battle_attacksPhysically(const V& self, const Args& a) {
  const V& user_ = a[0];
  return V(js::NN{Battle_stagedStat(self, {user_, s_atk}).n(), Battle_stagedStat(self, {user_, s_spa}).n()}.gt()); return V();
}

V Battle_teraBlastFor(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V out_ = V::rec().spread(move_).p(k_category, (Battle_attacksPhysically(self, {user_}).b() ? s_physical : move_.get(k_category)));
  if (move_.get(k_teraTarget).b()) { out_.put(k_target, move_.get(k_teraTarget)); }
  if ((user_.get(k_terastallized).is(s_Stellar) && !move_.get(k_teraStellarPlain).b())) {
    out_.put(k_power, V(100.0));
    out_.put(k_onHitEffects, V::arr().spread(move_.get(k_onHitEffects)).a(V::rec().p(k_type, s_stat).p(k_target, s_self).p(k_stats, V::rec().p(k_atk, V(-1.0)).p(k_spa, V(-1.0)))));
  }
  return out_; return V();
}

V Battle_asUsedBy(const V& self, const Args& a) {
  const V& user_ = a[0]; V move_ = a[1];
  const V own_ = js::opt(user_.get(k_hooks).get(k_moveOverrides), [&](const V& o2) { return o2.at(move_.get(k_id)); });
  if (own_.b()) { move_ = V::rec().spread(move_).spread(own_); }
  if (Battle_teraBlastActive(self, {user_, move_}).b()) { move_ = Battle_teraBlastFor(self, {user_, move_}); }
  const V tw_ = move_.get(k_targetWhen);
  if ((((tw_.b() && (!tw_.get(k_terrains).b() || Battle_terrainAt(self, {tw_.get(k_terrains), user_}).b())) && (!tw_.get(k_grounded).b() || Battle_isGrounded(self, {user_}).b())) && (!tw_.get(k_userTypes).b() || tw_.get(k_userTypes).some([&](const V& t_, const V&) -> bool { return user_.get(k_types).includes(t_); })))) { move_ = V::rec().spread(move_).p(k_target, tw_.get(k_target)); }
  const V wide_ = user_.get(k_hooks).get(k_spreadsTypes);
  if (((((wide_.b() && !move_.get(k_category).is(s_status)) && l_normal_any_foe_randomFoe().includes(move_.get(k_target))) && (Battle_foeSide(self, {user_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return (f_.b() && !f_.get(k_fainted).b()); }).len() > 1.0)) && wide_.includes(Battle_resolveMoveType(self, {user_, move_}).get(k_type)))) { move_ = V::rec().spread(move_).p(k_target, s_allAdjacentFoes).p(k_widened, V(true)); }
  const V by_ = Battle_heldOf(self, {user_}).oget(k_flagPower);
  if ((move_.get(k_flags).includes(s_contact) && (user_.get(k_hooks).get(k_noContact).b() || (by_.oget(k_noContact).b() && move_.get(k_flags).includes(by_.get(k_flag)))))) { move_ = V::rec().spread(move_).p(k_flags, move_.get(k_flags).filter([&](const V& f_, const V&) -> bool { return !f_.is(s_contact); })); }
  for (js::Iter it3(user_.get(k_hooks).get(k_addsFlags).nnV([&] { return V::arr({}); })); it3.next();) { const V x_ = it3.value();
    if (x_.get(k_types).includes(Battle_resolveMoveType(self, {user_, move_}).get(k_type))) {
      const V had_ = move_.get(k_flags);
      move_ = V::rec().spread(move_).p(k_flags, V::arr().spread(had_).spread(x_.get(k_flags).filter([&](const V& f_, const V&) -> bool { return !had_.includes(f_); })));
    }
  }
  for (js::Iter it4(user_.get(k_hooks).get(k_moveEffects).nnV([&] { return V::arr({}); })); it4.next();) { const V x_ = it4.value();
    if (Battle_moveMatches(self, {x_, move_, move_.get(k_type)}).b()) { move_ = V::rec().spread(move_).p(k_onHitEffects, V::arr().spread(move_.get(k_onHitEffects).nnV([&] { return V::arr({}); })).spread(x_.get(k_effects))); }
  }
  if (js::optB(user_.get(k_hooks).get(k_categoryByAttack), [&](const V& o5) { return o5.includes(move_.get(k_id)); })) { return V::rec().spread(move_).p(k_category, (Battle_attacksPhysically(self, {user_}).b() ? s_physical : s_special)); }
  return ((move_.get(k_categoryByAttack).b() && Battle_attacksPhysically(self, {user_}).b()) ? V::rec().spread(move_).p(k_category, s_physical) : move_); return V();
}

V Battle_rollHits(const V& self, const Args& a) {
  const V& mh_ = a[0]; const V& user_ = a[1]; const V& move_ = a[2];
  if (!mh_.b()) { return V::rec().p(k_count, V(1.0)).p(k_perHit, V(false)); }
  const V most_ = user_.oget(k_hooks).oget(k_multiHitMax); const bool dice_ = (!!user_.b() && !!Battle_heldOf(self, {user_}).oget(k_loadedDice).b()); const V link2_ = (!!most_.b() ? (most_.eqB(true) ? V(true) : (!!move_.b() ? Battle_moveMatches(self, {most_, move_, move_.get(k_type)}) : V(false))) : V(false));
  if ((mh_.get(k_perHitAccuracy).b() || mh_.get(k_hits).b())) {
    const V n_ = (mh_.get(k_perHitAccuracy).b() ? mh_.get(k_max).nnV([&] { return mh_.get(k_hits); }) : mh_.get(k_hits)).nn(V(1.0));
    return V::rec().p(k_count, ((dice_ && (n_.n() >= 10.0)) ? V((n_.n() - f_randInt({self.get(k_rng), V(0.0), V(6.0)}).n())) : n_)).p(k_perHit, V(((!!mh_.get(k_perHitAccuracy).b() && !dice_) && !link2_.b())));
  }
  const V lo_ = mh_.get(k_min).nn(V(2.0)); const V hi_ = mh_.get(k_max).nn(V(5.0));
  if (link2_.b()) { return V::rec().p(k_count, hi_).p(k_perHit, V(false)); }
  if ((lo_.eqN(2.0) && hi_.eqN(5.0))) {
    const V r_ = self.get(k_rng).get(k_next)({}); const double n_ = ((r_.n() < 0.35) ? 2.0 : ((r_.n() < 0.7) ? 3.0 : ((r_.n() < 0.85) ? 4.0 : 5.0)));
    return V::rec().p(k_count, ((dice_ && (n_ < 4.0)) ? V((5.0 - f_randInt({self.get(k_rng), V(0.0), V(1.0)}).n())) : V(n_))).p(k_perHit, V(false));
  }
  return V::rec().p(k_count, f_randInt({self.get(k_rng), lo_, hi_})).p(k_perHit, V(false)); return V();
}

V Battle_rollCrit(const V& self, const Args& a) {
  const V& baseStage_ = a[0]; const V& user_ = a[1]; const V& target_ = a[2]; const V& move_ = a[3]; const V type_ = a[4].isUndef() ? move_.oget(k_type).nn(s_) : a[4];
  if ((target_.b() && Battle_defHooks(self, {user_, target_}).get(k_critImmune).b())) { return V(false); }
  if ((target_.b() && V::arr().spread(self.get(k_sides).at(target_.get(k_side)).get(k_conditions).keys()).some([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_blocksCrits).b(); }))) { return V(false); }
  if ((target_.b() && Battle_defHooks(self, {user_, target_}).get(k_takesCrits).b())) { return V(true); }
  if ((user_.oget(k_hooks).oget(k_quickDrawCrit).b() && user_.get(k_quickDrawTurn).eq(self.get(k_turn)))) { return V(true); }
  V stage_ = baseStage_.add(user_.oget(k_hooks).oget(k_critStage).nn(V(0.0))).add((user_.b() ? Battle_heldOf(self, {user_}).oget(k_critStage).nn(V(0.0)) : V(0.0)));
  for (js::Iter it1(user_.oget(k_volatiles).nnV([&] { return V::arr({}); })); it1.next();) { const V v_ = it1.at(0);
    const V vd_ = self.get(k_data).get(k_volatiles).mGet(v_); const V it_ = vd_.oget(k_critStageIfTypes);
    stage_ = stage_.add(((it_.b() && user_.get(k_critTyped).has(v_)) ? it_.get(k_stage) : vd_.oget(k_critStage).nn(V(0.0))));
    if ((vd_.oget(k_hyper).b() && type_.eq(self.get(k_data).get(k_typechart).get(k_shadow).oget(k_type)))) { stage_ = stage_.add(vd_.get(k_hyper).get(k_critStage)); }
  }
  if (user_.b()) {
    for (js::Iter it2(Battle_ownSide(self, {user_}).get(k_active)); it2.next();) { const V a_ = it2.value();
      if ((a_.b() && !a_.get(k_fainted).b())) { stage_ = stage_.add(a_.get(k_hooks).get(k_sideCritStage).nn(V(0.0))); }
    }
  }
  if ((target_.b() && user_.b())) {
    double best_ = 0.0;
    for (js::Iter it3(user_.get(k_hooks).get(k_critStageByTargetHp).nnV([&] { return V::arr({}); })); it3.next();) { const V t_ = it3.value();
      if ((target_.get(k_hp).n() < (target_.get(k_maxHp).n() * t_.get(k_below).n()))) { best_ = js::maxOf({best_, t_.get(k_stage).n()}); }
    }
    stage_ = stage_.add(V(best_));
  }
  if (target_.b()) {
    stage_ = stage_.add(Battle_defHooks(self, {user_, target_}).get(k_critStageAgainst).nn(V(0.0)));
    for (js::Iter it4(Battle_fieldParts(self, {})); it4.next();) { const V p2_ = it4.value();
      const V ca_ = p2_.get(k_mods).get(k_critStageAgainstLastMove);
      if (((ca_.b() && target_.get(k_lastMoveId).b()) && ca_.get(k_moves).includes(target_.get(k_lastMoveId)))) { stage_ = stage_.add(ca_.get(k_stage)); }
    }
    if (user_.b()) {
      for (js::Iter it5(Battle_fieldParts(self, {})); it5.next();) { const V p2_ = it5.value();
        if ((p2_.get(k_mods).get(k_critStageIfFaster).b() && js::NN{Battle_stat(self, {user_, s_spe, s_all}).n(), Battle_stat(self, {target_, s_spe, s_all}).n()}.gt())) { stage_ = stage_.add(p2_.get(k_mods).get(k_critStageIfFaster)); }
      }
    }
    if ((user_.b() && Battle_fieldParts(self, {}).some([&](const V& p2_, const V&) -> bool { return p2_.get(k_mods).get(k_critStageFromAccEva).b(); }))) { stage_ = stage_.add(V((((js::maxOf({0.0, user_.get(k_boosts).get(k_acc).n()}) + js::maxOf({0.0, user_.get(k_boosts).get(k_eva).n()})) + js::maxOf({0.0, -target_.get(k_boosts).get(k_acc).n()})) + js::maxOf({0.0, -target_.get(k_boosts).get(k_eva).n()})))); }
  }
  if ((target_.oget(k_status).b() && js::optB(user_.oget(k_hooks).oget(k_alwaysCritAgainst), [&](const V& o6) { return o6.includes(target_.get(k_status)); }))) { stage_ = V(3.0); }
  if (((user_.b() && move_.oget(k_critWhen).b()) && Battle_condOk(self, {user_, move_.get(k_critWhen)}).b())) { return V(true); }
  const V ac_ = user_.oget(k_hooks).oget(k_alwaysCrit);
  if ((ac_.b() && (ac_.eqB(true) || (Battle_condOk(self, {user_, ac_}).b() && (!move_.b() || Battle_moveMatches(self, {ac_, move_, type_}).b()))))) { stage_ = V(3.0); }
  if (target_.b()) {
    for (js::Iter it7(user_.oget(k_hooks).oget(k_alwaysCritAgainstStages).nnV([&] { return V::rec(); }), js::Iter::Props); it7.next();) { const V k_ = it7.at(0); const V n_ = it7.at(1);
      if ((target_.get(k_boosts).at(k_).n() <= n_.n())) { stage_ = V(3.0); }
    }
  }
  const double p_ = ((stage_.n() <= 0.0) ? (1.0 / 24.0) : (stage_.eqN(1.0) ? (1.0 / 8.0) : (stage_.eqN(2.0) ? (1.0 / 2.0) : 1.0)));
  return f_chance({self.get(k_rng), V(p_)}); return V();
}

V Battle_sureToHit(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const bool ohko_ = move_.oget(k_fixedDamage).oget(k_kind).is(s_ohko);
  return Battle_aimedBy(self, {user_, target_}).orV([&] { return V(self.get(k_pursued).eq(target_)); }).orV([&] { return Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(((d_.get(k_sureHitAgainst).eqB(true) && !(ohko_ && d_.get(k_exceptOhko).b())) || ((!!move_.b() && !!d_.get(k_vulnerableToFlag).oget(k_sureHit).b()) && move_.get(k_flags).includes(d_.get(k_vulnerableToFlag).get(k_flag))))); })}); }).orV([&] { return V(!!user_.get(k_hooks).get(k_noGuard).b()); }).orV([&] { return V(!!target_.get(k_hooks).get(k_noGuard).b()); }).orV([&] { return V(!!user_.get(k_hooks).get(k_sureHit).b()); }).orV([&] { return V(!!js::optB(move_.oget(k_sureHitForTypes), [&](const V& o1) { return o1.some([&](const V& t_, const V&) -> bool { return user_.get(k_types).includes(t_); }); })); }); return V();
}

V Battle_accuracyCheck(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; V accuracy_ = a[2]; const V& move_ = a[3]; const V laterHit_ = a[4].isUndef() ? V(false) : a[4];
  const V wa_ = move_.oget(k_weatherAccuracy); const V w_ = Battle_weatherAt(self, {target_, user_});
  if (((wa_.b() && w_.b()) && wa_.hasKey(w_))) { accuracy_ = wa_.at(w_); }
  if (accuracy_.isNull()) { return V(true); }
  if (Battle_sureToHit(self, {user_, target_, move_}).b()) { return V(true); }
  const V tHooks_ = Battle_defHooks(self, {user_, target_}); const V iae_ = user_.get(k_hooks).get(k_ignoresAccEvaStages);
  const bool flat_ = (!!iae_.b() && !js::optB(iae_.get(k_unlessTargetAbilities), [&](const V& o1) { return o1.includes(target_.get(k_ability)); }));
  V eva_ = (((flat_ || user_.get(k_hooks).get(k_unaware).b()) || move_.oget(k_ignoresTargetBoosts).b()) ? V(0.0) : target_.get(k_boosts).get(k_eva));
  if ((user_.get(k_hooks).get(k_ignoresEvasion).b() || ((eva_.n() > 0.0) && Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_ignoresEvasion).b()); })}).b()))) { eva_ = V(0.0); }
  const V own_ = ((flat_ || tHooks_.get(k_unaware).b()) ? V(0.0) : user_.get(k_boosts).get(k_acc));
  if (((move_.oget(k_category).is(s_status) && !tHooks_.get(k_statusMoveAccuracy).isUndef()) && !target_.eq(user_))) { accuracy_ = V(js::minOf({accuracy_.n(), tHooks_.get(k_statusMoveAccuracy).n()})); }
  V chain_ = c_ONE();
  const auto by_ = [&](const Args& a) -> V { const V& m_ = a[0]; if ((!m_.isUndef() && !m_.eqN(1.0))) { chain_ = f_link({chain_, m_}); } return V(); };
  for (js::Iter it3(Battle_activePseudo(self, {})); it3.next();) { const V id_ = it3.value();
    by_({self.get(k_data).get(k_pseudo).mGet(id_).oget(k_accuracyMultiplier)});
  }
  by_({Battle_fieldMods(self, {}).get(k_accuracyMultiplier)});
  if (move_.b()) {
    for (js::Iter it4(user_.get(k_hooks).get(k_accuracy).nnV([&] { return V::arr({}); })); it4.next();) { const V a_ = it4.value();
      if (Battle_moveMatches(self, {a_, move_, move_.get(k_type)}).b()) { by_({a_.get(k_multiplier)}); }
    }
  }
  by_({Battle_allyOf(self, {user_}).oget(k_hooks).oget(k_allyAccuracy)});
  for (js::Iter it5(tHooks_.get(k_evasion).nnV([&] { return V::arr({}); })); it5.next();) { const V e_ = it5.value();
    if (Battle_condOk(self, {target_, e_}).b()) { by_({e_.get(k_multiplier)}); }
  }
  by_({Battle_heldOf(self, {user_}).oget(k_accuracyMultiplier)});
  if ((!target_.eq(user_) && !Battle_stillToMove(self, {target_}).b())) { by_({Battle_heldOf(self, {user_}).oget(k_accuracyIfMovingLast)}); }
  by_({Battle_heldOf(self, {target_}).oget(k_evasionMultiplier)});
  V acc_;
  if (laterHit_.b()) { acc_ = f_applyChain({V(std::floor(js::NN{js::NN{accuracy_.n(), Battle_accStageMult(self, {own_}).n()}.mul(), Battle_accStageMult(self, {eva_}).n()}.div())), chain_}); } else {
    const double n_ = js::maxOf({-6.0, js::minOf({6.0, (own_.n() - eva_.n())})});
    acc_ = f_applyChain({accuracy_, chain_});
    acc_ = ((n_ >= 0.0) ? f_tr({V(((acc_.n() * (3.0 + n_)) / 3.0))}) : f_tr({V(((acc_.n() * 3.0) / (3.0 - n_)))}));
  }
  for (js::Iter it6(V::arr().spread(user_.get(k_volatiles))); it6.next();) { const V v_ = it6.at(0);
    const V nm_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_nextAccuracyMultiplier);
    if (nm_.b()) {
      acc_ = f_modify({acc_, nm_});
      user_.get(k_volatiles).del(v_);
      user_.get(k_volatileSource).del(v_);
    }
  }
  return V(js::NN{(self.get(k_rng).get(k_next)({}).n() * 100.0), acc_.n()}.lt()); return V();
}

V Battle_weightOf(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& by_ = a[1];
  const V sp_ = c_.get(k_species);
  double m_ = js::NN{js::nnN(Battle_defHooks(self, {by_, c_}).get(k_weightMultiplier), 1.0), js::nnN(Battle_heldOf(self, {c_}).oget(k_weightMultiplier), 1.0)}.mul();
  for (js::Iter it1(c_.get(k_volatiles)); it1.next();) { const V v_ = it1.at(0);
    m_ = m_ * js::nnN(self.get(k_data).get(k_volatiles).mGet(v_).oget(k_weightMultiplier), 1.0);
  }
  for (js::Iter it2(Battle_fieldParts(self, {})); it2.next();) { const V p_ = it2.value();
    m_ = m_ * js::nnN(p_.get(k_mods).get(k_weightMultiplier), 1.0);
  }
  const V kg_ = sp_.get(k_weightKg).orV([&] { return (!sp_.get(k_baseDexId).none() ? self.get(k_data).get(k_species).mGet(js::toStr(sp_.get(k_baseDexId))) : V()).oget(k_weightKg); }).orV([&] { return V(1.0); });
  return V(js::maxOf({1.0, std::floor((js::maxOf({1.0, (js::round((kg_.n() * 10.0)) - c_.get(k_weightLost).n())}) * m_))})); return V();
}

V Battle_basePowerFor(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const V o_ = Battle_powerOf(self, {user_, target_, move_});
  return V::arr().spread(o_.get(k_mods)).spread(o_.get(k_damageMods)).reduce([&](const V& p_, const V& m_, const V&) -> V { return f_modify({p_, m_}); }, o_.get(k_power)); return V();
}

V Battle_powerOf(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const V mods_ = V::arr({}); const V damageMods_ = V::arr({});
  V p_ = Battle_variableBase(self, {user_, target_, move_});
  if ((move_.get(k_combo).b() && self.get(k_activeCombo).oget(k_user).eq(user_))) { p_ = self.get(k_activeCombo).get(k_power); }
  if (move_.get(k_powerPerBoost).b()) { p_ = p_.add(V(js::NN{move_.get(k_powerPerBoost).n(), js::objValues(user_.get(k_boosts)).reduce([&](const V& n_, const V& v_, const V&) -> V { return n_.add(V(js::maxOf({0.0, v_.n()}))); }, V(0.0)).n()}.mul())); }
  if (move_.get(k_stockpilePower).b()) { p_ = V((move_.get(k_stockpilePower).n() * user_.get(k_stockpile).n())); }
  const V fp_ = user_.get(k_hooks).get(k_friendshipPower);
  if (fp_.b()) { p_ = V(std::floor(js::NN{js::minOf({fp_.get(k_max).n(), f_friendshipOf({user_.get(k_ref)}).n()}), ((move_.get(k_multiHit).b() && !move_.get(k_multiHit).get(k_hits).b()) ? fp_.get(k_multiHitPart).n() : 1.0)}.mul())); }
  if (Battle_typeFromField(self, {user_, move_}).b()) { p_ = V(p_.n() * js::nnN(move_.get(k_typeByField).get(k_powerMultiplier), 1.0)); }
  if (self.get(k_calledBoost).b()) { mods_.push({self.get(k_calledBoost)}); }
  if ((move_.get(k_chainsWithAllies).b() && self.get(k_chained).has(user_))) { p_ = V(p_.n() * 2.0); }
  if ((move_.get(k_powerChance).b() && !self.get(k_chanceBoost).eqN(1.0))) { mods_.push({self.get(k_chanceBoost)}); }
  if (((move_.get(k_powerIfPrecededBy).b() && self.get(k_precedingMove).oget(k_turn).eq(self.get(k_turn))) && move_.get(k_powerIfPrecededBy).get(k_moves).includes(self.get(k_precedingMove).get(k_id)))) { mods_.push({move_.get(k_powerIfPrecededBy).get(k_multiplier)}); }
  if ((move_.get(k_hitsSwitchingTarget).eqB(true) && self.get(k_pursued).eq(target_))) { p_ = V(p_.n() * 2.0); }
  if (move_.get(k_flingsItem).b()) { p_ = Battle_usableItem(self, {user_}).oget(k_fling).oget(k_power).nnV([&] { return p_; }); }
  if (move_.get(k_naturalGift).b()) { p_ = Battle_usableItem(self, {user_}).oget(k_naturalGift).oget(k_power).nnV([&] { return p_; }); }
  for (js::Iter it1(target_.get(k_volatiles), js::Iter::Keys); it1.next();) { const V v_ = it1.value();
    const V vf_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_vulnerableToFlag);
    if ((vf_.oget(k_powerMultiplier).b() && move_.get(k_flags).includes(vf_.get(k_flag)))) { damageMods_.push({vf_.get(k_powerMultiplier)}); }
  }
  const V lt_ = move_.get(k_lockTurns);
  if (lt_.oget(k_doublesEachTurn).b()) {
    p_ = V(p_.n() * std::pow(2.0, (user_.get(k_locked).oget(k_moveId).eq(move_.get(k_id)) ? js::nnN(user_.get(k_locked).get(k_hits), 0.0) : 0.0)));
    if ((lt_.get(k_doubledByVolatile).b() && user_.get(k_volatiles).has(lt_.get(k_doubledByVolatile)))) { p_ = V(p_.n() * 2.0); }
  }
  if ((move_.get(k_randomPower).b() && !self.get(k_rolledPower).oget(k_power).isUndef())) { p_ = self.get(k_rolledPower).get(k_power); }
  if (move_.get(k_powerPerFaintedAlly).b()) { p_ = p_.add(V(js::NN{move_.get(k_powerPerFaintedAlly).n(), js::minOf({js::nnN(move_.get(k_maxFaintedAllies), 100.0), Battle_comrades(self, {user_}).filter([&](const V& m_, const V&) -> bool { return m_.get(k_fainted).b(); }).len()})}.mul())); }
  if (move_.get(k_powerPerFaintedFoe).b()) { p_ = p_.add(V(js::NN{move_.get(k_powerPerFaintedFoe).n(), Battle_foeSide(self, {user_}).get(k_party).filter([&](const V& m_, const V&) -> bool { return m_.get(k_fainted).b(); }).len()}.mul())); }
  if (move_.get(k_powerPerTimesHit).b()) { p_ = V(js::minOf({move_.get(k_powerPerTimesHit).get(k_max).n(), p_.add(V((move_.get(k_powerPerTimesHit).get(k_step).n() * user_.get(k_timesHit).n()))).n()})); }
  const V cp_ = move_.get(k_consecutivePower);
  if (cp_.b()) { p_ = V(js::minOf({cp_.get(k_max).n(), (p_.n() * std::pow(cp_.get(k_multiplier).n(), (Battle_streakGoesOn(self, {user_, move_}).b() ? user_.get(k_moveStreak).get(k_n).n() : 0.0)))})); }
  if (move_.get(k_fieldStreakPower).b()) {
    const V st_ = self.get(k_moveTurnStreaks).mGet(move_.get(k_id));
    if ((st_.b() && st_.get(k_turn).eq(self.get(k_turn)))) { p_ = V(p_.n() * st_.get(k_n).n()); }
  }
  for (js::Iter it2(move_.get(k_powerBoost).nnV([&] { return V::arr({}); })); it2.next();) { const V pb_ = it2.value();
    if (!Battle_boostApplies(self, {user_, target_, move_, pb_}).b()) { continue; }
    if (pb_.get(k_as).is(s_base)) { p_ = V(p_.n() * pb_.get(k_multiplier).n()); } else { (pb_.get(k_as).is(s_damage) ? damageMods_ : mods_).push({pb_.get(k_multiplier)}); }
  }
  return V::rec().p(k_power, V(std::floor(p_.n()))).p(k_mods, mods_).p(k_damageMods, damageMods_); return V();
}

V Battle_boostApplies(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& pb_ = a[3];
  const auto st_ = [&](const Args& a) -> V { const V& c_ = a[0]; return (pb_.get(k_statuses).b() ? V(pb_.get(k_statuses).some([&](const V& s_, const V&) -> bool { return Battle_hasStatus(self, {c_, s_}).b(); })) : (!!c_.get(k_status).b() ? V(true) : Battle_asleep(self, {c_}))); };
  { static const js::Cases cases1{"targetStatus", "userStatus", "targetBelowHalf", "userNoItem", "targetHasItem", "userHitByTarget", "targetMoved", "targetNotMoved", "targetDamaged", "targetInvulnerable", "weather", "allyFaintedLastTurn", "userLoweredThisTurn", "userFailedLastTurn", "canSteal", "pseudo", "terrain", "superEffective"};
    const V on2 = pb_.get(k_when);
    switch (cases1.of(on2)) {
      case 0: {
        return st_({target_});
      }
      case 1: {
        return st_({user_});
      }
      case 2: {
        return V(((target_.get(k_hp).n() * 2.0) <= target_.get(k_maxHp).n()));
      }
      case 3: {
        return V(!user_.get(k_item).b());
      }
      case 4: {
        return Battle_itemRemovable(self, {target_});
      }
      case 5: {
        return V(user_.get(k_hitBy).has(target_));
      }
      case 6: {
        return target_.get(k_movedThisTurn);
      }
      case 7: {
        return V(!target_.get(k_movedThisTurn).b());
      }
      case 8: {
        return target_.get(k_damagedThisTurn);
      }
      case 9: {
        {
          const V at_ = Battle_hiddenIn(self, {target_});
          return V((!!at_.b() && (!pb_.get(k_tags).b() || pb_.get(k_tags).includes(at_))));
        }
      }
      case 10: {
        {
          const V w_ = Battle_weatherAt(self, {user_, user_});
          return V((!!w_.b() && (!pb_.get(k_weathers).b() || pb_.get(k_weathers).includes(w_))));
        }
      }
      case 11: {
        {
          const V n_ = self.get(k_sides).at(user_.get(k_side)).get(k_lastFaintTurn);
          return V(((n_.n() >= 0.0) && n_.eqN((self.get(k_turn).n() - 1.0))));
        }
      }
      case 12: {
        return V(user_.get(k_loweredTurn).eq(Battle_thisTurn(self, {})));
      }
      case 13: {
        return V(((user_.get(k_failedTurn).n() >= 0.0) && user_.get(k_failedTurn).eqN((self.get(k_turn).n() - 1.0))));
      }
      case 14: {
        return (!user_.get(k_item).b() ? Battle_itemRemovable(self, {target_, user_}) : V(false)).andV([&] { return V(!target_.get(k_hooks).get(k_stickyHold).b()); });
      }
      case 15: {
        return V(Battle_activePseudo(self, {}).some([&](const V& id_, const V&) -> bool { return !!js::optB(pb_.get(k_pseudo), [&](const V& o3) { return o3.includes(id_); }); }));
      }
      case 16: {
        return Battle_terrainAt(self, {pb_.get(k_terrains).nnV([&] { return V::arr({}); }), user_}).andV([&] { return (!pb_.get(k_grounded).b() ? V(true) : Battle_isGrounded(self, {(pb_.get(k_grounded).is(s_user) ? user_ : target_)})); });
      }
      case 17: {
        return V((Battle_effectiveness(self, {Battle_resolveMoveType(self, {user_, move_}).get(k_type), target_, user_, move_}).n() > 1.0));
      }
    } } return V();
}

V Battle_variableBase(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const V vp_ = move_.get(k_variablePower);
  if (!vp_.b()) { return move_.get(k_power); }
  { static const js::Cases cases1{"targetWeight", "weightRatio", "userHpLow", "targetHpHigh", "targetBoosts", "ppLeft", "friendship", "unfriendship", "userHpHigh", "slowerIsStronger", "fasterIsStronger"};
    const V on2 = vp_.get(k_kind);
    switch (cases1.of(on2)) {
      case 0: {
        {
          const V w_ = Battle_weightOf(self, {target_, user_});
          return ((w_.n() < 100.0) ? V(20.0) : ((w_.n() < 250.0) ? V(40.0) : ((w_.n() < 500.0) ? V(60.0) : ((w_.n() < 1000.0) ? V(80.0) : ((w_.n() < 2000.0) ? V(100.0) : V(120.0))))));
        }
      }
      case 1: {
        {
          V w_ = Battle_weightOf(self, {user_});
          const V than_ = Battle_weightOf(self, {target_, user_});
          for (js::Iter it3(Battle_fieldParts(self, {})); it3.next();) { const V p_ = it3.value();
            w_ = V(w_.n() * js::nnN(p_.get(k_mods).get(k_weightRatioMultiplier), 1.0));
          }
          return ((w_.n() >= (than_.n() * 5.0)) ? V(120.0) : ((w_.n() >= (than_.n() * 4.0)) ? V(100.0) : ((w_.n() >= (than_.n() * 3.0)) ? V(80.0) : ((w_.n() >= (than_.n() * 2.0)) ? V(60.0) : V(40.0)))));
        }
      }
      case 2: {
        {
          const double p_ = std::floor(((48.0 * user_.get(k_hp).n()) / user_.get(k_maxHp).n()));
          return ((p_ <= 1.0) ? V(200.0) : ((p_ <= 4.0) ? V(150.0) : ((p_ <= 9.0) ? V(100.0) : ((p_ <= 16.0) ? V(80.0) : ((p_ <= 32.0) ? V(40.0) : V(20.0))))));
        }
      }
      case 3: {
        return V(js::maxOf({1.0, std::floor((std::floor((((js::nnN(vp_.get(k_max), 120.0) * (100.0 * std::floor(((target_.get(k_hp).n() * c_ONE().n()) / target_.get(k_maxHp).n())))) + 2047.0) / c_ONE().n())) / 100.0))}));
      }
      case 4: {
        return V(js::minOf({js::nnN(vp_.get(k_max), 200.0), (60.0 + (20.0 * js::objValues(target_.get(k_boosts)).reduce([&](const V& n_, const V& b_, const V&) -> V { return n_.add(V(js::maxOf({0.0, b_.n()}))); }, V(0.0)).n()))}));
      }
      case 5: {
        {
          const V by_ = self.get(k_calledBy); const V id_ = (((by_.b() && by_.get(k_user).eq(user_)) && !by_.get(k_encored).b()) ? by_.get(k_move).get(k_id) : move_.get(k_id));
          const V pp_ = user_.get(k_ref).get(k_moves).find([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(id_); }).oget(k_pp).nn(V(4.0));
          return ((pp_.n() >= 4.0) ? V(40.0) : (pp_.eqN(3.0) ? V(50.0) : (pp_.eqN(2.0) ? V(60.0) : (pp_.eqN(1.0) ? V(80.0) : V(200.0)))));
        }
      }
      case 6: {
        return V(js::maxOf({1.0, std::floor(((f_friendshipOf({user_.get(k_ref)}).n() * 10.0) / 25.0))}));
      }
      case 7: {
        return V(js::maxOf({1.0, std::floor((((255.0 - f_friendshipOf({user_.get(k_ref)}).n()) * 10.0) / 25.0))}));
      }
      case 8: {
        return V(js::maxOf({1.0, std::floor(((js::nnN(vp_.get(k_max), 150.0) * user_.get(k_hp).n()) / user_.get(k_maxHp).n()))}));
      }
      case 9: {
        return V(js::minOf({150.0, (std::floor(js::NN{(25.0 * Battle_speed(self, {target_}).n()), js::maxOf({1.0, Battle_speed(self, {user_}).n()})}.div()) + 1.0)}));
      }
      case 10: {
        {
          const V ts_ = Battle_speed(self, {target_});
          const double r_ = ((ts_.n() > 0.0) ? (Battle_speed(self, {user_}).n() / ts_.n()) : 0.0);
          return ((r_ >= 4.0) ? V(150.0) : ((r_ >= 3.0) ? V(120.0) : ((r_ >= 2.0) ? V(80.0) : ((r_ >= 1.0) ? V(60.0) : V(40.0)))));
        }
      }
    } }
  return move_.get(k_power); return V();
}

V Battle_fixedDamageFor(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const V fd_ = move_.get(k_fixedDamage);
  if (!fd_.b()) { return V::null(); }
  { static const js::Cases cases1{"userLevel", "levelRandom", "targetHpFraction", "amount", "hpDifference", "userHp", "counter", "ohko"};
    const V on2 = fd_.get(k_kind);
    switch (cases1.of(on2)) {
      case 0: {
        return V(std::floor((user_.get(k_ref).get(k_level).n() * js::nnN(fd_.get(k_value), 1.0))));
      }
      case 1: {
        return V(js::maxOf({1.0, std::floor(((user_.get(k_ref).get(k_level).n() * js::nnN(self.get(k_levelRoll), 100.0)) / 100.0))}));
      }
      case 2: {
        return V(js::maxOf({1.0, std::floor((target_.get(k_hp).n() * js::nnN(fd_.get(k_value), 0.5)))}));
      }
      case 3: {
        return fd_.get(k_value).nn(V(0.0));
      }
      case 4: {
        return ((target_.get(k_hp).n() > user_.get(k_hp).n()) ? V((target_.get(k_hp).n() - user_.get(k_hp).n())) : V::null());
      }
      case 5: {
        return user_.get(k_hp);
      }
      case 6: {
        {
          const V h_ = Battle_counterRecord(self, {user_, move_});
          return (h_.b() ? V(js::maxOf({1.0, std::floor((h_.get(k_amount).n() * js::nnN(fd_.get(k_value), 1.0)))})) : V::null());
        }
      }
      case 7: {
        return (((target_.get(k_ref).get(k_level).n() > user_.get(k_ref).get(k_level).n()) || js::optB(fd_.get(k_immuneTypes), [&](const V& o3) { return o3.some([&](const V& t_, const V&) -> bool { return target_.get(k_types).includes(t_); }); })) ? V::null() : target_.get(k_maxHp));
      }
    } }
  return V::null(); return V();
}
}  // namespace gen
}  // namespace ashveil
