// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_maxHp(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1];
  return f_calcStats({data_, c_}).get(k_hp);
}

V f_changeFriendship(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1]; const V& by_ = a[2];
  const V more_ = (((by_.n() > 0.0) && c_.get(k_ball).b()) ? data_.get(k_items).mGet(c_.get(k_ball)).oget(k_capture).oget(k_friendlier).nn(V(0.0)) : V(0.0));
  c_.put(k_friendship, V(js::maxOf({0.0, js::minOf({255.0, f_friendshipOf({c_}).add(by_).add(more_).n()})}))); return V();
}

V f_friendshipOf(const Args& a) {
  const V& c_ = a[0];
  return c_.get(k_friendship).nn(c_BASE_FRIENDSHIP());
}

V f_healCreature(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1];
  c_.put(k_hp, f_maxHp({data_, c_}));
  c_.put(k_status, V::null());
  c_.put(k_sleepTurns, V(0.0));
  if (c_.get(k_hyper).b()) { c_.put(k_hyper, V(false)); }
  c_.get(k_moves).forEach([&](const V& m_, const V&) -> void { m_.put(k_pp, m_.get(k_maxPp)); }); return V();
}

V f_calcStats(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1]; const V speciesId_ = a[2].isUndef() ? c_.get(k_speciesId) : a[2]; const V& bases_ = a[3];
  const V sp_ = GameData_getSpecies(data_, {speciesId_});
  const V nat_ = GameData_getNature(data_, {c_.get(k_mintNature).nnV([&] { return c_.get(k_nature); })});
  const V out_ = V::rec();
  for (js::Iter it1(c_STAT_KEYS()); it1.next();) { const V k_ = it1.value();
    const V base_ = bases_.nnV([&] { return sp_.get(k_baseStats); }).at(k_);
    const double core_ = std::floor(((V((2.0 * base_.n())).add(c_.get(k_ivs).at(k_)).add(V(std::floor((c_.get(k_evs).at(k_).n() / 4.0)))).n() * c_.get(k_level).n()) / 100.0));
    if (k_.is(s_hp)) {
      out_.put(k_hp, (base_.eqN(1.0) ? V(1.0) : V(core_).add(c_.get(k_level)).add(V(10.0))));
    } else {
      const double mod_ = (c_.get(k_shadow).b() ? 1.0 : ((nat_.get(k_plus).eq(k_) && !nat_.get(k_minus).eq(k_)) ? 1.1 : ((nat_.get(k_minus).eq(k_) && !nat_.get(k_plus).eq(k_)) ? 0.9 : 1.0)));
      out_.putAt(k_, V(std::floor(((core_ + 5.0) * mod_))));
    }
  }
  return out_; return V();
}

V f_evYieldOf(const Args& a) {
  const V& data_ = a[0]; const V& speciesId_ = a[1];
  const V sp_ = data_.get(k_species).mGet(speciesId_);
  if (sp_.oget(k_evYield).b()) { return sp_.get(k_evYield); }
  for (js::Iter it1(V::arr({sp_.oget(k_baseSpecies), (!sp_.oget(k_baseDexId).none() ? js::toStr(sp_.get(k_baseDexId)) : V())})); it1.next();) { const V id_ = it1.value();
    const V y_ = (id_.b() ? data_.get(k_species).mGet(js::toStr(id_)).oget(k_evYield) : V());
    if (y_.b()) { return y_; }
  }
  return V::rec(); return V();
}

