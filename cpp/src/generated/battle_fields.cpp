// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_queueStageEvent(const V& self, const Args& a) {
  const V& k_ = a[0];
  if (!self.get(k_stageEventQueue).includes(k_)) { self.get(k_stageEventQueue).push({k_}); } return V();
}

V Battle_flushStageEvents(const V& self, const Args& a) {
  const V q_ = self.get(k_stageEventQueue);
  self.put(k_stageEventQueue, V::arr({}));
  for (js::Iter it1(q_); it1.next();) { const V k_ = it1.value();
    for (js::Iter it2(V::arr().spread(Battle_fieldParts(self, {}))); it2.next();) { const V p_ = it2.value();
      const V tr2_ = p_.get(k_mods).get(k_stageEvents).oat(k_);
      if ((tr2_.b() && !Battle_stageTarget(self, {tr2_}).isNull())) {
        Battle_runTransition(self, {tr2_, p_});
        break;
      }
    }
  } return V();
}

V Battle_terrainUp(const V& self, const Args& a) {
  const V& ids_ = a[0];
  const V sup_ = Battle_suppressedParts(self, {});
  return V((((!!self.get(k_terrain).b() && !js::truthy(double(js::i32(sup_.n()) & js::i32(1.0)))) && ids_.includes(self.get(k_terrain).get(k_id))) || ((!!self.get(k_overlay).b() && !js::truthy(double(js::i32(sup_.n()) & js::i32(2.0)))) && ids_.includes(self.get(k_overlay).get(k_id))))); return V();
}

V Battle_turnsFor(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& turns_ = a[1]; const V& source_ = a[2]; const V& def_ = a[3];
  return turns_.nnV([&] { return (source_.b() ? Battle_heldOf(self, {source_}).oget(k_extendsTurns).oat(id_) : V()); }).nn(def_); return V();
}

V Battle_fieldHeld(const V& self, const Args& a) {
  const V& id_ = a[0];
  const V base_ = self.get(k_data).get(k_items).mGet(id_).oget(k_held);
  const V parts_ = Battle_fieldParts(self, {});
  if (!parts_.some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_itemOverrides).oat(id_).b(); })) { return base_; }
  const V key_ = js::cat({Battle_partsKey(self, {}), "|", id_});
  V h_ = self.get(k_fieldHeldCache).mGet(key_);
  if (!h_.b()) {
    h_ = V::rec().spread(base_.nnV([&] { return V::rec(); }));
    for (js::Iter it1(parts_); it1.next();) { const V p_ = it1.value();
      js::assign(h_, {p_.get(k_mods).get(k_itemOverrides).oat(id_).nnV([&] { return V::rec(); })});
    }
    self.get(k_fieldHeldCache).mSet(key_, h_);
  }
  return h_; return V();
}

V Battle_fieldHooks(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& role_ = a[1]; const V& c_ = a[2];
  const V parts_ = Battle_fieldParts(self, {});
  const V extra_ = role_.oget(k_hooks);
  if ((!extra_.b() && !js::truthy(parts_.len()))) { return V(); }
  V ih_; V ihKey_ = s_;
  if (c_.oget(k_item).b()) { { double j_ = 0.0; for (; (j_ < parts_.len()); j_++) {
        const V p_ = parts_.at(j_);
        const V i_ = js::opt(p_.get(k_mods).get(k_itemHooks), [&](const V& o2) { return o2.findIndex([&](const V& e_, const V&) -> bool { return (e_.get(k_items).includes(c_.get(k_item)) && (!e_.get(k_species).b() || e_.get(k_species).includes(c_.get(k_rootId)))); }); }).nn(V(-1.0));
        if ((i_.n() >= 0.0)) {
          ih_ = p_.get(k_mods).get(k_itemHooks).at(i_).get(k_hooks);
          ihKey_ = js::cat({"|", j_, "#", i_});
          break;
        }
      } } }
  if (((!extra_.b() && !ih_.b()) && !parts_.some([&](const V& p_, const V&) -> bool { return (p_.get(k_mods).get(k_abilityOverrides).b() && p_.get(k_mods).get(k_abilityOverrides).hasKey(id_)); }))) { return V(); }
  const V key_ = js::cat({Battle_partsKey(self, {}), "|", id_, "|", (extra_.b() ? role_.get(k_id) : s_), ihKey_});
  V h_ = self.get(k_fieldHooksCache).mGet(key_);
  if (!h_.b()) {
    h_ = V::rec().spread(self.get(k_data).get(k_abilities).mGet(id_).oget(k_hooks).nnV([&] { return V::rec(); }));
    for (js::Iter it3(parts_); it3.next();) { const V p_ = it3.value();
      const V o_ = p_.get(k_mods).get(k_abilityOverrides);
      if ((!o_.b() || !o_.hasKey(id_))) { continue; }
      if (o_.at(id_).isNull()) { h_ = V::rec(); } else { js::assign(h_, {o_.at(id_)}); }
    }
    if (extra_.b()) { h_ = f_joinHooks({h_, extra_}); }
    if (ih_.b()) { js::assign(h_, {ih_}); }
    self.get(k_fieldHooksCache).mSet(key_, h_);
  }
  return h_; return V();
}

V Battle_fieldRoles(const V& self, const Args& a) {
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    if (p_.get(k_mods).get(k_roles).oget(k_length).b()) { return p_.get(k_mods).get(k_roles); }
  }
  return V(); return V();
}

V Battle_roleOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (!self.get(k_started).b()) { return V::null(); }
  const V roles_ = Battle_fieldRoles(self, {});
  if (!roles_.b()) { return V::null(); }
  if (!self.get(k_roleCache).oget(k_roles).eq(roles_)) { self.put(k_roleCache, V::rec().p(k_roles, roles_).p(k_by, self.get(k_sides).mapV([&](const V& sd_, const V&) -> V { return sd_.get(k_teams).mapV([&](const V& __, const V& t_) -> V { return Battle_assignRoles(self, {sd_.get(k_party).filter([&](const V& o_, const V&) -> bool { return o_.get(k_team).eq(t_); }), roles_}); }); }))); }
  return self.get(k_roleCache).get(k_by).at(c_.get(k_side)).at(c_.get(k_team)).mGet(c_).nn(V::null()); return V();
}

V Battle_assignRoles(const V& self, const Args& a) {
  const V& party_ = a[0]; const V& roles_ = a[1];
  const V out_ = V::map();
  for (js::Iter it1(roles_); it1.next();) { const V r_ = it1.value();
    for (js::Iter it2(r_.get(k_match)); it2.next();) { const V m_ = it2.value();
      const V hits_ = party_.filter([&](const V& c_, const V&) -> bool { return (!out_.has(c_) && Battle_roleMatch(self, {c_, m_, party_}).b()); });
      for (js::Iter it3((r_.get(k_single).b() ? hits_.slice(0.0, 1.0) : hits_)); it3.next();) { const V c_ = it3.value();
        out_.mSet(c_, r_);
      }
      if ((r_.get(k_single).b() && js::truthy(hits_.len()))) { break; }
    }
  }
  return out_; return V();
}

V Battle_roleMatch(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& m_ = a[1]; const V& party_ = a[2];
  if ((m_.get(k_lastSlot).b() && !c_.eq(party_.at((party_.len() - 1.0))))) { return V(false); }
  if ((m_.get(k_lead).b() && !c_.get(k_startedActive).b())) { return V(false); }
  if ((m_.get(k_abilities).b() && !m_.get(k_abilities).includes(c_.get(k_ability)))) { return V(false); }
  if ((m_.get(k_items).b() && !(c_.get(k_item).b() && m_.get(k_items).includes(c_.get(k_item))))) { return V(false); }
  if (m_.get(k_lowestMaxHp).b()) {
    V low_ = party_.at(0.0);
    for (js::Iter it1(party_); it1.next();) { const V o_ = it1.value();
      if ((o_.get(k_maxHp).n() < low_.get(k_maxHp).n())) { low_ = o_; }
    }
    if (!low_.eq(c_)) { return V(false); }
  }
  if ((m_.get(k_highestStat).b() && !m_.get(k_highestStat).includes(Battle_highestStat(self, {c_})))) { return V(false); }
  return V(true); return V();
}

V Battle_noteMatchups(const V& self, const Args& a) {
  const V foes_ = self.get(k_sides).at(1.0).get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.get(k_fainted).b()); });
  for (js::Iter it1(self.get(k_sides).at(0.0).get(k_active)); it1.next();) { const V c_ = it1.value();
    if ((c_.b() && !c_.get(k_fainted).b())) { for (js::Iter it2(foes_); it2.next();) { const V f_ = it2.value();
        f_.get(k_facedBy).add1(c_.get(k_partyIndex));
      } }
  } return V();
}

