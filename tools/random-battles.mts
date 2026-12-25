/**
 * Random test battles with the real game data, written out as readable replays.
 *
 *   npx tsx tools/random-battles.mts [count] [outDir] [seed]
 *
 * Each side gets six random species at level 100. Every creature has a random nature, a random ability
 * from its own ability list (hidden ability included), random EVs (510 in total, at most 252 in one stat,
 * in steps of 4), 31 in every IV, a random held item with a battle effect (no two on one team, and a species item
 * only on its own species; no Mega Stones or Z-Crystals), and four different moves picked at random from what its
 * species can legally know (level-up moves by its level, TM/HM, egg and tutor moves), with at least one
 * damaging move. The team listing says how each move is learned. Half the
 * battles start on a random field from data/field_effects.json. Both sides use the strongest AI. Mega, boss and
 * other battle-only forms are left out. Side A's fainted creatures are replaced by the next one in its party.
 */
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { GameData } from "../src/core/data";
import { Battle } from "../src/battle/battle";
import { chooseActions } from "../src/battle/ai";
import { createCreature, calcStats, type Creature } from "../src/core/creature";
import { SeededRng } from "../src/core/rng";

const COUNT = Number(process.argv[2] ?? 5);
const OUT = process.argv[3] ?? "replays";
const SEED = Number(process.argv[4] ?? Date.now() % 1_000_000);
const MAX_TURNS = 150;
const STATS = ["hp", "atk", "def", "spa", "spd", "spe"] as const;
const STAT_LABEL: Record<string, string> = { hp: "HP", atk: "Atk", def: "Def", spa: "SpA", spd: "SpD", spe: "Spe" };

const R = new SeededRng(SEED);
const int = (lo: number, hi: number) => lo + Math.floor(R.next() * (hi - lo + 1));
const pick = <T,>(a: T[]): T => a[Math.floor(R.next() * a.length)];
const shuffle = <T,>(a: T[]): T[] => { const c = [...a]; for (let i = c.length - 1; i > 0; i--) { const j = int(0, i); [c[i], c[j]] = [c[j], c[i]]; } return c; };

/** 510 EVs in steps of 4, at most 252 per stat. */
function randomEvs(): Record<string, number> {
  const evs: Record<string, number> = Object.fromEntries(STATS.map((s) => [s, 0]));
  let left = 508; // 127 steps of 4; the last 2 points can't change a stat
  while (left >= 4) {
    const open = STATS.filter((s) => evs[s] + 4 <= 252);
    const s = pick(open);
    evs[s] += 4;
    left -= 4;
  }
  return evs;
}

/** Four different moves the species can legally know at `level`, at least one of them damaging. */
function randomMoves(data: GameData, speciesId: string, level: number): string[] | null {
  const legal = data.legalMoves(speciesId, level);
  const damaging = legal.filter((id) => data.getMove(id).category !== "status");
  if (!damaging.length) return null;
  const first = pick(damaging);
  const rest = shuffle(legal.filter((id) => id !== first)).slice(0, 3);
  return [first, ...rest];
}

/** Held items with a battle effect that this species can use (species items and Crests only on their own species). */
function itemsFor(data: GameData, speciesId: string): string[] {
  const sp = data.getSpecies(speciesId);
  return heldPool.filter((id) => {
    const it = data.items.get(id)!, only = it.crest ? it.crest.flatMap((e) => e.species) : it.held!.species;
    if (it.crest) return only!.includes(sp.id);
    return !only || only.some((x) => x === sp.id || x === sp.baseSpecies || (sp.baseDexId != null && x === String(sp.baseDexId)));
  });
}

function randomMon(data: GameData, pool: string[], level: number, taken: Set<string>): Creature {
  for (;;) {
    const speciesId = pick(pool);
    const moves = randomMoves(data, speciesId, level);
    if (!moves) continue;
    const sp = data.getSpecies(speciesId);
    const abilities = [...new Set([...sp.abilities, ...(sp.hiddenAbility ? [sp.hiddenAbility] : [])])].filter((a) => data.abilities.has(a));
    const items = itemsFor(data, speciesId).filter((id) => !taken.has(id));
    // a species with a Crest of its own wears it half of the time
    const crest = items.find((id) => data.items.get(id)!.crest);
    // and now and then one brings the crystal for one of its moves
    const crystals = [...data.items.values()].filter((i) => i.zCrystal && !taken.has(i.id) && (i.zCrystal.moves
      || (i.zCrystal.from ? i.zCrystal.species!.includes(speciesId) && moves.includes(i.zCrystal.from) : moves.some((m) => data.getMove(m).type === i.zCrystal!.type && data.getMove(m).category !== "status")))).map((i) => i.id);
    const item = crest && R.next() < 0.5 ? crest : crystals.length && R.next() < 0.1 ? pick(crystals) : items.length ? pick(items) : null;
    if (item) taken.add(item);
    return createCreature(data, { speciesId, level, rng: R, moves, ability: abilities.length ? pick(abilities) : undefined, evs: randomEvs(), item });
  }
}
function randomTeam(data: GameData, pool: string[], level: number): Creature[] {
  const taken = new Set<string>();
  return Array.from({ length: 6 }, () => randomMon(data, pool, level, taken));
}

