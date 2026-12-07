#include "algorithms/cfr.cpp"
#include "internal.hpp"
#include "parse.hpp"
#include <fstream>
#include <iomanip>
#include <iostream>

using namespace riverbench::solver;
using namespace riverbench::solver::impl;
using riverbench::input::index_;

namespace {
    void vector_field(const char *name, const std::vector<double> &values) {
        std::cout << ",\"" << name << "\":[";
        for(size_t i = 0; i < values.size(); ++i) std::cout << (i ? "," : "") << values[i];
        std::cout << "]";
    }

    void checkpoint(const DynamicsPoint &point) {
        const auto seats = point.joint_ev.size();
        std::vector<double> external(seats), local_bound(seats);
        std::vector<std::vector<double>> deviation;
        for(const auto &row: point.rows) {
            deviation.push_back(row.regret);
            const auto best = *std::max_element(row.regret.begin(), row.regret.end());
            local_bound[row.seat] += std::max(0., best) / point.iterations;
        }
        // Under a fixed pure deviation, only the information sets compatible with
        // its own preceding actions contribute. Sibling information sets add.
        std::vector<size_t> order(point.rows.size());
        std::iota(order.begin(), order.end(), 0);
        std::sort(order.begin(), order.end(), [&](size_t a, size_t b) { return point.rows[a].depth > point.rows[b].depth; });
        for(auto i: order) {
            const auto &row = point.rows[i];
            const double best = *std::max_element(deviation[i].begin(), deviation[i].end());
            if(row.parent < 0) external[row.seat] += best / point.iterations;
            else deviation[row.parent][row.parent_action] += best;
        }
        std::vector<double> fixed = point.joint_ev;
        for(size_t i = 0; i < seats; ++i) fixed[i] += external[i];
        std::cout << "{\"iterations\":" << point.iterations << ",\"work\":" << point.work;
        vector_field("joint_ev", point.joint_ev);
        vector_field("signed_external_regret", external);
        vector_field("empirical_fixed_br", fixed);
        vector_field("local_positive_regret_bound", local_bound);
        vector_field("independent_product_ev", point.product.expected_utility_by_seat);
        vector_field("independent_product_br", point.product.best_response_utility_by_seat);
        std::cout << ",\"independent_product_nash_conv\":" << point.product.nash_conv;
        if(!point.strategy.empty()) {
            std::cout << ",\"strategy\":[";
            for(size_t i = 0; i < point.strategy.size(); ++i) {
                const auto &row = point.strategy[i];
                std::cout << (i ? "," : "") << "{\"seat\":" << row.decision.seat << ",\"history\":" << std::quoted(history_key(row.decision.history)) << ",\"hand\":[";
                for(size_t k = 0; k < row.decision.hand.size(); ++k) std::cout << (k ? "," : "") << std::quoted(row.decision.hand[k]);
                std::cout << "],\"actions\":[";
                for(size_t k = 0; k < row.actions.size(); ++k) {
                    const auto &action = row.actions[k].choice;
                    const auto kind = action.action.kind == ActionKind::raise_to ? "raise_to" : action_key(action.action);
                    std::cout << (k ? "," : "") << "{\"kind\":" << std::quoted(kind) << ",\"to\":" << action.action.to << ",\"probability\":" << action.probability << "}";
                }
                std::cout << "]}";
            }
            std::cout << "]";
        }
        std::cout << "}" << std::endl;
    }
}

int main(int argc, char **argv) {
    try {
        require(argc >= 3, "usage: river-cfr-dynamics FILE N [N ...] [--max-work N|unlimited] [--dump-at N]");
        std::ifstream file(argv[1]);
        require(bool(file), "cannot open input");
        auto input = riverbench::input::read(file);
        require(input.path.empty(), "expected a solve snapshot");
        std::vector<size_t> points;
        std::optional<size_t> dump_at;
        for(int i = 2; i < argc; ++i) {
            const std::string arg = argv[i];
            if(arg == "--dump-at" && i + 1 < argc) dump_at = index_(argv[++i]);
            else if(arg == "--max-work" && i + 1 < argc) input.o.budget.max_work = riverbench::input::work_limit(argv[++i]);
            else points.push_back(index_(arg));
        }
        require(!points.empty(), "specify at least one checkpoint");
        input.o.algorithm = Algorithm::cfr;
        input.o.mode = Mode::full_tree;
        input.o.budget.iterations = points.back();
        std::cout << std::setprecision(17);
        cfr_dynamics(input.p, input.o, points, dump_at, checkpoint);
        return 0;
    } catch(const Error &error) {
        std::cerr << error.message << "\n";
        return 2;
    } catch(const std::exception &error) {
        std::cerr << error.what() << "\n";
        return 2;
    }
}
