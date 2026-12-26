// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V BattleCreature_new(const Args& a) {
  static const js::Access a_hp{BattleCreature_get_hp, BattleCreature_set_hp};
  static const js::Access a_maxHp{BattleCreature_get_maxHp, nullptr};
  static const js::Access a_status{BattleCreature_get_status, BattleCreature_set_status};
  static const js::Access a_fainted{BattleCreature_get_fainted, nullptr};
  static const js::Access a_able{BattleCreature_get_able, nullptr};
  static const js::Access a_sleepTurns{BattleCreature_get_sleepTurns, BattleCreature_set_sleepTurns};
  static const js::Access a_ownTypes{BattleCreature_get_ownTypes, nullptr};
  static const js::Access a_nativeTypes{BattleCreature_get_nativeTypes, nullptr};
  static const js::Access a_baseTypes{BattleCreature_get_baseTypes, nullptr};
  static const js::Access a_types{BattleCreature_get_types, nullptr};
  static const js::Access a_typesSettled{BattleCreature_get_typesSettled, nullptr};
  static const js::Access a_bareTypes{BattleCreature_get_bareTypes, nullptr};
  static const js::Access a_teraType{BattleCreature_get_teraType, nullptr};
  static const js::Access a_name{BattleCreature_get_name, nullptr};
  static const js::Access a_mine{BattleCreature_get_mine, nullptr};
  static const js::Access a_ownHooks{BattleCreature_get_ownHooks, nullptr};
  static const js::Access a_abilityHooks{BattleCreature_get_abilityHooks, nullptr};
  static const js::Access a_hooks{BattleCreature_get_hooks, nullptr};
  static const js::Access a_firmHooks{BattleCreature_get_firmHooks, nullptr};
  static const js::Access a_secondAbility{BattleCreature_get_secondAbility, nullptr};
  static const js::Access a_secondHooks{BattleCreature_get_secondHooks, nullptr};
  static const js::Access a_crest{BattleCreature_get_crest, nullptr};
  static const js::Access a_crestName{BattleCreature_get_crestName, nullptr};
  static const js::Access a_species{BattleCreature_get_species, nullptr};
  static const js::Access a_baseExp{BattleCreature_get_baseExp, nullptr};
  static const js::Access a_rootId{BattleCreature_get_rootId, nullptr};
  static const js::Access a_noChoice{BattleCreature_get_noChoice, nullptr};
  static const js::Class cls{{k_hp, &a_hp}, {k_maxHp, &a_maxHp}, {k_status, &a_status}, {k_fainted, &a_fainted}, {k_able, &a_able}, {k_sleepTurns, &a_sleepTurns}, {k_ownTypes, &a_ownTypes}, {k_nativeTypes, &a_nativeTypes}, {k_baseTypes, &a_baseTypes}, {k_types, &a_types}, {k_typesSettled, &a_typesSettled}, {k_bareTypes, &a_bareTypes}, {k_teraType, &a_teraType}, {k_name, &a_name}, {k_mine, &a_mine}, {k_ownHooks, &a_ownHooks}, {k_abilityHooks, &a_abilityHooks}, {k_hooks, &a_hooks}, {k_firmHooks, &a_firmHooks}, {k_secondAbility, &a_secondAbility}, {k_secondHooks, &a_secondHooks}, {k_crest, &a_crest}, {k_crestName, &a_crestName}, {k_species, &a_species}, {k_baseExp, &a_baseExp}, {k_rootId, &a_rootId}, {k_noChoice, &a_noChoice}};
  const V self = V::obj(cls);
  self.put(k_data, V());
  self.put(k_ref, V());
  self.put(k_side, V());
  self.put(k_partyIndex, V());
  self.put(k_bagCrests, V());
  self.put(k_team, V());
  self.put(k_formId, V());
  self.put(k_ability, V());
  self.put(k_item, V());
  self.put(k_stats, V());
  self.put(k_boosts, f_zeroBoosts({}));
  self.put(k_volatiles, V::map());
  self.put(k_contactStacks, V(0.0));
  self.put(k_thresholdFired, V(false));
  self.put(k_megaEvolved, V(false));
  self.put(k_firstTimeDone, V::set());
  self.put(k_entryDone, V::set());
  self.put(k_homeForm, V());
  self.put(k_baseAbility, V());
  self.put(k_boss, V::null());
  self.put(k_shields, V(0.0));
  self.put(k_shieldMax, V(0.0));
  self.put(k_bossEntryDone, V(false));
  self.put(k_helpersCame, V(0.0));
  self.put(k_nextCall, V(0.0));
  self.put(k_helper, V(false));
  self.put(k_typeOverride, V::null());
  self.put(k_addedType, V::null());
  self.put(k_rawStatsChanged, V(false));
  self.put(k_statTrick, V::null());
  self.put(k_terastallized, V::null());
  self.put(k_stellarBoosted, V::set());
  self.put(k_originalMoves, V::null());
  self.put(k_mimicked, V::arr({}));
  self.put(k_savedMoves, V::null());
  self.put(k_stored, V::null());
  self.put(k_transformed, V(false));
  self.put(k_preTransformForm, s_);
  self.put(k_moveStreak, V::null());
  self.put(k_reflected, V::arr({}));
  self.put(k_failedTurn, V(-1.0));
  self.put(k_loweredTurn, V(-1.0));
  self.put(k_raisedTurn, V(-1.0));
  self.put(k_timesHit, V(0.0));
  self.put(k_movesUsed, V::set());
  self.put(k_ateBerry, V(false));
  self.put(k_sprung, V(false));
  self.put(k_stockpile, V(0.0));
  self.put(k_stockpileGains, V::rec());
  self.put(k_lastMoveId, V::null());
  self.put(k_lastWasZ, V(false));
  self.put(k_lastUsedId, V::null());
  self.put(k_lockedMove, V::null());
  self.put(k_abilityLock, V::null());
  self.put(k_moveLock, V::null());
  self.put(k_toxicCounter, V(0.0));
  self.put(k_isActive, V(false));
  self.put(k_facedBy, V::set());
  self.put(k_volatileSource, V::map());
  self.put(k_critTyped, V::set());
  self.put(k_substituteHp, V(0.0));
  self.put(k_protectStreak, V(0.0));
  self.put(k_guardTurn, V(-1.0));
  self.put(k_swapStreak, V(0.0));
  self.put(k_swapTurn, V(-1.0));
  self.put(k_disabledMove, V::null());
  self.put(k_encoreMove, V::null());
  self.put(k_moveActions, V(0.0));
  self.put(k_movedThisTurn, V(false));
  self.put(k_hitBy, V::set());
  self.put(k_struck, V(false));
  self.put(k_weightLost, V(0.0));
  self.put(k_enduredOnce, V(false));
  self.put(k_revived, V(false));
  self.put(k_mode, V::null());
  self.put(k_stance, V::null());
  self.put(k_cycleAt, V(-1.0));
  self.put(k_weatherForm, V::null());
  self.put(k_lentTypes, V::arr({}));
  self.put(k_away, V(false));
  self.put(k_damagedThisTurn, V(false));
  self.put(k_consecutiveUses, V(0.0));
  self.put(k_usedWith, V::null());
  self.put(k_lastAim, V());
  self.put(k_workedTurn, V(-1.0));
  self.put(k_proteanUsed, V(false));
  self.put(k_lastBerry, V::null());
  self.put(k_lastConsumed, V::null());
  self.put(k_itemUsedTurn, V(-1.0));
  self.put(k_cudChew, V::null());
  self.put(k_decoyUsed, V(false));
  self.put(k_rampageOver, V(false));
  self.put(k_quickDrawTurn, V(-1.0));
  self.put(k_typeRestore, V::null());
  self.put(k_boosterActive, V(false));
  self.put(k_activeTurns, V(0.0));
  self.put(k_abilityFrom, V(0.0));
  self.put(k_truantLoaf, V(false));
  self.put(k_fallen, V(0.0));
  self.put(k_lastHits, V::rec());
  self.put(k_healsWait, V(false));
  self.put(k_waiting, V::rec());
  self.put(k_bestStat, V::null());
  self.put(k_decoyBreaking, V(false));
  self.put(k_locked, V::null());
  self.put(k_taken, V(false));
  self.put(k_falling, V(false));
  self.put(k_koBoosted, V(false));
  self.put(k_carriedBy, V::null());
  self.put(k_carriedMove, s_);
  self.put(k_commanding, V::null());
  self.put(k_gulpCatch, V::null());
  self.put(k_typeGuard, V::null());
  self.put(k_commandedBy, V::null());
  self.put(k_repeatGuard, V::null());
  self.put(k_illusionOf, V::null());
  self.put(k_altMode, V(false));
  self.put(k_heroic, V(false));
  self.put(k_heroAnnounced, V(false));
  self.put(k_entryFormAnnounced, V(false));
  self.put(k_weatherTyped, V(false));
  self.put(k_hooksOf, V::null());
  self.put(k_hooksThen, c_NO_HOOKS());
  self.put(k_crested, V::null());
  self.put(k_hooksOverlay, V::null());
  self.put(k_gassed, V::null());
  self.put(k_startedActive, V(false));
  const V& data_ = a[0]; const V& ref_ = a[1]; const V& side_ = a[2]; const V& partyIndex_ = a[3]; const V bagCrests_ = a[4].isUndef() ? V::arr({}) : a[4]; const V team_ = a[5].isUndef() ? V(0.0) : a[5];
  self.put(k_data, data_);
  self.put(k_ref, ref_);
  self.put(k_side, side_);
  self.put(k_partyIndex, partyIndex_);
  self.put(k_bagCrests, bagCrests_);
  self.put(k_team, team_);
  self.put(k_formId, ref_.get(k_speciesId));
  self.put(k_homeForm, ref_.get(k_speciesId));
  self.put(k_ability, ref_.get(k_ability));
  self.put(k_baseAbility, ref_.get(k_ability));
  self.put(k_item, ref_.get(k_item));
  self.put(k_stats, BattleCreature_statsAs(self, {self.get(k_formId)}));
  return self;
}

