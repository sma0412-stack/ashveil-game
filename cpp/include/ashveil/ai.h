// Trainer AI. Tier 0: random legal move. Tier 1: highest expected damage.
// Tier 2: tier 1 plus KO awareness, priority when slower, field/setup moves on turn 1,
// mega/Z usage, and switching out of hopeless matchups. Port of src/battle/ai.ts.
#pragma once

#include <vector>

#include "ashveil/battle.h"

namespace ashveil {

std::vector<Action> chooseActions(Battle& b, int side, int tier);

}  // namespace ashveil
