// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V Battle_priorityOf(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V m_ = (self.get(k_calledBy).oget(k_user).eq(user_) ? self.get(k_calledBy).get(k_move) : move_);
  return m_.get(k_priority).add(Battle_priorityBonus(self, {user_, m_})); return V();
}

V Battle_priorityWard(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& targets_ = a[2];
  if ((Battle_priorityOf(self, {user_, move_}).n() <= 0.0)) { return V(); }
  if ((!move_.get(k_stoppedByWards).b() && (move_.get(k_target).is(s_all) || !targets_.some([&](const V& t_, const V&) -> bool { return !t_.get(k_side).eq(user_.get(k_side)); })))) { return V(); }
  return Battle_foeSide(self, {user_}).get(k_active).find([&](const V& f_, const V&) -> bool { return ((!!f_.b() && !f_.get(k_fainted).b()) && !!Battle_defHooks(self, {user_, f_}).get(k_blocksPriority).b()); }); return V();
}

V Battle_priorityBlocked(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  if ((target_.get(k_side).eq(user_.get(k_side)) || (Battle_priorityOf(self, {user_, move_}).n() <= 0.0))) { return V(false); }
  const V terrain_ = self.get(k_terrain).andV([&] { return self.get(k_data).get(k_terrains).mGet(self.get(k_terrain).get(k_id)); });
  if (((((terrain_.b() && terrain_.get(k_blockPriority).b()) && Battle_isGrounded(self, {target_}).b()) && !Battle_hiddenIn(self, {target_}).b()) && !user_.get(k_hooks).get(k_priorityIgnoresTerrain).b())) {
    Battle_fail(self, {js::cat({target_.get(k_name), " is protected by the ", terrain_.get(k_name), "!"})});
    return V(true);
  }
  for (js::Iter it1(Battle_fieldParts(self, {})); it1.next();) { const V p_ = it1.value();
    const V ps_ = p_.get(k_mods).get(k_priorityShield);
    if ((!ps_.b() || !Battle_creatureOk(self, {target_, ps_}).b())) { continue; }
    Battle_fail(self, {ps_.get(k_message).nn(s_name_is_protected_by_the_field).replaceAll(s_name, target_.get(k_name)).replaceAll(s_field, p_.get(k_field).get(k_name))});
    return V(true);
  }
  return V(false); return V();
}

V Battle_boostBlocked(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& type_ = a[3];
  if (target_.get(k_side).eq(user_.get(k_side))) { return V(false); }
  const V caller_ = (self.get(k_calledBy).oget(k_user).eq(user_) ? self.get(k_calledBy).get(k_move) : V());
  for (js::Iter it1(user_.get(k_hooks).get(k_priority).nnV([&] { return V::arr({}); })); it1.next();) { const V p_ = it1.value();
    if (((!js::optB(p_.get(k_blockedByTypes), [&](const V& o2) { return o2.some([&](const V& t_, const V&) -> bool { return target_.get(k_types).includes(t_); }); }) || !Battle_condOk(self, {user_, p_}).b()) || !Battle_moveMatches(self, {p_, caller_.nn(move_), caller_.oget(k_type).nn(type_)}).b())) { continue; }
    Battle_fail(self, {js::cat({"It doesn't affect ", target_.get(k_name), "..."})});
    return V(true);
  }
  return V(false); return V();
}

V Battle_validMoves(const V& self, const Args& a) {
  const V& c_ = a[0];
  return c_.get(k_ref).get(k_moves).mapV([&](const V& __, const V& i_) -> V { return i_; }).filter([&](const V& i_, const V&) -> bool { return Battle_canUseMove(self, {c_, i_}).get(k_ok).b(); }); return V();
}

V Battle_flagDisabledBy(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& mv_ = a[1];
  for (js::Iter it1(c_.get(k_volatiles)); it1.next();) { const V v_ = it1.at(0);
    const V d_ = self.get(k_data).get(k_volatiles).mGet(v_);
    if (js::optB(d_.oget(k_disablesFlags), [&](const V& o2) { return o2.some([&](const V& f_, const V&) -> bool { return mv_.get(k_flags).includes(f_); }); })) { return d_.get(k_name); }
  }
  for (js::Iter it3(Battle_activePseudo(self, {})); it3.next();) { const V id_ = it3.value();
    const V d_ = self.get(k_data).get(k_pseudo).mGet(id_);
    if (js::optB(d_.oget(k_disabledFlags), [&](const V& o4) { return o4.some([&](const V& f_, const V&) -> bool { return mv_.get(k_flags).includes(f_); }); })) { return d_.get(k_name); }
  }
  return V(); return V();
}

V Battle_imprisoned(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& moveId_ = a[1];
  return V(Battle_foeSide(self, {c_}).get(k_active).some([&](const V& f_, const V&) -> bool { return (((!!f_.b() && !f_.get(k_fainted).b()) && Battle_hasVolatileWith(self, {f_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_imprisons).b()); })}).b()) && f_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(moveId_); })); })); return V();
}

V Battle_canUseMove(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& i_ = a[1];
  const V slot_ = c_.get(k_ref).get(k_moves).at(i_);
  if (!slot_.b()) { return V::rec().p(k_ok, V(false)).p(k_reason, s_no_move); }
  if ((slot_.get(k_pp).n() <= 0.0)) { return V::rec().p(k_ok, V(false)).p(k_reason, s_no_PP); }
  const V mv_ = GameData_getMove(self.get(k_data), {slot_.get(k_id)});
  if ((c_.get(k_volatiles).has(s_taunt) && Battle_passive(self, {mv_}).b())) { return V::rec().p(k_ok, V(false)).p(k_reason, s_taunted); }
  const V stopped_ = Battle_flagDisabledBy(self, {c_, mv_});
  if (stopped_.b()) { return V::rec().p(k_ok, V(false)).p(k_reason, js::cat({"prevented by ", stopped_})); }
  if ((c_.get(k_volatiles).has(s_torment) && c_.get(k_lastMoveId).eq(mv_.get(k_id)))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_tormented); }
  if (c_.get(k_disabledMove).eq(mv_.get(k_id))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_disabled); }
  if (Battle_imprisoned(self, {c_, mv_.get(k_id)}).b()) { return V::rec().p(k_ok, V(false)).p(k_reason, s_imprisoned); }
  if ((mv_.get(k_flags).includes(s_cantusetwice) && c_.get(k_lastMoveId).eq(mv_.get(k_id)))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_can_t_be_used_twice_in_a_row); }
  if (((mv_.get(k_needsBerryEaten).b() && !c_.get(k_ateBerry).b()) && !js::optB(c_.get(k_hooks).get(k_usableWithoutBerry), [&](const V& o1) { return o1.includes(mv_.get(k_id)); }))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_no_berry_eaten_yet); }
  if ((mv_.get(k_needsBerry).b() && !(c_.get(k_item).b() && self.get(k_data).get(k_items).mGet(c_.get(k_item)).oget(k_held).oget(k_berry).b()))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_no_berry_held); }
  if (((c_.get(k_encoreMove).b() && !c_.get(k_encoreMove).eq(mv_.get(k_id))) && c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return (m_.get(k_id).eq(c_.get(k_encoreMove)) && (m_.get(k_pp).n() > 0.0)); }))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_encored); }
  const V bans_ = (mv_.get(k_category).is(s_status) ? Battle_heldOf(self, {c_}).oget(k_blocksStatusMoves) : V());
  if ((bans_.b() && (bans_.eqB(true) || !bans_.get(k_except).includes(mv_.get(k_id))))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_its_item_prevents_status_moves); }
  if (((c_.get(k_moveLock).b() && !c_.get(k_moveLock).eq(mv_.get(k_id))) && c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return (m_.get(k_id).eq(c_.get(k_moveLock)) && (m_.get(k_pp).n() > 0.0)); }))) { return V::rec().p(k_ok, V(false)).p(k_reason, s_locked_into_its_move); }
  const V lock_ = Battle_choiceLock(self, {c_, mv_});
  if (lock_.b()) { return V::rec().p(k_ok, V(false)).p(k_reason, js::cat({"locked in by ", (lock_.is(s_item) ? s_its_item : Battle_abilityName(self, {c_}))})); }
  return V::rec().p(k_ok, V(true)); return V();
}

V Battle_choiceLock(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1];
  const auto other_ = [&](const Args& a) -> bool { const V& id_ = a[0]; return ((!!id_.b() && !id_.eq(move_.get(k_id))) && c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(id_); })); };
  if ((other_({c_.get(k_lockedMove)}) && Battle_heldOf(self, {c_}).oget(k_lockMove).b())) { return s_item; }
  return ((other_({c_.get(k_abilityLock)}) && c_.get(k_hooks).get(k_locksMove).b()) ? s_ability_2 : V::null()); return V();
}

V Battle_lockedAction(const V& self, const Args& a) {
  const V& side_ = a[0]; const V& a_ = a[1];
  const V c_ = self.get(k_sides).at(side_).get(k_active).at(a_.get(k_slot));
  if ((!c_.b() || c_.get(k_fainted).b())) { return a_; }
  if (c_.get(k_locked).b()) { return V::rec().p(k_kind, s_move).p(k_slot, a_.get(k_slot)).p(k_moveIndex, V(c_.get(k_ref).get(k_moves).findIndex([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(c_.get(k_locked).get(k_moveId)); }))).p(k_target, c_.get(k_locked).get(k_target)); }
  return (((a_.get(k_kind).is(s_move) && !Battle_canUseMove(self, {c_, a_.get(k_moveIndex)}).get(k_ok).b()) && !js::truthy(Battle_validMoves(self, {c_}).len())) ? V::rec().spread(a_).p(k_moveIndex, V(-1.0)) : a_); return V();
}

V Battle_freeCarried(const V& self, const Args& a) {
  const V& carrier_ = a[0]; const V& say_ = a[1];
  for (js::Iter it1(self.get(k_sides)); it1.next();) { const V s_ = it1.value();
    for (js::Iter it2(s_.get(k_party)); it2.next();) { const V c_ = it2.value();
      if (c_.get(k_carriedBy).eq(carrier_)) {
        c_.put(k_carriedBy, V::null());
        const V ct_ = self.get(k_data).get(k_moves).mGet(c_.get(k_carriedMove)).oget(k_carriesTarget);
        if ((say_.b() && !c_.get(k_fainted).b())) { Battle_msg(self, {ct_.oget(k_freeMessage).nn(s_name_was_freed).replaceAll(s_name, c_.get(k_name))}); }
      }
    }
  } return V();
}

V Battle_hiddenIn(const V& self, const Args& a) {
  const V& c_ = a[0];
  const V by_ = c_.get(k_carriedBy).nn(c_);
  return (by_.get(k_locked).oget(k_kind).is(s_charge) ? by_.get(k_locked).get(k_invulnerable) : V()); return V();
}

V Battle_invulnerableTo(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  if ((target_.get(k_commanding).b() && !target_.eq(user_))) { return V(!js::optB(move_.get(k_hitsInvulnerable), [&](const V& o1) { return o1.includes(s_commanding); })); }
  if (js::optB(move_.get(k_sureHitForTypes), [&](const V& o3) { return o3.some([&](const V& t_, const V&) -> bool { return user_.get(k_types).includes(t_); }); })) { return V(false); }
  const V tag_ = Battle_hiddenIn(self, {target_});
  if ((((!tag_.b() || target_.eq(user_)) || target_.get(k_carriedBy).eq(user_)) || Battle_aimedBy(self, {user_, target_}).b())) { return V(false); }
  if (js::optB(move_.get(k_hitsInvulnerable), [&](const V& o4) { return o4.includes(tag_); })) { return V(false); }
  return V(!(user_.get(k_hooks).get(k_noGuard).b() || target_.get(k_hooks).get(k_noGuard).b())); return V();
}

V Battle_moveFor(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& a_ = a[1];
  const V z_ = Battle_zMoveOf(self, {c_, a_});
  if ((z_.b() && !z_.get(k_naturePower).b())) { return z_; }
  const V slot_ = c_.get(k_ref).get(k_moves).at(a_.get(k_moveIndex));
  if (!slot_.b()) { return (((a_.get(k_moveIndex).n() < 0.0) && c_.get(k_locked).b()) ? Battle_fieldMove(self, {GameData_getMove(self.get(k_data), {c_.get(k_locked).get(k_moveId)})}) : Battle_get_fallbackMove(self)); }
  const V m_ = GameData_getMove(self.get(k_data), {slot_.get(k_id)});
  if (!m_.get(k_naturePower).b()) { return Battle_fieldMove(self, {m_}); }
  const V called_ = Battle_naturePowerMove(self, {m_});
  return ((z_.b() && !called_.get(k_category).is(s_status)) ? Battle_asZ(self, {called_, called_.get(k_type)}) : V::null()).nn(called_); return V();
}

V Battle_chosenMove(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& a_ = a[1];
  const V slot_ = c_.get(k_ref).get(k_moves).at(a_.get(k_moveIndex)); const V m_ = slot_.andV([&] { return GameData_getMove(self.get(k_data), {slot_.get(k_id)}); });
  return (m_.oget(k_naturePower).b() ? Battle_zMoveOf(self, {c_, a_}).nnV([&] { return Battle_fieldMove(self, {m_}); }) : Battle_moveFor(self, {c_, a_})); return V();
}

V Battle_immuneToFlag(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& flag_ = a[1];
  return V(((!!js::optB(self.get(k_data).get(k_typechart).get(k_flagImmunities).oat(flag_), [&](const V& o1) { return o1.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); }) || !!js::optB(Battle_heldOf(self, {c_}).oget(k_flagImmunities), [&](const V& o4) { return o4.includes(flag_); })) || !!js::optB(c_.get(k_hooks).get(k_onImmunity).oget(k_flags), [&](const V& o7) { return o7.includes(flag_); }))); return V();
}

V Battle_redirect(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& moveType_ = a[2]; const V& target_ = a[3]; const V counter_ = a[4].isUndef() ? V(false) : a[4];
  if ((((!Battle_get_multi(self).b() || move_.get(k_flags).includes(s_snipe)) || (user_.get(k_hooks).get(k_ignoresRedirection).b() && !counter_.b())) || self.get(k_pursued).eq(target_))) { return target_; }
  const V others_ = Battle_bySpeed(self, {}).filter([&](const V& c_, const V&) -> bool { return (!c_.eq(user_) && !c_.get(k_carriedBy).b()); });
  const auto draws_ = [&](const Args& a) -> V { const V& first_ = a[0]; return others_.find([&](const V& c_, const V&) -> bool { return (!c_.get(k_side).eq(user_.get(k_side)) && Battle_hasVolatileWith(self, {c_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(((!!d_.get(k_drawsMoves).b() && first_.eqB(!!d_.get(k_drawsMoves).get(k_first).b())) && !(d_.get(k_drawsMoves).get(k_unlessImmuneTo).b() && Battle_immuneToFlag(self, {user_, d_.get(k_drawsMoves).get(k_unlessImmuneTo)}).b()))); })}).b()); }); };
  const V to_ = draws_({V(true)}).nnV([&] { return draws_({V(false)}); }).nnV([&] { return (move_.get(k_flags).includes(s_pledgecombo) ? V() : others_.find([&](const V& c_, const V&) -> bool { const V r_ = Battle_defHooks(self, {user_, c_}).get(k_onRedirect);
      return (!!r_.b() && (!r_.get(k_types).b() || r_.get(k_types).includes(moveType_))); return false; })); });
  if ((!to_.b() || to_.eq(target_))) { return target_; }
  self.put(k_drewIn, to_);
  return to_; return V();
}

