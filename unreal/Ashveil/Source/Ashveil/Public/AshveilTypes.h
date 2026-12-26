// Blueprint-visible copies of core data. The core (AshveilCore plugin) works in std::string and
// its own structs; these are the shapes Blueprints and UI widgets read.
#pragma once

#include "CoreMinimal.h"
#include "AshveilTypes.generated.h"

USTRUCT(BlueprintType)
struct FAshveilMoveView
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Id;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Name;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Type;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Category;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 Power = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 PP = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 MaxPP = 0;
};

USTRUCT(BlueprintType)
struct FAshveilCreatureView
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Uid;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString SpeciesId;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Name;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 Level = 1;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 HP = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 MaxHP = 0;
	/** brn, par, psn, tox, slp, frz, or empty. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Status;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> Types;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Ability;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Item;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Gender;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FAshveilMoveView> Moves;
	/** In battle only: stat stages etc. are not exposed yet. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bActive = false;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 BossShields = 0;
	/** In battle: 0 for the creatures of the side's first trainer (the player's own on side 0), 1 for those of whoever fights beside them. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 Team = 0;
};

UENUM(BlueprintType)
enum class EAshveilScriptStatus : uint8
{
	Waiting,
	Done,
	Aborted
};

UENUM(BlueprintType)
enum class EAshveilRequestKind : uint8
{
	None,
	Say,
	Choice,
	Battle,
	BossBattle,
	Warp,
	Shop,
	/** Somewhere to prepare: see Service. Show the screen, then ResumeScript(0). */
	Service,
	/** A trainer's team to look at (TrainerId, GetTrainerSheet), then ResumeScript(0). */
	Sheet,
	/** Something for the eye (Effect): "shake" the camera, a "flash", "dark" until "light". ResumeScript(0) when it has been shown. */
	Effect
};

/** What a running story script wants the game to do next. Answer it with ResumeScript. */
/** One quest in the log (see data/quests.json and ashveil::questStatuses). */
USTRUCT(BlueprintType)
struct FAshveilQuestView
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Id;
	/** "main" or "side". */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Kind;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Title;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Summary;
	/** "hidden", "active" or "complete". Hidden quests are not shown in the log. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString State;
	/** Text of every step; only show the done ones and the next one, so the log does not spoil the story. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> Steps;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<bool> StepDone;
	/** Index of the step to do now, -1 when complete. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 NextStep = -1;
};

USTRUCT(BlueprintType)
struct FAshveilScriptRequest
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") EAshveilScriptStatus Status = EAshveilScriptStatus::Done;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") EAshveilRequestKind Kind = EAshveilRequestKind::None;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Text;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Speaker;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> Options;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString TrainerId;
	/** Battle: a trainer who fights beside the first. Battle and BossBattle: one who fights beside the player. Pass both on as they are, empty or not. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString SecondTrainerId;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString PartnerId;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString BossId;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Map;
	/** Shop: the shop id in progression.json. Show the shop, then ResumeScript(0). */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString ShopId;
	/** Service: "remember" (GetRememberableMoves, LearnMove), "catchUp" (CatchUp) or "train" (Train). */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Service;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Effect;
	/** Remembering: the moves its line hands down count too. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bInherited = false;
	/** Tile coordinates from the data (1 tile = AshveilTileSize Unreal units). */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FVector2D Tile = FVector2D::ZeroVector;
};

USTRUCT(BlueprintType)
struct FAshveilFastTravelTarget
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Node;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Map;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FVector2D Tile = FVector2D::ZeroVector;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Name;
};

UENUM(BlueprintType)
enum class EAshveilWaystoneKind : uint8
{
	Blocked,
	NoCarrier,
	Ready
};

USTRUCT(BlueprintType)
struct FAshveilWaystoneResult
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") EAshveilWaystoneKind Kind = EAshveilWaystoneKind::Blocked;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Node;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Text;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bNewlyAttuned = false;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FAshveilFastTravelTarget> Targets;
};

USTRUCT(BlueprintType)
struct FAshveilEvolution
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Uid;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString FromSpecies;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString ToSpecies;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> LearnedMoves;
	/** Moves it could have learned but it already knows four: ask the player, then call TeachMove. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> OfferedMoves;
};

/** A creature that already knows four moves reached a new one. Ask "forget which move?" and call TeachMove, or skip. */
USTRUCT(BlueprintType)
struct FAshveilMoveOffer
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Uid;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString MoveId;
};

/** One kind of thing in the bag. */
USTRUCT(BlueprintType)
struct FAshveilBagItem
{
	GENERATED_BODY()
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Id;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Name;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Description;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 Count = 0;
	/** Its pocket in battle: "medicine" and "battle" (for ChooseItem), "orb" (for ChooseCatch), or empty when it is no use there. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString Pocket;
	/** It is for one move of the creature (an Ether): ask which one and pass it on as MoveIndex. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bForOneMove = false;
	/** It works again and again (a flute). */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bReusable = false;
};

/** What came of using an item outside battle (UseItem). */
USTRUCT(BlueprintType)
struct FAshveilItemResult
{
	GENERATED_BODY()
	/** False: it would have done nothing and is still in the bag. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bUsed = false;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> Messages;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FAshveilEvolution> Evolutions;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FAshveilMoveOffer> MoveOffers;
};

/** What happened when a battle was closed with FinishBattle. */
USTRUCT(BlueprintType)
struct FAshveilBattleOutcome
{
	GENERATED_BODY()
	/** Player won, fled successfully or caught the foe. Feed this to ResumeScript for scripted battles. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bWon = false;
	/** The whole team fainted: the subsystem has already healed the party, taken the money a loss costs (MoneyLost) and moved the saved position to the respawn point. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bWhitedOut = false;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FString RespawnMap;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") FVector2D RespawnTile = FVector2D::ZeroVector;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") bool bCaught = false;
	/** Lines to show once the battle screen is gone: who joined the team or went to the box, what was found, money. */
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FString> Messages;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 MoneyGained = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") int32 MoneyLost = 0;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FAshveilEvolution> Evolutions;
	UPROPERTY(BlueprintReadOnly, Category = "Ashveil") TArray<FAshveilMoveOffer> MoveOffers;
};
