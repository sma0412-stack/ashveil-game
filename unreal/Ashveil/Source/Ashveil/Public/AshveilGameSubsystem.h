// The game's rules and saved state, available everywhere through the GameInstance:
//   Blueprint:  Get Game Instance -> Get Subsystem (AshveilGameSubsystem)
//   C++:        GetGameInstance()->GetSubsystem<UAshveilGameSubsystem>()
// It wraps the engine-independent core (AshveilCore plugin). Levels, characters, UI and effects
// stay in Unreal; this answers "what happens" (scripts, battles, encounters, saves) and stores the result.
#pragma once

#include <memory>

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "AshveilTypes.h"
#include "AshveilGameSubsystem.generated.h"

namespace ashveil
{
	class GameData;
	class GameState;
	class ScriptRunner;
	class EncounterMeter;
	class TriggerTracker;
	class SeededRng;
	struct Creature;
}

class UAshveilBattleSession;
struct FAshveilBattleImpl;

UCLASS()
class ASHVEIL_API UAshveilGameSubsystem : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

	/** True once the JSON data in Content/GameData loaded without errors. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Data")
	bool IsDataLoaded() const { return Data != nullptr; }

	/** Reloads Content/GameData (useful after editing the JSON while the editor is open). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Data")
	bool ReloadData(FString& OutError);

	/** Raw JSON text of a map definition (NPCs, triggers, warps, encounter table) for level-building tools. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Data")
	FString GetMapJson(const FString& MapId) const;

	UFUNCTION(BlueprintPure, Category = "Ashveil|Data")
	FString GetStartMap() const;

	// ------------------------------------------------------------------ game state
	/** Starts a fresh game at the world's start map. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State")
	void NewGame(int32 Seed = 12345);

	UFUNCTION(BlueprintPure, Category = "Ashveil|State") bool GetSwitch(const FString& Key) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") void SetSwitch(const FString& Key, bool bValue);
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") int64 GetVariable(const FString& Key) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") void AddVariable(const FString& Key, int64 Amount);
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") int64 GetReputation(const FString& Faction) const;
	/** The id of the faction's current reputation tier, or empty. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") FString GetReputationTier(const FString& Faction) const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") int32 GetChapter() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") int32 GetLevelCap() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") int64 GetMoney() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") int64 GetItemCount(const FString& ItemId) const;
	/** Evaluates a condition written as JSON, e.g. {"switch":"ch1-beat-corwin"} or {"rep":"choir","op":">=","value":10}. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") bool CheckCondition(const FString& ConditionJson) const;

	/** Every quest with its progress, in log order. The menu's four tabs are main/side x active/complete. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") TArray<FAshveilQuestView> GetQuests() const;

	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") TArray<FAshveilCreatureView> GetParty() const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") TArray<FAshveilCreatureView> GetBox() const;
	/** Everything in the bag. In battle show those of each pocket; outside it, UseItem says whether one does anything. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") TArray<FAshveilBagItem> GetBag() const;
	/** Uses something from the bag on a party member outside battle: medicine, scents, mints, items that give levels or make it evolve. MoveIndex:
	 *  which of its moves, for an Ether. What does nothing stays in the bag (bUsed is false). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") FAshveilItemResult UseItem(const FString& ItemId, int32 PartyIndex, int32 MoveIndex = -1);
	/** Heals every party member (as at a rest point) and sets the respawn point to the saved position. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") void HealParty();
	/** Box moves. Each returns "" when done, or the reason it was refused (for example, the last creature able to fight). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") FString DepositToBox(int32 PartyIndex);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") FString WithdrawFromBox(int32 BoxIndex);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") FString SwapWithBox(int32 PartyIndex, int32 BoxIndex);
	/** Answer to a move offer: the creature (party or box) forgets the move at ForgetIndex and learns MoveId. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") bool TeachMove(const FString& Uid, int32 ForgetIndex, const FString& MoveId);

	/** What a party member could remember: moves of its levels so far, with bInherited also those its line hands down. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Prepare") TArray<FString> GetRememberableMoves(int32 PartyIndex, bool bInherited) const;
	/** Whether a tablet (an item with "teaches") can teach a party member its move: "" if so, otherwise why not. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Prepare") FString WhyTabletFails(const FString& ItemId, int32 PartyIndex) const;
	/** Teaches a remembered or a tablet's move. With four moves already, ForgetIndex says which one goes; without it nothing happens (false). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Prepare") bool LearnMove(int32 PartyIndex, const FString& MoveId, int32 ForgetIndex = -1);
	/** The level somebody left behind can rise to at once: two below the strongest creature, at most the chapter's cap. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Prepare") int32 GetCatchUpLevel() const;
	/** Brings a party member up to that level. Handle MoveOffers and Evolutions as after a battle. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Prepare") FAshveilItemResult CatchUp(int32 PartyIndex);
	/** Sets the training points of one stat (0 HP, 1 Attack, 2 Defense, 3 Sp. Atk, 4 Sp. Def, 5 Speed), in steps of 4, at most 252 in one and
	 *  510 in all. Returns what it has then. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Prepare") int32 Train(int32 PartyIndex, int32 Stat, int32 Points);
	/** A trainer's team as it will stand in battle, for a team sheet. bFormal: no bag and no switching in between, so show this before the
	 *  battle and let the player reorder the party. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Prepare") TArray<FAshveilCreatureView> GetTrainerSheet(const FString& TrainerId, bool& bFormal) const;

	/** Where the player is, in data tiles. Call SetPlayerPosition before saving. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|State") void SetPlayerPosition(const FString& Map, FVector2D Tile, float HeadingRadians);
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") FString GetPlayerMap() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") FVector2D GetPlayerTile() const;
	/** 1 data tile = 100 Unreal units (one metre). */
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") static FVector TileToWorld(FVector2D Tile, float Z = 0.f);
	UFUNCTION(BlueprintPure, Category = "Ashveil|State") static FVector2D WorldToTile(FVector World);

	// ------------------------------------------------------------------ saves
	/** Writes Saved/SaveGames/<Slot>.json (same format as the browser build, so saves move between them). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Save") bool SaveGame(const FString& Slot, FString& OutError);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Save") bool LoadGame(const FString& Slot, FString& OutError);
	UFUNCTION(BlueprintPure, Category = "Ashveil|Save") bool DoesSaveExist(const FString& Slot) const;

	// ------------------------------------------------------------------ story scripts
	/** Runs the script of an NPC on a map. Returns the first request (or Done). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Script") FAshveilScriptRequest StartNpcScript(const FString& MapId, const FString& NpcId);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Script") FAshveilScriptRequest StartTriggerScript(const FString& MapId, const FString& TriggerId);
	/**
	 * Answers the pending request and runs on. Say/Warp: Input ignored. Choice: option index.
	 * Battle/BossBattle: 1 if the player won (see FAshveilBattleOutcome.bWon), 0 if not (the script aborts).
	 */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Script") FAshveilScriptRequest ResumeScript(int32 Input = 0);
	UFUNCTION(BlueprintPure, Category = "Ashveil|Script") bool IsScriptRunning() const;

	// ------------------------------------------------------------------ overworld rules
	/** Call when the player moves. Returns true and starts a wild battle when an encounter happens. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") bool AddWalkDistance(const FString& MapId, float DistanceInTiles, bool bOnGrass, UAshveilBattleSession*& OutBattle);
	/**
	 * Call when the player moves, with the ids of the trigger zones they overlap now.
	 * Returns true when a trigger fires; then run its script with StartTriggerScript.
	 */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") bool UpdateTriggers(const FString& MapId, const TArray<FString>& InsideTriggerIds, bool bRunning, FString& OutTriggerId);
	/** Call after loading into a map: zones you arrive inside don't fire, puzzles get their initial state. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") void ArriveInMap(const FString& MapId, const TArray<FString>& InsideTriggerIds);
	/** Whether the map's warp (by index in the map's "warps" list) is open. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") bool IsWarpAllowed(const FString& MapId, int32 WarpIndex) const;
	/** NPC ids on the map that should be visible now. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") TArray<FString> GetVisibleNpcIds(const FString& MapId) const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|World") FString GetPuzzleState(const FString& Key) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") void SetPuzzleState(const FString& Key, const FString& State);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") FAshveilWaystoneResult UseWaystone(const FString& Node);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|World") TArray<FAshveilFastTravelTarget> GetFastTravelTargets() const;

	// ------------------------------------------------------------------ battles
	/** Battle style, for the settings menu. True ("Shift"): in a single battle the player may switch before a trainer's next creature comes in. */
	UPROPERTY(BlueprintReadWrite, Category = "Ashveil|Battle") bool bOffersShift = true;
	/** SecondTrainerId: another trainer beside the first. PartnerId: one who fights beside the player. Either makes it a double battle in which each
	 *  trainer has one place. For a battle a script asks for, pass on what the request says. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") UAshveilBattleSession* StartTrainerBattle(const FString& TrainerId, const FString& MapId, const FString& SecondTrainerId = TEXT(""), const FString& PartnerId = TEXT(""));
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") UAshveilBattleSession* StartBossBattle(const FString& BossId, const FString& MapId, const FString& PartnerId = TEXT(""));
	/** The trainer who travels with the player just now (script command "partner"), or empty. They join in by themselves. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|World") FString GetPartner() const;
	/** Wild battle against a given species and level (debugging, set-piece encounters). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") UAshveilBattleSession* StartWildBattle(const FString& SpeciesId, int32 Level, const FString& MapId);
	/** Applies a finished battle's results to the saved state (money, capture, evolutions, white-out). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") FAshveilBattleOutcome FinishBattle(UAshveilBattleSession* Battle);

	// ------------------------------------------------------------------ C++ access
	const ashveil::GameData* GetData() const { return Data.get(); }
	ashveil::GameState* GetState() const { return State.get(); }
	ashveil::SeededRng& GetRng() const { return *Rng; }
	FAshveilCreatureView MakeView(const ashveil::Creature& C) const;

private:
	FAshveilScriptRequest ToRequest(int Status) const;
	/** One of the party, or null if there is nobody at that place. */
	ashveil::Creature* PartyMember(int32 Index) const;
	UAshveilBattleSession* BeginBattle(std::shared_ptr<FAshveilBattleImpl> Impl);

	std::shared_ptr<ashveil::GameData> Data;
	std::shared_ptr<ashveil::GameState> State;
	std::shared_ptr<ashveil::ScriptRunner> Script;
	std::shared_ptr<ashveil::EncounterMeter> Meter;
	std::shared_ptr<ashveil::TriggerTracker> Triggers;
	std::shared_ptr<ashveil::SeededRng> Rng;

	UPROPERTY() TObjectPtr<UAshveilBattleSession> ActiveBattle;
};
