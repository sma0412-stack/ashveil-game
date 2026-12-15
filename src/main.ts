import { fetchReader, loadGameData, type GameData } from "./core/data";
import { calcStats, createCreature, expForLevel, gainExp, creatureFromTrainerMon, displayName, healCreature, replaceMove, type Creature } from "./core/creature";
import { SeededRng } from "./core/rng";
import { Battle, type Action, type BattleCreature, type SideId } from "./battle/battle";
import { chooseActions } from "./battle/ai";
import { GameState } from "./overworld/gameState";
import { MAX_FOLLOWERS, Overworld, octant } from "./overworld/overworld";
import { runScript, type ScriptRequest } from "./overworld/script";
import { deserializeSave, localStorageBackend, serializeSave } from "./overworld/save";
import { SpriteCache } from "./render/sprites";
import { setContext, SCALE, text, panel, darkPanel, wrap as gfxWrap, cursorArrow, outlined, fillRound, textWidth, ease, PAL } from "./ui/gfx";
import { OverworldRenderer, themeOf, drawPerson, drawTraderPack, drawGrassOver, drawObjectNpc, dir4, outfitFor, PLAYER_OUTFIT, type FigureDraw } from "./render/overworld";
import { openDebug } from "./ui/debug";
import { ShopScreen } from "./ui/shop";
import { MoveLearnScreen, learnLines } from "./ui/moveLearn";
import { PartyScreen, ListScreen, SummaryScreen, fieldEntries, type MenuOption, type PartyEntry, type Screen } from "./ui/party";
import { BattleScene, drawMessage, drawCommand, drawMoves, drawBottomList, type Line } from "./ui/battleScene";
import type { BossDef, Id, TrainerDef } from "./core/types";
import { tryEvolve, type EvoTrigger } from "./core/evolution";

const W = 480, H = 320, T = 32;
const canvas = document.getElementById("game") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
setContext(ctx);
const sprites = new SpriteCache();
const store = localStorageBackend();

let data: GameData;
let state: GameState;
let ow: Overworld;
let rng: SeededRng;

// ------------------------------------------------------------------ modes
type DialogMode = { kind: "dialog"; gen: Generator<ScriptRequest, any, any>; req: ScriptRequest | null; cursor: number; t0: number };
type MenuMode = { kind: "menu"; items: { label: string; run: () => void }[]; cursor: number; title: string; back?: () => void };
type BattlePhase = "log" | "command" | "moves" | "target" | "bag" | "bagTarget" | "party" | "replace" | "pivot";
type BattleMode = {
  kind: "battle"; b: Battle; wild: boolean; trainer?: TrainerDef; onEnd: (won: boolean) => void;
  phase: BattlePhase; slot: number; actions: Action[]; cursor: number; queue: Line[]; scene: BattleScene;
  mega: boolean; z: boolean; pendingMove?: number; pendingItem?: Id; pendingAction?: Action; replaceSlots: number[];
  levelsBefore: Map<string, number>;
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
function tickToast(now: number) {
  if (toast && now < toast.until) return;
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
  mode = { kind: "overworld" };
}

async function continueGame() {
  const text = await store.read("slot1");
  if (!text) { say("No save found."); return; }
  try {
    state = deserializeSave(text);
    rng = new SeededRng(state.d.rngSeed + Date.now());
    ensureTrainerCard();
    ow = new Overworld(data, state, rng);
    mode = { kind: "overworld" };
    say("Game loaded.");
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
const trainerCard = () => ({ name: state.d.playerName ?? "Pilgrim", id: state.d.trainerId ?? 0 });

// ------------------------------------------------------------------ input
const held = new Set<string>();
let lastFrame = 0;
const AXIS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0], w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
};
const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";

// Read-only handle for automated playtests (tools/playtest.mjs). Not used by the game itself.
(window as unknown as { __ashveil: unknown }).__ashveil = { get mode() { return mode; }, get state() { return state; }, get ow() { return ow; }, get data() { return data; }, get moveOffers() { return moveOffers; }, sprites, startWildBattle,
  startTrainerBattle: (id: string) => startTrainerBattle(data.getTrainer(id), () => {}) };

// Letters are matched lower-case, so Shift (running) and Caps Lock don't change what a key does.
const keyOf = (e: KeyboardEvent) => (e.key.length === 1 ? e.key.toLowerCase() : e.key);
window.addEventListener("keydown", (e) => {
  const k = keyOf(e);
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(k)) e.preventDefault();
  held.add(k);
  if (!e.repeat) onKey(k);
});
window.addEventListener("keyup", (e) => held.delete(keyOf(e)));
window.addEventListener("blur", () => held.clear()); // don't keep walking after alt-tab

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
  if (mode.kind !== "overworld" || dt <= 0) { if (ow) ow.vel = { x: 0, y: 0 }; return; }
  let ix = 0, iy = 0;
  for (const [key, [dx, dy]] of Object.entries(AXIS)) if (held.has(key)) { ix += dx; iy += dy; }
  ix = Math.sign(ix) + pad.x; iy = Math.sign(iy) + pad.y;
  state.d.playTimeSec += dt;
  const r = ow.update(dt, ix, iy, held.has("Shift") || pad.run);
  if (r) ow.vel = r.kind === "warped" || r.kind === "fastTravelUnlocked" ? ow.vel : { x: 0, y: 0 };
  if (r?.kind === "encounter") startWildBattle(r.wild);
  if (r?.kind === "fastTravelUnlocked") say("Fast travel point unlocked!");
  if (r?.kind === "trigger") { held.clear(); startScript(runScript(r.script, state, data)); }
}

