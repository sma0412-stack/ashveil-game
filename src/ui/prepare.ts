import { calcStats, type Creature, displayName, EV_STAT_MAX, EV_TOTAL_MAX, STAT_KEYS, typesOf } from "../core/creature";
import type { GameData } from "../core/data";
import type { EvoTrigger } from "../core/evolution";
import { catchUp, learnMove, rememberable, train } from "../core/training";
import type { Id, StatKey, TrainerDef } from "../core/types";
import type { GameState } from "../overworld/gameState";
import type { SpriteCache } from "../render/sprites";
import { shade } from "./battleScene";
import { cursorArrow, fillRound, g, genderMark, H, outlined, PAL, panel, roundRect, text, typeBadge, typeColor, vgrad, W, wrap } from "./gfx";
import { MoveLearnScreen, learnLines } from "./moveLearn";
import { fieldEntries, PartyScreen, type PartyScreenOpts, type Screen } from "./party";
import { hit, pickHit } from "./pointer";

export const isOk = (k: string) => k === "z" || k === "Enter" || k === " ";
export const isBack = (k: string) => k === "x" || k === "Escape" || k === "Backspace";
export const up = (k: string) => k === "ArrowUp" || k === "w", down = (k: string) => k === "ArrowDown" || k === "s";
export const left = (k: string) => k === "ArrowLeft" || k === "a", right = (k: string) => k === "ArrowRight" || k === "d";

/** What screens outside battle need from the game around them. */
export interface FieldHost {
  data: GameData; state: GameState; sprites: SpriteCache;
  trainer: () => PartyScreenOpts["trainer"];
  say: (s: string) => void;
  show: (s: Screen) => void;
  /** Asks about each of these moves a creature could learn, then goes on. */
  askMoves: (c: Creature, moves: Id[], done: () => void) => void;
  /** Shows everyone in the list who evolves now; evolved: how many did. */
  evolve: (list: Creature[], trigger: EvoTrigger, done: (evolved: number) => void) => void;
}

/** The party screen as a question: which of the party? */
export function pickCreature(h: FieldHost, o: { prompt: string; note?: PartyScreenOpts["note"]; onPick: (i: number, again: () => void) => void; onCancel: () => void }, start = 0) {
  const again = (at = ps.cursor) => pickCreature(h, o, at);
  const ps: PartyScreen = new PartyScreen({
    data: h.data, sprites: h.sprites, trainer: h.trainer(), entries: () => fieldEntries(h.data, h.state.d.party), prompt: o.prompt, say: h.say, note: o.note,
    onPick: (i) => o.onPick(i, again), onCancel: o.onCancel,
  }, start);
  h.show(ps);
}

/** Teaches a move: at once while there is room for it, otherwise after asking which one to forget. done hears whether it was learned. */
export function teach(h: FieldHost, c: Creature, move: Id, done: (learned: boolean) => void) {
  const mv = h.data.getMove(move).name;
  if (learnMove(h.data, c, move)) { h.say(`${displayName(h.data, c)} learned ${mv}!`); done(true); return; }
  h.show(new MoveLearnScreen(h.data, h.sprites, c, move, (r) => { h.say(learnLines(h.data, c, move, r).pop()!); done(r.learned); }));
}

