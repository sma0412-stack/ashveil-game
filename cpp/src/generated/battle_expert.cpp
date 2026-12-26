// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_ponderAll(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& tier_ = a[2];
  const V s_ = b_.get(k_sides).at(side_); const V out_ = V::arr({});
  s_.get(k_teams).forEach([&](const V& t_, const V& i_) -> void { if ((((i_.b() ? t_.get(k_trainer).get(k_aiTier).n() : tier_.n()) >= 3.0) && s_.get(k_active).some([&](const V& c_, const V&) -> bool { return ((!!c_.b() && !c_.get(k_fainted).b()) && c_.get(k_team).eq(i_)); }))) { out_.push({f_ponder({b_, side_, ((s_.get(k_teams).len() > 1.0) ? i_ : V())})}); } });
  return out_; return V();
}

V f_think(const Args& a) {
  const V& t_ = a[0];
  const V next_ = t_.get(k_todo).pop();
  if (next_.b()) {
    const V i_ = next_.get(k_i); const V j_ = next_.get(k_j); const V n_ = t_.get(k_tried).at(i_).at(j_);
    t_.get(k_value).at(i_).updAt(j_, [&](const V& old1) { return old1.add(V(js::scratch([&]() -> double { return f_playOut({t_, i_, j_, t_.get(k_seed).add(V((7919.0 * n_.add(V(1.0)).n())))}).n(); }))); });
    t_.get(k_tried).at(i_).putAt(j_, n_.add(V(1.0)));
    return V(false);
  }
  if (((t_.get(k_round).n() >= 2.0) || (t_.get(k_mine).len() < 2.0))) { return V(true); }
  t_.inc(k_round, 1.0);
  if (t_.get(k_round).eqN(1.0)) {
    const double known_ = js::minOf({2.0, t_.get(k_theirs).len()}); const double own_ = js::minOf({2.0, t_.get(k_mine).len()});
    t_.put(k_rows, f_highest({t_.get(k_mine).mapV([&](const V& __, const V& i_) -> V { V n_ = V(0.0);
        { double j_ = 0.0; for (; (j_ < known_); j_++) { n_ = n_.add(f_average({t_, i_, V(j_)})); } }
        return n_; return V(); }), (t_.get(k_root).get(k_multi).b() ? V(5.0) : V(4.0))}));
    t_.put(k_cols, f_highest({t_.get(k_theirs).mapV([&](const V& __, const V& j_) -> V { double n_ = 0.0;
        { double i_ = 0.0; for (; (i_ < own_); i_++) { n_ = n_ - f_average({t_, V(i_), j_}).n(); } }
        return V(n_); return V(); }), V(3.0)}));
    for (js::Iter it2(V::arr({V(0.0), V(1.0)})); it2.next();) { const V j_ = it2.value();
      if (((j_.n() < t_.get(k_theirs).len()) && !t_.get(k_cols).includes(j_))) { t_.get(k_cols).push({j_}); }
    }
  }
  for (js::Iter it3(t_.get(k_rows)); it3.next();) { const V i_ = it3.value();
    for (js::Iter it4(t_.get(k_cols)); it4.next();) { const V j_ = it4.value();
      { V k_ = t_.get(k_tried).at(i_).at(j_); for (; (k_.n() < t_.get(k_round).add(V(1.0)).n()); k_ = V(k_.n() + 1.0)) { t_.get(k_todo).push({V::rec().p(k_i, i_).p(k_j, j_)}); } }
    }
  }
  return V(false); return V();
}

V f_expertActions(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& only_ = a[2]; const V& begun_ = a[3];
  const V t_ = js::opt(begun_, [&](const V& o2) { return o2.find([&](const V& x_, const V&) -> bool { return x_.get(k_only).eq(only_); }); }).nnV([&] { return f_ponder({b_, side_, only_}); });
  while (!f_think({t_}).b()) {  }
  return f_decide({t_}); return V();
}

