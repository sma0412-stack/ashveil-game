// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_strike(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& targets_ = a[1]; const V scale_ = a[2].isUndef() ? V(1.0) : a[2]; const V splash_ = a[3].isUndef() ? V(false) : a[3];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type);
  V list_ = targets_.mapV([&](const V& t_, const V&) -> V { return V::rec().p(k_t, t_).p(k_scale, scale_).p(k_share, V(1.0)).p(k_guard, V::null()).p(k_sub, V(false)).p(k_damage, V(0.0)).p(k_eff, V(1.0)).p(k_crit, V(false)).p(k_veil, V::null()).p(k_heals, V::null()).p(k_landed, V(false)).p(k_dealt, V::null()).p(k_after, t_.get(k_hp)).p(k_total, V(0.0)); });
  const auto keep_ = [&](const Args& a) -> V { const V& ok_ = a[0]; list_ = list_.filter([&](const V& x1, const V& i2) -> bool { return ok_({x1, i2}).b(); }); return V(); };
  const auto no_ = [&](const Args& a) -> V { const V& t_ = a[0]; Battle_fail(self, {js::cat({"It doesn't affect ", t_.get(k_name), "..."})});
    return V(false); return V(); };
  keep_({V::fn([=](const Args& a) -> V { const V t3 = a[0]; const V t_ = t3.get(k_t); if (Battle_invulnerableTo(self, {user_, t_, move_}).b()) {
        Battle_fail(self, {js::cat({user_.get(k_name), "'s attack missed ", t_.get(k_name), "!"})});
        return V(false);
      }
      if (((!t_.eq(user_) && t_.get(k_side).eq(user_.get(k_side))) && Battle_ownSide(self, {user_}).get(k_active).some([&](const V& g_, const V&) -> bool { return ((((g_.b() && !g_.get(k_fainted).b()) && !!g_.get(k_hooks).get(k_sparesSide).b()) && (!g_.get(k_hooks).get(k_sparesSide).get(k_own).b() || g_.eq(user_))) && Battle_moveMatches(self, {g_.get(k_hooks).get(k_sparesSide), move_, type_}).b()); }))) { return no_({t_}); }
      const V av_ = ((!t_.eq(user_) && t_.get(k_side).eq(user_.get(k_side))) ? Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_alliesAvoid).b(); }).oget(k_mods).oget(k_alliesAvoid) : V());
      if (av_.b()) { Battle_msg(self, {av_.get(k_message).replaceAll(s_name, t_.get(k_name))}); }
      return V(!av_.b()); return V(); })});
  keep_({V::fn([=](const Args& a) -> V { const V& s_ = a[0]; self.put(k_pierced, V::null());
      if (((Battle_bossImmune(self, {s_.get(k_t), move_}).b() || Battle_priorityBlocked(self, {user_, s_.get(k_t), move_}).b()) || Battle_protectedFrom(self, {user_, s_.get(k_t), move_}).b())) { return V(false); }
      const V through_ = self.get(k_pierced);
      if (through_.b()) {
        s_.upd(k_scale, [&](const V& old4) { return V(old4.n() * through_.get(k_power).n()); });
        s_.put(k_share, through_.get(k_damage));
        s_.put(k_guard, through_.get(k_guard));
        self.put(k_pierced, V::null());
      }
      const auto preview_ = [=](const Args& a) -> V {  return Battle_computeDamage(self, {user_, s_.get(k_t), move_, V::rec().p(k_moveType, type_).spread(Battle_powerNow(self, {u_, s_})).p(k_spread, u_.get(k_spread)).p(k_crit, V(false)).p(k_roll, V(15.0)).p(k_ignoreTypeChart, u_.get(k_ignoreTypeChart))}).get(k_damage); };
      if ((Battle_abilityImmune(self, {s_.get(k_t), move_, type_, user_}).b() || Battle_absorbs(self, {user_, s_.get(k_t), move_, type_, V::fn([=](const Args& a) -> V { return preview_(a); })}).b())) { return V(false); }
      if ((!move_.get(k_fixedDamage).oget(k_kind).is(s_ohko) || !Battle_defHooks(self, {user_, s_.get(k_t)}).get(k_sturdy).b())) { return V(true); }
      Battle_fail(self, {js::cat({"[", Battle_abilityName(self, {s_.get(k_t)}), "] ", s_.get(k_t).get(k_name), " can't be knocked out in one hit!"})});
      return V(false); return V(); })});
  keep_({V::fn([=](const Args& a) -> V { const V t5 = a[0]; const V t_ = t5.get(k_t); if ((u_.get(k_ignoreTypeChart).b() || !Battle_effectiveness(self, {type_, t_, user_, move_}).eqN(0.0))) { return V(true); }
      if (self.get(k_cycleUsed).b()) {
        self.inc(k_fieldCycle, 1.0);
        self.put(k_cycleUsed, V(false));
      }
      return no_({t_}); return V(); })});
  keep_({V::fn([=](const Args& a) -> V { const V t6 = a[0]; const V t_ = t6.get(k_t); if ((Battle_flagImmune(self, {t_, move_, user_}).b() || Battle_needsUnmet(self, {user_, t_, move_}).b())) { return V(false); }
      if ((move_.get(k_needsSharedType).b() && !t_.get(k_types).some([&](const V& x_, const V&) -> bool { return user_.get(k_types).includes(x_); }))) { return no_({t_}); }
      if (js::optB(move_.get(k_carriesTarget).oget(k_immuneTypes), [&](const V& o7) { return o7.some([&](const V& x_, const V&) -> bool { return t_.get(k_types).includes(x_); }); })) { return no_({t_}); }
      return V(!Battle_boostBlocked(self, {user_, t_, move_, type_}).b()); return V(); })});
  if (!splash_.b()) { keep_({V::fn([=](const Args& a) -> V { const V& s_ = a[0]; return Battle_connects(self, {u_, s_}); })}); }
  if (move_.get(k_breaksProtect).b()) {
    for (js::Iter it8(list_); it8.next();) { const V t9 = it8.value(); const V t_ = t9.get(k_t);
      if (!t_.eq(user_)) { Battle_breakGuards(self, {t_, move_}); }
    }
  }
  if ((move_.get(k_stealsBoosts).b() && list_.at(0.0).b())) { Battle_stealBoosts(self, {user_, list_.at(0.0).get(k_t)}); }
  if (!js::truthy(list_.len())) { return V(); }
  const bool each_ = ((!!move_.get(k_splitsHits).b() && (targets_.len() > 1.0)) && (list_.len() == targets_.len()));
  if (!splash_.b()) {
    if (!move_.get(k_charge).b()) { Battle_takeGulpCatch(self, {user_, move_}); }
    Battle_useGem(self, {u_});
  }
  const V mh_ = move_.get(k_multiHit); const V bonded_ = user_.get(k_hooks).get(k_parentalBond);
  const V pb_ = (bonded_.isObj() ? (Battle_moveMatches(self, {bonded_, move_, type_}).b() ? bonded_.get(k_part) : V()) : bonded_);
  u_.put(k_bond, pb_);
  const V party_ = (move_.get(k_partyHits).b() ? Battle_comrades(self, {user_}).filter([&](const V& m_, const V&) -> bool { return (m_.eq(user_) || (m_.get(k_able).b() && !m_.get(k_status).b())); }) : V::null());
  const bool once_ = ((!!move_.get(k_isZ).b() || !!party_.b()) || (V::arr({s_noparentalbond, s_charge, s_futuremove}).some([&](const V& f_, const V&) -> bool { return move_.get(k_flags).includes(f_); }) && !(bonded_.isObj() && js::optB(bonded_.get(k_even), [&](const V& o10) { return o10.includes(move_.get(k_id)); }))));
  const V many_ = ((once_ || move_.get(k_fixedDamage).b()) ? V() : js::opt(user_.get(k_hooks).get(k_multiplyHits), [&](const V& o13) { return o13.find([&](const V& x_, const V&) -> bool { return ((!mh_.b() || !!x_.get(k_times).b()) && Battle_moveMatches(self, {x_, move_, type_}).b()); }); }));
  u_.put(k_many, many_);
  const bool bond_ = (((((!!pb_.b() && !mh_.b()) && !many_.b()) && !once_) && !u_.get(k_spread).b()) && !move_.get(k_charge).b());
  const V rolled_ = (party_.b() ? V::rec().p(k_count, V(party_.len())).p(k_perHit, V(false)) : (bond_ ? V::rec().p(k_count, V(2.0)).p(k_perHit, V(false)) : Battle_rollHits(self, {mh_.nnV([&] { return (many_.oget(k_max).b() ? V::rec().p(k_min, many_.get(k_min).nn(V(2.0))).p(k_max, many_.get(k_max)) : V::null()); }), user_, move_})));
  const double count_ = (rolled_.get(k_count).n() * js::nnN(many_.oget(k_times), 1.0)); const V perHit_ = rolled_.get(k_perHit);
  double n_ = 0.0;
  while ((n_ < count_)) {
    if ((list_.every([&](const V& s_, const V&) -> bool { return s_.get(k_t).get(k_fainted).b(); }) || ((((n_ > 0.0) && user_.get(k_status).is(s_slp)) && !u_.get(k_whileAsleep).b()) && !user_.get(k_hooks).get(k_unhinderedByStatus).b()))) { break; }
    if ((((n_ > 0.0) && perHit_.b()) && !Battle_laterHitConnects(self, {user_, list_.at(0.0).get(k_t), move_, V((n_ + 1.0))}).b())) { break; }
    const V base_ = (party_.b() ? move_.get(k_partyHits).get(k_base).add(V(std::floor(js::NN{GameData_getSpecies(self.get(k_data), {party_.at(n_).get(k_ref).get(k_speciesId)}).get(k_baseStats).get(k_atk).n(), move_.get(k_partyHits).get(k_divisor).n()}.div()))) : V());
    if (!Battle_oneHit(self, {u_, (each_ ? V::arr({list_.at(n_)}) : list_), V(n_), base_, V(bond_), splash_}).b()) { break; }
    n_++;
    if ((move_.get(k_costsHp).b() && !u_.get(k_paid).b())) {
      u_.put(k_paid, V(true));
      Battle_payHp(self, {user_, move_});
    }
    Battle_update(self, {});
    if ((user_.get(k_fainted).b() && (list_.len() == 1.0))) { break; }
  }
  Battle_processFaints(self, {});
  u_.put(k_count, V(n_));
  u_.put(k_turns, (((bond_ && bonded_.isObj()) && bonded_.get(k_eachIsTurn).b()) ? V(n_) : V(1.0)));
  if (((js::truthy(n_) && (((mh_.b() || bond_) || many_.b()) || party_.b())) && !each_)) { Battle_msg(self, {js::cat({"Hit ", n_, " time(s)!"})}); }
  if (!js::truthy(n_)) { return V(); }
  if (list_.some([&](const V& s_, const V&) -> bool { return (s_.get(k_landed).b() && s_.get(k_t).get(k_fainted).b()); })) { u_.put(k_ko, self.set(k_moveKoed, V(true))); }
  if (!splash_.b()) { Battle_recoilFrom(self, {u_, u_.get(k_dealt)}); }
  if ((move_.get(k_fixedDamage).oget(k_kind).is(s_ohko) && list_.at(0.0).get(k_t).get(k_fainted).b())) { Battle_msg(self, {s_It_s_a_one_hit_KO}); }
  if (move_.get(k_scattersMoney).b()) {
    for (js::Iter it14(list_); it14.next();) { const V s_ = it14.value();
      if (s_.get(k_landed).b()) {
        if (user_.get(k_mine).b()) { self.upd(k_moneyScattered, [&](const V& old15) { return old15.add(V((move_.get(k_scattersMoney).n() * user_.get(k_ref).get(k_level).n()))); }); }
        Battle_msg(self, {s_Coins_were_scattered_everywhere});
      }
    }
  }
  Battle_update(self, {});
  const V struck_ = list_.filter([&](const V& s_, const V&) -> bool { return !s_.get(k_dealt).isNull(); });
  if (!splash_.b()) { u_.put(k_struck, struck_); }
  if (!Battle_sheered(self, {user_, move_}).b()) {
    Battle_afterTargets(self, {u_, struck_});
    for (js::Iter it16(list_); it16.next();) { const V s_ = it16.value();
      Battle_exitIfHurt(self, {s_.get(k_t), s_.get(k_after).add(((list_.len() == 1.0) ? s_.get(k_total) : s_.get(k_dealt).nn(V(0.0)))), user_});
    }
  }
  for (js::Iter it17(list_); it17.next();) { const V t18 = it17.value(); const V t_ = t18.get(k_t);
    t_.put(k_healsWait, V(false));
  } return V();
}

