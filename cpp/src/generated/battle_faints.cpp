// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_applyDamage(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& amount_ = a[1]; const V opts_ = a[2].isUndef() ? V::rec() : a[2];
  if (((amount_.n() <= 0.0) || target_.get(k_fainted).b())) { return V(0.0); }
  if ((opts_.get(k_indirect).b() && target_.get(k_hooks).get(k_magicGuard).b())) { return V(0.0); }
  const bool byMove_ = (!!opts_.get(k_selfHit).b() || (!!opts_.get(k_source).b() && !opts_.get(k_indirect).b()));
  const V decoy_ = target_.get(k_hooks).get(k_decoy);
  if ((byMove_ && (opts_.get(k_selfHit).b() ? ((!!decoy_.b() && !target_.get(k_decoyUsed).b()) && !decoy_.get(k_category).b()) : Battle_decoyHolds(self, {opts_.get(k_source), target_, opts_.get(k_category)}).b()))) {
    target_.put(k_decoyUsed, target_.set(k_decoyBreaking, V(true)));
    Battle_msg(self, {target_.get(k_hooks).get(k_decoy).get(k_message).replaceAll(s_name, target_.get(k_name))});
    return V(0.0);
  }
  double amt_ = js::minOf({std::floor(amount_.n()), target_.get(k_hp).n()});
  if ((((byMove_ && (amt_ >= target_.get(k_hp).n())) && target_.get(k_hp).eq(target_.get(k_maxHp))) && Battle_defHooks(self, {opts_.get(k_source), target_}).get(k_sturdy).b())) {
    amt_ = (target_.get(k_hp).n() - 1.0);
    const V sm_ = Battle_defHooks(self, {opts_.get(k_source), target_}).get(k_sturdyMessage);
    Battle_msg(self, {(sm_.b() ? sm_.replaceAll(s_name, target_.get(k_name)) : js::cat({"[", Battle_hookName(self, {target_, s_sturdy}), "] ", target_.get(k_name), " endured the hit!"}))});
  }
  if (((byMove_ && (amt_ >= target_.get(k_hp).n())) && Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_endure).b()); })}).b())) {
    amt_ = (target_.get(k_hp).n() - 1.0);
    Battle_msg(self, {js::cat({target_.get(k_name), " endured the hit!"})});
  }
  const V once_ = (((byMove_ && !target_.get(k_enduredOnce).b()) && (amt_ >= target_.get(k_hp).n())) ? Battle_defHooks(self, {opts_.get(k_source), target_}).get(k_enduresOnce) : V());
  if (once_.b()) {
    amt_ = (target_.get(k_hp).n() - 1.0);
    target_.put(k_enduredOnce, V(true));
    Battle_msg(self, {once_.get(k_message).replaceAll(s_name, target_.get(k_name))});
  }
  const V held_ = (Battle_heldOf(self, {target_}).b() ? self.get(k_data).get(k_items).mGet(target_.get(k_item)) : V());
  if (((((byMove_ && (amt_ >= target_.get(k_hp).n())) && target_.get(k_hp).eq(target_.get(k_maxHp))) && held_.b()) && Battle_heldOf(self, {target_}).oget(k_surviveAtFullHp).b())) {
    amt_ = (target_.get(k_hp).n() - 1.0);
    target_.put(k_item, V::null());
    Battle_msg(self, {js::cat({target_.get(k_name), " hung on using its ", held_.get(k_name), "!"})});
  }
  const V sc_ = (held_.b() ? Battle_heldOf(self, {target_}).oget(k_surviveChance) : V());
  if ((((sc_.b() && byMove_) && (amt_ >= target_.get(k_hp).n())) && f_chance({self.get(k_rng), V((sc_.n() / 100.0))}).b())) {
    amt_ = (target_.get(k_hp).n() - 1.0);
    Battle_msg(self, {js::cat({target_.get(k_name), " hung on using its ", held_.get(k_name), "!"})});
  }
  if ((amt_ > 0.0)) {
    target_.put(k_damagedThisTurn, V(true));
    if ((opts_.get(k_source).b() && !opts_.get(k_indirect).b())) { target_.get(k_hitBy).add1(opts_.get(k_source)); }
    if ((((target_.get(k_stored).b() && opts_.get(k_source).b()) && !opts_.get(k_indirect).b()) && !opts_.get(k_source).eq(target_))) {
      target_.get(k_stored).upd(k_damage, [&](const V& old1) { return old1.add(V(amt_)); });
      target_.get(k_stored).put(k_from, opts_.get(k_source));
    }
    if ((((opts_.get(k_source).b() && !opts_.get(k_indirect).b()) && opts_.get(k_category).b()) && !opts_.get(k_source).get(k_side).eq(target_.get(k_side)))) {
      const V cat_ = opts_.get(k_category);
      if ((!target_.get(k_sprung).b() && Battle_hasVolatileWith(self, {target_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!js::optB(d_.get(k_springsOnHit).oget(k_categories), [&](const V& o2) { return o2.includes(cat_); })); })}).b())) {
        target_.put(k_sprung, V(true));
        const V q_ = self.get(k_turnQueue); const double at_ = (q_.b() ? q_.findIndex([&](const V& x_, const V& i_) -> bool { return ((i_.n() > self.get(k_turnPos).n()) && x_.get(k_c).eq(target_)); }) : -1.0);
        if ((q_.b() && (at_ >= 0.0))) { Battle_actNext(self, {q_.at(at_)}); }
      }
    }
  }
  if ((target_.get(k_shields).n() > 0.0)) {
    const V eff_ = Battle_breakEffect(self, {target_});
    const double floorHp_ = js::round(js::NN{target_.get(k_maxHp).n(), f_frac({eff_.oget(k_threshold).nn(V(0.0))}).n()}.mul());
    if (((target_.get(k_hp).n() - amt_) <= floorHp_)) {
      const double removed_ = js::maxOf({0.0, (target_.get(k_hp).n() - floorHp_)});
      Battle_breakShield(self, {target_, eff_});
      return V(removed_);
    }
  }
  const V before_ = target_.get(k_hp);
  target_.put(k_hp, V((target_.get(k_hp).n() - amt_)));
  const double dealt_ = (before_.n() - target_.get(k_hp).n());
  const bool struck_ = ((!!opts_.get(k_source).b() && !opts_.get(k_indirect).b()) && !opts_.get(k_source).eq(target_));
  if (target_.get(k_fainted).b()) { Battle_goDown(self, {target_, (struck_ ? opts_.get(k_source) : V())}); } else { Battle_checkThreshold(self, {target_}); }
  return V(dealt_); return V();
}

