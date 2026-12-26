# Prompt for continuing the project with Claude

Paste everything between the two lines below as the first message in a new Claude Code session
started inside the cloned repository folder (`claude` in a terminal opened in `ashveil-game`, or the
Claude desktop app's Code tab pointed at that folder). Replace the bracketed parts first.

It is written for a Claude Pro plan: it keeps sessions short and avoids reading large files whole,
because Pro has tighter usage limits than Max.

---

You're picking up an existing game project that another developer started with Claude's help. I'm
the new lead developer. My Unreal Engine version is [5.x]. I'm on Windows [10/11] with Visual Studio
[2022] and I use Blender for 3D art. My experience: [e.g. "comfortable in Unreal Blueprints, new to
C++" / "experienced C++"].

**Before doing anything else**, read these files in this order and nothing more yet:

1. `CLAUDE.md` (project rules, layout, commands, gotchas)
2. `docs/UNREAL_HANDOFF.md` (how the Unreal project is put together and its honest status)
3. `docs/OPEN_QUESTIONS.md` (decisions that are still open)
4. `docs/battle-mechanics-audit.md` (what the battle engine covers and what it doesn't)

Then give me a short summary (under 15 lines) of what you understood, and stop and wait for me.

**Ground rules for the whole project:**

- The architecture rule in `CLAUDE.md` is absolute: no official franchise names, stats, moves,
  abilities or art hardcoded in code or tests. Behaviour comes from data fields and generic hooks;
  tests use the invented fixtures in `tests/fixtures/data`.
- Never read `data/species.json` (3 MB) or other large JSON whole. Check size with `wc -c`, then
  search with `grep`, `jq` or a short `node -e` script.
- Never edit `unreal/Ashveil/Plugins/AshveilCore/` or `unreal/Ashveil/Content/GameData/`. They are
  copies. Edit `cpp/` and `data/`, then run `npm run unreal:sync`.
- A battle rule change goes: TypeScript + test, `npm run cpp:generate` (the C++ battle engine is written from the
  TypeScript), then `npm run conformance:export`, `npm run cpp:test`, `npm run unreal:sync`, `npm test`. Creatures, scripts,
  saves, evolution and encounters exist twice (`src/` and `cpp/src/`): change both.
- Don't name any C++ symbol `check`, `verify`, `ensure`, `checkf`, `PI` or `TEXT` (Unreal macros).
- Work in small steps. After each step: run the relevant tests, show me the result, commit with a
  clear message. Don't start a second task before the first is committed.
- When you're not sure how a mechanic works in the mainline games or Showdown, say so and how sure
  you are; don't guess silently. Note uncertainties in `docs/battle-mechanics-audit.md`.
- You can't run the Unreal editor yourself. When something needs the editor, give me exact
  click-by-click steps, then wait for me to report what happened (paste the Output Log or the
  compiler errors).
- Keep `CLAUDE.md` and `docs/UNREAL_HANDOFF.md` up to date when you change how things work.
- To save usage: don't re-read files you've already read this session unless they changed, prefer
  targeted searches, and when the conversation gets long, tell me so I can start a fresh session
  (`/clear`) with this prompt again.

**First tasks, in order** (do one, then wait for my go-ahead):

1. Help me get the project compiling in my Unreal version. Walk me through section 2 of
   `docs/UNREAL_HANDOFF.md`. When I paste build errors, fix them in the right place (core errors in
   `cpp/` then sync; wrapper errors in `unreal/Ashveil/Source`). Note each fix in the handoff doc.
2. Once it compiles and Play works: make a Blueprint child of `AAshveilCharacter` and a test level
   with a floor, and confirm movement feels right. Then replace the code-created input with real
   Input Action / Mapping Context assets if I want that.
3. Build the first playable map in Unreal from `GetMapJson` of the start map: floor layout, NPC
   actors (with ids matching the data), trigger volumes and warps, wired to the subsystem's
   script, trigger and encounter functions as described in section 4 of the handoff doc.
4. A dialogue widget (UMG) that drives `StartNpcScript` / `ResumeScript`.
5. A basic battle UI widget driven by `UAshveilBattleSession`.
6. After that, ask me what to do next: art pipeline from Blender, more maps, or the missing battle
   mechanics from the audit.

---

## Notes for the person sending this

- The friend needs his own Claude subscription. Claude Code comes with Pro as far as I know, with
  lower usage limits than Max; check Anthropic's current plan page to be sure.
- Claude Code reads `CLAUDE.md` automatically at the start of each session, so even without this
  prompt it gets the core rules. The prompt adds the order of work and the Pro-friendly habits.
- Claude Code on the web (cloud sessions) can work on `cpp/`, `src/`, `data/` and the tests, but it
  can't run Unreal. Unreal work needs Claude Code running on the friend's own PC.
