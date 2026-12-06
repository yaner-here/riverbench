#include "result.hpp"
#include <algorithm>
#include <cstdint>
#include <ranges>
#include <span>
#include <vector>

namespace {

double finish_regret(double total) {
    if (total < 0.) return 0.;
    return total * (total >= 0. ? 1. : 0.);
}

void regret_match(const double* weights, double* policy, std::size_t count) {
    double total = 0.;
    for (std::size_t a = 0; a < count; ++a) total += std::max(0., weights[a]);
    for (std::size_t a = 0; a < count; ++a)
        policy[a] = total > 0 ? std::max(0., weights[a]) / total : 1. / count;
}

// Both packed formats store a contiguous action row for each private hand.
struct DecisionRows {
    std::size_t nk = 0;
    std::size_t H = 0;
    std::size_t cell_off = 0;
    std::size_t hand_off = 0;
    std::vector<double> p, reg, delta, avg;

    void allocate(std::size_t hands, std::size_t& cells, std::size_t& hand_count) {
        H = hands;
        cell_off = cells;
        hand_off = hand_count;
        cells += H * nk;
        hand_count += H;
        p.resize(H * nk);
        reg.resize(H * nk);
        delta.resize(H * nk);
        avg.resize(H * nk);
    }

    void set_policy(const std::vector<double>& weights, const std::uint8_t* frozen_mask,
                    const double* frozen_probs) {
        for (std::size_t h = 0; h < H; ++h) {
            const auto offset = h * nk;
            if (frozen_mask && frozen_mask[hand_off + h])
                std::copy_n(frozen_probs + cell_off + offset, nk, p.begin() + offset);
            else
                regret_match(weights.data() + offset, p.data() + offset, nk);
        }
    }

    void start_round(const std::uint8_t* mask = nullptr, const double* frozen = nullptr) {
        std::ranges::fill(delta, 0.);
        set_policy(reg, mask, frozen);
    }

    void update_regrets() {
        for (auto [regret, change] : std::views::zip(reg, delta)) regret = finish_regret(regret + change);
    }

    void write_average(double* out, const std::uint8_t* mask = nullptr, const double* frozen = nullptr) {
        set_policy(avg, mask, frozen);
        std::ranges::copy(p, out + cell_off);
    }
};

// The response chooses one action per private hand after summing over compatible deals.
double packed_best_response(const auto& nodes, std::size_t root, const std::int32_t* children,
                            std::span<const double> weights, const std::int32_t* hands, int target,
                            const auto& terminal_value, const auto& probability,
                            const std::uint8_t* locked = nullptr) {
    const auto pairs = std::views::iota(std::size_t{0}, weights.size());
    const auto indices = std::views::iota(std::size_t{0}, nodes.size());
    const auto count = weights.size();
    std::vector<double> reach(nodes.size() * count), values(nodes.size() * count);
    for (auto m : pairs) reach[root * count + m] = 1.;
    for (auto i : indices | std::views::drop(root)) {
        const auto& n = nodes[i];
        if (n.terminal()) continue;
        for (auto m : pairs) {
            for (std::size_t k = 0; k < n.nk; ++k) {
                const auto child = children[n.child_off + k];
                const double p = n.decision_actor() == target ? 1. : probability(n, m, k);
                reach[child * count + m] = reach[i * count + m] * p;
            }
        }
    }

    const double sign = target == 0 ? 1. : -1.;
    for (auto i : indices | std::views::reverse) {
        const auto& n = nodes[i];
        if (n.terminal()) {
            for (auto m : pairs) values[i * count + m] = sign * terminal_value(n, m);
            continue;
        }
        auto child_value = [&](std::size_t m, std::size_t k) {
            return values[children[n.child_off + k] * count + m];
        };
        const bool responds = n.decision_actor() == target;
        std::vector<std::size_t> best;
        if (responds) {
            std::vector<double> gains(n.H * n.nk);
            for (auto m : pairs) {
                const auto offset = hands[m] * n.nk;
                const double w = weights[m] * reach[i * count + m];
                for (std::size_t k = 0; k < n.nk; ++k) gains[offset + k] += w * child_value(m, k);
            }
            best.reserve(n.H);
            for (std::size_t h = 0; h < n.H; ++h) {
                auto row = std::span(gains).subspan(h * n.nk, n.nk);
                best.push_back(std::ranges::max_element(row) - row.begin());
            }
        }
        for (auto m : pairs) {
            if (responds && !(locked && locked[n.hand_off + hands[m]])) {
                values[i * count + m] = child_value(m, best[hands[m]]);
            } else {
                double value = 0.;
                for (std::size_t k = 0; k < n.nk; ++k) value += probability(n, m, k) * child_value(m, k);
                values[i * count + m] = value;
            }
        }
    }
    double total = 0.;
    for (auto m : pairs) total += weights[m] * values[root * count + m];
    return total;
}

} // namespace

