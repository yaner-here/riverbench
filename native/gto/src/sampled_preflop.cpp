#include "sampled_preflop.hpp"
#include "sampled_response.hpp"
#include "sampled_strategy.hpp"
#include "internal.hpp"

#include <random>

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
        std::fill(updates.begin(), updates.end(), 0u);
    }

    void train(unsigned seat, const Deal& deal, Draws& draws, Draws& averaging, double weight) {
        AverageStrategyPath<seats> path(weight);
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
            id = node.children[path.step(node.seat, current, count, averaging.unit())];
        }
        traverse(0, seat, deal, draws);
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
    std::vector<unsigned> updates;
    std::vector<Payoffs> payoffs;

    void tick() {
        if (budget.max_work && ++work > *budget.max_work)
            fail(ErrorCode::budget_exceeded, "sampled preflop work budget exceeded");
    }

    std::size_t build(const Table& state, History& history) {
        if (nodes.size() >= budget.max_nodes.value_or(175'000) || history.size() > budget.max_depth.value_or(128))
            fail(ErrorCode::budget_exceeded, "sampled preflop tree exceeds the node or depth budget");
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
        double total = 0;
        for (std::size_t i = 0; i < count; ++i)
            total += result[i] = std::max(0., averaged ? average[offset + i] : regret[offset + i]);
        for (std::size_t i = 0; i < count; ++i)
            result[i] = total > 0 ? result[i] / total : 1. / count;
        return result;
    }

    static std::size_t sample(const Node& node, const ActionValues& policy, double draw) {
        for (std::size_t i = 0; i + 1 < node.actions.size(); ++i)
            if ((draw -= policy[i]) < 0) return node.children[i];
        return node.children[node.actions.size() - 1];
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

    double traverse(std::size_t index, unsigned seat, const Deal& deal, Draws& draws) {
        tick();
        auto& node = nodes[index];
        if (node.seat == seats) return payoff(node, deal, seat);
        const auto count = node.actions.size();
        if (count == 1) return traverse(node.children[0], seat, deal, draws);
        const auto hand = deal.hands[node.seat];
        const auto current = policy(node, hand, false);
        if (node.seat != seat)
            return traverse(sample(node, current, draws.unit()), seat, deal, draws);
        const auto offset = information(node, hand);
        ActionValues values{};
        double value = 0;
        for (std::size_t i = 0; i < count; ++i) {
            values[i] = traverse(node.children[i], seat, deal, draws);
            value += current[i] * values[i];
        }
        const auto visits = algorithm == Algorithm::dcfr ? ++updates[offset] : 0;
        for (std::size_t i = 0; i < count; ++i)
            regret[offset + i] = updated_sampled_regret(algorithm, regret[offset + i], values[i] - value, visits);
        return value;
    }
};

struct EvaluationRow {
    std::size_t count = 0;
    ActionValues values{};
};
}

SampledPreflopResult sample_opening_preflop(const Problem& problem, const SolveOptions& options, FullTreeProgress progress) {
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
        for (std::uint64_t i = 0; i < training; ++i) {
            const auto deal = train.next();
            const auto weight = sampled_average_weight(options.algorithm, double(i + 1) / double(training));
            tree.train(unsigned(i % seats), deal, train, averaging, weight);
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

    SampledPreflopResult result{
        {}, tree.nodes.size(), training, evaluations, 0, 0, 0, combine_response_validation(responses, true)
    };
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
