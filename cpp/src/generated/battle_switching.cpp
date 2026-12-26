// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_runDrags(const V& self, const Args& a) {
  const V by_ = self.get(k_dragger); const V mover_ = self.get(k_currentMoveUser); const V ignorer_ = self.get(k_abilityIgnorer);
  self.put(k_dragger, V::null());
  for (js::Iter it1(self.get(k_pendingDrags).splice({V(0.0)})); it1.next();) { const V c_ = it1.value();
    if (((self.get(k_ended).b() || c_.get(k_fainted).b()) || !c_.get(k_isActive).b())) { continue; }
    if (self.get(k_opts).get(k_wild).b()) {
      Battle_msg(self, {js::cat({c_.get(k_name), " was blown away!"})});
      self.put(k_fled, V(true));
      Battle_finish(self, {});
      return V();
    }
    const V bench_ = Battle_benchOf(self, {c_});
    if (!js::truthy(bench_.len())) { continue; }
    const V side_ = self.get(k_sides).at(c_.get(k_side)); const V to_ = bench_.at(f_randInt({self.get(k_rng), V(0.0), V((bench_.len() - 1.0))}));
    Battle_msg(self, {js::cat({c_.get(k_name), " was dragged out!"})});
    if (by_.b()) { self.put(k_currentMoveUser, self.set(k_abilityIgnorer, by_)); }
    { const auto end2 = js::finally([&] {
        self.put(k_currentMoveUser, mover_);
        self.put(k_abilityIgnorer, ignorer_);
      });
      Battle_doSwitch(self, {side_, V(side_.get(k_active).indexOf(c_)), to_});
    }
  } return V();
}

V Battle_runExits(const V& self, const Args& a) {
  Battle_runDrags(self, {});
  while (js::truthy(self.get(k_pendingEjects).len())) {
    const V x_ = self.get(k_pendingEjects).shift(); const V h_ = x_.get(k_holder);
    if ((((self.get(k_ended).b() || h_.get(k_fainted).b()) || !h_.get(k_isActive).b()) || !Battle_foeSide(self, {h_}).get(k_party).some([&](const V& p_, const V&) -> bool { return p_.get(k_able).b(); }))) { continue; }
    if (((self.get(k_opts).get(k_wild).b() && h_.get(k_side).eqN(1.0)) && (x_.get(k_how).is(s_ability_2) || x_.get(k_fleesWild).b()))) {
      Battle_msg(self, {(x_.get(k_how).is(s_ability_2) ? js::cat({"[", Battle_abilityName(self, {h_}), "] ", h_.get(k_name), " fled!"}) : js::cat({h_.get(k_name), " fled!"}))});
      self.put(k_fled, V(true));
      Battle_finish(self, {});
      return V(false);
    }
    const V bench_ = Battle_benchOf(self, {h_});
    if (!js::truthy(bench_.len())) { continue; }
    if (x_.get(k_how).is(s_ability_2)) { Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {h_}), "] ", h_.get(k_name), " retreated!"})}); }
    const bool picked_ = (!x_.get(k_to).isUndef() && bench_.includes(x_.get(k_to)));
    if (((!picked_ && h_.get(k_mine).b()) && self.get(k_opts).get(k_asksWhoComesIn).b())) {
      self.put(k_awaiting, x_);
      return V(true);
    }
    Battle_leave(self, {x_, (picked_ ? x_.get(k_to) : Battle_nextIn(self, {h_.get(k_side), h_.get(k_team), bench_}))});
  }
  return V(false); return V();
}

V Battle_nextIn(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& team_ = a[1]; const V& bench_ = a[2];
  return ((side_.b() || team_.b()) ? f_pickReplacement({self, side_, bench_, self.get(k_sides).at(side_).get(k_teams).at(team_).get(k_trainer).oget(k_aiTier).nn(V(0.0))}) : bench_.at(0.0)); return V();
}

V Battle_leave(const V& self, const Args& a) {
  const V& x_ = a[0]; const V& to_ = a[1];
  const V h_ = x_.get(k_holder); const V side_ = self.get(k_sides).at(h_.get(k_side)); const double slot_ = side_.get(k_active).indexOf(h_);
  if (!x_.get(k_pass).b()) { Battle_pursue(self, {h_}); }
  if (((self.get(k_ended).b() || h_.get(k_fainted).b()) || !side_.get(k_active).at(slot_).eq(h_))) { return V(); }
  Battle_doSwitch(self, {side_, V(slot_), to_, x_.get(k_pass).nn(V(false))}); return V();
}

V Battle_onEntry(const V& self, const Args& a) {
  const V& c_ = a[0];
  Battle_arrive(self, {V::arr({c_})}); return V();
}

V Battle_raisePrize(const V& self, const Args& a) {
  const V& by_ = a[0]; const V& times_ = a[1];
  if (self.get(k_prizeRaisedBy).has(by_)) { return V(); }
  self.get(k_prizeRaisedBy).add1(by_);
  self.upd(k_prizeMultiplier, [&](const V& old1) { return V(old1.n() * times_.n()); }); return V();
}

