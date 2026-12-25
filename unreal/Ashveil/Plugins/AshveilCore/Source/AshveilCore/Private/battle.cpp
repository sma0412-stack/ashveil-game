#include "ashveil/battle.h"

#include <algorithm>
#include <limits>

namespace ashveil {

const char* const BOOST_NAMES[7] = {"atk", "def", "spa", "spd", "spe", "acc", "eva"};
int boostIndex(const std::string& n) {
  for (int i = 0; i < 7; ++i) if (n == BOOST_NAMES[i]) return i;
  return -1;
}

namespace {

const json STR_OPPOSITE_GENDER = "oppositeGender";
const double INF = std::numeric_limits<double>::infinity();
/** Alternate names accepted for engine volatiles. */
std::string alias(const std::string& v) { return v == "attract" ? "infatuation" : v; }
/** Volatiles a boss clears with `clearVolatiles: true`. */
const std::vector<std::string> NEGATIVE_VOLATILES = {"infatuation", "torment", "trapped"};
bool inList(const char* const* list, size_t n, const std::string& s) {
  for (size_t i = 0; i < n; ++i) if (s == list[i]) return true;
  return false;
}
/** How stat names read in battle messages, as in the games. */
std::string statLabel(const std::string& k) {
  if (k == "atk") return "Attack";
  if (k == "def") return "Defense";
  if (k == "spa") return "Sp. Atk";
  if (k == "spd") return "Sp. Def";
  if (k == "spe") return "Speed";
  if (k == "acc") return "accuracy";
  if (k == "eva") return "evasiveness";
  return k;
}
std::string replaceAll(std::string s, const std::string& from, const std::string& to) {
  size_t p = 0;
  while ((p = s.find(from, p)) != std::string::npos) { s.replace(p, from.size(), to); p += to.size(); }
  return s;
}
std::string join(const std::vector<std::string>& v, const std::string& sep) {
  std::string out;
  for (size_t i = 0; i < v.size(); ++i) { if (i) out += sep; out += v[i]; }
  return out;
}
/** Two sets of stat changes added together; empty when neither is given. */
std::optional<json> addStats(const json* a, const json* b) {
  if (!a && !b) return std::nullopt;
  if (!a || !b) return a ? *a : *b;
  json out = *a;
  for (auto& [k, v] : b->items()) out[k] = num(get(&out, k), 0) + v.get<double>();
  return out;
}
std::optional<int> optInt(const json* v) { if (v && v->is_number()) return static_cast<int>(v->get<double>()); return std::nullopt; }
}  // namespace

double modify(double value, double mult) {
  double m = jsRound(mult * 4096);
  return jsTrunc((jsTrunc(value * m) + 2048 - 1) / 4096);
}

// ======================================================================= BattleCreature
BattleCreature::BattleCreature(const GameData& d, Creature* r, int s, int pi)
    : ref(r), side(s), partyIndex(pi), data_(&d) {
  formId = ref->speciesId;
  homeForm = ref->speciesId;
  ability = ref->ability;
  baseAbility = ref->ability;
  item = ref->item;
  stats = calcStats(d, *ref, formId);
}

void BattleCreature::setHp(double v) { ref->hp = static_cast<int>(std::max(0.0, std::min(static_cast<double>(stats[HP]), jsFloor(v)))); }

std::vector<std::string> BattleCreature::types() const {
  if (terastallized && *terastallized != "Stellar") return {*terastallized};
  return withAdded(bareTypes());
}
std::vector<std::string> BattleCreature::bareTypes() const {
  if (terastallized) return *terastallized != "Stellar" ? std::vector<std::string>{*terastallized} : ownTypes();
  std::vector<std::string> t = ownTypes();
  for (const auto& [v, n] : volatiles) {
    const json* d = data_->volatiles.find(v);
    const json* lt = get(d, "losesTypes");
    if (!lt) continue;
    std::vector<std::string> left;
    for (const auto& x : t) if (!jsonHas(lt, x)) left.push_back(x);
    if (left.empty()) if (const json* f = get(d, "typeIfNoneLeft")) left.push_back(f->get<std::string>());
    t = std::move(left);
  }
  return t;
}
const json& BattleCreature::hooks() const {
  static const json kNoHooks = json::object();
  for (const auto& [v, n] : volatiles) if (truthy(get(data_->volatiles.find(v), "suppressesAbility"))) return kNoHooks;
  if (battle_ && battle_->abilityNeutralized(*this)) return kNoHooks;
  if (transformed && truthy(get(&data_->hooksOf(ability), "inertWhenTransformed"))) return kNoHooks;
  if (battle_) if (const json* h = battle_->fieldHooks(ability, battle_->roleOf(*this), this)) return *h;
  return data_->hooksOf(ability);
}
std::string BattleCreature::teraType() const {
  if (const json* tt = get(get(&data_->getSpecies(transformed ? preTransformForm : formId).raw, "tera"), "type")) return tt->get<std::string>();
  return ref->teraType ? *ref->teraType : data_->getSpecies(ref->speciesId).types[0];
}

std::string Battle::catOf(const BattleCreature& user, const MoveDef& move) const {
  return categoryShift && categoryShift->user == &user && categoryShift->moveId == move.id ? categoryShift->category : move.category;
}

std::string BattleCreature::name() const { return (side == 1 ? "Foe " : "") + displayName(*data_, illusionOf ? *illusionOf : *ref); }

void BattleCreature::changeForm(const Id& f, bool adoptAbility, bool keepDamage) {
  const double ratio = static_cast<double>(hp()) / maxHp();
  const int lost = maxHp() - hp();
  formId = f;
  stats = calcStats(*data_, *ref, f);
  ref->hp = static_cast<int>(std::max(1.0, keepDamage ? static_cast<double>(stats[HP] - lost) : jsRound(stats[HP] * ratio)));
  if (adoptAbility) {
    const auto& ab = data_->getSpecies(f).abilities;
    if (!ab.empty()) ability = ab[0];
  }
}

void BattleCreature::settleForm(const Id& f, bool adoptAbility, bool keepDamage) {
  changeForm(f, adoptAbility, keepDamage);
  homeForm = f;
  if (adoptAbility) baseAbility = ability;
}

void BattleCreature::restoreMimicked() {
  for (auto it = mimicked.rbegin(); it != mimicked.rend(); ++it) {
    MoveSlot s = it->slot;
    if (it->keepPp) s.pp = std::min(s.maxPp, ref->moves[it->index].pp);
    ref->moves[it->index] = s;
  }
  mimicked.clear();
  if (savedMoves) { ref->moves = std::move(*savedMoves); savedMoves.reset(); }
}

void BattleCreature::resetOnSwitchOut() {
  if (const json* hf = get(hooks(), "heroForm"); hf && !heroic && !fainted() && !transformed) {
    auto h = resolveForm(str(get(hf, "form")));
    if (h && *h != formId) { heroic = true; heroAnnounced = false; }
  }
  if (commandedBy) { commandedBy->commanding = nullptr; commandedBy = nullptr; }
  if (commanding) { commanding->commandedBy = nullptr; commanding = nullptr; }
  restoreMimicked();
  illusionOf = nullptr;
  typeGuard.reset();
  gulpCatch.reset();
  if (!terastallized) altMode = false;
  entryDone.clear();
  if (weatherTyped) { weatherTyped = false; setTypes(std::nullopt); }
  typeRestore.reset();
  stored.reset();
  if (transformed) { transformed = false; formId = preTransformForm; rawStatsChanged = true; }
  moveStreak.reset();
  movesUsed.clear();
  stockpile = 0;
  stockpileGains.clear();
  boosts.fill(0);
  volatiles.clear();
  volatileSource.clear();
  critTyped.clear();
  substituteHp = 0;
  protectStreak = 0;
  disabledMove.reset();
  encoreMove.reset();
  moveActions = 0;
  locked.reset();
  consecutiveUses = 0;
  proteanUsed = false;
  activeTurns = 0;
  cudChew.reset();
  truantLoaf = false;
  boosterActive = false;
  lastHit.reset();
  setTypes(std::nullopt);
  contactStacks = 0;
  toxicCounter = 0;
  lastMoveId.reset();
  lockedMove.reset();
  moveLock.reset();
  isActive = false;
  if (fainted()) {
    // whatever it had become for the battle is over: revived, it is itself again
    megaEvolved = heroic = heroAnnounced = decoyUsed = entryFormAnnounced = false;
    homeForm = ref->speciesId;
    baseAbility = ref->ability;
  }
  if (formId != homeForm) {
    formId = homeForm;
    double ratio = static_cast<double>(hp()) / maxHp();
    stats = calcStats(*data_, *ref, formId);
    ref->hp = static_cast<int>(jsRound(stats[HP] * ratio));
    thresholdFired = false;
  } else if (rawStatsChanged) {
    // stat splits and swaps (Guard Split, Power Trick) end on switching out
    const int keepHp = stats[HP];
    stats = calcStats(*data_, *ref, formId);
    stats[HP] = keepHp;
  }
  rawStatsChanged = false;
  ability = baseAbility;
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

// ======================================================================= stats
double Battle::stat(const BattleCreature& c, int key, IgnoreBoost ignore) const {
  int stage = c.boosts[key - 1];
  if (ignore == IgnoreBoost::All) stage = 0;
  if (ignore == IgnoreBoost::Positive && stage > 0) stage = 0;
  if (ignore == IgnoreBoost::Negative && stage < 0) stage = 0;
  int rawKey = key;
  if (key == DEF || key == SPD) for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "swapsDefenses"))) { rawKey = key == DEF ? SPD : DEF; break; }
  double v = jsFloor(c.stats[rawKey] * stageMult(stage));
  for (const json* sm : fieldMods().statModifiers) {
    bool match = false;
    if (auto ts = get(sm, "types")) for (auto& t : *ts) if (c.hasType(t.get<std::string>())) { match = true; break; }
    if (match) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
  }
  for (const auto& p : fieldParts())
    if (const json* sms = get(p.mods, "statMods"))
      for (auto& sm : *sms) {
        if (statAttacker && jsonHas(get(sm, "ignoredByAttackerAbilities"), statAttacker->ability)) continue;
        if (creatureOk(c, &sm)) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
      }
  const json* held = heldOf(c);
  if (!truthy(get(held, "onlyIfCanEvolve")) || !c.species().evolutions.empty()) v *= num(get(get(held, "statMultipliers"), STAT_NAMES[key]), 1);
  if (auto sms = get(c.hooks(), "statMultipliers"))
    for (auto& sm : *sms) if (condOk(c, sm)) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
  for (auto* g : sides[c.side].active) if (g && !g->fainted()) if (const json* asm_ = get(g->hooks(), "allyStatMultipliers"))
    for (auto& sm : *asm_) if (condOk(*g, sm)) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
  if (const json* bh = get(c.hooks(), "boostHighestStat"))
    if ((c.boosterActive || condOk(c, *bh)) && highestStat(c) == key) v *= num(get(bh, key == SPE ? "speMultiplier" : "multiplier"), 1);
  {
    const std::string sk = STAT_NAMES[key];
    if (str(get(c.hooks(), "ruin")) != sk) {
      bool spare = false;
      for (const auto& p : fieldParts()) if (truthy(get(p.mods, "ruinSparesAllies"))) spare = true;
      for (auto* o : allActive()) if (o != &c && !o->fainted() && str(get(o->hooks(), "ruin")) == sk && !(spare && o->side == c.side)) { v *= 0.75; break; }
    }
  }
  if (activeWeather()) if (auto wsm = get(data.weather.find(activeWeather()->id), "statModifiers"))
    for (auto& sm : *wsm) {
      bool match = false;
      if (auto ts = get(sm, "types")) for (auto& t : *ts) if (c.hasType(t.get<std::string>())) { match = true; break; }
      if (match) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
    }
  return jsFloor(v);
}

double Battle::speed(const BattleCreature& c) const {
  double v = stat(c, SPE);
  if (c.hasStatus("par")) v *= 0.5;
  for (const auto& [id, t] : sides[c.side].conditions) v *= num(get(data.sideConditions.find(id), "speedMultiplier"), 1);
  return jsFloor(v);
}