V Battle_setWeather(const V& self, const Args& a) {
  V id_ = a[0]; const V& turns_ = a[1]; const V& source_ = a[2];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    id_ = p_.get(k_mods).get(k_weatherReplacements).oat(id_).nnV([&] { return id_; });
  }
  const V def_ = self.get(k_data).get(k_weather).mGet(id_);
  if (!def_.b()) { return V(); }
  const V cur_ = (self.get(k_weather).b() ? self.get(k_data).get(k_weather).mGet(self.get(k_weather).get(k_id)) : V());
  const auto no_ = [&](const Args& a) -> V { const V& text_ = a[0]; if ((source_.b() && source_.eq(self.get(k_currentMoveUser)))) { Battle_fail(self, {text_}); } else { Battle_msg(self, {text_}); } return V(); };
  if ((cur_.oget(k_primal).b() && !def_.get(k_primal).b())) {
    no_({cur_.get(k_blockMessage).nn(s_But_it_failed)});
    return V();
  }
  if (((cur_.oget(k_primal).b() || source_.b()) && cur_.oget(k_id).eq(id_))) { return V(); }
  if (Battle_weatherBlocked(self, {id_}).b()) {
    no_({Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_blockedWeatherMessage).b(); }).oget(k_mods).oget(k_blockedWeatherMessage).nnV([&] { return js::cat({"The ", def_.get(k_name), " couldn't start here!"}); })});
    return V();
  }
  V fieldTurns_;
  for (js::Iter it2(Battle_fieldParts(self, {})); it2.next();) { const V p_ = it2.value();
    fieldTurns_ = p_.get(k_mods).get(k_weatherTurns).oat(id_).nnV([&] { return fieldTurns_; });
  }
  Battle_startWeather(self, {id_, turns_.nnV([&] { return Battle_randomTurns(self, {s_weather}); }).nnV([&] { return (source_.b() ? Battle_heldOf(self, {source_}).oget(k_extendsTurns).oat(id_) : V()); }).nnV([&] { return fieldTurns_; }).nnV([&] { return def_.get(k_defaultTurns); }), js::cat({def_.get(k_name), " began."})}); return V();
}

V Battle_startWeather(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& turns_ = a[1]; const V& message_ = a[2];
  const V prev_ = self.get(k_weather).oget(k_id);
  self.put(k_weather, V::rec().p(k_id, id_).p(k_turns, turns_));
  Battle_msg(self, {message_});
  Battle_syncWeatherTypes(self, {});
  for (js::Iter it1(Battle_bySpeed(self, {})); it1.next();) { const V c_ = it1.value();
    Battle_restoreDecoy(self, {c_});
  }
  if (prev_.b()) { Battle_weatherSwapField(self, {prev_, id_}); } return V();
}

V Battle_weatherSwapField(const V& self, const Args& a) {
  const V& prev_ = a[0]; const V& now_ = a[1];
  const V rule_ = self.get(k_data).get(k_weatherSwapFields).find([&](const V& p3, const V&) -> bool { const V t4 = p3.get(k_between); const V a_ = t4.at(0.0); const V b_ = t4.at(1.0); return ((a_.includes(prev_) && b_.includes(now_)) || (b_.includes(prev_) && a_.includes(now_))); });
  if ((!rule_.b() || !self.get(k_weather).b())) { return V(); }
  const V turns_ = ((self.get(k_weather).get(k_turns).n() > 0.0) ? self.get(k_weather).get(k_turns) : V(-1.0));
  const V on_ = (self.get(k_overlay).oget(k_id).eq(rule_.get(k_field)) ? self.get(k_overlay) : (self.get(k_terrain).oget(k_id).eq(rule_.get(k_field)) ? self.get(k_terrain) : V::null()));
  if (on_.b()) {
    on_.put(k_turns, turns_);
    if (rule_.get(k_refreshMessage).b()) { Battle_msg(self, {rule_.get(k_refreshMessage)}); }
    return V();
  }
  if (rule_.get(k_message).b()) { Battle_msg(self, {rule_.get(k_message)}); }
  Battle_setTerrain(self, {rule_.get(k_field), turns_}); return V();
}

V Battle_setTerrain(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& turns_ = a[1]; const V& source_ = a[2]; const V force_ = a[3].isUndef() ? V(false) : a[3]; const V replace_ = a[4].isUndef() ? V(false) : a[4];
  const V def_ = self.get(k_data).get(k_terrains).mGet(id_);
  if (!def_.b()) { return V(false); }
  const V cur_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  if ((!force_.b() && Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_blocksFields).b(); }))) {
    Battle_msg(self, {Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_blockedFieldMessage).b(); }).oget(k_mods).oget(k_blockedFieldMessage).nnV([&] { return js::cat({"The ", cur_.oget(k_name).nn(s_field_2), " can't be changed!"}); })});
    return V(false);
  }
  const V t_ = Battle_turnsFor(self, {id_, turns_, source_, def_.get(k_defaultTurns).orV([&] { return V(-1.0); })});
  self.get(k_fieldMoveCache).clear();
  if (((((!replace_.b() && def_.get(k_overlayable).b()) && cur_.b()) && !cur_.get(k_overlayable).b()) && !cur_.get(k_id).eq(id_))) {
    if (js::optB(cur_.get(k_blocksOverlays), [&](const V& o1) { return o1.includes(id_); })) {
      Battle_msg(self, {cur_.get(k_blockedOverlayMessage).nnV([&] { return js::cat({"The ", cur_.get(k_name), " kept the ", def_.get(k_name), " away!"}); })});
      return V(false);
    }
    self.put(k_overlay, V::rec().p(k_id, id_).p(k_turns, (turns_.isUndef() ? Battle_randomTurns(self, {s_overlay}) : V()).nnV([&] { return ((turns_.isUndef() && !(source_.b() && Battle_heldOf(self, {source_}).oget(k_extendsTurns).oat(id_).b())) ? cur_.get(k_overlayTurns).oat(id_) : V()); }).nn(t_)));
    Battle_msg(self, {js::cat({def_.get(k_name), " spread across the battlefield."})});
    Battle_endBlockedWeather(self, {});
    Battle_syncWeatherTypes(self, {});
    return V(true);
  }
  if (((((!replace_.eqB(true) && self.get(k_terrain).b()) && (self.get(k_terrain).get(k_turns).n() <= 0.0)) && (t_.n() > 0.0)) && !self.get(k_terrain).get(k_id).eq(id_))) { self.get(k_fieldLayers).push({self.get(k_terrain)}); }
  const V prev_ = self.get(k_terrain);
  self.put(k_terrain, Battle_newTerrainState(self, {id_, t_}));
  if ((def_.get(k_remembersBelow).b() && prev_.b())) { self.get(k_terrain).put(k_below, (prev_.get(k_id).eq(id_) ? prev_.get(k_below) : prev_.get(k_id))); }
  Battle_fieldChanged(self, {});
  if ((self.get(k_overlay).b() && (js::optB(def_.get(k_blocksOverlays), [&](const V& o2) { return o2.includes(self.get(k_overlay).get(k_id)); }) || def_.get(k_overlayable).b()))) { self.put(k_overlay, V::null()); }
  for (js::Iter it3(def_.get(k_freezesOnArrival).nnV([&] { return V::arr({}); })); it3.next();) { const V fid_ = it3.value();
    if (self.get(k_pseudo).has(fid_)) { self.get(k_pseudo).mSet(fid_, V(-1.0)); }
    if (self.get(k_overlay).oget(k_id).eq(fid_)) { self.get(k_overlay).put(k_turns, V(-1.0)); }
  }
  Battle_msg(self, {js::cat({def_.get(k_name), " spread across the battlefield."})});
  const V ph_ = Battle_currentPhase(self, {});
  if (ph_.b()) { Battle_msg(self, {ph_.get(k_message).nnV([&] { return js::cat({ph_.get(k_name), " began."}); })}); }
  Battle_endBlockedWeather(self, {});
  Battle_syncWeatherTypes(self, {});
  Battle_introduceField(self, {});
  return V(true); return V();
}

V Battle_newTerrainState(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& turns_ = a[1];
  const V def_ = self.get(k_data).get(k_terrains).mGet(id_);
  if (!def_.oget(k_phases).oget(k_length).b()) { return V::rec().p(k_id, id_).p(k_turns, turns_); }
  const double i_ = js::maxOf({0.0, js::minOf({(def_.get(k_phases).len() - 1.0), js::nnN(def_.get(k_startStage), 0.0)})});
  return V::rec().p(k_id, id_).p(k_turns, turns_).p(k_phase, V(i_)).p(k_phaseLeft, def_.get(k_phases).at(i_).get(k_turns)); return V();
}

V Battle_currentPhase(const V& self, const Args& a) {
  const V def_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  return js::opt(def_.oget(k_phases), [&](const V& o1) { return o1.at(self.get(k_terrain).get(k_phase).nn(V(-1.0))); }).nn(V::null()); return V();
}

V Battle_fieldParts(const V& self, const Args& a) {
  const V t_ = self.get(k_terrain); const V ph_ = t_.oget(k_phase); const V o_ = self.get(k_overlay); const V c_ = self.get(k_partsCache); const V sup_ = Battle_suppressedParts(self, {});
  if (((((c_.b() && c_.get(k_t).eq(t_)) && c_.get(k_ph).eq(ph_)) && c_.get(k_o).eq(o_)) && c_.get(k_sup).eq(sup_))) { return c_.get(k_parts); }
  const V parts_ = Battle_buildFieldParts(self, {sup_});
  self.put(k_partsCache, V::rec().p(k_t, t_).p(k_ph, ph_).p(k_o, o_).p(k_sup, sup_).p(k_parts, parts_));
  return parts_; return V();
}

