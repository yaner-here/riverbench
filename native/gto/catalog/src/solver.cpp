#include <gto/solver.hpp>

#include "bounds.hpp"
#include "exact.hpp"

#include <algorithm>
#include <cmath>
#include <condition_variable>
#include <exception>
#include <functional>
#include <limits>
#include <map>
#include <mutex>
#include <numeric>
#include <stdexcept>
#include <thread>
#include <type_traits>
#include <utility>

namespace gto {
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

        constexpr auto missing = std::numeric_limits<std::size_t>::max();
        constexpr double probability_tolerance = 1e-9;
        using detail::RegretBounds;
        using detail::RegretSum;

        struct InfoSet {
            std::size_t player;
            std::size_t previous_group;
            std::size_t previous_action;
            std::size_t actions;
            std::vector<std::size_t> members;
        };

        bool probability(double value) { return std::isfinite(value) && value >= 0 && value <= 1; }

        struct Tree {
            const Game &game;
            std::vector<std::size_t> groups_by_node;
            std::vector<std::size_t> preorder;
            std::vector<double> chance_totals;
            std::vector<double> utility_scales;
            std::vector<InfoSet> groups;
            std::vector<std::vector<std::size_t>> player_groups;
            std::map<std::pair<std::size_t, std::string>, std::size_t> group_ids;

            Tree(const Game &input, const SolveOptions &options, bool solving): game(input) {
                if(game.players < 2 || game.nodes.empty() || game.root >= game.nodes.size()) { throw std::invalid_argument("a game needs at least two players and a valid root"); }
                if(options.threads == 0 || (solving && options.iterations == 0)) { throw std::invalid_argument("thread and iteration counts must be positive"); }
                if(options.algorithm != Algorithm::vanilla && options.algorithm != Algorithm::cfr_plus && options.algorithm != Algorithm::dcfr) { throw std::invalid_argument("unknown CFR algorithm"); }
                const auto nodes = game.nodes.size();
                const auto rounds = solving ? options.iterations : 1;
                if(game.players > 64 || nodes > options.max_nodes || nodes > options.max_work / game.players / rounds) { throw std::length_error("game exceeds the node, player, or solve work limit"); }
                groups_by_node.assign(nodes, missing);
                preorder.reserve(nodes);
                chance_totals.resize(nodes);
                utility_scales.resize(game.players);
                player_groups.resize(game.players);
                std::vector<bool> visited(nodes);
                std::vector<std::pair<std::size_t, std::size_t>> recall(game.players, {missing, missing});
                visit(game.root, 0, std::min<std::size_t>(options.max_depth, 1024), visited, recall);
                if(preorder.size() != nodes) { throw std::invalid_argument("game has nodes unreachable from the root"); }
                for(auto &scale: utility_scales) {
                    if(scale == 0) scale = 1;
                }
            }

            double chance(std::size_t node, const Edge &edge) const { return edge.probability / chance_totals[node]; }

            double utility(const Node &node, std::size_t player) const { return node.utilities[player] / utility_scales[player]; }

          private:
            void visit(std::size_t id, std::size_t depth, std::size_t max_depth, std::vector<bool> &visited, std::vector<std::pair<std::size_t, std::size_t>> &recall) {
                if(id >= game.nodes.size() || visited[id]) { throw std::invalid_argument("invalid child index, cycle or shared tree node"); }
                if(depth > max_depth) throw std::length_error("game exceeds the tree depth limit");
                visited[id] = true;
                preorder.push_back(id);
                const auto &node = game.nodes[id];
                switch(node.kind) {
                case NodeKind::terminal:
                    if(!node.edges.empty() || !node.information_set.empty() || node.utilities.size() != game.players) { throw std::invalid_argument("terminal node requires one utility per player and no edges"); }
                    for(std::size_t p = 0; p < game.players; ++p) {
                        const double payoff = node.utilities[p];
                        if(!std::isfinite(payoff)) throw std::invalid_argument("nonfinite terminal utility");
                        utility_scales[p] = std::max(utility_scales[p], std::abs(payoff));
                    }
                    return;
                case NodeKind::chance: {
                    if(node.edges.empty() || !node.information_set.empty() || !node.utilities.empty()) { throw std::invalid_argument("chance node requires edges and no information set or utilities"); }
                    double total = 0;
                    for(const auto &edge: node.edges) {
                        if(!probability(edge.probability) || !edge.action.empty()) { throw std::invalid_argument("invalid chance edge"); }
                        total += edge.probability;
                    }
                    if(std::abs(total - 1) > probability_tolerance) { throw std::invalid_argument("chance probabilities must sum to one"); }
                    chance_totals[id] = total;
                    for(const auto &edge: node.edges) visit(edge.child, depth + 1, max_depth, visited, recall);
                    return;
                }
                case NodeKind::decision: {
                    if(node.player >= game.players || node.edges.empty() || node.information_set.empty() || !node.utilities.empty()) { throw std::invalid_argument("invalid player, information set, actions or utilities at decision node"); }
                    const auto previous = recall[node.player];
                    const auto group_id = register_group(id, previous);
                    for(std::size_t action = 0; action < node.edges.size(); ++action) {
                        recall[node.player] = {group_id, action};
                        visit(node.edges[action].child, depth + 1, max_depth, visited, recall);
                    }
                    recall[node.player] = previous;
                    return;
                }
                }
                throw std::invalid_argument("unknown tree node kind");
            }