V Battle_randomFoe(const V& self, const Args& a) {
  const V& user_ = a[0];
  const V foes_ = Battle_foeSide(self, {user_}).get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.get(k_fainted).b()); });
  return ((foes_.len() > 1.0) ? foes_.at(f_randInt({self.get(k_rng), V(0.0), V((foes_.len() - 1.0))})) : foes_.at(0.0)); return V();
}

V Battle_aimFor(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& chosen_ = a[2];
  const V t_ = ((chosen_.b() && !move_.get(k_target).is(s_randomFoe)) ? self.get(k_sides).at(chosen_.get(k_side)).get(k_active).at(chosen_.get(k_slot)).nn(V()) : V()); const bool own_ = t_.oget(k_side).eq(user_.get(k_side));
  if (move_.get(k_target).is(s_selfOrAlly)) { return ((own_ && !t_.get(k_fainted).b()) ? t_ : user_); }
  if (((own_ && !move_.get(k_target).is(s_foe_3)) && !(move_.get(k_splitsHits).b() && t_.get(k_fainted).b()))) { return ((!move_.get(k_delayed).b() && (t_.eq(user_) || t_.get(k_fainted).b())) ? V() : t_); }
  if (((t_.b() && !own_) && !t_.get(k_fainted).b())) { return t_; }
  return Battle_randomFoe(self, {user_}).nnV([&] { return (move_.get(k_delayed).b() ? Battle_foeSide(self, {user_}).get(k_active).at(((chosen_.b() && !own_) ? chosen_.get(k_slot) : V(0.0))).nn(V()) : V()); }); return V();
}

V Battle_resolveTargets(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& chosen_ = a[2]; const V moveType_ = a[3].isUndef() ? move_.get(k_type) : a[3];
  self.put(k_drewIn, V::null());
  const V foes_ = Battle_foeSide(self, {user_}).get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.get(k_fainted).b()); });
  const V ally_ = Battle_allyOf(self, {user_}); const V team_ = Battle_ownSide(self, {user_}).get(k_active).filter([&](const V& c_, const V&) -> bool { return (!!c_.b() && !c_.get(k_fainted).b()); });
  { static const js::Cases cases1{"self", "ally", "allies", "allAdjacentFoes", "allAdjacent", "all", "allySide", "foeSide", "field"};
    const V on2 = move_.get(k_target);
    switch (cases1.of(on2)) {
      case 0: {
        return V::arr({user_});
      }
      case 1: {
        return (ally_.b() ? V::arr({ally_}) : V::arr({}));
      }
      case 2: {
        return team_;
      }
      case 3: {
        return foes_;
      }
      case 4: {
        return (ally_.b() ? V::arr().a(ally_).spread(foes_) : foes_);
      }
      case 5: {
        return V::arr().spread(team_).spread(foes_);
      }
      case 6:
      case 7:
      case 8: {
        return V::arr({});
      }
      default: {
        {
          const V aim_ = Battle_aimFor(self, {user_, move_, chosen_});
          if ((!aim_.b() || move_.get(k_target).is(s_selfOrAlly))) { return (aim_.b() ? V::arr({aim_}) : V::arr({})); }
          const V t_ = Battle_redirect(self, {user_, move_, moveType_, aim_});
          const V pal_ = ((move_.get(k_splitsHits).b() && t_.eq(aim_)) ? self.get(k_sides).at(t_.get(k_side)).get(k_active).find([&](const V& x_, const V&) -> bool { return (((x_.b() && !x_.eq(t_)) && !x_.eq(user_)) && !x_.get(k_fainted).b()); }) : V());
          return (pal_.b() ? V::arr({t_, pal_}) : V::arr({t_}));
        }
      }
    } } return V();
}

V Battle_counterTargets(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2];
  const V by_ = Battle_counterRecord(self, {user_, move_});
  if (!by_.b()) { return V(); }
  self.put(k_drewIn, V::null());
  V t_ = self.get(k_sides).at(by_.get(k_side)).get(k_active).at(by_.get(k_slot));
  if (((!t_.b() || t_.get(k_fainted).b()) && !move_.get(k_fixedDamage).get(k_category).b())) { t_ = Battle_randomFoe(self, {user_}); }
  return ((t_.b() && !t_.get(k_fainted).b()) ? V::arr({Battle_redirect(self, {user_, move_, type_, t_, V(true)})}) : V::arr({})); return V();
}

V Battle_pressuring(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& targets_ = a[2];
  const bool all_ = (move_.get(k_target).is(s_field_2) || move_.get(k_flags).includes(s_mustpressure));
  return (all_ ? Battle_foeSide(self, {user_}).get(k_active) : targets_).filter([&](const V& t_, const V&) -> bool { return (((!!t_.b() && !t_.get(k_side).eq(user_.get(k_side))) && !t_.get(k_fainted).b()) && !!t_.get(k_hooks).get(k_pressure).b()); }); return V();
}

V Battle_pressPp(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& slot_ = a[2]; const V& targets_ = a[3];
  for (js::Iter it1(Battle_pressuring(self, {user_, move_, targets_})); it1.next();) { const V t_ = it1.value();
    Battle_takePp(self, {slot_, (t_.get(k_hooks).get(k_pressure).isNum() ? V((t_.get(k_hooks).get(k_pressure).n() - 1.0)) : V(1.0))});
  } return V();
}

V Battle_takePp(const V& self, const Args& a) {
  const V& slot_ = a[0]; const V& n_ = a[1];
  const double took_ = (self.get(k_data).get(k_moves).mGet(slot_.get(k_id)).oget(k_unlimited).b() ? 0.0 : js::minOf({n_.n(), slot_.get(k_pp).n()}));
  slot_.upd(k_pp, [&](const V& old1) { return V(old1.n() - took_); });
  return V(took_); return V();
}

V Battle_proteanShift(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2];
  if ((((js::optB(user_.get(k_hooks).get(k_typeByMove), [&](const V& o1) { return o1.includes(type_); }) && !user_.get(k_typesSettled).b()) && !self.get(k_snatching).b()) && !((user_.get(k_types).len() == 1.0) && user_.get(k_types).at(0.0).eq(type_)))) {
    BattleCreature_setTypes(user_, {V::arr({type_})});
    Battle_msg(self, {js::cat({"[", Battle_hookName(self, {user_, s_typeByMove}), "] ", user_.get(k_name), " transformed into the ", type_, " type!"})});
    return V();
  }
  if (((((((!user_.get(k_hooks).get(k_protean).b() || user_.get(k_proteanUsed).b()) || user_.get(k_typesSettled).b()) || self.get(k_snatching).b()) || move_.get(k_delayed).b()) || type_.is(s__3)) || ((user_.get(k_types).len() == 1.0) && user_.get(k_types).at(0.0).eq(type_)))) { return V(); }
  BattleCreature_setTypes(user_, {V::arr({type_})});
  user_.put(k_proteanUsed, V(true));
  Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {user_}), "] ", user_.get(k_name), " transformed into the ", type_, " type!"})}); return V();
}

V Battle_canAct(const V& self, const Args& a) {
  const V& c_ = a[0]; V move_ = a[1];
  if ((c_.get(k_carriedBy).b() || c_.get(k_commanding).b())) {
    if (c_.get(k_carriedBy).b()) { c_.inc(k_moveActions, -1.0); }
    return V(false);
  }
  if (c_.get(k_volatiles).has(s_recharge)) {
    if ((!self.get(k_dancing).b() || !Battle_stillToMove(self, {c_}).b())) { c_.get(k_volatiles).del(s_recharge); }
    c_.put(k_truantLoaf, V(false));
    Battle_msg(self, {js::cat({c_.get(k_name), " must recharge!"})});
    return V(false);
  }
  const bool freely_ = !!c_.get(k_hooks).get(k_unhinderedByStatus).b();
  if (c_.get(k_status).is(s_slp)) {
    const double step_ = (c_.get(k_hooks).get(k_earlyBird).b() ? 2.0 : 1.0);
    if ((c_.get(k_sleepTurns).n() >= step_)) {
      c_.upd(k_sleepTurns, [&](const V& old1) { return V(old1.n() - step_); });
      Battle_msg(self, {js::cat({c_.get(k_name), " is fast asleep."})});
      if ((((!move_.get(k_callsMove).oget(k_whileAsleep).b() && !move_.get(k_asleepOnly).b()) && !move_.get(k_wakesUser).b()) && !freely_)) { return V(false); }
    } else {
      c_.put(k_status, V::null());
      Battle_msg(self, {js::cat({c_.get(k_name), " woke up!"})});
    }
  }
  if (((c_.get(k_status).is(s_frz) && !freely_) && !Battle_thawsUser(self, {c_, move_}).b())) {
    if (f_chance({self.get(k_rng), V(0.2)}).b()) {
      c_.put(k_status, V::null());
      Battle_msg(self, {js::cat({c_.get(k_name), " thawed out!"})});
    } else {
      Battle_msg(self, {js::cat({c_.get(k_name), " is frozen solid!"})});
      return V(false);
    }
  }
  if (!Battle_obeys(self, {c_, move_}).b()) { return V(false); }
  if (!self.get(k_ownWill).isNull()) { move_ = GameData_getMove(self.get(k_data), {c_.get(k_ref).get(k_moves).at(self.get(k_ownWill)).get(k_id)}); }
  if (c_.get(k_hooks).get(k_truant).b()) {
    c_.put(k_truantLoaf, V(!c_.get(k_truantLoaf).b()));
    if (!c_.get(k_truantLoaf).b()) {
      Battle_msg(self, {js::cat({c_.get(k_name), " is loafing around!"})});
      return V(false);
    }
  }
  const V fir_ = Battle_fieldParts(self, {}).find([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_flinchImmuneIfRaised).b(); }).oget(k_mods).oget(k_flinchImmuneIfRaised);
  if (((fir_.b() && c_.get(k_volatiles).has(s_flinch)) && (c_.get(k_boosts).at(fir_).n() > 0.0))) { c_.get(k_volatiles).del(s_flinch); }
  if (c_.get(k_volatiles).has(s_flinch)) {
    Battle_msg(self, {js::cat({c_.get(k_name), " flinched and couldn't move!"})});
    if (c_.get(k_hooks).get(k_onFlinch).b()) { Battle_boost(self, {c_, c_.get(k_hooks).get(k_onFlinch).get(k_stats)}); }
    for (js::Iter it2(Battle_fieldParts(self, {})); it2.next();) { const V p_ = it2.value();
      const V fd_ = p_.get(k_mods).get(k_flinchDamage);
      if ((((fd_.b() && !c_.get(k_fainted).b()) && !c_.get(k_hooks).get(k_magicGuard).b()) && !js::optB(fd_.get(k_exemptAbilities), [&](const V& o3) { return o3.includes(c_.get(k_ability)); }))) { Battle_applyDamage(self, {c_, V(js::maxOf({1.0, std::floor((c_.get(k_maxHp).n() * fd_.get(k_percent).n()))})), V::rec().p(k_indirect, V(true))}); }
    }
    return V(false);
  }
  if (!move_.get(k_isZ).b()) {
    if (c_.get(k_disabledMove).eq(move_.get(k_id))) {
      Battle_msg(self, {js::cat({c_.get(k_name), "'s ", move_.get(k_name), " is disabled!"})});
      return V(false);
    }
    const V v_ = Battle_flagDisabledBy(self, {c_, move_});
    if (v_.b()) {
      Battle_msg(self, {js::cat({c_.get(k_name), " can't use ", move_.get(k_name), " because of ", v_, "!"})});
      return V(false);
    }
    if ((c_.get(k_volatiles).has(s_taunt) && Battle_passive(self, {move_}).b())) {
      Battle_msg(self, {js::cat({c_.get(k_name), " can't use ", move_.get(k_name), " after the taunt!"})});
      return V(false);
    }
    if (Battle_imprisoned(self, {c_, move_.get(k_id)}).b()) {
      Battle_msg(self, {js::cat({c_.get(k_name), " can't use its sealed ", move_.get(k_name), "!"})});
      return V(false);
    }
  }
  for (js::Iter it4(V::arr().spread(c_.get(k_volatiles))); it4.next();) { const V v_ = it4.at(0); const V n_ = it4.at(1);
    const V def_ = self.get(k_data).get(k_volatiles).mGet(v_);
    if (!def_.oget(k_selfHit).b()) { continue; }
    if ((def_.get(k_countOnMove).b() && (n_.n() > 0.0))) {
      if ((n_.n() <= 1.0)) {
        Battle_endVolatile(self, {c_, v_});
        continue;
      }
      c_.get(k_volatiles).mSet(v_, V((n_.n() - 1.0)));
    }
    Battle_msg(self, {Battle_fmtVolatile(self, {def_.get(k_selfHit).get(k_message).nn(s_name_is_affected_by_volatile), c_, def_})});
    if (f_chance({self.get(k_rng), def_.get(k_selfHit).get(k_chance)}).b()) {
      Battle_msg(self, {Battle_fmtVolatile(self, {def_.get(k_selfHit).get(k_hitMessage).nn(s_It_hurt_itself), c_, def_})});
      Battle_applyDamage(self, {c_, Battle_selfHitDamage(self, {c_, def_.get(k_selfHit).get(k_power), f_randInt({self.get(k_rng), V(0.0), V(15.0)})}), V::rec().p(k_selfHit, V(true))});
      return V(false);
    }
  }
  if ((c_.get(k_volatiles).has(s_infatuation) && f_chance({self.get(k_rng), V(0.5)}).b())) {
    Battle_msg(self, {js::cat({c_.get(k_name), " is immobilized by love!"})});
    return V(false);
  }
  if (((c_.get(k_status).is(s_par) && !freely_) && f_chance({self.get(k_rng), V(0.25)}).b())) {
    Battle_msg(self, {js::cat({c_.get(k_name), " is paralyzed! It can't move!"})});
    return V(false);
  }
  return V(true); return V();
}