// Packed trees used by the reference HTTP and offline solvers. Nodes are parent-first.
extern "C" std::int32_t gto_solve_river_tree(
    double pot,
    std::uint32_t iterations,
    std::uint32_t num_ranges_0,
    std::uint32_t num_ranges_1,
    const std::int32_t* pair_aa,
    const std::int32_t* pair_bb,
    const std::int8_t* pair_ds,
    const double* pair_ww,
    std::uint32_t num_pairs,
    const std::int32_t* node_meta,
    const double* node_inv,
    std::uint32_t num_nodes,
    std::uint32_t root_idx,
    const std::int32_t* node_children,
    const std::uint8_t* frozen_mask,
    const double* frozen_probs,
    double* out_probs,
    double* out_evs,
    double* out_actual_reach,
    double* out_cf_reach,
    double* out_scalars
) {
    return riverbench::wasm_result::checked([&] {
        struct RNode : DecisionRows {
            int actor = -1;
            bool terminal() const { return actor < 0; }
            int decision_actor() const { return actor; }
            int term_kind = 0;
            int winner = 0;
            double inv0 = 0.0;
            double inv1 = 0.0;
            std::size_t child_off = 0;
        };

        std::vector<RNode> nodes(num_nodes);
        std::size_t total_cells = 0;
        std::size_t total_hands = 0;
        for (std::uint32_t ni = 0; ni < num_nodes; ++ni) {
            auto& n = nodes[ni];
            const std::size_t m = static_cast<std::size_t>(ni) * 5;
            n.actor = node_meta[m + 0];
            n.term_kind = node_meta[m + 1];
            n.winner = node_meta[m + 2];
            n.child_off = static_cast<std::size_t>(node_meta[m + 3]);
            n.nk = static_cast<std::size_t>(node_meta[m + 4]);
            n.inv0 = node_inv[ni * 2 + 0];
            n.inv1 = node_inv[ni * 2 + 1];
            if (n.actor >= 0) {
                n.allocate(n.actor == 0 ? num_ranges_0 : num_ranges_1, total_cells, total_hands);
            }
        }

        const double h_pot = pot * 0.5;
        auto terminal_val = [&](const RNode& n, int d) -> double {
            return n.term_kind == 2
                ? static_cast<double>(d) * (h_pot + n.inv0)
                : (n.winner == 0 ? 1.0 : -1.0) * (h_pot + (n.winner == 0 ? n.inv1 : n.inv0));
        };

        std::vector<double> vals(num_nodes, 0.0), reach_o(num_nodes, 0.0), reach_i(num_nodes, 0.0);
        auto backward = [&](int i, int j, int d) {
            for (std::uint32_t r = num_nodes; r > 0; --r) {
                const std::uint32_t ni = r - 1;
                const auto& n = nodes[ni];
                if (n.actor < 0) {
                    vals[ni] = terminal_val(n, d);
                    continue;
                }
                const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? i : j) * n.nk;
                double x = 0.0;
                for (std::size_t k = 0; k < n.nk; ++k) x += n.p[st + k] * vals[node_children[n.child_off + k]];
                vals[ni] = x;
            }
        };
        for (std::uint64_t t = 1; t <= iterations; ++t) {
            const double weight = static_cast<double>(t);
            for (auto& n : nodes) if (n.actor >= 0) n.start_round(frozen_mask, frozen_probs);

            for (std::uint32_t m = 0; m < num_pairs; ++m) {
                const int i = pair_aa[m];
                const int j = pair_bb[m];
                const int d = pair_ds[m];
                const double w = pair_ww[m];

                backward(i, j, d);

                reach_o[root_idx] = 1.0;
                reach_i[root_idx] = 1.0;
                for (std::uint32_t ni = root_idx; ni < num_nodes; ++ni) {
                    auto& n = nodes[ni];
                    if (n.actor < 0) continue;
                    const int h = n.actor == 0 ? i : j;
                    const std::size_t st = static_cast<std::size_t>(h) * n.nk;
                    const double cf = n.actor == 0 ? w * reach_i[ni] : -w * reach_o[ni];
                    const double own = n.actor == 0 ? reach_o[ni] : reach_i[ni];
                    const bool is_frozen = frozen_mask[n.hand_off + h] != 0;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        const int child = node_children[n.child_off + k];
                        const double p = n.p[st + k];
                        reach_o[child] = reach_o[ni] * (n.actor == 0 ? p : 1.0);
                        reach_i[child] = reach_i[ni] * (n.actor == 1 ? p : 1.0);
                        if (!is_frozen) n.delta[st + k] += cf * (vals[child] - vals[ni]);
                        n.avg[st + k] += own * weight * w * p;
                    }
                }
            }

            for (auto& n : nodes) if (n.actor >= 0) n.update_regrets();
        }

        std::fill(out_evs, out_evs + total_cells, 0.0);
        std::fill(out_actual_reach, out_actual_reach + total_hands, 0.0);
        std::fill(out_cf_reach, out_cf_reach + total_hands, 0.0);

        for (auto& n : nodes) if (n.actor >= 0) n.write_average(out_probs, frozen_mask, frozen_probs);

        double oop_value = 0.0;
        for (std::uint32_t m = 0; m < num_pairs; ++m) {
            const int i = pair_aa[m];
            const int j = pair_bb[m];
            const int d = pair_ds[m];
            const double w = pair_ww[m];

            backward(i, j, d);
            oop_value += w * vals[root_idx];
            reach_o[root_idx] = 1.0;
            reach_i[root_idx] = 1.0;
            for (std::uint32_t ni = root_idx; ni < num_nodes; ++ni) {
                const auto& n = nodes[ni];
                if (n.actor < 0) continue;
                const int h = n.actor == 0 ? i : j;
                const std::size_t st = static_cast<std::size_t>(h) * n.nk;
                const double cf = n.actor == 0 ? w * reach_i[ni] : w * reach_o[ni];
                const double sign = n.actor == 0 ? 1.0 : -1.0;
                out_cf_reach[n.hand_off + h] += cf;
                out_actual_reach[n.hand_off + h] += w * reach_o[ni] * reach_i[ni];
                for (std::size_t k = 0; k < n.nk; ++k) {
                    const int child = node_children[n.child_off + k];
                    const double p = n.p[st + k];
                    reach_o[child] = reach_o[ni] * (n.actor == 0 ? p : 1.0);
                    reach_i[child] = reach_i[ni] * (n.actor == 1 ? p : 1.0);
                    out_evs[n.cell_off + st + k] += cf * sign * vals[child];
                }
            }
        }

        auto best_response = [&](int target, bool constrained) {
            auto probability = [&](const RNode& n, std::size_t m, std::size_t k) {
                return n.p[(n.actor == 0 ? pair_aa[m] : pair_bb[m]) * n.nk + k];
            };
            return packed_best_response(nodes, root_idx, node_children, {pair_ww, num_pairs},
                target == 0 ? pair_aa : pair_bb, target,
                [&](const RNode& n, std::size_t m) { return terminal_val(n, pair_ds[m]); },
                probability, constrained ? frozen_mask : nullptr);
        };

        const double nash_conv = std::max(0.0, best_response(0, false) + best_response(1, false));
        const bool any_frozen = std::ranges::any_of(std::span(frozen_mask, total_hands), std::identity{});
        const double constrained_nash_conv = any_frozen
            ? std::max(0.0, best_response(0, true) + best_response(1, true))
            : nash_conv;

        out_scalars[0] = oop_value;
        out_scalars[1] = nash_conv;
        out_scalars[2] = constrained_nash_conv;
        return 0;
    });
}

