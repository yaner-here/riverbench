#include "tree/exact_tree.hpp"

namespace riverbench::solver::impl {
namespace {
using namespace exact;

struct Info {
    Vec regret, average;
    double own_reach = 1;
};

void normalize(const Vec& weights, Vec& policy) {
    double total = 0;
    for (double w : weights) total += std::max(0., w);
    for (std::size_t a = 0; a < weights.size(); ++a)
        policy[a] = total > 0 ? std::max(0., weights[a]) / total : 1. / weights.size();
}

struct Trainer final : ExactTree {
    using ExactTree::ExactTree;
    std::vector<Info> state;

    void add_training_row(std::size_t actions) override {
        state.push_back({Vec(actions), Vec(actions)});
    }
    void average_policy(std::size_t i, Vec& policy) const override {
        normalize(state[i].average, policy);
    }
    void select_update_schedule() override {
        collect_training_seats(false);
        if (training_seats.size() <= 2) {
            training_seats.assign(1, none);
        } else {
            cfr_update = CfrUpdate::alternating;
            can_stop_between_rounds = true;
        }
    }
    void accumulate_average(double weight) {
        for (std::size_t i = 0; i < infos.size(); ++i) {
            auto& row = infos[i];
            if (updating_seat != none && updating_seat != row.seat) continue;
            if (row.own_parent != none) {
                const auto& parent = infos[row.own_parent];
                state[i].own_reach = state[row.own_parent].own_reach * parent.policy[row.own_action];
            }
            if (row.locked) continue;
            for (std::size_t a = 0; a < row.actions.size(); ++a)
                state[i].average[a] += weight * state[i].own_reach * row.policy[a];
        }
    }
    void update_policy(double positive) {
        for (std::size_t i = 0; i < infos.size(); ++i) {
            auto& row = infos[i];
            if (row.locked || (updating_seat != none && row.seat != updating_seat)) continue;
            for (std::size_t a = 0; a < row.actions.size(); ++a) {
                const double total = state[i].regret[a] + row.delta[a];
                state[i].regret[a] = total * (total >= 0 ? positive : .5);
                row.delta[a] = 0;
            }
            normalize(state[i].regret, row.policy);
        }
    }
    std::size_t step(std::size_t count) override {
        const auto target = iterations_completed + std::min(count, training_iterations - iterations_completed);
        while (iterations_completed < target && !done()) {
            const auto before = work;
            // DCFR(1.5, 0, 2) discounts signed regrets and weights average policies by t².
            const double t = double(iterations_completed + 1);
            const double power = t * std::sqrt(t);
            const double positive = power / (power + 1);
            for (int seat : training_seats) {
                updating_seat = seat;
                pass();
                if (iterations_completed == 0 && !independent_policy_solved)
                    record_independent_best_policy();
                if (independent_policy_solved) continue;
                accumulate_average(t * t);
                update_policy(positive);
            }
            updating_seat = none;
            ++iterations_completed;
            if (on_progress) report_pass_progress(0);
            check_target(work - before);
        }
        return iterations_completed;
    }
};
}

std::unique_ptr<ExactSession> make_dcfr(const Problem& p, const SolveOptions& options,
                                      bool bounded_preflop, FullTreeProgress progress) {
    auto trainer = std::make_unique<Trainer>(p, options, bounded_preflop, progress);
    trainer->prepare(true);
    return trainer;
}
}

namespace riverbench::spot {
Backend dcfr_backend(solver::SolveOptions options) {
    options.algorithm = solver::Algorithm::dcfr;
    return solver::exact::policy_backend(solver::impl::make_dcfr, options);
}
}
