/** Using a move: which can be chosen, whether the user can act, its targets, everything up to the hits, and status moves. Mirrors src/battle/moves.ts. */
#include "battle_internal.h"

namespace ashveil {

// ======================================================================= actions
std::vector<int> Battle::validMoves(const BattleCreature& c) const {
  std::vector<int> out;
  for (size_t i = 0; i < c.ref->moves.size(); ++i) if (canUseMove(c, static_cast<int>(i)).ok) out.push_back(static_cast<int>(i));
  return out;
}

Battle::Usable Battle::canUseMove(const BattleCreature& c, int i) const {
  if (i < 0 || i >= static_cast<int>(c.ref->moves.size())) return {false, "no move"};
  const MoveSlot& slot = c.ref->moves[i];
  if (slot.pp <= 0) return {false, "no PP"};
  const MoveDef& mv = data.getMove(slot.id);
  if (c.volatiles.has("taunt") && mv.category == "status") return {false, "taunted"};
  if (!flagDisabledBy(c, mv).empty()) return {false, "disabled by a condition"};
  if (c.volatiles.has("torment") && c.lastMoveId && *c.lastMoveId == mv.id) return {false, "tormented"};
  if (c.disabledMove && *c.disabledMove == mv.id) return {false, "disabled"};
  if (imprisoned(c, mv.id)) return {false, "imprisoned"};
  if (c.encoreMove && *c.encoreMove != mv.id && std::any_of(c.ref->moves.begin(), c.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *c.encoreMove && m.pp > 0; })) return {false, "encored"};
  if (mv.category == "status" && truthy(get(heldOf(c), "blocksStatusMoves"))) return {false, "its item prevents status moves"};
  if (c.moveLock && *c.moveLock != mv.id && std::any_of(c.ref->moves.begin(), c.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *c.moveLock && m.pp > 0; })) return {false, "locked into its move"};
  if (c.lockedMove && *c.lockedMove != mv.id && truthy(get(heldOf(c), "lockMove"))) {
    bool lockedUsable = std::any_of(c.ref->moves.begin(), c.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *c.lockedMove && m.pp > 0; });
    if (lockedUsable) return {false, "locked in by its item"};
  }
  for (const auto& id : activePseudo()) {
    if (auto df = get(data.pseudo.find(id), "disabledFlags"))
      for (auto& f : *df) if (mv.hasFlag(f.get<std::string>())) return {false, "disabled by field"};
  }
  return {true, ""};
}

const MoveDef& Battle::moveFor(const BattleCreature& c, const Action& a) const {
  if (!canUseMove(c, a.moveIndex).ok && validMoves(c).empty()) return fallbackMove();
  if (a.moveIndex < 0 || a.moveIndex >= static_cast<int>(c.ref->moves.size())) return fallbackMove();
  const MoveDef& m = data.getMove(c.ref->moves[a.moveIndex].id);
  return m.naturePower.empty() ? fieldMove(m) : naturePowerMove(m);
}

Action Battle::lockedAction(int side, const Action& a) {
  if (a.slot < 0 || a.slot >= static_cast<int>(sides[side].active.size())) return a;
  BattleCreature* c = sides[side].active[a.slot];
  if (!c || !c->locked || c->fainted()) return a;
  int idx = -1;
  for (int k = 0; k < static_cast<int>(c->ref->moves.size()); ++k) if (c->ref->moves[k].id == c->locked->moveId) { idx = k; break; }
  if (idx < 0) { c->locked.reset(); return a; }
  return Action::move(a.slot, idx, c->locked->target);
}

void Battle::freeCarried(const BattleCreature& carrier, bool say) {
  for (auto& side : sides) for (auto& c : side.party) if (c->carriedBy == &carrier) {
    c->carriedBy = nullptr;
    const json* ct = data.moves.has(c->carriedMove) ? get(&data.getMove(c->carriedMove).raw, "carriesTarget") : nullptr;
    const std::string fm = get(ct, "freeMessage") ? str(get(ct, "freeMessage")) : std::string("{name} was freed!");
    if (say && !c->fainted()) msg(replaceAll(fm, "{name}", c->name()));
  }
}

bool Battle::invulnerableTo(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  if (target.commanding && &target != &user) return true;
  for (const auto& t : move.sureHitForTypes) if (user.hasType(t)) return false;
  std::string tag;
  if (target.locked && target.locked->kind == "charge") tag = target.locked->invulnerable;
  else if (target.carriedBy && target.carriedBy->locked && target.carriedBy->locked->kind == "charge") tag = target.carriedBy->locked->invulnerable;
  if (tag.empty() || &target == &user) return false;
  if (contains(move.hitsInvulnerable, tag)) return false;
  return !(truthy(get(user.hooks(), "noGuard")) || truthy(get(target.hooks(), "noGuard")));
}

BattleCreature* Battle::redirect(BattleCreature& user, const MoveDef& move, const std::string& moveType, BattleCreature* target) {
  if (format != "doubles" || target->side == user.side || move.hasFlag("snipe") || truthy(get(user.hooks(), "ignoresRedirection"))) return target;
  std::vector<BattleCreature*> foes;
  for (auto* c : foeSide(user).active) if (c && !c->fainted()) foes.push_back(c);
  BattleCreature* to = nullptr;
  for (auto* f : foes) if (f->volatiles.has("redirect")) { to = f; break; }
  if (!to) for (auto* f : foes) {
    const json* r = get(f->hooks(), "onRedirect");
    if (r && (!get(r, "types") || jsonHas(get(r, "types"), moveType))) { to = f; break; }
  }
  if (to && to != target) { msg(to->name() + " drew in the attack!"); return to; }
  return target;
}

std::vector<BattleCreature*> Battle::resolveTargets(BattleCreature& user, const MoveDef& move, std::optional<SlotRef> chosen, const std::string& moveType) {
  auto single = [&](BattleCreature* t) -> std::vector<BattleCreature*> { if (!t) return {}; return {redirect(user, move, moveType, t)}; };
  std::vector<BattleCreature*> foes;
  for (auto* c : foeSide(user).active) if (c && !c->fainted()) foes.push_back(c);
  BattleCreature* ally = allyOf(user);
  const std::string& t = move.target;
  if (t == "self") return {&user};
  if (t == "ally") return ally ? std::vector<BattleCreature*>{ally} : std::vector<BattleCreature*>{};
  if (t == "allAdjacentFoes") return foes;
  if (t == "allAdjacent") { auto v = foes; if (ally) v.push_back(ally); return v; }
  if (t == "all") { std::vector<BattleCreature*> v; for (auto* c : allActive()) if (!c->fainted()) v.push_back(c); return v; }
  if (t == "allySide" || t == "foeSide" || t == "field") return {};
  if (chosen && chosen->side >= 0 && chosen->side < 2) {
    auto& act = sides[chosen->side].active;
    BattleCreature* tc = chosen->slot >= 0 && chosen->slot < static_cast<int>(act.size()) ? act[chosen->slot] : nullptr;
    if (tc && !tc->fainted() && tc != &user) return single(tc);
    if (chosen->side == user.side) return ally ? std::vector<BattleCreature*>{ally} : single(foes.empty() ? nullptr : foes[0]);
  }
  return single(foes.empty() ? nullptr : foes[0]);
}

namespace {
/** Pre-move checks for status conditions and volatiles. Same order as the games. */
bool canAct(Battle& b, BattleCreature& c, const MoveDef& move) {
  if (c.carriedBy || c.commanding) return false;
  if (c.volatiles.has("recharge")) { c.volatiles.erase("recharge"); b.msg(c.name() + " must recharge!"); return false; }
  if (c.hasStatus("slp")) {
    if (c.sleepTurns() > 0) { c.setSleepTurns(c.sleepTurns() - 1); b.msg(c.name() + " is fast asleep."); if (!truthy(get(get(&move.raw, "callsMove"), "whileAsleep")) && !truthy(get(&move.raw, "asleepOnly"))) return false; }
    else { c.setStatus(std::nullopt); b.msg(c.name() + " woke up!"); }
  }
  if (c.hasStatus("frz")) {
    if (move.hasFlag("defrost") || chance(b.rng, 0.2)) { c.setStatus(std::nullopt); b.msg(c.name() + " thawed out!"); }
    else { b.msg(c.name() + " is frozen solid!"); return false; }
  }
  if (truthy(get(c.hooks(), "truant")) && c.truantLoaf) { c.truantLoaf = false; b.msg(c.name() + " is loafing around!"); return false; }
  if (const json* fir = b.firstFieldMod("flinchImmuneIfRaised"); fir && fir->is_string() && c.volatiles.has("flinch") && c.boosts[boostIndex(fir->get<std::string>())] > 0) c.volatiles.erase("flinch");
  if (c.volatiles.has("flinch")) {
    b.msg(c.name() + " flinched and couldn't move!");
    if (const json* of = get(c.hooks(), "onFlinch")) b.boost(c, *get(of, "stats"));
    for (const auto& p : b.fieldParts())
      if (const json* fd = get(p.mods, "flinchDamage"); fd && !c.fainted() && !truthy(get(c.hooks(), "magicGuard")) && !jsonHas(get(fd, "exemptAbilities"), c.ability))
        b.applyDamage(c, std::max(1.0, jsFloor(c.maxHp() * num(get(fd, "percent"), 0))), {true, nullptr});
    return false;
  }
  if (c.disabledMove && *c.disabledMove == move.id) { b.msg(c.name() + "'s " + move.name + " is disabled!"); return false; }
  if (c.volatiles.has("taunt") && move.category == "status") { b.msg(c.name() + " can't use " + move.name + " after the taunt!"); return false; }
  if (const std::string v = b.flagDisabledBy(c, move); !v.empty()) { b.msg(c.name() + " can't use " + move.name + " because of " + v + "!"); return false; }
  if (b.imprisoned(c, move.id)) { b.msg(c.name() + " can't use its sealed " + move.name + "!"); return false; }
  if (c.volatiles.has("torment") && c.lastMoveId && *c.lastMoveId == move.id) { b.msg(c.name() + " can't use the same move twice in a row due to the torment!"); return false; }
  for (const auto& [v, n] : c.volatiles.snapshot()) {
    const json* def = b.data.volatiles.find(v);
    const json* sh = get(def, "selfHit");
    if (!sh) continue;
    if (truthy(get(def, "countOnMove")) && n > 0) {
      if (n <= 1) { b.endVolatile(c, v); continue; }
      c.volatiles.set(v, n - 1);
    }
    b.msg(b.fmtVolatile(str(get(sh, "message"), "{name} is affected by {volatile}!"), c, *def));
    if (chance(b.rng, num(get(sh, "chance"), 0))) {
      b.msg(b.fmtVolatile(str(get(sh, "hitMessage"), "It hurt itself!"), c, *def));
      MoveDef self = b.fallbackMove();
      self.id = "__self-hit"; self.name = str(get(def, "name")); self.type = "???"; self.category = "physical";
      self.power = num(get(sh, "power"), 0); self.onHitEffects = json::array(); self.flags.clear();
      self.fixedDamage = nullptr; self.variablePower = nullptr; self.multiHit.reset();
      int roll = randInt(b.rng, 0, 15);
      DamageResult r = b.computeDamage(c, c, self, {"???", self.power, false, false, roll, true});
      b.applyDamage(c, r.damage, {false, nullptr});
      return false;
    }
  }
  if (c.volatiles.has("infatuation") && chance(b.rng, 0.5)) { b.msg(c.name() + " is immobilized by love!"); return false; }
  if (c.hasStatus("par") && chance(b.rng, 0.25)) { b.msg(c.name() + " is paralyzed! It can't move!"); return false; }
  return true;
}
}

