#include "internal.hpp"
#include "algorithms/rule.hpp"
#include "solve_session.hpp"
#ifdef RIVER_CFR_DYNAMICS
#include "cfr_dynamics.hpp"
#endif
#include <limits>
#include <random>

namespace riverbench::solver::impl {
namespace {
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
struct Info {
    int path,seat,hand; bool locked=false;
    std::vector<Action> actions;
    Vec regret,average,policy,delta;
    int own_parent=none, own_action=none;
    double own_reach=1;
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
struct Engine {
    const Problem& p;
    const SolveOptions& o;
    size_t n,cells=0;
    std::uint64_t work=0;
#ifdef RIVER_CFR_DYNAMICS
    bool diagnostic_joint_profile=false;
    std::array<long double,10> joint_sum{};
#endif
    std::vector<int> training_seats;
    CfrUpdate cfr_update=CfrUpdate::simultaneous;
    int updating_seat=none;
    cfr::Round round;
    std::vector<World> worlds;
    std::vector<Node> nodes;
    std::vector<Table> terminal_tables;
    std::vector<ShowdownValues> showdown_values;
    std::vector<size_t> cold_river_showdowns;
    bool independent_policy_solved=false;
    std::optional<EvaluationPass> final_checkpoint;
    std::vector<Path> paths{{none,DealCards{},0}};
    std::map<std::pair<int,std::string>,int> path_ids;
    std::vector<Info> infos;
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

