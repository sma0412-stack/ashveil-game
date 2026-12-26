import type { GameData } from "./data";
import type { Gender, Id, MajorStatus, Stats, StatKey, TrainerMon } from "./types";
import type { Rng } from "./rng";

export const STAT_KEYS: StatKey[] = ["hp", "atk", "def", "spa", "spd", "spe"];
/** Effort value caps (Gen 6 onward): 252 in one stat, 510 in all. */
export const EV_STAT_MAX = 252, EV_TOTAL_MAX = 510;
/** The effort values a species gives when defeated. A form without its own uses its base species'
 * (`baseSpecies`), then its base dex species' (`baseDexId`). */
export function evYieldOf(data: GameData, speciesId: Id): Partial<Stats> {
  const sp = data.species.get(speciesId);
  if (sp?.evYield) return sp.evYield;
  for (const id of [sp?.baseSpecies, sp?.baseDexId != null ? String(sp.baseDexId) : undefined]) {
    const y = id ? data.species.get(String(id))?.evYield : undefined;
    if (y) return y;
  }
  return {};
}
/** Adds a defeated foe's effort values, after the holder's item, up to the caps. Returns what was gained. */
export function gainEvs(data: GameData, c: Creature, yields: Partial<Stats>): Partial<Stats> {
  const eg = c.item ? data.items.get(c.item)?.held?.evGain : undefined;
  const gained: Partial<Stats> = {};
  if (c.shadow) return gained;
  for (const k of STAT_KEYS) {
    const n = ((yields[k] ?? 0) + (eg?.stat === k ? eg.bonus ?? 0 : 0)) * (eg?.multiplier ?? 1);
    if (n <= 0) continue;
    const total = STAT_KEYS.reduce((s, j) => s + c.evs[j], 0);
    const add = Math.min(n, EV_STAT_MAX - c.evs[k], EV_TOTAL_MAX - total);
    if (add > 0) { c.evs[k] += add; gained[k] = add; }
  }
  return gained;
}

const full = (v: number, p?: Partial<Stats>): Stats =>
  Object.fromEntries(STAT_KEYS.map((k) => [k, p?.[k] ?? v])) as Stats;

/** A creature as it exists outside battle (party, box, save file). Plain data so it serialises. */
export interface Creature {
  uid: string;
  speciesId: Id;
  nickname?: string;
  level: number;
  exp: number;
  gender: Gender;
  nature: Id;
  ability: Id;
  item: Id | null;
  evs: Stats;
  ivs: Stats;
  moves: { id: Id; pp: number; maxPp: number }[];
  hp: number;
  status: MajorStatus | null;
  /** Turns left asleep; kept on the creature so sleep carries between battles. */
  sleepTurns?: number;
  shiny?: boolean;
  /**
   * A Shadow creature (TypeChartFile.shadow): it is of the Shadow type alone and its nature does nothing. Until it is purified it gains no exp or
   * effort values, learns nothing, can't evolve and can't be copied by Transform.
   */
  shadow?: boolean;
  /** Its Hyper Mode has outlasted the battle it began in (VolatileDef.hyper). */
  hyper?: boolean;
  /** Per-move type overrides (move id -> type). */
  moveTypes?: Record<Id, string>;
  /** The type it becomes when it Terastallizes ("Stellar" allowed). Missing: its species' first type. */
  teraType?: string;
  /** 0-255. Optional so older saves load; read it through friendshipOf(). */
  friendship?: number;
  /** Original trainer (shown on the summary). Missing means the player's own. */
  ot?: { name: string; id: number };
  /** Where and at what level it joined (caught or received). */
  met?: { map: Id; level: number };
  /** A mint's nature: it sets which stats are raised and lowered; `nature` stays as the creature's own. */
  mintNature?: Id;
  /** What it was caught with. */
  ball?: Id;
}

export const BASE_FRIENDSHIP = 70;
export const friendshipOf = (c: Creature) => c.friendship ?? BASE_FRIENDSHIP;
/** Friendship won or lost. Some balls make their creature fonder every time it gains some (Luxury Ball). */
export function changeFriendship(data: GameData, c: Creature, by: number): void {
  const more = by > 0 && c.ball ? data.items.get(c.ball)?.capture?.friendlier ?? 0 : 0;
  c.friendship = Math.max(0, Math.min(255, friendshipOf(c) + by + more));
}

let uidCounter = 0;
export const newUid = () => `c${Date.now().toString(36)}${(uidCounter++).toString(36)}`;

/** Standard stat formula. `speciesId` may be a form id (mega, stance) to compute that form's stats; bases: these instead of the species' own. */
export function calcStats(data: GameData, c: Creature, speciesId: Id = c.speciesId, bases?: Stats): Stats {
  const sp = data.getSpecies(speciesId);
  const nat = data.getNature(c.mintNature ?? c.nature);
  const out = {} as Stats;
  for (const k of STAT_KEYS) {
    const base = (bases ?? sp.baseStats)[k];
    const core = Math.floor(((2 * base + c.ivs[k] + Math.floor(c.evs[k] / 4)) * c.level) / 100);
    if (k === "hp") {
      out.hp = base === 1 ? 1 : core + c.level + 10;
    } else {
      const mod = c.shadow ? 1 : nat.plus === k && nat.minus !== k ? 1.1 : nat.minus === k && nat.plus !== k ? 0.9 : 1;
      out[k] = Math.floor((core + 5) * mod);
    }
  }
  return out;
}

