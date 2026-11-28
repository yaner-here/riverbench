#pragma once

#include <cstddef>
#include <cstdint>

extern "C" {

void* gto_alloc(std::uint32_t bytes);
void gto_free(void* ptr);

const char* gto_last_error();

// Single-threaded MCCFR for a replayed three- or four-player NLHE preflop node.
// Returns a status code and writes root strategy and evaluation to gto_output_data().
uint32_t gto_sample_preflop_create(const char* model_text, uint32_t model_len,
                                   const char* trace_text, uint32_t trace_len, uint32_t seed);
int gto_sample_preflop_step(uint32_t id, uint32_t iterations);
int gto_sample_preflop_report(uint32_t id, uint32_t evaluations_low, uint32_t evaluations_high);
void gto_sample_preflop_destroy(uint32_t id);
int gto_sample_preflop(const char* model_text, uint32_t model_len, const char* trace_text,
                       uint32_t trace_len, uint32_t seed, uint32_t iterations, uint32_t evaluations);
const char* gto_output_data();
std::uint32_t gto_output_size();

// Exact solve of an explicit poker model. A replay trace snapshots the live decision.
// Returns 2 when the explicit tree exceeds the configured resource budget.
int gto_solve_full_tree(const char* model_text, uint32_t model_len, const char* trace_text, uint32_t trace_len);

std::uint32_t gto_rank_hand(
    std::uint32_t variant,
    const std::uint32_t* hand_cards,
    std::uint32_t hand_len,
    const std::uint32_t* board_cards
);

// 1. Stateful Compact Multi-Street Postflop Solver (River / Turn+River / Flop+Turn+River; NLHE / PLO4 / PLO5; Vanilla / CFR+ / DCFR)
// flags bitmask: 1 = single_precision, 2 = compress_runouts, 4 = initial_street_only
std::uint32_t gto_compact_create(const char* model_text, std::uint32_t model_len, std::uint32_t flags);
std::int32_t gto_compact_step(std::uint32_t session_id, std::uint32_t batch_iterations);
std::int32_t gto_compact_finalize(std::uint32_t session_id);
void gto_compact_destroy(std::uint32_t session_id);

// 2. Stateful Fast Single-Street / Multiway / Preflop CFR+ Solver (NLHE / PLO4 / PLO5)
// node_meta layout per node (7 int32s): [actor (-1,0,1), terminal_kind (0=none,1=fold,2=showdown), winner (-1,0,1), multiway_scale (0=none,1=vil_vs_bet,2=vil_after_check), child_offset, child_count, pad]
// node_inv layout per node (2 doubles): [inv0, inv1]
std::uint32_t gto_fast_create(
    std::uint32_t variant,
    std::uint32_t hole_count,
    double pot,
    std::uint32_t num_opponents,
    std::uint32_t iterations,
    std::uint32_t draws_needed,
    const std::uint32_t* board_cards,
    std::uint32_t board_len,
    const std::uint32_t* runout_boards,
    std::uint32_t num_runouts,
    const std::uint32_t* remaining_deck,
    std::uint32_t remaining_deck_len,
    const std::uint32_t* hero_cards,
    std::uint32_t hero_count,
    const double* villain_weights,
    const std::uint32_t* villain_cards,
    std::uint32_t villain_count,
    const std::int32_t* pair_aa,
    const std::int32_t* pair_bb,
    const double* pair_ww,
    std::uint32_t num_pairs,
    const std::int32_t* node_meta,
    const double* node_inv,
    std::uint32_t num_nodes,
    const std::int32_t* node_children,
    std::uint32_t total_children,
    const std::uint8_t* root_locked_mask,
    const double* root_locked_probs,
    std::int32_t first_agg_child_idx
);
std::int32_t gto_fast_step_runouts(std::uint32_t session_id, std::uint32_t batch_runouts);
std::int32_t gto_fast_step_cfr(std::uint32_t session_id, std::uint32_t batch_iterations);
std::int32_t gto_fast_finalize(
    std::uint32_t session_id,
    double* out_root_probs,
    double* out_root_action_evs,
    double* out_hero_eq,
    double* out_hero_cf_reach,
    double* out_hero_blocked_vil_fold,
    double* out_vil_fold_prob,
    double* out_scalars
);
void gto_fast_destroy(std::uint32_t session_id);

// 3. Zero-copy Exact River Public-Tree CFR+ + Constrained/Unconstrained Best Response
std::int32_t gto_solve_river_tree(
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
);

// 4. Zero-copy Exact Multi-Street Public-Tree CFR+ (Turn+River / Flop+Turn+River) + Unilateral Best Response
std::int32_t gto_solve_public_tree(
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
    std::uint32_t total_children,
    const double* chance_probs,
    const double* terminal_payoffs,
    double* out_probs,
    double* out_evs,
    double* out_node_reach,
    double* out_chance_edge_reach,
    double* out_actual_reach,
    double* out_cf_reach,
    double* out_scalars
);

}  // extern "C"
