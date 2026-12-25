/** Held items, berries, items from the bag, catching and running away. Mirrors src/battle/items.ts. */
#include "battle_internal.h"

namespace ashveil {

std::string Battle::itemName(const std::optional<Id>& id) const {
  if (!id) return "";
  const json* it = data.items.find(*id);
  return it ? str(get(it, "name"), "undefined") : "undefined";
}

void Battle::checkPinchHeal(BattleCreature& c) {
  const json* held = heldOf(c);
  const json* h = get(held, "pinchHeal");
  const json* ps = get(held, "pinchStats");
  const json* pv = get(held, "pinchVolatile");
  if (c.fainted() || !canEatBerry(c)) return;
  if (h && c.hp() <= c.maxHp() * pinchAt(c, get(h, "belowPercent"))) {
    std::string name = itemName(c.item);
    double m = berryMult(c);
    const json* amt = get(h, "amount");
    consumeItem(c);
    const std::string lowers = str(get(h, "confuseIfLowers"));
    healMI(c, amt ? amt->get<double>() * m : c.maxHp() * frac(get(h, "healPercent")) * m);
    msg(c.name() + " restored HP using its " + name + "!");
    if (!lowers.empty()) {
      const NatureDef* nd = data.natures.find(c.ref->nature);
      if (nd && nd->minus >= 0 && nd->minus == statIndex(lowers) && !c.volatiles.has("confusion")) addVolatile(c, c, "confusion", std::nullopt);
    }
  } else if (ps && c.hp() <= c.maxHp() * pinchAt(c, get(ps, "belowPercent"))) {
    std::string name = itemName(c.item);
    double m = berryMult(c);
    const json* pst = get(ps, "stats");
    json st = pst ? scaled(*pst, m) : json();
    const double rs = num(get(ps, "randomStat"), 0);
    consumeItem(c);
    msg(c.name() + " used its " + name + "!");
    if (pst) boost(c, st);
    if (rs != 0) {
      std::vector<std::string> open;
      for (const char* k : {"atk", "def", "spa", "spd", "spe"}) if (c.boosts[boostIndex(k)] < 6) open.push_back(k);
      if (!open.empty()) {
        json r = json::object();
        r[open[static_cast<size_t>(jsFloor(rng.next() * static_cast<double>(open.size())))]] = rs * m;
        boost(c, r);
      }
    }
  } else if (pv && c.hp() <= c.maxHp() * pinchAt(c, get(pv, "belowPercent")) && !c.volatiles.has(str(get(pv, "volatile")))) {
    std::string name = itemName(c.item);
    std::string vol = str(get(pv, "volatile"));
    consumeItem(c);
    msg(c.name() + " used its " + name + "!");
    addVolatile(c, c, vol, std::nullopt);
  }
}

bool Battle::canEatBerry(const BattleCreature& c) const {
  if (!truthy(get(heldOf(c), "berry"))) return true;
  for (auto* f : sides[c.side == 0 ? 1 : 0].active) if (f && !f->fainted() && truthy(get(f->hooks(), "blocksFoeBerries"))) return false;
  return true;
}

double Battle::pinchAt(const BattleCreature& c, const json* below) const {
  double b = frac(below);
  return truthy(get(c.hooks(), "earlyPinchBerries")) && truthy(get(heldOf(c), "berry")) && b <= 0.25 ? 0.5 : b;
}

void Battle::consumeItem(BattleCreature& c) {
  std::optional<Id> id = c.item;
  bool berry = truthy(get(heldOf(c), "berry"));
  c.item.reset();
  if (id) { c.lastConsumed = id; c.itemUsedTurn = turn; }
  if (id) if (BattleCreature* g = allyOf(c); g && truthy(get(g->hooks(), "passesItemToAlly")) && std::find(symbiosisQueue.begin(), symbiosisQueue.end(), &c) == symbiosisQueue.end()) symbiosisQueue.push_back(&c);
  if (!id || !berry) return;
  c.lastBerry = id;
  c.ateBerry = true;
  if (truthy(get(c.hooks(), "reuseBerry")) && !c.cudChew) c.cudChew = BattleCreature::CudChew{*id, 2};
  if (const json* hb = get(c.hooks(), "berryHealBonus")) if (truthy(hb) && !c.fainted() && c.hp() < c.maxHp()) {
    heal(c, jsFloor(c.maxHp() * hb->get<double>()));
    msg("[" + abilityName(c) + "] " + c.name() + " restored HP.");
  }
}

void Battle::eatBerryAgain(BattleCreature& c, const Id& id) {
  if (!fieldHeld(id) || c.fainted()) return;
  msg("[" + abilityName(c) + "] " + c.name() + " ate its " + itemName(id) + " again!");
  applyBerry(c, id);
}

void Battle::applyBerry(BattleCreature& c, const Id& id) {
  const json* h = fieldHeld(id);
  if (!h || c.fainted()) return;
  double m = berryMult(c);
  if (const json* ph = get(h, "pinchHeal")) {
    const json* amt = get(ph, "amount");
    healMI(c, amt ? amt->get<double>() * m : c.maxHp() * frac(get(ph, "healPercent")) * m);
    const std::string lowers = str(get(ph, "confuseIfLowers"));
    if (!lowers.empty()) {
      const NatureDef* nd = data.natures.find(c.ref->nature);
      if (nd && nd->minus >= 0 && nd->minus == statIndex(lowers) && !c.volatiles.has("confusion")) addVolatile(c, c, "confusion", std::nullopt);
    }
  }
  if (const json* se = get(h, "superEffectiveHeal"); se && num(se, 0) != 0) healMI(c, c.maxHp() * se->get<double>() * m);
  if (const json* ps = get(h, "pinchStats")) {
    if (const json* pst = get(ps, "stats")) boost(c, scaled(*pst, m));
    const double rs = num(get(ps, "randomStat"), 0);
    if (rs != 0) {
      std::vector<std::string> open;
      for (const char* k : {"atk", "def", "spa", "spd", "spe"}) if (c.boosts[boostIndex(k)] < 6) open.push_back(k);
      if (!open.empty()) {
        json r = json::object();
        r[open[static_cast<size_t>(jsFloor(rng.next() * static_cast<double>(open.size())))]] = rs * m;
        boost(c, r);
      }
    }
  }
  if (const json* oh = get(h, "onHitStats")) boost(c, scaled((*oh)["stats"], m));
  if (const json* pv = get(h, "pinchVolatile")) {
    const std::string vol = str(get(pv, "volatile"));
    if (!c.volatiles.has(vol)) addVolatile(c, c, vol, std::nullopt);
  }
  if (const json* pr = get(h, "ppRestore"); pr && num(pr, 0) != 0) {
    MoveSlot* slot = nullptr;
    for (auto& x : c.ref->moves) if (x.pp == 0) { slot = &x; break; }
    if (!slot) for (auto& x : c.ref->moves) if (x.pp < x.maxPp) { slot = &x; break; }
    if (slot) {
      slot->pp = std::min(slot->maxPp, slot->pp + static_cast<int>(num(pr, 0)));
      msg(c.name() + " restored " + data.getMove(slot->id).name + "'s PP!");
    }
  }
  const json* cure = get(h, "curesStatus");
  if (c.status() && cure && ((cure->is_boolean() && cure->get<bool>()) || jsonHas(cure, *c.status()))) { c.setStatus(std::nullopt); msg(c.name() + " was cured of its status!"); }
  if (const json* cv = get(h, "curesVolatiles")) for (auto& v : *cv) if (c.volatiles.has(v.get<std::string>())) endVolatile(c, v.get<std::string>());
}

void Battle::berryUpkeep(BattleCreature& c) {
  if (c.fainted()) return;
  if (const json* rg = get(c.hooks(), "regrowBerry")) if (!c.item && c.lastBerry) {
    bool always = activeWeather() && jsonHas(get(rg, "alwaysInWeather"), activeWeather()->id);
    if (always || chance(rng, num(get(rg, "chance"), 0) / 100)) {
      c.item = c.lastBerry;
      msg("[" + abilityName(c) + "] " + c.name() + " harvested one " + itemName(c.item) + "!");
    }
  }
  if (c.cudChew && --c.cudChew->turns <= 0) { Id id = c.cudChew->item; c.cudChew.reset(); eatBerryAgain(c, id); }
  checkPinchHeal(c);
  const json* cure = get(heldOf(c), "curesStatus");
  if (c.status() && cure && ((cure->is_boolean() && cure->get<bool>()) || jsonHas(cure, *c.status())) && canEatBerry(c)) {
    msg(c.name() + "'s " + itemName(c.item) + " cured its status!");
    consumeItem(c);
    c.setStatus(std::nullopt);
  }
}

std::vector<Battle::Find> Battle::afterBattleFinds() {
  std::vector<Find> out;
  for (auto& up : sides[0].party) {
    BattleCreature& c = *up;
    const json* ab = get(c.hooks(), "afterBattleItem");
    const json* items = get(ab, "items");
    if (!ab || c.ref->item || !items || items->empty()) continue;
    const double p = get(ab, "chance") ? num(get(ab, "chance"), 0) : num(get(ab, "chancePerTenLevels"), 0) * std::ceil(c.ref->level / 10.0);
    if (!chance(rng, std::min(1.0, p))) continue;
    const Id item = items->size() == 1 ? (*items)[0].get<std::string>() : (*items)[randInt(rng, 0, static_cast<int>(items->size()) - 1)].get<std::string>();
    if (data.items.has(item)) out.push_back({c.ref, item});
  }
  return out;
}

void Battle::runSymbiosis() {
  while (!symbiosisQueue.empty()) {
    BattleCreature* c = symbiosisQueue.front();
    symbiosisQueue.erase(symbiosisQueue.begin());
    BattleCreature* g = allyOf(*c);
    if (!g || g->fainted() || c->fainted() || c->item || !g->item || !truthy(get(g->hooks(), "passesItemToAlly")) || !itemRemovable(*g)) continue;
    c->item = g->item; g->item.reset();
    msg("[" + abilityName(*g) + "] " + g->name() + " shared its " + itemName(c->item) + " with " + c->name() + "!");
  }
}

void Battle::useFieldSeed(BattleCreature& c, const json& s) {
  const std::string name = itemName(c.item);
  msg(c.name() + "'s " + name + " activated!");
  consumeItem(c);
  if (const json* r = get(&s, "rule")) applyFieldRule(*r, name, {&c});
  if (const json* ts = get(&s, "types"); ts && !c.fainted()) {
    std::vector<std::string> t;
    std::string joined;
    for (const auto& x : *ts) { t.push_back(x.get<std::string>()); joined += (joined.empty() ? "" : "/") + x.get<std::string>(); }
    c.setTypes(t);
    msg(c.name() + " became " + joined + " type!");
  }
  if (const json* ab = get(&s, "ability"); ab && !c.fainted()) { c.ability = ab->get<std::string>(); msg(c.name() + "'s ability became " + abilityName(c) + "!"); }
  if (const json* ms = get(&s, "moves"))
    for (const auto& id : *ms) if (!c.fainted() && data.moves.has(id.get<std::string>())) { std::vector<int> once; applyEffects(c, data.getMove(id.get<std::string>()), {&c}, once, 0); }
  if (const json* ef = get(&s, "effects"); ef && !ef->empty() && !c.fainted()) {
    MoveDef m = fallbackMove();
    m.id = "field-seed";
    m.category = "status";
    m.onHitEffects = *ef;
    std::vector<int> once;
    applyEffects(c, m, {&c}, once, 0);
  }
  if (const json* hz = get(&s, "hazardsBothSides"))
    for (const auto& h : *hz) {
      const std::string hid = h.get<std::string>();
      const json* def = data.hazards.find(hid);
      if (!def) continue;
      for (auto& side : sides) if (!side.hazards.has(hid)) side.hazards.set(hid, 1);
      msg(str(get(def, "name")) + " was laid on both sides!");
    }
  if (truthy(get(&s, "recharge")) && !c.fainted()) c.volatiles.set("recharge", -1);
}

void Battle::activationItems() {
  std::vector<std::string> fields;
  if (terrain) fields.push_back(terrain->id);
  if (overlay) fields.push_back(overlay->id);
  for (auto* c : allActive()) {
    if (const json* bh = get(c->hooks(), "boostHighestStat"); bh && !c->boosterActive && truthy(get(heldOf(*c), "boostsHighestStat")) && !condOk(*c, *bh)) {
      msg(c->name() + " used its " + itemName(c->item) + " to activate its " + abilityName(*c) + "!");
      consumeItem(*c);
      c->boosterActive = true;
    }
    if (const json* fs = get(heldOf(*c), "fieldSeeds")) {
      const json* seed = nullptr;
      if (terrain) seed = get(fs, terrain->id);
      if (!seed && overlay) seed = get(fs, overlay->id);
      if (seed) { json copy = *seed; useFieldSeed(*c, copy); continue; }
    }
    const json* w = get(heldOf(*c), "whenActive");
    if (!w) continue;
    bool on = false;
    if (auto fs = get(w, "fields")) for (auto& f : *fs) for (auto& id : fields) if (f.get<std::string>() == id) on = true;
    if (!on) if (auto ps = get(w, "pseudo")) for (auto& p : *ps) if (pseudo.has(p.get<std::string>())) on = true;
    if (!on) continue;
    msg(c->name() + "'s " + itemName(c->item) + " activated!");
    json st = (*w)["stats"];
    consumeItem(*c);
    boost(*c, st);
  }
}

void Battle::missItem(BattleCreature& user) {
  queueStageEvent("miss");
  const json* st = get(heldOf(user), "onMissStats");
  if (!st || user.fainted()) return;
  msg(user.name() + "'s " + itemName(user.item) + " activated!");
  json copy = *st;
  consumeItem(user);
  boost(user, copy);
}

void Battle::afterMoveItem(BattleCreature& user, const MoveDef& move) {
  const json* am = get(heldOf(user), "afterMoveStats");
  if (am && !user.fainted() && move.hasFlag(str(get(am, "flag")))) {
    msg(user.name() + "'s " + itemName(user.item) + " activated!");
    json copy = (*am)["stats"];
    consumeItem(user);
    boost(user, copy);
  }
  const json* ha = get(user.hooks(), "afterMoveStats");
  if (ha && !user.fainted() && move.hasFlag(str(get(ha, "flag")))) { json copy = (*ha)["stats"]; boost(user, copy); }
}

// ======================================================================= items / capture / run
void Battle::useItem(Side& side, const Id& itemId, int partyIndex) {
  const json& item = data.getItem(itemId);
  if (partyIndex < 0 || partyIndex >= static_cast<int>(side.party.size())) return;
  BattleCreature& c = *side.party[partyIndex];
  const json* h = get(item, "heal");
  if (!h) return;
  if (truthy(get(h, "revive"))) {
    // only a fainted creature that is not holding a place on the field
    if (!c.fainted() || std::find(side.active.begin(), side.active.end(), &c) != side.active.end()) { msg("It won't have any effect."); return; }
    c.setHp(std::max(1.0, jsFloor(c.maxHp() * num(get(h, "percent"), 0.5))));
    c.setStatus(std::nullopt);
    msg(c.name() + " was revived!");
    return;
  }
  if (c.fainted()) { msg("It won't have any effect."); return; }
  if (truthy(get(h, "hp"))) heal(c, num(get(h, "hp"), 0));
  if (truthy(get(h, "percent"))) heal(c, c.maxHp() * num(get(h, "percent"), 0));
  if (truthy(get(h, "cureStatus"))) c.setStatus(std::nullopt);
  msg("Used " + str(get(item, "name")) + " on " + c.name() + ".");
}

double Battle::captureChance(const BattleCreature& target, double ballRate) const {
  double cr = target.species().catchRate.value_or(45);
  double statusBonus = target.hasStatus("slp") || target.hasStatus("frz") ? 2.5 : target.status() ? 1.5 : 1;
  double a = ((3.0 * target.maxHp() - 2.0 * target.hp()) * cr * ballRate * statusBonus) / (3.0 * target.maxHp());
  return std::min(1.0, a / 255);
}

void Battle::tryCapture(BattleCreature&, const Id& itemId) {
  if (!opts.wild) { msg("You can't capture another trainer's creature!"); return; }
  BattleCreature* target = nullptr;
  for (auto* c : sides[1].active) if (c && !c->fainted()) { target = c; break; }
  double rate = num(get(get(data.getItem(itemId), "capture"), "rate"), 1);
  if (!target) return;
  if (target->boss && !truthy(get(target->boss, "capturable"))) { msg("It can't be caught!"); return; }
  if (target->shields > 0) { msg(target->name() + " is shielded and can't be caught yet!"); return; }
  if (rng.next() < captureChance(*target, rate)) {
    std::string n = target->name();
    if (auto p = n.find("Foe "); p != std::string::npos) n.erase(p, 4);
    msg("Caught! " + n + " joined you.");
    target->ref->item = target->item;  // a knocked-off or used-up item stays gone
    target->resetOnSwitchOut();
    if (target->boss) releaseBoss(*target);
    captured = target->ref;
    finish();
    winner = 0;
  } else { msg("Oh no! It broke free!"); if (!failedBall) failedBall = itemId; }
}

void Battle::releaseBoss(BattleCreature& c) {
  if (c.originalMoves) c.ref->moves = *c.originalMoves;
  c.ref->item.reset();
  c.ref->evs = Stats{};
  c.ref->hp = std::min(c.ref->hp, calcStats(data, *c.ref).v[HP]);
}

void Battle::tryRun(BattleCreature& c) {
  if (!opts.wild) { msg("There's no running from a trainer battle!"); return; }
  if (isBossBattle()) { msg("You can't run from this fight!"); return; }
  if (!truthy(get(c.hooks(), "alwaysEscape")) && !truthy(get(heldOf(c), "alwaysEscape")) && !canSwitchOut(c)) { msg("Can't escape!"); return; }
  BattleCreature* foe = nullptr;
  for (auto* x : sides[1].active) if (x && !x->fainted()) { foe = x; break; }
  // the games' escape formula: faster always escapes; otherwise odds grow with each failed attempt
  ++runAttempts;
  double odds = foe ? jsFloor((speed(c) * 128) / std::max(1.0, static_cast<double>(speed(*foe)))) + 30.0 * (runAttempts - 1) : 256;
  if (!foe || truthy(get(c.hooks(), "alwaysEscape")) || truthy(get(heldOf(c), "alwaysEscape")) || speed(c) >= speed(*foe) || odds > 255 || randInt(rng, 0, 255) < odds) {
    msg("Got away safely!"); fled = true; finish();
  }
  else msg("Couldn't get away!");
}

const json* Battle::heldOf(const BattleCreature& c) const {
  if (c.item && c.volatiles.size() && hasVolatileWith(c, "suppressesItem")) return nullptr;
  if (c.item && pseudo.size()) for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "suppressesItems"))) return nullptr;
  const json* h = c.item && !truthy(get(c.hooks(), "klutz")) ? fieldHeld(*c.item) : nullptr;
  if (const json* sl = get(h, "species")) {
    // a copy of that species doesn't count, only the creature itself
    const SpeciesDef& sp = c.transformed ? data.getSpecies(c.preTransformForm) : c.species();
    if (c.transformed && truthy(get(h, "notWhenTransformed"))) return nullptr;
    bool ok = false;
    for (const auto& e : *sl) {
      const std::string id = e.get<std::string>();
      if (id == sp.id || (sp.baseSpecies && id == *sp.baseSpecies) || (sp.baseDexId && id == std::to_string(*sp.baseDexId))) ok = true;
    }
    if (!ok) return nullptr;
  }
  return h;
}

void Battle::stealItem(BattleCreature& taker, BattleCreature& from) {
  if (taker.item || !itemRemovable(from) || truthy(get(from.hooks(), "stickyHold"))) return;
  taker.item = from.item;
  from.item.reset();
  msg(taker.name() + " stole " + from.name() + "'s " + itemName(taker.item) + "!");
}

const json* Battle::usableItem(const BattleCreature& c) const {
  if (!c.item || truthy(get(c.hooks(), "klutz")) || hasVolatileWith(c, "suppressesItem")) return nullptr;
  if (pseudo.size()) for (const auto& [id, n] : pseudo) if (truthy(get(data.pseudo.find(id), "suppressesItems"))) return nullptr;
  return data.items.find(*c.item);
}

bool Battle::itemRemovable(const BattleCreature& c) const {
  if (!c.item) return false;
  const json* it = data.items.find(*c.item);
  // an item tied to its holder's species (a Plate on its Multitype user) stays put
  return it && !truthy(get(it, "megaStone")) && !truthy(get(it, "zCrystal")) && !get(heldOf(c), "species");
}

}  // namespace ashveil
