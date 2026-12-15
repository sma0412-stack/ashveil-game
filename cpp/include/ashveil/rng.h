// Random source. Battles take one so tests can script every roll, and seeded games replay exactly.
#pragma once

#include <cstdint>
#include <cmath>
#include <deque>

namespace ashveil {

class Rng {
 public:
  virtual ~Rng() = default;
  /** Uniform value in [0, 1). */
  virtual double next() = 0;
};

/**
 * mulberry32, bit-for-bit the same as the TypeScript SeededRng: the same seed gives the same
 * sequence in both implementations. The state is kept as an unwrapped counter because the
 * reference adds to a JavaScript number without wrapping; only its low 32 bits are ever used.
 */
class SeededRng : public Rng {
 public:
  explicit SeededRng(uint32_t seed) : s_(seed) {}
  double next() override {
    s_ += 0x6d2b79f5ULL;
    uint32_t t = static_cast<uint32_t>(s_);
    t = (t ^ (t >> 15)) * (t | 1u);
    t ^= t + (t ^ (t >> 7)) * (t | 61u);
    return static_cast<double>(t ^ (t >> 14)) / 4294967296.0;
  }
  uint64_t state() const { return s_; }

 private:
  uint64_t s_;
};

/** Returns queued values in order, then `fallback` forever. For tests. */
class ScriptedRng : public Rng {
 public:
  explicit ScriptedRng(std::deque<double> q = {}, double fallback = 0.999) : q_(std::move(q)), fallback_(fallback) {}
  void push(double v) { q_.push_back(v); }
  double next() override {
    if (q_.empty()) return fallback_;
    double v = q_.front();
    q_.pop_front();
    return v;
  }

 private:
  std::deque<double> q_;
  double fallback_;
};

inline int randInt(Rng& rng, int min, int max) { return min + static_cast<int>(std::floor(rng.next() * (max - min + 1))); }
inline bool chance(Rng& rng, double p) { return rng.next() < p; }

}  // namespace ashveil
