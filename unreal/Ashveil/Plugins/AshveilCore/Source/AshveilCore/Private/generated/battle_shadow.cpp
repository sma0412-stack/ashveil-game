// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
const V& c_REFUSALS() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_name_won_t_obey, s_name_turned_away, s_name_is_loafing_around, s_name_pretended_not_to_notice}); }(); return v; }

V Battle_hyperOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V mode_ = self.get(k_data).get(k_typechart).get(k_shadow).oget(k_mode);
  return (((mode_.b() && !c_.get(k_fainted).b()) && c_.get(k_volatiles).has(mode_)) ? self.get(k_data).get(k_volatiles).mGet(mode_).oget(k_hyper) : V()); return V();
}

V Battle_stirUp(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& type_ = a[1];
  const V dark_ = self.get(k_data).get(k_typechart).get(k_shadow); const V mode_ = dark_.oget(k_mode);
  if (((((((!mode_.b() || !type_.eq(dark_.get(k_type))) || !c_.get(k_ref).get(k_shadow).b()) || c_.get(k_fainted).b()) || !c_.get(k_isActive).b()) || self.get(k_ended).b()) || c_.get(k_volatiles).has(mode_))) { return V(); }
  if (!f_chance({self.get(k_rng), self.get(k_data).get(k_volatiles).mGet(mode_).oget(k_hyper).oget(k_chance).nn(V(0.0))}).b()) { return V(); }
  Battle_addVolatile(self, {c_, c_, mode_});
  c_.get(k_ref).put(k_hyper, V(c_.get(k_volatiles).has(mode_))); return V();
}

V Battle_stillStirred(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V mode_ = self.get(k_data).get(k_typechart).get(k_shadow).oget(k_mode);
  if ((c_.get(k_ref).get(k_hyper).b() && mode_.b())) { c_.get(k_volatiles).mSet(mode_, V(-1.0)); } return V();
}

V Battle_calmDown(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& message_ = a[1];
  const V mode_ = self.get(k_data).get(k_typechart).get(k_shadow).oget(k_mode);
  if (mode_.b()) {
    c_.get(k_volatiles).del(mode_);
    c_.get(k_volatileSource).del(mode_);
  }
  c_.get(k_ref).put(k_hyper, V(false));
  Battle_msg(self, {message_.replaceAll(s_name, c_.get(k_name))}); return V();
}

V Battle_hyperCosts(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V h_ = Battle_hyperOf(self, {c_}); const double n_ = (h_.b() ? std::floor((c_.get(k_maxHp).n() / h_.get(k_costsOneIn).n())) : 0.0);
  if (((n_ <= 0.0) || !self.get(k_chosen).mGet(c_).oget(k_kind).is(s_move))) { return V(); }
  Battle_applyDamage(self, {c_, V(n_)});
  Battle_msg(self, {h_.get(k_costMessage).replaceAll(s_name, c_.get(k_name))}); return V();
}

V Battle_hyperPasses(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V h_ = Battle_hyperOf(self, {c_});
  if (!h_.b()) { return V(); }
  if (f_chance({self.get(k_rng), h_.get(k_passes)}).b()) { Battle_calmDown(self, {c_, h_.get(k_passMessage)}); } else { Battle_msg(self, {h_.get(k_stayMessage).replaceAll(s_name, c_.get(k_name))}); } return V();
}

V Battle_obeys(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1];
  const V h_ = Battle_hyperOf(self, {c_});
  if (((((!h_.b() || !c_.get(k_side).eqN(0.0)) || c_.get(k_locked).b()) || move_.get(k_type).eq(self.get(k_data).get(k_typechart).get(k_shadow).get(k_type))) || f_chance({self.get(k_rng), h_.get(k_obeys)}).b())) { return V(true); }
  if ((c_.get(k_status).is(s_slp) && (move_.get(k_callsMove).oget(k_whileAsleep).b() || move_.get(k_asleepOnly).b()))) {
    Battle_msg(self, {js::cat({c_.get(k_name), " ignored orders and kept sleeping!"})});
    return V(false);
  }
  const V upTo_ = self.get(k_levelCap); const V level_ = c_.get(k_ref).get(k_level);
  if ((std::floor((js::NN{level_.add(upTo_).n(), f_randInt({self.get(k_rng), V(0.0), V(255.0)}).n()}.mul() / 256.0)) < upTo_.n())) {
    Battle_msg(self, {js::cat({c_.get(k_name), " ignored orders!"})});
    const V others_ = Battle_validMoves(self, {c_}).filter([&](const V& i_, const V&) -> bool { return !c_.get(k_ref).get(k_moves).at(i_).get(k_id).eq(move_.get(k_id)); });
    if (!js::truthy(others_.len())) { return V(false); }
    self.put(k_ownWill, others_.at(f_randInt({self.get(k_rng), V(0.0), V((others_.len() - 1.0))})));
    return V(true);
  }
  const double over_ = (level_.n() - upTo_.n()); const V r_ = f_randInt({self.get(k_rng), V(0.0), V(255.0)});
  if (((((r_.n() < over_) && !c_.get(k_status).b()) && !Battle_statusImmune(self, {c_, s_slp, c_}).b()) && !Battle_statusShield(self, {c_, s_slp}).b())) {
    Battle_msg(self, {js::cat({c_.get(k_name), " began to nap!"})});
    Battle_inflictStatus(self, {c_, s_slp});
  } else if (((((r_.n() - over_) < over_) && (r_.n() >= over_)) && !c_.get(k_status).is(s_slp))) {
    Battle_msg(self, {js::cat({c_.get(k_name), " won't obey! It hurt itself in its confusion!"})});
    Battle_applyDamage(self, {c_, Battle_selfHitDamage(self, {c_, V(40.0), f_randInt({self.get(k_rng), V(0.0), V(15.0)})}), V::rec().p(k_selfHit, V(true))});
  } else { Battle_msg(self, {c_REFUSALS().at(f_randInt({self.get(k_rng), V(0.0), V((c_REFUSALS().len() - 1.0))})).replaceAll(s_name, c_.get(k_name))}); }
  return V(false); return V();
}

V Battle_callOut(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V h_ = Battle_hyperOf(self, {c_});
  Battle_msg(self, {js::cat({(c_.get(k_side).eqN(0.0) ? s_You : self.get(k_sides).at(1.0).get(k_trainer).oget(k_name).nn(s_The_foe_2)), " called out to ", c_.get(k_name), "!"})});
  if (h_.b()) { Battle_calmDown(self, {c_, h_.get(k_callMessage)}); } else if (c_.get(k_ref).get(k_shadow).b()) { Battle_msg(self, {s_But_nothing_happened}); } else if (c_.get(k_status).is(s_slp)) {
    c_.put(k_status, V::null());
    c_.put(k_sleepTurns, V(0.0));
    Battle_msg(self, {js::cat({c_.get(k_name), " woke up!"})});
  } else if ((c_.get(k_boosts).get(k_acc).n() < 6.0)) { Battle_boost(self, {c_, V::rec().p(k_acc, V(1.0))}); } else { Battle_msg(self, {s_But_nothing_happened}); } return V();
}
}  // namespace gen
}  // namespace ashveil
