// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_randInt(const Args& a) {
  const V& rng_ = a[0]; const V& min_ = a[1]; const V& max_ = a[2];
  return min_.add(V(std::floor((rng_.get(k_next)({}).n() * ((max_.n() - min_.n()) + 1.0)))));
}

V f_chance(const Args& a) {
  const V& rng_ = a[0]; const V& p_ = a[1];
  return V((rng_.get(k_next)({}).n() < p_.n()));
}
}  // namespace gen
}  // namespace ashveil
