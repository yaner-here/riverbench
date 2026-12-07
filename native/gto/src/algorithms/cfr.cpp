/**
 * @file cfr.cpp
 * @brief Vanilla counterfactual regret minimization for a poker spot.
 *
 * make_cfr() creates the full-tree engine. It alternates seat updates, keeps
 * signed cumulative regrets, and averages each seat's policy with its own
 * reach and unit weight per round.
 *
 * cfr_backend() also supports external sampling. It samples chance and
 * opponent actions and visits every action of the updating player. Both the
 * general spot and the six-player preflop opening use the vanilla update.
 *
 * RIVER_CFR_DYNAMICS enables a simultaneous-update diagnostic that records
 * regret, policy evaluation, and the mean EV of the per-round joint policies.
 */

#include "internal.hpp"
#include "spot/dealer.hpp"
#include "spot/solve.hpp"
#include <deque>
#include <ranges>
#ifdef RIVER_CFR_DYNAMICS
#include <functional>
#endif

namespace riverbench::solver::impl {
    namespace {

        template<class Input, class Output> void regret_match(const Input *weights, Output *policy, std::size_t count) {
            using Sum = std::common_type_t<Input, double>;
            Sum total = 0;
            for(std::size_t a = 0; a < count; ++a) total += std::max(Input{0}, weights[a]);
            for(std::size_t a = 0; a < count; ++a) policy[a] = static_cast<Output>(total > 0 ? std::max(Input{0}, weights[a]) / total : 1. / count);
        }

        using Values = std::array<double, 10>;
        constexpr int none = -1;
        constexpr size_t early_stop_first_round = 20, early_stop_interval = 10;
        struct Path {
            int parent;
            std::variant<PlayedAction, DealCards> step;
            size_t depth;
        };
        struct Edge {
            int child;
            Mask cards = 0;
        };
        struct Node {
            enum Kind { terminal, chance, choice } kind = terminal;
            int path = 0, actor = none, info = none, table_id = none;
            std::vector<Edge> edges;
            std::vector<Action> actions;
            std::vector<int> by_hand; // Compact policy lookup for live hands at the public node
            Mask board = 0;
        };
        struct Decision {
            int path, seat, hand;
            bool locked = false;
            std::vector<Action> actions;
            Vec policy = Vec(actions.size(), 1. / actions.size());
            Vec delta = Vec(actions.size()); // Counterfactual advantages of the current pass.
            Vec regret = Vec(actions.size()), average = Vec(actions.size());
            double own_reach = 1;
            int own_parent = none, own_action = none;
        };
        struct EvaluationInfo {
            Vec policy, action_ev, br;
            double reach = 0, cf = 0, equity = 0;
            int parent_info = none, parent_action = none;
        };
        struct EvaluationPass {
            bool collect_strategy;
            std::vector<EvaluationInfo> rows;
            Values br_root{};
            Evaluation result{};
        };
        struct Last {
            int info = none, action = none;
        };
        struct Engine final: ExactSession {
#ifdef RIVER_CFR_DYNAMICS
            bool diagnostic_joint_profile = false;
            std::array<long double, 10> joint_sum{};
#endif

            const Problem &p;
            const SolveOptions &o;
            size_t n, cells = 0;
            SolveWork meter;
            Showdown showdown;
            std::vector<int> training_seats;
            CfrUpdate cfr_update = CfrUpdate::simultaneous;
            int updating_seat = none;
            std::vector<int> roots;
            std::vector<Node> nodes;
            bool independent_policy_solved = false;
            std::optional<EvaluationPass> final_checkpoint;
            std::vector<Path> paths{
                {none, DealCards{}, 0}
            };
            std::map<std::pair<int, std::string>, int> path_ids;
            std::vector<Decision> infos;
            std::map<std::tuple<int, int, int>, int> info_ids;
            std::vector<bool> locks_used;
            std::vector<std::string> lock_paths;
            StopReason stop_reason = StopReason::iteration_limit;
            size_t iterations_completed = 0, training_iterations = 0;
            bool can_stop_between_rounds = false;

            void select_update_schedule() {
#ifdef RIVER_CFR_DYNAMICS
                if(diagnostic_joint_profile) {
                    training_seats.push_back(none);
                    return;
                }
#endif
                collect_training_seats();
                if(training_seats.empty()) training_seats.push_back(0);
                cfr_update = CfrUpdate::alternating;
                can_stop_between_rounds = true;
            }
            void accumulate_average(double weight) {
                for(auto &row: infos) {
                    if(updating_seat != none && updating_seat != row.seat) continue;
                    if(row.own_parent != none) {
                        const auto &parent = infos[row.own_parent];
                        row.own_reach = parent.own_reach * parent.policy[row.own_action];
                    }
                    if(row.locked) continue;
                    for(auto [average, probability]: std::views::zip(row.average, row.policy)) average += weight * row.own_reach * probability;
                }
            }
            void update_policy() {
                for(auto &row: infos) {
                    if(row.locked || (updating_seat != none && row.seat != updating_seat)) continue;
                    for(auto [regret, delta]: std::views::zip(row.regret, row.delta)) {
                        regret += delta;
                        delta = 0;
                    }
                    regret_match(row.regret.data(), row.policy.data(), row.policy.size());
                }
            }
            std::size_t step(std::size_t count) override {
                const auto target = iterations_completed + std::min(count, training_iterations - iterations_completed);
                while(iterations_completed < target && !done()) {
                    const auto before = meter.count;
                    for(int seat: training_seats) {
                        updating_seat = seat;
                        pass();
                        if(iterations_completed == 0 && !independent_policy_solved && (cfr_update != CfrUpdate::alternating || training_seats.size() <= 1)) record_independent_best_policy();
                        if(independent_policy_solved) continue;
                        accumulate_average(1.0);
                        update_policy();
                    }
                    updating_seat = none;
                    ++iterations_completed;
                    if(meter.progress) report_pass_progress(0);
                    check_target(meter.count - before);
                }
                return iterations_completed;
            }

            bool done() const override { return iterations_completed == training_iterations; }
            Engine(const Problem &problem, const SolveOptions &options, FullTreeProgress progress);
            History history(int path) const;
            int extend(int parent, const std::variant<PlayedAction, DealCards> &step);
            int info_for(int path, int seat, int hand, const std::vector<Action> &actions);
            int build(const Table &t, int path, int world, History &h);
            void add_evaluation_rows(EvaluationPass &evaluation) const;
            Values traverse(int id, int wi, double chance, Values &reach, std::array<Last, 10> &last, EvaluationPass *evaluation);
            void report_pass_progress(size_t completed_worlds);
            Values pass(EvaluationPass *evaluation = nullptr);
            bool has_free_choice(const Node &node) const;
            void collect_training_seats();
            void prepare();
            void check_target(std::uint64_t iteration_work);
            void record_independent_best_policy();
            EvaluationPass evaluate(bool collect_strategy);
            SolveResult finalize() override;
        };

        Engine::Engine(const Problem &problem, const SolveOptions &options, FullTreeProgress progress): p(problem), o(options), n(p.seats.size()), meter{options.budget, progress}, showdown(problem, options, meter), locks_used(p.locks.size()) {
            lock_paths = p.locks | std::views::transform([](const NodeLock &lock) { return history_key(lock.history); }) | std::ranges::to<std::vector>();
        }

        History Engine::history(int path) const {
            History h(paths[path].depth);
            while(path != 0) {
                h[paths[path].depth - 1] = paths[path].step;
                path = paths[path].parent;
            }
            return h;
        }

        int Engine::extend(int parent, const std::variant<PlayedAction, DealCards> &step) {
            std::string key;
            if(auto a = std::get_if<PlayedAction>(&step)) key = std::to_string(a->seat) + ":" + action_key(a->action);
            else key = "d" + hand_key(std::get<DealCards>(step).cards);
            auto it = path_ids.emplace(std::make_pair(parent, key), int(paths.size()));
            if(it.second) paths.push_back({parent, step, paths[parent].depth + 1});
            return it.first->second;
        }

        int Engine::info_for(int path, int seat, int hand, const std::vector<Action> &actions) {
            auto inserted = info_ids.emplace(std::make_tuple(path, seat, hand), int(infos.size()));
            if(!inserted.second) return inserted.first->second;
            auto count = actions.size();
            cells += count;
            SolveWork::limit(cells, o.budget.max_policy_cells, "policy cells");
            auto &info = infos.emplace_back(path, seat, hand, false, actions);
            if(!p.locks.empty()) {
                auto hist = history_key(history(path));
                for(size_t k = 0; k < p.locks.size(); ++k) {
                    auto &l = p.locks[k];
                    if(l.seat != size_t(seat) || lock_paths[k] != hist || (l.hand && hand_key(*l.hand) != hand_key(p.seats[seat].range[hand].cards))) continue;
                    require(!info.locked, "overlapping locks");
                    info.locked = true;
                    locks_used[k] = true;
                    std::fill(info.policy.begin(), info.policy.end(), 0);
                    std::set<int> used;
                    for(auto &z: l.actions) {
                        auto a = std::find_if(actions.begin(), actions.end(), [&](auto x) { return same(x, z.action); });
                        require(a != actions.end() && std::isfinite(z.probability) && z.probability >= 0 && z.probability <= 1, "invalid locked choice");
                        int i = int(a - actions.begin());
                        require(used.insert(i).second, "duplicate locked action");
                        info.policy[i] = z.probability;
                    }
                    require(std::abs(std::accumulate(info.policy.begin(), info.policy.end(), 0.) - 1) < 1e-9, "locked probabilities must sum to one");
                }
            }
            return inserted.first->second;
        }

        int Engine::build(const Table &t, int path, int world, History &h) {
            meter.tick();
            SolveWork::limit(h.size(), o.budget.max_depth, "depth");
            SolveWork::limit(nodes.size() + 1, o.budget.max_nodes, "nodes");
            int id = int(nodes.size());
            nodes.emplace_back();
            nodes[id].path = path;
            nodes[id].board = mask(t.s.board);
            if(auto terminal = showdown.terminal(t)) {
                nodes[id].table_id = *terminal;
                return id;
            }
            auto branch = [&](Table &child, const auto &step, Mask bits) {
                int next_path = extend(path, step);
                h.emplace_back(step);
                int child_id = build(child, next_path, world, h);
                h.pop_back();
                nodes[id].edges.push_back({child_id, bits});
            };
            if(t.s.actor) {
                int actor = int(*t.s.actor);
                nodes[id].kind = Node::choice;
                nodes[id].actor = actor;
                auto menu = actions(p, t, h);
                nodes[id].actions = menu;
                if(world != none) nodes[id].info = info_for(path, actor, showdown.worlds[world].hands[actor], menu);
                else nodes[id].by_hand.resize(p.seats[actor].range.size(), none);
                for(auto a: menu) {
                    Table child = t;
                    act(p, child, a);
                    branch(child, PlayedAction{size_t(actor), a}, 0);
                }
            } else {
                nodes[id].kind = Node::chance;
                Mask eligible = showdown.deck & ~nodes[id].board;
                if(world != none) eligible &= ~showdown.worlds[world].holes;
                for_each_runout(eligible, t.s.board.empty() ? 3 : 1, [&](const Cards &cards, Mask added) {
                    if(world == none && std::none_of(showdown.worlds.begin(), showdown.worlds.end(), [&](auto &w) { return !(w.holes & (nodes[id].board | added)); })) return;
                    Table child = t;
                    deal(p, child, cards);
                    branch(child, DealCards{cards}, added);
                });
            }
            return id;
        }

