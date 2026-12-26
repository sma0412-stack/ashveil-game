import { NO_EFFECT, treat } from "../core/bag";
import { type Creature, displayName, expForLevel, gainExp } from "../core/creature";
import { findEvolution } from "../core/evolution";
import { newAbility, tabletFails } from "../core/training";
import type { Id, ItemDef } from "../core/types";
import { cursorArrow, darkPanel, fillRound, g, H, outlined, PAL, panel, ppText, text, typeBadge, vgrad, W, wrap } from "./gfx";
import type { Screen } from "./party";
import { ListScreen } from "./party";
import { hit, pickHit } from "./pointer";
import { down, type FieldHost, isBack, isOk, left, moveDetails, pickCreature, right, teach, up } from "./prepare";

export const canBeHeld = (it: ItemDef | undefined): boolean => !!it && !!(it.held || it.megaStone || it.zCrystal || it.category === "held");
const usable = (it: ItemDef) => !!(it.heal || it.levelUp || it.mint || it.changesAbility || it.inBattle?.calms || it.category === "evolution");

/** The first pocket that takes an item is the one it is kept in. */
const POCKETS: { name: string; holds: (it: ItemDef) => boolean }[] = [
  { name: "Medicine", holds: (it) => usable(it) && it.category !== "evolution" && it.category !== "held" },
  { name: "Orbs", holds: (it) => !!it.capture },
  { name: "To hold", holds: canBeHeld },
  { name: "Tablets", holds: (it) => !!it.teaches },
  { name: "Key items", holds: (it) => it.category === "key" },
  { name: "Other", holds: () => true },
];
const LIST = { x: 8, y: 44, w: 232, rows: 11, h: 20 };