V Battle_useMove(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& a_ = a[1];
  if (user_.get(k_fainted).b()) { return V(); }
  self.put(k_fieldTrigger, V::null());
  user_.put(k_repeatGuard, V::null());
  for (js::Iter it1(V::arr().spread(user_.get(k_volatiles))); it1.next();) { const V v_ = it1.at(0);
    if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_endsOnOwnMove).b()) {
      user_.get(k_volatiles).del(v_);
      user_.get(k_volatileSource).del(v_);
      if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_failsIfRepeated).b()) { user_.put(k_repeatGuard, v_); }
    }
  }
  const V failBefore_ = self.get(k_failSaid);
  self.put(k_failSaid, V(false));
  self.put(k_moveAborted, self.set(k_moveReached, V(false)));
  self.put(k_usedAs, V::null());
  const V callerBefore_ = self.get(k_calledBy);
  self.put(k_calledBy, V::null());
  self.get(k_shelled).clear();
  self.put(k_moveLanded, V::null());
  self.put(k_moveKoed, V(false));
  const V prevUser_ = self.get(k_currentMoveUser); const V lock_ = (self.get(k_externalMove).oget(k_user).eq(user_) ? V::null() : user_.get(k_locked)); const V lockLeft_ = lock_.oget(k_turns);
  self.put(k_currentMoveUser, user_);
  self.inc(k_faintHold, 1.0);
  { const auto end2 = js::finally([&] {
      self.inc(k_faintHold, -1.0);
      self.put(k_currentMoveUser, prevUser_);
      self.put(k_calledBy, callerBefore_);
      self.put(k_abilityIgnorer, V::null());
      self.put(k_powerRoll, V::null());
      self.put(k_gemBoost, V::null());
      self.put(k_volatileBoosts, V::null());
      self.put(k_rolledPower, V::null());
      self.put(k_levelRoll, V::null());
      self.put(k_calledBoost, V::null());
      self.put(k_activeCombo, V::null());
    });
    Battle_useMoveInner(self, {user_, a_});
    Battle_settleBoosts(self, {});
  }
  Battle_spendBoosts(self, {user_, self.get(k_usedAs).nnV([&] { return V::rec().p(k_move, Battle_moveFor(self, {user_, a_})).p(k_type, Battle_moveFor(self, {user_, a_}).get(k_type)); })});
  if (((lock_.oget(k_kind).is(s_rampage) && user_.get(k_locked).eq(lock_)) && lock_.get(k_turns).eq(lockLeft_))) { Battle_stopRampage(self, {user_}); }
  user_.put(k_failedTurn, ((self.get(k_moveAborted).b() || (self.get(k_failSaid).b() && !self.get(k_moveLanded).b())) ? self.get(k_turn) : V(-1.0)));
  const V worked_ = self.get(k_moveLanded).nnV([&] { return self.get(k_moveReached).andV([&] { return V(!self.get(k_failSaid).b()); }); }); const V done_ = (self.get(k_moveAborted).b() ? V::null() : self.get(k_usedAs)); const V aimedAt_ = self.get(k_lastTarget);
  if (worked_.b()) { user_.put(k_workedTurn, self.get(k_turn)); } else if (user_.get(k_workedTurn).eq(self.get(k_turn))) { user_.put(k_workedTurn, V(-1.0)); }
  self.put(k_moveLanded, V::null());
  self.put(k_failSaid, failBefore_);
  self.put(k_precedingMove, ((worked_.b() && self.get(k_lastMoveUsedId).b()) ? V::rec().p(k_id, self.get(k_lastMoveUsedId)).p(k_turn, self.get(k_turn)) : V::null()));
  Battle_processFaints(self, {});
  const V ft_ = self.get(k_fieldTrigger);
  self.put(k_fieldTrigger, V::null());
  if (ft_.oget(k_used).b()) { Battle_afterMoveField(self, {ft_}); }
  if ((worked_.b() && !self.get(k_snatching).b())) { Battle_dance(self, {user_}); }
  Battle_flushStageEvents(self, {});
  Battle_petrifyDrain(self, {user_});
  Battle_update(self, {});
  Battle_runSymbiosis(self, {});
  if (done_.b()) { Battle_stirUp(self, {user_, done_.get(k_type)}); }
  const V out_ = self.get(k_selfSwitch);
  self.put(k_selfSwitch, V::null());
  if (done_.b()) { Battle_followUp(self, {user_, done_, aimedAt_}); }
  if (((out_.b() && !self.get(k_pendingDrags).includes(out_.get(k_c))) && !self.get(k_pendingEjects).some([&](const V& p_, const V&) -> bool { return (p_.get(k_by).eq(out_.get(k_c)) || p_.get(k_holder).eq(out_.get(k_c))); }))) {
    self.get(k_pendingEjects).unshift({V::rec().p(k_holder, out_.get(k_c)).p(k_how, s_move).p(k_pass, out_.get(k_passBoosts)).p(k_fleesWild, out_.get(k_fleesWild)).p(k_to, (out_.get(k_c).eq(user_) ? a_.get(k_switchTo) : V()))});
  }
  if ((!self.get(k_turnQueue).b() && !self.get(k_extraMove).b())) { Battle_runExits(self, {}); } return V();
}

V Battle_useExtra(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1]; const V& target_ = a[2];
  const V was_ = V::rec().p(k_failed, c_.get(k_failedTurn)).p(k_worked, c_.get(k_workedTurn)).p(k_streak, c_.get(k_moveStreak)).p(k_uses, c_.get(k_consecutiveUses)).p(k_held, c_.get(k_usedWith)).p(k_last, c_.get(k_lastUsedId)); const V last_ = self.get(k_lastMoveUsedId); const V lastZ_ = self.get(k_lastMoveUsedZ); const V prior_ = self.get(k_precedingMove); const V before_ = self.get(k_extraMove);
  self.put(k_extraMove, V(true));
  self.put(k_externalMove, V::rec().p(k_user, c_).p(k_move, move_));
  { const auto end1 = js::finally([&] {
      self.put(k_extraMove, before_);
      self.put(k_externalMove, V::null());
    });
    Battle_useMove(self, {c_, V::rec().p(k_kind, s_move).p(k_slot, V(self.get(k_sides).at(c_.get(k_side)).get(k_active).indexOf(c_))).p(k_moveIndex, V(-1.0)).p(k_target, target_)});
  }
  c_.put(k_failedTurn, was_.get(k_failed));
  c_.put(k_workedTurn, was_.get(k_worked));
  c_.put(k_moveStreak, was_.get(k_streak));
  c_.put(k_consecutiveUses, was_.get(k_uses));
  c_.put(k_usedWith, was_.get(k_held));
  c_.put(k_lastUsedId, was_.get(k_last));
  self.put(k_lastMoveUsedId, last_);
  self.put(k_lastMoveUsedZ, lastZ_);
  self.put(k_precedingMove, prior_); return V();
}

V Battle_followUp(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& done_ = a[1]; const V& at_ = a[2];
  if ((((c_.get(k_fainted).b() || !c_.get(k_isActive).b()) || self.get(k_ended).b()) || self.get(k_extraMove).b())) { return V(); }
  for (js::Iter it1(c_.get(k_hooks).get(k_followUps).nnV([&] { return V::arr({}); })); it1.next();) { const V f_ = it1.value();
    if ((!self.get(k_data).get(k_moves).has(f_.get(k_move)) || !Battle_moveMatches(self, {f_, done_.get(k_move), done_.get(k_type)}).b())) { continue; }
    const V move_ = GameData_getMove(self.get(k_data), {f_.get(k_move)}); const V to_ = ((((at_.b() && !at_.get(k_side).eq(c_.get(k_side))) && !at_.get(k_fainted).b()) && at_.get(k_isActive).b()) ? V::rec().p(k_side, at_.get(k_side)).p(k_slot, V(self.get(k_sides).at(at_.get(k_side)).get(k_active).indexOf(at_))) : V());
    const V targets_ = Battle_resolveTargets(self, {c_, move_, to_, move_.get(k_type)}).filter([&](const V& t_, const V&) -> bool { return !t_.get(k_fainted).b(); });
    if (((Battle_aimed(self, {move_}).b() && !js::truthy(targets_.len())) || Battle_wontWork(self, {c_, move_, move_.get(k_type), targets_}).b())) { continue; }
    V type_ = move_.get(k_type);
    if (f_.get(k_typeBestOf).b()) {
      double top_ = 0.0;
      type_ = f_.get(k_otherwise).nnV([&] { return type_; });
      for (js::Iter it2(f_.get(k_typeBestOf)); it2.next();) { const V t_ = it2.value();
        const double worth_ = (Battle_soakFor(self, {c_, targets_.at(0.0), t_}).b() ? 0.0 : js::NN{Battle_effectiveness(self, {t_, targets_.at(0.0), c_, move_}).n(), Battle_stabFor(self, {c_, t_}).n()}.mul());
        if ((worth_ > top_)) {
          top_ = worth_;
          type_ = t_;
        }
      }
    }
    Battle_useExtra(self, {c_, (type_.eq(move_.get(k_type)) ? move_ : V::rec().spread(move_).p(k_type, type_)), to_});
    return V();
  } return V();
}

V Battle_thawsUser(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1];
  return V((move_.get(k_flags).includes(s_defrost) && (!move_.get(k_usesUpType).b() || c_.get(k_types).includes(move_.get(k_type))))); return V();
}

V Battle_stopRampage(const V& self, const Args& a) {
  const V& user_ = a[0];
  if ((!user_.get(k_locked).b() || Battle_lockRunsOn(self, {user_}).b())) { return V(); }
  const V move_ = self.get(k_data).get(k_moves).mGet(user_.get(k_locked).get(k_moveId));
  if (((move_.oget(k_rampage).b() && !move_.get(k_rampageNoConfusion).b()) && (user_.get(k_locked).get(k_turns).n() <= 1.0))) { user_.put(k_rampageOver, V(true)); }
  user_.put(k_locked, V::null()); return V();
}

V Battle_dance(const V& self, const Args& a) {
  const V& user_ = a[0];
  const V id_ = self.get(k_lastMoveUsedId);
  if ((((self.get(k_dancing).b() || self.get(k_ended).b()) || !id_.b()) || !self.get(k_data).get(k_moves).has(id_))) { return V(); }
  const V move_ = GameData_getMove(self.get(k_data), {id_});
  if (!move_.get(k_flags).includes(s_dance)) { return V(); }
  const V danced_ = self.get(k_lastTarget);
  const V dancers_ = Battle_allActive(self, {}).filter([&](const V& d_, const V&) -> bool { return ((!d_.eq(user_) && d_.get(k_hooks).get(k_copiesDanceMoves).b()) && !Battle_hiddenIn(self, {d_}).b()); }).sort([&](const V& x_, const V& y_) -> double { return (x_.get(k_stats).get(k_spe).n() - y_.get(k_stats).get(k_spe).n()); });
  for (js::Iter it1(dancers_); it1.next();) { const V d_ = it1.value();
    if ((d_.get(k_fainted).b() || self.get(k_ended).b())) { continue; }
    const V aim_ = (((d_.get(k_side).eq(user_.get(k_side)) && danced_.b()) && !danced_.get(k_side).eq(d_.get(k_side))) ? danced_ : user_); const double slot_ = self.get(k_sides).at(aim_.get(k_side)).get(k_active).indexOf(aim_);
    Battle_msg(self, {js::cat({"[", Battle_abilityName(self, {d_}), "] ", d_.get(k_name), " joined in the dance!"})});
    self.put(k_dancing, V(true));
    self.put(k_externalMove, V::rec().p(k_user, d_).p(k_move, move_));
    { const auto end2 = js::finally([&] {
        self.put(k_dancing, V(false));
        self.put(k_externalMove, V::null());
      });
      Battle_useMove(self, {d_, V::rec().p(k_kind, s_move).p(k_slot, V(self.get(k_sides).at(d_.get(k_side)).get(k_active).indexOf(d_))).p(k_moveIndex, V(-1.0)).p(k_target, ((slot_ >= 0.0) ? V::rec().p(k_side, aim_.get(k_side)).p(k_slot, V(slot_)) : V()))});
    }
  } return V();
}

V Battle_pursue(const V& self, const Args& a) {
  const V& c_ = a[0]; const V calledBack_ = a[1].isUndef() ? V(false) : a[1];
  const V q_ = self.get(k_turnQueue);
  if (!q_.b()) { return V(); }
  const double slot_ = self.get(k_sides).at(c_.get(k_side)).get(k_active).indexOf(c_);
  { V i_ = self.get(k_turnPos).add(V(1.0)); for (; (((i_.n() < q_.len()) && !c_.get(k_fainted).b()) && !self.get(k_ended).b()); i_ = V(i_.n() + 1.0)) {
      const V e_ = q_.at(i_);
      if ((((!e_.get(k_a).get(k_kind).is(s_move) || e_.get(k_c).get(k_side).eq(c_.get(k_side))) || e_.get(k_c).get(k_fainted).b()) || !e_.get(k_side).get(k_active).at(e_.get(k_a).get(k_slot)).eq(e_.get(k_c)))) { continue; }
      if (!Battle_moveFor(self, {e_.get(k_c), e_.get(k_a)}).get(k_hitsSwitchingTarget).b()) { continue; }
      q_.splice({i_, V(1.0)});
      i_ = V(i_.n() + -1.0);
      if (e_.get(k_a).get(k_mega).b()) { Battle_megaEvolve(self, {e_.get(k_c)}); }
      if (e_.get(k_a).get(k_tera).b()) { Battle_terastallize(self, {e_.get(k_c)}); }
      e_.get(k_c).put(k_movedThisTurn, V(true));
      e_.get(k_c).inc(k_moveActions, 1.0);
      self.put(k_pursued, c_);
      self.put(k_calledBack, (calledBack_.b() ? c_ : V::null()));
      { const auto end1 = js::finally([&] {
          self.put(k_pursued, self.set(k_calledBack, V::null()));
        });
        Battle_useMove(self, {e_.get(k_c), V::rec().spread(e_.get(k_a)).p(k_target, V::rec().p(k_side, c_.get(k_side)).p(k_slot, V(slot_)))});
      }
    } } return V();
}

V Battle_stillToMove(const V& self, const Args& a) {
  const V& c_ = a[0];
  if (c_.get(k_fainted).b()) { return V(false); }
  const V q_ = self.get(k_turnQueue);
  return (q_.b() ? V(q_.some([&](const V& e_, const V& i_) -> bool { return ((((i_.n() > self.get(k_turnPos).n()) && e_.get(k_c).eq(c_)) && e_.get(k_a).get(k_kind).is(s_move)) && e_.get(k_side).get(k_active).at(e_.get(k_a).get(k_slot)).eq(c_)); })) : V(!c_.get(k_movedThisTurn).b())); return V();
}

V Battle_fail(const V& self, const Args& a) {
  const V text_ = a[0].isUndef() ? s_But_it_failed : a[0];
  Battle_msg(self, {text_});
  self.put(k_failSaid, self.set(k_effectMissed, V(true))); return V();
}

V Battle_aside(const V& self, const Args& a) {
  const V& fn_ = a[0];
  const V said_ = self.get(k_failSaid); const V missed_ = self.get(k_effectMissed);
  fn_({});
  self.put(k_failSaid, said_);
  self.put(k_effectMissed, missed_); return V();
}

V Battle_dampActive(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& except_ = a[1];
  return V(Battle_allActive(self, {}).some([&](const V& o_, const V&) -> bool { return ((!o_.eq(except_) && !o_.get(k_fainted).b()) && Battle_defHooks(self, {user_, o_}).get(k_preventsSelfKO).b()); })); return V();
}