V Battle_sheered(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  return (!!user_.get(k_hooks).get(k_suppressSecondaries).b() ? Battle_hasSecondary(self, {move_}) : V(false)); return V();
}

V Battle_connects(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V t_ = s_.get(k_t); const V fd_ = move_.get(k_fixedDamage);
  if (fd_.oget(k_kind).is(s_ohko)) {
    if (Battle_fixedDamageFor(self, {user_, t_, move_}).isNull()) {
      Battle_fail(self, {js::cat({t_.get(k_name), " is unaffected!"})});
      return V(false);
    }
    const V base_ = ((!fd_.get(k_offTypeAccuracy).isUndef() && !user_.get(k_types).includes(move_.get(k_type))) ? fd_.get(k_offTypeAccuracy) : V(30.0));
    if ((Battle_sureToHit(self, {user_, t_, move_}).b() || js::NN{(self.get(k_rng).get(k_next)({}).n() * 100.0), (base_.add(user_.get(k_ref).get(k_level)).n() - t_.get(k_ref).get(k_level).n())}.lt())) { return V(true); }
    Battle_fail(self, {js::cat({user_.get(k_name), "'s attack missed ", t_.get(k_name), "!"})});
    return V(false);
  }
  if (Battle_accuracyCheck(self, {user_, t_, move_.get(k_accuracy), move_}).b()) { return V(true); }
  const V mr_ = (fd_.b() ? V() : Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_missReflect).b(); }).oget(k_mods).oget(k_missReflect));
  if (((((mr_.b() && !u_.get(k_spread).b()) && move_.get(k_category).is(s_special)) && !Battle_makesContact(self, {user_, move_}).b()) && f_chance({self.get(k_rng), V((mr_.get(k_chance).n() / 100.0))}).b())) {
    Battle_msg(self, {mr_.get(k_message)});
    if (js::optB(mr_.get(k_boost).oget(k_moveIds), [&](const V& o1) { return o1.includes(move_.get(k_id)); })) {
      s_.upd(k_scale, [&](const V& old2) { return V(old2.n() * mr_.get(k_boost).get(k_multiplier).n()); });
      if (mr_.get(k_boost).get(k_message).b()) { Battle_msg(self, {mr_.get(k_boost).get(k_message)}); }
    }
    return V(true);
  }
  Battle_fail(self, {js::cat({user_.get(k_name), "'s attack missed ", t_.get(k_name), "!"})});
  Battle_missItem(self, {user_});
  return V(false); return V();
}

V Battle_laterHitConnects(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; const V& move_ = a[2]; const V& no_ = a[3];
  const V mh_ = move_.get(k_multiHit);
  if ((no_.n() <= js::nnN(mh_.get(k_min), 1.0))) { return V(true); }
  const double decay_ = js::maxOf({0.0, ((no_.n() - js::nnN(mh_.get(k_accuracyDecayStartHit), 2.0)) + 1.0)}); const V steps_ = mh_.get(k_accuracyDecaySteps);
  const V penalty_ = (steps_.oget(k_length).b() ? ((decay_ > 0.0) ? steps_.at((js::minOf({decay_, steps_.len()}) - 1.0)) : V(0.0)) : V((js::nnN(mh_.get(k_accuracyDecayPerHit), 0.0) * decay_)));
  return Battle_accuracyCheck(self, {user_, t_, (move_.get(k_accuracy).isNull() ? V::null() : V(js::maxOf({0.0, (move_.get(k_accuracy).n() - penalty_.n())}))), move_, V(true)}); return V();
}

V Battle_breakGuards(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& move_ = a[1];
  bool broke_ = false;
  for (js::Iter it1(V::arr().spread(t_.get(k_volatiles).keys())); it1.next();) { const V v_ = it1.value();
    if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_protect).b()) {
      t_.get(k_volatiles).del(v_);
      t_.get(k_volatileSource).del(v_);
      broke_ = true;
    }
  }
  const V conditions_ = self.get(k_sides).at(t_.get(k_side)).get(k_conditions);
  for (js::Iter it2(V::arr().spread(conditions_.keys())); it2.next();) { const V id_ = it2.value();
    if (self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_guards).b()) {
      conditions_.del(id_);
      broke_ = true;
    }
  }
  if (!broke_) { return V(); }
  t_.put(k_protectStreak, V(0.0));
  Battle_msg(self, {move_.get(k_breaksProtect).get(k_message).nn(s_It_broke_through_name_s_protecti).replaceAll(s_name, t_.get(k_name))}); return V();
}

V Battle_stealBoosts(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1];
  const V up_ = js::objEntries(t_.get(k_boosts)).filter([&](const V& p2, const V&) -> bool { const V n_ = p2.at(1.0); return (n_.n() > 0.0); });
  if (!js::truthy(up_.len())) { return V(); }
  Battle_msg(self, {js::cat({user_.get(k_name), " stole ", t_.get(k_name), "'s boosted stats!"})});
  Battle_boost(self, {user_, js::fromEntries(up_)});
  for (js::Iter it3(up_); it3.next();) { const V k_ = it3.at(0);
    t_.get(k_boosts).putAt(k_, V(0.0));
  } return V();
}

V Battle_soakFor(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; const V& type_ = a[2]; const V attack_ = a[3].isUndef() ? V(true) : a[3];
  return Battle_soaksOf(self, {user_, t_}).find([&](const V& x_, const V&) -> bool { return ((x_.get(k_by).get(k_absorbType).eq(type_) || !!js::optB(x_.get(k_by).get(k_alsoTypes), [&](const V& o1) { return o1.includes(type_); })) && (attack_.b() || !x_.get(k_by).get(k_damagingOnly).b())); }); return V();
}

V Battle_absorbs(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; const V& move_ = a[2]; const V& type_ = a[3]; const V& preview_ = a[4];
  const V fa_ = ((!t_.eq(user_) && preview_.b()) ? Battle_fieldParts(self, {}).flatMap([&](const V& p_, const V&) -> V { return p_.get(k_mods).get(k_typeAbsorb).nnV([&] { return V::arr({}); }); }).find([&](const V& a_, const V&) -> bool { return (a_.get(k_moveType).eq(type_) && Battle_creatureOk(self, {t_, a_}).b()); }) : V());
  if (fa_.b()) {
    Battle_msg(self, {(fa_.get(k_message).b() ? fa_.get(k_message).replaceAll(s_name, t_.get(k_name)) : js::cat({t_.get(k_name), " had its HP restored."}))});
    if (!Battle_healBlocked(self, {t_}).b()) { Battle_healMI(self, {t_, V((t_.get(k_maxHp).n() * fa_.get(k_healPercent).n()))}); }
    return V(true);
  }
  const V soak_ = Battle_soakFor(self, {user_, t_, type_, V(!move_.get(k_category).is(s_status))});
  if (!soak_.b()) { return V(false); }
  const V th_ = soak_.get(k_by);
  const double refl_ = ((th_.get(k_reflectPercent).b() && preview_.b()) ? std::floor(js::NN{preview_({}).n(), f_frac({th_.get(k_reflectPercent)}).n()}.mul()) : 0.0);
  Battle_fail(self, {js::cat({"[", soak_.get(k_name), "] ", t_.get(k_name), " absorbed the attack!"})});
  const V ri_ = (th_.get(k_cycle).b() ? Battle_rollIndex(self, {th_.get(k_cycle), V(js::maxOf({js::nnN(th_.get(k_cycleStats).oget(k_length), 0.0), js::nnN(th_.get(k_cycleHeal).oget(k_length), 0.0), 1.0}))}) : V(-1.0));
  const V heal_ = (((ri_.n() >= 0.0) && th_.get(k_cycleHeal).b()) ? th_.get(k_cycleHeal).at(std::fmod(ri_.n(), th_.get(k_cycleHeal).len())) : th_.get(k_healPercent));
  const V stats_ = (((ri_.n() >= 0.0) && th_.get(k_cycleStats).b()) ? th_.get(k_cycleStats).at(std::fmod(ri_.n(), th_.get(k_cycleStats).len())) : th_.get(k_stats));
  if (heal_.b()) { Battle_healMI(self, {t_, V(js::NN{t_.get(k_maxHp).n(), f_frac({heal_}).n()}.mul())}); }
  if ((stats_.b() && js::truthy(js::objKeys(stats_).len()))) { Battle_boost(self, {t_, stats_}); }
  if ((th_.get(k_volatile).b() && !t_.get(k_volatiles).has(th_.get(k_volatile)))) { Battle_addVolatile(self, {t_, t_, th_.get(k_volatile)}); }
  if ((refl_ > 0.0)) {
    Battle_msg(self, {js::cat({user_.get(k_name), " was hit by the reflected energy!"})});
    Battle_applyDamage(self, {user_, V(refl_), V::rec().p(k_indirect, V(true))});
  }
  return V(true); return V();
}

