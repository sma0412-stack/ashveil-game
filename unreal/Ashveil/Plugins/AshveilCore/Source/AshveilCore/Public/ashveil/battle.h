// A battle, as the rest of the core and Unreal use it. The rules themselves are in src/generated, which
// tools/generate-cpp.mjs writes from the TypeScript engine (src/battle); this class passes calls on to them and keeps
// plain copies of the state for whoever draws the battle, up to date after every call.
#pragma once

#include <array>
#include <functional>
#include <map>
#include <memory>
#include <optional>
#include <string>
#include <vector>

#include "ashveil/creature.h"
#include "ashveil/data.h"
#include "ashveil/rng.h"

namespace ashveil {

struct SlotRef { int side = 0; int slot = 0; };

struct Action {
  enum Kind { Move, Switch, Item, Capture, Run, Call } kind = Move;
  int slot = 0;
  int moveIndex = 0;
  std::optional<SlotRef> target;
  bool mega = false;
  bool z = false;
  bool tera = false;
  int partyIndex = 0;
  Id itemId;
  /** For a move with a selfSwitch effect: the party index to bring in (-1 = first healthy one). */
  int pivotTo = -1;
  static Action move(int slot, int moveIndex, std::optional<SlotRef> target = std::nullopt, bool mega = false, bool z = false, bool tera = false) {
    Action a; a.kind = Move; a.slot = slot; a.moveIndex = moveIndex; a.target = target; a.mega = mega; a.z = z; a.tera = tera; return a;
  }
  static Action switchTo(int slot, int partyIndex) { Action a; a.kind = Switch; a.slot = slot; a.partyIndex = partyIndex; return a; }
  /** partyIndex: whom it is for; moveIndex: which of its moves (Ether; -1: none was picked). */
  static Action useItem(int slot, Id itemId, int partyIndex, int moveIndex = -1) { Action a; a.kind = Item; a.slot = slot; a.itemId = std::move(itemId); a.partyIndex = partyIndex; a.moveIndex = moveIndex; return a; }
  /** A ball takes up the whole side's turn. target: at whom, if there is a choice. */
  static Action capture(int slot, Id itemId, std::optional<SlotRef> target = std::nullopt) { Action a; a.kind = Capture; a.slot = slot; a.itemId = std::move(itemId); a.target = target; return a; }
  static Action run(int slot) { Action a; a.kind = Run; a.slot = slot; return a; }
  /** Calling out to the creature in the slot: ends Hyper Mode, wakes a sleeper, or else sharpens its aim. In trainer battles it stands in for running. */
  static Action call(int slot) { Action a; a.kind = Call; a.slot = slot; return a; }
};

struct BattleOptions {
  std::string format = "singles";
  Rng* rng = nullptr;
  bool wild = false;
  const json* foeTrainer = nullptr;
  std::optional<int> levelCap;
  /** Boss definitions for the foe party by index (wild bosses); empty = none given. */
  std::vector<const json*> foeBosses;
  std::optional<Id> startTerrain;
  std::optional<Id> startWeather;
  /** Party members that did not battle get half the exp (the later games' Exp. Share). */
  bool expShare = false;
  /** Which sides may Terastallize this battle. */
  std::array<bool, 2> teraAllowed{false, false};
  /** The AI Terastallizes any creature it can (test and conformance runs). */
  bool aiTerastallizesAll = false;
  /** The player says who comes in when one of theirs leaves in the middle of a turn (U-turn, Eject Button): the turn stops,
   *  pendingReplacements(0) names the slot, and replace() goes on with the turn. Otherwise the first one able to fight comes in. */
  bool asksWhoComesIn = false;
  /** Crests that work for each side without being held (key items in the bag). */
  std::array<std::vector<Id>, 2> crests;
  /** Items the foe's side can use, besides its trainer's own. */
  std::vector<Id> foeItems;
  /** A second trainer on a side of a double battle: from this index on, the creatures in that side's party are its own, and the second
   *  place on the field is theirs. Beside the player it acts by itself: chooseActions(battle, 0, 0, 1) gives what it does. */
  struct Partner { const json* trainer = nullptr; int from = 0; };
  Partner partner, foePartner;
  /** The creatures behind the "helpers" of a boss, by its index in the foe party: each that comes is a copy of one of these. */
  std::vector<std::vector<Creature>> helpers;
  /** Battle style "shift": in a single battle the player may switch before the other trainer's next creature comes in (`offer`, `shift`). */
  bool offersShift = false;
  /** For balls: the species (dex numbers) the player has caught so far, what kind of place this is ("dark", "water", "fishing"), whether
   *  trainers' Shadow creatures can be taken, and how many times as likely critical captures are. applyBag fills in all but the place. */
  std::vector<Id> caught;
  std::vector<std::string> places;
  bool snags = false;
  double criticalCapture = 1;
};

/** A creature in battle, as it was after the last call. Changing it changes nothing in the battle. */
class BattleCreature {
 public:
  /** The party creature it stands for; its HP, status, PP and so on are written back after every call. */
  Creature* ref = nullptr;
  int side = 0;
  int partyIndex = 0;
  /** 0: the side's first trainer's (the player's own), 1: its partner's. */
  int team = 0;
  /** It came to a boss's aid: such creatures are added to the end of the foe's party. */
  bool helper = false;
  bool isActive = false;
  Id formId;
  Id ability;
  std::optional<Id> item;
  int shields = 0;     // boss shields left
  int shieldMax = 0;
  std::map<std::string, int> boosts;
  struct Volatiles {
    std::map<std::string, int> turns;  // id -> turns left (-1: until it leaves)
    bool has(const std::string& id) const { return turns.count(id) > 0; }
  } volatiles;
  /** The move it is locked into (a two-turn move, a rampage). */
  std::optional<Id> locked;
  const std::string& name() const { return name_; }
  int maxHp() const { return maxHp_; }
  bool fainted() const { return !ref || ref->hp <= 0; }
  const std::vector<std::string>& types() const { return types_; }

