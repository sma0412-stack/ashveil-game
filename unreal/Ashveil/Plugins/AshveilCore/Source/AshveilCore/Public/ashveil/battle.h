// Turn-based battle engine (singles and doubles). A line-for-line port of src/battle/battle.ts:
// given the same data, parties, options, actions and RNG seed it produces the same log.
#pragma once

#include <memory>
#include <map>
#include <optional>
#include <set>
#include <string>
#include <vector>

#include "ashveil/creature.h"

namespace ashveil {

struct SlotRef { int side = 0; int slot = 0; };

struct Action {
  enum Kind { Move, Switch, Item, Capture, Run } kind = Move;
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
  static Action useItem(int slot, Id itemId, int partyIndex) { Action a; a.kind = Item; a.slot = slot; a.itemId = std::move(itemId); a.partyIndex = partyIndex; return a; }
  static Action capture(int slot, Id itemId) { Action a; a.kind = Capture; a.slot = slot; a.itemId = std::move(itemId); return a; }
  static Action run(int slot) { Action a; a.kind = Run; a.slot = slot; return a; }
};

/** Stat stages, in the order atk, def, spa, spd, spe, acc, eva. */
enum BoostKey { B_ATK = 0, B_DEF, B_SPA, B_SPD, B_SPE, B_ACC, B_EVA };
extern const char* const BOOST_NAMES[7];
int boostIndex(const std::string& name);

class Battle;

/** In-battle wrapper around a party creature. HP, status and PP are written through to `ref`. */
class BattleCreature {
 public:
  BattleCreature(const GameData& d, Creature* ref, int side, int partyIndex);

  Id formId;
  Id ability;
  /** The ability it returns to when it leaves the field (abilities copied or swapped in battle do not stick). */
  Id baseAbility;
  std::optional<Id> item;
  Stats stats;
  std::array<int, 7> boosts{};
  OrderedMap<int> volatiles;  // name -> turns left (-1 = until switch)
  int contactStacks = 0;
  bool thresholdFired = false;
  bool megaEvolved = false;
  /** Abilities whose firstTime switch-in stats it has already had this battle. */
  std::set<Id> firstTimeDone;
  /** Abilities whose oncePerEntry switch-in effects it has already had since it came in. */
  std::set<Id> entryDone;
  /** The form it goes back to on leaving the field: its own species, until something changes it for the rest of the battle
   *  (Mega Evolution, an entry form, Power Construct, a Tera form). Fainting undoes that. */
  Id homeForm;
  const json* boss = nullptr;  // BossDef
  int shields = 0;
  int shieldMax = 0;
  bool bossEntryDone = false;
  std::optional<std::vector<std::string>> typeOverride;
  /** A type on top of its own (Trick-or-Treat, Forest's Curse): one at a time, gone when its types change. */
  std::optional<std::string> addedType;
  bool koBoosted = false;
  BattleCreature* carriedBy = nullptr;  // the creature holding this one in the air (Sky Drop)
  Id carriedMove;
  std::optional<json> gulpCatch;  // Gulp Missile: what the creature is holding in its mouth
  struct TypeGuard { std::string type; double multiplier = 1; };
  std::optional<TypeGuard> typeGuard;  // Shelter: damage from this type is multiplied until switch-out
  BattleCreature* commanding = nullptr;   // Commander: the ally this creature is inside
  BattleCreature* commandedBy = nullptr;  // and the ally inside this creature
  std::optional<Id> repeatGuard;  // a failsIfRepeated volatile still up when this move began (Destiny Bond)  // a once-per-battle onKO boost has been used (Battle Bond)
  Creature* illusionOf = nullptr;  // the party member it is disguised as (Illusion)
  bool altMode = false;            // second of its alternatesMode modes (Hunger Switch)
  bool heroic = false;             // took its heroForm on switching out (Zero to Hero)
  bool heroAnnounced = false;
  bool entryFormAnnounced = false;  // an entry form's message has been shown this battle
  bool weatherTyped = false;  // its types were set by weatherTypes (Forecast)
  int quickDrawTurn = -1;  // the turn Quick Draw last activated
  // Burn Up on a field that rekindles it: the types to go back to at the end of the turn
  struct TypeRestore { std::optional<std::vector<std::string>> types; std::optional<std::string> added; };
  std::optional<TypeRestore> typeRestore;
  /** Raw stats were split or swapped by a move and are recalculated on switching out. */
  bool rawStatsChanged = false;
  /** The Tera type it has taken, for the rest of the battle (cleared if it faints). */
  std::optional<std::string> terastallized;
  /** Stellar: types that have had their one-time boost. */
  std::set<std::string> stellarBoosted;
  std::optional<std::vector<MoveSlot>> originalMoves;
  /** Slots a temporary copy (Mimic) took over, put back when it leaves the field or the battle ends. */
  struct Mimicked { size_t index; MoveSlot slot; bool keepPp = false; };
  std::vector<Mimicked> mimicked;
  std::optional<std::vector<MoveSlot>> savedMoves;
  struct Stored { double damage = 0; BattleCreature* from = nullptr; };
  std::optional<Stored> stored;  // damage stored for a storesDamage move (Bide)  // its own moves while transformed (Transform)
  bool transformed = false;
  Id preTransformForm;
  void restoreMimicked();
  std::optional<Id> lastMoveId;
  std::optional<Id> lockedMove;
  std::optional<Id> moveLock;  // a locksUser move this creature is stuck using
  int toxicCounter = 0;
  bool isActive = false;
  /** Sent out when the battle started (field roles). */
  bool startedActive = false;
  /** Party indexes of player creatures that were on the field with this foe (they earn its exp). */
  std::set<int> facedBy;
  /** Who caused each volatile: Leech Seed heals that slot, binding ends when that creature leaves. */
  struct VolatileSource { BattleCreature* c = nullptr; int side = 0; int slot = -1; std::string move; };
  OrderedMap<VolatileSource> volatileSource;
  /** Volatiles whose critStageIfTypes matched when they started: that doesn't change with its types (Dragon Cheer). */
  std::set<std::string> critTyped;
  double substituteHp = 0;
  /** Protect-style moves used in a row (each repeat works a third as often). */
  int protectStreak = 0;
  std::optional<Id> disabledMove;
  std::optional<Id> encoreMove;
  /** Move actions taken since this creature came in (first-turn-only moves need this to be 1). */
  int moveActions = 0;
  bool movedThisTurn = false;
  /** Creatures that hurt this one with a move this turn, and whether it took any damage this turn. */
  std::set<const BattleCreature*> hitBy;
  bool damagedThisTurn = false;
  /** Times in a row the current move has been used (Metronome item). */
  int consecutiveUses = 0;
  bool proteanUsed = false;
  bool decoyUsed = false;
  /** Booster Energy is powering its boostHighestStat ability until it leaves. */
  bool boosterActive = false;
  std::optional<Id> lastBerry;  // the last berry it ate (Harvest)
  /** Hits in a row with one move (Fury Cutter). */
  struct Streak { Id id; int n; };
  std::optional<Streak> moveStreak;
  /** Times a move has hit it this battle, kept through switching (Rage Fist). */
  int timesHit = 0;
  int loweredTurn = -1;
  int raisedTurn = -1;
  int failedTurn = -1;   // the turn this creature's move last failed (Stomping Tantrum)  // the turn a stat stage last went down (Lash Out)
  /** Moves used since it came in (Last Resort). */
  std::set<Id> movesUsed;
  /** Has eaten a berry this battle (Belch). */
  bool ateBerry = false;
  /** A springsOnHit volatile went off this turn (Shell Trap). */
  bool sprung = false;
  /** Stockpile count and the stat stages it actually gained (Stockpile). */
  int stockpile = 0;
  std::map<std::string, int> stockpileGains;
  std::optional<Id> lastConsumed;  // the last item it used up, berry or not (Recycle)
  int itemUsedTurn = -1;           // the turn lastConsumed was used up (Pickup)
  struct CudChew { Id item; int turns; };
  std::optional<CudChew> cudChew;  // a berry waiting to be eaten again (Cud Chew)  // a decoy ability (Disguise) has taken its hit; lasts the whole battle
  int activeTurns = 0;     // turns that have ended since it came in (Slow Start)
  bool truantLoaf = false;
  /** The last damage a move did to this creature this turn (Counter, Mirror Coat, Metal Burst). */
  struct LastHit { double amount; std::string category; BattleCreature* from; };
  std::optional<LastHit> lastHit;
  /** Locked into a two-turn move (charging, maybe invulnerable) or a rampage; its next action is forced. */
  struct Locked { Id moveId; std::string kind; int turns = 0; std::optional<SlotRef> target; std::string invulnerable; int hits = 0; };
  std::optional<Locked> locked;
  Creature* ref;
  int side;
  int partyIndex;

