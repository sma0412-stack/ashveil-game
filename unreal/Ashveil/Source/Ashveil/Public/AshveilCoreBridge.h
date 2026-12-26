// Include this (not the core headers directly) from Unreal code that needs the C++ core.
// It silences warnings Unreal's stricter settings raise inside third-party code (nlohmann/json),
// and converts between FString and the core's UTF-8 std::string.
#pragma once

#include "CoreMinimal.h"

THIRD_PARTY_INCLUDES_START
#include "ashveil/ai.h"
#include "ashveil/battle.h"
#include "ashveil/training.h"
#include "ashveil/world.h"
THIRD_PARTY_INCLUDES_END

namespace AshveilBridge
{
	inline std::string ToStd(const FString& S)
	{
		FTCHARToUTF8 Conv(*S);
		return std::string(Conv.Get(), Conv.Length());
	}

	inline FString ToF(const std::string& S)
	{
		FUTF8ToTCHAR Conv(S.data(), static_cast<int32>(S.size()));
		return FString(Conv.Length(), Conv.Get());
	}
}