bool Battle::forcedGrounded(const BattleCreature& c) const {
  if (!truthy(get(c.hooks(), "floatsThroughGravity")))
    for (const auto& id : activePseudo()) if (truthy(get(data.pseudo.find(id), "groundsAll"))) return true;
  if (truthy(get(heldOf(c), "grounds"))) return true;
  return hasVolatileWith(c, "grounds");
}
bool Battle::isGrounded(const BattleCreature& c) const {
  if (forcedGrounded(c)) return true;
  if (truthy(get(heldOf(c), "airborneUntilHit"))) return false;
  if (truthy(get(get(c.hooks(), "onImmunity"), "airborne"))) return false;
  if (hasVolatileWith(c, "airborne")) return false;
  const json* air = get(data.typechart, "airborneTypes");
  for (const auto& t : c.types()) if (jsonHas(air, t)) return false;
  return true;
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

void Battle::primalCheck(const BattleCreature* leaving) {
  const json* def = weather ? data.weather.find(weather->id) : nullptr;
  if (!truthy(get(def, "primal")) || weather->turns > 0) return;  // a timed one (Tailwind's strong winds) runs out by itself
  const std::string id = weather->id;
  for (auto* c : allActive()) if (c != leaving && !c->fainted() && str(get(get(c->hooks(), "onSwitchIn"), "setWeather")) == id) return;
  msg(get(def, "endMessage") ? str(get(def, "endMessage")) : "The " + str(get(def, "name")) + " ended.");
  weather.reset();
  syncWeatherTypes();
}

bool Battle::trickRoom() const {
  for (const auto& id : activePseudo()) if (truthy(get(data.pseudo.find(id), "reverseSpeedOrder"))) return true;
  return false;
}

double Battle::effectiveness(const std::string& moveType, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const {
  const double m = typeEffectiveness(moveType, target, user, move);
  return shellHolds(m, target, user, move) ? 0.5 : m;
}

bool Battle::shellHolds(double m, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const {
  return m >= 1 && move && move->category != "status" && move->id != fallbackMove().id && (target.hp() >= target.maxHp() || shelled.count(&target))
    && truthy(get(defHooks(user, target), "resistAllAtFullHp"));
}

double Battle::typeEffectiveness(const std::string& moveType, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const {
  // a Stellar Tera Blast is super effective on anything Terastallized and neutral on everything else
  if (moveType == "Stellar") return target.terastallized ? 2 : 1;
  const bool hitsAir = move && move->hitsAirborne;
  // an item or volatile that makes the holder airborne gives the same immunity airborne types have
  if ((truthy(get(heldOf(target), "airborneUntilHit")) || hasVolatileWith(target, "airborne")) && !isGrounded(target) && !hitsAir) {
    if (auto air = get(data.typechart, "airborneTypes"))
      for (auto& a : *air) if (typeCell(moveType, a.get<std::string>()) == 0) return 0;
  }
  double m = 1;
  for (const auto& t : target.types()) {
    const json* ov = move ? get(get(&move->raw, "effectivenessOverride"), t) : nullptr;
    if (!ov && move && move->category != "status" && user) ov = get(get(user->hooks(), "effectivenessOverride"), t);
    double e = ov ? ov->get<double>() : typeCell(moveType, t);
    if (e == 0) {
      for (const auto& id : activePseudo())
        if (jsonHas(get(get(data.pseudo.find(id), "negateImmunities"), moveType), t)) e = 1;
      for (const auto& [v, n] : target.volatiles) if (jsonHas(get(get(data.volatiles.find(v), "negateImmunities"), moveType), t)) e = 1;
      if (user && jsonHas(get(get(get(user->hooks(), "onModifyEffectiveness"), "negateImmunities"), moveType), t)) e = 1;
      if (jsonHas(get(data.typechart, "airborneTypes"), t) && (hitsAir || hasVolatileWith(target, "grounds") || truthy(get(heldOf(target), "grounds")))) e = 1;
      if (e == 0 && truthy(get(heldOf(target), "noTypeImmunities"))) e = 1;
    }
    if (e > 1 && move && move->category != "status" && jsonHas(get(rawWeatherDef(), "neutralizesWeaknessOf"), t)) e = 1;
    if (e > 1 && move && move->category != "status" && jsonHas(get(defHooks(user, target), "neutralizesWeaknessOf"), t)) e = 1;
    m *= e;
  }
  // a second type (Flying Press) multiplies in its own effectiveness; immunity still comes from the main type
  if (move && !move->extraType.empty() && m != 0) {
    const bool noResist = truthy(get(&move->raw, "extraTypeNoResist"));
    for (const auto& t : target.types()) { const double x = typeCell(move->extraType, t); m *= noResist && x > 0 && x < 1 ? 1 : x; }
  }
  if (m != 0) for (const auto& [v, n] : target.volatiles) m *= num(get(get(data.volatiles.find(v), "typeWeakness"), moveType), 1);
  // types a field adds to the move work the same way
  if (move && m != 0)
    for (const auto& p : fieldParts())
      if (const json* sts = get(p.mods, "subTypes"))
        for (auto& st : *sts) {
          if (!fieldFilterOk(st, user, &target, *move, moveType)) continue;
          const std::string sub = str(get(st, "type")) == "random" ? rolledSubType : cycleResolve(str(get(st, "type")));
          if (!sub.empty()) for (const auto& t : target.types()) m *= typeCell(sub, t);
        }
  return m;
}

bool Battle::vsTargetOk(const BattleCreature& user, const BattleCreature& target, const json& k) const {
  if (const json* vg = get(&k, "vsGender")) {
    const std::string &g1 = user.ref->gender, &g2 = target.ref->gender;
    if (g1.empty() || g2.empty() || g1 == "N" || g2 == "N" || ((vg->get<std::string>() == "same") != (g1 == g2))) return false;
  }
  if (truthy(get(&k, "targetSwitchedIn")) && target.activeTurns > 0) return false;
  return true;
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

// ======================================================================= damage
DamageResult Battle::computeDamage(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const DamageContext& ctx) const {
  double eff = ctx.ignoreTypeChart ? 1 : effectiveness(ctx.moveType, target, &user, &move);
  if (eff == 0 || ctx.power <= 0) return {0, eff};
  bool phys = catOf(user, move) == "physical";
  int atkKey = phys ? ATK : SPA, defKey = phys ? DEF : SPD;
  const json* ss = move.statSource.is_object() ? &move.statSource : nullptr;
  auto statIdx = [](const std::string& k) { return k == "atk" ? ATK : k == "def" ? DEF : k == "spa" ? SPA : k == "spd" ? SPD : SPE; };
  if (const json* k = get(ss, "attackStat")) atkKey = statIdx(k->get<std::string>());
  if (const json* k = get(ss, "defenseStat")) defKey = statIdx(k->get<std::string>());
  const json& tHooks = defHooks(&user, target);
  bool highSpecial = false;
  for (const auto& p : fieldParts()) if (truthy(get(p.mods, "specialStatsUseHigher"))) highSpecial = true;
  auto dmgStat = [&](const BattleCreature& c, int k, IgnoreBoost ig) {
    return highSpecial && (k == SPA || k == SPD) ? std::max(stat(c, SPA, ig), stat(c, SPD, ig)) : stat(c, k, ig);
  };
  double A = dmgStat(str(get(ss, "attacker")) == "target" ? target : user, atkKey, truthy(get(tHooks, "unaware")) ? IgnoreBoost::All : ctx.crit ? IgnoreBoost::Negative : IgnoreBoost::None);
  statAttacker = &user;
  double D = dmgStat(target, defKey, truthy(get(user.hooks(), "unaware")) || move.ignoresTargetBoosts ? IgnoreBoost::All : ctx.crit ? IgnoreBoost::Positive : IgnoreBoost::None);
  statAttacker = nullptr;
  if (truthy(get(&move.raw, "halvesTargetDefense")) && defKey == DEF) D = std::max(1.0, jsFloor(D / 2));
  const json* held = heldOf(user);
  double power = ctx.power;
  const json* tb = get(held, "typeBoost");
  if (tb && str(get(tb, "type")) == ctx.moveType) power = std::max(1.0, modify(power, num(get(tb, "multiplier"), 1)));
  if (const json* pb = get(held, "powerBoost")) if (!get(pb, "types") || jsonHas(get(pb, "types"), ctx.moveType)) power = std::max(1.0, modify(power, num(get(pb, "multiplier"), 1)));
  if (const json* cbo = get(held, "categoryBoost")) if (str(get(cbo, "category")) == move.category) power = std::max(1.0, modify(power, num(get(cbo, "multiplier"), 1)));
  if (const json* fp = get(held, "flagPower")) if (move.hasFlag(str(get(fp, "flag")))) power = std::max(1.0, modify(power, num(get(fp, "multiplier"), 1)));
  if (auto bps = get(user.hooks(), "basePower"))
    for (auto& bp : *bps) if (condOk(user, bp) && vsTargetOk(user, target, bp) && moveMatches(bp, move, ctx.moveType)) power = std::max(1.0, modify(power, num(get(bp, "multiplier"), 1)));
  {
    bool aura = false, brk = false;
    bool ownAuras = false;
    for (const auto& p : fieldParts()) if (truthy(get(p.mods, "aurasOwnSide"))) ownAuras = true;
    for (auto* o : allActive()) { if (str(get(o->hooks(), "aura")) == ctx.moveType && get(o->hooks(), "aura") && (!ownAuras || o->side == user.side)) aura = true; if (truthy(get(o->hooks(), "auraBreak"))) brk = true; }
    if (aura) power = std::max(1.0, modify(power, brk ? 3072.0 / 4096 : 5448.0 / 4096));
  }
  if (const BattleCreature* ua = allyOf(user)) if (!ua->fainted())
    if (const json* abp = get(ua->hooks(), "allyBasePower"))
      for (auto& bp : *abp) if (moveMatches(bp, move, ctx.moveType)) power = std::max(1.0, modify(power, num(get(bp, "multiplier"), 1)));
  if (const json* pfa = get(user.hooks(), "powerPerFaintedAlly")) {
    int n = 0;
    for (const auto& p : sides[user.side].party) if (p->fainted()) n++;
    n = std::min(n, static_cast<int>(num(get(pfa, "max"), 0)));
    if (n > 0) power = std::max(1.0, modify(power, 1 + num(get(pfa, "step"), 0) * n));
  }
  for (const auto& p : fieldParts())
    if (const json* pms = get(p.mods, "powerMods"))
      for (auto& pm : *pms) if (!overlayPmMuted(p, pm) && fieldFilterOk(pm, &user, &target, move, ctx.moveType)) power = std::max(1.0, modify(power, powerModMultiplier(pm)));
  if (powerRoll && powerRoll->user == &user && powerRoll->moveId == move.id) power = std::max(1.0, modify(power, powerRoll->multiplier));
  if (gemBoost && gemBoost->user == &user && gemBoost->moveId == move.id) power = std::max(1.0, modify(power, gemBoost->multiplier));
  for (const auto& [id, n] : pseudo) if (const json* m = get(get(data.pseudo.find(id), "typePowerMultipliers"), ctx.moveType)) power = std::max(1.0, modify(power, m->get<double>()));
  if (volatileBoosts && volatileBoosts->user == &user && volatileBoosts->moveId == move.id)
    for (double m : volatileBoosts->multipliers) power = std::max(1.0, modify(power, m));
  // a Terastallized user's weak moves of its Tera type (or a not yet boosted type, as Stellar) hit at 60 at least
  if (user.terastallized && power < 60 && move.priority <= 0 && !move.multiHit && !(!move.variablePower.is_null() && (move.power == 0 || move.power == 150))
      && (*user.terastallized == "Stellar" ? !user.stellarBoosted.count(ctx.moveType) : user.hasType(ctx.moveType))) power = 60;
  double dmg = jsTrunc(jsTrunc(jsTrunc(jsTrunc((2.0 * user.ref->level) / 5 + 2) * power * A) / D) / 50) + 2;

  if (ctx.spread) dmg = modify(dmg, num(get(user.hooks(), "spreadModifier"), 0.75));
  else if (ctx.bondMultiplier) dmg = modify(dmg, ctx.bondMultiplier);
  if (activeWeather() && !truthy(get(heldOf(target), "ignoresWeather"))) {
    const json* ov = get(get(&move.raw, "weatherMultiplierOverride"), activeWeather()->id);
    dmg = modify(dmg, ov ? ov->get<double>() : num(get(get(data.weather.find(activeWeather()->id), "typeMultipliers"), ctx.moveType), 1));
  }
  for (const auto& p : fieldParts())
    if (!p.grounded || isGrounded(user)) dmg = modify(dmg, num(get(get(p.mods, "typeMultipliers"), ctx.moveType), 1));
  if (terrain) {
    const json* tdef = data.terrains.find(terrain->id);
    const json* gt = get(get(tdef, "groundedTargetTypeMultipliers"), ctx.moveType);
    if (gt && gt->is_number() && isGrounded(target)) dmg = modify(dmg, gt->get<double>());
  }
  bool critShield = false;
  for (auto* a : sides[target.side].active) if (a && !a->fainted() && truthy(get(heldOf(*a), "critShieldsSide"))) critShield = true;
  if (ctx.crit && !critShield) dmg = jsTrunc(dmg * 1.5);
  dmg = jsTrunc((dmg * (85 + ctx.roll)) / 100);

  {
    double stab = stabFor(user, ctx.moveType);
    if (stab != 1) dmg = modify(dmg, stab);
  }
  dmg = eff >= 1 ? dmg * eff : jsTrunc(dmg * eff);
  if (phys && user.hasStatus("brn") && !move.hasFlag("ignoresBurn") && !truthy(get(user.hooks(), "ignoreBurnDrop"))) dmg = modify(dmg, 0.5);

  double fin = 1;
  if (truthy(get(held, "damageMultiplier"))) fin *= num(get(held, "damageMultiplier"), 1);
  if (truthy(get(held, "superEffectiveMultiplier")) && eff > 1) fin *= num(get(held, "superEffectiveMultiplier"), 1);
  const json* cb = get(held, "consecutiveBoost");
  if (!cb) for (const auto& p : fieldParts()) if (const json* f = get(p.mods, "consecutiveBoost")) { cb = f; break; }
  if (cb) if (user.lastMoveId && *user.lastMoveId == move.id)
    fin *= std::min(num(get(cb, "max"), 1), 1 + num(get(cb, "step"), 0) * user.consecutiveUses);
  if (resistBerryApplies(target, ctx.moveType, eff)) fin *= berryMult(target) >= 2 ? 0.25 : 0.5;
  fin *= num(get(get(heldOf(target), "typeDamageTaken"), ctx.moveType), 1);
  const json* dm = get(get(user.hooks(), "onModifyDamage"), "damageMultiplier");
  if (truthy(dm)) fin *= dm->get<double>();
  if (const json* lhd = get(user.hooks(), "lowHpDamage"))
    fin *= 1 + (num(get(lhd, "max"), 1) - 1) * std::max(0.0, std::min(1.0, (1 - user.hp() / static_cast<double>(user.maxHp())) / (1 - num(get(lhd, "at"), 0))));
  HitInfo hit{eff, ctx.crit};
  if (auto dd = get(user.hooks(), "damageDealt"))
    for (auto& d : *dd) {
      if (!condOk(user, d) || !moveMatches(d, move, ctx.moveType, &hit)) continue;
      if (const json* tr = get(d, "targetRoles")) { const json* role = roleOf(target); if (!jsonHas(tr, role ? str(get(role, "id")) : std::string())) continue; }
      if (const json* os = get(d, "otherStatuses")) if (!(target.status() && jsonHas(os, *target.status()))) continue;
      if (const json* ex = get(d, "exceptUserRoles")) { const json* role = roleOf(user); if (jsonHas(ex, role ? str(get(role, "id")) : std::string())) continue; }
      fin *= num(get(d, "multiplier"), 1);
    }
  if (auto dt = get(tHooks, "damageTaken"))
    for (auto& d : *dt) {
      if (!condOk(target, d) || !moveMatches(d, move, ctx.moveType, &hit)) continue;
      if (const json* os = get(d, "otherStatuses")) if (!(user.status() && jsonHas(os, *user.status()))) continue;
      fin *= num(get(d, "multiplier"), 1);
      if (const json* vm = get(tHooks, "veilMessage"); vm && num(get(d, "multiplier"), 1) < 1) veilNote = vm->get<std::string>();
    }
  for (const auto& [v, n] : target.volatiles) fin *= num(get(data.volatiles.find(v), "damageTakenMultiplier"), 1);
  if (target.typeGuard && target.typeGuard->type == ctx.moveType) fin *= target.typeGuard->multiplier;
  if (const BattleCreature* ta = allyOf(target)) if (!ta->fainted()) {
    const json* ah = &defHooks(&user, *ta);
    const json* adt = get(ah, "allyDamageTakenTypes");
    bool ok = !adt;
    if (adt) for (auto& t : *adt) if (target.hasType(t.get<std::string>())) ok = true;
    if (ok) {
      fin *= num(get(ah, "allyDamageTaken"), 1);
      if (const json* vm = get(ah, "veilMessage"); vm && num(get(ah, "allyDamageTaken"), 1) < 1) veilNote = vm->get<std::string>();
    }
  }
  for (const BattleCreature* c : {static_cast<const BattleCreature*>(&target), static_cast<const BattleCreature*>(allyOf(target))}) {
    const json* sv = c && !c->fainted() ? get(defHooks(&user, *c), "sideTypeDamageTaken") : nullptr;
    if (sv && jsonHas(get(sv, "types"), ctx.moveType)) fin *= num(get(sv, "multiplier"), 1);
  }
  if (!ctx.crit) {
    for (const auto& [id, t] : sides[target.side].conditions) {
      const json* red = get(data.sideConditions.find(id), "damageReduction");
      if (red && (str(get(red, "category")) == move.category || str(get(red, "category")) == "any")) {
        double mult = num(get(red, "multiplier"), 1);
        // screens are weaker when they cover two targets; two screens for the same category do not stack
        fin *= format == "doubles" && mult == 0.5 ? 2732.0 / 4096 : mult;
        break;
      }
    }
  }
  if (fin != 1) dmg = modify(dmg, fin);
  return {std::max(1.0, dmg), eff};
}

double Battle::stabFor(const BattleCreature& user, const std::string& type) const {
  if (type == "???") return 1;
  const bool has = user.hasType(type), orig = contains(user.baseTypes(), type);
  const bool isStab = has || orig;
  double singlesStab = num(get(get(user.hooks(), "onModifyDamage"), "singlesStabMultiplier"), 0);
  double base = format == "singles" && singlesStab != 0 ? singlesStab : 1.5;
  double stab = isStab ? base : 1;
  if (user.terastallized && *user.terastallized == "Stellar") {
    if (!user.stellarBoosted.count(type)) stab = isStab ? 2 : 4915.0 / 4096;
    return stab;
  }
  if (user.terastallized && *user.terastallized == type && orig) stab = 2;
  const json* stabM = get(user.hooks(), "stabMultiplier");
  double sm = stabM && !stabM->is_null() ? num(stabM, 0) : 0;
  if (sm != 0 && has) stab = stab == 2 ? 2.25 : sm;
  return stab;
}

ResolvedType Battle::resolveMoveType(const BattleCreature& user, const MoveDef& move) const {
  std::string type = move.type;
  if (const json* bf = get(get(&move.raw, "typeByForm"), user.formId)) type = bf->get<std::string>();
  if (user.ref->moveTypes) if (auto p = user.ref->moveTypes->ptr(move.id)) type = *p;
  if (move.typeFromItem) if (const json* it = get(heldOf(user), "itemType")) type = it->get<std::string>();
  if (truthy(get(&move.raw, "naturalGift"))) if (const json* t = get(get(usableItem(user), "naturalGift"), "type")) type = t->get<std::string>();
  if (teraBlastActive(user, move)) type = *user.terastallized;
  if (const json* tm = get(&move.raw, "typeByUserMode")) type = (*tm)[user.altMode ? 1 : 0].get<std::string>();
  if (get(&move.raw, "combo") && activeCombo && activeCombo->user == &user) type = activeCombo->type;
  if (const json* ti = get(&move.raw, "typeFromIvs"); ti && ti->is_array() && ti->size() == 16) {
    const auto& iv = user.ref->ivs;
    int bits = 0, i = 0;
    for (int k : {HP, ATK, DEF, SPE, SPA, SPD}) bits += (static_cast<int>(iv[k]) % 2) << i++;
    type = (*ti)[static_cast<size_t>(jsFloor(bits * 15.0 / 63))].get<std::string>();
  }
  if (truthy(get(&move.raw, "typeFromUser"))) {
    const auto& ts = user.types();
    type = user.terastallized && *user.terastallized != "Stellar" ? *user.terastallized : ts.empty() ? std::string("???") : ts[0];
  }
  double powerMult = 1;
  bool ignoreTypeChart = false;
  const bool rolled = truthy(get(&move.raw, "randomType")) && rolledMoveTypeFor == move.id;
  if (rolled) type = rolledMoveType;
  const json* tfn = !rolled && move.typeByField.is_object() ? &move.typeByField : nullptr;
  if (tfn && truthy(get(tfn, "natural"))) {
    std::string nt = naturalType();
    if (!nt.empty() && (!truthy(get(tfn, "groundedOnly")) || isGrounded(user))) { type = nt; powerMult *= num(get(tfn, "powerMultiplier"), 1); }
  } else if (const json* tf = tfn) {
    std::string ft;
    if (activeWeather()) if (const json* w = get(get(tf, "weather"), activeWeather()->id)) ft = w->get<std::string>();
    if (ft.empty() && (!truthy(get(tf, "groundedOnly")) || isGrounded(user))) {
      if (overlay) if (const json* t = get(get(tf, "terrain"), overlay->id)) if (truthy(t)) ft = t->get<std::string>();
      if (ft.empty() && terrain) if (const json* t = get(get(tf, "terrain"), terrain->id)) ft = t->get<std::string>();
    }
    if (!ft.empty()) { type = ft; powerMult *= num(get(tf, "powerMultiplier"), 1); }
  }
  const json* mt = get(user.hooks(), "onModifyMoveType");
  if (mt) {
    const json* from = get(mt, "fromTypes");
    bool flagOk = true;
    if (const json* fl = get(mt, "flags")) { flagOk = false; for (auto& f : *fl) if (move.hasFlag(f.get<std::string>())) flagOk = true; }
    if ((!from || jsonHas(from, type)) && flagOk) {
      type = str(get(mt, "toType"));
      powerMult *= num(get(mt, "powerMultiplier"), 1);
      ignoreTypeChart = truthy(get(mt, "ignoreTypeChart"));
    }
  }
  for (const json* tr : fieldMods().moveTransforms) {
    const json* mid = get(tr, "moveId");
    bool hit = (truthy(mid) && idOf(*mid) == move.id) || (!truthy(mid) && get(tr, "fromType") && str(get(tr, "fromType")) == type);
    if (hit) {
      type = str(get(tr, "toType"));
      powerMult *= num(get(tr, "powerMultiplier"), 1);
    }
  }
  for (const auto& r : turnRetypes) if (r.turn == turn && r.from == type) type = r.to;
  for (const auto& [v, n] : user.volatiles) if (const json* f = get(data.volatiles.find(v), "forceMoveType")) type = f->get<std::string>();
  return {type, powerMult, ignoreTypeChart};
}

std::string Battle::itemName(const std::optional<Id>& id) const {
  if (!id) return "";
  const json* it = data.items.find(*id);
  return it ? str(get(it, "name"), "undefined") : "undefined";
}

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

static json scaled(const json& stats, double m) {
  json out = json::object();
  for (auto& [k, v] : stats.items()) out[k] = v.get<double>() * m;
  return out;
}

void Battle::releaseStockpile(BattleCreature& c) {
  if (!c.stockpile) return;
  c.stockpile = 0;
  for (const auto& [k, v] : c.stockpileGains) { const int i = boostIndex(k); c.boosts[i] = std::max(-6, std::min(6, c.boosts[i] - v)); }
  c.stockpileGains.clear();
  msg(c.name() + "'s stockpiled effect wore off!");
}

void Battle::contactStatusFrom(BattleCreature& user, BattleCreature& target, const MoveDef& move) {
  if (user.fainted() || user.status() || user.side == target.side || !makesContact(user, move)) return;
  for (const auto& [v, n] : target.volatiles.snapshot()) {
    const std::string cs = str(get(data.volatiles.find(v), "contactStatus"));
    if (!cs.empty() && !user.status() && !statusImmune(user, cs, &target)) inflictStatus(user, cs, &target);
  }
}

void Battle::afterHitItems(BattleCreature& user, BattleCreature& target, const MoveDef& move, double eff, const std::string& type) {
  const json* th = heldOf(target);
  std::string tName = itemName(target.item);
  if (truthy(get(th, "airborneUntilHit")) && !target.fainted()) { target.item.reset(); msg(target.name() + "'s " + tName + " popped!"); }
  else if (get(th, "superEffectiveStats") && eff > 1 && !target.fainted()) {
    target.item.reset();
    msg(target.name() + "'s " + tName + " activated!");
    boost(target, *get(th, "superEffectiveStats"));
  } else if (truthy(get(th, "superEffectiveHeal")) && eff > 1 && !target.fainted() && canEatBerry(target)) {
    const double pct = num(get(th, "superEffectiveHeal"), 0);
    consumeItem(target);
    healMI(target, target.maxHp() * pct * berryMult(target));
    msg(target.name() + " restored HP using its " + tName + "!");
  } else if (const json* oh = get(th, "onHitStats"); oh && !target.fainted() && move.category != "status"
             && (!get(oh, "categories") || jsonHas(get(oh, "categories"), move.category))
             && (!get(oh, "types") || jsonHas(get(oh, "types"), type)) && (!truthy(get(th, "berry")) || canEatBerry(target))) {
    msg(target.name() + "'s " + tName + " activated!");
    json st = scaled((*oh)["stats"], truthy(get(th, "berry")) ? berryMult(target) : 1);
    consumeItem(target);
    boost(target, st);
  }
  if (const json* rt = get(th, "retaliate"); rt && move.category == str(get(rt, "category")) && !user.fainted()
      && !truthy(get(user.hooks(), "magicGuard")) && canEatBerry(target)) {
    const double pct = num(get(rt, "percent"), 0);
    consumeItem(target);
    msg(user.name() + " was hurt by " + target.name() + "'s " + tName + "!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * pct)), {true, nullptr});
  }
  if ((truthy(get(th, "ejectOnHit")) || (truthy(get(th, "dragsAttacker")) && user.side != target.side)) && !target.fainted() && !user.fainted()) {
    if (truthy(get(th, "ejectOnHit"))) queueEject({&target, nullptr, &user});
    else queueEject({&target, &user, &user});
  }
  if (truthy(get(th, "contactDamagePercent")) && makesContact(user, move) && !user.fainted()) {
    msg(user.name() + " was hurt by " + target.name() + "'s " + tName + "!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * num(get(th, "contactDamagePercent"), 0))), {true, nullptr});
  }
  const json* uh = heldOf(user);
  bool flinchesAlready = false;
  for (const auto& e : move.onHitEffects) if (str(get(e, "type")) == "volatile" && str(get(e, "volatile")) == "flinch") flinchesAlready = true;
  const double fc = std::max(num(get(uh, "flinchChance"), 0), num(get(user.hooks(), "flinchChance"), 0));
  if (fc != 0 && !flinchesAlready && !target.fainted() && !jsonHas(get(target.hooks(), "volatileImmunities"), "flinch")
      && !truthy(get(defHooks(&user, target), "blockSecondaries")) && !truthy(get(th, "blockSecondaries")) && chance(rng, fc / 100))
    target.volatiles.set("flinch", 1);
}

void Battle::checkPinchHeal(BattleCreature& c) {
  const json* held = heldOf(c);
  const json* h = get(held, "pinchHeal");
  const json* ps = get(held, "pinchStats");
  const json* pv = get(held, "pinchVolatile");
  if (c.fainted() || !canEatBerry(c)) return;
  if (h && c.hp() <= c.maxHp() * pinchAt(c, get(h, "belowPercent"))) {
    std::string name = itemName(c.item);
    double m = berryMult(c);
    const json* amt = get(h, "amount");
    consumeItem(c);
    const std::string lowers = str(get(h, "confuseIfLowers"));
    healMI(c, amt ? amt->get<double>() * m : c.maxHp() * frac(get(h, "healPercent")) * m);
    msg(c.name() + " restored HP using its " + name + "!");
    if (!lowers.empty()) {
      const NatureDef* nd = data.natures.find(c.ref->nature);
      if (nd && nd->minus >= 0 && nd->minus == statIndex(lowers) && !c.volatiles.has("confusion")) addVolatile(c, c, "confusion", std::nullopt);
    }
  } else if (ps && c.hp() <= c.maxHp() * pinchAt(c, get(ps, "belowPercent"))) {
    std::string name = itemName(c.item);
    double m = berryMult(c);
    const json* pst = get(ps, "stats");
    json st = pst ? scaled(*pst, m) : json();
    const double rs = num(get(ps, "randomStat"), 0);
    consumeItem(c);
    msg(c.name() + " used its " + name + "!");
    if (pst) boost(c, st);
    if (rs != 0) {
      std::vector<std::string> open;
      for (const char* k : {"atk", "def", "spa", "spd", "spe"}) if (c.boosts[boostIndex(k)] < 6) open.push_back(k);
      if (!open.empty()) {
        json r = json::object();
        r[open[static_cast<size_t>(jsFloor(rng.next() * static_cast<double>(open.size())))]] = rs * m;
        boost(c, r);
      }
    }
  } else if (pv && c.hp() <= c.maxHp() * pinchAt(c, get(pv, "belowPercent")) && !c.volatiles.has(str(get(pv, "volatile")))) {
    std::string name = itemName(c.item);
    std::string vol = str(get(pv, "volatile"));
    consumeItem(c);
    msg(c.name() + " used its " + name + "!");
    addVolatile(c, c, vol, std::nullopt);
  }
}

bool Battle::canEatBerry(const BattleCreature& c) const {
  if (!truthy(get(heldOf(c), "berry"))) return true;
  for (auto* f : sides[c.side == 0 ? 1 : 0].active) if (f && !f->fainted() && truthy(get(f->hooks(), "blocksFoeBerries"))) return false;
  return true;
}

double Battle::pinchAt(const BattleCreature& c, const json* below) const {
  double b = frac(below);
  return truthy(get(c.hooks(), "earlyPinchBerries")) && truthy(get(heldOf(c), "berry")) && b <= 0.25 ? 0.5 : b;
}

void Battle::consumeItem(BattleCreature& c) {
  std::optional<Id> id = c.item;
  bool berry = truthy(get(heldOf(c), "berry"));
  c.item.reset();
  if (id) { c.lastConsumed = id; c.itemUsedTurn = turn; }
  if (id) if (BattleCreature* g = allyOf(c); g && truthy(get(g->hooks(), "passesItemToAlly")) && std::find(symbiosisQueue.begin(), symbiosisQueue.end(), &c) == symbiosisQueue.end()) symbiosisQueue.push_back(&c);
  if (!id || !berry) return;
  c.lastBerry = id;
  c.ateBerry = true;
  if (truthy(get(c.hooks(), "reuseBerry")) && !c.cudChew) c.cudChew = BattleCreature::CudChew{*id, 2};
  if (const json* hb = get(c.hooks(), "berryHealBonus")) if (truthy(hb) && !c.fainted() && c.hp() < c.maxHp()) {
    heal(c, jsFloor(c.maxHp() * hb->get<double>()));
    msg("[" + abilityName(c) + "] " + c.name() + " restored HP.");
  }
}

void Battle::eatBerryAgain(BattleCreature& c, const Id& id) {
  if (!fieldHeld(id) || c.fainted()) return;
  msg("[" + abilityName(c) + "] " + c.name() + " ate its " + itemName(id) + " again!");
  applyBerry(c, id);
}

void Battle::applyBerry(BattleCreature& c, const Id& id) {
  const json* h = fieldHeld(id);
  if (!h || c.fainted()) return;
  double m = berryMult(c);
  if (const json* ph = get(h, "pinchHeal")) {
    const json* amt = get(ph, "amount");
    healMI(c, amt ? amt->get<double>() * m : c.maxHp() * frac(get(ph, "healPercent")) * m);
    const std::string lowers = str(get(ph, "confuseIfLowers"));
    if (!lowers.empty()) {
      const NatureDef* nd = data.natures.find(c.ref->nature);
      if (nd && nd->minus >= 0 && nd->minus == statIndex(lowers) && !c.volatiles.has("confusion")) addVolatile(c, c, "confusion", std::nullopt);
    }
  }
  if (const json* se = get(h, "superEffectiveHeal"); se && num(se, 0) != 0) healMI(c, c.maxHp() * se->get<double>() * m);
  if (const json* ps = get(h, "pinchStats")) {
    if (const json* pst = get(ps, "stats")) boost(c, scaled(*pst, m));
    const double rs = num(get(ps, "randomStat"), 0);
    if (rs != 0) {
      std::vector<std::string> open;
      for (const char* k : {"atk", "def", "spa", "spd", "spe"}) if (c.boosts[boostIndex(k)] < 6) open.push_back(k);
      if (!open.empty()) {
        json r = json::object();
        r[open[static_cast<size_t>(jsFloor(rng.next() * static_cast<double>(open.size())))]] = rs * m;
        boost(c, r);
      }
    }
  }
  if (const json* oh = get(h, "onHitStats")) boost(c, scaled((*oh)["stats"], m));
  if (const json* pv = get(h, "pinchVolatile")) {
    const std::string vol = str(get(pv, "volatile"));
    if (!c.volatiles.has(vol)) addVolatile(c, c, vol, std::nullopt);
  }
  if (const json* pr = get(h, "ppRestore"); pr && num(pr, 0) != 0) {
    MoveSlot* slot = nullptr;
    for (auto& x : c.ref->moves) if (x.pp == 0) { slot = &x; break; }
    if (!slot) for (auto& x : c.ref->moves) if (x.pp < x.maxPp) { slot = &x; break; }
    if (slot) {
      slot->pp = std::min(slot->maxPp, slot->pp + static_cast<int>(num(pr, 0)));
      msg(c.name() + " restored " + data.getMove(slot->id).name + "'s PP!");
    }
  }
  const json* cure = get(h, "curesStatus");
  if (c.status() && cure && ((cure->is_boolean() && cure->get<bool>()) || jsonHas(cure, *c.status()))) { c.setStatus(std::nullopt); msg(c.name() + " was cured of its status!"); }
  if (const json* cv = get(h, "curesVolatiles")) for (auto& v : *cv) if (c.volatiles.has(v.get<std::string>())) endVolatile(c, v.get<std::string>());
}

void Battle::berryUpkeep(BattleCreature& c) {
  if (c.fainted()) return;
  if (const json* rg = get(c.hooks(), "regrowBerry")) if (!c.item && c.lastBerry) {
    bool always = activeWeather() && jsonHas(get(rg, "alwaysInWeather"), activeWeather()->id);
    if (always || chance(rng, num(get(rg, "chance"), 0) / 100)) {
      c.item = c.lastBerry;
      msg("[" + abilityName(c) + "] " + c.name() + " harvested one " + itemName(c.item) + "!");
    }
  }
  if (c.cudChew && --c.cudChew->turns <= 0) { Id id = c.cudChew->item; c.cudChew.reset(); eatBerryAgain(c, id); }
  checkPinchHeal(c);
  const json* cure = get(heldOf(c), "curesStatus");
  if (c.status() && cure && ((cure->is_boolean() && cure->get<bool>()) || jsonHas(cure, *c.status())) && canEatBerry(c)) {
    msg(c.name() + "'s " + itemName(c.item) + " cured its status!");
    consumeItem(c);
    c.setStatus(std::nullopt);
  }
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

void Battle::heal(BattleCreature& c, double amount) {
  if (c.fainted() || hasVolatileWith(c, "blocksHealing")) return;
  c.setHp(c.hp() + std::max(1.0, jsFloor(amount)));
  checkThreshold(c);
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

void Battle::boost(BattleCreature& c, const json& stats, const BattleCreature* source, bool reflected) {
  if (!stats.is_object()) return;
  double mult = num(get(c.hooks(), "statChangeMultiplier"), 1);
  bool droppedByFoe = false;
  json gained = json::object();
  for (const auto& [k, val] : stats.items()) {
    int i = boostIndex(k);
    if (i < 0 || !val.is_number()) continue;
    int v = static_cast<int>(val.get<double>() * mult);
    if (v < 0 && source && source->side != c.side) {
      bool mist = false;
      for (const auto& [cid, ct] : sides[c.side].conditions) if (truthy(get(data.sideConditions.find(cid), "blocksStatDrops"))) mist = true;
      if (mist) { msg(c.name() + " is protected by the mist!"); continue; }
      if (truthy(get(heldOf(c), "blocksFoeStatDrops"))) { msg(c.name() + "'s " + itemName(c.item) + " prevents its stats from being lowered!"); continue; }
    }
    if (v < 0) if (const BattleCreature* veil = allyGuardFor(c, source)) { msg("[" + abilityName(*veil) + "] " + c.name() + "'s stats were not lowered!"); continue; }
    if (v < 0 && source && source != &c) {
      const json* p = get(defHooks(source, c), "preventStatDrops");
      if (p && ((p->is_boolean() && p->get<bool>()) || jsonHas(p, k))) { msg("[" + abilityName(c) + "] " + c.name() + "'s " + statLabel(k) + " was not lowered!"); continue; }
      if (!reflected && source->side != c.side && truthy(get(defHooks(source, c), "mirrorStats"))) {
        msg("[" + abilityName(c) + "] " + c.name() + " reflected the stat drop!");
        json r = json::object(); r[k] = val;
        boost(const_cast<BattleCreature&>(*source), r, &c, true);
        continue;
      }
    }
    int before = c.boosts[i];
    c.boosts[i] = std::max(-6, std::min(6, before + v));
    const json* custom = c.boosts[i] != before && boostMessagesFor == &c ? get(boostMessages, k) : nullptr;
    if (custom) { if (!custom->get<std::string>().empty()) msg(replaceAll(custom->get<std::string>(), "{name}", c.name())); }
    else if (c.boosts[i] != before) {
      std::string how = std::abs(v) > 2 ? " drastically" : std::abs(v) > 1 ? (v > 0 ? " sharply" : " harshly") : "";
      msg(c.name() + "'s " + statLabel(k) + " " + (v > 0 ? "rose" : "fell") + how + "!");
    } else if (v != 0) {
      msg(c.name() + "'s " + statLabel(k) + " won't go any " + (v > 0 ? "higher" : "lower") + "!");
    }
    if (c.boosts[i] < before) c.loweredTurn = turn;
    if (c.boosts[i] > before) c.raisedTurn = turn;
    if ((k == "eva" && c.boosts[i] > before) || ((k == "eva" || k == "acc") && c.boosts[i] < before)) queueStageEvent("accuracyEvasion");
    if (c.boosts[i] < before && source && source != &c) droppedByFoe = true;
    if (c.boosts[i] > before) gained[k] = num(get(&gained, k), 0) + (c.boosts[i] - before);
    if (c.boosts[i] < before && !c.fainted() && truthy(get(heldOf(c), "ejectOnStatDrop"))) queueEject({&c, nullptr, nullptr});
  }
  if (droppedByFoe && !c.fainted())
    if (auto sd = get(c.hooks(), "onStatDropped")) boost(c, (*sd)["stats"]);
  if (!copyingBoosts && !gained.empty()) for (auto* o : sides[1 - c.side].active) {
    if (!o || o->fainted() || !truthy(get(o->hooks(), "copyFoeBoosts"))) continue;
    msg("[" + abilityName(*o) + "] " + o->name() + " copied " + c.name() + "'s stat changes!");
    copyingBoosts = true;
    try { boost(*o, gained, o); } catch (...) { copyingBoosts = false; throw; }
    copyingBoosts = false;
  }
  if (!c.fainted() && truthy(get(heldOf(c), "restoresLoweredStats"))) {
    bool lowered = false;
    for (int i = 0; i < 7; i++) if (c.boosts[i] < 0) lowered = true;
    if (lowered) {
      msg(c.name() + " returned its lowered stats to normal using its " + itemName(c.item) + "!");
      consumeItem(c);
      for (int i = 0; i < 7; i++) if (c.boosts[i] < 0) c.boosts[i] = 0;
    }
  }
  if (!reflected && !gained.empty()) {
    for (auto* f : foeSide(c).active) {
      if (!f || f->fainted() || !truthy(get(heldOf(*f), "copiesFoeBoosts"))) continue;
      msg(f->name() + " used its " + itemName(f->item) + " to copy " + c.name() + "'s stat changes!");
      consumeItem(*f);
      boost(*f, gained, nullptr, true);
    }
  }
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

void Battle::noteMatchups() {
  for (auto* c : sides[0].active) {
    if (!c || c->fainted()) continue;
    for (auto* f : sides[1].active) if (f && !f->fainted()) f->facedBy.insert(c->partyIndex);
  }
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

// ======================================================================= entry / switching
void Battle::onEntry(BattleCreature& c) {
  c.isActive = true;
  c.moveActions = 0;
  applyEntryForms(c);
  if (truthy(get(c.hooks(), "typeFromItem"))) if (const json* it = get(heldOf(c), "itemType")) c.setTypes(std::vector<std::string>{it->get<std::string>()});
  {
    int hwSlot = -1;
    for (int k = 0; k < static_cast<int>(sides[c.side].active.size()); ++k) if (sides[c.side].active[k] == &c) hwSlot = k;
    auto hw = std::find_if(healingWishes.begin(), healingWishes.end(), [&](const HealingWish& w) { return w.side == c.side && w.slot == hwSlot; });
    bool ppMissing = false;
    if (hw != healingWishes.end()) for (const auto& m : c.ref->moves) if (m.pp < m.maxPp) ppMissing = true;
    if (hw != healingWishes.end() && (c.hp() < c.maxHp() || c.status() || (hw->restorePp && ppMissing))) {
      const HealingWish w = *hw;
      healingWishes.erase(hw);
      c.setHp(c.maxHp());
      c.setStatus(std::nullopt);
      if (w.restorePp) for (auto& m : c.ref->moves) m.pp = m.maxPp;
      msg(replaceAll(w.message, "{name}", c.name()));
      if (w.stats.is_object()) boost(c, w.stats);
    }
  }
  noteMatchups();
  Side& side = ownSide(c);
  if (!truthy(get(heldOf(c), "hazardImmune")) && !openingEntries) {
    for (const auto& [hz, layers] : side.hazards.snapshot()) {
      const json* def = data.hazards.find(hz);
      const json* hto = nullptr;
      for (const auto& p : fieldParts()) if (const json* o = get(get(p.mods, "hazardTypes"), hz)) hto = o;
      {
        const json* vh = nullptr;
        for (const auto& p : fieldParts()) if (const json* v = get(p.mods, "vanishingHazards"); v && jsonHas(get(v, "hazards"), hz)) { vh = v; break; }
        if (vh) { side.hazards.erase(hz); if (truthy(get(vh, "message"))) msg(str(get(vh, "message"))); continue; }
      }
      if (!def || (truthy(get(def, "groundedOnly")) && !isGrounded(c) && !truthy(get(hto, "hitsAirborne")))) continue;
      if (swallowedHazard(hz)) continue;
      if (const json* ab = get(def, "absorbedByTypes")) {
        bool absorbs = false;
        for (auto& t : *ab) if (c.hasType(t.get<std::string>())) absorbs = true;
        bool keep = false;
        for (const auto& p : fieldParts()) if (jsonHas(get(p.mods, "unabsorbedHazards"), hz)) keep = true;
        if (absorbs && isGrounded(c) && !keep) {
          side.hazards.erase(hz);
          msg(c.name() + " absorbed the " + str(get(def, "name")) + "!");
          continue;
        }
      }
      double pct = 0;
      std::string hurtMsg = c.name() + " was hurt by " + str(get(def, "name")) + "!";
      if (str(get(def, "kind")) == "typeScaled") {
        std::string ht = str(get(def, "type"));
        for (const auto& p : fieldParts()) if (const json* o = get(get(p.mods, "hazardTypes"), hz)) {
          std::string r = cycleResolve(str(get(o, "type")));
          if (!r.empty()) ht = r;
          if (const json* m = get(o, "message")) hurtMsg = replaceAll(m->get<std::string>(), "{name}", c.name());
        }
        pct = num(get(def, "basePercent"), 0) * effectiveness(ht, c);
      } else if (auto lp = get(def, "layerPercents")) {
        int idx = std::min(layers, static_cast<int>(lp->size())) - 1;
        pct = idx >= 0 && idx < static_cast<int>(lp->size()) ? (*lp)[idx].get<double>() : 0;
        if (hto) {
          const std::string ht = cycleResolve(str(get(hto, "type")));
          if (!ht.empty()) pct *= effectiveness(ht, c);
          if (const json* m = get(hto, "message")) hurtMsg = replaceAll(m->get<std::string>(), "{name}", c.name());
        }
      }
      for (const auto& p : fieldParts()) if (const json* hm = get(get(p.mods, "hazardMultipliers"), hz)) pct *= hm->get<double>();
      double dmg = jsFloor(c.maxHp() * pct);
      if (dmg > 0 && !truthy(get(c.hooks(), "magicGuard"))) { msg(hurtMsg); applyDamage(c, dmg, {true, nullptr}); }
      if (c.fainted()) return;
      // the setter's side counts as the source, so Safeguard and Mist block these and Defiant reacts
      BattleCreature* setter = nullptr;
      for (auto* f : foeSide(c).active) if (f && !f->fainted()) { setter = f; break; }
      if (const json* sbl = get(def, "statusByLayer"); sbl && sbl->is_array() && !sbl->empty()) {
        int idx = std::min(layers, static_cast<int>(sbl->size())) - 1;
        if (idx >= 0) {
          std::string st = (*sbl)[idx].get<std::string>();
          if (!st.empty() && !c.status() && statusShield(c, st, setter).empty() && !statusImmune(c, st, nullptr)) inflictStatus(c, st, nullptr);
        }
      }
      const json* bs = get(def, "boosts");
      for (const auto& p : fieldParts()) if (const json* o = get(get(p.mods, "hazardBoosts"), hz)) bs = o;
      if (bs) boost(c, *bs, setter);
    }
  }
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* rules = get(p.mods, "onSwitchIn"))
      for (auto& rule : *rules) {
        applyFieldRule(rule, str(get(p.field, "name")), {&c});
        if (c.fainted()) return;
      }
  if (const json* role = roleOf(c)) {
    if (truthy(get(role, "message"))) msg(replaceAll(str(get(role, "message")), "{name}", c.name()));
    if (const json* st = get(role, "stats")) boost(c, *st);
    if (c.fainted()) return;
  }
  checkThreshold(c, 1);  // two-way HP forms settle on entry
  if (const json* melt = get(get(c.hooks(), "decoy"), "meltsOnEntry"); melt && !c.decoyUsed && !c.fainted()) {
    c.decoyUsed = true;
    msg(replaceAll(melt->get<std::string>(), "{name}", c.name()));
  }
  if (c.decoyUsed) decoyForm(c);
  if (const json* hf = get(c.hooks(), "heroForm"); hf && c.heroic && !c.megaEvolved) {
    auto h = c.resolveForm(str(get(hf, "form")));
    if (h && *h != c.formId) c.changeForm(*h, false);
    if (!c.heroAnnounced) { c.heroAnnounced = true; msg("[" + abilityName(c) + "] " + replaceAll(str(get(hf, "message")), "{name}", c.name())); }
  }
  runSwitchInAbility(c, true);
  if (!c.fainted()) fieldSwitchIn(c);
  seekTraces();
  activationItems();
  if (const json* oe = get(c.boss, "onEntry"); oe && !c.bossEntryDone) {
    c.bossEntryDone = true;
    applyBossEffect(c, *oe);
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

void Battle::doSwitch(Side& side, int slot, int partyIndex, int pass) {
  if (partyIndex < 0 || partyIndex >= static_cast<int>(side.party.size())) return;
  BattleCreature* incoming = side.party[partyIndex].get();
  if (incoming->fainted() || incoming->isActive) return;
  BattleCreature* out = side.active[slot];
  // Baton Pass: stat stages and passable volatiles (with who caused them) move to the replacement.
  bool keep = pass && out;
  std::array<int, 7> keptBoosts{};
  double keptSub = 0;
  std::vector<std::pair<std::string, int>> keptVols;
  std::vector<std::pair<std::string, BattleCreature::VolatileSource>> keptSrc;
  std::vector<std::string> keptCrit;
  if (keep) {
    keptBoosts = out->boosts; keptSub = out->substituteHp;
    auto passable = [&](const std::string& v) { return pass == 2 ? get(data.volatiles.find(v), "substitute") != nullptr : truthy(get(data.volatiles.find(v), "passable")); };
    for (const auto& [v, n] : out->volatiles) if (passable(v)) keptVols.emplace_back(v, n);
    for (const auto& [v, s] : out->volatileSource) if (passable(v)) keptSrc.emplace_back(v, s);
    for (const auto& v : out->critTyped) if (passable(v)) keptCrit.push_back(v);
  }
  std::vector<BattleCreature*> restart = out ? gasLeaving(*out) : std::vector<BattleCreature*>{};
  if (out) { primalCheck(out); freeCarried(*out, true); out->carriedBy = nullptr; }
  if (out) { const std::string outName = out->name(); switchOutAbility(*out); out->resetOnSwitchOut(); msg(outName + " was withdrawn."); }
  side.active[slot] = incoming;
  disguise(*incoming);
  msg(incoming->name() + " was sent out!");
  if (keep) {
    if (pass != 2) incoming->boosts = keptBoosts;
    for (auto& [v, n] : keptVols) incoming->volatiles.set(v, n);
    for (auto& [v, s] : keptSrc) incoming->volatileSource.set(v, s);
    for (auto& v : keptCrit) incoming->critTyped.insert(v);
    if (incoming->volatiles.has("substitute")) incoming->substituteHp = keptSub;
  }
  onEntry(*incoming);
  restartAbilities(restart);
}

void Battle::finishSelfSwitch(BattleCreature& user, const Action& a, const MoveDef& move) {
  auto p = selfSwitch;
  selfSwitch.reset();
  if (!p || p->c != &user || user.fainted() || ended) return;
  const auto& foes = sides[1 - user.side].party;
  if (std::all_of(foes.begin(), foes.end(), [](const auto& c) { return c->fainted(); })) return;  // the battle is already won
  Side& side = sides[user.side];
  int slot = -1;
  for (int k = 0; k < static_cast<int>(side.active.size()); ++k) if (side.active[k] == &user) { slot = k; break; }
  if (slot < 0) return;
  if (p->fleesWild && opts.wild && user.side == 1) { msg(user.name() + " fled!"); fled = true; finish(); return; }
  std::vector<int> bench = benchFor(user.side);
  if (bench.empty()) { if (move.category == "status") msg("But it failed!"); return; }
  int to = a.pivotTo >= 0 && std::find(bench.begin(), bench.end(), a.pivotTo) != bench.end() ? a.pivotTo : bench[0];
  doSwitch(side, slot, to, p->passBoosts);
}

bool Battle::resistBerryApplies(const BattleCreature& target, const std::string& moveType, double eff) const {
  const json* rb = get(heldOf(target), "resistBerry");
  return rb && str(get(rb, "type")) == moveType && (eff > 1 || truthy(get(rb, "anyHit"))) && canEatBerry(target);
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

std::string Battle::fieldStatusShield(const BattleCreature& t, const std::string& s) const {
  for (const auto& p : fieldParts())
    if (const json* sis = get(p.mods, "statusImmunities"))
      for (auto& si : *sis) {
        const json* sts = get(si, "blocks");
        if ((jsonHas(sts, s) || (s == "tox" && jsonHas(sts, "psn"))) && creatureOk(t, &si)) {
          std::string m = get(si, "message") ? str(get(si, "message")) : std::string("{name} is protected by the {field}!");
          return replaceAll(replaceAll(m, "{name}", t.name()), "{field}", str(get(p.field, "name")));
        }
      }
  return "";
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

// ======================================================================= actions
std::vector<int> Battle::validMoves(const BattleCreature& c) const {
  std::vector<int> out;
  for (size_t i = 0; i < c.ref->moves.size(); ++i) if (canUseMove(c, static_cast<int>(i)).ok) out.push_back(static_cast<int>(i));
  return out;
}

Battle::Usable Battle::canUseMove(const BattleCreature& c, int i) const {
  if (i < 0 || i >= static_cast<int>(c.ref->moves.size())) return {false, "no move"};
  const MoveSlot& slot = c.ref->moves[i];
  if (slot.pp <= 0) return {false, "no PP"};
  const MoveDef& mv = data.getMove(slot.id);
  if (c.volatiles.has("taunt") && mv.category == "status") return {false, "taunted"};
  if (!flagDisabledBy(c, mv).empty()) return {false, "disabled by a condition"};
  if (c.volatiles.has("torment") && c.lastMoveId && *c.lastMoveId == mv.id) return {false, "tormented"};
  if (c.disabledMove && *c.disabledMove == mv.id) return {false, "disabled"};
  if (imprisoned(c, mv.id)) return {false, "imprisoned"};
  if (c.encoreMove && *c.encoreMove != mv.id && std::any_of(c.ref->moves.begin(), c.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *c.encoreMove && m.pp > 0; })) return {false, "encored"};
  if (mv.category == "status" && truthy(get(heldOf(c), "blocksStatusMoves"))) return {false, "its item prevents status moves"};
  if (c.moveLock && *c.moveLock != mv.id && std::any_of(c.ref->moves.begin(), c.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *c.moveLock && m.pp > 0; })) return {false, "locked into its move"};
  if (c.lockedMove && *c.lockedMove != mv.id && truthy(get(heldOf(c), "lockMove"))) {
    bool lockedUsable = std::any_of(c.ref->moves.begin(), c.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *c.lockedMove && m.pp > 0; });
    if (lockedUsable) return {false, "locked in by its item"};
  }
  for (const auto& id : activePseudo()) {
    if (auto df = get(data.pseudo.find(id), "disabledFlags"))
      for (auto& f : *df) if (mv.hasFlag(f.get<std::string>())) return {false, "disabled by field"};
  }
  return {true, ""};
}

bool Battle::canTera(const BattleCreature& c) const {
  if (c.terastallized || c.fainted() || !opts.teraAllowed[static_cast<size_t>(c.side)] || sides[c.side].teraUsed) return false;
  if (c.transformed && get(&c.species().raw, "tera")) return false;  // a copy of a creature with Tera rules of its own
  const json* it = c.item ? data.items.find(*c.item) : nullptr;
  return !truthy(get(it, "zCrystal")) && !canMega(c);
}

bool Battle::teraPlanned(const BattleCreature& c) const {
  if (opts.aiTerastallizesAll) return true;
  const json* tr = sides[c.side].trainer;
  const json* party = get(tr, "party");
  if (!party || !party->is_array() || c.partyIndex < 0 || c.partyIndex >= static_cast<int>(party->size())) return false;
  return truthy(get(&(*party)[static_cast<size_t>(c.partyIndex)], "terastallize"));
}

void Battle::terastallize(BattleCreature& c) {
  if (!canTera(c)) return;
  if (c.illusionOf && get(&data.getSpecies(c.illusionOf->speciesId).raw, "tera")) breakIllusion(c);
  const json* own = c.transformed ? nullptr : get(&c.species().raw, "tera");
  const Id before = c.ability;
  c.terastallized = c.teraType();
  ownSide(c).teraUsed = true;
  msg(c.name() + " Terastallized into the " + *c.terastallized + " type!");
  const json* tf = get(own, "form");
  const std::optional<Id> form = tf ? c.resolveForm(tf->get<std::string>()) : std::nullopt;
  if (form && *form != c.formId) { c.settleForm(*form, true); msg(c.name() + " changed to " + c.species().name + "!"); }
  // a creature that switches between modes stays in the one it is in (Hunger Switch)
  else if (c.altMode && !c.transformed) c.homeForm = c.formId;
  if (const json* ta = get(own, "ability")) c.ability = c.baseAbility = ta->get<std::string>();
  if (c.ability != before) runSwitchInAbility(c);
  const json* ot = get(c.hooks(), "onTerastallize");
  if (truthy(get(ot, "clearWeather")) && weather) { weather.reset(); msg("[" + abilityName(c) + "] The weather disappeared!"); }
  if (truthy(get(ot, "clearTerrain")) && terrain) endField();
  if (const json* ss = get(ot, "selfStats")) boost(c, *ss);
  syncWeatherTypes();
}

bool Battle::teraBlastActive(const BattleCreature& user, const MoveDef& move) const {
  if (!move.teraBlast || !user.terastallized) return false;
  const json* tf = get(&move.raw, "teraForms");
  return !tf || jsonHas(tf, user.formId);
}

MoveDef Battle::teraBlastFor(const BattleCreature& user, const MoveDef& move) const {
  auto raw = [&](int k, int b) { return jsFloor(user.stats[k] * stageMult(user.boosts[b])); };
  MoveDef out = move;
  if (raw(ATK, B_ATK) > raw(SPA, B_SPA)) out.category = "physical";
  if (const json* tt = get(&move.raw, "teraTarget")) out.target = tt->get<std::string>();
  if (user.terastallized && *user.terastallized == "Stellar" && !truthy(get(&move.raw, "teraStellarPlain"))) {
    out.power = 100;
    out.onHitEffects.push_back(json{{"type", "stat"}, {"target", "self"}, {"stats", {{"atk", -1}, {"spa", -1}}}});
  }
  return out;
}

std::optional<Id> Battle::canMega(const BattleCreature& c) const {
  if (c.megaEvolved || c.transformed || sides[c.side].megaUsed || !c.item) return std::nullopt;
  const json* ms = get(data.items.find(*c.item), "megaStone");
  if (!ms) return std::nullopt;
  // a creature in a stance/threshold form can still mega evolve from its base species
  Id base = idOf(ms->at("baseForm"));
  if (base == c.formId || base == c.ref->speciesId) return idOf(ms->at("megaForm"));
  return std::nullopt;
}

bool Battle::megaEvolve(BattleCreature& c) {
  auto form = canMega(c);
  if (!form) return false;
  c.settleForm(*form, true, false);
  c.megaEvolved = true;
  ownSide(c).megaUsed = true;
  msg(c.name() + " mega evolved into " + c.species().name + "!");
  runSwitchInAbility(c);
  return true;
}

bool Battle::canZ(const BattleCreature& c, const MoveDef& move) const {
  if (sides[c.side].zUsed || !c.item || move.category == "status") return false;
  const json* z = get(data.items.find(*c.item), "zCrystal");
  return z && str(get(z, "type")) == move.type;
}

const MoveDef& Battle::fallbackMove() const {
  const MoveDef* m = data.moves.find("__fallback");
  return m ? *m : fallback_;
}

const MoveDef& Battle::moveFor(const BattleCreature& c, const Action& a) const {
  if (!canUseMove(c, a.moveIndex).ok && validMoves(c).empty()) return fallbackMove();
  if (a.moveIndex < 0 || a.moveIndex >= static_cast<int>(c.ref->moves.size())) return fallbackMove();
  const MoveDef& m = data.getMove(c.ref->moves[a.moveIndex].id);
  return m.naturePower.empty() ? fieldMove(m) : naturePowerMove(m);
}

void Battle::runTurn(const std::vector<Action>& actions0, const std::vector<Action>& actions1) {
  if (ended) return;
  turn++;
  msg("--- Turn " + std::to_string(turn) + " ---");
  noteMatchups();
  using Q = TurnEntry;
  std::vector<Q> queue;
  std::vector<Action> fixed0, fixed1;
  for (const auto& a : actions0) fixed0.push_back(lockedAction(0, a));
  for (const auto& a : actions1) fixed1.push_back(lockedAction(1, a));
  const std::vector<Action>* all[2] = {&fixed0, &fixed1};

  // Mega evolution happens before anything else, so speed order uses the new form.
  for (int sid = 0; sid < 2; ++sid)
    for (const auto& a : *all[sid]) {
      if (a.slot < 0 || a.slot >= static_cast<int>(sides[sid].active.size())) continue;
      BattleCreature* c = sides[sid].active[a.slot];
      if (a.kind == Action::Move && a.mega && c && !c->fainted()) megaEvolve(*c);
    }
  // then Terastallization, still before anyone moves
  for (int sid = 0; sid < 2; ++sid)
    for (const auto& a : *all[sid]) {
      if (a.slot < 0 || a.slot >= static_cast<int>(sides[sid].active.size())) continue;
      BattleCreature* c = sides[sid].active[a.slot];
      if (a.kind == Action::Move && a.tera && c && !c->fainted()) terastallize(*c);
    }
  for (int sid = 0; sid < 2; ++sid)
    for (const auto& a : *all[sid]) {
      if (a.slot < 0 || a.slot >= static_cast<int>(sides[sid].active.size())) continue;
      BattleCreature* c = sides[sid].active[a.slot];
      if (!c || c->fainted()) continue;
      double prio = 0;
      if (a.kind == Action::Switch) prio = firstFieldMod("switchInMoveOrder") && truthy(firstFieldMod("switchInMoveOrder")) ? 0 : 7;
      else if (a.kind == Action::Run) prio = 7;
      else if (a.kind == Action::Item || a.kind == Action::Capture) prio = 6;
      else { const MoveDef& mv = moveFor(*c, a); prio = mv.priority + priorityBonus(*c, mv) - (truthy(get(c->hooks(), "stall")) || (truthy(get(c->hooks(), "statusMovesLast")) && mv.category == "status") ? 0.1 : 0); }
      if (const json* ih = heldOf(*c); a.kind == Action::Move && truthy(get(ih, "movesLast"))) prio -= 0.1;
      else if (a.kind == Action::Move && truthy(get(ih, "quickChance")) && chance(rng, num(get(ih, "quickChance"), 0) / 100)) {
        prio += 0.1;
        msg(c->name() + "'s " + itemName(c->item) + " let it move first!");
      } else if (a.kind == Action::Move && truthy(get(c->hooks(), "quickDraw")) && moveFor(*c, a).category != "status" && chance(rng, num(get(c->hooks(), "quickDraw"), 0) / 100)) {
        prio += 0.1;
        c->quickDrawTurn = turn;
        msg("[" + abilityName(*c) + "] " + c->name() + " can act faster than normal!");
      }
      double spe = speed(*c);
      const json* pp = get(heldOf(*c), "pinchPriority");
      if (a.kind == Action::Move && pp && c->hp() <= c->maxHp() * pinchAt(*c, get(pp, "belowPercent")) && canEatBerry(*c)) {
        spe = trickRoom() ? -INF : INF;
        msg(c->name() + "'s " + itemName(c->item) + " let it move first!");
        consumeItem(*c);
      }
      queue.push_back({a, c, sid, prio, spe, rng.next()});
    }
  bool tr = trickRoom();
  // the reference sorts with `a || b || c` on differences, where 0 and NaN fall through
  auto cmp = [tr](const Q& x, const Q& y) {
    double d = y.prio - x.prio;
    if (d != 0 && !std::isnan(d)) return d;
    d = tr && x.prio < 6 ? x.spe - y.spe : y.spe - x.spe;
    if (d != 0 && !std::isnan(d)) return d;
    return x.tie - y.tie;
  };
  std::stable_sort(queue.begin(), queue.end(), [&](const Q& x, const Q& y) { return cmp(x, y) < 0; });

  chosen.clear();
  for (auto& q : queue) chosen[q.c] = q.a;
  clearTurnFlags();
  for (const auto& q : queue) {
    if (q.a.kind != Action::Move || q.c->fainted()) continue;
    const json* pt = get(&moveFor(*q.c, q.a).raw, "preTurn");
    if (!pt) continue;
    if (const json* m = get(pt, "message")) msg(replaceAll(m->get<std::string>(), "{name}", q.c->name()));
    if (const json* v = get(pt, "volatile")) addVolatile(*q.c, *q.c, v->get<std::string>(), std::nullopt);
  }
  turnQueue = &queue;
  for (turnPos = 0; turnPos < static_cast<int>(queue.size()); ++turnPos) {
    Q q = queue[static_cast<size_t>(turnPos)];
    if (ended) break;
    Side& side = sides[q.side];
    if (q.c->fainted() || side.active[q.a.slot] != q.c) continue;
    q.c->movedThisTurn = true;
    if (q.a.kind != Action::Move && q.c->volatiles.has("recharge")) { q.c->volatiles.erase("recharge"); msg(q.c->name() + " must recharge!"); continue; }
    switch (q.a.kind) {
      case Action::Switch:
        if (!canSwitchOut(*q.c)) { msg(q.c->name() + " can't be switched out!"); break; }
        pursue(*q.c);
        if (q.c->fainted() || ended) break;
        doSwitch(side, q.a.slot, q.a.partyIndex);
        break;
      case Action::Item: useItem(side, q.a.itemId, q.a.partyIndex); break;
      case Action::Capture: tryCapture(*q.c, q.a.itemId); break;
      case Action::Run: tryRun(*q.c); break;
      case Action::Move: q.c->moveActions++; useMove(*q.c, q.a); break;
    }
    runEjects();
    activationItems();
    seekTraces();
    checkEnd();
  }
  turnQueue = nullptr;
  turnPos = -1;
  if (!ended) { endOfTurn(); activationItems(); }
  checkEnd();
  if (!ended) autoReplace(1);
  clearTurnFlags();  // so the AI's power estimates between turns don't see last turn's order
}

Action Battle::lockedAction(int side, const Action& a) {
  if (a.slot < 0 || a.slot >= static_cast<int>(sides[side].active.size())) return a;
  BattleCreature* c = sides[side].active[a.slot];
  if (!c || !c->locked || c->fainted()) return a;
  int idx = -1;
  for (int k = 0; k < static_cast<int>(c->ref->moves.size()); ++k) if (c->ref->moves[k].id == c->locked->moveId) { idx = k; break; }
  if (idx < 0) { c->locked.reset(); return a; }
  return Action::move(a.slot, idx, c->locked->target);
}

void Battle::freeCarried(const BattleCreature& carrier, bool say) {
  for (auto& side : sides) for (auto& c : side.party) if (c->carriedBy == &carrier) {
    c->carriedBy = nullptr;
    const json* ct = data.moves.has(c->carriedMove) ? get(&data.getMove(c->carriedMove).raw, "carriesTarget") : nullptr;
    const std::string fm = get(ct, "freeMessage") ? str(get(ct, "freeMessage")) : std::string("{name} was freed!");
    if (say && !c->fainted()) msg(replaceAll(fm, "{name}", c->name()));
  }
}

bool Battle::invulnerableTo(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  if (target.commanding && &target != &user) return true;
  for (const auto& t : move.sureHitForTypes) if (user.hasType(t)) return false;
  std::string tag;
  if (target.locked && target.locked->kind == "charge") tag = target.locked->invulnerable;
  else if (target.carriedBy && target.carriedBy->locked && target.carriedBy->locked->kind == "charge") tag = target.carriedBy->locked->invulnerable;
  if (tag.empty() || &target == &user) return false;
  if (contains(move.hitsInvulnerable, tag)) return false;
  return !(truthy(get(user.hooks(), "noGuard")) || truthy(get(target.hooks(), "noGuard")));
}

void Battle::clearTurnFlags() {
  for (auto& s : sides) for (auto& c : s.party) { c->movedThisTurn = false; c->hitBy.clear(); c->damagedThisTurn = false; c->lastHit.reset(); c->sprung = false; }
}

BattleCreature* Battle::redirect(BattleCreature& user, const MoveDef& move, const std::string& moveType, BattleCreature* target) {
  if (format != "doubles" || target->side == user.side || move.hasFlag("snipe") || truthy(get(user.hooks(), "ignoresRedirection"))) return target;
  std::vector<BattleCreature*> foes;
  for (auto* c : foeSide(user).active) if (c && !c->fainted()) foes.push_back(c);
  BattleCreature* to = nullptr;
  for (auto* f : foes) if (f->volatiles.has("redirect")) { to = f; break; }
  if (!to) for (auto* f : foes) {
    const json* r = get(f->hooks(), "onRedirect");
    if (r && (!get(r, "types") || jsonHas(get(r, "types"), moveType))) { to = f; break; }
  }
  if (to && to != target) { msg(to->name() + " drew in the attack!"); return to; }
  return target;
}

std::vector<BattleCreature*> Battle::resolveTargets(BattleCreature& user, const MoveDef& move, std::optional<SlotRef> chosen, const std::string& moveType) {
  auto single = [&](BattleCreature* t) -> std::vector<BattleCreature*> { if (!t) return {}; return {redirect(user, move, moveType, t)}; };
  std::vector<BattleCreature*> foes;
  for (auto* c : foeSide(user).active) if (c && !c->fainted()) foes.push_back(c);
  BattleCreature* ally = allyOf(user);
  const std::string& t = move.target;
  if (t == "self") return {&user};
  if (t == "ally") return ally ? std::vector<BattleCreature*>{ally} : std::vector<BattleCreature*>{};
  if (t == "allAdjacentFoes") return foes;
  if (t == "allAdjacent") { auto v = foes; if (ally) v.push_back(ally); return v; }
  if (t == "all") { std::vector<BattleCreature*> v; for (auto* c : allActive()) if (!c->fainted()) v.push_back(c); return v; }
  if (t == "allySide" || t == "foeSide" || t == "field") return {};
  if (chosen && chosen->side >= 0 && chosen->side < 2) {
    auto& act = sides[chosen->side].active;
    BattleCreature* tc = chosen->slot >= 0 && chosen->slot < static_cast<int>(act.size()) ? act[chosen->slot] : nullptr;
    if (tc && !tc->fainted() && tc != &user) return single(tc);
    if (chosen->side == user.side) return ally ? std::vector<BattleCreature*>{ally} : single(foes.empty() ? nullptr : foes[0]);
  }
  return single(foes.empty() ? nullptr : foes[0]);
}

namespace {
/** Pre-move checks for status conditions and volatiles. Same order as the games. */
bool canAct(Battle& b, BattleCreature& c, const MoveDef& move) {
  if (c.carriedBy || c.commanding) return false;
  if (c.volatiles.has("recharge")) { c.volatiles.erase("recharge"); b.msg(c.name() + " must recharge!"); return false; }
  if (c.hasStatus("slp")) {
    if (c.sleepTurns() > 0) { c.setSleepTurns(c.sleepTurns() - 1); b.msg(c.name() + " is fast asleep."); if (!truthy(get(get(&move.raw, "callsMove"), "whileAsleep")) && !truthy(get(&move.raw, "asleepOnly"))) return false; }
    else { c.setStatus(std::nullopt); b.msg(c.name() + " woke up!"); }
  }
  if (c.hasStatus("frz")) {
    if (move.hasFlag("defrost") || chance(b.rng, 0.2)) { c.setStatus(std::nullopt); b.msg(c.name() + " thawed out!"); }
    else { b.msg(c.name() + " is frozen solid!"); return false; }
  }
  if (truthy(get(c.hooks(), "truant")) && c.truantLoaf) { c.truantLoaf = false; b.msg(c.name() + " is loafing around!"); return false; }
  if (const json* fir = b.firstFieldMod("flinchImmuneIfRaised"); fir && fir->is_string() && c.volatiles.has("flinch") && c.boosts[boostIndex(fir->get<std::string>())] > 0) c.volatiles.erase("flinch");
  if (c.volatiles.has("flinch")) {
    b.msg(c.name() + " flinched and couldn't move!");
    if (const json* of = get(c.hooks(), "onFlinch")) b.boost(c, *get(of, "stats"));
    for (const auto& p : b.fieldParts())
      if (const json* fd = get(p.mods, "flinchDamage"); fd && !c.fainted() && !truthy(get(c.hooks(), "magicGuard")) && !jsonHas(get(fd, "exemptAbilities"), c.ability))
        b.applyDamage(c, std::max(1.0, jsFloor(c.maxHp() * num(get(fd, "percent"), 0))), {true, nullptr});
    return false;
  }
  if (c.disabledMove && *c.disabledMove == move.id) { b.msg(c.name() + "'s " + move.name + " is disabled!"); return false; }
  if (c.volatiles.has("taunt") && move.category == "status") { b.msg(c.name() + " can't use " + move.name + " after the taunt!"); return false; }
  if (const std::string v = b.flagDisabledBy(c, move); !v.empty()) { b.msg(c.name() + " can't use " + move.name + " because of " + v + "!"); return false; }
  if (b.imprisoned(c, move.id)) { b.msg(c.name() + " can't use its sealed " + move.name + "!"); return false; }
  if (c.volatiles.has("torment") && c.lastMoveId && *c.lastMoveId == move.id) { b.msg(c.name() + " can't use the same move twice in a row due to the torment!"); return false; }
  for (const auto& [v, n] : c.volatiles.snapshot()) {
    const json* def = b.data.volatiles.find(v);
    const json* sh = get(def, "selfHit");
    if (!sh) continue;
    if (truthy(get(def, "countOnMove")) && n > 0) {
      if (n <= 1) { b.endVolatile(c, v); continue; }
      c.volatiles.set(v, n - 1);
    }
    b.msg(b.fmtVolatile(str(get(sh, "message"), "{name} is affected by {volatile}!"), c, *def));
    if (chance(b.rng, num(get(sh, "chance"), 0))) {
      b.msg(b.fmtVolatile(str(get(sh, "hitMessage"), "It hurt itself!"), c, *def));
      MoveDef self = b.fallbackMove();
      self.id = "__self-hit"; self.name = str(get(def, "name")); self.type = "???"; self.category = "physical";
      self.power = num(get(sh, "power"), 0); self.onHitEffects = json::array(); self.flags.clear();
      self.fixedDamage = nullptr; self.variablePower = nullptr; self.multiHit.reset();
      int roll = randInt(b.rng, 0, 15);
      DamageResult r = b.computeDamage(c, c, self, {"???", self.power, false, false, roll, true});
      b.applyDamage(c, r.damage, {false, nullptr});
      return false;
    }
  }
  if (c.volatiles.has("infatuation") && chance(b.rng, 0.5)) { b.msg(c.name() + " is immobilized by love!"); return false; }
  if (c.hasStatus("par") && chance(b.rng, 0.25)) { b.msg(c.name() + " is paralyzed! It can't move!"); return false; }
  return true;
}
}  // namespace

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

void Battle::pursue(BattleCreature& c) {
  if (!turnQueue) return;
  auto& q = *turnQueue;
  const auto& act = sides[c.side].active;
  const int slot = static_cast<int>(std::find(act.begin(), act.end(), &c) - act.begin());
  for (int i = turnPos + 1; i < static_cast<int>(q.size()) && !c.fainted() && !ended; i++) {
    TurnEntry e = q[static_cast<size_t>(i)];
    if (e.a.kind != Action::Move || e.c->side == c.side || e.c->fainted() || sides[e.side].active[e.a.slot] != e.c) continue;
    if (!truthy(get(&moveFor(*e.c, e.a).raw, "hitsSwitchingTarget")) || (e.a.target && (e.a.target->side != c.side || e.a.target->slot != slot))) continue;
    q.erase(q.begin() + i); i--;
    e.c->movedThisTurn = true;
    e.c->moveActions++;
    pursued = &c;
    Action a = e.a;
    a.target = SlotRef{c.side, slot};
    try { useMove(*e.c, a); } catch (...) { pursued = nullptr; throw; }
    pursued = nullptr;
    runEjects();
  }
}

void Battle::noteMoveFailure(BattleCreature& user, size_t logStart) {
  const std::string used = user.name() + " used ";
  size_t i = logStart;
  while (i < log.size() && log[i].rfind(used, 0) != 0) i++;
  if (i >= log.size()) return;
  bool failed = moveLanded.has_value() && !*moveLanded;
  if (!moveLanded) {
    const std::string missed = user.name() + "'s attack missed";
    const std::string prot = " protected itself!";
    for (size_t j = i + 1; j < log.size() && !failed; j++) {
      const std::string& l = log[j];
      failed = l == "But it failed!" || l == "But there was no target..." || l.rfind(missed, 0) == 0
        || (l.size() >= prot.size() && l.compare(l.size() - prot.size(), prot.size(), prot) == 0 && l != user.name() + prot) || l.rfind("It doesn't affect", 0) == 0;
    }
  }
  moveLanded.reset();
  if (failed) user.failedTurn = turn;
}

void Battle::useMove(BattleCreature& user, const Action& a) {
  fieldTrigger.reset();
  user.repeatGuard.reset();
  for (const auto& [v, n] : user.volatiles.snapshot()) if (truthy(get(data.volatiles.find(v), "endsOnOwnMove"))) {
    user.volatiles.erase(v); user.volatileSource.erase(v);
    if (truthy(get(data.volatiles.find(v), "failsIfRepeated"))) user.repeatGuard = v;
  }
  const size_t logStart = log.size();
  shelled.clear();
  moveLanded.reset();
  moveKoed = false;
  BattleCreature* prevUser = currentMoveUser;
  currentMoveUser = &user;
  try { useMoveInner(user, a); } catch (...) { currentMoveUser = prevUser; abilityIgnorer = nullptr; powerRoll.reset(); gemBoost.reset(); volatileBoosts.reset(); rolledPower.reset(); levelRoll.reset(); calledBoost.reset(); categoryShift.reset(); activeCombo.reset(); throw; }
  levelRoll.reset();
  calledBoost.reset();
  categoryShift.reset();
  activeCombo.reset();
  currentMoveUser = prevUser;
  abilityIgnorer = nullptr;
  powerRoll.reset();
  gemBoost.reset();
  volatileBoosts.reset();
  rolledPower.reset();
  noteMoveFailure(user, logStart);
  dance(user, a);
  std::optional<FieldTrigger> ft = std::move(fieldTrigger);
  fieldTrigger.reset();
  if (ft && ft->used) afterMoveField(*ft);
  flushStageEvents();
  petrifyDrain(user);
  // a move that just ran out of PP gets some back (Leppa Berry)
  const bool hasSlot = a.moveIndex >= 0 && a.moveIndex < static_cast<int>(user.ref->moves.size());
  if (const double leppa = num(get(heldOf(user), "ppRestore"), 0); leppa != 0 && hasSlot && user.ref->moves[a.moveIndex].pp == 0 && !user.fainted() && canEatBerry(user)) {
    auto& s = user.ref->moves[a.moveIndex];
    msg(user.name() + " restored " + data.getMove(s.id).name + "'s PP using its " + itemName(user.item) + "!");
    consumeItem(user);
    s.pp = std::min(s.maxPp, static_cast<int>(leppa));
  }
  runSymbiosis();
  runEjects();
}

void Battle::dance(BattleCreature& user, const Action& a) {
  if (dancing || ended || !lastMoveUsedId || user.failedTurn == turn || !data.moves.has(*lastMoveUsedId)) return;
  const MoveDef& move = data.getMove(*lastMoveUsedId);
  if (!move.hasFlag("dance")) return;
  std::vector<BattleCreature*> dancers;
  for (auto* d : allActive()) if (d != &user && !d->fainted() && truthy(get(d->hooks(), "copiesDanceMoves"))) dancers.push_back(d);
  std::stable_sort(dancers.begin(), dancers.end(), [&](BattleCreature* x, BattleCreature* y) { return speed(*y) < speed(*x); });
  auto slotOf = [&](BattleCreature* c) { const auto& act = sides[c->side].active; for (int k = 0; k < static_cast<int>(act.size()); ++k) if (act[k] == c) return k; return -1; };
  for (auto* d : dancers) {
    if (d->fainted() || ended) continue;
    SlotRef aim = d->side == user.side && a.target && a.target->side != d->side ? *a.target : SlotRef{user.side, slotOf(&user)};
    msg("[" + abilityName(*d) + "] " + d->name() + " joined in the dance!");
    dancing = true;
    externalMove = ExternalMove{d, &move};
    Action da;
    da.kind = Action::Move; da.slot = slotOf(d); da.moveIndex = -1;
    if (aim.slot >= 0) da.target = aim;
    try { useMove(*d, da); } catch (...) { dancing = false; externalMove.reset(); throw; }
    dancing = false; externalMove.reset();
  }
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

std::vector<Battle::Find> Battle::afterBattleFinds() {
  std::vector<Find> out;
  for (auto& up : sides[0].party) {
    BattleCreature& c = *up;
    const json* ab = get(c.hooks(), "afterBattleItem");
    const json* items = get(ab, "items");
    if (!ab || c.ref->item || !items || items->empty()) continue;
    const double p = get(ab, "chance") ? num(get(ab, "chance"), 0) : num(get(ab, "chancePerTenLevels"), 0) * std::ceil(c.ref->level / 10.0);
    if (!chance(rng, std::min(1.0, p))) continue;
    const Id item = items->size() == 1 ? (*items)[0].get<std::string>() : (*items)[randInt(rng, 0, static_cast<int>(items->size()) - 1)].get<std::string>();
    if (data.items.has(item)) out.push_back({c.ref, item});
  }
  return out;
}

void Battle::runSymbiosis() {
  while (!symbiosisQueue.empty()) {
    BattleCreature* c = symbiosisQueue.front();
    symbiosisQueue.erase(symbiosisQueue.begin());
    BattleCreature* g = allyOf(*c);
    if (!g || g->fainted() || c->fainted() || c->item || !g->item || !truthy(get(g->hooks(), "passesItemToAlly")) || !itemRemovable(*g)) continue;
    c->item = g->item; g->item.reset();
    msg("[" + abilityName(*g) + "] " + g->name() + " shared its " + itemName(c->item) + " with " + c->name() + "!");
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

bool Battle::dampActive(const BattleCreature& user, const BattleCreature* except) const {
  for (const auto* o : allActive())
    if (o != except && !o->fainted() && truthy(get(defHooks(&user, *o), "preventsSelfKO"))) return true;
  return false;
}

void Battle::faintSelf(BattleCreature& c) {
  if (c.fainted()) return;
  c.ref->hp = 0;
  onFaint(c);
}

void Battle::useMoveInner(BattleCreature& user, const Action& a) {
  selfSwitch.reset();
  syncWeatherTypes();
  const MoveDef* ext = externalMove && externalMove->user == &user ? externalMove->move : nullptr;
  externalMove.reset();
  const MoveDef& baseMove = ext ? fieldMove(*ext) : moveFor(user, a);
  // Tera Blast as a Terastallized user fires it (the reference swaps it in just before use; nothing in between reads the difference)
  std::optional<MoveDef> teraCopy;
  if (teraBlastActive(user, baseMove)) teraCopy = teraBlastFor(user, baseMove);
  const MoveDef& move = teraCopy ? *teraCopy : baseMove;
  bool guards = false;
  for (const auto& e : move.onHitEffects)
    if ((str(get(e, "type")) == "volatile" && isGuard(str(get(e, "volatile")))) || (str(get(e, "type")) == "swapPositions" && truthy(get(e, "stall")))) guards = true;
  if (!guards) user.protectStreak = 0;
  const bool continuing = user.locked && user.locked->moveId == move.id;
  if (user.locked && !continuing) user.locked.reset();
  if (!canAct(*this, user, move)) { user.locked.reset(); freeCarried(user, true); return; }
  if (truthy(get(user.hooks(), "truant"))) user.truantLoaf = true;

  // onBeforeMove: stance changes and automatic mega evolution
  const json* bm = get(user.hooks(), "onBeforeMove");
  if (truthy(get(bm, "autoMega"))) megaEvolve(user);
  if (const json* st = get(bm, "stance")) {
    const json* df = get(st, "defensiveFlag");
    const json* dm = get(st, "defensiveMoves");
    bool goDefensive = move.category == "status" && (!truthy(df) || move.hasFlag(df->get<std::string>())) && (!dm || jsonHas(dm, move.id));
    const json* wantKey = move.category != "status" ? get(st, "offensiveForm") : goDefensive ? get(st, "defensiveForm") : nullptr;
    auto want = truthy(wantKey) ? user.resolveForm(idOf(*wantKey)) : std::nullopt;
    if (!user.megaEvolved && !user.transformed && want && *want != user.formId) {
      user.changeForm(*want, false);
      msg(user.name() + " changed to " + user.species().name + "!");
      if (const json* sw = get(st, move.category != "status" ? "toOffensiveStats" : "toDefensiveStats")) boost(user, *sw);
    }
  }

  if (const json* fh = get(&move.raw, "failsIfHit"); fh && !user.hitBy.empty()) { msg(replaceAll(str(get(fh, "message")), "{name}", user.name())); return; }
  if (const json* ns = get(&move.raw, "needsSprung"); ns && !user.sprung) { msg(replaceAll(str(get(ns, "message")), "{name}", user.name())); return; }
  bool hasSlot = a.moveIndex >= 0 && a.moveIndex < static_cast<int>(user.ref->moves.size());
  // the second turn of a two-turn move and the later turns of a rampage use no PP
  if (move.id != fallbackMove().id && hasSlot && !continuing) { auto& s = user.ref->moves[a.moveIndex]; s.pp = std::max(0, s.pp - 1); }
  user.consecutiveUses = user.lastMoveId && *user.lastMoveId == move.id ? user.consecutiveUses + 1 : 0;
  user.lastMoveId = move.id;
  user.movesUsed.insert(move.id);
  if (truthy(get(heldOf(user), "lockMove")) && !user.lockedMove && move.id != fallbackMove().id) user.lockedMove = hasSlot ? user.ref->moves[a.moveIndex].id : move.id;
  if (truthy(get(&move.raw, "locksUser")) && hasSlot) user.moveLock = user.ref->moves[a.moveIndex].id;
  if (const json* cm = get(&move.raw, "callsMove")) {
    const MoveDef* called = calledMove(user, move, a);
    msg(user.name() + " used " + move.name + "!");
    if (!called) { msg("But it failed!"); lastMoveUsedId = move.id; return; }
    if (const json* m = get(cm, "message")) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", user.name()), "{move}", called->name));
    if (const json* ss = get(cm, "selfStats")) boost(user, *ss);
    const MoveDef& np = called->naturePower.empty() ? fieldMove(*called) : naturePowerMove(*called);
    std::optional<MoveDef> tc;
    if (teraBlastActive(user, np)) tc = teraBlastFor(user, np);
    Action a2 = a;
    if (!get(&np.raw, "callsMove")) if (const json* pm = get(cm, "powerMultiplier"); pm && pm->get<double>() != 0) calledBoost = pm->get<double>();
    if (str(get(cm, "from")) != "targetChosen") a2.target.reset();
    lastMoveUsedId = (tc ? *tc : np).id;
    useMoveBody(user, a2, tc ? *tc : np, continuing, hasSlot);
    return;
  }
  lastMoveUsedId = move.id;
  useMoveBody(user, a, move, continuing, hasSlot);
}

const MoveDef* Battle::calledMove(BattleCreature& user, const MoveDef& move, const Action& a) {
  const json* cm = get(&move.raw, "callsMove");
  const std::string from = str(get(cm, "from"));
  std::vector<Id> pool;
  if (from == "any") { pool = data.moves.ids(); std::sort(pool.begin(), pool.end()); }
  else if (from == "ownMoves") { if (user.hasStatus("slp")) for (const auto& m : user.ref->moves) pool.push_back(m.id); }
  else if (from == "party") { for (const auto& p : sides[user.side].party) if (p.get() != &user) for (const auto& m : p->ref->moves) pool.push_back(m.id); }
  else if (from == "lastUsed") { if (lastMoveUsedId) pool.push_back(*lastMoveUsedId); }
  else if (from == "targetChosen") {
    BattleCreature* t = nullptr;
    if (a.target) t = sides[a.target->side].active[a.target->slot];
    else for (auto* f : foeSide(user).active) if (f && !f->fainted()) { t = f; break; }
    auto it = t ? chosen.find(t) : chosen.end();
    const MoveDef* tm = t && !t->fainted() && !t->movedThisTurn && it != chosen.end() && it->second.kind == Action::Move ? &moveFor(*t, it->second) : nullptr;
    if (tm && tm->category != "status") pool.push_back(tm->id);
  } else {
    BattleCreature* t = nullptr;
    if (a.target) t = sides[a.target->side].active[a.target->slot];
    else for (auto* f : foeSide(user).active) if (f && !f->fainted()) { t = f; break; }
    if (t && !t->fainted() && t->lastMoveId) pool.push_back(*t->lastMoveId);
  }
  const std::string req = str(get(cm, "requireFlag")), excl = str(get(cm, "excludeFlag"));
  std::vector<const MoveDef*> list;
  for (const auto& id : pool) {
    if (!data.moves.has(id)) continue;
    const MoveDef& m = data.getMove(id);
    if (m.id == fallbackMove().id || get(&m.raw, "callsMove") || m.charge.is_object() || m.rampage || m.recharge) continue;
    if (!req.empty() && !m.hasFlag(req)) continue;
    if (!excl.empty() && m.hasFlag(excl)) continue;
    if (const json* mp = get(cm, "minPower"); truthy(mp) && m.power < mp->get<double>()) continue;
    list.push_back(&m);
  }
  if (list.empty()) return nullptr;
  return list.size() == 1 ? list[0] : list[randInt(rng, 0, static_cast<int>(list.size()) - 1)];
}

void Battle::useMoveBody(BattleCreature& user, const Action& a, const MoveDef& move, bool continuing, bool hasSlot) {
  const int streakBefore = user.moveStreak && user.moveStreak->id == move.id ? user.moveStreak->n : 0;
  if (user.moveStreak && user.moveStreak->id != move.id) user.moveStreak.reset();
  // Z-crystal: single-use power-up, consumes the crystal
  std::optional<double> zPower;
  if (a.z && canZ(user, move)) {
    const json* z = get(data.items.find(*user.item), "zCrystal");
    const json& table = (*z)["powerTable"];
    for (auto& row : table) if (move.power <= row[0].get<double>()) { zPower = row[1].get<double>(); break; }
    if (!zPower) zPower = table.back()[1].get<double>();
    ownSide(user).zUsed = true;
    msg(user.name() + " unleashed its full power with the " + str(get(data.getItem(*user.item), "name")) + "!");
    user.item.reset();
    user.ref->item.reset();
  }
  if (move.charge.is_object() && !continuing && !(zPower && *zPower != 0)) {
    const json& ch = move.charge;
    // a field that makes the move fail stops it before it charges (Dig on a water surface)
    for (const auto& p : std::vector<FieldPart>(fieldParts()))
      if (const json* fms = get(p.mods, "failMoves"))
        for (auto& fm : *fms)
          if (fieldFilterOk(fm, &user, nullptr, move, move.type)) {
            msg(user.name() + " used " + move.name + "!");
            std::string m = get(fm, "message") ? str(get(fm, "message")) : std::string("But it failed!");
            msg(replaceAll(replaceAll(m, "{name}", user.name()), "{field}", str(get(p.field, "name"))));
            return;
          }
    const json* ct = get(&move.raw, "carriesTarget");
    BattleCreature* carried = nullptr;
    if (ct) {
      auto ts = resolveTargets(user, move, a.target, move.type);
      carried = ts.empty() ? nullptr : ts[0];
      const json* wl = get(ct, "weightLimit");
      if (!carried || carried->fainted() || carried->side == user.side || hasVolatileWith(*carried, "substitute")
          || (wl && weightOf(*carried) >= wl->get<double>()) || (carried->locked && carried->locked->kind == "charge") || carried->carriedBy) {
        msg(user.name() + " used " + move.name + "!");
        msg("But it failed!");
        return;
      }
    }
    std::string m = str(get(ch, "message"));
    for (size_t p = m.find("{name}"); p != std::string::npos; p = m.find("{name}", p + user.name().size())) m.replace(p, 6, user.name());
    m = replaceAll(m, "{target}", carried ? carried->name() : std::string());
    takeGulpCatch(user, move);
    msg(m);
    if (const double sd = num(get(ch, "selfDamagePercent"), 0); sd != 0 && !truthy(get(user.hooks(), "magicGuard"))) applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * sd)), {true, nullptr});
    if (const double td = num(get(ch, "targetDamagePercent"), 0); td != 0 && carried && !carried->fainted() && !truthy(get(carried->hooks(), "magicGuard")))
      applyDamage(*carried, std::max(1.0, jsFloor(carried->maxHp() * td)), {true, nullptr});
    if (user.fainted()) { if (carried) freeCarried(user, false); return; }
    if (const json* ss = get(ch, "selfStats")) boost(user, *ss);
    bool inWeather = truthy(get(ch, "skip")) || (activeWeather() && jsonHas(get(ch, "skipInWeather"), activeWeather()->id));
    if (!inWeather && truthy(get(heldOf(user), "skipCharge"))) {
      msg(user.name() + " became fully charged due to its " + itemName(user.item) + "!");
      user.item.reset();
    } else if (!inWeather) {
      user.locked = BattleCreature::Locked{move.id, "charge", 1, a.target, str(get(ch, "invulnerable"))};
      if (carried) { carried->carriedBy = &user; carried->carriedMove = move.id; }
      return;
    }
  }
  if (continuing && user.locked && user.locked->kind == "charge") { user.locked.reset(); freeCarried(user, false); }
  if (const json* sd = get(&move.raw, "storesDamage")) {
    if (!continuing || !user.stored) {
      user.stored = BattleCreature::Stored{};
      user.locked = BattleCreature::Locked{move.id, "store", static_cast<int>(num(get(sd, "turns"), 0)), a.target, "", 0};
      msg(user.name() + " is storing energy!");
      return;
    }
    if (user.locked && --user.locked->turns > 0) { msg(user.name() + " is storing energy!"); return; }
    user.locked.reset();
    const BattleCreature::Stored st = *user.stored;
    user.stored.reset();
    msg(user.name() + " unleashed its energy!");
    BattleCreature* t = st.from;
    if (!st.damage || !t || t->fainted() || !t->isActive) { msg("But it failed!"); return; }
    applyDamage(*t, st.damage * num(get(sd, "multiplier"), 1), {false, &user, move.category == "status" ? std::string("physical") : move.category});
    return;
  }
  cycleUsed = false;
  {
    auto cw = comboWaiting.find(&user);
    std::optional<Id> cbFrom;
    if (cw != comboWaiting.end()) { cbFrom = cw->second; comboWaiting.erase(cw); }
    const json* cbPart = cbFrom && data.moves.has(*cbFrom) ? get(get(get(&data.getMove(*cbFrom).raw, "combo"), "partners"), move.id) : nullptr;
    const json* combo = get(&move.raw, "combo");
    if (cbPart) activeCombo = ActiveCombo{&user, str(get(cbPart, "type")), num(get(cbPart, "power"), 0), str(get(cbPart, "condition")), str(get(cbPart, "side"))};
    else if (combo && turnQueue) {
      auto& q = *turnQueue;
      for (size_t i = static_cast<size_t>(turnPos + 1); i < q.size(); ++i) {
        TurnEntry e = q[i];
        if (e.side != user.side || e.c == &user || e.c->fainted() || e.a.kind != Action::Move) continue;
        const MoveDef& m2 = moveFor(*e.c, e.a);
        if (m2.id == move.id || !get(get(combo, "partners"), m2.id)) continue;
        q.erase(q.begin() + static_cast<long>(i));
        q.insert(q.begin() + (turnPos + 1), e);
        comboWaiting[e.c] = move.id;
        msg(replaceAll(replaceAll(str(get(combo, "waitMessage")), "{name}", user.name()), "{ally}", e.c->name()));
        return;
      }
    }
  }
  if (truthy(get(&move.raw, "randomType"))) if (const json* pool = get(data.typechart, "types"); pool && !pool->empty()) {
    rolledMoveType = (*pool)[static_cast<size_t>(randInt(rng, 0, static_cast<int>(pool->size()) - 1))].get<std::string>();
    rolledMoveTypeFor = move.id;
  }
  ResolvedType rt = resolveMoveType(user, move);
  // a damaging move that changes the field hits 1.3x harder
  const Transition transition = fieldTransition(user, move, rt.type);
  if (transition.rule && transition.rule->contains("to") && move.category != "status") rt.powerMult *= 1.3;
  if (!move.userFaints.empty() && dampActive(user)) {
    for (auto* o : allActive()) if (!o->fainted() && truthy(get(defHooks(&user, *o), "preventsSelfKO"))) {
      msg("[" + abilityName(*o) + "] " + user.name() + " cannot use " + move.name + "!");
      break;
    }
    return;
  }
  abilityIgnorer = move.ignoresAbility || (move.category == "status" && truthy(get(user.hooks(), "statusMovesIgnoreAbilities"))) ? &user : nullptr;
  if (hasSlot && user.ref->moves[a.moveIndex].id != move.id) {
    const MoveDef& called = data.getMove(user.ref->moves[a.moveIndex].id);
    if (!called.naturePower.empty()) { msg(user.name() + " used " + called.name + "!"); msg(called.name + " turned into " + move.name + "!"); }
  }
  msg(user.name() + " used " + (zPower && *zPower != 0 ? "Z-" : "") + move.name + "!");
  if (!continuing) takeGulpCatch(user, move);
  if (activeCombo && activeCombo->user == &user) if (const json* cb = get(&move.raw, "combo")) msg(str(get(cb, "comboMessage")));
  precedingMove = lastAnnounced;
  lastAnnounced = Announced{move.id, turn};
  chanceBoost = 1;
  if (const json* pc = get(&move.raw, "powerChance"); pc && chance(rng, num(get(pc, "chance"), 0) / 100)) {
    chanceBoost = num(get(pc, "multiplier"), 1);
    msg(replaceAll(str(get(pc, "message")), "{name}", user.name()));
  }
  if (const json* wb = get(rawWeatherDef(), "blocksMoveTypes"); wb && move.category != "status" && jsonHas(get(wb, "types"), rt.type)) { msg(str(get(wb, "message"))); return; }
  if (move.hasFlag("snatch") && !snatching) {
    BattleCreature* thief = nullptr;
    for (auto* o : allActive()) if (o != &user && !o->fainted() && hasVolatileWith(*o, "snatches")) { thief = o; break; }
    if (thief) {
      for (const auto& [v, n] : thief->volatiles.snapshot()) if (truthy(get(data.volatiles.find(v), "snatches"))) { thief->volatiles.erase(v); thief->volatileSource.erase(v); }
      msg(thief->name() + " snatched " + user.name() + "'s move!");
      snatching = true;
      externalMove = ExternalMove{thief, &data.getMove(move.id)};
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sides[thief->side].active.size()); ++k) if (sides[thief->side].active[k] == thief) slot = k;
      Action ta; ta.kind = Action::Move; ta.slot = slot; ta.moveIndex = -1;
      try { useMove(*thief, ta); } catch (...) { snatching = false; externalMove.reset(); throw; }
      snatching = false; externalMove.reset();
      return;
    }
  }
  if (truthy(get(&move.raw, "chainsWithAllies")) && turnQueue) {
    auto& q = *turnQueue;
    std::vector<TurnEntry> pulled;
    for (size_t i = static_cast<size_t>(turnPos + 1); i < q.size(); ++i) {
      TurnEntry& e = q[i];
      if (e.side != user.side || e.c == &user || e.c->fainted() || e.a.kind != Action::Move || moveFor(*e.c, e.a).id != move.id) continue;
      pulled.push_back(e); q.erase(q.begin() + static_cast<long>(i)); --i;
    }
    q.insert(q.begin() + (turnPos + 1), pulled.begin(), pulled.end());
    for (auto& e : pulled) chained.insert(e.c);
  }
  for (const auto& [v, n] : user.volatiles.snapshot()) {
    const json* bu = get(data.volatiles.find(v), "blowsUpOnType");
    if (!bu || str(get(bu, "type")) != rt.type) continue;
    msg(replaceAll(get(bu, "message") ? str(get(bu, "message")) : std::string("{name} exploded!"), "{name}", user.name()));
    if (!truthy(get(user.hooks(), "magicGuard"))) applyDamage(user, std::max(1.0, jsRound(user.maxHp() * num(get(bu, "damagePercent"), 0))), {true});
    return;
  }
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* fms = get(p.mods, "failMoves"))
      for (auto& fm : *fms)
        if (fieldFilterOk(fm, &user, nullptr, move, rt.type)) {
          std::string m = get(fm, "message") ? str(get(fm, "message")) : std::string("But it failed!");
          msg(replaceAll(replaceAll(m, "{name}", user.name()), "{field}", str(get(p.field, "name"))));
          return;
        }
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* om = get(get(get(p.mods, "moveOverrides"), move.id), "message"))
      msg(replaceAll(replaceAll(om->get<std::string>(), "{name}", user.name()), "{field}", str(get(p.field, "name"))));
  fieldTrigger = FieldTrigger{&user, move.id, rt.type, false, transition.rule, transition.from && transition.from->isOverlay, transition.from ? transition.from->field : nullptr, move};
  // from Gen 5 the user faints the moment the move is used; the hits still use its stats
  const bool selfKO = move.userFaints == "always";
  if (selfKO) faintSelf(user);

  const std::string type = rt.type;
  if (truthy(get(user.hooks(), "protean")) && !user.proteanUsed && !user.terastallized && type != "???" && !(user.types().size() == 1 && user.types()[0] == type)) {
    user.setTypes(std::vector<std::string>{type});
    user.proteanUsed = true;
    msg("[" + abilityName(user) + "] " + user.name() + " transformed into the " + type + " type!");
  }
  auto targets = resolveTargets(user, move, a.target, type);
  // Counter-style moves strike whoever last hurt the user this turn.
  if (move.fixedDamage.is_object() && str(get(move.fixedDamage, "kind")) == "counter" && user.lastHit && !user.lastHit->from->fainted() && user.lastHit->from->isActive)
    targets = {user.lastHit->from};
  if (!continuing && hasSlot && move.id != fallbackMove().id)
    for (auto* t : targets) if (t->side != user.side && !t->fainted() && truthy(get(t->hooks(), "pressure"))) {
      const json* pr = get(t->hooks(), "pressure");
      auto& s = user.ref->moves[a.moveIndex];
      s.pp = std::max(0, s.pp - (pr->is_number() ? pr->get<int>() - 1 : 1));
    }
  if (move.firstTurnOnly && user.moveActions > 1) { msg("But it failed!"); return; }
  if (const json* fu = get(&move.raw, "failsIfUserHas")) for (const auto& v : *fu) if (user.volatiles.has(v.get<std::string>())) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "categoryByBetterStat")) && !targets.empty() && move.category != "status") {
    const BattleCreature& t = *targets[0];
    const double base = jsFloor((2.0 * user.ref->level) / 5 + 2) * move.power;
    const double phys = jsFloor(jsFloor(base * stat(user, ATK)) / stat(t, DEF));
    const double spec = jsFloor(jsFloor(base * stat(user, SPA)) / stat(t, SPD));
    categoryShift = CategoryShift{&user, move.id, phys > spec || (phys == spec && randInt(rng, 0, 1) == 0) ? "physical" : "special"};
  }
  {
    bool fail = false;
    if (truthy(get(&move.raw, "needsOtherMovesUsed"))) {
      int others = 0;
      for (const auto& x : user.ref->moves) if (x.id != move.id) { others++; if (!user.movesUsed.count(x.id)) fail = true; }
      if (!others) fail = true;
    }
    if (truthy(get(&move.raw, "needsBerryEaten")) && !user.ateBerry) fail = true;
    if (truthy(get(&move.raw, "needsStockpile")) && !user.stockpile) fail = true;
    if (truthy(get(&move.raw, "needsBerry")) && !(truthy(get(heldOf(user), "berry")) && canEatBerry(user))) fail = true;
    if (fail) { msg("But it failed!"); return; }
  }
  if (get(&move.raw, "usesUpType") && !user.hasType(type)) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "needsTargetItem")) && (targets.empty() || !targets[0]->item)) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "asleepOnly")) && !user.hasStatus("slp")) { msg("But it failed!"); return; }
  if (const json* ub = get(&move.raw, "usableBy")) {
    const SpeciesDef& sp = user.species();
    bool ok = false;
    for (const auto& e : *ub) { const std::string id = e.get<std::string>(); if (id == sp.id || (sp.baseSpecies && id == *sp.baseSpecies) || (sp.baseDexId && id == std::to_string(*sp.baseDexId))) ok = true; }
    if (!ok) { msg("But it failed!"); return; }
  }
  if (truthy(get(&move.raw, "needsBench")) && benchFor(user.side).empty()) { msg("But it failed!"); return; }
  if ((truthy(get(&move.raw, "flingsItem")) && !(get(usableItem(user), "fling") && itemRemovable(user))) || (truthy(get(&move.raw, "naturalGift")) && !get(usableItem(user), "naturalGift"))) { msg("But it failed!"); return; }
  if (truthy(get(&move.raw, "needsTargetPriority"))) {
    BattleCreature* t = targets.empty() ? nullptr : targets[0];
    auto it = t ? chosen.find(t) : chosen.end();
    const MoveDef* tm = t && it != chosen.end() && it->second.kind == Action::Move ? &moveFor(*t, it->second) : nullptr;
    if (!t || t->movedThisTurn || !tm || tm->category == "status" || tm->priority + priorityBonus(*t, *tm) <= 0) { msg("But it failed!"); return; }
  }
  if (move.needsTargetAttacking) {
    BattleCreature* t = targets.empty() ? nullptr : targets[0];
    auto it = t ? chosen.find(t) : chosen.end();
    if (!t || t->movedThisTurn || it == chosen.end() || it->second.kind != Action::Move || moveFor(*t, it->second).category == "status") { msg("But it failed!"); return; }
  }
  if (move.category == "status") { fieldTrigger->used = true; applyStatusMove(user, move, targets, type); finishSelfSwitch(user, a, move); return; }
  if (targets.empty()) { msg("But there was no target..."); return; }
  if (move.delayed.is_object() && !(zPower && *zPower != 0)) {
    BattleCreature* t = targets[0];
    auto& act = sides[t->side].active;
    int slot = static_cast<int>(std::find(act.begin(), act.end(), t) - act.begin());
    for (const auto& f : futureAttacks) if (f.side == t->side && f.slot == slot) { msg("But it failed!"); return; }
    futureAttacks.push_back({t->side, slot, &user, move.id, type, static_cast<int>(num(get(move.delayed, "turns"), 0))});
    std::string m = str(get(move.delayed, "message"));
    for (size_t p = m.find("{name}"); p != std::string::npos; p = m.find("{name}", p + user.name().size())) m.replace(p, 6, user.name());
    msg(m);
    return;
  }
  if (const json* fs = get(&move.raw, "fieldStreakPower")) {
    auto it = moveTurnStreaks.find(move.id);
    const int mx = static_cast<int>(num(get(fs, "maxMultiplier"), 0));
    const int n = it == moveTurnStreaks.end() || it->second.turn < turn - 1 ? 1 : it->second.turn == turn - 1 ? std::min(mx, it->second.n + 1) : it->second.n;
    moveTurnStreaks[move.id] = TurnStreak{turn, n};
  }
  if (str(get(&move.fixedDamage, "kind")) == "levelRandom")
    levelRoll = randInt(rng, static_cast<int>(num(get(&move.fixedDamage, "min"), 50)), static_cast<int>(num(get(&move.fixedDamage, "max"), 150)));
  if (const json* rp = get(&move.raw, "randomPower"); rp && rp->is_array() && !rp->empty()) {
    double total = 0;
    for (const auto& o : *rp) total += num(get(&o, "weight"), 0);
    double r = jsFloor(rng.next() * total);
    for (const auto& o : *rp) { const double w = num(get(&o, "weight"), 0); if (r < w) { rolledPower = o; break; } r -= w; }
  }
  rollFieldPower(user, move, type);
  if (const json* gem = get(heldOf(user), "typeGem"); gem && str(get(gem, "type")) == type && move.fixedDamage.is_null()) {
    msg("The " + itemName(user.item) + " strengthened " + move.name + "'s power!");
    const double gm = num(get(gem, "multiplier"), 1);
    consumeItem(user);
    gemBoost = PowerRoll{&user, move.id, gm};
  }
  // volatiles that power up the next move (Charge, Helping Hand); Charge is used up by the move
  for (const auto& [v, n] : user.volatiles.snapshot()) {
    const json* pb = get(data.volatiles.find(v), "powerBoost");
    if (!pb) continue;
    if (const json* ts = get(pb, "types"); ts && !jsonHas(ts, type)) continue;
    if (!volatileBoosts) volatileBoosts = VolatileBoosts{&user, move.id, {}};
    volatileBoosts->multipliers.push_back(num(get(pb, "multiplier"), 1));
    if (truthy(get(pb, "consumedOnUse"))) { user.volatiles.erase(v); user.volatileSource.erase(v); }
  }

  bool spread = format == "doubles" && targets.size() > 1;
  if (spread) queueStageEvent("spread");
  double totalDealt = 0;
  std::vector<int> onceDone;

  bool anyLanded = false;
  protectStopped = false;
  rolledSubType.clear();
  for (const auto& p : fieldParts())
    if (const json* sts = get(p.mods, "subTypes"))
      for (auto& st : *sts) {
        const json* rf = get(st, "randomFrom");
        if (str(get(st, "type")) == "random" && rf && rf->is_array() && !rf->empty() && fieldFilterOk(st, &user, nullptr, move, type))
          rolledSubType = (*rf)[static_cast<size_t>(randInt(rng, 0, static_cast<int>(rf->size()) - 1))].get<std::string>();
      }
  bool anyKo = false;
  bool fieldMsgShown = false;
  std::optional<MoveDef> perHitMove, restMove;
  if (truthy(get(&move.raw, "secondaryPerHit"))) {
    perHitMove = move; restMove = move;
    perHitMove->onHitEffects = json::array(); restMove->onHitEffects = json::array();
    for (const auto& e : move.onHitEffects) (e.contains("chance") ? perHitMove : restMove)->onHitEffects.push_back(e);
  }
  auto hitTarget = [&](BattleCreature& target, double powerScale, bool isSplash) {
    if (invulnerableTo(user, target, move)) { msg(user.name() + "'s attack missed " + target.name() + "!"); return; }
    if (&target != &user && target.side == user.side)
      if (const json* av = firstFieldMod("alliesAvoid")) { msg(replaceAll(str(get(av, "message")), "{name}", target.name())); return; }
    pierceScale = 0;
    if (bossImmune(target, move) || protectedFrom(user, target, move) || priorityBlocked(user, target, move, type) || abilityImmune(target, move, type, &user) || flagImmune(target, move)) return;
    if (pierceScale != 0) { powerScale *= pierceScale; pierceScale = 0; }
    if (const json* ct = get(get(&move.raw, "carriesTarget"), "immuneTypes")) {
      bool imm = false;
      for (const auto& t : *ct) if (target.hasType(t.get<std::string>())) imm = true;
      if (imm) { msg("It doesn't affect " + target.name() + "..."); return; }
    }
    if (truthy(get(&move.raw, "needsSharedType"))) {
      bool shared = false;
      for (const auto& ty : target.types()) if (user.hasType(ty)) shared = true;
      if (!shared) { msg("It doesn't affect " + target.name() + "..."); return; }
    }
    if (const json* ha = get(&move.raw, "healsAllies"); ha && target.side == user.side && &target != &user) {
      if (target.hp() >= target.maxHp() || hasVolatileWith(target, "blocksHealing")) { msg("But it failed!"); return; }
      healMI(target, target.maxHp() * ha->get<double>());
      msg(target.name() + "'s HP was restored.");
      anyLanded = true;
      return;
    }
    const bool subbed = subBlocks(user, target, move);
    if (move.fixedDamage.is_object() && !(zPower && *zPower != 0)) {
      const std::string kind = str(get(move.fixedDamage, "kind"));
      if ((rt.ignoreTypeChart ? 1 : effectiveness(type, target, &user, &move)) == 0) { msg("It doesn't affect " + target.name() + "..."); return; }
      if (kind == "ohko") {
        if (!fixedDamageFor(user, target, move)) { msg(target.name() + " is unaffected!"); return; }
        if (truthy(get(defHooks(&user, target), "sturdy"))) { msg("[" + abilityName(target) + "] " + target.name() + " can't be knocked out in one hit!"); return; }
        bool hit = truthy(get(user.hooks(), "noGuard")) || truthy(get(target.hooks(), "noGuard")) || rng.next() * 100 < 30 + user.ref->level - target.ref->level;
        if (!hit) { msg(user.name() + "'s attack missed " + target.name() + "!"); return; }
      } else if (!isSplash && !accuracyCheck(user, target, move.accuracy, &move)) {
        msg(user.name() + "'s attack missed " + target.name() + "!");
        missItem(user);
        return;
      }
      std::optional<double> amount = fixedDamageFor(user, target, move);
      if (!amount || *amount <= 0) { msg("But it failed!"); return; }
      if (kind == "ohko" && !subbed) msg("It's a one-hit KO!");
      anyLanded = true;
      if (subbed) totalDealt += hitSubstitute(target, *amount);
      else {
        totalDealt += applyDamage(target, *amount, {false, &user, move.category});
        afterDamagingHit(user, target, move, type, false);
        afterHitItems(user, target, move, 1, type);
        contactStatusFrom(user, target, move);
        takeHitType(user, target, type);
      }
      if (kind == "userHp" && !user.fainted()) applyDamage(user, user.hp(), {true, nullptr});
      if (!isSplash) applyEffects(user, move, subbed ? std::vector<BattleCreature*>{} : std::vector<BattleCreature*>{&target}, onceDone, totalDealt);
      return;
    }
    double variable = zPower ? *zPower : basePowerFor(user, target, move);
    if (!zPower) for (const auto& p : fieldParts()) if (const json* fp = get(get(p.mods, "fixedPower"), move.id); fp && fp->is_number()) variable = fp->get<double>();
    // Accuracy (multi-hit with perHitAccuracy rolls per hit instead)
    const std::optional<MultiHitDef> mh = (zPower && *zPower != 0) ? std::nullopt : move.multiHit;
    if (!(mh && mh->perHitAccuracy) && !isSplash && !accuracyCheck(user, target, move.accuracy, &move)) {
      const json* mr = firstFieldMod("missReflect");
      if (mr && !spread && move.category == "special" && !makesContact(user, move) && chance(rng, num(get(mr, "chance"), 0) / 100)) {
        msg(str(get(mr, "message")));
        if (const json* bo = get(mr, "boost"); bo && jsonHas(get(bo, "moveIds"), move.id)) {
          powerScale *= num(get(bo, "multiplier"), 1);
          if (truthy(get(bo, "message"))) msg(str(get(bo, "message")));
        }
      } else {
        msg(user.name() + "'s attack missed " + target.name() + "!");
        missItem(user);
        return;
      }
    }
    if (const json* bs = get(&move.raw, "breaksScreens")) {
      Side& side = sides[target.side];
      for (const auto& id : *bs) if (side.conditions.erase(id.get<std::string>()))
        msg("The " + str(get(data.sideConditions.find(id.get<std::string>()), "name"), id.get<std::string>()) + " protecting " + target.name() + "'s team shattered!");
    }
    if (get(&move.raw, "randomPower") && rolledPower && get(&*rolledPower, "healPercent")) {
      if (target.hp() >= target.maxHp()) msg("But it failed!");
      else { healMI(target, target.maxHp() * num(get(&*rolledPower, "healPercent"), 0)); msg(target.name() + " regained health!"); }
      return;
    }
    if (&target != &user) {
      const json* fa = nullptr;
      for (const auto& p : fieldParts()) if (const json* ta = get(p.mods, "typeAbsorb")) for (auto& a : *ta) if (!fa && str(get(a, "moveType")) == type && creatureOk(target, &a)) fa = &a;
      if (fa) {
        msg(get(fa, "message") ? replaceAll(str(get(fa, "message")), "{name}", target.name()) : target.name() + " had its HP restored.");
        if (!hasVolatileWith(target, "blocksHealing")) healMI(target, target.maxHp() * num(get(fa, "healPercent"), 0));
        return;
      }
    }
    // onTryHit: elemental absorb + reflect
    const json* th = get(defHooks(&user, target), "onTryHit");
    if (th && str(get(th, "absorbType")) == type) {
      double preview = computeDamage(user, target, move, {type, jsFloor(variable * rt.powerMult * powerScale), spread, false, 15, rt.ignoreTypeChart}).damage;
      const json* abDef = data.abilities.find(target.ability);
      msg("[" + (abDef ? str(get(abDef, "name"), "undefined") : std::string("undefined")) + "] " + target.name() + " absorbed the attack!");
      const json* heal = get(th, "healPercent");
      const json* stats = get(th, "stats");
      if (truthy(get(th, "cycle"))) {
        const json* cs = get(th, "cycleStats");
        const json* chl = get(th, "cycleHeal");
        const size_t n = std::max<size_t>({cs ? cs->size() : 0, chl ? chl->size() : 0, 1});
        const int ri = rollIndex(str(get(th, "cycle")), n);
        if (chl && !chl->empty()) heal = &(*chl)[ri % chl->size()];
        if (cs && !cs->empty()) stats = &(*cs)[ri % cs->size()];
      }
      if (truthy(heal)) healMI(target, target.maxHp() * frac(heal));
      if (stats && stats->is_object() && !stats->empty()) { json copy = *stats; boost(target, copy); }
      if (const json* tv = get(th, "volatile")) if (!target.volatiles.has(tv->get<std::string>())) addVolatile(target, target, tv->get<std::string>(), std::nullopt);
      if (truthy(get(th, "reflectPercent"))) {
        double refl = jsFloor(preview * frac(get(th, "reflectPercent")));
        if (refl > 0) { msg(user.name() + " was hit by the reflected energy!"); applyDamage(user, refl, {true, nullptr}); }
      }
      return;
    }
    const json* ph = get(&move.raw, "partyHits");
    std::vector<BattleCreature*> party;
    if (ph) for (auto& m : sides[user.side].party) if (m.get() == &user || (!m->fainted() && !m->status())) party.push_back(m.get());
    const double pb = num(get(user.hooks(), "parentalBond"), 0);
    const bool bond = pb != 0 && !mh && !ph && !spread && !zPower && !get(&move.raw, "charge")
      && !move.hasFlag("noparentalbond") && !move.hasFlag("charge") && !move.hasFlag("futuremove");
    Hits hits = ph ? Hits{static_cast<int>(party.size()), false} : bond ? Hits{2, false} : rollHits(mh, &user);
    int landed = 0;
    for (int i = 0; i < hits.count; ++i) {
      if (target.fainted() || (user.fainted() && !selfKO)) break;
      if (hits.perHit && i > 0) {
        int hitNo = i + 1;
        if (hitNo > mh->min.value_or(1)) {  // hits 2..min land automatically once the first one connects
          int decaySteps = std::max(0, hitNo - mh->accuracyDecayStartHit.value_or(2) + 1);
          const auto& steps = mh->accuracyDecaySteps;
          double penalty = !steps.empty()
              ? (decaySteps > 0 ? steps[std::min(decaySteps, static_cast<int>(steps.size())) - 1] : 0)
              : mh->accuracyDecayPerHit.value_or(0) * decaySteps;
          std::optional<double> acc;
          if (move.accuracy) acc = std::max(0.0, *move.accuracy - penalty);
          if (!accuracyCheck(user, target, acc, &move)) break;
        }
      } else if (hits.perHit && i == 0 && !isSplash && !accuracyCheck(user, target, move.accuracy, &move)) {
        msg(user.name() + "'s attack missed " + target.name() + "!");
        break;
      }
      double basePower = ph && !zPower
        ? num(get(ph, "base"), 0) + jsFloor(party[static_cast<size_t>(i)]->species().baseStats[ATK] / num(get(ph, "divisor"), 1))
        : variable + (mh ? mh->powerRampPerHit.value_or(0) : 0) * i;
      double power = jsFloor(basePower * rt.powerMult * powerScale);
      bool crit = rollCrit(move.critRate, &user, &target);
      if (crit) queueStageEvent("crit");
      int roll = fieldRoll(randInt(rng, 0, 15));
      veilNote.clear();
      if (const json* shell = get(defHooks(&user, target), "resistAllAtFullHp"); truthy(shell) && !rt.ignoreTypeChart && !shelled.count(&target)
          && shellHolds(typeEffectiveness(type, target, &user, &move), target, &user, &move)) {
        shelled.insert(&target);
        if (const json* sm = get(shell, "message")) msg(replaceAll(sm->get<std::string>(), "{name}", target.name()));
      }
      DamageResult r = computeDamage(user, target, move, {type, power, spread, crit, roll, rt.ignoreTypeChart, bond && i > 0 ? pb : 0});
      const std::string vNote = veilNote;
      veilNote.clear();
      // a damage calculation that used the field's cycling type moves it on
      if (cycleUsed) { fieldCycle++; cycleUsed = false; }
      if (r.eff == 0) { msg("It doesn't affect " + target.name() + "..."); return; }
      if (!fieldMsgShown) { fieldMsgShown = true; fieldPowerMessages(user, target, move, type); }
      if (!vNote.empty()) msg(replaceAll(vNote, "{name}", target.name()));
      if (!subbed && resistBerryApplies(target, type, r.eff)) {
        msg("The " + itemName(target.item) + " weakened the damage to " + target.name() + "!");
        consumeItem(target);
      }
      if (crit) msg("A critical hit!");
      if (i == 0 && r.eff > 1) msg("It's super effective!");
      if (i == 0 && r.eff < 1) msg("It's not very effective...");
      if (subbed && target.substituteHp > 0) { totalDealt += hitSubstitute(target, r.damage); landed++; continue; }
      if (subbed) break;  // the substitute already broke on an earlier hit
      double dealt = applyDamage(target, truthy(get(&move.raw, "leavesOneHp")) ? std::min(r.damage, static_cast<double>(target.hp() - 1)) : r.damage, {false, &user, catOf(user, move)});
      if (target.hasStatus("frz") && type == "Fire" && !target.fainted()) { target.setStatus(std::nullopt); msg(target.name() + " thawed out!"); }
      totalDealt += dealt;
      landed++;
      afterDamagingHit(user, target, move, type, crit);
      afterHitItems(user, target, move, r.eff, type);
      contactStatusFrom(user, target, move);
      if (perHitMove && !isSplash && !target.fainted()) { std::vector<int> fresh; applyEffects(user, *perHitMove, {&target}, fresh, totalDealt); }
    }
    if (hits.count > 1 || hits.perHit) msg("Hit " + std::to_string(landed) + " time(s)!");
    if (landed > 0) anyLanded = true;
    if (landed > 0 && !subbed) takeHitType(user, target, type);
    if (const json* da = get(&move.raw, "damagesTargetAllies"); landed > 0 && da) for (auto* pal : sides[target.side].active) {
      if (!pal || pal == &target || pal == &user || pal->fainted()) continue;
      msg("The bursting flame hit " + pal->name() + "!");
      applyDamage(*pal, std::max(1.0, jsFloor(pal->maxHp() * da->get<double>())), {true, nullptr});
    }
    if (const json* sm = get(&move.raw, "scattersMoney"); sm && landed > 0) { if (user.side == 0) moneyScattered += sm->get<double>() * user.ref->level; msg("Coins were scattered everywhere!"); }
    if (landed > 0 && move.removesTargetItem && !subbed && !user.fainted() && !target.fainted() && itemRemovable(target) && !truthy(get(target.hooks(), "stickyHold"))) {
      msg(user.name() + " knocked off " + target.name() + "'s " + itemName(target.item) + "!");
      target.item.reset();
    }
    if (landed > 0 && target.fainted()) { anyKo = true; moveKoed = true; }
    if (landed > 0 && target.fainted() && !user.fainted()) if (const json* ks = get(&move.raw, "koStats")) boost(user, *ks);
    if (landed > 0 && truthy(get(&move.raw, "flingsItem")) && !subbed && !target.fainted() && user.item) {
      const Id flungId = *user.item;
      const json* it = data.items.find(flungId);
      const json* fl = get(it, "fling");
      if (truthy(get(get(it, "held"), "berry"))) { msg(target.name() + " ate the flung " + str(get(it, "name")) + "!"); applyBerry(target, flungId); }
      if (truthy(get(get(it, "held"), "restoresLoweredStats"))) {
        bool low = false;
        for (int bv : target.boosts) if (bv < 0) low = true;
        if (low) {
          msg(target.name() + " returned its lowered stats to normal using the flung " + str(get(it, "name")) + "!");
          for (int& bv : target.boosts) if (bv < 0) bv = 0;
        }
      }
      if (const json* cv = get(get(it, "held"), "curesVolatiles")) for (const auto& v : *cv) if (target.volatiles.has(v.get<std::string>())) endVolatile(target, v.get<std::string>());
      if (const json* fs = get(fl, "status"); fs && !target.status() && !statusImmune(target, fs->get<std::string>(), &user)) inflictStatus(target, fs->get<std::string>(), &user);
      if (const json* fv = get(fl, "volatile")) addVolatile(user, target, fv->get<std::string>(), std::nullopt);
    }
    if (landed > 0 && !subbed && !target.fainted() && target.status() && !truthy(get(user.hooks(), "suppressSecondaries"))) if (const json* cs = get(&move.raw, "curesTargetStatus"); cs && jsonHas(cs, *target.status())) {
      msg(*target.status() == "slp" ? target.name() + " woke up!" : target.name() + " was cured of its status!");
      target.setStatus(std::nullopt);
    }
    if (landed > 0 && truthy(get(&move.raw, "stealsTargetItem")) && !subbed && !user.fainted() && !target.fainted() && !user.item) stealItem(user, target);
    const bool takeable = landed > 0 && !subbed && !user.fainted() && !target.fainted() && itemRemovable(target) && !truthy(get(target.hooks(), "stickyHold"));
    const json* tHeld = takeable ? heldOf(target) : nullptr;
    const json* burns = get(&move.raw, "burnsTargetItem");
    if (tHeld && truthy(get(tHeld, "berry")) && truthy(get(&move.raw, "eatsTargetBerry"))) {
      const Id id = *target.item;
      msg(user.name() + " stole and ate " + target.name() + "'s " + itemName(id) + "!");
      target.item.reset();
      user.ateBerry = true;
      applyBerry(user, id);
    } else if (tHeld && burns && ((truthy(get(tHeld, "berry")) && truthy(get(burns, "berries"))) || (truthy(get(tHeld, "typeGem")) && truthy(get(burns, "gems"))))) {
      msg(target.name() + "'s " + itemName(target.item) + " was burned up!");
      target.item.reset();
    }
    if (landed > 0 && !isSplash) applyEffects(user, restMove ? *restMove : move, subbed ? std::vector<BattleCreature*>{} : std::vector<BattleCreature*>{&target}, onceDone, totalDealt);
  };

  for (auto* t : targets) hitTarget(*t, 1, false);
  if (const json* cs = get(&move.raw, "commandedStats"); anyLanded && cs && user.commandedBy && !user.fainted()) boost(user, *cs);
  if (anyLanded && activeCombo && activeCombo->user == &user) {
    Side& side = activeCombo->side == "user" ? ownSide(user) : foeSide(user);
    const json* def = data.sideConditions.find(activeCombo->condition);
    if (def && !side.conditions.has(activeCombo->condition)) {
      side.conditions.set(activeCombo->condition, static_cast<int>(num(get(def, "defaultTurns"), 0)));
      std::string who = "the";
      for (auto* x : side.active) if (x && !x->fainted()) { who = x->name(); break; }
      const json* sm = get(def, "startMessage");
      std::string text = sm && sm->is_string() ? sm->get<std::string>() : std::string("{cond} surrounds {name}'s team!");
      msg(replaceAll(replaceAll(text, "{name}", who), "{cond}", str(get(def, "name"))));
    }
  }

  // Doubles splash: single-target hits also strike the target's ally at reduced power
  const json* splash = get(get(user.hooks(), "onModifyDamage"), "doublesSplash");
  if (splash && format == "doubles" && (move.target == "normal" || move.target == "any") && !targets.empty()) {
    BattleCreature* first = targets[0];
    BattleCreature* partner = nullptr;
    for (auto* x : ownSide(*first).active) if (x && x != first && !x->fainted() && x != &user) { partner = x; break; }
    if (partner) { msg("The blast splashed onto " + partner->name() + "!"); hitTarget(*partner, num(get(splash, "powerMultiplier"), 1), true); }
  }

  if (user.terastallized && *user.terastallized == "Stellar" && anyLanded && !truthy(get(get(&user.species().raw, "tera"), "unlimitedStellar"))) user.stellarBoosted.insert(type);
  if (anyLanded) fieldTrigger->used = true;
  if (get(&move.raw, "stockpilePower")) releaseStockpile(user);
  if ((truthy(get(&move.raw, "flingsItem")) || truthy(get(&move.raw, "naturalGift"))) && user.item) { user.lastConsumed = user.item; user.itemUsedTurn = turn; user.item.reset(); }
  moveLanded = anyLanded;
  if (const json* ut = get(&move.raw, "usesUpType"); ut && anyLanded && !user.fainted()) {
    if (!user.terastallized) {  // a Terastallized creature's types can't change
      std::vector<std::string> left;
      for (const auto& t : user.ownTypes()) if (t != type) left.push_back(t);
      if (truthy(get(ut, "untilTurnEnd")) && !user.typeRestore) user.typeRestore = BattleCreature::TypeRestore{user.typeOverride, user.addedType};
      user.setTypes(left.empty() ? std::vector<std::string>{"???"} : left);
    }
    msg(replaceAll(str(get(ut, "message")), "{name}", user.name()));
  }
  if (get(&move.raw, "consecutivePower")) { if (anyLanded) user.moveStreak = BattleCreature::Streak{move.id, streakBefore + 1}; else user.moveStreak.reset(); }
  if (move.userFaints == "ifHit" && anyLanded) faintSelf(user);
  // a miss, an immunity or a Protect: the user crashes down
  if (move.crashOnMiss > 0 && !anyLanded && !user.fainted() && !jsonHas(get(&move.raw, "crashExemptAbilities"), user.ability)
      && !(truthy(get(&move.raw, "crashSparedByProtect")) && protectStopped)) {
    msg(truthy(get(&move.raw, "crashMessage")) ? replaceAll(str(get(&move.raw, "crashMessage")), "{name}", user.name()) : user.name() + " kept going and crashed!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * move.crashOnMiss * num(get(get(&move.raw, "crashMultiplierFor"), user.ability), 1))), DamageOpts{true});
  }
  if (const json* dd = get(user.hooks(), "drainsDamage"); dd && totalDealt > 0 && !user.fainted() && user.hp() < user.maxHp()) {
    heal(user, std::max(1.0, jsRound(totalDealt * num(get(dd, "fraction"), 0))));
    if (truthy(get(dd, "message"))) msg(replaceAll(str(get(dd, "message")), "{name}", user.name()));
  }
  bool koSkip = false;
  if (anyKo) for (const auto& p : fieldParts()) if (truthy(get(p.mods, "noRechargeOnKo"))) koSkip = true;
  if (move.recharge && totalDealt > 0 && !user.fainted() && !koSkip) user.volatiles.set("recharge", -1);
  if (const json* lt = get(&move.raw, "lockTurns"); lt && !user.fainted()) {
    auto say = [&](const char* key) { if (const json* m = get(lt, key)) msg(replaceAll(m->get<std::string>(), "{name}", user.name())); };
    if (!anyLanded) user.locked.reset();
    else if (!continuing) {
      const int turns = static_cast<int>(num(get(lt, "turns"), 1));
      if (turns > 1) user.locked = BattleCreature::Locked{move.id, "rampage", turns - 1, a.target, "", 1};
      say("startMessage");
    } else if (user.locked) {
      user.locked->hits = (user.locked->hits ? user.locked->hits : 1) + 1;
      if (--user.locked->turns <= 0) { user.locked.reset(); say("endMessage"); } else say("continueMessage");
    }
    if (truthy(get(lt, "blocksSleep")) && user.locked) wakeForUproar();
  }
  if (move.rampage && !user.fainted()) {
    if (!anyLanded) user.locked.reset();  // a miss or a blocked hit ends the rampage without confusion
    else {
      int left = 0;
      if (!continuing) { const json* rt = get(&move.raw, "rampageTurns"); left = (rt ? rt->get<int>() : randInt(rng, 2, 3)) - 1; }
      else if (user.locked) left = user.locked->turns - 1;
      if (left > 0) user.locked = BattleCreature::Locked{move.id, "rampage", left, a.target, ""};
      else if (!continuing || user.locked) {
        user.locked.reset();  // worn out: confused (the volatile's own message says so)
        if (!truthy(get(&move.raw, "rampageNoConfusion")) && !user.volatiles.has("confusion")) addVolatile(user, user, "confusion", std::nullopt);
      }
    }
  }

  // Held item recoil (life-orb style)
  const json* held = heldOf(user);
  if (truthy(get(held, "recoilPercent")) && totalDealt > 0 && !user.fainted())
    applyDamage(user, jsFloor(user.maxHp() * num(get(held, "recoilPercent"), 0)), {true, nullptr});
  const double hd = num(get(heldOf(user), "healOnDamagePercent"), 0);
  if (hd != 0 && totalDealt > 0 && !user.fainted() && user.hp() < user.maxHp()) {
    healMI(user, std::max(1.0, jsFloor(totalDealt * hd)));
    msg(user.name() + " restored a little HP using its " + itemName(user.item) + "!");
  }
  if (anyLanded) afterMoveItem(user, move);
  for (const auto& p : pendingEjects) if (p.by == &user) selfSwitch.reset();
  finishSelfSwitch(user, a, move);
}

