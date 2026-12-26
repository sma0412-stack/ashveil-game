import type { Creature } from "../core/creature";
import type { GameData } from "../core/data";
import type { Rng } from "../core/rng";
import type { AbilityHooks, BoostKey, FieldChange, FieldCounter, FieldRole, Id, ItemDef, MoveDef, StageEvent, TrainerDef, TrainerMon } from "../core/types";
import { abilities } from "./abilities";
import { bag } from "./bag";
import { BattleCreature } from "./creature";
import { damage } from "./damage";
import { effects } from "./effects";
import { faints } from "./faints";
import { fields } from "./fields";
import { hits } from "./hits";
import { items } from "./items";
import { moves } from "./moves";
import type { Book } from "./outlook";
import { shadow } from "./shadow";
import { switching } from "./switching";
import { turn } from "./turn";
import type { Action, BattleOptions, DelayedAttack, DelayedHeal, Exit, FieldPart, FieldTrigger, Format, Partner, Side, SideId, Team, TurnEntry } from "./types";
import { FALLBACK_MOVE, tr } from "./util";
import { zmoves } from "./zmoves";

export { BattleCreature } from "./creature";
export { modify } from "./util";
export type { Action, BattleOptions, DamageContext, Format, Side, SideId, SlotRef } from "./types";

export interface Battle extends BattleParts {}
type BattleParts = typeof hits & typeof damage & typeof abilities & typeof switching & typeof fields & typeof items & typeof effects & typeof moves & typeof faints & typeof turn & typeof zmoves & typeof shadow & typeof bag;
export class Battle {
  sides: [Side, Side];
  weather: { id: Id; turns: number } | null = null; // turns -1 = permanent
  futureAttacks: DelayedAttack[] = [];
  /** Active field. `phase`/`phaseLeft` track cycling fields (index into the def's phases, ticks left). */
  terrain: { id: Id; turns: number; phase?: number; phaseLeft?: number; below?: Id } | null = null;
  /** A field laid over the active one (terrain moves on top of another field); its `overlay` effects apply. */
  overlay: { id: Id; turns: number } | null = null;
  /** Permanent fields covered by a timed one; the last comes back when the timed one ends. */
  fieldLayers: { id: Id; turns: number; phase?: number; phaseLeft?: number; below?: Id }[] = [];
  /** The move being used, for the field changes that follow it (`used`: it went through). */
  fieldTrigger: FieldTrigger | null = null;
  /** This turn's action order while runTurn works through it, and the index being run (After You, Quash, Instruct change it). */
  turnQueue: TurnEntry[] | null = null;
  /** Moves with fieldStreakPower: the last turn each was used and its current multiplier (Echoed Voice). */
  moveTurnStreaks = new Map<Id, { turn: number; n: number }>();
  turnPos = -1;
  /** How far the entry at turnPos has got: 0 = still to act, 1 = has acted, 2 = the exits after it are through as well. */
  turnStep = 0;
  /** This turn's switches and items are done, only moves are left. */
  movesBegun = false;
  /** The player has to say who comes in for this one before the turn goes on (opts.asksWhoComesIn). */
  awaiting: Exit | null = null;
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
  /** Position in the field's cycling type list (Crystal Cavern's crystal type); one counter for every move. */
  fieldCycle = 0;
  /** Set when the cycling type was read since the move started; a damage calculation then moves it on. */
  cycleUsed = false;
  /** Named rolls fields read their power from (Short-Circuit); they keep their place when the field changes. */
  fieldRolls = new Map<Id, number>();
  fieldMoveCache = new Map<string, MoveDef>();
  pseudo = new Map<Id, number>();
  turn = 0;
  log: string[] = [];
  winner: SideId | null = null;
  ended = false;
  /** What the player has caught, for the game to put into the party or the box afterwards. */
  caught: Creature[] = [];
  /** Items the player chose that did nothing or never got their turn; the game puts them back into the bag. */
  unused: Id[] = [];
  /** The ball in the air while the lines about it are written: at whom, how often it shakes (4: caught), and whether one shake decides. */
  thrown: { itemId: Id; at: BattleCreature; shakes: number; critical: boolean } | null = null;
  /** Moves a creature reached while already knowing four; the game asks the player after the battle. */
  moveOffers: { creature: Creature; move: Id }[] = [];
  fled = false;
  /** This turn's chosen actions, for moves that depend on what the target is about to do. */
  chosen = new Map<BattleCreature, Action>();
  /** While a move's effects run: the current one did nothing; an earlier one did something. */
  effectMissed = false;
  effectWorked = false;
  /** Set by a selfSwitch effect; carried out once the move has finished. */
  selfSwitch: { c: BattleCreature; passBoosts: boolean | "substitute"; fleesWild: boolean } | null = null;
  /** Escape attempts so far this battle (each failure makes the next more likely). */
  runAttempts = 0;
  /** The player has just tried to run instead of sending somebody out (runInstead): once for each that goes down. */
  triedToRun = false;
  /** The move (index) a creature has decided on itself in place of the one it was told to use, and that it is now making it. */
  ownWill: number | null = null;
  headstrong = false;
  rng: Rng;
  format: Format;
  levelCap: number;

