#include "study_sampler.hpp"
#include "sampled_response.hpp"
#include "sampled_strategy.hpp"
#include "internal.hpp"

#include <deque>
#include <new>
#include <random>

namespace riverbench::solver::impl {
namespace {
constexpr unsigned max_seats = 10;
constexpr unsigned max_actions = 8;
constexpr double response_confidence = .95;
using Policy = std::array<double, max_actions>;
using Weights = std::array<float, max_actions>;
using Payoffs = std::array<double, max_seats>;
using Hole = std::array<int, 5>;
using RankBySeat = std::array<int, max_seats>;

class Random {
public:
    explicit Random(unsigned seed) : generator(seed) {}

    double next() { return double(generator()) / 4294967296.; }

    std::uint64_t bits() {
        const std::uint64_t high = generator();
        return (high << 32) | generator();
    }

    std::array<std::size_t, max_seats> holding{};
    bool warm = false;

    unsigned index(unsigned n) {
        const std::uint32_t threshold = (std::uint32_t{0} - n) % n;
        std::uint32_t value;
        do { value = generator(); } while (value < threshold);
        return value % n;
    }

private:
    std::mt19937 generator;
};

struct Holding {
    Hole cards{};
    Mask used = 0;
    Mask suits = 0;
    double cumulative = 0;
};

struct Deal {
    std::array<Holding, max_seats> hands{};
    std::array<RankBySeat, 4> ranks{};
    std::array<RankBySeat, 7> extra_showdowns{};
    unsigned extra_count = 0;
    std::array<unsigned, 4> board_history{};
};
struct WeightedDeal {
    Deal deal;
    double weight;
};

int omaha_class(const Hole& hand, int count) {
    std::array<int, 13> faces{};
    std::array<int, 4> suits{};
    for (int i = 0; i < count; ++i) {
        ++faces[hand[i] / 4];
        ++suits[hand[i] % 4];
    }
    const auto pairs = std::count_if(suits.begin(), suits.end(), [](int n) { return n >= 2; });
    int high = -1, fourth = -13, distinct = 0;
    for (int r = 12; r >= 0; --r) if (faces[r]) {
        if (high < 0) high = r;
        if (++distinct == 4) { fourth = r; break; }
    }
    bool suited_ace = false;
    for (int i = 0; i < count; ++i) if (hand[i] / 4 == 12 && suits[hand[i] % 4] >= 2) suited_ace = true;
    const int group = faces[12] >= 2 ? 0 : faces[11] >= 2 ? 1 :
        high - fourth <= 5 ? (high >= 9 ? 2 : 3) : suited_ace ? 4 : 5;
    return group * 3 + std::min(2, int(pairs));
}

class Dealer {
public:
    explicit Dealer(const Problem& problem)
        : variant(problem.variant), hole(hole_count(variant)), n(problem.seats.size()),
          original_board(problem.state.board), blocked(mask(original_board)) {
        for (unsigned i = 0; i < n; ++i) {
            for (const auto& entry : problem.seats[i].range) {
                Holding holding;
                holding.used = mask(entry.cards);
                if (holding.used & blocked) continue;
                holding.suits = suit_bits(entry.cards);
                for (int j = 0; j < hole; ++j) holding.cards[j] = card(entry.cards[j]);
                std::sort(holding.cards.begin(), holding.cards.begin() + hole);
                auto& range = ranges[i];
                const double cumulative = range.empty() ? 0 : range.back().cumulative;
                holding.cumulative = cumulative + entry.weight;
                range.push_back(holding);
            }
            if (!problem.seats[i].range.empty() && ranges[i].empty())
                fail(ErrorCode::no_legal_deal, "sampled Study range is blocked by the public cards");
            if (!ranges[i].empty()) weighted.push_back(i);
            else if (!problem.seats[i].folded) uniform.push_back(i);
            if (!problem.seats[i].folded) alive.push_back(i);
        }
    }

