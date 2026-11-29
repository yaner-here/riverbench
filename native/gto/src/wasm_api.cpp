#include <gto/c_api.h>
#include <gto/compact_river.hpp>
#include <gto/poker_sampled.hpp>
#include <gto/profiles.hpp>
#include <gto/replay.hpp>

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <cstdlib>
#include <iomanip>
#include <limits>
#include <memory>
#include <set>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>
#include <vector>

namespace {

using namespace gto::poker;

std::string g_last_error;
std::string g_output_buffer;
std::uint32_t g_next_session_id = 1;

void set_error(const std::exception& ex) {
    g_last_error = ex.what();
}

Variant to_variant(std::uint32_t code) {
    if (code == 0) return Variant::nlhe;
    if (code == 1) return Variant::plo4;
    if (code == 2) return Variant::plo5;
    throw std::invalid_argument("invalid variant code");
}

// ============================================================================
// Memory-backed .gto v1/v2 model parser for CompactSession
// ============================================================================

class MemoryInput {
public:
    explicit MemoryInput(std::string_view src) : stream_(std::string(src)) {}

    std::string word() {
        std::string result;
        if (!(stream_ >> std::setw(512) >> result) || result.size() >= 512) {
            throw std::invalid_argument("missing or oversized model token");
        }
        return result;
    }

    void expect(std::string_view key) {
        if (word() != key) throw std::invalid_argument("expected model field " + std::string(key));
    }

    bool consume(std::string_view key) {
        stream_ >> std::ws;
        if (stream_.eof()) return false;
        const auto pos = stream_.tellg();
        if (word() == key) return true;
        stream_.seekg(pos);
        return false;
    }

    template <class T>
    T integer(std::string_view label) {
        static_assert(std::is_integral_v<T>);
        const auto text = word();
        T result{};
        const auto parsed = std::from_chars(text.data(), text.data() + text.size(), result);
        if (parsed.ec != std::errc{} || parsed.ptr != text.data() + text.size()) {
            throw std::invalid_argument("invalid integer for " + std::string(label));
        }
        return result;
    }

    std::size_t count(std::string_view label, std::size_t maximum) {
        const auto result = integer<std::size_t>(label);
        if (result > maximum) throw std::length_error(std::string(label) + " count exceeds limit");
        return result;
    }

    double real(std::string_view label) {
        const auto text = word();
        std::size_t used = 0;
        const auto value = std::stod(text, &used);
        if (used != text.size()) throw std::invalid_argument("invalid number for " + std::string(label));
        return value;
    }

    bool flag(std::string_view label) { return count(label, 1) == 1; }

    std::vector<Card> cards(std::size_t n) {
        std::vector<Card> out;
        out.reserve(n);
        for (std::size_t i = 0; i < n; ++i) out.push_back(parse_card(word()));
        return out;
    }

