/** Weather, terrains and field effects: what is up, what it changes, and how it changes itself. Mirrors src/battle/fields.ts. */
#include "battle_internal.h"

namespace ashveil {

Battle::Terrain Battle::newTerrainState(const Id& id, int turns) const {
  const json* def = data.terrains.find(id);
  const json* phases = get(def, "phases");
  if (phases && phases->is_array() && !phases->empty()) {
    const int n = static_cast<int>(phases->size());
    const int i = std::max(0, std::min(n - 1, static_cast<int>(num(get(def, "startStage"), 0))));
    return Terrain{id, turns, i, optInt(get((*phases)[i], "turns")), {}};
  }
  return Terrain{id, turns, std::nullopt, std::nullopt, {}};
}

void Battle::noteMatchups() {
  for (auto* c : sides[0].active) {
    if (!c || c->fainted()) continue;
    for (auto* f : sides[1].active) if (f && !f->fainted()) f->facedBy.insert(c->partyIndex);
  }
}

int Battle::turnsFor(const Id& id, std::optional<int> turns, const BattleCreature* source, int def) const {
  if (turns) return *turns;
  if (source) if (const json* ext = get(get(heldOf(*source), "extendsTurns"), id)) return static_cast<int>(ext->get<double>());
  return def;
}

void Battle::setWeather(const Id& wanted, std::optional<int> turns, const BattleCreature* source) {
  Id id = wanted;
  for (const auto& p : fieldParts()) if (const json* r = get(get(p.mods, "weatherReplacements"), id); r && r->is_string()) id = r->get<std::string>();
  const json* def = data.weather.find(id);
  if (!def) return;
  const json* cur = weather ? data.weather.find(weather->id) : nullptr;
  if (truthy(get(cur, "primal")) && !truthy(get(def, "primal"))) { msg(get(cur, "blockMessage") ? str(get(cur, "blockMessage")) : "But it failed!"); return; }
  if (truthy(get(cur, "primal")) && weather->id == id) return;
  if (weatherBlocked(id)) {
    const json* bm = firstFieldMod("blockedWeatherMessage");
    msg(bm ? bm->get<std::string>() : "The " + str(get(def, "name")) + " couldn't start here!");
    return;
  }
  std::optional<int> fieldTurns;
  for (const auto& p : fieldParts()) if (const json* wt = get(get(p.mods, "weatherTurns"), id)) fieldTurns = static_cast<int>(wt->get<double>());
  int t;
  std::optional<int> rnd;
  if (turns) t = *turns;
  else if ((rnd = randomTurns("weather"))) t = *rnd;
  else if (const json* ext = source ? get(get(heldOf(*source), "extendsTurns"), id) : nullptr) t = static_cast<int>(ext->get<double>());
  else if (fieldTurns) t = *fieldTurns;
  else t = static_cast<int>(num(get(def, "defaultTurns"), 0));
  std::optional<Id> prev;
  if (weather) prev = weather->id;
  weather = Weather{id, t};
  msg(str(get(def, "name")) + " began.");
  syncWeatherTypes();
  if (prev) weatherSwapField(*prev, id);
}

void Battle::weatherSwapField(const Id& prev, const Id& now) {
  const json* rule = nullptr;
  for (auto& r : data.weatherSwapFields) {
    const json* bt = get(r, "between");
    if (!bt || !bt->is_array() || bt->size() < 2) continue;
    const json& a = (*bt)[0]; const json& b = (*bt)[1];
    if ((jsonHas(&a, prev) && jsonHas(&b, now)) || (jsonHas(&b, prev) && jsonHas(&a, now))) { rule = &r; break; }
  }
  if (!rule || !weather) return;
  const int turns = weather->turns > 0 ? weather->turns : -1;
  const Id field = str(get(rule, "field"));
  if (overlay && overlay->id == field) { overlay->turns = turns; if (truthy(get(rule, "refreshMessage"))) msg(str(get(rule, "refreshMessage"))); return; }
  if (terrain && terrain->id == field) { terrain->turns = turns; if (truthy(get(rule, "refreshMessage"))) msg(str(get(rule, "refreshMessage"))); return; }
  if (truthy(get(rule, "message"))) msg(str(get(rule, "message")));
  setTerrain(field, turns);
}

bool Battle::setTerrain(const Id& id, std::optional<int> turns, const BattleCreature* source, bool force, bool replace) {
  const json* def = data.terrains.find(id);
  if (!def) return false;
  const json* cur = terrain ? data.terrains.find(terrain->id) : nullptr;
  if (!force) for (const auto& p : fieldParts()) if (truthy(get(p.mods, "blocksFields"))) {
    const json* bm = firstFieldMod("blockedFieldMessage");
    msg(bm ? bm->get<std::string>() : "The " + (cur ? str(get(cur, "name")) : std::string("field")) + " can't be changed!");
    return false;
  }
  int dt = static_cast<int>(num(get(def, "defaultTurns"), 0));
  int t = turnsFor(id, turns, source, dt ? dt : -1);
  const std::string name = str(get(def, "name"));
  if (!replace && truthy(get(def, "overlayable")) && cur && !truthy(get(cur, "overlayable")) && terrain->id != id) {
    if (jsonHas(get(cur, "blocksOverlays"), id)) { msg(get(cur, "blockedOverlayMessage") ? str(get(cur, "blockedOverlayMessage")) : "The " + str(get(cur, "name")) + " kept the " + name + " away!"); return false; }
    int ot = t;
    std::optional<int> rnd;
    if (!turns) rnd = randomTurns("overlay");
    if (rnd) ot = *rnd;
    else if (!turns && !(source && get(get(heldOf(*source), "extendsTurns"), id))) if (const json* o = get(get(cur, "overlayTurns"), id); o && o->is_number()) ot = static_cast<int>(o->get<double>());
    overlay = Overlay{id, ot};
    msg(name + " spread across the battlefield.");
    endBlockedWeather();
    syncWeatherTypes();
    return true;
  }
  if (!replace && terrain && terrain->turns <= 0 && t > 0 && terrain->id != id) fieldLayers.push_back(*terrain);
  const std::optional<Terrain> prev = terrain;
  terrain = newTerrainState(id, t);
  if (truthy(get(def, "remembersBelow")) && prev) terrain->below = prev->id == id ? prev->below : prev->id;
  fieldChanged();
  if (overlay && (jsonHas(get(def, "blocksOverlays"), overlay->id) || truthy(get(def, "overlayable")))) overlay.reset();
  if (const json* fz = get(def, "freezesOnArrival")) for (auto& f : *fz) {
    const Id fid = f.get<std::string>();
    if (pseudo.has(fid)) pseudo.set(fid, -1);
    if (overlay && overlay->id == fid) overlay->turns = -1;
  }
  msg(name + " spread across the battlefield.");
  if (const json* ph = currentPhase()) msg(get(ph, "message") ? str(get(ph, "message")) : str(get(ph, "name")) + " began.");
  endBlockedWeather();
  syncWeatherTypes();
  return true;
}

const json* Battle::currentPhase() const {
  if (!terrain) return nullptr;
  const json* phases = get(data.terrains.find(terrain->id), "phases");
  int i = terrain->phase.value_or(-1);
  if (!phases || i < 0 || i >= static_cast<int>(phases->size())) return nullptr;
  return &(*phases)[i];
}

const std::vector<Battle::FieldPart>& Battle::fieldParts() const {
  PartsCache& c = partsCache_;
  const bool hasT = terrain.has_value(), hasO = overlay.has_value();
  const int ph = hasT ? terrain->phase.value_or(-1) : -1;
  const int sup = suppressedParts();
  if (c.valid && c.hasT == hasT && c.hasO == hasO && c.ph == ph && c.sup == sup && (!hasT || c.tId == terrain->id) && (!hasO || c.oId == overlay->id)) return c.parts;
  c.valid = true; c.hasT = hasT; c.hasO = hasO; c.ph = ph; c.sup = sup;
  c.tId = hasT ? terrain->id : Id(); c.oId = hasO ? overlay->id : Id();
  c.parts.clear();
  if (const json* def = hasT && !(sup & 1) ? data.terrains.find(terrain->id) : nullptr) {
    bool g = truthy(get(def, "groundedAttackerOnly"));
    c.parts.push_back({def, def, g, false});
    if (const json* p = currentPhase()) c.parts.push_back({p, def, g, false});
  }
  if (const json* ov = hasO && !(sup & 2) ? data.terrains.find(overlay->id) : nullptr) {
    const json* block = get(ov, "overlay");
    c.parts.push_back({block ? block : ov, ov, truthy(get(ov, "groundedAttackerOnly")), true});
  }
  c.anyAbility = c.anyItem = c.anyMove = false;
  for (const auto& p : c.parts) {
    if (get(p.mods, "abilityOverrides")) c.anyAbility = true;
    if (get(p.mods, "itemOverrides")) c.anyItem = true;
    if (get(p.mods, "moveOverrides") || get(p.mods, "movePatches")) c.anyMove = true;
  }
  return c.parts;
}

int Battle::suppressedParts() const {
  if (pseudo.empty()) return 0;
  auto off = [&](const Id* id) {
    if (!id) return false;
    if (const json* sp = get(data.terrains.find(*id), "suppressedByPseudo"))
      for (const auto& p : *sp) if (pseudo.has(p.get<std::string>())) return true;
    return false;
  };
  return (off(terrain ? &terrain->id : nullptr) ? 1 : 0) | (off(overlay ? &overlay->id : nullptr) ? 2 : 0);
}

std::string Battle::partsKey() const {
  const int s = suppressedParts();
  return (terrain ? terrain->id : std::string("undefined")) + "|" + (terrain && terrain->phase ? std::to_string(*terrain->phase) : std::string("undefined")) + "|" +
         (overlay ? overlay->id : std::string("undefined")) + (s ? "|s" + std::to_string(s) : std::string()) + (terrain && !terrain->below.empty() ? "|b" + terrain->below : std::string());
}

Battle::FieldMods Battle::fieldMods() const {
  FieldMods m;
  for (const auto& part : fieldParts()) {
    const json* p = part.mods;
    m.typeMultipliers.push_back(get(p, "typeMultipliers"));
    if (auto sm = get(p, "statModifiers")) for (auto& x : *sm) m.statModifiers.push_back(&x);
    if (auto mt = get(p, "moveTransforms")) for (auto& x : *mt) m.moveTransforms.push_back(&x);
    if (auto et = get(p, "endOfTurn")) for (auto& x : *et) m.endOfTurn.push_back(&x);
    m.accuracyMultiplier *= num(get(p, "accuracyMultiplier"), 1);
  }
  return m;
}

bool Battle::fieldIs(const json* ids) const { return (terrain && jsonHas(ids, terrain->id)) || (overlay && jsonHas(ids, overlay->id)); }

bool Battle::fieldIs(const Id& id) const { return (terrain && terrain->id == id) || (overlay && overlay->id == id); }

bool Battle::creatureOk(const BattleCreature& c, const json* f) const {
  if (!f) return true;
  auto anyType = [&](const json* ts) { for (auto& t : *ts) if (c.hasType(t.get<std::string>())) return true; return false; };
  if (const json* x = get(f, "types")) if (!anyType(x)) return false;
  if (const json* x = get(f, "notTypes")) if (anyType(x)) return false;
  if (const json* x = get(f, "grounded")) if (x->is_boolean() && isGrounded(c) != x->get<bool>()) return false;
  if (const json* x = get(f, "exemptAbilities")) if (jsonHas(x, c.ability)) return false;
  if (const json* x = get(f, "weather")) if (!activeWeather() || !jsonHas(x, activeWeather()->id)) return false;
  if (const json* x = get(f, "abilities")) if (!jsonHas(x, c.ability)) return false;
  if (const json* x = get(f, "statuses")) if (!(c.status() && jsonHas(x, *c.status()))) return false;
  if (truthy(get(f, "noStatus")) && c.status()) return false;
  if (const json* x = get(f, "hpAtMost")) if (x->is_number() && c.hp() > c.maxHp() * x->get<double>()) return false;
  if (const json* x = get(f, "volatiles")) { bool any = false; for (auto& v : *x) if (c.volatiles.has(v.get<std::string>())) any = true; if (!any) return false; }
  if (const json* x = get(f, "exemptVolatiles")) for (auto& v : *x) if (c.volatiles.has(v.get<std::string>())) return false;
  if (const json* x = get(f, "items")) if (!(c.item && jsonHas(x, *c.item))) return false;
  if (const json* x = get(f, "exemptItems")) if (c.item && jsonHas(x, *c.item)) return false;
  if (const json* x = get(f, "boosted")) if (truthy(x) && !(c.boosts[boostIndex(x->get<std::string>())] > 0)) return false;
  if (const json* x = get(f, "exemptSideAbilities")) for (const auto* a : sides[c.side].active) if (a && !a->fainted() && jsonHas(x, a->ability)) return false;
  if (const json* x = get(f, "exemptFieldAbilities")) for (const auto& sd : sides) for (const auto* a : sd.active) if (a && !a->fainted() && jsonHas(x, a->ability)) return false;
  if (const json* x = get(f, "notWeather")) if (activeWeather() && jsonHas(x, activeWeather()->id)) return false;
  if (const json* x = get(f, "fullHp")) if (x->is_boolean() && (c.hp() >= c.maxHp()) != x->get<bool>()) return false;
  if (truthy(get(f, "notInvulnerable")) && c.locked && c.locked->kind == "charge" && !c.locked->invulnerable.empty()) return false;
  return true;
}

bool Battle::fieldFilterOk(const json& f, const BattleCreature* user, const BattleCreature* target, const MoveDef& move, const std::string& type) const {
  if (const json* x = get(f, "moveIds")) if (!jsonHas(x, move.id)) return false;
  if (const json* x = get(f, "exceptMoveIds")) if (jsonHas(x, move.id)) return false;
  if (!moveMatches(f, move, type)) return false;
  if (const json* x = get(f, "notFlags")) for (auto& fl : *x) if (move.hasFlag(fl.get<std::string>())) return false;
  if (const json* x = get(f, "notTypes")) if (jsonHas(x, type)) return false;
  if (truthy(get(f, "noContact")) && move.hasFlag("contact")) return false;
  const std::string pr = str(get(f, "priority"));
  if (pr == "positive" && !(move.priority > 0)) return false;
  if (pr == "negative" && !(move.priority < 0)) return false;
  if (const json* w = get(f, "weather")) if (!(activeWeather() && jsonHas(w, activeWeather()->id))) return false;
  if (truthy(get(f, "noWeather")) && activeWeather() && !jsonHas(get(f, "noWeatherExcept"), activeWeather()->id)) return false;
  if (const json* b = get(f, "below")) if (!(terrain && !terrain->below.empty() && jsonHas(b, terrain->below))) return false;
  if (const json* nb = get(f, "notBelow")) if (terrain && !terrain->below.empty() && jsonHas(nb, terrain->below)) return false;
  if (const json* u = get(f, "user")) if (!(user && creatureOk(*user, u))) return false;
  if (const json* t = get(f, "target")) if (!(target && creatureOk(*target, t))) return false;
  return true;
}

double Battle::typeCell(const std::string& atk, const std::string& def) const {
  double e = num(get(get(get(data.typechart, "chart"), atk), def), 1);
  bool inverse = false;
  for (const auto& p : fieldParts()) {
    if (const json* v = get(get(get(p.mods, "typeChart"), atk), def)) if (v->is_number()) e = v->get<double>();
    if (truthy(get(p.mods, "inverse"))) inverse = true;
  }
  if (inverse) e = e < 1 ? 2 : e > 1 ? 0.5 : 1;
  return e;
}

std::string Battle::naturalType() const {
  const auto& parts = fieldParts();
  for (int i = static_cast<int>(parts.size()) - 1; i >= 0; i--) {
    const auto& p = parts[i];
    std::string t = str(get(p.mods, "naturalType"));
    if (t.empty() && p.isOverlay) t = str(get(p.field, "naturalType"));
    if (!t.empty()) return cycleResolve(t);
  }
  const std::string t = parts.empty() ? std::string() : str(get(parts[0].field, "naturalType"));
  return t.empty() ? t : cycleResolve(t);
}

std::string Battle::cycleResolve(const std::string& t) const {
  if (t != "cycle") return t;
  const auto& parts = fieldParts();
  for (int i = static_cast<int>(parts.size()) - 1; i >= 0; i--) {
    const json* list = get(parts[i].mods, "cycleTypes");
    if (!list && parts[i].isOverlay) list = get(parts[i].field, "cycleTypes");
    if (list && list->is_array() && !list->empty()) {
      cycleUsed = true;
      return (*list)[static_cast<size_t>(fieldCycle) % list->size()].get<std::string>();
    }
  }
  return "";
}

const json* Battle::topFieldValue(const char* key) const {
  const auto& parts = fieldParts();
  for (int i = static_cast<int>(parts.size()) - 1; i >= 0; i--) {
    const auto& p = parts[i];
    if (const json* v = get(p.mods, key)) return v;
    if (p.isOverlay) if (const json* v = get(p.field, key)) return v;
  }
  return nullptr;
}

const MoveDef& Battle::naturePowerMove(const MoveDef& move) const {
  const json* v = topFieldValue("naturePower");
  Id id = v ? v->get<std::string>() : move.naturePower;
  return fieldMove(data.getMove(data.moves.find(id) ? id : move.naturePower));
}

const MoveDef& Battle::fieldMove(const MoveDef& move) const {
  const auto& parts = fieldParts();
  bool any = false;
  if (partsCache_.anyMove) for (const auto& p : parts) {
    if (get(get(p.mods, "moveOverrides"), move.id)) any = true;
    if (const json* mp = get(p.mods, "movePatches")) for (auto& x : *mp) if (fieldFilterOk(x, nullptr, nullptr, move, move.type)) any = true;
  }
  const json* secret = move.secretPower ? topFieldValue("secretPower") : nullptr;
  if (!any && !secret) return move;
  std::string key = partsKey() + "|" + move.id + (secret ? "|secret" : "");
  auto it = fieldMoveCache_.find(key);
  if (it != fieldMoveCache_.end()) return it->second;
  json raw = move.raw;
  for (const auto& p : parts)
    if (const json* o = get(get(p.mods, "moveOverrides"), move.id))
      for (auto& [k, v] : o->items()) if (k != "message") raw[k] = v;
  for (const auto& p : parts)
    if (const json* mp = get(p.mods, "movePatches"))
      for (auto& x : *mp) {
        if (!fieldFilterOk(x, nullptr, nullptr, move, move.type)) continue;
        if (const json* pt = get(x, "patch")) for (auto& [k, v] : pt->items()) raw[k] = v;
        if (const json* ae = get(x, "addEffects")) { if (!raw["onHitEffects"].is_array()) raw["onHitEffects"] = json::array(); for (auto& e : *ae) raw["onHitEffects"].push_back(e); }
      }
  if (secret) raw["onHitEffects"] = json::array({*secret});
  return fieldMoveCache_.emplace(key, readMove(raw)).first->second;
}

void Battle::fieldChanged() {
  comboMoves.clear();
  fieldCounters.clear();
  pendingFieldChanges.clear();
}

int Battle::rollIndex(const Id& cycle, size_t n) const {
  for (const auto& p : fieldParts())
    if (const json* fx = get(p.mods, "rollFixedBy"); fx && str(get(fx, "cycle")) == cycle && overlay && overlay->id == str(get(fx, "overlay")))
      return static_cast<int>(static_cast<size_t>(num(get(fx, "index"), 0)) % n);
  auto it = fieldRolls.find(cycle);
  return static_cast<int>(static_cast<size_t>(it == fieldRolls.end() ? 0 : it->second) % n);
}

double Battle::powerModMultiplier(const json& pm) const {
  const json* cm = get(pm, "cycleMultipliers");
  if (!truthy(get(pm, "cycle")) || !cm || !cm->is_array() || cm->empty()) return num(get(pm, "multiplier"), 1);
  return (*cm)[rollIndex(str(get(pm, "cycle")), cm->size())].get<double>();
}

const json* Battle::powerModMessage(const json& pm) const {
  const json* cm = get(pm, "cycleMultipliers");
  if (!truthy(get(pm, "cycle")) || !cm || !cm->is_array() || cm->empty()) return get(pm, "message");
  const json* msgs = get(pm, "cycleMessages");
  const int i = rollIndex(str(get(pm, "cycle")), cm->size());
  if (msgs && msgs->is_array() && static_cast<size_t>(i) < msgs->size()) return &(*msgs)[i];
  return get(pm, "message");
}

bool Battle::overlayPmMuted(const FieldPart& p, const json& pm) const {
  const json* ts = get(&pm, "types");
  if (!p.isOverlay || !ts || !terrain) return false;
  const json* muted = get(get(data.terrains.find(terrain->id), "mutedOverlayTypes"), str(get(p.field, "id")));
  if (!muted) return false;
  for (auto& t : *ts) if (jsonHas(muted, t.get<std::string>())) return true;
  return false;
}

void Battle::fieldPowerMessages(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const std::string& type) {
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* pms = get(p.mods, "powerMods")) {
      bool shown = false;
      for (auto& pm : *pms)
        if (truthy(powerModMessage(pm)) && !overlayPmMuted(p, pm) && fieldFilterOk(pm, &user, &target, move, type)) {
          msg(replaceAll(replaceAll(replaceAll(str(powerModMessage(pm)), "{name}", user.name()), "{target}", target.name()), "{field}", str(get(p.field, "name"))));
          shown = true;
          break;
        }
      if (!shown)
        for (auto& pm : *pms) {
          if (!get(pm, "blockedMessage") || !truthy(get(pm, "noWeather")) || fieldFilterOk(pm, &user, &target, move, type)) continue;
          json loose = pm;
          loose["noWeather"] = false;
          if (fieldFilterOk(loose, &user, &target, move, type)) { msg(str(get(pm, "blockedMessage"))); break; }
        }
    }
}

