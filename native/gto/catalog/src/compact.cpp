#include <gto/compact.hpp>

#include "tree.hpp"

#include <algorithm>
#include <array>
#include <cmath>
#include <condition_variable>
#include <exception>
#include <functional>
#include <limits>
#include <map>
#include <mutex>
#include <numeric>
#include <optional>
#include <stdexcept>
#include <thread>
#include <type_traits>
#include <unordered_map>
#include <utility>

namespace gto::poker {
    namespace {

        // Apply to the signed sum of old regret and all counterfactual increments
        // for one round. The factors are computed once, outside the action loops.
        struct Round {
            double positive = 1;
            double negative = 1;
            double average_weight = 1;

            template<class Value> Value finish(Value regret) const {
                if(regret < 0 && negative == 0) return Value{0};
                return static_cast<Value>(regret * (regret >= 0 ? positive : negative));
            }
        };

        Round round_for(Algorithm algorithm, double t) {
            switch(algorithm) {
            case Algorithm::cfr: return {};
            case Algorithm::cfr_plus: return {1, 0, t};
            case Algorithm::dcfr: {
                const double power = t * std::sqrt(t);
                return {power / (power + 1), .5, t * t};
            }
            }
            throw std::invalid_argument("unknown CFR regret update rule");
        }

        // Float storage still accumulates in double, while exact-regret backends
        // retain long-double precision. Input and output may be the same row.
        template<class Input, class Output> void regret_match(const Input *weights, Output *policy, std::size_t count) {
            using Sum = std::common_type_t<Input, double>;
            Sum total = 0;
            for(std::size_t a = 0; a < count; ++a) total += std::max(Input{0}, weights[a]);
            for(std::size_t a = 0; a < count; ++a) policy[a] = static_cast<Output>(total > 0 ? std::max(Input{0}, weights[a]) / total : 1. / count);
        }

        using detail::CompactChanceKind;
        using detail::fixed_board_key;
        using detail::pair_runout_key;
        using detail::RiverHand;
        using detail::RiverTree;
        using detail::RunoutKey;
        using Values = std::vector<long double>;
        using Masses = std::array<long double, 3>;
        constexpr double probability_tolerance = 1e-9;

        struct RangeIndex {
            const std::vector<RiverHand> &cards;
            bool is_nlhe = true;
            std::vector<std::size_t> by_rank;
            std::vector<std::uint64_t> sorted_masks;
            std::vector<std::uint32_t> sorted_ranks;
            std::array<std::vector<std::size_t>, 52> by_card;
            std::map<std::array<Card, 2>, std::size_t> by_hand;
            const std::vector<std::uint32_t> *runout_ranks;

            explicit RangeIndex(const std::vector<RiverHand> &hands, const std::vector<std::uint32_t> *ranks = nullptr, Card blocked_a = 52, Card blocked_b = 52): cards(hands), is_nlhe(hands.empty() || hands[0].card_count == 2), runout_ranks(ranks) {
                const std::uint64_t blocked_mask = (blocked_a < 52 ? (std::uint64_t{1} << blocked_a) : 0ULL) | (blocked_b < 52 ? (std::uint64_t{1} << blocked_b) : 0ULL);
                for(std::size_t h = 0; h < cards.size(); ++h) {
                    if((cards[h].mask & blocked_mask) == 0) { by_rank.push_back(h); }
                }
                std::stable_sort(by_rank.begin(), by_rank.end(), [&](std::size_t a, std::size_t b) { return rank(a) < rank(b); });
                sorted_masks.reserve(by_rank.size());
                sorted_ranks.reserve(by_rank.size());
                for(const auto i: by_rank) {
                    const auto &hand = cards[i];
                    sorted_masks.push_back(hand.mask);
                    sorted_ranks.push_back(rank(i));
                    if(is_nlhe) {
                        const std::array<Card, 2> pair{hand.cards[0], hand.cards[1]};
                        by_card[pair[0]].push_back(i);
                        by_card[pair[1]].push_back(i);
                        by_hand.emplace(pair, i);
                    }
                }
            }

            std::uint32_t rank(std::size_t hand) const { return runout_ranks ? (*runout_ranks)[hand] : cards[hand].rank; }

            std::size_t compatible_count(const RiverHand &hand) const {
                if(is_nlhe && hand.card_count == 2) {
                    const std::array<Card, 2> pair{hand.cards[0], hand.cards[1]};
                    return by_rank.size() - (by_card[pair[0]].size() + by_card[pair[1]].size() - by_hand.count(pair));
                }
                std::size_t cnt = 0;
                const auto mask = hand.mask;
                for(const auto m: sorted_masks) {
                    if((m & mask) == 0) ++cnt;
                }
                return cnt;
            }

            static bool disjoint(const RiverHand &a, const RiverHand &b) { return (a.mask & b.mask) == 0; }
        };

        // Keep each accumulated mass as a rounded value plus its residual. An
        // upward-rounded bound covers any part that could not fit in those two terms.
        // Subtracting prefixes or blocker masses can then recover small legal weights
        // even if the rounded leading terms cancel completely.
        class MassSum {
          public:
            void add(long double term) {
                if(term == 0) return;
                const auto [leading, carry] = two_sum(leading_, term);
                const auto [trailing, remainder] = two_sum(trailing_, carry);
                const auto [sum, residual] = two_sum(leading, trailing);
                leading_ = sum;
                trailing_ = residual;
                add_bound(std::abs(remainder));
            }

            void subtract(const MassSum &other) {
                add(-other.leading_);
                add(-other.trailing_);
                add_bound(other.bound_);
            }

            std::optional<long double> rounded_nonnegative() const {
                if(bound_ == 0 && leading_ >= 0) return leading_;
                const auto lo = leading_ + std::nextafter(trailing_ - bound_, -infinity);
                const auto hi = leading_ + std::nextafter(trailing_ + bound_, infinity);
                if(lo == hi && lo >= 0) return lo;
                return std::nullopt;
            }

            long double estimate() const { return leading_; }

          private:
            static constexpr auto infinity = std::numeric_limits<long double>::infinity();

            // TwoSum returns the rounded sum and the exact rounding residual.
            static std::pair<long double, long double> two_sum(long double a, long double b) {
                const auto sum = a + b;
                const auto b_part = sum - a;
                return {sum, (a - (sum - b_part)) + (b - b_part)};
            }

            void add_bound(long double error) {
                if(error == 0) return;
                bound_ = bound_ == 0 ? error : std::nextafter(bound_ + error, infinity);
            }

            long double leading_ = 0;
            long double trailing_ = 0;
            long double bound_ = 0;
        };

