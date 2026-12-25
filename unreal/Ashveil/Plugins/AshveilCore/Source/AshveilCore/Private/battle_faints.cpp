/** Losing HP, boss shields, fainting, experience and the end of the battle. Mirrors src/battle/faints.ts. */
#include "battle_internal.h"

namespace ashveil {

double Battle::applyDamage(BattleCreature& target, double amount, DamageOpts opts) {
  if (amount <= 0 || target.fainted()) return 0;
  if (opts.indirect && truthy(get(target.hooks(), "magicGuard"))) return 0;
  if (opts.source && !opts.indirect && !opts.category.empty() && opts.category != "status") {
    const json* dc = get(defHooks(opts.source, target), "decoy");
    const json* dcat = get(dc, "category");
    if (dc && !target.decoyUsed && (!truthy(dcat) || dcat->get<std::string>() == opts.category)) {
      target.decoyUsed = true;
      std::string m = str(get(dc, "message"));
      for (size_t p = m.find("{name}"); p != std::string::npos; p = m.find("{name}", p + target.name().size())) m.replace(p, 6, target.name());
      msg(m);
      decoyForm(target);
      if (truthy(get(dc, "damagePercent"))) applyDamage(target, std::max(1.0, jsFloor(target.maxHp() * num(get(dc, "damagePercent"), 0))), {true, nullptr});
      return 0;
    }
  }
  double amt = std::min(jsFloor(amount), static_cast<double>(target.hp()));
  if (opts.source && !opts.indirect && amt >= target.hp() && target.hp() == target.maxHp() && truthy(get(defHooks(opts.source, target), "sturdy"))) {
    amt = target.hp() - 1;
    const json* sm = get(defHooks(opts.source, target), "sturdyMessage");
    msg(sm ? replaceAll(sm->get<std::string>(), "{name}", target.name()) : "[" + abilityName(target) + "] " + target.name() + " endured the hit!");
  }
  if (opts.source && !opts.indirect && amt >= target.hp() && hasVolatileWith(target, "endure")) {
    amt = target.hp() - 1;
    msg(target.name() + " endured the hit!");
  }
  const json* held = target.item && heldOf(target) ? data.items.find(*target.item) : nullptr;
  if (amt >= target.hp() && target.hp() == target.maxHp() && held && truthy(get(heldOf(target), "surviveAtFullHp"))) {
    amt = target.hp() - 1;
    target.item.reset();
    msg(target.name() + " hung on using its " + str(get(held, "name")) + "!");
  }
  const double sc = held ? num(get(heldOf(target), "surviveChance"), 0) : 0;
  if (sc != 0 && opts.source && !opts.indirect && amt >= target.hp() && chance(rng, sc / 100)) {
    amt = target.hp() - 1;
    msg(target.name() + " hung on using its " + str(get(held, "name")) + "!");
  }
  if (amt > 0) {
    target.damagedThisTurn = true;
    if (opts.source && !opts.indirect) target.hitBy.insert(opts.source);
    if (opts.source && !opts.indirect && !opts.category.empty() && opts.source->side != target.side) {
      target.lastHit = BattleCreature::LastHit{amt, opts.category, opts.source};
      if (target.stored) { target.stored->damage += amt; target.stored->from = opts.source; }
      bool springs = false;
      if (!target.sprung) for (const auto& [v, n] : target.volatiles) if (const json* so = get(get(data.volatiles.find(v), "springsOnHit"), "categories")) if (jsonHas(so, opts.category)) { springs = true; break; }
      if (springs) {
        target.sprung = true;
        int at = -1;
        if (turnQueue) for (size_t i = static_cast<size_t>(turnPos + 1); i < turnQueue->size(); ++i) if ((*turnQueue)[i].c == &target) { at = static_cast<int>(i); break; }
        if (at > turnPos + 1) {
          TurnEntry entry = (*turnQueue)[static_cast<size_t>(at)];
          turnQueue->erase(turnQueue->begin() + at);
          turnQueue->insert(turnQueue->begin() + (turnPos + 1), entry);
        }
      }
    }
  }
  if (target.shields > 0) {
    const json* eff = breakEffect(target);
    double floorHp = jsRound(target.maxHp() * frac(get(eff, "threshold")));
    if (target.hp() - amt <= floorHp) {
      double removed = std::max(0.0, target.hp() - floorHp);
      breakShield(target, eff);
      return removed;
    }
  }
  int before = target.hp();
  target.setHp(target.hp() - amt);
  double dealt = before - target.hp();
  const bool struck = opts.source && !opts.indirect && opts.source != &target;
  if (struck) target.timesHit++;
  if (target.fainted()) {
    const bool takesDown = opts.source && !opts.indirect && opts.source->side != target.side && hasVolatileWith(target, "faintTakesAttacker");
    onFaint(target);
    if (takesDown && !opts.source->fainted()) { msg(target.name() + " took its attacker down with it!"); faintSelf(*opts.source); }
    if (opts.source && !opts.indirect && opts.source->side != target.side && fieldTrigger && fieldTrigger->user == opts.source && hasVolatileWith(target, "faintDrainsPp")) {
      for (auto& slot : opts.source->ref->moves) if (slot.id == fieldTrigger->move.id) {
        if (slot.pp > 0) { slot.pp = 0; msg(opts.source->name() + "'s " + fieldTrigger->move.name + " lost all its PP due to the grudge!"); }
        break;
      }
    }
    BattleCreature* src = opts.source;
    if (src && src != &target && !src->fainted())
      if (auto ko = get(src->hooks(), "onKO"); ko && !(truthy(get(ko, "once")) && src->koBoosted)) {
        if (truthy(get(ko, "once"))) src->koBoosted = true;
        if (auto st = get(ko, "stats")) boost(*src, *st);
        if (auto hs = get(ko, "highestStat")) {
          int best = ATK;
          for (int k : {DEF, SPA, SPD, SPE}) if (src->stats[k] > src->stats[best]) best = k;
          json b = json::object(); b[STAT_NAMES[best]] = hs->get<double>();
          boost(*src, b);
        }
      }
    if (src && src != &target && !src->fainted()) {
      double kb = 0;
      for (const auto& p : fieldParts()) kb += num(get(p.mods, "koBoost"), 0);
      if (kb) { json b = json::object(); b[STAT_NAMES[highestStat(target)]] = kb; boost(*src, b); }
    }
  } else {
    if (struck) for (const auto& [v, n] : target.volatiles.snapshot()) if (const json* bw = get(data.volatiles.find(v), "boostWhenHit")) boost(target, *bw);
    checkThreshold(target); checkPinchHeal(target);
    if (const json* so = get(target.hooks(), "switchOutBelow"); truthy(so)) {
      const double f = target.maxHp() * so->get<double>();
      if (struck && opts.source->side != target.side && before > f && target.hp() <= f) queueEject({&target, nullptr, opts.source, true});
    }
  }
  return dealt;
}

// ======================================================================= bosses
const json* Battle::breakEffect(const BattleCreature& c) const {
  const json* ob = get(c.boss, "onBreak");
  const json* e = get(ob, std::to_string(c.shields));
  return e ? e : get(ob, "*");
}

void Battle::breakShield(BattleCreature& c, const json* eff) {
  c.setHp(c.maxHp());
  c.shields--;
  msg(c.name() + "'s shield shattered! (" + std::to_string(c.shields) + " left)");
  if (eff) applyBossEffect(c, *eff);
  if (!c.fainted()) checkThreshold(c);
}

bool Battle::bossImmune(BattleCreature& target, const MoveDef& move) {
  if (!jsonHas(get(get(target.boss, "immunities"), "moves"), move.id)) return false;
  msg(target.name() + " resisted the attack!");
  return true;
}

void Battle::bossSideChange(Side& side, const json& ch) {
  Id id = idOf(ch.at("id"));
  const std::string whose = side.id == 0 ? "your" : "the opposing";
  if (const json* hz = data.hazards.find(id)) {
    int cur = side.hazards.ptr(id) ? *side.hazards.ptr(id) : 0;
    side.hazards.set(id, std::min(static_cast<int>(num(get(hz, "maxLayers"), 1)), cur + static_cast<int>(num(get(ch, "layers"), 1))));
    msg(str(get(hz, "name")) + " surrounded " + whose + " side!");
    return;
  }
  const json* sc = data.sideConditions.find(id);
  if (!sc) return;
  side.conditions.set(id, static_cast<int>(num(get(ch, "turns"), num(get(sc, "defaultTurns"), 0))));
  msg(str(get(sc, "name")) + " took hold on " + whose + " side!");
  if (num(get(sc, "speedMultiplier"), 1) > 1) {
    for (auto* a : side.active)
      if (a && !a->fainted()) if (auto tw = get(a->hooks(), "onAllyTailwind")) boost(*a, *get(tw, "stats"));
  }
}

void Battle::applyBossEffect(BattleCreature& c, const json& e) {
  auto foes = [&] { std::vector<BattleCreature*> v; for (auto* f : foeSide(c).active) if (f && !f->fainted()) v.push_back(f); return v; };
  auto own = [&] { std::vector<BattleCreature*> v; for (auto* f : ownSide(c).active) if (f && !f->fainted()) v.push_back(f); return v; };
  if (auto m = get(e, "message")) {
    if (truthy(m)) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", c.name()), "{1}", c.name()));
  }
  if (auto t = get(e, "terrain")) if (truthy(t)) setTerrain(idOf(*t), optInt(get(e, "terrainTurns")), nullptr, true);
  if (auto bv = get(e, "bossVolatiles"))
    for (auto& v : *bv) { std::string name = str(get(v, "volatile")); c.volatiles.erase(name); addVolatile(c, c, name, optInt(get(v, "turns"))); }
  if (auto fv = get(e, "foeVolatiles"))
    for (auto& v : *fv) for (auto* f : foes()) addVolatile(c, *f, str(get(v, "volatile")), optInt(get(v, "turns")));
  if (auto fm = get(e, "form")) if (truthy(fm)) {
    auto id = c.resolveForm(idOf(*fm));
    if (id && *id != c.formId) {
      c.settleForm(*id, true, false);  // a boss's next form keeps its HP percentage
      msg(c.name() + " transformed into " + c.species().name + "!");
    }
  }
  if (auto ab = get(e, "ability")) if (truthy(ab)) {
    c.ability = idOf(*ab);
    const json* def = data.abilities.find(c.ability);
    msg(c.name() + " gained " + (def && get(def, "name") ? str(get(def, "name")) : c.ability) + "!");
    runSwitchInAbility(c);
  }
  if (auto w = get(e, "weather")) if (truthy(w)) setWeather(idOf(*w), optInt(get(e, "weatherTurns")));
  if (truthy(get(e, "cureStatus")) && c.status()) { c.setStatus(std::nullopt); msg(c.name() + " recovered from its status!"); }
  if (const json* cv = get(e, "clearVolatiles"); truthy(cv)) {
    std::vector<std::string> list = cv->is_boolean() ? NEGATIVE_VOLATILES : strList(cv);
    bool any = false;
    for (const auto& v : list) any = c.volatiles.erase(alias(v)) || any;
    if (any) msg(c.name() + " cleared itself of negative effects!");
  }
  if (truthy(get(e, "clearStatDrops"))) {
    for (auto& b : c.boosts) if (b < 0) b = 0;
    msg(c.name() + " cleared itself of stat drops!");
  }
  if (truthy(get(e, "resetStats"))) { c.boosts.fill(0); msg(c.name() + " cleared itself of stat changes!"); }
  if (auto s = get(e, "foeStatus")) if (truthy(s)) for (auto* f : foes()) inflictStatus(*f, s->get<std::string>());
  if (auto s = get(e, "bossSideStatus")) if (truthy(s)) for (auto* f : own()) inflictStatus(*f, s->get<std::string>());
  if (auto fs = get(e, "foeSide")) for (auto& ch : *fs) bossSideChange(foeSide(c), ch);
  if (auto bs = get(e, "bossSide")) for (auto& ch : *bs) bossSideChange(ownSide(c), ch);
  if (auto p = get(e, "pseudo")) if (truthy(p)) setPseudo(idOf(*p), optInt(get(e, "pseudoTurns")), false);
  if (auto ty = get(e, "types")) {
    c.setTypes(strList(ty));
    msg(c.name() + " became " + join(*c.typeOverride, "/") + " type!");
  }
  if (auto mv = get(e, "moves")) {
    if (!c.originalMoves) c.originalMoves = c.ref->moves;
    c.ref->moves.clear();
    for (const auto& id : strList(mv)) { int pp = data.getMove(id).pp; c.ref->moves.push_back({id, pp, pp}); }
    msg(c.name() + " changed its moves!");
  }
  if (e.is_object() && e.contains("item")) {
    const json& it = e["item"];
    if (it.is_null()) c.item.reset(); else c.item = idOf(it);
    if (truthy(&it)) {
      const json* def = data.items.find(*c.item);
      msg(c.name() + " is now holding " + (def && get(def, "name") ? str(get(def, "name")) : *c.item) + "!");
    }
  }
  if (auto s = get(e, "bossStats")) boost(c, *s);
  if (auto s = get(e, "foeStats")) for (auto* f : foes()) boost(*f, *s, &c);
}

void Battle::onFaint(BattleCreature& c) {
  msg(c.name() + " fainted!");
  restartAbilities(gasLeaving(c));
  primalCheck(&c);
  freeCarried(c, true);
  c.carriedBy = nullptr;
  if (c.commandedBy) { c.commandedBy->commanding = nullptr; c.commandedBy = nullptr; }
  if (c.commanding) { c.commanding->commandedBy = nullptr; c.commanding = nullptr; }
  c.terastallized.reset();
  sides[c.side].lastFaintTurn = turn;
  c.setStatus(std::nullopt);
  for (auto* o : allActive()) if (o != &c) if (const json* af = get(o->hooks(), "onAnyFaint")) boost(*o, *get(af, "stats"));
  BattleCreature* heir = allyOf(c);
  if (heir && truthy(get(heir->hooks(), "inheritsAllyAbility")) && !truthy(get(get(data.abilities.find(c.ability), "hooks"), "cantBeCopied")) && heir->ability != c.ability) {
    heir->ability = c.ability;
    msg(heir->name() + " took over " + c.name() + "'s " + abilityName(*heir) + "!");
  }
  if (c.side == 1) awardExp(c);
}

void Battle::awardExp(BattleCreature& defeated) {
  double base = defeated.baseExp();
  long long amount = static_cast<long long>(jsFloor((base * defeated.ref->level) / 7 * (opts.wild ? 1 : 1.5)));
  const Stats evYield = evYieldOf(data, defeated.formId);
  // everyone who battled this foe gets full exp; with Exp. Share the rest of the party gets half
  for (auto& cp : sides[0].party) {
    BattleCreature* c = cp.get();
    if (c->fainted()) continue;
    long long share = defeated.facedBy.count(c->partyIndex) ? amount : opts.expShare ? amount / 2 : 0;
    if (share <= 0) continue;
    // effort values first (as in the games), from everyone who earns exp, even at the level cap
    gainEvs(data, *c->ref, evYield);
    // a transformed creature learns moves into its own set, and only its HP grows: the copied stats stay
    if (c->savedMoves) std::swap(c->ref->moves, *c->savedMoves);
    ExpResult r = gainExp(data, *c->ref, share, levelCap);
    if (c->savedMoves) std::swap(c->ref->moves, *c->savedMoves);
    if (r.levelsGained > 0) {
      if (c->transformed) c->stats[HP] = calcStats(data, *c->ref, c->preTransformForm)[HP];
      else c->stats = calcStats(data, *c->ref, c->formId);
      msg(c->name() + " grew to level " + std::to_string(c->ref->level) + "!");
    }
    for (const auto& m : r.learned) msg(c->name() + " learned " + data.getMove(m).name + "!");
    for (const auto& m : r.offered) {
      msg(c->name() + " wants to learn " + data.getMove(m).name + ", but it already knows four moves.");
      moveOffers.push_back({c->ref, m});
    }
  }
}

void Battle::faintSelf(BattleCreature& c) {
  if (c.fainted()) return;
  c.ref->hp = 0;
  onFaint(c);
}

void Battle::finish() {
  ended = true;
  for (auto& side : sides) for (auto& c : side.party) {
    c->restoreMimicked();
    // back in its own form it keeps the HP it has, up to that form's maximum
    if (c->formId != c->ref->speciesId) c->ref->hp = std::min(c->ref->hp, calcStats(data, *c->ref)[HP]);
  }
}

void Battle::checkEnd() {
  if (ended) return;
  auto allOut = [&](int s) { for (auto& c : sides[s].party) if (!c->fainted()) return false; return true; };
  auto anyOut = [&](int s) { for (auto& c : sides[s].party) if (c->fainted()) return true; return false; };
  bool out0 = allOut(0), out1 = allOut(1);
  if (out0 || out1) {
    finish();
    winner = out1 && !out0 ? 0 : out0 && !out1 ? 1 : (anyOut(1) ? 0 : 1);
    msg(*winner == 0 ? "You won the battle!" : "You were defeated...");
  }
}

}  // namespace ashveil