V Battle_partsFor(const V& self, const Args& a) {
  const V& user_ = a[0];
  const V parts_ = Battle_fieldParts(self, {}); const V lent_ = Battle_actsIn(self, {user_, s_terrain}); const V def_ = ((lent_.b() && !Battle_fieldIs(self, {V::arr({lent_})}).b()) ? self.get(k_data).get(k_terrains).mGet(lent_) : V());
  return (def_.b() ? V::arr().spread(parts_).a(V::rec().p(k_mods, def_.get(k_overlay).nn(def_)).p(k_field, def_).p(k_grounded, V(!!def_.get(k_groundedAttackerOnly).b())).p(k_isOverlay, V(true))) : parts_); return V();
}

V Battle_suppressedParts(const V& self, const Args& a) {
  if (!self.get(k_pseudo).get(k_size).b()) { return V(0.0); }
  const auto off_ = [&](const Args& a) -> bool { const V& id_ = a[0]; return (!!id_.b() && !!js::optB(self.get(k_data).get(k_terrains).mGet(id_).oget(k_suppressedByPseudo), [&](const V& o4) { return o4.some([&](const V& p_, const V&) -> bool { return self.get(k_pseudo).has(p_); }); })); };
  return V(double(js::i32((off_({self.get(k_terrain).oget(k_id)}) ? 1.0 : 0.0)) | js::i32((off_({self.get(k_overlay).oget(k_id)}) ? 2.0 : 0.0)))); return V();
}

V Battle_partsKey(const V& self, const Args& a) {
  const V s_ = Battle_suppressedParts(self, {});
  return js::cat({self.get(k_terrain).oget(k_id), "|", self.get(k_terrain).oget(k_phase), "|", self.get(k_overlay).oget(k_id), (s_.b() ? js::cat({"|s", s_}) : s_), (self.get(k_terrain).oget(k_below).b() ? js::cat({"|b", self.get(k_terrain).get(k_below)}) : s_)}); return V();
}

V Battle_buildFieldParts(const V& self, const Args& a) {
  const V& sup_ = a[0];
  const V out_ = V::arr({});
  const V def_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  if ((def_.b() && !js::truthy(double(js::i32(sup_.n()) & js::i32(1.0))))) {
    out_.push({V::rec().p(k_mods, def_).p(k_field, def_).p(k_grounded, V(!!def_.get(k_groundedAttackerOnly).b())).p(k_isOverlay, V(false))});
    const V ph_ = Battle_currentPhase(self, {});
    if (ph_.b()) { out_.push({V::rec().p(k_mods, ph_).p(k_field, def_).p(k_grounded, V(!!def_.get(k_groundedAttackerOnly).b())).p(k_isOverlay, V(false))}); }
  }
  const V ov_ = self.get(k_overlay).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_overlay).get(k_id)); });
  if ((ov_.b() && !js::truthy(double(js::i32(sup_.n()) & js::i32(2.0))))) { out_.push({V::rec().p(k_mods, ov_.get(k_overlay).nn(ov_)).p(k_field, ov_).p(k_grounded, V(!!ov_.get(k_groundedAttackerOnly).b())).p(k_isOverlay, V(true))}); }
  return out_; return V();
}

V Battle_fieldMods(const V& self, const Args& a) {
  const V parts_ = Battle_fieldParts(self, {}).mapV([&](const V& p_, const V&) -> V { return p_.get(k_mods); });
  return V::rec().p(k_typeMultipliers, parts_.mapV([&](const V& p_, const V&) -> V { return p_.get(k_typeMultipliers).nnV([&] { return V::rec(); }); })).p(k_statModifiers, parts_.flatMap([&](const V& p_, const V&) -> V { return p_.get(k_statModifiers).nnV([&] { return V::arr({}); }); })).p(k_moveTransforms, parts_.flatMap([&](const V& p_, const V&) -> V { return p_.get(k_moveTransforms).nnV([&] { return V::arr({}); }); })).p(k_endOfTurn, parts_.flatMap([&](const V& p_, const V&) -> V { return p_.get(k_endOfTurn).nnV([&] { return V::arr({}); }); })).p(k_accuracyMultiplier, parts_.reduce([&](const V& m_, const V& p_, const V&) -> V { return V((m_.n() * js::nnN(p_.get(k_accuracyMultiplier), 1.0))); }, V(1.0))); return V();
}

V Battle_fieldIs(const V& self, const Args& a) {
  const V& ids_ = a[0];
  return V(((!!self.get(k_terrain).b() && ids_.includes(self.get(k_terrain).get(k_id))) || (!!self.get(k_overlay).b() && ids_.includes(self.get(k_overlay).get(k_id))))); return V();
}

V Battle_topFieldId(const V& self, const Args& a) {
  return self.get(k_overlay).oget(k_id).nnV([&] { return self.get(k_terrain).oget(k_id); }).nn(V::null()); return V();
}

V Battle_creatureOk(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& f_ = a[1];
  if (!f_.b()) { return V(true); }
  if ((f_.get(k_types).b() && !f_.get(k_types).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }))) { return V(false); }
  if ((f_.get(k_notTypes).b() && f_.get(k_notTypes).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }))) { return V(false); }
  if ((!f_.get(k_grounded).isUndef() && !Battle_isGrounded(self, {c_}).andV([&] { return V(!(f_.get(k_grounded).b() && Battle_hiddenIn(self, {c_}).b())); }).eq(f_.get(k_grounded)))) { return V(false); }
  if ((f_.get(k_exemptAbilities).b() && f_.get(k_exemptAbilities).includes(c_.get(k_ability)))) { return V(false); }
  if ((f_.get(k_abilities).b() && !f_.get(k_abilities).includes(c_.get(k_ability)))) { return V(false); }
  if ((f_.get(k_statuses).b() && !(c_.get(k_status).b() && f_.get(k_statuses).includes(c_.get(k_status))))) { return V(false); }
  if ((f_.get(k_noStatus).b() && c_.get(k_status).b())) { return V(false); }
  if ((!f_.get(k_hpAtMost).isUndef() && (c_.get(k_hp).n() > (c_.get(k_maxHp).n() * f_.get(k_hpAtMost).n())))) { return V(false); }
  if ((f_.get(k_volatiles).b() && !f_.get(k_volatiles).some([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }))) { return V(false); }
  if ((f_.get(k_exemptVolatiles).b() && f_.get(k_exemptVolatiles).some([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }))) { return V(false); }
  if ((f_.get(k_items).b() && !(c_.get(k_item).b() && f_.get(k_items).includes(c_.get(k_item))))) { return V(false); }
  if ((((f_.get(k_exemptItems).b() && c_.get(k_item).b()) && f_.get(k_exemptItems).includes(c_.get(k_item))) && (!self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_crest).b() || c_.get(k_crest).b()))) { return V(false); }
  if ((f_.get(k_boosted).b() && !(c_.get(k_boosts).at(f_.get(k_boosted)).n() > 0.0))) { return V(false); }
  if ((f_.get(k_weather).b() && !(Battle_get_activeWeather(self).b() && f_.get(k_weather).includes(Battle_get_activeWeather(self).get(k_id))))) { return V(false); }
  if ((f_.get(k_exemptSideAbilities).b() && self.get(k_sides).at(c_.get(k_side)).get(k_active).some([&](const V& a_, const V&) -> bool { return ((a_.b() && !a_.get(k_fainted).b()) && f_.get(k_exemptSideAbilities).includes(a_.get(k_ability))); }))) { return V(false); }
  if ((f_.get(k_exemptFieldAbilities).b() && Battle_allActive(self, {}).some([&](const V& a_, const V&) -> bool { return (!a_.get(k_fainted).b() && f_.get(k_exemptFieldAbilities).includes(a_.get(k_ability))); }))) { return V(false); }
  if (((f_.get(k_notWeather).b() && Battle_get_activeWeather(self).b()) && f_.get(k_notWeather).includes(Battle_get_activeWeather(self).get(k_id)))) { return V(false); }
  if ((!f_.get(k_fullHp).isUndef() && !f_.get(k_fullHp).eqB((c_.get(k_hp).n() >= c_.get(k_maxHp).n())))) { return V(false); }
  if (((f_.get(k_notInvulnerable).b() && c_.get(k_locked).oget(k_kind).is(s_charge)) && c_.get(k_locked).get(k_invulnerable).b())) { return V(false); }
  return V(true); return V();
}