        class OpponentMass {
          public:
            OpponentMass(const RangeIndex &index, const Values &weights): index_(index), weights_(weights) {
                if(index_.is_nlhe) {
                    all_ = prefix(index.by_rank);
                    for(std::size_t card = 0; card < cards_.size(); ++card) cards_[card] = prefix(index.by_card[card]);
                } else {
                    sorted_weights_.reserve(index.by_rank.size());
                    for(const auto h: index.by_rank) sorted_weights_.push_back(weights[h]);
                }
            }

            template<class Work> Masses outcomes(const RiverHand &hand, std::uint32_t rank, Work &&charge_scan) const {
                if(!index_.is_nlhe) {
                    charge_scan(index_.by_rank.size() / 8 + 1);
                    return exact_scan_outcomes(hand, rank);
                }

                const std::array<Card, 2> pair{hand.cards[0], hand.cards[1]};
                auto total = split(index_.by_rank, all_, rank);
                const auto left = split(index_.by_card[pair[0]], cards_[pair[0]], rank);
                const auto right = split(index_.by_card[pair[1]], cards_[pair[1]], rank);
                const auto same = index_.by_hand.find(pair);
                Masses result{};
                for(std::size_t group = 0; group < result.size(); ++group) {
                    auto &mass = total[group];
                    mass.subtract(left[group]);
                    mass.subtract(right[group]);
                    if(group == 1 && same != index_.by_hand.end()) mass.add(weights_[same->second]);
                    const auto rounded = mass.rounded_nonnegative();
                    if(!rounded) {
                        charge_scan(index_.by_rank.size());
                        return scan_compatible(hand, rank);
                    }
                    result[group] = *rounded;
                }
                return result;
            }

          private:
            using Prefix = std::vector<MassSum>;

            Masses scan_compatible(const RiverHand &hand, std::uint32_t rank) const {
                std::array<MassSum, 3> sums;
                for(const auto h: index_.by_rank) {
                    if(!RangeIndex::disjoint(hand, index_.cards[h])) continue;
                    const auto value = index_.rank(h);
                    const auto group = value < rank ? 0 : value == rank ? 1 : 2;
                    sums[group].add(weights_[h]);
                }
                return {sums[0].estimate(), sums[1].estimate(), sums[2].estimate()};
            }

            Masses exact_scan_outcomes(const RiverHand &hand, std::uint32_t rank) const {
                const auto &sr = index_.sorted_ranks;
                const auto &sm = index_.sorted_masks;
                const auto lo_it = std::lower_bound(sr.begin(), sr.end(), rank);
                const auto hi_it = std::upper_bound(lo_it, sr.end(), rank);
                const auto lo = static_cast<std::size_t>(lo_it - sr.begin());
                const auto hi = static_cast<std::size_t>(hi_it - sr.begin());
                const auto n = sr.size();
                Masses out{};
                for(std::size_t k = 0; k < lo; ++k) {
                    if((hand.mask & sm[k]) == 0) out[0] += sorted_weights_[k];
                }
                for(std::size_t k = lo; k < hi; ++k) {
                    if((hand.mask & sm[k]) == 0) out[1] += sorted_weights_[k];
                }
                for(std::size_t k = hi; k < n; ++k) {
                    if((hand.mask & sm[k]) == 0) out[2] += sorted_weights_[k];
                }
                return out;
            }

            Prefix prefix(const std::vector<std::size_t> &order) const {
                Prefix sum(order.size() + 1);
                for(std::size_t i = 0; i < order.size(); ++i) {
                    sum[i + 1] = sum[i];
                    sum[i + 1].add(weights_[order[i]]);
                }
                return sum;
            }

            std::array<MassSum, 3> split(const std::vector<std::size_t> &order, const Prefix &prefix, std::uint32_t rank) const {
                const auto begin = std::lower_bound(order.begin(), order.end(), rank, [&](std::size_t h, std::uint32_t value) { return index_.rank(h) < value; });
                const auto end = std::upper_bound(begin, order.end(), rank, [&](std::uint32_t value, std::size_t h) { return value < index_.rank(h); });
                const auto lo = static_cast<std::size_t>(begin - order.begin());
                const auto hi = static_cast<std::size_t>(end - order.begin());
                const auto interval = [&](std::size_t from, std::size_t to) {
                    if(from == to) return MassSum{};
                    auto mass = prefix[to];
                    mass.subtract(prefix[from]);
                    return mass;
                };
                return {prefix[lo], interval(lo, hi), interval(hi, order.size())};
            }

            const RangeIndex &index_;
            const Values &weights_;
            Prefix all_;
            std::array<Prefix, 52> cards_;
            Values sorted_weights_;
        };

        struct BoardRunout {
            std::array<RangeIndex, 2> ranges;
            std::array<std::vector<bool>, 2> supported;
            std::size_t deals = 0;

            BoardRunout(const RiverTree &tree, Card blocked_a, Card blocked_b, const std::array<std::vector<std::uint32_t>, 2> *ranks)
                : ranges{RangeIndex(tree.ranges[0], ranks ? &(*ranks)[0] : nullptr, blocked_a, blocked_b), RangeIndex(tree.ranges[1], ranks ? &(*ranks)[1] : nullptr, blocked_a, blocked_b)} {
                for(std::size_t p = 0; p < 2; ++p) {
                    supported[p].resize(ranges[p].cards.size());
                    for(const auto h: ranges[p].by_rank) {
                        const auto count = ranges[1 - p].compatible_count(ranges[p].cards[h]);
                        supported[p][h] = count != 0;
                        if(p == 0) deals += count;
                    }
                }
            }
        };

        class WorkerPool {
          public:
            explicit WorkerPool(std::size_t lanes): lanes_(std::max<std::size_t>(1, lanes)), errors_(lanes_) {
                try {
                    for(std::size_t lane = 1; lane < lanes_; ++lane) {
                        workers_.emplace_back([this, lane] { loop(lane); });
                    }
                } catch(...) {
                    stop();
                    throw;
                }
            }

            ~WorkerPool() { stop(); }

            std::size_t lanes() const { return lanes_; }

            void run(std::size_t task_count, std::function<void(std::size_t, std::size_t)> fn) {
                if(task_count == 0) return;
                if(lanes_ == 1 || task_count == 1) {
                    for(std::size_t t = 0; t < task_count; ++t) fn(0, t);
                    return;
                }
                {
                    std::lock_guard<std::mutex> lock(mutex_);
                    fn_ = std::move(fn);
                    tasks_ = task_count;
                    pending_ = lanes_ - 1;
                    ++generation_;
                }
                ready_.notify_all();
                execute_lane(0);
                std::unique_lock<std::mutex> lock(mutex_);
                done_.wait(lock, [this] { return pending_ == 0; });
                for(const auto &error: errors_) {
                    if(error) std::rethrow_exception(error);
                }
            }