V Battle_arrive(const V& self, const Args& a) {
  const V& list_ = a[0];
  const V order_ = V::arr().spread(list_).sort([&](const V& a_, const V& b_) -> double { return js::NN{Battle_speed(self, {b_}).n(), Battle_speed(self, {a_}).n()}.sub(); });
  for (js::Iter it1(order_); it1.next();) { const V c_ = it1.value();
    c_.put(k_isActive, V(true));
    c_.put(k_moveActions, V(0.0));
    Battle_stillStirred(self, {c_});
  }
  self.put(k_arriving, V::arr().spread(order_));
  const V hp_ = V::arr({});
  const V before_ = self.get(k_betweenMoves);
  self.put(k_betweenMoves, V(true));
  for (js::Iter it2(order_); it2.next();) { const V c_ = it2.value();
    self.put(k_arriving, self.get(k_arriving).filter([&](const V& o_, const V&) -> bool { return !o_.eq(c_); }));
    hp_.push({Battle_comeIn(self, {c_})});
  }
  self.put(k_betweenMoves, before_);
  for (js::Iter it3(order_); it3.next();) { const V c_ = it3.value();
    if (!c_.get(k_fainted).b()) {
      if (c_.get(k_abilityHooks).get(k_onSwitchIn).oget(k_afterOthers).b()) { Battle_runSwitchInAbility(self, {c_, V(true)}); }
      Battle_crestEntry(self, {c_, V(true)});
    }
  }
  for (js::Iter it4(order_); it4.next();) { const V c_ = it4.value();
    if (!c_.get(k_fainted).b()) { Battle_fieldSwitchIn(self, {c_}); }
  }
  Battle_seekTraces(self, {});
  Battle_activationItems(self, {});
  for (js::Iter it5(order_); it5.next();) { const V c_ = it5.value();
    if (((c_.get(k_boss).b() && !c_.get(k_bossEntryDone).b()) && !c_.get(k_fainted).b())) {
      c_.put(k_bossEntryDone, V(true));
      if (c_.get(k_boss).get(k_helpers).oget(k_from).is(s_start)) { self.get(k_callers).push({V::rec().p(k_c, c_).p(k_counts, V(false))}); }
      if (c_.get(k_boss).get(k_helpers).oget(k_from).is(s_turnEnd)) { c_.put(k_nextCall, self.get(k_turn).add(V(1.0))); }
      if (c_.get(k_boss).get(k_onEntry).b()) { Battle_applyBossEffect(self, {c_, c_.get(k_boss).get(k_onEntry)}); }
    }
  }
  if (!self.get(k_openingEntries).b()) {
    Battle_settleBoosts(self, {});
    Battle_update(self, {});
  }
  order_.forEach([&](const V& c_, const V& i_) -> void { Battle_exitIfHurt(self, {c_, hp_.at(i_)}); }); return V();
}

V Battle_drawOnParty(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V from_ = c_.get(k_crest).oget(k_stats).oget(k_fromParty);
  if ((!from_.b() || c_.get(k_transformed).b())) { return V(); }
  const V add_ = V::rec().spread(c_.get(k_stats));
  for (js::Iter it1(Battle_comrades(self, {c_})); it1.next();) { const V o_ = it1.value();
    if ((!o_.eq(c_) && o_.get(k_able).b())) { for (js::Iter it2(V::arr({s_atk, s_def, s_spa, s_spd, s_spe})); it2.next();) { const V k_ = it2.value();
        add_.updAt(k_, [&](const V& old3) { return old3.add(V(std::floor(((o_.get(k_stats).at(k_).n() * js::round((from_.get(k_part).n() * 100.0))) / 100.0)))); });
      } }
  }
  c_.put(k_stats, add_);
  c_.put(k_rawStatsChanged, V(true));
  Battle_msg(self, {from_.get(k_message).replaceAll(s_name, c_.get(k_name))}); return V();
}

