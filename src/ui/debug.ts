import type { GameData } from "../core/data";
import { calcStats, createCreature, creatureFromTrainerMon, displayName, expForLevel, healCreature, STAT_KEYS, type Creature } from "../core/creature";
import { randomTeam } from "../core/randomTeam";
import type { Rng } from "../core/rng";
import type { BossDef, Gender, Id, StatKey, TrainerDef } from "../core/types";
import type { GameState } from "../overworld/gameState";
import type { Overworld } from "../overworld/overworld";
import { g, W, H, PAL, text, outlined, fillRound, darkPanel, cursorArrow, textWidth, ppText } from "./gfx";
import { hit, pickHit } from "./pointer";
import type { Screen } from "./party";

/**
 * The debug menu: give any item, build and edit the party, flip story switches and variables,
 * change chapter and money, warp anywhere, walk through walls, turn off wild encounters and start
 * any battle. It is a testing tool, reachable from the pause menu or with F9 / ` in the field.
 */
export interface DebugHost {
  data: GameData; state: GameState; ow: Overworld; rng: Rng;
  say: (s: string) => void;
  /** Shows a screen (pass null to go back to the field). */
  show: (s: Screen | null) => void;
  startWild: (c: Creature) => void;
  startBoss: (def: BossDef) => void;
  /** second: another trainer beside the first. */
  startTrainer: (t: Id | TrainerDef, second?: Id) => void;
}

const isOk = (k: string) => k === "Enter" || k === "z" || k === " ";
const isBack = (k: string) => k === "Escape" || k === "x" || k === "Backspace";
const up = (k: string) => k === "ArrowUp", down = (k: string) => k === "ArrowDown";

/** Shared look: a dark overlay with a panel and a title bar. */
function frame(title: string, hint: string) {
  const c = g();
  c.fillStyle = "rgba(6,10,18,0.78)"; c.fillRect(0, 0, W, H);
  darkPanel(10, 8, W - 20, H - 16);
  fillRound(16, 14, W - 32, 22, 6, "#b8452e");
  outlined("DEBUG", 26, 30, "#ffe3a0", 11);
  outlined(title, 76, 30, "#fff", 12, "left", "normal");
  text(hint, W / 2, H - 15, PAL.textDim, 9, "center");
}

export interface Row { label: string | (() => string); value?: () => string; run: () => void }

/** A plain list of actions. Labels and values are functions so they show the current state. */
export class MenuScreen implements Screen {
  overField = true;
  cursor = 0;
  constructor(public title: string, private rows: () => Row[], private onBack: () => void) {}
  key(k: string) {
    const rows = this.rows(), n = rows.length;
    if (up(k) || k === "w") this.cursor = (this.cursor - 1 + n) % n;
    if (down(k) || k === "s") this.cursor = (this.cursor + 1) % n;
    if (isBack(k)) this.onBack();
    else if (isOk(k) && n) rows[Math.min(this.cursor, n - 1)].run();
  }
  draw() {
    frame(this.title, "▲▼ choose · Z/Enter select · X/Esc back");
    listRows(this.rows().map((r) => ({ label: typeof r.label === "function" ? r.label() : r.label, sub: r.value?.() })), this.cursor, 52, (i) => (this.cursor = i), () => this.key("z"));
  }
}

function listRows(rows: { label: string; sub?: string }[], cursor: number, top: number, select: (i: number) => void, confirm: () => void) {
  const rowH = 18, n = Math.floor((H - top - 30) / rowH);
  const first = Math.max(0, Math.min(cursor - Math.floor(n / 2), rows.length - n));
  rows.slice(first, first + n).forEach((r, i) => {
    const idx = first + i, y = top + i * rowH, sel = idx === cursor;
    pickHit(22, y - 13, W - 44, rowH, idx, select, confirm);
    if (sel) { fillRound(22, y - 12, W - 44, rowH - 2, 4, "rgba(255,207,74,0.22)"); cursorArrow(30, y - 4, PAL.accent); }
    outlined(r.label, 42, y, sel ? "#fff" : "#dfe6f0", 12, "left", sel ? "bold" : "normal");
    if (r.sub) text(r.sub, W - 30, y, sel ? "#ffe3a0" : PAL.textDim, 11, "right");
  });
  if (first > 0) text("▲", W - 24, top - 8, PAL.accent, 9);
  if (first + n < rows.length) text("▼", W - 24, H - 30, PAL.accent, 9);
}