    Engine(const Problem& problem,const SolveOptions& options,bool bounded_preflop=false,FullTreeProgress progress=nullptr):p(problem),o(options),n(p.seats.size()),locks_used(p.locks.size()),deck(p.runout_deck.empty()?(Mask{1}<<52)-1:mask(p.runout_deck)),root_board(mask(p.state.board)),allow_bounded_preflop(bounded_preflop),on_progress(progress){
        for(auto& l:p.locks)lock_paths.push_back(history_key(l.history));
    }
    static void limit(std::uint64_t value,std::optional<std::uint64_t> b,const char* which){
        if(b && value>*b)fail(ErrorCode::budget_exceeded,std::string(which)+" budget exceeded");
    }
    void tick(){limit(++work,o.budget.max_work,"work");}
    void report_progress(unsigned start,unsigned end,double completed,double total){
        const auto percent=std::min(99u,start+unsigned((end-start)*completed/total));
        if(percent>last_percent){
            last_percent=percent;
            on_progress(percent);
        }
    }
    void report_checked_deals(double count){
        checked_deals+=count;
        report_progress(model_ready,deals_ready,checked_deals,deal_candidates[0]);
    }
    void enumerate(size_t seat,World& w,Mask board){
        tick();
        if(seat==n){
            int remaining=0;for(Mask m=deck&~(w.holes|board);m;m&=m-1)++remaining;
            if(remaining>=int(5-p.state.board.size())){
                limit(worlds.size()+1,o.budget.max_joint_hands,"joint hands");
                worlds.push_back(w);
            }
            if(on_progress)report_checked_deals(1);
            return;
        }
        auto& range=p.seats[seat].range;
        if(range.empty()){w.hands[seat]=none;enumerate(seat+1,w,board);return;}
        for(size_t k=0;k<range.size();++k){
            Mask bits=mask(range[k].cards);
            if(bits&(w.holes|board)){
                // One blocker rules out every continuation of this partial deal.
                if(on_progress)report_checked_deals(deal_candidates[seat+1]);
                continue;
            }
            auto saved=w.log_weight;
            w.hands[seat]=int(k);w.holes|=bits;w.log_weight+=std::log(static_cast<long double>(range[k].weight));
            enumerate(seat+1,w,board);
            w.holes^=bits;w.log_weight=saved;
        }
    }
    History history(int path) const {
        History h(paths[path].depth);
        while(path!=0){h[paths[path].depth-1]=paths[path].step;path=paths[path].parent;}
        return h;
    }
    int extend(int parent,const std::variant<PlayedAction,DealCards>& step){
        std::string key;
        if(auto a=std::get_if<PlayedAction>(&step))key=std::to_string(a->seat)+":"+action_key(a->action);
        else key="d"+hand_key(std::get<DealCards>(step).cards);
        auto it=path_ids.emplace(std::make_pair(parent,key),int(paths.size()));
        if(it.second)paths.push_back({parent,step,paths[parent].depth+1});
        return it.first->second;
    }
    int info_for(int path,int seat,int hand,const std::vector<Action>& actions){
        auto inserted=info_ids.emplace(std::make_tuple(path,seat,hand),int(infos.size()));
        if(!inserted.second)return inserted.first->second;
        auto count=actions.size();cells+=count;limit(cells,o.budget.max_policy_cells,"policy cells");
        infos.push_back({path,seat,hand,false,actions,Vec(count),Vec(count),Vec(count,1./count),Vec(count)});
        auto& info=infos.back();
        if(!p.locks.empty()){
            auto hist=history_key(history(path));
            for(size_t k=0;k<p.locks.size();++k){
                auto& l=p.locks[k];
                if(l.seat!=size_t(seat)||lock_paths[k]!=hist||(l.hand&&hand_key(*l.hand)!=hand_key(p.seats[seat].range[hand].cards)))continue;
                require(!info.locked,"overlapping locks");info.locked=true;locks_used[k]=true;
                std::fill(info.policy.begin(),info.policy.end(),0);
                std::set<int> used;
                for(auto& z:l.actions){
                    auto a=std::find_if(actions.begin(),actions.end(),[&](auto x){return same(x,z.action);});
                    require(a!=actions.end()&&std::isfinite(z.probability)&&z.probability>=0&&z.probability<=1,"invalid locked choice");
                    int i=int(a-actions.begin());require(used.insert(i).second,"duplicate locked action");info.policy[i]=z.probability;
                }
                require(std::abs(std::accumulate(info.policy.begin(),info.policy.end(),0.)-1)<1e-9,"locked probabilities must sum to one");
            }
        }
        return inserted.first->second;
    }
    template<class F> void combinations(Mask eligible,int count,F&& f){
        Cards cards;
        auto visit=[&](auto&& self,int start,int left,Mask added)->void{
            if(left==0){f(cards,added);return;}
            for(int i=start;i<=52-left;++i)if(eligible&(Mask{1}<<i)){
                cards.push_back(code(i));self(self,i+1,left-1,added|(Mask{1}<<i));cards.pop_back();
            }
        };
        visit(visit,0,count,0);
    }
    int build(const Table& t,int path,int world,History& h){
        tick();limit(h.size(),o.budget.max_depth,"depth");limit(nodes.size()+1,o.budget.max_nodes,"nodes");
        int id=int(nodes.size());nodes.emplace_back();nodes[id].path=path;nodes[id].board=mask(t.s.board);
        if(!t.s.actor){
            const bool showdown=live(t)>1;
            if(!showdown||t.s.board.size()==5||!fixed_checkdown.empty()||integrated_checkdown()){
                nodes[id].table_id=int(terminal_tables.size());
                terminal_tables.push_back(t);
                if(showdown){
                    auto& board=terminal_tables.back().s.board;
                    board.insert(board.end(),fixed_checkdown.begin(),fixed_checkdown.end());
                }
                return id;
            }
        }
        auto branch=[&](Table& child,const auto& step,Mask bits){
            int next_path=extend(path,step);
            h.emplace_back(step);
            int child_id=build(child,next_path,world,h);
            h.pop_back();nodes[id].edges.push_back({child_id,bits});
        };
        if(t.s.actor){
            int actor=int(*t.s.actor);nodes[id].kind=Node::choice;nodes[id].actor=actor;
            auto menu=actions(p,t,h);nodes[id].actions=menu;
            if(world!=none)nodes[id].info=info_for(path,actor,worlds[world].hands[actor],menu);
            else nodes[id].by_hand.resize(p.seats[actor].range.size(),none);
            for(auto a:menu){Table child=t;act(p,child,a);branch(child,PlayedAction{size_t(actor),a},0);}
        }else{
            nodes[id].kind=Node::chance;
            Mask eligible=deck&~nodes[id].board;
            if(world!=none)eligible&=~worlds[world].holes;
            combinations(eligible,t.s.board.empty()?3:1,[&](const Cards& cards,Mask added){
                if(world==none&&std::none_of(worlds.begin(),worlds.end(),[&](auto& w){return !(w.holes&(nodes[id].board|added));}))return;
                Table child=t;deal(p,child,cards);branch(child,DealCards{cards},added);
            });
        }
        return id;
    }
    int hand_rank(int seat,int hand,const Cards& b){
        std::string key=std::to_string(seat)+":"+std::to_string(hand)+":"+hand_key(b);
        auto v=rank_cache.emplace(key,0);
        if(v.second)v.first->second=rank(p.variant,b,p.seats[seat].range[hand].cards);
        return v.first->second;
    }
    Values payoff(int table_id,int wi){
        if(!showdown_values.empty()){
            const auto& cached=showdown_values[table_id];
            if(cached.by_world.empty())return cached.uncontested;
            Values value{};
            std::copy_n(cached.by_world.begin()+size_t(wi)*n,n,value.begin());
            return value;
        }
        auto it=payoff_cache.emplace(std::make_pair(table_id,wi),Values{});
        if(it.second){
            auto& t=terminal_tables[table_id];Ranks r(n);
            if(live(t)>1)for(size_t s=0;s<n;++s)if(!t.seats[s].folded)r[s]=hand_rank(int(s),worlds[wi].hands[s],t.s.board);
            auto v=settle(p,t,r);
            std::copy(v.begin(),v.end(),it.first->second.begin());
        }
        return it.first->second;
    }
    // Name suits by the ranks visible in each part of this private deal.
    // Suits with identical signatures are interchangeable at showdown.
    std::array<int,4> canonical_suits(const World& world) const {
        std::array<std::array<unsigned,12>,4> signature{};
        auto record=[&](Mask cards,size_t field){
            for(int id=0;id<52;++id)if(cards&(Mask{1}<<id))
                signature[id%4][field]|=1u<<(id/4);
        };
        record(deck,0);
        record(root_board,1);
        for(size_t seat=0;seat<n;++seat)if(world.hands[seat]!=none)
            record(mask(p.seats[seat].range[world.hands[seat]].cards),2+seat);
        std::array<int,4> order{0,1,2,3};
        std::sort(order.begin(),order.end(),[&](int a,int b){return signature[a]<signature[b];});
        return order;
    }
    std::vector<BoardRanks> sample_boards(const World& world,
                                        const std::vector<std::array<int,52>>& shuffled_decks){
        const Mask eligible=deck&~(root_board|world.holes);
        const int missing=5-int(p.state.board.size());
        std::size_t available=0;
        for(Mask m=eligible;m;m&=m-1)++available;
        std::size_t board_count=1;
        for(int k=0;k<missing;++k)board_count=board_count*(available-k)/(k+1);
        std::vector<BoardRanks> ranks;
        auto record=[&](const Cards& extra){
            tick();
            auto board=p.state.board;
            board.insert(board.end(),extra.begin(),extra.end());
            BoardRanks values{};
            for(size_t seat=0;seat<n;++seat)if(!p.seats[seat].folded)
                values[seat]=hand_rank(int(seat),world.hands[seat],board);
            ranks.push_back(values);
        };
        if(board_count<=o.checkdown_samples){
            combinations(eligible,missing,[&](const Cards& extra,Mask){record(extra);});
        }else{
            // For any compatible hole-card deal, the first legal cards of a
            // uniform deck permutation give a uniform draw without replacement.
            const auto suits=canonical_suits(world);
            for(const auto& order:shuffled_decks){
                Cards extra;
                for(const int canonical:order){
                    const int card_id=(canonical/4)*4+suits[canonical%4];
                    if(!(eligible&(Mask{1}<<card_id)))continue;
                    extra.push_back(code(card_id));
                    if(int(extra.size())==missing)break;
                }
                record(extra);
            }
        }
        return ranks;
    }
    RankOrders rank_orders(const std::vector<BoardRanks>& boards,Mask live_seats) const {
        std::array<size_t,10> seats{};
        size_t active=0;
        for(size_t s=0;s<n;++s)if(live_seats&(Mask{1}<<s))seats[active++]=s;
        std::vector<Mask> keys;
        keys.reserve(boards.size());
        for(const auto& ranks:boards){
            std::sort(seats.begin(),seats.begin()+active,[&](auto a,auto b){return ranks[a]<ranks[b];});
            Mask key=0, ordinal=0;
            for(size_t i=0;i<active;++i){
                if(i&&ranks[seats[i]]!=ranks[seats[i-1]])++ordinal;
                key|=ordinal<<(4*seats[i]);
            }
            keys.push_back(key);
        }
        std::sort(keys.begin(),keys.end());
        RankOrders orders;
        for(Mask key:keys){
            if(orders.empty()||orders.back().first!=key)orders.emplace_back(key,1);
            else ++orders.back().second;
        }
        return orders;
    }
    void prepare_river_payoffs(){
        // Private hands affect showdown ranks, never the legal river betting
        // tree. Keep one payout per terminal/world and pay uncontested pots once.
        const size_t contested=std::count_if(terminal_tables.begin(),terminal_tables.end(),
            [](const Table& t){return live(t)>1;});
        // Use the existing lazy cache if the dense table exceeds 32 MiB,
        // or if the work budget does not cover even one round and its report.
        constexpr size_t max_bytes=32u<<20;
        if(terminal_tables.size()>max_bytes/sizeof(ShowdownValues))return;
        size_t room=max_bytes-terminal_tables.size()*sizeof(ShowdownValues);
        if(contested>room/sizeof(size_t))return;
        room-=contested*sizeof(size_t);
        if(contested>room/sizeof(double)/n/worlds.size())return;
        if(o.budget.max_work){
            const auto remaining=*o.budget.max_work-work;
            if(remaining/(training_seats.size()+1)/worlds.size()<nodes.size())return;
        }
        showdown_values.resize(terminal_tables.size());
        cold_river_showdowns.reserve(contested);
        for(size_t id=0;id<terminal_tables.size();++id){
            auto& values=showdown_values[id];
            if(live(terminal_tables[id])==1){
                const auto ev=settle(p,terminal_tables[id],Ranks(n));
                std::copy(ev.begin(),ev.end(),values.uncontested.begin());
            }else{
                values.by_world.resize(worlds.size()*n);
                cold_river_showdowns.push_back(id);
            }
        }
    }
    void populate_river_world(size_t w){
        // The first traversal visits and charges each terminal once. Settle
        // this world's contested terminals together to reuse the hand ranks.
        Ranks ranks(n);
        for(size_t s=0;s<n;++s)if(!p.seats[s].folded)
            ranks[s]=hand_rank(int(s),worlds[w].hands[s],p.state.board);
        for(size_t id:cold_river_showdowns){
            const auto ev=settle(p,terminal_tables[id],ranks);
            std::copy(ev.begin(),ev.end(),showdown_values[id].by_world.begin()+w*n);
        }
    }
    void prepare_exact_showdown_values(){
        showdown_values.resize(terminal_tables.size());
        std::vector<size_t> contested;
        for(size_t id=0;id<terminal_tables.size();++id){
            const auto& table=terminal_tables[id];
            if(live(table)==1){
                const auto ev=settle(p,table,Ranks(n));
                std::copy(ev.begin(),ev.end(),showdown_values[id].uncontested.begin());
            }else contested.push_back(id);
        }
        if(contested.empty())return;
        if(contested.size()>25'000'000/n/worlds.size())
            fail(ErrorCode::budget_exceeded,"exact checkdown payoff memory budget exceeded");
        const int missing=5-int(p.state.board.size());
        std::uint64_t total_boards=0;
        for(const auto& world:worlds){
            unsigned available=0;
            for(Mask m=deck&~(world.holes|root_board);m;m&=m-1)++available;
            std::uint64_t combinations=1;
            for(int k=1;k<=missing;++k)combinations=combinations*(available+1-k)/k;
            total_boards+=combinations;
        }
        if(o.budget.max_work&&total_boards>*o.budget.max_work-work)
            fail(ErrorCode::budget_exceeded,"work budget cannot enumerate all exact checkdown runouts");
        for(size_t id:contested)showdown_values[id].by_world.resize(n*worlds.size());
        std::vector<size_t> active;
        for(size_t seat=0;seat<n;++seat)if(!p.seats[seat].folded)active.push_back(seat);
        std::uint64_t finished=0;
        for(size_t w=0;w<worlds.size();++w){
            const auto& world=worlds[w];
            Cards board=p.state.board;
            board.resize(5);
            std::uint64_t draws=0;
            // Only order and ties determine all pot winners. Cap the count
            // table independently of runout count, and drain it when full.
            std::unordered_map<Mask,unsigned> histogram;
            auto drain=[&]{
                Ranks order(n);
                for(const auto& [key,count]:histogram){
                    for(size_t s:active)order[s]=int((key>>(4*s))&15);
                    for(size_t id:contested){
                        tick();
                        const auto payoff=settle(p,terminal_tables[id],order,true);
                        auto dest=showdown_values[id].by_world.begin()+w*n;
                        for(size_t s=0;s<n;++s)dest[s]+=count*payoff[s];
                    }
                }
                histogram.clear();
            };
            std::array<Mask,10> hands{};
            for(size_t s:active)hands[s]=suit_bits(p.seats[s].range[world.hands[s]].cards);
            std::vector<int> available;
            const Mask eligible=deck&~(root_board|world.holes);
            for(int c=0;c<52;++c)if(eligible&(Mask{1}<<c))available.push_back(c);
            auto record=[&](Mask board_suits){
                tick();
                BoardRanks values{};
                for(size_t s:active){
                    values[s]=p.variant==Variant::nlhe?holdem_rank(hands[s]|board_suits):
                        rank(p.variant,board,p.seats[s].range[world.hands[s]].cards);
                }
                std::sort(active.begin(),active.end(),[&](size_t a,size_t b){return values[a]<values[b];});
                Mask key=0,ordinal=0;
                for(size_t i=0;i<active.size();++i){
                    if(i&&values[active[i]]!=values[active[i-1]])++ordinal;
                    key|=ordinal<<(4*active[i]);
                }
                ++histogram[key];
                if(histogram.size()==4096)drain();
                ++draws;
                if(on_progress&&(draws%4096==0))
                    report_progress(tree_ready,payoffs_ready,finished+draws,total_boards);
            };
            auto visit=[&](auto&& self,size_t start,size_t left,Mask board_suits)->void{
                if(!left){record(board_suits);return;}
                for(size_t i=start;i+left<=available.size();++i){
                    const int c=available[i];
                    if(p.variant!=Variant::nlhe)board[5-left]=code(c);
                    self(self,i+1,left-1,board_suits|suit_bit(c));
                }
            };
            visit(visit,0,size_t(missing),suit_bits(p.state.board));
            drain();
            for(size_t id:contested){
                auto dest=showdown_values[id].by_world.begin()+w*n;
                for(size_t s=0;s<n;++s)dest[s]/=double(draws);
            }
            finished+=draws;
            if(on_progress)report_progress(tree_ready,payoffs_ready,finished,total_boards);
        }
    }
    void prepare_showdown_values(){
        std::mt19937 random(0x52495645);
        std::vector<std::array<int,52>> shuffled_decks(o.checkdown_samples);
        for(auto& order:shuffled_decks){
            std::iota(order.begin(),order.end(),0);
            // Reuse the permutations across worlds for consistent chance samples.
            for(size_t i=0;i+1<order.size();++i){
                const auto bound=std::uint32_t(order.size()-i);
                const auto reject=std::uint32_t(0-bound)%bound;
                std::uint32_t draw;
                do { draw=random(); } while(draw<reject);
                std::swap(order[i],order[i+draw%bound]);
            }
        }
        std::vector<std::vector<BoardRanks>> boards;
        boards.reserve(worlds.size());
        for(const auto& world:worlds){
            boards.push_back(sample_boards(world,shuffled_decks));
            // Compact preflop reporting uses the same blocker-aware boards as the payoffs.
            // Enumerating all five-card completions here would defeat the sampling budget.
            if(o.mode==Mode::compact&&p.state.board.empty()){
                size_t first=0;
                while(p.seats[first].folded)++first;
                size_t second=first+1;
                while(p.seats[second].folded)++second;
                double wins=0;
                for(const auto& ranks:boards.back())
                    wins+=ranks[first]==ranks[second]?.5:double(ranks[first]>ranks[second]);
                const auto share=wins/boards.back().size();
                equity_cache[{int(boards.size()-1),root_board,int(first)}]=share;
                equity_cache[{int(boards.size()-1),root_board,int(second)}]=1-share;
            }
            if(on_progress)report_progress(tree_ready,samples_ready,boards.size(),worlds.size());
        }
        // Reuse winning/tied order counts for every terminal with the same
        // surviving seats. Chip and prize settlement still use the exact pot rules.
        std::map<Mask,std::vector<RankOrders>> by_live_seats;
        showdown_values.resize(terminal_tables.size());
        size_t payoff_cells=0;
        for(size_t id=0;id<terminal_tables.size();++id){
            const auto& table=terminal_tables[id];
            auto& values=showdown_values[id];
            if(live(table)==1){
                const auto ev=settle(p,table,Ranks(n));
                std::copy(ev.begin(),ev.end(),values.uncontested.begin());
                if(on_progress)report_progress(samples_ready,payoffs_ready,id+1,terminal_tables.size());
                continue;
            }
            payoff_cells+=n*worlds.size();
            limit(payoff_cells,25'000'000,"showdown memory");
            Mask live_seats=0;
            for(size_t s=0;s<n;++s)if(!table.seats[s].folded)live_seats|=Mask{1}<<s;
            auto [entry,inserted]=by_live_seats.try_emplace(live_seats);
            if(inserted){
                entry->second.reserve(worlds.size());
                for(const auto& draws:boards)entry->second.push_back(rank_orders(draws,live_seats));
            }
            values.by_world.resize(n*worlds.size());
            std::unordered_map<Mask,Vec> outcomes;
            for(size_t w=0;w<worlds.size();++w){
                tick();
                auto dest=values.by_world.begin()+w*n;
                for(const auto& [order,count]:entry->second[w]){
                    auto [outcome,new_order]=outcomes.try_emplace(order);
                    if(new_order){
                        Ranks ranks(n);
                        for(size_t s=0;s<n;++s)ranks[s]=int((order>>(4*s))&15);
                        outcome->second=settle(p,table,ranks,true);
                    }
                    for(size_t s=0;s<n;++s)dest[s]+=outcome->second[s]*double(count);
                }
                for(size_t s=0;s<n;++s)dest[s]/=double(boards[w].size());
                if(on_progress){
                    const double settled=double(id)+double(w+1)/worlds.size();
                    report_progress(samples_ready,payoffs_ready,settled,terminal_tables.size());
                }
            }
        }
    }
    double equity(int wi,Mask board,int seat){
        auto v=equity_cache.emplace(std::make_tuple(wi,board,seat),0.);
        if(!v.second)return v.first->second;
        size_t other=0;while(other==size_t(seat)||p.seats[other].folded)++other;
        if (p.variant == Variant::nlhe && p.state.board.size() >= 3) {
            Mask shown = 0;
            unsigned visible = 0;
            for (int c = 0; c < 52; ++c) if (board & (Mask{1} << c)) {
                shown |= suit_bit(c);
                ++visible;
            }
            const auto hero = shown | suit_bits(p.seats[seat].range[worlds[wi].hands[seat]].cards);
            const auto opponent = shown | suit_bits(p.seats[other].range[worlds[wi].hands[other]].cards);
            const Mask eligible = deck & ~(board | worlds[wi].holes);
            double wins = 0, draws = 0;
            auto record = [&](Mask extra) {
                const auto a = holdem_rank(hero | extra), b = holdem_rank(opponent | extra);
                wins += a == b ? .5 : double(a > b);
                ++draws;
                tick();
            };
            if (visible == 5) record(0);
            else for (int a = 0; a < 52; ++a) if (eligible & (Mask{1} << a)) {
                if (visible == 4) record(suit_bit(a));
                else for (int b = a + 1; b < 52; ++b)
                    if (eligible & (Mask{1} << b)) record(suit_bit(a) | suit_bit(b));
            }
            return v.first->second = wins / draws;
        }
        Cards shown;for(int c=0;c<52;++c)if(board&(Mask{1}<<c))shown.push_back(code(c));
        double total=0,weight=0;
        combinations(deck&~(board|worlds[wi].holes),5-int(shown.size()),[&](const Cards& extra,Mask){
            tick();auto b=shown;b.insert(b.end(),extra.begin(),extra.end());
            int a=hand_rank(seat,worlds[wi].hands[seat],b),z=hand_rank(int(other),worlds[wi].hands[other],b);
            total+=a==z?.5:double(a>z);++weight;
        });
        return v.first->second=total/weight;
    }
    void add_evaluation_rows(EvaluationPass& evaluation) const {
        while(evaluation.rows.size()<infos.size()){
            const auto& info=infos[evaluation.rows.size()];
            auto& row=evaluation.rows.emplace_back();
            row.policy=info.policy;
            if(!info.locked)
                cfr::regret_match(info.average.data(),row.policy.data(),row.policy.size());
            row.br.resize(info.actions.size());
            if(evaluation.collect_strategy)row.action_ev.resize(info.actions.size());
        }
    }
    // Weight by chance and opponents' reach. The responding player's own
    // sequence is free, including actions assigned zero by its current policy.
    Values traverse(int id,int wi,double chance,Values& reach,std::array<Last,10>& last,EvaluationPass* evaluation){
        tick();
        auto& node=nodes[id];
        if(node.kind==Node::terminal){
            auto v=payoff(node.table_id,wi);
            if(evaluation){
                for(size_t s=0;s<n;++s){
                    double weight=chance;
                    for(size_t j=0;j<n;++j)if(j!=s)weight*=reach[j];
                    auto l=last[s];
                    if(l.info==none)evaluation->br_root[s]+=weight*v[s];else evaluation->rows[l.info].br[l.action]+=weight*v[s];
                }
            }
            return v;
        }
        Values v{};
        if(node.kind==Node::chance){
            size_t count=0;
            for(auto& e:node.edges)if(!(worlds[wi].holes&e.cards))++count;
            for(auto& e:node.edges)if(!(worlds[wi].holes&e.cards)){
                auto child=traverse(e.child,wi,chance/count,reach,last,evaluation);
                if(updating_seat!=none)v[updating_seat]+=child[updating_seat]/count;
                else for(size_t s=0;s<n;++s)v[s]+=child[s]/count;
            }
            return v;
        }
        int s=node.actor,info=node.info;
        if(info==none){
            int& slot=node.by_hand[worlds[wi].hands[s]];
            if(slot==none)slot=info_for(node.path,s,worlds[wi].hands[s],node.actions);
            info=slot;
        }
        auto old=last[s];double own=reach[s],cf=chance;
        for(size_t j=0;j<n;++j)if(int(j)!=s)cf*=reach[j];
        // infos may grow during shared-tree discovery. Keep only indices over recursion.
        if(evaluation){
            if(size_t(info)>=evaluation->rows.size())add_evaluation_rows(*evaluation);
            auto& row=evaluation->rows[info];
            row.parent_info=old.info;row.parent_action=old.action;
            if(evaluation->collect_strategy){
                row.cf+=cf;row.reach+=cf*own;
                if(o.mode==Mode::compact&&cf*own>0&&(!o.initial_street_only||node.board==root_board))row.equity+=cf*own*equity(wi,node.board,s);
            }
        }
        const bool update=!evaluation&&!independent_policy_solved&&!infos[info].locked&&(updating_seat==none||updating_seat==s);
        if(!evaluation && iterations_completed==0){
            infos[info].own_parent=old.info;
            infos[info].own_action=old.action;
        }
        double first_action_value=0,mean_difference=0;
        for(size_t a=0;a<node.edges.size();++a){
            double policy=evaluation?evaluation->rows[info].policy[a]:infos[info].policy[a];
            reach[s]=own*policy;last[s]={info,int(a)};
            auto child=traverse(node.edges[a].child,wi,chance,reach,last,evaluation);
            if(updating_seat!=none)v[updating_seat]+=policy*child[updating_seat];
            else for(size_t j=0;j<n;++j)v[j]+=policy*child[j];
            if(evaluation){
                if(evaluation->collect_strategy)evaluation->rows[info].action_ev[a]+=cf*own*child[s];
            }
            else if(update){
                // Center before accumulating over worlds with different reach weights.
                if(a==0)first_action_value=child[s];
                const double difference=child[s]-first_action_value;
                infos[info].delta[a]+=cf*difference;
                mean_difference+=policy*difference;
            }
        }
        if(update)for(auto& x:infos[info].delta)x-=cf*mean_difference;
        reach[s]=own;last[s]=old;
        return v;
    }
    void report_pass_progress(size_t completed_worlds){
        // Each pass visits every compatible deal. Include the final evaluation pass.
        const double completed=double(iterations_completed)*worlds.size()+completed_worlds;
        const double total=(double(training_iterations)+1)*worlds.size();
        report_progress(integrated_checkdown()?payoffs_ready:tree_ready,100,completed,total);
    }
    Values pass(EvaluationPass* evaluation=nullptr){
        Values value{},reach;reach.fill(1);std::array<Last,10> last{};
        for(size_t w=0;w<worlds.size();++w){
            if(!cold_river_showdowns.empty())populate_river_world(w);
            auto child=traverse(worlds[w].root,int(w),worlds[w].prior,reach,last,evaluation);
            if(evaluation)for(size_t s=0;s<n;++s)value[s]+=worlds[w].prior*child[s];
#ifdef RIVER_CFR_DYNAMICS
            else if(diagnostic_joint_profile)for(size_t s=0;s<n;++s)joint_sum[s]+=static_cast<long double>(worlds[w].prior)*child[s];
#endif
            if(on_progress&&(!evaluation||evaluation->collect_strategy)&&w+1<worlds.size())report_pass_progress(w+1);
        }
        cold_river_showdowns.clear();
        return value;
    }
    size_t iterations_completed=0,training_iterations=0;
    bool integrated_checkdown() const {return o.checkdown_samples||o.checkdown_exact;}
    bool can_collapse_checkdown() const {
        if(!o.initial_street_only)return false;
        for(const auto& lock:p.locks){
            if(!o.checkdown_exact&&o.mode==Mode::full_tree)return false;
            for(const auto& step:lock.history)if(std::holds_alternative<DealCards>(step))return false;
        }
        const auto next_street=street(p.state.board.size())+1;
        for(int st=next_street;st<=3;++st){
            const auto& sizing=p.sizing[st];
            if(sizing.max_raises==0)continue;
            if(!sizing.bets.empty()||(sizing.oop_bets&&!sizing.oop_bets->empty())||
               (sizing.ip_bets&&!sizing.ip_bets->empty()))return false;
        }
        return true;
    }
    void find_fixed_checkdown(){
        if(!can_collapse_checkdown()||p.runout_deck.empty()||integrated_checkdown())return;
        Cards runout;
        for(const auto& c:p.runout_deck)if(!(root_board&(Mask{1}<<card(c))))runout.push_back(c);
        // Every compatible private deal leaves this entire runout available.
        // With no future wagers there are no decisions to report past this street.
        if(runout.size()==5-p.state.board.size())fixed_checkdown=std::move(runout);
    }
    bool has_free_choice(const Node& node) const {
        if(p.locks.empty())return true;
        if(node.info!=none)return !infos[node.info].locked;
        // Shared full-tree nodes (river or collapsed checkdown) are reachable
        // for every legal private deal. Preserve lazy info discovery order.
        const auto hist=history_key(history(node.path));
        std::set<std::string> locked_hands;
        for(size_t k=0;k<p.locks.size();++k){
            const auto& lock=p.locks[k];
            if(lock.seat!=size_t(node.actor)||lock_paths[k]!=hist)continue;
            if(!lock.hand)return false;
            locked_hands.insert(hand_key(*lock.hand));
        }
        if(locked_hands.empty())return true;
        const auto& range=p.seats[node.actor].range;
        return std::any_of(worlds.begin(),worlds.end(),[&](const World& world){
            return !locked_hands.count(hand_key(range[world.hands[node.actor]].cards));
        });
    }
    void select_update_schedule(){
#ifdef RIVER_CFR_DYNAMICS
        // Empirical joint payoffs use one simultaneous profile per round.
        if(diagnostic_joint_profile){training_seats.push_back(none);return;}
#endif
        std::array<bool,10> strategic{};
        for(const auto& node:nodes){
            if(node.kind!=Node::choice||node.edges.size()<2||strategic[node.actor])continue;
            // Preserve CFR+'s per-seat passes, including locked seats.
            if(o.algorithm==Algorithm::cfr_plus||has_free_choice(node))strategic[node.actor]=true;
        }
        for(size_t s=0;s<n;++s)if(strategic[s])training_seats.push_back(int(s));
        // Multiway DCFR updates one decision-making seat at a time.
        const auto simultaneous_limit=cfr::rule(o.algorithm).simultaneous_through;
        if(simultaneous_limit && training_seats.size()<=simultaneous_limit){
            training_seats.assign(1,none);
            return;
        }
        cfr_update=CfrUpdate::alternating;
        // Purely forced play still has a traversal per budgeted iteration.
        if(training_seats.empty())training_seats.push_back(o.algorithm==Algorithm::cfr?0:none);
    }
    bool can_stop_between_rounds() const {
        return cfr_update==CfrUpdate::alternating&&o.algorithm!=Algorithm::cfr_plus;
    }
    void prepare(){
        validate(p);
        require(o.mode==Mode::full_tree||o.mode==Mode::compact,"unknown mode");
        require(o.algorithm==Algorithm::cfr||o.algorithm==Algorithm::cfr_plus||o.algorithm==Algorithm::dcfr,"unknown algorithm");
        auto t=table(p);
        const bool bounded_preflop = allow_bounded_preflop && (!p.runout_deck.empty() || o.checkdown_samples > 0);
        if(o.mode==Mode::compact&&((p.state.board.empty()&&!bounded_preflop)||live(t)!=2||o.algorithm==Algorithm::cfr))fail(ErrorCode::unsupported_mode,"compact needs a postflop spot with exactly two unfolded seats and CFR+ or DCFR");
        if(!p.state.actor)fail(ErrorCode::no_pending_decision,"no pending decision");
        require(o.budget.iterations>0&&o.budget.threads>0,"iterations and threads must be positive");
        if(o.target_nash_conv)require(std::isfinite(*o.target_nash_conv)&&*o.target_nash_conv>=0,
            "NashConv target must be finite and non-negative");
        require(!o.checkdown_exact||!o.checkdown_samples,"checkdown_exact and checkdown_samples are mutually exclusive");
        require(o.checkdown_samples<=128,"checkdown sample limit is 128");
        require(!integrated_checkdown()||can_collapse_checkdown(),
                "integrated checkdown requires an initial-street solve with no future betting or future locks");
        training_iterations=o.budget.iterations;
        for(auto& s:p.seats){
            if(o.mode==Mode::compact&&s.folded)require(s.range.size()<=1,"compact folded seat may hold only fixed dead cards");
            else if(!s.folded)require(!s.range.empty(),"missing hand range");
        }
        find_fixed_checkdown();
        if(on_progress){
            deal_candidates[n]=1;
            for(size_t seat=n;seat>0;--seat){
                deal_candidates[seat-1]=deal_candidates[seat]*std::max(size_t(1),p.seats[seat-1].range.size());
            }
        }
        World w;enumerate(0,w,root_board);
        if(worlds.empty())fail(ErrorCode::no_legal_deal,"no compatible hole cards and runout");
        long double largest=worlds.front().log_weight,total=0;
        for(auto& x:worlds)largest=std::max(largest,x.log_weight);
        for(auto& x:worlds)total+=std::exp(x.log_weight-largest);
        for(auto& x:worlds)x.prior=double(std::exp(x.log_weight-largest)/total);
        History h;
        const bool shared_tree=p.state.board.size()==5||o.mode==Mode::compact||
                               !fixed_checkdown.empty()||integrated_checkdown();
        if(shared_tree){
            int root=build(t,0,none,h);for(auto& x:worlds)x.root=root;
            if(on_progress)report_progress(deals_ready,tree_ready,1,1);
        }else{
            for(size_t i=0;i<worlds.size();++i){
                worlds[i].root=build(t,0,int(i),h);
                if(on_progress)report_progress(deals_ready,tree_ready,i+1,worlds.size());
            }
        }
        if(integrated_checkdown()){
            if(o.checkdown_exact)prepare_exact_showdown_values();
            else prepare_showdown_values();
        }
        select_update_schedule();
        if(p.state.board.size()==5&&o.mode==Mode::full_tree&&!integrated_checkdown())prepare_river_payoffs();
        const bool limit_to_complete_rounds=can_stop_between_rounds();
        if(o.budget.max_work&&(limit_to_complete_rounds||integrated_checkdown())){
            // A traversal visits each private tree once, or the shared tree
            // once per legal deal. Leave one complete traversal for reporting.
            const size_t copies=shared_tree?worlds.size():1;
            const auto passes=(*o.budget.max_work-work)/nodes.size()/copies;
            if(passes<=training_seats.size())fail(ErrorCode::budget_exceeded,"work budget cannot fit training and evaluation");
            const auto affordable=(passes-1)/training_seats.size();
            if(!limit_to_complete_rounds&&o.checkdown_exact&&affordable<training_iterations&&!o.target_nash_conv)
                fail(ErrorCode::budget_exceeded,"work budget cannot fit requested exact-checkdown training iterations");
            const bool limit_rounds=limit_to_complete_rounds?!o.target_nash_conv:bool(o.checkdown_samples);
            if(limit_rounds&&affordable<training_iterations)training_iterations=static_cast<size_t>(affordable);
            if(training_iterations<o.budget.iterations)stop_reason=StopReason::work_budget;
        }
    }
    std::uint64_t final_equity_work_bound() const {
        if(o.mode!=Mode::compact||(p.state.board.empty()&&o.checkdown_samples))return 0;
        const int missing=5-int(p.state.board.size());
        int available=0;
        for(Mask eligible=deck&~root_board;eligible;eligible&=eligible-1)++available;
        std::uint64_t completions=1;
        for(int i=0;i<missing;++i)completions=completions*(available-i)/(i+1);
        // Each complete board can contribute to equity at each subset of its new cards, for both live seats.
        const auto prefixes=o.initial_street_only?1u:1u<<missing;
        return std::uint64_t{2}*worlds.size()*completions*prefixes;
    }
    void check_target(std::uint64_t iteration_work){
        if(!o.target_nash_conv||iterations_completed>=training_iterations)return;
        const bool scheduled=iterations_completed>=early_stop_first_round &&
            (iterations_completed-early_stop_first_round)%early_stop_interval==0;
        bool final_attempt=false;
        if(o.budget.max_work){
            const auto remaining=*o.budget.max_work-work;
            const auto equity=final_equity_work_bound();
            const auto pass_work=iteration_work/training_seats.size();
            if(remaining<pass_work)return;
            const auto available_passes=(remaining-std::min(remaining,equity))/pass_work;
            // Reserve one full-policy evaluation. If no further iteration fits,
            // certify this profile now, so a successful solve can reuse it.
            final_attempt=available_passes<=training_seats.size();
            if(!final_attempt){
                // With exactly one more round and one reporting pass left,
                // skip the optional checkpoint and train that round.
                if(can_stop_between_rounds()&&available_passes==training_seats.size()+1)return;
                // If the full iteration limit still fits, don't spend its last
                // reserved pass on an optional checkpoint. A larger requested
                // limit must not prevent an already-attainable target check.
                const auto remaining_rounds=training_iterations-iterations_completed;
                const bool limit_fits=remaining_rounds<=(available_passes-1)/training_seats.size();
                const bool check_fits=remaining_rounds<=(available_passes-2)/training_seats.size();
                if(limit_fits&&!check_fits)return;
            }
        }
        if(!scheduled&&!final_attempt)return;
        auto checkpoint=evaluate(final_attempt);
        const bool met=checkpoint.result.nash_conv<=*o.target_nash_conv;
        // For a solve that stops between complete rounds, the final
        // checkpoint already contains the strategy to return.
        if(met||(final_attempt&&can_stop_between_rounds())){
            if(final_attempt)final_checkpoint=std::move(checkpoint);
            stop_reason=met?StopReason::target_reached:StopReason::work_budget;
            training_iterations=iterations_completed;
        }else if(final_attempt&&*o.budget.max_work-work<iteration_work+iteration_work/training_seats.size()){
            // Compact equity work can be lower than its conservative bound.
            // Use the actual remaining budget before abandoning another round.
            fail(ErrorCode::budget_exceeded,"work budget cannot reach the requested NashConv target");
        }
    }
    void record_independent_best_policy(){
        // With fixed opponents and no later free decision on the same path,
        // each decision maximizes its own conditional payoff independently.
        // With alternating classical CFR the seat list already counts legal,
        // unlocked choices. A partial seat pass cannot solve a multiplayer tree.
        if(o.algorithm==Algorithm::cfr&&cfr_update==CfrUpdate::alternating&&training_seats.size()>1)return;
        int responder=none;
        for(const auto& row:infos)if(!row.locked&&row.actions.size()>1){
            if((updating_seat!=none&&updating_seat!=row.seat)||
               (responder!=none&&responder!=row.seat))return;
            responder=row.seat;
        }
        if(responder==none)return;
        std::vector<bool> free_path(paths.size());
        for(const auto& row:infos)if(!row.locked&&row.actions.size()>1)free_path[row.path]=true;
        // A path is interned after its parent. Propagate the existence of a
        // free ancestor; bail out if it would influence another free choice.
        for(size_t i=1;i<paths.size();++i)if(free_path[paths[i].parent]){
            if(free_path[i])return;
            free_path[i]=true;
        }
        for(const auto& row:infos)if(!row.locked&&row.actions.size()>1)
            for(double value:row.delta)if(!std::isfinite(value))return;
        for(auto& row:infos){
            if(row.locked||row.actions.size()==1)continue;
            // First-pass counterfactual advantages differ by precisely the
            // action payoff differences times opponents' and chance reach.
            // All deals compatible with this hand/history have been visited.
            const auto best=*std::max_element(row.delta.begin(),row.delta.end());
            const auto ties=std::count(row.delta.begin(),row.delta.end(),best);
            for(size_t a=0;a<row.actions.size();++a)
                row.average[a]=row.policy[a]=row.delta[a]==best?1./ties:0.;
        }
        independent_policy_solved=true;
    }
    void accumulate_average(){
        // Perfect recall gives each information set one preceding own action.
        // Parents are discovered first. Chance mass is constant for a row and
        // cancels when its realization-weighted strategy is normalized.
        for(auto& row:infos){
            if(updating_seat!=none && row.seat!=updating_seat)continue;
            if(row.own_parent!=none){
                const auto& parent=infos[row.own_parent];
                row.own_reach=parent.own_reach*parent.policy[row.own_action];
            }
            if(row.locked)continue;
            for(size_t a=0;a<row.actions.size();++a)
                row.average[a]+=round.average_weight*row.own_reach*row.policy[a];
        }
    }
    void update_policy(){
        for(auto& row:infos)if(!row.locked&&(updating_seat==none||row.seat==updating_seat)){
            for(size_t a=0;a<row.actions.size();++a){
                row.regret[a]=round.finish(row.regret[a]+row.delta[a]);
                row.delta[a]=0;
            }
            cfr::regret_match(row.regret.data(),row.policy.data(),row.policy.size());
        }
    }
    size_t step(size_t count){
        const auto target=iterations_completed+std::min(count,training_iterations-iterations_completed);
        while(iterations_completed<target){
            const auto& update=cfr::rule(o.algorithm);
            round=update.round(double(iterations_completed+1));
            const auto before_pass=work;
            // Alternating passes use the latest opponent policies. A simultaneous
            // pass accumulates regrets for every seat before updating any policy.
            for(int seat:training_seats){
                updating_seat=seat;
                pass();
                if(iterations_completed==0&&!independent_policy_solved)record_independent_best_policy();
                if(independent_policy_solved)continue;
                // The alternating CFR+ average uses the profile just before
                // the last seat updates (Tammelin, Algorithm 1 for heads-up).
                const bool average_after=update.alternating_average==cfr::AlternatingAverage::before_last_seat &&
                    updating_seat!=none && updating_seat!=int(n-1);
                if(!average_after)accumulate_average();
                update_policy();
                if(average_after)accumulate_average();
            }
            updating_seat=none;
            ++iterations_completed;
            if(on_progress)report_pass_progress(0);
            check_target(work-before_pass);
            if(iterations_completed==training_iterations)break;
        }
        return iterations_completed;
    }
    EvaluationPass evaluate(bool collect_strategy){
        EvaluationPass evaluation{collect_strategy,{}};
        evaluation.rows.reserve(infos.size());
        add_evaluation_rows(evaluation);
        const auto value=pass(&evaluation);
        if(on_progress&&collect_strategy)report_pass_progress(worlds.size());
        // Each private information set has a unique preceding own action by
        // perfect recall. Aggregate all worlds before selecting a best action.
        std::vector<size_t> order(infos.size());std::iota(order.begin(),order.end(),0);
        std::sort(order.begin(),order.end(),[&](auto a,auto b){return paths[infos[a].path].depth>paths[infos[b].path].depth;});
        for(auto i:order){
            const auto& row=evaluation.rows[i];
            double best=infos[i].locked?std::inner_product(row.br.begin(),row.br.end(),row.policy.begin(),0.):*std::max_element(row.br.begin(),row.br.end());
            if(row.parent_info==none)evaluation.br_root[infos[i].seat]+=best;
            else evaluation.rows[row.parent_info].br[row.parent_action]+=best;
        }
        auto& result=evaluation.result;
        result.expected_utility_by_seat.assign(value.begin(),value.begin()+n);
        result.best_response_utility_by_seat.assign(evaluation.br_root.begin(),evaluation.br_root.begin()+n);
        for(size_t s=0;s<n;++s){
            const double gain=evaluation.br_root[s]-value[s];
            // NaN must never turn into a passing checkpoint.
            result.nash_conv+=std::isfinite(gain)?std::max(0.,gain):std::numeric_limits<double>::infinity();
        }
        return evaluation;
    }
    SolveResult finalize(){
        for(bool b:locks_used)require(b,"lock did not match any decision");
        auto evaluation=final_checkpoint?std::move(*final_checkpoint):evaluate(true);
        SolveResult out{};out.mode=o.mode;out.algorithm=o.algorithm;out.iterations_completed=iterations_completed;
        out.cfr_update=cfr_update;
        out.utility_unit=(std::holds_alternative<Icm>(p.utility)||std::holds_alternative<Pko>(p.utility))?UtilityUnit::prize:UtilityUnit::chips;
        out.evaluation=std::move(evaluation.result);
        out.stop_reason=stop_reason;
        for(size_t i=0;i<infos.size();++i){
            const auto& row=infos[i];
            const auto& stats=evaluation.rows[i];
            auto hist=history(row.path);
            if(o.initial_street_only&&std::any_of(hist.begin(),hist.end(),[](auto& e){return std::holds_alternative<DealCards>(e);}))continue;
            StrategyRow z{{size_t(row.seat),std::move(hist),p.seats[row.seat].range[row.hand].cards},{},stats.reach,stats.cf,{}};
            if(o.mode==Mode::compact&&stats.reach>0)z.showdown_equity=stats.equity/stats.reach;
            for(size_t a=0;a<row.actions.size();++a)z.actions.push_back({{row.actions[a],stats.policy[a]},stats.reach>0?std::optional<double>(stats.action_ev[a]/stats.reach):std::nullopt});
            out.strategy.push_back(std::move(z));
        }
        out.nodes=nodes.size();out.joint_hands=worlds.size();out.policy_cells=cells;out.work=work;
        return out;
    }
    SolveResult run(){
        prepare();
        step(o.budget.iterations);
        return finalize();
    }
};
}
}
namespace riverbench::solver {
Result<SolveResult> solve(const Problem& p,const SolveOptions& o){
    return impl::solve_with_progress(p,o,nullptr);
}
}

namespace riverbench::solver::impl {
Result<SolveResult> solve_with_progress(const Problem& p,const SolveOptions& o,FullTreeProgress on_progress){
    try{return Engine(p,o,false,on_progress).run();}catch(const Error& e){return e;}
    catch(const std::bad_alloc&){return Error{ErrorCode::budget_exceeded,"allocation failed"};}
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
    Engine engine(p,o);
    engine.diagnostic_joint_profile=true;
    engine.prepare();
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
                                  row.parent_info,row.parent_action,info.regret});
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

struct SolveSession::State {
    Problem problem;
    SolveOptions options;
    Engine engine;
    bool finalized = false;

    State(Problem input, SolveOptions settings)
        : problem(std::move(input)), options(settings), engine(problem, options, true) {}
};

SolveSession::SolveSession(Problem problem, SolveOptions options)
    : state_(std::make_unique<State>(std::move(problem), options)) {
    state_->engine.prepare();
}

SolveSession::~SolveSession() = default;
const Problem& SolveSession::problem() const { return state_->problem; }

std::size_t SolveSession::step(std::size_t count) {
    require(!state_->finalized, "solve already finalized");
    return state_->engine.step(count);
}

bool SolveSession::done() const {
    return state_->engine.iterations_completed == state_->engine.training_iterations;
}

SolveResult SolveSession::finalize() {
    require(!state_->finalized, "solve already finalized");
    state_->finalized = true;
    return state_->engine.finalize();
}
}
