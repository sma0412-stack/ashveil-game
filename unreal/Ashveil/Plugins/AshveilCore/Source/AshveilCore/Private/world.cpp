#include "ashveil/world.h"

#include "ashveil/training.h"

#include <algorithm>
#include <chrono>
#include <stdexcept>
#include <cstdio>
#include <ctime>

namespace ashveil {

// ======================================================================= scripts
ScriptRunner::ScriptRunner(const json& commands, GameState& state, const GameData& data) : state_(state), data_(data) {
  state_.bind(data);
  stack_.push_back({&commands, 0});
}

ScriptRunner::Status ScriptRunner::start() { return run(); }

/** A line about something the script just did. */
ScriptRunner::Status ScriptRunner::tell(const json& command, std::string text) {
  request_ = ScriptRequest{};
  request_.kind = ScriptRequest::Say;
  request_.text = std::move(text);
  pending_ = &command;
  return status_ = Status::Waiting;
}

ScriptRunner::Status ScriptRunner::resume(int input) {
  if (status_ != Status::Waiting || !pending_) return status_;
  const json& c = *pending_;
  pending_ = nullptr;
  std::string cmd = str(get(c, "cmd"));
  if (cmd == "choice") {
    if (input >= 0 && input < static_cast<int>(open_.size())) {
      if (const json* then = get(*open_[input], "then")) stack_.push_back({then, 0});
    }
  } else if (cmd == "battle" || cmd == "bossBattle") {
    if (!input) { status_ = Status::Aborted; stack_.clear(); return status_; }
    if (auto ws = get(c, "winSwitch")) if (truthy(ws)) state_.setSwitch(ws->get<std::string>(), true);
  }
  return run();
}

ScriptRunner::Status ScriptRunner::run() {
  while (!stack_.empty()) {
    Frame& f = stack_.back();
    if (!f.cmds || !f.cmds->is_array() || f.pc >= f.cmds->size()) { stack_.pop_back(); continue; }
    const json& c = (*f.cmds)[f.pc++];
    std::string cmd = str(get(c, "cmd"));
    if (cmd == "say") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Say;
      request_.text = str(get(c, "text"));
      if (auto sp = get(c, "speaker")) request_.speaker = sp->get<std::string>();
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "choice") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Choice;
      request_.text = str(get(c, "text"));
      open_.clear();
      for (auto& o : c["options"]) {
        const json* when = get(o, "if");
        if (when && !state_.checkCondition(*when)) continue;
        open_.push_back(&o);
        request_.options.push_back(str(get(o, "label")));
      }
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "setSwitch") state_.setSwitch(str(get(c, "key")), c["value"].get<bool>());
    else if (cmd == "setVar") state_.setVar(str(get(c, "key")), static_cast<long long>(num(get(c, "value"), 0)));
    else if (cmd == "addVar") state_.addVar(str(get(c, "key")), static_cast<long long>(num(get(c, "value"), 0)));
    else if (cmd == "addRep") state_.addRep(str(get(c, "faction")), static_cast<long long>(num(get(c, "value"), 0)));
    else if (cmd == "unlockFastTravel") state_.unlockFastTravel(str(get(c, "node")));
    else if (cmd == "setChapter") state_.setChapter(data_, static_cast<int>(num(get(c, "chapter"), 0)));
    else if (cmd == "giveItem") {
      const Id item = idOf(c.at("item"));
      const long long qty = static_cast<long long>(num(get(c, "qty"), 1));
      state_.addItem(item, qty);
      return tell(c, "Got " + str(get(data_.getItem(item), "name")) + (qty > 1 ? " x" + std::to_string(qty) : "") + "!");
    } else if (cmd == "giveCreature") {
      SeededRng rng(static_cast<uint32_t>(state_.d.rngSeed + static_cast<long long>(state_.d.party.size() + state_.d.box.size())));
      CreateOptions o;
      o.speciesId = idOf(c.at("speciesId"));
      o.level = static_cast<int>(num(get(c, "level"), 1));
      if (auto it = get(c, "item")) o.item = idOf(*it);
      if (auto n = get(c, "nickname")) o.nickname = n->get<std::string>();
      if (auto m = get(c, "moves")) o.moves = strList(m);
      const bool boxed = state_.d.party.size() >= 6;
      Creature made = createCreature(data_, o, rng);
      const std::string name = displayName(data_, made);
      state_.addCreature(std::move(made));
      return tell(c, name + (boxed ? " was sent to the box." : " joined your team!"));
    } else if (cmd == "heal") {
      for (auto& p : state_.d.party) healCreature(data_, p);
      state_.d.respawn = Respawn{state_.d.position.map, state_.d.position.x, state_.d.position.y};
    } else if (cmd == "partner") {
      auto t = get(c, "trainer");
      state_.d.partner = t ? std::optional<Id>(idOf(*t)) : std::nullopt;
    } else if (cmd == "puzzle") state_.setPuzzle(str(get(c, "key")), str(get(c, "state")));
    else if (cmd == "service") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Service;
      request_.service = str(get(c, "service"));
      request_.inherited = truthy(get(c, "inherited"));
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "effect") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Effect;
      request_.effect = str(get(c, "effect"));
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "sheet") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Sheet;
      request_.trainerId = idOf(c.at("trainer"));
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "shop") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Shop;
      request_.shopId = idOf(c.at("shop"));
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "warp") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Warp;
      request_.map = idOf(c.at("map"));
      request_.x = num(get(c, "x"), 0);
      request_.y = num(get(c, "y"), 0);
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "battle") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::Battle;
      request_.trainerId = idOf(c.at("trainer"));
      if (auto t = get(c, "second")) request_.secondId = idOf(*t);
      // whoever travels along joins in, unless there is just one creature to fight; "partner": null keeps them out of it
      if (auto it = c.find("partner"); it != c.end()) { if (!it->is_null()) request_.partnerId = idOf(*it); }
      else if (request_.secondId || data_.getTrainer(request_.trainerId).at("party").size() > 1) request_.partnerId = state_.d.partner;
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "bossBattle") {
      request_ = ScriptRequest{};
      request_.kind = ScriptRequest::BossBattle;
      request_.bossId = idOf(c.at("boss"));
      if (auto t = get(c, "partner")) request_.partnerId = idOf(*t);
      pending_ = &c;
      return status_ = Status::Waiting;
    } else if (cmd == "if") {
      const json* branch = state_.checkCondition(c["cond"]) ? get(c, "then") : get(c, "else");
      if (branch) stack_.push_back({branch, 0});
    }
  }
  return status_ = Status::Done;
}