/** Pick one of many options; typing filters the list (Enter picks, Esc goes back). */
export class PickerScreen<V> implements Screen {
  overField = true;
  cursor = 0; query = "";
  constructor(private title: string, private options: { label: string; sub?: string; value: V }[], private onPick: (v: V) => void, private onBack: () => void,
    /** Lets Enter take the typed text itself when nothing matches (new switch names). */
    private freeText?: (s: string) => void) {}
  private filtered() {
    const q = this.query.toLowerCase().trim();
    if (!q) return this.options;
    return this.options.filter((o) => o.label.toLowerCase().includes(q) || (o.sub ?? "").toLowerCase().includes(q));
  }
  key(k: string) {
    const f = this.filtered();
    if (up(k)) this.cursor = Math.max(0, this.cursor - 1);
    else if (down(k)) this.cursor = Math.min(f.length - 1, this.cursor + 1);
    else if (k === "PageDown") this.cursor = Math.min(f.length - 1, this.cursor + 12);
    else if (k === "PageUp") this.cursor = Math.max(0, this.cursor - 12);
    else if (k === "Escape") this.onBack();
    else if (k === "Backspace") { if (this.query) { this.query = this.query.slice(0, -1); this.cursor = 0; } else this.onBack(); }
    else if (k === "Enter") {
      if (f.length) this.onPick(f[Math.min(this.cursor, f.length - 1)].value);
      else if (this.freeText && this.query.trim()) this.freeText(this.query.trim());
    } else if (k.length === 1) { this.query += k; this.cursor = 0; }
  }
  draw() {
    frame(this.title, "type to search · ▲▼ PgUp PgDn · Enter pick · Esc back");
    const c = g();
    fillRound(22, 42, W - 44, 20, 5, "#0d1320");
    const caret = Math.floor(performance.now() / 500) % 2 ? "|" : "";
    outlined(`Search: ${this.query}${caret}`, 30, 56, this.query ? "#fff" : PAL.textDim, 11, "left", "normal");
    const f = this.filtered();
    text(`${f.length} of ${this.options.length}`, W - 30, 56, PAL.textDim, 10, "right");
    if (!f.length) outlined(this.freeText && this.query ? `Enter: use "${this.query}"` : "No matches.", 42, 90, PAL.textDim, 12, "left", "normal");
    listRows(f.map((o) => ({ label: o.label, sub: o.sub })), Math.min(this.cursor, f.length - 1), 84, (i) => (this.cursor = i), () => this.key("Enter"));
    void c;
  }
}

/** Edit one number: ◀▶ by 1, ▲▼ by 10, or type digits. */
export class NumberScreen implements Screen {
  overField = true;
  private typed = "";
  constructor(private title: string, private value: number, private min: number, private max: number, private onDone: (n: number) => void, private onBack: () => void) {}
  private clamp(n: number) { return Math.max(this.min, Math.min(this.max, n)); }
  key(k: string) {
    if (k === "ArrowRight" || k === "d") { this.value = this.clamp(this.value + 1); this.typed = ""; }
    else if (k === "ArrowLeft" || k === "a") { this.value = this.clamp(this.value - 1); this.typed = ""; }
    else if (k === "ArrowUp" || k === "w") { this.value = this.clamp(this.value + 10); this.typed = ""; }
    else if (k === "ArrowDown" || k === "s") { this.value = this.clamp(this.value - 10); this.typed = ""; }
    else if (/^[0-9]$/.test(k)) { this.typed = (this.typed + k).slice(0, 7); this.value = this.clamp(Number(this.typed)); }
    else if (k === "Backspace" && this.typed) { this.typed = this.typed.slice(0, -1); this.value = this.clamp(Number(this.typed || this.min)); }
    else if (isOk(k)) this.onDone(this.value);
    else if (isBack(k)) this.onBack();
  }
  draw() {
    frame(this.title, "◀▶ ±1 · ▲▼ ±10 · type digits · Z/Enter set · X/Esc back");
    const s = String(this.value);
    fillRound(W / 2 - 90, 120, 180, 56, 10, "#0d1320");
    outlined(s, W / 2, 160, "#ffe3a0", 30, "center");
    text(`${this.min} to ${this.max}`, W / 2, 196, PAL.textDim, 11, "center");
    ([["−10", "ArrowDown"], ["−1", "ArrowLeft"], ["+1", "ArrowRight"], ["+10", "ArrowUp"]] as const).forEach(([l, k], i) => {
      const x = W / 2 - 130 + i * 66 + (i > 1 ? 0 : 0);
      fillRound(x, 214, 58, 24, 6, "#2c3a4f"); outlined(l, x + 29, 231, "#fff", 12, "center"); hit(x, 214, 58, 24, () => this.key(k));
    });
    fillRound(W / 2 - 60, 246, 120, 24, 6, "#3f8a5a"); outlined("Set", W / 2, 263, "#fff", 12, "center"); hit(W / 2 - 60, 246, 120, 24, () => this.key("Enter"));
    void textWidth;
  }
}