        void Engine::add_evaluation_rows(EvaluationPass &evaluation) const {
            while(evaluation.rows.size() < infos.size()) {
                const auto &info = infos[evaluation.rows.size()];
                auto &row = evaluation.rows.emplace_back();
                row.policy = info.policy;
                if(!info.locked && !independent_policy_solved) regret_match(info.average.data(), row.policy.data(), row.policy.size());
                row.br.resize(info.actions.size());
                if(evaluation.collect_strategy) row.action_ev.resize(info.actions.size());
            }
        }

        // Weight by chance and opponents' reach. The responding player's own
        // sequence is free, including actions assigned zero by its current policy.

        Values Engine::traverse(int id, int wi, double chance, Values &reach, std::array<Last, 10> &last, EvaluationPass *evaluation) {
            meter.tick();
            auto &node = nodes[id];
            if(node.kind == Node::terminal) {
                auto v = showdown.payoff(node.table_id, wi);
                if(evaluation) {
                    for(size_t s = 0; s < n; ++s) {
                        double weight = chance;
                        for(size_t j = 0; j < n; ++j)
                            if(j != s) weight *= reach[j];
                        auto l = last[s];
                        if(l.info == none) evaluation->br_root[s] += weight * v[s];
                        else evaluation->rows[l.info].br[l.action] += weight * v[s];
                    }
                }
                return v;
            }
            Values v{};
            if(node.kind == Node::chance) {
                size_t count = 0;
                for(auto &e: node.edges)
                    if(!(showdown.worlds[wi].holes & e.cards)) ++count;
                for(auto &e: node.edges)
                    if(!(showdown.worlds[wi].holes & e.cards)) {
                        auto child = traverse(e.child, wi, chance / count, reach, last, evaluation);
                        if(updating_seat != none) v[updating_seat] += child[updating_seat] / count;
                        else
                            for(size_t s = 0; s < n; ++s) v[s] += child[s] / count;
                    }
                return v;
            }
            int s = node.actor, info = node.info;
            if(info == none) {
                int &slot = node.by_hand[showdown.worlds[wi].hands[s]];
                if(slot == none) slot = info_for(node.path, s, showdown.worlds[wi].hands[s], node.actions);
                info = slot;
            }
            auto old = last[s];
            double own = reach[s], cf = chance;
            for(size_t j = 0; j < n; ++j)
                if(int(j) != s) cf *= reach[j];
            // infos may grow during shared-tree discovery. Keep only indices over recursion.
            if(evaluation) {
                if(size_t(info) >= evaluation->rows.size()) add_evaluation_rows(*evaluation);
                auto &row = evaluation->rows[info];
                row.parent_info = old.info;
                row.parent_action = old.action;
                if(evaluation->collect_strategy) {
                    row.cf += cf;
                    row.reach += cf * own;
                    if(o.mode == Mode::compact && cf * own > 0 && (!o.initial_street_only || node.board == showdown.root_board)) row.equity += cf * own * showdown.equity(wi, node.board, s);
                }
            }
            const bool update = !evaluation && !independent_policy_solved && !infos[info].locked && (updating_seat == none || updating_seat == s);
            if(!evaluation && iterations_completed == 0) {
                infos[info].own_parent = old.info;
                infos[info].own_action = old.action;
            }
            double first_action_value = 0, mean_difference = 0;
            for(size_t a = 0; a < node.edges.size(); ++a) {
                double policy = evaluation ? evaluation->rows[info].policy[a] : infos[info].policy[a];
                reach[s] = own * policy;
                last[s] = {info, int(a)};
                auto child = traverse(node.edges[a].child, wi, chance, reach, last, evaluation);
                if(updating_seat != none) v[updating_seat] += policy * child[updating_seat];
                else
                    for(size_t j = 0; j < n; ++j) v[j] += policy * child[j];
                if(evaluation) {
                    if(evaluation->collect_strategy) evaluation->rows[info].action_ev[a] += cf * own * child[s];
                } else if(update) {
                    // Center before accumulating over worlds with different reach weights.
                    if(a == 0) first_action_value = child[s];
                    const double difference = child[s] - first_action_value;
                    infos[info].delta[a] += cf * difference;
                    mean_difference += policy * difference;
                }
            }
            if(update)
                for(auto &x: infos[info].delta) x -= cf * mean_difference;
            reach[s] = own;
            last[s] = old;
            return v;
        }

        void Engine::report_pass_progress(size_t completed_worlds) {
            // Each pass visits every compatible deal. Include the final evaluation pass.
            const double completed = double(iterations_completed) * showdown.worlds.size() + completed_worlds;
            const double total = (double(training_iterations) + 1) * showdown.worlds.size();
            meter.report(showdown.integrated_checkdown() ? SolveWork::payoffs_ready : SolveWork::tree_ready, 100, completed, total);
        }

        Values Engine::pass(EvaluationPass *evaluation) {
            Values value{}, reach;
            reach.fill(1);
            std::array<Last, 10> last{};
            for(size_t w = 0; w < showdown.worlds.size(); ++w) {
                showdown.populate_river_world(w);
                auto child = traverse(roots[w], int(w), showdown.worlds[w].prior, reach, last, evaluation);
                if(evaluation)
                    for(size_t s = 0; s < n; ++s) value[s] += showdown.worlds[w].prior * child[s];
#ifdef RIVER_CFR_DYNAMICS
                else if(diagnostic_joint_profile)
                    for(size_t s = 0; s < n; ++s) joint_sum[s] += static_cast<long double>(showdown.worlds[w].prior) * child[s];
#endif
                if(meter.progress && (!evaluation || evaluation->collect_strategy) && w + 1 < showdown.worlds.size()) report_pass_progress(w + 1);
            }
            showdown.finish_river_pass();
            return value;
        }

        bool Engine::has_free_choice(const Node &node) const {
            if(p.locks.empty()) return true;
            if(node.info != none) return !infos[node.info].locked;
            // Shared full-tree nodes (river or collapsed checkdown) are reachable
            // for every legal private deal. Preserve lazy info discovery order.
            const auto hist = history_key(history(node.path));
            std::set<std::string> locked_hands;
            for(size_t k = 0; k < p.locks.size(); ++k) {
                const auto &lock = p.locks[k];
                if(lock.seat != size_t(node.actor) || lock_paths[k] != hist) continue;
                if(!lock.hand) return false;
                locked_hands.insert(hand_key(*lock.hand));
            }
            if(locked_hands.empty()) return true;
            const auto &range = p.seats[node.actor].range;
            return std::any_of(showdown.worlds.begin(), showdown.worlds.end(), [&](const PrivateDeal &world) { return !locked_hands.contains(hand_key(range[world.hands[node.actor]].cards)); });
        }

        void Engine::collect_training_seats() {
            std::array<bool, 10> strategic{};
            for(const auto &node: nodes) {
                if(node.kind != Node::choice || node.edges.size() < 2 || strategic[node.actor]) continue;
                if(has_free_choice(node)) strategic[node.actor] = true;
            }
            for(size_t seat = 0; seat < n; ++seat)
                if(strategic[seat]) training_seats.push_back(int(seat));
        }

        void Engine::prepare() {
            validate(p);
            require(o.mode == Mode::full_tree || o.mode == Mode::compact, "unknown mode");
            auto t = table(p);
            if(o.mode == Mode::compact) fail(ErrorCode::unsupported_mode, "compact needs a postflop spot with exactly two unfolded seats and CFR+ or DCFR");
            if(!p.state.actor) fail(ErrorCode::no_pending_decision, "no pending decision");
            require(o.budget.iterations > 0 && o.budget.threads > 0, "iterations and threads must be positive");
            if(o.target_nash_conv) require(std::isfinite(*o.target_nash_conv) && *o.target_nash_conv >= 0, "NashConv target must be finite and non-negative");
            require(!o.checkdown_exact || !o.checkdown_samples, "checkdown_exact and checkdown_samples are mutually exclusive");
            require(o.checkdown_samples <= 128, "checkdown sample limit is 128");
            require(!showdown.integrated_checkdown() || showdown.can_collapse_checkdown(), "integrated checkdown requires an initial-street solve with no future betting or future locks");
            training_iterations = o.budget.iterations;
            for(auto &s: p.seats) {
                if(o.mode == Mode::compact && s.folded) require(s.range.size() <= 1, "compact folded seat may hold only fixed dead cards");
                else if(!s.folded) require(!s.range.empty(), "missing hand range");
            }
            showdown.prepare_deals();
            roots.resize(showdown.worlds.size());
            History h;
            const bool shared_tree = p.state.board.size() == 5 || o.mode == Mode::compact || !showdown.fixed_checkdown.empty() || showdown.integrated_checkdown();
            if(shared_tree) {
                std::ranges::fill(roots, build(t, 0, none, h));
                if(meter.progress) meter.report(SolveWork::deals_ready, SolveWork::tree_ready, 1, 1);
            } else {
                for(size_t i = 0; i < showdown.worlds.size(); ++i) {
                    roots[i] = build(t, 0, int(i), h);
                    if(meter.progress) meter.report(SolveWork::deals_ready, SolveWork::tree_ready, i + 1, showdown.worlds.size());
                }
            }
            showdown.prepare_checkdown();
            select_update_schedule();
            if(p.state.board.size() == 5 && o.mode == Mode::full_tree && !showdown.integrated_checkdown()) showdown.prepare_river_payoffs(training_seats.size() + 1, nodes.size());
            const bool limit_to_complete_rounds = can_stop_between_rounds;
            if(o.budget.max_work && (limit_to_complete_rounds || showdown.integrated_checkdown())) {
                // A traversal visits each private tree once, or the shared tree
                // once per legal deal. Leave one complete traversal for reporting.
                const size_t copies = shared_tree ? showdown.worlds.size() : 1;
                const auto passes = (*o.budget.max_work - meter.count) / nodes.size() / copies;
                if(passes <= training_seats.size()) fail(ErrorCode::budget_exceeded, "work budget cannot fit training and evaluation");
                const auto affordable = (passes - 1) / training_seats.size();
                if(!limit_to_complete_rounds && o.checkdown_exact && affordable < training_iterations && !o.target_nash_conv) fail(ErrorCode::budget_exceeded, "work budget cannot fit requested exact-checkdown training iterations");
                const bool limit_rounds = limit_to_complete_rounds ? !o.target_nash_conv : bool(o.checkdown_samples);
                if(limit_rounds && affordable < training_iterations) training_iterations = static_cast<size_t>(affordable);
                if(training_iterations < o.budget.iterations) stop_reason = StopReason::work_budget;
            }
        }

