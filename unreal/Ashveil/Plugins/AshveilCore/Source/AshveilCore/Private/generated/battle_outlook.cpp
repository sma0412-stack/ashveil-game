// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_newBook(const Args& a) {
  return V::rec().p(k_tolls, V::map()).p(k_kits, V::map()); return V();
}

V f_outlook(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& book_ = a[2];
  if (b_.get(k_ended).b()) { return (b_.get(k_winner).eq(side_) ? V(1.0) : (b_.get(k_winner).isNull() ? V(0.5) : V(0.0))); }
  const V a_ = f_setUp({b_, book_}); const V mine_ = a_.get(k_sides).at(0.0); const V theirs_ = a_.get(k_sides).at(1.0);
  double out_ = 0.0; double answers_ = 0.0; double asked_ = 0.0;
  for (js::Iter it1(c_LUCK()); it1.next();) { const V m_ = it1.at(0); const V o_ = it1.at(1);
    out_ = out_ + js::NN{f_fightOut({a_, m_, o_}).n(), c_LUCK().len()}.div();
  }
  const V top_ = theirs_.mapV([&](const V&, const V&) -> V { return V(-1.0); }); const V against_ = mine_.mapV([&](const V&, const V&) -> V { return V(-1.0); });
  { double i_ = 0.0; for (; (i_ < mine_.len()); i_++) { { double j_ = 0.0; for (; (j_ < theirs_.len()); j_++) {
          const V d_ = f_match({a_, V(0.0), V(i_), V(j_), mine_.at(i_).get(k_hp), theirs_.at(j_).get(k_hp), mine_.at(i_).get(k_stages), theirs_.at(j_).get(k_stages), V(1.0), V(1.0), V(0.0)});
          top_.putAt(V(j_), V(js::maxOf({top_.at(j_).n(), d_.n()})));
          against_.putAt(V(i_), V(js::maxOf({against_.at(i_).n(), -d_.n()})));
        } } } }
  for (js::Iter it2(top_); it2.next();) { const V d_ = it2.value();
    answers_ = answers_ + (d_.n() / top_.len());
  }
  for (js::Iter it3(against_); it3.next();) { const V d_ = it3.value();
    asked_ = asked_ + (d_.n() / against_.len());
  }
  const double n_ = (js::NN{js::NN{(0.8 * js::NN{f_left({mine_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_hp); })}).n(), f_left({theirs_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_hp); })}).n()}.sub()), (0.5 * out_)}.add(), (1.5 * (answers_ - asked_))}.add() / 2.0); const double p_ = (0.5 * (1.0 + (n_ / std::sqrt((1.0 + (n_ * n_))))));
  return (side_.eqN(0.0) ? V(p_) : V((1.0 - p_))); return V();
}

V f_standIn(const Args& a) {
  const V& b_ = a[0]; const V& side_ = a[1]; const V& bench_ = a[2];
  if ((bench_.len() < 2.0)) { return bench_.at(0.0); }
  const V s_ = b_.get(k_sides).at(side_); const V book_ = b_.get(k_book).nnV([&] { return f_newBook({}); }); const double place_ = s_.get(k_active).findIndex([&](const V& c_, const V&) -> bool { return (!c_.b() || c_.get(k_fainted).b()); });
  V best_ = bench_.at(0.0); V top_ = V(-INFINITY);
  if ((b_.get(k_book).b() || (place_ < 0.0))) {
    const V a_ = f_setUp({b_, book_}); const V foes_ = a_.get(k_at).at((1.0 - side_.n())).filter([&](const V& j_, const V&) -> bool { return (j_.n() >= 0.0); });
    for (js::Iter it1(bench_); it1.next();) { const V i_ = it1.value();
      const double at_ = a_.get(k_sides).at(side_).findIndex([&](const V& f2_, const V&) -> bool { return f2_.get(k_c).eq(s_.get(k_party).at(i_)); }); const V f_ = a_.get(k_sides).at(side_).at(at_);
      V score_ = (js::truthy(foes_.len()) ? V(0.0) : f_.get(k_hp));
      for (js::Iter it2(foes_); it2.next();) { const V j_ = it2.value();
        const V t_ = a_.get(k_sides).at((1.0 - side_.n())).at(j_);
        score_ = score_.add(f_duel({a_, side_, V(at_), j_, V((f_.get(k_hp).n() - f_.get(k_entry).n())), t_.get(k_hp), f_.get(k_stages), t_.get(k_stages), V(1.0), V(1.0), V(0.0)}));
      }
      if ((score_.n() > top_.n())) {
        top_ = score_;
        best_ = i_;
      }
    }
    return best_;
  }
  const V was_ = s_.get(k_active).at(place_);
  for (js::Iter it3(bench_); it3.next();) { const V i_ = it3.value();
    s_.get(k_active).putAt(V(place_), s_.get(k_party).at(i_));
    const V n_ = f_outlook({b_, side_, book_});
    if ((n_.n() > top_.n())) {
      top_ = n_;
      best_ = i_;
    }
  }
  s_.get(k_active).putAt(V(place_), was_);
  return best_; return V();
}