// ------------------------------------------------------------------ scripts / dialog
function startScript(gen: Generator<ScriptRequest, any, any>, input?: unknown) {
  const r = gen.next(input);
  if (r.done) { mode = { kind: "overworld" }; return; }
  const req = r.value;
  if (req.kind === "battle") {
    startTrainerBattle(data.getTrainer(req.trainerId), (won) => startScript(gen, won));
    return;
  }
  if (req.kind === "bossBattle") {
    startWildBoss(data.getBoss(req.bossId), (won) => startScript(gen, won));
    return;
  }
  if (req.kind === "warp") { ow.warpTo(String(req.map), req.x, req.y); startScript(gen); return; }
  if (req.kind === "shop") { mode = { kind: "screen", screen: new ShopScreen(data, state, req.shopId, () => startScript(gen)) }; return; }
  mode = { kind: "dialog", gen, req, cursor: 0, t0: performance.now() / 1000 };
}
function dialogKey(m: DialogMode, k: string) {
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
      { label: "Debug", run: openDebugMenu },
      { label: "Close", run: () => (mode = { kind: "overworld" }) },
    ],
  };
}
function openDebugMenu() {
  openDebug({
    data, state, ow, rng, say,
    show: (s) => { mode = s ? { kind: "screen", screen: s } : { kind: "overworld" }; },
    startWild: (c) => startWildBattle(c),
    startTrainer: (id) => startTrainerBattle(data.getTrainer(id), () => {}),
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
  const ids = Object.keys(state.d.bag).filter((id) => { const it = data.items.get(id); return state.d.bag[id] > 0 && it && (it.held || it.megaStone || it.zCrystal || it.category === "held"); });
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

function announceEvolution(c: Creature, trigger: EvoTrigger): boolean {
  const before = displayName(data, c);
  const r = tryEvolve(data, c, trigger);
  if (!r) return false;
  r.offered.forEach((move) => moveOffers.push({ creature: c, move }));
  const learned = r.learned.map((id) => data.getMove(id).name);
  say(`${before} evolved into ${data.getSpecies(r.to).name}!${learned.length ? " Learned " + learned.join(", ") + "." : ""}`);
  return true;
}

function openBag() {
  const usable = Object.keys(state.d.bag).filter((id) => { const it = data.items.get(id); return it && (it.heal || it.levelUp || it.mint || it.category === "evolution"); });
  if (!usable.length) { say("Nothing usable here."); return; }
  mode = { kind: "menu", title: "Bag", cursor: 0, back: openPauseMenu, items: usable.map((id) => ({
    label: `${data.getItem(id).name} x${state.d.bag[id]}`,
    run: () => {
      const it = data.getItem(id);
      mode = { kind: "menu", title: `Use ${it.name} on`, cursor: 0, back: openBag, items: state.d.party.map((c) => ({
        label: `${displayName(data, c)} Lv${c.level} ${c.hp}/${maxHpOf(c)}`,
        run: () => {
          if (it.levelUp) {
            const cap = state.levelCap(data);
            if (c.level >= Math.min(100, cap)) { say("It won't have any effect."); return; }
            const target = Math.min(100, cap, c.level + it.levelUp);
            const wasFainted = c.hp <= 0;
            const r = gainExp(data, c, expForLevel(target) - c.exp, cap);
            if (wasFainted) c.hp = 0; // levelling up does not revive it
            if (r.levelsGained <= 0) { say("It won't have any effect."); return; }
            state.removeItem(id);
            say(`${displayName(data, c)} grew to Lv. ${c.level}!${r.learned.length ? " Learned " + r.learned.map((m) => data.getMove(m).name).join(", ") + "." : ""}`);
            r.offered.forEach((move) => moveOffers.push({ creature: c, move }));
            announceEvolution(c, { kind: "levelUp", switches: state.d.switches });
          } else if (it.mint) {
            if ((c.mintNature ?? c.nature) === it.mint.nature) { say("It won't have any effect."); return; }
            // smelling the mint: its own nature stays, the stats grow as the mint's nature
            c.mintNature = it.mint.nature === c.nature ? undefined : it.mint.nature;
            state.removeItem(id);
            say(`${displayName(data, c)}'s stats may grow differently now that it has smelled the ${it.name}!`);
          } else if (it.category === "evolution") {
            if (announceEvolution(c, { kind: "item", item: id })) state.removeItem(id);
            else say("It had no effect.");
          } else if (it.heal) {
            if (!itemWouldWork(it, c)) { say("It won't have any effect."); return; }
            if (it.heal.revive) c.hp = Math.max(1, Math.floor(maxHpOf(c) * (it.heal.percent ?? 0.5)));
            else c.hp = Math.min(maxHpOf(c), c.hp + (it.heal.hp ?? 0) + Math.floor(maxHpOf(c) * (it.heal.percent ?? 0)));
            if (it.heal.cureStatus) c.status = null;
            state.removeItem(id);
            say(`Used ${it.name}.`);
          }
          mode = { kind: "overworld" };
        },
      })) };
    },
  })) };
}

// ------------------------------------------------------------------ battles
function startWildBattle(wild: Creature) {
  beginBattle(new Battle(data, state.d.party, [wild], { format: "singles", rng, wild: true, levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.map.battleTerrain }), true, undefined, () => {});
}
function startWildBoss(def: BossDef, onEnd: (won: boolean) => void) {
  if (!def.mon) { say(`Boss ${def.id} has no creature defined.`); return; }
  const foe = creatureFromTrainerMon(data, def.mon, rng);
  const b = new Battle(data, state.d.party, [foe], { format: "singles", rng, wild: true, foeBosses: [def], levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.map.battleTerrain });
  beginBattle(b, true, undefined, onEnd, (def.entryText ?? "{name} appeared!").replace(/\{name\}|\{1\}/g, displayName(data, foe)));
}
function startTrainerBattle(t: TrainerDef, onEnd: (won: boolean) => void) {
  const foe = t.party.map((p) => creatureFromTrainerMon(data, p, rng));
  beginBattle(new Battle(data, state.d.party, foe, { format: t.format, rng, foeTrainer: t, levelCap: state.levelCap(data), expShare: data.progression.expShare !== false, startTerrain: ow.map.battleTerrain }), false, t, onEnd);
}
function beginBattle(b: Battle, wild: boolean, trainer: TrainerDef | undefined, onEnd: (won: boolean) => void, intro?: string) {
  if (!state.d.party.some((c) => c.hp > 0)) { say("Your team can't fight!"); return; }
  const tName = trainer ? `${trainer.class ? trainer.class + " " : ""}${trainer.name}` : undefined;
  const scene = new BattleScene(data, sprites, b, ow?.map.battleBackdrop ?? "field", { wild: !trainer, boss: !!intro, trainerName: tName });
  // the creatures' own entry lines say "A wild X appeared!" / "Go! X!"; trainers and bosses get an opening line
  if (trainer) b.msg(`${tName} wants to battle!`);
  else if (intro) b.msg(intro);
  b.start();
  mode = { kind: "battle", b, wild, trainer, onEnd, phase: "log", slot: 0, actions: [], cursor: 0, queue: [], scene, mega: false, z: false, replaceSlots: [],
    levelsBefore: new Map(state.d.party.map((c) => [c.uid, c.level])) };
  pumpLog(mode);
}

function pumpLog(m: BattleMode) {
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
  m.actions = []; m.slot = -1; nextSlot(m);
}
function nextSlot(m: BattleMode) {
  const last = m.actions[m.actions.length - 1];
  if (last && last.slot === m.slot && m.slot >= 0) remember(m, last);
  const act = m.b.sides[0].active;
  for (;;) {
    do m.slot++; while (m.slot < act.length && (!act[m.slot] || act[m.slot]!.fainted));
    // A creature that must recharge, or is locked into a two-turn move or rampage, gets no command:
    // the engine skips or replaces whatever is queued for it.
    if (m.slot < act.length && skipsCommand(act[m.slot]!)) { m.actions.push({ kind: "move", slot: m.slot, moveIndex: 0 }); continue; }
    break;
  }
  if (m.slot >= act.length) {
    m.b.runTurn(m.actions, chooseActions(m.b, 1, m.trainer?.aiTier ?? 1));
    pumpLog(m);
    return;
  }
  m.phase = "command"; m.cursor = memOf(act[m.slot]!).cmd; m.mega = false; m.z = false;
}
function finishBattle(m: BattleMode) {
  const b = m.b;
  const won = b.winner === 0 || b.fled;
  if (b.captured) {
    const toBox = state.d.party.length >= 6;
    state.addCreature(b.captured);
    if (toBox) healCreature(data, b.captured);
    say(`${displayName(data, b.captured)} ${toBox ? "was sent to the box." : "joined your team!"}`);
  }
  if (b.winner === 0 && m.trainer?.reward) { state.d.money += m.trainer.reward; say(`Got ${m.trainer.reward} money.`); }
  if (b.winner === 1) {
    state.d.money = Math.floor(state.d.money / 2);
    state.d.party.forEach((c) => healCreature(data, c));
    const r = state.d.respawn;
    if (r) { ow.warpTo(r.map, Math.floor(r.x), Math.floor(r.y)); } else ow.warpTo(String(data.world.startMap), data.world.startX, data.world.startY);
    say("Your team collapsed. You stagger back to safety...");
  }
  moveOffers.push(...b.moveOffers);
  mode = { kind: "overworld" };
  // level-up evolutions (level, level_gender, happiness, flag) for anyone who levelled this battle
  for (const c of state.d.party) {
    if (c.hp <= 0 || c.level <= (m.levelsBefore.get(c.uid) ?? c.level)) continue;
    announceEvolution(c, { kind: "levelUp", switches: state.d.switches });
  }
  m.onEnd(won && b.winner !== 1);
}

function skipsCommand(c: BattleCreature): boolean { return c.volatiles.has("recharge") || !!c.locked; }
/** Party slots already promised to a queued switch or a switching move this turn. */
function reservedSwitches(m: BattleMode): Set<number> {
  const r = new Set<number>();
  for (const a of m.actions) { if (a.kind === "switch") r.add(a.partyIndex); else if (a.kind === "move" && a.switchTo !== undefined) r.add(a.switchTo); }
  return r;
}
function firstSwitchable(m: BattleMode): number {
  const s = m.b.sides[0], r = reservedSwitches(m);
  const i = s.party.findIndex((c, idx) => !c.fainted && !s.active.includes(c) && !r.has(idx));
  return Math.max(0, i);
}
/** Queues a move; a move that switches the user out first asks who comes in (the games ask after the hit). */
function queueMove(m: BattleMode, act: Extract<Action, { kind: "move" }>) {
  const c = cur(m), mv = data.getMove(c.ref.moves[act.moveIndex].id);
  const s = m.b.sides[0], r = reservedSwitches(m);
  const canPivot = s.party.some((p, i) => !p.fainted && !s.active.includes(p) && !r.has(i));
  if (canPivot && mv.onHitEffects.some((e) => e.type === "selfSwitch")) { m.pendingAction = act; m.phase = "pivot"; m.cursor = firstSwitchable(m); return; }
  m.actions.push(act);
  nextSlot(m);
}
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
const OVERLAY_PHASES: BattlePhase[] = ["party", "replace", "pivot", "bagTarget"];
function battleOverlay(m: BattleMode): Screen | undefined {
  if (!OVERLAY_PHASES.includes(m.phase)) { m.overlay = undefined; return undefined; }
  if (m.overlay && m.overlayPhase === m.phase) return m.overlay;
  const side = m.b.sides[0], phase = m.phase;
  const entries = (): PartyEntry[] => side.party.map((bc) => ({
    creature: bc.ref, formId: bc.formId, name: bc.name.replace(/^Foe /, ""), level: bc.ref.level, hp: bc.hp, maxHp: bc.maxHp,
    status: bc.status, item: bc.item, gender: bc.ref.gender, fainted: bc.fainted, active: side.active.includes(bc),
  }));
  const pickAt = (i: number) => { m.cursor = i; battleInput(m, "z"); };
  const prompt = phase === "replace" ? "Choose a creature to send out." : phase === "pivot" ? "Who comes in after the move?" : phase === "bagTarget" ? `Use ${data.items.get(m.pendingItem ?? "")?.name ?? "it"} on which creature?` : "Choose a creature.";
  const ps: PartyScreen = new PartyScreen({
    data, sprites, trainer: trainerCard(), entries, prompt, say, summaryReorder: false,
    options: phase === "bagTarget" ? undefined : (i) => [
      { label: phase === "party" ? "Shift" : "Send Out", run: () => { ps.closeSub(); pickAt(i); } },
      { label: "Summary", run: () => ps.openSummary(i) },
      { label: "Cancel", run: () => ps.closeSub() },
    ],
    onPick: pickAt,
    onCancel: phase === "replace" ? undefined : () => battleInput(m, "x"),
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
      const autoSkipped = (a: Action) => { const c = b.sides[0].active[a.slot]; return !!c && skipsCommand(c); };
      while (isBack(k) && m.actions.length && autoSkipped(m.actions[m.actions.length - 1])) m.actions.pop();
      if (isBack(k) && m.actions.length) {
        const prev = m.actions.pop()!;
        if (prev.kind === "capture" || prev.kind === "item") state.addItem(prev.itemId); // refund
        m.slot = prev.slot; m.cursor = memOf(cur(m)).cmd; return;
      }
      if (!isOk(k)) return;
      if (m.cursor === 0) { m.phase = "moves"; m.cursor = moveCursorFor(cur(m)); }
      else if (m.cursor === 1) { m.phase = "bag"; m.cursor = Math.max(0, bagItems(m).indexOf(memOf(cur(m)).item ?? "")); }
      else if (m.cursor === 2) {
        if (!b.canSwitchOut(cur(m))) { say(`${cur(m).name} can't be switched out!`); return; }
        m.phase = "party"; m.cursor = firstSwitchable(m);
      }
      else if (!m.wild) say("There's no running from a trainer battle!");
      else if (b.isBossBattle) say("You can't run from this fight!");
      else if (!b.canSwitchOut(cur(m)) && !cur(m).hooks.alwaysEscape && !b.heldOf(cur(m))?.alwaysEscape) say("Can't escape!");
      else { m.actions.push({ kind: "run", slot: m.slot }); nextSlot(m); }
      break;
    }
    case "moves": {
      const c = cur(m);
      m.cursor = moveCursor(k, c.ref.moves.length, m.cursor, 2);
      if (k === "m" && b.canMega(c)) m.mega = !m.mega;
      if (k === "c") m.z = !m.z;
      if (isBack(k)) { m.phase = "command"; m.cursor = 0; return; }
      if (!isOk(k)) return;
      const chk = b.canUseMove(c, m.cursor);
      if (!chk.ok && b.validMoves(c).length > 0) { say(`Can't use that: ${chk.reason}`); return; }
      const mv = data.getMove(c.ref.moves[m.cursor].id);
      if (b.format === "doubles" && mv.target === "normal") { m.pendingMove = m.cursor; m.phase = "target"; m.cursor = 0; return; }
      queueMove(m, { kind: "move", slot: m.slot, moveIndex: m.cursor, mega: m.mega, z: m.z && b.canZ(c, mv) });
      break;
    }
    case "target": {
      const opts = targetOptions(m);
      m.cursor = moveCursor(k, opts.length, m.cursor);
      if (isBack(k)) { m.phase = "moves"; m.cursor = m.pendingMove ?? 0; return; }
      if (!isOk(k) || !opts.length) return;
      const c = cur(m), mv = data.getMove(c.ref.moves[m.pendingMove!].id);
      queueMove(m, { kind: "move", slot: m.slot, moveIndex: m.pendingMove!, target: opts[m.cursor].ref, mega: m.mega, z: m.z && b.canZ(c, mv) });
      break;
    }
    case "bag": {
      const items = bagItems(m);
      m.cursor = moveCursor(k, items.length, m.cursor);
      if (isBack(k)) { m.phase = "command"; m.cursor = 1; return; }
      if (!isOk(k) || !items.length) return;
      const it = data.getItem(items[m.cursor]);
      if (it.capture) {
        state.removeItem(it.id);
        m.actions.push({ kind: "capture", slot: m.slot, itemId: it.id });
        nextSlot(m);
      } else { m.pendingItem = it.id; m.phase = "bagTarget"; m.cursor = 0; }
      break;
    }
    case "bagTarget": {
      const party = b.sides[0].party;
      m.cursor = moveCursor(k, party.length, m.cursor);
      if (isBack(k)) { m.phase = "bag"; m.cursor = 0; return; }
      if (!isOk(k)) return;
      const it = data.getItem(m.pendingItem!), target = party[m.cursor];
      const queuedOn = m.actions.some((a) => a.kind === "item" && a.partyIndex === m.cursor);
      // an item that would do nothing is not used up and does not cost the turn
      const onField = b.sides[0].active.includes(target);
      if (queuedOn || !itemWouldWork(it, target.ref) || (it.heal?.revive && onField)) { say("It won't have any effect."); return; }
      state.removeItem(m.pendingItem!);
      m.actions.push({ kind: "item", slot: m.slot, itemId: m.pendingItem!, partyIndex: m.cursor });
      nextSlot(m);
      break;
    }
    case "party": case "replace": case "pivot": {
      const party = b.sides[0].party;
      m.cursor = moveCursor(k, party.length, m.cursor);
      if (isBack(k) && m.phase === "party") { m.phase = "command"; m.cursor = 2; return; }
      if (isBack(k) && m.phase === "pivot") { m.phase = "moves"; m.cursor = m.pendingAction?.kind === "move" ? m.pendingAction.moveIndex : 0; return; }
      if (!isOk(k)) return;
      const pick = party[m.cursor];
      if (pick.fainted || pick.isActive || b.sides[0].active.includes(pick) || reservedSwitches(m).has(m.cursor)) { say("Can't choose that one."); return; }
      if (m.phase === "pivot" && m.pendingAction?.kind === "move") { m.actions.push({ ...m.pendingAction, switchTo: m.cursor }); m.pendingAction = undefined; nextSlot(m); }
      else if (m.phase === "party") { m.actions.push({ kind: "switch", slot: m.slot, partyIndex: m.cursor }); nextSlot(m); }
      else {
        b.replace(0, m.replaceSlots.shift()!, m.cursor);
        if (!m.replaceSlots.length) pumpLog(m); else m.cursor = firstSwitchable(m);
      }
      break;
    }
  }
}
/** Whether a healing item would change anything for this creature (fainted creatures need a revive). */
function itemWouldWork(it: ReturnType<GameData["getItem"]>, c: Creature): boolean {
  if (!it.heal) return false;
  if (it.heal.revive) return c.hp <= 0;
  if (c.hp <= 0) return false;
  const hpGain = (it.heal.hp ?? 0) > 0 || (it.heal.percent ?? 0) > 0;
  return (hpGain && c.hp < maxHpOf(c)) || (!!it.heal.cureStatus && !!c.status);
}
function bagItems(m: BattleMode): Id[] {
  return Object.keys(state.d.bag).filter((id) => {
    const it = data.items.get(id);
    return it && (it.heal || (it.capture && m.wild)) && (state.d.bag[id] - m.actions.filter((a) => "itemId" in a && a.itemId === id).length) > 0;
  });
}
function targetOptions(m: BattleMode) {
  const b = m.b, me = cur(m);
  const list: { label: string; ref: { side: SideId; slot: number } }[] = [];
  b.sides[1].active.forEach((c, i) => c && !c.fainted && list.push({ label: c.name, ref: { side: 1, slot: i } }));
  b.sides[0].active.forEach((c, i) => c && !c.fainted && c !== me && list.push({ label: `${c.name} (ally)`, ref: { side: 0, slot: i } }));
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
    figures.push({ y: n.y + 0.5, draw: (c) => {
      if (look === "person" || look === "trader") {
        // people turn to face you when you come close
        const dx = pos.x - (n.x + 0.5), dy = pos.y - (n.y + 0.5);
        const facing = Math.hypot(dx, dy) < 2.5 ? dir4(Math.atan2(dy, dx)) : 0;
        if (look === "trader" && facing !== 3) drawTraderPack(c, cx, fy, facing, now);
        drawPerson(c, cx, fy, facing, 0, false, n.spriteId ? outfitFor(n.spriteId) : outfitFor(n.id));
        if (look === "trader" && facing === 3) drawTraderPack(c, cx, fy, facing, now);
      } else drawObjectNpc(c, look, cx, fy, map.legend["v"]?.color ?? "#5a4a7a", now, sprites, n.spriteId);
      if (talk === n) drawTalkMark(c, cx, fy - (look === "person" ? 40 : 30), now);
    } });
  }
  const walkers = state.d.party.filter((c) => c.hp > 0).slice(0, MAX_FOLLOWERS);
  ow.followers(walkers.length).forEach((f, i) => {
    const cr = walkers[i];
    const cx = f.x * T - camX, fy = f.y * T - camY + 8;
    const hop = moving ? Math.abs(Math.sin(walkClock * 0.9 + i)) * 2.5 : Math.abs(Math.sin(now * 2 + i)) * 0.6;
    const g = grassBase(f.x, f.y);
    figures.push({ y: f.y - 0.001 * (i + 1), draw: (c) => {
      c.fillStyle = "rgba(0,0,0,0.28)"; c.beginPath(); c.ellipse(cx, fy, 9, 3, 0, 0, Math.PI * 2); c.fill();
      // walking away from the camera shows its back; front sprites face left and back sprites right,
      // so each is mirrored to the way it walks
      const away = Math.sin(f.heading) < -0.35, fx = Math.cos(f.heading);
      sprites.drawStanding(c, cr.speciesId, away ? "back" : "front", cx, fy - hop, 30, { gender: cr.gender, flip: away ? fx < -0.2 : fx > 0.2 });
      if (g) drawGrassOver(c, cx, fy, g, now);
    } });
  });
  const px = pos.x * T - camX, py = pos.y * T - camY + 10;
  const pg = grassBase(pos.x, pos.y);
  figures.push({ y: pos.y, draw: (c) => {
    drawPerson(c, px, py, dir4(ow.heading), walkClock, moving, PLAYER_OUTFIT);
    if (pg) drawGrassOver(c, px, py, pg, now);
  } });
  const stone = !talk ? ow.nearbyWaystone() : null;
  if (stone && map.fastTravelNode) {
    const f = map.fastTravelNode;
    figures.push({ y: 999, draw: (c) => drawTalkMark(c, (f.x + 0.5) * T - camX, f.y * T - camY - 14, now) });
  }

  wctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  owRender.drawWorld(wctx, map, camX, camY, W, H, now, figures);
  owRender.drawAtmosphere(wctx, themeOf(map), W, H, px, py - 12, now, frameDt);
  ctx.drawImage(worldCanvas, 0, 0, W, H);
  owRender.tiltShift(ctx, worldCanvas, W, H);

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
  fillRound(W - 196, H - 22, 188, 16, 8, "rgba(16,22,34,0.55)");
  text(`Z talk · Shift run · M menu   Ch.${state.d.chapter}  Cap ${state.levelCap(data)}`, W - 102, H - 10.5, "#dfe6f0", 9, "center");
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
  switch (m.phase) {
    case "log": drawMessage(m.scene.text, !m.scene.busy()); break;
    case "command": drawCommand(`What will ${cur(m).name} do?`, m.cursor, m.wild && !b.isBossBattle); break;
    case "moves": {
      const c = cur(m);
      const moves = c.ref.moves.map((mv, i) => {
        const d = data.getMove(mv.id);
        return { name: d.name, type: c.ref.moveTypes?.[mv.id] ?? d.type, pp: mv.pp, maxPp: mv.maxPp, category: d.category, power: d.power, accuracy: d.accuracy, disabled: !b.canUseMove(c, i).ok };
      });
      const flags = [b.canMega(c) ? `[M] Mega ${m.mega ? "ON" : "off"}` : "", c.item && data.items.get(c.item)?.zCrystal && !b.sides[0].zUsed ? `[C] Crystal ${m.z ? "ON" : "off"}` : ""].filter(Boolean).join("  ");
      drawMoves(moves, m.cursor, flags);
      break;
    }
    case "target": drawBottomList("Use it on which?", targetOptions(m).map((o) => o.label), m.cursor); break;
    case "bag": {
      const its = bagItems(m);
      if (!its.length) drawBottomList("Bag", ["Nothing usable here."], 0);
      else drawBottomList("Bag", its.map((id) => `${data.getItem(id).name}  x${state.d.bag[id]}`), m.cursor, data.items.get(its[m.cursor])?.description);
      break;
    }
  }
}

function drawDialog(m: DialogMode) {
  drawOverworld();
  const req = m.req!;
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
    if (sel) { fillRound(x + 10, y - 13, pw - 20, rowH - 2, 5, "rgba(255,207,74,0.35)"); cursorArrow(x + 18, y - 4); }
    let label = it.label;
    while (textWidth(label, 12, sel ? "bold" : "normal") > pw - 50 && label.length > 4) label = label.slice(0, -2);
    if (label !== it.label) label = label.trimEnd() + "…";
    text(label, x + 30, y, PAL.ink, 12, "left", sel ? "bold" : "normal");
  });
  if (first > 0) text("▲", x + pw - 20, top + 2, "#a33", 10);
  if (first + rows < m.items.length) text("▼", x + pw - 20, 12 + h - 8, "#a33", 10);
}

