// Replays the reference cases recorded from the TypeScript engine (tools/export-conformance.mts)
// and checks the C++ core produces identical creatures, battle logs and end states.
//
//   conformance_test <repo root>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <map>
#include <memory>
#include <sstream>

#include "ashveil/ai.h"
#include "ashveil/battle.h"

using namespace ashveil;

namespace {

nlohmann::json plain(const json& j) { return nlohmann::json::parse(j.dump()); }

nlohmann::json withoutUid(const json& c) {
  nlohmann::json p = plain(c);
  p.erase("uid");
  return p;
}

Action actionFromJson(const json& j) {
  Action a;
  std::string k = str(get(j, "kind"));
  a.kind = k == "switch" ? Action::Switch : k == "item" ? Action::Item : k == "capture" ? Action::Capture : k == "run" ? Action::Run : k == "call" ? Action::Call : Action::Move;
  a.slot = static_cast<int>(num(get(j, "slot"), 0));
  a.moveIndex = static_cast<int>(num(get(j, "moveIndex"), a.kind == Action::Item ? -1 : 0));
  a.partyIndex = static_cast<int>(num(get(j, "partyIndex"), 0));
  a.itemId = str(get(j, "itemId"));
  a.mega = truthy(get(j, "mega"));
  a.z = truthy(get(j, "z"));
  a.tera = truthy(get(j, "tera"));
  a.pivotTo = static_cast<int>(num(get(j, "switchTo"), -1));
  if (auto t = get(j, "target")) a.target = SlotRef{static_cast<int>(num(get(t, "side"), 0)), static_cast<int>(num(get(t, "slot"), 0))};
  return a;
}

/** Party numbers of the foes that were caught. */
std::vector<int> caughtBy(const Battle& b) {
  std::vector<int> out;
  for (const Creature* c : b.caught) for (const auto& f : b.sides[1].party) if (f->ref == c) out.push_back(f->partyIndex);
  return out;
}

}  // namespace

