#include <gto/compact_river.hpp>
#include <gto/poker_sampled.hpp>
#include <gto/profiles.hpp>
#include <gto/replay.hpp>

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
    explicit Input(const char* file) : file_(file) {
        if (!file_) throw std::runtime_error("cannot open model file");
        file_.seekg(0, std::ios::end);
        const auto size = file_.tellg();
        if (size < 0 || size > 32 * 1024 * 1024) throw std::length_error("model file exceeds 32 MiB");
        file_.seekg(0);
    }

    std::string word() {
        std::string result;
        if (!(file_ >> std::setw(512) >> result) || result.size() >= 512) {
            throw std::invalid_argument("missing or oversized model token");
        }
        return result;
    }

    void expect(std::string_view key) {
        if (word() != key) throw std::invalid_argument("expected model field " + std::string(key));
    }

    template<class T> T integer(std::string_view label) {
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

    std::vector<Card> cards(std::size_t count) {
        std::vector<Card> cards;
        for (std::size_t i = 0; i < count; ++i) cards.push_back(parse_card(word()));
        return cards;
    }

    void end() {
        if (!(file_ >> std::ws).eof()) throw std::invalid_argument("unexpected trailing model input");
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
    if (name == "nlhe") return Variant::nlhe;
    if (name == "plo4") return Variant::plo4;
    if (name == "plo5") return Variant::plo5;
    throw std::invalid_argument("unknown poker variant");
}

std::string_view variant_name(Variant variant) {
    if (variant == Variant::plo4) return "plo4";
    if (variant == Variant::plo5) return "plo5";
    return "nlhe";
}

UtilityKind utility_kind(std::string_view name) {
    if (name == "chip_ev") return UtilityKind::chip_ev;
    if (name == "icm") return UtilityKind::icm;
    if (name == "pko") return UtilityKind::pko;
    throw std::invalid_argument("unknown terminal utility");
}

gto::Algorithm parse_algorithm(std::string_view name) {
    if (name == "vanilla") return gto::Algorithm::vanilla;
    if (name == "cfr_plus" || name == "cfr+") return gto::Algorithm::cfr_plus;
    if (name == "dcfr") return gto::Algorithm::dcfr;
    throw std::invalid_argument("unknown CFR algorithm");
}

std::string_view algorithm_name(gto::Algorithm algorithm) {
    if (algorithm == gto::Algorithm::cfr_plus) return "cfr_plus";
    if (algorithm == gto::Algorithm::dcfr) return "dcfr";
    return "vanilla";
}

std::string_view abstraction_name(Abstraction abstraction) {
    if (abstraction == Abstraction::canonical) return "canonical";
    if (abstraction == Abstraction::bucketed) return "bucketed";
    return "none";
}

RaiseSize load_size(Input& input) {
    const auto kind = input.word();
    if (kind == "to") return {RaiseKind::to, input.integer<Chips>("raise-to")};
    if (kind == "pot") return {RaiseKind::pot_fraction, 0, input.real("pot fraction")};
    if (kind == "allin") return {RaiseKind::all_in};
    throw std::invalid_argument("unknown raise size");
}

std::optional<std::vector<RaiseSize>> load_optional_sizes(Input& input, std::string_view key) {
    input.expect(key);
    if (!input.flag(std::string(key) + " specified")) return std::nullopt;
    const auto n = input.count(key, 256);
    std::vector<RaiseSize> list;
    list.reserve(n);
    for (std::size_t i = 0; i < n; ++i) list.push_back(load_size(input));
    return list;
}

void load_seats(Input& input, Config& config) {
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
        for (std::size_t i = 0; i < hand_count; ++i) {
            input.expect("hand");
            const auto weight = input.real("hand weight");
            seat.range.push_back({input.cards(hole), weight});
        }
        config.seats.push_back(std::move(seat));
    }
}

void load_raises_v1(Input& input, Config& config) {
    for (std::size_t street = 0; street < config.raises.size(); ++street) {
        input.expect("raises");
        if (input.count("street", 3) != street) throw std::invalid_argument("raises streets must be ordered 0 through 3");
        const auto count = input.count("raise", 256);
        for (std::size_t i = 0; i < count; ++i) config.raises[street].push_back(load_size(input));
    }
}