 private:
  friend class Battle;
  std::string name_, synced_;
  int maxHp_ = 1;
  std::vector<std::string> types_;
};

class Battle {
 public:
  Battle(const GameData& d, std::vector<Creature*> party0, std::vector<Creature*> party1, BattleOptions opts);
  ~Battle();
  Battle(const Battle&) = delete;
  Battle& operator=(const Battle&) = delete;

  const GameData& data;
  const BattleOptions opts;

  struct Side {
    std::vector<std::unique_ptr<BattleCreature>> party;
    std::vector<BattleCreature*> active;  // by slot; null when empty
  };
  struct Condition { Id id; int turns = 0; };
  struct MoveOffer { Creature* creature; Id move; };

  Side sides[2];
  /** The opponent is about to send this one in (by its index in the foe party) and the player may switch first: answer with shift(). */
  struct Offer { int slot = 0; int partyIndex = 0; std::string name; };
  std::optional<Offer> offer;
  std::string format;
  int turn = 0;
  bool ended = false;
  bool fled = false;
  std::optional<int> winner;
  /** What the player has caught in this battle: creatures of the foe's party, to be added to the player's own. */
  std::vector<Creature*> caught;
  /** While the observer is told about a ball that was thrown: at which creature, how often it shakes (4: it stays shut), and whether it
   *  was a critical capture (a single shake decides). */
  struct Throw { Id itemId; const BattleCreature* at = nullptr; int shakes = 0; bool critical = false; };
  std::optional<Throw> thrown;
  std::optional<Condition> weather, terrain;
  std::vector<std::string> log;
  /** Moves a creature reached while already knowing four; the game asks the player after the battle. */
  std::vector<MoveOffer> moveOffers;
  /** Coins lying about (Pay Day), for the player to pick up unless the battle was lost, and what all money from this battle is multiplied
   *  by (Amulet Coin, Happy Hour). */
  int moneyScattered = 0;
  double prizeMultiplier = 1;
  /** Called with every log line as it is written, while the state here is exactly as that line describes. */
  std::function<void(const std::string&)> observer;

  /** Sends out the leads. Call once before the first turn. */
  void start();
  void runTurn(const std::vector<Action>& actions0, const std::vector<Action>& actions1);
  /** Slots of this side that need a replacement for a fainted creature (of the player's side: only the player's own, a partner sees to its). */
  std::vector<int> pendingReplacements(int side);
  /** Party indexes that can be sent in, of the side's first trainer or the second (team 1). */
  std::vector<int> benchFor(int side, int team = 0);
  void replace(int side, int slot, int partyIndex);
  /** The answer to `offer`: whom to switch to, or -1 to stay. */
  void answerShift(int partyIndex = -1);
  /** Against wild creatures the player may run instead of sending somebody out for the one that went down at `slot`, once for each.
   *  If it fails, somebody has to come in (replace). */
  bool canRunInstead(int slot);
  void runInstead(int slot);
  /** Why an item (or a ball) would be of no use now, as a line to show, or "" if it does something: ask before it is taken out of the bag.
   *  user: whose turn it would take; partyIndex and moveIndex: whom it is for; at: where a ball is thrown. */
  std::string itemFails(const BattleCreature& user, const Id& itemId, int partyIndex, int moveIndex = -1, std::optional<SlotRef> at = std::nullopt);
  /** Items the player chose that were not used up after all, to go back into the bag. Each is given out once: ask after every turn. */
  std::vector<Id> takeUnused();
  /** What creatures of the player's found (Pickup, Honey Gather), for each to hold: ask once, after a battle that wasn't lost. */
  struct Find { Creature* creature; Id item; };
  std::vector<Find> afterBattleFinds();
  bool canSwitchOut(const BattleCreature& c);
  /** Whether it could Mega Evolve or Terastallize as it uses a move this turn. */
  bool canMega(const BattleCreature& c);
  bool canTera(const BattleCreature& c);
  /** The Z-Move behind each move number, for Action::move with z = true: its id, name and target, all empty where there is none. A
   *  crystal with moves of its own gives its own list. Nothing at all when the creature can't use one now. */
  struct ZMove { Id id; std::string name, target; };
  std::vector<ZMove> zMoves(const BattleCreature& c);
  void msg(const std::string& line);

 private:
  friend class Thoughts;
  friend std::vector<Action> chooseActions(Battle& b, int side, int tier, int only, class Thoughts* begun);
  struct State;
  void readParties();
  void writeState();
  Creature* ownerOf(const void* ref) const;
  std::unique_ptr<State> s_;
};

/** Medicine and scents used outside battle: the lines about it, or nothing if it would do nothing (the creature is as before then).
 *  moveIndex: which of its moves is to get PP back. */
std::optional<std::vector<std::string>> treat(const GameData& d, const Id& itemId, Creature& c, const std::string& name, int moveIndex = -1);

}  // namespace ashveil
