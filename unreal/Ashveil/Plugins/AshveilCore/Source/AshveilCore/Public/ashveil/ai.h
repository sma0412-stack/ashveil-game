// Trainer AI. Tier 0: random legal move. Tier 1: highest expected damage.
// Tier 2: tier 1 plus KO awareness, priority when slower, field/setup moves on turn 1,
// mega/Z usage, and switching out of hopeless matchups. Port of src/battle/ai.ts.
#pragma once

#include <vector>

#include "ashveil/battle.h"

namespace ashveil {

/** tier: how well the side's first trainer plays; a second one goes by its own. only: just that trainer's creatures (0 or 1; -1: all). */
std::vector<Action> chooseActions(Battle& b, int side, int tier, int only = -1, class Thoughts* begun = nullptr);

/**
 * What the experts on a side (aiTier 3) work out for the coming turn. It takes them from a tenth of a second to about one, so start it when the
 * player begins to choose, give it a few milliseconds every frame, and hand it to chooseActions. Without it chooseActions does it all at once.
 * It must be gone before the battle is, and before the next turn's is made.
 */
class Thoughts {
 public:
  Thoughts(Battle& b, int side, int tier);
  ~Thoughts();
  Thoughts(const Thoughts&) = delete;
  Thoughts& operator=(const Thoughts&) = delete;
  /** Works on it for about this long; true once there is nothing left to do. */
  bool work(double milliseconds);
 private:
  friend std::vector<Action> chooseActions(Battle& b, int side, int tier, int only, Thoughts* begun);
  struct State;
  Battle& b_;
  std::unique_ptr<State> s_;
};

}  // namespace ashveil