V f_ponder(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& only_ = a[2];
  const double seed_ = std::floor((b_.get(k_rng).get(k_next)({}).n() * 1000000.0)); const V root_ = f_fork({b_, V(seed_)});
  root_.put(k_book, f_newBook({}));
  const V many_ = root_.get(k_multi); const V mine_ = f_sideOptions({root_, side_, (many_.b() ? V(12.0) : V(9.0)), only_}); const V theirs_ = f_sideOptions({root_, (side_.eqN(0.0) ? V(1.0) : V(0.0)), (many_.b() ? V(8.0) : V(7.0)), V()});
  const V t_ = V::rec().p(k_side, side_).p(k_only, only_).p(k_root, root_).p(k_mine, mine_).p(k_theirs, theirs_).p(k_value, mine_.mapV([&](const V&, const V&) -> V { return theirs_.mapV([&](const V&, const V&) -> V { return V(0.0); }); })).p(k_tried, mine_.mapV([&](const V&, const V&) -> V { return theirs_.mapV([&](const V&, const V&) -> V { return V(0.0); }); })).p(k_todo, V::arr({})).p(k_round, V(0.0)).p(k_rows, V::arr({})).p(k_cols, V::arr({})).p(k_seed, V(seed_));
  if ((mine_.len() > 1.0)) {
    mine_.forEach([&](const V& __, const V& i_) -> void { theirs_.slice(0.0, 2.0).forEach([&](const V& _o_, const V& j_) -> void { t_.get(k_todo).push({V::rec().p(k_i, i_).p(k_j, j_)}); }); });
    theirs_.forEach([&](const V& __, const V& j_) -> void { if ((j_.n() >= 2.0)) { { double i_ = 0.0; for (; (i_ < js::minOf({2.0, mine_.len()})); i_++) { t_.get(k_todo).push({V::rec().p(k_i, V(i_)).p(k_j, j_)}); } } } });
  }
  return t_; return V();
}

V f_playOut(const Args& a) {
  const V& t_ = a[0]; const V& i_ = a[1]; const V& j_ = a[2]; const V& seed_ = a[3];
  const V f_ = f_fork({t_.get(k_root), seed_}); const V a_ = t_.get(k_mine).at(i_).get(k_acts); const V o_ = t_.get(k_theirs).at(j_).get(k_acts);
  if (t_.get(k_side).eqN(0.0)) { Battle_runTurn(f_, {a_, o_}); } else { Battle_runTurn(f_, {o_, a_}); }
  f_fillIn({f_});
  return f_outlook({f_, t_.get(k_side), f_.get(k_book)}); return V();
}

V f_highest(const Args& a) {
  const V& list_ = a[0]; const V& most_ = a[1];
  const V order_ = list_.mapV([&](const V& n_, const V& k_) -> V { return V::rec().p(k_n, n_).p(k_k, k_); });
  order_.sort([&](const V& x_, const V& y_) -> double { return (y_.get(k_n).n() - x_.get(k_n).n()); });
  return order_.slice(0.0, most_.n()).mapV([&](const V& x_, const V&) -> V { return x_.get(k_k); }); return V();
}

V f_average(const Args& a) {
  const V& t_ = a[0]; const V& i_ = a[1]; const V& j_ = a[2];
  return V((t_.get(k_value).at(i_).at(j_).n() / t_.get(k_tried).at(i_).at(j_).n())); return V();
}

V f_decide(const Args& a) {
  const V& t_ = a[0];
  if ((t_.get(k_mine).len() < 2.0)) { return t_.get(k_mine).at(0.0).oget(k_acts).nnV([&] { return V::arr({}); }); }
  const V value_ = t_.get(k_rows).mapV([&](const V& i_, const V&) -> V { const double cost_ = (c_SWITCH_COST().n() * t_.get(k_mine).at(i_).get(k_acts).filter([&](const V& a_, const V&) -> bool { return a_.get(k_kind).is(s_switch); }).len());
    return t_.get(k_cols).mapV([&](const V& j_, const V&) -> V { return V((f_average({t_, i_, j_}).n() - cost_)); }); return V(); });
  const V hardest_ = f_hardestMix({value_}); const V looks_ = t_.get(k_cols).mapV([&](const V& j_, const V&) -> V { const double x_ = (30.0 + js::maxOf({0.0, js::minOf({120.0, t_.get(k_theirs).at(j_).get(k_hint).n()})}));
    return V((((x_ * x_) * x_) * x_)); return V(); }); const V all_ = looks_.reduce([&](const V& n_, const V& x_, const V&) -> V { return n_.add(x_); }, V(0.0));
  const V theirs_ = looks_.mapV([&](const V& x_, const V& y_) -> V { return V((((c_OBVIOUS().n() * x_.n()) / all_.n()) + ((1.0 - c_OBVIOUS().n()) * hardest_.at(y_).n()))); });
  const V worth_ = value_.mapV([&](const V& row_, const V&) -> V { return row_.reduce([&](const V& n_, const V& v_, const V& y_) -> V { return n_.add(V((v_.n() * theirs_.at(y_).n()))); }, V(0.0)); }); const double top_ = js::maxOf(V::arr().spread(worth_));
  const V good_ = t_.get(k_rows).filter([&](const V& __, const V& x_) -> bool { return (worth_.at(x_).n() >= (top_ - c_CLOSE().n())); });
  return t_.get(k_mine).at(good_.at(std::floor(js::NN{t_.get(k_root).get(k_rng).get(k_next)({}).n(), good_.len()}.mul()))).get(k_acts); return V();
}

