/** BattleCreature: one creature in battle. Mirrors src/battle/creature.ts. */
#include "battle_internal.h"

namespace ashveil {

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

}  // namespace ashveil