/** What the script command "service" opens. */
export function openService(h: FieldHost, service: "remember" | "catchUp" | "train", inherited: boolean, done: () => void) {
  const { data, state } = h, party = state.d.party;
  if (service === "remember") {
    const known = (i: number) => rememberable(data, party[i], inherited);
    pickCreature(h, {
      prompt: "Who should remember a move?", onCancel: done,
      note: (i) => { const n = known(i).length; return n ? { text: `${n} to remember`, color: "#9ff0c8" } : { text: "Nothing to remember", color: PAL.textDim }; },
      onPick: (i, again) => {
        const ask = (at = 0) => {
          const moves = known(i), c = party[i];
          if (!moves.length) { h.say(`There is nothing more for ${displayName(data, c)} to remember.`); again(); return; }
          h.show(new MovePicker(h, c, moves, `What should ${displayName(data, c)} remember?`, (m, j) => teach(h, c, m, () => ask(j)), again, at));
        };
        ask();
      },
    });
  } else if (service === "catchUp") {
    const level = state.catchUpLevel(data);
    pickCreature(h, {
      prompt: `Who should catch up with the others? They can rise to Lv ${Math.max(1, level)}.`, onCancel: done,
      note: (i) => (party[i].level < level && !party[i].shadow ? { text: `Lv${party[i].level} \u2192 Lv${level}`, color: "#9ff0c8" } : { text: "Keeps up already", color: PAL.textDim }),
      onPick: (i, again) => {
        const c = party[i], r = catchUp(data, c, level, state.levelCap(data));
        if (!r.levelsGained) { h.say(`${displayName(data, c)} has nothing to catch up on.`); return; }
        h.say(`${displayName(data, c)} grew to Lv. ${c.level}!${r.learned.length ? ` It learned ${r.learned.map((m) => data.getMove(m).name).join(", ")}.` : ""}`);
        h.askMoves(c, r.offered, () => h.evolve(c.hp > 0 ? [c] : [], { kind: "levelUp", switches: state.d.switches }, () => again()));
      },
    });
  } else {
    pickCreature(h, {
      prompt: "Who should train? Points can be moved from one stat to another at any time.", onCancel: done,
      note: (i) => ({ text: `${STAT_KEYS.reduce((n, k) => n + party[i].evs[k], 0)} / ${EV_TOTAL_MAX} points`, color: "#9ff0c8" }),
      onPick: (i, again) => (party[i].shadow ? h.say("It won't let anybody near it.") : h.show(new TrainScreen(h, party[i], again))),
    });
  }
}

const CATEGORY = { physical: ["PHYSICAL", "#e8603a"], special: ["SPECIAL", "#5a7ae8"], status: ["STATUS", "#8a8aa0"] } as const;
/** What a move does, in a box of width w: category, power, accuracy, PP and its description. */
export function moveDetails(data: GameData, move: Id, x: number, y: number, w: number, lines = 4) {
  const m = data.getMove(move), [label, col] = CATEGORY[m.category];
  fillRound(x, y, 62, 14, 4, col); outlined(label, x + 31, y + 11, "#fff", 9, "center");
  text(`Power ${m.power || "\u2014"}`, x + 67, y + 11, PAL.ink, 10, "left", "bold");
  text(`Acc. ${m.accuracy ?? "\u2014"}`, x + 118, y + 11, PAL.ink, 10, "left", "bold");
  text(`PP ${m.pp}`, x + w, y + 11, PAL.ink, 10, "right", "bold");
  wrap(m.description || "No description.", w, 11).slice(0, lines).forEach((l, i) => text(l, x, y + 30 + i * 14, "#3a4458", 11));
}

/** The backdrop these screens share: the creature on the left, in the colour of its type. */
export function creatureSide(h: FieldHost, c: Creature) {
  const d = h.data, cx = g(), types = typesOf(d, c), col = typeColor(types[0] ?? "Normal");
  cx.fillStyle = vgrad(0, H, [[0, shade(col, -0.35)], [1, shade(col, -0.65)]]); cx.fillRect(0, 0, W, H);
  outlined(displayName(d, c), 14, 26, "#fff", 15);
  outlined(`Lv${c.level}`, 14, 44, PAL.accent, 12);
  cx.fillStyle = "rgba(255,255,255,0.15)"; cx.beginPath(); cx.ellipse(88, 196, 62, 12, 0, 0, Math.PI * 2); cx.fill();
  h.sprites.drawStanding(cx, c.speciesId, "front", 88, 196, 110, { gender: c.gender });
  types.forEach((t, i) => typeBadge(t, 22 + i * 56, 214, 50));
}

