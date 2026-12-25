// The game data as the generated battle engine reads it. Private to the core.
#pragma once

#include "ashveil/data.h"
#include "ashveil/js.h"

namespace ashveil {

struct RulesData {
  js::Heap heap;
  js::V data;  // the generated engine's GameData
};
/** Makes it from the data files as read, by base name; files the battle engine doesn't use can be left out. */
std::shared_ptr<RulesData> makeRulesData(const std::vector<std::pair<const char*, const json*>>& files);

js::V toValue(const json& j);
json toJson(const js::V& v);

}  // namespace ashveil
