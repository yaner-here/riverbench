// Independent sequence-form regret search for the two three-player fixtures.
// Input: sequence tree (perfect recall), then sparse chance-weighted payoffs.
#include <algorithm>
#include <array>
#include <cmath>
#include <iomanip>
#include <iostream>
#include <vector>
struct Info {int parent;std::vector<int> children;};
struct Player {
    std::vector<Info> info;
    std::vector<double> regret,policy,realization,average,gradient;
};
struct Term {std::array<int,3> seq;std::array<double,3> utility;};
int main() {
    int steps;
    if (!(std::cin >> steps) || steps < 1) return 1;
    std::array<Player,3> players;
    for(auto& p:players) {
        int seqs, infos;
        std::cin >> seqs >> infos;
        p.regret.resize(seqs); p.policy.resize(seqs); p.realization.resize(seqs);
        p.average.resize(seqs); p.gradient.resize(seqs);
        p.info.resize(infos);
        for(auto& it:p.info) {
            int k;std::cin>>it.parent>>k;it.children.resize(k);
            for(auto& a:it.children) std::cin>>a;
        }
    }
    int n;
    std::cin>>n;
    std::vector<Term> terms(n);
    for(auto& t:terms){
        for(auto& a:t.seq)std::cin>>a;
        for(auto& u:t.utility)std::cin>>u;
    }
    for(int step=1;step<=steps;++step) {
        for(auto& p:players){
            p.realization[0]=1;
            for(const auto& it:p.info){
                double sum=0;
                for(auto a:it.children) sum+=p.regret[a];
                for(auto a:it.children) {
                    p.policy[a]= sum>0 ? p.regret[a]/sum : 1./it.children.size();
                    p.realization[a]=p.realization[it.parent]*p.policy[a];
                    p.average[a]+=step*p.realization[a];
                }
            }
            std::fill(p.gradient.begin(),p.gradient.end(),0.);
        }
        for(const auto& t:terms) {
            auto s=t.seq;
            double x=players[0].realization[s[0]],y=players[1].realization[s[1]],z=players[2].realization[s[2]];
            players[0].gradient[s[0]]+=y*z*t.utility[0];
            players[1].gradient[s[1]]+=x*z*t.utility[1];
            players[2].gradient[s[2]]+=x*y*t.utility[2];
        }
        for(auto& p:players){
            for(auto it=p.info.rbegin();it!=p.info.rend();++it){
                double mean=0;
                for(auto a:it->children)mean+=p.policy[a]*p.gradient[a];
                for(auto a:it->children)p.regret[a]=std::max(0.,p.regret[a]+p.gradient[a]-mean);
                p.gradient[it->parent]+=mean;
            }
        }
    }
    std::cout<<std::setprecision(17);
    for(const auto& p:players){
        for(double x:p.average)std::cout<<x<<" ";
        std::cout<<"\n";
    }
}
