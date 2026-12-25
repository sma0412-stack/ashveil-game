// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_canEatBerry(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (!Battle_heldOf(self, {c_}).oget(k_berry).b()) { return V(true); }
  return V(!Battle_foeSide(self, {c_}).get(k_active).some([&](const V& f_, const V&) -> bool { return ((f_.b() && !f_.get(k_fainted).b()) && f_.get(k_hooks).get(k_blocksFoeBerries).b()); })); return V();
}

V Battle_pinchAt(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& below_ = a[1];
  return (((c_.get(k_hooks).get(k_earlyPinchBerries).b() && Battle_heldOf(self, {c_}).oget(k_berry).b()) && (f_frac({below_}).n() <= 0.25)) ? V(0.5) : f_frac({below_})); return V();
}

V Battle_berryMult(const V& self, const Args& a) {
  const V& c_ = a[0];
  return c_.get(k_hooks).get(k_berryEffectMultiplier).nn(V(1.0)); return V();
}

V Battle_consumeItem(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V id_ = c_.get(k_item);
  const bool berry_ = !!Battle_heldOf(self, {c_}).oget(k_berry).b();
  c_.put(k_item, V::null());
  if (id_.b()) {
    c_.put(k_lastConsumed, id_);
    c_.put(k_itemUsedTurn, Battle_thisTurn(self, {}));
  }
  if (((id_.b() && Battle_allyOf(self, {c_}).oget(k_hooks).oget(k_passesItemToAlly).b()) && !self.get(k_symbiosisQueue).includes(c_))) { self.get(k_symbiosisQueue).push({c_}); }
  if ((!id_.b() || !berry_)) { return V(); }
  c_.put(k_lastBerry, id_);
  c_.put(k_ateBerry, V(true));
  if (c_.get(k_hooks).get(k_reuseBerry).b()) { c_.put(k_cudChew, V::rec().p(k_item, id_).p(k_due, self.get(k_turn).add(V(1.0)))); }
  if (((c_.get(k_hooks).get(k_berryHealBonus).b() && !c_.get(k_fainted).b()) && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) {
    Battle_heal(self, {c_, V(std::floor((c_.get(k_maxHp).n() * c_.get(k_hooks).get(k_berryHealBonus).n())))});
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " restored HP."})});
  } return V();
}

V Battle_spoils(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V id_ = c_.get(k_item);
  if (((!id_.b() || !c_.get(k_hooks).get(k_berriesHitFoe).b()) || !Battle_heldOf(self, {c_}).oget(k_berry).b())) { return V(false); }
  Battle_msg(self, {js::cat({c_.get(k_name), " ate its ", GameData_getItem(self.get(k_data), {id_}).get(k_name), "!"})});
  Battle_consumeItem(self, {c_});
  Battle_applyBerry(self, {c_, id_});
  return V(true); return V();
}