    void end() {
        if (!(stream_ >> std::ws).eof()) throw std::invalid_argument("unexpected trailing model input");
    }

private:
    std::istringstream stream_;
};

struct ParsedModel {
    unsigned version = 2;
    std::string profile_id;
    unsigned depth = 0;
    Chips chips_per_bb = 1;
    std::string utility;
    double prize_pool = 0;
    Config config;
    gto::SolveOptions options;
};

Variant parse_variant_name(std::string_view name) {
    if (name == "nlhe") return Variant::nlhe;
    if (name == "plo4") return Variant::plo4;
    if (name == "plo5") return Variant::plo5;
    throw std::invalid_argument("unknown poker variant");
}

std::string_view variant_name(Variant v) {
    if (v == Variant::plo4) return "plo4";
    if (v == Variant::plo5) return "plo5";
    return "nlhe";
}

UtilityKind parse_utility_kind(std::string_view name) {
    if (name == "chip_ev") return UtilityKind::chip_ev;
    if (name == "icm") return UtilityKind::icm;
    if (name == "pko") return UtilityKind::pko;
    if (name == "chip_ev_pko") return UtilityKind::chip_ev_pko;
    throw std::invalid_argument("unknown terminal utility");
}

gto::Algorithm parse_algorithm_name(std::string_view name) {
    if (name == "vanilla") return gto::Algorithm::vanilla;
    if (name == "cfr_plus" || name == "cfr+") return gto::Algorithm::cfr_plus;
    if (name == "dcfr") return gto::Algorithm::dcfr;
    throw std::invalid_argument("unknown CFR algorithm");
}

std::string_view algorithm_name(gto::Algorithm a) {
    if (a == gto::Algorithm::cfr_plus) return "cfr_plus";
    if (a == gto::Algorithm::dcfr) return "dcfr";
    return "vanilla";
}

RaiseSize load_size(MemoryInput& input) {
    const auto kind = input.word();
    if (kind == "to") return {RaiseKind::to, input.integer<Chips>("raise-to")};
    if (kind == "pot") return {RaiseKind::pot_fraction, 0, input.real("pot fraction")};
    if (kind == "allin") return {RaiseKind::all_in};
    throw std::invalid_argument("unknown raise size");
}

std::optional<std::vector<RaiseSize>> load_optional_sizes(MemoryInput& input, std::string_view key) {
    input.expect(key);
    if (!input.flag(std::string(key) + " specified")) return std::nullopt;
    const auto n = input.count(key, 256);
    std::vector<RaiseSize> list;
    list.reserve(n);
    for (std::size_t i = 0; i < n; ++i) list.push_back(load_size(input));
    return list;
}

ParsedModel parse_model_text(std::string_view src) {
    MemoryInput input(src);
    ParsedModel model{};
    auto& config = model.config;
    const auto header = input.word();
    if (header == "river-gto-v1") model.version = 1;
    else if (header == "river-gto-v2") model.version = 2;
    else throw std::invalid_argument("expected river-gto-v1 or river-gto-v2 model header");

    input.expect("mode");
    model.profile_id = input.word();
    model.depth = input.integer<unsigned>("depth");
    model.chips_per_bb = input.integer<Chips>("chips per big blind");
    input.expect("variant");
    config.variant = parse_variant_name(input.word());
    input.expect("utility");
    model.utility = input.word();
    const auto kind = parse_utility_kind(model.utility);
    input.expect("limits");
    model.options.iterations = input.integer<std::size_t>("iterations");
    model.options.threads = input.integer<std::size_t>("threads");
    model.options.max_nodes = input.integer<std::size_t>("max nodes");
    model.options.max_work = input.integer<std::size_t>("max work");
    model.options.max_depth = input.integer<std::size_t>("max depth");
    config.max_range_combinations = input.count("range combinations", 3'000'000);
    if (model.version >= 2) {
        input.expect("algorithm");
        model.options.algorithm = parse_algorithm_name(input.word());
    }
    input.expect("state");
    config.first_to_act = input.integer<std::size_t>("first actor");
    config.postflop_first = input.integer<std::size_t>("postflop first actor");
    config.odd_chip_first = input.integer<std::size_t>("odd chip first seat");
    config.minimum_bet = input.integer<Chips>("minimum bet");
    config.current_bet = input.integer<Chips>("current bet");
    config.last_full_raise = input.integer<Chips>("last full raise");
    config.dead_pot = input.integer<Chips>("dead pot");
    config.allow_limp = input.flag("allow limp");
    config.allow_cold_call = input.flag("allow cold call");
    if (model.version >= 2) {
        config.initial_street_raises = input.count("initial street raises", 256);
    }
    input.expect("straddle");
    const auto straddle_seat = input.integer<int>("straddle seat");
    const auto straddle_chips = input.integer<Chips>("straddle amount");
    if (straddle_seat >= 0) config.live_straddle = std::make_pair(static_cast<std::size_t>(straddle_seat), straddle_chips);
    else if (straddle_seat != -1 || straddle_chips != 0) throw std::invalid_argument("invalid absent straddle");
    input.expect("rake");
    if (input.flag("rake present")) {
        config.rake = CashRake{input.real("rake fraction"), input.integer<Chips>("rake cap"), input.flag("no flop no drop")};
    }
    input.expect("board");
    config.board = input.cards(input.count("board", 5));
    input.expect("deck");
    config.runout_deck = input.cards(input.count("deck", 52));

    input.expect("seats");
    const auto seats = input.count("seat", 10);
    const auto hole = config.variant == Variant::nlhe ? 2u : config.variant == Variant::plo4 ? 4u : 5u;
    for (std::size_t p = 0; p < seats; ++p) {
        input.expect("seat");
        Seat seat;
        seat.stack = input.integer<Chips>("stack");
        seat.committed = input.integer<Chips>("committed");
        seat.street_committed = input.integer<Chips>("street committed");
        seat.dead_committed = input.integer<Chips>("dead committed");
        seat.folded = input.flag("folded");
        const auto acted = input.integer<Chips>("last acted price");
        if (acted < -1) throw std::invalid_argument("last acted price must be -1 or nonnegative");
        if (acted >= 0) seat.last_acted_bet = acted;
        const auto hand_count = input.count("hand", config.max_range_combinations);
        seat.range.reserve(hand_count);
        for (std::size_t i = 0; i < hand_count; ++i) {
            input.expect("hand");
            const auto weight = input.real("hand weight");
            seat.range.push_back({input.cards(hole), weight});
        }
        config.seats.push_back(std::move(seat));
    }

    if (model.version == 1) {
        for (std::size_t street = 0; street < config.raises.size(); ++street) {
            input.expect("raises");
            if (input.count("street", 3) != street) throw std::invalid_argument("raises streets must be ordered 0..3");
            const auto cnt = input.count("raise", 256);
            for (std::size_t i = 0; i < cnt; ++i) config.raises[street].push_back(load_size(input));
        }
    } else {
        for (std::size_t street = 0; street < config.street_sizing.size(); ++street) {
            input.expect("street_tree");
            if (input.count("street", 3) != street) throw std::invalid_argument("street_tree must be ordered 0..3");
            input.expect("max_raises");
            const auto cap = input.integer<std::int64_t>("max raises");
            if (cap < -1) throw std::invalid_argument("max_raises must be -1 or nonnegative");
            if (cap >= 0) config.street_sizing[street].max_raises = static_cast<std::size_t>(cap);
            config.street_sizing[street].bets = load_optional_sizes(input, "bets");
            config.street_sizing[street].oop_bets = load_optional_sizes(input, "oop_bets");
            config.street_sizing[street].ip_bets = load_optional_sizes(input, "ip_bets");
            config.street_sizing[street].raises = load_optional_sizes(input, "raises");
            config.street_sizing[street].oop_raises = load_optional_sizes(input, "oop_raises");
            config.street_sizing[street].ip_raises = load_optional_sizes(input, "ip_raises");
        }
        input.expect("locks");
        const auto lock_count = input.count("lock", 4096);
        for (std::size_t i = 0; i < lock_count; ++i) {
            input.expect("lock");
            NodeLock lock;
            lock.player = input.count("lock player", 9);
            lock.hand = input.word();
            const auto hist = input.word();
            lock.public_history = hist == "-" ? std::string{} : hist;
            const auto prob_count = input.count("lock probability", 256);
            if (prob_count == 0) throw std::invalid_argument("lock requires at least one probability");
            for (std::size_t a = 0; a < prob_count; ++a) lock.probabilities.push_back(input.real("lock probability"));
            config.locks.push_back(std::move(lock));
        }
    }

    if (model.version >= 2 && input.consume("preflop_sizes")) {
        const auto count = input.count("preflop size override", 4096);
        for (std::size_t i = 0; i < count; ++i) {
            input.expect("preflop_size");
            auto history = input.word();
            if (history == "-") history.clear();
            const auto size_count = input.count("preflop size", 256);
            auto [entry, inserted] = config.preflop_sizes.try_emplace(std::move(history));
            if (!inserted) throw std::invalid_argument("duplicate preflop size history");
            for (std::size_t s = 0; s < size_count; ++s) entry->second.push_back(load_size(input));
        }
    }

    std::optional<Tournament> tournament;
    if (kind != UtilityKind::chip_ev) {
        Tournament t;
        if (kind != UtilityKind::chip_ev_pko) {
            input.expect("prizes");
            const auto prizes = input.count("prize", 16);
            for (std::size_t i = 0; i < prizes; ++i) {
                t.prizes.push_back(input.real("prize"));
                model.prize_pool += t.prizes.back();
            }
            input.expect("outside");
            const auto outside = input.count("outside stack", 10000);
            for (std::size_t i = 0; i < outside; ++i) t.off_table_stacks.push_back(input.integer<Chips>("outside stack"));
        }
        if (kind == UtilityKind::pko || kind == UtilityKind::chip_ev_pko) {
            input.expect("bounties");
            Bounties b;
            b.cash_fraction = input.real("bounty cash fraction");
            b.progressive_factor = input.real("bounty progressive valuation");
            for (std::size_t i = 0; i < seats; ++i) b.values.push_back(input.real("head bounty"));
            t.bounties = std::move(b);
        }
        tournament = std::move(t);
    }
    input.end();

    if (model.profile_id == "custom") {
        if (model.depth != 0 || model.chips_per_bb != config.minimum_bet || (tournament && config.rake)) {
            throw std::invalid_argument("custom mode requires depth 0, matching minimum bet and BB unit, and compatible utility");
        }
        if (kind == UtilityKind::chip_ev_pko) {
            if (!tournament || !tournament->bounties) throw std::invalid_argument("custom chip_ev_pko requires bounties");
            attach_chip_ev_pko_utility(config, std::move(*tournament->bounties));
        } else if (tournament) {
            attach_tournament_utility(config, std::move(*tournament));
        } else {
            config.rank_only_utility = true;
        }
    } else {
        config = bind_profile(config, {model.profile_id, model.depth, model.chips_per_bb, kind, std::move(tournament)});
    }
    return model;
}

void write_strategy_row(std::ostream& os, const gto::StrategyRow& row, const gto::InformationSetEvaluation& rep) {
    os << "{\"player\":" << row.player
       << ",\"information_set\":" << std::quoted(row.information_set)
       << ",\"actions\":[";
    for (std::size_t a = 0; a < row.actions.size(); ++a) {
        if (a > 0) os << ',';
        os << std::quoted(row.actions[a]);
    }
    os << "],\"probabilities\":[";
    for (std::size_t a = 0; a < row.probabilities.size(); ++a) {
        if (a > 0) os << ',';
        os << row.probabilities[a];
    }
    os << "],\"reach\":" << rep.reach
       << ",\"counterfactual_reach\":" << rep.counterfactual_reach
       << ",\"action_evs\":[";
    for (std::size_t a = 0; a < rep.action_evs.size(); ++a) {
        if (a > 0) os << ',';
        if (rep.action_evs[a]) os << *rep.action_evs[a];
        else os << "null";
    }
    os << ']';
    if (rep.equity) os << ",\"equity\":" << *rep.equity;
    os << '}';
}

std::string serialize_compact_result(const ParsedModel& model, const CompactRiverResult& compact) {
    std::ostringstream os;
    os << std::setprecision(std::numeric_limits<double>::max_digits10);
    const auto bsz = model.config.board.size();
    const auto schema = bsz == 3 ? "river-gto-compact-flop/v1"
        : bsz == 4 ? "river-gto-compact-turn/v1" : "river-gto-compact-river/v1";
    const auto& result = compact.solution;
    os << "{\"schema\":" << std::quoted(schema)
       << ",\"public_nodes\":" << compact.public_nodes
       << ",\"compatible_deals\":" << compact.compatible_deals
       << ",\"supported_hands\":[" << compact.supported_hands[0] << ',' << compact.supported_hands[1] << ']';
    if (model.options.compress_runouts) {
        os << ",\"compressed_turn_orbits\":" << compact.compressed_turn_orbits
           << ",\"compressed_river_orbits\":" << compact.compressed_river_orbits;
    }
    os << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant)))
       << ",\"chips_per_bb\":" << model.chips_per_bb
       << ",\"algorithm\":" << std::quoted(std::string(algorithm_name(model.options.algorithm)))
       << ",\"iterations\":" << model.options.iterations
       << ",\"nodes\":" << result.nodes
       << ",\"nash_conv\":" << result.evaluation.nash_conv
       << ",\"constrained_nash_conv\":" << result.evaluation.constrained_nash_conv
       << ",\"locked_information_sets\":" << result.evaluation.locked_information_sets
       << ",\"expected_utilities\":[";
    for (std::size_t i = 0; i < result.evaluation.utilities.size(); ++i) {
        if (i > 0) os << ',';
        os << result.evaluation.utilities[i];
    }
    os << "],\"strategy\":[";
    for (std::size_t idx = 0; idx < result.strategy.size(); ++idx) {
        if (idx > 0) os << ',';
        write_strategy_row(os, result.strategy[idx], result.evaluation.information_sets[idx]);
    }
    os << "]}";
    return os.str();
}

