#include "input.hpp"
#include "internal.hpp"
#include "parse.hpp"
#include <charconv>

namespace riverbench::spot {
    using namespace solver;
    using namespace solver::impl;

    std::string root_history(const Problem &problem) {
        std::string out;
        for(const auto &c: problem.state.board) out += '/' + std::to_string(card(c));
        return out;
    }

    namespace {
        struct Tokens {
            std::istringstream stream;
            explicit Tokens(std::string_view text): stream(std::string(text)) {}
            std::string word() {
                std::string value;
                require(bool(stream >> value), "unexpected end of WASM model");
                return value;
            }
            void expect(std::string_view label) { require(word() == label, "expected " + std::string(label)); }
            bool consume(std::string_view label) {
                stream >> std::ws;
                auto pos = stream.tellg();
                if(stream.eof()) return false;
                if(word() == label) return true;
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
                while(n--) out.push_back(word());
                return out;
            }
            void end() {
                stream >> std::ws;
                require(stream.eof(), "unexpected data at end of WASM model");
            }
        };

        std::vector<Size> sizes(Tokens &in) {
            std::vector<Size> list;
            const auto count = in.count(256);
            for(std::size_t i = 0; i < count; ++i) {
                const auto kind = in.word();
                if(kind == "to") list.push_back(ToChips{in.chips()});
                else if(kind == "pot") list.push_back(PotFraction{in.real()});
                else if(kind == "minraise") list.push_back(MinRaise{});
                else if(kind == "allin") list.push_back(AllIn{});
                else require(false, "invalid sizing kind: " + kind);
            }
            return list;
        }

        std::optional<std::vector<Size>> optional_sizes(Tokens &in, std::string_view label) {
            in.expect(label);
            return in.flag() ? std::optional<std::vector<Size>>(sizes(in)) : std::nullopt;
        }

        Action parse_action(const std::string &name) { return input::action(name.starts_with("raise:") ? "raise_to:" + name.substr(6) : name); }

        Cards numbered_cards(const std::string &token) {
            Cards cards;
            std::istringstream in(token);
            std::string value;
            while(std::getline(in, value, ',')) {
                const auto index = input::index_(value);
                require(index < 52, "card number out of bounds");
                cards.push_back(code(int(index)));
            }
            return cards;
        }

        History browser_history(std::string path, const Problem &problem) {
            if(path == "-") path.clear();
            const auto root = root_history(problem);
            require(path.starts_with(root), "history does not start on the root board");
            std::istringstream in(path.substr(root.size()));
            History history;
            std::string entry;
            while(std::getline(in, entry, '/')) {
                if(entry.empty()) continue;
                if(entry.starts_with("board,")) {
                    history.emplace_back(DealCards{numbered_cards(entry.substr(6))});
                } else {
                    const auto delim = entry.find('=');
                    require(delim != std::string::npos, "invalid action history");
                    history.emplace_back(PlayedAction{input::index_(entry.substr(0, delim)), parse_action(entry.substr(delim + 1))});
                }
            }
            return history;
        }

        void read_lock(Tokens &in, Problem &problem) {
            in.expect("lock");
            NodeLock lock;
            lock.seat = in.count(9);
            const auto hand = in.word();
            if(hand != "*") { lock.hand = !hand.contains(',') ? input::cards(hand) : numbered_cards(hand); }
            lock.history = browser_history(in.word(), problem);
            auto t = table(problem);
            History prefix;
            for(const auto &entry: lock.history) {
                if(const auto *played = std::get_if<PlayedAction>(&entry)) {
                    const auto menu = actions(problem, t, prefix);
                    require(t.s.actor == played->seat && std::any_of(menu.begin(), menu.end(), [&](Action a) { return same(a, played->action); }), "illegal action in lock history");
                    act(problem, t, played->action);
                } else {
                    const auto &dealt = std::get<DealCards>(entry).cards;
                    require(!t.s.actor && dealt.size() == (t.s.board.empty() ? 3u : 1u), "illegal deal in lock history");
                    deal(problem, t, dealt);
                }
                prefix.push_back(entry);
            }
            require(t.s.actor == lock.seat, "lock player does not act at this node");
            const auto menu = actions(problem, t, prefix);
            require(in.count(256) == menu.size(), "lock does not match legal actions");
            for(auto action: menu) lock.actions.push_back({action, in.real()});
            problem.locks.push_back(std::move(lock));
        }

    }

