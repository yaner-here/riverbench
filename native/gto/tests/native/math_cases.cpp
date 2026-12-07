// Native mathematical regression suite. Expected values are read directly from
// the rational oracle. No solver CLI, Python, subprocess or generated fixtures.
#include "oracle_json.hpp"
#include "parse.hpp"
#include <algorithm>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <set>
#include <sstream>

using namespace riverbench::solver;
namespace fs = std::filesystem;
namespace input = riverbench::input;
using oracle::Json;

namespace {
    constexpr double exact = 1e-8;

    void check(bool condition, const std::string &label) {
        if(!condition) throw std::runtime_error(label);
    }

    template<class T> void equal_number(T actual, T expected, const std::string &label) {
        if(actual != expected) { throw std::runtime_error(label + " actual " + std::to_string(actual) + ", expected " + std::to_string(expected)); }
    }

    void near(double actual, double expected, double tolerance, const std::string &label) {
        if(!std::isfinite(actual) || !std::isfinite(expected) || !std::isfinite(tolerance) || tolerance < 0 || std::abs(actual - expected) > tolerance) {
            std::ostringstream message;
            message << std::setprecision(14) << label << " actual " << actual << ", expected " << expected << " +/- " << tolerance;
            throw std::runtime_error(message.str());
        }
    }

    template<class T> T success(Result<T> result, const std::string &label) {
        if(auto e = std::get_if<Error>(&result)) throw std::runtime_error(label + ": " + e->message);
        return std::get<T>(std::move(result));
    }

    input::Input open_gto(const fs::path &path) {
        std::ifstream file(path);
        check(bool(file), "cannot open " + path.string());
        try {
            return input::read(file);
        } catch(const Error &e) { throw std::runtime_error(path.string() + ": " + e.message); }
    }

    std::string action_name(Action a) {
        switch(a.kind) {
        case ActionKind::fold: return "fold";
        case ActionKind::call: return "call";
        case ActionKind::check: return "check";
        case ActionKind::raise_to: return "raise_to:" + std::to_string(a.to);
        }
        throw std::runtime_error("unknown action");
    }

    std::vector<std::string> strings(const Json &json) {
        std::vector<std::string> result;
        for(const auto &entry: json.array()) result.push_back(entry.text());
        return result;
    }

    std::string hand_name(const Cards &hand) {
        std::string name;
        for(const auto &card: hand) name += card;
        return name;
    }

    std::set<std::string> expected_legal(const Json &c) {
        if(c.has("legal") || c.has("root_actions")) {
            auto actions = strings(c.at(c.has("legal") ? "legal" : "root_actions"));
            return {actions.begin(), actions.end()};
        }
        // The side-pot threshold cases give the full action menu by private hand.
        std::set<std::string> actions;
        for(const auto &value: c.at("conditional_ev").object().begin()->second.object()) { actions.insert(value.first); }
        return actions;
    }

    void check_actions(const std::vector<Action> &menu, const std::set<std::string> &expected, const std::string &label) {
        std::set<std::string> actual;
        for(auto a: menu) actual.insert(action_name(a));
        if(actual != expected || actual.size() != menu.size()) {
            std::ostringstream detail;
            detail << label << " actual";
            for(const auto &name: actual) detail << ' ' << name;
            detail << ", expected";
            for(const auto &name: expected) detail << ' ' << name;
            throw std::runtime_error(detail.str());
        }
    }

    void seat_values(const std::vector<double> &actual, const Json &expected, double tolerance, const std::string &label) {
        equal_number(actual.size(), expected.array().size(), label + " seat count");
        for(std::size_t i = 0; i < actual.size(); ++i) { near(actual[i], expected.array()[i].fraction(), tolerance, label + " seat " + std::to_string(i)); }
    }

