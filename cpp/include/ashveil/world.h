// Story scripts, saves, evolution and the overworld rules that don't depend on how the world is
// drawn or moved through: encounters, triggers, warps, puzzles, NPC visibility and waystones.
// Ports of src/overworld/script.ts, save.ts, src/core/evolution.ts and the non-movement parts of
// src/overworld/overworld.ts. Movement, collision and "what is the player touching" belong to the
// host engine (Unreal), which reports those facts to the functions here.
#pragma once

#include <optional>
#include <set>
#include <string>
#include <vector>

#include "ashveil/battle.h"
#include "ashveil/game_state.h"

namespace ashveil {

// ======================================================================= scripts
/** What a script needs from the game's UI. The runner pauses on each of these. */
struct ScriptRequest {
  enum Kind { Say, Choice, Battle, BossBattle, Warp, Shop, Service, Sheet, Effect } kind = Say;
  std::string text;
  std::optional<std::string> speaker;
  std::vector<std::string> options;  // Choice
  Id trainerId;                       // Battle, Sheet (show this trainer's team; resume with 0)
  std::optional<Id> secondId;         // Battle: a trainer who fights beside the first (a double battle)
  std::optional<Id> partnerId;        // Battle, BossBattle: a trainer who fights beside the player (a double battle)
  Id bossId;                          // BossBattle
  Id map;                             // Warp
  double x = 0, y = 0;                // Warp (tile coordinates in the data)
  std::string effect;                 // Effect: "shake", "flash", "dark" (until "light"); resume with 0 when it has been shown
  Id shopId;                          // Shop (progression.json shops); resume with 0 when it closes
  std::string service;                // Service: remember, catchUp or train (training.h); resume with 0 when the player is done
  bool inherited = false;             // Service remember: moves that the line hands down too
};

/**
 * Runs an event script (a JSON list of commands) step by step:
 *   start()             runs until the first request, or to the end
 *   resume(input)       Say/Warp: any input. Choice: the option index. Battle/BossBattle: 1 = won, 0 = lost.
 * A lost battle aborts the script. `request()` is the pending request while `waiting()` is true.
 */
class ScriptRunner {
 public:
  enum class Status { Waiting, Done, Aborted };
  ScriptRunner(const json& commands, GameState& state, const GameData& data);
  Status start();
  Status resume(int input = 0);
  bool waiting() const { return status_ == Status::Waiting; }
  Status status() const { return status_; }
  const ScriptRequest& request() const { return request_; }

 private:
  struct Frame { const json* cmds; size_t pc; };
  Status run();
  Status tell(const json& command, std::string text);
  GameState& state_;
  const GameData& data_;
  std::vector<Frame> stack_;
  const json* pending_ = nullptr;
  std::vector<const json*> open_; // the options on offer in the choice being asked
  ScriptRequest request_;
  Status status_ = Status::Waiting;
};

/** What the player brings into battle besides the team: what key items in the bag allow (Terastallizing, Crests that needn't be held,
 *  snagging, likelier critical captures) and the species caught so far. */
void applyBag(const GameData& d, const GameState& s, BattleOptions& o);

// ======================================================================= saves
/** Same envelope and checksum as the browser build, so saves move between the two. */
std::string serializeSave(const GameState& state, const std::string& savedAtIso = "");
/** Throws std::runtime_error with a readable message on a bad, corrupted or too-new save. */
GameState deserializeSave(const std::string& text);
/** FNV-1a over the UTF-16 code units of a UTF-8 string (matches the JavaScript checksum). */
std::string saveChecksum(const std::string& utf8);

// ======================================================================= evolution
struct EvoTrigger {
  enum Kind { LevelUp, Item } kind = LevelUp;
  OrderedMap<bool> switches;  // LevelUp: switches that are on (flag evolutions)
  Id item;                    // Item
};
/** The first matching evolution entry for this trigger, or nullptr. */
const json* findEvolution(const GameData& d, const Creature& c, const EvoTrigger& t);
/** Evolves in place; keeps damage taken and the ability slot; returns moves learned. */
/** A move that would be a fifth goes into `offered` (if given) for the player to decide. */
std::vector<Id> evolve(const GameData& d, Creature& c, const json& evo, std::vector<Id>* offered = nullptr);
struct EvoResult { Id from, to; std::vector<Id> learned; std::vector<Id> offered; };
std::optional<EvoResult> tryEvolve(const GameData& d, Creature& c, const EvoTrigger& t);

// ======================================================================= overworld rules
/** Distance in tiles walked through grass between encounter rolls. */
constexpr double ENCOUNTER_DISTANCE = 1;

/** Rolls the map's encounter table. Null when the roll misses or nobody in the party can fight. */
std::optional<Creature> rollEncounter(const GameData& d, const GameState& s, const Id& mapId, Rng& rng);
/** One of the wild creatures that live on the map: a second one comes along when somebody travels with the player (GameStateData::partner). */
std::optional<Creature> pickWild(const GameData& d, const Id& mapId, Rng& rng);

/** Counts distance walked in grass and rolls an encounter every ENCOUNTER_DISTANCE tiles. */
class EncounterMeter {
 public:
  std::optional<Creature> addDistance(const GameData& d, const GameState& s, const Id& mapId, double moved, bool onGrass, Rng& rng);
  void reset() { distance_ = 0; }
 private:
  double distance_ = 0;
};

/**
 * Trigger zones (map "triggers"). The host engine reports which zones the player is inside each
 * time they move; this decides which one fires, honouring "enter" vs "run", `once` and `requires`.
 */
class TriggerTracker {
 public:
  /** Returns the trigger that fires, or nullptr. `insideIds` are the zones the player overlaps now. */
  const json* update(GameState& s, const json& map, const std::vector<std::string>& insideIds, bool running);
  /** After a warp: zones you arrive inside don't count as entered. */
  void arrive(const json& map, const std::vector<std::string>& insideIds);
 private:
  std::set<std::string> inside_, ranIn_;
};

/** The warp's `requires` condition passes (or it has none). */
bool warpAllowed(const GameState& s, const json& warp);
/** Sets any of the map's puzzles that have no saved state to their initial state. */
void initPuzzles(GameState& s, const json& map);
/** NPCs on the map whose `visibleIf` passes. */
std::vector<const json*> visibleNpcs(const GameState& s, const json& map);

struct FastTravelTarget { std::string node; Id map; int x = 0; int y = 0; std::string name; };
struct WaystoneResult {
  enum Kind { Blocked, NoCarrier, Ready } kind = Blocked;
  std::string node;
  std::string text;          // Blocked
  bool newlyAttuned = false;
  std::vector<FastTravelTarget> targets;  // Ready
};
const json* waystoneDef(const GameData& d, const std::string& node);
bool waystoneBlocked(const GameData& d, const GameState& s, const std::string& node);
/** A party member belongs to the waystone line (alternate forms count through baseSpecies). */
bool hasWaystoneCarrier(const GameData& d, const GameState& s);
/** Touching a waystone attunes it (unless blocked); travelling needs a carrier from the waystone line. */
WaystoneResult useWaystone(const GameData& d, GameState& s, const std::string& node);
/** Unlocked nodes the player can travel to now. */
std::vector<FastTravelTarget> fastTravelTargets(const GameData& d, const GameState& s);

}  // namespace ashveil
