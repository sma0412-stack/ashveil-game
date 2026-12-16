# Field effects

Fields (terrains) are data in `fields.json` under `terrains`, described by `TerrainDef` and
`FieldModifiers` in `src/core/types.ts`. The system is modelled on Pokemon Rejuvenation's field
effects, as described on the Rejuvenation wiki (saved under `docs/reference/rejuvenation-fields/`,
CC BY-SA 4.0). No field, move or ability is named in engine code: every rule below is a data field,
and both engines (TypeScript and C++) read the same JSON.

## What is active at any moment

A battle has up to three active parts, read in this order:

1. The **field** itself (`battle.terrain`).
2. Its current **phase**, if the field cycles (`phases`).
3. An **overlay**, if one is on top (`battle.overlay`).

Every rule list is gathered from all three parts. Numeric multipliers stack by multiplying. For
`damageRoll` and similar single values, the last part that sets one wins, so an overlay beats its base.

An overlay contributes only its `overlay` block when it has one, and its top-level rules when it
doesn't. Rules a field should keep when it is an overlay (transitions included) must go in the
`overlay` block. This is how a terrain such as Electric Terrain can have one set of effects as a
full field and another when laid over a permanent field.

**Layers.** When a timed field replaces a permanent one, the permanent field is remembered. When the
timed field ends (turns run out, or a transition to `null`), the field underneath comes back with
"The X returned.".

**Overlays.** A field with `overlayable: true`, set while a non-overlayable field is active, becomes
the overlay instead of replacing it, unless the base field lists it in `blocksOverlays`. Setting a
new field clears the overlay when the new field blocks it or is itself overlayable.

## Rules on moves

All move rules take a `FieldFilter`. Every key given must match:

| Key | Meaning |
| --- | --- |
| `types`, `category`, `flags` | The move's type after every change, its category, any of its flags |
| `moveIds`, `exceptMoveIds` | Only these moves / never these moves |
| `notFlags`, `noContact` | None of these flags / the move doesn't make contact |
| `priority` | `"positive"` or `"negative"` |
| `user`, `target` | A `CreatureFilter` on the user or the target |
| `weather`, `noWeather` | Only in one of these weathers / only with no weather |

| Rule | Effect |
| --- | --- |
| `powerMods` | Base power x `multiplier`. Applied after other base power changes and before the Tera 60 floor. |
| `subTypes` | The move gains a second type whose effectiveness multiplies in (like Flying Press). Immunity comes from the main type only. |
| `typeChart` | Replaces chart cells: attacking type, defending type, multiplier. |
| `inverse` | Applied after `typeChart`: below 1 becomes 2, above 1 becomes 0.5. |
| `failMoves` | The move fails after "X used Y!". `message` may use `{name}` and `{field}`. |
| `moveOverrides` | Per move id: the listed move fields replace the move's own. |
| `transitions` | The move changes the field: `to` a field id, or `null` to end the top field. |
| `secondaryChanceMultiplier` | Multiplies every added-effect chance. |
| `damageRoll` | `"max"` or `"min"`: every damage roll is fixed. |

**Transitions** are checked before the move runs, so a damaging move that triggers one gets 1.3x
power (the wiki's Field_Effect page: "If a damaging move transforms a field into another field, its
base power gets boosted by 1.3x"). The
field changes after the move if it was used: on use for status moves, and only if it landed on
someone for damaging moves. That timing is my reading of the wiki, not confirmed.

**Combos** (`fieldCombos` at the top level of `fields.json`): two moves used one after the other, any
number of turns apart while the field doesn't change, create `field` for `turns` turns (a held item's
`extendsTurns` for that field wins, which is how the Amplifield Rock's 7 turns are written). Using
either move while that field is up resets its turns and prints `refreshMessage`. A field with `blocksCombos` stops them, and a
transition on the second move takes precedence over a combo.

## Rules on creatures

`CreatureFilter` keys: `types`, `notTypes`, `grounded`, `abilities`, `exemptAbilities`, `statuses`,
`hpAtMost` (fraction of max HP), `volatiles`, `exemptVolatiles`, `items`, `exemptItems`, `boosted`
(a stat stage above 0).

| Rule | Effect |
| --- | --- |
| `statMods` | Stat multipliers for creatures that pass the filter. |
| `statusImmunities` | `blocks` lists major statuses and volatile ids (`"confusion"`) that can't be given. |
| `abilityOverrides` | Per ability id: these hooks replace the ability's hooks of the same name. `null` turns the ability off. |
| `itemOverrides` | Per item id: these held-item fields replace the item's own. |
| `onSwitchIn` | `FieldRule`s applied to each creature as it enters. |
| `endOfTurn` | `FieldRule`s applied at the end of each turn. |

A `FieldRule` may also take `creature` (a `CreatureFilter`), `typeScaled` (damage scaled by the
effectiveness of a type against the creature, as with Stealth Rock) and `abilityMultipliers` (per
ability id, multiply the amount; 0 skips it).

## Rules on the battle

| Rule | Effect |
| --- | --- |
| `weatherTurns` | Weather started here lasts this many turns (after an explicit duration and held-item extensions). |
| `blocksWeather` | Weather ids, or `"all"`, that can't start. |
| `endsWeather` | Weather that ends when the field starts, and can't start while it is active (my interpretation). |
| `blocksFields` | No other field can be created, except by a boss (`force`). |
| `blocksOverlays` | These overlays can't be laid on top. |
| `pseudo` | Battle-wide effects (gravity, rooms) that count as active for as long as the field is. |

## Moves that read the field

The field's natural type is the overlay's, then the phase's, then the field's own `naturalType`.

| Move field | Effect |
| --- | --- |
| `typeByField.natural` | The move takes the natural type (Terrain Pulse); with no field it keeps its own type. `groundedOnly` and `powerMultiplier` work as for the weather and terrain maps. |
| `fieldType` effect | The user becomes the natural type (Camouflage), or `fallback` with no field. Fails if it already is that single type or is Terastallized. |
| `naturePower` | The move turns into the field's `naturePower` move, or this move id with no field. PP comes off the original slot, and a choice item locks the original slot. |
| `secretPower` | The move's added effects become the field's `secretPower` effect, when the field has one. |
| `clearsOverlay` | After use, any overlay is removed and the field under it stays (Defog, Ice Spinner, Steel Roller on the wiki). |

**Counted transitions.** A transition with `counter`, `add` (default 1) and `needs` changes the field
only once the uses add up ("Surf 3 times or Muddy Water twice" is two rules on one counter, adding 1
and 2, needing 3). Only the use that completes the count gets the 1.3x boost. Counters, and half-made
combos, start again whenever the field (not an overlay) changes, as the wiki's combo rule says.

**Messages.** A `powerMods` entry with a `message` prints it once per move, the first time the move
damages someone. A `moveOverrides` entry's `message` prints after "X used Y!".

## Validation

`GameData.validate()` reports a field that names an unknown move, ability, item, weather, pseudo
effect, type or field anywhere in these rules, including inside `overlay` and phases, and combos
that name unknown moves or fields.