    void check_public(const PublicState &state, const std::vector<Seat> &seats, Chips pot, const Json &root, const std::string &label) {
        check(state.actor.has_value(), label + " missing actor");
        equal_number(*state.actor, std::size_t(root.at("actor").integer()), label + " actor");
        check(state.board == strings(root.at("board")), label + " public board mismatch");
        equal_number(pot, Chips(root.at("pot").integer()), label + " pot");
        equal_number(state.current_bet, Chips(root.at("price").integer()), label + " price");
        equal_number(state.last_full_raise, Chips(root.at("last_full_raise").integer()), label + " last full raise");
        equal_number(state.raises_this_street, std::size_t(root.at("raises_this_street").integer()), label + " raises on street");
        for(const auto *field: {"committed", "behind", "street_committed", "folded", "last_acted_price"}) {
            const auto &values = root.at(field).array();
            equal_number(seats.size(), values.size(), label + " " + field + " count");
            for(std::size_t i = 0; i < seats.size(); ++i) {
                const auto &s = seats[i];
                const auto &expected = values[i];
                const std::string key = field, context = label + " seat " + std::to_string(i) + " " + key;
                if(key == "folded") equal_number(s.folded, std::get<bool>(expected.value), context);
                else if(key == "last_acted_price") {
                    check(s.last_acted_price.has_value() == !expected.null(), context + " null mismatch");
                    if(s.last_acted_price) equal_number(*s.last_acted_price, Chips(expected.integer()), context);
                } else {
                    Chips actual = key == "behind" ? s.behind : key == "committed" ? s.committed : s.street_committed;
                    equal_number(actual, Chips(expected.integer()), context);
                }
            }
        }
    }

    std::string replay_step(const std::variant<PlayedAction, DealCards> &step) {
        if(auto a = std::get_if<PlayedAction>(&step)) {
            std::string kind = action_name(a->action);
            auto at = kind.find(':');
            if(at != std::string::npos) kind[at] = ' ';
            return "play " + std::to_string(a->seat) + " " + kind;
        }
        std::string text = "deal";
        for(const auto &card: std::get<DealCards>(step).cards) text += " " + card;
        return text;
    }

    void check_replay(const fs::path &root, const Json &c) {
        auto start = open_gto(root / c.at("replay").text());
        check(start.posts.has_value(), "missing forced posts");
        auto path = strings(c.at("path"));
        equal_number(start.path.size(), path.size(), "replay history length");
        for(std::size_t i = 0; i < path.size(); ++i) {
            auto actual = replay_step(start.path[i]);
            check(actual == path[i], "replay step " + std::to_string(i) + " actual " + actual + ", expected " + path[i]);
        }
        auto replayed = success(replay(start.p, *start.posts, start.path), "replay");
        check_public(replayed.state, replayed.seats, replayed.pot, c.at("root"), "replay");
        check_actions(replayed.legal_actions, expected_legal(c), "replayed legal actions");
    }

    struct Tolerances {
        double ev = exact, br = exact, nash = exact, action = exact, frequency = exact;
    };

    Tolerances convergence(const Json &c, SolveOptions &options) {
        const auto &id = c.at("id").text();
        const auto &suite = c.at("suite").text();
        const auto pot = double(c.at("root").at("pot").integer());
        // The two source iterations in the 167,834-node ten-way example only
        // demonstrate tree construction. Run the same game for 64 weighted rounds.
        if(id == "ten-way-preflop") {
            options.budget.iterations = 64;
            return {.05, .05, .10, .05, .02};
        }
        if(id.rfind("polarized-bet-", 0) == 0) {
            options.budget.iterations = 20000;
            return {.05, .10, .10, .25, .02};
        }
        if(suite == "action-lines" || c.has("certificate")) {
            // The original matrix limits are 0.3% of the pot for seat EV and
            // 0.5% for NashConv. BR can differ by the sum of these bounds.
            double ev = std::max(.05, .003 * pot), nash = std::max(.10, .005 * pot);
            return {ev, ev + nash, nash, ev + nash, .02};
        }
        if(suite == "preflop-equity") return {.02, .05, .03, .05, .005};
        if(suite == "side-pot-threshold") return {1e-4, 1e-4, 1e-4, .01, 1e-5};
        if(id == "hidden-hand-best-response") return {.01, .01, .01, exact, .005};
        return {};
    }