Battle::Hits Battle::rollHits(const std::optional<MultiHitDef>& mh, const BattleCreature* user) {
  if (!mh) return {1, false};
  if (mh->perHitAccuracy) return {mh->max ? *mh->max : mh->hits ? *mh->hits : 1, true};
  if (mh->hits && *mh->hits) return {*mh->hits, false};
  int lo = mh->min.value_or(2), hi = mh->max.value_or(5);
  if (user && truthy(get(user->hooks(), "multiHitMax"))) return {hi, false};
  if (user && lo == 2 && hi == 5 && truthy(get(heldOf(*user), "loadedDice"))) return {randInt(rng, 4, 5), false};
  if (lo == 2 && hi == 5) {  // 2 and 3 hits 35% each, 4 and 5 hits 15% each
    double r = rng.next();
    return {r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5, false};
  }
  return {randInt(rng, lo, hi), false};
}

bool Battle::rollCrit(int baseStage, const BattleCreature* user, const BattleCreature* target) {
  if (target && truthy(get(defHooks(user, *target), "critImmune"))) return false;
  if (target) for (const auto& [id, n] : sides[target->side].conditions) if (truthy(get(data.sideConditions.find(id), "blocksCrits"))) return false;
  if (target && truthy(get(defHooks(user, *target), "takesCrits"))) return true;
  if (user && truthy(get(user->hooks(), "quickDrawCrit")) && user->quickDrawTurn == turn) return true;
  int stage = baseStage + (user ? static_cast<int>(num(get(user->hooks(), "critStage"), 0)) : 0) + (user ? static_cast<int>(num(get(heldOf(*user), "critStage"), 0)) : 0);
  if (user) for (const auto& [v, n] : user->volatiles) {
    const json* vd = data.volatiles.find(v);
    const json* it = get(vd, "critStageIfTypes");
    const bool match = it && user->critTyped.count(v);
    stage += match ? static_cast<int>(num(get(it, "stage"), 0)) : static_cast<int>(num(get(vd, "critStage"), 0));
  }
  if (target && user) if (const json* cs = get(user->hooks(), "critStageByTargetHp")) {
    int best = 0;
    for (const auto& t : *cs) if (target->hp() < target->maxHp() * num(get(t, "below"), 0)) best = std::max(best, static_cast<int>(num(get(t, "stage"), 0)));
    stage += best;
  }
  if (target) {
    stage += static_cast<int>(num(get(defHooks(user, *target), "critStageAgainst"), 0));
    for (const auto& p : fieldParts()) if (const json* ca = get(p.mods, "critStageAgainstLastMove"))
      if (target->lastMoveId && jsonHas(get(ca, "moves"), *target->lastMoveId)) stage += static_cast<int>(num(get(ca, "stage"), 0));
    if (user) for (const auto& p : fieldParts())
      if (const double cf = num(get(p.mods, "critStageIfFaster"), 0); cf != 0 && stat(*user, SPE, IgnoreBoost::All) > stat(*target, SPE, IgnoreBoost::All)) stage += static_cast<int>(cf);
    if (user && truthy(firstFieldMod("critStageFromAccEva")))
      stage += std::max(0, user->boosts[boostIndex("acc")]) + std::max(0, user->boosts[boostIndex("eva")])
             + std::max(0, -target->boosts[boostIndex("acc")]) + std::max(0, -target->boosts[boostIndex("eva")]);
  }
  if (target && user && target->status() && jsonHas(get(user->hooks(), "alwaysCritAgainst"), *target->status())) stage = 3;
  if (user) if (const json* ac = get(user->hooks(), "alwaysCrit")) if ((ac->is_boolean() && ac->get<bool>()) || (ac->is_object() && condOk(*user, *ac))) stage = 3;
  double p = stage <= 0 ? 1.0 / 24 : stage == 1 ? 1.0 / 8 : stage == 2 ? 1.0 / 2 : 1;
  return chance(rng, p);
}