V Battle_breakEffect(const V& self, const Args& a) {
  const V& c_ = a[0];
  return js::opt(c_.get(k_boss).oget(k_onBreak), [&](const V& o1) { return o1.at(js::toStr(c_.get(k_shields))); }).nnV([&] { return c_.get(k_boss).oget(k_onBreak).oat(s__4); }); return V();
}

V Battle_breakShield(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& eff_ = a[1];
  c_.put(k_hp, c_.get(k_maxHp));
  c_.inc(k_shields, -1.0);
  Battle_msg(self, {js::cat({c_.get(k_name), "'s shield shattered! (", c_.get(k_shields), " left)"})});
  if (eff_.b()) { Battle_applyBossEffect(self, {c_, eff_}); }
  const V h_ = c_.get(k_boss).oget(k_helpers);
  if ((h_.b() && (((c_.get(k_nextCall).b() || c_.get(k_helpersCame).b()) || h_.get(k_from).isUndef()) || (h_.get(k_from).isNum() && (c_.get(k_shields).n() <= h_.get(k_from).n()))))) { self.get(k_callers).push({V::rec().p(k_c, c_).p(k_counts, V(true))}); }
  if (!c_.get(k_fainted).b()) { Battle_checkThreshold(self, {c_}); } return V();
}

V Battle_bossImmune(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& move_ = a[1];
  if (!js::optB(target_.get(k_boss).oget(k_immunities).oget(k_moves), [&](const V& o1) { return o1.includes(move_.get(k_id)); })) { return V(false); }
  Battle_fail(self, {js::cat({target_.get(k_name), " resisted the attack!"})});
  return V(true); return V();
}

