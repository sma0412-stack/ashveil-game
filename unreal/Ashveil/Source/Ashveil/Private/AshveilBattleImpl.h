// The plain C++ side of a battle session. Private to the module.
#pragma once

#include <map>
#include <memory>
#include <string>
#include <vector>

#include "AshveilCoreBridge.h"

struct FAshveilBattleImpl
{
	/** Foe creatures are owned here; the player's are the saved party's own entries. */
	std::vector<ashveil::Creature> Foes;
	std::unique_ptr<ashveil::Battle> Battle;
	const ashveil::json* Trainer = nullptr;
	int AiTier = 1;
	bool bWild = false;
	/** The game being played, whose bag the items come from. */
	std::shared_ptr<ashveil::GameState> State;
	/** Player actions chosen this turn, by active slot. */
	std::vector<std::optional<ashveil::Action>> Chosen;
	size_t LogSeen = 0;
	/** Levels before the battle, by uid, to know who may evolve afterwards. */
	std::map<std::string, int> LevelsBefore;
};
