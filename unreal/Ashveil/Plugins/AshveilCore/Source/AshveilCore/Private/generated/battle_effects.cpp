// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_releaseStockpile(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (!c_.get(k_stockpile).b()) { return V(); }
  c_.put(k_stockpile, V(0.0));
  for (js::Iter it1(c_.get(k_stockpileGains), js::Iter::Props); it1.next();) { const V k_ = it1.at(0); const V v_ = it1.at(1);
    c_.get(k_boosts).putAt(k_, V(js::maxOf({-6.0, js::minOf({6.0, (c_.get(k_boosts).at(k_).n() - v_.n())})})));
  }
  c_.put(k_stockpileGains, V::rec());
  Battle_msg(self, {js::cat({c_.get(k_name), "'s stockpiled effect wore off!"})}); return V();
}

V Battle_contactStatusFrom(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  if ((((user_.get(k_fainted).b() || user_.get(k_status).b()) || user_.eq(target_)) || !Battle_makesContact(self, {user_, move_}).b())) { return V(); }
  for (js::Iter it1(V::arr().spread(target_.get(k_volatiles).keys())); it1.next();) { const V v_ = it1.value();
    const V cs_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_contactStatus);
    if (((cs_.b() && !user_.get(k_status).b()) && !Battle_statusImmune(self, {user_, cs_, target_}).b())) { Battle_inflictStatus(self, {user_, cs_, target_}); }
  } return V();
}

V Battle_healBlocked(const V& self, const Args& a) {
  const V& c_ = a[0];
  return (!self.get(k_zRunning).b() ? Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_blocksHealing).b()); })}) : V(false)); return V();
}

V Battle_heal(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& amount_ = a[1];
  if ((c_.get(k_fainted).b() || Battle_healBlocked(self, {c_}).b())) { return V(); }
  double more_ = 1.0;
  if (c_.get(k_isActive).b()) {
    for (js::Iter it1(Battle_ownSide(self, {c_}).get(k_active)); it1.next();) { const V a_ = it1.value();
      if ((a_.b() && !a_.get(k_fainted).b())) { more_ = js::maxOf({more_, js::nnN(a_.get(k_hooks).get(k_sideHealing), 1.0)}); }
    }
  }
  c_.put(k_hp, c_.get(k_hp).add(V(js::maxOf({1.0, std::floor((amount_.n() * more_))}))));
  Battle_checkThreshold(self, {c_}); return V();
}

V Battle_boost(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& stats_ = a[1]; const V& source_ = a[2]; const V reflected_ = a[3].isUndef() ? V(false) : a[3]; const V plain_ = a[4].isUndef() ? V(false) : a[4];
  if ((c_.get(k_fainted).b() || !c_.get(k_isActive).b())) { return V(false); }
  const V mult_ = (plain_.b() ? V(1.0) : Battle_defHooks(self, {self.get(k_currentMoveUser).nn(V()), c_}).get(k_statChangeMultiplier).nn(V(1.0)));
  bool moved_ = false;
  const V gained_ = V::rec();
  for (js::Iter it1(stats_, js::Iter::Props); it1.next();) { const V k_ = it1.at(0); const V v0_ = it1.at(1);
    const double v_ = (v0_.n() * mult_.n());
    if ((((((v_ < 0.0) && source_.b()) && !source_.eq(c_)) && !(self.get(k_effectMoveId).b() && Battle_slipsPast(self, {source_, c_}).b())) && V::arr().spread(Battle_ownSide(self, {c_}).get(k_conditions).keys()).some([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_blocksStatDrops).b(); }))) {
      Battle_msg(self, {js::cat({c_.get(k_name), " is protected by the mist!"})});
      continue;
    }
    if (((((v_ < 0.0) && source_.b()) && !source_.eq(c_)) && Battle_heldOf(self, {c_}).oget(k_blocksFoeStatDrops).b())) {
      Battle_msg(self, {js::cat({c_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " prevents its stats from being lowered!"})});
      continue;
    }
    if (((v_ < 0.0) && ((source_.b() && !source_.eq(c_)) ? Battle_defHooks(self, {source_, c_}) : c_.get(k_hooks)).get(k_keepsStats).b())) {
      Battle_msg(self, {js::cat({"[", Battle_hookName(self, {c_, s_keepsStats}), "] ", c_.get(k_name), "'s ", c_STAT_LABEL().at(k_), " was not lowered!"})});
      continue;
    }
    const V veil_ = ((v_ < 0.0) ? Battle_allyGuardFor(self, {c_, source_}) : V());
    if (veil_.b()) {
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {veil_}), "] ", c_.get(k_name), "'s stats were not lowered!"})});
      continue;
    }
    if ((((v_ < 0.0) && source_.b()) && !source_.eq(c_))) {
      const V p_ = Battle_defHooks(self, {source_, c_}).get(k_preventStatDrops);
      if ((p_.eqB(true) || js::optB(p_, [&](const V& o2) { return o2.includes(k_); }))) {
        Battle_msg(self, {js::cat({"[", Battle_hookName(self, {c_, s_preventStatDrops, k_}), "] ", c_.get(k_name), "'s ", c_STAT_LABEL().at(k_), " was not lowered!"})});
        continue;
      }
      if ((!reflected_.b() && Battle_defHooks(self, {source_, c_}).get(k_mirrorStats).b())) {
        Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " reflected the stat drop!"})});
        Battle_boost(self, {source_, V::rec().pv(k_, v0_), c_, V(true)});
        moved_ = true;
        continue;
      }
    }
    const V before_ = c_.get(k_boosts).at(k_);
    c_.get(k_boosts).putAt(k_, V(js::maxOf({-6.0, js::minOf({6.0, before_.add(V(v_)).n()})})));
    const V custom_ = ((!c_.get(k_boosts).at(k_).eq(before_) && self.get(k_boostMessages).oget(k_c).eq(c_)) ? self.get(k_boostMessages).get(k_lines).at(k_) : V());
    if (!custom_.isUndef()) {
      if (custom_.b()) { Battle_msg(self, {custom_.replaceAll(s_name, c_.get(k_name))}); }
    } else if (!c_.get(k_boosts).at(k_).eq(before_)) { Battle_msg(self, {js::cat({c_.get(k_name), "'s ", c_STAT_LABEL().at(k_), " ", ((v_ > 0.0) ? s_rose : s_fell), ((std::fabs(v_) > 2.0) ? s_drastically : ((std::fabs(v_) > 1.0) ? ((v_ > 0.0) ? s_sharply : s_harshly) : s_)), "!"})}); } else if (!(v_ == 0.0)) { Battle_msg(self, {js::cat({c_.get(k_name), "'s ", c_STAT_LABEL().at(k_), " won't go any ", ((v_ > 0.0) ? s_higher : s_lower), "!"})}); }
    if ((c_.get(k_boosts).at(k_).n() < before_.n())) { c_.put(k_loweredTurn, Battle_thisTurn(self, {})); }
    if ((c_.get(k_boosts).at(k_).n() > before_.n())) { c_.put(k_raisedTurn, Battle_thisTurn(self, {})); }
    if (((k_.is(s_eva) && (c_.get(k_boosts).at(k_).n() > before_.n())) || ((k_.is(s_eva) || k_.is(s_acc)) && (c_.get(k_boosts).at(k_).n() < before_.n())))) { Battle_queueStageEvent(self, {s_accuracyEvasion}); }
    if (!c_.get(k_boosts).at(k_).eq(before_)) { moved_ = true; }
    if ((c_.get(k_boosts).at(k_).n() > before_.n())) { gained_.putAt(k_, V((gained_.at(k_).nn(V(0.0)).add(c_.get(k_boosts).at(k_)).n() - before_.n()))); }
    if (((c_.get(k_boosts).at(k_).n() < before_.n()) && !(self.get(k_fieldTrigger).oget(k_move).oget(k_category).is(s_status) && self.get(k_fieldTrigger).get(k_move).get(k_onHitEffects).some([&](const V& e_, const V&) -> bool { return e_.get(k_type).is(s_selfSwitch); })))) { c_.get(k_waiting).put(k_dropped, V(true)); }
    if (((((c_.get(k_boosts).at(k_).n() < before_.n()) && source_.b()) && !source_.get(k_side).eq(c_.get(k_side))) && c_.get(k_hooks).get(k_onStatDropped).b())) { Battle_boost(self, {c_, c_.get(k_hooks).get(k_onStatDropped).get(k_stats)}); }
  }
  if (!js::truthy(js::objKeys(gained_).len())) { return V(moved_); }
  const V pal_ = (((c_.get(k_hooks).get(k_sharesRaises).b() && !self.get(k_sharingRaises).b()) && !((source_.b() && !source_.eq(c_)) && source_.get(k_side).eq(c_.get(k_side)))) ? Battle_allyOf(self, {c_}) : V::null());
  if ((pal_.b() && !pal_.get(k_fainted).b())) {
    self.put(k_sharingRaises, V(true));
    { const auto end3 = js::finally([&] {
        self.put(k_sharingRaises, V(false));
      });
      Battle_boost(self, {pal_, gained_});
    }
  }
  if (self.get(k_copyingBoosts).b()) { return V(moved_); }
  for (js::Iter it4(Battle_foeSide(self, {c_}).get(k_active)); it4.next();) { const V o_ = it4.value();
    if ((!o_.b() || o_.get(k_fainted).b())) { continue; }
    if (o_.get(k_hooks).get(k_copyFoeBoosts).b()) { o_.get(k_waiting).put(k_ability, f_addStats({o_.get(k_waiting).get(k_ability), gained_})); }
    if (Battle_heldOf(self, {o_}).oget(k_copiesFoeBoosts).b()) { o_.get(k_waiting).put(k_item, f_addStats({o_.get(k_waiting).get(k_item), gained_})); }
  }
  return V(moved_); return V();
}