/** The bag outside battle: a pocket for each kind of item, what the item does beside the list, and what can be done with it. */
export class BagScreen implements Screen {
  private static last = { pocket: 0, cursor: 0 }; // it opens where it was closed
  private pocket = BagScreen.last.pocket;
  private cursor = BagScreen.last.cursor;
  constructor(private h: FieldHost, private onClose: () => void) {}
  private items(): Id[] {
    const { data, state } = this.h;
    return Object.keys(state.d.bag).filter((id) => { const it = data.items.get(id); return !!it && state.d.bag[id] > 0 && POCKETS.findIndex((p) => p.holds(it)) === this.pocket; })
      .sort((a, b) => (this.pocket === 3 ? data.getItem(a).name.localeCompare(data.getItem(b).name) : 0));
  }
  private turn(to: number) { this.pocket = (to + POCKETS.length) % POCKETS.length; this.cursor = 0; }
  key(k: string) {
    const items = this.items(), n = items.length;
    this.cursor = Math.min(this.cursor, Math.max(0, n - 1));
    if (left(k)) this.turn(this.pocket - 1);
    if (right(k)) this.turn(this.pocket + 1);
    if (up(k) && n) this.cursor = (this.cursor - 1 + n) % n;
    if (down(k) && n) this.cursor = (this.cursor + 1) % n;
    BagScreen.last = { pocket: this.pocket, cursor: this.cursor };
    if (isBack(k)) this.onClose();
    else if (isOk(k) && n) this.choose(this.h.data.getItem(items[this.cursor]));
  }
  private choose(it: ItemDef) {
    const h = this.h, back = () => h.show(this);
    const use = usable(it) ? { label: `Use ${it.name}`, run: () => useItem(h, it, back) } : undefined, give = canBeHeld(it) ? { label: `Give ${it.name}`, run: () => giveItem(h, it, back) } : undefined;
    if (it.teaches) useTablet(h, it, back);
    else if (use && give) h.show(new ListScreen("What to do?", [{ ...use, detail: it.description }, { ...give, detail: it.description }], back, () => this.draw()));
    else if (use || give) (use ?? give)!.run();
    else h.say(it.capture || it.inBattle ? "That is for battles." : "Nothing to do with it here.");
  }
  draw() {
    const c = g(), { data, state } = this.h, items = this.items(), n = items.length;
    this.cursor = Math.min(this.cursor, Math.max(0, n - 1));
    c.fillStyle = vgrad(0, H, [[0, "#6a4a2c"], [1, "#2c1d12"]]); c.fillRect(0, 0, W, H);
    POCKETS.forEach((p, i) => {
      const x = 8 + i * 78, sel = i === this.pocket;
      hit(x, 8, 74, 24, () => this.turn(i));
      fillRound(x, sel ? 6 : 9, 74, sel ? 30 : 24, 7, sel ? "#fff6dc" : "rgba(255,255,255,0.16)");
      text(p.name, x + 37, sel ? 26 : 25, sel ? PAL.ink : "#f0e4d2", 11, "center", "bold");
    });
    panel(LIST.x, LIST.y - 10, LIST.w, LIST.rows * LIST.h + 18);
    const first = Math.max(0, Math.min(this.cursor - 5, n - LIST.rows));
    if (!n) text("Nothing in here.", LIST.x + 22, LIST.y + 18, "#5a6478", 12);
    items.slice(first, first + LIST.rows).forEach((id, i) => {
      const it = data.getItem(id), at = first + i, y = LIST.y + i * LIST.h, sel = at === this.cursor;
      pickHit(LIST.x + 6, y, LIST.w - 12, LIST.h, at, (j) => (this.cursor = j), () => this.key("z"));
      if (sel) { fillRound(LIST.x + 7, y, LIST.w - 14, LIST.h - 1, 5, "rgba(255,207,74,0.40)"); cursorArrow(LIST.x + 12, y + 10); }
      text(it.name, LIST.x + 24, y + 14, PAL.ink, 12, "left", sel ? "bold" : "normal");
      if (!it.teaches && it.category !== "key") text(`x${state.d.bag[id]}`, LIST.x + LIST.w - 16, y + 14, PAL.ink, 11, "right");
    });
    if (first > 0) text("\u25b2", LIST.x + LIST.w - 14, LIST.y - 1, "#a33", 9);
    if (first + LIST.rows < n) text("\u25bc", LIST.x + LIST.w - 14, LIST.y + LIST.rows * LIST.h + 4, "#a33", 9);
    const it = n ? data.getItem(items[this.cursor]) : undefined, x = 254, w = W - x - 8;
    panel(x - 6, 34, w + 6, 238);
    if (it) {
      text(it.name, x + 8, 58, PAL.ink, 14, "left", "bold");
      if (it.teaches) {
        const m = data.getMove(it.teaches);
        typeBadge(m.type, x + 8, 68, 54);
        moveDetails(data, it.teaches, x + 8, 92, w - 22, 6);
        const able = state.d.party.filter((p) => !tabletFails(data, p, it.teaches!)).map((p) => displayName(data, p));
        text("Can learn it:", x + 8, 226, "#5a6478", 10, "left", "bold");
        wrap(able.length ? able.join(", ") : "nobody in the party", w - 22, 11).slice(0, 2).forEach((l, i) => text(l, x + 8, 241 + i * 13, PAL.ink, 11));
      } else {
        wrap(it.description ?? "", w - 22, 12).slice(0, 9).forEach((l, i) => text(l, x + 8, 80 + i * 16, "#3a4458", 12));
        const holders = state.d.party.filter((p) => p.item === it.id).map((p) => displayName(data, p));
        if (holders.length) wrap(`Held by ${holders.join(", ")}.`, w - 22, 11).forEach((l, i) => text(l, x + 8, 240 + i * 13, "#5a6478", 11));
      }
    }
    darkPanel(6, 278, W - 12, 36);
    outlined(`Money ${state.d.money}`, 20, 301, PAL.accent, 12);
    outlined("\u25c0 \u25b6 pocket   A: use or give   X: close", W - 20, 301, PAL.textDim, 10, "right");
  }
}