            std::size_t register_group(std::size_t id, std::pair<std::size_t, std::size_t> previous) {
                const auto &node = game.nodes[id];
                const auto entry = group_ids.emplace(std::make_pair(node.player, node.information_set), groups.size());
                const auto group_id = entry.first->second;
                if(entry.second) {
                    player_groups[node.player].push_back(group_id);
                    groups.push_back({node.player, previous.first, previous.second, node.edges.size(), {}});
                    const bool labelled = !node.edges.front().action.empty();
                    std::vector<std::string> labels;
                    for(const auto &edge: node.edges) {
                        if(edge.action.empty() == labelled) { throw std::invalid_argument("label all or none of an information set's actions"); }
                        if(labelled) labels.push_back(edge.action);
                    }
                    std::sort(labels.begin(), labels.end());
                    if(std::adjacent_find(labels.begin(), labels.end()) != labels.end()) { throw std::invalid_argument("duplicate action labels in an information set"); }
                } else {
                    const auto &group = groups[group_id];
                    if(previous != std::make_pair(group.previous_group, group.previous_action)) { throw std::invalid_argument("information set violates perfect recall"); }
                    if(node.edges.size() != group.actions) { throw std::invalid_argument("information set members have different action counts"); }
                    const auto &first = game.nodes[group.members.front()];
                    for(std::size_t a = 0; a < group.actions; ++a) {
                        if(node.edges[a].action != first.edges[a].action) { throw std::invalid_argument("information set members have different ordered actions"); }
                    }
                }
                groups[group_id].members.push_back(id);
                groups_by_node[id] = group_id;
                return group_id;
            }
        };

        using Profile = std::vector<std::vector<double>>;
        using LockedTable = std::vector<std::optional<std::vector<double>>>;

        class PlayerWorkers {
          public:
            PlayerWorkers(std::size_t lanes, std::size_t players): lanes_(lanes), players_(players), errors_(lanes) {
                try {
                    for(std::size_t lane = 1; lane < lanes_; ++lane) {
                        workers_.emplace_back([this, lane] { worker(lane); });
                    }
                } catch(...) {
                    stop();
                    throw;
                }
            }

            ~PlayerWorkers() { stop(); }

            void run(std::function<void(std::size_t, std::size_t)> job) {
                {
                    std::lock_guard<std::mutex> lock(mutex_);
                    job_ = std::move(job);
                    pending_ = lanes_ - 1;
                    ++generation_;
                }
                ready_.notify_all();
                run_lane(0);
                std::unique_lock<std::mutex> lock(mutex_);
                done_.wait(lock, [this] { return pending_ == 0; });
                for(const auto &error: errors_) {
                    if(error) std::rethrow_exception(error);
                }
            }

          private:
            void run_lane(std::size_t lane) {
                errors_[lane] = nullptr;
                try {
                    for(std::size_t player = lane; player < players_; player += lanes_) job_(lane, player);
                } catch(...) { errors_[lane] = std::current_exception(); }
            }