V Battle_settleBoosts(const V& self, const Args& a) {
  const V& only_ = a[0];
  const V all_ = (only_.b() ? V::arr({only_}) : Battle_bySpeed(self, {}));
  for (js::Iter it1(all_); it1.next();) { const V c_ = it1.value();
    if (((c_.get(k_fainted).b() || !Battle_heldOf(self, {c_}).oget(k_restoresLoweredStats).b()) || !js::objValues(c_.get(k_boosts)).some([&](const V& b_, const V&) -> bool { return (b_.n() < 0.0); }))) { continue; }
    Battle_msg(self, {js::cat({c_.get(k_name), " returned its lowered stats to normal using its ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})});
    Battle_consumeItem(self, {c_});
    for (js::Iter it2(js::objKeys(c_.get(k_boosts))); it2.next();) { const V k_ = it2.value();
      if ((c_.get(k_boosts).at(k_).n() < 0.0)) { c_.get(k_boosts).putAt(k_, V(0.0)); }
    }
  }
  for (js::Iter it3(all_); it3.next();) { const V c_ = it3.value();
    const V t4 = c_.get(k_waiting); const V ability_ = t4.get(k_ability); const V item_ = t4.get(k_item);
    c_.get(k_waiting).put(k_ability, c_.get(k_waiting).set(k_item, V()));
    if (c_.get(k_fainted).b()) { continue; }
    self.put(k_copyingBoosts, V(true));
    { const auto end5 = js::finally([&] {
        self.put(k_copyingBoosts, V(false));
      });
      if ((ability_.b() && c_.get(k_hooks).get(k_copyFoeBoosts).b())) {
        Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " copied its foe's stat changes!"})});
        Battle_boost(self, {c_, ability_, c_});
      }
      if ((item_.b() && Battle_heldOf(self, {c_}).oget(k_copiesFoeBoosts).b())) {
        Battle_msg(self, {js::cat({c_.get(k_name), " used its ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " to copy its foe's stat changes!"})});
        Battle_consumeItem(self, {c_});
        Battle_boost(self, {c_, item_});
      }
    }
  }
  for (js::Iter it6(all_); it6.next();) { const V c_ = it6.value();
    if (!c_.get(k_waiting).get(k_dropped).b()) { continue; }
    if ((c_.get(k_fainted).b() || !Battle_heldOf(self, {c_}).oget(k_ejectOnStatDrop).b())) {
      c_.get(k_waiting).put(k_dropped, V(false));
      continue;
    }
    if (((((c_.get(k_commanding).b() || c_.get(k_commandedBy).b()) || js::truthy(self.get(k_pendingEjects).len())) || self.get(k_pendingDrags).includes(c_)) || !js::truthy(Battle_benchFor(self, {c_.get(k_side)}).len()))) { continue; }
    c_.get(k_waiting).put(k_dropped, V(false));
    Battle_msg(self, {js::cat({c_.get(k_name), " is switched out with the ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})});
    Battle_consumeItem(self, {c_});
    self.get(k_pendingEjects).push({V::rec().p(k_holder, c_).p(k_how, s_pack)});
  } return V();
}

V Battle_fmtVolatile(const V& self, const Args& a) {
  const V& text_ = a[0]; const V& c_ = a[1]; const V& def_ = a[2];
  return text_.replaceAll(s_name, c_.get(k_name)).replaceAll(s_volatile, def_.get(k_name)); return V();
}

V Battle_raiseSide(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& id_ = a[1]; const V& turns_ = a[2];
  const V def_ = self.get(k_data).get(k_sideConditions).mGet(id_); const V side_ = Battle_ownSide(self, {c_});
  side_.get(k_conditions).mSet(id_, turns_);
  Battle_msg(self, {def_.get(k_startMessage).nn(s_cond_blew_in_behind_name_s_team).replaceAll(s_name, c_.get(k_name)).replaceAll(s_cond, def_.get(k_name))});
  if ((js::nnN(def_.get(k_speedMultiplier), 1.0) > 1.0)) {
    for (js::Iter it1(side_.get(k_active)); it1.next();) { const V x_ = it1.value();
      if ((x_.b() && !x_.get(k_fainted).b())) { Battle_catchTailwind(self, {x_}); }
    }
  } return V();
}

V Battle_hasVolatileWith(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& test_ = a[1];
  for (js::Iter it1(c_.get(k_volatiles)); it1.next();) { const V v_ = it1.at(0);
    const V d_ = self.get(k_data).get(k_volatiles).mGet(v_);
    if ((d_.b() && test_({d_}).b())) { return V(true); }
  }
  return V(false); return V();
}

V Battle_guardHolds(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V ok_ = ((c_.get(k_protectStreak).n() <= 0.0) ? V(true) : f_chance({self.get(k_rng), V(std::pow((1.0 / 3.0), js::minOf({6.0, c_.get(k_protectStreak).n()})))}));
  if (ok_.b()) { Battle_countGuard(self, {c_}); } else { c_.put(k_protectStreak, V(0.0)); }
  return ok_; return V();
}

V Battle_countGuard(const V& self, const Args& a) {
  const V& c_ = a[0];
  c_.inc(k_protectStreak, 1.0);
  c_.put(k_guardTurn, self.get(k_turn)); return V();
}

V Battle_isGuard(const V& self, const Args& a) {
  const V& v_ = a[0];
  const V d_ = self.get(k_data).get(k_volatiles).mGet(c_VOLATILE_ALIASES().at(v_).nn(v_));
  return V(!!(d_.oget(k_protect).b() || d_.oget(k_endure).b())); return V();
}

V Battle_endVolatile(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& v_ = a[1];
  const V def_ = self.get(k_data).get(k_volatiles).mGet(v_);
  c_.get(k_volatiles).del(v_);
  c_.get(k_volatileSource).del(v_);
  if (def_.oget(k_disablesLastMove).b()) { c_.put(k_disabledMove, V::null()); }
  if (def_.oget(k_locksLastMove).b()) { c_.put(k_encoreMove, V::null()); }
  if (def_.oget(k_substitute).b()) { c_.put(k_substituteHp, V(0.0)); }
  const V end_ = (def_.b() ? def_.get(k_endMessage) : V());
  if (end_.isUndef()) { Battle_msg(self, {js::cat({c_.get(k_name), "'s ", def_.oget(k_name).nn(v_), " wore off."})}); } else if (end_.b()) { Battle_msg(self, {Battle_fmtVolatile(self, {end_, c_, def_})}); }
  if ((((def_.oget(k_onEndStatus).b() && !c_.get(k_fainted).b()) && !c_.get(k_status).b()) && !Battle_statusImmune(self, {c_, def_.get(k_onEndStatus)}).b())) { Battle_inflictStatus(self, {c_, def_.get(k_onEndStatus)}); }
  if ((def_.oget(k_faintOnEnd).b() && !c_.get(k_fainted).b())) { Battle_applyDamage(self, {c_, c_.get(k_hp), V::rec()}); } return V();
}

V Battle_volatileResiduals(const V& self, const Args& a) {
  const V& c_ = a[0];
  for (js::Iter it1(V::arr().spread(c_.get(k_volatiles).keys())); it1.next();) { const V v_ = it1.value();
    Battle_volatileResidual(self, {c_, v_});
  } return V();
}

V Battle_volatileTurnEnd(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& v_ = a[1];
  const V n_ = c_.get(k_volatiles).mGet(v_); const V def_ = self.get(k_data).get(k_volatiles).mGet(v_);
  if (n_.isUndef()) { return V(true); }
  if (v_.is(s_flinch)) {
    c_.get(k_volatiles).del(v_);
    return V(true);
  }
  if ((def_.oget(k_locksLastMove).b() && !c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return (m_.get(k_id).eq(c_.get(k_encoreMove)) && (m_.get(k_pp).n() > 0.0)); }))) {
    Battle_endVolatile(self, {c_, v_});
    return V(true);
  }
  if (((n_.n() > 0.0) && !def_.oget(k_countOnMove).b())) {
    if (def_.oget(k_countdownMessage).b()) { Battle_msg(self, {Battle_fmtVolatile(self, {def_.get(k_countdownMessage), c_, def_}).replaceAll(s_n_2, js::toStr(V((n_.n() - 1.0))))}); }
    if ((n_.n() <= 1.0)) {
      Battle_endVolatile(self, {c_, v_});
      return V(true);
    }
    c_.get(k_volatiles).mSet(v_, V((n_.n() - 1.0)));
  }
  Battle_volatileResidual(self, {c_, v_});
  return V(false); return V();
}

V Battle_volatileResidual(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& v_ = a[1];
  const V def_ = self.get(k_data).get(k_volatiles).mGet(v_);
  if ((!def_.b() || c_.get(k_fainted).b())) { return V(); }
  const V src_ = c_.get(k_volatileSource).mGet(v_);
  if ((def_.get(k_endsWhenSourceLeaves).b() && ((!src_.b() || src_.get(k_c).get(k_fainted).b()) || !src_.get(k_c).get(k_isActive).b()))) {
    c_.get(k_volatiles).del(v_);
    c_.get(k_volatileSource).del(v_);
    return V();
  }
  if (((def_.get(k_needsStatus).b() && !Battle_hasStatus(self, {c_, def_.get(k_needsStatus)}).b()) && !Battle_statusWaived(self, {v_}).b())) {
    c_.get(k_volatiles).del(v_);
    c_.get(k_volatileSource).del(v_);
    return V();
  }
  V r_ = def_.get(k_residual);
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V o_ = p_.get(k_mods).get(k_volatileResiduals).oat(v_);
    if (((o_.b() && !js::optB(o_.get(k_exceptTypes), [&](const V& o2) { return o2.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); })) && (!o_.get(k_moves).b() || (!src_.oget(k_move).isUndef() && o_.get(k_moves).includes(src_.get(k_move)))))) {
      const V _m_ = o_.get(k_moves); const V _e_ = o_.get(k_exceptTypes); const V rest_ = js::without(o_, {k_moves, k_exceptTypes});
      r_ = V::rec().spread(r_.nnV([&] { return V::rec(); })).spread(rest_);
    }
  }
  const V rstats_ = r_.oget(k_stats).nnV([&] { return def_.get(k_residualStats); });
  if (rstats_.b()) { Battle_boost(self, {c_, rstats_, ((src_.b() && !src_.get(k_c).eq(c_)) ? src_.get(k_c) : V())}); }
  if ((!r_.b() || c_.get(k_fainted).b())) { return V(); }
  const V healer_ = ((r_.get(k_drainToSource).b() && src_.b()) ? self.get(k_sides).at(src_.get(k_side)).get(k_active).at(src_.get(k_slot)) : V::null());
  if ((r_.get(k_drainToSource).b() && (!healer_.b() || healer_.get(k_fainted).b()))) { return V(); }
  const V rsd_ = r_.get(k_randomStatDrop);
  if (rsd_.b()) {
    const V open_ = V::arr({s_atk, s_def, s_spa, s_spd, s_spe, s_acc, s_eva}).filter([&](const V& k_, const V&) -> bool { return (c_.get(k_boosts).at(k_).n() > -6.0); });
    if (js::truthy(open_.len())) { Battle_boost(self, {c_, V::rec().pv(open_.at(f_randInt({self.get(k_rng), V(0.0), V((open_.len() - 1.0))})), V(-rsd_.n())), ((src_.b() && !src_.get(k_c).eq(c_)) ? src_.get(k_c) : V())}); }
    if (c_.get(k_fainted).b()) { return V(); }
  }
  if (r_.get(k_damagePercent).b()) {
    if (r_.get(k_message).b()) { Battle_msg(self, {Battle_fmtVolatile(self, {r_.get(k_message), c_, def_})}); }
    V pct_ = src_.oget(k_damage).nnV([&] { return r_.get(k_damagePercent); });
    if (js::optB(r_.get(k_typeMultiplier).oget(k_types), [&](const V& o3) { return o3.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); })) { pct_ = V(pct_.n() * r_.get(k_typeMultiplier).get(k_multiplier).n()); }
    const V dealt_ = Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * pct_.n()))})), V::rec().p(k_indirect, V(true))});
    if ((healer_.b() && (dealt_.n() > 0.0))) {
      if (c_.get(k_hooks).get(k_drainHurts).b()) { Battle_oozeHurts(self, {healer_, c_, dealt_}); } else { Battle_healMI(self, {healer_, V(js::round(js::NN{(dealt_.n() * js::nnN(r_.get(k_drainHealMultiplier), 1.0)), (r_.get(k_rootBoosted).b() ? Battle_drainBoost(self, {healer_}).n() : 1.0)}.mul()))}); }
    }
  }
  if ((r_.get(k_healPercent).b() && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) {
    const V rm_ = (r_.get(k_rootBoosted).b() ? Battle_drainBoost(self, {c_}) : V(1.0));
    Battle_healMI(self, {c_, (rm_.eqN(1.0) ? V((c_.get(k_maxHp).n() * r_.get(k_healPercent).n())) : V(js::round((std::floor((c_.get(k_maxHp).n() * r_.get(k_healPercent).n())) * rm_.n()))))});
    if (r_.get(k_message).b()) { Battle_msg(self, {Battle_fmtVolatile(self, {r_.get(k_message), c_, def_})}); }
  } return V();
}

V Battle_randomStatusBlocked(const V& self, const Args& a) {
  const V& r_ = a[0]; const V& user_ = a[1]; const V& t_ = a[2];
  if ((js::optB(r_.get(k_immuneTypes), [&](const V& o1) { return o1.some([&](const V& ty_, const V&) -> bool { return t_.get(k_types).includes(ty_); }); }) && !js::optB(r_.get(k_immuneTypesIgnoredBy), [&](const V& o2) { return o2.includes(user_.get(k_ability)); }))) { return V(true); }
  if (js::optB(r_.get(k_immuneAbilities), [&](const V& o3) { return o3.includes((Battle_defHooks(self, {user_, t_}).eq(t_.get(k_hooks)) ? t_.get(k_ability) : s_)); })) { return V(true); }
  if ((t_.get(k_item).b() && js::optB(r_.get(k_immuneItems), [&](const V& o4) { return o4.includes(t_.get(k_item)); }))) { return V(true); }
  return V(false); return V();
}

V Battle_healMI(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& amount_ = a[1];
  double m_ = 1.0;
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    m_ = m_ * js::nnN(p_.get(k_mods).get(k_moveItemHealMultiplier), 1.0);
  }
  Battle_heal(self, {c_, ((m_ == 1.0) ? amount_ : V((amount_.n() * m_)))}); return V();
}

V Battle_applyEffects(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& allTargets_ = a[2]; const V& once_ = a[3]; const V& damageDealt_ = a[4]; const V& phase_ = a[5];
  const V prevEffectMove_ = self.get(k_effectMoveId); const V prevZ_ = self.get(k_zRunning);
  self.put(k_effectMoveId, move_.get(k_id));
  self.put(k_zRunning, V(!!move_.get(k_isZ).b()));
  { const auto end1 = js::finally([&] {
      self.put(k_effectMoveId, prevEffectMove_);
      self.put(k_zRunning, prevZ_);
    });
    Battle_applyEffectsInner(self, {user_, move_, allTargets_, once_, damageDealt_, phase_});
  } return V();
}

