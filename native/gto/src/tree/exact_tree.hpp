#pragma once
#include "internal.hpp"
#include "spot_solver.hpp"
#include "solve_session.hpp"

namespace riverbench::solver::exact {
using namespace impl;
spot::Backend policy_backend(ExactFactory& factory, SolveOptions options);
using Values = std::array<double,10>;
using BoardRanks = std::array<int,10>;
using RankOrders = std::vector<std::pair<Mask,std::size_t>>;
constexpr int none=-1;
constexpr size_t early_stop_first_round=20, early_stop_interval=10;
// Allocate the bar by phase. Within each phase, advance only for completed work.
constexpr unsigned model_ready=1, deals_ready=5, tree_ready=10, samples_ready=25, payoffs_ready=35;
struct World { std::array<int,10> hands{}; Mask holes=0; long double log_weight=0; double prior=0; int root=none; };
struct Path { int parent; std::variant<PlayedAction,DealCards> step; size_t depth; };
struct Edge { int child; Mask cards=0; };
struct Node {
    enum Kind { terminal, chance, choice } kind=terminal;
    int path=0,actor=none,info=none,table_id=none;
    std::vector<Edge> edges;
    std::vector<Action> actions;
    std::vector<int> by_hand; // Compact policy lookup for live hands at the public node
    Mask board=0;
};
struct Decision {
    int path,seat,hand; bool locked=false;
    std::vector<Action> actions;
    Vec policy,delta; // Current policy and counterfactual advantages of this pass.
    int own_parent=none, own_action=none;
};
struct EvaluationInfo {
    Vec policy,action_ev,br;
    double reach=0,cf=0,equity=0;
    int parent_info=none,parent_action=none;
};
struct EvaluationPass {
    bool collect_strategy;
    std::vector<EvaluationInfo> rows;
    Values br_root{};
    Evaluation result{};
};
struct Last {int info=none,action=none;};
struct ShowdownValues {
    Values uncontested{};
    std::vector<double> by_world;
};

// Exact public tree, counterfactual action values, budget and profile evaluation.
// Each trainer supplies its own row storage, update schedule and training loop.
struct ExactTree : ExactSession {
    const Problem& p;
    const SolveOptions& o;
    size_t n,cells=0;
    std::uint64_t work=0;
    std::vector<int> training_seats;
    CfrUpdate cfr_update=CfrUpdate::simultaneous;
    int updating_seat=none;
    std::vector<World> worlds;
    std::vector<Node> nodes;
    std::vector<Table> terminal_tables;
    std::vector<ShowdownValues> showdown_values;
    std::vector<size_t> cold_river_showdowns;
    bool independent_policy_solved=false;
    std::optional<EvaluationPass> final_checkpoint;
    std::vector<Path> paths{{none,DealCards{},0}};
    std::map<std::pair<int,std::string>,int> path_ids;
    std::vector<Decision> infos;
    std::map<std::tuple<int,int,int>,int> info_ids;
    std::unordered_map<std::string,int> rank_cache;
    std::map<std::pair<int,int>,Values> payoff_cache;
    std::map<std::tuple<int,Mask,int>,double> equity_cache;
    std::vector<bool> locks_used;
    std::vector<std::string> lock_paths;
    Mask deck,root_board;
    Cards fixed_checkdown;
    StopReason stop_reason=StopReason::iteration_limit;
    bool allow_bounded_preflop;
    FullTreeProgress on_progress;
    unsigned last_percent=model_ready;
    std::array<double,11> deal_candidates{};
    double checked_deals=0;

    size_t iterations_completed=0,training_iterations=0;
    bool can_stop_between_rounds = false;

    virtual void add_training_row(std::size_t actions) = 0;
    virtual void average_policy(std::size_t row, Vec& policy) const = 0;
    virtual void select_update_schedule() = 0;
    bool done() const override { return iterations_completed == training_iterations; }
    ExactTree(const Problem& problem,const SolveOptions& options,bool bounded_preflop,FullTreeProgress progress);
    static void limit(std::uint64_t value,std::optional<std::uint64_t> b,const char* which);
    void tick();
    void report_progress(unsigned start,unsigned end,double completed,double total);
    void report_checked_deals(double count);
    void enumerate(size_t seat,World& w,Mask board);
    History history(int path) const;
    int extend(int parent,const std::variant<PlayedAction,DealCards>& step);
    int info_for(int path,int seat,int hand,const std::vector<Action>& actions);
    template<class F> void combinations(Mask eligible,int count,F&& f);
    int build(const Table& t,int path,int world,History& h);
    int hand_rank(int seat,int hand,const Cards& b);
    Values payoff(int table_id,int wi);
    std::array<int,4> canonical_suits(const World& world) const;
    std::vector<BoardRanks> sample_boards(const World& world,
                                        const std::vector<std::array<int,52>>& shuffled_decks);
    RankOrders rank_orders(const std::vector<BoardRanks>& boards,Mask live_seats) const;
    void prepare_river_payoffs();
    void populate_river_world(size_t w);
    void prepare_exact_showdown_values();
    void prepare_showdown_values();
    double equity(int wi,Mask board,int seat);
    void add_evaluation_rows(EvaluationPass& evaluation) const;
    Values traverse(int id,int wi,double chance,Values& reach,std::array<Last,10>& last,EvaluationPass* evaluation);
    void report_pass_progress(size_t completed_worlds);
    Values pass(EvaluationPass* evaluation=nullptr, std::array<long double,10>* joint=nullptr);
    bool integrated_checkdown() const;
    bool can_collapse_checkdown() const;
    void find_fixed_checkdown();
    bool has_free_choice(const Node& node) const;
    void collect_training_seats(bool include_locked);
    void prepare(bool supports_compact);
    std::uint64_t final_equity_work_bound() const;
    void check_target(std::uint64_t iteration_work);
    void record_independent_best_policy();
    EvaluationPass evaluate(bool collect_strategy);
    SolveResult finalize() override;
};
}
