#include "tree/exact_tree.hpp"
#ifdef RIVER_CFR_DYNAMICS
#include "cfr_dynamics.hpp"
#endif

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
#ifdef RIVER_CFR_DYNAMICS
    bool diagnostic_joint_profile = false;
    std::array<long double,10> joint_sum{};
#endif

    void add_training_row(std::size_t actions) override {
        state.push_back({Vec(actions), Vec(actions)});
    }
    void average_policy(std::size_t i, Vec& policy) const override {
        normalize(state[i].average, policy);
    }
    void select_update_schedule() override {
#ifdef RIVER_CFR_DYNAMICS
        if (diagnostic_joint_profile) {
            training_seats.push_back(none);
            return;
        }
#endif
        collect_training_seats(false);
        if (training_seats.empty()) training_seats.push_back(0);
        cfr_update = CfrUpdate::alternating;
        can_stop_between_rounds = true;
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
    void update_policy() {
        for (std::size_t i = 0; i < infos.size(); ++i) {
            auto& row = infos[i];
            if (row.locked || (updating_seat != none && row.seat != updating_seat)) continue;
            for (std::size_t a = 0; a < row.actions.size(); ++a) {
                state[i].regret[a] += row.delta[a];
                row.delta[a] = 0;
            }
            normalize(state[i].regret, row.policy);
        }
    }
    std::size_t step(std::size_t count) override {
        const auto target = iterations_completed + std::min(count, training_iterations - iterations_completed);
        while (iterations_completed < target && !done()) {
            const auto before = work;
            for (int seat : training_seats) {
                updating_seat = seat;

#ifdef RIVER_CFR_DYNAMICS
                pass(nullptr, diagnostic_joint_profile ? &joint_sum : nullptr);
#else
                pass();
#endif
                if (iterations_completed == 0 && !independent_policy_solved &&
                    (cfr_update != CfrUpdate::alternating || training_seats.size() <= 1))
                    record_independent_best_policy();
                if (independent_policy_solved) continue;
                accumulate_average(1.0);
                update_policy();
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

std::unique_ptr<ExactSession> make_cfr(const Problem& p, const SolveOptions& options,
                                      bool bounded_preflop, FullTreeProgress progress) {
    auto trainer = std::make_unique<Trainer>(p, options, bounded_preflop, progress);
    trainer->prepare(false);
    return trainer;
}

#ifdef RIVER_CFR_DYNAMICS
void cfr_dynamics(const Problem& p,const SolveOptions& o,const std::vector<size_t>& checkpoints,
                  std::optional<size_t> dump_at,const std::function<void(const DynamicsPoint&)>& emit){
    require(o.mode==Mode::full_tree&&o.algorithm==Algorithm::cfr&&!o.target_nash_conv&&p.locks.empty(),
            "requires full-tree classical CFR, no locks or early stopping");
    require(!checkpoints.empty()&&checkpoints.back()==o.budget.iterations,"invalid checkpoint horizon");
    require(checkpoints.front()>0&&std::adjacent_find(checkpoints.begin(),checkpoints.end(),
            std::greater_equal<size_t>{})==checkpoints.end(),"checkpoints must be positive and increasing");
    require(!dump_at||std::binary_search(checkpoints.begin(),checkpoints.end(),*dump_at),
            "dump checkpoint is missing from the requested checkpoints");
    Trainer engine(p,o,false,nullptr);
    engine.diagnostic_joint_profile=true;
    engine.prepare(false);
    engine.step(1);
    std::set<int> strategic;
    for(const auto& info:engine.infos)if(info.actions.size()>1)strategic.insert(info.seat);
    require(strategic.size()>=2&&!engine.independent_policy_solved,"requires multiple freely acting seats");
    for(auto t:checkpoints){
        require(engine.step(t-engine.iterations_completed)==t,"training budget ended before checkpoint");
        auto profile=engine.evaluate(false);
        DynamicsPoint point{t,engine.work,std::move(profile.result),{},{},{}};
        for(size_t s=0;s<engine.n;++s)point.joint_ev.push_back(double(engine.joint_sum[s]/t));
        point.rows.reserve(engine.infos.size());
        for(size_t i=0;i<engine.infos.size();++i){
            const auto& info=engine.infos[i];
            const auto& row=profile.rows[i];
            point.rows.push_back({size_t(info.seat),engine.paths[info.path].depth,
                                  row.parent_info,row.parent_action,engine.state[i].regret});
            if(dump_at==t){
                StrategyRow item{{size_t(info.seat),engine.history(info.path),p.seats[info.seat].range[info.hand].cards},
                                 {},{},{},{}};
                for(size_t a=0;a<info.actions.size();++a)item.actions.push_back({{info.actions[a],row.policy[a]},{}});
                point.strategy.push_back(std::move(item));
            }
        }
        emit(point);
    }
}
#endif
}

namespace riverbench::spot {
Backend cfr_backend(solver::SolveOptions options) {
    options.algorithm = solver::Algorithm::cfr;
    return solver::exact::policy_backend(solver::impl::make_cfr, options);
}
}