V Battle_spoiledBerry(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& id_ = a[1];
  const V h_ = Battle_fieldHeld(self, {id_}); const V foes_ = Battle_foeSide(self, {c_}).get(k_active); const V f_ = foes_.at(Battle_ownSide(self, {c_}).get(k_active).indexOf(c_)).nnV([&] { return foes_.find([&](const V& x_, const V&) -> bool { return (x_.b() && !x_.get(k_fainted).b()); }); });
  if (((!h_.b() || !f_.b()) || f_.get(k_fainted).b())) { return V(); }
  const V m_ = Battle_berryMult(self, {c_}); const V ph_ = h_.get(k_pinchHeal); const auto down_ = [&](const Args& a) -> V { const V& st_ = a[0]; return js::fromEntries(js::objEntries(st_).mapV([&](const V& p3, const V&) -> V { const V k_ = p3.at(0.0); const V v_ = p3.at(1.0); return V::arr({k_, V((-v_.n() * m_.n()))}); })); };
  Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] The berry had the opposite effect on ", f_.get(k_name), "!"})});
  const V cure_ = h_.get(k_curesStatus); const V passes_ = c_.get(k_status);
  if ((((passes_.b() && (cure_.eqB(true) || (cure_.isArr() && cure_.includes(passes_)))) && !f_.get(k_status).b()) && !Battle_statusImmune(self, {f_, passes_, c_}).b())) { Battle_inflictStatus(self, {f_, passes_, c_}); }
  for (js::Iter it5(h_.get(k_curesVolatiles).nnV([&] { return V::arr({}); })); it5.next();) { const V v_ = it5.value();
    if ((c_.get(k_volatiles).has(v_) && !f_.get(k_volatiles).has(v_))) { Battle_addVolatile(self, {c_, f_, v_}); }
  }
  if (h_.get(k_pinchStats).oget(k_stats).b()) { Battle_boost(self, {f_, down_({h_.get(k_pinchStats).get(k_stats)}), c_}); }
  if (h_.get(k_pinchStats).oget(k_randomStat).b()) {
    const V open_ = V::arr({s_atk, s_def, s_spa, s_spd, s_spe}).filter([&](const V& k_, const V&) -> bool { return (f_.get(k_boosts).at(k_).n() > -6.0); });
    if (js::truthy(open_.len())) { Battle_boost(self, {f_, V::rec().pv(open_.at(f_randInt({self.get(k_rng), V(0.0), V((open_.len() - 1.0))})), V((-h_.get(k_pinchStats).get(k_randomStat).n() * m_.n()))), c_}); }
  }
  if (h_.get(k_onHitStats).b()) { Battle_boost(self, {f_, down_({h_.get(k_onHitStats).get(k_stats)}), c_}); }
  const double lost_ = (!ph_.oget(k_amount).isUndef() ? (ph_.get(k_amount).n() * m_.n()) : (js::NN{f_.get(k_maxHp).n(), f_frac({ph_.oget(k_healPercent).nn(V(0.0))}).add(h_.get(k_superEffectiveHeal).nn(V(0.0))).n()}.mul() * m_.n()));
  if ((lost_ > 0.0)) { Battle_applyDamage(self, {f_, V(js::maxOf({1.0, std::floor(lost_)})), V::rec().p(k_indirect, V(true))}); } return V();
}

V Battle_eatBerryAgain(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& id_ = a[1];
  if ((!Battle_fieldHeld(self, {id_}).b() || c_.get(k_fainted).b())) { return V(); }
  Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " ate its ", self.get(k_data).get(k_items).mGet(id_).get(k_name), " again!"})});
  Battle_applyBerry(self, {c_, id_}); return V();
}