            void worker(std::size_t lane) {
                std::size_t generation = 0;
                for(;;) {
                    std::unique_lock<std::mutex> lock(mutex_);
                    ready_.wait(lock, [this, generation] { return stopping_ || generation != generation_; });
                    if(stopping_) return;
                    generation = generation_;
                    lock.unlock();
                    run_lane(lane);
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
                for(auto &thread: workers_) thread.join();
            }

            const std::size_t lanes_;
            const std::size_t players_;
            std::vector<std::exception_ptr> errors_;
            std::vector<std::thread> workers_;
            std::mutex mutex_;
            std::condition_variable ready_;
            std::condition_variable done_;
            std::function<void(std::size_t, std::size_t)> job_;
            std::size_t pending_ = 0;
            std::size_t generation_ = 0;
            bool stopping_ = false;
        };

        std::size_t lanes_for(const Tree &tree, const SolveOptions &options) {
            const auto scratch_lanes = std::max<std::size_t>(1, 8'000'000 / tree.game.nodes.size());
            return std::min({options.threads, tree.game.players, scratch_lanes});
        }

        template<class Value = double> std::vector<std::vector<Value>> zero_profile(const Tree &tree) {
            std::vector<std::vector<Value>> rows;
            rows.reserve(tree.groups.size());
            for(const auto &group: tree.groups) rows.emplace_back(group.actions);
            return rows;
        }

        template<class Value> void normalize(const std::vector<Value> &weights, std::vector<double> &out) { regret_match(weights.data(), out.data(), weights.size()); }

        LockedTable parse_locks(const Tree &tree, const std::vector<InformationSetLock> &locks, std::size_t &count) {
            LockedTable table(tree.groups.size());
            count = 0;
            for(const auto &lock: locks) {
                const auto found = tree.group_ids.find({lock.player, lock.information_set});
                if(found == tree.group_ids.end()) throw std::invalid_argument("unknown locked information set");
                const auto group = found->second;
                if(table[group].has_value() || lock.probabilities.size() != tree.groups[group].actions) { throw std::invalid_argument("duplicate information-set lock or wrong locked action count"); }
                for(const auto p: lock.probabilities) {
                    if(!probability(p)) throw std::invalid_argument("invalid locked probability");
                }
                const auto sum = std::accumulate(lock.probabilities.begin(), lock.probabilities.end(), 0.0);
                if(std::abs(sum - 1) > probability_tolerance) { throw std::invalid_argument("locked probabilities must sum to one"); }
                std::vector<double> normalized(lock.probabilities.size());
                normalize(lock.probabilities, normalized);
                table[group] = std::move(normalized);
                ++count;
            }
            return table;
        }

        using Regrets = std::vector<std::vector<long double>>;

        struct TrainingChance {
            const std::vector<double> &root_weight_factors;
            std::vector<detail::ParentEdge> parents;
            std::vector<std::vector<RegretBounds>> rows;

            TrainingChance(const Game &game, const std::vector<double> &factors): root_weight_factors(factors), parents(game.nodes.size()), rows(game.nodes.size()) {
                for(std::size_t id = 0; id < game.nodes.size(); ++id) {
                    const auto &node = game.nodes[id];
                    for(std::size_t a = 0; a < node.edges.size(); ++a) parents[node.edges[a].child] = {id, a};
                    if(node.kind != NodeKind::chance) continue;
                    auto &row = rows[id];
                    row.reserve(node.edges.size());
                    if(id == game.root && !factors.empty()) {
                        // Keep the product's significand near one even for very large or
                        // small input weights. Its common binary scale cancels on normalization.
                        std::vector<int> exponents(node.edges.size());
                        int largest = std::numeric_limits<int>::min();
                        for(std::size_t a = 0; a < node.edges.size(); ++a) {
                            RegretBounds product(1);
                            for(std::size_t seat = 0; seat < game.players; ++seat) {
                                int exponent = 0;
                                const double part = std::frexp(factors[a * game.players + seat], &exponent);
                                product = product * RegretBounds(part);
                                exponents[a] += exponent;
                            }
                            row.push_back(product);
                            largest = std::max(largest, exponents[a]);
                        }
                        for(std::size_t a = 0; a < row.size(); ++a) { row[a] = detail::scale_binary(row[a], exponents[a] - largest); }
                    } else if(std::all_of(node.edges.begin(), node.edges.end(), [&](const Edge &edge) { return edge.probability == node.edges.front().probability; })) {
                        row.assign(node.edges.size(), RegretBounds(1) / RegretBounds(static_cast<double>(node.edges.size())));
                        continue;
                    } else {
                        for(const auto &edge: node.edges) row.emplace_back(edge.probability);
                    }
                    detail::normalize_bounds(row);
                }
            }
        };

