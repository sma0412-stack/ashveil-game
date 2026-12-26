// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_primalCheck(const V& self, const Args& a) {
  const V& leaving_ = a[0];
  const V def_ = (self.get(k_weather).b() ? self.get(k_data).get(k_weather).mGet(self.get(k_weather).get(k_id)) : V());
  if ((!def_.oget(k_primal).b() || (self.get(k_weather).get(k_turns).n() > 0.0))) { return V(); }
  if (Battle_allActive(self, {}).some([&](const V& c_, const V&) -> bool { return ((!c_.eq(leaving_) && !c_.get(k_fainted).b()) && c_.get(k_hooks).get(k_onSwitchIn).oget(k_setWeather).eq(def_.get(k_id))); })) { return V(); }
  Battle_msg(self, {def_.get(k_endMessage).nnV([&] { return js::cat({"The ", def_.get(k_name), " ended."}); })});
  self.put(k_weather, V::null());
  Battle_syncWeatherTypes(self, {}); return V();
}

V Battle_abilityName(const V& self, const Args& a) {
  const V& c_ = a[0];
  return self.get(k_data).get(k_abilities).mGet(c_.get(k_ability)).oget(k_name).nnV([&] { return c_.get(k_ability); }); return V();
}

V Battle_defHooks(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1];
  return (Battle_getsPast(self, {user_, target_}).b() ? target_.get(k_firmHooks) : target_.get(k_hooks)); return V();
}

V Battle_getsPast(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1];
  if (((!user_.b() || user_.eq(target_)) || target_.get(k_hooks).get(k_notIgnorable).b())) { return V(false); }
  const bool past_ = (self.get(k_abilityIgnorer).eq(user_) || ((!!user_.get(k_hooks).get(k_moldBreaker).b() && !self.get(k_turnEnding).b()) && (!self.get(k_currentMoveUser).b() || self.get(k_currentMoveUser).eq(user_))));
  return V((past_ && !Battle_heldOf(self, {target_}).oget(k_abilityShield).b())); return V();
}

V Battle_hookName(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& key_ = a[1]; const V& entry_ = a[2];
  const auto from_ = [&](const Args& a) -> V { const V& h_ = a[0]; const V v_ = h_.oat(key_);
    return (v_.isArr() ? V(v_.includes(entry_)) : V(!v_.isUndef())); return V(); };
  if (from_({c_.get(k_crest).oget(k_hooks)}).b()) { return c_.get(k_crestName); }
  const V second_ = c_.get(k_secondAbility);
  return ((second_.b() && from_({c_.get(k_secondHooks)}).b()) ? self.get(k_data).get(k_abilities).mGet(second_).oget(k_name).nn(second_) : Battle_abilityName(self, {c_})); return V();
}

V Battle_soaksOf(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& t_ = a[1];
  const V out_ = V::arr({}); const V past_ = Battle_getsPast(self, {user_, t_});
  const V own_ = (past_.b() ? V() : t_.get(k_abilityHooks).get(k_onTryHit)); const V second_ = (past_.b() ? V() : t_.get(k_secondHooks).get(k_onTryHit)); const V crest_ = t_.get(k_crest).oget(k_hooks).oget(k_onTryHit);
  if (own_.b()) { out_.push({V::rec().p(k_by, own_).p(k_name, Battle_abilityName(self, {t_}))}); }
  if (second_.b()) { out_.push({V::rec().p(k_by, second_).p(k_name, self.get(k_data).get(k_abilities).mGet(t_.get(k_secondAbility)).oget(k_name).nn(s_))}); }
  if ((crest_.b() && !(past_.b() && js::optB(t_.get(k_crest).get(k_breakable), [&](const V& o1) { return o1.includes(s_onTryHit); })))) { out_.push({V::rec().p(k_by, crest_).p(k_name, t_.get(k_crestName))}); }
  return out_; return V();
}

V Battle_reactionsOf(const V& self, const Args& a) {
  const V& t_ = a[0];
  const V out_ = V::arr({});
  const V own_ = t_.get(k_abilityHooks).get(k_onDamagingHit); const V second_ = t_.get(k_secondHooks).get(k_onDamagingHit); const V crest_ = t_.get(k_crest).oget(k_hooks).oget(k_onDamagingHit);
  if (own_.b()) { out_.push({V::rec().p(k_by, own_).p(k_name, Battle_abilityName(self, {t_}))}); }
  if (second_.b()) { out_.push({V::rec().p(k_by, second_).p(k_name, self.get(k_data).get(k_abilities).mGet(t_.get(k_secondAbility)).oget(k_name).nn(s_))}); }
  if (crest_.b()) { out_.push({V::rec().p(k_by, crest_).p(k_name, t_.get(k_crestName))}); }
  return out_; return V();
}

V Battle_gasProof(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V((!!self.get(k_data).get(k_abilities).mGet(c_.get(k_ability)).oget(k_hooks).oget(k_cantBeReplaced).b() || !!(c_.get(k_item).b() && Battle_fieldHeld(self, {c_.get(k_item)}).oget(k_abilityShield).b()))); return V();
}

V Battle_abilityNeutralized(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (Battle_gasProof(self, {c_}).b()) { return V(false); }
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(s_.get(k_active)); it2.next();) { const V o_ = it2.value();
      if ((((o_.b() && !o_.eq(c_)) && (!o_.get(k_fainted).b() || o_.get(k_falling).b())) && Battle_gasses(self, {o_}).b())) { return V(true); }
    }
  }
  return V(false); return V();
}

V Battle_gasses(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V h_ = self.get(k_data).get(k_abilities).mGet(c_.get(k_ability)).oget(k_hooks);
  return V((((!!h_.oget(k_neutralizesAbilities).b() && !c_.eq(self.get(k_gasGone))) && !(c_.get(k_transformed).b() && h_.get(k_inertWhenTransformed).b())) && !Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_suppressesAbility).b()); })}).b())); return V();
}

V Battle_gasOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  return (Battle_gasses(self, {c_}).b() ? Battle_abilityName(self, {c_}) : V::null()); return V();
}

V Battle_endGas(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& gas_ = a[1];
  if (!gas_.b()) { return V(); }
  const V others_ = Battle_allActive(self, {}).filter([&](const V& o_, const V&) -> bool { return (!o_.eq(c_) && !o_.get(k_fainted).b()); });
  if (others_.some([&](const V& o_, const V&) -> bool { return Battle_gasses(self, {o_}).b(); })) { return V(); }
  Battle_msg(self, {js::cat({"The effects of ", c_.get(k_name), "'s ", gas_, " wore off!"})});
  self.put(k_gasGone, c_);
  for (js::Iter it1(others_.filter([&](const V& x_, const V&) -> bool { return (x_.get(k_isActive).b() && !Battle_gasProof(self, {x_}).b()); }).sort([&](const V& a_, const V& b_) -> double { return js::NN{Battle_speed(self, {b_}).n(), Battle_speed(self, {a_}).n()}.sub(); })); it1.next();) { const V o_ = it1.value();
    Battle_runSwitchInAbility(self, {o_});
  }
  self.put(k_gasGone, V::null()); return V();
}

V Battle_changeAbility(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& id_ = a[1];
  const V gas_ = Battle_gasOf(self, {c_});
  BattleCreature_takeAbility(c_, {id_});
  Battle_endGas(self, {c_, gas_}); return V();
}