  int hp() const { return ref->hp; }
  void setHp(double v);
  int maxHp() const { return stats[HP]; }
  const std::optional<std::string>& status() const { return ref->status; }
  void setStatus(std::optional<std::string> s) { ref->status = std::move(s); }
  bool hasStatus(const char* s) const { return ref->status && *ref->status == s; }
  bool fainted() const { return ref->hp <= 0; }
  int sleepTurns() const { return ref->sleepTurns.value_or(0); }
  void setSleepTurns(int v) { ref->sleepTurns = v; }
  std::vector<std::string> types() const;
  /** Its types now, without an added one. */
  std::vector<std::string> bareTypes() const;
  /** Its types without Terastallization and without an added one. */
  const std::vector<std::string>& ownTypes() const { return typeOverride ? *typeOverride : data_->getSpecies(formId).types; }
  std::vector<std::string> withAdded(std::vector<std::string> t) const { if (addedType && !contains(t, *addedType)) t.push_back(*addedType); return t; }
  /** Replaces its types (nullopt: back to its species' own). An added type goes with the old ones. */
  void setTypes(std::optional<std::vector<std::string>> t) { typeOverride = std::move(t); addedType.reset(); }
  /** Its types before Terastallizing (still count for STAB afterwards). */
  std::vector<std::string> baseTypes() const { return withAdded(ownTypes()); }
  std::string teraType() const;
  std::string name() const;
  /** Its ability's hooks, as the active field changes them. */
  const json& hooks() const;
  /** Set by the battle so field ability overrides apply. */
  const Battle* battle_ = nullptr;
  const SpeciesDef& species() const { return data_->getSpecies(formId); }
  int baseExp() const { return species().baseExp.value_or(60); }
  Id rootId() const { return rootSpecies(*data_, ref->speciesId); }
  /** A form key, looked up from the creature's own species first, so a regional form finds its own forms. */
  std::optional<Id> resolveForm(const Id& key) const {
    const Id& own = ref->speciesId;
    if (key == "base") return data_->species.has(own) ? std::optional<Id>(own) : resolveFormKey(*data_, rootId(), key);
    for (Id id = own; id.find('-') != Id::npos; id = id.substr(0, id.rfind('-'))) if (data_->species.has(id + "-" + key)) return id + "-" + key;
    return resolveFormKey(*data_, rootId(), key);
  }
  bool hasType(const std::string& t) const { return contains(types(), t); }