          private:
            void execute_lane(std::size_t lane) {
                errors_[lane] = nullptr;
                try {
                    for(std::size_t task = lane; task < tasks_; task += lanes_) fn_(lane, task);
                } catch(...) { errors_[lane] = std::current_exception(); }
            }

            void loop(std::size_t lane) {
                std::size_t generation = 0;
                for(;;) {
                    std::unique_lock<std::mutex> lock(mutex_);
                    ready_.wait(lock, [this, generation] { return stopping_ || generation != generation_; });
                    if(stopping_) return;
                    generation = generation_;
                    lock.unlock();
                    execute_lane(lane);
                    lock.lock();
                    if(--pending_ == 0) done_.notify_one();
                }
            }

            void stop() {
                {
                    std::lock_guard<std::mutex> lock(mutex_);
                    stopping_ = true;
                }
                ready_.notify_all();
                for(auto &w: workers_) w.join();
            }

            std::size_t lanes_;
            std::vector<std::exception_ptr> errors_;
            std::vector<std::thread> workers_;
            std::mutex mutex_;
            std::condition_variable ready_;
            std::condition_variable done_;
            std::function<void(std::size_t, std::size_t)> fn_;
            std::size_t tasks_ = 0;
            std::size_t pending_ = 0;
            std::size_t generation_ = 0;
            bool stopping_ = false;
        };

        struct Policy {
            std::size_t actions = 0;
            bool single_precision = false;
            std::vector<double> regrets;
            std::vector<double> average;
            std::vector<double> current;
            std::vector<float> regrets_f;
            std::vector<float> average_f;
            std::vector<float> current_f;
            std::vector<bool> locked_hands;
            std::vector<double> locked_probs;

            void allocate(std::size_t action_count, std::size_t cells, bool use_float) {
                actions = action_count;
                single_precision = use_float;
                if(single_precision) {
                    regrets_f.assign(cells, 0.0f);
                    average_f.assign(cells, 0.0f);
                    current_f.assign(cells, 0.0f);
                } else {
                    regrets.assign(cells, 0.0);
                    average.assign(cells, 0.0);
                    current.assign(cells, 0.0);
                }
            }

            std::size_t cell_count() const { return single_precision ? current_f.size() : current.size(); }

            double prob(std::size_t offset) const { return single_precision ? static_cast<double>(current_f[offset]) : current[offset]; }

            void accumulate(std::size_t offset, double regret_delta, double avg_delta) {
                if(single_precision) {
                    regrets_f[offset] += static_cast<float>(regret_delta);
                    average_f[offset] += static_cast<float>(avg_delta);
                } else {
                    regrets[offset] += regret_delta;
                    average[offset] += avg_delta;
                }
            }

            void refresh(bool use_average) {
                if(actions == 0) return;
                const auto hands = cell_count() / actions;
                const auto fill = [&](const auto &source, auto &destination) {
                    for(std::size_t h = 0; h < hands; ++h) {
                        const auto begin = h * actions;
                        if(!locked_hands.empty() && locked_hands[h]) std::copy_n(locked_probs.data() + begin, actions, destination.data() + begin);
                        else regret_match(source.data() + begin, destination.data() + begin, actions);
                    }
                };
                if(single_precision) fill(use_average ? average_f : regrets_f, current_f);
                else fill(use_average ? average : regrets, current);
            }

            void post_iteration(const Round &round) {
                if(actions == 0) return;
                const auto update = [&](auto &storage) {
                    for(std::size_t h = 0; h < storage.size() / actions; ++h) {
                        if(!locked_hands.empty() && locked_hands[h]) continue;
                        for(std::size_t a = 0; a < actions; ++a) {
                            auto &value = storage[h * actions + a];
                            value = round.finish(value);
                        }
                    }
                };
                if(single_precision) update(regrets_f);
                else update(regrets);
            }
        };

        enum class Pass { train, expected, best_response, constrained_best_response };

        class CompactSolver {
          public:
            CompactSolver(const RiverTree &game, const SolveOptions &options)
                : tree_(game), options_(options), ranges_{RangeIndex(game.ranges[0]), RangeIndex(game.ranges[1])}, policies_(game.nodes.size()), reports_(game.nodes.size()), pool_(choose_lanes(game, options)) {
                check_priors();
                if(tree_.board_size == 3) {
                    for(const auto card: tree_.available_runout_cards) { turn_runouts_.try_emplace(card, tree_, card, 52, nullptr); }
                }
                for(const auto &[key, ranks]: tree_.runout_ranks) {
                    const Card a = tree_.board_size == 4 ? static_cast<Card>(key) : static_cast<Card>(key / 52u);
                    const Card b = tree_.board_size == 4 ? 52u : static_cast<Card>(key % 52u);
                    runouts_.try_emplace(key, tree_, a, b, &ranks);
                    if(runouts_.at(key).deals > 0) active_pair_keys_.push_back(key);
                }
                std::size_t policy_cells = 0;
                const std::size_t max_policy_cells = std::max<std::size_t>(1, options_.max_cells);
                for(std::size_t id = 0; id < tree_.nodes.size(); ++id) {
                    const auto &node = tree_.nodes[id];
                    if(node.terminal || node.chance != CompactChanceKind::none || node_deals(node) == 0) continue;
                    const auto actions = node.actions.size();
                    const auto hands = ranges_[node.player].cards.size();
                    if(actions > options_.max_work / hands) throw std::length_error("compact river information-set action limit exceeded");
                    const auto cells = actions * hands;
                    if(cells > max_policy_cells - policy_cells) throw std::length_error("compact river strategy memory limit exceeded");
                    policy_cells += cells;
                    charge(cells);
                    policies_[id].allocate(actions, cells, options_.single_precision);
                    if(should_report(node)) reports_[id].resize(hands);
                }
                bind_locks();
            }

            std::size_t step(std::size_t batch_iterations) {
                if(finalized_) throw std::logic_error("compact solver session already finalized");
                const bool river_parallel_players = (tree_.board_size == 5 && pool_.lanes() >= 2);
                const std::size_t target = std::min(options_.iterations, completed_iterations_ + batch_iterations);
                while(completed_iterations_ < target) {
                    round_ = round_for(options_.algorithm, ++completed_iterations_);
                    refresh(false);
                    if(river_parallel_players) {
                        std::array<std::size_t, 2> lane_work{0, 0};
                        pool_.run(2, [&](std::size_t lane, std::size_t player) { visit(0, player, initial_[1 - player], Values(initial_[player].size(), 1), Pass::train, true, &lane_work[lane]); });
                        charge(lane_work[0]);
                        charge(lane_work[1]);
                    } else {
                        for(std::size_t player = 0; player < 2; ++player) { visit(0, player, initial_[1 - player], Values(initial_[player].size(), 1), Pass::train, true, nullptr); }
                    }
                    for(auto &policy: policies_) policy.post_iteration(round_);
                }
                return completed_iterations_;
            }