void Battle::pursue(BattleCreature& c) {
  if (!turnQueue) return;
  auto& q = *turnQueue;
  const auto& act = sides[c.side].active;
  const int slot = static_cast<int>(std::find(act.begin(), act.end(), &c) - act.begin());
  for (int i = turnPos + 1; i < static_cast<int>(q.size()) && !c.fainted() && !ended; i++) {
    TurnEntry e = q[static_cast<size_t>(i)];
    if (e.a.kind != Action::Move || e.c->side == c.side || e.c->fainted() || sides[e.side].active[e.a.slot] != e.c) continue;
    if (!truthy(get(&moveFor(*e.c, e.a).raw, "hitsSwitchingTarget")) || (e.a.target && (e.a.target->side != c.side || e.a.target->slot != slot))) continue;
    q.erase(q.begin() + i); i--;
    e.c->movedThisTurn = true;
    e.c->moveActions++;
    pursued = &c;
    Action a = e.a;
    a.target = SlotRef{c.side, slot};
    try { useMove(*e.c, a); } catch (...) { pursued = nullptr; throw; }
    pursued = nullptr;
    runEjects();
  }
}

void Battle::noteMoveFailure(BattleCreature& user, size_t logStart) {
  const std::string used = user.name() + " used ";
  size_t i = logStart;
  while (i < log.size() && log[i].rfind(used, 0) != 0) i++;
  if (i >= log.size()) return;
  bool failed = moveLanded.has_value() && !*moveLanded;
  if (!moveLanded) {
    const std::string missed = user.name() + "'s attack missed";
    const std::string prot = " protected itself!";
    for (size_t j = i + 1; j < log.size() && !failed; j++) {
      const std::string& l = log[j];
      failed = l == "But it failed!" || l == "But there was no target..." || l.rfind(missed, 0) == 0
        || (l.size() >= prot.size() && l.compare(l.size() - prot.size(), prot.size(), prot) == 0 && l != user.name() + prot) || l.rfind("It doesn't affect", 0) == 0;
    }
  }
  moveLanded.reset();
  if (failed) user.failedTurn = turn;
}

void Battle::useMove(BattleCreature& user, const Action& a) {
  fieldTrigger.reset();
  user.repeatGuard.reset();
  for (const auto& [v, n] : user.volatiles.snapshot()) if (truthy(get(data.volatiles.find(v), "endsOnOwnMove"))) {
    user.volatiles.erase(v); user.volatileSource.erase(v);
    if (truthy(get(data.volatiles.find(v), "failsIfRepeated"))) user.repeatGuard = v;
  }
  const size_t logStart = log.size();
  shelled.clear();
  moveLanded.reset();
  moveKoed = false;
  BattleCreature* prevUser = currentMoveUser;
  currentMoveUser = &user;
  try { useMoveInner(user, a); } catch (...) { currentMoveUser = prevUser; abilityIgnorer = nullptr; powerRoll.reset(); gemBoost.reset(); volatileBoosts.reset(); rolledPower.reset(); levelRoll.reset(); calledBoost.reset(); categoryShift.reset(); activeCombo.reset(); throw; }
  levelRoll.reset();
  calledBoost.reset();
  categoryShift.reset();
  activeCombo.reset();
  currentMoveUser = prevUser;
  abilityIgnorer = nullptr;
  powerRoll.reset();
  gemBoost.reset();
  volatileBoosts.reset();
  rolledPower.reset();
  noteMoveFailure(user, logStart);
  dance(user, a);
  std::optional<FieldTrigger> ft = std::move(fieldTrigger);
  fieldTrigger.reset();
  if (ft && ft->used) afterMoveField(*ft);
  flushStageEvents();
  petrifyDrain(user);
  // a move that just ran out of PP gets some back (Leppa Berry)
  const bool hasSlot = a.moveIndex >= 0 && a.moveIndex < static_cast<int>(user.ref->moves.size());
  if (const double leppa = num(get(heldOf(user), "ppRestore"), 0); leppa != 0 && hasSlot && user.ref->moves[a.moveIndex].pp == 0 && !user.fainted() && canEatBerry(user)) {
    auto& s = user.ref->moves[a.moveIndex];
    msg(user.name() + " restored " + data.getMove(s.id).name + "'s PP using its " + itemName(user.item) + "!");
    consumeItem(user);
    s.pp = std::min(s.maxPp, static_cast<int>(leppa));
  }
  runSymbiosis();
  runEjects();
}

void Battle::dance(BattleCreature& user, const Action& a) {
  if (dancing || ended || !lastMoveUsedId || user.failedTurn == turn || !data.moves.has(*lastMoveUsedId)) return;
  const MoveDef& move = data.getMove(*lastMoveUsedId);
  if (!move.hasFlag("dance")) return;
  std::vector<BattleCreature*> dancers;
  for (auto* d : allActive()) if (d != &user && !d->fainted() && truthy(get(d->hooks(), "copiesDanceMoves"))) dancers.push_back(d);
  std::stable_sort(dancers.begin(), dancers.end(), [&](BattleCreature* x, BattleCreature* y) { return speed(*y) < speed(*x); });
  auto slotOf = [&](BattleCreature* c) { const auto& act = sides[c->side].active; for (int k = 0; k < static_cast<int>(act.size()); ++k) if (act[k] == c) return k; return -1; };
  for (auto* d : dancers) {
    if (d->fainted() || ended) continue;
    SlotRef aim = d->side == user.side && a.target && a.target->side != d->side ? *a.target : SlotRef{user.side, slotOf(&user)};
    msg("[" + abilityName(*d) + "] " + d->name() + " joined in the dance!");
    dancing = true;
    externalMove = ExternalMove{d, &move};
    Action da;
    da.kind = Action::Move; da.slot = slotOf(d); da.moveIndex = -1;
    if (aim.slot >= 0) da.target = aim;
    try { useMove(*d, da); } catch (...) { dancing = false; externalMove.reset(); throw; }
    dancing = false; externalMove.reset();
  }
}

bool Battle::dampActive(const BattleCreature& user, const BattleCreature* except) const {
  for (const auto* o : allActive())
    if (o != except && !o->fainted() && truthy(get(defHooks(&user, *o), "preventsSelfKO"))) return true;
  return false;
}

void Battle::useMoveInner(BattleCreature& user, const Action& a) {
  selfSwitch.reset();
  syncWeatherTypes();
  const MoveDef* ext = externalMove && externalMove->user == &user ? externalMove->move : nullptr;
  externalMove.reset();
  const MoveDef& baseMove = ext ? fieldMove(*ext) : moveFor(user, a);
  // Tera Blast as a Terastallized user fires it (the reference swaps it in just before use; nothing in between reads the difference)
  std::optional<MoveDef> teraCopy;
  if (teraBlastActive(user, baseMove)) teraCopy = teraBlastFor(user, baseMove);
  const MoveDef& move = teraCopy ? *teraCopy : baseMove;
  bool guards = false;
  for (const auto& e : move.onHitEffects)
    if ((str(get(e, "type")) == "volatile" && isGuard(str(get(e, "volatile")))) || (str(get(e, "type")) == "swapPositions" && truthy(get(e, "stall")))) guards = true;
  if (!guards) user.protectStreak = 0;
  const bool continuing = user.locked && user.locked->moveId == move.id;
  if (user.locked && !continuing) user.locked.reset();
  if (!canAct(*this, user, move)) { user.locked.reset(); freeCarried(user, true); return; }
  if (truthy(get(user.hooks(), "truant"))) user.truantLoaf = true;

  // onBeforeMove: stance changes and automatic mega evolution
  const json* bm = get(user.hooks(), "onBeforeMove");
  if (truthy(get(bm, "autoMega"))) megaEvolve(user);
  if (const json* st = get(bm, "stance")) {
    const json* df = get(st, "defensiveFlag");
    const json* dm = get(st, "defensiveMoves");
    bool goDefensive = move.category == "status" && (!truthy(df) || move.hasFlag(df->get<std::string>())) && (!dm || jsonHas(dm, move.id));
    const json* wantKey = move.category != "status" ? get(st, "offensiveForm") : goDefensive ? get(st, "defensiveForm") : nullptr;
    auto want = truthy(wantKey) ? user.resolveForm(idOf(*wantKey)) : std::nullopt;
    if (!user.megaEvolved && !user.transformed && want && *want != user.formId) {
      user.changeForm(*want, false);
      msg(user.name() + " changed to " + user.species().name + "!");
      if (const json* sw = get(st, move.category != "status" ? "toOffensiveStats" : "toDefensiveStats")) boost(user, *sw);
    }
  }

  if (const json* fh = get(&move.raw, "failsIfHit"); fh && !user.hitBy.empty()) { msg(replaceAll(str(get(fh, "message")), "{name}", user.name())); return; }
  if (const json* ns = get(&move.raw, "needsSprung"); ns && !user.sprung) { msg(replaceAll(str(get(ns, "message")), "{name}", user.name())); return; }
  bool hasSlot = a.moveIndex >= 0 && a.moveIndex < static_cast<int>(user.ref->moves.size());
  // the second turn of a two-turn move and the later turns of a rampage use no PP
  if (move.id != fallbackMove().id && hasSlot && !continuing) { auto& s = user.ref->moves[a.moveIndex]; s.pp = std::max(0, s.pp - 1); }
  user.consecutiveUses = user.lastMoveId && *user.lastMoveId == move.id ? user.consecutiveUses + 1 : 0;
  user.lastMoveId = move.id;
  user.movesUsed.insert(move.id);
  if (truthy(get(heldOf(user), "lockMove")) && !user.lockedMove && move.id != fallbackMove().id) user.lockedMove = hasSlot ? user.ref->moves[a.moveIndex].id : move.id;
  if (truthy(get(&move.raw, "locksUser")) && hasSlot) user.moveLock = user.ref->moves[a.moveIndex].id;
  if (const json* cm = get(&move.raw, "callsMove")) {
    const MoveDef* called = calledMove(user, move, a);
    msg(user.name() + " used " + move.name + "!");
    if (!called) { msg("But it failed!"); lastMoveUsedId = move.id; return; }
    if (const json* m = get(cm, "message")) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", user.name()), "{move}", called->name));
    if (const json* ss = get(cm, "selfStats")) boost(user, *ss);
    const MoveDef& np = called->naturePower.empty() ? fieldMove(*called) : naturePowerMove(*called);
    std::optional<MoveDef> tc;
    if (teraBlastActive(user, np)) tc = teraBlastFor(user, np);
    Action a2 = a;
    if (!get(&np.raw, "callsMove")) if (const json* pm = get(cm, "powerMultiplier"); pm && pm->get<double>() != 0) calledBoost = pm->get<double>();
    if (str(get(cm, "from")) != "targetChosen") a2.target.reset();
    lastMoveUsedId = (tc ? *tc : np).id;
    useMoveBody(user, a2, tc ? *tc : np, continuing, hasSlot);
    return;
  }
  lastMoveUsedId = move.id;
  useMoveBody(user, a, move, continuing, hasSlot);
}

