#pragma once

#include "sampled_preflop.hpp"

namespace riverbench::solver::impl {

// The problem already contains the replayed table. Empty ranges draw uniformly;
// explicit ranges are sampled by weight, conditional on compatible cards.
SampledPreflopResult sample_study(const Problem&, const SolveOptions&, FullTreeProgress);

}
