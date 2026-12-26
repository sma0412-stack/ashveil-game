// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V GameData_new(const Args& a) {
  static const js::Class cls{};
  const V self = V::obj(cls);
  self.put(k_species, V());
  self.put(k_moves, V());
  self.put(k_abilities, V());
  self.put(k_items, V());
  self.put(k_natures, V());
  self.put(k_trainers, V());
  self.put(k_bosses, V());
  self.put(k_quests, V());
  self.put(k_weather, V());
  self.put(k_terrains, V());
  self.put(k_hazards, V());
  self.put(k_pseudo, V());
  self.put(k_sideConditions, V());
  self.put(k_volatiles, V());
  self.put(k_fieldCombos, V());
  self.put(k_weatherSwapFields, V());
  self.put(k_maps, V());
  self.put(k_typechart, V());
  self.put(k_progression, V());
  self.put(k_world, V());
  const V& raw_ = a[0];
  self.put(k_species, f_indexById({raw_.get(k_species), s_species}));
  self.put(k_moves, f_indexById({raw_.get(k_moves), s_moves}));
  self.put(k_abilities, f_indexById({raw_.get(k_abilities), s_abilities}));
  self.put(k_items, f_indexById({raw_.get(k_items), s_items}));
  self.put(k_natures, f_indexById({raw_.get(k_natures), s_natures}));
  self.put(k_trainers, f_indexById({raw_.get(k_trainers), s_trainers}));
  self.put(k_bosses, f_indexById({raw_.get(k_bosses).oget(k_bosses).nnV([&] { return V::arr({}); }), s_bosses}));
  self.put(k_quests, V::arr().spread(f_indexById({raw_.get(k_quests).oget(k_quests).nnV([&] { return V::arr({}); }), s_quests}).values()));
  const V f_ = raw_.get(k_fields);
  self.put(k_weather, f_indexById({f_.get(k_weather).nnV([&] { return V::arr({}); }), s_fields_weather}));
  self.put(k_terrains, f_indexById({f_.get(k_terrains).nnV([&] { return V::arr({}); }), s_fields_terrains}));
  self.put(k_hazards, f_indexById({f_.get(k_hazards).nnV([&] { return V::arr({}); }), s_fields_hazards}));
  self.put(k_pseudo, f_indexById({f_.get(k_pseudo).nnV([&] { return V::arr({}); }), s_fields_pseudo}));
  self.put(k_sideConditions, f_indexById({f_.get(k_sideConditions).nnV([&] { return V::arr({}); }), s_fields_sideConditions}));
  self.put(k_volatiles, f_indexById({f_.get(k_volatiles).nnV([&] { return V::arr({}); }), s_fields_volatiles}));
  self.put(k_fieldCombos, f_.get(k_fieldCombos).nnV([&] { return V::arr({}); }));
  self.put(k_weatherSwapFields, f_.get(k_weatherSwapFields).nnV([&] { return V::arr({}); }));
  self.put(k_typechart, raw_.get(k_typechart));
  self.put(k_progression, raw_.get(k_progression));
  self.put(k_world, raw_.get(k_world));
  self.put(k_maps, f_indexById({self.get(k_world).get(k_maps), s_world_maps}));
  const V bare_ = V::arr().spread(self.get(k_species).values()).filter([&](const V& s_, const V&) -> bool { return (!s_.get(k_learnset).b() && !s_.get(k_baseSpecies).none()); });
  for (js::Iter it1(self.get(k_species), js::Iter::Values); it1.next();) { const V s_ = it1.value();
    s_.put(k_altForms, s_.get(k_altForms).nnV([&] { return V::arr({}); }).mapV([&](const V& x2, const V& i3) -> V { return js::toStr(x2); }));
    s_.put(k_abilities, s_.get(k_abilities).mapV([&](const V& x4, const V& i5) -> V { return js::toStr(x4); }));
    s_.put(k_learnset, s_.get(k_learnset).nnV([&] { return V::arr({}); }).mapV([&](const V& l_, const V&) -> V { return V::rec().p(k_level, l_.get(k_level)).p(k_move, js::toStr(l_.get(k_move))); }));
    if (s_.get(k_teachable).b()) {
      for (js::Iter it6(V::arr({s_machine, s_egg, s_tutor})); it6.next();) { const V k_ = it6.value();
        if (s_.get(k_teachable).at(k_).b()) { s_.get(k_teachable).putAt(k_, s_.get(k_teachable).at(k_).mapV([&](const V& x7, const V& i8) -> V { return js::toStr(x7); })); }
      }
    }
    s_.put(k_evolutions, s_.get(k_evolutions).nnV([&] { return V::arr({}); }).mapV([&](const V& e_, const V&) -> V { return V::rec().spread(e_).p(k_to, js::toStr(e_.get(k_to))).spread((!e_.get(k_item).none() ? V::rec().p(k_item, js::toStr(e_.get(k_item))) : V::rec())).spread((!e_.get(k_onEvolveMove).none() ? V::rec().p(k_onEvolveMove, js::toStr(e_.get(k_onEvolveMove))) : V::rec())); }));
    if (!s_.get(k_baseSpecies).none()) { s_.put(k_baseSpecies, js::toStr(s_.get(k_baseSpecies))); }
    if (!s_.get(k_hiddenAbility).none()) { s_.put(k_hiddenAbility, js::toStr(s_.get(k_hiddenAbility))); }
  }
  { double i_ = 0.0; for (; (i_ < 3.0); i_++) { for (js::Iter it9(bare_); it9.next();) { const V s_ = it9.value();
        s_.put(k_learnset, self.get(k_species).mGet(s_.get(k_baseSpecies)).oget(k_learnset).nnV([&] { return V::arr({}); }));
      } } }
  const auto normMon_ = [=](const Args& a) -> V { const V& p_ = a[0]; p_.put(k_speciesId, js::toStr(p_.get(k_speciesId)));
    if (p_.get(k_moves).b()) { p_.put(k_moves, p_.get(k_moves).mapV([&](const V& x10, const V& i11) -> V { return js::toStr(x10); })); }
    if (!p_.get(k_ability).none()) { p_.put(k_ability, js::toStr(p_.get(k_ability))); }
    if (!p_.get(k_item).none()) { p_.put(k_item, js::toStr(p_.get(k_item))); } return V(); };
  const auto normBoss_ = [&](const Args& a) -> V { const V& b_ = a[0]; b_.put(k_id, js::toStr(b_.get(k_id)));
    if (b_.get(k_mon).b()) { normMon_({b_.get(k_mon)}); }
    js::opt(b_.get(k_helpers).oget(k_mons), [&](const V& o12) { o12.forEach([&](const V& x13, const V& i14) -> void { normMon_({x13, i14}); }); return V(); });
    if (b_.get(k_immunities).oget(k_moves).b()) { b_.get(k_immunities).put(k_moves, b_.get(k_immunities).get(k_moves).mapV([&](const V& x15, const V& i16) -> V { return js::toStr(x15); })); }
    for (js::Iter it17(V::arr().a(b_.get(k_onEntry)).spread(js::objValues(b_.get(k_onBreak).nnV([&] { return V::rec(); })))); it17.next();) { const V e_ = it17.value();
      if (!e_.b()) { continue; }
      if (e_.get(k_moves).b()) { e_.put(k_moves, e_.get(k_moves).mapV([&](const V& x18, const V& i19) -> V { return js::toStr(x18); })); }
      if (!e_.get(k_item).none()) { e_.put(k_item, js::toStr(e_.get(k_item))); }
      if (!e_.get(k_ability).none()) { e_.put(k_ability, js::toStr(e_.get(k_ability))); }
      if (!e_.get(k_form).none()) { e_.put(k_form, js::toStr(e_.get(k_form))); }
    } return V(); };
  for (js::Iter it20(self.get(k_bosses), js::Iter::Values); it20.next();) { const V b_ = it20.value();
    normBoss_({b_});
  }
  for (js::Iter it21(self.get(k_trainers), js::Iter::Values); it21.next();) { const V t_ = it21.value();
    for (js::Iter it22(t_.get(k_party)); it22.next();) { const V p_ = it22.value();
      normMon_({p_});
      if ((!p_.get(k_boss).none() && !p_.get(k_boss).isStr())) { normBoss_({p_.get(k_boss)}); } else if (!p_.get(k_boss).none()) { p_.put(k_boss, js::toStr(p_.get(k_boss))); }
    }
    const V ls_ = t_.get(k_bossShields);
    const V slot_ = t_.get(k_party).at(ls_.oget(k_slot).nn(V(0.0)));
    if (((ls_.b() && slot_.b()) && slot_.get(k_boss).none())) {
      const V each_ = V::rec();
      if (ls_.get(k_clearStatusOnBreak).b()) {
        each_.put(k_cureStatus, V(true));
        each_.put(k_clearVolatiles, V(true));
      }
      if (ls_.get(k_onBreakStats).b()) { each_.put(k_bossStats, ls_.get(k_onBreakStats)); }
      slot_.put(k_boss, V::rec().p(k_id, js::cat({t_.get(k_id), "#boss"})).p(k_shields, ls_.get(k_bars)).p(k_onBreak, V::rec().p(k_, each_)));
    }
  }
  return self;
}