const MoveDef* Battle::calledMove(BattleCreature& user, const MoveDef& move, const Action& a) {
  const json* cm = get(&move.raw, "callsMove");
  const std::string from = str(get(cm, "from"));
  std::vector<Id> pool;
  if (from == "any") { pool = data.moves.ids(); std::sort(pool.begin(), pool.end()); }
  else if (from == "ownMoves") { if (user.hasStatus("slp")) for (const auto& m : user.ref->moves) pool.push_back(m.id); }
  else if (from == "party") { for (const auto& p : sides[user.side].party) if (p.get() != &user) for (const auto& m : p->ref->moves) pool.push_back(m.id); }
  else if (from == "lastUsed") { if (lastMoveUsedId) pool.push_back(*lastMoveUsedId); }
  else if (from == "targetChosen") {
    BattleCreature* t = nullptr;
    if (a.target) t = sides[a.target->side].active[a.target->slot];
    else for (auto* f : foeSide(user).active) if (f && !f->fainted()) { t = f; break; }
    auto it = t ? chosen.find(t) : chosen.end();
    const MoveDef* tm = t && !t->fainted() && !t->movedThisTurn && it != chosen.end() && it->second.kind == Action::Move ? &moveFor(*t, it->second) : nullptr;
    if (tm && tm->category != "status") pool.push_back(tm->id);
  } else {
    BattleCreature* t = nullptr;
    if (a.target) t = sides[a.target->side].active[a.target->slot];
    else for (auto* f : foeSide(user).active) if (f && !f->fainted()) { t = f; break; }
    if (t && !t->fainted() && t->lastMoveId) pool.push_back(*t->lastMoveId);
  }
  const std::string req = str(get(cm, "requireFlag")), excl = str(get(cm, "excludeFlag"));
  std::vector<const MoveDef*> list;
  for (const auto& id : pool) {
    if (!data.moves.has(id)) continue;
    const MoveDef& m = data.getMove(id);
    if (m.id == fallbackMove().id || get(&m.raw, "callsMove") || m.charge.is_object() || m.rampage || m.recharge) continue;
    if (!req.empty() && !m.hasFlag(req)) continue;
    if (!excl.empty() && m.hasFlag(excl)) continue;
    if (const json* mp = get(cm, "minPower"); truthy(mp) && m.power < mp->get<double>()) continue;
    list.push_back(&m);
  }
  if (list.empty()) return nullptr;
  return list.size() == 1 ? list[0] : list[randInt(rng, 0, static_cast<int>(list.size()) - 1)];
}