V Battle_looksLike(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (!c_.get(k_hooks).get(k_illusion).b()) { return V::null(); }
  const V party_ = Battle_comrades(self, {c_}).filter([&](const V& o_, const V&) -> bool { return (o_.eq(c_) || !o_.get(k_helper).b()); }); const double at_ = party_.indexOf(c_);
  { double i_ = (party_.len() - 1.0); for (; (i_ > at_); i_--) { if (party_.at(i_).get(k_able).b()) { return ((c_.get(k_terastallized).b() && party_.at(i_).get(k_species).get(k_tera).b()) ? V::null() : party_.at(i_).get(k_ref)); } } }
  return V::null(); return V();
}

V Battle_disguise(const V& self, const Args& a) {
  const V& c_ = a[0];
  c_.put(k_illusionOf, V::null());
  c_.put(k_illusionOf, Battle_looksLike(self, {c_}));
  const V copies_ = c_.get(k_crest).oget(k_copiesDisguise);
  if ((!copies_.b() || !c_.get(k_illusionOf).b())) { return V(); }
  c_.put(k_lentTypes, GameData_getSpecies(self.get(k_data), {c_.get(k_illusionOf).get(k_speciesId)}).get(k_types));
  if (!copies_.get(k_except).includes(c_.get(k_illusionOf).get(k_ability))) { c_.put(k_ability, c_.get(k_illusionOf).get(k_ability)); } return V();
}

V Battle_breakIllusion(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (!c_.get(k_illusionOf).b()) { return V(); }
  c_.put(k_illusionOf, V::null());
  Battle_msg(self, {js::cat({(c_.get(k_hooks).get(k_illusion).b() ? js::cat({"[", Battle_abilityName(self, {c_}), "] "}) : s_), c_.get(k_name), "'s illusion wore off!"})}); return V();
}

V Battle_syncWeatherTypes(const V& self, const Args& a) {
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    Battle_syncBestStat(self, {c_});
    if ((c_.get(k_fainted).b() || c_.get(k_terastallized).b())) { continue; }
    const V w_ = Battle_weatherFor(self, {c_}).nn(s_); const V form_ = (c_.get(k_transformed).b() ? V() : c_.get(k_crest).oget(k_inWeather).oat(w_));
    if ((!c_.get(k_transformed).b() && c_.get(k_crest).oget(k_inWeather).b())) { Battle_takeWeatherForm(self, {c_, (form_.b() ? w_ : V::null())}); }
    const V wt_ = c_.get(k_hooks).get(k_weatherTypes); const V tt_ = c_.get(k_hooks).get(k_terrainTypes);
    const V want_ = form_.oget(k_types).nnV([&] { return wt_.oat(w_); }).nnV([&] { return (tt_.b() ? js::objEntries(tt_).find([&](const V& p3, const V&) -> bool { const V id_ = p3.at(0.0); return Battle_terrainUp(self, {V::arr({id_})}).b(); }).oat(V(1.0)) : V()); }).nnV([&] { return (c_.get(k_hooks).get(k_naturalFieldType).b() ? V::fn([=](const Args& a) -> V { const V& nt_ = a[0]; return (nt_.b() ? V::arr({nt_}) : (c_.get(k_transformed).b() ? GameData_getSpecies(self.get(k_data), {c_.get(k_preTransformForm)}).get(k_types) : V())); })({Battle_naturalType(self, {})}) : V()); });
    if (want_.b()) {
      if ((c_.get(k_weatherTyped).b() && js::opt(c_.get(k_typeOverride), [&](const V& o4) { return o4.join(s__2); }).eq(want_.join(s__2)))) { continue; }
      BattleCreature_setTypes(c_, {want_});
      c_.put(k_weatherTyped, V(true));
      Battle_msg(self, {js::cat({"[", (form_.b() ? c_.get(k_crestName) : Battle_abilityName(self, {c_})), "] ", c_.get(k_name), " transformed into the ", want_.join(s__2), " type!"})});
    } else if (c_.get(k_weatherTyped).b()) {
      BattleCreature_setTypes(c_, {V::null()});
      c_.put(k_weatherTyped, V(false));
      Battle_msg(self, {js::cat({c_.get(k_name), " returned to its original type!"})});
    }
  } return V();
}

V Battle_takeWeatherForm(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& w_ = a[1];
  const V had_ = c_.get(k_weatherForm);
  if (had_.eq(w_)) { return V(); }
  const V forms_ = c_.get(k_crest).oget(k_inWeather); const bool own_ = c_.get(k_ability).eq((had_.b() ? forms_.oat(had_).oget(k_ability) : c_.get(k_baseAbility)));
  BattleCreature_leaveWeatherForm(c_, {});
  if (w_.b()) {
    const double ratio_ = (c_.get(k_hp).n() / c_.get(k_maxHp).n());
    c_.put(k_weatherForm, w_);
    c_.put(k_stats, BattleCreature_statsAs(c_, {c_.get(k_formId)}));
    c_.get(k_ref).put(k_hp, (c_.get(k_fainted).b() ? V(0.0) : V(js::maxOf({1.0, js::round((c_.get(k_stats).get(k_hp).n() * ratio_))}))));
  }
  if (own_) { Battle_changeAbility(self, {c_, (w_.b() ? forms_.at(w_).get(k_ability) : c_.get(k_baseAbility))}); } return V();
}

V Battle_allyGuardFor(const V& self, const Args& a) {
  const V& t_ = a[0]; const V& source_ = a[1];
  if ((!source_.b() || source_.eq(t_))) { return V(); }
  return Battle_ownSide(self, {t_}).get(k_active).find([&](const V& g_, const V&) -> bool { return (((!!g_.b() && !g_.get(k_fainted).b()) && !!Battle_defHooks(self, {source_, g_}).get(k_allyGuard).b()) && (!Battle_defHooks(self, {source_, g_}).get(k_allyGuard).get(k_types).b() || Battle_defHooks(self, {source_, g_}).get(k_allyGuard).get(k_types).some([&](const V& ty_, const V&) -> bool { return t_.get(k_types).includes(ty_); }))); }); return V();
}

