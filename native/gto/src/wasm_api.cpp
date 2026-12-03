#include "gto_input.hpp"
#include "wasm_result.hpp"
#include "internal.hpp"
#include "solve_session.hpp"
#include "sampled_preflop.hpp"
#include "study_sampler.hpp"

#include <charconv>
#include <cstdlib>
#include <iomanip>
#include <string_view>

namespace {
using namespace riverbench::solver;
using namespace riverbench::solver::impl;
namespace input = riverbench::input;

struct Tokens {
    std::istringstream stream;
    Tokens(const char* data, std::size_t length) : stream(std::string(data, length)) {}
    std::string word() {
        std::string value;
        require(bool(stream >> value), "unexpected end of WASM model");
        return value;
    }
    void expect(std::string_view label) {
        require(word() == label, "expected " + std::string(label));
    }
    bool consume(std::string_view label) {
        stream >> std::ws;
        auto pos = stream.tellg();
        if (stream.eof()) return false;
        if (word() == label) return true;
        stream.seekg(pos);
        return false;
    }
    Chips chips() {
        const auto value = word();
        Chips out;
        const auto end = value.data() + value.size();
        const auto parsed = std::from_chars(value.data(), end, out);
        require(parsed.ec == std::errc{} && parsed.ptr == end, "invalid integer: " + value);
        return out;
    }
    std::size_t count(std::size_t max) {
        const auto value = chips();
        require(value >= 0 && std::uint64_t(value) <= max, "WASM model count out of bounds");
        return std::size_t(value);
    }
    double real() {
        const auto value = word();
        std::size_t consumed = 0;
        const double number = std::stod(value, &consumed);
        require(consumed == value.size() && std::isfinite(number), "invalid real number");
        return number;
    }
    bool flag() { return count(1) == 1; }
    Cards cards(std::size_t n) {
        Cards out;
        while (n--) out.push_back(word());
        return out;
    }
    void end() {
        stream >> std::ws;
        require(stream.eof(), "unexpected data at end of WASM model");
    }
};

std::vector<Size> sizes(Tokens& in) {
    std::vector<Size> list;
    const auto count = in.count(256);
    for (std::size_t i = 0; i < count; ++i) {
        const auto kind = in.word();
        if (kind == "to") list.push_back(ToChips{in.chips()});
        else if (kind == "pot") list.push_back(PotFraction{in.real()});
        else if (kind == "minraise") list.push_back(MinRaise{});
        else if (kind == "allin") list.push_back(AllIn{});
        else require(false, "invalid sizing kind: " + kind);
    }
    return list;
}

std::optional<std::vector<Size>> optional_sizes(Tokens& in, std::string_view label) {
    in.expect(label);
    return in.flag() ? std::optional<std::vector<Size>>(sizes(in)) : std::nullopt;
}

Action parse_action(const std::string& name) {
    return input::action(name.rfind("raise:", 0) == 0 ? "raise_to:" + name.substr(6) : name);
}

std::string action_label(Action action) {
    return action.kind == ActionKind::raise_to ? "raise:" + std::to_string(action.to) : action_key(action);
}

Cards numbered_cards(const std::string& token) {
    Cards cards;
    std::istringstream in(token);
    std::string value;
    while (std::getline(in, value, ',')) {
        const auto index = input::index_(value);
        require(index < 52, "card number out of bounds");
        cards.push_back(code(int(index)));
    }
    return cards;
}

std::string root_history(const Problem& problem) {
    std::string out;
    for (const auto& c : problem.state.board) out += '/' + std::to_string(card(c));
    return out;
}

History browser_history(std::string path, const Problem& problem) {
    if (path == "-") path.clear();
    const auto root = root_history(problem);
    require(path.compare(0, root.size(), root) == 0, "history does not start on the root board");
    std::istringstream in(path.substr(root.size()));
    History history;
    std::string entry;
    while (std::getline(in, entry, '/')) {
        if (entry.empty()) continue;
        if (entry.rfind("board,", 0) == 0) {
            history.emplace_back(DealCards{numbered_cards(entry.substr(6))});
        } else {
            const auto delim = entry.find('=');
            require(delim != std::string::npos, "invalid action history");
            history.emplace_back(PlayedAction{input::index_(entry.substr(0, delim)), parse_action(entry.substr(delim + 1))});
        }
    }
    return history;
}

void read_lock(Tokens& in, Problem& problem) {
    in.expect("lock");
    NodeLock lock;
    lock.seat = in.count(9);
    const auto hand = in.word();
    if (hand != "*") {
        lock.hand = hand.find(',') == std::string::npos ? input::cards(hand) : numbered_cards(hand);
    }
    lock.history = browser_history(in.word(), problem);
    auto t = table(problem);
    History prefix;
    for (const auto& entry : lock.history) {
        if (const auto* played = std::get_if<PlayedAction>(&entry)) {
            const auto menu = actions(problem, t, prefix);
            require(t.s.actor == played->seat && std::any_of(menu.begin(), menu.end(), [&](Action a) {
                return same(a, played->action);
            }), "illegal action in lock history");
            act(problem, t, played->action);
        } else {
            const auto& dealt = std::get<DealCards>(entry).cards;
            require(!t.s.actor && dealt.size() == (t.s.board.empty() ? 3u : 1u), "illegal deal in lock history");
            deal(problem, t, dealt);
        }
        prefix.push_back(entry);
    }
    require(t.s.actor == lock.seat, "lock player does not act at this node");
    const auto menu = actions(problem, t, prefix);
    require(in.count(256) == menu.size(), "lock does not match legal actions");
    for (auto action : menu) lock.actions.push_back({action, in.real()});
    problem.locks.push_back(std::move(lock));
}

struct Model {
    Problem problem;
    SolveOptions options{Mode::compact, Algorithm::dcfr, {}};
    double prize_pool = 0;
};

Model read_model(const char* data, std::size_t length, bool compact = false) {
    Tokens in(data, length);
    const auto version = in.word();
    const bool v2 = version == "river-gto-v2";
    require(v2 || version == "river-gto-v1", "unknown browser model version");
    Model model;
    auto& p = model.problem;
    auto& o = model.options;
    in.expect("mode");
    in.word();  // The serialized profile already supplies its concrete game rules.
    in.real();  // Nominal depth.
    p.chips_per_bb = in.chips();
    in.expect("variant");
    const auto variant = in.word();
    require(variant == "nlhe" || variant == "plo4" || variant == "plo5", "invalid variant");
    p.variant = variant == "nlhe" ? Variant::nlhe : variant == "plo4" ? Variant::plo4 : Variant::plo5;
    in.expect("utility");
    const auto utility = in.word();
    in.expect("limits");
    o.budget.iterations = input::iteration_limit(in.word());
    // gto_compact_step returns the cumulative iteration count as a signed int.
    if (compact) require(o.budget.iterations <= std::size_t(std::numeric_limits<int>::max()),
                         "iteration limit exceeds the compact ABI return type");
    in.count(1024);  // WebAssembly uses one worker thread per solve.
    o.budget.max_nodes = in.count(2'000'000);
    // Existing browser models use 0 for unlimited work.
    const auto max_work = in.word();
    if (max_work != "0") o.budget.max_work = input::work_limit(max_work);
    o.budget.max_depth = in.count(1024);
    o.budget.max_joint_hands = in.count(3'000'000);
    o.budget.max_policy_cells = 1'000'000;
    if (v2) {
        in.expect("algorithm");
        const auto algorithm = in.word();
        o.algorithm = input::algorithm(algorithm == "vanilla" ? "cfr" : algorithm);
    }
    in.expect("state");
    p.state.actor = in.count(9);
    p.postflop_first = in.count(9);
    p.odd_chip_first = in.count(9);
    p.minimum_bet = in.chips();
    p.state.current_bet = in.chips();
    p.state.last_full_raise = in.chips();
    p.state.external_dead_pot = in.chips();
    const auto opening_limp = in.count(2);
    p.allow_limp = opening_limp == 1;
    p.allow_small_blind_complete = opening_limp == 2;
    p.allow_cold_call = in.flag();
    if (v2) p.state.raises_this_street = in.count(256);
    in.expect("straddle");
    const auto straddler = in.chips();
    const auto straddle = in.chips();
    if (straddler >= 0) p.live_straddle = Straddle{std::size_t(straddler), straddle};
    else require(straddler == -1 && straddle == 0, "invalid absent straddle");
    in.expect("rake");
    std::optional<CashRake> rake;
    if (in.flag()) rake = CashRake{in.real(), in.chips(), in.flag()};
    in.expect("board");
    p.state.board = in.cards(in.count(5));
    in.expect("deck");
    p.runout_deck = in.cards(in.count(52));
    in.expect("seats");
    const auto seat_count = in.count(10);
    for (std::size_t i = 0; i < seat_count; ++i) {
        in.expect("seat");
        Seat seat;
        seat.behind = in.chips();
        seat.committed = in.chips();
        seat.street_committed = in.chips();
        seat.dead_committed = in.chips();
        seat.folded = in.flag();
        const auto acted = in.chips();
        require(acted >= -1, "invalid last acted price");
        if (acted >= 0) seat.last_acted_price = acted;
        const auto count = in.count(300'000);
        for (std::size_t j = 0; j < count; ++j) {
            in.expect("hand");
            const double weight = in.real();
            seat.range.push_back({in.cards(hole_count(p.variant)), weight});
        }
        p.seats.push_back(std::move(seat));
    }
    for (std::size_t st = 0; st < p.sizing.size(); ++st) {
        auto& street = p.sizing[st];
        in.expect(v2 ? "street_tree" : "raises");
        require(in.count(3) == st, "street sizing out of order");
        if (!v2) {
            street.bets = street.raises = sizes(in);
            continue;
        }
        in.expect("max_raises");
        const auto cap = in.chips();
        require(cap >= -1, "invalid raise cap");
        if (cap >= 0) street.max_raises = std::size_t(cap);
        street.bets = optional_sizes(in, "bets").value_or(std::vector<Size>{});
        street.oop_bets = optional_sizes(in, "oop_bets");
        street.ip_bets = optional_sizes(in, "ip_bets");
        street.raises = optional_sizes(in, "raises").value_or(std::vector<Size>{});
        street.oop_raises = optional_sizes(in, "oop_raises");
        street.ip_raises = optional_sizes(in, "ip_raises");
    }
    if (v2) {
        validate(p);
        in.expect("locks");
        const auto locks = in.count(4096);
        for (std::size_t i = 0; i < locks; ++i) read_lock(in, p);
    }
    if (v2 && in.consume("preflop_sizes")) {
        const auto count = in.count(4096);
        for (std::size_t i = 0; i < count; ++i) {
            in.expect("preflop_size");
            auto history = browser_history(in.word(), p);
            p.preflop_overrides.push_back({std::move(history), sizes(in)});
        }
    }
    Icm icm;
    if (utility == "icm" || utility == "pko") {
        in.expect("prizes");
        const auto count = in.count(16);
        for (std::size_t i = 0; i < count; ++i) {
            icm.prizes.push_back(in.real());
            model.prize_pool += icm.prizes.back();
        }
        in.expect("outside");
        const auto outside = in.count(16);
        for (std::size_t i = 0; i < outside; ++i) icm.off_table_stacks.push_back(in.chips());
    }
    Bounties bounties;
    if (utility == "pko" || utility == "chip_ev_pko") {
        in.expect("bounties");
        bounties.cash_fraction = in.real();
        bounties.progressive_value_factor = in.real();
        for (std::size_t i = 0; i < seat_count; ++i) bounties.by_seat.push_back(in.real());
    }
    if (utility == "icm") p.utility = std::move(icm);
    else if (utility == "pko") p.utility = Pko{std::move(icm), std::move(bounties)};
    else if (utility == "chip_ev_pko") p.utility = ChipEvPko{std::move(bounties)};
    else {
        require(utility == "chip_ev", "invalid utility");
        p.utility = ChipEv{rake};
    }
    if (compact && in.consume("checkdown_samples")) o.checkdown_samples = in.count(128);
    if (compact && in.consume("target_nash_conv")) {
        const double unit = model.prize_pool > 0 ? model.prize_pool / 100.0 : double(p.chips_per_bb);
        model.options.target_nash_conv = input::nash_target(in.word(), unit);
    }
    in.end();
    return model;
}

enum class StudySampling { none, opening, general };

ReplayResult apply_trace(Problem& problem, Tokens& trace, SolveOptions& options, double prize_pool, StudySampling& sampling) {
    const ForcedPosts forced{trace.count(9), trace.count(9), trace.count(9), trace.chips(), trace.chips()};
    const auto target_street = trace.count(3);
    const auto actor = trace.count(9);
    const auto count = trace.count(128);
    Problem start = problem;
    start.sizing = {};
    start.locks.clear();
    start.preflop_overrides.clear();
    start.runout_deck.clear();
    History history;
    std::size_t current_street = 0;
    for (std::size_t i = 0; i < count; ++i) {
        const auto step = trace.word();
        if (step == "act") {
            const auto seat = trace.count(9);
            const auto action = parse_action(trace.word());
            if (action.kind == ActionKind::raise_to) {
                start.sizing[current_street].bets.push_back(ToChips{action.to});
                start.sizing[current_street].raises.push_back(ToChips{action.to});
            }
            history.emplace_back(PlayedAction{seat, action});
        } else {
            ++current_street;
            require((current_street == 1 && step == "flop") ||
                (current_street == 2 && step == "turn") || (current_street == 3 && step == "river"),
                "invalid replay street order");
            history.emplace_back(DealCards{trace.cards(current_street == 1 ? 3 : 1)});
        }
    }
    problem.runout_deck = trace.cards(trace.count(52));
    if (trace.consume("checkdown_samples")) options.checkdown_samples = trace.count(128);
    if (trace.consume("checkdown_exact")) options.checkdown_exact = trace.flag();
    require(!(options.checkdown_exact && options.checkdown_samples), "cannot combine exact and sampled checkdown");
    if (trace.consume("target_nash_conv")) {
        const double unit = prize_pool > 0 ? prize_pool / 100.0 : double(problem.chips_per_bb);
        options.target_nash_conv = input::nash_target(trace.word(), unit);
    }
    if (trace.consume("target_max_seat_gain"))
        options.target_max_seat_gain = input::nash_target(trace.word(), double(problem.chips_per_bb));
    if (trace.consume("sampled_preflop")) sampling = StudySampling::opening;
    else if (trace.consume("sampled_study")) sampling = StudySampling::general;
    if (options.target_max_seat_gain)
        require(sampling == StudySampling::general && target_street == 0 && problem.variant == Variant::nlhe &&
            std::holds_alternative<ChipEv>(problem.utility), "invalid preflop response-bound target");
    if (sampling != StudySampling::none) {
        require(!options.checkdown_samples && !options.checkdown_exact && (!options.target_nash_conv || (sampling == StudySampling::general && target_street > 0)),
            "invalid sampled Study trace");
        if (sampling == StudySampling::opening)
            require(target_street == 0 && count == 0, "sampled opening requires the initial preflop decision");
    }
    std::vector<NodeLock> sampled_locks;
    if (trace.consume("study_locks")) {
        require(sampling == StudySampling::general && target_street > 0,
            "sampled Study locks require a postflop decision");
        const auto locks = trace.count(1326);
        for (std::size_t i = 0; i < locks; ++i) {
            NodeLock lock{actor, {}, trace.cards(hole_count(problem.variant)), {}};
            const auto choices = trace.count(8);
            for (std::size_t j = 0; j < choices; ++j) {
                const auto action = parse_action(trace.word());
                const auto weight = trace.real();
                lock.actions.push_back({action, weight});
            }
            sampled_locks.push_back(std::move(lock));
        }
    }
    trace.end();
    auto result = replay(start, forced, history);
    if (const auto* error = std::get_if<Error>(&result)) throw *error;
    auto snapshot = std::get<ReplayResult>(std::move(result));
    require(std::size_t(street(snapshot.state.board.size())) == target_street && snapshot.state.actor == actor,
        "replay did not reach the requested decision");
    problem.state = snapshot.state;
    problem.seats = snapshot.seats;
    if (!sampled_locks.empty()) problem.locks = std::move(sampled_locks);
    return snapshot;
}

template<class Range, class Write>
void array(std::ostream& out, const Range& values, Write write) {
    out << '[';
    bool sep = false;
    for (const auto& value : values) {
        if (sep) out << ',';
        sep = true;
        write(value);
    }
    out << ']';
}

const char* algorithm_name(Algorithm algorithm) {
    return algorithm == Algorithm::dcfr ? "dcfr" : algorithm == Algorithm::cfr_plus ? "cfr_plus" : "vanilla";
}

const char* stop_reason_name(StopReason reason) {
    return reason == StopReason::target_reached ? "target_reached"
        : reason == StopReason::work_budget ? "work_budget" : "iteration_limit";
}

void write_row(std::ostream& out, const StrategyRow& row, const std::string& root) {
    std::vector<int> cards;
    for (const auto& c : row.decision.hand) cards.push_back(card(c));
    std::sort(cards.begin(), cards.end());
    std::string id;
    for (const auto c : cards) id += std::to_string(c) + ',';
    id += '|' + root;
    for (const auto& entry : row.decision.history) {
        if (const auto* action = std::get_if<PlayedAction>(&entry)) {
            id += '/' + std::to_string(action->seat) + '=' + action_label(action->action);
        } else {
            id += "/board,";
            for (const auto& c : std::get<DealCards>(entry).cards) id += std::to_string(card(c)) + ',';
        }
    }
    out << "{\"player\":" << row.decision.seat << ",\"information_set\":" << std::quoted(id) << ",\"actions\":";
    array(out, row.actions, [&](const ActionStat& a) { out << std::quoted(action_label(a.choice.action)); });
    out << ",\"probabilities\":";
    array(out, row.actions, [&](const ActionStat& a) { out << a.choice.probability; });
    out << ",\"reach\":" << row.reach.value_or(0) << ",\"counterfactual_reach\":" << row.counterfactual_reach.value_or(0)
        << ",\"action_evs\":";
    array(out, row.actions, [&](const ActionStat& a) {
        if (a.conditional_ev) out << *a.conditional_ev;
        else out << "null";
    });
    if (row.showdown_equity) out << ",\"equity\":" << *row.showdown_equity;
    out << '}';
}

using riverbench::wasm_result::last_error;
using riverbench::wasm_result::output;
std::map<std::uint32_t, std::unique_ptr<SolveSession>> sessions;
std::uint32_t next_session = 1;

template<class Run>
int checked(Run run) {
    last_error.clear();
    try {
        return run();
    } catch (const Error& e) {
        last_error = e.message;
        return e.code == ErrorCode::budget_exceeded ? 2 : 1;
    } catch (const std::bad_alloc&) {
        last_error = "WASM allocation failed";
        return 2;
    } catch (const std::exception& e) {
        last_error = e.what();
        return 1;
    }
}

SolveSession& session(std::uint32_t id) {
    const auto found = sessions.find(id);
    require(found != sessions.end(), "unknown WASM session");
    return *found->second;
}

void write_compact(const Problem& p, const SolveResult& result) {
    const auto root = root_history(p);
    const auto street_name = p.state.board.size() == 3 ? "flop" : p.state.board.size() == 4 ? "turn" : p.state.board.size() == 5 ? "river" : "preflop";
    const auto variant = p.variant == Variant::nlhe ? "nlhe" : p.variant == Variant::plo4 ? "plo4" : "plo5";
    std::vector<std::set<std::string>> supported(p.seats.size());
    for (const auto& row : result.strategy) supported[row.decision.seat].insert(hand_key(row.decision.hand));
    std::vector<std::size_t> counts;
    for (std::size_t i = 0; i < p.seats.size(); ++i) {
        if (!p.seats[i].folded) counts.push_back(supported[i].size());
    }
    std::ostringstream out;
    out << std::setprecision(std::numeric_limits<double>::max_digits10)
        << "{\"engine\":\"cpp17\",\"schema\":\"river-gto-compact-" << street_name << "/v1\""
        << ",\"variant\":" << std::quoted(variant) << ",\"algorithm\":" << std::quoted(algorithm_name(result.algorithm))
        << ",\"chips_per_bb\":" << p.chips_per_bb << ",\"iterations\":" << result.iterations_completed
        << ",\"stop_reason\":" << std::quoted(stop_reason_name(result.stop_reason))
        << ",\"nodes\":" << result.nodes << ",\"public_nodes\":" << result.nodes
        << ",\"compatible_deals\":" << result.joint_hands << ",\"supported_hands\":";
    array(out, counts, [&](auto value) { out << value; });
    out << ",\"nash_conv\":" << result.evaluation.nash_conv
        << ",\"constrained_nash_conv\":" << result.evaluation.nash_conv
        << ",\"locked_information_sets\":" << p.locks.size() << ",\"expected_utilities\":";
    array(out, result.evaluation.expected_utility_by_seat, [&](double value) { out << value; });
    out << ",\"strategy\":";
    array(out, result.strategy, [&](const StrategyRow& row) { write_row(out, row, root); });
    out << '}';
    output = out.str();
}
}

extern "C" {
#ifdef __wasm__
__attribute__((import_module("env"), import_name("gto_full_tree_progress")))
#endif
void gto_full_tree_progress(unsigned percent);

#include "packed_tree_abi.inc"

int gto_engine_abi() { return 0x43505017; }
void* gto_alloc(std::uint32_t bytes) { return std::malloc(bytes); }
void gto_free(void* data) { std::free(data); }
const char* gto_last_error() { return last_error.c_str(); }
const char* gto_output_data() { return output.data(); }
std::uint32_t gto_output_size() { return std::uint32_t(output.size()); }

int gto_rank_hand(int variant, const std::uint32_t* hand, std::uint32_t count, const std::uint32_t* board) {
    int strength = 0;
    const int status = checked([&] {
        require(variant >= 0 && variant <= 2, "invalid variant");
        const auto game = static_cast<Variant>(variant);
        require(count == std::uint32_t(hole_count(game)), "invalid hand length");
        Cards h, b;
        for (std::uint32_t i = 0; i < count; ++i) {
            require(hand[i] < 52, "invalid hole card");
            h.push_back(code(int(hand[i])));
        }
        for (std::uint32_t i = 0; i < 5; ++i) {
            require(board[i] < 52, "invalid board card");
            b.push_back(code(int(board[i])));
        }
        require(!(mask(h) & mask(b)), "hand overlaps board");
        int score = rank(game, b, h);
        int place = 1;
        while (score > 0) {
            const int digit = score % 14;
            strength += digit * place;
            place *= 15;
            score /= 14;
        }
        return 0;
    });
    return status ? 0 : strength;
}

std::uint32_t gto_compact_create(const char* data, std::uint32_t length, std::uint32_t flags) {
    std::uint32_t id = 0;
    checked([&] {
        output.clear();
        auto model = read_model(data, length, true);
        model.options.initial_street_only = (flags & 4) != 0;
        auto solver = std::make_unique<SolveSession>(std::move(model.problem), model.options);
        id = next_session++;
        sessions.emplace(id, std::move(solver));
        return 0;
    });
    return id;
}

int gto_compact_step(std::uint32_t id, std::uint32_t count) {
    int done = 0;
    const auto status = checked([&] {
        done = int(session(id).step(count));
        return 0;
    });
    return status ? -1 : done;
}

int gto_compact_is_done(std::uint32_t id) {
    int done = 0;
    const auto status = checked([&] {
        done = session(id).done();
        return 0;
    });
    return status ? -1 : done;
}

int gto_compact_finalize(std::uint32_t id) {
    return checked([&] {
        output.clear();
        auto& s = session(id);
        // Compact finalization completes the budget even when step() was never called.
        if (!s.done()) s.step(std::numeric_limits<std::size_t>::max());
        write_compact(s.problem(), s.finalize());
        return 0;
    });
}

void gto_compact_destroy(std::uint32_t id) { sessions.erase(id); }

int gto_solve_full_tree(const char* model_data, std::uint32_t model_len, const char* trace_data, std::uint32_t trace_len) {
    return checked([&] {
        output.clear();
        auto model = read_model(model_data, model_len);
        auto& p = model.problem;
        Tokens trace(trace_data, trace_len);
        auto& o = model.options;
        auto sampling = StudySampling::none;
        const auto snapshot = apply_trace(p, trace, o, model.prize_pool, sampling);
        o.mode = Mode::full_tree;
        // The full set of preflop raises makes nine-seat Study trees larger.
        const bool nine_seat_study_preflop = sampling == StudySampling::general &&
            p.variant == Variant::nlhe && p.state.board.empty() && p.seats.size() == 9;
        const bool multiway_study_flop = sampling == StudySampling::general && p.variant == Variant::nlhe &&
            p.state.board.size() == 3 && std::count_if(p.seats.begin(), p.seats.end(),
                [](const Seat& seat) { return !seat.folded; }) >= 5;
        const std::size_t flop_node_limit = o.budget.iterations > 16 ? 500'000 : 350'000;
        const std::size_t node_limit = multiway_study_flop ? flop_node_limit : nine_seat_study_preflop ? 500'000 : 175'000;
        o.budget.max_nodes = std::min(*o.budget.max_nodes, node_limit);
        o.budget.max_depth = std::min(*o.budget.max_depth, std::size_t(128));
        o.budget.max_joint_hands = std::min(*o.budget.max_joint_hands, std::size_t(25'000));
        o.initial_street_only = true;
        const auto actor = *p.state.actor;
        const auto& seat = p.seats[actor];
        const auto root = root_history(p);
        std::ostringstream out;
        out << std::setprecision(std::numeric_limits<double>::max_digits10)
            << "{\"engine\":\"cpp17\",\"algorithm\":" << std::quoted(sampling == StudySampling::none ? algorithm_name(o.algorithm) : "mccfr");
        std::vector<StrategyRow> rows;
        UtilityUnit utility = model.prize_pool > 0 ? UtilityUnit::prize : UtilityUnit::chips;
        if (sampling != StudySampling::none) {
            o.budget.max_policy_cells = 12'000'000;
            auto sampled = sampling == StudySampling::opening
                ? sample_opening_preflop(p, o, gto_full_tree_progress)
                : sample_study(p, o, gto_full_tree_progress);
            rows = std::move(sampled.rows);
            out << ",\"iterations\":" << (sampled.completed_rounds ? sampled.completed_rounds : o.budget.iterations)
                << ",\"stopReason\":" << std::quoted(sampled.target_reached ? "target_reached" : "iteration_limit")
                << ",\"nodes\":" << sampled.nodes << ",\"jointHands\":0,\"checkdownSamples\":0,\"nashConv\":";
            const auto& metric = sampled.model_nash_conv;
            if (metric && metric->exhaustive) out << metric->value;
            else out << "null";
            out
                << (sampling == StudySampling::opening ? ",\"sampledPreflop\":" : ",\"sampledStudy\":")
                << "{\"updateRule\":" << std::quoted(algorithm_name(o.algorithm))
                << ",\"trainingDealsPerSeed\":" << sampled.training_deals_per_seed
                << ",\"evaluationDealsPerSeed\":" << sampled.evaluation_deals_per_seed
                << ",\"maxFrequencyDrift\":" << sampled.max_frequency_drift
                << ",\"unstableClasses\":" << sampled.unstable_classes
                << ",\"lastStrategyStreet\":" << sampled.last_strategy_street;
            if (metric) {
                out << ",\"modelNashConv\":{\"value\":" << metric->value << ",\"deals\":" << metric->deals
                    << ",\"exhaustive\":" << (metric->exhaustive ? "true" : "false");
                if (metric->upper) out << ",\"upper95\":" << *metric->upper;
                out << '}';
            }
            if (const auto& estimate = sampled.nash_conv_estimate) {
                out << ",\"nashConvEstimate\":{\"gain\":" << estimate->gain
                    << ",\"validationDealsPerSeed\":" << estimate->validation_deals_per_seed;
                if (estimate->standard_error)
                    out << ",\"standardError\":" << *estimate->standard_error;
                out << '}';
            }
            if (const auto& bound = sampled.response_upper_bound) {
                out << ",\"responseUpperBound\":{\"maxGain\":" << bound->max_gain
                    << ",\"confidence\":" << bound->confidence
                    << ",\"deployedPolicy\":" << (bound->deployed_policy ? "true" : "false")
                    << ",\"validationDealsPerSeed\":" << bound->validation_deals_per_seed << '}';
            }
            out << '}';
        } else {
            auto result = solve_with_progress(p, o, gto_full_tree_progress);
            if (const auto* error = std::get_if<Error>(&result)) throw *error;
            auto& solved = std::get<SolveResult>(result);
            utility = solved.utility_unit;
            rows = std::move(solved.strategy);
            if (solved.algorithm == Algorithm::cfr || solved.algorithm == Algorithm::dcfr)
                out << ",\"cfrUpdate\":" << std::quoted(input::cfr_update_name(solved.cfr_update));
            out << ",\"iterations\":" << solved.iterations_completed
                << ",\"stopReason\":" << std::quoted(stop_reason_name(solved.stop_reason))
                << ",\"nodes\":" << solved.nodes
                << ",\"jointHands\":" << solved.joint_hands << ",\"checkdownSamples\":" << o.checkdown_samples
                << ",\"nashConv\":" << solved.evaluation.nash_conv;
        }
        out << ",\"checkdownExact\":" << (o.checkdown_exact ? "true" : "false")
            << ",\"runoutDeckSize\":" << (p.runout_deck.empty() ? 52 : p.runout_deck.size())
            << ",\"rootBoardCards\":" << p.state.board.size()
            << ",\"utilityUnit\":" << std::quoted(utility == UtilityUnit::chips ? "chips" : "prize")
            << ",\"chipsPerBb\":" << p.chips_per_bb
            << ",\"prizePool\":" << model.prize_pool << ",\"pot\":" << snapshot.pot << ",\"stack\":" << seat.behind
            << ",\"allInTo\":" << seat.behind + seat.street_committed
            << ",\"call\":" << std::min(seat.behind, price_to_call(p, table(p)) - seat.street_committed) << ",\"rows\":[";
        bool sep = false;
        for (const auto& row : rows) {
            if (row.decision.seat != actor || !row.decision.history.empty()) continue;
            if (sep) out << ',';
            sep = true;
            write_row(out, row, root);
        }
        out << "]}";
        output = out.str();
        return 0;
    });
}
}
