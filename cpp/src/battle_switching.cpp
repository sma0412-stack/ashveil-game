/** Who is on the field: switching, being dragged out, entry effects, replacements, and Mega Evolution, Terastallization and Z-Moves. Mirrors src/battle/switching.ts. */
#include "battle_internal.h"

namespace ashveil {

// ======================================================================= entry / switching
void Battle::onEntry(BattleCreature& c) {
  c.isActive = true;
  c.moveActions = 0;
  applyEntryForms(c);
  if (truthy(get(c.hooks(), "typeFromItem"))) if (const json* it = get(heldOf(c), "itemType")) c.setTypes(std::vector<std::string>{it->get<std::string>()});
  {
    int hwSlot = -1;
    for (int k = 0; k < static_cast<int>(sides[c.side].active.size()); ++k) if (sides[c.side].active[k] == &c) hwSlot = k;
    auto hw = std::find_if(healingWishes.begin(), healingWishes.end(), [&](const HealingWish& w) { return w.side == c.side && w.slot == hwSlot; });
    bool ppMissing = false;
    if (hw != healingWishes.end()) for (const auto& m : c.ref->moves) if (m.pp < m.maxPp) ppMissing = true;
    if (hw != healingWishes.end() && (c.hp() < c.maxHp() || c.status() || (hw->restorePp && ppMissing))) {
      const HealingWish w = *hw;
      healingWishes.erase(hw);
      c.setHp(c.maxHp());
      c.setStatus(std::nullopt);
      if (w.restorePp) for (auto& m : c.ref->moves) m.pp = m.maxPp;
      msg(replaceAll(w.message, "{name}", c.name()));
      if (w.stats.is_object()) boost(c, w.stats);
    }
  }
  noteMatchups();
  Side& side = ownSide(c);
  if (!truthy(get(heldOf(c), "hazardImmune")) && !openingEntries) {
    for (const auto& [hz, layers] : side.hazards.snapshot()) {
      const json* def = data.hazards.find(hz);
      const json* hto = nullptr;
      for (const auto& p : fieldParts()) if (const json* o = get(get(p.mods, "hazardTypes"), hz)) hto = o;
      {
        const json* vh = nullptr;
        for (const auto& p : fieldParts()) if (const json* v = get(p.mods, "vanishingHazards"); v && jsonHas(get(v, "hazards"), hz)) { vh = v; break; }
        if (vh) { side.hazards.erase(hz); if (truthy(get(vh, "message"))) msg(str(get(vh, "message"))); continue; }
      }
      if (!def || (truthy(get(def, "groundedOnly")) && !isGrounded(c) && !truthy(get(hto, "hitsAirborne")))) continue;
      if (swallowedHazard(hz)) continue;
      if (const json* ab = get(def, "absorbedByTypes")) {
        bool absorbs = false;
        for (auto& t : *ab) if (c.hasType(t.get<std::string>())) absorbs = true;
        bool keep = false;
        for (const auto& p : fieldParts()) if (jsonHas(get(p.mods, "unabsorbedHazards"), hz)) keep = true;
        if (absorbs && isGrounded(c) && !keep) {
          side.hazards.erase(hz);
          msg(c.name() + " absorbed the " + str(get(def, "name")) + "!");
          continue;
        }
      }
      double pct = 0;
      std::string hurtMsg = c.name() + " was hurt by " + str(get(def, "name")) + "!";
      if (str(get(def, "kind")) == "typeScaled") {
        std::string ht = str(get(def, "type"));
        for (const auto& p : fieldParts()) if (const json* o = get(get(p.mods, "hazardTypes"), hz)) {
          std::string r = cycleResolve(str(get(o, "type")));
          if (!r.empty()) ht = r;
          if (const json* m = get(o, "message")) hurtMsg = replaceAll(m->get<std::string>(), "{name}", c.name());
        }
        pct = num(get(def, "basePercent"), 0) * effectiveness(ht, c);
      } else if (auto lp = get(def, "layerPercents")) {
        int idx = std::min(layers, static_cast<int>(lp->size())) - 1;
        pct = idx >= 0 && idx < static_cast<int>(lp->size()) ? (*lp)[idx].get<double>() : 0;
        if (hto) {
          const std::string ht = cycleResolve(str(get(hto, "type")));
          if (!ht.empty()) pct *= effectiveness(ht, c);
          if (const json* m = get(hto, "message")) hurtMsg = replaceAll(m->get<std::string>(), "{name}", c.name());
        }
      }
      for (const auto& p : fieldParts()) if (const json* hm = get(get(p.mods, "hazardMultipliers"), hz)) pct *= hm->get<double>();
      double dmg = jsFloor(c.maxHp() * pct);
      if (dmg > 0 && !truthy(get(c.hooks(), "magicGuard"))) { msg(hurtMsg); applyDamage(c, dmg, {true, nullptr}); }
      if (c.fainted()) return;
      // the setter's side counts as the source, so Safeguard and Mist block these and Defiant reacts
      BattleCreature* setter = nullptr;
      for (auto* f : foeSide(c).active) if (f && !f->fainted()) { setter = f; break; }
      if (const json* sbl = get(def, "statusByLayer"); sbl && sbl->is_array() && !sbl->empty()) {
        int idx = std::min(layers, static_cast<int>(sbl->size())) - 1;
        if (idx >= 0) {
          std::string st = (*sbl)[idx].get<std::string>();
          if (!st.empty() && !c.status() && statusShield(c, st, setter).empty() && !statusImmune(c, st, nullptr)) inflictStatus(c, st, nullptr);
        }
      }
      const json* bs = get(def, "boosts");
      for (const auto& p : fieldParts()) if (const json* o = get(get(p.mods, "hazardBoosts"), hz)) bs = o;
      if (bs) boost(c, *bs, setter);
    }
  }
  for (const auto& p : std::vector<FieldPart>(fieldParts()))
    if (const json* rules = get(p.mods, "onSwitchIn"))
      for (auto& rule : *rules) {
        applyFieldRule(rule, str(get(p.field, "name")), {&c});
        if (c.fainted()) return;
      }
  if (const json* role = roleOf(c)) {
    if (truthy(get(role, "message"))) msg(replaceAll(str(get(role, "message")), "{name}", c.name()));
    if (const json* st = get(role, "stats")) boost(c, *st);
    if (c.fainted()) return;
  }
  checkThreshold(c, 1);  // two-way HP forms settle on entry
  if (const json* melt = get(get(c.hooks(), "decoy"), "meltsOnEntry"); melt && !c.decoyUsed && !c.fainted()) {
    c.decoyUsed = true;
    msg(replaceAll(melt->get<std::string>(), "{name}", c.name()));
  }
  if (c.decoyUsed) decoyForm(c);
  if (const json* hf = get(c.hooks(), "heroForm"); hf && c.heroic && !c.megaEvolved) {
    auto h = c.resolveForm(str(get(hf, "form")));
    if (h && *h != c.formId) c.changeForm(*h, false);
    if (!c.heroAnnounced) { c.heroAnnounced = true; msg("[" + abilityName(c) + "] " + replaceAll(str(get(hf, "message")), "{name}", c.name())); }
  }
  runSwitchInAbility(c, true);
  if (!c.fainted()) fieldSwitchIn(c);
  seekTraces();
  activationItems();
  if (const json* oe = get(c.boss, "onEntry"); oe && !c.bossEntryDone) {
    c.bossEntryDone = true;
    applyBossEffect(c, *oe);
  }
}

void Battle::doSwitch(Side& side, int slot, int partyIndex, int pass) {
  if (partyIndex < 0 || partyIndex >= static_cast<int>(side.party.size())) return;
  BattleCreature* incoming = side.party[partyIndex].get();
  if (incoming->fainted() || incoming->isActive) return;
  BattleCreature* out = side.active[slot];
  // Baton Pass: stat stages and passable volatiles (with who caused them) move to the replacement.
  bool keep = pass && out;
  std::array<int, 7> keptBoosts{};
  double keptSub = 0;
  std::vector<std::pair<std::string, int>> keptVols;
  std::vector<std::pair<std::string, BattleCreature::VolatileSource>> keptSrc;
  std::vector<std::string> keptCrit;
  if (keep) {
    keptBoosts = out->boosts; keptSub = out->substituteHp;
    auto passable = [&](const std::string& v) { return pass == 2 ? get(data.volatiles.find(v), "substitute") != nullptr : truthy(get(data.volatiles.find(v), "passable")); };
    for (const auto& [v, n] : out->volatiles) if (passable(v)) keptVols.emplace_back(v, n);
    for (const auto& [v, s] : out->volatileSource) if (passable(v)) keptSrc.emplace_back(v, s);
    for (const auto& v : out->critTyped) if (passable(v)) keptCrit.push_back(v);
  }
  std::vector<BattleCreature*> restart = out ? gasLeaving(*out) : std::vector<BattleCreature*>{};
  if (out) { primalCheck(out); freeCarried(*out, true); out->carriedBy = nullptr; }
  if (out) { const std::string outName = out->name(); switchOutAbility(*out); out->resetOnSwitchOut(); msg(outName + " was withdrawn."); }
  side.active[slot] = incoming;
  disguise(*incoming);
  msg(incoming->name() + " was sent out!");
  if (keep) {
    if (pass != 2) incoming->boosts = keptBoosts;
    for (auto& [v, n] : keptVols) incoming->volatiles.set(v, n);
    for (auto& [v, s] : keptSrc) incoming->volatileSource.set(v, s);
    for (auto& v : keptCrit) incoming->critTyped.insert(v);
    if (incoming->volatiles.has("substitute")) incoming->substituteHp = keptSub;
  }
  onEntry(*incoming);
  restartAbilities(restart);
}

void Battle::finishSelfSwitch(BattleCreature& user, const Action& a, const MoveDef& move) {
  auto p = selfSwitch;
  selfSwitch.reset();
  if (!p || p->c != &user || user.fainted() || ended) return;
  const auto& foes = sides[1 - user.side].party;
  if (std::all_of(foes.begin(), foes.end(), [](const auto& c) { return c->fainted(); })) return;  // the battle is already won
  Side& side = sides[user.side];
  int slot = -1;
  for (int k = 0; k < static_cast<int>(side.active.size()); ++k) if (side.active[k] == &user) { slot = k; break; }
  if (slot < 0) return;
  if (p->fleesWild && opts.wild && user.side == 1) { msg(user.name() + " fled!"); fled = true; finish(); return; }
  std::vector<int> bench = benchFor(user.side);
  if (bench.empty()) { if (move.category == "status") msg("But it failed!"); return; }
  int to = a.pivotTo >= 0 && std::find(bench.begin(), bench.end(), a.pivotTo) != bench.end() ? a.pivotTo : bench[0];
  doSwitch(side, slot, to, p->passBoosts);
}

bool Battle::canTera(const BattleCreature& c) const {
  if (c.terastallized || c.fainted() || !opts.teraAllowed[static_cast<size_t>(c.side)] || sides[c.side].teraUsed) return false;
  if (c.transformed && get(&c.species().raw, "tera")) return false;  // a copy of a creature with Tera rules of its own
  const json* it = c.item ? data.items.find(*c.item) : nullptr;
  return !truthy(get(it, "zCrystal")) && !canMega(c);
}

bool Battle::teraPlanned(const BattleCreature& c) const {
  if (opts.aiTerastallizesAll) return true;
  const json* tr = sides[c.side].trainer;
  const json* party = get(tr, "party");
  if (!party || !party->is_array() || c.partyIndex < 0 || c.partyIndex >= static_cast<int>(party->size())) return false;
  return truthy(get(&(*party)[static_cast<size_t>(c.partyIndex)], "terastallize"));
}

void Battle::terastallize(BattleCreature& c) {
  if (!canTera(c)) return;
  if (c.illusionOf && get(&data.getSpecies(c.illusionOf->speciesId).raw, "tera")) breakIllusion(c);
  const json* own = c.transformed ? nullptr : get(&c.species().raw, "tera");
  const Id before = c.ability;
  c.terastallized = c.teraType();
  ownSide(c).teraUsed = true;
  msg(c.name() + " Terastallized into the " + *c.terastallized + " type!");
  const json* tf = get(own, "form");
  const std::optional<Id> form = tf ? c.resolveForm(tf->get<std::string>()) : std::nullopt;
  if (form && *form != c.formId) { c.settleForm(*form, true); msg(c.name() + " changed to " + c.species().name + "!"); }
  // a creature that switches between modes stays in the one it is in (Hunger Switch)
  else if (c.altMode && !c.transformed) c.homeForm = c.formId;
  if (const json* ta = get(own, "ability")) c.ability = c.baseAbility = ta->get<std::string>();
  if (c.ability != before) runSwitchInAbility(c);
  const json* ot = get(c.hooks(), "onTerastallize");
  if (truthy(get(ot, "clearWeather")) && weather) { weather.reset(); msg("[" + abilityName(c) + "] The weather disappeared!"); }
  if (truthy(get(ot, "clearTerrain")) && terrain) endField();
  if (const json* ss = get(ot, "selfStats")) boost(c, *ss);
  syncWeatherTypes();
}

std::optional<Id> Battle::canMega(const BattleCreature& c) const {
  if (c.megaEvolved || c.transformed || sides[c.side].megaUsed || !c.item) return std::nullopt;
  const json* ms = get(data.items.find(*c.item), "megaStone");
  if (!ms) return std::nullopt;
  // a creature in a stance/threshold form can still mega evolve from its base species
  Id base = idOf(ms->at("baseForm"));
  if (base == c.formId || base == c.ref->speciesId) return idOf(ms->at("megaForm"));
  return std::nullopt;
}

bool Battle::megaEvolve(BattleCreature& c) {
  auto form = canMega(c);
  if (!form) return false;
  c.settleForm(*form, true, false);
  c.megaEvolved = true;
  ownSide(c).megaUsed = true;
  msg(c.name() + " mega evolved into " + c.species().name + "!");
  runSwitchInAbility(c);
  return true;
}

bool Battle::canZ(const BattleCreature& c, const MoveDef& move) const {
  if (sides[c.side].zUsed || !c.item || move.category == "status") return false;
  const json* z = get(data.items.find(*c.item), "zCrystal");
  return z && str(get(z, "type")) == move.type;
}

void Battle::queueEject(const PendingEject& e) {
  for (const auto& p : pendingEjects) if (p.holder == e.holder) return;
  pendingEjects.push_back(e);
}

void Battle::runEjects() {
  while (!pendingEjects.empty()) {
    PendingEject e = pendingEjects.front();
    pendingEjects.erase(pendingEjects.begin());
    BattleCreature* h = e.holder;
    if (e.ability) {
      if (ended || h->fainted() || !h->isActive) continue;
      if (opts.wild && h->side == 1) { msg("[" + abilityName(*h) + "] " + h->name() + " fled!"); fled = true; finish(); return; }
      std::vector<int> bench = benchFor(h->side);
      if (bench.empty()) continue;
      msg("[" + abilityName(*h) + "] " + h->name() + " retreated!");
      Side& sd = sides[h->side];
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == h) slot = k;
      doSwitch(sd, slot, bench[0]);
      continue;
    }
    if (ended || h->fainted() || !h->isActive || !h->item) continue;
    const json* held = heldOf(*h);
    const std::string name = itemName(h->item);
    if (e.drag) {
      BattleCreature* d = e.drag;
      if (!truthy(get(held, "dragsAttacker")) || d->fainted() || !d->isActive || firstFieldMod("blocksForcedSwitches")) continue;
      Side& sd = sides[d->side];
      std::vector<int> bench = benchFor(d->side);
      if (bench.empty() && !opts.wild) continue;
      msg(h->name() + " held up its " + name + " against " + d->name() + "!");
      consumeItem(*h);
      if (d->boss || truthy(get(d->hooks(), "anchored")) || hasVolatileWith(*d, "anchored")) continue;
      if (opts.wild) { msg(d->name() + " was blown away!"); fled = true; finish(); return; }
      int to = bench[randInt(rng, 0, static_cast<int>(bench.size()) - 1)];
      msg(d->name() + " was dragged out!");
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == d) slot = k;
      doSwitch(sd, slot, to);
    } else {
      if (!truthy(get(held, "ejectOnHit")) && !truthy(get(held, "ejectOnStatDrop"))) continue;
      std::vector<int> bench = benchFor(h->side);
      if (bench.empty()) continue;
      msg(h->name() + " is switched out with the " + name + "!");
      consumeItem(*h);
      Side& sd = sides[h->side];
      int slot = -1;
      for (int k = 0; k < static_cast<int>(sd.active.size()); ++k) if (sd.active[k] == h) slot = k;
      doSwitch(sd, slot, bench[0]);
    }
  }
}