    void check_values(const SolveResult &result, const Json &c, Tolerances t, bool check_payoff_vector = true) {
        const auto &eval = result.evaluation;
        if(check_payoff_vector) {
            seat_values(eval.expected_utility_by_seat, c.at("ev"), t.ev, "net EV");
            seat_values(eval.best_response_utility_by_seat, c.at("best_response"), t.br, "BR");
        } else {
            // These unrestricted three-player cash games can distribute the same
            // pot differently at distinct equilibria. The locked certificate below
            // verifies each seat's reference EV and its independent best response.
            const auto seats = c.at("ev").array().size();
            equal_number(eval.expected_utility_by_seat.size(), seats, "free strategy EV seats");
            equal_number(eval.best_response_utility_by_seat.size(), seats, "free strategy BR seats");
            double net = std::accumulate(eval.expected_utility_by_seat.begin(), eval.expected_utility_by_seat.end(), 0.);
            near(net, 0, exact, "zero-rake chip conservation");
        }
        near(eval.nash_conv, c.at("nash_conv").fraction(), t.nash, "NashConv");
        check(eval.nash_conv >= 0, "negative NashConv");
        double gains = 0;
        for(std::size_t i = 0; i < eval.expected_utility_by_seat.size(); ++i) {
            double gain = eval.best_response_utility_by_seat[i] - eval.expected_utility_by_seat[i];
            check(std::isfinite(gain) && gain >= -exact, "negative best-response gain at seat " + std::to_string(i));
            gains += gain;
        }
        near(eval.nash_conv, gains, exact, "NashConv consistency");
    }

    const ActionStat &find_action(const StrategyRow &row, const std::string &name) {
        for(const auto &a: row.actions)
            if(action_name(a.choice.action) == name) return a;
        throw std::runtime_error("missing action " + name + " for " + hand_name(row.decision.hand));
    }

