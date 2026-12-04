#include "cfr/sampled_rounds.hpp"
#include "spot/dealer.hpp"
#include "spot_solver.hpp"
#include <deque>
#include <random>

namespace riverbench::solver::mccfr {
namespace {
template<class Weight>
void regret_match(const Weight* values, double* policy, std::size_t count) {
    double total = 0;
    for (std::size_t a = 0; a < count; ++a) total += std::max(Weight{0}, values[a]);
    for (std::size_t a = 0; a < count; ++a)
        policy[a] = total > 0 ? std::max(Weight{0}, values[a]) / total : 1. / count;
}

std::size_t sample_action(const double* policy, std::size_t count, double draw) {
    std::size_t last = 0;
    for (std::size_t a = 0; a < count; ++a) {
        if (policy[a] <= 0) continue;
        last = a;
        if ((draw -= policy[a]) < 0) break;
    }
    return last;
}

template<class Visit>
double external_action_values(const double* policy, double* values, std::size_t count, Visit visit) {
    double mean = 0;
    for (std::size_t a = 0; a < count; ++a) {
        values[a] = visit(a);
        mean += policy[a] * values[a];
    }
    return mean;
}

bool accumulate_plus_batch(float* pending, float* regrets, const double* values, std::size_t count,
                           double expected, unsigned visit, unsigned batch_size) {
    const bool update = visit % batch_size == 0 || (visit < batch_size && (visit & (visit - 1)) == 0);
    for (std::size_t a = 0; a < count; ++a) {
        pending[a] += static_cast<float>(values[a] - expected);
        if (update) {
            regrets[a] = std::max(0.f, regrets[a] + pending[a]);
            pending[a] = 0;
        }
    }
    return update;
}

}
AverageStrategyPath::AverageStrategyPath(double weight) : inverse_proposal(weight) { own.fill(1); }

std::size_t AverageStrategyPath::step(unsigned seat, const double* policy, std::size_t count, double draw) {
    const double exploration = .5 / count;
    std::size_t a = 0;
    double proposal = .5 * policy[a] + exploration;
    while (a + 1 < count && (draw -= proposal) >= 0)
        proposal = .5 * policy[++a] + exploration;
    own[seat] *= policy[a];
    inverse_proposal /= proposal;
    return a;
}

SampledRounds::SampledRounds(Algorithm algorithm) : algorithm(algorithm) {
    if (algorithm != Algorithm::cfr && algorithm != Algorithm::cfr_plus && algorithm != Algorithm::dcfr)
        throw Error{ErrorCode::invalid_input, "unknown MCCFR update rule"};
}

void SampledRounds::next() {
    now.positive_product *= positive;
    const double t = static_cast<double>(++now.iteration);
    if (algorithm == Algorithm::dcfr) {
        const double power = t * std::sqrt(t);
        positive = power / (power + 1);
        average_weight = t * t;
    } else if (algorithm == Algorithm::cfr_plus) {
        average_weight = t;
    }
}

void SampledRounds::add(float* regrets, const double* values, std::size_t count, double expected,
                        RegretStamp& last) const {
    if (algorithm == Algorithm::dcfr) {
        // Stored regrets precede their last discount. Apply all missed rounds
        // before adding the new sample. Negative regrets halve once per round.
        const double pos = now.positive_product / last.positive_product;
        const auto gap = std::min<std::uint64_t>(now.iteration - last.iteration, 1075);
        const double neg = std::ldexp(1., -static_cast<int>(gap));
        for (std::size_t a = 0; a < count; ++a) {
            const double old = regrets[a] * (regrets[a] >= 0 ? pos : neg);
            regrets[a] = static_cast<float>(old + (values[a] - expected));
        }
    } else {
        for (std::size_t a = 0; a < count; ++a) {
            const double sum = regrets[a] + (values[a] - expected);
            regrets[a] = static_cast<float>(algorithm == Algorithm::cfr_plus ? std::max(0., sum) : sum);
        }
    }
    last = now;
}
}

namespace riverbench::solver::impl {
namespace {
using spot::ContinuationCoverage;
using spot::ModelNashConv;
using spot::SampledNashConvEstimate;
using spot::SampledResponseUpperBound;

struct SampledSolveResult : spot::SamplingEvidence {
    SampledSolveResult(std::size_t nodes, std::uint64_t training, std::uint64_t evaluation)
        : nodes(nodes) {
        training_deals_per_seed = training;
        evaluation_deals_per_seed = evaluation;
    }
    std::vector<StrategyRow> rows;
    std::size_t nodes;
    std::size_t completed_rounds = 0;
    bool target_reached = false;
};

inline std::uint64_t response_fit_deals(std::uint64_t training) {
    return std::clamp<std::uint64_t>(training / 16, 4'096, 131'072);
}

inline std::uint64_t response_validation_deals(std::uint64_t training) {
    return std::clamp<std::uint64_t>(training / 32, 2'048, 65'536);
}

// Reuse the draw at each public node across the policies compared on this deal.
inline double response_draw(std::uint64_t seed, std::size_t node) {
    auto value = seed + 0x9e3779b97f4a7c15ULL * (std::uint64_t(node) + 1);
    value = (value ^ (value >> 30)) * 0xbf58476d1ce4e5b9ULL;
    value = (value ^ (value >> 27)) * 0x94d049bb133111ebULL;
    return double((value ^ (value >> 31)) >> 11) * 0x1.0p-53;
}

template <std::size_t Actions>
struct ResponseDecision {
    void observe(const std::array<double, Actions>& values, std::size_t count, double baseline) {
        for (std::size_t a = 0; a < count; ++a) {
            const auto delta = values[a] - baseline;
            gain[a] += delta;
            squared_gain[a] += delta * delta;
        }
        ++observations;
    }

    std::optional<std::size_t> action(std::size_t count) const {
        if (observations < 4) return {};
        std::optional<std::size_t> best;
        double best_gain = 0;
        for (std::size_t a = 0; a < count; ++a) {
            // Require the fitted mean gain to exceed one estimated standard error.
            if (gain[a] > best_gain && gain[a] * gain[a] > squared_gain[a]) {
                best = a;
                best_gain = gain[a];
            }
        }
        return best;
    }

private:
    std::array<double, Actions> gain{};
    std::array<double, Actions> squared_gain{};
    unsigned observations = 0;
};

struct ResponseValidation {
    void observe(double gain) {
        const auto delta = gain - mean;
        mean += delta / ++count;
        squared_differences += delta * (gain - mean);
    }

    std::uint64_t count = 0;
    double mean = 0, squared_differences = 0;
};

inline std::optional<SampledNashConvEstimate> combine_response_validation(
    const std::array<ResponseValidation, 2>& runs, bool iid) {
    const auto count = runs[0].count;
    if (count < 2 || runs[1].count != count) return {};
    SampledNashConvEstimate estimate{(runs[0].mean + runs[1].mean) / 2, {}, count};
    if (iid) {
        const auto variance = (runs[0].squared_differences + runs[1].squared_differences) /
            (4. * double(count) * double(count - 1));
        estimate.standard_error = std::sqrt(std::max(0., variance));
    }
    return estimate;
}
} // namespace
}

namespace riverbench::solver::impl::sampled_spot {
namespace {

constexpr unsigned max_actions = 8;
constexpr double response_confidence = .95;
using Policy = std::array<double, max_actions>;
using Weights = std::array<float, max_actions>;
using Payoffs = std::array<double, max_seats>;
struct Info {
    Weights regret{};
    Policy average{};
    mccfr::RegretStamp last_update;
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

    void sample_train(unsigned seat, Random& random, Random& averaging, const mccfr::SampledRounds& round);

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
        return unsigned(mccfr::sample_action(policy.data(), node.children.size(), draw));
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