// ======================================================================= saves
std::string saveChecksum(const std::string& s) {
  uint32_t h = 0x811c9dc5u;
  auto mix = [&](uint32_t unit) { h ^= unit; h *= 0x01000193u; };
  for (size_t i = 0; i < s.size();) {
    unsigned char c = static_cast<unsigned char>(s[i]);
    uint32_t cp;
    int len;
    if (c < 0x80) { cp = c; len = 1; }
    else if ((c >> 5) == 0x6) { cp = c & 0x1f; len = 2; }
    else if ((c >> 4) == 0xe) { cp = c & 0x0f; len = 3; }
    else { cp = c & 0x07; len = 4; }
    for (int k = 1; k < len && i + k < s.size(); ++k) cp = (cp << 6) | (static_cast<unsigned char>(s[i + k]) & 0x3f);
    i += len;
    if (cp >= 0x10000) { cp -= 0x10000; mix(0xD800 + (cp >> 10)); mix(0xDC00 + (cp & 0x3ff)); }
    else mix(cp);
  }
  char buf[9];
  std::snprintf(buf, sizeof buf, "%08x", h);
  return buf;
}

std::string serializeSave(const GameState& state, const std::string& savedAtIso) {
  std::string at = savedAtIso;
  if (at.empty()) {
    auto now = std::chrono::system_clock::now();
    std::time_t t = std::chrono::system_clock::to_time_t(now);
    auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()).count() % 1000;
    std::tm tm{};
#if defined(_WIN32)
    gmtime_s(&tm, &t);
#else
    gmtime_r(&t, &tm);
#endif
    char buf[64];
    std::snprintf(buf, sizeof buf, "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec, static_cast<int>(ms));
    at = buf;
  }
  std::string payload = state.toJson().dump();
  json env = {{"format", "tamer-save"}, {"version", SAVE_VERSION}, {"savedAt", at}, {"checksum", saveChecksum(payload)}, {"payload", payload}};
  return env.dump();
}

