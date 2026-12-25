#include "ashveil/data.h"

#include "rules.h"

#include <cctype>
#include <fstream>
#include <sstream>

namespace ashveil {

const char* const STAT_NAMES[6] = {"hp", "atk", "def", "spa", "spd", "spe"};
int statIndex(const std::string& n) {
  for (int i = 0; i < 6; ++i) if (n == STAT_NAMES[i]) return i;
  return -1;
}

JsonReader directoryReader(const std::string& dir) {
  return [dir](const std::string& name, bool optional) -> json {
    std::ifstream f(dir + "/" + name + ".json");
    if (!f) {
      if (optional) return json();
      throw std::runtime_error("Failed to load " + dir + "/" + name + ".json");
    }
    std::stringstream ss;
    ss << f.rdbuf();
    return json::parse(ss.str());
  };
}

namespace {

template <typename T>
const T& need(const Table<T>& t, const Id& id, const char* what) {
  const T* v = t.find(id);
  if (!v) throw std::runtime_error(std::string("Unknown ") + what + " id \"" + id + "\"");
  return *v;
}

/** Indexes a JSON list of objects by their "id", normalising numeric ids to strings. */
void indexJson(Table<json>& t, const json* list, const std::string& file) {
  if (!list || !list->is_array()) return;
  for (json e : *list) {
    Id id = idOf(e["id"]);
    e["id"] = id;
    t.add(id, std::move(e), file);
  }
}

Stats readStats(const json* o) {
  Stats s;
  for (int i = 0; i < 6; ++i) s[i] = static_cast<int>(num(get(o, STAT_NAMES[i]), 0));
  return s;
}

SpeciesDef readSpecies(const json& e) {
  SpeciesDef s;
  s.raw = e;
  s.id = idOf(e.at("id"));
  s.name = str(get(e, "name"));
  s.types = strList(get(e, "types"));
  s.baseStats = readStats(get(e, "baseStats"));
  s.abilities = strList(get(e, "abilities"));
  if (auto g = get(e, "genderRatio")) s.genderRatio = g->get<double>();
  if (auto ls = get(e, "learnset"))
    for (const auto& l : *ls) s.learnset.push_back({static_cast<int>(num(get(l, "level"), 0)), idOf(l.at("move"))});
  if (auto ev = get(e, "evolutions")) {
    for (json x : *ev) {
      x["to"] = idOf(x.at("to"));
      if (auto it = get(x, "item")) x["item"] = idOf(*it);
      if (auto m = get(x, "onEvolveMove")) x["onEvolveMove"] = idOf(*m);
      s.evolutions.push_back(std::move(x));
    }
  }
  s.altForms = strList(get(e, "altForms"));
  if (auto h = get(e, "hiddenAbility")) s.hiddenAbility = idOf(*h);
  if (auto g = get(e, "genderLock")) s.genderLock = g->get<std::string>();
  if (auto b = get(e, "baseSpecies")) s.baseSpecies = idOf(*b);
  if (auto c = get(e, "catchRate")) s.catchRate = c->get<int>();
  if (auto x = get(e, "baseExp")) s.baseExp = x->get<int>();
  if (auto x = get(e, "weightKg")) if (x->is_number()) s.weightKg = x->get<double>();
  if (auto x = get(e, "baseDexId")) if (x->is_number()) s.baseDexId = x->get<int>();
  if (auto x = get(e, "evYield")) s.evYield = readStats(x);
  s.stub = truthy(get(e, "stub"));
  return s;
}

}  // namespace

MoveDef readMove(const json& e) {
  MoveDef m;
  m.id = idOf(e.at("id"));
  m.name = str(get(e, "name"));
  m.type = str(get(e, "type"));
  m.category = str(get(e, "category"));
  m.power = num(get(e, "power"), 0);
  if (auto a = get(e, "accuracy")) m.accuracy = a->get<double>();
  m.pp = static_cast<int>(num(get(e, "pp"), 0));
  m.priority = static_cast<int>(num(get(e, "priority"), 0));
  m.target = str(get(e, "target"), "normal");
  m.critRate = static_cast<int>(num(get(e, "critRate"), 0));
  if (auto mh = get(e, "multiHit")) {
    MultiHitDef h;
    if (auto v = get(mh, "hits")) h.hits = v->get<int>();
    if (auto v = get(mh, "min")) h.min = v->get<int>();
    if (auto v = get(mh, "max")) h.max = v->get<int>();
    h.perHitAccuracy = truthy(get(mh, "perHitAccuracy"));
    if (auto v = get(mh, "accuracyDecayPerHit")) h.accuracyDecayPerHit = v->get<double>();
    if (auto v = get(mh, "accuracyDecayStartHit")) h.accuracyDecayStartHit = v->get<int>();
    if (auto v = get(mh, "accuracyDecaySteps")) for (auto& x : *v) h.accuracyDecaySteps.push_back(x.get<double>());
    if (auto v = get(mh, "powerRampPerHit")) h.powerRampPerHit = v->get<double>();
    m.multiHit = h;
  }
  if (auto fx = get(e, "onHitEffects")) m.onHitEffects = *fx;
  m.flags = strList(get(e, "flags"));
  m.stub = truthy(get(e, "stub"));
  if (auto x = get(e, "fixedDamage")) m.fixedDamage = *x;
  if (auto x = get(e, "typeByField")) m.typeByField = *x;
  if (auto x = get(e, "breaksProtect")) m.breaksProtect = *x;
  m.hitsAirborne = truthy(get(e, "hitsAirborne"));
  if (auto x = get(e, "delayed")) m.delayed = *x;
  if (auto x = get(e, "variablePower")) m.variablePower = *x;
  if (auto x = get(e, "powerBoost")) m.powerBoost = *x;
  m.powerPerBoost = num(get(e, "powerPerBoost"), 0);
  if (auto x = get(e, "statSource")) m.statSource = *x;
  m.firstTurnOnly = truthy(get(e, "firstTurnOnly"));
  m.needsTargetAttacking = truthy(get(e, "needsTargetAttacking"));
  m.removesTargetItem = truthy(get(e, "removesTargetItem"));
  m.recharge = truthy(get(e, "recharge"));
  if (auto x = get(e, "charge")) m.charge = *x;
  m.hitsInvulnerable = strList(get(e, "hitsInvulnerable"));
  m.rampage = truthy(get(e, "rampage"));
  m.sureHitForTypes = strList(get(e, "sureHitForTypes"));
  m.userFaints = str(get(e, "userFaints"));
  m.crashOnMiss = num(get(e, "crashOnMiss"), 0);
  m.ignoresTargetBoosts = truthy(get(e, "ignoresTargetBoosts"));
  m.ignoresAbility = truthy(get(e, "ignoresAbility"));
  m.teraBlast = truthy(get(e, "teraBlast"));
  m.typeFromItem = truthy(get(e, "typeFromItem"));
  m.clearsOverlay = truthy(get(e, "clearsOverlay"));
  m.naturePower = str(get(e, "naturePower"));
  m.secretPower = truthy(get(e, "secretPower"));
  m.extraType = str(get(e, "extraType"));
  m.raw = e;
  return m;
}

namespace {

void normMon(json& p) {
  p["speciesId"] = idOf(p.at("speciesId"));
  if (auto m = get(p, "moves")) { json a = json::array(); for (auto& x : *m) a.push_back(idOf(x)); p["moves"] = a; }
  if (auto a = get(p, "ability")) p["ability"] = idOf(*a);
  if (auto i = get(p, "item")) p["item"] = idOf(*i);
}

void normBoss(json& b) {
  b["id"] = idOf(b.at("id"));
  if (b.contains("mon") && b["mon"].is_object()) normMon(b["mon"]);
  if (auto im = get(b, "immunities")) {
    if (auto mv = get(im, "moves")) { json a = json::array(); for (auto& x : *mv) a.push_back(idOf(x)); b["immunities"]["moves"] = a; }
  }
  auto normEffect = [](json& e) {
    if (!e.is_object()) return;
    if (auto m = get(e, "moves")) { json a = json::array(); for (auto& x : *m) a.push_back(idOf(x)); e["moves"] = a; }
    if (auto i = get(e, "item")) e["item"] = idOf(*i);
    if (auto a = get(e, "ability")) e["ability"] = idOf(*a);
    if (auto f = get(e, "form")) e["form"] = idOf(*f);
  };
  if (b.contains("onEntry")) normEffect(b["onEntry"]);
  if (b.contains("onBreak") && b["onBreak"].is_object()) for (auto& [k, v] : b["onBreak"].items()) normEffect(v);
}

}  // namespace

GameData::GameData(const JsonReader& read) {
  json sp = read("species", false), mv = read("moves", false), ab = read("abilities", false), it = read("items", false);
  json fi = read("fields", false), tr = read("trainers", false), pr = read("progression", false), wo = read("world", false);
  json tc = read("typechart", false), na = read("natures", false), bo = read("bosses", true), qu = read("quests", true);
  rules = makeRulesData({{"species", &sp}, {"moves", &mv}, {"abilities", &ab}, {"items", &it}, {"natures", &na}, {"trainers", &tr}, {"bosses", &bo},
                         {"fields", &fi}, {"typechart", &tc}, {"progression", &pr}});

  for (const auto& e : sp) { SpeciesDef s = readSpecies(e); Id id = s.id; species.add(id, std::move(s), "species"); }
  // a form that says nothing about its learnset has its base species'; that one's comes first if it is such a form too
  for (int i = 0; i < 3; ++i) for (const Id& id : species.ids()) {
    SpeciesDef* s = species.find(id);
    if (s->baseSpecies && !get(s->raw, "learnset")) if (const SpeciesDef* b = species.find(*s->baseSpecies)) s->learnset = b->learnset;
  }
  for (const auto& e : mv) { MoveDef m = readMove(e); Id id = m.id; moves.add(id, std::move(m), "moves"); }
  indexJson(abilities, &ab, "abilities");
  indexJson(items, &it, "items");
  for (const auto& e : na) {
    NatureDef n;
    n.id = idOf(e.at("id"));
    n.name = str(get(e, "name"));
    n.plus = statIndex(str(get(e, "plus")));
    n.minus = statIndex(str(get(e, "minus")));
    Id id = n.id;
    natures.add(id, n, "natures");
  }
  if (auto list = get(qu, "quests")) for (const auto& q : *list) quests.push_back(q);
  if (auto list = get(bo, "bosses")) {
    for (json b : *list) { normBoss(b); Id id = b["id"]; bosses.add(id, std::move(b), "bosses"); }
  }
  for (json t : tr) {
    for (auto& p : t["party"]) {
      normMon(p);
      if (auto b = get(p, "boss")) {
        if (b->is_object()) normBoss(p["boss"]); else p["boss"] = idOf(*b);
      }
    }
    // legacy shorthand -> a BossDef on the named slot
    if (auto ls = get(t, "bossShields")) {
      size_t slot = static_cast<size_t>(num(get(ls, "slot"), 0));
      if (slot < t["party"].size() && !get(t["party"][slot], "boss")) {
        json each = json::object();
        if (truthy(get(ls, "clearStatusOnBreak"))) { each["cureStatus"] = true; each["clearVolatiles"] = true; }
        if (auto s = get(ls, "onBreakStats")) each["bossStats"] = *s;
        json boss = {{"id", idOf(t["id"]) + "#boss"}, {"shields", num(get(ls, "bars"), 0)}, {"onBreak", {{"*", each}}}};
        t["party"][slot]["boss"] = boss;
      }
    }
    Id id = idOf(t["id"]);
    t["id"] = id;
    trainers.add(id, std::move(t), "trainers");
  }
  indexJson(weather, get(fi, "weather"), "fields.weather");
  indexJson(terrains, get(fi, "terrains"), "fields.terrains");
  indexJson(hazards, get(fi, "hazards"), "fields.hazards");
  indexJson(pseudo, get(fi, "pseudo"), "fields.pseudo");
  indexJson(sideConditions, get(fi, "sideConditions"), "fields.sideConditions");
  indexJson(volatiles, get(fi, "volatiles"), "fields.volatiles");
  if (const json* fc = get(fi, "fieldCombos")) fieldCombos = *fc;
  if (const json* ws = get(fi, "weatherSwapFields")) weatherSwapFields = *ws;
  typechart = std::move(tc);
  progression = std::move(pr);
  world = std::move(wo);
  indexJson(maps, get(world, "maps"), "world.maps");
}

const SpeciesDef& GameData::getSpecies(const Id& id) const { return need(species, id, "species"); }
const MoveDef& GameData::getMove(const Id& id) const { return need(moves, id, "move"); }
const json& GameData::getAbility(const Id& id) const { return need(abilities, id, "ability"); }
const json& GameData::getItem(const Id& id) const { return need(items, id, "item"); }
const NatureDef& GameData::getNature(const Id& id) const { return need(natures, id, "nature"); }
const json& GameData::getTrainer(const Id& id) const { return need(trainers, id, "trainer"); }
const json& GameData::getBoss(const Id& id) const { return need(bosses, id, "boss"); }
const json& GameData::getMap(const Id& id) const { return need(maps, id, "map"); }

const json* GameData::bossFor(const json* p) const {
  const json* b = get(p, "boss");
  if (!b) return nullptr;
  if (b->is_string()) return bosses.find(b->get<std::string>());
  return b;
}

const json& GameData::hooksOf(const Id& abilityId) const {
  const json* a = abilities.find(abilityId);
  const json* h = get(a, "hooks");
  return h ? *h : emptyObject_;
}

const json* GameData::heldOf(const Id& itemId) const { return get(items.find(itemId), "held"); }

Id rootSpecies(const GameData& d, const Id& id) {
  Id cur = id;
  for (int i = 0; i < 8; ++i) {
    const SpeciesDef* s = d.species.find(cur);
    if (!s || !s->baseSpecies || !d.species.has(*s->baseSpecies)) break;
    cur = *s->baseSpecies;
  }
  return cur;
}

std::optional<Id> resolveFormKey(const GameData& d, const Id& rootId, const Id& key) {
  if (d.species.has(key)) return key;
  if (key == "base") return d.species.has(rootId) ? std::optional<Id>(rootId) : std::nullopt;
  Id suffixed = rootId + "-" + key;
  if (d.species.has(suffixed)) return suffixed;
  const SpeciesDef* root = d.species.find(rootId);
  if (root) {
    auto lower = [](std::string s) { for (auto& c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c))); return s; };
    if (lower(root->name).find("(" + lower(key) + ")") != std::string::npos) return rootId;
  }
  return std::nullopt;
}

}  // namespace ashveil