V Battle_powerNow(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1]; const V i_ = a[2].isUndef() ? V(0.0) : a[2]; const V& base_ = a[3];
  const V more_ = V::arr({u_.get(k_powerMult), s_.get(k_scale)}).filter([&](const V& x_, const V&) -> bool { return !x_.eqN(1.0); });
  if (!base_.isUndef()) { return V::rec().p(k_power, base_).p(k_mods, (self.get(k_calledBoost).b() ? V::arr().spread(more_).a(self.get(k_calledBoost)) : more_)).p(k_damageMods, V::arr({})); }
  const V o_ = Battle_powerOf(self, {u_.get(k_user), s_.get(k_t), u_.get(k_move)});
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V f_ = it1.value();
    const V fixed_ = js::opt(f_.get(k_mods).get(k_fixedPower), [&](const V& o3) { return o3.at(u_.get(k_move).get(k_id)); });
    if (!fixed_.isUndef()) {
      o_.put(k_power, fixed_);
      o_.put(k_mods, V::arr({}));
      o_.put(k_damageMods, V::arr({}));
    }
  }
  const V doubles_ = ((i_.n() > 0.0) ? u_.get(k_move).get(k_lockTurns).oget(k_doublesEachTurn) : V(false)).andV([&] { return V(u_.get(k_user).get(k_hooks).get(k_parentalBond).isObj()); }).andV([&] { return u_.get(k_user).get(k_hooks).get(k_parentalBond).get(k_eachIsTurn); });
  const double power_ = (((doubles_.b() ? std::pow(2.0, i_.n()) : 1.0) * o_.get(k_power).n()) + (js::nnN(u_.get(k_move).get(k_multiHit).oget(k_powerRampPerHit), 0.0) * i_.n())); const V part2_ = u_.get(k_many).oget(k_power);
  return V::rec().p(k_power, (part2_.b() ? V(js::maxOf({1.0, std::floor(((power_ * js::round((part2_.n() * 100.0))) / 100.0))})) : V(power_))).p(k_mods, V::arr().spread(more_).spread(o_.get(k_mods))).p(k_damageMods, o_.get(k_damageMods)); return V();
}