/** A list of moves a creature could learn, with what each does. */
export class MovePicker implements Screen {
  private cursor: number;
  constructor(private h: FieldHost, private c: Creature, private moves: Id[], private title: string, private onPick: (move: Id, at: number) => void, private onClose: () => void, at = 0) {
    this.cursor = Math.min(at, moves.length - 1);
  }
  key(k: string) {
    const n = this.moves.length;
    if (up(k)) this.cursor = (this.cursor - 1 + n) % n;
    if (down(k)) this.cursor = (this.cursor + 1) % n;
    if (left(k)) this.cursor = Math.max(0, this.cursor - 7);
    if (right(k)) this.cursor = Math.min(n - 1, this.cursor + 7);
    if (isBack(k)) this.onClose();
    else if (isOk(k)) this.onPick(this.moves[this.cursor], this.cursor);
  }
  draw() {
    const d = this.h.data, c = g(), x = 186, w = W - x - 10, rows = 7, n = this.moves.length, first = Math.max(0, Math.min(this.cursor - 3, n - rows));
    creatureSide(this.h, this.c);
    wrap("It knows:", 150, 10).forEach((l) => outlined(l, 14, 246, PAL.textDim, 10));
    this.c.moves.forEach((m, i) => outlined(d.getMove(m.id).name, 14, 260 + i * 13, "#fff", 10));
    fillRound(x - 8, 8, w + 8, H - 16, 10, "#fbf8ef");
    text(this.title, x + 4, 28, PAL.ink, 12, "left", "bold");
    this.moves.slice(first, first + rows).forEach((id, i) => {
      const m = d.getMove(id), at = first + i, y = 38 + i * 24, sel = at === this.cursor;
      pickHit(x, y, w - 8, 22, at, (j) => (this.cursor = j), () => this.key("z"));
      fillRound(x, y, w - 8, 22, 6, sel ? "#fff" : "rgba(44,58,79,0.06)");
      if (sel) { roundRect(x - 0.5, y - 0.5, w - 7, 23, 6); c.strokeStyle = PAL.frame; c.lineWidth = 1.5; c.stroke(); cursorArrow(x + 3, y + 11); }
      typeBadge(this.c.moveTypes?.[id] ?? m.type, x + 14, y + 5, 48);
      text(m.name, x + 70, y + 15, PAL.ink, 12, "left", sel ? "bold" : "normal");
      text(m.power ? String(m.power) : "\u2014", x + w - 18, y + 15, "#5a6478", 11, "right");
    });
    if (first > 0) text("\u25b2", x + w - 14, 30, "#a33", 9);
    if (first + rows < n) text("\u25bc", x + w - 14, 214, "#a33", 9);
    moveDetails(d, this.moves[this.cursor], x + 4, 218, w - 20);
    outlined("A: choose   X: back", 14, 314, PAL.textDim, 9);
  }
}

