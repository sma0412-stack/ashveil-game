/**
 * Records reference results for the world layer (game state, scripts, saves, evolution,
 * encounters, waystones) from the TypeScript engine, for the C++ core's conformance test.
 *
 *   npx tsx tools/export-conformance-world.mts
 *
 * Writes cpp/tests/conformance/world-cases.json.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { GameData } from "../src/core/data";
import { treat } from "../src/core/bag";
import { createCreature, displayName, gainEvs, STAT_KEYS, type Creature } from "../src/core/creature";
import { catchUp, learnMove, newAbility, rememberable, tabletFails, train } from "../src/core/training";
import { SeededRng } from "../src/core/rng";
import { GameState } from "../src/overworld/gameState";
import { Overworld } from "../src/overworld/overworld";
import { runScript } from "../src/overworld/script";
import { questStatus } from "../src/overworld/quests";
import { serializeSave } from "../src/overworld/save";
import { tryEvolve, type EvoTrigger } from "../src/core/evolution";
import type { ScriptCmd } from "../src/core/types";

const R = new SeededRng(Number(process.env.CONF_SEED ?? 4242));
const int = (lo: number, hi: number) => lo + Math.floor(R.next() * (hi - lo + 1));
const pick = <T,>(a: T[]): T => a[Math.floor(R.next() * a.length)];
const maybe = (p: number) => R.next() < p;
const stripUids = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === "uid" ? undefined : x)));

/** Every switch name a script or condition mentions, so random states exercise real branches. */
function switchNames(data: GameData): string[] {
  const out = new Set<string>();
  JSON.stringify(data.world, (k, v) => { if ((k === "switch" || k === "key" || k === "winSwitch") && typeof v === "string") out.add(v); return v; });
  JSON.stringify(data.progression, (k, v) => { if ((k === "switch" || k === "unlockSwitch") && typeof v === "string") out.add(v); return v; });
  JSON.stringify(data.quests, (k, v) => { if (k === "switch" && typeof v === "string") out.add(v); return v; });
  return [...out];
}

function randomState(data: GameData, seed: number, usable: string[]): GameState {
  const s = GameState.fresh(data, seed);
  for (const k of switchNames(data)) if (maybe(0.3)) s.setSwitch(k, maybe(0.8));
  const chapters = data.progression.chapters.map((c) => c.id);
  if (chapters.length && maybe(0.6)) s.d.chapter = pick(chapters);
  for (const f of data.progression.factions ?? []) if (maybe(0.5)) s.addRep(f.id, int(-120, 120));
  const mk = new SeededRng(seed ^ 0x2545f491);
  for (let i = int(0, 3); i > 0; i--) s.addCreature(createCreature(data, { speciesId: pick(usable), level: int(2, 60), rng: mk }));
  const line = (data.progression.waystones?.lineSpecies ?? []).map(String).filter((id) => data.species.has(id));
  if (line.length && maybe(0.4)) s.addCreature(createCreature(data, { speciesId: pick(line), level: 20, rng: mk }));
  for (const m of data.maps.values()) if (m.fastTravelNode && maybe(0.5)) s.unlockFastTravel(m.fastTravelNode.id);
  for (const id of [...data.items.keys()].slice(0, 6)) if (maybe(0.3)) s.addItem(id, int(1, 3));
  for (const it of data.items.values()) if (it.category === "key" && maybe(0.4)) s.addItem(it.id, 1);
  s.d.money = int(0, 5000);
  if (data.trainers.size && maybe(0.25)) s.d.partner = pick([...data.trainers.keys()]);
  return s;
}