V Battle_comeIn(const V& self, const Args& a) {
  const V& c_ = a[0];
  Battle_applyEntryForms(self, {c_});
  const V coin_ = ((c_.get(k_side).eqN(0.0) && c_.get(k_item).b()) ? self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_held).oget(k_prizeMultiplier) : V());
  if (coin_.b()) { Battle_raisePrize(self, {s_item, coin_}); }
  Battle_drawOnParty(self, {c_});
  if ((c_.get(k_hooks).get(k_modeByCategory).b() && c_.get(k_ref).get(k_moves).at(0.0).b())) { Battle_takeMode(self, {c_, GameData_getMove(self.get(k_data), {c_.get(k_ref).get(k_moves).at(0.0).get(k_id)}).get(k_category)}); }
  if (c_.get(k_hooks).get(k_typeFromItem).b()) {
    const V it_ = Battle_itemTypeFor(self, {c_, c_.get(k_hooks).get(k_typeFromItem)});
    if (it_.b()) { BattleCreature_setTypes(c_, {V::arr({it_})}); }
  }
  const double hwSlot_ = self.get(k_sides).at(c_.get(k_side)).get(k_active).indexOf(c_);
  const V hw_ = self.get(k_healingWishes).find([&](const V& w_, const V&) -> bool { return (w_.get(k_side).eq(c_.get(k_side)) && w_.get(k_slot).eqN(hwSlot_)); });
  if ((hw_.b() && (((hw_.get(k_hpOnly).b() || (c_.get(k_hp).n() < c_.get(k_maxHp).n())) || c_.get(k_status).b()) || (hw_.get(k_restorePp).b() && c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return (m_.get(k_pp).n() < m_.get(k_maxPp).n()); }))))) {
    self.get(k_healingWishes).splice({V(self.get(k_healingWishes).indexOf(hw_)), V(1.0)});
    const bool hurt_ = (c_.get(k_hp).n() < c_.get(k_maxHp).n());
    c_.put(k_hp, c_.get(k_maxHp));
    if (!hw_.get(k_hpOnly).b()) { c_.put(k_status, V::null()); }
    if (hw_.get(k_restorePp).b()) { for (js::Iter it1(c_.get(k_ref).get(k_moves)); it1.next();) { const V m_ = it1.value();
        m_.put(k_pp, m_.get(k_maxPp));
      } }
    if ((!hw_.get(k_hpOnly).b() || hurt_)) { Battle_msg(self, {hw_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
    if (hw_.get(k_stats).b()) { Battle_boost(self, {c_, hw_.get(k_stats)}); }
  }
  const V hpOnEntry_ = c_.get(k_hp);
  Battle_noteMatchups(self, {});
  const V side_ = Battle_ownSide(self, {c_});
  for (js::Iter it2(((Battle_heldOf(self, {c_}).oget(k_hazardImmune).b() || self.get(k_openingEntries).b()) ? V::arr({}) : side_.get(k_hazards))); it2.next();) { const V hz_ = it2.at(0); const V layers_ = it2.at(1);
    const V def_ = self.get(k_data).get(k_hazards).mGet(hz_);
    V hto_;
    for (js::Iter it3(Battle_fieldParts(self, {})); it3.next();) { const V p_ = it3.value();
      hto_ = p_.get(k_mods).get(k_hazardTypes).oat(hz_).nnV([&] { return hto_; });
    }
    const V vh_ = Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return js::optB(p_.get(k_mods).get(k_vanishingHazards).oget(k_hazards), [&](const V& o5) { return o5.includes(hz_); }); }).oget(k_mods).oget(k_vanishingHazards);
    if (vh_.b()) {
      side_.get(k_hazards).del(hz_);
      if (vh_.get(k_message).b()) { Battle_msg(self, {vh_.get(k_message)}); }
      continue;
    }
    if ((!def_.b() || ((def_.get(k_groundedOnly).b() && !Battle_isGrounded(self, {c_}).b()) && !hto_.oget(k_hitsAirborne).b()))) { continue; }
    if (Battle_swallowedHazard(self, {hz_}).b()) { continue; }
    if (((js::optB(def_.get(k_absorbedByTypes), [&](const V& o6) { return o6.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }) && Battle_isGrounded(self, {c_}).b()) && !Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return js::optB(p_.get(k_mods).get(k_unabsorbedHazards), [&](const V& o7) { return o7.includes(hz_); }); }))) {
      side_.get(k_hazards).del(hz_);
      Battle_msg(self, {js::cat({c_.get(k_name), " absorbed the ", def_.get(k_name), "!"})});
      continue;
    }
    V pct_ = V(0.0); V hurtMsg_ = js::cat({c_.get(k_name), " was hurt by ", def_.get(k_name), "!"});
    if (def_.get(k_kind).is(s_typeScaled)) {
      V ht_ = def_.get(k_type).nn(s_);
      for (js::Iter it8(Battle_fieldParts(self, {})); it8.next();) { const V p_ = it8.value();
        const V o_ = p_.get(k_mods).get(k_hazardTypes).oat(hz_);
        if (o_.b()) {
          ht_ = Battle_cycleResolve(self, {o_.get(k_type)}).nnV([&] { return ht_; });
          if (o_.get(k_message).b()) { hurtMsg_ = o_.get(k_message).replaceAll(s_name, c_.get(k_name)); }
        }
      }
      pct_ = V(js::NN{js::nnN(def_.get(k_basePercent), 0.0), Battle_effectiveness(self, {ht_, c_}).n()}.mul());
    } else {
      pct_ = js::opt(def_.get(k_layerPercents), [&](const V& o9) { return o9.at((js::minOf({layers_.n(), def_.get(k_layerPercents).len()}) - 1.0)); }).nn(V(0.0));
      if (hto_.b()) {
        const V ht_ = Battle_cycleResolve(self, {hto_.get(k_type)});
        if (ht_.b()) { pct_ = V(pct_.n() * Battle_effectiveness(self, {ht_, c_}).n()); }
        if (hto_.get(k_message).b()) { hurtMsg_ = hto_.get(k_message).replaceAll(s_name, c_.get(k_name)); }
      }
    }
    for (js::Iter it10(Battle_fieldParts(self, {})); it10.next();) { const V p_ = it10.value();
      pct_ = V(pct_.n() * js::nnN(p_.get(k_mods).get(k_hazardMultipliers).oat(hz_), 1.0));
    }
    const double dmg_ = std::floor((c_.get(k_maxHp).n() * pct_.n()));
    if (((dmg_ > 0.0) && !c_.get(k_hooks).get(k_magicGuard).b())) {
      Battle_msg(self, {hurtMsg_});
      Battle_applyDamage(self, {c_, V(dmg_), V::rec().p(k_indirect, V(true))});
    }
    if (c_.get(k_fainted).b()) { return hpOnEntry_; }
    const V st_ = js::opt(def_.get(k_statusByLayer), [&](const V& o12) { return o12.at((js::minOf({layers_.n(), def_.get(k_statusByLayer).len()}) - 1.0)); });
    const V foes_ = Battle_foeSide(self, {c_}).get(k_active);
    const V setter_ = (self.get(k_currentMoveUser).oget(k_side).eqN((1.0 - c_.get(k_side).n())) ? self.get(k_currentMoveUser) : foes_.find([&](const V& f_, const V&) -> bool { return (f_.b() && !f_.get(k_fainted).b()); }).nnV([&] { return foes_.find([&](const V& f_, const V&) -> bool { return f_.b(); }); }).nn(V()));
    if (((((st_.b() && !c_.get(k_status).b()) && !Battle_statusShield(self, {c_, st_, setter_}).b()) && !Battle_statusWarded(self, {c_, st_, setter_}).b()) && !Battle_statusImmune(self, {c_, st_}).b())) { Battle_inflictStatus(self, {c_, st_}); }
    V hzBoosts_ = def_.get(k_boosts);
    for (js::Iter it13(Battle_fieldParts(self, {})); it13.next();) { const V p_ = it13.value();
      hzBoosts_ = p_.get(k_mods).get(k_hazardBoosts).oat(hz_).nnV([&] { return hzBoosts_; });
    }
    if (hzBoosts_.b()) { Battle_boost(self, {c_, hzBoosts_, setter_}); }
  }
  for (js::Iter it14(Battle_fieldParts(self, {})); it14.next();) { const V p_ = it14.value();
    for (js::Iter it15(p_.get(k_mods).get(k_onSwitchIn).nnV([&] { return V::arr({}); })); it15.next();) { const V rule_ = it15.value();
      Battle_applyFieldRule(self, {rule_, p_.get(k_field).get(k_name), V::arr({c_})});
      if (c_.get(k_fainted).b()) { return hpOnEntry_; }
    }
  }
  const V role_ = Battle_roleOf(self, {c_});
  if (role_.b()) {
    if (role_.get(k_message).b()) { Battle_msg(self, {role_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
    if (role_.get(k_stats).b()) { Battle_boost(self, {c_, role_.get(k_stats)}); }
    if (c_.get(k_fainted).b()) { return hpOnEntry_; }
  }
  const V wild_ = ((c_.get(k_side).eqN(1.0) && self.get(k_opts).get(k_wild).b()) ? Battle_heldOf(self, {c_}).oget(k_wildEntry) : V());
  if (wild_.b()) {
    self.put(k_boostMessages, V::rec().p(k_c, c_).p(k_lines, js::fromEntries(js::objKeys(wild_.get(k_stats)).mapV([&](const V& k_, const V& i_) -> V { return V::arr({k_, (i_.b() ? s_ : wild_.get(k_message))}); }))));
    { const auto end16 = js::finally([&] {
        self.put(k_boostMessages, V::null());
      });
      Battle_boost(self, {c_, wild_.get(k_stats), V(), V(false), V(true)});
    }
  }
  Battle_checkThreshold(self, {c_, s_entry});
  const V melt_ = c_.get(k_hooks).get(k_decoy).oget(k_meltsOnEntry);
  if (((melt_.b() && !c_.get(k_decoyUsed).b()) && !c_.get(k_fainted).b())) {
    c_.put(k_decoyUsed, V(true));
    Battle_msg(self, {melt_.replaceAll(s_name, c_.get(k_name))});
  }
  if (c_.get(k_decoyUsed).b()) {
    Battle_decoyForm(self, {c_});
    Battle_restoreDecoy(self, {c_});
  }
  if (((c_.get(k_heroic).b() && c_.get(k_hooks).get(k_heroForm).b()) && !c_.get(k_megaEvolved).b())) {
    const V h_ = BattleCreature_resolveForm(c_, {c_.get(k_hooks).get(k_heroForm).get(k_form)});
    if ((h_.b() && !h_.eq(c_.get(k_formId)))) { BattleCreature_changeForm(c_, {h_, V(false)}); }
    if (!c_.get(k_heroAnnounced).b()) {
      c_.put(k_heroAnnounced, V(true));
      Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_hooks).get(k_heroForm).get(k_message).replaceAll(s_name, c_.get(k_name))})});
    }
  }
  if (!c_.get(k_abilityHooks).get(k_onSwitchIn).oget(k_afterOthers).b()) { Battle_runSwitchInAbility(self, {c_, V(true)}); }
  if (!c_.get(k_fainted).b()) { Battle_crestEntry(self, {c_, V(false)}); }
  return hpOnEntry_; return V();
}

