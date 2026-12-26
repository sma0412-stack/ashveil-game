/** Who is on the field: switching, being dragged out, entry effects, replacements, and Mega Evolution, Terastallization and Z-Moves. */
import { displayName } from "../core/creature";
import { randInt } from "../core/rng";
import type { Id, MoveDef } from "../core/types";
import { BattleCreature } from "./creature";
import type { Exit, Side, SideId } from "./types";
import { pickReplacement } from "./ai";
import { part } from "./util";

export const switching = part({
  runDrags() {
    const by = this.dragger, mover = this.currentMoveUser, ignorer = this.abilityIgnorer;
    this.dragger = null;
    for (const c of this.pendingDrags.splice(0)) {
      if (this.ended || c.fainted || !c.isActive) continue;
      if (this.opts.wild) { this.msg(`${c.name} was blown away!`); this.fled = true; this.finish(); return; }
      const bench = this.benchOf(c);
      if (!bench.length) continue;
      const side = this.sides[c.side], to = bench[randInt(this.rng, 0, bench.length - 1)];
      this.msg(`${c.name} was dragged out!`);
      if (by) this.currentMoveUser = this.abilityIgnorer = by;
      try { this.doSwitch(side, side.active.indexOf(c), to); } finally { this.currentMoveUser = mover; this.abilityIgnorer = ignorer; }
    }
  },
  /**
   * Carries out the waiting switches: whoever is dragged out first, then the others in order. True if the player still has to say who
   * comes in (`awaiting`): then the caller stops, and `replace` goes on from there.
   */
  runExits(): boolean {
    this.runDrags();
    while (this.pendingEjects.length) {
      const x = this.pendingEjects.shift()!, h = x.holder;
      if (this.ended || h.fainted || !h.isActive || !this.foeSide(h).party.some((p) => p.able)) continue;
      if (this.opts.wild && h.side === 1 && (x.how === "ability" || x.fleesWild)) {
        this.msg(x.how === "ability" ? `[${this.abilityName(h)}] ${h.name} fled!` : `${h.name} fled!`);
        this.fled = true;
        this.finish();
        return false;
      }
      const bench = this.benchOf(h);
      if (!bench.length) continue;
      if (x.how === "ability") this.msg(`[${this.abilityName(h)}] ${h.name} retreated!`);
      const picked = x.to !== undefined && bench.includes(x.to);
      if (!picked && h.mine && this.opts.asksWhoComesIn) { this.awaiting = x; return true; }
      this.leave(x, picked ? x.to! : this.nextIn(h.side, h.team, bench));
    }
    return false;
  },
  /** Who comes in when nobody is asked: the other trainers' own choice, the player's first in line. */
  nextIn(side: SideId, team: number, bench: number[]): number {
    return side || team ? pickReplacement(this, side, bench, this.sides[side].teams[team].trainer?.aiTier ?? 0) : bench[0];
  },
  /** An exit carried out: the creature at `to` takes the leaver's place, unless Pursuit takes the leaver down on its way. */
  leave(x: Exit, to: number): void {
    const h = x.holder, side = this.sides[h.side], slot = side.active.indexOf(h);
    if (!x.pass) this.pursue(h);
    if (this.ended || h.fainted || side.active[slot] !== h) return;
    this.doSwitch(side, slot, to, x.pass ?? false);
  },
  onEntry(c: BattleCreature) { this.arrive([c]); },
  raisePrize(by: string, times: number): void {
    if (this.prizeRaisedBy.has(by)) return;
    this.prizeRaisedBy.add(by);
    this.prizeMultiplier *= times;
  },
  /** Creatures that come out at the same moment: each one's hazards and ability in order of speed, then what waits for all of them. */
  arrive(list: BattleCreature[]): void {
    const order = [...list].sort((a, b) => this.speed(b) - this.speed(a));
    for (const c of order) { c.isActive = true; c.moveActions = 0; this.stillStirred(c); }
    this.arriving = [...order];
    const hp: number[] = [];
    const before = this.betweenMoves;
    this.betweenMoves = true;
    for (const c of order) {
      this.arriving = this.arriving.filter((o) => o !== c);
      hp.push(this.comeIn(c));
    }
    this.betweenMoves = before;
    for (const c of order) if (!c.fainted) {
      if (c.abilityHooks.onSwitchIn?.afterOthers) this.runSwitchInAbility(c, true);
      this.crestEntry(c, true);
    }
    for (const c of order) if (!c.fainted) this.fieldSwitchIn(c);
    this.seekTraces();
    this.activationItems();
    for (const c of order) if (c.boss && !c.bossEntryDone && !c.fainted) {
      c.bossEntryDone = true;
      if (c.boss.helpers?.from === "start") this.callers.push({ c, counts: false });
      if (c.boss.helpers?.from === "turnEnd") c.nextCall = this.turn + 1;
      if (c.boss.onEntry) this.applyBossEffect(c, c.boss.onEntry);
    }
    if (!this.openingEntries) {
      this.settleBoosts();
      this.update(); // a berry can keep it above the half at which it would leave again
    }
    order.forEach((c, i) => this.exitIfHurt(c, hp[i]));
  },
  /** A creature whose Crest draws on its friends adds a share of their stats to its own until it leaves. */
  drawOnParty(c: BattleCreature): void {
    const from = c.crest?.stats?.fromParty;
    if (!from || c.transformed) return;
    const add = { ...c.stats };
    for (const o of this.comrades(c)) if (o !== c && o.able) for (const k of ["atk", "def", "spa", "spd", "spe"] as const) add[k] += Math.floor((o.stats[k] * Math.round(from.part * 100)) / 100);
    c.stats = add;
    c.rawStatsChanged = true;
    this.msg(from.message.replaceAll("{name}", c.name));
  },
  /** One creature's own entry, up to its ability. Returns the HP it came in with. */
  comeIn(c: BattleCreature): number {
    this.applyEntryForms(c);
    const coin = c.side === 0 && c.item ? this.data.items.get(c.item)?.held?.prizeMultiplier : undefined;
    if (coin) this.raisePrize("item", coin);
    this.drawOnParty(c);
    if (c.hooks.modeByCategory && c.ref.moves[0]) this.takeMode(c, this.data.getMove(c.ref.moves[0].id).category);
    if (c.hooks.typeFromItem) { const it = this.itemTypeFor(c, c.hooks.typeFromItem); if (it) c.setTypes([it]); }
    const hwSlot = this.sides[c.side].active.indexOf(c);
    const hw = this.healingWishes.find((w) => w.side === c.side && w.slot === hwSlot);
    if (hw && (hw.hpOnly || c.hp < c.maxHp || c.status || (hw.restorePp && c.ref.moves.some((m) => m.pp < m.maxPp)))) {
      this.healingWishes.splice(this.healingWishes.indexOf(hw), 1);
      const hurt = c.hp < c.maxHp;
      c.hp = c.maxHp;
      if (!hw.hpOnly) c.status = null;
      if (hw.restorePp) for (const m of c.ref.moves) m.pp = m.maxPp;
      if (!hw.hpOnly || hurt) this.msg(hw.message.replace(/\{name\}/g, c.name));
      if (hw.stats) this.boost(c, hw.stats);
    }
    const hpOnEntry = c.hp;
    this.noteMatchups();
    const side = this.ownSide(c);
    for (const [hz, layers] of this.heldOf(c)?.hazardImmune || this.openingEntries ? [] : side.hazards) {
      const def = this.data.hazards.get(hz);
      let hto: { type: string; message?: string; hitsAirborne?: boolean } | undefined;
      for (const p of this.fieldParts()) hto = p.mods.hazardTypes?.[hz] ?? hto;
      const vh = this.fieldParts().find((p) => p.mods.vanishingHazards?.hazards.includes(hz))?.mods.vanishingHazards;
      if (vh) { side.hazards.delete(hz); if (vh.message) this.msg(vh.message); continue; }
      if (!def || (def.groundedOnly && !this.isGrounded(c) && !hto?.hitsAirborne)) continue;
      if (this.swallowedHazard(hz)) continue;
      if (def.absorbedByTypes?.some((t) => c.types.includes(t)) && this.isGrounded(c) && !this.fieldParts().some((p) => p.mods.unabsorbedHazards?.includes(hz))) {
        side.hazards.delete(hz);
        this.msg(`${c.name} absorbed the ${def.name}!`);
        continue;
      }
      let pct = 0, hurtMsg = `${c.name} was hurt by ${def.name}!`;
      if (def.kind === "typeScaled") {
        let ht = def.type ?? "";
        for (const p of this.fieldParts()) {
          const o = p.mods.hazardTypes?.[hz];
          if (o) { ht = this.cycleResolve(o.type) ?? ht; if (o.message) hurtMsg = o.message.replaceAll("{name}", c.name); }
        }
        pct = (def.basePercent ?? 0) * this.effectiveness(ht, c);
      } else {
        pct = def.layerPercents?.[Math.min(layers, def.layerPercents.length) - 1] ?? 0;
        if (hto) {
          const ht = this.cycleResolve(hto.type);
          if (ht) pct *= this.effectiveness(ht, c);
          if (hto.message) hurtMsg = hto.message.replaceAll("{name}", c.name);
        }
      }
      for (const p of this.fieldParts()) pct *= p.mods.hazardMultipliers?.[hz] ?? 1;
      const dmg = Math.floor(c.maxHp * pct);
      if (dmg > 0 && !c.hooks.magicGuard) { this.msg(hurtMsg); this.applyDamage(c, dmg, { indirect: true }); }
      if (c.fainted) return hpOnEntry;
      const st = def.statusByLayer?.[Math.min(layers, def.statusByLayer.length) - 1];
      // the setter's side counts as the source, so Safeguard and Mist block these and Defiant reacts
      const foes = this.foeSide(c).active;
      const setter = this.currentMoveUser?.side === 1 - c.side ? this.currentMoveUser : foes.find((f) => f && !f.fainted) ?? foes.find((f) => f) ?? undefined;
      if (st && !c.status && !this.statusShield(c, st, setter) && !this.statusWarded(c, st, setter) && !this.statusImmune(c, st)) this.inflictStatus(c, st);
      let hzBoosts = def.boosts;
      for (const p of this.fieldParts()) hzBoosts = p.mods.hazardBoosts?.[hz] ?? hzBoosts;
      if (hzBoosts) this.boost(c, hzBoosts, setter);
    }
    for (const p of this.fieldParts()) for (const rule of p.mods.onSwitchIn ?? []) {
      this.applyFieldRule(rule, p.field.name, [c]);
      if (c.fainted) return hpOnEntry;
    }
    const role = this.roleOf(c);
    if (role) {
      if (role.message) this.msg(role.message.replaceAll("{name}", c.name));
      if (role.stats) this.boost(c, role.stats);
      if (c.fainted) return hpOnEntry;
    }
    const wild = c.side === 1 && this.opts.wild ? this.heldOf(c)?.wildEntry : undefined;
    if (wild) {
      this.boostMessages = { c, lines: Object.fromEntries(Object.keys(wild.stats).map((k, i) => [k, i ? "" : wild.message])) };
      try { this.boost(c, wild.stats, undefined, false, true); } finally { this.boostMessages = null; }
    }
    this.checkThreshold(c, "entry"); // two-way HP forms settle on entry
    const melt = c.hooks.decoy?.meltsOnEntry;
    if (melt && !c.decoyUsed && !c.fainted) {
      c.decoyUsed = true;
      this.msg(melt.replace(/\{name\}/g, c.name));
    }
    if (c.decoyUsed) { this.decoyForm(c); this.restoreDecoy(c); }
    if (c.heroic && c.hooks.heroForm && !c.megaEvolved) {
      const h = c.resolveForm(c.hooks.heroForm.form);
      if (h && h !== c.formId) c.changeForm(h, false);
      if (!c.heroAnnounced) { c.heroAnnounced = true; this.msg(`[${this.abilityName(c)}] ${c.hooks.heroForm.message.replaceAll("{name}", c.name)}`); }
    }
    if (!c.abilityHooks.onSwitchIn?.afterOthers) this.runSwitchInAbility(c, true);
    if (!c.fainted) this.crestEntry(c, false);
    return hpOnEntry;
  },
  /** later: its entry waits for others that come in at the same time (`arriving`). */
  doSwitch(side: Side, slot: number, partyIndex: number, pass: boolean | "substitute" = false, later = false) {
    const incoming = side.party[partyIndex];
    if (!incoming || !incoming.able || incoming.isActive || incoming.team !== this.teamAt(side.id, slot)) return;
    const out = side.active[slot];
    if (out) {
      this.primalCheck(out); this.freeCarried(out, true); out.carriedBy = null;
      this.switchOutAbility(out);
      this.endGas(out, this.gasOf(out)); // the others' abilities start while it is still there
    }
    // Baton Pass: stat stages and passable volatiles (with who caused them) move to the replacement.
    const passes = (v: string) => pass === "substitute" ? !!this.data.volatiles.get(v)?.substitute : !!this.data.volatiles.get(v)?.passable;
    const kept = pass && out ? {
      boosts: pass === "substitute" ? {} : { ...out.boosts }, sub: out.substituteHp,
      vols: [...out.volatiles].filter(([v]) => passes(v)),
      src: [...out.volatileSource].filter(([v]) => passes(v)),
      crit: [...out.critTyped].filter(passes), trick: pass === "substitute" ? null : out.statTrick,
    } : null;
    if (out) {
      const outName = out.name;
      this.cancelMove(out); // also if it is dragged back in this turn
      this.releaseHeld(out);
      out.resetOnSwitchOut();
      this.msg(`${outName} was withdrawn.`);
    }
    side.active[slot] = incoming;
    this.disguise(incoming);
    this.msg(`${incoming.name} was sent out!`);
    if (kept) {
      Object.assign(incoming.boosts, kept.boosts);
      for (const [v, n] of kept.vols) incoming.volatiles.set(v, n);
      for (const [v, s] of kept.src) incoming.volatileSource.set(v, s);
      for (const v of kept.crit) incoming.critTyped.add(v);
      if (kept.trick) this.tradeStats(incoming, kept.trick);
      if (incoming.volatiles.has("substitute")) incoming.substituteHp = kept.sub;
    }
    if (later) this.arriving.push(incoming); else this.onEntry(incoming);
  },
  /** Everyone who has called for help gets it, if there is any left and room for it. */
  callHelp(): void {
    for (const { c, counts } of this.callers.splice(0)) if (!this.ended && !c.fainted) this.summon(c, counts);
  },
  /** c could call a helper now: one is left, and none is out yet. */
  helpReady(c: BattleCreature): boolean {
    const h = c.boss?.helpers, pool = this.opts.helpers?.[c.partyIndex];
    return !!h && !!pool?.length && (h.limit === 0 || c.helpersCame < (h.limit ?? pool.length)) && !this.ownSide(c).party.some((o) => o.helper && o.able);
  },
  /** A boss calls, and the next of its helpers comes out beside it. counts: the turn going on is the first of the wait for the next call. */
  summon(c: BattleCreature, counts: boolean): void {
    const h = c.boss!.helpers!, side = this.ownSide(c);
    if (h.every && !c.nextCall) c.nextCall = this.turn + h.every - (counts ? 1 : 0);
    if (!this.helpReady(c)) return;
    // a place nobody will be sent to; in a single battle one is made
    const wanted = this.gaps(side.id);
    let at = side.active.findIndex((o, i) => (!o || o.fainted) && o !== c && !wanted.includes(i));
    if (at < 0 && side.active.length === 1) at = 1;
    if (at < 0) return;
    const pool = this.opts.helpers![c.partyIndex]!, from = pool[c.helpersCame % pool.length];
    const come = new BattleCreature(this.data, { ...from, moves: from.moves.map((m) => ({ ...m })) }, side.id, side.party.length, [], c.team);
    come.helper = true;
    this.tie(come);
    c.helpersCame++;
    const gone = side.active[at];
    if (gone) gone.resetOnSwitchOut();
    side.party.push(come);
    side.active[at] = come;
    this.disguise(come);
    this.msg((h.message ?? "{name} called for help! {helper} appeared!").replaceAll("{name}", c.name).replaceAll("{helper}", come.name));
    this.onEntry(come);
    this.settleBoosts();
    this.checkEnd();
  },
  /** What a creature that leaves was doing to the others ends with it (binding, Mean Look, infatuation). */
  releaseHeld(gone: BattleCreature) {
    for (const o of this.allActive()) for (const [v, src] of [...o.volatileSource]) {
      if (o === gone || src.c !== gone || !(v === "infatuation" || this.data.volatiles.get(v)?.endsWhenSourceLeaves)) continue;
      o.volatiles.delete(v);
      o.volatileSource.delete(v);
    }
  },
  /** Whether this creature may Terastallize now: once per trainer per battle, not with a Mega Stone or Z-Crystal to use. */
  canTera(c: BattleCreature): boolean {
    const allowed = c.team ? !!this.opts.aiTerastallizesAll || !!this.teamOf(c).trainer?.party.some((m) => m.terastallize) : !!this.opts.teraAllowed?.[c.side];
    if (c.terastallized || c.fainted || c.noChoice || !allowed || this.teamOf(c).teraUsed || !this.validMoves(c).length) return false;
    if (c.transformed && c.species.tera) return false; // a copy of a creature with Tera rules of its own
    const it = c.item ? this.data.items.get(c.item) : undefined;
    return !it?.zCrystal && !this.canMega(c);
  },
  /** The trainer means to Terastallize this creature (its party slot is marked `terastallize`). */
  teraPlanned(c: BattleCreature): boolean {
    return !!this.opts.aiTerastallizesAll || !!this.trainerMon(c)?.terastallize;
  },
  terastallize(c: BattleCreature) {
    if (!this.canTera(c)) return;
    if (c.illusionOf && this.data.getSpecies(c.illusionOf.speciesId).tera) this.breakIllusion(c);
    const own = c.transformed ? undefined : c.species.tera, before = c.ability;
    c.terastallized = c.teraType;
    this.teamOf(c).teraUsed = true;
    this.msg(`${c.name} Terastallized into the ${c.terastallized} type!`);
    const form = own?.form ? c.resolveForm(own.form) : null;
    if (form && form !== c.formId) { c.settleForm(form, true); this.msg(`${c.name} changed to ${c.species.name}!`); }
    // a creature that switches between modes stays in the one it is in (Hunger Switch)
    else if (c.altMode && !c.transformed) c.homeForm = c.formId;
    if (own?.ability) c.ability = c.baseAbility = own.ability;
    if (c.ability !== before) this.runSwitchInAbility(c);
    const ot = c.hooks.onTerastallize;
    if (ot?.clearWeather && this.weather) { this.weather = null; this.msg(`[${this.abilityName(c)}] The weather disappeared!`); }
    if (ot?.clearTerrain && this.terrain) { this.endField(); }
    if (ot?.selfStats) this.boost(c, ot.selfStats);
    this.syncWeatherTypes();
    this.settleBoosts();
  },
  canMega(c: BattleCreature): Id | null {
    if (c.megaEvolved || c.transformed || c.noChoice || !this.validMoves(c).length) return null;
    const item = c.item ? this.data.items.get(c.item) : undefined, team = this.teamOf(c), ms = item?.megaStone;
    // a creature in a stance/threshold form can still mega evolve from its base species
    const pair = ms ? [ms, ...(ms.others ?? [])].find((p) => String(p.baseForm) === c.formId || String(p.baseForm) === c.ref.speciesId) : undefined;
    if (ms && pair && !(ms.burst ? team.burstUsed : team.megaUsed)) return String(pair.megaForm);
    if (team.megaUsed || item?.zCrystal) return null;
    return this.data.getSpecies(c.ref.speciesId).altForms.find((f) => c.ref.moves.some((m) => m.id === this.data.species.get(f)?.requiredMove)) ?? null;
  },
  /** Mega Evolution, or the Ultra Burst of a creature holding the crystal for it. */
  megaEvolve(c: BattleCreature) {
    const form = this.canMega(c);
    if (!form) return false;
    const ms = c.item ? this.data.items.get(c.item)?.megaStone : undefined, team = this.teamOf(c), gas = this.gasOf(c);
    if (ms?.burst) this.msg(`Bright light is about to burst out of ${c.name}!`);
    c.settleForm(form, true, false);
    c.megaEvolved = true;
    if (ms?.burst) team.burstUsed = true; else team.megaUsed = true;
    this.msg(ms?.burst ? `${c.name} regained its true power through Ultra Burst!` : `${c.name} mega evolved into ${c.species.name}!`);
    this.swapMoves(c, ms?.moveSwap);
    if (!this.gasOf(c)) this.endGas(c, gas);
    this.runSwitchInAbility(c);
    this.settleBoosts();
    return true;
  },
  /** Trapping volatiles keep a creature in; Ghost types get out unless a trapsFoes ability catches ghosts. */
  canSwitchOut(c: BattleCreature): boolean {
    if (c.commanding || c.commandedBy || c.carriedBy) return false;
    if (this.heldOf(c)?.ignoresTrapping) return true;
    const ghost = c.types.includes("Ghost");
    if (!ghost) {
      if ([...this.pseudo.keys()].some((id) => this.data.pseudo.get(id)?.preventsSwitching)) return false;
      if (c.volatiles.has("trapped") || this.hasVolatileWith(c, (d) => !!d.trapsHolder)) return false;
    }
    return !this.foeSide(c).active.some((f) => {
      const tf = f && !f.fainted ? f.hooks.trapsFoes : undefined;
      return !!tf && (!ghost || !!tf.ghosts) && (!tf.status || c.status === tf.status) && (!tf.types || tf.types.some((t) => c.types.includes(t)))
        && (!tf.groundedOnly || this.isGrounded(c)) && (!tf.exceptAbility || !c.hasWorking(tf.exceptAbility));
    });
  },
  /** A creature whose ability makes it leave (Emergency Exit) once its HP has fallen past the mark since it was `before`. */
  exitIfHurt(c: BattleCreature, before: number, by?: BattleCreature) {
    const so = c.hooks.switchOutBelow;
    if (!so || c.fainted || !c.isActive || before <= c.maxHp * so || c.hp > c.maxHp * so) return;
    if (this.pendingDrags.includes(c) || this.pendingEjects.some((p) => p.holder === c) || !(this.benchOf(c).length || (this.opts.wild && c.side === 1))) return;
    // it takes the place of any other switch that was waiting
    this.pendingEjects = [{ holder: c, by, how: "ability" }];
  },
  /** Slots on `side` that hold a fainted creature while the trainer they belong to still has someone to send. */
  gaps(side: SideId): number[] {
    const s = this.sides[side], left = s.teams.map((_, t) => this.benchFor(side, t).length), slots: number[] = [];
    s.active.forEach((c, i) => {
      const t = this.teamAt(side, i);
      if ((!c || (c.fainted && !c.helper)) && left[t] > 0) { left[t] -= 1; slots.push(i); }
    });
    return slots;
  },
  /** The gaps somebody has to be asked about: on side 0 only the player's own, and also the slot a turn stopped for. */
  pendingReplacements(side: SideId): number[] {
    if (this.awaiting && side === this.awaiting.holder.side) return [this.sides[side].active.indexOf(this.awaiting.holder)];
    return this.gaps(side).filter((i) => side === 1 || !this.teamAt(0, i));
  },
  /** Party indexes of those who could be sent in for this trainer of the side: the first, unless told otherwise. */
  benchFor(side: SideId, team = 0): number[] {
    const s = this.sides[side], called: number[] = []; // a switch still to come this turn has already called for them
    for (const q of this.turnQueue ? this.turnQueue.slice(this.turnPos + 1) : []) if (q.a.kind === "switch" && q.side === s && !q.c.fainted && s.active[q.a.slot] === q.c) called.push(q.a.partyIndex);
    return s.party.map((c, i) => i).filter((i) => s.party[i].team === team && s.party[i].able && !s.active.includes(s.party[i]) && !called.includes(i));
  },
  /** Those who could take c's place. */
  benchOf(c: BattleCreature): number[] { return c.helper ? [] : this.benchFor(c.side, c.team); },
  replace(side: SideId, slot: number, partyIndex: number) {
    const s = this.sides[side];
    const c = s.party[partyIndex];
    if (!c || !c.able || s.active.includes(c) || c.team !== this.teamAt(side, slot)) throw new Error("Invalid replacement");
    const x = this.awaiting;
    if (x) {
      if (side !== x.holder.side || s.active[slot] !== x.holder) throw new Error("Invalid replacement");
      this.awaiting = null;
      this.leave(x, partyIndex);
      this.goOn();
      return;
    }
    const old = s.active[slot];
    if (old) old.resetOnSwitchOut();
    s.active[slot] = c;
    this.triedToRun = false;
    this.disguise(c);
    this.msg(`${c.name} was sent out!`);
    this.arriving.push(c);
    this.fillGaps();
  },
  /**
   * Once the player has filled every gap of their own, the other trainers fill theirs, and everyone new comes in at the same time.
   * Whoever faints as it comes in leaves another gap: the others' are filled at once, the player is asked again.
   */
  fillGaps(): void {
    while (!this.ended && !this.pendingReplacements(0).length) {
      const side: SideId = this.gaps(0).length ? 0 : 1, gaps = this.gaps(side);
      if (gaps.length) {
        const team = this.teamAt(side, gaps[0]), to = this.nextIn(side, team, this.benchFor(side, team));
        if (side === 1 && this.mayShift()) {
          const next = this.sides[1].party[to];
          this.offer = { slot: gaps[0], to, name: displayName(this.data, this.looksLike(next) ?? next.ref) };
          return;
        }
        this.replace(side, gaps[0], to);
        return;
      }
      if (!this.arriving.length) return;
      const list = this.arriving;
      this.arriving = [];
      this.arrive(list);
      if (this.runExits()) return;
      this.callHelp();
      this.checkEnd();
    }
  },
  /** Whether the player gets to switch before the opponent's next creature comes in: in single battles against one trainer. */
  mayShift(): boolean {
    const c = this.sides[0].active[0];
    return !!this.opts.offersShift && !this.formal && !this.opts.wild && !this.multi && !!c && !c.fainted && !this.arriving.length && c.locked?.kind !== "rampage" && this.benchFor(0).length > 0;
  },
  /** The player's answer to `offer`: whom to send in (party index), or null to leave everything as it is. */
  answerShift(to: number | null): void {
    const o = this.offer;
    if (!o) return;
    this.offer = null;
    if (to !== null && this.benchFor(0).includes(to)) this.doSwitch(this.sides[0], 0, to, false, true);
    this.replace(1, o.slot, o.to);
  },
  autoReplace(side: SideId) {
    for (const slot of this.pendingReplacements(side)) {
      const bench = this.benchFor(side, this.teamAt(side, slot));
      if (bench.length) this.replace(side, slot, bench[0]);
    }
  },
});