export const maxHp = (data: GameData, c: Creature) => calcStats(data, c).hp;
/** Its types outside battle. */
export const typesOf = (data: GameData, c: Creature): string[] => (c.shadow && data.typechart.shadow ? [data.typechart.shadow.type] : data.getSpecies(c.speciesId).types);

export function rollGender(ratio: number | null, rng: Rng, lock?: Gender | null): Gender {
  if (lock) return lock;
  if (ratio === null) return "N";
  return rng.next() < ratio ? "M" : "F";
}

/** Latest four moves learnable at or below `level`. */
export function defaultMoves(data: GameData, speciesId: Id, level: number): Id[] {
  const ls = data.getSpecies(speciesId).learnset.filter((l) => l.level <= level).sort((a, b) => a.level - b.level);
  const ids: Id[] = [];
  for (const l of ls) { if (!ids.includes(l.move)) ids.push(l.move); }
  return ids.slice(-4);
}

/** Friendship gained per level-up. Besides that only medicine, battle items and some balls change it. */
export const FRIENDSHIP_PER_LEVEL = 5;

export function expForLevel(level: number) { return level ** 3; } // medium-fast curve

export function createCreature(
  data: GameData,
  opts: { speciesId: Id; level: number; rng: Rng; moves?: Id[]; ability?: Id; nature?: Id; item?: Id | null; gender?: Gender; evs?: Partial<Stats>; ivs?: Partial<Stats>; nickname?: string },
): Creature {
  const sp = data.getSpecies(opts.speciesId);
  const natureIds = [...data.natures.keys()];
  const c: Creature = {
    uid: newUid(),
    speciesId: sp.id,
    nickname: opts.nickname,
    level: opts.level,
    exp: expForLevel(opts.level),
    gender: sp.genderLock ?? opts.gender ?? rollGender(sp.genderRatio, opts.rng),
    nature: opts.nature ?? natureIds[Math.floor(opts.rng.next() * natureIds.length)],
    ability: opts.ability ?? sp.abilities[0],
    item: opts.item ?? null,
    evs: full(0, opts.evs),
    ivs: full(31, opts.ivs),
    moves: [],
    hp: 0,
    status: null,
    friendship: BASE_FRIENDSHIP,
  };
  const moveIds = opts.moves ?? defaultMoves(data, sp.id, opts.level);
  c.moves = moveIds.map((id) => { const m = data.getMove(id); return { id: m.id, pp: m.pp, maxPp: m.pp }; });
  c.hp = calcStats(data, c).hp;
  return c;
}

export function creatureFromTrainerMon(data: GameData, t: TrainerMon, rng: Rng): Creature {
  const c = createCreature(data, {
    speciesId: t.speciesId, level: t.level, rng, moves: t.moves, ability: t.ability, nature: t.nature,
    item: t.item ?? null, gender: t.gender, evs: t.evs, ivs: t.ivs, nickname: t.nickname,
  });
  if (t.moveTypes) c.moveTypes = { ...t.moveTypes };
  if (t.shiny) c.shiny = true;
  if (t.shadow) c.shadow = true;
  if (t.teraType) c.teraType = t.teraType;
  return c;
}

export function displayName(data: GameData, c: Creature) {
  return c.nickname ?? data.getSpecies(c.speciesId).name;
}

export function healCreature(data: GameData, c: Creature) {
  c.hp = maxHp(data, c);
  c.status = null;
  c.sleepTurns = 0;
  if (c.hyper) c.hyper = false;
  c.moves.forEach((m) => (m.pp = m.maxPp));
}

/**
 * Gives experience, respecting the chapter level cap: experience stops accumulating at the cap.
 * Returns the moves learned on level-up, and the ones offered (the creature already knew four).
 */
export function gainExp(data: GameData, c: Creature, amount: number, levelCap: number): { levelsGained: number; learned: Id[]; offered: Id[] } {
  const learned: Id[] = [];
  const offered: Id[] = [];
  if (c.level >= levelCap || c.shadow) return { levelsGained: 0, learned, offered };
  const before = c.level;
  const capExp = expForLevel(levelCap);
  c.exp = Math.min(c.exp + amount, capExp);
  while (c.level < levelCap && c.exp >= expForLevel(c.level + 1)) {
    const oldMax = maxHp(data, c);
    c.level++;
    changeFriendship(data, c, FRIENDSHIP_PER_LEVEL);
    c.hp += maxHp(data, c) - oldMax;
    for (const l of data.getSpecies(c.speciesId).learnset) {
      if (l.level === c.level && !c.moves.some((m) => m.id === l.move)) {
        const mv = data.getMove(l.move);
        // a fifth move is only offered: the player picks which move to forget, or skips it
        if (c.moves.length < 4) { c.moves.push({ id: mv.id, pp: mv.pp, maxPp: mv.pp }); learned.push(mv.id); }
        else if (!offered.includes(mv.id)) offered.push(mv.id);
      }
    }
  }
  return { levelsGained: c.level - before, learned, offered };
}

/** Teaches an offered move in place of the move at `forget` (the player's choice). */
export function replaceMove(data: GameData, c: Creature, forget: number, moveId: Id) {
  const mv = data.getMove(moveId);
  if (c.shadow || forget < 0 || forget >= c.moves.length || c.moves.some((m) => m.id === moveId)) return false;
  c.moves[forget] = { id: mv.id, pp: mv.pp, maxPp: mv.pp };
  return true;
}
