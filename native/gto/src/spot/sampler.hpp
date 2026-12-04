#pragma once

#include "sampled_result.hpp"

namespace riverbench::solver::impl {

// The problem already contains the replayed table. Empty ranges draw uniformly;
// explicit ranges are sampled by weight, conditional on compatible cards.
SampledSolveResult sample_spot(const Problem&, const SolveOptions&, FullTreeProgress);

// Six-player Hold'em opening with uniform ranges and a postflop checkdown.
SampledSolveResult sample_opening_preflop(const Problem&, const SolveOptions&, FullTreeProgress);

}