V f_indexById(const Args& a) {
  const V& list_ = a[0]; const V& file_ = a[1];
  const V m_ = V::map();
  for (js::Iter it1(list_); it1.next();) { const V entry_ = it1.value();
    const V id_ = js::toStr(entry_.get(k_id));
    if (m_.has(id_)) { js::fail(js::cat({file_, ".json: duplicate id \"", id_, "\""})); }
    entry_.put(k_id, id_);
    m_.mSet(id_, entry_);
  }
  return m_; return V();
}

V f_need(const Args& a) {
  const V& m_ = a[0]; const V& id_ = a[1]; const V& what_ = a[2];
  const V v_ = m_.mGet(js::toStr(id_));
  if (!v_.b()) { js::fail(js::cat({"Unknown ", what_, " id \"", id_, "\""})); }
  return v_; return V();
}

V GameData_getItem(const V& self, const Args& a) {
  const V& id_ = a[0];
  return f_need({self.get(k_items), id_, s_item}); return V();
}

V GameData_bossFor(const V& self, const Args& a) {
  const V& p_ = a[0];
  if (!p_.oget(k_boss).b()) { return V::null(); }
  return (p_.get(k_boss).isStr() ? self.get(k_bosses).mGet(p_.get(k_boss)).nn(V::null()) : p_.get(k_boss)); return V();
}

V GameData_getSpecies(const V& self, const Args& a) {
  const V& id_ = a[0];
  return f_need({self.get(k_species), id_, s_species}); return V();
}

V GameData_getMove(const V& self, const Args& a) {
  const V& id_ = a[0];
  return f_need({self.get(k_moves), id_, s_move}); return V();
}

V GameData_getNature(const V& self, const Args& a) {
  const V& id_ = a[0];
  return f_need({self.get(k_natures), id_, s_nature}); return V();
}
}  // namespace gen
}  // namespace ashveil