function describe(data: GameData, c: Creature): string {
  const sp = data.getSpecies(c.speciesId);
  const st = calcStats(data, c);
  const ab = data.abilities.get(c.ability)?.name ?? c.ability;
  const nat = data.getNature(c.nature);
  const evs = STATS.filter((s) => c.evs[s] > 0).map((s) => `${c.evs[s]} ${STAT_LABEL[s]}`).join(" / ");
  const how = (id: string) => {
    const l = sp.learnset.find((x) => x.move === id && x.level <= c.level);
    if (l) return `level ${l.level}`;
    const t = data.teachableMoves(c.speciesId).find((x) => x.move === id);
    return t ? ({ machine: "TM", egg: "egg", tutor: "tutor" } as const)[t.method] : "?";
  };
  const moves = c.moves.map((m) => {
    const d = data.getMove(m.id);
    return `${d.name} (${d.type}, ${d.category}${d.power ? `, ${d.power}` : ""}; ${how(m.id)})`;
  });
  return [
    `  ${sp.name} [${sp.types.join("/")}] Lv${c.level}  Ability: ${ab}  Nature: ${nat.name ?? c.nature}  Item: ${c.item ? data.items.get(c.item)?.name ?? c.item : "none"}`,
    `    EVs: ${evs}`,
    `    Stats: ${STATS.map((s) => `${STAT_LABEL[s]} ${st[s]}`).join(" / ")}`,
    `    Moves: ${moves.join(", ")}`,
  ].join("\n");
}

const data = await loadGameDataFromDir("data");
const heldPool = [...data.items.values()].filter((i) => ((i.held && Object.keys(i.held).length) || (i.crest && i.category === "held")) && !i.stub && !i.megaStone && !i.zCrystal).map((i) => i.id);
const fieldIds: string[] = JSON.parse(readFileSync("data/field_effects.json", "utf8")).terrains.map((t: { id: string }) => t.id).filter((id: string) => data.terrains.has(id));
// species with a usable learnset, leaving out forms that only exist mid-battle or for bosses
const BATTLE_ONLY = /mega|enraged|sorrowful|unleashed|schooled|amassed|-solo|-school$|-zen$|^774-red$|-blade$|-busted$|-noice$|-hangry$|-hero$|-complete$|-gulping$|-gorging$|-primal$|-crowned$|-terastal$|-stellar$|-ultra$|-pirouette$|-giga$|-zombie$|-fusion$|-paragon$|-renegade$|^351-|-mask$|^(487|483|484)-origin$/;
const pool = [...data.species.keys()].filter((id) => !BATTLE_ONLY.test(id) && randomMoves(data, id, 100) !== null);

mkdirSync(OUT, { recursive: true });
const summary: string[] = [`Random battles, seed ${SEED}: ${COUNT} battles, species pool ${pool.length}, held item pool ${heldPool.length}.`, ""];
for (let n = 1; n <= COUNT; n++) {
  const level = 100;
  const p0 = randomTeam(data, pool, level);
  const p1 = randomTeam(data, pool, level);
  const field = R.next() < 0.5 && fieldIds.length ? pick(fieldIds) : undefined;
  // described before the battle: the winner's side gains EVs from the foes it knocks out
  const teams = ["Side A:", ...p0.map((c) => describe(data, c)), "", "Side B:", ...p1.map((c) => describe(data, c)), ""];
  const b = new Battle(data, p0, p1, { format: "singles", rng: new SeededRng(int(1, 1e9)), startTerrain: field });
  b.start();
  // the replay is the battle log with each side's HP added after every turn
  const replay: string[] = [];
  let seen = 0;
  const hpLine = () => {
    const side = (i: 0 | 1) => b.sides[i].active.filter((c) => c && !c.fainted).map((c) => {
      const left = b.sides[i].party.filter((p) => !p.fainted).length;
      return `${c!.name} ${c!.hp}/${c!.maxHp}${c!.status ? ` ${c!.status}` : ""} (${left} left)`;
    }).join(", ") || "none";
    return `  [HP] A: ${side(0)} | B: ${side(1)}`;
  };
  const flush = () => { for (; seen < b.log.length; seen++) { const l = b.log[seen]; replay.push(l.startsWith("---") ? `\n${l}` : `  ${l}`); } };
  flush();
  replay.push(hpLine());
  let turns = 0;
  while (!b.ended && turns++ < MAX_TURNS) {
    b.runTurn(chooseActions(b, 0, 2), chooseActions(b, 1, 2));
    for (let gaps = b.pendingReplacements(0); gaps.length && !b.ended; gaps = b.pendingReplacements(0)) b.replace(0, gaps[0], b.benchFor(0)[0]);
    flush();
    if (!b.ended) replay.push(hpLine());
  }
  const fieldName = field ? data.terrains.get(field)!.name : "none";
  const result = b.ended ? (b.winner === 0 ? "Side A wins" : b.winner === 1 ? "Side B wins" : "Draw") : `Stopped after ${MAX_TURNS} turns`;
  const text = [
    `Battle ${n}  (seed ${SEED})`,
    `Field at the start: ${fieldName}`,
    `Result: ${result} on turn ${b.turn}`,
    "",
    ...teams,
    "Replay:", ...replay, "",
  ].join("\n");
  const file = join(OUT, `battle-${String(n).padStart(2, "0")}.txt`);
  writeFileSync(file, text);
  summary.push(`Battle ${n}: field ${fieldName}; ${result} on turn ${b.turn}; ${b.log.length} log lines -> ${file}`);
}
writeFileSync(join(OUT, "summary.txt"), summary.join("\n") + "\n");
console.log(summary.join("\n"));