// ------------------------------------------------------------------ the menu itself

/** Every switch name the game's data mentions (scripts, conditions, win switches). */
function knownSwitches(data: GameData): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if (o.cmd === "setSwitch" && typeof o.key === "string") out.add(o.key);
    if (typeof o.switch === "string") out.add(o.switch);
    if (typeof o.winSwitch === "string") out.add(o.winSwitch);
    for (const x of Object.values(o)) walk(x);
  };
  walk(data.world); walk(data.progression);
  return [...out].sort();
}
function knownVars(data: GameData): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(walk); return; }
    if (!v || typeof v !== "object") return;
    const o = v as Record<string, unknown>;
    if ((o.cmd === "setVar" || o.cmd === "addVar") && typeof o.key === "string") out.add(o.key);
    if (typeof o.var === "string") out.add(o.var);
    for (const x of Object.values(o)) walk(x);
  };
  walk(data.world); walk(data.progression);
  return [...out].sort();
}

const STAT_NAME: Record<StatKey, string> = { hp: "HP", atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed" };

export function openDebug(h: DebugHost) {
  current = h;
  const { data, state } = h;
  const trainers = () => [...data.trainers.values()].map((t) => ({ label: `${t.class ? t.class + " " : ""}${t.name}`, sub: t.id, value: t.id }));
  const root: MenuScreen = new MenuScreen("Debug menu", () => [
    { label: "Give an item", run: () => giveItem(h, back(root)) },
    // mints are not sold or found anywhere yet; this is the only way to get them
    { label: "Give nature mints", run: () => h.show(new PickerScreen("Which mint? (Esc: back)",
      [{ label: "All of them (1 each)", sub: "", value: "*" }, ...[...data.items.values()].filter((it) => it.mint).map((it) => ({ label: it.name, sub: it.description ?? "", value: it.id }))],
      (id) => {
        const ids = id === "*" ? [...data.items.values()].filter((it) => it.mint).map((it) => it.id) : [id];
        for (const m of ids) state.addItem(m, 1);
        h.say(id === "*" ? `Gave ${ids.length} mints.` : `Gave a ${data.items.get(id)?.name}.`);
      }, back(root))) },
    { label: "Party", value: () => `${state.d.party.length} / 6`, run: () => partyMenu(h, back(root)) },
    { label: "Story switches", value: () => `${Object.values(state.d.switches).filter(Boolean).length} on`, run: () => switchesMenu(h, back(root)) },
    { label: "Story variables", run: () => varsMenu(h, back(root)) },
    { label: "Chapter", value: () => `${state.d.chapter} (cap ${state.levelCap(data)})`, run: () => h.show(new NumberScreen("Chapter", state.d.chapter, 1, Math.max(1, ...data.progression.chapters.map((c) => c.id)), (n) => { state.d.chapter = n; back(root)(); }, back(root))) },
    { label: "Money", value: () => String(state.d.money), run: () => h.show(new NumberScreen("Money", state.d.money, 0, 9999999, (n) => { state.d.money = n; back(root)(); }, back(root))) },
    { label: "Warp to a map", run: () => warpMenu(h, back(root)) },
    { label: "Walk through walls", value: () => (h.ow.debug.noclip ? "ON" : "off"), run: () => { h.ow.debug.noclip = !h.ow.debug.noclip; } },
    { label: "Wild encounters", value: () => (h.ow.debug.noEncounters ? "off" : "ON"), run: () => { h.ow.debug.noEncounters = !h.ow.debug.noEncounters; } },
    { label: "Heal the party", run: () => { state.d.party.forEach((c) => healCreature(data, c)); h.say("Party healed."); } },
    { label: "Unlock every fast travel point", run: () => {
      for (const m of data.world.maps) if (m.fastTravelNode) state.unlockFastTravel(m.fastTravelNode.id);
      h.say("All fast travel points unlocked.");
    } },
    { label: "Field for all battles", value: () => (h.ow.debug.battleField === undefined ? "the map's own" : data.terrains.get(h.ow.debug.battleField)?.name ?? "none"), run: () => h.show(new PickerScreen<string | undefined>("Battles start on which field?",
      [{ label: "(the map's own)", sub: "", value: undefined }, { label: "(none)", sub: "", value: "" }, ...[...data.terrains.values()].map((t) => ({ label: t.name, sub: "", value: t.id })).sort((a, b) => a.label.localeCompare(b.label))],
      (id) => { h.ow.debug.battleField = id; back(root)(); }, back(root))) },
    { label: "Replace the party with a random team", run: () => h.show(new NumberScreen("Random team: level", 50, 5, 100, (lv) => {
      state.d.party.splice(0, state.d.party.length, ...randomTeam(data, h.rng, lv).map((m) => creatureFromTrainerMon(data, m, h.rng)));
      back(root)();
      h.say(`Your party: ${state.d.party.map((c) => displayName(data, c)).join(", ")}.`);
    }, back(root))) },
    { label: "Fight a random team", run: () => h.show(new NumberScreen("Random opponent: level", Math.max(5, ...state.d.party.map((c) => c.level)), 5, 100, (lv) => {
      h.show(null);
      h.startTrainer({ id: "debug", name: "Tester", format: "singles", aiTier: 2, party: randomTeam(data, h.rng, lv) });
    }, back(root))) },
    { label: "Start a wild battle", run: () => pickSpecies(h, "Wild battle: which species?", back(root), (id) =>
      h.show(new NumberScreen("Wild battle: level", 10, 1, 100, (lv) => { h.show(null); h.startWild(createCreature(data, { speciesId: id, level: lv, rng: h.rng })); }, back(root)))) },
    { label: "Who travels along", value: () => (state.d.partner ? data.trainers.get(state.d.partner)?.name ?? state.d.partner : "nobody"), run: () => h.show(new PickerScreen("Who fights at your side from now on?",
      [{ label: "(nobody)", sub: "", value: "" }, ...trainers()], (id) => { state.d.partner = id || undefined; back(root)(); }, back(root))) },
    { label: "Start a trainer battle", run: () => h.show(new PickerScreen("Trainer battle", trainers(), (id) => { h.show(null); h.startTrainer(id); }, back(root))) },
    { label: "Start a battle against two trainers", run: () => h.show(new PickerScreen("Two trainers: the first", trainers(), (id) =>
      h.show(new PickerScreen("Two trainers: the second", trainers(), (second) => { h.show(null); h.startTrainer(id, second); }, back(root))), back(root))) },
    { label: "Start a battle with a boss that calls for help", run: () => pickSpecies(h, "Boss: which species?", back(root), (id) =>
      h.show(new NumberScreen("Boss: level", 30, 1, 100, (lv) => {
        const all = [...data.species.values()].filter((s) => s.learnset.length), other = () => ({ speciesId: all[Math.floor(h.rng.next() * all.length)].id, level: Math.max(1, lv - 5) });
        h.show(null);
        h.startBoss({ id: "debug", mon: { speciesId: id, level: lv }, shields: 2, helpers: { mons: [other(), other(), other()], every: 3 } });
      }, back(root)))) },
    { label: "Close", run: () => h.show(null) },
  ], () => h.show(null));
  h.show(root);
}
/** Returns to a menu screen. */
const back = (s: Screen) => () => current?.show(s);
let current: DebugHost | null = null;

function giveItem(h: DebugHost, onBack: () => void) {
  const items = [...h.data.items.values()].sort((a, b) => a.name.localeCompare(b.name));
  h.show(new PickerScreen("Give which item?", items.map((it) => ({ label: it.name, sub: `${it.category}${h.state.d.bag[it.id] ? `  (have ${h.state.d.bag[it.id]})` : ""}`, value: it.id })), (id) =>
    h.show(new NumberScreen(`How many ${h.data.getItem(id).name}?`, 10, 1, 999, (n) => { h.state.addItem(id, n); h.say(`Got ${n} ${h.data.getItem(id).name}.`); giveItem(h, onBack); }, () => giveItem(h, onBack))), onBack));
}

function pickSpecies(h: DebugHost, title: string, onBack: () => void, onPick: (id: Id) => void) {
  const all = [...h.data.species.values()];
  h.show(new PickerScreen(title, all.map((s) => ({ label: s.name, sub: `#${s.id}  ${s.types.join("/")}`, value: s.id })), onPick, onBack));
}

function partyMenu(h: DebugHost, onBack: () => void) {
  const { data, state } = h;
  const self: MenuScreen = new MenuScreen("Party", () => [
    ...state.d.party.map((c) => ({ label: () => `${displayName(data, c)}  Lv${c.level}`, value: () => `${c.hp}/${calcStats(data, c).hp}${c.item ? "  @" + (data.items.get(c.item)?.name ?? c.item) : ""}`, run: () => editCreature(h, c, back(self)) })),
    { label: "+ Add a creature", value: () => (state.d.party.length >= 6 ? "goes to the box" : ""), run: () => pickSpecies(h, "Add which species?", back(self), (id) =>
      h.show(new NumberScreen("Level", 5, 1, 100, (lv) => {
        const c = createCreature(data, { speciesId: id, level: lv, rng: h.rng });
        state.addCreature(c); h.say(`${displayName(data, c)} was added.`); back(self)();
      }, back(self)))) },
    { label: "Back", run: onBack },
  ], onBack);
  h.show(self);
}

function editCreature(h: DebugHost, c: Creature, onBack: () => void) {
  const { data, state } = h;
  const fix = () => { const mx = calcStats(data, c).hp; c.hp = Math.min(c.hp, mx); };
  const self: MenuScreen = new MenuScreen(`Edit ${displayName(data, c)}`, () => [
    { label: "Species", value: () => `${data.getSpecies(c.speciesId).name} (#${c.speciesId})`, run: () => pickSpecies(h, "Change species to", back(self), (id) => {
      const before = calcStats(data, c).hp, sp = data.getSpecies(id);
      c.speciesId = sp.id;
      if (!sp.abilities.includes(c.ability)) c.ability = sp.abilities[0] ?? c.ability;
      if (sp.genderLock) c.gender = sp.genderLock;
      else if (sp.genderRatio === null) c.gender = "N" as Gender;
      c.hp = Math.max(1, Math.round((c.hp / Math.max(1, before)) * calcStats(data, c).hp));
      back(self)();
    }) },
    { label: "Level", value: () => String(c.level), run: () => h.show(new NumberScreen("Level", c.level, 1, 100, (n) => {
      const ratio = c.hp / Math.max(1, calcStats(data, c).hp);
      c.level = n; c.exp = expForLevel(n); c.hp = Math.max(c.hp > 0 ? 1 : 0, Math.round(ratio * calcStats(data, c).hp)); back(self)();
    }, back(self))) },
    { label: "Moves", value: () => c.moves.map((m) => data.moves.get(m.id)?.name ?? m.id).join(", "), run: () => movesMenu(h, c, back(self)) },
    { label: "IVs", value: () => STAT_KEYS.map((k) => c.ivs[k]).join("/"), run: () => statsMenu(h, c, "ivs", 31, back(self)) },
    { label: "EVs", value: () => STAT_KEYS.map((k) => c.evs[k]).join("/"), run: () => statsMenu(h, c, "evs", 252, back(self)) },
    { label: "Clear mint", value: () => (c.mintNature ? data.natures.get(c.mintNature)?.name ?? c.mintNature : "none"), run: () => { c.mintNature = undefined; fix(); } },
    { label: "Nature", value: () => data.natures.get(c.nature)?.name ?? c.nature, run: () => h.show(new PickerScreen("Nature", [...data.natures.values()].map((n) => ({ label: n.name, sub: n.plus && n.minus && n.plus !== n.minus ? `+${STAT_NAME[n.plus]} −${STAT_NAME[n.minus]}` : "neutral", value: n.id })), (id) => { c.nature = id; fix(); back(self)(); }, back(self))) },
    { label: "Ability", value: () => data.abilities.get(c.ability)?.name ?? c.ability, run: () => {
      const sp = data.getSpecies(c.speciesId);
      const own = sp.abilities.map((id) => ({ label: data.abilities.get(id)?.name ?? id, sub: "this species", value: id }));
      const rest = [...data.abilities.values()].filter((a) => !sp.abilities.includes(a.id)).sort((a, b) => a.name.localeCompare(b.name)).map((a) => ({ label: a.name, sub: "", value: a.id }));
      h.show(new PickerScreen("Ability", [...own, ...rest], (id) => { c.ability = id; back(self)(); }, back(self)));
    } },
    { label: "Held item", value: () => (c.item ? data.items.get(c.item)?.name ?? c.item : "none"), run: () => h.show(new PickerScreen("Held item", [{ label: "(none)", sub: "", value: "" }, ...[...data.items.values()].sort((a, b) => a.name.localeCompare(b.name)).map((it) => ({ label: it.name, sub: it.category, value: it.id }))], (id) => { c.item = id || null; back(self)(); }, back(self))) },
    { label: "Gender", value: () => c.gender, run: () => { const order = ["M", "F", "N"] as Gender[]; c.gender = order[(order.indexOf(c.gender) + 1) % 3]; } },
    { label: "Shiny", value: () => (c.shiny ? "yes" : "no"), run: () => { c.shiny = !c.shiny; } },
    ...(data.typechart.shadow ? [{ label: `${data.typechart.shadow.type} creature`, value: () => (c.shadow ? (c.hyper ? "yes, in Hyper Mode" : "yes") : "no"), run: () => {
      // no, yes, yes and stirred up already
      if (c.shadow && c.hyper) { c.shadow = undefined; c.hyper = undefined; } else if (c.shadow) c.hyper = true; else c.shadow = true;
      fix();
    } }] : []),
    { label: "Friendship", value: () => String(c.friendship ?? 70), run: () => h.show(new NumberScreen("Friendship", c.friendship ?? 70, 0, 255, (n) => { c.friendship = n; back(self)(); }, back(self))) },
    { label: "Heal", run: () => { healCreature(data, c); h.say("Healed."); } },
    { label: "Faint (HP to 0)", run: () => { c.hp = 0; } },
    { label: "Make it the lead", run: () => { const p = state.d.party, i = p.indexOf(c); if (i > 0) { p.splice(i, 1); p.unshift(c); h.say("Moved to the front."); } } },
    { label: "Remove from the party", run: () => {
      const p = state.d.party;
      if (p.length <= 1) { h.say("Keep at least one creature."); return; }
      p.splice(p.indexOf(c), 1); h.say(`${displayName(data, c)} was removed.`); onBack();
    } },
    { label: "Back", run: onBack },
  ], onBack);
  h.show(self);
}

function movesMenu(h: DebugHost, c: Creature, onBack: () => void) {
  const { data } = h;
  const allMoves = [...data.moves.values()].filter((m) => !m.isZ).sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ label: m.name, sub: `${m.type} ${m.category}${m.power ? " " + m.power : ""}`, value: m.id }));
  const self: MenuScreen = new MenuScreen("Moves", () => [0, 1, 2, 3].map((i) => ({
    label: () => `Slot ${i + 1}: ${c.moves[i] ? data.moves.get(c.moves[i].id)?.name ?? c.moves[i].id : "—"}`,
    value: () => (c.moves[i] ? `PP ${ppText({ ...c.moves[i], unlimited: data.moves.get(c.moves[i].id)?.unlimited })}` : ""),
    run: () => h.show(new PickerScreen(`Slot ${i + 1}`, [{ label: "(empty)", sub: "", value: "" }, ...allMoves], (id) => {
      if (!id) { if (c.moves.length > 1 && c.moves[i]) c.moves.splice(i, 1); else if (c.moves[i]) h.say("Keep at least one move."); }
      else if (c.moves.some((m, j) => m.id === id && j !== i)) h.say("It already knows that move.");
      else { const m = data.getMove(id), slot = { id: m.id, pp: m.pp, maxPp: m.pp }; if (c.moves[i]) c.moves[i] = slot; else c.moves.push(slot); }
      back(self)();
    }, back(self))),
  })).concat([{ label: () => "Back", value: () => "", run: onBack }]), onBack);
  h.show(self);
}

