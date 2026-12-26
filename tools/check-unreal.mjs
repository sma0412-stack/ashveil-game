#!/usr/bin/env node
/**
 * Checks the hand-written Unreal code that talks to the C++ core (battle session and game subsystem) with an ordinary C++ compiler, against
 * small stand-ins for Unreal's own types (tools/unreal-stand-ins). It finds typos and calls that no longer fit the core. It is no
 * replacement for building the project in Unreal: what Unreal's own headers would object to isn't seen.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), ".."), src = join(root, "unreal", "Ashveil", "Source", "Ashveil");
const files = ["AshveilBattleSession.cpp", "AshveilGameSubsystem.cpp"];
// everything else those files include is empty here
const empty = ["Misc/FileHelper.h", "Misc/Paths.h", "HAL/PlatformFileManager.h", "UObject/Object.h", "Subsystems/GameInstanceSubsystem.h", "AshveilTypes.generated.h", "AshveilBattleSession.generated.h", "AshveilGameSubsystem.generated.h"];
const dir = mkdtempSync(join(tmpdir(), "unreal-check-"));
try {
  for (const f of empty) { mkdirSync(dirname(join(dir, f)), { recursive: true }); writeFileSync(join(dir, f), "#pragma once\n"); }
  const cxx = process.env.CXX || "c++";
  let failed = 0;
  for (const f of files) {
    const r = spawnSync(cxx, ["-std=c++20", "-fsyntax-only", "-Wall", "-Wextra", "-Wno-unknown-pragmas", "-include", "CoreMinimal.h", `-I${join(root, "tools", "unreal-stand-ins")}`, `-I${dir}`,
      `-I${join(src, "Public")}`, `-I${join(src, "Private")}`, `-I${join(root, "cpp", "include")}`, `-I${join(root, "cpp", "third_party")}`, join(src, "Private", f)], { encoding: "utf8" });
    if (r.error) throw r.error;
    if (r.status || /warning:/.test(r.stderr)) { failed++; console.error(r.stderr); }
  }
  console.log(failed ? `${failed} file(s) with problems.` : `Checked ${files.length} files.`);
  process.exitCode = failed ? 1 : 0;
} finally { rmSync(dir, { recursive: true, force: true }); }
