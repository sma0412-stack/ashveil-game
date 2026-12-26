// One battle in progress. Created by UAshveilGameSubsystem::Start*Battle, closed with FinishBattle.
//
// Typical Blueprint loop (see docs/UNREAL_HANDOFF.md):
//   1. Show GetNewLog() lines one at a time.
//   2. If IsOver -> FinishBattle.
//   3. If GetPendingReplacements is not empty -> player picks a bench creature -> ReplaceFainted (or RunInstead, where CanRunInstead says so).
//      Otherwise, if GetShiftOffer is not empty -> ask whether to switch -> AnswerShift. Back to 1 after either.
//   4. Otherwise for each of the player's active slots: ChooseMove / ChooseSwitch / ChooseItem / ChooseCatch / ChooseRun / ChooseCall.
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
	/** A side has more than one place: a double battle, or a boss that has called for help. Moves aimed at one target ask which. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool IsDoubles() const;
	/** Whoever fights beside the player commands this place by itself: leave its menu out. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool IsPartnerSlot(int32 Slot) const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") int32 GetTurn() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") FString GetWeather() const;
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") FString GetTerrain() const;

	/** Side 0 = player, 1 = foe. Fainted or empty slots come back with HP 0 and bActive false. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<FAshveilCreatureView> GetActive(int32 Side) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<FAshveilCreatureView> GetParty(int32 Side) const;
	/** Player slots that need someone: after a faint, or in the middle of a turn when a creature leaves (U-turn, Eject Button, Emergency Exit).
	 *  Look after CommitTurn, after ReplaceFainted and as the battle starts, and ask again until this is empty: the turn waits for the answer. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<int32> GetPendingReplacements() const;
	/** Party indexes that can be switched in. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<int32> GetBench() const;
	/** Against wild creatures the player may run instead of sending somebody out for one that fainted, once for each.
	 *  If that fails, somebody has to come in. Read GetNewLog afterwards. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") bool CanRunInstead(int32 Slot) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void RunInstead(int32 Slot);
	/** Battle style "Shift" (UAshveilGameSubsystem::bOffersShift): the name of the creature the opponent is about to send in. The player may
	 *  switch first, and the battle waits for AnswerShift. Empty when nothing is asked. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") FString GetShiftOffer() const;
	/** PartyIndex: who comes in, one of GetBench, or -1 to stay. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void AnswerShift(int32 PartyIndex = -1);
	/** Answers GetPendingReplacements for one slot. A turn that was waiting goes on from there, so read GetNewLog afterwards. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ReplaceFainted(int32 Slot, int32 PartyIndex);

	/** TargetSide/TargetSlot only matter in doubles for single-target moves; -1 = default target.
	 *  SwitchInAfter: for a move that switches the user out (MoveSwitchesUser), the party index to bring in without asking; -1 = ask after the hit
	 *  through GetPendingReplacements, as the games do. bMegaEvolve, bZMove and bTerastallize: only one of them, and only where
	 *  CanMegaEvolve, GetZMoves or CanTerastallize says so; a Z-Move's MoveIndex counts in the list GetZMoves gives. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseMove(int32 Slot, int32 MoveIndex, int32 TargetSide = -1, int32 TargetSlot = -1, bool bMegaEvolve = false, bool bZMove = false, int32 SwitchInAfter = -1, bool bTerastallize = false);
	/** Whether the creature in this slot could Mega Evolve or Terastallize as it uses a move this turn: show the button only then. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") bool CanMegaEvolve(int32 Slot) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") bool CanTerastallize(int32 Slot) const;
	/** What the held crystal would make of each move, by name ("" for a move it does nothing for); empty when there is no Z-Move to use now. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") TArray<FString> GetZMoves(int32 Slot) const;
	/** True when this move switches the user out afterwards (U-turn style). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") bool MoveSwitchesUser(int32 Slot, int32 MoveIndex) const;
	/** True when the creature in this slot gets no command this turn (recharging after Hyper Beam, or locked
	 *  into a two-turn move or a rampage): skip its menu and call ChooseMove(Slot, 0); the core does the rest. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") bool SkipsCommand(int32 Slot) const;
	/** False when the creature is trapped (Mean Look, binding moves...): hide Switch and Run. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") bool CanSwitchOut(int32 Slot) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseSwitch(int32 Slot, int32 PartyIndex);
	/** Why an item from the bag would be of no use now, as a line to show, or empty when it can be chosen: ask before ChooseItem and ChooseCatch.
	 *  PartyIndex: whom it is for; MoveIndex: which of its moves, for an Ether; TargetSlot: which foe a ball is thrown at (-1: whoever stands). */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") FString WhyItemFails(int32 Slot, const FString& ItemId, int32 PartyIndex = -1, int32 MoveIndex = -1, int32 TargetSlot = -1) const;
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseItem(int32 Slot, const FString& ItemId, int32 PartyIndex, int32 MoveIndex = -1);
	/** Throwing a ball is all the player's side does that turn: once it is chosen, go straight on to CommitTurn. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseCatch(int32 Slot, const FString& BallItemId, int32 TargetSlot = -1);
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseRun(int32 Slot);
	/** Call out to the creature in the slot: ends Hyper Mode, wakes a sleeper, or else sharpens its aim. Offer it in place of Run in trainer battles. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ChooseCall(int32 Slot);
	/** True when every living player slot has an action. */
	UFUNCTION(BlueprintPure, Category = "Ashveil|Battle") bool AllActionsChosen() const;
	/** For an expert opponent (aiTier 3), who needs up to about a second for a turn: call it every frame while the player is choosing, so that
	 *  CommitTurn doesn't have to do all of it at once. Does nothing for other opponents. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void ThinkAhead(float Milliseconds = 4.f);
	/** Runs the turn; the foe's actions come from the AI at the trainer's aiTier. Items leave the bag here, and whatever turns out not to be
	 *  used up (someone else ended the battle first) is put back. */
	UFUNCTION(BlueprintCallable, Category = "Ashveil|Battle") void CommitTurn();

	void PutBackUnused();

	std::shared_ptr<FAshveilBattleImpl> Impl;
	UPROPERTY() TObjectPtr<class UAshveilGameSubsystem> Owner;
	bool bFinished = false;
};