const STAT_NAME: Record<StatKey, string> = { hp: "HP", atk: "Attack", def: "Defense", spa: "Sp. Atk", spd: "Sp. Def", spe: "Speed" };
/** Effort values as a matter of choice: points go up and down in steps of four, more with a longer press. */
export class TrainScreen implements Screen {
  private cursor = 0;
  constructor(private h: FieldHost, private c: Creature, private onClose: () => void) {}
  private total() { return STAT_KEYS.reduce((n, k) => n + this.c.evs[k], 0); }
  private add(n: number) { const k = STAT_KEYS[this.cursor]; train(this.h.data, this.c, k, this.c.evs[k] + n); }
  key(k: string) {
    const n = STAT_KEYS.length + 1;
    if (up(k)) this.cursor = (this.cursor - 1 + n) % n;
    if (down(k)) this.cursor = (this.cursor + 1) % n;
    if (isBack(k)) { this.onClose(); return; }
    if (this.cursor === STAT_KEYS.length) { if (isOk(k)) for (const s of STAT_KEYS) train(this.h.data, this.c, s, 0); return; }
    if (left(k)) this.add(-4);
    if (right(k)) this.add(4);
    if (isOk(k)) this.add(this.c.evs[STAT_KEYS[this.cursor]] >= EV_STAT_MAX || this.total() > EV_TOTAL_MAX - 4 ? -EV_STAT_MAX : EV_STAT_MAX); // all of it, or none
  }
  draw() {
    const d = this.h.data, cr = this.c, c = g(), x = 190, w = W - x - 14, stats = calcStats(d, cr), nat = d.natures.get(cr.mintNature ?? cr.nature);
    creatureSide(this.h, cr);
    outlined(`${this.total()} / ${EV_TOTAL_MAX} points`, 14, 250, PAL.accent, 12);
    outlined("Every 4 points add 1 to the stat", 14, 266, PAL.textDim, 9); outlined("at Lv 100, less below.", 14, 277, PAL.textDim, 9);
    fillRound(x - 12, 8, w + 16, H - 16, 10, "#fbf8ef");
    text("Training", x, 28, PAL.ink, 13, "left", "bold");
    text("Points", x + 196, 28, "#5a6478", 10, "right"); text("Stat", x + w - 14, 28, "#5a6478", 10, "right");
    STAT_KEYS.forEach((k, i) => {
      const y = 38 + i * 35, sel = i === this.cursor, up1 = nat?.plus === k && nat.minus !== k, dn = nat?.minus === k && nat.plus !== k;
      pickHit(x - 4, y, w, 32, i, (j) => (this.cursor = j), () => {});
      fillRound(x - 4, y, w, 32, 7, sel ? "#fff" : "rgba(44,58,79,0.06)");
      if (sel) { roundRect(x - 4.5, y - 0.5, w + 1, 33, 7); c.strokeStyle = PAL.frame; c.lineWidth = 1.5; c.stroke(); cursorArrow(x, y + 11); }
      text(STAT_NAME[k] + (up1 ? " \u25b2" : dn ? " \u25bc" : ""), x + 12, y + 14, up1 ? "#c8382a" : dn ? "#2a5ac8" : PAL.ink, 12, "left", "bold");
      text(String(cr.evs[k]), x + 196, y + 14, PAL.ink, 12, "right", "bold");
      text(String(stats[k]), x + w - 14, y + 14, PAL.ink, 13, "right", "bold");
      fillRound(x + 12, y + 20, 184, 6, 3, "#d9d3c4");
      if (cr.evs[k]) fillRound(x + 12, y + 20, Math.max(4, (184 * cr.evs[k]) / EV_STAT_MAX), 6, 3, vgrad(y + 20, y + 26, [[0, "#6fd89a"], [1, "#2f9a5f"]]));
      if (sel) { hit(x + 12, y + 16, 92, 14, () => this.key("ArrowLeft")); hit(x + 104, y + 16, 92, 14, () => this.key("ArrowRight")); }
    });
    const y = 38 + 6 * 35, sel = this.cursor === 6;
    pickHit(x - 4, y, w, 22, 6, (j) => (this.cursor = j), () => this.key("z"));
    fillRound(x - 4, y, w, 22, 7, sel ? "#ffe3dd" : "rgba(44,58,79,0.06)");
    if (sel) cursorArrow(x, y + 11);
    text("Take all points back", x + 12, y + 15, PAL.ink, 12, "left", sel ? "bold" : "normal");
    text("\u25c0 \u25b6: 4 points   A: all or none   X: done", x, H - 14, "#5a6478", 10);
  }
}