function statsMenu(h: DebugHost, c: Creature, which: "ivs" | "evs", max: number, onBack: () => void) {
  const { data } = h;
  const fix = () => { c.hp = Math.min(c.hp, calcStats(data, c).hp); };
  const total = () => STAT_KEYS.reduce((s, k) => s + c.evs[k], 0);
  const self: MenuScreen = new MenuScreen(which === "ivs" ? "IVs" : `EVs (total ${total()} of 510)`, () => [
    ...STAT_KEYS.map((k) => ({ label: STAT_NAME[k], value: () => String(c[which][k]), run: () => h.show(new NumberScreen(`${which === "ivs" ? "IV" : "EV"}: ${STAT_NAME[k]}`, c[which][k], 0, max, (n) => {
      if (which === "evs") n = Math.min(n, 510 - (total() - c.evs[k]));
      c[which][k] = n; fix(); self.title = which === "ivs" ? "IVs" : `EVs (total ${total()} of 510)`; back(self)();
    }, back(self))) })),
    { label: which === "ivs" ? "Set all to 31" : "Clear all", run: () => { STAT_KEYS.forEach((k) => (c[which][k] = which === "ivs" ? 31 : 0)); fix(); self.title = which === "ivs" ? "IVs" : "EVs (total 0 of 510)"; } },
    { label: "Back", run: onBack },
  ], onBack);
  h.show(self);
}