V Battle_switchOutAbility(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V so_ = c_.get(k_hooks).get(k_onSwitchOut);
  if ((!so_.b() || c_.get(k_fainted).b())) { return V(); }
  if ((so_.get(k_healPercent).b() && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) { c_.put(k_hp, c_.get(k_hp).add(V(std::floor(js::NN{c_.get(k_maxHp).n(), f_frac({so_.get(k_healPercent)}).n()}.mul())))); }
  if ((so_.get(k_cureStatus).b() && c_.get(k_status).b())) { c_.put(k_status, V::null()); } return V();
}

V Battle_checkThreshold(const V& self, const Args& a) {
  const V& c_ = a[0]; const V when_ = a[1].isUndef() ? s_hp : a[1];
  const V th_ = c_.get(k_hooks).get(k_onHpThreshold);
  if (((!th_.b() || c_.get(k_fainted).b()) || c_.get(k_megaEvolved).b())) { return V(); }
  if ((th_.get(k_atEndOfTurn).b() ? !(when_.is(s_turnEnd) || (when_.is(s_entry) && th_.get(k_onEntry).b())) : when_.is(s_turnEnd))) { return V(); }
  if ((!th_.get(k_minLevel).isUndef() && (c_.get(k_ref).get(k_level).n() < th_.get(k_minLevel).n()))) { return V(); }
  const V abName_ = self.get(k_data).get(k_abilities).mGet(c_.get(k_ability)).oget(k_name).nnV([&] { return c_.get(k_ability); });
  if ((c_.get(k_transformed).b() && ((th_.get(k_aboveForm).b() || th_.get(k_belowForm).b()) || th_.get(k_formChange).b()))) { return V(); }
  if ((th_.get(k_aboveForm).b() || th_.get(k_belowForm).b())) {
    const bool below_ = (c_.get(k_hp).n() <= std::floor((c_.get(k_maxHp).n() * th_.get(k_threshold).n())));
    const V key_ = (below_ ? th_.get(k_belowForm) : th_.get(k_aboveForm));
    const V id_ = (key_.b() ? BattleCreature_resolveForm(c_, {key_}) : V::null());
    if ((id_.b() && !id_.eq(c_.get(k_formId)))) {
      BattleCreature_changeForm(c_, {id_, V(false)});
      Battle_msg(self, {js::cat({"[", abName_, "] ", c_.get(k_name), " changed into ", c_.get(k_species).get(k_name), "!"})});
    }
    return V();
  }
  if ((!th_.get(k_once).eqB(false) && c_.get(k_thresholdFired).b())) { return V(); }
  if ((c_.get(k_hp).n() <= std::floor((c_.get(k_maxHp).n() * th_.get(k_threshold).n())))) {
    c_.put(k_thresholdFired, V(true));
    const V target_ = (th_.get(k_formChange).b() ? BattleCreature_resolveForm(c_, {th_.get(k_formChange)}) : V::null());
    if ((target_.b() && !target_.eq(c_.get(k_formId)))) {
      BattleCreature_settleForm(c_, {target_, V(false)});
      Battle_msg(self, {js::cat({"[", abName_, "] ", c_.get(k_name), " transformed into ", c_.get(k_species).get(k_name), "!"})});
    }
    if (th_.get(k_stats).b()) { Battle_boost(self, {c_, th_.get(k_stats)}); }
  } return V();
}

V Battle_linkCommanders(const V& self, const Args& a) {
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    const V cm_ = c_.get(k_hooks).get(k_commander);
    if (((!cm_.b() || c_.get(k_fainted).b()) || c_.get(k_commanding).b())) { continue; }
    const V pal_ = Battle_ownSide(self, {c_}).get(k_active).find([&](const V& x_, const V&) -> bool { return (((((x_.b() && !x_.eq(c_)) && !x_.get(k_fainted).b()) && !x_.get(k_commandedBy).b()) && !x_.get(k_commanding).b()) && cm_.get(k_partnerSpecies).includes(x_.get(k_rootId))); });
    if (!pal_.b()) { continue; }
    c_.put(k_commanding, pal_);
    pal_.put(k_commandedBy, c_);
    Battle_msg(self, {cm_.get(k_message).replaceAll(s_name, c_.get(k_name)).replaceAll(s_partner, pal_.get(k_name))});
    Battle_boost(self, {pal_, cm_.get(k_partnerStats)});
  } return V();
}

V Battle_runSwitchInAbility(const V& self, const Args& a) {
  const V& c_ = a[0]; const V entering_ = a[1].isUndef() ? V(false) : a[1];
  Battle_syncWeatherTypes(self, {});
  Battle_linkCommanders(self, {});
  if (c_.get(k_hooks).get(k_neutralizesAbilities).b()) { Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] A strange gas filled the area!"})}); }
  if ((c_.get(k_hooks).get(k_suppressesWeather).b() && self.get(k_weather).b())) { Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] The effects of the weather disappeared."})}); }
  if (c_.get(k_hooks).get(k_fixedAltMode).b()) { Battle_holdAltMode(self, {c_}); }
  if (c_.get(k_hooks).get(k_powerPerFaintedAlly).b()) { c_.put(k_fallen, V(Battle_comrades(self, {c_}).filter([&](const V& p_, const V&) -> bool { return p_.get(k_fainted).b(); }).len())); }
  c_.put(k_abilityFrom, V(js::maxOf({0.0, (c_.get(k_activeTurns).n() - 1.0)})));
  if (c_.get(k_hooks).get(k_truant).b()) { c_.put(k_truantLoaf, V(((c_.get(k_activeTurns).n() > 0.0) && !Battle_stillToMove(self, {c_}).b()))); }
  for (js::Iter it1((entering_.b() ? Battle_allActive(self, {}) : V::arr({c_}))); it1.next();) { const V g_ = it1.value();
    if ((g_.get(k_hooks).get(k_curesAllies).b() && !g_.get(k_fainted).b())) { for (js::Iter it2(Battle_ownSide(self, {g_}).get(k_active)); it2.next();) { const V p_ = it2.value();
        if ((((!p_.b() || p_.get(k_fainted).b()) || !p_.get(k_status).b()) || !js::optB(g_.get(k_hooks).get(k_allyStatusImmunities), [&](const V& o3) { return o3.includes(p_.get(k_status)); }))) { continue; }
        p_.put(k_status, V::null());
        Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {g_}), "] ", p_.get(k_name), " was cured of its status!"})});
      } }
  }
  if ((c_.get(k_hooks).get(k_onAllyTailwind).oget(k_onEntry).b() && V::arr().spread(Battle_ownSide(self, {c_}).get(k_conditions).keys()).some([&](const V& id_, const V&) -> bool { return (js::nnN(self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_speedMultiplier), 1.0) > 1.0); }))) { Battle_catchTailwind(self, {c_}); }
  const V si_ = c_.get(k_abilityHooks).get(k_onSwitchIn);
  if (si_.b()) { Battle_entryEffects(self, {c_, si_, c_.get(k_ability), Battle_abilityName(self, {c_}), entering_}); }
  if (c_.get(k_hooks).get(k_randomWeather).b()) { Battle_stirWeather(self, {c_}); }
  Battle_introduceField(self, {}); return V();
}

V Battle_introduceField(const V& self, const Args& a) {
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    const V line_ = (c_.get(k_fainted).b() ? V() : c_.get(k_hooks).get(k_fieldIntro)); const V key_ = js::cat({"intro ", c_.get(k_ability)});
    if ((!line_.b() || c_.get(k_firstTimeDone).has(key_))) { continue; }
    c_.get(k_firstTimeDone).add1(key_);
    Battle_msg(self, {line_.replaceAll(s_name, c_.get(k_name))});
  } return V();
}

V Battle_crestEntry(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& late_ = a[1];
  const V extra_ = c_.get(k_secondHooks).get(k_onSwitchIn); const V si_ = c_.get(k_crest).oget(k_hooks).oget(k_onSwitchIn); const V id_ = c_.get(k_secondAbility);
  if (((extra_.b() && id_.b()) && late_.eqB(!!extra_.get(k_afterOthers).b()))) { Battle_entryEffects(self, {c_, extra_, id_, self.get(k_data).get(k_abilities).mGet(id_).oget(k_name).nn(id_), V(true)}); }
  if (((si_.b() && late_.eqB(!!si_.get(k_afterOthers).b())) && !c_.get(k_fainted).b())) { Battle_entryEffects(self, {c_, si_, c_.get(k_crestName), c_.get(k_crestName), V(true)}); }
  if ((!late_.b() && c_.get(k_hooks).get(k_stances).b())) { Battle_enterStance(self, {c_, s_attack}); } return V();
}

