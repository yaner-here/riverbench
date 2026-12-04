#include "wasm_result.hpp"
#include <algorithm>
#include <cstdint>
#include <vector>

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
        struct RNode {
            int actor = -1;
            int term_kind = 0;
            int winner = 0;
            double inv0 = 0.0;
            double inv1 = 0.0;
            std::size_t child_off = 0;
            std::size_t nk = 0;
            std::size_t H = 0;
            std::size_t cell_off = 0;
            std::size_t hand_off = 0;
            std::vector<double> p, reg, delta, avg;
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
                n.H = n.actor == 0 ? num_ranges_0 : num_ranges_1;
                n.cell_off = total_cells;
                n.hand_off = total_hands;
                const std::size_t N = n.H * n.nk;
                total_cells += N;
                total_hands += n.H;
                n.p.assign(N, 0.0);
                n.reg.assign(N, 0.0);
                n.delta.assign(N, 0.0);
                n.avg.assign(N, 0.0);
            }
        }

        const double h_pot = pot * 0.5;
        auto terminal_val = [&](const RNode& n, int d) -> double {
            return n.term_kind == 2
                ? static_cast<double>(d) * (h_pot + n.inv0)
                : (n.winner == 0 ? 1.0 : -1.0) * (h_pot + (n.winner == 0 ? n.inv1 : n.inv0));
        };

        std::vector<double> vals(num_nodes, 0.0), reach_o(num_nodes, 0.0), reach_i(num_nodes, 0.0);
        for (std::uint32_t t = 1; t <= iterations; ++t) {
            for (auto& n : nodes) {
                if (n.actor < 0) continue;
                std::fill(n.delta.begin(), n.delta.end(), 0.0);
                const double unif = 1.0 / static_cast<double>(n.nk);
                for (std::size_t h = 0; h < n.H; ++h) {
                    const std::size_t base = h * n.nk;
                    if (frozen_mask[n.hand_off + h]) {
                        for (std::size_t k = 0; k < n.nk; ++k) n.p[base + k] = frozen_probs[n.cell_off + base + k];
                    } else {
                        double total = 0.0;
                        for (std::size_t k = 0; k < n.nk; ++k) total += n.reg[base + k];
                        for (std::size_t k = 0; k < n.nk; ++k) n.p[base + k] = total > 0.0 ? n.reg[base + k] / total : unif;
                    }
                }
            }

            for (std::uint32_t m = 0; m < num_pairs; ++m) {
                const int i = pair_aa[m];
                const int j = pair_bb[m];
                const int d = pair_ds[m];
                const double w = pair_ww[m];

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
                        n.avg[st + k] += own * static_cast<double>(t) * w * p;
                    }
                }
            }

            for (auto& n : nodes) {
                if (n.actor < 0) continue;
                for (std::size_t k = 0; k < n.p.size(); ++k) n.reg[k] = std::max(0.0, n.reg[k] + n.delta[k]);
            }
        }

        std::fill(out_evs, out_evs + total_cells, 0.0);
        std::fill(out_actual_reach, out_actual_reach + total_hands, 0.0);
        std::fill(out_cf_reach, out_cf_reach + total_hands, 0.0);

        for (auto& n : nodes) {
            if (n.actor < 0) continue;
            const double unif = 1.0 / static_cast<double>(n.nk);
            for (std::size_t h = 0; h < n.H; ++h) {
                const std::size_t st = h * n.nk;
                if (frozen_mask[n.hand_off + h]) {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[st + k] = frozen_probs[n.cell_off + st + k];
                } else {
                    double total = 0.0;
                    for (std::size_t k = 0; k < n.nk; ++k) total += n.avg[st + k];
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[st + k] = total > 0.0 ? n.avg[st + k] / total : unif;
                }
                for (std::size_t k = 0; k < n.nk; ++k) out_probs[n.cell_off + st + k] = n.p[st + k];
            }
        }

        double oop_value = 0.0;
        for (std::uint32_t m = 0; m < num_pairs; ++m) {
            const int i = pair_aa[m];
            const int j = pair_bb[m];
            const int d = pair_ds[m];
            const double w = pair_ww[m];

            for (std::uint32_t r = num_nodes; r > 0; --r) {
                const std::uint32_t ni = r - 1;
                const auto& n = nodes[ni];
                if (n.actor < 0) {
                    vals[ni] = terminal_val(n, d);
                    continue;
                }
                const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? i : j) * n.nk;
                double q = 0.0;
                for (std::size_t k = 0; k < n.nk; ++k) q += n.p[st + k] * vals[node_children[n.child_off + k]];
                vals[ni] = q;
            }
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

        auto best_response = [&](int target, bool constrained) -> double {
            const std::size_t M = num_pairs;
            std::vector<double> vs(num_nodes * M, 0.0), opp_r(num_nodes * M, 0.0);
            for (std::size_t m = 0; m < M; ++m) opp_r[root_idx * M + m] = 1.0;
            for (std::uint32_t ni = root_idx; ni < num_nodes; ++ni) {
                const auto& n = nodes[ni];
                if (n.actor < 0) continue;
                for (std::size_t m = 0; m < M; ++m) {
                    const double reach = opp_r[ni * M + m];
                    const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? pair_aa[m] : pair_bb[m]) * n.nk;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        const int child = node_children[n.child_off + k];
                        opp_r[static_cast<std::size_t>(child) * M + m] = reach * (n.actor == target ? 1.0 : n.p[st + k]);
                    }
                }
            }
            const double sign = target == 0 ? 1.0 : -1.0;
            for (std::uint32_t r = num_nodes; r > 0; --r) {
                const std::uint32_t ni = r - 1;
                const auto& n = nodes[ni];
                if (n.actor < 0) {
                    for (std::size_t m = 0; m < M; ++m) vs[ni * M + m] = sign * terminal_val(n, pair_ds[m]);
                    continue;
                }
                if (n.actor != target) {
                    for (std::size_t m = 0; m < M; ++m) {
                        const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? pair_aa[m] : pair_bb[m]) * n.nk;
                        double v = 0.0;
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            v += n.p[st + k] * vs[static_cast<std::size_t>(node_children[n.child_off + k]) * M + m];
                        }
                        vs[ni * M + m] = v;
                    }
                    continue;
                }
                std::vector<double> cf(n.H * n.nk, 0.0);
                std::vector<std::size_t> pick(n.H, 0);
                for (std::size_t m = 0; m < M; ++m) {
                    const int h = target == 0 ? pair_aa[m] : pair_bb[m];
                    const double w = pair_ww[m] * opp_r[ni * M + m];
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        cf[static_cast<std::size_t>(h) * n.nk + k] += w * vs[static_cast<std::size_t>(node_children[n.child_off + k]) * M + m];
                    }
                }
                for (std::size_t h = 0; h < n.H; ++h) {
                    for (std::size_t k = 1; k < n.nk; ++k) {
                        if (cf[h * n.nk + k] > cf[h * n.nk + pick[h]]) pick[h] = k;
                    }
                }
                for (std::size_t m = 0; m < M; ++m) {
                    const int h = target == 0 ? pair_aa[m] : pair_bb[m];
                    if (constrained && frozen_mask[n.hand_off + h]) {
                        double v = 0.0;
                        const std::size_t base = static_cast<std::size_t>(h) * n.nk;
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            v += frozen_probs[n.cell_off + base + k] * vs[static_cast<std::size_t>(node_children[n.child_off + k]) * M + m];
                        }
                        vs[ni * M + m] = v;
                    } else {
                        vs[ni * M + m] = vs[static_cast<std::size_t>(node_children[n.child_off + pick[h]]) * M + m];
                    }
                }
            }
            double total = 0.0;
            for (std::size_t m = 0; m < M; ++m) total += pair_ww[m] * vs[root_idx * M + m];
            return total;
        };

        const double nash_conv = std::max(0.0, best_response(0, false) + best_response(1, false));
        bool any_frozen = false;
        for (std::size_t h = 0; h < total_hands; ++h) if (frozen_mask[h]) { any_frozen = true; break; }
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
        struct PNode {
            int kind = 0; // 0=terminal, 1=chance, 2=decision
            int actor = 0;
            std::size_t child_off = 0;
            std::size_t nk = 0;
            std::size_t aux_idx = 0;
            std::size_t H = 0;
            std::size_t cell_off = 0;
            std::size_t hand_off = 0;
            std::vector<double> p, reg, delta, avg;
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
                n.H = n.actor == 0 ? num_ranges_0 : num_ranges_1;
                n.cell_off = total_cells;
                n.hand_off = total_hands;
                const std::size_t N = n.H * n.nk;
                total_cells += N;
                total_hands += n.H;
                n.p.assign(N, 0.0);
                n.reg.assign(N, 0.0);
                n.delta.assign(N, 0.0);
                n.avg.assign(N, 0.0);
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

        for (std::uint32_t t = 1; t <= iterations; ++t) {
            for (auto& n : nodes) {
                if (n.kind != 2) continue;
                std::fill(n.delta.begin(), n.delta.end(), 0.0);
                const double unif = 1.0 / static_cast<double>(n.nk);
                for (std::size_t h = 0; h < n.H; ++h) {
                    const std::size_t st = h * n.nk;
                    double sum = 0.0;
                    for (std::size_t k = 0; k < n.nk; ++k) sum += n.reg[st + k];
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[st + k] = sum > 0.0 ? n.reg[st + k] / sum : unif;
                }
            }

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
                    const double own_reach = chance * (n.actor == 0 ? ro[ni] : ri[ni]) * static_cast<double>(t);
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

            for (auto& n : nodes) {
                if (n.kind != 2) continue;
                for (std::size_t k = 0; k < n.p.size(); ++k) n.reg[k] = std::max(0.0, n.reg[k] + n.delta[k]);
            }
        }

        std::fill(out_node_reach, out_node_reach + num_nodes, 0.0);
        std::fill(out_chance_edge_reach, out_chance_edge_reach + total_chance_edges, 0.0);
        std::fill(out_evs, out_evs + total_cells, 0.0);
        std::fill(out_actual_reach, out_actual_reach + total_hands, 0.0);
        std::fill(out_cf_reach, out_cf_reach + total_hands, 0.0);

        for (auto& n : nodes) {
            if (n.kind != 2) continue;
            const double unif = 1.0 / static_cast<double>(n.nk);
            for (std::size_t h = 0; h < n.H; ++h) {
                const std::size_t st = h * n.nk;
                double sum = 0.0;
                for (std::size_t k = 0; k < n.nk; ++k) sum += n.avg[st + k];
                for (std::size_t k = 0; k < n.nk; ++k) {
                    n.p[st + k] = sum > 0.0 ? n.avg[st + k] / sum : unif;
                    out_probs[n.cell_off + st + k] = n.p[st + k];
                }
            }
        }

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

        auto best_response = [&](int target) -> double {
            std::vector<double> v(num_nodes * M, 0.0), cf_r(num_nodes * M, 0.0);
            for (std::size_t m = 0; m < M; ++m) cf_r[root_idx * M + m] = 1.0;
            for (std::uint32_t ni = root_idx; ni < num_nodes; ++ni) {
                const auto& n = nodes[ni];
                if (n.kind == 0) continue;
                for (std::size_t m = 0; m < M; ++m) {
                    const double r = cf_r[ni * M + m];
                    const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? pair_aa[m] : pair_bb[m]) * n.nk;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        const int child = node_children[n.child_off + k];
                        cf_r[static_cast<std::size_t>(child) * M + m] =
                            r * (n.kind == 1 ? q_prob(m, n, k) : (n.actor == target ? 1.0 : n.p[st + k]));
                    }
                }
            }
            const double sign = target == 0 ? 1.0 : -1.0;
            for (std::uint32_t r = num_nodes; r > 0; --r) {
                const std::uint32_t ni = r - 1;
                const auto& n = nodes[ni];
                const std::size_t base = static_cast<std::size_t>(ni) * M;
                if (n.kind == 0) {
                    for (std::size_t m = 0; m < M; ++m) v[base + m] = sign * term_val(n, m);
                    continue;
                }
                if (n.kind == 1 || n.actor != target) {
                    for (std::size_t m = 0; m < M; ++m) {
                        const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? pair_aa[m] : pair_bb[m]) * n.nk;
                        double q = 0.0;
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            const int child = node_children[n.child_off + k];
                            q += (n.kind == 1 ? q_prob(m, n, k) : n.p[st + k]) * v[static_cast<std::size_t>(child) * M + m];
                        }
                        v[base + m] = q;
                    }
                } else {
                    std::vector<double> values(n.H * n.nk, 0.0);
                    std::vector<std::size_t> chosen(n.H, 0);
                    for (std::size_t m = 0; m < M; ++m) {
                        const int h = target == 0 ? pair_aa[m] : pair_bb[m];
                        const double weight = pair_ww[m] * cf_r[base + m];
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            const int child = node_children[n.child_off + k];
                            values[static_cast<std::size_t>(h) * n.nk + k] += weight * v[static_cast<std::size_t>(child) * M + m];
                        }
                    }
                    for (std::size_t h = 0; h < n.H; ++h) {
                        for (std::size_t k = 1; k < n.nk; ++k) {
                            if (values[h * n.nk + k] > values[h * n.nk + chosen[h]]) chosen[h] = k;
                        }
                    }
                    for (std::size_t m = 0; m < M; ++m) {
                        const int h = target == 0 ? pair_aa[m] : pair_bb[m];
                        const int child = node_children[n.child_off + chosen[h]];
                        v[base + m] = v[static_cast<std::size_t>(child) * M + m];
                    }
                }
            }
            double total = 0.0;
            for (std::size_t m = 0; m < M; ++m) total += pair_ww[m] * v[root_idx * M + m];
            return total;
        };

        out_scalars[0] = oop_value;
        out_scalars[1] = std::max(0.0, best_response(0) + best_response(1));
        return 0;
    });
}