void load_street_trees_v2(Input& input, Config& config) {
    for (std::size_t street = 0; street < config.street_sizing.size(); ++street) {
        input.expect("street_tree");
        if (input.count("street", 3) != street) throw std::invalid_argument("street_tree entries must be ordered 0 through 3");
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
}

void load_locks_v2(Input& input, Config& config) {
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

Tournament load_tournament(Input& input, std::size_t seats, UtilityKind kind) {
    Tournament result;
    input.expect("prizes");
    const auto prizes = input.count("prize", 16);
    for (std::size_t i = 0; i < prizes; ++i) result.prizes.push_back(input.real("prize"));
    input.expect("outside");
    const auto outside = input.count("outside stack", 16);
    for (std::size_t i = 0; i < outside; ++i) result.off_table_stacks.push_back(input.integer<Chips>("outside stack"));
    if (kind == UtilityKind::pko) {
        input.expect("bounties");
        Bounties bounty;
        bounty.cash_fraction = input.real("bounty cash fraction");
        bounty.progressive_factor = input.real("bounty progressive valuation");
        for (std::size_t i = 0; i < seats; ++i) bounty.values.push_back(input.real("head bounty"));
        result.bounties = std::move(bounty);
    }
    return result;
}

Model load_model(const char* file, std::size_t maximum_range_limit = 1'000'000) {
    Input input(file);
    Model model{};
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
    if (model.version >= 2) {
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
    load_seats(input, config);
    if (model.version == 1) {
        load_raises_v1(input, config);
    } else {
        load_street_trees_v2(input, config);
        load_locks_v2(input, config);
    }
    std::optional<Tournament> tournament;
    if (kind != UtilityKind::chip_ev) tournament = load_tournament(input, config.seats.size(), kind);
    input.end();
    if (model.profile_id == "custom") {
        if (model.depth != 0 || model.chips_per_bb != config.minimum_bet || (tournament && config.rake)) {
            throw std::invalid_argument("custom mode requires depth 0, matching minimum bet and BB unit, and compatible utility");
        }
        if (tournament) attach_tournament_utility(config, std::move(*tournament));
        else config.rank_only_utility = true;
    } else {
        config = bind_profile(config, {model.profile_id, model.depth, model.chips_per_bb, kind, std::move(tournament)});
    }
    return model;
}

template<class Range, class Printer> void array(const Range& items, Printer print) {
    std::cout << '[';
    bool first = true;
    for (const auto& item : items) {
        if (!first) std::cout << ',';
        first = false;
        print(item);
    }
    std::cout << ']';
}

void emit_row(const gto::StrategyRow& row, const gto::InformationSetEvaluation* report = nullptr) {
    std::cout << "{\"player\":" << row.player
              << ",\"information_set\":" << std::quoted(row.information_set) << ",\"actions\":";
    array(row.actions, [](const std::string& action) { std::cout << std::quoted(action); });
    std::cout << ",\"probabilities\":";
    array(row.probabilities, [](double probability) { std::cout << probability; });
    if (report) {
        std::cout << ",\"reach\":" << report->reach << ",\"counterfactual_reach\":" << report->counterfactual_reach
                  << ",\"action_evs\":";
        array(report->action_evs, [](const std::optional<double>& ev) {
            if (ev) std::cout << *ev;
            else std::cout << "null";
        });
    }
    std::cout << '}';
}

void emit(const Model& model, const gto::SolveResult& result, const CompactRiverResult* compact = nullptr) {
    std::cout << std::setprecision(std::numeric_limits<double>::max_digits10) << '{';
    if (compact) {
        const auto bsz = model.config.board.size();
        const auto schema = bsz == 3 ? "river-gto-compact-flop/v1"
            : bsz == 4 ? "river-gto-compact-turn/v1" : "river-gto-compact-river/v1";
        std::cout << "\"schema\":" << std::quoted(schema) << ",\"public_nodes\":" << compact->public_nodes
                  << ",\"compatible_deals\":" << compact->compatible_deals << ",\"supported_hands\":";
        array(compact->supported_hands, [](std::size_t hands) { std::cout << hands; });
        std::cout << ',';
    }
    const auto number = [](double value) { std::cout << value; };
    std::cout << "\"profile\":" << std::quoted(model.profile_id)
              << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant)))
              << ",\"depth_bb\":" << model.depth
              << ",\"chips_per_bb\":" << model.chips_per_bb
              << ",\"utility\":" << std::quoted(model.utility)
              << ",\"utility_units\":" << (model.utility == "chip_ev" ? "\"chips\"" : "\"prize_units\"")
              << ",\"algorithm\":" << std::quoted(std::string(algorithm_name(model.options.algorithm)))
              << ",\"iterations\":" << model.options.iterations
              << ",\"threads_requested\":" << model.options.threads
              << ",\"threads_used\":" << result.threads_used
              << ",\"nodes\":" << result.nodes
              << ",\"nash_conv\":" << result.evaluation.nash_conv;
    if (result.evaluation.locked_information_sets > 0) {
        std::cout << ",\"locked_information_sets\":" << result.evaluation.locked_information_sets
                  << ",\"constrained_nash_conv\":" << result.evaluation.constrained_nash_conv
                  << ",\"constrained_best_response_utilities\":";
        array(result.evaluation.constrained_best_response_utilities, number);
    }
    std::cout << ",\"expected_utilities\":";
    array(result.evaluation.utilities, number);
    std::cout << ",\"best_response_utilities\":";
    array(result.evaluation.best_response_utilities, number);
    std::cout << ",\"strategy\":";
    std::size_t report_index = 0;
    array(result.strategy, [&](const gto::StrategyRow& row) {
        emit_row(row, &result.evaluation.information_sets[report_index++]);
    });
    std::cout << "}\n";
}