V f_setUp(const Args& a) {
  const V& b_ = a[0]; const V& book_ = a[1];
  const V field_ = js::cat({"@", b_.get(k_weather).oget(k_id).nn(s_), "|", Battle_partsKey(b_, {}), "|", b_.get(k_pseudo).get(k_size)});
  const V sides_ = b_.get(k_sides).mapV([&](const V& s_, const V&) -> V { const V list_ = V::arr({});
    s_.get(k_party).forEach([&](const V& c_, const V& i_) -> void { if (c_.get(k_able).b()) { list_.push({f_fighter({b_, book_, c_, i_, V(s_.get(k_active).includes(c_))})}); } });
    return list_; return V(); });
  for (js::Iter it1(V::arr({V(0.0), V(1.0)})); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(sides_.at(s_)); it2.next();) { const V u_ = it2.value();
      for (js::Iter it3(sides_.at((1.0 - s_.n()))); it3.next();) { const V t_ = it3.value();
        const V key_ = js::cat({u_.get(k_label), ">", t_.get(k_label), field_});
        V list_ = book_.get(k_tolls).mGet(key_);
        if (!list_.b()) {
          list_ = f_tollsOn({b_, u_.get(k_c), t_.get(k_c)});
          book_.get(k_tolls).mSet(key_, list_);
        }
        u_.get(k_tolls).push({list_});
      }
    }
  }
  const V walls_ = b_.get(k_sides).mapV([&](const V& s_, const V&) -> V { const V w_ = V::rec().p(k_physical, V(1.0)).p(k_special, V(1.0)).p(k_turns, V(0.0));
    for (js::Iter it5(s_.get(k_conditions)); it5.next();) { const V id_ = it5.at(0); const V turns_ = it5.at(1);
      const V r_ = b_.get(k_data).get(k_sideConditions).mGet(id_).oget(k_damageReduction);
      if ((!r_.b() || r_.get(k_superEffective).b())) { continue; }
      const V m_ = ((s_.get(k_active).len() > 1.0) ? V((2.0 / 3.0)) : r_.get(k_multiplier));
      if (!r_.get(k_category).is(s_special)) { w_.put(k_physical, m_); }
      if (!r_.get(k_category).is(s_physical)) { w_.put(k_special, m_); }
      w_.put(k_turns, V(js::maxOf({w_.get(k_turns).n(), turns_.n()})));
    }
    return w_; return V(); });
  const V wind_ = b_.get(k_sides).mapV([&](const V& s_, const V&) -> V { double n_ = 0.0;
    for (js::Iter it7(s_.get(k_conditions)); it7.next();) { const V id_ = it7.at(0); const V turns_ = it7.at(1);
      if ((js::nnN(b_.get(k_data).get(k_sideConditions).mGet(id_).oget(k_speedMultiplier), 1.0) > 1.0)) { n_ = js::maxOf({n_, turns_.n()}); }
    }
    return V(n_); return V(); });
  double reversed_ = 0.0;
  for (js::Iter it8(b_.get(k_pseudo)); it8.next();) { const V id_ = it8.at(0); const V turns_ = it8.at(1);
    if (b_.get(k_data).get(k_pseudo).mGet(id_).oget(k_reverseSpeedOrder).b()) { reversed_ = js::maxOf({reversed_, turns_.n()}); }
  }
  return V::rec().p(k_sides, sides_).p(k_at, b_.get(k_sides).mapV([&](const V& s_, const V& k_) -> V { return s_.get(k_active).mapV([&](const V& c_, const V&) -> V { return V(sides_.at(k_).findIndex([&](const V& f_, const V&) -> bool { return f_.get(k_c).eq(c_); })); }); })).p(k_walls, walls_).p(k_wind, wind_).p(k_reversed, V(reversed_)); return V();
}

const V& c_LUCK() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({V::arr({V(1.0), V(1.0)}), V::arr({V(0.8), V(1.2)}), V::arr({V(1.2), V(0.8)}), V::arr({V(0.9), V(1.1)}), V::arr({V(1.1), V(0.9)})}); }(); return v; }

