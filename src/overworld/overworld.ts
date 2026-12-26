import type { GameData } from "../core/data";
import type { MapDef, NpcDef, ScriptCmd, TriggerDef } from "../core/types";
import { type Creature, createCreature } from "../core/creature";
import { rootSpecies } from "../core/forms";
import { wildAbility } from "../core/training";
import { type Rng, randInt } from "../core/rng";
import type { Facing, GameState } from "./gameState";
import { mapNow } from "./mapState";

/**
 * Free-movement overworld. Maps are still drawn and collided as tiles, but the player moves
 * continuously: `state.d.position` is the player's centre in tile units (x = 3.5 is the middle
 * of column 3), and map data (NPCs, warps, nodes, start points) names tiles by their indices.
 */
export type MoveEvent =
  | { kind: "warped"; map: string }
  | { kind: "encounter"; wild: Creature }
  | { kind: "fastTravelUnlocked"; node: string }
  | { kind: "trigger"; id: string; script: ScriptCmd[] };

/** Outcome of interacting with a waystone. */
export type WaystoneResult =
  | { kind: "blocked"; node: string; text: string }
  /** Attuned (or already attuned) but nobody in the party can carry the player. */
  | { kind: "noCarrier"; node: string; newlyAttuned: boolean }
  | { kind: "ready"; node: string; newlyAttuned: boolean; targets: FastTravelTarget[] };
export interface FastTravelTarget { node: string; map: string; x: number; y: number; name: string }

/** Half the player's collision box, in tiles. */
export const PLAYER_HALF = 0.3;
/** Half an NPC's collision box, in tiles. */
export const NPC_HALF = 0.4;
/** Tiles per second. */
export const WALK_SPEED = 4.5;
export const RUN_SPEED = 7.5;
/** Tiles of distance walked through grass per encounter roll (one roll per tile keeps map rates comparable). */
export const ENCOUNTER_DISTANCE = 1;
/** How far ahead of the player's centre an NPC can be talked to, in tiles. */
export const REACH = 1.1;
/** How far off a clear lane (in tiles) the player can be and still be nudged around a corner. */
export const CORNER_SLACK = 0.4;