void emit_sample(const Model& model, std::string_view seed_text, const SampleOptions& extra) {
    std::uint64_t seed = 0;
    const auto parsed = std::from_chars(seed_text.data(), seed_text.data() + seed_text.size(), seed);
    if (parsed.ec != std::errc{} || parsed.ptr != seed_text.data() + seed_text.size()) {
        throw std::invalid_argument("sample seed requires a nonnegative 64-bit integer");
    }
    SampleOptions options = extra;
    options.iterations = model.options.iterations;
    options.seed = seed;
    options.max_work = model.options.max_work;
    options.max_information_sets = model.options.max_nodes;
    options.max_depth = model.options.max_depth;
    if (options.threads == 0) options.threads = model.options.threads;
    if (model.options.algorithm != gto::Algorithm::vanilla) options.cfr_plus = true;
    const auto result = solve_sampled(model.config, options);
    std::cout << std::setprecision(std::numeric_limits<double>::max_digits10)
              << "{\"schema\":\"river-gto-sampled/v1\",\"profile\":" << std::quoted(model.profile_id)
              << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant)))
              << ",\"depth_bb\":" << model.depth
              << ",\"utility\":" << std::quoted(model.utility)
              << ",\"utility_units\":" << (model.utility == "chip_ev" ? "\"chips\"" : "\"prize_units\"")
              << ",\"seed\":" << std::quoted(std::to_string(seed))
              << ",\"iterations\":" << options.iterations
              << ",\"threads_used\":" << result.threads_used
              << ",\"abstraction\":" << std::quoted(std::string(abstraction_name(result.abstraction)))
              << ",\"buckets\":" << result.buckets
              << ",\"traversals\":" << result.traversals << ",\"visits\":" << result.visits
              << ",\"work\":" << result.work << ",\"rejected_deals\":" << result.rejected_deals
              << ",\"private_prior\":\"" << (options.uniform_private_ranges ? "uniform_without_replacement" : "explicit_weighted_ranges") << '"'
              << ",\"unseen_strategy\":\"uniform\",\"strategy\":";
    array(result.strategy, [](const gto::StrategyRow& row) { emit_row(row); });
    std::cout << "}\n";
}

std::string card_text(Card card) {
    constexpr std::string_view ranks = "23456789TJQKA";
    constexpr std::string_view suits = "cdhs";
    return {ranks[card / 4], suits[card % 4]};
}