V f_fork(const Args& a) {
  const V& b_ = a[0]; const V& seed_ = a[1];
  const V f_ = js::copyTree(b_, c_SHARED());
  f_.put(k_log, V::arr({}));
  f_.put(k_observer, V());
  f_.put(k_partsCache, V::null());
  f_.put(k_roleCache, V::null());
  f_.put(k_levelCap, V(1.0));
  f_.put(k_rng, f_evenLuck({seed_}));
  f_.put(k_opts, V::rec().spread(b_.get(k_opts)).p(k_rng, f_.get(k_rng)).p(k_asksWhoComesIn, V(false)).p(k_offersShift, V(false)));
  for (js::Iter it1(f_.get(k_sides)); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(s_.get(k_party)); it2.next();) { const V c_ = it2.value();
      Battle_tie(f_, {c_});
    }
  }
  return f_; return V();
}

V f_sideOptions(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& most_ = a[2]; const V& only_ = a[3];
  const V s_ = b_.get(k_sides).at(side_); const V fixed_ = V::arr({});
  if (!only_.isUndef()) { s_.get(k_active).forEach([&](const V& c_, const V& slot_) -> void { if (((c_.b() && !c_.get(k_fainted).b()) && !c_.get(k_team).eq(only_))) { fixed_.push({f_chooseFor({b_, c_, slot_, V(2.0), V::set()})}); } }); }
  V list_ = V::arr({V::rec().p(k_acts, V::arr({})).p(k_hint, V(0.0))});
  const V slots_ = s_.get(k_active).mapV([&](const V& c_, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { const V c_ = s_.get(k_active).at(i_);
    return ((!!c_.b() && !c_.get(k_fainted).b()) && (only_.isUndef() || c_.get(k_team).eq(only_))); return false; });
  for (js::Iter it1(slots_); it1.next();) { const V slot_ = it1.value();
    const V c_ = s_.get(k_active).at(slot_); const V own_ = f_slotOptions({b_, c_, slot_, ((slots_.len() > 1.0) ? V(5.0) : V(6.0))}); const V next_ = V::arr({});
    for (js::Iter it2(list_); it2.next();) { const V o_ = it2.value();
      for (js::Iter it3(own_); it3.next();) { const V x_ = it3.value();
        const V a_ = x_.get(k_a); const V before_ = o_.get(k_acts).at(0.0);
        if ((((before_.b() && a_.get(k_kind).is(s_switch)) && before_.get(k_kind).is(s_switch)) && before_.get(k_partyIndex).eq(a_.get(k_partyIndex)))) { continue; }
        if ((((before_.b() && a_.get(k_kind).is(s_move)) && before_.get(k_kind).is(s_move)) && ((a_.get(k_z).b() && before_.get(k_z).b()) || (a_.get(k_tera).b() && before_.get(k_tera).b())))) { continue; }
        V hint_ = o_.get(k_hint).add(x_.get(k_hint));
        if ((((((((before_.b() && a_.get(k_kind).is(s_move)) && before_.get(k_kind).is(s_move)) && a_.get(k_target).b()) && before_.get(k_target).b()) && !a_.get(k_target).get(k_side).eq(side_)) && a_.get(k_target).get(k_side).eq(before_.get(k_target).get(k_side))) && a_.get(k_target).get(k_slot).eq(before_.get(k_target).get(k_slot)))) {
          if (((o_.get(k_hint).n() >= 100.0) && (x_.get(k_hint).n() >= 100.0))) { hint_ = V(hint_.n() - 70.0); } else if ((((o_.get(k_hint).n() < 100.0) && (x_.get(k_hint).n() < 100.0)) && (hint_.n() >= 100.0))) { hint_ = hint_.add(V(35.0)); }
        }
        if (((before_.b() && a_.get(k_kind).is(s_switch)) && before_.get(k_kind).is(s_switch))) { hint_ = V(hint_.n() - 25.0); }
        next_.push({V::rec().p(k_acts, V::arr().spread(o_.get(k_acts)).a(a_)).p(k_hint, hint_)});
      }
    }
    list_ = next_;
  }
  list_.sort([&](const V& x_, const V& y_) -> double { return (y_.get(k_hint).n() - x_.get(k_hint).n()); });
  const V kept_ = list_.slice(0.0, most_.n()); const auto leaves_ = [=](const Args& a) -> bool { const V& o_ = a[0]; return o_.get(k_acts).some([&](const V& a_, const V&) -> bool { return a_.get(k_kind).is(s_switch); }); };
  if ((list_.len() > most_.n())) {
    for (js::Iter it4(V::arr({list_.filter([&](const V& x5, const V& i6) -> bool { return leaves_({x5, i6}); }), list_.filter([&](const V& o_, const V&) -> bool { return !leaves_({o_}); })})); it4.next();) { const V want_ = it4.value();
      if ((js::truthy(want_.len()) && !kept_.includes(want_.at(0.0)))) { kept_.putAt(V((kept_.len() - 1.0)), want_.at(0.0)); }
    }
  }
  return kept_.mapV([&](const V& o_, const V&) -> V { return V::rec().p(k_acts, V::arr().spread(o_.get(k_acts)).spread(fixed_)).p(k_hint, o_.get(k_hint)); }); return V();
}

V f_fillIn(const Args& a) {
  const V& b_ = a[0];
  { double k_ = 0.0; for (; ((k_ < 6.0) && !b_.get(k_ended).b()); k_++) {
      const V gaps_ = Battle_pendingReplacements(b_, {V(0.0)});
      if (!js::truthy(gaps_.len())) { return V(); }
      const V bench_ = Battle_benchFor(b_, {V(0.0), Battle_teamAt(b_, {V(0.0), gaps_.at(0.0)})});
      if (!js::truthy(bench_.len())) { return V(); }
      Battle_replace(b_, {V(0.0), gaps_.at(0.0), f_standIn({b_, V(0.0), bench_})});
    } } return V();
}

const V& c_SWITCH_COST() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(0.04); }(); return v; }