V Battle_bossSideChange(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& ch_ = a[1];
  const V hz_ = self.get(k_data).get(k_hazards).mGet(ch_.get(k_id));
  if (hz_.b()) {
    const V cur_ = side_.get(k_hazards).mGet(ch_.get(k_id)).nn(V(0.0));
    side_.get(k_hazards).mSet(ch_.get(k_id), V(js::minOf({hz_.get(k_maxLayers).n(), cur_.add(ch_.get(k_layers).nn(V(1.0))).n()})));
    Battle_msg(self, {js::cat({hz_.get(k_name), " surrounded ", (side_.get(k_id).eqN(0.0) ? s_your : s_the_opposing), " side!"})});
    return V();
  }
  const V sc_ = self.get(k_data).get(k_sideConditions).mGet(ch_.get(k_id));
  if (!sc_.b()) { return V(); }
  side_.get(k_conditions).mSet(ch_.get(k_id), ch_.get(k_turns).nnV([&] { return sc_.get(k_defaultTurns); }));
  Battle_msg(self, {js::cat({sc_.get(k_name), " took hold on ", (side_.get(k_id).eqN(0.0) ? s_your : s_the_opposing), " side!"})});
  if ((js::nnN(sc_.get(k_speedMultiplier), 1.0) > 1.0)) {
    for (js::Iter it1(side_.get(k_active)); it1.next();) { const V a_ = it1.value();
      if ((a_.b() && !a_.get(k_fainted).b())) { Battle_catchTailwind(self, {a_}); }
    }
  } return V();
}

