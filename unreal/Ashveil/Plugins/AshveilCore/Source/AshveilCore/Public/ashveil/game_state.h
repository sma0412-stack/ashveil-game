// Everything that persists between sessions, plus the story rules that read it
// (switches, variables, faction reputation, chapters and level caps, conditions).
// Port of src/overworld/gameState.ts. Saves use the same JSON shape as the browser build.
#pragma once

#include <optional>
#include <utility>
#include <string>
#include <vector>

#include "ashveil/creature.h"

namespace ashveil {

constexpr int SAVE_VERSION = 2;

struct Position {
  Id map;
  double x = 0, y = 0;          // tile units in the prototype; Unreal may store its own transform
  std::string facing = "down";  // up | down | left | right
  std::optional<double> heading;
};
struct Respawn { Id map; double x = 0, y = 0; };

struct GameStateData {
  int version = SAVE_VERSION;
  OrderedMap<bool> switches;
  OrderedMap<long long> variables;
  OrderedMap<long long> reputation;
  std::vector<std::string> fastTravel;
  int chapter = 1;
  OrderedMap<std::string> puzzles;
  std::vector<Creature> party;
  std::vector<Creature> box;
  OrderedMap<long long> bag;
  long long money = 0;
  Position position;
  std::optional<Respawn> respawn;
  double playTimeSec = 0;
  long long rngSeed = 12345;
  std::optional<std::vector<Id>> caught;  // species the player has had, besides those with them now; missing in older saves
  std::optional<std::string> playerName;  // summary screen; optional so older saves load
  std::optional<long long> trainerId;
  std::optional<Id> partner;  // the trainer who travels with the player just now (script command "partner")
};

class GameState {
 public:
  GameStateData d;

  GameState() = default;
  explicit GameState(GameStateData data) : d(std::move(data)) {}
  /** Rules that need game data (faction limits and tiers) read it from here. Not saved. */
  GameState& bind(const GameData& data) { data_ = &data; return *this; }
  const GameData* boundData() const { return data_; }

  static GameState fresh(const GameData& data, long long seed = 12345);