void Battle::useMoveBody(BattleCreature& user, const Action& a, const MoveDef& move, bool continuing, bool hasSlot) {
  const int streakBefore = user.moveStreak && user.moveStreak->id == move.id ? user.moveStreak->n : 0;
  if (user.moveStreak && user.moveStreak->id != move.id) user.moveStreak.reset();
  // Z-crystal: single-use power-up, consumes the crystal
  std::optional<double> zPower;
  if (a.z && canZ(user, move)) {
    const json* z = get(data.items.find(*user.item), "zCrystal");
    const json& table = (*z)["powerTable"];
    for (auto& row : table) if (move.power <= row[0].get<double>()) { zPower = row[1].get<double>(); break; }
    if (!zPower) zPower = table.back()[1].get<double>();
    ownSide(user).zUsed = true;
    msg(user.name() + " unleashed its full power with the " + str(get(data.getItem(*user.item), "name")) + "!");
    user.item.reset();
    user.ref->item.reset();
  }
  if (move.charge.is_object() && !continuing && !(zPower && *zPower != 0)) {
    const json& ch = move.charge;
    // a field that makes the move fail stops it before it charges (Dig on a water surface)
    for (const auto& p : std::vector<FieldPart>(fieldParts()))
      if (const json* fms = get(p.mods, "failMoves"))
        for (auto& fm : *fms)
          if (fieldFilterOk(fm, &user, nullptr, move, move.type)) {
            msg(user.name() + " used " + move.name + "!");
            std::string m = get(fm, "message") ? str(get(fm, "message")) : std::string("But it failed!");
            msg(replaceAll(replaceAll(m, "{name}", user.name()), "{field}", str(get(p.field, "name"))));
            return;
          }
    const json* ct = get(&move.raw, "carriesTarget");
    BattleCreature* carried = nullptr;
    if (ct) {
      auto ts = resolveTargets(user, move, a.target, move.type);
      carried = ts.empty() ? nullptr : ts[0];
      const json* wl = get(ct, "weightLimit");
      if (!carried || carried->fainted() || carried->side == user.side || hasVolatileWith(*carried, "substitute")
          || (wl && weightOf(*carried) >= wl->get<double>()) || (carried->locked && carried->locked->kind == "charge") || carried->carriedBy) {
        msg(user.name() + " used " + move.name + "!");
        msg("But it failed!");
        return;
      }
    }
    std::string m = str(get(ch, "message"));
    for (size_t p = m.find("{name}"); p != std::string::npos; p = m.find("{name}", p + user.name().size())) m.replace(p, 6, user.name());
    m = replaceAll(m, "{target}", carried ? carried->name() : std::string());
    takeGulpCatch(user, move);
    msg(m);
    if (const double sd = num(get(ch, "selfDamagePercent"), 0); sd != 0 && !truthy(get(user.hooks(), "magicGuard"))) applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * sd)), {true, nullptr});
    if (const double td = num(get(ch, "targetDamagePercent"), 0); td != 0 && carried && !carried->fainted() && !truthy(get(carried->hooks(), "magicGuard")))
      applyDamage(*carried, std::max(1.0, jsFloor(carried->maxHp() * td)), {true, nullptr});
    if (user.fainted()) { if (carried) freeCarried(user, false); return; }
    if (const json* ss = get(ch, "selfStats")) boost(user, *ss);
    bool inWeather = truthy(get(ch, "skip")) || (activeWeather() && jsonHas(get(ch, "skipInWeather"), activeWeather()->id));
    if (!inWeather && truthy(get(heldOf(user), "skipCharge"))) {
      msg(user.name() + " became fully charged due to its " + itemName(user.item) + "!");
      user.item.reset();
    } else if (!inWeather) {
      user.locked = BattleCreature::Locked{move.id, "charge", 1, a.target, str(get(ch, "invulnerable"))};
      if (carried) { carried->carriedBy = &user; carried->carriedMove = move.id; }
      return;
    }
  }
  if (continuing && user.locked && user.locked->kind == "charge") { user.locked.reset(); freeCarried(user, false); }
  if (const json* sd = get(&move.raw, "storesDamage")) {
    if (!continuing || !user.stored) {
      user.stored = BattleCreature::Stored{};
      user.locked = BattleCreature::Locked{move.id, "store", static_cast<int>(num(get(sd, "turns"), 0)), a.target, "", 0};
      msg(user.name() + " is storing energy!");
      return;
    }
    if (user.locked && --user.locked->turns > 0) { msg(user.name() + " is storing energy!"); return; }
    user.locked.reset();
    const BattleCreature::Stored st = *user.stored;
    user.stored.reset();
    msg(user.name() + " unleashed its energy!");
    BattleCreature* t = st.from;
    if (!st.damage || !t || t->fainted() || !t->isActive) { msg("But it failed!"); return; }
    applyDamage(*t, st.damage * num(get(sd, "multiplier"), 1), {false, &user, move.category == "status" ? std::string("physical") : move.category});
    return;
  }
  cycleUsed = false;
  {
    auto cw = comboWaiting.find(&user);
    std::optional<Id> cbFrom;
    if (cw != comboWaiting.end()) { cbFrom = cw->second; comboWaiting.erase(cw); }
    const json* cbPart = cbFrom && data.moves.has(*cbFrom) ? get(get(get(&data.getMove(*cbFrom).raw, "combo"), "partners"), move.id) : nullptr;
    const json* combo = get(&move.raw, "combo");
    if (cbPart) activeCombo = ActiveCombo{&user, str(get(cbPart, "type")), num(get(cbPart, "power"), 0), str(get(cbPart, "condition")), str(get(cbPart, "side"))};
    else if (combo && turnQueue) {
      auto& q = *turnQueue;
      for (size_t i = static_cast<size_t>(turnPos + 1); i < q.size(); ++i) {
        TurnEntry e = q[i];
        if (e.side != user.side || e.c == &user || e.c->fainted() || e.a.kind != Action::Move) continue;
        const MoveDef& m2 = moveFor(*e.c, e.a);
        if (m2.id == move.id || !get(get(combo, "partners"), m2.id)) continue;
        q.erase(q.begin() + static_cast<long>(i));
        q.insert(q.begin() + (turnPos + 1), e);
        comboWaiting[e.c] = move.id;
        msg(replaceAll(replaceAll(str(get(combo, "waitMessage")), "{name}", user.name()), "{ally}", e.c->name()));
        return;
      }
    }
  }
  if (truthy(get(&move.raw, "randomType"))) if (const json* pool = get(data.typechart, "types"); pool && !pool->empty()) {
    rolledMoveType = (*pool)[static_cast<size_t>(randInt(rng, 0, static_cast<int>(pool->size()) - 1))].get<std::string>();
    rolledMoveTypeFor = move.id;
  }
  ResolvedType rt = resolveMoveType(user, move);
  // a damaging move that changes the field hits 1.3x harder
  const Transition transition = fieldTransition(user, move, rt.type);
  if (transition.rule && transition.rule->contains("to") && move.category != "status") rt.powerMult *= 1.3;
  if (!move.userFaints.empty() && dampActive(user)) {
    for (auto* o : allActive()) if (!o->fainted() && truthy(get(defHooks(&user, *o), "preventsSelfKO"))) {
      msg("[" + abilityName(*o) + "] " + user.name() + " cannot use " + move.name + "!");
      break;
    }
    return;
  }
  abilityIgnorer = move.ignoresAbility || (move.category == "status" && truthy(get(user.hooks(), "statusMovesIgnoreAbilities"))) ? &user : nullptr;
  if (hasSlot && user.ref->moves[a.moveIndex].id != move.id) {
    const MoveDef& called = data.getMove(user.ref->moves[a.moveIndex].id);
    if (!called.naturePower.empty()) { msg(user.name() + " used " + called.name + "!"); msg(called.name + " turned into " + move.name + "!"); }
  }
  msg(user.name() + " used " + (zPower && *zPower != 0 ? "Z-" : "") + move.name + "!");
  if (!continuing) takeGulpCatch(user, move);
  if (activeCombo && activeCombo->user == &user) if (const json* cb = get(&move.raw, "combo")) msg(str(get(cb, "comboMessage")));
  precedingMove = lastAnnounced;
  lastAnnounced = Announced{move.id, turn};
  chanceBoost = 1;
  if (const json* pc = get(&move.raw, "powerChance"); pc && chance(rng, num(get(pc, "chance"), 0) / 100)) {
    chanceBoost = num(get(pc, "multiplier"), 1);
    msg(replaceAll(str(get(pc, "message")), "{name}", user.name()));
  }
  if (const json* wb = get(rawWeatherDef(), "blocksMoveTypes"); wb && move.category != "status" && jsonHas(get(wb, "types"), rt.type)) { msg(str(get(wb, "message"))); return; }
  if (move.hasFlag("snatch") && !snatching) {
    BattleCreature* thief = nullptr;
    for (auto* o : allActive()) if (o != &user && !o->fainted() && hasVolatileWith(*o, "snatches")) { thief = o; break; }
    if (thief) {
      for (const auto& [v, n] : thief->volatiles.snapshot()) if (truthy(get(data.volatiles.find(v), "snatches"))) { thief->volatiles.erase(v); thief->volatileSource.erase(v); }
      msg(thief->name() + " snatched " + user.name() + "'s move!");
      snatching = true;
      externalMove = ExternalMove{thief, &data.getMove(move.id)};
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sides[thief->side].active.size()); ++k) if (sides[thief->side].active[k] == thief) slot = k;
      Action ta; ta.kind = Action::Move; ta.slot = slot; ta.moveIndex = -1;
      try { useMove(*thief, ta); } catch (...) { snatching = false; externalMove.reset(); throw; }
      snatching = false; externalMove.reset();
      return;
    }
  }
  if (truthy(get(&move.raw, "chainsWithAllies")) && turnQueue) {
    auto& q = *turnQueue;
    std::vector<TurnEntry> pulled;
    for (size_t i = static_cast<size_t>(turnPos + 1); i < q.size(); ++i) {
      TurnEntry& e = q[i];
      if (e.side != user.side || e.c == &user || e.c->fainted() || e.a.kind != Action::Move || moveFor(*e.c, e.a).id != move.id) continue;
      pulled.push_back(e); q.erase(q.begin() + static_cast<long>(i)); --i;
    }
    q.insert(q.begin() + (turnPos + 1), pulled.begin(), pulled.end());
    for (auto& e : pulled) chained.insert(e.c);
  }
  for (const auto& [v, n] : user.volatiles.snapshot()) {
    const json* bu = get(data.volatiles.find(v), "blowsUpOnType");
    if (!bu || str(get(bu, "type")) != rt.type) continue;
    msg(replaceAll(get(bu, "message") ? str(get(bu, "message")) : std::string("{name} exploded!"), "{name}", user.name()));
    if (!truthy(get(user.hooks(), "magicGuard"))) applyDamage(user, std::max(1.0, jsRound(user.maxHp() * num(get(bu, "damagePercent"), 0))), {true});
    return;
  }
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* fms = get(p.mods, "failMoves"))
      for (auto& fm : *fms)
        if (fieldFilterOk(fm, &user, nullptr, move, rt.type)) {
          std::string m = get(fm, "message") ? str(get(fm, "message")) : std::string("But it failed!");
          msg(replaceAll(replaceAll(m, "{name}", user.name()), "{field}", str(get(p.field, "name"))));
          return;
        }
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* om = get(get(get(p.mods, "moveOverrides"), move.id), "message"))
      msg(replaceAll(replaceAll(om->get<std::string>(), "{name}", user.name()), "{field}", str(get(p.field, "name"))));
  fieldTrigger = FieldTrigger{&user, move.id, rt.type, false, transition.rule, transition.from && transition.from->isOverlay, transition.from ? transition.from->field : nullptr, move};
  // from Gen 5 the user faints the moment the move is used; the hits still use its stats
  const bool selfKO = move.userFaints == "always";
  if (selfKO) faintSelf(user);

  const std::string type = rt.type;
  if (truthy(get(user.hooks(), "protean")) && !user.proteanUsed && !user.terastallized && type != "???" && !(user.types().size() == 1 && user.types()[0] == type)) {
    user.setTypes(std::vector<std::string>{type});
    user.proteanUsed = true;
    msg("[" + abilityName(user) + "] " + user.name() + " transformed into the " + type + " type!");
  }
  auto targets = resolveTargets(user, move, a.target, type);
  // Counter-style moves strike whoever last hurt the user this turn.
  if (move.fixedDamage.is_object() && str(get(move.fixedDamage, "kind")) == "counter" && user.lastHit && !user.lastHit->from->fainted() && user.lastHit->from->isActive)
    targets = {user.lastHit->from};
  if (!continuing && hasSlot && move.id != fallbackMove().id)
    for (auto* t : targets) if (t->side != user.side && !t->fainted() && truthy(get(t->hooks(), "pressure"))) {
      const json* pr = get(t->hooks(), "pressure");
      auto& s = user.ref->moves[a.moveIndex];
      s.pp = std::max(0, s.pp - (pr->is_number() ? pr->get<int>() - 1 : 1));
    }
  if (move.firstTurnOnly && user.moveActions > 1) { msg("But it failed!"); return; }
  if (const json* fu = get(&move.raw, "failsIfUserHas")) for (const auto& v : *fu) if (user.volatiles.has(v.get<std::string>())) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "categoryByBetterStat")) && !targets.empty() && move.category != "status") {
    const BattleCreature& t = *targets[0];
    const double base = jsFloor((2.0 * user.ref->level) / 5 + 2) * move.power;
    const double phys = jsFloor(jsFloor(base * stat(user, ATK)) / stat(t, DEF));
    const double spec = jsFloor(jsFloor(base * stat(user, SPA)) / stat(t, SPD));
    categoryShift = CategoryShift{&user, move.id, phys > spec || (phys == spec && randInt(rng, 0, 1) == 0) ? "physical" : "special"};
  }
  {
    bool fail = false;
    if (truthy(get(&move.raw, "needsOtherMovesUsed"))) {
      int others = 0;
      for (const auto& x : user.ref->moves) if (x.id != move.id) { others++; if (!user.movesUsed.count(x.id)) fail = true; }
      if (!others) fail = true;
    }
    if (truthy(get(&move.raw, "needsBerryEaten")) && !user.ateBerry) fail = true;
    if (truthy(get(&move.raw, "needsStockpile")) && !user.stockpile) fail = true;
    if (truthy(get(&move.raw, "needsBerry")) && !(truthy(get(heldOf(user), "berry")) && canEatBerry(user))) fail = true;
    if (fail) { msg("But it failed!"); return; }
  }
  if (get(&move.raw, "usesUpType") && !user.hasType(type)) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "needsTargetItem")) && (targets.empty() || !targets[0]->item)) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "asleepOnly")) && !user.hasStatus("slp")) { msg("But it failed!"); return; }
  if (const json* ub = get(&move.raw, "usableBy")) {
    const SpeciesDef& sp = user.species();
    bool ok = false;
    for (const auto& e : *ub) { const std::string id = e.get<std::string>(); if (id == sp.id || (sp.baseSpecies && id == *sp.baseSpecies) || (sp.baseDexId && id == std::to_string(*sp.baseDexId))) ok = true; }
    if (!ok) { msg("But it failed!"); return; }
  }
  if (truthy(get(&move.raw, "needsBench")) && benchFor(user.side).empty()) { msg("But it failed!"); return; }
  if ((truthy(get(&move.raw, "flingsItem")) && !(get(usableItem(user), "fling") && itemRemovable(user))) || (truthy(get(&move.raw, "naturalGift")) && !get(usableItem(user), "naturalGift"))) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "needsTargetPriority"))) {
    BattleCreature* t = targets.empty() ? nullptr : targets[0];
    auto it = t ? chosen.find(t) : chosen.end();
    const MoveDef* tm = t && it != chosen.end() && it->second.kind == Action::Move ? &moveFor(*t, it->second) : nullptr;
    if (!t || t->movedThisTurn || !tm || tm->category == "status" || tm->priority + priorityBonus(*t, *tm) <= 0) { msg("But it failed!"); return; }
  }
  if (move.needsTargetAttacking) {
    BattleCreature* t = targets.empty() ? nullptr : targets[0];
    auto it = t ? chosen.find(t) : chosen.end();
    if (!t || t->movedThisTurn || it == chosen.end() || it->second.kind != Action::Move || moveFor(*t, it->second).category == "status") { msg("But it failed!"); return; }
  }
  if (move.category == "status") { fieldTrigger->used = true; applyStatusMove(user, move, targets, type); finishSelfSwitch(user, a, move); return; }
  if (targets.empty()) { msg("But there was no target..."); return; }
  if (move.delayed.is_object() && !(zPower && *zPower != 0)) {
    BattleCreature* t = targets[0];
    auto& act = sides[t->side].active;
    int slot = static_cast<int>(std::find(act.begin(), act.end(), t) - act.begin());
    for (const auto& f : futureAttacks) if (f.side == t->side && f.slot == slot) { msg("But it failed!"); return; }
    futureAttacks.push_back({t->side, slot, &user, move.id, type, static_cast<int>(num(get(move.delayed, "turns"), 0))});
    std::string m = str(get(move.delayed, "message"));
    for (size_t p = m.find("{name}"); p != std::string::npos; p = m.find("{name}", p + user.name().size())) m.replace(p, 6, user.name());
    msg(m);
    return;
  }
  if (const json* fs = get(&move.raw, "fieldStreakPower")) {
    auto it = moveTurnStreaks.find(move.id);
    const int mx = static_cast<int>(num(get(fs, "maxMultiplier"), 0));
    const int n = it == moveTurnStreaks.end() || it->second.turn < turn - 1 ? 1 : it->second.turn == turn - 1 ? std::min(mx, it->second.n + 1) : it->second.n;
    moveTurnStreaks[move.id] = TurnStreak{turn, n};
  }
  if (str(get(&move.fixedDamage, "kind")) == "levelRandom")
    levelRoll = randInt(rng, static_cast<int>(num(get(&move.fixedDamage, "min"), 50)), static_cast<int>(num(get(&move.fixedDamage, "max"), 150)));
  if (const json* rp = get(&move.raw, "randomPower"); rp && rp->is_array() && !rp->empty()) {
    double total = 0;
    for (const auto& o : *rp) total += num(get(&o, "weight"), 0);
    double r = jsFloor(rng.next() * total);
    for (const auto& o : *rp) { const double w = num(get(&o, "weight"), 0); if (r < w) { rolledPower = o; break; } r -= w; }
  }
  rollFieldPower(user, move, type);
  if (const json* gem = get(heldOf(user), "typeGem"); gem && str(get(gem, "type")) == type && move.fixedDamage.is_null()) {
    msg("The " + itemName(user.item) + " strengthened " + move.name + "'s power!");
    const double gm = num(get(gem, "multiplier"), 1);
    consumeItem(user);
    gemBoost = PowerRoll{&user, move.id, gm};
  }
  // volatiles that power up the next move (Charge, Helping Hand); Charge is used up by the move
  for (const auto& [v, n] : user.volatiles.snapshot()) {
    const json* pb = get(data.volatiles.find(v), "powerBoost");
    if (!pb) continue;
    if (const json* ts = get(pb, "types"); ts && !jsonHas(ts, type)) continue;
    if (!volatileBoosts) volatileBoosts = VolatileBoosts{&user, move.id, {}};
    volatileBoosts->multipliers.push_back(num(get(pb, "multiplier"), 1));
    if (truthy(get(pb, "consumedOnUse"))) { user.volatiles.erase(v); user.volatileSource.erase(v); }
  }

  bool spread = format == "doubles" && targets.size() > 1;
  if (spread) queueStageEvent("spread");
  double totalDealt = 0;
  std::vector<int> onceDone;

  bool anyLanded = false;
  protectStopped = false;
  rolledSubType.clear();
  for (const auto& p : fieldParts())
    if (const json* sts = get(p.mods, "subTypes"))
      for (auto& st : *sts) {
        const json* rf = get(st, "randomFrom");
        if (str(get(st, "type")) == "random" && rf && rf->is_array() && !rf->empty() && fieldFilterOk(st, &user, nullptr, move, type))
          rolledSubType = (*rf)[static_cast<size_t>(randInt(rng, 0, static_cast<int>(rf->size()) - 1))].get<std::string>();
      }
  bool anyKo = false;
  bool fieldMsgShown = false;
  std::optional<MoveDef> perHitMove, restMove;
  if (truthy(get(&move.raw, "secondaryPerHit"))) {
    perHitMove = move; restMove = move;
    perHitMove->onHitEffects = json::array(); restMove->onHitEffects = json::array();
    for (const auto& e : move.onHitEffects) (e.contains("chance") ? perHitMove : restMove)->onHitEffects.push_back(e);
  }
  auto hitTarget = [&](BattleCreature& target, double powerScale, bool isSplash) {
    if (invulnerableTo(user, target, move)) { msg(user.name() + "'s attack missed " + target.name() + "!"); return; }
    if (&target != &user && target.side == user.side)
      if (const json* av = firstFieldMod("alliesAvoid")) { msg(replaceAll(str(get(av, "message")), "{name}", target.name())); return; }
    pierceScale = 0;
    if (bossImmune(target, move) || protectedFrom(user, target, move) || priorityBlocked(user, target, move, type) || abilityImmune(target, move, type, &user) || flagImmune(target, move)) return;
    if (pierceScale != 0) { powerScale *= pierceScale; pierceScale = 0; }
    if (const json* ct = get(get(&move.raw, "carriesTarget"), "immuneTypes")) {
      bool imm = false;
      for (const auto& t : *ct) if (target.hasType(t.get<std::string>())) imm = true;
      if (imm) { msg("It doesn't affect " + target.name() + "..."); return; }
    }
    if (truthy(get(&move.raw, "needsSharedType"))) {
      bool shared = false;
      for (const auto& ty : target.types()) if (user.hasType(ty)) shared = true;
      if (!shared) { msg("It doesn't affect " + target.name() + "..."); return; }
    }
    if (const json* ha = get(&move.raw, "healsAllies"); ha && target.side == user.side && &target != &user) {
      if (target.hp() >= target.maxHp() || hasVolatileWith(target, "blocksHealing")) { msg("But it failed!"); return; }
      healMI(target, target.maxHp() * ha->get<double>());
      msg(target.name() + "'s HP was restored.");
      anyLanded = true;
      return;
    }
    const bool subbed = subBlocks(user, target, move);
    if (move.fixedDamage.is_object() && !(zPower && *zPower != 0)) {
      const std::string kind = str(get(move.fixedDamage, "kind"));
      if ((rt.ignoreTypeChart ? 1 : effectiveness(type, target, &user, &move)) == 0) { msg("It doesn't affect " + target.name() + "..."); return; }
      if (kind == "ohko") {
        if (!fixedDamageFor(user, target, move)) { msg(target.name() + " is unaffected!"); return; }
        if (truthy(get(defHooks(&user, target), "sturdy"))) { msg("[" + abilityName(target) + "] " + target.name() + " can't be knocked out in one hit!"); return; }
        bool hit = truthy(get(user.hooks(), "noGuard")) || truthy(get(target.hooks(), "noGuard")) || rng.next() * 100 < 30 + user.ref->level - target.ref->level;
        if (!hit) { msg(user.name() + "'s attack missed " + target.name() + "!"); return; }
      } else if (!isSplash && !accuracyCheck(user, target, move.accuracy, &move)) {
        msg(user.name() + "'s attack missed " + target.name() + "!");
        missItem(user);
        return;
      }
      std::optional<double> amount = fixedDamageFor(user, target, move);
      if (!amount || *amount <= 0) { msg("But it failed!"); return; }
      if (kind == "ohko" && !subbed) msg("It's a one-hit KO!");
      anyLanded = true;
      if (subbed) totalDealt += hitSubstitute(target, *amount);
      else {
        totalDealt += applyDamage(target, *amount, {false, &user, move.category});
        afterDamagingHit(user, target, move, type, false);
        afterHitItems(user, target, move, 1, type);
        contactStatusFrom(user, target, move);
        takeHitType(user, target, type);
      }
      if (kind == "userHp" && !user.fainted()) applyDamage(user, user.hp(), {true, nullptr});
      if (!isSplash) applyEffects(user, move, subbed ? std::vector<BattleCreature*>{} : std::vector<BattleCreature*>{&target}, onceDone, totalDealt);
      return;
    }
    double variable = zPower ? *zPower : basePowerFor(user, target, move);
    if (!zPower) for (const auto& p : fieldParts()) if (const json* fp = get(get(p.mods, "fixedPower"), move.id); fp && fp->is_number()) variable = fp->get<double>();
    // Accuracy (multi-hit with perHitAccuracy rolls per hit instead)
    const std::optional<MultiHitDef> mh = (zPower && *zPower != 0) ? std::nullopt : move.multiHit;
    if (!(mh && mh->perHitAccuracy) && !isSplash && !accuracyCheck(user, target, move.accuracy, &move)) {
      const json* mr = firstFieldMod("missReflect");
      if (mr && !spread && move.category == "special" && !makesContact(user, move) && chance(rng, num(get(mr, "chance"), 0) / 100)) {
        msg(str(get(mr, "message")));
        if (const json* bo = get(mr, "boost"); bo && jsonHas(get(bo, "moveIds"), move.id)) {
          powerScale *= num(get(bo, "multiplier"), 1);
          if (truthy(get(bo, "message"))) msg(str(get(bo, "message")));
        }
      } else {
        msg(user.name() + "'s attack missed " + target.name() + "!");
        missItem(user);
        return;
      }
    }
    if (const json* bs = get(&move.raw, "breaksScreens")) {
      Side& side = sides[target.side];
      for (const auto& id : *bs) if (side.conditions.erase(id.get<std::string>()))
        msg("The " + str(get(data.sideConditions.find(id.get<std::string>()), "name"), id.get<std::string>()) + " protecting " + target.name() + "'s team shattered!");
    }
    if (get(&move.raw, "randomPower") && rolledPower && get(&*rolledPower, "healPercent")) {
      if (target.hp() >= target.maxHp()) msg("But it failed!");
      else { healMI(target, target.maxHp() * num(get(&*rolledPower, "healPercent"), 0)); msg(target.name() + " regained health!"); }
      return;
    }
    if (&target != &user) {
      const json* fa = nullptr;
      for (const auto& p : fieldParts()) if (const json* ta = get(p.mods, "typeAbsorb")) for (auto& a : *ta) if (!fa && str(get(a, "moveType")) == type && creatureOk(target, &a)) fa = &a;
      if (fa) {
        msg(get(fa, "message") ? replaceAll(str(get(fa, "message")), "{name}", target.name()) : target.name() + " had its HP restored.");
        if (!hasVolatileWith(target, "blocksHealing")) healMI(target, target.maxHp() * num(get(fa, "healPercent"), 0));
        return;
      }
    }
    // onTryHit: elemental absorb + reflect
    const json* th = get(defHooks(&user, target), "onTryHit");
    if (th && str(get(th, "absorbType")) == type) {
      double preview = computeDamage(user, target, move, {type, jsFloor(variable * rt.powerMult * powerScale), spread, false, 15, rt.ignoreTypeChart}).damage;
      const json* abDef = data.abilities.find(target.ability);
      msg("[" + (abDef ? str(get(abDef, "name"), "undefined") : std::string("undefined")) + "] " + target.name() + " absorbed the attack!");
      const json* heal = get(th, "healPercent");
      const json* stats = get(th, "stats");
      if (truthy(get(th, "cycle"))) {
        const json* cs = get(th, "cycleStats");
        const json* chl = get(th, "cycleHeal");
        const size_t n = std::max<size_t>({cs ? cs->size() : 0, chl ? chl->size() : 0, 1});
        const int ri = rollIndex(str(get(th, "cycle")), n);
        if (chl && !chl->empty()) heal = &(*chl)[ri % chl->size()];
        if (cs && !cs->empty()) stats = &(*cs)[ri % cs->size()];
      }
      if (truthy(heal)) healMI(target, target.maxHp() * frac(heal));
      if (stats && stats->is_object() && !stats->empty()) { json copy = *stats; boost(target, copy); }
      if (const json* tv = get(th, "volatile")) if (!target.volatiles.has(tv->get<std::string>())) addVolatile(target, target, tv->get<std::string>(), std::nullopt);
      if (truthy(get(th, "reflectPercent"))) {
        double refl = jsFloor(preview * frac(get(th, "reflectPercent")));
        if (refl > 0) { msg(user.name() + " was hit by the reflected energy!"); applyDamage(user, refl, {true, nullptr}); }
      }
      return;
    }
    const json* ph = get(&move.raw, "partyHits");
    std::vector<BattleCreature*> party;
    if (ph) for (auto& m : sides[user.side].party) if (m.get() == &user || (!m->fainted() && !m->status())) party.push_back(m.get());
    const double pb = num(get(user.hooks(), "parentalBond"), 0);
    const bool bond = pb != 0 && !mh && !ph && !spread && !zPower && !get(&move.raw, "charge")
      && !move.hasFlag("noparentalbond") && !move.hasFlag("charge") && !move.hasFlag("futuremove");
    Hits hits = ph ? Hits{static_cast<int>(party.size()), false} : bond ? Hits{2, false} : rollHits(mh, &user);
    int landed = 0;
    for (int i = 0; i < hits.count; ++i) {
      if (target.fainted() || (user.fainted() && !selfKO)) break;
      if (hits.perHit && i > 0) {
        int hitNo = i + 1;
        if (hitNo > mh->min.value_or(1)) {  // hits 2..min land automatically once the first one connects
          int decaySteps = std::max(0, hitNo - mh->accuracyDecayStartHit.value_or(2) + 1);
          const auto& steps = mh->accuracyDecaySteps;
          double penalty = !steps.empty()
              ? (decaySteps > 0 ? steps[std::min(decaySteps, static_cast<int>(steps.size())) - 1] : 0)
              : mh->accuracyDecayPerHit.value_or(0) * decaySteps;
          std::optional<double> acc;
          if (move.accuracy) acc = std::max(0.0, *move.accuracy - penalty);
          if (!accuracyCheck(user, target, acc, &move)) break;
        }
      } else if (hits.perHit && i == 0 && !isSplash && !accuracyCheck(user, target, move.accuracy, &move)) {
        msg(user.name() + "'s attack missed " + target.name() + "!");
        break;
      }
      double basePower = ph && !zPower
        ? num(get(ph, "base"), 0) + jsFloor(party[static_cast<size_t>(i)]->species().baseStats[ATK] / num(get(ph, "divisor"), 1))
        : variable + (mh ? mh->powerRampPerHit.value_or(0) : 0) * i;
      double power = jsFloor(basePower * rt.powerMult * powerScale);
      bool crit = rollCrit(move.critRate, &user, &target);
      if (crit) queueStageEvent("crit");
      int roll = fieldRoll(randInt(rng, 0, 15));
      veilNote.clear();
      if (const json* shell = get(defHooks(&user, target), "resistAllAtFullHp"); truthy(shell) && !rt.ignoreTypeChart && !shelled.count(&target)
          && shellHolds(typeEffectiveness(type, target, &user, &move), target, &user, &move)) {
        shelled.insert(&target);
        if (const json* sm = get(shell, "message")) msg(replaceAll(sm->get<std::string>(), "{name}", target.name()));
      }
      DamageResult r = computeDamage(user, target, move, {type, power, spread, crit, roll, rt.ignoreTypeChart, bond && i > 0 ? pb : 0});
      const std::string vNote = veilNote;
      veilNote.clear();
      // a damage calculation that used the field's cycling type moves it on
      if (cycleUsed) { fieldCycle++; cycleUsed = false; }
      if (r.eff == 0) { msg("It doesn't affect " + target.name() + "..."); return; }
      if (!fieldMsgShown) { fieldMsgShown = true; fieldPowerMessages(user, target, move, type); }
      if (!vNote.empty()) msg(replaceAll(vNote, "{name}", target.name()));
      if (!subbed && resistBerryApplies(target, type, r.eff)) {
        msg("The " + itemName(target.item) + " weakened the damage to " + target.name() + "!");
        consumeItem(target);
      }
      if (crit) msg("A critical hit!");
      if (i == 0 && r.eff > 1) msg("It's super effective!");
      if (i == 0 && r.eff < 1) msg("It's not very effective...");
      if (subbed && target.substituteHp > 0) { totalDealt += hitSubstitute(target, r.damage); landed++; continue; }
      if (subbed) break;  // the substitute already broke on an earlier hit
      double dealt = applyDamage(target, truthy(get(&move.raw, "leavesOneHp")) ? std::min(r.damage, static_cast<double>(target.hp() - 1)) : r.damage, {false, &user, catOf(user, move)});
      if (target.hasStatus("frz") && type == "Fire" && !target.fainted()) { target.setStatus(std::nullopt); msg(target.name() + " thawed out!"); }
      totalDealt += dealt;
      landed++;
      afterDamagingHit(user, target, move, type, crit);
      afterHitItems(user, target, move, r.eff, type);
      contactStatusFrom(user, target, move);
      if (perHitMove && !isSplash && !target.fainted()) { std::vector<int> fresh; applyEffects(user, *perHitMove, {&target}, fresh, totalDealt); }
    }
    if (hits.count > 1 || hits.perHit) msg("Hit " + std::to_string(landed) + " time(s)!");
    if (landed > 0) anyLanded = true;
    if (landed > 0 && !subbed) takeHitType(user, target, type);
    if (const json* da = get(&move.raw, "damagesTargetAllies"); landed > 0 && da) for (auto* pal : sides[target.side].active) {
      if (!pal || pal == &target || pal == &user || pal->fainted()) continue;
      msg("The bursting flame hit " + pal->name() + "!");
      applyDamage(*pal, std::max(1.0, jsFloor(pal->maxHp() * da->get<double>())), {true, nullptr});
    }
    if (const json* sm = get(&move.raw, "scattersMoney"); sm && landed > 0) { if (user.side == 0) moneyScattered += sm->get<double>() * user.ref->level; msg("Coins were scattered everywhere!"); }
    if (landed > 0 && move.removesTargetItem && !subbed && !user.fainted() && !target.fainted() && itemRemovable(target) && !truthy(get(target.hooks(), "stickyHold"))) {
      msg(user.name() + " knocked off " + target.name() + "'s " + itemName(target.item) + "!");
      target.item.reset();
    }
    if (landed > 0 && target.fainted()) { anyKo = true; moveKoed = true; }
    if (landed > 0 && target.fainted() && !user.fainted()) if (const json* ks = get(&move.raw, "koStats")) boost(user, *ks);
    if (landed > 0 && truthy(get(&move.raw, "flingsItem")) && !subbed && !target.fainted() && user.item) {
      const Id flungId = *user.item;
      const json* it = data.items.find(flungId);
      const json* fl = get(it, "fling");
      if (truthy(get(get(it, "held"), "berry"))) { msg(target.name() + " ate the flung " + str(get(it, "name")) + "!"); applyBerry(target, flungId); }
      if (truthy(get(get(it, "held"), "restoresLoweredStats"))) {
        bool low = false;
        for (int bv : target.boosts) if (bv < 0) low = true;
        if (low) {
          msg(target.name() + " returned its lowered stats to normal using the flung " + str(get(it, "name")) + "!");
          for (int& bv : target.boosts) if (bv < 0) bv = 0;
        }
      }
      if (const json* cv = get(get(it, "held"), "curesVolatiles")) for (const auto& v : *cv) if (target.volatiles.has(v.get<std::string>())) endVolatile(target, v.get<std::string>());
      if (const json* fs = get(fl, "status"); fs && !target.status() && !statusImmune(target, fs->get<std::string>(), &user)) inflictStatus(target, fs->get<std::string>(), &user);
      if (const json* fv = get(fl, "volatile")) addVolatile(user, target, fv->get<std::string>(), std::nullopt);
    }
    if (landed > 0 && !subbed && !target.fainted() && target.status() && !truthy(get(user.hooks(), "suppressSecondaries"))) if (const json* cs = get(&move.raw, "curesTargetStatus"); cs && jsonHas(cs, *target.status())) {
      msg(*target.status() == "slp" ? target.name() + " woke up!" : target.name() + " was cured of its status!");
      target.setStatus(std::nullopt);
    }
    if (landed > 0 && truthy(get(&move.raw, "stealsTargetItem")) && !subbed && !user.fainted() && !target.fainted() && !user.item) stealItem(user, target);
    const bool takeable = landed > 0 && !subbed && !user.fainted() && !target.fainted() && itemRemovable(target) && !truthy(get(target.hooks(), "stickyHold"));
    const json* tHeld = takeable ? heldOf(target) : nullptr;
    const json* burns = get(&move.raw, "burnsTargetItem");
    if (tHeld && truthy(get(tHeld, "berry")) && truthy(get(&move.raw, "eatsTargetBerry"))) {
      const Id id = *target.item;
      msg(user.name() + " stole and ate " + target.name() + "'s " + itemName(id) + "!");
      target.item.reset();
      user.ateBerry = true;
      applyBerry(user, id);
    } else if (tHeld && burns && ((truthy(get(tHeld, "berry")) && truthy(get(burns, "berries"))) || (truthy(get(tHeld, "typeGem")) && truthy(get(burns, "gems"))))) {
      msg(target.name() + "'s " + itemName(target.item) + " was burned up!");
      target.item.reset();
    }
    if (landed > 0 && !isSplash) applyEffects(user, restMove ? *restMove : move, subbed ? std::vector<BattleCreature*>{} : std::vector<BattleCreature*>{&target}, onceDone, totalDealt);
  };

  for (auto* t : targets) hitTarget(*t, 1, false);
  if (const json* cs = get(&move.raw, "commandedStats"); anyLanded && cs && user.commandedBy && !user.fainted()) boost(user, *cs);
  if (anyLanded && activeCombo && activeCombo->user == &user) {
    Side& side = activeCombo->side == "user" ? ownSide(user) : foeSide(user);
    const json* def = data.sideConditions.find(activeCombo->condition);
    if (def && !side.conditions.has(activeCombo->condition)) {
      side.conditions.set(activeCombo->condition, static_cast<int>(num(get(def, "defaultTurns"), 0)));
      std::string who = "the";
      for (auto* x : side.active) if (x && !x->fainted()) { who = x->name(); break; }
      const json* sm = get(def, "startMessage");
      std::string text = sm && sm->is_string() ? sm->get<std::string>() : std::string("{cond} surrounds {name}'s team!");
      msg(replaceAll(replaceAll(text, "{name}", who), "{cond}", str(get(def, "name"))));
    }
  }

  // Doubles splash: single-target hits also strike the target's ally at reduced power
  const json* splash = get(get(user.hooks(), "onModifyDamage"), "doublesSplash");
  if (splash && format == "doubles" && (move.target == "normal" || move.target == "any") && !targets.empty()) {
    BattleCreature* first = targets[0];
    BattleCreature* partner = nullptr;
    for (auto* x : ownSide(*first).active) if (x && x != first && !x->fainted() && x != &user) { partner = x; break; }
    if (partner) { msg("The blast splashed onto " + partner->name() + "!"); hitTarget(*partner, num(get(splash, "powerMultiplier"), 1), true); }
  }

  if (user.terastallized && *user.terastallized == "Stellar" && anyLanded && !truthy(get(get(&user.species().raw, "tera"), "unlimitedStellar"))) user.stellarBoosted.insert(type);
  if (anyLanded) fieldTrigger->used = true;
  if (get(&move.raw, "stockpilePower")) releaseStockpile(user);
  if ((truthy(get(&move.raw, "flingsItem")) || truthy(get(&move.raw, "naturalGift"))) && user.item) { user.lastConsumed = user.item; user.itemUsedTurn = turn; user.item.reset(); }
  moveLanded = anyLanded;
  if (const json* ut = get(&move.raw, "usesUpType"); ut && anyLanded && !user.fainted()) {
    if (!user.terastallized) {  // a Terastallized creature's types can't change
      std::vector<std::string> left;
      for (const auto& t : user.ownTypes()) if (t != type) left.push_back(t);
      if (truthy(get(ut, "untilTurnEnd")) && !user.typeRestore) user.typeRestore = BattleCreature::TypeRestore{user.typeOverride, user.addedType};
      user.setTypes(left.empty() ? std::vector<std::string>{"???"} : left);
    }
    msg(replaceAll(str(get(ut, "message")), "{name}", user.name()));
  }
  if (get(&move.raw, "consecutivePower")) { if (anyLanded) user.moveStreak = BattleCreature::Streak{move.id, streakBefore + 1}; else user.moveStreak.reset(); }
  if (move.userFaints == "ifHit" && anyLanded) faintSelf(user);
  // a miss, an immunity or a Protect: the user crashes down
  if (move.crashOnMiss > 0 && !anyLanded && !user.fainted() && !jsonHas(get(&move.raw, "crashExemptAbilities"), user.ability)
      && !(truthy(get(&move.raw, "crashSparedByProtect")) && protectStopped)) {
    msg(truthy(get(&move.raw, "crashMessage")) ? replaceAll(str(get(&move.raw, "crashMessage")), "{name}", user.name()) : user.name() + " kept going and crashed!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * move.crashOnMiss * num(get(get(&move.raw, "crashMultiplierFor"), user.ability), 1))), DamageOpts{true});
  }
  if (const json* dd = get(user.hooks(), "drainsDamage"); dd && totalDealt > 0 && !user.fainted() && user.hp() < user.maxHp()) {
    heal(user, std::max(1.0, jsRound(totalDealt * num(get(dd, "fraction"), 0))));
    if (truthy(get(dd, "message"))) msg(replaceAll(str(get(dd, "message")), "{name}", user.name()));
  }
  bool koSkip = false;
  if (anyKo) for (const auto& p : fieldParts()) if (truthy(get(p.mods, "noRechargeOnKo"))) koSkip = true;
  if (move.recharge && totalDealt > 0 && !user.fainted() && !koSkip) user.volatiles.set("recharge", -1);
  if (const json* lt = get(&move.raw, "lockTurns"); lt && !user.fainted()) {
    auto say = [&](const char* key) { if (const json* m = get(lt, key)) msg(replaceAll(m->get<std::string>(), "{name}", user.name())); };
    if (!anyLanded) user.locked.reset();
    else if (!continuing) {
      const int turns = static_cast<int>(num(get(lt, "turns"), 1));
      if (turns > 1) user.locked = BattleCreature::Locked{move.id, "rampage", turns - 1, a.target, "", 1};
      say("startMessage");
    } else if (user.locked) {
      user.locked->hits = (user.locked->hits ? user.locked->hits : 1) + 1;
      if (--user.locked->turns <= 0) { user.locked.reset(); say("endMessage"); } else say("continueMessage");
    }
    if (truthy(get(lt, "blocksSleep")) && user.locked) wakeForUproar();
  }
  if (move.rampage && !user.fainted()) {
    if (!anyLanded) user.locked.reset();  // a miss or a blocked hit ends the rampage without confusion
    else {
      int left = 0;
      if (!continuing) { const json* rt = get(&move.raw, "rampageTurns"); left = (rt ? rt->get<int>() : randInt(rng, 2, 3)) - 1; }
      else if (user.locked) left = user.locked->turns - 1;
      if (left > 0) user.locked = BattleCreature::Locked{move.id, "rampage", left, a.target, ""};
      else if (!continuing || user.locked) {
        user.locked.reset();  // worn out: confused (the volatile's own message says so)
        if (!truthy(get(&move.raw, "rampageNoConfusion")) && !user.volatiles.has("confusion")) addVolatile(user, user, "confusion", std::nullopt);
      }
    }
  }

  // Held item recoil (life-orb style)
  const json* held = heldOf(user);
  if (truthy(get(held, "recoilPercent")) && totalDealt > 0 && !user.fainted())
    applyDamage(user, jsFloor(user.maxHp() * num(get(held, "recoilPercent"), 0)), {true, nullptr});
  const double hd = num(get(heldOf(user), "healOnDamagePercent"), 0);
  if (hd != 0 && totalDealt > 0 && !user.fainted() && user.hp() < user.maxHp()) {
    healMI(user, std::max(1.0, jsFloor(totalDealt * hd)));
    msg(user.name() + " restored a little HP using its " + itemName(user.item) + "!");
  }
  if (anyLanded) afterMoveItem(user, move);
  for (const auto& p : pendingEjects) if (p.by == &user) selfSwitch.reset();
  finishSelfSwitch(user, a, move);
}