bool Battle::accuracyCheck(const BattleCreature& user, const BattleCreature& target, std::optional<double> accuracy, const MoveDef* move) {
  if (move && activeWeather()) if (const json* wa = get(&move->raw, "weatherAccuracy")) {
    auto it = wa->find(activeWeather()->id);
    if (it != wa->end()) accuracy = it->is_null() ? std::nullopt : std::optional<double>(it->get<double>());
  }
  if (!accuracy) return true;
  if (move) for (const auto& [v, n] : target.volatiles) {
    const json* vf = get(data.volatiles.find(v), "vulnerableToFlag");
    if (vf && truthy(get(vf, "sureHit")) && move->hasFlag(str(get(vf, "flag")))) return true;
  }
  if (hasVolatileWith(target, "sureHitAgainst")) return true;
  if (truthy(get(user.hooks(), "noGuard")) || truthy(get(target.hooks(), "noGuard")) || truthy(get(user.hooks(), "sureHit"))) return true;
  if (move) for (const auto& t : move->sureHitForTypes) if (user.hasType(t)) return true;
  int eva = move && move->ignoresTargetBoosts ? 0 : target.boosts[B_EVA];
  if (eva > 0 && (hasVolatileWith(target, "ignoresEvasion") || truthy(get(user.hooks(), "ignoresEvasion")))) eva = 0;
  const json* iae = get(user.hooks(), "ignoresAccEvaStages");
  const bool flat = iae && !jsonHas(get(iae, "unlessTargetAbilities"), target.ability);
  if (flat) eva = 0;
  double acc = *accuracy * accStageMult(std::max(-6, std::min(6, (flat ? 0 : user.boosts[B_ACC]) - eva)));
  acc *= num(get(heldOf(user), "accuracyMultiplier"), 1);
  for (const auto& [v, n] : user.volatiles.snapshot()) {
    const double nm = num(get(data.volatiles.find(v), "nextAccuracyMultiplier"), 0);
    if (nm != 0) { acc *= nm; auto& mu = const_cast<BattleCreature&>(user); mu.volatiles.erase(v); mu.volatileSource.erase(v); }
  }
  const double zl = num(get(heldOf(user), "accuracyIfMovingLast"), 0);
  if (zl != 0 && &target != &user && target.movedThisTurn) acc *= zl;
  acc *= num(get(heldOf(target), "evasionMultiplier"), 1);
  for (const auto& id : activePseudo()) acc *= num(get(data.pseudo.find(id), "accuracyMultiplier"), 1);
  acc *= fieldMods().accuracyMultiplier;
  if (move) if (auto al = get(user.hooks(), "accuracy"))
    for (auto& a : *al) if (moveMatches(a, *move, move->type)) acc *= num(get(a, "multiplier"), 1);
  if (const json* wsk = get(defHooks(&user, target), "statusMoveAccuracy"))
    if (move && move->category == "status" && &target != &user) acc = std::min(acc, wsk->get<double>());
  if (auto ev = get(defHooks(&user, target), "evasion"))
    for (auto& e : *ev) if (condOk(target, e)) acc *= num(get(e, "multiplier"), 1);
  return rng.next() * 100 < jsFloor(acc);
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

void Battle::afterDamagingHit(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& moveType, bool crit) {
  if (!target.fainted()) breakIllusion(target);
  contactAbility(user, target, move);
  spitGulpCatch(user, target);
  if (crit && !target.fainted()) if (const json* oc = get(target.hooks(), "onCritTaken")) boost(target, *get(oc, "stats"));
  const json* hd = get(user.hooks(), "onHitDealt");
  if (hd && !target.fainted() && (!truthy(get(hd, "contactOnly")) || makesContact(user, move)) && chance(rng, num(get(hd, "chance"), 0) / 100)
      && !(get(hd, "randomStatus") && randomStatusBlocked(*get(hd, "randomStatus"), user, target))) {
    const json* rs = get(hd, "randomStatus");
    const json* only = rs ? get(rs, "onlyFor") : nullptr;
    const json* oneOf = get(hd, "statusOneOf");
    std::string st = only && jsonHas(get(only, "abilities"), target.ability) ? str(get(only, "status"))
        : oneOf && oneOf->is_array() && !oneOf->empty() ? (*oneOf)[randInt(rng, 0, static_cast<int>(oneOf->size()) - 1)].get<std::string>() : str(get(hd, "status"));
    statusTypeBypass = truthy(get(hd, "ignoresTypeImmunity"));
    if (!target.status() && !statusImmune(target, st, &user)) inflictStatus(target, st, &user);
    statusTypeBypass = false;
  }
  if (truthy(get(user.hooks(), "stealsOnHit")) && !user.fainted()) stealItem(user, target);
  if (const json* of = get(target.hooks(), "onFainted")) if (target.fainted() && !user.fainted() && (!truthy(get(of, "contactOnly")) || makesContact(user, move)) && !dampActive(user, &target)) {
    double amt = truthy(get(of, "lastHp")) ? (target.lastHit ? target.lastHit->amount : 0) : jsFloor(user.maxHp() * num(get(of, "damagePercent"), 0));
    if (amt > 0) { msg("[" + abilityName(target) + "] " + user.name() + " was hurt!"); applyDamage(user, std::max(1.0, amt), {true, nullptr}); }
  }
  const json* dh = get(target.hooks(), "onDamagingHit");
  if (!dh) return;
  if (auto s = get(dh, "stats")) if (!target.fainted() && moveMatches(*dh, move, moveType)) boost(target, *s);
  if (moveMatches(*dh, move, moveType)) {
    if (const json* av = get(dh, "attackerVolatile")) {
      std::string id = str(get(av, "id"));
      const json* ch = get(av, "chance");
      if (target.fainted() && get(av, "faintChance")) ch = get(av, "faintChance");
      if (!user.fainted() && !user.volatiles.has(id) && (!ch || chance(rng, num(ch, 0) / 100))) addVolatile(target, user, id, std::nullopt);
    }
    if (const json* as = get(dh, "attackerStats")) if (!user.fainted()) boost(user, *as, &target);
    if (const json* sv = get(dh, "selfVolatile")) { std::string id = sv->get<std::string>(); if (!target.fainted() && !target.volatiles.has(id)) addVolatile(target, target, id, std::nullopt); }
    if (const json* os = get(dh, "othersStats")) for (auto* o : allActive()) if (o != &target && !o->fainted()) boost(*o, *os, &target);
    if (const json* sw = get(dh, "setWeather")) { Id w = idOf(*sw); if (!(weather && weather->id == w)) setWeather(w, std::nullopt, &target); }
    if (const json* st = get(dh, "setTerrain")) { Id t = idOf(*st); if (!fieldIs(t)) setTerrain(t, std::nullopt, &target); }
    if (const json* sh = get(dh, "setHazardOnAttacker")) if (const json* hz = data.hazards.find(idOf(*sh))) {
      Side& side = sides[user.side];
      Id id = idOf(*sh);
      int cur = side.hazards.ptr(id) ? *side.hazards.ptr(id) : 0;
      if (cur < static_cast<int>(num(get(hz, "maxLayers"), 1))) { side.hazards.set(id, cur + 1); msg("[" + abilityName(target) + "] " + str(get(hz, "name")) + " scattered around " + user.name() + "'s side!"); }
    }
  }
  const json* cs = get(dh, "contactStacks");
  if (cs && makesContact(user, move) && !user.fainted()) {
    target.contactStacks = std::min(static_cast<int>(num(get(cs, "max"), 0)), target.contactStacks + 1);
    const json* steps = get(cs, "recoilSteps");
    double pct = steps && steps->is_array() && !steps->empty()
        ? frac(&(*steps)[std::min(target.contactStacks, static_cast<int>(steps->size())) - 1])
        : frac(get(cs, "recoilPercentPerStack")) * target.contactStacks;
    double dmg = jsFloor(user.maxHp() * pct);
    msg(user.name() + " was hurt by " + target.name() + "'s barbs (x" + std::to_string(target.contactStacks) + ")!");
    applyDamage(user, dmg, {true, nullptr});
  }
}

bool Battle::typeImmune(const json* im, const BattleCreature& target, const MoveDef& move, const std::string& moveType) const {
  return jsonHas(get(im, "types"), moveType) && !(truthy(get(im, "airborne")) && (move.hitsAirborne || forcedGrounded(target)));
}

bool Battle::abilityImmune(BattleCreature& target, const MoveDef& move, const std::string& moveType, const BattleCreature* user) {
  const json* im = get(defHooks(user, target), "onImmunity");
  if (!im) return false;
  bool blocked = false;
  if (auto fl = get(im, "flags")) for (auto& f : *fl) if (move.hasFlag(f.get<std::string>())) blocked = true;
  if (typeImmune(im, target, move, moveType)) blocked = true;
  if (truthy(get(im, "statusMoves")) && move.category == "status" && user && user != &target) blocked = true;
  if (truthy(get(im, "onlySuperEffective")) && move.category != "status" && moveType != "???" && effectiveness(moveType, target, user, &move) <= 1) blocked = true;
  if (truthy(get(im, "allyMoves")) && move.category != "status" && user && user != &target && user->side == target.side) blocked = true;
  if (!blocked) return false;
  const json* abDef = data.abilities.find(target.ability);
  msg("[" + (abDef ? str(get(abDef, "name"), "undefined") : std::string("undefined")) + "] It doesn't affect " + target.name() + "...");
  if (auto s = get(im, "stats")) boost(target, *s);
  return true;
}

bool Battle::wouldAffect(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const std::string& moveType) const {
  if (jsonHas(get(get(target.boss, "immunities"), "moves"), move.id)) return false;
  if (const json* im = get(defHooks(&user, target), "onImmunity")) {
    if (auto fl = get(im, "flags")) for (auto& f : *fl) if (move.hasFlag(f.get<std::string>())) return false;
    if (typeImmune(im, target, move, moveType)) return false;
    if (truthy(get(im, "statusMoves")) && move.category == "status" && &user != &target) return false;
    if (truthy(get(im, "onlySuperEffective")) && move.category != "status" && moveType != "???" && effectiveness(moveType, target, &user, &move) <= 1) return false;
    if (truthy(get(im, "allyMoves")) && move.category != "status" && &user != &target && user.side == target.side) return false;
  }
  if (const json* fi = get(data.typechart, "flagImmunities"))
    for (const auto& f : move.flags)
      if (const json* ts = get(fi, f)) for (auto& t : *ts) if (target.hasType(t.get<std::string>())) return false;
  if (move.category == "status" && move.hasFlag("checkImmunity") && effectiveness(moveType, target, &user) == 0) return false;
  return true;
}

bool Battle::makesContact(const BattleCreature& user, const MoveDef& move) const {
  if ((!move.hasFlag("contact") && catOf(user, move) == move.category) || truthy(get(user.hooks(), "noContact"))) return false;
  const json* h = heldOf(user);
  const json* fp = get(h, "flagPower");
  return !truthy(get(h, "noContact")) && !(fp && truthy(get(fp, "noContact")) && move.hasFlag(str(get(fp, "flag"))));
}

void Battle::useFieldSeed(BattleCreature& c, const json& s) {
  const std::string name = itemName(c.item);
  msg(c.name() + "'s " + name + " activated!");
  consumeItem(c);
  if (const json* r = get(&s, "rule")) applyFieldRule(*r, name, {&c});
  if (const json* ts = get(&s, "types"); ts && !c.fainted()) {
    std::vector<std::string> t;
    std::string joined;
    for (const auto& x : *ts) { t.push_back(x.get<std::string>()); joined += (joined.empty() ? "" : "/") + x.get<std::string>(); }
    c.setTypes(t);
    msg(c.name() + " became " + joined + " type!");
  }
  if (const json* ab = get(&s, "ability"); ab && !c.fainted()) { c.ability = ab->get<std::string>(); msg(c.name() + "'s ability became " + abilityName(c) + "!"); }
  if (const json* ms = get(&s, "moves"))
    for (const auto& id : *ms) if (!c.fainted() && data.moves.has(id.get<std::string>())) { std::vector<int> once; applyEffects(c, data.getMove(id.get<std::string>()), {&c}, once, 0); }
  if (const json* ef = get(&s, "effects"); ef && !ef->empty() && !c.fainted()) {
    MoveDef m = fallbackMove();
    m.id = "field-seed";
    m.category = "status";
    m.onHitEffects = *ef;
    std::vector<int> once;
    applyEffects(c, m, {&c}, once, 0);
  }
  if (const json* hz = get(&s, "hazardsBothSides"))
    for (const auto& h : *hz) {
      const std::string hid = h.get<std::string>();
      const json* def = data.hazards.find(hid);
      if (!def) continue;
      for (auto& side : sides) if (!side.hazards.has(hid)) side.hazards.set(hid, 1);
      msg(str(get(def, "name")) + " was laid on both sides!");
    }
  if (truthy(get(&s, "recharge")) && !c.fainted()) c.volatiles.set("recharge", -1);
}

void Battle::queueEject(const PendingEject& e) {
  for (const auto& p : pendingEjects) if (p.holder == e.holder) return;
  pendingEjects.push_back(e);
}

void Battle::runEjects() {
  while (!pendingEjects.empty()) {
    PendingEject e = pendingEjects.front();
    pendingEjects.erase(pendingEjects.begin());
    BattleCreature* h = e.holder;
    if (e.ability) {
      if (ended || h->fainted() || !h->isActive) continue;
      if (opts.wild && h->side == 1) { msg("[" + abilityName(*h) + "] " + h->name() + " fled!"); fled = true; finish(); return; }
      std::vector<int> bench = benchFor(h->side);
      if (bench.empty()) continue;
      msg("[" + abilityName(*h) + "] " + h->name() + " retreated!");
      Side& sd = sides[h->side];
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == h) slot = k;
      doSwitch(sd, slot, bench[0]);
      continue;
    }
    if (ended || h->fainted() || !h->isActive || !h->item) continue;
    const json* held = heldOf(*h);
    const std::string name = itemName(h->item);
    if (e.drag) {
      BattleCreature* d = e.drag;
      if (!truthy(get(held, "dragsAttacker")) || d->fainted() || !d->isActive || firstFieldMod("blocksForcedSwitches")) continue;
      Side& sd = sides[d->side];
      std::vector<int> bench = benchFor(d->side);
      if (bench.empty() && !opts.wild) continue;
      msg(h->name() + " held up its " + name + " against " + d->name() + "!");
      consumeItem(*h);
      if (d->boss || truthy(get(d->hooks(), "anchored")) || hasVolatileWith(*d, "anchored")) continue;
      if (opts.wild) { msg(d->name() + " was blown away!"); fled = true; finish(); return; }
      int to = bench[randInt(rng, 0, static_cast<int>(bench.size()) - 1)];
      msg(d->name() + " was dragged out!");
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == d) slot = k;
      doSwitch(sd, slot, to);
    } else {
      if (!truthy(get(held, "ejectOnHit")) && !truthy(get(held, "ejectOnStatDrop"))) continue;
      std::vector<int> bench = benchFor(h->side);
      if (bench.empty()) continue;
      msg(h->name() + " is switched out with the " + name + "!");
      consumeItem(*h);
      Side& sd = sides[h->side];
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == h) slot = k;
      doSwitch(sd, slot, bench[0]);
    }
  }
}

