/** The battle itself: setting up, and what everything else builds on. Mirrors src/battle/battle.ts; the rest is in battle_*.cpp, one file per topic. */
#include "battle_internal.h"

namespace ashveil {

const char* const BOOST_NAMES[7] = {"atk", "def", "spa", "spd", "spe", "acc", "eva"};

int boostIndex(const std::string& n) {
  for (int i = 0; i < 7; ++i) if (n == BOOST_NAMES[i]) return i;
  return -1;
}

double modify(double value, double mult) {
  double m = jsRound(mult * 4096);
  return jsTrunc((jsTrunc(value * m) + 2048 - 1) / 4096);
}

// ======================================================================= Battle setup
Battle::Battle(const GameData& d, std::vector<Creature*> party0, std::vector<Creature*> party1, BattleOptions o)
    : data(d), opts(std::move(o)), rng(*opts.rng), format(opts.format), levelCap(opts.levelCap.value_or(100)) {
  fallback_.id = "__fallback"; fallback_.name = "Frantic Swipe"; fallback_.type = "???"; fallback_.category = "physical";
  fallback_.power = 50; fallback_.pp = 1; fallback_.target = "normal"; fallback_.flags = {"contact"};
  fallback_.onHitEffects = json::array({{{"type", "recoil"}, {"percentOfMaxHp", 0.25}}});
  std::vector<Creature*>* parties[2] = {&party0, &party1};
  for (int id = 0; id < 2; ++id) {
    sides[id].id = id;
    for (size_t i = 0; i < parties[id]->size(); ++i)
      sides[id].party.push_back(std::make_unique<BattleCreature>(d, (*parties[id])[i], id, static_cast<int>(i)));
  }
  sides[1].trainer = opts.foeTrainer;
  for (auto& sd : sides) for (auto& c : sd.party) c->battle_ = this;
  for (size_t i = 0; i < sides[1].party.size(); ++i) {
    BattleCreature& c = *sides[1].party[i];
    const json* def = i < opts.foeBosses.size() ? opts.foeBosses[i] : nullptr;
    if (!def && opts.foeTrainer) {
      const json* party = get(opts.foeTrainer, "party");
      if (party && i < party->size()) def = d.bossFor(&(*party)[i]);
    }
    if (!def) continue;
    c.boss = def;
    c.shields = c.shieldMax = static_cast<int>(num(get(def, "shields"), 0));
    if (truthy(get(def, "name")) && !c.ref->nickname) c.ref->nickname = str(get(def, "name"));
  }
  if (opts.startTerrain) terrain = newTerrainState(*opts.startTerrain, -1);
  if (opts.startWeather) weather = Weather{*opts.startWeather, -1};
}

void Battle::start() {
  for (auto& side : sides) {
    std::vector<BattleCreature*> healthy;
    for (auto& c : side.party) if (!c->fainted()) healthy.push_back(c.get());
    side.active.assign(slotsPerSide(), nullptr);
    for (int s = 0; s < slotsPerSide(); ++s) side.active[s] = s < static_cast<int>(healthy.size()) ? healthy[s] : nullptr;
    for (auto* c : side.active) if (c) c->startedActive = true;
  }
  started = true;
  auto entrants = allActive();
  std::stable_sort(entrants.begin(), entrants.end(), [&](BattleCreature* a, BattleCreature* b) { return speed(*b) - speed(*a) < 0; });
  for (auto* c : entrants) { disguise(*c); c->isActive = true; msg(c->name() + " entered the battle."); }
  // creatures already out at the start did not switch in, so hazards laid now (a field seed) wait for later switch-ins
  openingEntries = true;
  try { for (auto* c : entrants) onEntry(*c); } catch (...) { openingEntries = false; throw; }
  openingEntries = false;
  runEjects();
}

std::vector<BattleCreature*> Battle::allActive() const {
  std::vector<BattleCreature*> out;
  for (const auto& s : sides) for (auto* c : s.active) if (c && !c->fainted()) out.push_back(c);
  return out;
}

BattleCreature* Battle::allyOf(const BattleCreature& c) const {
  for (auto* a : sides[c.side].active) if (a && a != &c && !a->fainted()) return a;
  return nullptr;
}

const Battle::Weather* Battle::activeWeather() const {
  if (!weather) return nullptr;
  for (auto* c : allActive()) if (!c->fainted() && truthy(get(c->hooks(), "suppressesWeather"))) return nullptr;
  if (const json* as = get(data.weather.find(weather->id), "countsAs")) { weatherView_ = {as->get<std::string>(), weather->turns}; return &weatherView_; }
  return &*weather;
}

const json* Battle::rawWeatherDef() const {
  if (!weather) return nullptr;
  for (auto* c : allActive()) if (!c->fainted() && truthy(get(c->hooks(), "suppressesWeather"))) return nullptr;
  return data.weather.find(weather->id);
}

bool Battle::trickRoom() const {
  for (const auto& id : activePseudo()) if (truthy(get(data.pseudo.find(id), "reverseSpeedOrder"))) return true;
  return false;
}

const MoveDef& Battle::fallbackMove() const {
  const MoveDef* m = data.moves.find("__fallback");
  return m ? *m : fallback_;
}

bool Battle::isBossBattle() const {
  for (const auto& c : sides[1].party) if (c->boss) return true;
  return false;
}

}  // namespace ashveil
