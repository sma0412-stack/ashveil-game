# Ashveil on Windows (test build)

`Ashveil-windows-x64.zip` is the same game as the Mac app, packaged with Electron for 64-bit
Windows 10 and 11. It is not signed, so Windows warns about it the first time.

## For the tester

1. Right-click the zip and choose **Extract All**. Run it from the extracted folder, not from
   inside the zip.
2. Open the folder and double-click **Ashveil.exe**.
3. If a blue "Windows protected your PC" box appears, click **More info**, then **Run anyway**.
   This happens because the build has no paid code-signing certificate.
4. Controls: arrow keys or WASD to move, Z or Enter to confirm, X or Escape to go back, M for the
   menu, hold Shift to run. A standard gamepad works too. Menu > Settings can turn on the mouse
   (click rows, right-click to go back, hold on the field to walk) and a two-screen layout (scene
   on top, touch panel below; F2 also switches). Both are off by default.

The test menu for trying out battles is on F9 (or Menu > Debug); `MAC_APP.md` says what it can do.

Saves are kept in the app's own storage, separate from any browser.

## Building it

From the repo root, on any OS (it was built on Linux):

```bash
npm run build
cd desktop && npm install && npm run package:win
```

The result is `desktop/out/Ashveil-windows-x64.zip`. Like the Mac build, it includes whatever is
in `assets/`, so a local copy with the downloaded reference sprites must stay private
(`OPEN_QUESTIONS.md` item 7).