V Battle_fieldFilterOk(const V& self, const Args& a) {
  const V& f_ = a[0]; const V& user_ = a[1]; const V& target_ = a[2]; const V& move_ = a[3]; const V& type_ = a[4];
  if ((f_.get(k_moveIds).b() && !f_.get(k_moveIds).includes(move_.get(k_id)))) { return V(false); }
  if ((f_.get(k_exceptMoveIds).b() && f_.get(k_exceptMoveIds).includes(move_.get(k_id)))) { return V(false); }
  if (!Battle_moveMatches(self, {f_, move_, type_}).b()) { return V(false); }
  if ((f_.get(k_notFlags).b() && f_.get(k_notFlags).some([&](const V& x_, const V&) -> bool { return move_.get(k_flags).includes(x_); }))) { return V(false); }
  if ((f_.get(k_notTypes).b() && f_.get(k_notTypes).includes(type_))) { return V(false); }
  if ((f_.get(k_noContact).b() && move_.get(k_flags).includes(s_contact))) { return V(false); }
  if ((f_.get(k_priority).is(s_positive) && !(move_.get(k_priority).n() > 0.0))) { return V(false); }
  if ((f_.get(k_priority).is(s_negative) && !(move_.get(k_priority).n() < 0.0))) { return V(false); }
  if ((f_.get(k_weather).b() && !(Battle_get_activeWeather(self).b() && f_.get(k_weather).includes(Battle_get_activeWeather(self).get(k_id))))) { return V(false); }
  if (((f_.get(k_noWeather).b() && Battle_get_activeWeather(self).b()) && !js::optB(f_.get(k_noWeatherExcept), [&](const V& o1) { return o1.includes(Battle_get_activeWeather(self).get(k_id)); }))) { return V(false); }
  if ((f_.get(k_below).b() && !(self.get(k_terrain).oget(k_below).b() && f_.get(k_below).includes(self.get(k_terrain).get(k_below))))) { return V(false); }
  if (((f_.get(k_notBelow).b() && self.get(k_terrain).oget(k_below).b()) && f_.get(k_notBelow).includes(self.get(k_terrain).get(k_below)))) { return V(false); }
  if ((f_.get(k_user).b() && !(user_.b() && Battle_creatureOk(self, {user_, f_.get(k_user)}).b()))) { return V(false); }
  if ((f_.get(k_target).b() && !(target_.b() && Battle_creatureOk(self, {target_, f_.get(k_target)}).b()))) { return V(false); }
  return V(true); return V();
}

V Battle_typeCell(const V& self, const Args& a) {
  const V& atk_ = a[0]; const V& def_ = a[1]; const V upright_ = a[2].isUndef() ? V(false) : a[2];
  V e_ = self.get(k_data).get(k_typechart).get(k_chart).at(atk_).oat(def_).nn(V(1.0));
  bool inverse_ = false;
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V v_ = p_.get(k_mods).get(k_typeChart_2).oat(atk_).oat(def_);
    if (!v_.isUndef()) { e_ = v_; }
    if (p_.get(k_mods).get(k_inverse).b()) { inverse_ = true; }
  }
  if ((inverse_ && !upright_.b())) { e_ = ((e_.n() < 1.0) ? V(2.0) : ((e_.n() > 1.0) ? V(0.5) : V(1.0))); }
  return e_; return V();
}

V Battle_naturalType(const V& self, const Args& a) {
  const V parts_ = Battle_fieldParts(self, {});
  { double i_ = (parts_.len() - 1.0); for (; (i_ >= 0.0); i_--) {
      const V p_ = parts_.at(i_);
      const V t2_ = p_.get(k_mods).get(k_naturalType).nnV([&] { return (p_.get(k_isOverlay).b() ? p_.get(k_field).get(k_naturalType) : V()); });
      if (t2_.b()) { return Battle_cycleResolve(self, {t2_}); }
    } }
  const V t_ = parts_.at(0.0).oget(k_field).oget(k_naturalType);
  return (t_.b() ? Battle_cycleResolve(self, {t_}) : V::null()); return V();
}

V Battle_cycleResolve(const V& self, const Args& a) {
  const V& t_ = a[0];
  if (!t_.is(s_cycle)) { return t_; }
  const V parts_ = Battle_fieldParts(self, {});
  { double i_ = (parts_.len() - 1.0); for (; (i_ >= 0.0); i_--) {
      const V list_ = parts_.at(i_).get(k_mods).get(k_cycleTypes).nnV([&] { return (parts_.at(i_).get(k_isOverlay).b() ? parts_.at(i_).get(k_field).get(k_cycleTypes) : V()); });
      if (list_.oget(k_length).b()) {
        self.put(k_cycleUsed, V(true));
        return list_.at(std::fmod(self.get(k_fieldCycle).n(), list_.len()));
      }
    } }
  return V::null(); return V();
}

V Battle_topFieldValue(const V& self, const Args& a) {
  const V& key_ = a[0];
  const V parts_ = Battle_fieldParts(self, {});
  { double i_ = (parts_.len() - 1.0); for (; (i_ >= 0.0); i_--) {
      const V p_ = parts_.at(i_);
      const V v_ = p_.get(k_mods).at(key_).nnV([&] { return (p_.get(k_isOverlay).b() ? p_.get(k_field).at(key_) : V()); });
      if (!v_.isUndef()) { return v_; }
    } }
  return V(); return V();
}

V Battle_naturePowerMove(const V& self, const Args& a) {
  const V& move_ = a[0];
  const V id_ = Battle_topFieldValue(self, {s_naturePower}).nnV([&] { return move_.get(k_naturePower); });
  return Battle_fieldMove(self, {GameData_getMove(self.get(k_data), {(self.get(k_data).get(k_moves).has(id_) ? id_ : move_.get(k_naturePower))})}); return V();
}

V Battle_fieldMove(const V& self, const Args& a) {
  const V& move_ = a[0];
  const V parts_ = Battle_fieldParts(self, {});
  const V secret_ = (move_.get(k_secretPower).b() ? Battle_topFieldValue(self, {s_secretPower}) : V());
  if (secret_.b()) {
    const V key_ = js::cat({Battle_partsKey(self, {}), "|", move_.get(k_id), "|secret"});
    V m_ = self.get(k_fieldMoveCache).mGet(key_);
    if (!m_.b()) {
      m_ = V::rec().spread(Battle_fieldMoveNoSecret(self, {move_, parts_})).p(k_onHitEffects, V::arr({secret_}));
      self.get(k_fieldMoveCache).mSet(key_, m_);
    }
    return m_;
  }
  return Battle_fieldMoveNoSecret(self, {move_, parts_}); return V();
}

V Battle_fieldMoveNoSecret(const V& self, const Args& a) {
  const V& move_ = a[0]; const V& parts_ = a[1];
  const auto patched_ = [&](const Args& a) -> V { const V& p_ = a[0]; return js::opt(p_.get(k_mods).get(k_movePatches), [&](const V& o2) { return o2.some([&](const V& x_, const V&) -> bool { return Battle_fieldFilterOk(self, {x_, V(), V(), move_, move_.get(k_type)}).b(); }); }); };
  if (!parts_.some([&](const V& p_, const V&) -> bool { return (js::opt(p_.get(k_mods).get(k_moveOverrides), [&](const V& o3) { return o3.at(move_.get(k_id)); }).b() || patched_({p_}).b()); })) { return move_; }
  const V key_ = js::cat({Battle_partsKey(self, {}), "|", move_.get(k_id)});
  V m_ = self.get(k_fieldMoveCache).mGet(key_);
  if (!m_.b()) {
    m_ = V::rec().spread(move_);
    for (js::Iter it4(parts_); it4.next();) { const V p_ = it4.value();
      const V o_ = js::opt(p_.get(k_mods).get(k_moveOverrides), [&](const V& o6) { return o6.at(move_.get(k_id)); });
      if (o_.b()) {
        const V _m_ = o_.get(k_message); const V rest_ = js::without(o_, {k_message});
        js::assign(m_, {rest_});
      }
    }
    for (js::Iter it7(parts_); it7.next();) { const V p_ = it7.value();
      for (js::Iter it8(p_.get(k_mods).get(k_movePatches).nnV([&] { return V::arr({}); })); it8.next();) { const V x_ = it8.value();
        if (!Battle_fieldFilterOk(self, {x_, V(), V(), move_, move_.get(k_type)}).b()) { continue; }
        if (x_.get(k_patch).b()) { js::assign(m_, {x_.get(k_patch)}); }
        if (x_.get(k_addEffects).b()) { m_.put(k_onHitEffects, V::arr().spread(m_.get(k_onHitEffects)).spread(x_.get(k_addEffects))); }
      }
    }
    self.get(k_fieldMoveCache).mSet(key_, m_);
  }
  return m_; return V();
}

