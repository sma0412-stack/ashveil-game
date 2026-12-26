// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_new(const Args& a) {
  static const js::Access a_slotsPerSide{Battle_get_slotsPerSide, nullptr};
  static const js::Access a_multi{Battle_get_multi, nullptr};
  static const js::Access a_activeWeather{Battle_get_activeWeather, nullptr};
  static const js::Access a_rawWeatherDef{Battle_get_rawWeatherDef, nullptr};
  static const js::Access a_trickRoom{Battle_get_trickRoom, nullptr};
  static const js::Access a_fallbackMove{Battle_get_fallbackMove, nullptr};
  static const js::Access a_formal{Battle_get_formal, nullptr};
  static const js::Access a_isBossBattle{Battle_get_isBossBattle, nullptr};
  static const js::Class cls{{k_slotsPerSide, &a_slotsPerSide}, {k_multi, &a_multi}, {k_activeWeather, &a_activeWeather}, {k_rawWeatherDef, &a_rawWeatherDef}, {k_trickRoom, &a_trickRoom}, {k_fallbackMove, &a_fallbackMove}, {k_formal, &a_formal}, {k_isBossBattle, &a_isBossBattle}};
  const V self = V::obj(cls);
  self.put(k_data, V());
  self.put(k_opts, V());
  self.put(k_sides, V());
  self.put(k_weather, V::null());
  self.put(k_futureAttacks, V::arr({}));
  self.put(k_terrain, V::null());
  self.put(k_overlay, V::null());
  self.put(k_fieldLayers, V::arr({}));
  self.put(k_fieldTrigger, V::null());
  self.put(k_turnQueue, V::null());
  self.put(k_moveTurnStreaks, V::map());
  self.put(k_turnPos, V(-1.0));
  self.put(k_turnStep, V(0.0));
  self.put(k_movesBegun, V(false));
  self.put(k_awaiting, V::null());
  self.put(k_comboMoves, V::set());
  self.put(k_fieldCounters, V::map());
  self.put(k_weatherAge, V::null());
  self.put(k_statusTypeBypass, V(false));
  self.put(k_statAttacker, V::null());
  self.put(k_weatherRevert, V::null());
  self.put(k_pendingFieldChanges, V::arr({}));
  self.put(k_stageEventQueue, V::arr({}));
  self.put(k_fieldCycle, V(0.0));
  self.put(k_cycleUsed, V(false));
  self.put(k_fieldRolls, V::map());
  self.put(k_fieldMoveCache, V::map());
  self.put(k_pseudo, V::map());
  self.put(k_turn, V(0.0));
  self.put(k_log, V::arr({}));
  self.put(k_winner, V::null());
  self.put(k_ended, V(false));
  self.put(k_caught, V::arr({}));
  self.put(k_unused, V::arr({}));
  self.put(k_thrown, V::null());
  self.put(k_moveOffers, V::arr({}));
  self.put(k_fled, V(false));
  self.put(k_chosen, V::map());
  self.put(k_effectMissed, V(false));
  self.put(k_effectWorked, V(false));
  self.put(k_selfSwitch, V::null());
  self.put(k_runAttempts, V(0.0));
  self.put(k_triedToRun, V(false));
  self.put(k_ownWill, V::null());
  self.put(k_headstrong, V(false));
  self.put(k_rng, V());
  self.put(k_format, V());
  self.put(k_levelCap, V());
  self.put(k_observer, V());
  self.put(k_usingMove, V::null());
  self.put(k_abilityIgnorer, V::null());
  self.put(k_openingEntries, V(false));
  self.put(k_callers, V::arr({}));
  self.put(k_due, V::arr({}));
  self.put(k_offer, V::null());
  self.put(k_arriving, V::arr({}));
  self.put(k_gasGone, V::null());
  self.put(k_shelled, V::set());
  self.put(k_pendingDrags, V::arr({}));
  self.put(k_dragger, V::null());
  self.put(k_pendingEjects, V::arr({}));
  self.put(k_started, V(false));
  self.put(k_roleCache, V::null());
  self.put(k_boostMessages, V::null());
  self.put(k_veilNote, V::null());
  self.put(k_faintQueue, V::arr({}));
  self.put(k_faintHold, V(0.0));
  self.put(k_lastFainted, V::null());
  self.put(k_partsCache, V::null());
  self.put(k_fieldHooksCache, V::map());
  self.put(k_fieldHeldCache, V::map());
  self.put(k_book, V::null());
  self.put(k_powerRoll, V::null());
  self.put(k_gemBoost, V::null());
  self.put(k_volatileBoosts, V::null());
  self.put(k_rolledPower, V::null());
  self.put(k_calledBoost, V::null());
  self.put(k_symbiosisQueue, V::arr({}));
  self.put(k_copyingBoosts, V(false));
  self.put(k_sharingRaises, V(false));
  self.put(k_pursued, V::null());
  self.put(k_calledBack, V::null());
  self.put(k_currentMoveUser, V::null());
  self.put(k_betweenMoves, V(false));
  self.put(k_levelRoll, V::null());
  self.put(k_moveLanded, V::null());
  self.put(k_drewIn, V::null());
  self.put(k_lastTarget, V::null());
  self.put(k_externalMove, V::null());
  self.put(k_dancing, V(false));
  self.put(k_extraMove, V(false));
  self.put(k_chained, V::set());
  self.put(k_snatching, V(false));
  self.put(k_comboWaiting, V::map());
  self.put(k_activeCombo, V::null());
  self.put(k_chanceBoost, V(1.0));
  self.put(k_precedingMove, V::null());
  self.put(k_turnRetypes, V::arr({}));
  self.put(k_moneyScattered, V(0.0));
  self.put(k_prizeMultiplier, V(1.0));
  self.put(k_prizeRaisedBy, V::set());
  self.put(k_failedBall, V::null());
  self.put(k_ballFetched, V(false));
  self.put(k_failSaid, V(false));
  self.put(k_moveAborted, V(false));
  self.put(k_moveReached, V(false));
  self.put(k_lastMoveUsedId, V::null());
  self.put(k_lastMoveUsedZ, V(false));
  self.put(k_calledBy, V::null());
  self.put(k_usedAs, V::null());
  self.put(k_pierced, V::null());
  self.put(k_protectStopped, V(false));
  self.put(k_rolledSubType, V::null());
  self.put(k_rolledMoveType, V::null());
  self.put(k_moveKoed, V(false));
  self.put(k_effectMoveId, V::null());
  self.put(k_zRunning, V(false));
  self.put(k_healingWishes, V::arr({}));
  self.put(k_wishes, V::arr({}));
  const V& data_ = a[0]; const V& party0_ = a[1]; const V& party1_ = a[2]; const V& opts_ = a[3];
  self.put(k_data, data_);
  self.put(k_opts, opts_);
  self.put(k_rng, opts_.get(k_rng));
  self.put(k_format, opts_.get(k_format));
  self.put(k_levelCap, opts_.get(k_levelCap).nn(V(100.0)));
  const auto team_ = [&](const Args& a) -> V { const V& trainer_ = a[0]; const V& items2_ = a[1]; return V::rec().p(k_trainer, trainer_).p(k_items, items2_).p(k_megaUsed, V(false)).p(k_burstUsed, V(false)).p(k_zUsed, V(false)).p(k_teraUsed, V(false)); };
  const auto mk_ = [&](const Args& a) -> V { const V& id_ = a[0]; const V& party_ = a[1]; const V& first_ = a[2]; const V& second_ = a[3]; return V::rec().p(k_id, id_).p(k_party, party_.mapV([&](const V& c_, const V& i_) -> V { return ((second_.b() && (i_.n() >= second_.get(k_from).n())) ? BattleCreature_new({data_, c_, id_, i_, V::arr({}), V(1.0)}) : BattleCreature_new({data_, c_, id_, i_, opts_.get(k_crests).oat(id_).nnV([&] { return V::arr({}); })})); })).p(k_active, V::arr({})).p(k_teams, (second_.b() ? V::arr({first_, team_({second_.get(k_trainer), V::arr().spread(second_.get(k_trainer).get(k_items).nnV([&] { return V::arr({}); }))})}) : V::arr({first_}))).p(k_hazards, V::map()).p(k_conditions, V::map()).p(k_lastFaintTurn, V(-1.0)); };
  self.put(k_sides, V::arr({mk_({V(0.0), party0_, team_({V(), V::arr({})}), opts_.get(k_partner)}), mk_({V(1.0), party1_, team_({opts_.get(k_foeTrainer), V::arr().spread(opts_.get(k_foeTrainer).oget(k_items).nnV([&] { return V::arr({}); })).spread(opts_.get(k_foeItems).nnV([&] { return V::arr({}); }))}), opts_.get(k_foePartner)})}));
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V sd_ = it1.value();
    for (js::Iter it2(sd_.get(k_party)); it2.next();) { const V c_ = it2.value();
      Battle_tie(self, {c_});
    }
  }
  self.get(k_sides).at(1.0).get(k_party).forEach([&](const V& c_, const V& i_) -> void { const V def_ = opts_.get(k_foeBosses).oat(i_).nnV([&] { return GameData_bossFor(data_, {Battle_trainerMon(self, {c_})}); });
    if (!def_.b()) { return; }
    c_.put(k_boss, def_);
    c_.put(k_shields, c_.set(k_shieldMax, def_.get(k_shields)));
    if ((def_.get(k_name).b() && !c_.get(k_ref).get(k_nickname).b())) { c_.get(k_ref).put(k_nickname, def_.get(k_name)); } });
  if (opts_.get(k_startTerrain).b()) { self.put(k_terrain, Battle_newTerrainState(self, {opts_.get(k_startTerrain), V(-1.0)})); }
  if (opts_.get(k_startWeather).b()) { self.put(k_weather, V::rec().p(k_id, opts_.get(k_startWeather)).p(k_turns, V(-1.0))); }
  return self;
}

