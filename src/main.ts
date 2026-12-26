import { QuestScreen } from "./ui/quests";
import { drawVista } from "./render/vista";
import { fetchReader, loadGameData, type GameData } from "./core/data";
import { calcStats, createCreature, creatureFromTrainerMon, displayName, healCreature, type Creature } from "./core/creature";
import { SeededRng } from "./core/rng";
import { Battle, type Action, type BattleCreature, type SlotRef } from "./battle/battle";
import { chooseActions } from "./battle/ai";
import { ponderAll, think, type Thinking } from "./battle/expert";
import { GameState } from "./overworld/gameState";
import { MAX_FOLLOWERS, Overworld, octant } from "./overworld/overworld";
import { runScript, type ScriptRequest } from "./overworld/script";
import { deserializeSave, localStorageBackend, serializeSave } from "./overworld/save";
import { SpriteCache } from "./render/sprites";
import { setContext, SCALE, text, panel, darkPanel, wrap as gfxWrap, cursorArrow, outlined, fillRound, textWidth, ease, PAL, ppText, typeColor as typeColorFn } from "./ui/gfx";
import { World3D } from "./render3d/world3d";
import { drawDepths } from "./render/depths";
import { OverworldRenderer, themeOf, hasDepths, drawPerson, drawTraderPack, drawGrassOver, drawObjectNpc, dir4, outfitFor, PLAYER_OUTFIT, type FigureDraw } from "./render/overworld";
import { openDebug } from "./ui/debug";
import { ShopScreen } from "./ui/shop";
import { BagScreen, canBeHeld } from "./ui/bag";
import { type FieldHost, openService, SheetScreen } from "./ui/prepare";
import { EvolutionScreen } from "./ui/evolution";
import { MoveLearnScreen, learnLines } from "./ui/moveLearn";
import { PartyScreen, ListScreen, SummaryScreen, fieldEntries, type MenuOption, type PartyEntry, type Screen } from "./ui/party";
import { BattleScene, drawMessage, drawCommand, drawMoves, drawBottomList, trainerLabel, type Line } from "./ui/battleScene";
import type { BossDef, Id, ItemDef, ScriptCmd, TrainerDef, TrainerMon } from "./core/types";
import { findEvolution, type EvoTrigger } from "./core/evolution";
import { hitAt, endHitFrame, setHitOrigin, pickHit, type Pick } from "./ui/pointer";
import { HINGE, bottomBackdrop, button, navPad, minimap } from "./ui/touchScreen";
import { CALL, COMMANDS } from "./ui/battleScene";

const W = 480, H = 320, T = 32;
const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
setContext(ctx);
const sprites = new SpriteCache();

// ------------------------------------------------------------------ screen layout
// "dual": the scene on a top screen and a touch panel below it, as on dual-screen handhelds.
// "single" (the default): the scene alone. F2 or Menu > Settings switches; the choice is remembered.
let dual = localStorage.getItem("ashveil.layout") === "dual";
/** The overworld in 3D (the default) or the flat 2D painting, which is also the fallback without WebGL. */
let gfx3d = localStorage.getItem("ashveil.gfx") !== "2d";
/** Battle style: whether the player may switch before a trainer's next creature comes in. */
let shiftStyle = localStorage.getItem("ashveil.style") !== "set";
let world3d: World3D | null | undefined; // undefined: not tried yet; null: no WebGL
function get3d(): World3D | null {
  if (world3d === undefined) { try { world3d = new World3D(W * SCALE, H * SCALE); } catch (e) { console.warn("3D view unavailable", e); world3d = null; } }
  return world3d;
}
// Mouse and touch input is off unless turned on in Menu > Settings; the game is played on keys.
let pointerOn = localStorage.getItem("ashveil.pointer") === "on";
function setPointer(on: boolean) { pointerOn = on; localStorage.setItem("ashveil.pointer", on ? "on" : "off"); pointerWalk = null; }
const totalH = () => (dual ? H * 2 + HINGE : H);
function applyLayout() {
  canvas.width = W * SCALE; canvas.height = totalH() * SCALE;
  fitCanvas();
}
/** Largest whole-window fit that keeps the aspect ratio. */
function fitCanvas() {
  const k = Math.min(window.innerWidth / W, window.innerHeight / totalH());
  canvas.style.width = `${Math.floor(W * k)}px`; canvas.style.height = `${Math.floor(totalH() * k)}px`;
  canvas.style.maxWidth = "none"; canvas.style.maxHeight = "none";
}
/** In the desktop app the window takes the shape of the layout, unless it fills the screen. A browser tab keeps its own. */
function fitWindow() {
  const wide = outerWidth - innerWidth, high = outerHeight - innerHeight, room = 0.88;
  if (location.protocol !== "app:" || document.fullscreenElement || outerWidth >= screen.availWidth) return;
  const k = Math.min((screen.availWidth * room - wide) / W, (screen.availHeight * room - high) / totalH());
  const w = Math.round(W * k) + wide, h = Math.round(totalH() * k) + high;
  window.resizeTo(w, h);
  window.moveTo(Math.round((screen.availWidth - w) / 2), Math.round((screen.availHeight - h) / 2));
}
function setLayout(d: boolean) { dual = d; localStorage.setItem("ashveil.layout", d ? "dual" : "single"); applyLayout(); fitWindow(); }
window.addEventListener("resize", fitCanvas);
applyLayout();
if (dual) fitWindow(); // the app opens in the shape of one screen
const store = localStorageBackend();

let data: GameData;
let state: GameState;
let ow: Overworld;
let rng: SeededRng;

// ------------------------------------------------------------------ modes
type DialogMode = { kind: "dialog"; gen: Generator<ScriptRequest, any, any>; req: ScriptRequest | null; cursor: number; t0: number };
type MenuMode = { kind: "menu"; items: { label: string; run: () => void }[]; cursor: number; title: string; back?: () => void };
/** offer: the opponent is about to send in its next creature, switch first? shift: to whom. */
type BattlePhase = "log" | "command" | "moves" | "target" | "bag" | "bagTarget" | "party" | "replace" | "offer" | "shift";
type BattleMode = {
  kind: "battle"; b: Battle; wild: boolean; trainer?: TrainerDef; onEnd: (won: boolean) => void;
  phase: BattlePhase; slot: number; actions: Action[]; cursor: number; queue: Line[]; scene: BattleScene;
  mega: boolean; z: boolean; tera: boolean; pendingMove?: number; pendingItem?: Id; pocket: number; replaceSlots: number[];
  levelsBefore: Map<string, number>;
  /** How well the other side plays (TrainerDef.aiTier), and what its experts have worked out this turn while the player chooses. */
  tier: number;
  thoughts?: Thinking[];
  /** The full-screen party view while choosing who to switch in, or what to use an item on. */
  overlay?: Screen; overlayPhase?: BattlePhase;
  /** The forget-a-move screen, open over the battle while a level-up offer is decided. */
  learn?: Screen;
};
type Mode = { kind: "title"; cursor: number } | { kind: "overworld" } | DialogMode | MenuMode | BattleMode | { kind: "screen"; screen: Screen };
let mode: Mode = { kind: "title", cursor: 0 };
// Short notices queue up so one never hides another (money, catch, evolution after a battle).
let toast: { text: string; until: number } | null = null;
const toastQueue: string[] = [];
const say = (text: string) => { toastQueue.push(text); };
/** The same from a screen where one thing follows another quickly: the newest notice takes the place of those before it. */
const sayNow = (text: string) => { toastQueue.length = 0; toast = null; say(text); };
const quiet = () => mode.kind === "screen" && !!mode.screen.quiet;
function tickToast(now: number) {
  if ((toast && now < toast.until) || quiet()) return;
  toast = null;
  const next = toastQueue.shift();
  if (next) toast = { text: next, until: now + 1600 + 25 * next.length };
}

// ------------------------------------------------------------------ boot
async function boot() {
  try {
    data = await loadGameData(fetchReader("./data"));
    // looks for regional forms that have no art yet (optional: the game runs without the file)
    fetch("./data/sprite_variants.json").then((r) => (r.ok ? r.json() : [])).then((v) => sprites.setVariants(v)).catch(() => {});
    const errs = data.validate();
    if (errs.length) console.warn("Data validation problems:\n" + errs.join("\n"));
  } catch (e) {
    ctx.fillStyle = "#200"; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#f88"; ctx.font = "12px monospace";
    ctx.fillText("Failed to load ./data/*.json", 10, 20);
    ctx.fillText(String(e).slice(0, 70), 10, 40);
    return;
  }
  requestAnimationFrame(loop);
}

function newGame() {
  state = GameState.fresh(data, (Math.random() * 2 ** 31) | 0);
  rng = new SeededRng(state.d.rngSeed);
  const ng = data.world.newGame;
  for (const p of ng?.party ?? []) state.addCreature(createCreature(data, { speciesId: String(p.speciesId), level: p.level, rng, item: p.item ?? null }));
  for (const [id, n] of Object.entries(ng?.items ?? {})) state.addItem(id, n);
  state.d.money = ng?.money ?? 0;
  ensureTrainerCard();
  ow = new Overworld(data, state, rng);
  startScript(runScript(ng?.script ?? [], state, data));
}

async function continueGame() {
  const text = await store.read("slot1");
  if (!text) { say("No save found."); return; }
  try {
    state = deserializeSave(text);
    rng = new SeededRng(state.d.rngSeed + Date.now());
    ensureTrainerCard();
    ow = new Overworld(data, state, rng);
    const moved = ow.settleOnFreeTile();
    mode = { kind: "overworld" };
    say(moved ? "Game loaded. (This area has changed since you saved, so you have been moved to open ground nearby.)" : "Game loaded.");
  } catch (e) { say(String((e as Error).message)); }
}

/**
 * The player's name and 5-digit ID, shown on the summary screen. There is no naming screen yet,
 * so the name defaults to "Pilgrim"; older saves get an ID the first time they load.
 */
function ensureTrainerCard() {
  state.d.playerName ??= "Pilgrim";
  state.d.trainerId ??= Math.floor(Math.random() * 65536);
}
const trainerCard = () => ({ name: state.d.playerName ?? "Pilgrim", id: state.d.trainerId ?? 0, tera: state.battleRules(data).tera });

// ------------------------------------------------------------------ input
const held = new Set<string>();
let lastFrame = 0;
const AXIS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
};
const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";

// Read-only handle for automated playtests (tools/playtest.mjs). Not used by the game itself.
(window as unknown as { __ashveil: unknown }).__ashveil = { get mode() { return mode; }, get state() { return state; }, get ow() { return ow; }, get data() { return data; }, get moveOffers() { return moveOffers; }, get owRender() { return owRender; }, get world3d() { return world3d; }, sprites, startWildBattle,
  startTrainerBattle: (id: string, second?: string, partner?: string) => startTrainerBattle(data.getTrainer(id), () => {}, second ? data.getTrainer(second) : undefined, partner),
  startWildBoss: (def: BossDef, partner?: string) => startWildBoss(def, () => {}, partner),
  runScript: (cmds: ScriptCmd[]) => startScript(runScript(cmds, state, data)) };

// Letters are matched lower-case, so Shift (running) and Caps Lock don't change what a key does.
const keyOf = (e: KeyboardEvent) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
window.addEventListener("keydown", (e) => {
  const k = keyOf(e);
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(k)) e.preventDefault();
  held.add(k);
  if (k === "F2") { e.preventDefault(); setLayout(!dual); return; }
  if (!e.repeat) onKey(k);
});
window.addEventListener("keyup", (e) => held.delete(keyOf(e)));
window.addEventListener("blur", () => { held.clear(); pointerWalk = null; }); // don't keep walking after alt-tab

