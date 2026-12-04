#pragma once
#include "dealer.hpp"
#include "algorithms/mccfr.hpp"
#include "sampled_response.hpp"
#include <deque>

namespace riverbench::solver::impl::sampled_spot {

constexpr unsigned max_actions = 8;
constexpr double response_confidence = .95;
using Policy = std::array<double, max_actions>;
using Weights = std::array<float, max_actions>;
using Payoffs = std::array<double, max_seats>;
struct Info {
    Weights regret{};
    Policy average{};
    cfr::RegretStamp last_update;
    unsigned batch_index = 0;
};

struct RegretBatch { Weights pending{}; unsigned visits = 0; };

struct TrainingState {
    std::unordered_map<std::uint64_t, Info> infos;
    std::deque<RegretBatch> batches;
};

struct Node {
    unsigned actor = max_seats, street = 0, live_mask = 0, depth = 0;
    std::vector<Action> menu;
    std::vector<std::size_t> children;
    std::optional<Table> unexpanded;
    History preflop_path;
    std::size_t terminal = 0;
};

struct Terminal {
    Table table;
    std::unordered_map<Mask, Payoffs> cache;
    bool single_winner_set = true;
};

struct ResponseSearch {
    explicit ResponseSearch(std::size_t max_decisions) : max_decisions(max_decisions) {}

    std::size_t max_decisions;
    std::uint64_t work_left = 25'000'000;
    std::unordered_map<std::uint64_t, ResponseDecision<max_actions>> decisions;
    std::unordered_map<std::uint64_t, std::size_t> edges;
    std::deque<Node> nodes;
    std::deque<Terminal> terminals;

    void step() {
        if (work_left == 0) fail(ErrorCode::budget_exceeded, "sampled spot response exceeds the work budget");
        --work_left;
    }
};

struct Evaluation {
    Policy frequency{}, seed_frequency{}, values{};
    double equity = 0;
    std::size_t observations = 0;
    Cards example;
};

class Game {
public:
    Game(const Problem& problem, const SolveOptions& options);

    std::deque<Node> nodes;
    unsigned final_street = 0;
    unsigned max_regret_batch() const { return batch_size; }

    std::optional<ContinuationCoverage> continuation_coverage;
    const TrainingState* peer = nullptr;

    void swap_training(TrainingState& other) {
        infos.swap(other.infos);
        batches.swap(other.batches);
    }

    bool prepare_validation_tree();

    ModelNashConv measure(const std::vector<unsigned>& players, unsigned seed, unsigned max_checks);

    void reset_policy() {
        infos.clear();
        batches.clear();
    }

    void sample_train(unsigned seat, Random& random, Random& averaging, const cfr::SampledRounds& round);

    void sample_evaluate(Random& random, std::map<int, Evaluation>& output);

    std::optional<ResponseValidation> estimate_response(
        const std::vector<unsigned>& players, std::uint64_t training, unsigned seed);

    std::optional<double> response_upper_bound(const std::vector<unsigned>& players,
        std::uint64_t deals, unsigned seed, std::size_t runs);

private:
    struct ResponseBoundNode {
        std::size_t id;
        const Node* node;
        const Terminal* terminal = nullptr;
        std::vector<std::size_t> children;
        std::unordered_map<Mask, Payoffs> extra_payoffs;
    };

    static constexpr std::size_t holdem_combos = 1326;
    using ResponseBoundTable = std::array<std::array<double, holdem_combos>, max_seats>;

    struct ResponseBoundValues {
        Payoffs baseline{}, minimum{}, maximum{};
    };

    const Problem& problem;
    const SolveOptions& options;
    unsigned n, start;
    Dealer dealer;
    unsigned batch_size = 1;
    std::deque<RegretBatch> batches;
    std::vector<Terminal> terminals;
    std::unordered_map<std::uint64_t, Info> infos;
    std::unordered_map<int, Policy> locked;

    ContinuationKeys continuation_keys;