GameState deserializeSave(const std::string& text) {
  json env;
  try { env = json::parse(text); } catch (...) { throw std::runtime_error("Save file is not valid JSON"); }
  if (str(get(env, "format")) != "tamer-save" || !get(env, "payload") || !env["payload"].is_string()) throw std::runtime_error("Not a save file");
  const std::string& payload = env["payload"].get_ref<const std::string&>();
  if (saveChecksum(payload) != str(get(env, "checksum"))) throw std::runtime_error("Save file checksum mismatch (corrupted or edited)");
  json d = json::parse(payload);
  int v = static_cast<int>(num(get(env, "version"), 0));
  while (v < SAVE_VERSION) {
    if (v == 1) {
      // v1 stored the tile the player stood on; v2 stores the player's centre in tile units
      if (d.contains("position") && d["position"].is_object()) {
        d["position"]["x"] = num(get(d["position"], "x"), 0) + 0.5;
        d["position"]["y"] = num(get(d["position"], "y"), 0) + 0.5;
      }
    } else throw std::runtime_error("No migration from save version " + std::to_string(v));
    v++;
  }
  if (v > SAVE_VERSION) throw std::runtime_error("Save version " + std::to_string(v) + " is newer than this build (" + std::to_string(SAVE_VERSION) + ")");
  for (const char* k : {"switches", "variables", "reputation", "fastTravel", "chapter", "party", "bag", "position"})
    if (!d.contains(k)) throw std::runtime_error(std::string("Save is missing \"") + k + "\"");
  d["version"] = SAVE_VERSION;
  return GameState::fromJson(d);
}

// ======================================================================= evolution
const json* findEvolution(const GameData& d, const Creature& c, const EvoTrigger& t) {
  if (c.shadow.value_or(false)) return nullptr;
  if (t.kind == EvoTrigger::LevelUp && c.item) {
    const json* held = get(d.items.find(*c.item), "blocksEvolution");
    if (held && ((held->is_boolean() && held->get<bool>()) || (held->is_array() && std::any_of(held->begin(), held->end(), [&](const json& x) { return idOf(x) == c.speciesId; })))) return nullptr;
  }
  for (const auto& e : d.getSpecies(c.speciesId).evolutions) {
    if (!d.species.has(idOf(e.at("to")))) continue;
    if (auto n = get(e, "natures")) if (std::none_of(n->begin(), n->end(), [&](const json& x) { return idOf(x) == c.nature; })) continue;
    if (auto g = get(e, "gender")) if (str(g) != c.gender) continue;
    if (auto k = get(e, "knows")) if (std::none_of(c.moves.begin(), c.moves.end(), [&](const auto& m) { return m.id == idOf(*k); })) continue;
    std::string method = str(get(e, "method"));
    double level = num(get(e, "level"), 1);
    if (method == "level" || method == "level_gender") { if (t.kind == EvoTrigger::LevelUp && c.level >= level) return &e; }
    else if (method == "happiness") { if (t.kind == EvoTrigger::LevelUp && friendshipOf(c) >= num(get(e, "happiness"), 220)) return &e; }
    else if (method == "item") { if (t.kind == EvoTrigger::Item && get(e, "item") && t.item == idOf(*get(e, "item"))) return &e; }
    else if (method == "flag") {
      const json* flag = get(e, "flag");
      if (t.kind == EvoTrigger::LevelUp && truthy(flag)) { auto on = t.switches.ptr(flag->get<std::string>()); if (on && *on) return &e; }
    }
  }
  return nullptr;
}

std::vector<Id> evolve(const GameData& d, Creature& c, const json& evo, std::vector<Id>* offered) {
  const SpeciesDef& from = d.getSpecies(c.speciesId);
  const SpeciesDef& to = d.getSpecies(idOf(evo.at("to")));
  int damage = maxHp(d, c) - c.hp;
  bool wasHidden = from.hiddenAbility && !from.hiddenAbility->empty() && c.ability == *from.hiddenAbility;
  auto it = std::find(from.abilities.begin(), from.abilities.end(), c.ability);
  int slot = it == from.abilities.end() ? 0 : static_cast<int>(it - from.abilities.begin());
  bool inList = it != from.abilities.end();
  c.speciesId = to.id;
  if (wasHidden && to.hiddenAbility && !to.hiddenAbility->empty()) c.ability = *to.hiddenAbility;
  else if (inList || wasHidden) {
    int idx = std::min(slot, static_cast<int>(to.abilities.size()) - 1);
    if (idx >= 0) c.ability = to.abilities[idx];
  }
  if (to.genderLock) c.gender = *to.genderLock;
  c.hp = std::max(1, maxHp(d, c) - damage);

  std::vector<Id> learned;
  auto teach = [&](const Id& id) {
    bool known = std::any_of(c.moves.begin(), c.moves.end(), [&](const MoveSlot& m) { return m.id == id; });
    if (known || !d.moves.has(id)) return;
    const MoveDef& mv = d.getMove(id);
    MoveSlot entry{mv.id, mv.pp, mv.pp};
    if (c.moves.size() < 4) { c.moves.push_back(entry); learned.push_back(id); }
    else if (offered && std::find(offered->begin(), offered->end(), id) == offered->end()) offered->push_back(id);
  };
  if (auto m = get(evo, "onEvolveMove")) if (truthy(m)) teach(idOf(*m));
  for (const auto& l : to.learnset) if (l.level == 0) teach(l.move);
  return learned;
}