V Battle_applyBossEffect(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& e_ = a[1];
  const auto foes_ = [&](const Args& a) -> V {  return Battle_foeSide(self, {c_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); }); };
  const auto own_ = [&](const Args& a) -> V {  return Battle_ownSide(self, {c_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); }); };
  if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message).replaceAll(s_name, c_.get(k_name)).replaceAll(s_1, c_.get(k_name))}); }
  if (e_.get(k_terrain).b()) { Battle_setTerrain(self, {e_.get(k_terrain), e_.get(k_terrainTurns), V(), V(true)}); }
  for (js::Iter it1(e_.get(k_bossVolatiles).nnV([&] { return V::arr({}); })); it1.next();) { const V v_ = it1.value();
    c_.get(k_volatiles).del(v_.get(k_volatile));
    Battle_addVolatile(self, {c_, c_, v_.get(k_volatile), v_.get(k_turns)});
  }
  for (js::Iter it2(e_.get(k_foeVolatiles).nnV([&] { return V::arr({}); })); it2.next();) { const V v_ = it2.value();
    for (js::Iter it3(foes_({})); it3.next();) { const V f_ = it3.value();
      Battle_addVolatile(self, {c_, f_, v_.get(k_volatile), v_.get(k_turns)});
    }
  }
  if (e_.get(k_form).b()) {
    const V id_ = BattleCreature_resolveForm(c_, {e_.get(k_form)});
    if ((id_.b() && !id_.eq(c_.get(k_formId)))) {
      BattleCreature_settleForm(c_, {id_, V(true), V(false)});
      Battle_msg(self, {js::cat({c_.get(k_name), " transformed into ", c_.get(k_species).get(k_name), "!"})});
    }
  }
  if (e_.get(k_ability).b()) {
    Battle_changeAbility(self, {c_, e_.get(k_ability)});
    Battle_msg(self, {js::cat({c_.get(k_name), " gained ", self.get(k_data).get(k_abilities).mGet(e_.get(k_ability)).oget(k_name).nnV([&] { return e_.get(k_ability); }), "!"})});
    Battle_runSwitchInAbility(self, {c_});
  }
  if (e_.get(k_weather).b()) { Battle_setWeather(self, {e_.get(k_weather), e_.get(k_weatherTurns)}); }
  if ((e_.get(k_cureStatus).b() && c_.get(k_status).b())) {
    c_.put(k_status, V::null());
    Battle_msg(self, {js::cat({c_.get(k_name), " recovered from its status!"})});
  }
  if (e_.get(k_clearVolatiles).b()) {
    const V list_ = (e_.get(k_clearVolatiles).eqB(true) ? c_NEGATIVE_VOLATILES() : e_.get(k_clearVolatiles));
    bool any_ = false;
    for (js::Iter it4(list_); it4.next();) { const V v_ = it4.value();
      any_ = (c_.get(k_volatiles).del(c_VOLATILE_ALIASES().at(v_).nn(v_)) || any_);
    }
    if (any_) { Battle_msg(self, {js::cat({c_.get(k_name), " cleared itself of negative effects!"})}); }
  }
  if (e_.get(k_clearStatDrops).b()) {
    for (js::Iter it5(c_BOOST_KEYS()); it5.next();) { const V k_ = it5.value();
      if ((c_.get(k_boosts).at(k_).n() < 0.0)) { c_.get(k_boosts).putAt(k_, V(0.0)); }
    }
    Battle_msg(self, {js::cat({c_.get(k_name), " cleared itself of stat drops!"})});
  }
  if (e_.get(k_resetStats).b()) {
    c_.put(k_boosts, f_zeroBoosts({}));
    Battle_msg(self, {js::cat({c_.get(k_name), " cleared itself of stat changes!"})});
  }
  if (e_.get(k_foeStatus).b()) { for (js::Iter it6(foes_({})); it6.next();) { const V f_ = it6.value();
      Battle_inflictStatus(self, {f_, e_.get(k_foeStatus)});
    } }
  if (e_.get(k_bossSideStatus).b()) { for (js::Iter it7(own_({})); it7.next();) { const V f_ = it7.value();
      Battle_inflictStatus(self, {f_, e_.get(k_bossSideStatus)});
    } }
  for (js::Iter it8(e_.get(k_foeSide).nnV([&] { return V::arr({}); })); it8.next();) { const V ch_ = it8.value();
    Battle_bossSideChange(self, {Battle_foeSide(self, {c_}), ch_});
  }
  for (js::Iter it9(e_.get(k_bossSide).nnV([&] { return V::arr({}); })); it9.next();) { const V ch_ = it9.value();
    Battle_bossSideChange(self, {Battle_ownSide(self, {c_}), ch_});
  }
  if (e_.get(k_pseudo).b()) { Battle_setPseudo(self, {e_.get(k_pseudo), e_.get(k_pseudoTurns), V(false)}); }
  if (e_.get(k_types).b()) {
    BattleCreature_setTypes(c_, {e_.get(k_types)});
    Battle_msg(self, {js::cat({c_.get(k_name), " became ", e_.get(k_types).join(s__2), " type!"})});
  }
  if (e_.get(k_moves).b()) {
    c_.nnUpd(k_originalMoves, [&] { return c_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { return V::rec().spread(m_); }); });
    c_.get(k_ref).put(k_moves, e_.get(k_moves).mapV([&](const V& id_, const V&) -> V { const V pp_ = GameData_getMove(self.get(k_data), {id_}).get(k_pp);
      return V::rec().p(k_id, id_).p(k_pp, pp_).p(k_maxPp, pp_); return V(); }));
    Battle_msg(self, {js::cat({c_.get(k_name), " changed its moves!"})});
  }
  if (!e_.get(k_item).isUndef()) {
    c_.put(k_item, e_.get(k_item));
    if (e_.get(k_item).b()) { Battle_msg(self, {js::cat({c_.get(k_name), " is now holding ", self.get(k_data).get(k_items).mGet(e_.get(k_item)).oget(k_name).nnV([&] { return e_.get(k_item); }), "!"})}); }
  }
  if (e_.get(k_bossStats).b()) { Battle_boost(self, {c_, e_.get(k_bossStats)}); }
  if (e_.get(k_foeStats).b()) { for (js::Iter it10(foes_({})); it10.next();) { const V f_ = it10.value();
      Battle_boost(self, {f_, e_.get(k_foeStats), c_});
    } } return V();
}

V Battle_goDown(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& by_ = a[1];
  c_.put(k_falling, V(true));
  self.get(k_faintQueue).push({V::rec().p(k_c, c_).p(k_by, by_)});
  if (!self.get(k_faintHold).b()) { Battle_processFaints(self, {}); } return V();
}

