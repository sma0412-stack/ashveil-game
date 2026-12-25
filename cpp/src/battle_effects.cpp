/** What moves do besides damage: every effect in the data (applyEffectsInner), stat changes, statuses and volatiles. Mirrors src/battle/effects.ts. */
#include "battle_internal.h"

namespace ashveil {

void Battle::releaseStockpile(BattleCreature& c) {
  if (!c.stockpile) return;
  c.stockpile = 0;
  for (const auto& [k, v] : c.stockpileGains) { const int i = boostIndex(k); c.boosts[i] = std::max(-6, std::min(6, c.boosts[i] - v)); }
  c.stockpileGains.clear();
  msg(c.name() + "'s stockpiled effect wore off!");
}

void Battle::contactStatusFrom(BattleCreature& user, BattleCreature& target, const MoveDef& move) {
  if (user.fainted() || user.status() || user.side == target.side || !makesContact(user, move)) return;
  for (const auto& [v, n] : target.volatiles.snapshot()) {
    const std::string cs = str(get(data.volatiles.find(v), "contactStatus"));
    if (!cs.empty() && !user.status() && !statusImmune(user, cs, &target)) inflictStatus(user, cs, &target);
  }
}

void Battle::heal(BattleCreature& c, double amount) {
  if (c.fainted() || hasVolatileWith(c, "blocksHealing")) return;
  c.setHp(c.hp() + std::max(1.0, jsFloor(amount)));
  checkThreshold(c);
}

void Battle::boost(BattleCreature& c, const json& stats, const BattleCreature* source, bool reflected) {
  if (!stats.is_object()) return;
  double mult = num(get(c.hooks(), "statChangeMultiplier"), 1);
  bool droppedByFoe = false;
  json gained = json::object();
  for (const auto& [k, val] : stats.items()) {
    int i = boostIndex(k);
    if (i < 0 || !val.is_number()) continue;
    int v = static_cast<int>(val.get<double>() * mult);
    if (v < 0 && source && source->side != c.side) {
      bool mist = false;
      for (const auto& [cid, ct] : sides[c.side].conditions) if (truthy(get(data.sideConditions.find(cid), "blocksStatDrops"))) mist = true;
      if (mist) { msg(c.name() + " is protected by the mist!"); continue; }
      if (truthy(get(heldOf(c), "blocksFoeStatDrops"))) { msg(c.name() + "'s " + itemName(c.item) + " prevents its stats from being lowered!"); continue; }
    }
    if (v < 0) if (const BattleCreature* veil = allyGuardFor(c, source)) { msg("[" + abilityName(*veil) + "] " + c.name() + "'s stats were not lowered!"); continue; }
    if (v < 0 && source && source != &c) {
      const json* p = get(defHooks(source, c), "preventStatDrops");
      if (p && ((p->is_boolean() && p->get<bool>()) || jsonHas(p, k))) { msg("[" + abilityName(c) + "] " + c.name() + "'s " + statLabel(k) + " was not lowered!"); continue; }
      if (!reflected && source->side != c.side && truthy(get(defHooks(source, c), "mirrorStats"))) {
        msg("[" + abilityName(c) + "] " + c.name() + " reflected the stat drop!");
        json r = json::object(); r[k] = val;
        boost(const_cast<BattleCreature&>(*source), r, &c, true);
        continue;
      }
    }
    int before = c.boosts[i];
    c.boosts[i] = std::max(-6, std::min(6, before + v));
    const json* custom = c.boosts[i] != before && boostMessagesFor == &c ? get(boostMessages, k) : nullptr;
    if (custom) { if (!custom->get<std::string>().empty()) msg(replaceAll(custom->get<std::string>(), "{name}", c.name())); }
    else if (c.boosts[i] != before) {
      std::string how = std::abs(v) > 2 ? " drastically" : std::abs(v) > 1 ? (v > 0 ? " sharply" : " harshly") : "";
      msg(c.name() + "'s " + statLabel(k) + " " + (v > 0 ? "rose" : "fell") + how + "!");
    } else if (v != 0) {
      msg(c.name() + "'s " + statLabel(k) + " won't go any " + (v > 0 ? "higher" : "lower") + "!");
    }
    if (c.boosts[i] < before) c.loweredTurn = turn;
    if (c.boosts[i] > before) c.raisedTurn = turn;
    if ((k == "eva" && c.boosts[i] > before) || ((k == "eva" || k == "acc") && c.boosts[i] < before)) queueStageEvent("accuracyEvasion");
    if (c.boosts[i] < before && source && source != &c) droppedByFoe = true;
    if (c.boosts[i] > before) gained[k] = num(get(&gained, k), 0) + (c.boosts[i] - before);
    if (c.boosts[i] < before && !c.fainted() && truthy(get(heldOf(c), "ejectOnStatDrop"))) queueEject({&c, nullptr, nullptr});
  }
  if (droppedByFoe && !c.fainted())
    if (auto sd = get(c.hooks(), "onStatDropped")) boost(c, (*sd)["stats"]);
  if (!copyingBoosts && !gained.empty()) for (auto* o : sides[1 - c.side].active) {
    if (!o || o->fainted() || !truthy(get(o->hooks(), "copyFoeBoosts"))) continue;
    msg("[" + abilityName(*o) + "] " + o->name() + " copied " + c.name() + "'s stat changes!");
    copyingBoosts = true;
    try { boost(*o, gained, o); } catch (...) { copyingBoosts = false; throw; }
    copyingBoosts = false;
  }
  if (!c.fainted() && truthy(get(heldOf(c), "restoresLoweredStats"))) {
    bool lowered = false;
    for (int i = 0; i < 7; i++) if (c.boosts[i] < 0) lowered = true;
    if (lowered) {
      msg(c.name() + " returned its lowered stats to normal using its " + itemName(c.item) + "!");
      consumeItem(c);
      for (int i = 0; i < 7; i++) if (c.boosts[i] < 0) c.boosts[i] = 0;
    }
  }
  if (!reflected && !gained.empty()) {
    for (auto* f : foeSide(c).active) {
      if (!f || f->fainted() || !truthy(get(heldOf(*f), "copiesFoeBoosts"))) continue;
      msg(f->name() + " used its " + itemName(f->item) + " to copy " + c.name() + "'s stat changes!");
      consumeItem(*f);
      boost(*f, gained, nullptr, true);
    }
  }
}

std::string Battle::fieldStatusShield(const BattleCreature& t, const std::string& s) const {
  for (const auto& p : fieldParts())
    if (const json* sis = get(p.mods, "statusImmunities"))
      for (auto& si : *sis) {
        const json* sts = get(si, "blocks");
        if ((jsonHas(sts, s) || (s == "tox" && jsonHas(sts, "psn"))) && creatureOk(t, &si)) {
          std::string m = get(si, "message") ? str(get(si, "message")) : std::string("{name} is protected by the {field}!");
          return replaceAll(replaceAll(m, "{name}", t.name()), "{field}", str(get(p.field, "name")));
        }
      }
  return "";
}

void Battle::applyEffects(BattleCreature& user, const MoveDef& move, const std::vector<BattleCreature*>& allTargets, std::vector<int>& once, double damageDealt) {
  struct Restore { std::string& slot; std::string prev; ~Restore() { slot = prev; } } restore{effectMoveId, effectMoveId};
  effectMoveId = move.id;
  int i = -1;
  for (const auto& e : move.onHitEffects) {
    ++i;
    const bool ifRaised = truthy(get(&e, "ifTargetRaisedThisTurn")), ifMoved = truthy(get(&e, "ifTargetMoved"));
    std::vector<BattleCreature*> targets;
    for (auto* t : allTargets) if ((!ifRaised || t->raisedTurn == turn) && (!ifMoved || t->movedThisTurn)) targets.push_back(t);
    if ((ifRaised || ifMoved) && targets.empty()) continue;
    auto done = [&] { return std::find(once.begin(), once.end(), i) != once.end(); };
    auto mark = [&] { once.push_back(i); };
    const bool secondary = move.category != "status" && e.contains("chance");
    if (secondary && truthy(get(user.hooks(), "suppressSecondaries"))) continue;
    double fieldSec = 1;
    if (secondary) for (const auto& p : fieldParts()) fieldSec *= num(get(p.mods, "secondaryChanceMultiplier"), 1);
    double sideMult = 1;
    for (const auto& [cid, n] : ownSide(user).conditions) sideMult *= num(get(data.sideConditions.find(cid), "secondaryChanceMultiplier"), 1);
    bool flinchNoAbility = false;
    if (str(get(e, "type")) == "volatile" && str(get(e, "volatile")) == "flinch")
      for (const auto& p : fieldParts()) if (truthy(get(p.mods, "flinchIgnoresAbilityChance"))) flinchNoAbility = true;
    const double chanceMult = secondary ? (flinchNoAbility ? 1 : num(get(user.hooks(), "secondaryChanceMultiplier"), 1)) * fieldSec * sideMult : 1;
    // `chance` missing = always; present = a percent roll
    auto roll = [&]() {
      if (!e.contains("chance")) return true;
      return chance(rng, std::min(100.0, num(get(e, "chance"), 0) * chanceMult) / 100);
    };
    auto shielded = [&](const BattleCreature* t) { return secondary && t != &user && (truthy(get(defHooks(&user, *t), "blockSecondaries")) || truthy(get(heldOf(*t), "blockSecondaries"))); };
    std::string type = str(get(e, "type"));
    if (const json* ut = get(e, "userTypes")) { bool any = false; for (auto& x : *ut) if (user.hasType(x.get<std::string>())) any = true; if (!any) continue; }
    if (const json* nt = get(e, "notUserTypes")) { bool any = false; for (auto& x : *nt) if (user.hasType(x.get<std::string>())) any = true; if (any) continue; }
    if (type == "stat" && num(get(e, "hpCost"), 0) > 0) {
      if (done()) continue;
      mark();
      const json& stats = e["stats"];
      const int cost = static_cast<int>(std::floor(user.maxHp() * num(get(e, "hpCost"), 0)));
      bool room = false;
      for (auto it = stats.begin(); it != stats.end(); ++it) {
        const int k = boostIndex(it.key()), n = it.value().get<int>();
        if (n > 0 ? user.boosts[k] < 6 : user.boosts[k] > -6) room = true;
      }
      if (user.hp() <= cost || !room) { msg("But it failed!"); continue; }
      user.setHp(user.hp() - cost);
      if (e.contains("message")) {
        for (auto it = stats.begin(); it != stats.end(); ++it) { const int k = boostIndex(it.key()); user.boosts[k] = std::max(-6, std::min(6, user.boosts[k] + it.value().get<int>())); }
        msg(replaceAll(str(get(e, "message")), "{name}", user.name()));
      } else boost(user, stats);
    } else if (type == "stat") {
      const json& stats = e["stats"];
      const json* dw = get(e, "doubledInWeather");
      if (dw && activeWeather() && jsonHas(dw, activeWeather()->id)) {
        if (!done()) { json st = json::object(); for (auto& [k, v] : stats.items()) st[k] = v.get<double>() * 2; boost(user, st); }
        mark();
      } else if (truthy(get(e, "ownSide"))) {
        if (done()) continue;
        mark();
        std::vector<BattleCreature*> hit;
        const json* oa = get(e, "onlyAbilities");
        for (BattleCreature* c : {&user, allyOf(user)}) if (c && !c->fainted() && (!oa || jsonHas(oa, c->ability))) hit.push_back(c);
        if (hit.empty()) { msg("But it failed!"); continue; }
        const json* am = get(e, "abilityMultiplier");
        for (auto* c : hit) {
          const double m = am && jsonHas(get(am, "abilities"), c->ability) ? num(get(am, "multiplier"), 1) : 1;
          if (m == 1) boost(*c, stats, c == &user ? nullptr : &user);
          else { json st = json::object(); for (auto& [k, v] : stats.items()) st[k] = v.get<double>() * m; boost(*c, st, c == &user ? nullptr : &user); }
        }
      } else if (const json* awt = get(e, "allWithTypes")) {
        if (done()) continue;
        mark();
        std::vector<BattleCreature*> hit;
        for (auto* c : allActive()) {
          if (c->fainted()) continue;
          bool typed = false;
          for (auto& t : *awt) if (c->hasType(t.get<std::string>())) typed = true;
          if ((truthy(get(e, "includeUser")) && c == &user) || (typed && (!truthy(get(e, "grounded")) || isGrounded(*c)))) hit.push_back(c);
        }
        if (hit.empty()) { msg("But it failed!"); continue; }
        for (auto* c : hit) boost(*c, stats, c == &user ? nullptr : &user);
      } else if (str(get(e, "target")) == "self") { if (!done() && roll()) boost(user, stats); mark(); }
      else {
        const json* its = get(e, "ifTargetStatus");
        for (auto* t : targets) {
          if (t->fainted() || shielded(t) || (its && !(t->status() && jsonHas(its, *t->status())))) continue;
          if (roll()) boost(*t, stats, &user);
        }
      }
    } else if (type == "status") {
      const json* oneOf = get(e, "statusOneOf");
      for (auto* t : targets) {
        if (t->fainted() || shielded(t) || !roll()) continue;
        const json* rs = get(e, "randomStatus");
        if (rs && randomStatusBlocked(*rs, user, *t)) continue;
        const json* only = rs ? get(rs, "onlyFor") : nullptr;
        std::string s = only && jsonHas(get(only, "abilities"), t->ability) ? str(get(only, "status"))
            : oneOf && oneOf->is_array() && !oneOf->empty()
            ? (*oneOf)[randInt(rng, 0, static_cast<int>(oneOf->size()) - 1)].get<std::string>() : str(get(e, "status"));
        if (s == "confusion") { if (!t->volatiles.has("confusion")) addVolatile(user, *t, "confusion", std::nullopt); continue; }
        // only a status move announces failure; a damaging move's added effect fails silently
        if (move.category == "status") { if (t->status()) msg("But it failed!"); else inflictStatus(*t, s, &user); }
        else if (!t->status() && !statusImmune(*t, s, &user)) inflictStatus(*t, s, &user);
      }
    } else if (type == "volatile") {
      std::vector<BattleCreature*> list = targets;
      if (truthy(get(e, "toFoe"))) {
        BattleCreature* foe = nullptr;
        for (auto* f : foeSide(user).active) if (f && !f->fainted()) { foe = f; break; }
        if (!foe) { msg("But there was no target..."); continue; }
        list = {foe};
      } else if (truthy(get(e, "toSelf"))) {
        list = {&user};
      } else if (truthy(get(e, "toAllies"))) {
        list.clear();
        for (auto* f : sides[user.side].active) if (f && !f->fainted() && f != &user) list.push_back(f);
        if (list.empty()) { msg("But it failed!"); continue; }
      }
      const std::string vname = str(get(e, "volatile"));
      const double hpCost = num(get(e, "hpCost"), 0);
      for (auto* t : list) {
        if (t->fainted() || shielded(t) || !effectConditionMet(get(e, "condition"), user, *t)) continue;
        if (t == &user && user.repeatGuard && *user.repeatGuard == vname) {
          bool allow = false;
          for (const auto& p : fieldParts()) if (truthy(get(p.mods, "allowsRepeats"))) allow = true;
          if (!allow) { msg("But it failed!"); continue; }
        }
        const bool had = t->volatiles.has(vname);
        std::optional<std::pair<double, double>> subOv;
        if (const json* sc = get(e, "substituteCost")) subOv = std::make_pair(sc->get<double>(), num(get(e, "substituteHp"), sc->get<double>()));
        if (roll()) addVolatile(user, *t, vname, optInt(get(e, "turns")), subOv);
        if (hpCost > 0 && !had && t->volatiles.has(vname) && !user.fainted()) {
          const int cost = static_cast<int>(std::floor(user.maxHp() * hpCost));
          if (cost >= user.hp()) faintSelf(user); else user.setHp(user.hp() - cost);
        }
      }
    } else if (type == "cureStatus") {
      if (done()) continue;
      mark();
      if (user.status() && (!get(e, "statuses") || jsonHas(get(e, "statuses"), *user.status()))) { user.setStatus(std::nullopt); msg(user.name() + "'s status returned to normal!"); }
      else if (!truthy(get(e, "quiet"))) msg("But it failed!");
      if (truthy(get(e, "withAllies"))) for (auto* pal : ownSide(user).active) {
        if (!pal || pal == &user || pal->fainted() || !pal->status() || (get(e, "statuses") && !jsonHas(get(e, "statuses"), *pal->status()))) continue;
        pal->setStatus(std::nullopt); msg(pal->name() + "'s status returned to normal!");
      }
    } else if (type == "transferStatus") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      const std::optional<std::string> s = user.status();
      if (!t || t->fainted() || !s || t->status() || statusImmune(*t, *s, &user)) { msg("But it failed!"); continue; }
      inflictStatus(*t, *s, &user);
      if (t->status()) { user.setStatus(std::nullopt); msg(user.name() + "'s status returned to normal!"); }
    } else if (type == "reducePp") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      MoveSlot* slot = nullptr;
      if (t && !t->fainted() && t->lastMoveId) for (auto& m : t->ref->moves) if (m.id == *t->lastMoveId) { slot = &m; break; }
      if (!slot || slot->pp <= 0) { msg("But it failed!"); continue; }
      const int n = std::min(static_cast<int>(num(get(e, "amount"), 0)), slot->pp);
      slot->pp -= n;
      msg("It reduced the PP of " + t->name() + "'s " + data.getMove(slot->id).name + " by " + std::to_string(n) + "!");
    } else if (type == "setAbility") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      auto hk = [&](const Id& id) { return get(data.abilities.find(id), "hooks"); };
      auto nm = [&](const Id& id) { const json* a = data.abilities.find(id); return a ? str(get(a, "name")) : id; };
      auto locked = [&](const BattleCreature& c) { return truthy(get(hk(c.ability), "cantBeReplaced")) || truthy(get(heldOf(c), "abilityShield")); };
      const std::string mode = e.contains("mode") ? str(get(e, "mode")) : "give";
      if (mode == "give") {
        const std::string ab = str(get(e, "ability"));
        if (ab.empty() || t->ability == ab || locked(*t)) { msg("But it failed!"); continue; }
        t->ability = ab;
        msg(t->name() + " acquired " + nm(t->ability) + "!");
        runSwitchInAbility(*t);
      } else if (mode == "giveUsers") {
        if (t->ability == user.ability || truthy(get(hk(user.ability), "cantBeCopied")) || locked(*t)) { msg("But it failed!"); continue; }
        t->ability = user.ability;
        msg(t->name() + " acquired " + nm(t->ability) + "!");
        runSwitchInAbility(*t);
      } else if (mode == "copyTargetToTeam") {
        if (truthy(get(hk(t->ability), "cantBeCopied"))) { msg("But it failed!"); continue; }
        std::vector<BattleCreature*> team;
        for (auto* c : ownSide(user).active) if (c && !c->fainted() && c->ability != t->ability && !locked(*c)) team.push_back(c);
        if (team.empty()) { msg("But it failed!"); continue; }
        for (auto* c : team) { c->ability = t->ability; msg(c->name() + " copied " + t->name() + "'s " + nm(t->ability) + "!"); }
        for (auto* c : team) runSwitchInAbility(*c);
      } else if (mode == "copyTarget") {
        if (t->ability == user.ability || truthy(get(hk(t->ability), "cantBeCopied")) || locked(user)) { msg("But it failed!"); continue; }
        user.ability = t->ability;
        msg(user.name() + " copied " + t->name() + "'s " + nm(t->ability) + "!");
        runSwitchInAbility(user);
      } else {
        if (truthy(get(hk(t->ability), "cantBeCopied")) || truthy(get(hk(user.ability), "cantBeCopied")) || locked(*t) || locked(user)) { msg("But it failed!"); continue; }
        std::swap(user.ability, t->ability);
        msg(user.name() + " swapped Abilities with its target!");
        runSwitchInAbility(user);
        runSwitchInAbility(*t);
      }
    } else if (type == "setTypes") {
      if (done()) continue;
      mark();
      const bool copyT = truthy(get(e, "copyTarget")), fromFirst = truthy(get(e, "fromFirstMove")), resist = truthy(get(e, "resistTargetLast"));
      BattleCreature* src = targets.empty() ? nullptr : targets[0];
      BattleCreature* t = copyT || fromFirst || resist ? &user : src;
      if (!t || t->fainted() || ((copyT || resist) && !src)) { if (resist) msg("But it failed!"); continue; }
      std::vector<std::string> nt;
      const std::string add = str(get(e, "addType"));
      if (copyT) {
        for (auto& x : src->bareTypes()) if (x != "???") nt.push_back(x);
        if (nt.empty() && src->addedType) nt = {"Normal"};
      }
      else if (resist) {
        std::vector<std::string> opts;
        if (src->lastMoveId && data.moves.has(*src->lastMoveId)) {
          const std::string lm = data.getMove(*src->lastMoveId).type;
          for (auto& x : data.typechart["types"]) { const std::string ty = x.get<std::string>(); if (!user.hasType(ty) && typeCell(lm, ty) < 1) opts.push_back(ty); }
        }
        if (!opts.empty()) nt = {opts[randInt(rng, 0, static_cast<int>(opts.size()) - 1)]};
      } else if (fromFirst) { if (!user.ref->moves.empty()) { const std::string ft = data.getMove(user.ref->moves[0].id).type; if (!user.hasType(ft)) nt = {ft}; } }
      else if (!add.empty()) { if (!t->hasType(add)) nt = {add}; }
      else if (const json* ts = get(e, "types")) for (auto& x : *ts) nt.push_back(x.get<std::string>());
      if (nt.empty() || t->terastallized || (truthy(get(t->hooks(), "typeFromItem")) && add.empty()) || (!copyT && nt == t->types())) { msg("But it failed!"); continue; }
      if (!add.empty()) t->addedType = add;
      else { t->setTypes(nt); if (copyT) t->addedType = src->addedType; }
      if (copyT) msg(user.name() + "'s type changed to match " + src->name() + "'s!");
      else if (!add.empty()) msg(add + " type was added to " + t->name() + "!");
      else {
        std::string joined;
        for (size_t k = 0; k < nt.size(); ++k) joined += (k ? "/" : "") + nt[k];
        msg(t->name() + " transformed into the " + joined + " type!");
      }
    } else if (type == "cureTeam") {
      if (done()) continue;
      mark();
      if (e.contains("message")) msg(str(get(e, "message")));
      for (auto& p : sides[user.side].party) if (!p->fainted() && p->status()) { p->setStatus(std::nullopt); msg(p->name() + " was cured of its status!"); }
    } else if (type == "randomStat") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? &user : targets[0];
      std::vector<int> open;
      const double amt = num(get(e, "amount"), 0);
      for (auto& x : e["stats"]) { const int k = boostIndex(x.get<std::string>()); if (amt < 0 ? t->boosts[k] > -6 : t->boosts[k] < 6) open.push_back(k); }
      if (t->fainted() || open.empty()) { if (!truthy(get(e, "quiet"))) msg("But it failed!"); continue; }
      json st = json::object();
      st[BOOST_NAMES[open[randInt(rng, 0, static_cast<int>(open.size()) - 1)]]] = num(get(e, "amount"), 0);
      boost(*t, st, &user);
    } else if (type == "swapBoosts") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      if (const json* ks = get(e, "stats")) for (auto& x : *ks) { const int k = boostIndex(x.get<std::string>()); std::swap(user.boosts[k], t->boosts[k]); }
      else std::swap(user.boosts, t->boosts);
      msg(e.contains("message") ? replaceAll(str(get(e, "message")), "{name}", user.name()) : user.name() + " switched stat changes with its target!");
    } else if (type == "copyBoosts") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      user.boosts = t->boosts;
      copyBoostVolatiles(*t, user);
      msg(user.name() + " copied " + t->name() + "'s stat changes!");
    } else if (type == "invertBoosts") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      bool any = false;
      for (int b : t->boosts) if (b != 0) any = true;
      if (!any) { msg("But it failed!"); continue; }
      for (int& b : t->boosts) b = -b;
      msg(t->name() + "'s stat changes were all reversed!");
    } else if (type == "splitStats") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      for (auto& x : e["stats"]) { const int k = statIndex(x.get<std::string>()); const int avg = (user.stats[k] + t->stats[k]) / 2; user.stats[k] = avg; t->stats[k] = avg; }
      user.rawStatsChanged = true; t->rawStatsChanged = true;
      msg(e.contains("message") ? replaceAll(str(get(e, "message")), "{name}", user.name()) : user.name() + " shared its power with the target!");
    } else if (type == "swapStats") {
      if (done()) continue;
      mark();
      if (const json* own = get(e, "own")) {
        std::swap(user.stats[statIndex((*own)[0].get<std::string>())], user.stats[statIndex((*own)[1].get<std::string>())]);
        user.rawStatsChanged = true;
      } else {
        BattleCreature* t = targets.empty() ? nullptr : targets[0];
        if (!t || t->fainted()) continue;
        if (const json* ks = get(e, "stats")) for (auto& x : *ks) { const int k = statIndex(x.get<std::string>()); std::swap(user.stats[k], t->stats[k]); }
        user.rawStatsChanged = true; t->rawStatsChanged = true;
      }
      if (e.contains("message")) msg(replaceAll(str(get(e, "message")), "{name}", user.name()));
    } else if (type == "splitHp") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      const int avg = (user.hp() + t->hp()) / 2;
      user.setHp(avg); t->setHp(avg);
      msg("The battlers shared their pain!");
    } else if (type == "healingWish") {
      if (done()) continue;
      mark();
      Side& side = sides[user.side];
      int slot = -1;
      for (int k = 0; k < static_cast<int>(side.active.size()); ++k) if (side.active[k] == &user) slot = k;
      bool bench = false;
      for (const auto& p : side.party) if (!p->fainted() && !p->isActive) bench = true;
      if (slot < 0 || !bench) { msg("But it failed!"); continue; }
      healingWishes.push_back({user.side, slot, truthy(get(e, "restorePp")), e.contains("message") ? str(get(e, "message")) : "The healing wish came true for {name}!",
                               e.contains("stats") ? e["stats"] : json()});
      faintSelf(user);
    } else if (type == "revive") {
      if (done()) continue;
      mark();
      BattleCreature* p = nullptr;
      for (const auto& m : sides[user.side].party) if (m->fainted()) { p = m.get(); break; }
      if (!p) { msg("But it failed!"); continue; }
      p->setHp(std::max(1.0, std::floor(p->maxHp() * num(get(e, "percent"), 0))));
      msg(p->name() + " was revived and is ready to fight again!");
    } else if (type == "clearHazards") {
      if (done()) continue;
      mark();
      BattleCreature* foe = nullptr;
      for (auto* t : targets) if (t->side != user.side) { foe = t; break; }
      if (!foe) for (auto* f : foeSide(user).active) if (f && !f->fainted()) { foe = f; break; }
      std::vector<std::pair<Side*, std::string>> list{{&ownSide(user), user.name()}};
      if (str(get(e, "sides")) == "both") list.push_back({&foeSide(user), foe ? foe->name() : std::string("the foe")});
      for (auto& [side, who] : list) for (const auto& [id, n] : side->hazards.snapshot()) {
        side->hazards.erase(id);
        msg("The " + str(get(data.hazards.find(id), "name"), id) + " around " + who + "'s team disappeared!");
      }
      if (foe) if (const json* cs = get(e, "conditions")) for (const auto& c : *cs) {
        const std::string id = c.get<std::string>();
        if (sides[foe->side].conditions.erase(id)) msg(foe->name() + "'s team's " + str(get(data.sideConditions.find(id), "name"), id) + " wore off!");
      }
      if (const json* vs = get(e, "volatiles")) for (const auto& vj : *vs) {
        const std::string v = vj.get<std::string>();
        if (user.volatiles.has(v)) { user.volatiles.erase(v); user.volatileSource.erase(v); msg(user.name() + " was freed from " + str(get(data.volatiles.find(v), "name"), v) + "!"); }
      }
      if (truthy(get(e, "removesSubstitutes"))) for (auto* c : allActive()) for (const auto& [v, n] : c->volatiles.snapshot()) {
        if (!get(data.volatiles.find(v), "substitute")) continue;
        c->volatiles.erase(v); c->volatileSource.erase(v); c->substituteHp = 0;
        msg(c->name() + "'s substitute faded!");
      }
      if (const json* m = get(e, "message")) msg(replaceAll(m->get<std::string>(), "{name}", user.name()));
    } else if (type == "turnOrder") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      int at = -1;
      if (t && turnQueue) for (size_t i = static_cast<size_t>(turnPos + 1); i < turnQueue->size(); ++i) if ((*turnQueue)[i].c == t) { at = static_cast<int>(i); break; }
      if (!t || !turnQueue || at < 0) { msg("But it failed!"); continue; }
      TurnEntry entry = (*turnQueue)[static_cast<size_t>(at)];
      turnQueue->erase(turnQueue->begin() + at);
      if (str(get(e, "position")) == "next") turnQueue->insert(turnQueue->begin() + (turnPos + 1), entry);
      else turnQueue->push_back(entry);
      if (const json* m = get(e, "message")) msg(replaceAll(m->get<std::string>(), "{name}", t->name()));
    } else if (type == "repeatMove") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      const std::optional<Id> id = t && !t->fainted() ? t->lastMoveId : std::nullopt;
      int idx = -1;
      if (t && id) for (size_t i = 0; i < t->ref->moves.size(); ++i) if (t->ref->moves[i].id == *id) { idx = static_cast<int>(i); break; }
      const MoveDef* mv = id ? data.moves.find(*id) : nullptr;
      if (!t || !turnQueue || !mv || idx < 0 || t->ref->moves[static_cast<size_t>(idx)].pp <= 0 || t->locked || !mv->charge.is_null() || mv->recharge
          || mv->hasFlag("failinstruct") || mv->hasFlag("charge")) { msg("But it failed!"); continue; }
      Action a;
      a.kind = Action::Move;
      for (size_t i = 0; i < sides[t->side].active.size(); ++i) if (sides[t->side].active[i] == t) a.slot = static_cast<int>(i);
      a.moveIndex = idx;
      auto prev = chosen.find(t);
      if (prev != chosen.end() && prev->second.kind == Action::Move && prev->second.moveIndex == idx) a.target = prev->second.target;
      turnQueue->insert(turnQueue->begin() + (turnPos + 1), TurnEntry{a, t, t->side, 0, 0, 0});
      msg(t->name() + " followed " + user.name() + "'s instructions!");
    } else if (type == "stockpile") {
      if (done()) continue;
      mark();
      if (user.stockpile >= static_cast<int>(num(get(e, "max"), 0))) { msg(user.name() + " can't stockpile any more!"); continue; }
      user.stockpile++;
      msg(user.name() + " stockpiled " + std::to_string(user.stockpile) + "!");
      const auto before = user.boosts;
      const json& st = e.at("stats");
      boost(user, st);
      for (auto& [k, v] : st.items()) { const int i = boostIndex(k); user.stockpileGains[k] += user.boosts[i] - before[i]; }
    } else if (type == "releaseStockpile") {
      if (done()) continue;
      mark();
      const json* ca = get(e, "curesStatusAt");
      const bool cures = ca && ca->is_number() && user.stockpile >= ca->get<double>() && user.status();
      if (const json* hs = get(e, "heals"); hs && hs->is_array() && !hs->empty()) {
        if (user.hp() >= user.maxHp() && !cures) { msg("But it failed!"); continue; }
        if (user.hp() < user.maxHp()) {
          const size_t n = std::min(static_cast<size_t>(user.stockpile), hs->size());
          healMI(user, user.maxHp() * (*hs)[n - 1].get<double>());
          msg(user.name() + " regained health!");
        }
      }
      if (cures) { user.setStatus(std::nullopt); msg(user.name() + "'s status returned to normal!"); }
      releaseStockpile(user);
    } else if (type == "eatBerries") {
      if (done()) continue;
      mark();
      std::vector<BattleCreature*> eaters;
      std::vector<BattleCreature*> pool = truthy(get(e, "ownOnly")) ? std::vector<BattleCreature*>{&user} : allActive();
      for (auto* c : pool) if (!c->fainted() && c->item && truthy(get(heldOf(*c), "berry")) && canEatBerry(*c)) eaters.push_back(c);
      if (eaters.empty()) { msg("But it failed!"); continue; }
      if (const json* m = get(e, "message")) msg(m->get<std::string>());
      for (auto* c : eaters) {
        const Id id = *c->item;
        msg(c->name() + " ate its " + itemName(id) + "!");
        consumeItem(*c);
        applyBerry(*c, id);
      }
    } else if (type == "swapPositions") {
      if (done()) continue;
      mark();
      Side& side = ownSide(user);
      int i = -1, j = -1;
      for (int k = 0; k < static_cast<int>(side.active.size()); k++) if (side.active[k] == &user) { i = k; break; }
      for (int k = 0; k < static_cast<int>(side.active.size()); k++) if (k != i && side.active[k] && !side.active[k]->fainted()) { j = k; break; }
      if (i < 0 || j < 0) { msg("But it failed!"); continue; }
      if (truthy(get(e, "stall"))) {
        if (user.protectStreak > 0 && !chance(rng, std::pow(1.0 / 3, user.protectStreak))) { user.protectStreak = 0; msg("But it failed!"); continue; }
        user.protectStreak++;
      }
      BattleCreature* ally = side.active[j];
      side.active[i] = ally; side.active[j] = &user;
      if (turnQueue) for (auto& e : *turnQueue) { if (e.c == &user) e.a.slot = j; else if (e.c == ally) e.a.slot = i; }
      msg(user.name() + " and " + ally->name() + " switched places!");
      if (const json* cs = get(e, "castle"); cs && !side.castled) {
        side.castled = true;
        msg(replaceAll(replaceAll(str(get(cs, "message")), "{name}", user.name()), "{ally}", ally->name()));
        if (const json* s1 = get(cs, "self")) boost(user, *s1);
        if (const json* s2 = get(cs, "ally")) boost(*ally, *s2, &user);
      }
    } else if (type == "transform") {
      if (done()) continue;
      mark();
      BattleCreature* t = nullptr;
      for (auto* x : targets) if (x != &user && !x->fainted()) { t = x; break; }
      if (!t || !transformInto(user, *t)) msg("But it failed!");
    } else if (type == "copyMove") {
      if (done()) continue;
      mark();
      const bool permanent = truthy(get(e, "permanent"));
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      int idx = -1;
      for (size_t i = 0; i < user.ref->moves.size(); ++i) if (user.ref->moves[i].id == move.id) { idx = static_cast<int>(i); break; }
      const MoveDef* mv = t && !t->fainted() && t->lastMoveId ? data.moves.find(*t->lastMoveId) : nullptr;
      bool known = false;
      if (mv) for (auto& x : user.ref->moves) if (x.id == mv->id) known = true;
      if (user.transformed || idx < 0 || !mv || mv->hasFlag(permanent ? "nosketch" : "failmimic") || known) { msg("But it failed!"); continue; }
      if (!permanent) user.mimicked.push_back({static_cast<size_t>(idx), user.ref->moves[static_cast<size_t>(idx)]});
      user.ref->moves[static_cast<size_t>(idx)] = MoveSlot{mv->id, mv->pp, mv->pp};
      msg(permanent ? user.name() + " sketched " + mv->name + "!" : user.name() + " learned " + mv->name + "!");
    } else if (type == "swapSides") {
      if (done()) continue;
      mark();
      std::swap(sides[0].hazards, sides[1].hazards);
      std::swap(sides[0].conditions, sides[1].conditions);
      msg(user.name() + " swapped the battle effects affecting each side of the field!");
    } else if (type == "swapItems") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      auto movable = [&](const BattleCreature& c) { return !c.item || itemRemovable(c); };
      if (!t || t->fainted() || (!user.item && !t->item) || !movable(user) || !movable(*t) || (t->item && truthy(get(t->hooks(), "stickyHold")))) { msg("But it failed!"); continue; }
      std::swap(user.item, t->item);
      msg(user.name() + " switched items with its target!");
      if (user.item) msg(user.name() + " obtained " + itemName(user.item) + ".");
      if (t->item) msg(t->name() + " obtained " + itemName(t->item) + ".");
    } else if (type == "removeItem") {
      for (auto* t : targets) {
        if (t->fainted() || !t->item || !itemRemovable(*t) || truthy(get(t->hooks(), "stickyHold"))) continue;
        msg(user.name() + " corroded " + t->name() + "'s " + itemName(t->item) + "!");
        t->item.reset();
        if (const json* so = get(e, "statsOnRemoval")) boost(*t, *so, &user);
      }
    } else if (type == "restoreItem") {
      if (done()) continue;
      mark();
      if (user.item || !user.lastConsumed) { msg("But it failed!"); continue; }
      user.item = user.lastConsumed;
      user.lastConsumed.reset();
      msg(user.name() + " found one " + itemName(user.item) + "!");
    } else if (type == "delayedHeal") {
      for (auto* t : targets) {
        int slot = -1;
        for (int k = 0; k < static_cast<int>(sides[t->side].active.size()); ++k) if (sides[t->side].active[k] == t) slot = k;
        if (t->fainted() || slot < 0 || !roll()) continue;
        bool pending = false;
        for (const auto& w : wishes) if (w.side == t->side && w.slot == slot) pending = true;
        if (pending) { msg("But it failed!"); continue; }
        wishes.push_back({t->side, slot, user.name(), static_cast<int>(std::floor(user.maxHp() * num(get(e, "percent"), 0))), static_cast<int>(num(get(e, "turns"), 0))});
      }
    } else if (type == "setHazard") {
      if (done()) continue;
      mark();
      Side& side = foeSide(user);
      Id hz = idOf(e.at("hazard"));
      const json& def = data.hazards.find(hz) ? *data.hazards.find(hz) : throw std::runtime_error("Unknown hazard " + hz);
      int max = static_cast<int>(num(get(def, "maxLayers"), 1));
      if (truthy(get(e, "bothSides"))) {
        bool added = false;
        for (Side* sd : {&foeSide(user), &ownSide(user)}) {
          int c0 = sd->hazards.ptr(hz) ? *sd->hazards.ptr(hz) : 0;
          if (c0 < max) { sd->hazards.set(hz, std::min(max, c0 + static_cast<int>(num(get(e, "layers"), 1)))); added = true; }
        }
        if (added) msg(get(e, "message") ? str(get(e, "message")) : str(get(def, "name")) + " scattered around both sides!");
        continue;
      }
      int cur = side.hazards.ptr(hz) ? *side.hazards.ptr(hz) : 0;
      if (cur >= max) { if (move.category == "status") msg(str(get(def, "name")) + " can't be stacked any higher."); continue; }
      side.hazards.set(hz, std::min(max, cur + static_cast<int>(num(get(e, "layers"), 1))));
      msg(str(get(def, "name")) + " scattered around the opposing side!");
      if (const json* sw = swallowedHazard(hz)) if (truthy(get(sw, "message"))) msg(str(get(sw, "message")));
    } else if (type == "setWeather") {
      if (done()) continue;
      mark();
      Id wid = idOf(e.at("weather"));
      if (weather && weather->id == wid) msg("But it failed!"); else setWeather(wid, optInt(get(e, "turns")), &user);
    } else if (type == "setTerrain") {
      if (done()) continue;
      mark();
      Id tid = idOf(e.at("terrain"));
      if (fieldIs(tid)) msg("But it failed!"); else setTerrain(tid, optInt(get(e, "turns")), &user);
    } else if (type == "setPseudo") {
      if (!done()) { mark(); setPseudo(idOf(e.at("pseudo")), optInt(get(e, "turns")), true, true, &user); }
    } else if (type == "setSideCondition") {
      if (done()) continue;
      mark();
      Id cid = idOf(e.at("condition"));
      const json* def = data.sideConditions.find(cid);
      if (!def) throw std::runtime_error("Unknown side condition " + cid);
      Side& side = ownSide(user);
      bool weatherOk = true;
      if (const json* rw = get(def, "requiresWeather")) {
        weatherOk = jsonHas(rw, activeWeather() ? activeWeather()->id : std::string());
        for (const auto& p : fieldParts()) if (jsonHas(get(p.mods, "waivesWeatherFor"), cid)) weatherOk = true;
      }
      if (side.conditions.has(cid) || !weatherOk) { msg("But it failed!"); continue; }
      side.conditions.set(cid, turnsFor(cid, optInt(get(e, "turns")), &user, static_cast<int>(num(get(def, "defaultTurns"), 0))));
      const json* sm = get(def, "startMessage");
      std::string text = sm && sm->is_string() ? sm->get<std::string>() : std::string("{cond} blew in behind {name}'s team!");
      msg(replaceAll(replaceAll(text, "{name}", user.name()), "{cond}", str(get(def, "name"))));
      if (num(get(def, "speedMultiplier"), 1) > 1)
        for (auto* c : side.active) if (c && !c->fainted()) if (auto tw = get(c->hooks(), "onAllyTailwind")) boost(*c, *get(tw, "stats"));
    } else if (type == "rest") {
      if (done()) continue;
      mark();
      if (user.hp() >= user.maxHp() || (user.hasStatus("slp") && !truthy(get(e, "whileAsleep"))) || statusImmune(user, "slp", &user)) { msg("But it failed!"); continue; }
      user.setStatus(std::string("slp")); user.setSleepTurns(truthy(get(user.hooks(), "earlyBird")) ? 1 : 2); user.toxicCounter = 0;
      healMI(user, user.maxHp());
      msg(user.name() + " slept and became healthy!");
    } else if (type == "clearAllBoosts") {
      if (done()) continue;
      mark();
      if (truthy(get(e, "targetOnly"))) {
        for (auto* t : targets) if (!t->fainted() && t != &user) { t->boosts.fill(0); msg(t->name() + "'s stat changes were removed!"); }
        continue;
      }
      for (auto* c : allActive()) c->boosts.fill(0);
      msg("All stat changes were eliminated!");
    } else if (type == "cureTarget") {
      if (done()) continue;
      mark();
      BattleCreature* t = nullptr;
      for (auto* x : targets) if (!x->fainted() && x != &user) { t = x; break; }
      const double hu = num(get(e, "healUser"), 0);
      auto healUser = [&] { if (hu != 0 && user.hp() < user.maxHp() && !hasVolatileWith(user, "blocksHealing")) { healMI(user, user.maxHp() * hu); msg(user.name() + " regained health!"); } };
      if (!t || !t->status() || (get(e, "statuses") && !jsonHas(get(e, "statuses"), *t->status()))) {
        if (truthy(get(e, "alwaysHealUser"))) healUser(); else if (!truthy(get(e, "quiet"))) msg("But it failed!");
        continue;
      }
      t->setStatus(std::nullopt);
      if (const json* cm = get(e, "message")) msg(replaceAll(cm->get<std::string>(), "{name}", t->name())); else msg(t->name() + " was cured of its status!");
      healUser();
      if (const json* ss = get(e, "selfStatsOnCure")) boost(user, *ss);
    } else if (type == "healByTargetStat") {
      if (done()) continue;
      mark();
      BattleCreature* t = nullptr;
      for (auto* x : targets) if (!x->fainted() && x != &user) { t = x; break; }
      if (!t) continue;
      const double amt = jsRound(stat(*t, boostIndex(str(get(e, "stat"))) + 1) * num(get(e, "multiplier"), 1) * num(get(heldOf(user), "drainMultiplier"), 1));
      if (hasVolatileWith(user, "blocksHealing")) continue;
      if (user.hp() < user.maxHp()) { healMI(user, amt); msg(user.name() + " regained health!"); }
    } else if (type == "randomType") {
      if (done()) continue;
      mark();
      setRandomType(user, false);
    } else if (type == "fieldType") {
      if (done()) continue;
      mark();
      std::string nt = naturalType();
      if (nt.empty()) nt = str(get(e, "fallback"));
      if (nt.empty() || user.terastallized || (user.types().size() == 1 && user.types()[0] == nt)) { msg("But it failed!"); continue; }
      user.setTypes(std::vector<std::string>{nt});
      msg(user.name() + " became the " + nt + " type!");
    } else if (type == "fieldTypeGuard") {
      if (done()) continue;
      mark();
      std::string gt;
      for (const auto& p : fieldParts()) if (const json* g = get(p.mods, "guardType")) gt = g->get<std::string>();
      if (gt.empty()) gt = naturalType();
      if (gt.empty() || user.fainted()) continue;
      user.typeGuard = BattleCreature::TypeGuard{gt, num(get(e, "multiplier"), 1)};
      if (const json* m = get(e, "message")) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", user.name()), "{type}", gt));
    } else if (type == "nothing") {
      if (done()) continue;
      mark();
      BattleCreature* pal = allyOf(user);
      if (truthy(get(e, "needsAlly")) && (!pal || pal->fainted())) { msg("But it failed!"); continue; }
      if (const json* m = get(e, "message")) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", user.name()), "{target}", pal ? pal->name() : std::string()));
      else msg("But nothing happened!");
    } else if (type == "giveItem") {
      for (auto* t : targets) {
        if (!user.item || t->item || t->fainted() || !itemRemovable(user) || str(get(data.items.find(*user.item), "category")) == "megaStone") { msg("But it failed!"); continue; }
        t->item = user.item; user.item.reset();
        msg(t->name() + " received " + itemName(t->item) + " from " + user.name() + "!");
      }
    } else if (type == "turnRetype") {
      if (done()) continue;
      mark();
      const std::string from = str(get(e, "from")), to = str(get(e, "to"));
      bool have = false;
      for (const auto& r : turnRetypes) if (r.turn == turn && r.from == from) have = true;
      if (!have) turnRetypes.push_back({turn, from, to});
      if (const json* m = get(e, "message")) msg(m->get<std::string>());
    } else if (type == "prizeMultiplier") {
      if (done()) continue;
      mark();
      if (user.side == 0) prizeMultiplier = std::max(prizeMultiplier, num(get(e, "multiplier"), 1));
      msg(get(e, "message") ? str(get(e, "message")) : std::string("Everyone is caught up in the happy atmosphere!"));
    } else if (type == "selfSwitch") {
      if (!done()) { mark(); selfSwitch = PendingSelfSwitch{&user, truthy(get(e, "passSubstitute")) ? 2 : truthy(get(e, "passBoosts")) ? 1 : 0, truthy(get(e, "fleesWild"))}; }
    } else if (type == "forceSwitch") {
      for (auto* t : targets) {
        if (t->fainted() || t == &user || ended) continue;
        if (t->boss || truthy(get(t->hooks(), "anchored")) || hasVolatileWith(*t, "anchored")) { if (move.category == "status") msg("But it failed!"); continue; }
        if (const json* bfs = firstFieldMod("blocksForcedSwitches")) {
          if (move.category == "status") msg(get(bfs, "message") ? replaceAll(str(get(bfs, "message")), "{name}", t->name()) : std::string("But it failed!"));
          continue;
        }
        if (opts.wild) { msg(t->name() + " was blown away!"); fled = true; finish(); return; }
        Side& sd = sides[t->side];
        std::vector<int> bench;
        for (int k = 0; k < static_cast<int>(sd.party.size()); ++k) if (!sd.party[k]->fainted() && !sd.party[k]->isActive) bench.push_back(k);
        if (bench.empty()) { if (move.category == "status") msg("But it failed!"); continue; }
        int pickIdx = bench[randInt(rng, 0, static_cast<int>(bench.size()) - 1)];
        msg(t->name() + " was dragged out!");
        int slot = -1;
        for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == t) slot = k;
        doSwitch(sd, slot, pickIdx);
      }
    } else if (type == "heal") {
      if (done()) continue;
      mark();
      double pct = num(get(e, "percent"), 0);
      if (const Weather* w = activeWeather()) {
        if (const json* wp = get(get(e, "weather"), w->id)) pct = wp->get<double>();
        else if (const json* ow = get(e, "otherWeather")) pct = ow->get<double>();
      }
      if (const json* tr = get(e, "terrain")) for (auto& [id, tp] : tr->items()) { const json one = json::array({id}); if (terrainUp(&one)) pct = tp.get<double>(); }
      std::vector<BattleCreature*> who;
      if (str(get(e, "target")) == "target") { for (auto* t : targets) if (!t->fainted()) who.push_back(t); }
      else {
        who.push_back(&user);
        if (truthy(get(e, "withAllies"))) for (auto* x : ownSide(user).active) if (x && x != &user && !x->fainted()) who.push_back(x);
      }
      for (auto* c : who) {
        if (move.category == "status" && c->hp() >= c->maxHp()) { msg(c->name() + "'s HP is full!"); continue; }
        if (hasVolatileWith(*c, "blocksHealing")) { msg("But it failed!"); continue; }
        healMI(*c, c->maxHp() * pct);
        if (c != &user) msg(c->name() + "'s HP was restored.");
      }
    } else if (type == "recoil") {
      if (done()) continue;
      bool ofMax = truthy(get(e, "percentOfMaxHp"));
      double amt = ofMax ? jsRound(user.maxHp() * num(get(e, "percentOfMaxHp"), 0))
                 : damageDealt > 0 ? jsRound(damageDealt * num(get(e, "percentOfDamage"), 0)) : 0;
      if (amt <= 0 && !ofMax) continue;
      mark();
      if ((truthy(get(user.hooks(), "magicGuard")) || truthy(get(user.hooks(), "noRecoil"))) && !ofMax) continue;
      msg(user.name() + " was damaged by recoil!");
      applyDamage(user, std::max(1.0, amt), {!ofMax, nullptr});
    } else if (type == "drain") {
      if (!done() && damageDealt > 0) {
        mark();
        double amt = jsRound(damageDealt * num(get(e, "percentOfDamage"), 0) * num(get(heldOf(user), "drainMultiplier"), 1));
        BattleCreature* ooze = nullptr;
        for (auto* t : targets) if (!ooze && truthy(get(t->hooks(), "drainHurts"))) ooze = t;
        if (ooze) { msg(user.name() + " sucked up the liquid ooze!"); applyDamage(user, jsFloor(amt * oozeMultiplier(*ooze)), {true, nullptr}); }
        else healMI(user, amt);
      }
    }
  }
}

