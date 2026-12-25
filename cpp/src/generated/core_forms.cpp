// Written by tools/generate-cpp.mjs from the TypeScript engine (npm run cpp:generate). Don't edit: change src/battle instead.
#include "names.h"

namespace ashveil {
namespace gen {
V f_frac(const Args& a) {
  const V& v_ = a[0];
  return (v_.isUndef() ? V(0.0) : ((v_.n() > 1.0) ? V((v_.n() / 100.0)) : v_));
}

V f_resolveFormKey(const Args& a) {
  const V& species_ = a[0]; const V& rootId_ = a[1]; const V& key_ = a[2];
  std::function<V(const Args&)> get_; get_ = [&](const Args& a) -> V { const V& id_ = a[0]; return (species_.isMap() ? species_.mGet(id_) : species_.at(id_)); };
  if (get_({key_}).b()) { return key_; }
  if (key_.is(s_base)) { return (get_({rootId_}).b() ? rootId_ : V::null()); }
  const V suffixed_ = js::cat({rootId_, "-", key_});
  if (get_({suffixed_}).b()) { return suffixed_; }
  const V root_ = get_({rootId_});
  if ((root_.b() && root_.get(k_name).lower().includes(js::cat({"(", key_.lower(), ")"})))) { return rootId_; }
  return V::null(); return V();
}

V f_rootSpecies(const Args& a) {
  const V& species_ = a[0]; const V& id_ = a[1];
  V cur_ = id_;
  { double i_ = 0.0; for (; (i_ < 8.0); i_++) {
      const V b_ = species_.mGet(cur_).oget(k_baseSpecies);
      if ((!b_.b() || !species_.has(js::toStr(b_)))) { break; }
      cur_ = js::toStr(b_);
    } }
  return cur_; return V();
}
}  // namespace gen
}  // namespace ashveil