V Battle_doSwitch(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& slot_ = a[1]; const V& partyIndex_ = a[2]; const V pass_ = a[3].isUndef() ? V(false) : a[3]; const V later_ = a[4].isUndef() ? V(false) : a[4];
  const V incoming_ = side_.get(k_party).at(partyIndex_);
  if ((((!incoming_.b() || !incoming_.get(k_able).b()) || incoming_.get(k_isActive).b()) || !incoming_.get(k_team).eq(Battle_teamAt(self, {side_.get(k_id), slot_})))) { return V(); }
  const V out_ = side_.get(k_active).at(slot_);
  if (out_.b()) {
    Battle_primalCheck(self, {out_});
    Battle_freeCarried(self, {out_, V(true)});
    out_.put(k_carriedBy, V::null());
    Battle_switchOutAbility(self, {out_});
    Battle_endGas(self, {out_, Battle_gasOf(self, {out_})});
  }
  const auto passes_ = [=](const Args& a) -> bool { const V& v_ = a[0]; return (pass_.is(s_substitute) ? !!self.get(k_data).get(k_volatiles).mGet(v_).oget(k_substitute).b() : !!self.get(k_data).get(k_volatiles).mGet(v_).oget(k_passable).b()); };
  const V kept_ = ((pass_.b() && out_.b()) ? V::rec().p(k_boosts, (pass_.is(s_substitute) ? V::rec() : V::rec().spread(out_.get(k_boosts)))).p(k_sub, out_.get(k_substituteHp)).p(k_vols, V::arr().spread(out_.get(k_volatiles)).filter([&](const V& p5, const V&) -> bool { const V v_ = p5.at(0.0); return passes_({v_}); })).p(k_src, V::arr().spread(out_.get(k_volatileSource)).filter([&](const V& p6, const V&) -> bool { const V v_ = p6.at(0.0); return passes_({v_}); })).p(k_crit, V::arr().spread(out_.get(k_critTyped)).filter([&](const V& x7, const V& i8) -> bool { return passes_({x7, i8}); })).p(k_trick, (pass_.is(s_substitute) ? V::null() : out_.get(k_statTrick))) : V::null());
  if (out_.b()) {
    const V outName_ = out_.get(k_name);
    Battle_cancelMove(self, {out_});
    Battle_releaseHeld(self, {out_});
    BattleCreature_resetOnSwitchOut(out_, {});
    Battle_msg(self, {js::cat({outName_, " was withdrawn."})});
  }
  side_.get(k_active).putAt(slot_, incoming_);
  Battle_disguise(self, {incoming_});
  Battle_msg(self, {js::cat({incoming_.get(k_name), " was sent out!"})});
  if (kept_.b()) {
    js::assign(incoming_.get(k_boosts), {kept_.get(k_boosts)});
    for (js::Iter it9(kept_.get(k_vols)); it9.next();) { const V v_ = it9.at(0); const V n_ = it9.at(1);
      incoming_.get(k_volatiles).mSet(v_, n_);
    }
    for (js::Iter it10(kept_.get(k_src)); it10.next();) { const V v_ = it10.at(0); const V s_ = it10.at(1);
      incoming_.get(k_volatileSource).mSet(v_, s_);
    }
    for (js::Iter it11(kept_.get(k_crit)); it11.next();) { const V v_ = it11.value();
      incoming_.get(k_critTyped).add1(v_);
    }
    if (kept_.get(k_trick).b()) { Battle_tradeStats(self, {incoming_, kept_.get(k_trick)}); }
    if (incoming_.get(k_volatiles).has(s_substitute)) { incoming_.put(k_substituteHp, kept_.get(k_sub)); }
  }
  if (later_.b()) { self.get(k_arriving).push({incoming_}); } else { Battle_onEntry(self, {incoming_}); } return V();
}