V BattleCreature_statsAs(const V& self, const Args& a) {
  const V& formId_ = a[0];
  const V crest_ = BattleCreature_crestFor(self, {formId_}); const V by_ = crest_.oget(k_stats);
  const V own_ = f_calcStats({self.get(k_data), self.get(k_ref), formId_, (self.get(k_weatherForm).b() ? js::opt(crest_.oget(k_inWeather), [&](const V& o2) { return o2.at(self.get(k_weatherForm)); }).oget(k_baseStats) : V())});
  if (!by_.b()) { return own_; }
  const V s_ = (by_.get(k_of).b() ? V::rec().spread(f_calcStats({self.get(k_data), self.get(k_ref), by_.get(k_of)})).p(k_hp, own_.get(k_hp)) : own_);
  if (by_.get(k_swap).b()) {
    const V t3 = by_.get(k_swap); const V a_ = t3.at(0.0); const V b_ = t3.at(1.0); const V was_ = s_.at(a_);
    s_.putAt(a_, s_.at(b_));
    s_.putAt(b_, was_);
  }
  for (js::Iter it4(by_.get(k_level).nnV([&] { return V::arr({}); })); it4.next();) { const V group_ = it4.value();
    double top_ = 0.0;
    for (js::Iter it5(group_); it5.next();) { const V k_ = it5.value();
      top_ = js::maxOf({top_, s_.at(k_).n()});
    }
    for (js::Iter it6(group_); it6.next();) { const V k_ = it6.value();
      s_.putAt(k_, V(top_));
    }
  }
  for (js::Iter it7(by_.get(k_times).nnV([&] { return V::rec(); }), js::Iter::Props); it7.next();) { const V k_ = it7.at(0); const V m_ = it7.at(1);
    s_.putAt(k_, V(std::floor(((s_.at(k_).n() * js::round((m_.n() * 100.0))) / 100.0))));
  }
  if (by_.get(k_share).b()) {
    const double more_ = std::floor(((s_.at(by_.get(k_share).get(k_from)).n() * js::round((by_.get(k_share).get(k_part).n() * 100.0))) / 100.0));
    for (js::Iter it8(by_.get(k_share).get(k_to)); it8.next();) { const V k_ = it8.value();
      s_.updAt(k_, [&](const V& old9) { return old9.add(V(more_)); });
    }
  }
  return s_; return V();
}