V Battle_applyEffectsInner(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& allTargets_ = a[2]; const V& once_ = a[3]; const V& damageDealt_ = a[4]; const V& phase_ = a[5];
  bool statsMoved_ = false;
  const V workedBefore_ = self.get(k_effectWorked);
  self.put(k_effectWorked, V(false));
  bool over_ = false;
  const auto missed_ = [&](const Args& a) -> V {  self.put(k_failSaid, self.set(k_effectMissed, V(true))); return V(); };
  const auto each_ = [&](const Args& a) -> V { const V& list_ = a[0]; const V& fn_ = a[1]; bool ok_ = false;
    for (js::Iter it1(list_); it1.next();) { const V t_ = it1.value();
      self.put(k_effectMissed, V(false));
      if ((!fn_({t_}).eqB(false) && !self.get(k_effectMissed).b())) { ok_ = true; }
    }
    self.put(k_effectMissed, V(!ok_)); return V(); };
  for (js::Iter it2(move_.get(k_onHitEffects).nnV([&] { return V::arr({}); }), js::Iter::Entries); it2.next();) { const V i_ = it2.at(0); const V e_ = it2.at(1);
    if (over_) { break; }
    if ((phase_.b() && !Battle_phaseOf(self, {e_}).eq(phase_))) { continue; }
    const V cat_ = e_.get(k_ifCategory);
    if ((cat_.b() && !cat_.eq(move_.get(k_category)))) { continue; }
    const V key_ = js::cat({i_});
    const V tf_ = e_;
    const V targets_ = allTargets_.filter([&](const V& t_, const V&) -> bool { return ((!tf_.get(k_ifTargetRaisedThisTurn).b() || t_.get(k_raisedTurn).eq(Battle_thisTurn(self, {}))) && (!tf_.get(k_ifTargetMoved).b() || t_.get(k_movedThisTurn).b())); });
    if (((tf_.get(k_ifTargetRaisedThisTurn).b() || tf_.get(k_ifTargetMoved).b()) && !js::truthy(targets_.len()))) { continue; }
    const bool secondary_ = (!move_.get(k_category).is(s_status) && !e_.get(k_chance).isUndef());
    if ((secondary_ && user_.get(k_hooks).get(k_suppressSecondaries).b())) { continue; }
    const V sideMult_ = V::arr().spread(Battle_ownSide(self, {user_}).get(k_conditions).keys()).reduce([&](const V& m_, const V& id_, const V&) -> V { return V((m_.n() * js::nnN(self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_secondaryChanceMultiplier), 1.0))); }, V(1.0));
    const bool flinchNoAbility_ = ((e_.get(k_type).is(s_volatile_2) && e_.get(k_volatile).is(s_flinch)) && Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_flinchIgnoresAbilityChance).b(); }));
    const double chanceMult_ = (secondary_ ? js::NN{(js::NN{(flinchNoAbility_ ? 1.0 : js::nnN(user_.get(k_hooks).get(k_secondaryChanceMultiplier), 1.0)), Battle_fieldParts(self, {}).reduce([&](const V& m_, const V& p_, const V&) -> V { return V((m_.n() * js::nnN(p_.get(k_mods).get(k_secondaryChanceMultiplier), 1.0))); }, V(1.0)).n()}.mul() * sideMult_.n()), (move_.get(k_widened).b() ? 0.5 : 1.0)}.mul() : 1.0);
    const auto roll_ = [&](const Args& a) -> V { const V& p_ = a[0]; return (p_.isUndef() ? V(true) : f_chance({self.get(k_rng), V((js::minOf({100.0, (p_.n() * chanceMult_)}) / 100.0))})); };
    const auto shielded_ = [&](const Args& a) -> bool { const V& t_ = a[0]; return ((secondary_ && !t_.eq(user_)) && (!!Battle_defHooks(self, {user_, t_}).get(k_blockSecondaries).b() || !!Battle_heldOf(self, {t_}).oget(k_blockSecondaries).b())); };
    const V ut_ = e_;
    if ((ut_.get(k_userTypes).b() && !ut_.get(k_userTypes).some([&](const V& x_, const V&) -> bool { return user_.get(k_types).includes(x_); }))) { continue; }
    if (js::optB(ut_.get(k_notUserTypes), [&](const V& o3) { return o3.some([&](const V& x_, const V&) -> bool { return user_.get(k_types).includes(x_); }); })) { continue; }
    const V tt_ = ut_.get(k_targetTypes);
    if ((tt_.b() && !targets_.some([&](const V& x_, const V&) -> bool { return (!x_.eq(user_) && x_.get(k_types).some([&](const V& y_, const V&) -> bool { return tt_.includes(y_); })); }))) { continue; }
    self.put(k_effectMissed, V(false));
    { static const js::Cases cases4{"stat", "status", "volatile", "cureStatus", "transferStatus", "reducePp", "setAbility", "setTypes", "cureTeam", "randomStat", "swapBoosts", "copyBoosts", "invertBoosts", "splitStats", "swapStats", "splitHp", "healingWish", "revive", "clearHazards", "clearConditions", "cutHp", "turnOrder", "repeatMove", "loseWeight", "stockpile", "releaseStockpile", "eatBerries", "swapPositions", "transform", "copyMove", "swapSides", "swapItems", "removeItem", "restoreItem", "delayedHeal", "setHazard", "setWeather", "setTerrain", "setPseudo", "setSideCondition", "rest", "clearAllBoosts", "cureTarget", "healByTargetStat", "randomType", "fieldType", "fieldTypeGuard", "nothing", "giveItem", "turnRetype", "prizeMultiplier", "selfSwitch", "forceSwitch", "heal"};
      const V on5 = e_.get(k_type);
      switch (cases4.of(on5)) {
        case 0: {
          if (e_.get(k_hpCost).b()) {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const double cost_ = std::floor((user_.get(k_maxHp).n() * e_.get(k_hpCost).n()));
            const bool room_ = js::objEntries(e_.get(k_stats)).some([&](const V& p6, const V&) -> bool { const V k_ = p6.at(0.0); const V n_ = p6.at(1.0); return ((js::nnN(n_, 0.0) > 0.0) ? (user_.get(k_boosts).at(k_).n() < 6.0) : (user_.get(k_boosts).at(k_).n() > -6.0)); });
            if (((user_.get(k_hp).n() <= cost_) || !room_)) {
              Battle_fail(self, {});
              break;
            }
            user_.upd(k_hp, [&](const V& old7) { return V(old7.n() - cost_); });
            const V own_ = ((js::nnN(user_.get(k_hooks).get(k_statChangeMultiplier), 1.0) > 0.0) ? e_.get(k_message) : V());
            if (own_.b()) { self.put(k_boostMessages, V::rec().p(k_c, user_).p(k_lines, js::fromEntries(js::objKeys(e_.get(k_stats)).mapV([&](const V& k_, const V& i2_) -> V { return V::arr({k_, (i2_.b() ? s_ : own_)}); })))); }
            { const auto end8 = js::finally([&] {
                if (own_.b()) { self.put(k_boostMessages, V::null()); }
              });
              if (!Battle_boost(self, {user_, e_.get(k_stats)}).b()) { missed_({}); }
            }
            break;
          }
          if (js::optB(e_.get(k_doubledInWeather), [&](const V& o9) { return o9.includes(Battle_weatherAt(self, {user_, user_}).nn(s_)); })) {
            if ((!once_.has(key_) && !Battle_boost(self, {user_, js::fromEntries(js::objEntries(e_.get(k_stats)).mapV([&](const V& p10, const V&) -> V { const V k_ = p10.at(0.0); const V v_ = p10.at(1.0); return V::arr({k_, V((v_.n() * 2.0))}); }))}).b())) { missed_({}); }
            once_.add1(key_);
          } else if (e_.get(k_ownSide).b()) {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V pal_ = Battle_allyOf(self, {user_});
            const V hit_ = V::arr().a(user_).spread((pal_.b() ? V::arr({pal_}) : V::arr({}))).filter([&](const V& c_, const V&) -> bool { return (!c_.get(k_fainted).b() && (!e_.get(k_onlyAbilities).b() || e_.get(k_onlyAbilities).includes(c_.get(k_ability)))); });
            if (!js::truthy(hit_.len())) {
              Battle_fail(self, {});
              break;
            }
            each_({hit_, V::fn([=](const Args& a) -> V { const V& c_ = a[0]; const V m_ = (js::optB(e_.get(k_abilityMultiplier).oget(k_abilities), [&](const V& o13) { return o13.includes(c_.get(k_ability)); }) ? e_.get(k_abilityMultiplier).get(k_multiplier) : V(1.0));
                return Battle_boost(self, {c_, (m_.eqN(1.0) ? e_.get(k_stats) : js::fromEntries(js::objEntries(e_.get(k_stats)).mapV([&](const V& p14, const V&) -> V { const V k_ = p14.at(0.0); const V v_ = p14.at(1.0); return V::arr({k_, V((v_.n() * m_.n()))}); }))), (c_.eq(user_) ? V() : user_)}); return V(); })});
            if (self.get(k_effectMissed).b()) { missed_({}); }
          } else if (e_.get(k_allWithTypes).b()) {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V types_ = e_.get(k_allWithTypes);
            const V hit_ = Battle_allActive(self, {}).filter([&](const V& c_, const V&) -> bool { return (!c_.get(k_fainted).b() && ((e_.get(k_includeUser).b() && c_.eq(user_)) || (types_.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }) && (!e_.get(k_grounded).b() || Battle_isGrounded(self, {c_}).b())))); });
            if (!js::truthy(hit_.len())) {
              Battle_fail(self, {});
              break;
            }
            each_({hit_, V::fn([=](const Args& a) -> V { const V& c_ = a[0]; return Battle_boost(self, {c_, e_.get(k_stats), (c_.eq(user_) ? V() : user_)}); })});
            if (self.get(k_effectMissed).b()) { missed_({}); }
          } else if (e_.get(k_target).is(s_self)) {
            if (((!once_.has(key_) && roll_({e_.get(k_chance)}).b()) && !Battle_boost(self, {user_, e_.get(k_stats)}).b())) { missed_({}); }
            once_.add1(key_);
          } else {
            bool tried_ = false; bool moved_ = false;
            for (js::Iter it16(targets_); it16.next();) { const V t_ = it16.value();
              if ((((e_.get(k_notThroughSubstitute).b() && (t_.get(k_substituteHp).n() > 0.0)) && !t_.eq(user_)) && !user_.get(k_hooks).get(k_infiltrator).b())) { continue; }
              if (((t_.get(k_fainted).b() || shielded_({t_})) || (e_.get(k_ifTargetStatus).b() && !(t_.get(k_status).b() && e_.get(k_ifTargetStatus).includes(t_.get(k_status)))))) { continue; }
              if (!roll_({e_.get(k_chance)}).b()) { continue; }
              tried_ = true;
              if (Battle_boost(self, {t_, e_.get(k_stats), user_}).b()) { moved_ = (statsMoved_ = true); }
            }
            if (!moved_) {
              if (tried_) { missed_({}); } else { self.put(k_effectMissed, V(true)); }
            }
          }
          break;
        }
        case 1: {
          each_({targets_, V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if (((t_.get(k_fainted).b() || shielded_({t_})) || !roll_({e_.get(k_chance)}).b())) { return V(false); }
              if ((e_.get(k_randomStatus).b() && Battle_randomStatusBlocked(self, {e_.get(k_randomStatus), user_, t_}).b())) { return V(false); }
              const V only_ = (js::optB(e_.get(k_randomStatus).oget(k_onlyFor).oget(k_abilities), [&](const V& o18) { return o18.includes(t_.get(k_ability)); }) ? e_.get(k_randomStatus).get(k_onlyFor).get(k_status) : V());
              const V pickedS_ = only_.nnV([&] { return (e_.get(k_statusOneOf).oget(k_length).b() ? e_.get(k_statusOneOf).at(f_randInt({self.get(k_rng), V(0.0), V((e_.get(k_statusOneOf).len() - 1.0))})) : e_.get(k_status)); });
              if (pickedS_.is(s_confusion)) {
                if (t_.get(k_volatiles).has(s_confusion)) { return V(false); }
                Battle_addVolatile(self, {user_, t_, s_confusion});
                return V();
              }
              const V s_ = pickedS_;
              if (move_.get(k_category).is(s_status)) {
                if (t_.get(k_status).b()) { return V(false); }
                Battle_inflictStatus(self, {t_, s_, user_});
              } else if ((!t_.get(k_status).b() && !Battle_statusImmune(self, {t_, s_, user_}).b())) { Battle_inflictStatus(self, {t_, s_, user_}); } return V(); })});
          break;
        }
        case 2: {
          {
            const auto immune_ = [&](const Args& a) -> bool { const V& c_ = a[0]; return !!js::optB(self.get(k_data).get(k_volatiles).mGet(e_.get(k_volatile)).oget(k_immuneTypes), [&](const V& o22) { return o22.some([&](const V& x_, const V&) -> bool { return c_.get(k_types).includes(x_); }); }); };
            if (e_.get(k_both).b()) {
              const V t_ = targets_.at(0.0);
              if (((!t_.b() || t_.eq(user_)) || V::arr({t_, user_}).some([&](const V& c_, const V&) -> bool { return (((c_.get(k_fainted).b() || c_.get(k_volatiles).has(e_.get(k_volatile))) || immune_({c_})) || js::optB(e_.get(k_unlessHas), [&](const V& o23) { return o23.some([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }); })); }))) {
                self.put(k_effectMissed, V(true));
                break;
              }
              Battle_addVolatile(self, {t_, user_, e_.get(k_volatile)});
              Battle_addVolatile(self, {user_, t_, e_.get(k_volatile)});
              break;
            }
            const V foe_ = (e_.get(k_toFoe).b() ? Battle_foeSide(self, {user_}).get(k_active).find([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); }) : V());
            if ((e_.get(k_toFoe).b() && !foe_.b())) {
              Battle_fail(self, {s_But_there_was_no_target});
              break;
            }
            const V allies_ = (e_.get(k_toAllies).b() ? Battle_ownSide(self, {user_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return ((!!f_.b() && !f_.get(k_fainted).b()) && !f_.eq(user_)); }) : V::arr({}));
            if ((e_.get(k_toAllies).b() && !js::truthy(allies_.len()))) {
              Battle_fail(self, {});
              break;
            }
            if (((move_.get(k_target).is(s_all) && js::truthy(targets_.len())) && targets_.every([&](const V& t_, const V&) -> bool { return t_.get(k_volatiles).has(e_.get(k_volatile)); }))) {
              Battle_fail(self, {});
              break;
            }
            each_({(foe_.b() ? V::arr({foe_}) : (e_.get(k_toAllies).b() ? allies_ : (e_.get(k_toSelf).b() ? V::arr({user_}) : targets_))), V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if (((t_.get(k_fainted).b() || shielded_({t_})) || !Battle_effectConditionMet(self, {e_.get(k_condition), user_, t_}).b())) { return V(false); }
                const bool had_ = t_.get(k_volatiles).has(e_.get(k_volatile));
                if ((had_ && move_.get(k_target).is(s_all))) { return V(false); }
                if (((had_ && !move_.get(k_category).is(s_status)) && !self.get(k_data).get(k_volatiles).mGet(e_.get(k_volatile)).oget(k_refreshes).b())) {
                  Battle_bringDown(self, {t_, e_.get(k_volatile)});
                  return V(false);
                }
                if (js::optB(e_.get(k_unlessHas), [&](const V& o24) { return o24.some([&](const V& v_, const V&) -> bool { return t_.get(k_volatiles).has(v_); }); })) { return V(); }
                if (((e_.get(k_unlessFailed).b() && self.get(k_failSaid).b()) || (!move_.get(k_category).is(s_status) && immune_({t_})))) { return V(false); }
                if (!roll_({e_.get(k_chance)}).b()) { return V(false); }
                Battle_addVolatile(self, {user_, t_, e_.get(k_volatile), e_.get(k_turns), (!e_.get(k_substituteCost).isUndef() ? V::rec().p(k_cost, e_.get(k_substituteCost)).p(k_hp, e_.get(k_substituteHp).nnV([&] { return e_.get(k_substituteCost); })) : V())});
                if ((((e_.get(k_hpCost).b() && !had_) && t_.get(k_volatiles).has(e_.get(k_volatile))) && !user_.get(k_fainted).b())) {
                  const double cost_ = std::floor((user_.get(k_maxHp).n() * e_.get(k_hpCost).n()));
                  if ((cost_ >= user_.get(k_hp).n())) { Battle_faintSelf(self, {user_}); } else { user_.upd(k_hp, [&](const V& old25) { return V(old25.n() - cost_); }); }
                } return V(); })});
            break;
          }
        }
        case 3: {
          {
            const auto cure_ = [=](const Args& a) -> V { const V& c_ = a[0]; if (((c_.get(k_fainted).b() || !c_.get(k_status).b()) || (e_.get(k_statuses).b() && !e_.get(k_statuses).includes(c_.get(k_status))))) { return V(false); }
              c_.put(k_status, V::null());
              Battle_msg(self, {js::cat({c_.get(k_name), "'s status returned to normal!"})}); return V(); };
            if (e_.get(k_target).is(s_target)) {
              each_({targets_, V::fn([=](const Args& a) -> V { return cure_(a); })});
              break;
            }
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            each_({V::arr().a(user_).spread((e_.get(k_withAllies).b() ? Battle_ownSide(self, {user_}).get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.eq(user_)); }) : V::arr({}))), V::fn([=](const Args& a) -> V { return cure_(a); })});
            if ((self.get(k_effectMissed).b() && !e_.get(k_quiet).b())) { Battle_fail(self, {}); }
            break;
          }
        }
        case 4: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0); const V s_ = user_.get(k_status);
            if (((((!t_.b() || t_.get(k_fainted).b()) || !s_.b()) || t_.get(k_status).b()) || Battle_statusImmune(self, {t_, s_, user_}).b())) {
              Battle_fail(self, {});
              break;
            }
            Battle_inflictStatus(self, {t_, s_, user_});
            if (t_.get(k_status).b()) {
              user_.put(k_status, V::null());
              Battle_msg(self, {js::cat({user_.get(k_name), "'s status returned to normal!"})});
            }
            break;
          }
        }
        case 5: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((t_.b() && shielded_({t_}))) { break; }
            const V slot_ = ((((t_.b() && !t_.get(k_fainted).b()) && t_.get(k_lastMoveId).b()) && !t_.get(k_lastWasZ).b()) ? t_.get(k_ref).get(k_moves).find([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(t_.get(k_lastMoveId)); }) : V());
            const V n_ = (slot_.b() ? Battle_takePp(self, {slot_, e_.get(k_amount)}) : V(0.0));
            if ((!slot_.b() || !n_.b())) {
              Battle_fail(self, {});
              break;
            }
            Battle_msg(self, {js::cat({"It reduced the PP of ", t_.get(k_name), "'s ", GameData_getMove(self.get(k_data), {slot_.get(k_id)}).get(k_name), " by ", n_, "!"})});
            break;
          }
        }
        case 6: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((!t_.b() || t_.get(k_fainted).b())) { break; }
            const auto hk_ = [&](const Args& a) -> V { const V& id_ = a[0]; return self.get(k_data).get(k_abilities).mGet(id_).oget(k_hooks).nnV([&] { return V::rec(); }); };
            const auto nm_ = [&](const Args& a) -> V { const V& id_ = a[0]; return self.get(k_data).get(k_abilities).mGet(id_).oget(k_name).nn(id_); };
            const auto locked_ = [=](const Args& a) -> bool { const V& c_ = a[0]; return (!!hk_({c_.get(k_ability)}).get(k_cantBeReplaced).b() || !!Battle_heldOf(self, {c_}).oget(k_abilityShield).b()); };
            const auto kept_ = [&](const Args& a) -> bool { const V& c_ = a[0]; return (locked_({c_}) || !!hk_({c_.get(k_ability)}).get(k_keepsAgainstMoves).b()); };
            const V mode_ = e_.get(k_mode).nn(s_give);
            if (mode_.is(s_give)) {
              if (((!e_.get(k_ability).b() || t_.get(k_ability).eq(e_.get(k_ability))) || kept_({t_}))) {
                Battle_fail(self, {});
                break;
              }
              Battle_changeAbility(self, {t_, e_.get(k_ability)});
              Battle_msg(self, {js::cat({t_.get(k_name), " acquired ", nm_({t_.get(k_ability)}), "!"})});
              Battle_runSwitchInAbility(self, {t_});
            } else if (mode_.is(s_giveUsers)) {
              if (((t_.get(k_ability).eq(user_.get(k_ability)) || hk_({user_.get(k_ability)}).get(k_cantBeCopied).b()) || kept_({t_}))) {
                Battle_fail(self, {});
                break;
              }
              Battle_changeAbility(self, {t_, user_.get(k_ability)});
              Battle_msg(self, {js::cat({t_.get(k_name), " acquired ", nm_({t_.get(k_ability)}), "!"})});
              Battle_runSwitchInAbility(self, {t_});
            } else if (mode_.is(s_copyTargetToTeam)) {
              if (hk_({t_.get(k_ability)}).get(k_cantBeCopied).b()) {
                Battle_fail(self, {});
                break;
              }
              const V team_ = Battle_ownSide(self, {user_}).get(k_active).filter([&](const V& c_, const V&) -> bool { return (((!!c_.b() && !c_.get(k_fainted).b()) && !c_.get(k_ability).eq(t_.get(k_ability))) && !locked_({c_})); });
              if (!js::truthy(team_.len())) {
                Battle_fail(self, {});
                break;
              }
              for (js::Iter it26(team_); it26.next();) { const V c_ = it26.value();
                Battle_changeAbility(self, {c_, t_.get(k_ability)});
                Battle_msg(self, {js::cat({c_.get(k_name), " copied ", t_.get(k_name), "'s ", nm_({t_.get(k_ability)}), "!"})});
              }
              for (js::Iter it27(team_); it27.next();) { const V c_ = it27.value();
                Battle_runSwitchInAbility(self, {c_});
              }
            } else if (mode_.is(s_copyTarget)) {
              if (((t_.get(k_ability).eq(user_.get(k_ability)) || hk_({t_.get(k_ability)}).get(k_cantBeCopied).b()) || locked_({user_}))) {
                Battle_fail(self, {});
                break;
              }
              Battle_changeAbility(self, {user_, t_.get(k_ability)});
              Battle_msg(self, {js::cat({user_.get(k_name), " copied ", t_.get(k_name), "'s ", nm_({t_.get(k_ability)}), "!"})});
              Battle_runSwitchInAbility(self, {user_});
            } else {
              if (V::arr({t_, user_}).some([&](const V& c_, const V&) -> bool { return (hk_({c_.get(k_ability)}).get(k_cantBeSwapped).b() || Battle_heldOf(self, {c_}).oget(k_abilityShield).b()); })) {
                Battle_fail(self, {});
                break;
              }
              const V mine_ = user_.get(k_ability);
              BattleCreature_takeAbility(user_, {t_.get(k_ability)});
              BattleCreature_takeAbility(t_, {mine_});
              Battle_msg(self, {js::cat({user_.get(k_name), " swapped Abilities with its target!"})});
              Battle_runSwitchInAbility(self, {user_});
              Battle_runSwitchInAbility(self, {t_});
            }
            break;
          }
        }
        case 7: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = (((e_.get(k_copyTarget).b() || e_.get(k_fromFirstMove).b()) || e_.get(k_resistTargetLast).b()) ? user_ : targets_.at(0.0));
            const V src_ = targets_.at(0.0);
            if (((!t_.b() || t_.get(k_fainted).b()) || ((e_.get(k_copyTarget).b() || e_.get(k_resistTargetLast).b()) && !src_.b()))) {
              if (e_.get(k_resistTargetLast).b()) { Battle_fail(self, {}); }
              break;
            }
            V nt_;
            if (e_.get(k_copyTarget).b()) {
              nt_ = src_.get(k_bareTypes).filter([&](const V& x_, const V&) -> bool { return !x_.is(s__3); });
              if ((!js::truthy(nt_.len()) && src_.get(k_addedType).b())) { nt_ = V::arr({s_Normal_2}); }
            } else if (e_.get(k_resistTargetLast).b()) {
              const V lm_ = (((src_.b() && src_.get(k_lastMoveId).b()) && self.get(k_data).get(k_moves).has(src_.get(k_lastMoveId))) ? GameData_getMove(self.get(k_data), {src_.get(k_lastMoveId)}).get(k_type) : V::null());
              const V opts_ = (lm_.b() ? self.get(k_data).get(k_typechart).get(k_types).filter([&](const V& x_, const V&) -> bool { return (!user_.get(k_types).includes(x_) && (Battle_typeCell(self, {lm_, x_}).n() < 1.0)); }) : V::arr({}));
              nt_ = (js::truthy(opts_.len()) ? V::arr({opts_.at(f_randInt({self.get(k_rng), V(0.0), V((opts_.len() - 1.0))}))}) : V::arr({}));
            } else if (e_.get(k_fromFirstMove).b()) { nt_ = (user_.get(k_ref).get(k_moves).at(0.0).b() ? V::arr({GameData_getMove(self.get(k_data), {user_.get(k_ref).get(k_moves).at(0.0).get(k_id)}).get(k_type)}).filter([&](const V& x_, const V&) -> bool { return !user_.get(k_types).includes(x_); }) : V::arr({})); } else if (e_.get(k_addType).b()) { nt_ = (t_.get(k_types).includes(e_.get(k_addType)) ? V::arr({}) : V::arr({e_.get(k_addType)})); } else { nt_ = V::arr().spread(e_.get(k_types).nnV([&] { return V::arr({}); })); }
            const bool same_ = (!e_.get(k_copyTarget).b() && nt_.join(s__2).eq(t_.get(k_types).join(s__2)));
            if ((((same_ && e_.get(k_evenIfAlready).b()) && !t_.get(k_terastallized).b()) && !t_.get(k_hooks).get(k_typeFromItem).b())) { break; }
            if ((((!js::truthy(nt_.len()) || t_.get(k_terastallized).b()) || (t_.get(k_hooks).get(k_typeFromItem).b() && !e_.get(k_addType).b())) || same_)) {
              Battle_fail(self, {});
              break;
            }
            if (e_.get(k_addType).b()) { t_.put(k_addedType, e_.get(k_addType)); } else {
              BattleCreature_setTypes(t_, {nt_});
              if (e_.get(k_copyTarget).b()) { t_.put(k_addedType, src_.get(k_addedType)); }
            }
            if (e_.get(k_copyTarget).b()) { Battle_msg(self, {js::cat({user_.get(k_name), "'s type changed to match ", src_.get(k_name), "'s!"})}); } else if (e_.get(k_addType).b()) { Battle_msg(self, {js::cat({e_.get(k_addType), " type was added to ", t_.get(k_name), "!"})}); } else { Battle_msg(self, {js::cat({t_.get(k_name), " transformed into the ", nt_.join(s__2), " type!"})}); }
            break;
          }
        }
        case 8: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          for (js::Iter it28(self.get(k_sides).at(user_.get(k_side)).get(k_active)); it28.next();) { const V o_ = it28.value();
            const V ab_ = ((((o_.b() && !o_.eq(user_)) && !o_.get(k_fainted).b()) && move_.get(k_category).is(s_status)) ? Battle_soakFor(self, {user_, o_, move_.get(k_type), V(false)}) : V());
            if ((o_.b() && ab_.oget(k_by).oget(k_stats).b())) { Battle_boost(self, {o_, ab_.get(k_by).get(k_stats)}); }
          }
          if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message)}); }
          each_({self.get(k_sides).at(user_.get(k_side)).get(k_party).filter([&](const V& p_, const V&) -> bool { return !p_.get(k_taken).b(); }), V::fn([=](const Args& a) -> V { const V& p_ = a[0]; if ((p_.get(k_fainted).b() || !p_.get(k_status).b())) { return V(false); }
              if (((!p_.eq(user_) && move_.get(k_category).is(s_status)) && ((!!Battle_soakFor(self, {user_, p_, move_.get(k_type), V(false)}).b() || Battle_abilityImmune(self, {p_, move_, move_.get(k_type), user_}).b()) || Battle_subBlocks(self, {user_, p_, move_}).b()))) { return V(false); }
              p_.put(k_status, V::null());
              Battle_msg(self, {js::cat({p_.get(k_name), " was cured of its status!"})}); return V(); })});
          break;
        }
        case 9: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = (e_.get(k_toSelf).b() ? user_ : targets_.at(0.0).nn(user_));
            if ((!t_.eq(user_) && shielded_({t_}))) {
              self.put(k_effectMissed, V(true));
              break;
            }
            if (!roll_({e_.get(k_chance)}).b()) {
              self.put(k_effectMissed, V(true));
              break;
            }
            const V open_ = e_.get(k_stats).filter([&](const V& k_, const V&) -> bool { return ((e_.get(k_amount).n() < 0.0) ? (t_.get(k_boosts).at(k_).n() > -6.0) : (t_.get(k_boosts).at(k_).n() < 6.0)); });
            if ((t_.get(k_fainted).b() || !js::truthy(open_.len()))) {
              if (e_.get(k_quiet).b()) { self.put(k_effectMissed, V(true)); } else { Battle_fail(self, {}); }
              break;
            }
            if (!Battle_boost(self, {t_, V::rec().pv(open_.at(f_randInt({self.get(k_rng), V(0.0), V((open_.len() - 1.0))})), e_.get(k_amount)), user_}).b()) { missed_({}); }
            break;
          }
        }
        case 10: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((!t_.b() || t_.get(k_fainted).b())) { break; }
            for (js::Iter it29(e_.get(k_stats).nnV([&] { return js::objKeys(t_.get(k_boosts)); })); it29.next();) { const V k_ = it29.value();
              const V t30 = V::arr({t_.get(k_boosts).at(k_), user_.get(k_boosts).at(k_)}); user_.get(k_boosts).putAt(k_, t30.at(0.0)); t_.get(k_boosts).putAt(k_, t30.at(1.0));
            }
            Battle_msg(self, {js::opt(e_.get(k_message), [&](const V& o31) { return o31.replaceAll(s_name, user_.get(k_name)); }).nnV([&] { return js::cat({user_.get(k_name), " switched stat changes with its target!"}); })});
            break;
          }
        }
        case 11: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((!t_.b() || t_.get(k_fainted).b())) { break; }
            for (js::Iter it32(js::objKeys(t_.get(k_boosts))); it32.next();) { const V k_ = it32.value();
              user_.get(k_boosts).putAt(k_, t_.get(k_boosts).at(k_));
            }
            Battle_copyBoostVolatiles(self, {t_, user_});
            Battle_msg(self, {js::cat({user_.get(k_name), " copied ", t_.get(k_name), "'s stat changes!"})});
            break;
          }
        }
        case 12: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((!t_.b() || t_.get(k_fainted).b())) { break; }
            const V keys_ = js::objKeys(t_.get(k_boosts));
            if (keys_.every([&](const V& k_, const V&) -> bool { return t_.get(k_boosts).at(k_).eqN(0.0); })) {
              Battle_fail(self, {});
              break;
            }
            for (js::Iter it33(keys_); it33.next();) { const V k_ = it33.value();
              t_.get(k_boosts).putAt(k_, V(-t_.get(k_boosts).at(k_).n()).orV([&] { return V(0.0); }));
            }
            Battle_msg(self, {js::cat({t_.get(k_name), "'s stat changes were all reversed!"})});
            break;
          }
        }
        case 13: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((!t_.b() || t_.get(k_fainted).b())) { break; }
            for (js::Iter it34(e_.get(k_stats)); it34.next();) { const V k_ = it34.value();
              const double avg_ = std::floor((user_.get(k_stats).at(k_).add(t_.get(k_stats).at(k_)).n() / 2.0));
              user_.get(k_stats).putAt(k_, V(avg_));
              t_.get(k_stats).putAt(k_, V(avg_));
            }
            user_.put(k_rawStatsChanged, V(true));
            t_.put(k_rawStatsChanged, V(true));
            Battle_msg(self, {js::opt(e_.get(k_message), [&](const V& o35) { return o35.replaceAll(s_name, user_.get(k_name)); }).nnV([&] { return js::cat({user_.get(k_name), " shared its power with the target!"}); })});
            break;
          }
        }
        case 14: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            if (e_.get(k_own).b()) {
              Battle_tradeStats(self, {user_, e_.get(k_own)});
            } else {
              const V t_ = targets_.at(0.0);
              if ((!t_.b() || t_.get(k_fainted).b())) { break; }
              for (js::Iter it36(e_.get(k_stats).nnV([&] { return V::arr({}); })); it36.next();) { const V k_ = it36.value();
                const V t37 = V::arr({t_.get(k_stats).at(k_), user_.get(k_stats).at(k_)}); user_.get(k_stats).putAt(k_, t37.at(0.0)); t_.get(k_stats).putAt(k_, t37.at(1.0));
              }
              user_.put(k_rawStatsChanged, V(true));
              t_.put(k_rawStatsChanged, V(true));
            }
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message).replaceAll(s_name, user_.get(k_name))}); }
            break;
          }
        }
        case 15: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            if ((!t_.b() || t_.get(k_fainted).b())) { break; }
            const double avg_ = std::floor((user_.get(k_hp).add(t_.get(k_hp)).n() / 2.0));
            user_.put(k_hp, V(avg_));
            t_.put(k_hp, V(avg_));
            Battle_msg(self, {s_The_battlers_shared_their_pain});
            break;
          }
        }
        case 16: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V side_ = self.get(k_sides).at(user_.get(k_side)); const double slot_ = side_.get(k_active).indexOf(user_);
            if (((slot_ < 0.0) || !side_.get(k_party).some([&](const V& p_, const V&) -> bool { return (p_.get(k_able).b() && !p_.get(k_isActive).b()); }))) {
              Battle_fail(self, {});
              break;
            }
            self.get(k_healingWishes).push({V::rec().p(k_side, user_.get(k_side)).p(k_slot, V(slot_)).p(k_restorePp, V(!!e_.get(k_restorePp).b())).p(k_message, e_.get(k_message).nn(s_The_healing_wish_came_true_for_n)).p(k_stats, e_.get(k_stats))});
            Battle_faintSelf(self, {user_});
            break;
          }
        }
        case 17: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V p_ = self.get(k_sides).at(user_.get(k_side)).get(k_party).find([&](const V& m_, const V&) -> bool { return m_.get(k_fainted).b(); });
            if (!p_.b()) {
              Battle_fail(self, {});
              break;
            }
            const bool there_ = self.get(k_sides).at(user_.get(k_side)).get(k_active).includes(p_);
            if (there_) { BattleCreature_resetOnSwitchOut(p_, {}); }
            p_.put(k_hp, V(js::maxOf({1.0, std::floor((p_.get(k_maxHp).n() * e_.get(k_percent).n()))})));
            p_.put(k_status, V::null());
            Battle_msg(self, {js::cat({p_.get(k_name), " was revived and is ready to fight again!"})});
            if (there_) { Battle_comeBack(self, {p_}); }
            break;
          }
        }
        case 18: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V at_ = targets_.find([&](const V& t_, const V&) -> bool { return !t_.eq(user_); }).nnV([&] { return Battle_foeSide(self, {user_}).get(k_active).find([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); }); });
            const V sides_ = V::arr({V::arr({Battle_ownSide(self, {user_}), user_.get(k_name)})});
            self.put(k_effectMissed, V(true));
            if ((e_.get(k_sides).is(s_both) && !at_.oget(k_side).eq(user_.get(k_side)))) { sides_.push({V::arr({Battle_foeSide(self, {user_}), at_.oget(k_name).nn(s_the_foe_2)})}); }
            for (js::Iter it38(sides_); it38.next();) { const V side_ = it38.at(0); const V who_ = it38.at(1);
              for (js::Iter it39(V::arr().spread(side_.get(k_hazards))); it39.next();) { const V id_ = it39.at(0);
                side_.get(k_hazards).del(id_);
                self.put(k_effectMissed, V(false));
                Battle_msg(self, {js::cat({"The ", self.get(k_data).get(k_hazards).mGet(id_).oget(k_name).nn(id_), " around ", who_, "'s team disappeared!"})});
              }
            }
            if (at_.b()) { for (js::Iter it40(e_.get(k_conditions).nnV([&] { return V::arr({}); })); it40.next();) { const V id_ = it40.value();
                if (self.get(k_sides).at(at_.get(k_side)).get(k_conditions).del(id_)) {
                  self.put(k_effectMissed, V(false));
                  Battle_msg(self, {js::cat({at_.get(k_name), "'s team's ", self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_name).nn(id_), " wore off!"})});
                }
              } }
            for (js::Iter it41(e_.get(k_volatiles).nnV([&] { return V::arr({}); })); it41.next();) { const V v_ = it41.value();
              if (user_.get(k_volatiles).has(v_)) {
                user_.get(k_volatiles).del(v_);
                user_.get(k_volatileSource).del(v_);
                self.put(k_effectMissed, V(false));
                Battle_msg(self, {js::cat({user_.get(k_name), " was freed from ", self.get(k_data).get(k_volatiles).mGet(v_).oget(k_name).nn(v_), "!"})});
              }
            }
            if (e_.get(k_removesSubstitutes).b()) { for (js::Iter it42(Battle_allActive(self, {})); it42.next();) { const V c_ = it42.value();
                for (js::Iter it43(V::arr().spread(c_.get(k_volatiles))); it43.next();) { const V v_ = it43.at(0);
                  if (!self.get(k_data).get(k_volatiles).mGet(v_).oget(k_substitute).b()) { continue; }
                  c_.get(k_volatiles).del(v_);
                  c_.get(k_volatileSource).del(v_);
                  c_.put(k_substituteHp, V(0.0));
                  self.put(k_effectMissed, V(false));
                  Battle_msg(self, {js::cat({c_.get(k_name), "'s substitute faded!"})});
                }
              } }
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message).replaceAll(s_name, user_.get(k_name))}); }
            break;
          }
        }
        case 19: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            bool any_ = false;
            for (js::Iter it44(self.get(k_sides)); it44.next();) { const V side_ = it44.value();
              if ((e_.get(k_sides).is(s_both) || !side_.get(k_id).eq(user_.get(k_side)))) { for (js::Iter it45(e_.get(k_conditions)); it45.next();) { const V id_ = it45.value();
                  any_ = (side_.get(k_conditions).del(id_) || any_);
                } }
            }
            if (!any_) { Battle_fail(self, {}); } else if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message)}); }
            break;
          }
        }
        case 20: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V hit_ = targets_.filter([&](const V& x_, const V&) -> bool { return (!x_.get(k_fainted).b() && (x_.get(k_hp).n() > 1.0)); });
            if (!js::truthy(hit_.len())) {
              Battle_fail(self, {});
              break;
            }
            for (js::Iter it46(hit_); it46.next();) { const V x_ = it46.value();
              Battle_applyDamage(self, {x_, V((x_.get(k_hp).n() * e_.get(k_percent).n()))});
            }
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message)}); }
            break;
          }
        }
        case 21: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = (e_.get(k_partner).b() ? Battle_ownSide(self, {user_}).get(k_active).find([&](const V& x_, const V&) -> bool { return ((!!x_.b() && !x_.eq(user_)) && !x_.get(k_fainted).b()); }) : targets_.at(0.0)); const V q_ = self.get(k_turnQueue);
            const double at_ = ((t_.b() && q_.b()) ? q_.findIndex([&](const V& x_, const V& i2_) -> bool { return ((i2_.n() > self.get(k_turnPos).n()) && x_.get(k_c).eq(t_)); }) : -1.0);
            if (((!t_.b() || !q_.b()) || (at_ < 0.0))) {
              if (!e_.get(k_partner).b()) { Battle_fail(self, {}); }
              break;
            }
            if (e_.get(k_position).is(s_next)) { Battle_actNext(self, {q_.at(at_)}); } else {
              const V t47 = q_.splice({V(at_), V(1.0)}); const V entry_ = t47.at(0.0);
              entry_.put(k_order, c_ORDER().get(k_last));
              q_.push({entry_});
            }
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message).replaceAll(s_name, t_.get(k_name))}); }
            break;
          }
        }
        case 22: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0); const V q_ = self.get(k_turnQueue);
            const V id_ = (((t_.b() && !t_.get(k_fainted).b()) && !t_.get(k_lastWasZ).b()) ? t_.get(k_lastMoveId) : V::null());
            const double idx_ = ((t_.b() && id_.b()) ? t_.get(k_ref).get(k_moves).findIndex([&](const V& x_, const V&) -> bool { return x_.get(k_id).eq(id_); }) : -1.0);
            const V mv_ = ((id_.b() && self.get(k_data).get(k_moves).has(id_)) ? GameData_getMove(self.get(k_data), {id_}) : V());
            const V next_ = ((t_.b() && Battle_willMove(self, {t_}).b()) ? self.get(k_chosen).mGet(t_) : V());
            if (((((((((((!t_.b() || !q_.b()) || !mv_.b()) || (idx_ < 0.0)) || (t_.get(k_ref).get(k_moves).at(idx_).get(k_pp).n() <= 0.0)) || t_.get(k_locked).b()) || mv_.get(k_charge).b()) || mv_.get(k_recharge).b()) || (next_.oget(k_kind).is(s_move) && Battle_moveFor(self, {t_, next_}).get(k_preTurn).b())) || mv_.get(k_flags).includes(s_failinstruct)) || mv_.get(k_flags).includes(s_charge))) {
              Battle_fail(self, {});
              break;
            }
            q_.splice({self.get(k_turnPos).add(V(1.0)), V(0.0), V::rec().p(k_a, V::rec().p(k_kind, s_move).p(k_slot, V(self.get(k_sides).at(t_.get(k_side)).get(k_active).indexOf(t_))).p(k_moveIndex, V(idx_)).p(k_target, t_.get(k_lastAim))).p(k_c, t_).p(k_side, self.get(k_sides).at(t_.get(k_side))).p(k_order, c_ORDER().get(k_next)).p(k_edge, V(0.0)).p(k_prio, V(0.0)).p(k_spe, V(0.0)).p(k_tie, V(0.0))});
            Battle_msg(self, {js::cat({t_.get(k_name), " followed ", user_.get(k_name), "'s instructions!"})});
            break;
          }
        }
        case 23: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          if ((!self.get(k_effectWorked).b() || (user_.get(k_weightLost).add(V(1.0)).n() >= js::round((js::nnN(user_.get(k_species).get(k_weightKg), 0.0) * 10.0))))) {
            self.put(k_effectMissed, V(true));
            break;
          }
          user_.upd(k_weightLost, [&](const V& old48) { return old48.add(V((e_.get(k_kg).n() * 10.0))); });
          Battle_msg(self, {e_.get(k_message).replaceAll(s_name, user_.get(k_name))});
          break;
        }
        case 24: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            user_.inc(k_stockpile, 1.0);
            Battle_msg(self, {js::cat({user_.get(k_name), " stockpiled ", user_.get(k_stockpile), "!"})});
            const V before_ = V::rec().spread(user_.get(k_boosts));
            Battle_boost(self, {user_, e_.get(k_stats)});
            for (js::Iter it49(js::objKeys(e_.get(k_stats))); it49.next();) { const V k_ = it49.value();
              user_.get(k_stockpileGains).putAt(k_, V((user_.get(k_stockpileGains).at(k_).nn(V(0.0)).add(user_.get(k_boosts).at(k_)).n() - before_.at(k_).n())));
            }
            break;
          }
        }
        case 25: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const bool cures_ = ((!e_.get(k_curesStatusAt).isUndef() && (user_.get(k_stockpile).n() >= e_.get(k_curesStatusAt).n())) && !!user_.get(k_status).b());
            if (e_.get(k_heals).oget(k_length).b()) {
              if (((user_.get(k_hp).n() >= user_.get(k_maxHp).n()) && !cures_)) {
                Battle_fail(self, {});
                Battle_releaseStockpile(self, {user_});
                break;
              }
              if ((user_.get(k_hp).n() < user_.get(k_maxHp).n())) {
                Battle_healMI(self, {user_, f_modify({user_.get(k_maxHp), e_.get(k_heals).at((js::minOf({user_.get(k_stockpile).n(), e_.get(k_heals).len()}) - 1.0))})});
                Battle_msg(self, {js::cat({user_.get(k_name), " regained health!"})});
              }
            }
            if (cures_) {
              user_.put(k_status, V::null());
              Battle_msg(self, {js::cat({user_.get(k_name), "'s status returned to normal!"})});
            }
            Battle_releaseStockpile(self, {user_});
            break;
          }
        }
        case 26: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V eaters_ = (e_.get(k_ownOnly).b() ? V::arr({user_}) : Battle_allActive(self, {})).filter([&](const V& c_, const V&) -> bool { return (((!c_.get(k_fainted).b() && !!c_.get(k_item).b()) && !!Battle_heldOf(self, {c_}).oget(k_berry).b()) && Battle_canEatBerry(self, {c_}).b()); });
            if (!js::truthy(eaters_.len())) {
              Battle_fail(self, {});
              break;
            }
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message)}); }
            for (js::Iter it50(eaters_); it50.next();) { const V c_ = it50.value();
              const V id_ = c_.get(k_item);
              Battle_msg(self, {js::cat({c_.get(k_name), " ate its ", GameData_getItem(self.get(k_data), {id_}).get(k_name), "!"})});
              Battle_consumeItem(self, {c_});
              Battle_applyBerry(self, {c_, id_});
            }
            break;
          }
        }
        case 27: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V side_ = Battle_ownSide(self, {user_}); const double i2_ = side_.get(k_active).indexOf(user_);
            const double j_ = side_.get(k_active).findIndex([&](const V& c_, const V& k_) -> bool { return ((!k_.eqN(i2_) && !!c_.b()) && !c_.get(k_fainted).b()); });
            if (e_.get(k_stall).b()) {
              if (((user_.get(k_swapStreak).n() > 0.0) && !f_chance({self.get(k_rng), V(std::pow((1.0 / 3.0), js::minOf({6.0, user_.get(k_swapStreak).n()})))}).b())) {
                user_.put(k_swapStreak, V(0.0));
                Battle_fail(self, {});
                break;
              }
              user_.inc(k_swapStreak, 1.0);
              user_.put(k_swapTurn, self.get(k_turn));
            }
            if (((i2_ < 0.0) || (j_ < 0.0))) {
              Battle_fail(self, {});
              break;
            }
            const V ally_ = side_.get(k_active).at(j_);
            const V t51 = V::arr({ally_, user_}); side_.get(k_active).putAt(V(i2_), t51.at(0.0)); side_.get(k_active).putAt(V(j_), t51.at(1.0));
            for (js::Iter it52(self.get(k_turnQueue).nnV([&] { return V::arr({}); })); it52.next();) { const V q_ = it52.value();
              if (q_.get(k_c).eq(user_)) { q_.put(k_a, V::rec().spread(q_.get(k_a)).p(k_slot, V(j_))); } else if (q_.get(k_c).eq(ally_)) { q_.put(k_a, V::rec().spread(q_.get(k_a)).p(k_slot, V(i2_))); }
            }
            Battle_msg(self, {js::cat({user_.get(k_name), " and ", ally_.get(k_name), " switched places!"})});
            if ((e_.get(k_castle).b() && !side_.get(k_castled).b())) {
              side_.put(k_castled, V(true));
              Battle_msg(self, {e_.get(k_castle).get(k_message).replaceAll(s_name, user_.get(k_name)).replaceAll(s_ally, ally_.get(k_name))});
              Battle_boost(self, {user_, e_.get(k_castle).get(k_self)});
              Battle_boost(self, {ally_, e_.get(k_castle).get(k_ally), user_});
            }
            break;
          }
        }
        case 28: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.find([&](const V& x_, const V&) -> bool { return (!x_.eq(user_) && !x_.get(k_fainted).b()); });
            if ((!t_.b() || !Battle_transformInto(self, {user_, t_}).b())) { Battle_fail(self, {}); }
            break;
          }
        }
        case 29: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0); const double idx_ = user_.get(k_ref).get(k_moves).findIndex([&](const V& x_, const V&) -> bool { return x_.get(k_id).eq(move_.get(k_id)); });
            const V id_ = (((t_.b() && !t_.get(k_fainted).b()) && !t_.get(k_lastWasZ).b()) ? t_.get(k_lastMoveId) : V::null());
            const V mv_ = ((id_.b() && self.get(k_data).get(k_moves).has(id_)) ? GameData_getMove(self.get(k_data), {id_}) : V());
            if (((((user_.get(k_transformed).b() || (idx_ < 0.0)) || !mv_.b()) || mv_.get(k_flags).includes((e_.get(k_permanent).b() ? s_nosketch : s_failmimic))) || user_.get(k_ref).get(k_moves).some([&](const V& x_, const V&) -> bool { return x_.get(k_id).eq(mv_.get(k_id)); }))) {
              Battle_fail(self, {});
              break;
            }
            if (!e_.get(k_permanent).b()) { user_.get(k_mimicked).push({V::rec().p(k_index, V(idx_)).p(k_slot, user_.get(k_ref).get(k_moves).at(idx_))}); }
            user_.get(k_ref).get(k_moves).putAt(V(idx_), V::rec().p(k_id, mv_.get(k_id)).p(k_pp, mv_.get(k_pp)).p(k_maxPp, mv_.get(k_pp)));
            Battle_msg(self, {(e_.get(k_permanent).b() ? js::cat({user_.get(k_name), " sketched ", mv_.get(k_name), "!"}) : js::cat({user_.get(k_name), " learned ", mv_.get(k_name), "!"}))});
            break;
          }
        }
        case 30: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t53 = self.get(k_sides); const V a_ = t53.at(0.0); const V b_ = t53.at(1.0); const V going_ = V::arr({a_, b_}).mapV([&](const V& s_, const V&) -> V { return V::arr().spread(s_.get(k_conditions)).filter([&](const V& p55, const V&) -> bool { const V id_ = p55.at(0.0); return !self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_guards).b(); }); });
            if (((!a_.get(k_hazards).get(k_size).b() && !b_.get(k_hazards).get(k_size).b()) && !going_.some([&](const V& l_, const V&) -> bool { return js::truthy(l_.len()); }))) {
              Battle_fail(self, {});
              break;
            }
            const V t56 = V::arr({b_.get(k_hazards), a_.get(k_hazards)}); a_.put(k_hazards, t56.at(0.0)); b_.put(k_hazards, t56.at(1.0));
            for (js::Iter it57(V::arr({a_, b_}), js::Iter::Entries); it57.next();) { const V i2_ = it57.at(0); const V s_ = it57.at(1);
              for (js::Iter it58(going_.at(i2_)); it58.next();) { const V id_ = it58.at(0);
                s_.get(k_conditions).del(id_);
              }
            }
            for (js::Iter it59(V::arr({b_, a_}), js::Iter::Entries); it59.next();) { const V i2_ = it59.at(0); const V s_ = it59.at(1);
              for (js::Iter it60(going_.at(i2_)); it60.next();) { const V id_ = it60.at(0); const V n_ = it60.at(1);
                s_.get(k_conditions).mSet(id_, n_);
              }
            }
            Battle_msg(self, {js::cat({user_.get(k_name), " swapped the battle effects affecting each side of the field!"})});
            break;
          }
        }
        case 31: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.at(0.0);
            const auto goes_ = [&](const Args& a) -> V { const V& c_ = a[0]; const V& to_ = a[1]; return (!c_.get(k_item).b() ? V(true) : Battle_itemRemovable(self, {c_, to_})); };
            if ((((((!t_.b() || t_.get(k_fainted).b()) || (!user_.get(k_item).b() && !t_.get(k_item).b())) || !goes_({user_, t_}).b()) || !goes_({t_, user_}).b()) || (t_.get(k_item).b() && Battle_defHooks(self, {user_, t_}).get(k_stickyHold).b()))) {
              Battle_fail(self, {});
              break;
            }
            const V t61 = V::arr({t_.get(k_item), user_.get(k_item)}); user_.put(k_item, t61.at(0.0)); t_.put(k_item, t61.at(1.0));
            for (js::Iter it62(V::arr({user_, t_})); it62.next();) { const V c_ = it62.value();
              if (!c_.get(k_hooks).get(k_locksMove).b()) { c_.put(k_lockedMove, V::null()); }
            }
            Battle_msg(self, {js::cat({user_.get(k_name), " switched items with its target!"})});
            if (user_.get(k_item).b()) { Battle_msg(self, {js::cat({user_.get(k_name), " obtained ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), "."})}); }
            if (t_.get(k_item).b()) { Battle_msg(self, {js::cat({t_.get(k_name), " obtained ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), "."})}); }
            break;
          }
        }
        case 32: {
          each_({targets_, V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if ((((t_.get(k_fainted).b() || !t_.get(k_item).b()) || !Battle_itemRemovable(self, {t_}).b()) || Battle_defHooks(self, {user_, t_}).get(k_stickyHold).b())) { return V(false); }
              Battle_msg(self, {js::cat({user_.get(k_name), " corroded ", t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), "!"})});
              t_.put(k_item, V::null());
              if (e_.get(k_statsOnRemoval).b()) { Battle_boost(self, {t_, e_.get(k_statsOnRemoval), user_}); } return V(); })});
          break;
        }
        case 33: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          if ((user_.get(k_item).b() || !user_.get(k_lastConsumed).b())) {
            Battle_fail(self, {});
            break;
          }
          user_.put(k_item, user_.get(k_lastConsumed));
          user_.put(k_lastConsumed, V::null());
          Battle_msg(self, {js::cat({user_.get(k_name), " found one ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), "!"})});
          break;
        }
        case 34: {
          each_({targets_, V::fn([=](const Args& a) -> V { const V& t_ = a[0]; const double slot_ = self.get(k_sides).at(t_.get(k_side)).get(k_active).indexOf(t_);
              if (((t_.get(k_fainted).b() || (slot_ < 0.0)) || !roll_({e_.get(k_chance)}).b())) { return V(false); }
              if (self.get(k_wishes).some([&](const V& w_, const V&) -> bool { return (w_.get(k_side).eq(t_.get(k_side)) && w_.get(k_slot).eqN(slot_)); })) {
                Battle_fail(self, {});
                return V();
              }
              self.get(k_wishes).push({V::rec().p(k_side, t_.get(k_side)).p(k_slot, V(slot_)).p(k_from, user_.get(k_name)).p(k_amount, V(std::floor((user_.get(k_maxHp).n() * e_.get(k_percent).n())))).p(k_turns, e_.get(k_turns))}); return V(); })});
          break;
        }
        case 35: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            if (e_.get(k_bothSides).b()) {
              const V def2_ = self.get(k_data).get(k_hazards).mGet(e_.get(k_hazard));
              bool added_ = false;
              for (js::Iter it63(V::arr({Battle_foeSide(self, {user_}), Battle_ownSide(self, {user_})})); it63.next();) { const V sd_ = it63.value();
                const V cur2_ = sd_.get(k_hazards).mGet(e_.get(k_hazard)).nn(V(0.0));
                if ((cur2_.n() < def2_.get(k_maxLayers).n())) {
                  sd_.get(k_hazards).mSet(e_.get(k_hazard), V(js::minOf({def2_.get(k_maxLayers).n(), cur2_.add(e_.get(k_layers).nn(V(1.0))).n()})));
                  added_ = true;
                }
              }
              if (added_) { Battle_msg(self, {e_.get(k_message).nnV([&] { return js::cat({def2_.get(k_name), " scattered around both sides!"}); })}); } else { Battle_fail(self, {js::cat({def2_.get(k_name), " can't be stacked any higher."})}); }
              break;
            }
            const V side_ = Battle_foeSide(self, {user_});
            const V def_ = self.get(k_data).get(k_hazards).mGet(e_.get(k_hazard));
            const V cur_ = side_.get(k_hazards).mGet(e_.get(k_hazard)).nn(V(0.0));
            if ((cur_.n() >= def_.get(k_maxLayers).n())) {
              if (move_.get(k_category).is(s_status)) { Battle_fail(self, {js::cat({def_.get(k_name), " can't be stacked any higher."})}); }
              break;
            }
            side_.get(k_hazards).mSet(e_.get(k_hazard), V(js::minOf({def_.get(k_maxLayers).n(), cur_.add(e_.get(k_layers).nn(V(1.0))).n()})));
            Battle_msg(self, {js::cat({def_.get(k_name), " scattered around the opposing side!"})});
            const V sw_ = Battle_swallowedHazard(self, {e_.get(k_hazard)});
            if (sw_.oget(k_message).b()) { Battle_msg(self, {sw_.get(k_message)}); }
            break;
          }
        }
        case 36: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          if (self.get(k_weather).oget(k_id).eq(e_.get(k_weather))) { Battle_fail(self, {}); } else { Battle_setWeather(self, {e_.get(k_weather), e_.get(k_turns), user_}); }
          break;
        }
        case 37: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V open_ = js::opt(e_.get(k_oneOf), [&](const V& o65) { return o65.filter([&](const V& x_, const V&) -> bool { return !Battle_fieldIs(self, {V::arr({x_})}).b(); }); }); const V id_ = (open_.oget(k_length).b() ? open_.at(f_randInt({self.get(k_rng), V(0.0), V((open_.len() - 1.0))})) : e_.get(k_terrain));
            if (!Battle_fieldIs(self, {V::arr({id_})}).b()) { Battle_setTerrain(self, {id_, e_.get(k_turns), user_, V(false), (e_.get(k_whole).b() ? s_layer : V(false))}); } else if (move_.get(k_category).is(s_status)) { Battle_fail(self, {}); }
            break;
          }
        }
        case 38: {
          if (!once_.has(key_)) {
            once_.add1(key_);
            Battle_setPseudo(self, {e_.get(k_pseudo), e_.get(k_turns), V(true), V(true), user_});
          }
          break;
        }
        case 39: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V def_ = self.get(k_data).get(k_sideConditions).mGet(e_.get(k_condition));
            const V side_ = Battle_ownSide(self, {user_});
            const V left_ = side_.get(k_conditions).mGet(e_.get(k_condition));
            if ((!left_.isUndef() && e_.get(k_renews).b())) {
              side_.get(k_conditions).mSet(e_.get(k_condition), ((left_.n() > 0.0) ? V(js::maxOf({left_.n(), Battle_turnsFor(self, {e_.get(k_condition), e_.get(k_turns), user_, def_.get(k_defaultTurns)}).n()})) : left_));
              break;
            }
            if (!left_.isUndef()) {
              if (move_.get(k_category).is(s_status)) { Battle_fail(self, {}); } else { self.put(k_effectMissed, V(true)); }
              break;
            }
            if (def_.get(k_guards).oget(k_countsAsGuard).b()) { Battle_countGuard(self, {user_}); }
            Battle_raiseSide(self, {user_, e_.get(k_condition), Battle_turnsFor(self, {e_.get(k_condition), e_.get(k_turns), user_, def_.get(k_defaultTurns)})});
            break;
          }
        }
        case 40: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          if ((((user_.get(k_hp).n() >= user_.get(k_maxHp).n()) || (Battle_asleep(self, {user_}).b() && !e_.get(k_whileAsleep).b())) || Battle_statusImmune(self, {user_, s_slp, user_}).b())) {
            Battle_fail(self, {});
            break;
          }
          user_.put(k_status, s_slp);
          user_.put(k_sleepTurns, V(2.0));
          user_.put(k_toxicCounter, V(0.0));
          Battle_healMI(self, {user_, user_.get(k_maxHp)});
          Battle_msg(self, {js::cat({user_.get(k_name), " slept and became healthy!"})});
          break;
        }
        case 41: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          if (e_.get(k_targetOnly).b()) {
            for (js::Iter it66(targets_); it66.next();) { const V t_ = it66.value();
              if ((!t_.get(k_fainted).b() && !t_.eq(user_))) {
                t_.put(k_boosts, f_zeroBoosts({}));
                Battle_msg(self, {js::cat({t_.get(k_name), "'s stat changes were removed!"})});
              }
            }
            break;
          }
          for (js::Iter it67(Battle_allActive(self, {})); it67.next();) { const V c_ = it67.value();
            c_.put(k_boosts, f_zeroBoosts({}));
          }
          Battle_msg(self, {s_All_stat_changes_were_eliminated});
          break;
        }
        case 42: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.find([&](const V& x_, const V&) -> bool { return (!x_.get(k_fainted).b() && !x_.eq(user_)); });
            std::function<V(const Args&)> healUser_; healUser_ = [&](const Args& a) -> V {  if (((!e_.get(k_healUser).b() || (user_.get(k_hp).n() >= user_.get(k_maxHp).n())) || Battle_healBlocked(self, {user_}).b())) { return V(false); }
              Battle_healMI(self, {user_, V(std::ceil((user_.get(k_maxHp).n() * e_.get(k_healUser).n())))});
              Battle_msg(self, {js::cat({user_.get(k_name), " regained health!"})});
              return V(true); return V(); };
            if (((!t_.b() || !t_.get(k_status).b()) || (e_.get(k_statuses).b() && !e_.get(k_statuses).includes(t_.get(k_status))))) {
              if (e_.get(k_alwaysHealUser).b()) { self.put(k_effectMissed, V(!healUser_({}).b())); } else if (e_.get(k_quiet).b()) { self.put(k_effectMissed, V(true)); } else { Battle_fail(self, {}); }
              break;
            }
            t_.put(k_status, V::null());
            Battle_msg(self, {(e_.get(k_message).b() ? e_.get(k_message).replaceAll(s_name, t_.get(k_name)) : js::cat({t_.get(k_name), " was cured of its status!"}))});
            healUser_({});
            if (e_.get(k_selfStatsOnCure).b()) { Battle_boost(self, {user_, e_.get(k_selfStatsOnCure)}); }
            break;
          }
        }
        case 43: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V t_ = targets_.find([&](const V& x_, const V&) -> bool { return (!x_.get(k_fainted).b() && !x_.eq(user_)); });
            if ((!t_.b() || (t_.get(k_boosts).at(e_.get(k_stat)).n() <= -6.0))) {
              Battle_fail(self, {});
              over_ = true;
              break;
            }
            const double amt_ = js::round(js::NN{js::NN{Battle_stagedStat(self, {t_, e_.get(k_stat)}).n(), js::nnN(e_.get(k_multiplier), 1.0)}.mul(), Battle_drainBoost(self, {user_}).n()}.mul());
            if (t_.get(k_hooks).get(k_drainHurts).b()) {
              Battle_oozeHurts(self, {user_, t_, V(amt_)});
              break;
            }
            if (((user_.get(k_hp).n() >= user_.get(k_maxHp).n()) || Battle_healBlocked(self, {user_}).b())) {
              self.put(k_effectMissed, V(true));
              break;
            }
            Battle_healMI(self, {user_, V(amt_)});
            Battle_msg(self, {js::cat({user_.get(k_name), " regained health!"})});
            break;
          }
        }
        case 44: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          Battle_setRandomType(self, {user_, V(false)});
          break;
        }
        case 45: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V nt_ = Battle_naturalType(self, {}).nnV([&] { return e_.get(k_fallback); });
            if (((!nt_.b() || user_.get(k_typesSettled).b()) || ((user_.get(k_types).len() == 1.0) && user_.get(k_types).at(0.0).eq(nt_)))) {
              Battle_fail(self, {});
              break;
            }
            BattleCreature_setTypes(user_, {V::arr({nt_})});
            Battle_msg(self, {js::cat({user_.get(k_name), " became the ", nt_, " type!"})});
            break;
          }
        }
        case 46: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V gt_ = Battle_fieldParts(self, {}).reduce([&](const V& g_, const V& p_, const V&) -> V { return p_.get(k_mods).get(k_guardType).nn(g_); }, V()).nnV([&] { return Battle_naturalType(self, {}); });
            if (((!gt_.b() || user_.get(k_fainted).b()) || (user_.get(k_typeGuard).oget(k_type).eq(gt_) && user_.get(k_typeGuard).get(k_multiplier).eq(e_.get(k_multiplier))))) {
              self.put(k_effectMissed, V(true));
              break;
            }
            user_.put(k_typeGuard, V::rec().p(k_type, gt_).p(k_multiplier, e_.get(k_multiplier)));
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message).replaceAll(s_name, user_.get(k_name)).replaceAll(s_type, gt_)}); }
            break;
          }
        }
        case 47: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            const V pal_ = Battle_allyOf(self, {user_});
            if ((e_.get(k_needsAlly).b() && (!pal_.b() || pal_.get(k_fainted).b()))) {
              Battle_fail(self, {});
              break;
            }
            Battle_msg(self, {(e_.get(k_message).b() ? e_.get(k_message).replaceAll(s_name, user_.get(k_name)).replaceAll(s_target_2, pal_.oget(k_name).nn(s_)) : s_But_nothing_happened)});
            break;
          }
        }
        case 48: {
          {
            each_({targets_, V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if ((((!user_.get(k_item).b() || t_.get(k_item).b()) || t_.get(k_fainted).b()) || !Battle_itemRemovable(self, {user_, t_}).b())) {
                  Battle_fail(self, {});
                  return V();
                }
                t_.put(k_item, user_.get(k_item));
                user_.put(k_item, V::null());
                Battle_msg(self, {js::cat({t_.get(k_name), " received ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " from ", user_.get(k_name), "!"})}); return V(); })});
            break;
          }
        }
        case 49: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            if (!self.get(k_turnRetypes).some([&](const V& r_, const V&) -> bool { return (r_.get(k_turn).eq(self.get(k_turn)) && r_.get(k_from).eq(e_.get(k_from))); })) { self.get(k_turnRetypes).push({V::rec().p(k_turn, self.get(k_turn)).p(k_from, e_.get(k_from)).p(k_to, e_.get(k_to))}); }
            if (e_.get(k_message).b()) { Battle_msg(self, {e_.get(k_message)}); }
            break;
          }
        }
        case 50: {
          {
            if (once_.has(key_)) { break; }
            once_.add1(key_);
            if (user_.get(k_side).eqN(0.0)) { Battle_raisePrize(self, {s_move, e_.get(k_multiplier)}); }
            Battle_msg(self, {e_.get(k_message).nn(s_Everyone_is_caught_up_in_the_hap)});
            break;
          }
        }
        case 51: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          if (((e_.get(k_passSubstitute).b() && self.get(k_failSaid).b()) || (e_.get(k_ifStatsMoved).b() && !statsMoved_))) {
            self.put(k_effectMissed, V(true));
            break;
          }
          if ((!js::truthy(Battle_benchFor(self, {user_.get(k_side)}).len()) && !((e_.get(k_fleesWild).b() && self.get(k_opts).get(k_wild).b()) && user_.get(k_side).eqN(1.0)))) {
            if ((move_.get(k_category).is(s_status) && !self.get(k_effectWorked).b())) { Battle_fail(self, {}); } else { self.put(k_effectMissed, V(true)); }
            break;
          }
          self.put(k_selfSwitch, V::rec().p(k_c, user_).p(k_passBoosts, (e_.get(k_passSubstitute).b() ? s_substitute : V(!!e_.get(k_passBoosts).b()))).p(k_fleesWild, V(!!e_.get(k_fleesWild).b())));
          break;
        }
        case 52: {
          each_({targets_, V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if ((((t_.get(k_fainted).b() || t_.eq(user_)) || user_.get(k_fainted).b()) || self.get(k_ended).b())) { return V(false); }
              const bool quiet_ = !move_.get(k_category).is(s_status);
              const V bfs_ = Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_blocksForcedSwitches).b(); }).oget(k_mods).oget(k_blocksForcedSwitches);
              if ((bfs_.b() && !Battle_standsFirm(self, {t_, user_}).b())) {
                if (!quiet_) { Battle_fail(self, {js::opt(bfs_.get(k_message), [&](const V& o68) { return o68.replaceAll(s_name, t_.get(k_name)); })}); }
                return V(false);
              }
              if (((bfs_.b() || Battle_standsFirm(self, {t_, user_}).b()) || !(self.get(k_opts).get(k_wild).b() || js::truthy(Battle_benchFor(self, {t_.get(k_side)}).len())))) {
                if (!quiet_) { Battle_fail(self, {}); }
                return V(false);
              }
              if (!self.get(k_pendingDrags).includes(t_)) { self.get(k_pendingDrags).push({t_}); } return V(); })});
          break;
        }
        case 53: {
          if (once_.has(key_)) { break; }
          once_.add1(key_);
          {
            const V w_ = Battle_weatherAt(self, {user_, user_});
            V pct_ = (((w_.b() && e_.get(k_weather).b()) && e_.get(k_weather).hasKey(w_)) ? e_.get(k_weather).at(w_) : ((w_.b() && !e_.get(k_otherWeather).isUndef()) ? e_.get(k_otherWeather) : e_.get(k_percent)));
            V rounding_ = e_.get(k_rounding);
            for (js::Iter it69(e_.get(k_terrain).nnV([&] { return V::rec(); }), js::Iter::Props); it69.next();) { const V id_ = it69.at(0); const V tp_ = it69.at(1);
              if (Battle_terrainAt(self, {V::arr({id_}), user_}).b()) {
                pct_ = tp_;
                rounding_ = s_halfDown;
              }
            }
            const V pals_ = (e_.get(k_withAllies).b() ? Battle_ownSide(self, {user_}).get(k_active).filter([&](const V& x_, const V&) -> bool { return ((!!x_.b() && !x_.eq(user_)) && !x_.get(k_fainted).b()); }) : V::arr({}));
            const V list_ = (e_.get(k_target).is(s_target) ? targets_.filter([&](const V& t_, const V&) -> bool { return !t_.get(k_fainted).b(); }) : V::arr().a(user_).spread(pals_));
            each_({list_, V::fn([=, &rounding_, &pct_](const Args& a) -> V { const V& c_ = a[0]; if ((move_.get(k_category).is(s_status) && (c_.get(k_hp).n() >= c_.get(k_maxHp).n()))) {
                  Battle_fail(self, {js::cat({c_.get(k_name), "'s HP is full!"})});
                  return V();
                }
                if (Battle_healBlocked(self, {c_}).b()) {
                  Battle_fail(self, {});
                  return V();
                }
                Battle_healMI(self, {c_, (rounding_.is(s_up) ? V(std::ceil((c_.get(k_maxHp).n() * pct_.n()))) : (rounding_.is(s_halfDown) ? f_modify({c_.get(k_maxHp), pct_}) : V(js::round((c_.get(k_maxHp).n() * pct_.n())))))});
                if (!c_.eq(user_)) { Battle_msg(self, {js::cat({c_.get(k_name), "'s HP was restored."})}); } return V(); })});
          }
          break;
        }
      } }
    if (!self.get(k_effectMissed).b()) { self.put(k_effectWorked, V(true)); }
  }
  if ((move_.get(k_category).is(s_status) && move_.get(k_onHitEffects).oget(k_length).b())) {
    if (self.get(k_effectWorked).b()) { self.put(k_failSaid, V(false)); } else if (!self.get(k_failSaid).b()) { Battle_fail(self, {}); }
  }
  self.put(k_effectWorked, workedBefore_); return V();
}

