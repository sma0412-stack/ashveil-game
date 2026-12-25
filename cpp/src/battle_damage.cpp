/** What a move is worth against a target: stats, speed, type match-ups, base power, critical hits, accuracy and the damage formula. Mirrors src/battle/damage.ts. */
#include "battle_internal.h"

namespace ashveil {

std::string Battle::catOf(const BattleCreature& user, const MoveDef& move) const {
  return categoryShift && categoryShift->user == &user && categoryShift->moveId == move.id ? categoryShift->category : move.category;
}

// ======================================================================= stats
double Battle::stat(const BattleCreature& c, int key, IgnoreBoost ignore) const {
  int stage = c.boosts[key - 1];
  if (ignore == IgnoreBoost::All) stage = 0;
  if (ignore == IgnoreBoost::Positive && stage > 0) stage = 0;
  if (ignore == IgnoreBoost::Negative && stage < 0) stage = 0;
  int rawKey = key;
  if (key == DEF || key == SPD) for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "swapsDefenses"))) { rawKey = key == DEF ? SPD : DEF; break; }
  double v = jsFloor(c.stats[rawKey] * stageMult(stage));
  for (const json* sm : fieldMods().statModifiers) {
    bool match = false;
    if (auto ts = get(sm, "types")) for (auto& t : *ts) if (c.hasType(t.get<std::string>())) { match = true; break; }
    if (match) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
  }
  for (const auto& p : fieldParts())
    if (const json* sms = get(p.mods, "statMods"))
      for (auto& sm : *sms) {
        if (statAttacker && jsonHas(get(sm, "ignoredByAttackerAbilities"), statAttacker->ability)) continue;
        if (creatureOk(c, &sm)) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
      }
  const json* held = heldOf(c);
  if (!truthy(get(held, "onlyIfCanEvolve")) || !c.species().evolutions.empty()) v *= num(get(get(held, "statMultipliers"), STAT_NAMES[key]), 1);
  if (auto sms = get(c.hooks(), "statMultipliers"))
    for (auto& sm : *sms) if (condOk(c, sm)) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
  for (auto* g : sides[c.side].active) if (g && !g->fainted()) if (const json* asm_ = get(g->hooks(), "allyStatMultipliers"))
    for (auto& sm : *asm_) if (condOk(*g, sm)) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
  if (const json* bh = get(c.hooks(), "boostHighestStat"))
    if ((c.boosterActive || condOk(c, *bh)) && highestStat(c) == key) v *= num(get(bh, key == SPE ? "speMultiplier" : "multiplier"), 1);
  {
    const std::string sk = STAT_NAMES[key];
    if (str(get(c.hooks(), "ruin")) != sk) {
      bool spare = false;
      for (const auto& p : fieldParts()) if (truthy(get(p.mods, "ruinSparesAllies"))) spare = true;
      for (auto* o : allActive()) if (o != &c && !o->fainted() && str(get(o->hooks(), "ruin")) == sk && !(spare && o->side == c.side)) { v *= 0.75; break; }
    }
  }
  if (activeWeather()) if (auto wsm = get(data.weather.find(activeWeather()->id), "statModifiers"))
    for (auto& sm : *wsm) {
      bool match = false;
      if (auto ts = get(sm, "types")) for (auto& t : *ts) if (c.hasType(t.get<std::string>())) { match = true; break; }
      if (match) v *= num(get(get(sm, "stats"), STAT_NAMES[key]), 1);
    }
  return jsFloor(v);
}

double Battle::speed(const BattleCreature& c) const {
  double v = stat(c, SPE);
  if (c.hasStatus("par")) v *= 0.5;
  for (const auto& [id, t] : sides[c.side].conditions) v *= num(get(data.sideConditions.find(id), "speedMultiplier"), 1);
  return jsFloor(v);
}

bool Battle::forcedGrounded(const BattleCreature& c) const {
  if (!truthy(get(c.hooks(), "floatsThroughGravity")))
    for (const auto& id : activePseudo()) if (truthy(get(data.pseudo.find(id), "groundsAll"))) return true;
  if (truthy(get(heldOf(c), "grounds"))) return true;
  return hasVolatileWith(c, "grounds");
}

bool Battle::isGrounded(const BattleCreature& c) const {
  if (forcedGrounded(c)) return true;
  if (truthy(get(heldOf(c), "airborneUntilHit"))) return false;
  if (truthy(get(get(c.hooks(), "onImmunity"), "airborne"))) return false;
  if (hasVolatileWith(c, "airborne")) return false;
  const json* air = get(data.typechart, "airborneTypes");
  for (const auto& t : c.types()) if (jsonHas(air, t)) return false;
  return true;
}