void emit_replay(const Model& model, const char* trace_file) {
    Input trace(trace_file);
    trace.expect("river-gto-trace-v1");
    trace.expect("seats");
    const auto count = trace.count("trace seat", 10);
    if (count != model.config.seats.size()) throw std::invalid_argument("trace seat count differs from model");
    std::vector<std::string> names;
    for (std::size_t seat = 0; seat < count; ++seat) {
        auto name = trace.word();
        if (name.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-_/") != std::string::npos ||
            std::find(names.begin(), names.end(), name) != names.end()) throw std::invalid_argument("invalid or repeated trace seat name");
        names.push_back(std::move(name));
    }
    const auto seat_named = [&](const std::string& label) {
        const auto match = std::find(names.begin(), names.end(), label);
        if (match == names.end()) throw std::invalid_argument("unknown trace seat " + label);
        return static_cast<std::size_t>(match - names.begin());
    };
    trace.expect("forced");
    ForcedBets forced{seat_named(trace.word()), seat_named(trace.word()), seat_named(trace.word()),
        trace.integer<Chips>("small blind"), trace.integer<Chips>("big blind")};
    trace.expect("actions");
    const auto action_count = trace.count("trace action", 1024);
    std::vector<PublicAction> actions;
    for (std::size_t step = 0; step < action_count; ++step) {
        trace.expect("act");
        actions.push_back({seat_named(trace.word()), trace.word()});
    }
    const auto stop = trace.word();
    const auto result = [&] {
        if (stop == "flop") {
            const auto flop = trace.cards(trace.count("flop card", 3));
            trace.end();
            return replay_to_flop(model.config, forced, actions, flop);
        }
        if (stop == "preflop") {
            const auto expected_actor = seat_named(trace.word());
            trace.end();
            return replay_to_preflop_decision(model.config, forced, actions, expected_actor);
        }
        throw std::invalid_argument("trace needs a flop or a preflop actor target");
    }();
    std::cout << "{\"schema\":\"river-gto-replay/v1\",\"profile\":" << std::quoted(model.profile_id)
              << ",\"variant\":" << std::quoted(std::string(variant_name(model.config.variant)))
              << ",\"depth_bb\":" << model.depth
              << ",\"chips_per_bb\":" << model.chips_per_bb
              << ",\"actor_seat\":" << result.first_to_act
              << ",\"actor_pos\":" << std::quoted(names[result.first_to_act])
              << ",\"postflop_first\":" << model.config.postflop_first
              << ",\"odd_chip_first\":" << model.config.odd_chip_first
              << ",\"minimum_bet\":" << model.config.minimum_bet
              << ",\"external_dead_pot\":" << model.config.dead_pot
              << ",\"current_bet\":" << result.current_bet
              << ",\"last_full_raise\":" << result.last_full_raise
              << ",\"pot\":" << result.pot
              << ",\"action_history\":" << std::quoted(result.action_history)
              << ",\"board\":";
    array(result.board, [](Card card) { std::cout << std::quoted(card_text(card)); });
    std::cout << ",\"actions\":";
    array(result.available_actions, [](const std::string& action) { std::cout << std::quoted(action); });
    std::cout << ",\"seats\":";
    std::size_t seat_index = 0;
    array(result.seats, [&](const ReplaySeat& seat) {
        std::cout << "{\"position\":" << std::quoted(names[seat_index++])
                  << ",\"stack\":" << seat.stack
                  << ",\"committed\":" << seat.committed
                  << ",\"street_committed\":" << seat.street_committed
                  << ",\"dead_committed\":" << seat.dead_committed
                  << ",\"folded\":" << (seat.folded ? "true" : "false")
                  << ",\"last_acted_bet\":";
        if (seat.last_acted_bet) std::cout << *seat.last_acted_bet;
        else std::cout << "null";
        std::cout << '}';
    });
    std::cout << "}\n";
}

