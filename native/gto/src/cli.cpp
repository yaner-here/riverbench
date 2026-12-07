#include "internal.hpp"
#include "parse.hpp"
#include "spot/solve.hpp"
#include <chrono>
#include <cstdint>
#include <ctime>
#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#endif
#include <fstream>
#include <iomanip>
#include <iostream>
#include <iterator>
#include <limits>
#include <map>
using namespace riverbench::solver;
using namespace riverbench::solver::impl;
using namespace riverbench::input;

namespace {
    std::string quote(const std::string &s) {
        std::ostringstream out;
        out << '"';
        for(unsigned char c: s) {
            if(c == '"' || c == '\\') out << '\\' << c;
            else if(c < 32) out << "\\u" << std::hex << std::setw(4) << std::setfill('0') << int(c) << std::dec;
            else out << c;
        }
        return out.str() + '"';
    }
    template<class T> void optional_(std::optional<T> x) {
        if(x) std::cout << *x;
        else std::cout << "null";
    }
    template<class V, class F> void array_(const V &v, F f) {
        std::cout << "[";
        bool first = true;
        for(auto &x: v) {
            if(!first) std::cout << ",";
            first = false;
            f(x);
        }
        std::cout << "]";
    }
    void print_cards(const Cards &c) {
        array_(c, [](auto &s) { std::cout << quote(s); });
    }
    void action_fields(Action a) { std::cout << "\"kind\":" << quote(a.kind == ActionKind::raise_to ? "raise_to" : action_key(a)) << ",\"to\":" << a.to; }
    void print_actions(const std::vector<Action> &v) {
        array_(v, [](auto a) {
            std::cout << "{";
            action_fields(a);
            std::cout << "}";
        });
    }
    template<class T> T unwrap(Result<T> r) {
        if(auto e = std::get_if<Error>(&r)) throw *e;
        return std::move(std::get<T>(r));
    }
    const char *variant_name(Variant v) { return v == Variant::nlhe ? "nlhe" : v == Variant::plo4 ? "plo4" : "plo5"; }
    // The unconditional reach of a hand includes the deal and every player's actions.
    void print_public_strategy(const std::vector<StrategyRow> &rows) {
        using PublicKey = std::pair<std::string, SeatId>;
        using ActionKey = std::pair<ActionKind, Chips>;
        struct Aggregate {
            std::optional<double> reach = 0.0;
            std::map<ActionKey, double> action_mass;
        };
        std::map<PublicKey, Aggregate> nodes;
        for(const auto &row: rows) {
            auto &node = nodes[{history_key(row.decision.history), row.decision.seat}];
            if(!row.reach) node.reach.reset();
            if(node.reach) *node.reach += *row.reach;
            for(const auto &stat: row.actions) {
                const auto &action = stat.choice.action;
                node.action_mass[{action.kind, action.to}] += row.reach.value_or(0.0) * stat.choice.probability;
            }
        }
        array_(nodes, [](const auto &entry) {
            const auto &key = entry.first;
            const auto &node = entry.second;
            std::cout << "{\"seat\":" << key.second << ",\"history\":" << quote(key.first) << ",\"reach\":";
            optional_(node.reach);
            std::cout << ",\"actions\":";
            array_(node.action_mass, [&](const auto &action) {
                std::cout << "{";
                action_fields({action.first.first, action.first.second});
                std::cout << ",\"probability\":";
                if(node.reach && *node.reach > 0) std::cout << action.second / *node.reach;
                else std::cout << "null";
                std::cout << "}";
            });
            std::cout << "}";
        });
    }
    std::string read_spot_input(const char *path) {
        std::ifstream file(path, std::ios::binary);
        require(bool(file), std::string("cannot open spot solver input: ") + path);
        return std::string(std::istreambuf_iterator<char>(file), {});
    }
    int solve_spot(const char *model_path, const char *trace_path) {
        const auto model = read_spot_input(model_path), trace = read_spot_input(trace_path);
        require(model.size() <= std::numeric_limits<std::uint32_t>::max() && trace.size() <= std::numeric_limits<std::uint32_t>::max(), "spot solver input is too large");
        try {
            std::cout << riverbench::spot::solve(model, trace) << '\n';
            return 0;
        } catch(const Error &e) {
            std::cerr << e.message << '\n';
            return e.code == ErrorCode::budget_exceeded ? 2 : 1;
        } catch(const std::bad_alloc &) {
            std::cerr << "spot solver allocation failed\n";
            return 2;
        } catch(const std::exception &e) {
            std::cerr << e.what() << '\n';
            return 1;
        }
    }
    struct SolveTiming {
        double wall_seconds;
        std::optional<double> cpu_seconds;
    };
    void output(const SolveResult &r, const Problem &p, const SolveOptions &options, const std::optional<SolveTiming> &timing = std::nullopt) {
        auto &ev = r.evaluation;
        std::cout << "{\"mode\":" << quote(r.mode == Mode::compact ? "compact" : "full_tree") << ",\"variant\":" << quote(variant_name(p.variant)) << ",\"algorithm\":" << quote(riverbench::solver::algorithm_name(r.algorithm, "cfr"))
                  << ",\"utility_unit\":" << quote(r.utility_unit == UtilityUnit::chips ? "chips" : "prize") << ",\"iterations\":" << r.iterations_completed << ",\"nodes\":" << r.nodes << ",\"work\":" << r.work << ",\"joint_hands\":" << r.joint_hands
                  << ",\"policy_cells\":" << r.policy_cells << ",\"expected_utility_by_seat\":";
        array_(ev.expected_utility_by_seat, [](auto v) { std::cout << v; });
        std::cout << ",\"best_response_utility_by_seat\":";
        array_(ev.best_response_utility_by_seat, [](auto v) { std::cout << v; });
        std::cout << ",\"nash_conv\":" << ev.nash_conv;
        if(r.algorithm == Algorithm::cfr || r.algorithm == Algorithm::dcfr) std::cout << ",\"cfr_update\":" << quote(cfr_update_name(r.cfr_update));
        std::cout << ",\"checkdown_exact\":" << (options.checkdown_exact ? "true" : "false") << ",\"checkdown_samples\":" << options.checkdown_samples;
        const char *reason = r.stop_reason == StopReason::target_reached ? "target_reached" : r.stop_reason == StopReason::work_budget ? "work_budget" : "iteration_limit";
        std::cout << ",\"stop_reason\":" << quote(reason) << ",\"target_nash_conv\":";
        optional_(options.target_nash_conv);
        std::cout << ",\"target_met\":";
        if(options.target_nash_conv) std::cout << (ev.nash_conv <= *options.target_nash_conv ? "true" : "false");
        else std::cout << "null";
        std::cout << ",\"strategy\":";
        array_(r.strategy, [](const auto &row) {
            std::cout << "{\"seat\":" << row.decision.seat << ",\"hand\":";
            print_cards(row.decision.hand);
            std::cout << ",\"history\":" << quote(history_key(row.decision.history)) << ",\"reach\":";
            optional_(row.reach);
            std::cout << ",\"counterfactual_reach\":";
            optional_(row.counterfactual_reach);
            std::cout << ",\"showdown_equity\":";
            optional_(row.showdown_equity);
            std::cout << ",\"actions\":";
            array_(row.actions, [](auto &a) {
                std::cout << "{";
                action_fields(a.choice.action);
                std::cout << ",\"probability\":" << a.choice.probability << ",\"conditional_ev\":";
                optional_(a.conditional_ev);
                std::cout << "}";
            });
            std::cout << "}";
        });
        std::cout << ",\"public_strategy\":";
        print_public_strategy(r.strategy);
        if(timing) {
            std::cout << ",\"timing\":{\"wall_seconds\":" << timing->wall_seconds << ",\"cpu_seconds\":";
            optional_(timing->cpu_seconds);
            std::cout << "}";
        }
        std::cout << "}\n";
    }
#ifdef _WIN32
    constexpr double cpu_ticks_per_second = 10'000'000.0;
    std::optional<std::uint64_t> process_cpu_ticks() {
        FILETIME created{}, exited{}, kernel{}, user{};
        if(!GetProcessTimes(GetCurrentProcess(), &created, &exited, &kernel, &user)) return std::nullopt;
        const auto ticks = [](FILETIME value) { return (std::uint64_t(value.dwHighDateTime) << 32) | value.dwLowDateTime; };
        return ticks(kernel) + ticks(user);
    }
#else
    constexpr double cpu_ticks_per_second = CLOCKS_PER_SEC;
    std::optional<std::clock_t> process_cpu_ticks() {
        const auto ticks = std::clock();
        if(ticks == static_cast<std::clock_t>(-1)) return std::nullopt;
        return ticks;
    }
#endif
    void solve_and_output(const Problem &problem, const SolveOptions &options, bool timed) {
        if(!timed) {
            output(unwrap(solve(problem, options)), problem, options);
            return;
        }
        const auto cpu_start = process_cpu_ticks();
        const auto wall_start = std::chrono::steady_clock::now();
        auto result = solve(problem, options);
        const auto wall_end = std::chrono::steady_clock::now();
        const auto cpu_end = process_cpu_ticks();
        SolveTiming timing{std::chrono::duration<double>(wall_end - wall_start).count(), std::nullopt};
        if(cpu_start && cpu_end && *cpu_end >= *cpu_start) timing.cpu_seconds = (static_cast<double>(*cpu_end) - static_cast<double>(*cpu_start)) / cpu_ticks_per_second;
        output(unwrap(std::move(result)), problem, options, timing);
    }
    void output(const ReplayResult &r) {
        auto &s = r.state;
        std::cout << "{\"actor\":";
        optional_(s.actor);
        std::cout << ",\"board\":";
        print_cards(s.board);
        std::cout << ",\"current_bet\":" << s.current_bet << ",\"raises_this_street\":" << s.raises_this_street << ",\"last_full_raise\":" << s.last_full_raise << ",\"external_dead_pot\":" << s.external_dead_pot << ",\"pot\":" << r.pot << ",\"seats\":";
        array_(r.seats, [](auto &a) {
            std::cout << "{\"behind\":" << a.behind << ",\"committed\":" << a.committed << ",\"street_committed\":" << a.street_committed << ",\"dead_committed\":" << a.dead_committed << ",\"folded\":" << (a.folded ? "true" : "false")
                      << ",\"last_acted_price\":";
            optional_(a.last_acted_price);
            std::cout << ",\"range\":";
            array_(a.range, [](auto &h) {
                std::cout << "{\"cards\":";
                print_cards(h.cards);
                std::cout << ",\"weight\":" << h.weight << "}";
            });
            std::cout << "}";
        });
        std::cout << ",\"legal_actions\":";
        print_actions(r.legal_actions);
        std::cout << "}\n";
    }
}
int main(int argc, char **argv) {
    std::cout << std::setprecision(std::numeric_limits<double>::max_digits10);
    try {
        if(argc == 2 && std::string(argv[1]) == "--profiles") {
            std::vector<std::string> profiles;
            for(auto name: {"nlhe", "plo4", "plo5"})
                for(int n: {2, 3, 4, 6, 8, 9}) profiles.push_back(std::string(name) + "-" + std::to_string(n) + "max-100bb");
            array_(profiles, [](auto &s) { std::cout << quote(s); });
            std::cout << "\n";
            return 0;
        }
        if(argc == 2 && (std::string(argv[1]) == "--help" || std::string(argv[1]) == "-h")) {
            std::cout << "river-gto {solve|compact|legal|replay} FILE|- [--algorithm cfr|cfr_plus|dcfr] [--iterations N] [--max-work N|unlimited] [--initial-street-only] [--target-nash-conv X|none] [--timing (solve/compact)]\n"
                         "river-gto solve-spot MODEL TRACE\n"
                         "river-gto --profiles\n";
            return 0;
        }
        require(argc >= 2, "usage: river-gto --help");
        const std::string cmd = argv[1];
        if(cmd == "solve-spot" || cmd == "study") {
            require(argc == 4, "usage: river-gto solve-spot MODEL TRACE");
            return solve_spot(argv[2], argv[3]);
        }
        require(argc >= 3, "usage: river-gto {solve|compact|replay|legal} FILE [options]");
        std::ifstream f;
        std::istream *in = &std::cin;
        if(std::string(argv[2]) != "-") {
            f.open(argv[2]);
            require(bool(f), "cannot open input");
            in = &f;
        }
        auto parsed = read(*in);
        bool timed = false;
        for(int i = 3; i < argc; ++i) {
            std::string k = argv[i];
            auto value = [&]() -> const char * {
                require(i + 1 < argc, "missing value for " + k);
                return argv[++i];
            };
            if(k == "--initial-street-only") parsed.o.initial_street_only = true;
            else if(k == "--target-nash-conv") parsed.o.target_nash_conv = nash_target(value());
            else if(k == "--max-work") parsed.o.budget.max_work = work_limit(value());
            else if(k == "--timing") {
                require(cmd == "solve" || cmd == "compact", "--timing applies to solve and compact");
                timed = true;
            } else if(k == "--algorithm") parsed.o.algorithm = algorithm(value());
            else if(k == "--iterations") parsed.o.budget.iterations = iteration_limit(value());
            else require(false, "unknown option " + k);
        }
        if(cmd == "replay") {
            require(bool(parsed.posts), "replay requires posts");
            output(unwrap(replay(parsed.p, *parsed.posts, parsed.path)));
        } else {
            require(parsed.path.empty(), "solve and legal take snapshots; use replay for action paths");
            if(cmd == "legal") {
                auto a = unwrap(legal_actions(parsed.p));
                std::cout << "{\"legal_actions\":";
                print_actions(a);
                std::cout << "}\n";
            } else {
                require(cmd == "solve" || cmd == "compact", "unknown command");
                parsed.o.mode = cmd == "solve" ? Mode::full_tree : Mode::compact;
                solve_and_output(parsed.p, parsed.o, timed);
            }
        }
        return 0;
    } catch(const Error &e) {
        const char *codes[] = {"invalid_input", "illegal_history", "no_legal_deal", "no_pending_decision", "unsupported_mode", "budget_exceeded"};
        std::cerr << "{\"code\":" << quote(codes[int(e.code)]) << ",\"message\":" << quote(e.message) << "}\n";
        return 2;
    } catch(const std::exception &e) {
        std::cerr << "{\"code\":\"invalid_input\",\"message\":" << quote(e.what()) << "}\n";
        return 2;
    }
}