// ------------------------------------------------------------------ mouse, touchpad, touch
// Menus register hit regions as they draw (ui/pointer.ts). On the field, holding the pointer walks
// toward it (far away runs), and a quick tap near you turns to face that spot and talks / interacts.
// Right-click (or two-finger click) is Back; the wheel scrolls lists.
let pointerWalk: { id: number; x: number; y: number; sx: number; sy: number; t0: number; moved: boolean } | null = null;
let lastHover = { x: -1, y: -1 };
/** Where the camera and the player were on the last drawn field frame. */
const view = { camX: 0, camY: 0, px: W / 2, py: H / 2 };
const toLogical = (e: { clientX: number; clientY: number }) => {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * totalH() };
};
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointerdown", (e) => {
  canvas.focus();
  if (!pointerOn) return;
  const p = toLogical(e);
  if (e.button === 2) { onKey("x"); return; }
  if (e.button !== 0) return;
  e.preventDefault();
  const r = hitAt(p.x, p.y);
  if (r) { r.click(); return; }
  if (p.y >= H) return; // the bottom screen's background does nothing
  if (mode.kind === "overworld") {
    pointerWalk = { id: e.pointerId, x: p.x, y: p.y, sx: p.x, sy: p.y, t0: performance.now(), moved: false };
    canvas.setPointerCapture(e.pointerId);
  } else if ((mode.kind === "dialog" && mode.req?.kind !== "choice") || (mode.kind === "battle" && mode.phase === "log" && !mode.learn)) onKey("z");
});
canvas.addEventListener("pointermove", (e) => {
  if (!pointerOn) return;
  const p = toLogical(e);
  if (pointerWalk && e.pointerId === pointerWalk.id) {
    pointerWalk.x = p.x; pointerWalk.y = p.y;
    if (Math.hypot(p.x - pointerWalk.sx, p.y - pointerWalk.sy) > 6) pointerWalk.moved = true;
    return;
  }
  if (e.pointerType !== "mouse" || (Math.abs(p.x - lastHover.x) < 1 && Math.abs(p.y - lastHover.y) < 1)) return;
  lastHover = p;
  hitAt(p.x, p.y)?.hover?.();
});
const endWalk = (e: PointerEvent) => {
  if (!pointerWalk || e.pointerId !== pointerWalk.id) return;
  const w = pointerWalk;
  pointerWalk = null;
  if (!w.moved && performance.now() - w.t0 < 300 && mode.kind === "overworld") tapField(w.x, w.y);
};
canvas.addEventListener("pointerup", endWalk);
canvas.addEventListener("pointercancel", (e) => { if (pointerWalk?.id === e.pointerId) pointerWalk = null; });
let wheelAcc = 0;
canvas.addEventListener("wheel", (e) => {
  if (!pointerOn) return;
  e.preventDefault();
  wheelAcc += e.deltaY;
  while (Math.abs(wheelAcc) >= 40) { onKey(wheelAcc > 0 ? "ArrowDown" : "ArrowUp"); wheelAcc -= Math.sign(wheelAcc) * 40; }
}, { passive: false });
/** A tap within reach turns you toward it and interacts, like pressing A while facing it. */
function tapField(x: number, y: number) {
  const dx = x - view.px, dy = y - (view.py - 12);
  if (Math.hypot(dx, dy) > T * 2.2) return;
  if (Math.hypot(dx, dy) > 4) state.d.position.heading = Math.atan2(dy, dx);
  onKey("z");
}
/** Field walking from a held pointer: a direction toward it, running when it is far away. */
function pointerAxis(): { x: number; y: number; run: boolean } {
  if (!pointerWalk || mode.kind !== "overworld") return { x: 0, y: 0, run: false };
  const dx = pointerWalk.x - view.px, dy = pointerWalk.y - (view.py - 12), d = Math.hypot(dx, dy);
  if (d < 10) return { x: 0, y: 0, run: false };
  return { x: dx / d, y: dy / d, run: d > 130 };
}
let autoRun = false;

function moveCursor(k: string, n: number, cur: number, cols = 1) {
  if (n === 0) return 0;
  if (k === "ArrowDown" || k === "s") return (cur + cols) % n;
  if (k === "ArrowUp" || k === "w") return (cur - cols + n) % n;
  if (cols > 1 && (k === "ArrowRight" || k === "d")) return (cur + 1) % n;
  if (cols > 1 && (k === "ArrowLeft" || k === "a")) return (cur - 1 + n) % n;
  return cur;
}

function onKey(k: string) {
  switch (mode.kind) {
    case "title": {
      mode.cursor = moveCursor(k, 2, mode.cursor);
      if (isOk(k)) mode.cursor === 0 ? newGame() : void continueGame();
      break;
    }
    case "overworld": {
      if (isOk(k)) {
        const npc = ow.facingNpc();
        const stone = npc ? null : ow.nearbyWaystone();
        if (npc) startScript(runScript(npc.script, state, data));
        else if (stone) touchWaystone(stone);
      } else if (k === "m" || k === "Escape") openPauseMenu();
      else if (k === "F9" || k === "`") openDebugMenu();
      break;
    }
    case "dialog": dialogKey(mode, k); break;
    case "menu": {
      mode.cursor = moveCursor(k, mode.items.length, mode.cursor);
      if (isOk(k)) mode.items[mode.cursor]?.run();
      else if (isBack(k)) (mode.back ?? (() => (mode = { kind: "overworld" })))();
      break;
    }
    case "battle": battleKey(mode, k); break;
    case "screen": mode.screen.key(k); break;
  }
}