  bool getSwitch(const std::string& k) const { auto p = d.switches.ptr(k); return p && *p; }
  void setSwitch(const std::string& k, bool v) { d.switches.set(k, v); }
  long long getVar(const std::string& k) const { auto p = d.variables.ptr(k); return p ? *p : 0; }
  void setVar(const std::string& k, long long v) { d.variables.set(k, v); }
  void addVar(const std::string& k, long long v) { d.variables.set(k, getVar(k) + v); }
  long long getRep(const std::string& f) const { auto p = d.reputation.ptr(f); return p ? *p : 0; }
  /** Changes reputation, clamped to the faction's range; an opposed faction moves the other way by `ratio` (toward zero). */
  void addRep(const std::string& f, long long v);
  /** The faction's current tier object from progression.json, or nullptr. */
  const json* repTier(const std::string& f) const;
  void unlockFastTravel(const std::string& node) { if (!contains(d.fastTravel, node)) d.fastTravel.push_back(node); }
  bool hasFastTravel(const std::string& node) const { return contains(d.fastTravel, node); }
  void addItem(const Id& id, long long qty = 1) { auto p = d.bag.ptr(id); d.bag.set(id, (p ? *p : 0) + qty); }
  bool removeItem(const Id& id, long long qty = 1);
  /** What a shop sells now: each tier whose unlockIf holds, in order, without repeats (progression.json shops). */
  std::vector<Id> shopStock(const GameData& data, const Id& shopId) const;
  /** Buys or sells `qty`; returns the refusal, or "" when done. Selling pays half the price, rounded down. */
  std::string buy(const GameData& data, const Id& id, long long qty);
  std::string sell(const GameData& data, const Id& id, long long qty);
  static long long sellPrice(const GameData& data, const Id& id);
  std::optional<std::string> getPuzzle(const std::string& k) const { auto p = d.puzzles.ptr(k); return p ? std::optional<std::string>(*p) : std::nullopt; }
  void setPuzzle(const std::string& k, const std::string& s) { d.puzzles.set(k, s); }
  /** Adds to the party (max 6) or the box. */
  void addCreature(Creature c) {
    if (!c.met) c.met = Creature::Met{d.position.map, c.level};  // where and at what level it joined
    noteCaught(c.speciesId);
    (d.party.size() < 6 ? d.party : d.box).push_back(std::move(c));
  }
  /** Remembers that the player has had one of these, whatever becomes of it (evolution). */
  void noteCaught(const Id& id) { if (!d.caught) d.caught.emplace(); if (!contains(*d.caught, id)) d.caught->push_back(id); }
  /** Dex numbers of every species the player has had. */
  std::vector<Id> caughtDex(const GameData& data) const;
  /** Party to box. Returns the refusal message, or "" when done. */
  std::string deposit(int partyIndex) {
    if (partyIndex < 0 || partyIndex >= static_cast<int>(d.party.size())) return "There's nothing there.";
    bool other = false;
    for (int i = 0; i < static_cast<int>(d.party.size()); ++i) if (i != partyIndex && d.party[i].hp > 0) other = true;
    if (!other) return "That's your last creature able to fight!";
    d.box.push_back(d.party[partyIndex]);
    d.party.erase(d.party.begin() + partyIndex);
    return "";
  }
  /** Box to party. Returns the refusal message, or "" when done. */
  std::string withdraw(int boxIndex) {
    if (boxIndex < 0 || boxIndex >= static_cast<int>(d.box.size())) return "There's nothing there.";
    if (d.party.size() >= 6) return "Your party is full!";
    d.party.push_back(d.box[boxIndex]);
    d.box.erase(d.box.begin() + boxIndex);
    return "";
  }
  /** Trade places between a party creature and a boxed one. Returns the refusal message, or "". */
  std::string swapWithBox(int partyIndex, int boxIndex) {
    if (partyIndex < 0 || partyIndex >= static_cast<int>(d.party.size()) || boxIndex < 0 || boxIndex >= static_cast<int>(d.box.size())) return "There's nothing there.";
    if (d.box[boxIndex].hp <= 0) {
      bool other = false;
      for (int i = 0; i < static_cast<int>(d.party.size()); ++i) if (i != partyIndex && d.party[i].hp > 0) other = true;
      if (!other) return "That's your last creature able to fight!";
    }
    std::swap(d.party[partyIndex], d.box[boxIndex]);
    return "";
  }

  /** What a lost battle costs: progression.lossFee of the money, half of it if the data doesn't say. Returns the sum. */
  long long payLoss(const GameData& data);
  /** The level a creature that fell behind can be brought to (catchUp in training.h): two below the strongest, whatever the cap allows. */
  int catchUpLevel(const GameData& data) const;

  /** Current chapter's level cap (uncapped and unknown chapters mean 100). */
  int levelCap(const GameData& data) const;
  /** Moves to `chapter` if its unlock switch (if any) is set. Returns whether it changed. */
  bool setChapter(const GameData& data, int chapter);
  /** Evaluates a Condition object from the data files. */
  bool checkCondition(const json& cond) const;

  json toJson() const;
  static GameState fromJson(const json& j);

 private:
  const GameData* data_ = nullptr;
  const json* faction(const std::string& id) const;
};

/** One quest's progress, worked out from the state alone (mirrors src/overworld/quests.ts). */
struct QuestStatus {
  Id id;
  std::string state;        // "hidden", "active" or "complete"
  int next = -1;            // first step not done, -1 when complete
  std::vector<bool> done;   // per step
};
/** Every quest in data order. A quest is active once startIf holds or any step is done. */
std::vector<QuestStatus> questStatuses(const GameData& data, const GameState& state);

}  // namespace ashveil
