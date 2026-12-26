// The part of JavaScript's behaviour that the generated battle code needs: values, objects that keep their properties in
// order, arrays, maps, sets and functions. Only cpp/src/generated and battle.cpp use it; the rest of the core is ordinary
// typed C++. Reference counts are plain numbers, so battles and the game data they read must stay on one thread.
#pragma once

#include <cmath>
#include <cstdint>
#include <functional>
#include <initializer_list>
#include <string>
#include <utility>
#include <vector>

namespace ashveil {
namespace js {

class V;

// ---------------------------------------------------------------- memory
/** Anything that isn't a plain value; freed when nothing refers to it any more. */
struct Obj {
  uint32_t refs = 0;
  uint32_t mark = 0;  // Heap::settle's
  Obj() = default;
  virtual ~Obj() = default;
  Obj(const Obj&) = delete;
  Obj& operator=(const Obj&) = delete;
};
struct Link { Link *prev = this, *next = this; };
/** An object that can refer to others. Rings of them never reach a count of zero, so they also belong to a Heap. */
struct Node : Obj, Link {
  Node();
  ~Node() override;
  virtual void wipe() = 0;
  /** Calls f with every value it holds (a function can't show what it has kept). */
  virtual void each(void (*f)(const V&, void*), void* with) const = 0;
};
/** Owns every Node made while it was the current heap (UseHeap) and frees them together. */
class Heap {
 public:
  Heap() = default;
  ~Heap() { clear(); }
  void clear();
  /** Frees everything but what something outside refers to by now: that moves to `to`, with all it leads to. */
  void settle(Heap& to);
  Heap(const Heap&) = delete;
  Heap& operator=(const Heap&) = delete;
 private:
  friend struct Node;
  Link all_;
};
/** Makes `h` the heap for new objects as long as it lives. */
class UseHeap {
 public:
  explicit UseHeap(Heap& h);
  ~UseHeap();
  UseHeap(const UseHeap&) = delete;
  UseHeap& operator=(const UseHeap&) = delete;
 private:
  Heap* before_;
};
/** For what lasts as long as the program: module constants. */
Heap& permanentHeap();
/** The heap new objects go to at the moment. */
Heap& currentHeap();

/** A string. Interned ones (property names, literals, ids from the data) exist once each, so comparing them is comparing pointers. */
struct Str final : Obj {
  std::string s;
  size_t hash = 0;
  bool interned = false, index = false;
  mutable uint32_t place = 0;  // where the last object that had a property of this name keeps it: the next one often does too
};
struct Key { const Str* s; };
Key key(const char* name);

struct Args;
struct Access;
struct Arr; struct Rec; struct Table; struct Fn;
using Class = std::vector<std::pair<Key, const Access*>>;

// ---------------------------------------------------------------- values
class V {
 public:
  enum Type : uint8_t { Undef, Null, Bool, Num, Accessor, String, Array, Record, MapT, SetT, Func };
  V() : t_(Undef) { u_.n = 0; }
  V(bool b) : t_(Bool) { u_.n = 0; u_.b = b; }
  V(double n) : t_(Num) { u_.n = n; }
  V(int n) : t_(Num) { u_.n = n; }
  V(size_t n) : t_(Num) { u_.n = static_cast<double>(n); }
  explicit V(const Access* a) : t_(Accessor) { u_.acc = a; }
  template <class T> V(T*) = delete;
  V(Type t, Obj* o) : t_(t) { u_.o = o; ++o->refs; }
  V(const V& o) : t_(o.t_), u_(o.u_) { if (t_ >= String) ++u_.o->refs; }
  V(V&& o) noexcept : t_(o.t_), u_(o.u_) { o.t_ = Undef; }
  V& operator=(const V& o) { V x(o); swap(x); return *this; }
  V& operator=(V&& o) noexcept { if (this != &o) { V x(std::move(o)); swap(x); } return *this; }
  ~V() { if (t_ >= String && --u_.o->refs == 0) release(u_.o); }
  void swap(V& o) noexcept { std::swap(t_, o.t_); std::swap(u_, o.u_); }

  static V null() { V v; v.t_ = Null; return v; }
  static V str(std::string s);
  /** An interned string. */
  static V lit(const std::string& s);
  static V arr(std::vector<V> v = {});
  static V rec();
  /** A class instance: a record that starts out with the class's getters and setters. */
  static V obj(const Class& c);
  static V map(const V& pairs = V());
  static V set(const V& items = V());
  static V fn(std::function<V(const Args&)> f);