V Battle_tradeStats(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& pair_ = a[1];
  const V a_ = pair_.at(0.0); const V b_ = pair_.at(1.0);
  const V t1 = V::arr({c_.get(k_stats).at(b_), c_.get(k_stats).at(a_)}); c_.get(k_stats).putAt(a_, t1.at(0.0)); c_.get(k_stats).putAt(b_, t1.at(1.0));
  c_.put(k_rawStatsChanged, V(true));
  c_.put(k_statTrick, (c_.get(k_statTrick).b() ? V::null() : pair_)); return V();
}

V Battle_slipsPast(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1];
  return V((!!user_.get(k_hooks).get(k_infiltrator).b() && !user_.get(k_side).eq(t_.get(k_side)))); return V();
}

V Battle_statusShield(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& s_ = a[1]; const V& source_ = a[2];
  if (((source_.b() && !source_.eq(t_)) && !Battle_slipsPast(self, {source_, t_}).b())) {
    for (js::Iter it1(Battle_ownSide(self, {t_}).get(k_conditions)); it1.next();) { const V id_ = it1.at(0);
      const V d_ = self.get(k_data).get(k_sideConditions).mGet(id_);
      if (d_.oget(k_blocksStatus).b()) { return js::cat({t_.get(k_name), " is protected by ", d_.get(k_name), "!"}); }
    }
  }
  const V td_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  if (((js::optB(td_.oget(k_preventStatus), [&](const V& o2) { return o2.includes(s_); }) && Battle_isGrounded(self, {t_}).b()) && !Battle_hiddenIn(self, {t_}).b())) { return js::cat({t_.get(k_name), " is protected by the ", td_.get(k_name), "!"}); }
  return Battle_fieldStatusShield(self, {t_, s_}); return V();
}