V Battle_enterStance(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& to_ = a[1];
  const V s_ = c_.get(k_hooks).get(k_stances); const V was_ = c_.get(k_stance);
  if (((!s_.b() || was_.eq(to_)) || c_.get(k_fainted).b())) { return V(); }
  c_.put(k_stance, to_);
  Battle_msg(self, {s_.get(k_messages).oat(to_).nnV([&] { return (to_.is(s_attack) ? s_name_took_an_attacking_stance : s_name_took_a_defensive_stance); }).replaceAll(s_name, c_.get(k_name))});
  const V change_ = V::rec().spread(s_.at(to_));
  if (was_.b()) { for (js::Iter it1(s_.at(was_), js::Iter::Props); it1.next();) { const V k_ = it1.at(0); const V n_ = it1.at(1);
      change_.putAt(k_, V((js::nnN(change_.at(k_), 0.0) - n_.n())));
    } }
  Battle_boost(self, {c_, change_}); return V();
}

V Battle_takeMode(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& category_ = a[1]; const V quiet_ = a[2].isUndef() ? V(false) : a[2];
  const V m_ = c_.get(k_hooks).get(k_modeByCategory);
  if ((((!m_.b() || c_.get(k_fainted).b()) || (!category_.is(s_physical) && !category_.is(s_special))) || c_.get(k_mode).eq(category_))) { return V(); }
  const bool swapped_ = c_.get(k_mode).is(s_physical); const V t_ = m_.at(category_);
  c_.put(k_mode, category_);
  if ((m_.get(k_trades).b() && !(swapped_ == category_.is(s_physical)))) {
    const V t1 = m_.get(k_trades); const V a_ = t1.at(0.0); const V b_ = t1.at(1.0); const V was_ = c_.get(k_stats).at(a_);
    c_.put(k_stats, V::rec().spread(c_.get(k_stats)).pv(a_, c_.get(k_stats).at(b_)).pv(b_, was_));
    c_.put(k_rawStatsChanged, V(true));
  }
  if ((c_.get(k_typesSettled).b() || ((c_.get(k_types).len() == 1.0) && c_.get(k_types).at(0.0).eq(t_)))) { return V(); }
  BattleCreature_setTypes(c_, {V::arr({t_})});
  if (!quiet_.b()) { Battle_msg(self, {js::cat({"[", Battle_hookName(self, {c_, s_modeByCategory}), "] ", c_.get(k_name), " became the ", t_, " type!"})}); } return V();
}

