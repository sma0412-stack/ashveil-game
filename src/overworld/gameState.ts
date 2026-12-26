import type { GameData } from "../core/data";
import type { Creature } from "../core/creature";
import { rootSpecies } from "../core/forms";
import { CATCH_UP_GAP } from "../core/training";
import type { Condition, Id } from "../core/types";

/** 2: position became the player's centre in tile units (free movement). */
export const SAVE_VERSION = 2;
export type Facing = "up" | "down" | "left" | "right";

/** Everything that persists between sessions. Plain JSON-safe data only. */
export interface GameStateData {
  version: number;
  switches: Record<string, boolean>;
  variables: Record<string, number>;
  reputation: Record<string, number>;
  fastTravel: string[];
  chapter: number;
  puzzles: Record<string, string>;
  party: Creature[];
  box: Creature[];
  bag: Record<Id, number>;
  money: number;
  /** `heading` is the exact facing angle in radians (0 = right); `facing` is its nearest of 4 directions. */
  position: { map: Id; x: number; y: number; facing: Facing; heading?: number };
  /** Where the player recovers after losing: the last place their team was healed. Missing = start. */
  respawn?: { map: Id; x: number; y: number };
  playTimeSec: number;
  rngSeed: number;
  /** Species (and forms) the player has had, besides those with them now. Missing in older saves. */
  caught?: Id[];
  /** The player's name and 5-digit trainer ID (summary screen). Optional so older saves load. */
  playerName?: string;
  trainerId?: number;
  /** The trainer who travels with the player just now (script command "partner"). */
  partner?: Id;
}

export class GameState {
  /** Game data for rules that need it (faction limits and tiers). Not saved; set by `bind`. */
  private data?: GameData;
  constructor(public d: GameStateData) {}
  bind(data: GameData): this { this.data = data; return this; }

  static fresh(data: GameData, seed = 12345): GameState {
    const w = data.world;
    return new GameState({
      version: SAVE_VERSION,
      switches: {}, variables: {}, reputation: {}, fastTravel: [], chapter: data.progression.chapters[0]?.id ?? 1,
      puzzles: {}, party: [], box: [], bag: {}, money: 0,
      position: { map: String(w.startMap), x: w.startX + 0.5, y: w.startY + 0.5, facing: "down" },
      playTimeSec: 0, rngSeed: seed,
    }).bind(data);
  }