void apply_replay_snapshot(Config& config, const ReplayResult& replay) {
    config.board = replay.board;
    config.first_to_act = replay.first_to_act;
    config.current_bet = replay.current_bet;
    config.last_full_raise = replay.last_full_raise;
    config.initial_street_raises = replay.initial_street_raises;
    for (std::size_t i = 0; i < replay.seats.size(); ++i) {
        const auto& state = replay.seats[i];
        auto& seat = config.seats[i];
        seat.stack = state.stack;
        seat.committed = state.committed;
        seat.street_committed = state.street_committed;
        seat.dead_committed = state.dead_committed;
        seat.folded = state.folded;
        seat.last_acted_bet = state.last_acted_bet;
    }
}

struct LivePreflopSession {
    ReplayResult replay;
    Chips chips_per_bb;
    double prize_pool;
    bool terminal_decision;
    bool cfr_plus;
    std::uint64_t iterations;
    SampledSession trainer;
};

std::unordered_map<std::uint32_t, std::unique_ptr<LivePreflopSession>> g_live_preflop_sessions;

struct CompactSessionEntry {
    ParsedModel model;
    CompactSession session;
};

std::unordered_map<std::uint32_t, std::unique_ptr<CompactSessionEntry>> g_compact_sessions;

// ============================================================================
// Fast Single-Street / Multiway / Preflop CFR+ Session (NLHE / PLO4 / PLO5)
// ============================================================================

struct FastTreeNode {
    int actor = -1;          // -1 = terminal, 0 = Hero, 1 = Villain
    int terminal_kind = 0;   // 0 = none, 1 = fold, 2 = showdown
    int winner = -1;
    int multiway_scale = 0;  // 0 = none, 1 = vil_vs_bet, 2 = vil_after_check
    double inv0 = 0.0;
    double inv1 = 0.0;
    std::vector<int> children;
    std::size_t nk = 0;
    std::size_t H = 0;
    std::vector<double> p;
    std::vector<double> eff_p;
    std::vector<double> reg;
    std::vector<double> delta;
    std::vector<double> avg;
};

class FastStreetSession {
public:
    Variant variant;
    std::size_t hole_count;
    double pot;
    std::uint32_t num_opponents;
    std::uint32_t iterations;
    std::uint32_t draws_needed;
    std::vector<Card> board;
    std::vector<Card> runout_boards; // num_runouts * 5
    std::uint32_t num_runouts;
    std::vector<Card> remaining_deck;
    std::vector<Card> hero_cards;    // H * hole_count
    std::uint32_t hero_count;
    std::vector<double> vil_weights; // V
    std::vector<Card> vil_cards;     // V * hole_count
    std::uint32_t vil_count;
    std::vector<int> aa;
    std::vector<int> bb;
    std::vector<double> ww;
    std::uint32_t M;
    std::vector<FastTreeNode> nodes;
    std::vector<std::uint8_t> root_locked_mask;
    std::vector<double> root_locked_probs;
    int first_agg_child_idx;

    std::vector<double> pair_wins;
    std::vector<double> pair_counts;
    std::vector<float> pair_eq;
    std::vector<float> mw_check_eq;
    std::vector<float> mw_called_eq;
    std::vector<double> raw_hero_eq;
    std::vector<double> hero_eq_vs_vil;
    std::vector<std::int64_t> h_scores;
    std::vector<std::int64_t> v_scores;
    std::vector<double> vals_buf;
    std::vector<double> reach0_buf;
    std::vector<double> reach1_buf;

    std::uint32_t completed_runouts = 0;
    bool equities_finalized = false;
    std::uint32_t completed_cfr = 0;

    std::int32_t step_runouts(std::uint32_t batch) {
        const std::uint32_t target = std::min(num_runouts, completed_runouts + batch);
        std::vector<Card> board5(5);
        std::vector<Card> hand_buf(hole_count);
        while (completed_runouts < target) {
            const std::size_t r_off = static_cast<std::size_t>(completed_runouts) * 5;
            for (std::size_t k = 0; k < 5; ++k) board5[k] = runout_boards[r_off + k];
            std::uint64_t extra_mask = 0;
            const std::size_t b_start = 5 - draws_needed;
            for (std::size_t k = b_start; k < 5; ++k) {
                extra_mask |= (std::uint64_t{1} << board5[k]);
            }

            for (std::uint32_t i = 0; i < hero_count; ++i) {
                std::uint64_t h_mask = 0;
                for (std::size_t c = 0; c < hole_count; ++c) {
                    const Card card = hero_cards[i * hole_count + c];
                    hand_buf[c] = card;
                    h_mask |= (std::uint64_t{1} << card);
                }
                if (draws_needed > 0 && (h_mask & extra_mask) != 0) {
                    h_scores[i] = -1;
                } else {
                    h_scores[i] = static_cast<std::int64_t>(rank_hand(variant, hand_buf, board5));
                }
            }

            for (std::uint32_t j = 0; j < vil_count; ++j) {
                std::uint64_t v_mask = 0;
                for (std::size_t c = 0; c < hole_count; ++c) {
                    const Card card = vil_cards[j * hole_count + c];
                    hand_buf[c] = card;
                    v_mask |= (std::uint64_t{1} << card);
                }
                if (draws_needed > 0 && (v_mask & extra_mask) != 0) {
                    v_scores[j] = -1;
                } else {
                    v_scores[j] = static_cast<std::int64_t>(rank_hand(variant, hand_buf, board5));
                }
            }

            for (std::uint32_t m = 0; m < M; ++m) {
                const auto hs = h_scores[aa[m]];
                if (hs < 0) continue;
                const auto vs = v_scores[bb[m]];
                if (vs < 0) continue;
                pair_wins[m] += hs > vs ? 1.0 : (hs == vs ? 0.5 : 0.0);
                pair_counts[m] += 1.0;
            }
            ++completed_runouts;
        }
        if (completed_runouts >= num_runouts && !equities_finalized) {
            finalize_equities();
        }
        return static_cast<std::int32_t>(completed_runouts);
    }

