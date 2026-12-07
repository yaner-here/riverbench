#include "parse.hpp"
#include "internal.hpp"
#include <charconv>
#include <cstdlib>
#include <cstring>
#include <ranges>

namespace riverbench::input {
    using namespace solver::impl;
    using Tokens = std::vector<std::string>;
    Chips number(const std::string &s) {
        Chips x{};
        auto r = std::from_chars(s.data(), s.data() + s.size(), x);
        require(r.ec == std::errc{} && r.ptr == s.data() + s.size(), "invalid integer " + s);
        return x;
    }
    namespace {
        template<typename T> T unsigned_number(const std::string &text, const char *expected, bool positive = false) {
            T value{};
            const auto end = text.data() + text.size();
            const auto parsed = std::from_chars(text.data(), end, value);
            require(parsed.ec == std::errc{} && parsed.ptr == end && (!positive || value != 0), std::string(expected) + ": " + text);
            return value;
        }
    }

    size_t index_(const std::string &text) { return unsigned_number<size_t>(text, "expected a nonnegative integer in range"); }
    size_t iteration_limit(const std::string &text) { return unsigned_number<size_t>(text, "iterations must be a positive integer in range", true); }
    std::optional<size_t> node_limit(const std::string &text) {
        if(text == "unlimited") return std::nullopt;
        return index_(text);
    }
    std::optional<std::uint64_t> work_limit(const std::string &text) {
        if(text == "unlimited") return std::nullopt;
        return unsigned_number<std::uint64_t>(text, "max work must be unlimited or a positive 64-bit integer", true);
    }

    static double real(const std::string &s) {
        size_t n;
        double x = std::stod(s, &n);
        require(n == s.size() && std::isfinite(x), "invalid number");
        return x;
    }
    std::optional<double> nash_target(const std::string &text, double unit) {
        if(text == "none") return std::nullopt;
        const char *begin = text.c_str();
        char *end = nullptr;
        const double value = std::strtod(begin, &end);
        const std::string error = "NashConv target must be none or a representable finite nonnegative number: " + text;
        require(end != begin && end == begin + text.size() && std::isfinite(value) && value >= 0, error);
        if(value == 0) {
            // Some C runtimes set ERANGE both for rounded zero and for representable
            // subnormals. An exact textual zero has only zeros in its significand.
            const char *digits = begin + std::strspn(begin, " +-\t\r\n\f\v");
            const bool hex = digits[0] == '0' && (digits[1] == 'x' || digits[1] == 'X');
            if(hex) digits += 2;
            const char *stop = digits + std::strspn(digits, "0.");
            require(stop == end || (hex ? *stop == 'p' || *stop == 'P' : *stop == 'e' || *stop == 'E'), error);
        }
        const double target = value * unit;
        require(std::isfinite(target) && (value == 0 || target > 0), "NashConv target is out of range in solver utility units");
        return target;
    }
    bool flag(const std::string &s) {
        require(s == "0" || s == "1", "expected 0 or 1");
        return s == "1";
    }
    Action action(const std::string &s) {
        if(s == "check") return {ActionKind::check};
        if(s == "fold") return {ActionKind::fold};
        if(s == "call") return {ActionKind::call};
        const std::string prefix = "raise_to:";
        if(s.starts_with(prefix)) return {ActionKind::raise_to, number(s.substr(prefix.size()))};
        fail(ErrorCode::invalid_input, "invalid action " + s);
        return {};
    }
    Cards cards(const std::string &s) {
        Cards c;
        require(s.size() % 2 == 0, "invalid card list");
        for(size_t i = 0; i < s.size(); i += 2) c.push_back(s.substr(i, 2));
        return c;
    }
    History parse_history(std::string s) {
        History h;
        if(s == "-") return h;
        std::istringstream in(s);
        std::string part;
        while(std::getline(in, part, '/')) {
            auto i = part.find(':');
            require(i != std::string::npos, "bad history token");
            if(part.substr(0, i) == "deal") h.emplace_back(DealCards{cards(part.substr(i + 1))});
            else h.emplace_back(PlayedAction{index_(part.substr(0, i)), action(part.substr(i + 1))});
        }
        return h;
    }
    Size size_(const std::string &s) {
        if(s == "minraise") return MinRaise{};
        if(s == "allin") return AllIn{};
        if(s.back() == '%') return PotFraction{real(s.substr(0, s.size() - 1)) / 100};
        return ToChips{number(s)};
    }
    Algorithm algorithm(const std::string &s) {
        if(auto parsed = parse_algorithm(s)) return *parsed;
        fail(ErrorCode::invalid_input, "invalid algorithm");
        return {};
    }
    const char *cfr_update_name(CfrUpdate update) {
        switch(update) {
        case CfrUpdate::simultaneous: return "simultaneous";
        case CfrUpdate::alternating: return "alternating";
        }
        throw Error{ErrorCode::invalid_input, "unknown CFR update"};
    }