V Battle_callHelp(const V& self, const Args& a) {
  for (js::Iter it1(self.get(k_callers).splice({V(0.0)})); it1.next();) { const V t2 = it1.value(); const V c_ = t2.get(k_c); const V counts_ = t2.get(k_counts);
    if ((!self.get(k_ended).b() && !c_.get(k_fainted).b())) { Battle_summon(self, {c_, counts_}); }
  } return V();
}

V Battle_helpReady(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V h_ = c_.get(k_boss).oget(k_helpers); const V pool_ = js::opt(self.get(k_opts).get(k_helpers), [&](const V& o2) { return o2.at(c_.get(k_partyIndex)); });
  return V((((!!h_.b() && !!pool_.oget(k_length).b()) && (h_.get(k_limit).eqN(0.0) || (c_.get(k_helpersCame).n() < js::nnN(h_.get(k_limit), [&] { return pool_.len(); })))) && !Battle_ownSide(self, {c_}).get(k_party).some([&](const V& o_, const V&) -> bool { return (o_.get(k_helper).b() && o_.get(k_able).b()); }))); return V();
}

V Battle_summon(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& counts_ = a[1];
  const V h_ = c_.get(k_boss).get(k_helpers); const V side_ = Battle_ownSide(self, {c_});
  if ((h_.get(k_every).b() && !c_.get(k_nextCall).b())) { c_.put(k_nextCall, V((self.get(k_turn).add(h_.get(k_every)).n() - (counts_.b() ? 1.0 : 0.0)))); }
  if (!Battle_helpReady(self, {c_}).b()) { return V(); }
  const V wanted_ = Battle_gaps(self, {side_.get(k_id)});
  double at_ = side_.get(k_active).findIndex([&](const V& o_, const V& i_) -> bool { return (((!o_.b() || o_.get(k_fainted).b()) && !o_.eq(c_)) && !wanted_.includes(i_)); });
  if (((at_ < 0.0) && (side_.get(k_active).len() == 1.0))) { at_ = 1.0; }
  if ((at_ < 0.0)) { return V(); }
  const V pool_ = self.get(k_opts).get(k_helpers).at(c_.get(k_partyIndex)); const V from_ = pool_.at(std::fmod(c_.get(k_helpersCame).n(), pool_.len()));
  const V come_ = BattleCreature_new({self.get(k_data), V::rec().spread(from_).p(k_moves, from_.get(k_moves).mapV([&](const V& m_, const V&) -> V { return V::rec().spread(m_); })), side_.get(k_id), V(side_.get(k_party).len()), V::arr({}), c_.get(k_team)});
  come_.put(k_helper, V(true));
  Battle_tie(self, {come_});
  c_.inc(k_helpersCame, 1.0);
  const V gone_ = side_.get(k_active).at(at_);
  if (gone_.b()) { BattleCreature_resetOnSwitchOut(gone_, {}); }
  side_.get(k_party).push({come_});
  side_.get(k_active).putAt(V(at_), come_);
  Battle_disguise(self, {come_});
  Battle_msg(self, {h_.get(k_message).nn(s_name_called_for_help_helper_appe).replaceAll(s_name, c_.get(k_name)).replaceAll(s_helper, come_.get(k_name))});
  Battle_onEntry(self, {come_});
  Battle_settleBoosts(self, {});
  Battle_checkEnd(self, {}); return V();
}

V Battle_releaseHeld(const V& self, const Args& a) {
  const V& gone_ = a[0];
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V o_ = it1.value();
    for (js::Iter it2(V::arr().spread(o_.get(k_volatileSource))); it2.next();) { const V v_ = it2.at(0); const V src_ = it2.at(1);
      if (((o_.eq(gone_) || !src_.get(k_c).eq(gone_)) || !(v_.is(s_infatuation) || self.get(k_data).get(k_volatiles).mGet(v_).oget(k_endsWhenSourceLeaves).b()))) { continue; }
      o_.get(k_volatiles).del(v_);
      o_.get(k_volatileSource).del(v_);
    }
  } return V();
}