    double train(std::size_t id, unsigned seat, const Deal& deal, Random& random, const mccfr::SampledRounds& round);
};

Game::Game(const Problem& problem, const SolveOptions& options)
    : problem(problem), options(options), n(problem.seats.size()),
      start(unsigned(street(problem.state.board.size()))),
      dealer(problem) {
    for (unsigned i = start + 1; i <= 3; ++i) {
        if (problem.sizing[i].bets.empty() || problem.sizing[i].max_raises == 0) break;
        final_street = i;
    }
    final_street = std::max(final_street, start);
    add_node(table(problem), {}, 0);
    const auto& root = nodes.front();
    for (const auto& lock : problem.locks) {
        require(lock.seat == root.actor && lock.history.empty() && lock.hand &&
            start > 0, "invalid sampled spot root lock");
        require(lock.actions.size() == root.menu.size(), "sampled spot lock must cover all legal actions");
        const int x = card(lock.hand->at(0)), y = card(lock.hand->at(1));
        Hole hole{};
        for (std::size_t i = 0; i < lock.hand->size(); ++i) hole[i] = card(lock.hand->at(i));
        const auto key = problem.variant == Variant::nlhe ? std::min(x, y) * 52 + std::max(x, y)
            : Dealer::omaha_combo(hole, hole_count(problem.variant));
        Policy values{};
        for (std::size_t i = 0; i < root.menu.size(); ++i) {
            require(same(lock.actions[i].action, root.menu[i]) && lock.actions[i].probability >= 0,
                    "sampled spot lock action or weight is invalid");
            values[i] = lock.actions[i].probability;
        }
        const auto total = std::accumulate(values.begin(), values.end(), 0.);
        require(total > 0 && std::isfinite(total), "sampled spot lock has no positive policy");
        for (auto& value : values) value /= total;
        require(locked.emplace(key, values).second, "duplicate sampled spot lock");
    }

    const auto actors = std::count_if(problem.seats.begin(), problem.seats.end(),
        [](const auto& seat) { return !seat.folded && seat.behind > 0; });
    if (start > 0 && problem.variant == Variant::nlhe && actors >= 3 &&
        start == final_street && std::holds_alternative<ChipEv>(problem.utility)) {
        const auto pilot_deals = std::min<std::uint64_t>(65'536, options.budget.iterations * 4096);
        continuation_keys = dealer.estimate_continuation_keys(problem, start, pilot_deals, options.budget.max_work);
        if (!continuation_keys.empty()) {
            work += pilot_deals;
            continuation_coverage.emplace();
        }
    }
    if (problem.variant == Variant::nlhe && options.algorithm == Algorithm::cfr_plus) {
        if (!start && actors >= 3) batch_size = 64;
        if (start && (actors == 2 || !continuation_keys.empty())) batch_size = 32;
    }
}

void Game::sample_train(unsigned seat, Random& random, Random& averaging, const mccfr::SampledRounds& round) {
    const bool preflop_response = final_street == 0 && problem.variant == Variant::nlhe &&
        problem.state.raises_this_street > 0;
    const auto deal = dealer.draw(random, final_street, preflop_response);
    accumulate_average(deal, averaging, round.weight());
    train(0, seat, deal, random, round);
}

std::size_t Game::add_node(Table board, History path, unsigned depth, ResponseSearch* search) {
    // Advance through empty streets together. The placeholder is used only
    // for the betting rules. Player information and payoffs use sampled cards.
    static const std::array<Cards, 4> placeholders{{{}, {"2c", "3d", "4h"}, {"5s"}, {"6c"}}};
    unsigned stage = unsigned(street(board.s.board.size()));
    const auto alive = live(board);
    while (!board.s.actor && alive > 1 && stage < 3) {
        const auto& next = problem.sizing[stage + 1];
        if (next.bets.empty() || next.max_raises == 0) break;
        ++stage;
        deal(problem, board, placeholders[stage]);
    }
    const auto id = nodes.size() + (search ? search->nodes.size() : 0);
    check_sampled_tree_budget(options.budget, id + 1, depth);
    auto& node = search ? search->nodes.emplace_back() : nodes.emplace_back();
    node.street = stage;
    node.depth = depth;
    if (!board.s.actor) {
        node.terminal = terminals.size() + (search ? search->terminals.size() : 0);
        std::optional<Chips> paid;
        bool equal_paid = true;
        for (unsigned s = 0; s < n; ++s) if (!board.seats[s].folded) {
            auto amount = board.seats[s].committed - board.seats[s].dead_committed;
            if (paid && *paid != amount) equal_paid = false;
            paid = amount;
            node.live_mask |= 1u << s;
        }
        if (search) search->terminals.push_back({std::move(board), {}, equal_paid});
        else terminals.push_back({std::move(board), {}, equal_paid});
        return id;
    }
    const auto seat = *board.s.actor;
    const auto legal = actions(problem, board, path);
    require(!legal.empty() && legal.size() <= max_actions, "unsupported action menu for sampled spot");
    node.actor = unsigned(seat);
    node.menu = legal;
    node.children.assign(legal.size(), unvisited);
    node.unexpanded = std::move(board);
    if (stage == 0) node.preflop_path = std::move(path);
    return id;
}

std::size_t Game::expand(const Node& node, unsigned action_index, ResponseSearch* search) {
    Table next = *node.unexpanded;
    const auto action = node.menu[action_index];
    act(problem, next, action);
    History path;
    // Keep the raise in the key so its children cannot match the opening override.
    if (node.street == 0 && !problem.preflop_overrides.empty()) {
        path = node.preflop_path;
        path.emplace_back(PlayedAction{node.actor, action});
    }
    return add_node(std::move(next), std::move(path), node.depth + 1, search);
}

Mask Game::payoff_key(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const {
    Mask key = 0;
    if (terminal.single_winner_set) {
        int best = -1;
        for (unsigned s = 0; s < n; ++s) if (node.live_mask & (1u << s)) {
            if (ranks[s] > best) { key = 0; best = ranks[s]; }
            if (ranks[s] == best) key |= Mask{1} << s;
        }
    } else {
        for (unsigned s = 0; s < n; ++s) if (node.live_mask & (1u << s)) {
            unsigned beaten = 0;
            for (unsigned q = 0; q < n; ++q)
                if ((node.live_mask & (1u << q)) && ranks[q] < ranks[s]) ++beaten;
            key |= Mask{beaten} << (s * 4);
        }
    }
    return key;
}

Payoffs Game::settle_terminal(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const {
    const Ranks actual(ranks.begin(), ranks.begin() + n);
    const bool showdown = (node.live_mask & (node.live_mask - 1)) != 0;
    const auto result = settle(problem, terminal.table, actual, showdown);
    Payoffs values{};
    std::copy_n(result.begin(), n, values.begin());
    return values;
}

double Game::payoff(const Node& node, const Deal& deal, unsigned seat) {
    auto& terminal = terminals[node.terminal];
    const auto value = [&](const RankBySeat& ranks) {
        auto [it, inserted] = terminal.cache.try_emplace(payoff_key(node, terminal, ranks));
        if (inserted) it->second = settle_terminal(node, terminal, ranks);
        return it->second[seat];
    };
    double sum = value(deal.ranks[3]);
    if (deal.extra_count == 0 || !(node.live_mask & (node.live_mask - 1))) return sum;
    for (unsigned i = 0; i < deal.extra_count; ++i) sum += value(deal.extra_showdowns[i]);
    return sum / (1 + deal.extra_count);
}

Policy Game::seed_policy(const std::unordered_map<std::uint64_t, Info>& state, std::size_t id,
                   int hand, std::size_t count, bool average) const {
    if (const auto* lock = root_lock(id, hand)) return *lock;
    const auto found = state.find(info_key(id, hand));
    Policy result{};
    if (found == state.end()) {
        std::fill_n(result.begin(), count, 1. / count);
        return result;
    }
    if (average)
        mccfr::regret_match(found->second.average.data(), result.data(), count);
    else
        mccfr::regret_match(found->second.regret.data(), result.data(), count);
    return result;
}

Info& Game::information(std::size_t id, int hand) {
    auto& info = infos[info_key(id, hand)];
    if (infos.size() * max_actions > options.budget.max_policy_cells.value_or(8'000'000))
        fail(ErrorCode::budget_exceeded, "sampled spot exceeds the policy memory budget");
    return info;
}

void Game::accumulate_average(const Deal& deal, Random& random, double weight) {
    mccfr::AverageStrategyPath path(weight);
    for (std::size_t id = 0; nodes[id].actor != max_seats;) {
        const auto& node = nodes[id];
        const auto count = node.menu.size();
        if (count == 1) {
            id = child(id, 0);
            continue;
        }
        const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
        const auto current = policy(id, hand, false);
        const double contribution = path.weight(node.actor);
        if (contribution > 0 && !root_lock(id, hand)) {
            auto& average = information(id, hand).average;
            for (unsigned a = 0; a < count; ++a) average[a] += contribution * current[a];
        }
        id = child(id, unsigned(path.step(node.actor, current.data(), count, random.next())));
    }
}

double Game::train(std::size_t id, unsigned seat, const Deal& deal, Random& random, const mccfr::SampledRounds& round) {
    if (options.budget.max_work && ++work > *options.budget.max_work)
        fail(ErrorCode::budget_exceeded, "sampled spot training exceeds the work budget");
    const auto& node = nodes[id];
    if (node.actor == max_seats) return payoff(node, deal, seat);
    if (node.children.size() == 1) return train(child(id, 0), seat, deal, random, round);
    const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
    if (const auto* lock = root_lock(id, hand))
        return train(child(id, choose(node, *lock, random.next())), seat, deal, random, round);
    const auto current = policy(id, hand, false);
    const auto count = node.children.size();
    if (seat != node.actor) return train(child(id, choose(node, current, random.next())), seat, deal, random, round);

    auto& info = information(id, hand);
    Policy values{};
    const auto expected = mccfr::external_action_values(current.data(), values.data(), count,
        [&](std::size_t a) { return train(child(id, a), seat, deal, random, round); });
    if (batch_size == 1 || (!start && node.street != 0)) {
        round.add(info.regret.data(), values.data(), count, expected, info.last_update);
    } else {
        if (!info.batch_index) {
            batches.emplace_back();
            info.batch_index = static_cast<unsigned>(batches.size());
        }
        auto& batch = batches[info.batch_index - 1];
        if (mccfr::accumulate_plus_batch(batch.pending.data(), info.regret.data(), values.data(), count,
                                       expected, ++batch.visits, batch_size))
            info.last_update.iteration = round.iteration();
    }
    return expected;
}

bool Game::prepare_validation_tree() {
    if (options.budget.max_work || (!start && !options.target_max_seat_gain)) return false;
    const std::size_t cap = start ? 1024 : 64;
    // Preflight without expanding or charging the trainer on unsupported trees.
    ResponseSearch search(0);
    std::vector<ResponseBoundNode> tree;
    try {
        if (!build_response_bound_tree(0, search, tree,
                std::min(cap, options.budget.max_nodes.value_or(cap)))) return false;
    } catch (const Error& error) {
        if (error.code == ErrorCode::budget_exceeded) return false;
        throw;
    }
    // Retaining both trainers must fit the same policy-cell budget as
    // the ordinary sampler. On larger trees keep sequential seed training.
    std::size_t cells = 0;
    for (const auto& entry : tree) if (!entry.terminal && entry.node->menu.size() > 1) {
        const auto keys = dealer.policy_key_bound(entry.node->actor, start, entry.node->street);
        cells += 2 * max_actions * keys;
    }
    if (cells > options.budget.max_policy_cells.value_or(8'000'000)) return false;
    for (std::size_t id = 0; id < nodes.size(); ++id)
        for (unsigned a = 0; a < nodes[id].children.size(); ++a) child(id, a);
    return true;
}

ModelNashConv Game::measure(const std::vector<unsigned>& players, unsigned seed, unsigned max_checks) {
    const auto limit = std::min<std::size_t>(4096, 65536 / nodes.size());
    auto worlds = dealer.enumerate(limit, final_street);
    const bool exhaustive = !worlds.empty();
    if (!exhaustive) {
        Random holdout(seed);
        const auto count = std::min<std::size_t>(1024, limit);
        for (std::size_t i = 0; i < count; ++i)
            worlds.push_back({dealer.draw(holdout, final_street), 1. / count});
    }
    ModelNashConv metric{0, worlds.size(), exhaustive, {}};
    std::vector<double> weights;
    for (const auto& world : worlds) weights.push_back(world.weight);
    for (auto seat : players) {
        const auto rows = response_values(0, seat, worlds, weights);
        double gain = 0;
        for (const auto& row : rows) gain += row.best - row.baseline;
        metric.value += std::max(0., gain);
    }
    // On independent Hold'em deals, the empirical best response dominates
    // the empirical payoff of the fixed population best response. Hoeffding
    // and a union bound across checkpoints certify the sum of gains.
    if (!exhaustive && problem.variant == Variant::nlhe && std::holds_alternative<ChipEv>(problem.utility)) {
        double chips = problem.state.external_dead_pot;
        for (const auto& seat : problem.seats) chips += seat.behind + seat.committed;
        const double width = 2. * players.size() * chips;
        metric.upper = metric.value + width * std::sqrt(std::log(max_checks / .05) / (2. * worlds.size()));
    }
    return metric;
}

void Game::sample_evaluate(Random& random, std::map<int, Evaluation>& output) {
    const auto deal = dealer.draw(random, final_street);
    const auto& root = nodes.front();
    const auto hand_id = dealer.policy_key(deal, root.actor, root.street, start);
    auto& row = output[hand_id];
    if (row.observations++ == 0) row.example = dealer.card_names(deal.hands[root.actor]);
    const auto key = policy_hand(root, hand_id);
    row.frequency = policy(0, key, true);
    row.seed_frequency = seed_policy(infos, 0, key, root.menu.size(), true);
    row.equity += dealer.showdown_shares(deal)[root.actor];
    for (unsigned a = 0; a < root.children.size(); ++a) {
        auto i = child(0, a);
        while (nodes[i].actor != max_seats) {
            const auto& node = nodes[i];
            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
            const auto key = policy_hand(node, hand);
            if (continuation_coverage && node.menu.size() > 1) {
                auto trained = [&](const auto& state) {
                    const auto it = state.find(info_key(i, key));
                    return it != state.end() && it->second.last_update.iteration > 0 &&
                        std::any_of(it->second.average.begin(), it->second.average.end(), [](double x) { return x > 0; });
                };
                ++continuation_coverage->evaluated;
                if (trained(infos) && (!peer || trained(peer->infos))) ++continuation_coverage->trained_average;
            }
            i = child(i, choose(node, policy(i, key, true), random.next()));
        }
        row.values[a] += payoff(nodes[i], deal, root.actor);
    }
}

std::optional<ResponseValidation> Game::estimate_response(
    const std::vector<unsigned>& players, std::uint64_t training, unsigned seed) {
    // An explicit work cap belongs to the solve. The optional diagnostic
    // leaves its work available to both training runs.
    if (options.budget.max_work) return {};
    const auto max_infos = options.budget.max_policy_cells.value_or(8'000'000) / max_actions;
    try {
        ResponseSearch search(max_infos - infos.size());
        Random fit(seed + 3000), fit_actions(seed + 4000);
        const auto fit_deals = response_fit_deals(training);
        for (std::uint64_t i = 0; i < fit_deals; ++i) {
            const auto deal = dealer.draw(fit, final_street);
            fit_response(0, players[i % players.size()], deal, fit_actions.bits(), search);
        }

        Random holdout(seed + 5000), holdout_actions(seed + 6000);
        ResponseValidation result;
        const auto validation_deals = response_validation_deals(training);
        for (std::uint64_t i = 0; i < validation_deals; ++i) {
            const auto deal = dealer.draw(holdout, final_street);
            const auto draw = holdout_actions.bits();
            const auto baseline_terminal = response_rollout(max_seats, deal, draw, search);
            const auto baseline = response_payoffs(baseline_terminal, deal, search);
            double total_gain = 0;
            for (const auto seat : players) {
                const auto terminal = response_rollout(seat, deal, draw, search);
                if (terminal != baseline_terminal)
                    total_gain += response_payoffs(terminal, deal, search)[seat] - baseline[seat];
            }
            result.observe(total_gain);
        }
        return result;
    } catch (const Error& error) {
        if (error.code != ErrorCode::budget_exceeded && error.code != ErrorCode::no_legal_deal) throw;
    } catch (const std::bad_alloc&) {
        // The strategy remains available if the optional diagnostic runs out of memory.
    }
    return {};
}

std::optional<double> Game::response_upper_bound(const std::vector<unsigned>& players,
    std::uint64_t deals, unsigned seed, std::size_t runs) {
    constexpr std::size_t max_nodes = 64;
    if (start != 0 || final_street != 0 || problem.variant != Variant::nlhe ||
        !std::holds_alternative<ChipEv>(problem.utility) || options.budget.max_work ||
        nodes.size() > max_nodes || !locked.empty()) return {};
    try {
        ResponseSearch search(0);
        std::vector<ResponseBoundNode> tree;
        tree.reserve(max_nodes);
        if (!build_response_bound_tree(0, search, tree, max_nodes)) return {};
        return evaluate_response_bound(players, deals, seed, runs, tree);
    } catch (const Error& error) {
        if (error.code != ErrorCode::budget_exceeded && error.code != ErrorCode::no_legal_deal) throw;
    } catch (const std::bad_alloc&) {
        // This display-only diagnostic may be omitted if the solver exhausts its memory.
    }
    return {};
}

std::vector<Game::ResponseValue> Game::response_values(std::size_t id, unsigned seat,
    const std::vector<WeightedDeal>& worlds, const std::vector<double>& reach) {
    const auto& node = nodes[id];
    std::vector<ResponseValue> result(worlds.size());
    if (node.actor == max_seats) {
        for (std::size_t w = 0; w < worlds.size(); ++w) {
            const double value = reach[w] * payoff(node, worlds[w].deal, seat);
            result[w] = {value, value};
        }
        return result;
    }
    std::vector<Policy> probabilities;
    std::vector<bool> free_choice;
    std::vector<unsigned> group;
    std::map<std::pair<Mask, unsigned>, unsigned> groups;
    for (const auto& world : worlds) {
        const auto& deal = world.deal;
        const auto key = dealer.policy_key(deal, node.actor, node.street, start);
        probabilities.push_back(policy(id, policy_hand(node, key), true));
        free_choice.push_back(node.actor == seat && !root_lock(id, key));
        if (node.actor == seat) {
            auto observation = std::make_pair(deal.hands[seat].used, deal.board_history[node.street]);
            group.push_back(groups.emplace(observation, unsigned(groups.size())).first->second);
        }
    }
    std::vector<Policy> sums(groups.size());
    std::vector<std::vector<ResponseValue>> branches;
    for (unsigned a = 0; a < node.children.size(); ++a) {
        auto next = reach;
        for (std::size_t w = 0; w < worlds.size(); ++w)
            if (!free_choice[w]) next[w] *= probabilities[w][a];
        auto values = response_values(node.children[a], seat, worlds, next);
        for (std::size_t w = 0; w < worlds.size(); ++w) {
            result[w].baseline += values[w].baseline * (free_choice[w] ? probabilities[w][a] : 1.);
            if (free_choice[w]) sums[group[w]][a] += values[w].best;
            else result[w].best += values[w].best;
        }
        if (node.actor == seat) branches.push_back(std::move(values));
    }
    for (std::size_t w = 0; w < worlds.size(); ++w) if (free_choice[w]) {
        const auto& values = sums[group[w]];
        unsigned best = std::max_element(values.begin(), values.begin() + node.children.size()) - values.begin();
        result[w].best = branches[best][w].best;
    }
    return result;
}

const Node& Game::response_node(std::size_t id, const ResponseSearch& search) const {
    return id < nodes.size() ? nodes[id] : search.nodes[id - nodes.size()];
}

std::size_t Game::response_child(std::size_t id, unsigned action, ResponseSearch& search) {
    if (id >= nodes.size()) return child(search.nodes[id - nodes.size()], action, &search);
    const auto& node = nodes[id];
    if (node.children[action] != unvisited) return node.children[action];
    // Unexpanded branches use temporary nodes; the original training tree is frozen.
    auto [edge, inserted] = search.edges.try_emplace(info_key(id, int(action)), unvisited);
    if (inserted) edge->second = expand(node, action, &search);
    return edge->second;
}

const Terminal& Game::response_terminal(const Node& node, const ResponseSearch& search) const {
    return node.terminal < terminals.size()
        ? terminals[node.terminal] : search.terminals[node.terminal - terminals.size()];
}

Payoffs Game::response_payoffs(std::size_t id, const Deal& deal, const ResponseSearch& search) const {
    const auto& node = response_node(id, search);
    const auto& terminal = response_terminal(node, search);
    const auto known = terminal.cache.find(payoff_key(node, terminal, deal.ranks[3]));
    return known == terminal.cache.end() ? settle_terminal(node, terminal, deal.ranks[3]) : known->second;
}

bool Game::build_response_bound_tree(std::size_t id, ResponseSearch& search,
    std::vector<ResponseBoundNode>& tree, std::size_t max_nodes) {
    if (tree.size() == max_nodes) return false;
    const auto& node = response_node(id, search);
    const auto index = tree.size();
    tree.push_back({id, &node});
    if (node.actor == max_seats) {
        tree[index].terminal = &response_terminal(node, search);
        return true;
    }
    for (unsigned a = 0; a < node.children.size(); ++a) {
        tree[index].children.push_back(tree.size());
        if (!build_response_bound_tree(response_child(id, a, search), search, tree, max_nodes)) return false;
    }
    return true;
}

Game::ResponseBoundValues Game::accumulate_response_deal(std::size_t id, const Deal& deal,
    const std::vector<unsigned>& players, const std::array<std::size_t, max_seats>& combos,
    const Payoffs& reach, std::vector<ResponseBoundNode>& tree, std::vector<ResponseBoundTable>& sums) {
    auto& entry = tree[id];
    const auto& node = *entry.node;
    ResponseBoundValues result;
    if (entry.terminal) {
        const auto& terminal = *entry.terminal;
        const auto key = payoff_key(node, terminal, deal.ranks[3]);
        const auto known = terminal.cache.find(key);
        if (known != terminal.cache.end()) {
            result.baseline = known->second;
        } else {
            auto [extra, inserted] = entry.extra_payoffs.try_emplace(key);
            if (inserted) extra->second = settle_terminal(node, terminal, deal.ranks[3]);
            result.baseline = extra->second;
        }
        result.minimum = result.maximum = result.baseline;
        for (auto s : players) sums[id][s][combos[s]] += reach[s] * result.baseline[s];
        return result;
    }

    const auto actor = node.actor;
    const auto frozen = policy(entry.id, dealer.policy_key(deal, actor, 0, 0), entry.children.size(), true);
    result.minimum[actor] = std::numeric_limits<double>::infinity();
    result.maximum[actor] = -std::numeric_limits<double>::infinity();
    for (unsigned a = 0; a < entry.children.size(); ++a) {
        auto next_reach = reach;
        for (auto s : players) if (s != actor) next_reach[s] *= frozen[a];
        const auto child = accumulate_response_deal(entry.children[a], deal, players, combos, next_reach, tree, sums);
        for (auto s : players) {
            result.baseline[s] += frozen[a] * child.baseline[s];
            if (s == actor) {
                result.minimum[s] = std::min(result.minimum[s], child.minimum[s]);
                result.maximum[s] = std::max(result.maximum[s], child.maximum[s]);
            } else {
                result.minimum[s] += frozen[a] * child.minimum[s];
                result.maximum[s] += frozen[a] * child.maximum[s];
            }
        }
    }
    return result;
}

double Game::evaluate_response_bound(const std::vector<unsigned>& players, std::uint64_t deals,
    unsigned seed, std::size_t runs, std::vector<ResponseBoundNode>& tree) {
    std::vector<ResponseBoundTable> sums(tree.size());
    Payoffs baseline{}, squares{}, minimum{}, maximum{}, root_reach;
    root_reach.fill(1.);
    for (const auto& entry : tree) if (entry.terminal) {
        const bool showdown = (entry.node->live_mask & (entry.node->live_mask - 1)) != 0;
        for (auto s : players) {
            // Cash utility is monotone in a seat's own rank, including side pots.
            Ranks ranks(n, 1);
            ranks[s] = 0;
            minimum[s] = std::min(minimum[s], settle(problem, entry.terminal->table, ranks, showdown)[s]);
            ranks[s] = 2;
            maximum[s] = std::max(maximum[s], settle(problem, entry.terminal->table, ranks, showdown)[s]);
        }
    }
    Random validation(seed + 7091);
    for (std::uint64_t i = 0; i < deals; ++i) {
        const auto deal = dealer.draw(validation, final_street);
        std::array<std::size_t, max_seats> combos{};
        for (auto s : players) {
            const auto& cards = deal.hands[s].cards;
            // Sorted concrete combos preserve suit-specific user ranges.
            combos[s] = std::size_t(cards[1] * (cards[1] - 1) / 2 + cards[0]);
        }
        const auto values = accumulate_response_deal(0, deal, players, combos, root_reach, tree, sums);
        for (auto s : players) {
            baseline[s] += values.baseline[s];
            const auto envelope = std::max(values.baseline[s] - values.minimum[s], values.maximum[s] - values.baseline[s]);
            squares[s] += envelope * envelope;
        }
    }
    // Terminal sums already include opponents' reach, so only the deviating seat maximizes.
    for (std::size_t id = tree.size(); id-- > 0;) {
        const auto& entry = tree[id];
        if (entry.terminal) continue;
        for (auto s : players) for (std::size_t h = 0; h < holdem_combos; ++h) {
            const bool best_response = s == entry.node->actor;
            double value = best_response ? -std::numeric_limits<double>::infinity() : 0.;
            for (auto child : entry.children)
                value = best_response ? std::max(value, sums[child][s][h]) : value + sums[child][s][h];
            sums[id][s][h] = value;
        }
    }
    // Apply the one-sided empirical Bernstein inequality to the fixed true best response.
    // Its sample mean and variance are bounded by the empirical maximum and envelope.
    const double log_confidence = std::log(2. * players.size() * runs / (1. - response_confidence));
    const double observations = double(deals);
    double upper = 0.;
    for (auto s : players) {
        const auto& root = sums.front()[s];
        const auto gain = (std::accumulate(root.begin(), root.end(), 0.) - baseline[s]) / observations;
        const auto width = 2. * (maximum[s] - minimum[s]);
        const auto bonus = std::sqrt(2. * squares[s] * log_confidence / (observations * (observations - 1.)))
            + 7. * width * log_confidence / (3. * (observations - 1.));
        upper = std::max(upper, gain + bonus);
    }
    return upper;
}

double Game::fit_response(std::size_t id, unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search) {
    search.step();
    const auto& node = response_node(id, search);
    if (node.actor == max_seats) return response_payoffs(id, deal, search)[seat];
    const auto count = node.children.size();
    if (count == 1) return fit_response(response_child(id, 0, search), seat, deal, draw, search);
    const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
    const auto frozen = policy(id, policy_hand(node, hand), count, true);
    if (node.actor != seat || root_lock(id, hand)) {
        const auto action = choose(node, frozen, response_draw(draw, id));
        return fit_response(response_child(id, action, search), seat, deal, draw, search);
    }

    auto& decision = search.decisions[info_key(id, hand)];
    if (search.decisions.size() > search.max_decisions)
        fail(ErrorCode::budget_exceeded, "sampled spot response exceeds the policy memory budget");
    const auto chosen = decision.action(count);
    Policy values{};
    double baseline = 0;
    for (unsigned a = 0; a < count; ++a) {
        values[a] = fit_response(response_child(id, a, search), seat, deal, draw, search);
        baseline += frozen[a] * values[a];
    }
    decision.observe(values, count, baseline);
    return chosen ? values[*chosen] : baseline;
}

std::size_t Game::response_rollout(unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search) {
    std::size_t id = 0;
    for (;;) {
        search.step();
        const auto& node = response_node(id, search);
        if (node.actor == max_seats) return id;
        const auto count = node.children.size();
        unsigned action = 0;
        if (count > 1) {
            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
            std::optional<std::size_t> deviation;
            if (node.actor == seat && !root_lock(id, hand)) {
                const auto found = search.decisions.find(info_key(id, hand));
                if (found != search.decisions.end()) deviation = found->second.action(count);
            }
            action = deviation ? unsigned(*deviation) : choose(node, policy(id, policy_hand(node, hand), count, true), response_draw(draw, id));
        }
        id = response_child(id, action, search);
    }
}
} // namespace
} // namespace riverbench::solver::impl::sampled_spot

namespace riverbench::solver::impl {
// Train a policy for the replayed decision using its ranges and card blockers.
static SampledSolveResult sample_spot(const Problem& problem, const SolveOptions& options, spot::Progress progress) {
    using namespace sampled_spot;
    validate(problem);
    require(problem.state.actor && problem.runout_deck.empty(),
            "sampled spot requires a decision and a standard deck");
    require(options.budget.iterations > 0 && options.budget.iterations <= 1200, "invalid spot solver round budget");
    const auto variant = problem.variant;
    const std::uint64_t batch = variant == Variant::nlhe ? 4096 : 512;
    const auto training = options.budget.iterations * batch;
    std::vector<unsigned> players;
    for (unsigned s = 0; s < problem.seats.size(); ++s)
        if (!problem.seats[s].folded && problem.seats[s].behind > 0) players.push_back(s);
    Game game(problem, options);
    const auto& root = game.nodes.front();
    std::array<std::map<int, Evaluation>, 2> runs;
    std::array<ResponseValidation, 2> validation;
    std::array<std::optional<double>, 2> response_bounds;
    const auto bound_deals = std::min<std::uint64_t>(training / 4, 131'072);
    static constexpr std::array<unsigned, 2> seeds{{41, 97}};
    const bool validate_policy = game.prepare_validation_tree();
    std::size_t rounds = options.budget.iterations;
    bool reached = false;
    std::optional<SampledResponseUpperBound> deployed_bound;
    std::optional<ModelNashConv> metric;
    TrainingState other;
    if (validate_policy) {
        // Both seeds share the public tree. The deployed behavioral policy is
        // the equal mixture at each information set, including unreached rows.
        Random train[] = {Random(seeds[0]), Random(seeds[1])};
        Random averaging[] = {Random(seeds[0] + 2000), Random(seeds[1] + 2000)};
        mccfr::SampledRounds clocks[] = {mccfr::SampledRounds(options.algorithm), mccfr::SampledRounds(options.algorithm)};
        std::size_t next_check = 4;
        const unsigned max_checks = 2 + unsigned(std::ceil(std::log2(double(rounds))));
        for (std::size_t r = 1; r <= rounds; ++r) {
            for (unsigned run = 0; run < 2; ++run) {
                for (std::uint64_t i = (r - 1) * batch; i < r * batch; ++i) {
                    const auto player = i % players.size();
                    if (player == 0) clocks[run].next();
                    game.sample_train(players[player], train[run], averaging[run], clocks[run]);
                }
                game.swap_training(other);
            }
            if (progress) progress(unsigned(5 + 73 * r / rounds));
            if (r != rounds && ((!options.target_nash_conv && !options.target_max_seat_gain) || r != next_check)) continue;
            next_check *= 2;
            game.peer = &other;
            const auto seed = 1000003 + unsigned(r);
            if (options.target_max_seat_gain) {
                const auto deals = std::min<std::uint64_t>(r * batch / 4, 131072);
                if (auto upper = game.response_upper_bound(players, deals, seed, max_checks))
                    deployed_bound = SampledResponseUpperBound{*upper, response_confidence, deals, true};
                else deployed_bound.reset();
                reached = deployed_bound && deployed_bound->max_gain <= *options.target_max_seat_gain;
            } else {
                metric = game.measure(players, seed, max_checks);
                const auto certificate = metric->exhaustive ? std::optional<double>(metric->value) : metric->upper;
                reached = options.target_nash_conv && certificate && *certificate <= *options.target_nash_conv;
            }
            game.peer = nullptr;
            if (reached) {
                rounds = r;
                break;
            }
        }
    }
    const auto trained_deals = rounds * batch;
    const auto evaluation = std::max<std::uint64_t>(variant == Variant::nlhe ? 8192 : 2048, trained_deals / 2);
    for (unsigned run = 0; run < runs.size(); ++run) {
        Random holdout(seeds[run] + 1000);
        if (validate_policy) {
            if (run) game.swap_training(other);
            game.peer = &other;
        } else {
            game.reset_policy();
            Random train(seeds[run]), averaging(seeds[run] + 2000);
            mccfr::SampledRounds clock(options.algorithm);
            for (std::uint64_t i = 0; i < training; ++i) {
                const auto player = i % players.size();
                if (player == 0) clock.next();
                game.sample_train(players[player], train, averaging, clock);
                if (progress && i % batch == 0) progress(unsigned(5 + run * 47 + 37 * i / training));
            }
        }
        for (std::uint64_t i = 0; i < evaluation; ++i) {
            game.sample_evaluate(holdout, runs[run]);
            if (progress && i % 512 == 0) progress(unsigned((validate_policy ? 79 + run * 10 : 42 + run * 47) + 10 * i / evaluation));
        }
        if (run == 0 || validation.front().count > 0) {
            if (const auto result = game.estimate_response(players, trained_deals, seeds[run]))
                validation[run] = *result;
        }
        if (!options.target_max_seat_gain && (run == 0 || response_bounds.front()))
            response_bounds[run] = game.response_upper_bound(players, bound_deals, seeds[run], runs.size());
    }

    SampledSolveResult result(game.nodes.size(), trained_deals, evaluation);
    result.model_nash_conv = metric;
    result.continuation_coverage = game.continuation_coverage;
    result.completed_rounds = rounds;
    result.target_reached = reached;
    result.last_strategy_street = game.final_street;
    result.nash_conv_estimate = combine_response_validation(validation, variant == Variant::nlhe);
    if (response_bounds[0] && response_bounds[1]) {
        result.response_upper_bound = SampledResponseUpperBound{
            std::max(*response_bounds[0], *response_bounds[1]), response_confidence, bound_deals};
    }
    if (deployed_bound) result.response_upper_bound = deployed_bound;
    const Evaluation missing{};
    std::set<int> seen;
    for (const auto& run : runs) for (const auto& [key, row] : run) seen.insert(key);
    Policy drift{};
    for (const auto key : seen) {
        const auto& x = runs[0].count(key) ? runs[0].at(key) : missing;
        const auto& y = runs[1].count(key) ? runs[1].at(key) : missing;
        const auto mass = x.observations + y.observations;
        StrategyRow row;
        row.decision = {root.actor, {}, x.observations > 0 ? x.example : y.example};
        row.reach = row.counterfactual_reach = double(mass) / (2 * evaluation);
        row.showdown_equity = (x.equity + y.equity) / mass;
        bool unstable = false;
        for (unsigned a = 0; a < root.menu.size(); ++a) {
            const double wx = x.frequency[a] * x.observations, wy = y.frequency[a] * y.observations;
            const double p = (wx + wy) / mass;
            const double ev = wx + wy > 0 ? (x.frequency[a] * x.values[a] + y.frequency[a] * y.values[a]) / (wx + wy) :
                (x.values[a] + y.values[a]) / mass;
            row.actions.push_back({{root.menu[a], p}, ev});
            drift[a] += (x.seed_frequency[a] * x.observations - y.seed_frequency[a] * y.observations) / evaluation;
            unstable |= x.observations > 0 && y.observations > 0 && std::abs(x.seed_frequency[a] - y.seed_frequency[a]) >= .20;
        }
        result.unstable_classes += unstable;
        result.rows.push_back(std::move(row));
    }
    for (const double diff : drift) result.max_frequency_drift = std::max(result.max_frequency_drift, std::abs(diff));
    result.max_regret_batch = game.max_regret_batch();
    return result;
}
}

namespace riverbench::solver::impl {
namespace {
constexpr std::size_t seats = 6;
constexpr std::size_t classes = 169;
constexpr std::size_t actions_limit = 4;
constexpr auto untrained = std::numeric_limits<std::size_t>::max();
constexpr std::uint64_t deals_per_round = seats * 16'384;
constexpr std::array<unsigned, 2> seeds{41, 97};
using Payoffs = std::array<double, seats>;
using ActionValues = std::array<double, actions_limit>;
using Responses = std::unordered_map<std::size_t, ResponseDecision<actions_limit>>;

struct Node {
    unsigned seat = seats;
    unsigned live = 0;
    std::size_t offset = untrained;
    std::vector<Action> actions;
    std::array<std::size_t, actions_limit> children{};
};

unsigned hand_class(unsigned a, unsigned b) {
    const auto high = std::max(a, b) / 4;
    const auto low = std::min(a, b) / 4;
    return a % 4 == b % 4 ? high * 13 + low : low * 13 + high;
}

struct Deal {
    std::array<unsigned, seats> hands{};
    std::array<int, seats> ranks{};
};

class Draws {
public:
    explicit Draws(unsigned seed) : rng(seed) {}

    double unit() { return double(rng()) / 4294967296.; }

    std::uint64_t decision_seed() {
        const auto high = std::uint64_t(rng()) << 32;
        return high | rng();
    }

    Deal next() {
        std::array<unsigned, 52> deck;
        std::iota(deck.begin(), deck.end(), 0);
        for (unsigned i = 0; i < 2 * seats + 5; ++i)
            std::swap(deck[i], deck[i + bounded(52 - i)]);

        Mask board = 0;
        for (unsigned i = 2 * seats; i < 2 * seats + 5; ++i) board |= suit_bit(deck[i]);
        Deal deal;
        for (unsigned seat = 0; seat < seats; ++seat) {
            const auto a = deck[2 * seat], b = deck[2 * seat + 1];
            deal.hands[seat] = hand_class(a, b);
            deal.ranks[seat] = holdem_rank(board | suit_bit(a) | suit_bit(b));
        }
        return deal;
    }

private:
    std::mt19937 rng;

    unsigned bounded(unsigned bound) {
        // Rejection avoids modulo bias and keeps draws identical in native and WASM.
        const auto threshold = (std::uint32_t{0} - bound) % bound;
        std::uint32_t value;
        do { value = rng(); } while (value < threshold);
        return value % bound;
    }
};

class OpeningTree {
public:
    OpeningTree(const Problem& problem, const SolveOptions& options)
        : problem(problem), budget(options.budget), algorithm(options.algorithm) {
        History history;
        build(table(problem), history);
    }

    std::vector<Node> nodes;

    void clear_policy() {
        std::fill(regret.begin(), regret.end(), 0.f);
        std::fill(average.begin(), average.end(), 0.);
        std::fill(updates.begin(), updates.end(), mccfr::RegretStamp{});
    }

    void train(unsigned seat, const Deal& deal, Draws& draws, Draws& averaging, const mccfr::SampledRounds& round) {
        mccfr::AverageStrategyPath path(round.weight());
        for (std::size_t id = 0; nodes[id].seat < seats;) {
            auto& node = nodes[id];
            const auto count = node.actions.size();
            tick();
            if (count == 1) {
                id = node.children[0];
                continue;
            }
            const auto hand = deal.hands[node.seat];
            const auto current = policy(node, hand, false);
            const double contribution = path.weight(node.seat);
            if (contribution > 0) {
                const auto offset = information(node, hand);
                for (std::size_t a = 0; a < count; ++a) average[offset + a] += contribution * current[a];
            }
            id = node.children[path.step(node.seat, current.data(), count, averaging.unit())];
        }
        traverse(0, seat, deal, draws, round);
    }

    ActionValues root_policy(unsigned hand) const { return policy(nodes.front(), hand, true); }

    ActionValues evaluate_root(const Deal& deal, Draws& draws) {
        ActionValues values{};
        const auto& root = nodes.front();
        for (std::size_t i = 0; i < root.actions.size(); ++i) {
            auto index = root.children[i];
            while (nodes[index].seat < seats) {
                const auto& node = nodes[index];
                index = sample(node, policy(node, deal.hands[node.seat], true), draws.unit());
                tick();
            }
            values[i] = payoff(nodes[index], deal, root.seat);
        }
        return values;
    }

    ResponseValidation evaluate_responses(unsigned seed, std::uint64_t fitting, std::uint64_t validation) const {
        Responses responses;
        Draws fit(seed + 3000);
        for (std::uint64_t i = 0; i < fitting; ++i) {
            const auto deal = fit.next();
            fit_response(0, unsigned(i % seats), deal, fit.decision_seed(), responses);
        }

        // All candidate policies are fixed before these deals are drawn.
        ResponseValidation result;
        Draws holdout(seed + 4000);
        for (std::uint64_t i = 0; i < validation; ++i) {
            const auto deal = holdout.next();
            const auto draw = holdout.decision_seed();
            const auto& baseline = rollout(deal, draw, responses, seats);
            double gain = 0;
            for (unsigned seat = 0; seat < seats; ++seat) {
                const auto& deviating = rollout(deal, draw, responses, seat);
                if (&deviating != &baseline)
                    gain += payoff(deviating, deal, seat) - payoff(baseline, deal, seat);
            }
            result.observe(gain);
        }
        return result;
    }

private:
    const Problem& problem;
    const Budget& budget;
    const Algorithm algorithm;
    std::uint64_t work = 0;
    std::vector<std::array<std::uint32_t, classes>> policy_indices;
    std::vector<float> regret;
    std::vector<double> average;
    std::vector<mccfr::RegretStamp> updates;
    std::vector<Payoffs> payoffs;

    void tick() {
        if (budget.max_work && ++work > *budget.max_work)
            fail(ErrorCode::budget_exceeded, "sampled preflop work budget exceeded");
    }

    std::size_t build(const Table& state, History& history) {
        check_sampled_tree_budget(budget, nodes.size() + 1, history.size());
        const auto index = nodes.size();
        nodes.emplace_back();
        if (!state.s.actor) {
            unsigned live = 0;
            for (unsigned seat = 0; seat < seats; ++seat)
                if (!state.seats[seat].folded) live |= 1u << seat;
            const bool showdown = live & (live - 1);
            nodes[index].live = live;
            nodes[index].offset = payoffs.size();
            for (unsigned subset = 1; subset < (1u << seats); ++subset) {
                if (subset & ~live) continue;
                Ranks ranks(seats);
                for (unsigned seat = 0; seat < seats; ++seat) ranks[seat] = (subset >> seat) & 1;
                // With equal starting stacks all remaining seats have matched
                // the final wager. Every contested chip goes to one winner set.
                const auto values = settle(problem, state, ranks, showdown);
                Payoffs entry;
                std::copy(values.begin(), values.end(), entry.begin());
                payoffs.push_back(entry);
            }
            return index;
        }
        const auto seat = *state.s.actor;
        const auto menu = actions(problem, state, history);
        require(!menu.empty() && menu.size() <= actions_limit, "sampled preflop action count is unsupported");
        nodes[index].seat = unsigned(seat);
        nodes[index].actions = menu;
        for (std::size_t i = 0; i < menu.size(); ++i) {
            Table child = state;
            act(problem, child, menu[i]);
            history.emplace_back(PlayedAction{seat, menu[i]});
            nodes[index].children[i] = build(child, history);
            history.pop_back();
        }
        return index;
    }

    double payoff(const Node& node, const Deal& deal, unsigned seat) const {
        unsigned winners = 0, bit = 1;
        int best = -1;
        for (unsigned player = 0; player < seats; ++player) {
            if (!(node.live & (1u << player))) continue;
            const int rank = deal.ranks[player];
            if (rank > best) { best = rank; winners = 0; }
            if (rank == best) winners |= bit;
            bit <<= 1;
        }
        return payoffs[node.offset + winners - 1][seat];
    }

    ActionValues policy(const Node& node, unsigned hand, bool averaged) const {
        ActionValues result{};
        const auto count = node.actions.size();
        const auto entry = node.offset == untrained ? 0 : policy_indices[node.offset][hand];
        if (!entry) {
            std::fill_n(result.begin(), count, 1. / count);
            return result;
        }
        const auto offset = entry - 1;
        if (averaged) mccfr::regret_match(average.data() + offset, result.data(), count);
        else mccfr::regret_match(regret.data() + offset, result.data(), count);
        return result;
    }

    static std::size_t sample(const Node& node, const ActionValues& policy, double draw) {
        return node.children[mccfr::sample_action(policy.data(), node.actions.size(), draw)];
    }

    double fit_response(std::size_t index, unsigned seat, const Deal& deal, std::uint64_t draw,
                        Responses& responses) const {
        const auto& node = nodes[index];
        if (node.seat == seats) return payoff(node, deal, seat);
        const auto count = node.actions.size();
        if (count == 1) return fit_response(node.children[0], seat, deal, draw, responses);
        const auto hand = deal.hands[node.seat];
        const auto frozen = policy(node, hand, true);
        if (node.seat != seat)
            return fit_response(sample(node, frozen, response_draw(draw, index)), seat, deal, draw, responses);

        // The public path and acting seat's own hand class delimit the
        // response. Opponent cards and runouts only determine sample payoffs.
        auto& response = responses[index * classes + hand];
        const auto action = response.action(count);
        ActionValues values{};
        double baseline = 0;
        for (std::size_t a = 0; a < count; ++a) {
            values[a] = fit_response(node.children[a], seat, deal, draw, responses);
            baseline += frozen[a] * values[a];
        }
        response.observe(values, count, baseline);
        return action ? values[*action] : baseline;
    }

    const Node& rollout(const Deal& deal, std::uint64_t draw, const Responses& responses, unsigned seat) const {
        std::size_t index = 0;
        while (nodes[index].seat != seats) {
            const auto& node = nodes[index];
            const auto count = node.actions.size();
            if (count == 1) {
                index = node.children[0];
                continue;
            }
            const auto hand = deal.hands[node.seat];
            if (node.seat == seat) {
                const auto found = responses.find(index * classes + hand);
                if (found != responses.end()) {
                    if (const auto action = found->second.action(count)) {
                        index = node.children[*action];
                        continue;
                    }
                }
            }
            index = sample(node, policy(node, hand, true), response_draw(draw, index));
        }
        return nodes[index];
    }

    std::size_t information(Node& node, unsigned hand) {
        if (node.offset == untrained) {
            node.offset = policy_indices.size();
            policy_indices.emplace_back();
        }
        const auto count = node.actions.size();
        auto& entry = policy_indices[node.offset][hand];
        if (!entry) {
            const auto required = regret.size() + count;
            if (required > budget.max_policy_cells.value_or(12'000'000))
                fail(ErrorCode::budget_exceeded, "sampled preflop policy exceeds the memory budget");
            entry = std::uint32_t(regret.size() + 1);
            regret.resize(required);
            average.resize(required);
            if (algorithm == Algorithm::dcfr) updates.resize(required);
        }
        return entry - 1;
    }

    double traverse(std::size_t index, unsigned seat, const Deal& deal, Draws& draws, const mccfr::SampledRounds& round) {
        tick();
        auto& node = nodes[index];
        if (node.seat == seats) return payoff(node, deal, seat);
        const auto count = node.actions.size();
        if (count == 1) return traverse(node.children[0], seat, deal, draws, round);
        const auto hand = deal.hands[node.seat];
        const auto current = policy(node, hand, false);
        if (node.seat != seat)
            return traverse(sample(node, current, draws.unit()), seat, deal, draws, round);
        const auto offset = information(node, hand);
        ActionValues values{};
        const auto value = mccfr::external_action_values(current.data(), values.data(), count,
            [&](std::size_t a) { return traverse(node.children[a], seat, deal, draws, round); });
        mccfr::RegretStamp unused;
        round.add(regret.data() + offset, values.data(), count, value,
                  algorithm == Algorithm::dcfr ? updates[offset] : unused);
        return value;
    }
};

struct EvaluationRow {
    std::size_t count = 0;
    ActionValues values{};
};
}

// Six-player Hold'em opening with uniform ranges and a postflop checkdown.
static SampledSolveResult sample_opening_preflop(const Problem& problem, const SolveOptions& options, spot::Progress progress) {
    validate(problem);
    require(problem.variant == Variant::nlhe && problem.state.board.empty() && problem.state.actor &&
        problem.state.raises_this_street == 0 && problem.runout_deck.empty() && problem.seats.size() == seats &&
        std::holds_alternative<ChipEv>(problem.utility) && problem.locks.empty(), "unsupported sampled opening model");
    const auto stack = problem.seats.front().behind + problem.seats.front().committed;
    for (const auto& seat : problem.seats)
        require(!seat.folded && seat.range.empty() && seat.behind + seat.committed == stack &&
            !seat.last_acted_price && !seat.dead_committed && seat.committed == seat.street_committed,
            "sampled opening requires uniform ranges and equal starting stacks");
    for (std::size_t street = 1; street < problem.sizing.size(); ++street) {
        const auto& sizing = problem.sizing[street];
        require(sizing.bets.empty() && sizing.raises.empty() && !sizing.oop_bets && !sizing.ip_bets &&
            !sizing.oop_raises && !sizing.ip_raises, "sampled opening requires checkdown after preflop");
    }
    const auto& budget = options.budget;
    require(budget.iterations > 0 && budget.iterations <= 1200, "invalid sampled preflop round budget");
    OpeningTree tree(problem, options);
    const auto& root = tree.nodes.front();
    const auto training = budget.iterations * deals_per_round;
    const auto evaluations = training / 4;
    std::array<std::array<ActionValues, classes>, seeds.size()> policy{};
    std::array<std::array<EvaluationRow, classes>, seeds.size()> evaluated{};
    std::array<ResponseValidation, seeds.size()> responses{};

    for (std::size_t run = 0; run < seeds.size(); ++run) {
        tree.clear_policy();
        Draws train(seeds[run]);
        Draws holdout(seeds[run] + 1000);
        Draws averaging(seeds[run] + 2000);
        mccfr::SampledRounds clock(options.algorithm);
        for (std::uint64_t i = 0; i < training; ++i) {
            const auto deal = train.next();
            if (i % seats == 0) clock.next();
            tree.train(unsigned(i % seats), deal, train, averaging, clock);
            if (progress && i % deals_per_round == 0)
                progress(unsigned(5 + run * 47 + 38 * i / training));
        }
        for (unsigned hand = 0; hand < classes; ++hand) policy[run][hand] = tree.root_policy(hand);
        for (std::uint64_t i = 0; i < evaluations; ++i) {
            const auto deal = holdout.next();
            auto& row = evaluated[run][deal.hands[root.seat]];
            ++row.count;
            const auto values = tree.evaluate_root(deal, holdout);
            for (std::size_t a = 0; a < root.actions.size(); ++a) row.values[a] += values[a];
            if (progress && i % 4096 == 0)
                progress(unsigned(43 + run * 47 + 9 * i / evaluations));
        }
        // The optional diagnostic must leave the caller's solve work limit intact.
        if (!budget.max_work)
            responses[run] = tree.evaluate_responses(seeds[run], response_fit_deals(training),
                                                    response_validation_deals(training));
    }

    SampledSolveResult result(tree.nodes.size(), training, evaluations);
    result.nash_conv_estimate = combine_response_validation(responses, true);
    ActionValues drift{};
    std::array<unsigned, classes> combinations{};
    for (unsigned a = 0; a < 52; ++a)
        for (unsigned b = a + 1; b < 52; ++b) ++combinations[hand_class(a, b)];

    for (unsigned high = 0; high < 13; ++high) {
        for (unsigned low = 0; low < 13; ++low) {
            // One canonical combo labels the class. Reach uses its exact
            // preflop multiplicity, independent of evaluation sample counts.
            const unsigned a = high * 4, b = low * 4 + unsigned(high <= low);
            const auto hand = hand_class(a, b);
            StrategyRow row;
            row.decision = {root.seat, {}, {code(a), code(b)}};
            row.reach = row.counterfactual_reach = double(combinations[hand]) / 1326;
            bool unstable = false;
            for (std::size_t i = 0; i < root.actions.size(); ++i) {
                const auto p = policy[0][hand][i], q = policy[1][hand][i];
                const auto& x = evaluated[0][hand];
                const auto& y = evaluated[1][hand];
                std::optional<double> ev;
                if (x.count && y.count) {
                    const auto x_ev = x.values[i] / x.count, y_ev = y.values[i] / y.count;
                    ev = p + q > 0 ? (p * x_ev + q * y_ev) / (p + q) : (x_ev + y_ev) / 2;
                }
                row.actions.push_back({{root.actions[i], (p + q) / 2}, ev});
                drift[i] += *row.reach * (p - q);
                unstable |= std::abs(p - q) >= 0.20;
            }
            result.unstable_classes += unstable;
            result.rows.push_back(std::move(row));
        }
    }
    for (const auto value : drift) result.max_frequency_drift = std::max(result.max_frequency_drift, std::abs(value));
    return result;
}
}

namespace riverbench::spot {
Backend mccfr_backend(solver::SolveOptions options, bool opening) {
    return [options, opening](const solver::Problem& problem, Progress progress) {
        using namespace solver::impl;
        auto result = opening ? sample_opening_preflop(problem, options, progress)
                              : sample_spot(problem, options, progress);
        Policy policy;
        policy.rows = std::move(result.rows);
        policy.nodes = result.nodes;
        policy.iterations = result.completed_rounds ? result.completed_rounds : options.budget.iterations;
        policy.stop_reason = result.target_reached ? solver::StopReason::target_reached : solver::StopReason::iteration_limit;
        if (result.model_nash_conv && result.model_nash_conv->exhaustive)
            policy.nash_conv = result.model_nash_conv->value;
        result.opening = opening;
        result.update_rule = solver::algorithm_name(options.algorithm, "vanilla");
        policy.sampling.emplace(std::move(static_cast<SamplingEvidence&>(result)));
        return policy;
    };
}
}