const json* Battle::fieldHooks(const Id& id, const json* role, const BattleCreature* c) const {
  const auto& parts = fieldParts();
  const json* extra = get(role, "hooks");
  const json* ih = nullptr;
  std::string ihKey;
  if (c && c->item)
    for (size_t j = 0; j < parts.size(); ++j) {
      const auto& p = parts[j];
      const json* list = get(p.mods, "itemHooks");
      if (!list || !list->is_array()) continue;
      for (size_t i = 0; i < list->size() && !ih; ++i) {
        const json& e = (*list)[i];
        const json* sp = get(&e, "species");
        if (jsonHas(get(&e, "items"), *c->item) && (!sp || jsonHas(sp, c->rootId()))) { ih = get(&e, "hooks"); ihKey = "|" + std::to_string(j) + "#" + std::to_string(i); }
      }
      if (ih) break;
    }
  bool any = extra != nullptr || ih != nullptr;
  if (partsCache_.anyAbility)
    for (const auto& p : parts) if (const json* o = get(p.mods, "abilityOverrides")) if (o->is_object() && o->contains(id)) any = true;
  if (!any) return nullptr;
  std::string key = partsKey() + "|" + id + "|" + (extra ? str(get(role, "id")) : std::string()) + ihKey;
  auto it = fieldHooksCache_.find(key);
  if (it != fieldHooksCache_.end()) return &it->second;
  json h = data.hooksOf(id);
  for (const auto& p : parts) {
    const json* o = get(p.mods, "abilityOverrides");
    if (!o || !o->is_object() || !o->contains(id)) continue;
    const json& v = (*o)[id];
    if (v.is_null()) h = json::object();
    else for (auto& [k, x] : v.items()) h[k] = x;
  }
  if (extra && extra->is_object())
    for (auto& [k, x] : extra->items()) {
      if (x.is_array() && h.contains(k) && h[k].is_array()) for (auto& e : x) h[k].push_back(e);
      else h[k] = x;
    }
  if (ih && ih->is_object()) for (auto& [k, x] : ih->items()) h[k] = x;
  return &fieldHooksCache_.emplace(key, std::move(h)).first->second;
}