V Battle_useGem(const V& self, const Args& a) {
  const V& u_ = a[0];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V gem_ = Battle_heldOf(self, {user_}).oget(k_typeGem);
  if (((((!gem_.b() || !gem_.get(k_type).eq(u_.get(k_type))) || move_.get(k_fixedDamage).b()) || move_.get(k_combo).b()) || !user_.get(k_isActive).b())) { return V(); }
  Battle_msg(self, {js::cat({"The ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), " strengthened ", move_.get(k_name), "'s power!"})});
  Battle_consumeItem(self, {user_});
  self.put(k_gemBoost, V::rec().p(k_user, user_).p(k_moveId, move_.get(k_id)).p(k_multiplier, gem_.get(k_multiplier))); return V();
}

V Battle_oneHit(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& list_ = a[1]; const V& i_ = a[2]; const V& base_ = a[3]; const V& bond_ = a[4]; const V& splash_ = a[5];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V live_ = list_.filter([&](const V& s_, const V&) -> bool { return !s_.get(k_t).get(k_fainted).b(); });
  const V bondMult_ = ((bond_.b() && (i_.n() > 0.0)) ? u_.get(k_bond) : V());
  const bool early_ = (!u_.get(k_many).oget(k_effectHits).b() || (i_.n() < u_.get(k_many).get(k_effectHits).n())); const bool drains_ = (early_ || !u_.get(k_many).get(k_limitsDrain).b());
  for (js::Iter it1(list_); it1.next();) { const V s_ = it1.value();
    s_.put(k_dealt, V::null());
    s_.put(k_landed, V(false));
  }
  if ((i_.eqN(0.0) && move_.get(k_breaksScreens).b())) {
    for (js::Iter it2(live_); it2.next();) { const V t3 = it2.value(); const V t_ = t3.get(k_t);
      for (js::Iter it4(move_.get(k_breaksScreens)); it4.next();) { const V id_ = it4.value();
        if (self.get(k_sides).at(t_.get(k_side)).get(k_conditions).del(id_)) { Battle_msg(self, {js::cat({"The ", self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_name).nn(id_), " protecting ", t_.get(k_name), "'s team shattered!"})}); }
      }
    }
  }
  for (js::Iter it5(live_); it5.next();) { const V s_ = it5.value();
    const V t_ = s_.get(k_t);
    s_.put(k_sub, (!Battle_healsInstead(self, {u_, t_}).b() ? Battle_subBlocks(self, {user_, t_, move_}) : V(false)));
    if ((!s_.get(k_sub).b() || !Battle_workOut(self, {u_, s_, i_, base_, bondMult_}).b())) { continue; }
    Battle_announceHit(self, {u_, s_, i_});
    s_.put(k_landed, V(true));
    const V took_ = Battle_hitSubstitute(self, {t_, s_.get(k_damage)});
    u_.upd(k_subDealt, [&](const V& old6) { return old6.add(took_); });
    Battle_recoilFrom(self, {u_, took_, V(true)});
    if (drains_) { Battle_drainFrom(self, {u_, t_, took_, V(true)}); }
    if (Battle_heldOf(self, {t_}).oget(k_airborneUntilHit).b()) { Battle_popBalloon(self, {t_}); }
    if (move_.get(k_damagesTargetAllies).b()) { Battle_burstOnAllies(self, {u_, t_}); }
    const V through_ = (splash_.b() ? V::arr({}) : move_.get(k_onHitEffects).nnV([&] { return V::arr({}); }).filter([&](const V& e_, const V&) -> bool { return e_.get(k_throughSubstitute).b(); }));
    if (js::truthy(through_.len())) { Battle_applyEffects(self, {user_, V::rec().spread(move_).p(k_onHitEffects, through_), V::arr({t_}), V::set(), took_}); }
    Battle_afterHit(self, {u_, s_, splash_});
  }
  const V open_ = live_.filter([&](const V& s_, const V&) -> bool { return (!s_.get(k_sub).b() && Battle_workOut(self, {u_, s_, i_, base_, bondMult_}).b()); });
  for (js::Iter it7(open_); it7.next();) { const V s_ = it7.value();
    const V t_ = s_.get(k_t);
    s_.put(k_landed, V(true));
    if (!s_.get(k_heals).isNull()) {
      if (((t_.get(k_hp).n() >= t_.get(k_maxHp).n()) || Battle_healBlocked(self, {t_}).b())) {
        s_.put(k_landed, V(false));
        Battle_fail(self, {});
      } else {
        Battle_healMI(self, {t_, s_.get(k_heals)});
        Battle_msg(self, {js::cat({t_.get(k_name), "'s HP was restored."})});
      }
      continue;
    }
    Battle_announceHit(self, {u_, s_, i_});
    const V cat_ = move_.get(k_category);
    if (t_.get(k_hooks).get(k_afterHitBelow).b()) { t_.put(k_healsWait, V(((!move_.get(k_multiHit).b() && !bond_.b()) && !Battle_sheered(self, {user_, move_}).b()))); }
    s_.put(k_dealt, Battle_applyDamage(self, {t_, (move_.get(k_leavesOneHp).b() ? V(js::minOf({s_.get(k_damage).n(), (t_.get(k_hp).n() - 1.0)})) : s_.get(k_damage)), V::rec().p(k_source, user_).p(k_category, cat_)}));
    if (!t_.eq(user_)) { t_.inc(k_timesHit, 1.0); }
    if (!t_.get(k_side).eq(user_.get(k_side))) {
      t_.get(k_lastHits).put(k_any, V::rec().p(k_amount, s_.get(k_dealt)).p(k_side, user_.get(k_side)).p(k_slot, V(self.get(k_sides).at(user_.get(k_side)).get(k_active).indexOf(user_))));
      if (!cat_.is(s_status)) { t_.get(k_lastHits).putAt(cat_, t_.get(k_lastHits).get(k_any)); }
    }
    s_.put(k_after, t_.get(k_hp));
    s_.upd(k_total, [&](const V& old8) { return old8.add(s_.get(k_dealt)); });
    u_.upd(k_dealt, [&](const V& old9) { return old9.add(s_.get(k_dealt)); });
    if (drains_) { Battle_drainFrom(self, {u_, t_, s_.get(k_dealt)}); }
  }
  const V landed_ = live_.filter([&](const V& s_, const V&) -> bool { return s_.get(k_landed).b(); });
  if (!js::truthy(landed_.len())) { return V(false); }
  u_.put(k_landed, V(true));
  const V hit_ = landed_.filter([&](const V& s_, const V&) -> bool { return !s_.get(k_dealt).isNull(); }); const auto up_ = [&](const Args& a) -> V {  return hit_.filter([&](const V& s_, const V&) -> bool { return !s_.get(k_t).get(k_fainted).b(); }).mapV([&](const V& s_, const V&) -> V { return s_.get(k_t); }); };
  const V once_ = V::set(); const V rolled_ = V::set();
  for (js::Iter it10(hit_); it10.next();) { const V s_ = it10.value();
    if ((!splash_.b() && !s_.get(k_t).get(k_fainted).b())) { Battle_applyEffects(self, {user_, move_, V::arr({s_.get(k_t)}), once_, u_.get(k_dealt), s_hit}); }
    if (!splash_.b()) { Battle_applyEffects(self, {user_, move_, V::arr({}), once_, u_.get(k_dealt), s_all}); }
    Battle_whenHit(self, {u_, s_});
  }
  if (!splash_.b()) {
    if (early_) { Battle_applyEffects(self, {user_, move_, up_({}), ((bond_.b() || u_.get(k_many).b()) ? V::set() : u_.get(k_once)), u_.get(k_dealt), s_self}); }
    if (early_) { for (js::Iter it11(landed_); it11.next();) { const V s_ = it11.value();
        Battle_applyEffects(self, {user_, move_, ((s_.get(k_sub).b() || s_.get(k_t).get(k_fainted).b()) ? V::arr({}) : V::arr({s_.get(k_t)})), rolled_, u_.get(k_dealt), s_chance});
        if ((!s_.get(k_sub).b() && !s_.get(k_t).get(k_fainted).b())) { Battle_addedEffects(self, {u_, s_.get(k_t)}); }
      } }
    if (!user_.get(k_fainted).b()) { Battle_applyEffects(self, {user_, move_, up_({}), V::set(), u_.get(k_dealt), s_drag}); }
  }
  const V before_ = user_.get(k_hp);
  Battle_react(self, {u_, hit_});
  for (js::Iter it12(hit_); it12.next();) { const V s_ = it12.value();
    Battle_afterHit(self, {u_, s_, splash_});
  }
  Battle_exitIfHurt(self, {user_, before_});
  return V(true); return V();
}

V Battle_healsInstead(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& t_ = a[1];
  return V((((!!u_.get(k_move).get(k_healsAllies).b() && t_.get(k_side).eq(u_.get(k_user).get(k_side))) && !t_.eq(u_.get(k_user))) || (!!u_.get(k_move).get(k_randomPower).b() && !self.get(k_rolledPower).oget(k_healPercent).isUndef()))); return V();
}

V Battle_workOut(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& base_ = a[3]; const V& bondMultiplier_ = a[4];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type); const V t_ = s_.get(k_t);
  s_.put(k_damage, V(0.0));
  s_.put(k_eff, V(1.0));
  s_.put(k_crit, V(false));
  s_.put(k_veil, V::null());
  s_.put(k_heals, V::null());
  if (Battle_healsInstead(self, {u_, t_}).b()) {
    s_.put(k_heals, (move_.get(k_healsAllies).b() ? V(std::floor((t_.get(k_maxHp).n() * move_.get(k_healsAllies).n()))) : V(js::round((t_.get(k_maxHp).n() * self.get(k_rolledPower).get(k_healPercent).n())))));
    return V(true);
  }
  if (move_.get(k_fixedDamage).b()) {
    const V amount_ = Battle_fixedDamageFor(self, {user_, t_, move_});
    if (move_.get(k_fixedDamage).get(k_kind).is(s_userHp)) { Battle_faintSelf(self, {user_}); }
    if ((amount_.isNull() || (amount_.n() <= 0.0))) {
      Battle_fail(self, {});
      return V(false);
    }
    s_.put(k_damage, ((s_.get(k_share).n() < 1.0) ? V(std::ceil(((amount_.n() * s_.get(k_share).n()) - 0.5))) : amount_));
    return V(true);
  }
  const V decoy_ = (!s_.get(k_sub).b() ? Battle_decoyHolds(self, {user_, t_, move_.get(k_category)}) : V(false));
  const V crit_ = Battle_rollCrit(self, {move_.get(k_critRate), user_, t_, move_, type_}).andV([&] { return V(!decoy_.b()); });
  if (crit_.b()) { Battle_queueStageEvent(self, {s_crit}); }
  const V roll_ = Battle_fieldRoll(self, {f_randInt({self.get(k_rng), V(0.0), V(15.0)})});
  const V shell_ = Battle_defHooks(self, {user_, t_}).get(k_resistAllAtFullHp);
  if ((((shell_.b() && !u_.get(k_ignoreTypeChart).b()) && !self.get(k_shelled).has(t_)) && Battle_shellHolds(self, {Battle_typeEffectiveness(self, {type_, t_, user_, move_}), t_, user_, move_}).b())) {
    self.get(k_shelled).add1(t_);
    if (shell_.isObj()) { Battle_msg(self, {shell_.get(k_message).replaceAll(s_name, t_.get(k_name))}); }
  }
  self.put(k_veilNote, V::null());
  const V t1 = Battle_computeDamage(self, {user_, t_, move_, V::rec().p(k_moveType, type_).spread(Battle_powerNow(self, {u_, s_, i_, base_})).p(k_spread, u_.get(k_spread)).p(k_crit, crit_).p(k_roll, roll_).p(k_ignoreTypeChart, u_.get(k_ignoreTypeChart)).p(k_bondMultiplier, bondMultiplier_).p(k_sub, s_.get(k_sub))}); const V damage_ = t1.get(k_damage); const V eff_ = t1.get(k_eff);
  s_.put(k_damage, ((s_.get(k_share).n() < 1.0) ? V(js::maxOf({1.0, f_modify({damage_, s_.get(k_share)}).n()})) : damage_));
  s_.put(k_eff, (decoy_.b() ? V(1.0) : eff_));
  s_.put(k_crit, crit_);
  s_.put(k_veil, self.get(k_veilNote));
  self.put(k_veilNote, V::null());
  if (self.get(k_cycleUsed).b()) {
    self.inc(k_fieldCycle, 1.0);
    self.put(k_cycleUsed, V(false));
  }
  if (eff_.eqN(0.0)) {
    Battle_fail(self, {js::cat({"It doesn't affect ", t_.get(k_name), "..."})});
    return V(false);
  }
  return V(true); return V();
}

V Battle_announceHit(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type); const V t_ = s_.get(k_t);
  if (move_.get(k_fixedDamage).b()) { return V(); }
  if (!u_.get(k_fieldSaid).b()) {
    u_.put(k_fieldSaid, V(true));
    Battle_fieldPowerMessages(self, {user_, t_, move_, type_});
  }
  if (s_.get(k_veil).b()) { Battle_msg(self, {s_.get(k_veil).replaceAll(s_name, t_.get(k_name))}); }
  if ((!s_.get(k_sub).b() && Battle_resistBerryApplies(self, {t_, type_, s_.get(k_eff)}).b())) {
    Battle_msg(self, {js::cat({"The ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " weakened the damage to ", t_.get(k_name), "!"})});
    Battle_consumeItem(self, {t_});
  }
  if (s_.get(k_crit).b()) { Battle_msg(self, {s_A_critical_hit}); }
  if ((i_.eqN(0.0) && (s_.get(k_eff).n() > 1.0))) { Battle_msg(self, {s_It_s_super_effective}); }
  if ((i_.eqN(0.0) && (s_.get(k_eff).n() < 1.0))) { Battle_msg(self, {s_It_s_not_very_effective}); } return V();
}

V Battle_recoilFrom(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& dealt_ = a[1]; const V sub_ = a[2].isUndef() ? V(false) : a[2];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move);
  for (js::Iter it1(move_.get(k_onHitEffects).nnV([&] { return V::arr({}); })); it1.next();) { const V e_ = it1.value();
    if ((!e_.get(k_type).is(s_recoil) || user_.get(k_fainted).b())) { continue; }
    if ((e_.get(k_direct).b() ? sub_.b() : (((dealt_.n() <= 0.0) || user_.get(k_hooks).get(k_magicGuard).b()) || user_.get(k_hooks).get(k_noRecoil).b()))) { continue; }
    const V before_ = user_.get(k_hp);
    Battle_msg(self, {js::cat({user_.get(k_name), " was damaged by recoil!"})});
    Battle_applyDamage(self, {user_, V(js::maxOf({1.0, js::round((e_.get(k_percentOfMaxHp).b() ? (user_.get(k_maxHp).n() * e_.get(k_percentOfMaxHp).n()) : (e_.get(k_percentOfHp).b() ? (user_.get(k_hp).n() * e_.get(k_percentOfHp).n()) : (dealt_.n() * js::nnN(e_.get(k_percentOfDamage), 0.0)))))})), V::rec().p(k_indirect, V(!e_.get(k_direct).b()))});
    if (!sub_.b()) { Battle_exitIfHurt(self, {user_, before_}); }
  } return V();
}

V Battle_drainFrom(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& t_ = a[1]; const V& dealt_ = a[2]; const V sub_ = a[3].isUndef() ? V(false) : a[3];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move);
  if (((dealt_.n() <= 0.0) || user_.get(k_fainted).b())) { return V(); }
  for (js::Iter it1(move_.get(k_onHitEffects).nnV([&] { return V::arr({}); })); it1.next();) { const V e_ = it1.value();
    if (!e_.get(k_type).is(s_drain)) { continue; }
    const double n_ = (sub_.b() ? std::ceil((dealt_.n() * e_.get(k_percentOfDamage).n())) : js::round((dealt_.n() * e_.get(k_percentOfDamage).n())));
    if (t_.get(k_hooks).get(k_drainHurts).b()) { Battle_oozeHurts(self, {user_, t_, V(n_)}); } else { Battle_healMI(self, {user_, f_modify({V(n_), Battle_drainBoost(self, {user_})})}); }
  } return V();
}

V Battle_drainBoost(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V(js::NN{js::nnN(Battle_heldOf(self, {c_}).oget(k_drainMultiplier), 1.0), js::nnN(c_.get(k_hooks).get(k_drainMultiplier), 1.0)}.mul()); return V();
}

V Battle_popBalloon(const V& self, const Args& a) {
  const V& t_ = a[0];
  Battle_msg(self, {js::cat({t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " popped!"})});
  t_.put(k_item, V::null()); return V();
}

V Battle_burstOnAllies(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& t_ = a[1];
  for (js::Iter it1(Battle_ownSide(self, {t_}).get(k_active)); it1.next();) { const V pal_ = it1.value();
    if (((pal_.b() && !pal_.eq(t_)) && !pal_.get(k_fainted).b())) {
      Battle_msg(self, {js::cat({"The bursting flame hit ", pal_.get(k_name), "!"})});
      Battle_applyDamage(self, {pal_, V(js::maxOf({1.0, std::floor((pal_.get(k_maxHp).n() * u_.get(k_move).get(k_damagesTargetAllies).n()))})), V::rec().p(k_indirect, V(true))});
    }
  } return V();
}

V Battle_itemTakeable(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; const V gets_ = a[2].isUndef() ? V(false) : a[2];
  return Battle_itemRemovable(self, {t_, (gets_.b() ? user_ : V())}).andV([&] { return V(!(Battle_defHooks(self, {user_, t_}).get(k_stickyHold).b() && !t_.get(k_fainted).b())); }); return V();
}

V Battle_whenHit(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V t_ = s_.get(k_t);
  t_.put(k_struck, V(true));
  if (move_.get(k_clearsOverlay).is(s_asItHits)) { Battle_clearFieldNow(self, {}); }
  const V theirs_ = (((move_.get(k_eatsTargetBerry).b() || move_.get(k_burnsTargetItem).b()) && Battle_itemTakeable(self, {user_, t_}).b()) ? self.get(k_data).get(k_items).mGet(t_.get(k_item)).oget(k_held) : V());
  if (((theirs_.oget(k_berry).b() && move_.get(k_eatsTargetBerry).b()) && !user_.get(k_fainted).b())) {
    const V id_ = t_.get(k_item);
    Battle_msg(self, {js::cat({user_.get(k_name), " stole and ate ", t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {id_}).get(k_name), "!"})});
    t_.put(k_item, V::null());
    user_.put(k_ateBerry, V(true));
    Battle_applyBerry(self, {user_, id_});
  } else if (((theirs_.b() && move_.get(k_burnsTargetItem).b()) && ((theirs_.get(k_berry).b() && move_.get(k_burnsTargetItem).get(k_berries).b()) || (theirs_.get(k_typeGem).b() && move_.get(k_burnsTargetItem).get(k_gems).b())))) {
    Battle_msg(self, {js::cat({t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " was burned up!"})});
    t_.put(k_item, V::null());
  }
  if (!Battle_hasSecondary(self, {move_}).b()) { Battle_cureHit(self, {move_, t_}); }
  if (move_.get(k_damagesTargetAllies).b()) { Battle_burstOnAllies(self, {u_, t_}); }
  const V flung_ = (((move_.get(k_flingsItem).b() && user_.get(k_item).b()) && !t_.get(k_fainted).b()) ? self.get(k_data).get(k_items).mGet(user_.get(k_item)) : V());
  if (flung_.oget(k_held).oget(k_berry).b()) {
    Battle_msg(self, {js::cat({t_.get(k_name), " ate the flung ", flung_.get(k_name), "!"})});
    Battle_applyBerry(self, {t_, flung_.get(k_id)});
  }
  if ((flung_.oget(k_held).oget(k_restoresLoweredStats).b() && js::objValues(t_.get(k_boosts)).some([&](const V& x_, const V&) -> bool { return (x_.n() < 0.0); }))) {
    Battle_msg(self, {js::cat({t_.get(k_name), " returned its lowered stats to normal using the flung ", flung_.get(k_name), "!"})});
    for (js::Iter it1(js::objKeys(t_.get(k_boosts))); it1.next();) { const V k_ = it1.value();
      if ((t_.get(k_boosts).at(k_).n() < 0.0)) { t_.get(k_boosts).putAt(k_, V(0.0)); }
    }
  }
  for (js::Iter it2(flung_.oget(k_held).oget(k_curesVolatiles).nnV([&] { return V::arr({}); })); it2.next();) { const V v_ = it2.value();
    if (t_.get(k_volatiles).has(v_)) { Battle_endVolatile(self, {t_, v_}); }
  }
  if (!user_.eq(t_)) { for (js::Iter it3(V::arr().spread(t_.get(k_volatiles).keys())); it3.next();) { const V v_ = it3.value();
      const V bw_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_boostWhenHit);
      if (bw_.b()) { Battle_boost(self, {t_, bw_}); }
    } }
  Battle_contactStatusFrom(self, {user_, t_, move_});
  if (s_.get(k_guard).b()) { Battle_guardAnswers(self, {user_, t_, move_, s_.get(k_guard)}); }
  if ((s_.get(k_crit).b() && t_.get(k_hooks).get(k_onCritTaken).b())) { Battle_boost(self, {t_, t_.get(k_hooks).get(k_onCritTaken).get(k_stats)}); }
  const V h_ = Battle_heldOf(self, {t_});
  if (((((((h_.oget(k_superEffectiveHeal).b() && (s_.get(k_eff).n() > 1.0)) && !t_.get(k_fainted).b()) && !t_.get(k_healsWait).b()) && Battle_canEatBerry(self, {t_}).b()) && !Battle_healBlocked(self, {t_}).b()) && !Battle_spoils(self, {t_}).b())) {
    const V name_ = GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name);
    Battle_consumeItem(self, {t_});
    Battle_healMI(self, {t_, V(js::NN{(t_.get(k_maxHp).n() * h_.get(k_superEffectiveHeal).n()), Battle_berryMult(self, {t_}).n()}.mul())});
    Battle_msg(self, {js::cat({t_.get(k_name), " restored HP using its ", name_, "!"})});
  }
  if (((((h_.oget(k_passesOnContact).b() && !user_.eq(t_)) && !user_.get(k_item).b()) && !user_.get(k_fainted).b()) && Battle_makesContact(self, {user_, move_}).b())) {
    user_.put(k_item, t_.get(k_item));
    t_.put(k_item, V::null());
    Battle_msg(self, {js::cat({t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), " stuck to ", user_.get(k_name), "!"})});
  } return V();
}