    void finalize_equities() {
        equities_finalized = true;
        std::vector<double> hero_w(hero_count, 0.0);
        std::vector<double> hero_win_sum(hero_count, 0.0);
        std::vector<Card> h_hand(hole_count), v_hand(hole_count), board5(5);

        for (std::uint32_t m = 0; m < M; ++m) {
            double eq = 0.5;
            if (pair_counts[m] > 0) {
                eq = pair_wins[m] / pair_counts[m];
            } else if (draws_needed > 0) {
                std::uint64_t used = 0;
                for (std::size_t c = 0; c < hole_count; ++c) {
                    h_hand[c] = hero_cards[aa[m] * hole_count + c];
                    v_hand[c] = vil_cards[bb[m] * hole_count + c];
                    used |= (std::uint64_t{1} << h_hand[c]) | (std::uint64_t{1} << v_hand[c]);
                }
                // Only run fallback if h_hand and v_hand don't collide with each other
                bool self_clash = false;
                std::uint64_t hm = 0;
                for (const auto c : h_hand) hm |= (std::uint64_t{1} << c);
                for (const auto c : v_hand) if (hm & (std::uint64_t{1} << c)) self_clash = true;

                if (!self_clash) {
                    std::vector<Card> live;
                    for (const auto c : remaining_deck) {
                        if ((used & (std::uint64_t{1} << c)) == 0) live.push_back(c);
                    }
                    if (live.size() >= draws_needed) {
                        double w_acc = 0.0;
                        int cnt = 0;
                        const std::size_t step = std::max<std::size_t>(1, (live.size() - draws_needed) / 8);
                        for (std::size_t idx = 0; idx + draws_needed <= live.size() && cnt < 8; idx += step) {
                            for (std::size_t b = 0; b < board.size(); ++b) board5[b] = board[b];
                            for (std::size_t d = 0; d < draws_needed; ++d) board5[board.size() + d] = live[idx + d];
                            const auto hs = rank_hand(variant, h_hand, board5);
                            const auto vs = rank_hand(variant, v_hand, board5);
                            w_acc += hs > vs ? 1.0 : (hs == vs ? 0.5 : 0.0);
                            ++cnt;
                        }
                        if (cnt > 0) eq = w_acc / cnt;
                    }
                }
            }
            pair_eq[m] = static_cast<float>(eq);
            const int i = aa[m];
            hero_w[i] += ww[m];
            hero_win_sum[i] += ww[m] * eq;
        }

        for (std::uint32_t i = 0; i < hero_count; ++i) {
            const double raw = hero_w[i] > 0 ? hero_win_sum[i] / hero_w[i] : 0.5;
            raw_hero_eq[i] = raw;
            hero_eq_vs_vil[i] = num_opponents > 1 ? std::pow(raw, static_cast<int>(num_opponents)) : raw;
        }

        for (std::uint32_t m = 0; m < M; ++m) {
            const float eq = pair_eq[m];
            if (num_opponents > 1) {
                const int i = aa[m];
                const double other_factor = std::pow(std::max(0.0, raw_hero_eq[i]), static_cast<int>(num_opponents - 1));
                const float mw_eq = static_cast<float>(eq * other_factor);
                mw_check_eq[m] = mw_eq;
                mw_called_eq[m] = mw_eq;
            } else {
                mw_check_eq[m] = eq;
                mw_called_eq[m] = eq;
            }
        }
    }

    double terminal_hero_utility(const FastTreeNode& n, std::uint32_t m) const {
        if (n.terminal_kind == 1) {
            return n.winner == 0 ? pot + n.inv1 : -n.inv0;
        }
        const double inv = n.inv0;
        const double eq = inv == 0.0 ? mw_check_eq[m] : mw_called_eq[m];
        return eq * (pot + 2.0 * inv) - inv;
    }

    void sync_node_effective_probs(FastTreeNode& n) const {
        if (num_opponents <= 1 || n.multiway_scale == 0) {
            n.eff_p = n.p;
            return;
        }
        for (std::size_t h = 0; h < n.H; ++h) {
            const std::size_t start = h * n.nk;
            const double p0 = n.p[start];
            const double p0_all = std::pow(p0, static_cast<int>(num_opponents));
            n.eff_p[start] = p0_all;
            const double rem_orig = 1.0 - p0;
            const double rem_new = 1.0 - p0_all;
            if (rem_orig > 1e-9) {
                const double scale = rem_new / rem_orig;
                for (std::size_t k = 1; k < n.nk; ++k) n.eff_p[start + k] = n.p[start + k] * scale;
            } else {
                for (std::size_t k = 1; k < n.nk; ++k) n.eff_p[start + k] = (k == 1 ? rem_new : 0.0);
            }
        }
    }

    void update_current_strategies() {
        for (std::size_t ni = 0; ni < nodes.size(); ++ni) {
            auto& n = nodes[ni];
            if (n.actor < 0) continue;
            std::fill(n.delta.begin(), n.delta.end(), 0.0);
            const bool is_root_hero = (ni == 0 && n.actor == 0);
            const double uniform = 1.0 / static_cast<double>(n.nk);
            for (std::size_t h = 0; h < n.H; ++h) {
                const std::size_t base = h * n.nk;
                if (is_root_hero && root_locked_mask[h]) {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[base + k] = root_locked_probs[base + k];
                    continue;
                }
                double r_sum = 0.0;
                for (std::size_t k = 0; k < n.nk; ++k) r_sum += n.reg[base + k];
                if (r_sum > 0.0) {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[base + k] = n.reg[base + k] / r_sum;
                } else {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[base + k] = uniform;
                }
            }
            sync_node_effective_probs(n);
        }
    }

    std::int32_t step_cfr(std::uint32_t batch) {
        if (!equities_finalized) step_runouts(num_runouts - completed_runouts);
        const std::uint32_t target = std::min(iterations, completed_cfr + batch);
        const std::size_t L = nodes.size();

        while (completed_cfr < target) {
            const double t = static_cast<double>(++completed_cfr);
            update_current_strategies();

            for (std::uint32_t m = 0; m < M; ++m) {
                const int i = aa[m];
                const int j = bb[m];
                const double w = ww[m];

                for (std::size_t r = L; r > 0; --r) {
                    const std::size_t ni = r - 1;
                    const auto& n = nodes[ni];
                    if (n.actor < 0) {
                        vals_buf[ni] = terminal_hero_utility(n, m);
                        continue;
                    }
                    const std::size_t start = static_cast<std::size_t>(n.actor == 0 ? i : j) * n.nk;
                    double v = 0.0;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        v += n.eff_p[start + k] * vals_buf[n.children[k]];
                    }
                    vals_buf[ni] = v;
                }

                std::fill(reach0_buf.begin() + 1, reach0_buf.end(), 0.0);
                std::fill(reach1_buf.begin() + 1, reach1_buf.end(), 0.0);
                reach0_buf[0] = 1.0;
                reach1_buf[0] = 1.0;

                for (std::size_t ni = 0; ni < L; ++ni) {
                    auto& n = nodes[ni];
                    if (n.actor < 0) continue;
                    const double r0 = reach0_buf[ni];
                    const double r1 = reach1_buf[ni];
                    if (r0 == 0.0 && r1 == 0.0) continue;

                    const int h = n.actor == 0 ? i : j;
                    const std::size_t start = static_cast<std::size_t>(h) * n.nk;
                    const bool is_locked_root = (ni == 0 && n.actor == 0 && root_locked_mask[h]);
                    const double cf_weight = n.actor == 0 ? w * r1 : -w * r0;
                    const double own_weight = (n.actor == 0 ? r0 : r1) * w * t;
                    const double node_val = vals_buf[ni];

                    if (n.actor == 0) {
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            const int child = n.children[k];
                            reach0_buf[child] += r0 * n.eff_p[start + k];
                            reach1_buf[child] += r1;
                            if (!is_locked_root) n.delta[start + k] += cf_weight * (vals_buf[child] - node_val);
                            n.avg[start + k] += own_weight * n.p[start + k];
                        }
                    } else {
                        for (std::size_t k = 0; k < n.nk; ++k) {
                            const int child = n.children[k];
                            reach0_buf[child] += r0;
                            reach1_buf[child] += r1 * n.eff_p[start + k];
                            n.delta[start + k] += cf_weight * (vals_buf[child] - node_val);
                            n.avg[start + k] += own_weight * n.p[start + k];
                        }
                    }
                }
            }