  constructor(public data: GameData, party0: Creature[], party1: Creature[], public opts: BattleOptions) {
    this.rng = opts.rng;
    this.format = opts.format;
    this.levelCap = opts.levelCap ?? 100;
    const team = (trainer: TrainerDef | undefined, items: Id[]): Team => ({ trainer, items, megaUsed: false, burstUsed: false, zUsed: false, teraUsed: false });
    const mk = (id: SideId, party: Creature[], first: Team, second?: Partner): Side => ({
      id, party: party.map((c, i) => second && i >= second.from ? new BattleCreature(data, c, id, i, [], 1) : new BattleCreature(data, c, id, i, opts.crests?.[id] ?? [])),
      active: [], teams: second ? [first, team(second.trainer, [...(second.trainer.items ?? [])])] : [first],
      hazards: new Map(), conditions: new Map(), lastFaintTurn: -1,
    });
    this.sides = [mk(0, party0, team(undefined, []), opts.partner), mk(1, party1, team(opts.foeTrainer, [...(opts.foeTrainer?.items ?? []), ...(opts.foeItems ?? [])]), opts.foePartner)];
    for (const sd of this.sides) for (const c of sd.party) this.tie(c);
    this.sides[1].party.forEach((c, i) => {
      const def = opts.foeBosses?.[i] ?? data.bossFor(this.trainerMon(c));
      if (!def) return;
      c.boss = def;
      c.shields = c.shieldMax = def.shields;
      if (def.name && !c.ref.nickname) c.ref.nickname = def.name;
    });
    if (opts.startTerrain) this.terrain = this.newTerrainState(opts.startTerrain, -1);
    if (opts.startWeather) this.weather = { id: opts.startWeather, turns: -1 };
  }