    int policy_hand(const Node& node, int hand) const {
        if (continuation_keys.empty()) return hand;
        // A single-street abstraction must apply from this player's first
        // decision onward. A locked concrete hand has its own row throughout.
        if (node.actor == nodes.front().actor && locked.count(hand)) return hand;
        return continuation_keys[node.actor][hand];
    }

    const Policy* root_lock(std::size_t id, int hand) const {
        if (id != 0) return nullptr;
        const auto lock = locked.find(hand);
        return lock == locked.end() ? nullptr : &lock->second;
    }
    std::uint64_t work = 0;

    static constexpr auto unvisited = std::numeric_limits<std::size_t>::max();

    std::size_t add_node(Table board, History path, unsigned depth, ResponseSearch* search = nullptr);

    std::size_t expand(const Node& node, unsigned action_index, ResponseSearch* search);

    std::size_t child(Node& node, unsigned action_index, ResponseSearch* search = nullptr) {
        auto& index = node.children[action_index];
        if (index != unvisited) return index;
        index = expand(node, action_index, search);
        if (std::none_of(node.children.begin(), node.children.end(), [](auto i) { return i == unvisited; })) {
            node.unexpanded.reset();
            node.preflop_path = History{};
        }
        return index;
    }

    std::size_t child(std::size_t id, unsigned action_index) {
        return child(nodes[id], action_index);
    }

    Mask payoff_key(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const;

    Payoffs settle_terminal(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const;

    double payoff(const Node& node, const Deal& deal, unsigned seat);

    static std::uint64_t info_key(std::size_t node, int hand) {
        return (std::uint64_t(node) << 32) | std::uint32_t(hand);
    }

    Policy seed_policy(const std::unordered_map<std::uint64_t, Info>& state, std::size_t id,
                       int hand, std::size_t count, bool average) const;

    Policy policy(std::size_t id, int hand, std::size_t count, bool average) const {
        auto result = seed_policy(infos, id, hand, count, average);
        if (average && peer) {
            const auto other = seed_policy(peer->infos, id, hand, count, true);
            for (unsigned a = 0; a < count; ++a) result[a] = (result[a] + other[a]) * .5;
        }
        return result;
    }

    Policy policy(std::size_t id, int hand, bool average) const {
        return policy(id, hand, nodes[id].menu.size(), average);
    }

    struct ResponseValue { double baseline = 0, best = 0; };

    // At a responding node choose one action for all worlds the seat cannot
    // distinguish. Opponent reach and chance weights have already been applied.
    std::vector<ResponseValue> response_values(std::size_t id, unsigned seat,
        const std::vector<WeightedDeal>& worlds, const std::vector<double>& reach);

    static unsigned choose(const Node& node, const Policy& policy, double draw) {
        return unsigned(cfr::sample_action(policy.data(), node.children.size(), draw));
    }

    const Node& response_node(std::size_t id, const ResponseSearch& search) const;

    std::size_t response_child(std::size_t id, unsigned action, ResponseSearch& search);

    const Terminal& response_terminal(const Node& node, const ResponseSearch& search) const;

    Payoffs response_payoffs(std::size_t id, const Deal& deal, const ResponseSearch& search) const;

    bool build_response_bound_tree(std::size_t id, ResponseSearch& search,
        std::vector<ResponseBoundNode>& tree, std::size_t max_nodes);

    ResponseBoundValues accumulate_response_deal(std::size_t id, const Deal& deal,
        const std::vector<unsigned>& players, const std::array<std::size_t, max_seats>& combos,
        const Payoffs& reach, std::vector<ResponseBoundNode>& tree, std::vector<ResponseBoundTable>& sums);

    double evaluate_response_bound(const std::vector<unsigned>& players, std::uint64_t deals,
        unsigned seed, std::size_t runs, std::vector<ResponseBoundNode>& tree);

    double fit_response(std::size_t id, unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search);

    std::size_t response_rollout(unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search);

    Info& information(std::size_t id, int hand);

    void accumulate_average(const Deal& deal, Random& random, double weight);


    double train(std::size_t id, unsigned seat, const Deal& deal, Random& random, const cfr::SampledRounds& round);
};

}