V BattleCreature_withAdded(const V& self, const Args& a) {
  const V& t_ = a[0];
  return ((self.get(k_addedType).b() && !t_.includes(self.get(k_addedType))) ? V::arr().spread(t_).a(self.get(k_addedType)) : t_); return V();
}

V BattleCreature_setTypes(const V& self, const Args& a) {
  const V& t_ = a[0];
  self.put(k_typeOverride, (t_.b() ? V::arr().spread(t_) : V::null()));
  self.put(k_addedType, V::null());
  self.put(k_reflected, V::arr({})); return V();
}

V BattleCreature_hasWorking(const V& self, const Args& a) {
  const V& ability_ = a[0];
  return V((self.get(k_ability).eq(ability_) && !BattleCreature_get_abilityHooks(self).eq(c_NO_HOOKS()))); return V();
}

V BattleCreature_withCrest(const V& self, const Args& a) {
  const V own_ = BattleCreature_get_abilityHooks(self); const V crest_ = BattleCreature_get_crest(self); const V second_ = BattleCreature_get_secondHooks(self); const V was_ = self.get(k_crested);
  if ((((was_.b() && was_.get(k_own).eq(own_)) && was_.get(k_crest).eq(crest_)) && was_.get(k_second).eq(second_))) { return was_; }
  const V t1 = crest_.get(k_hooks).nnV([&] { return V::rec(); }); const V _entry_ = t1.get(k_onSwitchIn); const V more_ = js::without(t1, {k_onSwitchIn}); const V now_ = (own_.eq(c_NO_HOOKS()) ? V() : js::opt(crest_.get(k_abilities), [&](const V& o3) { return o3.at(self.get(k_ability)); }));
  const V _entry2_ = second_.get(k_onSwitchIn); const V extra_ = js::without(second_, {k_onSwitchIn});
  const V firm_ = V::rec();
  for (js::Iter it4(more_, js::Iter::Props); it4.next();) { const V k_ = it4.at(0); const V v_ = it4.at(1);
    if (!js::optB(crest_.get(k_breakable), [&](const V& o5) { return o5.includes(k_); })) { firm_.putAt(k_, v_); }
  }
  const V made_ = V::rec().p(k_own, own_).p(k_crest, crest_).p(k_second, second_).p(k_all, f_joinHooks({f_joinHooks({(now_.b() ? V::rec().spread(own_).spread(now_) : own_), extra_}), more_})).p(k_firm, firm_);
  self.put(k_crested, made_);
  return made_; return V();
}

