#include "AshveilCharacter.h"

#include "Camera/CameraComponent.h"
#include "Components/CapsuleComponent.h"
#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "Engine/LocalPlayer.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/SpringArmComponent.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "InputCoreTypes.h"

AAshveilCharacter::AAshveilCharacter()
{
	PrimaryActorTick.bCanEverTick = true;

	// Face the way you move; the camera never turns with the player.
	bUseControllerRotationPitch = false;
	bUseControllerRotationYaw = false;
	bUseControllerRotationRoll = false;
	UCharacterMovementComponent* Move = GetCharacterMovement();
	Move->bOrientRotationToMovement = true;
	Move->RotationRate = FRotator(0.f, 1440.f, 0.f);
	Move->BrakingFrictionFactor = 0.f;  // stop with a constant deceleration (DecelTime), like the prototype
	Move->GroundFriction = 12.f;        // high friction = sharp turns without sliding
	Move->bConstrainToPlane = false;

	CameraBoom = CreateDefaultSubobject<USpringArmComponent>(TEXT("CameraBoom"));
	CameraBoom->SetupAttachment(RootComponent);
	CameraBoom->SetUsingAbsoluteRotation(true);
	CameraBoom->bDoCollisionTest = false;
	CameraBoom->bEnableCameraLag = true;
	CameraBoom->CameraLagSpeed = 6.f;  // prototype camera follow rate

	Camera = CreateDefaultSubobject<UCameraComponent>(TEXT("Camera"));
	Camera->SetupAttachment(CameraBoom, USpringArmComponent::SocketName);
	Camera->bUsePawnControlRotation = false;

	BuildInput();
}

void AAshveilCharacter::BuildInput()
{
	MoveAction = CreateDefaultSubobject<UInputAction>(TEXT("IA_Move"));
	MoveAction->ValueType = EInputActionValueType::Axis2D;
	RunAction = CreateDefaultSubobject<UInputAction>(TEXT("IA_Run"));
	InteractAction = CreateDefaultSubobject<UInputAction>(TEXT("IA_Interact"));
	MenuAction = CreateDefaultSubobject<UInputAction>(TEXT("IA_Menu"));
	Mapping = CreateDefaultSubobject<UInputMappingContext>(TEXT("IMC_Overworld"));

	// Keys give X (right) / Y (up the screen). Swizzle moves a key's value onto Y; Negate flips it.
	auto MapDir = [this](FKey Key, bool bVertical, bool bNegative, const TCHAR* Tag)
	{
		FEnhancedActionKeyMapping& M = Mapping->MapKey(MoveAction, Key);
		if (bVertical) M.Modifiers.Add(CreateDefaultSubobject<UInputModifierSwizzleAxis>(*FString::Printf(TEXT("Swizzle_%s"), Tag)));
		if (bNegative) M.Modifiers.Add(CreateDefaultSubobject<UInputModifierNegate>(*FString::Printf(TEXT("Negate_%s"), Tag)));
	};
	MapDir(EKeys::W, true, false, TEXT("W"));
	MapDir(EKeys::S, true, true, TEXT("S"));
	MapDir(EKeys::A, false, true, TEXT("A"));
	MapDir(EKeys::D, false, false, TEXT("D"));
	MapDir(EKeys::Up, true, false, TEXT("Up"));
	MapDir(EKeys::Down, true, true, TEXT("Down"));
	MapDir(EKeys::Left, false, true, TEXT("Left"));
	MapDir(EKeys::Right, false, false, TEXT("Right"));
	MapDir(EKeys::Gamepad_DPad_Up, true, false, TEXT("PadUp"));
	MapDir(EKeys::Gamepad_DPad_Down, true, true, TEXT("PadDown"));
	MapDir(EKeys::Gamepad_DPad_Left, false, true, TEXT("PadLeft"));
	MapDir(EKeys::Gamepad_DPad_Right, false, false, TEXT("PadRight"));
	{
		FEnhancedActionKeyMapping& Stick = Mapping->MapKey(MoveAction, EKeys::Gamepad_Left2D);
		UInputModifierDeadZone* Dead = CreateDefaultSubobject<UInputModifierDeadZone>(TEXT("StickDeadZone"));
		Dead->Type = EDeadZoneType::Radial;
		Dead->LowerThreshold = StickDeadZone;
		Stick.Modifiers.Add(Dead);
	}
	Mapping->MapKey(RunAction, EKeys::LeftShift);
	Mapping->MapKey(RunAction, EKeys::X);
	Mapping->MapKey(RunAction, EKeys::Gamepad_FaceButton_Right);
	Mapping->MapKey(InteractAction, EKeys::Z);
	Mapping->MapKey(InteractAction, EKeys::Enter);
	Mapping->MapKey(InteractAction, EKeys::SpaceBar);
	Mapping->MapKey(InteractAction, EKeys::Gamepad_FaceButton_Bottom);
	Mapping->MapKey(MenuAction, EKeys::M);
	Mapping->MapKey(MenuAction, EKeys::Gamepad_Special_Right);
}

