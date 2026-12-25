/** Abilities outside of hits: entering, leaving, weather types, copying, forms, and helpers that look abilities up. Mirrors src/battle/abilities.ts. */
#include "battle_internal.h"

namespace ashveil {

void Battle::primalCheck(const BattleCreature* leaving) {
  const json* def = weather ? data.weather.find(weather->id) : nullptr;
  if (!truthy(get(def, "primal")) || weather->turns > 0) return;  // a timed one (Tailwind's strong winds) runs out by itself
  const std::string id = weather->id;
  for (auto* c : allActive()) if (c != leaving && !c->fainted() && str(get(get(c->hooks(), "onSwitchIn"), "setWeather")) == id) return;
  msg(get(def, "endMessage") ? str(get(def, "endMessage")) : "The " + str(get(def, "name")) + " ended.");
  weather.reset();
  syncWeatherTypes();
}

const BattleCreature* Battle::allyGuardFor(const BattleCreature& t, const BattleCreature* source) const {
  if (!source || source == &t) return nullptr;
  for (auto* g : sides[t.side].active) {
    if (!g || g->fainted()) continue;
    const json* ag = get(defHooks(source, *g), "allyGuard");
    if (!ag) continue;
    const json* tys = get(ag, "types");
    if (!tys) return g;
    for (const auto& ty : *tys) if (t.hasType(ty.get<std::string>())) return g;
  }
  return nullptr;
}

void Battle::checkThreshold(BattleCreature& c, int when) {
  const json* th = get(c.hooks(), "onHpThreshold");
  if (!th || c.fainted() || c.megaEvolved) return;
  if (truthy(get(th, "atEndOfTurn")) ? !(when == 2 || (when == 1 && truthy(get(th, "onEntry")))) : when == 2) return;
  if (const json* ml = get(th, "minLevel")) if (c.ref->level < ml->get<double>()) return;
  const json* abDef = data.abilities.find(c.ability);
  std::string abName = abDef && get(abDef, "name") ? str(get(abDef, "name")) : c.ability;
  double threshold = num(get(th, "threshold"), 0);
  const json* above = get(th, "aboveForm");
  const json* below = get(th, "belowForm");
  if (c.transformed && (truthy(above) || truthy(below) || truthy(get(th, "formChange")))) return;  // a copy keeps the form it copied
  if (truthy(above) || truthy(below)) {
    // two-way: the form always tracks which side of the threshold HP is on
    bool isBelow = c.hp() <= jsFloor(c.maxHp() * threshold);
    const json* key = isBelow ? below : above;
    auto id = truthy(key) ? c.resolveForm(idOf(*key)) : std::nullopt;
    if (id && *id != c.formId) {
      c.changeForm(*id, false);
      msg("[" + abName + "] " + c.name() + " changed into " + c.species().name + "!");
    }
    return;
  }
  const json* once = get(th, "once");
  bool onceOnly = !(once && once->is_boolean() && !once->get<bool>());
  if (onceOnly && c.thresholdFired) return;
  if (c.hp() <= jsFloor(c.maxHp() * threshold)) {
    c.thresholdFired = true;
    const json* fc = get(th, "formChange");
    auto target = truthy(fc) ? c.resolveForm(idOf(*fc)) : std::nullopt;
    if (target && *target != c.formId) {
      c.settleForm(*target, false);
      msg("[" + abName + "] " + c.name() + " transformed into " + c.species().name + "!");
    }
    if (auto s = get(th, "stats")) boost(c, *s);
  }
}

void Battle::linkCommanders() {
  for (auto* c : allActive()) {
    const json* cm = get(c->hooks(), "commander");
    if (!cm || c->fainted() || c->commanding) continue;
    BattleCreature* pal = nullptr;
    for (auto* x : ownSide(*c).active)
      if (x && x != c && !x->fainted() && !x->commandedBy && !x->commanding && jsonHas(get(cm, "partnerSpecies"), x->rootId())) { pal = x; break; }
    if (!pal) continue;
    c->commanding = pal; pal->commandedBy = c;
    msg(replaceAll(replaceAll(str(get(cm, "message")), "{name}", c->name()), "{partner}", pal->name()));
    if (const json* ps = get(cm, "partnerStats")) boost(*pal, *ps);
  }
}

void Battle::runSwitchInAbility(BattleCreature& c, bool entering) {
  syncWeatherTypes();
  linkCommanders();
  if (truthy(get(c.hooks(), "neutralizesAbilities"))) msg("[" + abilityName(c) + "] A strange gas filled the area!");
  if (truthy(get(c.hooks(), "suppressesWeather")) && weather) msg("[" + abilityName(c) + "] The effects of the weather disappeared.");
  if (truthy(get(c.hooks(), "fixedAltMode"))) holdAltMode(c);
  const json* si = get(c.hooks(), "onSwitchIn");
  if (!si) return;
  if (const json* w = get(si, "when"); w && !condOk(c, *w)) return;
  if (truthy(get(si, "oncePerEntry")) && !c.entryDone.insert(c.ability).second) return;
  const json* first = get(si, "firstTime");
  if (first && !c.firstTimeDone.insert(c.ability).second) first = nullptr;
  const std::optional<json> foeStats = addStats(get(si, "foeStats"), get(first, "foeStats")), selfStats = addStats(get(si, "selfStats"), get(first, "selfStats"));
  auto turns = optInt(get(si, "turns"));
  if (truthy(get(si, "clearWeather")) && weather) { msg(replaceAll(str(get(si, "clearWeather")), "{name}", c.name())); weather.reset(); syncWeatherTypes(); }
  if (truthy(get(si, "setWeather"))) setWeather(idOf(*get(si, "setWeather")), turns, &c);
  if (truthy(get(si, "setTerrain"))) setTerrain(idOf(*get(si, "setTerrain")), turns, &c);
  if (truthy(get(si, "setPseudo"))) {
    const json* ar = get(si, "allowRefresh");
    setPseudo(idOf(*get(si, "setPseudo")), turns, false, ar ? ar->get<bool>() : true);
  }
  if (const json* fs = foeStats ? &*foeStats : nullptr) for (auto* f : foeSide(c).active) {
    if (!f || f->fainted()) continue;
    if (const json* rev = get(defHooks(&c, *f), "intimidateReversed")) {
      bool lowers = false;
      for (auto& [k, v] : fs->items()) if (v.get<double>() < 0) lowers = true;
      if (lowers) { msg("[" + abilityName(*f) + "] " + f->name() + " stood its ground!"); boost(*f, *rev); continue; }
    }
    const json& fh = defHooks(&c, *f);
    json fsx = *fs;
    const bool intimidates = num(get(fs, "atk"), 0) < 0;
    if (intimidates && truthy(get(&fh, "intimidateImmune"))) {
      msg("[" + abilityName(*f) + "] " + f->name() + "'s Attack was not lowered!");
      fsx.erase("atk");
    }
    const int atk0 = f->boosts[boostIndex("atk")];
    if (!fsx.empty()) boost(*f, fsx, &c);
    if (const json* oi = get(&fh, "onIntimidated")) if (intimidates && f->boosts[boostIndex("atk")] < atk0 && !f->fainted()) boost(*f, *oi);
    const json* orb = get(heldOf(*f), "onIntimidatedStats");
    bool lowers = false;
    for (auto& [k, v] : fs->items()) if (v.get<double>() < 0) lowers = true;
    if (orb && lowers) {
      msg(f->name() + " used its " + itemName(f->item) + "!");
      f->item.reset();
      boost(*f, *orb);
    }
  }
  if (const json* m = get(si, "message"); truthy(m)) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", c.name()), "{ability}", abilityName(c)));
  if (const json* ss = selfStats ? &*selfStats : nullptr) {
    boostMessages = get(si, "selfStatsMessages");
    boostMessagesFor = &c;
    try { boost(c, *ss); } catch (...) { boostMessages = nullptr; boostMessagesFor = nullptr; throw; }
    boostMessages = nullptr;
    boostMessagesFor = nullptr;
  }
  if (truthy(get(si, "clearScreens"))) {
    bool any = false;
    for (auto& s : sides) for (const auto& [id, t] : s.conditions.snapshot()) if (get(data.sideConditions.find(id), "damageReduction")) { s.conditions.erase(id); any = true; }
    if (any) msg("[" + abilityName(c) + "] All screens on the field were cleansed!");
  }
  if (const json* ah = get(si, "allyHealPercent")) {
    BattleCreature* al = allyOf(c);
    if (al && al->hp() < al->maxHp()) { heal(*al, jsFloor(al->maxHp() * ah->get<double>())); msg(al->name() + " drank down all the matcha that " + c.name() + " made!"); }
  }
  if (truthy(get(si, "anticipation"))) {
    bool danger = false;
    for (auto* f : foeSide(c).active) if (f && !f->fainted()) for (const auto& ms : f->ref->moves) {
      if (!data.moves.has(ms.id)) continue;
      const MoveDef& m = data.getMove(ms.id);
      const json* fd = get(&m.raw, "fixedDamage");
      if (m.category != "status" && (str(get(fd, "kind")) == "ohko" || effectiveness(m.type, c) > 1)) danger = true;
    }
    if (danger) msg("[" + abilityName(c) + "] " + c.name() + " shuddered!");
  }
  if (truthy(get(si, "forewarn"))) {
    std::vector<std::pair<const MoveDef*, BattleCreature*>> best;
    double top = -1;
    for (auto* f : foeSide(c).active) if (f && !f->fainted()) for (const auto& ms : f->ref->moves) {
      if (!data.moves.has(ms.id)) continue;
      const MoveDef& m = data.getMove(ms.id);
      const std::string kind = str(get(get(&m.raw, "fixedDamage"), "kind"));
      double pw = kind == "ohko" ? 150 : kind == "counter" ? 120 : m.category == "status" ? 0 : (m.power ? m.power : 80);
      if (pw > top) { top = pw; best.clear(); best.emplace_back(&m, f); } else if (pw == top) best.emplace_back(&m, f);
    }
    if (!best.empty()) {
      auto pick = best.size() == 1 ? best[0] : best[randInt(rng, 0, static_cast<int>(best.size()) - 1)];
      msg("[" + abilityName(c) + "] " + c.name() + " was alerted to " + pick.second->name() + "'s " + pick.first->name + "!");
    }
  }
  if (truthy(get(si, "clearAllyBoosts"))) for (auto* pal : ownSide(c).active) {
    if (!pal || pal == &c || pal->fainted()) continue;
    bool any = false;
    for (int v : pal->boosts) if (v != 0) any = true;
    if (!any) continue;
    for (int& v : pal->boosts) v = 0;
    msg("[" + abilityName(c) + "] " + pal->name() + "'s stat changes were removed!");
  }
  if (const json* av = get(si, "allyVolatile")) {
    BattleCreature* pal = allyOf(c);
    const std::string vv = str(get(av, "volatile"));
    const json* aa = get(av, "allyAbilities");
    if (pal && !pal->fainted() && !pal->volatiles.has(vv) && (!aa || jsonHas(aa, pal->ability))) {
      if (const json* m = get(av, "message")) msg(replaceAll(m->get<std::string>(), "{name}", c.name()));
      addVolatile(c, *pal, vv, std::nullopt);
    }
  }
  if (truthy(get(si, "copyAllyBoosts"))) {
    BattleCreature* pal = allyOf(c);
    if (pal && !pal->fainted()) copyBoostVolatiles(*pal, c);
    bool any = false;
    if (pal && !pal->fainted()) for (int v : pal->boosts) if (v != 0) any = true;
    if (any) { c.boosts = pal->boosts; msg("[" + abilityName(c) + "] " + c.name() + " copied " + pal->name() + "'s stat changes!"); }
  }
  if (truthy(get(si, "frisk"))) for (auto* f : foeSide(c).active) if (f && !f->fainted() && f->item) msg("[" + abilityName(c) + "] " + c.name() + " frisked " + f->name() + " and found its " + itemName(f->item) + "!");
  if (truthy(get(si, "friskSteals")) && !c.item) for (auto* f : foeSide(c).active) if (f && !f->fainted() && f->item && !c.item) stealItem(c, *f);
  if (const json* sv = get(si, "selfVolatile")) if (!c.volatiles.has(sv->get<std::string>())) addVolatile(c, c, sv->get<std::string>(), std::nullopt);
  if (truthy(get(si, "setRandomType"))) setRandomType(c);
  if (const json* st = get(si, "setType"); st && st->is_string() && !c.terastallized && !(c.types().size() == 1 && c.types()[0] == st->get<std::string>())) {
    c.setTypes(std::vector<std::string>{st->get<std::string>()});
    msg("[" + abilityName(c) + "] " + c.name() + " became the " + st->get<std::string>() + " type!");
  }
  if (truthy(get(si, "download"))) {
    double def = 0, spd = 0; bool any = false;
    for (auto* f : foeSide(c).active) if (f && !f->fainted()) { any = true; def += stat(*f, DEF); spd += stat(*f, SPD); }
    const json* dl = get(si, "download");
    const int n = dl->is_object() ? static_cast<int>(num(get(dl, "stages"), 1)) : 1;
    const bool both = dl->is_object() && truthy(get(dl, "both"));
    if (any) boost(c, both ? json{{"atk", n}, {"spa", n}} : def < spd ? json{{"atk", n}} : json{{"spa", n}});
  }
  // only on really coming in, and only the foe straight across (Imposter)
  if (truthy(get(si, "transform")) && entering) {
    const auto& own = ownSide(c).active;
    const size_t slot = static_cast<size_t>(std::find(own.begin(), own.end(), &c) - own.begin());
    const auto& foes = foeSide(c).active;
    BattleCreature* foe = slot < foes.size() ? foes[slot] : nullptr;
    if (foe) transformInto(c, *foe, "[" + abilityName(c) + "] ");
  }
  if (truthy(get(si, "trace"))) traceFoe(c);
}

void Battle::traceFoe(BattleCreature& c) {
  if (truthy(get(heldOf(c), "abilityShield"))) return;
  std::vector<BattleCreature*> foes;
  for (auto* f : foeSide(c).active) if (f && !f->fainted() && data.abilities.find(f->ability) && !truthy(get(get(data.abilities.find(f->ability), "hooks"), "cantBeCopied"))) foes.push_back(f);
  if (foes.empty()) return;
  BattleCreature* foe = foes.size() == 1 ? foes[0] : foes[static_cast<size_t>(randInt(rng, 0, static_cast<int>(foes.size()) - 1))];
  msg("[" + abilityName(c) + "] " + c.name() + " traced " + foe->name() + "'s " + abilityName(*foe) + "!");
  c.ability = foe->ability;
  runSwitchInAbility(c);
}

void Battle::seekTraces() {
  for (auto* c : allActive()) if (!c->fainted() && truthy(get(get(c->hooks(), "onSwitchIn"), "trace"))) traceFoe(*c);
}

void Battle::copyBoostVolatiles(const BattleCreature& from, BattleCreature& to) {
  auto goes = [&](const std::string& v) { return truthy(get(data.volatiles.find(v), "copiedWithBoosts")); };
  for (const auto& [v, n] : to.volatiles.snapshot()) if (goes(v)) { to.volatiles.erase(v); to.volatileSource.erase(v); to.critTyped.erase(v); }
  for (const auto& [v, n] : from.volatiles) if (goes(v)) {
    const json* d = get(data.volatiles.find(v), "duration");
    to.volatiles.set(v, d && d->is_number() ? d->get<int>() : -1);
    if (from.critTyped.count(v)) to.critTyped.insert(v);
  }
}

void Battle::takeHitType(const BattleCreature& user, BattleCreature& target, const std::string& type) {
  if (!truthy(get(target.hooks(), "becomeHitType")) || target.fainted() || target.terastallized || type == "???" || type == "Stellar" || target.hasType(type) || truthy(get(user.hooks(), "suppressSecondaries"))) return;
  target.setTypes(std::vector<std::string>{type});
  msg("[" + abilityName(target) + "] " + target.name() + " became the " + type + " type!");
}

bool Battle::transformInto(BattleCreature& c, BattleCreature& t, const std::string& prefix) {
  if (&c == &t || c.transformed || t.transformed || t.substituteHp > 0 || t.fainted() || c.illusionOf || t.illusionOf) return false;
  if ((c.terastallized && *c.terastallized == "Stellar") || (get(&t.species().raw, "tera") && (c.terastallized || t.terastallized))) return false;
  const int hp = c.stats[HP];
  const Id before = c.ability;
  c.preTransformForm = c.formId;
  c.formId = t.formId;
  c.stats = t.stats;
  c.stats[HP] = hp;
  c.rawStatsChanged = true;
  c.typeOverride = t.ownTypes();
  c.addedType = t.addedType;
  c.weatherTyped = false;
  c.ability = t.ability;
  c.boosts = t.boosts;
  c.timesHit = t.timesHit;
  copyBoostVolatiles(t, c);
  c.restoreMimicked();
  c.savedMoves = c.ref->moves;
  std::vector<MoveSlot> copied;
  for (const auto& m : t.ref->moves) { const int pp = std::min(5, data.getMove(m.id).pp); copied.push_back(MoveSlot{m.id, pp, pp}); }
  c.ref->moves = copied;
  c.transformed = true;
  msg(prefix + c.name() + " transformed into " + t.species().name + "!");
  if (c.ability != before) runSwitchInAbility(c);
  return true;
}

void Battle::disguise(BattleCreature& c) {
  c.illusionOf = nullptr;
  if (!truthy(get(c.hooks(), "illusion"))) return;
  auto& party = sides[c.side].party;
  int at = -1;
  for (int i = 0; i < static_cast<int>(party.size()); ++i) if (party[i].get() == &c) at = i;
  for (int i = static_cast<int>(party.size()) - 1; i > at; --i) if (!party[i]->fainted()) {
    // a Terastallized creature can't pass for one whose Terastallizing looks different
    if (party[i]->ref != c.ref && !(c.terastallized && get(&party[i]->species().raw, "tera"))) c.illusionOf = party[i]->ref;
    break;
  }
}

void Battle::breakIllusion(BattleCreature& c) {
  if (!c.illusionOf) return;
  c.illusionOf = nullptr;
  msg("[" + abilityName(c) + "] " + c.name() + "'s illusion wore off!");
}

void Battle::syncWeatherTypes() {
  for (auto* c : allActive()) {
    if (c->fainted() || c->terastallized) continue;
    const json* wt = get(c->hooks(), "weatherTypes");
    const json* want = wt && activeWeather() ? get(wt, activeWeather()->id) : nullptr;
    if (!want) if (const json* tt = get(c->hooks(), "terrainTypes"))
      for (auto it = tt->begin(); it != tt->end(); ++it) { json ids = json::array({it.key()}); if (terrainUp(&ids)) { want = &*it; break; } }
    json natural;
    if (!want && truthy(get(c->hooks(), "naturalFieldType"))) {
      std::string nt = naturalType();
      if (!nt.empty()) { natural = json::array({nt}); want = &natural; }
    }
    if (want) {
      std::vector<std::string> w;
      for (const auto& t : *want) w.push_back(t.get<std::string>());
      if (c->weatherTyped && c->typeOverride && *c->typeOverride == w) continue;
      c->setTypes(w); c->weatherTyped = true;
      std::string joined;
      for (size_t i = 0; i < w.size(); ++i) joined += (i ? "/" : "") + w[i];
      msg("[" + abilityName(*c) + "] " + c->name() + " transformed into the " + joined + " type!");
    } else if (c->weatherTyped) {
      c->setTypes(std::nullopt); c->weatherTyped = false;
      msg(c->name() + " returned to its original type!");
    }
  }
}

bool Battle::abilityNeutralized(const BattleCreature& c) const {
  auto raw = [&](const BattleCreature& x) -> const json& { return data.hooksOf(x.ability); };
  if (truthy(get(&raw(c), "cantBeReplaced")) || (c.item && truthy(get(fieldHeld(*c.item), "abilityShield")))) return false;
  for (const auto& sd : sides) for (auto* o : sd.active)
    if (o && o != &c && !o->fainted() && gasses(*o)) return true;
  return false;
}

bool Battle::gasses(const BattleCreature& c) const {
  const json& h = data.hooksOf(c.ability);
  return truthy(get(&h, "neutralizesAbilities")) && !(c.transformed && truthy(get(&h, "inertWhenTransformed"))) && !hasVolatileWith(c, "suppressesAbility");
}

std::vector<BattleCreature*> Battle::gasLeaving(BattleCreature& c) {
  if (!gasses(c)) return {};
  std::vector<BattleCreature*> others;
  for (auto* o : allActive()) if (o != &c && !o->fainted()) others.push_back(o);
  for (auto* o : others) if (gasses(*o)) return {};
  msg("The effects of " + c.name() + "'s " + abilityName(c) + " wore off!");
  return others;
}

void Battle::restartAbilities(std::vector<BattleCreature*> list) {
  std::vector<BattleCreature*> l;
  for (auto* x : list) if (!x->fainted() && x->isActive) l.push_back(x);
  std::stable_sort(l.begin(), l.end(), [&](BattleCreature* a, BattleCreature* b) { return speed(*b) < speed(*a); });
  for (auto* o : l) runSwitchInAbility(*o);
}

void Battle::applyEntryForms(BattleCreature& c) {
  for (int i = 0; i < 2; ++i) {
    const json* ef = i == 0 ? get(heldOf(c), "entryForm") : get(c.hooks(), "entryForm");
    if (!ef || c.megaEvolved || c.transformed) continue;
    auto id = c.resolveForm(str(get(ef, "form")));
    if (!id) continue;
    const bool changed = *id != c.formId;
    if (changed) c.settleForm(*id, truthy(get(ef, "adoptAbility")));
    if (const json* sw = get(ef, "moveSwap"))
      for (size_t i = 0; i < c.ref->moves.size(); ++i) {
        const json* to = get(sw, c.ref->moves[i].id);
        if (!to || !data.moves.has(to->get<std::string>())) continue;
        c.mimicked.push_back({i, c.ref->moves[i], true});
        c.ref->moves[i].id = to->get<std::string>();
      }
    if (const json* m = get(ef, "message"); changed && m && !c.entryFormAnnounced) { c.entryFormAnnounced = true; msg(replaceAll(m->get<std::string>(), "{name}", c.name())); }
  }
}

void Battle::gulpForm(BattleCreature& c) {
  if (!get(c.hooks(), "gulpMissile") || c.megaEvolved || c.fainted()) return;
  const json* key = c.gulpCatch ? get(&*c.gulpCatch, "form") : nullptr;
  auto id = c.gulpCatch ? (key ? c.resolveForm(key->get<std::string>()) : std::nullopt) : c.resolveForm("base");
  if (id && *id != c.formId) c.changeForm(*id, false);
}

void Battle::decoyForm(BattleCreature& c) {
  const json* dc = get(c.hooks(), "decoy");
  const json* bf = get(dc, "brokenForm");
  if (!bf || c.megaEvolved || c.fainted()) return;
  auto id = c.resolveForm(c.decoyUsed ? bf->get<std::string>() : std::string("base"));
  if (id && *id != c.formId) c.changeForm(*id, false);
}

double Battle::oozeMultiplier(const BattleCreature& c) const {
  const json* d = get(c.hooks(), "drainHurts");
  return d && d->is_number() ? d->get<double>() : 1;
}

void Battle::takeGulpCatch(BattleCreature& user, const MoveDef& move) {
  const json* g = get(user.hooks(), "gulpMissile");
  if (!g || user.gulpCatch || !jsonHas(get(g, "moves"), move.id)) return;
  const json* cs = get(g, "catches");
  if (!cs) return;
  for (const auto& x : *cs) {
    const json* mh = get(&x, "minHpPercent");
    if (mh && !(user.hp() > user.maxHp() * mh->get<double>())) continue;
    user.gulpCatch = x;
    if (const json* cm = get(&x, "catchMessage")) msg(replaceAll(cm->get<std::string>(), "{name}", user.name()));
    gulpForm(user);
    return;
  }
}

void Battle::spitGulpCatch(BattleCreature& user, BattleCreature& target) {
  if (!target.gulpCatch || user.fainted() || !user.isActive || (target.locked && !target.locked->invulnerable.empty())) return;
  const json g = *target.gulpCatch;
  target.gulpCatch.reset();
  gulpForm(target);
  double pct = num(get(&g, "damagePercent"), 0);
  if (const json* dt = get(&g, "damageType")) pct *= effectiveness(dt->get<std::string>(), user);
  if (!truthy(get(user.hooks(), "magicGuard")) && pct > 0) {
    msg("[" + abilityName(target) + "] " + user.name() + " was hurt!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * pct)), {true, nullptr});
  }
  if (user.fainted()) return;
  if (const json* st = get(&g, "stats")) boost(user, *st, &target);
  if (const json* s = get(&g, "status")) {
    std::string status = s->get<std::string>();
    if (!user.status() && statusShield(user, status, &target).empty() && !statusImmune(user, status, &target)) inflictStatus(user, status, &target);
  }
}

void Battle::moody(BattleCreature& c) {
  const int keys[] = {ATK, DEF, SPA, SPD, SPE};
  std::vector<int> ups, downs;
  for (int k : keys) if (c.boosts[k - 1] < 6) ups.push_back(k);
  int up = ups.empty() ? -1 : ups[randInt(rng, 0, static_cast<int>(ups.size()) - 1)];
  for (int k : keys) if (k != up && c.boosts[k - 1] > -6) downs.push_back(k);
  int down = downs.empty() ? -1 : downs[randInt(rng, 0, static_cast<int>(downs.size()) - 1)];
  json st = json::object();
  if (up >= 0) st[STAT_NAMES[up]] = 2;
  if (down >= 0) st[STAT_NAMES[down]] = -1;
  if (up >= 0 || down >= 0) boost(c, st);
}

// ======================================================================= generic ability hooks
std::string Battle::abilityName(const BattleCreature& c) const {
  const json* a = data.abilities.find(c.ability);
  return a && get(a, "name") ? str(get(a, "name")) : c.ability;
}

const json& Battle::defHooks(const BattleCreature* user, const BattleCreature& target) const {
  static const json EMPTY = json::object();
  return user && user != &target && (truthy(get(user->hooks(), "moldBreaker")) || abilityIgnorer == user) && !truthy(get(heldOf(target), "abilityShield")) ? EMPTY : target.hooks();
}

void Battle::switchOutAbility(BattleCreature& c) {
  const json* so = get(c.hooks(), "onSwitchOut");
  if (!so || c.fainted()) return;
  if (truthy(get(so, "healPercent")) && c.hp() < c.maxHp()) c.setHp(c.hp() + jsFloor(c.maxHp() * frac(get(so, "healPercent"))));
  if (truthy(get(so, "cureStatus")) && c.status()) c.setStatus(std::nullopt);
}

void Battle::setRandomType(BattleCreature& c, bool tagged) {
  const json* pool = get(data.typechart, "types");
  if (c.terastallized || c.fainted() || !pool || pool->empty()) { if (!tagged) msg("But it failed!"); return; }
  const std::string t = (*pool)[static_cast<size_t>(randInt(rng, 0, static_cast<int>(pool->size()) - 1))].get<std::string>();
  c.setTypes(std::vector<std::string>{t});
  msg((tagged ? "[" + abilityName(c) + "] " : std::string()) + c.name() + " became the " + t + " type!");
}

void Battle::holdAltMode(BattleCreature& c) {
  if (c.fainted() || c.terastallized) return;
  c.altMode = true;
  if (const json* amf = get(c.hooks(), "altModeForm")) {
    auto mf = c.resolveForm(amf->get<std::string>());
    if (mf && *mf != c.formId && !c.megaEvolved) c.changeForm(*mf, false);
  }
}

void Battle::bounceBoost(BattleCreature& c) {
  const json* ob = get(c.hooks(), "onBounce");
  if (!ob || hasVolatileWith(c, "reflectsStatusMoves")) return;
  if (truthy(get(ob, "message"))) msg(replaceAll(str(get(ob, "message")), "{name}", c.name()));
  if (const json* st = get(ob, "stats")) boost(c, *st);
}

}  // namespace ashveil