V Battle_runTransition(const V& self, const Args& a) {
  const V& tr2_ = a[0]; const V& from_ = a[1]; const V& user_ = a[2]; const V quiet_ = a[3].isUndef() ? V(false) : a[3];
  if ((tr2_.get(k_message).b() && !quiet_.b())) { Battle_msg(self, {(user_.b() ? tr2_.get(k_message).replaceAll(s_name, user_.get(k_name)) : tr2_.get(k_message))}); }
  if (tr2_.get(k_counter).b()) { self.get(k_fieldCounters).del(tr2_.get(k_counter)); }
  if (tr2_.get(k_to).isUndef()) {
    const V st_ = Battle_stageTarget(self, {tr2_});
    if (!st_.isNull()) {
      const V ph_ = self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)).get(k_phases).at(st_);
      self.get(k_terrain).put(k_phase, st_);
      self.get(k_terrain).put(k_phaseLeft, ph_.get(k_turns));
      self.get(k_fieldMoveCache).clear();
      if (ph_.get(k_message).b()) { Battle_msg(self, {ph_.get(k_message)}); }
    }
  } else if (tr2_.get(k_to).isNull()) {
    if (from_.get(k_isOverlay).b()) {
      Battle_msg(self, {js::cat({"The ", from_.get(k_field).get(k_name), " disappeared."})});
      self.put(k_overlay, V::null());
      self.get(k_fieldMoveCache).clear();
    } else if (self.get(k_terrain).b()) { Battle_endField(self, {}); }
  } else {
    const V below_ = self.get(k_terrain).oget(k_below);
    const V to_ = ((below_.b() && js::optB(tr2_.get(k_toBelow), [&](const V& o2) { return o2.includes(below_); })) ? below_ : tr2_.get(k_to));
    Battle_setTerrain(self, {to_, ((tr2_.get(k_keepTurns).b() && self.get(k_terrain).b()) ? self.get(k_terrain).get(k_turns) : tr2_.get(k_turns)), user_, V(true), V(true)});
  }
  if (tr2_.get(k_rule).b()) {
    const V order_ = Battle_allActive(self, {}).sort([&](const V& a_, const V& b_) -> double { return js::NN{Battle_speed(self, {b_}).n(), Battle_speed(self, {a_}).n()}.sub(); });
    for (js::Iter it3((tr2_.get(k_rule).isArr() ? tr2_.get(k_rule) : V::arr({tr2_.get(k_rule)}))); it3.next();) { const V r_ = it3.value();
      Battle_applyFieldRule(self, {r_, from_.get(k_field).get(k_name), order_});
    }
  } return V();
}

V Battle_rollFieldPower(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    for (js::Iter it2(p_.get(k_mods).get(k_randomPower).nnV([&] { return V::arr({}); })); it2.next();) { const V r_ = it2.value();
      if (!Battle_fieldFilterOk(self, {r_, user_, V(), move_, type_}).b()) { continue; }
      V roll_ = V((std::floor(js::NN{self.get(k_rng).get(k_next)({}).n(), r_.get(k_sides).n()}.mul()) + 1.0));
      if ((r_.get(k_rollUp).b() && Battle_creatureOk(self, {user_, V::rec().p(k_abilities, r_.get(k_rollUp).get(k_abilities))}).b())) { roll_ = ((roll_.n() < r_.get(k_rollUp).get(k_below).n()) ? r_.get(k_rollUp).get(k_low) : r_.get(k_rollUp).get(k_high)); }
      const V total_ = roll_.add((r_.get(k_addBoost).b() ? user_.get(k_boosts).at(r_.get(k_addBoost)) : V(0.0)));
      const V tier_ = r_.get(k_tiers).find([&](const V& t_, const V&) -> bool { return (t_.get(k_min).isUndef() || (total_.n() >= t_.get(k_min).n())); });
      if (r_.get(k_message).b()) { Battle_msg(self, {r_.get(k_message)}); }
      if (tier_.oget(k_message).b()) { Battle_msg(self, {tier_.get(k_message)}); }
      self.put(k_powerRoll, V::rec().p(k_user, user_).p(k_moveId, move_.get(k_id)).p(k_multiplier, tier_.oget(k_multiplier).nn(V(1.0))));
      return V();
    }
  } return V();
}

V Battle_stageTarget(const V& self, const Args& a) {
  const V& tr2_ = a[0];
  if ((tr2_.get(k_stage).isUndef() && tr2_.get(k_toStage).isUndef())) { return V::null(); }
  const V n_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)).oget(k_phases).oget(k_length); }).orV([&] { return V(0.0); });
  if (!n_.b()) { return V::null(); }
  const V cur_ = self.get(k_terrain).get(k_phase).nn(V(0.0));
  const double next_ = js::maxOf({0.0, js::minOf({(n_.n() - 1.0), js::nnN(tr2_.get(k_toStage), [&] { return cur_.add(tr2_.get(k_stage)).n(); })})});
  return (cur_.eqN(next_) ? V::null() : V(next_)); return V();
}

V Battle_fieldSwitchIn(const V& self, const Args& a) {
  const V& c_ = a[0];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V tr2_ = js::opt(p_.get(k_mods).get(k_switchInChanges), [&](const V& o3) { return o3.find([&](const V& t_, const V&) -> bool { return ((!t_.get(k_creature).b() || Battle_creatureOk(self, {c_, t_.get(k_creature)}).b()) && (!t_.get(k_to).isUndef() || !Battle_stageTarget(self, {t_}).isNull())); }); });
    if (tr2_.b()) {
      Battle_runTransition(self, {V::rec().spread(tr2_).p(k_message, js::opt(tr2_.get(k_message), [&](const V& o4) { return o4.replaceAll(s_ability, Battle_abilityName(self, {c_})); })), p_, c_});
      return V();
    }
  } return V();
}

V Battle_runPendingFieldChanges(const V& self, const Args& a) {
  Battle_flushStageEvents(self, {});
  const V list_ = self.get(k_pendingFieldChanges);
  self.put(k_pendingFieldChanges, V::arr({}));
  for (js::Iter it1(list_); it1.next();) { const V t2 = it1.value(); const V tr2_ = t2.get(k_tr); const V from_ = t2.get(k_from);
    Battle_runTransition(self, {tr2_, from_, V(), V(true)});
  } return V();
}

V Battle_pseudoTransition(const V& self, const Args& a) {
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V tr2_ = js::opt(p_.get(k_mods).get(k_pseudoTransitions), [&](const V& o3) { return o3.find([&](const V& x_, const V&) -> bool { return x_.get(k_pseudo).some([&](const V& id_, const V&) -> bool { return self.get(k_pseudo).has(id_); }); }); });
    if (tr2_.b()) {
      Battle_runTransition(self, {tr2_, p_});
      return V();
    }
  } return V();
}

V Battle_weatherTransition(const V& self, const Args& a) {
  const V w_ = Battle_get_activeWeather(self).oget(k_id);
  const V rv_ = self.get(k_weatherRevert);
  if ((rv_.b() && !self.get(k_terrain).oget(k_id).eq(rv_.get(k_field)))) { self.put(k_weatherRevert, V::null()); } else if ((rv_.b() && !(w_.b() && rv_.get(k_weather).includes(w_)))) {
    self.put(k_weatherRevert, V::null());
    Battle_msg(self, {rv_.get(k_message)});
    Battle_setTerrain(self, {rv_.get(k_to), self.get(k_terrain).get(k_turns), V(), V(true), V(true)});
    if (!w_.b()) { self.put(k_weatherAge, V::null()); }
    return V();
  }
  if (!w_.b()) {
    self.put(k_weatherAge, V::null());
    return V();
  }
  self.put(k_weatherAge, (self.get(k_weatherAge).oget(k_id).eq(w_) ? V::rec().p(k_id, w_).p(k_turns, self.get(k_weatherAge).get(k_turns).add(V(1.0))) : V::rec().p(k_id, w_).p(k_turns, V(1.0))));
  const V age_ = self.get(k_weatherAge).get(k_turns);
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V tr2_ = js::opt(p_.get(k_mods).get(k_weatherTransitions), [&](const V& o3) { return o3.find([&](const V& x_, const V&) -> bool { return (x_.get(k_weather).includes(w_) && (age_.n() >= js::nnN(x_.get(k_afterTurns), 0.0))); }); });
    if (tr2_.b()) {
      Battle_runTransition(self, {tr2_, p_});
      if ((((tr2_.get(k_revertMessage).b() && tr2_.get(k_to).b()) && !p_.get(k_isOverlay).b()) && self.get(k_terrain).oget(k_id).eq(tr2_.get(k_to)))) { self.put(k_weatherRevert, V::rec().p(k_field, tr2_.get(k_to)).p(k_to, p_.get(k_field).get(k_id)).p(k_weather, tr2_.get(k_weather)).p(k_message, tr2_.get(k_revertMessage))); }
      return V();
    }
  } return V();
}

V Battle_rollIndex(const V& self, const Args& a) {
  const V& cycle_ = a[0]; const V& n_ = a[1];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V fx_ = p_.get(k_mods).get(k_rollFixedBy);
    if (((fx_.b() && fx_.get(k_cycle).eq(cycle_)) && self.get(k_overlay).oget(k_id).eq(fx_.get(k_overlay)))) { return V(std::fmod(fx_.get(k_index).n(), n_.n())); }
  }
  return V(std::fmod(js::nnN(self.get(k_fieldRolls).mGet(cycle_), 0.0), n_.n())); return V();
}