V Battle_fieldStatusShield(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& s_ = a[1];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    for (js::Iter it2(p_.get(k_mods).get(k_statusImmunities).nnV([&] { return V::arr({}); })); it2.next();) { const V si_ = it2.value();
      if (((si_.get(k_blocks).includes(s_) || (s_.is(s_tox) && si_.get(k_blocks).includes(s_psn))) && Battle_creatureOk(self, {t_, si_}).b())) { return si_.get(k_message).nn(s_name_is_protected_by_the_field).replaceAll(s_name, t_.get(k_name)).replaceAll(s_field, p_.get(k_field).get(k_name)); }
    }
  }
  return V::null(); return V();
}

V Battle_uproarActive(const V& self, const Args& a) {
  return V(Battle_allActive(self, {}).some([&](const V& c_, const V&) -> bool { return ((!c_.get(k_fainted).b() && !!c_.get(k_locked).b()) && !!self.get(k_data).get(k_moves).mGet(c_.get(k_locked).get(k_moveId)).oget(k_lockTurns).oget(k_blocksSleep).b()); })); return V();
}

V Battle_wakeForUproar(const V& self, const Args& a) {
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    if ((!c_.get(k_fainted).b() && c_.get(k_status).is(s_slp))) {
      c_.put(k_status, V::null());
      Battle_msg(self, {js::cat({c_.get(k_name), " woke up in the uproar!"})});
    }
  } return V();
}