std::string Battle::statusShield(const BattleCreature& t, const std::string& s, const BattleCreature* source) const {
  if (source && source->side != t.side) {
    for (const auto& [cid, ct] : sides[t.side].conditions) {
      const json* d = data.sideConditions.find(cid);
      if (truthy(get(d, "blocksStatus"))) return t.name() + " is protected by " + str(get(d, "name")) + "!";
    }
  }
  if (terrain) {
    const json* td = data.terrains.find(terrain->id);
    if (jsonHas(get(td, "preventStatus"), s) && isGrounded(t)) return t.name() + " is protected by the " + str(get(td, "name")) + "!";
  }
  return fieldStatusShield(t, s);
}

bool Battle::uproarActive() const {
  for (auto* c : allActive()) if (!c->fainted() && c->locked) if (const MoveDef* m = data.moves.find(c->locked->moveId)) if (truthy(get(get(&m->raw, "lockTurns"), "blocksSleep"))) return true;
  return false;
}

void Battle::wakeForUproar() {
  for (auto* c : allActive()) if (!c->fainted() && c->hasStatus("slp")) { c->setStatus(std::nullopt); msg(c->name() + " woke up in the uproar!"); }
}

bool Battle::statusImmune(const BattleCreature& t, const std::string& s, const BattleCreature* source) const {
  if (s == "slp" && uproarActive()) return true;
  if (allyGuardFor(t, source)) return true;
  for (auto* g : sides[t.side].active) if (g && !g->fainted())
    if (const json* ai = get(defHooks(source, *g), "allyStatusImmunities"))
      for (const auto& x : *ai) if (x.get<std::string>() == s || (s == "tox" && x.get<std::string>() == "psn")) return true;
  if (!statusShield(t, s, source).empty()) return true;
  if (const json* ab = get(defHooks(source, t), "statusImmunities"))
    if (jsonHas(ab, s) || (s == "tox" && jsonHas(ab, "psn"))) return true;
  if (const json* iw = get(defHooks(source, t), "statusImmunitiesWhen"))
    for (auto& w : *iw) if (condOk(t, w) && (jsonHas(get(w, "blocks"), s) || (s == "tox" && jsonHas(get(w, "blocks"), "psn")))) return true;
  if ((source && truthy(get(source->hooks(), "ignoreStatusImmunity"))) || statusTypeBypass) return false;
  const json* im = get(data.typechart, "statusImmunities");
  const json* list = get(im, s);
  if (!list && s == "tox") list = get(im, "psn");
  if (!list) return false;
  for (auto& ty : *list) if (t.hasType(ty.get<std::string>())) return true;
  return false;
}