V BattleCreature_crestFor(const V& self, const Args& a) {
  const V& formId_ = a[0];
  const V held_ = (self.get(k_item).b() ? js::opt(self.get(k_data).get(k_items).mGet(self.get(k_item)).oget(k_crest), [&](const V& o2) { return o2.find([&](const V& k_, const V&) -> bool { return k_.get(k_species).includes(formId_); }); }) : V());
  if (held_.b()) { return held_; }
  for (js::Iter it3(self.get(k_bagCrests)); it3.next();) { const V id_ = it3.value();
    const V k_ = js::opt(self.get(k_data).get(k_items).mGet(id_).oget(k_crest), [&](const V& o5) { return o5.find([&](const V& x_, const V&) -> bool { return x_.get(k_species).includes(formId_); }); });
    if (k_.b()) { return k_; }
  }
  return V(); return V();
}

V BattleCreature_isOf(const V& self, const Args& a) {
  const V& ids_ = a[0];
  const V sp_ = BattleCreature_get_species(self);
  return V(ids_.some([&](const V& id_, const V&) -> bool { return ((id_.eq(sp_.get(k_id)) || id_.eq(sp_.get(k_baseSpecies))) || (!sp_.get(k_baseDexId).none() && id_.eq(js::toStr(sp_.get(k_baseDexId))))); })); return V();
}

V BattleCreature_resolveForm(const V& self, const Args& a) {
  const V& key_ = a[0];
  const V own_ = self.get(k_ref).get(k_speciesId);
  if (key_.is(s_base)) { return (self.get(k_data).get(k_species).has(own_) ? own_ : f_resolveFormKey({self.get(k_data).get(k_species), BattleCreature_get_rootId(self), key_})); }
  { V id_ = own_; for (; id_.includes(s__5); id_ = id_.slice(0.0, id_.lastIndexOf(s__5))) { if (self.get(k_data).get(k_species).has(js::cat({id_, "-", key_}))) { return js::cat({id_, "-", key_}); } } }
  return f_resolveFormKey({self.get(k_data).get(k_species), BattleCreature_get_rootId(self), key_}); return V();
}

V BattleCreature_takeAbility(const V& self, const Args& a) {
  const V& id_ = a[0];
  self.put(k_abilityLock, V::null());
  BattleCreature_loseAbilityVolatiles(self, {});
  self.put(k_ability, id_);
  self.put(k_proteanUsed, V(false)); return V();
}