    void check_rows(const SolveResult &result, const Json &c, Tolerances t, bool fixed) {
        std::set<std::string> root_hands;
        auto legal = expected_legal(c);
        const auto &id = c.at("id").text();
        bool certificate = c.has("certificate"), mixed = id.rfind("polarized-bet-", 0) == 0;
        const bool action_line = c.at("suite").text() == "action-lines";
        bool saw_response = false;
        double root_mass = 0, root_value = 0, root_opportunity_loss = 0;
        for(const auto &row: result.strategy) {
            check(row.reach && row.counterfactual_reach, "missing reach");
            check(*row.reach >= 0 && *row.reach <= *row.counterfactual_reach + exact && *row.counterfactual_reach >= 0 && *row.counterfactual_reach <= 1 + exact, "invalid reach");
            double mass = 0;
            for(const auto &a: row.actions) {
                check(a.conditional_ev.has_value() == (*row.reach > 0), "action EV definedness disagrees with reach");
                if(a.conditional_ev) check(std::isfinite(*a.conditional_ev), "nonfinite conditional EV");
                check(std::isfinite(a.choice.probability) && a.choice.probability >= 0 && a.choice.probability <= 1, "invalid action probability");
                mass += a.choice.probability;
            }
            near(mass, 1, exact, "strategy row normalization");
            const auto hand = hand_name(row.decision.hand);
            if(!row.decision.history.empty()) {
                if(row.decision.history.size() == 1 && (mixed || c.has("post_bet_conditional_ev"))) {
                    const auto *previous = std::get_if<PlayedAction>(&row.decision.history.front());
                    if(previous && previous->action.kind == ActionKind::raise_to) {
                        check(hand == "KsKh" && row.decision.seat == 1, "unexpected defender");
                        double bet = double(previous->action.to);
                        double freq = mixed ? 20 / (20 + bet) : 0;
                        near(find_action(row, "call").choice.probability, freq, t.frequency, "defender call frequency");
                        if(c.has("post_bet_conditional_ev")) {
                            for(const auto &[name, value]: c.at("post_bet_conditional_ev").at("KK").object()) {
                                const auto &a = find_action(row, name);
                                check(a.conditional_ev.has_value(), "missing defender action EV");
                                near(*a.conditional_ev, value.fraction(), t.action, "defender " + name + " EV");
                            }
                        }
                        saw_response = true;
                    }
                }
                continue;
            }
            check(root_hands.insert(hand).second, "duplicate root row " + hand);
            near(*row.counterfactual_reach, *row.reach, exact, hand + " root counterfactual reach");
            root_mass += *row.reach;
            if(*row.reach > 0) {
                for(const auto &a: row.actions) root_value += *row.reach * a.choice.probability * (*a.conditional_ev);
            }
            equal_number(row.decision.seat, std::size_t(c.at("root").at("actor").integer()), "root actor");
            std::vector<Action> menu;
            for(const auto &a: row.actions) menu.push_back(a.choice.action);
            check_actions(menu, legal, hand + " root actions");
            if(c.has("root_private_probability")) {
                check(row.reach.has_value(), "missing root reach for " + hand);
                near(*row.reach, c.at("root_private_probability").at(hand).fraction(), exact, "root reach " + hand);
            }
            // An alternative equilibrium can prescribe different off-path play.
            // The seven certified games compare all action values and frequencies
            // to their specified exact profile in a separate locked solve.
            if(c.has("conditional_ev") && (!certificate || fixed)) {
                const auto &values = c.at("conditional_ev").at(hand).object();
                equal_number(values.size(), menu.size(), hand + " expected action EV count");
                for(const auto &[name, value]: values) {
                    auto &a = find_action(row, name);
                    check(a.conditional_ev.has_value(), "undefined root action EV " + hand + " " + name);
                    // For the 84 sure-winner action lines the oracle gives one
                    // equilibrium continuation. An unused bet can elicit other
                    // off-path play; the realized policy value and zero loss on
                    // the set of tied optimal moves are checked separately.
                    if(!action_line || name == "fold") near(*a.conditional_ev, value.fraction(), name == "fold" ? exact : t.action, hand + " " + name + " conditional EV");
                }
            }
            if(c.has("root_strategy") && (!certificate || fixed)) {
                const auto &strategy = c.at("root_strategy").at(hand).object();
                for(const auto &a: row.actions) {
                    const auto name = action_name(a.choice.action);
                    auto it = strategy.find(name);
                    near(a.choice.probability, it == strategy.end() ? 0 : it->second.fraction(), t.frequency, hand + " " + name + " probability");
                }
            }
            if(c.has("root_optimal")) {
                double optimal = 0;
                for(const auto &name: strings(c.at("root_optimal"))) optimal += find_action(row, name).choice.probability;
                near(optimal, 1, t.frequency, hand + " probability on optimal actions");
                // Any mixture on tied optima has zero loss. Weight dominated
                // choices by their independent payoff gaps and root frequencies.
                const auto &values = c.at("conditional_ev").at(hand);
                const double best = values.at(strings(c.at("root_optimal")).front()).fraction();
                for(const auto &a: row.actions) {
                    const double gap = best - values.at(action_name(a.choice.action)).fraction();
                    check(gap >= -exact, "oracle designates a suboptimal action optimal");
                    root_opportunity_loss += *row.reach * a.choice.probability * gap;
                }
            }
            if(mixed || id == "hidden-hand-best-response") {
                const auto it = std::find_if(row.actions.begin(), row.actions.end(), [](const ActionStat &a) { return a.choice.action.kind == ActionKind::raise_to; });
                check(it != row.actions.end(), "missing root bet");
                const auto &bet = *it;
                auto b = double(bet.choice.action.to);
                double freq = hand == "AsAh" ? 1 : mixed ? b / (20 + b) : .25;
                near(bet.choice.probability, freq, t.frequency, hand + " betting frequency");
            }
        }
        check(!root_hands.empty(), "missing root strategy");
        near(root_mass, 1, exact, "root chance mass");
        const auto actor = std::size_t(c.at("root").at("actor").integer());
        near(root_value, result.evaluation.expected_utility_by_seat.at(actor), exact, "root EV from conditional action values");
        if(c.has("root_optimal")) near(root_opportunity_loss, 0, t.nash, "probability-weighted root action loss");
        if(mixed || c.has("post_bet_conditional_ev")) check(saw_response, "missing defender row");
        for(const auto *field: {"conditional_ev", "root_private_probability", "root_strategy"}) {
            if(c.has(field)) {
                std::set<std::string> expected_hands;
                for(const auto &item: c.at(field).object()) expected_hands.insert(item.first);
                check(root_hands == expected_hands, std::string(field) + " root hand coverage");
            }
        }
    }

