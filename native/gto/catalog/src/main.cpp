#include <gto/compact.hpp>
#include <gto/profiles.hpp>
#include <gto/replay.hpp>
#include <gto/sampled.hpp>

#include <algorithm>
#include <charconv>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <type_traits>

namespace {

    using namespace gto::poker;

    class Input {
      public:
        explicit Input(const char *file): file_(file) {
            if(!file_) throw std::runtime_error("cannot open model file");
            file_.seekg(0, std::ios::end);
            const auto size = file_.tellg();
            if(size < 0 || size > 512LL * 1024 * 1024) throw std::length_error("model file exceeds 512 MiB");
            file_.seekg(0);
        }

        std::string word() {
            std::string result;
            if(!(file_ >> std::setw(512) >> result) || result.size() >= 512) { throw std::invalid_argument("missing or oversized model token"); }
            return result;
        }

        void expect(std::string_view key) {
            if(word() != key) throw std::invalid_argument("expected model field " + std::string(key));
        }

        bool consume(std::string_view key) {
            if((file_ >> std::ws).eof()) return false;
            const auto start = file_.tellg();
            if(word() == key) return true;
            file_.seekg(start);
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

        std::vector<Card> cards(std::size_t count) {
            std::vector<Card> cards;
            for(std::size_t i = 0; i < count; ++i) cards.push_back(parse_card(word()));
            return cards;
        }

        void end() {
            if(!(file_ >> std::ws).eof()) throw std::invalid_argument("unexpected trailing model input");
        }

      private:
        std::ifstream file_;
    };

    struct Model {
        unsigned version = 1;
        std::string profile_id;
        unsigned depth;
        Chips chips_per_bb;
        std::string utility;
        Config config;
        gto::SolveOptions options;
    };

    Variant poker_variant(std::string_view name) {
        if(name == "nlhe") return Variant::nlhe;
        if(name == "plo4") return Variant::plo4;
        if(name == "plo5") return Variant::plo5;
        throw std::invalid_argument("unknown poker variant");
    }

    std::string_view variant_name(Variant variant) {
        if(variant == Variant::plo4) return "plo4";
        if(variant == Variant::plo5) return "plo5";
        return "nlhe";
    }

    UtilityKind utility_kind(std::string_view name) {
        if(name == "chip_ev") return UtilityKind::chip_ev;
        if(name == "icm") return UtilityKind::icm;
        if(name == "pko") return UtilityKind::pko;
        if(name == "chip_ev_pko") return UtilityKind::chip_ev_pko;
        throw std::invalid_argument("unknown terminal utility");
    }

    bool uses_chip_units(std::string_view utility) { return utility == "chip_ev" || utility == "chip_ev_pko"; }

    gto::Algorithm parse_algorithm(std::string_view name) {
        if(auto parsed = riverbench::cfr::parse(name)) return *parsed;
        throw std::invalid_argument("unknown CFR algorithm");
    }

    std::string_view algorithm_name(gto::Algorithm algorithm) { return riverbench::cfr::name(algorithm, "vanilla"); }

    std::string_view abstraction_name(Abstraction abstraction) {
        if(abstraction == Abstraction::canonical) return "canonical";
        if(abstraction == Abstraction::bucketed) return "bucketed";
        if(abstraction == Abstraction::canonical_preflop) return "canonical_preflop";
        return "none";
    }

    RaiseSize load_size(Input &input) {
        const auto kind = input.word();
        if(kind == "to") return {RaiseKind::to, input.integer<Chips>("raise-to")};
        if(kind == "pot") return {RaiseKind::pot_fraction, 0, input.real("pot fraction")};
        if(kind == "allin") return {RaiseKind::all_in};
        throw std::invalid_argument("unknown raise size");
    }

    std::optional<std::vector<RaiseSize>> load_optional_sizes(Input &input, std::string_view key) {
        input.expect(key);
        if(!input.flag(std::string(key) + " specified")) return std::nullopt;
        const auto n = input.count(key, 256);
        std::vector<RaiseSize> list;
        list.reserve(n);
        for(std::size_t i = 0; i < n; ++i) list.push_back(load_size(input));
        return list;
    }