  getSwitch(k: string) { return !!this.d.switches[k]; }
  setSwitch(k: string, v: boolean) { this.d.switches[k] = v; }
  getVar(k: string) { return this.d.variables[k] ?? 0; }
  setVar(k: string, v: number) { this.d.variables[k] = v; }
  addVar(k: string, v: number) { this.d.variables[k] = this.getVar(k) + v; }
  getRep(f: string) { return this.d.reputation[f] ?? 0; }
  /**
   * Changes a faction's reputation, clamped to its range. If the faction opposes another,
   * that one moves the other way by `ratio` of the change (rounded toward zero).
   */
  /** What the player brings into battle besides the team: what key items in the bag allow (Terastallizing, Crests that needn't be held,
   *  snagging, likelier critical captures) and the species caught so far. */
  battleRules(data: GameData): { tera: boolean; crests: Id[]; snags: boolean; criticalCapture: number; caught: Id[] } {
    const have = Object.keys(this.d.bag).filter((id) => this.d.bag[id] > 0).map((id) => data.items.get(id));
    return {
      tera: have.some((it) => it?.enablesTera), crests: have.filter((it) => it?.crest && it.category === "key").map((it) => it!.id),
      snags: have.some((it) => it?.snags), criticalCapture: Math.max(1, ...have.map((it) => it?.criticalCapture ?? 1)), caught: this.caughtDex(data),
    };
  }
  /** Dex numbers of every species the player has had. */
  caughtDex(data: GameData): Id[] {
    const ids = [...(this.d.caught ?? []), ...this.d.party.map((c) => c.speciesId), ...this.d.box.map((c) => c.speciesId)];
    return [...new Set(ids.map((id) => rootSpecies(data.species, id)))];
  }
  /** Remembers that the player has had one of these, whatever becomes of it (evolution). */
  noteCaught(id: Id) { if (!(this.d.caught ??= []).includes(id)) this.d.caught.push(id); }
  addRep(f: string, v: number) {
    const fac = this.data?.progression.factions?.find((x) => x.id === f);
    const clamp = (id: string, val: number) => {
      const d = this.data?.progression.factions?.find((x) => x.id === id);
      return d ? Math.max(d.min, Math.min(d.max, val)) : val;
    };
    this.d.reputation[f] = clamp(f, this.getRep(f) + v);
    if (fac?.opposes && v !== 0) {
      const o = fac.opposes.faction;
      this.d.reputation[o] = clamp(o, this.getRep(o) - Math.trunc(v * fac.opposes.ratio));
    }
  }
  /** The faction's current named standing, or undefined if it has no tiers. */
  repTier(f: string) {
    const fac = this.data?.progression.factions?.find((x) => x.id === f);
    const rep = this.getRep(f);
    let tier: { id: string; name: string; min: number } | undefined;
    for (const t of fac?.tiers ?? []) if (t.min <= rep) tier = t;
    return tier;
  }
  unlockFastTravel(node: string) { if (!this.d.fastTravel.includes(node)) this.d.fastTravel.push(node); }
  hasFastTravel(node: string) { return this.d.fastTravel.includes(node); }
  addItem(id: Id, qty = 1) { this.d.bag[id] = (this.d.bag[id] ?? 0) + qty; }
  removeItem(id: Id, qty = 1): boolean {
    if ((this.d.bag[id] ?? 0) < qty) return false;
    this.d.bag[id] -= qty;
    if (this.d.bag[id] === 0) delete this.d.bag[id];
    return true;
  }
  getPuzzle(k: string) { return this.d.puzzles[k]; }
  setPuzzle(k: string, s: string) { this.d.puzzles[k] = s; }

  /** Adds to party (max 6) or box. */
  addCreature(c: Creature) {
    // where and at what level it joined, for the summary screen (kept if it already has one)
    c.met ??= { map: this.d.position.map, level: c.level };
    this.noteCaught(c.speciesId);
    (this.d.party.length < 6 ? this.d.party : this.d.box).push(c);
  }

  /** Party to box. Refused (with the reason) if it would leave no creature able to fight. */
  deposit(partyIndex: number): string | null {
    const c = this.d.party[partyIndex];
    if (!c) return "There's nothing there.";
    if (!this.d.party.some((p, i) => i !== partyIndex && p.hp > 0)) return "That's your last creature able to fight!";
    this.d.party.splice(partyIndex, 1);
    this.d.box.push(c);
    return null;
  }
  /** Box to party. Refused if the party already has six. */
  withdraw(boxIndex: number): string | null {
    const c = this.d.box[boxIndex];
    if (!c) return "There's nothing there.";
    if (this.d.party.length >= 6) return "Your party is full!";
    this.d.box.splice(boxIndex, 1);
    this.d.party.push(c);
    return null;
  }
  /** Trade places between a party creature and a boxed one, keeping someone able to fight. */
  swapWithBox(partyIndex: number, boxIndex: number): string | null {
    const p = this.d.party[partyIndex], b = this.d.box[boxIndex];
    if (!p || !b) return "There's nothing there.";
    if (b.hp <= 0 && !this.d.party.some((x, i) => i !== partyIndex && x.hp > 0)) return "That's your last creature able to fight!";
    this.d.party[partyIndex] = b;
    this.d.box[boxIndex] = p;
    return null;
  }