V Battle_cureHit(const V& self, const Args& a) {
  const V& move_ = a[0]; const V& t_ = a[1];
  if (((t_.get(k_fainted).b() || !t_.get(k_status).b()) || !js::optB(move_.get(k_curesTargetStatus), [&](const V& o1) { return o1.includes(t_.get(k_status)); }))) { return V(); }
  Battle_msg(self, {(t_.get(k_status).is(s_slp) ? js::cat({t_.get(k_name), " woke up!"}) : js::cat({t_.get(k_name), " was cured of its status!"}))});
  t_.put(k_status, V::null()); return V();
}

V Battle_addedEffects(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& t_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move);
  if ((Battle_defHooks(self, {user_, t_}).get(k_blockSecondaries).b() || Battle_heldOf(self, {t_}).oget(k_blockSecondaries).b())) { return V(); }
  const V fl_ = ((move_.get(k_flingsItem).b() && user_.get(k_item).b()) ? self.get(k_data).get(k_items).mGet(user_.get(k_item)).oget(k_fling) : V());
  if (((fl_.oget(k_status).b() && !t_.get(k_status).b()) && !Battle_statusImmune(self, {t_, fl_.get(k_status), user_}).b())) { Battle_inflictStatus(self, {t_, fl_.get(k_status), user_}); }
  if (fl_.oget(k_volatile).b()) { Battle_addVolatile(self, {user_, t_, fl_.get(k_volatile)}); }
  const bool own_ = (move_.get(k_onHitEffects).nnV([&] { return V::arr({}); }).some([&](const V& e_, const V&) -> bool { return (e_.get(k_type).is(s_volatile_2) && e_.get(k_volatile).is(s_flinch)); }) || fl_.oget(k_volatile).is(s_flinch));
  const double fc_ = (own_ ? 0.0 : js::maxOf({js::nnN(Battle_heldOf(self, {user_}).oget(k_flinchChance), 0.0), js::nnN(user_.get(k_hooks).get(k_flinchChance), 0.0)}));
  if (((js::truthy(fc_) && !t_.get(k_volatiles).has(s_flinch)) && f_chance({self.get(k_rng), V((js::minOf({100.0, (fc_ * js::nnN(user_.get(k_hooks).get(k_secondaryChanceMultiplier), 1.0))}) / 100.0))}).b())) { Battle_addVolatile(self, {user_, t_, s_flinch}); } return V();
}

V Battle_react(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& hit_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type); const V contact_ = Battle_makesContact(self, {user_, move_});
  for (js::Iter it1(hit_); it1.next();) { const V s_ = it1.value();
    Battle_hurtBack(self, {u_, s_});
  }
  for (js::Iter it2(hit_); it2.next();) { const V t3 = it2.value(); const V t_ = t3.get(k_t);
    const V pct_ = Battle_heldOf(self, {t_}).oget(k_contactDamagePercent);
    if (((!pct_.b() || !contact_.b()) || user_.get(k_fainted).b())) { continue; }
    Battle_msg(self, {js::cat({user_.get(k_name), " was hurt by ", t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), "!"})});
    Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * pct_.n()))})), V::rec().p(k_indirect, V(true))});
  }
  for (js::Iter it4(hit_); it4.next();) { const V s_ = it4.value();
    const V t_ = s_.get(k_t);
    if (((t_.get(k_status).is(s_frz) && type_.is(s_Fire)) && !t_.get(k_fainted).b())) {
      t_.put(k_status, V::null());
      Battle_msg(self, {js::cat({t_.get(k_name), " thawed out!"})});
    }
    if (!t_.get(k_fainted).b()) { Battle_breakIllusion(self, {t_}); }
    const V own_ = Battle_reactionsOf(self, {t_}); const V dealt_ = user_.get(k_hooks).get(k_onHitDealt);
    Battle_contactAbility(self, {user_, t_, move_});
    Battle_spitGulpCatch(self, {user_, t_});
    for (js::Iter it5(own_); it5.next();) { const V r_ = it5.value();
      Battle_hitAbility(self, {user_, t_, move_, type_, r_.get(k_by), r_.get(k_name)});
    }
    Battle_hitItem(self, {u_, s_});
    if (dealt_.b()) { Battle_touchAbility(self, {user_, t_, move_, dealt_}); }
  } return V();
}

V Battle_hurtBack(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type); const V t_ = s_.get(k_t); const V contact_ = Battle_makesContact(self, {user_, move_});
  const V oc_ = t_.get(k_hooks).get(k_onContact); const V of_ = t_.get(k_hooks).get(k_onFainted); const V back_ = t_.get(k_hooks).get(k_returnsDamage);
  if (((oc_.oget(k_damagePercent).b() && contact_.b()) && !user_.get(k_fainted).b())) {
    Battle_msg(self, {js::cat({user_.get(k_name), " was hurt by ", t_.get(k_name), "'s ", Battle_abilityName(self, {t_}), "!"})});
    Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor(js::NN{user_.get(k_maxHp).n(), f_frac({oc_.get(k_damagePercent)}).n()}.mul())})), V::rec().p(k_indirect, V(true))});
  }
  if (((((of_.b() && t_.get(k_fainted).b()) && !user_.get(k_fainted).b()) && (!of_.get(k_contactOnly).b() || contact_.b())) && (of_.get(k_lastHp).b() || !Battle_dampActive(self, {user_, t_}).b()))) {
    const V amt_ = (of_.get(k_lastHp).b() ? (move_.get(k_splitsHits).b() ? s_.get(k_dealt).nn(V(0.0)) : s_.get(k_total)) : V(std::floor((user_.get(k_maxHp).n() * js::nnN(of_.get(k_damagePercent), 0.0)))));
    if ((amt_.n() > 0.0)) {
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {t_}), "] ", user_.get(k_name), " was hurt!"})});
      Battle_applyDamage(self, {user_, amt_, V::rec().p(k_indirect, V(true))});
    }
  }
  const double owed_ = (((back_.b() && !t_.eq(user_)) && !user_.get(k_fainted).b()) ? std::floor(((js::nnN(s_.get(k_dealt), 0.0) * js::round((back_.get(k_part).n() * 100.0))) / 100.0)) : 0.0);
  if ((back_.b() && (owed_ > 0.0))) {
    Battle_msg(self, {back_.get(k_message).nn(s_foe_was_hurt_by_its_own_attack).replaceAll(s_name, t_.get(k_name)).replaceAll(s_foe, user_.get(k_name))});
    const V lost_ = Battle_applyDamage(self, {user_, V(owed_), V::rec().p(k_indirect, V(true))});
    if (((lost_.n() > 0.0) && !t_.get(k_fainted).b())) { Battle_heal(self, {t_, lost_}); }
  }
  for (js::Iter it1(Battle_reactionsOf(self, {t_})); it1.next();) { const V t2 = it1.value(); const V dh_ = t2.get(k_by);
    if ((((dh_.get(k_selfVolatile).b() && !t_.get(k_fainted).b()) && !t_.get(k_volatiles).has(dh_.get(k_selfVolatile))) && Battle_moveMatches(self, {dh_, move_, type_}).b())) { Battle_addVolatile(self, {t_, t_, dh_.get(k_selfVolatile)}); }
    const V cs_ = dh_.get(k_contactStacks);
    if (((!cs_.b() || !contact_.b()) || user_.get(k_fainted).b())) { continue; }
    t_.put(k_contactStacks, V(js::minOf({cs_.get(k_max).n(), t_.get(k_contactStacks).add(V(1.0)).n()})));
    const V pct_ = (cs_.get(k_recoilSteps).oget(k_length).b() ? f_frac({cs_.get(k_recoilSteps).at((js::minOf({t_.get(k_contactStacks).n(), cs_.get(k_recoilSteps).len()}) - 1.0))}) : V(js::NN{f_frac({cs_.get(k_recoilPercentPerStack)}).n(), t_.get(k_contactStacks).n()}.mul()));
    Battle_msg(self, {js::cat({user_.get(k_name), " was hurt by ", t_.get(k_name), "'s barbs (x", t_.get(k_contactStacks), ")!"})});
    Battle_applyDamage(self, {user_, V(std::floor((user_.get(k_maxHp).n() * pct_.n()))), V::rec().p(k_indirect, V(true))});
  } return V();
}

