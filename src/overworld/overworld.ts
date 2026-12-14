import type { GameData } from "../core/data";
import type { MapDef, NpcDef } from "../core/types";
import { type Creature, createCreature } from "../core/creature";
import { type Rng, randInt } from "../core/rng";
import type { Facing, GameState } from "./gameState";

export type StepResult =
  | { kind: "blocked" }
  | { kind: "moved"; fastTravelUnlocked?: string }
  | { kind: "warped"; map: string }
  | { kind: "encounter"; wild: Creature };

const DIRS: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

/** Headless overworld rules: movement, collision, warps, grass encounters, NPC lookup, fast travel. */
export class Overworld {
  constructor(public data: GameData, public state: GameState, public rng: Rng) {
    this.initPuzzles(this.map);
  }

  get map(): MapDef { return this.data.getMap(this.state.d.position.map); }

  initPuzzles(map: MapDef) {
    for (const [k, p] of Object.entries(map.puzzles ?? {})) if (this.state.getPuzzle(k) === undefined) this.state.setPuzzle(k, p.initial);
  }

  tile(x: number, y: number) {
    const row = this.map.tiles[y];
    if (!row || x < 0 || x >= row.length) return null;
    return this.map.legend[row[x]] ?? null;
  }

  visibleNpcs(): NpcDef[] {
    return this.map.npcs.filter((n) => !n.visibleIf || this.state.check(n.visibleIf));
  }
  npcAt(x: number, y: number) { return this.visibleNpcs().find((n) => n.x === x && n.y === y) ?? null; }

  /** Turns to face `dir` and tries to step one tile. */
  step(dir: Facing): StepResult {
    const pos = this.state.d.position;
    pos.facing = dir;
    const [dx, dy] = DIRS[dir];
    const nx = pos.x + dx, ny = pos.y + dy;
    const t = this.tile(nx, ny);
    if (!t || t.solid || this.npcAt(nx, ny)) return { kind: "blocked" };
    pos.x = nx; pos.y = ny;

    const warp = this.map.warps.find((w) => w.x === nx && w.y === ny && (!w.requires || this.state.check(w.requires)));
    if (warp) {
      this.warpTo(String(warp.toMap), warp.toX, warp.toY);
      return { kind: "warped", map: String(warp.toMap) };
    }
    let fastTravelUnlocked: string | undefined;
    const ft = this.map.fastTravelNode;
    if (ft && ft.x === nx && ft.y === ny && !this.state.hasFastTravel(ft.id)) {
      this.state.unlockFastTravel(ft.id);
      fastTravelUnlocked = ft.id;
    }
    if (t.grass && this.map.encounters) {
      const enc = this.rollEncounter();
      if (enc) return { kind: "encounter", wild: enc };
    }
    return { kind: "moved", fastTravelUnlocked };
  }

  warpTo(map: string, x: number, y: number) {
    const pos = this.state.d.position;
    pos.map = map; pos.x = x; pos.y = y;
    this.initPuzzles(this.map);
  }

  rollEncounter(): Creature | null {
    const enc = this.map.encounters!;
    if (this.rng.next() >= enc.rate) return null;
    const total = enc.table.reduce((s, e) => s + e.weight, 0);
    let r = this.rng.next() * total;
    for (const e of enc.table) {
      r -= e.weight;
      if (r < 0) return createCreature(this.data, { speciesId: String(e.speciesId), level: randInt(this.rng, e.minLevel, e.maxLevel), rng: this.rng });
    }
    return null;
  }

  facingNpc(): NpcDef | null {
    const pos = this.state.d.position;
    const [dx, dy] = DIRS[pos.facing];
    return this.npcAt(pos.x + dx, pos.y + dy);
  }

  /** All unlocked fast-travel nodes across the world. */
  fastTravelTargets() {
    return [...this.data.maps.values()]
      .filter((m) => m.fastTravelNode && this.state.hasFastTravel(m.fastTravelNode.id))
      .map((m) => ({ node: m.fastTravelNode!.id, map: m.id, x: m.fastTravelNode!.x, y: m.fastTravelNode!.y, name: m.name }));
  }
  fastTravel(node: string): boolean {
    const t = this.fastTravelTargets().find((f) => f.node === node);
    if (!t) return false;
    this.warpTo(t.map, t.x, t.y);
    return true;
  }
}