void Battle::activationItems() {
  std::vector<std::string> fields;
  if (terrain) fields.push_back(terrain->id);
  if (overlay) fields.push_back(overlay->id);
  for (auto* c : allActive()) {
    if (const json* bh = get(c->hooks(), "boostHighestStat"); bh && !c->boosterActive && truthy(get(heldOf(*c), "boostsHighestStat")) && !condOk(*c, *bh)) {
      msg(c->name() + " used its " + itemName(c->item) + " to activate its " + abilityName(*c) + "!");
      consumeItem(*c);
      c->boosterActive = true;
    }
    if (const json* fs = get(heldOf(*c), "fieldSeeds")) {
      const json* seed = nullptr;
      if (terrain) seed = get(fs, terrain->id);
      if (!seed && overlay) seed = get(fs, overlay->id);
      if (seed) { json copy = *seed; useFieldSeed(*c, copy); continue; }
    }
    const json* w = get(heldOf(*c), "whenActive");
    if (!w) continue;
    bool on = false;
    if (auto fs = get(w, "fields")) for (auto& f : *fs) for (auto& id : fields) if (f.get<std::string>() == id) on = true;
    if (!on) if (auto ps = get(w, "pseudo")) for (auto& p : *ps) if (pseudo.has(p.get<std::string>())) on = true;
    if (!on) continue;
    msg(c->name() + "'s " + itemName(c->item) + " activated!");
    json st = (*w)["stats"];
    consumeItem(*c);
    boost(*c, st);
  }
}

void Battle::missItem(BattleCreature& user) {
  queueStageEvent("miss");
  const json* st = get(heldOf(user), "onMissStats");
  if (!st || user.fainted()) return;
  msg(user.name() + "'s " + itemName(user.item) + " activated!");
  json copy = *st;
  consumeItem(user);
  boost(user, copy);
}

void Battle::afterMoveItem(BattleCreature& user, const MoveDef& move) {
  const json* am = get(heldOf(user), "afterMoveStats");
  if (am && !user.fainted() && move.hasFlag(str(get(am, "flag")))) {
    msg(user.name() + "'s " + itemName(user.item) + " activated!");
    json copy = (*am)["stats"];
    consumeItem(user);
    boost(user, copy);
  }
  const json* ha = get(user.hooks(), "afterMoveStats");
  if (ha && !user.fainted() && move.hasFlag(str(get(ha, "flag")))) { json copy = (*ha)["stats"]; boost(user, copy); }
}

bool Battle::flagImmune(BattleCreature& target, const MoveDef& move) {
  const json* fi = get(data.typechart, "flagImmunities");
  const json* hi = get(heldOf(target), "flagImmunities");
  bool hit = false;
  for (const auto& f : move.flags) {
    if (const json* ts = get(fi, f)) for (auto& t : *ts) if (target.hasType(t.get<std::string>())) hit = true;
    if (jsonHas(hi, f)) hit = true;
    for (const auto& p : fieldParts()) if (const json* cf = get(p.mods, "conditionalFlagImmunities")) for (auto& r : *cf) {
      const json* ir = get(r, "ifRaised");
      const bool on = (ir && ir->is_string() && target.boosts[boostIndex(ir->get<std::string>())] > 0) || (truthy(get(r, "ifSubstitute")) && target.substituteHp > 0);
      if (on && jsonHas(get(r, "flags"), f)) hit = true;
    }
    if (hit) break;
  }
  if (!hit) return false;
  msg("It doesn't affect " + target.name() + "...");
  return true;
}

bool Battle::statusMoveTypeImmune(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& moveType) {
  if (!move.hasFlag("checkImmunity") || effectiveness(moveType, target, &user) != 0) return false;
  msg("It doesn't affect " + target.name() + "...");
  return true;
}

void Battle::applyStatusMove(BattleCreature& user, const MoveDef& move, std::vector<BattleCreature*> targets, const std::string& moveType, bool bounced) {
  static const char* const NEEDS[] = {"normal", "any", "allAdjacentFoes", "allAdjacent", "ally"};
  bool needsTarget = inList(NEEDS, 5, move.target);
  if (needsTarget && targets.empty()) { msg("But it failed!"); return; }
  auto reflects = [&](BattleCreature* t) {
    return !bounced && t != &user && t->side != user.side && !t->fainted() && move.hasFlag("reflectable")
        && (truthy(get(defHooks(&user, *t), "reflectsStatusMoves")) || hasVolatileWith(*t, "reflectsStatusMoves"));
  };
  // Magic Bounce names the ability; Magic Coat (a volatile) does not
  auto bounceTag = [&](BattleCreature* t) { return hasVolatileWith(*t, "reflectsStatusMoves") ? std::string() : "[" + abilityName(*t) + "] "; };
  if (move.target == "foeSide") {
    for (auto* f : foeSide(user).active) if (f && reflects(f)) {
      msg(bounceTag(f) + f->name() + " bounced the " + move.name + " back!");
      bounceBoost(*f);
      applyStatusMove(*f, move, targets, moveType, true);
      return;
    }
  }
  if (needsTarget) {
    std::vector<BattleCreature*> kept;
    for (auto* t : targets) { if (!invulnerableTo(user, *t, move)) kept.push_back(t); else msg(user.name() + "'s move missed!"); }
    targets = kept;
    kept.clear();
    for (auto* t : targets)
      if (t == &user || (!bossImmune(*t, move) && !protectedFrom(user, *t, move) && !priorityBlocked(user, *t, move, moveType)))
        kept.push_back(t);
    targets = kept;
    kept.clear();
    for (auto* t : targets) {
      if (!reflects(t)) { kept.push_back(t); continue; }
      msg(bounceTag(t) + t->name() + " bounced the " + move.name + " back!");
      bounceBoost(*t);
      applyStatusMove(*t, move, {&user}, moveType, true);
    }
    targets = kept;
    kept.clear();
    for (auto* t : targets)
      if (t == &user || (!abilityImmune(*t, move, moveType, &user) && !flagImmune(*t, move) && !statusMoveTypeImmune(user, *t, move, moveType)))
        kept.push_back(t);
    targets = kept;
    kept.clear();
    for (auto* t : targets) { if (!subBlocks(user, *t, move)) kept.push_back(t); else msg("But it failed!"); }
    targets = kept;
  }
  if (needsTarget && targets.empty()) return;
  std::vector<BattleCreature*> hit;
  if (needsTarget) { for (auto* t : targets) if (t == &user || accuracyCheck(user, *t, move.accuracy, &move)) hit.push_back(t); }
  else hit = targets;
  if (needsTarget && hit.size() < targets.size()) missItem(user);
  if (needsTarget && hit.empty()) { msg(user.name() + "'s move missed!"); return; }
  std::vector<int> once;
  applyEffects(user, move, hit, once, 0);
  bool hitOther = !needsTarget;
  for (auto* t : hit) if (t != &user) hitOther = true;
  if (!bounced && hitOther) afterMoveItem(user, move);
}