V Battle_applyBerry(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& id_ = a[1];
  const V h_ = Battle_fieldHeld(self, {id_});
  if ((!h_.b() || c_.get(k_fainted).b())) { return V(); }
  if (c_.get(k_hooks).get(k_berriesHitFoe).b()) {
    Battle_spoiledBerry(self, {c_, id_});
    return V();
  }
  const V m_ = Battle_berryMult(self, {c_});
  const auto scaled_ = [&](const Args& a) -> V { const V& st_ = a[0]; return js::fromEntries(js::objEntries(st_).mapV([&](const V& p3, const V&) -> V { const V k_ = p3.at(0.0); const V v_ = p3.at(1.0); return V::arr({k_, V((v_.n() * m_.n()))}); })); };
  if (h_.get(k_pinchHeal).b()) {
    Battle_healMI(self, {c_, (!h_.get(k_pinchHeal).get(k_amount).isUndef() ? V((h_.get(k_pinchHeal).get(k_amount).n() * m_.n())) : V((js::NN{c_.get(k_maxHp).n(), f_frac({h_.get(k_pinchHeal).get(k_healPercent).nn(V(0.0))}).n()}.mul() * m_.n())))});
    if (((h_.get(k_pinchHeal).get(k_confuseIfLowers).b() && self.get(k_data).get(k_natures).mGet(c_.get(k_ref).get(k_nature)).oget(k_minus).eq(h_.get(k_pinchHeal).get(k_confuseIfLowers))) && !c_.get(k_volatiles).has(s_confusion))) { Battle_addVolatile(self, {c_, c_, s_confusion}); }
  }
  if (h_.get(k_superEffectiveHeal).b()) { Battle_healMI(self, {c_, V(((c_.get(k_maxHp).n() * h_.get(k_superEffectiveHeal).n()) * m_.n()))}); }
  if (h_.get(k_pinchStats).oget(k_stats).b()) { Battle_boost(self, {c_, scaled_({h_.get(k_pinchStats).get(k_stats)})}); }
  if (h_.get(k_pinchStats).oget(k_randomStat).b()) {
    const V open_ = V::arr({s_atk, s_def, s_spa, s_spd, s_spe}).filter([&](const V& k_, const V&) -> bool { return (c_.get(k_boosts).at(k_).n() < 6.0); });
    if (js::truthy(open_.len())) { Battle_boost(self, {c_, V::rec().pv(open_.at(std::floor(js::NN{self.get(k_rng).get(k_next)({}).n(), open_.len()}.mul())), V((h_.get(k_pinchStats).get(k_randomStat).n() * m_.n())))}); }
  }
  if (h_.get(k_onHitStats).b()) { Battle_boost(self, {c_, scaled_({h_.get(k_onHitStats).get(k_stats)})}); }
  if ((h_.get(k_pinchVolatile).b() && !c_.get(k_volatiles).has(h_.get(k_pinchVolatile).get(k_volatile)))) { Battle_addVolatile(self, {c_, c_, h_.get(k_pinchVolatile).get(k_volatile)}); }
  if (h_.get(k_ppRestore).b()) {
    const V slot_ = c_.get(k_ref).get(k_moves).find([&](const V& x_, const V&) -> bool { return x_.get(k_pp).eqN(0.0); }).nnV([&] { return c_.get(k_ref).get(k_moves).find([&](const V& x_, const V&) -> bool { return (x_.get(k_pp).n() < x_.get(k_maxPp).n()); }); });
    if (slot_.b()) {
      slot_.put(k_pp, V(js::minOf({slot_.get(k_maxPp).n(), slot_.get(k_pp).add(h_.get(k_ppRestore)).n()})));
      Battle_msg(self, {js::cat({c_.get(k_name), " restored ", GameData_getMove(self.get(k_data), {slot_.get(k_id)}).get(k_name), "'s PP!"})});
    }
  }
  const V cure_ = h_.get(k_curesStatus);
  if ((c_.get(k_status).b() && (cure_.eqB(true) || (cure_.isArr() && cure_.includes(c_.get(k_status)))))) {
    c_.put(k_status, V::null());
    Battle_msg(self, {js::cat({c_.get(k_name), " was cured of its status!"})});
  }
  for (js::Iter it5(h_.get(k_curesVolatiles).nnV([&] { return V::arr({}); })); it5.next();) { const V v_ = it5.value();
    if (c_.get(k_volatiles).has(v_)) { Battle_endVolatile(self, {c_, v_}); }
  } return V();
}

V Battle_heldOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (c_.get(k_away).b()) { return V(); }
  if (((c_.get(k_item).b() && c_.get(k_volatiles).get(k_size).b()) && Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_suppressesItem).b()); })}).b())) { return V(); }
  if (((c_.get(k_item).b() && self.get(k_pseudo).get(k_size).b()) && V::arr().spread(self.get(k_pseudo).keys()).some([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_pseudo).mGet(id_).oget(k_suppressesItems).b(); }))) { return V(); }
  const V h_ = (c_.get(k_item).b() ? Battle_fieldHeld(self, {c_.get(k_item)}) : V());
  if (((h_.b() && !h_.get(k_ignoresKlutz).b()) && c_.get(k_hooks).get(k_klutz).b())) { return V(); }
  if (h_.oget(k_species).b()) {
    const V sp_ = (c_.get(k_transformed).b() ? GameData_getSpecies(self.get(k_data), {c_.get(k_preTransformForm)}) : c_.get(k_species));
    if ((c_.get(k_transformed).b() && h_.get(k_notWhenTransformed).b())) { return V(); }
    if (!h_.get(k_species).some([&](const V& id_, const V&) -> bool { return ((id_.eq(sp_.get(k_id)) || id_.eq(sp_.get(k_baseSpecies))) || (!sp_.get(k_baseDexId).none() && id_.eq(js::toStr(sp_.get(k_baseDexId))))); })) { return V(); }
  }
  return h_; return V();
}

