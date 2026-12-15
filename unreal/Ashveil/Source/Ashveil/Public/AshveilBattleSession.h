// One battle in progress. Created by UAshveilGameSubsystem::Start*Battle, closed with FinishBattle.
//
// Typical Blueprint loop (see docs/UNREAL_HANDOFF.md):
//   1. Show GetNewLog() lines one at a time.
//   2. If IsOver -> FinishBattle.
//   3. If GetPendingReplacements is not empty -> player picks a bench creature -> ReplaceFainted.
//   4. Otherwise for each of the player's active slots: ChooseMove / ChooseSwitch / ChooseItem / ChooseCatch / ChooseRun.
//   5. CommitTurn (the AI picks the foe's actions), then back to 1.
#pragma once

#include <memory>

#include "CoreMinimal.h"
#include "UObject/Object.h"
#include "AshveilTypes.h"
#include "AshveilBattleSession.generated.h"

struct FAshveilBattleImpl;

UCLASS(BlueprintType)
class ASHVEIL_API UAshveilBattleSession : public UObject
{
	GENERATED_BODY()

public:
	/** Battle log lines added since the last call. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<FString> GetNewLog();
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool IsOver() const;
	/** 0 = player, 1 = foe, -1 = nobody yet (or the player ran). */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") int32 GetWinner() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool IsWild() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool IsDoubles() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") int32 GetTurn() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") FString GetWeather() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") FString GetTerrain() const;

	/** Side 0 = player, 1 = foe. Fainted or empty slots come back with HP 0 and bActive false. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<FAshveilCreatureView> GetActive(int32 Side) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<FAshveilCreatureView> GetParty(int32 Side) const;
	/** Player slots that need a replacement after a faint. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<int32> GetPendingReplacements() const;
	/** Party indexes that can be switched in. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<int32> GetBench() const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ReplaceFainted(int32 Slot, int32 PartyIndex);

	/** TargetSide/TargetSlot only matter in doubles for single-target moves; -1 = default target. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseMove(int32 Slot, int32 MoveIndex, int32 TargetSide = -1, int32 TargetSlot = -1, bool bMegaEvolve = false, bool bZMove = false);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseSwitch(int32 Slot, int32 PartyIndex);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseItem(int32 Slot, const FString& ItemId, int32 PartyIndex);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseCatch(int32 Slot, const FString& BallItemId);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseRun(int32 Slot);
	/** True when every living player slot has an action. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool AllActionsChosen() const;
	/** Runs the turn; the foe's actions come from the AI at the trainer's aiTier. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void CommitTurn();

	std::shared_ptr<FAshveilBattleImpl> Impl;
	UPROPERTY() TObjectPtr<class UAshveilGameSubsystem> Owner;
	bool bFinished = false;
};