        void Engine::check_target(std::uint64_t iteration_work) {
            if(!o.target_nash_conv || iterations_completed >= training_iterations) return;
            const bool scheduled = iterations_completed >= early_stop_first_round && (iterations_completed - early_stop_first_round) % early_stop_interval == 0;
            bool final_attempt = false;
            if(o.budget.max_work) {
                const auto remaining = *o.budget.max_work - meter.count;
                const auto equity = showdown.final_equity_work_bound();
                const auto pass_work = iteration_work / training_seats.size();
                if(remaining < pass_work) return;
                const auto available_passes = (remaining - std::min(remaining, equity)) / pass_work;
                // Reserve one full-policy evaluation. If no further iteration fits,
                // certify this profile now, so a successful solve can reuse it.
                final_attempt = available_passes <= training_seats.size();
                if(!final_attempt) {
                    // With exactly one more round and one reporting pass left,
                    // skip the optional checkpoint and train that round.
                    if(can_stop_between_rounds && available_passes == training_seats.size() + 1) return;
                    // If the full iteration limit still fits, don't spend its last
                    // reserved pass on an optional checkpoint. A larger requested
                    // limit must not prevent an already-attainable target check.
                    const auto remaining_rounds = training_iterations - iterations_completed;
                    const bool limit_fits = remaining_rounds <= (available_passes - 1) / training_seats.size();
                    const bool check_fits = remaining_rounds <= (available_passes - 2) / training_seats.size();
                    if(limit_fits && !check_fits) return;
                }
            }
            if(!scheduled && !final_attempt) return;
            auto checkpoint = evaluate(final_attempt);
            const bool met = checkpoint.result.nash_conv <= *o.target_nash_conv;
            // For a solve that stops between complete rounds, the final
            // checkpoint already contains the strategy to return.
            if(met || (final_attempt && can_stop_between_rounds)) {
                if(final_attempt) final_checkpoint = std::move(checkpoint);
                stop_reason = met ? StopReason::target_reached : StopReason::work_budget;
                training_iterations = iterations_completed;
            } else if(final_attempt && *o.budget.max_work - meter.count < iteration_work + iteration_work / training_seats.size()) {
                // Compact equity work can be lower than its conservative bound.
                // Use the actual remaining budget before abandoning another round.
                fail(ErrorCode::budget_exceeded, "work budget cannot reach the requested NashConv target");
            }
        }

        void Engine::record_independent_best_policy() {
            // With fixed opponents and no later free decision on the same path,
            // each decision maximizes its own conditional payoff independently.
            int responder = none;
            for(const auto &row: infos)
                if(!row.locked && row.actions.size() > 1) {
                    if((updating_seat != none && updating_seat != row.seat) || (responder != none && responder != row.seat)) return;
                    responder = row.seat;
                }
            if(responder == none) return;
            std::vector<bool> free_path(paths.size());
            for(const auto &row: infos)
                if(!row.locked && row.actions.size() > 1) free_path[row.path] = true;
            // A path is interned after its parent. Propagate the existence of a
            // free ancestor; bail out if it would influence another free choice.
            for(size_t i = 1; i < paths.size(); ++i)
                if(free_path[paths[i].parent]) {
                    if(free_path[i]) return;
                    free_path[i] = true;
                }
            for(const auto &row: infos)
                if(!row.locked && row.actions.size() > 1)
                    for(double value: row.delta)
                        if(!std::isfinite(value)) return;
            for(auto &row: infos) {
                if(row.locked || row.actions.size() == 1) continue;
                // First-pass counterfactual advantages differ by precisely the
                // action payoff differences times opponents' and chance reach.
                // All deals compatible with this hand/history have been visited.
                const auto best = *std::ranges::max_element(row.delta);
                const auto ties = std::ranges::count(row.delta, best);
                for(auto [probability, delta]: std::views::zip(row.policy, row.delta)) probability = delta == best ? 1. / ties : 0.;
            }
            independent_policy_solved = true;
        }

        EvaluationPass Engine::evaluate(bool collect_strategy) {
            EvaluationPass evaluation{collect_strategy, {}};
            evaluation.rows.reserve(infos.size());
            add_evaluation_rows(evaluation);
            const auto value = pass(&evaluation);
            if(meter.progress && collect_strategy) report_pass_progress(showdown.worlds.size());
            // Each private information set has a unique preceding own action by
            // perfect recall. Aggregate all worlds before selecting a best action.
            auto order = std::views::iota(size_t{0}, infos.size()) | std::ranges::to<std::vector>();
            std::sort(order.begin(), order.end(), [&](auto a, auto b) { return paths[infos[a].path].depth > paths[infos[b].path].depth; });
            for(auto i: order) {
                const auto &row = evaluation.rows[i];
                double best = infos[i].locked ? std::inner_product(row.br.begin(), row.br.end(), row.policy.begin(), 0.) : *std::max_element(row.br.begin(), row.br.end());
                if(row.parent_info == none) evaluation.br_root[infos[i].seat] += best;
                else evaluation.rows[row.parent_info].br[row.parent_action] += best;
            }
            auto &result = evaluation.result;
            result.expected_utility_by_seat.assign(value.begin(), value.begin() + n);
            result.best_response_utility_by_seat.assign(evaluation.br_root.begin(), evaluation.br_root.begin() + n);
            for(size_t s = 0; s < n; ++s) {
                const double gain = evaluation.br_root[s] - value[s];
                // NaN must never turn into a passing checkpoint.
                result.nash_conv += std::isfinite(gain) ? std::max(0., gain) : std::numeric_limits<double>::infinity();
            }
            return evaluation;
        }

        SolveResult Engine::finalize() {
            for(bool b: locks_used) require(b, "lock did not match any decision");
            auto evaluation = final_checkpoint ? std::move(*final_checkpoint) : evaluate(true);
            SolveResult out{};
            out.mode = o.mode;
            out.algorithm = o.algorithm;
            out.iterations_completed = iterations_completed;
            out.cfr_update = cfr_update;
            out.utility_unit = (std::holds_alternative<Icm>(p.utility) || std::holds_alternative<Pko>(p.utility)) ? UtilityUnit::prize : UtilityUnit::chips;
            out.evaluation = std::move(evaluation.result);
            out.stop_reason = stop_reason;
            for(const auto [row, stats]: std::views::zip(infos, evaluation.rows)) {
                auto hist = history(row.path);
                if(o.initial_street_only && std::any_of(hist.begin(), hist.end(), [](auto &e) { return std::holds_alternative<DealCards>(e); })) continue;
                StrategyRow z{
                    {size_t(row.seat), std::move(hist), p.seats[row.seat].range[row.hand].cards},
                    {},
                    stats.reach, stats.cf, {}
                };
                if(o.mode == Mode::compact && stats.reach > 0) z.showdown_equity = stats.equity / stats.reach;
                for(size_t a = 0; a < row.actions.size(); ++a)
                    z.actions.push_back({
                        {row.actions[a], stats.policy[a]},
                        stats.reach > 0 ? std::optional<double>(stats.action_ev[a] / stats.reach) : std::nullopt
                    });
                out.strategy.push_back(std::move(z));
            }
            out.nodes = nodes.size();
            out.joint_hands = showdown.worlds.size();
            out.policy_cells = cells;
            out.work = meter.count;
            return out;
        }

    } // namespace

    std::unique_ptr<ExactSession> make_cfr(const Problem &p, const SolveOptions &options, bool, FullTreeProgress progress) {
        auto engine = std::make_unique<Engine>(p, options, progress);
        engine->prepare();
        return engine;
    }

#ifdef RIVER_CFR_DYNAMICS
    struct DynamicsRow {
        std::size_t seat, depth;
        int parent, parent_action;
        std::vector<double> regret;
    };
    struct DynamicsPoint {
        std::size_t iterations;
        std::uint64_t work;
        Evaluation product;
        std::vector<double> joint_ev;
        std::vector<DynamicsRow> rows;
        std::vector<StrategyRow> strategy;
    };

    static void cfr_dynamics(const Problem &p, const SolveOptions &o, const std::vector<size_t> &checkpoints, std::optional<size_t> dump_at, const std::function<void(const DynamicsPoint &)> &emit) {
        require(o.mode == Mode::full_tree && o.algorithm == Algorithm::cfr && !o.target_nash_conv && p.locks.empty(), "requires full-tree classical CFR, no locks or early stopping");
        require(!checkpoints.empty() && checkpoints.back() == o.budget.iterations, "invalid checkpoint horizon");
        require(checkpoints.front() > 0 && std::adjacent_find(checkpoints.begin(), checkpoints.end(), std::greater_equal<size_t>{}) == checkpoints.end(), "checkpoints must be positive and increasing");
        require(!dump_at || std::binary_search(checkpoints.begin(), checkpoints.end(), *dump_at), "dump checkpoint is missing from the requested checkpoints");
        Engine engine(p, o, nullptr);
        engine.diagnostic_joint_profile = true;
        engine.prepare();
        engine.step(1);
        std::set<int> strategic;
        for(const auto &info: engine.infos)
            if(info.actions.size() > 1) strategic.insert(info.seat);
        require(strategic.size() >= 2 && !engine.independent_policy_solved, "requires multiple freely acting seats");
        for(auto t: checkpoints) {
            require(engine.step(t - engine.iterations_completed) == t, "training budget ended before checkpoint");
            auto profile = engine.evaluate(false);
            DynamicsPoint point{t, engine.meter.count, std::move(profile.result), {}, {}, {}};
            for(size_t s = 0; s < engine.n; ++s) point.joint_ev.push_back(double(engine.joint_sum[s] / t));
            point.rows.reserve(engine.infos.size());
            for(size_t i = 0; i < engine.infos.size(); ++i) {
                const auto &info = engine.infos[i];
                const auto &row = profile.rows[i];
                point.rows.push_back({size_t(info.seat), engine.paths[info.path].depth, row.parent_info, row.parent_action, info.regret});
                if(dump_at == t) {
                    StrategyRow item{
                        {size_t(info.seat), engine.history(info.path), p.seats[info.seat].range[info.hand].cards},
                        {},
                        {},
                        {},
                        {}
                    };
                    for(size_t a = 0; a < info.actions.size(); ++a)
                        item.actions.push_back({
                            {info.actions[a], row.policy[a]},
                            {}
                        });
                    point.strategy.push_back(std::move(item));
                }
            }
            emit(point);
        }
    }
#endif
}

namespace riverbench::solver::impl {
    namespace {
        namespace sampling {

            // External-sampling traversal and evaluation for this solver.

            inline std::size_t sample_action(const double *policy, std::size_t count, double draw) {
                std::size_t last_positive = 0;
                for(std::size_t a = 0; a < count; ++a) {
                    if(policy[a] <= 0) continue;
                    last_positive = a;
                    if((draw -= policy[a]) < 0) break;
                }
                return last_positive;
            }

            // Visit every action of the updating player and compute its strategy-weighted value.
            template<class Visit> double external_action_values(const double *policy, double *values, std::size_t count, Visit visit) {
                double expected = 0;
                for(std::size_t a = 0; a < count; ++a) {
                    values[a] = visit(a);
                    expected += policy[a] * values[a];
                }
                return expected;
            }

            class AverageStrategyPath {
              public:
                explicit AverageStrategyPath(double weight);
                double weight(unsigned seat) const { return own[seat] * inverse_proposal; }
                std::size_t step(unsigned seat, const double *policy, std::size_t count, double draw);

              private:
                std::array<double, 10> own;
                double inverse_proposal;
            };

            AverageStrategyPath::AverageStrategyPath(double weight): inverse_proposal(weight) { own.fill(1); }

            std::size_t AverageStrategyPath::step(unsigned seat, const double *policy, std::size_t count, double draw) {
                const double exploration = .5 / count;
                std::size_t a = 0;
                double proposal = .5 * policy[a] + exploration;
                while(a + 1 < count && (draw -= proposal) >= 0) proposal = .5 * policy[++a] + exploration;
                own[seat] *= policy[a];
                inverse_proposal /= proposal;
                return a;
            }

            struct RegretStamp {
                std::uint64_t iteration = 0;
            };

            class SampledRounds {
              public:
                void next() { ++now.iteration; }
                double weight() const { return 1; }
                void add(float *regrets, const double *values, std::size_t count, double expected, RegretStamp &last) const {
                    for(std::size_t a = 0; a < count; ++a) regrets[a] = static_cast<float>(regrets[a] + (values[a] - expected));
                    last = now;
                }