    void load_seats(Input &input, Config &config) {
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
            for(std::size_t i = 0; i < hand_count; ++i) {
                input.expect("hand");
                const auto weight = input.real("hand weight");
                seat.range.push_back({input.cards(hole), weight});
            }
            config.seats.push_back(std::move(seat));
        }
    }

    void load_raises_v1(Input &input, Config &config) {
        for(std::size_t street = 0; street < config.raises.size(); ++street) {
            input.expect("raises");
            if(input.count("street", 3) != street) throw std::invalid_argument("raises streets must be ordered 0 through 3");
            const auto count = input.count("raise", 256);
            for(std::size_t i = 0; i < count; ++i) config.raises[street].push_back(load_size(input));
        }
    }

    void load_street_trees_v2(Input &input, Config &config) {
        for(std::size_t street = 0; street < config.street_sizing.size(); ++street) {
            input.expect("street_tree");
            if(input.count("street", 3) != street) throw std::invalid_argument("street_tree entries must be ordered 0 through 3");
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
    }

    void load_locks_v2(Input &input, Config &config) {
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

    void load_preflop_sizes_v2(Input &input, Config &config) {
        if(!input.consume("preflop_sizes")) return;
        const auto count = input.count("preflop size override", 4096);
        for(std::size_t i = 0; i < count; ++i) {
            input.expect("preflop_size");
            auto history = input.word();
            if(history == "-") history.clear();
            const auto size_count = input.count("preflop size", 256);
            auto [entry, inserted] = config.preflop_sizes.try_emplace(std::move(history));
            if(!inserted) throw std::invalid_argument("duplicate preflop size history");
            entry->second.reserve(size_count);
            for(std::size_t s = 0; s < size_count; ++s) entry->second.push_back(load_size(input));
        }
    }

    Tournament load_tournament(Input &input, std::size_t seats, UtilityKind kind) {
        Tournament result;
        if(kind != UtilityKind::chip_ev_pko) {
            input.expect("prizes");
            const auto prizes = input.count("prize", 16);
            for(std::size_t i = 0; i < prizes; ++i) result.prizes.push_back(input.real("prize"));
            input.expect("outside");
            const auto outside = input.count("outside stack", 10000);
            for(std::size_t i = 0; i < outside; ++i) result.off_table_stacks.push_back(input.integer<Chips>("outside stack"));
        }
        if(kind == UtilityKind::pko || kind == UtilityKind::chip_ev_pko) {
            input.expect("bounties");
            Bounties bounty;
            bounty.cash_fraction = input.real("bounty cash fraction");
            bounty.progressive_factor = input.real("bounty progressive valuation");
            for(std::size_t i = 0; i < seats; ++i) bounty.values.push_back(input.real("head bounty"));
            result.bounties = std::move(bounty);
        }
        return result;
    }

    Model load_model(const char *file, std::size_t maximum_range_limit = 3'000'000) {
        Input input(file);
        Model model{};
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
        config.variant = poker_variant(input.word());
        input.expect("utility");
        model.utility = input.word();
        const auto kind = utility_kind(model.utility);
        input.expect("limits");
        model.options.iterations = input.integer<std::size_t>("iterations");
        model.options.threads = input.integer<std::size_t>("threads");
        model.options.max_nodes = input.integer<std::size_t>("max nodes");
        model.options.max_work = input.integer<std::size_t>("max work");
        model.options.max_depth = input.integer<std::size_t>("max depth");
        config.max_range_combinations = input.count("range combinations", maximum_range_limit);
        if(model.version >= 2) {
            input.expect("algorithm");
            model.options.algorithm = parse_algorithm(input.word());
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
        load_seats(input, config);
        if(model.version == 1) {
            load_raises_v1(input, config);
        } else {
            load_street_trees_v2(input, config);
            load_locks_v2(input, config);
            load_preflop_sizes_v2(input, config);
        }
        std::optional<Tournament> tournament;
        if(kind != UtilityKind::chip_ev) tournament = load_tournament(input, config.seats.size(), kind);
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

    template<class Range, class Printer> void array(const Range &items, Printer print) {
        std::cout << '[';
        bool first = true;
        for(const auto &item: items) {
            if(!first) std::cout << ',';
            first = false;
            print(item);
        }
        std::cout << ']';
    }

    void emit_row(const gto::StrategyRow &row, const gto::InformationSetEvaluation *report = nullptr) {
        std::cout << "{\"player\":" << row.player << ",\"information_set\":" << std::quoted(row.information_set) << ",\"actions\":";
        array(row.actions, [](const std::string &action) { std::cout << std::quoted(action); });
        std::cout << ",\"probabilities\":";
        array(row.probabilities, [](double probability) { std::cout << probability; });
        if(report) {
            std::cout << ",\"reach\":" << report->reach << ",\"counterfactual_reach\":" << report->counterfactual_reach << ",\"action_evs\":";
            array(report->action_evs, [](const std::optional<double> &ev) {
                if(ev) std::cout << *ev;
                else std::cout << "null";
            });
            if(report->equity) { std::cout << ",\"equity\":" << *report->equity; }
        }
        std::cout << '}';
    }

    void emit_sampled_row(const gto::StrategyRow &row, const SampledRowEvaluation *report = nullptr) {
        std::cout << "{\"player\":" << row.player << ",\"information_set\":" << std::quoted(row.information_set) << ",\"actions\":";
        array(row.actions, [](const std::string &action) { std::cout << std::quoted(action); });
        std::cout << ",\"probabilities\":";
        array(row.probabilities, [](double probability) { std::cout << probability; });
        if(report) {
            std::cout << ",\"reach\":" << report->reach << ",\"counterfactual_reach\":" << report->counterfactual_reach << ",\"action_evs\":";
            array(report->action_evs, [](const std::optional<double> &ev) {
                if(ev) std::cout << *ev;
                else std::cout << "null";
            });
            std::cout << ",\"equity\":";
            if(report->equity) std::cout << *report->equity;
            else std::cout << "null";
        }
        std::cout << '}';
    }

    void emit(const Model &model, const gto::SolveResult &result, const CompactRiverResult *compact = nullptr) {
        std::cout << std::setprecision(std::numeric_limits<double>::max_digits10) << '{';
        if(compact) {
            const auto bsz = model.config.board.size();
            const auto schema = bsz == 3 ? "river-gto-compact-flop/v1" : bsz == 4 ? "river-gto-compact-turn/v1" : "river-gto-compact-river/v1";
            std::cout << "\"schema\":" << std::quoted(schema) << ",\"public_nodes\":" << compact->public_nodes << ",\"compatible_deals\":" << compact->compatible_deals << ",\"supported_hands\":";
            array(compact->supported_hands, [](std::size_t hands) { std::cout << hands; });
            if(model.options.compress_runouts) { std::cout << ",\"compressed_turn_orbits\":" << compact->compressed_turn_orbits << ",\"compressed_river_orbits\":" << compact->compressed_river_orbits; }
            std::cout << ',';
        }
        const auto number = [](double value) { std::cout << value; };
        std::cout << "\"profile\":" << std::quoted(model.profile_id) << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant))) << ",\"depth_bb\":" << model.depth << ",\"chips_per_bb\":" << model.chips_per_bb
                  << ",\"utility\":" << std::quoted(model.utility) << ",\"utility_units\":" << (uses_chip_units(model.utility) ? "\"chips\"" : "\"prize_units\"") << ",\"algorithm\":" << std::quoted(std::string(algorithm_name(model.options.algorithm)))
                  << ",\"iterations\":" << model.options.iterations << ",\"threads_requested\":" << model.options.threads << ",\"threads_used\":" << result.threads_used << ",\"nodes\":" << result.nodes << ",\"nash_conv\":" << result.evaluation.nash_conv;
        if(result.evaluation.locked_information_sets > 0) {
            std::cout << ",\"locked_information_sets\":" << result.evaluation.locked_information_sets << ",\"constrained_nash_conv\":" << result.evaluation.constrained_nash_conv << ",\"constrained_best_response_utilities\":";
            array(result.evaluation.constrained_best_response_utilities, number);
        }
        std::cout << ",\"expected_utilities\":";
        array(result.evaluation.utilities, number);
        std::cout << ",\"best_response_utilities\":";
        array(result.evaluation.best_response_utilities, number);
        std::cout << ",\"strategy\":";
        std::size_t report_index = 0;
        array(result.strategy, [&](const gto::StrategyRow &row) { emit_row(row, &result.evaluation.information_sets[report_index++]); });
        std::cout << "}\n";
    }

    void emit_sample(const Model &model, std::string_view seed_text, const SampleOptions &extra) {
        std::uint64_t seed = 0;
        const auto parsed = std::from_chars(seed_text.data(), seed_text.data() + seed_text.size(), seed);
        if(parsed.ec != std::errc{} || parsed.ptr != seed_text.data() + seed_text.size()) { throw std::invalid_argument("sample seed requires a nonnegative 64-bit integer"); }
        SampleOptions options = extra;
        options.iterations = model.options.iterations;
        options.seed = seed;
        options.max_work = model.options.max_work;
        options.max_information_sets = model.options.max_nodes;
        options.max_depth = model.options.max_depth;
        if(options.threads == 0) options.threads = model.options.threads;
        const auto result = solve_sampled(model.config, options);
        const auto number = [](double value) { std::cout << value; };
        std::cout << std::setprecision(std::numeric_limits<double>::max_digits10) << "{\"schema\":\"river-gto-sampled/v1\",\"profile\":" << std::quoted(model.profile_id) << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant)))
                  << ",\"depth_bb\":" << model.depth << ",\"chips_per_bb\":" << model.chips_per_bb << ",\"utility\":" << std::quoted(model.utility) << ",\"utility_units\":" << (uses_chip_units(model.utility) ? "\"chips\"" : "\"prize_units\"")
                  << ",\"algorithm\":" << std::quoted(std::string(algorithm_name(options.algorithm))) << ",\"seed\":" << std::quoted(std::to_string(seed)) << ",\"iterations\":" << options.iterations << ",\"threads_requested\":" << options.threads
                  << ",\"threads_used\":" << result.threads_used << ",\"abstraction\":" << std::quoted(std::string(abstraction_name(result.abstraction)))
                  << ",\"effective_abstraction\":" << std::quoted(std::string(abstraction_name(result.effective_abstraction))) << ",\"buckets\":" << result.buckets << ",\"traversals\":" << result.traversals << ",\"visits\":" << result.visits
                  << ",\"work\":" << result.work << ",\"rejected_deals\":" << result.rejected_deals;
        if(result.locked_information_sets > 0) { std::cout << ",\"locked_information_sets\":" << result.locked_information_sets; }
        if(result.eval_iterations > 0) {
            std::cout << ",\"eval_iterations\":" << result.eval_iterations << ",\"sampled_br_evaluation\":\"holdout\""
                      << ",\"sampled_nash_conv\":" << result.sampled_nash_conv << ",\"expected_utilities\":";
            array(result.expected_utilities, number);
            std::cout << ",\"sampled_best_response_utilities\":";
            array(result.sampled_best_response_utilities, number);
        }
        if(!result.node_locks.empty()) {
            std::cout << ",\"node_locks\":";
            array(result.node_locks, [&](const NodeLock &lock) {
                std::cout << "{\"player\":" << lock.player << ",\"public_history\":" << std::quoted(lock.public_history) << ",\"hand\":" << std::quoted(lock.hand) << ",\"probabilities\":";
                array(lock.probabilities, number);
                std::cout << '}';
            });
        }
        std::cout << ",\"private_prior\":\"" << (options.uniform_private_ranges ? "uniform_without_replacement" : "explicit_weighted_ranges") << '"' << ",\"unseen_strategy\":" << (result.node_locks.empty() ? "\"uniform\"" : "\"node_locks_then_uniform\"")
                  << ",\"strategy\":";
        std::cout << '[';
        bool first_emit = true;
        for(std::size_t idx = 0; idx < result.strategy.size(); ++idx) {
            const auto &row = result.strategy[idx];
            if(options.initial_street_only && row.information_set.find("/board") != std::string::npos) continue;
            if(!first_emit) std::cout << ',';
            first_emit = false;
            const SampledRowEvaluation *rep = (result.eval_iterations > 0 && idx < result.information_sets.size()) ? &result.information_sets[idx] : nullptr;
            emit_sampled_row(row, rep);
        }
        std::cout << ']';
        std::cout << "}\n";
    }

    std::string card_text(Card card) {
        constexpr std::string_view ranks = "23456789TJQKA";
        constexpr std::string_view suits = "cdhs";
        return {ranks[card / 4], suits[card % 4]};
    }

    void emit_replay(const Model &model, const char *trace_file) {
        Input trace(trace_file);
        const auto header = trace.word();
        const bool v2 = (header == "river-gto-trace-v2");
        if(!v2 && header != "river-gto-trace-v1") { throw std::invalid_argument("expected river-gto-trace-v1 or river-gto-trace-v2 header"); }
        trace.expect("seats");
        const auto count = trace.count("trace seat", 10);
        if(count != model.config.seats.size()) throw std::invalid_argument("trace seat count differs from model");
        std::vector<std::string> names;
        for(std::size_t seat = 0; seat < count; ++seat) {
            auto name = trace.word();
            if(name.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-_/") != std::string::npos || std::find(names.begin(), names.end(), name) != names.end())
                throw std::invalid_argument("invalid or repeated trace seat name");
            names.push_back(std::move(name));
        }
        const auto seat_named = [&](const std::string &label) {
            const auto match = std::find(names.begin(), names.end(), label);
            if(match == names.end()) throw std::invalid_argument("unknown trace seat " + label);
            return static_cast<std::size_t>(match - names.begin());
        };
        trace.expect("forced");
        ForcedBets forced{seat_named(trace.word()), seat_named(trace.word()), seat_named(trace.word()), trace.integer<Chips>("small blind"), trace.integer<Chips>("big blind")};
        const auto result = [&] {
            if(!v2) {
                trace.expect("actions");
                const auto action_count = trace.count("trace action", 1024);
                std::vector<PublicAction> actions;
                for(std::size_t step = 0; step < action_count; ++step) {
                    trace.expect("act");
                    actions.push_back({seat_named(trace.word()), trace.word()});
                }
                const auto stop = trace.word();
                if(stop == "flop") {
                    const auto flop = trace.cards(trace.count("flop card", 3));
                    trace.end();
                    return replay_to_flop(model.config, forced, actions, flop);
                }
                if(stop == "preflop") {
                    const auto expected_actor = seat_named(trace.word());
                    trace.end();
                    return replay_to_preflop_decision(model.config, forced, actions, expected_actor);
                }
                throw std::invalid_argument("trace needs a flop or a preflop actor target");
            }
            trace.expect("steps");
            const auto step_count = trace.count("trace step", 1024);
            std::vector<ReplayStep> steps;
            steps.reserve(step_count);
            for(std::size_t i = 0; i < step_count; ++i) {
                const auto kind = trace.word();
                if(kind == "act") {
                    steps.push_back({
                        ReplayStep::Kind::action, {seat_named(trace.word()), trace.word()},
                         {}
                    });
                } else if(kind == "flop") {
                    steps.push_back({ReplayStep::Kind::deal_flop, {}, trace.cards(3)});
                } else if(kind == "turn") {
                    steps.push_back({ReplayStep::Kind::deal_turn, {}, trace.cards(1)});
                } else if(kind == "river") {
                    steps.push_back({ReplayStep::Kind::deal_river, {}, trace.cards(1)});
                } else {
                    throw std::invalid_argument("unknown v2 replay step " + kind);
                }
            }
            trace.expect("stop");
            const auto stage = trace.word();
            ReplayStop stop{};
            if(stage == "preflop") stop.street = 0;
            else if(stage == "flop") stop.street = 1;
            else if(stage == "turn") stop.street = 2;
            else if(stage == "river") stop.street = 3;
            else throw std::invalid_argument("unknown v2 replay target street " + stage);
            const auto actor_tok = trace.word();
            if(actor_tok != "*") stop.expected_actor = seat_named(actor_tok);
            trace.end();
            return replay_trace(model.config, forced, steps, stop);
        }();
        std::cout << "{\"schema\":" << (v2 ? "\"river-gto-replay/v2\"" : "\"river-gto-replay/v1\"") << ",\"profile\":" << std::quoted(model.profile_id) << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant)))
                  << ",\"depth_bb\":" << model.depth << ",\"chips_per_bb\":" << model.chips_per_bb << ",\"street\":" << result.street << ",\"initial_street_raises\":" << result.initial_street_raises << ",\"actor_seat\":" << result.first_to_act
                  << ",\"actor_pos\":" << std::quoted(names[result.first_to_act]) << ",\"postflop_first\":" << model.config.postflop_first << ",\"odd_chip_first\":" << model.config.odd_chip_first << ",\"minimum_bet\":" << model.config.minimum_bet
                  << ",\"external_dead_pot\":" << model.config.dead_pot << ",\"current_bet\":" << result.current_bet << ",\"last_full_raise\":" << result.last_full_raise << ",\"pot\":" << result.pot
                  << ",\"action_history\":" << std::quoted(result.action_history) << ",\"board\":";
        array(result.board, [](Card card) { std::cout << std::quoted(card_text(card)); });
        std::cout << ",\"actions\":";
        array(result.available_actions, [](const std::string &action) { std::cout << std::quoted(action); });
        std::cout << ",\"seats\":";
        std::size_t seat_index = 0;
        array(result.seats, [&](const ReplaySeat &seat) {
            std::cout << "{\"position\":" << std::quoted(names[seat_index++]) << ",\"stack\":" << seat.stack << ",\"committed\":" << seat.committed << ",\"street_committed\":" << seat.street_committed << ",\"dead_committed\":" << seat.dead_committed
                      << ",\"folded\":" << (seat.folded ? "true" : "false") << ",\"last_acted_bet\":";
            if(seat.last_acted_bet) std::cout << *seat.last_acted_bet;
            else std::cout << "null";
            std::cout << '}';
        });
        std::cout << "}\n";
    }

    void apply_solve_flags(int argc, char *argv[], int start, Model &model, bool allow_compact_flags = false) {
        for(int i = start; i < argc; ++i) {
            const std::string_view flag(argv[i]);
            if(flag == "--cfr+" || flag == "--cfr-plus") model.options.algorithm = gto::Algorithm::cfr_plus;
            else if(flag == "--dcfr") model.options.algorithm = gto::Algorithm::dcfr;
            else if(flag == "--cfr" || flag == "--vanilla") {
                if(allow_compact_flags) throw std::invalid_argument("compact solver supports only CFR+ and DCFR");
                model.options.algorithm = gto::Algorithm::cfr;
            } else if(allow_compact_flags && flag == "--float") model.options.single_precision = true;
            else if(allow_compact_flags && flag == "--compress-runouts") model.options.compress_runouts = true;
            else if(allow_compact_flags && flag == "--initial-street-only") model.options.initial_street_only = true;
            else if(allow_compact_flags && flag == "--max-cells" && i + 1 < argc) {
                const std::string_view txt(argv[++i]);
                std::size_t cells = 0;
                const auto p = std::from_chars(txt.data(), txt.data() + txt.size(), cells);
                if(p.ec != std::errc{} || p.ptr != txt.data() + txt.size() || cells == 0) { throw std::invalid_argument("invalid --max-cells count"); }
                model.options.max_cells = cells;
            } else throw std::invalid_argument("unknown solve flag: " + std::string(flag));
        }
    }

} // namespace