const FACING_VEC: Record<Facing, [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
/** Seconds for speed to close ~63% of the gap to the target when starting and when stopping. */
export const ACCEL_TIME = 0.06;
export const DECEL_TIME = 0.05;
/** Distance along the leader's path between each party member walking behind. */
export const FOLLOW_GAP = 0.85;
/** How many party members walk behind the player: only the lead, the one that goes into battle first. */
export const MAX_FOLLOWERS = 1;
/** Nearest of 8 compass directions to an angle (0 = right, clockwise in screen space). */
export const octant = (heading: number) => ((Math.round(heading / (Math.PI / 4)) % 8) + 8) % 8;
const EPS = 1e-6;

export class Overworld {
  /** Grass distance walked since the last encounter roll. */
  grassDistance = 0;
  /** False right after a warp until the player steps off every warp zone, so arrivals don't bounce back. */
  private warpArmed = false;
  /** Trigger ids the player was inside after the last move, so "enter" fires once per entry. */
  private insideTriggers = new Set<string>();
  /** "run" triggers that already fired during the current stay inside them. */
  private ranIn = new Set<string>();

  /** Testing switches from the debug menu; not saved. */
  debug: { noclip: boolean; noEncounters: boolean; /** The field all battles start on, whatever the map says; "" = none. */ battleField?: string } = { noclip: false, noEncounters: false };

  /** Current velocity in tiles per second (eases toward the input, not saved). */
  vel = { x: 0, y: 0 };
  /** Recent leader positions, newest first; party members walk along it. */
  private trail: { x: number; y: number }[] = [];

  constructor(public data: GameData, public state: GameState, public rng: Rng) {
    state.bind(data);
    this.initPuzzles(this.map);
    this.resetTrail();
  }

  /** Direction the player faces, in radians (0 = right, PI/2 = down). */
  get heading(): number {
    const pos = this.state.d.position;
    if (pos.heading !== undefined) return pos.heading;
    const [fx, fy] = FACING_VEC[pos.facing];
    return Math.atan2(fy, fx);
  }

  private resetTrail() {
    const pos = this.state.d.position;
    this.trail = [{ x: pos.x, y: pos.y }];
    this.vel = { x: 0, y: 0 };
  }

  /** Positions of the party members walking behind the leader, nearest first. */
  followers(count = MAX_FOLLOWERS): { x: number; y: number; heading: number }[] {
    const out: { x: number; y: number; heading: number }[] = [];
    let walked = 0, i = 0;
    for (let n = 1; n <= count; n++) {
      const want = n * FOLLOW_GAP;
      while (i < this.trail.length - 1 && walked + this.seg(i) < want) { walked += this.seg(i); i++; }
      const a = this.trail[i], b = this.trail[i + 1];
      if (!b) { out.push({ x: a.x, y: a.y, heading: out.at(-1)?.heading ?? this.heading }); continue; }
      const t = Math.min(1, (want - walked) / (this.seg(i) || 1));
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, heading: Math.atan2(a.y - b.y, a.x - b.x) });
    }
    return out;
  }
  private seg(i: number) { const a = this.trail[i], b = this.trail[i + 1]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; }
  private recordTrail() {
    const pos = this.state.d.position, head = this.trail[0];
    if (head && Math.hypot(pos.x - head.x, pos.y - head.y) < 0.05) return;
    this.trail.unshift({ x: pos.x, y: pos.y });
    // keep just enough path for the last follower
    let len = 0;
    for (let i = 0; i < this.trail.length - 1; i++) {
      len += this.seg(i);
      if (len > FOLLOW_GAP * 4) { this.trail.length = i + 2; break; }
    }
  }

  get map(): MapDef { return mapNow(this.data.getMap(this.state.d.position.map), this.state); }

  initPuzzles(map: MapDef) {
    for (const [k, p] of Object.entries(map.puzzles ?? {})) if (this.state.getPuzzle(k) === undefined) this.state.setPuzzle(k, p.initial);
  }

  /** Tile properties at a tile index, or null outside the map. */
  tile(tx: number, ty: number) {
    const row = this.map.tiles[ty];
    if (!row || tx < 0 || tx >= row.length) return null;
    return this.map.legend[row[tx]] ?? null;
  }
  /** Tile under a point in tile units. */
  tileAt(x: number, y: number) { return this.tile(Math.floor(x), Math.floor(y)); }

  visibleNpcs(): NpcDef[] {
    return this.map.npcs.filter((n) => !n.visibleIf || this.state.check(n.visibleIf));
  }

  /** True if a box of half-size `half` centred at (x, y) overlaps a wall, the map edge or an NPC. */
  blocked(x: number, y: number, half = PLAYER_HALF): boolean {
    const x0 = Math.floor(x - half), x1 = Math.floor(x + half - EPS);
    const y0 = Math.floor(y - half), y1 = Math.floor(y + half - EPS);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const t = this.tile(tx, ty);
        if (!t || (t.solid && !this.debug.noclip)) return true;
      }
    }
    if (this.debug.noclip) return false;
    for (const n of this.visibleNpcs()) {
      const nx = n.x + 0.5, ny = n.y + 0.5;
      if (Math.abs(nx - x) < NPC_HALF + half && Math.abs(ny - y) < NPC_HALF + half) return true;
    }
    return false;
  }

  /**
   * Advances movement by `dt` seconds with input (ix, iy) in -1..1 per axis (diagonals are
   * normalised). Walls are resolved per axis, so the player slides along them.
   * Returns at most one event (warp, encounter or fast-travel unlock).
   */
  /**
   * Advances movement by `dt` seconds. `ix`/`iy` is the input direction: keys give -1/0/1 per axis,
   * an analog stick gives any vector up to length 1, and a part-tilted stick walks slower.
   * Speed eases toward the target over ACCEL_TIME/DECEL_TIME; the player turns to face the input at once.
   */
  update(dt: number, ix: number, iy: number, running = false): MoveEvent | null {
    const pos = this.state.d.position;
    dt = Math.min(dt, 0.1);
    let len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; len = 1; }
    if (len >= EPS) {
      pos.heading = Math.atan2(iy, ix);
      pos.facing = Math.abs(ix) > Math.abs(iy) ? (ix > 0 ? "right" : "left") : iy > 0 ? "down" : "up";
    }
    const top = running ? RUN_SPEED : WALK_SPEED;
    const tx = ix * top, ty = iy * top;
    const k = 1 - Math.exp(-dt / (len >= EPS ? ACCEL_TIME : DECEL_TIME));
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.y += (ty - this.vel.y) * k;
    if (len < EPS && Math.hypot(this.vel.x, this.vel.y) < 0.05) { this.vel = { x: 0, y: 0 }; return null; }

    const dx = this.vel.x * dt, dy = this.vel.y * dt;
    const sx = pos.x, sy = pos.y;
    // sub-steps keep fast movement from skipping through thin walls
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.25));
    for (let i = 0; i < steps; i++) {
      const sx0 = pos.x, sy0 = pos.y;
      const mx = this.allowed(pos.x, pos.y, dx / steps, 0);
      pos.x += mx;
      const my = this.allowed(pos.x, pos.y, 0, dy / steps);
      pos.y += my;
      // stop pushing into walls so speed doesn't build up against them
      if (Math.abs(mx) < Math.abs(dx / steps) - 1e-9) this.vel.x = 0;
      if (Math.abs(my) < Math.abs(dy / steps) - 1e-9) this.vel.y = 0;
      // straight-line input that clips a corner: slide sideways around it
      if (pos.x === sx0 && pos.y === sy0 && len >= EPS) {
        const ax = Math.abs(ix) < 0.2 ? 0 : Math.sign(ix), ay = Math.abs(iy) < 0.2 ? 0 : Math.sign(iy);
        this.cornerNudge(ax, ay, (top * len * dt) / steps);
      }
    }
    const moved = Math.hypot(pos.x - sx, pos.y - sy);
    if (moved < EPS) return null;
    this.recordTrail();
    return this.afterMove(moved, running);
  }

  /**
   * When moving along one axis is blocked only by the edge of an obstacle (the player is less
   * than CORNER_SLACK off a clear lane), shift sideways toward the lane so they slip past.
   */
  private cornerNudge(nx: number, ny: number, step: number) {
    if (nx !== 0 && ny !== 0) return;               // diagonal input already slides
    const pos = this.state.d.position;
    const along: [number, number] = nx !== 0 ? [Math.sign(nx), 0] : [0, Math.sign(ny)];
    const side: [number, number] = nx !== 0 ? [0, 1] : [1, 0];
    for (const dir of [1, -1]) {
      for (let off = 0.05; off <= CORNER_SLACK + 1e-9; off += 0.05) {
        const px = pos.x + side[0] * dir * off, py = pos.y + side[1] * dir * off;
        if (this.blocked(px, py)) break;           // can't get there sideways
        if (!this.blocked(px + along[0] * 0.05, py + along[1] * 0.05)) {
          const mx = side[0] * dir * Math.min(step, off), my = side[1] * dir * Math.min(step, off);
          if (!this.blocked(pos.x + mx, pos.y + my)) { pos.x += mx; pos.y += my; }
          return;
        }
      }
    }
  }

  /**
   * How much of a single-axis move (dx or dy, the other zero) fits before touching something.
   * A blocked move is bisected so the player ends flush against walls instead of a sub-step short.
   */
  private allowed(x: number, y: number, dx: number, dy: number): number {
    const d = dx || dy;
    if (d === 0) return 0;
    if (!this.blocked(x + dx, y + dy)) return d;
    let lo = 0, hi = 1;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (this.blocked(x + dx * mid, y + dy * mid)) hi = mid; else lo = mid;
    }
    return d * lo;
  }

  private afterMove(moved: number, running = false): MoveEvent | null {
    const pos = this.state.d.position;
    const cx = Math.floor(pos.x), cy = Math.floor(pos.y);
    const onWarp = this.map.warps.find((w) => cx >= w.x && cx < w.x + (w.w ?? 1) && cy >= w.y && cy < w.y + (w.h ?? 1));
    if (!onWarp) this.warpArmed = true;
    else if (this.warpArmed && (!onWarp.requires || this.state.check(onWarp.requires))) {
      this.warpTo(String(onWarp.toMap), onWarp.toX, onWarp.toY);
      return { kind: "warped", map: String(onWarp.toMap) };
    }
    const trig = this.checkTriggers(cx, cy, running);
    if (trig) return trig;
    const ft = this.map.fastTravelNode;
    if (ft && !ft.requiresInteract && !this.waystoneDef(ft.id) && cx === ft.x && cy === ft.y && !this.state.hasFastTravel(ft.id)) {
      this.state.unlockFastTravel(ft.id);
      return { kind: "fastTravelUnlocked", node: ft.id };
    }
    if (this.tileAt(pos.x, pos.y)?.grass && this.map.encounters) {
      this.grassDistance += moved;
      while (this.grassDistance >= ENCOUNTER_DISTANCE) {
        this.grassDistance -= ENCOUNTER_DISTANCE;
        const enc = this.rollEncounter();
        if (enc) { this.grassDistance = 0; return { kind: "encounter", wild: enc }; }
      }
    }
    return null;
  }

  private triggersAt(tx: number, ty: number): TriggerDef[] {
    return (this.map.triggers ?? []).filter((t) => tx >= t.x && tx < t.x + (t.w ?? 1) && ty >= t.y && ty < t.y + (t.h ?? 1));
  }
  private checkTriggers(cx: number, cy: number, running: boolean): MoveEvent | null {
    const here = this.triggersAt(cx, cy);
    const ids = new Set(here.map((t) => t.id));
    for (const id of [...this.ranIn]) if (!ids.has(id)) this.ranIn.delete(id);
    let fired: MoveEvent | null = null;
    for (const t of here) {
      if (fired) break;
      const entering = !this.insideTriggers.has(t.id);
      const want = t.on === "enter" ? entering : running && !this.ranIn.has(t.id);
      if (!want) continue;
      const onceKey = `trigger:${this.map.id}:${t.id}`;
      if (t.once && this.state.getSwitch(onceKey)) continue;
      if (t.requires && !this.state.check(t.requires)) continue;
      if (t.once) this.state.setSwitch(onceKey, true);
      if (t.on === "run") this.ranIn.add(t.id);
      fired = { kind: "trigger", id: t.id, script: t.script };
    }
    this.insideTriggers = ids;
    return fired;
  }

  /**
   * If the player stands somewhere they could not have walked to (a save from before a map was
   * reshaped can put them inside rock or off the edge), move them to the nearest free tile.
   * Returns true if they were moved.
   */
  settleOnFreeTile(): boolean {
    const pos = this.state.d.position;
    if (!this.blocked(pos.x, pos.y)) return false;
    const h = this.map.tiles.length, w = this.map.tiles[0].length;
    const sx = Math.min(w - 1, Math.max(0, Math.floor(pos.x))), sy = Math.min(h - 1, Math.max(0, Math.floor(pos.y)));
    // breadth-first by ring, so the nearest free tile wins
    for (let r = 1; r < Math.max(w, h); r++) for (let y = sy - r; y <= sy + r; y++) for (let x = sx - r; x <= sx + r; x++) {
      if (Math.max(Math.abs(x - sx), Math.abs(y - sy)) !== r || x < 0 || y < 0 || x >= w || y >= h) continue;
      if (!this.blocked(x + 0.5, y + 0.5)) { this.warpTo(pos.map, x, y); return true; }
    }
    return false;
  }

  /** Places the player at the centre of tile (tx, ty) on `map`. */
  warpTo(map: string, tx: number, ty: number) {
    const pos = this.state.d.position;
    pos.map = map; pos.x = tx + 0.5; pos.y = ty + 0.5;
    this.warpArmed = false;
    this.grassDistance = 0;
    this.resetTrail();
    this.initPuzzles(this.map);
    // arriving inside a zone doesn't count as entering it, except for scenes that only happen once
    this.insideTriggers = new Set(this.triggersAt(tx, ty).filter((t) => !t.once).map((t) => t.id));
    this.ranIn.clear();
  }

  rollEncounter(): Creature | null {
    const enc = this.map.encounters!;
    if (this.debug.noEncounters) return null;
    if (!this.state.d.party.some((c) => c.hp > 0)) return null; // nobody to fight with
    return this.rng.next() < enc.rate ? this.pickWild() : null;
  }
  /** One of the wild creatures that live here: the one met, or a second one beside it when somebody travels with the player. */
  pickWild(): Creature | null {
    const enc = this.map.encounters, rare = this.data.progression.wildItem;
    if (!enc) return null;
    const total = enc.table.reduce((s, e) => s + e.weight, 0);
    let r = this.rng.next() * total;
    for (const e of enc.table) {
      r -= e.weight;
      if (r >= 0) continue;
      const level = randInt(this.rng, e.minLevel, e.maxLevel), ability = wildAbility(this.data, String(e.speciesId), this.rng);
      const wild = createCreature(this.data, { speciesId: String(e.speciesId), level, ability, rng: this.rng });
      if (rare && this.rng.next() < rare.chance) wild.item = rare.item;
      return wild;
    }
    return null;
  }

  /** The NPC the player would talk to: the closest one within reach in front of them. */
  facingNpc(): NpcDef | null {
    const pos = this.state.d.position;
    const fx = Math.cos(this.heading), fy = Math.sin(this.heading);
    // across a counter (a healer's or shop desk) the reach grows by one tile
    const reach = REACH + NPC_HALF + (this.tileAt(pos.x + fx * (PLAYER_HALF + 0.5), pos.y + fy * (PLAYER_HALF + 0.5))?.counter ? 1 : 0);
    let best: NpcDef | null = null, bestD = Infinity;
    for (const n of this.visibleNpcs()) {
      const dx = n.x + 0.5 - pos.x, dy = n.y + 0.5 - pos.y;
      const ahead = dx * fx + dy * fy;              // distance along the facing direction
      const side = Math.abs(dx * fy - dy * fx);     // distance off that line
      if (ahead <= 0 || ahead > reach || side > NPC_HALF + PLAYER_HALF) continue;
      const d = Math.hypot(dx, dy);
      if (d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  /** True if the player is close enough to tile (tx, ty) to interact with something on it. */
  nearTile(tx: number, ty: number, reach = REACH): boolean {
    const pos = this.state.d.position;
    return Math.hypot(tx + 0.5 - pos.x, ty + 0.5 - pos.y) <= reach + 0.5;
  }

  // ---------------------------------------------------------------- waystones / fast travel
  /** The progression.json waystone entry for a node id, if it is a waystone. */
  waystoneDef(node: string) { return this.data.progression.waystones?.nodes.find((n) => n.id === node); }
  waystoneBlocked(node: string) {
    const w = this.waystoneDef(node);
    return !!w?.blockedIf && this.state.check(w.blockedIf);
  }
  /** True if a party member belongs to the waystone line (alternate forms count through baseSpecies). */
  hasWaystoneCarrier(): boolean {
    const line = new Set((this.data.progression.waystones?.lineSpecies ?? []).map(String));
    return this.state.d.party.some((c) => line.has(c.speciesId) || line.has(rootSpecies(this.data.species, c.speciesId)));
  }
  /** The waystone on this map if the player is close enough to touch it. */
  nearbyWaystone(): string | null {
    const ft = this.map.fastTravelNode;
    return ft && this.waystoneDef(ft.id) && this.nearTile(ft.x, ft.y) ? ft.id : null;
  }
  /** Touching a waystone attunes it (unless blocked); travelling needs a carrier from the waystone line. */
  useWaystone(node: string): WaystoneResult {
    if (this.waystoneBlocked(node)) {
      return { kind: "blocked", node, text: this.waystoneDef(node)?.blockedText ?? "The tunnel behind this waystone has collapsed." };
    }
    const newlyAttuned = !this.state.hasFastTravel(node);
    this.state.unlockFastTravel(node);
    if (!this.hasWaystoneCarrier()) return { kind: "noCarrier", node, newlyAttuned };
    return { kind: "ready", node, newlyAttuned, targets: this.fastTravelTargets().filter((t) => t.node !== node) };
  }

  /** Unlocked nodes the player can travel to now (blocked waystones excluded; waystones need a carrier). */
  fastTravelTargets(): FastTravelTarget[] {
    const carrier = this.hasWaystoneCarrier();
    return [...this.data.maps.values()]
      .filter((m) => m.fastTravelNode && this.state.hasFastTravel(m.fastTravelNode.id))
      .filter((m) => !this.waystoneDef(m.fastTravelNode!.id) || (carrier && !this.waystoneBlocked(m.fastTravelNode!.id)))
      .map((m) => ({ node: m.fastTravelNode!.id, map: m.id, x: m.fastTravelNode!.x, y: m.fastTravelNode!.y, name: this.waystoneDef(m.fastTravelNode!.id)?.name ?? m.name }));
  }
  /** Travels to an unlocked node; arrival is the tile below the node so the player isn't standing on it. */
  fastTravel(node: string): boolean {
    const t = this.fastTravelTargets().find((f) => f.node === node);
    if (!t) return false;
    const below = this.data.getMap(t.map).tiles[t.y + 1]?.[t.x];
    const free = below !== undefined && !this.data.getMap(t.map).legend[below]?.solid;
    this.warpTo(t.map, t.x, free ? t.y + 1 : t.y);
    return true;
  }
}