    int policy_key(const Deal& deal, unsigned seat, unsigned current, unsigned start) const {
        const auto& cards = deal.hands[seat].cards;
        // Native ranks are encoded in base 14 by category and five kickers.
        const int rank_category = deal.ranks[current][seat] / 537824;
        if (variant != Variant::nlhe)
            return omaha_class(cards, hole) + 18 * rank_category;
        const auto a = cards[0], b = cards[1];
        const int hand_class = a % 4 == b % 4 ? (b / 4) * 13 + a / 4 : (a / 4) * 13 + b / 4;
        if (current == 0) return hand_class;
        // Keep concrete suits on the known board. Future-street information
        // sets use the hand class and observed made-hand category.
        return current == start ? a * 52 + b : hand_class + 169 * rank_category;
    }

    Cards card_names(const Holding& hand) const {
        Cards result;
        for (int j = 0; j < hole; ++j) result.push_back(code(hand.cards[j]));
        return result;
    }

    Deal draw(Random& random, unsigned final_strategy_street, bool average_checkdown = false) const {
        Deal dealt;
        Mask used = blocked;
        if (variant != Variant::nlhe && weighted.size() > 2) {
            // Conditional sweeps avoid the extremely low acceptance rate of a
            // six-seat independent Omaha draw. Each seed owns its own chain.
            if (random.warm) {
                for (const auto seat : weighted) used |= ranges[seat][random.holding[seat]].used;
            } else {
                bool ready = false;
                for (unsigned attempt = 0; attempt < 128 && !ready; ++attempt) {
                    used = blocked;
                    ready = true;
                    for (const auto seat : weighted) {
                        const auto index = compatible_index(ranges[seat], used, random);
                        if (!index) { ready = false; break; }
                        random.holding[seat] = *index;
                        used |= ranges[seat][*index].used;
                    }
                }
                if (!ready) fail(ErrorCode::no_legal_deal, "could not initialise compatible Study ranges");
            }
            const unsigned sweeps = random.warm ? 1 : 12;
            for (unsigned i = 0; i < sweeps; ++i) {
                for (const auto seat : weighted) {
                    const auto& range = ranges[seat];
                    used &= ~range[random.holding[seat]].used;
                    random.holding[seat] = *compatible_index(range, used, random);
                    used |= range[random.holding[seat]].used;
                }
            }
            random.warm = true;
            for (const auto seat : weighted) dealt.hands[seat] = ranges[seat][random.holding[seat]];
        } else {
            bool legal = false;
            for (unsigned attempt = 0; attempt < 2048 && !legal; ++attempt) {
                used = blocked;
                legal = true;
                for (const auto seat : weighted) {
                    const auto& range = ranges[seat];
                    const auto& hand = range[weighted_index(range, random)];
                    if (used & hand.used) { legal = false; break; }
                    dealt.hands[seat] = hand;
                    used |= hand.used;
                }
            }
            if (!legal) fail(ErrorCode::no_legal_deal, "could not sample compatible Study ranges");
        }

        const auto draw_card = [&] {
            unsigned name;
            do { name = random.index(52); } while (used & (Mask{1} << name));
            used |= Mask{1} << name;
            return int(name);
        };
        require(std::size_t(hole) * (uniform.size() + weighted.size()) + 5 <= 52, "not enough cards for Study runout");
        for (const auto seat : uniform) {
            auto& hand = dealt.hands[seat];
            for (int i = 0; i < hole; ++i) hand.cards[i] = draw_card();
            std::sort(hand.cards.begin(), hand.cards.begin() + hole);
            for (int i = 0; i < hole; ++i) {
                hand.suits |= suit_bit(hand.cards[i]);
                hand.used |= Mask{1} << hand.cards[i];
            }
        }

        const auto dealt_cards = used;
        Cards board = original_board;
        while (board.size() < 5) board.push_back(code(draw_card()));
        rank_board(dealt, board, final_strategy_street);
        // In a preflop checkdown tree every action sees the same hole cards
        // and no player acts on the runout. Integrate several legal boards
        // before updating regret for size-sensitive calls and shoves.
        if (average_checkdown) {
            for (auto& ranks : dealt.extra_showdowns) {
                used = dealt_cards;
                Mask public_suits = 0;
                for (unsigned i = 0; i < 5; ++i) public_suits |= suit_bit(draw_card());
                for (auto seat : alive) ranks[seat] = holdem_rank(public_suits | dealt.hands[seat].suits);
            }
            dealt.extra_count = dealt.extra_showdowns.size();
        }
        return dealt;
    }