V Battle_checkPinchHeal(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V held_ = Battle_heldOf(self, {c_});
  const V h_ = held_.oget(k_pinchHeal); const V ps_ = held_.oget(k_pinchStats); const V pv_ = held_.oget(k_pinchVolatile);
  if ((c_.get(k_fainted).b() || !Battle_canEatBerry(self, {c_}).b())) { return V(); }
  if ((h_.b() && (c_.get(k_healsWait).b() || Battle_healBlocked(self, {c_}).b()))) { return V(); }
  if ((h_.b() && js::NN{c_.get(k_hp).n(), js::NN{c_.get(k_maxHp).n(), Battle_pinchAt(self, {c_, h_.get(k_belowPercent)}).n()}.mul()}.le())) {
    if (Battle_spoils(self, {c_}).b()) { return V(); }
    const V name_ = self.get(k_data).get(k_items).mGet(c_.get(k_item)).get(k_name); const V m_ = (held_.oget(k_berry).b() ? Battle_berryMult(self, {c_}) : V(1.0));
    Battle_consumeItem(self, {c_});
    Battle_healMI(self, {c_, (!h_.get(k_amount).isUndef() ? V((h_.get(k_amount).n() * m_.n())) : V((js::NN{c_.get(k_maxHp).n(), f_frac({h_.get(k_healPercent).nn(V(0.0))}).n()}.mul() * m_.n())))});
    Battle_msg(self, {js::cat({c_.get(k_name), " restored HP using its ", name_, "!"})});
    if (((h_.get(k_confuseIfLowers).b() && self.get(k_data).get(k_natures).mGet(c_.get(k_ref).get(k_nature)).oget(k_minus).eq(h_.get(k_confuseIfLowers))) && !c_.get(k_volatiles).has(s_confusion))) { Battle_addVolatile(self, {c_, c_, s_confusion}); }
  } else if ((ps_.b() && js::NN{c_.get(k_hp).n(), js::NN{c_.get(k_maxHp).n(), Battle_pinchAt(self, {c_, ps_.get(k_belowPercent)}).n()}.mul()}.le())) {
    if (Battle_spoils(self, {c_}).b()) { return V(); }
    const V name_ = self.get(k_data).get(k_items).mGet(c_.get(k_item)).get(k_name); const V m_ = Battle_berryMult(self, {c_});
    Battle_consumeItem(self, {c_});
    Battle_msg(self, {js::cat({c_.get(k_name), " used its ", name_, "!"})});
    if (ps_.get(k_stats).b()) { Battle_boost(self, {c_, js::fromEntries(js::objEntries(ps_.get(k_stats)).mapV([&](const V& p1, const V&) -> V { const V k_ = p1.at(0.0); const V v_ = p1.at(1.0); return V::arr({k_, V((v_.n() * m_.n()))}); }))}); }
    if (ps_.get(k_randomStat).b()) {
      const V open_ = V::arr({s_atk, s_def, s_spa, s_spd, s_spe}).filter([&](const V& k_, const V&) -> bool { return (c_.get(k_boosts).at(k_).n() < 6.0); });
      if (js::truthy(open_.len())) { Battle_boost(self, {c_, V::rec().pv(open_.at(std::floor(js::NN{self.get(k_rng).get(k_next)({}).n(), open_.len()}.mul())), V((ps_.get(k_randomStat).n() * m_.n())))}); }
    }
  } else if (((pv_.b() && js::NN{c_.get(k_hp).n(), js::NN{c_.get(k_maxHp).n(), Battle_pinchAt(self, {c_, pv_.get(k_belowPercent)}).n()}.mul()}.le()) && !c_.get(k_volatiles).has(pv_.get(k_volatile)))) {
    const V name_ = self.get(k_data).get(k_items).mGet(c_.get(k_item)).get(k_name);
    Battle_consumeItem(self, {c_});
    Battle_msg(self, {js::cat({c_.get(k_name), " used its ", name_, "!"})});
    Battle_addVolatile(self, {c_, c_, pv_.get(k_volatile)});
  } return V();
}