const out: Record<string, unknown[]> = { scripts: [], evolutions: [], medicine: [], training: [], encounters: [], waystones: [], saves: [], states: [] };
for (const [ds, dir] of [["data", "data"], ["fixtures", "tests/fixtures/data"]] as const) {
  const data = await loadGameDataFromDir(join(process.cwd(), dir));
  const usable = [...data.species.values()].filter((s) => s.learnset.length > 0 && !s.stub).map((s) => s.id);

  // ---- scripts: every NPC and trigger script, run from several random states
  const scripts: { where: string; cmds: ScriptCmd[]; made?: boolean }[] = [];
  for (const m of data.maps.values()) {
    for (const n of m.npcs) scripts.push({ where: `${m.id}/npc/${n.id}`, cmds: n.script });
    for (const t of m.triggers ?? []) scripts.push({ where: `${m.id}/trigger/${t.id}`, cmds: t.script });
  }
  // battles with a second trainer on either side, and somebody who travels along: few scripts in the data have those
  const who = [...data.trainers.keys()], bosses = [...data.bosses.keys()];
  if (who.length) for (let i = 0; i < 12; i++) {
    const cmds: ScriptCmd[] = [];
    if (maybe(0.5)) cmds.push({ cmd: "partner", trainer: maybe(0.8) ? pick(who) : null });
    cmds.push({ cmd: "battle", trainer: pick(who), ...(maybe(0.5) ? { second: pick(who) } : {}), ...(maybe(0.4) ? { partner: maybe(0.6) ? pick(who) : null } : {}), ...(maybe(0.5) ? { winSwitch: "made" } : {}) });
    if (bosses.length) cmds.push({ cmd: "bossBattle", boss: pick(bosses), ...(maybe(0.5) ? { partner: maybe(0.7) ? pick(who) : null } : {}) });
    cmds.push({ cmd: "partner", trainer: null });
    if (maybe(0.5)) cmds.push({ cmd: "service", service: pick(["remember", "catchUp", "train"] as const), ...(maybe(0.5) ? { inherited: maybe(0.7) } : {}) });
    if (maybe(0.5)) cmds.push({ cmd: "sheet", trainer: pick(who) });
    if (maybe(0.5)) cmds.push({ cmd: "effect", effect: pick(["shake", "flash", "dark", "light"] as const) });
    if (maybe(0.7)) cmds.push({ cmd: "choice", text: "Which?", options: ["a", "b", "c"].map((label) => ({ label, ...(maybe(0.6) ? { if: { switch: "made", is: maybe(0.5) } } : {}), then: [{ cmd: "setSwitch", key: `chose-${label}`, value: true }] })) });
    scripts.push({ where: `made/script/${i}`, cmds, made: true });
  }
  // the story grows: a sample of its scripts is enough to compare the two runners
  while (scripts.length > 140) { const i = int(0, scripts.length - 1); if (!scripts[i].made) scripts.splice(i, 1); }
  for (const sc of scripts) {
    for (let rep = 0; rep < 3; rep++) {
      const seed = int(1, 2 ** 31 - 1);
      const state = randomState(data, seed, usable);
      if (maybe(0.5)) { const m = pick([...data.maps.values()]); state.d.position = { map: m.id, x: int(0, 9) + 0.5, y: int(0, 9) + 0.5, facing: "down" }; }
      const start = stripUids(state.d);
      const gen = runScript(sc.cmds, state, data);
      const trace: unknown[] = [];
      let input: unknown = undefined;
      for (let guard = 0; guard < 200; guard++) {
        const r = gen.next(input as never);
        if (r.done) { trace.push({ done: r.value }); break; }
        const req = r.value;
        input = req.kind === "choice" ? int(0, req.options.length) : req.kind === "battle" || req.kind === "bossBattle" ? maybe(0.7) : null;
        trace.push({ request: req, input });
      }
      out.scripts.push({ dataset: ds, where: sc.where, ...(sc.made ? { cmds: sc.cmds } : {}), start, trace, end: stripUids(state.d) });
    }
  }

  // ---- states: conditions, reputation, level caps, chapter changes
  for (let i = 0; i < 40; i++) {
    const seed = int(1, 2 ** 31 - 1);
    const state = randomState(data, seed, usable);
    const start = stripUids(state.d);
    const ops: unknown[] = [];
    for (let j = 0; j < 8; j++) {
      const f = data.progression.factions ?? [];
      const r = R.next();
      if (r < 0.4 && f.length) { const op = { op: "addRep", faction: pick(f).id, value: int(-60, 60) }; state.addRep(op.faction, op.value); ops.push(op); }
      else if (r < 0.6) { const op = { op: "setChapter", chapter: int(0, 18) }; ops.push({ ...op, result: state.setChapter(data, op.chapter) }); }
      else if (r < 0.63) ops.push({ op: "payLoss", result: state.payLoss(data) });
      else if (r < 0.7) { const op = { op: "removeItem", item: pick([...data.items.keys()]), qty: int(1, 2) }; ops.push({ ...op, result: state.removeItem(op.item, op.qty) }); }
      else if (r < 0.8) {
        // shops: what is in stock, then a purchase or a sale (either may be refused)
        const shops = Object.keys(data.progression.shops ?? {});
        if (shops.length) {
          const shop = pick(shops), stock = state.shopStock(data, shop);
          const item = maybe(0.7) && stock.length ? pick(stock) : pick([...data.items.keys()]), qty = int(1, 4);
          if (maybe(0.5)) ops.push({ op: "buy", shop, stock, item, qty, result: state.buy(data, item, qty) });
          else ops.push({ op: "sell", shop, stock, item, qty, result: state.sell(data, item, qty) });
        }
      }
      else { const op = { op: "addVar", key: pick(["a", "b", "steps"]), value: int(-5, 5) }; state.addVar(op.key, op.value); ops.push(op); }
    }
    const checks: unknown[] = [];
    const conds: unknown[] = [];
    JSON.stringify([data.world, data.progression], (k, v) => { if ((k === "cond" || k === "requires" || k === "visibleIf" || k === "blockedIf") && v) conds.push(v); return v; });
    while (conds.length > 60) conds.splice(int(0, conds.length - 1), 1);
    for (const f of data.progression.factions ?? []) {
      conds.push({ rep: f.id, op: ">=", value: 10 });
      for (const t of f.tiers) conds.push({ repTier: f.id, atLeast: t.id });
    }
    conds.push({ chapter: ">=", value: 3 }, { var: "steps", op: "<", value: 1 }, { any: [{ switch: "x" }, { switch: "y", is: false }] });
    for (const c of conds) checks.push({ cond: c, result: state.check(c as never) });
    const tiers = (data.progression.factions ?? []).map((f) => ({ faction: f.id, tier: state.repTier(f.id)?.id ?? null }));
    const quests = data.quests.map((q) => { const st = questStatus(q, state); return { id: q.id, state: st.state, next: st.next, done: st.done }; });
    out.states.push({ dataset: ds, start, ops, checks, levelCap: state.levelCap(data), catchUpLevel: state.catchUpLevel(data), battleRules: state.battleRules(data), tiers, quests, end: stripUids(state.d) });
  }

  // ---- medicine used outside battle, half of it on a creature that is hurt, ill or low on PP
  const medicine = [...data.items.values()].filter((it) => it.heal || it.inBattle?.calms).map((it) => it.id);
  for (let i = 0; i < 120 && medicine.length; i++) {
    const c = createCreature(data, { speciesId: pick(usable), level: int(1, 100), rng: new SeededRng(int(1, 2 ** 31 - 1)) });
    if (maybe(0.7)) c.hp = Math.floor(c.hp * R.next());
    if (maybe(0.5) && c.hp > 0) c.status = pick(["brn", "par", "psn", "tox", "slp", "frz"] as const);
    if (c.status === "slp") c.sleepTurns = int(1, 3);
    if (maybe(0.5)) for (const m of c.moves) m.pp = int(0, m.maxPp);
    if (maybe(0.1)) { c.shadow = true; c.hyper = maybe(0.5); }
    if (maybe(0.6)) c.friendship = int(0, 255);
    if (maybe(0.3)) c.ball = pick([...data.items.values()].filter((it) => it.capture)).id;
    const before = stripUids(c), item = pick(medicine), move = int(0, 3);
    out.medicine.push({ dataset: ds, creature: before, item, move, name: displayName(data, c), lines: treat(data, item, c, displayName(data, c), move), after: stripUids(c) });
  }

  // ---- preparing between battles: a few things in a row with the same creature
  const allMoves = [...data.moves.keys()];
  for (let i = 0; i < 150; i++) {
    const id = pick(usable), c = createCreature(data, { speciesId: id, level: int(1, 80), rng: new SeededRng(int(1, 2 ** 31 - 1)) });
    if (maybe(0.3)) c.moves = c.moves.slice(0, int(1, 3));
    if (maybe(0.5)) gainEvs(data, c, Object.fromEntries(STAT_KEYS.map((k) => [k, maybe(0.5) ? int(0, 200) : 0])));
    if (maybe(0.2)) c.hp = 0; else if (maybe(0.4)) c.hp = int(1, c.hp);
    if (maybe(0.07)) c.shadow = true;
    if (maybe(0.2)) c.ability = data.getSpecies(id).hiddenAbility ?? c.ability;
    const before = stripUids(c), ops: unknown[] = [];
    for (let j = int(2, 6); j > 0; j--) {
      const r = R.next(), able = [...data.teachableMoves(id).map((t) => t.move), ...data.getSpecies(id).learnset.map((l) => l.move)].filter((m) => data.moves.has(m));
      const move = able.length && maybe(0.8) ? pick(able) : pick(allMoves);
      if (r < 0.2) { const inherited = maybe(0.5); ops.push({ op: "remember", inherited, result: rememberable(data, c, inherited) }); }
      else if (r < 0.4) ops.push({ op: "tablet", move, result: tabletFails(data, c, move) });
      else if (r < 0.6) { const forget = int(-1, 4); ops.push({ op: "learn", move, forget, result: learnMove(data, c, move, forget) }); }
      else if (r < 0.7) { const level = int(1, 90), cap = int(5, 90); ops.push({ op: "catchUp", level, cap, result: catchUp(data, c, level, cap) }); }
      else if (r < 0.9) { const stat = int(0, 5), value = int(-10, 300); ops.push({ op: "train", stat, value, result: train(data, c, STAT_KEYS[stat], value) }); }
      else {
        const item = { changesAbility: pick(["other", "hidden"]) }, result = newAbility(data, c, item as never);
        if (result) c.ability = result;
        ops.push({ op: "ability", item, result });
      }
    }
    out.training.push({ dataset: ds, creature: before, ops, after: stripUids(c) });
  }

  // ---- evolutions
  const evolvers = usable.filter((id) => data.getSpecies(id).evolutions.length);
  const evoItems = [...new Set(evolvers.flatMap((id) => data.getSpecies(id).evolutions.map((e) => e.item).filter(Boolean) as string[]))];
  const stoppers = [...data.items.values()].filter((it) => it.blocksEvolution).map((it) => it.id);
  const choosy = evolvers.filter((id) => data.getSpecies(id).evolutions.some((e) => e.natures || e.gender || e.knows));
  for (let i = 0; i < 120 && evolvers.length; i++) {
    const seed = int(1, 2 ** 31 - 1);
    const id = pick(choosy.length && maybe(0.4) ? choosy : evolvers);
    const sp = data.getSpecies(id);
    // half of them are just what one of the evolutions asks for
    const evo = maybe(0.5) ? pick(sp.evolutions) : undefined;
    const c = createCreature(data, { speciesId: id, level: int(evo?.level ?? 1, 70), rng: new SeededRng(seed), ability: maybe(0.3) && sp.hiddenAbility ? sp.hiddenAbility : undefined });
    c.friendship = int(evo?.happiness ?? 0, 255);
    if (evo?.natures) c.nature = pick(evo.natures);
    if (evo?.gender) c.gender = evo.gender;
    if (evo?.knows) c.moves[0] = { ...c.moves[0], id: evo.knows };
    if (stoppers.length && maybe(0.3)) c.item = pick(stoppers);
    if (maybe(0.4)) c.hp = Math.max(1, c.hp - int(0, c.hp));
    if (maybe(0.05)) c.shadow = true;
    const before = stripUids(c);
    const trigger: EvoTrigger = evo?.item ? { kind: "item", item: evo.item } : evo || maybe(0.6) || !evoItems.length
      ? { kind: "levelUp", switches: Object.fromEntries(switchNames(data).filter(() => maybe(0.3)).map((k) => [k, true])) }
      : { kind: "item", item: pick(evoItems) };
    const result = tryEvolve(data, c, trigger);
    out.evolutions.push({ dataset: ds, creature: before, trigger, result, after: stripUids(c) });
  }

  // ---- encounters
  for (const m of data.maps.values()) {
    if (!m.encounters) continue;
    for (let i = 0; i < 25; i++) {
      const seed = int(1, 2 ** 31 - 1);
      const state = randomState(data, int(1, 2 ** 31 - 1), usable);
      if (maybe(0.1)) state.d.party.forEach((p) => (p.hp = 0));
      state.d.position = { map: m.id, x: 1.5, y: 1.5, facing: "down" };
      const ow = new Overworld(data, state, new SeededRng(seed));
      const party = stripUids(state.d.party);
      const sure = maybe(0.3), rolls = Array.from({ length: 6 }, () => { const w = sure ? ow.pickWild() : ow.rollEncounter(); return w ? stripUids(w) : null; });
      out.encounters.push({ dataset: ds, map: m.id, seed, party, sure, rolls });
    }
  }

  // ---- waystones / fast travel
  for (let i = 0; i < 40; i++) {
    const state = randomState(data, int(1, 2 ** 31 - 1), usable);
    const ow = new Overworld(data, state, new SeededRng(1));
    const start = stripUids(state.d);
    const targets = ow.fastTravelTargets();
    const nodes = [...data.maps.values()].map((m) => m.fastTravelNode?.id).filter(Boolean) as string[];
    const uses = nodes.filter(() => maybe(0.4)).map((n) => ({ node: n, result: ow.useWaystone(n) }));
    out.waystones.push({ dataset: ds, start, targets, uses, end: stripUids(state.d) });
  }

  // ---- saves: TypeScript-written saves the C++ core must read
  for (let i = 0; i < 10; i++) {
    const state = randomState(data, int(1, 2 ** 31 - 1), usable);
    if (i === 0) state.d.party[0] && (state.d.party[0].nickname = "Ëmber “Spark” 火");
    out.saves.push({ dataset: ds, text: serializeSave(state), state: JSON.parse(JSON.stringify(state.d)) });
  }
}
// a version 1 save (tile position) to check the migration
{
  const v1 = { version: 1, switches: {}, variables: {}, reputation: {}, fastTravel: [], chapter: 1, puzzles: {}, party: [], box: [], bag: {}, money: 5, position: { map: "m", x: 3, y: 4, facing: "up" }, playTimeSec: 0, rngSeed: 9 };
  const payload = JSON.stringify(v1);
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) { h ^= payload.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  out.saves.push({ dataset: "none", text: JSON.stringify({ format: "tamer-save", version: 1, savedAt: "2026-01-01T00:00:00.000Z", checksum: (h >>> 0).toString(16).padStart(8, "0"), payload }), state: { ...v1, version: 2, position: { map: "m", x: 3.5, y: 4.5, facing: "up" } } });
}
const dirOut = join(process.cwd(), "cpp", "tests", "conformance");
mkdirSync(dirOut, { recursive: true });
writeFileSync(join(dirOut, "world-cases.json"), JSON.stringify(out));
console.log(Object.entries(out).map(([k, v]) => `${k} ${v.length}`).join(", "));
