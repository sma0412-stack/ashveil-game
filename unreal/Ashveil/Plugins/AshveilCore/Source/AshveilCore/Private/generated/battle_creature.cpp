// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V BattleCreature_new(const Args& a) {
  static const js::Access a_hp{BattleCreature_get_hp, BattleCreature_set_hp};
  static const js::Access a_maxHp{BattleCreature_get_maxHp, nullptr};
  static const js::Access a_status{BattleCreature_get_status, BattleCreature_set_status};
  static const js::Access a_fainted{BattleCreature_get_fainted, nullptr};
  static const js::Access a_sleepTurns{BattleCreature_get_sleepTurns, BattleCreature_set_sleepTurns};
  static const js::Access a_ownTypes{BattleCreature_get_ownTypes, nullptr};
  static const js::Access a_baseTypes{BattleCreature_get_baseTypes, nullptr};
  static const js::Access a_types{BattleCreature_get_types, nullptr};
  static const js::Access a_typesSettled{BattleCreature_get_typesSettled, nullptr};
  static const js::Access a_bareTypes{BattleCreature_get_bareTypes, nullptr};
  static const js::Access a_teraType{BattleCreature_get_teraType, nullptr};
  static const js::Access a_name{BattleCreature_get_name, nullptr};
  static const js::Access a_hooks{BattleCreature_get_hooks, nullptr};
  static const js::Access a_species{BattleCreature_get_species, nullptr};
  static const js::Access a_baseExp{BattleCreature_get_baseExp, nullptr};
  static const js::Access a_rootId{BattleCreature_get_rootId, nullptr};
  static const js::Class cls{{k_hp, &a_hp}, {k_maxHp, &a_maxHp}, {k_status, &a_status}, {k_fainted, &a_fainted}, {k_sleepTurns, &a_sleepTurns}, {k_ownTypes, &a_ownTypes}, {k_baseTypes, &a_baseTypes}, {k_types, &a_types}, {k_typesSettled, &a_typesSettled}, {k_bareTypes, &a_bareTypes}, {k_teraType, &a_teraType}, {k_name, &a_name}, {k_hooks, &a_hooks}, {k_species, &a_species}, {k_baseExp, &a_baseExp}, {k_rootId, &a_rootId}};
  const V self = V::obj(cls);
  self.put(k_data, V());
  self.put(k_ref, V());
  self.put(k_side, V());
  self.put(k_partyIndex, V());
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
  self.put(k_lastUsedId, V::null());
  self.put(k_lockedMove, V::null());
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
  self.put(k_truantLoaf, V(false));
  self.put(k_fallen, V(0.0));
  self.put(k_lastHits, V::rec());
  self.put(k_healsWait, V(false));
  self.put(k_waiting, V::rec());
  self.put(k_bestStat, V::null());
  self.put(k_decoyBreaking, V(false));
  self.put(k_locked, V::null());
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
  self.put(k_hooksOverlay, V::null());
  self.put(k_gassed, V::null());
  self.put(k_startedActive, V(false));
  const V& data_ = a[0]; const V& ref_ = a[1]; const V& side_ = a[2]; const V& partyIndex_ = a[3];
  self.put(k_data, data_);
  self.put(k_ref, ref_);
  self.put(k_side, side_);
  self.put(k_partyIndex, partyIndex_);
  self.put(k_formId, ref_.get(k_speciesId));
  self.put(k_homeForm, ref_.get(k_speciesId));
  self.put(k_ability, ref_.get(k_ability));
  self.put(k_baseAbility, ref_.get(k_ability));
  self.put(k_item, ref_.get(k_item));
  self.put(k_stats, f_calcStats({data_, ref_, self.get(k_formId)}));
  return self;
}

V BattleCreature_withAdded(const V& self, const Args& a) {
  const V& t_ = a[0];
  return ((self.get(k_addedType).b() && !t_.includes(self.get(k_addedType))) ? V::arr().spread(t_).a(self.get(k_addedType)) : t_); return V();
}