V Battle_canTera(const V& self, const Args& a) {
  const V& c_ = a[0];
  const bool allowed_ = (c_.get(k_team).b() ? (!!self.get(k_opts).get(k_aiTerastallizesAll).b() || !!js::optB(Battle_teamOf(self, {c_}).get(k_trainer).oget(k_party), [&](const V& o1) { return o1.some([&](const V& m_, const V&) -> bool { return m_.get(k_terastallize).b(); }); })) : !!js::opt(self.get(k_opts).get(k_teraAllowed), [&](const V& o4) { return o4.at(c_.get(k_side)); }).b());
  if ((((((c_.get(k_terastallized).b() || c_.get(k_fainted).b()) || c_.get(k_noChoice).b()) || !allowed_) || Battle_teamOf(self, {c_}).get(k_teraUsed).b()) || !js::truthy(Battle_validMoves(self, {c_}).len()))) { return V(false); }
  if ((c_.get(k_transformed).b() && c_.get(k_species).get(k_tera).b())) { return V(false); }
  const V it_ = (c_.get(k_item).b() ? self.get(k_data).get(k_items).mGet(c_.get(k_item)) : V());
  return V((!it_.oget(k_zCrystal).b() && !Battle_canMega(self, {c_}).b())); return V();
}

V Battle_teraPlanned(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V((!!self.get(k_opts).get(k_aiTerastallizesAll).b() || !!Battle_trainerMon(self, {c_}).oget(k_terastallize).b())); return V();
}

V Battle_terastallize(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (!Battle_canTera(self, {c_}).b()) { return V(); }
  if ((c_.get(k_illusionOf).b() && GameData_getSpecies(self.get(k_data), {c_.get(k_illusionOf).get(k_speciesId)}).get(k_tera).b())) { Battle_breakIllusion(self, {c_}); }
  const V own_ = (c_.get(k_transformed).b() ? V() : c_.get(k_species).get(k_tera)); const V before_ = c_.get(k_ability);
  c_.put(k_terastallized, c_.get(k_teraType));
  Battle_teamOf(self, {c_}).put(k_teraUsed, V(true));
  Battle_msg(self, {js::cat({c_.get(k_name), " Terastallized into the ", c_.get(k_terastallized), " type!"})});
  const V form_ = (own_.oget(k_form).b() ? BattleCreature_resolveForm(c_, {own_.get(k_form)}) : V::null());
  if ((form_.b() && !form_.eq(c_.get(k_formId)))) {
    BattleCreature_settleForm(c_, {form_, V(true)});
    Battle_msg(self, {js::cat({c_.get(k_name), " changed to ", c_.get(k_species).get(k_name), "!"})});
  } else if ((c_.get(k_altMode).b() && !c_.get(k_transformed).b())) { c_.put(k_homeForm, c_.get(k_formId)); }
  if (own_.oget(k_ability).b()) { c_.put(k_ability, c_.set(k_baseAbility, own_.get(k_ability))); }
  if (!c_.get(k_ability).eq(before_)) { Battle_runSwitchInAbility(self, {c_}); }
  const V ot_ = c_.get(k_hooks).get(k_onTerastallize);
  if ((ot_.oget(k_clearWeather).b() && self.get(k_weather).b())) {
    self.put(k_weather, V::null());
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] The weather disappeared!"})});
  }
  if ((ot_.oget(k_clearTerrain).b() && self.get(k_terrain).b())) {
    Battle_endField(self, {});
  }
  if (ot_.oget(k_selfStats).b()) { Battle_boost(self, {c_, ot_.get(k_selfStats)}); }
  Battle_syncWeatherTypes(self, {});
  Battle_settleBoosts(self, {}); return V();
}

V Battle_canMega(const V& self, const Args& a) {
  const V& c_ = a[0];
  if ((((c_.get(k_megaEvolved).b() || c_.get(k_transformed).b()) || c_.get(k_noChoice).b()) || !js::truthy(Battle_validMoves(self, {c_}).len()))) { return V::null(); }
  const V item_ = (c_.get(k_item).b() ? self.get(k_data).get(k_items).mGet(c_.get(k_item)) : V()); const V team_ = Battle_teamOf(self, {c_}); const V ms_ = item_.oget(k_megaStone);
  const V pair_ = (ms_.b() ? V::arr().a(ms_).spread(ms_.get(k_others).nnV([&] { return V::arr({}); })).find([&](const V& p_, const V&) -> bool { return (js::toStr(p_.get(k_baseForm)).eq(c_.get(k_formId)) || js::toStr(p_.get(k_baseForm)).eq(c_.get(k_ref).get(k_speciesId))); }) : V());
  if (((ms_.b() && pair_.b()) && !(ms_.get(k_burst).b() ? team_.get(k_burstUsed).b() : team_.get(k_megaUsed).b()))) { return js::toStr(pair_.get(k_megaForm)); }
  if ((team_.get(k_megaUsed).b() || item_.oget(k_zCrystal).b())) { return V::null(); }
  return GameData_getSpecies(self.get(k_data), {c_.get(k_ref).get(k_speciesId)}).get(k_altForms).find([&](const V& f_, const V&) -> bool { return c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(self.get(k_data).get(k_species).mGet(f_).oget(k_requiredMove)); }); }).nn(V::null()); return V();
}