V f_hardestMix(const Args& a) {
  const V& value_ = a[0];
  const double turns_ = 300.0; const V gained_ = value_.mapV([&](const V&, const V&) -> V { return V(0.0); }); const V lost_ = value_.at(0.0).mapV([&](const V&, const V&) -> V { return V(0.0); }); const V share_ = value_.at(0.0).mapV([&](const V&, const V&) -> V { return V(0.0); });
  double j_ = 0.0;
  { double k_ = 0.0; for (; (k_ < turns_); k_++) {
      share_.updAt(V(j_), [&](const V& old1) { return old1.add(V((1.0 / turns_))); });
      double i_ = 0.0;
      { double x_ = 0.0; for (; (x_ < gained_.len()); x_++) {
          gained_.updAt(V(x_), [&](const V& old2) { return old2.add(value_.at(x_).at(j_)); });
          if ((gained_.at(x_).n() > gained_.at(i_).n())) { i_ = x_; }
        } }
      j_ = 0.0;
      { double y_ = 0.0; for (; (y_ < lost_.len()); y_++) {
          lost_.updAt(V(y_), [&](const V& old3) { return old3.add(value_.at(i_).at(y_)); });
          if ((lost_.at(y_).n() < lost_.at(j_).n())) { j_ = y_; }
        } }
    } }
  return share_; return V();
}

const V& c_OBVIOUS() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(0.7); }(); return v; }

const V& c_CLOSE() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V(0.01); }(); return v; }

const V& c_SHARED() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::set(V::arr({s_data, s_opts, s_boss, s_trainer, s_rng, s_observer, s_hooksOverlay, s_gassed, s_fieldHooksCache, s_fieldHeldCache, s_partsCache, s_roleCache, s_crested, s_hooksThen, s_log, s_book, s_stats, s_evs, s_ivs, s_bagCrests})); }(); return v; }

