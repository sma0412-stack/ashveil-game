#include "ashveil/js.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <stdexcept>
#include <unordered_map>

namespace ashveil {
namespace js {

// ---------------------------------------------------------------- memory
namespace {
Heap* g_heap = nullptr;

// Kept for the whole run on purpose: static objects elsewhere may still use strings while the program shuts down.
using Interned = std::unordered_map<std::string, Str*>;
Interned& interned() { static Interned* t = new Interned(); return *t; }

bool isIndex(const std::string& s) {
  if (s.empty() || s.size() > 9 || (s[0] == '0' && s.size() > 1)) return false;
  return std::all_of(s.begin(), s.end(), [](char c) { return c >= '0' && c <= '9'; });
}
Str* intern(const std::string& s) {
  Str*& e = interned()[s];
  if (!e) {
    e = new Str();
    e->s = s;
    e->hash = std::hash<std::string>()(s);
    e->interned = true;
    e->index = isIndex(s);
    e->refs = 1;
  }
  return e;
}
const Str* internedAs(const Str* s) {
  if (s->interned) return s;
  auto it = interned().find(s->s);
  return it == interned().end() ? nullptr : it->second;
}
std::string numText(double d) {
  if (std::isnan(d)) return "NaN";
  if (std::isinf(d)) return d < 0 ? "-Infinity" : "Infinity";
  if (d == 0) return "0";
  char b[40];
  if (d == std::floor(d) && std::fabs(d) < 1e15) { std::snprintf(b, sizeof b, "%.0f", d); return b; }
  // the shortest digits that read back as the same number
  int prec = 1;
  for (; prec < 17; ++prec) { std::snprintf(b, sizeof b, "%.*e", prec - 1, d); if (std::strtod(b, nullptr) == d) break; }
  std::snprintf(b, sizeof b, "%.*e", prec - 1, d);
  std::string t = b, digits, sign = t[0] == '-' ? "-" : "";
  size_t e = t.find('e');
  for (size_t i = 0; i < e; ++i) if (t[i] >= '0' && t[i] <= '9') digits += t[i];
  int exp = std::atoi(t.c_str() + e + 1), k = static_cast<int>(digits.size()), n = exp + 1;
  if (k <= n && n <= 21) return sign + digits + std::string(static_cast<size_t>(n - k), '0');
  if (0 < n && n <= 21) return sign + digits.substr(0, static_cast<size_t>(n)) + "." + digits.substr(static_cast<size_t>(n));
  if (-6 < n && n <= 0) return sign + "0." + std::string(static_cast<size_t>(-n), '0') + digits;
  std::string ex = (n - 1 < 0 ? "-" : "+") + std::to_string(std::abs(n - 1));
  return sign + digits.substr(0, 1) + (k > 1 ? "." + digits.substr(1) : "") + "e" + ex;
}
size_t mix(const void* p) { return static_cast<size_t>((reinterpret_cast<uintptr_t>(p) >> 4) * 0x9E3779B97F4A7C15ULL >> 20); }
/** The order JavaScript lists properties in: names that are whole numbers first, by size, then the rest as they were added. */
std::vector<std::pair<const Str*, V>> listed(const V& o) {
  std::vector<std::pair<const Str*, V>> out;
  if (o.none()) throw std::runtime_error("Cannot convert undefined or null to object");
  if (o.isArr()) { const std::vector<V>& l = o.list(); for (size_t i = 0; i < l.size(); ++i) out.emplace_back(intern(std::to_string(i)), l[i]); return out; }
  if (!o.isRec()) return out;
  bool index = false;
  for (auto& e : o.rec_().p) if (e.second.type() != V::Accessor) { out.push_back(e); index |= e.first->index; }
  if (index) std::stable_sort(out.begin(), out.end(), [](const auto& x, const auto& y) {
    if (x.first->index != y.first->index) return x.first->index;
    return x.first->index && std::atol(x.first->s.c_str()) < std::atol(y.first->s.c_str());
  });
  return out;
}
const V UNDEF;
}  // namespace

Heap& permanentHeap() { static Heap* h = new Heap(); return *h; }
Node::Node() {
  Link& all = (g_heap ? *g_heap : permanentHeap()).all_;
  prev = all.prev; next = &all;
  prev->next = this; next->prev = this;
}
Node::~Node() { prev->next = next; next->prev = prev; }
void Heap::clear() {
  for (Link* l = all_.next; l != &all_; l = l->next) ++static_cast<Node*>(l)->refs;
  for (Link* l = all_.next; l != &all_; l = l->next) static_cast<Node*>(l)->wipe();
  while (all_.next != &all_) {
    Node* o = static_cast<Node*>(all_.next);
    if (--o->refs == 0) { delete o; continue; }
    // something outside still holds it: it stays, empty, and is freed with its last reference
    o->prev->next = o->next; o->next->prev = o->prev;
    o->prev = o->next = o;
  }
}
void Heap::settle(Heap& to) {
  constexpr uint32_t KEPT = 0xffffffffu;
  // one reference of our own, so that nothing goes while we look; mark: that one and those from in here
  for (Link* l = all_.next; l != &all_; l = l->next) { Node* o = static_cast<Node*>(l); ++o->refs; o->mark = 1; }
  for (Link* l = all_.next; l != &all_; l = l->next) static_cast<Node*>(l)->each([](const V& x, void*) { if (Node* o = x.node()) if (o->mark) ++o->mark; }, nullptr);
  // a function can't show what it holds on to; without anybody outside who might call it, it lets go
  for (Link* l = all_.next; l != &all_; l = l->next) if (Fn* f = dynamic_cast<Fn*>(static_cast<Node*>(l))) if (f->refs == f->mark) f->wipe();
  std::vector<Node*> kept;
  for (Link* l = all_.next; l != &all_; l = l->next) { Node* o = static_cast<Node*>(l); if (o->refs > o->mark) kept.push_back(o); }
  for (Node* o : kept) o->mark = KEPT;
  for (size_t i = 0; i < kept.size(); ++i) kept[i]->each([](const V& x, void* list) {
    Node* o = x.node();
    if (o && o->mark && o->mark != KEPT) { o->mark = KEPT; static_cast<std::vector<Node*>*>(list)->push_back(o); }
  }, &kept);
  for (Node* o : kept) {
    o->prev->next = o->next; o->next->prev = o->prev;
    o->prev = to.all_.prev; o->next = &to.all_;
    o->prev->next = o; o->next->prev = o;
    o->mark = 0;
  }
  for (Link* l = all_.next; l != &all_; l = l->next) { Node* o = static_cast<Node*>(l); o->mark = 0; o->wipe(); }
  while (all_.next != &all_) { Node* o = static_cast<Node*>(all_.next); if (--o->refs == 0) delete o; else throw std::logic_error("settle: something was missed"); }
  for (Node* o : kept) if (--o->refs == 0) delete o;
}
Heap& currentHeap() { return g_heap ? *g_heap : permanentHeap(); }
UseHeap::UseHeap(Heap& h) : before_(g_heap) { g_heap = &h; }
UseHeap::~UseHeap() { g_heap = before_; }

Key key(const char* name) { return Key{intern(name)}; }

// ---------------------------------------------------------------- making values
void V::release(Obj* o) { delete o; }
V V::str(std::string s) { Str* o = new Str(); o->s = std::move(s); return V(String, o); }
V V::lit(const std::string& s) { return V(String, intern(s)); }
V V::arr(std::vector<V> v) { Arr* o = new Arr(); o->v = std::move(v); return V(Array, o); }
V V::rec() { return V(Record, static_cast<Obj*>(new Rec())); }
V V::obj(const Class& c) {
  Rec* o = new Rec();
  V v(Record, static_cast<Obj*>(o));
  o->p.reserve(c.size() + 96);
  for (auto& e : c) o->put(e.first.s, V(e.second));
  return v;
}
V V::map(const V& pairs) {
  V m(MapT, static_cast<Obj*>(new Table()));
  if (!pairs.none()) for (Iter it(pairs); it.next();) m.mSet(it.at(0), it.at(1));
  return m;
}
V V::set(const V& items) {
  V m(SetT, static_cast<Obj*>(new Table()));
  if (!items.none()) for (Iter it(items); it.next();) m.add1(it.value());
  return m;
}
V V::fn(std::function<V(const Args&)> f) { Fn* o = new Fn(); o->f = std::move(f); return V(Func, static_cast<Obj*>(o)); }

// ---------------------------------------------------------------- plain values
std::string V::s() const {
  switch (t_) {
    case Undef: return "undefined";
    case Null: return "null";
    case Bool: return u_.b ? "true" : "false";
    case Num: return numText(u_.n);
    case String: return text();
    case Array: return join(V::lit(",")).text();
    default: return "[object Object]";
  }
}
double V::toNum() const {
  if (t_ == Null) return 0;
  if (t_ == Bool) return u_.b ? 1 : 0;
  if (t_ == String) {
    if (text().empty()) return 0;
    char* end = nullptr;
    double d = std::strtod(text().c_str(), &end);
    return *end ? NAN : d;
  }
  return NAN;
}
bool V::sameText(const V& o) const {
  if (o.t_ != String) return false;
  const Str *x = static_cast<const Str*>(u_.o), *y = static_cast<const Str*>(o.u_.o);
  return !(x->interned && y->interned) && x->s == y->s;
}
bool V::eq(const V& o) const {
  if (t_ != o.t_) return false;
  switch (t_) {
    case Undef: case Null: return true;
    case Bool: return u_.b == o.u_.b;
    case Num: return u_.n == o.u_.n;
    case String: return u_.o == o.u_.o || sameText(o);
    default: return u_.o == o.u_.o;
  }
}
V V::add(const V& o) const { return t_ < String && o.t_ < String ? V(n() + o.n()) : V::str(s() + o.s()); }

// ---------------------------------------------------------------- properties
V* Rec::search(const Str* k) {
  if (ix.empty()) {
    for (size_t i = 0; i < p.size(); ++i) if (p[i].first == k) { k->place = static_cast<uint32_t>(i); return &p[i].second; }
    return nullptr;
  }
  for (size_t m = ix.size() - 1, i = mix(k) & m;; i = (i + 1) & m) {
    if (!ix[i]) return nullptr;
    auto& e = p[ix[i] - 1u];
    if (e.first == k) { k->place = ix[i] - 1u; return &e.second; }
  }
}
void Rec::reindex() {
  size_t n = 32;
  while (n < p.size() * 2 + 2) n *= 2;
  ix.assign(n, 0);
  for (size_t j = 0; j < p.size(); ++j) { size_t i = mix(p[j].first) & (n - 1); while (ix[i]) i = (i + 1) & (n - 1); ix[i] = static_cast<uint16_t>(j + 1); }
}
void Rec::put(const Str* k, V v) {
  if (V* x = find(k)) { *x = std::move(v); return; }
  p.emplace_back(k, std::move(v));
  if (p.size() <= 8) return;
  if (p.size() * 2 > ix.size()) { reindex(); return; }
  size_t m = ix.size() - 1, i = mix(k) & m;
  while (ix[i]) i = (i + 1) & m;
  ix[i] = static_cast<uint16_t>(p.size());
}
namespace {
const Key K_LENGTH = key("length"), K_SIZE = key("size");
}
V V::part(const Key& k) const {
  if (none()) throw std::runtime_error("Cannot read properties of " + s() + " (reading '" + k.s->s + "')");
  if (k.s == K_LENGTH.s && (t_ == Array || t_ == String)) return V(len());
  if (k.s == K_SIZE.s && (t_ == MapT || t_ == SetT)) return V(table().live);
  return V();
}
void V::put(const Key& k, V v) const {
  if (t_ != Record) throw std::runtime_error("Cannot set property '" + k.s->s + "' of " + s());
  Rec& r = rec_();
  const V* x = r.find(k.s);
  if (x && x->t_ == Accessor) {
    if (!x->u_.acc->set) throw std::runtime_error("Cannot set property '" + k.s->s + "', which only has a getter");
    x->u_.acc->set(*this, v);
  } else r.put(k.s, std::move(v));
}
V V::at(double i) const {
  if (t_ == Array) { const std::vector<V>& l = list(); return i >= 0 && i < static_cast<double>(l.size()) && i == std::floor(i) ? l[static_cast<size_t>(i)] : V(); }
  if (t_ == String) { const std::string& x = text(); return i >= 0 && i < static_cast<double>(x.size()) && i == std::floor(i) ? V::str(std::string(1, x[static_cast<size_t>(i)])) : V(); }
  return at(V::str(numText(i)));
}
V V::at(const V& k) const {
  if (k.t_ == Num && (t_ == Array || t_ == String)) return at(k.u_.n);
  if (none()) throw std::runtime_error("Cannot read properties of " + s() + " (reading '" + k.s() + "')");
  const Str* name = k.t_ == String ? internedAs(static_cast<const Str*>(k.u_.o)) : internedAs(intern(k.s()));
  return name ? get(Key{name}) : V();
}
void V::putAt(const V& k, V v) const {
  if (t_ == Array && k.t_ == Num) {
    std::vector<V>& l = list();
    size_t i = static_cast<size_t>(k.u_.n);
    if (i >= l.size()) l.resize(i + 1);
    l[i] = std::move(v);
    return;
  }
  put(Key{intern(k.s())}, std::move(v));
}
bool V::hasKey(const V& k) const {
  if (t_ == Array) return k.n() >= 0 && k.n() < len();
  if (t_ != Record) throw std::runtime_error("Cannot use 'in' on " + s());
  return rec_().find(intern(k.s())) != nullptr;
}
bool V::remove(const V& k) const {
  Rec& r = rec_();
  const Str* n = intern(k.s());
  auto it = std::find_if(r.p.begin(), r.p.end(), [&](const auto& e) { return e.first == n; });
  if (it != r.p.end()) { r.p.erase(it); if (!r.ix.empty()) r.reindex(); }
  return true;
}
V V::operator()(const Args& a) const {
  if (t_ != Func) throw std::runtime_error(s() + " is not a function");
  V keep(*this);
  return static_cast<Fn*>(static_cast<Node*>(u_.o))->f(a);
}
const V& V::a(V v) const { list().push_back(std::move(v)); return *this; }
const V& V::spread(const V& x) const {
  if (t_ == Array) { V from(x); for (Iter it(from); it.next();) list().push_back(it.value()); return *this; }
  if (!x.none() && (x.isRec() || x.isArr())) for (auto& e : listed(x)) rec_().put(e.first, e.second);
  return *this;
}

// ---------------------------------------------------------------- arrays and strings
void V::notList() const { throw std::runtime_error("not an array: " + s()); }
double V::len() const {
  if (t_ == Array) return static_cast<double>(list().size());
  if (t_ == String) return static_cast<double>(text().size());
  return get(K_LENGTH).n();
}
double V::push(const Args& a) const { std::vector<V>& l = list(); for (size_t i = 0; i < a.n; ++i) l.push_back(a.p[i]); return static_cast<double>(l.size()); }
V V::pop() const { std::vector<V>& l = list(); if (l.empty()) return V(); V r = std::move(l.back()); l.pop_back(); return r; }
double V::unshift(const Args& a) const { std::vector<V>& l = list(); l.insert(l.begin(), a.p, a.p + a.n); return static_cast<double>(l.size()); }
V V::shift() const { std::vector<V>& l = list(); if (l.empty()) return V(); V r = std::move(l.front()); l.erase(l.begin()); return r; }
V V::slice(double from, double to) const {
  double n = len();
  auto pos = [n](double x) { x = std::trunc(x); return x < 0 ? std::max(0.0, n + x) : std::min(x, n); };
  size_t a = static_cast<size_t>(pos(from)), b = static_cast<size_t>(pos(to));
  if (b < a) b = a;
  if (t_ == String) return V::str(text().substr(a, b - a));
  const std::vector<V>& l = list();
  return arr(std::vector<V>(l.begin() + static_cast<std::ptrdiff_t>(a), l.begin() + static_cast<std::ptrdiff_t>(b)));
}
V V::splice(const Args& a) const {
  std::vector<V>& l = list();
  double n = static_cast<double>(l.size()), at = std::trunc(a[0].n());
  at = at < 0 ? std::max(0.0, n + at) : std::min(at, n);
  double cut = a.n < 2 ? n - at : std::min(std::max(0.0, std::trunc(a[1].n())), n - at);
  auto first = l.begin() + static_cast<std::ptrdiff_t>(at), last = first + static_cast<std::ptrdiff_t>(cut);
  std::vector<V> out(first, last);
  auto where = l.erase(first, last);
  if (a.n > 2) l.insert(where, a.p + 2, a.p + a.n);
  return arr(std::move(out));
}
V V::reverse() const { std::reverse(list().begin(), list().end()); return *this; }
V V::join(const V& sep) const {
  std::string out;
  const std::vector<V>& l = list();
  for (size_t i = 0; i < l.size(); ++i) { if (i) out += sep.isUndef() ? "," : sep.text(); if (!l[i].none()) out += l[i].s(); }
  return V::str(std::move(out));
}
bool V::includes(const V& x) const {
  if (t_ == String) return text().find(x.s()) != std::string::npos;
  for (const V& e : list()) if (e.sameAs(x)) return true;
  return false;
}
double V::indexOf(const V& x) const {
  if (t_ == String) { size_t i = text().find(x.s()); return i == std::string::npos ? -1 : static_cast<double>(i); }
  const std::vector<V>& l = list();
  for (size_t i = 0; i < l.size(); ++i) if (l[i].eq(x)) return static_cast<double>(i);
  return -1;
}
double V::lastIndexOf(const V& x) const {
  if (t_ == String) { size_t i = text().rfind(x.s()); return i == std::string::npos ? -1 : static_cast<double>(i); }
  const std::vector<V>& l = list();
  for (size_t i = l.size(); i-- > 0;) if (l[i].eq(x)) return static_cast<double>(i);
  return -1;
}
V V::flat() const { V out = arr(); for (const V& e : list()) { if (e.isArr()) out.spread(e); else out.a(e); } return out; }
V V::concat(const V& x) const { V out = slice(); if (x.isArr()) out.spread(x); else out.a(x); return out; }
V V::replaceAll(const V& from, const V& to) const {
  const std::string f = from.s(), t = to.s();
  std::string out;
  const std::string& x = text();
  size_t at = 0;
  for (size_t i; (i = x.find(f, at)) != std::string::npos; at = i + f.size()) { out.append(x, at, i - at); out += t; }
  if (!at) return *this;
  out.append(x, at, std::string::npos);
  return V::str(std::move(out));
}
V V::replaceFirst(const V& from, const V& to) const {
  const std::string f = from.s();
  std::string x = text();
  size_t i = x.find(f);
  if (i == std::string::npos) return *this;
  return V::str(x.replace(i, f.size(), to.s()));
}
bool V::startsWith(const V& x) const { return text().compare(0, x.text().size(), x.text()) == 0; }
bool V::endsWith(const V& x) const { const std::string &a = text(), &b = x.text(); return a.size() >= b.size() && a.compare(a.size() - b.size(), b.size(), b) == 0; }
V V::lower() const { std::string x = text(); for (char& c : x) if (c >= 'A' && c <= 'Z') c = static_cast<char>(c + 32); return V::str(std::move(x)); }
V V::upper() const { std::string x = text(); for (char& c : x) if (c >= 'a' && c <= 'z') c = static_cast<char>(c - 32); return V::str(std::move(x)); }

// ---------------------------------------------------------------- maps and sets
namespace {
size_t hashOf(const V& k) {
  if (k.isStr()) { const std::string& t = k.text(); return std::hash<std::string>()(t); }
  if (k.isNum()) { double d = k.n(); return d == 0 ? 0 : std::hash<double>()(d); }
  if (k.type() <= V::Bool) return k.b() ? 1 : 2;
  return mix(k.id());
}
}  // namespace
Table::E* Table::find(const V& k) {
  if (ix.empty()) { for (E& x : e) if (x.live && x.k.sameAs(k)) return &x; return nullptr; }
  for (size_t m = ix.size() - 1, i = hashOf(k) & m;; i = (i + 1) & m) {
    if (!ix[i]) return nullptr;
    E& x = e[ix[i] - 1u];
    if (x.live && x.k.sameAs(k)) return &x;
  }
}
void Table::tidy() {
  if (iterating) return;
  if (live < e.size()) e.erase(std::remove_if(e.begin(), e.end(), [](const E& x) { return !x.live; }), e.end());
  ix.clear();
  if (e.size() <= 8) return;
  size_t n = 32;
  while (n < e.size() * 3) n *= 2;
  ix.assign(n, 0);
  for (size_t j = 0; j < e.size(); ++j) { size_t i = hashOf(e[j].k) & (n - 1); while (ix[i]) i = (i + 1) & (n - 1); ix[i] = static_cast<uint32_t>(j + 1); }
}
void Table::put(const V& k, const V& v) {
  if (E* x = find(k)) { x->v = v; return; }
  e.push_back(E{k, v, true});
  ++live;
  if (ix.empty() ? e.size() <= 8 : e.size() * 2 <= ix.size()) {
    if (!ix.empty()) { size_t m = ix.size() - 1, i = hashOf(k) & m; while (ix[i]) i = (i + 1) & m; ix[i] = static_cast<uint32_t>(e.size()); }
    return;
  }
  if (!iterating) { tidy(); return; }
  // full while something is going through it: search it from the start until that is over
  ix.clear();
}
bool Table::del(const V& k) {
  E* x = find(k);
  if (!x) return false;
  x->live = false; x->k = V(); x->v = V();
  --live;
  if (!iterating && (ix.empty() || e.size() > live * 2 + 8)) tidy();
  return true;
}
void Table::clear() {
  if (!iterating) { e.clear(); ix.clear(); live = 0; return; }
  for (E& x : e) { x.live = false; x.k = V(); x.v = V(); }
  live = 0;
}
Table& V::table() const {
  if (t_ != MapT && t_ != SetT) throw std::runtime_error("not a map or a set: " + s());
  return *static_cast<Table*>(static_cast<Node*>(u_.o));
}
V V::mGet(const V& k) const { Table::E* x = table().find(k); return x ? x->v : V(); }
const V& V::mSet(const V& k, const V& v) const { table().put(k, v); return *this; }
bool V::has(const V& k) const { return table().find(k) != nullptr; }
bool V::del(const V& k) const { return table().del(k); }
const V& V::add1(const V& k) const { table().put(k, k); return *this; }
void V::clear() const { table().clear(); }
V V::size() const { return get(K_SIZE); }
V V::keys() const { V out = arr(); for (Iter it(*this, Iter::Keys); it.next();) out.a(it.value()); return out; }
V V::values() const { V out = arr(); for (Iter it(*this, Iter::Values); it.next();) out.a(it.value()); return out; }
V V::entries() const { V out = arr(); for (Iter it(*this, Iter::Entries); it.next();) out.a(it.value()); return out; }

const V& Args::operator[](size_t i) const { return i < n ? p[i] : UNDEF; }

// ---------------------------------------------------------------- for...of
Iter::Iter(V over, Kind k) : over_(std::move(over)), kind_(k) {
  if (kind_ == Props) {
    V flat = V::arr();
    for (auto& e : listed(over_)) { flat.a(V(V::String, const_cast<Str*>(e.first))); flat.a(e.second); }
    over_ = flat; pair_ = true;
  } else if (over_.type() == V::MapT || over_.type() == V::SetT) {
    t_ = &over_.table();
    ++t_->iterating;
    if (kind_ == Auto) kind_ = over_.isMap() ? Entries : Values;
    pair_ = kind_ == Entries;
  } else {
    if (!over_.isArr() && !over_.isStr()) throw std::runtime_error(over_.s() + " is not iterable");
    pair_ = kind_ == Entries;
  }
}
Iter::~Iter() { if (t_ && --t_->iterating == 0 && t_->live < t_->e.size()) t_->tidy(); }
bool Iter::next() {
  if (t_) {
    while (i_ < t_->e.size() && !t_->e[i_].live) ++i_;
    if (i_ >= t_->e.size()) return false;
    k_ = t_->e[i_].k; v_ = t_->e[i_].v; ++i_;
    if (kind_ == Keys) v_ = k_;
    return true;
  }
  double n = over_.len();
  if (static_cast<double>(i_) >= n) return false;
  if (kind_ == Props) { k_ = over_.list()[i_]; v_ = over_.list()[i_ + 1]; i_ += 2; return true; }
  k_ = V(i_);
  v_ = kind_ == Keys ? k_ : over_.at(static_cast<double>(i_));
  ++i_;
  return true;
}
V Iter::value() const { return pair_ ? V::arr({k_, v_}) : v_; }
V Iter::at(int i) const { return !pair_ ? v_.at(static_cast<double>(i)) : i == 0 ? k_ : i == 1 ? v_ : V(); }

// ---------------------------------------------------------------- small helpers
V cat(std::initializer_list<Piece> parts) {
  std::string out;
  for (const Piece& p : parts) out += p.s;
  return V::str(std::move(out));
}
V toStr(const V& v) { return v.isStr() ? v : V::str(v.s()); }
void fail(const V& message) { throw std::runtime_error(message.s()); }

Cases::Cases(std::initializer_list<const char*> names) {
  size_t n = 8;
  while (n < names.size() * 2 + 1) n *= 2;
  ix_.assign(n, {nullptr, -1});
  int j = 0;
  for (const char* c : names) { const Obj* s = key(c).s; size_t i = mix(s) & (n - 1); while (ix_[i].first) i = (i + 1) & (n - 1); ix_[i] = {s, j++}; }
}
int Cases::of(const V& v) const {
  if (!v.isStr()) return -1;
  const Obj* s = key(v.text().c_str()).s;
  for (size_t m = ix_.size() - 1, i = mix(s) & m; ix_[i].first; i = (i + 1) & m) if (ix_[i].first == s) return ix_[i].second;
  return -1;
}

namespace {
double pick(const double* p, size_t n, bool max) {
  double r = max ? -INFINITY : INFINITY;
  for (size_t i = 0; i < n; ++i) { if (std::isnan(p[i])) return NAN; if (max ? p[i] > r : p[i] < r) r = p[i]; }
  return r;
}
double pickOf(const V& l, bool max) { std::vector<double> d; for (const V& x : l.list()) d.push_back(x.n()); return pick(d.data(), d.size(), max); }
}  // namespace
double maxOf(std::initializer_list<double> l) { return pick(l.begin(), l.size(), true); }
double minOf(std::initializer_list<double> l) { return pick(l.begin(), l.size(), false); }
double maxOf(const V& l) { return pickOf(l, true); }
double minOf(const V& l) { return pickOf(l, false); }

namespace {
/** Copies one tree (copyTree). */
struct Copier {
  std::vector<const Str*> shared;
  std::unordered_map<const Obj*, V> seen;