V Battle_entryEffects(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& si_ = a[1]; const V& id_ = a[2]; const V& name_ = a[3]; const V& entering_ = a[4];
  if ((si_.get(k_when).b() && !Battle_condOk(self, {c_, si_.get(k_when)}).b())) { return V(); }
  if (si_.get(k_oncePerEntry).b()) {
    if (c_.get(k_entryDone).has(id_)) { return V(); }
    c_.get(k_entryDone).add1(id_);
  }
  const V first_ = ((si_.get(k_firstTime).b() && !c_.get(k_firstTimeDone).has(id_)) ? si_.get(k_firstTime) : V());
  if (first_.b()) { c_.get(k_firstTimeDone).add1(id_); }
  const V foeStats_ = f_addStats({si_.get(k_foeStats), first_.oget(k_foeStats)}); const V selfStats_ = f_addStats({si_.get(k_selfStats), first_.oget(k_selfStats)});
  const V turns_ = si_.get(k_turns);
  if ((si_.get(k_clearWeather).b() && self.get(k_weather).b())) {
    Battle_msg(self, {si_.get(k_clearWeather).replaceAll(s_name, c_.get(k_name))});
    self.put(k_weather, V::null());
    Battle_syncWeatherTypes(self, {});
  }
  if (si_.get(k_setWeather).b()) { Battle_setWeather(self, {si_.get(k_setWeather), turns_, c_}); }
  if ((si_.get(k_setTerrain).b() && !Battle_fieldIs(self, {V::arr({si_.get(k_setTerrain)})}).b())) { Battle_setTerrain(self, {si_.get(k_setTerrain), turns_, c_}); }
  if (si_.get(k_setPseudo).b()) { Battle_setPseudo(self, {si_.get(k_setPseudo), turns_, V(false), si_.get(k_allowRefresh).nn(V(true))}); }
  if (foeStats_.b()) { for (js::Iter it1(Battle_foeSide(self, {c_}).get(k_active)); it1.next();) { const V f_ = it1.value();
      if ((!f_.b() || f_.get(k_fainted).b())) { continue; }
      if ((f_.get(k_substituteHp).n() > 0.0)) {
        Battle_msg(self, {js::cat({"It doesn't affect ", f_.get(k_name), "..."})});
        continue;
      }
      const V fh_ = Battle_defHooks(self, {c_, f_}); const bool scares_ = (js::nnN(foeStats_.get(k_atk), 0.0) < 0.0);
      V fs_ = foeStats_;
      const V atk0_ = f_.get(k_boosts).get(k_atk);
      if ((scares_ && (fh_.get(k_intimidateReversed).b() || fh_.get(k_intimidateImmune).b()))) {
        const V _atk_ = fs_.get(k_atk); const V rest_ = js::without(fs_, {k_atk});
        fs_ = rest_;
        Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {f_}), "] ", (fh_.get(k_intimidateReversed).b() ? js::cat({f_.get(k_name), " stood its ground!"}) : js::cat({f_.get(k_name), "'s Attack was not lowered!"}))})});
        if (fh_.get(k_intimidateReversed).b()) { Battle_boost(self, {f_, fh_.get(k_intimidateReversed)}); }
      }
      if (js::truthy(js::objKeys(fs_).len())) { Battle_boost(self, {f_, fs_, c_}); }
      if ((((fh_.get(k_onIntimidated).b() && scares_) && (f_.get(k_boosts).get(k_atk).n() < atk0_.n())) && !f_.get(k_fainted).b())) { Battle_boost(self, {f_, fh_.get(k_onIntimidated)}); }
      const V orb_ = Battle_heldOf(self, {f_}).oget(k_onIntimidatedStats);
      if ((((orb_.b() && scares_) && (f_.get(k_boosts).get(k_spe).n() < 6.0)) && !atk0_.eqN(((js::nnN(fh_.get(k_statChangeMultiplier), 1.0) < 0.0) ? 6.0 : -6.0)))) {
        Battle_msg(self, {js::cat({f_.get(k_name), " used its ", GameData_getItem(self.get(k_data), {f_.get(k_item)}).get(k_name), "!"})});
        f_.put(k_item, V::null());
        Battle_boost(self, {f_, orb_});
      }
    } }
  if (si_.get(k_message).b()) { Battle_msg(self, {si_.get(k_message).replaceAll(s_name, c_.get(k_name)).replaceAll(s_ability, name_)}); }
  if (selfStats_.b()) {
    self.put(k_boostMessages, (si_.get(k_selfStatsMessages).b() ? V::rec().p(k_c, c_).p(k_lines, si_.get(k_selfStatsMessages)) : V::null()));
    { const auto end2 = js::finally([&] {
        self.put(k_boostMessages, V::null());
      });
      Battle_boost(self, {c_, selfStats_});
    }
  }
  if (si_.get(k_clearScreens).b()) {
    bool any_ = false;
    for (js::Iter it3(self.get(k_sides)); it3.next();) { const V s_ = it3.value();
      for (js::Iter it4(V::arr().spread(s_.get(k_conditions))); it4.next();) { const V id2_ = it4.at(0);
        if (self.get(k_data).get(k_sideConditions).mGet(id2_).oget(k_damageReduction).b()) {
          s_.get(k_conditions).del(id2_);
          any_ = true;
        }
      }
    }
    if (any_) { Battle_msg(self, {js::cat({"[", name_, "] All screens on the field were cleansed!"})}); }
  }
  if (si_.get(k_allyHealPercent).b()) {
    const V al_ = Battle_allyOf(self, {c_});
    if ((al_.b() && (al_.get(k_hp).n() < al_.get(k_maxHp).n()))) {
      Battle_heal(self, {al_, V(std::floor((al_.get(k_maxHp).n() * si_.get(k_allyHealPercent).n())))});
      Battle_msg(self, {si_.get(k_allyHealMessage).nn(s_ally_drank_down_all_the_matcha_t).replaceAll(s_name, c_.get(k_name)).replaceAll(s_ally, al_.get(k_name))});
    }
  }
  if (si_.get(k_anticipation).b()) {
    const bool danger_ = Battle_foeSide(self, {c_}).get(k_active).some([&](const V& f_, const V&) -> bool { return ((f_.b() && !f_.get(k_fainted).b()) && f_.get(k_ref).get(k_moves).some([&](const V& ms_, const V&) -> bool { const V m_ = self.get(k_data).get(k_moves).mGet(ms_.get(k_id));
        return ((!!m_.b() && !m_.get(k_category).is(s_status)) && (m_.get(k_fixedDamage).oget(k_kind).is(s_ohko) || (Battle_effectiveness(self, {m_.get(k_type), c_}).n() > 1.0))); return false; })); });
    if (danger_) { Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " shuddered!"})}); }
  }
  if (si_.get(k_forewarn).b()) {
    V best_ = V::arr({}); V top_ = V(-1.0);
    for (js::Iter it5(Battle_foeSide(self, {c_}).get(k_active)); it5.next();) { const V f_ = it5.value();
      if ((f_.b() && !f_.get(k_fainted).b())) { for (js::Iter it6(f_.get(k_ref).get(k_moves)); it6.next();) { const V ms_ = it6.value();
          const V m_ = self.get(k_data).get(k_moves).mGet(ms_.get(k_id));
          if (!m_.b()) { continue; }
          const V pw_ = (m_.get(k_fixedDamage).oget(k_kind).is(s_ohko) ? V(150.0) : (m_.get(k_fixedDamage).oget(k_kind).is(s_counter) ? V(120.0) : (m_.get(k_category).is(s_status) ? V(0.0) : m_.get(k_power).orV([&] { return V(80.0); }))));
          if ((pw_.n() > top_.n())) {
            top_ = pw_;
            best_ = V::arr({V::rec().p(k_m, m_).p(k_f, f_)});
          } else if (pw_.eq(top_)) { best_.push({V::rec().p(k_m, m_).p(k_f, f_)}); }
        } }
    }
    if (js::truthy(best_.len())) {
      const V pick_ = ((best_.len() == 1.0) ? best_.at(0.0) : best_.at(f_randInt({self.get(k_rng), V(0.0), V((best_.len() - 1.0))})));
      Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " was alerted to ", pick_.get(k_f).get(k_name), "'s ", pick_.get(k_m).get(k_name), "!"})});
    }
  }
  if (si_.get(k_clearAllyBoosts).b()) { for (js::Iter it7(Battle_ownSide(self, {c_}).get(k_active)); it7.next();) { const V pal_ = it7.value();
      if ((((!pal_.b() || pal_.eq(c_)) || pal_.get(k_fainted).b()) || !js::objValues(pal_.get(k_boosts)).some([&](const V& v_, const V&) -> bool { return !v_.eqN(0.0); }))) { continue; }
      for (js::Iter it8(js::objKeys(pal_.get(k_boosts))); it8.next();) { const V k_ = it8.value();
        pal_.get(k_boosts).putAt(k_, V(0.0));
      }
      Battle_msg(self, {js::cat({"[", name_, "] ", pal_.get(k_name), "'s stat changes were removed!"})});
    } }
  if (si_.get(k_allyVolatile).b()) {
    const V pal_ = Battle_allyOf(self, {c_});
    const V av_ = si_.get(k_allyVolatile);
    if ((((pal_.b() && !pal_.get(k_fainted).b()) && !pal_.get(k_volatiles).has(av_.get(k_volatile))) && (!av_.get(k_allyAbilities).b() || av_.get(k_allyAbilities).includes(pal_.get(k_ability))))) {
      if (av_.get(k_message).b()) { Battle_msg(self, {av_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
      Battle_addVolatile(self, {c_, pal_, av_.get(k_volatile)});
    }
  }
  if (si_.get(k_copyAllyBoosts).b()) {
    const V pal_ = Battle_allyOf(self, {c_});
    if ((pal_.b() && !pal_.get(k_fainted).b())) { Battle_copyBoostVolatiles(self, {pal_, c_}); }
    if (((pal_.b() && !pal_.get(k_fainted).b()) && c_BOOST_KEYS().some([&](const V& k_, const V&) -> bool { return !pal_.get(k_boosts).at(k_).eq(c_.get(k_boosts).at(k_)); }))) {
      c_.put(k_boosts, V::rec().spread(pal_.get(k_boosts)));
      Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " copied ", pal_.get(k_name), "'s stat changes!"})});
    }
  }
  if (si_.get(k_frisk).b()) {
    for (js::Iter it9(Battle_foeSide(self, {c_}).get(k_active)); it9.next();) { const V f_ = it9.value();
      if (((f_.b() && !f_.get(k_fainted).b()) && f_.get(k_item).b())) { Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " frisked ", f_.get(k_name), " and found its ", self.get(k_data).get(k_items).mGet(f_.get(k_item)).oget(k_name).nnV([&] { return f_.get(k_item); }), "!"})}); }
    }
  }
  if ((si_.get(k_friskSteals).b() && !c_.get(k_item).b())) {
    for (js::Iter it10(Battle_foeSide(self, {c_}).get(k_active)); it10.next();) { const V f_ = it10.value();
      if ((((f_.b() && !f_.get(k_fainted).b()) && f_.get(k_item).b()) && !c_.get(k_item).b())) { Battle_stealItem(self, {c_, f_}); }
    }
  }
  if ((si_.get(k_selfVolatile).b() && !c_.get(k_volatiles).has(si_.get(k_selfVolatile)))) { Battle_addVolatile(self, {c_, c_, si_.get(k_selfVolatile)}); }
  if (((si_.get(k_replaceType).b() && !c_.get(k_typesSettled).b()) && c_.get(k_types).includes(si_.get(k_replaceType).get(k_from)))) {
    const V t11 = si_.get(k_replaceType); const V from_ = t11.get(k_from); const V to_ = t11.get(k_to);
    BattleCreature_setTypes(c_, {c_.get(k_types).mapV([&](const V& t_, const V&) -> V { return (t_.eq(from_) ? to_ : t_); })});
    Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " became the ", c_.get(k_types).join(s__2), " type!"})});
  }
  if ((si_.get(k_setSide).b() && !Battle_ownSide(self, {c_}).get(k_conditions).has(si_.get(k_setSide).get(k_id)))) { Battle_bossSideChange(self, {Battle_ownSide(self, {c_}), si_.get(k_setSide)}); }
  if (((si_.get(k_selfStatus).b() && !c_.get(k_status).b()) && !Battle_statusImmune(self, {c_, si_.get(k_selfStatus)}).b())) { Battle_inflictStatus(self, {c_, si_.get(k_selfStatus)}); }
  const V opener_ = si_.get(k_useMove).nnV([&] { return si_.get(k_useFirstOf).andV([&] { return c_.get(k_ref).get(k_moves).find([&](const V& m_, const V&) -> bool { return si_.get(k_useFirstOf).includes(m_.get(k_id)); }).oget(k_id); }); });
  if (((opener_.b() && entering_.b()) && self.get(k_data).get(k_moves).has(opener_))) { Battle_useExtra(self, {c_, GameData_getMove(self.get(k_data), {opener_})}); }
  if (si_.get(k_setRandomType).b()) { Battle_setRandomType(self, {c_}); }
  if (((si_.get(k_setType).b() && !c_.get(k_typesSettled).b()) && !((c_.get(k_types).len() == 1.0) && c_.get(k_types).at(0.0).eq(si_.get(k_setType))))) {
    BattleCreature_setTypes(c_, {V::arr({si_.get(k_setType)})});
    Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " became the ", si_.get(k_setType), " type!"})});
  }
  if (si_.get(k_download).b()) {
    const V foes_ = Battle_foeSide(self, {c_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); });
    if (js::truthy(foes_.len())) {
      const V def_ = foes_.reduce([&](const V& n2_, const V& f_, const V&) -> V { return n2_.add(Battle_weighedStat(self, {f_, s_def})); }, V(0.0)); const V spd_ = foes_.reduce([&](const V& n2_, const V& f_, const V&) -> V { return n2_.add(Battle_weighedStat(self, {f_, s_spd})); }, V(0.0));
      const V dl_ = (si_.get(k_download).isObj() ? si_.get(k_download) : V::rec());
      const V n_ = dl_.get(k_stages).nn(V(1.0));
      Battle_boost(self, {c_, (dl_.get(k_both).b() ? V::rec().p(k_atk, n_).p(k_spa, n_) : ((def_.n() < spd_.n()) ? V::rec().p(k_atk, n_) : V::rec().p(k_spa, n_)))});
    }
  }
  if (si_.get(k_fortify).b()) {
    const V foes_ = Battle_foeSide(self, {c_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); });
    if (js::truthy(foes_.len())) {
      const V atk_ = foes_.reduce([&](const V& n2_, const V& f_, const V&) -> V { return n2_.add(Battle_stagedStat(self, {f_, s_atk})); }, V(0.0)); const V spa_ = foes_.reduce([&](const V& n2_, const V& f_, const V&) -> V { return n2_.add(Battle_stagedStat(self, {f_, s_spa})); }, V(0.0));
      const V fo_ = (si_.get(k_fortify).isObj() ? si_.get(k_fortify) : V::rec());
      const V n_ = fo_.get(k_stages).nn(V(1.0));
      Battle_boost(self, {c_, (fo_.get(k_both).b() ? V::rec().p(k_def, n_).p(k_spd, n_) : ((atk_.n() >= spa_.n()) ? V::rec().p(k_def, n_) : V::rec().p(k_spd, n_)))});
    }
  }
  if ((si_.get(k_reflectsTypes).b() && !c_.get(k_typesSettled).b())) {
    const V foe_ = Battle_foeSide(self, {c_}).get(k_active).at(Battle_ownSide(self, {c_}).get(k_active).indexOf(c_));
    const V taken_ = ((foe_.b() && !foe_.get(k_fainted).b()) ? foe_.get(k_types).filter([&](const V& t_, const V&) -> bool { return (self.get(k_data).get(k_typechart).get(k_types).includes(t_) && !c_.get(k_types).includes(t_)); }) : V::arr({}));
    if (js::truthy(taken_.len())) {
      BattleCreature_setTypes(c_, {V::arr().spread(c_.get(k_types)).spread(taken_)});
      c_.put(k_reflected, taken_);
      Battle_msg(self, {js::cat({"[", name_, "] ", c_.get(k_name), " reflects the ", taken_.join(s__2), " type!"})});
    }
  }
  if ((si_.get(k_countsAsMove).b() && !self.get(k_fieldCounters).has(js::cat({"by ", id_})))) {
    self.get(k_fieldCounters).mSet(js::cat({"by ", id_}), V(1.0));
    const V move_ = GameData_getMove(self.get(k_data), {si_.get(k_countsAsMove)});
    Battle_afterMoveField(self, {V::rec().p(k_user, c_).p(k_move, move_).p(k_type, move_.get(k_type)).p(k_used, V(true)).p(k_transition, Battle_fieldTransition(self, {c_, move_, move_.get(k_type)}))});
  }
  if ((si_.get(k_transform).b() && entering_.b())) {
    const V foe_ = Battle_foeSide(self, {c_}).get(k_active).at(Battle_ownSide(self, {c_}).get(k_active).indexOf(c_));
    if (foe_.b()) { Battle_transformInto(self, {c_, foe_, js::cat({"[", name_, "] "})}); }
  }
  if (si_.get(k_trace).b()) { Battle_traceFoe(self, {c_}); } return V();
}

