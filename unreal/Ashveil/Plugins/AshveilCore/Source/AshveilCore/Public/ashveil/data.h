// All game content, loaded at runtime from the JSON files in a data folder. The engine knows no
// specific creature, move, ability or item; it only interprets these shapes. See src/core/types.ts
// in the TypeScript reference for the full documentation of every field.
#pragma once

#include <array>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>

#include "ashveil/util.h"

namespace ashveil {

enum StatKey { HP = 0, ATK, DEF, SPA, SPD, SPE };
extern const char* const STAT_NAMES[6];
/** Stat index for "hp".."spe", or -1. */
int statIndex(const std::string& name);

struct Stats {
  std::array<int, 6> v{};
  int& operator[](int i) { return v[i]; }
  int operator[](int i) const { return v[i]; }
};

struct LearnsetEntry { int level; Id move; };

struct SpeciesDef {
  Id id;
  std::string name;
  std::vector<std::string> types;
  Stats baseStats;
  std::vector<Id> abilities;
  std::optional<double> genderRatio;  // probability of male; empty = genderless
  std::vector<LearnsetEntry> learnset;
  json evolutions = json::array();     // EvolutionDef list, ids normalised to strings
  std::vector<Id> altForms;
  std::optional<Id> hiddenAbility;
  std::optional<std::string> genderLock;
  std::optional<Id> baseSpecies;
  std::optional<int> catchRate;
  std::optional<int> baseExp;
  std::optional<double> weightKg;  // missing on custom forms: the base dex species' weight is used
  std::optional<int> baseDexId;
  std::optional<Stats> evYield;  // missing on custom forms: the base dex species' yield is used
  bool stub = false;
  json raw;  // the entry as loaded, for fields the engine does not interpret
};

struct MultiHitDef {
  std::optional<int> hits, min, max;
  bool perHitAccuracy = false;
  std::optional<double> accuracyDecayPerHit;
  std::optional<int> accuracyDecayStartHit;
  std::vector<double> accuracyDecaySteps;
  std::optional<double> powerRampPerHit;
};

struct MoveDef {
  Id id;
  std::string name;
  std::string type;
  std::string category;  // physical | special | status
  double power = 0;
  std::optional<double> accuracy;  // empty = never misses
  int pp = 0;
  int priority = 0;
  std::string target;
  int critRate = 0;
  std::optional<MultiHitDef> multiHit;
  json onHitEffects = json::array();  // MoveEffect list
  std::vector<std::string> flags;
  bool stub = false;
  json fixedDamage;    // null, or { kind, value?, immuneTypes?, category? } (see the TypeScript MoveDef)
  json delayed;        // null, or { turns, message } (Future Sight)
  json typeByField;    // null, or { weather?, terrain?, groundedOnly?, powerMultiplier? }
  json breaksProtect;  // null, or { message? } (Feint)
  bool hitsAirborne = false;  // Thousand Arrows
  json variablePower;  // null, or { kind, max? }
  json powerBoost;     // null, or [{ when, statuses?, multiplier }]
  double powerPerBoost = 0;
  json statSource;     // null, or { attacker?, attackStat?, defenseStat? }
  bool firstTurnOnly = false;
  bool needsTargetAttacking = false;
  bool removesTargetItem = false;
  bool recharge = false;
  json charge;                                // null, or { message, invulnerable?, skipInWeather?, selfStats? }
  std::vector<std::string> hitsInvulnerable;  // invulnerable tags this move can still hit
  bool rampage = false;
  std::vector<std::string> sureHitForTypes;  // never misses when the user has one of these types
  std::string userFaints;      // "", "always" (Explosion) or "ifHit"
  double crashOnMiss = 0;      // share of max HP lost on a miss (High Jump Kick)
  bool ignoresTargetBoosts = false;  // Sacred Sword
  bool ignoresAbility = false;       // Sunsteel Strike
  bool teraBlast = false;            // takes the Tera type once Terastallized
  bool typeFromItem = false;         // takes the type of the user's held item's itemType
  bool clearsOverlay = false;        // removes an overlay field after use
  std::string naturePower;           // becomes the field's naturePower move; this id with none
  bool secretPower = false;          // added effects come from the field's secretPower
  std::string extraType;             // Flying Press
  json raw;                          // the move's JSON as loaded (fields patch it to build their versions)
  bool hasFlag(const std::string& f) const { return contains(flags, f); }
};

struct NatureDef { Id id; std::string name; int plus = -1; int minus = -1; };

/** A list of definitions indexed by id, kept in file order. */
template <typename T>
class Table {
 public:
  void add(const Id& id, T v, const std::string& file) {
    if (index_.count(id)) throw std::runtime_error(file + ".json: duplicate id \"" + id + "\"");
    index_[id] = order_.size();
    order_.push_back(std::move(v));
    ids_.push_back(id);
  }
  const T* find(const Id& id) const { auto it = index_.find(id); return it == index_.end() ? nullptr : &order_[it->second]; }
  T* find(const Id& id) { auto it = index_.find(id); return it == index_.end() ? nullptr : &order_[it->second]; }
  bool has(const Id& id) const { return index_.count(id) > 0; }
  const std::vector<Id>& ids() const { return ids_; }
  const std::vector<T>& all() const { return order_; }
  size_t size() const { return order_.size(); }