V Battle_contactAbility(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const V oc_ = target_.get(k_hooks).get(k_onContact);
  if (((!oc_.b() || !Battle_makesContact(self, {user_, move_}).b()) || user_.get(k_fainted).b())) { return V(); }
  if ((oc_.get(k_bothVolatile).b() && !user_.get(k_volatiles).has(oc_.get(k_bothVolatile)))) {
    const V def_ = self.get(k_data).get(k_volatiles).mGet(oc_.get(k_bothVolatile));
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {target_}), "] ", oc_.get(k_bothMessage).nn(s_Both_creatures_will_faint_in_thr)})});
    const V turns_ = oc_.get(k_bothVolatileTurns).nnV([&] { return (def_.oget(k_duration).isNum() ? def_.get(k_duration) : V(-1.0)); });
    for (js::Iter it1(V::arr({user_, target_})); it1.next();) { const V c_ = it1.value();
      if ((!c_.get(k_fainted).b() && !c_.get(k_volatiles).has(oc_.get(k_bothVolatile)))) { c_.get(k_volatiles).mSet(oc_.get(k_bothVolatile), turns_); }
    }
    if (((oc_.get(k_trapsAttacker).b() && !user_.get(k_volatiles).has(s_trapped)) && !user_.get(k_types).includes(s_Ghost))) { Battle_addVolatile(self, {target_, user_, s_trapped}); }
  }
  const auto loose_ = [&](const Args& a) -> bool { const V& c_ = a[0]; return (!js::opt(self.get(k_data).get(k_abilities).mGet(c_.get(k_ability)).oget(k_hooks), [&](const V& o4) { return o4.at((oc_.get(k_swapAbility).b() ? s_cantBeSwapped : s_cantBeReplaced)); }).b() && !Battle_heldOf(self, {c_}).oget(k_abilityShield).b()); };
  if (((((oc_.get(k_giveAbility).b() || oc_.get(k_swapAbility).b()) && !user_.get(k_ability).eq(target_.get(k_ability))) && loose_({user_})) && (oc_.get(k_giveAbility).b() || loose_({target_})))) {
    const V mine_ = target_.get(k_ability); const V theirs_ = user_.get(k_ability);
    Battle_changeAbility(self, {user_, mine_});
    if (oc_.get(k_swapAbility).b()) {
      Battle_changeAbility(self, {target_, theirs_});
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {user_}), "] ", target_.get(k_name), " swapped abilities with ", user_.get(k_name), "!"})});
      for (js::Iter it5(V::arr({user_, target_})); it5.next();) { const V c_ = it5.value();
        if (!c_.get(k_fainted).b()) { Battle_runSwitchInAbility(self, {c_}); }
      }
    } else { Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {user_}), "] ", user_.get(k_name), "'s ability became ", Battle_abilityName(self, {user_}), "!"})}); }
  }
  if ((oc_.get(k_blockedByFlag).b() && Battle_immuneToFlag(self, {user_, oc_.get(k_blockedByFlag)}).b())) { return V(); }
  if ((oc_.get(k_statusChances).b() && !user_.get(k_status).b())) {
    double r_ = (self.get(k_rng).get(k_next)({}).n() * 100.0);
    const V s_ = oc_.get(k_statusChances).find([&](const V& p7, const V&) -> bool { const V pct_ = p7.at(1.0); return ((r_ = r_ - pct_.n()) < 0.0); }).oat(V(0.0));
    if ((s_.b() && !Battle_statusImmune(self, {user_, s_, target_}).b())) { Battle_inflictStatus(self, {user_, s_, target_}); }
  }
  if (((!oc_.get(k_statuses).oget(k_length).b() && !oc_.get(k_attackerStats).b()) && !oc_.get(k_volatile).b())) { return V(); }
  if ((!oc_.get(k_chance).isUndef() && !f_chance({self.get(k_rng), V((oc_.get(k_chance).n() / 100.0))}).b())) { return V(); }
  if ((oc_.get(k_statuses).oget(k_length).b() && !user_.get(k_status).b())) {
    const V s_ = ((oc_.get(k_statuses).len() == 1.0) ? oc_.get(k_statuses).at(0.0) : oc_.get(k_statuses).at(f_randInt({self.get(k_rng), V(0.0), V((oc_.get(k_statuses).len() - 1.0))})));
    if (!Battle_statusImmune(self, {user_, s_, target_}).b()) { Battle_inflictStatus(self, {user_, s_, target_}); }
  }
  if (oc_.get(k_attackerStats).b()) { Battle_boost(self, {user_, oc_.get(k_attackerStats), target_}); }
  if (((oc_.get(k_volatile).b() && !user_.get(k_volatiles).has(oc_.get(k_volatile))) && (!oc_.get(k_volatile).is(s_infatuation) || Battle_effectConditionMet(self, {s_oppositeGender, target_, user_}).b()))) { Battle_addVolatile(self, {target_, user_, oc_.get(k_volatile)}); } return V();
}

V Battle_hitAbility(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& moveType_ = a[3]; const V& dh_ = a[4]; const V& name_ = a[5];
  if (((dh_.get(k_ignorable).b() && Battle_getsPast(self, {user_, target_}).b()) || !Battle_moveMatches(self, {dh_, move_, moveType_}).b())) { return V(); }
  if (dh_.get(k_stats).b()) { Battle_boost(self, {target_, dh_.get(k_stats)}); }
  const V av_ = (move_.get(k_delayed).b() ? V() : dh_.get(k_attackerVolatile)); const V pct_ = (((av_.b() && target_.get(k_fainted).b()) && !av_.get(k_faintChance).isUndef()) ? av_.get(k_faintChance) : av_.oget(k_chance));
  if ((((av_.b() && !user_.get(k_fainted).b()) && !user_.get(k_volatiles).has(av_.get(k_id))) && (pct_.isUndef() || f_chance({self.get(k_rng), V((pct_.n() / 100.0))}).b()))) { Battle_addVolatile(self, {target_, user_, av_.get(k_id)}); }
  if ((((dh_.get(k_attackerStatus).b() && !user_.get(k_fainted).b()) && !user_.get(k_status).b()) && !Battle_statusImmune(self, {user_, dh_.get(k_attackerStatus), target_}).b())) { Battle_inflictStatus(self, {user_, dh_.get(k_attackerStatus), target_}); }
  if (dh_.get(k_attackerStats).b()) { Battle_boost(self, {user_, dh_.get(k_attackerStats), target_}); }
  if (dh_.get(k_othersStats).b()) {
    for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V o_ = it1.value();
      if ((!o_.eq(target_) && !o_.get(k_fainted).b())) { Battle_boost(self, {o_, dh_.get(k_othersStats), target_}); }
    }
  }
  if ((dh_.get(k_setWeather).b() && !self.get(k_weather).oget(k_id).eq(dh_.get(k_setWeather)))) { Battle_setWeather(self, {dh_.get(k_setWeather), V(), target_}); }
  if ((dh_.get(k_setTerrain).b() && !Battle_fieldIs(self, {V::arr({dh_.get(k_setTerrain)})}).b())) { Battle_setTerrain(self, {dh_.get(k_setTerrain), V(), target_}); }
  const V hz_ = (dh_.get(k_setHazardOnAttacker).b() ? self.get(k_data).get(k_hazards).mGet(dh_.get(k_setHazardOnAttacker)) : V());
  if (!hz_.b()) { return V(); }
  const V side_ = Battle_foeSide(self, {target_}); const V cur_ = side_.get(k_hazards).mGet(hz_.get(k_id)).nn(V(0.0));
  if ((cur_.n() < hz_.get(k_maxLayers).n())) {
    side_.get(k_hazards).mSet(hz_.get(k_id), cur_.add(V(1.0)));
    Battle_msg(self, {js::cat({"[", name_, "] ", hz_.get(k_name), " scattered around ", (side_.get(k_id).eq(user_.get(k_side)) ? js::cat({user_.get(k_name), "'s"}) : s_the_opposing), " side!"})});
  } return V();
}