V f_fightOut(const Args& a) {
  const V& a_ = a[0]; const V& m_ = a[1]; const V& o_ = a[2];
  const V f_ = V::rec().p(k_hp, a_.get(k_sides).mapV([&](const V& l_, const V&) -> V { return l_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_hp); }); })).p(k_drift, a_.get(k_sides).mapV([&](const V& l_, const V&) -> V { return l_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_drift); }); })).p(k_idle, a_.get(k_sides).mapV([&](const V& l_, const V&) -> V { return l_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_idle); }); })).p(k_tough, a_.get(k_sides).mapV([&](const V& l_, const V&) -> V { return l_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_tough); }); })).p(k_stages, a_.get(k_sides).mapV([&](const V& l_, const V&) -> V { return l_.mapV([&](const V& x_, const V&) -> V { return x_.get(k_stages); }); })).p(k_raised, a_.get(k_sides).mapV([&](const V& l_, const V&) -> V { return l_.mapV([&](const V&, const V&) -> V { return V(0.0); }); })).p(k_at, a_.get(k_at).mapV([&](const V& l_, const V&) -> V { return l_.slice(); })).p(k_turn, V(0.0)).p(k_scale, V::arr({m_, o_}));
  {  for (; (f_.get(k_turn).n() < 30.0); f_.inc(k_turn, 1.0)) {
      { double s_ = 0.0; for (; (s_ < 2.0); s_++) { { double p_ = 0.0; for (; (p_ < f_.get(k_at).at(s_).len()); p_++) {
              const V i_ = f_.get(k_at).at(s_).at(p_);
              if (((i_.n() >= 0.0) && (f_.get(k_hp).at(s_).at(i_).n() > 0.0))) { continue; }
              const V next_ = f_nextUp({a_, f_, V(s_)});
              f_.get(k_at).at(s_).putAt(V(p_), next_);
              if (((next_.n() >= 0.0) && (a_.get(k_sides).at(s_).at(next_).get(k_entry).n() > 0.0))) {
                f_.get(k_hp).at(s_).putAt(next_, V(js::maxOf({0.01, (f_.get(k_hp).at(s_).at(next_).n() - a_.get(k_sides).at(s_).at(next_).get(k_entry).n())})));
                f_.get(k_tough).at(s_).putAt(next_, V(false));
              }
            } } } }
      if ((!f_.get(k_at).at(0.0).some([&](const V& i_, const V&) -> bool { return (i_.n() >= 0.0); }) || !f_.get(k_at).at(1.0).some([&](const V& i_, const V&) -> bool { return (i_.n() >= 0.0); }))) { break; }
      const V order_ = V::arr({});
      { double s_ = 0.0; for (; (s_ < 2.0); s_++) { for (js::Iter it1(f_.get(k_at).at(s_)); it1.next();) { const V i_ = it1.value();
            if ((i_.n() < 0.0)) { continue; }
            if ((f_.get(k_idle).at(s_).at(i_).n() > 0.0)) {
              f_.get(k_idle).at(s_).incAt(i_, -1.0);
              continue;
            }
            double quick_ = 0.0;
            for (js::Iter it2(f_.get(k_at).at((1.0 - s_))); it2.next();) { const V j_ = it2.value();
              if ((j_.n() >= 0.0)) {
                const V k_ = f_pick({a_, V(s_), i_, j_, f_.get(k_hp).at((1.0 - s_)).at(j_), f_.get(k_stages).at(s_).at(i_), f_.get(k_stages).at((1.0 - s_)).at(j_), f_.get(k_scale).at(s_), f_.get(k_turn)});
                if ((k_.n() >= 0.0)) { quick_ = js::maxOf({quick_, a_.get(k_sides).at(s_).at(i_).get(k_kit).at(k_).get(k_quick).n()}); }
              }
            }
            order_.push({V::rec().p(k_s, V(s_)).p(k_i, i_).p(k_quick, V(quick_)).p(k_speed, f_pace({a_, V(s_), i_, f_.get(k_stages).at(s_).at(i_), f_.get(k_turn)}))});
          } } }
      order_.sort([&](const V& x_, const V& y_) -> double { return V((y_.get(k_quick).n() - x_.get(k_quick).n())).orV([&] { return V((y_.get(k_speed).n() - x_.get(k_speed).n())); }).n(); });
      for (js::Iter it3(order_); it3.next();) { const V x_ = it3.value();
        if ((f_.get(k_hp).at(x_.get(k_s)).at(x_.get(k_i)).n() > 0.0)) { f_acts({a_, f_, x_.get(k_s), x_.get(k_i)}); }
      }
      { double s_ = 0.0; for (; (s_ < 2.0); s_++) { for (js::Iter it4(f_.get(k_at).at(s_)); it4.next();) { const V i_ = it4.value();
            if (((i_.n() >= 0.0) && (f_.get(k_hp).at(s_).at(i_).n() > 0.0))) {
              f_.get(k_hp).at(s_).putAt(i_, V(js::minOf({js::maxOf({1.0, f_.get(k_hp).at(s_).at(i_).n()}), f_.get(k_hp).at(s_).at(i_).add(f_.get(k_drift).at(s_).at(i_)).n()})));
              f_.get(k_drift).at(s_).updAt(i_, [&](const V& old5) { return V(old5.n() - a_.get(k_sides).at(s_).at(i_).get(k_worse).n()); });
            }
          } } }
    } }
  const double n_ = js::NN{f_left({f_.get(k_hp).at(0.0)}).n(), f_left({f_.get(k_hp).at(1.0)}).n()}.sub();
  return V((n_ + ((n_ > 0.0) ? 0.5 : ((n_ < 0.0) ? -0.5 : 0.0)))); return V();
}

V f_match(const Args& a) {
  const V& a_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& j_ = a[3]; const V& mine_ = a[4]; const V& theirs_ = a[5]; const V& us_ = a[6]; const V& them_ = a[7]; const V& m_ = a[8]; const V& o_ = a[9]; const V& turn_ = a[10];
  const V d_ = f_duel({a_, s_, i_, j_, mine_, theirs_, us_, them_, m_, o_, turn_});
  return (a_.get(k_sides).at((1.0 - s_.n())).at(j_).get(k_raise).b() ? V(((d_.n() - f_duel({a_, V((1.0 - s_.n())), j_, i_, theirs_, mine_, them_, us_, o_, m_, turn_}).n()) / 2.0)) : d_); return V();
}