    // Fixed private cards make the ten-player equilibrium history observable. At
    // each prefix verify the actual player's action before extending that history.
    void check_ten_way_line(const SolveResult &result) {
        std::string prefix;
        for(std::size_t seat = 0; seat < 10; ++seat) {
            const std::string expected = seat == 0 || seat == 5 ? "call" : seat == 9 ? "check" : "fold";
            const StrategyRow *found = nullptr;
            for(const auto &row: result.strategy) {
                if(row.decision.seat != seat || row.decision.history.size() != seat) continue;
                std::string history;
                for(const auto &step: row.decision.history) history += replay_step(step) + ";";
                if(history == prefix) {
                    found = &row;
                    break;
                }
            }
            check(found != nullptr, "missing preflop equilibrium prefix " + prefix);
            near(find_action(*found, expected).choice.probability, 1, .02, "preflop equilibrium seat " + std::to_string(seat) + " " + expected);
            prefix += "play " + std::to_string(seat) + " " + expected + ";";
        }
    }

    void verify_certificate(const fs::path &root, const Json &c, input::Input model) {
        auto cert = oracle::load(root / "math-oracles" / c.at("certificate").text());
        auto &locks = model.p.locks;
        check(locks.empty(), "certificate expects an initially unlocked model");
        model.o.budget.iterations = 1;
        model.o.initial_street_only = false;
        for(const auto &entry: cert.at("policy").array()) {
            const auto seat = std::size_t(entry.at("seat").integer());
            auto history = entry.at("history").text();
            auto names = strings(entry.at("actions"));
            const auto &weights = entry.at("probability").array();
            equal_number(names.size(), weights.size(), "certificate action count");
            NodeLock lock{seat, input::parse_history(history.empty() ? "-" : history), input::cards(entry.at("hand").text()), {}};
            for(std::size_t i = 0; i < names.size(); ++i) lock.actions.push_back({input::action(names[i]), weights[i].fraction()});
            locks.push_back(std::move(lock));
        }
        auto full = success(solve(model.p, model.o), "locked certificate");
        equal_number(full.strategy.size(), locks.size(), "certificate information-set coverage");
        check_values(full, c, {});
        check_rows(full, c, {}, true);
        seat_values(full.evaluation.expected_utility_by_seat, cert.at("ev"), exact, "certificate EV");
        near(full.evaluation.nash_conv, cert.at("nashconv").fraction(), exact, "fixed certificate NashConv");

        // Releasing one player's entire strategy avoids a vacuous "BR" in a game
        // with all its actions fixed. All other players retain the certificate.
        auto all = std::move(locks);
        std::set<std::size_t> actors;
        for(auto &lock: all) actors.insert(lock.seat);
        std::set<std::size_t> verified;
        for(const auto &player: cert.at("players").array()) {
            std::size_t seat = std::size_t(player.integer());
            check(verified.insert(seat).second, "duplicate certificate responding seat");
            locks.clear();
            for(const auto &lock: all)
                if(lock.seat != seat) locks.push_back(lock);
            auto response = success(solve(model.p, model.o), "unlocked seat " + std::to_string(seat));
            auto actual = response.evaluation.best_response_utility_by_seat.at(seat);
            near(actual, cert.at("best_response").array().at(seat).fraction(), exact, "unlocked certificate BR seat " + std::to_string(seat));
            near(actual, c.at("best_response").array().at(seat).fraction(), exact, "unlocked answer BR seat " + std::to_string(seat));
        }
        check(verified == actors, "certificate did not verify each acting seat");
    }