        struct CfrPass {
            const Tree &tree;
            const TrainingChance &chance;
            const Profile &profile;
            const std::vector<std::vector<RegretBounds>> &policy;
            const LockedTable &locks;
            Regrets &regrets;
            std::vector<std::vector<RegretSum>> &differences;
            Profile &average;
            std::vector<RegretBounds> &values;
            std::size_t player;
            double avg_weight;

            RegretBounds visit(std::size_t id, double own, RegretBounds other) {
                const auto &node = tree.game.nodes[id];
                if(node.kind == NodeKind::terminal) { return RegretBounds(node.utilities[player]) / RegretBounds(tree.utility_scales[player]); }
                RegretSum value;
                if(node.kind == NodeKind::chance) {
                    for(std::size_t a = 0; a < node.edges.size(); ++a) {
                        const auto p = chance.rows[id][a];
                        value.add(p * visit(node.edges[a].child, own, other * p));
                    }
                    return value.result();
                }
                const auto group = tree.groups_by_node[id];
                const auto &sigma = policy[group];
                if(node.player != player) {
                    for(std::size_t a = 0; a < sigma.size(); ++a) { value.add(sigma[a] * visit(node.edges[a].child, own, other * sigma[a])); }
                    return value.result();
                }
                for(std::size_t a = 0; a < sigma.size(); ++a) {
                    const auto child = node.edges[a].child;
                    values[child] = visit(child, own * sigma[a].value, other);
                    value.add(sigma[a] * values[child]);
                }
                if(locks[group].has_value()) return value.result();
                const auto baseline = values[node.edges.front().child];
                for(std::size_t a = 1; a < sigma.size(); ++a) { differences[group][a].add(other * (values[node.edges[a].child] - baseline)); }
                const bool first_member = tree.groups[group].members.front() == id;
                if(first_member) {
                    for(std::size_t a = 0; a < sigma.size(); ++a) { average[group][a] += avg_weight * own * sigma[a].value; }
                }
                return value.result();
            }

            void accumulate_regrets() {
                std::optional<detail::ExactRegret> exact;
                for(const auto group: tree.player_groups[player]) {
                    if(locks[group] || tree.groups[group].actions == 1) continue;
                    const auto &sigma = policy[group];
                    auto &sums = differences[group];
                    RegretSum mixed;
                    for(std::size_t a = 1; a < sums.size(); ++a) mixed.add(sigma[a] * sums[a].result());
                    const auto mean = mixed.result();
                    // The active action of a pure policy has exactly zero regret.
                    const auto pure = std::find_if(sigma.begin(), sigma.end(), [](const auto &p) { return p.point(1); });
                    bool ambiguous = false;
                    const auto increment = [&](std::size_t a) { return sigma.begin() + a == pure ? RegretBounds{} : sums[a].result() - mean; };
                    for(std::size_t a = 0; a < sums.size(); ++a) {
                        if(increment(a).ambiguous()) {
                            ambiguous = true;
                            break;
                        }
                    }
                    if(ambiguous) {
                        if(!exact) exact.emplace(tree.game, profile, tree.groups_by_node, chance.parents, chance.root_weight_factors, player, tree.utility_scales[player]);
                        const auto resolved = exact->increments(tree.groups[group].members);
                        for(std::size_t a = 0; a < sums.size(); ++a) regrets[group][a] += resolved[a];
                    } else {
                        for(std::size_t a = 0; a < sums.size(); ++a) regrets[group][a] += increment(a).value;
                    }
                    std::fill(sums.begin(), sums.end(), RegretSum{});
                }
            }
        };

        void post_iteration_regrets(Regrets &regrets, const LockedTable &locks, const Round &round) {
            if(round.positive == 1 && round.negative == 1) return;
            for(std::size_t g = 0; g < regrets.size(); ++g) {
                if(locks[g]) continue;
                for(auto &r: regrets[g]) r = round.finish(r);
            }
        }

        struct BestResponse {
            const Tree &tree;
            const Profile &profile;
            const LockedTable *locks;
            std::size_t player;
            std::vector<double> counterfactual;
            std::vector<double> cached_values;
            std::vector<std::size_t> chosen_actions;

