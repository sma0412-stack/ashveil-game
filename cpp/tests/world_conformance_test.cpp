// Replays the world-layer reference cases recorded from the TypeScript build
// (tools/export-conformance-world.mts): scripts, game-state rules, evolution, encounters,
// waystones and saves. The C++ results must match exactly.
//
//   world_conformance_test <repo root>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <sstream>

#include "ashveil/training.h"
#include "ashveil/world.h"

using namespace ashveil;

namespace {

nlohmann::json plain(const json& j) { return nlohmann::json::parse(j.dump()); }

void stripUids(nlohmann::json& j) {
  if (j.is_object()) { j.erase("uid"); for (auto& [k, v] : j.items()) stripUids(v); }
  else if (j.is_array()) for (auto& v : j) stripUids(v);
}
nlohmann::json clean(const json& j) { nlohmann::json p = plain(j); stripUids(p); return p; }

json requestToJson(const ScriptRequest& r) {
  json j;
  switch (r.kind) {
    case ScriptRequest::Say: j = {{"kind", "say"}, {"text", r.text}}; if (r.speaker) j["speaker"] = *r.speaker; break;
    case ScriptRequest::Choice: j = {{"kind", "choice"}, {"text", r.text}, {"options", r.options}}; break;
    case ScriptRequest::Battle: j = {{"kind", "battle"}, {"trainerId", r.trainerId}}; if (r.secondId) j["secondId"] = *r.secondId; if (r.partnerId) j["partnerId"] = *r.partnerId; break;
    case ScriptRequest::BossBattle: j = {{"kind", "bossBattle"}, {"bossId", r.bossId}}; if (r.partnerId) j["partnerId"] = *r.partnerId; break;
    case ScriptRequest::Warp: j = {{"kind", "warp"}, {"map", r.map}, {"x", r.x}, {"y", r.y}}; break;
    case ScriptRequest::Shop: j = {{"kind", "shop"}, {"shopId", r.shopId}}; break;
    case ScriptRequest::Service: j = {{"kind", "service"}, {"service", r.service}, {"inherited", r.inherited}}; break;
    case ScriptRequest::Effect: j = {{"kind", "effect"}, {"effect", r.effect}}; break;
    case ScriptRequest::Sheet: j = {{"kind", "sheet"}, {"trainerId", r.trainerId}}; break;
  }
  return j;
}

json targetsToJson(const std::vector<FastTravelTarget>& ts) {
  json a = json::array();
  for (auto& t : ts) a.push_back({{"node", t.node}, {"map", t.map}, {"x", t.x}, {"y", t.y}, {"name", t.name}});
  return a;
}

json waystoneToJson(const WaystoneResult& r) {
  switch (r.kind) {
    case WaystoneResult::Blocked: return {{"kind", "blocked"}, {"node", r.node}, {"text", r.text}};
    case WaystoneResult::NoCarrier: return {{"kind", "noCarrier"}, {"node", r.node}, {"newlyAttuned", r.newlyAttuned}};
    default: return {{"kind", "ready"}, {"node", r.node}, {"newlyAttuned", r.newlyAttuned}, {"targets", targetsToJson(r.targets)}};
  }
}

}  // namespace