V Battle_processFaints(const V& self, const Args& a) {
  const V downed_ = V::arr({});
  while (js::truthy(self.get(k_faintQueue).len())) {
    const V t1 = self.get(k_faintQueue).shift(); const V c_ = t1.get(k_c); const V by_ = t1.get(k_by);
    if (Battle_getsUp(self, {c_}).b()) { continue; }
    const V killer_ = (((by_.b() && !by_.eq(c_)) && self.get(k_fieldTrigger).oget(k_user).eq(by_)) ? by_ : V());
    const V takesDown_ = ((!!killer_.b() && !killer_.get(k_side).eq(c_.get(k_side))) ? Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_faintTakesAttacker).b()); })}) : V(false));
    const V grudge_ = (!!killer_.b() ? Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_faintDrainsPp).b()); })}) : V(false));
    Battle_onFaint(self, {c_});
    if ((takesDown_.b() && !killer_.get(k_fainted).b())) {
      Battle_msg(self, {js::cat({c_.get(k_name), " took its attacker down with it!"})});
      Battle_faintSelf(self, {killer_});
    }
    const V ft_ = self.get(k_fieldTrigger);
    if (((grudge_.b() && ft_.oget(k_user).eq(killer_)) && !killer_.get(k_fainted).b())) {
      const V slot_ = killer_.get(k_ref).get(k_moves).find([&](const V& x_, const V&) -> bool { return x_.get(k_id).eq(ft_.get(k_move).get(k_id)); });
      if ((slot_.b() && (Battle_takePp(self, {slot_, slot_.get(k_pp)}).n() > 0.0))) {
        Battle_msg(self, {js::cat({killer_.get(k_name), "'s ", ft_.get(k_move).get(k_name), " lost all its PP due to the grudge!"})});
      }
    }
    downed_.push({V::rec().p(k_c, c_).p(k_by, by_)});
  }
  if (js::truthy(downed_.len())) { Battle_koRewards(self, {downed_}); } return V();
}

V Battle_getsUp(const V& self, const Args& a) {
  const V& c_ = a[0];
  V r_ = self.get(k_data).get(k_abilities).mGet(c_.get(k_ref).get(k_ability)).oget(k_hooks).oget(k_revivesOnce);
  if ((!r_.b() || c_.get(k_revived).b())) { return V(false); }
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    r_ = js::opt(p_.get(k_mods).get(k_abilityOverrides), [&](const V& o2) { return o2.at(c_.get(k_ref).get(k_ability)); }).oget(k_revivesOnce).nnV([&] { return r_; });
  }
  const V form_ = (r_.get(k_form).b() ? BattleCreature_resolveForm(c_, {r_.get(k_form)}) : V::null());
  if ((r_.get(k_form).b() && !form_.b())) { return V(false); }
  c_.put(k_revived, V(true));
  c_.put(k_falling, V(false));
  if ((form_.b() && !form_.eq(c_.get(k_formId)))) { BattleCreature_settleForm(c_, {form_, V(false)}); }
  c_.put(k_status, V::null());
  c_.put(k_hp, V(js::maxOf({1.0, std::floor(js::NN{c_.get(k_maxHp).n(), f_frac({r_.get(k_healPercent).nn(V(1.0))}).n()}.mul())})));
  if (r_.get(k_restoresStats).b()) {
    for (js::Iter it3(c_BOOST_KEYS()); it3.next();) { const V k_ = it3.value();
      if ((c_.get(k_boosts).at(k_).n() < 0.0)) { c_.get(k_boosts).putAt(k_, V(0.0)); }
    }
  }
  Battle_msg(self, {r_.get(k_message).nn(s_name_went_down_and_got_up_again).replaceAll(s_name, c_.get(k_name))});
  return V(true); return V();
}