            double run() {
                counterfactual[tree.game.root] = 1;
                for(const auto id: tree.preorder) {
                    const auto &node = tree.game.nodes[id];
                    for(std::size_t a = 0; a < node.edges.size(); ++a) {
                        const auto &edge = node.edges[a];
                        double reach = counterfactual[id];
                        if(node.kind == NodeKind::chance) reach *= tree.chance(id, edge);
                        if(node.kind == NodeKind::decision && node.player != player) { reach *= profile[tree.groups_by_node[id]][a]; }
                        counterfactual[edge.child] = reach;
                    }
                }
                const auto &player_groups = tree.player_groups[player];
                for(auto it = player_groups.rbegin(); it != player_groups.rend(); ++it) {
                    const auto group = *it;
                    if(locks && (*locks)[group].has_value()) continue;
                    const auto &info = tree.groups[group];
                    double best = -std::numeric_limits<double>::infinity();
                    for(std::size_t a = 0; a < info.actions; ++a) {
                        double utility = 0;
                        for(const auto member: info.members) {
                            const auto next = tree.game.nodes[member].edges[a].child;
                            utility += counterfactual[member] * value(next);
                        }
                        if(utility > best) {
                            best = utility;
                            chosen_actions[group] = a;
                        }
                    }
                }
                return value(tree.game.root);
            }

            double value(std::size_t id) {
                auto &cached = cached_values[id];
                if(!std::isnan(cached)) return cached;
                const auto &node = tree.game.nodes[id];
                if(node.kind == NodeKind::terminal) return cached = tree.utility(node, player);
                if(node.kind == NodeKind::decision && node.player == player) {
                    const auto group = tree.groups_by_node[id];
                    if(locks && (*locks)[group].has_value()) {
                        cached = 0;
                        const auto &fixed = *(*locks)[group];
                        for(std::size_t a = 0; a < node.edges.size(); ++a) { cached += fixed[a] * value(node.edges[a].child); }
                        return cached;
                    }
                    return cached = value(node.edges[chosen_actions[group]].child);
                }
                cached = 0;
                for(std::size_t a = 0; a < node.edges.size(); ++a) {
                    const auto &edge = node.edges[a];
                    const double p = node.kind == NodeKind::chance ? tree.chance(id, edge) : profile[tree.groups_by_node[id]][a];
                    cached += p * value(edge.child);
                }
                return cached;
            }
        };

        double unscale(double value, double scale) { return std::clamp(value, -1.0, 1.0) * scale; }

        double expected_value(const Tree &tree, const Profile &profile, std::size_t player, std::vector<double> &values) {
            for(auto it = tree.preorder.rbegin(); it != tree.preorder.rend(); ++it) {
                const auto id = *it;
                const auto &node = tree.game.nodes[id];
                if(node.kind == NodeKind::terminal) {
                    values[id] = tree.utility(node, player);
                    continue;
                }
                values[id] = 0;
                for(std::size_t a = 0; a < node.edges.size(); ++a) {
                    const auto &edge = node.edges[a];
                    values[id] += values[edge.child] * (node.kind == NodeKind::chance ? tree.chance(id, edge) : profile[tree.groups_by_node[id]][a]);
                }
            }
            return values[tree.game.root];
        }

        std::vector<double> profile_reach(const Tree &tree, const Profile &profile) {
            std::vector<double> reach(tree.game.nodes.size());
            reach[tree.game.root] = 1;
            for(const auto id: tree.preorder) {
                const auto &node = tree.game.nodes[id];
                for(std::size_t a = 0; a < node.edges.size(); ++a) {
                    const auto &edge = node.edges[a];
                    const auto probability = node.kind == NodeKind::chance ? tree.chance(id, edge) : profile[tree.groups_by_node[id]][a];
                    reach[edge.child] = reach[id] * probability;
                }
            }
            return reach;
        }

