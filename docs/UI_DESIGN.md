# Ashveil UI design (battle, party, summary)

This is the reference for rebuilding the prototype's screens in Unreal (UMG). The browser
prototype is the source of truth: `src/ui/gfx.ts` holds the palette and drawing helpers,
`src/ui/battleScene.ts` the battle screen, `src/ui/party.ts` the party and summary screens.
When this file and the code disagree, the code wins and this file should be fixed.

## Canvas and scale

Every layout number below is in logical pixels on a 480 x 320 screen (3:2). The prototype draws
at twice that (960 x 640) so text stays sharp. In UMG, put the screens in a Scale Box or use a
DPI curve that maps 480 logical pixels to the viewport width; on 16:9 the battle backdrop should
extend sideways, while the panels stay anchored to the bottom centre.

Font: the prototype uses a system sans (Trebuchet MS, then Segoe UI, then Verdana). Pick one
licensed font for Unreal; sizes are 9 to 15 logical px. Labels drawn over the battle scene use
white text with a 3 px dark outline (`rgba(10,14,22,0.85)`), which in UMG is the font's outline
setting.

## Palette

| Name | Value | Used for |
| --- | --- | --- |
| ink | `#1b2230` | Text on light panels |
| paper | `#f6f3ea` | Light panel fill |
| frame | `#2c3a4f` | Panel borders |
| boxDark / boxDarker | `#263243` / `#1a2331` | Battle command and message boxes (gradient) |
| text / textDim | `#f3f6fb` / `#a9b6c9` | Text on dark panels |
| accent | `#ffcf4a` | Level numbers, headings, the "HP" label |
| HP high / mid / low | `#5be37a`-`#2fb457`, `#ffd84a`-`#e0a81c`, `#ff6a5a`-`#d0362b` | HP bar gradients; mid below 50%, low below 20% |
| exp | `#6fc3ff`-`#2f8fe0` | Exp bar |
| male / female | `#5aa8ff` / `#ff7aa8` | Gender marks |

Type colours are the common community palette (`TYPE_COLORS` in `gfx.ts`). A type with no entry
(a custom Ashveil type) gets a colour derived from its name, so new types never need code. Status
badges are 28 x 12 with the labels PSN, TOX, BRN, PAR, SLP, FRZ, FNT (`STATUS_STYLE`).

## Battle screen

Layers, back to front: backdrop (picked by the map's `battleBackdrop` in `world.json`: field,
forest, cave, town, industrial, shrine), two ground platforms, the creatures (player side seen
from the back, bottom left; foes from the front, top right), weather overlay, move effects, the
info boxes, the party ball row, a white flash for critical hits.

The bottom band starts at y = 244 (`BOX_Y`) and is 72 px tall.

- Message box: the full width. Text types out at 75 characters per second; A finishes the line,
  a second A advances. A small arrow blinks when the line is done.
- Command box: the right 230 px, a 2 x 2 grid of 100 x 26 buttons: FIGHT (red), BAG (amber),
  PARTY (green), RUN (blue, greyed when running is not allowed). The prompt "What will X do?"
  sits on the left.
- Move list: the left 330 px, 2 x 2 buttons 150 x 26 tinted by move type, PP on each. The right
  panel shows the selected move's type, category (physical orange, special blue, status grey),
  PP, power and accuracy. Mega and Crystal toggles are listed under the moves.
- Info boxes: foe at the top left, player at the right above the band. Name, gender, level,
  status badge, HP bar; the player's box also shows HP numbers and an exp bar. Bosses show their
  shield pips.

## Cursor memory

Each creature remembers its last action for the whole session. The command cursor opens on that
action's button; Fight opens on the same move whatever slot it is in now; Bag opens on the same
item. Pressing A repeatedly therefore repeats the last action, as in the mainline games.

## Animation timings

| Event | Duration | Notes |
| --- | --- | --- |
| Send-out | 0.45 s | Grows from a point with a white tint fading out |
| Faint | 0.55 s | Sinks below the platform and fades |
| Physical move | 0.6 s | User lunges toward the target; impact at 35% |
| Special move | 0.75 s | Particles stream from user to target; impact at 55% |
| Status move | 0.7 s | Effect on the target (or an aura on the user for self moves) |
| Screen shake | 0.35 s | Ground and Rock moves and moves with power 110 or more |
| Stat change | 0.7 s | Arrows rising (red) or falling (blue) |
| Status inflicted | 0.6 s | Rings in the status colour |
| Heal | 0.7 s | Green sparkles rising |
| Critical hit | 0.18 s | White flash |

HP bars drain at the move's impact time, not when the line appears, and the drain is part of the
line that caused it. A creature appears on the line that sends it out, and disappears on its own
"fainted!" line.

## Party screen

Six slots in a 2 x 3 grid (each 222 x 62, rounded 9 px) over a teal background with faint
diagonal bands. Slot colour: blue normally, green for creatures on the field, dark red for
fainted ones. Each slot has the icon on a small shadow disc (the selected one hops), a yellow dot
when it holds an item, name, gender, level, status badge, HP bar and numbers. The bottom bar has
the prompt on the left and a red CANCEL button on the right (left out when a choice is required,
such as replacing a fainted creature).

Choosing a creature opens a menu in the bottom-right corner:

- Outside battle: Summary, any field move it knows (from `progression.json` `fieldMoves`),
  Switch (then choose where it goes; the first slot leads in battle), Item (Give / Take /
  Cancel), Cancel. Give lists holdable items from the bag; giving to a creature that already
  holds something puts the old item back in the bag.
- In battle: Shift (or Send Out when replacing), Summary, Cancel. Using an item from the bag
  picks the target directly.

## Summary screen

The left 180 px shows the creature on a pedestal over a background tinted by its first type,
with name, level, gender, types, status and held item. The right side has three tabs, switched
with left and right; up and down step through the party.

- INFO: dex number, species, original trainer, ID No. (5 digits), exp points, exp to next level
  with a bar, nature with the raised and lowered stats, ability with its description, where and
  at what level it was met, friendship in words.
- STATS: each stat's value, a base-stat bar (green 100+, yellow 70+, red below), IV (31 shown in
  red), EV, and arrows for the nature's raised (red) and lowered (blue) stat. Base total and EV
  total out of 510 below.
- MOVES: four rows with type, name and PP. A enters the list to read a move's category, power,
  accuracy and description; outside battle, A picks a move up and A again swaps it with another.

## Sprites

`SpriteCache` in `src/render/sprites.ts` looks for a custom sprite first (`assets/sprites/{id}.png`,
`{id}-female.png`, `{id}-back.png`), then the downloaded reference sprites, then the base form's,
then a coloured placeholder. Sprites are cropped to their visible pixels and stood on their feet.
The reference sprites downloaded by `tools/fetch-sprites.mjs` are not in git and are not for
release (see `OPEN_QUESTIONS.md` item 7).