void Battle::inflictStatus(BattleCreature& t, const std::string& s, const BattleCreature* source) {
  if (t.status() || t.fainted()) return;
  if (std::string shield = statusShield(t, s, source); !shield.empty()) { if (source) msg(shield); return; }
  if (statusImmune(t, s, source)) { if (source) msg("It doesn't affect " + t.name() + "..."); return; }
  t.setStatus(s);
  if (s == "slp") { t.setSleepTurns(randInt(rng, 1, 3)); if (truthy(get(t.hooks(), "earlyBird"))) t.setSleepTurns(t.sleepTurns() / 2); }
  if (s == "tox") t.toxicCounter = 0;
  std::string word = s == "brn" ? "burned" : s == "par" ? "paralyzed" : s == "psn" ? "poisoned" : s == "tox" ? "badly poisoned" : s == "slp" ? "asleep" : s == "frz" ? "frozen" : s == "ptr" ? "petrified" : "undefined";
  msg(t.name() + " is " + word + "!");
  if (const json* pp = source ? get(source->hooks(), "onPoisonInflicted") : nullptr) {
    const std::string vid = str(get(pp, "volatile"));
    if (source != &t && (s == "psn" || s == "tox") && currentMoveUser == source && !t.volatiles.has(vid)) addVolatile(*currentMoveUser, t, vid, std::nullopt);
  }
  if (source && source != &t && truthy(get(t.hooks(), "synchronize")) && s != "slp" && s != "frz" && !source->status() && !source->fainted()) {
    msg("[" + abilityName(t) + "] " + t.name() + " passed the status on!");
    inflictStatus(*const_cast<BattleCreature*>(source), s, &t);
  }
  const json* cure = get(heldOf(t), "curesStatus");
  if (cure && ((cure->is_boolean() && cure->get<bool>()) || (cure->is_array() && jsonHas(cure, s))) && canEatBerry(t)) {
    msg(t.name() + "'s " + itemName(t.item) + " cured its status!");
    consumeItem(t);
    t.setStatus(std::nullopt);
  }
}