// Gamepad (standard mapping): left stick or d-pad moves, A = confirm, B = back and hold to run,
// Start = menu. Buttons are turned into the same key presses the keyboard sends.
const PAD_KEYS: Record<number, string> = { 0: "z", 1: "x", 9: "m", 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight" };
const padDown = new Set<number>();
const STICK_DEAD_ZONE = 0.2;
let pad = { x: 0, y: 0, run: false };
function pollGamepad() {
  const gp = navigator.getGamepads?.().find((g) => g && g.connected);
  pad = { x: 0, y: 0, run: false };
  if (!gp) { padDown.clear(); return; }
  for (const [i, key] of Object.entries(PAD_KEYS)) {
    const on = !!gp.buttons[+i]?.pressed;
    if (on && !padDown.has(+i)) { padDown.add(+i); onKey(key); }
    else if (!on) padDown.delete(+i);
  }
  // radial dead zone, rescaled so a light push still starts slowly from zero
  const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0, mag = Math.hypot(ax, ay);
  if (mag > STICK_DEAD_ZONE) {
    const scaled = Math.min(1, (mag - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE));
    pad.x = (ax / mag) * scaled; pad.y = (ay / mag) * scaled;
  }
  if (gp.buttons[12]?.pressed) pad.y -= 1;
  if (gp.buttons[13]?.pressed) pad.y += 1;
  if (gp.buttons[14]?.pressed) pad.x -= 1;
  if (gp.buttons[15]?.pressed) pad.x += 1;
  pad.run = !!gp.buttons[1]?.pressed;
}

let frameDt = 0;
function update(now: number) {
  const dt = lastFrame ? (now - lastFrame) / 1000 : 0;
  lastFrame = now;
  frameDt = dt;
  pollGamepad();
  if (mode.kind === "overworld" && moveOffers.length) { openMoveOffer(); return; }
  stage.dark += Math.sign(stage.darkTo - stage.dark) * Math.min(Math.abs(stage.darkTo - stage.dark), dt / 0.7);
  if (mode.kind === "dialog" && mode.req?.kind === "effect" && performance.now() / 1000 >= stage.until) startScript(mode.gen);
  // an expert thinks while the player does, a little every frame
  if (mode.kind === "battle" && mode.thoughts?.length) { const until = performance.now() + 5; for (const t of mode.thoughts) while (performance.now() < until && !think(t)); }
  if (mode.kind !== "overworld" || dt <= 0) { if (ow) ow.vel = { x: 0, y: 0 }; return; }
  let ix = 0, iy = 0;
  for (const [key, [dx, dy]] of Object.entries(AXIS)) if (held.has(key)) { ix += dx; iy += dy; }
  const pa = pointerAxis();
  ix = Math.sign(ix) + pad.x + pa.x; iy = Math.sign(iy) + pad.y + pa.y;
  state.d.playTimeSec += dt;
  const r = ow.update(dt, ix, iy, held.has("Shift") || pad.run || pa.run || autoRun);
  if (r) ow.vel = r.kind === "warped" || r.kind === "fastTravelUnlocked" ? ow.vel : { x: 0, y: 0 };
  if (r?.kind === "encounter") startWildBattle(r.wild);
  if (r?.kind === "fastTravelUnlocked") say("Fast travel point unlocked!");
  if (r?.kind === "trigger") { held.clear(); pointerWalk = null; startScript(runScript(r.script, state, data)); }
}

// ------------------------------------------------------------------ scripts / dialog
/** Script effects on the overworld picture: a shaking floor and a flash fade by themselves, darkness stays until the light comes back. */
const stage = { shakeUntil: 0, flashAt: -9, dark: 0, darkTo: 0, until: 0 };
const EFFECT_TIME = { shake: 1, flash: 0.5, dark: 0.9, light: 0.9 };
function showEffect(effect: keyof typeof EFFECT_TIME) {
  const now = performance.now() / 1000;
  stage.until = now + EFFECT_TIME[effect];
  if (effect === "shake") stage.shakeUntil = now + 1.8; else if (effect === "flash") stage.flashAt = now; else stage.darkTo = effect === "dark" ? 1 : 0;
}
function startScript(gen: Generator<ScriptRequest, any, any>, input?: unknown) {
  const r = gen.next(input);
  if (r.done) { mode = { kind: "overworld" }; stage.darkTo = 0; return; }
  const req = r.value;
  if (req.kind === "battle") {
    startTrainerBattle(data.getTrainer(req.trainerId), (won) => startScript(gen, won), req.secondId ? data.getTrainer(req.secondId) : undefined, req.partnerId);
    return;
  }
  if (req.kind === "bossBattle") {
    startWildBoss(data.getBoss(req.bossId), (won) => startScript(gen, won), req.partnerId);
    return;
  }
  if (req.kind === "warp") { ow.warpTo(String(req.map), req.x, req.y); startScript(gen); return; }
  if (req.kind === "service") { openService(fieldHost, req.service, req.inherited, () => startScript(gen)); return; }
  if (req.kind === "sheet") { const t = data.getTrainer(req.trainerId); fieldHost.show(new SheetScreen(fieldHost, t, teamOf(t.party), () => startScript(gen))); return; }
  if (req.kind === "effect") showEffect(req.effect);
  if (req.kind === "shop") { mode = { kind: "screen", screen: new ShopScreen(data, state, req.shopId, () => startScript(gen)) }; return; }
  mode = { kind: "dialog", gen, req, cursor: 0, t0: performance.now() / 1000 };
}
function dialogKey(m: DialogMode, k: string) {
  if (m.req?.kind === "effect") return; // it goes on by itself (update)
  if (m.req?.kind === "choice") {
    m.cursor = moveCursor(k, m.req.options.length, m.cursor);
    if (isOk(k)) startScript(m.gen, m.cursor);
  } else if (isOk(k)) {
    // the first press finishes the line that is still typing out, the next one moves on
    if (m.req?.kind === "say" && typedChars(m) < m.req.text.length) m.t0 = -1e9;
    else startScript(m.gen);
  }
}
const TYPE_SPEED = 75; // characters per second, as in battle
const typedChars = (m: DialogMode) => Math.floor((performance.now() / 1000 - m.t0) * TYPE_SPEED);

// ------------------------------------------------------------------ waystones
function touchWaystone(node: string) {
  const r = ow.useWaystone(node);
  const attuned = "newlyAttuned" in r && r.newlyAttuned ? "The waystone hums as you touch it. Attuned! " : "";
  if (r.kind === "blocked") { say(r.text); return; }
  if (r.kind === "noCarrier") { say(attuned + "The old burrow beyond is too narrow to follow without a creature of the waystone's line."); return; }
  if (!r.targets.length) { say(attuned + "No other attuned waystones to travel to yet."); return; }
  mode = { kind: "menu", title: "Travel by waystone", cursor: 0, items: [
    ...r.targets.map((t) => ({ label: t.name, run: () => { ow.fastTravel(t.node); mode = { kind: "overworld" }; say(t.name); } })),
    { label: "Stay", run: () => (mode = { kind: "overworld" }) },
  ] };
}

// ------------------------------------------------------------------ pause menu
function openPauseMenu() {
  mode = {
    kind: "menu", title: "Menu", cursor: 0, items: [
      { label: "Party", run: () => openPartyMenu() },
      { label: "Bag", run: openBag },
      { label: "Quests", run: () => { mode = { kind: "screen", screen: new QuestScreen(data, state, openPauseMenu) }; } },
      { label: "Box", run: () => openBox() },
      { label: "Save", run: () => confirm("Save the game? This overwrites your save.", async () => {
        await store.write("slot1", serializeSave(state)); say("Game saved."); mode = { kind: "overworld" };
      }) },
      { label: "Load", run: () => confirm("Load your save? Unsaved progress will be lost.", () => void continueGame()) },
      { label: "Fast travel", run: () => {
        const targets = ow.fastTravelTargets().filter((t) => !ow.waystoneDef(t.node));
        if (!targets.length) { say(data.progression.waystones ? "Travel by touching an attuned waystone." : "No fast travel points unlocked."); return; }
        mode = { kind: "menu", title: "Fast travel", cursor: 0, back: openPauseMenu, items: targets.map((t) => ({
          label: t.name, run: () => { ow.fastTravel(t.node); mode = { kind: "overworld" }; say(t.name); } })) };
      } },
      { label: "Flags & reputation", run: () => {
        const lines = [
          `Chapter ${state.d.chapter} (cap ${state.levelCap(data)})  Money ${state.d.money}`,
          ...Object.entries(state.d.reputation).map(([f, v]) => {
            const fac = data.progression.factions?.find((x) => x.id === f);
            const tier = state.repTier(f);
            return `${fac?.name ?? f}: ${v}${tier ? ` (${tier.name})` : ""}`;
          }),
          ...Object.entries(state.d.switches).filter(([, v]) => v).map(([k]) => `Switch ${k}: ON`),
          ...Object.entries(state.d.variables).map(([k, v]) => `Var ${k} = ${v}`),
          ...Object.entries(state.d.puzzles).map(([k, v]) => `Puzzle ${k}: ${v}`),
          `Fast travel: ${state.d.fastTravel.join(", ") || "none"}`,
        ];
        mode = { kind: "menu", title: "State", cursor: 0, back: openPauseMenu, items: lines.map((l) => ({ label: l, run: () => {} })) };
      } },
      { label: "Settings", run: openSettings },
      { label: "Debug", run: openDebugMenu },
      { label: "Close", run: () => (mode = { kind: "overworld" }) },
    ],
  };
}
function openSettings(cursor = 0) {
  mode = { kind: "menu", title: "Settings", cursor, back: openPauseMenu, items: [
    { label: dual ? "Screens: two, handheld style (F2)" : "Screens: one (F2)", run: () => { setLayout(!dual); openSettings(0); } },
    { label: pointerOn ? "Mouse & touch: on" : "Mouse & touch: off", run: () => { setPointer(!pointerOn); openSettings(1); } },
    { label: gfx3d ? "World: 3D" : "World: flat 2D", run: () => { gfx3d = !gfx3d; localStorage.setItem("ashveil.gfx", gfx3d ? "3d" : "2d"); openSettings(2); } },
    { label: shiftStyle ? "Battle style: Shift (you may switch when a foe goes down)" : "Battle style: Set", run: () => { shiftStyle = !shiftStyle; localStorage.setItem("ashveil.style", shiftStyle ? "shift" : "set"); openSettings(3); } },
    { label: "Back", run: openPauseMenu },
  ] };
}
function openDebugMenu() {
  openDebug({
    data, state, ow, rng, say,
    show: (s) => { mode = s ? { kind: "screen", screen: s } : { kind: "overworld" }; },
    startWild: (c) => startWildBattle(c),
    startBoss: (def) => startWildBoss(def, () => {}, state.d.partner),
    startTrainer: (t, second) => startTrainerBattle(typeof t === "string" ? data.getTrainer(t) : t, () => {}, second ? data.getTrainer(second) : undefined, state.d.partner),
  });
}
const maxHpOf = (c: Creature) => calcStats(data, c).hp;

function confirm(question: string, yes: () => void, back: () => void = openPauseMenu) {
  mode = { kind: "menu", title: question, cursor: 1, back, items: [{ label: "Yes", run: yes }, { label: "No", run: back }] };
}

/**
 * The party screen, as in the mainline games: choose a creature, then Summary, any field move it
 * knows, Switch (reorder; the first one leads in battle), Item (give or take a held item).
 */
function openPartyMenu(cursor = 0) {
  const ps: PartyScreen = new PartyScreen({
    data, sprites, trainer: trainerCard(), entries: () => fieldEntries(data, state.d.party), prompt: "Choose a creature.", say,
    options: (i) => fieldOptions(ps, i),
    onCancel: openPauseMenu,
    onSwap: (a, b) => { const p = state.d.party; [p[a], p[b]] = [p[b], p[a]]; ps.cursor = b; },
  }, cursor);
  mode = { kind: "screen", screen: ps };
}
const backTo = (s: Screen) => () => { mode = { kind: "screen", screen: s }; };

function fieldOptions(ps: PartyScreen, i: number): MenuOption[] {
  const c = state.d.party[i];
  const opts: MenuOption[] = [{ label: "Summary", run: () => ps.openSummary(i) }];
  for (const fm of data.progression.fieldMoves ?? []) {
    if (!c.moves.some((m) => m.id === fm.move)) continue;
    opts.push({ label: data.moves.get(fm.move)?.name ?? fm.move, run: () => useFieldMove(ps, i, fm) });
  }
  opts.push({ label: "Switch", run: () => ps.beginSwap(i) });
  opts.push({ label: "Item", run: () => {
    const held = c.item ? data.items.get(c.item)?.name ?? c.item : null;
    ps.openSubmenu([
      { label: "Give", run: () => openGiveItem(ps, i) },
      { label: "Take", run: () => {
        if (!c.item) { say(`${displayName(data, c)} isn't holding anything.`); return; }
        state.addItem(c.item); say(`Received ${held} from ${displayName(data, c)}.`); c.item = null; ps.closeSub();
      } },
      { label: "Cancel", run: () => ps.closeSub() },
    ], held ? `${displayName(data, c)} is holding ${held}.` : `${displayName(data, c)} isn't holding anything.`);
  } });
  opts.push({ label: "Cancel", run: () => ps.closeSub() });
  return opts;
}

/** Items that can be held: held-effect items, mega stones and crystals. Giving one swaps out the old. */
function openGiveItem(ps: PartyScreen, i: number) {
  const c = state.d.party[i];
  const ids = Object.keys(state.d.bag).filter((id) => { const it = data.items.get(id); return state.d.bag[id] > 0 && canBeHeld(it); });
  if (!ids.length) { say("You have no items that can be held."); return; }
  mode = { kind: "screen", screen: new ListScreen("Give which item?", ids.map((id) => {
    const it = data.getItem(id);
    return { label: `${it.name}  x${state.d.bag[id]}`, detail: it.description, run: () => {
      const old = c.item;
      state.removeItem(id);
      if (old) state.addItem(old);
      c.item = id;
      say(old ? `Swapped ${data.items.get(old)?.name ?? old} for ${it.name}.` : `${displayName(data, c)} was given ${it.name} to hold.`);
      ps.closeSub(); backTo(ps)();
    } };
  }), backTo(ps), () => ps.draw()) };
}

function useFieldMove(ps: PartyScreen, i: number, fm: NonNullable<GameData["progression"]["fieldMoves"]>[number]) {
  const c = state.d.party[i], who = displayName(data, c), mvName = data.moves.get(fm.move)?.name ?? fm.move;
  ps.closeSub();
  if (fm.effect === "fastTravel") {
    const targets = ow.fastTravelTargets().filter((t) => !ow.waystoneDef(t.node));
    if (!targets.length) { say("There's nowhere to go yet."); return; }
    mode = { kind: "menu", title: `${mvName}: where to?`, cursor: 0, back: backTo(ps), items: targets.map((t) => ({
      label: t.name, run: () => { ow.fastTravel(t.node); mode = { kind: "overworld" }; say(`${who} used ${mvName}! ${t.name}`); } })) };
  } else if (fm.effect === "teleport") {
    const r = state.d.respawn;
    if (r) ow.warpTo(r.map, Math.floor(r.x), Math.floor(r.y)); else ow.warpTo(String(data.world.startMap), data.world.startX, data.world.startY);
    mode = { kind: "overworld" }; say(`${who} used ${mvName}! ${ow.map.name}`);
  } else if (fm.effect === "healAlly") {
    const cost = Math.floor(maxHpOf(c) * (fm.percent ?? 0.2));
    if (c.hp <= cost) { say(`${who} doesn't have enough HP.`); return; }
    const pick: PartyScreen = new PartyScreen({
      data, sprites, trainer: trainerCard(), entries: () => fieldEntries(data, state.d.party), prompt: `Use ${mvName} on which creature?`, say,
      onCancel: backTo(ps),
      onPick: (j) => {
        const t = state.d.party[j];
        if (j === i || t.hp <= 0 || t.hp >= maxHpOf(t)) { say("It won't have any effect."); return; }
        if (c.hp <= cost) { say(`${who} doesn't have enough HP.`); return; }
        const gain = Math.min(cost, maxHpOf(t) - t.hp);
        c.hp -= cost; t.hp += gain;
        say(`${displayName(data, t)} regained ${gain} HP.`);
      },
    }, i);
    mode = { kind: "screen", screen: pick };
  }
}

// Box: a creature put in the box is healed, as in the PC of the mainline games.
function openBox(cursor = 0) {
  const line = (c: Creature) => `${displayName(data, c)} Lv${c.level} ${c.hp}/${maxHpOf(c)}`;
  const items = [
    { label: "Put a party creature in the box", run: () => {
      mode = { kind: "menu", title: "Put which in the box?", cursor: 0, back: () => openBox(), items: state.d.party.map((c, i) => ({ label: line(c), run: () => {
        const err = state.deposit(i);
        if (err) { say(err); return; }
        healCreature(data, c); say(`${displayName(data, c)} went into the box.`); openBox();
      } })) };
    } },
    ...state.d.box.map((c, bi) => ({ label: line(c), run: () => {
      if (state.d.party.length < 6) { const err = state.withdraw(bi); if (err) say(err); else say(`${displayName(data, c)} joined your party.`); openBox(); return; }
      mode = { kind: "menu", title: `Party is full. Swap ${displayName(data, c)} with?`, cursor: 0, back: () => openBox(bi + 1), items: state.d.party.map((p, pi) => ({ label: line(p), run: () => {
        const err = state.swapWithBox(pi, bi);
        if (err) { say(err); return; }
        healCreature(data, p); say(`${displayName(data, c)} swapped in for ${displayName(data, p)}.`); openBox();
      } })) };
    } })),
  ];
  mode = { kind: "menu", title: `Box (${state.d.box.length} stored)`, cursor: Math.min(cursor, items.length - 1), back: openPauseMenu, items };
}

// A creature that already knows four moves is offered the new one: forget a move, or skip it.
const moveOffers: { creature: Creature; move: Id }[] = [];
function openMoveOffer() {
  const o = moveOffers[0];
  if (!o.creature || o.creature.moves.some((m) => m.id === o.move)) { moveOffers.shift(); return; }
  mode = { kind: "screen", screen: new MoveLearnScreen(data, sprites, o.creature, o.move, (r) => {
    moveOffers.shift();
    mode = { kind: "overworld" };
    const lines = learnLines(data, o.creature, o.move, r);
    say(lines[lines.length - 1]);
  }) };
}

/** Shows everyone in the list who evolves now, one after the other, each followed by the moves it would have to forget another for. */
function playEvolutions(list: Creature[], trigger: EvoTrigger, done: (evolved: number) => void, evolved = 0): void {
  const i = list.findIndex((c) => findEvolution(data, c, trigger));
  if (i < 0) return done(evolved);
  const c = list[i], evo = findEvolution(data, c, trigger)!, rest = list.slice(i + 1);
  mode = { kind: "screen", screen: new EvolutionScreen(data, sprites, c, evo, trigger.kind === "levelUp", (offered) => {
    if (!offered) return playEvolutions(rest, trigger, done, evolved);
    state.noteCaught(c.speciesId);
    askMoves(c, offered, () => playEvolutions(rest, trigger, done, evolved + 1));
  }) };
}
/** Asks about each of these moves a creature could learn, then goes on. */
function askMoves(c: Creature, moves: Id[], done: () => void): void {
  const move = moves[0];
  if (!move) return done();
  const next = () => askMoves(c, moves.slice(1), done);
  if (c.moves.some((m) => m.id === move)) return next();
  mode = { kind: "screen", screen: new MoveLearnScreen(data, sprites, c, move, (r) => { const lines = learnLines(data, c, move, r); say(lines[lines.length - 1]); next(); }) };
}

function openBag() { mode = { kind: "screen", screen: new BagScreen(fieldHost, openPauseMenu) }; }
/** What the screens outside battle need from here. */
const fieldHost: FieldHost = {
  get data() { return data; }, get state() { return state; }, sprites, say: sayNow, trainer: () => trainerCard(),
  show: (s) => { mode = { kind: "screen", screen: s }; },
  askMoves: (c, moves, done) => askMoves(c, moves, done),
  evolve: (list, trigger, done) => playEvolutions(list, trigger, done),
};
/** Something chosen from the bag leaves it right away, and comes back if the choice is taken back or it wasn't used up after all. What works
 *  again and again never leaves it. */
const takeOut = (id: Id) => { if (!data.getItem(id).reusable) state.removeItem(id); };
const putBack = (id: Id) => { if (!data.getItem(id).reusable) state.addItem(id); };

// ------------------------------------------------------------------ battles
/** What all the player's battles have in common. */
const battleOptions = (foeTeras = false) => {
  const { tera, crests, snags, criticalCapture, caught } = state.battleRules(data);
  return {
    rng, levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.debug.battleField ?? ow.map.battleTerrain, places: ow.map.places,
    teraAllowed: [tera, foeTeras] as [boolean, boolean], asksWhoComesIn: true, crests: [crests, []] as [Id[], Id[]], snags, criticalCapture, caught,
  };
};
const teamOf = (list: TrainerMon[]) => list.map((m) => creatureFromTrainerMon(data, m, rng));
/** The player's party with the creatures of whoever fights beside the player behind it, and how the battle is told of that. */
function ourSide(partnerId?: Id) {
  const trainer = partnerId ? data.trainers.get(partnerId) : undefined;
  return trainer ? { party: [...state.d.party, ...teamOf(trainer.party)], partner: { trainer, from: state.d.party.length } } : { party: state.d.party, partner: undefined };
}
function startWildBattle(wild: Creature) {
  // wild creatures come in twos when somebody travels along
  const { party, partner } = ourSide(state.d.partner), second = partner ? ow.pickWild() : null;
  beginBattle(new Battle(data, party, second ? [wild, second] : [wild], { format: partner ? "doubles" : "singles", wild: true, partner, ...battleOptions() }), true, undefined, () => {});
}
function startWildBoss(def: BossDef, onEnd: (won: boolean) => void, partnerId?: Id) {
  if (!def.mon) { say(`Boss ${def.id} has no creature defined.`); return; }
  const foe = creatureFromTrainerMon(data, def.mon, rng), { party, partner } = ourSide(partnerId);
  const helpers = def.helpers ? [teamOf(def.helpers.mons)] : undefined;
  const b = new Battle(data, party, [foe], { format: partner ? "doubles" : "singles", wild: true, foeBosses: [def], helpers, partner, ...battleOptions() });
  beginBattle(b, true, undefined, onEnd, (def.entryText ?? "{name} appeared!").replace(/\{name\}|\{1\}/g, displayName(data, foe)), def.aiTier);
}
/** second: a trainer who fights beside t; partnerId: one who fights beside the player. Either makes it a double battle. */
function startTrainerBattle(t: TrainerDef, onEnd: (won: boolean) => void, second?: TrainerDef, partnerId?: Id) {
  const foe = teamOf(t.party), foePartner = second ? { trainer: second, from: foe.length } : undefined;
  if (second) foe.push(...teamOf(second.party));
  const begin = () => {
    const { party, partner } = ourSide(partnerId);
    beginBattle(new Battle(data, party, foe, {
      format: partner || second ? "doubles" : t.format, foeTrainer: t, partner, foePartner, offersShift: shiftStyle, ...battleOptions(t.party.some((p) => p.terastallize)),
    }), false, t, onEnd);
  };
  // before a formal battle both sides show their teams, and the player says who leads
  if (!t.formal) { begin(); return; }
  const field = ow.map.battleTerrain ? data.terrains.get(ow.map.battleTerrain)?.name : undefined;
  fieldHost.show(new SheetScreen(fieldHost, t, foe, () => {}, begin, field ? `Field: ${field}` : ""));
}
function beginBattle(b: Battle, wild: boolean, trainer: TrainerDef | undefined, onEnd: (won: boolean) => void, intro?: string, tier = trainer?.aiTier ?? 1) {
  if (!state.d.party.some((c) => c.hp > 0)) { say("Your team can't fight!"); return; }
  const scene = new BattleScene(data, sprites, b, ow?.map.battleBackdrop ?? "field", { wild: !trainer, boss: !!intro });
  // the creatures' own entry lines say "A wild X appeared!" / "Go! X!"; trainers and bosses get an opening line
  const names = b.sides[1].teams.flatMap((x) => (x.trainer ? [trainerLabel(x.trainer)] : []));
  if (trainer) b.msg(`${names.join(" and ")} ${names.length > 1 ? "want" : "wants"} to battle!`);
  else if (intro) b.msg(intro);
  b.start();
  mode = { kind: "battle", b, wild, trainer, onEnd, phase: "log", slot: 0, actions: [], cursor: 0, queue: [], scene, mega: false, z: false, tera: false, pocket: 0, replaceSlots: [],
    levelsBefore: new Map(state.d.party.map((c) => [c.uid, c.level])), tier };
  pumpLog(mode);
}

function pumpLog(m: BattleMode) {
  m.b.unused.splice(0).forEach(putBack); // items that were no use after all
  const wasEmpty = !m.queue.length;
  m.queue.push(...m.scene.incoming.splice(0));
  m.phase = "log";
  if (!m.queue.length) afterLog(m);
  else if (wasEmpty) showHead(m);
}
/** Puts the first queued line on screen; the field shows HP moving toward the next line's state. */
function showHead(m: BattleMode) { m.scene.show(m.queue[0], m.queue.slice(1, 8).map((l) => l.snap)); }
function afterLog(m: BattleMode) {
  const b = m.b;
  if (b.ended) return finishBattle(m);
  m.scene.show(null, []);
  const rep = b.pendingReplacements(0);
  if (rep.length) { m.replaceSlots = rep; m.phase = "replace"; m.cursor = firstSwitchable(m); return; }
  if (b.offer) { m.phase = "offer"; m.cursor = 0; return; }
  m.actions = []; m.slot = -1; nextSlot(m);
}
function nextSlot(m: BattleMode) {
  const last = m.actions[m.actions.length - 1];
  if (last && last.slot === m.slot && m.slot >= 0) remember(m, last);
  const act = m.b.sides[0].active, thrown = m.actions.some((a) => a.kind === "capture");
  m.pendingItem = undefined;
  for (;;) {
    // a partner sees to their own creature
    do m.slot++; while (m.slot < act.length && (!act[m.slot]?.mine || act[m.slot]!.fainted));
    // A creature that must recharge, or is locked into a two-turn move or rampage, gets no command:
    // the engine skips or replaces whatever is queued for it.
    if (m.slot < act.length && act[m.slot]!.noChoice) { m.actions.push({ kind: "move", slot: m.slot, moveIndex: 0 }); continue; }
    // throwing an orb is all the side does this turn
    if (m.slot < act.length && thrown) continue;
    break;
  }
  if (m.slot >= act.length) {
    const begun = m.thoughts;
    m.thoughts = undefined;
    m.b.runTurn([...m.actions, ...chooseActions(m.b, 0, 0, 1)], chooseActions(m.b, 1, m.tier, undefined, begun));
    pumpLog(m);
    return;
  }
  m.phase = "command"; m.cursor = memOf(act[m.slot]!).cmd; m.mega = false; m.z = false; m.tera = false;
  m.thoughts ??= ponderAll(m.b, 1, m.tier);
}
function finishBattle(m: BattleMode) {
  const b = m.b;
  const won = b.winner === 0 || b.fled;
  for (const c of b.caught) {
    const toBox = state.d.party.length >= 6;
    state.addCreature(c);
    if (toBox) healCreature(data, c);
    say(`${displayName(data, c)} ${toBox ? "was sent to the box." : "joined your team!"}`);
  }
  if (b.winner !== 1) for (const f of b.afterBattleFinds()) {
    f.creature.item = f.item;
    say(`${displayName(data, f.creature)} found ${data.getItem(f.item).name}!`);
  }
  const reward = b.sides[1].teams.reduce((n, t) => n + (t.trainer?.reward ?? 0), 0) * b.prizeMultiplier;
  if (b.winner === 0 && reward) { state.d.money += reward; say(`Got ${reward} money.`); }
  if (b.winner !== 1 && b.moneyScattered > 0) { state.d.money += b.moneyScattered * b.prizeMultiplier; say(`Picked up ${b.moneyScattered * b.prizeMultiplier} money!`); }
  if (b.winner === 1) {
    const lost = state.payLoss(data);
    state.d.party.forEach((c) => healCreature(data, c));
    const r = state.d.respawn;
    if (r) { ow.warpTo(r.map, Math.floor(r.x), Math.floor(r.y)); } else ow.warpTo(String(data.world.startMap), data.world.startX, data.world.startY);
    say(`Your team collapsed. You stagger back to safety...${lost ? ` (${lost} money lost)` : ""}`);
  } else if (b.sides[0].teams[1]?.trainer) { // whoever fights beside the player looks after everyone when it is over
    state.d.party.forEach((c) => healCreature(data, c));
    say(`${trainerLabel(b.sides[0].teams[1].trainer)} patched up your team.`);
  }
  moveOffers.push(...b.moveOffers);
  mode = { kind: "overworld" };
  // anyone who levelled this battle may evolve now (level, level_gender, happiness, flag), before the story goes on
  const grown = state.d.party.filter((c) => c.hp > 0 && c.level > (m.levelsBefore.get(c.uid) ?? c.level));
  playEvolutions(grown, { kind: "levelUp", switches: state.d.switches }, () => { mode = { kind: "overworld" }; m.onEnd(won && b.winner !== 1); });
}

/** Who can come in: the bench, less anyone the partner's switch, chosen just before, is already bringing in. */
function switchable(m: BattleMode): number[] {
  return m.b.benchFor(0).filter((i) => m.phase !== "party" || !m.actions.some((a) => a.kind === "switch" && a.partyIndex === i));
}
const firstSwitchable = (m: BattleMode) => switchable(m)[0] ?? 0;
function queueMove(m: BattleMode, act: Extract<Action, { kind: "move" }>) { m.actions.push(act); nextSlot(m); }
function cur(m: BattleMode): BattleCreature { return m.b.sides[0].active[m.slot]!; }
/**
 * Cursor memory, as in the mainline games: each creature's menus open on what it did last
 * (the Fight or Bag button, the same move whichever slot it is in, the same bag item), so
 * pressing A repeatedly repeats the last action. Kept by creature for the whole session.
 */
const cursorMemory = new Map<string, { cmd: number; move?: Id; item?: Id }>();
const memOf = (c: BattleCreature) => { let r = cursorMemory.get(c.ref.uid); if (!r) cursorMemory.set(c.ref.uid, (r = { cmd: 0 })); return r; };
function remember(m: BattleMode, a: Action) {
  const c = m.b.sides[0].active[a.slot];
  if (!c) return;
  const r = memOf(c);
  if (a.kind === "move") { r.cmd = 0; r.move = c.ref.moves[a.moveIndex]?.id; }
  else if (a.kind === "item" || a.kind === "capture") { r.cmd = 1; r.item = a.itemId; }
  else if (a.kind === "switch") r.cmd = 2;
}
const moveCursorFor = (c: BattleCreature) => Math.max(0, c.ref.moves.findIndex((mv) => mv.id === memOf(c).move));
/**
 * While choosing who to send in (or what to use an item on) the party screen takes over. It only
 * picks the index; the checks and the queued action stay in battleInput, which it calls with A.
 */
const OVERLAY_PHASES: BattlePhase[] = ["party", "replace", "bagTarget", "shift"];
function battleOverlay(m: BattleMode): Screen | undefined {
  if (!OVERLAY_PHASES.includes(m.phase)) { m.overlay = undefined; return undefined; }
  if (m.overlay && m.overlayPhase === m.phase) return m.overlay;
  const side = m.b.sides[0], phase = m.phase;
  // a partner's creatures stand behind the player's own
  const entries = (): PartyEntry[] => side.party.filter((bc) => bc.mine).map((bc) => ({
    creature: bc.ref, formId: bc.formId, name: bc.name, level: bc.ref.level, hp: bc.hp, maxHp: bc.maxHp,
    status: bc.status, item: bc.item, gender: bc.ref.gender, fainted: bc.fainted, active: side.active.includes(bc),
  }));
  const pickAt = (i: number) => { m.cursor = i; battleInput(m, "z"); };
  // an Ether is for one move only: which one is asked after whom
  const item = phase === "bagTarget" ? data.getItem(m.pendingItem!) : undefined, forOneMove = !!item?.heal?.pp && !item.heal.everyMove;
  const askMove = (i: number) => ps.openSubmenu([
    ...(side.party[i].savedMoves ?? side.party[i].ref.moves).map((mv, j) => ({
      label: `${data.getMove(mv.id).name}  ${ppText({ ...mv, unlimited: data.getMove(mv.id).unlimited })}`, run: () => { ps.closeSub(); queueItem(m, item!.id, i, j); },
    })),
    { label: "Cancel", run: () => ps.closeSub() },
  ], "Restore the PP of which move?");
  // against wild creatures the player may run instead, which can fail
  const run = phase === "replace" && m.b.canRunInstead(m.replaceSlots[0]);
  const prompt = phase === "replace" ? "Choose a creature to send out." : item ? `Use ${item.name} on which creature?` : "Choose a creature.";
  const ps: PartyScreen = new PartyScreen({
    data, sprites, trainer: trainerCard(), entries, prompt, say, summaryReorder: false,
    options: phase === "bagTarget" ? undefined : (i) => [
      { label: phase === "party" ? "Shift" : "Send Out", run: () => { ps.closeSub(); pickAt(i); } },
      { label: "Summary", run: () => ps.openSummary(i) },
      { label: "Cancel", run: () => ps.closeSub() },
    ],
    onPick: forOneMove ? askMove : pickAt,
    onCancel: phase === "replace" && !run ? undefined : () => battleInput(m, "x"), cancelLabel: run ? "RUN" : undefined,
  }, m.cursor);
  m.overlay = ps; m.overlayPhase = phase;
  return ps;
}
/** Asks right away, as the games do, which move to forget; then the result lines follow in the log. */
function openBattleLearn(m: BattleMode, head: Line) {
  const o = head.offer!;
  head.offer = undefined;
  const resolve = () => { const i = m.b.moveOffers.indexOf(o); if (i >= 0) m.b.moveOffers.splice(i, 1); };
  // fainted since, or learned it another way: nothing to ask
  if (o.creature.moves.some((mv) => mv.id === o.move)) { resolve(); battleInput(m, "z"); return; }
  m.learn = new MoveLearnScreen(data, sprites, o.creature, o.move, (r) => {
    m.learn = undefined;
    resolve();
    m.queue.shift();
    m.queue.unshift(...learnLines(data, o.creature, o.move, r).map((text) => ({ text, snap: head.snap })));
    showHead(m);
  });
}
function battleKey(m: BattleMode, k: string) {
  if (m.learn) { m.learn.key(k); return; }
  const o = battleOverlay(m);
  if (o) o.key(k); else battleInput(m, k);
}
function battleInput(m: BattleMode, k: string) {
  const b = m.b;
  switch (m.phase) {
    case "log": {
      if (!isOk(k)) break;
      // the first press finishes typing the line; while a hit or HP bar is still animating, wait
      if (m.scene.busy()) { if (m.scene.typed() < (m.queue[0]?.text.length ?? 0)) m.scene.finishText(); break; }
      const head = m.queue[0];
      if (head?.offer) { openBattleLearn(m, head); break; }
      m.queue.shift();
      if (!m.queue.length) afterLog(m); else showHead(m);
      break;
    }
    case "command": {
      m.cursor = moveCursor(k, 4, m.cursor, 2);
      const autoSkipped = (a: Action) => { const c = b.sides[0].active[a.slot]; return !!c?.noChoice; };
      while (isBack(k) && m.actions.length && autoSkipped(m.actions[m.actions.length - 1])) m.actions.pop();
      if (isBack(k) && m.actions.length) {
        const prev = m.actions.pop()!;
        if (prev.kind === "capture" || prev.kind === "item") putBack(prev.itemId);
        m.slot = prev.slot; m.cursor = memOf(cur(m)).cmd; return;
      }
      if (!isOk(k)) return;
      if (m.cursor === 0) { m.phase = "moves"; m.pendingItem = undefined; m.cursor = moveCursorFor(cur(m)); }
      else if (m.cursor === 1) openBattleBag(m);
      else if (m.cursor === 2) {
        if (!b.canSwitchOut(cur(m))) { say(`${cur(m).name} can't be switched out!`); return; }
        m.phase = "party"; m.cursor = firstSwitchable(m);
      }
      else if (!m.wild) { m.actions.push({ kind: "call", slot: m.slot }); nextSlot(m); }
      else if (b.isBossBattle) say("You can't run from this fight!");
      else if (!b.canSwitchOut(cur(m)) && !cur(m).hooks.alwaysEscape && !b.heldOf(cur(m))?.alwaysEscape) say("Can't escape!");
      else { m.actions.push({ kind: "run", slot: m.slot }); nextSlot(m); }
      break;
    }
    case "moves": {
      const c = cur(m);
      m.cursor = moveCursor(k, moveRows(m).length, m.cursor, 2);
      if (k === "m" && b.canMega(c)) m.mega = !m.mega;
      if (k === "c" && canCrystal(m)) { m.z = !m.z; m.cursor = Math.min(m.cursor, moveRows(m).length - 1); }
      if (k === "t" && b.canTera(c)) m.tera = !m.tera;
      if (isBack(k)) { m.phase = "command"; m.cursor = 0; return; }
      if (!isOk(k)) return;
      const z = m.z && b.canZ(c, m.cursor);
      if (m.z && !z) { say("The crystal has no power to give to that move."); return; }
      const chk = b.canUseMove(c, m.cursor);
      if (!z && !chk.ok && b.validMoves(c).length > 0) { say(`Can't use that: ${chk.reason}`); return; }
      if (b.multi && ASKS_TARGET.includes(b.asUsedBy(c, moveAt(m, m.cursor)).target)) { m.pendingMove = m.cursor; m.phase = "target"; m.cursor = 0; return; }
      queueMove(m, { kind: "move", slot: m.slot, moveIndex: m.cursor, mega: m.mega, z, tera: m.tera && b.canTera(c) });
      break;
    }
    case "target": {
      const opts = targetOptions(m);
      m.cursor = moveCursor(k, opts.length, m.cursor);
      if (isBack(k)) {
        if (m.pendingItem) backToBag(m); else { m.phase = "moves"; m.cursor = m.pendingMove ?? 0; }
        return;
      }
      if (!isOk(k) || !opts.length) return;
      if (m.pendingItem) { queueBall(m, m.pendingItem, opts[m.cursor].ref); return; }
      const c = cur(m);
      queueMove(m, { kind: "move", slot: m.slot, moveIndex: m.pendingMove!, target: opts[m.cursor].ref, mega: m.mega, z: m.z && b.canZ(c, m.pendingMove!), tera: m.tera && b.canTera(c) });
      break;
    }
    case "bag": {
      const turn = k === "ArrowRight" || k === "d" ? 1 : k === "ArrowLeft" || k === "a" ? -1 : 0;
      if (turn) { openPocket(m, m.pocket + turn); return; }
      const items = bagItems(m);
      m.cursor = moveCursor(k, items.length, m.cursor);
      if (isBack(k)) { m.phase = "command"; m.cursor = 1; return; }
      if (!isOk(k) || !items.length) return;
      const it = data.getItem(items[m.cursor]), use = it.inBattle;
      m.pendingItem = it.id;
      if (it.capture) {
        if (!m.wild && targetOptions(m).length > 1) { m.phase = "target"; m.cursor = 0; } else queueBall(m, it.id);
      }
      // what works on the whole field, or only on creatures in battle while there is just one, has nothing to ask
      else if (use && !it.heal && (use.escape || use.wakesAll || (!use.calms && b.sides[0].active.filter((c) => c?.mine && !c.fainted).length < 2))) queueItem(m, it.id, cur(m).partyIndex);
      else { m.phase = "bagTarget"; m.cursor = cur(m).partyIndex; }
      break;
    }
    case "bagTarget": {
      m.cursor = moveCursor(k, b.sides[0].party.filter((c) => c.mine).length, m.cursor);
      if (isBack(k)) { backToBag(m); return; }
      if (isOk(k)) queueItem(m, m.pendingItem!, m.cursor);
      break;
    }
    case "offer": {
      m.cursor = moveCursor(k, 2, m.cursor);
      if (!isOk(k) && !isBack(k)) return;
      if (isOk(k) && m.cursor === 0) { m.phase = "shift"; m.cursor = firstSwitchable(m); }
      else { b.answerShift(null); pumpLog(m); }
      break;
    }
    case "party": case "replace": case "shift": {
      m.cursor = moveCursor(k, b.sides[0].party.filter((c) => c.mine).length, m.cursor);
      if (isBack(k) && m.phase === "party") { m.phase = "command"; m.cursor = 2; return; }
      if (isBack(k) && m.phase === "shift") { m.phase = "offer"; m.cursor = 0; return; }
      if (isBack(k) && b.canRunInstead(m.replaceSlots[0])) { b.runInstead(m.replaceSlots[0]); pumpLog(m); return; }
      if (!isOk(k)) return;
      if (!switchable(m).includes(m.cursor)) { say("Can't choose that one."); return; }
      if (m.phase === "shift") { b.answerShift(m.cursor); pumpLog(m); return; }
      if (m.phase === "party") { m.actions.push({ kind: "switch", slot: m.slot, partyIndex: m.cursor }); nextSlot(m); }
      else {
        b.replace(0, m.replaceSlots.shift()!, m.cursor);
        if (!m.replaceSlots.length) pumpLog(m); else m.cursor = firstSwitchable(m);
      }
      break;
    }
  }
}
/** The bag's pockets in battle: left and right turn from one to the next. */
const POCKETS: { name: string; holds: (it: ItemDef) => boolean }[] = [
  { name: "Medicine", holds: (it) => !!it.heal },
  { name: "Orbs", holds: (it) => !!it.capture },
  { name: "Battle items", holds: (it) => !!it.inBattle && !it.heal },
];
function bagItems(m: BattleMode): Id[] {
  return Object.keys(state.d.bag).filter((id) => { const it = data.items.get(id); return !!it && state.d.bag[id] > 0 && POCKETS[m.pocket].holds(it); });
}
function openPocket(m: BattleMode, i: number) { m.pocket = (i + POCKETS.length) % POCKETS.length; m.cursor = 0; }
/** Opens on what this creature's turn was last spent on. */
function openBattleBag(m: BattleMode) {
  const last = memOf(cur(m)).item ?? "", it = data.items.get(last);
  if (it && state.d.bag[last] > 0) m.pocket = Math.max(0, POCKETS.findIndex((p) => p.holds(it)));
  m.phase = "bag"; m.cursor = Math.max(0, bagItems(m).indexOf(last));
}
function backToBag(m: BattleMode) { m.phase = "bag"; m.cursor = Math.max(0, bagItems(m).indexOf(m.pendingItem ?? "")); }
/** Spends this creature's turn on an item, unless it would do nothing: then it stays in the bag and nothing is lost. */
function queueItem(m: BattleMode, id: Id, partyIndex: number, moveIndex?: number) {
  const why = m.b.itemFails(cur(m), id, partyIndex, moveIndex);
  if (why) { say(why); return; }
  takeOut(id);
  m.actions.push({ kind: "item", slot: m.slot, itemId: id, partyIndex, moveIndex });
  nextSlot(m);
}
function queueBall(m: BattleMode, id: Id, target?: SlotRef) {
  const why = m.b.itemFails(cur(m), id, -1, undefined, target);
  if (why) { say(why); return; }
  if (m.actions.some((a) => !m.b.sides[0].active[a.slot]?.noChoice)) { say("Throwing it takes the whole turn: go back and throw it first."); return; }
  takeOut(id);
  m.actions.push({ kind: "capture", slot: m.slot, itemId: id, target });
  nextSlot(m);
}
const OFFER = ["Switch first", "Stay as we are"];
/** Moves whose target the player picks when more than one could be meant. */
const ASKS_TARGET = ["normal", "any", "foe", "selfOrAlly"];
function targetOptions(m: BattleMode) {
  const b = m.b, me = cur(m), at = m.pendingItem ? "foe" : b.asUsedBy(me, moveAt(m, m.pendingMove!)).target;
  const list: { label: string; ref: SlotRef }[] = [];
  if (at !== "selfOrAlly") b.sides[1].active.forEach((c, i) => c && !c.fainted && list.push({ label: c.name, ref: { side: 1, slot: i } }));
  if (at !== "foe") b.sides[0].active.forEach((c, i) => c && !c.fainted && (c !== me || at === "selfOrAlly") && list.push({ label: c === me || !c.mine ? c.name : `${c.name} (ally)`, ref: { side: 0, slot: i } }));
  return list;
}

// ------------------------------------------------------------------ drawing
// Camera: trails the player smoothly and looks a little ahead of where they are walking.
const CAMERA_FOLLOW_RATE = 6;   // higher = tighter follow
const CAMERA_LOOK_AHEAD = 0.25; // seconds of current velocity to lead by
let cam: { x: number; y: number; map: string } | null = null;
let walkClock = 0;

function cameraTarget(px: number, py: number, mw: number, mh: number) {
  const clamp = (v: number, size: number, view: number) => (size <= view ? (size - view) / 2 : Math.max(0, Math.min(v - view / 2, size - view)));
  return { x: clamp(px, mw, W), y: clamp(py, mh, H) };
}

// The overworld is drawn into its own canvas first so the depth-of-field pass can blur its edges.
const owRender = new OverworldRenderer(sprites);
const worldCanvas = document.createElement("canvas");
worldCanvas.width = W * SCALE; worldCanvas.height = H * SCALE;
const wctx = worldCanvas.getContext("2d")!;
let banner: { text: string; t0: number } | null = null;

/** The pulsing arrows on path exits, placed where the 3D camera shows them. */
function drawExitArrows(w3: World3D, now: number) {
  const pulse = 0.45 + 0.3 * Math.sin(now * 3);
  for (const [x, y, dir] of w3.exits()) {
    const p = w3.project(x + 0.5, y + 0.5);
    const sx = p.x / SCALE, sy = p.y / SCALE;
    if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
    wctx.save(); wctx.translate(sx, sy); wctx.rotate([-Math.PI / 2, Math.PI / 2, Math.PI, 0][dir]);
    wctx.fillStyle = `rgba(255,255,255,${pulse})`;
    for (const off of [-6, 2]) {
      const o = off + ((now * 6) % 3);
      wctx.beginPath(); wctx.moveTo(o, -5); wctx.lineTo(o + 5, 0); wctx.lineTo(o, 5); wctx.lineTo(o + 1.8, 0); wctx.closePath(); wctx.fill();
    }
    wctx.restore();
  }
}

function drawOverworld() {
  const map = ow.map, pos = state.d.position;
  const mw = map.tiles[0].length * T, mh = map.tiles.length * T;
  const lead = { x: (pos.x + ow.vel.x * CAMERA_LOOK_AHEAD) * T, y: (pos.y + ow.vel.y * CAMERA_LOOK_AHEAD) * T };
  const want = cameraTarget(lead.x, lead.y, mw, mh);
  const now = performance.now() / 1000;
  if (!cam || cam.map !== map.id) { cam = { ...want, map: map.id }; banner = { text: map.name, t0: now }; } // new map: cut, don't pan
  else {
    const k = 1 - Math.exp(-Math.min(frameDt, 0.1) * CAMERA_FOLLOW_RATE);
    cam.x += (want.x - cam.x) * k; cam.y += (want.y - cam.y) * k;
  }
  // half-pixel steps: the backing store is twice the logical size
  const camX = Math.round(cam.x * 2) / 2, camY = Math.round(cam.y * 2) / 2;
  const speed = Math.hypot(ow.vel.x, ow.vel.y), moving = speed > 0.2;
  if (moving) walkClock += Math.min(frameDt, 0.1) * (5 + speed * 2.2);
  const grassBase = (x: number, y: number) => { const t = ow.tileAt(x, y); return t?.grass ? t.color ?? "#3f6a32" : null; };

  const figures: FigureDraw[] = [];
  const talk = ow.facingNpc();
  for (const n of ow.visibleNpcs()) {
    const cx = (n.x + 0.5) * T - camX, fy = (n.y + 0.5) * T - camY + 10;
    const look = n.look ?? "person";
    figures.push({ y: n.y + 0.5, wx: cx + camX, wy: fy + camY, draw: (c) => {
      if (look === "person" || look === "trader") {
        // people turn to face you when you come close
        const dx = pos.x - (n.x + 0.5), dy = pos.y - (n.y + 0.5);
        const facing = Math.hypot(dx, dy) < 2.5 ? dir4(Math.atan2(dy, dx)) : 0;
        if (look === "trader" && facing !== 3) drawTraderPack(c, cx, fy, facing, now);
        drawPerson(c, cx, fy, facing, 0, false, outfitFor(n.id, n.outfit));
        if (look === "trader" && facing === 3) drawTraderPack(c, cx, fy, facing, now);
      } else if (look !== "none") drawObjectNpc(c, look, cx, fy, map.legend["v"]?.color ?? "#5a4a7a", now, sprites, n.spriteId);
      if (talk === n) drawTalkMark(c, cx, fy - (look === "person" ? 40 : 30), now);
    } });
  }
  // whoever travels along walks right behind the player, then the creatures
  const along = data.trainers.get(state.d.partner ?? ""), ahead = along ? 1 : 0;
  const walkers = state.d.party.filter((c) => c.hp > 0).slice(0, MAX_FOLLOWERS);
  ow.followers(walkers.length + ahead).forEach((f, i) => {
    const cr = walkers[i - ahead];
    const cx = f.x * T - camX, fy = f.y * T - camY + 8;
    if (!cr) {
      figures.push({ y: f.y - 0.001, wx: cx + camX, wy: fy + 2 + camY, draw: (c) => {
        drawPerson(c, cx, fy + 2, dir4(f.heading), walkClock, moving, outfitFor(along!.id));
        const tall = grassBase(f.x, f.y);
        if (tall) drawGrassOver(c, cx, fy + 2, tall, now);
      } });
      return;
    }
    const hop = moving ? Math.abs(Math.sin(walkClock * 0.9 + i)) * 2.5 : Math.abs(Math.sin(now * 2 + i)) * 0.6;
    const g = grassBase(f.x, f.y);
    figures.push({ y: f.y - 0.001 * (i + 1), wx: cx + camX, wy: fy + camY, draw: (c) => {
      c.fillStyle = "rgba(0,0,0,0.28)"; c.beginPath(); c.ellipse(cx, fy, 9, 3, 0, 0, Math.PI * 2); c.fill();
      // walking away from the camera shows its back; front sprites face left and back sprites right,
      // so each is mirrored to the way it walks
      const away = Math.sin(f.heading) < -0.35, fx = Math.cos(f.heading);
      sprites.drawStanding(c, cr.speciesId, away ? "back" : "front", cx, fy - hop, 30, { gender: cr.gender, flip: away ? fx < -0.2 : fx > 0.2 });
      if (g) drawGrassOver(c, cx, fy, g, now);
    } });
  });
  const px = pos.x * T - camX, py = pos.y * T - camY + 10;
  view.camX = camX; view.camY = camY; view.px = px; view.py = py;
  const pg = grassBase(pos.x, pos.y);
  figures.push({ y: pos.y, wx: px + camX, wy: py + camY, draw: (c) => {
    drawPerson(c, px, py, dir4(ow.heading), walkClock, moving, PLAYER_OUTFIT);
    if (pg) drawGrassOver(c, px, py, pg, now);
  } });
  const stone = !talk ? ow.nearbyWaystone() : null;
  if (stone && map.fastTravelNode) {
    const f = map.fastTravelNode;
    figures.push({ y: 999, wx: (f.x + 0.5) * T, wy: (f.y + 0.5) * T + 40, top: true, draw: (c) => drawTalkMark(c, (f.x + 0.5) * T - camX, f.y * T - camY - 14, now) });
  }

  wctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  const w3 = gfx3d && World3D.handles(map) ? get3d() : null;
  if (w3) {
    // the depths below the ledges, then the lit diorama over them
    if (hasDepths(map)) drawDepths(wctx, themeOf(map), camX, camY, W, H, now);
    else { wctx.fillStyle = "#0b0a10"; wctx.fillRect(0, 0, W, H); }
    w3.render(map, camX, camY, W, H, now, figures, { x: pos.x, y: pos.y });
    wctx.drawImage(w3.canvas, 0, 0, W, H);
    drawExitArrows(w3, now);
    owRender.useView(camX, camY);
  } else owRender.drawWorld(wctx, map, camX, camY, W, H, now, figures);
  owRender.drawAtmosphere(wctx, map, W, H, px, py - 12, now, frameDt, !!w3);
  const quake = stage.shakeUntil > now ? Math.min(1, stage.shakeUntil - now) * 5 : 0, qx = Math.sin(now * 71) * quake, qy = Math.sin(now * 53 + 1) * quake * 0.7;
  if (quake) { ctx.fillStyle = "#05040a"; ctx.fillRect(0, 0, W, H); }
  ctx.drawImage(worldCanvas, qx, qy, W, H);
  if (!quake) owRender.tiltShift(ctx, worldCanvas, W, H);
  if (stage.dark > 0) { ctx.fillStyle = `rgba(4,3,9,${0.94 * stage.dark})`; ctx.fillRect(0, 0, W, H); }
  if (now - stage.flashAt < 0.5) { ctx.fillStyle = `rgba(255,250,235,${0.9 * (1 - (now - stage.flashAt) / 0.5)})`; ctx.fillRect(0, 0, W, H); }

  // HUD: the area's name slides in on arrival; a quiet controls hint in the corner
  if (banner) {
    const u = now - banner.t0;
    if (u > 3.2) banner = null;
    else {
      const slide = u < 0.35 ? 1 - ease.outCubic(u / 0.35) : u > 2.8 ? ease.inOut((u - 2.8) / 0.4) : 0;
      const w = Math.max(150, textWidth(banner.text, 15, "bold") + 44), x = 10 - slide * (w + 20);
      fillRound(x, 12, w, 34, 8, "rgba(16,22,34,0.82)");
      ctx.fillStyle = PAL.accent; ctx.fillRect(x + 12, 20, 3, 18);
      outlined(banner.text, x + 24, 35, "#fff", 15);
    }
  }
  if (!dual) {
    fillRound(W - 196, H - 22, 188, 16, 8, "rgba(16,22,34,0.55)");
    text(`Z talk · Shift run · M menu   Ch.${state.d.chapter}  Cap ${state.levelCap(data)}`, W - 102, H - 10.5, "#dfe6f0", 9, "center");
  }
}

/** The bouncing speech mark over whoever you can talk to. */
function drawTalkMark(c: CanvasRenderingContext2D, x: number, y: number, t: number) {
  const b = Math.sin(t * 5) * 1.5;
  c.fillStyle = "rgba(255,255,255,0.95)"; c.strokeStyle = "rgba(20,24,34,0.9)"; c.lineWidth = 1.2;
  c.beginPath(); c.roundRect(x - 7, y - 9 + b, 14, 12, 4); c.moveTo(x - 2, y + 3 + b); c.lineTo(x, y + 6 + b); c.lineTo(x + 2, y + 3 + b); c.fill(); c.stroke();
  c.fillStyle = "#c8382a"; c.font = "bold 9px sans-serif"; c.textAlign = "center"; c.fillText("!", x, y + 1 + b);
}

function drawBattle(m: BattleMode) {
  const b = m.b;
  if (m.learn) { m.learn.draw(); return; }
  const o = battleOverlay(m);
  if (o) { o.draw(); return; }
  m.scene.draw();
  const pick: Pick = { select: (i) => (m.cursor = i), confirm: () => battleKey(m, "z") };
  if (dual && m.phase !== "log") { drawMessage(battlePrompt(m), false); return; } // the choices are on the touch screen
  switch (m.phase) {
    case "log": drawMessage(m.scene.text, !m.scene.busy()); break;
    case "command": drawCommand(`What will ${cur(m).name} do?`, m.cursor, !m.wild ? "call" : b.isBossBattle ? "noRun" : "run", pick); break;
    case "moves": drawMoves(moveRows(m), m.cursor, moveFlags(m), pick); break;
    case "offer": drawBottomList(battlePrompt(m), OFFER, m.cursor, undefined, pick); break;
    case "target": drawBottomList(m.pendingItem ? "Throw it at which?" : "Use it on which?", targetOptions(m).map((o) => o.label), m.cursor, undefined, pick); break;
    case "bag": {
      const its = bagItems(m);
      drawBottomList(`◀ ${POCKETS[m.pocket].name} ▶`, its.length ? its.map(bagLabel) : ["Nothing in here."], m.cursor, data.items.get(its[m.cursor])?.description, its.length ? pick : undefined, (by) => openPocket(m, m.pocket + by));
      break;
    }
  }
}
const bagLabel = (id: Id) => (data.getItem(id).reusable ? data.getItem(id).name : `${data.getItem(id).name}  x${state.d.bag[id]}`);
/** The move behind row i: the creature's own, or what the crystal makes of it once that is switched on. */
const moveAt = (m: BattleMode, i: number) => (m.z ? m.b.zForm(cur(m), i) : null) ?? data.getMove(cur(m).ref.moves[i].id);
function moveRows(m: BattleMode) {
  const c = cur(m), b = m.b, own = m.z ? b.crystalOf(c)?.moves : undefined;
  if (own) return own.map((_, i) => {
    const d = moveAt(m, i);
    return { name: d.name, type: b.resolveMoveType(c, d).type, pp: 1, maxPp: 1, category: d.category, power: d.power, accuracy: d.accuracy, disabled: !b.canZ(c, i), description: d.description };
  });
  return c.ref.moves.map((mv, i) => {
    const d = moveAt(m, i);
    if (m.z) return { name: d.name, type: d.type, pp: mv.pp, maxPp: mv.maxPp, category: d.category, power: d.power, accuracy: d.accuracy, disabled: !b.canZ(c, i), description: d.description };
    return { name: d.name, type: c.ref.moveTypes?.[mv.id] ?? d.type, pp: mv.pp, maxPp: mv.maxPp, unlimited: d.unlimited, category: d.category, power: d.power, accuracy: d.accuracy, disabled: !b.canUseMove(c, i).ok, description: d.description };
  });
}
/** The crystal it holds can do something for one of its moves, and nobody on this side has used one or is about to. */
const megaWord = (m: BattleMode) => (data.items.get(cur(m).item ?? "")?.megaStone?.burst ? "Burst" : "Mega");
const canCrystal = (m: BattleMode) => {
  const c = cur(m);
  return !m.actions.some((a) => a.kind === "move" && a.z) && (m.b.crystalOf(c)?.moves ?? c.ref.moves).some((_, i) => m.b.canZ(c, i));
};
function moveFlags(m: BattleMode) {
  return [m.b.canMega(cur(m)) ? `[M] ${megaWord(m)} ${m.mega ? "ON" : "off"}` : "", canCrystal(m) ? `[C] Crystal ${m.z ? "ON" : "off"}` : "",
    m.b.canTera(cur(m)) ? `[T] Tera (${cur(m).teraType}) ${m.tera ? "ON" : "off"}` : ""].filter(Boolean).join("  ");
}
/** What the top screen's message box says while the touch screen holds the choices. */
function battlePrompt(m: BattleMode): string {
  switch (m.phase) {
    case "moves": {
      const mv = moveRows(m)[m.cursor];
      if (!mv) return "";
      const cat = mv.category === "physical" ? "Physical" : mv.category === "special" ? "Special" : "Status";
      return `${mv.name}  ·  ${mv.type} ${cat}  ·  Power ${mv.power || "—"}  ·  Accuracy ${mv.accuracy ?? "—"}\n${mv.description ?? ""}`;
    }
    case "bag": { const id = bagItems(m)[m.cursor]; return id ? `${data.getItem(id).name}: ${data.getItem(id).description ?? ""}` : "Nothing in here."; }
    case "target": return m.pendingItem ? "Throw it at which?" : "Use it on which?";
    case "offer": return `${m.trainer ? trainerLabel(m.trainer) : "The foe"} is about to send in ${m.b.offer!.name}. Will you switch your creature?`;
    default: return `What will ${cur(m).name} do?`;
  }
}

function drawDialog(m: DialogMode) {
  drawOverworld();
  const req = m.req!;
  if (req.kind === "effect") return;
  const y0 = H - 84;
  darkPanel(6, y0, W - 12, 78);
  if (req.kind === "say") {
    if (req.speaker) {
      const w = textWidth(req.speaker, 12, "bold") + 26;
      fillRound(18, y0 - 15, w, 20, 6, "#0d1320"); fillRound(20, y0 - 13, w - 4, 16, 5, PAL.accent);
      text(req.speaker, 31, y0 - 1, PAL.ink, 12, "left", "bold");
    }
    const shown = req.text.slice(0, Math.max(0, typedChars(m)));
    const lines = gfxWrap(req.text, W - 60, 13);
    // wrap the full text once so words don't jump lines while typing, then show the typed part
    let left = shown.length;
    lines.slice(0, 4).forEach((l, i) => {
      const part = l.slice(0, Math.max(0, left)); left -= l.length + 1;
      outlined(part, 24, y0 + 26 + i * 17, PAL.text, 13, "left", "normal");
    });
    if (shown.length >= req.text.length && Math.floor(performance.now() / 400) % 2 === 0) {
      ctx.fillStyle = PAL.accent; ctx.beginPath(); ctx.moveTo(W - 30, H - 20); ctx.lineTo(W - 22, H - 20); ctx.lineTo(W - 26, H - 15); ctx.closePath(); ctx.fill();
    }
  } else if (req.kind === "choice") {
    gfxWrap(req.text, W - 60, 13).slice(0, 4).forEach((l, i) => outlined(l, 24, y0 + 26 + i * 17, PAL.text, 13, "left", "normal"));
    const w = Math.min(260, Math.max(120, ...req.options.map((o) => textWidth(o, 12, "bold") + 44)));
    const h = 16 + req.options.length * 20;
    panel(W - w - 10, y0 - h - 6, w, h);
    req.options.forEach((o, i) => {
      pickHit(W - w - 6, y0 - h + 2 + i * 20, w - 8, 20, i, (j) => (m.cursor = j), () => onKey("z"));
      if (i === m.cursor) cursorArrow(W - w + 4, y0 - h + 12 + i * 20);
      text(o, W - w + 14, y0 - h + 16 + i * 20, PAL.ink, 12, "left", i === m.cursor ? "bold" : "normal");
    });
  }
}

function drawMenu(m: MenuMode) {
  drawOverworld();
  ctx.fillStyle = "rgba(8,12,20,0.25)"; ctx.fillRect(0, 0, W, H);
  // long titles (move offers, confirmations) wrap inside the panel instead of running off it
  const pw = 250;
  const title = gfxWrap(m.title, pw - 36, 12);
  // and long lists scroll so the cursor row is always on screen
  const rowH = 19, top = 12 + 18 + title.length * 15;
  const rows = Math.max(1, Math.floor((H - top - 30) / rowH));
  const first = Math.max(0, Math.min(m.cursor - Math.floor(rows / 2), m.items.length - rows));
  const shown = m.items.slice(first, first + rows);
  const h = top - 12 + 10 + shown.length * rowH + 8;
  const x = W - pw - 10;
  panel(x, 12, pw, h);
  fillRound(x + 6, 17, pw - 12, title.length * 15 + 8, 5, "#2c3a4f");
  title.forEach((l, i) => text(l, x + 16, 30 + i * 15, "#fff6dc", 12, "left", "bold"));
  shown.forEach((it, i) => {
    const idx = first + i, y = top + 10 + i * rowH, sel = idx === m.cursor;
    pickHit(x + 8, y - 14, pw - 16, rowH, idx, (j) => (m.cursor = j), () => onKey("z"));
    if (sel) { fillRound(x + 10, y - 13, pw - 20, rowH - 2, 5, "rgba(255,207,74,0.35)"); cursorArrow(x + 18, y - 4); }
    let label = it.label;
    while (textWidth(label, 12, sel ? "bold" : "normal") > pw - 50 && label.length > 4) label = label.slice(0, -2);
    if (label !== it.label) label = label.trimEnd() + "…";
    text(label, x + 30, y, PAL.ink, 12, "left", sel ? "bold" : "normal");
  });
  if (first > 0) text("▲", x + pw - 20, top + 2, "#a33", 10);
  if (first + rows < m.items.length) text("▼", x + pw - 20, 12 + h - 8, "#a33", 10);
}

// The title screen shows the mountain of Ashveil at night (src/render/vista.ts).
function drawTitle(m: { cursor: number }) {
  drawVista(ctx, W, H, performance.now() / 1000);
  ctx.fillStyle = "rgba(10,14,24,0.25)"; ctx.fillRect(0, 0, W, H);
  outlined("ASHVEIL", W / 2, 64, "#ffe3a0", 40, "center");
  outlined("playtest build", W / 2, 84, "#c9d4e4", 12, "center", "normal");
  darkPanel(W / 2 - 80, 168, 160, 68);
  ["New Game", "Continue"].forEach((s, i) => {
    const y = 196 + i * 24;
    pickHit(W / 2 - 70, y - 16, 140, 22, i, (j) => (m.cursor = j), () => onKey("z"));
    if (i === m.cursor) cursorArrow(W / 2 - 54, y - 4, PAL.accent);
    outlined(s, W / 2 - 40, y, i === m.cursor ? "#fff" : PAL.textDim, 14, "left", i === m.cursor ? "bold" : "normal");
  });
  outlined("Arrows / WASD move · Z confirm · X back · M menu", W / 2, H - 16, "#c9d4e4", 10, "center", "normal");
}

// Screens of 120 Hz and up get every 2nd (3rd, 4th...) refresh: at least 60 frames a second, not twice the work.
let refreshMs = 1000 / 60, lastTick = 0, ticks = 0;
function loop(now: number) {
  requestAnimationFrame(loop);
  const gap = now - lastTick;
  lastTick = now;
  if (gap > 0) refreshMs += (Math.min(gap, 1000 / 60) - refreshMs) * 0.1;
  if (++ticks < Math.floor(1000 / 58 / refreshMs)) return;
  ticks = 0;
  drawFrame(now);
}

function drawFrame(now: number) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.imageSmoothingEnabled = false;
  setHitOrigin(0);
  update(now);
  switch (mode.kind) {
    case "title": drawTitle(mode); break;
    case "overworld": drawOverworld(); break;
    case "dialog": drawDialog(mode); break;
    case "menu": drawMenu(mode); break;
    case "battle": drawBattle(mode); break;
    case "screen": if (mode.screen.overField) drawOverworld(); mode.screen.draw(); break;
  }
  tickToast(now);
  if (toast && !quiet()) {
    const lines = gfxWrap(toast.text, W - 60, 12);
    // with a menu open the notice goes to the bottom so it never covers the choices
    const top = mode.kind === "screen" ? 4 : mode.kind === "menu" || (mode.kind === "battle" && mode.overlay) ? H - 24 - lines.length * 16 : 56;
    fillRound(20, top, W - 40, 12 + lines.length * 16, 8, "rgba(13,19,32,0.88)");
    ctx.fillStyle = PAL.accent; ctx.fillRect(28, top + 6, 3, lines.length * 16);
    lines.forEach((l, i) => outlined(l, W / 2, top + 19 + i * 16, "#fff", 12, "center", "normal"));
  }
  if (dual) {
    // the hinge, then the touch screen below it
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
    ctx.fillStyle = "#07060c"; ctx.fillRect(0, H, W, HINGE);
    ctx.fillStyle = "#2a2640"; ctx.fillRect(24, H + 3, 60, 4); ctx.fillRect(W - 84, H + 3, 60, 4);
    ctx.save();
    ctx.setTransform(SCALE, 0, 0, SCALE, 0, (H + HINGE) * SCALE);
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    setHitOrigin(H + HINGE);
    drawBottom();
    ctx.restore();
    setHitOrigin(0);
  }
  endHitFrame();
}

