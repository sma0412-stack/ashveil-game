using UnrealBuildTool;

public class Ashveil : ModuleRules
{
	public Ashveil(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.UseExplicitOrSharedPCHs;
		// The core reports bad save files and data errors with C++ exceptions.
		bEnableExceptions = true;

		PublicDependencyModuleNames.AddRange(new string[] { "Core", "CoreUObject", "Engine", "InputCore", "EnhancedInput", "AshveilCore" });
	}
}
