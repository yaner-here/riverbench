#pragma once
#include "sampled_result.hpp"

namespace riverbench::solver::impl {
SampledSolveResult sample_opening_preflop(const Problem&, const SolveOptions&, FullTreeProgress);
}