function switchesMenu(h: DebugHost, onBack: () => void) {
  const { data, state } = h;
  const names = () => [...new Set([...knownSwitches(data), ...Object.keys(state.d.switches)])].sort();
  const self: MenuScreen = new MenuScreen("Story switches (Z toggles)", () => [
    { label: "+ Set a switch by name", run: () => h.show(new PickerScreen("Switch name", names().map((n) => ({ label: n, sub: state.getSwitch(n) ? "ON" : "off", value: n })), (n) => { state.setSwitch(n, !state.getSwitch(n)); back(self)(); }, back(self), (n) => { state.setSwitch(n, true); back(self)(); })) },
    ...names().map((n) => ({ label: n, value: () => (state.getSwitch(n) ? "ON" : "off"), run: () => state.setSwitch(n, !state.getSwitch(n)) })),
    { label: "Back", run: onBack },
  ], onBack);
  h.show(self);
}

function varsMenu(h: DebugHost, onBack: () => void) {
  const { data, state } = h;
  const names = () => [...new Set([...knownVars(data), ...Object.keys(state.d.variables)])].sort();
  const self: MenuScreen = new MenuScreen("Story variables", () => [
    ...names().map((n) => ({ label: n, value: () => String(state.getVar(n)), run: () => h.show(new NumberScreen(n, state.getVar(n), -9999, 9999, (v) => { state.setVar(n, v); back(self)(); }, back(self))) })),
    { label: "Back", run: onBack },
  ], onBack);
  h.show(self);
}

function warpMenu(h: DebugHost, onBack: () => void) {
  const { data } = h;
  h.show(new PickerScreen("Warp to", data.world.maps.map((m) => ({ label: m.name, sub: m.id, value: m.id })), (id) => {
    const m = data.getMap(id);
    // land on the open tile nearest the map's middle
    const cx = m.tiles[0].length / 2, cy = m.tiles.length / 2;
    let best: [number, number] | null = null, bd = Infinity;
    m.tiles.forEach((row, y) => [...row].forEach((ch, x) => {
      const t = m.legend[ch];
      if (t && !t.solid && !t.exit && !m.npcs.some((n) => n.x === x && n.y === y)) {
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < bd) { bd = d; best = [x, y]; }
      }
    }));
    if (!best) { h.say("No open ground on that map."); return; }
    h.ow.warpTo(id, best[0], best[1]);
    h.show(null);
  }, onBack));
}
