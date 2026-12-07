// Compatibility entry points for the catalog model and resumable preflop sampler.
#include "wasm/result.hpp"
#include <gto/profiles.hpp>
#include <gto/replay.hpp>
#include <gto/sampled.hpp>

#include <algorithm>
#include <charconv>
#include <cmath>
#include <iomanip>
#include <limits>
#include <memory>
#include <sstream>
#include <stdexcept>
#include <string>
#include <string_view>
#include <type_traits>
#include <unordered_map>
#include <utility>
#include <vector>

namespace {

    using namespace gto::poker;

    using riverbench::wasm_result::last_error;
    using riverbench::wasm_result::output;
    std::uint32_t g_next_session_id = 1;

    class MemoryInput {
      public:
        explicit MemoryInput(std::string_view src): stream_(std::string(src)) {}

        std::string word() {
            std::string result;
            if(!(stream_ >> std::setw(512) >> result) || result.size() >= 512) { throw std::invalid_argument("missing or oversized model token"); }
            return result;
        }

        void expect(std::string_view key) {
            if(word() != key) throw std::invalid_argument("expected model field " + std::string(key));
        }

        bool consume(std::string_view key) {
            stream_ >> std::ws;
            if(stream_.eof()) return false;
            const auto pos = stream_.tellg();
            if(word() == key) return true;
            stream_.seekg(pos);
            return false;
        }

        template<class T> T integer(std::string_view label) {
            static_assert(std::is_integral_v<T>);
            const auto text = word();
            T result{};
            const auto parsed = std::from_chars(text.data(), text.data() + text.size(), result);
            if(parsed.ec != std::errc{} || parsed.ptr != text.data() + text.size()) { throw std::invalid_argument("invalid integer for " + std::string(label)); }
            return result;
        }

        std::size_t count(std::string_view label, std::size_t maximum) {
            const auto result = integer<std::size_t>(label);
            if(result > maximum) throw std::length_error(std::string(label) + " count exceeds limit");
            return result;
        }

        double real(std::string_view label) {
            const auto text = word();
            std::size_t used = 0;
            const auto value = std::stod(text, &used);
            if(used != text.size()) throw std::invalid_argument("invalid number for " + std::string(label));
            return value;
        }

        bool flag(std::string_view label) { return count(label, 1) == 1; }

        std::vector<Card> cards(std::size_t n) {
            std::vector<Card> out;
            out.reserve(n);
            for(std::size_t i = 0; i < n; ++i) out.push_back(parse_card(word()));
            return out;
        }

        void end() {
            if(!(stream_ >> std::ws).eof()) throw std::invalid_argument("unexpected trailing model input");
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
        if(name == "nlhe") return Variant::nlhe;
        if(name == "plo4") return Variant::plo4;
        if(name == "plo5") return Variant::plo5;
        throw std::invalid_argument("unknown poker variant");
    }

    UtilityKind parse_utility_kind(std::string_view name) {
        if(name == "chip_ev") return UtilityKind::chip_ev;
        if(name == "icm") return UtilityKind::icm;
        if(name == "pko") return UtilityKind::pko;
        if(name == "chip_ev_pko") return UtilityKind::chip_ev_pko;
        throw std::invalid_argument("unknown terminal utility");
    }

    gto::Algorithm parse_algorithm_name(std::string_view name) {
        if(auto parsed = riverbench::cfr::parse(name)) return *parsed;
        throw std::invalid_argument("unknown CFR algorithm");
    }

    RaiseSize load_size(MemoryInput &input) {
        const auto kind = input.word();
        if(kind == "to") return {RaiseKind::to, input.integer<Chips>("raise-to")};
        if(kind == "pot") return {RaiseKind::pot_fraction, 0, input.real("pot fraction")};
        if(kind == "allin") return {RaiseKind::all_in};
        throw std::invalid_argument("unknown raise size");
    }