std::optional<EvoResult> tryEvolve(const GameData& d, Creature& c, const EvoTrigger& t) {
  const json* evo = findEvolution(d, c, t);
  if (!evo) return std::nullopt;
  EvoResult r;
  r.from = c.speciesId;
  r.learned = evolve(d, c, *evo, &r.offered);
  r.to = c.speciesId;
  return r;
}

void applyBag(const GameData& d, const GameState& s, BattleOptions& o) {
  o.crests[0].clear();
  for (const auto& [id, n] : s.d.bag) {
    const json* it = n > 0 ? d.items.find(id) : nullptr;
    if (!it) continue;
    if (truthy(get(*it, "enablesTera"))) o.teraAllowed[0] = true;
    if (get(*it, "crest") && str(get(*it, "category")) == "key") o.crests[0].push_back(id);
    if (truthy(get(*it, "snags"))) o.snags = true;
    o.criticalCapture = std::max(o.criticalCapture, num(get(*it, "criticalCapture"), 1));
  }
  o.caught = s.caughtDex(d);
}

// ======================================================================= overworld rules
std::optional<Creature> rollEncounter(const GameData& d, const GameState& s, const Id& mapId, Rng& rng) {
  const json* enc = get(d.getMap(mapId), "encounters");
  if (!enc) return std::nullopt;
  if (!std::any_of(s.d.party.begin(), s.d.party.end(), [](const Creature& c) { return c.hp > 0; })) return std::nullopt;
  if (rng.next() >= num(get(enc, "rate"), 0)) return std::nullopt;
  return pickWild(d, mapId, rng);
}

std::optional<Creature> pickWild(const GameData& d, const Id& mapId, Rng& rng) {
  const json* enc = get(d.getMap(mapId), "encounters");
  if (!enc) return std::nullopt;
  const json& table = (*enc)["table"];
  double total = 0;
  for (auto& e : table) total += num(get(e, "weight"), 0);
  double r = rng.next() * total;
  for (auto& e : table) {
    r -= num(get(e, "weight"), 0);
    if (r < 0) {
      CreateOptions o;
      o.speciesId = idOf(e.at("speciesId"));
      o.level = randInt(rng, static_cast<int>(num(get(e, "minLevel"), 1)), static_cast<int>(num(get(e, "maxLevel"), 1)));
      o.ability = wildAbility(d, o.speciesId, rng);
      Creature wild = createCreature(d, o, rng);
      if (auto rare = get(d.progression, "wildItem")) if (rng.next() < num(get(*rare, "chance"), 0)) wild.item = idOf(rare->at("item"));
      return wild;
    }
  }
  return std::nullopt;
}

std::optional<Creature> EncounterMeter::addDistance(const GameData& d, const GameState& s, const Id& mapId, double moved, bool onGrass, Rng& rng) {
  if (!onGrass || !get(d.getMap(mapId), "encounters")) return std::nullopt;
  distance_ += moved;
  while (distance_ >= ENCOUNTER_DISTANCE) {
    distance_ -= ENCOUNTER_DISTANCE;
    if (auto enc = rollEncounter(d, s, mapId, rng)) { distance_ = 0; return enc; }
  }
  return std::nullopt;
}