/** One side of a team sheet: everyone on the left, whoever the cursor is on with ability, item and moves on the right. */
function drawTeam(h: FieldHost, team: Creature[], cursor: number, leads: number, picked: number | null, select: (i: number) => void, confirm: () => void) {
  const d = h.data, c = g();
  team.forEach((m, i) => {
    const y = 48 + i * 37, sel = i === cursor, col = typeColor(typesOf(d, m)[0] ?? "Normal");
    pickHit(8, y, 158, 34, i, select, confirm);
    fillRound(8, y, 158, 34, 8, vgrad(y, y + 34, [[0, shade(col, sel ? 0.1 : -0.25)], [1, shade(col, sel ? -0.2 : -0.5)]]));
    if (sel || picked === i) { roundRect(7, y - 1, 160, 36, 9); c.strokeStyle = picked === i ? "#ffb347" : "#fff"; c.lineWidth = 2; c.stroke(); }
    h.sprites.drawIcon(c, m.speciesId, 11, y + 1, 32, m.gender, m.hp <= 0 ? 0.45 : 1);
    outlined(displayName(d, m), 48, y + 15, "#fff", 11);
    outlined(`Lv${m.level}`, 48, y + 28, PAL.accent, 10);
    if (i < leads) { fillRound(128, y + 19, 32, 11, 4, "#d8584a"); outlined("LEAD", 144, y + 28, "#fff", 8, "center"); }
  });
  const m = team[cursor];
  if (!m) return;
  const sp = d.getSpecies(m.speciesId), x = 184, w = W - x - 10;
  panel(x - 8, 40, w + 10, H - 66);
  c.fillStyle = "rgba(44,58,79,0.10)"; c.beginPath(); c.ellipse(x + 48, 126, 40, 8, 0, 0, Math.PI * 2); c.fill();
  h.sprites.drawStanding(c, m.speciesId, "front", x + 48, 126, 72, { gender: m.gender });
  text(displayName(d, m), x + 100, 62, PAL.ink, 13, "left", "bold");
  genderMark(m.gender, x + w - 14, 62, 12);
  typesOf(d, m).forEach((t, i) => typeBadge(t, x + 100 + i * 52, 68, 48));
  const ab = d.abilities.get(m.ability), it = m.item ? d.items.get(m.item) : undefined;
  text("Ability", x + 100, 97, "#5a6478", 9, "left", "bold"); text(ab?.name ?? m.ability, x + 138, 97, PAL.ink, 11, "left", "bold");
  wrap(ab?.description ?? "", w - 112, 9).slice(0, 2).forEach((l, i) => text(l, x + 100, 108 + i * 10, "#5a6478", 9));
  text("Item", x + 100, 131, "#5a6478", 9, "left", "bold"); text(it?.name ?? "None", x + 138, 131, PAL.ink, 11, "left", "bold");
  if (it?.description) wrap(it.description, w - 12, 9).slice(0, 2).forEach((l, i) => text(l, x + 4, 146 + i * 10, "#5a6478", 9));
  const bases = STAT_KEYS.map((k) => `${{ hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" }[k]} ${sp.baseStats[k]}`).join("  ");
  text(bases, x + 4, 172, "#5a6478", 9, "left", "bold");
  m.moves.forEach((mv, i) => {
    const def = d.getMove(mv.id), y = 180 + i * 26;
    fillRound(x, y, w - 8, 23, 6, "rgba(44,58,79,0.07)");
    typeBadge(m.moveTypes?.[mv.id] ?? def.type, x + 5, y + 5, 46);
    text(def.name, x + 58, y + 15, PAL.ink, 11, "left", "bold");
    fillRound(x + 168, y + 7, 9, 9, 3, CATEGORY[def.category][1]);
    text(def.power ? `${def.power}` : "\u2014", x + 210, y + 15, "#5a6478", 10, "right"); text(def.accuracy ? `${def.accuracy}%` : "\u2014", x + w - 14, y + 15, "#5a6478", 10, "right");
  });
}

/**
 * A trainer's team as an open sheet. With `begin` it is what comes before a formal battle: the player's own team is on a second page, where
 * the order (and so who leads) can still be changed, and the battle starts from there.
 */
