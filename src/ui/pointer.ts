/**
 * Mouse, touchpad and touch support without each screen handling raw events. While a frame is
 * drawn, anything clickable registers a hit region (in the logical pixels it was drawn at); the
 * regions of the last finished frame answer the pointer. Hovering a row moves the keyboard cursor
 * to it, clicking it moves the cursor and then presses A, so mouse and keys never disagree about
 * what is selected.
 */
export interface HitRegion { x: number; y: number; w: number; h: number; click: () => void; hover?: () => void }

let building: HitRegion[] = [];
let live: HitRegion[] = [];
let originY = 0;

/** Where the screen being drawn starts (the bottom screen sits below the top one). */
export function setHitOrigin(y: number) { originY = y; }
export function hit(x: number, y: number, w: number, h: number, click: () => void, hover?: () => void) {
  building.push({ x, y: y + originY, w, h, click, hover });
}
/** A selectable row or button: hovering selects index i, clicking selects it and confirms. */
export function pickHit(x: number, y: number, w: number, h: number, i: number, select: (i: number) => void, confirm: () => void) {
  hit(x, y, w, h, () => { select(i); confirm(); }, () => select(i));
}
/** What a list or button row does under the pointer: select an index, then confirm it. */
export interface Pick { select: (i: number) => void; confirm: () => void }
export function pickWith(p: Pick | undefined, x: number, y: number, w: number, h: number, i: number) { if (p) pickHit(x, y, w, h, i, p.select, p.confirm); }
/** Called once a frame is fully drawn. */
export function endHitFrame() { live = building; building = []; }
/** The topmost region under a point (later registrations are drawn on top). */
export function hitAt(x: number, y: number): HitRegion | undefined {
  for (let i = live.length - 1; i >= 0; i--) {
    const r = live[i];
    if (x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) return r;
  }
  return undefined;
}
/** For tests. */
export function liveHits(): readonly HitRegion[] { return live; }
