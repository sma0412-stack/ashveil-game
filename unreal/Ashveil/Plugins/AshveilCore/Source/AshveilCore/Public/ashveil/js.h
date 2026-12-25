// The part of JavaScript's behaviour that the generated battle code needs: values, objects that keep their properties in order, arrays,
// maps, sets and functions. Only cpp/src/generated and the Battle class (battle.cpp) use it; the rest of the core is ordinary typed C++.
// The reference counts are plain numbers: a battle and the game data it reads stay on one thread.
#pragma once

#include <cmath>
#include <cstdint>
#include <functional>
#include <initializer_list>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

#include "ashveil/util.h"

namespace ashveil {
namespace js {

struct Link { Link *prev = this, *next = this; };
/** Anything that isn't a plain value. Freed when nothing refers to it; rings of objects go together with their Heap. */
struct Obj : Link {
  uint32_t refs = 0;
  Obj();
  virtual ~Obj();
  virtual void wipe() {}
  Obj(const Obj&) = delete;
  Obj& operator=(const Obj&) = delete;
};
/** Owns every object made while it was the current one. */
struct Heap {
  Link all;
  Heap() = default;
  ~Heap() { clear(); }
  void clear();
  Heap(const Heap&) = delete;
  Heap& operator=(const Heap&) = delete;
};
/** Makes `h` the heap for new objects as long as it lives. */
struct UseHeap {
  Heap* before;
  explicit UseHeap(Heap& h);
  ~UseHeap();
};
/** For what lasts as long as the program: literals and module constants. */
Heap& permanentHeap();

struct Str final : Obj { std::string s; size_t hash = 0; bool interned = false; };
/** A property name; there is one Str for each. */
struct Key { const Str* s; };
Key key(const std::string& name);

struct Arr; struct Rec; struct Table; struct Fn; struct Args; struct Class;

class V {
 public:
  enum Type : uint8_t { Undef, Null, Bool, Num, String, Array, Record, MapT, SetT, Func };
  V() : t_(Undef) { u_.n = 0; }
  V(bool b) : t_(Bool) { u_.n = 0; u_.b = b; }
  V(double n) : t_(Num) { u_.n = n; }
  V(int n) : t_(Num) { u_.n = n; }
  V(const char*) = delete;
  V(Type t, Obj* o) : t_(t) { u_.o = o; hold(); }
  V(const V& o) : t_(o.t_), u_(o.u_) { hold(); }
  V(V&& o) noexcept : t_(o.t_), u_(o.u_) { o.t_ = Undef; }
  V& operator=(const V& o) { V x(o); swap(x); return *this; }
  V& operator=(V&& o) noexcept { swap(o); return *this; }
  ~V() { drop(); }
  void swap(V& o) noexcept { std::swap(t_, o.t_); std::swap(u_, o.u_); }

  // making values
  static V null() { V v; v.t_ = Null; return v; }
  static V str(std::string s);
  /** A string kept for the whole run (one object for each text). */
  static V lit(const std::string& s);
  static V arr(const Args& a);
  static V arrOf(std::vector<V> v);
  static V rec();
  static V obj(const Class* c);
  static V map();
  static V set();
  static V mapOf(const V& pairs);
  static V setOf(const V& items);
  static V fn(std::function<V(const Args&)> f);

  // what it is, and as a plain C++ value
  Type type() const { return t_; }
  bool isUndef() const { return t_ == Undef; }
  bool isNull() const { return t_ == Null; }
  bool nil() const { return t_ <= Null; }
  bool isStr() const { return t_ == String; }
  bool isNum() const { return t_ == Num; }
  bool isBool() const { return t_ == Bool; }
  bool isArr() const { return t_ == Array; }
  bool isMap() const { return t_ == MapT; }
  bool isFn() const { return t_ == Func; }
  bool isObj() const { return t_ >= Array && t_ <= SetT; }
  bool b() const { switch (t_) { case Undef: case Null: return false; case Bool: return u_.b; case Num: return u_.n != 0 && !std::isnan(u_.n); case String: return !text().empty(); default: return true; } }
  double n() const { return t_ == Num ? u_.n : toNum(); }
  std::string s() const;
  const std::string& text() const { return static_cast<const Str*>(u_.o)->s; }
  const Obj* id() const { return t_ >= String ? u_.o : nullptr; }

