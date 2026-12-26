#include "ashveil/battle.h"

#include <chrono>
#include <stdexcept>

#include "ashveil/ai.h"
#include "generated/names.h"
#include "rules.h"

namespace ashveil {
using js::V;

js::V toValue(const json& j) {
  switch (j.type()) {
    case json::value_t::object: { V o = V::rec(); for (auto it = j.begin(); it != j.end(); ++it) o.put(js::key(it.key().c_str()), toValue(it.value())); return o; }
    case json::value_t::array: { std::vector<V> l; l.reserve(j.size()); for (const auto& e : j) l.push_back(toValue(e)); return V::arr(std::move(l)); }
    case json::value_t::string: { const std::string& t = j.get_ref<const std::string&>(); return t.size() <= 40 ? V::lit(t) : V::str(t); }
    case json::value_t::boolean: return V(j.get<bool>());
    case json::value_t::null: case json::value_t::discarded: return V::null();
    default: return V(j.get<double>());
  }
}
json toJson(const js::V& v) { return json::parse(js::toJsonText(v)); }

std::shared_ptr<RulesData> makeRulesData(const std::vector<std::pair<const char*, const json*>>& files) {
  auto r = std::make_shared<RulesData>();
  js::UseHeap use(r->heap);
  V raw = V::rec().p(js::key("world"), V::rec().p(js::key("maps"), V::arr()));
  for (auto& f : files) if (f.second && !f.second->is_null()) raw.put(js::key(f.first), toValue(*f.second));
  r->data = gen::GameData_new({raw});
  return r;
}

namespace {
V value(const std::optional<Id>& s) { return s ? V::lit(*s) : V(); }
int whole(const V& v) { return v.none() ? 0 : static_cast<int>(v.n()); }
V slotValue(const SlotRef& t) { return V::rec().p(js::key("side"), V(t.side)).p(js::key("slot"), V(t.slot)); }
const char* const KINDS[] = {"move", "switch", "item", "capture", "run", "call"};

V actionValue(const Action& a) {
  V o = V::rec().p(js::key("kind"), V::lit(KINDS[a.kind])).p(js::key("slot"), V(a.slot));
  if (a.kind == Action::Move) {
    o.p(js::key("moveIndex"), V(a.moveIndex)).p(js::key("target"), a.target ? slotValue(*a.target) : V()).p(js::key("mega"), V(a.mega)).p(js::key("z"), V(a.z)).p(js::key("tera"), V(a.tera));
    if (a.pivotTo >= 0) o.put(js::key("switchTo"), V(a.pivotTo));
  }
  if (a.kind == Action::Switch || a.kind == Action::Item) o.put(js::key("partyIndex"), V(a.partyIndex));
  if (a.kind == Action::Item || a.kind == Action::Capture) o.put(js::key("itemId"), V::lit(a.itemId));
  if (a.kind == Action::Item && a.moveIndex >= 0) o.put(js::key("moveIndex"), V(a.moveIndex));
  if (a.kind == Action::Capture && a.target) o.put(js::key("target"), slotValue(*a.target));
  return o;
}
Action actionFrom(const V& v) {
  Action a;
  const std::string kind = v.get(js::key("kind")).s();
  for (int i = 0; i < 6; ++i) if (kind == KINDS[i]) a.kind = static_cast<Action::Kind>(i);
  a.slot = whole(v.get(js::key("slot")));
  const V move = v.get(js::key("moveIndex"));
  a.moveIndex = move.none() && a.kind == Action::Item ? -1 : whole(move);
  a.partyIndex = whole(v.get(js::key("partyIndex")));
  a.mega = v.get(js::key("mega")).b();
  a.z = v.get(js::key("z")).b();
  a.tera = v.get(js::key("tera")).b();
  if (V id = v.get(js::key("itemId")); !id.none()) a.itemId = id.s();
  if (V to = v.get(js::key("switchTo")); !to.none()) a.pivotTo = whole(to);
  if (V t = v.get(js::key("target")); !t.none()) a.target = SlotRef{whole(t.get(js::key("side"))), whole(t.get(js::key("slot")))};
  return a;
}
V texts(const std::vector<std::string>& l) { V out = V::arr(); for (const std::string& s : l) out.a(V::lit(s)); return out; }
std::vector<std::string> strings(const V& l) { std::vector<std::string> out; for (const V& x : l.list()) out.push_back(x.s()); return out; }
V actionValues(const std::vector<Action>& l) { V out = V::arr(); for (const Action& a : l) out.a(actionValue(a)); return out; }
std::vector<int> wholes(const V& l) { std::vector<int> out; for (const V& x : l.list()) out.push_back(whole(x)); return out; }
std::map<std::string, int> counts(const V& v, js::Iter::Kind kind) {
  std::map<std::string, int> out;
  for (js::Iter it(v, kind); it.next();) out[it.at(0).s()] = whole(it.at(1));
  return out;
}
}  // namespace

struct Battle::State {
  js::Heap heap;
  std::shared_ptr<RulesData> rules;
  V battle;
  std::vector<V> refs[2];  // the party creatures as the engine keeps them
  std::vector<std::unique_ptr<Creature>> made;  // creatures that came up during the battle (a boss's helpers)
  V creature(int side, int index) const { return battle.get(js::key("sides")).at(double(side)).get(js::key("party")).at(double(index)); }
};

Battle::Battle(const GameData& d, std::vector<Creature*> party0, std::vector<Creature*> party1, BattleOptions o)
    : data(d), opts(std::move(o)), format(opts.format), s_(std::make_unique<State>()) {
  if (!opts.rng) throw std::runtime_error("a battle needs a random source");
  s_->rules = d.rules;
  js::UseHeap use(s_->heap);
  V parties[2] = {V::arr(), V::arr()};
  for (int side = 0; side < 2; ++side) for (Creature* c : side ? party1 : party0) {
    auto b = std::make_unique<BattleCreature>();
    b->ref = c;
    b->side = side;
    b->partyIndex = static_cast<int>(sides[side].party.size());
    b->synced_ = creatureToJson(*c).dump();
    s_->refs[side].push_back(js::parseJson(b->synced_));
    parties[side].a(s_->refs[side].back());
    sides[side].party.push_back(std::move(b));
  }
  Rng* rng = opts.rng;
  V v = V::rec().p(js::key("format"), V::lit(opts.format)).p(js::key("wild"), V(opts.wild)).p(js::key("expShare"), V(opts.expShare));
  v.put(js::key("rng"), V::rec().p(js::key("next"), V::fn([rng](const js::Args&) { return V(rng->next()); })));
  if (opts.levelCap) v.put(js::key("levelCap"), V(*opts.levelCap));
  if (opts.foeTrainer) v.put(js::key("foeTrainer"), toValue(*opts.foeTrainer));
  if (!opts.foeBosses.empty()) { V l = V::arr(); for (const json* b : opts.foeBosses) l.a(b ? toValue(*b) : V::null()); v.put(js::key("foeBosses"), l); }
  for (auto [key, p] : {std::pair{js::key("partner"), &opts.partner}, std::pair{js::key("foePartner"), &opts.foePartner}})
    if (p->trainer) v.put(key, V::rec().p(js::key("trainer"), toValue(*p->trainer)).p(js::key("from"), V(p->from)));
  if (!opts.helpers.empty()) {
    V all = V::arr();
    for (const auto& l : opts.helpers) { V some = V::arr(); for (const Creature& c : l) some.a(js::parseJson(creatureToJson(c).dump())); all.a(some); }
    v.put(js::key("helpers"), all);
  }
  v.put(js::key("offersShift"), V(opts.offersShift));
  v.put(js::key("startTerrain"), value(opts.startTerrain));
  v.put(js::key("startWeather"), value(opts.startWeather));
  v.put(js::key("teraAllowed"), V::arr({V(opts.teraAllowed[0]), V(opts.teraAllowed[1])}));
  v.put(js::key("aiTerastallizesAll"), V(opts.aiTerastallizesAll));
  v.put(js::key("asksWhoComesIn"), V(opts.asksWhoComesIn));
  v.put(js::key("crests"), V::arr({texts(opts.crests[0]), texts(opts.crests[1])}));
  v.put(js::key("foeItems"), texts(opts.foeItems));
  v.put(js::key("caught"), texts(opts.caught));
  v.put(js::key("places"), texts(opts.places));
  v.put(js::key("snags"), V(opts.snags));
  v.put(js::key("criticalCapture"), V(opts.criticalCapture));
  s_->battle = gen::Battle_new({s_->rules->data, parties[0], parties[1], v});
  s_->battle.put(js::key("observer"), V::fn([this](const js::Args& a) { if (observer) { writeState(); observer(a[0].s()); } return V(); }));
  writeState();
}
Battle::~Battle() = default;

/** A party creature may have been changed from outside since the last call (an item used from the bag). */
void Battle::readParties() {
  for (int side = 0; side < 2; ++side) for (auto& c : sides[side].party) {
    std::string now = creatureToJson(*c->ref).dump();
    if (now == c->synced_) continue;
    js::assign(s_->refs[side][static_cast<size_t>(c->partyIndex)], {js::parseJson(now)});
    c->synced_ = std::move(now);
  }
}
void Battle::writeState() {
  const V& b = s_->battle;
  turn = whole(b.get(js::key("turn")));
  ended = b.get(js::key("ended")).b();
  fled = b.get(js::key("fled")).b();
  V w = b.get(js::key("winner"));
  winner = w.none() ? std::nullopt : std::optional<int>(whole(w));
  auto condition = [&](const char* name) -> std::optional<Condition> {
    V x = b.get(js::key(name));
    if (x.none()) return std::nullopt;
    return Condition{x.get(js::key("id")).s(), whole(x.get(js::key("turns")))};
  };
  weather = condition("weather");
  terrain = condition("terrain");
  // lists are held by name while they are read: some are made on the spot and would be gone otherwise
  const V written = b.get(js::key("log"));
  const std::vector<V>& lines = written.list();
  for (size_t i = log.size(); i < lines.size(); ++i) log.push_back(lines[i].s());

  const V next = b.get(js::key("offer"));
  offer.reset();
  if (!next.none()) offer = Offer{whole(next.get(js::key("slot"))), whole(next.get(js::key("to"))), next.get(js::key("name")).s()};

  for (int side = 0; side < 2; ++side) {
    const V everyone = b.get(js::key("sides")).at(double(side)).get(js::key("party"));
    for (size_t i = sides[side].party.size(); i < everyone.list().size(); ++i) {  // someone new: a boss's helper
      s_->refs[side].push_back(everyone.list()[i].get(js::key("ref")));
      s_->made.push_back(std::make_unique<Creature>(creatureFromJson(json::parse(js::toJsonText(s_->refs[side].back())))));
      auto c = std::make_unique<BattleCreature>();
      c->ref = s_->made.back().get();
      c->side = side;
      c->partyIndex = static_cast<int>(i);
      sides[side].party.push_back(std::move(c));
    }
    for (auto& c : sides[side].party) {
      const V x = s_->creature(side, c->partyIndex);
      std::string now = js::toJsonText(s_->refs[side][static_cast<size_t>(c->partyIndex)]);
      if (now != c->synced_) {
        std::string uid = c->ref->uid;
        *c->ref = creatureFromJson(json::parse(now));
        if (c->ref->uid.empty()) c->ref->uid = uid;
        c->synced_ = creatureToJson(*c->ref).dump();
      }
      c->team = whole(x.get(js::key("team")));
      c->helper = x.get(js::key("helper")).b();
      c->isActive = x.get(js::key("isActive")).b();
      c->formId = x.get(js::key("formId")).s();
      c->ability = x.get(js::key("ability")).s();
      V item = x.get(js::key("item")), locked = x.get(js::key("locked"));
      c->item = item.none() ? std::nullopt : std::optional<Id>(item.s());
      c->locked = locked.none() ? std::nullopt : std::optional<Id>(locked.get(js::key("moveId")).s());
      c->shields = whole(x.get(js::key("shields")));
      c->shieldMax = whole(x.get(js::key("shieldMax")));
      c->boosts = counts(x.get(js::key("boosts")), js::Iter::Props);
      c->volatiles.turns = counts(x.get(js::key("volatiles")), js::Iter::Entries);
      c->name_ = x.get(js::key("name")).s();
      c->maxHp_ = whole(x.get(js::key("maxHp")));
      c->types_.clear();
      const V types = x.get(js::key("types"));
      for (const V& t : types.list()) c->types_.push_back(t.s());
    }
    sides[side].active.clear();
    const V standing = b.get(js::key("sides")).at(double(side)).get(js::key("active"));
    for (const V& a : standing.list())
      sides[side].active.push_back(a.none() ? nullptr : sides[side].party[static_cast<size_t>(whole(a.get(js::key("partyIndex"))))].get());
  }
  caught.clear();
  const V got = b.get(js::key("caught"));
  for (const V& c : got.list()) caught.push_back(ownerOf(&c));
  const V ball = b.get(js::key("thrown"));
  thrown.reset();
  if (!ball.none()) {
    const V at = ball.get(js::key("at"));
    thrown = Throw{ball.get(js::key("itemId")).s(), sides[whole(at.get(js::key("side")))].party[static_cast<size_t>(whole(at.get(js::key("partyIndex"))))].get(), whole(ball.get(js::key("shakes"))), ball.get(js::key("critical")).b()};
  }
  moveOffers.clear();
  const V offers = b.get(js::key("moveOffers"));
  for (const V& m : offers.list()) { const V c = m.get(js::key("creature")); moveOffers.push_back({ownerOf(&c), m.get(js::key("move")).s()}); }
  moneyScattered = whole(b.get(js::key("moneyScattered")));
  prizeMultiplier = b.get(js::key("prizeMultiplier")).n();
}
/** The party creature behind one of the engine's own values (a js::V, which only this file knows). */
Creature* Battle::ownerOf(const void* ref) const {
  for (int side = 0; side < 2; ++side)
    for (size_t i = 0; i < s_->refs[side].size(); ++i) if (s_->refs[side][i].eq(*static_cast<const V*>(ref))) return sides[side].party[i]->ref;
  return nullptr;
}

void Battle::start() { js::UseHeap use(s_->heap); readParties(); gen::Battle_start(s_->battle, {}); writeState(); }
void Battle::runTurn(const std::vector<Action>& actions0, const std::vector<Action>& actions1) {
  js::UseHeap use(s_->heap);
  readParties();
  gen::Battle_runTurn(s_->battle, {actionValues(actions0), actionValues(actions1)});
  writeState();
}
std::vector<int> Battle::pendingReplacements(int side) { js::UseHeap use(s_->heap); return wholes(gen::Battle_pendingReplacements(s_->battle, {V(side)})); }
std::vector<int> Battle::benchFor(int side, int team) { js::UseHeap use(s_->heap); return wholes(gen::Battle_benchFor(s_->battle, {V(side), V(team)})); }
void Battle::answerShift(int partyIndex) {
  js::UseHeap use(s_->heap);
  readParties();
  gen::Battle_answerShift(s_->battle, {partyIndex < 0 ? V::null() : V(partyIndex)});
  writeState();
}
bool Battle::canRunInstead(int slot) { js::UseHeap use(s_->heap); return gen::Battle_canRunInstead(s_->battle, {V(slot)}).b(); }
void Battle::runInstead(int slot) {
  js::UseHeap use(s_->heap);
  readParties();
  gen::Battle_runInstead(s_->battle, {V(slot)});
  writeState();
}
void Battle::replace(int side, int slot, int partyIndex) {
  js::UseHeap use(s_->heap);
  readParties();
  gen::Battle_replace(s_->battle, {V(side), V(slot), V(partyIndex)});
  writeState();
}
std::string Battle::itemFails(const BattleCreature& user, const Id& itemId, int partyIndex, int moveIndex, std::optional<SlotRef> at) {
  js::UseHeap use(s_->heap);
  readParties();
  const V why = gen::Battle_itemFails(s_->battle, {s_->creature(user.side, user.partyIndex), V::lit(itemId), V(partyIndex), moveIndex < 0 ? V() : V(moveIndex), at ? slotValue(*at) : V()});
  return why.none() ? "" : why.s();
}
std::vector<Id> Battle::takeUnused() {
  js::UseHeap use(s_->heap);
  std::vector<Id> out = strings(s_->battle.get(js::key("unused")));
  s_->battle.put(js::key("unused"), V::arr());
  return out;
}
std::vector<Battle::Find> Battle::afterBattleFinds() {
  js::UseHeap use(s_->heap);
  std::vector<Find> out;
  const V found = gen::Battle_afterBattleFinds(s_->battle, {});
  for (const V& f : found.list()) { const V c = f.get(js::key("creature")); out.push_back({ownerOf(&c), f.get(js::key("item")).s()}); }
  return out;
}
bool Battle::canSwitchOut(const BattleCreature& c) { js::UseHeap use(s_->heap); return gen::Battle_canSwitchOut(s_->battle, {s_->creature(c.side, c.partyIndex)}).b(); }
bool Battle::canMega(const BattleCreature& c) { js::UseHeap use(s_->heap); return gen::Battle_canMega(s_->battle, {s_->creature(c.side, c.partyIndex)}).b(); }
bool Battle::canTera(const BattleCreature& c) { js::UseHeap use(s_->heap); return gen::Battle_canTera(s_->battle, {s_->creature(c.side, c.partyIndex)}).b(); }
std::vector<Battle::ZMove> Battle::zMoves(const BattleCreature& c) {
  js::UseHeap use(s_->heap);
  readParties();
  const V user = s_->creature(c.side, c.partyIndex);
  std::vector<ZMove> out;
  bool any = false;
  const size_t n = std::max<size_t>(c.ref ? c.ref->moves.size() : 0, 4);
  for (size_t i = 0; i < n; ++i) {
    const V at(static_cast<double>(i));
    out.emplace_back();
    if (!gen::Battle_canZ(s_->battle, {user, at}).b()) continue;
    const V m = gen::Battle_zForm(s_->battle, {user, at});
    out.back() = {m.get(js::key("id")).s(), m.get(js::key("name")).s(), m.get(js::key("target")).s()};
    any = true;
  }
  if (!any) out.clear();
  return out;
}
void Battle::msg(const std::string& line) { js::UseHeap use(s_->heap); gen::Battle_msg(s_->battle, {V::str(line)}); writeState(); }

std::optional<std::vector<std::string>> treat(const GameData& d, const Id& itemId, Creature& c, const std::string& name, int moveIndex) {
  js::Heap heap;
  js::UseHeap use(heap);
  const V patient = js::parseJson(creatureToJson(c).dump());
  const V lines = gen::f_treat({d.rules->data, V::lit(itemId), patient, V::str(name), moveIndex < 0 ? V() : V(moveIndex)});
  if (lines.none()) return std::nullopt;
  std::vector<std::string> out = strings(lines);
  const std::string uid = c.uid;
  c = creatureFromJson(json::parse(js::toJsonText(patient)));
  c.uid = uid;
  return out;
}

struct Thoughts::State { js::Heap heap; V list; };
Thoughts::Thoughts(Battle& b, int side, int tier) : b_(b), s_(std::make_unique<State>()) {
  js::UseHeap use(s_->heap);
  b.readParties();
  s_->list = gen::f_ponderAll({b.s_->battle, V(side), V(tier)});
}
Thoughts::~Thoughts() { s_->list = V(); s_->heap.settle(b_.s_->heap); }
bool Thoughts::work(double milliseconds) {
  js::UseHeap use(s_->heap);
  const auto start = std::chrono::steady_clock::now();
  for (const V& t : s_->list.list())
    while (!gen::f_think({t}).b())
      if (std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - start).count() >= milliseconds) return false;
  return true;
}

std::vector<Action> chooseActions(Battle& b, int side, int tier, int only, Thoughts* begun) {
  js::UseHeap use(b.s_->heap);
  b.readParties();
  std::vector<Action> out;
  // an expert makes a good many copies of the battle: none of them is needed afterwards
  js::scratch([&] {
    const V chosen = gen::f_chooseActions({b.s_->battle, V(side), V(tier), only < 0 ? V() : V(only), begun ? begun->s_->list : V()});
    for (const V& a : chosen.list()) out.push_back(actionFrom(a));
    return 0.0;
  });
  return out;
}

}  // namespace ashveil