        void report_information_sets(const Tree &tree, std::size_t player, const std::vector<double> &reach, const BestResponse &values, std::vector<InformationSetEvaluation> &reports) {
            for(const auto group: tree.player_groups[player]) {
                const auto &info = tree.groups[group];
                const auto &node = tree.game.nodes[info.members.front()];
                auto &report = reports[group];
                report.player = player;
                report.information_set = node.information_set;
                report.action_evs.resize(info.actions);
                double total = 0;
                for(const auto id: info.members) {
                    total += reach[id];
                    report.counterfactual_reach += values.counterfactual[id];
                }
                report.reach = std::min(total, 1.0);
                report.counterfactual_reach = std::min(report.counterfactual_reach, 1.0);
                if(total == 0) continue;
                for(std::size_t a = 0; a < info.actions; ++a) {
                    double expected = 0;
                    for(const auto id: info.members) {
                        const auto child = tree.game.nodes[id].edges[a].child;
                        expected += (reach[id] / total) * values.cached_values[child];
                    }
                    report.action_evs[a] = unscale(expected, tree.utility_scales[player]);
                }
            }
        }

        Evaluation evaluate_profile(const Tree &tree, const Profile &profile, const LockedTable &locks, std::size_t locked_count, PlayerWorkers &workers) {
            const auto nodes = tree.game.nodes.size();
            const auto players = tree.game.players;
            Evaluation out{std::vector<double>(players), std::vector<double>(players), 0, std::vector<InformationSetEvaluation>(tree.groups.size()), std::vector<double>(players), 0, locked_count};
            const auto reach = profile_reach(tree, profile);
            std::vector<long double> improvement(players);
            std::vector<long double> constrained_improvement(players);
            workers.run([&](std::size_t, std::size_t player) {
                double best;
                double constrained_best;
                double value;
                if(!tree.player_groups[player].empty()) {
                    BestResponse br{tree, profile, nullptr, player, std::vector<double>(nodes), std::vector<double>(nodes, std::numeric_limits<double>::quiet_NaN()), std::vector<std::size_t>(tree.groups.size())};
                    best = br.run();
                    value = expected_value(tree, profile, player, br.cached_values);
                    report_information_sets(tree, player, reach, br, out.information_sets);
                    if(locked_count > 0) {
                        BestResponse cbr{tree, profile, &locks, player, std::vector<double>(nodes), std::vector<double>(nodes, std::numeric_limits<double>::quiet_NaN()), std::vector<std::size_t>(tree.groups.size())};
                        constrained_best = cbr.run();
                    } else {
                        constrained_best = best;
                    }
                } else {
                    std::vector<double> values(nodes);
                    best = constrained_best = value = expected_value(tree, profile, player, values);
                }
                const auto scale = tree.utility_scales[player];
                out.utilities[player] = unscale(value, scale);
                out.best_response_utilities[player] = unscale(best, scale);
                out.constrained_best_response_utilities[player] = unscale(constrained_best, scale);
                improvement[player] = std::max(0.0L, static_cast<long double>(best) - value) * scale;
                constrained_improvement[player] = std::max(0.0L, static_cast<long double>(constrained_best) - value) * scale;
            });
            const auto total = std::accumulate(improvement.begin(), improvement.end(), 0.0L);
            const auto constrained_total = std::accumulate(constrained_improvement.begin(), constrained_improvement.end(), 0.0L);
            if(total > std::numeric_limits<double>::max() || constrained_total > std::numeric_limits<double>::max()) { throw std::overflow_error("NashConv exceeds the representable utility range"); }
            out.nash_conv = static_cast<double>(total);
            out.constrained_nash_conv = locked_count > 0 ? static_cast<double>(constrained_total) : out.nash_conv;
            return out;
        }

        Profile parse_profile(const Tree &tree, const std::vector<StrategyRow> &rows) {
            if(rows.size() != tree.groups.size()) { throw std::invalid_argument("strategy must contain every information set exactly once"); }
            Profile result(rows.size());
            for(const auto &row: rows) {
                const auto entry = tree.group_ids.find({row.player, row.information_set});
                if(entry == tree.group_ids.end()) throw std::invalid_argument("unknown strategy information set");
                const auto group = entry->second;
                if(!result[group].empty() || row.probabilities.size() != tree.groups[group].actions) { throw std::invalid_argument("duplicate strategy row or incorrect action count"); }
                if(!row.actions.empty()) {
                    const auto &edges = tree.game.nodes[tree.groups[group].members.front()].edges;
                    if(!std::equal(row.actions.begin(), row.actions.end(), edges.begin(), edges.end(), [](const std::string &label, const Edge &edge) { return label == edge.action; })) {
                        throw std::invalid_argument("strategy action labels must match the game's edge order");
                    }
                }
                for(const auto p: row.probabilities) {
                    if(!probability(p)) throw std::invalid_argument("invalid strategy probability");
                }
                const auto total = std::accumulate(row.probabilities.begin(), row.probabilities.end(), 0.0);
                if(std::abs(total - 1) > probability_tolerance) { throw std::invalid_argument("strategy probabilities must sum to one"); }
                result[group].resize(row.probabilities.size());
                normalize(row.probabilities, result[group]);
            }
            return result;
        }

    } // namespace