  // === with a string literal, a number, anything
  bool is(const V& lit) const { return t_ == String && (u_.o == lit.u_.o || same(lit)); }
  bool eqN(double d) const { return t_ == Num && u_.n == d; }
  bool eqB(bool d) const { return t_ == Bool && u_.b == d; }
  bool eq(const V& o) const;

  // properties
  V get(const Key& k) const;
  V oget(const Key& k) const { return nil() ? V() : get(k); }
  V set(const Key& k, V v) const;
  V at(const V& k) const;
  V at(double i) const;
  V oat(const V& k) const { return nil() ? V() : at(k); }
  V setAt(const V& k, V v) const;
  double inc(const Key& k, double by) const { double r = get(k).n() + by; set(k, V(r)); return r; }
  double postInc(const Key& k, double by) const { double r = get(k).n(); set(k, V(r + by)); return r; }
  bool hasKey(const V& k) const;
  V call(const Key& k, const Args& a) const;
  V operator()(const Args& a) const;

  // building literals
  const V& p(const Key& k, V v) const { set(k, std::move(v)); return *this; }
  const V& pv(const V& k, V v) const { setAt(k, std::move(v)); return *this; }
  const V& a(V v) const;
  /** `...x` in an object or an array literal. */
  const V& spread(const V& x) const;

  // a || b, a && b, a ?? b, with the second part worked out only if it is needed
  template <class F> V orV(F f) const { return b() ? *this : V(f()); }
  template <class F> V andV(F f) const { return b() ? V(f()) : *this; }
  template <class F> V nnV(F f) const { return nil() ? V(f()) : *this; }

  // arrays (and strings, where JavaScript has the same method)
  std::vector<V>& list() const;
  double len() const;
  double push(const Args& a) const;
  V pop() const;
  V shift() const;
  V slice(double from = 0, double to = INFINITY) const;
  V splice(const Args& a) const;
  V reverse() const;
  V join(const V& sep) const;
  bool includes(const V& x) const;
  double indexOf(const V& x) const;
  double lastIndexOf(const V& x) const;
  template <class F> bool some(F f) const { const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; if (f(x, V(double(i)))) return true; } return false; }
  template <class F> bool every(F f) const { const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; if (!f(x, V(double(i)))) return false; } return true; }
  template <class F> V find(F f) const { const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; if (f(x, V(double(i)))) return x; } return V(); }
  template <class F> double findIndex(F f) const { const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; if (f(x, V(double(i)))) return double(i); } return -1; }
  template <class F> V filter(F f) const { const std::vector<V>& l = list(); std::vector<V> out; for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; if (f(x, V(double(i)))) out.push_back(x); } return arrOf(std::move(out)); }
  template <class F> V mapV(F f) const { const std::vector<V>& l = list(); std::vector<V> out; out.reserve(l.size()); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; out.push_back(f(x, V(double(i)))); } return arrOf(std::move(out)); }
  template <class F> V flatMap(F f) const { V out = arrOf({}); const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i], r = f(x, V(double(i))); if (r.isArr()) out.spread(r); else out.a(r); } return out; }
  template <class F> void forEach(F f) const { const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; f(x, V(double(i))); } }
  template <class F> V reduce(F f, V acc) const { const std::vector<V>& l = list(); for (size_t i = 0; i < l.size(); ++i) { V x = l[i]; acc = f(acc, x, V(double(i))); } return acc; }
  template <class F> V sort(F f) const { std::vector<V> l = list(); std::stable_sort(l.begin(), l.end(), [&](const V& x, const V& y) { return f(x, y) < 0; }); list() = std::move(l); return *this; }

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
  const V& add(const V& k) const;
  void clear() const;
  V size() const;
  V keys() const;
  V values() const;

  Table& table() const;

 private:
  void hold() const { if (t_ >= String) ++u_.o->refs; }
  void drop() { if (t_ >= String && --u_.o->refs == 0) delete u_.o; }
  bool same(const V& o) const;
  double toNum() const;
  Type t_;
  union { bool b; double n; Obj* o; } u_;
};