V Battle_takeStance(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V way_ = user_.get(k_hooks).get(k_stances);
  if ((way_.b() && !move_.get(k_category).is(s_status))) { Battle_enterStance(self, {user_, s_attack}); } else if (js::optB(way_.oget(k_guardMoves), [&](const V& o1) { return o1.includes(move_.get(k_id)); })) { Battle_enterStance(self, {user_, s_guard}); }
  const V st_ = user_.get(k_hooks).get(k_onBeforeMove).oget(k_stance);
  if (((!st_.b() || user_.get(k_megaEvolved).b()) || user_.get(k_transformed).b())) { return V(); }
  const bool attacks_ = !move_.get(k_category).is(s_status);
  const bool guards_ = ((!attacks_ && (!st_.get(k_defensiveFlag).b() || move_.get(k_flags).includes(st_.get(k_defensiveFlag)))) && (!st_.get(k_defensiveMoves).b() || st_.get(k_defensiveMoves).includes(move_.get(k_id))));
  const V key_ = (attacks_ ? st_.get(k_offensiveForm) : (guards_ ? st_.get(k_defensiveForm) : V::null()));
  const V want_ = (key_.b() ? BattleCreature_resolveForm(user_, {key_}) : V::null());
  if ((!want_.b() || want_.eq(user_.get(k_formId)))) { return V(); }
  BattleCreature_changeForm(user_, {want_, V(false)});
  Battle_msg(self, {js::cat({user_.get(k_name), " changed to ", user_.get(k_species).get(k_name), "!"})});
  const V stats_ = (attacks_ ? st_.get(k_toOffensiveStats) : st_.get(k_toDefensiveStats));
  if (stats_.b()) { Battle_boost(self, {user_, stats_}); } return V();
}

V Battle_swift(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  const V s_ = user_.get(k_hooks).get(k_skipsWaits);
  return (!!s_.b() ? Battle_moveMatches(self, {s_, move_, move_.get(k_type)}) : V(false)); return V();
}

V Battle_payHp(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1];
  if (((!move_.get(k_costsHp).b() || user_.get(k_fainted).b()) || user_.get(k_hooks).get(k_magicGuard).b())) { return V(); }
  const V before_ = user_.get(k_hp);
  Battle_msg(self, {js::cat({user_.get(k_name), " was damaged by recoil!"})});
  Battle_applyDamage(self, {user_, V(js::maxOf({1.0, js::round((user_.get(k_maxHp).n() * move_.get(k_costsHp).n()))})), V::rec().p(k_indirect, V(true))});
  Battle_exitIfHurt(self, {user_, before_}); return V();
}

V Battle_calledMove(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& t_ = a[2];
  const V cm_ = move_.get(k_callsMove);
  V pool_ = V::arr({});
  if (cm_.get(k_from).is(s_any)) { pool_ = V::arr().spread(self.get(k_data).get(k_moves).keys()).sortText(); } else if (cm_.get(k_from).is(s_ownMoves)) { pool_ = (Battle_asleep(self, {user_}).b() ? user_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { return m_.get(k_id); }) : V::arr({})); } else if (cm_.get(k_from).is(s_party)) { pool_ = self.get(k_sides).at(user_.get(k_side)).get(k_party).filter([&](const V& p_, const V&) -> bool { return (!p_.eq(user_) && !p_.get(k_taken).b()); }).flatMap([&](const V& p_, const V&) -> V { return p_.get(k_ref).get(k_moves).mapV([&](const V& m_, const V&) -> V { return m_.get(k_id); }); }); } else if (cm_.get(k_from).is(s_lastUsed)) { pool_ = ((self.get(k_lastMoveUsedId).b() && !self.get(k_lastMoveUsedZ).b()) ? V::arr({self.get(k_lastMoveUsedId)}) : V::arr({})); } else if (cm_.get(k_from).is(s_targetChosen)) {
    const V ta_ = (t_.b() ? self.get(k_chosen).mGet(t_) : V());
    const V tm_ = ((((t_.b() && !t_.get(k_movedThisTurn).b()) && !t_.get(k_volatiles).has(s_recharge)) && ta_.oget(k_kind).is(s_move)) ? Battle_chosenMove(self, {t_, ta_}) : V());
    pool_ = (((tm_.b() && !tm_.get(k_category).is(s_status)) && !tm_.get(k_isZ).b()) ? V::arr({tm_.get(k_id)}) : V::arr({}));
  } else { pool_ = ((t_.oget(k_lastMoveId).b() && !t_.get(k_lastWasZ).b()) ? V::arr({t_.get(k_lastMoveId)}) : V::arr({})); }
  const V list_ = pool_.filter([&](const V& id_, const V&) -> bool { return self.get(k_data).get(k_moves).has(id_); }).mapV([&](const V& id_, const V&) -> V { return GameData_getMove(self.get(k_data), {id_}); }).filter([&](const V& m_, const V&) -> bool { return (((((!m_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id)) && !m_.get(k_callsMove).b()) && !m_.get(k_isZ).b()) && (!cm_.get(k_requireFlag).b() || m_.get(k_flags).includes(cm_.get(k_requireFlag)))) && (!cm_.get(k_excludeFlag).b() || !m_.get(k_flags).includes(cm_.get(k_excludeFlag)))) && (!cm_.get(k_minPower).b() || (m_.get(k_power).n() >= cm_.get(k_minPower).n()))); });
  if (!js::truthy(list_.len())) { return V::null(); }
  return ((list_.len() == 1.0) ? list_.at(0.0) : list_.at(f_randInt({self.get(k_rng), V(0.0), V((list_.len() - 1.0))}))); return V();
}

V Battle_heldBack(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& move_ = a[1]; const V& copied_ = a[2];
  const auto other_ = [&](const Args& a) -> bool { const V& id_ = a[0]; return ((!!id_.b() && !id_.eq(move_.get(k_id))) && c_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(id_); })); };
  if (move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id))) { return V(false); }
  if ((!Battle_choiceLock(self, {c_, move_}).b() && !(copied_.b() && (other_({c_.get(k_encoreMove)}) || ((!!c_.get(k_locked).b() && !c_.get(k_locked).get(k_kind).is(s_charge)) && other_({c_.get(k_locked).get(k_moveId)})))))) { return V(false); }
  Battle_msg(self, {js::cat({c_.get(k_name), " used ", move_.get(k_name), "!"})});
  Battle_fail(self, {});
  return V(true); return V();
}