V f_evenLuck(const Args& a) {
  const V& seed_ = a[0];
  const V r_ = V::rec().p(k_at, V((1.0 + std::fmod(seed_.n(), 2147483646.0))));
  return V::rec().p(k_next, V::fn([=](const Args& a) -> V {  r_.put(k_at, V(std::fmod((r_.get(k_at).n() * 16807.0), 2147483647.0)));
    return V((0.1 + ((r_.get(k_at).n() / 2147483647.0) * 0.8))); return V(); })); return V();
}

V f_slotOptions(const Args& a) {
  const V& b_ = a[0]; const V& c_ = a[1]; const V& slot_ = a[2]; const V& most_ = a[3];
  if (c_.get(k_noChoice).b()) { return V::arr({V::rec().p(k_a, V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, V(0.0))).p(k_hint, V(0.0))}); }
  const V foes_ = Battle_foeSide(b_, {c_}).get(k_active).filter([&](const V& x_, const V&) -> bool { return (!!x_.b() && !x_.get(k_fainted).b()); }); const V ally_ = Battle_allyOf(b_, {c_});
  const auto ref_ = [=](const Args& a) -> V { const V& t_ = a[0]; return V::rec().p(k_side, t_.get(k_side)).p(k_slot, V(b_.get(k_sides).at(t_.get(k_side)).get(k_active).indexOf(t_))); };
  const auto share_ = [&](const Args& a) -> V { const V& u_ = a[0]; const V& t_ = a[1]; const V& mv_ = a[2]; const V n_ = f_expected({b_, u_, t_, mv_});
    return ((n_.n() >= t_.get(k_hp).n()) ? V((100.0 + ((mv_.get(k_priority).n() > 0.0) ? 30.0 : 10.0))) : V(((n_.n() / t_.get(k_hp).n()) * 100.0))); return V(); };
  double danger_ = 0.0;
  for (js::Iter it1(foes_); it1.next();) { const V f_ = it1.value();
    double worst_ = 0.0;
    for (js::Iter it2(Battle_validMoves(b_, {f_})); it2.next();) { const V i_ = it2.value();
      worst_ = js::maxOf({worst_, share_({f_, c_, GameData_getMove(b_.get(k_data), {f_.get(k_ref).get(k_moves).at(i_).get(k_id)})}).n()});
    }
    danger_ = danger_ + worst_;
  }
  danger_ = js::minOf({100.0, danger_});
  const V attacks_ = V::arr({}); const bool mega_ = !!Battle_canMega(b_, {c_}).b();
  const auto add_ = [&](const Args& a) -> V { const V& mv_ = a[0]; const V& moveIndex_ = a[1]; const V& z_ = a[2]; const bool wide_ = (mv_.get(k_target).is(s_allAdjacent) || mv_.get(k_target).is(s_allAdjacentFoes));
    double spread_ = 0.0;
    if ((wide_ && !mv_.get(k_category).is(s_status))) {
      for (js::Iter it3(foes_); it3.next();) { const V f_ = it3.value();
        spread_ = spread_ + js::NN{js::minOf({100.0, share_({c_, f_, mv_}).n()}), ((foes_.len() > 1.0) ? 0.75 : 1.0)}.mul();
      }
      if ((ally_.b() && mv_.get(k_target).is(s_allAdjacent))) { spread_ = spread_ - (js::minOf({100.0, share_({c_, ally_, mv_}).n()}) * 1.1); }
    }
    for (js::Iter it4(foes_); it4.next();) { const V t_ = it4.value();
      const bool guard_ = mv_.get(k_onHitEffects).some([&](const V& e_, const V&) -> bool { return (e_.get(k_type).is(s_volatile_2) && !!b_.get(k_data).get(k_volatiles).mGet(e_.get(k_volatile)).oget(k_protect).b()); });
      V hint_ = (mv_.get(k_category).is(s_status) ? f_statusMoveScore({b_, c_, mv_, t_}) : (wide_ ? V(spread_) : share_({c_, t_, mv_})));
      if ((guard_ && (hint_.n() > 0.0))) { hint_ = (((foes_.len() > 1.0) || ally_.b()) ? V((15.0 + (danger_ * 0.4))) : hint_.add(V((danger_ * 0.15)))); }
      if (z_.b()) { hint_ = V(hint_.n() - 12.0); }
      if ((hint_.n() > 0.0)) { attacks_.push({V::rec().p(k_a, V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, moveIndex_).p(k_target, ref_({t_})).p(k_mega, V(mega_)).spread((z_.b() ? V::rec().p(k_z, V(true)) : V::rec()))).p(k_hint, hint_)}); }
      if ((wide_ || (mv_.get(k_category).is(s_status) && !l_normal_any_foe().includes(mv_.get(k_target))))) { break; }
    }
    if (((((ally_.b() && mv_.get(k_category).is(s_status)) && l_normal_any().includes(mv_.get(k_target))) && mv_.get(k_onHitEffects).some([&](const V& e_, const V&) -> bool { return (e_.get(k_type).is(s_heal) && e_.get(k_target).is(s_target)); })) && (ally_.get(k_hp).n() < (ally_.get(k_maxHp).n() * 0.6)))) { attacks_.push({V::rec().p(k_a, V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, moveIndex_).p(k_target, ref_({ally_})).p(k_mega, V(mega_))).p(k_hint, V(60.0))}); } return V(); };
  const V valid_ = Battle_validMoves(b_, {c_});
  for (js::Iter it5(valid_); it5.next();) { const V i_ = it5.value();
    add_({GameData_getMove(b_.get(k_data), {c_.get(k_ref).get(k_moves).at(i_).get(k_id)}), i_, V(false)});
  }
  const V crystal_ = Battle_crystalOf(b_, {c_});
  if (crystal_.b()) { crystal_.get(k_moves).nnV([&] { return c_.get(k_ref).get(k_moves); }).forEach([&](const V& __, const V& i_) -> void { if (Battle_canZ(b_, {c_, i_}).b()) { add_({Battle_zForm(b_, {c_, i_}), i_, V(true)}); } }); }
  attacks_.sort([&](const V& x_, const V& y_) -> double { return (y_.get(k_hint).n() - x_.get(k_hint).n()); });
  const V out_ = attacks_.slice(0.0, most_.n());
  if ((Battle_canTera(b_, {c_}).b() && (c_.get(k_side).eqN(0.0) || Battle_teraPlanned(b_, {c_}).b()))) {
    for (js::Iter it6(attacks_.slice(0.0, 2.0)); it6.next();) { const V o_ = it6.value();
      if ((o_.get(k_a).get(k_kind).is(s_move) && !o_.get(k_a).get(k_z).b())) { out_.push({V::rec().p(k_a, V::rec().spread(o_.get(k_a)).p(k_mega, V(false)).p(k_tera, V(true))).p(k_hint, o_.get(k_hint).add(V(5.0)))}); }
    }
  }
  if (!js::truthy(out_.len())) { out_.push({V::rec().p(k_a, V::rec().p(k_kind, s_move).p(k_slot, slot_).p(k_moveIndex, valid_.at(0.0).nn(V(0.0))).p(k_target, (foes_.at(0.0).b() ? ref_({foes_.at(0.0)}) : V())).p(k_mega, V(mega_))).p(k_hint, V(0.0))}); }
  if ((Battle_canSwitchOut(b_, {c_}).b() && js::truthy(foes_.len()))) {
    const V bench_ = Battle_benchOf(b_, {c_}).mapV([&](const V& i_, const V&) -> V { return V::rec().p(k_i, i_).p(k_worth, V(js::NN{foes_.reduce([&](const V& n_, const V& f_, const V&) -> V { return n_.add(f_matchUp({b_, Battle_ownSide(b_, {c_}).get(k_party).at(i_), f_})); }, V(0.0)).n(), foes_.len()}.div())); });
    bench_.sort([&](const V& x_, const V& y_) -> double { return (y_.get(k_worth).n() - x_.get(k_worth).n()); });
    for (js::Iter it7(bench_.slice(0.0, 3.0)); it7.next();) { const V x_ = it7.value();
      out_.push({V::rec().p(k_a, V::rec().p(k_kind, s_switch).p(k_slot, slot_).p(k_partyIndex, x_.get(k_i))).p(k_hint, V((((20.0 * x_.get(k_worth).n()) + (danger_ * 0.45)) - 12.0)))});
    }
  }
  return out_; return V();
}
}  // namespace gen
}  // namespace ashveil