V BattleCreature_loseAbilityVolatiles(const V& self, const Args& a) {
  for (js::Iter it1(V::arr().spread(self.get(k_volatiles).keys())); it1.next();) { const V v_ = it1.value();
    if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_ofAbility).b()) {
      self.get(k_volatiles).del(v_);
      self.get(k_volatileSource).del(v_);
    }
  } return V();
}

V BattleCreature_changeForm(const V& self, const Args& a) {
  const V& formId_ = a[0]; const V& adoptAbility_ = a[1]; const V keepDamage_ = a[2].isUndef() ? V(false) : a[2];
  const double ratio_ = (BattleCreature_get_hp(self).n() / BattleCreature_get_maxHp(self).n()); const double lost_ = (BattleCreature_get_maxHp(self).n() - BattleCreature_get_hp(self).n());
  self.put(k_formId, formId_);
  if (!BattleCreature_get_hooks(self).get(k_typeFromItem).b()) {
    BattleCreature_setTypes(self, {V::null()});
    self.put(k_weatherTyped, V(false));
  }
  self.put(k_stats, BattleCreature_statsAs(self, {formId_}));
  self.get(k_ref).put(k_hp, V(js::maxOf({1.0, (keepDamage_.b() ? (self.get(k_stats).get(k_hp).n() - lost_) : js::round((self.get(k_stats).get(k_hp).n() * ratio_)))})));
  if (adoptAbility_.b()) { BattleCreature_takeAbility(self, {GameData_getSpecies(self.get(k_data), {formId_}).get(k_abilities).at(0.0).nnV([&] { return self.get(k_ability); })}); } return V();
}

V BattleCreature_leaveWeatherForm(const V& self, const Args& a) {
  if (!self.get(k_weatherForm).b()) { return V(); }
  const double ratio_ = (BattleCreature_get_hp(self).n() / BattleCreature_get_maxHp(self).n());
  self.put(k_weatherForm, V::null());
  self.put(k_stats, BattleCreature_statsAs(self, {self.get(k_formId)}));
  self.get(k_ref).put(k_hp, (BattleCreature_get_fainted(self).b() ? V(0.0) : V(js::maxOf({1.0, js::round((self.get(k_stats).get(k_hp).n() * ratio_))})))); return V();
}

V BattleCreature_settleForm(const V& self, const Args& a) {
  const V& formId_ = a[0]; const V& adoptAbility_ = a[1]; const V keepDamage_ = a[2].isUndef() ? V(true) : a[2];
  BattleCreature_changeForm(self, {formId_, adoptAbility_, keepDamage_});
  self.put(k_homeForm, formId_);
  if (adoptAbility_.b()) { self.put(k_baseAbility, self.get(k_ability)); } return V();
}

V BattleCreature_restoreMimicked(const V& self, const Args& a) {
  for (js::Iter it1(self.get(k_mimicked).reverse()); it1.next();) { const V m_ = it1.value();
    self.get(k_ref).get(k_moves).putAt(m_.get(k_index), (m_.get(k_keepPp).b() ? V::rec().spread(m_.get(k_slot)).p(k_pp, V(js::minOf({m_.get(k_slot).get(k_maxPp).n(), self.get(k_ref).get(k_moves).at(m_.get(k_index)).get(k_pp).n()}))) : m_.get(k_slot)));
  }
  self.put(k_mimicked, V::arr({}));
  if (self.get(k_savedMoves).b()) {
    self.get(k_ref).put(k_moves, self.get(k_savedMoves));
    self.put(k_savedMoves, V::null());
  } return V();
}