int main(int argc, char** argv) {
  std::string root = argc > 1 ? argv[1] : ".";
  std::ifstream f(root + "/cpp/tests/conformance/cases.json");
  if (!f) { std::cerr << "cases.json not found under " << root << "\n"; return 2; }
  std::stringstream ss;
  ss << f.rdbuf();
  json cases = json::parse(ss.str());

  std::map<std::string, std::unique_ptr<GameData>> datasets;
  auto dataFor = [&](const std::string& name) -> GameData& {
    auto& p = datasets[name];
    if (!p) p = std::make_unique<GameData>(GameData::fromDirectory(root + (name == "data" ? "/data" : "/tests/fixtures/data")));
    return *p;
  };

  int failures = 0, creaturesOk = 0, battlesOk = 0, zChosen = 0;
  const int maxReports = 8;

  for (const auto& cc : cases["creatures"]) {
    GameData& d = dataFor(cc["dataset"]);
    SeededRng rng(static_cast<uint32_t>(cc["seed"].get<long long>()));
    const json& in = cc["input"];
    CreateOptions o;
    o.speciesId = idOf(in["speciesId"]);
    o.level = in["level"].get<int>();
    if (auto n = get(in, "nature")) o.nature = n->get<std::string>();
    Creature c = createCreature(d, o, rng);
    if (withoutUid(creatureToJson(c)) != withoutUid(cc["creature"])) {
      if (++failures <= maxReports)
        std::cerr << "creature mismatch (seed " << cc["seed"] << ")\n  got:    " << withoutUid(creatureToJson(c)).dump()
                  << "\n  expect: " << withoutUid(cc["creature"]).dump() << "\n";
    } else creaturesOk++;
  }

  // CONF_PART=<i>/<n> plays only every n-th battle, starting at the i-th, so that several processes can share a long run
  int part = 0, parts = 1, index = 0, played = 0;
  if (const char* p = std::getenv("CONF_PART")) if (std::sscanf(p, "%d/%d", &part, &parts) != 2 || parts < 1 || part < 0 || part >= parts) { std::cerr << "CONF_PART should be i/n with i below n\n"; return 2; }
  for (const auto& bc : cases["battles"]) {
    ++index;
    if (index % parts != part) continue;
    ++played;
    GameData& d = dataFor(bc["dataset"]);
    std::vector<Creature> p0, p1;
    for (const auto& c : bc["p0"]) p0.push_back(creatureFromJson(c));
    for (const auto& c : bc["p1"]) p1.push_back(creatureFromJson(c));
    std::vector<Creature*> r0, r1;
    for (auto& c : p0) r0.push_back(&c);
    for (auto& c : p1) r1.push_back(&c);

    SeededRng rng(static_cast<uint32_t>(bc["seed"].get<long long>()));
    BattleOptions o;
    o.format = bc["format"];
    o.rng = &rng;
    o.wild = truthy(get(bc, "wild"));
    if (auto lc = get(bc, "levelCap")) o.levelCap = lc->get<int>();
    if (auto t = get(bc, "trainer")) o.foeTrainer = &d.getTrainer(t->get<std::string>());
    if (auto fb = get(bc, "foeBosses")) for (auto& id : *fb) o.foeBosses.push_back(id.is_null() ? nullptr : &d.getBoss(id.get<std::string>()));
    if (auto defs = get(bc, "bossDefs")) { o.foeBosses.clear(); for (auto& def : *defs) o.foeBosses.push_back(def.is_null() ? nullptr : &def); }
    if (auto hs = get(bc, "helpers")) for (auto& l : *hs) { o.helpers.emplace_back(); if (!l.is_null()) for (auto& c : l) o.helpers.back().push_back(creatureFromJson(c)); }
    for (auto [key, to] : {std::pair{"partner", &o.partner}, std::pair{"foePartner", &o.foePartner}})
      if (const json* p = get(bc, key)) *to = {&d.getTrainer(p->at("trainer").get<std::string>()), p->at("from").get<int>()};
    o.offersShift = truthy(get(bc, "offersShift"));
    if (auto t = get(bc, "startTerrain")) o.startTerrain = t->get<std::string>();
    if (auto w = get(bc, "startWeather")) o.startWeather = w->get<std::string>();
    if (auto ta = get(bc, "teraAllowed")) o.teraAllowed = {truthy(&(*ta)[0]), truthy(&(*ta)[1])};
    o.aiTerastallizesAll = truthy(get(bc, "aiTerastallizesAll"));
    o.asksWhoComesIn = truthy(get(bc, "asksWhoComesIn"));
    for (auto [key, list] : {std::pair{"foeItems", &o.foeItems}, std::pair{"caught", &o.caught}, std::pair{"places", &o.places}})
      if (const json* l = get(bc, key)) for (const json& id : *l) list->push_back(id.get<std::string>());
    o.snags = truthy(get(bc, "snags"));
    o.criticalCapture = num(get(bc, "criticalCapture"), 1);
    if (const json* cr = get(bc, "crests")) for (int s = 0; s < 2; ++s) for (const json& id : (*cr)[s]) o.crests[s].push_back(id.get<std::string>());

    std::string error;
    std::vector<Id> unused;
    Battle b(d, r0, r1, o);
    try {
      b.start();
      int n = 0, offers = 0, runs = 0, tier0 = bc["tier0"], tier1 = bc["tier1"];
      while (!b.ended && n++ < 60) {
        auto a0 = chooseActions(b, 0, tier0);
        if (auto script = get(bc, "script"))
          for (auto& s : *script)
            if (s["turn"].get<int>() == b.turn + 1 && !a0.empty() && a0[0].slot == 0) { a0[0] = actionFromJson(s["action"]); break; }
        std::vector<Action> a1;
        if (tier1 >= 3 && !get(bc, "trainer") && !get(bc, "foePartner") && !get(bc, "foeItems")) { // the same, a little at a time
          Thoughts t(b, 1, tier1);
          for (int k = 0; k < 40 && !t.work(0.1); ++k) {}
          a1 = chooseActions(b, 1, tier1, -1, &t);
        } else a1 = chooseActions(b, 1, tier1);
        // what a screen asks before it offers a button has to agree with what the AI does
        for (int side = 0; side < 2; ++side) for (const Action& a : side ? a1 : a0) {
          if (a.kind != Action::Move || !(a.mega || a.z || a.tera)) continue;
          const BattleCreature& c = *b.sides[side].active.at(static_cast<size_t>(a.slot));
          const auto z = a.z ? b.zMoves(c) : std::vector<Battle::ZMove>{};
          if ((a.mega && !b.canMega(c)) || (a.tera && !b.canTera(c)) || (a.z && (a.moveIndex >= static_cast<int>(z.size()) || z[static_cast<size_t>(a.moveIndex)].id.empty())))
            throw std::runtime_error("canMega, canTera or zMoves doesn't know of what the AI chose");
          if (a.z) ++zChosen;
        }
        b.runTurn(a0, a1);
        while (!b.ended) {
          const auto gaps = b.pendingReplacements(0);
          const auto bench = b.benchFor(0);
          if (!gaps.empty() && b.canRunInstead(gaps[0]) && ++runs % 4 == 0) b.runInstead(gaps[0]);
          else if (!gaps.empty()) b.replace(0, gaps[0], o.asksWhoComesIn ? bench.back() : bench.front());
          else if (b.offer) b.answerShift(++offers % 3 ? bench.back() : -1);
          else break;
        }
        for (Id& id : b.takeUnused()) unused.push_back(std::move(id)); // the turn may have gone on, and ended, with whoever came in
      }
    } catch (const std::exception& e) {
      error = std::string("exception: ") + e.what();
    }

    const json& ex = bc["expect"];
    const json& log = ex["log"];
    // CONF_DUMP=<battle number> prints that battle's whole C++ log, for tracking down a mismatch
    if (const char* dump = std::getenv("CONF_DUMP")) if (std::atoi(dump) == index) for (size_t i = 0; i < b.log.size(); ++i) std::cout << i << ": " << b.log[i] << "\n";
    if (error.empty()) {
      size_t n = std::max(log.size(), b.log.size());
      for (size_t i = 0; i < n; ++i) {
        std::string want = i < log.size() ? log[i].get<std::string>() : "<end>";
        std::string got = i < b.log.size() ? b.log[i] : "<end>";
        if (want != got) { error = "log line " + std::to_string(i + 1) + "\n    want: " + want + "\n    got:  " + got; break; }
      }
    }
    if (error.empty()) {
      nlohmann::json winner = b.winner ? nlohmann::json(*b.winner) : nlohmann::json(nullptr);
      if (winner != plain(ex["winner"]) || b.ended != ex["ended"].get<bool>() || b.fled != ex["fled"].get<bool>() ||
          nlohmann::json(caughtBy(b)) != plain(ex["caught"]) || nlohmann::json(unused) != plain(ex["unused"]) || b.turn != ex["turn"].get<int>())
        error = "end state differs";
      nlohmann::json finds = nlohmann::json::array();
      for (const Battle::Find& f : b.afterBattleFinds()) for (size_t i = 0; i < p0.size(); ++i) if (f.creature == &p0[i]) finds.push_back({i, f.item});
      const auto& money = ex["money"];
      if (error.empty() && (b.moneyScattered != money[0].get<int>() || b.prizeMultiplier != money[1].get<double>() || finds != plain(ex["finds"]))) error = "money or finds differ";
    }
    if (error.empty()) {
      for (int s = 0; s < 2 && error.empty(); ++s) {
        auto& party = s == 0 ? p0 : p1;
        const json& want = ex[s == 0 ? "p0" : "p1"];
        const auto& all = b.sides[s].party;  // with whoever came to a boss's aid at the end
        if (all.size() != want.size()) error = "side " + std::to_string(s) + " ends with " + std::to_string(all.size()) + " creatures, not " + std::to_string(want.size());
        for (size_t i = 0; i < all.size() && error.empty(); ++i) {
          if (i < party.size() && all[i]->ref != &party[i]) error = "a party creature isn't the one handed in";
          else if (withoutUid(creatureToJson(*all[i]->ref)) != withoutUid(want[i]))
            error = "final creature differs (side " + std::to_string(s) + " #" + std::to_string(i) + ")\n    got:    " +
                    withoutUid(creatureToJson(*all[i]->ref)).dump() + "\n    expect: " + withoutUid(want[i]).dump();
        }
      }
    }
    if (!error.empty()) {
      if (++failures <= maxReports)
        std::cerr << "battle " << index << " (" << bc["dataset"].get<std::string>() << ", seed " << bc["seed"] << "): " << error << "\n";
    } else battlesOk++;
  }

  std::cout << "creatures " << creaturesOk << "/" << cases["creatures"].size() << ", battles " << battlesOk << "/"
            << played << " (" << zChosen << " Z-Moves chosen)\n";
  return failures == 0 ? 0 : 1;
}