  /** Changes species form, keeping the HP percentage. */
  /** Changes species form, keeping the HP percentage, or with keepDamage the amount of HP already lost. */
  void changeForm(const Id& f, bool adoptAbility, bool keepDamage = false);
  /** changeForm for the rest of the battle: the form, and an ability adopted with it, survive switching out. */
  void settleForm(const Id& f, bool adoptAbility, bool keepDamage = true);
  /** Leaving the field: volatile state resets; stance-like forms revert, megas do not. */
  void resetOnSwitchOut();

 private:
  const GameData* data_;
};

struct Side {
  int id = 0;
  std::vector<std::unique_ptr<BattleCreature>> party;
  std::vector<BattleCreature*> active;
  OrderedMap<int> hazards;     // hazard id -> layers
  OrderedMap<int> conditions;  // side condition id -> turns left
  bool megaUsed = false;
  bool zUsed = false;
  bool teraUsed = false;
  int lastFaintTurn = -1;  // turn a creature on this side last fainted (Retaliate)
  bool castled = false;    // a swapPositions castle has been used by this side
  const json* trainer = nullptr;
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
};

struct DamageContext {
  std::string moveType;
  double power = 0;
  bool spread = false;
  bool crit = false;
  int roll = 15;  // 0..15, added to 85 for the random factor
  bool ignoreTypeChart = false;
  double bondMultiplier = 0;  // a follow-up hit's damage multiplier (Parental Bond); 0 = none
};
struct DamageResult { double damage; double eff; };
struct ResolvedType { std::string type; double powerMult; bool ignoreTypeChart; };

/** Applies a multiplier as the games do: a 4096-based fraction, exact halves rounding down. */
double modify(double value, double mult);

/** Indirect damage (status, weather, recoil...) is blocked by Magic Guard; `source` is the attacker for direct hits. */
struct DamageOpts { bool indirect = false; BattleCreature* source = nullptr; std::string category; };

class Battle {
 public:
  Battle(const GameData& d, std::vector<Creature*> party0, std::vector<Creature*> party1, BattleOptions opts);

  const GameData& data;
  BattleOptions opts;
  Rng& rng;
  std::string format;
  int levelCap;
  Side sides[2];
  struct Weather { Id id; int turns; };
  /** Delayed attacks waiting to land on a position (Future Sight). */
  struct FutureAttack { int side; int slot; BattleCreature* user; Id moveId; std::string type; int turns; };
  std::vector<FutureAttack> futureAttacks;
  struct Wish { int side; int slot; std::string from; int amount; int turns; };
  std::vector<Wish> wishes;
  struct Terrain { Id id; int turns; std::optional<int> phase; std::optional<int> phaseLeft; Id below; };
  std::optional<Weather> weather;
  /** The weather, unless an ability on the field suppresses its effects (Cloud Nine). It still counts down. */
  const Weather* activeWeather() const;
  /** The weather actually in place (not what it counts as), while it isn't suppressed. */
  const json* rawWeatherDef() const;
  /** A primal weather ends once nothing on the field (besides leaving) sets it. */
  void primalCheck(const BattleCreature* leaving);
  /** Lets go of whatever `carrier` holds in the air; say: it was interrupted. */
  void freeCarried(const BattleCreature& carrier, bool say);
  mutable Weather weatherView_{};
  std::optional<Terrain> terrain;
  /** A field laid over the active one; its `overlay` effects apply. */
  struct Overlay { Id id; int turns; };
  std::optional<Overlay> overlay;
  /** Permanent fields covered by a timed one; the last comes back when the timed one ends. */
  std::vector<Terrain> fieldLayers;
  /** Moves from field combos used so far this battle. */
  std::set<Id> comboMoves;
  /** Progress of multi-use field transitions, cleared when the field changes. */
  std::map<Id, double> fieldCounters;
  /** How many end-of-turns in a row the current weather has been active. */
  std::optional<std::pair<Id, int>> weatherAge;
  mutable const BattleCreature* statAttacker = nullptr;
  mutable std::string veilNote;  // set by computeDamage when a veilMessage hook softened the hit
  bool statusTypeBypass = false;
  struct WeatherRevert { Id field, to; json weather; std::string message; };
  std::optional<WeatherRevert> weatherRevert;
  OrderedMap<int> pseudo;
  int turn = 0;
  std::vector<std::string> log;
  std::optional<int> winner;
  bool ended = false;
  Creature* captured = nullptr;
  /** Moves a creature reached while already knowing four; the game asks the player after the battle. */
  struct MoveOffer { Creature* creature; Id move; };
  std::vector<MoveOffer> moveOffers;
  bool fled = false;
  /** This turn's chosen actions, for moves that depend on what the target is about to do. */
  std::map<const BattleCreature*, Action> chosen;
  /** One entry of a turn's action order. */
  struct TurnEntry { Action a; BattleCreature* c; int side; double prio; double spe; double tie; };
  /** This turn's order while runTurn works through it, and the index being run (After You, Quash, Instruct change it). */
  std::vector<TurnEntry>* turnQueue = nullptr;
  int turnPos = -1;
  /** Moves with fieldStreakPower: the last turn each was used and its multiplier (Echoed Voice). */
  struct TurnStreak { int turn; int n; };
  std::map<Id, TurnStreak> moveTurnStreaks;
  /** Set by a selfSwitch effect; carried out once the move has finished. */
  struct PendingSelfSwitch { BattleCreature* c = nullptr; int passBoosts = 0; bool fleesWild = false; };
  std::optional<PendingSelfSwitch> selfSwitch;
  /** Escape attempts so far this battle (each failure makes the next more likely). */
  int runAttempts = 0;