  V operator()(const V& x) {
    if (x.type() < V::Array || x.isFn()) return x;
    auto done = seen.find(x.id());
    if (done != seen.end()) return done->second;
    if (x.isArr()) {
      const V out = V::arr();
      seen.emplace(x.id(), out);
      std::vector<V>& to = out.list();
      to = x.list();
      for (V& v : to) if (v.type() >= V::Array) v = (*this)(v);
      return out;
    }
    if (x.isRec()) {
      const V out = V::rec();
      seen.emplace(x.id(), out);
      Rec& to = out.rec_();
      to.p = x.rec_().p;
      to.ix = x.rec_().ix;
      for (auto& e : to.p) if (e.second.type() >= V::Array && std::find(shared.begin(), shared.end(), e.first) == shared.end()) e.second = (*this)(e.second);
      return out;
    }
    const V out = x.isMap() ? V::map() : V::set();
    seen.emplace(x.id(), out);
    Table& to = out.table();
    for (const Table::E& e : x.table().e) if (e.live) to.put((*this)(e.k), (*this)(e.v));
    return out;
  }
};
}  // namespace
V copyTree(const V& x, const V& shared) {
  Copier c;
  for (const Table::E& e : shared.table().e) if (e.live) c.shared.push_back(intern(e.k.text()));
  c.seen.reserve(1024);
  return c(x);
}

V objKeys(const V& o) { V out = V::arr(); for (auto& e : listed(o)) out.a(V(V::String, const_cast<Str*>(e.first))); return out; }
V objValues(const V& o) { V out = V::arr(); for (auto& e : listed(o)) out.a(e.second); return out; }
V objEntries(const V& o) { V out = V::arr(); for (auto& e : listed(o)) out.a(V::arr({V(V::String, const_cast<Str*>(e.first)), e.second})); return out; }
V fromEntries(const V& pairs) { V out = V::rec(); for (Iter it(pairs); it.next();) out.putAt(it.at(0), it.at(1)); return out; }
V assign(const V& target, std::initializer_list<V> from) { for (const V& f : from) if (!f.none()) for (auto& e : listed(f)) target.put(Key{e.first}, e.second); return target; }
V without(const V& o, std::initializer_list<Key> names) {
  V out = V::rec();
  for (auto& e : listed(o)) if (std::none_of(names.begin(), names.end(), [&](const Key& k) { return k.s == e.first; })) out.put(Key{e.first}, e.second);
  return out;
}

// ---------------------------------------------------------------- JSON
namespace {
class JsonParser {
 public:
  explicit JsonParser(const std::string& t) : t_(t) {}
  V document() { V v = value(); space(); if (i_ != t_.size()) bad(); return v; }