    // Enumerate only when even the unblocked Cartesian product fits the budget.
    // Each compatible private tuple has the same number of ordered runouts.
    std::vector<WeightedDeal> enumerate(std::size_t limit, unsigned final_street) const {
        if (!uniform.empty()) return {};
        std::size_t count = 1;
        for (auto seat : weighted) {
            if (ranges[seat].size() > limit / count) return {};
            count *= ranges[seat].size();
        }
        unsigned available = 52 - unsigned(original_board.size()) - hole * weighted.size();
        for (auto k = original_board.size(); k < 5; ++k) {
            if (available > limit / count) return {};
            count *= available--;
        }
        std::vector<WeightedDeal> worlds;
        Deal deal;
        Cards board = original_board;
        auto boards = [&](auto&& self, Mask used, double weight) -> void {
            if (board.size() == 5) {
                rank_board(deal, board, final_street);
                worlds.push_back({deal, weight});
                return;
            }
            for (int c = 0; c < 52; ++c) if (!(used & (Mask{1} << c))) {
                board.push_back(code(c));
                self(self, used | (Mask{1} << c), weight);
                board.pop_back();
            }
        };
        auto hands = [&](auto&& self, std::size_t i, Mask used, double weight) -> void {
            if (i == weighted.size()) { boards(boards, used, weight); return; }
            const auto seat = weighted[i];
            double previous = 0;
            for (const auto& hand : ranges[seat]) {
                const double mass = (hand.cumulative - previous) / ranges[seat].back().cumulative;
                previous = hand.cumulative;
                if (mass <= 0 || (hand.used & used)) continue;
                deal.hands[seat] = hand;
                self(self, i + 1, used | hand.used, weight * mass);
            }
        };
        hands(hands, 0, blocked, 1.);
        double total = 0;
        for (const auto& w : worlds) total += w.weight;
        require(total > 0 && std::isfinite(total), "no compatible validation deals");
        for (auto& w : worlds) w.weight /= total;
        return worlds;
    }

private:
    void rank_board(Deal& dealt, const Cards& board, unsigned final_strategy_street) const {
        const auto start = std::max(1, street(original_board.size()));
        for (unsigned stage = unsigned(start); stage <= 3; ++stage) {
            if (stage + 2 > original_board.size())
                dealt.board_history[stage] = dealt.board_history[stage - 1] * 53 + card(board[stage + 1]) + 1;
            if (stage > final_strategy_street && stage != 3) continue;
            const Cards prefix(board.begin(), board.begin() + stage + 2);
            const auto board_mask = suit_bits(prefix);
            for (const auto seat : alive) {
                const auto& hand = dealt.hands[seat];
                dealt.ranks[stage][seat] = variant == Variant::nlhe
                    ? holdem_rank(board_mask | hand.suits)
                    : rank(variant, prefix, card_names(hand));
            }
        }
    }