bool Battle::effectConditionMet(const json* cond, const BattleCreature& user, const BattleCreature& t) const {
  const std::string &g1 = user.ref->gender, &g2 = t.ref->gender;
  if (!cond) return true;
  std::string c = cond->get<std::string>();
  if (c == "oppositeGender") return g1 != "N" && g2 != "N" && g1 != g2;
  if (c == "sameGender") return g1 != "N" && g1 == g2;
  if (c == "targetFemale") return g2 == "F";
  if (c == "targetMale") return g2 == "M";
  return false;
}

void Battle::addVolatile(BattleCreature& user, BattleCreature& t, std::string v, std::optional<int> turns, std::optional<std::pair<double, double>> subOverride) {
  v = alias(v);
  if (jsonHas(get(defHooks(&user, t), "volatileImmunities"), v)) {
    if (v != "flinch") msg("[" + abilityName(t) + "] " + t.name() + " is unaffected!");
    return;
  }
  { std::string why = fieldStatusShield(t, v); if (!why.empty()) { msg(why); return; } }
  const json* def = data.volatiles.find(v);
  if (def) {
    if (auto im = get(def, "immuneTypes")) for (auto& x : *im) if (t.hasType(x.get<std::string>())) { msg("It doesn't affect " + t.name() + "..."); return; }
    if (const json* sa = get(def, "shieldAs")) if (&t != &user) { std::string why = statusShield(t, sa->get<std::string>(), &user); if (!why.empty()) { msg(why); return; } }
    if (truthy(get(def, "needsNoStatus")) && t.status()) { msg("But it failed!"); return; }
    if (const json* ns = get(def, "needsStatus"); ns && t.status() != std::optional<std::string>(ns->get<std::string>()) && !statusWaived(v)) { msg("But it failed!"); return; }
    if (truthy(get(def, "suppressesAbility")) && (truthy(get(get(data.abilities.find(t.ability), "hooks"), "cantBeReplaced")) || truthy(get(heldOf(t), "abilityShield")))) { msg("But it failed!"); return; }
    if (truthy(get(def, "airborne")) && forcedGrounded(t)) { msg("But it failed!"); return; }
    if (get(def, "protect") || truthy(get(def, "endure"))) {
      if (t.protectStreak > 0 && !chance(rng, std::pow(1.0 / 3, t.protectStreak))) { t.protectStreak = 0; msg("But it failed!"); return; }
      t.protectStreak++;
    }
  }
  if (truthy(get(def, "onlyIfAirborne"))) {
    bool inAir = t.locked && !t.locked->invulnerable.empty() && jsonHas(get(def, "endsInvulnerable"), t.locked->invulnerable);
    if (!inAir && isGrounded(t)) return;
    if (inAir) t.locked.reset();
  }
  if (t.volatiles.has(v)) { msg(get(def, "substitute") ? t.name() + " already has a substitute!" : std::string("But it failed!")); return; }
  if (v == "infatuation") {
    const std::string &g1 = user.ref->gender, &g2 = t.ref->gender;
    if (g1 == "N" || g2 == "N" || g1 == g2) { msg("But it failed!"); return; }
  }
  std::string moveName;
  if (const json* sub = get(def, "substitute")) {
    double cost = subOverride ? std::ceil(t.maxHp() * subOverride->first) : jsFloor(t.maxHp() * num(get(sub, "costPercent"), 0));
    if (t.hp() <= cost) { msg("But it does not have enough HP left to make a substitute!"); return; }
    t.setHp(t.hp() - cost);
    t.substituteHp = subOverride ? jsFloor(t.maxHp() * subOverride->second) : cost;
  }
  if (truthy(get(def, "disablesLastMove")) || truthy(get(def, "locksLastMove"))) {
    const std::optional<Id>& last = t.lastMoveId;
    bool usable = last && *last != fallbackMove().id && std::any_of(t.ref->moves.begin(), t.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *last && m.pp > 0; });
    if (!usable) { msg("But it failed!"); return; }
    if (truthy(get(def, "disablesLastMove"))) t.disabledMove = *last; else t.encoreMove = *last;
    moveName = data.getMove(*last).name;
  }
  int n = -1;
  const json* vt = &t != &user ? get(get(heldOf(user), "volatileTurns"), v) : nullptr;
  const json* ft = nullptr;
  for (const auto& p : fieldParts()) if (const json* x = get(get(p.mods, "volatileTurns"), v)) ft = x;
  if (turns) n = *turns;
  else if (vt) n = vt->get<int>();
  else if (ft) n = ft->get<int>();
  else if (const json* d = get(def, "duration")) {
    if (d->is_array()) n = randInt(rng, (*d)[0].get<int>(), (*d)[1].get<int>());
    else if (d->is_number()) n = d->get<int>();
  }
  t.volatiles.set(v, n);
  t.critTyped.erase(v);
  if (const json* ct = get(get(def, "critStageIfTypes"), "types")) for (const auto& x : *ct) if (t.hasType(x.get<std::string>())) { t.critTyped.insert(v); break; }
  int uslot = -1;
  for (int k = 0; k < static_cast<int>(sides[user.side].active.size()); ++k) if (sides[user.side].active[k] == &user) uslot = k;
  t.volatileSource.set(v, {&user, user.side, uslot, effectMoveId});
  if (def && def->contains("startMessage")) {
    std::string sm = str(get(def, "startMessage"));
    if (!sm.empty()) msg(replaceAll(replaceAll(fmtVolatile(sm, t, *def), "{move}", moveName), "{source}", user.name()));
  } else {
    std::string text;
    if (v == "taunt") text = "fell for the taunt";
    else if (v == "torment") text = "was subjected to torment";
    else if (v == "infatuation") text = "fell in love";
    else if (v == "flinch") text = "flinched";
    else if (v == "redirect") text = "became the center of attention";
    else text = "is affected by " + v;
    if (v != "flinch") msg(t.name() + " " + text + "!");
  }
  if (&t != &user && !user.fainted() && !user.volatiles.has(v) && jsonHas(get(heldOf(t), "sharesVolatiles"), v)) {
    msg(t.name() + "'s " + itemName(t.item) + " activated!");
    addVolatile(t, user, v, std::nullopt);
  }
  if (jsonHas(get(heldOf(t), "curesVolatiles"), v) && canEatBerry(t)) {
    msg(t.name() + " used its " + itemName(t.item) + "!");
    consumeItem(t);
    endVolatile(t, v);
  }
}