V Battle_tie(const V& self, const Args& a) {
  const V& c_ = a[0];
  c_.put(k_hooksOverlay, V::fn([=](const Args& a) -> V { const V& id_ = a[0]; const V& cr_ = a[1]; return Battle_fieldHooks(self, {id_, Battle_roleOf(self, {cr_}), cr_}); }));
  c_.put(k_gassed, V::fn([=](const Args& a) -> V { const V& cr_ = a[0]; return Battle_abilityNeutralized(self, {cr_}); })); return V();
}

V Battle_msg(const V& self, const Args& a) {
  const V& s_ = a[0];
  self.get(k_log).push({s_});
  js::opt(self.get(k_observer), [&](const V& o1) { return o1({s_}); }); return V();
}

V Battle_start(const V& self, const Args& a) {
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V side_ = it1.value();
    const V healthy_ = side_.get(k_party).filter([&](const V& c_, const V&) -> bool { return !c_.get(k_fainted).b(); });
    { double s_ = 0.0; for (; (s_ < Battle_get_slotsPerSide(self).n()); s_++) { side_.get(k_active).putAt(V(s_), healthy_.find([&](const V& c_, const V&) -> bool { return (c_.get(k_team).eq(Battle_teamAt(self, {side_.get(k_id), V(s_)})) && !side_.get(k_active).includes(c_)); }).nn(V::null())); } }
    for (js::Iter it2(side_.get(k_active)); it2.next();) { const V c_ = it2.value();
      if (c_.b()) { c_.put(k_startedActive, V(true)); }
    }
  }
  self.put(k_started, V(true));
  const V entrants_ = Battle_allActive(self, {}).sort([&](const V& a_, const V& b_) -> double { return js::NN{Battle_speed(self, {b_}).n(), Battle_speed(self, {a_}).n()}.sub(); });
  for (js::Iter it3(entrants_); it3.next();) { const V c_ = it3.value();
    Battle_disguise(self, {c_});
    Battle_msg(self, {js::cat({c_.get(k_name), " entered the battle."})});
  }
  self.put(k_openingEntries, V(true));
  { const auto end4 = js::finally([&] {
      self.put(k_openingEntries, V(false));
    });
    Battle_arrive(self, {entrants_});
  }
  Battle_update(self, {});
  Battle_settleBoosts(self, {});
  Battle_runExits(self, {});
  Battle_callHelp(self, {}); return V();
}