V Battle_statusWarded(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& s_ = a[1]; const V& source_ = a[2];
  const auto covers_ = [&](const Args& a) -> bool { const V& list_ = a[0]; return !!js::optB(list_, [&](const V& o4) { return o4.some([&](const V& x_, const V&) -> bool { return (x_.eq(s_) || (s_.is(s_tox) && x_.is(s_psn))); }); }); };
  if ((!s_.is(s_confusion) && Battle_allyGuardFor(self, {t_, source_}).b())) { return V(true); }
  if (Battle_ownSide(self, {t_}).get(k_active).some([&](const V& g_, const V&) -> bool { return ((g_.b() && !g_.get(k_fainted).b()) && covers_({Battle_defHooks(self, {source_, g_}).get(k_allyStatusImmunities)})); })) { return V(true); }
  if (Battle_ownSide(self, {t_}).get(k_active).some([&](const V& g_, const V&) -> bool { return ((g_.b() && !g_.get(k_fainted).b()) && js::optB(Battle_defHooks(self, {source_, g_}).get(k_sideStatusImmunities), [&](const V& o5) { return o5.some([&](const V& w_, const V&) -> bool { return (covers_({w_.get(k_blocks)}) && Battle_condOk(self, {t_, w_}).b()); }); })); })) { return V(true); }
  const V own_ = Battle_defHooks(self, {source_, t_});
  return V((covers_({own_.get(k_statusImmunities)}) || !!js::optB(own_.get(k_statusImmunitiesWhen), [&](const V& o6) { return o6.some([&](const V& w_, const V&) -> bool { return (covers_({w_.get(k_blocks)}) && Battle_condOk(self, {t_, w_}).b()); }); }))); return V();
}