void apply_solve_flags(int argc, char* argv[], int start, Model& model) {
    for (int i = start; i < argc; ++i) {
        const std::string_view flag(argv[i]);
        if (flag == "--cfr+" || flag == "--cfr-plus") model.options.algorithm = gto::Algorithm::cfr_plus;
        else if (flag == "--dcfr") model.options.algorithm = gto::Algorithm::dcfr;
        else if (flag == "--vanilla") model.options.algorithm = gto::Algorithm::vanilla;
        else throw std::invalid_argument("unknown solve flag: " + std::string(flag));
    }
}

}  // namespace

int main(int argc, char* argv[]) {
    try {
        if (argc == 2 && std::string_view(argv[1]) == "--profiles") {
            for (const auto& mode : profiles()) {
                std::cout << mode.id << '\t' << variant_name(mode.variant) << '\t' << mode.seats;
                for (const auto depth : mode.depths) std::cout << '\t' << depth;
                std::cout << '\n';
            }
            return 0;
        }
        if (argc >= 3 && std::string_view(argv[1]) == "solve") {
            auto model = load_model(argv[2]);
            apply_solve_flags(argc, argv, 3, model);
            emit(model, solve(model.config, model.options));
            return 0;
        }
        if (argc >= 3 && std::string_view(argv[1]) == "compact") {
            auto model = load_model(argv[2], std::numeric_limits<std::size_t>::max());
            apply_solve_flags(argc, argv, 3, model);
            const auto result = solve_compact(model.config, model.options);
            emit(model, result.solution, &result);
            return 0;
        }
        if (argc == 4 && std::string_view(argv[1]) == "replay") {
            const auto model = load_model(argv[2]);
            emit_replay(model, argv[3]);
            return 0;
        }
        if (argc >= 4 && std::string_view(argv[1]) == "sample") {
            const auto model = load_model(argv[2]);
            SampleOptions sample_opts;
            sample_opts.threads = 0;  // Inherit model.options.threads unless overridden.
            for (int i = 4; i < argc; ++i) {
                const std::string_view arg(argv[i]);
                if (arg == "--uniform-private") {
                    sample_opts.uniform_private_ranges = true;
                } else if (arg == "--canonical") {
                    sample_opts.abstraction = Abstraction::canonical;
                } else if (arg == "--cfr+" || arg == "--cfr-plus") {
                    sample_opts.cfr_plus = true;
                } else if (arg == "--buckets" && i + 1 < argc) {
                    sample_opts.abstraction = Abstraction::bucketed;
                    const std::string_view btxt(argv[++i]);
                    std::size_t b = 0;
                    const auto p = std::from_chars(btxt.data(), btxt.data() + btxt.size(), b);
                    if (p.ec != std::errc{} || p.ptr != btxt.data() + btxt.size()) {
                        throw std::invalid_argument("invalid --buckets count");
                    }
                    sample_opts.buckets = b;
                } else if (arg == "--threads" && i + 1 < argc) {
                    const std::string_view ttxt(argv[++i]);
                    std::size_t t = 0;
                    const auto p = std::from_chars(ttxt.data(), ttxt.data() + ttxt.size(), t);
                    if (p.ec != std::errc{} || p.ptr != ttxt.data() + ttxt.size() || t == 0) {
                        throw std::invalid_argument("invalid --threads count");
                    }
                    sample_opts.threads = t;
                } else {
                    throw std::invalid_argument("unknown sample flag: " + std::string(arg));
                }
            }
            emit_sample(model, argv[3], sample_opts);
            return 0;
        }
        if (argc == 2 && std::string_view(argv[1]) == "--help") {
            std::cout << "Usage: river-gto --profiles | river-gto solve MODEL [--cfr+|--dcfr] | river-gto replay MODEL TRACE | river-gto sample MODEL SEED [--uniform-private] [--canonical|--buckets N] [--threads N] [--cfr+] | river-gto compact MODEL [--cfr+|--dcfr]\n";
            return 0;
        }
        throw std::invalid_argument("usage: river-gto --profiles | river-gto solve MODEL [--cfr+|--dcfr] | river-gto replay MODEL TRACE | river-gto sample MODEL SEED [--uniform-private] [--canonical|--buckets N] [--threads N] [--cfr+] | river-gto compact MODEL [--cfr+|--dcfr]");
    } catch (const std::exception& error) {
        std::cerr << "river-gto: " << error.what() << '\n';
        return 2;
    }
}
