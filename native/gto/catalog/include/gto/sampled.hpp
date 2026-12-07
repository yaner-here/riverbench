#pragma once

#include <gto/poker.hpp>
#include <memory>

namespace gto::poker {

    enum class Abstraction { none, canonical, bucketed, canonical_preflop };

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
        bool uniform_private_ranges = false;                      // All seats must omit explicit hands.
        std::function<void(const SampledDeal &)> deal_observer{}; // Optional, invoked once per accepted traversal draw.
        std::size_t threads = 1;
        Abstraction abstraction = Abstraction::none;
        std::size_t buckets = 64;         // Strength buckets for bucketed and canonical_preflop.
        bool cfr_plus = false;            // Legacy C++ option for callers without an explicit rule.
        bool initial_street_only = false; // Emit initial-street rows only and bypass forced 1-action postflop infosets.
        std::size_t eval_iterations = 0;  // Deals per active seat in each of the response fitting and scoring batches.
        // Keep per-row EV and equity for the root actor. Omit table utilities and NashConv.
        bool evaluate_root_actor_only = false;
        bool unbounded_search = false;
        Algorithm algorithm = Algorithm::vanilla;
    };

    struct SampledRowEvaluation {
        double reach = 0;
        double counterfactual_reach = 0;
        std::vector<std::optional<double>> action_evs;
        std::optional<double> equity{};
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
        std::size_t locked_information_sets = 0;
        std::size_t eval_iterations = 0;
        std::vector<double> expected_utilities{};
        std::vector<double> sampled_best_response_utilities{};
        double sampled_nash_conv = 0; // Signed held-out estimate of the summed fitted response gains.
        std::vector<SampledRowEvaluation> information_sets{};
        Abstraction effective_abstraction = Abstraction::none; // May fall back to concrete rows.
        std::vector<NodeLock> node_locks{};                    // Normalized model policy for locked rows, including untrained rows.
    };

    // Map a hand and public history to an information-set key under the specified
    // abstraction. Use the solve result's effective_abstraction for lookups.
    std::string
    sampled_information_set_key(Variant variant, const std::vector<Card> &private_hand, const std::vector<Card> &initial_board, const std::vector<Card> &full_board, std::string_view raw_history, Abstraction abstraction, std::size_t buckets = 64);

    // External-sampling MCCFR supporting 2–10 seats, NLHE/PLO4/PLO5, chip EV, rake,
    // ICM, PKO, multi-threading, canonical suit isomorphism, and hand bucketing.
    SampledResult solve_sampled(const Config &config, const SampleOptions &options = {});

    class SampledSession {
      public:
        SampledSession(Config config, SampleOptions options);
        ~SampledSession();
        void step(std::size_t iterations);
        SampledResult report_root(std::uint64_t evaluations);

      private:
        struct Impl;
        std::unique_ptr<Impl> impl_;
    };

} // namespace gto::poker