V Battle_useMoveInner(const V& self, const Args& a) {
  const V& user_ = a[0]; V a_ = a[1];
  self.put(k_selfSwitch, V::null());
  Battle_syncWeatherTypes(self, {});
  const V ext_ = (self.get(k_externalMove).oget(k_user).eq(user_) ? self.get(k_externalMove).get(k_move) : V::null());
  self.put(k_externalMove, V::null());
  const bool z_ = (!ext_.b() && !!Battle_zMoveOf(self, {user_, a_}).b()); const bool lent_ = (z_ && !!Battle_crystalOf(self, {user_}).oget(k_moves).b());
  V move_ = (ext_.b() ? Battle_fieldMove(self, {ext_}) : Battle_moveFor(self, {user_, a_}));
  const double encored_ = (((((!ext_.b() && !z_) && user_.get(k_encoreMove).b()) && !move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id))) && !user_.get(k_ref).get(k_moves).at(a_.get(k_moveIndex)).oget(k_id).eq(user_.get(k_encoreMove))) ? user_.get(k_ref).get(k_moves).findIndex([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(user_.get(k_encoreMove)); }) : -1.0);
  if ((encored_ >= 0.0)) {
    self.put(k_calledBy, V::rec().p(k_user, user_).p(k_move, Battle_chosenMove(self, {user_, a_})).p(k_encored, V(true)));
    a_ = V::rec().spread(a_).p(k_moveIndex, V(encored_)).p(k_target, V());
    move_ = Battle_moveFor(self, {user_, a_});
  }
  if ((!ext_.b() && !js::optB(move_.get(k_onHitEffects), [&](const V& o1) { return o1.some([&](const V& e_, const V&) -> bool { return (((e_.get(k_type).is(s_volatile_2) && Battle_isGuard(self, {e_.get(k_volatile)}).b()) || (e_.get(k_type).is(s_swapPositions) && e_.get(k_stall).b())) || (e_.get(k_type).is(s_setSideCondition) && self.get(k_data).get(k_sideConditions).mGet(e_.get(k_condition)).oget(k_guards).oget(k_countsAsGuard).b())); }); }))) { user_.put(k_protectStreak, V(0.0)); }
  const bool continuing_ = (!ext_.b() && user_.get(k_locked).oget(k_moveId).eq(move_.get(k_id))); const V lockBefore_ = user_.get(k_locked);
  if (((user_.get(k_locked).b() && !continuing_) && !ext_.b())) { user_.put(k_locked, V::null()); }
  const bool resting_ = ((!!user_.get(k_carriedBy).b() || !!user_.get(k_commanding).b()) || user_.get(k_volatiles).has(s_recharge));
  const V picked_ = (ext_.b() ? move_ : Battle_chosenMove(self, {user_, a_}));
  const V settled_ = self.get(k_snatching).orV([&] { return self.get(k_extraMove); }).orV([&] { return self.get(k_headstrong); });
  self.put(k_headstrong, V(false));
  if (!settled_.b()) {
    const V able_ = Battle_canAct(self, {user_, picked_}); const V will_ = self.get(k_ownWill);
    self.put(k_ownWill, V::null());
    if ((!able_.b() || ((!z_ && will_.isNull()) && Battle_heldBack(self, {user_, move_, V(!!ext_.b())}).b()))) {
      self.put(k_moveAborted, V(!resting_));
      if (ext_.b()) { return V(); }
      if (!user_.get(k_locked).oget(k_kind).is(s_rampage)) { user_.put(k_locked, V::null()); } else { Battle_stopRampage(self, {user_}); }
      Battle_freeCarried(self, {user_, V(true)});
      return V();
    }
    if (!will_.isNull()) {
      self.put(k_headstrong, V(true));
      Battle_useMoveInner(self, {user_, V::rec().p(k_kind, s_move).p(k_slot, a_.get(k_slot)).p(k_moveIndex, will_)});
      return V();
    }
  }
  if ((user_.get(k_status).is(s_frz) && (!user_.get(k_hooks).get(k_unhinderedByStatus).b() || Battle_thawsUser(self, {user_, move_}).b()))) {
    user_.put(k_status, V::null());
    Battle_msg(self, {js::cat({user_.get(k_name), " thawed out!"})});
  }
  if ((user_.get(k_status).is(s_slp) && move_.get(k_wakesUser).b())) {
    user_.put(k_status, V::null());
    user_.put(k_sleepTurns, V(0.0));
    Battle_msg(self, {js::cat({user_.get(k_name), " woke up!"})});
  }
  const V bm_ = user_.get(k_hooks).get(k_onBeforeMove);
  if (bm_.oget(k_autoMega).b()) { Battle_megaEvolve(self, {user_}); }
  if ((move_.get(k_failsIfHit).b() && user_.get(k_struck).b())) {
    Battle_msg(self, {move_.get(k_failsIfHit).get(k_message).replaceAll(s_name, user_.get(k_name))});
    self.put(k_moveAborted, V(true));
    return V();
  }
  const V slot_ = ((ext_.b() || lent_) ? V() : user_.get(k_ref).get(k_moves).at(a_.get(k_moveIndex)));
  if (((!move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id)) && slot_.b()) && !continuing_)) {
    if ((slot_.get(k_pp).n() <= 0.0)) {
      Battle_msg(self, {js::cat({user_.get(k_name), " has no PP left for ", move_.get(k_name), "!"})});
      self.put(k_moveAborted, V(true));
      return V();
    }
    Battle_takePp(self, {slot_, V(1.0)});
  }
  if (!ext_.b()) {
    user_.put(k_lastMoveId, (z_ ? picked_.get(k_id) : slot_.oget(k_id).nnV([&] { return move_.get(k_id); })));
    user_.put(k_lastWasZ, V(z_));
    user_.put(k_lastAim, a_.get(k_target));
  }
  user_.get(k_movesUsed).add1(slot_.oget(k_id).nnV([&] { return move_.get(k_id); }));
  if (((((!z_ && !self.get(k_snatching).b()) && !self.get(k_extraMove).b()) && !move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id))) && (!ext_.b() || user_.get(k_ref).get(k_moves).some([&](const V& m_, const V&) -> bool { return m_.get(k_id).eq(move_.get(k_id)); })))) {
    if (Battle_heldOf(self, {user_}).oget(k_lockMove).b()) { user_.nnUpd(k_lockedMove, [&] { return slot_.oget(k_id).nnV([&] { return move_.get(k_id); }); }); }
    if (user_.get(k_hooks).get(k_locksMove).b()) { user_.nnUpd(k_abilityLock, [&] { return slot_.oget(k_id).nnV([&] { return move_.get(k_id); }); }); }
  }
  if (z_) { Battle_unleash(self, {user_}); }
  bool bonus_ = z_;
  if (!move_.get(k_callsMove).b()) { Battle_takeStance(self, {user_, move_}); }
  if ((move_.get(k_needsSprung).b() && !user_.get(k_sprung).b())) {
    if (slot_.b()) { Battle_pressPp(self, {user_, move_, slot_, Battle_resolveTargets(self, {user_, move_, a_.get(k_target)})}); }
    Battle_msg(self, {move_.get(k_needsSprung).get(k_message).replaceAll(s_name, user_.get(k_name))});
    return V();
  }
  V whileAsleep_ = V(!!move_.get(k_asleepOnly).b());
  if (move_.get(k_callsMove).b()) {
    if (!whileAsleep_.b()) whileAsleep_ = V(!!move_.get(k_callsMove).get(k_whileAsleep).b());
    const V moveCaller_ = move_; const V aim_ = (move_.get(k_callsMove).get(k_from).startsWith(s_target) ? Battle_resolveTargets(self, {user_, move_, a_.get(k_target)}).at(0.0) : V());
    const V called2_ = Battle_calledMove(self, {user_, move_, aim_});
    self.nnUpd(k_calledBy, [&] { return V::rec().p(k_user, user_).p(k_move, move_); });
    Battle_msg(self, {js::cat({user_.get(k_name), " used ", move_.get(k_name), "!"})});
    if (bonus_) {
      bonus_ = false;
      Battle_zBonus(self, {user_, picked_});
    }
    if (((aim_.b() && !aim_.eq(user_)) && Battle_invulnerableTo(self, {user_, aim_, move_}).b())) {
      Battle_fail(self, {js::cat({user_.get(k_name), "'s move missed ", aim_.get(k_name), "!"})});
      return V();
    }
    if (((aim_.b() && !aim_.eq(user_)) && (((Battle_priorityBlocked(self, {user_, aim_, move_}).b() || Battle_protectedFrom(self, {user_, aim_, move_}).b()) || Battle_abilityImmune(self, {aim_, move_, move_.get(k_type), user_}).b()) || Battle_boostBlocked(self, {user_, aim_, move_, move_.get(k_type)}).b()))) { return V(); }
    if (!called2_.b()) {
      Battle_fail(self, {});
      self.put(k_lastMoveUsedId, move_.get(k_id));
      self.put(k_lastMoveUsedZ, V(z_));
      return V();
    }
    if (move_.get(k_callsMove).get(k_message).b()) { Battle_msg(self, {move_.get(k_callsMove).get(k_message).replaceAll(s_name, user_.get(k_name)).replaceAll(s_move_2, called2_.get(k_name))}); }
    if (move_.get(k_callsMove).get(k_selfStats).b()) { Battle_boost(self, {user_, move_.get(k_callsMove).get(k_selfStats)}); }
    move_ = (called2_.get(k_naturePower).b() ? Battle_naturePowerMove(self, {called2_}) : Battle_fieldMove(self, {called2_}));
    if ((z_ && !move_.get(k_category).is(s_status))) { move_ = Battle_asZ(self, {move_, move_.get(k_type)}).nnV([&] { return move_; }); }
    if ((move_.get(k_callsMove).isUndef() && moveCaller_.get(k_callsMove).get(k_powerMultiplier).b())) { self.put(k_calledBoost, moveCaller_.get(k_callsMove).get(k_powerMultiplier)); }
    a_ = V::rec().spread(a_).p(k_target, (aim_.b() ? V::rec().p(k_side, aim_.get(k_side)).p(k_slot, V(self.get(k_sides).at(aim_.get(k_side)).get(k_active).indexOf(aim_))) : V()));
    const V stopped_ = (z_ ? V() : Battle_flagDisabledBy(self, {user_, move_}));
    if (stopped_.b()) {
      self.put(k_lastMoveUsedId, move_.get(k_id));
      self.put(k_lastMoveUsedZ, V(false));
      Battle_fail(self, {js::cat({user_.get(k_name), " can't use ", move_.get(k_name), " because of ", stopped_, "!"})});
      return V();
    }
    Battle_takeStance(self, {user_, move_});
  }
  self.put(k_lastMoveUsedId, move_.get(k_id));
  self.put(k_lastMoveUsedZ, V(!!move_.get(k_isZ).b()));
  const V streakBefore_ = ((Battle_streakGoesOn(self, {user_, move_}).b() && (user_.get(k_moveStreak).get(k_turn).n() >= (self.get(k_turn).n() - 1.0))) ? user_.get(k_moveStreak).get(k_n) : V(0.0));
  if (!streakBefore_.b()) { user_.put(k_moveStreak, V::null()); }
  if ((move_.get(k_locksUser).b() && slot_.b())) { user_.put(k_moveLock, slot_.get(k_id)); }
  const V ownPlace_ = (((!!a_.get(k_target).b() && !move_.get(k_delayed).b()) && !move_.get(k_target).is(s_selfOrAlly)) ? Battle_aimed(self, {move_}) : V(false)).andV([&] { return V(self.get(k_sides).at(a_.get(k_target).get(k_side)).get(k_active).at(a_.get(k_target).get(k_slot)).eq(user_)); });
  if ((ownPlace_.b() && continuing_)) { a_ = V::rec().spread(a_).p(k_target, V()); }
  if (((ownPlace_.b() && move_.get(k_charge).b()) && !continuing_)) {
    Battle_msg(self, {js::cat({user_.get(k_name), " used ", move_.get(k_name), "!"})});
    Battle_fail(self, {s_But_there_was_no_target});
    return V();
  }
  if ((move_.get(k_charge).b() && !continuing_)) {
    if (bonus_) {
      bonus_ = false;
      Battle_zBonus(self, {user_, picked_});
    }
    const V ch_ = move_.get(k_charge); const V ct_ = move_.get(k_carriesTarget);
    for (js::Iter it2(Battle_fieldParts(self, {})); it2.next();) { const V p_ = it2.value();
      const V fm_ = p_.get(k_mods).get(k_failMoves).nnV([&] { return V::arr({}); }).find([&](const V& f_, const V&) -> bool { return Battle_fieldFilterOk(self, {f_, user_, V(), move_, move_.get(k_type)}).b(); });
      if (fm_.b()) {
        Battle_msg(self, {js::cat({user_.get(k_name), " used ", move_.get(k_name), "!"})});
        Battle_msg(self, {fm_.get(k_message).nn(s_But_it_failed).replaceAll(s_name, user_.get(k_name)).replaceAll(s_field, p_.get(k_field).get(k_name))});
        return V();
      }
    }
    V carried_;
    if (ct_.b()) {
      carried_ = Battle_aimFor(self, {user_, move_, a_.get(k_target)});
      if ((((((!carried_.b() || carried_.get(k_fainted).b()) || carried_.get(k_side).eq(user_.get(k_side))) || Battle_hasVolatileWith(self, {carried_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_substitute).b()); })}).b()) || (!ct_.get(k_weightLimit).isUndef() && js::NN{Battle_weightOf(self, {carried_, user_}).n(), (ct_.get(k_weightLimit).n() * 10.0)}.ge())) || Battle_hiddenIn(self, {carried_}).b())) {
        Battle_msg(self, {js::cat({user_.get(k_name), " used ", move_.get(k_name), "!"})});
        Battle_fail(self, {});
        return V();
      }
      if (Battle_protectedFrom(self, {user_, carried_, V::rec().spread(move_).p(k_flags, move_.get(k_flags).filter([&](const V& f_, const V&) -> bool { return !f_.is(s_contact); }))}).b()) { return V(); }
    }
    Battle_takeGulpCatch(self, {user_, move_});
    Battle_msg(self, {ch_.get(k_message).replaceAll(s_name, user_.get(k_name)).replaceAll(s_target_2, carried_.oget(k_name).nn(s_))});
    const auto spared_ = [&](const Args& a) -> bool { const V& c_ = a[0]; return (!!c_.get(k_hooks).get(k_magicGuard).b() || !!js::optB(ch_.get(k_exemptTypes), [&](const V& o6) { return o6.some([&](const V& t_, const V&) -> bool { return c_.get(k_types).includes(t_); }); })); };
    if ((ch_.get(k_selfDamagePercent).b() && !spared_({user_}))) { Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * ch_.get(k_selfDamagePercent).n()))})), V::rec().p(k_indirect, V(true))}); }
    if ((((ch_.get(k_targetDamagePercent).b() && carried_.b()) && !carried_.get(k_fainted).b()) && !spared_({carried_}))) { Battle_applyDamage(self, {carried_, V(js::maxOf({1.0, std::floor((carried_.get(k_maxHp).n() * ch_.get(k_targetDamagePercent).n()))})), V::rec().p(k_indirect, V(true))}); }
    if (user_.get(k_fainted).b()) {
      if (carried_.b()) { Battle_freeCarried(self, {user_, V(false)}); }
      return V();
    }
    if (ch_.get(k_selfStats).b()) { Battle_boost(self, {user_, ch_.get(k_selfStats)}); }
    const V inWeather_ = (!!ch_.get(k_skip).b() ? V(true) : Battle_swift(self, {user_, move_})).orV([&] { return V(!!js::optB(ch_.get(k_skipInWeather), [&](const V& o10) { return o10.includes(Battle_weatherAt(self, {user_, user_}).nn(s_)); })); });
    if (((!inWeather_.b() && !move_.get(k_carriesTarget).b()) && Battle_heldOf(self, {user_}).oget(k_skipCharge).b())) {
      Battle_msg(self, {js::cat({user_.get(k_name), " became fully charged due to its ", GameData_getItem(self.get(k_data), {user_.get(k_item)}).get(k_name), "!"})});
      Battle_consumeItem(self, {user_});
    } else if (!inWeather_.b()) {
      if (slot_.b()) { Battle_pressPp(self, {user_, move_, slot_, (carried_.b() ? V::arr({carried_}) : Battle_resolveTargets(self, {user_, move_, a_.get(k_target)}))}); }
      Battle_proteanShift(self, {user_, move_, Battle_resolveMoveType(self, {user_, move_}).get(k_type)});
      user_.put(k_locked, V::rec().p(k_moveId, move_.get(k_id)).p(k_kind, s_charge).p(k_turns, V(1.0)).p(k_target, a_.get(k_target)).p(k_invulnerable, ch_.get(k_invulnerable)));
      if (carried_.b()) {
        carried_.put(k_carriedBy, user_);
        carried_.put(k_carriedMove, move_.get(k_id));
      }
      return V();
    }
  }
  Battle_countUse(self, {user_, move_, V((continuing_ && lockBefore_.oget(k_kind).is(s_charge)))});
  if ((continuing_ && user_.get(k_locked).oget(k_kind).is(s_charge))) {
    const V passenger_ = (move_.get(k_carriesTarget).b() ? Battle_allActive(self, {}).find([&](const V& c_, const V&) -> bool { return (c_.get(k_carriedBy).eq(user_) && !c_.get(k_fainted).b()); }) : V());
    user_.put(k_locked, V::null());
    Battle_freeCarried(self, {user_, V(false)});
    if (move_.get(k_carriesTarget).b()) {
      if (!passenger_.b()) {
        Battle_msg(self, {js::cat({user_.get(k_name), " used ", move_.get(k_name), "!"})});
        Battle_fail(self, {});
        return V();
      }
      a_ = V::rec().spread(a_).p(k_target, V::rec().p(k_side, passenger_.get(k_side)).p(k_slot, V(self.get(k_sides).at(passenger_.get(k_side)).get(k_active).indexOf(passenger_))));
    }
  }
  if (move_.get(k_storesDamage).b()) {
    const V sd_ = move_.get(k_storesDamage);
    if ((!continuing_ || !user_.get(k_stored).b())) {
      Battle_proteanShift(self, {user_, move_, move_.get(k_type)});
      user_.put(k_stored, V::rec().p(k_damage, V(0.0)).p(k_from, V::null()));
      user_.put(k_locked, V::rec().p(k_moveId, move_.get(k_id)).p(k_kind, s_store).p(k_turns, sd_.get(k_turns)).p(k_target, a_.get(k_target)));
      Battle_msg(self, {js::cat({user_.get(k_name), " is storing energy!"})});
      return V();
    }
    if ((user_.get(k_locked).b() && (user_.get(k_locked).inc(k_turns, -1.0) > 0.0))) {
      Battle_msg(self, {js::cat({user_.get(k_name), " is storing energy!"})});
      return V();
    }
    user_.put(k_locked, V::null());
    const V st_ = user_.get(k_stored);
    user_.put(k_stored, V::null());
    Battle_msg(self, {js::cat({user_.get(k_name), " unleashed its energy!"})});
    const V t_ = ((st_.get(k_from).oget(k_isActive).b() && !st_.get(k_from).get(k_fainted).b()) ? st_.get(k_from) : Battle_randomFoe(self, {user_}));
    if ((((!st_.get(k_damage).b() || !st_.get(k_from).b()) || !t_.b()) || t_.get(k_fainted).b())) {
      Battle_fail(self, {});
      return V();
    }
    const V blow_ = V::rec().spread(move_).p(k_target, s_normal).p(k_accuracy, V::null()).p(k_onHitEffects, V::arr({})).p(k_storesDamage, V()).p(k_fixedDamage, V::rec().p(k_kind, s_amount).p(k_value, V((st_.get(k_damage).n() * sd_.get(k_multiplier).n()))));
    self.put(k_fieldTrigger, V::rec().p(k_user, user_).p(k_move, blow_).p(k_type, blow_.get(k_type)).p(k_transition, V::null()));
    const V u2_ = Battle_moveUse(self, {user_, blow_, blow_.get(k_type)});
    Battle_strike(self, {u2_, V::arr({t_})});
    self.put(k_moveLanded, u2_.get(k_landed));
    return V();
  }
  self.put(k_cycleUsed, V(false));
  const V cbFrom_ = self.get(k_comboWaiting).mGet(user_);
  self.get(k_comboWaiting).del(user_);
  const V cbPart_ = (cbFrom_.b() ? js::opt(self.get(k_data).get(k_moves).mGet(cbFrom_).oget(k_combo).oget(k_partners), [&](const V& o14) { return o14.at(move_.get(k_id)); }) : V());
  if (cbPart_.b()) { self.put(k_activeCombo, V::rec().p(k_user, user_).spread(cbPart_)); } else if ((move_.get(k_combo).b() && self.get(k_turnQueue).b())) {
    const V q_ = self.get(k_turnQueue);
    { V i_ = self.get(k_turnPos).add(V(1.0)); for (; (i_.n() < q_.len()); i_ = V(i_.n() + 1.0)) {
        const V e_ = q_.at(i_);
        if ((((!e_.get(k_c).get(k_side).eq(user_.get(k_side)) || e_.get(k_c).eq(user_)) || e_.get(k_c).get(k_fainted).b()) || !e_.get(k_a).get(k_kind).is(s_move))) { continue; }
        const V m2_ = Battle_moveFor(self, {e_.get(k_c), e_.get(k_a)});
        if ((m2_.get(k_id).eq(move_.get(k_id)) || !move_.get(k_combo).get(k_partners).at(m2_.get(k_id)).b())) { continue; }
        Battle_actNext(self, {e_});
        self.get(k_comboWaiting).mSet(e_.get(k_c), move_.get(k_id));
        Battle_msg(self, {move_.get(k_combo).get(k_waitMessage).replaceAll(s_name, user_.get(k_name)).replaceAll(s_ally, e_.get(k_c).get(k_name))});
        return V();
      } }
  }
  if ((move_.get(k_randomType).b() && js::truthy(self.get(k_data).get(k_typechart).get(k_types).len()))) { self.put(k_rolledMoveType, V::rec().p(k_id, move_.get(k_id)).p(k_type, self.get(k_data).get(k_typechart).get(k_types).at(f_randInt({self.get(k_rng), V(0.0), V((self.get(k_data).get(k_typechart).get(k_types).len() - 1.0))})))); }
  if (move_.get(k_typeFromReflected).b()) { move_ = Battle_reflectedType(self, {user_, Battle_resolveTargets(self, {user_, move_, a_.get(k_target), move_.get(k_type)}).at(0.0), move_}); }
  const V resolved_ = Battle_resolveMoveType(self, {user_, move_});
  const V type_ = resolved_.get(k_type); const V ignoreTypeChart_ = resolved_.get(k_ignoreTypeChart);
  V powerMult_ = resolved_.get(k_powerMult);
  move_ = Battle_asUsedBy(self, {user_, move_});
  self.put(k_abilityIgnorer, ((move_.get(k_ignoresAbility).b() || (move_.get(k_category).is(s_status) && user_.get(k_hooks).get(k_statusMovesIgnoreAbilities).b())) ? user_ : V::null()));
  const V targets_ = Battle_counterTargets(self, {user_, move_, type_}).nnV([&] { return Battle_resolveTargets(self, {user_, move_, a_.get(k_target), type_}); }); const V drewIn_ = self.get(k_drewIn);
  move_ = Battle_betterCategory(self, {user_, move_, targets_.at(0.0)});
  const V transition_ = Battle_fieldTransition(self, {user_, move_, type_});
  if (((transition_.b() && !transition_.get(k_to).isUndef()) && !move_.get(k_category).is(s_status))) { powerMult_ = V(powerMult_.n() * 1.3); }
  self.put(k_lastTarget, targets_.at((targets_.len() - 1.0)).nn(V::null()));
  if (((!continuing_ && slot_.b()) && !move_.get(k_id).eq(Battle_get_fallbackMove(self).get(k_id)))) { Battle_pressPp(self, {user_, move_, slot_, targets_}); }
  const V damp_ = (move_.get(k_explodes).b() ? Battle_allActive(self, {}).find([&](const V& o_, const V&) -> bool { return Battle_defHooks(self, {user_, o_}).get(k_preventsSelfKO).b(); }) : V());
  const V stopper_ = damp_.nnV([&] { return Battle_priorityWard(self, {user_, move_, targets_}); });
  if ((stopper_.b() && bonus_)) { Battle_zBonus(self, {user_, picked_}); }
  if (stopper_.b()) {
    Battle_fail(self, {js::cat({"[", Battle_abilityName(self, {stopper_}), "] ", user_.get(k_name), " cannot use ", move_.get(k_name), "!"})});
    return V();
  }
  self.put(k_usedAs, V::rec().p(k_move, move_).p(k_type, type_));
  self.put(k_usingMove, V::rec().p(k_user, user_).p(k_move, move_).p(k_type, type_));
  const V called_ = ((slot_.b() && !slot_.get(k_id).eq(move_.get(k_id))) ? GameData_getMove(self.get(k_data), {slot_.get(k_id)}) : V::null());
  if (picked_.get(k_naturePower).b()) { self.nnUpd(k_calledBy, [&] { return V::rec().p(k_user, user_).p(k_move, picked_); }); }
  if (called_.oget(k_naturePower).b()) {
    const V aim_ = Battle_aimFor(self, {user_, called_, a_.get(k_target)});
    Battle_msg(self, {js::cat({user_.get(k_name), " used ", (z_ ? picked_.get(k_name) : called_.get(k_name)), "!"})});
    if (((aim_.b() && !aim_.eq(user_)) && Battle_abilityImmune(self, {aim_, called_, called_.get(k_type), user_}).b())) {
      self.put(k_usingMove, V::null());
      return V();
    }
    Battle_msg(self, {js::cat({called_.get(k_name), " turned into ", move_.get(k_name), "!"})});
  }
  Battle_msg(self, {js::cat({user_.get(k_name), " used ", move_.get(k_name), "!"})});
  if (bonus_) { Battle_zBonus(self, {user_, picked_}); }
  self.put(k_usingMove, V::null());
  if (drewIn_.b()) { Battle_msg(self, {js::cat({drewIn_.get(k_name), " drew in the attack!"})}); }
  if ((self.get(k_activeCombo).oget(k_user).eq(user_) && move_.get(k_combo).b())) { Battle_msg(self, {move_.get(k_combo).get(k_comboMessage)}); }
  self.put(k_chanceBoost, V(1.0));
  if ((move_.get(k_powerChance).b() && f_chance({self.get(k_rng), V((move_.get(k_powerChance).get(k_chance).n() / 100.0))}).b())) {
    self.put(k_chanceBoost, move_.get(k_powerChance).get(k_multiplier));
    Battle_msg(self, {move_.get(k_powerChance).get(k_message).replaceAll(s_name, user_.get(k_name))});
  }
  const V wb_ = Battle_get_rawWeatherDef(self).oget(k_blocksMoveTypes);
  if (((wb_.b() && !move_.get(k_category).is(s_status)) && wb_.get(k_types).includes(type_))) {
    Battle_fail(self, {wb_.get(k_message)});
    return V();
  }
  if ((move_.get(k_chainsWithAllies).b() && self.get(k_turnQueue).b())) {
    const V pulled_ = self.get(k_turnQueue).slice(self.get(k_turnPos).add(V(1.0)).n()).filter([&](const V& e_, const V&) -> bool { return ((((e_.get(k_c).get(k_side).eq(user_.get(k_side)) && !e_.get(k_c).eq(user_)) && !e_.get(k_c).get(k_fainted).b()) && e_.get(k_a).get(k_kind).is(s_move)) && Battle_moveFor(self, {e_.get(k_c), e_.get(k_a)}).get(k_id).eq(move_.get(k_id))); });
    for (js::Iter it15(pulled_); it15.next();) { const V e_ = it15.value();
      Battle_actNext(self, {e_});
      self.get(k_chained).add1(e_.get(k_c));
    }
  }
  for (js::Iter it16(user_.get(k_volatiles)); it16.next();) { const V v_ = it16.at(0);
    const V bu_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_blowsUpOnType);
    if (((!bu_.b() || !bu_.get(k_type).eq(type_)) || (move_.get(k_usesUpType).b() && !user_.get(k_types).includes(type_)))) { continue; }
    Battle_fail(self, {bu_.get(k_message).nn(s_name_exploded).replaceAll(s_name, user_.get(k_name))});
    if (!user_.get(k_hooks).get(k_magicGuard).b()) { Battle_applyDamage(self, {user_, V(js::maxOf({1.0, js::round((user_.get(k_maxHp).n() * bu_.get(k_damagePercent).n()))})), V::rec().p(k_indirect, V(true))}); }
    return V();
  }
  for (js::Iter it17(Battle_fieldParts(self, {})); it17.next();) { const V p_ = it17.value();
    const V fm_ = p_.get(k_mods).get(k_failMoves).nnV([&] { return V::arr({}); }).find([&](const V& f_, const V&) -> bool { return Battle_fieldFilterOk(self, {f_, user_, V(), move_, type_}).b(); });
    if (fm_.b()) {
      Battle_fail(self, {fm_.get(k_message).nn(s_But_it_failed).replaceAll(s_name, user_.get(k_name)).replaceAll(s_field, p_.get(k_field).get(k_name))});
      return V();
    }
  }
  for (js::Iter it18(Battle_fieldParts(self, {})); it18.next();) { const V p_ = it18.value();
    const V om_ = js::opt(p_.get(k_mods).get(k_moveOverrides), [&](const V& o20) { return o20.at(move_.get(k_id)); }).oget(k_message);
    if (om_.b()) { Battle_msg(self, {om_.replaceAll(s_name, user_.get(k_name)).replaceAll(s_field, p_.get(k_field).get(k_name))}); }
  }
  self.put(k_fieldTrigger, V::rec().p(k_user, user_).p(k_move, move_).p(k_type, type_).p(k_transition, transition_));
  if (move_.get(k_userFaints).is(s_always)) { Battle_faintSelf(self, {user_}); }
  if (move_.get(k_fieldStreakPower).b()) {
    const V st_ = self.get(k_moveTurnStreaks).mGet(move_.get(k_id));
    const V n_ = ((!st_.b() || (st_.get(k_turn).n() < (self.get(k_turn).n() - 1.0))) ? V(1.0) : (st_.get(k_turn).eqN((self.get(k_turn).n() - 1.0)) ? V(js::minOf({move_.get(k_fieldStreakPower).get(k_maxMultiplier).n(), st_.get(k_n).add(V(1.0)).n()})) : st_.get(k_n)));
    self.get(k_moveTurnStreaks).mSet(move_.get(k_id), V::rec().p(k_turn, self.get(k_turn)).p(k_n, n_));
  }
  if ((!js::truthy(targets_.len()) && !move_.get(k_category).is(s_status))) {
    Battle_fail(self, {s_But_there_was_no_target});
    return V();
  }
  if ((!js::truthy(targets_.len()) && Battle_aimed(self, {move_}).b())) {
    Battle_fail(self, {});
    return V();
  }
  const V why_ = Battle_wontWork(self, {user_, move_, type_, targets_});
  if (why_.b()) {
    Battle_fail(self, {why_});
    return V();
  }
  Battle_proteanShift(self, {user_, move_, type_});
  if (((move_.get(k_flags).includes(s_snatch) && !self.get(k_snatching).b()) && !move_.get(k_isZ).b())) {
    const V thief_ = Battle_allActive(self, {}).find([&](const V& o_, const V&) -> bool { return ((!o_.eq(user_) && !o_.get(k_fainted).b()) && Battle_hasVolatileWith(self, {o_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_snatches).b()); })}).b()); });
    if (thief_.b()) {
      for (js::Iter it21(V::arr().spread(thief_.get(k_volatiles))); it21.next();) { const V v_ = it21.at(0);
        if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_snatches).b()) {
          thief_.get(k_volatiles).del(v_);
          thief_.get(k_volatileSource).del(v_);
        }
      }
      Battle_msg(self, {js::cat({thief_.get(k_name), " snatched ", user_.get(k_name), "'s move!"})});
      self.put(k_fieldTrigger, V::null());
      self.put(k_snatching, V(true));
      self.put(k_externalMove, V::rec().p(k_user, thief_).p(k_move, GameData_getMove(self.get(k_data), {move_.get(k_id)})));
      { const auto end22 = js::finally([&] {
          self.put(k_snatching, V(false));
          self.put(k_externalMove, V::null());
        });
        Battle_useMove(self, {thief_, V::rec().p(k_kind, s_move).p(k_slot, V(self.get(k_sides).at(thief_.get(k_side)).get(k_active).indexOf(thief_))).p(k_moveIndex, V(-1.0))});
      }
      self.put(k_failSaid, V(true));
      return V();
    }
  }
  if (move_.get(k_category).is(s_status)) {
    Battle_applyStatusMove(self, {user_, move_, targets_, type_});
    return V();
  }
  if (move_.get(k_delayed).b()) {
    const V t_ = targets_.at(0.0); const double slot2_ = self.get(k_sides).at(t_.get(k_side)).get(k_active).indexOf(t_);
    if (self.get(k_futureAttacks).some([&](const V& f_, const V&) -> bool { return ((!f_.get(k_auto).b() && f_.get(k_side).eq(t_.get(k_side))) && f_.get(k_slot).eqN(slot2_)); })) {
      Battle_fail(self, {});
      return V();
    }
    self.get(k_futureAttacks).push({V::rec().p(k_side, t_.get(k_side)).p(k_slot, V(slot2_)).p(k_user, user_).p(k_moveId, move_.get(k_id)).p(k_type, type_).p(k_turns, move_.get(k_delayed).get(k_turns))});
    Battle_msg(self, {move_.get(k_delayed).get(k_message).replaceAll(s_name, user_.get(k_name))});
    return V();
  }
  if (move_.get(k_fixedDamage).oget(k_kind).is(s_levelRandom)) { self.put(k_levelRoll, f_randInt({self.get(k_rng), move_.get(k_fixedDamage).get(k_min).nn(V(50.0)), move_.get(k_fixedDamage).get(k_max).nn(V(150.0))})); }
  if (move_.get(k_randomPower).oget(k_length).b()) {
    double r_ = std::floor(js::NN{self.get(k_rng).get(k_next)({}).n(), move_.get(k_randomPower).reduce([&](const V& n_, const V& o_, const V&) -> V { return n_.add(o_.get(k_weight)); }, V(0.0)).n()}.mul());
    for (js::Iter it23(move_.get(k_randomPower)); it23.next();) { const V o_ = it23.value();
      if ((r_ < o_.get(k_weight).n())) {
        self.put(k_rolledPower, o_);
        break;
      }
      r_ = r_ - o_.get(k_weight).n();
    }
    if (self.get(k_rolledPower).oget(k_message).b()) { Battle_msg(self, {self.get(k_rolledPower).get(k_message)}); }
  }
  Battle_rollFieldPower(self, {user_, move_, type_});
  for (js::Iter it24(V::arr().spread(user_.get(k_volatiles))); it24.next();) { const V v_ = it24.at(0);
    const V def_ = self.get(k_data).get(k_volatiles).mGet(v_); const V pb_ = def_.oget(k_powerBoost);
    if (((!pb_.b() || (pb_.get(k_types).b() && !pb_.get(k_types).includes(type_))) || ((def_.oget(k_ofAbility).b() && !user_.get(k_hooks).get(k_onTryHit).b()) && !user_.get(k_hooks).get(k_onSwitchIn).b()))) { continue; }
    self.nnUpd(k_volatileBoosts, [&] { return V::rec().p(k_user, user_).p(k_moveId, move_.get(k_id)).p(k_power, V::arr({})).p(k_stat, V::arr({})); }).at(pb_.get(k_as).nn(s_power)).push({pb_.get(k_multiplier)});
  }
  const bool spread_ = ((targets_.len() > 1.0) && !move_.get(k_splitsHits).b());
  if (spread_) { Battle_queueStageEvent(self, {s_spread}); }
  self.put(k_protectStopped, V(false));
  self.put(k_rolledSubType, V::null());
  for (js::Iter it25(Battle_fieldParts(self, {})); it25.next();) { const V p_ = it25.value();
    for (js::Iter it26(p_.get(k_mods).get(k_subTypes).nnV([&] { return V::arr({}); })); it26.next();) { const V st_ = it26.value();
      if (((st_.get(k_type).is(s_random) && st_.get(k_randomFrom).oget(k_length).b()) && Battle_fieldFilterOk(self, {st_, user_, V(), move_, type_}).b())) { self.put(k_rolledSubType, st_.get(k_randomFrom).at(f_randInt({self.get(k_rng), V(0.0), V((st_.get(k_randomFrom).len() - 1.0))}))); }
    }
  }
  const V u_ = Battle_moveUse(self, {user_, move_, type_, V::rec().p(k_powerMult, powerMult_).p(k_ignoreTypeChart, ignoreTypeChart_).p(k_spread, V(spread_)).p(k_whileAsleep, whileAsleep_)});
  Battle_strike(self, {u_, targets_});
  if (!u_.get(k_paid).b()) { Battle_payHp(self, {user_, move_}); }
  const V splash_ = user_.get(k_hooks).get(k_onModifyDamage).oget(k_doublesSplash);
  if (((splash_.b() && Battle_get_multi(self).b()) && (move_.get(k_target).is(s_normal) || move_.get(k_target).is(s_any)))) {
    const V partner_ = Battle_ownSide(self, {targets_.at(0.0)}).get(k_active).find([&](const V& x_, const V&) -> bool { return (((x_.b() && !x_.eq(targets_.at(0.0))) && !x_.get(k_fainted).b()) && !x_.eq(user_)); });
    if (partner_.b()) {
      Battle_msg(self, {js::cat({"The blast splashed onto ", partner_.get(k_name), "!"})});
      Battle_strike(self, {u_, V::arr({partner_}), splash_.get(k_powerMultiplier), V(true)});
    }
  }
  self.put(k_moveLanded, u_.get(k_landed));
  if (u_.get(k_landed).b()) { self.get(k_fieldTrigger).put(k_used, V(true)); }
  if (move_.get(k_consecutivePower).b()) { user_.put(k_moveStreak, (u_.get(k_landed).b() ? V::rec().p(k_id, move_.get(k_id)).p(k_n, streakBefore_.add(V(1.0))).p(k_turn, self.get(k_turn)) : V::null())); }
  if ((move_.get(k_stockpilePower).b() && (u_.get(k_landed).b() || !self.get(k_extraMove).b()))) { Battle_releaseStockpile(self, {user_}); }
  if (((move_.get(k_flingsItem).b() || move_.get(k_naturalGift).b()) && user_.get(k_item).b())) {
    user_.put(k_lastConsumed, user_.get(k_item));
    user_.put(k_itemUsedTurn, Battle_thisTurn(self, {}));
    user_.put(k_item, V::null());
  }
  if (u_.get(k_landed).b()) { Battle_afterLanding(self, {u_}); } else if ((((move_.get(k_crashOnMiss).b() && !user_.get(k_fainted).b()) && !js::optB(move_.get(k_crashExemptAbilities), [&](const V& o27) { return o27.includes(user_.get(k_ability)); })) && !(move_.get(k_crashSparedByProtect).b() && self.get(k_protectStopped).b()))) {
    const V before_ = user_.get(k_hp);
    Battle_msg(self, {(move_.get(k_crashMessage).b() ? move_.get(k_crashMessage).replaceAll(s_name, user_.get(k_name)) : js::cat({user_.get(k_name), " kept going and crashed!"}))});
    Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor(((user_.get(k_maxHp).n() * move_.get(k_crashOnMiss).n()) * js::nnN(js::opt(move_.get(k_crashMultiplierFor), [&](const V& o28) { return o28.at(user_.get(k_ability)); }), 1.0)))})), V::rec().p(k_indirect, V(true))});
    Battle_exitIfHurt(self, {user_, before_});
  }
  Battle_countLockedMove(self, {user_, move_, a_, V(continuing_), u_.get(k_landed), u_.get(k_turns)});
  if (ext_.b()) { user_.put(k_locked, lockBefore_); } return V();
}