 private:
  [[noreturn]] void bad() const { throw std::runtime_error("bad JSON at byte " + std::to_string(i_)); }
  void space() { while (i_ < t_.size() && (t_[i_] == ' ' || t_[i_] == '\n' || t_[i_] == '\t' || t_[i_] == '\r')) ++i_; }
  char peek() { space(); if (i_ >= t_.size()) bad(); return t_[i_]; }
  void word(const char* w) { for (; *w; ++w, ++i_) if (i_ >= t_.size() || t_[i_] != *w) bad(); }
  unsigned hex() { if (i_ + 4 > t_.size()) bad(); unsigned c = static_cast<unsigned>(std::strtoul(t_.substr(i_, 4).c_str(), nullptr, 16)); i_ += 4; return c; }
  std::string string() {
    if (peek() != '"') bad();
    std::string out;
    for (++i_;; ++i_) {
      if (i_ >= t_.size()) bad();
      char c = t_[i_];
      if (c == '"') { ++i_; return out; }
      if (c != '\\') { out += c; continue; }
      if (++i_ >= t_.size()) bad();
      switch (t_[i_]) {
        case 'n': out += '\n'; break;
        case 't': out += '\t'; break;
        case 'r': out += '\r'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'u': {
          ++i_;
          unsigned u = hex();
          if (u >= 0xD800 && u < 0xDC00) { word("\\u"); u = 0x10000 + ((u - 0xD800) << 10) + (hex() - 0xDC00); }
          if (u < 0x80) out += static_cast<char>(u);
          else if (u < 0x800) { out += static_cast<char>(0xC0 | (u >> 6)); out += static_cast<char>(0x80 | (u & 63)); }
          else if (u < 0x10000) { out += static_cast<char>(0xE0 | (u >> 12)); out += static_cast<char>(0x80 | ((u >> 6) & 63)); out += static_cast<char>(0x80 | (u & 63)); }
          else { out += static_cast<char>(0xF0 | (u >> 18)); out += static_cast<char>(0x80 | ((u >> 12) & 63)); out += static_cast<char>(0x80 | ((u >> 6) & 63)); out += static_cast<char>(0x80 | (u & 63)); }
          --i_;
          break;
        }
        default: out += t_[i_];
      }
    }
  }
  V value() {
    char c = peek();
    if (c == '{') {
      V r = V::rec();
      ++i_;
      if (peek() == '}') { ++i_; return r; }
      for (;;) {
        std::string k = string();
        if (peek() != ':') bad();
        ++i_;
        r.rec_().put(intern(k), value());
        c = peek();
        ++i_;
        if (c == '}') { r.rec_().p.shrink_to_fit(); return r; }
        if (c != ',') bad();
      }
    }
    if (c == '[') {
      std::vector<V> l;
      ++i_;
      if (peek() == ']') { ++i_; return V::arr(); }
      for (;;) {
        l.push_back(value());
        c = peek();
        ++i_;
        if (c == ']') { l.shrink_to_fit(); return V::arr(std::move(l)); }
        if (c != ',') bad();
      }
    }
    if (c == '"') { std::string s = string(); return s.size() <= 40 ? V::lit(s) : V::str(std::move(s)); }
    if (c == 't') { word("true"); return V(true); }
    if (c == 'f') { word("false"); return V(false); }
    if (c == 'n') { word("null"); return V::null(); }
    const char* from = t_.c_str() + i_;
    char* end = nullptr;
    double d = std::strtod(from, &end);
    if (end == from) bad();
    i_ += static_cast<size_t>(end - from);
    return V(d);
  }
  const std::string& t_;
  size_t i_ = 0;
};
void quote(std::string& out, const std::string& s) {
  out += '"';
  for (char c : s) {
    if (c == '"' || c == '\\') { out += '\\'; out += c; }
    else if (c == '\n') out += "\\n";
    else if (static_cast<unsigned char>(c) < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); out += b; }
    else out += c;
  }
  out += '"';
}
void write(std::string& out, const V& v) {
  if (v.isStr()) quote(out, v.text());
  else if (v.isNum()) out += std::isfinite(v.n()) ? numText(v.n()) : "null";
  else if (v.isBool()) out += v.b() ? "true" : "false";
  else if (v.isArr()) {
    out += '[';
    bool first = true;
    for (const V& x : v.list()) { if (!first) out += ','; first = false; write(out, x); }
    out += ']';
  } else if (v.isRec()) {
    out += '{';
    bool first = true;
    for (auto& e : listed(v)) {
      if (e.second.isUndef() || e.second.isFn()) continue;
      if (!first) out += ',';
      first = false;
      quote(out, e.first->s); out += ':'; write(out, e.second);
    }
    out += '}';
  } else if (v.isMap() || v.type() == V::SetT) out += "{}";
  else out += "null";
}
}  // namespace
V parseJson(const std::string& text) { return JsonParser(text).document(); }
std::string toJsonText(const V& v) { std::string out; write(out, v); return out; }

}  // namespace js
}  // namespace ashveil