            for (auto& n : nodes) {
                if (n.actor < 0) continue;
                for (std::size_t idx = 0; idx < n.reg.size(); ++idx) {
                    n.reg[idx] = std::max(0.0, n.reg[idx] + n.delta[idx]);
                }
            }
        }
        return static_cast<std::int32_t>(completed_cfr);
    }

    double compute_br_gain(int target, double profile_hero_value) const {
        const std::size_t L = nodes.size();
        std::vector<double> vs(L * M, 0.0);
        std::vector<double> opp_reach(L * M, 0.0);
        for (std::uint32_t m = 0; m < M; ++m) opp_reach[m] = 1.0;

        for (std::size_t ni = 0; ni < L; ++ni) {
            const auto& n = nodes[ni];
            if (n.actor < 0) continue;
            const std::size_t base_ni = ni * M;
            for (std::uint32_t m = 0; m < M; ++m) {
                const double r = opp_reach[base_ni + m];
                if (r == 0.0) continue;
                if (n.actor == target) {
                    for (std::size_t k = 0; k < n.nk; ++k) opp_reach[static_cast<std::size_t>(n.children[k]) * M + m] += r;
                } else {
                    const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? aa[m] : bb[m]) * n.nk;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        opp_reach[static_cast<std::size_t>(n.children[k]) * M + m] += r * n.eff_p[st + k];
                    }
                }
            }
        }

        for (std::size_t r = L; r > 0; --r) {
            const std::size_t ni = r - 1;
            const auto& n = nodes[ni];
            const std::size_t base_ni = ni * M;
            if (n.actor < 0) {
                for (std::uint32_t m = 0; m < M; ++m) {
                    const double hero_u = terminal_hero_utility(n, m);
                    vs[base_ni + m] = target == 0 ? hero_u : pot - hero_u;
                }
                continue;
            }
            if (n.actor != target) {
                for (std::uint32_t m = 0; m < M; ++m) {
                    const std::size_t st = static_cast<std::size_t>(n.actor == 0 ? aa[m] : bb[m]) * n.nk;
                    double val = 0.0;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        val += n.eff_p[st + k] * vs[static_cast<std::size_t>(n.children[k]) * M + m];
                    }
                    vs[base_ni + m] = val;
                }
                continue;
            }

            std::vector<double> cf(n.H * n.nk, 0.0);
            std::vector<std::size_t> pick(n.H, 0);
            for (std::uint32_t m = 0; m < M; ++m) {
                const int h = target == 0 ? aa[m] : bb[m];
                const double weight = ww[m] * opp_reach[base_ni + m];
                const std::size_t st = static_cast<std::size_t>(h) * n.nk;
                for (std::size_t k = 0; k < n.nk; ++k) {
                    cf[st + k] += weight * vs[static_cast<std::size_t>(n.children[k]) * M + m];
                }
            }
            for (std::size_t h = 0; h < n.H; ++h) {
                const std::size_t st = h * n.nk;
                std::size_t best_k = 0;
                for (std::size_t k = 1; k < n.nk; ++k) {
                    if (cf[st + k] > cf[st + best_k]) best_k = k;
                }
                pick[h] = best_k;
            }

            const bool is_root_hero = (ni == 0 && target == 0);
            for (std::uint32_t m = 0; m < M; ++m) {
                const int h = target == 0 ? aa[m] : bb[m];
                if (is_root_hero && root_locked_mask[h]) {
                    const std::size_t st = static_cast<std::size_t>(h) * n.nk;
                    double val = 0.0;
                    for (std::size_t k = 0; k < n.nk; ++k) {
                        val += root_locked_probs[st + k] * vs[static_cast<std::size_t>(n.children[k]) * M + m];
                    }
                    vs[base_ni + m] = val;
                } else {
                    vs[base_ni + m] = vs[static_cast<std::size_t>(n.children[pick[h]]) * M + m];
                }
            }
        }

        double br_val = 0.0;
        for (std::uint32_t m = 0; m < M; ++m) br_val += ww[m] * vs[m];
        const double profile_val = target == 0 ? profile_hero_value : pot - profile_hero_value;
        return std::max(0.0, br_val - profile_val);
    }

    void finalize(
        double* out_root_probs,
        double* out_root_action_evs,
        double* out_hero_eq,
        double* out_hero_cf_reach,
        double* out_hero_blocked_vil_fold,
        double* out_vil_fold_prob,
        double* out_scalars
    ) {
        if (completed_cfr < iterations) step_cfr(iterations - completed_cfr);
        const std::size_t L = nodes.size();

        for (std::size_t ni = 0; ni < L; ++ni) {
            auto& n = nodes[ni];
            if (n.actor < 0) continue;
            const bool is_root_hero = (ni == 0 && n.actor == 0);
            const double uniform = 1.0 / static_cast<double>(n.nk);
            for (std::size_t h = 0; h < n.H; ++h) {
                const std::size_t start = h * n.nk;
                if (is_root_hero && root_locked_mask[h]) {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[start + k] = root_locked_probs[start + k];
                    continue;
                }
                double sum = 0.0;
                for (std::size_t k = 0; k < n.nk; ++k) sum += n.avg[start + k];
                if (sum > 0.0) {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[start + k] = n.avg[start + k] / sum;
                } else {
                    for (std::size_t k = 0; k < n.nk; ++k) n.p[start + k] = uniform;
                }
            }
            sync_node_effective_probs(n);
        }

        const auto& root_node = nodes[0];
        const std::size_t K = root_node.nk;
        for (std::size_t idx = 0; idx < hero_count * K; ++idx) {
            out_root_probs[idx] = root_node.p[idx];
            out_root_action_evs[idx] = 0.0;
        }
        for (std::uint32_t h = 0; h < hero_count; ++h) {
            out_hero_eq[h] = hero_eq_vs_vil[h];
            out_hero_cf_reach[h] = 0.0;
            out_hero_blocked_vil_fold[h] = 0.0;
        }

        const FastTreeNode* vil_resp_node =
            (first_agg_child_idx >= 0 &&
             static_cast<std::size_t>(first_agg_child_idx) < K &&
             nodes[root_node.children[first_agg_child_idx]].actor == 1)
                ? &nodes[root_node.children[first_agg_child_idx]]
                : nullptr;

        double total_vil_w = 0.0;
        double avg_vil_fold = 0.0;
        for (std::uint32_t j = 0; j < vil_count; ++j) {
            const double fp = vil_resp_node ? vil_resp_node->eff_p[static_cast<std::size_t>(j) * vil_resp_node->nk] : 0.0;
            out_vil_fold_prob[j] = fp;
            total_vil_w += vil_weights[j];
            avg_vil_fold += vil_weights[j] * fp;
        }
        avg_vil_fold = total_vil_w > 0.0 ? avg_vil_fold / total_vil_w : 0.0;

        double profile_hero_value = 0.0;
        for (std::uint32_t m = 0; m < M; ++m) {
            const int i = aa[m];
            const int j = bb[m];
            const double w = ww[m];

            for (std::size_t r = L; r > 0; --r) {
                const std::size_t ni = r - 1;
                const auto& n = nodes[ni];
                if (n.actor < 0) {
                    vals_buf[ni] = terminal_hero_utility(n, m);
                    continue;
                }
                const std::size_t start = static_cast<std::size_t>(n.actor == 0 ? i : j) * n.nk;
                double v = 0.0;
                for (std::size_t k = 0; k < n.nk; ++k) v += n.eff_p[start + k] * vals_buf[n.children[k]];
                vals_buf[ni] = v;
            }

            profile_hero_value += w * vals_buf[0];
            out_hero_cf_reach[i] += w;
            out_hero_blocked_vil_fold[i] += w * out_vil_fold_prob[j];
            const std::size_t base = static_cast<std::size_t>(i) * K;
            for (std::size_t k = 0; k < K; ++k) {
                out_root_action_evs[base + k] += w * vals_buf[root_node.children[k]];
            }
        }

        const double nash_conv_bb = compute_br_gain(0, profile_hero_value) + compute_br_gain(1, profile_hero_value);
        out_scalars[0] = profile_hero_value;
        out_scalars[1] = nash_conv_bb;
        out_scalars[2] = avg_vil_fold;
    }
};

