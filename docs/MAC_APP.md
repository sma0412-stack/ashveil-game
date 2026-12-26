# Playing the prototype on a Mac

`Ashveil-mac-arm64.zip` holds `Ashveil.app`, the browser prototype wrapped as a desktop app for Apple Silicon Macs (M1, M2, M3, M4). It covers the opening: the Underlevels, Hearthfall, the Wellspring outer terminal, Verdant Hollow and its Keeper. The art is still placeholder shapes except for the creatures that have sprites in `assets/sprites/`. It uses about 370 MB of disk and a few hundred MB of memory, which is fine on an 8 GB machine.

## Opening it the first time

The app is not signed with an Apple Developer ID (that needs a paid Apple account), so macOS will refuse to open it the first time with a message about Apple not being able to check it. Do one of these once:

1. Unzip it and drag `Ashveil.app` into Applications. Double-click it and dismiss the warning. Then open System Settings, Privacy & Security, scroll down to the line about Ashveil being blocked, click **Open Anyway** and confirm with your password.
2. Or in Terminal: `xattr -dr com.apple.quarantine /Applications/Ashveil.app` and then open it normally.

On older macOS versions, right-clicking the app and choosing Open also works. On macOS 15 (Sequoia) and later that shortcut was removed, so use one of the two ways above. I could not test this on a real Mac from the build machine; if it says the app "is damaged", run `codesign --force --deep -s - /Applications/Ashveil.app` in Terminal and try again.

## Controls

| Key | Action |
| --- | --- |
| Arrow keys or WASD | Move (free movement, diagonals work) |
| Shift (hold) | Run |
| Z, Enter or Space | Talk, confirm, advance text |
| X or Backspace | Back |
| M or Escape | Menu (party, bag, save, load) |
| In battle, on the move list: M | Toggle Mega Evolution when available |
| In battle, on the move list: C | Toggle Z-Move when available |

A game controller works too: left stick or d-pad moves, A confirms, B goes back (hold to run), Start opens the menu.

Mouse, touchpad and touch screens work everywhere. Hover a row to highlight it and click to choose
it; right-click (two-finger click on a touchpad) goes back; the scroll wheel moves through lists.
On the field, hold the pointer down to walk toward it (far away runs), and tap close to yourself to
turn that way and talk or interact.

The game starts on one screen, played with the keyboard or a gamepad. Menu > Settings has two
switches, both remembered: "Screens" (or F2) adds a second screen below like the dual-screen
handhelds, with the area map, your party, big battle buttons and a d-pad; "Mouse & touch" turns on
clicking, tapping and walking with the pointer (described above). Both are off by default.

The window opens in the shape of one screen and takes the shape of two when the second one is turned on.

Saves are kept by the app itself (one slot, from the menu). They survive closing the app and updating it.

For trying out battles there is a test menu: F9 on the field, or Menu > Debug. It can swap the party for a random team, start a fight
against a random team, any trainer, two trainers at once or a boss that calls for help, choose the battle field all fights start on, and
hand out any item.

## Windows

`Ashveil-windows-x64.zip` holds the same game for 64-bit Windows. Unzip the whole folder (don't run it from inside
the zip) and double-click `Ashveil.exe`. Windows SmartScreen will warn that the app isn't signed: click "More info",
then "Run anyway". It was built on Linux and not tested on a real Windows machine. Each zip carries a short
"READ ME FIRST" text with these steps.

## Building it yourself

From the repo root on a Mac with Node.js 20 or newer:

```bash
npm install
npm run build
cd desktop && npm install && npm run package:mac   # or npm run package:win
codesign --force --deep -s - out/Ashveil-darwin-arm64/Ashveil.app
```

The app appears in `desktop/out/Ashveil-darwin-arm64/`. The `codesign` line gives it the local ("ad-hoc") signature Apple Silicon needs. The zip that was sent to you was built and ad-hoc signed on Linux with `rcodesign`.