const json* Battle::fieldRoles() const {
  for (const auto& p : fieldParts())
    if (const json* r = get(p.mods, "roles")) if (r->is_array() && !r->empty()) return r;
  return nullptr;
}

bool Battle::roleMatch(const BattleCreature& c, const json& m, const std::vector<std::unique_ptr<BattleCreature>>& party) const {
  if (truthy(get(m, "lastSlot")) && c.partyIndex != static_cast<int>(party.size()) - 1) return false;
  if (truthy(get(m, "lead")) && !c.startedActive) return false;
  if (const json* a = get(m, "abilities")) if (!jsonHas(a, c.ability)) return false;
  if (const json* it = get(m, "items")) if (!c.item || !jsonHas(it, *c.item)) return false;
  if (truthy(get(m, "lowestMaxHp"))) {
    const BattleCreature* low = party[0].get();
    for (const auto& o : party) if (o->maxHp() < low->maxHp()) low = o.get();
    if (low != &c) return false;
  }
  if (const json* hs = get(m, "highestStat")) if (!jsonHas(hs, STAT_NAMES[highestStat(c)])) return false;
  return true;
}

const json* Battle::roleOf(const BattleCreature& c) const {
  if (!started) return nullptr;
  const json* roles = fieldRoles();
  if (!roles) return nullptr;
  if (roleCacheRoles_ != roles) {
    roleCacheRoles_ = roles;
    roleCacheBySide_.assign(2, {});
    for (size_t si = 0; si < 2; ++si) {
      auto& out = roleCacheBySide_[si];
      const auto& party = sides[si].party;
      for (const auto& r : *roles) {
        const json* match = get(r, "match");
        if (!match) continue;
        const bool single = truthy(get(r, "single"));
        for (const auto& m : *match) {
          std::vector<const BattleCreature*> hits;
          for (const auto& pc : party) if (!out.count(pc.get()) && roleMatch(*pc, m, party)) hits.push_back(pc.get());
          for (size_t i = 0; i < hits.size() && (!single || i < 1); ++i) out[hits[i]] = &r;
          if (single && !hits.empty()) break;
        }
      }
    }
  }
  auto it = roleCacheBySide_[c.side].find(&c);
  return it == roleCacheBySide_[c.side].end() ? nullptr : it->second;
}