const json* TriggerTracker::update(GameState& s, const json& map, const std::vector<std::string>& insideIds, bool running) {
  std::set<std::string> ids(insideIds.begin(), insideIds.end());
  for (auto it = ranIn_.begin(); it != ranIn_.end();) it = ids.count(*it) ? std::next(it) : ranIn_.erase(it);
  const json* fired = nullptr;
  if (auto trigs = get(map, "triggers")) {
    for (auto& t : *trigs) {
      std::string id = str(get(t, "id"));
      if (!ids.count(id)) continue;
      if (fired) break;
      bool entering = !inside_.count(id);
      bool onEnter = str(get(t, "on")) == "enter";
      bool onRun = !onEnter;
      bool want = onEnter ? entering : running && !ranIn_.count(id);
      if (!want) continue;
      std::string onceKey = "trigger:" + idOf(map.at("id")) + ":" + id;
      bool once = truthy(get(t, "once"));
      if (once && s.getSwitch(onceKey)) continue;
      if (auto rq = get(t, "requires")) if (!s.checkCondition(*rq)) continue;
      if (once) s.setSwitch(onceKey, true);
      if (onRun) ranIn_.insert(id);
      fired = &t;
    }
  }
  inside_ = ids;
  return fired;
}

void TriggerTracker::arrive(const json& map, const std::vector<std::string>& insideIds) {
  inside_ = std::set<std::string>(insideIds.begin(), insideIds.end());
  // a scene that only happens once also starts for somebody who arrives in the middle of it
  if (auto trigs = get(map, "triggers"))
    for (auto& t : *trigs) if (truthy(get(t, "once"))) inside_.erase(str(get(t, "id")));
  ranIn_.clear();
}

bool warpAllowed(const GameState& s, const json& warp) {
  const json* rq = get(warp, "requires");
  return !rq || s.checkCondition(*rq);
}

void initPuzzles(GameState& s, const json& map) {
  if (auto pz = get(map, "puzzles"))
    for (auto& [k, p] : pz->items()) if (!s.getPuzzle(k)) s.setPuzzle(k, str(get(p, "initial")));
}

std::vector<const json*> visibleNpcs(const GameState& s, const json& map) {
  std::vector<const json*> out;
  if (auto npcs = get(map, "npcs"))
    for (auto& n : *npcs) { const json* vi = get(n, "visibleIf"); if (!vi || s.checkCondition(*vi)) out.push_back(&n); }
  return out;
}

const json* waystoneDef(const GameData& d, const std::string& node) {
  if (auto nodes = get(get(d.progression, "waystones"), "nodes"))
    for (auto& n : *nodes) if (str(get(n, "id")) == node) return &n;
  return nullptr;
}

bool waystoneBlocked(const GameData& d, const GameState& s, const std::string& node) {
  const json* bi = get(waystoneDef(d, node), "blockedIf");
  return bi && s.checkCondition(*bi);
}

bool hasWaystoneCarrier(const GameData& d, const GameState& s) {
  std::vector<std::string> line = strList(get(get(d.progression, "waystones"), "lineSpecies"));
  for (const auto& c : s.d.party)
    if (contains(line, c.speciesId) || contains(line, rootSpecies(d, c.speciesId))) return true;
  return false;
}

std::vector<FastTravelTarget> fastTravelTargets(const GameData& d, const GameState& s) {
  bool carrier = hasWaystoneCarrier(d, s);
  std::vector<FastTravelTarget> out;
  for (const auto& m : d.maps.all()) {
    const json* ft = get(m, "fastTravelNode");
    if (!ft) continue;
    std::string node = str(get(ft, "id"));
    if (!s.hasFastTravel(node)) continue;
    const json* ws = waystoneDef(d, node);
    if (ws && !(carrier && !waystoneBlocked(d, s, node))) continue;
    out.push_back({node, idOf(m.at("id")), static_cast<int>(num(get(ft, "x"), 0)), static_cast<int>(num(get(ft, "y"), 0)),
                   ws ? str(get(ws, "name")) : str(get(m, "name"))});
  }
  return out;
}

WaystoneResult useWaystone(const GameData& d, GameState& s, const std::string& node) {
  WaystoneResult r;
  r.node = node;
  if (waystoneBlocked(d, s, node)) {
    r.kind = WaystoneResult::Blocked;
    const json* bt = get(waystoneDef(d, node), "blockedText");
    r.text = bt ? bt->get<std::string>() : "The tunnel behind this waystone has collapsed.";
    return r;
  }
  r.newlyAttuned = !s.hasFastTravel(node);
  s.unlockFastTravel(node);
  if (!hasWaystoneCarrier(d, s)) { r.kind = WaystoneResult::NoCarrier; return r; }
  r.kind = WaystoneResult::Ready;
  for (auto& t : fastTravelTargets(d, s)) if (t.node != node) r.targets.push_back(t);
  return r;
}

}  // namespace ashveil