int main(int argc, char *argv[]) {
    try {
        if(argc == 2 && std::string_view(argv[1]) == "--profiles") {
            for(const auto &mode: profiles()) {
                std::cout << mode.id << '\t' << variant_name(mode.variant) << '\t' << mode.seats;
                for(const auto depth: mode.depths) std::cout << '\t' << depth;
                std::cout << '\n';
            }
            return 0;
        }
        if(argc >= 3 && std::string_view(argv[1]) == "solve") {
            auto model = load_model(argv[2]);
            apply_solve_flags(argc, argv, 3, model, false);
            emit(model, solve(model.config, model.options));
            return 0;
        }
        if(argc >= 3 && std::string_view(argv[1]) == "compact") {
            auto model = load_model(argv[2], std::numeric_limits<std::size_t>::max());
            if(model.version == 1) model.options.algorithm = default_compact_options().algorithm;
            apply_solve_flags(argc, argv, 3, model, true);
            const auto result = solve_compact(model.config, model.options);
            emit(model, result.solution, &result);
            return 0;
        }
        if(argc == 4 && std::string_view(argv[1]) == "replay") {
            const auto model = load_model(argv[2]);
            emit_replay(model, argv[3]);
            return 0;
        }
        if(argc >= 4 && std::string_view(argv[1]) == "sample") {
            const auto model = load_model(argv[2]);
            SampleOptions sample_opts;
            sample_opts.algorithm = model.options.algorithm;
            sample_opts.threads = 0; // Inherit model.options.threads unless overridden.
            for(int i = 4; i < argc; ++i) {
                const std::string_view arg(argv[i]);
                if((arg == "--postflop-buckets" && sample_opts.abstraction != Abstraction::none) || ((arg == "--canonical" || arg == "--buckets") && sample_opts.abstraction == Abstraction::canonical_preflop)) {
                    throw std::invalid_argument("--postflop-buckets cannot be combined with another abstraction flag");
                }
                if(arg == "--uniform-private") {
                    sample_opts.uniform_private_ranges = true;
                } else if(arg == "--canonical") {
                    sample_opts.abstraction = Abstraction::canonical;
                } else if(arg == "--cfr+" || arg == "--cfr-plus") {
                    sample_opts.algorithm = gto::Algorithm::cfr_plus;
                } else if(arg == "--dcfr") {
                    sample_opts.algorithm = gto::Algorithm::dcfr;
                } else if(arg == "--algorithm" && i + 1 < argc) {
                    sample_opts.algorithm = parse_algorithm(argv[++i]);
                } else if(arg == "--initial-street-only") {
                    sample_opts.initial_street_only = true;
                } else if((arg == "--buckets" || arg == "--postflop-buckets") && i + 1 < argc) {
                    sample_opts.abstraction = arg == "--buckets" ? Abstraction::bucketed : Abstraction::canonical_preflop;
                    const std::string_view btxt(argv[++i]);
                    std::size_t b = 0;
                    const auto p = std::from_chars(btxt.data(), btxt.data() + btxt.size(), b);
                    if(p.ec != std::errc{} || p.ptr != btxt.data() + btxt.size()) { throw std::invalid_argument("invalid " + std::string(arg) + " count"); }
                    sample_opts.buckets = b;
                } else if(arg == "--threads" && i + 1 < argc) {
                    const std::string_view ttxt(argv[++i]);
                    std::size_t t = 0;
                    const auto p = std::from_chars(ttxt.data(), ttxt.data() + ttxt.size(), t);
                    if(p.ec != std::errc{} || p.ptr != ttxt.data() + ttxt.size() || t == 0) { throw std::invalid_argument("invalid --threads count"); }
                    sample_opts.threads = t;
                } else if(arg == "--eval" && i + 1 < argc) {
                    const std::string_view etxt(argv[++i]);
                    std::size_t eval_n = 0;
                    const auto p = std::from_chars(etxt.data(), etxt.data() + etxt.size(), eval_n);
                    if(p.ec != std::errc{} || p.ptr != etxt.data() + etxt.size() || eval_n == 0) { throw std::invalid_argument("invalid --eval count"); }
                    sample_opts.eval_iterations = eval_n;
                } else {
                    throw std::invalid_argument("unknown sample flag: " + std::string(arg));
                }
            }
            emit_sample(model, argv[3], sample_opts);
            return 0;
        }
        const char *usage = "river-gto --profiles | river-gto solve MODEL [--cfr|--cfr+|--dcfr] | river-gto replay MODEL TRACE | river-gto sample MODEL SEED [--uniform-private] [--canonical|--buckets N|--postflop-buckets N] [--threads N] [--algorithm "
                            "cfr|cfr_plus|dcfr] [--eval N] | river-gto compact MODEL [--cfr+|--dcfr] [--float] [--compress-runouts] [--max-cells N]";
        if(argc == 2 && std::string_view(argv[1]) == "--help") {
            std::cout << "Usage: " << usage << '\n';
            return 0;
        }
        throw std::invalid_argument(std::string("usage: ") + usage);
    } catch(const std::exception &error) {
        std::cerr << "river-gto: " << error.what() << '\n';
        return 2;
    }
}
