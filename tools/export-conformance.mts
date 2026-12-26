/**
 * Records reference results from the TypeScript engine so another implementation (the C++ core
 * in cpp/) can be checked against it line for line.
 *
 *   npx tsx tools/export-conformance.mts [count-per-dataset]
 *
 * Writes cpp/tests/conformance/cases.json:
 *   - creatures: createCreature() inputs (with an RNG seed) and the creature that came out
 *   - battles:   full starting parties, options, an RNG seed and AI tiers, plus the complete
 *                battle log and end state the TypeScript engine produced
 * Battles are generated at random (from a fixed seed) over both ./data and the test fixtures,
 * which still contain weather, rooms, screens, megas and other mechanics the real data lacks.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadGameDataFromDir } from "../src/core/nodeReader";
import type { GameData } from "../src/core/data";
import { Battle, type Action, type BattleOptions } from "../src/battle/battle";
import { chooseActions } from "../src/battle/ai";
import { calcStats, createCreature, creatureFromTrainerMon, defaultMoves, type Creature } from "../src/core/creature";
import { rootSpecies } from "../src/core/forms";
import { SeededRng, type Rng } from "../src/core/rng";
import type { BossDef } from "../src/core/types";

const COUNT = Number(process.argv[2] ?? 150);
/** How many of them have an expert opponent (aiTier 3): each of those takes about as long as a hundred others. */
const EXPERTS = Number(process.env.CONF_EXPERTS ?? 4);
const MAX_TURNS = 60;
const DATASETS = { data: "data", fixtures: "tests/fixtures/data" } as const;

const strip = (c: Creature) => { const { uid: _u, ...rest } = c; return JSON.parse(JSON.stringify(rest)); };

/** Runs one battle the same way the C++ conformance test does. */
export function runBattle(data: GameData, p0: Creature[], p1: Creature[], sc: BattleCase) {
  const opts: BattleOptions = {
    format: sc.format, rng: new SeededRng(sc.seed), wild: sc.wild, levelCap: sc.levelCap,
    foeTrainer: sc.trainer ? data.getTrainer(sc.trainer) : undefined,
    foeBosses: sc.foeBosses?.map((id) => (id ? data.getBoss(id) : null)),
    startTerrain: sc.startTerrain, startWeather: sc.startWeather,
    teraAllowed: sc.teraAllowed, aiTerastallizesAll: sc.aiTerastallizesAll, asksWhoComesIn: sc.asksWhoComesIn, crests: sc.crests,
    foeItems: sc.foeItems, caught: sc.caught, places: sc.places, snags: sc.snags, criticalCapture: sc.criticalCapture,
    partner: sc.partner && { trainer: data.getTrainer(sc.partner.trainer), from: sc.partner.from }, foePartner: sc.foePartner && { trainer: data.getTrainer(sc.foePartner.trainer), from: sc.foePartner.from },
    helpers: sc.helpers, offersShift: sc.offersShift,
  };
  if (sc.bossDefs) opts.foeBosses = sc.bossDefs;
  const b = new Battle(data, p0, p1, opts);
  b.start();
  let n = 0, offers = 0, runs = 0;
  while (!b.ended && n++ < MAX_TURNS) {
    let a0 = chooseActions(b, 0, sc.tier0);
    const scripted = sc.script?.find((s) => s.turn === b.turn + 1);
    if (scripted && a0[0]?.slot === 0) a0 = [scripted.action, ...a0.slice(1)];
    const a1 = chooseActions(b, 1, sc.tier1);
    b.runTurn(a0, a1);
    // whoever is asked takes the last one on the bench, so that the answer shows; two of three times it switches when it may (offersShift)
    while (!b.ended) {
      const gaps = b.pendingReplacements(0), bench = b.benchFor(0);
      if (gaps.length && b.canRunInstead(gaps[0]) && ++runs % 4 === 0) b.runInstead(gaps[0]);
      else if (gaps.length) b.replace(0, gaps[0], bench.at(sc.asksWhoComesIn ? -1 : 0)!);
      else if (b.offer) b.answerShift(++offers % 3 ? bench.at(-1)! : null);
      else break;
    }
  }
  return {
    log: b.log, winner: b.winner, ended: b.ended, fled: b.fled, caught: b.caught.map((c) => p1.indexOf(c)), unused: b.unused, turn: b.turn,
    money: [b.moneyScattered, b.prizeMultiplier], finds: b.afterBattleFinds().map((f) => [p0.indexOf(f.creature), f.item]),
    p0: b.sides[0].party.map((c) => strip(c.ref)), p1: b.sides[1].party.map((c) => strip(c.ref)),
  };
}