const json* Battle::fieldHeld(const Id& id) const {
  const json* base = data.heldOf(id);
  const auto& parts = fieldParts();
  if (!partsCache_.anyItem) return base;
  bool any = false;
  for (const auto& p : parts) if (get(get(p.mods, "itemOverrides"), id)) any = true;
  if (!any) return base;
  std::string key = partsKey() + "|" + id;
  auto it = fieldHeldCache_.find(key);
  if (it != fieldHeldCache_.end()) return &it->second;
  json h = base ? *base : json::object();
  for (const auto& p : parts) if (const json* o = get(get(p.mods, "itemOverrides"), id)) for (auto& [k, x] : o->items()) h[k] = x;
  return &fieldHeldCache_.emplace(key, std::move(h)).first->second;
}

Battle::Transition Battle::fieldTransition(const BattleCreature& user, const MoveDef& move, const std::string& type) const {
  for (const auto& p : fieldParts())
    if (const json* ts = get(p.mods, "transitions"))
      for (auto& t : *ts) {
        if (!fieldFilterOk(t, &user, nullptr, move, type)) continue;
        if (const json* c = get(t, "counter")) {
          auto it = fieldCounters.find(c->get<std::string>());
          if ((it == fieldCounters.end() ? 0 : it->second) + num(get(t, "add"), 1) < num(get(t, "needs"), 1)) continue;
        }
        if ((get(t, "stage") || get(t, "toStage")) && !stageTarget(t)) continue;
        return {&t, &p};
      }
  return {};
}