V Battle_hitItem(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type); const V t_ = s_.get(k_t); const V h_ = Battle_heldOf(self, {t_});
  if (!h_.b()) { return V(); }
  const V name_ = GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name);
  const auto use_ = [&](const Args& a) -> V { const V& stats_ = a[0]; Battle_msg(self, {js::cat({t_.get(k_name), "'s ", name_, " activated!"})});
    Battle_consumeItem(self, {t_});
    Battle_boost(self, {t_, stats_}); return V(); };
  if (h_.get(k_airborneUntilHit).b()) { Battle_popBalloon(self, {t_}); } else if (((h_.get(k_superEffectiveStats).b() && (s_.get(k_eff).n() > 1.0)) && !t_.get(k_fainted).b())) { use_({h_.get(k_superEffectiveStats)}); } else if ((((h_.get(k_onHitStats).b() && !h_.get(k_berry).b()) && !t_.get(k_fainted).b()) && Battle_onHitStatsApply(self, {h_.get(k_onHitStats), move_, type_}).b())) { use_({h_.get(k_onHitStats).get(k_stats)}); }
  const V rt_ = h_.get(k_retaliate);
  if (((((!rt_.b() || !move_.get(k_category).eq(rt_.get(k_category))) || user_.get(k_fainted).b()) || user_.get(k_hooks).get(k_magicGuard).b()) || !Battle_canEatBerry(self, {t_}).b())) { return V(); }
  const double pct_ = js::NN{rt_.get(k_percent).n(), Battle_berryMult(self, {t_}).n()}.mul();
  Battle_consumeItem(self, {t_});
  Battle_msg(self, {js::cat({user_.get(k_name), " was hurt by ", t_.get(k_name), "'s ", name_, "!"})});
  Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * pct_))})), V::rec().p(k_indirect, V(true))}); return V();
}

V Battle_onHitStatsApply(const V& self, const Args& a) {
  const V& o_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2];
  return V(((!o_.get(k_categories).b() || o_.get(k_categories).includes(move_.get(k_category))) && (!o_.get(k_types).b() || o_.get(k_types).includes(type_)))); return V();
}

V Battle_touchAbility(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; const V& move_ = a[2]; const V& hd_ = a[3];
  if ((t_.get(k_fainted).b() || (hd_.get(k_contactOnly).b() && !Battle_makesContact(self, {user_, move_}).b()))) { return V(); }
  if (((Battle_defHooks(self, {user_, t_}).get(k_blockSecondaries).b() || Battle_heldOf(self, {t_}).oget(k_blockSecondaries).b()) || !f_chance({self.get(k_rng), V((hd_.get(k_chance).n() / 100.0))}).b())) { return V(); }
  if ((hd_.get(k_randomStatus).b() && Battle_randomStatusBlocked(self, {hd_.get(k_randomStatus), user_, t_}).b())) { return V(); }
  const V only_ = (js::optB(hd_.get(k_randomStatus).oget(k_onlyFor).oget(k_abilities), [&](const V& o2) { return o2.includes(t_.get(k_ability)); }) ? hd_.get(k_randomStatus).get(k_onlyFor).get(k_status) : V());
  const V st_ = only_.nnV([&] { return (hd_.get(k_statusOneOf).oget(k_length).b() ? hd_.get(k_statusOneOf).at(f_randInt({self.get(k_rng), V(0.0), V((hd_.get(k_statusOneOf).len() - 1.0))})) : hd_.get(k_status)); });
  self.put(k_statusTypeBypass, V(!!hd_.get(k_ignoresTypeImmunity).b()));
  if ((!t_.get(k_status).b() && !Battle_statusImmune(self, {t_, st_, user_}).b())) { Battle_inflictStatus(self, {t_, st_, user_}); }
  self.put(k_statusTypeBypass, V(false)); return V();
}

V Battle_afterHit(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& s_ = a[1]; const V& splash_ = a[2];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V t_ = s_.get(k_t);
  if (user_.get(k_fainted).b()) { return V(); }
  if ((!splash_.b() && !Battle_sheered(self, {user_, move_}).b())) { Battle_applyEffects(self, {user_, move_, ((s_.get(k_sub).b() || t_.get(k_fainted).b()) ? V::arr({}) : V::arr({t_})), V::set(), u_.get(k_dealt), s_after}); }
  if (((s_.get(k_sub).b() || !(move_.get(k_removesTargetItem).b() || move_.get(k_stealsTargetItem).b())) || !Battle_itemTakeable(self, {user_, t_}).b())) { return V(); }
  if (move_.get(k_stealsTargetItem).b()) {
    if ((!user_.get(k_item).b() && !self.get(k_gemBoost).b())) { Battle_stealItem(self, {user_, t_}); }
    return V();
  }
  Battle_msg(self, {js::cat({user_.get(k_name), " knocked off ", t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), "!"})});
  t_.put(k_item, V::null()); return V();
}

V Battle_afterTargets(const V& self, const Args& a) {
  const V& u_ = a[0]; const V& struck_ = a[1];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type);
  const V bySpeed_ = struck_.mapV([&](const V& s_, const V&) -> V { return V::rec().p(k_s, s_).p(k_spe, Battle_turnSpeed(self, {s_.get(k_t)})); }).sort([&](const V& a_, const V& b_) -> double { return (b_.get(k_spe).n() - a_.get(k_spe).n()); });
  for (js::Iter it1((move_.get(k_delayed).b() ? V::arr({}) : bySpeed_)); it1.next();) { const V t2 = it1.value(); const V t3 = t2.get(k_s); const V t_ = t3.get(k_t);
    if (((((((((!Battle_heldOf(self, {t_}).oget(k_ejectOnHit).b() || t_.get(k_fainted).b()) || t_.eq(user_)) || t_.eq(self.get(k_calledBack))) || t_.get(k_commanding).b()) || t_.get(k_commandedBy).b()) || js::truthy(self.get(k_pendingEjects).len())) || self.get(k_pendingDrags).includes(t_)) || !js::truthy(Battle_benchOf(self, {t_}).len()))) { continue; }
    Battle_msg(self, {js::cat({t_.get(k_name), " is switched out with the ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), "!"})});
    Battle_consumeItem(self, {t_});
    self.get(k_pendingEjects).push({V::rec().p(k_holder, t_).p(k_by, user_).p(k_how, s_button)});
  }
  for (js::Iter it4(bySpeed_); it4.next();) { const V t5 = it4.value(); const V s_ = t5.get(k_s);
    const V t_ = s_.get(k_t); const bool leaving_ = (self.get(k_pendingDrags).includes(t_) || self.get(k_pendingEjects).some([&](const V& p_, const V&) -> bool { return p_.get(k_holder).eq(t_); }));
    t_.put(k_healsWait, V(false));
    if (t_.get(k_fainted).b()) { continue; }
    if ((move_.get(k_thawsTarget).b() && t_.get(k_status).is(s_frz))) {
      t_.put(k_status, V::null());
      Battle_msg(self, {js::cat({t_.get(k_name), " thawed out!"})});
    }
    Battle_takeHitType(self, {t_, type_});
    const V below_ = t_.get(k_hooks).get(k_afterHitBelow);
    if (((below_.b() && (t_.get(k_hp).n() <= (t_.get(k_maxHp).n() * below_.get(k_threshold).n()))) && (t_.get(k_hp).add(s_.get(k_total)).n() > (t_.get(k_maxHp).n() * below_.get(k_threshold).n())))) { Battle_boost(self, {t_, below_.get(k_stats)}); }
    if ((((t_.get(k_hooks).get(k_onContact).oget(k_stealItem).b() && move_.get(k_flags).includes(s_contact)) && !leaving_) && !t_.get(k_item).b())) { Battle_stealItem(self, {t_, user_}); }
    const V h_ = Battle_heldOf(self, {t_});
    if ((((((((h_.oget(k_dragsAttacker).b() && !user_.get(k_fainted).b()) && user_.get(k_isActive).b()) && !t_.eq(user_)) && !self.get(k_pendingDrags).includes(user_)) && !self.get(k_pendingDrags).includes(t_)) && (self.get(k_opts).get(k_wild).b() || js::truthy(Battle_benchOf(self, {user_}).len()))) && !Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_blocksForcedSwitches).b(); }))) {
      Battle_msg(self, {js::cat({t_.get(k_name), " held up its ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " against ", user_.get(k_name), "!"})});
      Battle_consumeItem(self, {t_});
      if (!Battle_standsFirm(self, {user_}).b()) { self.get(k_pendingDrags).push({user_}); }
    } else if (((((h_.oget(k_onHitStats).b() && h_.get(k_berry).b()) && Battle_onHitStatsApply(self, {h_.get(k_onHitStats), move_, type_}).b()) && Battle_canEatBerry(self, {t_}).b()) && !Battle_spoils(self, {t_}).b())) {
      const V m_ = Battle_berryMult(self, {t_});
      Battle_msg(self, {js::cat({t_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {t_.get(k_item)}).get(k_name), " activated!"})});
      Battle_consumeItem(self, {t_});
      Battle_boost(self, {t_, js::fromEntries(js::objEntries(h_.get(k_onHitStats).get(k_stats)).mapV([&](const V& p6, const V&) -> V { const V k_ = p6.at(0.0); const V v_ = p6.at(1.0); return V::arr({k_, V((v_.n() * m_.n()))}); }))});
    }
  } return V();
}

V Battle_standsFirm(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& by_ = a[1];
  return (!!c_.get(k_boss).b() ? V(true) : c_.get(k_helper)).orV([&] { return V(!!Battle_defHooks(self, {by_, c_}).get(k_anchored).b()); }).orV([&] { return Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_anchored).b()); })}); }); return V();
}