V f_left(const Args& a) {
  const V& hp_ = a[0];
  double n_ = 0.0;
  for (js::Iter it1(hp_); it1.next();) { const V h_ = it1.value();
    if ((h_.n() > 0.0)) { n_ = n_ + (0.35 + (0.65 * h_.n())); }
  }
  return V(n_); return V();
}

V f_duel(const Args& a) {
  const V& a_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& j_ = a[3]; const V& mine_ = a[4]; const V& theirs_ = a[5]; const V& us_ = a[6]; const V& them_ = a[7]; const V& m_ = a[8]; const V& o_ = a[9]; const V& turn_ = a[10];
  V best_ = f_brawl({a_, s_, i_, j_, mine_, theirs_, us_, them_, m_, o_, turn_});
  const V raise_ = a_.get(k_sides).at(s_).at(i_).get(k_raise);
  if ((!raise_.b() || a_.get(k_sides).at(s_).at(i_).get(k_idle).b())) { return best_; }
  V hp_ = mine_; V now_ = us_;
  { double k_ = 0.0; for (; ((k_ < 2.0) && (hp_.n() > 0.0)); k_++) {
      const V l_ = f_pick({a_, V((1.0 - s_.n())), j_, i_, hp_, them_, now_, o_, turn_});
      now_ = f_raisedBy({now_, raise_});
      if (((l_.n() >= 0.0) && !a_.get(k_sides).at((1.0 - s_.n())).at(j_).get(k_idle).b())) { hp_ = V(hp_.n() - (f_hit({a_, V((1.0 - s_.n())), j_, i_, l_, them_, now_, turn_}).n() * o_.n())); }
      if ((hp_.n() > 0.0)) { best_ = V(js::maxOf({best_.n(), f_brawl({a_, s_, i_, j_, hp_, theirs_, now_, them_, m_, o_, turn_}).n()})); }
    } }
  return best_; return V();
}