V BattleCreature_resetOnSwitchOut(const V& self, const Args& a) {
  if (self.get(k_ref).get(k_hyper).b()) { self.get(k_ref).put(k_hyper, V(false)); }
  const V hf_ = BattleCreature_get_hooks(self).get(k_heroForm);
  if ((((hf_.b() && !self.get(k_heroic).b()) && !BattleCreature_get_fainted(self).b()) && !self.get(k_transformed).b())) {
    const V h_ = BattleCreature_resolveForm(self, {hf_.get(k_form)});
    if ((h_.b() && !h_.eq(self.get(k_formId)))) {
      self.put(k_heroic, V(true));
      self.put(k_heroAnnounced, V(false));
    }
  }
  if (self.get(k_commandedBy).b()) {
    self.get(k_commandedBy).put(k_commanding, V::null());
    self.put(k_commandedBy, V::null());
  }
  if (self.get(k_commanding).b()) {
    self.get(k_commanding).put(k_commandedBy, V::null());
    self.put(k_commanding, V::null());
  }
  BattleCreature_restoreMimicked(self, {});
  self.put(k_illusionOf, V::null());
  self.put(k_typeGuard, V::null());
  self.put(k_gulpCatch, V::null());
  if (!self.get(k_terastallized).b()) { self.put(k_altMode, V(false)); }
  self.get(k_entryDone).clear();
  if (self.get(k_weatherTyped).b()) {
    self.put(k_weatherTyped, V(false));
    BattleCreature_setTypes(self, {V::null()});
  }
  BattleCreature_leaveWeatherForm(self, {});
  self.put(k_mode, self.set(k_stance, V::null()));
  self.put(k_cycleAt, V(-1.0));
  self.put(k_lentTypes, V::arr({}));
  self.put(k_typeRestore, V::null());
  self.put(k_stored, V::null());
  if (self.get(k_transformed).b()) {
    self.put(k_transformed, V(false));
    self.put(k_formId, self.get(k_preTransformForm));
    self.put(k_rawStatsChanged, V(true));
  }
  self.put(k_moveStreak, V::null());
  self.put(k_reflected, V::arr({}));
  self.put(k_failedTurn, V(-1.0));
  self.get(k_movesUsed).clear();
  self.put(k_stockpile, V(0.0));
  self.put(k_stockpileGains, V::rec());
  self.put(k_boosts, f_zeroBoosts({}));
  self.get(k_volatiles).clear();
  self.get(k_volatileSource).clear();
  self.get(k_critTyped).clear();
  self.put(k_substituteHp, V(0.0));
  self.put(k_protectStreak, self.set(k_swapStreak, self.set(k_weightLost, V(0.0))));
  self.put(k_disabledMove, V::null());
  self.put(k_encoreMove, V::null());
  self.put(k_moveActions, V(0.0));
  self.put(k_locked, V::null());
  self.put(k_rampageOver, V(false));
  self.put(k_consecutiveUses, V(0.0));
  self.put(k_proteanUsed, V(false));
  self.put(k_activeTurns, V(0.0));
  self.put(k_abilityFrom, V(0.0));
  self.put(k_cudChew, V::null());
  self.put(k_truantLoaf, V(false));
  self.put(k_boosterActive, V(false));
  self.put(k_lastHits, V::rec());
  self.put(k_waiting, V::rec());
  self.put(k_bestStat, V::null());
  BattleCreature_setTypes(self, {V::null()});
  self.put(k_contactStacks, V(0.0));
  self.put(k_toxicCounter, V(0.0));
  self.put(k_lastMoveId, self.set(k_lastUsedId, V::null()));
  self.put(k_lastWasZ, V(false));
  self.put(k_lastAim, V());
  self.put(k_lockedMove, self.set(k_abilityLock, V::null()));
  self.put(k_moveLock, V::null());
  self.put(k_isActive, V(false));
  if (BattleCreature_get_fainted(self).b()) {
    self.put(k_megaEvolved, self.set(k_heroic, self.set(k_heroAnnounced, self.set(k_decoyUsed, self.set(k_entryFormAnnounced, V(false))))));
    self.put(k_homeForm, self.get(k_ref).get(k_speciesId));
    self.put(k_baseAbility, self.get(k_ref).get(k_ability));
  }
  if (!self.get(k_formId).eq(self.get(k_homeForm))) {
    self.put(k_formId, self.get(k_homeForm));
    const double ratio_ = (BattleCreature_get_hp(self).n() / BattleCreature_get_maxHp(self).n());
    self.put(k_stats, BattleCreature_statsAs(self, {self.get(k_formId)}));
    self.get(k_ref).put(k_hp, V(js::round((self.get(k_stats).get(k_hp).n() * ratio_))));
    self.put(k_thresholdFired, V(false));
  } else if (self.get(k_rawStatsChanged).b()) {
    const V hp_ = self.get(k_stats).get(k_hp);
    self.put(k_stats, V::rec().spread(BattleCreature_statsAs(self, {self.get(k_formId)})).p(k_hp, hp_));
  }
  self.put(k_rawStatsChanged, V(false));
  self.put(k_statTrick, V::null());
  self.put(k_ability, self.get(k_baseAbility)); return V();
}