V Battle_afterLanding(const V& self, const Args& a) {
  const V& u_ = a[0];
  const V user_ = u_.get(k_user); const V move_ = u_.get(k_move); const V type_ = u_.get(k_type);
  if ((user_.get(k_terastallized).is(s_Stellar) && !user_.get(k_species).get(k_tera).oget(k_unlimitedStellar).b())) { user_.get(k_stellarBoosted).add1(type_); }
  const V ac_ = self.get(k_activeCombo);
  if (ac_.oget(k_user).eq(user_)) {
    const V side_ = (ac_.get(k_side).is(s_user) ? Battle_ownSide(self, {user_}) : Battle_foeSide(self, {user_})); const V def_ = self.get(k_data).get(k_sideConditions).mGet(ac_.get(k_condition));
    if ((def_.b() && !side_.get(k_conditions).has(ac_.get(k_condition)))) {
      side_.get(k_conditions).mSet(ac_.get(k_condition), def_.get(k_defaultTurns));
      const V who_ = side_.get(k_active).find([&](const V& x_, const V&) -> bool { return (x_.b() && !x_.get(k_fainted).b()); }).oget(k_name).nn(s_the);
      Battle_msg(self, {def_.get(k_startMessage).nn(s_cond_surrounds_name_s_team).replaceAll(s_name, who_).replaceAll(s_cond, def_.get(k_name))});
    }
  }
  if ((move_.get(k_usesUpType).b() && !user_.get(k_fainted).b())) {
    if (!user_.get(k_typesSettled).b()) {
      const V left_ = user_.get(k_ownTypes).filter([&](const V& t_, const V&) -> bool { return !t_.eq(type_); });
      if ((move_.get(k_usesUpType).get(k_untilTurnEnd).b() && !user_.get(k_typeRestore).b())) { user_.put(k_typeRestore, V::rec().p(k_types, (user_.get(k_typeOverride).b() ? V::arr().spread(user_.get(k_typeOverride)) : V::null())).p(k_added, user_.get(k_addedType))); }
      BattleCreature_setTypes(user_, {(js::truthy(left_.len()) ? left_ : V::arr({s__3}))});
    }
    Battle_msg(self, {move_.get(k_usesUpType).get(k_message).replaceAll(s_name, user_.get(k_name))});
  }
  if (move_.get(k_userFaints).is(s_ifHit)) { Battle_faintSelf(self, {user_}); }
  if (!user_.get(k_fainted).b()) { Battle_applyEffects(self, {user_, move_, u_.get(k_struck).filter([&](const V& s_, const V&) -> bool { return !s_.get(k_t).get(k_fainted).b(); }).mapV([&](const V& s_, const V&) -> V { return s_.get(k_t); }), u_.get(k_once), u_.get(k_dealt), s_end}); }
  const V before_ = user_.get(k_hp);
  if (!Battle_sheered(self, {user_, move_}).b()) {
    if ((u_.get(k_ko).b() && move_.get(k_koStats).b())) { Battle_boost(self, {user_, move_.get(k_koStats)}); }
    const V orders_ = (user_.get(k_commandedBy).b() ? js::opt(move_.get(k_commandedStatsBy), [&](const V& o2) { return o2.at(user_.get(k_commandedBy).get(k_formId)); }).nnV([&] { return move_.get(k_commandedStats); }) : V());
    if (orders_.b()) { Battle_boost(self, {user_, orders_}); }
    if ((((user_.get(k_hooks).get(k_stealsOnHit).b() && !user_.get(k_item).b()) && !move_.get(k_flingsItem).b()) && !self.get(k_gemBoost).b())) {
      const auto pace_ = [&](const Args& a) -> V { const V& c_ = a[0]; return (c_.get(k_fainted).b() ? c_.get(k_stats).get(k_spe) : Battle_turnSpeed(self, {c_})); };
      for (js::Iter it3(u_.get(k_struck).mapV([&](const V& s_, const V&) -> V { return s_.get(k_t); }).sort([&](const V& x_, const V& y_) -> double { return js::NN{pace_({y_}).n(), pace_({x_}).n()}.sub(); })); it3.next();) { const V t_ = it3.value();
        Battle_stealItem(self, {user_, t_});
      }
    }
    const V held_ = Battle_heldOf(self, {user_});
    if ((held_.oget(k_recoilPercent).b() && !self.get(k_pendingDrags).includes(user_))) { Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * held_.get(k_recoilPercent).n()))})), V::rec().p(k_indirect, V(true))}); }
    Battle_afterMoveItem(self, {user_, move_});
    if (((((held_.oget(k_healOnDamagePercent).b() && (u_.get(k_dealt).n() > 0.0)) && !user_.get(k_fainted).b()) && (user_.get(k_hp).n() < user_.get(k_maxHp).n())) && !self.get(k_pendingDrags).includes(user_))) {
      Battle_healMI(self, {user_, V(js::maxOf({1.0, std::floor((u_.get(k_dealt).n() * held_.get(k_healOnDamagePercent).n()))}))});
      Battle_msg(self, {js::cat({user_.get(k_name), " restored a little HP using its ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), "!"})});
    }
    Battle_exitIfHurt(self, {user_, before_});
  }
  const V dd_ = user_.get(k_hooks).get(k_drainsDamage); const V all_ = u_.get(k_dealt).add(u_.get(k_subDealt));
  if ((((dd_.b() && (all_.n() > 0.0)) && !user_.get(k_fainted).b()) && (user_.get(k_hp).n() < user_.get(k_maxHp).n()))) {
    Battle_heal(self, {user_, V(js::maxOf({1.0, js::round((all_.n() * dd_.get(k_fraction).n()))}))});
    if (dd_.get(k_message).b()) { Battle_msg(self, {dd_.get(k_message).replaceAll(s_name, user_.get(k_name))}); }
  }
  if ((((move_.get(k_recharge).b() && !user_.get(k_fainted).b()) && !Battle_swift(self, {user_, move_}).b()) && !(u_.get(k_ko).b() && Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_noRechargeOnKo).b(); })))) { user_.get(k_volatiles).mSet(s_recharge, V(2.0)); }
  if (((move_.get(k_curesTargetStatus).b() && Battle_hasSecondary(self, {move_}).b()) && !Battle_sheered(self, {user_, move_}).b())) {
    for (js::Iter it4(u_.get(k_struck)); it4.next();) { const V t5 = it4.value(); const V t_ = t5.get(k_t);
      if (((u_.get(k_struck).len() > 1.0) || !(Battle_defHooks(self, {user_, t_}).get(k_blockSecondaries).b() || Battle_heldOf(self, {t_}).oget(k_blockSecondaries).b()))) { Battle_cureHit(self, {move_, t_}); }
    }
  } return V();
}

V Battle_countLockedMove(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& a_ = a[2]; const V& continuing_ = a[3]; const V& landed_ = a[4]; const V turns_ = a[5].isUndef() ? V(1.0) : a[5];
  if (user_.get(k_fainted).b()) { return V(); }
  const V lt_ = move_.get(k_lockTurns);
  if (lt_.b()) {
    const auto say_ = [&](const Args& a) -> V { const V& m_ = a[0]; if (m_.b()) { Battle_msg(self, {m_.replaceAll(s_name, user_.get(k_name))}); } return V(); };
    const auto lock_ = [&](const Args& a) -> V { const V& left2_ = a[0]; user_.put(k_locked, V::rec().p(k_moveId, move_.get(k_id)).p(k_kind, s_rampage).p(k_turns, left2_).p(k_target, a_.get(k_target)).p(k_hits, turns_)); return V(); };
    if (lt_.get(k_runsOn).b()) {
      if ((landed_.b() && !continuing_.b())) {
        lock_({lt_.get(k_turns)});
        say_({lt_.get(k_startMessage)});
      }
    } else if (!landed_.b()) { user_.put(k_locked, V::null()); } else if (!continuing_.b()) {
      if (((lt_.get(k_turns).n() > turns_.n()) && !user_.get(k_status).is(s_slp))) { lock_({V((lt_.get(k_turns).n() - turns_.n()))}); }
      say_({lt_.get(k_startMessage)});
    } else if (user_.get(k_locked).b()) {
      user_.get(k_locked).put(k_hits, user_.get(k_locked).get(k_hits).nn(V(1.0)).add(turns_));
      user_.get(k_locked).upd(k_turns, [&](const V& old1) { return V(old1.n() - turns_.n()); });
      if ((user_.get(k_locked).get(k_turns).n() <= 0.0)) {
        user_.put(k_locked, V::null());
        say_({lt_.get(k_endMessage)});
      } else { say_({lt_.get(k_continueMessage)}); }
    }
    if ((lt_.get(k_blocksSleep).b() && user_.get(k_locked).b())) { Battle_wakeForUproar(self, {}); }
  }
  if (!move_.get(k_rampage).b()) { return V(); }
  if ((!landed_.b() && !((continuing_.b() && user_.get(k_locked).b()) && (user_.get(k_locked).get(k_turns).n() <= 1.0)))) {
    user_.put(k_locked, V::null());
    return V();
  }
  double left_ = 0.0;
  if (!continuing_.b()) { left_ = (js::nnN(move_.get(k_rampageTurns), [&] { return f_randInt({self.get(k_rng), V(2.0), V(3.0)}).n(); }) - 1.0); } else if (user_.get(k_locked).b()) { left_ = (user_.get(k_locked).get(k_turns).n() - 1.0); }
  if ((left_ > 0.0)) { user_.put(k_locked, V::rec().p(k_moveId, move_.get(k_id)).p(k_kind, s_rampage).p(k_turns, V(left_)).p(k_target, a_.get(k_target))); } else if ((!continuing_.b() || user_.get(k_locked).b())) {
    user_.put(k_locked, V::null());
    if ((!move_.get(k_rampageNoConfusion).b() && !user_.get(k_volatiles).has(s_confusion))) { Battle_addVolatile(self, {user_, user_, s_confusion}); }
  } return V();
}

V Battle_phaseOf(const V& self, const Args& a) {
  const V& e_ = a[0];
  const V x_ = e_;
  if ((e_.get(k_type).is(s_recoil) || e_.get(k_type).is(s_drain))) { return s_none; }
  if ((e_.get(k_type).is(s_selfSwitch) || x_.get(k_afterMove).b())) { return s_end; }
  if (!x_.get(k_chance).isUndef()) { return s_chance; }
  if (e_.get(k_type).is(s_forceSwitch)) { return s_drag; }
  if (e_.get(k_type).is(s_clearAllBoosts)) { return (e_.get(k_targetOnly).b() ? s_hit : s_all); }
  if ((e_.get(k_type).is(s_clearHazards) || e_.get(k_type).is(s_setHazard))) { return s_after; }
  if (e_.get(k_type).is(s_stat)) { return ((x_.get(k_target).is(s_self) || x_.get(k_ownSide).b()) ? s_self : s_hit); }
  if (e_.get(k_type).is(s_volatile_2)) { return ((x_.get(k_toSelf).b() || x_.get(k_toAllies).b()) ? s_self : s_hit); }
  if (e_.get(k_type).is(s_heal)) { return (x_.get(k_target).is(s_target) ? s_hit : s_self); }
  return (l_cureStatus_setWeather_setTerrain().includes(e_.get(k_type)) ? s_self : s_hit); return V();
}

V Battle_counterRecord(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  if (!move_.get(k_fixedDamage).oget(k_kind).is(s_counter)) { return V(); }
  const V cat_ = move_.get(k_fixedDamage).get(k_category);
  return (cat_.b() ? user_.get(k_lastHits).at(cat_) : user_.get(k_lastHits).get(k_any)); return V();
}

V Battle_decoyHolds(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1]; const V& category_ = a[2];
  const V dc_ = Battle_defHooks(self, {user_, t_}).get(k_decoy);
  return V(((((!!dc_.b() && !t_.get(k_decoyUsed).b()) && !!category_.b()) && !category_.is(s_status)) && (!dc_.get(k_category).b() || dc_.get(k_category).eq(category_)))); return V();
}
}  // namespace gen
}  // namespace ashveil