std::unordered_map<std::uint32_t, std::unique_ptr<FastStreetSession>> g_fast_sessions;

}  // namespace

// ============================================================================
// Extern "C" Exports
// ============================================================================

extern "C" {

void* gto_alloc(std::uint32_t bytes) {
    return std::malloc(bytes == 0 ? 1 : bytes);
}

void gto_free(void* ptr) {
    std::free(ptr);
}

const char* gto_last_error() {
    return g_last_error.c_str();
}

const char* gto_output_data() {
    return g_output_buffer.data();
}

std::uint32_t gto_output_size() {
    return static_cast<std::uint32_t>(g_output_buffer.size());
}

std::uint32_t gto_rank_hand(
    std::uint32_t variant,
    const std::uint32_t* hand_cards,
    std::uint32_t hand_len,
    const std::uint32_t* board_cards
) {
    try {
        std::vector<Card> hand(hand_cards, hand_cards + hand_len);
        std::vector<Card> board(board_cards, board_cards + 5);
        return rank_hand(to_variant(variant), hand, board);
    } catch (const std::exception& ex) {
        set_error(ex);
        return 0;
    }
}

std::uint32_t gto_sample_preflop_create(const char* model_text, std::uint32_t model_len,
                                       const char* trace_text, std::uint32_t trace_len, std::uint32_t seed) {
    try {
        auto model = parse_model_text(std::string_view(model_text, model_len));
        auto& config = model.config;
        if (!config.board.empty() || !config.runout_deck.empty() || !config.locks.empty()) {
            throw std::invalid_argument("live preflop requires an unlocked preflop model");
        }

        MemoryInput trace(std::string_view(trace_text, trace_len));
        const ForcedBets forced{trace.count("button", 9), trace.count("small blind", 9), trace.count("big blind", 9),
                                trace.integer<Chips>("small blind amount"), trace.integer<Chips>("big blind amount")};
        const auto actor = trace.count("expected actor", 9);
        const auto count = trace.integer<std::size_t>("preflop actions");
        std::vector<PublicAction> actions;
        for (std::size_t i = 0; i < count; ++i) {
            actions.push_back({trace.count("acting seat", 9), trace.word()});
        }
        trace.end();
        auto replay = replay_to_preflop_decision(config, forced, actions, actor);
        const bool terminal_decision = std::count_if(replay.seats.begin(), replay.seats.end(),
            [](const ReplaySeat& seat) { return !seat.folded && seat.stack > 0; }) == 1;
        apply_replay_snapshot(config, replay);
        auto overrides = std::move(config.preflop_sizes);
        config.preflop_sizes.clear();
        const auto& prefix = replay.action_history;
        for (auto& [history, sizes] : overrides) {
            if (history == prefix || (history.size() > prefix.size() && history[prefix.size()] == '/' &&
                                      history.compare(0, prefix.size(), prefix) == 0)) {
                config.preflop_sizes.emplace(history.substr(prefix.size()), std::move(sizes));
            }
        }

        SampleOptions options;
        options.seed = seed;
        options.unbounded_search = true;
        options.cfr_plus = model.options.algorithm != gto::Algorithm::vanilla;
        options.initial_street_only = true;
        options.abstraction = config.variant == Variant::nlhe ? Abstraction::canonical_preflop : Abstraction::bucketed;
        options.buckets = 16;
        options.evaluate_root_actor_only = true;
        options.uniform_private_ranges = std::all_of(config.seats.begin(), config.seats.end(),
                                                     [](const auto& seat) { return seat.range.empty(); });
        const auto id = g_next_session_id++;
        g_live_preflop_sessions.emplace(id, std::unique_ptr<LivePreflopSession>(new LivePreflopSession{
            std::move(replay), model.chips_per_bb, model.prize_pool, terminal_decision, options.cfr_plus, 0,
            SampledSession(std::move(config), options),
        }));
        return id;
    } catch (const std::exception& ex) {
        set_error(ex);
        return 0;
    }
}

int gto_sample_preflop_step(std::uint32_t id, std::uint32_t iterations) {
    try {
        auto& session = *g_live_preflop_sessions.at(id);
        session.trainer.step(iterations);
        session.iterations += iterations;
        return 0;
    } catch (const std::exception& ex) {
        set_error(ex);
        return 1;
    }
}

int gto_sample_preflop_report(std::uint32_t id, std::uint32_t low, std::uint32_t high) {
    try {
        const auto evaluations = (std::uint64_t{high} << 32) | low;
        g_output_buffer.clear();
        auto& session = *g_live_preflop_sessions.at(id);
        if (!session.iterations || !evaluations) throw std::invalid_argument("live preflop report needs training and evaluation deals");
        const auto& replay = session.replay;
        const auto actor = replay.first_to_act;
        const auto& acting_seat = replay.seats[actor];
        const auto result = session.trainer.report_root(evaluations);
        std::ostringstream out;
        out << std::setprecision(std::numeric_limits<double>::max_digits10)
            << "{\"pot\":" << replay.pot << ",\"stack\":" << acting_seat.stack
            << ",\"allInTo\":" << (acting_seat.stack + acting_seat.street_committed)
            << ",\"terminalDecision\":" << (session.terminal_decision ? "true" : "false")
            << ",\"algorithm\":" << (session.cfr_plus ? "\"sample\"" : "\"mccfr\"")
            << ",\"iterations\":" << session.iterations << ",\"evaluations\":" << evaluations
            << ",\"call\":" << std::min(acting_seat.stack, replay.current_bet - acting_seat.street_committed)
            << ",\"chipsPerBb\":" << session.chips_per_bb << ",\"liveSeats\":[";
        bool comma = false;
        for (std::size_t i = 0; i < replay.seats.size(); ++i) {
            if (replay.seats[i].folded) continue;
            if (comma) out << ',';
            out << i;
            comma = true;
        }
        out << "],\"actions\":[";
        for (std::size_t a = 0; a < replay.available_actions.size(); ++a) {
            if (a > 0) out << ',';
            out << std::quoted(replay.available_actions[a]);
        }
        out << "],\"rows\":[";
        comma = false;
        for (std::size_t i = 0; i < result.strategy.size(); ++i) {
            const auto& row = result.strategy[i];
            if (row.player != actor || row.information_set.back() != '|') continue;
            if (row.actions != replay.available_actions) throw std::logic_error("sampled root actions differ from replay");
            const auto& report = result.information_sets[i];
            if (!report.equity || report.reach <= 0 ||
                std::any_of(report.action_evs.begin(), report.action_evs.end(), [](const auto& ev) { return !ev; })) continue;
            if (comma) out << ',';
            comma = true;
            out << "{\"key\":" << std::quoted(row.information_set) << ",\"mass\":" << report.reach
                << ",\"equity\":" << *report.equity << ",\"probs\":[";
            // With every opponent committed, the sampled action values directly
            // determine the best response. Training only discovers the hand rows.
            const auto best = std::distance(report.action_evs.begin(),
                                            std::max_element(report.action_evs.begin(), report.action_evs.end()));
            for (std::size_t a = 0; a < row.probabilities.size(); ++a) {
                if (a > 0) out << ',';
                out << (session.terminal_decision ? (a == static_cast<std::size_t>(best) ? 1.0 : 0.0) : row.probabilities[a]);
            }
            out << "],\"evs\":[";
            for (std::size_t a = 0; a < report.action_evs.size(); ++a) {
                if (a > 0) out << ',';
                if (session.prize_pool > 0) {
                    // Prize-pool percentage points relative to the first legal action.
                    out << (*report.action_evs[a] - *report.action_evs.front()) * 100.0 / session.prize_pool;
                } else {
                    out << (*report.action_evs[a] + acting_seat.committed) / session.chips_per_bb;
                }
            }
            out << "]}";
        }
        out << "]}";
        g_output_buffer = out.str();
        return 0;
    } catch (const std::exception& ex) {
        set_error(ex);
        return 1;
    }
}

void gto_sample_preflop_destroy(std::uint32_t id) {
    g_live_preflop_sessions.erase(id);
}

int gto_sample_preflop(const char* model_text, std::uint32_t model_len,
                       const char* trace_text, std::uint32_t trace_len,
                       std::uint32_t seed, std::uint32_t iterations, std::uint32_t evaluations) {
    const auto id = gto_sample_preflop_create(model_text, model_len, trace_text, trace_len, seed);
    if (!id) return 1;
    auto status = gto_sample_preflop_step(id, iterations);
    if (status == 0) status = gto_sample_preflop_report(id, evaluations, 0);
    gto_sample_preflop_destroy(id);
    return status;
}

int gto_solve_full_tree(const char* model_text, uint32_t model_len, const char* trace_text, uint32_t trace_len) {
    try {
        g_output_buffer.clear();
        auto model = parse_model_text(std::string_view(model_text, model_len));
        auto& config = model.config;
        auto replay_config = config;
        // Recorded wager sizes belong to replay only. They must still pass the native betting rules.
        replay_config.street_sizing = {};
        replay_config.raises = {};
        replay_config.max_raises = {};
        replay_config.preflop_sizes.clear();
        MemoryInput trace(std::string_view(trace_text, trace_len));
        const ForcedBets forced{trace.count("button", 9), trace.count("small blind", 9), trace.count("big blind", 9),
                                trace.integer<Chips>("small blind amount"), trace.integer<Chips>("big blind amount")};
        const auto street = trace.count("target street", 3);
        const auto actor = trace.count("expected actor", 9);
        const auto count = trace.count("replay steps", 128);
        std::vector<ReplayStep> steps;
        std::size_t current_street = 0;
        for (std::size_t i = 0; i < count; ++i) {
            const auto kind = trace.word();
            if (kind == "act") {
                auto step = PublicAction{trace.count("acting seat", 9), trace.word()};
                if (step.action.compare(0, 6, "raise:") == 0) {
                    Chips amount = 0;
                    const auto end = step.action.data() + step.action.size();
                    const auto parsed = std::from_chars(step.action.data() + 6, end, amount);
                    if (parsed.ec != std::errc{} || parsed.ptr != end || amount <= 0) {
                        throw std::invalid_argument("invalid recorded raise amount");
                    }
                    replay_config.raises[current_street].push_back({RaiseKind::to, amount});
                }
                steps.push_back({ReplayStep::Kind::action, std::move(step), {}});
            } else {
                if (kind == "flop") current_street = 1;
                else if (kind == "turn") current_street = 2;
                else if (kind == "river") current_street = 3;
                else throw std::invalid_argument("invalid full-tree replay step");
                const auto deal = current_street == 1 ? ReplayStep::Kind::deal_flop
                    : current_street == 2 ? ReplayStep::Kind::deal_turn : ReplayStep::Kind::deal_river;
                steps.push_back({deal, {}, trace.cards(current_street == 1 ? 3 : 1)});
            }
        }
        config.runout_deck = trace.cards(trace.count("future runout cards", 52));
        trace.end();
        const auto replay = replay_trace(replay_config, forced, steps, {street, actor});
        apply_replay_snapshot(config, replay);
        model.options.threads = 1;
        // Bound trees and training work even if a caller supplies a larger model limit.
        model.options.max_nodes = std::min<std::size_t>(model.options.max_nodes, 175'000);
        model.options.max_work = std::min<std::size_t>(model.options.max_work, 90'000'000);
        model.options.max_depth = std::min<std::size_t>(model.options.max_depth, 128);
        config.max_range_combinations = std::min<std::size_t>(config.max_range_combinations, 25'000);
        const auto result = gto::poker::solve(config, model.options);

        std::string root;
        for (const auto card : config.board) root += '/' + std::to_string(card);
        const auto& seat = replay.seats[actor];
        std::ostringstream out;
        out << std::setprecision(std::numeric_limits<double>::max_digits10)
            << "{\"algorithm\":" << std::quoted(std::string(algorithm_name(model.options.algorithm)))
            << ",\"iterations\":" << model.options.iterations << ",\"nodes\":" << result.nodes
            << ",\"nashConv\":" << result.evaluation.nash_conv
            << ",\"chipsPerBb\":" << model.chips_per_bb << ",\"prizePool\":" << model.prize_pool
            << ",\"pot\":" << replay.pot << ",\"stack\":" << seat.stack
            << ",\"allInTo\":" << seat.stack + seat.street_committed
            << ",\"call\":" << std::min(seat.stack, replay.current_bet - seat.street_committed) << ",\"rows\":[";
        bool sep = false;
        for (std::size_t i = 0; i < result.strategy.size(); ++i) {
            const auto& row = result.strategy[i];
            if (row.player != actor) continue;
            const auto delim = row.information_set.find('|');
            if (delim == std::string::npos || row.information_set.compare(delim + 1, std::string::npos, root) != 0) continue;
            if (sep) out << ',';
            sep = true;
            write_strategy_row(out, row, result.evaluation.information_sets[i]);
        }
        out << "]}";
        g_output_buffer = out.str();
        return 0;
    } catch (const std::length_error& ex) {
        set_error(ex);
        return 2;
    } catch (const std::bad_alloc& ex) {
        set_error(ex);
        return 2;
    } catch (const std::exception& ex) {
        set_error(ex);
        return 1;
    }
}

std::uint32_t gto_compact_create(const char* model_text, std::uint32_t model_len, std::uint32_t flags) {
    try {
        auto parsed = parse_model_text(std::string_view(model_text, model_len));
        if (parsed.version == 1) parsed.options.algorithm = default_compact_options().algorithm;
        if (flags & 1u) parsed.options.single_precision = true;
        if (flags & 2u) parsed.options.compress_runouts = true;
        if (flags & 4u) parsed.options.initial_street_only = true;
        parsed.options.threads = 1;
        CompactSession session(parsed.config, parsed.options);
        const std::uint32_t id = g_next_session_id++;
        g_compact_sessions.emplace(id, std::make_unique<CompactSessionEntry>(CompactSessionEntry{
            std::move(parsed),
            std::move(session),
        }));
        return id;
    } catch (const std::exception& ex) {
        set_error(ex);
        return 0;
    }
}

std::int32_t gto_compact_step(std::uint32_t session_id, std::uint32_t batch_iterations) {
    try {
        const auto it = g_compact_sessions.find(session_id);
        if (it == g_compact_sessions.end()) throw std::invalid_argument("unknown compact session id");
        return static_cast<std::int32_t>(it->second->session.step(batch_iterations));
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

std::int32_t gto_compact_finalize(std::uint32_t session_id) {
    try {
        const auto it = g_compact_sessions.find(session_id);
        if (it == g_compact_sessions.end()) throw std::invalid_argument("unknown compact session id");
        const auto res = it->second->session.finalize();
        g_output_buffer = serialize_compact_result(it->second->model, res);
        return 0;
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

void gto_compact_destroy(std::uint32_t session_id) {
    g_compact_sessions.erase(session_id);
}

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
    std::uint32_t /*total_children*/,
    const std::uint8_t* root_locked_mask,
    const double* root_locked_probs,
    std::int32_t first_agg_child_idx
) {
    try {
        auto sess = std::make_unique<FastStreetSession>();
        sess->variant = to_variant(variant);
        sess->hole_count = hole_count;
        sess->pot = pot;
        sess->num_opponents = std::max<std::uint32_t>(1, num_opponents);
        sess->iterations = std::max<std::uint32_t>(1, iterations);
        sess->draws_needed = draws_needed;
        sess->board.assign(board_cards, board_cards + board_len);
        sess->num_runouts = num_runouts;
        sess->runout_boards.assign(runout_boards, runout_boards + static_cast<std::size_t>(num_runouts) * 5);
        sess->remaining_deck.assign(remaining_deck, remaining_deck + remaining_deck_len);
        sess->hero_count = hero_count;
        sess->hero_cards.assign(hero_cards, hero_cards + static_cast<std::size_t>(hero_count) * hole_count);
        sess->vil_count = villain_count;
        sess->vil_weights.assign(villain_weights, villain_weights + villain_count);
        sess->vil_cards.assign(villain_cards, villain_cards + static_cast<std::size_t>(villain_count) * hole_count);
        sess->M = num_pairs;
        sess->aa.assign(pair_aa, pair_aa + num_pairs);
        sess->bb.assign(pair_bb, pair_bb + num_pairs);
        sess->ww.assign(pair_ww, pair_ww + num_pairs);
        sess->first_agg_child_idx = first_agg_child_idx;

        sess->nodes.resize(num_nodes);
        for (std::uint32_t ni = 0; ni < num_nodes; ++ni) {
            auto& n = sess->nodes[ni];
            const std::size_t m_off = static_cast<std::size_t>(ni) * 7;
            n.actor = node_meta[m_off + 0];
            n.terminal_kind = node_meta[m_off + 1];
            n.winner = node_meta[m_off + 2];
            n.multiway_scale = node_meta[m_off + 3];
            const int child_offset = node_meta[m_off + 4];
            const int child_count = node_meta[m_off + 5];
            n.inv0 = node_inv[ni * 2 + 0];
            n.inv1 = node_inv[ni * 2 + 1];
            n.children.assign(node_children + child_offset, node_children + child_offset + child_count);
            n.nk = static_cast<std::size_t>(child_count);
            n.H = n.actor == 0 ? hero_count : (n.actor == 1 ? villain_count : 0);
            const std::size_t cells = n.H * n.nk;
            n.p.assign(cells, 0.0);
            n.eff_p.assign(cells, 0.0);
            n.reg.assign(cells, 0.0);
            n.delta.assign(cells, 0.0);
            n.avg.assign(cells, 0.0);
        }

        const std::size_t root_K = sess->nodes.empty() ? 0 : sess->nodes[0].nk;
        sess->root_locked_mask.assign(root_locked_mask, root_locked_mask + hero_count);
        sess->root_locked_probs.assign(root_locked_probs, root_locked_probs + static_cast<std::size_t>(hero_count) * root_K);

        sess->pair_wins.assign(num_pairs, 0.0);
        sess->pair_counts.assign(num_pairs, 0.0);
        sess->pair_eq.assign(num_pairs, 0.5f);
        sess->mw_check_eq.assign(num_pairs, 0.5f);
        sess->mw_called_eq.assign(num_pairs, 0.5f);
        sess->raw_hero_eq.assign(hero_count, 0.5);
        sess->hero_eq_vs_vil.assign(hero_count, 0.5);
        sess->h_scores.assign(hero_count, 0);
        sess->v_scores.assign(villain_count, 0);
        sess->vals_buf.assign(num_nodes, 0.0);
        sess->reach0_buf.assign(num_nodes, 0.0);
        sess->reach1_buf.assign(num_nodes, 0.0);

        const std::uint32_t id = g_next_session_id++;
        g_fast_sessions.emplace(id, std::move(sess));
        return id;
    } catch (const std::exception& ex) {
        set_error(ex);
        return 0;
    }
}

std::int32_t gto_fast_step_runouts(std::uint32_t session_id, std::uint32_t batch_runouts) {
    try {
        const auto it = g_fast_sessions.find(session_id);
        if (it == g_fast_sessions.end()) throw std::invalid_argument("unknown fast session id");
        return it->second->step_runouts(batch_runouts);
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

std::int32_t gto_fast_step_cfr(std::uint32_t session_id, std::uint32_t batch_iterations) {
    try {
        const auto it = g_fast_sessions.find(session_id);
        if (it == g_fast_sessions.end()) throw std::invalid_argument("unknown fast session id");
        return it->second->step_cfr(batch_iterations);
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

std::int32_t gto_fast_finalize(
    std::uint32_t session_id,
    double* out_root_probs,
    double* out_root_action_evs,
    double* out_hero_eq,
    double* out_hero_cf_reach,
    double* out_hero_blocked_vil_fold,
    double* out_vil_fold_prob,
    double* out_scalars
) {
    try {
        const auto it = g_fast_sessions.find(session_id);
        if (it == g_fast_sessions.end()) throw std::invalid_argument("unknown fast session id");
        it->second->finalize(
            out_root_probs,
            out_root_action_evs,
            out_hero_eq,
            out_hero_cf_reach,
            out_hero_blocked_vil_fold,
            out_vil_fold_prob,
            out_scalars
        );
        return 0;
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

void gto_fast_destroy(std::uint32_t session_id) {
    g_fast_sessions.erase(session_id);
}

// ============================================================================
// 3. Exact River Public-Tree CFR+ + Constrained/Unconstrained Best Response
// node_meta per node (6 int32s): [actor (-1,0,1), terminal_kind (1=fold,2=showdown), winner (0,1), child_offset, nk, out_cell_offset]
// out_hand_offset per decision node is passed in node_meta[5] (cell offset), while hand_offset is computed per node
// ============================================================================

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
) {
    try {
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
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

// ============================================================================
// 4. Exact Multi-Street Public-Tree CFR+ (Turn+River / Flop+Turn+River)
// node_meta per node (5 int32s): [kind (0=terminal, 1=chance, 2=decision), actor (0,1), child_off, nk, aux_idx (term_idx or chance_edge_off)]
// ============================================================================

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
    try {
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
    } catch (const std::exception& ex) {
        set_error(ex);
        return -1;
    }
}

}  // extern "C"