V Battle_cureVolatiles(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V cures_ = js::opt(Battle_heldOf(self, {c_}).oget(k_curesVolatiles), [&](const V& o2) { return o2.filter([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }); });
  if (((!cures_.oget(k_length).b() || !Battle_canEatBerry(self, {c_}).b()) || Battle_spoils(self, {c_}).b())) { return V(); }
  Battle_msg(self, {js::cat({c_.get(k_name), " used its ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})});
  Battle_consumeItem(self, {c_});
  for (js::Iter it3(cures_); it3.next();) { const V v_ = it3.value();
    Battle_endVolatile(self, {c_, v_});
  } return V();
}

V Battle_activationItems(const V& self, const Args& a) {
  const V fields_ = V::arr({self.get(k_terrain).oget(k_id), self.get(k_overlay).oget(k_id)});
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    const V bh_ = c_.get(k_hooks).get(k_boostHighestStat);
    if ((((bh_.b() && !c_.get(k_boosterActive).b()) && Battle_heldOf(self, {c_}).oget(k_boostsHighestStat).b()) && !Battle_condOk(self, {c_, bh_}).b())) {
      Battle_msg(self, {js::cat({c_.get(k_name), " used its ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " to activate its ", Battle_abilityName(self, {c_}), "!"})});
      Battle_consumeItem(self, {c_});
      c_.put(k_boosterActive, V(true));
      Battle_syncBestStat(self, {c_});
    }
    const V fs_ = Battle_heldOf(self, {c_}).oget(k_fieldSeeds);
    const V seedField_ = fs_.andV([&] { return V::arr({self.get(k_terrain).oget(k_id), self.get(k_overlay).oget(k_id)}).find([&](const V& f_, const V&) -> bool { return (f_.b() && fs_.at(f_).b()); }); });
    if (seedField_.b()) {
      Battle_useFieldSeed(self, {c_, fs_.at(seedField_)});
      continue;
    }
    const V w_ = Battle_heldOf(self, {c_}).oget(k_whenActive);
    if ((!w_.b() || !(js::optB(w_.get(k_fields), [&](const V& o2) { return o2.some([&](const V& f_, const V&) -> bool { return fields_.includes(f_); }); }) || js::optB(w_.get(k_pseudo), [&](const V& o3) { return o3.some([&](const V& p_, const V&) -> bool { return self.get(k_pseudo).has(p_); }); })))) { continue; }
    Battle_msg(self, {js::cat({c_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " activated!"})});
    Battle_consumeItem(self, {c_});
    Battle_boost(self, {c_, w_.get(k_stats)});
  } return V();
}

V Battle_useFieldSeed(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& s_ = a[1];
  const V name_ = GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name);
  Battle_msg(self, {js::cat({c_.get(k_name), "'s ", name_, " activated!"})});
  Battle_consumeItem(self, {c_});
  if (s_.get(k_rule).b()) { Battle_applyFieldRule(self, {s_.get(k_rule), name_, V::arr({c_})}); }
  if ((s_.get(k_types).b() && !c_.get(k_fainted).b())) {
    BattleCreature_setTypes(c_, {s_.get(k_types)});
    Battle_msg(self, {js::cat({c_.get(k_name), " became ", s_.get(k_types).join(s__2), " type!"})});
  }
  if ((s_.get(k_ability).b() && !c_.get(k_fainted).b())) {
    Battle_changeAbility(self, {c_, s_.get(k_ability)});
    Battle_msg(self, {js::cat({c_.get(k_name), "'s ability became ", Battle_abilityName(self, {c_}), "!"})});
  }
  for (js::Iter it1(s_.get(k_moves).nnV([&] { return V::arr({}); })); it1.next();) { const V id_ = it1.value();
    if ((!c_.get(k_fainted).b() && self.get(k_data).get(k_moves).has(id_))) { Battle_applyEffects(self, {c_, GameData_getMove(self.get(k_data), {id_}), V::arr({c_}), V::set(), V(0.0)}); }
  }
  if ((s_.get(k_effects).oget(k_length).b() && !c_.get(k_fainted).b())) { Battle_applyEffects(self, {c_, V::rec().spread(Battle_get_fallbackMove(self)).p(k_id, s_field_seed).p(k_category, s_status).p(k_onHitEffects, s_.get(k_effects)), V::arr({c_}), V::set(), V(0.0)}); }
  for (js::Iter it2(s_.get(k_hazardsBothSides).nnV([&] { return V::arr({}); })); it2.next();) { const V h_ = it2.value();
    const V def_ = self.get(k_data).get(k_hazards).mGet(h_);
    if (!def_.b()) { continue; }
    for (js::Iter it3(self.get(k_sides)); it3.next();) { const V side_ = it3.value();
      if (!side_.get(k_hazards).has(h_)) { side_.get(k_hazards).mSet(h_, V(1.0)); }
    }
    Battle_msg(self, {js::cat({def_.get(k_name), " was laid on both sides!"})});
  }
  if ((s_.get(k_recharge).b() && !c_.get(k_fainted).b())) { c_.get(k_volatiles).mSet(s_recharge, V(2.0)); }
  const V at_ = Battle_fieldParts(self, {}).at(0.0);
  if (((s_.get(k_change).b() && at_.b()) && (!s_.get(k_change).get(k_to).isUndef() || !Battle_stageTarget(self, {s_.get(k_change)}).isNull()))) { Battle_runTransition(self, {s_.get(k_change), at_, c_}); } return V();
}

V Battle_missItem(const V& self, const Args& a) {
  const V& user_ = a[0];
  Battle_queueStageEvent(self, {s_miss});
  const V st_ = Battle_heldOf(self, {user_}).oget(k_onMissStats);
  if ((!st_.b() || user_.get(k_fainted).b())) { return V(); }
  Battle_msg(self, {js::cat({user_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), " activated!"})});
  Battle_consumeItem(self, {user_});
  Battle_boost(self, {user_, st_}); return V();
}

V Battle_afterMoveItem(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V am_ = Battle_heldOf(self, {user_}).oget(k_afterMoveStats);
  if (((am_.b() && !user_.get(k_fainted).b()) && move_.get(k_flags).includes(am_.get(k_flag)))) {
    Battle_msg(self, {js::cat({user_.get(k_name), "'s ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), " activated!"})});
    Battle_consumeItem(self, {user_});
    Battle_boost(self, {user_, am_.get(k_stats)});
  }
  const V ha_ = user_.get(k_hooks).get(k_afterMoveStats);
  if (((ha_.b() && !user_.get(k_fainted).b()) && move_.get(k_flags).includes(ha_.get(k_flag)))) { Battle_boost(self, {user_, ha_.get(k_stats)}); } return V();
}

V Battle_runSymbiosis(const V& self, const Args& a) {
  while (js::truthy(self.get(k_symbiosisQueue).len())) {
    const V c_ = self.get(k_symbiosisQueue).shift();
    const V g_ = Battle_allyOf(self, {c_});
    if (((((((!g_.b() || g_.get(k_fainted).b()) || c_.get(k_fainted).b()) || c_.get(k_item).b()) || !g_.get(k_item).b()) || !g_.get(k_hooks).get(k_passesItemToAlly).b()) || !Battle_itemRemovable(self, {g_, c_}).b())) { continue; }
    c_.put(k_item, g_.get(k_item));
    g_.put(k_item, V::null());
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {g_}), "] ", g_.get(k_name), " shared its ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), " with ", c_.get(k_name), "!"})});
  } return V();
}

V Battle_afterBattleFinds(const V& self, const Args& a) {
  const V out_ = V::arr({});
  for (js::Iter it1(self.get(k_sides).at(0.0).get(k_party)); it1.next();) { const V c_ = it1.value();
    const V ab_ = c_.get(k_hooks).get(k_afterBattleItem);
    if (((!ab_.b() || c_.get(k_ref).get(k_item).b()) || !js::truthy(ab_.get(k_items).len()))) { continue; }
    const V p_ = ab_.get(k_chance).nnV([&] { return V((js::nnN(ab_.get(k_chancePerTenLevels), 0.0) * std::ceil((c_.get(k_ref).get(k_level).n() / 10.0)))); });
    if (!f_chance({self.get(k_rng), V(js::minOf({1.0, p_.n()}))}).b()) { continue; }
    const V item_ = ((ab_.get(k_items).len() == 1.0) ? ab_.get(k_items).at(0.0) : ab_.get(k_items).at(f_randInt({self.get(k_rng), V(0.0), V((ab_.get(k_items).len() - 1.0))})));
    if (self.get(k_data).get(k_items).has(item_)) { out_.push({V::rec().p(k_creature, c_.get(k_ref)).p(k_item, item_)}); }
  }
  return out_; return V();
}

V Battle_stealItem(const V& self, const Args& a) {
  const V& taker_ = a[0]; const V& from_ = a[1];
  if (((taker_.get(k_item).b() || taker_.get(k_fainted).b()) || !Battle_itemTakeable(self, {taker_, from_, V(true)}).b())) { return V(); }
  taker_.put(k_item, from_.get(k_item));
  from_.put(k_item, V::null());
  Battle_msg(self, {js::cat({taker_.get(k_name), " stole ", from_.get(k_name), "'s ", self.get(k_data).get(k_items).mGet(taker_.get(k_item)).oget(k_name).nnV([&] { return taker_.get(k_item); }), "!"})}); return V();
}

V Battle_usableItem(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (((!c_.get(k_item).b() || c_.get(k_hooks).get(k_klutz).b()) || Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_suppressesItem).b()); })}).b())) { return V(); }
  if ((self.get(k_pseudo).get(k_size).b() && V::arr().spread(self.get(k_pseudo).keys()).some([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_pseudo).mGet(id_).oget(k_suppressesItems).b(); }))) { return V(); }
  return self.get(k_data).get(k_items).mGet(c_.get(k_item)); return V();
}

V Battle_itemRemovable(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& to_ = a[1];
  const V it_ = (c_.get(k_item).b() ? self.get(k_data).get(k_items).mGet(c_.get(k_item)) : V());
  if (((!it_.b() || it_.get(k_zCrystal).b()) || js::optB(it_.get(k_crest), [&](const V& o1) { return o1.some([&](const V& k_, const V&) -> bool { return (k_.get(k_species).includes(c_.get(k_formId)) || (!!to_.b() && k_.get(k_species).includes(to_.get(k_formId)))); }); }))) { return V(false); }
  const V of_ = (it_.get(k_megaStone).b() ? V::arr({f_rootSpecies({self.get(k_data).get(k_species), js::toStr(it_.get(k_megaStone).get(k_baseForm))})}) : it_.get(k_held).oget(k_stuckTo));
  return V((!of_.b() || (!of_.includes(c_.get(k_rootId)) && !(to_.b() && of_.includes(to_.get(k_rootId)))))); return V();
}

V Battle_useItem(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& itemId_ = a[1]; const V& partyIndex_ = a[2];
  const V item_ = GameData_getItem(self.get(k_data), {itemId_});
  const V c_ = side_.get(k_party).at(partyIndex_);
  if ((!c_.b() || !item_.get(k_heal).b())) { return V(); }
  if (item_.get(k_heal).get(k_revive).b()) {
    if ((!c_.get(k_fainted).b() || side_.get(k_active).includes(c_))) {
      Battle_msg(self, {s_It_won_t_have_any_effect});
      return V();
    }
    c_.put(k_hp, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * js::nnN(item_.get(k_heal).get(k_percent), 0.5)))})));
    c_.put(k_status, V::null());
    Battle_msg(self, {js::cat({c_.get(k_name), " was revived!"})});
    return V();
  }
  if (c_.get(k_fainted).b()) {
    Battle_msg(self, {s_It_won_t_have_any_effect});
    return V();
  }
  if (item_.get(k_heal).get(k_hp).b()) { Battle_heal(self, {c_, item_.get(k_heal).get(k_hp)}); }
  if (item_.get(k_heal).get(k_percent).b()) { Battle_heal(self, {c_, V((c_.get(k_maxHp).n() * item_.get(k_heal).get(k_percent).n()))}); }
  if (item_.get(k_heal).get(k_cureStatus).b()) { c_.put(k_status, V::null()); }
  Battle_msg(self, {js::cat({"Used ", item_.get(k_name), " on ", c_.get(k_name), "."})}); return V();
}