void Battle::applyEffects(BattleCreature& user, const MoveDef& move, const std::vector<BattleCreature*>& allTargets, std::vector<int>& once, double damageDealt) {
  struct Restore { std::string& slot; std::string prev; ~Restore() { slot = prev; } } restore{effectMoveId, effectMoveId};
  effectMoveId = move.id;
  int i = -1;
  for (const auto& e : move.onHitEffects) {
    ++i;
    const bool ifRaised = truthy(get(&e, "ifTargetRaisedThisTurn")), ifMoved = truthy(get(&e, "ifTargetMoved"));
    std::vector<BattleCreature*> targets;
    for (auto* t : allTargets) if ((!ifRaised || t->raisedTurn == turn) && (!ifMoved || t->movedThisTurn)) targets.push_back(t);
    if ((ifRaised || ifMoved) && targets.empty()) continue;
    auto done = [&] { return std::find(once.begin(), once.end(), i) != once.end(); };
    auto mark = [&] { once.push_back(i); };
    const bool secondary = move.category != "status" && e.contains("chance");
    if (secondary && truthy(get(user.hooks(), "suppressSecondaries"))) continue;
    double fieldSec = 1;
    if (secondary) for (const auto& p : fieldParts()) fieldSec *= num(get(p.mods, "secondaryChanceMultiplier"), 1);
    double sideMult = 1;
    for (const auto& [cid, n] : ownSide(user).conditions) sideMult *= num(get(data.sideConditions.find(cid), "secondaryChanceMultiplier"), 1);
    bool flinchNoAbility = false;
    if (str(get(e, "type")) == "volatile" && str(get(e, "volatile")) == "flinch")
      for (const auto& p : fieldParts()) if (truthy(get(p.mods, "flinchIgnoresAbilityChance"))) flinchNoAbility = true;
    const double chanceMult = secondary ? (flinchNoAbility ? 1 : num(get(user.hooks(), "secondaryChanceMultiplier"), 1)) * fieldSec * sideMult : 1;
    // `chance` missing = always; present = a percent roll
    auto roll = [&]() {
      if (!e.contains("chance")) return true;
      return chance(rng, std::min(100.0, num(get(e, "chance"), 0) * chanceMult) / 100);
    };
    auto shielded = [&](const BattleCreature* t) { return secondary && t != &user && (truthy(get(defHooks(&user, *t), "blockSecondaries")) || truthy(get(heldOf(*t), "blockSecondaries"))); };
    std::string type = str(get(e, "type"));
    if (const json* ut = get(e, "userTypes")) { bool any = false; for (auto& x : *ut) if (user.hasType(x.get<std::string>())) any = true; if (!any) continue; }
    if (const json* nt = get(e, "notUserTypes")) { bool any = false; for (auto& x : *nt) if (user.hasType(x.get<std::string>())) any = true; if (any) continue; }
    if (type == "stat" && num(get(e, "hpCost"), 0) > 0) {
      if (done()) continue;
      mark();
      const json& stats = e["stats"];
      const int cost = static_cast<int>(std::floor(user.maxHp() * num(get(e, "hpCost"), 0)));
      bool room = false;
      for (auto it = stats.begin(); it != stats.end(); ++it) {
        const int k = boostIndex(it.key()), n = it.value().get<int>();
        if (n > 0 ? user.boosts[k] < 6 : user.boosts[k] > -6) room = true;
      }
      if (user.hp() <= cost || !room) { msg("But it failed!"); continue; }
      user.setHp(user.hp() - cost);
      if (e.contains("message")) {
        for (auto it = stats.begin(); it != stats.end(); ++it) { const int k = boostIndex(it.key()); user.boosts[k] = std::max(-6, std::min(6, user.boosts[k] + it.value().get<int>())); }
        msg(replaceAll(str(get(e, "message")), "{name}", user.name()));
      } else boost(user, stats);
    } else if (type == "stat") {
      const json& stats = e["stats"];
      const json* dw = get(e, "doubledInWeather");
      if (dw && activeWeather() && jsonHas(dw, activeWeather()->id)) {
        if (!done()) { json st = json::object(); for (auto& [k, v] : stats.items()) st[k] = v.get<double>() * 2; boost(user, st); }
        mark();
      } else if (truthy(get(e, "ownSide"))) {
        if (done()) continue;
        mark();
        std::vector<BattleCreature*> hit;
        const json* oa = get(e, "onlyAbilities");
        for (BattleCreature* c : {&user, allyOf(user)}) if (c && !c->fainted() && (!oa || jsonHas(oa, c->ability))) hit.push_back(c);
        if (hit.empty()) { msg("But it failed!"); continue; }
        const json* am = get(e, "abilityMultiplier");
        for (auto* c : hit) {
          const double m = am && jsonHas(get(am, "abilities"), c->ability) ? num(get(am, "multiplier"), 1) : 1;
          if (m == 1) boost(*c, stats, c == &user ? nullptr : &user);
          else { json st = json::object(); for (auto& [k, v] : stats.items()) st[k] = v.get<double>() * m; boost(*c, st, c == &user ? nullptr : &user); }
        }
      } else if (const json* awt = get(e, "allWithTypes")) {
        if (done()) continue;
        mark();
        std::vector<BattleCreature*> hit;
        for (auto* c : allActive()) {
          if (c->fainted()) continue;
          bool typed = false;
          for (auto& t : *awt) if (c->hasType(t.get<std::string>())) typed = true;
          if ((truthy(get(e, "includeUser")) && c == &user) || (typed && (!truthy(get(e, "grounded")) || isGrounded(*c)))) hit.push_back(c);
        }
        if (hit.empty()) { msg("But it failed!"); continue; }
        for (auto* c : hit) boost(*c, stats, c == &user ? nullptr : &user);
      } else if (str(get(e, "target")) == "self") { if (!done() && roll()) boost(user, stats); mark(); }
      else {
        const json* its = get(e, "ifTargetStatus");
        for (auto* t : targets) {
          if (t->fainted() || shielded(t) || (its && !(t->status() && jsonHas(its, *t->status())))) continue;
          if (roll()) boost(*t, stats, &user);
        }
      }
    } else if (type == "status") {
      const json* oneOf = get(e, "statusOneOf");
      for (auto* t : targets) {
        if (t->fainted() || shielded(t) || !roll()) continue;
        const json* rs = get(e, "randomStatus");
        if (rs && randomStatusBlocked(*rs, user, *t)) continue;
        const json* only = rs ? get(rs, "onlyFor") : nullptr;
        std::string s = only && jsonHas(get(only, "abilities"), t->ability) ? str(get(only, "status"))
            : oneOf && oneOf->is_array() && !oneOf->empty()
            ? (*oneOf)[randInt(rng, 0, static_cast<int>(oneOf->size()) - 1)].get<std::string>() : str(get(e, "status"));
        if (s == "confusion") { if (!t->volatiles.has("confusion")) addVolatile(user, *t, "confusion", std::nullopt); continue; }
        // only a status move announces failure; a damaging move's added effect fails silently
        if (move.category == "status") { if (t->status()) msg("But it failed!"); else inflictStatus(*t, s, &user); }
        else if (!t->status() && !statusImmune(*t, s, &user)) inflictStatus(*t, s, &user);
      }
    } else if (type == "volatile") {
      std::vector<BattleCreature*> list = targets;
      if (truthy(get(e, "toFoe"))) {
        BattleCreature* foe = nullptr;
        for (auto* f : foeSide(user).active) if (f && !f->fainted()) { foe = f; break; }
        if (!foe) { msg("But there was no target..."); continue; }
        list = {foe};
      } else if (truthy(get(e, "toSelf"))) {
        list = {&user};
      } else if (truthy(get(e, "toAllies"))) {
        list.clear();
        for (auto* f : sides[user.side].active) if (f && !f->fainted() && f != &user) list.push_back(f);
        if (list.empty()) { msg("But it failed!"); continue; }
      }
      const std::string vname = str(get(e, "volatile"));
      const double hpCost = num(get(e, "hpCost"), 0);
      for (auto* t : list) {
        if (t->fainted() || shielded(t) || !effectConditionMet(get(e, "condition"), user, *t)) continue;
        if (t == &user && user.repeatGuard && *user.repeatGuard == vname) {
          bool allow = false;
          for (const auto& p : fieldParts()) if (truthy(get(p.mods, "allowsRepeats"))) allow = true;
          if (!allow) { msg("But it failed!"); continue; }
        }
        const bool had = t->volatiles.has(vname);
        std::optional<std::pair<double, double>> subOv;
        if (const json* sc = get(e, "substituteCost")) subOv = std::make_pair(sc->get<double>(), num(get(e, "substituteHp"), sc->get<double>()));
        if (roll()) addVolatile(user, *t, vname, optInt(get(e, "turns")), subOv);
        if (hpCost > 0 && !had && t->volatiles.has(vname) && !user.fainted()) {
          const int cost = static_cast<int>(std::floor(user.maxHp() * hpCost));
          if (cost >= user.hp()) faintSelf(user); else user.setHp(user.hp() - cost);
        }
      }
    } else if (type == "cureStatus") {
      if (done()) continue;
      mark();
      if (user.status() && (!get(e, "statuses") || jsonHas(get(e, "statuses"), *user.status()))) { user.setStatus(std::nullopt); msg(user.name() + "'s status returned to normal!"); }
      else if (!truthy(get(e, "quiet"))) msg("But it failed!");
      if (truthy(get(e, "withAllies"))) for (auto* pal : ownSide(user).active) {
        if (!pal || pal == &user || pal->fainted() || !pal->status() || (get(e, "statuses") && !jsonHas(get(e, "statuses"), *pal->status()))) continue;
        pal->setStatus(std::nullopt); msg(pal->name() + "'s status returned to normal!");
      }
    } else if (type == "transferStatus") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      const std::optional<std::string> s = user.status();
      if (!t || t->fainted() || !s || t->status() || statusImmune(*t, *s, &user)) { msg("But it failed!"); continue; }
      inflictStatus(*t, *s, &user);
      if (t->status()) { user.setStatus(std::nullopt); msg(user.name() + "'s status returned to normal!"); }
    } else if (type == "reducePp") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      MoveSlot* slot = nullptr;
      if (t && !t->fainted() && t->lastMoveId) for (auto& m : t->ref->moves) if (m.id == *t->lastMoveId) { slot = &m; break; }
      if (!slot || slot->pp <= 0) { msg("But it failed!"); continue; }
      const int n = std::min(static_cast<int>(num(get(e, "amount"), 0)), slot->pp);
      slot->pp -= n;
      msg("It reduced the PP of " + t->name() + "'s " + data.getMove(slot->id).name + " by " + std::to_string(n) + "!");
    } else if (type == "setAbility") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      auto hk = [&](const Id& id) { return get(data.abilities.find(id), "hooks"); };
      auto nm = [&](const Id& id) { const json* a = data.abilities.find(id); return a ? str(get(a, "name")) : id; };
      auto locked = [&](const BattleCreature& c) { return truthy(get(hk(c.ability), "cantBeReplaced")) || truthy(get(heldOf(c), "abilityShield")); };
      const std::string mode = e.contains("mode") ? str(get(e, "mode")) : "give";
      if (mode == "give") {
        const std::string ab = str(get(e, "ability"));
        if (ab.empty() || t->ability == ab || locked(*t)) { msg("But it failed!"); continue; }
        t->ability = ab;
        msg(t->name() + " acquired " + nm(t->ability) + "!");
        runSwitchInAbility(*t);
      } else if (mode == "giveUsers") {
        if (t->ability == user.ability || truthy(get(hk(user.ability), "cantBeCopied")) || locked(*t)) { msg("But it failed!"); continue; }
        t->ability = user.ability;
        msg(t->name() + " acquired " + nm(t->ability) + "!");
        runSwitchInAbility(*t);
      } else if (mode == "copyTargetToTeam") {
        if (truthy(get(hk(t->ability), "cantBeCopied"))) { msg("But it failed!"); continue; }
        std::vector<BattleCreature*> team;
        for (auto* c : ownSide(user).active) if (c && !c->fainted() && c->ability != t->ability && !locked(*c)) team.push_back(c);
        if (team.empty()) { msg("But it failed!"); continue; }
        for (auto* c : team) { c->ability = t->ability; msg(c->name() + " copied " + t->name() + "'s " + nm(t->ability) + "!"); }
        for (auto* c : team) runSwitchInAbility(*c);
      } else if (mode == "copyTarget") {
        if (t->ability == user.ability || truthy(get(hk(t->ability), "cantBeCopied")) || locked(user)) { msg("But it failed!"); continue; }
        user.ability = t->ability;
        msg(user.name() + " copied " + t->name() + "'s " + nm(t->ability) + "!");
        runSwitchInAbility(user);
      } else {
        if (truthy(get(hk(t->ability), "cantBeCopied")) || truthy(get(hk(user.ability), "cantBeCopied")) || locked(*t) || locked(user)) { msg("But it failed!"); continue; }
        std::swap(user.ability, t->ability);
        msg(user.name() + " swapped Abilities with its target!");
        runSwitchInAbility(user);
        runSwitchInAbility(*t);
      }
    } else if (type == "setTypes") {
      if (done()) continue;
      mark();
      const bool copyT = truthy(get(e, "copyTarget")), fromFirst = truthy(get(e, "fromFirstMove")), resist = truthy(get(e, "resistTargetLast"));
      BattleCreature* src = targets.empty() ? nullptr : targets[0];
      BattleCreature* t = copyT || fromFirst || resist ? &user : src;
      if (!t || t->fainted() || ((copyT || resist) && !src)) { if (resist) msg("But it failed!"); continue; }
      std::vector<std::string> nt;
      const std::string add = str(get(e, "addType"));
      if (copyT) {
        for (auto& x : src->bareTypes()) if (x != "???") nt.push_back(x);
        if (nt.empty() && src->addedType) nt = {"Normal"};
      }
      else if (resist) {
        std::vector<std::string> opts;
        if (src->lastMoveId && data.moves.has(*src->lastMoveId)) {
          const std::string lm = data.getMove(*src->lastMoveId).type;
          for (auto& x : data.typechart["types"]) { const std::string ty = x.get<std::string>(); if (!user.hasType(ty) && typeCell(lm, ty) < 1) opts.push_back(ty); }
        }
        if (!opts.empty()) nt = {opts[randInt(rng, 0, static_cast<int>(opts.size()) - 1)]};
      } else if (fromFirst) { if (!user.ref->moves.empty()) { const std::string ft = data.getMove(user.ref->moves[0].id).type; if (!user.hasType(ft)) nt = {ft}; } }
      else if (!add.empty()) { if (!t->hasType(add)) nt = {add}; }
      else if (const json* ts = get(e, "types")) for (auto& x : *ts) nt.push_back(x.get<std::string>());
      if (nt.empty() || t->terastallized || (truthy(get(t->hooks(), "typeFromItem")) && add.empty()) || (!copyT && nt == t->types())) { msg("But it failed!"); continue; }
      if (!add.empty()) t->addedType = add;
      else { t->setTypes(nt); if (copyT) t->addedType = src->addedType; }
      if (copyT) msg(user.name() + "'s type changed to match " + src->name() + "'s!");
      else if (!add.empty()) msg(add + " type was added to " + t->name() + "!");
      else {
        std::string joined;
        for (size_t k = 0; k < nt.size(); ++k) joined += (k ? "/" : "") + nt[k];
        msg(t->name() + " transformed into the " + joined + " type!");
      }
    } else if (type == "cureTeam") {
      if (done()) continue;
      mark();
      if (e.contains("message")) msg(str(get(e, "message")));
      for (auto& p : sides[user.side].party) if (!p->fainted() && p->status()) { p->setStatus(std::nullopt); msg(p->name() + " was cured of its status!"); }
    } else if (type == "randomStat") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? &user : targets[0];
      std::vector<int> open;
      const double amt = num(get(e, "amount"), 0);
      for (auto& x : e["stats"]) { const int k = boostIndex(x.get<std::string>()); if (amt < 0 ? t->boosts[k] > -6 : t->boosts[k] < 6) open.push_back(k); }
      if (t->fainted() || open.empty()) { if (!truthy(get(e, "quiet"))) msg("But it failed!"); continue; }
      json st = json::object();
      st[BOOST_NAMES[open[randInt(rng, 0, static_cast<int>(open.size()) - 1)]]] = num(get(e, "amount"), 0);
      boost(*t, st, &user);
    } else if (type == "swapBoosts") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      if (const json* ks = get(e, "stats")) for (auto& x : *ks) { const int k = boostIndex(x.get<std::string>()); std::swap(user.boosts[k], t->boosts[k]); }
      else std::swap(user.boosts, t->boosts);
      msg(e.contains("message") ? replaceAll(str(get(e, "message")), "{name}", user.name()) : user.name() + " switched stat changes with its target!");
    } else if (type == "copyBoosts") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      user.boosts = t->boosts;
      copyBoostVolatiles(*t, user);
      msg(user.name() + " copied " + t->name() + "'s stat changes!");
    } else if (type == "invertBoosts") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      bool any = false;
      for (int b : t->boosts) if (b != 0) any = true;
      if (!any) { msg("But it failed!"); continue; }
      for (int& b : t->boosts) b = -b;
      msg(t->name() + "'s stat changes were all reversed!");
    } else if (type == "splitStats") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      for (auto& x : e["stats"]) { const int k = statIndex(x.get<std::string>()); const int avg = (user.stats[k] + t->stats[k]) / 2; user.stats[k] = avg; t->stats[k] = avg; }
      user.rawStatsChanged = true; t->rawStatsChanged = true;
      msg(e.contains("message") ? replaceAll(str(get(e, "message")), "{name}", user.name()) : user.name() + " shared its power with the target!");
    } else if (type == "swapStats") {
      if (done()) continue;
      mark();
      if (const json* own = get(e, "own")) {
        std::swap(user.stats[statIndex((*own)[0].get<std::string>())], user.stats[statIndex((*own)[1].get<std::string>())]);
        user.rawStatsChanged = true;
      } else {
        BattleCreature* t = targets.empty() ? nullptr : targets[0];
        if (!t || t->fainted()) continue;
        if (const json* ks = get(e, "stats")) for (auto& x : *ks) { const int k = statIndex(x.get<std::string>()); std::swap(user.stats[k], t->stats[k]); }
        user.rawStatsChanged = true; t->rawStatsChanged = true;
      }
      if (e.contains("message")) msg(replaceAll(str(get(e, "message")), "{name}", user.name()));
    } else if (type == "splitHp") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      if (!t || t->fainted()) continue;
      const int avg = (user.hp() + t->hp()) / 2;
      user.setHp(avg); t->setHp(avg);
      msg("The battlers shared their pain!");
    } else if (type == "healingWish") {
      if (done()) continue;
      mark();
      Side& side = sides[user.side];
      int slot = -1;
      for (int k = 0; k < static_cast<int>(side.active.size()); ++k) if (side.active[k] == &user) slot = k;
      bool bench = false;
      for (const auto& p : side.party) if (!p->fainted() && !p->isActive) bench = true;
      if (slot < 0 || !bench) { msg("But it failed!"); continue; }
      healingWishes.push_back({user.side, slot, truthy(get(e, "restorePp")), e.contains("message") ? str(get(e, "message")) : "The healing wish came true for {name}!",
                               e.contains("stats") ? e["stats"] : json()});
      faintSelf(user);
    } else if (type == "revive") {
      if (done()) continue;
      mark();
      BattleCreature* p = nullptr;
      for (const auto& m : sides[user.side].party) if (m->fainted()) { p = m.get(); break; }
      if (!p) { msg("But it failed!"); continue; }
      p->setHp(std::max(1.0, std::floor(p->maxHp() * num(get(e, "percent"), 0))));
      msg(p->name() + " was revived and is ready to fight again!");
    } else if (type == "clearHazards") {
      if (done()) continue;
      mark();
      BattleCreature* foe = nullptr;
      for (auto* t : targets) if (t->side != user.side) { foe = t; break; }
      if (!foe) for (auto* f : foeSide(user).active) if (f && !f->fainted()) { foe = f; break; }
      std::vector<std::pair<Side*, std::string>> list{{&ownSide(user), user.name()}};
      if (str(get(e, "sides")) == "both") list.push_back({&foeSide(user), foe ? foe->name() : std::string("the foe")});
      for (auto& [side, who] : list) for (const auto& [id, n] : side->hazards.snapshot()) {
        side->hazards.erase(id);
        msg("The " + str(get(data.hazards.find(id), "name"), id) + " around " + who + "'s team disappeared!");
      }
      if (foe) if (const json* cs = get(e, "conditions")) for (const auto& c : *cs) {
        const std::string id = c.get<std::string>();
        if (sides[foe->side].conditions.erase(id)) msg(foe->name() + "'s team's " + str(get(data.sideConditions.find(id), "name"), id) + " wore off!");
      }
      if (const json* vs = get(e, "volatiles")) for (const auto& vj : *vs) {
        const std::string v = vj.get<std::string>();
        if (user.volatiles.has(v)) { user.volatiles.erase(v); user.volatileSource.erase(v); msg(user.name() + " was freed from " + str(get(data.volatiles.find(v), "name"), v) + "!"); }
      }
      if (truthy(get(e, "removesSubstitutes"))) for (auto* c : allActive()) for (const auto& [v, n] : c->volatiles.snapshot()) {
        if (!get(data.volatiles.find(v), "substitute")) continue;
        c->volatiles.erase(v); c->volatileSource.erase(v); c->substituteHp = 0;
        msg(c->name() + "'s substitute faded!");
      }
      if (const json* m = get(e, "message")) msg(replaceAll(m->get<std::string>(), "{name}", user.name()));
    } else if (type == "turnOrder") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      int at = -1;
      if (t && turnQueue) for (size_t i = static_cast<size_t>(turnPos + 1); i < turnQueue->size(); ++i) if ((*turnQueue)[i].c == t) { at = static_cast<int>(i); break; }
      if (!t || !turnQueue || at < 0) { msg("But it failed!"); continue; }
      TurnEntry entry = (*turnQueue)[static_cast<size_t>(at)];
      turnQueue->erase(turnQueue->begin() + at);
      if (str(get(e, "position")) == "next") turnQueue->insert(turnQueue->begin() + (turnPos + 1), entry);
      else turnQueue->push_back(entry);
      if (const json* m = get(e, "message")) msg(replaceAll(m->get<std::string>(), "{name}", t->name()));
    } else if (type == "repeatMove") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      const std::optional<Id> id = t && !t->fainted() ? t->lastMoveId : std::nullopt;
      int idx = -1;
      if (t && id) for (size_t i = 0; i < t->ref->moves.size(); ++i) if (t->ref->moves[i].id == *id) { idx = static_cast<int>(i); break; }
      const MoveDef* mv = id ? data.moves.find(*id) : nullptr;
      if (!t || !turnQueue || !mv || idx < 0 || t->ref->moves[static_cast<size_t>(idx)].pp <= 0 || t->locked || !mv->charge.is_null() || mv->recharge
          || mv->hasFlag("failinstruct") || mv->hasFlag("charge")) { msg("But it failed!"); continue; }
      Action a;
      a.kind = Action::Move;
      for (size_t i = 0; i < sides[t->side].active.size(); ++i) if (sides[t->side].active[i] == t) a.slot = static_cast<int>(i);
      a.moveIndex = idx;
      auto prev = chosen.find(t);
      if (prev != chosen.end() && prev->second.kind == Action::Move && prev->second.moveIndex == idx) a.target = prev->second.target;
      turnQueue->insert(turnQueue->begin() + (turnPos + 1), TurnEntry{a, t, t->side, 0, 0, 0});
      msg(t->name() + " followed " + user.name() + "'s instructions!");
    } else if (type == "stockpile") {
      if (done()) continue;
      mark();
      if (user.stockpile >= static_cast<int>(num(get(e, "max"), 0))) { msg(user.name() + " can't stockpile any more!"); continue; }
      user.stockpile++;
      msg(user.name() + " stockpiled " + std::to_string(user.stockpile) + "!");
      const auto before = user.boosts;
      const json& st = e.at("stats");
      boost(user, st);
      for (auto& [k, v] : st.items()) { const int i = boostIndex(k); user.stockpileGains[k] += user.boosts[i] - before[i]; }
    } else if (type == "releaseStockpile") {
      if (done()) continue;
      mark();
      const json* ca = get(e, "curesStatusAt");
      const bool cures = ca && ca->is_number() && user.stockpile >= ca->get<double>() && user.status();
      if (const json* hs = get(e, "heals"); hs && hs->is_array() && !hs->empty()) {
        if (user.hp() >= user.maxHp() && !cures) { msg("But it failed!"); continue; }
        if (user.hp() < user.maxHp()) {
          const size_t n = std::min(static_cast<size_t>(user.stockpile), hs->size());
          healMI(user, user.maxHp() * (*hs)[n - 1].get<double>());
          msg(user.name() + " regained health!");
        }
      }
      if (cures) { user.setStatus(std::nullopt); msg(user.name() + "'s status returned to normal!"); }
      releaseStockpile(user);
    } else if (type == "eatBerries") {
      if (done()) continue;
      mark();
      std::vector<BattleCreature*> eaters;
      std::vector<BattleCreature*> pool = truthy(get(e, "ownOnly")) ? std::vector<BattleCreature*>{&user} : allActive();
      for (auto* c : pool) if (!c->fainted() && c->item && truthy(get(heldOf(*c), "berry")) && canEatBerry(*c)) eaters.push_back(c);
      if (eaters.empty()) { msg("But it failed!"); continue; }
      if (const json* m = get(e, "message")) msg(m->get<std::string>());
      for (auto* c : eaters) {
        const Id id = *c->item;
        msg(c->name() + " ate its " + itemName(id) + "!");
        consumeItem(*c);
        applyBerry(*c, id);
      }
    } else if (type == "swapPositions") {
      if (done()) continue;
      mark();
      Side& side = ownSide(user);
      int i = -1, j = -1;
      for (int k = 0; k < static_cast<int>(side.active.size()); k++) if (side.active[k] == &user) { i = k; break; }
      for (int k = 0; k < static_cast<int>(side.active.size()); k++) if (k != i && side.active[k] && !side.active[k]->fainted()) { j = k; break; }
      if (i < 0 || j < 0) { msg("But it failed!"); continue; }
      if (truthy(get(e, "stall"))) {
        if (user.protectStreak > 0 && !chance(rng, std::pow(1.0 / 3, user.protectStreak))) { user.protectStreak = 0; msg("But it failed!"); continue; }
        user.protectStreak++;
      }
      BattleCreature* ally = side.active[j];
      side.active[i] = ally; side.active[j] = &user;
      if (turnQueue) for (auto& e : *turnQueue) { if (e.c == &user) e.a.slot = j; else if (e.c == ally) e.a.slot = i; }
      msg(user.name() + " and " + ally->name() + " switched places!");
      if (const json* cs = get(e, "castle"); cs && !side.castled) {
        side.castled = true;
        msg(replaceAll(replaceAll(str(get(cs, "message")), "{name}", user.name()), "{ally}", ally->name()));
        if (const json* s1 = get(cs, "self")) boost(user, *s1);
        if (const json* s2 = get(cs, "ally")) boost(*ally, *s2, &user);
      }
    } else if (type == "transform") {
      if (done()) continue;
      mark();
      BattleCreature* t = nullptr;
      for (auto* x : targets) if (x != &user && !x->fainted()) { t = x; break; }
      if (!t || !transformInto(user, *t)) msg("But it failed!");
    } else if (type == "copyMove") {
      if (done()) continue;
      mark();
      const bool permanent = truthy(get(e, "permanent"));
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      int idx = -1;
      for (size_t i = 0; i < user.ref->moves.size(); ++i) if (user.ref->moves[i].id == move.id) { idx = static_cast<int>(i); break; }
      const MoveDef* mv = t && !t->fainted() && t->lastMoveId ? data.moves.find(*t->lastMoveId) : nullptr;
      bool known = false;
      if (mv) for (auto& x : user.ref->moves) if (x.id == mv->id) known = true;
      if (user.transformed || idx < 0 || !mv || mv->hasFlag(permanent ? "nosketch" : "failmimic") || known) { msg("But it failed!"); continue; }
      if (!permanent) user.mimicked.push_back({static_cast<size_t>(idx), user.ref->moves[static_cast<size_t>(idx)]});
      user.ref->moves[static_cast<size_t>(idx)] = MoveSlot{mv->id, mv->pp, mv->pp};
      msg(permanent ? user.name() + " sketched " + mv->name + "!" : user.name() + " learned " + mv->name + "!");
    } else if (type == "swapSides") {
      if (done()) continue;
      mark();
      std::swap(sides[0].hazards, sides[1].hazards);
      std::swap(sides[0].conditions, sides[1].conditions);
      msg(user.name() + " swapped the battle effects affecting each side of the field!");
    } else if (type == "swapItems") {
      if (done()) continue;
      mark();
      BattleCreature* t = targets.empty() ? nullptr : targets[0];
      auto movable = [&](const BattleCreature& c) { return !c.item || itemRemovable(c); };
      if (!t || t->fainted() || (!user.item && !t->item) || !movable(user) || !movable(*t) || (t->item && truthy(get(t->hooks(), "stickyHold")))) { msg("But it failed!"); continue; }
      std::swap(user.item, t->item);
      msg(user.name() + " switched items with its target!");
      if (user.item) msg(user.name() + " obtained " + itemName(user.item) + ".");
      if (t->item) msg(t->name() + " obtained " + itemName(t->item) + ".");
    } else if (type == "removeItem") {
      for (auto* t : targets) {
        if (t->fainted() || !t->item || !itemRemovable(*t) || truthy(get(t->hooks(), "stickyHold"))) continue;
        msg(user.name() + " corroded " + t->name() + "'s " + itemName(t->item) + "!");
        t->item.reset();
        if (const json* so = get(e, "statsOnRemoval")) boost(*t, *so, &user);
      }
    } else if (type == "restoreItem") {
      if (done()) continue;
      mark();
      if (user.item || !user.lastConsumed) { msg("But it failed!"); continue; }
      user.item = user.lastConsumed;
      user.lastConsumed.reset();
      msg(user.name() + " found one " + itemName(user.item) + "!");
    } else if (type == "delayedHeal") {
      for (auto* t : targets) {
        int slot = -1;
        for (int k = 0; k < static_cast<int>(sides[t->side].active.size()); ++k) if (sides[t->side].active[k] == t) slot = k;
        if (t->fainted() || slot < 0 || !roll()) continue;
        bool pending = false;
        for (const auto& w : wishes) if (w.side == t->side && w.slot == slot) pending = true;
        if (pending) { msg("But it failed!"); continue; }
        wishes.push_back({t->side, slot, user.name(), static_cast<int>(std::floor(user.maxHp() * num(get(e, "percent"), 0))), static_cast<int>(num(get(e, "turns"), 0))});
      }
    } else if (type == "setHazard") {
      if (done()) continue;
      mark();
      Side& side = foeSide(user);
      Id hz = idOf(e.at("hazard"));
      const json& def = data.hazards.find(hz) ? *data.hazards.find(hz) : throw std::runtime_error("Unknown hazard " + hz);
      int max = static_cast<int>(num(get(def, "maxLayers"), 1));
      if (truthy(get(e, "bothSides"))) {
        bool added = false;
        for (Side* sd : {&foeSide(user), &ownSide(user)}) {
          int c0 = sd->hazards.ptr(hz) ? *sd->hazards.ptr(hz) : 0;
          if (c0 < max) { sd->hazards.set(hz, std::min(max, c0 + static_cast<int>(num(get(e, "layers"), 1)))); added = true; }
        }
        if (added) msg(get(e, "message") ? str(get(e, "message")) : str(get(def, "name")) + " scattered around both sides!");
        continue;
      }
      int cur = side.hazards.ptr(hz) ? *side.hazards.ptr(hz) : 0;
      if (cur >= max) { if (move.category == "status") msg(str(get(def, "name")) + " can't be stacked any higher."); continue; }
      side.hazards.set(hz, std::min(max, cur + static_cast<int>(num(get(e, "layers"), 1))));
      msg(str(get(def, "name")) + " scattered around the opposing side!");
      if (const json* sw = swallowedHazard(hz)) if (truthy(get(sw, "message"))) msg(str(get(sw, "message")));
    } else if (type == "setWeather") {
      if (done()) continue;
      mark();
      Id wid = idOf(e.at("weather"));
      if (weather && weather->id == wid) msg("But it failed!"); else setWeather(wid, optInt(get(e, "turns")), &user);
    } else if (type == "setTerrain") {
      if (done()) continue;
      mark();
      Id tid = idOf(e.at("terrain"));
      if (fieldIs(tid)) msg("But it failed!"); else setTerrain(tid, optInt(get(e, "turns")), &user);
    } else if (type == "setPseudo") {
      if (!done()) { mark(); setPseudo(idOf(e.at("pseudo")), optInt(get(e, "turns")), true, true, &user); }
    } else if (type == "setSideCondition") {
      if (done()) continue;
      mark();
      Id cid = idOf(e.at("condition"));
      const json* def = data.sideConditions.find(cid);
      if (!def) throw std::runtime_error("Unknown side condition " + cid);
      Side& side = ownSide(user);
      bool weatherOk = true;
      if (const json* rw = get(def, "requiresWeather")) {
        weatherOk = jsonHas(rw, activeWeather() ? activeWeather()->id : std::string());
        for (const auto& p : fieldParts()) if (jsonHas(get(p.mods, "waivesWeatherFor"), cid)) weatherOk = true;
      }
      if (side.conditions.has(cid) || !weatherOk) { msg("But it failed!"); continue; }
      side.conditions.set(cid, turnsFor(cid, optInt(get(e, "turns")), &user, static_cast<int>(num(get(def, "defaultTurns"), 0))));
      const json* sm = get(def, "startMessage");
      std::string text = sm && sm->is_string() ? sm->get<std::string>() : std::string("{cond} blew in behind {name}'s team!");
      msg(replaceAll(replaceAll(text, "{name}", user.name()), "{cond}", str(get(def, "name"))));
      if (num(get(def, "speedMultiplier"), 1) > 1)
        for (auto* c : side.active) if (c && !c->fainted()) if (auto tw = get(c->hooks(), "onAllyTailwind")) boost(*c, *get(tw, "stats"));
    } else if (type == "rest") {
      if (done()) continue;
      mark();
      if (user.hp() >= user.maxHp() || (user.hasStatus("slp") && !truthy(get(e, "whileAsleep"))) || statusImmune(user, "slp", &user)) { msg("But it failed!"); continue; }
      user.setStatus(std::string("slp")); user.setSleepTurns(truthy(get(user.hooks(), "earlyBird")) ? 1 : 2); user.toxicCounter = 0;
      healMI(user, user.maxHp());
      msg(user.name() + " slept and became healthy!");
    } else if (type == "clearAllBoosts") {
      if (done()) continue;
      mark();
      if (truthy(get(e, "targetOnly"))) {
        for (auto* t : targets) if (!t->fainted() && t != &user) { t->boosts.fill(0); msg(t->name() + "'s stat changes were removed!"); }
        continue;
      }
      for (auto* c : allActive()) c->boosts.fill(0);
      msg("All stat changes were eliminated!");
    } else if (type == "cureTarget") {
      if (done()) continue;
      mark();
      BattleCreature* t = nullptr;
      for (auto* x : targets) if (!x->fainted() && x != &user) { t = x; break; }
      const double hu = num(get(e, "healUser"), 0);
      auto healUser = [&] { if (hu != 0 && user.hp() < user.maxHp() && !hasVolatileWith(user, "blocksHealing")) { healMI(user, user.maxHp() * hu); msg(user.name() + " regained health!"); } };
      if (!t || !t->status() || (get(e, "statuses") && !jsonHas(get(e, "statuses"), *t->status()))) {
        if (truthy(get(e, "alwaysHealUser"))) healUser(); else if (!truthy(get(e, "quiet"))) msg("But it failed!");
        continue;
      }
      t->setStatus(std::nullopt);
      if (const json* cm = get(e, "message")) msg(replaceAll(cm->get<std::string>(), "{name}", t->name())); else msg(t->name() + " was cured of its status!");
      healUser();
      if (const json* ss = get(e, "selfStatsOnCure")) boost(user, *ss);
    } else if (type == "healByTargetStat") {
      if (done()) continue;
      mark();
      BattleCreature* t = nullptr;
      for (auto* x : targets) if (!x->fainted() && x != &user) { t = x; break; }
      if (!t) continue;
      const double amt = jsRound(stat(*t, boostIndex(str(get(e, "stat"))) + 1) * num(get(e, "multiplier"), 1) * num(get(heldOf(user), "drainMultiplier"), 1));
      if (hasVolatileWith(user, "blocksHealing")) continue;
      if (user.hp() < user.maxHp()) { healMI(user, amt); msg(user.name() + " regained health!"); }
    } else if (type == "randomType") {
      if (done()) continue;
      mark();
      setRandomType(user, false);
    } else if (type == "fieldType") {
      if (done()) continue;
      mark();
      std::string nt = naturalType();
      if (nt.empty()) nt = str(get(e, "fallback"));
      if (nt.empty() || user.terastallized || (user.types().size() == 1 && user.types()[0] == nt)) { msg("But it failed!"); continue; }
      user.setTypes(std::vector<std::string>{nt});
      msg(user.name() + " became the " + nt + " type!");
    } else if (type == "fieldTypeGuard") {
      if (done()) continue;
      mark();
      std::string gt;
      for (const auto& p : fieldParts()) if (const json* g = get(p.mods, "guardType")) gt = g->get<std::string>();
      if (gt.empty()) gt = naturalType();
      if (gt.empty() || user.fainted()) continue;
      user.typeGuard = BattleCreature::TypeGuard{gt, num(get(e, "multiplier"), 1)};
      if (const json* m = get(e, "message")) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", user.name()), "{type}", gt));
    } else if (type == "nothing") {
      if (done()) continue;
      mark();
      BattleCreature* pal = allyOf(user);
      if (truthy(get(e, "needsAlly")) && (!pal || pal->fainted())) { msg("But it failed!"); continue; }
      if (const json* m = get(e, "message")) msg(replaceAll(replaceAll(m->get<std::string>(), "{name}", user.name()), "{target}", pal ? pal->name() : std::string()));
      else msg("But nothing happened!");
    } else if (type == "giveItem") {
      for (auto* t : targets) {
        if (!user.item || t->item || t->fainted() || !itemRemovable(user) || str(get(data.items.find(*user.item), "category")) == "megaStone") { msg("But it failed!"); continue; }
        t->item = user.item; user.item.reset();
        msg(t->name() + " received " + itemName(t->item) + " from " + user.name() + "!");
      }
    } else if (type == "turnRetype") {
      if (done()) continue;
      mark();
      const std::string from = str(get(e, "from")), to = str(get(e, "to"));
      bool have = false;
      for (const auto& r : turnRetypes) if (r.turn == turn && r.from == from) have = true;
      if (!have) turnRetypes.push_back({turn, from, to});
      if (const json* m = get(e, "message")) msg(m->get<std::string>());
    } else if (type == "prizeMultiplier") {
      if (done()) continue;
      mark();
      if (user.side == 0) prizeMultiplier = std::max(prizeMultiplier, num(get(e, "multiplier"), 1));
      msg(get(e, "message") ? str(get(e, "message")) : std::string("Everyone is caught up in the happy atmosphere!"));
    } else if (type == "selfSwitch") {
      if (!done()) { mark(); selfSwitch = PendingSelfSwitch{&user, truthy(get(e, "passSubstitute")) ? 2 : truthy(get(e, "passBoosts")) ? 1 : 0, truthy(get(e, "fleesWild"))}; }
    } else if (type == "forceSwitch") {
      for (auto* t : targets) {
        if (t->fainted() || t == &user || ended) continue;
        if (t->boss || truthy(get(t->hooks(), "anchored")) || hasVolatileWith(*t, "anchored")) { if (move.category == "status") msg("But it failed!"); continue; }
        if (const json* bfs = firstFieldMod("blocksForcedSwitches")) {
          if (move.category == "status") msg(get(bfs, "message") ? replaceAll(str(get(bfs, "message")), "{name}", t->name()) : std::string("But it failed!"));
          continue;
        }
        if (opts.wild) { msg(t->name() + " was blown away!"); fled = true; finish(); return; }
        Side& sd = sides[t->side];
        std::vector<int> bench;
        for (int k = 0; k < static_cast<int>(sd.party.size()); ++k) if (!sd.party[k]->fainted() && !sd.party[k]->isActive) bench.push_back(k);
        if (bench.empty()) { if (move.category == "status") msg("But it failed!"); continue; }
        int pickIdx = bench[randInt(rng, 0, static_cast<int>(bench.size()) - 1)];
        msg(t->name() + " was dragged out!");
        int slot = -1;
        for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == t) slot = k;
        doSwitch(sd, slot, pickIdx);
      }
    } else if (type == "heal") {
      if (done()) continue;
      mark();
      double pct = num(get(e, "percent"), 0);
      if (const Weather* w = activeWeather()) {
        if (const json* wp = get(get(e, "weather"), w->id)) pct = wp->get<double>();
        else if (const json* ow = get(e, "otherWeather")) pct = ow->get<double>();
      }
      if (const json* tr = get(e, "terrain")) for (auto& [id, tp] : tr->items()) { const json one = json::array({id}); if (terrainUp(&one)) pct = tp.get<double>(); }
      std::vector<BattleCreature*> who;
      if (str(get(e, "target")) == "target") { for (auto* t : targets) if (!t->fainted()) who.push_back(t); }
      else {
        who.push_back(&user);
        if (truthy(get(e, "withAllies"))) for (auto* x : ownSide(user).active) if (x && x != &user && !x->fainted()) who.push_back(x);
      }
      for (auto* c : who) {
        if (move.category == "status" && c->hp() >= c->maxHp()) { msg(c->name() + "'s HP is full!"); continue; }
        if (hasVolatileWith(*c, "blocksHealing")) { msg("But it failed!"); continue; }
        healMI(*c, c->maxHp() * pct);
        if (c != &user) msg(c->name() + "'s HP was restored.");
      }
    } else if (type == "recoil") {
      if (done()) continue;
      bool ofMax = truthy(get(e, "percentOfMaxHp"));
      double amt = ofMax ? jsRound(user.maxHp() * num(get(e, "percentOfMaxHp"), 0))
                 : damageDealt > 0 ? jsRound(damageDealt * num(get(e, "percentOfDamage"), 0)) : 0;
      if (amt <= 0 && !ofMax) continue;
      mark();
      if ((truthy(get(user.hooks(), "magicGuard")) || truthy(get(user.hooks(), "noRecoil"))) && !ofMax) continue;
      msg(user.name() + " was damaged by recoil!");
      applyDamage(user, std::max(1.0, amt), {!ofMax, nullptr});
    } else if (type == "drain") {
      if (!done() && damageDealt > 0) {
        mark();
        double amt = jsRound(damageDealt * num(get(e, "percentOfDamage"), 0) * num(get(heldOf(user), "drainMultiplier"), 1));
        BattleCreature* ooze = nullptr;
        for (auto* t : targets) if (!ooze && truthy(get(t->hooks(), "drainHurts"))) ooze = t;
        if (ooze) { msg(user.name() + " sucked up the liquid ooze!"); applyDamage(user, jsFloor(amt * oozeMultiplier(*ooze)), {true, nullptr}); }
        else healMI(user, amt);
      }
    }
  }
}