  Type type() const { return t_; }
  bool isUndef() const { return t_ == Undef; }
  bool isNull() const { return t_ == Null; }
  bool none() const { return t_ <= Null; }
  bool isStr() const { return t_ == String; }
  bool isNum() const { return t_ == Num; }
  bool isBool() const { return t_ == Bool; }
  bool isArr() const { return t_ == Array; }
  bool isRec() const { return t_ == Record; }
  bool isMap() const { return t_ == MapT; }
  bool isFn() const { return t_ == Func; }
  /** typeof x === "object" */
  bool isObj() const { return t_ == Null || (t_ >= Array && t_ <= SetT); }
  bool b() const { return t_ > String || (t_ == Bool ? u_.b : t_ == Num ? u_.n != 0 && !std::isnan(u_.n) : t_ == String && !text().empty()); }
  double n() const { return t_ == Num ? u_.n : toNum(); }
  std::string s() const;
  const std::string& text() const { return static_cast<const Str*>(u_.o)->s; }

  // ===
  bool is(const V& lit) const { return t_ == String && (u_.o == lit.u_.o || sameText(lit)); }
  bool eqN(double d) const { return t_ == Num && u_.n == d; }
  bool eqB(bool d) const { return t_ == Bool && u_.b == d; }
  bool eq(const V& o) const;
  /** As a map key or in includes(): like ===, but NaN equals itself. */
  bool sameAs(const V& o) const { return eq(o) || (t_ == Num && o.t_ == Num && std::isnan(u_.n) && std::isnan(o.u_.n)); }
  V add(const V& o) const;

  // properties
  V get(const Key& k) const;
  V oget(const Key& k) const { return none() ? V() : get(k); }
  void put(const Key& k, V v) const;
  V set(const Key& k, V v) const { put(k, v); return v; }
  V at(const V& k) const;
  V at(double i) const;
  V oat(const V& k) const { return none() ? V() : at(k); }
  void putAt(const V& k, V v) const;
  V setAt(const V& k, V v) const { putAt(k, v); return v; }
  bool hasKey(const V& k) const;
  bool remove(const V& k) const;
  /** x.k op= ..., where f makes the new value from the old one. */
  template <class F> V upd(const Key& k, F f) const { V r = f(get(k)); put(k, r); return r; }
  template <class F> V updAt(const V& k, F f) const { V r = f(at(k)); putAt(k, r); return r; }
  template <class F> V nnUpd(const Key& k, F f) const { V r = get(k); if (r.none()) { r = f(); put(k, r); } return r; }
  template <class F> V nnUpdAt(const V& k, F f) const { V r = at(k); if (r.none()) { r = f(); putAt(k, r); } return r; }
  template <class F> V orUpd(const Key& k, F f) const { V r = get(k); if (!r.b()) { r = f(); put(k, r); } return r; }
  double inc(const Key& k, double by) const { double r = get(k).n() + by; put(k, V(r)); return r; }
  double postInc(const Key& k, double by) const { double r = get(k).n(); put(k, V(r + by)); return r; }
  double incAt(const V& k, double by) const { double r = at(k).n() + by; putAt(k, V(r)); return r; }
  V operator()(const Args& a) const;

  // building literals
  const V& p(const Key& k, V v) const { put(k, std::move(v)); return *this; }
  const V& pv(const V& k, V v) const { putAt(k, std::move(v)); return *this; }
  const V& a(V v) const;
  /** `...x` in an object or an array literal. */
  const V& spread(const V& x) const;

  // a || b, a && b, a ?? b: the second part is worked out only if it is needed
  template <class F> V orV(F f) const { return b() ? *this : V(f()); }
  template <class F> V andV(F f) const { return b() ? V(f()) : *this; }
  template <class F> V nnV(F f) const { return none() ? V(f()) : *this; }
  V nn(const V& other) const { return none() ? other : *this; }

  // arrays (and strings, where JavaScript has the same method)
  std::vector<V>& list() const;
  double len() const;
  double push(const Args& a) const;
  V pop() const;
  V shift() const;
  double unshift(const Args& a) const;
  V slice(double from = 0, double to = INFINITY) const;
  V splice(const Args& a) const;
  V reverse() const;
  V join(const V& sep) const;
  bool includes(const V& x) const;
  double indexOf(const V& x) const;
  double lastIndexOf(const V& x) const;
  V flat() const;
  V concat(const V& x) const;
  template <class F> bool some(F f) const { return findIndex(f) >= 0; }
  template <class F> bool every(F f) const { return findIndex([&](const V& x, const V& i) { return !f(x, i); }) < 0; }
  template <class F> V find(F f) const { V r; each([&](const V& x, const V& i) { if (!f(x, i)) return true; r = x; return false; }); return r; }
  template <class F> double findIndex(F f) const { double r = -1; each([&](const V& x, const V& i) { if (!f(x, i)) return true; r = i.u_.n; return false; }); return r; }
  template <class F> V filter(F f) const { std::vector<V> out; each([&](const V& x, const V& i) { if (f(x, i)) out.push_back(x); return true; }); return arr(std::move(out)); }
  template <class F> V mapV(F f) const { std::vector<V> out; out.reserve(list().size()); each([&](const V& x, const V& i) { out.push_back(f(x, i)); return true; }); return arr(std::move(out)); }
  template <class F> V flatMap(F f) const { return mapV(f).flat(); }
  template <class F> void forEach(F f) const { each([&](const V& x, const V& i) { f(x, i); return true; }); }
  template <class F> V reduce(F f, V acc) const { each([&](const V& x, const V& i) { acc = f(acc, x, i); return true; }); return acc; }
  template <class F> V sort(F f) const { std::vector<V> l = list(), t(l.size()); mergeSort(l, t, 0, l.size(), f); list() = std::move(l); return *this; }
  /** sort() without a function: as texts. */
  V sortText() const { return sort([](const V& x, const V& y) { return static_cast<double>(x.s().compare(y.s())); }); }