V Battle_statusImmune(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& s_ = a[1]; const V& source_ = a[2];
  if ((s_.is(s_slp) && Battle_uproarActive(self, {}).b())) { return V(true); }
  if (js::optB(self.get(k_data).get(k_weather).mGet(Battle_weatherFor(self, {t_}).nn(s_)).oget(k_preventsStatus), [&](const V& o1) { return o1.includes(s_); })) { return V(true); }
  if ((Battle_statusWarded(self, {t_, s_, source_}).b() || Battle_statusShield(self, {t_, s_, source_}).b())) { return V(true); }
  const V past_ = source_.oget(k_hooks).oget(k_ignoreStatusImmunity);
  if (((past_.eqB(true) || (past_.b() && past_.includes(s_))) || self.get(k_statusTypeBypass).b())) { return V(false); }
  const V im_ = self.get(k_data).get(k_typechart).get(k_statusImmunities);
  const V list_ = im_.oat(s_).nnV([&] { return (s_.is(s_tox) ? im_.oget(k_psn) : V()); });
  return V(!!js::optB(list_, [&](const V& o2) { return o2.some([&](const V& ty_, const V&) -> bool { return t_.get(k_types).includes(ty_); }); })); return V();
}

V Battle_inflictStatus(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& s_ = a[1]; const V& source_ = a[2];
  if ((t_.get(k_status).b() || t_.get(k_fainted).b())) { return V(); }
  const V shield_ = Battle_statusShield(self, {t_, s_, source_});
  if (shield_.b()) {
    if (source_.b()) { Battle_fail(self, {shield_}); }
    return V();
  }
  if (Battle_statusImmune(self, {t_, s_, source_}).b()) {
    if (source_.b()) { Battle_fail(self, {js::cat({"It doesn't affect ", t_.get(k_name), "..."})}); }
    return V();
  }
  t_.put(k_status, s_);
  if (s_.is(s_slp)) { t_.put(k_sleepTurns, f_randInt({self.get(k_rng), V(1.0), V(3.0)})); }
  if (s_.is(s_tox)) { t_.put(k_toxicCounter, V(0.0)); }
  const V names_ = V::rec().p(k_brn, s_burned).p(k_par, s_paralyzed).p(k_psn, s_poisoned).p(k_tox, s_badly_poisoned).p(k_slp, s_asleep).p(k_frz, s_frozen).p(k_ptr, s_petrified);
  Battle_msg(self, {js::cat({t_.get(k_name), " is ", names_.at(s_), "!"})});
  const V undone_ = (t_.get(k_transformed).b() ? V() : t_.get(k_species).get(k_undoneBy));
  if (undone_.oget(k_status).eq(s_)) {
    BattleCreature_settleForm(t_, {undone_.get(k_form), V(true)});
    Battle_msg(self, {js::cat({t_.get(k_name), " changed to ", t_.get(k_species).get(k_name), "!"})});
  }
  const V pp_ = source_.oget(k_hooks).oget(k_onPoisonInflicted);
  if (((((pp_.b() && !source_.eq(t_)) && (s_.is(s_psn) || s_.is(s_tox))) && self.get(k_currentMoveUser).eq(source_)) && !t_.get(k_volatiles).has(pp_.get(k_volatile)))) { Battle_aside(self, {V::fn([=](const Args& a) -> V {  return Battle_addVolatile(self, {source_, t_, pp_.get(k_volatile)}); })}); }
  if (((((((source_.b() && !source_.eq(t_)) && t_.get(k_hooks).get(k_synchronize).b()) && !s_.is(s_slp)) && !s_.is(s_frz)) && !source_.get(k_status).b()) && !source_.get(k_fainted).b())) {
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {t_}), "] ", t_.get(k_name), " passed the status on!"})});
    Battle_aside(self, {V::fn([=](const Args& a) -> V {  return Battle_inflictStatus(self, {source_, s_, t_}); })});
  }
  const V cure_ = Battle_heldOf(self, {t_}).oget(k_curesStatus);
  if ((((cure_.eqB(true) || (cure_.isArr() && cure_.includes(s_))) && Battle_canEatBerry(self, {t_}).b()) && !Battle_spoils(self, {t_}).b())) {
    Battle_msg(self, {js::cat({t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " cured its status!"})});
    Battle_consumeItem(self, {t_});
    t_.put(k_status, V::null());
  } return V();
}