    static std::size_t weighted_index(const std::vector<Holding>& range, Random& random) {
        const auto pick = random.next() * range.back().cumulative;
        return std::upper_bound(range.begin(), range.end(), pick,
            [](double weight, const Holding& entry) { return weight < entry.cumulative; }) - range.begin();
    }
    static std::optional<std::size_t> compatible_index(const std::vector<Holding>& range, Mask used, Random& random) {
        for (unsigned attempt = 0; attempt < 32; ++attempt) {
            const auto i = weighted_index(range, random);
            if (!(range[i].used & used)) return i;
        }
        double mass = 0;
        for (std::size_t i = 0; i < range.size(); ++i) if (!(range[i].used & used))
            mass += range[i].cumulative - (i ? range[i-1].cumulative : 0);
        if (!(mass > 0)) return {};
        double draw = random.next() * mass;
        std::optional<std::size_t> last;
        for (std::size_t i = 0; i < range.size(); ++i) if (!(range[i].used & used)) {
            last = i;
            if ((draw -= range[i].cumulative - (i ? range[i-1].cumulative : 0)) < 0) return i;
        }
        return last;
    }
    Variant variant;
    int hole;
    unsigned n;
    Cards original_board;
    Mask blocked;
    std::array<std::vector<Holding>, max_seats> ranges;
    std::vector<unsigned> weighted, uniform, alive;
};

struct Info {
    Weights regret{};
    Policy average{};
    unsigned updates = 0;
    unsigned pending_index = 0;
};

struct TrainingState {
    std::unordered_map<std::uint64_t, Info> infos;
    std::deque<Weights> pending;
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
        if (work_left == 0) fail(ErrorCode::budget_exceeded, "sampled Study response exceeds the work budget");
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
    Game(const Problem& problem, const SolveOptions& options, bool batch_preflop_cfr_plus)
        : problem(problem), options(options), n(problem.seats.size()),
          start(unsigned(street(problem.state.board.size()))),
          batch_preflop_cfr_plus(batch_preflop_cfr_plus), dealer(problem) {
        for (unsigned i = start + 1; i <= 3; ++i) {
            if (problem.sizing[i].bets.empty() || problem.sizing[i].max_raises == 0) break;
            final_street = i;
        }
        final_street = std::max(final_street, start);
        batch_postflop_cfr_plus = start > 0 && problem.variant == Variant::nlhe &&
            options.algorithm == Algorithm::cfr_plus &&
            std::count_if(problem.seats.begin(), problem.seats.end(),
                [](const auto& seat) { return !seat.folded && seat.behind > 0; }) == 2;
        add_node(table(problem), {}, 0);
        const auto& root = nodes.front();
        for (const auto& lock : problem.locks) {
            require(lock.seat == root.actor && lock.history.empty() && lock.hand &&
                start > 0, "invalid sampled Study root lock");
            require(lock.actions.size() == root.menu.size(), "sampled Study lock must cover all legal actions");
            const int x = card(lock.hand->at(0)), y = card(lock.hand->at(1));
            Hole hole{};
            for (std::size_t i = 0; i < lock.hand->size(); ++i) hole[i] = card(lock.hand->at(i));
            const auto key = problem.variant == Variant::nlhe ? std::min(x, y) * 52 + std::max(x, y)
                : omaha_class(hole, hole_count(problem.variant));
            Policy values{};
            for (std::size_t i = 0; i < root.menu.size(); ++i) {
                require(same(lock.actions[i].action, root.menu[i]) && lock.actions[i].probability >= 0,
                        "sampled Study lock action or weight is invalid");
                values[i] = lock.actions[i].probability;
            }
            const auto total = std::accumulate(values.begin(), values.end(), 0.);
            require(total > 0 && std::isfinite(total), "sampled Study lock has no positive policy");
            for (auto& value : values) value /= total;
            require(locked.emplace(key, values).second, "duplicate sampled Study lock");
        }
    }

    std::deque<Node> nodes;
    unsigned final_street = 0;

    const TrainingState* peer = nullptr;

    void swap_training(TrainingState& other) {
        infos.swap(other.infos);
        pending_regrets.swap(other.pending);
    }

    bool prepare_validation_tree() {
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
        for (const auto& entry : tree) if (!entry.terminal) {
            const auto stage = entry.node->street;
            const unsigned keys = problem.variant != Variant::nlhe ? 18 * 9
                : stage == 0 ? 169 : stage == start ? 1326 : 169 * 9;
            cells += 2 * max_actions * keys;
        }
        if (cells > options.budget.max_policy_cells.value_or(8'000'000)) return false;
        for (std::size_t id = 0; id < nodes.size(); ++id)
            for (unsigned a = 0; a < nodes[id].children.size(); ++a) child(id, a);
        return true;
    }

