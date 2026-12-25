import type { GameData } from "../core/data";
import type { GulpCatch, FieldRole, RoleMatch, FieldChange, StageEvent, RandomStatusRules, FieldCounter, FieldModifiers, TerrainDef, ItemDef, CreatureFilter, FieldFilter, HookCondition, MoveFilter, FieldPhase, FieldRule, FieldSeedEffect,
  AbilityHooks, BoostKey, BossDef, BossEffect, BossSideChange, Id, MajorStatus, MoveDef, MoveEffect, Stats, VolatileDef, StatKey, TrainerDef,
} from "../core/types";
import { type Creature, calcStats, displayName, evYieldOf, friendshipOf, gainEvs, gainExp } from "../core/creature";
import { type Rng, chance, randInt } from "../core/rng";
import { frac, resolveFormKey, rootSpecies } from "../core/forms";

type StatChanges = Partial<Record<BoostKey, number>>;
/** Two sets of stat changes added together; undefined when neither is given. */
const addStats = (a: StatChanges | undefined, b: StatChanges | undefined): StatChanges | undefined => {
  if (!a || !b) return a ?? b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b) as [BoostKey, number][]) out[k] = (out[k] ?? 0) + v;
  return out;
};

export type Format = "singles" | "doubles";
export type SideId = 0 | 1;
export interface SlotRef { side: SideId; slot: number }

export type Action =
  | { kind: "move"; slot: number; moveIndex: number; target?: SlotRef; mega?: boolean; z?: boolean; tera?: boolean; switchTo?: number }
  | { kind: "switch"; slot: number; partyIndex: number }
  | { kind: "item"; slot: number; itemId: Id; partyIndex: number }
  | { kind: "capture"; slot: number; itemId: Id }
  | { kind: "run"; slot: number };
/** One entry of a turn's action order. */
/** order: which part of the turn it belongs to (ORDER); edge: the nudge inside its priority bracket (Quick Claw, Stall). */
export type TurnEntry = { a: Action; c: BattleCreature; side: Side; order: number; edge: number; prio: number; spe: number; tie: number };
/** next: told to act right away (After You); leave: switching and running; last: told to wait (Quash). */
const ORDER = { next: 3, leave: 103, item: 104, move: 200, last: 201 };

/** Alternate names accepted for engine volatiles. */
const VOLATILE_ALIASES: Record<string, string> = { attract: "infatuation" };

/** Volatiles a boss clears with `clearVolatiles: true`. Data can name any others explicitly. */
const NEGATIVE_VOLATILES = ["infatuation", "torment", "trapped"];

/** Truncation as the games do it (toward zero, 32-bit). */
const tr = (n: number) => Math.trunc(n);
/** Applies a multiplier the way the games do: as a 4096-based fraction, rounding exact halves down. */
export function modify(value: number, mult: number): number {
  const m = Math.round(mult * 4096);
  return tr((tr(value * m) + 2048 - 1) / 4096);
}

const BOOST_KEYS: BoostKey[] = ["atk", "def", "spa", "spd", "spe", "acc", "eva"];
/** How stat names read in battle messages, as in the games. */
const STAT_LABEL: Record<BoostKey, string> = { atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed", acc: "accuracy", eva: "evasiveness" };
const zeroBoosts = () => Object.fromEntries(BOOST_KEYS.map((k) => [k, 0])) as Record<BoostKey, number>;

/**
 * Used when a creature has no usable move. Typeless, so neutral against everything.
 * A moves.json entry with id "__fallback" overrides this built-in version.
 */
const FALLBACK_MOVE: MoveDef = {
  id: "__fallback", name: "Frantic Swipe", type: "???", category: "physical", power: 50, accuracy: null, pp: 1,
  priority: 0, target: "normal", critRate: 0, multiHit: null, flags: ["contact"],
  onHitEffects: [{ type: "recoil", percentOfMaxHp: 0.25 }],
};

/** In-battle wrapper around a party creature. HP/status/PP are written through to `ref`. */
export class BattleCreature {
  formId: Id;
  ability: Id;
  item: Id | null;
  stats: Stats;
  boosts = zeroBoosts();
  volatiles = new Map<string, number>(); // name -> turns left (-1 = until switch)
  contactStacks = 0;
  thresholdFired = false;
  megaEvolved = false;
  /** Abilities whose firstTime switch-in stats it has already had this battle. */
  firstTimeDone = new Set<Id>();
  /** Abilities whose oncePerEntry switch-in effects it has already had since it came in. */
  entryDone = new Set<Id>();
  /** The form it goes back to on leaving the field: its own species, until something changes it for the rest of the battle
   *  (Mega Evolution, an entry form, Power Construct, a Tera form). Fainting undoes that. */
  homeForm: Id;
  /** The ability it returns to when it leaves the field (abilities copied or swapped in battle do not stick). */
  baseAbility: Id;
  /** Boss shields (see BossDef). */
  boss: BossDef | null = null;
  shields = 0;
  shieldMax = 0;
  bossEntryDone = false;
  /** Set by a boss effect; replaces the species types until the battle ends. */
  typeOverride: string[] | null = null;
  /** A type on top of its own (Trick-or-Treat, Forest's Curse): one at a time, gone when its types change. */
  addedType: string | null = null;
  /** Raw stats were split or swapped by a move and are recalculated on switching out. */
  rawStatsChanged = false;
  /** The Tera type it has taken, for the rest of the battle (cleared if it faints). */
  terastallized: string | null = null;
  /** Stellar: types that have had their one-time boost (kept for the whole battle). */
  stellarBoosted = new Set<string>();
  /** Moveset before a boss effect replaced it, restored if the boss is caught. */
  originalMoves: Creature["moves"] | null = null;
  /** Slots a temporary copy (Mimic) took over, to put back when the creature leaves the field or the battle ends. */
  /** keepPp: the PP used meanwhile carries back to the original move (a form's move swap). */
  mimicked: { index: number; slot: Creature["moves"][number]; keepPp?: boolean }[] = [];
  /** Its own moves while it is transformed into another creature (Transform). */
  savedMoves: Creature["moves"] | null = null;
  /** Damage stored while a storesDamage move builds up, and who dealt it last (Bide). */
  stored: { damage: number; from: BattleCreature | null } | null = null;
  transformed = false;
  /** Its form before it transformed. */
  preTransformForm: Id = "";
  /** Hits in a row with one move (Fury Cutter). */
  moveStreak: { id: Id; n: number } | null = null;
  /** The turn this creature's move last failed: missed, was blocked or did nothing (Stomping Tantrum). */
  failedTurn = -1;
  /** The turn a stat stage of this creature last went down (Lash Out). */
  loweredTurn = -1;
  raisedTurn = -1;
  /** Times a move has hit it this battle, kept through switching (Rage Fist). */
  timesHit = 0;
  /** Moves used since it came in (Last Resort). */
  movesUsed = new Set<Id>();
  /** Has eaten a berry this battle (Belch). */
  ateBerry = false;
  /** A springsOnHit volatile went off this turn (Shell Trap). */
  sprung = false;
  /** Stockpile count and the stat stages it actually gained (Stockpile). */
  stockpile = 0;
  stockpileGains: Partial<Record<BoostKey, number>> = {};
  lastMoveId: Id | null = null;
  /** Move a lockMove item has locked this creature into (cleared on switch-out). */
  lockedMove: Id | null = null;
  /** A locksUser move this creature is stuck using. */
  moveLock: Id | null = null;
  toxicCounter = 0;
  isActive = false;
  /** Party indexes of player creatures that were on the field with this foe (they earn its exp). */
  facedBy = new Set<number>();
  /** Who caused each volatile: Leech Seed heals that slot, binding ends when that creature leaves. */
  volatileSource = new Map<string, { c: BattleCreature; side: SideId; slot: number; move?: Id }>();
  /** Volatiles whose critStageIfTypes matched when they started: that doesn't change with its types (Dragon Cheer). */
  critTyped = new Set<string>();
  substituteHp = 0;
  /** Protect-style moves used in a row (each repeat works a third as often). */
  /** Guards (Protect, Endure...) that worked in a row, and the turn of the last one: each makes the next three times less likely to. */
  protectStreak = 0;
  guardTurn = -1;
  disabledMove: Id | null = null;
  encoreMove: Id | null = null;
  /** Move actions taken since this creature came in (first-turn-only moves need this to be 1). */
  moveActions = 0;
  movedThisTurn = false;
  /** Creatures that hurt this one with a move this turn, and whether it took any damage this turn. */
  hitBy = new Set<BattleCreature>();
  damagedThisTurn = false;
  /** Times in a row the current move has been used (Metronome item). */
  consecutiveUses = 0;
  proteanUsed = false;
  /** The last berry this creature ate (Harvest), and one waiting to be eaten again (Cud Chew). */
  lastBerry: Id | null = null;
  /** The last item it used up, berry or not (Recycle). */
  lastConsumed: Id | null = null;
  /** The turn lastConsumed was used up (Pickup). */
  itemUsedTurn = -1;
  cudChew: { item: Id; turns: number } | null = null;
  /** A decoy ability (Disguise) has taken its hit; lasts the whole battle. */
  decoyUsed = false;
  /** A rampage was stopped on its last turn: the confusion comes at the end of the turn. */
  rampageOver = false;
  /** The turn Quick Draw last activated. */
  quickDrawTurn = -1;
  /** Burn Up on a field that rekindles it: the type override to go back to at the end of the turn. */
  typeRestore: { types: string[] | null; added: string | null } | null = null;
  /** Booster Energy is powering its boostHighestStat ability until it leaves. */
  boosterActive = false;
  /** Turns that have ended since it came in (Slow Start). */
  activeTurns = 0;
  truantLoaf = false;
  /** The last damage a move did to this creature this turn (Counter, Mirror Coat, Metal Burst). */
  lastHit: { amount: number; category: "physical" | "special" | "status"; from: BattleCreature } | null = null;
  /** Locked into a two-turn move (charging, maybe invulnerable) or a rampage; its next action is forced. */
  locked: { moveId: Id; kind: "charge" | "rampage" | "store"; turns: number; target?: SlotRef; invulnerable?: string; hits?: number } | null = null;

  constructor(readonly data: GameData, public ref: Creature, public side: SideId, public partyIndex: number) {
    this.formId = ref.speciesId;
    this.homeForm = ref.speciesId;
    this.ability = ref.ability;
    this.baseAbility = ref.ability;
    this.item = ref.item;
    this.stats = calcStats(data, ref, this.formId);
  }
  get hp() { return this.ref.hp; }
  set hp(v: number) { this.ref.hp = Math.max(0, Math.min(this.stats.hp, Math.floor(v))); }
  get maxHp() { return this.stats.hp; }
  get status() { return this.ref.status; }
  set status(s: MajorStatus | null) { this.ref.status = s; }
  get fainted() { return this.ref.hp <= 0; }
  /** Its HP is gone but the battle hasn't dealt with the faint yet (Battle.processFaints): abilities that fill the field still work. */
  falling = false;
  get sleepTurns() { return this.ref.sleepTurns ?? 0; }
  set sleepTurns(v: number) { this.ref.sleepTurns = v; }
  /** Its types before Terastallizing (still count for STAB afterwards). */
  /** Its types without Terastallization and without an added one. */
  get ownTypes() { return this.typeOverride ?? this.data.getSpecies(this.formId).types; }
  get baseTypes() { return this.withAdded(this.ownTypes); }
  private withAdded(t: string[]) { return this.addedType && !t.includes(this.addedType) ? [...t, this.addedType] : t; }
  /** Replaces its types (null: back to its species' own). An added type goes with the old ones. */
  setTypes(t: string[] | null) { this.typeOverride = t ? [...t] : null; this.addedType = null; }
  /** Its types now: the Tera type once Terastallized (Stellar keeps the original types). */
  get types() { return this.terastallized && this.terastallized !== "Stellar" ? [this.terastallized] : this.withAdded(this.bareTypes); }
  /** Its types now, without an added one. */
  get bareTypes() {
    if (this.terastallized) return this.terastallized !== "Stellar" ? [this.terastallized] : this.ownTypes;
    let t = this.ownTypes;
    for (const [v] of this.volatiles) {
      const d = this.data.volatiles.get(v);
      if (d?.losesTypes) { t = t.filter((x) => !d.losesTypes!.includes(x)); if (!t.length) t = d.typeIfNoneLeft ? [d.typeIfNoneLeft] : []; }
    }
    return t;
  }
  get teraType() {
    return this.data.getSpecies(this.transformed ? this.preTransformForm : this.formId).tera?.type ?? this.ref.teraType ?? this.data.getSpecies(this.ref.speciesId).types[0];
  }
  get name() { return (this.side === 1 ? "Foe " : "") + displayName(this.data, this.illusionOf ?? this.ref); }
  /** A once-per-battle onKO boost has been used (Battle Bond). */
  koBoosted = false;
  /** The creature holding this one in the air (Sky Drop). */
  carriedBy: BattleCreature | null = null;
  carriedMove: Id = "";
  /** Commander: the ally this creature is inside, and the ally inside this creature. */
  commanding: BattleCreature | null = null;
  /** Gulp Missile: what the creature is holding in its mouth. */
  gulpCatch: GulpCatch | null = null;
  /** Shelter: damage from moves of this type is multiplied until the creature switches out. */
  typeGuard: { type: string; multiplier: number } | null = null;
  commandedBy: BattleCreature | null = null;
  /** A failsIfRepeated volatile that was still up when this move began (Destiny Bond twice in a row). */
  repeatGuard: Id | null = null;
  /** The party member this creature is disguised as (Illusion). */
  illusionOf: Creature | null = null;
  /** In the second of its alternatesMode modes (Hunger Switch). */
  altMode = false;
  /** Took its heroForm on switching out (Zero to Hero); heroAnnounced once the message has shown. */
  heroic = false;
  heroAnnounced = false;
  /** An entry form's message has been shown this battle (Primal Reversion shows once). */
  entryFormAnnounced = false;
  /** Its types were set by weatherTypes (Forecast). */
  weatherTyped = false;
  get hooks(): AbilityHooks {
    for (const [v] of this.volatiles) if (this.data.volatiles.get(v)?.suppressesAbility) return {};
    if (this.gassed?.(this)) return {};
    if (this.transformed && this.data.abilities.get(this.ability)?.hooks?.inertWhenTransformed) return {};
    return this.hooksOverlay?.(this.ability, this) ?? this.data.abilities.get(this.ability)?.hooks ?? {};
  }
  /** Set by the battle: the ability's hooks as the active field (and the creature's field role) changes them (undefined: unchanged). */
  hooksOverlay: ((ability: Id, c: BattleCreature) => AbilityHooks | undefined) | null = null;
  /** Set by the battle: true while another creature's neutralizesAbilities ability is on the field. */
  gassed: ((c: BattleCreature) => boolean) | null = null;
  /** Sent out when the battle started (field roles). */
  startedActive = false;
  get species() { return this.data.getSpecies(this.formId); }
  get baseExp() { return this.species.baseExp ?? 60; }
  /** Species that owns this creature's forms. */
  get rootId() { return rootSpecies(this.data.species, this.ref.speciesId); }
  /** Resolves a form key ("unleashed", "base") or species id for this creature. */
  /** A form key, looked up from the creature's own species first, so a regional form finds its own forms. */
  resolveForm(key: Id): Id | null {
    const own = this.ref.speciesId;
    if (key === "base") return this.data.species.has(own) ? own : resolveFormKey(this.data.species, this.rootId, key);
    for (let id = own; id.includes("-"); id = id.slice(0, id.lastIndexOf("-"))) if (this.data.species.has(`${id}-${key}`)) return `${id}-${key}`;
    return resolveFormKey(this.data.species, this.rootId, key);
  }

  /** Changes species form, keeping the HP percentage, or with keepDamage the amount of HP already lost. */
  changeForm(formId: Id, adoptAbility: boolean, keepDamage = false) {
    const ratio = this.hp / this.maxHp, lost = this.maxHp - this.hp;
    this.formId = formId;
    this.stats = calcStats(this.data, this.ref, formId);
    this.ref.hp = Math.max(1, keepDamage ? this.stats.hp - lost : Math.round(this.stats.hp * ratio));
    if (adoptAbility) this.ability = this.data.getSpecies(formId).abilities[0] ?? this.ability;
  }
  /** changeForm for the rest of the battle: the form, and an ability adopted with it, survive switching out. */
  settleForm(formId: Id, adoptAbility: boolean, keepDamage = true) {
    this.changeForm(formId, adoptAbility, keepDamage);
    this.homeForm = formId;
    if (adoptAbility) this.baseAbility = this.ability;
  }
  restoreMimicked() {
    for (const m of this.mimicked.reverse()) this.ref.moves[m.index] = m.keepPp ? { ...m.slot, pp: Math.min(m.slot.maxPp, this.ref.moves[m.index].pp) } : m.slot;
    this.mimicked = [];
    if (this.savedMoves) { this.ref.moves = this.savedMoves; this.savedMoves = null; }
  }
  /** Called when leaving the field: volatile state resets; stance-like forms revert, ones for the whole battle do not. */
  resetOnSwitchOut() {
    const hf = this.hooks.heroForm;
    if (hf && !this.heroic && !this.fainted && !this.transformed) {
      const h = this.resolveForm(hf.form);
      if (h && h !== this.formId) { this.heroic = true; this.heroAnnounced = false; }
    }
    if (this.commandedBy) { this.commandedBy.commanding = null; this.commandedBy = null; }
    if (this.commanding) { this.commanding.commandedBy = null; this.commanding = null; }
    this.restoreMimicked();
    this.illusionOf = null;
    this.typeGuard = null;
    this.gulpCatch = null;
    if (!this.terastallized) this.altMode = false;
    this.entryDone.clear();
    if (this.weatherTyped) { this.weatherTyped = false; this.setTypes(null); }
    this.typeRestore = null;
    this.stored = null;
    if (this.transformed) { this.transformed = false; this.formId = this.preTransformForm; this.rawStatsChanged = true; }
    this.moveStreak = null;
    this.movesUsed.clear();
    this.stockpile = 0;
    this.stockpileGains = {};
    this.boosts = zeroBoosts();
    this.volatiles.clear();
    this.volatileSource.clear();
    this.critTyped.clear();
    this.substituteHp = 0;
    this.protectStreak = 0;
    this.disabledMove = null;
    this.encoreMove = null;
    this.moveActions = 0;
    this.locked = null;
    this.rampageOver = false;
    this.consecutiveUses = 0;
    this.proteanUsed = false;
    this.activeTurns = 0;
    this.cudChew = null;
    this.truantLoaf = false;
    this.boosterActive = false;
    this.lastHit = null;
    this.setTypes(null);
    this.contactStacks = 0;
    this.toxicCounter = 0;
    this.lastMoveId = null;
    this.lockedMove = null;
    this.moveLock = null;
    this.isActive = false;
    if (this.fainted) {
      // whatever it had become for the battle is over: revived, it is itself again
      this.megaEvolved = this.heroic = this.heroAnnounced = this.decoyUsed = this.entryFormAnnounced = false;
      this.homeForm = this.ref.speciesId;
      this.baseAbility = this.ref.ability;
    }
    if (this.formId !== this.homeForm) {
      this.formId = this.homeForm;
      const ratio = this.hp / this.maxHp;
      this.stats = calcStats(this.data, this.ref, this.formId);
      this.ref.hp = Math.round(this.stats.hp * ratio);
      this.thresholdFired = false;
    } else if (this.rawStatsChanged) {
      // stat splits and swaps (Guard Split, Power Trick) end on switching out
      const hp = this.stats.hp;
      this.stats = { ...calcStats(this.data, this.ref, this.formId), hp };
    }
    this.rawStatsChanged = false;
    this.ability = this.baseAbility;
  }
}

export interface Side {
  id: SideId;
  party: BattleCreature[];
  active: (BattleCreature | null)[];
  hazards: Map<Id, number>; // hazard id -> layers
  conditions: Map<Id, number>; // side condition id -> turns left
  megaUsed: boolean;
  zUsed: boolean;
  teraUsed: boolean;
  /** Turn on which a creature on this side last fainted (Retaliate); -1 if none. */
  lastFaintTurn: number;
  /** A swapPositions castle has been used by this side. */
  castled?: boolean;
  trainer?: TrainerDef;
}

export interface BattleOptions {
  format: Format;
  rng: Rng;
  wild?: boolean;
  foeTrainer?: TrainerDef;
  levelCap?: number;
  /** Boss definitions for the foe party by index (wild bosses). Trainer slots use TrainerMon.boss. */
  foeBosses?: (BossDef | null)[];
  /** Starting field conditions (e.g. a map-wide Confluence field). */
  startTerrain?: Id;
  startWeather?: Id;
  /** Party members that did not battle get half the exp (the later games' Exp. Share). */
  expShare?: boolean;
  /** Which sides may Terastallize this battle (player: a Tera Orb; trainers: an ace marked `terastallize`). */
  teraAllowed?: [boolean, boolean];
  /** The AI Terastallizes any creature it can, not only ones its trainer marked (test and conformance runs). */
  aiTerastallizesAll?: boolean;
}

export interface DamageContext {
  moveType: string;
  power: number;
  spread: boolean;
  crit: boolean;
  /** 0..15, added to 85 to form the random factor. 15 = max damage. */
  roll: number;
  ignoreTypeChart: boolean;
  /** A follow-up hit's damage multiplier (Parental Bond), applied where the spread modifier would be. */
  bondMultiplier?: number;
}

/** One block of field effects: the field itself, its current phase, or an overlay. */
interface FieldPart { mods: FieldModifiers; field: TerrainDef; grounded: boolean; isOverlay: boolean }

/** A move being used, kept until it finishes so the field can react to it. */
interface FieldTrigger {
  user: BattleCreature; move: MoveDef; type: string; used?: boolean;
  transition: ReturnType<Battle["fieldTransition"]>;
}

export class Battle {
  sides: [Side, Side];
  weather: { id: Id; turns: number } | null = null; // turns -1 = permanent
  /** Delayed attacks waiting to land on a position (Future Sight). */
  futureAttacks: { side: SideId; slot: number; user: BattleCreature; moveId: Id; type: string; turns: number }[] = [];
  /** Active field. `phase`/`phaseLeft` track cycling fields (index into the def's phases, ticks left). */
  terrain: { id: Id; turns: number; phase?: number; phaseLeft?: number; below?: Id } | null = null;
  /** A field laid over the active one (terrain moves on top of another field); its `overlay` effects apply. */
  overlay: { id: Id; turns: number } | null = null;
  /** Permanent fields covered by a timed one; the last comes back when the timed one ends. */
  fieldLayers: { id: Id; turns: number; phase?: number; phaseLeft?: number; below?: Id }[] = [];
  /** The move being used, for the field changes that follow it (`used`: it went through). */
  private fieldTrigger: FieldTrigger | null = null;
  /** This turn's action order while runTurn works through it, and the index being run (After You, Quash, Instruct change it). */
  turnQueue: TurnEntry[] | null = null;
  /** Moves with fieldStreakPower: the last turn each was used and its current multiplier (Echoed Voice). */
  moveTurnStreaks = new Map<Id, { turn: number; n: number }>();
  turnPos = -1;
  /** Moves from field combos used so far this battle. */
  comboMoves = new Set<Id>();
  /** Progress of multi-use field transitions (FieldCounter), cleared when the field changes. */
  fieldCounters = new Map<Id, number>();
  /** How many end-of-turns in a row the current weather has been active (weatherTransitions afterTurns). */
  weatherAge: { id: Id; turns: number } | null = null;
  /** Set while an onHitDealt status with ignoresTypeImmunity is being put on. */
  statusTypeBypass = false;
  /** The attacker while the damage formula reads the target's defense (statMods ignoredByAttackerAbilities). */
  statAttacker: BattleCreature | null = null;
  /** A weather-made field waiting to turn back (weatherTransitions revertMessage). */
  weatherRevert: { field: Id; to: Id; weather: Id[]; message: string } | null = null;
  /** Delayed field changes waiting for the end of the turn, each at most once. */
  pendingFieldChanges: { tr: FieldChange & FieldCounter; from: FieldPart }[] = [];
  /** Stage events seen during the current move (or outside one), applied by flushStageEvents. */
  stageEventQueue: StageEvent[] = [];
  queueStageEvent(k: StageEvent) { if (!this.stageEventQueue.includes(k)) this.stageEventQueue.push(k); }
  flushStageEvents() {
    const q = this.stageEventQueue;
    this.stageEventQueue = [];
    for (const k of q) for (const p of [...this.fieldParts()]) {
      const tr = p.mods.stageEvents?.[k];
      if (tr && this.stageTarget(tr) !== null) { this.runTransition(tr, p); break; }
    }
  }
  /** Position in the field's cycling type list (Crystal Cavern's crystal type); one counter for every move. */
  fieldCycle = 0;
  /** Set when the cycling type was read since the move started; a damage calculation then moves it on. */
  cycleUsed = false;
  /** Named rolls fields read their power from (Short-Circuit); they keep their place when the field changes. */
  fieldRolls = new Map<Id, number>();
  private fieldMoveCache = new Map<string, MoveDef>();
  pseudo = new Map<Id, number>();
  turn = 0;
  log: string[] = [];
  winner: SideId | null = null;
  ended = false;
  captured: Creature | null = null;
  /** Moves a creature reached while already knowing four; the game asks the player after the battle. */
  moveOffers: { creature: Creature; move: Id }[] = [];
  fled = false;
  /** This turn's chosen actions, for moves that depend on what the target is about to do. */
  chosen = new Map<BattleCreature, Action>();
  /** Set by a selfSwitch effect; carried out once the move has finished. */
  selfSwitch: { c: BattleCreature; passBoosts: boolean | "substitute"; fleesWild: boolean } | null = null;
  /** Escape attempts so far this battle (each failure makes the next more likely). */
  runAttempts = 0;
  rng: Rng;
  format: Format;
  levelCap: number;

  constructor(public data: GameData, party0: Creature[], party1: Creature[], public opts: BattleOptions) {
    this.rng = opts.rng;
    this.format = opts.format;
    this.levelCap = opts.levelCap ?? 100;
    const mk = (id: SideId, party: Creature[], trainer?: TrainerDef): Side => ({
      id, party: party.map((c, i) => new BattleCreature(data, c, id, i)),
      active: [], hazards: new Map(), conditions: new Map(), megaUsed: false, zUsed: false, teraUsed: false, lastFaintTurn: -1, trainer,
    });
    this.sides = [mk(0, party0), mk(1, party1, opts.foeTrainer)];
    for (const sd of this.sides) for (const c of sd.party) { c.hooksOverlay = (id, cr) => this.fieldHooks(id, this.roleOf(cr), cr); c.gassed = (cr) => this.abilityNeutralized(cr); }
    this.sides[1].party.forEach((c, i) => {
      const def = opts.foeBosses?.[i] ?? data.bossFor(opts.foeTrainer?.party[i]);
      if (!def) return;
      c.boss = def;
      c.shields = c.shieldMax = def.shields;
      if (def.name && !c.ref.nickname) c.ref.nickname = def.name;
    });
    if (opts.startTerrain) this.terrain = this.newTerrainState(opts.startTerrain, -1);
    if (opts.startWeather) this.weather = { id: opts.startWeather, turns: -1 };
  }

  get slotsPerSide() { return this.format === "doubles" ? 2 : 1; }
  /**
   * Presentation hook: called with every log line as it is written, while the battle state is exactly
   * as that line describes (the UI snapshots HP there to animate it). Never changes the rules.
   */
  observer?: (line: string) => void;
  /** Set while the "X used Y!" line is written, so the observer knows which move to animate. */
  usingMove: { user: BattleCreature; move: MoveDef; type: string } | null = null;
  /** The creature whose current move ignores abilities (Sunsteel Strike), while that move runs. */
  abilityIgnorer: BattleCreature | null = null;
  msg(s: string) { this.log.push(s); this.observer?.(s); }

  /** Sends out the leads and runs switch-in effects. Call once before the first turn. */
  start() {
    for (const side of this.sides) {
      const healthy = side.party.filter((c) => !c.fainted);
      for (let s = 0; s < this.slotsPerSide; s++) side.active[s] = healthy[s] ?? null;
      for (const c of side.active) if (c) c.startedActive = true;
    }
    this.started = true;
    const entrants = this.allActive().sort((a, b) => this.speed(b) - this.speed(a));
    for (const c of entrants) { this.disguise(c); c.isActive = true; this.msg(`${c.name} entered the battle.`); }
    // creatures already out when the battle begins did not switch in, so hazards laid now (a field seed) wait for later switch-ins
    this.openingEntries = true;
    try { for (const c of entrants) this.onEntry(c); } finally { this.openingEntries = false; }
    this.runEjects();
  }
  openingEntries = false;

  allActive(): BattleCreature[] {
    return this.sides.flatMap((s) => s.active.filter((c): c is BattleCreature => !!c && !c.fainted));
  }
  /** allActive plus those whose faint hasn't been dealt with yet: what they do to the whole field (Cloud Nine, auras) lasts until then. */
  present(): BattleCreature[] {
    return this.sides.flatMap((s) => s.active.filter((c): c is BattleCreature => !!c && (!c.fainted || c.falling)));
  }
  foeSide(c: BattleCreature) { return this.sides[c.side === 0 ? 1 : 0]; }
  ownSide(c: BattleCreature) { return this.sides[c.side]; }
  allyOf(c: BattleCreature) {
    return this.ownSide(c).active.find((a) => a && a !== c && !a.fainted) ?? null;
  }

  // ------------------------------------------------------------------ stats
  stageMult(stage: number) { return stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage); }
  accStageMult(stage: number) { return stage >= 0 ? (3 + stage) / 3 : 3 / (3 - stage); }

  /** Effective stat including boosts, field stat modifiers, items and status. */
  stat(c: BattleCreature, key: Exclude<StatKey, "hp">, ignoreBoost: "none" | "positive" | "negative" | "all" = "none"): number {
    let stage = c.boosts[key];
    if (ignoreBoost === "all") stage = 0;
    if (ignoreBoost === "positive" && stage > 0) stage = 0;
    if (ignoreBoost === "negative" && stage < 0) stage = 0;
    const raw = (key === "def" || key === "spd") && this.pseudo.size && [...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.swapsDefenses) ? c.stats[key === "def" ? "spd" : "def"] : c.stats[key];
    let v = Math.floor(raw * this.stageMult(stage));
    for (const sm of this.fieldMods().statModifiers) {
      if (sm.types.some((t) => c.types.includes(t))) v *= sm.stats[key] ?? 1;
    }
    for (const p of this.fieldParts()) for (const sm of p.mods.statMods ?? []) {
      if (this.statAttacker && sm.ignoredByAttackerAbilities?.includes(this.statAttacker.ability)) continue;
      if (this.creatureOk(c, sm)) v *= sm.stats[key] ?? 1;
    }
    const held = this.heldOf(c);
    if (!held?.onlyIfCanEvolve || c.species.evolutions.length > 0) v *= held?.statMultipliers?.[key] ?? 1;
    for (const sm of c.hooks.statMultipliers ?? []) if (this.condOk(c, sm)) v *= sm.stats[key] ?? 1;
    for (const g of this.sides[c.side].active) if (g && !g.fainted) for (const sm of g.hooks.allyStatMultipliers ?? []) if (this.condOk(g, sm)) v *= sm.stats[key] ?? 1;
    const bh = c.hooks.boostHighestStat;
    if (bh && (c.boosterActive || this.condOk(c, bh)) && this.highestStat(c) === key) v *= key === "spe" ? bh.speMultiplier : bh.multiplier;
    const spare = c.hooks.ruin !== key && this.fieldParts().some((p) => p.mods.ruinSparesAllies);
    if (c.hooks.ruin !== key && this.present().some((o) => o !== c && o.hooks.ruin === key && !(spare && o.side === c.side))) v *= 0.75;
    const w = this.activeWeather && this.data.weather.get(this.activeWeather.id);
    for (const sm of w?.statModifiers ?? []) if (sm.types.some((t) => c.types.includes(t))) v *= sm.stats[key] ?? 1;
    return Math.floor(v);
  }

  speed(c: BattleCreature): number {
    let v = this.stat(c, "spe");
    if (c.status === "par") v *= 0.5;
    for (const [id] of this.ownSide(c).conditions) v *= this.data.sideConditions.get(id)?.speedMultiplier ?? 1;
    return Math.floor(v);
  }

  /** Speed as it decides who goes first: Trick Room turns it around, and as in the games only 13 bits of it count. */
  turnSpeed(c: BattleCreature): number {
    const v = this.speed(c);
    return (this.trickRoom ? 10000 - v : v) & 8191;
  }
  /** The active creatures, first to act first. */
  bySpeed(): BattleCreature[] {
    return this.allActive().map((c) => ({ c, v: this.turnSpeed(c) })).sort((a, b) => b.v - a.v).map((x) => x.c);
  }

  /** Pulled to the ground by Gravity or Smack Down, whatever its type, item or ability. */
  forcedGrounded(c: BattleCreature) {
    if (!c.hooks.floatsThroughGravity) for (const id of this.activePseudo()) if (this.data.pseudo.get(id)?.groundsAll) return true;
    if (this.heldOf(c)?.grounds) return true;
    return this.hasVolatileWith(c, (d) => !!d.grounds);
  }
  isGrounded(c: BattleCreature) {
    if (this.forcedGrounded(c)) return true;
    if (this.heldOf(c)?.airborneUntilHit) return false;
    if (c.hooks.onImmunity?.airborne) return false;
    if (this.hasVolatileWith(c, (d) => !!d.airborne)) return false;
    return !c.types.some((t) => this.data.typechart.airborneTypes.includes(t));
  }
  /** The weather, unless an ability on the field suppresses its effects (Cloud Nine). It still counts down. */
  get activeWeather() {
    const w = this.weather && !this.present().some((c) => c.hooks.suppressesWeather) ? this.weather : null;
    const as = w ? this.data.weather.get(w.id)?.countsAs : undefined;
    return w && as ? { ...w, id: as } : w;
  }
  /** The weather actually in place (not what it counts as), while it isn't suppressed. */
  get rawWeatherDef() {
    return this.weather && !this.present().some((c) => c.hooks.suppressesWeather) ? this.data.weather.get(this.weather.id) : undefined;
  }
  /** A primal weather ends once nothing on the field (besides leaving) sets it. */
  primalCheck(leaving?: BattleCreature) {
    const def = this.weather ? this.data.weather.get(this.weather.id) : undefined;
    if (!def?.primal || this.weather!.turns > 0) return; // a timed one (Tailwind's strong winds) runs out by itself
    if (this.allActive().some((c) => c !== leaving && !c.fainted && c.hooks.onSwitchIn?.setWeather === def.id)) return;
    this.msg(def.endMessage ?? `The ${def.name} ended.`);
    this.weather = null;
    this.syncWeatherTypes();
  }
  get trickRoom() {
    for (const id of this.activePseudo()) if (this.data.pseudo.get(id)?.reverseSpeedOrder) return true;
    return false;
  }

  /** Type effectiveness of a move on a target, everything counted. */
  effectiveness(moveType: string, target: BattleCreature, user?: BattleCreature, move?: MoveDef): number {
    const m = this.typeEffectiveness(moveType, target, user, move);
    return this.shellHolds(m, target, user, move) ? 0.5 : m;
  }
  /** Creatures whose resistAllAtFullHp has turned a hit of the move being used: the rest of its hits are resisted too. */
  shelled = new Set<BattleCreature>();
  /** The target's resistAllAtFullHp turns a hit that would have had effectiveness m (Tera Shell). */
  shellHolds(m: number, target: BattleCreature, user?: BattleCreature, move?: MoveDef): boolean {
    return m >= 1 && !!move && move.category !== "status" && move.id !== this.fallbackMove.id && (target.hp >= target.maxHp || this.shelled.has(target))
      && !!this.defHooks(user, target).resistAllAtFullHp;
  }
  /** Type effectiveness with field immunity negation (e.g. gravity grounding airborne types), before resistAllAtFullHp. */
  typeEffectiveness(moveType: string, target: BattleCreature, user?: BattleCreature, move?: MoveDef): number {
    // a Stellar Tera Blast is super effective on anything Terastallized and neutral on everything else
    if (moveType === "Stellar") return target.terastallized ? 2 : 1;
    // an item or volatile that makes the holder airborne gives the same immunity airborne types have
    if ((this.heldOf(target)?.airborneUntilHit || this.hasVolatileWith(target, (d) => !!d.airborne)) && !this.isGrounded(target) && !move?.hitsAirborne
        && this.data.typechart.airborneTypes.some((a) => this.typeCell(moveType, a) === 0)) return 0;
    let m = 1;
    for (const t of target.types) {
      let e = move?.effectivenessOverride?.[t] ?? (move && move.category !== "status" ? user?.hooks.effectivenessOverride?.[t] : undefined) ?? this.typeCell(moveType, t);
      if (e === 0) {
        for (const id of this.activePseudo()) {
          if (this.data.pseudo.get(id)?.negateImmunities?.[moveType]?.includes(t)) e = 1;
        }
        if (this.hasVolatileWith(target, (d) => !!d.negateImmunities?.[moveType]?.includes(t))) e = 1;
        if (user?.hooks.onModifyEffectiveness?.negateImmunities[moveType]?.includes(t)) e = 1;
        if (this.data.typechart.airborneTypes.includes(t) && (move?.hitsAirborne || this.hasVolatileWith(target, (d) => !!d.grounds) || this.heldOf(target)?.grounds)) e = 1;
        if (e === 0 && this.heldOf(target)?.noTypeImmunities) e = 1;
      }
      if (e > 1 && move && move.category !== "status" && this.rawWeatherDef?.neutralizesWeaknessOf?.includes(t)) e = 1;
      if (e > 1 && move && move.category !== "status" && this.defHooks(user, target).neutralizesWeaknessOf?.includes(t)) e = 1;
      m *= e;
    }
    // a second type (Flying Press) multiplies in its own effectiveness; immunity still comes from the main type
    if (move?.extraType && m !== 0) for (const t of target.types) { const x = this.typeCell(move.extraType, t); m *= move.extraTypeNoResist && x > 0 && x < 1 ? 1 : x; }
    if (m !== 0) for (const [v] of target.volatiles) m *= this.data.volatiles.get(v)?.typeWeakness?.[moveType] ?? 1;
    // types a field adds to the move work the same way
    if (move && m !== 0) {
      for (const p of this.fieldParts()) for (const st of p.mods.subTypes ?? []) {
        if (!this.fieldFilterOk(st, user, target, move, moveType)) continue;
        const sub = st.type === "random" ? this.rolledSubType : this.cycleResolve(st.type);
        if (sub) for (const t of target.types) m *= this.typeCell(sub, t);
      }
    }
    return m;
  }

  // ------------------------------------------------------------------ generic ability hooks
  abilityName(c: BattleCreature) { return this.data.abilities.get(c.ability)?.name ?? c.ability; }
  /** The target's hooks as an attacker sees them: none at all if the attacker ignores abilities (Mold Breaker). */
  defHooks(user: BattleCreature | undefined, target: BattleCreature): AbilityHooks {
    return user && user !== target && (user.hooks.moldBreaker || this.abilityIgnorer === user) && !this.heldOf(target)?.abilityShield ? {} : target.hooks;
  }
  condOk(c: BattleCreature, k: HookCondition): boolean {
    if (k.illusionActive !== undefined && !!c.illusionOf !== k.illusionActive) return false;
    if (k.terastallized !== undefined && !!c.terastallized !== k.terastallized) return false;
    if (k.weather && !(this.activeWeather && k.weather.includes(this.activeWeather.id))) return false;
    if (k.grounded !== undefined && this.isGrounded(c) !== k.grounded) return false;
    if (k.inForm !== undefined && c.resolveForm(k.inForm) !== c.formId) return false;
    if (k.statused !== undefined && !!c.status !== k.statused) return false;
    if (k.hpAtMost !== undefined && c.hp > c.maxHp * k.hpAtMost) return false;
    if (k.fullHp !== undefined && (c.hp >= c.maxHp) !== k.fullHp) return false;
    if (k.itemLost !== undefined && (!!c.ref.item && !c.item) !== k.itemLost) return false;
    if (k.statuses && !(c.status && k.statuses.includes(c.status))) return false;
    if (k.terrain && !this.fieldIs(k.terrain)) return false;
    if (k.volatiles && !k.volatiles.some((v) => c.volatiles.has(v))) return false;
    if (k.movesLast && !this.allActive().every((o) => o === c || o.fainted || o.movedThisTurn)) return false;
    if (k.activeTurnsBelow !== undefined && c.activeTurns > k.activeTurnsBelow) return false;
    if (k.allyAbilities) { const al = this.allyOf(c); if (!al || al.fainted || !k.allyAbilities.includes(al.ability)) return false; }
    return true;
  }
  hasRecoil(move: MoveDef) { return (move.onHitEffects ?? []).some((e) => e.type === "recoil" && !e.percentOfMaxHp); }
  hasSecondary(move: MoveDef) {
    return move.category !== "status" && (!!move.countsAsSecondary || (move.onHitEffects ?? []).some((e) => (e as { chance?: number }).chance !== undefined));
  }
  moveMatches(f: MoveFilter, move: MoveDef, type: string, hit?: { eff: number; crit: boolean }): boolean {
    if (f.types && !f.types.includes(type)) return false;
    if (f.flags && !f.flags.some((x) => move.flags.includes(x))) return false;
    if (f.category && f.category !== move.category) return false;
    if (f.maxPower !== undefined && move.power > f.maxPower) return false;
    if (f.minPriority !== undefined && move.priority < f.minPriority) return false;
    if (f.multiHit && !move.multiHit) return false;
    if (f.recoil && !this.hasRecoil(move)) return false;
    if (f.secondary && !this.hasSecondary(move)) return false;
    if (f.healing && !move.flags.includes("heal")) return false;
    if (f.contact && !move.flags.includes("contact")) return false;
    if (f.superEffective && !(hit && hit.eff > 1)) return false;
    if (f.notVeryEffective && !(hit && hit.eff > 0 && hit.eff < 1)) return false;
    if (f.crit && !hit?.crit) return false;
    return true;
  }
  /** Another creature on the field has a neutralizesAbilities ability, and c's ability can be suppressed. */
  abilityNeutralized(c: BattleCreature): boolean {
    const raw = (x: BattleCreature) => this.data.abilities.get(x.ability)?.hooks;
    if (raw(c)?.cantBeReplaced || (c.item && this.fieldHeld(c.item)?.abilityShield)) return false;
    for (const s of this.sides) for (const o of s.active) if (o && o !== c && (!o.fainted || o.falling) && this.gasses(o)) return true;
    return false;
  }
  /** c's neutralizesAbilities ability is working (nothing but a suppressing volatile or a transformation stops it). */
  private gasses(c: BattleCreature): boolean {
    const h = this.data.abilities.get(c.ability)?.hooks;
    return !!h?.neutralizesAbilities && !(c.transformed && h.inertWhenTransformed) && !this.hasVolatileWith(c, (d) => !!d.suppressesAbility);
  }
  /** A creature with neutralizesAbilities is leaving: if no other one is left, returns the creatures whose abilities start working again. */
  gasLeaving(c: BattleCreature): BattleCreature[] {
    if (!this.gasses(c)) return [];
    const others = this.allActive().filter((o) => o !== c && !o.fainted);
    if (others.some((o) => this.gasses(o))) return [];
    this.msg(`The effects of ${c.name}'s ${this.abilityName(c)} wore off!`);
    return others;
  }
  /** Entry abilities run again once the gas is gone, fastest first. */
  restartAbilities(list: BattleCreature[]) {
    for (const o of list.filter((x) => !x.fainted && x.isActive).sort((a, b) => this.speed(b) - this.speed(a))) this.runSwitchInAbility(o);
  }
  /** An illusion ability makes c look like the last healthy party member after it. */
  disguise(c: BattleCreature) {
    c.illusionOf = null;
    if (!c.hooks.illusion) return;
    const party = this.sides[c.side].party, at = party.indexOf(c);
    for (let i = party.length - 1; i > at; i--) if (!party[i].fainted) {
      // a Terastallized creature can't pass for one whose Terastallizing looks different
      if (party[i].ref !== c.ref && !(c.terastallized && party[i].species.tera)) c.illusionOf = party[i].ref;
      break;
    }
  }
  breakIllusion(c: BattleCreature) {
    if (!c.illusionOf) return;
    c.illusionOf = null;
    this.msg(`[${this.abilityName(c)}] ${c.name}'s illusion wore off!`);
  }
  /** Weather-dependent types (Forecast): set or cleared to match the weather now. */
  syncWeatherTypes() {
    for (const c of this.allActive()) {
      if (c.fainted || c.terastallized) continue;
      const wt = c.hooks.weatherTypes, tt = c.hooks.terrainTypes;
      const want = (wt && this.activeWeather ? wt[this.activeWeather.id] : undefined)
        ?? (tt ? Object.entries(tt).find(([id]) => this.terrainUp([id]))?.[1] : undefined)
        ?? (c.hooks.naturalFieldType ? ((nt) => (nt ? [nt] : undefined))(this.naturalType()) : undefined);
      if (want) {
        if (c.weatherTyped && c.typeOverride?.join("/") === want.join("/")) continue;
        c.setTypes(want); c.weatherTyped = true;
        this.msg(`[${this.abilityName(c)}] ${c.name} transformed into the ${want.join("/")} type!`);
      } else if (c.weatherTyped) {
        c.setTypes(null); c.weatherTyped = false;
        this.msg(`${c.name} returned to its original type!`);
      }
    }
  }
  /** The target-dependent parts of a power hook (Rivalry, Stakeout). */
  vsTargetOk(user: BattleCreature, target: BattleCreature, k: HookCondition): boolean {
    if (k.vsGender) {
      const g1 = user.ref.gender, g2 = target.ref.gender;
      if (!g1 || !g2 || g1 === "N" || g2 === "N" || (k.vsGender === "same") !== (g1 === g2)) return false;
    }
    if (k.targetSwitchedIn && target.activeTurns > 0) return false;
    return true;
  }
  /** The creature on t's side whose allyGuard covers t (Flower Veil), for a change caused by source. */
  allyGuardFor(t: BattleCreature, source?: BattleCreature): BattleCreature | undefined {
    if (!source || source === t) return undefined;
    return this.ownSide(t).active.find((g): g is BattleCreature => !!g && !g.fainted && !!this.defHooks(source, g).allyGuard
      && (!this.defHooks(source, g).allyGuard!.types || this.defHooks(source, g).allyGuard!.types!.some((ty) => t.types.includes(ty))));
  }
  /** One of these terrain or overlay field ids is up. */
  terrainUp(ids: Id[]): boolean {
    const sup = this.suppressedParts();
    return (!!this.terrain && !(sup & 1) && ids.includes(this.terrain.id)) || (!!this.overlay && !(sup & 2) && ids.includes(this.overlay.id));
  }
  priorityBonus(c: BattleCreature, move: MoveDef): number {
    let bonus = 0;
    const pt = move.priorityInTerrain;
    if (pt && this.terrainUp(pt.terrains) && this.isGrounded(c)) bonus += pt.amount;
    const list = c.hooks.priority;
    if (!list) return bonus;
    const type = this.resolveMoveType(c, move).type;
    for (const p of list) if (this.condOk(c, p) && this.moveMatches(p, move, type)) bonus += p.amount;
    return bonus;
  }
  /** A priority-boosted move against a foe of a type that blocks it (Prankster against Dark). */
  priorityBlocked(user: BattleCreature, target: BattleCreature, move: MoveDef, type: string): boolean {
    if (target.side === user.side) return false;
    if (move.priority + this.priorityBonus(user, move) > 0) {
      const guard = [target, this.allyOf(target)].find((x) => x && !x.fainted && this.defHooks(user, x).blocksPriority);
      if (guard) { this.msg(`[${this.abilityName(guard)}] ${user.name} cannot use ${move.name}!`); return true; }
    }
    if (this.terrain && this.data.terrains.get(this.terrain.id)?.blockPriority && this.isGrounded(target) && !user.hooks.priorityIgnoresTerrain
        && move.priority + this.priorityBonus(user, move) > 0) {
      this.msg(`${target.name} is protected by the ${this.data.terrains.get(this.terrain.id)!.name}!`);
      return true;
    }
    if (move.priority + this.priorityBonus(user, move) > 0) for (const p of this.fieldParts()) {
      const ps = p.mods.priorityShield;
      if (ps && this.creatureOk(target, ps)) {
        this.msg((ps.message ?? "{name} is protected by the {field}!").replaceAll("{name}", target.name).replaceAll("{field}", p.field.name));
        return true;
      }
    }
    for (const p of user.hooks.priority ?? []) {
      if (!p.blockedByTypes || !this.condOk(user, p) || !this.moveMatches(p, move, type)) continue;
      if (p.blockedByTypes.some((t) => target.types.includes(t))) { this.fail(`It doesn't affect ${target.name}...`); return true; }
    }
    return false;
  }
  /** Abilities that react to being hit by a contact move (Static, Rough Skin, Gooey...). */
  contactAbility(user: BattleCreature, target: BattleCreature, move: MoveDef) {
    const oc = target.hooks.onContact;
    if (!oc || !this.makesContact(user, move) || user.fainted) return;
    if (oc.damagePercent) {
      this.msg(`${user.name} was hurt by ${target.name}'s ${this.abilityName(target)}!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * frac(oc.damagePercent))), { indirect: true });
      if (user.fainted) return;
    }
    if (oc.bothVolatile && !user.volatiles.has(oc.bothVolatile)) {
      const def = this.data.volatiles.get(oc.bothVolatile);
      this.msg(`[${this.abilityName(target)}] ${oc.bothMessage ?? "Both creatures will faint in three turns!"}`);
      const turns = oc.bothVolatileTurns ?? (typeof def?.duration === "number" ? def.duration : -1);
      for (const c of [user, target]) if (!c.fainted && !c.volatiles.has(oc.bothVolatile)) c.volatiles.set(oc.bothVolatile, turns);
      if (oc.trapsAttacker && !user.fainted && !user.volatiles.has("trapped")) this.addVolatile(target, user, "trapped");
    }
    const copyable = (c: BattleCreature) => !this.data.abilities.get(c.ability)?.hooks?.cantBeCopied && !this.heldOf(c)?.abilityShield;
    if ((oc.giveAbility || oc.swapAbility) && user.ability !== target.ability && copyable(user) && copyable(target)) {
      const mine = target.ability, theirs = user.ability;
      user.ability = mine;
      if (oc.swapAbility) { target.ability = theirs; this.msg(`[${this.abilityName(user)}] ${target.name} swapped abilities with ${user.name}!`); }
      else this.msg(`[${this.abilityName(user)}] ${user.name}'s ability became ${this.abilityName(user)}!`);
    }
    if (oc.stealItem && !target.fainted && !target.item) this.stealItem(target, user);
    if (!oc.statuses?.length && !oc.attackerStats && !oc.volatile) return;
    if (oc.chance !== undefined && !chance(this.rng, oc.chance / 100)) return;
    if (oc.statuses?.length && !user.status) {
      const s = oc.statuses.length === 1 ? oc.statuses[0] : oc.statuses[randInt(this.rng, 0, oc.statuses.length - 1)];
      if (!this.statusImmune(user, s, target)) this.inflictStatus(user, s, target);
    }
    if (oc.attackerStats) this.boost(user, oc.attackerStats, target);
    if (oc.volatile && !user.volatiles.has(oc.volatile)
        && (oc.volatile !== "infatuation" || this.effectConditionMet("oppositeGender", target, user))) this.addVolatile(target, user, oc.volatile);
  }
  /** Regenerator, Natural Cure: when leaving the field by switching. */
  switchOutAbility(c: BattleCreature) {
    const so = c.hooks.onSwitchOut;
    if (!so || c.fainted) return;
    if (so.healPercent && c.hp < c.maxHp) c.hp = c.hp + Math.floor(c.maxHp * frac(so.healPercent));
    if (so.cureStatus && c.status) c.status = null;
  }

  // ------------------------------------------------------------------ damage
  /** Core damage formula. Pure with respect to battle state (no RNG); all randomness is in ctx. */
  computeDamage(user: BattleCreature, target: BattleCreature, move: MoveDef, ctx: DamageContext): { damage: number; eff: number } {
    const eff = ctx.ignoreTypeChart ? 1 : this.effectiveness(ctx.moveType, target, user, move);
    if (eff === 0 || ctx.power <= 0) return { damage: 0, eff };
    const phys = this.catOf(user, move) === "physical";
    const ss = move.statSource;
    const atkKey = ss?.attackStat ?? (phys ? "atk" : "spa");
    const defKey = ss?.defenseStat ?? (phys ? "def" : "spd");
    const tHooks = this.defHooks(user, target);
    const highSpecial = this.fieldParts().some((p) => p.mods.specialStatsUseHigher);
    const dmgStat = (c: BattleCreature, k: Exclude<StatKey, "hp">, ig: "none" | "positive" | "negative" | "all") =>
      highSpecial && (k === "spa" || k === "spd") ? Math.max(this.stat(c, "spa", ig), this.stat(c, "spd", ig)) : this.stat(c, k, ig);
    const A = dmgStat(ss?.attacker === "target" ? target : user, atkKey, tHooks.unaware ? "all" : ctx.crit ? "negative" : "none");
    this.statAttacker = user;
    let D = dmgStat(target, defKey, user.hooks.unaware || move.ignoresTargetBoosts ? "all" : ctx.crit ? "positive" : "none");
    this.statAttacker = null;
    if (move.halvesTargetDefense && defKey === "def") D = Math.max(1, Math.floor(D / 2));
    const held = this.heldOf(user);
    let power = ctx.power;
    // type-boosting held items raise base power, as in the games
    if (held?.typeBoost && held.typeBoost.type === ctx.moveType) power = Math.max(1, modify(power, held.typeBoost.multiplier));
    if (held?.powerBoost && (!held.powerBoost.types || held.powerBoost.types.includes(ctx.moveType))) power = Math.max(1, modify(power, held.powerBoost.multiplier));
    if (held?.categoryBoost && held.categoryBoost.category === move.category) power = Math.max(1, modify(power, held.categoryBoost.multiplier));
    if (held?.flagPower && move.flags.includes(held.flagPower.flag)) power = Math.max(1, modify(power, held.flagPower.multiplier));
    for (const bp of user.hooks.basePower ?? []) {
      if (this.condOk(user, bp) && this.vsTargetOk(user, target, bp) && this.moveMatches(bp, move, ctx.moveType)) power = Math.max(1, modify(power, bp.multiplier));
    }
    const ownAuras = this.fieldParts().some((p) => p.mods.aurasOwnSide);
    const auras = this.present().filter((o) => o.hooks.aura === ctx.moveType && (!ownAuras || o.side === user.side));
    if (auras.length) power = Math.max(1, modify(power, this.present().some((o) => o.hooks.auraBreak) ? 3072 / 4096 : 5448 / 4096));
    const uAlly = this.allyOf(user);
    if (uAlly && !uAlly.fainted) for (const bp of uAlly.hooks.allyBasePower ?? []) if (this.moveMatches(bp, move, ctx.moveType)) power = Math.max(1, modify(power, bp.multiplier));
    const pfa = user.hooks.powerPerFaintedAlly;
    if (pfa) {
      const n = Math.min(pfa.max, this.sides[user.side].party.filter((p) => p.fainted).length);
      if (n > 0) power = Math.max(1, modify(power, 1 + pfa.step * n));
    }
    for (const p of this.fieldParts()) for (const pm of p.mods.powerMods ?? []) {
      if (this.overlayPmMuted(p, pm)) continue;
      if (this.fieldFilterOk(pm, user, target, move, ctx.moveType)) power = Math.max(1, modify(power, this.powerModNow(pm).multiplier));
    }
    const pr = this.powerRoll;
    if (pr && pr.user === user && pr.moveId === move.id) power = Math.max(1, modify(power, pr.multiplier));
    const gb = this.gemBoost;
    if (gb && gb.user === user && gb.moveId === move.id) power = Math.max(1, modify(power, gb.multiplier));
    for (const id of this.pseudo.keys()) { const m = this.data.pseudo.get(id)?.typePowerMultipliers?.[ctx.moveType]; if (m) power = Math.max(1, modify(power, m)); }
    const vb = this.volatileBoosts;
    if (vb && vb.user === user && vb.moveId === move.id) for (const m of vb.multipliers) power = Math.max(1, modify(power, m));
    // a Terastallized user's weak moves of its Tera type (or a not yet boosted type, as Stellar) hit at 60 at least
    if (user.terastallized && power < 60 && move.priority <= 0 && !move.multiHit && !(move.variablePower && (move.power === 0 || move.power === 150))
        && (user.terastallized === "Stellar" ? !user.stellarBoosted.has(ctx.moveType) : user.types.includes(ctx.moveType))) power = 60;
    let dmg = tr(tr(tr(tr((2 * user.ref.level) / 5 + 2) * power * A) / D) / 50) + 2;

    // Order follows the games: spread, weather, field, crit, random, STAB, type, burn, then final modifiers.
    if (ctx.spread) dmg = modify(dmg, user.hooks.spreadModifier ?? 0.75);
    else if (ctx.bondMultiplier) dmg = modify(dmg, ctx.bondMultiplier);
    if (this.activeWeather && !this.heldOf(target)?.ignoresWeather)
      dmg = modify(dmg, move.weatherMultiplierOverride?.[this.activeWeather.id] ?? this.data.weather.get(this.activeWeather.id)?.typeMultipliers[ctx.moveType] ?? 1);
    for (const p of this.fieldParts()) {
      if (!p.grounded || this.isGrounded(user)) dmg = modify(dmg, p.mods.typeMultipliers?.[ctx.moveType] ?? 1);
    }
    if (this.terrain) {
      const gt = this.data.terrains.get(this.terrain.id)?.groundedTargetTypeMultipliers?.[ctx.moveType];
      if (gt !== undefined && this.isGrounded(target)) dmg = modify(dmg, gt);
    }
    if (ctx.crit && !this.sides[target.side].active.some((a) => a && !a.fainted && this.heldOf(a)?.critShieldsSide)) dmg = tr(dmg * 1.5);
    dmg = tr((dmg * (85 + ctx.roll)) / 100);

    const stab = this.stabFor(user, ctx.moveType);
    if (stab !== 1) dmg = modify(dmg, stab);
    dmg = eff >= 1 ? dmg * eff : tr(dmg * eff);
    if (phys && user.status === "brn" && !move.flags.includes("ignoresBurn") && !user.hooks.ignoreBurnDrop) dmg = modify(dmg, 0.5);

    let final = 1;
    if (held?.damageMultiplier) final *= held.damageMultiplier;
    if (held?.superEffectiveMultiplier && eff > 1) final *= held.superEffectiveMultiplier;
    const cb = held?.consecutiveBoost ?? this.fieldParts().find((p) => p.mods.consecutiveBoost)?.mods.consecutiveBoost;
    if (cb && user.lastMoveId === move.id) final *= Math.min(cb.max, 1 + cb.step * user.consecutiveUses);
    if (this.resistBerryApplies(target, ctx.moveType, eff)) final *= this.berryMult(target) >= 2 ? 0.25 : 0.5;
    final *= this.heldOf(target)?.typeDamageTaken?.[ctx.moveType] ?? 1;
    if (user.hooks.onModifyDamage?.damageMultiplier) final *= user.hooks.onModifyDamage.damageMultiplier;
    const lhd = user.hooks.lowHpDamage;
    if (lhd) final *= 1 + (lhd.max - 1) * Math.max(0, Math.min(1, (1 - user.hp / user.maxHp) / (1 - lhd.at)));
    const hit = { eff, crit: ctx.crit };
    for (const d of user.hooks.damageDealt ?? []) {
      if (this.condOk(user, d) && this.moveMatches(d, move, ctx.moveType, hit) && (!d.targetRoles || d.targetRoles.includes(this.roleOf(target)?.id ?? "")) && (!d.otherStatuses || (!!target.status && d.otherStatuses.includes(target.status)))
        && (!d.exceptUserRoles || !d.exceptUserRoles.includes(this.roleOf(user)?.id ?? ""))) final *= d.multiplier;
    }
    for (const d of tHooks.damageTaken ?? []) if (this.condOk(target, d) && this.moveMatches(d, move, ctx.moveType, hit) && (!d.otherStatuses || (!!user.status && d.otherStatuses.includes(user.status)))) {
      final *= d.multiplier;
      if (tHooks.veilMessage && d.multiplier < 1) this.veilNote = tHooks.veilMessage;
    }
    for (const [v] of target.volatiles) final *= this.data.volatiles.get(v)?.damageTakenMultiplier ?? 1;
    if (target.typeGuard && target.typeGuard.type === ctx.moveType) final *= target.typeGuard.multiplier;
    const tAlly = this.allyOf(target);
    if (tAlly && !tAlly.fainted) {
      const ah = this.defHooks(user, tAlly);
      if (!ah.allyDamageTakenTypes || ah.allyDamageTakenTypes.some((t) => target.types.includes(t))) {
        final *= ah.allyDamageTaken ?? 1;
        if (ah.veilMessage && (ah.allyDamageTaken ?? 1) < 1) this.veilNote = ah.veilMessage;
      }
    }
    for (const c of [target, tAlly]) {
      const sv = c && !c.fainted ? this.defHooks(user, c).sideTypeDamageTaken : undefined;
      if (sv && sv.types.includes(ctx.moveType)) final *= sv.multiplier;
    }
    if (!ctx.crit) {
      for (const [id] of this.ownSide(target).conditions) {
        const red = this.data.sideConditions.get(id)?.damageReduction;
        // screens are weaker when they cover two targets; two screens for the same category do not stack
        if (red && (red.category === move.category || red.category === "any")) {
          final *= this.format === "doubles" && red.multiplier === 0.5 ? 2732 / 4096 : red.multiplier;
          break;
        }
      }
    }
    if (final !== 1) dmg = modify(dmg, final);
    return { damage: Math.max(1, dmg), eff };
  }

  /**
   * Same-type attack bonus, as in Showdown's getDamage: 1.5 for a move of one of the user's types, its
   * original types included once Terastallized; 2 when the Tera type is also one of the originals;
   * Adaptability makes those 2 and 2.25 for a type it has now. Stellar gives each type a single
   * boost (2 for an original type, about 1.2 otherwise), then the usual 1.5.
   */
  stabFor(user: BattleCreature, type: string): number {
    if (type === "???") return 1;
    const has = user.types.includes(type), orig = user.baseTypes.includes(type);
    const isStab = has || orig;
    const singlesStab = user.hooks.onModifyDamage?.singlesStabMultiplier;
    const base = this.format === "singles" && singlesStab ? singlesStab : 1.5;
    let stab = isStab ? base : 1;
    if (user.terastallized === "Stellar") {
      if (!user.stellarBoosted.has(type)) stab = isStab ? 2 : 4915 / 4096;
      return stab;
    }
    if (user.terastallized === type && orig) stab = 2;
    if (user.hooks.stabMultiplier && has) stab = stab === 2 ? 2.25 : user.hooks.stabMultiplier;
    return stab;
  }

  resistBerryApplies(target: BattleCreature, moveType: string, eff: number): boolean {
    const rb = this.heldOf(target)?.resistBerry;
    return !!rb && rb.type === moveType && (eff > 1 || !!rb.anyHit) && this.canEatBerry(target);
  }

  /** A held berry can be eaten now (no foe with Unnerve); non-berries always can be used. */
  canEatBerry(c: BattleCreature): boolean {
    if (!this.heldOf(c)?.berry) return true;
    return !this.foeSide(c).active.some((f) => f && !f.fainted && f.hooks.blocksFoeBerries);
  }
  /** The HP fraction at which a pinch item fires for this holder (Gluttony moves 1/4 up to 1/2 for berries). */
  pinchAt(c: BattleCreature, below: number): number {
    return c.hooks.earlyPinchBerries && this.heldOf(c)?.berry && frac(below) <= 0.25 ? 0.5 : frac(below);
  }
  berryMult(c: BattleCreature) { return c.hooks.berryEffectMultiplier ?? 1; }
  /** Removes the held item; for a berry, remembers it and applies eating bonuses (Cheek Pouch, Cud Chew). */
  consumeItem(c: BattleCreature) {
    const id = c.item;
    const berry = !!this.heldOf(c)?.berry;
    c.item = null;
    if (id) { c.lastConsumed = id; c.itemUsedTurn = this.turn; }
    if (id && this.allyOf(c)?.hooks.passesItemToAlly && !this.symbiosisQueue.includes(c)) this.symbiosisQueue.push(c);
    if (!id || !berry) return;
    c.lastBerry = id;
    c.ateBerry = true;
    if (c.hooks.reuseBerry && !c.cudChew) c.cudChew = { item: id, turns: 2 };
    if (c.hooks.berryHealBonus && !c.fainted && c.hp < c.maxHp) {
      this.heal(c, Math.floor(c.maxHp * c.hooks.berryHealBonus));
      this.msg(`[${this.abilityName(c)}] ${c.name} restored HP.`);
    }
  }
  /** The effect of eating a berry outside its normal trigger (Cud Chew). */
  eatBerryAgain(c: BattleCreature, id: Id) {
    if (!this.fieldHeld(id) || c.fainted) return;
    this.msg(`[${this.abilityName(c)}] ${c.name} ate its ${this.data.items.get(id)!.name} again!`);
    this.applyBerry(c, id);
  }
  /** A berry's effect whatever its usual trigger: eaten again (Cud Chew), stolen (Bug Bite) or at Teatime. The caller prints what was eaten. */
  applyBerry(c: BattleCreature, id: Id) {
    const h = this.fieldHeld(id);
    if (!h || c.fainted) return;
    const m = this.berryMult(c);
    const scaled = (st: Partial<Record<BoostKey, number>>) => Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v * m]));
    if (h.pinchHeal) {
      this.healMI(c, h.pinchHeal.amount !== undefined ? h.pinchHeal.amount * m : c.maxHp * frac(h.pinchHeal.healPercent ?? 0) * m);
      if (h.pinchHeal.confuseIfLowers && this.data.natures.get(c.ref.nature)?.minus === h.pinchHeal.confuseIfLowers && !c.volatiles.has("confusion")) this.addVolatile(c, c, "confusion");
    }
    if (h.superEffectiveHeal) this.healMI(c, c.maxHp * h.superEffectiveHeal * m);
    if (h.pinchStats?.stats) this.boost(c, scaled(h.pinchStats.stats));
    if (h.pinchStats?.randomStat) {
      const open = (["atk", "def", "spa", "spd", "spe"] as BoostKey[]).filter((k) => c.boosts[k] < 6);
      if (open.length) this.boost(c, { [open[Math.floor(this.rng.next() * open.length)]]: h.pinchStats.randomStat * m });
    }
    if (h.onHitStats) this.boost(c, scaled(h.onHitStats.stats));
    if (h.pinchVolatile && !c.volatiles.has(h.pinchVolatile.volatile)) this.addVolatile(c, c, h.pinchVolatile.volatile);
    if (h.ppRestore) {
      const slot = c.ref.moves.find((x) => x.pp === 0) ?? c.ref.moves.find((x) => x.pp < x.maxPp);
      if (slot) { slot.pp = Math.min(slot.maxPp, slot.pp + h.ppRestore); this.msg(`${c.name} restored ${this.data.getMove(slot.id).name}'s PP!`); }
    }
    const cure = h.curesStatus;
    if (c.status && (cure === true || (Array.isArray(cure) && cure.includes(c.status)))) { c.status = null; this.msg(`${c.name} was cured of its status!`); }
    for (const v of h.curesVolatiles ?? []) if (c.volatiles.has(v)) this.endVolatile(c, v);
  }

  /** Turns for something `source` starts: explicit turns, else its item's extension, else the default. */
  turnsFor(id: Id, turns: number | undefined, source: BattleCreature | undefined, def: number): number {
    return turns ?? (source ? this.heldOf(source)?.extendsTurns?.[id] : undefined) ?? def;
  }

  /** Works out the move's final type/power after ability and field transforms. */
  resolveMoveType(user: BattleCreature, move: MoveDef): { type: string; powerMult: number; ignoreTypeChart: boolean } {
    let type = user.ref.moveTypes?.[move.id] ?? move.typeByForm?.[user.formId] ?? move.type;
    if (move.typeFromItem) type = this.heldOf(user)?.itemType ?? type;
    if (move.naturalGift) type = this.usableItem(user)?.naturalGift?.type ?? type;
    if (this.teraBlastActive(user, move)) type = user.terastallized!;
    if (move.typeByUserMode) type = move.typeByUserMode[user.altMode ? 1 : 0];
    if (move.combo && this.activeCombo?.user === user) type = this.activeCombo.type;
    if (move.typeFromIvs?.length === 16) {
      const iv = user.ref.ivs;
      const bits = (["hp", "atk", "def", "spe", "spa", "spd"] as const).reduce((n, k, i) => n + ((iv[k] % 2) << i), 0);
      type = move.typeFromIvs[Math.floor((bits * 15) / 63)];
    }
    if (move.typeFromUser) type = user.terastallized && user.terastallized !== "Stellar" ? user.terastallized : user.types[0] ?? "???";
    let powerMult = 1;
    let ignoreTypeChart = false;
    const tf = move.randomType && this.rolledMoveType?.id === move.id ? undefined : move.typeByField;
    if (move.randomType && this.rolledMoveType?.id === move.id) type = this.rolledMoveType.type;
    if (tf?.natural) {
      const nt = this.naturalType();
      if (nt && (!tf.groundedOnly || this.isGrounded(user))) { type = nt; powerMult *= tf.powerMultiplier ?? 1; }
    } else if (tf) {
      const onField = (!tf.groundedOnly || this.isGrounded(user)) && ((this.overlay && tf.terrain?.[this.overlay.id]) || (this.terrain && tf.terrain?.[this.terrain.id]));
      const ft = (this.activeWeather && tf.weather?.[this.activeWeather.id]) || onField;
      if (ft) { type = ft; powerMult *= tf.powerMultiplier ?? 1; }
    }
    const mt = user.hooks.onModifyMoveType;
    if (mt && (!mt.fromTypes || mt.fromTypes.includes(type)) && (!mt.flags || mt.flags.some((f) => move.flags.includes(f)))) {
      type = mt.toType;
      powerMult *= mt.powerMultiplier ?? 1;
      ignoreTypeChart = !!mt.ignoreTypeChart;
    }
    for (const tr of this.fieldMods().moveTransforms) {
      if ((tr.moveId && tr.moveId === move.id) || (!tr.moveId && tr.fromType === type)) {
        type = tr.toType;
        powerMult *= tr.powerMultiplier ?? 1;
      }
    }
    for (const r of this.turnRetypes) if (r.turn === this.turn && r.from === type) type = r.to;
    for (const [v] of user.volatiles) { const f = this.data.volatiles.get(v)?.forceMoveType; if (f) type = f; }
    return { type, powerMult, ignoreTypeChart };
  }

  /**
   * Applies damage. Returns HP actually removed. Overflow past current HP is always discarded.
   * Order: survive-at-full-HP items first, then boss shields, then normal HP loss.
   */
  applyDamage(target: BattleCreature, amount: number, opts: { indirect?: boolean; source?: BattleCreature; category?: "physical" | "special" | "status" } = {}): number {
    if (amount <= 0 || target.fainted) return 0;
    if (opts.indirect && target.hooks.magicGuard) return 0;
    const dc = opts.source && !opts.indirect && opts.category && opts.category !== "status" ? this.defHooks(opts.source, target).decoy : undefined;
    if (dc && !target.decoyUsed && (!dc.category || dc.category === opts.category)) {
      target.decoyUsed = true;
      this.msg(dc.message.replace(/\{name\}/g, target.name));
      this.decoyForm(target);
      if (dc.damagePercent) this.applyDamage(target, Math.max(1, Math.floor(target.maxHp * dc.damagePercent)), { indirect: true });
      return 0;
    }
    let amt = Math.min(Math.floor(amount), target.hp);
    if (opts.source && !opts.indirect && amt >= target.hp && target.hp === target.maxHp && this.defHooks(opts.source, target).sturdy) {
      amt = target.hp - 1;
      const sm = this.defHooks(opts.source, target).sturdyMessage;
      this.msg(sm ? sm.replaceAll("{name}", target.name) : `[${this.abilityName(target)}] ${target.name} endured the hit!`);
    }
    if (opts.source && !opts.indirect && amt >= target.hp && this.hasVolatileWith(target, (d) => !!d.endure)) {
      amt = target.hp - 1;
      this.msg(`${target.name} endured the hit!`);
    }
    const held = this.heldOf(target) ? this.data.items.get(target.item!) : undefined;
    if (amt >= target.hp && target.hp === target.maxHp && held && this.heldOf(target)?.surviveAtFullHp) {
      amt = target.hp - 1;
      target.item = null;
      this.msg(`${target.name} hung on using its ${held.name}!`);
    }
    const sc = held ? this.heldOf(target)?.surviveChance : undefined;
    if (sc && opts.source && !opts.indirect && amt >= target.hp && chance(this.rng, sc / 100)) {
      amt = target.hp - 1;
      this.msg(`${target.name} hung on using its ${held!.name}!`);
    }
    if (amt > 0) {
      target.damagedThisTurn = true;
      if (opts.source && !opts.indirect) target.hitBy.add(opts.source);
      if (opts.source && !opts.indirect && opts.category && opts.source.side !== target.side) {
        target.lastHit = { amount: amt, category: opts.category, from: opts.source };
        if (target.stored) { target.stored.damage += amt; target.stored.from = opts.source; }
        const cat = opts.category;
        if (!target.sprung && this.hasVolatileWith(target, (d) => !!d.springsOnHit?.categories.includes(cat as "physical"))) {
          target.sprung = true;
          const q = this.turnQueue, at = q ? q.findIndex((x, i) => i > this.turnPos && x.c === target) : -1;
          if (q && at >= 0) this.actNext(q[at]);
        }
      }
    }
    if (target.shields > 0) {
      const eff = this.breakEffect(target);
      const floorHp = Math.round(target.maxHp * frac(eff?.threshold ?? 0));
      if (target.hp - amt <= floorHp) {
        const removed = Math.max(0, target.hp - floorHp);
        this.breakShield(target, eff);
        return removed;
      }
    }
    const before = target.hp;
    target.hp = target.hp - amt;
    const dealt = before - target.hp;
    const struck = !!opts.source && !opts.indirect && opts.source !== target;
    if (struck) target.timesHit++;
    if (target.fainted) this.goDown(target, struck ? opts.source : undefined);
    else {
      if (struck) for (const v of [...target.volatiles.keys()]) { const bw = this.data.volatiles.get(v)?.boostWhenHit; if (bw) this.boost(target, bw); }
      this.checkThreshold(target);
      const so = target.hooks.switchOutBelow;
      if (so && struck && opts.source!.side !== target.side && before > target.maxHp * so && target.hp <= target.maxHp * so) this.queueEject({ holder: target, by: opts.source, ability: true });
    }
    return dealt;
  }

  heldOf(c: BattleCreature) {
    if (c.item && c.volatiles.size && this.hasVolatileWith(c, (d) => !!d.suppressesItem)) return undefined;
    if (c.item && this.pseudo.size && [...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.suppressesItems)) return undefined;
    const h = c.item && !c.hooks.klutz ? this.fieldHeld(c.item) : undefined;
    if (h?.species) {
      // a copy of that species doesn't count, only the creature itself
      const sp = c.transformed ? this.data.getSpecies(c.preTransformForm) : c.species;
      if (c.transformed && h.notWhenTransformed) return undefined;
      if (!h.species.some((id) => id === sp.id || id === sp.baseSpecies || (sp.baseDexId != null && id === String(sp.baseDexId)))) return undefined;
    }
    return h;
  }
  /** An item's held effects as the active field changes them (itemOverrides). */
  fieldHeld(id: Id): ItemDef["held"] {
    const base = this.data.items.get(id)?.held;
    const parts = this.fieldParts();
    if (!parts.some((p) => p.mods.itemOverrides?.[id])) return base;
    const key = `${this.partsKey()}|${id}`;
    let h = this.fieldHeldCache.get(key);
    if (!h) {
      h = { ...(base ?? {}) };
      for (const p of parts) Object.assign(h, p.mods.itemOverrides?.[id] ?? {});
      this.fieldHeldCache.set(key, h);
    }
    return h;
  }
  /** An ability's hooks as the active field changes them (abilityOverrides; null turns it off), or undefined if unchanged. */
  fieldHooks(id: Id, role?: FieldRole | null, c?: BattleCreature): AbilityHooks | undefined {
    const parts = this.fieldParts();
    const extra = role?.hooks;
    let ih: AbilityHooks | undefined, ihKey = "";
    if (c?.item) for (let j = 0; j < parts.length; j++) {
      const p = parts[j];
      const i = p.mods.itemHooks?.findIndex((e) => e.items.includes(c.item!) && (!e.species || e.species.includes(c.rootId))) ?? -1;
      if (i >= 0) { ih = p.mods.itemHooks![i].hooks; ihKey = `|${j}#${i}`; break; }
    }
    if (!extra && !ih && !parts.some((p) => p.mods.abilityOverrides && id in p.mods.abilityOverrides)) return undefined;
    const key = `${this.partsKey()}|${id}|${extra ? role!.id : ""}${ihKey}`;
    let h = this.fieldHooksCache.get(key);
    if (!h) {
      h = { ...(this.data.abilities.get(id)?.hooks ?? {}) };
      for (const p of parts) {
        const o = p.mods.abilityOverrides;
        if (!o || !(id in o)) continue;
        if (o[id] === null) h = {}; else Object.assign(h, o[id]);
      }
      if (extra) {
        const r = h as Record<string, unknown>;
        for (const [k, v] of Object.entries(extra)) r[k] = Array.isArray(v) && Array.isArray(r[k]) ? [...(r[k] as unknown[]), ...v] : v;
      }
      if (ih) Object.assign(h, ih);
      this.fieldHooksCache.set(key, h);
    }
    return h;
  }

  /** Held-item reactions to one damaging hit (both sides). */
  /** The stockpile goes, and with it the stat stages it gave. */
  releaseStockpile(c: BattleCreature) {
    if (!c.stockpile) return;
    c.stockpile = 0;
    for (const [k, v] of Object.entries(c.stockpileGains) as [BoostKey, number][]) c.boosts[k] = Math.max(-6, Math.min(6, c.boosts[k] - v));
    c.stockpileGains = {};
    this.msg(`${c.name}'s stockpiled effect wore off!`);
  }
  /** A foe that makes contact with a holder of a contactStatus volatile gets that status (Beak Blast). */
  contactStatusFrom(user: BattleCreature, target: BattleCreature, move: MoveDef) {
    if (user.fainted || user.status || user.side === target.side || !this.makesContact(user, move)) return;
    for (const v of [...target.volatiles.keys()]) {
      const cs = this.data.volatiles.get(v)?.contactStatus;
      if (cs && !user.status && !this.statusImmune(user, cs, target)) this.inflictStatus(user, cs, target);
    }
  }
  afterHitItems(user: BattleCreature, target: BattleCreature, move: MoveDef, eff: number, type: string) {
    const th = this.heldOf(target);
    const tName = target.item ? this.data.items.get(target.item)?.name : "";
    if (th?.airborneUntilHit && !target.fainted) { target.item = null; this.msg(`${target.name}'s ${tName} popped!`); }
    else if (th?.superEffectiveStats && eff > 1 && !target.fainted) {
      target.item = null;
      this.msg(`${target.name}'s ${tName} activated!`);
      this.boost(target, th.superEffectiveStats);
    } else if (th?.superEffectiveHeal && eff > 1 && !target.fainted && this.canEatBerry(target)) {
      this.consumeItem(target);
      this.healMI(target, target.maxHp * th.superEffectiveHeal * this.berryMult(target));
      this.msg(`${target.name} restored HP using its ${tName}!`);
    } else if (th?.onHitStats && !target.fainted && move.category !== "status"
      && (!th.onHitStats.categories || th.onHitStats.categories.includes(move.category))
      && (!th.onHitStats.types || th.onHitStats.types.includes(type)) && (!th.berry || this.canEatBerry(target))) {
      this.msg(`${target.name}'s ${tName} activated!`);
      const m = th.berry ? this.berryMult(target) : 1;
      this.consumeItem(target);
      this.boost(target, Object.fromEntries(Object.entries(th.onHitStats.stats).map(([k, v]) => [k, v * m])));
    }
    const rt = th?.retaliate;
    if (rt && move.category === rt.category && !user.fainted && !user.hooks.magicGuard && this.canEatBerry(target)) {
      this.consumeItem(target);
      this.msg(`${user.name} was hurt by ${target.name}'s ${tName}!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * rt.percent)), { indirect: true });
    }
    if ((th?.ejectOnHit || (th?.dragsAttacker && user.side !== target.side)) && !target.fainted && !user.fainted) {
      this.queueEject(th.ejectOnHit ? { holder: target, by: user } : { holder: target, drag: user, by: user });
    }
    if (th?.contactDamagePercent && this.makesContact(user, move) && !user.fainted) {
      this.msg(`${user.name} was hurt by ${target.name}'s ${tName}!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * th.contactDamagePercent)), { indirect: true });
    }
    const uh = this.heldOf(user);
    const flinchesAlready = (move.onHitEffects ?? []).some((e) => e.type === "volatile" && e.volatile === "flinch");
    const fc = Math.max(uh?.flinchChance ?? 0, user.hooks.flinchChance ?? 0);
    if (fc && !flinchesAlready && !target.fainted && !target.hooks.volatileImmunities?.includes("flinch")
      && !this.defHooks(user, target).blockSecondaries && !th?.blockSecondaries && chance(this.rng, fc / 100)) {
      target.volatiles.set("flinch", 1);
    }
  }

  /** Consumable pinch heal (checked after HP drops). */
  checkPinchHeal(c: BattleCreature) {
    const held = this.heldOf(c);
    const h = held?.pinchHeal, ps = held?.pinchStats, pv = held?.pinchVolatile;
    if (c.fainted || !this.canEatBerry(c)) return;
    if (h && c.hp <= c.maxHp * this.pinchAt(c, h.belowPercent)) {
      const name = this.data.items.get(c.item!)!.name, m = this.berryMult(c);
      this.consumeItem(c);
      this.healMI(c, h.amount !== undefined ? h.amount * m : c.maxHp * frac(h.healPercent ?? 0) * m);
      this.msg(`${c.name} restored HP using its ${name}!`);
      if (h.confuseIfLowers && this.data.natures.get(c.ref.nature)?.minus === h.confuseIfLowers && !c.volatiles.has("confusion")) this.addVolatile(c, c, "confusion");
    } else if (ps && c.hp <= c.maxHp * this.pinchAt(c, ps.belowPercent)) {
      const name = this.data.items.get(c.item!)!.name, m = this.berryMult(c);
      this.consumeItem(c);
      this.msg(`${c.name} used its ${name}!`);
      if (ps.stats) this.boost(c, Object.fromEntries(Object.entries(ps.stats).map(([k, v]) => [k, v * m])));
      if (ps.randomStat) {
        const open = (["atk", "def", "spa", "spd", "spe"] as BoostKey[]).filter((k) => c.boosts[k] < 6);
        if (open.length) this.boost(c, { [open[Math.floor(this.rng.next() * open.length)]]: ps.randomStat * m });
      }
    } else if (pv && c.hp <= c.maxHp * this.pinchAt(c, pv.belowPercent) && !c.volatiles.has(pv.volatile)) {
      const name = this.data.items.get(c.item!)!.name;
      this.consumeItem(c);
      this.msg(`${c.name} used its ${name}!`);
      this.addVolatile(c, c, pv.volatile);
    }
  }
  // ------------------------------------------------------------------ bosses
  /** The effect for the shield that would break next. */
  breakEffect(c: BattleCreature): BossEffect | undefined {
    return c.boss?.onBreak?.[String(c.shields)] ?? c.boss?.onBreak?.["*"];
  }

  breakShield(c: BattleCreature, eff: BossEffect | undefined) {
    c.hp = c.maxHp;
    c.shields--;
    this.msg(`${c.name}'s shield shattered! (${c.shields} left)`);
    if (eff) this.applyBossEffect(c, eff);
    if (!c.fainted) this.checkThreshold(c);
  }

  bossImmune(target: BattleCreature, move: MoveDef): boolean {
    if (!target.boss?.immunities?.moves?.includes(move.id)) return false;
    this.msg(`${target.name} resisted the attack!`);
    return true;
  }

  private bossSideChange(side: Side, ch: BossSideChange) {
    const hz = this.data.hazards.get(ch.id);
    if (hz) {
      const cur = side.hazards.get(ch.id) ?? 0;
      side.hazards.set(ch.id, Math.min(hz.maxLayers, cur + (ch.layers ?? 1)));
      this.msg(`${hz.name} surrounded ${side.id === 0 ? "your" : "the opposing"} side!`);
      return;
    }
    const sc = this.data.sideConditions.get(ch.id);
    if (!sc) return;
    side.conditions.set(ch.id, ch.turns ?? sc.defaultTurns);
    this.msg(`${sc.name} took hold on ${side.id === 0 ? "your" : "the opposing"} side!`);
    if ((sc.speedMultiplier ?? 1) > 1) {
      for (const a of side.active) if (a && !a.fainted && a.hooks.onAllyTailwind) this.boost(a, a.hooks.onAllyTailwind.stats);
    }
  }

  /** Applies a boss effect (on entry or on a shield break), in BossEffect field order. */
  applyBossEffect(c: BattleCreature, e: BossEffect) {
    const foes = () => this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
    const own = () => this.ownSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
    if (e.message) this.msg(e.message.replace(/\{name\}|\{1\}/g, c.name));
    if (e.terrain) this.setTerrain(e.terrain, e.terrainTurns, undefined, true);
    for (const v of e.bossVolatiles ?? []) { c.volatiles.delete(v.volatile); this.addVolatile(c, c, v.volatile, v.turns); }
    for (const v of e.foeVolatiles ?? []) for (const f of foes()) this.addVolatile(c, f, v.volatile, v.turns);
    if (e.form) {
      const id = c.resolveForm(e.form);
      if (id && id !== c.formId) {
        c.settleForm(id, true, false); // a boss's next form keeps its HP percentage
        this.msg(`${c.name} transformed into ${c.species.name}!`);
      }
    }
    if (e.ability) {
      c.ability = e.ability;
      this.msg(`${c.name} gained ${this.data.abilities.get(e.ability)?.name ?? e.ability}!`);
      this.runSwitchInAbility(c);
    }
    if (e.weather) this.setWeather(e.weather, e.weatherTurns);
    if (e.cureStatus && c.status) { c.status = null; this.msg(`${c.name} recovered from its status!`); }
    if (e.clearVolatiles) {
      const list = e.clearVolatiles === true ? NEGATIVE_VOLATILES : e.clearVolatiles;
      let any = false;
      for (const v of list) any = c.volatiles.delete(VOLATILE_ALIASES[v] ?? v) || any;
      if (any) this.msg(`${c.name} cleared itself of negative effects!`);
    }
    if (e.clearStatDrops) {
      for (const k of BOOST_KEYS) if (c.boosts[k] < 0) c.boosts[k] = 0;
      this.msg(`${c.name} cleared itself of stat drops!`);
    }
    if (e.resetStats) {
      c.boosts = zeroBoosts();
      this.msg(`${c.name} cleared itself of stat changes!`);
    }
    if (e.foeStatus) for (const f of foes()) this.inflictStatus(f, e.foeStatus);
    if (e.bossSideStatus) for (const f of own()) this.inflictStatus(f, e.bossSideStatus);
    for (const ch of e.foeSide ?? []) this.bossSideChange(this.foeSide(c), ch);
    for (const ch of e.bossSide ?? []) this.bossSideChange(this.ownSide(c), ch);
    if (e.pseudo) this.setPseudo(e.pseudo, e.pseudoTurns, false);
    if (e.types) { c.setTypes(e.types); this.msg(`${c.name} became ${e.types.join("/")} type!`); }
    if (e.moves) {
      c.originalMoves ??= c.ref.moves.map((m) => ({ ...m }));
      c.ref.moves = e.moves.map((id) => { const pp = this.data.getMove(id).pp; return { id, pp, maxPp: pp }; });
      this.msg(`${c.name} changed its moves!`);
    }
    if (e.item !== undefined) {
      c.item = e.item;
      if (e.item) this.msg(`${c.name} is now holding ${this.data.items.get(e.item)?.name ?? e.item}!`);
    }
    if (e.bossStats) this.boost(c, e.bossStats);
    if (e.foeStats) for (const f of foes()) this.boost(f, e.foeStats, c);
  }

  heal(c: BattleCreature, amount: number) {
    if (c.fainted || this.hasVolatileWith(c, (d) => !!d.blocksHealing)) return;
    c.hp = c.hp + Math.max(1, Math.floor(amount));
    this.checkThreshold(c);
  }

  /** when: "hp" as HP changes, "entry" on switch-in, "turnEnd" at the end of the turn. */
  checkThreshold(c: BattleCreature, when: "hp" | "entry" | "turnEnd" = "hp") {
    const th = c.hooks.onHpThreshold;
    if (!th || c.fainted || c.megaEvolved) return;
    if (th.atEndOfTurn ? !(when === "turnEnd" || (when === "entry" && th.onEntry)) : when === "turnEnd") return;
    if (th.minLevel !== undefined && c.ref.level < th.minLevel) return;
    const abName = this.data.abilities.get(c.ability)?.name ?? c.ability;
    if (c.transformed && (th.aboveForm || th.belowForm || th.formChange)) return; // a copy keeps the form it copied
    if (th.aboveForm || th.belowForm) {
      // two-way: the form always tracks which side of the threshold HP is on
      const below = c.hp <= Math.floor(c.maxHp * th.threshold);
      const key = below ? th.belowForm : th.aboveForm;
      const id = key ? c.resolveForm(key) : null;
      if (id && id !== c.formId) {
        c.changeForm(id, false);
        this.msg(`[${abName}] ${c.name} changed into ${c.species.name}!`);
      }
      return;
    }
    if (th.once !== false && c.thresholdFired) return;
    if (c.hp <= Math.floor(c.maxHp * th.threshold)) {
      c.thresholdFired = true;
      const target = th.formChange ? c.resolveForm(th.formChange) : null;
      if (target && target !== c.formId) {
        c.settleForm(target, false);
        this.msg(`[${abName}] ${c.name} transformed into ${c.species.name}!`);
      }
      if (th.stats) this.boost(c, th.stats);
    }
  }

  /** The move makes contact for this user (Long Reach turns contact off). */
  makesContact(user: BattleCreature, move: MoveDef) {
    if ((!move.flags.includes("contact") && this.catOf(user, move) === move.category) || user.hooks.noContact) return false;
    const h = this.heldOf(user);
    return !h?.noContact && !(h?.flagPower?.noContact && move.flags.includes(h.flagPower.flag));
  }
  /** Items that fire as soon as a field or pseudo-weather is up (terrain seeds, Room Service). */
  activationItems() {
    const fields = [this.terrain?.id, this.overlay?.id];
    for (const c of this.allActive()) {
      const bh = c.hooks.boostHighestStat;
      if (bh && !c.boosterActive && this.heldOf(c)?.boostsHighestStat && !this.condOk(c, bh)) {
        this.msg(`${c.name} used its ${this.data.getItem(c.item!).name} to activate its ${this.abilityName(c)}!`);
        this.consumeItem(c);
        c.boosterActive = true;
      }
      const fs = this.heldOf(c)?.fieldSeeds;
      const seedField = fs && [this.terrain?.id, this.overlay?.id].find((f) => f && fs[f]);
      if (seedField) { this.useFieldSeed(c, fs[seedField]); continue; }
      const w = this.heldOf(c)?.whenActive;
      if (!w || !(w.fields?.some((f) => fields.includes(f)) || w.pseudo?.some((p) => this.pseudo.has(p)))) continue;
      this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} activated!`);
      this.consumeItem(c);
      this.boost(c, w.stats);
    }
  }
  /** A field seed (Rejuvenation) goes off: it is used up and its effect for this field is applied to the holder. */
  useFieldSeed(c: BattleCreature, s: FieldSeedEffect) {
    const name = this.data.getItem(c.item!).name;
    this.msg(`${c.name}'s ${name} activated!`);
    this.consumeItem(c);
    if (s.rule) this.applyFieldRule(s.rule, name, [c]);
    if (s.types && !c.fainted) { c.setTypes(s.types); this.msg(`${c.name} became ${s.types.join("/")} type!`); }
    if (s.ability && !c.fainted) { c.ability = s.ability; this.msg(`${c.name}'s ability became ${this.abilityName(c)}!`); }
    for (const id of s.moves ?? []) if (!c.fainted && this.data.moves.has(id)) this.applyEffects(c, this.data.getMove(id), [c], new Set(), 0);
    if (s.effects?.length && !c.fainted) this.applyEffects(c, { ...this.fallbackMove, id: "field-seed", category: "status", onHitEffects: s.effects }, [c], new Set(), 0);
    for (const h of s.hazardsBothSides ?? []) {
      const def = this.data.hazards.get(h);
      if (!def) continue;
      for (const side of this.sides) if (!side.hazards.has(h)) side.hazards.set(h, 1);
      this.msg(`${def.name} was laid on both sides!`);
    }
    if (s.recharge && !c.fainted) c.volatiles.set("recharge", -1);
  }
  /** Switches waiting for the current action to finish: Eject Button / Pack holders, and Red Card victims. */
  pendingEjects: { holder: BattleCreature; drag?: BattleCreature; by?: BattleCreature; ability?: boolean }[] = [];
  queueEject(e: { holder: BattleCreature; drag?: BattleCreature; by?: BattleCreature; ability?: boolean }) {
    if (!this.pendingEjects.some((p) => p.holder === e.holder)) this.pendingEjects.push(e);
  }
  /** Carries out the waiting item switches, in the order they were triggered. */
  runEjects() {
    while (this.pendingEjects.length) {
      const { holder: h, drag, ability } = this.pendingEjects.shift()!;
      if (ability) {
        if (this.ended || h.fainted || !h.isActive) continue;
        if (this.opts.wild && h.side === 1) { this.msg(`[${this.abilityName(h)}] ${h.name} fled!`); this.fled = true; this.finish(); return; }
        const bench = this.benchFor(h.side);
        if (!bench.length) continue;
        this.msg(`[${this.abilityName(h)}] ${h.name} retreated!`);
        const side = this.sides[h.side];
        this.doSwitch(side, side.active.indexOf(h), bench[0]);
        continue;
      }
      if (this.ended || h.fainted || !h.isActive || !h.item) continue;
      const held = this.heldOf(h), name = this.data.getItem(h.item).name;
      if (drag) {
        if (!held?.dragsAttacker || drag.fainted || !drag.isActive || this.fieldParts().find((p) => p.mods.blocksForcedSwitches)?.mods.blocksForcedSwitches) continue;
        const side = this.sides[drag.side];
        const bench = this.benchFor(drag.side);
        if (!bench.length && !this.opts.wild) continue;
        this.msg(`${h.name} held up its ${name} against ${drag.name}!`);
        this.consumeItem(h);
        if (drag.boss || drag.hooks.anchored || this.hasVolatileWith(drag, (d) => !!d.anchored)) continue;
        if (this.opts.wild) { this.msg(`${drag.name} was blown away!`); this.fled = true; this.finish(); return; }
        const to = bench[randInt(this.rng, 0, bench.length - 1)];
        this.msg(`${drag.name} was dragged out!`);
        this.doSwitch(side, side.active.indexOf(drag), to);
      } else {
        if (!held?.ejectOnHit && !held?.ejectOnStatDrop) continue;
        const bench = this.benchFor(h.side);
        if (!bench.length) continue;
        this.msg(`${h.name} is switched out with the ${name}!`);
        this.consumeItem(h);
        const side = this.sides[h.side];
        this.doSwitch(side, side.active.indexOf(h), bench[0]);
      }
    }
  }
  /** Blunder Policy style: the holder's move missed on accuracy. */
  missItem(user: BattleCreature) {
    this.queueStageEvent("miss");
    const st = this.heldOf(user)?.onMissStats;
    if (!st || user.fainted) return;
    this.msg(`${user.name}'s ${this.data.getItem(user.item!).name} activated!`);
    this.consumeItem(user);
    this.boost(user, st);
  }
  /** Throat Spray style: the holder used a move with the item's flag that hit. */
  afterMoveItem(user: BattleCreature, move: MoveDef) {
    const am = this.heldOf(user)?.afterMoveStats;
    if (am && !user.fainted && move.flags.includes(am.flag)) {
      this.msg(`${user.name}'s ${this.data.getItem(user.item!).name} activated!`);
      this.consumeItem(user);
      this.boost(user, am.stats);
    }
    const ha = user.hooks.afterMoveStats;
    if (ha && !user.fainted && move.flags.includes(ha.flag)) this.boost(user, ha.stats);
  }

  /** Set once start() has sent the leads out (field roles wait for it). */
  started = false;
  private roleCache: { roles: FieldRole[]; bySide: Map<BattleCreature, FieldRole>[] } | null = null;
  /** The active field's roles: the first field part that lists any. */
  fieldRoles(): FieldRole[] | undefined {
    for (const p of this.fieldParts()) if (p.mods.roles?.length) return p.mods.roles;
    return undefined;
  }
  /** The creature's role under the active field, if it has one. */
  roleOf(c: BattleCreature): FieldRole | null {
    if (!this.started) return null;
    const roles = this.fieldRoles();
    if (!roles) return null;
    if (this.roleCache?.roles !== roles) this.roleCache = { roles, bySide: this.sides.map((sd) => this.assignRoles(sd.party, roles)) };
    return this.roleCache.bySide[c.side].get(c) ?? null;
  }
  private assignRoles(party: BattleCreature[], roles: FieldRole[]): Map<BattleCreature, FieldRole> {
    const out = new Map<BattleCreature, FieldRole>();
    for (const r of roles) for (const m of r.match) {
      const hits = party.filter((c) => !out.has(c) && this.roleMatch(c, m, party));
      for (const c of r.single ? hits.slice(0, 1) : hits) out.set(c, r);
      if (r.single && hits.length) break;
    }
    return out;
  }
  private roleMatch(c: BattleCreature, m: RoleMatch, party: BattleCreature[]): boolean {
    if (m.lastSlot && c.partyIndex !== party.length - 1) return false;
    if (m.lead && !c.startedActive) return false;
    if (m.abilities && !m.abilities.includes(c.ability)) return false;
    if (m.items && !(c.item && m.items.includes(c.item))) return false;
    if (m.lowestMaxHp) {
      let low = party[0];
      for (const o of party) if (o.maxHp < low.maxHp) low = o;
      if (low !== c) return false;
    }
    if (m.highestStat && !m.highestStat.includes(this.highestStat(c))) return false;
    return true;
  }

  /** Raw stat (no stages or modifiers) that a highest-stat ability picks; ties go to the earlier stat. */
  highestStat(c: BattleCreature): "atk" | "def" | "spa" | "spd" | "spe" {
    let best: "atk" | "def" | "spa" | "spd" | "spe" = "atk";
    for (const k of ["def", "spa", "spd", "spe"] as const) if (c.stats[k] > c.stats[best]) best = k;
    return best;
  }

  /** Set around a boost() call: lines that replace the "rose" message per stat (switch-in selfStatsMessages). */
  boostMessages: { c: BattleCreature; lines: Partial<Record<BoostKey, string>> } | null = null;
  /** Set by computeDamage when a veilMessage hook softened the hit; shown once for the real hit. */
  veilNote: string | null = null;
  boost(c: BattleCreature, stats: Partial<Record<BoostKey, number>>, source?: BattleCreature, reflected = false) {
    if (c.fainted) return;
    const mult = c.hooks.statChangeMultiplier ?? 1;
    let droppedByFoe = false;
    const gained: Partial<Record<BoostKey, number>> = {};
    for (const [k, v0] of Object.entries(stats) as [BoostKey, number][]) {
      const v = v0 * mult;
      if (v < 0 && source && source.side !== c.side && [...this.ownSide(c).conditions.keys()].some((id) => this.data.sideConditions.get(id)?.blocksStatDrops)) {
        this.msg(`${c.name} is protected by the mist!`); continue;
      }
      if (v < 0 && source && source.side !== c.side && this.heldOf(c)?.blocksFoeStatDrops) {
        this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} prevents its stats from being lowered!`); continue;
      }
      const veil = v < 0 ? this.allyGuardFor(c, source) : undefined;
      if (veil) { this.msg(`[${this.abilityName(veil)}] ${c.name}'s stats were not lowered!`); continue; }
      if (v < 0 && source && source !== c) {
        const p = this.defHooks(source, c).preventStatDrops;
        if (p === true || p?.includes(k)) { this.msg(`[${this.abilityName(c)}] ${c.name}'s ${STAT_LABEL[k]} was not lowered!`); continue; }
        if (!reflected && source.side !== c.side && this.defHooks(source, c).mirrorStats) {
          this.msg(`[${this.abilityName(c)}] ${c.name} reflected the stat drop!`);
          this.boost(source, { [k]: v0 }, c, true);
          continue;
        }
      }
      const before = c.boosts[k];
      c.boosts[k] = Math.max(-6, Math.min(6, before + v));
      const custom = c.boosts[k] !== before && this.boostMessages?.c === c ? this.boostMessages.lines[k] : undefined;
      if (custom !== undefined) { if (custom) this.msg(custom.replaceAll("{name}", c.name)); }
      else if (c.boosts[k] !== before) this.msg(`${c.name}'s ${STAT_LABEL[k]} ${v > 0 ? "rose" : "fell"}${Math.abs(v) > 2 ? " drastically" : Math.abs(v) > 1 ? (v > 0 ? " sharply" : " harshly") : ""}!`);
      else if (v !== 0) this.msg(`${c.name}'s ${STAT_LABEL[k]} won't go any ${v > 0 ? "higher" : "lower"}!`);
      if (c.boosts[k] < before) c.loweredTurn = this.turn;
      if (c.boosts[k] > before) c.raisedTurn = this.turn;
      if ((k === "eva" && c.boosts[k] > before) || ((k === "eva" || k === "acc") && c.boosts[k] < before)) this.queueStageEvent("accuracyEvasion");
      if (c.boosts[k] < before && source && source !== c) droppedByFoe = true;
      if (c.boosts[k] > before) gained[k] = (gained[k] ?? 0) + c.boosts[k] - before;
      if (c.boosts[k] < before && !c.fainted && this.heldOf(c)?.ejectOnStatDrop) this.queueEject({ holder: c });
    }
    if (droppedByFoe && !c.fainted && c.hooks.onStatDropped) this.boost(c, c.hooks.onStatDropped.stats);
    if (!this.copyingBoosts && Object.keys(gained).length) for (const o of this.foeSide(c).active) {
      if (!o || o.fainted || !o.hooks.copyFoeBoosts) continue;
      this.msg(`[${this.abilityName(o)}] ${o.name} copied ${c.name}'s stat changes!`);
      this.copyingBoosts = true;
      try { this.boost(o, gained, o); } finally { this.copyingBoosts = false; }
    }
    if (!c.fainted && this.heldOf(c)?.restoresLoweredStats && Object.values(c.boosts).some((b) => b < 0)) {
      this.msg(`${c.name} returned its lowered stats to normal using its ${this.data.getItem(c.item!).name}!`);
      this.consumeItem(c);
      for (const k of Object.keys(c.boosts) as BoostKey[]) if (c.boosts[k] < 0) c.boosts[k] = 0;
    }
    if (!reflected && Object.keys(gained).length) {
      for (const f of this.foeSide(c).active) {
        if (!f || f.fainted || !this.heldOf(f)?.copiesFoeBoosts) continue;
        this.msg(`${f.name} used its ${this.data.getItem(f.item!).name} to copy ${c.name}'s stat changes!`);
        this.consumeItem(f);
        this.boost(f, gained, undefined, true);
      }
    }
  }

  /** Creatures whose HP has run out and whose fainting is still to be dealt with; `by` is whoever struck them down with a move. */
  private faintQueue: { c: BattleCreature; by?: BattleCreature }[] = [];
  /** Above 0 while something is being carried out (a move, an end-of-turn effect): faints wait until it is done. */
  private faintHold = 0;
  /** c's HP has run out. */
  private goDown(c: BattleCreature, by?: BattleCreature) {
    c.falling = true;
    this.faintQueue.push({ c, by });
    if (!this.faintHold) this.processFaints();
  }
  /** Deals with the creatures that have run out of HP, in the order they did: Destiny Bond, Soul-Heart, exp and so on, then Moxie-type boosts once for all of them. */
  processFaints() {
    const downed: { c: BattleCreature; by?: BattleCreature }[] = [];
    while (this.faintQueue.length) {
      const { c, by } = this.faintQueue.shift()!;
      const foe = by && by.side !== c.side ? by : undefined;
      const takesDown = !!foe && this.hasVolatileWith(c, (d) => !!d.faintTakesAttacker);
      const grudge = !!foe && this.hasVolatileWith(c, (d) => !!d.faintDrainsPp);
      this.onFaint(c);
      if (takesDown && !foe!.fainted) { this.msg(`${c.name} took its attacker down with it!`); this.faintSelf(foe!); }
      const ft = this.fieldTrigger;
      if (grudge && ft?.user === foe) {
        const slot = foe!.ref.moves.find((x) => x.id === ft!.move.id);
        if (slot && slot.pp > 0) { slot.pp = 0; this.msg(`${foe!.name}'s ${ft!.move.name} lost all its PP due to the grudge!`); }
      }
      downed.push({ c, by });
    }
    if (downed.length) this.koRewards(downed);
  }
  /** What a creature gets for striking others down: Moxie-type boosts scaled by how many went down together, and a field's koBoost for each. */
  private koRewards(downed: { c: BattleCreature; by?: BattleCreature }[]) {
    const src = downed[downed.length - 1].by, n = downed.length;
    let ko = src && !src.fainted ? src.hooks.onKO : undefined;
    if (ko?.once) { if (src!.koBoosted) ko = undefined; else src!.koBoosted = true; }
    if (ko?.stats) this.boost(src!, ko.once ? ko.stats : Object.fromEntries(Object.entries(ko.stats).map(([k, v]) => [k, v! * n])));
    if (ko?.highestStat) this.boost(src!, { [this.highestStat(src!)]: ko.highestStat * n });
    let kb = 0;
    for (const p of this.fieldParts()) kb += p.mods.koBoost ?? 0;
    if (kb) for (const { c, by } of downed) if (by && !by.fainted) this.boost(by, { [this.highestStat(c)]: kb });
  }
  /** Whoever fainted last: if both sides are out of creatures at once, its side wins (so blowing up with your last one loses). */
  lastFainted: BattleCreature | null = null;
  onFaint(c: BattleCreature) {
    c.falling = false;
    this.lastFainted = c;
    this.msg(`${c.name} fainted!`);
    this.restartAbilities(this.gasLeaving(c));
    this.primalCheck(c);
    this.freeCarried(c, true);
    this.releaseHeld(c);
    c.carriedBy = null;
    if (c.commandedBy) { c.commandedBy.commanding = null; c.commandedBy = null; }
    if (c.commanding) { c.commanding.commandedBy = null; c.commanding = null; }
    c.terastallized = null;
    this.sides[c.side].lastFaintTurn = this.turn;
    c.status = null;
    for (const o of this.allActive()) if (o !== c && o.hooks.onAnyFaint) this.boost(o, o.hooks.onAnyFaint.stats);
    const heir = this.allyOf(c);
    if (heir?.hooks.inheritsAllyAbility && !this.data.abilities.get(c.ability)?.hooks?.cantBeCopied && heir.ability !== c.ability) {
      heir.ability = c.ability;
      this.msg(`${heir.name} took over ${c.name}'s ${this.abilityName(heir)}!`);
    }
    if (c.side === 1) this.awardExp(c);
  }

  /** Records which player creatures have been on the field with which foes. */
  noteMatchups() {
    const foes = this.sides[1].active.filter((c): c is BattleCreature => !!c && !c.fainted);
    for (const c of this.sides[0].active) if (c && !c.fainted) for (const f of foes) f.facedBy.add(c.partyIndex);
  }

  awardExp(defeated: BattleCreature) {
    const base = defeated.baseExp;
    const amount = Math.floor((base * defeated.ref.level) / 7 * (this.opts.wild ? 1 : 1.5));
    const evYield = evYieldOf(this.data, defeated.formId);
    // everyone who battled this foe gets full exp; with Exp. Share the rest of the party gets half
    for (const c of this.sides[0].party) {
      if (c.fainted) continue;
      const share = defeated.facedBy.has(c.partyIndex) ? amount : this.opts.expShare ? Math.floor(amount / 2) : 0;
      if (share <= 0) continue;
      // effort values first (as in the games), from everyone who earns exp, even at the level cap
      gainEvs(this.data, c.ref, evYield);
      // a transformed creature learns moves into its own set, and only its HP grows: the copied stats stay
      const copied = c.savedMoves ? c.ref.moves : null;
      if (copied) c.ref.moves = c.savedMoves!;
      const r = gainExp(this.data, c.ref, share, this.levelCap);
      if (copied) c.ref.moves = copied;
      if (r.levelsGained > 0) {
        c.stats = c.transformed ? { ...c.stats, hp: calcStats(this.data, c.ref, c.preTransformForm).hp } : calcStats(this.data, c.ref, c.formId);
        this.msg(`${c.name} grew to level ${c.ref.level}!`);
      }
      r.learned.forEach((m) => this.msg(`${c.name} learned ${this.data.getMove(m).name}!`));
      for (const m of r.offered) {
        // recorded before the line so whoever watches the log can tie the line to its offer
        this.moveOffers.push({ creature: c.ref, move: m });
        this.msg(`${c.name} wants to learn ${this.data.getMove(m).name}, but it already knows four moves.`);
      }
    }
  }

  // ------------------------------------------------------------------ entry / switching
  onEntry(c: BattleCreature) {
    c.isActive = true;
    c.moveActions = 0;
    this.applyEntryForms(c);
    if (c.hooks.typeFromItem) { const it = this.heldOf(c)?.itemType; if (it) c.setTypes([it]); }
    const hwSlot = this.sides[c.side].active.indexOf(c);
    const hw = this.healingWishes.find((w) => w.side === c.side && w.slot === hwSlot);
    if (hw && (c.hp < c.maxHp || c.status || (hw.restorePp && c.ref.moves.some((m) => m.pp < m.maxPp)))) {
      this.healingWishes.splice(this.healingWishes.indexOf(hw), 1);
      c.hp = c.maxHp; c.status = null;
      if (hw.restorePp) for (const m of c.ref.moves) m.pp = m.maxPp;
      this.msg(hw.message.replace(/\{name\}/g, c.name));
      if (hw.stats) this.boost(c, hw.stats);
    }
    this.noteMatchups();
    const side = this.ownSide(c);
    for (const [hz, layers] of this.heldOf(c)?.hazardImmune || this.openingEntries ? [] : side.hazards) {
      const def = this.data.hazards.get(hz);
      let hto: { type: string; message?: string; hitsAirborne?: boolean } | undefined;
      for (const p of this.fieldParts()) hto = p.mods.hazardTypes?.[hz] ?? hto;
      const vh = this.fieldParts().find((p) => p.mods.vanishingHazards?.hazards.includes(hz))?.mods.vanishingHazards;
      if (vh) { side.hazards.delete(hz); if (vh.message) this.msg(vh.message); continue; }
      if (!def || (def.groundedOnly && !this.isGrounded(c) && !hto?.hitsAirborne)) continue;
      if (this.swallowedHazard(hz)) continue;
      if (def.absorbedByTypes?.some((t) => c.types.includes(t)) && this.isGrounded(c) && !this.fieldParts().some((p) => p.mods.unabsorbedHazards?.includes(hz))) {
        side.hazards.delete(hz);
        this.msg(`${c.name} absorbed the ${def.name}!`);
        continue;
      }
      let pct = 0, hurtMsg = `${c.name} was hurt by ${def.name}!`;
      if (def.kind === "typeScaled") {
        let ht = def.type ?? "";
        for (const p of this.fieldParts()) {
          const o = p.mods.hazardTypes?.[hz];
          if (o) { ht = this.cycleResolve(o.type) ?? ht; if (o.message) hurtMsg = o.message.replaceAll("{name}", c.name); }
        }
        pct = (def.basePercent ?? 0) * this.effectiveness(ht, c);
      } else {
        pct = def.layerPercents?.[Math.min(layers, def.layerPercents.length) - 1] ?? 0;
        if (hto) {
          const ht = this.cycleResolve(hto.type);
          if (ht) pct *= this.effectiveness(ht, c);
          if (hto.message) hurtMsg = hto.message.replaceAll("{name}", c.name);
        }
      }
      for (const p of this.fieldParts()) pct *= p.mods.hazardMultipliers?.[hz] ?? 1;
      const dmg = Math.floor(c.maxHp * pct);
      if (dmg > 0 && !c.hooks.magicGuard) { this.msg(hurtMsg); this.applyDamage(c, dmg, { indirect: true }); }
      if (c.fainted) return;
      const st = def.statusByLayer?.[Math.min(layers, def.statusByLayer.length) - 1];
      // the setter's side counts as the source, so Safeguard and Mist block these and Defiant reacts
      const setter = this.foeSide(c).active.find((f) => f && !f.fainted) ?? undefined;
      if (st && !c.status && !this.statusShield(c, st, setter) && !this.statusImmune(c, st)) this.inflictStatus(c, st);
      let hzBoosts = def.boosts;
      for (const p of this.fieldParts()) hzBoosts = p.mods.hazardBoosts?.[hz] ?? hzBoosts;
      if (hzBoosts) this.boost(c, hzBoosts, setter);
    }
    for (const p of this.fieldParts()) for (const rule of p.mods.onSwitchIn ?? []) {
      this.applyFieldRule(rule, p.field.name, [c]);
      if (c.fainted) return;
    }
    const role = this.roleOf(c);
    if (role) {
      if (role.message) this.msg(role.message.replaceAll("{name}", c.name));
      if (role.stats) this.boost(c, role.stats);
      if (c.fainted) return;
    }
    this.checkThreshold(c, "entry"); // two-way HP forms settle on entry
    const melt = c.hooks.decoy?.meltsOnEntry;
    if (melt && !c.decoyUsed && !c.fainted) {
      c.decoyUsed = true;
      this.msg(melt.replace(/\{name\}/g, c.name));
    }
    if (c.decoyUsed) { this.decoyForm(c); this.restoreDecoy(c); }
    if (c.heroic && c.hooks.heroForm && !c.megaEvolved) {
      const h = c.resolveForm(c.hooks.heroForm.form);
      if (h && h !== c.formId) c.changeForm(h, false);
      if (!c.heroAnnounced) { c.heroAnnounced = true; this.msg(`[${this.abilityName(c)}] ${c.hooks.heroForm.message.replaceAll("{name}", c.name)}`); }
    }
    this.runSwitchInAbility(c, true);
    if (!c.fainted) this.fieldSwitchIn(c);
    this.seekTraces();
    this.activationItems();
    if (c.boss?.onEntry && !c.bossEntryDone) {
      c.bossEntryDone = true;
      this.applyBossEffect(c, c.boss.onEntry);
    }
  }

  /** Pairs up a Commander-style holder with a partner ally on the field. */
  linkCommanders() {
    for (const c of this.allActive()) {
      const cm = c.hooks.commander;
      if (!cm || c.fainted || c.commanding) continue;
      const pal = this.ownSide(c).active.find((x) => x && x !== c && !x.fainted && !x.commandedBy && !x.commanding && cm.partnerSpecies.includes(x.rootId));
      if (!pal) continue;
      c.commanding = pal; pal.commandedBy = c;
      this.msg(cm.message.replaceAll("{name}", c.name).replaceAll("{partner}", pal.name));
      this.boost(pal, cm.partnerStats);
    }
  }
  /** entering: it is coming onto the field, not getting or regaining an ability while out there. */
  runSwitchInAbility(c: BattleCreature, entering = false) {
    this.syncWeatherTypes();
    this.linkCommanders();
    if (c.hooks.neutralizesAbilities) this.msg(`[${this.abilityName(c)}] A strange gas filled the area!`);
    if (c.hooks.suppressesWeather && this.weather) this.msg(`[${this.abilityName(c)}] The effects of the weather disappeared.`);
    if (c.hooks.fixedAltMode) this.holdAltMode(c);
    const si = c.hooks.onSwitchIn;
    if (!si || (si.when && !this.condOk(c, si.when))) return;
    if (si.oncePerEntry) { if (c.entryDone.has(c.ability)) return; c.entryDone.add(c.ability); }
    const first = si.firstTime && !c.firstTimeDone.has(c.ability) ? si.firstTime : undefined;
    if (first) c.firstTimeDone.add(c.ability);
    const foeStats = addStats(si.foeStats, first?.foeStats), selfStats = addStats(si.selfStats, first?.selfStats);
    const turns = si.turns;
    if (si.clearWeather && this.weather) { this.msg(si.clearWeather.replaceAll("{name}", c.name)); this.weather = null; this.syncWeatherTypes(); }
    if (si.setWeather) this.setWeather(si.setWeather, turns, c);
    if (si.setTerrain) this.setTerrain(si.setTerrain, turns, c);
    if (si.setPseudo) this.setPseudo(si.setPseudo, turns, false, si.allowRefresh ?? true);
    if (foeStats) for (const f of this.foeSide(c).active) {
      if (!f || f.fainted) continue;
      const rev = this.defHooks(c, f).intimidateReversed;
      if (rev && Object.values(foeStats).some((v) => (v ?? 0) < 0)) { this.msg(`[${this.abilityName(f)}] ${f.name} stood its ground!`); this.boost(f, rev); continue; }
      const fh = this.defHooks(c, f);
      let fs = foeStats;
      if ((fs.atk ?? 0) < 0 && fh.intimidateImmune) {
        this.msg(`[${this.abilityName(f)}] ${f.name}'s Attack was not lowered!`);
        const { atk: _atk, ...rest } = fs;
        fs = rest;
      }
      const atk0 = f.boosts.atk;
      if (Object.keys(fs).length) this.boost(f, fs, c);
      if (fh.onIntimidated && (foeStats.atk ?? 0) < 0 && f.boosts.atk < atk0 && !f.fainted) this.boost(f, fh.onIntimidated);
      const orb = this.heldOf(f)?.onIntimidatedStats;
      if (orb && Object.values(foeStats).some((v) => (v ?? 0) < 0)) {
        this.msg(`${f.name} used its ${this.data.getItem(f.item!).name}!`);
        f.item = null;
        this.boost(f, orb);
      }
    }
    if (si.message) this.msg(si.message.replaceAll("{name}", c.name).replaceAll("{ability}", this.abilityName(c)));
    if (selfStats) {
      this.boostMessages = si.selfStatsMessages ? { c, lines: si.selfStatsMessages } : null;
      try { this.boost(c, selfStats); } finally { this.boostMessages = null; }
    }
    if (si.clearScreens) {
      let any = false;
      for (const s of this.sides) for (const [id] of [...s.conditions]) if (this.data.sideConditions.get(id)?.damageReduction) { s.conditions.delete(id); any = true; }
      if (any) this.msg(`[${this.abilityName(c)}] All screens on the field were cleansed!`);
    }
    if (si.allyHealPercent) {
      const al = this.allyOf(c);
      if (al && al.hp < al.maxHp) { this.heal(al, Math.floor(al.maxHp * si.allyHealPercent)); this.msg(`${al.name} drank down all the matcha that ${c.name} made!`); }
    }
    if (si.anticipation) {
      const danger = this.foeSide(c).active.some((f) => f && !f.fainted && f.ref.moves.some((ms) => {
        const m = this.data.moves.get(ms.id);
        return !!m && m.category !== "status" && (m.fixedDamage?.kind === "ohko" || this.effectiveness(m.type, c) > 1);
      }));
      if (danger) this.msg(`[${this.abilityName(c)}] ${c.name} shuddered!`);
    }
    if (si.forewarn) {
      let best: { m: MoveDef; f: BattleCreature }[] = [], top = -1;
      for (const f of this.foeSide(c).active) if (f && !f.fainted) for (const ms of f.ref.moves) {
        const m = this.data.moves.get(ms.id);
        if (!m) continue;
        const pw = m.fixedDamage?.kind === "ohko" ? 150 : m.fixedDamage?.kind === "counter" ? 120 : m.category === "status" ? 0 : m.power || 80;
        if (pw > top) { top = pw; best = [{ m, f }]; } else if (pw === top) best.push({ m, f });
      }
      if (best.length) {
        const pick = best.length === 1 ? best[0] : best[randInt(this.rng, 0, best.length - 1)];
        this.msg(`[${this.abilityName(c)}] ${c.name} was alerted to ${pick.f.name}'s ${pick.m.name}!`);
      }
    }
    if (si.clearAllyBoosts) for (const pal of this.ownSide(c).active) {
      if (!pal || pal === c || pal.fainted || !Object.values(pal.boosts).some((v) => v !== 0)) continue;
      for (const k of Object.keys(pal.boosts) as BoostKey[]) pal.boosts[k] = 0;
      this.msg(`[${this.abilityName(c)}] ${pal.name}'s stat changes were removed!`);
    }
    if (si.allyVolatile) {
      const pal = this.allyOf(c);
      const av = si.allyVolatile;
      if (pal && !pal.fainted && !pal.volatiles.has(av.volatile) && (!av.allyAbilities || av.allyAbilities.includes(pal.ability))) {
        if (av.message) this.msg(av.message.replaceAll("{name}", c.name));
        this.addVolatile(c, pal, av.volatile);
      }
    }
    if (si.copyAllyBoosts) {
      const pal = this.allyOf(c);
      if (pal && !pal.fainted) this.copyBoostVolatiles(pal, c);
      if (pal && !pal.fainted && Object.values(pal.boosts).some((v) => v !== 0)) {
        c.boosts = { ...pal.boosts };
        this.msg(`[${this.abilityName(c)}] ${c.name} copied ${pal.name}'s stat changes!`);
      }
    }
    if (si.frisk) for (const f of this.foeSide(c).active) if (f && !f.fainted && f.item) this.msg(`[${this.abilityName(c)}] ${c.name} frisked ${f.name} and found its ${this.data.items.get(f.item)?.name ?? f.item}!`);
    if (si.friskSteals && !c.item) for (const f of this.foeSide(c).active) if (f && !f.fainted && f.item && !c.item) this.stealItem(c, f);
    if (si.selfVolatile && !c.volatiles.has(si.selfVolatile)) this.addVolatile(c, c, si.selfVolatile);
    if (si.setRandomType) this.setRandomType(c);
    if (si.setType && !c.terastallized && !(c.types.length === 1 && c.types[0] === si.setType)) {
      c.setTypes([si.setType]);
      this.msg(`[${this.abilityName(c)}] ${c.name} became the ${si.setType} type!`);
    }
    if (si.download) {
      const foes = this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
      if (foes.length) {
        const def = foes.reduce((n, f) => n + this.stat(f, "def"), 0), spd = foes.reduce((n, f) => n + this.stat(f, "spd"), 0);
        const dl = typeof si.download === "object" ? si.download : {};
        const n = dl.stages ?? 1;
        this.boost(c, dl.both ? { atk: n, spa: n } : def < spd ? { atk: n } : { spa: n });
      }
    }
    // only on really coming in, and only the foe straight across (Imposter)
    if (si.transform && entering) {
      const foe = this.foeSide(c).active[this.ownSide(c).active.indexOf(c)];
      if (foe) this.transformInto(c, foe, `[${this.abilityName(c)}] `);
    }
    if (si.trace) this.traceFoe(c);
  }
  /** Trace: copies a random foe's ability, if one of them has an ability that can be copied. */
  traceFoe(c: BattleCreature) {
    if (this.heldOf(c)?.abilityShield) return;
    const foes = this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted && this.data.abilities.has(f.ability) && !this.data.abilities.get(f.ability)!.hooks?.cantBeCopied);
    if (!foes.length) return;
    const foe = foes.length === 1 ? foes[0] : foes[randInt(this.rng, 0, foes.length - 1)];
    this.msg(`[${this.abilityName(c)}] ${c.name} traced ${foe.name}'s ${this.abilityName(foe)}!`);
    c.ability = foe.ability;
    this.runSwitchInAbility(c);
  }
  /** A Trace that found nothing to copy keeps looking: whenever a creature comes in and after each action. */
  seekTraces() {
    for (const c of this.allActive()) if (!c.fainted && c.hooks.onSwitchIn?.trace) this.traceFoe(c);
  }
  /** Volatiles that go along when stat changes are copied (critical-hit boosts: Transform, Psych Up, Costar). */
  copyBoostVolatiles(from: BattleCreature, to: BattleCreature) {
    const goes = (v: string) => !!this.data.volatiles.get(v)?.copiedWithBoosts;
    for (const [v] of [...to.volatiles]) if (goes(v)) { to.volatiles.delete(v); to.volatileSource.delete(v); to.critTyped.delete(v); }
    for (const [v] of from.volatiles) if (goes(v)) {
      const d = this.data.volatiles.get(v)!.duration;
      to.volatiles.set(v, typeof d === "number" ? d : -1);
      if (from.critTyped.has(v)) to.critTyped.add(v);
    }
  }

  /** c becomes a copy of t (Transform, Imposter); false when it can't. */
  transformInto(c: BattleCreature, t: BattleCreature, prefix = ""): boolean {
    if (c === t || c.transformed || t.transformed || t.substituteHp > 0 || t.fainted || c.illusionOf || t.illusionOf) return false;
    if (c.terastallized === "Stellar" || (t.species.tera && (c.terastallized || t.terastallized))) return false;
    const hp = c.stats.hp, before = c.ability;
    c.preTransformForm = c.formId;
    c.formId = t.formId;
    c.stats = { ...t.stats, hp };
    c.rawStatsChanged = true;
    c.typeOverride = [...t.ownTypes];
    c.addedType = t.addedType;
    c.weatherTyped = false;
    c.ability = t.ability;
    c.boosts = { ...t.boosts };
    c.timesHit = t.timesHit;
    this.copyBoostVolatiles(t, c);
    c.restoreMimicked();
    c.savedMoves = c.ref.moves;
    c.ref.moves = t.ref.moves.map((m) => ({ id: m.id, pp: Math.min(5, this.data.getMove(m.id).pp), maxPp: Math.min(5, this.data.getMove(m.id).pp) }));
    c.transformed = true;
    this.msg(`${prefix}${c.name} transformed into ${t.species.name}!`);
    if (c.ability !== before) this.runSwitchInAbility(c);
    return true;
  }

  doSwitch(side: Side, slot: number, partyIndex: number, pass: boolean | "substitute" = false) {
    const incoming = side.party[partyIndex];
    if (!incoming || incoming.fainted || incoming.isActive) return;
    const out = side.active[slot];
    // Baton Pass: stat stages and passable volatiles (with who caused them) move to the replacement.
    const passes = (v: string) => pass === "substitute" ? !!this.data.volatiles.get(v)?.substitute : !!this.data.volatiles.get(v)?.passable;
    const kept = pass && out ? {
      boosts: pass === "substitute" ? {} : { ...out.boosts }, sub: out.substituteHp,
      vols: [...out.volatiles].filter(([v]) => passes(v)),
      src: [...out.volatileSource].filter(([v]) => passes(v)),
      crit: [...out.critTyped].filter(passes),
    } : null;
    const restart = out ? this.gasLeaving(out) : [];
    if (out) { this.primalCheck(out); this.freeCarried(out, true); out.carriedBy = null; }
    if (out) { const outName = out.name; this.switchOutAbility(out); this.releaseHeld(out); out.resetOnSwitchOut(); this.msg(`${outName} was withdrawn.`); }
    side.active[slot] = incoming;
    this.disguise(incoming);
    this.msg(`${incoming.name} was sent out!`);
    if (kept) {
      Object.assign(incoming.boosts, kept.boosts);
      for (const [v, n] of kept.vols) incoming.volatiles.set(v, n);
      for (const [v, s] of kept.src) incoming.volatileSource.set(v, s);
      for (const v of kept.crit) incoming.critTyped.add(v);
      if (incoming.volatiles.has("substitute")) incoming.substituteHp = kept.sub;
    }
    this.onEntry(incoming);
    this.restartAbilities(restart);
  }

  /** What a creature that leaves was doing to the others ends with it (binding, Mean Look, infatuation). */
  releaseHeld(gone: BattleCreature) {
    for (const o of this.allActive()) for (const [v, src] of [...o.volatileSource]) {
      if (o === gone || src.c !== gone || !(v === "infatuation" || this.data.volatiles.get(v)?.endsWhenSourceLeaves)) continue;
      o.volatiles.delete(v);
      o.volatileSource.delete(v);
    }
  }
  /** Carries out a pending selfSwitch for `user` after its move. */
  finishSelfSwitch(user: BattleCreature, a: Extract<Action, { kind: "move" }>, move: MoveDef) {
    const p = this.selfSwitch;
    this.selfSwitch = null;
    if (!p || p.c !== user || user.fainted || this.ended) return;
    if (this.sides[1 - user.side].party.every((c) => c.fainted)) return; // the battle is already won
    const side = this.sides[user.side], slot = side.active.indexOf(user);
    if (slot < 0) return;
    if (p.fleesWild && this.opts.wild && user.side === 1) { this.msg(`${user.name} fled!`); this.fled = true; this.finish(); return; }
    const bench = this.benchFor(user.side);
    if (!bench.length) { if (move.category === "status") this.fail(); return; }
    const to = a.switchTo !== undefined && bench.includes(a.switchTo) ? a.switchTo : bench[0];
    this.doSwitch(side, slot, to, p.passBoosts);
  }

  setWeather(id: Id, turns?: number, source?: BattleCreature) {
    for (const p of this.fieldParts()) id = p.mods.weatherReplacements?.[id] ?? id;
    const def = this.data.weather.get(id);
    if (!def) return;
    const cur = this.weather ? this.data.weather.get(this.weather.id) : undefined;
    if (cur?.primal && !def.primal) { this.msg(cur.blockMessage ?? "But it failed!"); return; }
    if (cur?.primal && cur.id === id) return;
    if (this.weatherBlocked(id)) { this.msg(this.fieldParts().find((p) => p.mods.blockedWeatherMessage)?.mods.blockedWeatherMessage ?? `The ${def.name} couldn't start here!`); return; }
    let fieldTurns: number | undefined;
    for (const p of this.fieldParts()) fieldTurns = p.mods.weatherTurns?.[id] ?? fieldTurns;
    const prev = this.weather?.id;
    this.weather = { id, turns: turns ?? this.randomTurns("weather") ?? (source ? this.heldOf(source)?.extendsTurns?.[id] : undefined) ?? fieldTurns ?? def.defaultTurns };
    this.msg(`${def.name} began.`);
    this.syncWeatherTypes();
    for (const c of this.bySpeed()) this.restoreDecoy(c);
    if (prev) this.weatherSwapField(prev, id);
  }
  /** A weather swap that makes a field (sun replacing rain makes a rainbow): start or refresh it. */
  weatherSwapField(prev: Id, now: Id) {
    const rule = this.data.weatherSwapFields.find(({ between: [a, b] }) => (a.includes(prev) && b.includes(now)) || (b.includes(prev) && a.includes(now)));
    if (!rule || !this.weather) return;
    const turns = this.weather.turns > 0 ? this.weather.turns : -1;
    const on = this.overlay?.id === rule.field ? this.overlay : this.terrain?.id === rule.field ? this.terrain : null;
    if (on) { on.turns = turns; if (rule.refreshMessage) this.msg(rule.refreshMessage); return; }
    if (rule.message) this.msg(rule.message);
    this.setTerrain(rule.field, turns);
  }
  /**
   * Starts a field. An `overlayable` one set while a different, non-overlayable field is active goes on
   * top of it as an overlay; otherwise it replaces the field, and a permanent field it covers for a
   * limited time comes back afterwards. A field with `blocksFields` stops all of this unless `force`.
   */
  /** `replace`: a transition transforms the field, so a permanent field isn't kept underneath to return. */
  setTerrain(id: Id, turns?: number, source?: BattleCreature, force = false, replace = false): boolean {
    const def = this.data.terrains.get(id);
    if (!def) return false;
    const cur = this.terrain && this.data.terrains.get(this.terrain.id);
    if (!force && this.fieldParts().some((p) => p.mods.blocksFields)) { this.msg(this.fieldParts().find((p) => p.mods.blockedFieldMessage)?.mods.blockedFieldMessage ?? `The ${cur?.name ?? "field"} can't be changed!`); return false; }
    const t = this.turnsFor(id, turns, source, def.defaultTurns || -1);
    this.fieldMoveCache.clear();
    if (!replace && def.overlayable && cur && !cur.overlayable && cur.id !== id) {
      if (cur.blocksOverlays?.includes(id)) { this.msg(cur.blockedOverlayMessage ?? `The ${cur.name} kept the ${def.name} away!`); return false; }
      this.overlay = { id, turns: (turns === undefined ? this.randomTurns("overlay") : undefined) ?? (turns === undefined && !(source && this.heldOf(source)?.extendsTurns?.[id]) ? cur.overlayTurns?.[id] : undefined) ?? t };
      this.msg(`${def.name} spread across the battlefield.`);
      this.endBlockedWeather();
      this.syncWeatherTypes();
      return true;
    }
    if (!replace && this.terrain && this.terrain.turns <= 0 && t > 0 && this.terrain.id !== id) this.fieldLayers.push(this.terrain);
    const prev = this.terrain;
    this.terrain = this.newTerrainState(id, t);
    if (def.remembersBelow && prev) this.terrain.below = prev.id === id ? prev.below : prev.id;
    this.fieldChanged();
    if (this.overlay && (def.blocksOverlays?.includes(this.overlay.id) || def.overlayable)) this.overlay = null;
    for (const fid of def.freezesOnArrival ?? []) {
      if (this.pseudo.has(fid)) this.pseudo.set(fid, -1);
      if (this.overlay?.id === fid) this.overlay.turns = -1;
    }
    this.msg(`${def.name} spread across the battlefield.`);
    const ph = this.currentPhase();
    if (ph) this.msg(ph.message ?? `${ph.name} began.`);
    this.endBlockedWeather();
    this.syncWeatherTypes();
    return true;
  }

  private newTerrainState(id: Id, turns: number) {
    const def = this.data.terrains.get(id);
    if (!def?.phases?.length) return { id, turns };
    const i = Math.max(0, Math.min(def.phases.length - 1, def.startStage ?? 0));
    return { id, turns, phase: i, phaseLeft: def.phases[i].turns };
  }

  /** The active phase of a cycling field, if any. */
  currentPhase(): FieldPhase | null {
    const def = this.terrain && this.data.terrains.get(this.terrain.id);
    return def?.phases?.[this.terrain!.phase ?? -1] ?? null;
  }

  /**
   * The active field's effect blocks: the field, its current phase, then an overlay (its `overlay`
   * block, or the whole def if it has none). `grounded` is the owning field's groundedAttackerOnly.
   */
  fieldParts(): FieldPart[] {
    const t = this.terrain, ph = t?.phase, o = this.overlay, c = this.partsCache, sup = this.suppressedParts();
    if (c && c.t === t && c.ph === ph && c.o === o && c.sup === sup) return c.parts;
    const parts = this.buildFieldParts(sup);
    this.partsCache = { t, ph, o, sup, parts };
    return parts;
  }
  /** Bit 1: the base field is suppressed (suppressedByPseudo); bit 2: the overlay is. */
  private suppressedParts(): number {
    if (!this.pseudo.size) return 0;
    const off = (id: Id | undefined) => !!id && !!this.data.terrains.get(id)?.suppressedByPseudo?.some((p) => this.pseudo.has(p));
    return (off(this.terrain?.id) ? 1 : 0) | (off(this.overlay?.id) ? 2 : 0);
  }
  /** Identifies the field state, for caches. */
  partsKey() { const s = this.suppressedParts(); return `${this.terrain?.id}|${this.terrain?.phase}|${this.overlay?.id}${s ? `|s${s}` : ""}${this.terrain?.below ? `|b${this.terrain.below}` : ""}`; }
  private partsCache: { t: Battle["terrain"]; ph: number | undefined; o: Battle["overlay"]; sup: number; parts: FieldPart[] } | null = null;
  private fieldHooksCache = new Map<string, AbilityHooks>();
  private fieldHeldCache = new Map<string, NonNullable<ItemDef["held"]>>();
  private buildFieldParts(sup: number): FieldPart[] {
    const out: { mods: FieldModifiers; field: TerrainDef; grounded: boolean; isOverlay: boolean }[] = [];
    const def = this.terrain && this.data.terrains.get(this.terrain.id);
    if (def && !(sup & 1)) {
      out.push({ mods: def, field: def, grounded: !!def.groundedAttackerOnly, isOverlay: false });
      const ph = this.currentPhase();
      if (ph) out.push({ mods: ph, field: def, grounded: !!def.groundedAttackerOnly, isOverlay: false });
    }
    const ov = this.overlay && this.data.terrains.get(this.overlay.id);
    if (ov && !(sup & 2)) out.push({ mods: ov.overlay ?? ov, field: ov, grounded: !!ov.groundedAttackerOnly, isOverlay: true });
    return out;
  }

  /** The active field's effects with the current phase and any overlay layered on top (multipliers stack, lists concatenate). */
  fieldMods() {
    const parts = this.fieldParts().map((p) => p.mods);
    return {
      typeMultipliers: parts.map((p) => p.typeMultipliers ?? {}),
      statModifiers: parts.flatMap((p) => p.statModifiers ?? []),
      moveTransforms: parts.flatMap((p) => p.moveTransforms ?? []),
      endOfTurn: parts.flatMap((p) => p.endOfTurn ?? []),
      accuracyMultiplier: parts.reduce((m, p) => m * (p.accuracyMultiplier ?? 1), 1),
    };
  }

  /** The field (or overlay) id is one of these: hook conditions and typeByField read it. */
  fieldIs(ids: Id[]): boolean {
    return (!!this.terrain && ids.includes(this.terrain.id)) || (!!this.overlay && ids.includes(this.overlay.id));
  }
  /** The overlay's id if there is one, else the field's (Terrain Pulse style moves look at the top one). */
  topFieldId(): Id | null { return this.overlay?.id ?? this.terrain?.id ?? null; }

  /** A creature passes a field rule's creature filter. */
  creatureOk(c: BattleCreature, f?: CreatureFilter): boolean {
    if (!f) return true;
    if (f.types && !f.types.some((t) => c.types.includes(t))) return false;
    if (f.notTypes && f.notTypes.some((t) => c.types.includes(t))) return false;
    if (f.grounded !== undefined && this.isGrounded(c) !== f.grounded) return false;
    if (f.exemptAbilities && f.exemptAbilities.includes(c.ability)) return false;
    if (f.abilities && !f.abilities.includes(c.ability)) return false;
    if (f.statuses && !(c.status && f.statuses.includes(c.status))) return false;
    if (f.noStatus && c.status) return false;
    if (f.hpAtMost !== undefined && c.hp > c.maxHp * f.hpAtMost) return false;
    if (f.volatiles && !f.volatiles.some((v) => c.volatiles.has(v))) return false;
    if (f.exemptVolatiles && f.exemptVolatiles.some((v) => c.volatiles.has(v))) return false;
    if (f.items && !(c.item && f.items.includes(c.item))) return false;
    if (f.exemptItems && c.item && f.exemptItems.includes(c.item)) return false;
    if (f.boosted && !(c.boosts[f.boosted] > 0)) return false;
    if (f.weather && !(this.activeWeather && f.weather.includes(this.activeWeather.id))) return false;
    if (f.exemptSideAbilities && this.sides[c.side].active.some((a) => a && !a.fainted && f.exemptSideAbilities!.includes(a.ability))) return false;
    if (f.exemptFieldAbilities && this.allActive().some((a) => !a.fainted && f.exemptFieldAbilities!.includes(a.ability))) return false;
    if (f.notWeather && this.activeWeather && f.notWeather.includes(this.activeWeather.id)) return false;
    if (f.fullHp !== undefined && (c.hp >= c.maxHp) !== f.fullHp) return false;
    if (f.notInvulnerable && c.locked?.kind === "charge" && c.locked.invulnerable) return false;
    return true;
  }
  /** A move use passes a field rule's filter. Target conditions fail when there is no target. */
  fieldFilterOk(f: FieldFilter, user: BattleCreature | undefined, target: BattleCreature | undefined, move: MoveDef, type: string): boolean {
    if (f.moveIds && !f.moveIds.includes(move.id)) return false;
    if (f.exceptMoveIds && f.exceptMoveIds.includes(move.id)) return false;
    if (!this.moveMatches(f, move, type)) return false;
    if (f.notFlags && f.notFlags.some((x) => move.flags.includes(x))) return false;
    if (f.notTypes && f.notTypes.includes(type)) return false;
    if (f.noContact && move.flags.includes("contact")) return false;
    if (f.priority === "positive" && !(move.priority > 0)) return false;
    if (f.priority === "negative" && !(move.priority < 0)) return false;
    if (f.weather && !(this.activeWeather && f.weather.includes(this.activeWeather.id))) return false;
    if (f.noWeather && this.activeWeather && !f.noWeatherExcept?.includes(this.activeWeather.id)) return false;
    if (f.below && !(this.terrain?.below && f.below.includes(this.terrain.below))) return false;
    if (f.notBelow && this.terrain?.below && f.notBelow.includes(this.terrain.below)) return false;
    if (f.user && !(user && this.creatureOk(user, f.user))) return false;
    if (f.target && !(target && this.creatureOk(target, f.target))) return false;
    return true;
  }
  /** One type chart cell with the field's replacements and inversion applied. */
  typeCell(atk: string, def: string): number {
    let e = this.data.typechart.chart[atk]?.[def] ?? 1;
    let inverse = false;
    for (const p of this.fieldParts()) {
      const v = p.mods.typeChart?.[atk]?.[def];
      if (v !== undefined) e = v;
      if (p.mods.inverse) inverse = true;
    }
    if (inverse) e = e < 1 ? 2 : e > 1 ? 0.5 : 1;
    return e;
  }
  /** The move as the active field changes it (moveOverrides), cached per field state. */
  /** The active field's natural type: the overlay's first, then the phase's, then the field's. */
  naturalType(): string | null {
    const parts = this.fieldParts();
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; const t = p.mods.naturalType ?? (p.isOverlay ? p.field.naturalType : undefined); if (t) return this.cycleResolve(t); }
    const t = parts[0]?.field.naturalType;
    return t ? this.cycleResolve(t) : null;
  }
  /** A type a field names: "cycle" is the current entry of the top field part's `cycleTypes` (null without one). */
  cycleResolve(t: string): string | null {
    if (t !== "cycle") return t;
    const parts = this.fieldParts();
    for (let i = parts.length - 1; i >= 0; i--) {
      const list = parts[i].mods.cycleTypes ?? (parts[i].isOverlay ? parts[i].field.cycleTypes : undefined);
      if (list?.length) { this.cycleUsed = true; return list[this.fieldCycle % list.length]; }
    }
    return null;
  }
  /** The first field-set value of `key`, overlay first. */
  topFieldValue<K extends "naturePower" | "secretPower">(key: K): FieldModifiers[K] | undefined {
    const parts = this.fieldParts();
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; const v = p.mods[key] ?? (p.isOverlay ? p.field[key] : undefined); if (v !== undefined) return v; }
    return undefined;
  }
  /** What a Nature Power style move turns into here. */
  naturePowerMove(move: MoveDef): MoveDef {
    const id = this.topFieldValue("naturePower") ?? move.naturePower!;
    return this.fieldMove(this.data.getMove(this.data.moves.has(id) ? id : move.naturePower!));
  }
  fieldMove(move: MoveDef): MoveDef {
    const parts = this.fieldParts();
    const secret = move.secretPower ? this.topFieldValue("secretPower") : undefined;
    if (secret) {
      const key = `${this.partsKey()}|${move.id}|secret`;
      let m = this.fieldMoveCache.get(key);
      if (!m) { m = { ...this.fieldMoveNoSecret(move, parts), onHitEffects: [secret] }; this.fieldMoveCache.set(key, m); }
      return m;
    }
    return this.fieldMoveNoSecret(move, parts);
  }
  private fieldMoveNoSecret(move: MoveDef, parts: FieldPart[]): MoveDef {
    const patched = (p: FieldPart) => p.mods.movePatches?.some((x) => this.fieldFilterOk(x, undefined, undefined, move, move.type));
    if (!parts.some((p) => p.mods.moveOverrides?.[move.id] || patched(p))) return move;
    const key = `${this.partsKey()}|${move.id}`;
    let m = this.fieldMoveCache.get(key);
    if (!m) {
      m = { ...move };
      for (const p of parts) {
        const o = p.mods.moveOverrides?.[move.id];
        if (o) { const { message: _m, ...rest } = o; Object.assign(m, rest); }
      }
      for (const p of parts) for (const x of p.mods.movePatches ?? []) {
        if (!this.fieldFilterOk(x, undefined, undefined, move, move.type)) continue;
        if (x.patch) Object.assign(m, x.patch);
        if (x.addEffects) m.onHitEffects = [...m.onHitEffects, ...x.addEffects];
      }
      this.fieldMoveCache.set(key, m);
    }
    return m;
  }
  /** Changes the field as a transition says; `from` is the part (field, phase or overlay) it came from. */
  runTransition(tr: FieldChange & FieldCounter, from: FieldPart, user?: BattleCreature, quiet = false) {
    if (tr.message && !quiet) this.msg(user ? tr.message.replaceAll("{name}", user.name) : tr.message);
    if (tr.counter) this.fieldCounters.delete(tr.counter);
    if (tr.to === undefined) {
      const st = this.stageTarget(tr);
      if (st !== null) {
        const ph = this.data.terrains.get(this.terrain!.id)!.phases![st];
        this.terrain!.phase = st;
        this.terrain!.phaseLeft = ph.turns;
        this.fieldMoveCache.clear();
        if (ph.message) this.msg(ph.message);
      }
    } else if (tr.to === null) {
      if (from.isOverlay) { this.msg(`The ${from.field.name} disappeared.`); this.overlay = null; this.fieldMoveCache.clear(); }
      else if (this.terrain) this.endField();
    } else {
      const below = this.terrain?.below;
      const to = below && tr.toBelow?.includes(below) ? below : tr.to;
      this.setTerrain(to, tr.keepTurns && this.terrain ? this.terrain.turns : tr.turns, user, true, true);
    }
    if (tr.rule) {
      const order = this.allActive().sort((a, b) => this.speed(b) - this.speed(a));
      for (const r of Array.isArray(tr.rule) ? tr.rule : [tr.rule]) this.applyFieldRule(r, from.field.name, order);
    }
  }
  /** The field power roll for the move being used (randomPower); cleared when the move is done. */
  powerRoll: { user: BattleCreature; moveId: Id; multiplier: number } | null = null;
  /** A gem used up by the move being used; cleared when the move is done. */
  gemBoost: { user: BattleCreature; moveId: Id; multiplier: number } | null = null;
  volatileBoosts: { user: BattleCreature; moveId: Id; multipliers: number[] } | null = null;
  /** The outcome a randomPower move picked for this use (Present). */
  rolledPower: { weight: number; power?: number; healPercent?: number } | null = null;
  /** Power multiplier a move-calling move gives the move it calls (Me First). */
  calledBoost: number | null = null;
  /** Creatures that used up an item while an ally with passesItemToAlly stood by (Symbiosis), handled after the move. */
  symbiosisQueue: BattleCreature[] = [];
  runSymbiosis() {
    while (this.symbiosisQueue.length) {
      const c = this.symbiosisQueue.shift()!;
      const g = this.allyOf(c);
      if (!g || g.fainted || c.fainted || c.item || !g.item || !g.hooks.passesItemToAlly || !this.itemRemovable(g)) continue;
      c.item = g.item; g.item = null;
      this.msg(`[${this.abilityName(g)}] ${g.name} shared its ${this.data.getItem(c.item).name} with ${c.name}!`);
    }
  }
  /** Set while an Opportunist-style copy is being applied, so copies don't chain. */
  copyingBoosts = false;
  /** The creature being chased as it switches out, while a hitsSwitchingTarget move hits it (Pursuit). */
  pursued: BattleCreature | null = null;
  /** Whose move is running right now (for abilities that react to their holder's own moves). */
  currentMoveUser: BattleCreature | null = null;
  /** Percent of the user's level rolled for a levelRandom fixed-damage move in use (Psywave). */
  levelRoll: number | null = null;
  /** Whether the damaging move being used hit anything; null until its hits are worked out. */
  moveLanded: boolean | null = null;
  /** Rolls the first matching randomPower entry for a damaging move as it is used. */
  rollFieldPower(user: BattleCreature, move: MoveDef, type: string) {
    for (const p of this.fieldParts()) for (const r of p.mods.randomPower ?? []) {
      if (!this.fieldFilterOk(r, user, undefined, move, type)) continue;
      let roll = Math.floor(this.rng.next() * r.sides) + 1;
      if (r.rollUp && this.creatureOk(user, { abilities: r.rollUp.abilities })) roll = roll < r.rollUp.below ? r.rollUp.low : r.rollUp.high;
      const total = roll + (r.addBoost ? user.boosts[r.addBoost] : 0);
      const tier = r.tiers.find((t) => t.min === undefined || total >= t.min);
      if (r.message) this.msg(r.message);
      if (tier?.message) this.msg(tier.message);
      this.powerRoll = { user, moveId: move.id, multiplier: tier?.multiplier ?? 1 };
      return;
    }
  }
  /** The stage a `stage`/`toStage` field change would move the field to, or null when it wouldn't move. */
  stageTarget(tr: FieldChange): number | null {
    if (tr.stage === undefined && tr.toStage === undefined) return null;
    const n = (this.terrain && this.data.terrains.get(this.terrain.id)?.phases?.length) || 0;
    if (!n) return null;
    const cur = this.terrain!.phase ?? 0;
    const next = Math.max(0, Math.min(n - 1, tr.toStage ?? cur + tr.stage!));
    return next === cur ? null : next;
  }
  /** A creature coming in: the first field switchInChanges entry it sets off, if any (an ability growing a garden). */
  fieldSwitchIn(c: BattleCreature) {
    for (const p of this.fieldParts()) {
      const tr = p.mods.switchInChanges?.find((t) => (!t.creature || this.creatureOk(c, t.creature)) && (t.to !== undefined || this.stageTarget(t) !== null));
      if (tr) { this.runTransition({ ...tr, message: tr.message?.replaceAll("{ability}", this.abilityName(c)) }, p, c); return; }
    }
  }
  /** At the end of a turn: the delayed field changes, in the order they were set off. */
  runPendingFieldChanges() {
    this.flushStageEvents();
    const list = this.pendingFieldChanges;
    this.pendingFieldChanges = [];
    for (const { tr, from } of list) this.runTransition(tr, from, undefined, true);
  }
  /** At the end of a turn: the first field part whose weatherTransitions match the weather changes the field. */
  weatherTransition() {
    const w = this.activeWeather?.id;
    const rv = this.weatherRevert;
    if (rv && this.terrain?.id !== rv.field) this.weatherRevert = null;
    else if (rv && !(w && rv.weather.includes(w))) {
      this.weatherRevert = null;
      this.msg(rv.message);
      this.setTerrain(rv.to, this.terrain!.turns, undefined, true, true);
      if (!w) this.weatherAge = null;
      return;
    }
    if (!w) { this.weatherAge = null; return; }
    this.weatherAge = this.weatherAge?.id === w ? { id: w, turns: this.weatherAge.turns + 1 } : { id: w, turns: 1 };
    const age = this.weatherAge.turns;
    for (const p of this.fieldParts()) {
      const tr = p.mods.weatherTransitions?.find((x) => x.weather.includes(w) && age >= (x.afterTurns ?? 0));
      if (tr) {
        this.runTransition(tr, p);
        if (tr.revertMessage && tr.to && !p.isOverlay && this.terrain?.id === tr.to) this.weatherRevert = { field: tr.to, to: p.field.id, weather: tr.weather, message: tr.revertMessage };
        return;
      }
    }
  }
  /** The messages of the field power changes that apply to this hit, one per field part. */
  /** A powerMods entry's multiplier and message now: with `cycle`, the entries at the roll's current position. */
  /** Where a named field roll stands, out of n steps; an overlay can hold it (rollFixedBy). */
  rollIndex(cycle: Id, n: number): number {
    for (const p of this.fieldParts()) {
      const fx = p.mods.rollFixedBy;
      if (fx && fx.cycle === cycle && this.overlay?.id === fx.overlay) return fx.index % n;
    }
    return (this.fieldRolls.get(cycle) ?? 0) % n;
  }
  powerModNow(pm: NonNullable<FieldModifiers["powerMods"]>[number]): { multiplier: number; message?: string } {
    if (!pm.cycle || !pm.cycleMultipliers?.length) return pm;
    const i = this.rollIndex(pm.cycle, pm.cycleMultipliers.length);
    return { multiplier: pm.cycleMultipliers[i], message: pm.cycleMessages?.[i] ?? pm.message };
  }
  /** The base field mutes this overlay power mod (mutedOverlayTypes). */
  overlayPmMuted(p: FieldPart, pm: { types?: string[] }): boolean {
    if (!p.isOverlay || !pm.types || !this.terrain) return false;
    const muted = this.data.terrains.get(this.terrain.id)?.mutedOverlayTypes?.[p.field.id];
    return !!muted && pm.types.some((t) => muted.includes(t));
  }
  fieldPowerMessages(user: BattleCreature, target: BattleCreature, move: MoveDef, type: string) {
    for (const p of this.fieldParts()) {
      const pm = (p.mods.powerMods ?? []).find((x) => this.powerModNow(x).message && !this.overlayPmMuted(p, x) && this.fieldFilterOk(x, user, target, move, type));
      if (pm) this.msg(this.powerModNow(pm).message!.replaceAll("{name}", user.name).replaceAll("{target}", target.name).replaceAll("{field}", p.field.name));
      else {
        const bm = (p.mods.powerMods ?? []).find((x) => x.blockedMessage && x.noWeather && !this.fieldFilterOk(x, user, target, move, type) && this.fieldFilterOk({ ...x, noWeather: false }, user, target, move, type));
        if (bm) this.msg(bm.blockedMessage!);
      }
    }
  }
  /** The first field transition this move use triggers, if any. */
  fieldTransition(user: BattleCreature, move: MoveDef, type: string) {
    for (const p of this.fieldParts()) for (const t of p.mods.transitions ?? []) {
      if (!this.fieldFilterOk(t, user, undefined, move, type)) continue;
      if (t.counter && (this.fieldCounters.get(t.counter) ?? 0) + (t.add ?? 1) < (t.needs ?? 1)) continue;
      if ((t.stage !== undefined || t.toStage !== undefined) && this.stageTarget(t) === null) continue;
      return { ...t, from: p, src: t };
    }
    return null;
  }
  /** After a move goes through: the field transition it triggers, then any field combo it completes. */
  afterMoveField(ft: FieldTrigger) {
    // named rolls move on once the move is done, each once
    const stepped = new Set<Id>();
    for (const p of this.fieldParts()) for (const st of p.mods.cycleSteps ?? []) {
      if (stepped.has(st.cycle) || !this.fieldFilterOk(st, ft.user, undefined, ft.move, ft.type)) continue;
      stepped.add(st.cycle);
      this.fieldRolls.set(st.cycle, (this.fieldRolls.get(st.cycle) ?? 0) + 1);
    }
    if (ft.move.clearsOverlay && this.overlay) {
      this.msg(`The ${this.data.terrains.get(this.overlay.id)?.name ?? "overlay"} was cleared away!`);
      this.overlay = null;
      this.fieldMoveCache.clear();
    }
    const tr = ft.transition;
    if (!tr) {
      // moves that count toward a transition without reaching it yet: each counter once per use
      const seen = new Set<Id>();
      for (const p of this.fieldParts()) for (const t of p.mods.transitions ?? []) {
        if (!t.counter || seen.has(t.counter) || !this.fieldFilterOk(t, ft.user, undefined, ft.move, ft.type)) continue;
        seen.add(t.counter);
        this.fieldCounters.set(t.counter, (this.fieldCounters.get(t.counter) ?? 0) + (t.add ?? 1));
        if (t.countMessage) this.msg(t.countMessage.replaceAll("{name}", ft.user.name));
      }
    }
    if (tr && tr.delayed) {
      if (tr.message) this.msg(tr.message.replaceAll("{name}", ft.user.name));
      if (tr.counter) this.fieldCounters.delete(tr.counter);
      if (!this.pendingFieldChanges.some((x) => x.tr === tr.src)) this.pendingFieldChanges.push({ tr: tr.src, from: tr.from });
      return;
    }
    if (tr) {
      this.runTransition(tr, tr.from, ft.user);
      return;
    }
    const combo = this.data.fieldCombos.find((c) => c.moves.includes(ft.move.id));
    if (!combo || this.fieldParts().some((p) => p.mods.blocksCombos)) return;
    const ext = this.heldOf(ft.user)?.extendsTurns?.[combo.field];
    const turns = (ext !== undefined && combo.extendedTurns !== undefined ? combo.extendedTurns : ext) ?? combo.turns ?? 4;
    if (combo.moves.length === 1) {
      if (this.terrain || (ft.user.item && combo.blockedByItems?.includes(ft.user.item) && this.usableItem(ft.user))) return;
      if (combo.message) this.msg(combo.message);
      this.setTerrain(combo.field, turns, ft.user);
      return;
    }
    if (this.terrain?.id === combo.field && this.terrain.turns > 0) {
      // either move again while the field it made is up: its turns start over
      this.terrain.turns = turns;
      if (combo.refreshMessage) this.msg(combo.refreshMessage);
      return;
    }
    const other = combo.moves[0] === ft.move.id ? combo.moves[1] : combo.moves[0];
    if (!this.comboMoves.has(other)) { this.comboMoves.add(ft.move.id); return; }
    this.comboMoves.delete(other);
    if (combo.message) this.msg(combo.message);
    this.setTerrain(combo.field, turns, ft.user);
  }
  /** A field that fixes the damage roll (always the highest or lowest) overrides the one rolled. */
  fieldRoll(roll: number): number {
    let r = roll;
    for (const p of this.fieldParts()) if (p.mods.damageRoll) r = p.mods.damageRoll === "max" ? 15 : 0;
    return r;
  }
  /** The battle-wide pseudo effects active now: those started by moves plus those a field keeps up. */
  activePseudo(): Id[] {
    const ids = [...this.pseudo.keys()];
    for (const p of this.fieldParts()) for (const id of p.mods.pseudo ?? []) if (!ids.includes(id)) ids.push(id);
    return ids;
  }
  /** A field blocks the weather from starting. */
  weatherBlocked(id: Id): boolean {
    return this.fieldParts().some((p) => p.mods.blocksWeather === "all" || p.mods.blocksWeather?.includes(id) || p.mods.endsWeather?.includes(id));
  }
  /** Ends a weather the new field doesn't allow. */
  endBlockedWeather() {
    if (this.weather && this.weatherBlocked(this.weather.id)) {
      this.msg(`The ${this.data.weather.get(this.weather.id)?.name ?? "weather"} stopped.`);
      this.weather = null;
    }
  }
  /** The base field changed: half-done combos and transition counters start again. */
  fieldChanged() {
    this.comboMoves.clear();
    this.fieldCounters.clear();
    this.pendingFieldChanges = [];
  }
  /** Ends the active field: a covered permanent field comes back, else there is none. The overlay stays. */
  endField() {
    const def = this.terrain && this.data.terrains.get(this.terrain.id);
    this.msg(`${def?.name ?? "The field"} faded.`);
    this.terrain = this.fieldLayers.pop() ?? null;
    this.fieldMoveCache.clear();
    this.fieldChanged();
    const back = this.terrain && this.data.terrains.get(this.terrain.id);
    if (back) { this.msg(`The ${back.name} returned.`); this.endBlockedWeather(); }
  }

  /** Applies one field rule to every active creature it covers, fastest first. */
  applyFieldRule(rule: FieldRule, fieldName: string, order: BattleCreature[]) {
    if (rule.weather && !(this.activeWeather && rule.weather.includes(this.activeWeather.id))) return;
    if (rule.whileAbilityActive && !this.allActive().some((o) => !o.fainted && rule.whileAbilityActive!.includes(o.ability) && Object.keys(o.hooks).length)) return;
    const has = (c: BattleCreature, ts?: string[]) => !!ts?.some((t) => c.types.includes(t));
    if (rule.clearHazards) {
      if (!this.sides.some((s) => s.hazards.size > 0)) return;
      for (const s of this.sides) s.hazards.clear();
    }
    const covered = order.filter((c) => !c.fainted && (!rule.onlyTypes || has(c, rule.onlyTypes)) && (!rule.groundedOnly || this.isGrounded(c)) && this.creatureOk(c, rule.creature)
      && (!rule.weakOnly || !rule.typeScaled || this.effectiveness(rule.typeScaled, c) > 1));
    // a message naming the creature is said for each one affected, in place of the default lines
    const each = !!rule.message?.includes("{name}");
    if (rule.message && !each && covered.length) this.msg(rule.message);
    for (const c of covered) {
      if (c.fainted) continue;
      const im = rule.immune;
      if (im && (im.abilities?.includes(c.ability) || im.volatiles?.some((v) => c.volatiles.has(v)) || im.sideConditions?.some((s) => this.ownSide(c).conditions.has(s)))) {
        if (im.message) this.msg(im.message.replaceAll("{name}", c.name));
        continue;
      }
      let said = false;
      const say = () => { if (each && !said) { said = true; this.msg(rule.message!.replaceAll("{name}", c.name)); } };
      if (rule.addVolatile && !c.volatiles.has(rule.addVolatile)) this.addVolatile(c, c, rule.addVolatile);
      const exempt = has(c, rule.exemptTypes);
      if (rule.damagePercent && !exempt) {
        let pct = rule.damagePercent * (rule.typeScaled ? this.effectiveness(rule.typeScaled, c) : 1) * (rule.abilityMultipliers?.[c.ability] ?? 1);
        for (const [v, m] of Object.entries(rule.volatileMultipliers ?? {})) if (c.volatiles.has(v)) pct *= m;
        const ivm = c.locked?.kind === "charge" && c.locked.invulnerable ? rule.invulnerableMultipliers?.[c.locked.invulnerable] : undefined;
        if (ivm) pct *= ivm.multiplier;
        if (pct > 0) {
          if (ivm?.message) this.msg(ivm.message.replaceAll("{name}", c.name));
          else if (each) say(); else if (!rule.message) this.msg(`${c.name} is hurt by the ${fieldName}!`);
          let amt = Math.max(1, Math.floor(c.maxHp * pct));
          if (amt >= c.hp && rule.survivors?.some((f) => this.creatureOk(c, f))) { amt = c.hp - 1; if (amt <= 0) continue; }
          this.applyDamage(c, amt, { indirect: true });
          if (c.fainted) continue;
        }
      }
      if (rule.healPercent && (!rule.healTypes || has(c, rule.healTypes)) && c.hp < c.maxHp) {
        this.heal(c, c.maxHp * rule.healPercent);
        if (each) say(); else this.msg(`${c.name} was restored by the ${fieldName}.`);
      }
      if (rule.clearAllBoosts) {
        this.msg(rule.clearAllBoosts);
        for (const o of this.allActive()) for (const k of Object.keys(o.boosts) as BoostKey[]) o.boosts[k] = 0;
      }
      if (rule.boosts && !exempt) {
        say();
        this.boostMessages = rule.boostMessages ? { c, lines: rule.boostMessages } : null;
        try { this.boost(c, rule.boosts); } finally { this.boostMessages = null; }
      }
      if (rule.status && !exempt && !c.status && chance(this.rng, (rule.statusChance ?? 100) / 100)) { say(); this.inflictStatus(c, rule.status); }
      if (rule.cureStatuses && c.status && rule.cureStatuses.includes(c.status)) { say(); c.status = null; }
      if (rule.removeVolatiles) {
        let any = false;
        for (const v of rule.removeVolatiles) any = c.volatiles.delete(v) || any;
        if (any) say();
      }
    }
  }
  /** Pseudo-weathers toggle: using one while active ends it (room-style). */
  setPseudo(id: Id, turns: number | undefined, toggle = true, allowRefresh = true, source?: BattleCreature) {
    const def = this.data.pseudo.get(id);
    if (!def) return;
    if (toggle && !def.noToggle && this.pseudo.has(id)) { this.pseudo.delete(id); this.msg(`${def.name} ended.`); return; }
    if ((!allowRefresh || def.noToggle) && this.pseudo.has(id)) { this.msg(`${def.name} is already in effect.`); return; }
    let fieldTurns: number | undefined;
    for (const p of this.fieldParts()) fieldTurns = p.mods.pseudoTurns?.[id] ?? fieldTurns;
    this.pseudo.set(id, turns ?? this.randomTurns(id) ?? (source ? this.heldOf(source)?.extendsTurns?.[id] : undefined) ?? fieldTurns ?? def.defaultTurns);
    this.msg(`${def.name} took effect.`);
    const bd = def.bringsDown;
    if (bd) for (const c of this.allActive()) {
      if (c.fainted) continue;
      let down = false;
      if (c.locked?.kind === "charge" && c.locked.invulnerable && bd.invulnerable?.includes(c.locked.invulnerable)) {
        c.locked = null; down = true;
      }
      if (c.carriedBy) { c.carriedBy = null; down = true; }
      for (const v of bd.volatiles ?? []) if (c.volatiles.has(v)) { c.volatiles.delete(v); c.volatileSource.delete(v); down = true; }
      if (down) this.msg(bd.message.replaceAll("{name}", c.name));
    }
  }

  // ------------------------------------------------------------------ actions
  validMoves(c: BattleCreature): number[] {
    return c.ref.moves.map((_, i) => i).filter((i) => this.canUseMove(c, i).ok);
  }
  /** The name of a volatile on c that stops this move by its flags (Throat Chop, Heal Block), or undefined. */
  flagDisabledBy(c: BattleCreature, mv: MoveDef): string | undefined {
    for (const [v] of c.volatiles) {
      const d = this.data.volatiles.get(v);
      if (d?.disablesFlags?.some((f) => mv.flags.includes(f))) return d.name;
    }
    return undefined;
  }
  /** A foe holding Imprison knows this move too. */
  imprisoned(c: BattleCreature, moveId: Id): boolean {
    return this.foeSide(c).active.some((f) => !!f && !f.fainted && this.hasVolatileWith(f, (d) => !!d.imprisons) && f.ref.moves.some((m) => m.id === moveId));
  }
  canUseMove(c: BattleCreature, i: number): { ok: boolean; reason?: string } {
    const slot = c.ref.moves[i];
    if (!slot) return { ok: false, reason: "no move" };
    if (slot.pp <= 0) return { ok: false, reason: "no PP" };
    const mv = this.data.getMove(slot.id);
    if (c.volatiles.has("taunt") && mv.category === "status") return { ok: false, reason: "taunted" };
    if (this.flagDisabledBy(c, mv)) return { ok: false, reason: "disabled by a condition" };
    if (c.volatiles.has("torment") && c.lastMoveId === mv.id) return { ok: false, reason: "tormented" };
    if (c.disabledMove === mv.id) return { ok: false, reason: "disabled" };
    if (this.imprisoned(c, mv.id)) return { ok: false, reason: "imprisoned" };
    if (mv.flags.includes("cantusetwice") && c.lastMoveId === mv.id) return { ok: false, reason: "can't be used twice in a row" };
    if (mv.needsBerryEaten && !c.ateBerry) return { ok: false, reason: "no berry eaten yet" };
    if (mv.needsBerry && !(c.item && this.data.items.get(c.item)?.held?.berry)) return { ok: false, reason: "no berry held" };
    if (c.encoreMove && c.encoreMove !== mv.id && c.ref.moves.some((m) => m.id === c.encoreMove && m.pp > 0)) return { ok: false, reason: "encored" };
    if (mv.category === "status" && this.heldOf(c)?.blocksStatusMoves) return { ok: false, reason: "its item prevents status moves" };
    if (c.moveLock && c.moveLock !== mv.id && c.ref.moves.some((m) => m.id === c.moveLock && m.pp > 0)) return { ok: false, reason: "locked into its move" };
    if (c.lockedMove && c.lockedMove !== mv.id && this.heldOf(c)?.lockMove && c.ref.moves.some((m) => m.id === c.lockedMove && m.pp > 0)) {
      return { ok: false, reason: "locked in by its item" };
    }
    for (const id of this.activePseudo()) {
      if (this.data.pseudo.get(id)?.disabledFlags?.some((f) => mv.flags.includes(f))) return { ok: false, reason: "disabled by field" };
    }
    return { ok: true };
  }

  /** Whether this creature may Terastallize now: once per side per battle, not with a Mega Stone or Z-Crystal to use. */
  canTera(c: BattleCreature): boolean {
    if (c.terastallized || c.fainted || !this.opts.teraAllowed?.[c.side] || this.ownSide(c).teraUsed) return false;
    if (c.transformed && c.species.tera) return false; // a copy of a creature with Tera rules of its own
    const it = c.item ? this.data.items.get(c.item) : undefined;
    return !it?.zCrystal && !this.canMega(c);
  }
  /** The trainer means to Terastallize this creature (its party slot is marked `terastallize`). */
  teraPlanned(c: BattleCreature): boolean {
    return !!this.opts.aiTerastallizesAll || !!this.sides[c.side].trainer?.party[c.partyIndex]?.terastallize;
  }
  terastallize(c: BattleCreature) {
    if (!this.canTera(c)) return;
    if (c.illusionOf && this.data.getSpecies(c.illusionOf.speciesId).tera) this.breakIllusion(c);
    const own = c.transformed ? undefined : c.species.tera, before = c.ability;
    c.terastallized = c.teraType;
    this.ownSide(c).teraUsed = true;
    this.msg(`${c.name} Terastallized into the ${c.terastallized} type!`);
    const form = own?.form ? c.resolveForm(own.form) : null;
    if (form && form !== c.formId) { c.settleForm(form, true); this.msg(`${c.name} changed to ${c.species.name}!`); }
    // a creature that switches between modes stays in the one it is in (Hunger Switch)
    else if (c.altMode && !c.transformed) c.homeForm = c.formId;
    if (own?.ability) c.ability = c.baseAbility = own.ability;
    if (c.ability !== before) this.runSwitchInAbility(c);
    const ot = c.hooks.onTerastallize;
    if (ot?.clearWeather && this.weather) { this.weather = null; this.msg(`[${this.abilityName(c)}] The weather disappeared!`); }
    if (ot?.clearTerrain && this.terrain) { this.endField(); }
    if (ot?.selfStats) this.boost(c, ot.selfStats);
    this.syncWeatherTypes();
  }

  canMega(c: BattleCreature): Id | null {
    if (c.megaEvolved || c.transformed || this.ownSide(c).megaUsed || !c.item) return null;
    const ms = this.data.items.get(c.item)?.megaStone;
    if (!ms) return null;
    // a creature in a stance/threshold form can still mega evolve from its base species
    const base = String(ms.baseForm);
    return base === c.formId || base === c.ref.speciesId ? String(ms.megaForm) : null;
  }
  megaEvolve(c: BattleCreature) {
    const form = this.canMega(c);
    if (!form) return false;
    c.settleForm(form, true, false);
    c.megaEvolved = true;
    this.ownSide(c).megaUsed = true;
    this.msg(`${c.name} mega evolved into ${c.species.name}!`);
    this.runSwitchInAbility(c);
    return true;
  }
  canZ(c: BattleCreature, move: MoveDef) {
    if (this.ownSide(c).zUsed || !c.item || move.category === "status") return false;
    const z = this.data.items.get(c.item)?.zCrystal;
    return !!z && z.type === move.type;
  }

  /**
   * Runs one full turn. `actions[side]` lists one action per active slot.
   * Fainted foes are replaced automatically by the AI side; check `pendingReplacements()` for side 0.
   */
  runTurn(actions0: Action[], actions1: Action[]) {
    if (this.ended) return;
    this.turn++;
    this.msg(`--- Turn ${this.turn} ---`);
    this.noteMatchups();
    for (const c of this.allActive()) c.activeTurns++;
    const queue: TurnEntry[] = [];
    for (const [sid, acts] of [[0, actions0], [1, actions1]] as const) for (const act of acts) {
      const a = this.lockedAction(sid, act), side = this.sides[sid], c = side.active[a.slot];
      if (!c || c.fainted) continue;
      const amongMoves = a.kind === "move" || (a.kind === "switch" && this.fieldParts().some((p) => p.mods.switchInMoveOrder));
      const order = amongMoves ? ORDER.move : a.kind === "item" || a.kind === "capture" ? ORDER.item : ORDER.leave;
      queue.push({ a, c, side, order, edge: a.kind === "move" ? this.turnEdge(c, a) : 0, prio: 0, spe: 0, tie: this.rng.next() });
    }
    this.chosen = new Map(queue.map((q) => [q.c, q.a]));
    this.clearTurnFlags();
    this.turnQueue = queue;
    this.sortQueue(0);
    let moving = false; // switches and items are done
    for (this.turnPos = 0; ; this.turnPos++) {
      if (!moving && !(queue[this.turnPos]?.order < ORDER.move)) {
        moving = true;
        this.beforeMoves(queue);
        this.sortQueue(this.turnPos);
      }
      const q = queue[this.turnPos];
      if (!q || this.ended) break;
      const { a, c, side } = q;
      if (c.fainted || side.active[a.slot] !== c) continue;
      c.movedThisTurn = true;
      if (a.kind !== "move" && c.volatiles.has("recharge")) { c.volatiles.delete("recharge"); this.msg(`${c.name} must recharge!`); continue; }
      switch (a.kind) {
        case "switch":
          if (!this.canSwitchOut(c)) { this.msg(`${c.name} can't be switched out!`); break; }
          this.pursue(c);
          if (c.fainted || this.ended) break;
          this.doSwitch(side, a.slot, a.partyIndex); break;
        case "item": this.useItem(side, a.itemId, a.partyIndex); break;
        case "capture": this.tryCapture(c, a.itemId); break;
        case "run": this.tryRun(c); break;
        case "move": c.moveActions++; this.useMove(c, a); break;
      }
      this.runEjects();
      this.activationItems();
      this.seekTraces();
      this.checkEnd();
      this.update();
      // whoever is fastest now goes next, whatever the order was when the turn began
      if (moving) this.sortQueue(this.turnPos + 1);
    }
    this.turnQueue = null;
    this.turnPos = -1;
    if (!this.ended) { this.endOfTurn(); this.activationItems(); }
    this.checkEnd();
    if (!this.ended) this.autoReplace(1);
    this.clearTurnFlags(); // so the AI's power estimates between turns don't see last turn's order
  }

  /** The nudge inside a priority bracket, decided as the turn begins: last (Stall, Lagging Tail) or first (Quick Claw, Quick Draw, Custap Berry). */
  private turnEdge(c: BattleCreature, a: Extract<Action, { kind: "move" }>): number {
    const status = this.moveFor(c, a).category === "status", held = this.heldOf(c);
    const late = !!c.hooks.statusMovesLast && status;
    if (!late && c.hooks.quickDraw && !status && chance(this.rng, c.hooks.quickDraw / 100)) {
      c.quickDrawTurn = this.turn;
      this.msg(`[${this.abilityName(c)}] ${c.name} can act faster than normal!`);
      return 0.1;
    }
    const pp = held?.pinchPriority;
    if (!late && ((held?.quickChance && chance(this.rng, held.quickChance / 100))
      || (pp && c.hp <= c.maxHp * this.pinchAt(c, pp.belowPercent) && this.canEatBerry(c)))) {
      this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} let it move first!`);
      if (pp) this.consumeItem(c);
      return 0.1;
    }
    return late || c.hooks.stall || held?.movesLast ? -0.1 : 0;
  }
  /** Puts the actions from position `from` on in order, by speed and priority as they are now. */
  private sortQueue(from: number) {
    const q = this.turnQueue!, rest = q.splice(from);
    for (const e of rest) {
      e.spe = this.turnSpeed(e.c);
      if (e.a.kind !== "move") continue;
      const mv = this.moveFor(e.c, e.a);
      e.prio = mv.priority + this.priorityBonus(e.c, mv) + e.edge;
    }
    q.push(...rest.sort((x, y) => x.order - y.order || y.prio - x.prio || y.spe - x.spe || x.tie - y.tie));
  }
  /** Moves a waiting action up to right after the current one. */
  private actNext(e: TurnEntry) {
    const q = this.turnQueue!;
    e.order = ORDER.next;
    q.splice(q.indexOf(e), 1);
    q.splice(this.turnPos + 1, 0, e);
  }
  /** Between the switches and the moves: Mega Evolution, then Terastallization, then moves that show themselves early (Focus Punch). */
  private beforeMoves(queue: TurnEntry[]) {
    const movers = () => {
      const on = queue.filter((q) => q.a.kind === "move" && !q.c.fainted && q.side.active[q.a.slot] === q.c);
      for (const q of on) q.spe = this.turnSpeed(q.c);
      return on.sort((x, y) => y.spe - x.spe || x.tie - y.tie);
    };
    for (const q of movers()) if (q.a.kind === "move" && q.a.mega && !q.c.fainted) this.megaEvolve(q.c);
    for (const q of movers()) if (q.a.kind === "move" && q.a.tera && !q.c.fainted) this.terastallize(q.c);
    for (const q of movers()) {
      const pt = q.a.kind === "move" ? this.moveFor(q.c, q.a).preTurn : undefined;
      if (pt?.message) this.msg(pt.message.replace(/\{name\}/g, q.c.name));
      if (pt?.volatile) this.addVolatile(q.c, q.c, pt.volatile);
    }
    this.checkEnd();
  }
  /** Someone still has a move or a switch to come this turn; guards fail without one. True outside a turn. */
  willAct(): boolean {
    return !this.turnQueue || this.turnQueue.some((e, i) => i > this.turnPos && (e.a.kind === "move" || e.a.kind === "switch"));
  }
  /** The creature has a move to come this turn. */
  willMove(c: BattleCreature): boolean {
    return !!this.turnQueue?.some((e, i) => i > this.turnPos && e.c === c && e.a.kind === "move");
  }
  /** Things that wait for a quiet moment (after each hit, each action, the weather and the end of the turn): berries, abilities shaking off a status. */
  update() {
    if (this.ended) return;
    for (const c of this.bySpeed()) {
      if (c.fainted) continue;
      const hk = c.hooks;
      if (hk.shedsBlocked) {
        const blocked = (st: string) => !!hk.statusImmunities?.some((x) => x === st || (x === "psn" && st === "tox"));
        if (c.status && blocked(c.status)) { c.status = null; this.msg(`[${this.abilityName(c)}] ${c.name} was cured of its status!`); }
        for (const v of hk.volatileImmunities ?? []) if (c.volatiles.has(v)) this.endVolatile(c, v);
      }
      this.checkPinchHeal(c);
      const h = this.heldOf(c), cure = h?.curesStatus;
      if (c.status && (cure === true || (Array.isArray(cure) && cure.includes(c.status))) && this.canEatBerry(c)) {
        this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} cured its status!`);
        this.consumeItem(c);
        c.status = null;
      }
      // a move with no PP left gets some back (Leppa Berry)
      const empty = h?.ppRestore ? c.ref.moves.find((m) => m.pp === 0) : undefined;
      if (empty && this.canEatBerry(c)) {
        this.msg(`${c.name} restored ${this.data.getMove(empty.id).name}'s PP using its ${this.data.getItem(c.item!).name}!`);
        this.consumeItem(c);
        empty.pp = Math.min(empty.maxPp, h!.ppRestore!);
      }
    }
  }

  /** A creature locked into a two-turn move or rampage repeats that move whatever was chosen. */
  lockedAction(side: SideId, a: Action): Action {
    const c = this.sides[side].active[a.slot];
    if (!c?.locked || c.fainted) return a;
    const idx = c.ref.moves.findIndex((m) => m.id === c.locked!.moveId);
    if (idx < 0) { c.locked = null; return a; }
    return { kind: "move", slot: a.slot, moveIndex: idx, target: c.locked.target };
  }

  /** The target is out of reach (flying, underground...) and this move can't follow it there. */
  /** Lets go of whatever `carrier` holds in the air; say: it was interrupted. */
  freeCarried(carrier: BattleCreature, say: boolean) {
    for (const s of this.sides) for (const c of s.party) if (c.carriedBy === carrier) {
      c.carriedBy = null;
      const ct = this.data.moves.get(c.carriedMove)?.carriesTarget;
      if (say && !c.fainted) this.msg((ct?.freeMessage ?? "{name} was freed!").replaceAll("{name}", c.name));
    }
  }
  invulnerableTo(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (target.commanding && target !== user) return true;
    if (move.sureHitForTypes?.some((t) => user.types.includes(t))) return false;
    const carrier = target.carriedBy;
    const tag = target.locked?.kind === "charge" ? target.locked.invulnerable : carrier?.locked?.kind === "charge" ? carrier.locked.invulnerable : undefined;
    if (!tag || target === user) return false;
    if (move.hitsInvulnerable?.includes(tag)) return false;
    return !(user.hooks.noGuard || target.hooks.noGuard);
  }

  clearTurnFlags() {
    for (const s of this.sides) for (const c of s.party) { c.movedThisTurn = false; c.hitBy.clear(); c.damagedThisTurn = false; c.lastHit = null; c.sprung = false; }
  }

  get fallbackMove(): MoveDef { return this.data.moves.get("__fallback") ?? FALLBACK_MOVE; }
  moveFor(c: BattleCreature, a: Extract<Action, { kind: "move" }>): MoveDef {
    if (!this.canUseMove(c, a.moveIndex).ok && this.validMoves(c).length === 0) return this.fallbackMove;
    const slot = c.ref.moves[a.moveIndex];
    if (!slot) return this.fallbackMove;
    const m = this.data.getMove(slot.id);
    return m.naturePower ? this.naturePowerMove(m) : this.fieldMove(m);
  }

  /**
   * Doubles redirection: a foe with the "redirect" volatile, or an onRedirect ability matching the
   * move's type, draws in single-target moves aimed at its side. Moves flagged "snipe" ignore it.
   */
  redirect(user: BattleCreature, move: MoveDef, moveType: string, target: BattleCreature): BattleCreature {
    if (this.format !== "doubles" || target.side === user.side || move.flags.includes("snipe") || user.hooks.ignoresRedirection) return target;
    const foes = this.foeSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    const to = foes.find((f) => f.volatiles.has("redirect"))
      ?? foes.find((f) => { const r = f.hooks.onRedirect; return !!r && (!r.types || r.types.includes(moveType)); });
    if (to && to !== target) { this.msg(`${to.name} drew in the attack!`); return to; }
    return target;
  }

  resolveTargets(user: BattleCreature, move: MoveDef, chosen?: SlotRef, moveType = move.type): BattleCreature[] {
    const single = (t: BattleCreature | undefined): BattleCreature[] => (t ? [this.redirect(user, move, moveType, t)] : []);
    const foes = this.foeSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted);
    const ally = this.allyOf(user);
    switch (move.target) {
      case "self": return [user];
      case "ally": return ally ? [ally] : [];
      case "allAdjacentFoes": return foes;
      case "allAdjacent": return ally ? [...foes, ally] : foes;
      case "all": return this.allActive().filter((c) => !c.fainted);
      case "allySide": case "foeSide": case "field": return [];
      case "normal": case "any": default: {
        if (chosen) {
          const t = this.sides[chosen.side].active[chosen.slot];
          if (t && !t.fainted && t !== user) return single(t);
          if (chosen.side === user.side) return ally ? [ally] : single(foes[0]); // ally fainted -> no redirect to self
        }
        return single(foes[0]);
      }
    }
  }

  /** Pre-move checks for status conditions and volatiles. Returns false if the creature can't act. */
  private canAct(c: BattleCreature, move: MoveDef): boolean {
    // Same order as the games: recharge, sleep, freeze, flinch, taunt/torment, confusion, infatuation, paralysis.
    if (c.carriedBy || c.commanding) return false;
    if (c.volatiles.has("recharge")) { c.volatiles.delete("recharge"); this.msg(`${c.name} must recharge!`); return false; }
    if (c.status === "slp") {
      if (c.sleepTurns > 0) { c.sleepTurns--; this.msg(`${c.name} is fast asleep.`); if (!move.callsMove?.whileAsleep && !move.asleepOnly) return false; }
      else { c.status = null; this.msg(`${c.name} woke up!`); }
    }
    if (c.status === "frz") {
      if (move.flags.includes("defrost") || chance(this.rng, 0.2)) { c.status = null; this.msg(`${c.name} thawed out!`); }
      else { this.msg(`${c.name} is frozen solid!`); return false; }
    }
    if (c.hooks.truant && c.truantLoaf) { c.truantLoaf = false; this.msg(`${c.name} is loafing around!`); return false; }
    const fir = this.fieldParts().find((p) => p.mods.flinchImmuneIfRaised)?.mods.flinchImmuneIfRaised;
    if (fir && c.volatiles.has("flinch") && c.boosts[fir] > 0) c.volatiles.delete("flinch");
    if (c.volatiles.has("flinch")) {
      this.msg(`${c.name} flinched and couldn't move!`);
      if (c.hooks.onFlinch) this.boost(c, c.hooks.onFlinch.stats);
      for (const p of this.fieldParts()) {
        const fd = p.mods.flinchDamage;
        if (fd && !c.fainted && !c.hooks.magicGuard && !fd.exemptAbilities?.includes(c.ability)) this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * fd.percent)), { indirect: true });
      }
      return false;
    }
    if (c.disabledMove === move.id) { this.msg(`${c.name}'s ${move.name} is disabled!`); return false; }
    if (c.volatiles.has("taunt") && move.category === "status") { this.msg(`${c.name} can't use ${move.name} after the taunt!`); return false; }
    { const v = this.flagDisabledBy(c, move); if (v) { this.msg(`${c.name} can't use ${move.name} because of ${v}!`); return false; } }
    if (this.imprisoned(c, move.id)) { this.msg(`${c.name} can't use its sealed ${move.name}!`); return false; }
    if (c.volatiles.has("torment") && c.lastMoveId === move.id) { this.msg(`${c.name} can't use the same move twice in a row due to the torment!`); return false; }
    for (const [v, n] of [...c.volatiles]) {
      const def = this.data.volatiles.get(v);
      if (!def?.selfHit) continue;
      if (def.countOnMove && n > 0) {
        if (n <= 1) { this.endVolatile(c, v); continue; }
        c.volatiles.set(v, n - 1);
      }
      this.msg(this.fmtVolatile(def.selfHit.message ?? "{name} is affected by {volatile}!", c, def));
      if (chance(this.rng, def.selfHit.chance)) {
        this.msg(this.fmtVolatile(def.selfHit.hitMessage ?? "It hurt itself!", c, def));
        const selfMove: MoveDef = { ...this.fallbackMove, id: "__self-hit", name: def.name, type: "???", category: "physical", power: def.selfHit.power, onHitEffects: [], flags: [], multiHit: null, fixedDamage: undefined, variablePower: undefined };
        const { damage } = this.computeDamage(c, c, selfMove, { moveType: "???", power: def.selfHit.power, spread: false, crit: false, roll: randInt(this.rng, 0, 15), ignoreTypeChart: true });
        this.applyDamage(c, damage, {});
        return false;
      }
    }
    if (c.volatiles.has("infatuation") && chance(this.rng, 0.5)) { this.msg(`${c.name} is immobilized by love!`); return false; }
    if (c.status === "par" && chance(this.rng, 0.25)) { this.msg(`${c.name} is paralyzed! It can't move!`); return false; }
    return true;
  }

  useMove(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    this.fieldTrigger = null;
    user.repeatGuard = null;
    for (const [v] of [...user.volatiles]) if (this.data.volatiles.get(v)?.endsOnOwnMove) {
      user.volatiles.delete(v); user.volatileSource.delete(v);
      if (this.data.volatiles.get(v)?.failsIfRepeated) user.repeatGuard = v;
    }
    const failBefore = this.failSaid;
    this.failSaid = false;
    this.moveAborted = this.moveReached = false;
    this.shelled.clear();
    this.moveLanded = null;
    this.moveKoed = false;
    const prevUser = this.currentMoveUser;
    this.currentMoveUser = user;
    this.faintHold++;
    try { this.useMoveInner(user, a); } finally { this.faintHold--; this.currentMoveUser = prevUser; this.abilityIgnorer = null; this.powerRoll = null; this.gemBoost = null; this.volatileBoosts = null; this.rolledPower = null; this.levelRoll = null; this.calledBoost = null; this.categoryShift = null; this.activeCombo = null; }
    // not being able to move counts as failing; being stopped by a guard or an ability doesn't
    user.failedTurn = this.moveAborted || (this.failSaid && !this.moveLanded) ? this.turn : -1;
    const worked = this.moveLanded ?? (this.moveReached && !this.failSaid);
    this.moveLanded = null;
    this.failSaid = failBefore;
    this.processFaints();
    if (worked) this.dance(user, a);
    const ft = this.fieldTrigger as FieldTrigger | null;
    this.fieldTrigger = null;
    if (ft?.used) this.afterMoveField(ft);
    this.flushStageEvents();
    this.petrifyDrain(user);
    this.update();
    this.runSymbiosis();
    this.runEjects();
  }

  /** A move a creature uses that isn't one of its own slots (Dancer); read once by useMoveInner. */
  externalMove: { user: BattleCreature; move: MoveDef } | null = null;
  dancing = false;
  /** The category a categoryByBetterStat move picked for this use (Shell Side Arm); physical also makes contact. */
  categoryShift: { user: BattleCreature; moveId: Id; category: "physical" | "special" } | null = null;
  catOf(user: BattleCreature, move: MoveDef): MoveDef["category"] {
    const cs = this.categoryShift;
    return cs && cs.user === user && cs.moveId === move.id ? cs.category : move.category;
  }
  /** Creatures pulled forward by an ally's chainsWithAllies move this turn (Round). */
  chained = new Set<BattleCreature>();
  snatching = false;
  /** Allies told to finish a combination move this turn, with the move that is waiting for them (Pledges). */
  comboWaiting = new Map<BattleCreature, Id>();
  activeCombo: { user: BattleCreature; type: string; power: number; condition: Id; side: "user" | "foe" } | null = null;
  /** Fickle Beam's roll for the current use. */
  chanceBoost = 1;
  /** The move announced before the current one, and on which turn (Fusion Flare and Bolt). */
  precedingMove: { id: Id; turn: number } | null = null;
  lastAnnounced: { id: Id; turn: number } | null = null;
  /** Type changes that last for the rest of a turn (Ion Deluge). */
  turnRetypes: { turn: number; from: string; to: string }[] = [];
  /** Money scattered by the player's moves (Pay Day), and the prize multiplier (Happy Hour), for the game to pay out. */
  moneyScattered = 0;
  prizeMultiplier = 1;
  /** The first ball that failed to catch this battle, and whether a Ball Fetch has taken it. */
  failedBall: Id | null = null;
  ballFetched = false;
  /** After a dance-flagged move works, each creature with copiesDanceMoves uses it too, fastest first (Dancer). */
  dance(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    const id = this.lastMoveUsedId;
    if (this.dancing || this.ended || !id || !this.data.moves.has(id)) return;
    const move = this.data.getMove(id);
    if (!move.flags.includes("dance")) return;
    const dancers = this.allActive().filter((d) => d !== user && !d.fainted && d.hooks.copiesDanceMoves).sort((x, y) => this.speed(y) - this.speed(x));
    for (const d of dancers) {
      if (d.fainted || this.ended) continue;
      const aim = d.side === user.side && a.target && a.target.side !== d.side ? a.target : { side: user.side, slot: this.sides[user.side].active.indexOf(user) };
      this.msg(`[${this.abilityName(d)}] ${d.name} joined in the dance!`);
      this.dancing = true;
      this.externalMove = { user: d, move };
      try { this.useMove(d, { kind: "move", slot: this.sides[d.side].active.indexOf(d), moveIndex: -1, target: aim.slot >= 0 ? aim : undefined }); }
      finally { this.dancing = false; this.externalMove = null; }
    }
  }
  /** Items the holders of afterBattleItem abilities found, for the game to give them once the battle is over (Pickup, Honey Gather). */
  afterBattleFinds(): { creature: Creature; item: Id }[] {
    const out: { creature: Creature; item: Id }[] = [];
    for (const c of this.sides[0].party) {
      const ab = c.hooks.afterBattleItem;
      if (!ab || c.ref.item || !ab.items.length) continue;
      const p = ab.chance ?? (ab.chancePerTenLevels ?? 0) * Math.ceil(c.ref.level / 10);
      if (!chance(this.rng, Math.min(1, p))) continue;
      const item = ab.items.length === 1 ? ab.items[0] : ab.items[randInt(this.rng, 0, ab.items.length - 1)];
      if (this.data.items.has(item)) out.push({ creature: c.ref, item });
    }
    return out;
  }
  /** Foes that chose a hitsSwitchingTarget move aimed at c and haven't acted strike it now, before it leaves (Pursuit). */
  pursue(c: BattleCreature) {
    const q = this.turnQueue;
    if (!q) return;
    const slot = this.sides[c.side].active.indexOf(c);
    for (let i = this.turnPos + 1; i < q.length && !c.fainted && !this.ended; i++) {
      const e = q[i];
      if (e.a.kind !== "move" || e.c.side === c.side || e.c.fainted || e.side.active[e.a.slot] !== e.c) continue;
      if (!this.moveFor(e.c, e.a).hitsSwitchingTarget || (e.a.target && (e.a.target.side !== c.side || e.a.target.slot !== slot))) continue;
      q.splice(i, 1); i--;
      e.c.movedThisTurn = true;
      e.c.moveActions++;
      this.pursued = c;
      try { this.useMove(e.c, { ...e.a, target: { side: c.side, slot } }); } finally { this.pursued = null; }
      this.runEjects();
    }
  }

  /** Says that a move (or part of one) failed, and remembers it for moves that care how the last one went (Stomping Tantrum). */
  fail(text = "But it failed!") { this.msg(text); this.failSaid = true; }
  private failSaid = false;
  /** The move never happened (asleep, flinched, taunted...). */
  private moveAborted = false;
  /** A status move got as far as doing something to someone. */
  private moveReached = false;

  /** Tera Blast as a Terastallized user fires it: physical if Attack beats Sp. Atk (stages count, nothing else); Stellar: 100 power and a drop. */
  teraBlastActive(user: BattleCreature, move: MoveDef): boolean {
    return !!move.teraBlast && !!user.terastallized && (!move.teraForms || move.teraForms.includes(user.formId));
  }
  /** Attack is higher than Sp. Atk, counting stages and nothing else. */
  attacksPhysically(user: BattleCreature): boolean {
    const raw = (k: "atk" | "spa") => Math.floor(user.stats[k] * this.stageMult(user.boosts[k]));
    return raw("atk") > raw("spa");
  }
  teraBlastFor(user: BattleCreature, move: MoveDef): MoveDef {
    const out: MoveDef = { ...move, category: this.attacksPhysically(user) ? "physical" : move.category };
    if (move.teraTarget) out.target = move.teraTarget;
    if (user.terastallized === "Stellar" && !move.teraStellarPlain) {
      out.power = 100;
      out.onHitEffects = [...move.onHitEffects, { type: "stat", target: "self", stats: { atk: -1, spa: -1 } }];
    }
    return out;
  }

  /** Someone in battle has Damp (seen through `user`'s Mold Breaker); `except` doesn't count. */
  dampActive(user: BattleCreature, except?: BattleCreature): boolean {
    return this.allActive().some((o) => o !== except && !o.fainted && this.defHooks(user, o).preventsSelfKO);
  }

  /** The user of a self-destructing move faints outright: no Sturdy, Endure or Magic Guard. */
  faintSelf(c: BattleCreature) {
    if (c.fainted) return;
    c.hp = 0;
    this.goDown(c);
  }

  /** The HP a move costs its user however it goes (Mind Blown). */
  private payHp(user: BattleCreature, move: MoveDef) {
    if (!move.costsHp || user.fainted || user.hooks.magicGuard) return;
    this.msg(`${user.name} was damaged by recoil!`);
    this.applyDamage(user, Math.max(1, Math.round(user.maxHp * move.costsHp)), { indirect: true });
  }
  /** The last move anyone used, for Copycat. */
  lastMoveUsedId: Id | null = null;
  /** Picks the move a move-calling move (Metronome, Sleep Talk, Copycat, Mirror Move, Assist) uses, or null if there is none. */
  calledMove(user: BattleCreature, move: MoveDef, a: Extract<Action, { kind: "move" }>): MoveDef | null {
    const cm = move.callsMove!;
    let pool: Id[] = [];
    if (cm.from === "any") pool = [...this.data.moves.keys()].sort();
    else if (cm.from === "ownMoves") pool = user.status === "slp" ? user.ref.moves.map((m) => m.id) : [];
    else if (cm.from === "party") pool = this.sides[user.side].party.filter((p) => p !== user).flatMap((p) => p.ref.moves.map((m) => m.id));
    else if (cm.from === "lastUsed") pool = this.lastMoveUsedId ? [this.lastMoveUsedId] : [];
    else if (cm.from === "targetChosen") {
      const t = a.target ? this.sides[a.target.side].active[a.target.slot] : this.foeSide(user).active.find((f) => f && !f.fainted);
      const ta = t ? this.chosen.get(t) : undefined;
      const tm = t && !t.fainted && !t.movedThisTurn && ta?.kind === "move" ? this.moveFor(t, ta) : undefined;
      pool = tm && tm.category !== "status" ? [tm.id] : [];
    } else {
      const t = a.target ? this.sides[a.target.side].active[a.target.slot] : this.foeSide(user).active.find((f) => f && !f.fainted);
      pool = t && !t.fainted && t.lastMoveId ? [t.lastMoveId] : [];
    }
    const list = pool.filter((id) => this.data.moves.has(id)).map((id) => this.data.getMove(id)).filter((m) => m.id !== this.fallbackMove.id
      && !m.callsMove && !m.charge && !m.rampage && !m.recharge
      && (!cm.requireFlag || m.flags.includes(cm.requireFlag)) && (!cm.excludeFlag || !m.flags.includes(cm.excludeFlag))
      && (!cm.minPower || m.power >= cm.minPower));
    if (!list.length) return null;
    return list.length === 1 ? list[0] : list[randInt(this.rng, 0, list.length - 1)];
  }
  private useMoveInner(user: BattleCreature, a: Extract<Action, { kind: "move" }>) {
    this.selfSwitch = null;
    this.syncWeatherTypes();
    const ext = this.externalMove?.user === user ? this.externalMove.move : null;
    this.externalMove = null;
    let move = ext ? this.fieldMove(ext) : this.moveFor(user, a);
    if (!move.onHitEffects?.some((e) => (e.type === "volatile" && this.isGuard(e.volatile)) || (e.type === "swapPositions" && e.stall))) user.protectStreak = 0;
    const continuing = user.locked?.moveId === move.id;
    if (user.locked && !continuing) user.locked = null;
    const resting = !!user.carriedBy || !!user.commanding || user.volatiles.has("recharge");
    if (!this.canAct(user, move)) {
      this.moveAborted = !resting;
      if (user.locked?.kind === "rampage" && !this.lockRunsOn(user)) {
        // stopped on what would have been its last turn, a rampage still ends in confusion, at the end of the turn
        if (move.rampage && !move.rampageNoConfusion && user.locked.turns <= 1) user.rampageOver = true;
        user.locked = null;
      } else if (user.locked?.kind !== "rampage") user.locked = null;
      this.freeCarried(user, true);
      return;
    }
    if (user.hooks.truant) user.truantLoaf = true;

    // onBeforeMove: stance changes and automatic mega evolution
    const bm = user.hooks.onBeforeMove;
    if (bm?.autoMega) this.megaEvolve(user);
    if (bm?.stance) {
      const { offensiveForm, defensiveForm, defensiveFlag, defensiveMoves } = bm.stance;
      const goDefensive = move.category === "status" && (!defensiveFlag || move.flags.includes(defensiveFlag)) && (!defensiveMoves || defensiveMoves.includes(move.id));
      const wantKey = move.category !== "status" ? offensiveForm : goDefensive ? defensiveForm : null;
      const want = wantKey ? user.resolveForm(wantKey) : null;
      if (!user.megaEvolved && !user.transformed && want && want !== user.formId) {
        user.changeForm(want, false);
        this.msg(`${user.name} changed to ${user.species.name}!`);
        const sw = move.category !== "status" ? bm.stance.toOffensiveStats : bm.stance.toDefensiveStats;
        if (sw) this.boost(user, sw);
      }
    }

    if (move.failsIfHit && user.hitBy.size) { this.msg(move.failsIfHit.message.replace(/\{name\}/g, user.name)); this.moveAborted = true; return; }
    const slot = ext ? undefined : user.ref.moves[a.moveIndex];
    // the second turn of a two-turn move and the later turns of a rampage use no PP
    if (move.id !== this.fallbackMove.id && slot && !continuing) slot.pp = Math.max(0, slot.pp - 1);
    user.consecutiveUses = user.lastMoveId === move.id ? user.consecutiveUses + 1 : 0;
    user.lastMoveId = move.id;
    user.movesUsed.add(move.id);
    if (move.needsSprung && !user.sprung) { this.fail(move.needsSprung.message.replace(/\{name\}/g, user.name)); return; }
    if (move.callsMove) {
      const moveCaller = move;
      const called = this.calledMove(user, move, a);
      this.msg(`${user.name} used ${move.name}!`);
      if (!called) { this.fail(); this.lastMoveUsedId = move.id; return; }
      if (move.callsMove.message) this.msg(move.callsMove.message.replace(/\{name\}/g, user.name).replace(/\{move\}/g, called.name));
      if (move.callsMove.selfStats) this.boost(user, move.callsMove.selfStats);
      move = called.naturePower ? this.naturePowerMove(called) : this.fieldMove(called);
      if (move.callsMove === undefined && moveCaller.callsMove!.powerMultiplier) this.calledBoost = moveCaller.callsMove!.powerMultiplier;
      if (moveCaller.callsMove!.from !== "targetChosen") a = { ...a, target: undefined };
    }
    this.lastMoveUsedId = move.id;
    const streakBefore = user.moveStreak?.id === move.id ? user.moveStreak.n : 0;
    if (user.moveStreak && user.moveStreak.id !== move.id) user.moveStreak = null;
    if (this.heldOf(user)?.lockMove && !user.lockedMove && move.id !== this.fallbackMove.id) user.lockedMove = slot?.id ?? move.id;
    if (move.locksUser && slot) user.moveLock = slot.id;

    // Z-crystal: single-use power-up, consumes the crystal
    let zPower: number | null = null;
    if (a.z && this.canZ(user, move)) {
      const z = this.data.items.get(user.item!)!.zCrystal!;
      zPower = z.powerTable.find(([max]) => move.power <= max)?.[1] ?? z.powerTable[z.powerTable.length - 1][1];
      this.ownSide(user).zUsed = true;
      this.msg(`${user.name} unleashed its full power with the ${this.data.getItem(user.item!).name}!`);
      user.item = null;
      user.ref.item = null;
    }
    if (move.charge && !continuing && !zPower) {
      const ch = move.charge, ct = move.carriesTarget;
      // a field that makes the move fail stops it before it charges (Dig on a water surface)
      for (const p of this.fieldParts()) {
        const fm = (p.mods.failMoves ?? []).find((f) => this.fieldFilterOk(f, user, undefined, move, move.type));
        if (fm) { this.msg(`${user.name} used ${move.name}!`); this.msg((fm.message ?? "But it failed!").replaceAll("{name}", user.name).replaceAll("{field}", p.field.name)); return; }
      }
      let carried: BattleCreature | undefined;
      if (ct) {
        carried = this.resolveTargets(user, move, a.target)[0];
        if (!carried || carried.fainted || carried.side === user.side || this.hasVolatileWith(carried, (d) => !!d.substitute)
          || (ct.weightLimit !== undefined && this.weightOf(carried) >= ct.weightLimit) || carried.locked?.kind === "charge" || carried.carriedBy) {
          this.msg(`${user.name} used ${move.name}!`);
          this.fail();
          return;
        }
        if (this.protectedFrom(user, carried, move)) return;
      }
      this.takeGulpCatch(user, move);
      this.msg(ch.message.replaceAll("{name}", user.name).replaceAll("{target}", carried?.name ?? ""));
      if (ch.selfDamagePercent && !user.hooks.magicGuard) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * ch.selfDamagePercent)), { indirect: true });
      if (ch.targetDamagePercent && carried && !carried.fainted && !carried.hooks.magicGuard) this.applyDamage(carried, Math.max(1, Math.floor(carried.maxHp * ch.targetDamagePercent)), { indirect: true });
      if (user.fainted) { if (carried) this.freeCarried(user, false); return; }
      if (ch.selfStats) this.boost(user, ch.selfStats);
      const inWeather = !!ch.skip || (!!this.activeWeather && !!ch.skipInWeather?.includes(this.activeWeather.id));
      if (!inWeather && this.heldOf(user)?.skipCharge) {
        this.msg(`${user.name} became fully charged due to its ${this.data.getItem(user.item!).name}!`);
        user.item = null;
      } else if (!inWeather) {
        user.locked = { moveId: move.id, kind: "charge", turns: 1, target: a.target, invulnerable: ch.invulnerable };
        if (carried) { carried.carriedBy = user; carried.carriedMove = move.id; }
        return;
      }
    }
    if (continuing && user.locked?.kind === "charge") { user.locked = null; this.freeCarried(user, false); }
    if (move.storesDamage) {
      const sd = move.storesDamage;
      if (!continuing || !user.stored) {
        user.stored = { damage: 0, from: null };
        user.locked = { moveId: move.id, kind: "store", turns: sd.turns, target: a.target };
        this.msg(`${user.name} is storing energy!`);
        return;
      }
      if (user.locked && --user.locked.turns > 0) { this.msg(`${user.name} is storing energy!`); return; }
      user.locked = null;
      const st = user.stored;
      user.stored = null;
      this.msg(`${user.name} unleashed its energy!`);
      const t = st.from;
      if (!st.damage || !t || t.fainted || !t.isActive) { this.fail(); return; }
      this.applyDamage(t, st.damage * sd.multiplier, { source: user, category: move.category === "status" ? "physical" : move.category });
      return;
    }
    this.cycleUsed = false;
    const cbFrom = this.comboWaiting.get(user);
    this.comboWaiting.delete(user);
    const cbPart = cbFrom ? this.data.moves.get(cbFrom)?.combo?.partners[move.id] : undefined;
    if (cbPart) this.activeCombo = { user, ...cbPart };
    else if (move.combo && this.turnQueue) {
      const q = this.turnQueue;
      for (let i = this.turnPos + 1; i < q.length; i++) {
        const e = q[i];
        if (e.c.side !== user.side || e.c === user || e.c.fainted || e.a.kind !== "move") continue;
        const m2 = this.moveFor(e.c, e.a);
        if (m2.id === move.id || !move.combo.partners[m2.id]) continue;
        this.actNext(e);
        this.comboWaiting.set(e.c, move.id);
        this.msg(move.combo.waitMessage.replaceAll("{name}", user.name).replaceAll("{ally}", e.c.name));
        return;
      }
    }
    if (move.randomType && this.data.typechart.types.length) this.rolledMoveType = { id: move.id, type: this.data.typechart.types[randInt(this.rng, 0, this.data.typechart.types.length - 1)] };
    const resolved = this.resolveMoveType(user, move);
    const { type, ignoreTypeChart } = resolved;
    let powerMult = resolved.powerMult;
    if (this.teraBlastActive(user, move)) move = this.teraBlastFor(user, move);
    if (move.categoryByAttack && this.attacksPhysically(user)) move = { ...move, category: "physical" };
    // a damaging move that changes the field hits 1.3x harder
    const transition = this.fieldTransition(user, move, type);
    if (transition && transition.to !== undefined && move.category !== "status") powerMult *= 1.3;
    if (move.userFaints && this.dampActive(user)) {
      const holder = this.allActive().find((o) => !o.fainted && this.defHooks(user, o).preventsSelfKO)!;
      this.msg(`[${this.abilityName(holder)}] ${user.name} cannot use ${move.name}!`);
      return;
    }
    this.abilityIgnorer = move.ignoresAbility || (move.category === "status" && user.hooks.statusMovesIgnoreAbilities) ? user : null;
    this.usingMove = { user, move, type };
    const called = slot && slot.id !== move.id ? this.data.getMove(slot.id) : null;
    if (called?.naturePower) { this.msg(`${user.name} used ${called.name}!`); this.msg(`${called.name} turned into ${move.name}!`); }
    this.msg(`${user.name} used ${zPower ? "Z-" : ""}${move.name}!`);
    if (!continuing) this.takeGulpCatch(user, move);
    this.usingMove = null;
    if (this.activeCombo?.user === user && move.combo) this.msg(move.combo.comboMessage);
    this.precedingMove = this.lastAnnounced;
    this.lastAnnounced = { id: move.id, turn: this.turn };
    this.chanceBoost = 1;
    if (move.powerChance && chance(this.rng, move.powerChance.chance / 100)) {
      this.chanceBoost = move.powerChance.multiplier;
      this.msg(move.powerChance.message.replaceAll("{name}", user.name));
    }
    const wb = this.rawWeatherDef?.blocksMoveTypes;
    if (wb && move.category !== "status" && wb.types.includes(type)) { this.msg(wb.message); return; }
    if (move.flags.includes("snatch") && !this.snatching) {
      const thief = this.allActive().find((o) => o !== user && !o.fainted && this.hasVolatileWith(o, (d) => !!d.snatches));
      if (thief) {
        for (const [v] of [...thief.volatiles]) if (this.data.volatiles.get(v)?.snatches) { thief.volatiles.delete(v); thief.volatileSource.delete(v); }
        this.msg(`${thief.name} snatched ${user.name}'s move!`);
        this.snatching = true;
        this.externalMove = { user: thief, move: this.data.getMove(move.id) };
        try { this.useMove(thief, { kind: "move", slot: this.sides[thief.side].active.indexOf(thief), moveIndex: -1 }); }
        finally { this.snatching = false; this.externalMove = null; }
        return;
      }
    }
    if (move.chainsWithAllies && this.turnQueue) {
      const pulled = this.turnQueue.slice(this.turnPos + 1).filter((e) => e.c.side === user.side && e.c !== user && !e.c.fainted && e.a.kind === "move" && this.moveFor(e.c, e.a).id === move.id);
      for (const e of pulled) { this.actNext(e); this.chained.add(e.c); }
    }
    for (const [v] of user.volatiles) {
      const bu = this.data.volatiles.get(v)?.blowsUpOnType;
      if (!bu || bu.type !== type) continue;
      this.msg((bu.message ?? "{name} exploded!").replaceAll("{name}", user.name));
      if (!user.hooks.magicGuard) this.applyDamage(user, Math.max(1, Math.round(user.maxHp * bu.damagePercent)), { indirect: true });
      return;
    }
    for (const p of this.fieldParts()) {
      const fm = (p.mods.failMoves ?? []).find((f) => this.fieldFilterOk(f, user, undefined, move, type));
      if (fm) { this.msg((fm.message ?? "But it failed!").replaceAll("{name}", user.name).replaceAll("{field}", p.field.name)); return; }
    }
    for (const p of this.fieldParts()) {
      const om = p.mods.moveOverrides?.[move.id]?.message;
      if (om) this.msg(om.replaceAll("{name}", user.name).replaceAll("{field}", p.field.name));
    }
    this.fieldTrigger = { user, move, type, transition };
    // from Gen 5 the user faints the moment the move is used; the hits still use its stats
    const selfKO = move.userFaints === "always";
    if (selfKO) this.faintSelf(user);

    if (user.hooks.protean && !user.proteanUsed && !user.terastallized && type !== "???" && !(user.types.length === 1 && user.types[0] === type)) {
      user.setTypes([type]);
      user.proteanUsed = true;
      this.msg(`[${this.abilityName(user)}] ${user.name} transformed into the ${type} type!`);
    }
    let targets = this.resolveTargets(user, move, a.target, type);
    // Counter-style moves strike whoever last hurt the user this turn.
    const lh = move.fixedDamage?.kind === "counter" ? user.lastHit : null;
    if (lh && !lh.from.fainted && lh.from.isActive) targets = [lh.from];
    if (!continuing && slot && move.id !== this.fallbackMove.id)
      for (const t of targets) if (t.side !== user.side && !t.fainted && t.hooks.pressure) slot.pp = Math.max(0, slot.pp - (typeof t.hooks.pressure === "number" ? t.hooks.pressure - 1 : 1));
    if (move.firstTurnOnly && user.moveActions > 1) { this.fail(); return; }
    if (move.failsIfUserHas?.some((v) => user.volatiles.has(v))) { this.fail(); return; }
    if (move.categoryByBetterStat && targets[0] && move.category !== "status") {
      const t = targets[0], base = Math.floor((2 * user.ref.level) / 5 + 2) * move.power;
      const phys = Math.floor(Math.floor(base * this.stat(user, "atk")) / this.stat(t, "def"));
      const spec = Math.floor(Math.floor(base * this.stat(user, "spa")) / this.stat(t, "spd"));
      this.categoryShift = { user, moveId: move.id, category: phys > spec || (phys === spec && randInt(this.rng, 0, 1) === 0) ? "physical" : "special" };
    }
    const others = user.ref.moves.filter((x) => x.id !== move.id);
    if ((move.needsOtherMovesUsed && (!others.length || others.some((x) => !user.movesUsed.has(x.id))))
      || (move.needsBerryEaten && !user.ateBerry) || (move.needsStockpile && !user.stockpile) || (move.needsBerry && !(this.heldOf(user)?.berry && this.canEatBerry(user)))) {
      this.fail(); return;
    }
    if (move.usesUpType && !user.types.includes(type)) { this.fail(); return; }
    if (move.needsTargetItem && (!targets[0] || !targets[0].item)) { this.fail(); return; }
    if (move.asleepOnly && !this.asleep(user)) { this.fail(); return; }
    if (move.needsTerrain && !this.terrain && !this.overlay) { this.fail(); return; }
    if (move.usableBy && !move.usableBy.some((id) => id === user.species.id || id === user.species.baseSpecies || (user.species.baseDexId != null && id === String(user.species.baseDexId)))) { this.fail(); return; }
    if (move.needsBench && !this.benchFor(user.side).length) { this.fail(); return; }
    if ((move.flingsItem && !(this.usableItem(user)?.fling && this.itemRemovable(user))) || (move.naturalGift && !this.usableItem(user)?.naturalGift)) { this.fail(); return; }
    if (move.needsTargetPriority) {
      const t = targets[0], ta = t ? this.chosen.get(t) : undefined;
      const tm = t && ta?.kind === "move" ? this.moveFor(t, ta) : undefined;
      if (!t || t.movedThisTurn || !tm || tm.category === "status" || tm.priority + this.priorityBonus(t, tm) <= 0) { this.fail(); return; }
    }
    if (move.needsTargetAttacking) {
      const t = targets[0], ta = t ? this.chosen.get(t) : undefined;
      if (!t || t.movedThisTurn || ta?.kind !== "move" || this.moveFor(t, ta).category === "status") { this.fail(); return; }
    }
    if (move.category === "status") { this.fieldTrigger.used = true; this.applyStatusMove(user, move, targets, type); this.finishSelfSwitch(user, a, move); return; }
    if (targets.length === 0) { this.fail("But there was no target..."); this.payHp(user, move); return; }
    if (move.delayed && !zPower) {
      const t = targets[0], slot = this.sides[t.side].active.indexOf(t);
      if (this.futureAttacks.some((f) => f.side === t.side && f.slot === slot)) { this.fail(); return; }
      this.futureAttacks.push({ side: t.side, slot, user, moveId: move.id, type, turns: move.delayed.turns });
      this.msg(move.delayed.message.replace(/\{name\}/g, user.name));
      return;
    }

    if (move.fieldStreakPower) {
      const st = this.moveTurnStreaks.get(move.id);
      const n = !st || st.turn < this.turn - 1 ? 1 : st.turn === this.turn - 1 ? Math.min(move.fieldStreakPower.maxMultiplier, st.n + 1) : st.n;
      this.moveTurnStreaks.set(move.id, { turn: this.turn, n });
    }
    if (move.fixedDamage?.kind === "levelRandom") this.levelRoll = randInt(this.rng, move.fixedDamage.min ?? 50, move.fixedDamage.max ?? 150);
    if (move.randomPower?.length) {
      let r = Math.floor(this.rng.next() * move.randomPower.reduce((n, o) => n + o.weight, 0));
      for (const o of move.randomPower) { if (r < o.weight) { this.rolledPower = o; break; } r -= o.weight; }
    }
    this.rollFieldPower(user, move, type);
    const gem = this.heldOf(user)?.typeGem;
    if (gem && gem.type === type && !move.fixedDamage) {
      this.msg(`The ${this.data.getItem(user.item!).name} strengthened ${move.name}'s power!`);
      this.consumeItem(user);
      this.gemBoost = { user, moveId: move.id, multiplier: gem.multiplier };
    }
    // volatiles that power up the next move (Charge, Helping Hand); Charge is used up by the move
    for (const [v] of [...user.volatiles]) {
      const pb = this.data.volatiles.get(v)?.powerBoost;
      if (!pb || (pb.types && !pb.types.includes(type))) continue;
      (this.volatileBoosts ??= { user, moveId: move.id, multipliers: [] }).multipliers.push(pb.multiplier);
      if (pb.consumedOnUse) { user.volatiles.delete(v); user.volatileSource.delete(v); }
    }
    const spread = this.format === "doubles" && targets.length > 1;
    if (spread) this.queueStageEvent("spread");
    let totalDealt = 0;
    const onceDone = new Set<string>();

    let anyLanded = false;
    this.protectStopped = false;
    this.rolledSubType = null;
    for (const p of this.fieldParts()) for (const st of p.mods.subTypes ?? [])
      if (st.type === "random" && st.randomFrom?.length && this.fieldFilterOk(st, user, undefined, move, type))
        this.rolledSubType = st.randomFrom[randInt(this.rng, 0, st.randomFrom.length - 1)];
    let anyKo = false;
    let fieldMsgShown = false;
    const perHitMove = move.secondaryPerHit ? { ...move, onHitEffects: move.onHitEffects.filter((e) => (e as { chance?: number }).chance !== undefined) } : null;
    const restMove = perHitMove ? { ...move, onHitEffects: move.onHitEffects.filter((e) => (e as { chance?: number }).chance === undefined) } : move;
    const hitTarget = (target: BattleCreature, powerScale: number, isSplash: boolean) => {
      if (this.invulnerableTo(user, target, move)) { this.fail(`${user.name}'s attack missed ${target.name}!`); return; }
      if (target !== user && target.side === user.side) {
        const av = this.fieldParts().find((p) => p.mods.alliesAvoid)?.mods.alliesAvoid;
        if (av) { this.msg(av.message.replaceAll("{name}", target.name)); return; }
      }
      this.pierceScale = 0;
      if (this.bossImmune(target, move) || this.protectedFrom(user, target, move) || this.priorityBlocked(user, target, move, type) || this.abilityImmune(target, move, type, user) || this.flagImmune(target, move)) return;
      if (this.pierceScale) { powerScale *= this.pierceScale; this.pierceScale = 0; }
      if (this.needsUnmet(user, target, move)) return;
      if (move.needsSharedType && !target.types.some((t) => user.types.includes(t))) { this.fail(`It doesn't affect ${target.name}...`); return; }
      if (move.carriesTarget?.immuneTypes?.some((t) => target.types.includes(t))) { this.fail(`It doesn't affect ${target.name}...`); return; }
      if (move.healsAllies && target.side === user.side && target !== user) {
        if (target.hp >= target.maxHp || this.hasVolatileWith(target, (d) => !!d.blocksHealing)) { this.fail(); return; }
        this.healMI(target, Math.floor(target.maxHp * move.healsAllies));
        this.msg(`${target.name}'s HP was restored.`);
        anyLanded = true;
        return;
      }
      const subbed = this.subBlocks(user, target, move);
      if (move.fixedDamage && !zPower) {
        const fd = move.fixedDamage;
        if ((ignoreTypeChart ? 1 : this.effectiveness(type, target, user, move)) === 0) { this.fail(`It doesn't affect ${target.name}...`); return; }
        if (fd.kind === "ohko") {
          if (this.fixedDamageFor(user, target, move) === null) { this.msg(`${target.name} is unaffected!`); return; }
          if (this.defHooks(user, target).sturdy) { this.msg(`[${this.abilityName(target)}] ${target.name} can't be knocked out in one hit!`); return; }
          const hit = user.hooks.noGuard || target.hooks.noGuard || this.rng.next() * 100 < 30 + user.ref.level - target.ref.level;
          if (!hit) { this.fail(`${user.name}'s attack missed ${target.name}!`); return; }
        } else if (!isSplash && !this.accuracyCheck(user, target, move.accuracy, move)) {
          this.fail(`${user.name}'s attack missed ${target.name}!`); this.missItem(user); return;
        }
        const amount = this.fixedDamageFor(user, target, move);
        if (amount === null || amount <= 0) { this.fail(); return; }
        if (fd.kind === "ohko" && !subbed) this.msg("It's a one-hit KO!");
        anyLanded = true;
        if (subbed) totalDealt += this.hitSubstitute(target, amount);
        else {
          totalDealt += this.applyDamage(target, amount, { source: user, category: move.category });
          this.afterDamagingHit(user, target, move, type, false);
          this.afterHitItems(user, target, move, 1, type);
          this.contactStatusFrom(user, target, move);
          this.takeHitType(user, target, type);
        }
        if (fd.kind === "userHp" && !user.fainted) this.applyDamage(user, user.hp, { indirect: true });
        if (!isSplash) this.applyEffects(user, move, subbed ? [] : [target], onceDone, totalDealt);
        return;
      }
      let variable = this.basePowerFor(user, target, move);
      for (const p of this.fieldParts()) { const fp = p.mods.fixedPower?.[move.id]; if (fp !== undefined) variable = fp; }
      // Accuracy (multi-hit with perHitAccuracy rolls per hit instead)
      const mh = zPower ? null : move.multiHit;
      if (!mh?.perHitAccuracy && !isSplash && !this.accuracyCheck(user, target, move.accuracy, move)) {
        const mr = this.fieldParts().find((p) => p.mods.missReflect)?.mods.missReflect;
        if (mr && !spread && move.category === "special" && !this.makesContact(user, move) && chance(this.rng, mr.chance / 100)) {
          this.msg(mr.message);
          if (mr.boost?.moveIds.includes(move.id)) { powerScale *= mr.boost.multiplier; if (mr.boost.message) this.msg(mr.boost.message); }
        } else { this.fail(`${user.name}'s attack missed ${target.name}!`); this.missItem(user); return; }
      }
      if (move.breaksScreens) {
        const side = this.sides[target.side];
        for (const id of move.breaksScreens) if (side.conditions.delete(id)) this.msg(`The ${this.data.sideConditions.get(id)?.name ?? id} protecting ${target.name}'s team shattered!`);
      }
      if (move.randomPower && this.rolledPower?.healPercent !== undefined) {
        if (target.hp >= target.maxHp) this.fail();
        else { this.healMI(target, Math.round(target.maxHp * this.rolledPower.healPercent)); this.msg(`${target.name} regained health!`); }
        return;
      }
      const fa = target !== user ? this.fieldParts().flatMap((p) => p.mods.typeAbsorb ?? []).find((a) => a.moveType === type && this.creatureOk(target, a)) : undefined;
      if (fa) {
        this.msg(fa.message ? fa.message.replaceAll("{name}", target.name) : `${target.name} had its HP restored.`);
        if (!this.hasVolatileWith(target, (d) => !!d.blocksHealing)) this.healMI(target, target.maxHp * fa.healPercent);
        return;
      }
      // onTryHit: elemental absorb + reflect
      const th = this.defHooks(user, target).onTryHit;
      if (th && th.absorbType === type) {
        const preview = this.computeDamage(user, target, move, { moveType: type, power: Math.floor((zPower ?? variable) * powerMult * powerScale), spread, crit: false, roll: 15, ignoreTypeChart }).damage;
        const abName = this.data.abilities.get(target.ability)?.name;
        this.msg(`[${abName}] ${target.name} absorbed the attack!`);
        const ri = th.cycle ? this.rollIndex(th.cycle, Math.max(th.cycleStats?.length ?? 0, th.cycleHeal?.length ?? 0, 1)) : -1;
        const heal = ri >= 0 && th.cycleHeal ? th.cycleHeal[ri % th.cycleHeal.length] : th.healPercent;
        const stats = ri >= 0 && th.cycleStats ? th.cycleStats[ri % th.cycleStats.length] : th.stats;
        if (heal) this.healMI(target, target.maxHp * frac(heal));
        if (stats && Object.keys(stats).length) this.boost(target, stats);
        if (th.volatile && !target.volatiles.has(th.volatile)) this.addVolatile(target, target, th.volatile);
        if (th.reflectPercent) {
          const refl = Math.floor(preview * frac(th.reflectPercent));
          if (refl > 0) { this.msg(`${user.name} was hit by the reflected energy!`); this.applyDamage(user, refl, { indirect: true }); }
        }
        return;
      }
      const party = move.partyHits ? this.sides[user.side].party.filter((m) => m === user || (!m.fainted && !m.status)) : [];
      const pb = user.hooks.parentalBond;
      const bond = !!pb && !mh && !move.partyHits && !spread && !zPower && !move.charge
        && !["noparentalbond", "charge", "futuremove"].some((f) => move.flags.includes(f));
      const hits = move.partyHits ? { count: party.length, perHit: false } : bond ? { count: 2, perHit: false } : this.rollHits(mh, user);
      let landed = 0;
      for (let i = 0; i < hits.count; i++) {
        if (target.fainted || (user.fainted && !selfKO)) break;
        if (hits.perHit && i > 0) {
          const hitNo = i + 1;
          if (hitNo > (mh!.min ?? 1)) { // hits 2..min land automatically once the first one connects
            const decaySteps = Math.max(0, hitNo - (mh!.accuracyDecayStartHit ?? 2) + 1);
            const steps = mh!.accuracyDecaySteps;
            const penalty = steps?.length
              ? (decaySteps > 0 ? steps[Math.min(decaySteps, steps.length) - 1] : 0)
              : (mh!.accuracyDecayPerHit ?? 0) * decaySteps;
            const acc = move.accuracy === null ? null : Math.max(0, move.accuracy - penalty);
            if (!this.accuracyCheck(user, target, acc, move)) break;
          }
        } else if (hits.perHit && i === 0 && !isSplash && !this.accuracyCheck(user, target, move.accuracy, move)) {
          this.fail(`${user.name}'s attack missed ${target.name}!`); break;
        }
        const basePower = move.partyHits && !zPower ? move.partyHits.base + Math.floor(party[i].species.baseStats.atk / move.partyHits.divisor)
          : (zPower ?? variable) + (mh?.powerRampPerHit ?? 0) * i;
        const power = Math.floor(basePower * powerMult * powerScale);
        const crit = this.rollCrit(move.critRate, user, target);
        if (crit) this.queueStageEvent("crit");
        const roll = this.fieldRoll(randInt(this.rng, 0, 15));
        this.veilNote = null;
        const shell = this.defHooks(user, target).resistAllAtFullHp;
        if (shell && !ignoreTypeChart && !this.shelled.has(target) && this.shellHolds(this.typeEffectiveness(type, target, user, move), target, user, move)) {
          this.shelled.add(target);
          if (typeof shell === "object") this.msg(shell.message.replaceAll("{name}", target.name));
        }
        const { damage, eff } = this.computeDamage(user, target, move, { moveType: type, power, spread, crit, roll, ignoreTypeChart, bondMultiplier: bond && i > 0 ? pb : undefined });
        const veilNote = this.veilNote as string | null;
        this.veilNote = null;
        // a damage calculation that used the field's cycling type moves it on
        if (this.cycleUsed) { this.fieldCycle++; this.cycleUsed = false; }
        if (eff === 0) { this.fail(`It doesn't affect ${target.name}...`); return; }
        if (!fieldMsgShown) { fieldMsgShown = true; this.fieldPowerMessages(user, target, move, type); }
        if (veilNote) this.msg(veilNote.replaceAll("{name}", target.name));
        if (!subbed && this.resistBerryApplies(target, type, eff)) {
          this.msg(`The ${this.data.getItem(target.item!).name} weakened the damage to ${target.name}!`);
          this.consumeItem(target);
        }
        if (crit) this.msg("A critical hit!");
        if (i === 0 && eff > 1) this.msg("It's super effective!");
        if (i === 0 && eff < 1) this.msg("It's not very effective...");
        if (subbed && target.substituteHp > 0) { totalDealt += this.hitSubstitute(target, damage); landed++; continue; }
        if (subbed) break; // the substitute already broke on an earlier hit
        const dealt = this.applyDamage(target, move.leavesOneHp ? Math.min(damage, target.hp - 1) : damage, { source: user, category: this.catOf(user, move) });
        if (target.status === "frz" && type === "Fire" && !target.fainted) { target.status = null; this.msg(`${target.name} thawed out!`); }
        totalDealt += dealt;
        landed++;
        this.afterDamagingHit(user, target, move, type, crit);
        this.afterHitItems(user, target, move, eff, type);
        this.contactStatusFrom(user, target, move);
        if (perHitMove && !isSplash && !target.fainted) this.applyEffects(user, perHitMove, [target], new Set(), totalDealt);
      }
      if (hits.count > 1 || hits.perHit) this.msg(`Hit ${landed} time(s)!`);
      if (landed > 0) anyLanded = true;
      if (landed > 0 && !subbed) this.takeHitType(user, target, type);
      if (landed > 0 && move.damagesTargetAllies) for (const pal of this.ownSide(target).active) {
        if (!pal || pal === target || pal === user || pal.fainted) continue;
        this.msg(`The bursting flame hit ${pal.name}!`);
        this.applyDamage(pal, Math.max(1, Math.floor(pal.maxHp * move.damagesTargetAllies)), { indirect: true });
      }
      if (landed > 0 && move.scattersMoney) { if (user.side === 0) this.moneyScattered += move.scattersMoney * user.ref.level; this.msg("Coins were scattered everywhere!"); }
      if (landed > 0 && move.removesTargetItem && !subbed && !user.fainted && !target.fainted && this.itemRemovable(target) && !target.hooks.stickyHold) {
        this.msg(`${user.name} knocked off ${target.name}'s ${this.data.getItem(target.item!).name}!`);
        target.item = null;
      }
      if (landed > 0 && target.fainted) { anyKo = true; this.moveKoed = true; }
      if (landed > 0 && move.koStats && target.fainted && !user.fainted) this.boost(user, move.koStats);
      if (landed > 0 && move.flingsItem && !subbed && !target.fainted && user.item) {
        const it = this.data.items.get(user.item), fl = it?.fling;
        if (it?.held?.berry) { this.msg(`${target.name} ate the flung ${it.name}!`); this.applyBerry(target, it.id); }
        if (it?.held?.restoresLoweredStats && Object.values(target.boosts).some((x) => x < 0)) {
          this.msg(`${target.name} returned its lowered stats to normal using the flung ${it.name}!`);
          for (const k of Object.keys(target.boosts) as BoostKey[]) if (target.boosts[k] < 0) target.boosts[k] = 0;
        }
        for (const v of it?.held?.curesVolatiles ?? []) if (target.volatiles.has(v)) this.endVolatile(target, v);
        if (fl?.status && !target.status && !this.statusImmune(target, fl.status, user)) this.inflictStatus(target, fl.status, user);
        if (fl?.volatile) this.addVolatile(user, target, fl.volatile);
      }
      if (landed > 0 && !subbed && !target.fainted && target.status && move.curesTargetStatus?.includes(target.status) && !user.hooks.suppressSecondaries) {
        this.msg(target.status === "slp" ? `${target.name} woke up!` : `${target.name} was cured of its status!`);
        target.status = null;
      }
      if (landed > 0 && move.stealsTargetItem && !subbed && !user.fainted && !target.fainted && !user.item) this.stealItem(user, target);
      const takeable = landed > 0 && !subbed && !user.fainted && !target.fainted && this.itemRemovable(target) && !target.hooks.stickyHold;
      const tHeld = takeable ? this.heldOf(target) : undefined;
      if (tHeld?.berry && move.eatsTargetBerry) {
        const id = target.item!;
        this.msg(`${user.name} stole and ate ${target.name}'s ${this.data.getItem(id).name}!`);
        target.item = null;
        user.ateBerry = true;
        this.applyBerry(user, id);
      } else if (tHeld && move.burnsTargetItem && ((tHeld.berry && move.burnsTargetItem.berries) || (tHeld.typeGem && move.burnsTargetItem.gems))) {
        this.msg(`${target.name}'s ${this.data.getItem(target.item!).name} was burned up!`);
        target.item = null;
      }
      if (landed > 0 && !isSplash) this.applyEffects(user, restMove, subbed ? [] : [target], onceDone, totalDealt);
    };

    for (const t of targets) hitTarget(t, 1, false);
    this.payHp(user, move);
    if (anyLanded && move.commandedStats && user.commandedBy && !user.fainted) this.boost(user, move.commandedStats);
    const ac = this.activeCombo;
    if (anyLanded && ac?.user === user) {
      const side = ac.side === "user" ? this.ownSide(user) : this.foeSide(user), def = this.data.sideConditions.get(ac.condition);
      if (def && !side.conditions.has(ac.condition)) {
        side.conditions.set(ac.condition, def.defaultTurns);
        const who = side.active.find((x) => x && !x.fainted)?.name ?? "the";
        this.msg((def.startMessage ?? "{cond} surrounds {name}'s team!").replace(/\{name\}/g, who).replace(/\{cond\}/g, def.name));
      }
    }

    // Doubles splash: single-target hits also strike the target's ally at reduced power
    const splash = user.hooks.onModifyDamage?.doublesSplash;
    if (splash && this.format === "doubles" && (move.target === "normal" || move.target === "any") && targets[0]) {
      const partner = this.ownSide(targets[0]).active.find((x) => x && x !== targets[0] && !x.fainted && x !== user);
      if (partner) { this.msg(`The blast splashed onto ${partner.name}!`); hitTarget(partner, splash.powerMultiplier, true); }
    }

    if (user.terastallized === "Stellar" && anyLanded && !user.species.tera?.unlimitedStellar) user.stellarBoosted.add(type);
    if (anyLanded) this.fieldTrigger.used = true;
    if (move.consecutivePower) user.moveStreak = anyLanded ? { id: move.id, n: streakBefore + 1 } : null;
    if (move.stockpilePower) this.releaseStockpile(user);
    if ((move.flingsItem || move.naturalGift) && user.item) { user.lastConsumed = user.item; user.itemUsedTurn = this.turn; user.item = null; }
    this.moveLanded = anyLanded;
    if (move.usesUpType && anyLanded && !user.fainted) {
      if (!user.terastallized) { // a Terastallized creature's types can't change
        const left = user.ownTypes.filter((t) => t !== type);
        if (move.usesUpType.untilTurnEnd && !user.typeRestore) user.typeRestore = { types: user.typeOverride ? [...user.typeOverride] : null, added: user.addedType };
        user.setTypes(left.length ? left : ["???"]);
      }
      this.msg(move.usesUpType.message.replace(/\{name\}/g, user.name));
    }
    if (move.userFaints === "ifHit" && anyLanded) this.faintSelf(user);
    // a miss, an immunity or a Protect: the user crashes down
    if (move.crashOnMiss && !anyLanded && !user.fainted && !move.crashExemptAbilities?.includes(user.ability) && !(move.crashSparedByProtect && this.protectStopped)) {
      this.msg(move.crashMessage ? move.crashMessage.replaceAll("{name}", user.name) : `${user.name} kept going and crashed!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * move.crashOnMiss * (move.crashMultiplierFor?.[user.ability] ?? 1))), { indirect: true });
    }
    const dd = user.hooks.drainsDamage;
    if (dd && totalDealt > 0 && !user.fainted && user.hp < user.maxHp) {
      this.heal(user, Math.max(1, Math.round(totalDealt * dd.fraction)));
      if (dd.message) this.msg(dd.message.replaceAll("{name}", user.name));
    }
    if (move.recharge && totalDealt > 0 && !user.fainted && !(anyKo && this.fieldParts().some((p) => p.mods.noRechargeOnKo))) user.volatiles.set("recharge", -1);
    const lt = move.lockTurns;
    if (lt && !user.fainted) {
      const say = (m?: string) => { if (m) this.msg(m.replace(/\{name\}/g, user.name)); };
      if (lt.runsOn) {
        if (anyLanded && !continuing) { user.locked = { moveId: move.id, kind: "rampage", turns: lt.turns, target: a.target, hits: 1 }; say(lt.startMessage); }
      } else if (!anyLanded) user.locked = null;
      else if (!continuing) {
        if (lt.turns > 1) user.locked = { moveId: move.id, kind: "rampage", turns: lt.turns - 1, target: a.target, hits: 1 };
        say(lt.startMessage);
      } else if (user.locked) {
        user.locked.hits = (user.locked.hits ?? 1) + 1;
        if (--user.locked.turns <= 0) { user.locked = null; say(lt.endMessage); } else say(lt.continueMessage);
      }
      if (lt.blocksSleep && user.locked) this.wakeForUproar();
    }
    if (move.rampage && !user.fainted) {
      // a miss or a blocked hit ends the rampage without confusion, except on its last turn
      if (!anyLanded && !(continuing && user.locked && user.locked.turns <= 1)) user.locked = null;
      else {
        let left = 0;
        if (!continuing) left = (move.rampageTurns ?? randInt(this.rng, 2, 3)) - 1;
        else if (user.locked) left = user.locked.turns - 1;
        if (left > 0) user.locked = { moveId: move.id, kind: "rampage", turns: left, target: a.target };
        else if (!continuing || user.locked) {
          user.locked = null; // worn out: confused (the volatile's own message says so)
          if (!move.rampageNoConfusion && !user.volatiles.has("confusion")) this.addVolatile(user, user, "confusion");
        }
      }
    }

    // Held item recoil (life-orb style)
    const held = this.heldOf(user);
    if (held?.recoilPercent && totalDealt > 0 && !user.fainted) {
      this.applyDamage(user, Math.floor(user.maxHp * held.recoilPercent), { indirect: true });
    }
    const hd = this.heldOf(user)?.healOnDamagePercent;
    if (hd && totalDealt > 0 && !user.fainted && user.hp < user.maxHp) {
      this.healMI(user, Math.max(1, Math.floor(totalDealt * hd)));
      this.msg(`${user.name} restored a little HP using its ${this.data.getItem(user.item!).name}!`);
    }
    if (anyLanded) this.afterMoveItem(user, move);
    if (this.pendingEjects.some((p) => p.by === user)) this.selfSwitch = null;
    this.finishSelfSwitch(user, a, move);
  }

  rollHits(mh: MoveDef["multiHit"] | null | undefined, user?: BattleCreature): { count: number; perHit: boolean } {
    if (!mh) return { count: 1, perHit: false };
    if (mh.perHitAccuracy) return { count: mh.max ?? mh.hits ?? 1, perHit: true };
    if (mh.hits) return { count: mh.hits, perHit: false };
    const lo = mh.min ?? 2, hi = mh.max ?? 5;
    if (user?.hooks.multiHitMax) return { count: hi, perHit: false };
    if (user && lo === 2 && hi === 5 && this.heldOf(user)?.loadedDice) return { count: randInt(this.rng, 4, 5), perHit: false };
    if (lo === 2 && hi === 5) { // 2 and 3 hits 35% each, 4 and 5 hits 15% each
      const r = this.rng.next();
      return { count: r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5, perHit: false };
    }
    return { count: randInt(this.rng, lo, hi), perHit: false };
  }

  rollCrit(baseStage: number, user?: BattleCreature, target?: BattleCreature): boolean {
    if (target && this.defHooks(user, target).critImmune) return false;
    if (target && [...this.sides[target.side].conditions.keys()].some((id) => this.data.sideConditions.get(id)?.blocksCrits)) return false;
    if (target && this.defHooks(user, target).takesCrits) return true;
    if (user?.hooks.quickDrawCrit && user.quickDrawTurn === this.turn) return true;
    let stage = baseStage + (user?.hooks.critStage ?? 0) + (user ? this.heldOf(user)?.critStage ?? 0 : 0);
    for (const [v] of user?.volatiles ?? []) {
      const vd = this.data.volatiles.get(v), it = vd?.critStageIfTypes;
      stage += it && user!.critTyped.has(v) ? it.stage : vd?.critStage ?? 0;
    }
    if (target && user) {
      let best = 0;
      for (const t of user.hooks.critStageByTargetHp ?? []) if (target.hp < target.maxHp * t.below) best = Math.max(best, t.stage);
      stage += best;
    }
    if (target) {
      stage += this.defHooks(user, target).critStageAgainst ?? 0;
      for (const p of this.fieldParts()) { const ca = p.mods.critStageAgainstLastMove; if (ca && target.lastMoveId && ca.moves.includes(target.lastMoveId)) stage += ca.stage; }
      if (user) for (const p of this.fieldParts())
        if (p.mods.critStageIfFaster && this.stat(user, "spe", "all") > this.stat(target, "spe", "all")) stage += p.mods.critStageIfFaster;
      if (user && this.fieldParts().some((p) => p.mods.critStageFromAccEva))
        stage += Math.max(0, user.boosts.acc) + Math.max(0, user.boosts.eva) + Math.max(0, -target.boosts.acc) + Math.max(0, -target.boosts.eva);
    }
    if (target?.status && user?.hooks.alwaysCritAgainst?.includes(target.status)) stage = 3;
    const ac = user?.hooks.alwaysCrit;
    if (ac && (ac === true || this.condOk(user!, ac))) stage = 3;
    const p = stage <= 0 ? 1 / 24 : stage === 1 ? 1 / 8 : stage === 2 ? 1 / 2 : 1;
    return chance(this.rng, p);
  }

  accuracyCheck(user: BattleCreature, target: BattleCreature, accuracy: number | null, move?: MoveDef): boolean {
    const wa = move?.weatherAccuracy, w = this.activeWeather?.id;
    if (wa && w && w in wa) accuracy = wa[w];
    if (accuracy === null) return true;
    if (move && this.hasVolatileWith(target, (d) => !!d.vulnerableToFlag?.sureHit && move.flags.includes(d.vulnerableToFlag.flag))) return true;
    if (this.hasVolatileWith(target, (d) => !!d.sureHitAgainst)) return true;
    if (user.hooks.noGuard || target.hooks.noGuard || user.hooks.sureHit) return true;
    if (move?.sureHitForTypes?.some((t) => user.types.includes(t))) return true;
    let eva = move?.ignoresTargetBoosts ? 0 : target.boosts.eva;
    if (eva > 0 && (this.hasVolatileWith(target, (d) => !!d.ignoresEvasion) || user.hooks.ignoresEvasion)) eva = 0;
    const iae = user.hooks.ignoresAccEvaStages;
    const flat = !!iae && !iae.unlessTargetAbilities?.includes(target.ability);
    if (flat) eva = 0;
    let acc = accuracy * this.accStageMult(Math.max(-6, Math.min(6, (flat ? 0 : user.boosts.acc) - eva)));
    acc *= this.heldOf(user)?.accuracyMultiplier ?? 1;
    for (const [v] of [...user.volatiles]) {
      const nm = this.data.volatiles.get(v)?.nextAccuracyMultiplier;
      if (nm) { acc *= nm; user.volatiles.delete(v); user.volatileSource.delete(v); }
    }
    const zl = this.heldOf(user)?.accuracyIfMovingLast;
    if (zl && target !== user && target.movedThisTurn) acc *= zl;
    acc *= this.heldOf(target)?.evasionMultiplier ?? 1;
    for (const id of this.activePseudo()) acc *= this.data.pseudo.get(id)?.accuracyMultiplier ?? 1;
    acc *= this.fieldMods().accuracyMultiplier;
    if (move) for (const a of user.hooks.accuracy ?? []) if (this.moveMatches(a, move, move.type)) acc *= a.multiplier;
    const wsk = this.defHooks(user, target).statusMoveAccuracy;
    if (move?.category === "status" && wsk !== undefined && target !== user) acc = Math.min(acc, wsk);
    for (const e of this.defHooks(user, target).evasion ?? []) if (this.condOk(target, e)) acc *= e.multiplier;
    return this.rng.next() * 100 < Math.floor(acc);
  }

  // ------------------------------------------------------------------ data-defined volatiles
  fmtVolatile(text: string, c: BattleCreature, def: VolatileDef) {
    return text.replace(/\{name\}/g, c.name).replace(/\{volatile\}/g, def.name);
  }
  hasVolatileWith(c: BattleCreature, test: (d: VolatileDef) => boolean): boolean {
    for (const [v] of c.volatiles) { const d = this.data.volatiles.get(v); if (d && test(d)) return true; }
    return false;
  }
  /** Rolls whether another guard in a row works, and counts it. */
  guardHolds(c: BattleCreature): boolean {
    const ok = c.protectStreak <= 0 || chance(this.rng, Math.pow(1 / 3, Math.min(6, c.protectStreak)));
    if (ok) this.countGuard(c); else c.protectStreak = 0;
    return ok;
  }
  private countGuard(c: BattleCreature) { c.protectStreak++; c.guardTurn = this.turn; }
  /** True for a volatile that guards the user this turn (Protect, Endure): they share the repeat penalty. */
  isGuard(v: string) { const d = this.data.volatiles.get(VOLATILE_ALIASES[v] ?? v); return !!(d?.protect || d?.endure); }

  endVolatile(c: BattleCreature, v: string) {
    const def = this.data.volatiles.get(v);
    c.volatiles.delete(v);
    c.volatileSource.delete(v);
    if (def?.disablesLastMove) c.disabledMove = null;
    if (def?.locksLastMove) c.encoreMove = null;
    if (def?.substitute) c.substituteHp = 0;
    const end = def ? def.endMessage : undefined;
    if (end === undefined) this.msg(`${c.name}'s ${def?.name ?? v} wore off.`);
    else if (end) this.msg(this.fmtVolatile(end, c, def!));
    if (def?.onEndStatus && !c.fainted && !c.status && !this.statusImmune(c, def.onEndStatus)) this.inflictStatus(c, def.onEndStatus);
    if (def?.faintOnEnd && !c.fainted) this.applyDamage(c, c.hp, {});
  }

  /** End-of-turn damage and healing from all of a creature's volatiles (Leech Seed, binding, Ingrain), without counting them down. */
  volatileResiduals(c: BattleCreature) { for (const v of [...c.volatiles.keys()]) this.volatileResidual(c, v); }
  /** A volatile's turn at the end of the turn: it counts down and may end; if not, it does what it does every turn. */
  /** One volatile's turn end; true if it only ran out. */
  private volatileTurnEnd(c: BattleCreature, v: string): boolean {
    const n = c.volatiles.get(v), def = this.data.volatiles.get(v);
    if (n === undefined) return true;
    if (v === "flinch") { c.volatiles.delete(v); return true; }
    if (n > 0 && !def?.countOnMove) {
      if (def?.countdownMessage) this.msg(this.fmtVolatile(def.countdownMessage, c, def).replace(/\{n\}/g, String(n - 1)));
      if (n <= 1) { this.endVolatile(c, v); return true; }
      c.volatiles.set(v, n - 1);
    }
    this.volatileResidual(c, v);
    return false;
  }
  private volatileResidual(c: BattleCreature, v: string) {
    const def = this.data.volatiles.get(v);
    if (!def || c.fainted) return;
    const src = c.volatileSource.get(v);
    if (def.endsWhenSourceLeaves && (!src || src.c.fainted || !src.c.isActive)) { c.volatiles.delete(v); c.volatileSource.delete(v); return; }
    if (def.needsStatus && c.status !== def.needsStatus && !this.statusWaived(v)) { c.volatiles.delete(v); c.volatileSource.delete(v); return; }
    let r = def.residual;
    for (const p of this.fieldParts()) {
      const o = p.mods.volatileResiduals?.[v];
      if (o && !o.exceptTypes?.some((t) => c.types.includes(t)) && (!o.moves || (src?.move !== undefined && o.moves.includes(src.move)))) {
        const { moves: _m, exceptTypes: _e, ...rest } = o;
        r = { ...(r ?? {}), ...rest } as typeof r;
      }
    }
    const rstats = (r as { stats?: Partial<Record<BoostKey, number>> } | undefined)?.stats ?? def.residualStats;
    if (rstats) this.boost(c, rstats, src && src.c !== c ? src.c : undefined);
    if (!r || c.fainted) return;
    const rsd = (r as { randomStatDrop?: number }).randomStatDrop;
    if (rsd) {
      const open = (["atk", "def", "spa", "spd", "spe", "acc", "eva"] as BoostKey[]).filter((k) => c.boosts[k] > -6);
      if (open.length) this.boost(c, { [open[randInt(this.rng, 0, open.length - 1)]]: -rsd }, src && src.c !== c ? src.c : undefined);
      if (c.fainted) return;
    }
    if (r.damagePercent) {
      if (r.message) this.msg(this.fmtVolatile(r.message, c, def));
      let pct = (src && src.c !== c ? this.heldOf(src.c)?.volatileDamage?.[v] : undefined) ?? r.damagePercent;
      if (r.typeMultiplier?.types.some((t) => c.types.includes(t))) pct *= r.typeMultiplier.multiplier;
      const dealt = this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * pct)), { indirect: true });
      const healer = r.drainToSource && src ? this.sides[src.side].active[src.slot] : null;
      if (healer && !healer.fainted && dealt > 0) {
        if (c.hooks.drainHurts) { this.msg(`${healer.name} sucked up the liquid ooze!`); this.applyDamage(healer, Math.floor(dealt * this.oozeMultiplier(c)), { indirect: true }); }
        else this.healMI(healer, Math.round(dealt * (r.drainHealMultiplier ?? 1) * (r.rootBoosted ? this.heldOf(healer)?.drainMultiplier ?? 1 : 1)));
      }
    }
    if (r.healPercent && c.hp < c.maxHp) {
      const rm = r.rootBoosted ? this.heldOf(c)?.drainMultiplier ?? 1 : 1;
      this.healMI(c, rm === 1 ? c.maxHp * r.healPercent : Math.round(Math.floor(c.maxHp * r.healPercent) * rm));
      if (r.message) this.msg(this.fmtVolatile(r.message, c, def));
    }
  }

  /** The target is behind Protect (or similar) and this move is stopped by it. */
  protectedFrom(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    if (move.breaksProtect && target !== user) {
      let broke = false;
      for (const [v] of [...target.volatiles]) if (this.data.volatiles.get(v)?.protect) { target.volatiles.delete(v); target.volatileSource.delete(v); broke = true; }
      if (broke) this.msg((move.breaksProtect.message ?? "It broke through {name}'s protection!").replaceAll("{name}", target.name));
      return false;
    }
    if (target === user || !move.flags.includes("protect")) return false;
    if (user.side !== target.side) for (const [id] of this.sides[target.side].conditions) {
      const g = this.data.sideConditions.get(id)?.guards;
      if (!g) continue;
      if ((g.priority && move.priority > 0) || (g.spread && (move.target === "allAdjacentFoes" || move.target === "allAdjacent")) || (g.status && move.category === "status") || (g.damaging && move.category !== "status")) {
        this.msg(`${this.data.sideConditions.get(id)!.name} protected ${target.name}!`);
        return true;
      }
    }
    if (user.hooks.contactIgnoresProtect && move.flags.includes("contact")) return false;
    for (const [v] of target.volatiles) {
      const p = this.data.volatiles.get(v)?.protect;
      if (!p || (p.damagingOnly && move.category === "status")) continue;
      this.protectStopped = true;
      if (move.piercesProtect && move.category !== "status") {
        this.protectStopped = false;
        this.msg(`${target.name} couldn't fully protect itself and got hurt!`);
        this.pierceScale = move.piercesProtect;
        return false;
      }
      this.msg(`${target.name} protected itself!`);
      const k = p.contact;
      if (k && this.makesContact(user, move) && !user.fainted) {
        if (k.damagePercent) this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * k.damagePercent)), { indirect: true });
        if (k.status && !user.fainted && !user.status && !this.statusImmune(user, k.status, target)) this.inflictStatus(user, k.status, target);
        if (k.stats && !user.fainted) this.boost(user, k.stats, target);
      }
      return true;
    }
    return false;
  }

  /** A substitute takes this move instead of the target (sound moves and bypasssub moves go through). */
  subBlocks(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    return target !== user && target.substituteHp > 0 && !move.flags.includes("sound") && !move.flags.includes("bypasssub") && !user.hooks.infiltrator;
  }
  hitSubstitute(target: BattleCreature, damage: number): number {
    const dealt = Math.min(target.substituteHp, Math.max(0, Math.floor(damage)));
    target.substituteHp -= dealt;
    this.msg(`The substitute took damage for ${target.name}!`);
    if (target.substituteHp <= 0) {
      for (const [v] of [...target.volatiles]) if (this.data.volatiles.get(v)?.substitute) { target.volatiles.delete(v); target.volatileSource.delete(v); }
      target.substituteHp = 0;
      this.msg(`${target.name}'s substitute faded!`);
    }
    return dealt;
  }

  /** setRandomType / randomTypeEachTurn: a random type from the type chart. */
  setRandomType(c: BattleCreature, tagged = true) {
    const pool = this.data.typechart.types;
    if (c.terastallized || c.fainted || !pool.length) { if (!tagged) this.fail(); return; }
    const t = pool[randInt(this.rng, 0, pool.length - 1)];
    c.setTypes([t]);
    this.msg(`${tagged ? `[${this.abilityName(c)}] ` : ""}${c.name} became the ${t} type!`);
  }
  /** fixedAltMode: puts the holder in its second mode and form. */
  holdAltMode(c: BattleCreature) {
    if (c.fainted || c.terastallized) return;
    c.altMode = true;
    const mf = c.hooks.altModeForm ? c.resolveForm(c.hooks.altModeForm) : null;
    if (mf && mf !== c.formId && !c.megaEvolved) c.changeForm(mf, false);
  }
  /** An ability's onBounce stat changes, after it bounced a move back. */
  bounceBoost(c: BattleCreature) {
    const ob = c.hooks.onBounce;
    if (!ob || this.hasVolatileWith(c, (d) => !!d.reflectsStatusMoves)) return;
    if (ob.message) this.msg(ob.message.replaceAll("{name}", c.name));
    this.boost(c, ob.stats);
  }
  /** A random turn count from the field's randomTurns, for weather ("weather"), an overlay ("overlay") or a pseudo-weather id. */
  randomTurns(kind: string): number | undefined {
    const rt = this.fieldParts().find((p) => p.mods.randomTurns)?.mods.randomTurns;
    if (!rt) return undefined;
    const on = kind === "weather" ? rt.weather : kind === "overlay" ? rt.overlays : rt.pseudo?.includes(kind);
    return on ? randInt(this.rng, rt.min, rt.max) : undefined;
  }
  /** A field's random status can't reach this target. */
  randomStatusBlocked(r: RandomStatusRules, user: BattleCreature, t: BattleCreature): boolean {
    if (r.immuneTypes?.some((ty) => t.types.includes(ty)) && !r.immuneTypesIgnoredBy?.includes(user.ability)) return true;
    if (r.immuneAbilities?.includes(this.defHooks(user, t) === t.hooks ? t.ability : "")) return true;
    if (t.item && r.immuneItems?.includes(t.item)) return true;
    return false;
  }
  /** The field's swallowsHazards entry for this hazard, if a field part has one. */
  swallowedHazard(hz: Id) {
    for (const p of this.fieldParts()) { const sw = p.mods.swallowsHazards?.[hz]; if (sw) return sw; }
    return undefined;
  }
  /** End of turn: each swallowed hazard acts once on the creatures of its side, then is gone. */
  burstSwallowedHazards(order: BattleCreature[]) {
    for (const side of this.sides) for (const [hz, layers] of [...side.hazards]) {
      const sw = this.swallowedHazard(hz);
      if (!sw) continue;
      side.hazards.delete(hz);
      if (sw.burstMessage) this.msg(sw.burstMessage);
      const rule = sw.byLayer[Math.min(layers, sw.byLayer.length) - 1];
      if (rule) this.applyFieldRule(rule, this.terrain ? this.data.terrains.get(this.terrain.id)?.name ?? "field" : "field", order.filter((c) => c.side === this.sides.indexOf(side)));
    }
  }
  /** heal() for healing that comes from a move or a held item: a field can scale it. */
  healMI(c: BattleCreature, amount: number) {
    let m = 1;
    for (const p of this.fieldParts()) m *= p.mods.moveItemHealMultiplier ?? 1;
    this.heal(c, m === 1 ? amount : amount * m);
  }
  /** Set by protectedFrom when a piercesProtect move goes through a protection: the hit's power scale. */
  pierceScale = 0;
  /** A Protect-style move stopped the current move on some target (spares a Mirror Arena crash). */
  protectStopped = false;
  /** The type a "random" field sub-type rolled for the move being used. */
  rolledSubType: string | null = null;
  /** The type a randomType move rolled for its current use. */
  rolledMoveType: { id: Id; type: string } | null = null;
  /** Set when the move being used knocks out a target; a petrified user then isn't drained. */
  moveKoed = false;
  /** After a petrified creature's move: it loses 1/8 of max HP and the first active foe gets that much back. */
  petrifyDrain(c: BattleCreature) {
    if (c.status !== "ptr" || c.fainted || this.moveKoed || c.hooks.magicGuard) return;
    if (this.fieldParts().some((p) => p.mods.petrifyDrainExempt && this.creatureOk(c, p.mods.petrifyDrainExempt))) return;
    const amt = Math.max(1, Math.floor(c.maxHp / 8));
    this.msg(`${c.name}'s petrification drained its HP!`);
    this.applyDamage(c, amt, { indirect: true });
    const foe = this.foeSide(c).active.find((f): f is BattleCreature => !!f && !f.fainted);
    if (!foe || foe.hp >= foe.maxHp) return;
    let mult = this.heldOf(foe)?.drainMultiplier ?? 1;
    for (const p of this.fieldParts()) mult *= p.mods.petrifyHealMultiplier ?? 1;
    this.heal(foe, mult === 1 ? amt : Math.round(amt * mult));
  }

  /** A field lets this volatile stay without its needsStatus (waivesStatusFor). */
  statusWaived(v: Id): boolean {
    return this.fieldParts().some((p) => !!p.mods.waivesStatusFor?.includes(v));
  }

  /** Trapping volatiles keep a creature in; Ghost types get out unless a trapsFoes ability catches ghosts. */
  canSwitchOut(c: BattleCreature): boolean {
    if (this.heldOf(c)?.ignoresTrapping) return true;
    const ghost = c.types.includes("Ghost");
    if (!ghost) {
      if ([...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.preventsSwitching)) return false;
      if (c.volatiles.has("trapped") || this.hasVolatileWith(c, (d) => !!d.trapsHolder) || c.carriedBy || c.commanding || c.commandedBy) return false;
    }
    return !this.foeSide(c).active.some((f) => {
      const tf = f && !f.fainted ? f.hooks.trapsFoes : undefined;
      return !!tf && (!ghost || !!tf.ghosts) && (!tf.status || c.status === tf.status) && (!tf.types || tf.types.some((t) => c.types.includes(t)))
        && (!tf.groundedOnly || this.isGrounded(c)) && (!tf.exceptAbility || c.ability !== tf.exceptAbility);
    });
  }

  /** Weight in kg; a custom form without one uses its base dex species. */
  weightOf(c: BattleCreature): number {
    const sp = c.species;
    let m = (c.hooks.weightMultiplier ?? 1) * (this.heldOf(c)?.weightMultiplier ?? 1);
    for (const [v] of c.volatiles) m *= this.data.volatiles.get(v)?.weightMultiplier ?? 1;
    for (const p of this.fieldParts()) m *= p.mods.weightMultiplier ?? 1;
    if (sp.weightKg) return sp.weightKg * m;
    const base = sp.baseDexId != null ? this.data.species.get(String(sp.baseDexId)) : undefined;
    return (base?.weightKg ?? 1) * m;
  }

  /** Base power for this hit: the variablePower rule or listed power, then powerPerBoost and powerBoost. */
  basePowerFor(user: BattleCreature, target: BattleCreature, move: MoveDef): number {
    let p = this.variableBase(user, target, move);
    if (move.combo && this.activeCombo?.user === user) p = this.activeCombo.power;
    if (move.powerPerBoost) p += move.powerPerBoost * Object.values(user.boosts).reduce((n, v) => n + Math.max(0, v), 0);
    if (move.stockpilePower) p = move.stockpilePower * user.stockpile;
    if (this.calledBoost) p *= this.calledBoost;
    if (move.chainsWithAllies && this.chained.has(user)) p *= 2;
    if (move.powerChance) p *= this.chanceBoost;
    if (move.powerIfPrecededBy && this.precedingMove?.turn === this.turn && move.powerIfPrecededBy.moves.includes(this.precedingMove.id)) p *= move.powerIfPrecededBy.multiplier;
    if (move.hitsSwitchingTarget && this.pursued === target) p *= 2;
    if (move.flingsItem) p = this.usableItem(user)?.fling?.power ?? p;
    if (move.naturalGift) p = this.usableItem(user)?.naturalGift?.power ?? p;
    for (const v of target.volatiles.keys()) {
      const vf = this.data.volatiles.get(v)?.vulnerableToFlag;
      if (vf?.powerMultiplier && move.flags.includes(vf.flag)) p *= vf.powerMultiplier;
    }
    const lt = move.lockTurns;
    if (lt?.doublesEachTurn) {
      p *= 2 ** (user.locked?.moveId === move.id ? user.locked.hits ?? 0 : 0);
      if (lt.doubledByVolatile && user.volatiles.has(lt.doubledByVolatile)) p *= 2;
    }
    if (move.randomPower && this.rolledPower?.power !== undefined) p = this.rolledPower.power;
    if (move.powerPerFaintedAlly) p += move.powerPerFaintedAlly * this.sides[user.side].party.filter((m) => m.fainted).length;
    if (move.powerPerTimesHit) p = Math.min(move.powerPerTimesHit.max, p + move.powerPerTimesHit.step * user.timesHit);
    const cp = move.consecutivePower;
    if (cp) p = Math.min(cp.max, p * cp.multiplier ** (user.moveStreak?.id === move.id ? user.moveStreak.n : 0));
    if (move.fieldStreakPower) { const st = this.moveTurnStreaks.get(move.id); if (st && st.turn === this.turn) p *= st.n; }
    for (const pb of move.powerBoost ?? []) {
      const st = (c: BattleCreature) => !!c.status && (!pb.statuses || pb.statuses.includes(c.status));
      const ok = pb.when === "targetStatus" ? st(target) : pb.when === "userStatus" ? st(user)
        : pb.when === "targetBelowHalf" ? target.hp * 2 <= target.maxHp : pb.when === "userNoItem" ? !user.item
        : pb.when === "targetHasItem" ? this.itemRemovable(target)
        : pb.when === "userHitByTarget" ? user.hitBy.has(target) : pb.when === "targetMoved" ? target.movedThisTurn
        : pb.when === "targetNotMoved" ? !target.movedThisTurn : pb.when === "targetDamaged" ? target.damagedThisTurn
        : pb.when === "targetInvulnerable" ? target.locked?.kind === "charge" && !!target.locked.invulnerable && (!pb.tags || pb.tags.includes(target.locked.invulnerable))
        : pb.when === "weather" ? !!this.activeWeather && (!pb.weathers || pb.weathers.includes(this.activeWeather.id))
        : pb.when === "allyFaintedLastTurn" ? this.sides[user.side].lastFaintTurn >= 0 && this.sides[user.side].lastFaintTurn === this.turn - 1
        : pb.when === "userLoweredThisTurn" ? user.loweredTurn === this.turn
        : pb.when === "userFailedLastTurn" ? user.failedTurn >= 0 && user.failedTurn === this.turn - 1
        : pb.when === "canSteal" ? !user.item && this.itemRemovable(target) && !target.hooks.stickyHold
        : pb.when === "terrain" ? this.terrainUp(pb.terrains ?? []) && (!pb.grounded || this.isGrounded(pb.grounded === "user" ? user : target))
        : pb.when === "superEffective" ? this.effectiveness(this.resolveMoveType(user, move).type, target, user, move) > 1 : false;
      if (ok) p = modify(p, pb.multiplier);
    }
    return p;
  }

  /** The held item can be knocked away (not a Mega Stone or Z-Crystal). */
  /** taker takes from's item (Pickpocket, Magician); Sticky Hold and unremovable items stop it. */
  stealItem(taker: BattleCreature, from: BattleCreature) {
    if (taker.item || !this.itemRemovable(from) || from.hooks.stickyHold) return;
    taker.item = from.item;
    from.item = null;
    this.msg(`${taker.name} stole ${from.name}'s ${this.data.items.get(taker.item!)?.name ?? taker.item}!`);
  }
  /** The holder's item definition unless something switches items off (Klutz, Embargo, Magic Room). */
  usableItem(c: BattleCreature): ItemDef | undefined {
    if (!c.item || c.hooks.klutz || this.hasVolatileWith(c, (d) => !!d.suppressesItem)) return undefined;
    if (this.pseudo.size && [...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.suppressesItems)) return undefined;
    return this.data.items.get(c.item);
  }
  itemRemovable(c: BattleCreature): boolean {
    if (!c.item) return false;
    const it = this.data.items.get(c.item);
    // an item tied to its holder's species (a Plate on its Multitype user) stays put
    return !!it && !it.megaStone && !it.zCrystal && !this.heldOf(c)?.species;
  }

  variableBase(user: BattleCreature, target: BattleCreature, move: MoveDef): number {
    const vp = move.variablePower;
    if (!vp) return move.power;
    switch (vp.kind) {
      case "targetWeight": {
        const w = this.weightOf(target);
        return w < 10 ? 20 : w < 25 ? 40 : w < 50 ? 60 : w < 100 ? 80 : w < 200 ? 100 : 120;
      }
      case "weightRatio": {
        let r = this.weightOf(user) / this.weightOf(target);
        for (const p of this.fieldParts()) r *= p.mods.weightRatioMultiplier ?? 1;
        return r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
      }
      case "userHpLow": {
        const p = Math.floor((48 * user.hp) / user.maxHp);
        return p <= 1 ? 200 : p <= 4 ? 150 : p <= 9 ? 100 : p <= 16 ? 80 : p <= 32 ? 40 : 20;
      }
      case "targetHpHigh": return Math.max(1, Math.floor(((vp.max ?? 120) * target.hp) / target.maxHp));
      case "targetBoosts": return Math.min(vp.max ?? 200, 60 + 20 * Object.values(target.boosts).reduce((n, b) => n + Math.max(0, b), 0));
      case "ppLeft": {
        const pp = user.ref.moves.find((m) => m.id === move.id)?.pp ?? 0;
        return pp >= 4 ? 40 : pp === 3 ? 50 : pp === 2 ? 60 : pp === 1 ? 80 : 200;
      }
      case "friendship": return Math.max(1, Math.floor((friendshipOf(user.ref) * 10) / 25));
      case "unfriendship": return Math.max(1, Math.floor(((255 - friendshipOf(user.ref)) * 10) / 25));
      case "userHpHigh": return Math.max(1, Math.floor(((vp.max ?? 150) * user.hp) / user.maxHp));
      case "slowerIsStronger": return Math.min(150, Math.floor((25 * this.speed(target)) / Math.max(1, this.speed(user))) + 1);
      case "fasterIsStronger": {
        const ts = this.speed(target);
        const r = ts > 0 ? this.speed(user) / ts : 0;
        return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
      }
    }
    return move.power;
  }

  /** Damage of a fixedDamage move before it is applied, or null when it would fail (no randomness). */
  fixedDamageFor(user: BattleCreature, target: BattleCreature, move: MoveDef): number | null {
    const fd = move.fixedDamage;
    if (!fd) return null;
    switch (fd.kind) {
      case "userLevel": return Math.floor(user.ref.level * (fd.value ?? 1));
      case "levelRandom": return Math.max(1, Math.floor((user.ref.level * (this.levelRoll ?? 100)) / 100));
      case "targetHpFraction": return Math.max(1, Math.floor(target.hp * (fd.value ?? 0.5)));
      case "amount": return fd.value ?? 0;
      case "hpDifference": return target.hp > user.hp ? target.hp - user.hp : null;
      case "userHp": return user.hp;
      case "counter": {
        const h = user.lastHit;
        return h && h.from === target && (!fd.category || h.category === fd.category) ? Math.max(1, Math.floor(h.amount * (fd.value ?? 1))) : null;
      }
      case "ohko": return target.ref.level > user.ref.level || fd.immuneTypes?.some((t) => target.types.includes(t)) ? null : target.hp;
    }
    return null;
  }

  /** Forms taken on entry from the held item, then the ability (an ability adopted from the item's form counts). */
  applyEntryForms(c: BattleCreature) {
    for (const pick of [() => this.heldOf(c)?.entryForm, () => c.hooks.entryForm]) {
      const ef = pick();
      if (!ef || c.megaEvolved || c.transformed) continue;
      const id = c.resolveForm(ef.form);
      if (!id) continue;
      const changed = id !== c.formId;
      if (changed) c.settleForm(id, !!ef.adoptAbility);
      for (const [i, slot] of c.ref.moves.entries()) {
        const to = ef.moveSwap?.[slot.id];
        if (!to || !this.data.moves.has(to)) continue;
        c.mimicked.push({ index: i, slot, keepPp: true });
        c.ref.moves[i] = { ...slot, id: to };
      }
      if (changed && ef.message && !c.entryFormAnnounced) { c.entryFormAnnounced = true; this.msg(ef.message.replaceAll("{name}", c.name)); }
    }
  }
  /** Gulp Missile's form: the catch's form while it holds one, the base form otherwise. */
  gulpForm(c: BattleCreature) {
    if (!c.hooks.gulpMissile || c.megaEvolved || c.fainted) return;
    const key = c.gulpCatch ? c.gulpCatch.form : "base";
    const id = key ? c.resolveForm(key) : null;
    if (id && id !== c.formId) c.changeForm(id, false);
  }
  /** A decoy ability's form: brokenForm once the decoy is used, the base form otherwise. */
  decoyForm(c: BattleCreature) {
    const dc = c.hooks.decoy;
    if (!dc?.brokenForm || c.megaEvolved || c.fainted) return;
    const id = c.resolveForm(c.decoyUsed ? dc.brokenForm : "base");
    if (id && id !== c.formId) c.changeForm(id, false);
  }
  /** A broken decoy comes back when its weather starts, or when the holder comes in during it (Ice Face). */
  restoreDecoy(c: BattleCreature) {
    const dc = c.hooks.decoy;
    if (!dc?.restoreInWeather || !c.decoyUsed || c.fainted || !this.activeWeather || !dc.restoreInWeather.includes(this.activeWeather.id)) return;
    c.decoyUsed = false;
    this.msg(`[${this.abilityName(c)}] ${c.name} restored its ${this.abilityName(c)}!`);
    this.decoyForm(c);
  }
  /** How much Liquid Ooze multiplies the drain it turns into damage (a number on drainHurts; 1 otherwise). */
  oozeMultiplier(c: BattleCreature) { return typeof c.hooks.drainHurts === "number" ? c.hooks.drainHurts : 1; }
  /** Gulp Missile: one of its moves makes the holder catch something (if its mouth is empty). */
  takeGulpCatch(user: BattleCreature, move: MoveDef) {
    const g = user.hooks.gulpMissile;
    if (!g || user.gulpCatch || !g.moves.includes(move.id)) return;
    const pick = g.catches.find((x) => x.minHpPercent === undefined || user.hp > user.maxHp * x.minHpPercent);
    if (!pick) return;
    user.gulpCatch = pick;
    if (pick.catchMessage) this.msg(pick.catchMessage.replaceAll("{name}", user.name));
    this.gulpForm(user);
  }
  /** Gulp Missile: the holder was hit, so it spits its catch at the attacker. */
  spitGulpCatch(user: BattleCreature, target: BattleCreature) {
    const g = target.gulpCatch;
    if (!g || user.fainted || !user.isActive || target.locked?.invulnerable) return;
    target.gulpCatch = null;
    this.gulpForm(target);
    const pct = g.damagePercent * (g.damageType ? this.effectiveness(g.damageType, user) : 1);
    if (!user.hooks.magicGuard && pct > 0) {
      this.msg(`[${this.abilityName(target)}] ${user.name} was hurt!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * pct)), { indirect: true });
    }
    if (user.fainted) return;
    if (g.stats) this.boost(user, g.stats, target);
    if (g.status && !user.status && !this.statusShield(user, g.status, target) && !this.statusImmune(user, g.status, target)) this.inflictStatus(user, g.status, target);
  }
  /** becomeHitType (Color Change): after a move's last hit the target takes the move's type, unless it already has it. */
  takeHitType(user: BattleCreature, target: BattleCreature, type: string) {
    if (!target.hooks.becomeHitType || target.fainted || target.terastallized || type === "???" || type === "Stellar" || target.types.includes(type) || user.hooks.suppressSecondaries) return;
    target.setTypes([type]);
    this.msg(`[${this.abilityName(target)}] ${target.name} became the ${type} type!`);
  }
  afterDamagingHit(user: BattleCreature, target: BattleCreature, move: MoveDef, moveType = move.type, crit = false) {
    if (!target.fainted) this.breakIllusion(target);
    this.contactAbility(user, target, move);
    this.spitGulpCatch(user, target);
    if (crit && target.hooks.onCritTaken && !target.fainted) this.boost(target, target.hooks.onCritTaken.stats);
    const hd = user.hooks.onHitDealt;
    if (hd && !target.fainted && (!hd.contactOnly || this.makesContact(user, move)) && chance(this.rng, hd.chance / 100)
        && !(hd.randomStatus && this.randomStatusBlocked(hd.randomStatus, user, target))) {
      const only = hd.randomStatus?.onlyFor?.abilities.includes(target.ability) ? hd.randomStatus.onlyFor.status : undefined;
      const st = only ?? (hd.statusOneOf?.length ? hd.statusOneOf[randInt(this.rng, 0, hd.statusOneOf.length - 1)] : hd.status);
      this.statusTypeBypass = !!hd.ignoresTypeImmunity;
      if (!target.status && !this.statusImmune(target, st, user)) this.inflictStatus(target, st, user);
      this.statusTypeBypass = false;
    }
    if (user.hooks.stealsOnHit && !user.fainted) this.stealItem(user, target);
    const of = target.hooks.onFainted;
    if (of && target.fainted && !user.fainted && (!of.contactOnly || this.makesContact(user, move)) && !this.dampActive(user, target)) {
      const amt = of.lastHp ? (target.lastHit?.amount ?? 0) : Math.floor(user.maxHp * (of.damagePercent ?? 0));
      if (amt > 0) { this.msg(`[${this.abilityName(target)}] ${user.name} was hurt!`); this.applyDamage(user, Math.max(1, amt), { indirect: true }); }
    }
    const dh = target.hooks.onDamagingHit;
    if (!dh) return;
    if (dh.stats && !target.fainted && this.moveMatches(dh, move, moveType)) this.boost(target, dh.stats);
    if (this.moveMatches(dh, move, moveType)) {
      const av = dh.attackerVolatile;
      const avc = av && target.fainted && av.faintChance !== undefined ? av.faintChance : av?.chance;
      if (av && !user.fainted && !user.volatiles.has(av.id) && (avc === undefined || chance(this.rng, avc / 100))) this.addVolatile(target, user, av.id);
      if (dh.attackerStats && !user.fainted) this.boost(user, dh.attackerStats, target);
      if (dh.selfVolatile && !target.fainted && !target.volatiles.has(dh.selfVolatile)) this.addVolatile(target, target, dh.selfVolatile);
      if (dh.othersStats) for (const o of this.allActive()) if (o !== target && !o.fainted) this.boost(o, dh.othersStats, target);
      if (dh.setWeather && this.weather?.id !== dh.setWeather) this.setWeather(dh.setWeather, undefined, target);
      if (dh.setTerrain && !this.fieldIs([dh.setTerrain])) this.setTerrain(dh.setTerrain, undefined, target);
      const hz = dh.setHazardOnAttacker ? this.data.hazards.get(dh.setHazardOnAttacker) : undefined;
      if (hz) {
        const side = this.sides[user.side], cur = side.hazards.get(hz.id) ?? 0;
        if (cur < hz.maxLayers) { side.hazards.set(hz.id, cur + 1); this.msg(`[${this.abilityName(target)}] ${hz.name} scattered around ${user.name}'s side!`); }
      }
    }
    if (dh.contactStacks && this.makesContact(user, move) && !user.fainted) {
      const cs = dh.contactStacks;
      target.contactStacks = Math.min(cs.max, target.contactStacks + 1);
      const pct = cs.recoilSteps?.length
        ? frac(cs.recoilSteps[Math.min(target.contactStacks, cs.recoilSteps.length) - 1])
        : frac(cs.recoilPercentPerStack) * target.contactStacks;
      const dmg = Math.floor(user.maxHp * pct);
      this.msg(`${user.name} was hurt by ${target.name}'s barbs (x${target.contactStacks})!`);
      this.applyDamage(user, dmg, { indirect: true });
    }
  }

  /** Ability-based immunity by move flag or type. Logs, applies any boost, and returns true if blocked. */
  abilityImmune(target: BattleCreature, move: MoveDef, moveType: string, user?: BattleCreature): boolean {
    const im = this.defHooks(user, target).onImmunity;
    if (!im) return false;
    const blocked = (im.flags ?? []).some((f) => move.flags.includes(f)) || this.typeImmune(im, target, move, moveType)
      || (!!im.statusMoves && move.category === "status" && !!user && user !== target)
      || (!!im.onlySuperEffective && move.category !== "status" && moveType !== "???" && this.effectiveness(moveType, target, user, move) <= 1)
      || (!!im.allyMoves && move.category !== "status" && !!user && user !== target && user.side === target.side);
    if (!blocked) return false;
    this.msg(`[${this.data.abilities.get(target.ability)?.name}] It doesn't affect ${target.name}...`);
    if (im.airborne) this.failSaid = true;
    if (im.stats) this.boost(target, im.stats);
    return true;
  }

  /**
   * Whether a move can affect the target at all (boss, ability, flag and status-move type
   * immunities). No messages and no side effects: the AI uses it to avoid wasted moves.
   * Damaging moves' type immunity comes from computeDamage's `eff` instead.
   */
  wouldAffect(user: BattleCreature, target: BattleCreature, move: MoveDef, moveType: string): boolean {
    if (target.boss?.immunities?.moves?.includes(move.id)) return false;
    const im = this.defHooks(user, target).onImmunity;
    if (im && ((im.flags ?? []).some((f) => move.flags.includes(f)) || this.typeImmune(im, target, move, moveType))) return false;
    if (im?.statusMoves && move.category === "status" && user !== target) return false;
    if (im?.onlySuperEffective && move.category !== "status" && moveType !== "???" && this.effectiveness(moveType, target, user, move) <= 1) return false;
    if (im?.allyMoves && move.category !== "status" && user !== target && user.side === target.side) return false;
    const fi = this.data.typechart.flagImmunities;
    if (fi && move.flags.some((f) => fi[f]?.some((t) => target.types.includes(t)))) return false;
    if (move.category === "status" && move.flags.includes("checkImmunity") && this.effectiveness(moveType, target, user) === 0) return false;
    return true;
  }

  /** An ability's type immunity. One that comes from floating (Levitate) is lost while grounded and pierced by hitsAirborne moves. */
  typeImmune(im: NonNullable<AbilityHooks["onImmunity"]>, target: BattleCreature, move: MoveDef, moveType: string): boolean {
    return (im.types ?? []).includes(moveType) && !(im.airborne && (move.hitsAirborne || this.forcedGrounded(target)));
  }
  /** Asleep, or counted as asleep because of its ability (Comatose). */
  asleep(c: BattleCreature): boolean { return c.status === "slp" || !!c.hooks.countsAsleep; }
  /** The move only affects creatures in a certain state, and the target isn't in it (Dream Eater, Captivate). */
  needsUnmet(user: BattleCreature, target: BattleCreature, move: MoveDef): boolean {
    const ok = (!move.needsTargetAsleep || this.asleep(target)) && (!move.needsOppositeGender || this.effectConditionMet("oppositeGender", user, target));
    if (!ok) this.fail(`It doesn't affect ${target.name}...`);
    return !ok;
  }
  /** Type immunity to a move flag (typechart flagImmunities, e.g. powder vs Grass). */
  flagImmune(target: BattleCreature, move: MoveDef): boolean {
    const fi = this.data.typechart.flagImmunities, hi = this.heldOf(target)?.flagImmunities;
    const cfi = this.fieldParts().flatMap((p) => p.mods.conditionalFlagImmunities ?? [])
      .filter((r) => (r.ifRaised && target.boosts[r.ifRaised] > 0) || (r.ifSubstitute && target.substituteHp > 0));
    if (!move.flags.some((f) => fi?.[f]?.some((t) => target.types.includes(t)) || hi?.includes(f) || cfi.some((r) => r.flags.includes(f)))) return false;
    this.fail(`It doesn't affect ${target.name}...`);
    return true;
  }
  /** Status moves ignore type immunities unless flagged "checkImmunity" (a paralysis move against a type immune to its type). */
  statusMoveTypeImmune(user: BattleCreature, target: BattleCreature, move: MoveDef, moveType: string): boolean {
    if (!move.flags.includes("checkImmunity") || this.effectiveness(moveType, target, user) !== 0) return false;
    this.fail(`It doesn't affect ${target.name}...`);
    return true;
  }

  applyStatusMove(user: BattleCreature, move: MoveDef, targets: BattleCreature[], moveType = move.type, bounced = false) {
    const needsTarget = ["normal", "any", "allAdjacentFoes", "allAdjacent", "ally"].includes(move.target);
    if (needsTarget && targets.length === 0) { this.fail(); return; }
    const reflects = (t: BattleCreature) => !bounced && t !== user && t.side !== user.side && !t.fainted && move.flags.includes("reflectable") && (!!this.defHooks(user, t).reflectsStatusMoves || this.hasVolatileWith(t, (d) => !!d.reflectsStatusMoves));
    // Magic Bounce names the ability; Magic Coat (a volatile) does not
    const bounceTag = (t: BattleCreature) => this.hasVolatileWith(t, (d) => !!d.reflectsStatusMoves) ? "" : `[${this.abilityName(t)}] `;
    if (move.target === "foeSide") {
      const mirror = this.foeSide(user).active.find((f): f is BattleCreature => !!f && reflects(f));
      if (mirror) { this.msg(`${bounceTag(mirror)}${mirror.name} bounced the ${move.name} back!`); this.bounceBoost(mirror); this.applyStatusMove(mirror, move, targets, moveType, true); return; }
    }
    if (needsTarget) targets = targets.filter((t) => { if (!this.invulnerableTo(user, t, move)) return true; this.fail(`${user.name}'s move missed!`); return false; });
    if (needsTarget) targets = targets.filter((t) => t === user || (!this.bossImmune(t, move) && !this.protectedFrom(user, t, move) && !this.priorityBlocked(user, t, move, moveType)));
    if (needsTarget) targets = targets.filter((t) => {
      if (!reflects(t)) return true;
      this.msg(`${bounceTag(t)}${t.name} bounced the ${move.name} back!`);
      this.bounceBoost(t);
      this.applyStatusMove(t, move, [user], moveType, true);
      return false;
    });
    if (needsTarget) targets = targets.filter((t) => t === user || (!this.abilityImmune(t, move, moveType, user) && !this.flagImmune(t, move) && !this.statusMoveTypeImmune(user, t, move, moveType) && !this.needsUnmet(user, t, move)));
    if (needsTarget) targets = targets.filter((t) => { if (!this.subBlocks(user, t, move)) return true; this.fail(); return false; });
    if (needsTarget && targets.length === 0) return;
    const hit = needsTarget ? targets.filter((t) => t === user || this.accuracyCheck(user, t, move.accuracy, move)) : targets;
    if (needsTarget && hit.length < targets.length) this.missItem(user);
    if (needsTarget && hit.length === 0) { this.fail(`${user.name}'s move missed!`); return; }
    if (!bounced) this.moveReached = true;
    this.applyEffects(user, move, hit, new Set(), 0);
    if (move.userFaints === "ifHit" && !bounced) this.faintSelf(user);
    if (!bounced && (hit.some((t) => t !== user) || !needsTarget)) this.afterMoveItem(user, move);
  }

  /** The move whose added effects are being applied, recorded on the volatiles it sets. */
  effectMoveId: Id | null = null;
  applyEffects(user: BattleCreature, move: MoveDef, allTargets: BattleCreature[], once: Set<string>, damageDealt: number) {
    const prevEffectMove = this.effectMoveId;
    this.effectMoveId = move.id;
    try { this.applyEffectsInner(user, move, allTargets, once, damageDealt); } finally { this.effectMoveId = prevEffectMove; }
  }
  private applyEffectsInner(user: BattleCreature, move: MoveDef, allTargets: BattleCreature[], once: Set<string>, damageDealt: number) {
    for (const [i, e] of (move.onHitEffects ?? []).entries()) {
      const key = `${i}`;
      const tf = e as { ifTargetRaisedThisTurn?: boolean; ifTargetMoved?: boolean };
      const targets = allTargets.filter((t) => (!tf.ifTargetRaisedThisTurn || t.raisedTurn === this.turn) && (!tf.ifTargetMoved || t.movedThisTurn));
      if ((tf.ifTargetRaisedThisTurn || tf.ifTargetMoved) && !targets.length) continue;
      const secondary = move.category !== "status" && (e as { chance?: number }).chance !== undefined;
      if (secondary && user.hooks.suppressSecondaries) continue;
      const sideMult = [...this.ownSide(user).conditions.keys()].reduce((m, id) => m * (this.data.sideConditions.get(id)?.secondaryChanceMultiplier ?? 1), 1);
      const flinchNoAbility = e.type === "volatile" && e.volatile === "flinch" && this.fieldParts().some((p) => p.mods.flinchIgnoresAbilityChance);
      const chanceMult = secondary ? (flinchNoAbility ? 1 : user.hooks.secondaryChanceMultiplier ?? 1) * this.fieldParts().reduce((m, p) => m * (p.mods.secondaryChanceMultiplier ?? 1), 1) * sideMult : 1;
      const roll = (p?: number) => p === undefined || chance(this.rng, Math.min(100, p * chanceMult) / 100);
      const shielded = (t: BattleCreature) => secondary && t !== user && (!!this.defHooks(user, t).blockSecondaries || !!this.heldOf(t)?.blockSecondaries);
      const ut = e as { userTypes?: string[]; notUserTypes?: string[] };
      if (ut.userTypes && !ut.userTypes.some((x) => user.types.includes(x))) continue;
      if (ut.notUserTypes?.some((x) => user.types.includes(x))) continue;
      switch (e.type) {
        case "stat":
          if (e.hpCost) {
            if (once.has(key)) break; once.add(key);
            const cost = Math.floor(user.maxHp * e.hpCost);
            const room = Object.entries(e.stats).some(([k, n]) => (n ?? 0) > 0 ? user.boosts[k as BoostKey] < 6 : user.boosts[k as BoostKey] > -6);
            if (user.hp <= cost || !room) { this.fail(); break; }
            user.hp -= cost;
            if (e.message) {
              for (const [k, n] of Object.entries(e.stats)) user.boosts[k as BoostKey] = Math.max(-6, Math.min(6, user.boosts[k as BoostKey] + (n ?? 0)));
              this.msg(e.message.replace(/\{name\}/g, user.name));
            } else this.boost(user, e.stats);
            break;
          }
          if (e.doubledInWeather && this.activeWeather && e.doubledInWeather.includes(this.activeWeather.id)) {
            if (!once.has(key)) this.boost(user, Object.fromEntries(Object.entries(e.stats).map(([k, v]) => [k, v * 2])));
            once.add(key);
          } else if (e.ownSide) {
            if (once.has(key)) break; once.add(key);
            const pal = this.allyOf(user);
            const hit = [user, ...(pal ? [pal] : [])].filter((c) => !c.fainted && (!e.onlyAbilities || e.onlyAbilities.includes(c.ability)));
            if (!hit.length) { this.fail(); break; }
            for (const c of hit) {
              const m = e.abilityMultiplier?.abilities.includes(c.ability) ? e.abilityMultiplier.multiplier : 1;
              this.boost(c, m === 1 ? e.stats : Object.fromEntries(Object.entries(e.stats).map(([k, v]) => [k, v * m])), c === user ? undefined : user);
            }
          } else if (e.allWithTypes) {
            if (once.has(key)) break; once.add(key);
            const types = e.allWithTypes;
            const hit = this.allActive().filter((c) => !c.fainted && ((e.includeUser && c === user) || (types.some((t) => c.types.includes(t)) && (!e.grounded || this.isGrounded(c)))));
            if (!hit.length) { this.fail(); break; }
            for (const c of hit) this.boost(c, e.stats, c === user ? undefined : user);
          } else if (e.target === "self") { if (!once.has(key) && roll(e.chance)) this.boost(user, e.stats); once.add(key); }
          else for (const t of targets) {
            if (t.fainted || shielded(t) || (e.ifTargetStatus && !(t.status && e.ifTargetStatus.includes(t.status)))) continue;
            if (roll(e.chance)) this.boost(t, e.stats, user);
          }
          break;
        case "status":
          for (const t of targets) {
            if (t.fainted || shielded(t) || !roll(e.chance)) continue;
            if (e.randomStatus && this.randomStatusBlocked(e.randomStatus, user, t)) continue;
            const only = e.randomStatus?.onlyFor?.abilities.includes(t.ability) ? e.randomStatus.onlyFor.status : undefined;
            const pickedS = only ?? (e.statusOneOf?.length ? e.statusOneOf[randInt(this.rng, 0, e.statusOneOf.length - 1)] : e.status);
            if (pickedS === "confusion") { if (!t.volatiles.has("confusion")) this.addVolatile(user, t, "confusion"); continue; }
            const s = pickedS;
            // only a status move announces failure; a damaging move's added effect fails silently
            if (move.category === "status") { if (t.status) this.fail(); else this.inflictStatus(t, s, user); }
            else if (!t.status && !this.statusImmune(t, s, user)) this.inflictStatus(t, s, user);
          }
          break;
        case "volatile": {
          const foe = e.toFoe ? this.foeSide(user).active.find((f): f is BattleCreature => !!f && !f.fainted) : undefined;
          if (e.toFoe && !foe) { this.fail("But there was no target..."); break; }
          const allies = e.toAllies ? this.ownSide(user).active.filter((f): f is BattleCreature => !!f && !f.fainted && f !== user) : [];
          if (e.toAllies && !allies.length) { this.fail(); break; }
          for (const t of foe ? [foe] : e.toAllies ? allies : e.toSelf ? [user] : targets) {
            if (t.fainted || shielded(t) || !this.effectConditionMet(e.condition, user, t)) continue;
            if (t === user && user.repeatGuard === e.volatile && !this.fieldParts().some((p) => p.mods.allowsRepeats)) { this.fail(); continue; }
            const had = t.volatiles.has(e.volatile);
            // something the user brings on itself together with the target holds as long as the target stays (Jaw Lock)
            const by = t === user && e.toSelf && targets[0] && targets[0] !== user && this.data.volatiles.get(VOLATILE_ALIASES[e.volatile] ?? e.volatile)?.endsWhenSourceLeaves ? targets[0] : user;
            if (by !== user && by.fainted) continue;
            if (roll(e.chance)) this.addVolatile(by, t, e.volatile, e.turns, e.substituteCost !== undefined ? { cost: e.substituteCost, hp: e.substituteHp ?? e.substituteCost } : undefined);
            if (e.hpCost && !had && t.volatiles.has(e.volatile) && !user.fainted) {
              const cost = Math.floor(user.maxHp * e.hpCost);
              if (cost >= user.hp) this.faintSelf(user); else user.hp -= cost;
            }
          }
          break;
        }
        case "cureStatus":
          if (once.has(key)) break; once.add(key);
          if (user.status && (!e.statuses || e.statuses.includes(user.status))) { user.status = null; this.msg(`${user.name}'s status returned to normal!`); }
          else if (!e.quiet) this.fail();
          if (e.withAllies) for (const pal of this.ownSide(user).active) {
            if (!pal || pal === user || pal.fainted || !pal.status || (e.statuses && !e.statuses.includes(pal.status))) continue;
            pal.status = null; this.msg(`${pal.name}'s status returned to normal!`);
          }
          break;
        case "transferStatus": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], s = user.status;
          if (!t || t.fainted || !s || t.status || this.statusImmune(t, s, user)) { this.fail(); break; }
          this.inflictStatus(t, s, user);
          if (t.status) { user.status = null; this.msg(`${user.name}'s status returned to normal!`); }
          break;
        }
        case "reducePp": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          const slot = t && !t.fainted && t.lastMoveId ? t.ref.moves.find((m) => m.id === t.lastMoveId) : undefined;
          if (!slot || slot.pp <= 0) { this.fail(); break; }
          const n = Math.min(e.amount, slot.pp);
          slot.pp -= n;
          this.msg(`It reduced the PP of ${t!.name}'s ${this.data.getMove(slot.id).name} by ${n}!`);
          break;
        }
        case "setAbility": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          const hk = (id: Id) => this.data.abilities.get(id)?.hooks ?? {};
          const nm = (id: Id) => this.data.abilities.get(id)?.name ?? id;
          const locked = (c: BattleCreature) => !!hk(c.ability).cantBeReplaced || !!this.heldOf(c)?.abilityShield;
          const mode = e.mode ?? "give";
          if (mode === "give") {
            if (!e.ability || t.ability === e.ability || locked(t)) { this.fail(); break; }
            t.ability = e.ability;
            this.msg(`${t.name} acquired ${nm(t.ability)}!`);
            this.runSwitchInAbility(t);
          } else if (mode === "giveUsers") {
            if (t.ability === user.ability || hk(user.ability).cantBeCopied || locked(t)) { this.fail(); break; }
            t.ability = user.ability;
            this.msg(`${t.name} acquired ${nm(t.ability)}!`);
            this.runSwitchInAbility(t);
          } else if (mode === "copyTargetToTeam") {
            if (hk(t.ability).cantBeCopied) { this.fail(); break; }
            const team = this.ownSide(user).active.filter((c): c is BattleCreature => !!c && !c.fainted && c.ability !== t.ability && !locked(c));
            if (!team.length) { this.fail(); break; }
            for (const c of team) { c.ability = t.ability; this.msg(`${c.name} copied ${t.name}'s ${nm(t.ability)}!`); }
            for (const c of team) this.runSwitchInAbility(c);
          } else if (mode === "copyTarget") {
            if (t.ability === user.ability || hk(t.ability).cantBeCopied || locked(user)) { this.fail(); break; }
            user.ability = t.ability;
            this.msg(`${user.name} copied ${t.name}'s ${nm(t.ability)}!`);
            this.runSwitchInAbility(user);
          } else {
            if (hk(t.ability).cantBeCopied || hk(user.ability).cantBeCopied || locked(t) || locked(user)) { this.fail(); break; }
            [user.ability, t.ability] = [t.ability, user.ability];
            this.msg(`${user.name} swapped Abilities with its target!`);
            this.runSwitchInAbility(user);
            this.runSwitchInAbility(t);
          }
          break;
        }
        case "setTypes": {
          if (once.has(key)) break; once.add(key);
          const t = e.copyTarget || e.fromFirstMove || e.resistTargetLast ? user : targets[0];
          const src = targets[0];
          if (!t || t.fainted || ((e.copyTarget || e.resistTargetLast) && !src)) { if (e.resistTargetLast) this.fail(); break; }
          let nt: string[];
          if (e.copyTarget) { nt = src!.bareTypes.filter((x) => x !== "???"); if (!nt.length && src!.addedType) nt = ["Normal"]; }
          else if (e.resistTargetLast) {
            const lm = src && src.lastMoveId && this.data.moves.has(src.lastMoveId) ? this.data.getMove(src.lastMoveId).type : null;
            const opts = lm ? this.data.typechart.types.filter((x) => !user.types.includes(x) && this.typeCell(lm, x) < 1) : [];
            nt = opts.length ? [opts[randInt(this.rng, 0, opts.length - 1)]] : [];
          } else if (e.fromFirstMove) nt = user.ref.moves[0] ? [this.data.getMove(user.ref.moves[0].id).type].filter((x) => !user.types.includes(x)) : [];
          else if (e.addType) nt = t.types.includes(e.addType) ? [] : [e.addType];
          else nt = [...(e.types ?? [])];
          if (!nt.length || t.terastallized || (t.hooks.typeFromItem && !e.addType) || (!e.copyTarget && nt.join("/") === t.types.join("/"))) { this.fail(); break; }
          if (e.addType) t.addedType = e.addType;
          else { t.setTypes(nt); if (e.copyTarget) t.addedType = src!.addedType; }
          if (e.copyTarget) this.msg(`${user.name}'s type changed to match ${src!.name}'s!`);
          else if (e.addType) this.msg(`${e.addType} type was added to ${t.name}!`);
          else this.msg(`${t.name} transformed into the ${nt.join("/")} type!`);
          break;
        }
        case "cureTeam":
          if (once.has(key)) break; once.add(key);
          if (e.message) this.msg(e.message);
          for (const p of this.sides[user.side].party) if (!p.fainted && p.status) { p.status = null; this.msg(`${p.name} was cured of its status!`); }
          break;
        case "randomStat": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0] ?? user;
          const open = e.stats.filter((k) => (e.amount < 0 ? t.boosts[k] > -6 : t.boosts[k] < 6));
          if (t.fainted || !open.length) { if (!e.quiet) this.fail(); break; }
          this.boost(t, { [open[randInt(this.rng, 0, open.length - 1)]]: e.amount }, user);
          break;
        }
        case "swapBoosts": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          for (const k of e.stats ?? (Object.keys(t.boosts) as BoostKey[])) [user.boosts[k], t.boosts[k]] = [t.boosts[k], user.boosts[k]];
          this.msg(e.message?.replace(/\{name\}/g, user.name) ?? `${user.name} switched stat changes with its target!`);
          break;
        }
        case "copyBoosts": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          for (const k of Object.keys(t.boosts) as BoostKey[]) user.boosts[k] = t.boosts[k];
          this.copyBoostVolatiles(t, user);
          this.msg(`${user.name} copied ${t.name}'s stat changes!`);
          break;
        }
        case "invertBoosts": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          const keys = Object.keys(t.boosts) as BoostKey[];
          if (keys.every((k) => t.boosts[k] === 0)) { this.fail(); break; }
          for (const k of keys) t.boosts[k] = -t.boosts[k] || 0;
          this.msg(`${t.name}'s stat changes were all reversed!`);
          break;
        }
        case "splitStats": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          for (const k of e.stats) { const avg = Math.floor((user.stats[k] + t.stats[k]) / 2); user.stats[k] = avg; t.stats[k] = avg; }
          user.rawStatsChanged = true; t.rawStatsChanged = true;
          this.msg(e.message?.replace(/\{name\}/g, user.name) ?? `${user.name} shared its power with the target!`);
          break;
        }
        case "swapStats": {
          if (once.has(key)) break; once.add(key);
          if (e.own) {
            const [a, b] = e.own;
            [user.stats[a], user.stats[b]] = [user.stats[b], user.stats[a]];
            user.rawStatsChanged = true;
          } else {
            const t = targets[0];
            if (!t || t.fainted) break;
            for (const k of e.stats ?? []) [user.stats[k], t.stats[k]] = [t.stats[k], user.stats[k]];
            user.rawStatsChanged = true; t.rawStatsChanged = true;
          }
          if (e.message) this.msg(e.message.replace(/\{name\}/g, user.name));
          break;
        }
        case "splitHp": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          if (!t || t.fainted) break;
          const avg = Math.floor((user.hp + t.hp) / 2);
          user.hp = avg; t.hp = avg;
          this.msg("The battlers shared their pain!");
          break;
        }
        case "healingWish": {
          if (once.has(key)) break; once.add(key);
          const side = this.sides[user.side], slot = side.active.indexOf(user);
          if (slot < 0 || !side.party.some((p) => !p.fainted && !p.isActive)) { this.fail(); break; }
          this.healingWishes.push({ side: user.side, slot, restorePp: !!e.restorePp, message: e.message ?? "The healing wish came true for {name}!", stats: e.stats });
          this.faintSelf(user);
          break;
        }
        case "revive": {
          if (once.has(key)) break; once.add(key);
          const p = this.sides[user.side].party.find((m) => m.fainted);
          if (!p) { this.fail(); break; }
          p.hp = Math.max(1, Math.floor(p.maxHp * e.percent));
          this.msg(`${p.name} was revived and is ready to fight again!`);
          break;
        }
        case "clearHazards": {
          if (once.has(key)) break; once.add(key);
          const foe = targets.find((t) => t.side !== user.side) ?? this.foeSide(user).active.find((f): f is BattleCreature => !!f && !f.fainted);
          const sides: [Side, string][] = [[this.ownSide(user), user.name]];
          if (e.sides === "both") sides.push([this.foeSide(user), foe?.name ?? "the foe"]);
          for (const [side, who] of sides) for (const [id] of [...side.hazards]) {
            side.hazards.delete(id);
            this.msg(`The ${this.data.hazards.get(id)?.name ?? id} around ${who}'s team disappeared!`);
          }
          if (foe) for (const id of e.conditions ?? []) {
            const side = this.sides[foe.side];
            if (side.conditions.delete(id)) this.msg(`${foe.name}'s team's ${this.data.sideConditions.get(id)?.name ?? id} wore off!`);
          }
          for (const v of e.volatiles ?? []) if (user.volatiles.has(v)) { user.volatiles.delete(v); user.volatileSource.delete(v); this.msg(`${user.name} was freed from ${this.data.volatiles.get(v)?.name ?? v}!`); }
          if (e.removesSubstitutes) for (const c of this.allActive()) for (const [v] of [...c.volatiles]) {
            if (!this.data.volatiles.get(v)?.substitute) continue;
            c.volatiles.delete(v); c.volatileSource.delete(v); c.substituteHp = 0;
            this.msg(`${c.name}'s substitute faded!`);
          }
          if (e.message) this.msg(e.message.replaceAll("{name}", user.name));
          break;
        }
        case "turnOrder": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], q = this.turnQueue;
          const at = t && q ? q.findIndex((x, i) => i > this.turnPos && x.c === t) : -1;
          if (!t || !q || at < 0) { this.fail(); break; }
          if (e.position === "next") this.actNext(q[at]);
          else { const [entry] = q.splice(at, 1); entry.order = ORDER.last; q.push(entry); }
          if (e.message) this.msg(e.message.replace(/\{name\}/g, t.name));
          break;
        }
        case "repeatMove": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], q = this.turnQueue;
          const id = t && !t.fainted ? t.lastMoveId : null;
          const idx = t && id ? t.ref.moves.findIndex((x) => x.id === id) : -1;
          const mv = id && this.data.moves.has(id) ? this.data.getMove(id) : undefined;
          if (!t || !q || !mv || idx < 0 || t.ref.moves[idx].pp <= 0 || t.locked || mv.charge || mv.recharge
            || mv.flags.includes("failinstruct") || mv.flags.includes("charge")) { this.fail(); break; }
          const prev = this.chosen.get(t);
          const aim = prev?.kind === "move" && prev.moveIndex === idx ? prev.target : undefined;
          q.splice(this.turnPos + 1, 0, { a: { kind: "move", slot: this.sides[t.side].active.indexOf(t), moveIndex: idx, target: aim }, c: t, side: this.sides[t.side], order: ORDER.next, edge: 0, prio: 0, spe: 0, tie: 0 });
          this.msg(`${t.name} followed ${user.name}'s instructions!`);
          break;
        }
        case "stockpile": {
          if (once.has(key)) break; once.add(key);
          if (user.stockpile >= e.max) { this.msg(`${user.name} can't stockpile any more!`); break; }
          user.stockpile++;
          this.msg(`${user.name} stockpiled ${user.stockpile}!`);
          const before = { ...user.boosts };
          this.boost(user, e.stats);
          for (const k of Object.keys(e.stats) as BoostKey[]) user.stockpileGains[k] = (user.stockpileGains[k] ?? 0) + user.boosts[k] - before[k];
          break;
        }
        case "releaseStockpile": {
          if (once.has(key)) break; once.add(key);
          const cures = e.curesStatusAt !== undefined && user.stockpile >= e.curesStatusAt && !!user.status;
          if (e.heals?.length) {
            if (user.hp >= user.maxHp && !cures) { this.fail(); break; }
            if (user.hp < user.maxHp) {
              this.healMI(user, modify(user.maxHp, e.heals[Math.min(user.stockpile, e.heals.length) - 1]));
              this.msg(`${user.name} regained health!`);
            }
          }
          if (cures) { user.status = null; this.msg(`${user.name}'s status returned to normal!`); }
          this.releaseStockpile(user);
          break;
        }
        case "eatBerries": {
          if (once.has(key)) break; once.add(key);
          const eaters = (e.ownOnly ? [user] : this.allActive()).filter((c) => !c.fainted && !!c.item && !!this.heldOf(c)?.berry && this.canEatBerry(c));
          if (!eaters.length) { this.fail(); break; }
          if (e.message) this.msg(e.message);
          for (const c of eaters) {
            const id = c.item!;
            this.msg(`${c.name} ate its ${this.data.getItem(id).name}!`);
            this.consumeItem(c);
            this.applyBerry(c, id);
          }
          break;
        }
        case "swapPositions": {
          if (once.has(key)) break; once.add(key);
          const side = this.ownSide(user), i = side.active.indexOf(user);
          const j = side.active.findIndex((c, k) => k !== i && !!c && !c.fainted);
          if (i < 0 || j < 0) { this.fail(); break; }
          if (e.stall) {
            if (!this.guardHolds(user)) { this.fail(); break; }
          }
          const ally = side.active[j]!;
          [side.active[i], side.active[j]] = [ally, user];
          for (const e of this.turnQueue ?? []) {
            if (e.c === user) e.a = { ...e.a, slot: j };
            else if (e.c === ally) e.a = { ...e.a, slot: i };
          }
          this.msg(`${user.name} and ${ally.name} switched places!`);
          if (e.castle && !side.castled) {
            side.castled = true;
            this.msg(e.castle.message.replaceAll("{name}", user.name).replaceAll("{ally}", ally.name));
            this.boost(user, e.castle.self);
            this.boost(ally, e.castle.ally, user);
          }
          break;
        }
        case "transform": {
          if (once.has(key)) break; once.add(key);
          const t = targets.find((x) => x !== user && !x.fainted);
          if (!t || !this.transformInto(user, t)) this.fail();
          break;
        }
        case "copyMove": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0], idx = user.ref.moves.findIndex((x) => x.id === move.id);
          const id = t && !t.fainted ? t.lastMoveId : null;
          const mv = id && this.data.moves.has(id) ? this.data.getMove(id) : undefined;
          if (user.transformed || idx < 0 || !mv || mv.flags.includes(e.permanent ? "nosketch" : "failmimic") || user.ref.moves.some((x) => x.id === mv.id)) { this.fail(); break; }
          if (!e.permanent) user.mimicked.push({ index: idx, slot: user.ref.moves[idx] });
          user.ref.moves[idx] = { id: mv.id, pp: mv.pp, maxPp: mv.pp };
          this.msg(e.permanent ? `${user.name} sketched ${mv.name}!` : `${user.name} learned ${mv.name}!`);
          break;
        }
        case "swapSides": {
          if (once.has(key)) break; once.add(key);
          const [a, b] = this.sides;
          [a.hazards, b.hazards] = [b.hazards, a.hazards];
          [a.conditions, b.conditions] = [b.conditions, a.conditions];
          this.msg(`${user.name} swapped the battle effects affecting each side of the field!`);
          break;
        }
        case "swapItems": {
          if (once.has(key)) break; once.add(key);
          const t = targets[0];
          const movable = (c: BattleCreature) => !c.item || this.itemRemovable(c);
          if (!t || t.fainted || (!user.item && !t.item) || !movable(user) || !movable(t) || (t.item && t.hooks.stickyHold)) { this.fail(); break; }
          [user.item, t.item] = [t.item, user.item];
          this.msg(`${user.name} switched items with its target!`);
          if (user.item) this.msg(`${user.name} obtained ${this.data.getItem(user.item).name}.`);
          if (t.item) this.msg(`${t.name} obtained ${this.data.getItem(t.item).name}.`);
          break;
        }
        case "removeItem":
          for (const t of targets) {
            if (t.fainted || !t.item || !this.itemRemovable(t) || t.hooks.stickyHold) continue;
            this.msg(`${user.name} corroded ${t.name}'s ${this.data.getItem(t.item).name}!`);
            t.item = null;
            if (e.statsOnRemoval) this.boost(t, e.statsOnRemoval, user);
          }
          break;
        case "restoreItem":
          if (once.has(key)) break; once.add(key);
          if (user.item || !user.lastConsumed) { this.fail(); break; }
          user.item = user.lastConsumed;
          user.lastConsumed = null;
          this.msg(`${user.name} found one ${this.data.getItem(user.item).name}!`);
          break;
        case "delayedHeal":
          for (const t of targets) {
            const slot = this.sides[t.side].active.indexOf(t);
            if (t.fainted || slot < 0 || !roll(e.chance)) continue;
            if (this.wishes.some((w) => w.side === t.side && w.slot === slot)) { this.fail(); continue; }
            this.wishes.push({ side: t.side, slot, from: user.name, amount: Math.floor(user.maxHp * e.percent), turns: e.turns });
          }
          break;
        case "setHazard": {
          if (once.has(key)) break; once.add(key);
          if (e.bothSides) {
            const def = this.data.hazards.get(e.hazard)!;
            let added = false;
            for (const sd of [this.foeSide(user), this.ownSide(user)]) {
              const cur = sd.hazards.get(e.hazard) ?? 0;
              if (cur < def.maxLayers) { sd.hazards.set(e.hazard, Math.min(def.maxLayers, cur + (e.layers ?? 1))); added = true; }
            }
            if (added) this.msg(e.message ?? `${def.name} scattered around both sides!`);
            break;
          }
          const side = this.foeSide(user);
          const def = this.data.hazards.get(e.hazard)!;
          const cur = side.hazards.get(e.hazard) ?? 0;
          if (cur >= def.maxLayers) { if (move.category === "status") this.msg(`${def.name} can't be stacked any higher.`); break; }
          side.hazards.set(e.hazard, Math.min(def.maxLayers, cur + (e.layers ?? 1)));
          this.msg(`${def.name} scattered around the opposing side!`);
          const sw = this.swallowedHazard(e.hazard);
          if (sw?.message) this.msg(sw.message);
          break;
        }
        case "setWeather":
          if (once.has(key)) break; once.add(key);
          if (this.weather?.id === e.weather) this.fail(); else this.setWeather(e.weather, e.turns, user);
          break;
        case "setTerrain":
          if (once.has(key)) break; once.add(key);
          if (this.fieldIs([e.terrain])) this.fail(); else this.setTerrain(e.terrain, e.turns, user);
          break;
        case "setPseudo": if (!once.has(key)) { once.add(key); this.setPseudo(e.pseudo, e.turns, true, true, user); } break;
        case "setSideCondition": {
          if (once.has(key)) break; once.add(key);
          const def = this.data.sideConditions.get(e.condition)!;
          const side = this.ownSide(user);
          if (side.conditions.has(e.condition) || (def.requiresWeather && !def.requiresWeather.includes(this.activeWeather?.id ?? "")
            && !this.fieldParts().some((p) => p.mods.waivesWeatherFor?.includes(e.condition)))) { this.fail(); break; }
          if (def.guards && !this.willAct()) { this.fail(); break; }
          if (def.guards?.countsAsGuard) this.countGuard(user);
          side.conditions.set(e.condition, this.turnsFor(e.condition, e.turns, user, def.defaultTurns));
          this.msg((def.startMessage ?? "{cond} blew in behind {name}'s team!").replace(/\{name\}/g, user.name).replace(/\{cond\}/g, def.name));
          if ((def.speedMultiplier ?? 1) > 1) {
            for (const c of side.active) if (c && !c.fainted && c.hooks.onAllyTailwind) this.boost(c, c.hooks.onAllyTailwind.stats);
          }
          break;
        }
        case "rest":
          if (once.has(key)) break; once.add(key);
          if (user.hp >= user.maxHp || (user.status === "slp" && !e.whileAsleep) || this.statusImmune(user, "slp", user)) { this.fail(); break; }
          user.status = "slp"; user.sleepTurns = user.hooks.earlyBird ? 1 : 2; user.toxicCounter = 0;
          this.healMI(user, user.maxHp);
          this.msg(`${user.name} slept and became healthy!`);
          break;
        case "clearAllBoosts":
          if (once.has(key)) break; once.add(key);
          if (e.targetOnly) {
            for (const t of targets) if (!t.fainted && t !== user) { t.boosts = zeroBoosts(); this.msg(`${t.name}'s stat changes were removed!`); }
            break;
          }
          for (const c of this.allActive()) c.boosts = zeroBoosts();
          this.msg("All stat changes were eliminated!");
          break;
        case "cureTarget": {
          if (once.has(key)) break; once.add(key);
          const t = targets.find((x) => !x.fainted && x !== user);
          const healUser = () => { if (e.healUser && user.hp < user.maxHp && !this.hasVolatileWith(user, (d) => !!d.blocksHealing)) { this.healMI(user, Math.ceil(user.maxHp * e.healUser)); this.msg(`${user.name} regained health!`); } };
          if (!t || !t.status || (e.statuses && !e.statuses.includes(t.status))) { if (e.alwaysHealUser) healUser(); else if (!e.quiet) this.fail(); break; }
          t.status = null;
          this.msg(e.message ? e.message.replace(/\{name\}/g, t.name) : `${t.name} was cured of its status!`);
          healUser();
          if (e.selfStatsOnCure) this.boost(user, e.selfStatsOnCure);
          break;
        }
        case "healByTargetStat": {
          if (once.has(key)) break; once.add(key);
          const t = targets.find((x) => !x.fainted && x !== user);
          if (!t) break;
          const amt = Math.round(this.stat(t, e.stat) * (e.multiplier ?? 1) * (this.heldOf(user)?.drainMultiplier ?? 1));
          if (this.hasVolatileWith(user, (d) => !!d.blocksHealing)) break;
          if (user.hp < user.maxHp) { this.healMI(user, amt); this.msg(`${user.name} regained health!`); }
          break;
        }
        case "randomType":
          if (once.has(key)) break; once.add(key);
          this.setRandomType(user, false);
          break;
        case "fieldType": {
          if (once.has(key)) break; once.add(key);
          const nt = this.naturalType() ?? e.fallback;
          if (!nt || user.terastallized || (user.types.length === 1 && user.types[0] === nt)) { this.fail(); break; }
          user.setTypes([nt]);
          this.msg(`${user.name} became the ${nt} type!`);
          break;
        }
        case "fieldTypeGuard": {
          if (once.has(key)) break; once.add(key);
          const gt = this.fieldParts().reduce<string | undefined>((g, p) => p.mods.guardType ?? g, undefined) ?? this.naturalType();
          if (!gt || user.fainted) break;
          user.typeGuard = { type: gt, multiplier: e.multiplier };
          if (e.message) this.msg(e.message.replaceAll("{name}", user.name).replaceAll("{type}", gt));
          break;
        }
        case "nothing": {
          if (once.has(key)) break; once.add(key);
          const pal = this.allyOf(user);
          if (e.needsAlly && (!pal || pal.fainted)) { this.fail(); break; }
          this.msg(e.message ? e.message.replaceAll("{name}", user.name).replaceAll("{target}", pal?.name ?? "") : "But nothing happened!");
          break;
        }
        case "giveItem": {
          for (const t of targets) {
            if (!user.item || t.item || t.fainted || !this.itemRemovable(user) || this.data.getItem(user.item).category === "megaStone") { this.fail(); continue; }
            t.item = user.item; user.item = null;
            this.msg(`${t.name} received ${this.data.getItem(t.item).name} from ${user.name}!`);
          }
          break;
        }
        case "turnRetype": {
          if (once.has(key)) break; once.add(key);
          if (!this.turnRetypes.some((r) => r.turn === this.turn && r.from === e.from)) this.turnRetypes.push({ turn: this.turn, from: e.from, to: e.to });
          if (e.message) this.msg(e.message);
          break;
        }
        case "prizeMultiplier": {
          if (once.has(key)) break; once.add(key);
          if (user.side === 0) this.prizeMultiplier = Math.max(this.prizeMultiplier, e.multiplier);
          this.msg(e.message ?? "Everyone is caught up in the happy atmosphere!");
          break;
        }
        case "selfSwitch":
          if (!once.has(key)) { once.add(key); this.selfSwitch = { c: user, passBoosts: e.passSubstitute ? "substitute" : !!e.passBoosts, fleesWild: !!e.fleesWild }; }
          break;
        case "forceSwitch":
          for (const t of targets) {
            if (t.fainted || t === user || this.ended) continue;
            const quiet = move.category !== "status";
            if (t.boss || t.hooks.anchored || this.hasVolatileWith(t, (d) => !!d.anchored)) { if (!quiet) this.fail(); continue; }
            const bfs = this.fieldParts().find((p) => p.mods.blocksForcedSwitches)?.mods.blocksForcedSwitches;
            if (bfs) { if (!quiet) this.msg(bfs.message ? bfs.message.replaceAll("{name}", t.name) : "But it failed!"); continue; }
            if (this.opts.wild) { this.msg(`${t.name} was blown away!`); this.fled = true; this.finish(); return; }
            const side = this.sides[t.side];
            const bench = side.party.map((_, i) => i).filter((i) => !side.party[i].fainted && !side.party[i].isActive);
            if (!bench.length) { if (!quiet) this.fail(); continue; }
            const pickIdx = bench[randInt(this.rng, 0, bench.length - 1)];
            this.msg(`${t.name} was dragged out!`);
            this.doSwitch(side, side.active.indexOf(t), pickIdx);
          }
          break;
        case "heal":
          if (once.has(key)) break; once.add(key);
          {
            const w = this.activeWeather?.id;
            let pct = w && e.weather && w in e.weather ? e.weather[w] : w && e.otherWeather !== undefined ? e.otherWeather : e.percent;
            let rounding = e.rounding;
            for (const [id, tp] of Object.entries(e.terrain ?? {})) if (this.terrainUp([id])) { pct = tp; rounding = "halfDown"; }
            const pals = e.withAllies ? this.ownSide(user).active.filter((x): x is BattleCreature => !!x && x !== user && !x.fainted) : [];
            for (const c of e.target === "target" ? targets.filter((t) => !t.fainted) : [user, ...pals]) {
              if (move.category === "status" && c.hp >= c.maxHp) { this.msg(`${c.name}'s HP is full!`); continue; }
              if (this.hasVolatileWith(c, (d) => !!d.blocksHealing)) { this.fail(); continue; }
              this.healMI(c, rounding === "up" ? Math.ceil(c.maxHp * pct) : rounding === "halfDown" ? modify(c.maxHp, pct) : Math.round(c.maxHp * pct));
              if (c !== user) this.msg(`${c.name}'s HP was restored.`);
            }
          }
          break;
        case "recoil": {
          if (once.has(key)) break;
          const amt = e.percentOfMaxHp ? Math.round(user.maxHp * e.percentOfMaxHp) : damageDealt > 0 ? Math.round(damageDealt * (e.percentOfDamage ?? 0)) : 0;
          if (amt <= 0 && !e.percentOfMaxHp) break;
          once.add(key);
          if ((user.hooks.magicGuard || user.hooks.noRecoil) && !e.percentOfMaxHp) break;
          this.msg(`${user.name} was damaged by recoil!`); this.applyDamage(user, Math.max(1, amt), { indirect: !e.percentOfMaxHp });
          break;
        }
        case "drain": if (!once.has(key) && damageDealt > 0) {
          once.add(key);
          const amt = Math.round(damageDealt * e.percentOfDamage * (this.heldOf(user)?.drainMultiplier ?? 1));
          const ooze = targets.find((t) => t.hooks.drainHurts);
          if (ooze) { this.msg(`${user.name} sucked up the liquid ooze!`); this.applyDamage(user, Math.floor(amt * this.oozeMultiplier(ooze)), { indirect: true }); }
          else this.healMI(user, amt);
        } break;
      }
    }
  }

  /** True if `t`'s types make it immune to `s` (typechart statusImmunities), unless the source ignores that. */
  /** Why a status cannot be given by a side condition or terrain, or null. */
  statusShield(t: BattleCreature, s: MajorStatus, source?: BattleCreature): string | null {
    if (source && source.side !== t.side) {
      for (const [id] of this.ownSide(t).conditions) {
        const d = this.data.sideConditions.get(id);
        if (d?.blocksStatus) return `${t.name} is protected by ${d.name}!`;
      }
    }
    const td = this.terrain && this.data.terrains.get(this.terrain.id);
    if (td?.preventStatus?.includes(s) && this.isGrounded(t)) return `${t.name} is protected by the ${td.name}!`;
    return this.fieldStatusShield(t, s);
  }

  /** A field rule keeps this creature from getting the status or volatile; returns the message. */
  fieldStatusShield(t: BattleCreature, s: MajorStatus | Id): string | null {
    for (const p of this.fieldParts()) for (const si of p.mods.statusImmunities ?? []) {
      if ((si.blocks.includes(s) || (s === "tox" && si.blocks.includes("psn"))) && this.creatureOk(t, si))
        return (si.message ?? "{name} is protected by the {field}!").replaceAll("{name}", t.name).replaceAll("{field}", p.field.name);
    }
    return null;
  }

  /** Someone is locked into a move that keeps everyone awake (Uproar). */
  uproarActive(): boolean {
    return this.allActive().some((c) => !c.fainted && !!c.locked && !!this.data.moves.get(c.locked.moveId)?.lockTurns?.blocksSleep);
  }
  wakeForUproar() {
    for (const c of this.allActive()) if (!c.fainted && c.status === "slp") { c.status = null; this.msg(`${c.name} woke up in the uproar!`); }
  }
  statusImmune(t: BattleCreature, s: MajorStatus, source?: BattleCreature): boolean {
    if (s === "slp" && this.uproarActive()) return true;
    if (this.allyGuardFor(t, source)) return true;
    for (const g of this.ownSide(t).active) if (g && !g.fainted && this.defHooks(source, g).allyStatusImmunities?.some((x) => x === s || (s === "tox" && x === "psn"))) return true;
    if (this.statusShield(t, s, source)) return true;
    const ab = this.defHooks(source, t).statusImmunities;
    if (ab && (ab.includes(s) || (s === "tox" && ab.includes("psn")))) return true;
    for (const w of this.defHooks(source, t).statusImmunitiesWhen ?? []) if (this.condOk(t, w) && (w.blocks.includes(s) || (s === "tox" && w.blocks.includes("psn")))) return true;
    if (source?.hooks.ignoreStatusImmunity || this.statusTypeBypass) return false;
    const im = this.data.typechart.statusImmunities;
    const list = im?.[s] ?? (s === "tox" ? im?.psn : undefined);
    return !!list?.some((ty) => t.types.includes(ty));
  }

  inflictStatus(t: BattleCreature, s: MajorStatus, source?: BattleCreature) {
    if (t.status || t.fainted) return;
    const shield = this.statusShield(t, s, source);
    if (shield) { if (source) this.msg(shield); return; }
    if (this.statusImmune(t, s, source)) { if (source) this.fail(`It doesn't affect ${t.name}...`); return; }
    t.status = s;
    if (s === "slp") { t.sleepTurns = randInt(this.rng, 1, 3); if (t.hooks.earlyBird) t.sleepTurns = Math.floor(t.sleepTurns / 2); }
    if (s === "tox") t.toxicCounter = 0;
    const names: Record<MajorStatus, string> = { brn: "burned", par: "paralyzed", psn: "poisoned", tox: "badly poisoned", slp: "asleep", frz: "frozen", ptr: "petrified" };
    this.msg(`${t.name} is ${names[s]}!`);
    const pp = source?.hooks.onPoisonInflicted;
    if (pp && source !== t && (s === "psn" || s === "tox") && this.currentMoveUser === source && !t.volatiles.has(pp.volatile)) this.addVolatile(source!, t, pp.volatile);
    if (source && source !== t && t.hooks.synchronize && s !== "slp" && s !== "frz" && !source.status && !source.fainted) {
      this.msg(`[${this.abilityName(t)}] ${t.name} passed the status on!`);
      this.inflictStatus(source, s, t);
    }
    const cure = this.heldOf(t)?.curesStatus;
    if ((cure === true || (Array.isArray(cure) && cure.includes(s))) && this.canEatBerry(t)) {
      this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} cured its status!`);
      this.consumeItem(t);
      t.status = null;
    }
  }

  effectConditionMet(cond: string | undefined, user: BattleCreature, t: BattleCreature): boolean {
    const g1 = user.ref.gender, g2 = t.ref.gender;
    switch (cond) {
      case undefined: return true;
      case "oppositeGender": return g1 !== "N" && g2 !== "N" && g1 !== g2;
      case "sameGender": return g1 !== "N" && g1 === g2;
      case "targetFemale": return g2 === "F";
      case "targetMale": return g2 === "M";
      default: return false;
    }
  }

  addVolatile(user: BattleCreature, t: BattleCreature, v: string, turns?: number | [number, number], sub?: { cost: number; hp: number }) {
    v = VOLATILE_ALIASES[v] ?? v;
    const turnCount = (d: number | [number, number] | undefined) => Array.isArray(d) ? randInt(this.rng, d[0], d[1]) : d;
    if (this.defHooks(user, t).volatileImmunities?.includes(v)) {
      if (v !== "flinch") this.msg(`[${this.abilityName(t)}] ${t.name} is unaffected!`);
      return;
    }
    { const why = this.fieldStatusShield(t, v); if (why) { this.msg(why); return; } }
    const def = this.data.volatiles.get(v);
    if (def) {
      if (def.immuneTypes?.some((x) => t.types.includes(x))) { this.fail(`It doesn't affect ${t.name}...`); return; }
      if (def.shieldAs && t !== user) { const why = this.statusShield(t, def.shieldAs as MajorStatus, user); if (why) { this.msg(why); return; } }
      if (def.needsNoStatus && t.status) { this.fail(); return; }
      if (def.needsStatus && t.status !== def.needsStatus && !this.statusWaived(v)) { this.fail(); return; }
      if (def.airborne && this.forcedGrounded(t)) { this.fail(); return; }
      if (def.suppressesAbility && (this.data.abilities.get(t.ability)?.hooks?.cantBeReplaced || this.heldOf(t)?.abilityShield)) { this.fail(); return; }
      if (def.protect || def.endure) {
        if (!this.willAct() || !this.guardHolds(t)) { this.fail(); return; }
      }
    }
    if (def?.onlyIfAirborne) {
      const inAir = !!t.locked?.invulnerable && !!def.endsInvulnerable?.includes(t.locked.invulnerable);
      if (!inAir && this.isGrounded(t)) return;
      if (inAir) t.locked = null;
    }
    if (def?.refreshes && typeof def.duration === "number" && t.volatiles.has(v)) {
      t.volatiles.set(v, turnCount(turns) ?? def.duration);
      if (def.startMessage) this.msg(this.fmtVolatile(def.startMessage, t, def).replace(/\{source\}/g, user.name));
      return;
    }
    if (t.volatiles.has(v)) { this.fail(def?.substitute ? `${t.name} already has a substitute!` : undefined); return; }
    if (v === "infatuation") {
      const g1 = user.ref.gender, g2 = t.ref.gender;
      if (g1 === "N" || g2 === "N" || g1 === g2) { this.fail(); return; }
    }
    let moveName = "";
    if (def?.substitute) {
      const cost = sub ? Math.ceil(t.maxHp * sub.cost) : Math.floor(t.maxHp * def.substitute.costPercent);
      if (t.hp <= cost) { this.msg("But it does not have enough HP left to make a substitute!"); return; }
      t.hp = t.hp - cost;
      t.substituteHp = sub ? Math.floor(t.maxHp * sub.hp) : cost;
    }
    if (def?.disablesLastMove || def?.locksLastMove) {
      const last = t.lastMoveId;
      if (!last || last === this.fallbackMove.id || !t.ref.moves.some((m) => m.id === last && m.pp > 0)) { this.fail(); return; }
      if (def.disablesLastMove) t.disabledMove = last; else t.encoreMove = last;
      moveName = this.data.getMove(last).name;
    }
    const d = def?.duration;
    const fieldTurns = this.fieldParts().reduce<number | undefined>((n, p) => p.mods.volatileTurns?.[v] ?? n, undefined);
    const setTurns = turns ?? (t !== user ? this.heldOf(user)?.volatileTurns?.[v] : undefined) ?? fieldTurns;
    let n = turnCount(setTurns ?? d) ?? -1;
    if (setTurns === undefined && n > 0) {
      const toMove = this.willMove(t);
      if (def?.extraTurnIfMoved && t.activeTurns && !toMove) n++;
      if (def?.shorterIfNotMoved && (toMove || this.currentMoveUser === t)) n--;
    }
    t.volatiles.set(v, n);
    if (def?.critStageIfTypes?.types.some((x) => t.types.includes(x))) t.critTyped.add(v); else t.critTyped.delete(v);
    t.volatileSource.set(v, { c: user, side: user.side, slot: this.sides[user.side].active.indexOf(user), move: this.effectMoveId ?? undefined });
    const text: Record<string, string> = { taunt: "fell for the taunt", torment: "was subjected to torment", infatuation: "fell in love", flinch: "flinched", redirect: "became the center of attention" };
    if (def?.startMessage !== undefined) { if (def.startMessage) this.msg(this.fmtVolatile(def.startMessage, t, def).replace(/\{move\}/g, moveName).replace(/\{source\}/g, user.name)); }
    else if (v !== "flinch") this.msg(`${t.name} ${text[v] ?? `is affected by ${v}`}!`);
    if (t !== user && !user.fainted && !user.volatiles.has(v) && this.heldOf(t)?.sharesVolatiles?.includes(v)) {
      this.msg(`${t.name}'s ${this.data.getItem(t.item!).name} activated!`);
      this.addVolatile(t, user, v);
    }
    if (this.heldOf(t)?.curesVolatiles?.includes(v) && this.canEatBerry(t)) {
      this.msg(`${t.name} used its ${this.data.getItem(t.item!).name}!`);
      this.consumeItem(t);
      this.endVolatile(t, v);
    }
  }

  // ------------------------------------------------------------------ items / capture / run
  useItem(side: Side, itemId: Id, partyIndex: number) {
    const item = this.data.getItem(itemId);
    const c = side.party[partyIndex];
    if (!c || !item.heal) return;
    if (item.heal.revive) {
      // only a fainted creature that is not holding a place on the field
      if (!c.fainted || side.active.includes(c)) { this.msg("It won't have any effect."); return; }
      c.hp = Math.max(1, Math.floor(c.maxHp * (item.heal.percent ?? 0.5)));
      c.status = null;
      this.msg(`${c.name} was revived!`);
      return;
    }
    if (c.fainted) { this.msg("It won't have any effect."); return; }
    if (item.heal.hp) this.heal(c, item.heal.hp);
    if (item.heal.percent) this.heal(c, c.maxHp * item.heal.percent);
    if (item.heal.cureStatus) c.status = null;
    this.msg(`Used ${item.name} on ${c.name}.`);
  }

  /** Simplified capture: chance = (3M - 2H) * catchRate * ballRate * statusBonus / (3M * 255). */
  captureChance(target: BattleCreature, ballRate: number): number {
    const cr = target.species.catchRate ?? 45;
    const statusBonus = target.status === "slp" || target.status === "frz" ? 2.5 : target.status ? 1.5 : 1;
    const a = ((3 * target.maxHp - 2 * target.hp) * cr * ballRate * statusBonus) / (3 * target.maxHp);
    return Math.min(1, a / 255);
  }
  tryCapture(_user: BattleCreature, itemId: Id) {
    if (!this.opts.wild) { this.msg("You can't capture another trainer's creature!"); return; }
    const target = this.sides[1].active.find((c) => c && !c.fainted);
    const rate = this.data.getItem(itemId).capture?.rate ?? 1;
    if (!target) return;
    if (target.boss && !target.boss.capturable) { this.msg("It can't be caught!"); return; }
    if (target.shields > 0) { this.msg(`${target.name} is shielded and can't be caught yet!`); return; }
    if (this.rng.next() < this.captureChance(target, rate)) {
      this.msg(`Caught! ${target.name.replace("Foe ", "")} joined you.`);
      target.ref.item = target.item; // a knocked-off or used-up item stays gone
      target.resetOnSwitchOut();
      if (target.boss) this.releaseBoss(target);
      this.captured = target.ref;
      this.finish(); this.winner = 0;
    } else { this.msg("Oh no! It broke free!"); this.failedBall ??= itemId; }
  }
  /** A caught boss keeps its level and nickname but loses battle-only boss changes. */
  releaseBoss(c: BattleCreature) {
    if (c.originalMoves) c.ref.moves = c.originalMoves;
    c.ref.item = null;
    c.ref.evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
    c.ref.hp = Math.min(c.ref.hp, calcStats(this.data, c.ref).hp);
  }
  /** True when the foe side has a boss: no running. */
  get isBossBattle() { return this.sides[1].party.some((c) => c.boss); }

  tryRun(c: BattleCreature) {
    if (!this.opts.wild) { this.msg("There's no running from a trainer battle!"); return; }
    if (this.isBossBattle) { this.msg("You can't run from this fight!"); return; }
    if (!c.hooks.alwaysEscape && !this.heldOf(c)?.alwaysEscape && !this.canSwitchOut(c)) { this.msg("Can't escape!"); return; }
    const foe = this.sides[1].active.find((x) => x && !x.fainted);
    // the games' escape formula: faster always escapes; otherwise odds grow with each failed attempt
    this.runAttempts++;
    const odds = foe ? Math.floor((this.speed(c) * 128) / Math.max(1, this.speed(foe))) + 30 * (this.runAttempts - 1) : 256;
    if (!foe || c.hooks.alwaysEscape || this.heldOf(c)?.alwaysEscape || this.speed(c) >= this.speed(foe) || odds > 255 || randInt(this.rng, 0, 255) < odds) {
      this.msg("Got away safely!"); this.fled = true; this.finish();
    } else this.msg("Couldn't get away!");
  }

  // ------------------------------------------------------------------ end of turn
  /** Moody: a random stat that can still rise goes up 2, then a different one that can still fall goes down 1. */
  moody(c: BattleCreature) {
    const keys = ["atk", "def", "spa", "spd", "spe"] as const;
    const ups = keys.filter((k) => c.boosts[k] < 6);
    const up = ups.length ? ups[randInt(this.rng, 0, ups.length - 1)] : null;
    const downs = keys.filter((k) => k !== up && c.boosts[k] > -6);
    const down = downs.length ? downs[randInt(this.rng, 0, downs.length - 1)] : null;
    const st: Partial<Record<BoostKey, number>> = {};
    if (up) st[up] = 2;
    if (down) st[down] = -1;
    if (up || down) this.boost(c, st);
  }

  /** Healing Wish and Lunar Dance waiting for a creature in that position that can use them. */
  healingWishes: { side: SideId; slot: number; restorePp: boolean; message: string; stats?: Partial<Record<BoostKey, number>> }[] = [];
  /** Delayed heals (Wish) waiting on a position. */
  wishes: { side: SideId; slot: number; from: string; amount: number; turns: number }[] = [];
  /** Counts down delayed heals; one that is due heals whoever stands in that position now. */
  landWishes() {
    for (const w of [...this.wishes]) {
      if (--w.turns > 0) continue;
      this.wishes.splice(this.wishes.indexOf(w), 1);
      const t = this.sides[w.side].active[w.slot];
      if (!t || t.fainted || t.hp >= t.maxHp) continue;
      this.msg(`${w.from}'s wish came true!`);
      this.healMI(t, w.amount);
    }
  }
  /** Counts down delayed attacks; one that is due hits whoever stands in that position now. */
  landFutureAttacks() {
    for (const f of [...this.futureAttacks]) {
      if (--f.turns > 0) continue;
      this.futureAttacks.splice(this.futureAttacks.indexOf(f), 1);
      const t = this.sides[f.side].active[f.slot];
      if (!t || t.fainted) continue;
      const move = this.data.getMove(f.moveId);
      this.msg(`${t.name} took the ${move.name} attack!`);
      if (!this.accuracyCheck(f.user, t, move.accuracy, move)) { this.msg(`${f.user.name}'s attack missed ${t.name}!`); continue; }
      const crit = this.rollCrit(move.critRate, f.user, t);
      const roll = this.fieldRoll(randInt(this.rng, 0, 15));
      const { damage, eff } = this.computeDamage(f.user, t, move, { moveType: f.type, power: move.power, spread: false, crit, roll, ignoreTypeChart: false });
      if (eff === 0) { this.msg(`It doesn't affect ${t.name}...`); continue; }
      if (crit) this.msg("A critical hit!");
      if (eff > 1) this.msg("It's super effective!");
      if (eff < 1) this.msg("It's not very effective...");
      if (this.subBlocks(f.user, t, move)) this.hitSubstitute(t, damage);
      else this.applyDamage(t, damage, { source: f.user });
    }
  }

  /**
   * End of turn. Every effect has its place (`at`; volatiles, side conditions and pseudo-weathers name theirs in the data as
   * turnEnd). Within one place faster creatures go first, then `sub` decides. What runs out ends in its place, without acting.
   */
  endOfTurn() {
    this.chained.clear();
    for (const s of this.sides) for (const c of s.party) if (c.carriedBy && !(c.carriedBy.locked?.kind === "charge" && c.carriedBy.isActive && !c.carriedBy.fainted)) c.carriedBy = null;
    this.comboWaiting.clear();
    const order = this.bySpeed(), spe = new Map(order.map((c) => [c, this.turnSpeed(c)]));
    const hpAtStart = new Map(order.map((c) => [c, c.hp]));
    // a step that returns true only ran something out: whoever that takes down (Perish Song) waits for the next step to be dealt with
    const steps: { at: number; sub: number; spe: number; c: BattleCreature | null; run: () => unknown }[] = [];
    const all = (at: number, sub: number, run: () => unknown) => steps.push({ at, sub, spe: 0, c: null, run });
    const one = (c: BattleCreature, at: number, sub: number, run: () => unknown) => steps.push({ at, sub, spe: spe.get(c)!, c, run });
    all(1, 0, () => this.weatherTurnEnd(order));
    all(3, 0, () => this.landFutureAttacks());
    all(4, 0, () => this.landWishes());
    all(5.2, 0, () => this.fieldTurnEnd(order));
    for (const c of order) {
      one(c, 5, 0, () => this.sideTurnEnd(c));
      one(c, 5.3, 0, () => this.recoverTurnEnd(c));
      one(c, 9, 0, () => this.poisonTurnEnd(c));
      one(c, 10, 0, () => this.burnTurnEnd(c));
      one(c, 25, 0, () => { if (c.typeRestore) { c.typeOverride = c.typeRestore.types; c.addedType = c.typeRestore.added; c.typeRestore = null; } });
      one(c, 28, 1, () => this.lockTurnEnd(c));
      one(c, 28, 2, () => this.abilityTurnEnd(c));
      one(c, 28, 3, () => this.orbTurnEnd(c));
      one(c, 29, 0, () => this.formTurnEnd(c));
      one(c, 100, 0, () => {
        if (c.rampageOver && c.status !== "slp" && !c.volatiles.has("confusion")) this.addVolatile(c, c, "confusion");
        c.rampageOver = false;
      });
      for (const v of c.volatiles.keys()) one(c, this.data.volatiles.get(v)?.turnEnd ?? 100, 0, () => this.volatileTurnEnd(c, v));
    }
    const tick = (m: Map<Id, number>, id: Id, name: string, silent = false) => {
      const t = m.get(id);
      if (t === undefined || t < 0) return;
      if (t <= 1) { m.delete(id); if (!silent) this.msg(`${name} ended.`); } else m.set(id, t - 1);
    };
    for (const side of this.sides) for (const id of side.conditions.keys()) {
      const d = this.data.sideConditions.get(id);
      all(26, d?.turnEnd ?? 50, () => tick(side.conditions, id, d?.name ?? id, !!d?.silentEnd));
    }
    for (const id of this.pseudo.keys()) { const d = this.data.pseudo.get(id); all(27, d?.turnEnd ?? 50, () => tick(this.pseudo, id, d?.name ?? id)); }
    all(27.7, 0, () => this.fieldTick());
    steps.sort((x, y) => x.at - y.at || y.spe - x.spe || x.sub - y.sub);
    for (const st of steps) {
      if (st.c && (st.c.fainted || !st.c.isActive)) continue;
      this.faintHold++;
      let ranOut: unknown;
      try { ranOut = st.run(); } finally { this.faintHold--; }
      if (ranOut === true) continue;
      this.processFaints();
      this.checkEnd();
      if (this.ended) return;
    }
    this.processFaints();
    this.checkEnd();
    if (this.ended) return;
    for (const s of this.sides) for (const c of s.party) if (c.guardTurn !== this.turn) c.protectStreak = 0;
    this.syncWeatherTypes();
    this.update();
    for (const c of order) this.exitIfHurt(c, hpAtStart.get(c)!);
    this.runEjects();
  }
  /** A creature whose ability makes it leave (Emergency Exit) once its HP has fallen past the mark since it was `before`. */
  private exitIfHurt(c: BattleCreature, before: number) {
    const so = c.hooks.switchOutBelow;
    if (so && !c.fainted && c.isActive && before > c.maxHp * so && c.hp <= c.maxHp * so) this.queueEject({ holder: c, ability: true });
  }
  /** The weather counts down; while it lasts it hurts creatures and feeds weather abilities (Rain Dish, Solar Power). */
  private weatherTurnEnd(order: BattleCreature[]) {
    if (this.weather && this.weather.turns > 0 && --this.weather.turns === 0) {
      this.msg(`${this.data.weather.get(this.weather.id)?.name ?? "The weather"} subsided.`);
      this.weather = null;
      this.syncWeatherTypes();
    }
    const w = this.activeWeather && this.data.weather.get(this.activeWeather.id);
    if (!w) return;
    let pct = w.endOfTurnDamagePercent ?? 0;
    if (pct) for (const p of this.fieldParts()) pct = p.mods.weatherDamage?.[w.id] ?? pct;
    for (const c of order) {
      if (c.fainted) continue;
      this.residualHooks(c, "weather");
      if (!pct || c.fainted || c.hooks.magicGuard || w.immuneTypes?.some((t) => c.types.includes(t)) || this.heldOf(c)?.weatherImmune) continue;
      this.msg(`${c.name} is buffeted by the ${w.name}!`);
      this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * pct)), { indirect: true });
    }
    this.update();
  }
  /** Damage from conditions on the creature's side (Sea of Fire). */
  private sideTurnEnd(c: BattleCreature) {
    for (const [id] of this.ownSide(c).conditions) {
      const r = this.data.sideConditions.get(id)?.residual;
      if (!r || c.fainted || c.hooks.magicGuard || r.immuneTypes?.some((t) => c.types.includes(t))) continue;
      this.msg(r.message.replaceAll("{name}", c.name));
      this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * r.damagePercent)), { indirect: true });
    }
  }
  /** What the field does each turn: its rules, swallowed hazards, timed events and pending changes. */
  private fieldTurnEnd(order: BattleCreature[]) {
    const terr = this.terrain && this.data.terrains.get(this.terrain.id);
    for (const p of this.fieldParts()) for (const rule of p.mods.endOfTurn ?? []) this.applyFieldRule(rule, p.field.name, order);
    this.burstSwallowedHazards(order);
    if (terr) {
      const phaseId = this.currentPhase()?.id;
      for (const ev of terr.events ?? []) {
        const first = ev.firstTurn ?? ev.every;
        if (ev.every > 0 && this.turn >= first && (this.turn - first) % ev.every === 0 && (!ev.phase || ev.phase === phaseId)) this.applyFieldRule(ev, terr.name, order);
      }
    }
    this.runPendingFieldChanges();
    this.weatherTransition();
  }
  /** The field, its overlay and its phase count down. */
  private fieldTick() {
    const terr = this.terrain && this.data.terrains.get(this.terrain.id);
    if (this.overlay && this.overlay.turns > 0 && --this.overlay.turns === 0) {
      this.msg(`${this.data.terrains.get(this.overlay.id)?.name ?? "The overlay"} faded.`);
      this.overlay = null;
      this.fieldMoveCache.clear();
    }
    if (this.terrain && this.terrain.turns > 0 && --this.terrain.turns === 0) this.endField();
    if (this.terrain && this.terrain.id === terr?.id && terr.phases?.length && this.terrain.phaseLeft !== undefined) {
      if (--this.terrain.phaseLeft <= 0) {
        this.terrain.phase = ((this.terrain.phase ?? 0) + 1) % terr.phases.length;
        const ph = terr.phases[this.terrain.phase];
        this.terrain.phaseLeft = ph.turns;
        this.msg(ph.message ?? `${ph.name} began.`);
      }
    }
  }
  /** onResidual hooks by when they act: with the weather, while creatures recover, or late (Speed Boost). */
  private residualHooks(c: BattleCreature, when: "weather" | "recover" | "late") {
    for (const r of c.hooks.onResidual ?? []) {
      const heals = r.healPercent !== undefined || r.damagePercent !== undefined;
      if (when !== (heals && r.weather ? "weather" : heals || r.cureStatusChance ? "recover" : "late")) continue;
      if (c.fainted || !this.condOk(c, r) || (when === "late" && !c.activeTurns)) continue;
      if (r.healPercent && c.hp < c.maxHp) { this.heal(c, c.maxHp * frac(r.healPercent)); this.msg(r.message ? r.message.replaceAll("{name}", c.name) : `[${this.abilityName(c)}] ${c.name} restored HP.`); }
      if (r.damagePercent && !c.hooks.magicGuard) {
        this.msg(r.message ? r.message.replaceAll("{name}", c.name) : `[${this.abilityName(c)}] ${c.name} was hurt!`);
        this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * frac(r.damagePercent))), { indirect: true });
      }
      if (r.cureStatusChance && c.status && chance(this.rng, r.cureStatusChance / 100)) {
        c.status = null;
        this.msg(`[${this.abilityName(c)}] ${c.name} cured its status!`);
        if (r.onCure?.healPercent && c.hp < c.maxHp) this.heal(c, c.maxHp * frac(r.onCure.healPercent));
        if (r.onCure?.stats) this.boost(c, r.onCure.stats);
      }
      if (r.stats) this.boost(c, r.stats);
      if (r.volatile && !c.fainted && !c.volatiles.has(r.volatile)) this.addVolatile(c, c, r.volatile);
    }
  }
  /** Shed Skin and its kind, Healer, then Leftovers and Black Sludge. */
  private recoverTurnEnd(c: BattleCreature) {
    this.residualHooks(c, "recover");
    const healer = c.hooks.healsAllyStatusChance, pal = this.allyOf(c);
    if (healer && pal?.status && chance(this.rng, healer / 100)) { pal.status = null; this.msg(`[${this.abilityName(c)}] ${c.name} cured ${pal.name}'s status!`); }
    const hh = this.heldOf(c);
    if (hh?.endOfTurnHealPercent) this.itemTurnEnd(c, hh);
  }
  private itemTurnEnd(c: BattleCreature, hh: NonNullable<ItemDef["held"]>) {
    const name = this.data.getItem(c.item!).name, healsThis = !hh.endOfTurnHealTypes || hh.endOfTurnHealTypes.some((t) => c.types.includes(t));
    if (hh.endOfTurnHealPercent && healsThis && c.hp < c.maxHp) {
      this.healMI(c, c.maxHp * hh.endOfTurnHealPercent);
      this.msg(`${c.name} restored a little HP using its ${name}.`);
    } else if (hh.endOfTurnDamagePercent && !healsThis && !c.hooks.magicGuard) {
      this.msg(`${c.name} is hurt by its ${name}!`);
      this.applyDamage(c, Math.max(1, Math.floor(c.maxHp * hh.endOfTurnDamagePercent)), { indirect: true });
    }
  }
  private poisonTurnEnd(c: BattleCreature) {
    if (c.status !== "psn" && c.status !== "tox") return;
    if (c.status === "tox") c.toxicCounter = Math.min(15, c.toxicCounter + 1);
    if (c.hooks.poisonHeal) {
      if (c.hp < c.maxHp) { this.heal(c, Math.max(1, Math.floor(c.maxHp / 8))); this.msg(`[${this.abilityName(c)}] ${c.name} restored HP.`); }
    } else if (!c.hooks.magicGuard) {
      this.msg(`${c.name} is hurt by poison!`);
      this.applyDamage(c, c.status === "psn" ? Math.max(1, Math.floor(c.maxHp / 8)) : Math.max(1, Math.floor(c.maxHp / 16)) * c.toxicCounter, { indirect: true });
    }
  }
  private burnTurnEnd(c: BattleCreature) {
    if (c.status !== "brn" || c.hooks.magicGuard) return;
    this.msg(`${c.name} is hurt by its burn!`);
    let mult = c.hooks.burnDamageMultiplier ?? 1;
    for (const p of this.fieldParts()) mult *= p.mods.burnDamageMultiplier ?? 1;
    const dmg = Math.floor(Math.max(1, Math.floor(c.maxHp / 16)) * mult);
    if (dmg > 0) this.applyDamage(c, dmg, { indirect: true });
  }
  /** The creature is locked into a move that keeps counting down whatever happens to it (Uproar). */
  private lockRunsOn(c: BattleCreature) { return !!c.locked && !!this.data.moves.get(c.locked.moveId)?.lockTurns?.runsOn; }
  /** A lock that runs on whether or not the move gets through (Uproar) counts down here. */
  private lockTurnEnd(c: BattleCreature) {
    const lt = c.locked ? this.data.moves.get(c.locked.moveId)?.lockTurns : undefined;
    if (!lt?.runsOn || !c.locked) return;
    const over = --c.locked.turns <= 0, line = over ? lt.endMessage : lt.continueMessage;
    if (over) c.locked = null;
    if (line) this.msg(line.replaceAll("{name}", c.name));
  }
  /** Abilities that act late in the turn: Speed Boost, Moody, Bad Dreams, Harvest, Cud Chew, Pickup, Ball Fetch. */
  private abilityTurnEnd(c: BattleCreature) {
    this.residualHooks(c, "late");
    if (c.fainted) return;
    if (c.hooks.moody) this.moody(c);
    if (c.hooks.randomBoostEachTurn) {
      const keys = (["atk", "def", "spa", "spd", "spe", "acc", "eva"] as const).filter((k) => c.boosts[k] < 6);
      if (keys.length) this.boost(c, { [keys[randInt(this.rng, 0, keys.length - 1)]]: 1 });
    }
    if (c.hooks.randomTypeEachTurn) this.setRandomType(c);
    const bd = c.hooks.damagesSleepingFoes;
    if (bd) for (const f of this.foeSide(c).active) {
      if (!f || f.fainted || f.status !== "slp" || f.hooks.magicGuard) continue;
      this.msg(`[${this.abilityName(c)}] ${f.name} is tormented!`);
      this.applyDamage(f, Math.max(1, Math.floor(f.maxHp * bd)), { indirect: true });
    }
    const rg = c.hooks.regrowBerry;
    if (rg && !c.item && c.lastBerry) {
      const always = !!this.activeWeather && !!rg.alwaysInWeather?.includes(this.activeWeather.id);
      if (always || chance(this.rng, rg.chance / 100)) {
        c.item = c.lastBerry;
        this.msg(`[${this.abilityName(c)}] ${c.name} harvested one ${this.data.items.get(c.item)?.name ?? c.item}!`);
      }
    }
    if (c.cudChew && --c.cudChew.turns <= 0) { const id = c.cudChew.item; c.cudChew = null; this.eatBerryAgain(c, id); }
    if (c.hooks.picksUpItems && !c.item) {
      const from = this.allActive().filter((o) => o !== c && o.lastConsumed && o.itemUsedTurn === this.turn);
      if (from.length) {
        const o = from.length === 1 ? from[0] : from[randInt(this.rng, 0, from.length - 1)];
        c.item = o.lastConsumed; o.lastConsumed = null;
        this.msg(`[${this.abilityName(c)}] ${c.name} found one ${this.data.getItem(c.item!).name}!`);
      }
    }
    if (c.hooks.fetchesFailedBall && !c.item && c.side === 0 && this.failedBall && !this.ballFetched) {
      c.item = this.failedBall; this.ballFetched = true;
      this.msg(`[${this.abilityName(c)}] ${c.name} found a ${this.data.getItem(c.item).name}!`);
    }
  }
  /** Items that act last: Sticky Barb, Flame Orb, Toxic Orb. */
  private orbTurnEnd(c: BattleCreature) {
    const hh = this.heldOf(c);
    if (hh?.endOfTurnDamagePercent && !hh.endOfTurnHealPercent) this.itemTurnEnd(c, hh);
    const orb = hh?.endOfTurnStatus;
    if (orb && !c.fainted && !c.status && !this.statusImmune(c, orb)) {
      this.msg(`${c.name}'s ${this.data.getItem(c.item!).name} activated!`);
      this.inflictStatus(c, orb);
    }
  }
  /** Abilities that change the holder's form or mode as the turn ends (Zen Mode, Schooling, Hunger Switch). */
  private formTurnEnd(c: BattleCreature) {
    this.checkThreshold(c, "turnEnd");
    if (c.hooks.fixedAltMode) this.holdAltMode(c);
    if (c.hooks.alternatesMode && !c.terastallized) {
      c.altMode = !c.altMode;
      const mf = c.hooks.altModeForm ? c.resolveForm(c.altMode ? c.hooks.altModeForm : "base") : null;
      if (mf && mf !== c.formId && !c.megaEvolved) c.changeForm(mf, false);
    }
  }

  // ------------------------------------------------------------------ fainting / end
  /** Ends the battle and undoes battle-only changes to the creatures' lasting data (Mimic). */
  finish() {
    this.ended = true;
    for (const side of this.sides) for (const c of side.party) {
      c.restoreMimicked();
      // back in its own form it keeps the HP it has, up to that form's maximum
      if (c.formId !== c.ref.speciesId) c.ref.hp = Math.min(c.ref.hp, calcStats(this.data, c.ref).hp);
    }
  }
  checkEnd() {
    if (this.ended) return;
    const out0 = this.sides[0].party.every((c) => c.fainted);
    const out1 = this.sides[1].party.every((c) => c.fainted);
    if (out0 || out1) {
      this.finish();
      this.winner = out1 && !out0 ? 0 : out0 && !out1 ? 1 : this.lastFainted ? this.lastFainted.side : (this.sides[1].party.some((c) => c.fainted) ? 0 : 1);
      this.msg(this.winner === 0 ? "You won the battle!" : "You were defeated...");
    }
  }

  /** Active slots on `side` that hold a fainted creature while a healthy bench creature exists. */
  pendingReplacements(side: SideId): number[] {
    const s = this.sides[side];
    const bench = s.party.filter((c) => !c.fainted && !s.active.includes(c));
    const slots: number[] = [];
    s.active.forEach((c, i) => { if ((!c || c.fainted) && slots.length < bench.length) slots.push(i); });
    return slots;
  }
  benchFor(side: SideId): number[] {
    const s = this.sides[side];
    return s.party.map((c, i) => i).filter((i) => !s.party[i].fainted && !s.active.includes(s.party[i]));
  }
  replace(side: SideId, slot: number, partyIndex: number) {
    const s = this.sides[side];
    const c = s.party[partyIndex];
    if (!c || c.fainted || s.active.includes(c)) throw new Error("Invalid replacement");
    const old = s.active[slot];
    if (old) old.resetOnSwitchOut();
    s.active[slot] = c;
    this.disguise(c);
    this.msg(`${c.name} was sent out!`);
    this.onEntry(c);
    this.checkEnd();
  }
  autoReplace(side: SideId) {
    for (const slot of this.pendingReplacements(side)) {
      const bench = this.benchFor(side);
      if (bench.length) this.replace(side, slot, bench[0]);
    }
  }
}

export type { MoveEffect };
