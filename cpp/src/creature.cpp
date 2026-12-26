#include "ashveil/creature.h"

#include <algorithm>
#include <atomic>
#include <chrono>

namespace ashveil {

std::string newUid() {
  static std::atomic<unsigned long long> counter{0};
  auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
  return "c" + std::to_string(ms) + "_" + std::to_string(counter++);
}

Stats calcStats(const GameData& d, const Creature& c, const Id& speciesId) {
  const SpeciesDef& sp = d.getSpecies(speciesId);
  const NatureDef& nat = d.getNature(c.mintNature ? *c.mintNature : c.nature);
  Stats out;
  for (int k = 0; k < 6; ++k) {
    int base = sp.baseStats[k];
    int core = static_cast<int>(jsFloor(((2.0 * base + c.ivs[k] + jsFloor(c.evs[k] / 4.0)) * c.level) / 100.0));
    if (k == HP) {
      out[HP] = base == 1 ? 1 : core + c.level + 10;
    } else {
      double mod = c.shadow.value_or(false) ? 1.0 : (nat.plus == k && nat.minus != k) ? 1.1 : (nat.minus == k && nat.plus != k) ? 0.9 : 1.0;
      out[k] = static_cast<int>(jsFloor((core + 5) * mod));
    }
  }
  return out;
}

std::vector<Id> defaultMoves(const GameData& d, const Id& speciesId, int level) {
  std::vector<LearnsetEntry> ls;
  for (const auto& l : d.getSpecies(speciesId).learnset) if (l.level <= level) ls.push_back(l);
  std::stable_sort(ls.begin(), ls.end(), [](const LearnsetEntry& a, const LearnsetEntry& b) { return a.level < b.level; });
  std::vector<Id> ids;
  for (const auto& l : ls) if (!contains(ids, l.move)) ids.push_back(l.move);
  if (ids.size() > 4) ids.erase(ids.begin(), ids.end() - 4);
  return ids;
}

namespace {
Stats fullStats(int v, const json& partial) {
  Stats s;
  for (int k = 0; k < 6; ++k) s[k] = static_cast<int>(num(get(&partial, STAT_NAMES[k]), v));
  return s;
}
std::string rollGender(const std::optional<double>& ratio, Rng& rng) {
  if (!ratio) return "N";
  return rng.next() < *ratio ? "M" : "F";
}
}  // namespace

Creature createCreature(const GameData& d, const CreateOptions& o, Rng& rng) {
  const SpeciesDef& sp = d.getSpecies(o.speciesId);
  Creature c;
  c.uid = newUid();
  c.speciesId = sp.id;
  c.nickname = o.nickname;
  c.level = o.level;
  c.exp = expForLevel(o.level);
  // same evaluation order as the reference: gender is rolled before nature
  c.gender = sp.genderLock ? *sp.genderLock : o.gender ? *o.gender : rollGender(sp.genderRatio, rng);
  if (o.nature) c.nature = *o.nature;
  else {
    const auto& ids = d.natures.ids();
    c.nature = ids[static_cast<size_t>(jsFloor(rng.next() * static_cast<double>(ids.size())))];
  }
  c.ability = o.ability ? *o.ability : (sp.abilities.empty() ? "" : sp.abilities[0]);
  c.item = o.item;
  c.evs = fullStats(0, o.evs);
  c.ivs = fullStats(31, o.ivs);
  c.friendship = BASE_FRIENDSHIP;
  std::vector<Id> ids = o.moves ? *o.moves : defaultMoves(d, sp.id, o.level);
  for (const auto& id : ids) { const MoveDef& m = d.getMove(id); c.moves.push_back({m.id, m.pp, m.pp}); }
  c.hp = calcStats(d, c).v[HP];
  return c;
}

Creature creatureFromTrainerMon(const GameData& d, const json& t, Rng& rng) {
  CreateOptions o;
  o.speciesId = idOf(t.at("speciesId"));
  o.level = static_cast<int>(num(get(t, "level"), 1));
  if (auto m = get(t, "moves")) o.moves = strList(m);
  if (auto a = get(t, "ability")) o.ability = idOf(*a);
  if (auto n = get(t, "nature")) o.nature = idOf(*n);
  if (auto i = get(t, "item")) o.item = idOf(*i);
  if (auto g = get(t, "gender")) o.gender = g->get<std::string>();
  if (auto e = get(t, "evs")) o.evs = *e;
  if (auto e = get(t, "ivs")) o.ivs = *e;
  if (auto n = get(t, "nickname")) o.nickname = n->get<std::string>();
  Creature c = createCreature(d, o, rng);
  if (auto mt = get(t, "moveTypes")) {
    OrderedMap<std::string> m;
    for (auto& [k, v] : mt->items()) m.set(k, v.get<std::string>());
    c.moveTypes = m;
  }
  if (truthy(get(t, "shiny"))) c.shiny = true;
  if (truthy(get(t, "shadow"))) c.shadow = true;
  if (auto tt = get(t, "teraType")) if (tt->is_string() && !tt->get<std::string>().empty()) c.teraType = tt->get<std::string>();
  return c;
}

std::string displayName(const GameData& d, const Creature& c) {
  return c.nickname ? *c.nickname : d.getSpecies(c.speciesId).name;
}

void healCreature(const GameData& d, Creature& c) {
  c.hp = maxHp(d, c);
  c.status.reset();
  c.sleepTurns = 0;
  if (c.hyper.value_or(false)) c.hyper = false;
  for (auto& m : c.moves) m.pp = m.maxPp;
}

Stats evYieldOf(const GameData& d, const Id& speciesId) {
  const SpeciesDef* sp = d.species.find(speciesId);
  if (sp && sp->evYield) return *sp->evYield;
  if (sp && sp->baseSpecies) if (const SpeciesDef* base = d.species.find(*sp->baseSpecies)) if (base->evYield) return *base->evYield;
  if (sp && sp->baseDexId) if (const SpeciesDef* base = d.species.find(std::to_string(*sp->baseDexId))) if (base->evYield) return *base->evYield;
  return Stats{};
}

Stats gainEvs(const GameData& d, Creature& c, const Stats& yields) {
  const json* eg = nullptr;
  if (c.item) if (const json* it = d.items.find(*c.item)) if (const json* h = get(it, "held")) eg = get(h, "evGain");
  const int bonusStat = eg ? statIndex(str(get(eg, "stat"))) : -1;
  const double bonus = eg ? num(get(eg, "bonus"), 0) : 0, mult = eg ? num(get(eg, "multiplier"), 1) : 1;
  Stats gained;
  if (c.shadow.value_or(false)) return gained;
  for (int k = 0; k < 6; ++k) {
    const double n = (yields[k] + (bonusStat == k ? bonus : 0)) * mult;
    if (n <= 0) continue;
    int total = 0;
    for (int j = 0; j < 6; ++j) total += c.evs[j];
    const int add = static_cast<int>(std::min({n, double(EV_STAT_MAX - c.evs[k]), double(EV_TOTAL_MAX - total)}));
    if (add > 0) { c.evs[k] += add; gained[k] = add; }
  }
  return gained;
}

void changeFriendship(const GameData& d, Creature& c, int by) {
  if (by > 0 && c.ball) if (const json* it = d.items.find(*c.ball)) if (const json* ball = get(*it, "capture")) by += static_cast<int>(num(get(ball, "friendlier"), 0));
  c.friendship = std::max(0, std::min(255, friendshipOf(c) + by));
}

ExpResult gainExp(const GameData& d, Creature& c, long long amount, int levelCap) {
  ExpResult r;
  if (c.level >= levelCap || c.shadow.value_or(false)) return r;
  int before = c.level;
  long long capExp = expForLevel(levelCap);
  c.exp = std::min(c.exp + amount, capExp);
  while (c.level < levelCap && c.exp >= expForLevel(c.level + 1)) {
    int oldMax = maxHp(d, c);
    c.level++;
    changeFriendship(d, c, FRIENDSHIP_PER_LEVEL);
    c.hp += maxHp(d, c) - oldMax;
    for (const auto& l : d.getSpecies(c.speciesId).learnset) {
      bool known = std::any_of(c.moves.begin(), c.moves.end(), [&](const MoveSlot& m) { return m.id == l.move; });
      if (l.level == c.level && !known) {
        const MoveDef& mv = d.getMove(l.move);
        // a fifth move is only offered: the player picks which move to forget, or skips it
        if (c.moves.size() < 4) { c.moves.push_back({mv.id, mv.pp, mv.pp}); r.learned.push_back(mv.id); }
        else if (std::find(r.offered.begin(), r.offered.end(), mv.id) == r.offered.end()) r.offered.push_back(mv.id);
      }
    }
  }
  r.levelsGained = c.level - before;
  return r;
}

bool replaceMove(const GameData& d, Creature& c, int forget, const Id& moveId) {
  const MoveDef& mv = d.getMove(moveId);
  if (c.shadow.value_or(false) || forget < 0 || forget >= static_cast<int>(c.moves.size())) return false;
  for (const auto& m : c.moves) if (m.id == moveId) return false;
  c.moves[forget] = {mv.id, mv.pp, mv.pp};
  return true;
}

json creatureToJson(const Creature& c) {
  json j = json::object();
  auto stats = [](const Stats& s) { json o = json::object(); for (int k = 0; k < 6; ++k) o[STAT_NAMES[k]] = s[k]; return o; };
  if (!c.uid.empty()) j["uid"] = c.uid;
  j["speciesId"] = c.speciesId;
  if (c.nickname) j["nickname"] = *c.nickname;
  j["level"] = c.level;
  j["exp"] = c.exp;
  j["gender"] = c.gender;
  j["nature"] = c.nature;
  j["ability"] = c.ability;
  j["item"] = c.item ? json(*c.item) : json(nullptr);
  j["evs"] = stats(c.evs);
  j["ivs"] = stats(c.ivs);
  json mv = json::array();
  for (const auto& m : c.moves) mv.push_back({{"id", m.id}, {"pp", m.pp}, {"maxPp", m.maxPp}});
  j["moves"] = mv;
  j["hp"] = c.hp;
  j["status"] = c.status ? json(*c.status) : json(nullptr);
  if (c.friendship) j["friendship"] = *c.friendship;
  if (c.ball) j["ball"] = *c.ball;
  if (c.moveTypes) { json o = json::object(); for (auto& [k, v] : *c.moveTypes) o[k] = v; j["moveTypes"] = o; }
  if (c.shiny) j["shiny"] = *c.shiny;
  if (c.shadow) j["shadow"] = *c.shadow;
  if (c.hyper) j["hyper"] = *c.hyper;
  if (c.teraType) j["teraType"] = *c.teraType;
  if (c.sleepTurns) j["sleepTurns"] = *c.sleepTurns;
  if (c.ot) j["ot"] = {{"name", c.ot->name}, {"id", c.ot->id}};
  if (c.met) j["met"] = {{"map", c.met->map}, {"level", c.met->level}};
  if (c.mintNature) j["mintNature"] = *c.mintNature;
  return j;
}

Creature creatureFromJson(const json& j) {
  Creature c;
  c.uid = str(get(j, "uid"));
  c.speciesId = idOf(j.at("speciesId"));
  if (auto n = get(j, "nickname")) c.nickname = n->get<std::string>();
  c.level = static_cast<int>(num(get(j, "level"), 1));
  c.exp = static_cast<long long>(num(get(j, "exp"), 0));
  c.gender = str(get(j, "gender"), "N");
  c.nature = idOf(j.at("nature"));
  c.ability = str(get(j, "ability"));
  if (auto i = get(j, "item")) c.item = idOf(*i);
  c.evs = fullStats(0, j.value("evs", json::object()));
  c.ivs = fullStats(31, j.value("ivs", json::object()));
  if (auto mv = get(j, "moves"))
    for (auto& m : *mv) c.moves.push_back({idOf(m.at("id")), static_cast<int>(num(get(m, "pp"), 0)), static_cast<int>(num(get(m, "maxPp"), 0))});
  c.hp = static_cast<int>(num(get(j, "hp"), 0));
  if (auto s = get(j, "status")) c.status = s->get<std::string>();
  if (auto s = get(j, "sleepTurns")) c.sleepTurns = s->get<int>();
  if (auto s = get(j, "shiny")) c.shiny = s->get<bool>();
  if (auto s = get(j, "shadow")) c.shadow = s->get<bool>();
  if (auto s = get(j, "hyper")) c.hyper = s->get<bool>();
  if (auto tt = get(j, "teraType")) if (tt->is_string()) c.teraType = tt->get<std::string>();
  if (auto f = get(j, "friendship")) c.friendship = f->get<int>();
  if (auto b = get(j, "ball")) if (b->is_string()) c.ball = b->get<std::string>();
  if (auto mt = get(j, "moveTypes")) { OrderedMap<std::string> m; for (auto& [k, v] : mt->items()) m.set(k, v.get<std::string>()); c.moveTypes = m; }
  if (auto o = get(j, "ot")) c.ot = Creature::Trainer{str(get(o, "name")), static_cast<long long>(num(get(o, "id"), 0))};
  if (auto m = get(j, "met")) c.met = Creature::Met{idOf(m->at("map")), static_cast<int>(num(get(m, "level"), 1))};
  if (auto m = get(j, "mintNature")) c.mintNature = idOf(*m);
  return c;
}

}  // namespace ashveil