// ------------------------------------------------------------------ the touch screen (two-screen layout)
function drawBottom() {
  const t = performance.now() / 1000;
  bottomBackdrop(t);
  const press = (k: string) => onKey(k);
  switch (mode.kind) {
    case "title": {
      const m = mode;
      ["New Game", "Continue"].forEach((label, i) => button(90, 70 + i * 96, 300, 76, {
        label, color: i === 0 ? "#c8603a" : "#4a78c8", sel: m.cursor === i, onHover: () => (m.cursor = i), onClick: () => { m.cursor = i; onKey("z"); }, size: 20,
      }));
      text("F2 switches between one and two screens", W / 2, H - 16, "#a8a0c8", 10, "center");
      break;
    }
    case "overworld": drawBottomField(t); break;
    case "dialog": {
      const m = mode, req = m.req;
      if (req?.kind === "choice") {
        const n = req.options.length, bh = Math.min(70, (H - 40 - (n - 1) * 12) / n);
        req.options.forEach((o, i) => button(60, 20 + i * (bh + 12), W - 120, bh, {
          label: o, color: "#5a4a9a", sel: m.cursor === i, onHover: () => (m.cursor = i), onClick: () => { m.cursor = i; onKey("z"); },
        }));
      } else button(60, 90, W - 120, 140, { label: "▼", sub: "Continue", color: "#5a4a9a", onClick: () => onKey("z"), size: 30 });
      break;
    }
    case "battle": drawBottomBattle(mode); break;
    default: navPad(press);
  }
}