bool Battle::typeImmune(const json* im, const BattleCreature& target, const MoveDef& move, const std::string& moveType) const {
  return jsonHas(get(im, "types"), moveType) && !(truthy(get(im, "airborne")) && (move.hitsAirborne || forcedGrounded(target)));
}

bool Battle::abilityImmune(BattleCreature& target, const MoveDef& move, const std::string& moveType, const BattleCreature* user) {
  const json* im = get(defHooks(user, target), "onImmunity");
  if (!im) return false;
  bool blocked = false;
  if (auto fl = get(im, "flags")) for (auto& f : *fl) if (move.hasFlag(f.get<std::string>())) blocked = true;
  if (typeImmune(im, target, move, moveType)) blocked = true;
  if (truthy(get(im, "statusMoves")) && move.category == "status" && user && user != &target) blocked = true;
  if (truthy(get(im, "onlySuperEffective")) && move.category != "status" && moveType != "???" && effectiveness(moveType, target, user, &move) <= 1) blocked = true;
  if (truthy(get(im, "allyMoves")) && move.category != "status" && user && user != &target && user->side == target.side) blocked = true;
  if (!blocked) return false;
  const json* abDef = data.abilities.find(target.ability);
  msg("[" + (abDef ? str(get(abDef, "name"), "undefined") : std::string("undefined")) + "] It doesn't affect " + target.name() + "...");
  if (auto s = get(im, "stats")) boost(target, *s);
  return true;
}

