/** Shapes shared by the battle files. */
import type { Creature } from "../core/creature";
import type { Rng } from "../core/rng";
import type { AbilityHooks, BossDef, FieldModifiers, Id, MoveDef, TerrainDef, TrainerDef } from "../core/types";
import type { Battle } from "./battle";
import type { BattleCreature } from "./creature";

export type Format = "singles" | "doubles";
export type SideId = 0 | 1;
export interface SlotRef { side: SideId; slot: number }
export type Action =
  | { kind: "move"; slot: number; moveIndex: number; target?: SlotRef; mega?: boolean; z?: boolean; tera?: boolean; switchTo?: number }
  | { kind: "switch"; slot: number; partyIndex: number }
  /** partyIndex: whom it is for; moveIndex: which of its moves (Ether). */
  | { kind: "item"; slot: number; itemId: Id; partyIndex: number; moveIndex?: number }
  /** A ball takes up the whole side's turn. target: at whom, if there is a choice. */
  | { kind: "capture"; slot: number; itemId: Id; target?: SlotRef }
  | { kind: "run"; slot: number }
  /** The trainer calls out to the creature instead of having it do something. */
  | { kind: "call"; slot: number };
/** What a creature does ahead of its move, as an entry of its own in the turn's order. */
export type Prepare = { kind: "prepare"; slot: number; what: "mode" | "mega" | "tera" | "ready" };
/**
 * One entry of a turn's action order. order: which part of the turn it belongs to (ORDER); edge: the nudge inside its priority bracket
 * (Quick Claw, Stall); at: who stood where a move was aimed as the turn began; stuck: a switch that wasn't possible as the turn began.
 */
