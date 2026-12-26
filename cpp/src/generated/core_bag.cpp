// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_treat(const Args& a) {
  const V& data_ = a[0]; const V& itemId_ = a[1]; const V& c_ = a[2]; const V& name_ = a[3]; const V& move_ = a[4];
  const V item_ = GameData_getItem(data_, {itemId_}); const V at_ = V::rec().p(k_maxHp, f_maxHp({data_, c_})).p(k_moves, c_.get(k_moves)).p(k_conditions, V::arr({}));
  if (item_.get(k_inBattle).oget(k_calms).b()) {
    if (!c_.get(k_hyper).b()) { return V::null(); }
    c_.put(k_hyper, V(false));
    if (item_.get(k_friendship).b()) { f_changeFriendship({data_, c_, item_.get(k_friendship).at(((f_friendshipOf({c_}).n() < 100.0) ? 0.0 : ((f_friendshipOf({c_}).n() < 200.0) ? 1.0 : 2.0)))}); }
    return V::arr({js::cat({name_, " calmed down."})});
  }
  if ((c_.get(k_hyper).b() || f_medicineFails({item_, c_, at_, move_}).b())) { return V::null(); }
  return f_takeMedicine({data_, item_, c_, name_, at_, move_}); return V();
}

V f_medicineFails(const Args& a) {
  const V& item_ = a[0]; const V& c_ = a[1]; const V& at_ = a[2]; const V& move_ = a[3];
  const V h_ = item_.get(k_heal); const bool down_ = (c_.get(k_hp).n() <= 0.0);
  if ((!h_.b() || !(down_ == !!h_.get(k_revive).b()))) { return c_NO_EFFECT(); }
  if (down_) { return V::null(); }
  if (((h_.get(k_hp).b() || h_.get(k_percent).b()) && (c_.get(k_hp).n() < at_.get(k_maxHp).n()))) { return V::null(); }
  if ((f_cures({item_, c_.get(k_status)}).b() || js::optB(h_.get(k_cureVolatiles), [&](const V& o1) { return o1.some([&](const V& v_, const V&) -> bool { return at_.get(k_conditions).includes(v_); }); }))) { return V::null(); }
  if ((h_.get(k_pp).b() && at_.get(k_moves).some([&](const V& m_, const V& i_) -> bool { return ((h_.get(k_everyMove).b() || i_.eq(move_)) && (m_.get(k_pp).n() < m_.get(k_maxPp).n())); }))) { return V::null(); }
  return c_NO_EFFECT(); return V();
}

V f_takeMedicine(const Args& a) {
  const V& data_ = a[0]; const V& item_ = a[1]; const V& c_ = a[2]; const V& name_ = a[3]; const V& at_ = a[4]; const V& move_ = a[5];
  const V h_ = item_.get(k_heal); const V lines_ = V::arr({});
  if (h_.get(k_revive).b()) {
    c_.put(k_hp, V(js::maxOf({1.0, std::floor((at_.get(k_maxHp).n() * js::nnN(h_.get(k_percent), 0.5)))})));
    c_.put(k_status, V::null());
    lines_.push({js::cat({name_, " was revived!"})});
  } else {
    const V more_ = h_.get(k_hp).nn(V(0.0)).add(V(std::floor((at_.get(k_maxHp).n() * js::nnN(h_.get(k_percent), 0.0)))));
    if (((more_.n() > 0.0) && (c_.get(k_hp).n() < at_.get(k_maxHp).n()))) {
      c_.put(k_hp, V(js::minOf({at_.get(k_maxHp).n(), c_.get(k_hp).add(more_).n()})));
      lines_.push({js::cat({name_, "'s HP was restored."})});
    }
    if (f_cures({item_, c_.get(k_status)}).b()) {
      c_.put(k_status, V::null());
      c_.put(k_sleepTurns, V(0.0));
      lines_.push({js::cat({name_, " was cured of its status!"})});
    }
  }
  if (h_.get(k_pp).b()) {
    const V low_ = at_.get(k_moves).filter([&](const V& m_, const V& i_) -> bool { return ((h_.get(k_everyMove).b() || i_.eq(move_)) && (m_.get(k_pp).n() < m_.get(k_maxPp).n())); });
    for (js::Iter it1(low_); it1.next();) { const V m_ = it1.value();
      m_.put(k_pp, (h_.get(k_pp).is(s_all) ? m_.get(k_maxPp) : V(js::minOf({m_.get(k_maxPp).n(), m_.get(k_pp).add(h_.get(k_pp)).n()}))));
    }
    if (js::truthy(low_.len())) { lines_.push({js::cat({name_, "'s PP was restored."})}); }
  }
  if (item_.get(k_friendship).b()) { f_changeFriendship({data_, c_, item_.get(k_friendship).at(((f_friendshipOf({c_}).n() < 100.0) ? 0.0 : ((f_friendshipOf({c_}).n() < 200.0) ? 1.0 : 2.0)))}); }
  return lines_; return V();
}

const V& c_NO_EFFECT() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return s_It_won_t_have_any_effect; }(); return v; }

V f_cures(const Args& a) {
  const V& item_ = a[0]; const V& status_ = a[1];
  const V c_ = item_.get(k_heal).get(k_cureStatus);
  return V((!!status_.b() && (c_.isArr() ? c_.includes(status_) : !!c_.b()))); return V();
}
}  // namespace gen
}  // namespace ashveil
