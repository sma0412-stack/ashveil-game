import { fetchReader, loadGameData, type GameData } from "./core/data";
import { calcStats, createCreature, creatureFromTrainerMon, displayName, healCreature, replaceMove, type Creature } from "./core/creature";
import { SeededRng } from "./core/rng";
import { Battle, type Action, type BattleCreature, type SideId } from "./battle/battle";
import { chooseActions } from "./battle/ai";
import { GameState } from "./overworld/gameState";
import { MAX_FOLLOWERS, Overworld, octant } from "./overworld/overworld";
import { runScript, type ScriptRequest } from "./overworld/script";
import { deserializeSave, localStorageBackend, serializeSave } from "./overworld/save";
import { SpriteCache, idColor } from "./render/sprites";
import { setContext, SCALE, text, panel, cursorArrow } from "./ui/gfx";
import { PartyScreen, ListScreen, SummaryScreen, fieldEntries, type MenuOption, type PartyEntry, type Screen } from "./ui/party";
import { BattleScene, drawMessage, drawCommand, drawMoves, drawBottomList, type Line } from "./ui/battleScene";
import { drawTile } from "./render/tiles";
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
type DialogMode = { kind: "dialog"; gen: Generator<ScriptRequest, any, any>; req: ScriptRequest | null; cursor: number };
type MenuMode = { kind: "menu"; items: { label: string; run: () => void }[]; cursor: number; title: string; back?: () => void };
type BattlePhase = "log" | "command" | "moves" | "target" | "bag" | "bagTarget" | "party" | "replace" | "pivot";
type BattleMode = {
  kind: "battle"; b: Battle; wild: boolean; trainer?: TrainerDef; onEnd: (won: boolean) => void;
  phase: BattlePhase; slot: number; actions: Action[]; cursor: number; queue: Line[]; scene: BattleScene;
  mega: boolean; z: boolean; pendingMove?: number; pendingItem?: Id; pendingAction?: Action; replaceSlots: number[];
  levelsBefore: Map<string, number>;
  /** The full-screen party view while choosing who to switch in, or what to use an item on. */
  overlay?: Screen; overlayPhase?: BattlePhase;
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
(window as unknown as { __ashveil: unknown }).__ashveil = { get mode() { return mode; }, get state() { return state; }, get ow() { return ow; }, get data() { return data; }, get moveOffers() { return moveOffers; }, startWildBattle,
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
  if (r?.kind === "warped") say(ow.map.name);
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
  mode = { kind: "dialog", gen, req, cursor: 0 };
}
function dialogKey(m: DialogMode, k: string) {
  if (m.req?.kind === "choice") {
    m.cursor = moveCursor(k, m.req.options.length, m.cursor);
    if (isOk(k)) startScript(m.gen, m.cursor);
  } else if (isOk(k)) startScript(m.gen);
}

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
      { label: "Close", run: () => (mode = { kind: "overworld" }) },
    ],
  };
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
  const who = displayName(data, o.creature), mv = data.getMove(o.move);
  const done = (text: string) => { moveOffers.shift(); mode = { kind: "overworld" }; say(text); };
  const skip = () => confirm(`Give up on learning ${mv.name}?`, () => done(`${who} did not learn ${mv.name}.`), openMoveOffer);
  mode = {
    kind: "menu", title: `${who} wants to learn ${mv.name} (${mv.type}, ${mv.category}${mv.power ? " " + mv.power : ""}). Forget which move?`, cursor: 0, back: skip,
    items: [
      ...o.creature.moves.map((m, i) => ({ label: `${data.getMove(m.id).name}  PP ${m.pp}/${m.maxPp}`, run: () => {
        const old = data.getMove(m.id).name;
        if (replaceMove(data, o.creature, i, o.move)) done(`${who} forgot ${old} and learned ${mv.name}!`);
      } })),
      { label: `Don't learn ${mv.name}`, run: skip },
    ],
  };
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
  const usable = Object.keys(state.d.bag).filter((id) => { const it = data.items.get(id); return it && (it.heal || it.category === "evolution"); });
  if (!usable.length) { say("Nothing usable here."); return; }
  mode = { kind: "menu", title: "Bag", cursor: 0, back: openPauseMenu, items: usable.map((id) => ({
    label: `${data.getItem(id).name} x${state.d.bag[id]}`,
    run: () => {
      const it = data.getItem(id);
      mode = { kind: "menu", title: `Use ${it.name} on`, cursor: 0, back: openBag, items: state.d.party.map((c) => ({
        label: `${displayName(data, c)} Lv${c.level} ${c.hp}/${maxHpOf(c)}`,
        run: () => {
          if (it.category === "evolution") {
            if (announceEvolution(c, { kind: "item", item: id })) state.removeItem(id);
            else say("It had no effect.");
          } else if (it.heal) {
            if (!itemWouldWork(it, c)) { say("It won't have any effect."); return; }
            c.hp = Math.min(maxHpOf(c), c.hp + (it.heal.hp ?? 0) + Math.floor(maxHpOf(c) * (it.heal.percent ?? 0)));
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
function battleKey(m: BattleMode, k: string) {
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
      if (queuedOn || !itemWouldWork(it, target.ref)) { say("It won't have any effect."); return; }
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
function list(items: string[], x: number, y: number, cursor: number, cols = 1, colW = 220, rowH = 16) {
  items.forEach((s, i) => {
    const cx = x + (i % cols) * colW, cy = y + Math.floor(i / cols) * rowH;
    if (i === cursor) cursorArrow(cx + 4, cy - 4);
    text(s, cx + 14, cy, "#1b2230", 12, "left", i === cursor ? "bold" : "normal");
  });
}
function wrap(s: string, max = 62): string[] {
  const out: string[] = []; let line = "";
  for (const w of s.split(" ")) { if ((line + " " + w).trim().length > max) { out.push(line); line = w; } else line = (line + " " + w).trim(); }
  if (line) out.push(line);
  return out;
}

// Camera: trails the player smoothly and looks a little ahead of where they are walking.
const CAMERA_FOLLOW_RATE = 6;   // higher = tighter follow
const CAMERA_LOOK_AHEAD = 0.25; // seconds of current velocity to lead by
let cam: { x: number; y: number; map: string } | null = null;
let walkClock = 0;

function cameraTarget(px: number, py: number, mw: number, mh: number) {
  const clamp = (v: number, size: number, view: number) => (size <= view ? (size - view) / 2 : Math.max(0, Math.min(v - view / 2, size - view)));
  return { x: clamp(px, mw, W), y: clamp(py, mh, H) };
}

/** A standing figure: shadow, body, a nose dot showing which of 8 directions it faces. */
function drawFigure(x: number, y: number, w: number, h: number, color: string, heading: number, bob: number, label?: string) {
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.beginPath(); ctx.ellipse(x, y + h / 2 - 1, w * 0.55, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color; ctx.fillRect(Math.round(x - w / 2), Math.round(y - h / 2 - bob), w, h);
  const a = octant(heading) * (Math.PI / 4);
  ctx.fillStyle = "#fff";
  ctx.fillRect(Math.round(x - 3 + Math.cos(a) * (w / 2 - 4)), Math.round(y - 3 - bob + Math.sin(a) * (h / 2 - 5)), 6, 6);
  if (label) text(label, x, y - h / 2 - bob - 3, "#fff", 10, "center");
}

function drawOverworld() {
  const map = ow.map, pos = state.d.position;
  const mw = map.tiles[0].length * T, mh = map.tiles.length * T;
  const lead = { x: (pos.x + ow.vel.x * CAMERA_LOOK_AHEAD) * T, y: (pos.y + ow.vel.y * CAMERA_LOOK_AHEAD) * T };
  const want = cameraTarget(lead.x, lead.y, mw, mh);
  if (!cam || cam.map !== map.id) cam = { ...want, map: map.id }; // new map: cut, don't pan
  else {
    const k = 1 - Math.exp(-Math.min(frameDt, 0.1) * CAMERA_FOLLOW_RATE);
    cam.x += (want.x - cam.x) * k; cam.y += (want.y - cam.y) * k;
  }
  const camX = Math.round(cam.x), camY = Math.round(cam.y);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const time = performance.now() / 1000;
  // only the tiles on screen
  const x0 = Math.max(0, Math.floor(camX / T)), x1 = Math.min(map.tiles[0].length - 1, Math.floor((camX + W) / T));
  const y0 = Math.max(0, Math.floor(camY / T)), y1 = Math.min(map.tiles.length - 1, Math.floor((camY + H) / T));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) drawTile(ctx, map, x, y, x * T - camX, y * T - camY, T, time);
  if (map.fastTravelNode) { const f = map.fastTravelNode; text("✦", f.x * T - camX + T / 2, f.y * T - camY + 22, "#7a5a00", 18, "center"); }

  // everything that stands on the map, drawn back to front so nearer figures overlap farther ones
  const speed = Math.hypot(ow.vel.x, ow.vel.y);
  if (speed > 0.2) walkClock += Math.min(frameDt, 0.1) * (4 + speed * 2);
  const bob = speed > 0.2 ? Math.abs(Math.sin(walkClock)) * 2 : 0;
  const figures: { y: number; draw: () => void }[] = [];
  for (const n of ow.visibleNpcs()) {
    const cx = (n.x + 0.5) * T - camX, cy = (n.y + 0.5) * T - camY;
    figures.push({ y: n.y + 0.5, draw: () => drawFigure(cx, cy, T - 8, T - 4, idColor(n.id), Math.PI / 2, 0, n.name[0]) });
  }
  const walkers = state.d.party.filter((c) => c.hp > 0).slice(0, MAX_FOLLOWERS);
  ow.followers(walkers.length).forEach((f, i) => {
    const c = walkers[i];
    const cx = f.x * T - camX, cy = f.y * T - camY;
    figures.push({ y: f.y - 0.001 * (i + 1), draw: () => drawFigure(cx, cy, 18, 18, idColor(c.speciesId), f.heading, bob, (displayName(data, c).split(" ").at(-1) ?? "?")[0]) });
  });
  const px = pos.x * T - camX, py = pos.y * T - camY;
  figures.push({ y: pos.y, draw: () => drawFigure(px, py, 22, 26, "#d33", ow.heading, bob) });
  figures.sort((a, b) => a.y - b.y).forEach((f) => f.draw());

  ctx.fillStyle = "rgba(0,0,0,0.55)"; ctx.fillRect(0, 0, W, 18);
  text(`${map.name}   Ch.${state.d.chapter}  Cap ${state.levelCap(data)}   [Z] talk [Shift] run [M] menu`, 6, 13, "#fff", 11);
}

function drawBattle(m: BattleMode) {
  const b = m.b;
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
  panel(0, H - 96, W, 96);
  const req = m.req!;
  if (req.kind === "say") {
    let y = H - 74;
    if (req.speaker) { text(req.speaker, 12, y, "#a33"); y += 16; }
    wrap(req.text).forEach((l, i) => text(l, 12, y + i * 16));
  } else if (req.kind === "choice") {
    text(req.text, 12, H - 74);
    list(req.options, 24, H - 54, m.cursor);
  }
}

function drawMenu(m: MenuMode) {
  drawOverworld();
  // long titles (move offers, confirmations) wrap inside the panel instead of running off it
  const title = wrap(m.title, 34);
  // and long lists scroll so the cursor row is always on screen
  const rows = Math.max(1, Math.floor((H - 44 - title.length * 16) / 16));
  const first = Math.max(0, Math.min(m.cursor - Math.floor(rows / 2), m.items.length - rows));
  const shown = m.items.slice(first, first + rows);
  const h = 24 + title.length * 16 + shown.length * 16;
  panel(W - 300, 10, 290, h);
  title.forEach((l, i) => text(l, W - 290, 28 + i * 16, "#a33"));
  list(shown.map((i) => i.label.slice(0, 38)), W - 290, 32 + title.length * 16, m.cursor - first);
  if (first > 0) text("▲", W - 26, 28 + title.length * 16, "#a33");
  if (first + rows < m.items.length) text("▼", W - 26, 10 + h - 8, "#a33");
}

function drawTitle(m: { cursor: number }) {
  ctx.fillStyle = "#1d2a3a"; ctx.fillRect(0, 0, W, H);
  text("Ashveil", W / 2, 90, "#fff", 22, "center");
  text("playtest build", W / 2, 115, "#9ab", 12, "center");
  ctx.fillStyle = "#fff";
  ["New Game", "Continue"].forEach((s, i) => text((i === m.cursor ? "▶ " : "  ") + s, W / 2 - 50, 180 + i * 24, "#fff", 16));
  text("Arrows/WASD move · Z confirm · X back · M menu", W / 2, H - 20, "#9ab", 11, "center");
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
    case "screen": mode.screen.draw(); break;
  }
  tickToast(now);
  if (toast) {
    const lines = wrap(toast.text, 62);
    // with a menu open the notice goes to the bottom so it never covers the choices
    const top = mode.kind === "menu" || mode.kind === "screen" || (mode.kind === "battle" && mode.overlay) ? H - 24 - lines.length * 16 : 24;
    panel(10, top, W - 20, 10 + lines.length * 16);
    lines.forEach((l, i) => text(l, W / 2, top + 18 + i * 16, "#111", 12, "center"));
  }
  requestAnimationFrame(loop);
}

// Debug handle for automated play-testing and console inspection.
(window as any).__tamer = { get state() { return state; }, get mode() { return mode.kind; }, get battle() { return mode.kind === "battle" ? mode.b : null } };

void boot();