V Battle_effectConditionMet(const V& self, const Args& a) {
  const V& cond_ = a[0]; const V& user_ = a[1]; const V& t_ = a[2];
  const V g1_ = user_.get(k_ref).get(k_gender); const V g2_ = t_.get(k_ref).get(k_gender);
  { static const js::Cases cases1{"", "oppositeGender", "sameGender", "targetFemale", "targetMale"};
    const V on2 = cond_;
    switch (on2.isUndef() ? 0 : cases1.of(on2)) {
      case 0: {
        return V(true);
      }
      case 1: {
        return V(((!g1_.is(s_N) && !g2_.is(s_N)) && !g1_.eq(g2_)));
      }
      case 2: {
        return V((!g1_.is(s_N) && g1_.eq(g2_)));
      }
      case 3: {
        return V(g2_.is(s_F));
      }
      case 4: {
        return V(g2_.is(s_M));
      }
      default: {
        return V(false);
      }
    } } return V();
}

V Battle_bringDown(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& v_ = a[1];
  if ((!c_.get(k_locked).oget(k_invulnerable).b() || !js::optB(self.get(k_data).get(k_volatiles).mGet(v_).oget(k_endsInvulnerable), [&](const V& o1) { return o1.includes(c_.get(k_locked).get(k_invulnerable)); }))) { return V(false); }
  c_.put(k_locked, V::null());
  Battle_freeCarried(self, {c_, V(true)});
  Battle_cancelMove(self, {c_});
  return V(true); return V();
}

V Battle_addVolatile(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; V v_ = a[2]; const V& turns_ = a[3]; const V& sub_ = a[4];
  v_ = c_VOLATILE_ALIASES().at(v_).nnV([&] { return v_; });
  const auto turnCount_ = [&](const Args& a) -> V { const V& d2_ = a[0]; return (d2_.isArr() ? f_randInt({self.get(k_rng), d2_.at(0.0), d2_.at(1.0)}) : d2_); };
  if (js::optB(Battle_defHooks(self, {user_, t_}).get(k_volatileImmunities), [&](const V& o1) { return o1.includes(v_); })) {
    if (!v_.is(s_flinch)) { Battle_fail(self, {js::cat({"[", Battle_abilityName(self, {t_}), "] ", t_.get(k_name), " is unaffected!"})}); }
    return V();
  }
  const V veil_ = Battle_ownSide(self, {t_}).get(k_active).find([&](const V& g_, const V&) -> bool { return (((g_.b() && !g_.eq(t_)) && !g_.get(k_fainted).b()) && js::optB(Battle_defHooks(self, {user_, g_}).get(k_allyVolatileImmunities), [&](const V& o3) { return o3.includes(v_); })); });
  if (veil_.b()) {
    Battle_fail(self, {js::cat({"[", Battle_abilityName(self, {veil_}), "] ", t_.get(k_name), " is unaffected!"})});
    return V();
  }
  {
    const V why_ = Battle_fieldStatusShield(self, {t_, v_});
    if (why_.b()) {
      Battle_fail(self, {why_});
      return V();
    }
  }
  const V def_ = self.get(k_data).get(k_volatiles).mGet(v_);
  if (def_.b()) {
    if (js::optB(def_.get(k_immuneTypes), [&](const V& o4) { return o4.some([&](const V& x_, const V&) -> bool { return t_.get(k_types).includes(x_); }); })) {
      Battle_fail(self, {js::cat({"It doesn't affect ", t_.get(k_name), "..."})});
      return V();
    }
    if ((def_.get(k_shieldAs).b() && !t_.eq(user_))) {
      const V why_ = Battle_statusShield(self, {t_, def_.get(k_shieldAs), user_}).nnV([&] { return (Battle_statusWarded(self, {t_, def_.get(k_shieldAs), user_}).b() ? js::cat({"It doesn't affect ", t_.get(k_name), "..."}) : V::null()); });
      if (why_.b()) {
        Battle_fail(self, {why_});
        return V();
      }
    }
    if ((def_.get(k_needsNoStatus).b() && t_.get(k_status).b())) {
      Battle_fail(self, {});
      return V();
    }
    if (((def_.get(k_needsStatus).b() && !Battle_hasStatus(self, {t_, def_.get(k_needsStatus)}).b()) && !Battle_statusWaived(self, {v_}).b())) {
      Battle_fail(self, {});
      return V();
    }
    if ((def_.get(k_immuneSpecies).oget(k_length).b() && BattleCreature_isOf(t_, {def_.get(k_immuneSpecies)}).b())) {
      Battle_fail(self, {js::cat({"It doesn't affect ", t_.get(k_name), "..."})});
      return V();
    }
    if ((def_.get(k_sureHitAgainst).is(s_source) && Battle_allActive(self, {}).some([&](const V& o_, const V&) -> bool { return o_.get(k_volatileSource).mGet(v_).oget(k_c).eq(user_); }))) {
      Battle_fail(self, {});
      return V();
    }
    if ((def_.get(k_airborne).b() && Battle_forcedGrounded(self, {t_}).b())) {
      Battle_fail(self, {});
      return V();
    }
    if ((def_.get(k_suppressesAbility).b() && (self.get(k_data).get(k_abilities).mGet(t_.get(k_ability)).oget(k_hooks).oget(k_cantBeReplaced).b() || Battle_heldOf(self, {t_}).oget(k_abilityShield).b()))) {
      Battle_fail(self, {});
      return V();
    }
  }
  if (((def_.oget(k_onlyIfAirborne).b() && !Battle_bringDown(self, {t_, v_}).b()) && Battle_isGrounded(self, {t_}).b())) { return V(); }
  if (((def_.oget(k_refreshes).b() && def_.get(k_duration).isNum()) && t_.get(k_volatiles).has(v_))) {
    t_.get(k_volatiles).mSet(v_, turnCount_({turns_}).nnV([&] { return def_.get(k_duration); }));
    if (def_.get(k_startMessage).b()) { Battle_msg(self, {Battle_fmtVolatile(self, {def_.get(k_startMessage), t_, def_}).replaceAll(s_source_2, user_.get(k_name))}); }
    return V();
  }
  if ((t_.get(k_volatiles).has(v_) && self.get(k_effectWorked).b())) {
    self.put(k_effectMissed, V(true));
    return V();
  }
  if (t_.get(k_volatiles).has(v_)) {
    Battle_fail(self, {(def_.oget(k_substitute).b() ? js::cat({t_.get(k_name), " already has a substitute!"}) : V())});
    return V();
  }
  if (v_.is(s_infatuation)) {
    const V g1_ = user_.get(k_ref).get(k_gender); const V g2_ = t_.get(k_ref).get(k_gender);
    if (((g1_.is(s_N) || g2_.is(s_N)) || g1_.eq(g2_))) {
      Battle_fail(self, {});
      return V();
    }
  }
  V moveName_ = s_;
  if (def_.oget(k_substitute).b()) {
    const double cost_ = (sub_.b() ? std::ceil((t_.get(k_maxHp).n() * sub_.get(k_cost).n())) : std::floor((t_.get(k_maxHp).n() * def_.get(k_substitute).get(k_costPercent).n())));
    if ((t_.get(k_hp).n() <= cost_)) {
      Battle_fail(self, {s_But_it_does_not_have_enough_HP_l});
      return V();
    }
    t_.put(k_hp, V((t_.get(k_hp).n() - cost_)));
    t_.put(k_substituteHp, (sub_.b() ? V(std::floor((t_.get(k_maxHp).n() * sub_.get(k_hp).n()))) : V(cost_)));
    for (js::Iter it5(def_.get(k_endsVolatiles).nnV([&] { return V::arr({}); })); it5.next();) { const V x_ = it5.value();
      if (t_.get(k_volatiles).del(x_)) { t_.get(k_volatileSource).del(x_); }
    }
  }
  if ((def_.oget(k_disablesLastMove).b() || def_.oget(k_locksLastMove).b())) {
    const V last_ = (t_.get(k_lastWasZ).b() ? V::null() : t_.get(k_lastMoveId));
    if ((((!last_.b() || last_.eq(Battle_get_fallbackMove(self).get(k_id))) || !t_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return (m_.get(k_id).eq(last_) && (m_.get(k_pp).n() > 0.0)); })) || (def_.get(k_notForFlag).b() && GameData_getMove(self.get(k_data), {last_}).get(k_flags).includes(def_.get(k_notForFlag))))) {
      Battle_fail(self, {});
      return V();
    }
    if (def_.get(k_disablesLastMove).b()) { t_.put(k_disabledMove, last_); } else { t_.put(k_encoreMove, last_); }
    moveName_ = GameData_getMove(self.get(k_data), {last_}).get(k_name);
  }
  const V d_ = def_.oget(k_duration);
  const V fieldTurns_ = Battle_fieldParts(self, {}).reduce([&](const V& n2_, const V& p_, const V&) -> V { return p_.get(k_mods).get(k_volatileTurns).oat(v_).nn(n2_); }, V());
  const V setTurns_ = turns_.nnV([&] { return (!t_.eq(user_) ? Battle_heldOf(self, {user_}).oget(k_volatileTurns).oat(v_) : V()); }).nn(fieldTurns_);
  V n_ = turnCount_({setTurns_.nn(d_)}).nn(V(-1.0));
  if ((setTurns_.isUndef() && (n_.n() > 0.0))) {
    const V toMove_ = Battle_willMove(self, {t_});
    if (((def_.oget(k_extraTurnIfMoved).b() && t_.get(k_activeTurns).b()) && !toMove_.b())) { n_ = V(n_.n() + 1.0); }
    if ((def_.oget(k_shorterIfNotMoved).b() && (toMove_.b() || self.get(k_currentMoveUser).eq(t_)))) { n_ = V(n_.n() + -1.0); }
  }
  const V gas_ = (def_.oget(k_suppressesAbility).b() ? Battle_gasOf(self, {t_}) : V::null());
  t_.get(k_volatiles).mSet(v_, n_);
  if (def_.oget(k_suppressesAbility).b()) { BattleCreature_loseAbilityVolatiles(t_, {}); }
  if (js::optB(def_.oget(k_critStageIfTypes).oget(k_types), [&](const V& o6) { return o6.some([&](const V& x_, const V&) -> bool { return t_.get(k_types).includes(x_); }); })) { t_.get(k_critTyped).add1(v_); } else { t_.get(k_critTyped).del(v_); }
  t_.get(k_volatileSource).mSet(v_, V::rec().p(k_c, user_).p(k_side, user_.get(k_side)).p(k_slot, V(self.get(k_sides).at(user_.get(k_side)).get(k_active).indexOf(user_))).p(k_move, self.get(k_effectMoveId).nn(V())).p(k_damage, (user_.eq(t_) ? V() : Battle_heldOf(self, {user_}).oget(k_volatileDamage).oat(v_))));
  const V text_ = V::rec().p(k_taunt, s_fell_for_the_taunt).p(k_torment, s_was_subjected_to_torment).p(k_infatuation, s_fell_in_love).p(k_flinch, s_flinched).p(k_redirect, s_became_the_center_of_attention);
  if (!def_.oget(k_startMessage).isUndef()) {
    if (def_.get(k_startMessage).b()) { Battle_msg(self, {Battle_fmtVolatile(self, {def_.get(k_startMessage), t_, def_}).replaceAll(s_move_2, moveName_).replaceAll(s_source_2, user_.get(k_name))}); }
  } else if (!v_.is(s_flinch)) { Battle_msg(self, {js::cat({t_.get(k_name), " ", text_.at(v_).nnV([&] { return js::cat({"is affected by ", v_}); }), "!"})}); }
  if ((((!t_.eq(user_) && !user_.get(k_fainted).b()) && !user_.get(k_volatiles).has(v_)) && js::optB(Battle_heldOf(self, {t_}).oget(k_sharesVolatiles), [&](const V& o7) { return o7.includes(v_); }))) {
    Battle_msg(self, {js::cat({t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " activated!"})});
    Battle_aside(self, {V::fn([=, &v_](const Args& a) -> V {  return Battle_addVolatile(self, {t_, user_, v_}); })});
  }
  Battle_cureVolatiles(self, {t_});
  Battle_endGas(self, {t_, gas_}); return V();
}
}  // namespace gen
}  // namespace ashveil