/** What a function is called with; a missing argument reads as undefined. The values are worked out in order. */
struct Args {
  const V* p;
  size_t n;
  Args(std::initializer_list<V> l) : p(l.begin()), n(l.size()) {}
  explicit Args(const std::vector<V>& v) : p(v.data()), n(v.size()) {}
  const V& operator[](size_t i) const;
};

using Method = V (*)(const V& self, const Args& a);
struct Class { std::unordered_map<const Str*, Method> methods, getters, setters; };

struct Arr final : Obj { std::vector<V> v; void wipe() override { v.clear(); } };
struct Rec final : Obj {
  const Class* cls = nullptr;
  std::vector<std::pair<const Str*, V>> p;
  std::vector<uint16_t> ix;  // for more than a few properties: where each is, by its hash
  V* find(const Str* k);
  void put(const Str* k, V v);
  void wipe() override { p.clear(); ix.clear(); }
};
/** A Map or a Set: the entries in the order they were added. Deleted ones leave a gap until nothing is iterating. */
struct Table final : Obj {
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
};
struct Fn final : Obj { std::function<V(const Args&)> f; void wipe() override { f = nullptr; } };

/** for...of. An array is read as it is at each step; a map goes on to entries added meanwhile and passes over deleted ones. */
class Iter {
 public:
  enum Kind { Auto, Keys, Values, Entries };
  explicit Iter(V over, Kind k = Auto);
  ~Iter();
  bool next();
  V value() const;
  /** Element i of the current element (the key and value of a map's entry). */
  V at(int i) const;
  Iter(const Iter&) = delete;
  Iter& operator=(const Iter&) = delete;

 private:
  V over_;
  Kind k_;
  size_t i_ = 0;
  Table* t_ = nullptr;
};

/** Runs its function when the block ends, however it ends (finally). */
template <class F> struct Finally { F f; ~Finally() noexcept(false) { f(); } };
template <class F> Finally<F> finally(F f) { return Finally<F>{std::move(f)}; }

/** A function value where a method of V wants a C++ one. */
struct FnB { V f; bool operator()(const V& x, const V& i) const { return f({x, i}).b(); } };
struct FnV { V f; V operator()(const V& x, const V& i) const { return f({x, i}); } };
struct FnN { V f; double operator()(const V& x, const V& y) const { return f({x, y}).n(); } };

/** Two operands worked out left to right, for when that matters. */
struct NN {
  double x, y;
  double add() const { return x + y; }
  double sub() const { return x - y; }
  double mul() const { return x * y; }
  double div() const { return x / y; }
  double mod() const { return std::fmod(x, y); }
  bool lt() const { return x < y; }
  bool gt() const { return x > y; }
  bool le() const { return x <= y; }
  bool ge() const { return x >= y; }
  bool eq() const { return x == y; }
};
V add(const V& x, const V& y);
struct VV { V x, y; bool eq() const { return x.eq(y); } V add() const { return js::add(x, y); } };

/** One part of a template string. */
struct Piece {
  std::string s;
  Piece(const V& v) : s(v.s()) {}
  Piece(const char* c) : s(c) {}
  Piece(double d) : s(V(d).s()) {}
};
V cat(std::initializer_list<Piece> parts);

double maxOf(std::initializer_list<double> l);
double minOf(std::initializer_list<double> l);
double maxOf(const V& l);
double minOf(const V& l);
inline int32_t i32(double d) { return std::isfinite(d) ? static_cast<int32_t>(static_cast<uint32_t>(static_cast<int64_t>(std::fmod(std::trunc(d), 4294967296.0)))) : 0; }

V objKeys(const V& o);
V objValues(const V& o);
V objEntries(const V& o);
V fromEntries(const V& pairs);
V assign(const V& target, const Args& from);

V fromJson(const json& j);
json toJson(const V& v);

}  // namespace js
}  // namespace ashveil
