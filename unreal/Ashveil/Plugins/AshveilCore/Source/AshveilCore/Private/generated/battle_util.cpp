// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_addStats(const Args& a) {
  const V& a_ = a[0]; const V& b_ = a[1];
  if ((!a_.b() || !b_.b())) { return a_.nn(b_); }
  const V out_ = V::rec().spread(a_);
  for (js::Iter it1(b_, js::Iter::Props); it1.next();) { const V k_ = it1.at(0); const V v_ = it1.at(1);
    out_.putAt(k_, out_.at(k_).nn(V(0.0)).add(v_));
  }
  return out_; return V();
}

const V& c_BOOST_KEYS() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_atk, s_def, s_spa, s_spd, s_spe, s_acc, s_eva}); }(); return v; }

V f_modify(const Args& a) {
  const V& value_ = a[0]; const V& mult_ = a[1];
  const double m_ = js::round((mult_.n() * 4096.0));
  return f_tr({V(((f_tr({V((value_.n() * m_))}).add(V(2048.0)).n() - 1.0) / 4096.0))}); return V();
}

const V& c_ONE() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(4096.0); }(); return v; }

V f_link(const Args& a) {
  const V& chain_ = a[0]; const V& mult_ = a[1];
  return V(std::floor((((chain_.n() * js::round((mult_.n() * 4096.0))) + 2048.0) / 4096.0)));
}

V f_applyChain(const Args& a) {
  const V& value_ = a[0]; const V& chain_ = a[1];
  return (chain_.eq(c_ONE()) ? value_ : f_tr({V((f_tr({V((value_.n() * chain_.n()))}).add(V(2047.0)).n() / 4096.0))}));
}

V f_tr(const Args& a) {
  const V& n_ = a[0];
  return V(std::trunc(n_.n()));
}

const V& c_STAT_LABEL() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::rec().p(k_atk, s_Attack_2).p(k_def, s_Defense).p(k_spa, s_Sp_Atk).p(k_spd, s_Sp_Def).p(k_spe, s_Speed).p(k_acc, s_accuracy).p(k_eva, s_evasiveness); }(); return v; }

const V& c_VOLATILE_ALIASES() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::rec().p(k_attract, s_infatuation); }(); return v; }

const V& c_ORDER() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::rec().p(k_next, V(3.0)).p(k_call, V(102.0)).p(k_leave, V(103.0)).p(k_item, V(104.0)).p(k_mode, V(110.0)).p(k_mega, V(111.0)).p(k_tera, V(112.0)).p(k_ready, V(113.0)).p(k_move, V(200.0)).p(k_last, V(201.0)); }(); return v; }

V f_zeroBoosts(const Args& a) {
  return js::fromEntries(c_BOOST_KEYS().mapV([&](const V& k_, const V&) -> V { return V::arr({k_, V(0.0)}); }));
}

const V& c_NEGATIVE_VOLATILES() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_infatuation, s_torment, s_trapped}); }(); return v; }

V f_joinHooks(const Args& a) {
  const V& base_ = a[0]; const V& more_ = a[1];
  const V out_ = V::rec().spread(base_);
  for (js::Iter it1(more_, js::Iter::Props); it1.next();) { const V k_ = it1.at(0); const V v_ = it1.at(1);
    const V was_ = out_.at(k_);
    if ((was_.eqB(true) && !v_.isBool())) { continue; }
    out_.putAt(k_, ((v_.isArr() && was_.isArr()) ? V::arr().spread(was_).spread(v_) : ((k_.is(s_critStage) && !was_.isUndef()) ? was_.add(v_) : v_)));
  }
  return out_; return V();
}

const V& c_NO_HOOKS() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::rec(); }(); return v; }

const V& c_FALLBACK_MOVE() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::rec().p(k_id, s_fallback).p(k_name, s_Frantic_Swipe).p(k_type, s__3).p(k_category, s_physical).p(k_power, V(50.0)).p(k_accuracy, V::null()).p(k_pp, V(1.0)).p(k_priority, V(0.0)).p(k_target, s_randomFoe).p(k_critRate, V(0.0)).p(k_multiHit, V::null()).p(k_flags, V::arr({s_contact, s_protect})).p(k_onHitEffects, V::arr({V::rec().p(k_type, s_recoil).p(k_percentOfMaxHp, V(0.25)).p(k_direct, V(true))})); }(); return v; }
}  // namespace gen
}  // namespace ashveil