V Battle_betterCategory(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& t_ = a[2];
  if (((!move_.get(k_categoryByBetterStat).b() || !t_.b()) || move_.get(k_category).is(s_status))) { return move_; }
  const double base_ = (std::floor((((2.0 * user_.get(k_ref).get(k_level).n()) / 5.0) + 2.0)) * move_.get(k_power).n());
  const double phys_ = std::floor((std::floor(js::NN{(base_ * Battle_stagedStat(self, {user_, s_atk}).n()), Battle_weighedStat(self, {t_, s_def}).n()}.div()) / 50.0));
  const double spec_ = std::floor((std::floor(js::NN{(base_ * Battle_stagedStat(self, {user_, s_spa}).n()), Battle_weighedStat(self, {t_, s_spd}).n()}.div()) / 50.0));
  if (((phys_ < spec_) || ((phys_ == spec_) && !f_randInt({self.get(k_rng), V(0.0), V(1.0)}).eqN(0.0)))) { return V::rec().spread(move_).p(k_category, s_special); }
  return V::rec().spread(move_).p(k_category, s_physical).p(k_flags, (move_.get(k_categoryByBetterStat).is(s_noContact) ? move_.get(k_flags) : V::arr().spread(move_.get(k_flags)).a(s_contact))); return V();
}