    SolveResult detail::solve_with_deal_weights(const Game &game, const SolveOptions &options, const std::vector<double> &root_weight_factors) {
        const Tree tree(game, options, true);
        std::size_t locked_count = 0;
        const auto locks = parse_locks(tree, options.locks, locked_count);
        const auto lanes = lanes_for(tree, options);
        auto profile = zero_profile(tree);
        auto regret = zero_profile<long double>(tree);
        auto average = zero_profile(tree);
        std::vector<std::size_t> active_players;
        for(std::size_t player = 0; player < game.players; ++player) {
            if(!tree.player_groups[player].empty()) active_players.push_back(player);
        }
        if(!active_players.empty()) {
            const TrainingChance training_chance(game, root_weight_factors);
            auto policy = zero_profile<RegretBounds>(tree);
            auto differences = zero_profile<RegretSum>(tree);
            const auto bounded_lanes = std::max<std::size_t>(1, 64'000'000 / sizeof(RegretBounds) / game.nodes.size());
            const auto training_lanes = std::min({lanes, active_players.size(), bounded_lanes});
            PlayerWorkers training_workers(training_lanes, active_players.size());
            std::vector<std::vector<RegretBounds>> scratch(training_lanes, std::vector<RegretBounds>(game.nodes.size()));
            for(std::size_t iteration = 0; iteration < options.iterations; ++iteration) {
                const auto round = round_for(options.algorithm, iteration + 1);
                for(std::size_t group = 0; group < profile.size(); ++group) {
                    if(locks[group]) profile[group] = *locks[group];
                    else normalize(regret[group], profile[group]);
                    for(std::size_t a = 0; a < profile[group].size(); ++a) { policy[group][a] = RegretBounds(profile[group][a]); }
                    detail::normalize_bounds(policy[group]);
                }
                training_workers.run([&](std::size_t lane, std::size_t index) {
                    CfrPass pass{tree, training_chance, profile, policy, locks, regret, differences, average, scratch[lane], active_players[index], round.average_weight};
                    pass.visit(game.root, 1, RegretBounds(1));
                    pass.accumulate_regrets();
                });
                post_iteration_regrets(regret, locks, round);
            }
        }
        PlayerWorkers workers(lanes, game.players);
        for(std::size_t group = 0; group < profile.size(); ++group) {
            if(locks[group]) profile[group] = *locks[group];
            else normalize(average[group], profile[group]);
        }
        SolveResult result;
        result.threads_used = lanes;
        result.nodes = game.nodes.size();
        result.evaluation = evaluate_profile(tree, profile, locks, locked_count, workers);
        result.strategy.reserve(tree.groups.size());
        for(std::size_t group = 0; group < tree.groups.size(); ++group) {
            const auto &source = game.nodes[tree.groups[group].members.front()];
            std::vector<std::string> labels;
            if(!source.edges.front().action.empty()) {
                for(const auto &edge: source.edges) labels.push_back(edge.action);
            }
            result.strategy.push_back({source.player, source.information_set, std::move(profile[group]), std::move(labels)});
        }
        return result;
    }

    SolveResult solve(const Game &game, const SolveOptions &options) { return detail::solve_with_deal_weights(game, options, {}); }

    Evaluation evaluate(const Game &game, const std::vector<StrategyRow> &strategy, const SolveOptions &options) {
        const Tree tree(game, options, false);
        std::size_t locked_count = 0;
        const auto locks = parse_locks(tree, options.locks, locked_count);
        const auto profile = parse_profile(tree, strategy);
        PlayerWorkers workers(lanes_for(tree, options), game.players);
        return evaluate_profile(tree, profile, locks, locked_count, workers);
    }

} // namespace gto