 private:
  std::vector<T> order_;
  std::vector<Id> ids_;
  std::unordered_map<Id, size_t> index_;
};

/** Reads one data file by base name ("species" -> <dir>/species.json). Returns null JSON if absent. */
using JsonReader = std::function<json(const std::string& name, bool optional)>;
/** Reader for a folder on disk. */
JsonReader directoryReader(const std::string& dir);

struct RulesData;

class GameData {
 public:
  explicit GameData(const JsonReader& read);
  static GameData fromDirectory(const std::string& dir) { return GameData(directoryReader(dir)); }

  Table<SpeciesDef> species;
  Table<MoveDef> moves;
  Table<json> abilities;      // AbilityDef: id, name, hooks
  Table<json> items;          // ItemDef
  Table<NatureDef> natures;
  Table<json> trainers;       // TrainerDef (party slots normalised; legacy bossShields expanded)
  Table<json> bosses;         // BossDef
  Table<json> weather, terrains, hazards, pseudo, sideConditions, volatiles;
  Table<json> maps;           // world.maps
  json typechart;
  json progression;
  json quests = json::array();  // QuestDef list from quests.json (optional), in log order
  json world;

  const SpeciesDef& getSpecies(const Id& id) const;
  const MoveDef& getMove(const Id& id) const;
  const json& getAbility(const Id& id) const;
  const json& getItem(const Id& id) const;
  const NatureDef& getNature(const Id& id) const;
  const json& getTrainer(const Id& id) const;
  const json& getBoss(const Id& id) const;
  const json& getMap(const Id& id) const;

  /** Boss definition attached to a trainer party slot, if any. */
  const json* bossFor(const json* trainerMon) const;
  /** Ability hooks object (empty object when the ability is unknown or has none). */
  const json& hooksOf(const Id& abilityId) const;
  /** Held-item effects of an item, or nullptr. */
  const json* heldOf(const Id& itemId) const;
  /** Pairs of moves that create a field once both have been used (fields.json "fieldCombos"). */
  json fieldCombos = json::array();
  json weatherSwapFields = json::array();
  /** The same content in the form the generated battle engine reads. */
  std::shared_ptr<RulesData> rules;

 private:
  json emptyObject_ = json::object();
};

/** Reads one move definition (moves.json entry). */
MoveDef readMove(const json& e);

/** Follows baseSpecies links to the species that owns the forms. */
Id rootSpecies(const GameData& d, const Id& id);
/** Resolves a form key ("base", "unleashed") or species id against a root species; empty if none. */
std::optional<Id> resolveFormKey(const GameData& d, const Id& rootId, const Id& key);

}  // namespace ashveil