V Battle_moveUse(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2]; const V more_ = a[3].isUndef() ? V::rec() : a[3];
  return V::rec().p(k_user, user_).p(k_move, move_).p(k_type, type_).p(k_powerMult, V(1.0)).p(k_ignoreTypeChart, V(false)).p(k_spread, V(false)).p(k_whileAsleep, V(false)).p(k_dealt, V(0.0)).p(k_subDealt, V(0.0)).p(k_landed, V(false)).p(k_ko, V(false)).p(k_fieldSaid, V(false)).p(k_paid, V(false)).p(k_once, V::set()).p(k_struck, V::arr({})).spread(more_); return V();
}

V Battle_wontWork(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& type_ = a[2]; const V& targets_ = a[3];
  const V no_ = s_But_it_failed;
  if ((move_.get(k_firstTurnOnly).b() && (user_.get(k_moveActions).n() > 1.0))) { return no_; }
  if (js::optB(move_.get(k_failsIfUserHas), [&](const V& o1) { return o1.some([&](const V& v_, const V&) -> bool { return user_.get(k_volatiles).has(v_); }); })) { return no_; }
  if ((move_.get(k_fixedDamage).oget(k_kind).is(s_counter) && !Battle_counterRecord(self, {user_, move_}).b())) { return no_; }
  const V others_ = user_.get(k_ref).get(k_moves).filter([&](const V& x_, const V&) -> bool { return !x_.get(k_id).eq(move_.get(k_id)); });
  if ((move_.get(k_needsOtherMovesUsed).b() && (!js::truthy(others_.len()) || others_.some([&](const V& x_, const V&) -> bool { return !user_.get(k_movesUsed).has(x_.get(k_id)); })))) { return no_; }
  if (((((move_.get(k_needsBerryEaten).b() && !user_.get(k_ateBerry).b()) && !js::optB(user_.get(k_hooks).get(k_usableWithoutBerry), [&](const V& o2) { return o2.includes(move_.get(k_id)); })) || (move_.get(k_needsStockpile).b() && !user_.get(k_stockpile).b())) || (move_.get(k_needsBerry).b() && !(user_.get(k_item).b() && Battle_fieldHeld(self, {user_.get(k_item)}).oget(k_berry).b())))) { return no_; }
  if ((move_.get(k_usesUpType).b() && !user_.get(k_types).includes(type_))) { return no_; }
  if ((move_.get(k_needsTargetItem).b() && !targets_.at(0.0).oget(k_item).b())) { return no_; }
  if (((!move_.get(k_healsAllies).isUndef() && targets_.at(0.0).oget(k_side).eq(user_.get(k_side))) && (!move_.get(k_healsAllies).b() || Battle_healBlocked(self, {user_}).b()))) { return no_; }
  if ((move_.get(k_asleepOnly).b() && !Battle_asleep(self, {user_}).b())) { return no_; }
  if (((move_.get(k_needsTerrain).b() && !self.get(k_terrain).b()) && !self.get(k_overlay).b())) { return no_; }
  if ((move_.get(k_usableBy).b() && !BattleCreature_isOf(user_, {move_.get(k_usableBy)}).b())) { return no_; }
  if (((move_.get(k_needsDoubles).b() && (Battle_ownSide(self, {user_}).get(k_active).len() < 2.0)) && move_.get(k_target).is(s_self))) { return no_; }
  if ((move_.get(k_needsBench).b() && !js::truthy(Battle_benchOf(self, {user_}).len()))) { return no_; }
  if (((move_.get(k_flingsItem).b() && !(Battle_usableItem(self, {user_}).oget(k_fling).b() && Battle_itemRemovable(self, {user_}).b())) || (move_.get(k_naturalGift).b() && !Battle_usableItem(self, {user_}).oget(k_naturalGift).b()))) { return no_; }
  if ((!move_.get(k_needsHpOver).isUndef() && (user_.get(k_hp).n() <= (user_.get(k_maxHp).n() * move_.get(k_needsHpOver).n())))) { return no_; }
  for (js::Iter it3(move_.get(k_onHitEffects).nnV([&] { return V::arr({}); })); it3.next();) { const V e_ = it3.value();
    if ((e_.get(k_type).is(s_rest) && (((user_.get(k_hp).n() >= user_.get(k_maxHp).n()) || (Battle_asleep(self, {user_}).b() && !e_.get(k_whileAsleep).b())) || js::optB(user_.get(k_hooks).get(k_statusImmunities), [&](const V& o4) { return o4.includes(s_slp); })))) { return no_; }
    if ((e_.get(k_type).is(s_stockpile) && (user_.get(k_stockpile).n() >= e_.get(k_max).n()))) { return js::cat({user_.get(k_name), " can't stockpile any more!"}); }
    if (e_.get(k_type).is(s_setSideCondition)) {
      const V d_ = self.get(k_data).get(k_sideConditions).mGet(e_.get(k_condition));
      if ((d_.get(k_guards).b() && !Battle_willAct(self, {}).b())) { return no_; }
      if ((((d_.get(k_requiresWeather).b() && !e_.get(k_anyWeather).b()) && !d_.get(k_requiresWeather).includes(Battle_get_activeWeather(self).oget(k_id).nn(s_))) && !Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return js::optB(p_.get(k_mods).get(k_waivesWeatherFor), [&](const V& o5) { return o5.includes(e_.get(k_condition)); }); }))) { return no_; }
    }
    if ((e_.get(k_type).is(s_volatile_2) && move_.get(k_target).is(s_self))) {
      const V d_ = self.get(k_data).get(k_volatiles).mGet(e_.get(k_volatile));
      if ((d_.oget(k_airborne).b() && Battle_forcedGrounded(self, {user_}).b())) { return no_; }
      if ((user_.get(k_repeatGuard).eq(e_.get(k_volatile)) && !Battle_fieldParts(self, {}).some([&](const V& p_, const V&) -> bool { return p_.get(k_mods).get(k_allowsRepeats).b(); }))) { return no_; }
      if ((Battle_isGuard(self, {e_.get(k_volatile)}).b() && (!Battle_willAct(self, {}).b() || !Battle_guardHolds(self, {user_}).b()))) { return no_; }
    }
  }
  if ((move_.get(k_needsTargetPriority).b() || move_.get(k_needsTargetAttacking).b())) {
    const V t_ = targets_.at(0.0); const V ta_ = (t_.b() ? self.get(k_chosen).mGet(t_) : V());
    if (((!t_.b() || t_.get(k_movedThisTurn).b()) || !ta_.oget(k_kind).is(s_move))) { return no_; }
    const V tm_ = Battle_chosenMove(self, {t_, ta_});
    if ((move_.get(k_needsTargetAttacking).b() && t_.get(k_volatiles).has(s_recharge))) { return no_; }
    if ((Battle_passive(self, {tm_}).b() || (move_.get(k_needsTargetPriority).b() && (tm_.get(k_priority).add(Battle_priorityBonus(self, {t_, tm_})).n() <= 0.0)))) { return no_; }
  }
  return V::null(); return V();
}

V Battle_spendBoosts(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& used_ = a[1];
  for (js::Iter it1(V::arr().spread(user_.get(k_volatiles))); it1.next();) { const V v_ = it1.at(0);
    const V pb_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_powerBoost);
    if (((!pb_.oget(k_consumedOnUse).b() || (pb_.get(k_types).b() && !pb_.get(k_types).includes(used_.get(k_type)))) || (pb_.get(k_attacksOnly).b() && used_.get(k_move).get(k_category).is(s_status)))) { continue; }
    if (js::optB(used_.get(k_move).get(k_onHitEffects), [&](const V& o2) { return o2.some([&](const V& e_, const V&) -> bool { return (e_.get(k_type).is(s_volatile_2) && e_.get(k_volatile).eq(v_)); }); })) { continue; }
    user_.get(k_volatiles).del(v_);
    user_.get(k_volatileSource).del(v_);
  } return V();
}

V Battle_passive(const V& self, const Args& a) {
  const V& move_ = a[0];
  return V((move_.get(k_category).is(s_status) && !move_.get(k_callsMove).oget(k_from).is(s_targetChosen))); return V();
}

V Battle_protectedFrom(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  if ((target_.eq(user_) || move_.get(k_breaksProtect).b())) { return V(false); }
  const bool z_ = (!!move_.get(k_isZ).b() && !move_.get(k_category).is(s_status)); const V touch_ = (move_.get(k_flags).includes(s_contact) ? user_.get(k_hooks).get(k_contactIgnoresProtect) : V());
  const V share_ = (z_ ? V(0.25) : move_.get(k_slipsProtect).nnV([&] { return ((touch_.isNum() && move_.get(k_flags).includes(s_protect)) ? touch_ : V(0.0)); }));
  bool slips_ = false;
  const bool open_ = (!share_.b() && (!move_.get(k_flags).includes(s_protect) || !!touch_.b()));
  for (js::Iter it1(self.get(k_sides).at(target_.get(k_side)).get(k_conditions)); it1.next();) { const V id_ = it1.at(0);
    const V g_ = self.get(k_data).get(k_sideConditions).mGet(id_).oget(k_guards);
    if (!g_.b()) { continue; }
    if ((g_.get(k_status).b() ? move_.get(k_category).is(s_status) : (!open_ && (((g_.get(k_priority).b() && (Battle_priorityOf(self, {user_, move_}).n() > 0.0)) || (g_.get(k_spread).b() && (move_.get(k_target).is(s_allAdjacentFoes) || move_.get(k_target).is(s_allAdjacent)))) || (g_.get(k_damaging).b() && !move_.get(k_category).is(s_status)))))) {
      if (share_.b()) {
        slips_ = true;
        continue;
      }
      Battle_msg(self, {js::cat({self.get(k_data).get(k_sideConditions).mGet(id_).get(k_name), " protected ", target_.get(k_name), "!"})});
      return V(true);
    }
  }
  if (open_) { return V(false); }
  for (js::Iter it2(target_.get(k_volatiles)); it2.next();) { const V v_ = it2.at(0);
    const V p_ = self.get(k_data).get(k_volatiles).mGet(v_).oget(k_protect);
    if ((!p_.b() || (p_.get(k_damagingOnly).b() && move_.get(k_category).is(s_status)))) { continue; }
    if (share_.b()) {
      slips_ = true;
      self.put(k_pierced, V::rec().p(k_power, V(1.0)).p(k_damage, share_).p(k_guard, (z_ ? v_ : V::null())));
      continue;
    }
    self.put(k_protectStopped, V(true));
    if ((move_.get(k_piercesProtect).b() && !move_.get(k_category).is(s_status))) {
      self.put(k_protectStopped, V(false));
      Battle_msg(self, {js::cat({target_.get(k_name), " couldn't fully protect itself and got hurt!"})});
      self.put(k_pierced, V::rec().p(k_power, move_.get(k_piercesProtect)).p(k_damage, V(1.0)).p(k_guard, V::null()));
      return V(false);
    }
    Battle_msg(self, {js::cat({target_.get(k_name), " protected itself!"})});
    Battle_guardAnswers(self, {user_, target_, move_, v_});
    return V(true);
  }
  if (slips_) {
    self.nnUpd(k_pierced, [&] { return V::rec().p(k_power, V(1.0)).p(k_damage, share_).p(k_guard, V::null()); });
    Battle_msg(self, {js::cat({((z_ || move_.get(k_slipsProtect).b()) ? s_ : js::cat({"[", Battle_abilityName(self, {user_}), "] "})), target_.get(k_name), " couldn't fully protect itself and got hurt!"})});
  }
  return V(false); return V();
}

V Battle_guardAnswers(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& guard_ = a[3];
  const V k_ = self.get(k_data).get(k_volatiles).mGet(guard_).oget(k_protect).oget(k_contact);
  if (((!k_.b() || !Battle_makesContact(self, {user_, move_}).b()) || user_.get(k_fainted).b())) { return V(); }
  if (k_.get(k_damagePercent).b()) { Battle_applyDamage(self, {user_, V(js::maxOf({1.0, std::floor((user_.get(k_maxHp).n() * k_.get(k_damagePercent).n()))})), V::rec().p(k_indirect, V(true))}); }
  if ((((k_.get(k_status).b() && !user_.get(k_fainted).b()) && !user_.get(k_status).b()) && !Battle_statusImmune(self, {user_, k_.get(k_status), target_}).b())) { Battle_inflictStatus(self, {user_, k_.get(k_status), target_}); }
  if ((k_.get(k_stats).b() && !user_.get(k_fainted).b())) { Battle_boost(self, {user_, k_.get(k_stats), target_}); } return V();
}

V Battle_subBlocks(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  return V((((!target_.eq(user_) && (target_.get(k_substituteHp).n() > 0.0)) && !move_.get(k_flags).includes(s_bypasssub)) && !user_.get(k_hooks).get(k_infiltrator).b())); return V();
}