V Battle_allActive(const V& self, const Args& a) {
  return self.get(k_sides).flatMap([&](const V& s_, const V&) -> V { return s_.get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.get(k_fainted).b()); }); }); return V();
}

V Battle_present(const V& self, const Args& a) {
  return self.get(k_sides).flatMap([&](const V& s_, const V&) -> V { return s_.get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && (!c_.get(k_fainted).b() || c_.get(k_falling).b())); }); }); return V();
}

V Battle_foeSide(const V& self, const Args& a) {
  const V& c_ = a[0];
  return self.get(k_sides).at((c_.get(k_side).eqN(0.0) ? 1.0 : 0.0)); return V();
}

V Battle_ownSide(const V& self, const Args& a) {
  const V& c_ = a[0];
  return self.get(k_sides).at(c_.get(k_side)); return V();
}

V Battle_teamOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  return self.get(k_sides).at(c_.get(k_side)).get(k_teams).at(c_.get(k_team)); return V();
}

V Battle_teamAt(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& slot_ = a[1];
  return ((self.get(k_sides).at(side_).get(k_teams).len() > 1.0) ? slot_ : V(0.0)); return V();
}

V Battle_comrades(const V& self, const Args& a) {
  const V& c_ = a[0];
  return self.get(k_sides).at(c_.get(k_side)).get(k_party).filter([&](const V& o_, const V&) -> bool { return o_.get(k_team).eq(c_.get(k_team)); }); return V();
}