  int slotsPerSide() const { return format == "doubles" ? 2 : 1; }
  void msg(std::string s) { log.push_back(std::move(s)); }

  void start();
  void runTurn(const std::vector<Action>& actions0, const std::vector<Action>& actions1);

  std::vector<BattleCreature*> allActive() const;
  Side& foeSide(const BattleCreature& c) { return sides[c.side == 0 ? 1 : 0]; }
  Side& ownSide(const BattleCreature& c) { return sides[c.side]; }
  BattleCreature* allyOf(const BattleCreature& c) const;

  // stats
  static double stageMult(int stage) { return stage >= 0 ? (2.0 + stage) / 2 : 2.0 / (2 - stage); }
  static double accStageMult(int stage) { return stage >= 0 ? (3.0 + stage) / 3 : 3.0 / (3 - stage); }
  enum class IgnoreBoost { None, Positive, Negative, All };
  double stat(const BattleCreature& c, int key, IgnoreBoost ignore = IgnoreBoost::None) const;
  double speed(const BattleCreature& c) const;
  bool forcedGrounded(const BattleCreature& c) const;
  bool isGrounded(const BattleCreature& c) const;
  bool terrainUp(const json* ids) const;
  bool typeImmune(const json* im, const BattleCreature& target, const MoveDef& move, const std::string& moveType) const;
  bool trickRoom() const;
  double effectiveness(const std::string& moveType, const BattleCreature& target, const BattleCreature* user = nullptr, const MoveDef* move = nullptr) const;
  /** Type effectiveness before resistAllAtFullHp (Tera Shell). */
  double typeEffectiveness(const std::string& moveType, const BattleCreature& target, const BattleCreature* user = nullptr, const MoveDef* move = nullptr) const;
  /** The target's resistAllAtFullHp turns a hit that would have had effectiveness m (Tera Shell). */
  bool shellHolds(double m, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const;
  /** Creatures whose resistAllAtFullHp has turned a hit of the move being used: the rest of its hits are resisted too. */
  std::set<const BattleCreature*> shelled;

  // damage
  DamageResult computeDamage(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const DamageContext& ctx) const;
  ResolvedType resolveMoveType(const BattleCreature& user, const MoveDef& move) const;
  double applyDamage(BattleCreature& target, double amount, DamageOpts opts = {});
  const json* heldOf(const BattleCreature& c) const;
  std::string itemName(const std::optional<Id>& id) const;
  void afterHitItems(BattleCreature& user, BattleCreature& target, const MoveDef& move, double eff, const std::string& type);
  void checkPinchHeal(BattleCreature& c);
  /** A held berry can be eaten now (no foe with Unnerve); non-berries always can be used. */
  bool canEatBerry(const BattleCreature& c) const;
  /** The HP fraction at which a pinch item fires for this holder (Gluttony moves 1/4 up to 1/2 for berries). */
  double pinchAt(const BattleCreature& c, const json* below) const;
  double berryMult(const BattleCreature& c) const { return num(get(c.hooks(), "berryEffectMultiplier"), 1); }
  /** Removes the held item; for a berry, remembers it and applies eating bonuses (Cheek Pouch, Cud Chew). */
  void consumeItem(BattleCreature& c);
  /** The effect of eating a berry outside its normal trigger (Cud Chew). */
  void eatBerryAgain(BattleCreature& c, const Id& id);
  /** A berry's effect whatever its usual trigger (Cud Chew, Bug Bite, Teatime). */
  void applyBerry(BattleCreature& c, const Id& id);
  /** End of turn: berries come back (Harvest) or are eaten again (Cud Chew), and held items get a chance to react. */
  void berryUpkeep(BattleCreature& c);

  // bosses
  const json* breakEffect(const BattleCreature& c) const;
  void breakShield(BattleCreature& c, const json* eff);
  bool bossImmune(BattleCreature& target, const MoveDef& move);
  void applyBossEffect(BattleCreature& c, const json& e);

  void heal(BattleCreature& c, double amount);
  void checkThreshold(BattleCreature& c, int when = 0);  // 0 HP change, 1 entry, 2 end of turn
  /** Applies stat stages from a JSON object ({"atk": 1, ...}) in its key order. */
  void boost(BattleCreature& c, const json& stats, const BattleCreature* source = nullptr, bool reflected = false);
  /** The move makes contact for this user (Long Reach turns contact off). */
  bool makesContact(const BattleCreature& user, const MoveDef& move) const;
  /** Items that fire as soon as a field or pseudo-weather is up (terrain seeds, Room Service). */
  void activationItems();
  /** Switches waiting for the current action to finish: Eject Button / Pack holders, and Red Card victims. */
  struct PendingEject { BattleCreature* holder; BattleCreature* drag; BattleCreature* by; bool ability = false; };
  std::vector<PendingEject> pendingEjects;
  bool openingEntries = false;
  void queueEject(const PendingEject& e);
  /** Carries out the waiting item switches, in the order they were triggered. */
  void runEjects();
  /** Blunder Policy style: the holder's move missed on accuracy. */
  void missItem(BattleCreature& user);
  /** Throat Spray style: the holder used a move with the item's flag that hit. */
  void afterMoveItem(BattleCreature& user, const MoveDef& move);
  /** Raw stat (no stages or modifiers) that a highest-stat ability picks; ties go to the earlier stat. */
  int highestStat(const BattleCreature& c) const;
  void onFaint(BattleCreature& c);
  void awardExp(BattleCreature& defeated);
  /** Records which player creatures have been on the field with which foes. */
  void noteMatchups();

  // entry / switching
  void onEntry(BattleCreature& c);
  /** entering: it is coming onto the field, not getting or regaining an ability while out there. */
  void runSwitchInAbility(BattleCreature& c, bool entering = false);
  /** Trace: copies a random foe's ability, if one of them has an ability that can be copied. */
  void traceFoe(BattleCreature& c);
  /** A Trace that found nothing to copy keeps looking: whenever a creature comes in and after each action. */
  void seekTraces();
  /** Volatiles that go along when stat changes are copied (critical-hit boosts: Transform, Psych Up, Costar). */
  void copyBoostVolatiles(const BattleCreature& from, BattleCreature& to);
  /** becomeHitType (Color Change): after a move's last hit the target takes the move's type, unless it already has it. */
  void takeHitType(const BattleCreature& user, BattleCreature& target, const std::string& type);
  /** c's neutralizesAbilities ability is working (nothing but a suppressing volatile or a transformation stops it). */
  bool gasses(const BattleCreature& c) const;
  /** c becomes a copy of t (Transform, Imposter); false when it can't. */
  bool transformInto(BattleCreature& c, BattleCreature& t, const std::string& prefix = "");
  /** pass: 0 nothing, 1 stat stages and passable volatiles (Baton Pass), 2 only the substitute (Shed Tail). */
  void doSwitch(Side& side, int slot, int partyIndex, int pass = 0);
  /** Carries out a pending selfSwitch for `user` after its move. */
  void clearTurnFlags();
  /** A creature locked into a two-turn move or rampage repeats that move whatever was chosen. */
  Action lockedAction(int side, const Action& a);
  /** The target is out of reach (flying, underground...) and this move can't follow it there. */
  bool invulnerableTo(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const;
  void finishSelfSwitch(BattleCreature& user, const Action& a, const MoveDef& move);
  void setWeather(const Id& id, std::optional<int> turns, const BattleCreature* source = nullptr);
  bool resistBerryApplies(const BattleCreature& target, const std::string& moveType, double eff) const;
  /** Turns for something `source` starts: explicit turns, else its item's extension, else the default. */
  int turnsFor(const Id& id, std::optional<int> turns, const BattleCreature* source, int def) const;
  bool setTerrain(const Id& id, std::optional<int> turns, const BattleCreature* source = nullptr, bool force = false, bool replace = false);
  void weatherSwapField(const Id& prev, const Id& now);
  const json* currentPhase() const;
  /** One block of field effects: the field, its current phase, or an overlay. */
  struct FieldPart { const json* mods; const json* field; bool grounded; bool isOverlay; };
  const std::vector<FieldPart>& fieldParts() const;
  int suppressedParts() const;
  std::string partsKey() const;
  bool overlayPmMuted(const FieldPart& p, const json& pm) const;
  bool fieldIs(const json* ids) const;
  bool fieldIs(const Id& id) const;
  bool creatureOk(const BattleCreature& c, const json* f) const;
  bool fieldFilterOk(const json& f, const BattleCreature* user, const BattleCreature* target, const MoveDef& move, const std::string& type) const;
  double typeCell(const std::string& atk, const std::string& def) const;
  const MoveDef& fieldMove(const MoveDef& move) const;
  const json* fieldHooks(const Id& ability, const json* role = nullptr, const BattleCreature* c = nullptr) const;
  /** The active field's roles (the first field part that lists any), or nullptr. */
  const json* fieldRoles() const;
  /** The creature's FieldRole under the active field, or nullptr. */
  const json* roleOf(const BattleCreature& c) const;
  bool started = false;
  const json* fieldHeld(const Id& item) const;
  /** The first field transition a move use triggers (rule and the part it came from), or nulls. */
  struct Transition { const json* rule = nullptr; const FieldPart* from = nullptr; };
  Transition fieldTransition(const BattleCreature& user, const MoveDef& move, const std::string& type) const;
  std::vector<Id> activePseudo() const;
  bool weatherBlocked(const Id& id) const;
  void endBlockedWeather();
  void endField();
  int fieldRoll(int roll) const;
  std::string fieldStatusShield(const BattleCreature& t, const std::string& s) const;
  struct FieldTrigger { BattleCreature* user; Id moveId; std::string type; bool used = false; const json* transition = nullptr; bool transitionFromOverlay = false; const json* transitionField = nullptr; MoveDef move; };
  void fieldChanged();
  /** The field's natural type, overlay first; empty with none. */
  std::string naturalType() const;
  /** A type a field names: "cycle" is the current entry of the top field part's cycleTypes (empty without one). */
  std::string cycleResolve(const std::string& t) const;
  /** Position in the field's cycling type list; one counter for every move. */
  int fieldCycle = 0;
  /** Set when the cycling type was read since the move started; a damage calculation then moves it on. */
  mutable bool cycleUsed = false;
  /** Named rolls fields read their power from (Short-Circuit); they keep their place when the field changes. */
  std::map<Id, int> fieldRolls;
  /** A powerMods entry's multiplier now: with "cycle", the entry at the roll's current position. */
  double powerModMultiplier(const json& pm) const;
  /** A powerMods entry's message now (null with none). */
  const json* powerModMessage(const json& pm) const;
  /** The first field-set value of key ("naturePower", "secretPower"), overlay first. */
  const json* topFieldValue(const char* key) const;
  const MoveDef& naturePowerMove(const MoveDef& move) const;
  void fieldPowerMessages(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const std::string& type);
  std::optional<FieldTrigger> fieldTrigger;
  void afterMoveField(const FieldTrigger& ft);
  void runTransition(const json& tr, bool fromOverlay, const json* fromField, BattleCreature* user, bool quiet = false);
  /** The stage a `stage`/`toStage` field change would move the field to; nullopt when it wouldn't move. */
  std::optional<int> stageTarget(const json& tr) const;
  /** A creature coming in: the first field switchInChanges entry it sets off. */
  void fieldSwitchIn(BattleCreature& c);
  /** Delayed field changes waiting for the end of the turn, each at most once. */
  struct PendingFieldChange { const json* tr; bool fromOverlay; const json* fromField; };
  std::vector<PendingFieldChange> pendingFieldChanges;
  void runPendingFieldChanges();
  std::vector<std::string> stageEventQueue;  // stage events seen during the current move
  void queueStageEvent(const std::string& k) { if (std::find(stageEventQueue.begin(), stageEventQueue.end(), k) == stageEventQueue.end()) stageEventQueue.push_back(k); }
  void flushStageEvents();
  void weatherTransition();
  struct FieldMods {
    std::vector<const json*> typeMultipliers;
    std::vector<const json*> statModifiers;
    std::vector<const json*> moveTransforms;
    std::vector<const json*> endOfTurn;
    double accuracyMultiplier = 1;
  };
  FieldMods fieldMods() const;
  void applyFieldRule(const json& rule, const std::string& fieldName, const std::vector<BattleCreature*>& order);
  void setPseudo(const Id& id, std::optional<int> turns, bool toggle = true, bool allowRefresh = true, const BattleCreature* source = nullptr);
  /** A field seed (Rejuvenation) goes off: it is used up and its effect for this field is applied to the holder. */
  void useFieldSeed(BattleCreature& c, const json& s);

  // actions
  std::vector<int> validMoves(const BattleCreature& c) const;
  struct Usable { bool ok; std::string reason; };
  Usable canUseMove(const BattleCreature& c, int i) const;
  std::optional<Id> canMega(const BattleCreature& c) const;
  bool megaEvolve(BattleCreature& c);
  bool canTera(const BattleCreature& c) const;
  bool teraPlanned(const BattleCreature& c) const;
  void terastallize(BattleCreature& c);
  double stabFor(const BattleCreature& user, const std::string& type) const;
  bool teraBlastActive(const BattleCreature& user, const MoveDef& move) const;
  MoveDef teraBlastFor(const BattleCreature& user, const MoveDef& move) const;
  bool canZ(const BattleCreature& c, const MoveDef& move) const;
  const MoveDef& fallbackMove() const;
  const MoveDef& moveFor(const BattleCreature& c, const Action& a) const;
  BattleCreature* redirect(BattleCreature& user, const MoveDef& move, const std::string& moveType, BattleCreature* target);
  std::vector<BattleCreature*> resolveTargets(BattleCreature& user, const MoveDef& move, std::optional<SlotRef> chosen, const std::string& moveType);
  void useMove(BattleCreature& user, const Action& a);
  void noteMoveFailure(BattleCreature& user, size_t logStart);
  void pursue(BattleCreature& c);
  void useMoveInner(BattleCreature& user, const Action& a);
  /** The part of using a move after PP is paid; a move-calling move runs it with the move it called. */
  void useMoveBody(BattleCreature& user, const Action& a, const MoveDef& move, bool continuing, bool hasSlot);
  /** The move a move-calling move (Metronome, Sleep Talk, Copycat, Mirror Move, Assist) uses, or null. */
  const MoveDef* calledMove(BattleCreature& user, const MoveDef& move, const Action& a);
  /** The last move anyone used, for Copycat. */
  std::optional<Id> lastMoveUsedId;
  /** A foe holding Imprison knows this move too. */
  bool imprisoned(const BattleCreature& c, const Id& moveId) const;
  /** Name of a volatile on c that stops this move by its flags (Throat Chop, Heal Block); empty if none. */
  std::string flagDisabledBy(const BattleCreature& c, const MoveDef& mv) const;
  /** Healing Wish and Lunar Dance waiting for a creature in that position that can use them. */
  struct HealingWish { int side; int slot; bool restorePp; std::string message; json stats; };
  std::vector<HealingWish> healingWishes;
  /** Someone in battle has Damp (seen through user's Mold Breaker); except doesn't count. */
  bool dampActive(const BattleCreature& user, const BattleCreature* except = nullptr) const;
  /** The user of a self-destructing move faints outright. */
  void faintSelf(BattleCreature& c);
  /** The creature whose current move ignores abilities (Sunsteel Strike), while that move runs. */
  const BattleCreature* abilityIgnorer = nullptr;
  /** The field power roll for the move being used (randomPower); cleared when the move is done. */
  struct PowerRoll { const BattleCreature* user; Id moveId; double multiplier; };
  std::optional<PowerRoll> powerRoll;
  /** A gem used up by the move being used; cleared when the move is done. */
  std::optional<PowerRoll> gemBoost;
  struct VolatileBoosts { const BattleCreature* user; Id moveId; std::vector<double> multipliers; };
  std::optional<VolatileBoosts> volatileBoosts;
  /** The outcome a randomPower move picked for this use (Present). */
  std::optional<json> rolledPower;
  BattleCreature* pursued = nullptr;
  BattleCreature* currentMoveUser = nullptr;  // whose move is running right now
  std::string effectMoveId;  // the move whose added effects are being applied (recorded on the volatiles they set)
  struct ExternalMove { BattleCreature* user; const MoveDef* move; };
  std::optional<ExternalMove> externalMove;  // a move used without a slot (Dancer), read once by useMoveInner
  bool dancing = false;
  std::set<const BattleCreature*> chained;  // pulled forward by an ally's chainsWithAllies move this turn (Round)
  bool snatching = false;
  double chanceBoost = 1;  // Fickle Beam's roll for the current use
  std::map<const BattleCreature*, Id> comboWaiting;  // allies told to finish a combination move (Pledges)
  struct ActiveCombo { const BattleCreature* user; std::string type; double power; Id condition; std::string side; };
  std::optional<ActiveCombo> activeCombo;
  struct Announced { Id id; int turn; };
  std::optional<Announced> precedingMove, lastAnnounced;  // Fusion Flare and Bolt
  struct TurnRetype { int turn; std::string from, to; };
  std::vector<TurnRetype> turnRetypes;  // type changes for the rest of a turn (Ion Deluge)
  double moneyScattered = 0;            // Pay Day money from the player's moves
  double prizeMultiplier = 1;           // Happy Hour
  struct CategoryShift { const BattleCreature* user; Id moveId; std::string category; };
  std::optional<CategoryShift> categoryShift;  // the category a categoryByBetterStat move picked (Shell Side Arm)
  std::string catOf(const BattleCreature& user, const MoveDef& move) const;
  std::optional<Id> failedBall;  // first ball that failed this battle (Ball Fetch)
  bool ballFetched = false;
  void dance(BattleCreature& user, const Action& a);
  void disguise(BattleCreature& c);
  void breakIllusion(BattleCreature& c);
  void syncWeatherTypes();
  /** Pairs up a Commander-style holder with a partner ally on the field. */
  void linkCommanders();
  struct Find { Creature* creature; Id item; };
  /** Items the holders of afterBattleItem abilities found, for the game to give them after the battle (Pickup, Honey Gather). */
  std::vector<Find> afterBattleFinds();
  std::vector<BattleCreature*> symbiosisQueue;  // used up an item beside an ally with passesItemToAlly
  void runSymbiosis();
  bool abilityNeutralized(const BattleCreature& c) const;
  std::vector<BattleCreature*> gasLeaving(BattleCreature& c);
  void restartAbilities(std::vector<BattleCreature*> list);
  bool copyingBoosts = false;
  const json* boostMessages = nullptr;        // per-stat lines replacing "rose" during a switch-in selfStats boost
  const BattleCreature* boostMessagesFor = nullptr;                 // an Opportunist-style copy is being applied
  bool vsTargetOk(const BattleCreature& user, const BattleCreature& target, const json& k) const;
  const BattleCreature* allyGuardFor(const BattleCreature& t, const BattleCreature* source) const;
  std::optional<double> calledBoost;  // power multiplier a move-calling move gives the move it calls (Me First)  // the creature being chased as it switches out (Pursuit)
  std::optional<int> levelRoll;  // percent of the user's level rolled for a levelRandom fixed-damage move (Psywave)
  std::optional<bool> moveLanded;  // whether the damaging move in use hit anything; unset until worked out
  /** The stockpile goes, and with it the stat stages it gave. */
  void releaseStockpile(BattleCreature& c);
  /** Someone is locked into a move that keeps everyone awake (Uproar). */
  bool uproarActive() const;
  void wakeForUproar();
  void rollFieldPower(BattleCreature& user, const MoveDef& move, const std::string& type);
  struct Hits { int count; bool perHit; };
  Hits rollHits(const std::optional<MultiHitDef>& mh, const BattleCreature* user = nullptr);
  bool rollCrit(int baseStage, const BattleCreature* user = nullptr, const BattleCreature* target = nullptr);
  bool accuracyCheck(const BattleCreature& user, const BattleCreature& target, std::optional<double> accuracy, const MoveDef* move = nullptr);
  void afterDamagingHit(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& moveType, bool crit);
  void takeGulpCatch(BattleCreature& user, const MoveDef& move);
  double oozeMultiplier(const BattleCreature& c) const;
  void decoyForm(BattleCreature& c);
  void gulpForm(BattleCreature& c);
  void applyEntryForms(BattleCreature& c);
  void spitGulpCatch(BattleCreature& user, BattleCreature& target);
  bool abilityImmune(BattleCreature& target, const MoveDef& move, const std::string& moveType, const BattleCreature* user = nullptr);

  // generic ability hooks (data/ability_hooks.json)
  std::string abilityName(const BattleCreature& c) const;
  /** The target's hooks as an attacker sees them: none at all if the attacker ignores abilities (Mold Breaker). */
  const json& defHooks(const BattleCreature* user, const BattleCreature& target) const;
  bool condOk(const BattleCreature& c, const json& k) const;
  bool hasRecoil(const MoveDef& move) const;
  bool hasSecondary(const MoveDef& move) const;
  struct HitInfo { double eff; bool crit; };
  bool moveMatches(const json& f, const MoveDef& move, const std::string& type, const HitInfo* hit = nullptr) const;
  int priorityBonus(const BattleCreature& c, const MoveDef& move) const;
  bool priorityBlocked(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& type);
  void contactAbility(BattleCreature& user, BattleCreature& target, const MoveDef& move);
  void switchOutAbility(BattleCreature& c);
  bool flagImmune(BattleCreature& target, const MoveDef& move);
  /** Whether a move can affect the target at all; no messages or side effects (used by the AI). */
  bool wouldAffect(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const std::string& moveType) const;
  /** Weight in kg; a custom form without one uses its base dex species. */
  double weightOf(const BattleCreature& c) const;
  /** Base power for this hit: the move's variablePower rule, else its listed power. */
  double basePowerFor(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const;
  double variableBase(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const;
  /** The held item can be knocked away (not a Mega Stone or Z-Crystal). */
  bool itemRemovable(const BattleCreature& c) const;
  /** The holder's item data unless something switches items off (Klutz, Embargo, Magic Room). */
  const json* usableItem(const BattleCreature& c) const;
  /** taker takes from's item (Pickpocket, Magician); Sticky Hold and unremovable items stop it. */
  void stealItem(BattleCreature& taker, BattleCreature& from);
  /** Damage of a fixedDamage move, or nullopt when it would fail (no randomness). */
  std::optional<double> fixedDamageFor(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const;
  bool statusMoveTypeImmune(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& moveType);
  void applyStatusMove(BattleCreature& user, const MoveDef& move, std::vector<BattleCreature*> targets, const std::string& moveType, bool bounced = false);
  void applyEffects(BattleCreature& user, const MoveDef& move, const std::vector<BattleCreature*>& targets, std::vector<int>& once, double damageDealt);
  /** Why a side condition or terrain blocks this status (empty = not blocked). */
  std::string statusShield(const BattleCreature& t, const std::string& s, const BattleCreature* source) const;
  bool statusImmune(const BattleCreature& t, const std::string& s, const BattleCreature* source) const;
  void inflictStatus(BattleCreature& t, const std::string& s, const BattleCreature* source = nullptr);
  bool effectConditionMet(const json* cond, const BattleCreature& user, const BattleCreature& t) const;
  void addVolatile(BattleCreature& user, BattleCreature& t, std::string v, std::optional<int> turns, std::optional<std::pair<double, double>> sub = std::nullopt);
  // data-defined volatiles (fields.json "volatiles")
  std::string fmtVolatile(const std::string& text, const BattleCreature& c, const json& def) const;
  bool hasVolatileWith(const BattleCreature& c, const char* key) const;
  /** A foe that makes contact with a holder of a contactStatus volatile gets that status (Beak Blast). */
  void contactStatusFrom(BattleCreature& user, BattleCreature& target, const MoveDef& move);
  bool isGuard(const std::string& v) const;
  void endVolatile(BattleCreature& c, const std::string& v);
  void volatileResiduals(BattleCreature& c);
  bool protectedFrom(BattleCreature& user, BattleCreature& target, const MoveDef& move);
  bool subBlocks(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const;
  double hitSubstitute(BattleCreature& target, double damage);
  /** Trapping volatiles keep a creature in; Ghost types always get out. */
  bool canSwitchOut(const BattleCreature& c) const;
  bool statusWaived(const std::string& v) const;
  bool moveKoed = false;  // the move being used knocked out a target
  double pierceScale = 0;  // set by protectedFrom when a piercesProtect move goes through a protection
  bool protectStopped = false;  // a Protect-style move stopped the current move on some target
  std::string rolledMoveType, rolledMoveTypeFor;  // the type a randomType move rolled for its current use, and that move
  std::string rolledSubType;    // the type a "random" field sub-type rolled for the move being used
  void petrifyDrain(BattleCreature& c);
  void healMI(BattleCreature& c, double amount);
  const json* swallowedHazard(const Id& hz) const;
  const json* firstFieldMod(const char* key) const;
  std::optional<int> randomTurns(const std::string& kind);
  int rollIndex(const Id& cycle, size_t n) const;
  void bounceBoost(BattleCreature& c);
  void holdAltMode(BattleCreature& c);
  void setRandomType(BattleCreature& c, bool tagged = true);
  bool randomStatusBlocked(const json& r, const BattleCreature& user, const BattleCreature& t) const;
  void burstSwallowedHazards(const std::vector<BattleCreature*>& order);  // healing from a move or held item; fields can scale it

  // items / capture / run
  void useItem(Side& side, const Id& itemId, int partyIndex);
  double captureChance(const BattleCreature& target, double ballRate) const;
  void tryCapture(BattleCreature& user, const Id& itemId);
  void releaseBoss(BattleCreature& c);
  bool isBossBattle() const;
  void tryRun(BattleCreature& c);

  // end of turn / fainting
  void endOfTurn();
  /** Counts down delayed attacks; one that is due hits whoever stands in that position now. */
  void landFutureAttacks();
  void landWishes();
  /** Moody: a random stat that can still rise goes up 2, then a different one that can still fall goes down 1. */
  void moody(BattleCreature& c);
  void checkEnd();
  /** Ends the battle and undoes battle-only changes to the creatures' lasting data (Mimic). */
  void finish();
  std::vector<int> pendingReplacements(int side) const;
  std::vector<int> benchFor(int side) const;
  void replace(int side, int slot, int partyIndex);
  void autoReplace(int side);

 private:
  struct TerrainStateInit { int turns; };
  Terrain newTerrainState(const Id& id, int turns) const;
  /** fieldParts() is read constantly (every ability hook lookup), so it is rebuilt only when the field state changes. */
  struct PartsCache {
    bool valid = false, hasT = false, hasO = false;
    Id tId, oId;
    int ph = -1;
    int sup = 0;
    std::vector<FieldPart> parts;
    bool anyAbility = false, anyItem = false, anyMove = false;
  };
  mutable PartsCache partsCache_;
  mutable std::map<std::string, MoveDef> fieldMoveCache_;
  mutable std::map<std::string, json> fieldHooksCache_;
  mutable const json* roleCacheRoles_ = nullptr;
  mutable std::vector<std::map<const BattleCreature*, const json*>> roleCacheBySide_;
  bool roleMatch(const BattleCreature& c, const json& m, const std::vector<std::unique_ptr<BattleCreature>>& party) const;
  mutable std::map<std::string, json> fieldHeldCache_;
  void bossSideChange(Side& side, const json& ch);
  MoveDef fallback_;
};

}  // namespace ashveil
