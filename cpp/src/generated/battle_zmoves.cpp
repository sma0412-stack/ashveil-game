// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
const V& c_Z_POWER() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({V::arr({V(140.0), V(200.0)}), V::arr({V(130.0), V(195.0)}), V::arr({V(120.0), V(190.0)}), V::arr({V(110.0), V(185.0)}), V::arr({V(100.0), V(180.0)}), V::arr({V(90.0), V(175.0)}), V::arr({V(80.0), V(160.0)}), V::arr({V(70.0), V(140.0)}), V::arr({V(60.0), V(120.0)}), V::arr({V(0.0), V(100.0)})}); }(); return v; }

V Battle_crystalOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  return (c_.get(k_item).b() ? self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_zCrystal) : V()); return V();
}

V Battle_zForm(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& i_ = a[1];
  const V z_ = Battle_crystalOf(self, {c_});
  if (!z_.b()) { return V::null(); }
  if (z_.get(k_moves).b()) { return (z_.get(k_moves).at(i_).b() ? Battle_fieldMove(self, {GameData_getMove(self.get(k_data), {z_.get(k_moves).at(i_)})}) : V::null()); }
  const V slot_ = c_.get(k_ref).get(k_moves).at(i_);
  if ((!slot_.b() || (slot_.get(k_pp).n() <= 0.0))) { return V::null(); }
  const V m_ = GameData_getMove(self.get(k_data), {slot_.get(k_id)});
  if (z_.get(k_from).b()) { return (((z_.get(k_move).b() && m_.get(k_id).eq(z_.get(k_from))) && js::optB(z_.get(k_species), [&](const V& o1) { return o1.includes(c_.get(k_formId)); })) ? Battle_fieldMove(self, {GameData_getMove(self.get(k_data), {z_.get(k_move)})}) : V::null()); }
  if (!js::opt(c_.get(k_ref).get(k_moveTypes), [&](const V& o2) { return o2.at(m_.get(k_id)); }).nnV([&] { return m_.get(k_type); }).eq(z_.get(k_type))) { return V::null(); }
  if (m_.get(k_category).is(s_status)) { return V::rec().spread(Battle_fieldMove(self, {m_})).p(k_isZ, V(true)).p(k_name, js::cat({"Z-", m_.get(k_name)})); }
  return Battle_asZ(self, {m_, (m_.get(k_typeByField).oget(k_weather).b() ? Battle_typeFromField(self, {c_, m_}) : V()).nnV([&] { return z_.get(k_type); })}); return V();
}

V Battle_asZ(const V& self, const Args& a) {
  const V& move_ = a[0]; const V& type_ = a[1];
  const V base_ = GameData_getMove(self.get(k_data), {move_.get(k_id)});
  V id_;
  for (js::Iter it1(self.get(k_data).get(k_items), js::Iter::Values); it1.next();) { const V it_ = it1.value();
    if ((it_.get(k_zCrystal).oget(k_type).eq(type_) && it_.get(k_zCrystal).get(k_move).b())) { id_ = it_.get(k_zCrystal).get(k_move); }
  }
  if (!id_.b()) { return V::null(); }
  return V::rec().spread(Battle_fieldMove(self, {GameData_getMove(self.get(k_data), {id_})})).p(k_category, base_.get(k_category)).p(k_power, base_.get(k_zPower).nnV([&] { return c_Z_POWER().find([&](const V& p2, const V&) -> bool { const V from_ = p2.at(0.0); return (base_.get(k_power).n() >= from_.n()); }).at(1.0); })); return V();
}

V Battle_canZ(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& i_ = a[1];
  return V(((((!Battle_ownSide(self, {c_}).get(k_zUsed).b() && !c_.get(k_noChoice).b()) && !!Battle_crystalOf(self, {c_}).b()) && (Battle_validMoves(self, {c_}).len() > 0.0)) && !!Battle_zForm(self, {c_, i_}).b())); return V();
}

V Battle_zMoveOf(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& a_ = a[1];
  return ((a_.get(k_z).b() && !Battle_ownSide(self, {c_}).get(k_zUsed).b()) ? Battle_zForm(self, {c_, a_.get(k_moveIndex)}) : V::null()); return V();
}

V Battle_unleash(const V& self, const Args& a) {
  const V& c_ = a[0];
  Battle_breakIllusion(self, {c_});
  Battle_ownSide(self, {c_}).put(k_zUsed, V(true));
  Battle_msg(self, {js::cat({c_.get(k_name), " unleashed its full power with the ", GameData_getItem(self.get(k_data), {c_.get(k_item)}).get(k_name), "!"})}); return V();
}

V Battle_zBonus(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1];
  const V said_ = self.get(k_failSaid); const V missed_ = self.get(k_effectMissed);
  for (js::Iter it1(move_.get(k_zEffects).nnV([&] { return V::arr({}); })); it1.next();) { const V e_ = it1.value();
    if (((e_.get(k_userTypes).b() && !e_.get(k_userTypes).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); })) || js::optB(e_.get(k_notUserTypes), [&](const V& o2) { return o2.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }))) { continue; }
    if (e_.get(k_stats).b()) { Battle_boost(self, {c_, e_.get(k_stats), c_, V(false), V(true)}); }
    if ((e_.get(k_resetsLowered).b() && js::objValues(c_.get(k_boosts)).some([&](const V& n_, const V&) -> bool { return (n_.n() < 0.0); }))) {
      for (js::Iter it3(js::objKeys(c_.get(k_boosts))); it3.next();) { const V k_ = it3.value();
        if ((c_.get(k_boosts).at(k_).n() < 0.0)) { c_.get(k_boosts).putAt(k_, V(0.0)); }
      }
      Battle_msg(self, {js::cat({c_.get(k_name), "'s lowered stats returned to normal!"})});
    }
    if ((e_.get(k_heals).b() && (c_.get(k_hp).n() < c_.get(k_maxHp).n()))) {
      c_.put(k_hp, c_.get(k_maxHp));
      Battle_msg(self, {js::cat({c_.get(k_name), "'s HP was fully restored!"})});
    }
    if (e_.get(k_healsNext).b()) { self.get(k_healingWishes).push({V::rec().p(k_side, c_.get(k_side)).p(k_slot, V(self.get(k_sides).at(c_.get(k_side)).get(k_active).indexOf(c_))).p(k_restorePp, V(false)).p(k_message, s_name_s_HP_was_fully_restored).p(k_hpOnly, V(true))}); }
    if (((e_.get(k_volatile).b() && !c_.get(k_volatiles).has(e_.get(k_volatile))) && !js::optB(e_.get(k_unlessHas), [&](const V& o4) { return o4.some([&](const V& v_, const V&) -> bool { return c_.get(k_volatiles).has(v_); }); }))) { Battle_addVolatile(self, {c_, c_, e_.get(k_volatile)}); }
  }
  self.put(k_failSaid, said_);
  self.put(k_effectMissed, missed_); return V();
}
}  // namespace gen
}  // namespace ashveil
