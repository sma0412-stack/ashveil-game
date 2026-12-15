// Small helpers shared by the core: JSON access with JavaScript-like semantics, an
// insertion-ordered map, and rounding that matches the TypeScript reference exactly.
#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "nlohmann/json.hpp"

namespace ashveil {

// Key order in data files matters (stat changes are applied and announced in file order),
// so every JSON value keeps the order it was written in.
using json = nlohmann::ordered_json;
using Id = std::string;

// ---------------------------------------------------------------- rounding
// The reference implementation is JavaScript; these reproduce its Math functions.
inline double jsTrunc(double v) { return std::trunc(v); }
inline double jsFloor(double v) { return std::floor(v); }
/** Math.round: halves round toward +infinity (2.5 -> 3, -2.5 -> -2). */
inline double jsRound(double v) { return std::floor(v + 0.5); }

// ---------------------------------------------------------------- JSON access
/** The member `key` of an object, or nullptr when the object, the key or its value is missing or null (JS `?.`). */
inline const json* get(const json* o, const char* key) {
  if (!o || !o->is_object()) return nullptr;
  auto it = o->find(key);
  if (it == o->end() || it->is_null()) return nullptr;
  return &*it;
}
inline const json* get(const json& o, const char* key) { return get(&o, key); }
inline const json* get(const json* o, const std::string& key) { return get(o, key.c_str()); }

/** Number or fallback (JS `x ?? fallback` for numbers). */
inline double num(const json* v, double fallback) { return v && v->is_number() ? v->get<double>() : fallback; }
inline std::string str(const json* v, const std::string& fallback = "") { return v && v->is_string() ? v->get<std::string>() : fallback; }
/** JavaScript truthiness. */
inline bool truthy(const json* v) {
  if (!v || v->is_null()) return false;
  if (v->is_boolean()) return v->get<bool>();
  if (v->is_number()) { double d = v->get<double>(); return d != 0 && !std::isnan(d); }
  if (v->is_string()) return !v->get_ref<const std::string&>().empty();
  return true;
}
/** String(v) for ids that may be written as numbers in the data. */
inline std::string idOf(const json& v) {
  if (v.is_string()) return v.get<std::string>();
  if (v.is_number_integer()) return std::to_string(v.get<long long>());
  if (v.is_number()) {
    double d = v.get<double>();
    if (d == std::floor(d) && std::fabs(d) < 1e15) return std::to_string(static_cast<long long>(d));
    return v.dump();
  }
  return v.dump();
}
inline std::vector<std::string> strList(const json* v) {
  std::vector<std::string> out;
  if (v && v->is_array()) for (const auto& e : *v) out.push_back(idOf(e));
  return out;
}
inline bool contains(const std::vector<std::string>& list, const std::string& s) {
  return std::find(list.begin(), list.end(), s) != list.end();
}
/** True when the JSON array `arr` holds the string `s`. */
inline bool jsonHas(const json* arr, const std::string& s) {
  if (!arr || !arr->is_array()) return false;
  for (const auto& e : *arr) if (e.is_string() && e.get_ref<const std::string&>() == s) return true;
  return false;
}
/** Converts 25 -> 0.25 while leaving fractions alone (frac() in the reference). */
inline double frac(const json* v) { if (!v || !v->is_number()) return 0; double d = v->get<double>(); return d > 1 ? d / 100 : d; }

// ---------------------------------------------------------------- ordered map
/** A string-keyed map that iterates in insertion order, like a JavaScript Map. */
template <typename V>
class OrderedMap {
 public:
  using Entry = std::pair<std::string, V>;
  bool has(const std::string& k) const { return find(k) >= 0; }
  V* ptr(const std::string& k) { int i = find(k); return i < 0 ? nullptr : &items_[i].second; }
  const V* ptr(const std::string& k) const { int i = find(k); return i < 0 ? nullptr : &items_[i].second; }
  /** Like Map.set: an existing key keeps its position. */
  void set(const std::string& k, V v) {
    int i = find(k);
    if (i >= 0) items_[i].second = std::move(v); else items_.emplace_back(k, std::move(v));
  }
  bool erase(const std::string& k) {
    int i = find(k);
    if (i < 0) return false;
    items_.erase(items_.begin() + i);
    return true;
  }
  void clear() { items_.clear(); }
  size_t size() const { return items_.size(); }
  bool empty() const { return items_.empty(); }
  /** Copy of the entries, safe to iterate while the map changes (JS `[...map]`). */
  std::vector<Entry> snapshot() const { return items_; }
  typename std::vector<Entry>::const_iterator begin() const { return items_.begin(); }
  typename std::vector<Entry>::const_iterator end() const { return items_.end(); }
  std::vector<std::string> keys() const { std::vector<std::string> k; for (auto& e : items_) k.push_back(e.first); return k; }

 private:
  int find(const std::string& k) const {
    for (size_t i = 0; i < items_.size(); ++i) if (items_[i].first == k) return static_cast<int>(i);
    return -1;
  }
  std::vector<Entry> items_;
};

}  // namespace ashveil