std::vector<Id> Battle::activePseudo() const {
  std::vector<Id> ids;
  for (const auto& [id, t] : pseudo) ids.push_back(id);
  for (const auto& p : fieldParts())
    if (const json* ps = get(p.mods, "pseudo")) for (auto& x : *ps) { Id id = x.get<std::string>(); if (!contains(ids, id)) ids.push_back(id); }
  return ids;
}

bool Battle::weatherBlocked(const Id& id) const {
  for (const auto& p : fieldParts()) {
    const json* bw = get(p.mods, "blocksWeather");
    if (bw && ((bw->is_string() && bw->get<std::string>() == "all") || (bw->is_array() && jsonHas(bw, id)))) return true;
    if (jsonHas(get(p.mods, "endsWeather"), id)) return true;
  }
  return false;
}

void Battle::endBlockedWeather() {
  if (weather && weatherBlocked(weather->id)) {
    const json* w = data.weather.find(weather->id);
    msg("The " + (w ? str(get(w, "name")) : std::string("weather")) + " stopped.");
    weather.reset();
  }
}

void Battle::endField() {
  const json* def = terrain ? data.terrains.find(terrain->id) : nullptr;
  msg((def && get(def, "name") ? str(get(def, "name")) : std::string("The field")) + " faded.");
  if (!fieldLayers.empty()) { terrain = fieldLayers.back(); fieldLayers.pop_back(); } else terrain.reset();
  fieldChanged();
  const json* back = terrain ? data.terrains.find(terrain->id) : nullptr;
  if (back) { msg("The " + str(get(back, "name")) + " returned."); endBlockedWeather(); }
}

int Battle::fieldRoll(int roll) const {
  int r = roll;
  for (const auto& p : fieldParts()) { std::string dr = str(get(p.mods, "damageRoll")); if (!dr.empty()) r = dr == "max" ? 15 : 0; }
  return r;
}

void Battle::afterMoveField(const FieldTrigger& ft) {
  // named rolls move on once the move is done, each once
  std::set<Id> stepped;
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* steps = get(p.mods, "cycleSteps"))
      for (auto& st : *steps) {
        const Id cid = str(get(st, "cycle"));
        if (stepped.count(cid) || !fieldFilterOk(st, ft.user, nullptr, ft.move, ft.type)) continue;
        stepped.insert(cid);
        fieldRolls[cid] += 1;
      }
  if (ft.move.clearsOverlay && overlay) {
    const json* od = data.terrains.find(overlay->id);
    msg("The " + (od ? str(get(od, "name")) : std::string("overlay")) + " was cleared away!");
    overlay.reset();
  }
  if (!ft.transition) {
    std::set<Id> seen;
    for (const auto& p : std::vector<FieldPart>(fieldParts()))
      if (const json* ts = get(p.mods, "transitions"))
        for (auto& t : *ts) {
          const json* c = get(t, "counter");
          if (!c) continue;
          Id cid = c->get<std::string>();
          if (seen.count(cid) || !fieldFilterOk(t, ft.user, nullptr, ft.move, ft.type)) continue;
          seen.insert(cid);
          fieldCounters[cid] += num(get(t, "add"), 1);
          if (truthy(get(t, "countMessage"))) msg(replaceAll(str(get(t, "countMessage")), "{name}", ft.user->name()));
        }
  }
  if (ft.transition && truthy(get(*ft.transition, "delayed"))) {
    const json& tr = *ft.transition;
    if (truthy(get(tr, "message"))) msg(replaceAll(str(get(tr, "message")), "{name}", ft.user->name()));
    if (const json* c = get(tr, "counter")) fieldCounters.erase(c->get<std::string>());
    bool queued = false;
    for (auto& x : pendingFieldChanges) if (x.tr == ft.transition) queued = true;
    if (!queued) pendingFieldChanges.push_back({ft.transition, ft.transitionFromOverlay, ft.transitionField});
    return;
  }
  if (ft.transition) {
    runTransition(*ft.transition, ft.transitionFromOverlay, ft.transitionField, ft.user);
    return;
  }
  const json* combo = nullptr;
  for (auto& c : data.fieldCombos) if (jsonHas(get(c, "moves"), ft.moveId)) { combo = &c; break; }
  if (!combo) return;
  for (const auto& p : fieldParts()) if (truthy(get(p.mods, "blocksCombos"))) return;
  const Id cfield = str(get(combo, "field"));
  int cturns;
  if (const json* ext = get(get(heldOf(*ft.user), "extendsTurns"), cfield)) cturns = static_cast<int>(get(combo, "extendedTurns") ? num(get(combo, "extendedTurns"), 0) : ext->get<double>());
  else cturns = get(combo, "turns") ? static_cast<int>(num(get(combo, "turns"), 4)) : 4;
  if ((*combo)["moves"].size() == 1) {
    if (terrain || (ft.user->item && jsonHas(get(combo, "blockedByItems"), *ft.user->item) && usableItem(*ft.user))) return;
    if (truthy(get(combo, "message"))) msg(str(get(combo, "message")));
    setTerrain(cfield, cturns, ft.user);
    return;
  }
  if (terrain && terrain->id == cfield && terrain->turns > 0) {
    terrain->turns = cturns;
    if (truthy(get(combo, "refreshMessage"))) msg(str(get(combo, "refreshMessage")));
    return;
  }
  const json& mv = (*combo)["moves"];
  Id other = mv[0].get<std::string>() == ft.moveId ? mv[1].get<std::string>() : mv[0].get<std::string>();
  if (!comboMoves.count(other)) { comboMoves.insert(ft.moveId); return; }
  comboMoves.erase(other);
  if (truthy(get(combo, "message"))) msg(str(get(combo, "message")));
  setTerrain(cfield, cturns, ft.user);
}