V BattleCreature_get_hp(const V& self) {
  return self.get(k_ref).get(k_hp); return V();
}

void BattleCreature_set_hp(const V& self, const V& v) {
  const V& v_ = v;
  self.get(k_ref).put(k_hp, V(js::maxOf({0.0, js::minOf({self.get(k_stats).get(k_hp).n(), std::floor(v_.n())})})));
}

V BattleCreature_get_maxHp(const V& self) {
  return self.get(k_stats).get(k_hp); return V();
}

V BattleCreature_get_status(const V& self) {
  return self.get(k_ref).get(k_status); return V();
}

void BattleCreature_set_status(const V& self, const V& v) {
  const V& s_ = v;
  self.get(k_ref).put(k_status, s_);
}

V BattleCreature_get_fainted(const V& self) {
  return V((self.get(k_ref).get(k_hp).n() <= 0.0)); return V();
}

V BattleCreature_get_able(const V& self) {
  return V(((self.get(k_ref).get(k_hp).n() > 0.0) && !self.get(k_taken).b())); return V();
}

V BattleCreature_get_sleepTurns(const V& self) {
  return self.get(k_ref).get(k_sleepTurns).nn(V(0.0)); return V();
}

void BattleCreature_set_sleepTurns(const V& self, const V& v) {
  const V& v_ = v;
  self.get(k_ref).put(k_sleepTurns, v_);
}

V BattleCreature_get_ownTypes(const V& self) {
  return self.get(k_typeOverride).nnV([&] { return BattleCreature_get_nativeTypes(self); }); return V();
}

V BattleCreature_get_nativeTypes(const V& self) {
  const V dark_ = (self.get(k_ref).get(k_shadow).b() ? self.get(k_data).get(k_typechart).get(k_shadow) : V());
  return (dark_.b() ? V::arr({dark_.get(k_type)}) : GameData_getSpecies(self.get(k_data), {self.get(k_formId)}).get(k_types)); return V();
}

V BattleCreature_get_baseTypes(const V& self) {
  return BattleCreature_withAdded(self, {BattleCreature_get_ownTypes(self)}); return V();
}

V BattleCreature_get_types(const V& self) {
  return ((self.get(k_terastallized).b() && !self.get(k_terastallized).is(s_Stellar)) ? V::arr({self.get(k_terastallized)}) : BattleCreature_withAdded(self, {BattleCreature_get_bareTypes(self)})); return V();
}

V BattleCreature_get_typesSettled(const V& self) {
  return V((!!self.get(k_terastallized).b() || (!!BattleCreature_get_hooks(self).get(k_typeFromItem).b() && !BattleCreature_get_secondHooks(self).get(k_protean).b()))); return V();
}

V BattleCreature_get_bareTypes(const V& self) {
  if (self.get(k_terastallized).b()) { return (!self.get(k_terastallized).is(s_Stellar) ? V::arr({self.get(k_terastallized)}) : BattleCreature_get_ownTypes(self)); }
  V t_ = BattleCreature_get_ownTypes(self);
  for (js::Iter it1(self.get(k_volatiles)); it1.next();) { const V v_ = it1.at(0);
    const V d_ = self.get(k_data).get(k_volatiles).mGet(v_);
    if (d_.oget(k_losesTypes).b()) {
      t_ = t_.filter([&](const V& x_, const V&) -> bool { return !d_.get(k_losesTypes).includes(x_); });
      if (!js::truthy(t_.len())) { t_ = (d_.get(k_typeIfNoneLeft).b() ? V::arr({d_.get(k_typeIfNoneLeft)}) : V::arr({})); }
    }
  }
  return t_; return V();
}

V BattleCreature_get_teraType(const V& self) {
  return GameData_getSpecies(self.get(k_data), {(self.get(k_transformed).b() ? self.get(k_preTransformForm) : self.get(k_formId))}).get(k_tera).oget(k_type).nnV([&] { return self.get(k_ref).get(k_teraType); }).nnV([&] { return GameData_getSpecies(self.get(k_data), {self.get(k_ref).get(k_speciesId)}).get(k_types).at(0.0); }); return V();
}

V BattleCreature_get_name(const V& self) {
  return (self.get(k_side).eqN(1.0) ? s_Foe_2 : (self.get(k_team).b() ? s_Ally_2 : s_)).add(f_displayName({self.get(k_data), self.get(k_illusionOf).nnV([&] { return self.get(k_ref); })})); return V();
}