int main(int argc, char** argv) {
  std::string root = argc > 1 ? argv[1] : ".";
  std::ifstream f(root + "/cpp/tests/conformance/world-cases.json");
  if (!f) { std::cerr << "world-cases.json not found under " << root << "\n"; return 2; }
  std::stringstream ss;
  ss << f.rdbuf();
  json cases = json::parse(ss.str());

  std::map<std::string, std::unique_ptr<GameData>> datasets;
  auto dataFor = [&](const std::string& name) -> GameData& {
    auto& p = datasets[name];
    if (!p) p = std::make_unique<GameData>(GameData::fromDirectory(root + (name == "data" ? "/data" : "/tests/fixtures/data")));
    return *p;
  };

  int failures = 0;
  std::map<std::string, int> ok;
  auto fail = [&](const std::string& what, const nlohmann::json& got, const nlohmann::json& want) {
    if (++failures <= 10) std::cerr << what << "\n  got:    " << got.dump().substr(0, 1500) << "\n  expect: " << want.dump().substr(0, 1500) << "\n";
  };

  // ---- scripts
  for (const auto& sc : cases["scripts"]) {
    GameData& d = dataFor(sc["dataset"]);
    std::string where = sc["where"];
    // find the commands
    std::string mapId = where.substr(0, where.find('/'));
    std::string rest = where.substr(where.find('/') + 1);
    std::string kind = rest.substr(0, rest.find('/')), id = rest.substr(rest.find('/') + 1);
    const json* cmds = get(sc, "cmds");  // a script that isn't in the data comes with its commands
    if (!cmds) for (auto& e : d.getMap(mapId)[kind == "npc" ? "npcs" : "triggers"]) if (str(get(e, "id")) == id) cmds = &e["script"];
    if (!cmds) { fail("script not found: " + where, nullptr, nullptr); continue; }

    GameState s = GameState::fromJson(sc["start"]);
    s.bind(d);
    ScriptRunner run(*cmds, s, d);
    auto st = run.start();
    bool good = true;
    for (const auto& step : sc["trace"]) {
      if (step.contains("done")) {
        std::string want = step["done"];
        std::string got = st == ScriptRunner::Status::Done ? "done" : st == ScriptRunner::Status::Aborted ? "aborted" : "waiting";
        if (got != want) { fail("script " + where + " ended " + got, nullptr, plain(step)); good = false; }
        break;
      }
      if (st != ScriptRunner::Status::Waiting) { fail("script " + where + " ended early", nullptr, plain(step)); good = false; break; }
      if (plain(requestToJson(run.request())) != plain(step["request"])) { fail("script " + where + " request", plain(requestToJson(run.request())), plain(step["request"])); good = false; break; }
      const json& in = step["input"];
      st = run.resume(in.is_boolean() ? (in.get<bool>() ? 1 : 0) : in.is_number() ? in.get<int>() : 0);
    }
    if (good && clean(s.toJson()) != clean(sc["end"])) { fail("script " + where + " end state", clean(s.toJson()), clean(sc["end"])); good = false; }
    if (good) ok["scripts"]++;
  }

  // ---- game-state rules
  for (const auto& c : cases["states"]) {
    GameData& d = dataFor(c["dataset"]);
    GameState s = GameState::fromJson(c["start"]);
    s.bind(d);
    bool good = true;
    for (const auto& op : c["ops"]) {
      std::string o = op["op"];
      if (o == "addRep") s.addRep(op["faction"], op["value"].get<long long>());
      else if (o == "addVar") s.addVar(op["key"], op["value"].get<long long>());
      else if (o == "setChapter") { bool r = s.setChapter(d, op["chapter"].get<int>()); if (r != op["result"].get<bool>()) { fail("setChapter result", r, plain(op)); good = false; } }
      else if (o == "removeItem") { bool r = s.removeItem(op["item"].get<std::string>(), op["qty"].get<long long>()); if (r != op["result"].get<bool>()) { fail("removeItem result", r, plain(op)); good = false; } }
      else if (o == "payLoss") { const long long r = s.payLoss(d); if (r != op["result"].get<long long>()) { fail("payLoss result", r, plain(op)); good = false; } }
      else if (o == "buy" || o == "sell") {
        nlohmann::json stock = s.shopStock(d, op["shop"].get<std::string>());
        if (stock != plain(op["stock"])) { fail("shopStock", stock, plain(op["stock"])); good = false; }
        std::string r = o == "buy" ? s.buy(d, op["item"].get<std::string>(), op["qty"].get<long long>()) : s.sell(d, op["item"].get<std::string>(), op["qty"].get<long long>());
        nlohmann::json got = r.empty() ? nlohmann::json(nullptr) : nlohmann::json(r);
        if (got != plain(op["result"])) { fail(o + " result", got, plain(op["result"])); good = false; }
      }
    }
    for (const auto& ch : c["checks"])
      if (s.checkCondition(ch["cond"]) != ch["result"].get<bool>()) { fail("check", !ch["result"].get<bool>(), plain(ch)); good = false; }
    if (c.contains("battleRules")) {
      BattleOptions o;
      applyBag(d, s, o);
      nlohmann::json got = {{"tera", o.teraAllowed[0]}, {"crests", o.crests[0]}, {"snags", o.snags}, {"criticalCapture", o.criticalCapture}, {"caught", o.caught}};
      if (got != plain(c["battleRules"])) { fail("battleRules", got, plain(c["battleRules"])); good = false; }
    }
    if (s.catchUpLevel(d) != c["catchUpLevel"].get<int>()) { fail("catchUpLevel", s.catchUpLevel(d), plain(c["catchUpLevel"])); good = false; }
    if (s.levelCap(d) != c["levelCap"].get<int>()) { fail("levelCap", s.levelCap(d), plain(c["levelCap"])); good = false; }
    for (const auto& t : c["tiers"]) {
      const json* tier = s.repTier(t["faction"]);
      nlohmann::json got = tier ? nlohmann::json(str(get(*tier, "id"))) : nlohmann::json(nullptr);
      if (got != plain(t["tier"])) { fail("repTier " + t["faction"].get<std::string>(), got, plain(t["tier"])); good = false; }
    }
    if (c.contains("quests")) {
      nlohmann::json got = nlohmann::json::array();
      for (const auto& q : questStatuses(d, s)) got.push_back({{"id", q.id}, {"state", q.state}, {"next", q.next}, {"done", q.done}});
      if (got != plain(c["quests"])) { fail("quests", got, plain(c["quests"])); good = false; }
    }
    if (clean(s.toJson()) != clean(c["end"])) { fail("state end", clean(s.toJson()), clean(c["end"])); good = false; }
    if (good) ok["states"]++;
  }

  // ---- evolution
  for (const auto& c : cases["evolutions"]) {
    GameData& d = dataFor(c["dataset"]);
    Creature cr = creatureFromJson(c["creature"]);
    EvoTrigger t;
    const json& tj = c["trigger"];
    if (tj["kind"] == "item") { t.kind = EvoTrigger::Item; t.item = tj["item"].get<std::string>(); }
    else if (auto sw = get(tj, "switches")) for (auto& [k, v] : sw->items()) t.switches.set(k, v.get<bool>());
    auto r = tryEvolve(d, cr, t);
    json got = r ? json{{"from", r->from}, {"to", r->to}, {"learned", r->learned}, {"offered", r->offered}} : json(nullptr);
    bool good = true;
    if (plain(got) != plain(c["result"])) { fail("evolution result", plain(got), plain(c["result"])); good = false; }
    if (clean(creatureToJson(cr)) != clean(c["after"])) { fail("evolution creature", clean(creatureToJson(cr)), clean(c["after"])); good = false; }
    if (good) ok["evolutions"]++;
  }

  // ---- medicine outside battle
  for (const auto& c : cases["medicine"]) {
    GameData& d = dataFor(c["dataset"]);
    Creature cr = creatureFromJson(c["creature"]);
    const auto lines = treat(d, c["item"].get<std::string>(), cr, c["name"].get<std::string>(), c["move"].get<int>());
    const nlohmann::json got = lines ? nlohmann::json(*lines) : nlohmann::json(nullptr);
    bool good = true;
    if (got != plain(c["lines"])) { fail("medicine " + c["item"].get<std::string>(), got, plain(c["lines"])); good = false; }
    if (clean(creatureToJson(cr)) != clean(c["after"])) { fail("creature after medicine " + c["item"].get<std::string>(), clean(creatureToJson(cr)), clean(c["after"])); good = false; }
    if (good) ok["medicine"]++;
  }

  // ---- preparing between battles
  for (const auto& c : cases["training"]) {
    GameData& d = dataFor(c["dataset"]);
    Creature cr = creatureFromJson(c["creature"]);
    bool good = true;
    for (const auto& op : c["ops"]) {
      const std::string o = op["op"];
      nlohmann::json got;
      if (o == "remember") got = rememberable(d, cr, op["inherited"].get<bool>());
      else if (o == "tablet") { const std::string r = tabletFails(d, cr, op["move"].get<std::string>()); if (!r.empty()) got = r; }
      else if (o == "learn") got = learnMove(d, cr, op["move"].get<std::string>(), op["forget"].get<int>());
      else if (o == "catchUp") { const ExpResult r = catchUp(d, cr, op["level"].get<int>(), op["cap"].get<int>()); got = {{"levelsGained", r.levelsGained}, {"learned", r.learned}, {"offered", r.offered}}; }
      else if (o == "train") got = train(d, cr, op["stat"].get<int>(), op["value"].get<int>());
      else if (o == "ability") { if (auto a = newAbility(d, cr, op["item"])) { got = *a; cr.ability = *a; } }
      if (got != plain(op["result"])) { fail("training " + o, got, plain(op)); good = false; }
    }
    if (clean(creatureToJson(cr)) != clean(c["after"])) { fail("creature after training", clean(creatureToJson(cr)), clean(c["after"])); good = false; }
    if (good) ok["training"]++;
  }

  // ---- encounters
  for (const auto& c : cases["encounters"]) {
    GameData& d = dataFor(c["dataset"]);
    GameState s = GameState::fresh(d);
    for (auto& p : c["party"]) s.d.party.push_back(creatureFromJson(p));
    SeededRng rng(static_cast<uint32_t>(c["seed"].get<long long>()));
    bool good = true;
    for (const auto& want : c["rolls"]) {
      auto w = truthy(get(c, "sure")) ? pickWild(d, c["map"].get<std::string>(), rng) : rollEncounter(d, s, c["map"].get<std::string>(), rng);
      nlohmann::json got = w ? clean(creatureToJson(*w)) : nlohmann::json(nullptr);
      if (got != clean(want)) { fail("encounter on " + c["map"].get<std::string>(), got, clean(want)); good = false; break; }
    }
    if (good) ok["encounters"]++;
  }

  // ---- waystones
  for (const auto& c : cases["waystones"]) {
    GameData& d = dataFor(c["dataset"]);
    GameState s = GameState::fromJson(c["start"]);
    s.bind(d);
    bool good = true;
    if (plain(targetsToJson(fastTravelTargets(d, s))) != plain(c["targets"])) { fail("fast travel targets", plain(targetsToJson(fastTravelTargets(d, s))), plain(c["targets"])); good = false; }
    for (const auto& u : c["uses"]) {
      json got = waystoneToJson(useWaystone(d, s, u["node"].get<std::string>()));
      if (plain(got) != plain(u["result"])) { fail("useWaystone", plain(got), plain(u["result"])); good = false; }
    }
    if (clean(s.toJson()) != clean(c["end"])) { fail("waystone end state", clean(s.toJson()), clean(c["end"])); good = false; }
    if (good) ok["waystones"]++;
  }

  // ---- saves written by the TypeScript build, plus round trips and damaged files
  for (const auto& c : cases["saves"]) {
    bool good = true;
    try {
      GameState s = deserializeSave(c["text"].get<std::string>());
      if (plain(s.toJson()) != plain(c["state"])) { fail("save load", plain(s.toJson()), plain(c["state"])); good = false; }
      GameState back = deserializeSave(serializeSave(s));
      if (plain(back.toJson()) != plain(s.toJson())) { fail("save round trip", plain(back.toJson()), plain(s.toJson())); good = false; }
      std::string damaged = c["text"].get<std::string>();
      json env = json::parse(damaged);
      std::string payload = env["payload"];
      payload[payload.size() / 2] = payload[payload.size() / 2] == 'a' ? 'b' : 'a';
      env["payload"] = payload;
      try { deserializeSave(env.dump()); fail("damaged save was accepted", nullptr, nullptr); good = false; }
      catch (const std::runtime_error& e) { if (std::string(e.what()).find("checksum") == std::string::npos) { fail(std::string("wrong error: ") + e.what(), nullptr, nullptr); good = false; } }
    } catch (const std::exception& e) {
      fail(std::string("save threw: ") + e.what(), nullptr, nullptr);
      good = false;
    }
    if (good) ok["saves"]++;
  }
  for (auto [text, msg] : std::vector<std::pair<std::string, std::string>>{
           {"not json", "not valid JSON"}, {"{\"format\":\"other\"}", "Not a save file"},
           {"{\"format\":\"tamer-save\",\"version\":3,\"checksum\":\"" + saveChecksum("{}") + "\",\"payload\":\"{}\"}", "newer than this build"}}) {
    try { deserializeSave(text); fail("bad save accepted: " + text, nullptr, nullptr); }
    catch (const std::runtime_error& e) { if (std::string(e.what()).find(msg) == std::string::npos) fail(std::string("wrong error: ") + e.what(), nullptr, msg); }
  }

  for (auto& [k, v] : ok) std::cout << k << " " << v << "/" << cases[k].size() << "\n";
  if (failures) { std::cerr << failures << " mismatches\n"; return 1; }
  std::cout << "world conformance OK\n";
  return 0;
}