interface BattleCase {
  dataset: keyof typeof DATASETS;
  seed: number;
  format: "singles" | "doubles";
  wild?: boolean;
  levelCap?: number;
  trainer?: string;
  foeBosses?: (string | null)[];
  /** Bosses that aren't in the data, and who comes to their aid. */
  bossDefs?: (BossDef | null)[];
  helpers?: (Creature[] | null)[];
  partner?: { trainer: string; from: number };
  foePartner?: { trainer: string; from: number };
  offersShift?: boolean;
  startTerrain?: string;
  startWeather?: string;
  teraAllowed?: [boolean, boolean];
  aiTerastallizesAll?: boolean;
  asksWhoComesIn?: boolean;
  crests?: [string[], string[]];
  foeItems?: string[];
  caught?: string[];
  places?: string[];
  snags?: boolean;
  criticalCapture?: number;
  tier0: number;
  tier1: number;
  script?: { turn: number; action: Action }[];
}

const R = new SeededRng(Number(process.env.CONF_SEED ?? 20261215));
const int = (lo: number, hi: number) => lo + Math.floor(R.next() * (hi - lo + 1));
const pick = <T,>(a: T[]): T => a[Math.floor(R.next() * a.length)];
const maybe = (p: number) => R.next() < p;

let formItems: { id: string; species: string }[] | null = null;
function randomMon(data: GameData, usable: string[], abilityPool: string[], heldPool: string[], rng: Rng): Creature {
  // items that put their own species into another form on entry (Griseous Core), paired with that species now and then
  formItems ??= [...data.items.values()].filter((i) => i.held?.entryForm && i.held.species?.length && data.species.has(i.held.species[0]))
    .map((i) => ({ id: i.id, species: i.held!.species![0] }));
  const formItem = formItems.length && maybe(0.03) ? pick(formItems) : null;
  const speciesId = formItem ? formItem.species : pick(usable);
  const level = int(3, 100);
  const sp = data.getSpecies(speciesId);
  const learn = [...new Set(sp.learnset.map((l) => l.move))];
  const moves = maybe(0.5) ? defaultMoves(data, speciesId, level) : [...new Set(Array.from({ length: int(1, 4) }, () => pick(learn)))];
  // moves with their own damage rules turn up rarely in learnsets, so mix some in on purpose
  if (featurePool.length && maybe(0.25)) {
    const m = pick(featurePool);
    if (!moves.includes(m)) { if (moves.length >= 4) moves[int(0, 3)] = m; else moves.push(m); }
  }
  // protection and protection-breaking moves, so the two meet often enough to test Feint-style breaking
  if (protectPool.length && maybe(0.12)) {
    const m = pick(maybe(0.5) ? protectPool : breakPool);
    if (!moves.includes(m)) { if (moves.length >= 4) moves[int(0, 3)] = m; else moves.push(m); }
  }
  const c = createCreature(data, {
    speciesId, level, rng, moves: moves.length ? moves : undefined,
    ability: maybe(0.15) && featureAbilities.length ? pick(featureAbilities) : maybe(0.35) && abilityPool.length ? pick(abilityPool) : maybe(0.3) ? pick(sp.abilities) : undefined,
    item: formItem ? formItem.id : maybe(0.08) && rareItemPool.length ? pick(rareItemPool) : maybe(0.4) && heldPool.length ? pick(heldPool) : null,
    evs: maybe(0.4) ? { hp: int(0, 252), atk: int(0, 252), spe: int(0, 252) } : undefined,
    ivs: maybe(0.3) ? { def: int(0, 31), spd: int(0, 31) } : undefined,
  });
  // some have smelled a mint: their stats follow another nature (HP is never affected by nature)
  if (maybe(0.15)) c.mintNature = pick([...data.natures.keys()]);
  // berry abilities only show up when the holder has a berry
  const BERRY_HOOKS = ["earlyPinchBerries", "berryEffectMultiplier", "berryHealBonus", "regrowBerry", "reuseBerry"];
  const ab = c.ability ? data.abilities.get(c.ability)?.hooks ?? {} : {};
  if (berryPool.length && BERRY_HOOKS.some((k) => k in ab) && maybe(0.8)) {
    c.item = pick(berryPool);
    if (maybe(0.6)) c.hp = Math.max(1, Math.floor(c.hp * 0.55));
  }
  if (maybe(0.12)) c.status = pick(["brn", "par", "psn", "tox", "slp", "frz", "ptr"] as const);
  if (c.status === "slp") c.sleepTurns = int(0, 3);
  if (maybe(0.15)) c.hp = Math.max(1, Math.floor(c.hp * R.next()));
  if (maybe(0.08)) for (const m of c.moves) m.pp = int(0, 2);
  return c;
}

