import type { GameData } from "../core/data";
import type { Creature } from "../core/creature";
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
  position: { map: Id; x: number; y: number; facing: Facing };
  playTimeSec: number;
  rngSeed: number;
}

export class GameState {
  constructor(public d: GameStateData) {}

  static fresh(data: GameData, seed = 12345): GameState {
    const w = data.world;
    return new GameState({
      version: SAVE_VERSION,
      switches: {}, variables: {}, reputation: {}, fastTravel: [], chapter: data.progression.chapters[0]?.id ?? 1,
      puzzles: {}, party: [], box: [], bag: {}, money: 0,
      position: { map: String(w.startMap), x: w.startX + 0.5, y: w.startY + 0.5, facing: "down" },
      playTimeSec: 0, rngSeed: seed,
    });
  }

  getSwitch(k: string) { return !!this.d.switches[k]; }
  setSwitch(k: string, v: boolean) { this.d.switches[k] = v; }
  getVar(k: string) { return this.d.variables[k] ?? 0; }
  setVar(k: string, v: number) { this.d.variables[k] = v; }
  addVar(k: string, v: number) { this.d.variables[k] = this.getVar(k) + v; }
  getRep(f: string) { return this.d.reputation[f] ?? 0; }
  addRep(f: string, v: number) { this.d.reputation[f] = this.getRep(f) + v; }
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
  addCreature(c: Creature) { (this.d.party.length < 6 ? this.d.party : this.d.box).push(c); }

  /** Current chapter's level cap from progression.json. */
  levelCap(data: GameData): number {
    const ch = data.progression.chapters.find((c) => c.id === this.d.chapter);
    return ch?.levelCap ?? 100;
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
    return false;
  }
}