V Battle_koRewards(const V& self, const Args& a) {
  const V& downed_ = a[0];
  const V src_ = downed_.at((downed_.len() - 1.0)).get(k_by); const double n_ = downed_.len();
  V ko_ = (((src_.b() && !src_.get(k_fainted).b()) && src_.get(k_isActive).b()) ? src_.get(k_hooks).get(k_onKO) : V());
  if (ko_.oget(k_once).b()) {
    if ((src_.get(k_koBoosted).b() || (ko_.get(k_stats).b() && !js::objKeys(ko_.get(k_stats)).some([&](const V& k_, const V&) -> bool { return (src_.get(k_boosts).at(k_).n() < 6.0); })))) { ko_ = V(); } else { src_.put(k_koBoosted, V(true)); }
  }
  if (ko_.oget(k_stats).b()) { Battle_boost(self, {src_, (ko_.get(k_once).b() ? ko_.get(k_stats) : js::fromEntries(js::objEntries(ko_.get(k_stats)).mapV([&](const V& p1, const V&) -> V { const V k_ = p1.at(0.0); const V v_ = p1.at(1.0); return V::arr({k_, V((v_.n() * n_))}); })))}); }
  if (ko_.oget(k_highestStat).b()) { Battle_boost(self, {src_, V::rec().pv(Battle_highestStat(self, {src_}), V((ko_.get(k_highestStat).n() * n_)))}); }
  if (((ko_.oget(k_healPercent).b() && (src_.get(k_hp).n() < src_.get(k_maxHp).n())) && !Battle_healBlocked(self, {src_}).b())) {
    Battle_heal(self, {src_, V((std::floor((src_.get(k_maxHp).n() * ko_.get(k_healPercent).n())) * n_))});
    Battle_msg(self, {js::cat({"[", Battle_hookName(self, {src_, s_onKO}), "] ", src_.get(k_name), " restored HP."})});
  }
  V kb_ = V(0.0);
  for (js::Iter it3(Battle_fieldParts(self, {})); it3.next();) { const V p_ = it3.value();
    kb_ = kb_.add(p_.get(k_mods).get(k_koBoost).nn(V(0.0)));
  }
  if (kb_.b()) {
    for (js::Iter it4(downed_); it4.next();) { const V t5 = it4.value(); const V c_ = t5.get(k_c); const V by_ = t5.get(k_by);
      if (((by_.b() && !by_.get(k_fainted).b()) && by_.get(k_isActive).b())) { Battle_boost(self, {by_, V::rec().pv(Battle_highestStat(self, {c_}), kb_)}); }
    }
  } return V();
}

V Battle_onFaint(const V& self, const Args& a) {
  const V& c_ = a[0];
  c_.put(k_falling, V(false));
  self.put(k_lastFainted, c_);
  Battle_msg(self, {js::cat({c_.get(k_name), " fainted!"})});
  Battle_endGas(self, {c_, Battle_gasOf(self, {c_})});
  Battle_primalCheck(self, {c_});
  Battle_freeCarried(self, {c_, V(true)});
  Battle_releaseHeld(self, {c_});
  c_.put(k_carriedBy, V::null());
  if (c_.get(k_commandedBy).b()) {
    c_.get(k_commandedBy).put(k_commanding, V::null());
    c_.put(k_commandedBy, V::null());
  }
  if (c_.get(k_commanding).b()) {
    c_.get(k_commanding).put(k_commandedBy, V::null());
    c_.put(k_commanding, V::null());
  }
  c_.put(k_terastallized, V::null());
  if (c_.get(k_ref).get(k_hyper).b()) { c_.get(k_ref).put(k_hyper, V(false)); }
  self.get(k_sides).at(c_.get(k_side)).put(k_lastFaintTurn, self.get(k_turn));
  c_.put(k_status, V::null());
  c_.put(k_boosts, f_zeroBoosts({}));
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V o_ = it1.value();
    if ((!o_.eq(c_) && o_.get(k_hooks).get(k_onAnyFaint).b())) { Battle_boost(self, {o_, o_.get(k_hooks).get(k_onAnyFaint).get(k_stats)}); }
  }
  const V heir_ = Battle_allyOf(self, {c_});
  if (((heir_.oget(k_hooks).oget(k_inheritsAllyAbility).b() && !self.get(k_data).get(k_abilities).mGet(c_.get(k_ability)).oget(k_hooks).oget(k_cantBeCopied).b()) && !heir_.get(k_ability).eq(c_.get(k_ability)))) {
    BattleCreature_takeAbility(heir_, {c_.get(k_ability)});
    Battle_msg(self, {js::cat({heir_.get(k_name), " took over ", c_.get(k_name), "'s ", Battle_abilityName(self, {heir_}), "!"})});
    Battle_runSwitchInAbility(self, {heir_});
  }
  if (c_.get(k_side).eqN(1.0)) { Battle_awardExp(self, {c_}); } return V();
}