bool Battle::wouldAffect(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const std::string& moveType) const {
  if (jsonHas(get(get(target.boss, "immunities"), "moves"), move.id)) return false;
  if (const json* im = get(defHooks(&user, target), "onImmunity")) {
    if (auto fl = get(im, "flags")) for (auto& f : *fl) if (move.hasFlag(f.get<std::string>())) return false;
    if (typeImmune(im, target, move, moveType)) return false;
    if (truthy(get(im, "statusMoves")) && move.category == "status" && &user != &target) return false;
    if (truthy(get(im, "onlySuperEffective")) && move.category != "status" && moveType != "???" && effectiveness(moveType, target, &user, &move) <= 1) return false;
    if (truthy(get(im, "allyMoves")) && move.category != "status" && &user != &target && user.side == target.side) return false;
  }
  if (const json* fi = get(data.typechart, "flagImmunities"))
    for (const auto& f : move.flags)
      if (const json* ts = get(fi, f)) for (auto& t : *ts) if (target.hasType(t.get<std::string>())) return false;
  if (move.category == "status" && move.hasFlag("checkImmunity") && effectiveness(moveType, target, &user) == 0) return false;
  return true;
}

bool Battle::flagImmune(BattleCreature& target, const MoveDef& move) {
  const json* fi = get(data.typechart, "flagImmunities");
  const json* hi = get(heldOf(target), "flagImmunities");
  bool hit = false;
  for (const auto& f : move.flags) {
    if (const json* ts = get(fi, f)) for (auto& t : *ts) if (target.hasType(t.get<std::string>())) hit = true;
    if (jsonHas(hi, f)) hit = true;
    for (const auto& p : fieldParts()) if (const json* cf = get(p.mods, "conditionalFlagImmunities")) for (auto& r : *cf) {
      const json* ir = get(r, "ifRaised");
      const bool on = (ir && ir->is_string() && target.boosts[boostIndex(ir->get<std::string>())] > 0) || (truthy(get(r, "ifSubstitute")) && target.substituteHp > 0);
      if (on && jsonHas(get(r, "flags"), f)) hit = true;
    }
    if (hit) break;
  }
  if (!hit) return false;
  msg("It doesn't affect " + target.name() + "...");
  return true;
}