function drawBottomField(t: number) {
  const map = ow.map, pos = state.d.position;
  minimap(map, pos.x, pos.y, ow.visibleNpcs(), 10, 10, 232, 200, t);
  // the party at a glance: tap one to open it
  const party = state.d.party;
  for (let i = 0; i < 6; i++) {
    const x = 250 + (i % 2) * 112, y = 10 + Math.floor(i / 2) * 68, c = party[i];
    fillRound(x, y, 106, 62, 9, c ? (c.hp > 0 ? "rgba(60,90,140,0.55)" : "rgba(130,50,50,0.55)") : "rgba(255,255,255,0.05)");
    if (!c) continue;
    sprites.drawIcon(ctx, c.speciesId, x + 2, y + 4, 40, c.gender, c.hp > 0 ? 1 : 0.5);
    let nm = displayName(data, c);
    while (nm.length > 3 && textWidth(nm, 10, "bold") > 58) nm = nm.slice(0, -1);
    outlined(nm === displayName(data, c) ? nm : nm.trimEnd() + "…", x + 44, y + 18, "#fff", 10);
    outlined(`Lv${c.level}`, x + 44, y + 32, PAL.accent, 9);
    const f = Math.max(0, c.hp / Math.max(1, maxHpOf(c)));
    fillRound(x + 44, y + 40, 54, 6, 3, "#1a1626");
    fillRound(x + 44, y + 40, 54 * f, 6, 3, f > 0.5 ? PAL.hpHigh[0] : f > 0.2 ? PAL.hpMid[0] : PAL.hpLow[0]);
    pickHit(x, y, 106, 62, i, () => {}, () => openPartyMenu(i));
  }
  button(10, 222, 110, 40, { label: "Bag", color: "#c8903a", onClick: () => openBag() });
  button(128, 222, 110, 40, { label: "Menu", color: "#6a5aa8", onClick: () => openPauseMenu() });
  button(250, 222, 106, 40, { label: autoRun ? "Run: on" : "Run: off", color: autoRun ? "#3a9a6a" : "#4a5a6a", onClick: () => (autoRun = !autoRun) });
  button(364, 222, 106, 40, { label: "Save", color: "#4a78c8", onClick: () => { openPauseMenu(); const menu = mode as MenuMode; menu.items.find((it) => it.label === "Save")?.run(); } });
  const talk = ow.facingNpc(), stone = !talk ? ow.nearbyWaystone() : null;
  button(10, 270, 460, 40, { label: talk ? `A · Talk to ${talk.name}` : stone ? "A · Touch the waystone" : "A · Look around", color: talk || stone ? "#c8603a" : "#5a4a6a", dim: !talk && !stone, onClick: () => onKey("z"), size: 14 });
  text(`Ch.${state.d.chapter} · Cap ${state.levelCap(data)} · ${state.d.money} money`, 126, 216, "#a8a0c8", 9, "center");
}