export class SheetScreen implements Screen {
  private page: "theirs" | "ours" = "theirs";
  private cursor = 0;
  private picked: number | null = null;
  constructor(private h: FieldHost, private t: TrainerDef, private team: Creature[], private onClose: () => void, private begin?: () => void, private note = "") {}
  private list() { return this.page === "theirs" ? this.team : this.h.state.d.party; }
  key(k: string) {
    const n = this.list().length + (this.begin && this.page === "ours" ? 1 : 0), ours = this.page === "ours";
    if (up(k)) this.cursor = (this.cursor - 1 + n) % n;
    if (down(k)) this.cursor = (this.cursor + 1) % n;
    if ((left(k) || right(k)) && this.begin) { this.page = ours ? "theirs" : "ours"; this.cursor = 0; this.picked = null; return; }
    if (isBack(k)) { if (this.picked !== null) this.picked = null; else if (!this.begin) this.onClose(); else if (ours) { this.page = "theirs"; this.cursor = 0; } return; }
    if (!isOk(k)) return;
    if (!ours) { if (this.begin) { this.page = "ours"; this.cursor = this.h.state.d.party.length; } return; }
    const p = this.h.state.d.party;
    if (this.cursor >= p.length) { if (p.some((c) => c.hp > 0)) this.begin?.(); return; }
    if (this.picked === null) { this.picked = this.cursor; return; }
    [p[this.picked], p[this.cursor]] = [p[this.cursor], p[this.picked]];
    this.picked = null;
  }
  draw() {
    const c = g(), t = this.t, ours = this.page === "ours", leads = t.format === "doubles" ? 2 : 1;
    c.fillStyle = vgrad(0, H, ours ? [[0, "#1d4a63"], [1, "#12293b"]] : [[0, "#5a2436"], [1, "#241220"]]); c.fillRect(0, 0, W, H);
    const name = t.class && !t.name.startsWith(t.class) ? `${t.class} ${t.name}` : t.name;
    outlined(ours ? "Your team" : name, 12, 22, "#fff", 14);
    outlined(`${t.format === "doubles" ? "DOUBLE" : "SINGLE"} BATTLE${t.formal ? ", FORMAL: NO BAG, NO SHIFT" : ""}`, 12, 36, PAL.accent, 9);
    if (this.note) outlined(this.note, W - 12, 36, "#9ff0c8", 9, "right");
    drawTeam(this.h, this.list(), Math.min(this.cursor, this.list().length - 1), this.begin ? leads : 0, this.picked, (i) => (this.cursor = i), () => this.key("z"));
    const p = this.h.state.d.party;
    if (this.begin && ours) {
      const sel = this.cursor >= p.length;
      pickHit(8, 272, 158, 24, p.length, (i) => (this.cursor = i), () => this.key("z"));
      fillRound(8, 272, 158, 24, 8, vgrad(272, 296, [[0, sel ? "#ff8a7a" : "#d8584a"], [1, sel ? "#d8584a" : "#9c3328"]]));
      if (sel) { roundRect(7, 271, 160, 26, 9); c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke(); }
      outlined("BEGIN", 87, 289, "#fff", 13, "center");
    }
    if (this.begin) hit(W - 130, 4, 124, 20, () => this.key("ArrowRight"));
    if (this.begin) outlined(ours ? "\u25c0 \u25b6 their team" : "\u25c0 \u25b6 your team", W - 12, 18, "#fff", 11, "right");
    outlined(!this.begin ? "\u25b2 \u25bc: look at each   X: close" : !ours ? "\u25b2 \u25bc: look at each   A: go on to your team" : this.picked === null ? "A: pick one up to change the order; the first " + (leads > 1 ? "two lead" : "leads") : "A: trade places here   X: put back",
      12, H - 6, PAL.textDim, 9);
  }
}