    Model read_model(std::string_view text, bool compact) {
        Tokens in(text);
        const auto version = in.word();
        const bool v2 = version == "river-gto-v2";
        require(v2 || version == "river-gto-v1", "unknown browser model version");
        Model model;
        auto &p = model.problem;
        auto &o = model.options;
        in.expect("mode");
        in.word(); // The serialized profile already supplies its concrete game rules.
        in.real(); // Nominal depth.
        p.chips_per_bb = in.chips();
        in.expect("variant");
        const auto variant = in.word();
        require(variant == "nlhe" || variant == "plo4" || variant == "plo5", "invalid variant");
        p.variant = variant == "nlhe" ? Variant::nlhe : variant == "plo4" ? Variant::plo4 : Variant::plo5;
        in.expect("utility");
        const auto utility = in.word();
        in.expect("limits");
        const auto iterations = in.word();
        o.budget.iterations = iterations == "0" ? 0 : input::iteration_limit(iterations);
        // gto_compact_step returns the cumulative iteration count as a signed int.
        if(compact) require(o.budget.iterations <= std::size_t(std::numeric_limits<int>::max()), "iteration limit exceeds the compact ABI return type");
        in.count(1024); // WebAssembly uses one worker thread per solve.
        o.budget.max_nodes = input::node_limit(in.word());
        // Existing browser models use 0 for unlimited work.
        const auto max_work = in.word();
        if(max_work != "0") o.budget.max_work = input::work_limit(max_work);
        o.budget.max_depth = in.count(1024);
        o.budget.max_joint_hands = in.count(3'000'000);
        o.budget.max_policy_cells = 1'000'000;
        if(v2 && in.consume("backend")) {
            require(!compact, "named backends require a spot solve");
            model.backend = in.word();
            if(model.backend == "mccfr") {
                o.algorithm = Algorithm::cfr;
                if(in.consume("update_rule")) o.algorithm = input::algorithm(in.word());
            }
        } else if(v2) {
            in.expect("algorithm");
            o.algorithm = input::algorithm(in.word());
        }
        require(!model.backend.empty() || o.budget.iterations, "iterations must be positive");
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
        if(v2) p.state.raises_this_street = in.count(256);
        in.expect("straddle");
        const auto straddler = in.chips();
        const auto straddle = in.chips();
        if(straddler >= 0) p.live_straddle = Straddle{std::size_t(straddler), straddle};
        else require(straddler == -1 && straddle == 0, "invalid absent straddle");
        in.expect("rake");
        std::optional<CashRake> rake;
        if(in.flag()) rake = CashRake{in.real(), in.chips(), in.flag()};
        in.expect("board");
        p.state.board = in.cards(in.count(5));
        in.expect("deck");
        p.runout_deck = in.cards(in.count(52));
        in.expect("seats");
        const auto seat_count = in.count(10);
        for(std::size_t i = 0; i < seat_count; ++i) {
            in.expect("seat");
            Seat seat;
            seat.behind = in.chips();
            seat.committed = in.chips();
            seat.street_committed = in.chips();
            seat.dead_committed = in.chips();
            seat.folded = in.flag();
            const auto acted = in.chips();
            require(acted >= -1, "invalid last acted price");
            if(acted >= 0) seat.last_acted_price = acted;
            const auto count = in.count(300'000);
            for(std::size_t j = 0; j < count; ++j) {
                in.expect("hand");
                const double weight = in.real();
                seat.range.push_back({in.cards(hole_count(p.variant)), weight});
            }
            p.seats.push_back(std::move(seat));
        }
        for(std::size_t st = 0; st < p.sizing.size(); ++st) {
            auto &street = p.sizing[st];
            in.expect(v2 ? "street_tree" : "raises");
            require(in.count(3) == st, "street sizing out of order");
            if(!v2) {
                street.bets = street.raises = sizes(in);
                continue;
            }
            in.expect("max_raises");
            const auto cap = in.chips();
            require(cap >= -1, "invalid raise cap");
            if(cap >= 0) street.max_raises = std::size_t(cap);
            street.bets = optional_sizes(in, "bets").value_or(std::vector<Size>{});
            street.oop_bets = optional_sizes(in, "oop_bets");
            street.ip_bets = optional_sizes(in, "ip_bets");
            street.raises = optional_sizes(in, "raises").value_or(std::vector<Size>{});
            street.oop_raises = optional_sizes(in, "oop_raises");
            street.ip_raises = optional_sizes(in, "ip_raises");
        }
        if(v2) {
            validate(p);
            in.expect("locks");
            const auto locks = in.count(4096);
            for(std::size_t i = 0; i < locks; ++i) read_lock(in, p);
        }
        if(v2 && in.consume("preflop_sizes")) {
            const auto count = in.count(4096);
            for(std::size_t i = 0; i < count; ++i) {
                in.expect("preflop_size");
                auto history = browser_history(in.word(), p);
                p.preflop_overrides.push_back({std::move(history), sizes(in)});
            }
        }
        Icm icm;
        if(utility == "icm" || utility == "pko") {
            in.expect("prizes");
            const auto count = in.count(16);
            for(std::size_t i = 0; i < count; ++i) {
                icm.prizes.push_back(in.real());
                model.prize_pool += icm.prizes.back();
            }
            in.expect("outside");
            const auto outside = in.count(16);
            for(std::size_t i = 0; i < outside; ++i) icm.off_table_stacks.push_back(in.chips());
        }
        Bounties bounties;
        if(utility == "pko" || utility == "chip_ev_pko") {
            in.expect("bounties");
            bounties.cash_fraction = in.real();
            bounties.progressive_value_factor = in.real();
            for(std::size_t i = 0; i < seat_count; ++i) bounties.by_seat.push_back(in.real());
        }
        if(utility == "icm") p.utility = std::move(icm);
        else if(utility == "pko") p.utility = Pko{std::move(icm), std::move(bounties)};
        else if(utility == "chip_ev_pko") p.utility = ChipEvPko{std::move(bounties)};
        else {
            require(utility == "chip_ev", "invalid utility");
            p.utility = ChipEv{rake};
        }
        if(compact && in.consume("checkdown_samples")) o.checkdown_samples = in.count(128);
        if(compact && in.consume("target_nash_conv")) {
            const double unit = model.prize_pool > 0 ? model.prize_pool / 100.0 : double(p.chips_per_bb);
            model.options.target_nash_conv = input::nash_target(in.word(), unit);
        }
        in.end();
        return model;
    }

    ReplayResult apply_trace(Model &model, std::string_view text, SamplingMode &sampling) {
        Tokens trace(text);
        auto &problem = model.problem;
        auto &options = model.options;
        const double prize_pool = model.prize_pool;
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
        for(std::size_t i = 0; i < count; ++i) {
            const auto step = trace.word();
            if(step == "act") {
                const auto seat = trace.count(9);
                const auto action = parse_action(trace.word());
                if(action.kind == ActionKind::raise_to) {
                    start.sizing[current_street].bets.push_back(ToChips{action.to});
                    start.sizing[current_street].raises.push_back(ToChips{action.to});
                }
                history.emplace_back(PlayedAction{seat, action});
            } else {
                ++current_street;
                require((current_street == 1 && step == "flop") || (current_street == 2 && step == "turn") || (current_street == 3 && step == "river"), "invalid replay street order");
                history.emplace_back(DealCards{trace.cards(current_street == 1 ? 3 : 1)});
            }
        }
        problem.runout_deck = trace.cards(trace.count(52));
        if(trace.consume("checkdown_samples")) options.checkdown_samples = trace.count(128);
        if(trace.consume("checkdown_exact")) options.checkdown_exact = trace.flag();
        require(!(options.checkdown_exact && options.checkdown_samples), "cannot combine exact and sampled checkdown");
        if(trace.consume("target_nash_conv")) {
            const double unit = prize_pool > 0 ? prize_pool / 100.0 : double(problem.chips_per_bb);
            options.target_nash_conv = input::nash_target(trace.word(), unit);
        }
        if(trace.consume("target_max_seat_gain")) options.target_max_seat_gain = input::nash_target(trace.word(), double(problem.chips_per_bb));
        if(trace.consume("sampled_preflop")) sampling = SamplingMode::opening;
        else if(trace.consume("sampled_study")) sampling = SamplingMode::general;
        if(!model.backend.empty()) {
            require(model.backend == "mccfr" || sampling == SamplingMode::none, "sampling trace requires the mccfr backend");
            if(model.backend == "mccfr" && sampling == SamplingMode::none) sampling = SamplingMode::general;
        }
        if(options.target_max_seat_gain) require(sampling == SamplingMode::general && target_street == 0 && problem.variant == Variant::nlhe && std::holds_alternative<ChipEv>(problem.utility), "invalid preflop response-bound target");
        if(sampling != SamplingMode::none) {
            require(!options.checkdown_samples && !options.checkdown_exact && (!options.target_nash_conv || (sampling == SamplingMode::general && target_street > 0)), "invalid sampled spot trace");
            if(sampling == SamplingMode::opening) require(target_street == 0 && count == 0, "sampled opening requires the initial preflop decision");
        }
        std::vector<NodeLock> sampled_locks;
        if(trace.consume("study_locks")) {
            require(sampling == SamplingMode::general && target_street > 0, "sampled spot locks require a postflop decision");
            const auto locks = trace.count(1326);
            for(std::size_t i = 0; i < locks; ++i) {
                NodeLock lock{actor, {}, trace.cards(hole_count(problem.variant)), {}};
                const auto choices = trace.count(8);
                for(std::size_t j = 0; j < choices; ++j) {
                    const auto action = parse_action(trace.word());
                    const auto weight = trace.real();
                    lock.actions.push_back({action, weight});
                }
                sampled_locks.push_back(std::move(lock));
            }
        }
        trace.end();
        auto result = replay(start, forced, history);
        if(const auto *error = std::get_if<Error>(&result)) throw *error;
        auto snapshot = std::get<ReplayResult>(std::move(result));
        require(std::size_t(street(snapshot.state.board.size())) == target_street && snapshot.state.actor == actor, "replay did not reach the requested decision");
        problem.state = snapshot.state;
        problem.seats = snapshot.seats;
        if(!sampled_locks.empty()) problem.locks = std::move(sampled_locks);
        return snapshot;
    }
}