V f_gainEvs(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1]; const V& yields_ = a[2];
  const V eg_ = (c_.get(k_item).b() ? data_.get(k_items).mGet(c_.get(k_item)).oget(k_held).oget(k_evGain) : V());
  const V gained_ = V::rec();
  if (c_.get(k_shadow).b()) { return gained_; }
  for (js::Iter it1(c_STAT_KEYS()); it1.next();) { const V k_ = it1.value();
    const double n_ = (yields_.at(k_).nn(V(0.0)).add((eg_.oget(k_stat).eq(k_) ? eg_.get(k_bonus).nn(V(0.0)) : V(0.0))).n() * js::nnN(eg_.oget(k_multiplier), 1.0));
    if ((n_ <= 0.0)) { continue; }
    const V total_ = c_STAT_KEYS().reduce([&](const V& s_, const V& j_, const V&) -> V { return s_.add(c_.get(k_evs).at(j_)); }, V(0.0));
    const double add_ = js::minOf({n_, (c_EV_STAT_MAX().n() - c_.get(k_evs).at(k_).n()), (c_EV_TOTAL_MAX().n() - total_.n())});
    if ((add_ > 0.0)) {
      c_.get(k_evs).updAt(k_, [&](const V& old2) { return old2.add(V(add_)); });
      gained_.putAt(k_, V(add_));
    }
  }
  return gained_; return V();
}

V f_gainExp(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1]; const V& amount_ = a[2]; const V& levelCap_ = a[3];
  const V learned_ = V::arr({});
  const V offered_ = V::arr({});
  if (((c_.get(k_level).n() >= levelCap_.n()) || c_.get(k_shadow).b())) { return V::rec().p(k_levelsGained, V(0.0)).p(k_learned, learned_).p(k_offered, offered_); }
  const V before_ = c_.get(k_level);
  const V capExp_ = f_expForLevel({levelCap_});
  c_.put(k_exp, V(js::minOf({c_.get(k_exp).add(amount_).n(), capExp_.n()})));
  while (((c_.get(k_level).n() < levelCap_.n()) && js::NN{c_.get(k_exp).n(), f_expForLevel({c_.get(k_level).add(V(1.0))}).n()}.ge())) {
    const V oldMax_ = f_maxHp({data_, c_});
    c_.inc(k_level, 1.0);
    f_changeFriendship({data_, c_, c_FRIENDSHIP_PER_LEVEL()});
    c_.upd(k_hp, [&](const V& old1) { return old1.add(V((f_maxHp({data_, c_}).n() - oldMax_.n()))); });
    for (js::Iter it2(GameData_getSpecies(data_, {c_.get(k_speciesId)}).get(k_learnset)); it2.next();) { const V l_ = it2.value();
      if ((l_.get(k_level).eq(c_.get(k_level)) && !c_.get(k_moves).some([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(l_.get(k_move)); }))) {
        const V mv_ = GameData_getMove(data_, {l_.get(k_move)});
        if ((c_.get(k_moves).len() < 4.0)) {
          c_.get(k_moves).push({V::rec().p(k_id, mv_.get(k_id)).p(k_pp, mv_.get(k_pp)).p(k_maxPp, mv_.get(k_pp))});
          learned_.push({mv_.get(k_id)});
        } else if (!offered_.includes(mv_.get(k_id))) { offered_.push({mv_.get(k_id)}); }
      }
    }
  }
  return V::rec().p(k_levelsGained, V((c_.get(k_level).n() - before_.n()))).p(k_learned, learned_).p(k_offered, offered_); return V();
}

const V& c_BASE_FRIENDSHIP() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(70.0); }(); return v; }

const V& c_STAT_KEYS() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_hp, s_atk, s_def, s_spa, s_spd, s_spe}); }(); return v; }

const V& c_EV_STAT_MAX() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(252.0); }(); return v; }

const V& c_EV_TOTAL_MAX() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(510.0); }(); return v; }

V f_expForLevel(const Args& a) {
  const V& level_ = a[0];
  return V(std::pow(level_.n(), 3.0)); return V();
}

const V& c_FRIENDSHIP_PER_LEVEL() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(5.0); }(); return v; }

V f_displayName(const Args& a) {
  const V& data_ = a[0]; const V& c_ = a[1];
  return c_.get(k_nickname).nnV([&] { return GameData_getSpecies(data_, {c_.get(k_speciesId)}).get(k_name); }); return V();
}
}  // namespace gen
}  // namespace ashveil