              private:
                RegretStamp now{};
            };

            using spot::ContinuationCoverage;
            using spot::ModelNashConv;
            using spot::SampledNashConvEstimate;
            using spot::SampledResponseUpperBound;

            using spot::SampledSolveResult;

            inline std::uint64_t response_fit_deals(std::uint64_t training) { return std::clamp<std::uint64_t>(training / 16, 4'096, 131'072); }

            inline std::uint64_t response_validation_deals(std::uint64_t training) { return std::clamp<std::uint64_t>(training / 32, 2'048, 65'536); }

            // Reuse the draw at each public node across the policies compared on this deal.
            inline double response_draw(std::uint64_t seed, std::size_t node) {
                auto value = seed + 0x9e3779b97f4a7c15ULL * (std::uint64_t(node) + 1);
                value = (value ^ (value >> 30)) * 0xbf58476d1ce4e5b9ULL;
                value = (value ^ (value >> 27)) * 0x94d049bb133111ebULL;
                return double((value ^ (value >> 31)) >> 11) * 0x1.0p-53;
            }

            template<std::size_t Actions> struct ResponseDecision {
                void observe(const std::array<double, Actions> &values, std::size_t count, double baseline) {
                    for(std::size_t a = 0; a < count; ++a) {
                        const auto delta = values[a] - baseline;
                        gain[a] += delta;
                        squared_gain[a] += delta * delta;
                    }
                    ++observations;
                }

                std::optional<std::size_t> action(std::size_t count) const {
                    if(observations < 4) return {};
                    std::optional<std::size_t> best;
                    double best_gain = 0;
                    for(std::size_t a = 0; a < count; ++a) {
                        // Require the fitted mean gain to exceed one estimated standard error.
                        if(gain[a] > best_gain && gain[a] * gain[a] > squared_gain[a]) {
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

            inline std::optional<SampledNashConvEstimate> combine_response_validation(const std::array<ResponseValidation, 2> &runs, bool iid) {
                const auto count = runs[0].count;
                if(count < 2 || runs[1].count != count) return {};
                SampledNashConvEstimate estimate{(runs[0].mean + runs[1].mean) / 2, {}, count};
                if(iid) {
                    const auto variance = (runs[0].squared_differences + runs[1].squared_differences) / (4. * double(count) * double(count - 1));
                    estimate.standard_error = std::sqrt(std::max(0., variance));
                }
                return estimate;
            }

            namespace general {
                using namespace sampled_spot;

                constexpr unsigned max_actions = 8;
                constexpr double response_confidence = .95;
                using Policy = std::array<double, max_actions>;
                using Weights = std::array<float, max_actions>;
                using Payoffs = std::array<double, max_seats>;
                struct Info {
                    Weights regret{};
                    Policy average{};
                    RegretStamp last_update;
                };

                struct TrainingState {
                    std::unordered_map<std::uint64_t, Info> infos;
                };

                struct Node {
                    unsigned actor = max_seats, street = 0, depth = 0;
                    std::vector<Action> menu;
                    std::vector<std::size_t> children;
                    std::optional<Table> unexpanded;
                    History preflop_path;
                    std::size_t terminal = 0;
                };

                struct ResponseSearch {
                    explicit ResponseSearch(std::size_t max_decisions): max_decisions(max_decisions) {}

                    std::size_t max_decisions;
                    std::uint64_t work_left = 25'000'000;
                    std::unordered_map<std::uint64_t, ResponseDecision<max_actions>> decisions;
                    std::unordered_map<std::uint64_t, std::size_t> edges;
                    std::deque<Node> nodes;
                    std::deque<Terminal> terminals;

                    void step() {
                        if(work_left == 0) fail(ErrorCode::budget_exceeded, "sampled spot response exceeds the work budget");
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
                    Game(const Problem &problem, const SolveOptions &options);
                    const std::vector<unsigned> players;

                    std::deque<Node> nodes;
                    unsigned final_street = 0;

                    std::optional<ContinuationCoverage> continuation_coverage;
                    const TrainingState *peer = nullptr;

                    void swap_training(TrainingState &other) { infos.swap(other.infos); }

                    bool prepare_validation_tree();

                    ModelNashConv measure(unsigned seed, unsigned max_checks);

                    void reset_policy() { infos.clear(); }

                    void sample_train(unsigned seat, Random &random, Random &averaging, const SampledRounds &round);

                    void sample_evaluate(Random &random, std::map<int, Evaluation> &output);

                    std::optional<ResponseValidation> estimate_response(std::uint64_t training, unsigned seed);

                    std::optional<double> response_upper_bound(std::uint64_t deals, unsigned seed, std::size_t runs);

                  private:
                    struct ResponseBoundNode {
                        std::size_t id;
                        const Node *node;
                        const Terminal *terminal = nullptr;
                        std::vector<std::size_t> children;
                        std::unordered_map<Mask, Payoffs> extra_payoffs;
                    };

                    static constexpr std::size_t holdem_combos = 1326;
                    using ResponseBoundTable = std::array<std::array<double, holdem_combos>, max_seats>;

                    struct ResponseBoundValues {
                        Payoffs baseline{}, minimum{}, maximum{};
                    };

                    const Problem &problem;
                    const SolveOptions &options;
                    unsigned n, start;
                    Dealer dealer;
                    std::vector<Terminal> terminals;
                    std::unordered_map<std::uint64_t, Info> infos;
                    std::unordered_map<int, Policy> locked;

                    ContinuationKeys continuation_keys;

                    int policy_hand(const Node &node, int hand) const {
                        if(continuation_keys.empty()) return hand;
                        // A single-street abstraction must apply from this player's first
                        // decision onward. A locked concrete hand has its own row throughout.
                        if(node.actor == nodes.front().actor && locked.contains(hand)) return hand;
                        return continuation_keys[node.actor][hand];
                    }

                    const Policy *root_lock(std::size_t id, int hand) const {
                        if(id != 0) return nullptr;
                        const auto lock = locked.find(hand);
                        return lock == locked.end() ? nullptr : &lock->second;
                    }
                    std::uint64_t work = 0;

                    static constexpr auto unvisited = std::numeric_limits<std::size_t>::max();

                    std::size_t add_node(Table board, History path, unsigned depth, ResponseSearch *search = nullptr);

                    std::size_t expand(const Node &node, unsigned action_index, ResponseSearch *search);

                    std::size_t child(Node &node, unsigned action_index, ResponseSearch *search = nullptr) {
                        auto &index = node.children[action_index];
                        if(index != unvisited) return index;
                        index = expand(node, action_index, search);
                        if(!std::ranges::contains(node.children, unvisited)) {
                            node.unexpanded.reset();
                            node.preflop_path = History{};
                        }
                        return index;
                    }

                    std::size_t child(std::size_t id, unsigned action_index) { return child(nodes[id], action_index); }

                    double payoff(const Node &node, const Deal &deal, unsigned seat) { return terminals[node.terminal].payoff(problem, deal, seat); }

                    static std::uint64_t info_key(std::size_t node, int hand) { return (std::uint64_t(node) << 32) | std::uint32_t(hand); }

                    Policy seed_policy(const std::unordered_map<std::uint64_t, Info> &state, std::size_t id, int hand, std::size_t count, bool average) const;

                    Policy policy(std::size_t id, int hand, std::size_t count, bool average) const {
                        auto result = seed_policy(infos, id, hand, count, average);
                        if(average && peer) {
                            const auto other = seed_policy(peer->infos, id, hand, count, true);
                            for(unsigned a = 0; a < count; ++a) result[a] = (result[a] + other[a]) * .5;
                        }
                        return result;
                    }

                    Policy policy(std::size_t id, int hand, bool average) const { return policy(id, hand, nodes[id].menu.size(), average); }

                    struct ResponseValue {
                        double baseline = 0, best = 0;
                    };

                    // At a responding node choose one action for all worlds the seat cannot
                    // distinguish. Opponent reach and chance weights have already been applied.
                    std::vector<ResponseValue> response_values(std::size_t id, unsigned seat, const std::vector<WeightedDeal> &worlds, const std::vector<double> &reach);

                    static unsigned choose(const Node &node, const Policy &policy, double draw) { return unsigned(sample_action(policy.data(), node.children.size(), draw)); }

                    const Node &response_node(std::size_t id, const ResponseSearch &search) const;

                    std::size_t response_child(std::size_t id, unsigned action, ResponseSearch &search);

                    const Terminal &response_terminal(const Node &node, const ResponseSearch &search) const;

                    Payoffs response_payoffs(std::size_t id, const Deal &deal, const ResponseSearch &search) const;

                    bool build_response_bound_tree(std::size_t id, ResponseSearch &search, std::vector<ResponseBoundNode> &tree, std::size_t max_nodes);

                    ResponseBoundValues accumulate_response_deal(std::size_t id, const Deal &deal, const std::array<std::size_t, max_seats> &combos, const Payoffs &reach, std::vector<ResponseBoundNode> &tree, std::vector<ResponseBoundTable> &sums);

                    double evaluate_response_bound(std::uint64_t deals, unsigned seed, std::size_t runs, std::vector<ResponseBoundNode> &tree);

                    double fit_response(std::size_t id, unsigned seat, const Deal &deal, std::uint64_t draw, ResponseSearch &search);

                    std::size_t response_rollout(unsigned seat, const Deal &deal, std::uint64_t draw, ResponseSearch &search);

                    Info &information(std::size_t id, int hand);

                    void accumulate_average(const Deal &deal, Random &random, double weight);

                    double train(std::size_t id, unsigned seat, const Deal &deal, Random &random, const SampledRounds &round);
                };

                Game::Game(const Problem &problem, const SolveOptions &options)
                    : players(std::views::iota(0u, unsigned(problem.seats.size())) | std::views::filter([&](unsigned s) { return !problem.seats[s].folded && problem.seats[s].behind > 0; }) | std::ranges::to<std::vector>()), problem(problem),
                      options(options), n(problem.seats.size()), start(unsigned(street(problem.state.board.size()))), dealer(problem) {
                    for(unsigned i = start + 1; i <= 3; ++i) {
                        if(problem.sizing[i].bets.empty() || problem.sizing[i].max_raises == 0) break;
                        final_street = i;
                    }
                    final_street = std::max(final_street, start);
                    add_node(table(problem), {}, 0);
                    const auto &root = nodes.front();
                    for(const auto &lock: problem.locks) {
                        require(lock.seat == root.actor && lock.history.empty() && lock.hand && start > 0, "invalid sampled spot root lock");
                        require(lock.actions.size() == root.menu.size(), "sampled spot lock must cover all legal actions");
                        const int x = card(lock.hand->at(0)), y = card(lock.hand->at(1));
                        Hole hole{};
                        for(std::size_t i = 0; i < lock.hand->size(); ++i) hole[i] = card(lock.hand->at(i));
                        const auto key = problem.variant == Variant::nlhe ? std::min(x, y) * 52 + std::max(x, y) : Dealer::omaha_combo(hole, hole_count(problem.variant));
                        Policy values{};
                        for(std::size_t i = 0; i < root.menu.size(); ++i) {
                            require(same(lock.actions[i].action, root.menu[i]) && lock.actions[i].probability >= 0, "sampled spot lock action or weight is invalid");
                            values[i] = lock.actions[i].probability;
                        }
                        const auto total = std::accumulate(values.begin(), values.end(), 0.);
                        require(total > 0 && std::isfinite(total), "sampled spot lock has no positive policy");
                        for(auto &value: values) value /= total;
                        require(locked.emplace(key, values).second, "duplicate sampled spot lock");
                    }

                    if(start > 0 && problem.variant == Variant::nlhe && players.size() >= 3 && start == final_street && std::holds_alternative<ChipEv>(problem.utility)) {
                        const auto pilot_deals = std::min<std::uint64_t>(65'536, options.budget.iterations * 4096);
                        continuation_keys = dealer.estimate_continuation_keys(problem, start, pilot_deals, options.budget.max_work);
                        if(!continuation_keys.empty()) {
                            work += pilot_deals;
                            continuation_coverage.emplace();
                        }
                    }
                }

                void Game::sample_train(unsigned seat, Random &random, Random &averaging, const SampledRounds &round) {
                    const bool preflop_response = final_street == 0 && problem.variant == Variant::nlhe && problem.state.raises_this_street > 0;
                    const auto deal = dealer.draw(random, final_street, preflop_response);
                    accumulate_average(deal, averaging, round.weight());
                    train(0, seat, deal, random, round);
                }

                std::size_t Game::add_node(Table board, History path, unsigned depth, ResponseSearch *search) {
                    // Advance through empty streets together. The placeholder is used only
                    // for the betting rules. Player information and payoffs use sampled cards.
                    static const std::array<Cards, 4> placeholders{
                        {{}, {"2c", "3d", "4h"}, {"5s"}, {"6c"}}
                    };
                    unsigned stage = unsigned(street(board.s.board.size()));
                    const auto alive = live(board);
                    while(!board.s.actor && alive > 1 && stage < 3) {
                        const auto &next = problem.sizing[stage + 1];
                        if(next.bets.empty() || next.max_raises == 0) break;
                        ++stage;
                        deal(problem, board, placeholders[stage]);
                    }
                    const auto id = nodes.size() + (search ? search->nodes.size() : 0);
                    check_sampled_tree_budget(options.budget, id + 1, depth);
                    auto &node = search ? search->nodes.emplace_back() : nodes.emplace_back();
                    node.street = stage;
                    node.depth = depth;
                    if(!board.s.actor) {
                        node.terminal = terminals.size() + (search ? search->terminals.size() : 0);
                        if(search) search->terminals.emplace_back(std::move(board));
                        else terminals.emplace_back(std::move(board));
                        return id;
                    }
                    const auto seat = *board.s.actor;
                    const auto legal = actions(problem, board, path);
                    require(!legal.empty() && legal.size() <= max_actions, "unsupported action menu for sampled spot");
                    node.actor = unsigned(seat);
                    node.menu = legal;
                    node.children.assign(legal.size(), unvisited);
                    node.unexpanded = std::move(board);
                    if(stage == 0) node.preflop_path = std::move(path);
                    return id;
                }

                std::size_t Game::expand(const Node &node, unsigned action_index, ResponseSearch *search) {
                    Table next = *node.unexpanded;
                    const auto action = node.menu[action_index];
                    act(problem, next, action);
                    History path;
                    // Keep the raise in the key so its children cannot match the opening override.
                    if(node.street == 0 && !problem.preflop_overrides.empty()) {
                        path = node.preflop_path;
                        path.emplace_back(PlayedAction{node.actor, action});
                    }
                    return add_node(std::move(next), std::move(path), node.depth + 1, search);
                }

                Policy Game::seed_policy(const std::unordered_map<std::uint64_t, Info> &state, std::size_t id, int hand, std::size_t count, bool average) const {
                    if(const auto *lock = root_lock(id, hand)) return *lock;
                    const auto found = state.find(info_key(id, hand));
                    Policy result{};
                    if(found == state.end()) {
                        std::fill_n(result.begin(), count, 1. / count);
                        return result;
                    }
                    if(average) regret_match(found->second.average.data(), result.data(), count);
                    else regret_match(found->second.regret.data(), result.data(), count);
                    return result;
                }

                Info &Game::information(std::size_t id, int hand) {
                    auto &info = infos[info_key(id, hand)];
                    if(infos.size() * max_actions > options.budget.max_policy_cells.value_or(8'000'000)) fail(ErrorCode::budget_exceeded, "sampled spot exceeds the policy memory budget");
                    return info;
                }

                void Game::accumulate_average(const Deal &deal, Random &random, double weight) {
                    AverageStrategyPath path(weight);
                    for(std::size_t id = 0; nodes[id].actor != max_seats;) {
                        const auto &node = nodes[id];
                        const auto count = node.menu.size();
                        if(count == 1) {
                            id = child(id, 0);
                            continue;
                        }
                        const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
                        const auto current = policy(id, hand, false);
                        const double contribution = path.weight(node.actor);
                        if(contribution > 0 && !root_lock(id, hand)) {
                            auto &average = information(id, hand).average;
                            for(unsigned a = 0; a < count; ++a) average[a] += contribution * current[a];
                        }
                        id = child(id, unsigned(path.step(node.actor, current.data(), count, random.next())));
                    }
                }

                double Game::train(std::size_t id, unsigned seat, const Deal &deal, Random &random, const SampledRounds &round) {
                    if(options.budget.max_work && ++work > *options.budget.max_work) fail(ErrorCode::budget_exceeded, "sampled spot training exceeds the work budget");
                    const auto &node = nodes[id];
                    if(node.actor == max_seats) return payoff(node, deal, seat);
                    if(node.children.size() == 1) return train(child(id, 0), seat, deal, random, round);
                    const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
                    if(const auto *lock = root_lock(id, hand)) return train(child(id, choose(node, *lock, random.next())), seat, deal, random, round);
                    const auto current = policy(id, hand, false);
                    const auto count = node.children.size();
                    if(seat != node.actor) return train(child(id, choose(node, current, random.next())), seat, deal, random, round);

                    auto &info = information(id, hand);
                    Policy values{};
                    const auto expected = external_action_values(current.data(), values.data(), count, [&](std::size_t a) { return train(child(id, a), seat, deal, random, round); });
                    round.add(info.regret.data(), values.data(), count, expected, info.last_update);
                    return expected;
                }

                bool Game::prepare_validation_tree() {
                    if(options.budget.max_work || (!start && !options.target_max_seat_gain)) return false;
                    const std::size_t cap = start ? 1024 : 64;
                    // Preflight without expanding or charging the trainer on unsupported trees.
                    ResponseSearch search(0);
                    std::vector<ResponseBoundNode> tree;
                    try {
                        if(!build_response_bound_tree(0, search, tree, std::min(cap, options.budget.max_nodes.value_or(cap)))) return false;
                    } catch(const Error &error) {
                        if(error.code == ErrorCode::budget_exceeded) return false;
                        throw;
                    }
                    // Retaining both trainers must fit the same policy-cell budget as
                    // the ordinary sampler. On larger trees keep sequential seed training.
                    std::size_t cells = 0;
                    for(const auto &entry: tree)
                        if(!entry.terminal && entry.node->menu.size() > 1) {
                            const auto keys = dealer.policy_key_bound(entry.node->actor, start, entry.node->street);
                            cells += 2 * max_actions * keys;
                        }
                    if(cells > options.budget.max_policy_cells.value_or(8'000'000)) return false;
                    for(std::size_t id = 0; id < nodes.size(); ++id)
                        for(unsigned a = 0; a < nodes[id].children.size(); ++a) child(id, a);
                    return true;
                }

                ModelNashConv Game::measure(unsigned seed, unsigned max_checks) {
                    const auto limit = std::min<std::size_t>(4096, 65536 / nodes.size());
                    auto worlds = dealer.enumerate(limit, final_street);
                    const bool exhaustive = !worlds.empty();
                    if(!exhaustive) {
                        Random holdout(seed);
                        const auto count = std::min<std::size_t>(1024, limit);
                        for(std::size_t i = 0; i < count; ++i) worlds.push_back({dealer.draw(holdout, final_street), 1. / count});
                    }
                    ModelNashConv metric{0, worlds.size(), exhaustive, {}};
                    const auto weights = worlds | std::views::transform(&WeightedDeal::weight) | std::ranges::to<Vec>();
                    for(auto seat: players) {
                        const auto rows = response_values(0, seat, worlds, weights);
                        const auto gains = rows | std::views::transform([](const ResponseValue &row) { return row.best - row.baseline; });
                        const double gain = std::ranges::fold_left(gains, 0., std::plus{});
                        metric.value += std::max(0., gain);
                    }
                    // On independent Hold'em deals, the empirical best response dominates
                    // the empirical payoff of the fixed population best response. Hoeffding
                    // and a union bound across checkpoints certify the sum of gains.
                    if(!exhaustive && problem.variant == Variant::nlhe && std::holds_alternative<ChipEv>(problem.utility)) {
                        double chips = problem.state.external_dead_pot;
                        for(const auto &seat: problem.seats) chips += seat.behind + seat.committed;
                        const double width = 2. * players.size() * chips;
                        metric.upper = metric.value + width * std::sqrt(std::log(max_checks / .05) / (2. * worlds.size()));
                    }
                    return metric;
                }

                void Game::sample_evaluate(Random &random, std::map<int, Evaluation> &output) {
                    const auto deal = dealer.draw(random, final_street);
                    const auto &root = nodes.front();
                    const auto hand_id = dealer.policy_key(deal, root.actor, root.street, start);
                    auto &row = output[hand_id];
                    if(row.observations++ == 0) row.example = dealer.card_names(deal.hands[root.actor]);
                    const auto key = policy_hand(root, hand_id);
                    row.frequency = policy(0, key, true);
                    row.seed_frequency = seed_policy(infos, 0, key, root.menu.size(), true);
                    row.equity += dealer.showdown_shares(deal)[root.actor];
                    for(unsigned a = 0; a < root.children.size(); ++a) {
                        auto i = child(0, a);
                        while(nodes[i].actor != max_seats) {
                            const auto &node = nodes[i];
                            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
                            const auto key = policy_hand(node, hand);
                            if(continuation_coverage && node.menu.size() > 1) {
                                auto trained = [&](const auto &state) {
                                    const auto it = state.find(info_key(i, key));
                                    return it != state.end() && it->second.last_update.iteration > 0 && std::any_of(it->second.average.begin(), it->second.average.end(), [](double x) { return x > 0; });
                                };
                                ++continuation_coverage->evaluated;
                                if(trained(infos) && (!peer || trained(peer->infos))) ++continuation_coverage->trained_average;
                            }
                            i = child(i, choose(node, policy(i, key, true), random.next()));
                        }
                        row.values[a] += payoff(nodes[i], deal, root.actor);
                    }
                }

                std::optional<ResponseValidation> Game::estimate_response(std::uint64_t training, unsigned seed) {
                    // An explicit work cap belongs to the solve. The optional diagnostic
                    // leaves its work available to both training runs.
                    if(options.budget.max_work) return {};
                    const auto max_infos = options.budget.max_policy_cells.value_or(8'000'000) / max_actions;
                    try {
                        ResponseSearch search(max_infos - infos.size());
                        Random fit(seed + 3000), fit_actions(seed + 4000);
                        const auto fit_deals = response_fit_deals(training);
                        for(std::uint64_t i = 0; i < fit_deals; ++i) {
                            const auto deal = dealer.draw(fit, final_street);
                            fit_response(0, players[i % players.size()], deal, fit_actions.bits(), search);
                        }

                        Random holdout(seed + 5000), holdout_actions(seed + 6000);
                        ResponseValidation result;
                        const auto validation_deals = response_validation_deals(training);
                        for(std::uint64_t i = 0; i < validation_deals; ++i) {
                            const auto deal = dealer.draw(holdout, final_street);
                            const auto draw = holdout_actions.bits();
                            const auto baseline_terminal = response_rollout(max_seats, deal, draw, search);
                            const auto baseline = response_payoffs(baseline_terminal, deal, search);
                            double total_gain = 0;
                            for(const auto seat: players) {
                                const auto terminal = response_rollout(seat, deal, draw, search);
                                if(terminal != baseline_terminal) total_gain += response_payoffs(terminal, deal, search)[seat] - baseline[seat];
                            }
                            result.observe(total_gain);
                        }
                        return result;
                    } catch(const Error &error) {
                        if(error.code != ErrorCode::budget_exceeded && error.code != ErrorCode::no_legal_deal) throw;
                    } catch(const std::bad_alloc &) {
                        // The strategy remains available if the optional diagnostic runs out of memory.
                    }
                    return {};
                }

                std::optional<double> Game::response_upper_bound(std::uint64_t deals, unsigned seed, std::size_t runs) {
                    constexpr std::size_t max_nodes = 64;
                    if(start != 0 || final_street != 0 || problem.variant != Variant::nlhe || !std::holds_alternative<ChipEv>(problem.utility) || options.budget.max_work || nodes.size() > max_nodes || !locked.empty()) return {};
                    try {
                        ResponseSearch search(0);
                        std::vector<ResponseBoundNode> tree;
                        tree.reserve(max_nodes);
                        if(!build_response_bound_tree(0, search, tree, max_nodes)) return {};
                        return evaluate_response_bound(deals, seed, runs, tree);
                    } catch(const Error &error) {
                        if(error.code != ErrorCode::budget_exceeded && error.code != ErrorCode::no_legal_deal) throw;
                    } catch(const std::bad_alloc &) {
                        // This display-only diagnostic may be omitted if the solver exhausts its memory.
                    }
                    return {};
                }

                std::vector<Game::ResponseValue> Game::response_values(std::size_t id, unsigned seat, const std::vector<WeightedDeal> &worlds, const std::vector<double> &reach) {
                    const auto &node = nodes[id];
                    std::vector<ResponseValue> result(worlds.size());
                    if(node.actor == max_seats) {
                        for(std::size_t w = 0; w < worlds.size(); ++w) {
                            const double value = reach[w] * payoff(node, worlds[w].deal, seat);
                            result[w] = {value, value};
                        }
                        return result;
                    }
                    struct WorldPolicy {
                        Policy actions;
                        std::optional<unsigned> group;
                    };
                    std::vector<WorldPolicy> policies;
                    policies.reserve(worlds.size());
                    std::map<std::pair<Mask, unsigned>, unsigned> groups;
                    for(const auto &deal: worlds | std::views::transform(&WeightedDeal::deal)) {
                        const auto key = dealer.policy_key(deal, node.actor, node.street, start);
                        auto &row = policies.emplace_back(policy(id, policy_hand(node, key), true), std::nullopt);
                        if(node.actor == seat && !root_lock(id, key)) {
                            const auto observation = std::pair{deal.hands[seat].used, deal.board_history[node.street]};
                            row.group = groups.try_emplace(observation, unsigned(groups.size())).first->second;
                        }
                    }
                    std::vector<Policy> sums(groups.size());
                    std::vector<std::vector<ResponseValue>> branches;
                    for(auto [a, child_id]: std::views::enumerate(node.children)) {
                        auto next = std::views::zip_transform([a](double weight, const WorldPolicy &row) { return row.group ? weight : weight * row.actions[a]; }, reach, policies) | std::ranges::to<Vec>();
                        auto values = response_values(child_id, seat, worlds, next);
                        for(auto [out, value, row]: std::views::zip(result, values, policies)) {
                            out.baseline += value.baseline * (row.group ? row.actions[a] : 1.);
                            if(row.group) sums[*row.group][a] += value.best;
                            else out.best += value.best;
                        }
                        if(!groups.empty()) branches.push_back(std::move(values));
                    }
                    // Worlds with the same private observation must choose the same action.
                    const auto best = sums | std::views::transform([&](const Policy &values) { return std::ranges::max_element(values | std::views::take(node.children.size())) - values.begin(); }) | std::ranges::to<std::vector>();
                    for(auto [w, row]: std::views::enumerate(policies))
                        if(row.group) result[w].best = branches[best[*row.group]][w].best;
                    return result;
                }

                const Node &Game::response_node(std::size_t id, const ResponseSearch &search) const { return id < nodes.size() ? nodes[id] : search.nodes[id - nodes.size()]; }

                std::size_t Game::response_child(std::size_t id, unsigned action, ResponseSearch &search) {
                    if(id >= nodes.size()) return child(search.nodes[id - nodes.size()], action, &search);
                    const auto &node = nodes[id];
                    if(node.children[action] != unvisited) return node.children[action];
                    // Unexpanded branches use temporary nodes; the original training tree is frozen.
                    auto [edge, inserted] = search.edges.try_emplace(info_key(id, int(action)), unvisited);
                    if(inserted) edge->second = expand(node, action, &search);
                    return edge->second;
                }

                const Terminal &Game::response_terminal(const Node &node, const ResponseSearch &search) const { return node.terminal < terminals.size() ? terminals[node.terminal] : search.terminals[node.terminal - terminals.size()]; }

                Payoffs Game::response_payoffs(std::size_t id, const Deal &deal, const ResponseSearch &search) const {
                    const auto &node = response_node(id, search);
                    const auto &terminal = response_terminal(node, search);
                    const auto known = terminal.cache.find(terminal.payoff_key(deal.ranks[3]));
                    return known == terminal.cache.end() ? terminal.payout(problem, deal.ranks[3]) : known->second;
                }

                bool Game::build_response_bound_tree(std::size_t id, ResponseSearch &search, std::vector<ResponseBoundNode> &tree, std::size_t max_nodes) {
                    if(tree.size() == max_nodes) return false;
                    const auto &node = response_node(id, search);
                    const auto index = tree.size();
                    tree.push_back({id, &node});
                    if(node.actor == max_seats) {
                        tree[index].terminal = &response_terminal(node, search);
                        return true;
                    }
                    for(unsigned a = 0; a < node.children.size(); ++a) {
                        tree[index].children.push_back(tree.size());
                        if(!build_response_bound_tree(response_child(id, a, search), search, tree, max_nodes)) return false;
                    }
                    return true;
                }

                Game::ResponseBoundValues
                Game::accumulate_response_deal(std::size_t id, const Deal &deal, const std::array<std::size_t, max_seats> &combos, const Payoffs &reach, std::vector<ResponseBoundNode> &tree, std::vector<ResponseBoundTable> &sums) {
                    auto &entry = tree[id];
                    const auto &node = *entry.node;
                    ResponseBoundValues result;
                    if(entry.terminal) {
                        const auto &terminal = *entry.terminal;
                        const auto key = terminal.payoff_key(deal.ranks[3]);
                        const auto known = terminal.cache.find(key);
                        if(known != terminal.cache.end()) {
                            result.baseline = known->second;
                        } else {
                            auto [extra, inserted] = entry.extra_payoffs.try_emplace(key);
                            if(inserted) extra->second = terminal.payout(problem, deal.ranks[3]);
                            result.baseline = extra->second;
                        }
                        result.minimum = result.maximum = result.baseline;
                        for(auto s: players) sums[id][s][combos[s]] += reach[s] * result.baseline[s];
                        return result;
                    }

                    const auto actor = node.actor;
                    const auto frozen = policy(entry.id, dealer.policy_key(deal, actor, 0, 0), entry.children.size(), true);
                    result.minimum[actor] = std::numeric_limits<double>::infinity();
                    result.maximum[actor] = -std::numeric_limits<double>::infinity();
                    for(unsigned a = 0; a < entry.children.size(); ++a) {
                        auto next_reach = reach;
                        for(auto s: players)
                            if(s != actor) next_reach[s] *= frozen[a];
                        const auto child = accumulate_response_deal(entry.children[a], deal, combos, next_reach, tree, sums);
                        for(auto s: players) {
                            result.baseline[s] += frozen[a] * child.baseline[s];
                            if(s == actor) {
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

                double Game::evaluate_response_bound(std::uint64_t deals, unsigned seed, std::size_t runs, std::vector<ResponseBoundNode> &tree) {
                    std::vector<ResponseBoundTable> sums(tree.size());
                    Payoffs baseline{}, squares{}, minimum{}, maximum{}, root_reach;
                    root_reach.fill(1.);
                    for(const auto &entry: tree)
                        if(entry.terminal) {
                            for(auto seat: players) {
                                const auto [low, high] = entry.terminal->payout_bounds(problem, seat);
                                minimum[seat] = std::min(minimum[seat], low);
                                maximum[seat] = std::max(maximum[seat], high);
                            }
                        }
                    Random validation(seed + 7091);
                    for(std::uint64_t i = 0; i < deals; ++i) {
                        const auto deal = dealer.draw(validation, final_street);
                        std::array<std::size_t, max_seats> combos{};
                        for(auto s: players) {
                            const auto &cards = deal.hands[s].cards;
                            // Sorted concrete combos preserve suit-specific user ranges.
                            combos[s] = std::size_t(cards[1] * (cards[1] - 1) / 2 + cards[0]);
                        }
                        const auto values = accumulate_response_deal(0, deal, combos, root_reach, tree, sums);
                        for(auto s: players) {
                            baseline[s] += values.baseline[s];
                            const auto envelope = std::max(values.baseline[s] - values.minimum[s], values.maximum[s] - values.baseline[s]);
                            squares[s] += envelope * envelope;
                        }
                    }
                    // Terminal sums already include opponents' reach, so only the deviating seat maximizes.
                    for(std::size_t id = tree.size(); id-- > 0;) {
                        const auto &entry = tree[id];
                        if(entry.terminal) continue;
                        for(auto s: players)
                            for(std::size_t h = 0; h < holdem_combos; ++h) {
                                const bool best_response = s == entry.node->actor;
                                double value = best_response ? -std::numeric_limits<double>::infinity() : 0.;
                                for(auto child: entry.children) value = best_response ? std::max(value, sums[child][s][h]) : value + sums[child][s][h];
                                sums[id][s][h] = value;
                            }
                    }
                    // Apply the one-sided empirical Bernstein inequality to the fixed true best response.
                    // Its sample mean and variance are bounded by the empirical maximum and envelope.
                    const double log_confidence = std::log(2. * players.size() * runs / (1. - response_confidence));
                    const double observations = double(deals);
                    double upper = 0.;
                    for(auto s: players) {
                        const auto &root = sums.front()[s];
                        const auto gain = (std::accumulate(root.begin(), root.end(), 0.) - baseline[s]) / observations;
                        const auto width = 2. * (maximum[s] - minimum[s]);
                        const auto bonus = std::sqrt(2. * squares[s] * log_confidence / (observations * (observations - 1.))) + 7. * width * log_confidence / (3. * (observations - 1.));
                        upper = std::max(upper, gain + bonus);
                    }
                    return upper;
                }

                double Game::fit_response(std::size_t id, unsigned seat, const Deal &deal, std::uint64_t draw, ResponseSearch &search) {
                    search.step();
                    const auto &node = response_node(id, search);
                    if(node.actor == max_seats) return response_payoffs(id, deal, search)[seat];
                    const auto count = node.children.size();
                    if(count == 1) return fit_response(response_child(id, 0, search), seat, deal, draw, search);
                    const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
                    const auto frozen = policy(id, policy_hand(node, hand), count, true);
                    if(node.actor != seat || root_lock(id, hand)) {
                        const auto action = choose(node, frozen, response_draw(draw, id));
                        return fit_response(response_child(id, action, search), seat, deal, draw, search);
                    }

                    auto &decision = search.decisions[info_key(id, hand)];
                    if(search.decisions.size() > search.max_decisions) fail(ErrorCode::budget_exceeded, "sampled spot response exceeds the policy memory budget");
                    const auto chosen = decision.action(count);
                    Policy values{};
                    double baseline = 0;
                    for(unsigned a = 0; a < count; ++a) {
                        values[a] = fit_response(response_child(id, a, search), seat, deal, draw, search);
                        baseline += frozen[a] * values[a];
                    }
                    decision.observe(values, count, baseline);
                    return chosen ? values[*chosen] : baseline;
                }

                std::size_t Game::response_rollout(unsigned seat, const Deal &deal, std::uint64_t draw, ResponseSearch &search) {
                    std::size_t id = 0;
                    for(;;) {
                        search.step();
                        const auto &node = response_node(id, search);
                        if(node.actor == max_seats) return id;
                        const auto count = node.children.size();
                        unsigned action = 0;
                        if(count > 1) {
                            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
                            std::optional<std::size_t> deviation;
                            if(node.actor == seat && !root_lock(id, hand)) {
                                const auto found = search.decisions.find(info_key(id, hand));
                                if(found != search.decisions.end()) deviation = found->second.action(count);
                            }
                            action = deviation ? unsigned(*deviation) : choose(node, policy(id, policy_hand(node, hand), count, true), response_draw(draw, id));
                        }
                        id = response_child(id, action, search);
                    }
                }
            } // namespace general

            // Train a policy for the replayed decision using its ranges and card blockers.
            static SampledSolveResult sample_spot(const Problem &problem, const SolveOptions &options, spot::Progress progress) {
                using namespace general;
                validate(problem);
                require(problem.state.actor && problem.runout_deck.empty(), "sampled spot requires a decision and a standard deck");
                require(options.budget.iterations > 0 && options.budget.iterations <= 1200, "invalid spot solver round budget");
                const auto variant = problem.variant;
                const std::uint64_t batch = variant == Variant::nlhe ? 4096 : 512;
                const auto training = options.budget.iterations * batch;
                Game game(problem, options);
                const auto &players = game.players;
                const auto &root = game.nodes.front();
                std::array<std::map<int, Evaluation>, 2> runs;
                std::array<ResponseValidation, 2> validation;
                std::array<std::optional<double>, 2> response_bounds;
                const auto bound_deals = std::min<std::uint64_t>(training / 4, 131'072);
                static constexpr std::array<unsigned, 2> seeds{
                    {41, 97}
                };
                const bool validate_policy = game.prepare_validation_tree();
                std::size_t rounds = options.budget.iterations;
                bool reached = false;
                std::optional<SampledResponseUpperBound> deployed_bound;
                std::optional<ModelNashConv> metric;
                TrainingState other;
                if(validate_policy) {
                    // Both seeds share the public tree. The deployed behavioral policy is
                    // the equal mixture at each information set, including unreached rows.
                    Random train[] = {Random(seeds[0]), Random(seeds[1])};
                    Random averaging[] = {Random(seeds[0] + 2000), Random(seeds[1] + 2000)};
                    SampledRounds clocks[2];
                    std::size_t next_check = 4;
                    const unsigned max_checks = 2 + unsigned(std::ceil(std::log2(double(rounds))));
                    for(std::size_t r = 1; r <= rounds; ++r) {
                        for(unsigned run = 0; run < 2; ++run) {
                            for(std::uint64_t i = (r - 1) * batch; i < r * batch; ++i) {
                                const auto player = i % players.size();
                                if(player == 0) clocks[run].next();
                                game.sample_train(players[player], train[run], averaging[run], clocks[run]);
                            }
                            game.swap_training(other);
                        }
                        if(progress) progress(unsigned(5 + 73 * r / rounds));
                        if(r != rounds && ((!options.target_nash_conv && !options.target_max_seat_gain) || r != next_check)) continue;
                        next_check *= 2;
                        game.peer = &other;
                        const auto seed = 1000003 + unsigned(r);
                        if(options.target_max_seat_gain) {
                            const auto deals = std::min<std::uint64_t>(r * batch / 4, 131072);
                            if(auto upper = game.response_upper_bound(deals, seed, max_checks)) deployed_bound = SampledResponseUpperBound{*upper, response_confidence, deals, true};
                            else deployed_bound.reset();
                            reached = deployed_bound && deployed_bound->max_gain <= *options.target_max_seat_gain;
                        } else {
                            metric = game.measure(seed, max_checks);
                            const auto certificate = metric->exhaustive ? std::optional<double>(metric->value) : metric->upper;
                            reached = options.target_nash_conv && certificate && *certificate <= *options.target_nash_conv;
                        }
                        game.peer = nullptr;
                        if(reached) {
                            rounds = r;
                            break;
                        }
                    }
                }
                const auto trained_deals = rounds * batch;
                const auto evaluation = std::max<std::uint64_t>(variant == Variant::nlhe ? 8192 : 2048, trained_deals / 2);
                for(unsigned run = 0; run < runs.size(); ++run) {
                    Random holdout(seeds[run] + 1000);
                    if(validate_policy) {
                        if(run) game.swap_training(other);
                        game.peer = &other;
                    } else {
                        game.reset_policy();
                        Random train(seeds[run]), averaging(seeds[run] + 2000);
                        SampledRounds clock;
                        for(std::uint64_t i = 0; i < training; ++i) {
                            const auto player = i % players.size();
                            if(player == 0) clock.next();
                            game.sample_train(players[player], train, averaging, clock);
                            if(progress && i % batch == 0) progress(unsigned(5 + run * 47 + 37 * i / training));
                        }
                    }
                    for(std::uint64_t i = 0; i < evaluation; ++i) {
                        game.sample_evaluate(holdout, runs[run]);
                        if(progress && i % 512 == 0) progress(unsigned((validate_policy ? 79 + run * 10 : 42 + run * 47) + 10 * i / evaluation));
                    }
                    if(run == 0 || validation.front().count > 0) {
                        if(const auto result = game.estimate_response(trained_deals, seeds[run])) validation[run] = *result;
                    }
                    if(!options.target_max_seat_gain && (run == 0 || response_bounds.front())) response_bounds[run] = game.response_upper_bound(bound_deals, seeds[run], runs.size());
                }

                SampledSolveResult result(game.nodes.size(), trained_deals, evaluation);
                result.model_nash_conv = metric;
                result.continuation_coverage = game.continuation_coverage;
                result.completed_rounds = rounds;
                result.target_reached = reached;
                result.last_strategy_street = game.final_street;
                result.nash_conv_estimate = combine_response_validation(validation, variant == Variant::nlhe);
                if(response_bounds[0] && response_bounds[1]) { result.response_upper_bound = SampledResponseUpperBound{std::max(*response_bounds[0], *response_bounds[1]), response_confidence, bound_deals}; }
                if(deployed_bound) result.response_upper_bound = deployed_bound;
                const Evaluation missing{};
                const auto seen = runs | std::views::join | std::views::keys | std::ranges::to<std::set<int>>();
                Policy drift{};
                for(const auto key: seen) {
                    const auto &x = runs[0].count(key) ? runs[0].at(key) : missing;
                    const auto &y = runs[1].count(key) ? runs[1].at(key) : missing;
                    const auto mass = x.observations + y.observations;
                    StrategyRow row;
                    row.decision = {root.actor, {}, x.observations > 0 ? x.example : y.example};
                    row.reach = row.counterfactual_reach = double(mass) / (2 * evaluation);
                    row.showdown_equity = (x.equity + y.equity) / mass;
                    bool unstable = false;
                    for(unsigned a = 0; a < root.menu.size(); ++a) {
                        const double wx = x.frequency[a] * x.observations, wy = y.frequency[a] * y.observations;
                        const double p = (wx + wy) / mass;
                        const double ev = wx + wy > 0 ? (x.frequency[a] * x.values[a] + y.frequency[a] * y.values[a]) / (wx + wy) : (x.values[a] + y.values[a]) / mass;
                        row.actions.push_back({
                            {root.menu[a], p},
                            ev
                        });
                        drift[a] += (x.seed_frequency[a] * x.observations - y.seed_frequency[a] * y.observations) / evaluation;
                        unstable |= x.observations > 0 && y.observations > 0 && std::abs(x.seed_frequency[a] - y.seed_frequency[a]) >= .20;
                    }
                    result.unstable_classes += unstable;
                    result.rows.push_back(std::move(row));
                }
                for(const double diff: drift) result.max_frequency_drift = std::max(result.max_frequency_drift, std::abs(diff));
                return result;
            }

            constexpr auto seats = sampled_spot::opening_seats;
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

            using sampled_spot::OpeningDeal;
            using sampled_spot::Random;

            class OpeningTree {
              public:
                OpeningTree(const Problem &problem, const SolveOptions &options): problem(problem), budget(options.budget) {
                    History history;
                    build(table(problem), history);
                }

                std::vector<Node> nodes;

                void clear_policy() {
                    std::fill(regret.begin(), regret.end(), 0.f);
                    std::fill(average.begin(), average.end(), 0.);
                }

                void train(unsigned seat, const OpeningDeal &deal, Random &draws, Random &averaging, const SampledRounds &round) {
                    AverageStrategyPath path(round.weight());
                    for(std::size_t id = 0; nodes[id].seat < seats;) {
                        auto &node = nodes[id];
                        const auto count = node.actions.size();
                        tick();
                        if(count == 1) {
                            id = node.children[0];
                            continue;
                        }
                        const auto hand = deal.hands[node.seat];
                        const auto current = policy(node, hand, false);
                        const double contribution = path.weight(node.seat);
                        if(contribution > 0) {
                            const auto offset = information(node, hand);
                            for(std::size_t a = 0; a < count; ++a) average[offset + a] += contribution * current[a];
                        }
                        id = node.children[path.step(node.seat, current.data(), count, averaging.next())];
                    }
                    traverse(0, seat, deal, draws, round);
                }

                ActionValues root_policy(unsigned hand) const { return policy(nodes.front(), hand, true); }

                ActionValues evaluate_root(const OpeningDeal &deal, Random &draws) {
                    ActionValues values{};
                    const auto &root = nodes.front();
                    for(std::size_t i = 0; i < root.actions.size(); ++i) {
                        auto index = root.children[i];
                        while(nodes[index].seat < seats) {
                            const auto &node = nodes[index];
                            index = sample(node, policy(node, deal.hands[node.seat], true), draws.next());
                            tick();
                        }
                        values[i] = payoff(nodes[index], deal, root.seat);
                    }
                    return values;
                }

                ResponseValidation evaluate_responses(unsigned seed, std::uint64_t fitting, std::uint64_t validation) const {
                    Responses responses;
                    Random fit(seed + 3000);
                    for(std::uint64_t i = 0; i < fitting; ++i) {
                        const auto deal = draw_opening(fit);
                        fit_response(0, unsigned(i % seats), deal, fit.bits(), responses);
                    }

                    // All candidate policies are fixed before these deals are drawn.
                    ResponseValidation result;
                    Random holdout(seed + 4000);
                    for(std::uint64_t i = 0; i < validation; ++i) {
                        const auto deal = draw_opening(holdout);
                        const auto draw = holdout.bits();
                        const auto &baseline = rollout(deal, draw, responses, seats);
                        double gain = 0;
                        for(unsigned seat = 0; seat < seats; ++seat) {
                            const auto &deviating = rollout(deal, draw, responses, seat);
                            if(&deviating != &baseline) gain += payoff(deviating, deal, seat) - payoff(baseline, deal, seat);
                        }
                        result.observe(gain);
                    }
                    return result;
                }

              private:
                const Problem &problem;
                const Budget &budget;
                std::uint64_t work = 0;
                std::vector<std::array<std::uint32_t, classes>> policy_indices;
                std::vector<float> regret;
                std::vector<double> average;
                std::vector<Payoffs> payoffs;

                void tick() {
                    if(budget.max_work && ++work > *budget.max_work) fail(ErrorCode::budget_exceeded, "sampled preflop work budget exceeded");
                }

                std::size_t build(const Table &state, History &history) {
                    check_sampled_tree_budget(budget, nodes.size() + 1, history.size());
                    const auto index = nodes.size();
                    nodes.emplace_back();
                    if(!state.s.actor) {
                        unsigned live = 0;
                        for(unsigned seat = 0; seat < seats; ++seat)
                            if(!state.seats[seat].folded) live |= 1u << seat;
                        const bool showdown = live & (live - 1);
                        nodes[index].live = live;
                        nodes[index].offset = payoffs.size();
                        for(unsigned subset = 1; subset < (1u << seats); ++subset) {
                            if(subset & ~live) continue;
                            Ranks ranks(seats);
                            for(unsigned seat = 0; seat < seats; ++seat) ranks[seat] = (subset >> seat) & 1;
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
                    for(std::size_t i = 0; i < menu.size(); ++i) {
                        Table child = state;
                        act(problem, child, menu[i]);
                        history.emplace_back(PlayedAction{seat, menu[i]});
                        nodes[index].children[i] = build(child, history);
                        history.pop_back();
                    }
                    return index;
                }

                double payoff(const Node &node, const OpeningDeal &deal, unsigned seat) const {
                    unsigned winners = 0, bit = 1;
                    int best = -1;
                    for(unsigned player = 0; player < seats; ++player) {
                        if(!(node.live & (1u << player))) continue;
                        const int rank = deal.ranks[player];
                        if(rank > best) {
                            best = rank;
                            winners = 0;
                        }
                        if(rank == best) winners |= bit;
                        bit <<= 1;
                    }
                    return payoffs[node.offset + winners - 1][seat];
                }

                ActionValues policy(const Node &node, unsigned hand, bool averaged) const {
                    ActionValues result{};
                    const auto count = node.actions.size();
                    const auto entry = node.offset == untrained ? 0 : policy_indices[node.offset][hand];
                    if(!entry) {
                        std::fill_n(result.begin(), count, 1. / count);
                        return result;
                    }
                    const auto offset = entry - 1;
                    if(averaged) regret_match(average.data() + offset, result.data(), count);
                    else regret_match(regret.data() + offset, result.data(), count);
                    return result;
                }

                static std::size_t sample(const Node &node, const ActionValues &policy, double draw) { return node.children[sample_action(policy.data(), node.actions.size(), draw)]; }

                double fit_response(std::size_t index, unsigned seat, const OpeningDeal &deal, std::uint64_t draw, Responses &responses) const {
                    const auto &node = nodes[index];
                    if(node.seat == seats) return payoff(node, deal, seat);
                    const auto count = node.actions.size();
                    if(count == 1) return fit_response(node.children[0], seat, deal, draw, responses);
                    const auto hand = deal.hands[node.seat];
                    const auto frozen = policy(node, hand, true);
                    if(node.seat != seat) return fit_response(sample(node, frozen, response_draw(draw, index)), seat, deal, draw, responses);

                    // The public path and acting seat's own hand class delimit the
                    // response. Opponent cards and runouts only determine sample payoffs.
                    auto &response = responses[index * classes + hand];
                    const auto action = response.action(count);
                    ActionValues values{};
                    double baseline = 0;
                    for(std::size_t a = 0; a < count; ++a) {
                        values[a] = fit_response(node.children[a], seat, deal, draw, responses);
                        baseline += frozen[a] * values[a];
                    }
                    response.observe(values, count, baseline);
                    return action ? values[*action] : baseline;
                }

                const Node &rollout(const OpeningDeal &deal, std::uint64_t draw, const Responses &responses, unsigned seat) const {
                    std::size_t index = 0;
                    while(nodes[index].seat != seats) {
                        const auto &node = nodes[index];
                        const auto count = node.actions.size();
                        if(count == 1) {
                            index = node.children[0];
                            continue;
                        }
                        const auto hand = deal.hands[node.seat];
                        if(node.seat == seat) {
                            const auto found = responses.find(index * classes + hand);
                            if(found != responses.end()) {
                                if(const auto action = found->second.action(count)) {
                                    index = node.children[*action];
                                    continue;
                                }
                            }
                        }
                        index = sample(node, policy(node, hand, true), response_draw(draw, index));
                    }
                    return nodes[index];
                }

                std::size_t information(Node &node, unsigned hand) {
                    if(node.offset == untrained) {
                        node.offset = policy_indices.size();
                        policy_indices.emplace_back();
                    }
                    const auto count = node.actions.size();
                    auto &entry = policy_indices[node.offset][hand];
                    if(!entry) {
                        const auto required = regret.size() + count;
                        if(required > budget.max_policy_cells.value_or(12'000'000)) fail(ErrorCode::budget_exceeded, "sampled preflop policy exceeds the memory budget");
                        entry = std::uint32_t(regret.size() + 1);
                        regret.resize(required);
                        average.resize(required);
                    }
                    return entry - 1;
                }

                double traverse(std::size_t index, unsigned seat, const OpeningDeal &deal, Random &draws, const SampledRounds &round) {
                    tick();
                    auto &node = nodes[index];
                    if(node.seat == seats) return payoff(node, deal, seat);
                    const auto count = node.actions.size();
                    if(count == 1) return traverse(node.children[0], seat, deal, draws, round);
                    const auto hand = deal.hands[node.seat];
                    const auto current = policy(node, hand, false);
                    if(node.seat != seat) return traverse(sample(node, current, draws.next()), seat, deal, draws, round);
                    const auto offset = information(node, hand);
                    ActionValues values{};
                    const auto value = external_action_values(current.data(), values.data(), count, [&](std::size_t a) { return traverse(node.children[a], seat, deal, draws, round); });
                    RegretStamp unused;
                    round.add(regret.data() + offset, values.data(), count, value, unused);
                    return value;
                }
            };

            struct EvaluationRow {
                std::size_t count = 0;
                ActionValues values{};
            };

            // Six-player Hold'em opening with uniform ranges and a postflop checkdown.
            static SampledSolveResult sample_opening_preflop(const Problem &problem, const SolveOptions &options, spot::Progress progress) {
                sampled_spot::validate_opening(problem);
                const auto &budget = options.budget;
                require(budget.iterations > 0 && budget.iterations <= 1200, "invalid sampled preflop round budget");
                OpeningTree tree(problem, options);
                const auto &root = tree.nodes.front();
                const auto training = budget.iterations * deals_per_round;
                const auto evaluations = training / 4;
                std::array<std::array<ActionValues, classes>, seeds.size()> policy{};
                std::array<std::array<EvaluationRow, classes>, seeds.size()> evaluated{};
                std::array<ResponseValidation, seeds.size()> responses{};

                for(std::size_t run = 0; run < seeds.size(); ++run) {
                    tree.clear_policy();
                    Random train(seeds[run]);
                    Random holdout(seeds[run] + 1000);
                    Random averaging(seeds[run] + 2000);
                    SampledRounds clock;
                    for(std::uint64_t i = 0; i < training; ++i) {
                        const auto deal = draw_opening(train);
                        if(i % seats == 0) clock.next();
                        tree.train(unsigned(i % seats), deal, train, averaging, clock);
                        if(progress && i % deals_per_round == 0) progress(unsigned(5 + run * 47 + 38 * i / training));
                    }
                    for(unsigned hand = 0; hand < classes; ++hand) policy[run][hand] = tree.root_policy(hand);
                    for(std::uint64_t i = 0; i < evaluations; ++i) {
                        const auto deal = draw_opening(holdout);
                        auto &row = evaluated[run][deal.hands[root.seat]];
                        ++row.count;
                        const auto values = tree.evaluate_root(deal, holdout);
                        for(std::size_t a = 0; a < root.actions.size(); ++a) row.values[a] += values[a];
                        if(progress && i % 4096 == 0) progress(unsigned(43 + run * 47 + 9 * i / evaluations));
                    }
                    // The optional diagnostic must leave the caller's solve work limit intact.
                    if(!budget.max_work) responses[run] = tree.evaluate_responses(seeds[run], response_fit_deals(training), response_validation_deals(training));
                }

                SampledSolveResult result(tree.nodes.size(), training, evaluations);
                result.nash_conv_estimate = combine_response_validation(responses, true);
                ActionValues drift{};
                std::array<unsigned, classes> combinations{};
                for(unsigned a = 0; a < 52; ++a)
                    for(unsigned b = a + 1; b < 52; ++b) ++combinations[sampled_spot::holdem_class(a, b)];

                for(unsigned high = 0; high < 13; ++high) {
                    for(unsigned low = 0; low < 13; ++low) {
                        // One canonical combo labels the class. Reach uses its exact
                        // preflop multiplicity, independent of evaluation sample counts.
                        const unsigned a = high * 4, b = low * 4 + unsigned(high <= low);
                        const auto hand = sampled_spot::holdem_class(a, b);
                        StrategyRow row;
                        row.decision = {
                            root.seat, {},
                             {code(a), code(b)}
                        };
                        row.reach = row.counterfactual_reach = double(combinations[hand]) / 1326;
                        bool unstable = false;
                        for(std::size_t i = 0; i < root.actions.size(); ++i) {
                            const auto p = policy[0][hand][i], q = policy[1][hand][i];
                            const auto &x = evaluated[0][hand];
                            const auto &y = evaluated[1][hand];
                            std::optional<double> ev;
                            if(x.count && y.count) {
                                const auto x_ev = x.values[i] / x.count, y_ev = y.values[i] / y.count;
                                ev = p + q > 0 ? (p * x_ev + q * y_ev) / (p + q) : (x_ev + y_ev) / 2;
                            }
                            row.actions.push_back({
                                {root.actions[i], (p + q) / 2},
                                ev
                            });
                            drift[i] += *row.reach * (p - q);
                            unstable |= std::abs(p - q) >= 0.20;
                        }
                        result.unstable_classes += unstable;
                        result.rows.push_back(std::move(row));
                    }
                }
                for(const auto value: drift) result.max_frequency_drift = std::max(result.max_frequency_drift, std::abs(value));
                return result;
            }

            spot::Backend external_backend(SolveOptions options, spot::SamplingMode mode) {
                return [options, mode](const Problem &problem, spot::Progress progress) {
                    const bool opening = mode == spot::SamplingMode::opening;
                    auto result = opening ? sample_opening_preflop(problem, options, progress) : sample_spot(problem, options, progress);
                    return std::move(result).into_policy(options, opening);
                };
            }

        } // namespace sampling
    } // namespace
}

namespace riverbench::spot {
    Backend cfr_backend(solver::SolveOptions options, SamplingMode sampling) {
        options.algorithm = solver::Algorithm::cfr;
        if(sampling != SamplingMode::none) return solver::impl::sampling::external_backend(options, sampling);
        return exact_backend(options, solver::impl::make_cfr);
    }
}