  /** What a shop sells right now: every tier whose unlock condition holds, in order, without repeats. */
  shopStock(data: GameData, shopId: Id): Id[] {
    const shop = data.progression.shops?.[shopId];
    const out: Id[] = [];
    for (const t of shop?.tiers ?? []) {
      if (t.unlockIf && !this.check(t.unlockIf)) continue;
      for (const id of t.items) if (!out.includes(id) && (data.items.get(id)?.price ?? 0) > 0) out.push(id);
    }
    return out;
  }
  /** Buys `qty` of an item. Returns the refusal, or null when done. */
  buy(data: GameData, id: Id, qty: number): string | null {
    const price = data.items.get(id)?.price ?? 0;
    if (price <= 0 || qty <= 0) return "That isn't for sale.";
    if (this.d.money < price * qty) return "You don't have enough money.";
    this.d.money -= price * qty;
    this.addItem(id, qty);
    return null;
  }
  /** What the shop pays for one: half the price, rounded down. 0 means it won't buy it. */
  static sellPrice(data: GameData, id: Id): number {
    const it = data.items.get(id);
    return it && it.category !== "key" ? Math.floor((it.price ?? 0) / 2) : 0;
  }
  sell(data: GameData, id: Id, qty: number): string | null {
    const each = GameState.sellPrice(data, id);
    if (each <= 0) return "The trader won't buy that.";
    if ((this.d.bag[id] ?? 0) < qty || qty <= 0) return "You don't have that many.";
    this.removeItem(id, qty);
    this.d.money += each * qty;
    return null;
  }

  /** What a lost battle costs: progression.lossFee of the money, half of it if the data doesn't say. Returns the sum. */
  payLoss(data: GameData): number {
    const fee = Math.floor(this.d.money * (data.progression.lossFee ?? 0.5));
    this.d.money -= fee;
    return fee;
  }
  /** The level a creature that fell behind can be brought to: a little below the strongest the player has, whatever the cap allows. */
  catchUpLevel(data: GameData): number {
    const top = Math.max(0, ...[...this.d.party, ...this.d.box].map((c) => c.level));
    return Math.min(top, this.levelCap(data)) - CATCH_UP_GAP;
  }

  /** Current chapter's level cap from progression.json. */
  levelCap(data: GameData): number {
    const ch = data.progression.chapters.find((c) => c.id === this.d.chapter);
    return ch?.levelCap ?? 100; // null (uncapped) and unknown chapters both mean no cap
  }
  /** Moves to `chapter` if its unlock switch (if any) is set. Returns whether it changed. */
  setChapter(data: GameData, chapter: number): boolean {
    const ch = data.progression.chapters.find((c) => c.id === chapter);
    if (!ch) return false;
    if (ch.unlockSwitch && !this.getSwitch(ch.unlockSwitch)) return false;
    this.d.chapter = chapter;
    return true;
  }

  check(cond: Condition): boolean {
    const cmp = (a: number, op: string, b: number) =>
      op === "==" ? a === b : op === "!=" ? a !== b : op === ">=" ? a >= b : op === "<=" ? a <= b : op === ">" ? a > b : a < b;
    if ("all" in cond) return cond.all.every((c) => this.check(c));
    if ("any" in cond) return cond.any.some((c) => this.check(c));
    if ("switch" in cond) return this.getSwitch(cond.switch) === (cond.is ?? true);
    if ("var" in cond) return cmp(this.getVar(cond.var), cond.op, cond.value);
    if ("rep" in cond) return cmp(this.getRep(cond.rep), cond.op, cond.value);
    if ("puzzle" in cond) return this.getPuzzle(cond.puzzle) === cond.state;
    if ("chapter" in cond) return cmp(this.d.chapter, cond.chapter, cond.value);
    if ("repTier" in cond) {
      const tiers = this.data?.progression.factions?.find((x) => x.id === cond.repTier)?.tiers ?? [];
      const want = tiers.findIndex((t) => t.id === cond.atLeast);
      const cur = tiers.findIndex((t) => t.id === this.repTier(cond.repTier)?.id);
      return want >= 0 && cur >= want;
    }
    return false;
  }
}