const GOOD = "#9ff0c8";
const back2 = (h: FieldHost, it: ItemDef, again: () => void, back: () => void) => ((h.state.d.bag[it.id] ?? 0) > 0 ? again() : back()); // another one, while there are any
/** Something from the bag for one of the party. back: where to go afterwards. */
export function useItem(h: FieldHost, it: ItemDef, back: () => void) {
  const { data, state } = h, party = state.d.party, who = (c: Creature) => displayName(data, c);
  const evo = { kind: "item", item: it.id } as const;
  pickCreature(h, {
    prompt: `Use ${it.name} on which creature?`, onCancel: back,
    note: (i) => {
      const c = party[i];
      if (it.category === "evolution") return findEvolution(data, c, evo) ? { text: "ABLE!", color: GOOD } : { text: "NOT ABLE", color: PAL.textDim };
      if (it.changesAbility) { const a = newAbility(data, c, it); return a ? { text: `\u2192 ${data.abilities.get(a)?.name ?? a}`, color: GOOD } : { text: "No effect", color: PAL.textDim }; }
      if (it.mint) return { text: `${data.getNature(c.mintNature ?? c.nature).name} nature`, color: GOOD };
      return undefined;
    },
    onPick: (i, again) => {
      const c = party[i], done = () => back2(h, it, again, back);
      if (it.levelUp) {
        const cap = Math.min(100, state.levelCap(data)), wasFainted = c.hp <= 0, r = gainExp(data, c, expForLevel(Math.min(cap, c.level + it.levelUp)) - c.exp, cap);
        if (wasFainted) c.hp = 0; // levelling up does not revive it
        if (r.levelsGained <= 0) { h.say(NO_EFFECT); return; }
        state.removeItem(it.id);
        h.say(`${who(c)} grew to Lv. ${c.level}!${r.learned.length ? ` Learned ${r.learned.map((m) => data.getMove(m).name).join(", ")}.` : ""}`);
        h.askMoves(c, r.offered, () => h.evolve([c], { kind: "levelUp", switches: state.d.switches }, done));
      } else if (it.mint) {
        if ((c.mintNature ?? c.nature) === it.mint.nature) { h.say(NO_EFFECT); return; }
        // smelling the mint: its own nature stays, the stats grow as the mint's nature
        c.mintNature = it.mint.nature === c.nature ? undefined : it.mint.nature;
        state.removeItem(it.id);
        h.say(`${who(c)}'s stats may grow differently now that it has smelled the ${it.name}!`);
        done();
      } else if (it.changesAbility) {
        const a = newAbility(data, c, it);
        if (!a) { h.say(NO_EFFECT); return; }
        c.ability = a;
        state.removeItem(it.id);
        h.say(`${who(c)}'s ability became ${data.abilities.get(a)?.name ?? a}!`);
        done();
      } else if (it.category === "evolution") {
        if (!findEvolution(data, c, evo)) { h.say(NO_EFFECT); return; }
        h.evolve([c], evo, (n) => { if (n) state.removeItem(it.id); done(); });
      } else {
        const treated = (move?: number) => {
          const lines = treat(data, it.id, c, who(c), move);
          if (!lines) { h.say(NO_EFFECT); return; }
          if (!it.reusable) state.removeItem(it.id);
          lines.forEach(h.say);
          done();
        };
        // an Ether is for one move only
        if (it.heal?.pp && !it.heal.everyMove)
          h.show(new ListScreen("Restore the PP of which move?", c.moves.map((mv, j) => ({ label: `${data.getMove(mv.id).name}  ${ppText({ ...mv, unlimited: data.getMove(mv.id).unlimited })}`, run: () => treated(j) })), again));
        else treated();
      }
    },
  });
}

/** Gives something to hold, in exchange for what is held already. */
export function giveItem(h: FieldHost, it: ItemDef, back: () => void) {
  const { data, state } = h, party = state.d.party;
  pickCreature(h, {
    prompt: `Give ${it.name} to which creature?`, onCancel: back,
    note: (i) => { const held = party[i].item; return held ? { text: `Holds ${data.items.get(held)?.name ?? held}`, color: "#ffd98a" } : { text: "Holds nothing", color: PAL.textDim }; },
    onPick: (i, again) => {
      const c = party[i], old = c.item;
      if (old === it.id) { h.say(`${displayName(data, c)} is already holding one.`); return; }
      state.removeItem(it.id);
      if (old) state.addItem(old);
      c.item = it.id;
      h.say(old ? `Swapped ${data.items.get(old)?.name ?? old} for ${it.name}.` : `${displayName(data, c)} was given ${it.name} to hold.`);
      back2(h, it, again, back);
    },
  });
}

/** A tablet can be read again and again. */
function useTablet(h: FieldHost, it: ItemDef, back: () => void) {
  const { data, state } = h, party = state.d.party, move = it.teaches!, knows = (c: Creature) => c.moves.some((m) => m.id === move);
  pickCreature(h, {
    prompt: `Who should learn ${data.getMove(move).name}?`, onCancel: back,
    note: (i) => (knows(party[i]) ? { text: "KNOWS IT", color: "#ffd98a" } : tabletFails(data, party[i], move) ? { text: "NOT ABLE", color: PAL.textDim } : { text: "ABLE!", color: GOOD }),
    onPick: (i, again) => { const why = tabletFails(data, party[i], move); if (why) h.say(why); else teach(h, party[i], move, again); },
  });
}
