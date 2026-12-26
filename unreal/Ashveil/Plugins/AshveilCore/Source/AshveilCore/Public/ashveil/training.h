// What creatures can do between battles to get ready for the next one: remember moves, learn from tablets, catch up with the others,
// train, change their ability. Port of src/core/training.ts.
#pragma once

#include <optional>
#include <string>
#include <vector>

#include "ashveil/creature.h"

namespace ashveil {

/** Somebody who catches up stays this many levels below the strongest. */
constexpr int CATCH_UP_GAP = 2;

struct TeachableMove { Id move; std::string method; };  // method: machine, egg or tutor
/** Moves the species can be taught outside levelling. Forms without their own list use their base species'. */
std::vector<TeachableMove> teachableMoves(const GameData& d, const Id& speciesId);

/** The moves a creature can be reminded of: level-up moves up to its level, and with `inherited` those its line hands down. */
std::vector<Id> rememberable(const GameData& d, const Creature& c, bool inherited = false);
/** Why a tablet can't teach this creature its move, or "" if it can. */
std::string tabletFails(const GameData& d, const Creature& c, const Id& move);
/** Teaches a move, in place of the one at `forget` when there are four already. False if that isn't possible. */
bool learnMove(const GameData& d, Creature& c, const Id& move, int forget = -1);
/** Brings a creature up to a level, never down and never above the cap. */
ExpResult catchUp(const GameData& d, Creature& c, int level, int levelCap);
/** Sets the effort values of one stat (0-5: hp, atk, def, spa, spd, spe), in steps of four and within the caps. Returns what it has then. */
int train(const GameData& d, Creature& c, int stat, int value);
/** What an ability item makes of a creature's ability, or nothing if it does nothing for it. */
std::optional<Id> newAbility(const GameData& d, const Creature& c, const json& item);
/** A wild creature has one of its species' ordinary abilities, once in a while the hidden one (progression.wildHiddenAbility). */
Id wildAbility(const GameData& d, const Id& speciesId, Rng& rng);

}  // namespace ashveil