            std::size_t completed_iterations() const { return completed_iterations_; }

            CompactRiverResult finalize() {
                if(finalized_) throw std::logic_error("compact solver session already finalized");
                if(completed_iterations_ < options_.iterations) { step(options_.iterations - completed_iterations_); }
                finalized_ = true;
                refresh(true);
                CompactRiverResult result{};
                result.public_nodes = tree_.nodes.size();
                result.supported_hands = supported_counts_;
                result.compatible_deals = deals_;
                result.compressed_turn_orbits = tree_.compressed_turn_orbits;
                result.compressed_river_orbits = tree_.compressed_river_orbits;
                auto &out = result.solution;
                out.nodes = 1;
                for(const auto &node: tree_.nodes) {
                    const auto base_count = explicit_node_Contribution(node);
                    if(base_count > 0 && node.multiplicity > std::numeric_limits<std::size_t>::max() / base_count) { throw std::length_error("compact logical tree size is not representable"); }
                    const auto count = base_count * node.multiplicity;
                    if(count > std::numeric_limits<std::size_t>::max() - out.nodes) { throw std::length_error("compact logical tree size is not representable"); }
                    out.nodes += count;
                }
                out.threads_used = pool_.lanes();
                auto &evaluation = out.evaluation;
                evaluation.utilities.assign(tree_.total_seats, 0);
                evaluation.best_response_utilities.assign(tree_.total_seats, 0);
                evaluation.constrained_best_response_utilities.assign(tree_.total_seats, 0);
                evaluation.locked_information_sets = locked_info_sets_;

                long double residual = 0;
                long double constrained_residual = 0;
                for(std::size_t player = 0; player < 2; ++player) {
                    const auto seat = tree_.active_seats[player];
                    const Values own(initial_[player].size(), 1);
                    const auto expected = aggregate(player, visit(0, player, initial_[1 - player], own, Pass::expected, true, nullptr));
                    const auto best = aggregate(player, visit(0, player, initial_[1 - player], own, Pass::best_response, true, nullptr));
                    const auto cbest = locked_info_sets_ > 0 ? aggregate(player, visit(0, player, initial_[1 - player], own, Pass::constrained_best_response, true, nullptr)) : best;
                    evaluation.utilities[seat] = static_cast<double>(expected);
                    evaluation.best_response_utilities[seat] = static_cast<double>(best);
                    evaluation.constrained_best_response_utilities[seat] = static_cast<double>(cbest);
                    residual += std::max(0.0L, best - expected);
                    constrained_residual += std::max(0.0L, cbest - expected);
                }
                if(tree_.total_seats > 2) {
                    std::vector<long double> bystander_totals(tree_.total_seats, 0);
                    accumulate_bystanders(0, initial_[0], initial_[1], bystander_totals);
                    for(std::size_t seat = 0; seat < tree_.total_seats; ++seat) {
                        if(seat == tree_.active_seats[0] || seat == tree_.active_seats[1]) continue;
                        const auto val = static_cast<double>(bystander_totals[seat] / normalization_);
                        evaluation.utilities[seat] = val;
                        evaluation.best_response_utilities[seat] = val;
                        evaluation.constrained_best_response_utilities[seat] = val;
                    }
                }
                evaluation.nash_conv = static_cast<double>(residual);
                evaluation.constrained_nash_conv = locked_info_sets_ > 0 ? static_cast<double>(constrained_residual) : evaluation.nash_conv;
                for(std::size_t id = 0; id < tree_.nodes.size(); ++id) {
                    const auto &node = tree_.nodes[id];
                    if(node.terminal || node.chance != CompactChanceKind::none || node_deals(node) == 0 || !should_report(node)) continue;
                    const auto seat = tree_.active_seats[node.player];
                    for(std::size_t h = 0; h < initial_[node.player].size(); ++h) {
                        if(!has_support(node, node.player, h)) continue;
                        auto &report = reports_[id][h];
                        StrategyRow row{seat, report.information_set, {}, node.actions};
                        for(std::size_t a = 0; a < node.actions.size(); ++a) { row.probabilities.push_back(policies_[id].prob(h * node.actions.size() + a)); }
                        out.strategy.push_back(std::move(row));
                        evaluation.information_sets.push_back(std::move(report));
                    }
                }
                return result;
            }

            CompactRiverResult solve() {
                step(options_.iterations);
                return finalize();
            }

          private:
            static std::size_t choose_lanes(const RiverTree &game, const SolveOptions &options) {
                if(options.threads <= 1) return 1;
                if(game.board_size == 5) return std::min<std::size_t>(options.threads, 2);
                const std::size_t max_branches = game.board_size == 4 ? std::max<std::size_t>(1, game.runout_ranks.size()) : std::max<std::size_t>(1, game.available_runout_cards.size());
                return std::min({options.threads, max_branches, std::size_t{32}});
            }

            void charge(std::size_t work, std::size_t *local_work = nullptr) {
                if(local_work) {
                    if(work > options_.max_work - work_ || *local_work > options_.max_work - work_ - work) { throw std::length_error("compact river solver exhausted its work limit"); }
                    *local_work += work;
                    return;
                }
                if(work > options_.max_work - work_) throw std::length_error("compact river solver exhausted its work limit");
                work_ += work;
            }

            bool should_report(const detail::RiverNode &node) const {
                if(!options_.initial_street_only) return true;
                return node.turn_card >= 52 && node.runout == fixed_board_key;
            }

            std::size_t node_deals(const detail::RiverNode &node) const {
                if(node.runout != fixed_board_key) return runouts_.at(node.runout).deals;
                if(node.turn_card < 52) return turn_runouts_.at(node.turn_card).deals;
                return deals_;
            }

            std::size_t explicit_node_Contribution(const detail::RiverNode &node) const {
                if(node.chance == CompactChanceKind::flop_allin_runout) {
                    const auto lt = tree_.legal_turns_per_deal;
                    const auto lr = tree_.legal_rivers_per_deal;
                    const auto per_deal = 1 + lt + lt * lr;
                    if(deals_ > 0 && per_deal > std::numeric_limits<std::size_t>::max() / deals_) { throw std::length_error("compact logical tree size is not representable"); }
                    return deals_ * per_deal;
                }
                return node_deals(node);
            }

            const std::array<RangeIndex, 2> &board_ranges(const detail::RiverNode &node) const {
                if(node.runout != fixed_board_key) return runouts_.at(node.runout).ranges;
                if(node.turn_card < 52) return turn_runouts_.at(node.turn_card).ranges;
                return ranges_;
            }

