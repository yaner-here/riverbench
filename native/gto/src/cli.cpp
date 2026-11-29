#include "internal.hpp"
#include "gto_input.hpp"
#include <fstream>
#include <iomanip>
#include <iostream>
using namespace riverbench::solver;
using namespace riverbench::solver::impl;
using namespace riverbench::input;

namespace {
std::string quote(const std::string& s){
    std::ostringstream out;out<<'"';
    for(unsigned char c:s){if(c=='"'||c=='\\')out<<'\\'<<c;else if(c<32)out<<"\\u"<<std::hex<<std::setw(4)<<std::setfill('0')<<int(c)<<std::dec;else out<<c;}
    return out.str()+'"';
}
template<class T> void optional_(std::optional<T> x){if(x)std::cout<<*x;else std::cout<<"null";}
template<class V,class F> void array_(const V& v,F f){std::cout<<"[";bool first=true;for(auto& x:v){if(!first)std::cout<<",";first=false;f(x);}std::cout<<"]";}
void print_cards(const Cards& c){array_(c,[](auto& s){std::cout<<quote(s);});}
void action_fields(Action a){std::cout<<"\"kind\":"<<quote(a.kind==ActionKind::raise_to?"raise_to":action_key(a))<<",\"to\":"<<a.to;}
void print_actions(const std::vector<Action>& v){array_(v,[](auto a){std::cout<<"{";action_fields(a);std::cout<<"}";});}
template<class T> T unwrap(Result<T> r){if(auto e=std::get_if<Error>(&r))throw *e;return std::move(std::get<T>(r));}
const char* variant_name(Variant v){return v==Variant::nlhe?"nlhe":v==Variant::plo4?"plo4":"plo5";}
void output(const SolveResult& r,const Problem& p){
    auto& ev=r.evaluation;
    std::cout<<"{\"mode\":"<<quote(r.mode==Mode::compact?"compact":"full_tree")<<",\"variant\":"<<quote(variant_name(p.variant))<<",\"algorithm\":"<<quote(r.algorithm==Algorithm::cfr?"cfr":r.algorithm==Algorithm::cfr_plus?"cfr_plus":"dcfr")<<",\"utility_unit\":"<<quote(r.utility_unit==UtilityUnit::chips?"chips":"prize")<<",\"iterations\":"<<r.iterations_completed<<",\"nodes\":"<<r.nodes<<",\"work\":"<<r.work<<",\"joint_hands\":"<<r.joint_hands<<",\"policy_cells\":"<<r.policy_cells<<",\"expected_utility_by_seat\":";
    array_(ev.expected_utility_by_seat,[](auto v){std::cout<<v;});std::cout<<",\"best_response_utility_by_seat\":";array_(ev.best_response_utility_by_seat,[](auto v){std::cout<<v;});std::cout<<",\"nash_conv\":"<<ev.nash_conv<<",\"strategy\":";
    array_(r.strategy,[](const auto& row){
        std::cout<<"{\"seat\":"<<row.decision.seat<<",\"hand\":";print_cards(row.decision.hand);std::cout<<",\"history\":"<<quote(history_key(row.decision.history))<<",\"reach\":";optional_(row.reach);std::cout<<",\"counterfactual_reach\":";optional_(row.counterfactual_reach);std::cout<<",\"showdown_equity\":";optional_(row.showdown_equity);std::cout<<",\"actions\":";
        array_(row.actions,[](auto& a){std::cout<<"{";action_fields(a.choice.action);std::cout<<",\"probability\":"<<a.choice.probability<<",\"conditional_ev\":";optional_(a.conditional_ev);std::cout<<"}";});std::cout<<"}";
    });std::cout<<"}\n";
}
void output(const ReplayResult& r){
    auto& s=r.state;std::cout<<"{\"actor\":";optional_(s.actor);std::cout<<",\"board\":";print_cards(s.board);
    std::cout<<",\"current_bet\":"<<s.current_bet<<",\"raises_this_street\":"<<s.raises_this_street<<",\"last_full_raise\":"<<s.last_full_raise<<",\"external_dead_pot\":"<<s.external_dead_pot<<",\"pot\":"<<r.pot<<",\"seats\":";
    array_(r.seats,[](auto& a){std::cout<<"{\"behind\":"<<a.behind<<",\"committed\":"<<a.committed<<",\"street_committed\":"<<a.street_committed<<",\"dead_committed\":"<<a.dead_committed<<",\"folded\":"<<(a.folded?"true":"false")<<",\"last_acted_price\":";optional_(a.last_acted_price);std::cout<<",\"range\":";array_(a.range,[](auto& h){std::cout<<"{\"cards\":";print_cards(h.cards);std::cout<<",\"weight\":"<<h.weight<<"}";});std::cout<<"}";});
    std::cout<<",\"legal_actions\":";print_actions(r.legal_actions);std::cout<<"}\n";
}
}
int main(int argc,char** argv){
    std::cout<<std::setprecision(15);
    try{
        if(argc==2&&std::string(argv[1])=="--profiles"){
            std::vector<std::string> profiles;for(auto name:{"nlhe","plo4","plo5"})for(int n:{2,3,4,6,8,9})profiles.push_back(std::string(name)+"-"+std::to_string(n)+"max-100bb");
            array_(profiles,[](auto& s){std::cout<<quote(s);});std::cout<<"\n";return 0;
        }
        if(argc==2&&(std::string(argv[1])=="--help"||std::string(argv[1])=="-h")){
            std::cout<<"river-gto {solve|compact|legal|replay} FILE|- [--algorithm cfr|cfr_plus|dcfr] [--iterations N] [--initial-street-only]\nriver-gto --profiles\n";return 0;
        }
        require(argc>=3,"usage: river-gto {solve|compact|replay|legal} FILE [options]");std::string cmd=argv[1];
        std::ifstream f;std::istream* in=&std::cin;if(std::string(argv[2])!="-"){f.open(argv[2]);require(bool(f),"cannot open input");in=&f;}
        auto parsed=read(*in);
        for(int i=3;i<argc;++i){
            std::string k=argv[i];if(k=="--initial-street-only")parsed.o.initial_street_only=true;
            else if(k=="--algorithm"&&i+1<argc)parsed.o.algorithm=algorithm(argv[++i]);
            else if(k=="--iterations"&&i+1<argc)parsed.o.budget.iterations=index_(argv[++i]);
            else require(false,"unknown option "+k);
        }
        if(cmd=="replay"){require(bool(parsed.posts),"replay requires posts");output(unwrap(replay(parsed.p,*parsed.posts,parsed.path)));}
        else{
            require(parsed.path.empty(),"solve and legal take snapshots; use replay for action paths");
            if(cmd=="legal"){auto a=unwrap(legal_actions(parsed.p));std::cout<<"{\"legal_actions\":";print_actions(a);std::cout<<"}\n";}
            else{require(cmd=="solve"||cmd=="compact","unknown command");parsed.o.mode=cmd=="solve"?Mode::full_tree:Mode::compact;output(unwrap(solve(parsed.p,parsed.o)),parsed.p);}
        }
        return 0;
    }catch(const Error& e){
        const char* codes[]={"invalid_input","illegal_history","no_legal_deal","no_pending_decision","unsupported_mode","budget_exceeded"};
        std::cerr<<"{\"code\":"<<quote(codes[int(e.code)])<<",\"message\":"<<quote(e.message)<<"}\n";return 2;
    }catch(const std::exception& e){std::cerr<<"{\"code\":\"invalid_input\",\"message\":"<<quote(e.what())<<"}\n";return 2;}
}