V Battle_awardExp(const V& self, const Args& a) {
  const V& defeated_ = a[0];
  const V base_ = defeated_.get(k_baseExp);
  const double amount_ = std::floor((((base_.n() * defeated_.get(k_ref).get(k_level).n()) / 7.0) * (self.get(k_opts).get(k_wild).b() ? 1.0 : 1.5)));
  const V evYield_ = f_evYieldOf({self.get(k_data), defeated_.get(k_formId)});
  for (js::Iter it1(self.get(k_sides).at(0.0).get(k_party)); it1.next();) { const V c_ = it1.value();
    if ((c_.get(k_fainted).b() || !c_.get(k_mine).b())) { continue; }
    const double share_ = (defeated_.get(k_facedBy).has(c_.get(k_partyIndex)) ? amount_ : (self.get(k_opts).get(k_expShare).b() ? std::floor((amount_ / 2.0)) : 0.0));
    if ((share_ <= 0.0)) { continue; }
    f_gainEvs({self.get(k_data), c_.get(k_ref), evYield_});
    const V copied_ = (c_.get(k_savedMoves).b() ? c_.get(k_ref).get(k_moves) : V::null());
    if (copied_.b()) { c_.get(k_ref).put(k_moves, c_.get(k_savedMoves)); }
    const V r_ = f_gainExp({self.get(k_data), c_.get(k_ref), V(share_), self.get(k_levelCap)});
    if (copied_.b()) { c_.get(k_ref).put(k_moves, copied_); }
    if ((r_.get(k_levelsGained).n() > 0.0)) {
      c_.put(k_stats, (c_.get(k_transformed).b() ? V::rec().spread(c_.get(k_stats)).p(k_hp, f_calcStats({self.get(k_data), c_.get(k_ref), c_.get(k_preTransformForm)}).get(k_hp)) : BattleCreature_statsAs(c_, {c_.get(k_formId)})));
      Battle_msg(self, {js::cat({c_.get(k_name), " grew to level ", c_.get(k_ref).get(k_level), "!"})});
    }
    r_.get(k_learned).forEach([&](const V& m_, const V&) -> void { Battle_msg(self, {js::cat({c_.get(k_name), " learned ", GameData_getMove(self.get(k_data), {m_}).get(k_name), "!"})}); });
    for (js::Iter it2(r_.get(k_offered)); it2.next();) { const V m_ = it2.value();
      self.get(k_moveOffers).push({V::rec().p(k_creature, c_.get(k_ref)).p(k_move, m_)});
      Battle_msg(self, {js::cat({c_.get(k_name), " wants to learn ", GameData_getMove(self.get(k_data), {m_}).get(k_name), ", but it already knows four moves."})});
    }
  } return V();
}

V Battle_faintSelf(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (c_.get(k_fainted).b()) { return V(); }
  c_.put(k_hp, V(0.0));
  Battle_goDown(self, {c_}); return V();
}

V Battle_finish(const V& self, const Args& a) {
  self.put(k_ended, V(true));
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V side_ = it1.value();
    for (js::Iter it2(side_.get(k_party)); it2.next();) { const V c_ = it2.value();
      if (!c_.get(k_taken).b()) { Battle_asItself(self, {c_}); }
    }
  } return V();
}

V Battle_asItself(const V& self, const Args& a) {
  const V& c_ = a[0];
  BattleCreature_restoreMimicked(c_, {});
  BattleCreature_leaveWeatherForm(c_, {});
  if (!c_.get(k_formId).eq(c_.get(k_ref).get(k_speciesId))) { c_.get(k_ref).put(k_hp, V(js::minOf({c_.get(k_ref).get(k_hp).n(), f_calcStats({self.get(k_data), c_.get(k_ref)}).get(k_hp).n()}))); } return V();
}

V Battle_checkEnd(const V& self, const Args& a) {
  if (self.get(k_ended).b()) { return V(); }
  const bool out0_ = !self.get(k_sides).at(0.0).get(k_party).some([&](const V& c_, const V&) -> bool { return c_.get(k_able).b(); });
  const bool out1_ = (!self.get(k_sides).at(1.0).get(k_party).some([&](const V& c_, const V&) -> bool { return c_.get(k_able).b(); }) && !js::truthy(self.get(k_due).len()));
  if ((out0_ || out1_)) {
    Battle_finish(self, {});
    self.put(k_winner, ((out1_ && !out0_) ? V(0.0) : ((out0_ && !out1_) ? V(1.0) : (self.get(k_lastFainted).b() ? self.get(k_lastFainted).get(k_side) : (self.get(k_sides).at(1.0).get(k_party).some([&](const V& c_, const V&) -> bool { return c_.get(k_fainted).b(); }) ? V(0.0) : V(1.0))))));
    Battle_msg(self, {(self.get(k_winner).eqN(0.0) ? s_You_won_the_battle : s_You_were_defeated)});
  } return V();
}
}  // namespace gen
}  // namespace ashveil