// ======================================================================= data-defined volatiles
std::string Battle::fmtVolatile(const std::string& text, const BattleCreature& c, const json& def) const {
  return replaceAll(replaceAll(text, "{name}", c.name()), "{volatile}", str(get(&def, "name")));
}

bool Battle::hasVolatileWith(const BattleCreature& c, const char* key) const {
  for (const auto& [v, n] : c.volatiles) if (truthy(get(data.volatiles.find(v), key))) return true;
  return false;
}

bool Battle::isGuard(const std::string& v) const {
  const json* d = data.volatiles.find(alias(v));
  return get(d, "protect") || truthy(get(d, "endure"));
}

void Battle::endVolatile(BattleCreature& c, const std::string& v) {
  const json* def = data.volatiles.find(v);
  c.volatiles.erase(v);
  c.volatileSource.erase(v);
  if (truthy(get(def, "disablesLastMove"))) c.disabledMove.reset();
  if (truthy(get(def, "locksLastMove"))) c.encoreMove.reset();
  if (get(def, "substitute")) c.substituteHp = 0;
  if (!def || !def->contains("endMessage")) msg(c.name() + "'s " + (def ? str(get(def, "name")) : v) + " wore off.");
  else { std::string em = str(get(def, "endMessage")); if (!em.empty()) msg(fmtVolatile(em, c, *def)); }
  if (const json* es = get(def, "onEndStatus")) {
    std::string s = es->get<std::string>();
    if (!c.fainted() && !c.status() && !statusImmune(c, s, nullptr)) inflictStatus(c, s, nullptr);
  }
  if (truthy(get(def, "faintOnEnd")) && !c.fainted()) applyDamage(c, c.hp(), {false, nullptr});
}