std::string Battle::statusShield(const BattleCreature& t, const std::string& s, const BattleCreature* source) const {
  if (source && source->side != t.side) {
    for (const auto& [cid, ct] : sides[t.side].conditions) {
      const json* d = data.sideConditions.find(cid);
      if (truthy(get(d, "blocksStatus"))) return t.name() + " is protected by " + str(get(d, "name")) + "!";
    }
  }
  if (terrain) {
    const json* td = data.terrains.find(terrain->id);
    if (jsonHas(get(td, "preventStatus"), s) && isGrounded(t)) return t.name() + " is protected by the " + str(get(td, "name")) + "!";
  }
  return fieldStatusShield(t, s);
}

bool Battle::uproarActive() const {
  for (auto* c : allActive()) if (!c->fainted() && c->locked) if (const MoveDef* m = data.moves.find(c->locked->moveId)) if (truthy(get(get(&m->raw, "lockTurns"), "blocksSleep"))) return true;
  return false;
}

void Battle::wakeForUproar() {
  for (auto* c : allActive()) if (!c->fainted() && c->hasStatus("slp")) { c->setStatus(std::nullopt); msg(c->name() + " woke up in the uproar!"); }
}

bool Battle::statusImmune(const BattleCreature& t, const std::string& s, const BattleCreature* source) const {
  if (s == "slp" && uproarActive()) return true;
  if (allyGuardFor(t, source)) return true;
  for (auto* g : sides[t.side].active) if (g && !g->fainted())
    if (const json* ai = get(defHooks(source, *g), "allyStatusImmunities"))
      for (const auto& x : *ai) if (x.get<std::string>() == s || (s == "tox" && x.get<std::string>() == "psn")) return true;
  if (!statusShield(t, s, source).empty()) return true;
  if (const json* ab = get(defHooks(source, t), "statusImmunities"))
    if (jsonHas(ab, s) || (s == "tox" && jsonHas(ab, "psn"))) return true;
  if (const json* iw = get(defHooks(source, t), "statusImmunitiesWhen"))
    for (auto& w : *iw) if (condOk(t, w) && (jsonHas(get(w, "blocks"), s) || (s == "tox" && jsonHas(get(w, "blocks"), "psn")))) return true;
  if ((source && truthy(get(source->hooks(), "ignoreStatusImmunity"))) || statusTypeBypass) return false;
  const json* im = get(data.typechart, "statusImmunities");
  const json* list = get(im, s);
  if (!list && s == "tox") list = get(im, "psn");
  if (!list) return false;
  for (auto& ty : *list) if (t.hasType(ty.get<std::string>())) return true;
  return false;
}

void Battle::inflictStatus(BattleCreature& t, const std::string& s, const BattleCreature* source) {
  if (t.status() || t.fainted()) return;
  if (std::string shield = statusShield(t, s, source); !shield.empty()) { if (source) msg(shield); return; }
  if (statusImmune(t, s, source)) { if (source) msg("It doesn't affect " + t.name() + "..."); return; }
  t.setStatus(s);
  if (s == "slp") { t.setSleepTurns(randInt(rng, 1, 3)); if (truthy(get(t.hooks(), "earlyBird"))) t.setSleepTurns(t.sleepTurns() / 2); }
  if (s == "tox") t.toxicCounter = 0;
  std::string word = s == "brn" ? "burned" : s == "par" ? "paralyzed" : s == "psn" ? "poisoned" : s == "tox" ? "badly poisoned" : s == "slp" ? "asleep" : s == "frz" ? "frozen" : s == "ptr" ? "petrified" : "undefined";
  msg(t.name() + " is " + word + "!");
  if (const json* pp = source ? get(source->hooks(), "onPoisonInflicted") : nullptr) {
    const std::string vid = str(get(pp, "volatile"));
    if (source != &t && (s == "psn" || s == "tox") && currentMoveUser == source && !t.volatiles.has(vid)) addVolatile(*currentMoveUser, t, vid, std::nullopt);
  }
  if (source && source != &t && truthy(get(t.hooks(), "synchronize")) && s != "slp" && s != "frz" && !source->status() && !source->fainted()) {
    msg("[" + abilityName(t) + "] " + t.name() + " passed the status on!");
    inflictStatus(*const_cast<BattleCreature*>(source), s, &t);
  }
  const json* cure = get(heldOf(t), "curesStatus");
  if (cure && ((cure->is_boolean() && cure->get<bool>()) || (cure->is_array() && jsonHas(cure, s))) && canEatBerry(t)) {
    msg(t.name() + "'s " + itemName(t.item) + " cured its status!");
    consumeItem(t);
    t.setStatus(std::nullopt);
  }
}

bool Battle::effectConditionMet(const json* cond, const BattleCreature& user, const BattleCreature& t) const {
  const std::string &g1 = user.ref->gender, &g2 = t.ref->gender;
  if (!cond) return true;
  std::string c = cond->get<std::string>();
  if (c == "oppositeGender") return g1 != "N" && g2 != "N" && g1 != g2;
  if (c == "sameGender") return g1 != "N" && g1 == g2;
  if (c == "targetFemale") return g2 == "F";
  if (c == "targetMale") return g2 == "M";
  return false;
}

void Battle::addVolatile(BattleCreature& user, BattleCreature& t, std::string v, std::optional<int> turns, std::optional<std::pair<double, double>> subOverride) {
  v = alias(v);
  if (jsonHas(get(defHooks(&user, t), "volatileImmunities"), v)) {
    if (v != "flinch") msg("[" + abilityName(t) + "] " + t.name() + " is unaffected!");
    return;
  }
  { std::string why = fieldStatusShield(t, v); if (!why.empty()) { msg(why); return; } }
  const json* def = data.volatiles.find(v);
  if (def) {
    if (auto im = get(def, "immuneTypes")) for (auto& x : *im) if (t.hasType(x.get<std::string>())) { msg("It doesn't affect " + t.name() + "..."); return; }
    if (const json* sa = get(def, "shieldAs")) if (&t != &user) { std::string why = statusShield(t, sa->get<std::string>(), &user); if (!why.empty()) { msg(why); return; } }
    if (truthy(get(def, "needsNoStatus")) && t.status()) { msg("But it failed!"); return; }
    if (const json* ns = get(def, "needsStatus"); ns && t.status() != std::optional<std::string>(ns->get<std::string>()) && !statusWaived(v)) { msg("But it failed!"); return; }
    if (truthy(get(def, "suppressesAbility")) && (truthy(get(get(data.abilities.find(t.ability), "hooks"), "cantBeReplaced")) || truthy(get(heldOf(t), "abilityShield")))) { msg("But it failed!"); return; }
    if (truthy(get(def, "airborne")) && forcedGrounded(t)) { msg("But it failed!"); return; }
    if (get(def, "protect") || truthy(get(def, "endure"))) {
      if (t.protectStreak > 0 && !chance(rng, std::pow(1.0 / 3, t.protectStreak))) { t.protectStreak = 0; msg("But it failed!"); return; }
      t.protectStreak++;
    }
  }
  if (truthy(get(def, "onlyIfAirborne"))) {
    bool inAir = t.locked && !t.locked->invulnerable.empty() && jsonHas(get(def, "endsInvulnerable"), t.locked->invulnerable);
    if (!inAir && isGrounded(t)) return;
    if (inAir) t.locked.reset();
  }
  if (t.volatiles.has(v)) { msg(get(def, "substitute") ? t.name() + " already has a substitute!" : std::string("But it failed!")); return; }
  if (v == "infatuation") {
    const std::string &g1 = user.ref->gender, &g2 = t.ref->gender;
    if (g1 == "N" || g2 == "N" || g1 == g2) { msg("But it failed!"); return; }
  }
  std::string moveName;
  if (const json* sub = get(def, "substitute")) {
    double cost = subOverride ? std::ceil(t.maxHp() * subOverride->first) : jsFloor(t.maxHp() * num(get(sub, "costPercent"), 0));
    if (t.hp() <= cost) { msg("But it does not have enough HP left to make a substitute!"); return; }
    t.setHp(t.hp() - cost);
    t.substituteHp = subOverride ? jsFloor(t.maxHp() * subOverride->second) : cost;
  }
  if (truthy(get(def, "disablesLastMove")) || truthy(get(def, "locksLastMove"))) {
    const std::optional<Id>& last = t.lastMoveId;
    bool usable = last && *last != fallbackMove().id && std::any_of(t.ref->moves.begin(), t.ref->moves.end(), [&](const MoveSlot& m) { return m.id == *last && m.pp > 0; });
    if (!usable) { msg("But it failed!"); return; }
    if (truthy(get(def, "disablesLastMove"))) t.disabledMove = *last; else t.encoreMove = *last;
    moveName = data.getMove(*last).name;
  }
  int n = -1;
  const json* vt = &t != &user ? get(get(heldOf(user), "volatileTurns"), v) : nullptr;
  const json* ft = nullptr;
  for (const auto& p : fieldParts()) if (const json* x = get(get(p.mods, "volatileTurns"), v)) ft = x;
  if (turns) n = *turns;
  else if (vt) n = vt->get<int>();
  else if (ft) n = ft->get<int>();
  else if (const json* d = get(def, "duration")) {
    if (d->is_array()) n = randInt(rng, (*d)[0].get<int>(), (*d)[1].get<int>());
    else if (d->is_number()) n = d->get<int>();
  }
  t.volatiles.set(v, n);
  t.critTyped.erase(v);
  if (const json* ct = get(get(def, "critStageIfTypes"), "types")) for (const auto& x : *ct) if (t.hasType(x.get<std::string>())) { t.critTyped.insert(v); break; }
  int uslot = -1;
  for (int k = 0; k < static_cast<int>(sides[user.side].active.size()); ++k) if (sides[user.side].active[k] == &user) uslot = k;
  t.volatileSource.set(v, {&user, user.side, uslot, effectMoveId});
  if (def && def->contains("startMessage")) {
    std::string sm = str(get(def, "startMessage"));
    if (!sm.empty()) msg(replaceAll(replaceAll(fmtVolatile(sm, t, *def), "{move}", moveName), "{source}", user.name()));
  } else {
    std::string text;
    if (v == "taunt") text = "fell for the taunt";
    else if (v == "torment") text = "was subjected to torment";
    else if (v == "infatuation") text = "fell in love";
    else if (v == "flinch") text = "flinched";
    else if (v == "redirect") text = "became the center of attention";
    else text = "is affected by " + v;
    if (v != "flinch") msg(t.name() + " " + text + "!");
  }
  if (&t != &user && !user.fainted() && !user.volatiles.has(v) && jsonHas(get(heldOf(t), "sharesVolatiles"), v)) {
    msg(t.name() + "'s " + itemName(t.item) + " activated!");
    addVolatile(t, user, v, std::nullopt);
  }
  if (jsonHas(get(heldOf(t), "curesVolatiles"), v) && canEatBerry(t)) {
    msg(t.name() + " used its " + itemName(t.item) + "!");
    consumeItem(t);
    endVolatile(t, v);
  }
}

// ======================================================================= items / capture / run
void Battle::useItem(Side& side, const Id& itemId, int partyIndex) {
  const json& item = data.getItem(itemId);
  if (partyIndex < 0 || partyIndex >= static_cast<int>(side.party.size())) return;
  BattleCreature& c = *side.party[partyIndex];
  const json* h = get(item, "heal");
  if (!h) return;
  if (truthy(get(h, "revive"))) {
    // only a fainted creature that is not holding a place on the field
    if (!c.fainted() || std::find(side.active.begin(), side.active.end(), &c) != side.active.end()) { msg("It won't have any effect."); return; }
    c.setHp(std::max(1.0, jsFloor(c.maxHp() * num(get(h, "percent"), 0.5))));
    c.setStatus(std::nullopt);
    msg(c.name() + " was revived!");
    return;
  }
  if (c.fainted()) { msg("It won't have any effect."); return; }
  if (truthy(get(h, "hp"))) heal(c, num(get(h, "hp"), 0));
  if (truthy(get(h, "percent"))) heal(c, c.maxHp() * num(get(h, "percent"), 0));
  if (truthy(get(h, "cureStatus"))) c.setStatus(std::nullopt);
  msg("Used " + str(get(item, "name")) + " on " + c.name() + ".");
}

double Battle::captureChance(const BattleCreature& target, double ballRate) const {
  double cr = target.species().catchRate.value_or(45);
  double statusBonus = target.hasStatus("slp") || target.hasStatus("frz") ? 2.5 : target.status() ? 1.5 : 1;
  double a = ((3.0 * target.maxHp() - 2.0 * target.hp()) * cr * ballRate * statusBonus) / (3.0 * target.maxHp());
  return std::min(1.0, a / 255);
}

void Battle::tryCapture(BattleCreature&, const Id& itemId) {
  if (!opts.wild) { msg("You can't capture another trainer's creature!"); return; }
  BattleCreature* target = nullptr;
  for (auto* c : sides[1].active) if (c && !c->fainted()) { target = c; break; }
  double rate = num(get(get(data.getItem(itemId), "capture"), "rate"), 1);
  if (!target) return;
  if (target->boss && !truthy(get(target->boss, "capturable"))) { msg("It can't be caught!"); return; }
  if (target->shields > 0) { msg(target->name() + " is shielded and can't be caught yet!"); return; }
  if (rng.next() < captureChance(*target, rate)) {
    std::string n = target->name();
    if (auto p = n.find("Foe "); p != std::string::npos) n.erase(p, 4);
    msg("Caught! " + n + " joined you.");
    target->ref->item = target->item;  // a knocked-off or used-up item stays gone
    target->resetOnSwitchOut();
    if (target->boss) releaseBoss(*target);
    captured = target->ref;
    finish();
    winner = 0;
  } else { msg("Oh no! It broke free!"); if (!failedBall) failedBall = itemId; }
}

void Battle::releaseBoss(BattleCreature& c) {
  if (c.originalMoves) c.ref->moves = *c.originalMoves;
  c.ref->item.reset();
  c.ref->evs = Stats{};
  c.ref->hp = std::min(c.ref->hp, calcStats(data, *c.ref).v[HP]);
}

bool Battle::isBossBattle() const {
  for (const auto& c : sides[1].party) if (c->boss) return true;
  return false;
}

void Battle::tryRun(BattleCreature& c) {
  if (!opts.wild) { msg("There's no running from a trainer battle!"); return; }
  if (isBossBattle()) { msg("You can't run from this fight!"); return; }
  if (!truthy(get(c.hooks(), "alwaysEscape")) && !truthy(get(heldOf(c), "alwaysEscape")) && !canSwitchOut(c)) { msg("Can't escape!"); return; }
  BattleCreature* foe = nullptr;
  for (auto* x : sides[1].active) if (x && !x->fainted()) { foe = x; break; }
  // the games' escape formula: faster always escapes; otherwise odds grow with each failed attempt
  ++runAttempts;
  double odds = foe ? jsFloor((speed(c) * 128) / std::max(1.0, static_cast<double>(speed(*foe)))) + 30.0 * (runAttempts - 1) : 256;
  if (!foe || truthy(get(c.hooks(), "alwaysEscape")) || truthy(get(heldOf(c), "alwaysEscape")) || speed(c) >= speed(*foe) || odds > 255 || randInt(rng, 0, 255) < odds) {
    msg("Got away safely!"); fled = true; finish();
  }
  else msg("Couldn't get away!");
}

// ======================================================================= end of turn
int Battle::highestStat(const BattleCreature& c) const {
  int best = ATK;
  for (int k : {DEF, SPA, SPD, SPE}) if (c.stats[k] > c.stats[best]) best = k;
  return best;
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

void Battle::landWishes() {
  auto pending = wishes;
  for (const auto& snap : pending) {
    auto it = std::find_if(wishes.begin(), wishes.end(), [&](const Wish& w) { return w.side == snap.side && w.slot == snap.slot; });
    if (it == wishes.end()) continue;
    if (--it->turns > 0) continue;
    Wish w = *it;
    wishes.erase(it);
    BattleCreature* t = sides[w.side].active[w.slot];
    if (!t || t->fainted() || t->hp() >= t->maxHp()) continue;
    msg(w.from + "'s wish came true!");
    healMI(*t, w.amount);
  }
}

void Battle::landFutureAttacks() {
  auto pending = futureAttacks;
  for (const auto& snap : pending) {
    auto it = std::find_if(futureAttacks.begin(), futureAttacks.end(), [&](const FutureAttack& f) { return f.side == snap.side && f.slot == snap.slot; });
    if (it == futureAttacks.end()) continue;
    if (--it->turns > 0) continue;
    FutureAttack f = *it;
    futureAttacks.erase(it);
    BattleCreature* t = sides[f.side].active[f.slot];
    if (!t || t->fainted()) continue;
    const MoveDef& move = data.getMove(f.moveId);
    msg(t->name() + " took the " + move.name + " attack!");
    int roll = fieldRoll(randInt(rng, 0, 15));
    DamageResult r = computeDamage(*f.user, *t, move, {f.type, move.power, false, false, roll, false});
    if (r.eff == 0) { msg("It doesn't affect " + t->name() + "..."); continue; }
    if (r.eff > 1) msg("It's super effective!");
    if (r.eff < 1) msg("It's not very effective...");
    applyDamage(*t, r.damage, {false, f.user});
  }
}

void Battle::endOfTurn() {
  chained.clear();
  for (auto& side : sides) for (auto& c : side.party)
    if (c->carriedBy && !(c->carriedBy->locked && c->carriedBy->locked->kind == "charge" && c->carriedBy->isActive && !c->carriedBy->fainted())) c->carriedBy = nullptr;
  comboWaiting.clear();
  auto order = allActive();
  std::stable_sort(order.begin(), order.end(), [&](BattleCreature* a, BattleCreature* b) { return speed(*b) - speed(*a) < 0; });
  const json* w = activeWeather() ? data.weather.find(activeWeather()->id) : nullptr;
  if (truthy(get(w, "endOfTurnDamagePercent"))) {
    double wpct = num(get(w, "endOfTurnDamagePercent"), 0);
    for (const auto& p : fieldParts()) wpct = num(get(get(p.mods, "weatherDamage"), activeWeather()->id), wpct);
    for (auto* c : order) {
      bool immune = false;
      if (auto it = get(w, "immuneTypes")) for (auto& t : *it) if (c->hasType(t.get<std::string>())) immune = true;
      if (c->fainted() || truthy(get(c->hooks(), "magicGuard")) || immune || truthy(get(heldOf(*c), "weatherImmune"))) continue;
      msg(c->name() + " is buffeted by the " + str(get(w, "name")) + "!");
      applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() * wpct)), {true, nullptr});
    }
  }
  for (auto& side : sides) for (const auto& [id, n] : side.conditions.snapshot()) {
    const json* r = get(data.sideConditions.find(id), "residual");
    if (r) for (auto* c : order) {
      if (c->side != side.id || c->fainted() || truthy(get(c->hooks(), "magicGuard"))) continue;
      bool immune = false;
      if (const json* it = get(r, "immuneTypes")) for (const auto& t : *it) if (c->hasType(t.get<std::string>())) immune = true;
      if (immune) continue;
      msg(replaceAll(str(get(r, "message")), "{name}", c->name()));
      applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() * num(get(r, "damagePercent"), 0))), {true, nullptr});
    }
  }
  landFutureAttacks();
  landWishes();
  const json* terr = terrain ? data.terrains.find(terrain->id) : nullptr;
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* rules = get(p.mods, "endOfTurn")) for (auto& rule : *rules) applyFieldRule(rule, str(get(p.field, "name")), order);
  burstSwallowedHazards(order);
  if (terr) {
    std::string tname = str(get(terr, "name"));
    const json* ph = currentPhase();
    std::string phaseId = ph ? str(get(ph, "id")) : "";
    if (auto evs = get(terr, "events")) {
      for (auto& ev : *evs) {
        int every = static_cast<int>(num(get(ev, "every"), 0));
        int first = static_cast<int>(num(get(ev, "firstTurn"), every));
        const json* evPhase = get(ev, "phase");
        if (every > 0 && turn >= first && (turn - first) % every == 0 && (!truthy(evPhase) || (ph && evPhase->get<std::string>() == phaseId)))
          applyFieldRule(ev, tname, order);
      }
    }
  }
  runPendingFieldChanges();
  weatherTransition();
  for (auto* c : order) {
    if (c->fainted()) continue;
    const json* hh = heldOf(*c);
    const json* healTypes = get(hh, "endOfTurnHealTypes");
    bool healsThis = !healTypes;
    if (healTypes) for (auto& t : *healTypes) if (c->hasType(t.get<std::string>())) healsThis = true;
    std::string iname = itemName(c->item);
    if (truthy(get(hh, "endOfTurnHealPercent")) && healsThis && c->hp() < c->maxHp()) {
      healMI(*c, c->maxHp() * num(get(hh, "endOfTurnHealPercent"), 0));
      msg(c->name() + " restored a little HP using its " + iname + ".");
    } else if (truthy(get(hh, "endOfTurnDamagePercent")) && !healsThis && !truthy(get(c->hooks(), "magicGuard"))) {
      msg(c->name() + " is hurt by its " + iname + "!");
      applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() * num(get(hh, "endOfTurnDamagePercent"), 0))), {true, nullptr});
    }
    const bool guarded = truthy(get(c->hooks(), "magicGuard"));
    if (c->hasStatus("brn") && !guarded) {
      msg(c->name() + " is hurt by its burn!");
      double bmult = num(get(c->hooks(), "burnDamageMultiplier"), 1);
      for (const auto& p : fieldParts()) bmult *= num(get(p.mods, "burnDamageMultiplier"), 1);
      const double dmg = jsFloor(std::max(1.0, jsFloor(c->maxHp() / 16.0)) * bmult);
      if (dmg > 0) applyDamage(*c, dmg, {true, nullptr});
    }
    if ((c->hasStatus("psn") || c->hasStatus("tox")) && truthy(get(c->hooks(), "poisonHeal")) && !c->fainted()) {
      if (c->hp() < c->maxHp()) { heal(*c, std::max(1.0, jsFloor(c->maxHp() / 8.0))); msg("[" + abilityName(*c) + "] " + c->name() + " restored HP."); }
    } else {
      if (c->hasStatus("psn") && !c->fainted() && !guarded) { msg(c->name() + " is hurt by poison!"); applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() / 8.0)), {true, nullptr}); }
      if (c->hasStatus("tox") && !c->fainted() && !guarded) {
        c->toxicCounter = std::min(15, c->toxicCounter + 1);
        msg(c->name() + " is hurt by poison!");
        applyDamage(*c, std::max(1.0, jsFloor(c->maxHp() / 16.0)) * c->toxicCounter, {true, nullptr});
      }
    }
    if (c->typeRestore) { c->typeOverride = c->typeRestore->types; c->addedType = c->typeRestore->added; c->typeRestore.reset(); }
    if (auto res = get(c->hooks(), "onResidual")) {
      for (auto& r : *res) {
        if (c->fainted() || !condOk(*c, r)) continue;
        if (truthy(get(r, "healPercent")) && c->hp() < c->maxHp()) {
          heal(*c, c->maxHp() * frac(get(r, "healPercent")));
          const json* rm = get(r, "message");
          msg(rm && rm->is_string() ? replaceAll(rm->get<std::string>(), "{name}", c->name()) : "[" + abilityName(*c) + "] " + c->name() + " restored HP.");
        }
        if (truthy(get(r, "cureStatusChance")) && c->status() && chance(rng, num(get(r, "cureStatusChance"), 0) / 100)) {
          c->setStatus(std::nullopt);
          msg("[" + abilityName(*c) + "] " + c->name() + " cured its status!");
          if (const json* oc = get(r, "onCure")) {
            if (truthy(get(oc, "healPercent")) && c->hp() < c->maxHp()) heal(*c, c->maxHp() * frac(get(oc, "healPercent")));
            if (const json* os = get(oc, "stats")) boost(*c, *os);
          }
        }
        if (auto st = get(r, "stats")) boost(*c, *st);
        if (const json* rv = get(r, "volatile")) if (!c->fainted() && !c->volatiles.has(rv->get<std::string>())) addVolatile(*c, *c, rv->get<std::string>(), std::nullopt);
      }
    }
    checkThreshold(*c, 2);
    if (truthy(get(c->hooks(), "moody")) && !c->fainted()) moody(*c);
    if (truthy(get(c->hooks(), "randomBoostEachTurn")) && !c->fainted()) {
      std::vector<const char*> keys;
      for (const char* k : {"atk", "def", "spa", "spd", "spe", "acc", "eva"}) if (c->boosts[boostIndex(k)] < 6) keys.push_back(k);
      if (!keys.empty()) boost(*c, json{{keys[static_cast<size_t>(randInt(rng, 0, static_cast<int>(keys.size()) - 1))], 1}});
    }
    if (truthy(get(c->hooks(), "randomTypeEachTurn")) && !c->fainted()) setRandomType(*c);
    if (truthy(get(c->hooks(), "fetchesFailedBall")) && !c->fainted() && !c->item && c->side == 0 && failedBall && !ballFetched) {
      c->item = failedBall; ballFetched = true;
      msg("[" + abilityName(*c) + "] " + c->name() + " found a " + itemName(c->item) + "!");
    }
    if (truthy(get(c->hooks(), "fixedAltMode"))) holdAltMode(*c);
    if (truthy(get(c->hooks(), "alternatesMode")) && !c->fainted() && !c->terastallized) {
      c->altMode = !c->altMode;
      if (const json* amf = get(c->hooks(), "altModeForm")) {
        auto mf = c->resolveForm(c->altMode ? amf->get<std::string>() : std::string("base"));
        if (mf && *mf != c->formId && !c->megaEvolved) c->changeForm(*mf, false);
      }
    }
    if (truthy(get(c->hooks(), "picksUpItems")) && !c->fainted() && !c->item) {
      std::vector<BattleCreature*> from;
      for (auto* o : allActive()) if (o != c && o->lastConsumed && o->itemUsedTurn == turn) from.push_back(o);
      if (!from.empty()) {
        BattleCreature* o = from.size() == 1 ? from[0] : from[randInt(rng, 0, static_cast<int>(from.size()) - 1)];
        c->item = o->lastConsumed; o->lastConsumed.reset();
        msg("[" + abilityName(*c) + "] " + c->name() + " found one " + itemName(c->item) + "!");
      }
    }
    if (const json* bd = get(c->hooks(), "damagesSleepingFoes"); bd && !c->fainted()) for (auto* f : sides[1 - c->side].active) {
      if (!f || f->fainted() || !f->hasStatus("slp") || truthy(get(f->hooks(), "magicGuard"))) continue;
      msg("[" + abilityName(*c) + "] " + f->name() + " is tormented!");
      applyDamage(*f, std::max(1.0, jsFloor(f->maxHp() * bd->get<double>())), {true});
    }
    if (const json* hc = get(c->hooks(), "healsAllyStatusChance")) {
      BattleCreature* pal = allyOf(*c);
      if (!c->fainted() && pal && pal->status() && chance(rng, hc->get<double>() / 100)) { pal->setStatus(std::nullopt); msg("[" + abilityName(*c) + "] " + c->name() + " cured " + pal->name() + "'s status!"); }
    }
    if (const json* dcy = get(c->hooks(), "decoy"))
      if (c->decoyUsed && !c->fainted() && activeWeather() && jsonHas(get(dcy, "restoreInWeather"), activeWeather()->id)) {
        c->decoyUsed = false;
        msg("[" + abilityName(*c) + "] " + c->name() + " restored its " + abilityName(*c) + "!");
        decoyForm(*c);
      }
    berryUpkeep(*c);
    if (const json* orb = get(heldOf(*c), "endOfTurnStatus"); orb && !c->fainted() && !c->status() && !statusImmune(*c, orb->get<std::string>(), nullptr)) {
      msg(c->name() + "'s " + itemName(c->item) + " activated!");
      inflictStatus(*c, orb->get<std::string>());
    }
    if (!c->fainted()) c->activeTurns++;
    c->volatiles.erase("flinch");
    volatileResiduals(*c);
    for (const auto& [v, t] : c->volatiles.snapshot()) {
      if (t < 0 || c->fainted() || !c->volatiles.has(v)) continue;
      const json* def = data.volatiles.find(v);
      if (truthy(get(def, "countOnMove"))) continue;
      if (const json* cm = get(def, "countdownMessage")) msg(replaceAll(fmtVolatile(cm->get<std::string>(), *c, *def), "{n}", std::to_string(t - 1)));
      if (t <= 1) endVolatile(*c, v);
      else c->volatiles.set(v, t - 1);
    }
  }
  auto tick = [&](OrderedMap<int>& m, const Table<json>& defs) {
    for (const auto& [id, t] : m.snapshot()) {
      if (t < 0) continue;
      if (t <= 1) {
        m.erase(id);
        const json* def = defs.find(id);
        if (!truthy(get(def, "silentEnd"))) msg((def && get(def, "name") ? str(get(def, "name")) : id) + " ended.");
      } else m.set(id, t - 1);
    }
  };
  tick(pseudo, data.pseudo);
  for (auto& s : sides) tick(s.conditions, data.sideConditions);
  if (weather && weather->turns > 0) {
    if (--weather->turns == 0) { msg((w && get(w, "name") ? str(get(w, "name")) : std::string("The weather")) + " subsided."); weather.reset(); syncWeatherTypes(); }
  }
  if (overlay && overlay->turns > 0 && --overlay->turns == 0) {
    const json* od = data.terrains.find(overlay->id);
    msg((od && get(od, "name") ? str(get(od, "name")) : std::string("The overlay")) + " faded.");
    overlay.reset();
  }
  if (terrain && terrain->turns > 0 && --terrain->turns == 0) endField();
  const json* phases = get(terr, "phases");
  if (terrain && terr && terrain->id == str(get(terr, "id")) && phases && !phases->empty() && terrain->phaseLeft) {
    terrain->phaseLeft = *terrain->phaseLeft - 1;
    if (*terrain->phaseLeft <= 0) {
      terrain->phase = (terrain->phase.value_or(0) + 1) % static_cast<int>(phases->size());
      const json& ph = (*phases)[*terrain->phase];
      terrain->phaseLeft = optInt(get(ph, "turns"));
      msg(get(ph, "message") ? str(get(ph, "message")) : str(get(ph, "name")) + " began.");
    }
  }
  syncWeatherTypes();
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

std::vector<int> Battle::pendingReplacements(int side) const {
  const Side& s = sides[side];
  auto isActive = [&](const BattleCreature* c) { return std::find(s.active.begin(), s.active.end(), c) != s.active.end(); };
  size_t bench = 0;
  for (auto& c : s.party) if (!c->fainted() && !isActive(c.get())) bench++;
  std::vector<int> slots;
  for (size_t i = 0; i < s.active.size(); ++i) if ((!s.active[i] || s.active[i]->fainted()) && slots.size() < bench) slots.push_back(static_cast<int>(i));
  return slots;
}