V Battle_stirWeather(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V rw_ = c_.get(k_hooks).get(k_randomWeather); const V open_ = js::objKeys(rw_.get(k_of)).filter([&](const V& id2_, const V&) -> bool { return ((!id2_.eq(self.get(k_weather).oget(k_id)) && self.get(k_data).get(k_weather).has(id2_)) && !Battle_weatherBlocked(self, {id2_}).b()); });
  if (!js::truthy(open_.len())) { return V(); }
  const V id_ = open_.at(f_randInt({self.get(k_rng), V(0.0), V((open_.len() - 1.0))}));
  Battle_startWeather(self, {id_, rw_.get(k_turns), rw_.get(k_of).at(id_).replaceAll(s_name, c_.get(k_name))}); return V();
}

V Battle_castDelayed(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V cd_ = c_.get(k_hooks).get(k_castsDelayed);
  for (js::Iter it1(Battle_foeSide(self, {c_}).get(k_active), js::Iter::Entries); it1.next();) { const V slot_ = it1.at(0); const V f_ = it1.at(1);
    if (((!f_.b() || f_.get(k_fainted).b()) || js::optB(cd_.get(k_notTypes), [&](const V& o2) { return o2.some([&](const V& t_, const V&) -> bool { return f_.get(k_types).includes(t_); }); }))) { continue; }
    if (self.get(k_futureAttacks).some([&](const V& x_, const V&) -> bool { return (((x_.get(k_auto).b() && x_.get(k_moveId).eq(cd_.get(k_move))) && x_.get(k_side).eq(f_.get(k_side))) && x_.get(k_slot).eq(slot_)); })) { continue; }
    self.get(k_futureAttacks).push({V::rec().p(k_side, f_.get(k_side)).p(k_slot, slot_).p(k_user, c_).p(k_moveId, cd_.get(k_move)).p(k_type, GameData_getMove(self.get(k_data), {cd_.get(k_move)}).get(k_type)).p(k_turns, cd_.get(k_turns)).p(k_auto, V(true))});
    Battle_msg(self, {cd_.get(k_message).nn(s_name_sent_an_attack_at_foe_into_).replaceAll(s_name, c_.get(k_name)).replaceAll(s_foe, f_.get(k_name))});
    return V();
  } return V();
}

V Battle_catchTailwind(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V tw_ = c_.get(k_hooks).get(k_onAllyTailwind);
  if (tw_.oget(k_stats).b()) { Battle_boost(self, {c_, tw_.get(k_stats)}); }
  if (tw_.oget(k_volatile).b()) { Battle_addVolatile(self, {c_, c_, tw_.get(k_volatile)}); } return V();
}