V f_fighter(const Args& a) {
  const V& b_ = a[0]; const V& book_ = a[1]; const V& c_ = a[2]; const V& index_ = a[3]; const V& active_ = a[4];
  const V moves_ = (c_.get(k_transformed).b() ? c_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { return m_.get(k_id); }).join(s__6) : s_); const V held_ = Battle_heldOf(b_, {c_}); const bool safe_ = !!c_.get(k_hooks).get(k_magicGuard).b();
  const V label_ = js::cat({c_.get(k_side), index_, ":", c_.get(k_formId), ":", c_.get(k_ability), ":", c_.get(k_item).nn(s_), ":", c_.get(k_types).join(s_), ":", c_.get(k_status).nn(s_), moves_}); const V kits_ = js::cat({c_.get(k_side), index_, moves_});
  V kit_ = book_.get(k_kits).mGet(kits_);
  if (!kit_.b()) {
    kit_ = c_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { return f_kitOf({b_, GameData_getMove(b_.get(k_data), {m_.get(k_id)})}); });
    book_.get(k_kits).mSet(kits_, kit_);
  }
  V drift_ = V(0.0); double worse_ = 0.0; double rate_ = 1.0; double idle_ = 0.0;
  if ((c_.get(k_hooks).get(k_poisonHeal).b() && (c_.get(k_status).is(s_psn) || c_.get(k_status).is(s_tox)))) { drift_ = drift_.add(V((1.0 / 8.0))); } else if ((!safe_ && c_.get(k_status).is(s_psn))) { drift_ = V(drift_.n() - (1.0 / 8.0)); } else if ((!safe_ && c_.get(k_status).is(s_tox))) {
    drift_ = V(drift_.n() - (V(1.0).add((active_.b() ? c_.get(k_toxicCounter) : V(0.0))).n() / 16.0));
    worse_ = (1.0 / 16.0);
  } else if ((!safe_ && c_.get(k_status).is(s_brn))) { drift_ = V(drift_.n() - (1.0 / 16.0)); }
  if (c_.get(k_status).is(s_par)) { rate_ = rate_ * 0.75; }
  if (c_.get(k_status).is(s_slp)) { idle_ = js::maxOf({1.0, c_.get(k_sleepTurns).n()}); } else if (c_.get(k_status).is(s_frz)) { idle_ = 3.0; }
  if ((held_.oget(k_endOfTurnHealPercent).b() && (!held_.get(k_endOfTurnHealTypes).b() || held_.get(k_endOfTurnHealTypes).some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); })))) { drift_ = drift_.add(f_frac({held_.get(k_endOfTurnHealPercent)})); }
  V entry_ = V(0.0);
  if (active_.b()) {
    for (js::Iter it1(c_.get(k_volatiles), js::Iter::Keys); it1.next();) { const V id_ = it1.value();
      const V d_ = b_.get(k_data).get(k_volatiles).mGet(id_);
      if ((d_.oget(k_residual).oget(k_damagePercent).b() && !safe_)) { drift_ = V(drift_.n() - f_frac({d_.get(k_residual).get(k_damagePercent)}).n()); }
      if (d_.oget(k_residual).oget(k_healPercent).b()) { drift_ = drift_.add(f_frac({d_.get(k_residual).get(k_healPercent)})); }
      if (d_.oget(k_selfHit).b()) { rate_ = rate_ * (1.0 - f_frac({d_.get(k_selfHit).get(k_chance)}).n()); }
    }
    if (c_.get(k_volatiles).has(s_recharge)) { idle_++; }
  } else if ((!safe_ && !held_.oget(k_hazardImmune).b())) {
    for (js::Iter it2(Battle_ownSide(b_, {c_}).get(k_hazards)); it2.next();) { const V id_ = it2.at(0); const V layers_ = it2.at(1);
      const V d_ = b_.get(k_data).get(k_hazards).mGet(id_);
      if ((!d_.b() || (d_.get(k_groundedOnly).b() && !Battle_isGrounded(b_, {c_}).b()))) { continue; }
      entry_ = entry_.add((d_.get(k_kind).is(s_typeScaled) ? V(js::NN{js::nnN(d_.get(k_basePercent), 0.0), Battle_effectiveness(b_, {d_.get(k_type).nn(s_), c_}).n()}.mul()) : js::opt(d_.get(k_layerPercents), [&](const V& o3) { return o3.at((js::minOf({layers_.n(), d_.get(k_layerPercents).len()}) - 1.0)); }).nn(V(0.04))));
    }
  }
  const V usable_ = (active_.b() ? Battle_validMoves(b_, {c_}) : c_.get(k_ref).get(k_moves).mapV([&](const V& __, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { return (c_.get(k_ref).get(k_moves).at(i_).get(k_pp).n() > 0.0); }));
  const auto hits_ = [&](const Args& a) -> bool { const V& physical_ = a[0]; return c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return b_.get(k_data).get(k_moves).mGet(m_.get(k_id)).oget(k_category).eq((physical_.b() ? s_physical : s_special)); }); };
  V raise_ = V::null(); double mend_ = 0.0; V most_ = V(0.0);
  for (js::Iter it4(usable_); it4.next();) { const V i_ = it4.value();
    const V k_ = kit_.at(i_); const V up_ = k_.get(k_raise);
    mend_ = js::maxOf({mend_, k_.get(k_mend).n()});
    if (!up_.b()) { continue; }
    const V worth_ = (hits_({V(true)}) ? up_.at(0.0) : V(0.0)).add((hits_({V(false)}) ? up_.at(2.0) : V(0.0))).add(V((0.6 * up_.at(1.0).add(up_.at(3.0)).n()))).add(V((0.8 * up_.at(4.0).n())));
    if ((worth_.n() > most_.n())) {
      most_ = worth_;
      raise_ = up_;
    }
  }
  return V::rec().p(k_c, c_).p(k_label, label_).p(k_hp, V((c_.get(k_hp).n() / c_.get(k_maxHp).n())).add(c_.get(k_shields))).p(k_entry, entry_).p(k_speed, V(js::NN{Battle_speed(b_, {c_}).n(), f_stageFactor({c_.get(k_boosts).get(k_spe)}).n()}.div())).p(k_drift, drift_).p(k_worse, V(worse_)).p(k_idle, V(idle_)).p(k_rate, V(rate_)).p(k_tough, V((c_.get(k_hp).eq(c_.get(k_maxHp)) && (!!c_.get(k_hooks).get(k_sturdy).b() || !!held_.oget(k_surviveAtFullHp).b())))).p(k_stages, c_STATS().mapV([&](const V& k_, const V&) -> V { return c_.get(k_boosts).at(k_); })).p(k_kit, kit_).p(k_moves, usable_.filter([&](const V& i_, const V&) -> bool { return (c_.get(k_ref).get(k_moves).at(i_).b() && !GameData_getMove(b_.get(k_data), {c_.get(k_ref).get(k_moves).at(i_).get(k_id)}).get(k_category).is(s_status)); })).p(k_raise, raise_).p(k_mend, V(mend_)).p(k_tolls, V::arr({})); return V();
}

V f_tollsOn(const Args& a) {
  const V& b_ = a[0]; const V& u_ = a[1]; const V& t_ = a[2];
  const V ub_ = u_.get(k_boosts); const V tb_ = t_.get(k_boosts); const V side_ = Battle_ownSide(b_, {t_}); const V kept_ = side_.get(k_conditions);
  u_.put(k_boosts, V::rec().spread(c_EVEN()));
  t_.put(k_boosts, V::rec().spread(c_EVEN()));
  side_.put(k_conditions, V::map());
  const V out_ = u_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { const V mv_ = GameData_getMove(b_.get(k_data), {m_.get(k_id)});
    return (((((mv_.get(k_category).is(s_status) || mv_.get(k_userFaints).b()) || mv_.get(k_firstTurnOnly).b()) || mv_.get(k_fixedDamage).oget(k_kind).is(s_userHp)) || mv_.get(k_fixedDamage).oget(k_kind).is(s_counter)) ? V(0.0) : V(js::NN{f_expected({b_, u_, t_, mv_}).n(), t_.get(k_maxHp).n()}.div())); return V(); });
  u_.put(k_boosts, ub_);
  t_.put(k_boosts, tb_);
  side_.put(k_conditions, kept_);
  return out_; return V();
}