void AAshveilCharacter::BeginPlay()
{
	Super::BeginPlay();
	CameraBoom->TargetArmLength = CameraDistance;
	CameraBoom->SetWorldRotation(FRotator(CameraPitch, 0.f, 0.f));
	Camera->SetFieldOfView(CameraFOV);
	ApplyMovementSettings();
}

void AAshveilCharacter::ApplyMovementSettings()
{
	const float Speed = (bRunHeld ? RunTilesPerSecond : WalkTilesPerSecond) * 100.f;
	UCharacterMovementComponent* Move = GetCharacterMovement();
	Move->MaxWalkSpeed = Speed;
	Move->MaxAcceleration = Speed / FMath::Max(AccelTime, 0.001f);
	Move->BrakingDecelerationWalking = Speed / FMath::Max(DecelTime, 0.001f);
}

void AAshveilCharacter::SetupPlayerInputComponent(UInputComponent* PlayerInputComponent)
{
	Super::SetupPlayerInputComponent(PlayerInputComponent);
	if (APlayerController* PC = Cast<APlayerController>(GetController()))
		if (UEnhancedInputLocalPlayerSubsystem* Sub = ULocalPlayer::GetSubsystem<UEnhancedInputLocalPlayerSubsystem>(PC->GetLocalPlayer()))
			Sub->AddMappingContext(Mapping, 0);

	if (UEnhancedInputComponent* In = Cast<UEnhancedInputComponent>(PlayerInputComponent))
	{
		In->BindAction(MoveAction, ETriggerEvent::Triggered, this, &AAshveilCharacter::Move);
		In->BindAction(RunAction, ETriggerEvent::Started, this, &AAshveilCharacter::RunStarted);
		In->BindAction(RunAction, ETriggerEvent::Completed, this, &AAshveilCharacter::RunStopped);
		In->BindAction(InteractAction, ETriggerEvent::Started, this, &AAshveilCharacter::Interact);
		In->BindAction(MenuAction, ETriggerEvent::Started, this, &AAshveilCharacter::Menu);
	}
}

void AAshveilCharacter::Move(const FInputActionValue& Value)
{
	FVector2D Input = Value.Get<FVector2D>();
	// keyboard diagonals add up to more than 1; a stick never does
	if (Input.SizeSquared() > 1.f) Input.Normalize();
	// The camera looks along +X, so "up the screen" is +X and "right" is +Y.
	AddMovementInput(FVector::ForwardVector, Input.Y);
	AddMovementInput(FVector::RightVector, Input.X);
}

void AAshveilCharacter::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	// lead the camera a little in the direction of travel
	const FVector Want = GetVelocity() * LookAheadSeconds;
	CameraBoom->TargetOffset = FMath::VInterpTo(CameraBoom->TargetOffset, FVector(Want.X, Want.Y, 0.f), DeltaSeconds, 6.f);
}

AAshveilGameMode::AAshveilGameMode()
{
	DefaultPawnClass = AAshveilCharacter::StaticClass();
}