void Battle::volatileResiduals(BattleCreature& c) {
  for (const auto& [v, n] : c.volatiles.snapshot()) {
    const json* def = data.volatiles.find(v);
    if (!def || c.fainted()) continue;
    const BattleCreature::VolatileSource* src = c.volatileSource.ptr(v);
    if (truthy(get(def, "endsWhenSourceLeaves")) && (!src || !src->c || src->c->fainted() || !src->c->isActive)) { c.volatiles.erase(v); c.volatileSource.erase(v); continue; }
    if (const json* ns = get(def, "needsStatus"); ns && c.status() != std::optional<std::string>(ns->get<std::string>()) && !statusWaived(v)) { c.volatiles.erase(v); c.volatileSource.erase(v); continue; }
    const json* r = get(def, "residual");
    json patched;
    for (const auto& p : fieldParts()) {
      const json* o = get(get(p.mods, "volatileResiduals"), v);
      if (!o) continue;
      bool except = false;
      if (const json* et = get(o, "exceptTypes")) for (const auto& t : *et) if (c.hasType(t.get<std::string>())) except = true;
      if (except) continue;
      if (const json* ms = get(o, "moves")) {
        bool hit = false;
        if (src && !src->move.empty()) for (const auto& m : *ms) if (m.get<std::string>() == src->move) hit = true;
        if (!hit) continue;
      }
      patched = r ? *r : json::object();
      for (auto it = o->begin(); it != o->end(); ++it) patched[it.key()] = it.value();
      r = &patched;
    }
    if (const json* rs = r && get(r, "stats") ? get(r, "stats") : get(def, "residualStats")) boost(c, *rs, src && src->c && src->c != &c ? src->c : nullptr);
    if (!r || c.fainted()) continue;
    if (const double rsd = num(get(r, "randomStatDrop"), 0); rsd != 0) {
      static const char* keys[] = {"atk", "def", "spa", "spd", "spe", "acc", "eva"};
      std::vector<std::string> open;
      for (int k = 0; k < 7; ++k) if (c.boosts[k] > -6) open.push_back(keys[k]);
      if (!open.empty()) { json st = json::object(); st[open[randInt(rng, 0, static_cast<int>(open.size()) - 1)]] = -rsd; boost(c, st, src && src->c && src->c != &c ? src->c : nullptr); }
      if (c.fainted()) continue;
    }
    if (truthy(get(r, "damagePercent"))) {
      if (const json* m = get(r, "message")) msg(fmtVolatile(m->get<std::string>(), c, *def));
      const json* vd = src && src->c && src->c != &c ? get(get(heldOf(*src->c), "volatileDamage"), v) : nullptr;
      double pct = vd ? vd->get<double>() : num(get(r, "damagePercent"), 0);
      if (const json* tm = get(r, "typeMultiplier")) {
        bool has = false;
        for (const auto& t : *get(tm, "types")) if (c.hasType(t.get<std::string>())) has = true;
        if (has) pct *= num(get(tm, "multiplier"), 1);
      }
      double dealt = applyDamage(c, std::max(1.0, jsFloor(c.maxHp() * pct)), {true, nullptr});
      BattleCreature* healer = nullptr;
      if (truthy(get(r, "drainToSource")) && src && src->slot >= 0 && src->slot < static_cast<int>(sides[src->side].active.size())) healer = sides[src->side].active[src->slot];
      if (healer && !healer->fainted() && dealt > 0) {
        if (truthy(get(c.hooks(), "drainHurts"))) { msg(healer->name() + " sucked up the liquid ooze!"); applyDamage(*healer, jsFloor(dealt * oozeMultiplier(c)), {true, nullptr}); }
        else healMI(*healer, jsRound(dealt * num(get(r, "drainHealMultiplier"), 1) * (truthy(get(r, "rootBoosted")) ? num(get(heldOf(*healer), "drainMultiplier"), 1) : 1)));
      }
    }
    if (truthy(get(r, "healPercent")) && c.hp() < c.maxHp()) {
      const double rm = truthy(get(r, "rootBoosted")) ? num(get(heldOf(c), "drainMultiplier"), 1) : 1;
      healMI(c, rm == 1 ? c.maxHp() * num(get(r, "healPercent"), 0) : jsRound(jsFloor(c.maxHp() * num(get(r, "healPercent"), 0)) * rm));
      if (const json* m = get(r, "message")) msg(fmtVolatile(m->get<std::string>(), c, *def));
    }
  }
}

bool Battle::randomStatusBlocked(const json& r, const BattleCreature& user, const BattleCreature& t) const {
  if (const json* ts = get(&r, "immuneTypes")) {
    bool has = false;
    for (auto& ty : *ts) if (t.hasType(ty.get<std::string>())) has = true;
    if (has && !jsonHas(get(&r, "immuneTypesIgnoredBy"), user.ability)) return true;
  }
  if (const json* ab = get(&r, "immuneAbilities")) if (&defHooks(&user, t) == &t.hooks() && jsonHas(ab, t.ability)) return true;
  if (t.item) if (jsonHas(get(&r, "immuneItems"), *t.item)) return true;
  return false;
}

void Battle::healMI(BattleCreature& c, double amount) {
  double m = 1;
  for (const auto& p : fieldParts()) m *= num(get(p.mods, "moveItemHealMultiplier"), 1);
  heal(c, m == 1 ? amount : amount * m);
}

}  // namespace ashveil