void Battle::flushStageEvents() {
  auto q = stageEventQueue;
  stageEventQueue.clear();
  for (const auto& k : q) {
    const std::vector<FieldPart> parts = fieldParts();
    for (const auto& p : parts) {
      const json* tr = get(get(p.mods, "stageEvents"), k);
      if (tr && stageTarget(*tr)) { const json copy = *tr; runTransition(copy, p.isOverlay, p.field, nullptr, false); break; }
    }
  }
}

void Battle::runPendingFieldChanges() {
  flushStageEvents();
  auto list = pendingFieldChanges;
  pendingFieldChanges.clear();
  for (auto& x : list) runTransition(*x.tr, x.fromOverlay, x.fromField, nullptr, true);
}

void Battle::runTransition(const json& tr, bool fromOverlay, const json* fromField, BattleCreature* user, bool quiet) {
  if (truthy(get(tr, "message")) && !quiet) msg(user ? replaceAll(str(get(tr, "message")), "{name}", user->name()) : str(get(tr, "message")));
  if (const json* c = get(tr, "counter")) fieldCounters.erase(c->get<std::string>());
  // get() hides null values, so read "to" directly: null ends the field, a string replaces it, missing keeps it
  const json* to = tr.is_object() && tr.contains("to") ? &tr["to"] : nullptr;
  if (!to) {
    if (auto st = stageTarget(tr)) {
      const json& ph = (*get(data.terrains.find(terrain->id), "phases"))[*st];
      terrain->phase = *st;
      terrain->phaseLeft = optInt(get(ph, "turns"));
      fieldMoveCache_.clear();
      if (truthy(get(ph, "message"))) msg(str(get(ph, "message")));
    }
  } else if (to->is_null()) {
    if (fromOverlay) { msg("The " + str(get(fromField, "name")) + " disappeared."); overlay.reset(); }
    else if (terrain) endField();
  } else if (to && to->is_string()) {
    std::string dest = to->get<std::string>();
    if (terrain && !terrain->below.empty() && jsonHas(get(tr, "toBelow"), terrain->below)) dest = terrain->below;
    setTerrain(dest, truthy(get(tr, "keepTurns")) && terrain ? std::optional<int>(terrain->turns) : optInt(get(tr, "turns")), user, true, true);
  }
  if (const json* rule = get(tr, "rule")) {
    auto order = allActive();
    std::stable_sort(order.begin(), order.end(), [&](BattleCreature* a, BattleCreature* b) { return speed(*b) - speed(*a) < 0; });
    const std::string fname = str(get(fromField, "name"));
    if (rule->is_array()) for (auto& r : *rule) applyFieldRule(r, fname, order);
    else applyFieldRule(*rule, fname, order);
  }
}

std::optional<int> Battle::stageTarget(const json& tr) const {
  const json* step = get(tr, "stage");
  const json* to = get(tr, "toStage");
  if (!step && !to) return std::nullopt;
  const json* phases = terrain ? get(data.terrains.find(terrain->id), "phases") : nullptr;
  const int n = phases && phases->is_array() ? static_cast<int>(phases->size()) : 0;
  if (!n) return std::nullopt;
  const int cur = terrain->phase.value_or(0);
  const int next = std::max(0, std::min(n - 1, to ? static_cast<int>(num(to, 0)) : cur + static_cast<int>(num(step, 0))));
  if (next == cur) return std::nullopt;
  return next;
}

void Battle::fieldSwitchIn(BattleCreature& c) {
  for (const auto& p : fieldParts())
    if (const json* list = get(p.mods, "switchInChanges"))
      for (auto& t : *list) {
        const json* f = get(t, "creature");
        if (f && !creatureOk(c, f)) continue;
        if (!(t.is_object() && t.contains("to")) && !stageTarget(t)) continue;
        json copy = t;
        if (const json* m = get(t, "message")) copy["message"] = replaceAll(str(m), "{ability}", abilityName(c));
        const FieldPart part = p;
        runTransition(copy, part.isOverlay, part.field, &c);
        return;
      }
}

void Battle::weatherTransition() {
  if (weatherRevert && !(terrain && terrain->id == weatherRevert->field)) weatherRevert.reset();
  else if (weatherRevert && !(activeWeather() && jsonHas(&weatherRevert->weather, activeWeather()->id))) {
    const WeatherRevert rv = *weatherRevert;
    weatherRevert.reset();
    msg(rv.message);
    setTerrain(rv.to, terrain->turns, nullptr, true, true);
    if (!activeWeather()) weatherAge.reset();
    return;
  }
  if (!activeWeather()) { weatherAge.reset(); return; }
  const Id w = activeWeather()->id;
  weatherAge = std::make_pair(w, weatherAge && weatherAge->first == w ? weatherAge->second + 1 : 1);
  const int age = weatherAge->second;
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* wts = get(p.mods, "weatherTransitions"))
      for (auto& tr : *wts)
        if (jsonHas(get(tr, "weather"), w) && age >= num(get(tr, "afterTurns"), 0)) {
          json copy = tr;
          runTransition(copy, p.isOverlay, p.field, nullptr);
          const json* to = get(copy, "to");
          if (truthy(get(copy, "revertMessage")) && to && to->is_string() && !p.isOverlay && terrain && terrain->id == to->get<std::string>())
            weatherRevert = WeatherRevert{to->get<std::string>(), str(get(p.field, "id")), copy["weather"], str(get(copy, "revertMessage"))};
          return;
        }
}