    void exercise(const fs::path &root, const Json &c) {
        auto fixture = open_gto(root / c.at("file").text());
        Chips pot = fixture.p.state.external_dead_pot;
        for(const auto &s: fixture.p.seats) pot += s.committed;
        check_public(fixture.p.state, fixture.p.seats, pot, c.at("root"), "snapshot");
        if(c.has("replay")) check_replay(root, c);
        check_actions(success(legal_actions(fixture.p), "legal_actions"), expected_legal(c), "solver legal actions");
        const auto tolerance = convergence(c, fixture.o);
        fixture.o.initial_street_only = true;
        // Every case is solved from its original ranges with the original locks.
        // Certificate locks are only attached on the separate path below.
        auto result = success(solve(fixture.p, fixture.o), "free solve");
        bool check_payoff_vector = true;
        if(c.has("certificate")) {
            const auto certificate = oracle::load(root / "math-oracles" / c.at("certificate").text());
            check_payoff_vector = certificate.at("players").array().size() <= 2;
        }
        check_values(result, c, tolerance, check_payoff_vector);
        check_rows(result, c, tolerance, false);
        if(c.at("id").text() == "ten-way-preflop") check_ten_way_line(result);
        if(c.has("certificate")) verify_certificate(root, c, std::move(fixture));
    }

    fs::path find_root(fs::path start) {
        if(start.empty()) return {};
        start = fs::absolute(start);
        while(!start.empty()) {
            if(fs::is_regular_file(start / "math-oracles" / "answers.json")) return start;
            auto parent = start.parent_path();
            if(parent == start) break;
            start = parent;
        }
        return {};
    }
}
int main(int argc, char **argv) {
    try {
        fs::path root;
        std::string selected;
        bool list = false;
        for(int i = 1; i < argc; ++i) {
            std::string arg = argv[i];
            if(arg == "--list") list = true;
            else if(arg == "--root" && i + 1 < argc) root = argv[++i];
            else if(arg == "--case" && i + 1 < argc) selected = argv[++i];
            else throw std::runtime_error("usage: river-math-cases [--root PROJECT] [--case ID] [--list]");
        }
        if(root.empty()) root = find_root(fs::current_path());
        if(root.empty()) root = find_root(fs::absolute(argv[0]).parent_path());
        check(!root.empty(), "cannot find math-oracles/answers.json; use --root PROJECT");
        auto book = oracle::load(root / "math-oracles" / "answers.json");
        const auto &cases = book.at("cases").array();
        equal_number(cases.size(), std::size_t(118), "case inventory");
        std::set<std::string> ids, files;
        std::size_t replays = 0, certificates = 0;
        for(const auto &c: cases) {
            auto id = c.at("id").text();
            check(ids.insert(id).second, "duplicate case " + id);
            check(files.insert(c.at("file").text()).second, "duplicate spot " + id);
            if(c.has("replay")) {
                ++replays;
                check(files.insert(c.at("replay").text()).second, "duplicate replay " + id);
            }
            if(c.has("certificate")) ++certificates;
        }
        equal_number(replays, std::size_t(98), "replay inventory");
        equal_number(certificates, std::size_t(7), "certificate inventory");
        check(selected.empty() || ids.count(selected), "unknown case " + selected);
        std::size_t passed = 0, failed = 0;
        for(const auto &c: cases) {
            auto id = c.at("id").text();
            if(!selected.empty() && id != selected) continue;
            if(list) {
                std::cout << id << '\n';
                continue;
            }
            try {
                exercise(root, c);
                ++passed;
                std::cout << "PASS " << id << '\n';
            } catch(const std::exception &e) {
                ++failed;
                std::cerr << "FAIL " << id << " -- " << e.what() << '\n';
            } catch(const Error &e) {
                ++failed;
                std::cerr << "FAIL " << id << " -- " << e.message << '\n';
            }
        }
        if(!list) std::cout << "Mathematical cases: " << passed << " passed, " << failed << " failed\n";
        return failed ? 1 : 0;
    } catch(const std::exception &e) {
        std::cerr << e.what() << '\n';
        return 2;
    }
}