            bool has_support(const detail::RiverNode &node, std::size_t player, std::size_t hand) const {
                if(node.runout != fixed_board_key) return runouts_.at(node.runout).supported[player][hand];
                if(node.turn_card < 52) return turn_runouts_.at(node.turn_card).supported[player][hand];
                return initial_[player][hand] > 0;
            }

            void check_priors() {
                for(std::size_t p = 0; p < 2; ++p) {
                    for(const auto &hand: ranges_[p].cards) {
                        const auto count = ranges_[1 - p].compatible_count(hand);
                        initial_[p].push_back(count ? hand.weight : 0);
                        if(!count) continue;
                        ++supported_counts_[p];
                        if(p == 0) deals_ += count;
                    }
                }
                if(deals_ == 0) throw std::invalid_argument("compact river ranges have no compatible joint deal");
                const OpponentMass opponent(ranges_[1], initial_[1]);
                for(std::size_t i = 0; i < initial_[0].size(); ++i) {
                    if(initial_[0][i] == 0) continue;
                    const auto masses = opponent.outcomes(ranges_[0].cards[i], ranges_[0].rank(i), [&](std::size_t work) { charge(work); });
                    normalization_ += initial_[0][i] * std::accumulate(masses.begin(), masses.end(), 0.0L);
                }
                if(!(normalization_ > 0)) throw std::invalid_argument("compact river compatible range normalization underflows");
            }

            void bind_locks() {
                for(const auto &lock: tree_.locks) {
                    if(lock.probabilities.empty()) throw std::invalid_argument("node lock probabilities cannot be empty");
                    double sum = 0;
                    for(const auto p: lock.probabilities) {
                        if(!std::isfinite(p) || p < 0 || p > 1) throw std::invalid_argument("invalid node lock probability");
                        sum += p;
                    }
                    if(std::abs(sum - 1.0) > probability_tolerance) { throw std::invalid_argument("node lock probabilities must sum to one"); }
                    std::vector<double> normalized(lock.probabilities.size());
                    for(std::size_t a = 0; a < lock.probabilities.size(); ++a) normalized[a] = lock.probabilities[a] / sum;
                    const auto norm_hand = normalize_lock_hand(tree_.variant, lock.hand);
                    bool matched = false;
                    for(std::size_t id = 0; id < tree_.nodes.size(); ++id) {
                        const auto &node = tree_.nodes[id];
                        if(node.terminal || node.chance != CompactChanceKind::none || node_deals(node) == 0) continue;
                        if(tree_.active_seats[node.player] != lock.player || node.history != lock.public_history) continue;
                        if(normalized.size() != node.actions.size()) { throw std::invalid_argument("node lock action count does not match public node actions"); }
                        auto &policy = policies_[id];
                        const auto hands = ranges_[node.player].cards.size();
                        if(policy.locked_hands.empty()) {
                            policy.locked_hands.assign(hands, false);
                            policy.locked_probs.assign(hands * policy.actions, 0.0);
                        }
                        for(std::size_t h = 0; h < hands; ++h) {
                            if(!has_support(node, node.player, h)) continue;
                            if(norm_hand != "*" && ranges_[node.player].cards[h].identity != norm_hand) continue;
                            if(policy.locked_hands[h]) throw std::invalid_argument("duplicate node lock on the same hand and history");
                            policy.locked_hands[h] = true;
                            for(std::size_t a = 0; a < policy.actions; ++a) { policy.locked_probs[h * policy.actions + a] = normalized[a]; }
                            ++locked_info_sets_;
                            matched = true;
                        }
                    }
                    if(!matched) throw std::invalid_argument("node lock matched no supported information set");
                }
            }

            void refresh(bool use_average) {
                for(auto &policy: policies_) {
                    charge(policy.cell_count());
                    policy.refresh(use_average);
                }
            }

            long double aggregate(std::size_t player, const Values &values) const { return std::inner_product(values.begin(), values.end(), initial_[player].begin(), 0.0L) / normalization_; }

            Values transition(const Values &reach, const Policy &policy, std::size_t action, std::size_t *local_work) {
                charge(reach.size(), local_work);
                Values result(reach.size());
                for(std::size_t i = 0; i < reach.size(); ++i) result[i] = reach[i] * policy.prob(i * policy.actions + action);
                return result;
            }

            Values terminal(std::size_t id, std::size_t player, const Values &opponent, std::size_t *local_work) {
                const auto &node = tree_.nodes[id];
                const auto &indexes = board_ranges(node);
                const auto &ranges = indexes[player].cards;
                const auto &payoff = node.utilities;
                const OpponentMass distribution(indexes[1 - player], opponent);
                Values result(ranges.size());
                for(std::size_t i = 0; i < ranges.size(); ++i) {
                    if(!has_support(node, player, i)) continue;
                    const auto mass = distribution.outcomes(ranges[i], indexes[player].rank(i), [&](std::size_t work) { charge(work, local_work); });
                    result[i] = mass[0] * payoff[player == 0 ? 2 : 0][player] + mass[1] * payoff[1][player] + mass[2] * payoff[player == 0 ? 0 : 2][player];
                }
                return result;
            }

            Values flop_allin_terminal(std::size_t id, std::size_t player, const Values &opponent, bool allow_parallel, std::size_t *local_work) {
                const auto &node = tree_.nodes[id];
                const auto &payoff = node.utilities;
                const auto hand_count = ranges_[player].cards.size();
                const long double pair_prob = 2.0L / (static_cast<long double>(tree_.legal_turns_per_deal) * static_cast<long double>(tree_.legal_rivers_per_deal));
                if(allow_parallel && pool_.lanes() > 1 && active_pair_keys_.size() > 1) {
                    std::vector<Values> lane_sums(pool_.lanes(), Values(hand_count, 0));
                    std::vector<std::size_t> lane_work(pool_.lanes(), 0);
                    pool_.run(active_pair_keys_.size(), [&](std::size_t lane, std::size_t idx) {
                        const auto key = active_pair_keys_[idx];
                        const auto &runout = runouts_.at(key);
                        auto *lw = &lane_work[lane];
                        charge(hand_count + opponent.size(), lw);
                        Values scaled_opp(opponent.size());
                        for(std::size_t h = 0; h < opponent.size(); ++h) {
                            if(runout.supported[1 - player][h]) scaled_opp[h] = opponent[h] * pair_prob;
                        }
                        const OpponentMass dist(runout.ranges[1 - player], scaled_opp);
                        for(std::size_t h = 0; h < hand_count; ++h) {
                            if(!runout.supported[player][h]) continue;
                            const auto mass = dist.outcomes(runout.ranges[player].cards[h], runout.ranges[player].rank(h), [&](std::size_t w) { charge(w, lw); });
                            lane_sums[lane][h] += mass[0] * payoff[player == 0 ? 2 : 0][player] + mass[1] * payoff[1][player] + mass[2] * payoff[player == 0 ? 0 : 2][player];
                        }
                    });
                    for(const auto lw: lane_work) charge(lw);
                    Values total(hand_count, 0);
                    for(const auto &part: lane_sums) {
                        for(std::size_t h = 0; h < hand_count; ++h) total[h] += part[h];
                    }
                    return total;
                }
                Values total(hand_count, 0);
                for(const auto key: active_pair_keys_) {
                    const auto &runout = runouts_.at(key);
                    charge(hand_count + opponent.size(), local_work);
                    Values scaled_opp(opponent.size());
                    for(std::size_t h = 0; h < opponent.size(); ++h) {
                        if(runout.supported[1 - player][h]) scaled_opp[h] = opponent[h] * pair_prob;
                    }
                    const OpponentMass dist(runout.ranges[1 - player], scaled_opp);
                    for(std::size_t h = 0; h < hand_count; ++h) {
                        if(!runout.supported[player][h]) continue;
                        const auto mass = dist.outcomes(runout.ranges[player].cards[h], runout.ranges[player].rank(h), [&](std::size_t w) { charge(w, local_work); });
                        total[h] += mass[0] * payoff[player == 0 ? 2 : 0][player] + mass[1] * payoff[1][player] + mass[2] * payoff[player == 0 ? 0 : 2][player];
                    }
                }
                return total;
            }