std::vector<int> Battle::benchFor(int side) const {
  const Side& s = sides[side];
  std::vector<int> out;
  for (size_t i = 0; i < s.party.size(); ++i) {
    const BattleCreature* c = s.party[i].get();
    if (!c->fainted() && std::find(s.active.begin(), s.active.end(), c) == s.active.end()) out.push_back(static_cast<int>(i));
  }
  return out;
}

void Battle::replace(int side, int slot, int partyIndex) {
  Side& s = sides[side];
  if (partyIndex < 0 || partyIndex >= static_cast<int>(s.party.size())) throw std::runtime_error("Invalid replacement");
  BattleCreature* c = s.party[partyIndex].get();
  if (c->fainted() || std::find(s.active.begin(), s.active.end(), c) != s.active.end()) throw std::runtime_error("Invalid replacement");
  if (BattleCreature* old = s.active[slot]) old->resetOnSwitchOut();
  s.active[slot] = c;
  disguise(*c);
  msg(c->name() + " was sent out!");
  onEntry(*c);
  checkEnd();
}

void Battle::autoReplace(int side) {
  for (int slot : pendingReplacements(side)) {
    auto bench = benchFor(side);
    if (!bench.empty()) replace(side, slot, bench[0]);
  }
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

const json* Battle::heldOf(const BattleCreature& c) const {
  if (c.item && c.volatiles.size() && hasVolatileWith(c, "suppressesItem")) return nullptr;
  if (c.item && pseudo.size()) for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "suppressesItems"))) return nullptr;
  const json* h = c.item && !truthy(get(c.hooks(), "klutz")) ? fieldHeld(*c.item) : nullptr;
  if (const json* sl = get(h, "species")) {
    // a copy of that species doesn't count, only the creature itself
    const SpeciesDef& sp = c.transformed ? data.getSpecies(c.preTransformForm) : c.species();
    if (c.transformed && truthy(get(h, "notWhenTransformed"))) return nullptr;
    bool ok = false;
    for (const auto& e : *sl) {
      const std::string id = e.get<std::string>();
      if (id == sp.id || (sp.baseSpecies && id == *sp.baseSpecies) || (sp.baseDexId && id == std::to_string(*sp.baseDexId))) ok = true;
    }
    if (!ok) return nullptr;
  }
  return h;
}

bool Battle::condOk(const BattleCreature& c, const json& k) const {
  if (const json* ia = get(k, "illusionActive")) if (ia->is_boolean() && (c.illusionOf != nullptr) != ia->get<bool>()) return false;
  if (const json* ts = get(k, "terastallized")) if (ts->is_boolean() && c.terastallized.has_value() != ts->get<bool>()) return false;
  if (const json* g = get(k, "grounded")) if (g->is_boolean() && isGrounded(c) != g->get<bool>()) return false;
  if (const json* f = get(k, "inForm")) if (c.resolveForm(f->get<std::string>()) != std::optional<Id>(c.formId)) return false;
  if (const json* sts = get(k, "statuses")) if (!(c.status() && jsonHas(sts, *c.status()))) return false;
  if (const json* tr = get(k, "terrain")) if (!fieldIs(tr)) return false;
  if (const json* w = get(k, "weather")) if (!(activeWeather() && jsonHas(w, activeWeather()->id))) return false;
  if (const json* st = get(k, "statused")) if (st->is_boolean() && static_cast<bool>(c.status()) != st->get<bool>()) return false;
  if (const json* h = get(k, "hpAtMost")) if (h->is_number() && c.hp() > c.maxHp() * h->get<double>()) return false;
  if (const json* fh = get(k, "fullHp"); fh && fh->is_boolean() && (c.hp() >= c.maxHp()) != fh->get<bool>()) return false;
  if (const json* il = get(k, "itemLost")) if (il->is_boolean() && (c.ref->item.has_value() && !c.item.has_value()) != il->get<bool>()) return false;
  if (const json* vs = get(k, "volatiles")) {
    bool any = false;
    for (auto& v : *vs) if (c.volatiles.has(v.get<std::string>())) any = true;
    if (!any) return false;
  }
  if (truthy(get(k, "movesLast"))) for (auto* o : allActive()) if (o != &c && !o->fainted() && !o->movedThisTurn) return false;
  if (const json* at = get(k, "activeTurnsBelow")) if (at->is_number() && c.activeTurns >= at->get<double>()) return false;
  if (const json* aa = get(k, "allyAbilities")) { const BattleCreature* al = allyOf(c); if (!al || al->fainted() || !jsonHas(aa, al->ability)) return false; }
  return true;
}

bool Battle::hasRecoil(const MoveDef& move) const {
  for (const auto& e : move.onHitEffects) if (str(get(e, "type")) == "recoil" && !truthy(get(e, "percentOfMaxHp"))) return true;
  return false;
}

bool Battle::hasSecondary(const MoveDef& move) const {
  if (move.category == "status") return false;
  if (truthy(get(&move.raw, "countsAsSecondary"))) return true;
  for (const auto& e : move.onHitEffects) if (e.contains("chance")) return true;
  return false;
}

bool Battle::moveMatches(const json& f, const MoveDef& move, const std::string& type, const HitInfo* hit) const {
  if (const json* ts = get(f, "types")) if (!jsonHas(ts, type)) return false;
  if (const json* fl = get(f, "flags")) {
    bool any = false;
    for (auto& x : *fl) if (move.hasFlag(x.get<std::string>())) { any = true; break; }
    if (!any) return false;
  }
  if (const json* cat = get(f, "category")) if (truthy(cat) && cat->get<std::string>() != move.category) return false;
  if (const json* mp = get(f, "maxPower")) if (mp->is_number() && move.power > mp->get<double>()) return false;
  if (const json* np = get(f, "minPriority")) if (np->is_number() && move.priority < np->get<double>()) return false;
  if (truthy(get(f, "multiHit")) && !move.multiHit) return false;
  if (truthy(get(f, "recoil")) && !hasRecoil(move)) return false;
  if (truthy(get(f, "secondary")) && !hasSecondary(move)) return false;
  if (truthy(get(f, "healing")) && !move.hasFlag("heal")) return false;
  if (truthy(get(f, "contact")) && !move.hasFlag("contact")) return false;
  if (truthy(get(f, "superEffective")) && !(hit && hit->eff > 1)) return false;
  if (truthy(get(f, "notVeryEffective")) && !(hit && hit->eff > 0 && hit->eff < 1)) return false;
  if (truthy(get(f, "crit")) && !(hit && hit->crit)) return false;
  return true;
}

bool Battle::terrainUp(const json* ids) const {
  const int sup = suppressedParts();
  return (terrain && !(sup & 1) && jsonHas(ids, terrain->id)) || (overlay && !(sup & 2) && jsonHas(ids, overlay->id));
}

int Battle::priorityBonus(const BattleCreature& c, const MoveDef& move) const {
  int bonus = 0;
  if (const json* pt = get(&move.raw, "priorityInTerrain"); pt && terrainUp(get(pt, "terrains")) && isGrounded(c)) bonus += static_cast<int>(num(get(pt, "amount"), 0));
  const json* list = get(c.hooks(), "priority");
  if (!list) return bonus;
  std::string type = resolveMoveType(c, move).type;
  for (auto& p : *list) if (condOk(c, p) && moveMatches(p, move, type)) bonus += static_cast<int>(num(get(p, "amount"), 0));
  return bonus;
}

bool Battle::priorityBlocked(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& type) {
  if (target.side == user.side) return false;
  if (move.priority + priorityBonus(user, move) > 0) {
    BattleCreature* guard = nullptr;
    for (BattleCreature* x : {&target, allyOf(target)}) if (x && !x->fainted() && truthy(get(defHooks(&user, *x), "blocksPriority"))) { guard = x; break; }
    if (guard) { msg("[" + abilityName(*guard) + "] " + user.name() + " cannot use " + move.name + "!"); return true; }
  }
  if (terrain) {
    const json* td = data.terrains.find(terrain->id);
    if (truthy(get(td, "blockPriority")) && isGrounded(target) && !truthy(get(user.hooks(), "priorityIgnoresTerrain")) && move.priority + priorityBonus(user, move) > 0) {
      msg(target.name() + " is protected by the " + str(get(td, "name")) + "!");
      return true;
    }
  }
  if (move.priority + priorityBonus(user, move) > 0)
    for (const auto& p : std::vector<FieldPart>(fieldParts()))
      if (const json* ps = get(p.mods, "priorityShield"))
        if (creatureOk(target, ps)) {
          std::string m = get(ps, "message") ? str(get(ps, "message")) : std::string("{name} is protected by the {field}!");
          msg(replaceAll(replaceAll(m, "{name}", target.name()), "{field}", str(get(p.field, "name"))));
          return true;
        }
  const json* list = get(user.hooks(), "priority");
  if (!list) return false;
  for (auto& p : *list) {
    const json* bt = get(p, "blockedByTypes");
    if (!bt || !condOk(user, p) || !moveMatches(p, move, type)) continue;
    for (auto& t : *bt) if (target.hasType(t.get<std::string>())) { msg("It doesn't affect " + target.name() + "..."); return true; }
  }
  return false;
}

void Battle::contactAbility(BattleCreature& user, BattleCreature& target, const MoveDef& move) {
  const json* oc = get(target.hooks(), "onContact");
  if (!oc || !makesContact(user, move) || user.fainted()) return;
  if (truthy(get(oc, "damagePercent"))) {
    msg(user.name() + " was hurt by " + target.name() + "'s " + abilityName(target) + "!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * frac(get(oc, "damagePercent")))), {true, nullptr});
    if (user.fainted()) return;
  }
  const json* statuses = get(oc, "statuses");
  bool hasStatuses = statuses && statuses->is_array() && !statuses->empty();
  const json* as = get(oc, "attackerStats");
  const json* vol = get(oc, "volatile");
  if (const json* bv = get(oc, "bothVolatile")) {
    std::string v = bv->get<std::string>();
    if (!user.volatiles.has(v)) {
      const json* d = get(data.volatiles.find(v), "duration");
      int turns = d && d->is_number() ? d->get<int>() : -1;
      if (const json* bt = get(oc, "bothVolatileTurns")) turns = bt->get<int>();
      const json* bm = get(oc, "bothMessage");
      msg("[" + abilityName(target) + "] " + (bm ? bm->get<std::string>() : std::string("Both creatures will faint in three turns!")));
      for (BattleCreature* c : {&user, &target}) if (!c->fainted() && !c->volatiles.has(v)) c->volatiles.set(v, turns);
      if (truthy(get(oc, "trapsAttacker")) && !user.fainted() && !user.volatiles.has("trapped")) addVolatile(target, user, "trapped", std::nullopt);
    }
  }
  auto copyable = [&](const BattleCreature& c) { return !truthy(get(get(data.abilities.find(c.ability), "hooks"), "cantBeCopied")) && !truthy(get(heldOf(c), "abilityShield")); };
  bool give = truthy(get(oc, "giveAbility")), swap = truthy(get(oc, "swapAbility"));
  if ((give || swap) && user.ability != target.ability && copyable(user) && copyable(target)) {
    Id mine = target.ability, theirs = user.ability;
    user.ability = mine;
    if (swap) { target.ability = theirs; msg("[" + abilityName(user) + "] " + target.name() + " swapped abilities with " + user.name() + "!"); }
    else msg("[" + abilityName(user) + "] " + user.name() + "'s ability became " + abilityName(user) + "!");
  }
  if (truthy(get(oc, "stealItem")) && !target.fainted() && !target.item) stealItem(target, user);
  if (!hasStatuses && !truthy(as) && !truthy(vol)) return;
  if (const json* ch = get(oc, "chance")) if (!chance(rng, num(ch, 0) / 100)) return;
  if (hasStatuses && !user.status()) {
    int n = static_cast<int>(statuses->size());
    std::string s = n == 1 ? (*statuses)[0].get<std::string>() : (*statuses)[static_cast<size_t>(randInt(rng, 0, n - 1))].get<std::string>();
    if (!statusImmune(user, s, &target)) inflictStatus(user, s, &target);
  }
  if (truthy(as)) boost(user, *as, &target);
  if (truthy(vol)) {
    std::string v = vol->get<std::string>();
    if (!user.volatiles.has(v) && (v != "infatuation" || effectConditionMet(&STR_OPPOSITE_GENDER, target, user))) addVolatile(target, user, v, std::nullopt);
  }
}

void Battle::switchOutAbility(BattleCreature& c) {
  const json* so = get(c.hooks(), "onSwitchOut");
  if (!so || c.fainted()) return;
  if (truthy(get(so, "healPercent")) && c.hp() < c.maxHp()) c.setHp(c.hp() + jsFloor(c.maxHp() * frac(get(so, "healPercent"))));
  if (truthy(get(so, "cureStatus")) && c.status()) c.setStatus(std::nullopt);
}

// ======================================================================= fixed and variable damage
double Battle::weightOf(const BattleCreature& c) const {
  const SpeciesDef& sp = c.species();
  double m = num(get(c.hooks(), "weightMultiplier"), 1) * num(get(heldOf(c), "weightMultiplier"), 1);
  for (const auto& [v, n] : c.volatiles.snapshot()) m *= num(get(data.volatiles.find(v), "weightMultiplier"), 1);
  for (const auto& p : fieldParts()) m *= num(get(p.mods, "weightMultiplier"), 1);
  if (sp.weightKg && *sp.weightKg != 0) return *sp.weightKg * m;
  if (sp.baseDexId) if (const SpeciesDef* base = data.species.find(std::to_string(*sp.baseDexId))) if (base->weightKg) return *base->weightKg * m;
  return 1 * m;
}

double Battle::basePowerFor(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  double p = variableBase(user, target, move);
  if (get(&move.raw, "combo") && activeCombo && activeCombo->user == &user) p = activeCombo->power;
  if (move.powerPerBoost != 0) { int n = 0; for (int v : user.boosts) n += std::max(0, v); p += move.powerPerBoost * n; }
  if (const json* sp = get(&move.raw, "stockpilePower")) p = sp->get<double>() * user.stockpile;
  if (truthy(get(&move.raw, "hitsSwitchingTarget")) && pursued == &target) p *= 2;
  if (truthy(get(&move.raw, "chainsWithAllies")) && chained.count(&user)) p *= 2;
  if (get(&move.raw, "powerChance")) p *= chanceBoost;
  if (const json* pp = get(&move.raw, "powerIfPrecededBy"); pp && precedingMove && precedingMove->turn == turn && jsonHas(get(pp, "moves"), precedingMove->id)) p *= num(get(pp, "multiplier"), 1);
  if (calledBoost) p *= *calledBoost;
  if (truthy(get(&move.raw, "flingsItem"))) p = num(get(get(usableItem(user), "fling"), "power"), p);
  if (truthy(get(&move.raw, "naturalGift"))) p = num(get(get(usableItem(user), "naturalGift"), "power"), p);
  for (const auto& [v, n] : target.volatiles) {
    const json* vf = get(data.volatiles.find(v), "vulnerableToFlag");
    if (vf && num(get(vf, "powerMultiplier"), 0) != 0 && move.hasFlag(str(get(vf, "flag")))) p *= num(get(vf, "powerMultiplier"), 1);
  }
  if (const json* lt = get(&move.raw, "lockTurns"); lt && truthy(get(lt, "doublesEachTurn"))) {
    p *= std::pow(2.0, user.locked && user.locked->moveId == move.id ? user.locked->hits : 0);
    const std::string dv = str(get(lt, "doubledByVolatile"));
    if (!dv.empty() && user.volatiles.has(dv)) p *= 2;
  }
  if (get(&move.raw, "randomPower") && rolledPower) if (const json* rp = get(&*rolledPower, "power")) p = rp->get<double>();
  if (const json* pf = get(&move.raw, "powerPerFaintedAlly")) {
    int n = 0;
    for (const auto& m : sides[user.side].party) if (m->fainted()) n++;
    p += pf->get<double>() * n;
  }
  if (const json* pt = get(&move.raw, "powerPerTimesHit")) p = std::min(num(get(pt, "max"), 0), p + num(get(pt, "step"), 0) * user.timesHit);
  if (const json* cp = get(&move.raw, "consecutivePower"))
    p = std::min(num(get(cp, "max"), 0), p * std::pow(num(get(cp, "multiplier"), 0), user.moveStreak && user.moveStreak->id == move.id ? user.moveStreak->n : 0));
  if (get(&move.raw, "fieldStreakPower")) { auto it = moveTurnStreaks.find(move.id); if (it != moveTurnStreaks.end() && it->second.turn == turn) p *= it->second.n; }
  if (move.powerBoost.is_array())
    for (const auto& pb : move.powerBoost) {
      const json* sts = get(pb, "statuses");
      auto st = [&](const BattleCreature& c) { return c.status() && (!sts || jsonHas(sts, *c.status())); };
      const std::string w = str(get(pb, "when"));
      bool ok = w == "targetStatus" ? st(target) : w == "userStatus" ? st(user)
        : w == "targetBelowHalf" ? target.hp() * 2 <= target.maxHp() : w == "userNoItem" ? !user.item
        : w == "targetHasItem" ? itemRemovable(target)
        : w == "userHitByTarget" ? user.hitBy.count(&target) > 0 : w == "targetMoved" ? target.movedThisTurn
        : w == "targetNotMoved" ? !target.movedThisTurn : w == "targetDamaged" ? target.damagedThisTurn
        : w == "targetInvulnerable" ? target.locked && target.locked->kind == "charge" && !target.locked->invulnerable.empty() && (!get(pb, "tags") || jsonHas(get(pb, "tags"), target.locked->invulnerable))
        : w == "weather" ? activeWeather() && (!get(pb, "weathers") || jsonHas(get(pb, "weathers"), activeWeather()->id))
        : w == "allyFaintedLastTurn" ? sides[user.side].lastFaintTurn >= 0 && sides[user.side].lastFaintTurn == turn - 1
        : w == "userLoweredThisTurn" ? user.loweredTurn == turn
        : w == "userFailedLastTurn" ? user.failedTurn >= 0 && user.failedTurn == turn - 1
        : w == "canSteal" ? !user.item && itemRemovable(target) && !truthy(get(target.hooks(), "stickyHold"))
        : w == "terrain" ? terrainUp(get(pb, "terrains")) && (!get(pb, "grounded") || isGrounded(str(get(pb, "grounded")) == "user" ? user : target))
        : w == "superEffective" ? effectiveness(resolveMoveType(user, move).type, target, &user, &move) > 1 : false;
      if (ok) p = modify(p, num(get(pb, "multiplier"), 1));
    }
  return p;
}

void Battle::stealItem(BattleCreature& taker, BattleCreature& from) {
  if (taker.item || !itemRemovable(from) || truthy(get(from.hooks(), "stickyHold"))) return;
  taker.item = from.item;
  from.item.reset();
  msg(taker.name() + " stole " + from.name() + "'s " + itemName(taker.item) + "!");
}

const json* Battle::usableItem(const BattleCreature& c) const {
  if (!c.item || truthy(get(c.hooks(), "klutz")) || hasVolatileWith(c, "suppressesItem")) return nullptr;
  if (pseudo.size()) for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "suppressesItems"))) return nullptr;
  return data.items.find(*c.item);
}

bool Battle::itemRemovable(const BattleCreature& c) const {
  if (!c.item) return false;
  const json* it = data.items.find(*c.item);
  // an item tied to its holder's species (a Plate on its Multitype user) stays put
  return it && !truthy(get(it, "megaStone")) && !truthy(get(it, "zCrystal")) && !get(heldOf(c), "species");
}

double Battle::variableBase(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  const json& vp = move.variablePower;
  if (!vp.is_object()) return move.power;
  const std::string kind = str(get(vp, "kind"));
  if (kind == "targetWeight") {
    double w = weightOf(target);
    return w < 10 ? 20 : w < 25 ? 40 : w < 50 ? 60 : w < 100 ? 80 : w < 200 ? 100 : 120;
  }
  if (kind == "weightRatio") {
    double r = weightOf(user) / weightOf(target);
    for (const auto& p : fieldParts()) r *= num(get(p.mods, "weightRatioMultiplier"), 1);
    return r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
  }
  if (kind == "userHpLow") {
    double p = jsFloor((48.0 * user.hp()) / user.maxHp());
    return p <= 1 ? 200 : p <= 4 ? 150 : p <= 9 ? 100 : p <= 16 ? 80 : p <= 32 ? 40 : 20;
  }
  if (kind == "targetHpHigh") return std::max(1.0, jsFloor((num(get(vp, "max"), 120) * target.hp()) / target.maxHp()));
  if (kind == "targetBoosts") {
    int n = 0;
    for (int b : target.boosts) n += std::max(0, b);
    return std::min(num(get(vp, "max"), 200), 60.0 + 20 * n);
  }
  if (kind == "ppLeft") {
    int pp = 0;
    for (const auto& m : user.ref->moves) if (m.id == move.id) { pp = m.pp; break; }
    return pp >= 4 ? 40 : pp == 3 ? 50 : pp == 2 ? 60 : pp == 1 ? 80 : 200;
  }
  if (kind == "friendship") return std::max(1.0, jsFloor((friendshipOf(*user.ref) * 10) / 25.0));
  if (kind == "unfriendship") return std::max(1.0, jsFloor(((255 - friendshipOf(*user.ref)) * 10) / 25.0));
  if (kind == "userHpHigh") return std::max(1.0, jsFloor((num(get(vp, "max"), 150) * user.hp()) / user.maxHp()));
  if (kind == "slowerIsStronger") return std::min(150.0, jsFloor((25 * speed(target)) / std::max(1.0, speed(user))) + 1);
  if (kind == "fasterIsStronger") {
    double ts = speed(target);
    double r = ts > 0 ? speed(user) / ts : 0;
    return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
  }
  return move.power;
}

std::optional<double> Battle::fixedDamageFor(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  const json& fd = move.fixedDamage;
  if (!fd.is_object()) return std::nullopt;
  const std::string kind = str(get(fd, "kind"));
  if (kind == "userLevel") return jsFloor(user.ref->level * num(get(fd, "value"), 1));
  if (kind == "levelRandom") return std::max(1.0, jsFloor((user.ref->level * (levelRoll ? *levelRoll : 100)) / 100.0));
  if (kind == "targetHpFraction") return std::max(1.0, jsFloor(target.hp() * num(get(fd, "value"), 0.5)));
  if (kind == "amount") return num(get(fd, "value"), 0);
  if (kind == "hpDifference") return target.hp() > user.hp() ? std::optional<double>(target.hp() - user.hp()) : std::nullopt;
  if (kind == "userHp") return static_cast<double>(user.hp());
  if (kind == "counter") {
    const auto& h = user.lastHit;
    const json* cat = get(fd, "category");
    if (h && h->from == &target && (!truthy(cat) || h->category == cat->get<std::string>())) return std::max(1.0, jsFloor(h->amount * num(get(fd, "value"), 1)));
    return std::nullopt;
  }
  if (kind == "ohko") {
    if (target.ref->level > user.ref->level) return std::nullopt;
    if (auto im = get(fd, "immuneTypes")) for (const auto& t : *im) if (t.is_string() && target.hasType(t.get<std::string>())) return std::nullopt;
    return static_cast<double>(target.hp());
  }
  return std::nullopt;
}

// ======================================================================= data-defined volatiles
std::string Battle::fmtVolatile(const std::string& text, const BattleCreature& c, const json& def) const {
  return replaceAll(replaceAll(text, "{name}", c.name()), "{volatile}", str(get(&def, "name")));
}

bool Battle::hasVolatileWith(const BattleCreature& c, const char* key) const {
  for (const auto& [v, n] : c.volatiles) if (truthy(get(data.volatiles.find(v), key))) return true;
  return false;
}

bool Battle::isGuard(const std::string& v) const {
  const json* d = data.volatiles.find(alias(v));
  return get(d, "protect") || truthy(get(d, "endure"));
}

void Battle::endVolatile(BattleCreature& c, const std::string& v) {
  const json* def = data.volatiles.find(v);
  c.volatiles.erase(v);
  c.volatileSource.erase(v);
  if (truthy(get(def, "disablesLastMove"))) c.disabledMove.reset();
  if (truthy(get(def, "locksLastMove"))) c.encoreMove.reset();
  if (get(def, "substitute")) c.substituteHp = 0;
  if (!def || !def->contains("endMessage")) msg(c.name() + "'s " + (def ? str(get(def, "name")) : v) + " wore off.");
  else { std::string em = str(get(def, "endMessage")); if (!em.empty()) msg(fmtVolatile(em, c, *def)); }
  if (const json* es = get(def, "onEndStatus")) {
    std::string s = es->get<std::string>();
    if (!c.fainted() && !c.status() && !statusImmune(c, s, nullptr)) inflictStatus(c, s, nullptr);
  }
  if (truthy(get(def, "faintOnEnd")) && !c.fainted()) applyDamage(c, c.hp(), {false, nullptr});
}

void Battle::volatileResiduals(BattleCreature& c) {
  for (const auto& [v, n] : c.volatiles.snapshot()) {
    const json* def = data.volatiles.find(v);
    if (!def || c.fainted()) continue;
    const BattleCreature::VolatileSource* src = c.volatileSource.ptr(v);
    if (truthy(get(def, "endsWhenSourceLeaves")) && (!src || !src->c || src->c->fainted() || !src->c->isActive)) { c.volatiles.erase(v); c.volatileSource.erase(v); continue; }
    if (const json* ns = get(def, "needsStatus"); ns && c.status() != std::optional<std::string>(ns->get<std::string>()) && !statusWaived(v)) { c.volatiles.erase(v); c.volatileSource.erase(v); continue; }
    const json* r = get(def, "residual");
    json patched;
    for (const auto& p : fieldParts()) {
      const json* o = get(get(p.mods, "volatileResiduals"), v);
      if (!o) continue;
      bool except = false;
      if (const json* et = get(o, "exceptTypes")) for (const auto& t : *et) if (c.hasType(t.get<std::string>())) except = true;
      if (except) continue;
      if (const json* ms = get(o, "moves")) {
        bool hit = false;
        if (src && !src->move.empty()) for (const auto& m : *ms) if (m.get<std::string>() == src->move) hit = true;
        if (!hit) continue;
      }
      patched = r ? *r : json::object();
      for (auto it = o->begin(); it != o->end(); ++it) patched[it.key()] = it.value();
      r = &patched;
    }
    if (const json* rs = r && get(r, "stats") ? get(r, "stats") : get(def, "residualStats")) boost(c, *rs, src && src->c && src->c != &c ? src->c : nullptr);
    if (!r || c.fainted()) continue;
    if (const double rsd = num(get(r, "randomStatDrop"), 0); rsd != 0) {
      static const char* keys[] = {"atk", "def", "spa", "spd", "spe", "acc", "eva"};
      std::vector<std::string> open;
      for (int k = 0; k < 7; ++k) if (c.boosts[k] > -6) open.push_back(keys[k]);
      if (!open.empty()) { json st = json::object(); st[open[randInt(rng, 0, static_cast<int>(open.size()) - 1)]] = -rsd; boost(c, st, src && src->c && src->c != &c ? src->c : nullptr); }
      if (c.fainted()) continue;
    }
    if (truthy(get(r, "damagePercent"))) {
      if (const json* m = get(r, "message")) msg(fmtVolatile(m->get<std::string>(), c, *def));
      const json* vd = src && src->c && src->c != &c ? get(get(heldOf(*src->c), "volatileDamage"), v) : nullptr;
      double pct = vd ? vd->get<double>() : num(get(r, "damagePercent"), 0);
      if (const json* tm = get(r, "typeMultiplier")) {
        bool has = false;
        for (const auto& t : *get(tm, "types")) if (c.hasType(t.get<std::string>())) has = true;
        if (has) pct *= num(get(tm, "multiplier"), 1);
      }
      double dealt = applyDamage(c, std::max(1.0, jsFloor(c.maxHp() * pct)), {true, nullptr});
      BattleCreature* healer = nullptr;
      if (truthy(get(r, "drainToSource")) && src && src->slot >= 0 && src->slot < static_cast<int>(sides[src->side].active.size())) healer = sides[src->side].active[src->slot];
      if (healer && !healer->fainted() && dealt > 0) {
        if (truthy(get(c.hooks(), "drainHurts"))) { msg(healer->name() + " sucked up the liquid ooze!"); applyDamage(*healer, jsFloor(dealt * oozeMultiplier(c)), {true, nullptr}); }
        else healMI(*healer, jsRound(dealt * num(get(r, "drainHealMultiplier"), 1) * (truthy(get(r, "rootBoosted")) ? num(get(heldOf(*healer), "drainMultiplier"), 1) : 1)));
      }
    }
    if (truthy(get(r, "healPercent")) && c.hp() < c.maxHp()) {
      const double rm = truthy(get(r, "rootBoosted")) ? num(get(heldOf(c), "drainMultiplier"), 1) : 1;
      healMI(c, rm == 1 ? c.maxHp() * num(get(r, "healPercent"), 0) : jsRound(jsFloor(c.maxHp() * num(get(r, "healPercent"), 0)) * rm));
      if (const json* m = get(r, "message")) msg(fmtVolatile(m->get<std::string>(), c, *def));
    }
  }
}

bool Battle::protectedFrom(BattleCreature& user, BattleCreature& target, const MoveDef& move) {
  if (!move.breaksProtect.is_null() && &target != &user) {
    bool broke = false;
    for (const auto& [v, n] : target.volatiles.snapshot()) if (get(data.volatiles.find(v), "protect")) { target.volatiles.erase(v); target.volatileSource.erase(v); broke = true; }
    if (broke) {
      const json* m = get(&move.breaksProtect, "message");
      msg(replaceAll(m ? m->get<std::string>() : std::string("It broke through {name}'s protection!"), "{name}", target.name()));
    }
    return false;
  }
  if (&target == &user || !move.hasFlag("protect")) return false;
  if (user.side != target.side) for (const auto& [id, n] : sides[target.side].conditions) {
    const json* sc = data.sideConditions.find(id);
    const json* g = get(sc, "guards");
    if (!g) continue;
    if ((truthy(get(g, "priority")) && move.priority > 0) || (truthy(get(g, "spread")) && (move.target == "allAdjacentFoes" || move.target == "allAdjacent"))
        || (truthy(get(g, "status")) && move.category == "status") || (truthy(get(g, "damaging")) && move.category != "status")) {
      msg(str(get(sc, "name")) + " protected " + target.name() + "!");
      return true;
    }
  }
  if (truthy(get(user.hooks(), "contactIgnoresProtect")) && move.hasFlag("contact")) return false;
  for (const auto& [v, n] : target.volatiles.snapshot()) {
    const json* p = get(data.volatiles.find(v), "protect");
    if (!p || (truthy(get(p, "damagingOnly")) && move.category == "status")) continue;
    protectStopped = true;
    if (const double pp = num(get(&move.raw, "piercesProtect"), 0); pp != 0 && move.category != "status") {
      protectStopped = false;
      msg(target.name() + " couldn't fully protect itself and got hurt!");
      pierceScale = pp;
      return false;
    }
    msg(target.name() + " protected itself!");
    const json* k = get(p, "contact");
    if (k && makesContact(user, move) && !user.fainted()) {
      if (truthy(get(k, "damagePercent"))) applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * num(get(k, "damagePercent"), 0))), {true, nullptr});
      if (const json* st = get(k, "status")) { std::string s = st->get<std::string>(); if (!user.fainted() && !user.status() && !statusImmune(user, s, &target)) inflictStatus(user, s, &target); }
      if (const json* bs = get(k, "stats")) if (!user.fainted()) boost(user, *bs, &target);
    }
    return true;
  }
  return false;
}

bool Battle::subBlocks(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  return &target != &user && target.substituteHp > 0 && !move.hasFlag("sound") && !move.hasFlag("bypasssub") && !truthy(get(user.hooks(), "infiltrator"));
}

double Battle::hitSubstitute(BattleCreature& target, double damage) {
  double dealt = std::min(target.substituteHp, std::max(0.0, jsFloor(damage)));
  target.substituteHp -= dealt;
  msg("The substitute took damage for " + target.name() + "!");
  if (target.substituteHp <= 0) {
    for (const auto& [v, n] : target.volatiles.snapshot()) if (get(data.volatiles.find(v), "substitute")) { target.volatiles.erase(v); target.volatileSource.erase(v); }
    target.substituteHp = 0;
    msg(target.name() + "'s substitute faded!");
  }
  return dealt;
}

std::string Battle::flagDisabledBy(const BattleCreature& c, const MoveDef& mv) const {
  for (const auto& [v, n] : c.volatiles) {
    const json* d = data.volatiles.find(v);
    if (const json* fl = get(d, "disablesFlags")) for (const auto& f : *fl) if (mv.hasFlag(f.get<std::string>())) return str(get(d, "name"));
  }
  return "";
}

bool Battle::imprisoned(const BattleCreature& c, const Id& moveId) const {
  for (const auto* f : sides[c.side == 0 ? 1 : 0].active) {
    if (!f || f->fainted() || !hasVolatileWith(*f, "imprisons")) continue;
    for (const auto& m : f->ref->moves) if (m.id == moveId) return true;
  }
  return false;
}

bool Battle::randomStatusBlocked(const json& r, const BattleCreature& user, const BattleCreature& t) const {
  if (const json* ts = get(&r, "immuneTypes")) {
    bool has = false;
    for (auto& ty : *ts) if (t.hasType(ty.get<std::string>())) has = true;
    if (has && !jsonHas(get(&r, "immuneTypesIgnoredBy"), user.ability)) return true;
  }
  if (const json* ab = get(&r, "immuneAbilities")) if (&defHooks(&user, t) == &t.hooks() && jsonHas(ab, t.ability)) return true;
  if (t.item) if (jsonHas(get(&r, "immuneItems"), *t.item)) return true;
  return false;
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

void Battle::healMI(BattleCreature& c, double amount) {
  double m = 1;
  for (const auto& p : fieldParts()) m *= num(get(p.mods, "moveItemHealMultiplier"), 1);
  heal(c, m == 1 ? amount : amount * m);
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

bool Battle::canSwitchOut(const BattleCreature& c) const {
  if (truthy(get(heldOf(c), "ignoresTrapping"))) return true;
  const bool ghost = c.hasType("Ghost");
  if (!ghost) {
    for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "preventsSwitching"))) return false;
    if (c.volatiles.has("trapped") || hasVolatileWith(c, "trapsHolder") || c.carriedBy || c.commanding || c.commandedBy) return false;
  }
  for (const auto* f : sides[c.side == 0 ? 1 : 0].active) {
    const json* tf = f && !f->fainted() ? get(f->hooks(), "trapsFoes") : nullptr;
    if (!tf) continue;
    if (ghost && !truthy(get(tf, "ghosts"))) continue;
    if (const json* st = get(tf, "status"); st && c.status() != std::optional<std::string>(st->get<std::string>())) continue;
    bool typeOk = true;
    if (const json* ts = get(tf, "types")) { typeOk = false; for (auto& t : *ts) if (c.hasType(t.get<std::string>())) typeOk = true; }
    const json* ex = get(tf, "exceptAbility");
    if (typeOk && (!truthy(get(tf, "groundedOnly")) || isGrounded(c)) && (!truthy(ex) || c.ability != ex->get<std::string>())) return false;
  }
  return true;
}

}  // namespace ashveil