void Battle::applyFieldRule(const json& rule, const std::string& fieldName, const std::vector<BattleCreature*>& order) {
  auto has = [](const BattleCreature& c, const json* ts) {
    if (!ts) return false;
    for (auto& t : *ts) if (c.hasType(t.get<std::string>())) return true;
    return false;
  };
  if (const json* ws = get(rule, "weather")) if (!activeWeather() || !jsonHas(ws, activeWeather()->id)) return;
  if (const json* wa = get(rule, "whileAbilityActive")) {
    bool on = false;
    for (auto* o : allActive()) if (!o->fainted() && jsonHas(wa, o->ability) && !o->hooks().empty()) on = true;
    if (!on) return;
  }
  const json* only = get(rule, "onlyTypes");
  bool grounded = truthy(get(rule, "groundedOnly"));
  if (truthy(get(rule, "clearHazards"))) {
    if (sides[0].hazards.empty() && sides[1].hazards.empty()) return;
    sides[0].hazards.clear();
    sides[1].hazards.clear();
  }
  std::vector<BattleCreature*> covered;
  const json* cf = get(rule, "creature");
  const bool weakOnly = truthy(get(rule, "weakOnly")) && truthy(get(rule, "typeScaled"));
  for (auto* c : order) if (!c->fainted() && (!only || has(*c, only)) && (!grounded || isGrounded(*c)) && creatureOk(*c, cf)
                            && (!weakOnly || effectiveness(str(get(rule, "typeScaled")), *c) > 1)) covered.push_back(c);
  const json* message = get(rule, "message");
  // a message naming the creature is said for each one affected, in place of the default lines
  const bool each = truthy(message) && message->get<std::string>().find("{name}") != std::string::npos;
  if (truthy(message) && !each && !covered.empty()) msg(message->get<std::string>());
  for (auto* c : covered) {
    if (c->fainted()) continue;
    if (const json* im = get(rule, "immune")) {
      bool imm = jsonHas(get(im, "abilities"), c->ability);
      if (const json* vs = get(im, "volatiles")) for (auto& v : *vs) if (c->volatiles.has(v.get<std::string>())) imm = true;
      if (const json* scs = get(im, "sideConditions")) for (auto& s : *scs) if (sides[c->side].conditions.has(s.get<std::string>())) imm = true;
      if (imm) { if (truthy(get(im, "message"))) msg(replaceAll(str(get(im, "message")), "{name}", c->name())); continue; }
    }
    bool said = false;
    auto say = [&]() { if (each && !said) { said = true; msg(replaceAll(message->get<std::string>(), "{name}", c->name())); } };
    if (const json* av = get(rule, "addVolatile"); av && av->is_string() && !c->volatiles.has(av->get<std::string>())) addVolatile(*c, *c, av->get<std::string>(), std::nullopt);
    bool exempt = has(*c, get(rule, "exemptTypes"));
    if (truthy(get(rule, "damagePercent")) && !exempt) {
      const std::string ts = str(get(rule, "typeScaled"));
      double pct = num(get(rule, "damagePercent"), 0) * (!ts.empty() ? effectiveness(ts, *c) : 1) * num(get(get(rule, "abilityMultipliers"), c->ability), 1);
      if (const json* vm = get(rule, "volatileMultipliers"))
        for (auto it = vm->begin(); it != vm->end(); ++it) if (c->volatiles.has(it.key())) pct *= it.value().get<double>();
      const json* ivm = c->locked && c->locked->kind == "charge" && !c->locked->invulnerable.empty() ? get(get(rule, "invulnerableMultipliers"), c->locked->invulnerable) : nullptr;
      if (ivm) pct *= num(get(ivm, "multiplier"), 1);
      if (pct > 0) {
        if (ivm && get(ivm, "message")) msg(replaceAll(str(get(ivm, "message")), "{name}", c->name()));
        else if (each) say(); else if (!truthy(message)) msg(c->name() + " is hurt by the " + fieldName + "!");
        double amt = std::max(1.0, jsFloor(c->maxHp() * pct));
        if (amt >= c->hp()) if (const json* sv = get(rule, "survivors")) {
          bool ok = false;
          for (auto& f : *sv) if (creatureOk(*c, &f)) ok = true;
          if (ok) { amt = c->hp() - 1; if (amt <= 0) continue; }
        }
        applyDamage(*c, amt, {true, nullptr});
        if (c->fainted()) continue;
      }
    }
    const json* healTypes = get(rule, "healTypes");
    if (truthy(get(rule, "healPercent")) && (!healTypes || has(*c, healTypes)) && c->hp() < c->maxHp()) {
      heal(*c, c->maxHp() * num(get(rule, "healPercent"), 0));
      if (each) say(); else msg(c->name() + " was restored by the " + fieldName + ".");
    }
    if (const json* cab = get(rule, "clearAllBoosts"); truthy(cab)) {
      msg(cab->get<std::string>());
      for (auto* o : allActive()) o->boosts.fill(0);
    }
    if (auto b = get(rule, "boosts")) if (!exempt) {
      say();
      boostMessages = get(rule, "boostMessages");
      boostMessagesFor = c;
      try { boost(*c, *b); } catch (...) { boostMessages = nullptr; boostMessagesFor = nullptr; throw; }
      boostMessages = nullptr;
      boostMessagesFor = nullptr;
    }
    const json* st = get(rule, "status");
    if (truthy(st) && !exempt && !c->status() && chance(rng, num(get(rule, "statusChance"), 100) / 100)) { say(); inflictStatus(*c, st->get<std::string>()); }
    if (const json* cs = get(rule, "cureStatuses")) if (c->status() && jsonHas(cs, *c->status())) { say(); c->setStatus(std::nullopt); }
    if (const json* rv = get(rule, "removeVolatiles")) {
      bool any = false;
      for (auto& v : *rv) any = c->volatiles.erase(v.get<std::string>()) || any;
      if (any) say();
    }
  }
}