            void accumulate_bystanders(std::size_t id, const Values &r0, const Values &r1, std::vector<long double> &totals) {
                const auto &node = tree_.nodes[id];
                if(node.chance == CompactChanceKind::flop_allin_runout) {
                    const long double pair_prob = 2.0L / (static_cast<long double>(tree_.legal_turns_per_deal) * static_cast<long double>(tree_.legal_rivers_per_deal));
                    for(const auto key: active_pair_keys_) {
                        const auto &runout = runouts_.at(key);
                        Values opp(r1.size());
                        for(std::size_t h = 0; h < r1.size(); ++h) {
                            if(runout.supported[1][h]) opp[h] = r1[h] * pair_prob;
                        }
                        const OpponentMass dist(runout.ranges[1], opp);
                        Masses outcome_mass{};
                        for(std::size_t h = 0; h < r0.size(); ++h) {
                            if(!runout.supported[0][h] || r0[h] == 0) continue;
                            const auto m = dist.outcomes(runout.ranges[0].cards[h], runout.ranges[0].rank(h), [&](std::size_t w) { charge(w); });
                            outcome_mass[0] += r0[h] * m[2]; // P0 rank < P1 rank -> opp has higher rank (m[2]).
                            outcome_mass[1] += r0[h] * m[1];
                            outcome_mass[2] += r0[h] * m[0]; // P0 rank > P1 rank -> opp has lower rank (m[0]).
                        }
                        for(std::size_t out = 0; out < 3; ++out) {
                            for(std::size_t s = 0; s < tree_.total_seats; ++s) { totals[s] += outcome_mass[out] * node.table_utilities[out][s]; }
                        }
                    }
                    return;
                }
                if(node.terminal) {
                    const auto &indexes = board_ranges(node);
                    const OpponentMass dist(indexes[1], r1);
                    Masses outcome_mass{};
                    for(std::size_t h = 0; h < r0.size(); ++h) {
                        if(!has_support(node, 0, h) || r0[h] == 0) continue;
                        const auto m = dist.outcomes(indexes[0].cards[h], indexes[0].rank(h), [&](std::size_t w) { charge(w); });
                        outcome_mass[0] += r0[h] * m[2];
                        outcome_mass[1] += r0[h] * m[1];
                        outcome_mass[2] += r0[h] * m[0];
                    }
                    for(std::size_t out = 0; out < 3; ++out) {
                        for(std::size_t s = 0; s < tree_.total_seats; ++s) { totals[s] += outcome_mass[out] * node.table_utilities[out][s]; }
                    }
                    return;
                }
                if(node.chance == CompactChanceKind::turn_reveal) {
                    const auto prob = 1.0L / tree_.legal_turns_per_deal;
                    for(std::size_t b = 0; b < node.children.size(); ++b) {
                        const auto child_id = node.children[b];
                        const auto turn = tree_.nodes[child_id].turn_card;
                        const auto &tr = turn_runouts_.at(turn);
                        if(!tr.deals) continue;
                        const long double mult = node.child_orbits.empty() ? 1.0L : static_cast<long double>(node.child_orbits[b].size());
                        Values nr0(r0.size()), nr1(r1.size());
                        for(std::size_t h = 0; h < r0.size(); ++h)
                            if(tr.supported[0][h]) nr0[h] = r0[h];
                        for(std::size_t h = 0; h < r1.size(); ++h)
                            if(tr.supported[1][h]) nr1[h] = r1[h] * (prob * mult);
                        accumulate_bystanders(child_id, nr0, nr1, totals);
                    }
                    return;
                }
                if(node.chance == CompactChanceKind::river_reveal) {
                    const auto prob = 1.0L / tree_.legal_rivers_per_deal;
                    for(std::size_t b = 0; b < node.children.size(); ++b) {
                        const auto child_id = node.children[b];
                        const auto rk = tree_.nodes[child_id].runout;
                        const auto &rr = runouts_.at(rk);
                        if(!rr.deals) continue;
                        const long double mult = node.child_orbits.empty() ? 1.0L : static_cast<long double>(node.child_orbits[b].size());
                        Values nr0(r0.size()), nr1(r1.size());
                        for(std::size_t h = 0; h < r0.size(); ++h)
                            if(rr.supported[0][h]) nr0[h] = r0[h];
                        for(std::size_t h = 0; h < r1.size(); ++h)
                            if(rr.supported[1][h]) nr1[h] = r1[h] * (prob * mult);
                        accumulate_bystanders(child_id, nr0, nr1, totals);
                    }
                    return;
                }
                const auto &policy = policies_[id];
                for(std::size_t a = 0; a < policy.actions; ++a) {
                    if(node.player == 0) accumulate_bystanders(node.children[a], transition(r0, policy, a, nullptr), r1, totals);
                    else accumulate_bystanders(node.children[a], r0, transition(r1, policy, a, nullptr), totals);
                }
            }