    ModelNashConv measure(const std::vector<unsigned>& players, unsigned seed, unsigned max_checks) {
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

    void reset_policy() {
        infos.clear();
        pending_regrets.clear();
    }

    void sample_train(unsigned seat, Random& random, Random& averaging, double weight) {
        const bool preflop_response = final_street == 0 && problem.variant == Variant::nlhe &&
            problem.state.raises_this_street > 0;
        const auto deal = dealer.draw(random, final_street, preflop_response);
        accumulate_average(deal, averaging, weight);
        train(0, seat, deal, random);
    }

    void sample_evaluate(Random& random, std::map<int, Evaluation>& output) {
        const auto deal = dealer.draw(random, final_street);
        const auto& root = nodes.front();
        const auto hand_id = dealer.policy_key(deal, root.actor, root.street, start);
        auto& row = output[hand_id];
        if (row.observations++ == 0) row.example = dealer.card_names(deal.hands[root.actor]);
        row.frequency = policy(0, hand_id, true);
        row.seed_frequency = seed_policy(infos, 0, hand_id, root.menu.size(), true);
        int best = -1;
        unsigned tied = 0;
        for (unsigned s = 0; s < n; ++s) if (!problem.seats[s].folded) {
            const int rank = deal.ranks[3][s];
            if (rank > best) { best = rank; tied = 0; }
            if (rank == best) ++tied;
        }
        if (deal.ranks[3][root.actor] == best) row.equity += 1. / tied;
        for (unsigned a = 0; a < root.children.size(); ++a) {
            auto i = child(0, a);
            while (nodes[i].actor != max_seats) {
                const auto& node = nodes[i];
                const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
                i = child(i, choose(node, policy(i, hand, true), random.next()));
            }
            row.values[a] += payoff(nodes[i], deal, root.actor);
        }
    }

    std::optional<ResponseValidation> estimate_response(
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

    std::optional<double> response_upper_bound(const std::vector<unsigned>& players,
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
    bool batch_postflop_cfr_plus = false;
    const bool batch_preflop_cfr_plus;
    Dealer dealer;
    std::vector<Terminal> terminals;
    std::unordered_map<std::uint64_t, Info> infos;
    std::deque<Weights> pending_regrets;
    std::unordered_map<int, Policy> locked;

    const Policy* root_lock(std::size_t id, int hand) const {
        if (id != 0) return nullptr;
        const auto lock = locked.find(problem.variant == Variant::nlhe ? hand : hand % 18);
        return lock == locked.end() ? nullptr : &lock->second;
    }
    std::uint64_t work = 0;

    static constexpr auto unvisited = std::numeric_limits<std::size_t>::max();

    std::size_t add_node(Table board, History path, unsigned depth, ResponseSearch* search = nullptr) {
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
        if (id >= options.budget.max_nodes.value_or(175'000) ||
            depth > options.budget.max_depth.value_or(128))
            fail(ErrorCode::budget_exceeded, "Study betting tree exceeds the node or depth budget");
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
        require(!legal.empty() && legal.size() <= max_actions, "unsupported Study action menu");
        node.actor = unsigned(seat);
        node.menu = legal;
        node.children.assign(legal.size(), unvisited);
        node.unexpanded = std::move(board);
        if (stage == 0) node.preflop_path = std::move(path);
        return id;
    }

    std::size_t expand(const Node& node, unsigned action_index, ResponseSearch* search) {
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

    Mask payoff_key(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const {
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

    Payoffs settle_terminal(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const {
        const Ranks actual(ranks.begin(), ranks.begin() + n);
        const bool showdown = (node.live_mask & (node.live_mask - 1)) != 0;
        const auto result = settle(problem, terminal.table, actual, showdown);
        Payoffs values{};
        std::copy_n(result.begin(), n, values.begin());
        return values;
    }

    double payoff(const Node& node, const Deal& deal, unsigned seat) {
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

    static std::uint64_t info_key(std::size_t node, int hand) {
        return (std::uint64_t(node) << 32) | std::uint32_t(hand);
    }

    Policy seed_policy(const std::unordered_map<std::uint64_t, Info>& state, std::size_t id,
                       int hand, std::size_t count, bool average) const {
        if (const auto* lock = root_lock(id, hand)) return *lock;
        const auto found = state.find(info_key(id, hand));
        Policy result{};
        if (found == state.end()) {
            std::fill_n(result.begin(), count, 1. / count);
            return result;
        }
        double sum = 0;
        for (unsigned a = 0; a < count; ++a)
            sum += result[a] = std::max(0., average ? found->second.average[a] : found->second.regret[a]);
        for (unsigned a = 0; a < count; ++a) result[a] = sum > 0 ? result[a] / sum : 1. / count;
        return result;
    }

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
            probabilities.push_back(policy(id, key, true));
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

    static unsigned choose(const Node& node, const Policy& policy, double draw) {
        for (unsigned a = 0; a + 1 < node.children.size(); ++a)
            if ((draw -= policy[a]) < 0) return a;
        return unsigned(node.children.size() - 1);
    }

    const Node& response_node(std::size_t id, const ResponseSearch& search) const {
        return id < nodes.size() ? nodes[id] : search.nodes[id - nodes.size()];
    }

    std::size_t response_child(std::size_t id, unsigned action, ResponseSearch& search) {
        if (id >= nodes.size()) return child(search.nodes[id - nodes.size()], action, &search);
        const auto& node = nodes[id];
        if (node.children[action] != unvisited) return node.children[action];
        // Unexpanded branches use temporary nodes; the original training tree is frozen.
        auto [edge, inserted] = search.edges.try_emplace(info_key(id, int(action)), unvisited);
        if (inserted) edge->second = expand(node, action, &search);
        return edge->second;
    }

    const Terminal& response_terminal(const Node& node, const ResponseSearch& search) const {
        return node.terminal < terminals.size()
            ? terminals[node.terminal] : search.terminals[node.terminal - terminals.size()];
    }

    Payoffs response_payoffs(std::size_t id, const Deal& deal, const ResponseSearch& search) const {
        const auto& node = response_node(id, search);
        const auto& terminal = response_terminal(node, search);
        const auto known = terminal.cache.find(payoff_key(node, terminal, deal.ranks[3]));
        return known == terminal.cache.end() ? settle_terminal(node, terminal, deal.ranks[3]) : known->second;
    }

    bool build_response_bound_tree(std::size_t id, ResponseSearch& search,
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

    ResponseBoundValues accumulate_response_deal(std::size_t id, const Deal& deal,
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

    double evaluate_response_bound(const std::vector<unsigned>& players, std::uint64_t deals,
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

    double fit_response(std::size_t id, unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search) {
        search.step();
        const auto& node = response_node(id, search);
        if (node.actor == max_seats) return response_payoffs(id, deal, search)[seat];
        const auto count = node.children.size();
        if (count == 1) return fit_response(response_child(id, 0, search), seat, deal, draw, search);
        const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
        const auto frozen = policy(id, hand, count, true);
        if (node.actor != seat || root_lock(id, hand)) {
            const auto action = choose(node, frozen, response_draw(draw, id));
            return fit_response(response_child(id, action, search), seat, deal, draw, search);
        }

        auto& decision = search.decisions[info_key(id, hand)];
        if (search.decisions.size() > search.max_decisions)
            fail(ErrorCode::budget_exceeded, "sampled Study response exceeds the policy memory budget");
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

    std::size_t response_rollout(unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search) {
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
                action = deviation ? unsigned(*deviation) : choose(node, policy(id, hand, count, true), response_draw(draw, id));
            }
            id = response_child(id, action, search);
        }
    }

    Info& information(std::size_t id, int hand) {
        auto& info = infos[info_key(id, hand)];
        if (infos.size() * max_actions > options.budget.max_policy_cells.value_or(8'000'000))
            fail(ErrorCode::budget_exceeded, "sampled Study exceeds the policy memory budget");
        return info;
    }

    void accumulate_average(const Deal& deal, Random& random, double weight) {
        AverageStrategyPath<max_seats> path(weight);
        for (std::size_t id = 0; nodes[id].actor != max_seats;) {
            const auto& node = nodes[id];
            const auto count = node.menu.size();
            if (count == 1) {
                id = child(id, 0);
                continue;
            }
            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
            const auto current = policy(id, hand, false);
            const double contribution = path.weight(node.actor);
            if (contribution > 0 && !root_lock(id, hand)) {
                auto& average = information(id, hand).average;
                for (unsigned a = 0; a < count; ++a) average[a] += contribution * current[a];
            }
            id = child(id, unsigned(path.step(node.actor, current, count, random.next())));
        }
    }

    void update_regrets(Info& info, const Node& node, const Policy& values, double expected) {
        const auto visits = ++info.updates;
        const auto count = node.children.size();
        const bool batch_preflop = batch_preflop_cfr_plus && node.street == 0;
        if ((!batch_preflop && !batch_postflop_cfr_plus) || visits <= 2) {
            for (unsigned a = 0; a < count; ++a)
                info.regret[a] = updated_sampled_regret(options.algorithm, info.regret[a], values[a] - expected, visits);
            return;
        }

        // Keep the current policy fixed while signed deltas in a batch offset
        // each other. Frequent early updates help sparsely visited decisions.
        if (info.pending_index == 0) {
            pending_regrets.emplace_back();
            info.pending_index = static_cast<unsigned>(pending_regrets.size());
        }
        auto& pending = pending_regrets[info.pending_index - 1];
        for (unsigned a = 0; a < count; ++a) pending[a] += float(values[a] - expected);

        const unsigned batch_size = batch_postflop_cfr_plus ? 32 : 64;
        const bool early_batch = visits < batch_size && (visits & (visits - 1)) == 0;
        if (early_batch || visits % batch_size == 0) {
            for (unsigned a = 0; a < count; ++a) {
                info.regret[a] = updated_sampled_regret(options.algorithm, info.regret[a], pending[a], visits);
                pending[a] = 0;
            }
        }
    }

    double train(std::size_t id, unsigned seat, const Deal& deal, Random& random) {
        if (options.budget.max_work && ++work > *options.budget.max_work)
            fail(ErrorCode::budget_exceeded, "sampled Study training exceeds the work budget");
        const auto& node = nodes[id];
        if (node.actor == max_seats) return payoff(node, deal, seat);
        if (node.children.size() == 1) return train(child(id, 0), seat, deal, random);
        const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
        if (const auto* lock = root_lock(id, hand))
            return train(child(id, choose(node, *lock, random.next())), seat, deal, random);
        const auto current = policy(id, hand, false);
        const auto count = node.children.size();
        if (seat != node.actor) return train(child(id, choose(node, current, random.next())), seat, deal, random);

        auto& info = information(id, hand);
        Policy values{};
        double expected = 0;
        for (unsigned a = 0; a < count; ++a) {
            values[a] = train(child(id, a), seat, deal, random);
            expected += current[a] * values[a];
        }
        update_regrets(info, node, values, expected);
        return expected;
    }
};
}

SampledPreflopResult sample_study(const Problem& problem, const SolveOptions& options, FullTreeProgress progress) {
    validate(problem);
    require(problem.state.actor && problem.runout_deck.empty(),
            "sampled Study requires a decision and a standard deck");
    require(options.budget.iterations > 0 && options.budget.iterations <= 1200, "invalid Study round budget");
    const auto variant = problem.variant;
    const std::uint64_t batch = variant == Variant::nlhe ? 4096 : 512;
    const auto training = options.budget.iterations * batch;
    std::vector<unsigned> players;
    for (unsigned s = 0; s < problem.seats.size(); ++s)
        if (!problem.seats[s].folded && problem.seats[s].behind > 0) players.push_back(s);
    const bool batch_preflop_cfr_plus = variant == Variant::nlhe && problem.state.board.empty() &&
        options.algorithm == Algorithm::cfr_plus && players.size() >= 3;
    Game game(problem, options, batch_preflop_cfr_plus);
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
        std::size_t next_check = 4;
        const unsigned max_checks = 2 + unsigned(std::ceil(std::log2(double(rounds))));
        for (std::size_t r = 1; r <= rounds; ++r) {
            for (unsigned run = 0; run < 2; ++run) {
                for (std::uint64_t i = (r - 1) * batch; i < r * batch; ++i)
                    game.sample_train(players[i % players.size()], train[run], averaging[run],
                        sampled_average_weight(options.algorithm, double(i + 1) / training));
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
            for (std::uint64_t i = 0; i < training; ++i) {
                const auto weight = sampled_average_weight(options.algorithm, double(i + 1) / training);
                game.sample_train(players[i % players.size()], train, averaging, weight);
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

    SampledPreflopResult result{{}, game.nodes.size(), trained_deals, evaluation, 0, 0};
    result.model_nash_conv = metric;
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
    return result;
}
}
