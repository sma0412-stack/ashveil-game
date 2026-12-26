import { type Creature, calcStats, displayName } from "../core/creature";
import type { GameData } from "../core/data";
import { resolveFormKey, rootSpecies } from "../core/forms";
import type { AbilityHooks, BoostKey, BossDef, CrestDef, GulpCatch, Id, MajorStatus, StatKey, Stats } from "../core/types";
import type { HitRecord, SideId, SlotRef } from "./types";
import { NO_HOOKS, joinHooks, zeroBoosts } from "./util";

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
  /** A boss's calls for help: how many have come, and at the end of which turn it calls again (0: it hasn't called yet). */
  helpersCame = 0;
  nextCall = 0;
  /** Came to a boss's aid: in nobody's party, and nobody takes its place. */
  helper = false;
  /** Set by a boss effect; replaces the species types until the battle ends. */
  typeOverride: string[] | null = null;
  /** A type on top of its own (Trick-or-Treat, Forest's Curse): one at a time, gone when its types change. */
  addedType: string | null = null;
  /** Raw stats were split or swapped by a move and are recalculated on switching out. */
  rawStatsChanged = false;
  /** Two of its own stats have traded places (Power Trick); Baton Pass hands that on. */
  statTrick: [Exclude<StatKey, "hp">, Exclude<StatKey, "hp">] | null = null;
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
  moveStreak: { id: Id; n: number; turn: number } | null = null;
  /** The types it took over from a foe as it came in (onSwitchIn.reflectsTypes). */
  reflected: string[] = [];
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
  /** That was a Z-Move: nothing can repeat, copy or lock it. */
  lastWasZ = false;
  /** The move that came of it, if it called another (Metronome, Nature Power). */
  lastUsedId: Id | null = null;
  /** Move a lockMove item has locked this creature into (cleared on switch-out). */
  lockedMove: Id | null = null;
  /** The one move an ability of the Choice kind (locksMove) allows. A lock of its own: it goes with the ability, the other with the item. */
  abilityLock: Id | null = null;
  /** A locksUser move this creature is stuck using. */
  moveLock: Id | null = null;
  toxicCounter = 0;
  isActive = false;
  /** Party indexes of player creatures that were on the field with this foe (they earn its exp). */
  facedBy = new Set<number>();
  /** Who caused each volatile: Leech Seed heals that slot, binding ends when that creature leaves. */
  /** Who caused a volatile, from where and with what; damage: its share of HP a turn if that creature's item changes it. */
  volatileSource = new Map<string, { c: BattleCreature; side: SideId; slot: number; move?: Id; damage?: number }>();
  /** Volatiles whose critStageIfTypes matched when they started: that doesn't change with its types (Dragon Cheer). */
  critTyped = new Set<string>();
  substituteHp = 0;
  /** Protect-style moves used in a row (each repeat works a third as often). */
  /** Guards (Protect, Endure...) that worked in a row, and the turn of the last one: each makes the next three times less likely to. */
  protectStreak = 0;
  guardTurn = -1;
  /** The same for changing places with an ally again and again (Ally Switch), which has its own count. */
  swapStreak = 0;
  swapTurn = -1;
  disabledMove: Id | null = null;
  encoreMove: Id | null = null;
  /** Move actions taken since this creature came in (first-turn-only moves need this to be 1). */
  moveActions = 0;
  movedThisTurn = false;
  /** Creatures that hurt this one with a move this turn, and whether it took any damage this turn. */
  hitBy = new Set<BattleCreature>();
  /** An attack got through to it this turn, whether or not it lost HP (Disguise takes the damage, but not the focus of Focus Punch). */
  struck = false;
  /** Tenths of a kg it has shed (Autotomize). */
  weightLost = 0;
  /** Its enduresOnce has saved it this battle. */
  enduredOnce = false;
  /** It has got up again after going down (revivesOnce). */
  revived = false;
  /** What its modeByCategory made it last, which of its stances it is in, and where its foeTurnEnd cycle stands. */
  mode: "physical" | "special" | null = null;
  stance: "attack" | "guard" | null = null;
  cycleAt = -1;
  /** The weather whose Crest form it has taken (CrestDef.inWeather). */
  weatherForm: Id | null = null;
  /** The types of whoever it is disguised as, which its moves get the same-type bonus of (CrestDef.copiesDisguise). */
  lentTypes: string[] = [];
  /** Off the field while an attack it left behind lands (Future Sight): its ability and item don't count. */
  away = false;
  damagedThisTurn = false;
  /** Times in a row the current move has been used (Metronome item). */
  consecutiveUses = 0;
  /** What it held as it last used a move. */
  usedWith: Id | null = null;
  /** Where its last move was aimed (Instruct). */
  lastAim: SlotRef | undefined;
  /** The last turn on which a move it used did something. */
  workedTurn = -1;
  proteanUsed = false;
  /** The last berry this creature ate (Harvest), and one waiting to be eaten again (Cud Chew). */
  lastBerry: Id | null = null;
  /** The last item it used up, berry or not (Recycle). */
  lastConsumed: Id | null = null;
  /** The turn lastConsumed was used up (Pickup). */
  itemUsedTurn = -1;
  cudChew: { item: Id; due: number } | null = null;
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
  /** Turns that have ended since it came in, and how many of them its ability had missed when it began (Slow Start picked up in battle). */
  activeTurns = 0;
  abilityFrom = 0;
  truantLoaf = false;
  /** How many of its team had fainted when it came in (Supreme Overlord). */
  fallen = 0;
  /** The last hit a foe's move landed on it this turn: of any kind, and for each category (Metal Burst, Counter, Mirror Coat). */
  lastHits: { any?: HitRecord; physical?: HitRecord; special?: HitRecord } = {};
  /** A single hit just took HP from this holder of an afterHitBelow ability: its healing items wait until the ability has had its turn (Berserk). */
  healsWait = false;
  /** Answers to stat changes that wait until the move is over: its own fell (Eject Pack), and what a foe gained, for its ability and its item. */
  waiting: { dropped?: boolean; ability?: Partial<Record<BoostKey, number>>; item?: Partial<Record<BoostKey, number>> } = {};
  /** The stat its boostHighestStat ability picked when it started, kept until it stops (Protosynthesis). */
  bestStat: "atk" | "def" | "spa" | "spd" | "spe" | null = null;
  /** Its decoy just took a hit: it breaks, and costs what it costs, as soon as the hit is over. */
  decoyBreaking = false;
  /** Locked into a two-turn move (charging, maybe invulnerable) or a rampage; its next action is forced. */
  locked: { moveId: Id; kind: "charge" | "rampage" | "store"; turns: number; target?: SlotRef; invulnerable?: string; hits?: number } | null = null;

  /** Caught by the other side: it isn't one of its party any more. */
  taken = false;

  /** team: which of its side's trainers it belongs to (0, or 1 for the second one of a tag battle). */
  constructor(readonly data: GameData, public ref: Creature, public side: SideId, public partyIndex: number, readonly bagCrests: Id[] = [], public team = 0) {
    this.formId = ref.speciesId;
    this.homeForm = ref.speciesId;
    this.ability = ref.ability;
    this.baseAbility = ref.ability;
    this.item = ref.item;
    this.stats = this.statsAs(this.formId);
  }
  /** Its stats in this form, with what its Crest makes of them. */
  statsAs(formId: Id): Stats {
    const crest = this.crestFor(formId), by = crest?.stats;
    const own = calcStats(this.data, this.ref, formId, this.weatherForm ? crest?.inWeather?.[this.weatherForm]?.baseStats : undefined);
    if (!by) return own;
    const s: Stats = by.of ? { ...calcStats(this.data, this.ref, by.of), hp: own.hp } : own;
    if (by.swap) {
      const [a, b] = by.swap, was = s[a];
      s[a] = s[b];
      s[b] = was;
    }
    for (const group of by.level ?? []) {
      let top = 0;
      for (const k of group) top = Math.max(top, s[k]);
      for (const k of group) s[k] = top;
    }
    for (const [k, m] of Object.entries(by.times ?? {}) as [Exclude<StatKey, "hp">, number][]) s[k] = Math.floor((s[k] * Math.round(m * 100)) / 100);
    if (by.share) {
      const more = Math.floor((s[by.share.from] * Math.round(by.share.part * 100)) / 100);
      for (const k of by.share.to) s[k] += more;
    }
    return s;
  }
  get hp() { return this.ref.hp; }
  set hp(v: number) { this.ref.hp = Math.max(0, Math.min(this.stats.hp, Math.floor(v))); }
  get maxHp() { return this.stats.hp; }
  get status() { return this.ref.status; }
  set status(s: MajorStatus | null) { this.ref.status = s; }
  get fainted() { return this.ref.hp <= 0; }
  /** Still in the battle: neither fainted nor caught. */
  get able() { return this.ref.hp > 0 && !this.taken; }
  /** Its HP is gone but the battle hasn't dealt with the faint yet (Battle.processFaints): abilities that fill the field still work. */
  falling = false;
  get sleepTurns() { return this.ref.sleepTurns ?? 0; }
  set sleepTurns(v: number) { this.ref.sleepTurns = v; }
  /** Its types before Terastallizing (still count for STAB afterwards). */
  /** Its types without Terastallization and without an added one. */
  get ownTypes() { return this.typeOverride ?? this.nativeTypes; }
  /** The types it has by nature: its form's, or the Shadow type alone. */
  get nativeTypes(): string[] {
    const dark = this.ref.shadow ? this.data.typechart.shadow : undefined;
    return dark ? [dark.type] : this.data.getSpecies(this.formId).types;
  }
  get baseTypes() { return this.withAdded(this.ownTypes); }
  private withAdded(t: string[]) { return this.addedType && !t.includes(this.addedType) ? [...t, this.addedType] : t; }
  /** Replaces its types (null: back to its species' own). An added type goes with the old ones. */
  setTypes(t: string[] | null) { this.typeOverride = t ? [...t] : null; this.addedType = null; this.reflected = []; }
  /** Its types now: the Tera type once Terastallized (Stellar keeps the original types). */
  get types() { return this.terastallized && this.terastallized !== "Stellar" ? [this.terastallized] : this.withAdded(this.bareTypes); }
  /** Nothing can give it other types now: it is Terastallized, or they come with what it holds (Multitype). */
  get typesSettled(): boolean { return !!this.terastallized || (!!this.hooks.typeFromItem && !this.secondHooks.protean); }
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
  get name() { return (this.side === 1 ? "Foe " : this.team ? "Ally " : "") + displayName(this.data, this.illusionOf ?? this.ref); }
  /** One of the player's own. */
  get mine() { return this.side === 0 && !this.team; }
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
  /** What its ability does by itself, whatever is going on around it. Looked up once for each ability it has: this is asked all the time. */
  get ownHooks(): AbilityHooks {
    if (this.hooksOf !== this.ability) { this.hooksOf = this.ability; this.hooksThen = this.data.abilities.get(this.ability)?.hooks ?? NO_HOOKS; }
    return this.hooksThen;
  }
  private hooksOf: Id | null = null;
  private hooksThen: AbilityHooks = NO_HOOKS;
  /** What its ability does right now: nothing while something holds it back. */
  get abilityHooks(): AbilityHooks {
    if (this.away) return NO_HOOKS;
    const own = this.ownHooks;
    // an ability that can't be suppressed shrugs off a suppression handed on by Baton Pass
    if (this.volatiles.size && !own.cantBeReplaced) for (const v of this.volatiles.keys()) if (this.data.volatiles.get(v)?.suppressesAbility) return NO_HOOKS;
    if (this.gassed?.(this)) return NO_HOOKS;
    if (this.transformed && own.inertWhenTransformed) return NO_HOOKS;
    const h = this.hooksOverlay?.(this.ability, this) ?? own;
    return h.onlyFor && !this.isOf(h.onlyFor) ? NO_HOOKS : h;
  }
  /** Whether it has this ability and nothing holds it back. */
  hasWorking(ability: Id): boolean { return this.ability === ability && this.abilityHooks !== NO_HOOKS; }
  /** What its ability does together with what its Crest does. What a Crest does on coming in is not in here (Battle.crestEntry). */
  get hooks(): AbilityHooks { return this.crest ? this.withCrest().all : this.abilityHooks; }
  /** What is left of its hooks against something that ignores abilities. */
  get firmHooks(): AbilityHooks { return this.crest ? this.withCrest().firm : NO_HOOKS; }
  private crested: { own: AbilityHooks; crest: CrestDef; second: AbilityHooks; all: AbilityHooks; firm: AbilityHooks } | null = null;
  private withCrest(): { all: AbilityHooks; firm: AbilityHooks } {
    const own = this.abilityHooks, crest = this.crest!, second = this.secondHooks, was = this.crested;
    if (was && was.own === own && was.crest === crest && was.second === second) return was;
    const { onSwitchIn: _entry, ...more } = crest.hooks ?? {}, now = own === NO_HOOKS ? undefined : crest.abilities?.[this.ability];
    const { onSwitchIn: _entry2, ...extra } = second;
    const firm: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(more)) if (!crest.breakable?.includes(k)) firm[k] = v;
    const made = { own, crest, second, all: joinHooks(joinHooks(now ? { ...own, ...now } : own, extra), more), firm: firm as AbilityHooks };
    this.crested = made;
    return made;
  }
  /** The ability its Crest gives it on top of its own, by what it holds (CrestDef.abilityByItem). */
  get secondAbility(): Id | null {
    const by = this.crest?.abilityByItem;
    return by ? by[this.item ?? "none"] ?? by.none ?? null : null;
  }
  get secondHooks(): AbilityHooks { const id = this.secondAbility; return (id && this.data.abilities.get(id)?.hooks) || NO_HOOKS; }
  /** The Crest at work for it. */
  get crest(): CrestDef | undefined { return this.away || (!this.item && !this.bagCrests.length) ? undefined : this.crestFor(this.formId); }
  /** The Crest that counts for it in this form: the one it holds, or one that works from the bag. */
  private crestFor(formId: Id): CrestDef | undefined {
    const held = this.item ? this.data.items.get(this.item)?.crest?.find((k) => k.species.includes(formId)) : undefined;
    if (held) return held;
    for (const id of this.bagCrests) {
      const k = this.data.items.get(id)?.crest?.find((x) => x.species.includes(formId));
      if (k) return k;
    }
    return undefined;
  }
  /** The name of the item its Crest is. */
  get crestName(): string {
    const k = this.crest, id = k && [this.item, ...this.bagCrests].find((i) => i && this.data.items.get(i)?.crest?.includes(k));
    return (id && this.data.items.get(id)?.name) || "Crest";
  }
  /** One of these species, or a form of one. */
  isOf(ids: Id[]): boolean {
    const sp = this.species;
    return ids.some((id) => id === sp.id || id === sp.baseSpecies || (sp.baseDexId != null && id === String(sp.baseDexId)));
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

  /** It has no say in what it does this turn: a move goes on by itself, or it has to recharge. */
  get noChoice(): boolean { return !!this.locked || this.volatiles.has("recharge"); }
  /** Gives it another ability for now; what the old one had used up starts over, and what it had given is lost. */
  takeAbility(id: Id) {
    this.abilityLock = null;
    this.loseAbilityVolatiles();
    this.ability = id;
    this.proteanUsed = false;
  }
  loseAbilityVolatiles() {
    for (const v of [...this.volatiles.keys()]) if (this.data.volatiles.get(v)?.ofAbility) { this.volatiles.delete(v); this.volatileSource.delete(v); }
  }
  /** Changes species form, keeping the HP percentage, or with keepDamage the amount of HP already lost. */
  changeForm(formId: Id, adoptAbility: boolean, keepDamage = false) {
    const ratio = this.hp / this.maxHp, lost = this.maxHp - this.hp;
    this.formId = formId;
    // a new form brings its own types, whatever they had been changed to
    if (!this.hooks.typeFromItem) { this.setTypes(null); this.weatherTyped = false; }
    this.stats = this.statsAs(formId);
    this.ref.hp = Math.max(1, keepDamage ? this.stats.hp - lost : Math.round(this.stats.hp * ratio));
    if (adoptAbility) this.takeAbility(this.data.getSpecies(formId).abilities[0] ?? this.ability);
  }
  /** Its stats as they are without the weather's Crest form, the same share of its HP left. */
  leaveWeatherForm() {
    if (!this.weatherForm) return;
    const ratio = this.hp / this.maxHp;
    this.weatherForm = null;
    this.stats = this.statsAs(this.formId);
    this.ref.hp = this.fainted ? 0 : Math.max(1, Math.round(this.stats.hp * ratio));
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
    if (this.ref.hyper) this.ref.hyper = false;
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
    this.leaveWeatherForm();
    this.mode = this.stance = null;
    this.cycleAt = -1;
    this.lentTypes = [];
    this.typeRestore = null;
    this.stored = null;
    if (this.transformed) { this.transformed = false; this.formId = this.preTransformForm; this.rawStatsChanged = true; }
    this.moveStreak = null;
    this.reflected = [];
    this.failedTurn = -1;
    this.movesUsed.clear();
    this.stockpile = 0;
    this.stockpileGains = {};
    this.boosts = zeroBoosts();
    this.volatiles.clear();
    this.volatileSource.clear();
    this.critTyped.clear();
    this.substituteHp = 0;
    this.protectStreak = this.swapStreak = this.weightLost = 0;
    this.disabledMove = null;
    this.encoreMove = null;
    this.moveActions = 0;
    this.locked = null;
    this.rampageOver = false;
    this.consecutiveUses = 0;
    this.proteanUsed = false;
    this.activeTurns = 0;
    this.abilityFrom = 0;
    this.cudChew = null;
    this.truantLoaf = false;
    this.boosterActive = false;
    this.lastHits = {};
    this.waiting = {};
    this.bestStat = null;
    this.setTypes(null);
    this.contactStacks = 0;
    this.toxicCounter = 0;
    this.lastMoveId = this.lastUsedId = null;
    this.lastWasZ = false;
    this.lastAim = undefined;
    this.lockedMove = this.abilityLock = null;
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
      this.stats = this.statsAs(this.formId);
      this.ref.hp = Math.round(this.stats.hp * ratio);
      this.thresholdFired = false;
    } else if (this.rawStatsChanged) {
      // stat splits and swaps (Guard Split, Power Trick) end on switching out
      const hp = this.stats.hp;
      this.stats = { ...this.statsAs(this.formId), hp };
    }
    this.rawStatsChanged = false;
    this.statTrick = null;
    this.ability = this.baseAbility;
  }
}
