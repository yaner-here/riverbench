#include "exact.hpp"

#define BOOST_MP_STANDALONE
#include <boost/multiprecision/cpp_int.hpp>

#include <algorithm>
#include <unordered_map>

namespace gto::detail {

    using Rational = boost::multiprecision::cpp_rational;

    struct ExactRegret::Impl {
        const Game &game;
        const RegretProfile &profile;
        const std::vector<std::size_t> &node_groups;
        const std::vector<ParentEdge> &parents;
        const std::vector<double> &root_weight_factors;
        std::size_t player;
        double utility_scale;
        std::unordered_map<std::size_t, Rational> values;
        std::unordered_map<std::size_t, Rational> reaches;
        std::unordered_map<std::size_t, std::vector<Rational>> chance_rows;
        std::unordered_map<std::size_t, std::vector<Rational>> policy_rows;

        static void normalize(std::vector<Rational> &weights) {
            Rational total = 0;
            for(const auto &weight: weights) total += weight;
            for(auto &weight: weights) weight /= total;
        }

        const std::vector<Rational> &chance(std::size_t id) {
            const auto [pos, inserted] = chance_rows.try_emplace(id);
            auto &row = pos->second;
            if(!inserted) return row;
            const auto &edges = game.nodes[id].edges;
            row.reserve(edges.size());
            for(std::size_t edge = 0; edge < edges.size(); ++edge) {
                if(id == game.root && !root_weight_factors.empty()) {
                    Rational weight = 1;
                    for(std::size_t seat = 0; seat < game.players; ++seat) { weight *= Rational(root_weight_factors[edge * game.players + seat]); }
                    row.push_back(std::move(weight));
                } else {
                    row.emplace_back(edges[edge].probability);
                }
            }
            normalize(row);
            return row;
        }

        const std::vector<Rational> &policy(std::size_t group) {
            const auto [pos, inserted] = policy_rows.try_emplace(group);
            auto &row = pos->second;
            if(inserted) {
                row.assign(profile[group].begin(), profile[group].end());
                normalize(row);
            }
            return row;
        }

        const Rational &value(std::size_t id) {
            const auto [pos, inserted] = values.try_emplace(id);
            auto &result = pos->second;
            if(!inserted) return result;
            const auto &node = game.nodes[id];
            if(node.kind == NodeKind::terminal) {
                result = node.utilities[player];
            } else {
                const auto &weights = node.kind == NodeKind::chance ? chance(id) : policy(node_groups[id]);
                for(std::size_t a = 0; a < weights.size(); ++a) {
                    if(weights[a] != 0) result += weights[a] * value(node.edges[a].child);
                }
            }
            return result;
        }

        const Rational &reach(std::size_t id) {
            const auto [pos, inserted] = reaches.try_emplace(id);
            auto &result = pos->second;
            if(!inserted) return result;
            if(id == game.root) {
                result = 1;
                return result;
            }
            const auto [parent, edge] = parents[id];
            const auto &node = game.nodes[parent];
            result = reach(parent);
            if(result == 0) return result;
            if(node.kind == NodeKind::chance) result *= chance(parent)[edge];
            else if(node.player != player) result *= policy(node_groups[parent])[edge];
            return result;
        }

        std::vector<long double> increments(const std::vector<std::size_t> &members) {
            const auto &mixed = policy(node_groups[members.front()]);
            std::vector<Rational> differences(mixed.size());
            for(const auto member: members) {
                const auto &weight = reach(member);
                if(weight == 0) continue;
                const auto &edges = game.nodes[member].edges;
                const auto &base = value(edges.front().child);
                for(std::size_t a = 1; a < edges.size(); ++a) { differences[a] += weight * (value(edges[a].child) - base); }
            }
            Rational mean = 0;
            for(std::size_t a = 1; a < mixed.size(); ++a) mean += mixed[a] * differences[a];
            std::vector<long double> result;
            result.reserve(mixed.size());
            for(auto &difference: differences) {
                difference -= mean;
                difference /= Rational(utility_scale);
                result.push_back(difference.convert_to<long double>());
            }
            return result;
        }
    };

    ExactRegret::ExactRegret(const Game &game, const RegretProfile &profile, const std::vector<std::size_t> &node_groups, const std::vector<ParentEdge> &parents, const std::vector<double> &root_weight_factors, std::size_t player, double utility_scale)
        : impl_(new Impl{game, profile, node_groups, parents, root_weight_factors, player, utility_scale}) {}

    ExactRegret::~ExactRegret() = default;

    std::vector<long double> ExactRegret::increments(const std::vector<std::size_t> &members) { return impl_->increments(members); }

} // namespace gto::detail