void Battle::setPseudo(const Id& id, std::optional<int> turns, bool toggle, bool allowRefresh, const BattleCreature* source) {
  const json* def = data.pseudo.find(id);
  if (!def) return;
  std::string name = str(get(def, "name"));
  const bool noToggle = truthy(get(def, "noToggle"));
  if (toggle && !noToggle && pseudo.has(id)) { pseudo.erase(id); msg(name + " ended."); return; }
  if ((!allowRefresh || noToggle) && pseudo.has(id)) { msg(name + " is already in effect."); return; }
  std::optional<int> fieldTurns;
  for (const auto& p : fieldParts()) if (const json* pt = get(get(p.mods, "pseudoTurns"), id)) fieldTurns = static_cast<int>(pt->get<double>());
  std::optional<int> itemTurns;
  if (source) if (const json* et = get(get(heldOf(*source), "extendsTurns"), id)) itemTurns = static_cast<int>(et->get<double>());
  std::optional<int> rnd;
  if (!turns) rnd = randomTurns(id);
  pseudo.set(id, turns ? *turns : rnd ? *rnd : itemTurns ? *itemTurns : fieldTurns ? *fieldTurns : static_cast<int>(num(get(def, "defaultTurns"), 0)));
  msg(name + " took effect.");
  if (const json* bd = get(def, "bringsDown")) for (auto* c : allActive()) {
    if (c->fainted()) continue;
    bool down = false;
    if (c->locked && c->locked->kind == "charge" && !c->locked->invulnerable.empty() && jsonHas(get(bd, "invulnerable"), c->locked->invulnerable)) {
      c->locked.reset(); down = true;
    }
    if (c->carriedBy) { c->carriedBy = nullptr; down = true; }
    if (const json* vs = get(bd, "volatiles")) for (const auto& vj : *vs) {
      const std::string v = vj.get<std::string>();
      if (c->volatiles.has(v)) { c->volatiles.erase(v); c->volatileSource.erase(v); down = true; }
    }
    if (down) msg(replaceAll(str(get(bd, "message")), "{name}", c->name()));
  }
}

void Battle::rollFieldPower(BattleCreature& user, const MoveDef& move, const std::string& type) {
  for (const auto& p : fieldParts())
    if (const json* list = get(p.mods, "randomPower"))
      for (auto& r : *list) {
        if (!fieldFilterOk(r, &user, nullptr, move, type)) continue;
        int roll = static_cast<int>(std::floor(rng.next() * num(get(r, "sides"), 1))) + 1;
        if (const json* ru = get(r, "rollUp")) {
          json f = json::object();
          f["abilities"] = ru->contains("abilities") ? (*ru)["abilities"] : json::array();
          if (creatureOk(user, &f)) roll = roll < num(get(ru, "below"), 0) ? static_cast<int>(num(get(ru, "low"), 0)) : static_cast<int>(num(get(ru, "high"), 0));
        }
        int total = roll;
        if (const json* ab = get(r, "addBoost")) total += user.boosts[boostIndex(ab->get<std::string>())];
        const json* tier = nullptr;
        if (const json* tiers = get(r, "tiers"))
          for (auto& t : *tiers) if (!get(t, "min") || total >= num(get(t, "min"), 0)) { tier = &t; break; }
        if (truthy(get(r, "message"))) msg(str(get(r, "message")));
        if (tier && truthy(get(tier, "message"))) msg(str(get(tier, "message")));
        powerRoll = PowerRoll{&user, move.id, tier ? num(get(tier, "multiplier"), 1) : 1.0};
        return;
      }
}

bool Battle::terrainUp(const json* ids) const {
  const int sup = suppressedParts();
  return (terrain && !(sup & 1) && jsonHas(ids, terrain->id)) || (overlay && !(sup & 2) && jsonHas(ids, overlay->id));
}

std::optional<int> Battle::randomTurns(const std::string& kind) {
  const json* rt = firstFieldMod("randomTurns");
  if (!rt) return std::nullopt;
  const bool on = kind == "weather" ? truthy(get(rt, "weather")) : kind == "overlay" ? truthy(get(rt, "overlays")) : jsonHas(get(rt, "pseudo"), kind);
  if (!on) return std::nullopt;
  return randInt(rng, static_cast<int>(num(get(rt, "min"), 0)), static_cast<int>(num(get(rt, "max"), 0)));
}

const json* Battle::firstFieldMod(const char* key) const {
  for (const auto& p : fieldParts()) if (const json* v = get(p.mods, key)) return v;
  return nullptr;
}

const json* Battle::swallowedHazard(const Id& hz) const {
  for (const auto& p : fieldParts()) if (const json* sw = get(get(p.mods, "swallowsHazards"), hz)) return sw;
  return nullptr;
}

void Battle::burstSwallowedHazards(const std::vector<BattleCreature*>& order) {
  for (int si = 0; si < 2; si++) {
    Side& side = sides[si];
    for (const auto& [hz, layers] : side.hazards.snapshot()) {
      const json* sw = swallowedHazard(hz);
      if (!sw) continue;
      const json swc = *sw;  // the field may change while it acts
      side.hazards.erase(hz);
      if (truthy(get(&swc, "burstMessage"))) msg(str(get(&swc, "burstMessage")));
      const json* by = get(&swc, "byLayer");
      if (!by || !by->is_array() || by->empty()) continue;
      const json& rule = (*by)[static_cast<size_t>(std::min<int>(layers, static_cast<int>(by->size())) - 1)];
      std::vector<BattleCreature*> mine;
      for (auto* c : order) if (c->side == si) mine.push_back(c);
      const json* terr = terrain ? data.terrains.find(terrain->id) : nullptr;
      applyFieldRule(rule, terr ? str(get(terr, "name")) : std::string("field"), mine);
    }
  }
}

void Battle::petrifyDrain(BattleCreature& c) {
  if (!c.hasStatus("ptr") || c.fainted() || moveKoed || truthy(get(c.hooks(), "magicGuard"))) return;
  for (const auto& p : fieldParts()) if (const json* ex = get(p.mods, "petrifyDrainExempt")) if (creatureOk(c, ex)) return;
  const double amt = std::max(1.0, jsFloor(c.maxHp() / 8.0));
  msg(c.name() + "'s petrification drained its HP!");
  applyDamage(c, amt, {true, nullptr});
  BattleCreature* foe = nullptr;
  for (auto* f : foeSide(c).active) if (f && !f->fainted()) { foe = f; break; }
  if (!foe || foe->hp() >= foe->maxHp()) return;
  double mult = num(get(heldOf(*foe), "drainMultiplier"), 1);
  for (const auto& p : fieldParts()) mult *= num(get(p.mods, "petrifyHealMultiplier"), 1);
  heal(*foe, mult == 1 ? amt : jsRound(amt * mult));
}

bool Battle::statusWaived(const std::string& v) const {
  for (const auto& p : fieldParts()) if (jsonHas(get(p.mods, "waivesStatusFor"), v)) return true;
  return false;
}

}  // namespace ashveil