V Battle_traceFoe(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (Battle_heldOf(self, {c_}).oget(k_abilityShield).b()) { return V(); }
  std::function<V(const Args&)> traceable_; traceable_ = [&](const Args& a) -> V { const V& id_ = a[0]; const V a_ = self.get(k_data).get(k_abilities).mGet(id_);
    return V((!!a_.b() && (!a_.get(k_hooks).oget(k_cantBeCopied).b() || !!a_.get(k_hooks).get(k_traceable).b()))); return V(); };
  const V foes_ = Battle_foeSide(self, {c_}).get(k_active).filter([&](const V& f_, const V&) -> bool { return ((!!f_.b() && !f_.get(k_fainted).b()) && traceable_({f_.get(k_ability)}).b()); });
  if (!js::truthy(foes_.len())) { return V(); }
  const V foe_ = ((foes_.len() == 1.0) ? foes_.at(0.0) : foes_.at(f_randInt({self.get(k_rng), V(0.0), V((foes_.len() - 1.0))})));
  Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " traced ", foe_.get(k_name), "'s ", Battle_abilityName(self, {foe_}), "!"})});
  Battle_changeAbility(self, {c_, foe_.get(k_ability)});
  Battle_runSwitchInAbility(self, {c_}); return V();
}

V Battle_seekTraces(const V& self, const Args& a) {
  for (js::Iter it1(Battle_allActive(self, {})); it1.next();) { const V c_ = it1.value();
    if (((!c_.get(k_fainted).b() && c_.get(k_hooks).get(k_onSwitchIn).oget(k_trace).b()) && !self.get(k_arriving).includes(c_))) { Battle_traceFoe(self, {c_}); }
  } return V();
}

V Battle_copyBoostVolatiles(const V& self, const Args& a) {
  const V& from_ = a[0]; const V& to_ = a[1];
  const auto goes_ = [&](const Args& a) -> bool { const V& v_ = a[0]; return !!self.get(k_data).get(k_volatiles).mGet(v_).oget(k_copiedWithBoosts).b(); };
  for (js::Iter it1(V::arr().spread(to_.get(k_volatiles))); it1.next();) { const V v_ = it1.at(0);
    if (goes_({v_})) {
      to_.get(k_volatiles).del(v_);
      to_.get(k_volatileSource).del(v_);
      to_.get(k_critTyped).del(v_);
    }
  }
  for (js::Iter it2(from_.get(k_volatiles)); it2.next();) { const V v_ = it2.at(0);
    if (goes_({v_})) {
      const V d_ = self.get(k_data).get(k_volatiles).mGet(v_).get(k_duration);
      to_.get(k_volatiles).mSet(v_, (d_.isNum() ? d_ : V(-1.0)));
      if (from_.get(k_critTyped).has(v_)) { to_.get(k_critTyped).add1(v_); }
    }
  } return V();
}

V Battle_transformInto(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& t_ = a[1]; const V prefix_ = a[2].isUndef() ? s_ : a[2];
  if ((((((((c_.eq(t_) || c_.get(k_transformed).b()) || t_.get(k_transformed).b()) || t_.get(k_ref).get(k_shadow).b()) || (t_.get(k_substituteHp).n() > 0.0)) || t_.get(k_fainted).b()) || c_.get(k_illusionOf).b()) || t_.get(k_illusionOf).b())) { return V(false); }
  if ((c_.get(k_terastallized).is(s_Stellar) || (t_.get(k_species).get(k_tera).b() && (c_.get(k_terastallized).b() || t_.get(k_terastallized).b())))) { return V(false); }
  const V hp_ = c_.get(k_stats).get(k_hp); const V before_ = c_.get(k_ability);
  c_.put(k_preTransformForm, c_.get(k_formId));
  c_.put(k_formId, t_.get(k_formId));
  c_.put(k_stats, V::rec().spread(t_.get(k_stats)).p(k_hp, hp_));
  c_.put(k_rawStatsChanged, V(true));
  c_.put(k_typeOverride, V::arr().spread(t_.get(k_ownTypes)));
  c_.put(k_addedType, t_.get(k_addedType));
  c_.put(k_weatherTyped, V(false));
  Battle_changeAbility(self, {c_, t_.get(k_ability)});
  c_.put(k_boosts, V::rec().spread(t_.get(k_boosts)));
  c_.put(k_timesHit, t_.get(k_timesHit));
  Battle_copyBoostVolatiles(self, {t_, c_});
  BattleCreature_restoreMimicked(c_, {});
  c_.put(k_savedMoves, c_.get(k_ref).get(k_moves));
  c_.get(k_ref).put(k_moves, t_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { return V::rec().p(k_id, m_.get(k_id)).p(k_pp, V(js::minOf({5.0, GameData_getMove(self.get(k_data), {m_.get(k_id)}).get(k_pp).n()}))).p(k_maxPp, V(js::minOf({5.0, GameData_getMove(self.get(k_data), {m_.get(k_id)}).get(k_pp).n()}))); }));
  c_.put(k_transformed, V(true));
  Battle_msg(self, {js::cat({prefix_, c_.get(k_name), " transformed into ", t_.get(k_species).get(k_name), "!"})});
  if (!c_.get(k_ability).eq(before_)) { Battle_runSwitchInAbility(self, {c_}); }
  return V(true); return V();
}

V Battle_setRandomType(const V& self, const Args& a) {
  const V& c_ = a[0]; const V tagged_ = a[1].isUndef() ? V(true) : a[1];
  const V pool_ = self.get(k_data).get(k_typechart).get(k_types);
  if (((c_.get(k_typesSettled).b() || c_.get(k_fainted).b()) || !js::truthy(pool_.len()))) {
    if (!tagged_.b()) { Battle_fail(self, {}); }
    return V();
  }
  const V t_ = pool_.at(f_randInt({self.get(k_rng), V(0.0), V((pool_.len() - 1.0))}));
  BattleCreature_setTypes(c_, {V::arr({t_})});
  Battle_msg(self, {js::cat({(tagged_.b() ? js::cat({"[", Battle_abilityName(self, {c_}), "] "}) : s_), c_.get(k_name), " became the ", t_, " type!"})}); return V();
}

V Battle_holdAltMode(const V& self, const Args& a) {
  const V& c_ = a[0];
  if ((c_.get(k_fainted).b() || c_.get(k_terastallized).b())) { return V(); }
  c_.put(k_altMode, V(true));
  const V mf_ = (c_.get(k_hooks).get(k_altModeForm).b() ? BattleCreature_resolveForm(c_, {c_.get(k_hooks).get(k_altModeForm)}) : V::null());
  if (((mf_.b() && !mf_.eq(c_.get(k_formId))) && !c_.get(k_megaEvolved).b())) { BattleCreature_changeForm(c_, {mf_, V(false)}); } return V();
}