// ============================================================================
// 4. Exact Multi-Street Public-Tree CFR+ (Turn+River / Flop+Turn+River)
// node_meta per node (5 int32s): [kind (0=terminal, 1=chance, 2=decision), actor (0,1), child_off, nk, aux_idx (term_idx or chance_edge_off)]
// ============================================================================

extern "C" std::int32_t gto_solve_public_tree(
    std::uint32_t iterations,
    std::uint32_t num_ranges_0,
    std::uint32_t num_ranges_1,
    const std::int32_t* pair_aa,
    const std::int32_t* pair_bb,
    const double* pair_ww,
    std::uint32_t num_pairs,
    const std::int32_t* node_meta,
    std::uint32_t num_nodes,
    std::uint32_t root_idx,
    const std::int32_t* node_children,
    std::uint32_t /*total_children*/,
    const double* chance_probs,
    const double* terminal_payoffs,
    double* out_probs,
    double* out_evs,
    double* out_node_reach,
    double* out_chance_edge_reach,
    double* out_actual_reach,
    double* out_cf_reach,
    double* out_scalars
) {
    return riverbench::wasm_result::checked([&] {
        struct PNode : DecisionRows {
            int kind = 0; // 0=terminal, 1=chance, 2=decision
            int actor = 0;
            std::size_t child_off = 0;
            std::size_t aux_idx = 0;
            bool terminal() const { return kind == 0; }
            int decision_actor() const { return kind == 1 ? -1 : actor; }
        };

        std::vector<PNode> nodes(num_nodes);
        std::size_t total_cells = 0;
        std::size_t total_hands = 0;
        std::size_t total_chance_edges = 0;
        for (std::uint32_t ni = 0; ni < num_nodes; ++ni) {
            auto& n = nodes[ni];
            const std::size_t m = static_cast<std::size_t>(ni) * 5;
            n.kind = node_meta[m + 0];
            n.actor = node_meta[m + 1];
            n.child_off = static_cast<std::size_t>(node_meta[m + 2]);
            n.nk = static_cast<std::size_t>(node_meta[m + 3]);
            n.aux_idx = static_cast<std::size_t>(node_meta[m + 4]);
            if (n.kind == 1) {
                total_chance_edges = std::max(total_chance_edges, n.aux_idx + n.nk);
            } else if (n.kind == 2) {
                n.allocate(n.actor == 0 ? num_ranges_0 : num_ranges_1, total_cells, total_hands);
            }
        }

        const std::size_t M = num_pairs;
        std::vector<double> vals(num_nodes, 0.0), ro(num_nodes, 0.0), ri(num_nodes, 0.0), rc(num_nodes, 0.0);

        auto q_prob = [&](std::size_t m, const PNode& n, std::size_t k) -> double {
            return chance_probs[(n.aux_idx + k) * M + m];
        };
        auto term_val = [&](const PNode& n, std::size_t m) -> double {
            return terminal_payoffs[n.aux_idx * M + m];
        };

        auto backward = [&](int i, int j, std::size_t m) {
            for (std::uint32_t r = num_nodes; r > 0; --r) {
                const std::uint32_t ni = r - 1;
                const auto& n = nodes[ni];
                if (n.kind == 0) {
                    vals[ni] = term_val(n, m);
                    continue;
                }
                double value = 0.0;
                if (n.kind == 1) {
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        value += q_prob(m, n, k) * vals[node_children[n.child_off + k]];
                    }
                } else {
                    const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? i : j) * n.nk;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        value += n.p[st + k] * vals[node_children[n.child_off + k]];
                    }
                }
                vals[ni] = value;
            }
        };

        for (std::uint64_t t = 1; t <= iterations; ++t) {
            const double weight = static_cast<double>(t);
            for (auto& n : nodes) if (n.kind == 2) n.start_round();

            for (std::size_t m = 0; m < M; ++m) {
                const int i = pair_aa[m];
                const int j = pair_bb[m];
                const double w = pair_ww[m];
                backward(i, j, m);
                ro[root_idx] = 1.0;
                ri[root_idx] = 1.0;
                rc[root_idx] = 1.0;

                for (std::uint32_t ni = root_idx; ni < num_nodes; ++ni) {
                    auto& n = nodes[ni];
                    if (n.kind == 0) continue;
                    if (n.kind == 1) {
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            const int child = node_children[n.child_off + k];
                            ro[child] = ro[ni];
                            ri[child] = ri[ni];
                            rc[child] = rc[ni] * q_prob(m, n, k);
                        }
                        continue;
                    }
                    const int h = n.actor == 0 ? i : j;
                    const std::size_t st = static_cast<std::size_t>(h) * n.nk;
                    const double chance = rc[ni] * w;
                    const double cf = chance * (n.actor == 0 ? ri[ni] : -ro[ni]);
                    const double own_reach = chance * (n.actor == 0 ? ro[ni] : ri[ni]) * weight;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        const int child = node_children[n.child_off + k];
                        const double p = n.p[st + k];
                        rc[child] = rc[ni];
                        ro[child] = ro[ni] * (n.actor == 0 ? p : 1.0);
                        ri[child] = ri[ni] * (n.actor == 1 ? p : 1.0);
                        n.delta[st + k] += cf * (vals[child] - vals[ni]);
                        n.avg[st + k] += own_reach * p;
                    }
                }
            }

            for (auto& n : nodes) if (n.kind == 2) n.update_regrets();
        }

        std::fill(out_node_reach, out_node_reach + num_nodes, 0.0);
        std::fill(out_chance_edge_reach, out_chance_edge_reach + total_chance_edges, 0.0);
        std::fill(out_evs, out_evs + total_cells, 0.0);
        std::fill(out_actual_reach, out_actual_reach + total_hands, 0.0);
        std::fill(out_cf_reach, out_cf_reach + total_hands, 0.0);

        for (auto& n : nodes) if (n.kind == 2) n.write_average(out_probs);

        double oop_value = 0.0;
        for (std::size_t m = 0; m < M; ++m) {
            const int i = pair_aa[m];
            const int j = pair_bb[m];
            const double w = pair_ww[m];
            backward(i, j, m);
            oop_value += w * vals[root_idx];
            ro[root_idx] = 1.0;
            ri[root_idx] = 1.0;
            rc[root_idx] = 1.0;

            for (std::uint32_t ni = root_idx; ni < num_nodes; ++ni) {
                const auto& n = nodes[ni];
                const double chance = rc[ni] * w;
                const double actual = ro[ni] * ri[ni] * chance;
                out_node_reach[ni] += actual;
                if (n.kind == 0) continue;
                if (n.kind == 1) {
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        const int child = node_children[n.child_off + k];
                        const double p = q_prob(m, n, k);
                        ro[child] = ro[ni];
                        ri[child] = ri[ni];
                        rc[child] = rc[ni] * p;
                        out_chance_edge_reach[n.aux_idx + k] += actual * p;
                    }
                } else {
                    const int h = n.actor == 0 ? i : j;
                    const std::size_t st = static_cast<std::size_t>(h) * n.nk;
                    const double cf = chance * (n.actor == 0 ? ri[ni] : ro[ni]);
                    const double sign = n.actor == 0 ? 1.0 : -1.0;
                    out_cf_reach[n.hand_off + h] += cf;
                    out_actual_reach[n.hand_off + h] += actual;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        const double p = n.p[st + k];
                        const int child = node_children[n.child_off + k];
                        out_evs[n.cell_off + st + k] += cf * sign * vals[child];
                        rc[child] = rc[ni];
                        ro[child] = ro[ni] * (n.actor == 0 ? p : 1.0);
                        ri[child] = ri[ni] * (n.actor == 1 ? p : 1.0);
                    }
                }
            }
        }

        auto best_response = [&](int target) {
            auto probability = [&](const PNode& n, std::size_t m, std::size_t k) {
                if (n.kind == 1) return q_prob(m, n, k);
                return n.p[(n.actor == 0 ? pair_aa[m] : pair_bb[m]) * n.nk + k];
            };
            return packed_best_response(nodes, root_idx, node_children, {pair_ww, num_pairs},
                target == 0 ? pair_aa : pair_bb, target, term_val, probability);
        };

        out_scalars[0] = oop_value;
        out_scalars[1] = std::max(0.0, best_response(0) + best_response(1));
        return 0;
    });
}