V BattleCreature_setTypes(const V& self, const Args& a) {
  const V& t_ = a[0];
  self.put(k_typeOverride, (t_.b() ? V::arr().spread(t_) : V::null()));
  self.put(k_addedType, V::null()); return V();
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
  if (BattleCreature_get_hooks(self).get(k_locksMove).b()) { self.put(k_lockedMove, V::null()); }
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
  self.put(k_stats, f_calcStats({self.get(k_data), self.get(k_ref), formId_}));
  self.get(k_ref).put(k_hp, V(js::maxOf({1.0, (keepDamage_.b() ? (self.get(k_stats).get(k_hp).n() - lost_) : js::round((self.get(k_stats).get(k_hp).n() * ratio_)))})));
  if (adoptAbility_.b()) { self.put(k_ability, GameData_getSpecies(self.get(k_data), {formId_}).get(k_abilities).at(0.0).nnV([&] { return self.get(k_ability); })); } return V();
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
  self.put(k_typeRestore, V::null());
  self.put(k_stored, V::null());
  if (self.get(k_transformed).b()) {
    self.put(k_transformed, V(false));
    self.put(k_formId, self.get(k_preTransformForm));
    self.put(k_rawStatsChanged, V(true));
  }
  self.put(k_moveStreak, V::null());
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
  self.put(k_lastAim, V());
  self.put(k_lockedMove, V::null());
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
    self.put(k_stats, f_calcStats({self.get(k_data), self.get(k_ref), self.get(k_formId)}));
    self.get(k_ref).put(k_hp, V(js::round((self.get(k_stats).get(k_hp).n() * ratio_))));
    self.put(k_thresholdFired, V(false));
  } else if (self.get(k_rawStatsChanged).b()) {
    const V hp_ = self.get(k_stats).get(k_hp);
    self.put(k_stats, V::rec().spread(f_calcStats({self.get(k_data), self.get(k_ref), self.get(k_formId)})).p(k_hp, hp_));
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

V BattleCreature_get_sleepTurns(const V& self) {
  return self.get(k_ref).get(k_sleepTurns).nn(V(0.0)); return V();
}

void BattleCreature_set_sleepTurns(const V& self, const V& v) {
  const V& v_ = v;
  self.get(k_ref).put(k_sleepTurns, v_);
}

V BattleCreature_get_ownTypes(const V& self) {
  return self.get(k_typeOverride).nnV([&] { return GameData_getSpecies(self.get(k_data), {self.get(k_formId)}).get(k_types); }); return V();
}

V BattleCreature_get_baseTypes(const V& self) {
  return BattleCreature_withAdded(self, {BattleCreature_get_ownTypes(self)}); return V();
}

V BattleCreature_get_types(const V& self) {
  return ((self.get(k_terastallized).b() && !self.get(k_terastallized).is(s_Stellar)) ? V::arr({self.get(k_terastallized)}) : BattleCreature_withAdded(self, {BattleCreature_get_bareTypes(self)})); return V();
}

V BattleCreature_get_typesSettled(const V& self) {
  return V((!!self.get(k_terastallized).b() || !!BattleCreature_get_hooks(self).get(k_typeFromItem).b())); return V();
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
  return (self.get(k_side).eqN(1.0) ? s_Foe : s_).add(f_displayName({self.get(k_data), self.get(k_illusionOf).nnV([&] { return self.get(k_ref); })})); return V();
}

V BattleCreature_get_hooks(const V& self) {
  if (self.get(k_away).b()) { return V::rec(); }
  if (!self.get(k_data).get(k_abilities).mGet(self.get(k_ability)).oget(k_hooks).oget(k_cantBeReplaced).b()) {
    for (js::Iter it1(self.get(k_volatiles)); it1.next();) { const V v_ = it1.at(0);
      if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_suppressesAbility).b()) { return V::rec(); }
    }
  }
  if (js::optB(self.get(k_gassed), [&](const V& o2) { return o2({self}).b(); })) { return V::rec(); }
  if ((self.get(k_transformed).b() && self.get(k_data).get(k_abilities).mGet(self.get(k_ability)).oget(k_hooks).oget(k_inertWhenTransformed).b())) { return V::rec(); }
  const V h_ = js::opt(self.get(k_hooksOverlay), [&](const V& o4) { return o4({self.get(k_ability), self}); }).nnV([&] { return self.get(k_data).get(k_abilities).mGet(self.get(k_ability)).oget(k_hooks); }).nnV([&] { return V::rec(); });
  return ((h_.get(k_onlyFor).b() && !BattleCreature_isOf(self, {h_.get(k_onlyFor)}).b()) ? V::rec() : h_); return V();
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
}  // namespace gen
}  // namespace ashveil
