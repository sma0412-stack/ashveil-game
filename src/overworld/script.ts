import type { GameData } from "../core/data";
import type { Id, ScriptCmd } from "../core/types";
import { createCreature, displayName, healCreature } from "../core/creature";
import { SeededRng } from "../core/rng";
import type { GameState } from "./gameState";

/** What a script needs from the UI. The runner pauses on each of these. */
export type ScriptRequest =
  | { kind: "say"; text: string; speaker?: string }
  | { kind: "choice"; text: string; options: string[] }
  /** secondId: a trainer who fights beside the first; partnerId: one who fights beside the player. Either makes it a double battle. */
  | { kind: "battle"; trainerId: Id; secondId?: Id; partnerId?: Id }
  | { kind: "bossBattle"; bossId: Id; partnerId?: Id }
  | { kind: "warp"; map: Id; x: number; y: number }
  | { kind: "shop"; shopId: Id }
  | { kind: "service"; service: "remember" | "catchUp" | "train"; inherited: boolean }
  | { kind: "sheet"; trainerId: Id }
  | { kind: "effect"; effect: "shake" | "flash" | "dark" | "light" };

/**
 * Runs NPC event scripts as a generator so the UI (or a test) can drive it step by step:
 *   say    -> resume with undefined
 *   choice -> resume with the chosen option index
 *   battle, bossBattle -> resume with true (won) / false (lost). A loss aborts the script.
 */
export function* runScript(cmds: ScriptCmd[], state: GameState, data: GameData): Generator<ScriptRequest, "done" | "aborted", any> {
  state.bind(data);
  for (const c of cmds) {
    switch (c.cmd) {
      case "say": yield { kind: "say", text: c.text, speaker: c.speaker }; break;
      case "choice": {
        const open = c.options.filter((o) => !o.if || state.check(o.if));
        const idx: number = yield { kind: "choice", text: c.text, options: open.map((o) => o.label) };
        const opt = open[idx];
        if (opt) { const r = yield* runScript(opt.then, state, data); if (r === "aborted") return r; }
        break;
      }
      case "setSwitch": state.setSwitch(c.key, c.value); break;
      case "setVar": state.setVar(c.key, c.value); break;
      case "addVar": state.addVar(c.key, c.value); break;
      case "addRep": state.addRep(c.faction, c.value); break;
      case "unlockFastTravel": state.unlockFastTravel(c.node); break;
      case "setChapter": state.setChapter(data, c.chapter); break;
      case "giveItem": {
        const qty = c.qty ?? 1, name = data.getItem(c.item).name;
        state.addItem(c.item, qty);
        yield { kind: "say", text: qty > 1 ? `Got ${name} x${qty}!` : `Got ${name}!` };
        break;
      }
      case "giveCreature": {
        const rng = new SeededRng(state.d.rngSeed + state.d.party.length + state.d.box.length);
        const made = createCreature(data, { speciesId: String(c.speciesId), level: c.level, rng, item: c.item ?? null, nickname: c.nickname, moves: c.moves }), boxed = state.d.party.length >= 6;
        state.addCreature(made);
        yield { kind: "say", text: `${displayName(data, made)} ${boxed ? "was sent to the box." : "joined your team!"}` };
        break;
      }
      case "heal": {
        state.d.party.forEach((p) => healCreature(data, p));
        const { map, x, y } = state.d.position;
        state.d.respawn = { map, x, y };
        break;
      }
      case "puzzle": state.setPuzzle(c.key, c.state); break;
      case "warp": yield { kind: "warp", map: c.map, x: c.x, y: c.y }; break;
      case "shop": yield { kind: "shop", shopId: c.shop }; break;
      case "service": yield { kind: "service", service: c.service, inherited: !!c.inherited }; break;
      case "effect": yield { kind: "effect", effect: c.effect }; break;
      case "sheet": yield { kind: "sheet", trainerId: c.trainer }; break;
      case "partner": state.d.partner = c.trainer ?? undefined; break;
      case "battle": {
        // whoever travels along joins in, unless there is just one creature to fight
        const along = c.second || data.getTrainer(c.trainer).party.length > 1 ? state.d.partner : undefined;
        const won: boolean = yield { kind: "battle", trainerId: c.trainer, secondId: c.second, partnerId: c.partner === null ? undefined : c.partner ?? along };
        if (!won) return "aborted";
        if (c.winSwitch) state.setSwitch(c.winSwitch, true);
        break;
      }
      case "bossBattle": {
        const won: boolean = yield { kind: "bossBattle", bossId: String(c.boss), partnerId: c.partner ?? undefined };
        if (!won) return "aborted";
        if (c.winSwitch) state.setSwitch(c.winSwitch, true);
        break;
      }
      case "if": {
        const branch = state.check(c.cond) ? c.then : c.else ?? [];
        const r = yield* runScript(branch, state, data);
        if (r === "aborted") return r;
        break;
      }
    }
  }
  return "done";
}
