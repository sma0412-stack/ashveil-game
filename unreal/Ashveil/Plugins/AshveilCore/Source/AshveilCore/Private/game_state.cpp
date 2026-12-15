#include "ashveil/game_state.h"

namespace ashveil {

GameState GameState::fresh(const GameData& data, long long seed) {
  GameState s;
  const json& w = data.world;
  const json* chapters = get(data.progression, "chapters");
  s.d.chapter = chapters && !chapters->empty() ? static_cast<int>(num(get((*chapters)[0], "id"), 1)) : 1;
  s.d.position.map = idOf(w.at("startMap"));
  s.d.position.x = num(get(w, "startX"), 0) + 0.5;
  s.d.position.y = num(get(w, "startY"), 0) + 0.5;
  s.d.rngSeed = seed;
  s.bind(data);
  return s;
}

const json* GameState::faction(const std::string& id) const {
  if (!data_) return nullptr;
  if (auto fs = get(data_->progression, "factions"))
    for (auto& f : *fs) if (str(get(f, "id")) == id) return &f;
  return nullptr;
}

void GameState::addRep(const std::string& f, long long v) {
  const json* fac = faction(f);
  auto clamp = [&](const std::string& id, long long val) {
    const json* def = faction(id);
    if (!def) return val;
    return std::max(static_cast<long long>(num(get(def, "min"), 0)), std::min(static_cast<long long>(num(get(def, "max"), 0)), val));
  };
  d.reputation.set(f, clamp(f, getRep(f) + v));
  const json* opp = get(fac, "opposes");
  if (opp && v != 0) {
    std::string o = str(get(opp, "faction"));
    d.reputation.set(o, clamp(o, getRep(o) - static_cast<long long>(jsTrunc(v * num(get(opp, "ratio"), 0)))));
  }
}

const json* GameState::repTier(const std::string& f) const {
  const json* fac = faction(f);
  long long rep = getRep(f);
  const json* tier = nullptr;
  if (auto ts = get(fac, "tiers")) for (auto& t : *ts) if (num(get(t, "min"), 0) <= rep) tier = &t;
  return tier;
}

bool GameState::removeItem(const Id& id, long long qty) {
  auto p = d.bag.ptr(id);
  if ((p ? *p : 0) < qty) return false;
  *p -= qty;
  if (*p == 0) d.bag.erase(id);
  return true;
}

int GameState::levelCap(const GameData& data) const {
  if (auto chs = get(data.progression, "chapters"))
    for (auto& c : *chs)
      if (num(get(c, "id"), -1) == d.chapter) return static_cast<int>(num(get(c, "levelCap"), 100));
  return 100;
}

bool GameState::setChapter(const GameData& data, int chapter) {
  const json* ch = nullptr;
  if (auto chs = get(data.progression, "chapters")) for (auto& c : *chs) if (num(get(c, "id"), -1) == chapter) { ch = &c; break; }
  if (!ch) return false;
  const json* us = get(ch, "unlockSwitch");
  if (truthy(us) && !getSwitch(us->get<std::string>())) return false;
  d.chapter = chapter;
  return true;
}

bool GameState::checkCondition(const json& cond) const {
  auto cmp = [](double a, const std::string& op, double b) {
    return op == "==" ? a == b : op == "!=" ? a != b : op == ">=" ? a >= b : op == "<=" ? a <= b : op == ">" ? a > b : a < b;
  };
  if (!cond.is_object()) return false;
  if (cond.contains("all")) { for (auto& c : cond["all"]) if (!checkCondition(c)) return false; return true; }
  if (cond.contains("any")) { for (auto& c : cond["any"]) if (checkCondition(c)) return true; return false; }
  if (cond.contains("switch")) {
    const json* is = get(cond, "is");
    return getSwitch(str(get(cond, "switch"))) == (is ? is->get<bool>() : true);
  }
  if (cond.contains("var")) return cmp(static_cast<double>(getVar(str(get(cond, "var")))), str(get(cond, "op")), num(get(cond, "value"), 0));
  if (cond.contains("rep")) return cmp(static_cast<double>(getRep(str(get(cond, "rep")))), str(get(cond, "op")), num(get(cond, "value"), 0));
  if (cond.contains("puzzle")) { auto p = getPuzzle(str(get(cond, "puzzle"))); return p && *p == str(get(cond, "state")); }
  if (cond.contains("chapter")) return cmp(d.chapter, str(get(cond, "chapter")), num(get(cond, "value"), 0));
  if (cond.contains("repTier")) {
    std::string f = str(get(cond, "repTier"));
    const json* tiers = get(faction(f), "tiers");
    if (!tiers) return false;
    const json* cur = repTier(f);
    int want = -1, have = -1;
    for (size_t i = 0; i < tiers->size(); ++i) {
      std::string id = str(get((*tiers)[i], "id"));
      if (want < 0 && id == str(get(cond, "atLeast"))) want = static_cast<int>(i);
      if (have < 0 && cur && id == str(get(cur, "id"))) have = static_cast<int>(i);
    }
    return want >= 0 && have >= want;
  }
  return false;
}

json GameState::toJson() const {
  json j = json::object();
  j["version"] = d.version;
  json sw = json::object(); for (auto& [k, v] : d.switches) sw[k] = v; j["switches"] = sw;
  json va = json::object(); for (auto& [k, v] : d.variables) va[k] = v; j["variables"] = va;
  json re = json::object(); for (auto& [k, v] : d.reputation) re[k] = v; j["reputation"] = re;
  j["fastTravel"] = d.fastTravel;
  j["chapter"] = d.chapter;
  json pu = json::object(); for (auto& [k, v] : d.puzzles) pu[k] = v; j["puzzles"] = pu;
  json pa = json::array(); for (auto& c : d.party) pa.push_back(creatureToJson(c)); j["party"] = pa;
  json bx = json::array(); for (auto& c : d.box) bx.push_back(creatureToJson(c)); j["box"] = bx;
  json bag = json::object(); for (auto& [k, v] : d.bag) bag[k] = v; j["bag"] = bag;
  j["money"] = d.money;
  json pos = {{"map", d.position.map}, {"x", d.position.x}, {"y", d.position.y}, {"facing", d.position.facing}};
  if (d.position.heading) pos["heading"] = *d.position.heading;
  j["position"] = pos;
  j["playTimeSec"] = d.playTimeSec;
  j["rngSeed"] = d.rngSeed;
  if (d.respawn) j["respawn"] = {{"map", d.respawn->map}, {"x", d.respawn->x}, {"y", d.respawn->y}};
  return j;
}

GameState GameState::fromJson(const json& j) {
  GameState s;
  GameStateData& d = s.d;
  d.version = static_cast<int>(num(get(j, "version"), SAVE_VERSION));
  if (auto o = get(j, "switches")) for (auto& [k, v] : o->items()) d.switches.set(k, v.get<bool>());
  if (auto o = get(j, "variables")) for (auto& [k, v] : o->items()) d.variables.set(k, static_cast<long long>(v.get<double>()));
  if (auto o = get(j, "reputation")) for (auto& [k, v] : o->items()) d.reputation.set(k, static_cast<long long>(v.get<double>()));
  d.fastTravel = strList(get(j, "fastTravel"));
  d.chapter = static_cast<int>(num(get(j, "chapter"), 1));
  if (auto o = get(j, "puzzles")) for (auto& [k, v] : o->items()) d.puzzles.set(k, v.get<std::string>());
  if (auto a = get(j, "party")) for (auto& c : *a) d.party.push_back(creatureFromJson(c));
  if (auto a = get(j, "box")) for (auto& c : *a) d.box.push_back(creatureFromJson(c));
  if (auto o = get(j, "bag")) for (auto& [k, v] : o->items()) d.bag.set(k, static_cast<long long>(v.get<double>()));
  d.money = static_cast<long long>(num(get(j, "money"), 0));
  if (auto p = get(j, "position")) {
    d.position.map = idOf(p->at("map"));
    d.position.x = num(get(p, "x"), 0);
    d.position.y = num(get(p, "y"), 0);
    d.position.facing = str(get(p, "facing"), "down");
    if (auto h = get(p, "heading")) d.position.heading = h->get<double>();
  }
  if (auto r = get(j, "respawn")) d.respawn = Respawn{idOf(r->at("map")), num(get(r, "x"), 0), num(get(r, "y"), 0)};
  d.playTimeSec = num(get(j, "playTimeSec"), 0);
  d.rngSeed = static_cast<long long>(num(get(j, "rngSeed"), 12345));
  return s;
}

}  // namespace ashveil