V Battle_hitSubstitute(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& damage_ = a[1];
  const double dealt_ = js::minOf({target_.get(k_substituteHp).n(), js::maxOf({0.0, std::floor(damage_.n())})});
  target_.upd(k_substituteHp, [&](const V& old1) { return V(old1.n() - dealt_); });
  Battle_msg(self, {js::cat({"The substitute took damage for ", target_.get(k_name), "!"})});
  if ((target_.get(k_substituteHp).n() <= 0.0)) {
    for (js::Iter it2(V::arr().spread(target_.get(k_volatiles))); it2.next();) { const V v_ = it2.at(0);
      if (self.get(k_data).get(k_volatiles).mGet(v_).oget(k_substitute).b()) {
        target_.get(k_volatiles).del(v_);
        target_.get(k_volatileSource).del(v_);
      }
    }
    target_.put(k_substituteHp, V(0.0));
    Battle_msg(self, {js::cat({target_.get(k_name), "'s substitute faded!"})});
  }
  return V(dealt_); return V();
}

V Battle_abilityImmune(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& move_ = a[1]; const V& moveType_ = a[2]; const V& user_ = a[3];
  const V im_ = Battle_defHooks(self, {user_, target_}).get(k_onImmunity);
  if (!im_.b()) { return V(false); }
  const V blocked_ = (im_.get(k_flags).nnV([&] { return V::arr({}); }).some([&](const V& f_, const V&) -> bool { return move_.get(k_flags).includes(f_); }) ? V(true) : Battle_typeImmune(self, {im_, target_, move_, moveType_})).orV([&] { return V((((!!im_.get(k_statusMoves).b() && move_.get(k_category).is(s_status)) && !!user_.b()) && !user_.eq(target_))); }).orV([&] { return V((((!!im_.get(k_onlySuperEffective).b() && !move_.get(k_category).is(s_status)) && !moveType_.is(s__3)) && (Battle_effectiveness(self, {moveType_, target_, user_, move_}).n() <= 1.0))); }).orV([&] { return V(((((!!im_.get(k_allyMoves).b() && !move_.get(k_category).is(s_status)) && !!user_.b()) && !user_.eq(target_)) && user_.get(k_side).eq(target_.get(k_side)))); });
  if (!blocked_.b()) { return V(false); }
  Battle_fail(self, {js::cat({"[", self.get(k_data).get(k_abilities).mGet(target_.get(k_ability)).oget(k_name), "] It doesn't affect ", target_.get(k_name), "..."})});
  if (im_.get(k_stats).b()) { Battle_boost(self, {target_, im_.get(k_stats)}); }
  return V(true); return V();
}

V Battle_wouldAffect(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& moveType_ = a[3];
  if (js::optB(target_.get(k_boss).oget(k_immunities).oget(k_moves), [&](const V& o1) { return o1.includes(move_.get(k_id)); })) { return V(false); }
  const V im_ = Battle_defHooks(self, {user_, target_}).get(k_onImmunity);
  if ((im_.b() && (im_.get(k_flags).nnV([&] { return V::arr({}); }).some([&](const V& f_, const V&) -> bool { return move_.get(k_flags).includes(f_); }) || Battle_typeImmune(self, {im_, target_, move_, moveType_}).b()))) { return V(false); }
  if (((im_.oget(k_statusMoves).b() && move_.get(k_category).is(s_status)) && !user_.eq(target_))) { return V(false); }
  if ((((im_.oget(k_onlySuperEffective).b() && !move_.get(k_category).is(s_status)) && !moveType_.is(s__3)) && (Battle_effectiveness(self, {moveType_, target_, user_, move_}).n() <= 1.0))) { return V(false); }
  if ((((im_.oget(k_allyMoves).b() && !move_.get(k_category).is(s_status)) && !user_.eq(target_)) && user_.get(k_side).eq(target_.get(k_side)))) { return V(false); }
  const V fi_ = self.get(k_data).get(k_typechart).get(k_flagImmunities);
  if ((fi_.b() && move_.get(k_flags).some([&](const V& f_, const V&) -> bool { return js::optB(fi_.at(f_), [&](const V& o2) { return o2.some([&](const V& t_, const V&) -> bool { return target_.get(k_types).includes(t_); }); }); }))) { return V(false); }
  if (((move_.get(k_category).is(s_status) && move_.get(k_flags).includes(s_checkImmunity)) && Battle_effectiveness(self, {moveType_, target_, user_}).eqN(0.0))) { return V(false); }
  return V(true); return V();
}

V Battle_typeImmune(const V& self, const Args& a) {
  const V& im_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& moveType_ = a[3];
  return V((im_.get(k_types).nnV([&] { return V::arr({}); }).includes(moveType_) && !(im_.get(k_airborne).b() && ((move_.get(k_category).is(s_status) || move_.get(k_hitsAirborne).b()) || Battle_forcedGrounded(self, {target_}).b())))); return V();
}

V Battle_asleep(const V& self, const Args& a) {
  const V& c_ = a[0];
  return V((c_.get(k_status).is(s_slp) || !!c_.get(k_hooks).get(k_countsAsleep).b())); return V();
}

V Battle_hasStatus(const V& self, const Args& a) {
  const V& c_ = a[0]; const V& s_ = a[1];
  return (c_.get(k_status).eq(s_) ? V(true) : (s_.is(s_slp) ? Battle_asleep(self, {c_}) : V(false))); return V();
}

V Battle_needsUnmet(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2];
  const V ok_ = (!move_.get(k_needsTargetAsleep).b() ? V(true) : Battle_asleep(self, {target_})).andV([&] { return (!move_.get(k_needsOppositeGender).b() ? V(true) : Battle_effectConditionMet(self, {s_oppositeGender, user_, target_})); });
  if (!ok_.b()) { Battle_fail(self, {js::cat({"It doesn't affect ", target_.get(k_name), "..."})}); }
  return V(!ok_.b()); return V();
}

V Battle_aimedBy(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1];
  for (js::Iter it1(target_.get(k_volatileSource)); it1.next();) { const V v_ = it1.at(0); const V src_ = it1.at(1);
    if (((src_.get(k_c).eq(user_) && self.get(k_data).get(k_volatiles).mGet(v_).oget(k_sureHitAgainst).is(s_source)) && target_.get(k_volatiles).has(v_))) { return V(true); }
  }
  return V(false); return V();
}

V Battle_flagImmune(const V& self, const Args& a) {
  const V& target_ = a[0]; const V& move_ = a[1]; const V& user_ = a[2];
  const V fi_ = self.get(k_data).get(k_typechart).get(k_flagImmunities); const V hi_ = Battle_heldOf(self, {target_}).oget(k_flagImmunities);
  const V cfi_ = (user_.oget(k_hooks).oget(k_pastFieldShelter).b() ? V::arr({}) : Battle_fieldParts(self, {})).flatMap([&](const V& p_, const V&) -> V { return p_.get(k_mods).get(k_conditionalFlagImmunities).nnV([&] { return V::arr({}); }); }).filter([&](const V& r_, const V&) -> bool { return ((r_.get(k_ifRaised).b() && (target_.get(k_boosts).at(r_.get(k_ifRaised)).n() > 0.0)) || (r_.get(k_ifSubstitute).b() && (target_.get(k_substituteHp).n() > 0.0))); });
  if (!move_.get(k_flags).some([&](const V& f_, const V&) -> bool { return ((js::optB(fi_.oat(f_), [&](const V& o1) { return o1.some([&](const V& t_, const V&) -> bool { return target_.get(k_types).includes(t_); }); }) || js::optB(hi_, [&](const V& o2) { return o2.includes(f_); })) || cfi_.some([&](const V& r_, const V&) -> bool { return r_.get(k_flags).includes(f_); })); })) { return V(false); }
  Battle_fail(self, {js::cat({"It doesn't affect ", target_.get(k_name), "..."})});
  return V(true); return V();
}

V Battle_statusMoveTypeImmune(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& target_ = a[1]; const V& move_ = a[2]; const V& moveType_ = a[3];
  if ((!move_.get(k_flags).includes(s_checkImmunity) || !Battle_effectiveness(self, {moveType_, target_, user_}).eqN(0.0))) { return V(false); }
  Battle_fail(self, {js::cat({"It doesn't affect ", target_.get(k_name), "..."})});
  return V(true); return V();
}

V Battle_countUse(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; const V& charged_ = a[2];
  const bool again_ = user_.get(k_lastUsedId).eq(move_.get(k_id));
  const bool newItem_ = (!!Battle_heldOf(self, {user_}).oget(k_consecutiveBoost).b() && !user_.get(k_item).eq(user_.get(k_usedWith)));
  user_.put(k_usedWith, user_.get(k_item));
  if (charged_.b()) { user_.put(k_consecutiveUses, ((again_ && !newItem_) ? user_.get(k_consecutiveUses).add(V(1.0)) : V(1.0))); } else if ((((again_ && !newItem_) && (user_.get(k_workedTurn).n() >= 0.0)) && (user_.get(k_workedTurn).n() >= (self.get(k_turn).n() - 1.0)))) { user_.inc(k_consecutiveUses, 1.0); } else { user_.put(k_consecutiveUses, V(0.0)); }
  user_.put(k_lastUsedId, move_.get(k_id)); return V();
}

V Battle_aimed(const V& self, const Args& a) {
  const V& move_ = a[0];
  return V(!l_self_allySide_foeSide_field_all().includes(move_.get(k_target))); return V();
}

V Battle_applyStatusMove(const V& self, const Args& a) {
  const V& user_ = a[0]; const V& move_ = a[1]; V targets_ = a[2]; const V moveType_ = a[3].isUndef() ? move_.get(k_type) : a[3]; const V bounced_ = a[4].isUndef() ? V(false) : a[4];
  const V aimed_ = Battle_aimed(self, {move_});
  const auto keep_ = [&](const Args& a) -> V { const V& ok_ = a[0]; targets_ = targets_.filter([&](const V& x1, const V& i2) -> bool { return ok_({x1, i2}).b(); }); return V(); };
  if ((aimed_.b() && !js::truthy(targets_.len()))) {
    Battle_fail(self, {});
    return V();
  }
  const auto reflects_ = [&](const Args& a) -> V { const V& t_ = a[0]; return ((((!bounced_.b() && !t_.eq(user_)) && !t_.get(k_fainted).b()) && move_.get(k_flags).includes(s_reflectable)) ? (!!Battle_defHooks(self, {user_, t_}).get(k_reflectsStatusMoves).b() ? V(true) : Battle_hasVolatileWith(self, {t_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_reflectsStatusMoves).b()); })})) : V(false)); };
  const auto bounce_ = [&](const Args& a) -> V { const V& t_ = a[0]; Battle_msg(self, {js::cat({(Battle_hasVolatileWith(self, {t_, V::fn([=](const Args& a) -> V { const V& d_ = a[0]; return V(!!d_.get(k_reflectsStatusMoves).b()); })}).b() ? s_ : js::cat({"[", Battle_abilityName(self, {t_}), "] "})), t_.get(k_name), " bounced the ", move_.get(k_name), " back!"})});
    Battle_bounceBoost(self, {t_});
    Battle_countUse(self, {t_, move_, V(false)});
    const V mover_ = self.get(k_currentMoveUser);
    self.put(k_currentMoveUser, t_);
    Battle_applyStatusMove(self, {t_, move_, Battle_resolveTargets(self, {t_, move_, V::rec().p(k_side, user_.get(k_side)).p(k_slot, V(self.get(k_sides).at(user_.get(k_side)).get(k_active).indexOf(user_))), moveType_}), moveType_, V(true)});
    self.put(k_currentMoveUser, mover_);
    self.put(k_failSaid, V(true)); return V(); };
  if (move_.get(k_target).is(s_foeSide)) {
    const V mirror_ = Battle_foeSide(self, {user_}).get(k_active).find([&](const V& f_, const V&) -> bool { return ((!!f_.b() && !Battle_hiddenIn(self, {f_}).b()) && reflects_({f_}).b()); });
    if (mirror_.b()) {
      bounce_({mirror_});
      return V();
    }
  }
  if (aimed_.b()) {
    const auto miss_ = [&](const Args& a) -> V { const V& t_ = a[0]; Battle_fail(self, {js::cat({user_.get(k_name), "'s move missed ", t_.get(k_name), "!"})});
      return V(false); return V(); };
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; return (!Battle_invulnerableTo(self, {user_, t_, move_}).b() ? V(true) : miss_({t_})); })});
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; return V((t_.eq(user_) || ((!Battle_bossImmune(self, {t_, move_}).b() && !Battle_priorityBlocked(self, {user_, t_, move_}).b()) && !Battle_protectedFrom(self, {user_, t_, move_}).b()))); })});
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if (!reflects_({t_}).b()) { return V(true); }
        bounce_({t_});
        return V(false); return V(); })});
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; return V((t_.eq(user_) || (((((!Battle_abilityImmune(self, {t_, move_, moveType_, user_}).b() && !Battle_absorbs(self, {user_, t_, move_, moveType_}).b()) && !Battle_statusMoveTypeImmune(self, {user_, t_, move_, moveType_}).b()) && !Battle_flagImmune(self, {t_, move_, user_}).b()) && !Battle_needsUnmet(self, {user_, t_, move_}).b()) && !Battle_boostBlocked(self, {user_, t_, move_, moveType_}).b()))); })});
    const double n_ = targets_.len();
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; return (t_.eq(user_) ? V(true) : Battle_accuracyCheck(self, {user_, t_, move_.get(k_accuracy), move_})).orV([&] { return miss_({t_}); }); })});
    if ((targets_.len() < n_)) { Battle_missItem(self, {user_}); }
    if (((move_.get(k_needsDoubles).b() && !Battle_get_multi(self).b()) || ((move_.get(k_needsTargetToMove).b() && targets_.at(0.0).oget(k_activeTurns).b()) && !Battle_willMove(self, {targets_.at(0.0)}).b()))) {
      Battle_fail(self, {});
      return V();
    }
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; if (!Battle_subBlocks(self, {user_, t_, move_}).b()) { return V(true); }
        Battle_msg(self, {s_But_it_failed});
        return V(false); return V(); })});
    if (!js::truthy(targets_.len())) { return V(); }
  } else if (move_.get(k_target).is(s_all)) {
    keep_({V::fn([=](const Args& a) -> V { const V& t_ = a[0]; return V((t_.eq(user_) || !((Battle_invulnerableTo(self, {user_, t_, move_}).b() || Battle_bossImmune(self, {t_, move_}).b()) || Battle_abilityImmune(self, {t_, move_, moveType_, user_}).b()))); })});
  }
  if (!bounced_.b()) { self.put(k_moveReached, V(true)); }
  if (self.get(k_fieldTrigger).b()) { self.get(k_fieldTrigger).put(k_used, V(true)); }
  Battle_applyEffects(self, {user_, move_, targets_, V::set(), V(0.0)});
  if (((move_.get(k_recharge).b() && !self.get(k_failSaid).b()) && !user_.get(k_fainted).b())) { user_.get(k_volatiles).mSet(s_recharge, V(2.0)); }
  if ((move_.get(k_userFaints).is(s_ifHit) && !bounced_.b())) { Battle_faintSelf(self, {user_}); }
  if ((!self.get(k_failSaid).b() && (!aimed_.b() || js::truthy(targets_.len())))) { Battle_afterMoveItem(self, {user_, move_}); } return V();
}
}  // namespace gen
}  // namespace ashveil
