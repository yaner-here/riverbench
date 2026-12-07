#include <gto/replay.hpp>
#include <gto/sampled.hpp>

#include "exact.hpp"
#include "tree.hpp"

#include <algorithm>
#include <charconv>
#include <cmath>
#include <condition_variable>
#include <deque>
#include <exception>
#include <functional>
#include <limits>
#include <map>
#include <mutex>
#include <numeric>
#include <random>
#include <stdexcept>
#include <string>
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

        struct UpdateRule {
            Round (*round)(double iteration);
            double (*weight_through)(double iterations);
        };

        const UpdateRule vanilla{[](double) -> Round { return {}; }, [](double t) { return t; }};

        // Regret matching+ clips after the round. Linear averaging uses delay zero.
        const UpdateRule plus{[](double t) -> Round { return {1, 0, t}; }, [](double t) { return t * (t + 1) / 2; }};

        // DCFR(1.5, 0, 2). Accumulating t^2 times the realization plan is
        // equivalent, after normalization, to discounting past strategy sums.
        const UpdateRule discounted{
            [](double t) -> Round {
                const double power = t * std::sqrt(t);
                return {power / (power + 1), .5, t * t};
            },
            [](double t) { return t * (t + 1) * (2 * t + 1) / 6; }
        };

        const UpdateRule &rule(Algorithm algorithm) {
            switch(algorithm) {
            case Algorithm::cfr: return vanilla;
            case Algorithm::cfr_plus: return plus;
            case Algorithm::dcfr: return discounted;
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

        std::size_t action_from_draw(const double *policy, std::size_t count, double draw) {
            std::size_t last_positive = 0;
            for(std::size_t a = 0; a < count; ++a) {
                if(policy[a] <= 0) continue;
                last_positive = a;
                if((draw -= policy[a]) < 0) break;
            }
            return last_positive;
        }

        using ChildValue = double (*)(void *, std::size_t);
        inline double external_action_values(const double *policy, double *values, std::size_t count, void *context, ChildValue visit) {
            double expected = 0;
            for(std::size_t a = 0; a < count; ++a) {
                values[a] = visit(context, a);
                expected += policy[a] * values[a];
            }
            return expected;
        }

        template<class Visit> double external_action_values(const double *policy, double *values, std::size_t count, Visit visit) {
            return external_action_values(policy, values, count, &visit, [](void *ctx, std::size_t a) { return (*static_cast<Visit *>(ctx))(a); });
        }

        constexpr Chips maximum_table_chips = 1'000'000'000'000LL;
        constexpr std::size_t absent = std::numeric_limits<std::size_t>::max();

        std::uint64_t mask_for(const std::vector<Card> &cards) {
            std::uint64_t mask = 0;
            for(const auto card: cards) {
                if(card >= 52 || ((mask >> card) & 1)) throw std::invalid_argument("duplicate or invalid card");
                mask |= std::uint64_t{1} << card;
            }
            return mask;
        }

        Card remap_card_suit(Card card, const std::array<unsigned, 4> &perm) { return (card & ~3u) | perm[card & 3u]; }

        std::uint64_t remap_mask_suit(std::uint64_t mask, const std::array<unsigned, 4> &perm) {
            std::uint64_t out = 0;
            for(Card c = 0; c < 52; ++c) {
                if((mask >> c) & 1ULL) out |= std::uint64_t{1} << remap_card_suit(c, perm);
            }
            return out;
        }

        std::size_t popcount64(std::uint64_t mask) {
            std::size_t count = 0;
            while(mask) {
                mask &= mask - 1;
                ++count;
            }
            return count;
        }

        std::size_t street_for(std::size_t cards) {
            if(cards != 0 && (cards < 3 || cards > 5)) { throw std::invalid_argument("initial board must be empty or have three to five cards"); }
            return cards == 0 ? 0 : cards - 2;
        }

        void add_chips(Chips &total, Chips chips) {
            if(chips < 0 || chips > maximum_table_chips - total) { throw std::invalid_argument("negative chips or total table chips exceed 10^12"); }
            total += chips;
        }

        long double floor_scaled(Chips chips, double fraction) {
            const double product = static_cast<double>(chips) * fraction;
            return std::floor(std::nextafter(product, std::numeric_limits<double>::infinity()));
        }

        void validate_raise_list(const std::vector<RaiseSize> &list) {
            for(const auto &size: list) {
                switch(size.kind) {
                case RaiseKind::all_in: break;
                case RaiseKind::to:
                    if(size.to <= 0 || size.to > maximum_table_chips) { throw std::invalid_argument("invalid raise-to amount"); }
                    break;
                case RaiseKind::pot_fraction:
                    if(!std::isfinite(size.fraction) || size.fraction <= 0) { throw std::invalid_argument("invalid pot fraction"); }
                    break;
                default: throw std::invalid_argument("invalid raise size kind");
                }
            }
        }

        bool valid_preflop_history(std::string_view history, std::size_t seats) {
            if(history.size() >= 512) return false;
            while(!history.empty()) {
                if(history.size() < 4 || history[0] != '/' || history[1] < '0' || history[1] >= '0' + static_cast<int>(seats) || history[2] != '=') return false;
                history.remove_prefix(3);
                const auto end = history.find('/');
                const auto action = history.substr(0, end);
                if(action != "fold" && action != "call" && action != "check") {
                    if(action.size() < 7 || action.substr(0, 6) != "raise:" || action[6] < '1' || action[6] > '9') return false;
                    Chips amount = 0;
                    const auto limit = action.data() + action.size();
                    const auto parsed = std::from_chars(action.data() + 6, limit, amount);
                    if(parsed.ec != std::errc{} || parsed.ptr != limit || amount > maximum_table_chips) return false;
                }
                history.remove_prefix(action.size());
            }
            return true;
        }

        struct BettingSeat {
            Chips stack;
            Chips committed;
            Chips street;
            bool folded;
            std::optional<Chips> acted;
        };

        struct State {
            std::vector<BettingSeat> seats;
            std::vector<Card> board;
            std::string history;
            Chips price;
            Chips full_raise;
            std::size_t street;
            std::size_t used_raises = 0;
        };

        struct RoundPosition {
            enum Kind { action, fold_terminal, showdown, next_street } kind;
            std::size_t player = 0;
            std::size_t solvent = 0;
            Chips price = 0;
        };

        struct WeightedHand {
            std::vector<Card> cards;
            std::uint64_t mask;
            long double log_weight;
            std::string identity;
            double weight;
        };

        struct Move {
            enum Kind { fold, match, raise } kind;
            Chips target;
            std::string label;
        };

        enum class RangeMode { full_explicit, public_only, compact_postflop };

        class Builder {
          public:
            Builder(const Config &config, const SolveOptions &limits, RangeMode mode = RangeMode::full_explicit)
                : config_(config), options_(limits), game_{config.seats.size(), 0, {}}, initial_{{}, config.board, {}, config.current_bet, config.last_full_raise, street_for(config.board.size()), config.initial_street_raises} {
                validate(mode);
            }

            Game build(std::vector<double> *root_weight_factors = nullptr) {
                game_.root = append({NodeKind::chance, 0, {}, {}, {}}, 0);
                enumerate_ranges(0, board_mask_, 0, root_weight_factors);
                if(deal_weights_.empty()) throw std::invalid_argument("ranges have no compatible joint deal");
                const auto largest = *std::max_element(deal_weights_.begin(), deal_weights_.end());
                long double total = 0;
                for(auto &weight: deal_weights_) {
                    weight = std::exp(weight - largest);
                    total += weight;
                }
                for(std::size_t i = 0; i < deal_weights_.size(); ++i) {
                    const auto probability = static_cast<double>(deal_weights_[i] / total);
                    if(probability == 0) throw std::invalid_argument("range probability underflow");
                    game_.nodes[game_.root].edges[i].probability = probability;
                }
                return std::move(game_);
            }

            ReplayResult replay(const ForcedBets &forced, const std::vector<PublicAction> &actions, const std::vector<Card> &flop) {
                if(flop.size() != 3) throw std::invalid_argument("replay must end at a three-card flop");
                mask_for(flop);
                for(const auto card: flop) {
                    if(!std::binary_search(deck_.begin(), deck_.end(), card)) { throw std::invalid_argument("replayed flop contains a card outside the declared runout deck"); }
                }
                auto [current, first] = replay_actions(forced, actions);
                if(position(current, first).kind != RoundPosition::next_street) { throw std::invalid_argument("preflop replay is terminal or has an outstanding action"); }
                advance_round(current);
                auto canonical_flop = flop;
                std::sort(canonical_flop.begin(), canonical_flop.end());
                add_board(current, canonical_flop);
                const auto root = position(current, config_.postflop_first);
                if(root.kind != RoundPosition::action) throw std::invalid_argument("replayed flop has no pending actor");
                return public_snapshot(current, root, flop);
            }

            ReplayResult replay_preflop(const ForcedBets &forced, const std::vector<PublicAction> &actions, std::size_t expected_actor) {
                auto [current, first] = replay_actions(forced, actions);
                const auto next = position(current, first);
                if(next.kind != RoundPosition::action || next.player != expected_actor) { throw std::invalid_argument("replay does not reach an open preflop decision for the expected actor"); }
                return public_snapshot(current, next, {});
            }

            ReplayResult replay_multi(const ForcedBets &forced, const std::vector<ReplayStep> &steps, const ReplayStop &stop) {
                validate_forced_bets(forced);
                if(steps.size() > 1024) throw std::length_error("public replay exceeds 1024 steps");
                if(stop.street > 3) throw std::invalid_argument("invalid replay target street");
                auto current = initial_;
                auto first = config_.first_to_act;
                std::vector<Card> ordered_board;
                std::uint64_t dealt_mask = 0;

                const auto check_deal_cards = [&](const std::vector<Card> &cards, std::size_t expected_count) {
                    if(cards.size() != expected_count) throw std::invalid_argument("wrong community card count for street transition");
                    const auto m = mask_for(cards);
                    if(m & dealt_mask) throw std::invalid_argument("duplicate community card across streets");
                    for(const auto card: cards) {
                        if(!std::binary_search(deck_.begin(), deck_.end(), card)) { throw std::invalid_argument("replayed community card is outside the declared runout deck"); }
                    }
                    dealt_mask |= m;
                };

                for(const auto &step: steps) {
                    switch(step.kind) {
                    case ReplayStep::Kind::action: {
                        const auto next = position(current, first);
                        if(next.kind != RoundPosition::action) { throw std::invalid_argument("replay action supplied when betting round is closed or terminal"); }
                        if(step.action.seat != next.player) throw std::invalid_argument("replay action is out of turn");
                        const auto available = moves(current, next.player, next.solvent, next.price);
                        const auto match = std::find_if(available.begin(), available.end(), [&](const Move &move) { return move.label == step.action.action; });
                        if(match == available.end()) { throw std::invalid_argument("replay move is illegal or outside the configured betting tree"); }
                        apply(current, next.player, *match);
                        first = next.player + 1;
                        break;
                    }
                    case ReplayStep::Kind::deal_flop: {
                        if(current.street != 0 || position(current, first).kind != RoundPosition::next_street) { throw std::invalid_argument("flop deal requires a completed non-terminal preflop round"); }
                        check_deal_cards(step.cards, 3);
                        advance_round(current);
                        auto canonical = step.cards;
                        std::sort(canonical.begin(), canonical.end());
                        add_board(current, canonical);
                        ordered_board.insert(ordered_board.end(), step.cards.begin(), step.cards.end());
                        first = config_.postflop_first;
                        break;
                    }
                    case ReplayStep::Kind::deal_turn:
                    case ReplayStep::Kind::deal_river: {
                        const std::size_t expected_prev = (step.kind == ReplayStep::Kind::deal_turn) ? 1u : 2u;
                        if(current.street != expected_prev || position(current, first).kind != RoundPosition::next_street) { throw std::invalid_argument("turn or river deal requires a completed prior postflop round"); }
                        check_deal_cards(step.cards, 1);
                        advance_round(current);
                        add_board(current, std::array<Card, 1>{step.cards[0]});
                        ordered_board.push_back(step.cards[0]);
                        first = config_.postflop_first;
                        break;
                    }
                    default: throw std::invalid_argument("unknown replay step kind");
                    }
                }
                if(current.street != stop.street) { throw std::invalid_argument("replay stopped on a different street than declared"); }
                const auto next = position(current, first);
                if(next.kind != RoundPosition::action) { throw std::invalid_argument("replay target has no pending decision"); }
                if(stop.expected_actor && next.player != *stop.expected_actor) { throw std::invalid_argument("replay next actor differs from expected actor"); }
                return public_snapshot(current, next, ordered_board);
            }

            detail::RiverTree compact_river() {
                detail::RiverTree out;
                out.variant = config_.variant;
                out.board_size = config_.board.size();
                out.total_seats = config_.seats.size();
                out.active_seats = compact_active_seats_;
                out.locks = config_.locks;
                for(std::size_t idx = 0; idx < 2; ++idx) {
                    const auto seat_idx = compact_active_seats_[idx];
                    if(ranges_[seat_idx].empty()) { throw std::invalid_argument("compact river seat has no board-compatible private hands"); }
                    const auto max_weight = std::max_element(ranges_[seat_idx].begin(), ranges_[seat_idx].end(), [](const WeightedHand &a, const WeightedHand &b) { return a.log_weight < b.log_weight; })->log_weight;
                    auto &dest = out.ranges[idx];
                    for(const auto &hand: ranges_[seat_idx]) {
                        const auto weight = std::exp(hand.log_weight - max_weight);
                        if(weight == 0) throw std::invalid_argument("compact river private weight underflows");
                        detail::RiverHand rh{};
                        rh.card_count = static_cast<std::uint8_t>(hand.cards.size());
                        for(std::size_t c = 0; c < hand.cards.size(); ++c) rh.cards[c] = hand.cards[c];
                        rh.mask = hand.mask;
                        rh.identity = hand.identity;
                        rh.weight = weight;
                        rh.rank = config_.board.size() == 5 ? rank_hand(config_.variant, hand.cards, config_.board) : 0;
                        dest.push_back(std::move(rh));
                    }
                }
                if(config_.board.size() == 4) prepare_compact_turn_runouts(out);
                if(config_.board.size() == 3) prepare_compact_flop_runouts(out);
                std::vector<std::size_t> active_syms;
                if(options_.compress_runouts && config_.locks.empty() && config_.board.size() < 5) {
                    discover_compact_symmetries(out);
                    for(std::size_t s = 0; s < out.symmetries.size(); ++s) active_syms.push_back(s);
                }
                compact_river_node(out, initial_, config_.first_to_act, 0, active_syms, 1);
                return out;
            }

          private:
            friend class SampledTrainer;

            void discover_compact_symmetries(detail::RiverTree &out) const {
                const auto deck_mask = mask_for(deck_) & ~(board_mask_ | compact_folded_dead_mask_);
                std::array<std::map<std::uint64_t, std::size_t>, 2> mask_to_idx;
                for(std::size_t p = 0; p < 2; ++p) {
                    for(std::size_t h = 0; h < out.ranges[p].size(); ++h) { mask_to_idx[p].emplace(out.ranges[p][h].mask, h); }
                }
                std::array<unsigned, 4> perm{0, 1, 2, 3};
                do {
                    if(remap_mask_suit(board_mask_, perm) != board_mask_ || remap_mask_suit(compact_folded_dead_mask_, perm) != compact_folded_dead_mask_ || remap_mask_suit(deck_mask, perm) != deck_mask) { continue; }
                    detail::SuitSymmetry sym;
                    sym.perm = perm;
                    bool ok = true;
                    for(std::size_t p = 0; p < 2 && ok; ++p) {
                        const auto n = out.ranges[p].size();
                        sym.hand_map[p].resize(n);
                        sym.inv_hand_map[p].resize(n);
                        for(std::size_t h = 0; h < n; ++h) {
                            const auto mapped_mask = remap_mask_suit(out.ranges[p][h].mask, perm);
                            const auto found = mask_to_idx[p].find(mapped_mask);
                            if(found == mask_to_idx[p].end()) {
                                ok = false;
                                break;
                            }
                            const auto idx = found->second;
                            const auto w1 = out.ranges[p][h].weight;
                            const auto w2 = out.ranges[p][idx].weight;
                            if(std::abs(w1 - w2) > 1e-12L * std::max(w1, w2)) {
                                ok = false;
                                break;
                            }
                            sym.hand_map[p][h] = idx;
                            sym.inv_hand_map[p][idx] = h;
                        }
                    }
                    if(ok) out.symmetries.push_back(std::move(sym));
                } while(std::next_permutation(perm.begin(), perm.end()));
            }

            std::size_t check_constant_runout_blockers(std::uint64_t deck_mask) const {
                std::size_t excluded = 0;
                for(std::size_t idx = 0; idx < 2; ++idx) {
                    const auto &range = ranges_[compact_active_seats_[idx]];
                    std::optional<std::size_t> count;
                    for(const auto &hand: range) {
                        const std::size_t hits = popcount64(hand.mask & deck_mask);
                        if(count && *count != hits) { throw std::invalid_argument("compact turn requires constant runout blocker counts within each seat"); }
                        count = hits;
                    }
                    excluded += count.value_or(0);
                }
                return excluded;
            }

            void prepare_compact_turn_runouts(detail::RiverTree &out) const {
                std::vector<Card> available;
                const auto deck_mask = mask_for(deck_) & ~(board_mask_ | compact_folded_dead_mask_);
                for(const auto card: deck_)
                    if((deck_mask >> card) & 1) available.push_back(card);
                const auto excluded = check_constant_runout_blockers(deck_mask);
                if(available.size() <= excluded) throw std::invalid_argument("compact turn model has no possible river");
                out.available_runout_cards = available;
                out.legal_rivers_per_deal = available.size() - excluded;
                for(const auto card: available) {
                    auto board = config_.board;
                    board.push_back(card);
                    auto &ranks = out.runout_ranks[static_cast<detail::RunoutKey>(card)];
                    for(std::size_t idx = 0; idx < 2; ++idx) {
                        const auto &range = ranges_[compact_active_seats_[idx]];
                        ranks[idx].reserve(range.size());
                        for(const auto &hand: range) { ranks[idx].push_back(((hand.mask >> card) & 1) ? 0 : rank_hand(config_.variant, hand.cards, board)); }
                    }
                }
            }

            void prepare_compact_flop_runouts(detail::RiverTree &out) const {
                std::vector<Card> available;
                const auto deck_mask = mask_for(deck_) & ~(board_mask_ | compact_folded_dead_mask_);
                for(const auto card: deck_)
                    if((deck_mask >> card) & 1) available.push_back(card);
                const auto excluded = check_constant_runout_blockers(deck_mask);
                if(available.size() <= excluded + 1) throw std::invalid_argument("compact flop model has insufficient runout cards");
                out.available_runout_cards = available;
                out.legal_turns_per_deal = available.size() - excluded;
                out.legal_rivers_per_deal = out.legal_turns_per_deal - 1;
                for(std::size_t i = 0; i + 1 < available.size(); ++i) {
                    for(std::size_t j = i + 1; j < available.size(); ++j) {
                        const Card c0 = available[i];
                        const Card c1 = available[j];
                        auto board = config_.board;
                        board.push_back(c0);
                        board.push_back(c1);
                        const std::uint64_t pair_mask = (std::uint64_t{1} << c0) | (std::uint64_t{1} << c1);
                        auto &ranks = out.runout_ranks[detail::pair_runout_key(c0, c1)];
                        for(std::size_t idx = 0; idx < 2; ++idx) {
                            const auto &range = ranges_[compact_active_seats_[idx]];
                            ranks[idx].reserve(range.size());
                            for(const auto &hand: range) { ranks[idx].push_back((hand.mask & pair_mask) ? 0 : rank_hand(config_.variant, hand.cards, board)); }
                        }
                    }
                }
            }

            void fill_compact_terminal_payoffs(detail::RiverNode &node, const State &state, bool showdown) {
                const auto s0 = compact_active_seats_[0];
                const auto s1 = compact_active_seats_[1];
                if(!showdown) {
                    const auto payoff = terminal_utilities(state, false, nullptr, nullptr, true);
                    node.utilities.fill({payoff[s0], payoff[s1]});
                    node.table_utilities.fill(payoff);
                    return;
                }
                const std::array<std::pair<std::uint32_t, std::uint32_t>, 3> pairs{
                    {{1, 2}, {1, 1}, {2, 1}}
                };
                for(std::size_t outcome = 0; outcome < 3; ++outcome) {
                    std::vector<std::uint32_t> ranks(config_.seats.size(), 0);
                    ranks[s0] = pairs[outcome].first;
                    ranks[s1] = pairs[outcome].second;
                    const auto payoff = terminal_utilities(state, true, &ranks, nullptr, true);
                    node.utilities[outcome] = {payoff[s0], payoff[s1]};
                    node.table_utilities[outcome] = payoff;
                }
            }

            std::size_t compact_river_node(detail::RiverTree &out, const State &state, std::size_t first, std::size_t depth, const std::vector<std::size_t> &active_syms, std::size_t multiplicity) {
                check_tree_budget(out.nodes.size(), depth, compact_public_node_limit_);
                const auto next = position(state, first);
                const auto id = out.nodes.size();
                const std::size_t active_idx = (next.player == compact_active_seats_[1]) ? 1u : 0u;
                detail::RiverNode node{next.kind != RoundPosition::action, active_idx, state.history, {}, {}, {}};
                node.multiplicity = multiplicity;
                if(config_.board.size() == 4 && state.board.size() == 5) {
                    node.runout = static_cast<detail::RunoutKey>(state.board.back());
                } else if(config_.board.size() == 3) {
                    if(state.board.size() >= 4) node.turn_card = state.board[3];
                    if(state.board.size() == 5) node.runout = detail::pair_runout_key(state.board[3], state.board[4]);
                }
                if(next.kind == RoundPosition::next_street) {
                    // Count solvent players at street transition.
                    std::size_t solvent = 0;
                    for(const auto &s: state.seats)
                        if(!s.folded && s.stack > 0) ++solvent;
                    if(config_.board.size() == 3 && state.street == 1 && solvent < 2) {
                        // Direct 2-card unordered runout settlement for flop all-ins.
                        node.terminal = true;
                        node.chance = detail::CompactChanceKind::flop_allin_runout;
                        auto final_board_state = state;
                        fill_compact_terminal_payoffs(node, final_board_state, true);
                        out.nodes.push_back(std::move(node));
                        return id;
                    }
                    node.terminal = false;
                    const bool is_turn_deal = (config_.board.size() == 3 && state.street == 1);
                    node.chance = is_turn_deal ? detail::CompactChanceKind::turn_reveal : detail::CompactChanceKind::river_reveal;
                    out.nodes.push_back(std::move(node));

                    std::vector<Card> candidates;
                    candidates.reserve(out.available_runout_cards.size());
                    for(const auto card: out.available_runout_cards) {
                        if(!is_turn_deal && config_.board.size() == 3 && card == state.board[3]) continue;
                        candidates.push_back(card);
                    }

                    if(active_syms.size() <= 1) {
                        for(const auto card: candidates) {
                            auto child = state;
                            advance_round(child);
                            add_board(child, std::array<Card, 1>{card});
                            const auto next_id = compact_river_node(out, child, config_.postflop_first, depth + 1, active_syms, multiplicity);
                            out.nodes[id].children.push_back(next_id);
                        }
                        return id;
                    }

                    std::array<bool, 52> is_candidate{};
                    std::array<bool, 52> visited{};
                    for(const auto c: candidates) is_candidate[c] = true;
                    for(const auto rep: candidates) {
                        if(visited[rep]) continue;
                        std::vector<detail::ChanceOrbitMember> orbit;
                        std::vector<std::size_t> next_syms;
                        for(const auto sym_idx: active_syms) {
                            const Card mapped = remap_card_suit(rep, out.symmetries[sym_idx].perm);
                            if(mapped == rep) next_syms.push_back(sym_idx);
                            if(is_candidate[mapped] && !visited[mapped]) {
                                visited[mapped] = true;
                                orbit.push_back({mapped, sym_idx});
                            }
                        }
                        if(is_turn_deal) ++out.compressed_turn_orbits;
                        else ++out.compressed_river_orbits;
                        auto child = state;
                        advance_round(child);
                        add_board(child, std::array<Card, 1>{rep});
                        const auto next_id = compact_river_node(out, child, config_.postflop_first, depth + 1, next_syms, multiplicity * orbit.size());
                        out.nodes[id].children.push_back(next_id);
                        out.nodes[id].child_orbits.push_back(std::move(orbit));
                    }
                    return id;
                }
                if(node.terminal) {
                    fill_compact_terminal_payoffs(node, state, next.kind == RoundPosition::showdown);
                    out.nodes.push_back(std::move(node));
                    return id;
                }
                out.nodes.push_back(std::move(node));
                const auto legal = moves(state, next.player, next.solvent, next.price);
                if(legal.empty()) throw std::invalid_argument("compact river actor has no legal action");
                for(const auto &move: legal) {
                    auto child = state;
                    apply(child, next.player, move);
                    const auto next_id = compact_river_node(out, child, next.player + 1, depth + 1, active_syms, multiplicity);
                    out.nodes[id].children.push_back(next_id);
                    out.nodes[id].actions.push_back(move.label);
                }
                return id;
            }

            std::pair<State, std::size_t> replay_actions(const ForcedBets &forced, const std::vector<PublicAction> &actions) const {
                validate_forced_bets(forced);
                if(actions.size() > 1024) throw std::length_error("public replay exceeds 1024 actions");
                auto current = initial_;
                auto first = config_.first_to_act;
                for(const auto &action: actions) {
                    const auto next = position(current, first);
                    if(next.kind != RoundPosition::action) { throw std::invalid_argument("preflop action supplied after the round ended"); }
                    if(action.seat != next.player) throw std::invalid_argument("replay action is out of turn");
                    const auto available = moves(current, next.player, next.solvent, next.price);
                    const auto match = std::find_if(available.begin(), available.end(), [&](const Move &move) { return move.label == action.action; });
                    if(match == available.end()) throw std::invalid_argument("replay move is illegal or outside the configured betting tree");
                    apply(current, next.player, *match);
                    first = next.player + 1;
                }
                return {std::move(current), first};
            }

            ReplayResult public_snapshot(const State &current, const RoundPosition &root, const std::vector<Card> &board) const {
                ReplayResult out{{}, board, root.player, current.price, current.full_raise, dead_, {}, current.history, current.street, current.used_raises};
                for(std::size_t p = 0; p < current.seats.size(); ++p) {
                    const auto &seat = current.seats[p];
                    out.seats.push_back({seat.stack, seat.committed, seat.street, config_.seats[p].dead_committed, seat.folded, seat.acted});
                    out.pot += seat.committed;
                }
                for(const auto &move: moves(current, root.player, root.solvent, root.price)) out.available_actions.push_back(move.label);
                if(out.available_actions.empty()) throw std::invalid_argument("replayed actor has no legal action");
                return out;
            }

            void validate_forced_bets(const ForcedBets &forced) const {
                const auto count = config_.seats.size();
                if(!config_.board.empty() || forced.button >= count || forced.small_blind_seat >= count || forced.big_blind_seat >= count || forced.small_blind <= 0 || forced.small_blind >= forced.big_blind || config_.minimum_bet != forced.big_blind ||
                   config_.initial_street_raises != 0) {
                    throw std::invalid_argument("invalid replay starting board, button or blind declarations");
                }
                const auto expected_small = count == 2 ? forced.button : (forced.button + 1) % count;
                if(forced.small_blind_seat != expected_small || forced.big_blind_seat != (expected_small + 1) % count || config_.postflop_first != (forced.button + 1) % count) {
                    throw std::invalid_argument("replay button, blinds and postflop order must be clockwise");
                }
                auto last = forced.big_blind_seat;
                auto price = forced.big_blind;
                std::vector<Chips> posts(count);
                posts[forced.small_blind_seat] = forced.small_blind;
                posts[forced.big_blind_seat] = forced.big_blind;
                if(config_.live_straddle) {
                    const auto [seat, amount] = *config_.live_straddle;
                    if(count < 3 || seat != (last + 1) % count || amount <= price || amount > maximum_table_chips || config_.seats[seat].street_committed != amount) {
                        throw std::invalid_argument("replay accepts a single fully posted live straddle after the big blind");
                    }
                    posts[seat] = amount;
                    last = seat;
                    price = amount;
                }
                if(config_.first_to_act != (last + 1) % count || config_.current_bet != price || (!config_.live_straddle && config_.last_full_raise != forced.big_blind)) {
                    throw std::invalid_argument("replay initial actor or betting price differs from the forced bets");
                }
                for(std::size_t p = 0; p < count; ++p) {
                    const auto &seat = config_.seats[p];
                    const auto funded = seat.stack + seat.street_committed;
                    if(funded + seat.dead_committed <= 0 || seat.folded || seat.last_acted_bet || seat.committed != seat.street_committed || seat.street_committed != std::min(funded, posts[p])) {
                        throw std::invalid_argument("replay must begin after declared forced posts and before any action");
                    }
                }
            }

            void validate(RangeMode mode) {
                const auto count = config_.seats.size();
                if(count < 2 || count > 10 || config_.first_to_act >= count || config_.postflop_first >= count || config_.odd_chip_first >= count) { throw std::invalid_argument("invalid number of poker seats or seat index"); }
                if(config_.minimum_bet <= 0 || config_.minimum_bet > maximum_table_chips || config_.current_bet < 0 || config_.current_bet > maximum_table_chips || config_.last_full_raise < config_.minimum_bet ||
                   config_.last_full_raise > maximum_table_chips || config_.max_range_combinations == 0) {
                    throw std::invalid_argument("invalid betting limits or range combination limit");
                }
                if(config_.variant != Variant::nlhe && config_.variant != Variant::plo4 && config_.variant != Variant::plo5) throw std::invalid_argument("invalid poker variant");
                if(config_.rake && (!std::isfinite(config_.rake->fraction) || config_.rake->fraction < 0 || config_.rake->fraction > 1 || config_.rake->maximum < 0 || config_.rake->maximum > maximum_table_chips))
                    throw std::invalid_argument("invalid cash rake");
                for(const auto &street: config_.raises) validate_raise_list(street);
                for(const auto &st: config_.street_sizing) {
                    if(st.bets) validate_raise_list(*st.bets);
                    if(st.raises) validate_raise_list(*st.raises);
                    if(st.oop_bets) validate_raise_list(*st.oop_bets);
                    if(st.ip_bets) validate_raise_list(*st.ip_bets);
                    if(st.oop_raises) validate_raise_list(*st.oop_raises);
                    if(st.ip_raises) validate_raise_list(*st.ip_raises);
                }
                if(!config_.preflop_sizes.empty() && initial_.street != 0) { throw std::invalid_argument("preflop size overrides require a preflop model"); }
                for(const auto &[history, sizes]: config_.preflop_sizes) {
                    if(!valid_preflop_history(history, count)) throw std::invalid_argument("invalid preflop size history");
                    validate_raise_list(sizes);
                }
                board_mask_ = mask_for(config_.board);
                deck_ = config_.runout_deck;
                if(deck_.empty()) {
                    deck_.resize(52);
                    std::iota(deck_.begin(), deck_.end(), 0u);
                }
                mask_for(deck_);
                std::sort(deck_.begin(), deck_.end());
                dead_ = 0;
                add_chips(dead_, config_.dead_pot);
                Chips total = dead_;
                std::vector<std::size_t> active_seats;
                Chips posted_price = 0;
                ranges_.resize(count);
                current_hands_.resize(count);
                for(std::size_t p = 0; p < count; ++p) {
                    const auto &seat = config_.seats[p];
                    add_chips(total, seat.stack);
                    add_chips(total, seat.committed);
                    add_chips(total, seat.dead_committed);
                    add_chips(dead_, seat.dead_committed);
                    if(seat.street_committed < 0 || seat.street_committed > seat.committed || seat.street_committed > config_.current_bet ||
                       (seat.last_acted_bet && (*seat.last_acted_bet < 0 || *seat.last_acted_bet > config_.current_bet || *seat.last_acted_bet < seat.street_committed))) {
                        throw std::invalid_argument("inconsistent initial street state");
                    }
                    if(!seat.folded) active_seats.push_back(p);
                    posted_price = std::max(posted_price, seat.street_committed);
                    initial_.seats.push_back({seat.stack, seat.committed, seat.street_committed, seat.folded, seat.last_acted_bet});
                    initial_stacks_.push_back(seat.stack + seat.committed + seat.dead_committed);
                    if(mode == RangeMode::compact_postflop && seat.folded) {
                        const auto hole = config_.variant == Variant::nlhe ? 2u : config_.variant == Variant::plo4 ? 4u : 5u;
                        if(seat.range.size() == 1) {
                            if(seat.range[0].cards.size() != hole || !std::isfinite(seat.range[0].weight) || seat.range[0].weight <= 0) { throw std::invalid_argument("invalid folded dead-card range in compact model"); }
                            const auto m = mask_for(seat.range[0].cards);
                            if((m & board_mask_) || (m & compact_folded_dead_mask_)) { throw std::invalid_argument("folded dead cards collide with board or another folded seat"); }
                            compact_folded_dead_mask_ |= m;
                        } else if(seat.range.size() > 1) {
                            throw std::invalid_argument("compact solver requires folded seats to omit ranges or declare one dead hand");
                        }
                    }
                }
                if(mode == RangeMode::compact_postflop) {
                    if(active_seats.size() != 2) { throw std::invalid_argument("compact solver requires exactly two non-folded seats"); }
                    compact_active_seats_ = {active_seats[0], active_seats[1]};
                    for(const auto p: active_seats) validate_range(p, config_.seats[p].range, board_mask_ | compact_folded_dead_mask_);
                } else if(mode == RangeMode::full_explicit) {
                    for(std::size_t p = 0; p < count; ++p) validate_range(p, config_.seats[p].range, board_mask_);
                }
                if(active_seats.empty() || total == 0 || (config_.current_bet != posted_price && (initial_.street != 0 || config_.current_bet != config_.minimum_bet))) { throw std::invalid_argument("inconsistent live field, chip total or current bet"); }
                node_limit_ = std::min(options_.max_nodes, options_.max_work / count);
                compact_public_node_limit_ = std::min(options_.max_nodes, options_.max_work / 2);
                for(const auto card: initial_.board) initial_.history += '/' + std::to_string(card);
            }

            void validate_range(std::size_t player, const std::vector<Hand> &range, std::uint64_t excluded_mask) {
                const auto hole = config_.variant == Variant::nlhe ? 2u : config_.variant == Variant::plo4 ? 4u : 5u;
                if(range.empty()) throw std::invalid_argument("each seat needs an explicit private range");
                if(range.size() > config_.max_range_combinations) throw std::length_error("seat range exceeds range limit");
                std::vector<std::uint64_t> seen;
                for(const auto &hand: range) {
                    const auto mask = mask_for(hand.cards);
                    if(hand.cards.size() != hole || !std::isfinite(hand.weight) || hand.weight <= 0) { throw std::invalid_argument("incorrect private card count or invalid range weight"); }
                    seen.push_back(mask);
                    if(mask & excluded_mask) continue;
                    auto cards = hand.cards;
                    std::sort(cards.begin(), cards.end());
                    std::string identity;
                    for(const auto card: cards) identity += std::to_string(card) + ',';
                    ranges_[player].push_back({std::move(cards), mask, std::log(static_cast<long double>(hand.weight)), std::move(identity), hand.weight});
                }
                std::sort(seen.begin(), seen.end());
                if(std::adjacent_find(seen.begin(), seen.end()) != seen.end()) { throw std::invalid_argument("duplicate combinations in one seat's range"); }
            }

            void check_tree_budget(std::size_t count, std::size_t depth, std::size_t effective_node_limit) const {
                if(count >= options_.max_nodes) throw std::length_error("node budget exceeded (" + std::to_string(count + 1) + " > " + std::to_string(options_.max_nodes) + ")");
                // The work budget can impose a lower ceiling than max_nodes.
                if(count >= effective_node_limit) throw std::length_error("work budget exceeded");
                const auto depth_limit = std::min<std::size_t>(options_.max_depth, 1024);
                if(depth > depth_limit) throw std::length_error("depth budget exceeded (" + std::to_string(depth) + " > " + std::to_string(depth_limit) + ")");
            }

            std::size_t append(Node node, std::size_t depth) {
                check_tree_budget(game_.nodes.size(), depth, node_limit_);
                game_.nodes.push_back(std::move(node));
                return game_.nodes.size() - 1;
            }

            void enumerate_ranges(std::size_t player, std::uint64_t used, long double weight, std::vector<double> *root_weight_factors) {
                if(player == ranges_.size()) {
                    if(deal_weights_.size() >= config_.max_range_combinations) { throw std::length_error("compatible private deals exceed the range combination limit"); }
                    rank_cache_.clear();
                    const auto child = play(initial_, config_.first_to_act, used, 1);
                    game_.nodes[game_.root].edges.push_back({child, 0, {}});
                    deal_weights_.push_back(weight);
                    if(root_weight_factors) {
                        for(const auto *hand: current_hands_) root_weight_factors->push_back(hand->weight);
                    }
                    return;
                }
                for(const auto &hand: ranges_[player]) {
                    if(range_attempts_ >= options_.max_work || range_attempts_ / ranges_.size() / 16 >= config_.max_range_combinations) { throw std::length_error("range search exhausted its work budget"); }
                    ++range_attempts_;
                    if(used & hand.mask) continue;
                    current_hands_[player] = &hand;
                    enumerate_ranges(player + 1, used | hand.mask, weight + hand.log_weight, root_weight_factors);
                }
            }

            RoundPosition position(const State &state, std::size_t first) const {
                std::size_t live = 0;
                std::size_t solvent = 0;
                Chips funded_price = 0;
                for(const auto &seat: state.seats) {
                    if(seat.folded) continue;
                    ++live;
                    if(seat.stack > 0) ++solvent;
                    funded_price = std::max(funded_price, seat.street);
                }
                if(live == 1) return {RoundPosition::fold_terminal};
                const Chips price = solvent < 2 ? funded_price : state.price;
                for(std::size_t i = 0; i < state.seats.size(); ++i) {
                    const auto player = (first + i) % state.seats.size();
                    const auto &seat = state.seats[player];
                    if(seat.folded || seat.stack == 0) continue;
                    if(seat.street < price || (solvent >= 2 && !seat.acted)) { return {RoundPosition::action, player, solvent, price}; }
                }
                return {state.street == 3 ? RoundPosition::showdown : RoundPosition::next_street};
            }

            std::size_t play(const State &state, std::size_t first, std::uint64_t used, std::size_t depth) {
                const auto next = position(state, first);
                switch(next.kind) {
                case RoundPosition::fold_terminal: return terminal(state, depth, false);
                case RoundPosition::showdown: return terminal(state, depth, true);
                case RoundPosition::next_street: return reveal(state, used, depth);
                case RoundPosition::action: return decision(state, next.player, next.solvent, next.price, used, depth);
                }
                throw std::logic_error("unexpected betting round position");
            }

            bool is_in_position(const State &state, std::size_t player) const {
                const auto count = state.seats.size();
                const auto order = [&](std::size_t p) { return (p + count - config_.postflop_first) % count; };
                std::size_t max_order = 0;
                for(std::size_t p = 0; p < count; ++p) {
                    if(!state.seats[p].folded) max_order = std::max(max_order, order(p));
                }
                return order(player) == max_order;
            }

            std::optional<std::size_t> street_raise_cap(std::size_t street) const {
                const auto a = config_.street_sizing[street].max_raises;
                const auto b = config_.max_raises[street];
                if(a && b) return std::min(*a, *b);
                return a ? a : b;
            }

            const std::vector<RaiseSize> &select_size_candidates(const State &state, std::size_t player) const {
                if(state.street == 0 && !config_.preflop_sizes.empty()) {
                    const auto override = config_.preflop_sizes.find(state.history);
                    if(override != config_.preflop_sizes.end()) return override->second;
                }
                const auto &st = config_.street_sizing[state.street];
                const bool ip = is_in_position(state, player);
                if(state.price == 0) {
                    if(ip && st.ip_bets) return *st.ip_bets;
                    if(!ip && st.oop_bets) return *st.oop_bets;
                    if(st.bets) return *st.bets;
                    return config_.raises[state.street];
                }
                if(ip && st.ip_raises) return *st.ip_raises;
                if(!ip && st.oop_raises) return *st.oop_raises;
                if(st.raises) return *st.raises;
                return config_.raises[state.street];
            }

            std::vector<Move> moves(const State &state, std::size_t player, std::size_t solvent, Chips price) const {
                const auto &seat = state.seats[player];
                const Chips owed = std::max<Chips>(0, price - seat.street);
                const Chips call = std::min(owed, seat.stack);
                std::vector<Move> available;
                if(owed > 0) available.push_back({Move::fold, seat.street, "fold"});
                const Chips forced_preflop_price = (state.street == 0 && config_.live_straddle) ? config_.live_straddle->second : config_.minimum_bet;
                const bool opening_preflop = state.street == 0 && state.price <= forced_preflop_price;
                const bool cold = state.street == 0 && !opening_preflop && !seat.acted && seat.street < config_.minimum_bet;
                if(owed == 0 || (solvent == 1 || ((!cold || config_.allow_cold_call) && (!opening_preflop || config_.allow_limp)))) { available.push_back({Move::match, seat.street + call, owed == 0 ? "check" : "call"}); }
                if(solvent < 2 || call == seat.stack || (seat.acted && state.price - *seat.acted < state.full_raise)) return available;

                if(state.price > 0) {
                    const auto cap = street_raise_cap(state.street);
                    if(cap && state.used_raises >= *cap) return available;
                }

                Chips pot_after_call = dead_ + call;
                for(const auto &other: state.seats) pot_after_call += other.committed;
                const Chips all_in = seat.street + seat.stack;
                const Chips maximum = config_.variant == Variant::nlhe ? all_in : std::min(all_in, state.price + pot_after_call);
                const Chips minimum = state.price + state.full_raise;
                std::vector<Chips> targets;
                for(const auto &size: select_size_candidates(state, player)) {
                    Chips target = all_in;
                    if(size.kind == RaiseKind::to) target = size.to;
                    if(size.kind == RaiseKind::pot_fraction) {
                        const auto raise_by = floor_scaled(pot_after_call, size.fraction);
                        if(raise_by > maximum - state.price) continue;
                        target = state.price + static_cast<Chips>(raise_by);
                    }
                    if(target > state.price && target <= maximum && (target >= minimum || target == all_in)) { targets.push_back(target); }
                }
                std::sort(targets.begin(), targets.end());
                targets.erase(std::unique(targets.begin(), targets.end()), targets.end());
                for(const auto target: targets) available.push_back({Move::raise, target, "raise:" + std::to_string(target)});
                return available;
            }

            void apply(State &state, std::size_t player, const Move &move) const {
                auto &seat = state.seats[player];
                if(move.kind == Move::fold) {
                    seat.folded = true;
                } else {
                    const auto debit = move.target - seat.street;
                    seat.stack -= debit;
                    seat.committed += debit;
                    seat.street = move.target;
                    if(move.kind == Move::raise) {
                        const auto old_price = state.price;
                        const auto increase = move.target - state.price;
                        if(increase >= state.full_raise) state.full_raise = increase;
                        state.price = move.target;
                        if(old_price > 0) ++state.used_raises;
                    }
                    seat.acted = state.price;
                }
                state.history += '/' + std::to_string(player) + '=' + move.label;
            }

            std::size_t decision(const State &state, std::size_t player, std::size_t solvent, Chips price, std::uint64_t used, std::size_t depth) {
                const auto options = moves(state, player, solvent, price);
                if(options.empty()) throw std::invalid_argument("betting abstraction leaves an actor without a legal move");
                const auto id = append({NodeKind::decision, player, current_hands_[player]->identity + '|' + state.history, {}, {}}, depth);
                for(const auto &move: options) {
                    auto after = state;
                    apply(after, player, move);
                    const auto child = play(after, player + 1, used, depth + 1);
                    game_.nodes[id].edges.push_back({child, 0, move.label});
                }
                return id;
            }

            void advance_round(State &state) const {
                state.price = 0;
                state.full_raise = config_.minimum_bet;
                state.used_raises = 0;
                ++state.street;
                for(auto &seat: state.seats) {
                    seat.street = 0;
                    seat.acted.reset();
                }
            }

            template<class Cards> void add_board(State &state, const Cards &cards) const {
                state.history += "/board";
                for(const auto card: cards) {
                    state.board.push_back(card);
                    state.history += ',' + std::to_string(card);
                }
            }

            std::size_t reveal(const State &state, std::uint64_t used, std::size_t depth) {
                std::vector<Card> eligible;
                for(const auto card: deck_)
                    if(((used >> card) & 1) == 0) eligible.push_back(card);
                if(eligible.size() < 5 - state.board.size()) { throw std::invalid_argument("runout deck cannot finish the board for a reachable deal"); }
                const bool flop = state.street == 0;
                const auto count = eligible.size();
                const auto outcomes = flop ? count * (count - 1) * (count - 2) / 6 : count;
                const auto probability = 1.0 / static_cast<double>(outcomes);
                const auto id = append({NodeKind::chance, 0, {}, {}, {}}, depth);
                auto next_street = state;
                advance_round(next_street);
                const auto outcome = [&](std::initializer_list<Card> cards) {
                    auto after = next_street;
                    auto unavailable = used;
                    for(const auto card: cards) unavailable |= std::uint64_t{1} << card;
                    add_board(after, cards);
                    const auto child = play(after, config_.postflop_first, unavailable, depth + 1);
                    game_.nodes[id].edges.push_back({child, probability, {}});
                };
                if(flop) {
                    for(std::size_t a = 0; a + 2 < count; ++a) {
                        for(std::size_t b = a + 1; b + 1 < count; ++b) {
                            for(std::size_t c = b + 1; c < count; ++c) { outcome({eligible[a], eligible[b], eligible[c]}); }
                        }
                    }
                } else {
                    for(const auto card: eligible) outcome({card});
                }
                return id;
            }

            std::vector<Pot> settle_pots(const State &state, const std::vector<std::size_t> &live, std::vector<Chips> &stacks) const {
                std::vector<Chips> levels;
                for(const auto &seat: state.seats)
                    if(seat.committed > 0) levels.push_back(seat.committed);
                std::sort(levels.begin(), levels.end());
                levels.erase(std::unique(levels.begin(), levels.end()), levels.end());
                std::vector<Pot> pots;
                Chips lower = 0;
                for(const auto level: levels) {
                    std::vector<std::size_t> eligible;
                    std::size_t count = 0;
                    std::size_t sole = absent;
                    for(std::size_t p = 0; p < state.seats.size(); ++p) {
                        const auto &seat = state.seats[p];
                        if(seat.committed < level) continue;
                        ++count;
                        sole = p;
                        if(!seat.folded) eligible.push_back(p);
                    }
                    const auto increment = level - lower;
                    lower = level;
                    if(count == 1) {
                        if(state.seats[sole].folded) throw std::invalid_argument("uncalled wager belongs to a folded seat");
                        stacks[sole] += increment;
                        continue;
                    }
                    if(live.size() == 1) eligible = live;
                    if(eligible.empty()) throw std::invalid_argument("a contested side pot has no eligible live hand");
                    const Chips amount = increment * static_cast<Chips>(count);
                    if(!pots.empty() && pots.back().eligible == eligible) pots.back().amount += amount;
                    else pots.push_back({amount, std::move(eligible), {}, 0});
                }
                if(dead_ > 0) {
                    if(pots.empty() || pots.front().eligible != live) pots.insert(pots.begin(), {dead_, live, {}, 0});
                    else pots.front().amount += dead_;
                }
                return pots;
            }

            const std::vector<std::uint32_t> &showdown_ranks(const State &state, std::map<std::uint64_t, std::vector<std::uint32_t>> &cache, const std::vector<const WeightedHand *> &hands) const {
                auto entry = cache.try_emplace(mask_for(state.board));
                if(entry.second) {
                    for(const auto *hand: hands) { entry.first->second.push_back(rank_hand(config_.variant, hand->cards, state.board)); }
                }
                return entry.first->second;
            }

            std::size_t terminal(const State &state, std::size_t depth, bool showdown) {
                const auto id = append({NodeKind::terminal, 0, {}, {}, {}}, depth);
                game_.nodes[id].utilities = terminal_utilities(state, showdown);
                return id;
            }

            std::vector<double> terminal_utilities(
                const State &state, bool showdown, const std::vector<std::uint32_t> *fixed_ranks = nullptr, const std::vector<const WeightedHand *> *custom_hands = nullptr, bool omit_hands = false,
                std::map<std::uint64_t, std::vector<std::uint32_t>> *custom_cache = nullptr
            ) {
                Terminal result;
                result.initial_stacks = initial_stacks_;
                result.board = state.board;
                std::vector<std::size_t> live;
                for(std::size_t p = 0; p < state.seats.size(); ++p) {
                    result.final_stacks.push_back(state.seats[p].stack);
                    result.folded.push_back(state.seats[p].folded);
                    if(!state.seats[p].folded) live.push_back(p);
                }
                result.pots = settle_pots(state, live, result.final_stacks);
                const auto &hands = custom_hands ? *custom_hands : current_hands_;
                auto &cache = custom_cache ? *custom_cache : rank_cache_;
                const auto *ranks = showdown && !result.pots.empty() ? (fixed_ranks ? fixed_ranks : &showdown_ranks(state, cache, hands)) : nullptr;
                Chips rake_left = 0;
                if(config_.rake && (!config_.rake->no_flop_no_drop || !result.board.empty())) {
                    Chips total = 0;
                    for(const auto &pot: result.pots) total += pot.amount;
                    rake_left = std::min(config_.rake->maximum, static_cast<Chips>(floor_scaled(total, config_.rake->fraction)));
                }
                const auto count = state.seats.size();
                const auto odd_position = [&](std::size_t player) { return (player + count - config_.odd_chip_first) % count; };
                for(auto &pot: result.pots) {
                    std::uint32_t best = 0;
                    for(const auto player: pot.eligible) {
                        const auto rank = ranks ? (*ranks)[player] : 0;
                        if(rank > best) {
                            best = rank;
                            pot.winners.clear();
                        }
                        if(rank == best) pot.winners.push_back(player);
                    }
                    std::sort(pot.winners.begin(), pot.winners.end(), [&](std::size_t a, std::size_t b) { return odd_position(a) < odd_position(b); });
                    pot.rake = std::min(rake_left, pot.amount);
                    rake_left -= pot.rake;
                    const auto net = pot.amount - pot.rake;
                    const auto size = static_cast<Chips>(pot.winners.size());
                    for(std::size_t i = 0; i < pot.winners.size(); ++i) { result.final_stacks[pot.winners[i]] += net / size + (static_cast<Chips>(i) < net % size); }
                }
                std::vector<double> utilities;
                if(config_.utility) {
                    if(!omit_hands) {
                        for(const auto *hand: hands) result.hands.push_back(hand ? hand->cards : std::vector<Card>{});
                    }
                    utilities = config_.utility(result);
                    if(utilities.size() != count || std::any_of(utilities.begin(), utilities.end(), [](double value) { return !std::isfinite(value); })) { throw std::invalid_argument("utility callback must return a finite value per seat"); }
                } else {
                    for(std::size_t p = 0; p < count; ++p) { utilities.push_back(static_cast<double>(result.final_stacks[p] - initial_stacks_[p])); }
                }
                return utilities;
            }

            const Config &config_;
            const SolveOptions &options_;
            Game game_;
            State initial_;
            std::vector<Card> deck_;
            std::vector<std::vector<WeightedHand>> ranges_;
            std::vector<const WeightedHand *> current_hands_;
            std::vector<long double> deal_weights_;
            std::vector<Chips> initial_stacks_;
            std::map<std::uint64_t, std::vector<std::uint32_t>> rank_cache_;
            std::array<std::size_t, 2> compact_active_seats_{0, 1};
            std::uint64_t compact_folded_dead_mask_ = 0;
            std::uint64_t board_mask_ = 0;
            std::size_t node_limit_ = 0;
            std::size_t compact_public_node_limit_ = 0;
            std::size_t range_attempts_ = 0;
            Chips dead_ = 0;
        };

        std::uint64_t splitmix64(std::uint64_t x) {
            x += 0x9e3779b97f4a7c15ULL;
            x = (x ^ (x >> 30)) * 0xbf58476d1ce4e5b9ULL;
            x = (x ^ (x >> 27)) * 0x94d049bb133111ebULL;
            return x ^ (x >> 31);
        }

        class SampleWorkerPool {
          public:
            explicit SampleWorkerPool(std::size_t lanes): lanes_(std::max<std::size_t>(1, lanes)), errors_(lanes_) {
                try {
                    for(std::size_t lane = 1; lane < lanes_; ++lane) {
                        workers_.emplace_back([this, lane] { loop(lane); });
                    }
                } catch(...) {
                    stop();
                    throw;
                }
            }

            ~SampleWorkerPool() { stop(); }

            std::size_t lanes() const { return lanes_; }

            void run(std::size_t tasks, std::function<void(std::size_t, std::size_t)> fn) {
                if(tasks == 0) return;
                if(lanes_ == 1 || tasks == 1) {
                    for(std::size_t t = 0; t < tasks; ++t) fn(0, t);
                    return;
                }
                {
                    std::lock_guard<std::mutex> lock(mutex_);
                    fn_ = std::move(fn);
                    tasks_ = tasks;
                    pending_ = lanes_ - 1;
                    ++generation_;
                }
                ready_.notify_all();
                exec(0);
                std::unique_lock<std::mutex> lock(mutex_);
                done_.wait(lock, [this] { return pending_ == 0; });
                for(const auto &err: errors_)
                    if(err) std::rethrow_exception(err);
            }

          private:
            void exec(std::size_t lane) {
                errors_[lane] = nullptr;
                try {
                    for(std::size_t t = lane; t < tasks_; t += lanes_) fn_(lane, t);
                } catch(...) { errors_[lane] = std::current_exception(); }
            }

            void loop(std::size_t lane) {
                std::size_t gen = 0;
                for(;;) {
                    std::unique_lock<std::mutex> lock(mutex_);
                    ready_.wait(lock, [this, gen] { return stopping_ || gen != generation_; });
                    if(stopping_) return;
                    gen = generation_;
                    lock.unlock();
                    exec(lane);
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

        class SampledTrainer {
          public:
            SampledTrainer(Builder &game, const SampleOptions &options)
                : game_(game), options_(options), algorithm_(options.cfr_plus && options.algorithm == Algorithm::vanilla ? Algorithm::cfr_plus : options.algorithm), update_(rule(algorithm_)), abstraction_(options.abstraction), random_(options.seed),
                  recall_(game.config_.seats.size(), {absent, absent}) {
                if(options_.iterations == 0 || options_.threads == 0 || options_.max_information_sets == 0 || (!options_.uniform_private_ranges && options_.max_deal_attempts == 0)) {
                    throw std::invalid_argument("sampled trainer iteration, thread, information-set and deal limits must be positive");
                }
                if((options_.abstraction == Abstraction::bucketed || options_.abstraction == Abstraction::canonical_preflop) && (options_.buckets < 2 || options_.buckets > 4096)) {
                    throw std::invalid_argument("bucketed sampled abstraction requires 2 to 4096 buckets");
                }
                if(options_.abstraction == Abstraction::canonical_preflop && (game_.config_.variant != Variant::nlhe || !game_.initial_.board.empty() || !game_.config_.locks.empty())) {
                    throw std::invalid_argument("canonical preflop abstraction requires a preflop NLHE model without node locks");
                }
                prepare_dealing();
                // Locks identify concrete hands and public histories. A lock can break
                // an otherwise valid symmetry or split a strength bucket.
                if(!game_.config_.locks.empty() || (abstraction_ == Abstraction::canonical && !can_canonicalize_suits())) { abstraction_ = Abstraction::none; }
                prepare_locks();
                for(std::size_t player = 0; player < game_.initial_.seats.size(); ++player) {
                    const auto &seat = game_.initial_.seats[player];
                    if(!seat.folded && seat.stack > 0) active_players_.push_back(player);
                }
                if(active_players_.empty()) throw std::invalid_argument("sampled trainer needs a player who can act");
            }

            SampledResult run() {
                const std::size_t lanes = std::min<std::size_t>(options_.threads, 32);
                if(lanes > 1) return run_parallel(lanes);

                step(options_.iterations);
                return finish(1);
            }

            void step(std::size_t iterations) {
                const auto end = iteration_ + iterations;
                for(; iteration_ < end; ++iteration_) {
                    for(auto &row: rows_) {
                        charge();
                        if(row.locked) row.profile = row.locked_probs;
                        else normalize(row.regret, row.profile);
                    }
                    for(const auto player: active_players_) {
                        const auto board = deal(random_, uniform_hands_, game_.current_hands_, game_.rank_cache_, rejected_deals_, nullptr);
                        if(options_.deal_observer) {
                            SampledDeal observed{player, {}, board};
                            for(const auto *hand: game_.current_hands_) observed.private_hands.push_back(hand->cards);
                            options_.deal_observer(observed);
                        }
                        visit_serial(game_.initial_, game_.config_.first_to_act, player, board, 0);
                        ++traversals_;
                    }
                    const auto round = update_.round(iteration_ + 1);
                    finish_round(round, round.average_weight);
                }
            }

            SampledResult report_root(std::uint64_t evaluations) {
                for(auto &row: rows_) {
                    if(row.locked) row.profile = row.locked_probs;
                    else normalize(row.average, row.profile);
                }
                SampledResult result{};
                evaluate_sampled(1, evaluations, result, true);
                return result;
            }

          private:
            using OwnHistory = std::pair<std::size_t, std::size_t>;
            struct Row {
                std::size_t player;
                std::string key;
                OwnHistory predecessor;
                std::vector<std::string> actions;
                std::vector<double> regret;
                std::vector<double> average;
                std::vector<double> profile;
                double reach = 0;
                bool locked = false;
                std::vector<double> locked_probs{};
            };

            struct PendingNewRow {
                std::size_t player;
                std::string key;
                bool parent_is_pending = false;
                std::size_t parent_index = absent;
                std::size_t parent_action = absent;
                std::vector<std::string> actions;
                std::vector<double> regret_delta;
                bool locked = false;
                std::vector<double> locked_probs{};
            };

            struct WorkerContext {
                std::vector<WeightedHand> uniform_hands;
                std::vector<const WeightedHand *> current_hands;
                std::map<std::uint64_t, std::vector<std::uint32_t>> rank_cache;
                std::vector<OwnHistory> recall;
                std::vector<std::uint8_t> recall_is_pending;
                std::map<std::pair<std::size_t, std::string>, std::size_t> pending_ids;
                std::deque<PendingNewRow> pending_rows; // Recursive traversal can register child rows.
                std::map<std::size_t, std::vector<double>> existing_regret_deltas;
                std::size_t visits = 0;
                std::size_t work = 0;
                std::size_t rejected = 0;
            };

            bool can_canonicalize_suits() const {
                if(game_.config_.utility && !game_.config_.rank_only_utility) return false;

                // The global canonical key can merge observations only through permutations
                // that preserve the initial board (with its turn and river order intact).
                const auto &board = game_.initial_.board;
                const auto flop = board.empty() ? 0 : mask_for(std::vector<Card>(board.begin(), board.begin() + 3));
                const auto runout = mask_for(game_.deck_) & ~game_.board_mask_;
                const std::array<unsigned, 4> identity{0, 1, 2, 3};
                auto perm = identity;
                std::vector<std::array<unsigned, 4>> symmetries;
                while(std::next_permutation(perm.begin(), perm.end())) {
                    if(remap_mask_suit(flop, perm) != flop) continue;
                    if(board.size() >= 4 && remap_card_suit(board[3], perm) != board[3]) continue;
                    if(board.size() == 5 && remap_card_suit(board[4], perm) != board[4]) continue;
                    if(board.size() < 5 && remap_mask_suit(runout, perm) != runout) return false;
                    symmetries.push_back(perm);
                }
                if(options_.uniform_private_ranges || symmetries.empty()) return true;
                for(const auto &range: game_.ranges_) {
                    std::unordered_map<std::uint64_t, long double> weights;
                    weights.reserve(range.size());
                    for(const auto &hand: range) weights.emplace(hand.mask, hand.log_weight);
                    for(const auto &symmetry: symmetries) {
                        for(const auto &hand: range) {
                            std::uint64_t mapped = 0;
                            for(const auto card: hand.cards) mapped |= std::uint64_t{1} << remap_card_suit(card, symmetry);
                            const auto partner = weights.find(mapped);
                            if(partner == weights.end() || partner->second != hand.log_weight) return false;
                        }
                    }
                }
                return true;
            }

            void prepare_locks() {
                for(const auto &lock: game_.config_.locks) {
                    if(lock.player >= game_.config_.seats.size() || lock.probabilities.empty()) { throw std::invalid_argument("invalid sampled node lock player or empty probabilities"); }
                    double sum = 0;
                    for(const auto p: lock.probabilities) {
                        if(!std::isfinite(p) || p < 0 || p > 1) throw std::invalid_argument("invalid sampled node lock probability");
                        sum += p;
                    }
                    if(std::abs(sum - 1.0) > 1e-9) throw std::invalid_argument("sampled node lock probabilities must sum to one");
                    NodeLock prep{lock.player, lock.public_history, normalize_lock_hand(game_.config_.variant, lock.hand), lock.probabilities};
                    for(auto &p: prep.probabilities) p /= sum;
                    for(const auto &existing: prepared_locks_) {
                        if(prep.player != existing.player || prep.public_history != existing.public_history) continue;
                        if(prep.hand != "*" && existing.hand != "*" && prep.hand != existing.hand) continue;
                        if(prep.probabilities != existing.probabilities) { throw std::invalid_argument("conflicting sampled node locks on the same information set"); }
                    }
                    prepared_locks_.push_back(std::move(prep));
                }
            }

            const std::vector<double> *match_lock(std::size_t player, const WeightedHand &hand, const State &state, std::size_t action_count) const {
                const std::vector<double> *matched = nullptr;
                for(const auto &lock: prepared_locks_) {
                    if(lock.player != player || lock.public_history != state.history) continue;
                    if(lock.hand != "*" && lock.hand != hand.identity) continue;
                    if(lock.probabilities.size() != action_count) { throw std::invalid_argument("sampled node lock action count does not match node actions"); }
                    if(matched && *matched != lock.probabilities) { throw std::invalid_argument("conflicting sampled node locks on the same information set"); }
                    matched = &lock.probabilities;
                }
                return matched;
            }

            SampledResult finish(std::size_t threads_used) {
                std::size_t locked_sets = 0;
                for(auto &row: rows_) {
                    if(row.locked) {
                        row.profile = row.locked_probs;
                        ++locked_sets;
                    } else {
                        normalize(row.average, row.profile);
                    }
                }
                const bool uses_buckets = options_.abstraction == Abstraction::bucketed || options_.abstraction == Abstraction::canonical_preflop;
                SampledResult result{{}, traversals_, visits_, work_, rejected_deals_, threads_used, options_.abstraction, uses_buckets ? options_.buckets : 0, locked_sets, options_.eval_iterations};
                result.effective_abstraction = abstraction_;
                if(options_.eval_iterations > 0) { evaluate_sampled(threads_used, options_.eval_iterations, result); }
                result.node_locks = std::move(prepared_locks_);
                result.strategy.reserve(rows_.size());
                for(auto &row: rows_) { result.strategy.push_back({row.player, std::move(row.key), std::move(row.profile), std::move(row.actions)}); }
                return result;
            }

            void evaluate_sampled(std::size_t lanes, std::uint64_t n_eval, SampledResult &out, bool root_report = false) {
                const auto total_seats = game_.config_.seats.size();
                using Key = std::pair<std::size_t, std::string>;

                struct EvalRow {
                    std::optional<Key> parent;
                    std::size_t parent_action = 0;
                    std::size_t own_depth = 0;
                    std::uint64_t hits = 0;
                    double reach = 0;
                    double equity = 0;
                    double value = 0;
                    std::vector<double> action_values;
                    const std::vector<double> *policy = nullptr;
                    bool locked = false;
                };
                using EvalRows = std::map<Key, EvalRow>;

                struct EvalLane {
                    std::vector<WeightedHand> uni_hands;
                    std::vector<const WeightedHand *> cur_hands;
                    std::map<std::uint64_t, std::vector<std::uint32_t>> rank_cache;
                    std::vector<double> table_sum;
                    std::vector<double> root_sum;
                    EvalRows decisions;
                    std::size_t work = 0;
                };

                const auto find_policy = [&](const Key &key, const WeightedHand &hand, const State &state, std::size_t action_count) -> const std::vector<double> * {
                    const auto found = ids_.find(key);
                    return found != ids_.end() ? &rows_[found->second].profile : match_lock(key.first, hand, state, action_count);
                };
                std::vector<std::size_t> bystanders;
                for(std::size_t s = 0; s < total_seats; ++s) {
                    if(std::find(active_players_.begin(), active_players_.end(), s) == active_players_.end()) { bystanders.push_back(s); }
                }
                const auto run_rollout = [&](EvalLane &ld, std::mt19937_64 &rng, const std::vector<Card> &runout) {
                    State state = game_.initial_;
                    auto first = game_.config_.first_to_act;
                    for(;;) {
                        const auto next = game_.position(state, first);
                        if(next.kind == RoundPosition::fold_terminal || next.kind == RoundPosition::showdown) {
                            const auto u = game_.terminal_utilities(state, next.kind == RoundPosition::showdown, nullptr, &ld.cur_hands, false, &ld.rank_cache);
                            for(const auto s: bystanders) ld.table_sum[s] += u[s];
                            return;
                        }
                        if(next.kind == RoundPosition::next_street) {
                            const auto count = state.street == 0 ? 3u : 1u;
                            const auto offset = state.board.size() - game_.initial_.board.size();
                            game_.advance_round(state);
                            game_.add_board(state, std::vector<Card>(runout.begin() + offset, runout.begin() + offset + count));
                            first = game_.config_.postflop_first;
                            continue;
                        }
                        const auto opts = game_.moves(state, next.player, next.solvent, next.price);
                        if(opts.empty()) throw std::invalid_argument("sampled betting abstraction leaves an actor without a legal move");
                        const auto &hand = *ld.cur_hands[next.player];
                        const auto *policy = find_policy({next.player, make_key(state, hand)}, hand, state, opts.size());
                        const auto chosen = policy ? sample_action(rng, *policy) : uniform_index(rng, opts.size());
                        game_.apply(state, next.player, opts[chosen]);
                        first = next.player + 1;
                    }
                };

                struct Predecessor {
                    const Key *key = nullptr;
                    std::size_t action = 0;
                    std::size_t depth = 0;
                };
                const auto eval_visit = [&](const auto &visit, EvalLane &ld, std::mt19937_64 &rng, const State &state, std::size_t first, std::size_t traverser, const std::vector<Card> &runout, const std::vector<std::uint32_t> &full_ranks,
                                            double own_reach, Predecessor parent) -> double {
                    const auto next = game_.position(state, first);
                    if(next.kind == RoundPosition::fold_terminal || next.kind == RoundPosition::showdown) { return game_.terminal_utilities(state, next.kind == RoundPosition::showdown, nullptr, &ld.cur_hands, false, &ld.rank_cache)[traverser]; }
                    if(next.kind == RoundPosition::next_street) {
                        auto after = state;
                        game_.advance_round(after);
                        const auto offset = state.board.size() - game_.initial_.board.size();
                        const auto count = state.street == 0 ? 3u : 1u;
                        game_.add_board(after, std::vector<Card>(runout.begin() + offset, runout.begin() + offset + count));
                        return visit(visit, ld, rng, after, game_.config_.postflop_first, traverser, runout, full_ranks, own_reach, parent);
                    }

                    const auto opts = game_.moves(state, next.player, next.solvent, next.price);
                    if(opts.empty()) throw std::invalid_argument("sampled betting abstraction leaves an actor without a legal move");
                    const auto follow = [&](std::size_t action, double reach, Predecessor previous) {
                        auto after = state;
                        game_.apply(after, next.player, opts[action]);
                        return visit(visit, ld, rng, after, next.player + 1, traverser, runout, full_ranks, reach, previous);
                    };

                    const auto &hand = *ld.cur_hands[next.player];
                    Key key{next.player, make_key(state, hand)};
                    const auto known = ids_.find(key);
                    const auto *trained = known == ids_.end() ? nullptr : &rows_[known->second];
                    const auto *lock = trained ? (trained->locked ? &trained->profile : nullptr) : match_lock(next.player, hand, state, opts.size());
                    const auto *policy = trained ? &trained->profile : lock;
                    if(next.player != traverser || (root_report && !state.history.empty())) {
                        const auto chosen = policy ? sample_action(rng, *policy) : uniform_index(rng, opts.size());
                        return follow(chosen, own_reach, parent);
                    }
                    if(!trained && !lock && opts.size() == 1) return follow(0, own_reach, parent);

                    // An untrained decision still uses its fallback policy on-policy and
                    // participates in the best response, including below untrained parents.
                    auto [entry, inserted] = ld.decisions.try_emplace(std::move(key));
                    auto &row = entry->second;
                    if(inserted) {
                        if(!options_.unbounded_search && ld.decisions.size() > options_.max_information_sets) { throw std::length_error("sampled evaluation information-set limit exhausted"); }
                        if(parent.key) row.parent = *parent.key;
                        row.parent_action = parent.action;
                        row.own_depth = parent.depth;
                        row.action_values.resize(opts.size());
                        row.policy = policy;
                        row.locked = lock != nullptr;
                    } else if(row.action_values.size() != opts.size() || row.own_depth != parent.depth || row.parent_action != parent.action || row.parent.has_value() != (parent.key != nullptr) || (parent.key && *row.parent != *parent.key)) {
                        throw std::logic_error("sampled evaluation information set has inconsistent recall or actions");
                    }

                    ++row.hits;
                    row.reach += own_reach;
                    if(trained && !full_ranks.empty()) {
                        std::uint32_t best_rank = 0;
                        std::size_t winners = 0;
                        for(std::size_t s = 0; s < total_seats; ++s) {
                            if(state.seats[s].folded) continue;
                            if(full_ranks[s] > best_rank) {
                                best_rank = full_ranks[s];
                                winners = 1;
                            } else if(full_ranks[s] == best_rank) {
                                ++winners;
                            }
                        }
                        if(winners && full_ranks[traverser] == best_rank) { row.equity += 1.0 / static_cast<double>(winners); }
                    }

                    const double uniform = 1.0 / static_cast<double>(opts.size());
                    double value = 0;
                    for(std::size_t a = 0; a < opts.size(); ++a) {
                        const double prob = policy ? (*policy)[a] : uniform;
                        const double action_value = follow(a, own_reach * prob, {&entry->first, a, parent.depth + 1});
                        row.action_values[a] += action_value;
                        value += prob * action_value;
                    }
                    row.value += value;
                    return value;
                };

                SampleWorkerPool pool(lanes);
                const bool root_only = root_report || options_.evaluate_root_actor_only;
                const auto collect_batch = [&](std::uint64_t sample_offset, std::vector<double> *policy_sums) {
                    std::vector<EvalLane> lane_data(lanes);
                    for(auto &ld: lane_data) {
                        ld.uni_hands.resize(total_seats);
                        ld.cur_hands.resize(total_seats, nullptr);
                        ld.table_sum.assign(total_seats, 0.0);
                        ld.root_sum.assign(total_seats, 0.0);
                    }
                    const auto evaluate_deal = [&](std::size_t lane, std::uint64_t sample) {
                        const auto sample_idx = sample_offset + sample;
                        auto &ld = lane_data[lane];
                        std::size_t dummy_rej = 0;
                        if(!root_only && policy_sums && !bystanders.empty()) {
                            std::mt19937_64 table_rng(splitmix64(options_.seed ^ 0xE7A15EEDCAFEBABEULL ^ (sample_idx * 37ULL)));
                            const auto runout = deal(table_rng, ld.uni_hands, ld.cur_hands, ld.rank_cache, dummy_rej, &ld.work);
                            run_rollout(ld, table_rng, runout);
                        }
                        for(std::size_t p_idx = 0; p_idx < active_players_.size(); ++p_idx) {
                            const auto player = active_players_[p_idx];
                            if(root_only && player != game_.config_.first_to_act) continue;
                            std::mt19937_64 rng(splitmix64(options_.seed ^ 0xA5A5F0F012345678ULL ^ ((sample_idx * (active_players_.size() + 1) + p_idx + 1) * 0x9E3779B97F4A7C15ULL)));
                            const auto runout = deal(rng, ld.uni_hands, ld.cur_hands, ld.rank_cache, dummy_rej, &ld.work);
                            std::vector<std::uint32_t> full_ranks;
                            if(policy_sums) {
                                auto full_board = game_.initial_.board;
                                full_board.insert(full_board.end(), runout.begin(), runout.end());
                                full_ranks.resize(total_seats);
                                for(std::size_t s = 0; s < total_seats; ++s) {
                                    if(!game_.initial_.seats[s].folded && ld.cur_hands[s] && !ld.cur_hands[s]->cards.empty()) { full_ranks[s] = rank_hand(game_.config_.variant, ld.cur_hands[s]->cards, full_board); }
                                }
                            }
                            ld.root_sum[player] += eval_visit(eval_visit, ld, rng, game_.initial_, game_.config_.first_to_act, player, runout, full_ranks, 1.0, {});
                        }
                    };
                    if(root_report) {
                        for(std::uint64_t sample = 0; sample < n_eval; ++sample) evaluate_deal(0, sample);
                    } else {
                        pool.run(static_cast<std::size_t>(n_eval), evaluate_deal);
                    }

                    EvalRows decisions;
                    for(auto &ld: lane_data) {
                        charge(ld.work);
                        if(policy_sums) {
                            for(std::size_t s = 0; s < total_seats; ++s) (*policy_sums)[s] += ld.table_sum[s] + ld.root_sum[s];
                        }
                        while(!ld.decisions.empty()) {
                            auto node = ld.decisions.extract(ld.decisions.begin());
                            auto merged = decisions.insert(std::move(node));
                            if(!options_.unbounded_search && decisions.size() > options_.max_information_sets) { throw std::length_error("sampled evaluation information-set limit exhausted"); }
                            if(merged.inserted) continue;
                            const auto &src = merged.node.mapped();
                            auto &dest = merged.position->second;
                            if(dest.parent != src.parent || dest.parent_action != src.parent_action || dest.own_depth != src.own_depth || dest.action_values.size() != src.action_values.size()) {
                                throw std::logic_error("sampled evaluation information set has inconsistent recall or actions");
                            }
                            dest.hits += src.hits;
                            dest.reach += src.reach;
                            dest.equity += src.equity;
                            dest.value += src.value;
                            for(std::size_t a = 0; a < dest.action_values.size(); ++a) { dest.action_values[a] += src.action_values[a]; }
                        }
                    }
                    return decisions;
                };

                const auto deepest_first = [](EvalRows &decisions) {
                    std::vector<EvalRows::iterator> order;
                    order.reserve(decisions.size());
                    for(auto it = decisions.begin(); it != decisions.end(); ++it) order.push_back(it);
                    std::stable_sort(order.begin(), order.end(), [](const auto &a, const auto &b) { return a->second.own_depth > b->second.own_depth; });
                    return order;
                };
                const auto average_value = [](const EvalRow &row) {
                    const auto &values = row.action_values;
                    return row.policy ? std::inner_product(values.begin(), values.end(), row.policy->begin(), 0.0) : std::accumulate(values.begin(), values.end(), 0.0) / values.size();
                };

                // Sample indices [M, 2M) select the response. Indices [0, M) score
                // that fixed response against the same deals used for the policy EV.
                std::map<Key, std::size_t> response;
                if(!root_only) {
                    auto fit = collect_batch(n_eval, nullptr);
                    for(const auto &it: deepest_first(fit)) {
                        const auto &row = it->second;
                        double value = 0;
                        if(row.locked) {
                            value = average_value(row);
                        } else {
                            const auto best = std::max_element(row.action_values.begin(), row.action_values.end());
                            response.emplace(it->first, static_cast<std::size_t>(best - row.action_values.begin()));
                            value = *best;
                        }
                        if(row.parent) fit.at(*row.parent).action_values[row.parent_action] += value - row.value;
                    }
                }

                std::vector<double> policy_sums(total_seats);
                auto decisions = collect_batch(0, &policy_sums);
                const auto denom = static_cast<double>(n_eval);
                if(!root_report) out.information_sets.resize(rows_.size());
                for(std::size_t id = 0; id < rows_.size(); ++id) {
                    const auto &trained = rows_[id];
                    if(root_report && (trained.player != game_.config_.first_to_act || trained.key.back() != '|')) continue;
                    if(root_report) {
                        out.strategy.push_back({trained.player, trained.key, trained.profile, trained.actions});
                        out.information_sets.emplace_back();
                    }
                    auto &info = root_report ? out.information_sets.back() : out.information_sets[id];
                    info.action_evs.resize(trained.actions.size());
                    const auto found = decisions.find({trained.player, trained.key});
                    if(found == decisions.end()) continue;
                    const auto &row = found->second;
                    const auto hits = static_cast<double>(row.hits);
                    info.counterfactual_reach = std::min(1.0, hits / denom);
                    info.reach = std::min(info.counterfactual_reach, row.reach / denom);
                    info.equity = std::clamp(row.equity / hits, 0.0, 1.0);
                    for(std::size_t a = 0; a < row.action_values.size(); ++a) { info.action_evs[a] = row.action_values[a] / hits; }
                }

                if(root_only) return;

                // Replace each child's on-policy contribution with its response value.
                // At rows absent from the fit, follow the frozen policy or its fallback.
                std::vector<double> gains(total_seats);
                for(const auto &it: deepest_first(decisions)) {
                    const auto &row = it->second;
                    const auto action = response.find(it->first);
                    const auto value = action == response.end() ? average_value(row) : row.action_values.at(action->second);
                    const auto gain = value - row.value;
                    if(row.parent) decisions.at(*row.parent).action_values[row.parent_action] += gain;
                    else gains[it->first.first] += gain;
                }
                out.expected_utilities.resize(total_seats);
                out.sampled_best_response_utilities.resize(total_seats);
                for(std::size_t s = 0; s < total_seats; ++s) {
                    const auto gain = gains[s] / denom;
                    out.expected_utilities[s] = policy_sums[s] / denom;
                    out.sampled_best_response_utilities[s] = out.expected_utilities[s] + gain;
                    out.sampled_nash_conv += gain;
                }
            }

            SampledResult run_parallel(std::size_t lanes) {
                SampleWorkerPool pool(lanes);
                const std::size_t players_per_iter = active_players_.size();
                // DCFR discounts signed regrets at every iteration boundary.
                const std::size_t batch_iters = algorithm_ == Algorithm::dcfr ? 1 : std::max<std::size_t>(1, std::min<std::size_t>(32, std::max<std::size_t>(lanes * 2, 4)));
                std::size_t done_iters = 0;

                while(done_iters < options_.iterations) {
                    const std::size_t cur_batch = std::min(batch_iters, options_.iterations - done_iters);
                    for(auto &row: rows_) {
                        charge();
                        if(row.locked) row.profile = row.locked_probs;
                        else normalize(row.regret, row.profile);
                    }
                    const std::size_t snapshot_rows = rows_.size();
                    const std::size_t task_count = cur_batch * players_per_iter;
                    std::vector<WorkerContext> contexts(lanes);
                    for(auto &ctx: contexts) {
                        ctx.uniform_hands.resize(game_.initial_.seats.size());
                        ctx.current_hands.resize(game_.initial_.seats.size(), nullptr);
                        ctx.recall.assign(game_.config_.seats.size(), {absent, absent});
                        ctx.recall_is_pending.assign(game_.config_.seats.size(), 0);
                    }
                    std::vector<SampledDeal> observed_deals(options_.deal_observer ? task_count : 0);

                    pool.run(task_count, [&](std::size_t lane, std::size_t task) {
                        auto &ctx = contexts[lane];
                        const auto iter_idx = done_iters + task / players_per_iter;
                        const auto player = active_players_[task % players_per_iter];
                        const auto task_seed = splitmix64(options_.seed ^ (iter_idx * 0x9e3779b97f4a7c15ULL + player + 1));
                        std::mt19937_64 rng(task_seed);
                        const auto board = deal(rng, ctx.uniform_hands, ctx.current_hands, ctx.rank_cache, ctx.rejected, &ctx.work);
                        if(options_.deal_observer) {
                            SampledDeal obs{player, {}, board};
                            for(const auto *hand: ctx.current_hands) obs.private_hands.push_back(hand->cards);
                            observed_deals[task] = std::move(obs);
                        }
                        visit_parallel(ctx, rng, snapshot_rows, game_.initial_, game_.config_.first_to_act, player, board, 0);
                    });

                    if(options_.deal_observer) {
                        for(const auto &obs: observed_deals) options_.deal_observer(obs);
                    }

                    // Deterministic merge across lanes.
                    for(auto &ctx: contexts) {
                        charge(ctx.work);
                        visits_ += ctx.visits;
                        rejected_deals_ += ctx.rejected;
                        std::vector<std::size_t> resolved_ids(ctx.pending_rows.size(), absent);
                        for(std::size_t i = 0; i < ctx.pending_rows.size(); ++i) {
                            auto &pr = ctx.pending_rows[i];
                            OwnHistory pred{absent, pr.parent_action};
                            if(pr.parent_index != absent) { pred.first = pr.parent_is_pending ? resolved_ids[pr.parent_index] : pr.parent_index; }
                            const auto existing = ids_.find({pr.player, pr.key});
                            std::size_t id = absent;
                            if(existing != ids_.end()) {
                                const auto &row = rows_[existing->second];
                                if(row.predecessor != pred || row.actions != pr.actions) { throw std::logic_error("sampled poker information set has inconsistent recall or actions (merge: " + pr.key + ")"); }
                                id = existing->second;
                            } else {
                                if(rows_.size() >= options_.max_information_sets) { throw std::length_error("sampled information-set limit exhausted"); }
                                const auto previous_reach = pred.first == absent ? average_weight_through(done_iters) : rows_[pred.first].average[pred.second];
                                const auto count = pr.actions.size();
                                std::vector<double> init_avg(count, previous_reach / count);
                                std::vector<double> init_prof(count, 1.0 / count);
                                if(pr.locked) {
                                    init_prof = pr.locked_probs;
                                    for(std::size_t a = 0; a < count; ++a) init_avg[a] = previous_reach * pr.locked_probs[a];
                                }
                                Row row{pr.player, pr.key, pred, pr.actions, std::vector<double>(count), std::move(init_avg), std::move(init_prof), 0.0, pr.locked, pr.locked_probs};
                                id = rows_.size();
                                rows_.push_back(std::move(row));
                                ids_.emplace(std::make_pair(rows_[id].player, rows_[id].key), id);
                            }
                            resolved_ids[i] = id;
                            if(!rows_[id].locked) {
                                for(std::size_t a = 0; a < pr.regret_delta.size(); ++a) { rows_[id].regret[a] += pr.regret_delta[a]; }
                            }
                        }
                        for(const auto &[id, delta]: ctx.existing_regret_deltas) {
                            if(rows_[id].locked) continue;
                            for(std::size_t a = 0; a < delta.size(); ++a) rows_[id].regret[a] += delta[a];
                        }
                    }

                    traversals_ += task_count;
                    const auto round = update_.round(done_iters + cur_batch);
                    const double batch_weight = cur_batch == 1 ? round.average_weight : average_weight_through(done_iters + cur_batch) - average_weight_through(done_iters);
                    finish_round(round, batch_weight);
                    done_iters += cur_batch;
                    iteration_ = done_iters;
                }
                return finish(lanes);
            }

            void charge(std::size_t amount = 1, std::size_t *local_work = nullptr) {
                if(options_.unbounded_search) return;
                if(local_work) {
                    if(amount > options_.max_work - work_ || *local_work > options_.max_work - work_ - amount) { throw std::length_error("sampled trainer exhausted its work limit"); }
                    *local_work += amount;
                    return;
                }
                if(amount > options_.max_work - work_) throw std::length_error("sampled trainer exhausted its work limit");
                work_ += amount;
            }

            void finish_round(const Round &round, double average_weight) {
                for(auto &row: rows_) {
                    charge();
                    if(!row.locked)
                        for(auto &r: row.regret) r = round.finish(r);
                    const auto [parent, action] = row.predecessor;
                    row.reach = parent == absent ? 1 : rows_[parent].reach * rows_[parent].profile[action];
                    for(std::size_t a = 0; a < row.profile.size(); ++a) row.average[a] += average_weight * row.reach * row.profile[a];
                }
            }

            double average_weight_through(std::uint64_t iterations) const { return update_.weight_through(static_cast<double>(iterations)); }

            static void normalize(const std::vector<double> &weights, std::vector<double> &out) { regret_match(weights.data(), out.data(), weights.size()); }

            static double unit(std::mt19937_64 &rng) { return static_cast<double>(rng() >> 11) * 0x1.0p-53; }

            static std::size_t uniform_index(std::mt19937_64 &rng, std::size_t count) {
                const auto bound = static_cast<std::uint64_t>(count);
                const auto threshold = (std::uint64_t{0} - bound) % bound;
                std::uint64_t value;
                do { value = rng(); } while(value < threshold);
                return static_cast<std::size_t>(value % bound);
            }

            void prepare_range(const std::vector<WeightedHand> &range) {
                if(range.empty()) throw std::invalid_argument("sampled seat has no board-compatible private hands");
                const auto largest = std::max_element(range.begin(), range.end(), [](const WeightedHand &a, const WeightedHand &b) { return a.log_weight < b.log_weight; })->log_weight;
                std::vector<long double> cumulative;
                cumulative.reserve(range.size());
                long double total = 0;
                long double smallest = 1;
                for(const auto &hand: range) {
                    charge();
                    const long double weight = std::exp(hand.log_weight - largest);
                    smallest = std::min(smallest, weight);
                    total += weight;
                    cumulative.push_back(total);
                }
                if(smallest / total < 0x1.0p-53L) throw std::invalid_argument("private range weight below sampling resolution");
                cumulative_.push_back(std::move(cumulative));
            }

            void prepare_dealing() {
                if(!options_.uniform_private_ranges) {
                    for(const auto &range: game_.ranges_) prepare_range(range);
                    if(options_.unbounded_search) {
                        std::vector<const std::vector<WeightedHand> *> ranges;
                        for(const auto &range: game_.ranges_) ranges.push_back(&range);
                        std::sort(ranges.begin(), ranges.end(), [](const auto *a, const auto *b) { return a->size() < b->size(); });
                        const auto compatible = [&](const auto &search, std::size_t seat, std::uint64_t used) -> bool {
                            if(seat == ranges.size()) return true;
                            return std::any_of(ranges[seat]->begin(), ranges[seat]->end(), [&](const auto &hand) { return !(hand.mask & used) && search(search, seat + 1, used | hand.mask); });
                        };
                        if(!compatible(compatible, 0, game_.board_mask_)) { throw std::invalid_argument("sampled table has no compatible private deal"); }
                    }
                    return;
                }
                for(const auto &seat: game_.config_.seats) {
                    if(!seat.range.empty()) throw std::invalid_argument("uniform private dealing cannot mix with explicit ranges");
                }
                for(Card card = 0; card < 52; ++card) {
                    if(((game_.board_mask_ >> card) & 1) == 0) private_deck_.push_back(card);
                }
                hole_count_ = game_.config_.variant == Variant::nlhe ? 2 : game_.config_.variant == Variant::plo4 ? 4 : 5;
                const auto private_cards = hole_count_ * game_.initial_.seats.size();
                const auto need = 5 - game_.initial_.board.size();
                if(private_cards + need > private_deck_.size()) { throw std::invalid_argument("not enough standard deck cards for uniform private hands and the complete board"); }
                const auto permitted = std::count_if(game_.deck_.begin(), game_.deck_.end(), [&](Card card) { return ((game_.board_mask_ >> card) & 1) == 0; });
                if(need > 0 && static_cast<std::size_t>(permitted) < private_cards + need) { throw std::invalid_argument("uniform private dealing requires the deck to finish every possible runout"); }
                uniform_hands_.resize(game_.initial_.seats.size());
            }

            std::vector<Card> sample_runout(std::mt19937_64 &rng, std::uint64_t used, std::map<std::uint64_t, std::vector<std::uint32_t>> &rank_cache) {
                std::vector<Card> runout;
                for(const auto card: game_.deck_)
                    if(((used >> card) & 1) == 0) runout.push_back(card);
                const auto need = 5 - game_.initial_.board.size();
                if(runout.size() < need) throw std::invalid_argument("sampled private deal leaves insufficient runout cards");
                for(std::size_t i = 0; i < need; ++i) std::swap(runout[i], runout[i + uniform_index(rng, runout.size() - i)]);
                runout.resize(need);
                if(game_.initial_.street == 0) std::sort(runout.begin(), runout.begin() + 3);
                rank_cache.clear();
                return runout;
            }

            std::vector<Card> deal_uniform(std::mt19937_64 &rng, std::vector<WeightedHand> &uni_hands, std::vector<const WeightedHand *> &cur_hands, std::map<std::uint64_t, std::vector<std::uint32_t>> &rank_cache, std::size_t *local_work) {
                charge(1, local_work);
                auto available = private_deck_;
                std::size_t next = 0;
                auto used = game_.board_mask_;
                for(std::size_t player = 0; player < uni_hands.size(); ++player) {
                    auto &hand = uni_hands[player];
                    hand.cards.clear();
                    hand.identity.clear();
                    hand.mask = 0;
                    for(std::size_t index = 0; index < hole_count_; ++index, ++next) {
                        std::swap(available[next], available[next + uniform_index(rng, available.size() - next)]);
                        hand.cards.push_back(available[next]);
                        hand.mask |= std::uint64_t{1} << available[next];
                    }
                    std::sort(hand.cards.begin(), hand.cards.end());
                    for(const auto card: hand.cards) hand.identity += std::to_string(card) + ',';
                    used |= hand.mask;
                    cur_hands[player] = &hand;
                }
                return sample_runout(rng, used, rank_cache);
            }

            std::vector<Card>
            deal(std::mt19937_64 &rng, std::vector<WeightedHand> &uni_hands, std::vector<const WeightedHand *> &cur_hands, std::map<std::uint64_t, std::vector<std::uint32_t>> &rank_cache, std::size_t &rejected_counter, std::size_t *local_work) {
                if(options_.uniform_private_ranges) return deal_uniform(rng, uni_hands, cur_hands, rank_cache, local_work);
                for(std::size_t attempt = 0; options_.unbounded_search || attempt < options_.max_deal_attempts; ++attempt) {
                    charge(1, local_work);
                    std::uint64_t used = game_.board_mask_;
                    bool collision = false;
                    for(std::size_t player = 0; player < cumulative_.size(); ++player) {
                        const auto &weights = cumulative_[player];
                        const auto draw = static_cast<long double>(unit(rng)) * weights.back();
                        const auto choice = static_cast<std::size_t>(std::upper_bound(weights.begin(), weights.end(), draw) - weights.begin());
                        const auto &hand = game_.ranges_[player][std::min(choice, weights.size() - 1)];
                        if(used & hand.mask) {
                            collision = true;
                            break;
                        }
                        used |= hand.mask;
                        cur_hands[player] = &hand;
                    }
                    if(collision) {
                        ++rejected_counter;
                        continue;
                    }
                    return sample_runout(rng, used, rank_cache);
                }
                throw std::length_error("sampled private deal exceeded its compatibility attempt limit");
            }

            std::string make_key(const State &state, const WeightedHand &hand) const {
                if(abstraction_ == Abstraction::none) { return hand.identity + '|' + state.history; }
                return sampled_information_set_key(game_.config_.variant, hand.cards, game_.initial_.board, state.board, state.history, abstraction_, options_.buckets);
            }

            std::size_t information_set_serial(const State &state, std::size_t player, const std::vector<Move> &moves) {
                const std::string key = make_key(state, *game_.current_hands_[player]);
                const auto registered = ids_.find({player, key});
                if(registered != ids_.end()) {
                    const auto &row = rows_[registered->second];
                    if(row.predecessor != recall_[player] || row.actions.size() != moves.size() || !std::equal(row.actions.begin(), row.actions.end(), moves.begin(), [](const std::string &name, const Move &move) { return name == move.label; })) {
                        throw std::logic_error("sampled poker information set has inconsistent recall or actions");
                    }
                    return registered->second;
                }
                if(!options_.unbounded_search && rows_.size() >= options_.max_information_sets) { throw std::length_error("sampled information-set limit exhausted"); }
                const auto [parent, previous_action] = recall_[player];
                const auto previous_reach = parent == absent ? average_weight_through(iteration_) : rows_[parent].average[previous_action];
                const auto count = moves.size();
                const auto locked = match_lock(player, *game_.current_hands_[player], state, count);
                std::vector<double> init_avg(count, previous_reach / count);
                std::vector<double> init_prof(count, 1.0 / count);
                if(locked) {
                    init_prof = *locked;
                    for(std::size_t a = 0; a < count; ++a) init_avg[a] = previous_reach * (*locked)[a];
                }
                Row row{player, key, recall_[player], {}, std::vector<double>(count), std::move(init_avg), std::move(init_prof), 0.0, locked != nullptr, locked ? *locked : std::vector<double>{}};
                for(const auto &move: moves) row.actions.push_back(move.label);
                const auto id = rows_.size();
                rows_.push_back(std::move(row));
                ids_.emplace(std::make_pair(player, key), id);
                return id;
            }

            static std::size_t sample_action(std::mt19937_64 &rng, const std::vector<double> &policy) { return action_from_draw(policy.data(), policy.size(), unit(rng)); }

            double visit_serial(const State &state, std::size_t first, std::size_t traverser, const std::vector<Card> &runout, std::size_t depth) {
                charge();
                ++visits_;
                if(!options_.unbounded_search && depth > std::min<std::size_t>(options_.max_depth, 1024)) { throw std::length_error("sampled tree depth limit exceeded"); }
                const auto next = game_.position(state, first);
                if(next.kind == RoundPosition::fold_terminal || next.kind == RoundPosition::showdown) { return game_.terminal_utilities(state, next.kind == RoundPosition::showdown)[traverser]; }
                if(next.kind == RoundPosition::next_street) {
                    auto after = state;
                    game_.advance_round(after);
                    const auto offset = state.board.size() - game_.initial_.board.size();
                    const auto count = state.street == 0 ? 3 : 1;
                    const std::vector<Card> cards(runout.begin() + offset, runout.begin() + offset + count);
                    game_.add_board(after, cards);
                    return visit_serial(after, game_.config_.postflop_first, traverser, runout, depth + 1);
                }
                const auto options = game_.moves(state, next.player, next.solvent, next.price);
                if(options.empty()) throw std::invalid_argument("sampled betting abstraction leaves an actor without a legal move");
                if(options_.initial_street_only && options.size() == 1 && state.board.size() > game_.initial_.board.size()) {
                    auto after = state;
                    game_.apply(after, next.player, options[0]);
                    return visit_serial(after, next.player + 1, traverser, runout, depth + 1);
                }
                const auto id = information_set_serial(state, next.player, options);
                auto &row = rows_[id];
                const auto old = recall_[next.player];
                const auto follow = [&](std::size_t action) {
                    auto after = state;
                    game_.apply(after, next.player, options[action]);
                    recall_[next.player] = {id, action};
                    const auto value = visit_serial(after, next.player + 1, traverser, runout, depth + 1);
                    recall_[next.player] = old;
                    return value;
                };
                if(next.player != traverser) return follow(sample_action(random_, row.profile));
                std::vector<double> values(options.size());
                const auto expected = external_action_values(row.profile.data(), values.data(), values.size(), follow);
                if(!row.locked) {
                    for(std::size_t a = 0; a < options.size(); ++a) row.regret[a] += values[a] - expected;
                }
                return expected;
            }

            double visit_parallel(WorkerContext &ctx, std::mt19937_64 &rng, std::size_t snapshot_rows, const State &state, std::size_t first, std::size_t traverser, const std::vector<Card> &runout, std::size_t depth) {
                charge(1, &ctx.work);
                ++ctx.visits;
                if(depth > std::min<std::size_t>(options_.max_depth, 1024)) throw std::length_error("sampled tree depth limit exceeded");
                const auto next = game_.position(state, first);
                if(next.kind == RoundPosition::fold_terminal || next.kind == RoundPosition::showdown) { return game_.terminal_utilities(state, next.kind == RoundPosition::showdown, nullptr, &ctx.current_hands, false, &ctx.rank_cache)[traverser]; }
                if(next.kind == RoundPosition::next_street) {
                    auto after = state;
                    game_.advance_round(after);
                    const auto offset = state.board.size() - game_.initial_.board.size();
                    const auto count = state.street == 0 ? 3 : 1;
                    const std::vector<Card> cards(runout.begin() + offset, runout.begin() + offset + count);
                    game_.add_board(after, cards);
                    return visit_parallel(ctx, rng, snapshot_rows, after, game_.config_.postflop_first, traverser, runout, depth + 1);
                }
                const auto options = game_.moves(state, next.player, next.solvent, next.price);
                if(options.empty()) throw std::invalid_argument("sampled betting abstraction leaves an actor without a legal move");
                if(options_.initial_street_only && options.size() == 1 && state.board.size() > game_.initial_.board.size()) {
                    auto after = state;
                    game_.apply(after, next.player, options[0]);
                    return visit_parallel(ctx, rng, snapshot_rows, after, next.player + 1, traverser, runout, depth + 1);
                }

                const std::string key = make_key(state, *ctx.current_hands[next.player]);
                bool is_pending = false;
                std::size_t id = absent;
                const auto existing = ids_.find({next.player, key});
                if(existing != ids_.end() && existing->second < snapshot_rows) {
                    id = existing->second;
                    const auto &row = rows_[id];
                    if(ctx.recall_is_pending[next.player] || row.predecessor != ctx.recall[next.player] || row.actions.size() != options.size()) {
                        throw std::logic_error(
                            "sampled poker information set has inconsistent recall or actions (visit: " + key + " pending=" + std::to_string(ctx.recall_is_pending[next.player]) + " row_pred=" + std::to_string(row.predecessor.first) + ":" +
                            std::to_string(row.predecessor.second) + " cur_rec=" + std::to_string(ctx.recall[next.player].first) + ":" + std::to_string(ctx.recall[next.player].second) + ")"
                        );
                    }
                } else {
                    is_pending = true;
                    const auto found_pending = ctx.pending_ids.find({next.player, key});
                    if(found_pending != ctx.pending_ids.end()) {
                        id = found_pending->second;
                    } else {
                        if(snapshot_rows + ctx.pending_rows.size() >= options_.max_information_sets) { throw std::length_error("sampled information-set limit exhausted"); }
                        PendingNewRow nr;
                        nr.player = next.player;
                        nr.key = key;
                        nr.parent_is_pending = ctx.recall_is_pending[next.player];
                        nr.parent_index = ctx.recall[next.player].first;
                        nr.parent_action = ctx.recall[next.player].second;
                        nr.actions.reserve(options.size());
                        for(const auto &m: options) nr.actions.push_back(m.label);
                        nr.regret_delta.assign(options.size(), 0.0);
                        if(const auto locked = match_lock(next.player, *ctx.current_hands[next.player], state, options.size())) {
                            nr.locked = true;
                            nr.locked_probs = *locked;
                        }
                        id = ctx.pending_rows.size();
                        ctx.pending_rows.push_back(std::move(nr));
                        ctx.pending_ids.emplace(std::make_pair(next.player, std::move(key)), id);
                    }
                }

                const std::vector<double> uniform_policy(options.size(), 1.0 / static_cast<double>(options.size()));
                const auto &policy = is_pending ? (ctx.pending_rows[id].locked ? ctx.pending_rows[id].locked_probs : uniform_policy) : rows_[id].profile;
                const auto old_recall = ctx.recall[next.player];
                const std::uint8_t old_pending = ctx.recall_is_pending[next.player];

                const auto follow = [&](std::size_t action) {
                    auto after = state;
                    game_.apply(after, next.player, options[action]);
                    ctx.recall[next.player] = {id, action};
                    ctx.recall_is_pending[next.player] = is_pending ? 1 : 0;
                    const auto val = visit_parallel(ctx, rng, snapshot_rows, after, next.player + 1, traverser, runout, depth + 1);
                    ctx.recall[next.player] = old_recall;
                    ctx.recall_is_pending[next.player] = old_pending;
                    return val;
                };

                if(next.player != traverser) return follow(sample_action(rng, policy));
                std::vector<double> values(options.size());
                const auto expected = external_action_values(policy.data(), values.data(), values.size(), follow);
                if(is_pending) {
                    if(!ctx.pending_rows[id].locked) {
                        auto &delta = ctx.pending_rows[id].regret_delta;
                        for(std::size_t a = 0; a < options.size(); ++a) delta[a] += values[a] - expected;
                    }
                } else if(!rows_[id].locked) {
                    auto &delta = ctx.existing_regret_deltas.try_emplace(id, options.size(), 0.0).first->second;
                    for(std::size_t a = 0; a < options.size(); ++a) delta[a] += values[a] - expected;
                }
                return expected;
            }

            Builder &game_;
            const SampleOptions &options_;
            Algorithm algorithm_;
            const UpdateRule &update_;
            Abstraction abstraction_;
            std::mt19937_64 random_;
            std::vector<NodeLock> prepared_locks_;
            std::deque<Row> rows_;
            std::map<std::pair<std::size_t, std::string>, std::size_t> ids_;
            std::vector<std::vector<long double>> cumulative_;
            std::vector<Card> private_deck_;
            std::vector<WeightedHand> uniform_hands_;
            std::size_t hole_count_ = 0;
            std::vector<OwnHistory> recall_;
            std::vector<std::size_t> active_players_;
            std::uint64_t iteration_ = 0;
            std::size_t traversals_ = 0;
            std::size_t visits_ = 0;
            std::size_t work_ = 0;
            std::size_t rejected_deals_ = 0;
        };

        std::vector<InformationSetLock> expand_poker_locks(const Config &config, const Game &game) {
            std::vector<InformationSetLock> expanded = {};
            for(const auto &lock: config.locks) {
                const auto norm_hand = normalize_lock_hand(config.variant, lock.hand);
                std::map<std::string, bool> seen_infoset;
                for(const auto &node: game.nodes) {
                    if(node.kind != NodeKind::decision || node.player != lock.player) continue;
                    const auto bar = node.information_set.find('|');
                    if(bar == std::string::npos) continue;
                    const auto hand_part = std::string_view(node.information_set).substr(0, bar);
                    const auto hist_part = std::string_view(node.information_set).substr(bar + 1);
                    if(hist_part != lock.public_history) continue;
                    if(norm_hand != "*" && hand_part != norm_hand) continue;
                    if(seen_infoset.emplace(node.information_set, true).second) { expanded.push_back({lock.player, node.information_set, lock.probabilities}); }
                }
                if(seen_infoset.empty()) { throw std::invalid_argument("node lock matched no reachable poker information set"); }
            }
            return expanded;
        }

    } // namespace

    detail::RiverTree detail::build_river_tree(const Config &config, const SolveOptions &options, std::size_t board_size) {
        if((config.variant != Variant::nlhe && config.variant != Variant::plo4 && config.variant != Variant::plo5) || config.board.size() != board_size || (config.utility && !config.rank_only_utility)) {
            throw std::invalid_argument("compact solver requires NLHE/PLO4/PLO5, the stated postflop board, and chip EV, rake, ICM or PKO utility");
        }
        return Builder(config, options, RangeMode::compact_postflop).compact_river();
    }

    Game build_game(const Config &config, const SolveOptions &limits) { return Builder(config, limits, RangeMode::full_explicit).build(); }

    ReplayResult replay_to_flop(const Config &config, const ForcedBets &forced, const std::vector<PublicAction> &actions, const std::vector<Card> &flop) {
        const SolveOptions defaults;
        return Builder(config, defaults, RangeMode::public_only).replay(forced, actions, flop);
    }

    ReplayResult replay_to_preflop_decision(const Config &config, const ForcedBets &forced, const std::vector<PublicAction> &actions, std::size_t expected_actor) {
        const SolveOptions defaults;
        return Builder(config, defaults, RangeMode::public_only).replay_preflop(forced, actions, expected_actor);
    }

    ReplayResult replay_trace(const Config &config, const ForcedBets &forced, const std::vector<ReplayStep> &steps, const ReplayStop &stop) {
        const SolveOptions defaults;
        return Builder(config, defaults, RangeMode::public_only).replay_multi(forced, steps, stop);
    }

    SampledResult solve_sampled(const Config &config, const SampleOptions &options) {
        const SolveOptions builder_options;
        Builder builder(config, builder_options, options.uniform_private_ranges ? RangeMode::public_only : RangeMode::full_explicit);
        return SampledTrainer(builder, options).run();
    }

    struct SampledSession::Impl {
        Config config;
        SampleOptions options;
        SolveOptions builder_options;
        Builder builder;
        SampledTrainer trainer;

        Impl(Config config_in, SampleOptions options_in)
            : config(std::move(config_in)), options(std::move(options_in)), builder(config, builder_options, options.uniform_private_ranges ? RangeMode::public_only : RangeMode::full_explicit), trainer(builder, options) {}
    };

    SampledSession::SampledSession(Config config, SampleOptions options): impl_(std::make_unique<Impl>(std::move(config), std::move(options))) {}
    SampledSession::~SampledSession() = default;
    void SampledSession::step(std::size_t iterations) { impl_->trainer.step(iterations); }
    SampledResult SampledSession::report_root(std::uint64_t evaluations) { return impl_->trainer.report_root(evaluations); }

    SolveResult solve(const Config &config, const SolveOptions &options) {
        if(options.iterations == 0 || options.threads == 0) { throw std::invalid_argument("thread and iteration counts must be positive"); }
        auto limits = options;
        if(!config.seats.empty()) { limits.max_nodes = std::min(limits.max_nodes, limits.max_work / config.seats.size() / limits.iterations); }
        std::vector<double> root_weight_factors;
        auto game = Builder(config, limits, RangeMode::full_explicit).build(&root_weight_factors);
        auto solve_opts = options;
        if(!config.locks.empty()) {
            auto poker_locks = expand_poker_locks(config, game);
            solve_opts.locks.insert(solve_opts.locks.end(), poker_locks.begin(), poker_locks.end());
        }
        return gto::detail::solve_with_deal_weights(game, solve_opts, root_weight_factors);
    }

} // namespace gto::poker