V Battle_bounceBoost(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V ob_ = c_.get(k_hooks).get(k_onBounce);
  if ((!ob_.b() || Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_reflectsStatusMoves).b()); })}).b())) { return V(); }
  if (ob_.get(k_message).b()) { Battle_msg(self, {ob_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
  Battle_boost(self, {c_, ob_.get(k_stats)}); return V();
}

V Battle_swapMoves(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& swap_ = a[1];
  for (js::Iter it1(c_.get(k_ref).get(k_moves), js::Iter::Entries); it1.next();) { const V i_ = it1.at(0); const V slot_ = it1.at(1);
    const V to_ = js::opt(swap_, [&](const V& o3) { return o3.at(slot_.get(k_id)); });
    if ((!to_.b() || !self.get(k_data).get(k_moves).has(to_))) { continue; }
    c_.get(k_mimicked).push({V::rec().p(k_index, i_).p(k_slot, slot_).p(k_keepPp, V(true))});
    c_.get(k_ref).get(k_moves).putAt(i_, V::rec().spread(slot_).p(k_id, to_));
  } return V();
}

V Battle_applyEntryForms(const V& self, const Args& a) {
  const V& c_ = a[0];
  for (js::Iter it1(V::arr({V::fn([=](const Args& a) -> V {  return Battle_heldOf(self, {c_}).oget(k_entryForm); }), V::fn([=](const Args& a) -> V {  return c_.get(k_hooks).get(k_entryForm); })})); it1.next();) { const V pick_ = it1.value();
    const V ef_ = pick_({});
    if (((!ef_.b() || c_.get(k_megaEvolved).b()) || c_.get(k_transformed).b())) { continue; }
    const V id_ = BattleCreature_resolveForm(c_, {ef_.get(k_form)});
    if (!id_.b()) { continue; }
    const bool changed_ = !id_.eq(c_.get(k_formId));
    if (changed_) { BattleCreature_settleForm(c_, {id_, V(!!ef_.get(k_adoptAbility).b())}); }
    Battle_swapMoves(self, {c_, ef_.get(k_moveSwap)});
    if (((changed_ && ef_.get(k_message).b()) && !c_.get(k_entryFormAnnounced).b())) {
      c_.put(k_entryFormAnnounced, V(true));
      Battle_msg(self, {ef_.get(k_message).replaceAll(s_name, c_.get(k_name))});
    }
  } return V();
}

V Battle_gulpForm(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (((!c_.get(k_hooks).get(k_gulpMissile).b() || c_.get(k_megaEvolved).b()) || c_.get(k_fainted).b())) { return V(); }
  const V key_ = (c_.get(k_gulpCatch).b() ? c_.get(k_gulpCatch).get(k_form) : s_base);
  const V id_ = (key_.b() ? BattleCreature_resolveForm(c_, {key_}) : V::null());
  if ((id_.b() && !id_.eq(c_.get(k_formId)))) { BattleCreature_changeForm(c_, {id_, V(false)}); } return V();
}

V Battle_decoyForm(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V dc_ = c_.get(k_hooks).get(k_decoy);
  if (((!dc_.oget(k_brokenForm).b() || c_.get(k_megaEvolved).b()) || c_.get(k_fainted).b())) { return V(); }
  const V id_ = BattleCreature_resolveForm(c_, {(c_.get(k_decoyUsed).b() ? dc_.get(k_brokenForm) : s_base)});
  if ((id_.b() && !id_.eq(c_.get(k_formId)))) { BattleCreature_changeForm(c_, {id_, V(false)}); } return V();
}

V Battle_restoreDecoy(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V dc_ = c_.get(k_hooks).get(k_decoy);
  if (((((!dc_.oget(k_restoreInWeather).b() || !c_.get(k_decoyUsed).b()) || c_.get(k_fainted).b()) || !Battle_get_activeWeather(self).b()) || !dc_.get(k_restoreInWeather).includes(Battle_get_activeWeather(self).get(k_id)))) { return V(); }
  c_.put(k_decoyUsed, V(false));
  Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {c_}), "] ", c_.get(k_name), " restored its ", Battle_abilityName(self, {c_}), "!"})});
  Battle_decoyForm(self, {c_}); return V();
}

V Battle_oozeHurts(const V& self, const Args& a) {
  const V& drainer_ = a[0]; const V& c_ = a[1]; const V& amount_ = a[2];
  Battle_msg(self, {js::cat({drainer_.get(k_name), " sucked up the liquid ooze!"})});
  Battle_applyDamage(self, {drainer_, V(js::maxOf({1.0, std::floor((amount_.n() * (c_.get(k_hooks).get(k_drainHurts).isNum() ? c_.get(k_hooks).get(k_drainHurts).n() : 1.0)))})), V::rec().p(k_indirect, V(true))}); return V();
}

V Battle_takeGulpCatch(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V g_ = user_.get(k_hooks).get(k_gulpMissile);
  if (((!g_.b() || user_.get(k_gulpCatch).b()) || !g_.get(k_moves).includes(move_.get(k_id)))) { return V(); }
  const V pick_ = g_.get(k_catches).find([&](const V& x_, const V&) -> bool { return (x_.get(k_minHpPercent).isUndef() || (user_.get(k_hp).n() > (user_.get(k_maxHp).n() * x_.get(k_minHpPercent).n()))); });
  if (!pick_.b()) { return V(); }
  user_.put(k_gulpCatch, pick_);
  if (pick_.get(k_catchMessage).b()) { Battle_msg(self, {pick_.get(k_catchMessage).replaceAll(s_name, user_.get(k_name))}); }
  Battle_gulpForm(self, {user_}); return V();
}

V Battle_spitGulpCatch(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1];
  const V g_ = target_.get(k_gulpCatch);
  if ((((!g_.b() || user_.get(k_fainted).b()) || !user_.get(k_isActive).b()) || target_.get(k_locked).oget(k_invulnerable).b())) { return V(); }
  target_.put(k_gulpCatch, V::null());
  Battle_gulpForm(self, {target_});
  const double pct_ = js::NN{g_.get(k_damagePercent).n(), (g_.get(k_damageType).b() ? Battle_effectiveness(self, {g_.get(k_damageType), user_}).n() : 1.0)}.mul();
  if ((!user_.get(k_hooks).get(k_magicGuard).b() && (pct_ > 0.0))) {
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {target_}), "] ", user_.get(k_name), " was hurt!"})});
    Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * pct_))})), V::rec().p(k_indirect, V(true))});
  }
  if (user_.get(k_fainted).b()) { return V(); }
  if (g_.get(k_stats).b()) { Battle_boost(self, {user_, g_.get(k_stats), target_}); }
  if ((((g_.get(k_status).b() && !user_.get(k_status).b()) && !Battle_statusShield(self, {user_, g_.get(k_status), target_}).b()) && !Battle_statusImmune(self, {user_, g_.get(k_status), target_}).b())) { Battle_inflictStatus(self, {user_, g_.get(k_status), target_}); } return V();
}

V Battle_takeHitType(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& type_ = a[1];
  if ((((((!target_.get(k_hooks).get(k_becomeHitType).b() || target_.get(k_fainted).b()) || target_.get(k_typesSettled).b()) || type_.is(s__3)) || type_.is(s_Stellar)) || target_.get(k_types).includes(type_))) { return V(); }
  BattleCreature_setTypes(target_, {V::arr({type_})});
  Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {target_}), "] ", target_.get(k_name), " became the ", type_, " type!"})}); return V();
}

V Battle_moody(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V keys_ = V::arr({s_atk, s_def, s_spa, s_spd, s_spe});
  const V ups_ = keys_.filter([&](const V& k_, const V&) -> bool { return (c_.get(k_boosts).at(k_).n() < 6.0); });
  const V up_ = (js::truthy(ups_.len()) ? ups_.at(f_randInt({self.get(k_rng), V(0.0), V((ups_.len() - 1.0))})) : V::null());
  const V downs_ = keys_.filter([&](const V& k_, const V&) -> bool { return (!k_.eq(up_) && (c_.get(k_boosts).at(k_).n() > -6.0)); });
  const V down_ = (js::truthy(downs_.len()) ? downs_.at(f_randInt({self.get(k_rng), V(0.0), V((downs_.len() - 1.0))})) : V::null());
  const V st_ = V::rec();
  if (up_.b()) { st_.putAt(up_, V(2.0)); }
  if (down_.b()) { st_.putAt(down_, V(-1.0)); }
  if ((up_.b() || down_.b())) { Battle_boost(self, {c_, st_}); } return V();
}
}  // namespace gen
}  // namespace ashveil