V Battle_powerModNow(const V& self, const Args& a) {
  const V& pm_ = a[0];
  if ((!pm_.get(k_cycle).b() || !pm_.get(k_cycleMultipliers).oget(k_length).b())) { return pm_; }
  const V i_ = Battle_rollIndex(self, {pm_.get(k_cycle), V(pm_.get(k_cycleMultipliers).len())});
  return V::rec().p(k_multiplier, pm_.get(k_cycleMultipliers).at(i_)).p(k_message, pm_.get(k_cycleMessages).oat(i_).nnV([&] { return pm_.get(k_message); })); return V();
}

V Battle_overlayPmMuted(const V& self, const Args& a) {
  const V& p_ = a[0]; const V& pm_ = a[1];
  if (((!p_.get(k_isOverlay).b() || !pm_.get(k_types).b()) || !self.get(k_terrain).b())) { return V(false); }
  const V muted_ = js::opt(self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)).oget(k_mutedOverlayTypes), [&](const V& o2) { return o2.at(p_.get(k_field).get(k_id)); });
  return V((!!muted_.b() && pm_.get(k_types).some([&](const V& t_, const V&) -> bool { return muted_.includes(t_); }))); return V();
}

V Battle_fieldPowerMessages(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& type_ = a[3];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V pm_ = p_.get(k_mods).get(k_powerMods).nnV([&] { return V::arr({}); }).find([&](const V& x_, const V&) -> bool { return ((Battle_powerModNow(self, {x_}).get(k_message).b() && !Battle_overlayPmMuted(self, {p_, x_}).b()) && Battle_fieldFilterOk(self, {x_, user_, target_, move_, type_}).b()); });
    if (pm_.b()) { Battle_msg(self, {Battle_powerModNow(self, {pm_}).get(k_message).replaceAll(s_name, user_.get(k_name)).replaceAll(s_target_2, target_.get(k_name)).replaceAll(s_field, p_.get(k_field).get(k_name))}); } else {
      const V bm_ = p_.get(k_mods).get(k_powerMods).nnV([&] { return V::arr({}); }).find([&](const V& x_, const V&) -> bool { return (((x_.get(k_blockedMessage).b() && x_.get(k_noWeather).b()) && !Battle_fieldFilterOk(self, {x_, user_, target_, move_, type_}).b()) && Battle_fieldFilterOk(self, {V::rec().spread(x_).p(k_noWeather, V(false)), user_, target_, move_, type_}).b()); });
      if (bm_.b()) { Battle_msg(self, {bm_.get(k_blockedMessage)}); }
    }
  } return V();
}

V Battle_fieldTransition(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    for (js::Iter it2(p_.get(k_mods).get(k_transitions).nnV([&] { return V::arr({}); })); it2.next();) { const V t_ = it2.value();
      if (!Battle_fieldFilterOk(self, {t_, user_, V(), move_, type_}).b()) { continue; }
      if ((t_.get(k_counter).b() && (self.get(k_fieldCounters).mGet(t_.get(k_counter)).nn(V(0.0)).add(t_.get(k_add).nn(V(1.0))).n() < js::nnN(t_.get(k_needs), 1.0)))) { continue; }
      if (((!t_.get(k_stage).isUndef() || !t_.get(k_toStage).isUndef()) && Battle_stageTarget(self, {t_}).isNull())) { continue; }
      return V::rec().spread(t_).p(k_from, p_).p(k_src, t_);
    }
  }
  return V::null(); return V();
}

V Battle_clearOverlay(const V& self, const Args& a) {
  if (!self.get(k_overlay).b()) { return V(); }
  Battle_msg(self, {js::cat({"The ", self.get(k_data).get(k_terrains).mGet(self.get(k_overlay).get(k_id)).oget(k_name).nn(s_overlay), " was cleared away!"})});
  self.put(k_overlay, V::null());
  self.get(k_fieldMoveCache).clear(); return V();
}

V Battle_clearFieldNow(const V& self, const Args& a) {
  Battle_clearOverlay(self, {});
  const V ft_ = self.get(k_fieldTrigger); const V tr2_ = ft_.oget(k_transition);
  if ((!tr2_.b() || tr2_.get(k_delayed).b())) { return V(); }
  ft_.put(k_transition, V::null());
  Battle_runTransition(self, {tr2_, tr2_.get(k_from), ft_.get(k_user)}); return V();
}

V Battle_afterMoveField(const V& self, const Args& a) {
  const V& ft_ = a[0];
  const V stepped_ = V::set();
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    for (js::Iter it2(p_.get(k_mods).get(k_cycleSteps).nnV([&] { return V::arr({}); })); it2.next();) { const V st_ = it2.value();
      if ((stepped_.has(st_.get(k_cycle)) || !Battle_fieldFilterOk(self, {st_, ft_.get(k_user), V(), ft_.get(k_move), ft_.get(k_type)}).b())) { continue; }
      stepped_.add1(st_.get(k_cycle));
      self.get(k_fieldRolls).mSet(st_.get(k_cycle), self.get(k_fieldRolls).mGet(st_.get(k_cycle)).nn(V(0.0)).add(V(1.0)));
    }
  }
  if (ft_.get(k_move).get(k_clearsOverlay).eqB(true)) { Battle_clearOverlay(self, {}); }
  const V tr2_ = ft_.get(k_transition);
  if (!tr2_.b()) {
    const V seen_ = V::set();
    for (js::Iter it3(Battle_fieldParts(self, {})); it3.next();) { const V p_ = it3.value();
      for (js::Iter it4(p_.get(k_mods).get(k_transitions).nnV([&] { return V::arr({}); })); it4.next();) { const V t_ = it4.value();
        if (((!t_.get(k_counter).b() || seen_.has(t_.get(k_counter))) || !Battle_fieldFilterOk(self, {t_, ft_.get(k_user), V(), ft_.get(k_move), ft_.get(k_type)}).b())) { continue; }
        seen_.add1(t_.get(k_counter));
        self.get(k_fieldCounters).mSet(t_.get(k_counter), self.get(k_fieldCounters).mGet(t_.get(k_counter)).nn(V(0.0)).add(t_.get(k_add).nn(V(1.0))));
        if (t_.get(k_countMessage).b()) { Battle_msg(self, {t_.get(k_countMessage).replaceAll(s_name, ft_.get(k_user).get(k_name))}); }
      }
    }
  }
  if ((tr2_.b() && tr2_.get(k_delayed).b())) {
    if (tr2_.get(k_message).b()) { Battle_msg(self, {tr2_.get(k_message).replaceAll(s_name, ft_.get(k_user).get(k_name))}); }
    if (tr2_.get(k_counter).b()) { self.get(k_fieldCounters).del(tr2_.get(k_counter)); }
    if (!self.get(k_pendingFieldChanges).some([&](const V& x_, const V&) -> bool { return x_.get(k_tr).eq(tr2_.get(k_src)); })) { self.get(k_pendingFieldChanges).push({V::rec().p(k_tr, tr2_.get(k_src)).p(k_from, tr2_.get(k_from))}); }
    return V();
  }
  if (tr2_.b()) {
    Battle_runTransition(self, {tr2_, tr2_.get(k_from), ft_.get(k_user)});
    return V();
  }
  const V combo_ = self.get(k_data).get(k_fieldCombos).find([&](const V& c_, const V&) -> bool { return c_.get(k_moves).includes(ft_.get(k_move).get(k_id)); });
  if ((!combo_.b() || Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_blocksCombos).b(); }))) { return V(); }
  if ((((ft_.get(k_user).get(k_item).b() && js::optB(combo_.get(k_blockedByItems), [&](const V& o5) { return o5.includes(ft_.get(k_user).get(k_item)); })) && Battle_usableItem(self, {ft_.get(k_user)}).b()) || (self.get(k_terrain).b() && js::optB(combo_.get(k_notOver), [&](const V& o6) { return o6.includes(self.get(k_terrain).get(k_id)); })))) { return V(); }
  const V ext_ = js::opt(Battle_heldOf(self, {ft_.get(k_user)}).oget(k_extendsTurns), [&](const V& o8) { return o8.at(combo_.get(k_field)); });
  const V turns_ = ((!ext_.isUndef() && !combo_.get(k_extendedTurns).isUndef()) ? combo_.get(k_extendedTurns) : ext_).nnV([&] { return combo_.get(k_turns); }).nn(V(4.0));
  if ((combo_.get(k_moves).len() == 1.0)) {
    if (Battle_fieldIs(self, {V::arr({combo_.get(k_field)})}).b()) { return V(); }
    if (combo_.get(k_message).b()) { Battle_msg(self, {combo_.get(k_message)}); }
    Battle_setTerrain(self, {combo_.get(k_field), turns_, ft_.get(k_user)});
    return V();
  }
  if ((self.get(k_terrain).oget(k_id).eq(combo_.get(k_field)) && (self.get(k_terrain).get(k_turns).n() > 0.0))) {
    self.get(k_terrain).put(k_turns, turns_);
    if (combo_.get(k_refreshMessage).b()) { Battle_msg(self, {combo_.get(k_refreshMessage)}); }
    return V();
  }
  const V other_ = (combo_.get(k_moves).at(0.0).eq(ft_.get(k_move).get(k_id)) ? combo_.get(k_moves).at(1.0) : combo_.get(k_moves).at(0.0));
  if (!self.get(k_comboMoves).has(other_)) {
    self.get(k_comboMoves).add1(ft_.get(k_move).get(k_id));
    if (combo_.get(k_firstMessage).b()) { Battle_msg(self, {combo_.get(k_firstMessage)}); }
    return V();
  }
  self.get(k_comboMoves).del(other_);
  if (combo_.get(k_message).b()) { Battle_msg(self, {combo_.get(k_message)}); }
  Battle_setTerrain(self, {combo_.get(k_field), turns_, ft_.get(k_user)}); return V();
}

