// Fixed weights for a transport/dispatch test. This model makes no equilibrium claim.
#include "solver.hpp"
#include <algorithm>
#include <cmath>

namespace riverbench::spot {
    namespace {
        using namespace solver;

        Policy infer(const Problem &problem, Progress) {
            if(problem.variant != Variant::nlhe || !problem.state.board.empty() || !problem.locks.empty()) throw Error{ErrorCode::unsupported_mode, "fixture supports unlocked NLHE preflop decisions"};
            auto legal = legal_actions(problem);
            if(const auto *e = std::get_if<Error>(&legal)) throw *e;
            const auto &menu = std::get<std::vector<Action>>(legal);
            const auto seat = *problem.state.actor;
            constexpr std::string_view ranks = "23456789TJQKA";
            Policy policy;
            auto predict = [&](Cards hand) {
                const double rank = double(ranks.find(hand[0][0]) + ranks.find(hand[1][0])) / 24.;
                const double pair = hand[0][0] == hand[1][0] ? 1. : 0.;
                const double hidden = std::max(0., rank + pair - .5);
                StrategyRow row{
                    {seat, {}, std::move(hand)},
                    {},
                    {},
                    {},
                    {}
                };
                double sum = 0;
                for(const auto &action: menu) {
                    const double weight = action.kind == ActionKind::raise_to ? 2. : action.kind == ActionKind::call ? 1. : 0.;
                    const auto score = std::exp(weight * hidden);
                    sum += score;
                    row.actions.push_back({
                        {action, score},
                        {}
                    });
                }
                for(auto &action: row.actions) action.choice.probability /= sum;
                policy.rows.push_back(std::move(row));
            };
            const auto &range = problem.seats[seat].range;
            if(range.empty()) {
                for(std::size_t i = 0; i < ranks.size(); ++i)
                    for(std::size_t j = 0; j < ranks.size(); ++j)
                        predict({
                            {ranks[i], 'c'               },
                            {ranks[j], i <= j ? 'd' : 'c'}
                        });
            } else {
                for(const auto &hand: range) predict(hand.cards);
            }
            return policy;
        }
    }

    Backend find_backend(std::string_view name, const solver::Budget &) {
        if(name == "fixture_network") return infer;
        if(name == "invalid_fixture")
            return [](const solver::Problem &p, Progress progress) {
                auto policy = infer(p, progress);
                for(auto &action: policy.rows.front().actions) action.choice.probability = 0;
                return policy;
            };
        return {};
    }
}