V BattleCreature_get_mine(const V& self) {
  return V((self.get(k_side).eqN(0.0) && !self.get(k_team).b())); return V();
}

V BattleCreature_get_ownHooks(const V& self) {
  if (!self.get(k_hooksOf).eq(self.get(k_ability))) {
    self.put(k_hooksOf, self.get(k_ability));
    self.put(k_hooksThen, self.get(k_data).get(k_abilities).mGet(self.get(k_ability)).oget(k_hooks).nn(c_NO_HOOKS()));
  }
  return self.get(k_hooksThen); return V();
}

V BattleCreature_get_abilityHooks(const V& self) {
  if (self.get(k_away).b()) { return c_NO_HOOKS(); }
  const V own_ = BattleCreature_get_ownHooks(self);
  if ((self.get(k_volatiles).get(k_size).b() && !own_.get(k_cantBeReplaced).b())) {
    for (js::Iter it1(self.get(k_volatiles), js::Iter::Keys); it1.next();) { const V v_ = it1.value();
      if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_suppressesAbility).b()) { return c_NO_HOOKS(); }
    }
  }
  if (js::optB(self.get(k_gassed), [&](const V& o2) { return o2({self}).b(); })) { return c_NO_HOOKS(); }
  if ((self.get(k_transformed).b() && own_.get(k_inertWhenTransformed).b())) { return c_NO_HOOKS(); }
  const V h_ = js::opt(self.get(k_hooksOverlay), [&](const V& o4) { return o4({self.get(k_ability), self}); }).nn(own_);
  return ((h_.get(k_onlyFor).b() && !BattleCreature_isOf(self, {h_.get(k_onlyFor)}).b()) ? c_NO_HOOKS() : h_); return V();
}

V BattleCreature_get_hooks(const V& self) {
  return (BattleCreature_get_crest(self).b() ? BattleCreature_withCrest(self, {}).get(k_all) : BattleCreature_get_abilityHooks(self)); return V();
}

V BattleCreature_get_firmHooks(const V& self) {
  return (BattleCreature_get_crest(self).b() ? BattleCreature_withCrest(self, {}).get(k_firm) : c_NO_HOOKS()); return V();
}

V BattleCreature_get_secondAbility(const V& self) {
  const V by_ = BattleCreature_get_crest(self).oget(k_abilityByItem);
  return (by_.b() ? by_.at(self.get(k_item).nn(s_none)).nnV([&] { return by_.get(k_none); }).nn(V::null()) : V::null()); return V();
}

V BattleCreature_get_secondHooks(const V& self) {
  const V id_ = BattleCreature_get_secondAbility(self);
  return id_.andV([&] { return self.get(k_data).get(k_abilities).mGet(id_).oget(k_hooks); }).orV([&] { return c_NO_HOOKS(); }); return V();
}

V BattleCreature_get_crest(const V& self) {
  return ((self.get(k_away).b() || (!self.get(k_item).b() && !js::truthy(self.get(k_bagCrests).len()))) ? V() : BattleCreature_crestFor(self, {self.get(k_formId)})); return V();
}

V BattleCreature_get_crestName(const V& self) {
  const V k_ = BattleCreature_get_crest(self); const V id_ = k_.andV([&] { return V::arr().a(self.get(k_item)).spread(self.get(k_bagCrests)).find([&](const V& i_, const V&) -> bool { return (i_.b() && js::optB(self.get(k_data).get(k_items).mGet(i_).oget(k_crest), [&](const V& o2) { return o2.includes(k_); })); }); });
  return id_.andV([&] { return self.get(k_data).get(k_items).mGet(id_).oget(k_name); }).orV([&] { return s_Crest; }); return V();
}

V BattleCreature_get_species(const V& self) {
  return GameData_getSpecies(self.get(k_data), {self.get(k_formId)}); return V();
}

V BattleCreature_get_baseExp(const V& self) {
  return BattleCreature_get_species(self).get(k_baseExp).nn(V(60.0)); return V();
}

V BattleCreature_get_rootId(const V& self) {
  return f_rootSpecies({self.get(k_data).get(k_species), self.get(k_ref).get(k_speciesId)}); return V();
}

V BattleCreature_get_noChoice(const V& self) {
  return V((!!self.get(k_locked).b() || self.get(k_volatiles).has(s_recharge))); return V();
}
}  // namespace gen
}  // namespace ashveil
