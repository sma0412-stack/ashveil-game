// Player character with the prototype's overworld feel (analog walk, hold to run, quick ease in/out,
// fixed tilted camera that trails slightly behind and looks ahead), the style of the HD-2D games.
// Input is created in code so the project runs before anyone makes Input Action assets; replace it
// with assets in the editor whenever you like (see docs/UNREAL_HANDOFF.md).
#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "GameFramework/GameModeBase.h"
#include "AshveilCharacter.generated.h"

class UCameraComponent;
class USpringArmComponent;
class UInputAction;
class UInputMappingContext;
struct FInputActionValue;

UCLASS()
class ASHVEIL_API AAshveilCharacter : public ACharacter
{
	GENERATED_BODY()

public:
	AAshveilCharacter();

	/** Tiles per second (1 tile = 100 units). Prototype values: walk 4.5, run 7.5. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Movement") float WalkTilesPerSecond = 4.5f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Movement") float RunTilesPerSecond = 7.5f;
	/** Seconds to reach full speed / to stop. Prototype: 0.06 / 0.05. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Movement") float AccelTime = 0.06f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Movement") float DecelTime = 0.05f;
	/** Stick tilt below this is ignored (radial dead zone). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Movement") float StickDeadZone = 0.2f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Camera") float CameraDistance = 1400.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Camera") float CameraPitch = -38.f;
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Camera") float CameraFOV = 30.f;
	/** How far ahead (seconds of travel) the camera leads the player. Prototype: 0.25. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Ashveil|Camera") float LookAheadSeconds = 0.25f;

	/** Fired when the player presses the interact button (Z / Enter / gamepad A). Hook NPC talk here. */
	UFUNCTION(BlueprintImplementableEvent, Category = "Ashveil") void OnInteract();
	/** Fired by the menu button (M / gamepad Start). */
	UFUNCTION(BlueprintImplementableEvent, Category = "Ashveil") void OnMenu();

	UFUNCTION(BlueprintPure, Category = "Ashveil") bool IsRunning() const { return bRunHeld; }

protected:
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;
	virtual void SetupPlayerInputComponent(UInputComponent* PlayerInputComponent) override;

	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Ashveil") TObjectPtr<USpringArmComponent> CameraBoom;
	UPROPERTY(VisibleAnywhere, BlueprintReadOnly, Category = "Ashveil") TObjectPtr<UCameraComponent> Camera;

private:
	void BuildInput();
	void ApplyMovementSettings();
	void Move(const FInputActionValue& Value);
	void RunStarted(const FInputActionValue& Value) { bRunHeld = true; ApplyMovementSettings(); }
	void RunStopped(const FInputActionValue& Value) { bRunHeld = false; ApplyMovementSettings(); }
	void Interact(const FInputActionValue& Value) { OnInteract(); }
	void Menu(const FInputActionValue& Value) { OnMenu(); }

	UPROPERTY() TObjectPtr<UInputMappingContext> Mapping;
	UPROPERTY() TObjectPtr<UInputAction> MoveAction;
	UPROPERTY() TObjectPtr<UInputAction> RunAction;
	UPROPERTY() TObjectPtr<UInputAction> InteractAction;
	UPROPERTY() TObjectPtr<UInputAction> MenuAction;
	bool bRunHeld = false;
};

UCLASS()
class ASHVEIL_API AAshveilGameMode : public AGameModeBase
{
	GENERATED_BODY()
public:
	AAshveilGameMode();
};