// The title screen pans slowly over the first town, drawn by the overworld renderer.
function drawTitle(m: { cursor: number }) {
  const t = performance.now() / 1000;
  const map = data.world.maps.find((mp) => themeOf(mp) === "town") ?? data.getMap(String(data.world.startMap));
  const mw = map.tiles[0].length * T, mh = map.tiles.length * T;
  const camX = Math.max(0, (mw - W) / 2 + Math.sin(t * 0.05) * Math.max(0, (mw - W) / 2)), camY = Math.max(0, (mh - H) / 2);
  wctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  owRender.drawWorld(wctx, map, Math.round(camX * 2) / 2, camY, W, H, t, []);
  owRender.drawAtmosphere(wctx, themeOf(map), W, H, W / 2, H / 2, t, frameDt);
  ctx.drawImage(worldCanvas, 0, 0, W, H);
  owRender.tiltShift(ctx, worldCanvas, W, H, 120, 110);
  ctx.fillStyle = "rgba(10,14,24,0.45)"; ctx.fillRect(0, 0, W, H);
  outlined("ASHVEIL", W / 2, 104, "#ffe3a0", 40, "center");
  outlined("playtest build", W / 2, 128, "#c9d4e4", 12, "center", "normal");
  darkPanel(W / 2 - 80, 168, 160, 68);
  ["New Game", "Continue"].forEach((s, i) => {
    const y = 196 + i * 24;
    if (i === m.cursor) cursorArrow(W / 2 - 54, y - 4, PAL.accent);
    outlined(s, W / 2 - 40, y, i === m.cursor ? "#fff" : PAL.textDim, 14, "left", i === m.cursor ? "bold" : "normal");
  });
  outlined("Arrows / WASD move · Z confirm · X back · M menu · Shift run", W / 2, H - 16, "#c9d4e4", 10, "center", "normal");
}

function loop(now: number) {
  ctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  ctx.imageSmoothingEnabled = false;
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
  if (toast) {
    const lines = gfxWrap(toast.text, W - 60, 12);
    // with a menu open the notice goes to the bottom so it never covers the choices
    const top = mode.kind === "menu" || mode.kind === "screen" || (mode.kind === "battle" && mode.overlay) ? H - 24 - lines.length * 16 : 56;
    fillRound(20, top, W - 40, 12 + lines.length * 16, 8, "rgba(13,19,32,0.88)");
    ctx.fillStyle = PAL.accent; ctx.fillRect(28, top + 6, 3, lines.length * 16);
    lines.forEach((l, i) => outlined(l, W / 2, top + 19 + i * 16, "#fff", 12, "center", "normal"));
  }
  requestAnimationFrame(loop);
}

// Debug handle for automated play-testing and console inspection.
(window as any).__tamer = { get state() { return state; }, get mode() { return mode.kind; }, get battle() { return mode.kind === "battle" ? mode.b : null } };

void boot();