std::vector<int> Battle::pendingReplacements(int side) const {
  const Side& s = sides[side];
  auto isActive = [&](const BattleCreature* c) { return std::find(s.active.begin(), s.active.end(), c) != s.active.end(); };
  size_t bench = 0;
  for (auto& c : s.party) if (!c->fainted() && !isActive(c.get())) bench++;
  std::vector<int> slots;
  for (size_t i = 0; i < s.active.size(); ++i) if ((!s.active[i] || s.active[i]->fainted()) && slots.size() < bench) slots.push_back(static_cast<int>(i));
  return slots;
}

std::vector<int> Battle::benchFor(int side) const {
  const Side& s = sides[side];
  std::vector<int> out;
  for (size_t i = 0; i < s.party.size(); ++i) {
    const BattleCreature* c = s.party[i].get();
    if (!c->fainted() && std::find(s.active.begin(), s.active.end(), c) == s.active.end()) out.push_back(static_cast<int>(i));
  }
  return out;
}

void Battle::replace(int side, int slot, int partyIndex) {
  Side& s = sides[side];
  if (partyIndex < 0 || partyIndex >= static_cast<int>(s.party.size())) throw std::runtime_error("Invalid replacement");
  BattleCreature* c = s.party[partyIndex].get();
  if (c->fainted() || std::find(s.active.begin(), s.active.end(), c) != s.active.end()) throw std::runtime_error("Invalid replacement");
  if (BattleCreature* old = s.active[slot]) old->resetOnSwitchOut();
  s.active[slot] = c;
  disguise(*c);
  msg(c->name() + " was sent out!");
  onEntry(*c);
  checkEnd();
}

