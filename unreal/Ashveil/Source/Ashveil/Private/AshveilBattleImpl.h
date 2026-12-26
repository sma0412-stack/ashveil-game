// The plain C++ side of a battle session. Private to the module.
#pragma once

#include <map>
#include <memory>
#include <string>
#include <vector>

#include "AshveilCoreBridge.h"

struct FAshveilBattleImpl
{
	/** Foe creatures are owned here, like those of whoever fights beside the player; the player's are the saved party's own entries. */
	std::vector<ashveil::Creature> Foes, Allies;
	std::unique_ptr<ashveil::Battle> Battle;
	const ashveil::json* Trainer = nullptr;
	/** Another trainer beside the first, one beside the player, and the boss of a boss battle. */
	const ashveil::json* Second = nullptr;
	const ashveil::json* Partner = nullptr;
	const ashveil::json* Boss = nullptr;
	int AiTier = 1;
	/** What an expert opponent has worked out for the coming turn. */
	std::unique_ptr<ashveil::Thoughts> Thoughts;
	bool bWild = false;
	/** The game being played, whose bag the items come from. */
	std::shared_ptr<ashveil::GameState> State;
	/** Player actions chosen this turn, by active slot. */
	std::vector<std::optional<ashveil::Action>> Chosen;
	size_t LogSeen = 0;
	/** Levels before the battle, by uid, to know who may evolve afterwards. */
	std::map<std::string, int> LevelsBefore;
};
