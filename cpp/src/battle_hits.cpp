/** How a damaging move is carried out: what each hit sets off. Mirrors src/battle/hits.ts. */
#include "battle_internal.h"

namespace ashveil {

void Battle::afterHitItems(BattleCreature& user, BattleCreature& target, const MoveDef& move, double eff, const std::string& type) {
  const json* th = heldOf(target);
  std::string tName = itemName(target.item);
  if (truthy(get(th, "airborneUntilHit")) && !target.fainted()) { target.item.reset(); msg(target.name() + "'s " + tName + " popped!"); }
  else if (get(th, "superEffectiveStats") && eff > 1 && !target.fainted()) {
    target.item.reset();
    msg(target.name() + "'s " + tName + " activated!");
    boost(target, *get(th, "superEffectiveStats"));
  } else if (truthy(get(th, "superEffectiveHeal")) && eff > 1 && !target.fainted() && canEatBerry(target)) {
    const double pct = num(get(th, "superEffectiveHeal"), 0);
    consumeItem(target);
    healMI(target, target.maxHp() * pct * berryMult(target));
    msg(target.name() + " restored HP using its " + tName + "!");
  } else if (const json* oh = get(th, "onHitStats"); oh && !target.fainted() && move.category != "status"
             && (!get(oh, "categories") || jsonHas(get(oh, "categories"), move.category))
             && (!get(oh, "types") || jsonHas(get(oh, "types"), type)) && (!truthy(get(th, "berry")) || canEatBerry(target))) {
    msg(target.name() + "'s " + tName + " activated!");
    json st = scaled((*oh)["stats"], truthy(get(th, "berry")) ? berryMult(target) : 1);
    consumeItem(target);
    boost(target, st);
  }
  if (const json* rt = get(th, "retaliate"); rt && move.category == str(get(rt, "category")) && !user.fainted()
      && !truthy(get(user.hooks(), "magicGuard")) && canEatBerry(target)) {
    const double pct = num(get(rt, "percent"), 0);
    consumeItem(target);
    msg(user.name() + " was hurt by " + target.name() + "'s " + tName + "!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * pct)), {true, nullptr});
  }
  if ((truthy(get(th, "ejectOnHit")) || (truthy(get(th, "dragsAttacker")) && user.side != target.side)) && !target.fainted() && !user.fainted()) {
    if (truthy(get(th, "ejectOnHit"))) queueEject({&target, nullptr, &user});
    else queueEject({&target, &user, &user});
  }
  if (truthy(get(th, "contactDamagePercent")) && makesContact(user, move) && !user.fainted()) {
    msg(user.name() + " was hurt by " + target.name() + "'s " + tName + "!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * num(get(th, "contactDamagePercent"), 0))), {true, nullptr});
  }
  const json* uh = heldOf(user);
  bool flinchesAlready = false;
  for (const auto& e : move.onHitEffects) if (str(get(e, "type")) == "volatile" && str(get(e, "volatile")) == "flinch") flinchesAlready = true;
  const double fc = std::max(num(get(uh, "flinchChance"), 0), num(get(user.hooks(), "flinchChance"), 0));
  if (fc != 0 && !flinchesAlready && !target.fainted() && !jsonHas(get(target.hooks(), "volatileImmunities"), "flinch")
      && !truthy(get(defHooks(&user, target), "blockSecondaries")) && !truthy(get(th, "blockSecondaries")) && chance(rng, fc / 100))
    target.volatiles.set("flinch", 1);
}

void Battle::afterDamagingHit(BattleCreature& user, BattleCreature& target, const MoveDef& move, const std::string& moveType, bool crit) {
  if (!target.fainted()) breakIllusion(target);
  contactAbility(user, target, move);
  spitGulpCatch(user, target);
  if (crit && !target.fainted()) if (const json* oc = get(target.hooks(), "onCritTaken")) boost(target, *get(oc, "stats"));
  const json* hd = get(user.hooks(), "onHitDealt");
  if (hd && !target.fainted() && (!truthy(get(hd, "contactOnly")) || makesContact(user, move)) && chance(rng, num(get(hd, "chance"), 0) / 100)
      && !(get(hd, "randomStatus") && randomStatusBlocked(*get(hd, "randomStatus"), user, target))) {
    const json* rs = get(hd, "randomStatus");
    const json* only = rs ? get(rs, "onlyFor") : nullptr;
    const json* oneOf = get(hd, "statusOneOf");
    std::string st = only && jsonHas(get(only, "abilities"), target.ability) ? str(get(only, "status"))
        : oneOf && oneOf->is_array() && !oneOf->empty() ? (*oneOf)[randInt(rng, 0, static_cast<int>(oneOf->size()) - 1)].get<std::string>() : str(get(hd, "status"));
    statusTypeBypass = truthy(get(hd, "ignoresTypeImmunity"));
    if (!target.status() && !statusImmune(target, st, &user)) inflictStatus(target, st, &user);
    statusTypeBypass = false;
  }
  if (truthy(get(user.hooks(), "stealsOnHit")) && !user.fainted()) stealItem(user, target);
  if (const json* of = get(target.hooks(), "onFainted")) if (target.fainted() && !user.fainted() && (!truthy(get(of, "contactOnly")) || makesContact(user, move)) && !dampActive(user, &target)) {
    double amt = truthy(get(of, "lastHp")) ? (target.lastHit ? target.lastHit->amount : 0) : jsFloor(user.maxHp() * num(get(of, "damagePercent"), 0));
    if (amt > 0) { msg("[" + abilityName(target) + "] " + user.name() + " was hurt!"); applyDamage(user, std::max(1.0, amt), {true, nullptr}); }
  }
  const json* dh = get(target.hooks(), "onDamagingHit");
  if (!dh) return;
  if (auto s = get(dh, "stats")) if (!target.fainted() && moveMatches(*dh, move, moveType)) boost(target, *s);
  if (moveMatches(*dh, move, moveType)) {
    if (const json* av = get(dh, "attackerVolatile")) {
      std::string id = str(get(av, "id"));
      const json* ch = get(av, "chance");
      if (target.fainted() && get(av, "faintChance")) ch = get(av, "faintChance");
      if (!user.fainted() && !user.volatiles.has(id) && (!ch || chance(rng, num(ch, 0) / 100))) addVolatile(target, user, id, std::nullopt);
    }
    if (const json* as = get(dh, "attackerStats")) if (!user.fainted()) boost(user, *as, &target);
    if (const json* sv = get(dh, "selfVolatile")) { std::string id = sv->get<std::string>(); if (!target.fainted() && !target.volatiles.has(id)) addVolatile(target, target, id, std::nullopt); }
    if (const json* os = get(dh, "othersStats")) for (auto* o : allActive()) if (o != &target && !o->fainted()) boost(*o, *os, &target);
    if (const json* sw = get(dh, "setWeather")) { Id w = idOf(*sw); if (!(weather && weather->id == w)) setWeather(w, std::nullopt, &target); }
    if (const json* st = get(dh, "setTerrain")) { Id t = idOf(*st); if (!fieldIs(t)) setTerrain(t, std::nullopt, &target); }
    if (const json* sh = get(dh, "setHazardOnAttacker")) if (const json* hz = data.hazards.find(idOf(*sh))) {
      Side& side = sides[user.side];
      Id id = idOf(*sh);
      int cur = side.hazards.ptr(id) ? *side.hazards.ptr(id) : 0;
      if (cur < static_cast<int>(num(get(hz, "maxLayers"), 1))) { side.hazards.set(id, cur + 1); msg("[" + abilityName(target) + "] " + str(get(hz, "name")) + " scattered around " + user.name() + "'s side!"); }
    }
  }
  const json* cs = get(dh, "contactStacks");
  if (cs && makesContact(user, move) && !user.fainted()) {
    target.contactStacks = std::min(static_cast<int>(num(get(cs, "max"), 0)), target.contactStacks + 1);
    const json* steps = get(cs, "recoilSteps");
    double pct = steps && steps->is_array() && !steps->empty()
        ? frac(&(*steps)[std::min(target.contactStacks, static_cast<int>(steps->size())) - 1])
        : frac(get(cs, "recoilPercentPerStack")) * target.contactStacks;
    double dmg = jsFloor(user.maxHp() * pct);
    msg(user.name() + " was hurt by " + target.name() + "'s barbs (x" + std::to_string(target.contactStacks) + ")!");
    applyDamage(user, dmg, {true, nullptr});
  }
}

void Battle::contactAbility(BattleCreature& user, BattleCreature& target, const MoveDef& move) {
  const json* oc = get(target.hooks(), "onContact");
  if (!oc || !makesContact(user, move) || user.fainted()) return;
  if (truthy(get(oc, "damagePercent"))) {
    msg(user.name() + " was hurt by " + target.name() + "'s " + abilityName(target) + "!");
    applyDamage(user, std::max(1.0, jsFloor(user.maxHp() * frac(get(oc, "damagePercent")))), {true, nullptr});
    if (user.fainted()) return;
  }
  const json* statuses = get(oc, "statuses");
  bool hasStatuses = statuses && statuses->is_array() && !statuses->empty();
  const json* as = get(oc, "attackerStats");
  const json* vol = get(oc, "volatile");
  if (const json* bv = get(oc, "bothVolatile")) {
    std::string v = bv->get<std::string>();
    if (!user.volatiles.has(v)) {
      const json* d = get(data.volatiles.find(v), "duration");
      int turns = d && d->is_number() ? d->get<int>() : -1;
      if (const json* bt = get(oc, "bothVolatileTurns")) turns = bt->get<int>();
      const json* bm = get(oc, "bothMessage");
      msg("[" + abilityName(target) + "] " + (bm ? bm->get<std::string>() : std::string("Both creatures will faint in three turns!")));
      for (BattleCreature* c : {&user, &target}) if (!c->fainted() && !c->volatiles.has(v)) c->volatiles.set(v, turns);
      if (truthy(get(oc, "trapsAttacker")) && !user.fainted() && !user.volatiles.has("trapped")) addVolatile(target, user, "trapped", std::nullopt);
    }
  }
  auto copyable = [&](const BattleCreature& c) { return !truthy(get(get(data.abilities.find(c.ability), "hooks"), "cantBeCopied")) && !truthy(get(heldOf(c), "abilityShield")); };
  bool give = truthy(get(oc, "giveAbility")), swap = truthy(get(oc, "swapAbility"));
  if ((give || swap) && user.ability != target.ability && copyable(user) && copyable(target)) {
    Id mine = target.ability, theirs = user.ability;
    user.ability = mine;
    if (swap) { target.ability = theirs; msg("[" + abilityName(user) + "] " + target.name() + " swapped abilities with " + user.name() + "!"); }
    else msg("[" + abilityName(user) + "] " + user.name() + "'s ability became " + abilityName(user) + "!");
  }
  if (truthy(get(oc, "stealItem")) && !target.fainted() && !target.item) stealItem(target, user);
  if (!hasStatuses && !truthy(as) && !truthy(vol)) return;
  if (const json* ch = get(oc, "chance")) if (!chance(rng, num(ch, 0) / 100)) return;
  if (hasStatuses && !user.status()) {
    int n = static_cast<int>(statuses->size());
    std::string s = n == 1 ? (*statuses)[0].get<std::string>() : (*statuses)[static_cast<size_t>(randInt(rng, 0, n - 1))].get<std::string>();
    if (!statusImmune(user, s, &target)) inflictStatus(user, s, &target);
  }
  if (truthy(as)) boost(user, *as, &target);
  if (truthy(vol)) {
    std::string v = vol->get<std::string>();
    if (!user.volatiles.has(v) && (v != "infatuation" || effectConditionMet(&STR_OPPOSITE_GENDER, target, user))) addVolatile(target, user, v, std::nullopt);
  }
}

}  // namespace ashveil