    std::optional<std::vector<RaiseSize>> load_optional_sizes(MemoryInput &input, std::string_view key) {
        input.expect(key);
        if(!input.flag(std::string(key) + " specified")) return std::nullopt;
        const auto n = input.count(key, 256);
        std::vector<RaiseSize> list;
        list.reserve(n);
        for(std::size_t i = 0; i < n; ++i) list.push_back(load_size(input));
        return list;
    }

    ParsedModel parse_model_text(std::string_view src) {
        MemoryInput input(src);
        ParsedModel model{};
        auto &config = model.config;
        const auto header = input.word();
        if(header == "river-gto-v1") model.version = 1;
        else if(header == "river-gto-v2") model.version = 2;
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
        if(model.version >= 2) {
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
        if(model.version >= 2) { config.initial_street_raises = input.count("initial street raises", 256); }
        input.expect("straddle");
        const auto straddle_seat = input.integer<int>("straddle seat");
        const auto straddle_chips = input.integer<Chips>("straddle amount");
        if(straddle_seat >= 0) config.live_straddle = std::make_pair(static_cast<std::size_t>(straddle_seat), straddle_chips);
        else if(straddle_seat != -1 || straddle_chips != 0) throw std::invalid_argument("invalid absent straddle");
        input.expect("rake");
        if(input.flag("rake present")) { config.rake = CashRake{input.real("rake fraction"), input.integer<Chips>("rake cap"), input.flag("no flop no drop")}; }
        input.expect("board");
        config.board = input.cards(input.count("board", 5));
        input.expect("deck");
        config.runout_deck = input.cards(input.count("deck", 52));

        input.expect("seats");
        const auto seats = input.count("seat", 10);
        const auto hole = config.variant == Variant::nlhe ? 2u : config.variant == Variant::plo4 ? 4u : 5u;
        for(std::size_t p = 0; p < seats; ++p) {
            input.expect("seat");
            Seat seat;
            seat.stack = input.integer<Chips>("stack");
            seat.committed = input.integer<Chips>("committed");
            seat.street_committed = input.integer<Chips>("street committed");
            seat.dead_committed = input.integer<Chips>("dead committed");
            seat.folded = input.flag("folded");
            const auto acted = input.integer<Chips>("last acted price");
            if(acted < -1) throw std::invalid_argument("last acted price must be -1 or nonnegative");
            if(acted >= 0) seat.last_acted_bet = acted;
            const auto hand_count = input.count("hand", config.max_range_combinations);
            seat.range.reserve(hand_count);
            for(std::size_t i = 0; i < hand_count; ++i) {
                input.expect("hand");
                const auto weight = input.real("hand weight");
                seat.range.push_back({input.cards(hole), weight});
            }
            config.seats.push_back(std::move(seat));
        }

        if(model.version == 1) {
            for(std::size_t street = 0; street < config.raises.size(); ++street) {
                input.expect("raises");
                if(input.count("street", 3) != street) throw std::invalid_argument("raises streets must be ordered 0..3");
                const auto cnt = input.count("raise", 256);
                for(std::size_t i = 0; i < cnt; ++i) config.raises[street].push_back(load_size(input));
            }
        } else {
            for(std::size_t street = 0; street < config.street_sizing.size(); ++street) {
                input.expect("street_tree");
                if(input.count("street", 3) != street) throw std::invalid_argument("street_tree must be ordered 0..3");
                input.expect("max_raises");
                const auto cap = input.integer<std::int64_t>("max raises");
                if(cap < -1) throw std::invalid_argument("max_raises must be -1 or nonnegative");
                if(cap >= 0) config.street_sizing[street].max_raises = static_cast<std::size_t>(cap);
                config.street_sizing[street].bets = load_optional_sizes(input, "bets");
                config.street_sizing[street].oop_bets = load_optional_sizes(input, "oop_bets");
                config.street_sizing[street].ip_bets = load_optional_sizes(input, "ip_bets");
                config.street_sizing[street].raises = load_optional_sizes(input, "raises");
                config.street_sizing[street].oop_raises = load_optional_sizes(input, "oop_raises");
                config.street_sizing[street].ip_raises = load_optional_sizes(input, "ip_raises");
            }
            input.expect("locks");
            const auto lock_count = input.count("lock", 4096);
            for(std::size_t i = 0; i < lock_count; ++i) {
                input.expect("lock");
                NodeLock lock;
                lock.player = input.count("lock player", 9);
                lock.hand = input.word();
                const auto hist = input.word();
                lock.public_history = hist == "-" ? std::string{} : hist;
                const auto prob_count = input.count("lock probability", 256);
                if(prob_count == 0) throw std::invalid_argument("lock requires at least one probability");
                for(std::size_t a = 0; a < prob_count; ++a) lock.probabilities.push_back(input.real("lock probability"));
                config.locks.push_back(std::move(lock));
            }
        }

        if(model.version >= 2 && input.consume("preflop_sizes")) {
            const auto count = input.count("preflop size override", 4096);
            for(std::size_t i = 0; i < count; ++i) {
                input.expect("preflop_size");
                auto history = input.word();
                if(history == "-") history.clear();
                const auto size_count = input.count("preflop size", 256);
                auto [entry, inserted] = config.preflop_sizes.try_emplace(std::move(history));
                if(!inserted) throw std::invalid_argument("duplicate preflop size history");
                for(std::size_t s = 0; s < size_count; ++s) entry->second.push_back(load_size(input));
            }
        }

        std::optional<Tournament> tournament;
        if(kind != UtilityKind::chip_ev) {
            Tournament t;
            if(kind != UtilityKind::chip_ev_pko) {
                input.expect("prizes");
                const auto prizes = input.count("prize", 16);
                for(std::size_t i = 0; i < prizes; ++i) {
                    t.prizes.push_back(input.real("prize"));
                    model.prize_pool += t.prizes.back();
                }
                input.expect("outside");
                const auto outside = input.count("outside stack", 10000);
                for(std::size_t i = 0; i < outside; ++i) t.off_table_stacks.push_back(input.integer<Chips>("outside stack"));
            }
            if(kind == UtilityKind::pko || kind == UtilityKind::chip_ev_pko) {
                input.expect("bounties");
                Bounties b;
                b.cash_fraction = input.real("bounty cash fraction");
                b.progressive_factor = input.real("bounty progressive valuation");
                for(std::size_t i = 0; i < seats; ++i) b.values.push_back(input.real("head bounty"));
                t.bounties = std::move(b);
            }
            tournament = std::move(t);
        }
        input.end();

        if(model.profile_id == "custom") {
            if(model.depth != 0 || model.chips_per_bb != config.minimum_bet || (tournament && config.rake)) { throw std::invalid_argument("custom mode requires depth 0, matching minimum bet and BB unit, and compatible utility"); }
            if(kind == UtilityKind::chip_ev_pko) {
                if(!tournament || !tournament->bounties) throw std::invalid_argument("custom chip_ev_pko requires bounties");
                attach_chip_ev_pko_utility(config, std::move(*tournament->bounties));
            } else if(tournament) {
                attach_tournament_utility(config, std::move(*tournament));
            } else {
                config.rank_only_utility = true;
            }
        } else {
            config = bind_profile(config, {model.profile_id, model.depth, model.chips_per_bb, kind, std::move(tournament)});
        }
        return model;
    }

    void apply_replay_snapshot(Config &config, const ReplayResult &replay) {
        config.board = replay.board;
        config.first_to_act = replay.first_to_act;
        config.current_bet = replay.current_bet;
        config.last_full_raise = replay.last_full_raise;
        config.initial_street_raises = replay.initial_street_raises;
        for(std::size_t i = 0; i < replay.seats.size(); ++i) {
            const auto &state = replay.seats[i];
            auto &seat = config.seats[i];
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
        gto::Algorithm algorithm;
        std::uint64_t iterations;
        SampledSession trainer;
    };

    std::unordered_map<std::uint32_t, std::unique_ptr<LivePreflopSession>> g_live_preflop_sessions;

} // namespace

extern "C" {
std::uint32_t gto_sample_preflop_create(const char *model_text, std::uint32_t model_len, const char *trace_text, std::uint32_t trace_len, std::uint32_t seed) {
    try {
        auto model = parse_model_text(std::string_view(model_text, model_len));
        auto &config = model.config;
        if(!config.board.empty() || !config.runout_deck.empty() || !config.locks.empty()) { throw std::invalid_argument("live preflop requires an unlocked preflop model"); }

        MemoryInput trace(std::string_view(trace_text, trace_len));
        const ForcedBets forced{trace.count("button", 9), trace.count("small blind", 9), trace.count("big blind", 9), trace.integer<Chips>("small blind amount"), trace.integer<Chips>("big blind amount")};
        const auto actor = trace.count("expected actor", 9);
        const auto count = trace.integer<std::size_t>("preflop actions");
        std::vector<PublicAction> actions;
        for(std::size_t i = 0; i < count; ++i) { actions.push_back({trace.count("acting seat", 9), trace.word()}); }
        trace.end();
        auto replay = replay_to_preflop_decision(config, forced, actions, actor);
        const bool terminal_decision = std::count_if(replay.seats.begin(), replay.seats.end(), [](const ReplaySeat &seat) { return !seat.folded && seat.stack > 0; }) == 1;
        apply_replay_snapshot(config, replay);
        auto overrides = std::move(config.preflop_sizes);
        config.preflop_sizes.clear();
        const auto &prefix = replay.action_history;
        for(auto &[history, sizes]: overrides) {
            if(history == prefix || (history.size() > prefix.size() && history[prefix.size()] == '/' && history.compare(0, prefix.size(), prefix) == 0)) { config.preflop_sizes.emplace(history.substr(prefix.size()), std::move(sizes)); }
        }

        SampleOptions options;
        options.seed = seed;
        options.unbounded_search = true;
        options.algorithm = model.options.algorithm;
        options.initial_street_only = true;
        options.abstraction = config.variant == Variant::nlhe ? Abstraction::canonical_preflop : Abstraction::bucketed;
        options.buckets = 16;
        options.evaluate_root_actor_only = true;
        options.uniform_private_ranges = std::all_of(config.seats.begin(), config.seats.end(), [](const auto &seat) { return seat.range.empty(); });
        const auto id = g_next_session_id++;
        g_live_preflop_sessions.emplace(
            id, std::unique_ptr<LivePreflopSession>(new LivePreflopSession{
                    std::move(replay),
                    model.chips_per_bb,
                    model.prize_pool,
                    terminal_decision,
                    options.algorithm,
                    0,
                    SampledSession(std::move(config), options),
                })
        );
        return id;
    } catch(const std::exception &ex) {
        last_error = ex.what();
        return 0;
    }
}

int gto_sample_preflop_step(std::uint32_t id, std::uint32_t iterations) {
    try {
        auto &session = *g_live_preflop_sessions.at(id);
        session.trainer.step(iterations);
        session.iterations += iterations;
        return 0;
    } catch(const std::exception &ex) {
        last_error = ex.what();
        return 1;
    }
}

int gto_sample_preflop_report(std::uint32_t id, std::uint32_t low, std::uint32_t high) {
    try {
        const auto evaluations = (std::uint64_t{high} << 32) | low;
        output.clear();
        auto &session = *g_live_preflop_sessions.at(id);
        if(!session.iterations || !evaluations) throw std::invalid_argument("live preflop report needs training and evaluation deals");
        const auto &replay = session.replay;
        const auto actor = replay.first_to_act;
        const auto &acting_seat = replay.seats[actor];
        const auto result = session.trainer.report_root(evaluations);
        std::ostringstream out;
        out << std::setprecision(std::numeric_limits<double>::max_digits10) << "{\"pot\":" << replay.pot << ",\"stack\":" << acting_seat.stack << ",\"allInTo\":" << (acting_seat.stack + acting_seat.street_committed)
            << ",\"terminalDecision\":" << (session.terminal_decision ? "true" : "false") << ",\"algorithm\":"
            << (session.algorithm == gto::Algorithm::dcfr       ? "\"dcfr\""
                : session.algorithm == gto::Algorithm::cfr_plus ? "\"sample\""
                                                                : "\"mccfr\"")
            << ",\"iterations\":" << session.iterations << ",\"evaluations\":" << evaluations << ",\"call\":" << std::min(acting_seat.stack, replay.current_bet - acting_seat.street_committed) << ",\"chipsPerBb\":" << session.chips_per_bb
            << ",\"liveSeats\":[";
        bool comma = false;
        for(std::size_t i = 0; i < replay.seats.size(); ++i) {
            if(replay.seats[i].folded) continue;
            if(comma) out << ',';
            out << i;
            comma = true;
        }
        out << "],\"actions\":[";
        for(std::size_t a = 0; a < replay.available_actions.size(); ++a) {
            if(a > 0) out << ',';
            out << std::quoted(replay.available_actions[a]);
        }
        out << "],\"rows\":[";
        comma = false;
        for(std::size_t i = 0; i < result.strategy.size(); ++i) {
            const auto &row = result.strategy[i];
            if(row.player != actor || row.information_set.back() != '|') continue;
            if(row.actions != replay.available_actions) throw std::logic_error("sampled root actions differ from replay");
            const auto &report = result.information_sets[i];
            if(!report.equity || report.reach <= 0 || std::any_of(report.action_evs.begin(), report.action_evs.end(), [](const auto &ev) { return !ev; })) continue;
            if(comma) out << ',';
            comma = true;
            out << "{\"key\":" << std::quoted(row.information_set) << ",\"mass\":" << report.reach << ",\"equity\":" << *report.equity << ",\"probs\":[";
            // With every opponent committed, the sampled action values directly
            // determine the best response. Training only discovers the hand rows.
            const auto best = std::distance(report.action_evs.begin(), std::max_element(report.action_evs.begin(), report.action_evs.end()));
            for(std::size_t a = 0; a < row.probabilities.size(); ++a) {
                if(a > 0) out << ',';
                out << (session.terminal_decision ? (a == static_cast<std::size_t>(best) ? 1.0 : 0.0) : row.probabilities[a]);
            }
            out << "],\"evs\":[";
            for(std::size_t a = 0; a < report.action_evs.size(); ++a) {
                if(a > 0) out << ',';
                if(session.prize_pool > 0) {
                    // Prize-pool percentage points relative to the first legal action.
                    out << (*report.action_evs[a] - *report.action_evs.front()) * 100.0 / session.prize_pool;
                } else {
                    out << (*report.action_evs[a] + acting_seat.committed) / session.chips_per_bb;
                }
            }
            out << "]}";
        }
        out << "]}";
        output = out.str();
        return 0;
    } catch(const std::exception &ex) {
        last_error = ex.what();
        return 1;
    }
}

void gto_sample_preflop_destroy(std::uint32_t id) { g_live_preflop_sessions.erase(id); }

int gto_sample_preflop(const char *model_text, std::uint32_t model_len, const char *trace_text, std::uint32_t trace_len, std::uint32_t seed, std::uint32_t iterations, std::uint32_t evaluations) {
    const auto id = gto_sample_preflop_create(model_text, model_len, trace_text, trace_len, seed);
    if(!id) return 1;
    auto status = gto_sample_preflop_step(id, iterations);
    if(status == 0) status = gto_sample_preflop_report(id, evaluations, 0);
    gto_sample_preflop_destroy(id);
    return status;
}

} // extern "C"