V Battle_megaEvolve(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V form_ = Battle_canMega(self, {c_});
  if (!form_.b()) { return V(false); }
  const V ms_ = (c_.get(k_item).b() ? self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_megaStone) : V()); const V team_ = Battle_teamOf(self, {c_}); const V gas_ = Battle_gasOf(self, {c_});
  if (ms_.oget(k_burst).b()) { Battle_msg(self, {js::cat({"Bright light is about to burst out of ", c_.get(k_name), "!"})}); }
  BattleCreature_settleForm(c_, {form_, V(true), V(false)});
  c_.put(k_megaEvolved, V(true));
  if (ms_.oget(k_burst).b()) { team_.put(k_burstUsed, V(true)); } else { team_.put(k_megaUsed, V(true)); }
  Battle_msg(self, {(ms_.oget(k_burst).b() ? js::cat({c_.get(k_name), " regained its true power through Ultra Burst!"}) : js::cat({c_.get(k_name), " mega evolved into ", c_.get(k_species).get(k_name), "!"}))});
  Battle_swapMoves(self, {c_, ms_.oget(k_moveSwap)});
  if (!Battle_gasOf(self, {c_}).b()) { Battle_endGas(self, {c_, gas_}); }
  Battle_runSwitchInAbility(self, {c_});
  Battle_settleBoosts(self, {});
  return V(true); return V();
}

V Battle_canSwitchOut(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (((c_.get(k_commanding).b() || c_.get(k_commandedBy).b()) || c_.get(k_carriedBy).b())) { return V(false); }
  if (Battle_heldOf(self, {c_}).oget(k_ignoresTrapping).b()) { return V(true); }
  const bool ghost_ = c_.get(k_types).includes(s_Ghost);
  if (!ghost_) {
    if (V::arr().spread(self.get(k_pseudo).keys()).some([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_pseudo).mGet(id_).oget(k_preventsSwitching).b(); })) { return V(false); }
    if ((c_.get(k_volatiles).has(s_trapped) || Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_trapsHolder).b()); })}).b())) { return V(false); }
  }
  return V(!Battle_foeSide(self, {c_}).get(k_active).some([&](const V& f_, const V&) -> bool { const V tf_ = ((f_.b() && !f_.get(k_fainted).b()) ? f_.get(k_hooks).get(k_trapsFoes) : V());
    return (((((!!tf_.b() && (!ghost_ || !!tf_.get(k_ghosts).b())) && (!tf_.get(k_status).b() || c_.get(k_status).eq(tf_.get(k_status)))) && (!tf_.get(k_types).b() || tf_.get(k_types).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }))) && (!tf_.get(k_groundedOnly).b() || Battle_isGrounded(self, {c_}).b())) && (!tf_.get(k_exceptAbility).b() || !BattleCreature_hasWorking(c_, {tf_.get(k_exceptAbility)}).b())); return false; })); return V();
}

V Battle_exitIfHurt(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& before_ = a[1]; const V& by_ = a[2];
  const V so_ = c_.get(k_hooks).get(k_switchOutBelow);
  if (((((!so_.b() || c_.get(k_fainted).b()) || !c_.get(k_isActive).b()) || (before_.n() <= (c_.get(k_maxHp).n() * so_.n()))) || (c_.get(k_hp).n() > (c_.get(k_maxHp).n() * so_.n())))) { return V(); }
  if (((self.get(k_pendingDrags).includes(c_) || self.get(k_pendingEjects).some([&](const V& p_, const V&) -> bool { return p_.get(k_holder).eq(c_); })) || !(js::truthy(Battle_benchOf(self, {c_}).len()) || (self.get(k_opts).get(k_wild).b() && c_.get(k_side).eqN(1.0))))) { return V(); }
  self.put(k_pendingEjects, V::arr({V::rec().p(k_holder, c_).p(k_by, by_).p(k_how, s_ability_2)})); return V();
}

V Battle_gaps(const V& self, const Args& a) {
  const V& side_ = a[0];
  const V s_ = self.get(k_sides).at(side_); const V left_ = s_.get(k_teams).mapV([&](const V& __, const V& t_) -> V { return V(Battle_benchFor(self, {side_, t_}).len()); }); const V slots_ = V::arr({});
  s_.get(k_active).forEach([&](const V& c_, const V& i_) -> void { const V t_ = Battle_teamAt(self, {side_, i_});
    if (((!c_.b() || (c_.get(k_fainted).b() && !c_.get(k_helper).b())) && (left_.at(t_).n() > 0.0))) {
      left_.updAt(t_, [&](const V& old1) { return V(old1.n() - 1.0); });
      slots_.push({i_});
    } });
  return slots_; return V();
}

V Battle_pendingReplacements(const V& self, const Args& a) {
  const V& side_ = a[0];
  if ((self.get(k_awaiting).b() && side_.eq(self.get(k_awaiting).get(k_holder).get(k_side)))) { return V::arr({V(self.get(k_sides).at(side_).get(k_active).indexOf(self.get(k_awaiting).get(k_holder)))}); }
  return Battle_gaps(self, {side_}).filter([&](const V& i_, const V&) -> bool { return (side_.eqN(1.0) || !Battle_teamAt(self, {V(0.0), i_}).b()); }); return V();
}