V Battle_captureChance(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& ballRate_ = a[1];
  const V cr_ = target_.get(k_species).get(k_catchRate).nn(V(45.0));
  const double statusBonus_ = ((target_.get(k_status).is(s_slp) || target_.get(k_status).is(s_frz)) ? 2.5 : (target_.get(k_status).b() ? 1.5 : 1.0));
  const double a_ = ((((((3.0 * target_.get(k_maxHp).n()) - (2.0 * target_.get(k_hp).n())) * cr_.n()) * ballRate_.n()) * statusBonus_) / (3.0 * target_.get(k_maxHp).n()));
  return V(js::minOf({1.0, (a_ / 255.0)})); return V();
}

V Battle_tryCapture(const V& self, const Args& a) {
  const V& _user_ = a[0]; const V& itemId_ = a[1];
  if (!self.get(k_opts).get(k_wild).b()) {
    Battle_msg(self, {s_You_can_t_capture_another_traine});
    return V();
  }
  const V target_ = self.get(k_sides).at(1.0).get(k_active).find([&](const V& c_, const V&) -> bool { return (c_.b() && !c_.get(k_fainted).b()); });
  const V rate_ = GameData_getItem(self.get(k_data), {itemId_}).get(k_capture).oget(k_rate).nn(V(1.0));
  if (!target_.b()) { return V(); }
  if ((target_.get(k_boss).b() && !target_.get(k_boss).get(k_capturable).b())) {
    Battle_msg(self, {s_It_can_t_be_caught});
    return V();
  }
  if ((target_.get(k_shields).n() > 0.0)) {
    Battle_msg(self, {js::cat({target_.get(k_name), " is shielded and can't be caught yet!"})});
    return V();
  }
  if (js::NN{self.get(k_rng).get(k_next)({}).n(), Battle_captureChance(self, {target_, rate_}).n()}.lt()) {
    Battle_msg(self, {js::cat({"Caught! ", target_.get(k_name).replaceFirst(s_Foe_3, s_), " joined you."})});
    target_.get(k_ref).put(k_item, target_.get(k_item));
    BattleCreature_resetOnSwitchOut(target_, {});
    if (target_.get(k_boss).b()) { Battle_releaseBoss(self, {target_}); }
    self.put(k_captured, target_.get(k_ref));
    Battle_finish(self, {});
    self.put(k_winner, V(0.0));
  } else {
    Battle_msg(self, {s_Oh_no_It_broke_free});
    self.nnUpd(k_failedBall, [&] { return itemId_; });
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
  const V& c_ = a[0];
  if (!self.get(k_opts).get(k_wild).b()) {
    Battle_msg(self, {s_There_s_no_running_from_a_traine});
    return V();
  }
  if (Battle_get_isBossBattle(self).b()) {
    Battle_msg(self, {s_You_can_t_run_from_this_fight});
    return V();
  }
  if (((!c_.get(k_hooks).get(k_alwaysEscape).b() && !Battle_heldOf(self, {c_}).oget(k_alwaysEscape).b()) && !Battle_canSwitchOut(self, {c_}).b())) {
    Battle_msg(self, {s_Can_t_escape});
    return V();
  }
  const V foe_ = self.get(k_sides).at(1.0).get(k_active).find([&](const V& x_, const V&) -> bool { return (x_.b() && !x_.get(k_fainted).b()); });
  self.inc(k_runAttempts, 1.0);
  const double odds_ = (foe_.b() ? js::NN{std::floor(js::NN{(Battle_speed(self, {c_}).n() * 128.0), js::maxOf({1.0, Battle_speed(self, {foe_}).n()})}.div()), (30.0 * (self.get(k_runAttempts).n() - 1.0))}.add() : 256.0);
  if ((((((!foe_.b() || c_.get(k_hooks).get(k_alwaysEscape).b()) || Battle_heldOf(self, {c_}).oget(k_alwaysEscape).b()) || js::NN{Battle_speed(self, {c_}).n(), Battle_speed(self, {foe_}).n()}.ge()) || (odds_ > 255.0)) || (f_randInt({self.get(k_rng), V(0.0), V(255.0)}).n() < odds_))) {
    Battle_msg(self, {s_Got_away_safely});
    self.put(k_fled, V(true));
    Battle_finish(self, {});
  } else { Battle_msg(self, {s_Couldn_t_get_away}); } return V();
}
}  // namespace gen
}  // namespace ashveil