  // strings
  V replaceAll(const V& from, const V& to) const;
  V replaceFirst(const V& from, const V& to) const;
  bool startsWith(const V& x) const;
  bool endsWith(const V& x) const;
  V lower() const;
  V upper() const;

  // maps and sets
  V mGet(const V& k) const;
  const V& mSet(const V& k, const V& v) const;
  bool has(const V& k) const;
  bool del(const V& k) const;
  const V& add1(const V& k) const;
  void clear() const;
  V size() const;
  V keys() const;
  V values() const;
  V entries() const;

  Table& table() const;
  Rec& rec_() const;
  /** Which object this is; null for plain values. */
  const Obj* id() const { return t_ >= String ? u_.o : nullptr; }
  Node* node() const { return t_ >= Array ? static_cast<Node*>(u_.o) : nullptr; }

 private:
  static void release(Obj* o);
  /** get() of something that isn't a record. */
  V part(const Key& k) const;
  [[noreturn]] void notList() const;
  bool sameText(const V& o) const;
  double toNum() const;
  /** Every element the array has now, as long as it is still there when its turn comes; f returns false to stop. */
  template <class F> void each(F f) const {
    V keep(*this);
    const std::vector<V>& l = list();
    for (size_t i = 0, n = l.size(); i < n && i < l.size(); ++i) { V x = l[i]; if (!f(x, V(i))) return; }
  }
  template <class F> static void mergeSort(std::vector<V>& l, std::vector<V>& t, size_t from, size_t to, F& f) {
    if (to - from < 2) return;
    size_t mid = (from + to) / 2, i = from, j = mid, k = from;
    mergeSort(l, t, from, mid, f);
    mergeSort(l, t, mid, to, f);
    while (i < mid && j < to) { if (f(l[j], l[i]) < 0) t[k++] = l[j++]; else t[k++] = l[i++]; }
    while (i < mid) t[k++] = l[i++];
    while (j < to) t[k++] = l[j++];
    for (k = from; k < to; ++k) l[k] = std::move(t[k]);
  }
  Type t_;
  union { bool b; double n; Obj* o; const Access* acc; } u_;
};

/** A getter and setter of a class. */
struct Access { V (*get)(const V& self); void (*set)(const V& self, const V& v); };

/** What a function is called with; a missing argument reads as undefined. In a braced list the values are worked out in order. */
struct Args {
  const V* p;
  size_t n;
  Args(std::initializer_list<V> l) { p = l.begin(); n = l.size(); }  // the list lives as long as the call does
  explicit Args(const std::vector<V>& v) : p(v.data()), n(v.size()) {}
  const V& operator[](size_t i) const;
};

struct Arr final : Node {
  std::vector<V> v;
  void wipe() override { v.clear(); }
  void each(void (*f)(const V&, void*), void* with) const override { for (auto& x : v) f(x, with); }
};
struct Rec final : Node {
  std::vector<std::pair<const Str*, V>> p;
  std::vector<uint16_t> ix;  // for more than a few properties: where each is, by its name
  V* find(const Str* k) { return k->place < p.size() && p[k->place].first == k ? &p[k->place].second : search(k); }
  V* search(const Str* k);
  void put(const Str* k, V v);
  void reindex();
  void wipe() override { p.clear(); ix.clear(); }
  void each(void (*f)(const V&, void*), void* with) const override { for (auto& x : p) f(x.second, with); }
};
/** A Map or a Set: the entries in the order they were added. A deleted one leaves a gap until nothing is going through the table. */
struct Table final : Node {
  struct E { V k, v; bool live; };
  std::vector<E> e;
  std::vector<uint32_t> ix;
  size_t live = 0;
  int iterating = 0;
  E* find(const V& k);
  void put(const V& k, const V& v);
  bool del(const V& k);
  void clear();
  void tidy();
  void wipe() override { e.clear(); ix.clear(); live = 0; }
  void each(void (*f)(const V&, void*), void* with) const override { for (auto& x : e) { f(x.k, with); f(x.v, with); } }
};
inline Rec& V::rec_() const { return *static_cast<Rec*>(static_cast<Node*>(u_.o)); }
inline V V::get(const Key& k) const {
  if (t_ != Record) return part(k);
  const V* x = rec_().find(k.s);
  return !x ? V() : x->t_ == Accessor ? x->u_.acc->get(*this) : *x;
}
inline std::vector<V>& V::list() const { if (t_ != Array) notList(); return static_cast<Arr*>(static_cast<Node*>(u_.o))->v; }
struct Fn final : Node {
  std::function<V(const Args&)> f;
  void wipe() override { f = nullptr; }
  void each(void (*)(const V&, void*), void*) const override {}
};

/** for...of. An array is read as it is at each step; a map goes on to entries added meanwhile and passes over deleted ones. */
class Iter {
 public:
  enum Kind { Auto, Keys, Values, Entries, Props };  // Props: the properties of an object as they were at the start
  explicit Iter(V over, Kind k = Auto);
  ~Iter();
  bool next();
  /** The current element; for the entries of a map or an object, a new [key, value]. */
  V value() const;
  /** Part i of the current element, without making that pair. */
  V at(int i) const;
  Iter(const Iter&) = delete;
  Iter& operator=(const Iter&) = delete;