V Battle_benchFor(const V& self, const Args& a) {
  const V& side_ = a[0]; const V team_ = a[1].isUndef() ? V(0.0) : a[1];
  const V s_ = self.get(k_sides).at(side_); const V called_ = V::arr({});
  for (js::Iter it1((self.get(k_turnQueue).b() ? self.get(k_turnQueue).slice(self.get(k_turnPos).add(V(1.0)).n()) : V::arr({}))); it1.next();) { const V q_ = it1.value();
    if ((((q_.get(k_a).get(k_kind).is(s_switch) && q_.get(k_side).eq(s_)) && !q_.get(k_c).get(k_fainted).b()) && s_.get(k_active).at(q_.get(k_a).get(k_slot)).eq(q_.get(k_c)))) { called_.push({q_.get(k_a).get(k_partyIndex)}); }
  }
  return s_.get(k_party).mapV([&](const V& c_, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { return (((s_.get(k_party).at(i_).get(k_team).eq(team_) && s_.get(k_party).at(i_).get(k_able).b()) && !s_.get(k_active).includes(s_.get(k_party).at(i_))) && !called_.includes(i_)); }); return V();
}

V Battle_benchOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  return (c_.get(k_helper).b() ? V::arr({}) : Battle_benchFor(self, {c_.get(k_side), c_.get(k_team)})); return V();
}

V Battle_replace(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& slot_ = a[1]; const V& partyIndex_ = a[2];
  const V s_ = self.get(k_sides).at(side_);
  const V c_ = s_.get(k_party).at(partyIndex_);
  if ((((!c_.b() || !c_.get(k_able).b()) || s_.get(k_active).includes(c_)) || !c_.get(k_team).eq(Battle_teamAt(self, {side_, slot_})))) { js::fail(s_Invalid_replacement); }
  const V x_ = self.get(k_awaiting);
  if (x_.b()) {
    if ((!side_.eq(x_.get(k_holder).get(k_side)) || !s_.get(k_active).at(slot_).eq(x_.get(k_holder)))) { js::fail(s_Invalid_replacement); }
    self.put(k_awaiting, V::null());
    Battle_leave(self, {x_, partyIndex_});
    Battle_goOn(self, {});
    return V();
  }
  const V old_ = s_.get(k_active).at(slot_);
  if (old_.b()) { BattleCreature_resetOnSwitchOut(old_, {}); }
  s_.get(k_active).putAt(slot_, c_);
  self.put(k_triedToRun, V(false));
  Battle_disguise(self, {c_});
  Battle_msg(self, {js::cat({c_.get(k_name), " was sent out!"})});
  self.get(k_arriving).push({c_});
  Battle_fillGaps(self, {}); return V();
}

V Battle_fillGaps(const V& self, const Args& a) {
  while ((!self.get(k_ended).b() && !js::truthy(Battle_pendingReplacements(self, {V(0.0)}).len()))) {
    const double side_ = (js::truthy(Battle_gaps(self, {V(0.0)}).len()) ? 0.0 : 1.0); const V gaps_ = Battle_gaps(self, {V(side_)});
    if (js::truthy(gaps_.len())) {
      const V team_ = Battle_teamAt(self, {V(side_), gaps_.at(0.0)}); const V to_ = Battle_nextIn(self, {V(side_), team_, Battle_benchFor(self, {V(side_), team_})});
      if (((side_ == 1.0) && Battle_mayShift(self, {}).b())) {
        const V next_ = self.get(k_sides).at(1.0).get(k_party).at(to_);
        self.put(k_offer, V::rec().p(k_slot, gaps_.at(0.0)).p(k_to, to_).p(k_name, f_displayName({self.get(k_data), Battle_looksLike(self, {next_}).nnV([&] { return next_.get(k_ref); })})));
        return V();
      }
      Battle_replace(self, {V(side_), gaps_.at(0.0), to_});
      return V();
    }
    if (!js::truthy(self.get(k_arriving).len())) { return V(); }
    const V list_ = self.get(k_arriving);
    self.put(k_arriving, V::arr({}));
    Battle_arrive(self, {list_});
    if (Battle_runExits(self, {}).b()) { return V(); }
    Battle_callHelp(self, {});
    Battle_checkEnd(self, {});
  } return V();
}

V Battle_mayShift(const V& self, const Args& a) {
  const V c_ = self.get(k_sides).at(0.0).get(k_active).at(0.0);
  return V(((((((((!!self.get(k_opts).get(k_offersShift).b() && !Battle_get_formal(self).b()) && !self.get(k_opts).get(k_wild).b()) && !Battle_get_multi(self).b()) && !!c_.b()) && !c_.get(k_fainted).b()) && !js::truthy(self.get(k_arriving).len())) && !c_.get(k_locked).oget(k_kind).is(s_rampage)) && (Battle_benchFor(self, {V(0.0)}).len() > 0.0))); return V();
}

V Battle_answerShift(const V& self, const Args& a) {
  const V& to_ = a[0];
  const V o_ = self.get(k_offer);
  if (!o_.b()) { return V(); }
  self.put(k_offer, V::null());
  if ((!to_.isNull() && Battle_benchFor(self, {V(0.0)}).includes(to_))) { Battle_doSwitch(self, {self.get(k_sides).at(0.0), V(0.0), to_, V(false), V(true)}); }
  Battle_replace(self, {V(1.0), o_.get(k_slot), o_.get(k_to)}); return V();
}

V Battle_autoReplace(const V& self, const Args& a) {
  const V& side_ = a[0];
  for (js::Iter it1(Battle_pendingReplacements(self, {side_})); it1.next();) { const V slot_ = it1.value();
    const V bench_ = Battle_benchFor(self, {side_, Battle_teamAt(self, {side_, slot_})});
    if (js::truthy(bench_.len())) { Battle_replace(self, {side_, slot_, bench_.at(0.0)}); }
  } return V();
}
}  // namespace gen
}  // namespace ashveil
