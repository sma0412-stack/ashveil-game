import type { MapDef, TileDef } from "../core/types";
import type { GameState } from "./gameState";

const alts = new WeakMap<MapDef, [string, TileDef][]>(), seen = new WeakMap<MapDef, Map<string, MapDef>>();

/** The map as it stands right now: tiles whose `alt` condition holds are swapped for their other self. The same state gives the same object. */
export function mapNow(m: MapDef, state: GameState): MapDef {
  let changing = alts.get(m);
  if (!changing) { changing = Object.entries(m.legend).filter(([, t]) => t.alt); alts.set(m, changing); }
  if (!changing.length) return m;
  const on = changing.map(([, t]) => (state.check(t.alt!.if) ? 1 : 0)).join("");
  let known = seen.get(m);
  if (!known) seen.set(m, known = new Map());
  let now = known.get(on);
  if (!now) {
    const legend = { ...m.legend };
    changing.forEach(([ch, t], i) => { if (on[i] === "1") legend[ch] = { ...t, ...t.alt }; });
    known.set(on, now = { ...m, legend });
  }
  return now;
}