V Battle_trainerMon(const V& self, const Args& a) {
  const V& c_ = a[0];
  return js::opt(Battle_teamOf(self, {c_}).get(k_trainer).oget(k_party), [&](const V& o1) { return o1.at(js::NN{c_.get(k_partyIndex).n(), self.get(k_sides).at(c_.get(k_side)).get(k_party).findIndex([&](const V& o_, const V&) -> bool { return o_.get(k_team).eq(c_.get(k_team)); })}.sub()); }); return V();
}

V Battle_allyOf(const V& self, const Args& a) {
  const V& c_ = a[0];
  return Battle_ownSide(self, {c_}).get(k_active).find([&](const V& a_, const V&) -> bool { return ((a_.b() && !a_.eq(c_)) && !a_.get(k_fainted).b()); }).nn(V::null()); return V();
}

V Battle_get_slotsPerSide(const V& self) {
  return (self.get(k_format).is(s_doubles) ? V(2.0) : V(1.0)); return V();
}

V Battle_get_multi(const V& self) {
  return V(self.get(k_sides).some([&](const V& s_, const V&) -> bool { return (s_.get(k_active).len() > 1.0); })); return V();
}

V Battle_get_activeWeather(const V& self) {
  const V w_ = ((self.get(k_weather).b() && !Battle_present(self, {}).some([&](const V& c_, const V&) -> bool { return c_.get(k_hooks).get(k_suppressesWeather).b(); })) ? self.get(k_weather) : V::null());
  const V as_ = (w_.b() ? self.get(k_data).get(k_weather).mGet(w_.get(k_id)).oget(k_countsAs) : V());
  return ((w_.b() && as_.b()) ? V::rec().spread(w_).p(k_id, as_) : w_); return V();
}

V Battle_get_rawWeatherDef(const V& self) {
  return ((self.get(k_weather).b() && !Battle_present(self, {}).some([&](const V& c_, const V&) -> bool { return c_.get(k_hooks).get(k_suppressesWeather).b(); })) ? self.get(k_data).get(k_weather).mGet(self.get(k_weather).get(k_id)) : V()); return V();
}

V Battle_get_trickRoom(const V& self) {
  for (js::Iter it1(Battle_activePseudo(self, {})); it1.next();) { const V id_ = it1.value();
    if (self.get(k_data).get(k_pseudo).mGet(id_).oget(k_reverseSpeedOrder).b()) { return V(true); }
  }
  return V(false); return V();
}

V Battle_get_fallbackMove(const V& self) {
  return self.get(k_data).get(k_moves).mGet(s_fallback).nn(c_FALLBACK_MOVE()); return V();
}

V Battle_get_formal(const V& self) {
  return V(self.get(k_sides).at(1.0).get(k_teams).some([&](const V& t_, const V&) -> bool { return t_.get(k_trainer).oget(k_formal).b(); })); return V();
}

V Battle_get_isBossBattle(const V& self) {
  return V(self.get(k_sides).at(1.0).get(k_party).some([&](const V& c_, const V&) -> bool { return c_.get(k_boss).b(); })); return V();
}
}  // namespace gen
}  // namespace ashveil