V f_nextUp(const Args& a) {
  const V& a_ = a[0]; const V& f_ = a[1]; const V& s_ = a[2];
  double best_ = -1.0; V top_ = V(-INFINITY);
  { double i_ = 0.0; for (; (i_ < a_.get(k_sides).at(s_).len()); i_++) {
      if (((f_.get(k_hp).at(s_).at(i_).n() <= 0.0) || f_.get(k_at).at(s_).includes(V(i_)))) { continue; }
      V score_ = V(0.0); double n_ = 0.0;
      for (js::Iter it1(f_.get(k_at).at((1.0 - s_.n()))); it1.next();) { const V j_ = it1.value();
        if (((j_.n() >= 0.0) && (f_.get(k_hp).at((1.0 - s_.n())).at(j_).n() > 0.0))) {
          score_ = score_.add(f_duel({a_, s_, V(i_), j_, V((f_.get(k_hp).at(s_).at(i_).n() - a_.get(k_sides).at(s_).at(i_).get(k_entry).n())), f_.get(k_hp).at((1.0 - s_.n())).at(j_), f_.get(k_stages).at(s_).at(i_), f_.get(k_stages).at((1.0 - s_.n())).at(j_), f_.get(k_scale).at(s_), f_.get(k_scale).at((1.0 - s_.n())), f_.get(k_turn)}));
          n_++;
        }
      }
      if (!js::truthy(n_)) { score_ = f_.get(k_hp).at(s_).at(i_); }
      if ((score_.n() > top_.n())) {
        top_ = score_;
        best_ = i_;
      }
    } }
  return V(best_); return V();
}

V f_pick(const Args& a) {
  const V& a_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& j_ = a[3]; const V& hp_ = a[4]; const V& us_ = a[5]; const V& them_ = a[6]; const V& scale_ = a[7]; const V& turn_ = a[8];
  V best_ = V(-1.0); V most_ = V(0.0);
  for (js::Iter it1(a_.get(k_sides).at(s_).at(i_).get(k_moves)); it1.next();) { const V k_ = it1.value();
    const double n_ = (f_hit({a_, s_, i_, j_, k_, us_, them_, turn_}).n() * scale_.n()); const V x_ = ((n_ >= hp_.n()) ? V(2.0).add(a_.get(k_sides).at(s_).at(i_).get(k_kit).at(k_).get(k_quick)) : V(n_));
    if ((x_.n() > most_.n())) {
      most_ = x_;
      best_ = k_;
    }
  }
  return best_; return V();
}

V f_pace(const Args& a) {
  const V& a_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& us_ = a[3]; const V& turn_ = a[4];
  const V wind_ = a_.get(k_wind).at(s_); const double n_ = js::NN{js::NN{a_.get(k_sides).at(s_).at(i_).get(k_speed).n(), f_stageFactor({us_.at(4.0)}).n()}.mul(), (((wind_.n() > 0.0) && (turn_.n() >= wind_.n())) ? 2.0 : 1.0)}.div();
  return ((a_.get(k_reversed).n() > turn_.n()) ? V(-n_) : V(n_)); return V();
}