double Battle::effectiveness(const std::string& moveType, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const {
  const double m = typeEffectiveness(moveType, target, user, move);
  return shellHolds(m, target, user, move) ? 0.5 : m;
}

bool Battle::shellHolds(double m, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const {
  return m >= 1 && move && move->category != "status" && move->id != fallbackMove().id && (target.hp() >= target.maxHp() || shelled.count(&target))
    && truthy(get(defHooks(user, target), "resistAllAtFullHp"));
}

double Battle::typeEffectiveness(const std::string& moveType, const BattleCreature& target, const BattleCreature* user, const MoveDef* move) const {
  // a Stellar Tera Blast is super effective on anything Terastallized and neutral on everything else
  if (moveType == "Stellar") return target.terastallized ? 2 : 1;
  const bool hitsAir = move && move->hitsAirborne;
  // an item or volatile that makes the holder airborne gives the same immunity airborne types have
  if ((truthy(get(heldOf(target), "airborneUntilHit")) || hasVolatileWith(target, "airborne")) && !isGrounded(target) && !hitsAir) {
    if (auto air = get(data.typechart, "airborneTypes"))
      for (auto& a : *air) if (typeCell(moveType, a.get<std::string>()) == 0) return 0;
  }
  double m = 1;
  for (const auto& t : target.types()) {
    const json* ov = move ? get(get(&move->raw, "effectivenessOverride"), t) : nullptr;
    if (!ov && move && move->category != "status" && user) ov = get(get(user->hooks(), "effectivenessOverride"), t);
    double e = ov ? ov->get<double>() : typeCell(moveType, t);
    if (e == 0) {
      for (const auto& id : activePseudo())
        if (jsonHas(get(get(data.pseudo.find(id), "negateImmunities"), moveType), t)) e = 1;
      for (const auto& [v, n] : target.volatiles) if (jsonHas(get(get(data.volatiles.find(v), "negateImmunities"), moveType), t)) e = 1;
      if (user && jsonHas(get(get(get(user->hooks(), "onModifyEffectiveness"), "negateImmunities"), moveType), t)) e = 1;
      if (jsonHas(get(data.typechart, "airborneTypes"), t) && (hitsAir || hasVolatileWith(target, "grounds") || truthy(get(heldOf(target), "grounds")))) e = 1;
      if (e == 0 && truthy(get(heldOf(target), "noTypeImmunities"))) e = 1;
    }
    if (e > 1 && move && move->category != "status" && jsonHas(get(rawWeatherDef(), "neutralizesWeaknessOf"), t)) e = 1;
    if (e > 1 && move && move->category != "status" && jsonHas(get(defHooks(user, target), "neutralizesWeaknessOf"), t)) e = 1;
    m *= e;
  }
  // a second type (Flying Press) multiplies in its own effectiveness; immunity still comes from the main type
  if (move && !move->extraType.empty() && m != 0) {
    const bool noResist = truthy(get(&move->raw, "extraTypeNoResist"));
    for (const auto& t : target.types()) { const double x = typeCell(move->extraType, t); m *= noResist && x > 0 && x < 1 ? 1 : x; }
  }
  if (m != 0) for (const auto& [v, n] : target.volatiles) m *= num(get(get(data.volatiles.find(v), "typeWeakness"), moveType), 1);
  // types a field adds to the move work the same way
  if (move && m != 0)
    for (const auto& p : fieldParts())
      if (const json* sts = get(p.mods, "subTypes"))
        for (auto& st : *sts) {
          if (!fieldFilterOk(st, user, &target, *move, moveType)) continue;
          const std::string sub = str(get(st, "type")) == "random" ? rolledSubType : cycleResolve(str(get(st, "type")));
          if (!sub.empty()) for (const auto& t : target.types()) m *= typeCell(sub, t);
        }
  return m;
}

bool Battle::vsTargetOk(const BattleCreature& user, const BattleCreature& target, const json& k) const {
  if (const json* vg = get(&k, "vsGender")) {
    const std::string &g1 = user.ref->gender, &g2 = target.ref->gender;
    if (g1.empty() || g2.empty() || g1 == "N" || g2 == "N" || ((vg->get<std::string>() == "same") != (g1 == g2))) return false;
  }
  if (truthy(get(&k, "targetSwitchedIn")) && target.activeTurns > 0) return false;
  return true;
}

// ======================================================================= damage
DamageResult Battle::computeDamage(const BattleCreature& user, const BattleCreature& target, const MoveDef& move, const DamageContext& ctx) const {
  double eff = ctx.ignoreTypeChart ? 1 : effectiveness(ctx.moveType, target, &user, &move);
  if (eff == 0 || ctx.power <= 0) return {0, eff};
  bool phys = catOf(user, move) == "physical";
  int atkKey = phys ? ATK : SPA, defKey = phys ? DEF : SPD;
  const json* ss = move.statSource.is_object() ? &move.statSource : nullptr;
  auto statIdx = [](const std::string& k) { return k == "atk" ? ATK : k == "def" ? DEF : k == "spa" ? SPA : k == "spd" ? SPD : SPE; };
  if (const json* k = get(ss, "attackStat")) atkKey = statIdx(k->get<std::string>());
  if (const json* k = get(ss, "defenseStat")) defKey = statIdx(k->get<std::string>());
  const json& tHooks = defHooks(&user, target);
  bool highSpecial = false;
  for (const auto& p : fieldParts()) if (truthy(get(p.mods, "specialStatsUseHigher"))) highSpecial = true;
  auto dmgStat = [&](const BattleCreature& c, int k, IgnoreBoost ig) {
    return highSpecial && (k == SPA || k == SPD) ? std::max(stat(c, SPA, ig), stat(c, SPD, ig)) : stat(c, k, ig);
  };
  double A = dmgStat(str(get(ss, "attacker")) == "target" ? target : user, atkKey, truthy(get(tHooks, "unaware")) ? IgnoreBoost::All : ctx.crit ? IgnoreBoost::Negative : IgnoreBoost::None);
  statAttacker = &user;
  double D = dmgStat(target, defKey, truthy(get(user.hooks(), "unaware")) || move.ignoresTargetBoosts ? IgnoreBoost::All : ctx.crit ? IgnoreBoost::Positive : IgnoreBoost::None);
  statAttacker = nullptr;
  if (truthy(get(&move.raw, "halvesTargetDefense")) && defKey == DEF) D = std::max(1.0, jsFloor(D / 2));
  const json* held = heldOf(user);
  double power = ctx.power;
  const json* tb = get(held, "typeBoost");
  if (tb && str(get(tb, "type")) == ctx.moveType) power = std::max(1.0, modify(power, num(get(tb, "multiplier"), 1)));
  if (const json* pb = get(held, "powerBoost")) if (!get(pb, "types") || jsonHas(get(pb, "types"), ctx.moveType)) power = std::max(1.0, modify(power, num(get(pb, "multiplier"), 1)));
  if (const json* cbo = get(held, "categoryBoost")) if (str(get(cbo, "category")) == move.category) power = std::max(1.0, modify(power, num(get(cbo, "multiplier"), 1)));
  if (const json* fp = get(held, "flagPower")) if (move.hasFlag(str(get(fp, "flag")))) power = std::max(1.0, modify(power, num(get(fp, "multiplier"), 1)));
  if (auto bps = get(user.hooks(), "basePower"))
    for (auto& bp : *bps) if (condOk(user, bp) && vsTargetOk(user, target, bp) && moveMatches(bp, move, ctx.moveType)) power = std::max(1.0, modify(power, num(get(bp, "multiplier"), 1)));
  {
    bool aura = false, brk = false;
    bool ownAuras = false;
    for (const auto& p : fieldParts()) if (truthy(get(p.mods, "aurasOwnSide"))) ownAuras = true;
    for (auto* o : allActive()) { if (str(get(o->hooks(), "aura")) == ctx.moveType && get(o->hooks(), "aura") && (!ownAuras || o->side == user.side)) aura = true; if (truthy(get(o->hooks(), "auraBreak"))) brk = true; }
    if (aura) power = std::max(1.0, modify(power, brk ? 3072.0 / 4096 : 5448.0 / 4096));
  }
  if (const BattleCreature* ua = allyOf(user)) if (!ua->fainted())
    if (const json* abp = get(ua->hooks(), "allyBasePower"))
      for (auto& bp : *abp) if (moveMatches(bp, move, ctx.moveType)) power = std::max(1.0, modify(power, num(get(bp, "multiplier"), 1)));
  if (const json* pfa = get(user.hooks(), "powerPerFaintedAlly")) {
    int n = 0;
    for (const auto& p : sides[user.side].party) if (p->fainted()) n++;
    n = std::min(n, static_cast<int>(num(get(pfa, "max"), 0)));
    if (n > 0) power = std::max(1.0, modify(power, 1 + num(get(pfa, "step"), 0) * n));
  }
  for (const auto& p : fieldParts())
    if (const json* pms = get(p.mods, "powerMods"))
      for (auto& pm : *pms) if (!overlayPmMuted(p, pm) && fieldFilterOk(pm, &user, &target, move, ctx.moveType)) power = std::max(1.0, modify(power, powerModMultiplier(pm)));
  if (powerRoll && powerRoll->user == &user && powerRoll->moveId == move.id) power = std::max(1.0, modify(power, powerRoll->multiplier));
  if (gemBoost && gemBoost->user == &user && gemBoost->moveId == move.id) power = std::max(1.0, modify(power, gemBoost->multiplier));
  for (const auto& [id, n] : pseudo) if (const json* m = get(get(data.pseudo.find(id), "typePowerMultipliers"), ctx.moveType)) power = std::max(1.0, modify(power, m->get<double>()));
  if (volatileBoosts && volatileBoosts->user == &user && volatileBoosts->moveId == move.id)
    for (double m : volatileBoosts->multipliers) power = std::max(1.0, modify(power, m));
  // a Terastallized user's weak moves of its Tera type (or a not yet boosted type, as Stellar) hit at 60 at least
  if (user.terastallized && power < 60 && move.priority <= 0 && !move.multiHit && !(!move.variablePower.is_null() && (move.power == 0 || move.power == 150))
      && (*user.terastallized == "Stellar" ? !user.stellarBoosted.count(ctx.moveType) : user.hasType(ctx.moveType))) power = 60;
  double dmg = jsTrunc(jsTrunc(jsTrunc(jsTrunc((2.0 * user.ref->level) / 5 + 2) * power * A) / D) / 50) + 2;

  if (ctx.spread) dmg = modify(dmg, num(get(user.hooks(), "spreadModifier"), 0.75));
  else if (ctx.bondMultiplier) dmg = modify(dmg, ctx.bondMultiplier);
  if (activeWeather() && !truthy(get(heldOf(target), "ignoresWeather"))) {
    const json* ov = get(get(&move.raw, "weatherMultiplierOverride"), activeWeather()->id);
    dmg = modify(dmg, ov ? ov->get<double>() : num(get(get(data.weather.find(activeWeather()->id), "typeMultipliers"), ctx.moveType), 1));
  }
  for (const auto& p : fieldParts())
    if (!p.grounded || isGrounded(user)) dmg = modify(dmg, num(get(get(p.mods, "typeMultipliers"), ctx.moveType), 1));
  if (terrain) {
    const json* tdef = data.terrains.find(terrain->id);
    const json* gt = get(get(tdef, "groundedTargetTypeMultipliers"), ctx.moveType);
    if (gt && gt->is_number() && isGrounded(target)) dmg = modify(dmg, gt->get<double>());
  }
  bool critShield = false;
  for (auto* a : sides[target.side].active) if (a && !a->fainted() && truthy(get(heldOf(*a), "critShieldsSide"))) critShield = true;
  if (ctx.crit && !critShield) dmg = jsTrunc(dmg * 1.5);
  dmg = jsTrunc((dmg * (85 + ctx.roll)) / 100);

  {
    double stab = stabFor(user, ctx.moveType);
    if (stab != 1) dmg = modify(dmg, stab);
  }
  dmg = eff >= 1 ? dmg * eff : jsTrunc(dmg * eff);
  if (phys && user.hasStatus("brn") && !move.hasFlag("ignoresBurn") && !truthy(get(user.hooks(), "ignoreBurnDrop"))) dmg = modify(dmg, 0.5);

  double fin = 1;
  if (truthy(get(held, "damageMultiplier"))) fin *= num(get(held, "damageMultiplier"), 1);
  if (truthy(get(held, "superEffectiveMultiplier")) && eff > 1) fin *= num(get(held, "superEffectiveMultiplier"), 1);
  const json* cb = get(held, "consecutiveBoost");
  if (!cb) for (const auto& p : fieldParts()) if (const json* f = get(p.mods, "consecutiveBoost")) { cb = f; break; }
  if (cb) if (user.lastMoveId && *user.lastMoveId == move.id)
    fin *= std::min(num(get(cb, "max"), 1), 1 + num(get(cb, "step"), 0) * user.consecutiveUses);
  if (resistBerryApplies(target, ctx.moveType, eff)) fin *= berryMult(target) >= 2 ? 0.25 : 0.5;
  fin *= num(get(get(heldOf(target), "typeDamageTaken"), ctx.moveType), 1);
  const json* dm = get(get(user.hooks(), "onModifyDamage"), "damageMultiplier");
  if (truthy(dm)) fin *= dm->get<double>();
  if (const json* lhd = get(user.hooks(), "lowHpDamage"))
    fin *= 1 + (num(get(lhd, "max"), 1) - 1) * std::max(0.0, std::min(1.0, (1 - user.hp() / static_cast<double>(user.maxHp())) / (1 - num(get(lhd, "at"), 0))));
  HitInfo hit{eff, ctx.crit};
  if (auto dd = get(user.hooks(), "damageDealt"))
    for (auto& d : *dd) {
      if (!condOk(user, d) || !moveMatches(d, move, ctx.moveType, &hit)) continue;
      if (const json* tr = get(d, "targetRoles")) { const json* role = roleOf(target); if (!jsonHas(tr, role ? str(get(role, "id")) : std::string())) continue; }
      if (const json* os = get(d, "otherStatuses")) if (!(target.status() && jsonHas(os, *target.status()))) continue;
      if (const json* ex = get(d, "exceptUserRoles")) { const json* role = roleOf(user); if (jsonHas(ex, role ? str(get(role, "id")) : std::string())) continue; }
      fin *= num(get(d, "multiplier"), 1);
    }
  if (auto dt = get(tHooks, "damageTaken"))
    for (auto& d : *dt) {
      if (!condOk(target, d) || !moveMatches(d, move, ctx.moveType, &hit)) continue;
      if (const json* os = get(d, "otherStatuses")) if (!(user.status() && jsonHas(os, *user.status()))) continue;
      fin *= num(get(d, "multiplier"), 1);
      if (const json* vm = get(tHooks, "veilMessage"); vm && num(get(d, "multiplier"), 1) < 1) veilNote = vm->get<std::string>();
    }
  for (const auto& [v, n] : target.volatiles) fin *= num(get(data.volatiles.find(v), "damageTakenMultiplier"), 1);
  if (target.typeGuard && target.typeGuard->type == ctx.moveType) fin *= target.typeGuard->multiplier;
  if (const BattleCreature* ta = allyOf(target)) if (!ta->fainted()) {
    const json* ah = &defHooks(&user, *ta);
    const json* adt = get(ah, "allyDamageTakenTypes");
    bool ok = !adt;
    if (adt) for (auto& t : *adt) if (target.hasType(t.get<std::string>())) ok = true;
    if (ok) {
      fin *= num(get(ah, "allyDamageTaken"), 1);
      if (const json* vm = get(ah, "veilMessage"); vm && num(get(ah, "allyDamageTaken"), 1) < 1) veilNote = vm->get<std::string>();
    }
  }
  for (const BattleCreature* c : {static_cast<const BattleCreature*>(&target), static_cast<const BattleCreature*>(allyOf(target))}) {
    const json* sv = c && !c->fainted() ? get(defHooks(&user, *c), "sideTypeDamageTaken") : nullptr;
    if (sv && jsonHas(get(sv, "types"), ctx.moveType)) fin *= num(get(sv, "multiplier"), 1);
  }
  if (!ctx.crit) {
    for (const auto& [id, t] : sides[target.side].conditions) {
      const json* red = get(data.sideConditions.find(id), "damageReduction");
      if (red && (str(get(red, "category")) == move.category || str(get(red, "category")) == "any")) {
        double mult = num(get(red, "multiplier"), 1);
        // screens are weaker when they cover two targets; two screens for the same category do not stack
        fin *= format == "doubles" && mult == 0.5 ? 2732.0 / 4096 : mult;
        break;
      }
    }
  }
  if (fin != 1) dmg = modify(dmg, fin);
  return {std::max(1.0, dmg), eff};
}

double Battle::stabFor(const BattleCreature& user, const std::string& type) const {
  if (type == "???") return 1;
  const bool has = user.hasType(type), orig = contains(user.baseTypes(), type);
  const bool isStab = has || orig;
  double singlesStab = num(get(get(user.hooks(), "onModifyDamage"), "singlesStabMultiplier"), 0);
  double base = format == "singles" && singlesStab != 0 ? singlesStab : 1.5;
  double stab = isStab ? base : 1;
  if (user.terastallized && *user.terastallized == "Stellar") {
    if (!user.stellarBoosted.count(type)) stab = isStab ? 2 : 4915.0 / 4096;
    return stab;
  }
  if (user.terastallized && *user.terastallized == type && orig) stab = 2;
  const json* stabM = get(user.hooks(), "stabMultiplier");
  double sm = stabM && !stabM->is_null() ? num(stabM, 0) : 0;
  if (sm != 0 && has) stab = stab == 2 ? 2.25 : sm;
  return stab;
}

ResolvedType Battle::resolveMoveType(const BattleCreature& user, const MoveDef& move) const {
  std::string type = move.type;
  if (const json* bf = get(get(&move.raw, "typeByForm"), user.formId)) type = bf->get<std::string>();
  if (user.ref->moveTypes) if (auto p = user.ref->moveTypes->ptr(move.id)) type = *p;
  if (move.typeFromItem) if (const json* it = get(heldOf(user), "itemType")) type = it->get<std::string>();
  if (truthy(get(&move.raw, "naturalGift"))) if (const json* t = get(get(usableItem(user), "naturalGift"), "type")) type = t->get<std::string>();
  if (teraBlastActive(user, move)) type = *user.terastallized;
  if (const json* tm = get(&move.raw, "typeByUserMode")) type = (*tm)[user.altMode ? 1 : 0].get<std::string>();
  if (get(&move.raw, "combo") && activeCombo && activeCombo->user == &user) type = activeCombo->type;
  if (const json* ti = get(&move.raw, "typeFromIvs"); ti && ti->is_array() && ti->size() == 16) {
    const auto& iv = user.ref->ivs;
    int bits = 0, i = 0;
    for (int k : {HP, ATK, DEF, SPE, SPA, SPD}) bits += (static_cast<int>(iv[k]) % 2) << i++;
    type = (*ti)[static_cast<size_t>(jsFloor(bits * 15.0 / 63))].get<std::string>();
  }
  if (truthy(get(&move.raw, "typeFromUser"))) {
    const auto& ts = user.types();
    type = user.terastallized && *user.terastallized != "Stellar" ? *user.terastallized : ts.empty() ? std::string("???") : ts[0];
  }
  double powerMult = 1;
  bool ignoreTypeChart = false;
  const bool rolled = truthy(get(&move.raw, "randomType")) && rolledMoveTypeFor == move.id;
  if (rolled) type = rolledMoveType;
  const json* tfn = !rolled && move.typeByField.is_object() ? &move.typeByField : nullptr;
  if (tfn && truthy(get(tfn, "natural"))) {
    std::string nt = naturalType();
    if (!nt.empty() && (!truthy(get(tfn, "groundedOnly")) || isGrounded(user))) { type = nt; powerMult *= num(get(tfn, "powerMultiplier"), 1); }
  } else if (const json* tf = tfn) {
    std::string ft;
    if (activeWeather()) if (const json* w = get(get(tf, "weather"), activeWeather()->id)) ft = w->get<std::string>();
    if (ft.empty() && (!truthy(get(tf, "groundedOnly")) || isGrounded(user))) {
      if (overlay) if (const json* t = get(get(tf, "terrain"), overlay->id)) if (truthy(t)) ft = t->get<std::string>();
      if (ft.empty() && terrain) if (const json* t = get(get(tf, "terrain"), terrain->id)) ft = t->get<std::string>();
    }
    if (!ft.empty()) { type = ft; powerMult *= num(get(tf, "powerMultiplier"), 1); }
  }
  const json* mt = get(user.hooks(), "onModifyMoveType");
  if (mt) {
    const json* from = get(mt, "fromTypes");
    bool flagOk = true;
    if (const json* fl = get(mt, "flags")) { flagOk = false; for (auto& f : *fl) if (move.hasFlag(f.get<std::string>())) flagOk = true; }
    if ((!from || jsonHas(from, type)) && flagOk) {
      type = str(get(mt, "toType"));
      powerMult *= num(get(mt, "powerMultiplier"), 1);
      ignoreTypeChart = truthy(get(mt, "ignoreTypeChart"));
    }
  }
  for (const json* tr : fieldMods().moveTransforms) {
    const json* mid = get(tr, "moveId");
    bool hit = (truthy(mid) && idOf(*mid) == move.id) || (!truthy(mid) && get(tr, "fromType") && str(get(tr, "fromType")) == type);
    if (hit) {
      type = str(get(tr, "toType"));
      powerMult *= num(get(tr, "powerMultiplier"), 1);
    }
  }
  for (const auto& r : turnRetypes) if (r.turn == turn && r.from == type) type = r.to;
  for (const auto& [v, n] : user.volatiles) if (const json* f = get(data.volatiles.find(v), "forceMoveType")) type = f->get<std::string>();
  return {type, powerMult, ignoreTypeChart};
}

bool Battle::resistBerryApplies(const BattleCreature& target, const std::string& moveType, double eff) const {
  const json* rb = get(heldOf(target), "resistBerry");
  return rb && str(get(rb, "type")) == moveType && (eff > 1 || truthy(get(rb, "anyHit"))) && canEatBerry(target);
}

bool Battle::teraBlastActive(const BattleCreature& user, const MoveDef& move) const {
  if (!move.teraBlast || !user.terastallized) return false;
  const json* tf = get(&move.raw, "teraForms");
  return !tf || jsonHas(tf, user.formId);
}

MoveDef Battle::teraBlastFor(const BattleCreature& user, const MoveDef& move) const {
  auto raw = [&](int k, int b) { return jsFloor(user.stats[k] * stageMult(user.boosts[b])); };
  MoveDef out = move;
  if (raw(ATK, B_ATK) > raw(SPA, B_SPA)) out.category = "physical";
  if (const json* tt = get(&move.raw, "teraTarget")) out.target = tt->get<std::string>();
  if (user.terastallized && *user.terastallized == "Stellar" && !truthy(get(&move.raw, "teraStellarPlain"))) {
    out.power = 100;
    out.onHitEffects.push_back(json{{"type", "stat"}, {"target", "self"}, {"stats", {{"atk", -1}, {"spa", -1}}}});
  }
  return out;
}

Battle::Hits Battle::rollHits(const std::optional<MultiHitDef>& mh, const BattleCreature* user) {
  if (!mh) return {1, false};
  if (mh->perHitAccuracy) return {mh->max ? *mh->max : mh->hits ? *mh->hits : 1, true};
  if (mh->hits && *mh->hits) return {*mh->hits, false};
  int lo = mh->min.value_or(2), hi = mh->max.value_or(5);
  if (user && truthy(get(user->hooks(), "multiHitMax"))) return {hi, false};
  if (user && lo == 2 && hi == 5 && truthy(get(heldOf(*user), "loadedDice"))) return {randInt(rng, 4, 5), false};
  if (lo == 2 && hi == 5) {  // 2 and 3 hits 35% each, 4 and 5 hits 15% each
    double r = rng.next();
    return {r < 0.35 ? 2 : r < 0.7 ? 3 : r < 0.85 ? 4 : 5, false};
  }
  return {randInt(rng, lo, hi), false};
}

bool Battle::rollCrit(int baseStage, const BattleCreature* user, const BattleCreature* target) {
  if (target && truthy(get(defHooks(user, *target), "critImmune"))) return false;
  if (target) for (const auto& [id, n] : sides[target->side].conditions) if (truthy(get(data.sideConditions.find(id), "blocksCrits"))) return false;
  if (target && truthy(get(defHooks(user, *target), "takesCrits"))) return true;
  if (user && truthy(get(user->hooks(), "quickDrawCrit")) && user->quickDrawTurn == turn) return true;
  int stage = baseStage + (user ? static_cast<int>(num(get(user->hooks(), "critStage"), 0)) : 0) + (user ? static_cast<int>(num(get(heldOf(*user), "critStage"), 0)) : 0);
  if (user) for (const auto& [v, n] : user->volatiles) {
    const json* vd = data.volatiles.find(v);
    const json* it = get(vd, "critStageIfTypes");
    const bool match = it && user->critTyped.count(v);
    stage += match ? static_cast<int>(num(get(it, "stage"), 0)) : static_cast<int>(num(get(vd, "critStage"), 0));
  }
  if (target && user) if (const json* cs = get(user->hooks(), "critStageByTargetHp")) {
    int best = 0;
    for (const auto& t : *cs) if (target->hp() < target->maxHp() * num(get(t, "below"), 0)) best = std::max(best, static_cast<int>(num(get(t, "stage"), 0)));
    stage += best;
  }
  if (target) {
    stage += static_cast<int>(num(get(defHooks(user, *target), "critStageAgainst"), 0));
    for (const auto& p : fieldParts()) if (const json* ca = get(p.mods, "critStageAgainstLastMove"))
      if (target->lastMoveId && jsonHas(get(ca, "moves"), *target->lastMoveId)) stage += static_cast<int>(num(get(ca, "stage"), 0));
    if (user) for (const auto& p : fieldParts())
      if (const double cf = num(get(p.mods, "critStageIfFaster"), 0); cf != 0 && stat(*user, SPE, IgnoreBoost::All) > stat(*target, SPE, IgnoreBoost::All)) stage += static_cast<int>(cf);
    if (user && truthy(firstFieldMod("critStageFromAccEva")))
      stage += std::max(0, user->boosts[boostIndex("acc")]) + std::max(0, user->boosts[boostIndex("eva")])
             + std::max(0, -target->boosts[boostIndex("acc")]) + std::max(0, -target->boosts[boostIndex("eva")]);
  }
  if (target && user && target->status() && jsonHas(get(user->hooks(), "alwaysCritAgainst"), *target->status())) stage = 3;
  if (user) if (const json* ac = get(user->hooks(), "alwaysCrit")) if ((ac->is_boolean() && ac->get<bool>()) || (ac->is_object() && condOk(*user, *ac))) stage = 3;
  double p = stage <= 0 ? 1.0 / 24 : stage == 1 ? 1.0 / 8 : stage == 2 ? 1.0 / 2 : 1;
  return chance(rng, p);
}

bool Battle::accuracyCheck(const BattleCreature& user, const BattleCreature& target, std::optional<double> accuracy, const MoveDef* move) {
  if (move && activeWeather()) if (const json* wa = get(&move->raw, "weatherAccuracy")) {
    auto it = wa->find(activeWeather()->id);
    if (it != wa->end()) accuracy = it->is_null() ? std::nullopt : std::optional<double>(it->get<double>());
  }
  if (!accuracy) return true;
  if (move) for (const auto& [v, n] : target.volatiles) {
    const json* vf = get(data.volatiles.find(v), "vulnerableToFlag");
    if (vf && truthy(get(vf, "sureHit")) && move->hasFlag(str(get(vf, "flag")))) return true;
  }
  if (hasVolatileWith(target, "sureHitAgainst")) return true;
  if (truthy(get(user.hooks(), "noGuard")) || truthy(get(target.hooks(), "noGuard")) || truthy(get(user.hooks(), "sureHit"))) return true;
  if (move) for (const auto& t : move->sureHitForTypes) if (user.hasType(t)) return true;
  int eva = move && move->ignoresTargetBoosts ? 0 : target.boosts[B_EVA];
  if (eva > 0 && (hasVolatileWith(target, "ignoresEvasion") || truthy(get(user.hooks(), "ignoresEvasion")))) eva = 0;
  const json* iae = get(user.hooks(), "ignoresAccEvaStages");
  const bool flat = iae && !jsonHas(get(iae, "unlessTargetAbilities"), target.ability);
  if (flat) eva = 0;
  double acc = *accuracy * accStageMult(std::max(-6, std::min(6, (flat ? 0 : user.boosts[B_ACC]) - eva)));
  acc *= num(get(heldOf(user), "accuracyMultiplier"), 1);
  for (const auto& [v, n] : user.volatiles.snapshot()) {
    const double nm = num(get(data.volatiles.find(v), "nextAccuracyMultiplier"), 0);
    if (nm != 0) { acc *= nm; auto& mu = const_cast<BattleCreature&>(user); mu.volatiles.erase(v); mu.volatileSource.erase(v); }
  }
  const double zl = num(get(heldOf(user), "accuracyIfMovingLast"), 0);
  if (zl != 0 && &target != &user && target.movedThisTurn) acc *= zl;
  acc *= num(get(heldOf(target), "evasionMultiplier"), 1);
  for (const auto& id : activePseudo()) acc *= num(get(data.pseudo.find(id), "accuracyMultiplier"), 1);
  acc *= fieldMods().accuracyMultiplier;
  if (move) if (auto al = get(user.hooks(), "accuracy"))
    for (auto& a : *al) if (moveMatches(a, *move, move->type)) acc *= num(get(a, "multiplier"), 1);
  if (const json* wsk = get(defHooks(&user, target), "statusMoveAccuracy"))
    if (move && move->category == "status" && &target != &user) acc = std::min(acc, wsk->get<double>());
  if (auto ev = get(defHooks(&user, target), "evasion"))
    for (auto& e : *ev) if (condOk(target, e)) acc *= num(get(e, "multiplier"), 1);
  return rng.next() * 100 < jsFloor(acc);
}

bool Battle::makesContact(const BattleCreature& user, const MoveDef& move) const {
  if ((!move.hasFlag("contact") && catOf(user, move) == move.category) || truthy(get(user.hooks(), "noContact"))) return false;
  const json* h = heldOf(user);
  const json* fp = get(h, "flagPower");
  return !truthy(get(h, "noContact")) && !(fp && truthy(get(fp, "noContact")) && move.hasFlag(str(get(fp, "flag"))));
}

// ======================================================================= end of turn
int Battle::highestStat(const BattleCreature& c) const {
  int best = ATK;
  for (int k : {DEF, SPA, SPD, SPE}) if (c.stats[k] > c.stats[best]) best = k;
  return best;
}

bool Battle::condOk(const BattleCreature& c, const json& k) const {
  if (const json* ia = get(k, "illusionActive")) if (ia->is_boolean() && (c.illusionOf != nullptr) != ia->get<bool>()) return false;
  if (const json* ts = get(k, "terastallized")) if (ts->is_boolean() && c.terastallized.has_value() != ts->get<bool>()) return false;
  if (const json* g = get(k, "grounded")) if (g->is_boolean() && isGrounded(c) != g->get<bool>()) return false;
  if (const json* f = get(k, "inForm")) if (c.resolveForm(f->get<std::string>()) != std::optional<Id>(c.formId)) return false;
  if (const json* sts = get(k, "statuses")) if (!(c.status() && jsonHas(sts, *c.status()))) return false;
  if (const json* tr = get(k, "terrain")) if (!fieldIs(tr)) return false;
  if (const json* w = get(k, "weather")) if (!(activeWeather() && jsonHas(w, activeWeather()->id))) return false;
  if (const json* st = get(k, "statused")) if (st->is_boolean() && static_cast<bool>(c.status()) != st->get<bool>()) return false;
  if (const json* h = get(k, "hpAtMost")) if (h->is_number() && c.hp() > c.maxHp() * h->get<double>()) return false;
  if (const json* fh = get(k, "fullHp"); fh && fh->is_boolean() && (c.hp() >= c.maxHp()) != fh->get<bool>()) return false;
  if (const json* il = get(k, "itemLost")) if (il->is_boolean() && (c.ref->item.has_value() && !c.item.has_value()) != il->get<bool>()) return false;
  if (const json* vs = get(k, "volatiles")) {
    bool any = false;
    for (auto& v : *vs) if (c.volatiles.has(v.get<std::string>())) any = true;
    if (!any) return false;
  }
  if (truthy(get(k, "movesLast"))) for (auto* o : allActive()) if (o != &c && !o->fainted() && !o->movedThisTurn) return false;
  if (const json* at = get(k, "activeTurnsBelow")) if (at->is_number() && c.activeTurns >= at->get<double>()) return false;
  if (const json* aa = get(k, "allyAbilities")) { const BattleCreature* al = allyOf(c); if (!al || al->fainted() || !jsonHas(aa, al->ability)) return false; }
  return true;
}

bool Battle::hasRecoil(const MoveDef& move) const {
  for (const auto& e : move.onHitEffects) if (str(get(e, "type")) == "recoil" && !truthy(get(e, "percentOfMaxHp"))) return true;
  return false;
}

bool Battle::hasSecondary(const MoveDef& move) const {
  if (move.category == "status") return false;
  if (truthy(get(&move.raw, "countsAsSecondary"))) return true;
  for (const auto& e : move.onHitEffects) if (e.contains("chance")) return true;
  return false;
}

bool Battle::moveMatches(const json& f, const MoveDef& move, const std::string& type, const HitInfo* hit) const {
  if (const json* ts = get(f, "types")) if (!jsonHas(ts, type)) return false;
  if (const json* fl = get(f, "flags")) {
    bool any = false;
    for (auto& x : *fl) if (move.hasFlag(x.get<std::string>())) { any = true; break; }
    if (!any) return false;
  }
  if (const json* cat = get(f, "category")) if (truthy(cat) && cat->get<std::string>() != move.category) return false;
  if (const json* mp = get(f, "maxPower")) if (mp->is_number() && move.power > mp->get<double>()) return false;
  if (const json* np = get(f, "minPriority")) if (np->is_number() && move.priority < np->get<double>()) return false;
  if (truthy(get(f, "multiHit")) && !move.multiHit) return false;
  if (truthy(get(f, "recoil")) && !hasRecoil(move)) return false;
  if (truthy(get(f, "secondary")) && !hasSecondary(move)) return false;
  if (truthy(get(f, "healing")) && !move.hasFlag("heal")) return false;
  if (truthy(get(f, "contact")) && !move.hasFlag("contact")) return false;
  if (truthy(get(f, "superEffective")) && !(hit && hit->eff > 1)) return false;
  if (truthy(get(f, "notVeryEffective")) && !(hit && hit->eff > 0 && hit->eff < 1)) return false;
  if (truthy(get(f, "crit")) && !(hit && hit->crit)) return false;
  return true;
}

int Battle::priorityBonus(const BattleCreature& c, const MoveDef& move) const {
  int bonus = 0;
  if (const json* pt = get(&move.raw, "priorityInTerrain"); pt && terrainUp(get(pt, "terrains")) && isGrounded(c)) bonus += static_cast<int>(num(get(pt, "amount"), 0));
  const json* list = get(c.hooks(), "priority");
  if (!list) return bonus;
  std::string type = resolveMoveType(c, move).type;
  for (auto& p : *list) if (condOk(c, p) && moveMatches(p, move, type)) bonus += static_cast<int>(num(get(p, "amount"), 0));
  return bonus;
}

// ======================================================================= fixed and variable damage
double Battle::weightOf(const BattleCreature& c) const {
  const SpeciesDef& sp = c.species();
  double m = num(get(c.hooks(), "weightMultiplier"), 1) * num(get(heldOf(c), "weightMultiplier"), 1);
  for (const auto& [v, n] : c.volatiles.snapshot()) m *= num(get(data.volatiles.find(v), "weightMultiplier"), 1);
  for (const auto& p : fieldParts()) m *= num(get(p.mods, "weightMultiplier"), 1);
  if (sp.weightKg && *sp.weightKg != 0) return *sp.weightKg * m;
  if (sp.baseDexId) if (const SpeciesDef* base = data.species.find(std::to_string(*sp.baseDexId))) if (base->weightKg) return *base->weightKg * m;
  return 1 * m;
}

double Battle::basePowerFor(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  double p = variableBase(user, target, move);
  if (get(&move.raw, "combo") && activeCombo && activeCombo->user == &user) p = activeCombo->power;
  if (move.powerPerBoost != 0) { int n = 0; for (int v : user.boosts) n += std::max(0, v); p += move.powerPerBoost * n; }
  if (const json* sp = get(&move.raw, "stockpilePower")) p = sp->get<double>() * user.stockpile;
  if (truthy(get(&move.raw, "hitsSwitchingTarget")) && pursued == &target) p *= 2;
  if (truthy(get(&move.raw, "chainsWithAllies")) && chained.count(&user)) p *= 2;
  if (get(&move.raw, "powerChance")) p *= chanceBoost;
  if (const json* pp = get(&move.raw, "powerIfPrecededBy"); pp && precedingMove && precedingMove->turn == turn && jsonHas(get(pp, "moves"), precedingMove->id)) p *= num(get(pp, "multiplier"), 1);
  if (calledBoost) p *= *calledBoost;
  if (truthy(get(&move.raw, "flingsItem"))) p = num(get(get(usableItem(user), "fling"), "power"), p);
  if (truthy(get(&move.raw, "naturalGift"))) p = num(get(get(usableItem(user), "naturalGift"), "power"), p);
  for (const auto& [v, n] : target.volatiles) {
    const json* vf = get(data.volatiles.find(v), "vulnerableToFlag");
    if (vf && num(get(vf, "powerMultiplier"), 0) != 0 && move.hasFlag(str(get(vf, "flag")))) p *= num(get(vf, "powerMultiplier"), 1);
  }
  if (const json* lt = get(&move.raw, "lockTurns"); lt && truthy(get(lt, "doublesEachTurn"))) {
    p *= std::pow(2.0, user.locked && user.locked->moveId == move.id ? user.locked->hits : 0);
    const std::string dv = str(get(lt, "doubledByVolatile"));
    if (!dv.empty() && user.volatiles.has(dv)) p *= 2;
  }
  if (get(&move.raw, "randomPower") && rolledPower) if (const json* rp = get(&*rolledPower, "power")) p = rp->get<double>();
  if (const json* pf = get(&move.raw, "powerPerFaintedAlly")) {
    int n = 0;
    for (const auto& m : sides[user.side].party) if (m->fainted()) n++;
    p += pf->get<double>() * n;
  }
  if (const json* pt = get(&move.raw, "powerPerTimesHit")) p = std::min(num(get(pt, "max"), 0), p + num(get(pt, "step"), 0) * user.timesHit);
  if (const json* cp = get(&move.raw, "consecutivePower"))
    p = std::min(num(get(cp, "max"), 0), p * std::pow(num(get(cp, "multiplier"), 0), user.moveStreak && user.moveStreak->id == move.id ? user.moveStreak->n : 0));
  if (get(&move.raw, "fieldStreakPower")) { auto it = moveTurnStreaks.find(move.id); if (it != moveTurnStreaks.end() && it->second.turn == turn) p *= it->second.n; }
  if (move.powerBoost.is_array())
    for (const auto& pb : move.powerBoost) {
      const json* sts = get(pb, "statuses");
      auto st = [&](const BattleCreature& c) { return c.status() && (!sts || jsonHas(sts, *c.status())); };
      const std::string w = str(get(pb, "when"));
      bool ok = w == "targetStatus" ? st(target) : w == "userStatus" ? st(user)
        : w == "targetBelowHalf" ? target.hp() * 2 <= target.maxHp() : w == "userNoItem" ? !user.item
        : w == "targetHasItem" ? itemRemovable(target)
        : w == "userHitByTarget" ? user.hitBy.count(&target) > 0 : w == "targetMoved" ? target.movedThisTurn
        : w == "targetNotMoved" ? !target.movedThisTurn : w == "targetDamaged" ? target.damagedThisTurn
        : w == "targetInvulnerable" ? target.locked && target.locked->kind == "charge" && !target.locked->invulnerable.empty() && (!get(pb, "tags") || jsonHas(get(pb, "tags"), target.locked->invulnerable))
        : w == "weather" ? activeWeather() && (!get(pb, "weathers") || jsonHas(get(pb, "weathers"), activeWeather()->id))
        : w == "allyFaintedLastTurn" ? sides[user.side].lastFaintTurn >= 0 && sides[user.side].lastFaintTurn == turn - 1
        : w == "userLoweredThisTurn" ? user.loweredTurn == turn
        : w == "userFailedLastTurn" ? user.failedTurn >= 0 && user.failedTurn == turn - 1
        : w == "canSteal" ? !user.item && itemRemovable(target) && !truthy(get(target.hooks(), "stickyHold"))
        : w == "terrain" ? terrainUp(get(pb, "terrains")) && (!get(pb, "grounded") || isGrounded(str(get(pb, "grounded")) == "user" ? user : target))
        : w == "superEffective" ? effectiveness(resolveMoveType(user, move).type, target, &user, &move) > 1 : false;
      if (ok) p = modify(p, num(get(pb, "multiplier"), 1));
    }
  return p;
}

double Battle::variableBase(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  const json& vp = move.variablePower;
  if (!vp.is_object()) return move.power;
  const std::string kind = str(get(vp, "kind"));
  if (kind == "targetWeight") {
    double w = weightOf(target);
    return w < 10 ? 20 : w < 25 ? 40 : w < 50 ? 60 : w < 100 ? 80 : w < 200 ? 100 : 120;
  }
  if (kind == "weightRatio") {
    double r = weightOf(user) / weightOf(target);
    for (const auto& p : fieldParts()) r *= num(get(p.mods, "weightRatioMultiplier"), 1);
    return r >= 5 ? 120 : r >= 4 ? 100 : r >= 3 ? 80 : r >= 2 ? 60 : 40;
  }
  if (kind == "userHpLow") {
    double p = jsFloor((48.0 * user.hp()) / user.maxHp());
    return p <= 1 ? 200 : p <= 4 ? 150 : p <= 9 ? 100 : p <= 16 ? 80 : p <= 32 ? 40 : 20;
  }
  if (kind == "targetHpHigh") return std::max(1.0, jsFloor((num(get(vp, "max"), 120) * target.hp()) / target.maxHp()));
  if (kind == "targetBoosts") {
    int n = 0;
    for (int b : target.boosts) n += std::max(0, b);
    return std::min(num(get(vp, "max"), 200), 60.0 + 20 * n);
  }
  if (kind == "ppLeft") {
    int pp = 0;
    for (const auto& m : user.ref->moves) if (m.id == move.id) { pp = m.pp; break; }
    return pp >= 4 ? 40 : pp == 3 ? 50 : pp == 2 ? 60 : pp == 1 ? 80 : 200;
  }
  if (kind == "friendship") return std::max(1.0, jsFloor((friendshipOf(*user.ref) * 10) / 25.0));
  if (kind == "unfriendship") return std::max(1.0, jsFloor(((255 - friendshipOf(*user.ref)) * 10) / 25.0));
  if (kind == "userHpHigh") return std::max(1.0, jsFloor((num(get(vp, "max"), 150) * user.hp()) / user.maxHp()));
  if (kind == "slowerIsStronger") return std::min(150.0, jsFloor((25 * speed(target)) / std::max(1.0, speed(user))) + 1);
  if (kind == "fasterIsStronger") {
    double ts = speed(target);
    double r = ts > 0 ? speed(user) / ts : 0;
    return r >= 4 ? 150 : r >= 3 ? 120 : r >= 2 ? 80 : r >= 1 ? 60 : 40;
  }
  return move.power;
}

std::optional<double> Battle::fixedDamageFor(const BattleCreature& user, const BattleCreature& target, const MoveDef& move) const {
  const json& fd = move.fixedDamage;
  if (!fd.is_object()) return std::nullopt;
  const std::string kind = str(get(fd, "kind"));
  if (kind == "userLevel") return jsFloor(user.ref->level * num(get(fd, "value"), 1));
  if (kind == "levelRandom") return std::max(1.0, jsFloor((user.ref->level * (levelRoll ? *levelRoll : 100)) / 100.0));
  if (kind == "targetHpFraction") return std::max(1.0, jsFloor(target.hp() * num(get(fd, "value"), 0.5)));
  if (kind == "amount") return num(get(fd, "value"), 0);
  if (kind == "hpDifference") return target.hp() > user.hp() ? std::optional<double>(target.hp() - user.hp()) : std::nullopt;
  if (kind == "userHp") return static_cast<double>(user.hp());
  if (kind == "counter") {
    const auto& h = user.lastHit;
    const json* cat = get(fd, "category");
    if (h && h->from == &target && (!truthy(cat) || h->category == cat->get<std::string>())) return std::max(1.0, jsFloor(h->amount * num(get(fd, "value"), 1)));
    return std::nullopt;
  }
  if (kind == "ohko") {
    if (target.ref->level > user.ref->level) return std::nullopt;
    if (auto im = get(fd, "immuneTypes")) for (const auto& t : *im) if (t.is_string() && target.hasType(t.get<std::string>())) return std::nullopt;
    return static_cast<double>(target.hp());
  }
  return std::nullopt;
}

}  // namespace ashveil