bool Battle::statusMoveTypeImmune(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& moveType) {
  if (!move.hasFlag("checkImmunity") || effectiveness(moveType, target, &user) != 0) return false;
  msg("It doesn't affect " + target.name() + "...");
  return true;
}

void Battle::applyStatusMove(BattleCreature& user, const MoveDef& move, std::vector<BattleCreature*> targets, const std::string& moveType, bool bounced) {
  static const char* const NEEDS[] = {"normal", "any", "allAdjacentFoes", "allAdjacent", "ally"};
  bool needsTarget = inList(NEEDS, 5, move.target);
  if (needsTarget && targets.empty()) { msg("But it failed!"); return; }
  auto reflects = [&](BattleCreature* t) {
    return !bounced && t != &user && t->side != user.side && !t->fainted() && move.hasFlag("reflectable")
        && (truthy(get(defHooks(&user, *t), "reflectsStatusMoves")) || hasVolatileWith(*t, "reflectsStatusMoves"));
  };
  // Magic Bounce names the ability; Magic Coat (a volatile) does not
  auto bounceTag = [&](BattleCreature* t) { return hasVolatileWith(*t, "reflectsStatusMoves") ? std::string() : "[" + abilityName(*t) + "] "; };
  if (move.target == "foeSide") {
    for (auto* f : foeSide(user).active) if (f && reflects(f)) {
      msg(bounceTag(f) + f->name() + " bounced the " + move.name + " back!");
      bounceBoost(*f);
      applyStatusMove(*f, move, targets, moveType, true);
      return;
    }
  }
  if (needsTarget) {
    std::vector<BattleCreature*> kept;
    for (auto* t : targets) { if (!invulnerableTo(user, *t, move)) kept.push_back(t); else msg(user.name() + "'s move missed!"); }
    targets = kept;
    kept.clear();
    for (auto* t : targets)
      if (t == &user || (!bossImmune(*t, move) && !protectedFrom(user, *t, move) && !priorityBlocked(user, *t, move, moveType)))
        kept.push_back(t);
    targets = kept;
    kept.clear();
    for (auto* t : targets) {
      if (!reflects(t)) { kept.push_back(t); continue; }
      msg(bounceTag(t) + t->name() + " bounced the " + move.name + " back!");
      bounceBoost(*t);
      applyStatusMove(*t, move, {&user}, moveType, true);
    }
    targets = kept;
    kept.clear();
    for (auto* t : targets)
      if (t == &user || (!abilityImmune(*t, move, moveType, &user) && !flagImmune(*t, move) && !statusMoveTypeImmune(user, *t, move, moveType)))
        kept.push_back(t);
    targets = kept;
    kept.clear();
    for (auto* t : targets) { if (!subBlocks(user, *t, move)) kept.push_back(t); else msg("But it failed!"); }
    targets = kept;
  }
  if (needsTarget && targets.empty()) return;
  std::vector<BattleCreature*> hit;
  if (needsTarget) { for (auto* t : targets) if (t == &user || accuracyCheck(user, *t, move.accuracy, &move)) hit.push_back(t); }
  else hit = targets;
  if (needsTarget && hit.size() < targets.size()) missItem(user);
  if (needsTarget && hit.empty()) { msg(user.name() + "'s move missed!"); return; }
  std::vector<int> once;
  applyEffects(user, move, hit, once, 0);
  bool hitOther = !needsTarget;
  for (auto* t : hit) if (t != &user) hitOther = true;
  if (!bounced && hitOther) afterMoveItem(user, move);
}