V f_acts(const Args& a) {
  const V& a_ = a[0]; const V& f_ = a[1]; const V& s_ = a[2]; const V& i_ = a[3];
  const double o_ = (1.0 - s_.n()); const V foes_ = f_.get(k_at).at(o_).filter([&](const V& j_, const V&) -> bool { return ((j_.n() >= 0.0) && (f_.get(k_hp).at(o_).at(j_).n() > 0.0)); }); const V u_ = a_.get(k_sides).at(s_).at(i_); const double share_ = ((foes_.len() > 1.0) ? 0.75 : 1.0); const V us_ = f_.get(k_stages).at(s_).at(i_);
  V best_ = V(-1.0); V on_ = V(-1.0); V most_ = V(0.0); bool fells_ = false;
  for (js::Iter it1(foes_); it1.next();) { const V j_ = it1.value();
    const V k_ = f_pick({a_, s_, i_, j_, f_.get(k_hp).at(o_).at(j_), us_, f_.get(k_stages).at(o_).at(j_), f_.get(k_scale).at(s_), f_.get(k_turn)});
    if ((k_.n() < 0.0)) { continue; }
    V n_ = V(0.0); bool ko_ = false;
    for (js::Iter it2((u_.get(k_kit).at(k_).get(k_wide).b() ? foes_ : V::arr({j_}))); it2.next();) { const V x_ = it2.value();
      const double h_ = js::NN{js::NN{f_hit({a_, s_, i_, x_, k_, us_, f_.get(k_stages).at(o_).at(x_), f_.get(k_turn)}).n(), f_.get(k_scale).at(s_).n()}.mul(), (u_.get(k_kit).at(k_).get(k_wide).b() ? share_ : 1.0)}.mul();
      if ((h_ >= f_.get(k_hp).at(o_).at(x_).n())) { ko_ = true; }
      n_ = n_.add(((h_ >= f_.get(k_hp).at(o_).at(x_).n()) ? f_.get(k_hp).at(o_).at(x_).add(V(0.4)) : V(h_)));
    }
    if ((n_.n() > most_.n())) {
      most_ = n_;
      best_ = k_;
      on_ = j_;
      fells_ = ko_;
    }
  }
  if ((!fells_ && (u_.get(k_raise).b() || u_.get(k_mend).b()))) {
    double takes_ = 0.0;
    for (js::Iter it3(foes_); it3.next();) { const V j_ = it3.value();
      const V l_ = f_pick({a_, V(o_), j_, i_, f_.get(k_hp).at(s_).at(i_), f_.get(k_stages).at(o_).at(j_), us_, f_.get(k_scale).at(o_), f_.get(k_turn)});
      if ((l_.n() >= 0.0)) { takes_ = takes_ + js::NN{f_hit({a_, V(o_), j_, i_, l_, f_.get(k_stages).at(o_).at(j_), us_, f_.get(k_turn)}).n(), f_.get(k_scale).at(o_).n()}.mul(); }
    }
    if (((u_.get(k_mend).n() > takes_) && (f_.get(k_hp).at(s_).at(i_).n() < 0.55))) {
      f_.get(k_hp).at(s_).putAt(i_, V(js::minOf({1.0, f_.get(k_hp).at(s_).at(i_).add(u_.get(k_mend)).n()})));
      return V();
    }
    if (((u_.get(k_raise).b() && (f_.get(k_raised).at(s_).at(i_).n() < 2.0)) && (f_.get(k_hp).at(s_).at(i_).n() > (takes_ * 2.2)))) {
      f_.get(k_stages).at(s_).putAt(i_, f_raisedBy({us_, u_.get(k_raise)}));
      f_.get(k_raised).at(s_).incAt(i_, 1.0);
      return V();
    }
  }
  if ((best_.n() < 0.0)) { return V(); }
  const V kit_ = u_.get(k_kit).at(best_);
  double dealt_ = 0.0;
  for (js::Iter it4((kit_.get(k_wide).b() ? foes_ : V::arr({on_}))); it4.next();) { const V j_ = it4.value();
    const double h_ = js::minOf({f_.get(k_hp).at(o_).at(j_).n(), js::NN{js::NN{f_hit({a_, s_, i_, j_, best_, us_, f_.get(k_stages).at(o_).at(j_), f_.get(k_turn)}).n(), f_.get(k_scale).at(s_).n()}.mul(), (kit_.get(k_wide).b() ? share_ : 1.0)}.mul()}); const V holds_ = f_.get(k_tough).at(o_).at(j_).andV([&] { return V((h_ >= f_.get(k_hp).at(o_).at(j_).n())); });
    dealt_ = dealt_ + ((h_ * a_.get(k_sides).at(o_).at(j_).get(k_c).get(k_maxHp).n()) / u_.get(k_c).get(k_maxHp).n());
    f_.get(k_hp).at(o_).putAt(j_, (holds_.b() ? V(0.01) : V((f_.get(k_hp).at(o_).at(j_).n() - h_))));
    f_.get(k_tough).at(o_).putAt(j_, V(false));
  }
  f_.get(k_hp).at(s_).putAt(i_, V(js::minOf({js::maxOf({1.0, f_.get(k_hp).at(s_).at(i_).n()}), f_.get(k_hp).at(s_).at(i_).add(V((dealt_ * (kit_.get(k_drain).n() - kit_.get(k_recoil).n())))).n()}))); return V();
}

V f_brawl(const Args& a) {
  const V& a_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& j_ = a[3]; const V& mine_ = a[4]; const V& theirs_ = a[5]; const V& us_ = a[6]; const V& them_ = a[7]; const V& m_ = a[8]; const V& o_ = a[9]; const V& turn_ = a[10];
  if ((mine_.n() <= 0.0)) { return V(-theirs_.n()); }
  const V u_ = a_.get(k_sides).at(s_).at(i_); const V t_ = a_.get(k_sides).at((1.0 - s_.n())).at(j_); const V k_ = f_pick({a_, s_, i_, j_, theirs_, us_, them_, m_, turn_}); const V l_ = f_pick({a_, V((1.0 - s_.n())), j_, i_, mine_, them_, us_, o_, turn_});
  const double gives_ = ((k_.n() < 0.0) ? 0.0 : (f_hit({a_, s_, i_, j_, k_, us_, them_, turn_}).n() * m_.n())); const double takes_ = ((l_.n() < 0.0) ? 0.0 : (f_hit({a_, V((1.0 - s_.n())), j_, i_, l_, them_, us_, turn_}).n() * o_.n()));
  const V need_ = ((gives_ > 0.0) ? V(std::ceil((theirs_.n() / gives_))).add(u_.get(k_idle)).add(V((t_.get(k_tough).b() ? 1.0 : 0.0))) : V(99.0)); const V last_ = ((takes_ > 0.0) ? V(std::ceil((mine_.n() / takes_))).add(t_.get(k_idle)).add(V((u_.get(k_tough).b() ? 1.0 : 0.0))) : V(99.0));
  if (((need_.n() >= 99.0) && (last_.n() >= 99.0))) { return V(0.0); }
  const V quick_ = (((k_.n() >= 0.0) && need_.eqN(1.0)) ? u_.get(k_kit).at(k_).get(k_quick) : V(0.0)); const V their_ = (((l_.n() >= 0.0) && last_.eqN(1.0)) ? t_.get(k_kit).at(l_).get(k_quick) : V(0.0));
  const bool first_ = (!quick_.eq(their_) ? (quick_.n() > their_.n()) : js::NN{f_pace({a_, s_, i_, us_, turn_}).n(), f_pace({a_, V((1.0 - s_.n())), j_, them_, turn_}).n()}.gt());
  if ((first_ ? (need_.n() <= last_.n()) : (need_.n() < last_.n()))) { return V(js::maxOf({0.01, (mine_.n() - (takes_ * js::maxOf({0.0, ((first_ ? (need_.n() - 1.0) : need_.n()) - t_.get(k_idle).n())})))})); }
  return V(-js::maxOf({0.01, (theirs_.n() - (gives_ * js::maxOf({0.0, ((first_ ? last_.n() : (last_.n() - 1.0)) - u_.get(k_idle).n())})))})); return V();
}