function drawBottomBattle(m: BattleMode) {
  if (m.learn || battleOverlay(m)) { navPad((k) => battleKey(m, k), "Pick on the top screen, or use the pad."); return; }
  const sel = (i: number) => () => (m.cursor = i), go = (i: number) => () => { m.cursor = i; battleKey(m, "z"); };
  const back = (x: number, y: number, w: number, h: number) => button(x, y, w, h, { label: "Back", color: "#4a5a7a", onClick: () => battleKey(m, "x") });
  switch (m.phase) {
    case "log":
      button(60, 90, W - 120, 140, { label: "▼", sub: "Continue", color: "#5a4a9a", onClick: () => battleKey(m, "z"), size: 30 });
      break;
    case "command": {
      const last = m.wild ? COMMANDS[3] : CALL;
      button(20, 16, W - 40, 168, { label: COMMANDS[0].label, color: COMMANDS[0].color, sel: m.cursor === 0, onHover: sel(0), onClick: go(0), size: 26 });
      [1, 2, 3].forEach((i, k) => button(20 + k * 150, 200, 140, 104, {
        label: (i === 3 ? last : COMMANDS[i]).label, color: (i === 3 ? last : COMMANDS[i]).color, sel: m.cursor === i, dim: i === 3 && m.wild && m.b.isBossBattle, onHover: sel(i), onClick: go(i), size: 18,
      }));
      if (m.actions.length) back(W - 92, 8, 84, 28);
      break;
    }
    case "moves": {
      const rows = moveRows(m);
      rows.forEach((mv, i) => button(16 + (i % 2) * 228, 14 + Math.floor(i / 2) * 104, 220, 96, {
        label: mv.name, sub: `${mv.type} · PP ${ppText(mv)}`, color: typeColorOf(mv.type), sel: m.cursor === i, dim: mv.disabled || mv.pp === 0,
        onHover: sel(i), onClick: go(i), size: 16,
      }));
      back(16, 230, 140, 76);
      const c = cur(m);
      if (m.b.canMega(c)) button(166, 230, 144, 76, { label: `${megaWord(m)}: ${m.mega ? "ON" : "off"}`, color: m.mega ? "#c84a9a" : "#5a4a6a", onClick: () => battleKey(m, "m") });
      if (m.b.canTera(c) && !m.b.canMega(c)) button(166, 230, 144, 76, { label: m.tera ? `Tera: ON` : `Tera ${c.teraType}`, color: m.tera ? "#3ab0c8" : "#5a4a6a", onClick: () => battleKey(m, "t") });
      if (canCrystal(m)) button(320, 230, 144, 76, { label: m.z ? "Crystal: ON" : "Crystal: off", color: m.z ? "#c8a03a" : "#5a4a6a", onClick: () => battleKey(m, "c") });
      break;
    }
    case "offer":
      OFFER.forEach((label, i) => button(60, 40 + i * 110, W - 120, 96, { label, color: i ? "#4a5a7a" : "#3a9a6a", sel: m.cursor === i, onHover: sel(i), onClick: go(i), size: 18 }));
      break;
    case "target": case "bag": {
      const inBag = m.phase === "bag", labels = inBag ? bagItems(m).map(bagLabel) : targetOptions(m).map((o) => o.label);
      if (!labels.length) labels.push("Nothing in here.");
      if (inBag) POCKETS.forEach((p, i) => button(16 + i * 122, 12, 116, 32, { label: p.name, color: m.pocket === i ? "#a87a3a" : "#4a4a5a", sel: m.pocket === i, onClick: () => openPocket(m, i), size: 12 }));
      const rows = inBag ? 3 : 4, y0 = inBag ? 52 : 12, h = inBag ? 60 : 56, first = Math.max(0, Math.min(m.cursor - 1, labels.length - rows));
      labels.slice(first, first + rows).forEach((l, k) => {
        const i = first + k;
        button(16, y0 + k * h, 360, h - 6, { label: l, color: "#4a5a8a", sel: m.cursor === i, onHover: sel(i), onClick: go(i), size: 14 });
      });
      button(388, 12, 76, 106, { label: "▲", color: "#3a3a5a", onClick: () => battleKey(m, "ArrowUp"), size: 20 });
      button(388, 124, 76, 106, { label: "▼", color: "#3a3a5a", onClick: () => battleKey(m, "ArrowDown"), size: 20 });
      back(16, 240, 448, 66);
      break;
    }
  }
}
const typeColorOf = (t: string) => typeColorFn(t);

// Debug handle for automated play-testing and console inspection.
(window as any).__tamer = { get state() { return state; }, get mode() { return mode.kind; }, get battle() { return mode.kind === "battle" ? mode.b : null } };

void boot();