 private:
  V over_, k_, v_;
  Kind kind_;
  bool pair_ = false;
  size_t i_ = 0;
  Table* t_ = nullptr;
};

// ---------------------------------------------------------------- small helpers
/** Runs its function when the block ends, however it ends. */
template <class F> struct Finally { F f; ~Finally() noexcept(false) { f(); } };
template <class F> Finally<F> finally(F f) { return Finally<F>{std::move(f)}; }

/** x?.something */
template <class F> V opt(const V& x, F f) { return x.none() ? V() : V(f(x)); }
template <class F> bool optB(const V& x, F f) { return !x.none() && f(x); }

/** Two numbers worked out left to right, for when that matters. */
struct NN {
  double x, y;
  double add() const { return x + y; }
  double sub() const { return x - y; }
  double mul() const { return x * y; }
  double div() const { return x / y; }
  double mod() const { return std::fmod(x, y); }
  double pow() const { return std::pow(x, y); }
  bool lt() const { return x < y; }
  bool gt() const { return x > y; }
  bool le() const { return x <= y; }
  bool ge() const { return x >= y; }
  bool eq() const { return x == y; }
};
/** x ?? y as a number. */
inline double nnN(const V& x, double y) { return x.none() ? y : x.n(); }
template <class F> auto nnN(const V& x, F f) -> decltype(f() + 0.0) { return x.none() ? f() : x.n(); }
inline bool truthy(double d) { return d != 0 && !std::isnan(d); }

/** One part of a template string. */
struct Piece {
  std::string s;
  Piece(const V& v) : s(v.s()) {}
  Piece(const char* c) : s(c) {}
  Piece(double d) : s(V(d).s()) {}
};
V cat(std::initializer_list<Piece> parts);
V toStr(const V& v);

/** The cases of a switch over strings: which one a value is, or -1. */
class Cases {
 public:
  explicit Cases(std::initializer_list<const char*> names);
  int of(const V& v) const;
 private:
  std::vector<std::pair<const Obj*, int>> ix_;
};

double maxOf(std::initializer_list<double> l);
double minOf(std::initializer_list<double> l);
double maxOf(const V& l);
double minOf(const V& l);
/** Math.round: halves go up. */
inline double round(double v) { double f = std::floor(v); return v - f >= 0.5 ? f + 1 : f; }
inline int32_t i32(double d) { return std::isfinite(d) ? static_cast<int32_t>(static_cast<uint32_t>(static_cast<int64_t>(std::fmod(std::trunc(d), 4294967296.0)))) : 0; }
[[noreturn]] void fail(const V& message);

/** src/core/copy.ts: a copy of x and of everything it leads to, each thing once; what hangs on a property named in `shared` stays the same thing. */
V copyTree(const V& x, const V& shared);
/** Runs f and frees what it made. */
template <class F> double scratch(F f) {
  Heap own;
  double r;
  { UseHeap use(own); r = f(); }
  own.settle(currentHeap());
  return r;
}

V objKeys(const V& o);
V objValues(const V& o);
V objEntries(const V& o);
V fromEntries(const V& pairs);
V assign(const V& target, std::initializer_list<V> from);
/** `...rest` in an object pattern: everything but these properties. */
V without(const V& o, std::initializer_list<Key> names);

/** Reads JSON text, keeping the order of the properties. */
V parseJson(const std::string& text);
/** Writes a value the way JSON.stringify does. */
std::string toJsonText(const V& v);

}  // namespace js
}  // namespace ashveil