const out: { creatures: unknown[]; battles: unknown[] } = { creatures: [], battles: [] };
let featurePool: string[] = [];
let protectPool: string[] = [];
let breakPool: string[] = [];
// abilities using hooks that rarely come up by chance, picked by hook key so the C++ port is exercised on them
const RARE_HOOKS = ["reflectsStatusMoves", "naturalFieldType", "gulpMissile", "drainHurts", "onFainted", "moody", "trapsFoes", "protean", "truant", "suppressesWeather", "becomeHitType", "ruin", "pressure", "powerPerFaintedAlly", "statusMoveAccuracy", "blocksPriority", "contactIgnoresProtect", "onKO", "stealsOnHit", "decoy", "stall", "allyBasePower", "allyDamageTaken", "statusImmunitiesWhen", "aura", "auraBreak", "noContact", "ignoresRedirection", "mirrorStats", "onAnyFaint", "inheritsAllyAbility", "healsAllyStatusChance", "boostHighestStat", "earlyPinchBerries", "berryEffectMultiplier", "berryHealBonus", "blocksFoeBerries", "regrowBerry", "reuseBerry"];
let featureAbilities: string[] = [];
let berryPool: string[] = [];
// held items whose effects rarely come up by chance, so the C++ port is exercised on them
const RARE_ITEM_KEYS = ["copiesFoeBoosts", "sharesVolatiles", "whenActive", "afterMoveStats", "onMissStats", "volatileTurns", "volatileDamage", "abilityShield", "ignoresTrapping", "species", "retaliate", "superEffectiveHeal", "ppRestore", "pinchVolatile", "typeGem", "fieldSeeds", "extendsTurns"];
let rareItemPool: string[] = [];
for (const [ds, dir] of Object.entries(DATASETS) as [keyof typeof DATASETS, string][]) {
  const data = await loadGameDataFromDir(join(process.cwd(), dir));
  formItems = null;
  const usable = [...data.species.values()].filter((s) => s.learnset.length > 0 && !s.stub).map((s) => s.id);
  const special = new Set(["rest", "fieldTypeGuard", "clearAllBoosts", "forceSwitch", "nothing", "selfSwitch", "fieldType", "delayedHeal", "setAbility", "setTypes", "cureTeam", "randomStat", "swapBoosts", "copyBoosts", "invertBoosts", "splitStats", "swapStats", "splitHp", "cureStatus", "transferStatus", "reducePp", "setSideCondition", "swapItems", "removeItem", "restoreItem", "setPseudo", "healingWish", "revive", "swapSides", "eatBerries", "copyMove", "turnOrder", "repeatMove", "stockpile", "releaseStockpile", "clearHazards", "heal", "healByTargetStat", "clearAllBoosts", "cureTarget", "transform", "swapPositions", "giveItem", "turnRetype", "prizeMultiplier", "nothing"]);
  featurePool = [...data.moves.values()].filter((m) => !m.isZ).filter((m) => m.callsMove || m.failsIfUserHas || m.combo || m.commandedStats || m.chainsWithAllies || m.powerChance || m.powerIfPrecededBy || m.healsAllies || m.damagesTargetAllies || m.typeFromIvs || m.scattersMoney || m.typeFromUser || m.needsSharedType || m.categoryByBetterStat || m.storesDamage || m.needsBench || m.hitsSwitchingTarget || m.flingsItem || m.naturalGift || m.asleepOnly || m.secretPower || m.priorityInTerrain || m.powerPerFaintedAlly || m.curesTargetStatus || m.usesUpType || m.needsTargetItem || m.needsTargetPriority || m.breaksScreens || m.leavesOneHp || m.effectivenessOverride || m.weatherAccuracy || m.stealsTargetItem || m.koStats || m.lockTurns || m.stockpilePower || m.needsStockpile || m.randomPower || m.partyHits || m.preTurn || m.consecutivePower || m.fieldStreakPower || m.powerPerTimesHit || m.needsOtherMovesUsed || m.needsBerryEaten || m.needsBerry || m.eatsTargetBerry || m.burnsTargetItem || m.fixedDamage || m.variablePower || m.powerBoost || m.powerPerBoost || m.statSource
    || m.firstTurnOnly || m.needsTargetAttacking || m.removesTargetItem || m.recharge || m.charge || m.rampage || m.hitsInvulnerable || m.delayed || m.typeByField || m.teraBlast || m.breaksProtect || m.hitsAirborne || m.clearsOverlay || m.naturePower || m.secretPower
    || m.onHitEffects?.some((e) => special.has(e.type) || (e.type === "volatile" && data.volatiles.has(e.volatile)) || (e.type === "stat" && (!!e.hpCost || !!e.doubledInWeather || !!e.ifTargetStatus)))).map((m) => m.id);
  protectPool = [...data.moves.values()].filter((m) => m.onHitEffects?.some((e) => e.type === "volatile" && data.volatiles.get(e.volatile)?.protect)).map((m) => m.id);
  breakPool = [...data.moves.values()].filter((m) => m.breaksProtect).map((m) => m.id);
  const abilityPool = [...data.abilities.values()].filter((a) => Object.keys(a.hooks ?? {}).length).map((a) => a.id);
  featureAbilities = [...data.abilities.values()].filter((a) => RARE_HOOKS.some((k) => k in (a.hooks ?? {})) || ["download", "trace", "clearScreens", "allyHealPercent", "frisk"].some((k) => k in (a.hooks?.onSwitchIn ?? {})) || ["onlySuperEffective", "allyMoves"].some((k) => k in (a.hooks?.onImmunity ?? {}))
    || ["giveAbility", "swapAbility", "bothVolatile", "stealItem"].some((k) => k in (a.hooks?.onContact ?? {})) || "attackerVolatile" in (a.hooks?.onDamagingHit ?? {})).map((a) => a.id);
  const items = [...data.items.values()];
  const crystals = items.filter((i) => i.zCrystal);
  const heldPool = items.filter((i) => (i.held || i.megaStone) && !i.zCrystal).map((i) => i.id);
  const forTheWild = items.filter((i) => i.held?.wildEntry).map((i) => i.id);
  rareItemPool = items.filter((i) => RARE_ITEM_KEYS.some((k) => i.held && k in i.held)).map((i) => i.id);
  berryPool = items.filter((i) => i.held?.berry && (i.held.pinchHeal || i.held.pinchStats || i.held.curesStatus)).map((i) => i.id);
  const captureItems = items.filter((i) => i.capture).map((i) => i.id);
  const bagItems = items.filter((i) => i.heal || i.inBattle).map((i) => i.id);
  const roots = [...data.species.values()].filter((s) => !s.baseSpecies).map((s) => s.id);
  const terrains = [...data.terrains.keys()];
  const weathers = [...data.weather.keys()];
  const trainers = [...data.trainers.keys()];
  const bosses = [...data.bosses.keys()];

  const formUsers: { species: string; ability?: string; item?: string; tera?: boolean }[] = [];
  for (const a of data.abilities.values()) {
    const h = a.hooks ?? {}, th = h.onHpThreshold, st = h.onBeforeMove?.stance;
    const keys = [th?.formChange, th?.aboveForm, th?.belowForm, h.decoy?.brokenForm, h.heroForm?.form, h.altModeForm, h.entryForm?.form, st?.offensiveForm, ...(h.gulpMissile?.catches ?? []).map((x) => x.form)].filter((k): k is string => !!k && k !== "base");
    for (const s of data.species.values()) if (s.learnset.length && !s.stub && keys.some((k) => data.species.has(`${s.id}-${k}`))) formUsers.push({ species: s.id, ability: a.id, tera: !!s.tera });
  }
  for (const s of data.species.values()) if (s.tera && s.learnset.length && !formUsers.some((f) => f.species === s.id)) formUsers.push({ species: s.id, tera: true });
  for (const it of data.items.values()) if (it.held?.entryForm) for (const s of it.held.species ?? []) if (data.species.get(s)?.learnset.length) formUsers.push({ species: s, item: it.id, tera: true });

  // each Crest with each species it is made for, and the moves its entry names
  const named = (x: unknown): string[] => typeof x === "string" ? (data.moves.has(x) ? [x] : []) : x && typeof x === "object" ? Object.values(x).flatMap(named) : [];
  const crests = items.flatMap((item) => (item.crest ?? []).flatMap((e) => e.species.filter((s) => data.species.get(s)?.learnset.length)
    .map((species) => ({ item, species, moves: [...new Set(named({ ...e, inWeather: null, copiesDisguise: null }))] }))));

  // each Mega Stone with each creature it is for, and whoever needs only a move
  const evolvers = [
    ...items.flatMap((i) => (i.megaStone ? [i.megaStone, ...(i.megaStone.others ?? [])] : [])
      .map((p) => ({ species: String(p.baseForm), item: i.id as string | null, know: [i.zCrystal?.from, ...Object.keys(i.megaStone!.moveSwap ?? {})].filter((m): m is string => !!m) }))),
    ...[...data.species.values()].filter((s) => s.requiredMove).map((s) => ({ species: s.baseSpecies!, item: null, know: [s.requiredMove!] })),
  ].filter((e) => data.species.get(e.species)?.learnset.length);

  for (let i = 0; i < 40; i++) {
    const seed = int(1, 2 ** 31 - 1);
    const speciesId = pick(usable);
    const input = { speciesId, level: int(1, 100), ...(maybe(0.3) ? { nature: pick([...data.natures.keys()]) } : {}) };
    const c = createCreature(data, { ...input, rng: new SeededRng(seed) });
    out.creatures.push({ dataset: ds, seed, input, creature: strip(c) });
  }

  for (let i = 0; i < COUNT; i++) {
    const seed = int(1, 2 ** 31 - 1);
    const mk = new SeededRng(seed ^ 0x5bd1e995);
    const format = maybe(0.35) ? "doubles" : "singles";
    const sc: BattleCase = { dataset: ds, seed, format, tier0: int(0, 2), tier1: int(0, 2) };
    const kind = R.next();
    let p1: Creature[];
    if (kind < 0.3 && trainers.length) {
      const t = data.getTrainer(pick(trainers));
      sc.trainer = t.id; sc.format = t.format; sc.tier1 = t.aiTier;
      p1 = t.party.map((m) => creatureFromTrainerMon(data, m, mk));
    } else if (kind < 0.4 && bosses.length) {
      const boss: BossDef = data.getBoss(pick(bosses));
      sc.wild = true; sc.format = "singles"; sc.foeBosses = [boss.id];
      p1 = [boss.mon ? creatureFromTrainerMon(data, boss.mon, mk) : randomMon(data, usable, abilityPool, heldPool, mk)];
    } else {
      sc.wild = maybe(0.5);
      p1 = Array.from({ length: sc.wild ? (format === "doubles" ? 2 : 1) : int(1, 4) }, () => randomMon(data, usable, abilityPool, heldPool, mk));
    }
    const p0 = Array.from({ length: int(1, 4) }, () => randomMon(data, usable, abilityPool, heldPool, mk));
    // a second trainer on one side or both, with the creatures of one in the data
    const teamOf = (id: string) => data.getTrainer(id).party.map((m) => creatureFromTrainerMon(data, m, mk));
    if (!sc.foeBosses && trainers.length && maybe(0.15)) {
      const beside = maybe(0.75), against = !sc.wild && (!beside || maybe(0.5));
      if (beside || against) sc.format = "doubles";
      if (beside) { sc.partner = { trainer: pick(trainers), from: p0.length }; p0.push(...teamOf(sc.partner.trainer)); }
      if (against) { sc.foePartner = { trainer: pick(trainers), from: p1.length }; p1.push(...teamOf(sc.foePartner.trainer)); }
      if (sc.wild && sc.format === "doubles" && p1.length < 2 && maybe(0.7)) p1.push(randomMon(data, usable, abilityPool, heldPool, mk));
    }
    // a boss that calls for help
    if (!sc.partner && !sc.foePartner && maybe(0.12)) {
      const known = sc.foeBosses?.[0] ? data.getBoss(sc.foeBosses[0]!) : null, shields = known?.shields ?? int(0, 3);
      const from = pick([undefined, "start", "turnEnd", "number"] as const);
      sc.bossDefs = [{
        ...(known ?? { id: "caller", name: maybe(0.5) ? "Caller" : undefined, capturable: maybe(0.5) }), shields,
        helpers: { mons: [], from: from === "number" ? int(0, Math.max(0, shields - 1)) : from, every: maybe(0.6) ? int(1, 4) : undefined, limit: maybe(0.4) ? int(0, 3) : undefined },
      } as BossDef];
      sc.helpers = [Array.from({ length: int(1, 3) }, () => randomMon(data, usable, abilityPool, heldPool, mk))];
      if (sc.format === "doubles" && sc.wild && maybe(0.6)) p1.length = 1;
    }
    if (!sc.wild && sc.format === "singles" && maybe(0.4)) sc.offersShift = true;
    // wild creatures with something that makes them stronger as they come in: rare in the data
    if (sc.wild && forTheWild.length && maybe(0.12)) p1[0].item = pick(forTheWild);
    if (maybe(0.3) && terrains.length) sc.startTerrain = pick(terrains);
    if (maybe(0.2) && weathers.length) sc.startWeather = pick(weathers);
    if (maybe(0.3)) sc.levelCap = int(10, 100);
    if (maybe(0.5)) sc.asksWhoComesIn = true;
    // Terastallization: some battles let one or both sides do it, with random Tera types (Stellar included)
    if (maybe(0.3)) {
      sc.teraAllowed = [maybe(0.7), maybe(0.7)];
      sc.aiTerastallizesAll = maybe(0.8);
      const teraTypes = [...Object.keys(data.typechart.chart), "Stellar"];
      for (const c of [...p0, ...p1]) if (maybe(0.6)) c.teraType = pick(teraTypes);
    }
    // the bag: anything on anyone (most of it would be refused by the menu, but the engine has to agree on that too), balls, running away
    const fromBag = (): Action => ({ kind: "item", slot: 0, itemId: pick(bagItems), partyIndex: int(0, p0.length - 1), ...(maybe(0.7) ? { moveIndex: int(0, 3) } : {}) });
    const ball = (): Action => ({ kind: "capture", slot: 0, itemId: pick(captureItems), ...(maybe(0.3) ? { target: { side: 1, slot: int(0, 1) } } : {}) });
    if (maybe(sc.wild ? 0.6 : 0.25)) {
      sc.script = [];
      for (let t = 1; t <= 6; t++) {
        if (!maybe(0.35)) continue;
        const r = R.next();
        sc.script.push({ turn: t, action: r < (sc.wild ? 0.5 : 0.1) && captureItems.length ? ball() : r < 0.6 && sc.wild ? { kind: "run", slot: 0 } : bagItems.length ? fromBag() : { kind: "run", slot: 0 } });
      }
    }
    if (bagItems.length && maybe(0.2)) sc.foeItems = Array.from({ length: int(1, 4) }, () => pick(bagItems));
    if (sc.script?.some((x) => x.action.kind === "capture")) {
      if (maybe(0.4)) sc.places = [pick(["dark", "water", "fishing"])];
      if (maybe(0.5)) sc.criticalCapture = 2;
      const known = pick([0, 5, 40, 200, 700]);
      sc.caught = roots.length > known ? roots.slice(0, known) : roots;
      if (maybe(0.5)) sc.caught = [...new Set([...sc.caught, ...p1.map((c) => rootSpecies(data.species, c.speciesId))])];
    }
    if (!sc.wild && !sc.script && maybe(0.25) && p0.length > 1) sc.script = [{ turn: int(1, 3), action: { kind: "switch", slot: 0, partyIndex: p0.length - 1 } }];
    // a scripted switch is the only time a chasing move (Pursuit) does its thing, so arm the foe with one now and then
    const chasers = [...data.moves.values()].filter((m) => m.hitsSwitchingTarget).map((m) => m.id);
    if (sc.script?.some((x) => x.action.kind === "switch") && chasers.length && maybe(0.4)) {
      const m = pick(chasers), id = p1[0].moves;
      if (!id.some((x) => x.id === m)) id.splice(0, id.length >= 4 ? 1 : 0, { id: m, pp: 10, maxPp: 10 });
    }
    // combination moves only combine between allies, so now and then give two allies a matching pair
    const combos = [...data.moves.values()].filter((m) => m.combo).map((m) => m.id);
    if (sc.format === "doubles" && combos.length > 1 && maybe(0.25)) {
      const side = maybe(0.5) || p1.length < 2 ? p0 : p1;
      if (side.length >= 2) {
        const m0 = pick(combos), partners = Object.keys(data.getMove(m0).combo!.partners), m1 = partners.length ? pick(partners) : m0;
        for (const [c, m] of [[side[0], m0], [side[1], m1]] as const) {
          if (c.moves.some((x) => x.id === m)) continue;
          c.moves.splice(0, c.moves.length >= 4 ? 1 : 0, { id: m, pp: 10, maxPp: 10 });
        }
      }
    }
    // Commander-style abilities need their partner species beside them, which random teams almost never have
    const commanders = [...data.abilities.values()].filter((x) => x.hooks.commander?.partnerSpecies.some((id) => data.species.has(id)));
    if (sc.format === "doubles" && commanders.length && maybe(0.2)) {
      const side = maybe(0.5) || p1.length < 2 ? p0 : p1;
      if (side.length >= 2) {
        const ab = pick(commanders), partner = pick(ab.hooks.commander!.partnerSpecies.filter((id) => data.species.has(id)));
        const lv = int(20, 100);
        side[1] = createCreature(data, { speciesId: partner, level: lv, rng: mk, moves: defaultMoves(data, partner, lv) });
        side[0].ability = ab.id;
      }
    }
    // creatures that change form in battle: a species with the ability that changes it, or with Tera rules of its own,
    // which goes out and comes back so that what it keeps and what it loses is recorded too
    if (formUsers.length && maybe(0.1)) {
      const u = pick(formUsers), lv = int(25, 100), side = maybe(0.7) || sc.trainer || sc.foeBosses ? 0 : 1, party = side ? p1 : p0;
      const learn = [...new Set(data.getSpecies(u.species).learnset.map((l) => l.move))];
      const c = createCreature(data, { speciesId: u.species, level: lv, rng: mk, ability: u.ability, item: u.item ?? null,
        moves: [...new Set([...defaultMoves(data, u.species, lv), ...Array.from({ length: 2 }, () => pick(learn))])].slice(-4) });
      if (maybe(0.4)) c.hp = Math.max(1, Math.floor(c.hp * (0.3 + 0.5 * R.next())));
      party[0] = c;
      if (u.tera) { sc.teraAllowed = side ? [maybe(0.5), true] : [true, maybe(0.5)]; sc.aiTerastallizesAll = true; }
      if (side === 0 && p0.length > 1 && maybe(0.7)) {
        const t = int(2, 4);
        sc.script = [{ turn: t, action: { kind: "switch", slot: 0, partyIndex: p0.length - 1 } }, { turn: t + 1, action: { kind: "switch", slot: 0, partyIndex: 0 } }];
      }
    }
    // Crests do nothing except for the species they are made for: one of those leads now and then, with moves its Crest speaks of
    if (crests.length && maybe(0.25)) {
      const { item, species, moves: named } = pick(crests), lv = int(20, 100), side = maybe(0.7) || sc.trainer || sc.foeBosses ? 0 : 1;
      const legal = [...data.legalMoves(species)], inBag = item.category === "key";
      const know = [...new Set([...(named.length ? [pick(named), pick(named)] : []), pick(legal), pick(legal), ...defaultMoves(data, species, lv)])].slice(0, 4);
      const memory = Object.keys(item.crest!.find((e) => e.abilityByItem)?.abilityByItem ?? {}).filter((id) => data.items.has(id));
      (side ? p1 : p0)[0] = createCreature(data, { speciesId: species, level: lv, rng: mk, item: inBag ? (memory.length && maybe(0.8) ? pick(memory) : null) : item.id, moves: know });
      if (inBag) sc.crests = side ? [[], [item.id]] : [[item.id], []];
      if (side === 0 && p0.length > 1 && !sc.script && maybe(0.4)) {
        const t = int(2, 4);
        sc.script = [{ turn: t, action: { kind: "switch", slot: 0, partyIndex: p0.length - 1 } }, { turn: t + 1, action: { kind: "switch", slot: 0, partyIndex: 0 } }];
      }
    }
    // the same for Mega Stones
    if (evolvers.length && maybe(0.2)) {
      const { species, item, know } = pick(evolvers), lv = int(20, 100), side = maybe(0.6) || sc.trainer || sc.foeBosses ? 0 : 1;
      (side ? p1 : p0)[0] = createCreature(data, { speciesId: species, level: lv, rng: mk, item, moves: [...new Set([...know, pick([...data.legalMoves(species)]), ...defaultMoves(data, species, lv)])].slice(0, 4) });
    }
    // Shadow creatures with moves of their type, some still in Hyper Mode from an earlier battle, and calls out to them
    const dark = data.typechart.shadow;
    if (dark && maybe(0.12)) {
      const own = [...data.moves.values()].filter((m) => m.type === dark.type && m.unlimited).map((m) => m.id);
      const some = [...p0, ...p1].filter(() => maybe(0.5));
      for (const c of some.length ? some : [p0[0]]) {
        c.shadow = true;
        if (maybe(0.2)) c.hyper = true;
        for (const id of [pick(own), pick(own)]) if (!c.moves.some((m) => m.id === id)) c.moves.splice(0, c.moves.length >= 4 ? 1 : 0, { id, pp: 1, maxPp: 1 });
        c.hp = Math.min(c.hp, calcStats(data, c).hp);
      }
      // snagging a trainer's
      if (!sc.wild && maybe(0.4)) { sc.snags = maybe(0.8); sc.script = [1, 2, 3].map((turn) => ({ turn, action: ball() })); }
      if (maybe(0.6)) (sc.script ??= []).push(...[int(1, 3), int(4, 6)].filter((t) => !sc.script!.some((x) => x.turn === t)).map((turn) => ({ turn, action: { kind: "call" as const, slot: 0 } })));
    }
    // a crystal is nothing without a creature and a move that go with it
    if (crystals.length && maybe(0.2)) {
      const item = pick(crystals), z = item.zCrystal!, side = maybe(0.6) || sc.trainer || sc.foeBosses ? 0 : 1, party = side ? p1 : p0, homes = (z.species ?? []).filter((s) => data.species.get(s)?.learnset.length);
      if (z.from && homes.length) {
        const species = pick(homes), lv = int(30, 100);
        party[0] = createCreature(data, { speciesId: species, level: lv, rng: mk, item: item.id, moves: [...new Set([z.from, ...defaultMoves(data, species, lv)])].slice(0, 4) });
      } else if (!z.from) {
        const c = party[0], fits = [...data.moves.values()].filter((m) => !m.isZ && m.type === z.type).map((m) => m.id);
        c.item = item.id;
        for (const id of z.type ? [pick(fits), pick(fits)] : []) if (!c.moves.some((x) => x.id === id)) c.moves.splice(0, c.moves.length >= 4 ? 1 : 0, { id, pp: 10, maxPp: 10 });
      }
      if (side) sc.tier1 = pick([0, 2]); else sc.tier0 = pick([0, 2]);
    }
    // a field's own rules for hazards, volatiles and side conditions need the moves that trigger them, which random
    // teams rarely carry: on such a field, now and then hand those moves out (and a switch, so hazards land)
    if (sc.startTerrain && maybe(0.6)) {
      const f = data.terrains.get(sc.startTerrain)!;
      const parts = [f, ...(f.phases ?? [])];
      const wanted: string[] = [];
      const setting = (pred: (e: { type: string; [k: string]: unknown }) => boolean) =>
        [...data.moves.values()].filter((m) => m.onHitEffects?.some((e) => pred(e as never))).map((m) => m.id);
      for (const p of parts) {
        for (const hz of Object.keys(p.hazardTypes ?? {})) wanted.push(...setting((e) => e.type === "setHazard" && e.hazard === hz).slice(0, 1));
        for (const [v, o] of Object.entries(p.volatileResiduals ?? {})) {
          const ms = o.moves?.length ? o.moves.filter((m) => data.moves.has(m)) : setting((e) => e.type === "volatile" && e.volatile === v);
          if (ms.length) wanted.push(pick(ms));
        }
        for (const v of Object.keys(p.volatileTurns ?? {})) { const ms = setting((e) => e.type === "volatile" && e.volatile === v); if (ms.length) wanted.push(pick(ms)); }
        for (const sc2 of p.waivesWeatherFor ?? []) { const ms = setting((e) => e.type === "setSideCondition" && e.condition === sc2); if (ms.length) wanted.push(pick(ms)); }
      }
      const abil = parts.flatMap((p) => Object.keys(p.abilityOverrides ?? {})).filter((id) => data.abilities.has(id));
      if (abil.length && maybe(0.5)) (maybe(0.5) ? p0[0] : p1[0]).ability = pick(abil);
      if (wanted.length) {
        for (const c of [p0[0], p1[0]]) {
          const m = pick(wanted);
          if (!c.moves.some((x) => x.id === m)) c.moves.splice(0, c.moves.length >= 4 ? 1 : 0, { id: m, pp: 10, maxPp: 10 });
        }
        if (!sc.wild && !sc.script && p0.length > 1) sc.script = [{ turn: int(2, 4), action: { kind: "switch", slot: 0, partyIndex: p0.length - 1 } }];
      }
    }
    // Gulp Missile holders need one of their catching moves
    for (const c of [...p0, ...p1]) {
      const g = data.abilities.get(c.ability)?.hooks.gulpMissile;
      const ms = g?.moves.filter((m) => data.moves.has(m)) ?? [];
      if (ms.length && !c.moves.some((x) => ms.includes(x.id))) c.moves.splice(0, c.moves.length >= 4 ? 1 : 0, { id: pick(ms), pp: 10, maxPp: 10 });
    }
    const every = Math.max(1, Math.floor(COUNT / Math.max(1, EXPERTS))), nth = i / every;
    if (EXPERTS && Number.isInteger(nth) && nth < EXPERTS) { sc.tier1 = 3; if (nth % 4 === 3) sc.tier0 = 3; }
    const start0 = p0.map(strip), start1 = p1.map(strip);
    const helpers = sc.helpers?.map((l) => l && l.map(strip));
    const result = runBattle(data, p0, p1, sc);
    out.battles.push({ ...sc, helpers, p0: start0, p1: start1, expect: result });
  }
}
const dir = join(process.cwd(), "cpp", "tests", "conformance");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "cases.json"), JSON.stringify(out));
const lines = (out.battles as { expect: { log: string[] } }[]).reduce((n, b) => n + b.expect.log.length, 0);
console.log(`Wrote ${out.creatures.length} creature cases and ${out.battles.length} battles (${lines} log lines).`);