V f_raisedBy(const Args& a) {
  const V& stages_ = a[0]; const V& raise_ = a[1];
  return stages_.mapV([&](const V& n_, const V& k_) -> V { return V(js::maxOf({-6.0, js::minOf({6.0, n_.add(raise_.at(k_)).n()})})); }); return V();
}

V f_hit(const Args& a) {
  const V& a_ = a[0]; const V& s_ = a[1]; const V& i_ = a[2]; const V& j_ = a[3]; const V& k_ = a[4]; const V& us_ = a[5]; const V& them_ = a[6]; const V& turn_ = a[7];
  const V u_ = a_.get(k_sides).at(s_).at(i_); const V kit_ = u_.get(k_kit).at(k_); const V w_ = a_.get(k_walls).at((1.0 - s_.n()));
  return V(js::NN{js::NN{js::NN{u_.get(k_tolls).at(j_).at(k_).n(), js::NN{f_stageFactor({(kit_.get(k_theirs).b() ? them_ : us_).at(kit_.get(k_offense))}).n(), f_stageFactor({them_.at(kit_.get(k_defense))}).n()}.div()}.mul(), u_.get(k_rate).n()}.mul(), ((w_.get(k_turns).n() > turn_.n()) ? (kit_.get(k_physical).b() ? w_.get(k_physical).n() : w_.get(k_special).n()) : 1.0)}.mul()); return V();
}

V f_kitOf(const Args& a) {
  const V& b_ = a[0]; const V& mv_ = a[1];
  V recoil_ = V(0.0); V drain_ = V(0.0);
  for (js::Iter it1(mv_.get(k_onHitEffects)); it1.next();) { const V e_ = it1.value();
    if (e_.get(k_type).is(s_recoil)) { recoil_ = recoil_.add(f_frac({e_.get(k_percentOfDamage).nn(V(0.0))})); } else if (e_.get(k_type).is(s_drain)) { drain_ = drain_.add(f_frac({e_.get(k_percentOfDamage)})); }
  }
  const bool physical_ = mv_.get(k_category).is(s_physical); const V from_ = mv_.get(k_statSource); const bool own_ = mv_.get(k_category).is(s_status);
  V raise_ = V::null(); V mend_ = V(0.0);
  if (own_) { for (js::Iter it2(mv_.get(k_onHitEffects)); it2.next();) { const V e_ = it2.value();
      if (((e_.get(k_type).is(s_stat) && e_.get(k_target).is(s_self)) && !e_.get(k_chance).b())) {
        const V list_ = c_STATS().mapV([&](const V& k_, const V&) -> V { return e_.get(k_stats).at(k_).nn(V(0.0)); });
        if (list_.some([&](const V& n_, const V&) -> bool { return (n_.n() > 0.0); })) { raise_ = list_; }
      } else if ((e_.get(k_type).is(s_heal) && !e_.get(k_target).is(s_target))) { mend_ = f_frac({e_.get(k_percent)}); } else if (e_.get(k_type).is(s_rest)) { mend_ = V(0.4); }
    } }
  return V::rec().p(k_physical, V(physical_)).p(k_offense, V(c_STATS().findIndex([&](const V& k_, const V&) -> bool { return k_.eq(from_.oget(k_attackStat).nnV([&] { return (physical_ ? s_atk : s_spa); })); }))).p(k_theirs, V(from_.oget(k_attacker).is(s_target))).p(k_defense, V(c_STATS().findIndex([&](const V& k_, const V&) -> bool { return k_.eq(from_.oget(k_defenseStat).nnV([&] { return (physical_ ? s_def : s_spd); })); }))).p(k_quick, mv_.get(k_priority)).p(k_wide, V((mv_.get(k_target).is(s_allAdjacent) || mv_.get(k_target).is(s_allAdjacentFoes)))).p(k_recoil, recoil_).p(k_drain, drain_).p(k_raise, raise_).p(k_mend, mend_); return V();
}

V f_stageFactor(const Args& a) {
  const V& n_ = a[0];
  return ((n_.n() >= 0.0) ? V((V(2.0).add(n_).n() / 2.0)) : V((2.0 / (2.0 - n_.n())))); return V();
}

const V& c_STATS() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::arr({s_atk, s_def, s_spa, s_spd, s_spe}); }(); return v; }

const V& c_EVEN() { static const V v = [] { js::UseHeap keep(js::permanentHeap()); return V::rec().p(k_atk, V(0.0)).p(k_def, V(0.0)).p(k_spa, V(0.0)).p(k_spd, V(0.0)).p(k_spe, V(0.0)).p(k_acc, V(0.0)).p(k_eva, V(0.0)); }(); return v; }
}  // namespace gen
}  // namespace ashveil