V Battle_fieldRoll(const V& self, const Args& a) {
  const V& roll_ = a[0];
  V r_ = roll_;
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    if (p_.get(k_mods).get(k_damageRoll).b()) { r_ = (p_.get(k_mods).get(k_damageRoll).is(s_max) ? V(15.0) : V(0.0)); }
  }
  return r_; return V();
}

V Battle_activePseudo(const V& self, const Args& a) {
  const V ids_ = V::arr().spread(self.get(k_pseudo).keys());
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    for (js::Iter it2(p_.get(k_mods).get(k_pseudo).nnV([&] { return V::arr({}); })); it2.next();) { const V id_ = it2.value();
      if (!ids_.includes(id_)) { ids_.push({id_}); }
    }
  }
  return ids_; return V();
}

V Battle_weatherBlocked(const V& self, const Args& a) {
  const V& id_ = a[0];
  if (Battle_allActive(self, {}).some([&](const V& c_, const V&) -> bool { const V l_ = (c_.get(k_fainted).b() ? V() : c_.get(k_hooks).get(k_liftsWeatherBlock));
    return (l_.eqB(true) || !!js::optB(l_, [&](const V& o1) { return o1.includes(id_); })); return false; })) { return V(false); }
  return V(Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return ((p_.get(k_mods).get(k_blocksWeather).is(s_all) || js::optB(p_.get(k_mods).get(k_blocksWeather), [&](const V& o2) { return o2.includes(id_); })) || js::optB(p_.get(k_mods).get(k_endsWeather), [&](const V& o3) { return o3.includes(id_); })); })); return V();
}

V Battle_endBlockedWeather(const V& self, const Args& a) {
  if ((self.get(k_weather).b() && Battle_weatherBlocked(self, {self.get(k_weather).get(k_id)}).b())) {
    Battle_msg(self, {js::cat({"The ", self.get(k_data).get(k_weather).mGet(self.get(k_weather).get(k_id)).oget(k_name).nn(s_weather), " stopped."})});
    self.put(k_weather, V::null());
  } return V();
}

V Battle_fieldChanged(const V& self, const Args& a) {
  self.get(k_comboMoves).clear();
  self.get(k_fieldCounters).clear();
  self.put(k_pendingFieldChanges, V::arr({})); return V();
}

V Battle_endField(const V& self, const Args& a) {
  const V def_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  Battle_msg(self, {js::cat({def_.oget(k_name).nn(s_The_field), " faded."})});
  self.put(k_terrain, self.get(k_fieldLayers).pop().nn(V::null()));
  self.get(k_fieldMoveCache).clear();
  Battle_fieldChanged(self, {});
  const V back_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  if (back_.b()) {
    Battle_msg(self, {js::cat({"The ", back_.get(k_name), " returned."})});
    Battle_endBlockedWeather(self, {});
  } return V();
}

V Battle_applyFieldRule(const V& self, const Args& a) {
  const V& rule_ = a[0]; const V& fieldName_ = a[1]; const V& order_ = a[2];
  if ((rule_.get(k_weather).b() && !(Battle_get_activeWeather(self).b() && rule_.get(k_weather).includes(Battle_get_activeWeather(self).get(k_id))))) { return V(); }
  if ((rule_.get(k_whileAbilityActive).b() && !Battle_allActive(self, {}).some([&](const V& o_, const V&) -> bool { return ((!o_.get(k_fainted).b() && rule_.get(k_whileAbilityActive).includes(o_.get(k_ability))) && js::truthy(js::objKeys(o_.get(k_hooks)).len())); }))) { return V(); }
  const auto has_ = [=](const Args& a) -> bool { const V& c_ = a[0]; const V& ts_ = a[1]; return !!js::optB(ts_, [&](const V& o4) { return o4.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }); };
  if (rule_.get(k_clearHazards).b()) {
    if (!self.get(k_sides).some([&](const V& s_, const V&) -> bool { return (s_.get(k_hazards).get(k_size).n() > 0.0); })) { return V(); }
    for (js::Iter it5(self.get(k_sides)); it5.next();) { const V s_ = it5.value();
      s_.get(k_hazards).clear();
    }
  }
  const auto inReach_ = [&](const Args& a) -> V { const V& c_ = a[0]; const V at_ = Battle_hiddenIn(self, {c_});
    return V((!at_.b() || !!rule_.get(k_invulnerableMultipliers).oat(at_).b())); return V(); };
  const V covered_ = order_.filter([&](const V& c_, const V&) -> bool { return ((((!c_.get(k_fainted).b() && (!rule_.get(k_onlyTypes).b() || has_({c_, rule_.get(k_onlyTypes)}))) && (!rule_.get(k_groundedOnly).b() || (Battle_isGrounded(self, {c_}).b() && inReach_({c_}).b()))) && Battle_creatureOk(self, {c_, rule_.get(k_creature)}).b()) && ((!rule_.get(k_weakOnly).b() || !rule_.get(k_typeScaled).b()) || (Battle_effectiveness(self, {rule_.get(k_typeScaled), c_}).n() > 1.0))); });
  const bool each_ = !!js::optB(rule_.get(k_message), [&](const V& o6) { return o6.includes(s_name); });
  if (((rule_.get(k_message).b() && !each_) && js::truthy(covered_.len()))) { Battle_msg(self, {rule_.get(k_message)}); }
  for (js::Iter it9(covered_); it9.next();) { const V c_ = it9.value();
    if (c_.get(k_fainted).b()) { continue; }
    const V im_ = rule_.get(k_immune);
    if ((im_.b() && ((js::optB(im_.get(k_abilities), [&](const V& o10) { return o10.includes(c_.get(k_ability)); }) || js::optB(im_.get(k_volatiles), [&](const V& o11) { return o11.some([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }); })) || js::optB(im_.get(k_sideConditions), [&](const V& o12) { return o12.some([&](const V& s_, const V&) -> bool { return Battle_ownSide(self, {c_}).get(k_conditions).has(s_); }); })))) {
      if (im_.get(k_message).b()) { Battle_msg(self, {im_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
      continue;
    }
    bool said_ = false;
    const auto say_ = [&](const Args& a) -> V {  if ((each_ && !said_)) {
        said_ = true;
        Battle_msg(self, {rule_.get(k_message).replaceAll(s_name, c_.get(k_name))});
      } return V(); };
    if ((rule_.get(k_addVolatile).b() && !c_.get(k_volatiles).has(rule_.get(k_addVolatile)))) { Battle_addVolatile(self, {c_, c_, rule_.get(k_addVolatile)}); }
    const bool exempt_ = has_({c_, rule_.get(k_exemptTypes)});
    if ((rule_.get(k_damagePercent).b() && !exempt_)) {
      double pct_ = js::NN{js::NN{rule_.get(k_damagePercent).n(), (rule_.get(k_typeScaled).b() ? Battle_effectiveness(self, {rule_.get(k_typeScaled), c_}).n() : 1.0)}.mul(), js::nnN(js::opt(rule_.get(k_abilityMultipliers), [&](const V& o13) { return o13.at(c_.get(k_ability)); }), 1.0)}.mul();
      for (js::Iter it15(rule_.get(k_volatileMultipliers).nnV([&] { return V::rec(); }), js::Iter::Props); it15.next();) { const V v_ = it15.at(0); const V m_ = it15.at(1);
        if (c_.get(k_volatiles).has(v_)) { pct_ = pct_ * m_.n(); }
      }
      const V ivm_ = ((c_.get(k_locked).oget(k_kind).is(s_charge) && c_.get(k_locked).get(k_invulnerable).b()) ? js::opt(rule_.get(k_invulnerableMultipliers), [&](const V& o17) { return o17.at(c_.get(k_locked).get(k_invulnerable)); }) : V());
      if (ivm_.b()) { pct_ = pct_ * ivm_.get(k_multiplier).n(); }
      if ((pct_ > 0.0)) {
        if (ivm_.oget(k_message).b()) { Battle_msg(self, {ivm_.get(k_message).replaceAll(s_name, c_.get(k_name))}); } else if (each_) { say_({}); } else if (!rule_.get(k_message).b()) { Battle_msg(self, {js::cat({c_.get(k_name), " is hurt by the ", fieldName_, "!"})}); }
        double amt_ = js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * pct_))});
        if (((amt_ >= c_.get(k_hp).n()) && js::optB(rule_.get(k_survivors), [&](const V& o18) { return o18.some([&](const V& f_, const V&) -> bool { return Battle_creatureOk(self, {c_, f_}).b(); }); }))) {
          amt_ = (c_.get(k_hp).n() - 1.0);
          if ((amt_ <= 0.0)) { continue; }
        }
        Battle_applyDamage(self, {c_, V(amt_), V::rec().p(k_indirect, V(true))});
        if (c_.get(k_fainted).b()) { continue; }
      }
    }
    if (((rule_.get(k_healPercent).b() && (!rule_.get(k_healTypes).b() || has_({c_, rule_.get(k_healTypes)}))) && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) {
      Battle_heal(self, {c_, V((c_.get(k_maxHp).n() * rule_.get(k_healPercent).n()))});
      if (each_) { say_({}); } else { Battle_msg(self, {js::cat({c_.get(k_name), " was restored by the ", fieldName_, "."})}); }
    }
    if (rule_.get(k_clearAllBoosts).b()) {
      Battle_msg(self, {rule_.get(k_clearAllBoosts)});
      for (js::Iter it19(Battle_allActive(self, {})); it19.next();) { const V o_ = it19.value();
        for (js::Iter it20(js::objKeys(o_.get(k_boosts))); it20.next();) { const V k_ = it20.value();
          o_.get(k_boosts).putAt(k_, V(0.0));
        }
      }
    }
    if ((rule_.get(k_boosts).b() && !exempt_)) {
      say_({});
      self.put(k_boostMessages, (rule_.get(k_boostMessages).b() ? V::rec().p(k_c, c_).p(k_lines, rule_.get(k_boostMessages)) : V::null()));
      { const auto end21 = js::finally([&] {
          self.put(k_boostMessages, V::null());
        });
        Battle_boost(self, {c_, rule_.get(k_boosts)});
      }
    }
    if ((((rule_.get(k_status).b() && !exempt_) && !c_.get(k_status).b()) && f_chance({self.get(k_rng), V((js::nnN(rule_.get(k_statusChance), 100.0) / 100.0))}).b())) {
      say_({});
      Battle_inflictStatus(self, {c_, rule_.get(k_status)});
    }
    if (((rule_.get(k_cureStatuses).b() && c_.get(k_status).b()) && rule_.get(k_cureStatuses).includes(c_.get(k_status)))) {
      say_({});
      c_.put(k_status, V::null());
    }
    if (rule_.get(k_removeVolatiles).b()) {
      bool any_ = false;
      for (js::Iter it22(rule_.get(k_removeVolatiles)); it22.next();) { const V v_ = it22.value();
        any_ = (c_.get(k_volatiles).del(v_) || any_);
      }
      if (any_) { say_({}); }
    }
  } return V();
}

