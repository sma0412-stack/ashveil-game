#pragma once
/** Small helpers shared by the battle_*.cpp files. */
#include "ashveil/battle.h"

#include <algorithm>
#include <limits>

namespace ashveil {

inline const json STR_OPPOSITE_GENDER = "oppositeGender";
inline const double INF = std::numeric_limits<double>::infinity();
/** Alternate names accepted for engine volatiles. */
inline std::string alias(const std::string& v) { return v == "attract" ? "infatuation" : v; }
/** Volatiles a boss clears with `clearVolatiles: true`. */
inline const std::vector<std::string> NEGATIVE_VOLATILES = {"infatuation", "torment", "trapped"};
inline bool inList(const char* const* list, size_t n, const std::string& s) {
  for (size_t i = 0; i < n; ++i) if (s == list[i]) return true;
  return false;
}
/** How stat names read in battle messages, as in the games. */
inline std::string statLabel(const std::string& k) {
  if (k == "atk") return "Attack";
  if (k == "def") return "Defense";
  if (k == "spa") return "Sp. Atk";
  if (k == "spd") return "Sp. Def";
  if (k == "spe") return "Speed";
  if (k == "acc") return "accuracy";
  if (k == "eva") return "evasiveness";
  return k;
}
inline std::string replaceAll(std::string s, const std::string& from, const std::string& to) {
  size_t p = 0;
  while ((p = s.find(from, p)) != std::string::npos) { s.replace(p, from.size(), to); p += to.size(); }
  return s;
}
inline std::string join(const std::vector<std::string>& v, const std::string& sep) {
  std::string out;
  for (size_t i = 0; i < v.size(); ++i) { if (i) out += sep; out += v[i]; }
  return out;
}
/** Two sets of stat changes added together; empty when neither is given. */
inline std::optional<json> addStats(const json* a, const json* b) {
  if (!a && !b) return std::nullopt;
  if (!a || !b) return a ? *a : *b;
  json out = *a;
  for (auto& [k, v] : b->items()) out[k] = num(get(&out, k), 0) + v.get<double>();
  return out;
}
inline std::optional<int> optInt(const json* v) { if (v && v->is_number()) return static_cast<int>(v->get<double>()); return std::nullopt; }
inline json scaled(const json& stats, double m) {
  json out = json::object();
  for (auto& [k, v] : stats.items()) out[k] = v.get<double>() * m;
  return out;
}

}  // namespace ashveil