    Input read(std::istream &file) {
        Input in;
        auto &p = in.p;
        size_t expected_seats = 0, remaining = 0, line = 0;
        bool header = false;
        std::string utility = "chip_ev", raw;
        CashRake rake{};
        bool use_rake = false;
        Icm icm;
        Bounties bounty{};
        while(std::getline(file, raw)) {
            ++line;
            auto comment = raw.find('#');
            if(comment != std::string::npos) raw.resize(comment);
            std::istringstream ss(raw);
            auto w = std::views::istream<std::string>(ss) | std::ranges::to<Tokens>();
            if(w.empty()) continue;
            try {
                auto key = w[0];
                auto count = [&](size_t n) { require(w.size() == n, "unexpected number of fields for " + key); };
                auto list = [&](size_t start) { return w | std::views::drop(start) | std::views::transform(size_) | std::ranges::to<std::vector>(); };
                if(!header) {
                    count(1);
                    require(key == "river-gto-v1", "missing river-gto-v1 header");
                    header = true;
                    continue;
                }
                if(key != "hand") require(remaining == 0, "missing hands before " + key);
                if(key == "variant") {
                    count(2);
                    if(w[1] == "nlhe") p.variant = Variant::nlhe;
                    else if(w[1] == "plo4") p.variant = Variant::plo4;
                    else if(w[1] == "plo5") p.variant = Variant::plo5;
                    else require(false, "unknown variant");
                } else if(key == "mode") {
                    count(4);
                    p.odd_chip_first = index_(w[2]);
                    p.chips_per_bb = number(w[3]);
                    if(w[1] != "custom") p.preset = Preset{w[1], 100};
                } else if(key == "preset") {
                    count(3);
                    p.preset = Preset{w[1], real(w[2])};
                } else if(key == "utility") {
                    count(2);
                    utility = w[1];
                } else if(key == "rake") {
                    count(5);
                    use_rake = flag(w[1]);
                    rake = {real(w[2]), number(w[3]), flag(w[4])};
                } else if(key == "prizes") {
                    for(size_t i = 1; i < w.size(); ++i) icm.prizes.push_back(real(w[i]));
                } else if(key == "off_table") {
                    for(size_t i = 1; i < w.size(); ++i) icm.off_table_stacks.push_back(number(w[i]));
                } else if(key == "bounties") {
                    require(w.size() >= 4, "bounties CASH_FRACTION PROGRESSIVE_FACTOR PER_SEAT...");
                    bounty.cash_fraction = real(w[1]);
                    bounty.progressive_value_factor = real(w[2]);
                    for(size_t i = 3; i < w.size(); ++i) bounty.by_seat.push_back(real(w[i]));
                } else if(key == "limits") {
                    require(w.size() == 7 || w.size() == 8, "limits ITER THREADS NODES WORK DEPTH JOINT [CELLS]");
                    in.o.budget = {iteration_limit(w[1]), index_(w[2]), node_limit(w[3]), work_limit(w[4]), index_(w[5]), index_(w[6]), w.size() == 8 ? index_(w[7]) : 1000000};
                } else if(key == "state") {
                    count(10);
                    if(w[1] == "-1") p.state.actor.reset();
                    else p.state.actor = index_(w[1]);
                    p.postflop_first = index_(w[2]);
                    p.state.current_bet = number(w[3]);
                    p.state.last_full_raise = number(w[4]);
                    p.state.raises_this_street = index_(w[5]);
                    p.minimum_bet = number(w[6]);
                    p.state.external_dead_pot = number(w[7]);
                    p.allow_small_blind_complete = w[8] == "2";
                    p.allow_limp = !p.allow_small_blind_complete && flag(w[8]);
                    p.allow_cold_call = flag(w[9]);
                } else if(key == "straddle") {
                    count(3);
                    if(w[1] != "-1") p.live_straddle = Straddle{index_(w[1]), number(w[2])};
                    else require(number(w[2]) == 0, "straddle amount without seat");
                } else if(key == "board" || key == "deck") {
                    require(w.size() >= 2 && index_(w[1]) == w.size() - 2, "card count mismatch");
                    (key == "board" ? p.state.board : p.runout_deck) = Cards(w.begin() + 2, w.end());
                } else if(key == "seats") {
                    count(2);
                    expected_seats = index_(w[1]);
                    require(expected_seats >= 2 && expected_seats <= 10, "expected 2 to 10 seats");
                } else if(key == "seat") {
                    count(8);
                    require(p.seats.size() < expected_seats, "too many seats");
                    Seat s;
                    s.behind = number(w[1]);
                    s.committed = number(w[2]);
                    s.street_committed = number(w[3]);
                    s.dead_committed = number(w[4]);
                    s.folded = flag(w[5]);
                    if(w[6] != "-1") s.last_acted_price = number(w[6]);
                    remaining = index_(w[7]);
                    p.seats.push_back(s);
                } else if(key == "hand") {
                    require(w.size() >= 3 && remaining > 0, "unexpected hand");
                    --remaining;
                    p.seats.back().range.push_back({Cards(w.begin() + 2, w.end()), real(w[1])});
                } else if(key == "raises" || key == "bets" || key == "sizes" || key == "oop_bets" || key == "ip_bets" || key == "oop_raises" || key == "ip_raises") {
                    require(w.size() >= 2 && index_(w[1]) < 4, "street must be 0..3");
                    auto &s = p.sizing[index_(w[1])];
                    if(key == "raises") {
                        count(3);
                        s.max_raises = index_(w[2]);
                    } else if(key == "bets") s.bets = list(2);
                    else if(key == "sizes") s.raises = list(2);
                    else if(key == "oop_bets") s.oop_bets = list(2);
                    else if(key == "ip_bets") s.ip_bets = list(2);
                    else if(key == "oop_raises") s.oop_raises = list(2);
                    else s.ip_raises = list(2);
                } else if(key == "preflop_override") {
                    require(w.size() >= 2, "missing override history");
                    p.preflop_overrides.push_back({parse_history(w[1]), list(2)});
                } else if(key == "lock") {
                    require(w.size() >= 5, "incomplete lock");
                    NodeLock l{index_(w[1]), parse_history(w[2]), {}, {}};
                    if(w[3] != "*") l.hand = cards(w[3]);
                    for(size_t i = 4; i < w.size(); ++i) {
                        auto at = w[i].find('=');
                        require(at != std::string::npos, "expected ACTION=PROB");
                        l.actions.push_back({action(w[i].substr(0, at)), real(w[i].substr(at + 1))});
                    }
                    p.locks.push_back(std::move(l));
                } else if(key == "posts") {
                    count(6);
                    in.posts = ForcedPosts{index_(w[1]), index_(w[2]), index_(w[3]), number(w[4]), number(w[5])};
                } else if(key == "play") {
                    require(w.size() == 3 || (w.size() == 4 && w[2] == "raise_to"), "invalid play");
                    in.path.emplace_back(PlayedAction{index_(w[1]), action(w.size() == 4 ? w[2] + ":" + w[3] : w[2])});
                } else if(key == "deal") {
                    require(w.size() > 1, "missing deal");
                    in.path.emplace_back(DealCards{Cards(w.begin() + 1, w.end())});
                } else if(key == "algorithm") {
                    count(2);
                    in.o.algorithm = algorithm(w[1]);
                } else if(key == "target_nash_conv") {
                    count(2);
                    in.o.target_nash_conv = nash_target(w[1]);
                } else if(key == "checkdown_exact") {
                    count(2);
                    in.o.checkdown_exact = flag(w[1]);
                } else if(key == "checkdown_samples") {
                    count(2);
                    in.o.checkdown_samples = index_(w[1]);
                } else if(key == "initial_street_only") {
                    count(2);
                    in.o.initial_street_only = flag(w[1]);
                } else require(false, "unknown directive " + key);
            } catch(const Error &e) { fail(e.code, "line " + std::to_string(line) + ": " + e.message); } catch(const std::exception &e) {
                fail(ErrorCode::invalid_input, "line " + std::to_string(line) + ": " + e.what());
            }
        }
        require(header && remaining == 0 && expected_seats == p.seats.size(), "incomplete input");
        if(utility == "chip_ev") p.utility = ChipEv{use_rake ? std::optional<CashRake>(rake) : std::nullopt};
        else if(utility == "icm") p.utility = icm;
        else if(utility == "pko") p.utility = Pko{icm, bounty};
        else if(utility == "chip_ev_pko") p.utility = ChipEvPko{bounty};
        else require(false, "unknown utility");
        return in;
    }
}
