/** Abilities outside of hits: entering, leaving, weather types, copying, forms, and helpers that look abilities up. */
import { frac } from "../core/forms";
import { randInt } from "../core/rng";
import type { Creature } from "../core/creature";
import type { AbilityHooks, BoostKey, Id, MoveDef } from "../core/types";
import type { BattleCreature } from "./creature";
import { addStats, BOOST_KEYS, part } from "./util";

export const abilities = part({
  /** A primal weather ends once nothing on the field (besides leaving) sets it. */
  primalCheck(leaving?: BattleCreature) {
    const def = this.weather ? this.data.weather.get(this.weather.id) : undefined;
    if (!def?.primal || this.weather!.turns > 0) return; // a timed one (Tailwind's strong winds) runs out by itself
    if (this.allActive().some((c) => c !== leaving && !c.fainted && c.hooks.onSwitchIn?.setWeather === def.id)) return;
    this.msg(def.endMessage ?? `The ${def.name} ended.`);
    this.weather = null;
    this.syncWeatherTypes();
  },
  abilityName(c: BattleCreature) { return this.data.abilities.get(c.ability)?.name ?? c.ability; },
  /**
   * The target's hooks as an attacker sees them: none at all if the attacker ignores abilities (Mold Breaker). That only counts while its
   * own move is carried out: not for a guard someone else ran into, nor at the end of the turn (Octolock, a delayed attack).
   */
  defHooks(user: BattleCreature | undefined, target: BattleCreature): AbilityHooks {
    return this.getsPast(user, target) ? target.firmHooks : target.hooks;
  },
  getsPast(user: BattleCreature | undefined, target: BattleCreature): boolean {
    if (!user || user === target || target.hooks.notIgnorable) return false;
    const past = this.abilityIgnorer === user || (!!user.hooks.moldBreaker && !this.turnEnding && (!this.currentMoveUser || this.currentMoveUser === user));
    return past && !this.heldOf(target)?.abilityShield;
  },
  /** The name to put in front of a line about one of c's hooks: its Crest's if the hook comes from there, else its ability's. entry: which one of a list it is. */
  hookName(c: BattleCreature, key: string, entry?: unknown): string {
    const from = (h: AbilityHooks | undefined) => { const v = (h as Record<string, unknown> | undefined)?.[key]; return Array.isArray(v) ? v.includes(entry) : v !== undefined; };
    if (from(c.crest?.hooks)) return c.crestName;
    const second = c.secondAbility;
    return second && from(c.secondHooks) ? this.data.abilities.get(second)?.name ?? second : this.abilityName(c);
  },
  /** What soaks up moves for t as user finds it: its ability, a second one it has from its Crest, and the Crest itself, each with its name. */
  soaksOf(user: BattleCreature, t: BattleCreature): { by: NonNullable<AbilityHooks["onTryHit"]>; name: string }[] {
    const out: { by: NonNullable<AbilityHooks["onTryHit"]>; name: string }[] = [], past = this.getsPast(user, t);
    const own = past ? undefined : t.abilityHooks.onTryHit, second = past ? undefined : t.secondHooks.onTryHit, crest = t.crest?.hooks?.onTryHit;
    if (own) out.push({ by: own, name: this.abilityName(t) });
    if (second) out.push({ by: second, name: this.data.abilities.get(t.secondAbility!)?.name ?? "" });
    if (crest && !(past && t.crest!.breakable?.includes("onTryHit"))) out.push({ by: crest, name: t.crestName });
    return out;
  },
  /** What of t's ability and Crest reacts to its being hit. */
  reactionsOf(t: BattleCreature): { by: NonNullable<AbilityHooks["onDamagingHit"]>; name: string }[] {
    const out: { by: NonNullable<AbilityHooks["onDamagingHit"]>; name: string }[] = [];
    const own = t.abilityHooks.onDamagingHit, second = t.secondHooks.onDamagingHit, crest = t.crest?.hooks?.onDamagingHit;
    if (own) out.push({ by: own, name: this.abilityName(t) });
    if (second) out.push({ by: second, name: this.data.abilities.get(t.secondAbility!)?.name ?? "" });
    if (crest) out.push({ by: crest, name: t.crestName });
    return out;
  },
  /** Neutralizing Gas can't get at its ability. */
  gasProof(c: BattleCreature): boolean {
    return !!this.data.abilities.get(c.ability)?.hooks?.cantBeReplaced || !!(c.item && this.fieldHeld(c.item)?.abilityShield);
  },
  /** Another creature on the field has a neutralizesAbilities ability, and c's ability can be suppressed. */
  abilityNeutralized(c: BattleCreature): boolean {
    if (this.gasProof(c)) return false;
    for (const s of this.sides) for (const o of s.active) if (o && o !== c && (!o.fainted || o.falling) && this.gasses(o)) return true;
    return false;
  },
  /** c's neutralizesAbilities ability is working (nothing but a suppressing volatile or a transformation stops it). */
  gasses(c: BattleCreature): boolean {
    const h = this.data.abilities.get(c.ability)?.hooks;
    return !!h?.neutralizesAbilities && c !== this.gasGone && !(c.transformed && h.inertWhenTransformed) && !this.hasVolatileWith(c, (d) => !!d.suppressesAbility);
  },
  /** The name of c's ability while it holds back everyone else's (Neutralizing Gas), else null. */
  gasOf(c: BattleCreature): string | null { return this.gasses(c) ? this.abilityName(c) : null; },
  /** c leaves, or its ability (gas is the name it had) is switched off or replaced: what it alone held back starts now, fastest first. */
  endGas(c: BattleCreature, gas: string | null): void {
    if (!gas) return;
    const others = this.allActive().filter((o) => o !== c && !o.fainted);
    if (others.some((o) => this.gasses(o))) return;
    this.msg(`The effects of ${c.name}'s ${gas} wore off!`);
    this.gasGone = c;
    for (const o of others.filter((x) => x.isActive && !this.gasProof(x)).sort((a, b) => this.speed(b) - this.speed(a))) this.runSwitchInAbility(o);
    this.gasGone = null;
  },
  /** Gives c another ability. The caller says so and starts it (runSwitchInAbility). */
  changeAbility(c: BattleCreature, id: Id): void {
    const gas = this.gasOf(c);
    c.takeAbility(id);
    this.endGas(c, gas);
  },
  /** Whom c would pass for if it came in now: an illusion ability makes it look like the last healthy one of its trainer's after it. */
  looksLike(c: BattleCreature): Creature | null {
    if (!c.hooks.illusion) return null;
    const party = this.comrades(c).filter((o) => o === c || !o.helper), at = party.indexOf(c);
    // a Terastallized creature can't pass for one whose Terastallizing looks different
    for (let i = party.length - 1; i > at; i--) if (party[i].able) return c.terastallized && party[i].species.tera ? null : party[i].ref;
    return null;
  },
  disguise(c: BattleCreature) {
    c.illusionOf = null;
    c.illusionOf = this.looksLike(c);
    const copies = c.crest?.copiesDisguise;
    if (!copies || !c.illusionOf) return;
    c.lentTypes = this.data.getSpecies(c.illusionOf.speciesId).types;
    if (!copies.except.includes(c.illusionOf.ability)) c.ability = c.illusionOf.ability;
  },
  breakIllusion(c: BattleCreature) {
    if (!c.illusionOf) return;
    c.illusionOf = null;
    this.msg(`${c.hooks.illusion ? `[${this.abilityName(c)}] ` : ""}${c.name}'s illusion wore off!`);
  },
  /** Weather-dependent types (Forecast): set or cleared to match the weather now. */
  syncWeatherTypes() {
    for (const c of this.allActive()) {
      this.syncBestStat(c);
      if (c.fainted || c.terastallized) continue;
      const w = this.weatherFor(c) ?? "", form = c.transformed ? undefined : c.crest?.inWeather?.[w];
      if (!c.transformed && c.crest?.inWeather) this.takeWeatherForm(c, form ? w : null);
      const wt = c.hooks.weatherTypes, tt = c.hooks.terrainTypes;
      const want = form?.types ?? wt?.[w]
        ?? (tt ? Object.entries(tt).find(([id]) => this.terrainUp([id]))?.[1] : undefined)
        // without a field, a creature that transformed into one with Mimicry gets the types it had before
        ?? (c.hooks.naturalFieldType ? ((nt) => (nt ? [nt] : c.transformed ? this.data.getSpecies(c.preTransformForm).types : undefined))(this.naturalType()) : undefined);
      if (want) {
        if (c.weatherTyped && c.typeOverride?.join("/") === want.join("/")) continue;
        c.setTypes(want); c.weatherTyped = true;
        this.msg(`[${form ? c.crestName : this.abilityName(c)}] ${c.name} transformed into the ${want.join("/")} type!`);
      } else if (c.weatherTyped) {
        c.setTypes(null); c.weatherTyped = false;
        this.msg(`${c.name} returned to its original type!`);
      }
    }
  },
  /** c's Crest gives it other stats and another ability in weather w; null: back to its own. */
  takeWeatherForm(c: BattleCreature, w: Id | null): void {
    const had = c.weatherForm;
    if (had === w) return;
    const forms = c.crest?.inWeather, own = c.ability === (had ? forms?.[had]?.ability : c.baseAbility); // nothing else has changed it meanwhile
    c.leaveWeatherForm();
    if (w) {
      const ratio = c.hp / c.maxHp;
      c.weatherForm = w;
      c.stats = c.statsAs(c.formId);
      c.ref.hp = c.fainted ? 0 : Math.max(1, Math.round(c.stats.hp * ratio));
    }
    if (own) this.changeAbility(c, w ? forms![w].ability : c.baseAbility);
  },
  /** The creature on t's side whose allyGuard covers t (Flower Veil), for a change caused by source. */
  allyGuardFor(t: BattleCreature, source?: BattleCreature): BattleCreature | undefined {
    if (!source || source === t) return undefined;
    return this.ownSide(t).active.find((g): g is BattleCreature => !!g && !g.fainted && !!this.defHooks(source, g).allyGuard
      && (!this.defHooks(source, g).allyGuard!.types || this.defHooks(source, g).allyGuard!.types!.some((ty) => t.types.includes(ty))));
  },
  /** Regenerator, Natural Cure: when leaving the field by switching. */
  switchOutAbility(c: BattleCreature) {
    const so = c.hooks.onSwitchOut;
    if (!so || c.fainted) return;
    if (so.healPercent && c.hp < c.maxHp) c.hp = c.hp + Math.floor(c.maxHp * frac(so.healPercent));
    if (so.cureStatus && c.status) c.status = null;
  },
  /** when: "hp" as HP changes, "entry" on switch-in, "turnEnd" at the end of the turn. */
  checkThreshold(c: BattleCreature, when: "hp" | "entry" | "turnEnd" = "hp") {
    const th = c.hooks.onHpThreshold;
    if (!th || c.fainted || c.megaEvolved) return;
    if (th.atEndOfTurn ? !(when === "turnEnd" || (when === "entry" && th.onEntry)) : when === "turnEnd") return;
    if (th.minLevel !== undefined && c.ref.level < th.minLevel) return;
    const abName = this.data.abilities.get(c.ability)?.name ?? c.ability;
    if (c.transformed && (th.aboveForm || th.belowForm || th.formChange)) return; // a copy keeps the form it copied
    if (th.aboveForm || th.belowForm) {
      // two-way: the form always tracks which side of the threshold HP is on
      const below = c.hp <= Math.floor(c.maxHp * th.threshold);
      const key = below ? th.belowForm : th.aboveForm;
      const id = key ? c.resolveForm(key) : null;
      if (id && id !== c.formId) {
        c.changeForm(id, false);
        this.msg(`[${abName}] ${c.name} changed into ${c.species.name}!`);
      }
      return;
    }
    if (th.once !== false && c.thresholdFired) return;
    if (c.hp <= Math.floor(c.maxHp * th.threshold)) {
      c.thresholdFired = true;
      const target = th.formChange ? c.resolveForm(th.formChange) : null;
      if (target && target !== c.formId) {
        c.settleForm(target, false);
        this.msg(`[${abName}] ${c.name} transformed into ${c.species.name}!`);
      }
      if (th.stats) this.boost(c, th.stats);
    }
  },
  /** Pairs up a Commander-style holder with a partner ally on the field. */
  linkCommanders() {
    for (const c of this.allActive()) {
      const cm = c.hooks.commander;
      if (!cm || c.fainted || c.commanding) continue;
      const pal = this.ownSide(c).active.find((x) => x && x !== c && !x.fainted && !x.commandedBy && !x.commanding && cm.partnerSpecies.includes(x.rootId));
      if (!pal) continue;
      c.commanding = pal; pal.commandedBy = c;
      this.msg(cm.message.replaceAll("{name}", c.name).replaceAll("{partner}", pal.name));
      this.boost(pal, cm.partnerStats);
    }
  },
  /** entering: it is coming onto the field, not getting or regaining an ability while out there. */
  runSwitchInAbility(c: BattleCreature, entering = false) {
    this.syncWeatherTypes();
    this.linkCommanders();
    if (c.hooks.neutralizesAbilities) this.msg(`[${this.abilityName(c)}] A strange gas filled the area!`);
    if (c.hooks.suppressesWeather && this.weather) this.msg(`[${this.abilityName(c)}] The effects of the weather disappeared.`);
    if (c.hooks.fixedAltMode) this.holdAltMode(c);
    if (c.hooks.powerPerFaintedAlly) c.fallen = this.comrades(c).filter((p) => p.fainted).length;
    c.abilityFrom = Math.max(0, c.activeTurns - 1);
    // picked up in the middle of battle, Truant starts with a lazy turn if its new holder has already moved
    if (c.hooks.truant) c.truantLoaf = c.activeTurns > 0 && !this.stillToMove(c);
    for (const g of entering ? this.allActive() : [c]) if (g.hooks.curesAllies && !g.fainted) for (const p of this.ownSide(g).active) {
      if (!p || p.fainted || !p.status || !g.hooks.allyStatusImmunities?.includes(p.status)) continue;
      p.status = null;
      this.msg(`[${this.abilityName(g)}] ${p.name} was cured of its status!`);
    }
    if (c.hooks.onAllyTailwind?.onEntry && [...this.ownSide(c).conditions.keys()].some((id) => (this.data.sideConditions.get(id)?.speedMultiplier ?? 1) > 1)) this.catchTailwind(c);
    const si = c.abilityHooks.onSwitchIn;
    if (si) this.entryEffects(c, si, c.ability, this.abilityName(c), entering);
    if (c.hooks.randomWeather) this.stirWeather(c);
    this.introduceField();
  },
  /** The lines of those who have something to say about the field that is up (fieldIntro). */
  introduceField(): void {
    for (const c of this.allActive()) {
      const line = c.fainted ? undefined : c.hooks.fieldIntro, key = `intro ${c.ability}`;
      if (!line || c.firstTimeDone.has(key)) continue;
      c.firstTimeDone.add(key);
      this.msg(line.replaceAll("{name}", c.name));
    }
  },
  /** What c's Crest does as c comes in; late: the part that waits for the others coming in at the same time. */
  crestEntry(c: BattleCreature, late: boolean): void {
    const extra = c.secondHooks.onSwitchIn, si = c.crest?.hooks?.onSwitchIn, id = c.secondAbility;
    if (extra && id && !!extra.afterOthers === late) this.entryEffects(c, extra, id, this.data.abilities.get(id)?.name ?? id, true);
    if (si && !!si.afterOthers === late && !c.fainted) this.entryEffects(c, si, c.crestName, c.crestName, true);
    if (!late && c.hooks.stances) this.enterStance(c, "attack");
  },
  /** The holder of `stances` goes into one of them: what the old one did to its stats goes, what the new one does comes. */
  enterStance(c: BattleCreature, to: "attack" | "guard"): void {
    const s = c.hooks.stances, was = c.stance;
    if (!s || was === to || c.fainted) return;
    c.stance = to;
    this.msg((s.messages?.[to] ?? (to === "attack" ? "{name} took an attacking stance!" : "{name} took a defensive stance!")).replaceAll("{name}", c.name));
    const change: Partial<Record<BoostKey, number>> = { ...s[to] };
    if (was) for (const [k, n] of Object.entries(s[was]) as [BoostKey, number][]) change[k] = (change[k] ?? 0) - n;
    this.boost(c, change);
  },
  /** The holder of modeByCategory becomes what an attack of this category makes it. */
  takeMode(c: BattleCreature, category: string, quiet = false): void {
    const m = c.hooks.modeByCategory;
    if (!m || c.fainted || (category !== "physical" && category !== "special") || c.mode === category) return;
    const swapped = c.mode === "physical", t = m[category];
    c.mode = category;
    if (m.trades && swapped !== (category === "physical")) {
      const [a, b] = m.trades, was = c.stats[a];
      c.stats = { ...c.stats, [a]: c.stats[b], [b]: was };
      c.rawStatsChanged = true;
    }
    if (c.typesSettled || (c.types.length === 1 && c.types[0] === t)) return;
    c.setTypes([t]);
    if (!quiet) this.msg(`[${this.hookName(c, "modeByCategory")}] ${c.name} became the ${t} type!`);
  },
  /** onSwitchIn of an ability or a Crest, called `name`; id: what its once-only parts are remembered by. */
  entryEffects(c: BattleCreature, si: NonNullable<AbilityHooks["onSwitchIn"]>, id: string, name: string, entering: boolean): void {
    if (si.when && !this.condOk(c, si.when)) return;
    if (si.oncePerEntry) { if (c.entryDone.has(id)) return; c.entryDone.add(id); }
    const first = si.firstTime && !c.firstTimeDone.has(id) ? si.firstTime : undefined;
    if (first) c.firstTimeDone.add(id);
    const foeStats = addStats(si.foeStats, first?.foeStats), selfStats = addStats(si.selfStats, first?.selfStats);
    const turns = si.turns;
    if (si.clearWeather && this.weather) { this.msg(si.clearWeather.replaceAll("{name}", c.name)); this.weather = null; this.syncWeatherTypes(); }
    if (si.setWeather) this.setWeather(si.setWeather, turns, c);
    if (si.setTerrain && !this.fieldIs([si.setTerrain])) this.setTerrain(si.setTerrain, turns, c);
    if (si.setPseudo) this.setPseudo(si.setPseudo, turns, false, si.allowRefresh ?? true);
    if (foeStats) for (const f of this.foeSide(c).active) {
      if (!f || f.fainted) continue;
      if (f.substituteHp > 0) { this.msg(`It doesn't affect ${f.name}...`); continue; }
      const fh = this.defHooks(c, f), scares = (foeStats.atk ?? 0) < 0;
      let fs = foeStats;
      const atk0 = f.boosts.atk;
      if (scares && (fh.intimidateReversed || fh.intimidateImmune)) {
        const { atk: _atk, ...rest } = fs;
        fs = rest;
        this.msg(`[${this.abilityName(f)}] ${fh.intimidateReversed ? `${f.name} stood its ground!` : `${f.name}'s Attack was not lowered!`}`);
        if (fh.intimidateReversed) this.boost(f, fh.intimidateReversed);
      }
      if (Object.keys(fs).length) this.boost(f, fs, c);
      if (fh.onIntimidated && scares && f.boosts.atk < atk0 && !f.fainted) this.boost(f, fh.onIntimidated);
      const orb = this.heldOf(f)?.onIntimidatedStats;
      // also when an ability kept the Attack up, but not if it couldn't go any lower or the holder can't get faster
      if (orb && scares && f.boosts.spe < 6 && atk0 !== ((fh.statChangeMultiplier ?? 1) < 0 ? 6 : -6)) {
        this.msg(`${f.name} used its ${this.data.getItem(f.item!).name}!`);
        f.item = null;
        this.boost(f, orb);
      }
    }
    if (si.message) this.msg(si.message.replaceAll("{name}", c.name).replaceAll("{ability}", name));
    if (selfStats) {
      this.boostMessages = si.selfStatsMessages ? { c, lines: si.selfStatsMessages } : null;
      try { this.boost(c, selfStats); } finally { this.boostMessages = null; }
    }
    if (si.clearScreens) {
      let any = false;
      for (const s of this.sides) for (const [id] of [...s.conditions]) if (this.data.sideConditions.get(id)?.damageReduction) { s.conditions.delete(id); any = true; }
      if (any) this.msg(`[${name}] All screens on the field were cleansed!`);
    }
    if (si.allyHealPercent) {
      const al = this.allyOf(c);
      if (al && al.hp < al.maxHp) { 
        this.heal(al, Math.floor(al.maxHp * si.allyHealPercent));
        this.msg((si.allyHealMessage ?? "{ally} drank down all the matcha that {name} made!").replaceAll("{name}", c.name).replaceAll("{ally}", al.name));
      }
    }
    if (si.anticipation) {
      const danger = this.foeSide(c).active.some((f) => f && !f.fainted && f.ref.moves.some((ms) => {
        const m = this.data.moves.get(ms.id);
        return !!m && m.category !== "status" && (m.fixedDamage?.kind === "ohko" || this.effectiveness(m.type, c) > 1);
      }));
      if (danger) this.msg(`[${name}] ${c.name} shuddered!`);
    }
    if (si.forewarn) {
      let best: { m: MoveDef; f: BattleCreature }[] = [], top = -1;
      for (const f of this.foeSide(c).active) if (f && !f.fainted) for (const ms of f.ref.moves) {
        const m = this.data.moves.get(ms.id);
        if (!m) continue;
        const pw = m.fixedDamage?.kind === "ohko" ? 150 : m.fixedDamage?.kind === "counter" ? 120 : m.category === "status" ? 0 : m.power || 80;
        if (pw > top) { top = pw; best = [{ m, f }]; } else if (pw === top) best.push({ m, f });
      }
      if (best.length) {
        const pick = best.length === 1 ? best[0] : best[randInt(this.rng, 0, best.length - 1)];
        this.msg(`[${name}] ${c.name} was alerted to ${pick.f.name}'s ${pick.m.name}!`);
      }
    }
    if (si.clearAllyBoosts) for (const pal of this.ownSide(c).active) {
      if (!pal || pal === c || pal.fainted || !Object.values(pal.boosts).some((v) => v !== 0)) continue;
      for (const k of Object.keys(pal.boosts) as BoostKey[]) pal.boosts[k] = 0;
      this.msg(`[${name}] ${pal.name}'s stat changes were removed!`);
    }
    if (si.allyVolatile) {
      const pal = this.allyOf(c);
      const av = si.allyVolatile;
      if (pal && !pal.fainted && !pal.volatiles.has(av.volatile) && (!av.allyAbilities || av.allyAbilities.includes(pal.ability))) {
        if (av.message) this.msg(av.message.replaceAll("{name}", c.name));
        this.addVolatile(c, pal, av.volatile);
      }
    }
    if (si.copyAllyBoosts) {
      const pal = this.allyOf(c);
      if (pal && !pal.fainted) this.copyBoostVolatiles(pal, c);
      if (pal && !pal.fainted && BOOST_KEYS.some((k) => pal.boosts[k] !== c.boosts[k])) {
        c.boosts = { ...pal.boosts };
        this.msg(`[${name}] ${c.name} copied ${pal.name}'s stat changes!`);
      }
    }
    if (si.frisk) for (const f of this.foeSide(c).active) if (f && !f.fainted && f.item) this.msg(`[${name}] ${c.name} frisked ${f.name} and found its ${this.data.items.get(f.item)?.name ?? f.item}!`);
    if (si.friskSteals && !c.item) for (const f of this.foeSide(c).active) if (f && !f.fainted && f.item && !c.item) this.stealItem(c, f);
    if (si.selfVolatile && !c.volatiles.has(si.selfVolatile)) this.addVolatile(c, c, si.selfVolatile);
    if (si.replaceType && !c.typesSettled && c.types.includes(si.replaceType.from)) {
      const { from, to } = si.replaceType;
      c.setTypes(c.types.map((t) => (t === from ? to : t)));
      this.msg(`[${name}] ${c.name} became the ${c.types.join("/")} type!`);
    }
    if (si.setSide && !this.ownSide(c).conditions.has(si.setSide.id)) this.bossSideChange(this.ownSide(c), si.setSide);
    if (si.selfStatus && !c.status && !this.statusImmune(c, si.selfStatus)) this.inflictStatus(c, si.selfStatus);
    const opener = si.useMove ?? (si.useFirstOf && c.ref.moves.find((m) => si.useFirstOf!.includes(m.id))?.id);
    if (opener && entering && this.data.moves.has(opener)) this.useExtra(c, this.data.getMove(opener));
    if (si.setRandomType) this.setRandomType(c);
    if (si.setType && !c.typesSettled && !(c.types.length === 1 && c.types[0] === si.setType)) {
      c.setTypes([si.setType]);
      this.msg(`[${name}] ${c.name} became the ${si.setType} type!`);
    }
    if (si.download) {
      const foes = this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
      if (foes.length) {
        const def = foes.reduce((n, f) => n + this.weighedStat(f, "def"), 0), spd = foes.reduce((n, f) => n + this.weighedStat(f, "spd"), 0);
        const dl = typeof si.download === "object" ? si.download : {};
        const n = dl.stages ?? 1;
        this.boost(c, dl.both ? { atk: n, spa: n } : def < spd ? { atk: n } : { spa: n });
      }
    }
    if (si.fortify) {
      const foes = this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted);
      if (foes.length) {
        const atk = foes.reduce((n, f) => n + this.stagedStat(f, "atk"), 0), spa = foes.reduce((n, f) => n + this.stagedStat(f, "spa"), 0);
        const fo = typeof si.fortify === "object" ? si.fortify : {};
        const n = fo.stages ?? 1;
        this.boost(c, fo.both ? { def: n, spd: n } : atk >= spa ? { def: n } : { spd: n });
      }
    }
    if (si.reflectsTypes && !c.typesSettled) {
      const foe = this.foeSide(c).active[this.ownSide(c).active.indexOf(c)];
      const taken = foe && !foe.fainted ? foe.types.filter((t) => this.data.typechart.types.includes(t) && !c.types.includes(t)) : [];
      if (taken.length) {
        c.setTypes([...c.types, ...taken]);
        c.reflected = taken;
        this.msg(`[${name}] ${c.name} reflects the ${taken.join("/")} type!`);
      }
    }
    if (si.countsAsMove && !this.fieldCounters.has(`by ${id}`)) {
      this.fieldCounters.set(`by ${id}`, 1);
      const move = this.data.getMove(si.countsAsMove);
      this.afterMoveField({ user: c, move, type: move.type, used: true, transition: this.fieldTransition(c, move, move.type) });
    }
    // only on really coming in, and only the foe straight across (Imposter)
    if (si.transform && entering) {
      const foe = this.foeSide(c).active[this.ownSide(c).active.indexOf(c)];
      if (foe) this.transformInto(c, foe, `[${name}] `);
    }
    if (si.trace) this.traceFoe(c);
  },
  /** randomWeather: another weather than the one that is up, among those the field lets in; it takes the place of any other. */
  stirWeather(c: BattleCreature): void {
    const rw = c.hooks.randomWeather!, open = Object.keys(rw.of).filter((id) => id !== this.weather?.id && this.data.weather.has(id) && !this.weatherBlocked(id));
    if (!open.length) return;
    const id = open[randInt(this.rng, 0, open.length - 1)];
    this.startWeather(id, rw.turns, rw.of[id].replaceAll("{name}", c.name));
  },
  /** castsDelayed: the holder's move is on its way to a foe that has none coming yet. */
  castDelayed(c: BattleCreature): void {
    const cd = c.hooks.castsDelayed!;
    for (const [slot, f] of this.foeSide(c).active.entries()) {
      if (!f || f.fainted || cd.notTypes?.some((t) => f.types.includes(t))) continue;
      if (this.futureAttacks.some((x) => x.auto && x.moveId === cd.move && x.side === f.side && x.slot === slot)) continue;
      this.futureAttacks.push({ side: f.side, slot, user: c, moveId: cd.move, type: this.data.getMove(cd.move).type, turns: cd.turns, auto: true });
      this.msg((cd.message ?? "{name} sent an attack at {foe} into the future!").replaceAll("{name}", c.name).replaceAll("{foe}", f.name));
      return;
    }
  },
  /** A tailwind on c's side sets off its ability (Wind Rider, Wind Power). */
  catchTailwind(c: BattleCreature): void {
    const tw = c.hooks.onAllyTailwind;
    if (tw?.stats) this.boost(c, tw.stats);
    if (tw?.volatile) this.addVolatile(c, c, tw.volatile);
  },
  /** Trace: copies a random foe's ability, if one of them has an ability that can be copied. */
  traceFoe(c: BattleCreature) {
    if (this.heldOf(c)?.abilityShield) return;
    const traceable = (id: string) => { const a = this.data.abilities.get(id); return !!a && (!a.hooks?.cantBeCopied || !!a.hooks.traceable); };
    const foes = this.foeSide(c).active.filter((f): f is BattleCreature => !!f && !f.fainted && traceable(f.ability));
    if (!foes.length) return;
    const foe = foes.length === 1 ? foes[0] : foes[randInt(this.rng, 0, foes.length - 1)];
    this.msg(`[${this.abilityName(c)}] ${c.name} traced ${foe.name}'s ${this.abilityName(foe)}!`);
    this.changeAbility(c, foe.ability);
    this.runSwitchInAbility(c);
  },
  /** A Trace that found nothing to copy keeps looking: whenever a creature comes in and after each action. */
  seekTraces() {
    for (const c of this.allActive()) if (!c.fainted && c.hooks.onSwitchIn?.trace && !this.arriving.includes(c)) this.traceFoe(c);
  },
  /** Volatiles that go along when stat changes are copied (critical-hit boosts: Transform, Psych Up, Costar). */
  copyBoostVolatiles(from: BattleCreature, to: BattleCreature) {
    const goes = (v: string) => !!this.data.volatiles.get(v)?.copiedWithBoosts;
    for (const [v] of [...to.volatiles]) if (goes(v)) { to.volatiles.delete(v); to.volatileSource.delete(v); to.critTyped.delete(v); }
    for (const [v] of from.volatiles) if (goes(v)) {
      const d = this.data.volatiles.get(v)!.duration;
      to.volatiles.set(v, typeof d === "number" ? d : -1);
      if (from.critTyped.has(v)) to.critTyped.add(v);
    }
  },
  /** c becomes a copy of t (Transform, Imposter); false when it can't. */
  transformInto(c: BattleCreature, t: BattleCreature, prefix = ""): boolean {
    if (c === t || c.transformed || t.transformed || t.ref.shadow || t.substituteHp > 0 || t.fainted || c.illusionOf || t.illusionOf) return false;
    if (c.terastallized === "Stellar" || (t.species.tera && (c.terastallized || t.terastallized))) return false;
    const hp = c.stats.hp, before = c.ability;
    c.preTransformForm = c.formId;
    c.formId = t.formId;
    c.stats = { ...t.stats, hp };
    c.rawStatsChanged = true;
    c.typeOverride = [...t.ownTypes];
    c.addedType = t.addedType;
    c.weatherTyped = false;
    this.changeAbility(c, t.ability);
    c.boosts = { ...t.boosts };
    c.timesHit = t.timesHit;
    this.copyBoostVolatiles(t, c);
    c.restoreMimicked();
    c.savedMoves = c.ref.moves;
    c.ref.moves = t.ref.moves.map((m) => ({ id: m.id, pp: Math.min(5, this.data.getMove(m.id).pp), maxPp: Math.min(5, this.data.getMove(m.id).pp) }));
    c.transformed = true;
    this.msg(`${prefix}${c.name} transformed into ${t.species.name}!`);
    if (c.ability !== before) this.runSwitchInAbility(c);
    return true;
  },
  /** setRandomType / randomTypeEachTurn: a random type from the type chart. */
  setRandomType(c: BattleCreature, tagged = true) {
    const pool = this.data.typechart.types;
    if (c.typesSettled || c.fainted || !pool.length) { if (!tagged) this.fail(); return; }
    const t = pool[randInt(this.rng, 0, pool.length - 1)];
    c.setTypes([t]);
    this.msg(`${tagged ? `[${this.abilityName(c)}] ` : ""}${c.name} became the ${t} type!`);
  },
  /** fixedAltMode: puts the holder in its second mode and form. */
  holdAltMode(c: BattleCreature) {
    if (c.fainted || c.terastallized) return;
    c.altMode = true;
    const mf = c.hooks.altModeForm ? c.resolveForm(c.hooks.altModeForm) : null;
    if (mf && mf !== c.formId && !c.megaEvolved) c.changeForm(mf, false);
  },
  /** An ability's onBounce stat changes, after it bounced a move back. */
  bounceBoost(c: BattleCreature) {
    const ob = c.hooks.onBounce;
    if (!ob || this.hasVolatileWith(c, (d) => !!d.reflectsStatusMoves)) return;
    if (ob.message) this.msg(ob.message.replaceAll("{name}", c.name));
    this.boost(c, ob.stats);
  },
  /** Moves that turn into others for the rest of the battle, with the PP they have left. */
  swapMoves(c: BattleCreature, swap: Record<Id, Id> | undefined): void {
    for (const [i, slot] of c.ref.moves.entries()) {
      const to = swap?.[slot.id];
      if (!to || !this.data.moves.has(to)) continue;
      c.mimicked.push({ index: i, slot, keepPp: true });
      c.ref.moves[i] = { ...slot, id: to };
    }
  },
  /** Forms taken on entry from the held item, then the ability (an ability adopted from the item's form counts). */
  applyEntryForms(c: BattleCreature) {
    for (const pick of [() => this.heldOf(c)?.entryForm, () => c.hooks.entryForm]) {
      const ef = pick();
      if (!ef || c.megaEvolved || c.transformed) continue;
      const id = c.resolveForm(ef.form);
      if (!id) continue;
      const changed = id !== c.formId;
      if (changed) c.settleForm(id, !!ef.adoptAbility);
      this.swapMoves(c, ef.moveSwap);
      if (changed && ef.message && !c.entryFormAnnounced) { c.entryFormAnnounced = true; this.msg(ef.message.replaceAll("{name}", c.name)); }
    }
  },
  /** Gulp Missile's form: the catch's form while it holds one, the base form otherwise. */
  gulpForm(c: BattleCreature) {
    if (!c.hooks.gulpMissile || c.megaEvolved || c.fainted) return;
    const key = c.gulpCatch ? c.gulpCatch.form : "base";
    const id = key ? c.resolveForm(key) : null;
    if (id && id !== c.formId) c.changeForm(id, false);
  },
  /** A decoy ability's form: brokenForm once the decoy is used, the base form otherwise. */
  decoyForm(c: BattleCreature) {
    const dc = c.hooks.decoy;
    if (!dc?.brokenForm || c.megaEvolved || c.fainted) return;
    const id = c.resolveForm(c.decoyUsed ? dc.brokenForm : "base");
    if (id && id !== c.formId) c.changeForm(id, false);
  },
  /** A broken decoy comes back when its weather starts, or when the holder comes in during it (Ice Face). */
  restoreDecoy(c: BattleCreature) {
    const dc = c.hooks.decoy;
    if (!dc?.restoreInWeather || !c.decoyUsed || c.fainted || !this.activeWeather || !dc.restoreInWeather.includes(this.activeWeather.id)) return;
    c.decoyUsed = false;
    this.msg(`[${this.abilityName(c)}] ${c.name} restored its ${this.abilityName(c)}!`);
    this.decoyForm(c);
  },
  /** How much Liquid Ooze multiplies the drain it turns into damage (a number on drainHurts; 1 otherwise). */
  /** Whoever would drain c is hurt instead (Liquid Ooze). */
  oozeHurts(drainer: BattleCreature, c: BattleCreature, amount: number) {
    this.msg(`${drainer.name} sucked up the liquid ooze!`);
    this.applyDamage(drainer, Math.max(1, Math.floor(amount * (typeof c.hooks.drainHurts === "number" ? c.hooks.drainHurts : 1))), { indirect: true });
  },
  /** Gulp Missile: one of its moves makes the holder catch something (if its mouth is empty). */
  takeGulpCatch(user: BattleCreature, move: MoveDef) {
    const g = user.hooks.gulpMissile;
    if (!g || user.gulpCatch || !g.moves.includes(move.id)) return;
    const pick = g.catches.find((x) => x.minHpPercent === undefined || user.hp > user.maxHp * x.minHpPercent);
    if (!pick) return;
    user.gulpCatch = pick;
    if (pick.catchMessage) this.msg(pick.catchMessage.replaceAll("{name}", user.name));
    this.gulpForm(user);
  },
  /** Gulp Missile: the holder was hit, so it spits its catch at the attacker. */
  spitGulpCatch(user: BattleCreature, target: BattleCreature) {
    const g = target.gulpCatch;
    if (!g || user.fainted || !user.isActive || target.locked?.invulnerable) return;
    target.gulpCatch = null;
    this.gulpForm(target);
    const pct = g.damagePercent * (g.damageType ? this.effectiveness(g.damageType, user) : 1);
    if (!user.hooks.magicGuard && pct > 0) {
      this.msg(`[${this.abilityName(target)}] ${user.name} was hurt!`);
      this.applyDamage(user, Math.max(1, Math.floor(user.maxHp * pct)), { indirect: true });
    }
    if (user.fainted) return;
    if (g.stats) this.boost(user, g.stats, target);
    if (g.status && !user.status && !this.statusShield(user, g.status, target) && !this.statusImmune(user, g.status, target)) this.inflictStatus(user, g.status, target);
  },
  /** becomeHitType (Color Change): after a move's last hit the target takes the move's type, unless it already has it. */
  takeHitType(target: BattleCreature, type: string) {
    if (!target.hooks.becomeHitType || target.fainted || target.typesSettled || type === "???" || type === "Stellar" || target.types.includes(type)) return;
    target.setTypes([type]);
    this.msg(`[${this.abilityName(target)}] ${target.name} became the ${type} type!`);
  },
  /** Moody: a random stat that can still rise goes up 2, then a different one that can still fall goes down 1. */
  moody(c: BattleCreature) {
    const keys = ["atk", "def", "spa", "spd", "spe"] as const;
    const ups = keys.filter((k) => c.boosts[k] < 6);
    const up = ups.length ? ups[randInt(this.rng, 0, ups.length - 1)] : null;
    const downs = keys.filter((k) => k !== up && c.boosts[k] > -6);
    const down = downs.length ? downs[randInt(this.rng, 0, downs.length - 1)] : null;
    const st: Partial<Record<BoostKey, number>> = {};
    if (up) st[up] = 2;
    if (down) st[down] = -1;
    if (up || down) this.boost(c, st);
  },
});
