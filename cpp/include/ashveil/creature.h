// A creature as it exists outside battle (party, box, save file). Plain data so it serialises.
#pragma once

#include <optional>
#include <string>
#include <vector>

#include "ashveil/data.h"
#include "ashveil/rng.h"

namespace ashveil {

struct MoveSlot { Id id; int pp = 0; int maxPp = 0; };

struct Creature {
  std::string uid;
  Id speciesId;
  std::optional<std::string> nickname;
  int level = 1;
  long long exp = 0;
  std::string gender = "N";  // M, F or N
  Id nature;
  Id ability;
  std::optional<Id> item;
  Stats evs;
  Stats ivs;
  std::vector<MoveSlot> moves;
  int hp = 0;
  std::optional<std::string> status;  // brn par psn tox slp frz
  std::optional<int> sleepTurns;      // turns left asleep; kept so sleep carries between battles
  std::optional<bool> shiny;
  std::optional<bool> shadow;         // a Shadow creature: the Shadow type alone, no nature, no exp, no evolution
  std::optional<bool> hyper;          // its Hyper Mode has outlasted the battle it began in
  std::optional<OrderedMap<std::string>> moveTypes;  // move id -> type override
  std::optional<std::string> teraType;  // the type it becomes when it Terastallizes; missing = species' first type
  std::optional<int> friendship;      // 0-255; read through friendshipOf()
  std::optional<Id> ball;             // what it was caught with
  struct Trainer { std::string name; long long id = 0; };
  struct Met { Id map; int level = 1; };
  std::optional<Trainer> ot;          // original trainer; missing means the player's own
  std::optional<Met> met;             // where and at what level it joined (summary screen)
  std::optional<Id> mintNature;       // a mint's nature: sets the stat changes; `nature` stays its own
};

constexpr int BASE_FRIENDSHIP = 70;
constexpr int FRIENDSHIP_PER_LEVEL = 5;
inline int friendshipOf(const Creature& c) { return c.friendship.value_or(BASE_FRIENDSHIP); }
/** Friendship won or lost. Some balls make their creature fonder every time it gains some (Luxury Ball). */
void changeFriendship(const GameData& d, Creature& c, int by);
inline long long expForLevel(int level) { return static_cast<long long>(level) * level * level; }  // medium-fast curve

/** Standard stat formula. `speciesId` may be a form id (mega, stance) to compute that form's stats. */
Stats calcStats(const GameData& d, const Creature& c, const Id& speciesId);
inline Stats calcStats(const GameData& d, const Creature& c) { return calcStats(d, c, c.speciesId); }
inline int maxHp(const GameData& d, const Creature& c) { return calcStats(d, c).v[HP]; }

/** Latest four moves learnable at or below `level`. */
std::vector<Id> defaultMoves(const GameData& d, const Id& speciesId, int level);

struct CreateOptions {
  Id speciesId;
  int level = 1;
  std::optional<std::vector<Id>> moves;
  std::optional<Id> ability;
  std::optional<Id> nature;
  std::optional<Id> item;
  std::optional<std::string> gender;
  json evs;  // partial stats object, or null
  json ivs;
  std::optional<std::string> nickname;
};
Creature createCreature(const GameData& d, const CreateOptions& o, Rng& rng);
/** Builds a creature from a trainers.json / bosses.json party entry. */
Creature creatureFromTrainerMon(const GameData& d, const json& mon, Rng& rng);

std::string displayName(const GameData& d, const Creature& c);
void healCreature(const GameData& d, Creature& c);

struct ExpResult { int levelsGained = 0; std::vector<Id> learned; std::vector<Id> offered; };
/** Gives experience, stopping at the level cap. Learns level-up moves (a full moveset replaces slot 0). */
ExpResult gainExp(const GameData& d, Creature& c, long long amount, int levelCap);

/** Effort value caps (Gen 6 onward): 252 in one stat, 510 in all. */
constexpr int EV_STAT_MAX = 252, EV_TOTAL_MAX = 510;
/** The effort values a species gives when defeated; custom forms without their own use their base dex species'. */
Stats evYieldOf(const GameData& d, const Id& speciesId);
/** Adds a defeated foe's effort values, after the holder's item (held.evGain), up to the caps. */
Stats gainEvs(const GameData& d, Creature& c, const Stats& yields);
/** Teaches an offered move in place of the move at `forget` (the player's choice). */
bool replaceMove(const GameData& d, Creature& c, int forget, const Id& moveId);

/** JSON in the same shape the TypeScript engine saves (uid included when non-empty). */
json creatureToJson(const Creature& c);
Creature creatureFromJson(const json& j);

std::string newUid();

}  // namespace ashveil