V Battle_setPseudo(const V& self, const Args& a) {
  const V& id_ = a[0]; const V& turns_ = a[1]; const V toggle_ = a[2].isUndef() ? V(true) : a[2]; const V allowRefresh_ = a[3].isUndef() ? V(true) : a[3]; const V& source_ = a[4];
  const V def_ = self.get(k_data).get(k_pseudo).mGet(id_);
  if (!def_.b()) { return V(); }
  if (((toggle_.b() && !def_.get(k_noToggle).b()) && self.get(k_pseudo).has(id_))) {
    self.get(k_pseudo).del(id_);
    Battle_msg(self, {js::cat({def_.get(k_name), " ended."})});
    return V();
  }
  if (((!allowRefresh_.b() || def_.get(k_noToggle).b()) && self.get(k_pseudo).has(id_))) {
    Battle_fail(self, {js::cat({def_.get(k_name), " is already in effect."})});
    return V();
  }
  V fieldTurns_;
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    fieldTurns_ = p_.get(k_mods).get(k_pseudoTurns).oat(id_).nnV([&] { return fieldTurns_; });
  }
  self.get(k_pseudo).mSet(id_, turns_.nnV([&] { return Battle_randomTurns(self, {id_}); }).nnV([&] { return (source_.b() ? Battle_heldOf(self, {source_}).oget(k_extendsTurns).oat(id_) : V()); }).nnV([&] { return fieldTurns_; }).nnV([&] { return def_.get(k_defaultTurns); }));
  Battle_msg(self, {js::cat({def_.get(k_name), " took effect."})});
  const V bd_ = def_.get(k_bringsDown);
  if (bd_.b()) { for (js::Iter it2(Battle_allActive(self, {})); it2.next();) { const V c_ = it2.value();
      if (c_.get(k_fainted).b()) { continue; }
      bool down_ = false;
      if (((c_.get(k_locked).oget(k_kind).is(s_charge) && c_.get(k_locked).get(k_invulnerable).b()) && js::optB(bd_.get(k_invulnerable), [&](const V& o3) { return o3.includes(c_.get(k_locked).get(k_invulnerable)); }))) {
        c_.put(k_locked, V::null());
        down_ = true;
      }
      if (down_) { Battle_cancelMove(self, {c_}); }
      if (c_.get(k_carriedBy).b()) {
        c_.put(k_carriedBy, V::null());
        down_ = true;
      }
      for (js::Iter it4(bd_.get(k_volatiles).nnV([&] { return V::arr({}); })); it4.next();) { const V v_ = it4.value();
        if (c_.get(k_volatiles).has(v_)) {
          c_.get(k_volatiles).del(v_);
          c_.get(k_volatileSource).del(v_);
          down_ = true;
        }
      }
      if (down_) { Battle_msg(self, {bd_.get(k_message).replaceAll(s_name, c_.get(k_name))}); }
    } } return V();
}

V Battle_randomTurns(const V& self, const Args& a) {
  const V& kind_ = a[0];
  const V rt_ = Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_randomTurns).b(); }).oget(k_mods).oget(k_randomTurns);
  if (!rt_.b()) { return V(); }
  const V on_ = (kind_.is(s_weather) ? rt_.get(k_weather) : (kind_.is(s_overlay) ? rt_.get(k_overlays) : js::opt(rt_.get(k_pseudo), [&](const V& o2) { return o2.includes(kind_); })));
  return (on_.b() ? f_randInt({self.get(k_rng), rt_.get(k_min), rt_.get(k_max)}) : V()); return V();
}

V Battle_swallowedHazard(const V& self, const Args& a) {
  const V& hz_ = a[0];
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V sw_ = p_.get(k_mods).get(k_swallowsHazards).oat(hz_);
    if (sw_.b()) { return sw_; }
  }
  return V(); return V();
}

V Battle_burstSwallowedHazards(const V& self, const Args& a) {
  const V& order_ = a[0];
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V side_ = it1.value();
    for (js::Iter it2(V::arr().spread(side_.get(k_hazards))); it2.next();) { const V hz_ = it2.at(0); const V layers_ = it2.at(1);
      const V sw_ = Battle_swallowedHazard(self, {hz_});
      if (!sw_.b()) { continue; }
      side_.get(k_hazards).del(hz_);
      if (sw_.get(k_burstMessage).b()) { Battle_msg(self, {sw_.get(k_burstMessage)}); }
      const V rule_ = sw_.get(k_byLayer).at((js::minOf({layers_.n(), sw_.get(k_byLayer).len()}) - 1.0));
      if (rule_.b()) { Battle_applyFieldRule(self, {rule_, (self.get(k_terrain).b() ? self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)).oget(k_name).nn(s_field_2) : s_field_2), order_.filter([&](const V& c_, const V&) -> bool { return c_.get(k_side).eqN(self.get(k_sides).indexOf(side_)); })}); }
    }
  } return V();
}

V Battle_petrifyDrain(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (((((!c_.get(k_status).is(s_ptr) || c_.get(k_fainted).b()) || self.get(k_moveKoed).b()) || c_.get(k_hooks).get(k_magicGuard).b()) || c_.get(k_hooks).get(k_unhinderedByStatus).b())) { return V(); }
  if (Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return (p_.get(k_mods).get(k_petrifyDrainExempt).b() && Battle_creatureOk(self, {c_, p_.get(k_mods).get(k_petrifyDrainExempt)}).b()); })) { return V(); }
  const double amt_ = js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() / 8.0))});
  Battle_msg(self, {js::cat({c_.get(k_name), "'s petrification drained its HP!"})});
  Battle_applyDamage(self, {c_, V(amt_), V::rec().p(k_indirect, V(true))});
  const V foe_ = Battle_foeSide(self, {c_}).get(k_active).find([&](const V& f_, const V&) -> bool { return (!!f_.b() && !f_.get(k_fainted).b()); });
  if ((!foe_.b() || (foe_.get(k_hp).n() >= foe_.get(k_maxHp).n()))) { return V(); }
  V mult_ = Battle_drainBoost(self, {foe_});
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    mult_ = V(mult_.n() * js::nnN(p_.get(k_mods).get(k_petrifyHealMultiplier), 1.0));
  }
  Battle_heal(self, {foe_, (mult_.eqN(1.0) ? V(amt_) : V(js::round((amt_ * mult_.n()))))}); return V();
}

V Battle_statusWaived(const V& self, const Args& a) {
  const V& v_ = a[0];
  return V(Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return !!js::optB(p_.get(k_mods).get(k_waivesStatusFor), [&](const V& o1) { return o1.includes(v_); }); })); return V();
}
}  // namespace gen
}  // namespace ashveil
