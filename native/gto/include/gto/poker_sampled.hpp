#pragma once

#include <gto/poker.hpp>

namespace gto::poker {

enum class Abstraction { none, canonical, bucketed };

struct SampledDeal {
    std::size_t traverser;
    std::vector<std::vector<Card>> private_hands;
    std::vector<Card> runout;
};

struct SampleOptions {
    std::size_t iterations = 1'000;
    std::uint64_t seed = 1;
    std::size_t max_work = 10'000'000;
    std::size_t max_information_sets = 250'000;
    std::size_t max_depth = 512;
    std::size_t max_deal_attempts = 10'000;
    bool uniform_private_ranges = false;  // All seats must omit explicit hands.
    std::function<void(const SampledDeal&)> deal_observer{};  // Optional, invoked once per accepted traversal draw.
    std::size_t threads = 1;
    Abstraction abstraction = Abstraction::none;
    std::size_t buckets = 64;  // Used when abstraction == Abstraction::bucketed.
    bool cfr_plus = false;
};

struct SampledResult {
    std::vector<StrategyRow> strategy;
    std::size_t traversals;
    std::size_t visits;
    std::size_t work;
    std::size_t rejected_deals;
    std::size_t threads_used = 1;
    Abstraction abstraction = Abstraction::none;
    std::size_t buckets = 0;
};

// Map a private hand and public board/action history to the exact information-set
// key used by solve_sampled under the chosen abstraction.
std::string sampled_information_set_key(Variant variant,
                                        const std::vector<Card>& private_hand,
                                        const std::vector<Card>& initial_board,
                                        const std::vector<Card>& full_board,
                                        std::string_view raw_history,
                                        Abstraction abstraction,
                                        std::size_t buckets = 64);

// External-sampling MCCFR supporting 2–10 seats, NLHE/PLO4/PLO5, chip EV, rake,
// ICM, PKO, multi-threading, canonical suit isomorphism, and hand bucketing.
SampledResult solve_sampled(const Config& config, const SampleOptions& options = {});

}  // namespace gto::poker