            void report(std::size_t id, std::size_t player, const Values &opponent, const Values &own, const std::vector<Values> &children, std::size_t *local_work) {
                charge(own.size() + opponent.size(), local_work);
                const auto &node = tree_.nodes[id];
                const auto &indexes = board_ranges(node);
                const OpponentMass distribution(indexes[1 - player], opponent);
                const auto seat = tree_.active_seats[player];
                const bool is_river_node = (tree_.board_size == 5 || node.runout != fixed_board_key);
                const bool is_turn_node = !is_river_node && (tree_.board_size == 4 || node.turn_card < 52);

                Values eq_win(own.size(), 0.0L);
                Values eq_tot(own.size(), 0.0L);
                if(is_turn_node) {
                    for(const auto card: tree_.available_runout_cards) {
                        if(tree_.board_size == 3 && card == node.turn_card) continue;
                        const auto rk = tree_.board_size == 4 ? static_cast<RunoutKey>(card) : pair_runout_key(node.turn_card, card);
                        const auto &rr = runouts_.at(rk);
                        if(!rr.deals) continue;
                        Values opp_r(opponent.size(), 0.0L);
                        bool any_opp = false;
                        for(std::size_t h = 0; h < opponent.size(); ++h) {
                            if(rr.supported[1 - player][h] && opponent[h] > 0) {
                                opp_r[h] = opponent[h];
                                any_opp = true;
                            }
                        }
                        if(!any_opp) continue;
                        const OpponentMass dist_r(rr.ranges[1 - player], opp_r);
                        for(std::size_t h = 0; h < own.size(); ++h) {
                            if(!rr.supported[player][h]) continue;
                            const auto m = dist_r.outcomes(rr.ranges[player].cards[h], rr.ranges[player].rank(h), [&](std::size_t w) { charge(w, local_work); });
                            eq_win[h] += m[0] + 0.5L * m[1];
                            eq_tot[h] += m[0] + m[1] + m[2];
                        }
                    }
                } else if(!is_river_node) {
                    for(const auto key: active_pair_keys_) {
                        const auto &rr = runouts_.at(key);
                        Values opp_r(opponent.size(), 0.0L);
                        bool any_opp = false;
                        for(std::size_t h = 0; h < opponent.size(); ++h) {
                            if(rr.supported[1 - player][h] && opponent[h] > 0) {
                                opp_r[h] = opponent[h];
                                any_opp = true;
                            }
                        }
                        if(!any_opp) continue;
                        const OpponentMass dist_r(rr.ranges[1 - player], opp_r);
                        for(std::size_t h = 0; h < own.size(); ++h) {
                            if(!rr.supported[player][h]) continue;
                            const auto m = dist_r.outcomes(rr.ranges[player].cards[h], rr.ranges[player].rank(h), [&](std::size_t w) { charge(w, local_work); });
                            eq_win[h] += m[0] + 0.5L * m[1];
                            eq_tot[h] += m[0] + m[1] + m[2];
                        }
                    }
                }

                for(std::size_t h = 0; h < own.size(); ++h) {
                    if(!has_support(node, player, h)) continue;
                    const auto &hand = indexes[player].cards[h];
                    const auto mass = distribution.outcomes(hand, indexes[player].rank(h), [&](std::size_t work) { charge(work, local_work); });
                    const auto compatible = std::accumulate(mass.begin(), mass.end(), 0.0L);
                    const auto counterfactual = initial_[player][h] * compatible / normalization_;
                    auto &entry = reports_[id][h];
                    entry.player = seat;
                    entry.information_set = hand.identity + '|' + node.history;
                    entry.counterfactual_reach = static_cast<double>(std::min(1.0L, counterfactual));
                    entry.reach = static_cast<double>(std::min(1.0L, own[h] * counterfactual));
                    entry.action_evs.resize(children.size());
                    if(is_river_node) {
                        if(compatible > 0) { entry.equity = static_cast<double>(std::clamp((mass[0] + 0.5L * mass[1]) / compatible, 0.0L, 1.0L)); }
                    } else if(eq_tot[h] > 0) {
                        entry.equity = static_cast<double>(std::clamp(eq_win[h] / eq_tot[h], 0.0L, 1.0L));
                    }
                    if(entry.reach == 0) continue;
                    for(std::size_t a = 0; a < children.size(); ++a) { entry.action_evs[a] = static_cast<double>(children[a][h] / compatible); }
                }
            }

            void accumulate_orbit_values(const detail::RiverNode &node, std::size_t branch_idx, std::size_t player, const Values &child_vals, Values &dest) const {
                if(node.child_orbits.empty() || node.child_orbits[branch_idx].empty()) {
                    for(std::size_t h = 0; h < dest.size(); ++h) dest[h] += child_vals[h];
                    return;
                }
                for(const auto &member: node.child_orbits[branch_idx]) {
                    const auto &inv = tree_.symmetries[member.symmetry_index].inv_hand_map[player];
                    for(std::size_t h = 0; h < dest.size(); ++h) { dest[h] += child_vals[inv[h]]; }
                }
            }

            Values visit_chance(const detail::RiverNode &node, std::size_t player, const Values &opponent, const Values &own, Pass pass, bool allow_parallel, std::size_t *local_work) {
                const bool is_turn = (node.chance == CompactChanceKind::turn_reveal);
                const auto probability = 1.0L / (is_turn ? tree_.legal_turns_per_deal : tree_.legal_rivers_per_deal);
                const auto branch_count = node.children.size();
                if(allow_parallel && pool_.lanes() > 1 && branch_count > 1) {
                    std::vector<Values> branch_values(branch_count);
                    std::vector<std::size_t> lane_work(pool_.lanes(), 0);
                    pool_.run(branch_count, [&](std::size_t lane, std::size_t b) {
                        const auto child_id = node.children[b];
                        const auto &child_node = tree_.nodes[child_id];
                        const auto &runout = is_turn ? turn_runouts_.at(child_node.turn_card) : runouts_.at(child_node.runout);
                        if(!runout.deals) return;
                        auto *lw = &lane_work[lane];
                        charge(own.size() + opponent.size(), lw);
                        Values next_own(own.size());
                        Values next_opponent(opponent.size());
                        for(std::size_t h = 0; h < own.size(); ++h) {
                            if(runout.supported[player][h]) next_own[h] = own[h];
                        }
                        for(std::size_t h = 0; h < opponent.size(); ++h) {
                            if(runout.supported[1 - player][h]) next_opponent[h] = opponent[h] * probability;
                        }
                        branch_values[b] = visit(child_id, player, next_opponent, next_own, pass, false, lw);
                    });
                    for(const auto lw: lane_work) charge(lw);
                    Values values(own.size());
                    for(std::size_t b = 0; b < branch_count; ++b) {
                        if(branch_values[b].empty()) continue;
                        accumulate_orbit_values(node, b, player, branch_values[b], values);
                    }
                    return values;
                }
                Values values(own.size());
                for(std::size_t b = 0; b < branch_count; ++b) {
                    const auto child_id = node.children[b];
                    const auto &child_node = tree_.nodes[child_id];
                    const auto &runout = is_turn ? turn_runouts_.at(child_node.turn_card) : runouts_.at(child_node.runout);
                    if(!runout.deals) continue;
                    charge(own.size() + opponent.size(), local_work);
                    Values next_own(own.size());
                    Values next_opponent(opponent.size());
                    for(std::size_t h = 0; h < own.size(); ++h) {
                        if(runout.supported[player][h]) next_own[h] = own[h];
                    }
                    for(std::size_t h = 0; h < opponent.size(); ++h) {
                        if(runout.supported[1 - player][h]) next_opponent[h] = opponent[h] * probability;
                    }
                    const auto child = visit(child_id, player, next_opponent, next_own, pass, false, local_work);
                    accumulate_orbit_values(node, b, player, child, values);
                }
                return values;
            }

