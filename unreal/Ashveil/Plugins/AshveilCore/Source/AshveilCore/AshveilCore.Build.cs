using System.IO;
using UnrealBuildTool;

// Builds the plain C++ core (copied from cpp/ by tools/sync-unreal.mjs) as an Unreal module.
// The core does not include any Unreal headers, so it is built without the shared PCH and without
// unity batching: that keeps Unreal's macros (check, verify, ...) out of its source files.
public class AshveilCore : ModuleRules
{
	public AshveilCore(ReadOnlyTargetRules Target) : base(Target)
	{
		PCHUsage = PCHUsageMode.NoPCHs;
		bUseUnity = false;
		bEnableExceptions = true;
		CppStandard = CppStandardVersion.Cpp20;

		PublicIncludePaths.Add(Path.Combine(ModuleDirectory, "Public"));
		PublicDependencyModuleNames.Add("Core");
	}
}