bool Battle::priorityBlocked(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& type) {
  if (target.side == user.side) return false;
  if (move.priority + priorityBonus(user, move) > 0) {
    BattleCreature* guard = nullptr;
    for (BattleCreature* x : {&target, allyOf(target)}) if (x && !x->fainted() && truthy(get(defHooks(&user, *x), "blocksPriority"))) { guard = x; break; }
    if (guard) { msg("[" + abilityName(*guard) + "] " + user.name() + " cannot use " + move.name + "!"); return true; }
  }
  if (terrain) {
    const json* td = data.terrains.find(terrain->id);
    if (truthy(get(td, "blockPriority")) && isGrounded(target) && !truthy(get(user.hooks(), "priorityIgnoresTerrain")) && move.priority + priorityBonus(user, move) > 0) {
      msg(target.name() + " is protected by the " + str(get(td, "name")) + "!");
      return true;
    }
  }
  if (move.priority + priorityBonus(user, move) > 0)
    for (const auto& p : std::vector<FieldPart>(fieldParts()))
      if (const json* ps = get(p.mods, "priorityShield"))
        if (creatureOk(target, ps)) {
          std::string m = get(ps, "message") ? str(get(ps, "message")) : std::string("{name} is protected by the {field}!");
          msg(replaceAll(replaceAll(m, "{name}", target.name()), "{field}", str(get(p.field, "name"))));
          return true;
        }
  const json* list = get(user.hooks(), "priority");
  if (!list) return false;
  for (auto& p : *list) {
    const json* bt = get(p, "blockedByTypes");
    if (!bt || !condOk(user, p) || !moveMatches(p, move, type)) continue;
    for (auto& t : *bt) if (target.hasType(t.get<std::string>())) { msg("It doesn't affect " + target.name() + "..."); return true; }
  }
  return false;
}

bool Battle::protectedFrom(BattleCreature& user, BattleCreature& target, const MoveDef& move) {
  if (!move.breaksProtect.is_null() && &target != &user) {
    bool broke = false;
    for (const auto& [v, n] : target.volatiles.snapshot()) if (get(data.volatiles.find(v), "protect")) { target.volatiles.erase(v); target.volatileSource.erase(v); broke = true; }
    if (broke) {
      const json* m = get(&move.breaksProtect, "message");
      msg(replaceAll(m ? m->get<std::string>() : std::string("It broke through {name}'s protection!"), "{name}", target.name()));
    }
    return false;
  }
  if (&target == &user || !move.hasFlag("protect")) return false;
  if (user.side != target.side) for (const auto& [id, n] : sides[target.side].conditions) {
    const json* sc = data.sideConditions.find(id);
    const json* g = get(sc, "guards");
    if (!g) continue;
    if ((truthy(get(g, "priority")) && move.priority > 0) || (truthy(get(g, "spread")) && (move.target == "allAdjacentFoes" || move.target == "allAdjacent"))
        || (truthy(get(g, "status")) && move.category == "status") || (truthy(get(g, "damaging")) && move.category != "status")) {
      msg(str(get(sc, "name")) + " protected " + target.name() + "!");
      return true;
    }
  }
  if (truthy(get(user.hooks(), "contactIgnoresProtect")) && move.hasFlag("contact")) return false;
  for (const auto& [v, n] : target.volatiles.snapshot()) {
    const json* p = get(data.volatiles.find(v), "protect");
    if (!p || (truthy(get(p, "damagingOnly")) && move.category == "status")) continue;
    protectStopped = true;
    if (const double pp = num(get(&move.raw, "piercesProtect"), 0); pp != 0 && move.category != "status") {
      protectStopped = false;
      msg(target.name() + " couldn't fully protect itself and got hurt!");
      pierceScale = pp;
      return false;
    }
    msg(target.name() + " protected itself!");
    const json* k = get(p, "contact");
    if (k && makesContact(user, move) && !user.fainted()) {
      if (truthy(get(k, "damagePercent"))) applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * num(get(k, "damagePercent"), 0))), {true, nullptr});
      if (const json* st = get(k, "status")) { std::string s = st->get<std::string>(); if (!user.fainted() && !user.status() && !statusImmune(user, s, &target)) inflictStatus(user, s, &target); }
      if (const json* bs = get(k, "stats")) if (!user.fainted()) boost(user, *bs, &target);
    }
    return true;
  }
  return false;
}

bool Battle::subBlocks(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  return &target != &user && target.substituteHp > 0 && !move.hasFlag("sound") && !move.hasFlag("bypasssub") && !truthy(get(user.hooks(), "infiltrator"));
}

double Battle::hitSubstitute(BattleCreature& target, double damage) {
  double dealt = std::min(target.substituteHp, std::max(0.0, jsFloor(damage)));
  target.substituteHp -= dealt;
  msg("The substitute took damage for " + target.name() + "!");
  if (target.substituteHp <= 0) {
    for (const auto& [v, n] : target.volatiles.snapshot()) if (get(data.volatiles.find(v), "substitute")) { target.volatiles.erase(v); target.volatileSource.erase(v); }
    target.substituteHp = 0;
    msg(target.name() + "'s substitute faded!");
  }
  return dealt;
}

std::string Battle::flagDisabledBy(const BattleCreature& c, const MoveDef& mv) const {
  for (const auto& [v, n] : c.volatiles) {
    const json* d = data.volatiles.find(v);
    if (const json* fl = get(d, "disablesFlags")) for (const auto& f : *fl) if (mv.hasFlag(f.get<std::string>())) return str(get(d, "name"));
  }
  return "";
}

bool Battle::imprisoned(const BattleCreature& c, const Id& moveId) const {
  for (const auto* f : sides[c.side == 0 ? 1 : 0].active) {
    if (!f || f->fainted() || !hasVolatileWith(*f, "imprisons")) continue;
    for (const auto& m : f->ref->moves) if (m.id == moveId) return true;
  }
  return false;
}

}  // namespace ashveil