            Values visit(std::size_t id, std::size_t player, const Values &opponent, const Values &own, Pass pass, bool allow_parallel, std::size_t *local_work) {
                charge(own.size() + opponent.size(), local_work);
                const auto &node = tree_.nodes[id];
                if(node.chance == CompactChanceKind::flop_allin_runout) { return flop_allin_terminal(id, player, opponent, allow_parallel, local_work); }
                if(node.terminal) return terminal(id, player, opponent, local_work);
                if(node.chance != CompactChanceKind::none) { return visit_chance(node, player, opponent, own, pass, allow_parallel, local_work); }
                if(node_deals(node) == 0) return Values(own.size());
                auto &policy = policies_[id];
                Values values(own.size());
                if(node.player != player) {
                    for(std::size_t a = 0; a < policy.actions; ++a) {
                        const auto child = visit(node.children[a], player, transition(opponent, policy, a, local_work), own, pass, allow_parallel, local_work);
                        for(std::size_t h = 0; h < own.size(); ++h) values[h] += child[h];
                    }
                    return values;
                }
                const bool is_br = (pass == Pass::best_response || pass == Pass::constrained_best_response);
                std::vector<Values> children;
                children.reserve(policy.actions);
                for(std::size_t a = 0; a < policy.actions; ++a) {
                    const auto next_own = is_br ? own : transition(own, policy, a, local_work);
                    children.push_back(visit(node.children[a], player, opponent, next_own, pass, allow_parallel, local_work));
                }
                for(std::size_t h = 0; h < own.size(); ++h) {
                    const auto offset = h * policy.actions;
                    const bool is_locked = !policy.locked_hands.empty() && policy.locked_hands[h];
                    if(is_br) {
                        if(pass == Pass::constrained_best_response && is_locked) {
                            for(std::size_t a = 0; a < policy.actions; ++a) { values[h] += policy.locked_probs[offset + a] * children[a][h]; }
                            continue;
                        }
                        values[h] = children.front()[h];
                        for(const auto &child: children) values[h] = std::max(values[h], child[h]);
                        continue;
                    }
                    for(std::size_t a = 0; a < policy.actions; ++a) values[h] += policy.prob(offset + a) * children[a][h];
                    if(pass == Pass::train && !is_locked) {
                        for(std::size_t a = 0; a < policy.actions; ++a) {
                            const double reg_delta = static_cast<double>(children[a][h] - values[h]);
                            const double avg_delta = round_.average_weight * static_cast<double>(own[h]) * policy.prob(offset + a);
                            policy.accumulate(offset + a, reg_delta, avg_delta);
                        }
                    }
                }
                if(pass == Pass::expected && should_report(node)) report(id, player, opponent, own, children, local_work);
                return values;
            }

            const RiverTree &tree_;
            const SolveOptions &options_;
            std::array<RangeIndex, 2> ranges_;
            std::map<Card, BoardRunout> turn_runouts_;
            std::map<RunoutKey, BoardRunout> runouts_;
            std::vector<RunoutKey> active_pair_keys_;
            std::array<Values, 2> initial_;
            std::array<std::size_t, 2> supported_counts_{};
            std::vector<Policy> policies_;
            std::vector<std::vector<InformationSetEvaluation>> reports_;
            WorkerPool pool_;
            std::size_t deals_ = 0;
            std::size_t work_ = 0;
            std::size_t locked_info_sets_ = 0;
            std::size_t completed_iterations_ = 0;
            Round round_;
            bool finalized_ = false;
            long double normalization_ = 0;
        };

        void validate_compact_options(const SolveOptions &options) {
            if(options.algorithm != Algorithm::cfr_plus && options.algorithm != Algorithm::dcfr) { throw std::invalid_argument("compact solver supports only CFR+ and DCFR"); }
            if(options.iterations == 0 || options.threads == 0) { throw std::invalid_argument("iteration and thread counts must be positive"); }
        }

    } // namespace

    struct CompactSession::Impl {
        SolveOptions options;
        detail::RiverTree tree;
        CompactSolver solver;

        Impl(const Config &config, const SolveOptions &opts)
            : options(opts), tree([&] {
                  validate_compact_options(options);
                  const auto n = config.board.size();
                  if(n < 3 || n > 5) { throw std::invalid_argument("compact solver requires a 3-card flop, 4-card turn, or 5-card river board"); }
                  return detail::build_river_tree(config, options, n);
              }()),
              solver(tree, options) {}
    };

    CompactSession::CompactSession(const Config &config, const SolveOptions &options): impl_(std::make_unique<Impl>(config, options)) {}

    CompactSession::~CompactSession() = default;
    CompactSession::CompactSession(CompactSession &&) noexcept = default;
    CompactSession &CompactSession::operator=(CompactSession &&) noexcept = default;

    std::size_t CompactSession::step(std::size_t batch_iterations) { return impl_->solver.step(batch_iterations); }

    std::size_t CompactSession::completed_iterations() const { return impl_->solver.completed_iterations(); }

    std::size_t CompactSession::target_iterations() const { return impl_->options.iterations; }

    CompactRiverResult CompactSession::finalize() { return impl_->solver.finalize(); }

    CompactRiverResult solve_compact_river(const Config &config, const SolveOptions &options) {
        validate_compact_options(options);
        const auto tree = detail::build_river_tree(config, options, 5);
        return CompactSolver(tree, options).solve();
    }

    CompactRiverResult solve_compact_turn(const Config &config, const SolveOptions &options) {
        validate_compact_options(options);
        const auto tree = detail::build_river_tree(config, options, 4);
        return CompactSolver(tree, options).solve();
    }

    CompactRiverResult solve_compact_flop(const Config &config, const SolveOptions &options) {
        validate_compact_options(options);
        const auto tree = detail::build_river_tree(config, options, 3);
        return CompactSolver(tree, options).solve();
    }

    CompactRiverResult solve_compact(const Config &config, const SolveOptions &options) {
        const auto n = config.board.size();
        if(n == 3) return solve_compact_flop(config, options);
        if(n == 4) return solve_compact_turn(config, options);
        if(n == 5) return solve_compact_river(config, options);
        throw std::invalid_argument("compact solver requires a 3-card flop, 4-card turn, or 5-card river board");
    }

} // namespace gto::poker