void Battle::autoReplace(int side) {
  for (int slot : pendingReplacements(side)) {
    auto bench = benchFor(side);
    if (!bench.empty()) replace(side, slot, bench[0]);
  }
}

bool Battle::canSwitchOut(const BattleCreature& c) const {
  if (truthy(get(heldOf(c), "ignoresTrapping"))) return true;
  const bool ghost = c.hasType("Ghost");
  if (!ghost) {
    for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "preventsSwitching"))) return false;
    if (c.volatiles.has("trapped") || hasVolatileWith(c, "trapsHolder") || c.carriedBy || c.commanding || c.commandedBy) return false;
  }
  for (const auto* f : sides[c.side == 0 ? 1 : 0].active) {
    const json* tf = f && !f->fainted() ? get(f->hooks(), "trapsFoes") : nullptr;
    if (!tf) continue;
    if (ghost && !truthy(get(tf, "ghosts"))) continue;
    if (const json* st = get(tf, "status"); st && c.status() != std::optional<std::string>(st->get<std::string>())) continue;
    bool typeOk = true;
    if (const json* ts = get(tf, "types")) { typeOk = false; for (auto& t : *ts) if (c.hasType(t.get<std::string>())) typeOk = true; }
    const json* ex = get(tf, "exceptAbility");
    if (typeOk && (!truthy(get(tf, "groundedOnly")) || isGrounded(c)) && (!truthy(ex) || c.ability != ex->get<std::string>())) return false;
  }
  return true;
}

}  // namespace ashveil