export type TurnEntry = { a: Action | Prepare; c: BattleCreature; side: Side; order: number; stuck?: boolean; edge: number; prio: number; spe: number; tie: number; at?: BattleCreature | null };
/** One trainer's part of a side: its creatures (BattleCreature.team), its bag, and what a trainer can do only once in a battle. */
export interface Team {
  trainer?: TrainerDef;
  /** What the trainer has left to use (the player's bag is the game's business). */
  items: Id[];
  megaUsed: boolean;
  burstUsed: boolean;
  zUsed: boolean;
  teraUsed: boolean;
}
export interface Side {
  id: SideId;
  party: BattleCreature[];
  active: (BattleCreature | null)[];
  /** One trainer (or none: wild creatures), or the two of a tag battle: the first has the left place, the second the right one. */
  teams: Team[];
  hazards: Map<Id, number>; // hazard id -> layers
  conditions: Map<Id, number>; // side condition id -> turns left
  /** Turn on which a creature on this side last fainted (Retaliate); -1 if none. */
  lastFaintTurn: number;
  /** A swapPositions castle has been used by this side. */
  castled?: boolean;
}
/** The second trainer of a side in a tag battle. Its creatures follow the first one's in that side's party, from this index on. */
export interface Partner { trainer: TrainerDef; from: number }
export interface BattleOptions {
  format: Format;
  rng: Rng;
  wild?: boolean;
  foeTrainer?: TrainerDef;
  /** Tag battles (doubles): who fights at the player's side, by its own lights, and who beside the foe's trainer. */
  partner?: Partner;
  foePartner?: Partner;
  levelCap?: number;
  /** Boss definitions for the foe party by index (wild bosses). Trainer slots use TrainerMon.boss. */
  foeBosses?: (BossDef | null)[];
  /** The creatures behind their BossDef.helpers, by the foe party index of the boss: each that comes is a copy of one of these. */
  helpers?: (Creature[] | null)[];
  /** Starting field conditions (e.g. a map-wide Confluence field). */
  startTerrain?: Id;
  startWeather?: Id;
  /** Party members that did not battle get half the exp (the later games' Exp. Share). */
  expShare?: boolean;
  /** Which sides may Terastallize this battle (player: a Tera Orb; trainers: an ace marked `terastallize`). */
  teraAllowed?: [boolean, boolean];
  /** The AI Terastallizes any creature it can, not only ones its trainer marked (test and conformance runs). */
  aiTerastallizesAll?: boolean;
  /** The player says who comes in when one of theirs leaves in the middle of a turn (U-turn, Eject Button, Emergency Exit): the turn stops,
   *  `pendingReplacements(0)` names the slot and `replace` carries the turn on. Without this the first creature able to fight comes in. */
  asksWhoComesIn?: boolean;
  /** Battle style "shift": when the other trainer of a single battle is about to send in its next creature, the player may switch first
   *  (`offer`, answered with `shift`). Without this the battle just goes on ("set"). */
  offersShift?: boolean;
  /** Crests each side has that work without being held (item ids). */
  crests?: [Id[], Id[]];
  /** Items the foe's side can use, besides its trainer's own. */
  foeItems?: Id[];
  /** For balls: the species (dex numbers) the player has caught so far, what kind of place this is ("dark", "water", "fishing"), whether
   *  trainers' Shadow creatures can be taken, and how many times as likely critical captures are. */
  caught?: Id[];
  places?: string[];
  snags?: boolean;
  criticalCapture?: number;
}
/** A delayed attack waiting to land on a position (Future Sight). auto: sent by an ability, next to any other. */
export interface DelayedAttack { side: SideId; slot: number; user: BattleCreature; moveId: Id; type: string; turns: number; auto?: boolean }
/** A delayed heal waiting on a position (Wish). */
export interface DelayedHeal { side: SideId; slot: number; from: string; amount: number; turns: number }
/** A creature that leaves once the current action is over. */
export interface Exit {
  holder: BattleCreature; how: "move" | "ability" | "button" | "pack";
  /** Whose hit set it off. */
  by?: BattleCreature;
  /** Baton Pass and Shed Tail: what the next creature takes over. */
  pass?: boolean | "substitute";
  fleesWild?: boolean;
  /** Who was picked to come in (party index), when that was settled with the move. */
  to?: number;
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
  /** A substitute takes the hit: the target's berry doesn't weaken it. */
  sub?: boolean;
  /** Further multipliers on the power (the move's own conditions, a changed type, a splash) and on the damage. */
  mods?: number[];
  damageMods?: number[];
}
/** One block of field effects: the field itself, its current phase, or an overlay. */
export interface FieldPart { mods: FieldModifiers; field: TerrainDef; grounded: boolean; isOverlay: boolean }
/** A move being used, kept until it finishes so the field can react to it. */
export interface FieldTrigger {
  user: BattleCreature; move: MoveDef; type: string; used?: boolean;
  transition: ReturnType<Battle["fieldTransition"]>;
}
/** A move while it is carried out on its targets. */
export interface MoveUse {
  user: BattleCreature; move: MoveDef; type: string; powerMult: number; ignoreTypeChart: boolean;
  /** Aimed at more than one creature: each takes 0.75x. */
  spread: boolean;
  /** It works while the user sleeps (Snore, or a move Sleep Talk called). */
  whileAsleep: boolean;
  /** Damage done so far to creatures, and to substitutes. */
  dealt: number; subDealt: number;
  landed: boolean; ko: boolean;
  /** The field's line about the move has been said; the HP the move costs has been paid. */
  fieldSaid: boolean; paid: boolean;
  /** The power of a second hit by Parental Bond, settled before the first (the touch can cost the user its ability). */
  bond?: number;
  /** The user's multiplyHits rule that applies. */
  many?: NonNullable<AbilityHooks["multiplyHits"]>[number];
  /** How many hits it came to; how many turns of a move that goes on for several they count for. */
  count?: number;
  turns?: number;
  /** Effects on the user that have happened: once per move. */
  once: Set<string>;
  /** The targets its last hit struck themselves (not a substitute). */
  struck: Strike[];
}
/** One target of a move, and what the hit being carried out does to it. */
export interface Strike {
  t: BattleCreature;
  /** Power scale for this target: a protection that was only pierced, a splash. */
  scale: number;
  /** A guard let the move through: the share of the damage that is left, and the guard, which still answers a touch. */
  share: number; guard: string | null;
  /** A substitute takes this hit. */
  sub: boolean;
  damage: number; eff: number; crit: boolean; veil: string | null;
  /** The move heals the target by this much instead (Pollen Puff on an ally, Present). */
  heals: number | null;
  /** The hit did something, and the HP it took from the creature itself (0 counts; null: it didn't get to it). */
  landed: boolean; dealt: number | null;
  /** Its HP right after the last damage, and all the damage the move has done to it. */
  after: number; total: number;
}
/** When in a damaging move an effect happens (phaseOf). all: to the whole field, once a creature was hit, even if that one fainted. */
export type EffectPhase = "hit" | "all" | "self" | "chance" | "drag" | "after" | "end" | "none";
/** Damage a foe's move did, and the slot the foe was in. */
export interface HitRecord { amount: number; side: SideId; slot: number }