  /** Lets c see what the battle does to its ability. */
  tie(c: BattleCreature): void { c.hooksOverlay = (id, cr) => this.fieldHooks(id, this.roleOf(cr), cr); c.gassed = (cr) => this.abilityNeutralized(cr); }
  get slotsPerSide() { return this.format === "doubles" ? 2 : 1; }
  /** More than one creature stands on a side: doubles, or a boss with a helper. */
  get multi() { return this.sides.some((s) => s.active.length > 1); }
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
      for (let s = 0; s < this.slotsPerSide; s++) side.active[s] = healthy.find((c) => c.team === this.teamAt(side.id, s) && !side.active.includes(c)) ?? null;
      for (const c of side.active) if (c) c.startedActive = true;
    }
    this.started = true;
    const entrants = this.allActive().sort((a, b) => this.speed(b) - this.speed(a));
    for (const c of entrants) { this.disguise(c); this.msg(`${c.name} entered the battle.`); }
    // creatures already out when the battle begins did not switch in, so hazards laid now (a field seed) wait for later switch-ins
    this.openingEntries = true;
    try { this.arrive(entrants); } finally { this.openingEntries = false; }
    this.update();
    this.settleBoosts();
    this.runExits();
    this.callHelp();
  }
  openingEntries = false;
  /** Bosses that have just called for help: it comes once what is going on is over. counts: the turn going on is the first of the wait for the next. */
  callers: { c: BattleCreature; counts: boolean }[] = [];
  /** Bosses that will call as this turn ends, even if what ends it takes them down: the battle isn't over before that. */
  due: BattleCreature[] = [];
  /** The opponent is about to send this one in (party index) and the player may switch first: answered with `shift`. */
  offer: { slot: number; to: number; name: string } | null = null;
  /** Sent out, but its own entry hasn't begun: it waits for the others that come in at the same time. */
  arriving: BattleCreature[] = [];
  /** Its ability no longer holds back the others', though it is still there (Neutralizing Gas as its holder leaves). */
  gasGone: BattleCreature | null = null;

  allActive(): BattleCreature[] {
    return this.sides.flatMap((s) => s.active.filter((c): c is BattleCreature => !!c && !c.fainted));
  }
  /** allActive plus those whose faint hasn't been dealt with yet: what they do to the whole field (Cloud Nine, auras) lasts until then. */
  present(): BattleCreature[] {
    return this.sides.flatMap((s) => s.active.filter((c): c is BattleCreature => !!c && (!c.fainted || c.falling)));
  }
  foeSide(c: BattleCreature) { return this.sides[c.side === 0 ? 1 : 0]; }
  ownSide(c: BattleCreature) { return this.sides[c.side]; }
  teamOf(c: BattleCreature): Team { return this.sides[c.side].teams[c.team]; }
  /** Which of a side's trainers sends creatures to this place. */
  teamAt(side: SideId, slot: number): number { return this.sides[side].teams.length > 1 ? slot : 0; }
  /** Those of its side that belong to the same trainer, itself included. */
  comrades(c: BattleCreature): BattleCreature[] { return this.sides[c.side].party.filter((o) => o.team === c.team); }
  /** c's entry in its trainer's own list. */
  trainerMon(c: BattleCreature): TrainerMon | undefined {
    return this.teamOf(c).trainer?.party[c.partyIndex - this.sides[c.side].party.findIndex((o) => o.team === c.team)];
  }
  allyOf(c: BattleCreature) {
    return this.ownSide(c).active.find((a) => a && a !== c && !a.fainted) ?? null;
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
  get trickRoom() {
    for (const id of this.activePseudo()) if (this.data.pseudo.get(id)?.reverseSpeedOrder) return true;
    return false;
  }
  /** Creatures whose resistAllAtFullHp has turned a hit of the move being used: the rest of its hits are resisted too. */
  shelled = new Set<BattleCreature>();
  /** Creatures that will be dragged out once the current action is over (Roar, Dragon Tail, Red Card). */
  pendingDrags: BattleCreature[] = [];
  /** Whoever drags them out, if its move gets past abilities: then the abilities of those that come in don't count for hazards either. */
  dragger: BattleCreature | null = null;
  /** Creatures that will leave by themselves then (Eject Button and Pack, Emergency Exit); `by` loses its own switch (U-turn). */
  pendingEjects: Exit[] = [];

  /** Set once start() has sent the leads out (field roles wait for it). */
  started = false;
  roleCache: { roles: FieldRole[]; by: Map<BattleCreature, FieldRole>[][] } | null = null;

  /** Set around a boost() call: lines that replace the "rose" message per stat (switch-in selfStatsMessages). */
  boostMessages: { c: BattleCreature; lines: Partial<Record<BoostKey, string>> } | null = null;
  /** Set by computeDamage when a veilMessage hook softened the hit; shown once for the real hit. */
  veilNote: string | null = null;

  /** Creatures whose HP has run out and whose fainting is still to be dealt with; `by` is whoever struck them down with a move. */
  faintQueue: { c: BattleCreature; by?: BattleCreature }[] = [];
  /** Above 0 while something is being carried out (a move, an end-of-turn effect): faints wait until it is done. */
  faintHold = 0;
  /** Whoever fainted last: if both sides are out of creatures at once, its side wins (so blowing up with your last one loses). */
  lastFainted: BattleCreature | null = null;
  partsCache: { t: Battle["terrain"]; ph: number | undefined; o: Battle["overlay"]; sup: number; parts: FieldPart[] } | null = null;
  fieldHooksCache = new Map<string, AbilityHooks>();
  fieldHeldCache = new Map<string, NonNullable<ItemDef["held"]>>();
  /** What the expert opponent has worked out about who does what to whom; its copies of the battle share it. */
  book: Book | null = null;
  /** The field power roll for the move being used (randomPower); cleared when the move is done. */
  powerRoll: { user: BattleCreature; moveId: Id; multiplier: number } | null = null;
  /** A gem used up by the move being used; cleared when the move is done. */
  gemBoost: { user: BattleCreature; moveId: Id; multiplier: number } | null = null;
  volatileBoosts: { user: BattleCreature; moveId: Id; power: number[]; stat: number[] } | null = null;
  /** The outcome a randomPower move picked for this use (Present). */
  rolledPower: { weight: number; power?: number; healPercent?: number; message?: string } | null = null;
  /** Power multiplier a move-calling move gives the move it calls (Me First). */
  calledBoost: number | null = null;
  /** Creatures that used up an item while an ally with passesItemToAlly stood by (Symbiosis), handled after the move. */
  symbiosisQueue: BattleCreature[] = [];
  /** Set while an Opportunist-style copy is being applied, so copies don't chain. */
  copyingBoosts = false;
  /** Set while an ally gets the raises its partner shares, so two of them don't go on forever. */
  sharingRaises = false;
  /** The creature being chased as it switches out, while a hitsSwitchingTarget move hits it (Pursuit). */
  pursued: BattleCreature | null = null;
  /** The same creature, if its trainer called it back: then its Eject Button stays unused. */
  calledBack: BattleCreature | null = null;
  /** Whose move is running right now (for abilities that react to their holder's own moves). */
  currentMoveUser: BattleCreature | null = null;
  /** Something is going on that isn't part of a move (the end of the turn, somebody coming in): abilities that get past others don't count. */
  betweenMoves = false;
  /** Percent of the user's level rolled for a levelRandom fixed-damage move in use (Psywave). */
  levelRoll: number | null = null;
  /** Whether the damaging move being used hit anything; null until its hits are worked out. */
  moveLanded: boolean | null = null;

  get fallbackMove(): MoveDef { return this.data.moves.get("__fallback") ?? FALLBACK_MOVE; }

  /** The creature that drew in the last move whose targets were worked out (Follow Me, Lightning Rod). */
  drewIn: BattleCreature | null = null;
  /** Whom the last move went for, the last of them if there were several: an ally's Dancer copies a dance onto it. */
  lastTarget: BattleCreature | null = null;

  /** A move a creature uses that isn't one of its own slots (Dancer); read once by useMoveInner. */
  externalMove: { user: BattleCreature; move: MoveDef } | null = null;
  dancing = false;
  /** What is being used comes on top of its user's turn (followUps, a move used on coming in). */
  extraMove = false;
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
  /** Type changes that last for the rest of a turn (Ion Deluge). */
  turnRetypes: { turn: number; from: string; to: string }[] = [];
  /** Money scattered by the player's moves (Pay Day), and the prize multiplier (Happy Hour), for the game to pay out. */
  moneyScattered = 0;
  prizeMultiplier = 1;
  /** What has raised it so far: a held item, a move. Each counts once. */
  prizeRaisedBy = new Set<string>();
  /** The first ball that failed to catch this battle, and whether a Ball Fetch has taken it. */
  failedBall: Id | null = null;
  ballFetched = false;
  failSaid = false;
  /** The move never happened (asleep, flinched, taunted...). */
  moveAborted = false;
  /** A status move got as far as doing something to someone. */
  moveReached = false;
  /** The last move anyone used, for Copycat, and whether it was a Z-Move. */
  lastMoveUsedId: Id | null = null;
  lastMoveUsedZ = false;
  /** The move that called the one being used (Metronome, Nature Power): what goes by priority goes by it. */
  calledBy: { user: BattleCreature; move: MoveDef; encored?: boolean } | null = null;
  /** What the latest use of a move became and the type it had; null if it never got that far. */
  usedAs: { move: MoveDef; type: string } | null = null;
  /** Set by protectedFrom when a move gets through a guard: how much of its power (piercesProtect) and damage (a Z-Move), and which guard. */
  pierced: { power: number; damage: number; guard: string | null } | null = null;
  /** A Protect-style move stopped the current move on some target (spares a Mirror Arena crash). */
  protectStopped = false;
  /** The type a "random" field sub-type rolled for the move being used. */
  rolledSubType: string | null = null;
  /** The type a randomType move rolled for its current use. */
  rolledMoveType: { id: Id; type: string } | null = null;
  /** Set when the move being used knocks out a target; a petrified user then isn't drained. */
  moveKoed = false;

  /** The move whose added effects are being applied, recorded on the volatiles it sets, and whether it is a Z-Move. */
  effectMoveId: Id | null = null;
  zRunning = false;
  /** True when the foe side has a boss: no running. */
  /** Nothing from the bag, and no switching when a foe goes down. */
  get formal(): boolean { return this.sides[1].teams.some((t) => t.trainer?.formal); }
  get isBossBattle() { return this.sides[1].party.some((c) => c.boss); }

  /** Healing Wish and Lunar Dance waiting for a creature in that position that can use them. */
  healingWishes: { side: SideId; slot: number; restorePp: boolean; message: string; stats?: Partial<Record<BoostKey, number>>; hpOnly?: boolean }[] = [];
  wishes: DelayedHeal[] = [];
}

Object.assign(Battle.prototype, hits, damage, abilities, switching, fields, items, effects, moves, faints, turn, zmoves, shadow, bag);
