#include "ashveil/training.h"

#include <algorithm>

namespace ashveil {

static bool knows(const Creature& c, const Id& move) {
  return std::any_of(c.moves.begin(), c.moves.end(), [&](const MoveSlot& m) { return m.id == move; });
}

std::vector<TeachableMove> teachableMoves(const GameData& d, const Id& speciesId) {
  std::vector<TeachableMove> out;
  const SpeciesDef* s = d.species.find(speciesId);
  if (s && !get(s->raw, "teachable")) {
    const SpeciesDef* base = s->baseSpecies ? d.species.find(*s->baseSpecies) : nullptr;
    s = base ? base : s->baseDexId ? d.species.find(std::to_string(*s->baseDexId)) : nullptr;
  }
  const json* t = s ? get(s->raw, "teachable") : nullptr;
  if (!t) return out;
  for (const char* method : {"machine", "egg", "tutor"})
    if (const json* list = get(*t, method)) for (const json& m : *list) out.push_back({idOf(m), method});
  return out;
}

std::vector<Id> rememberable(const GameData& d, const Creature& c, bool inherited) {
  std::vector<Id> out;
  if (c.shadow.value_or(false)) return out;
  auto add = [&](const Id& id) { if (d.moves.has(id) && !contains(out, id) && !knows(c, id)) out.push_back(id); };
  for (const auto& l : d.getSpecies(c.speciesId).learnset) if (l.level <= c.level) add(l.move);
  if (inherited) for (const auto& t : teachableMoves(d, c.speciesId)) if (t.method == "egg") add(t.move);
  return out;
}

std::string tabletFails(const GameData& d, const Creature& c, const Id& move) {
  const std::string name = displayName(d, c), mv = d.getMove(move).name;
  if (knows(c, move)) return name + " already knows " + mv + ".";
  bool able = false;
  for (const auto& t : teachableMoves(d, c.speciesId)) if (t.move == move && t.method != "egg") able = true;
  for (const auto& l : d.getSpecies(c.speciesId).learnset) if (l.move == move) able = true;
  return able && !c.shadow.value_or(false) ? "" : name + " can't learn " + mv + ".";
}

bool learnMove(const GameData& d, Creature& c, const Id& move, int forget) {
  if (c.shadow.value_or(false) || knows(c, move)) return false;
  if (c.moves.size() >= 4) return replaceMove(d, c, forget, move);
  const MoveDef& mv = d.getMove(move);
  c.moves.push_back({mv.id, mv.pp, mv.pp});
  return true;
}

ExpResult catchUp(const GameData& d, Creature& c, int level, int levelCap) {
  const bool fainted = c.hp <= 0;
  ExpResult r = gainExp(d, c, std::max(0LL, expForLevel(std::min(level, levelCap)) - c.exp), levelCap);
  if (fainted) c.hp = 0;  // growing doesn't wake it
  return r;
}

int train(const GameData& d, Creature& c, int stat, int value) {
  if (stat < 0 || stat > 5) return 0;
  if (c.shadow.value_or(false)) return c.evs[stat];
  int others = 0;
  for (int k = 0; k < 6; ++k) if (k != stat) others += c.evs[k];
  const int before = maxHp(d, c), most = std::min({value, EV_STAT_MAX, EV_TOTAL_MAX - others});
  c.evs[stat] = std::max(0, most) / 4 * 4;
  const int after = maxHp(d, c);
  if (c.hp > 0) c.hp = std::max(1, std::min(after, c.hp + after - before));
  return c.evs[stat];
}

std::optional<Id> newAbility(const GameData& d, const Creature& c, const json& item) {
  const SpeciesDef& sp = d.getSpecies(c.speciesId);
  const std::string how = str(get(item, "changesAbility"));
  if (how == "hidden") return sp.hiddenAbility && c.ability != *sp.hiddenAbility ? sp.hiddenAbility : std::nullopt;
  const auto at = std::find(sp.abilities.begin(), sp.abilities.end(), c.ability);
  if (how.empty() || at == sp.abilities.end() || sp.abilities.size() < 2) return std::nullopt;
  return sp.abilities[static_cast<size_t>(at - sp.abilities.begin() + 1) % sp.abilities.size()];
}

Id wildAbility(const GameData& d, const Id& speciesId, Rng& rng) {
  const SpeciesDef& sp = d.getSpecies(speciesId);
  const double chance = num(get(d.progression, "wildHiddenAbility"), 0);
  if (sp.hiddenAbility && chance > 0 && rng.next() < chance) return *sp.hiddenAbility;
  return sp.abilities[sp.abilities.size() > 1 ? static_cast<size_t>(jsFloor(rng.next() * static_cast<double>(sp.abilities.size()))) : 0];
}

}  // namespace ashveil
