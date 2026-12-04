#include "game.hpp"

namespace riverbench::solver::impl::sampled_spot {

bool Game::prepare_validation_tree() {
    if (options.budget.max_work || (!start && !options.target_max_seat_gain)) return false;
    const std::size_t cap = start ? 1024 : 64;
    // Preflight without expanding or charging the trainer on unsupported trees.
    ResponseSearch search(0);
    std::vector<ResponseBoundNode> tree;
    try {
        if (!build_response_bound_tree(0, search, tree,
                std::min(cap, options.budget.max_nodes.value_or(cap)))) return false;
    } catch (const Error& error) {
        if (error.code == ErrorCode::budget_exceeded) return false;
        throw;
    }
    // Retaining both trainers must fit the same policy-cell budget as
    // the ordinary sampler. On larger trees keep sequential seed training.
    std::size_t cells = 0;
    for (const auto& entry : tree) if (!entry.terminal && entry.node->menu.size() > 1) {
        const auto keys = dealer.policy_key_bound(entry.node->actor, start, entry.node->street);
        cells += 2 * max_actions * keys;
    }
    if (cells > options.budget.max_policy_cells.value_or(8'000'000)) return false;
    for (std::size_t id = 0; id < nodes.size(); ++id)
        for (unsigned a = 0; a < nodes[id].children.size(); ++a) child(id, a);
    return true;
}

ModelNashConv Game::measure(const std::vector<unsigned>& players, unsigned seed, unsigned max_checks) {
    const auto limit = std::min<std::size_t>(4096, 65536 / nodes.size());
    auto worlds = dealer.enumerate(limit, final_street);
    const bool exhaustive = !worlds.empty();
    if (!exhaustive) {
        Random holdout(seed);
        const auto count = std::min<std::size_t>(1024, limit);
        for (std::size_t i = 0; i < count; ++i)
            worlds.push_back({dealer.draw(holdout, final_street), 1. / count});
    }
    ModelNashConv metric{0, worlds.size(), exhaustive, {}};
    std::vector<double> weights;
    for (const auto& world : worlds) weights.push_back(world.weight);
    for (auto seat : players) {
        const auto rows = response_values(0, seat, worlds, weights);
        double gain = 0;
        for (const auto& row : rows) gain += row.best - row.baseline;
        metric.value += std::max(0., gain);
    }
    // On independent Hold'em deals, the empirical best response dominates
    // the empirical payoff of the fixed population best response. Hoeffding
    // and a union bound across checkpoints certify the sum of gains.
    if (!exhaustive && problem.variant == Variant::nlhe && std::holds_alternative<ChipEv>(problem.utility)) {
        double chips = problem.state.external_dead_pot;
        for (const auto& seat : problem.seats) chips += seat.behind + seat.committed;
        const double width = 2. * players.size() * chips;
        metric.upper = metric.value + width * std::sqrt(std::log(max_checks / .05) / (2. * worlds.size()));
    }
    return metric;
}

void Game::sample_evaluate(Random& random, std::map<int, Evaluation>& output) {
    const auto deal = dealer.draw(random, final_street);
    const auto& root = nodes.front();
    const auto hand_id = dealer.policy_key(deal, root.actor, root.street, start);
    auto& row = output[hand_id];
    if (row.observations++ == 0) row.example = dealer.card_names(deal.hands[root.actor]);
    const auto key = policy_hand(root, hand_id);
    row.frequency = policy(0, key, true);
    row.seed_frequency = seed_policy(infos, 0, key, root.menu.size(), true);
    row.equity += dealer.showdown_shares(deal)[root.actor];
    for (unsigned a = 0; a < root.children.size(); ++a) {
        auto i = child(0, a);
        while (nodes[i].actor != max_seats) {
            const auto& node = nodes[i];
            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
            const auto key = policy_hand(node, hand);
            if (continuation_coverage && node.menu.size() > 1) {
                auto trained = [&](const auto& state) {
                    const auto it = state.find(info_key(i, key));
                    return it != state.end() && it->second.last_update.iteration > 0 &&
                        std::any_of(it->second.average.begin(), it->second.average.end(), [](double x) { return x > 0; });
                };
                ++continuation_coverage->evaluated;
                if (trained(infos) && (!peer || trained(peer->infos))) ++continuation_coverage->trained_average;
            }
            i = child(i, choose(node, policy(i, key, true), random.next()));
        }
        row.values[a] += payoff(nodes[i], deal, root.actor);
    }
}

std::optional<ResponseValidation> Game::estimate_response(
    const std::vector<unsigned>& players, std::uint64_t training, unsigned seed) {
    // An explicit work cap belongs to the solve. The optional diagnostic
    // leaves its work available to both training runs.
    if (options.budget.max_work) return {};
    const auto max_infos = options.budget.max_policy_cells.value_or(8'000'000) / max_actions;
    try {
        ResponseSearch search(max_infos - infos.size());
        Random fit(seed + 3000), fit_actions(seed + 4000);
        const auto fit_deals = response_fit_deals(training);
        for (std::uint64_t i = 0; i < fit_deals; ++i) {
            const auto deal = dealer.draw(fit, final_street);
            fit_response(0, players[i % players.size()], deal, fit_actions.bits(), search);
        }

        Random holdout(seed + 5000), holdout_actions(seed + 6000);
        ResponseValidation result;
        const auto validation_deals = response_validation_deals(training);
        for (std::uint64_t i = 0; i < validation_deals; ++i) {
            const auto deal = dealer.draw(holdout, final_street);
            const auto draw = holdout_actions.bits();
            const auto baseline_terminal = response_rollout(max_seats, deal, draw, search);
            const auto baseline = response_payoffs(baseline_terminal, deal, search);
            double total_gain = 0;
            for (const auto seat : players) {
                const auto terminal = response_rollout(seat, deal, draw, search);
                if (terminal != baseline_terminal)
                    total_gain += response_payoffs(terminal, deal, search)[seat] - baseline[seat];
            }
            result.observe(total_gain);
        }
        return result;
    } catch (const Error& error) {
        if (error.code != ErrorCode::budget_exceeded && error.code != ErrorCode::no_legal_deal) throw;
    } catch (const std::bad_alloc&) {
        // The strategy remains available if the optional diagnostic runs out of memory.
    }
    return {};
}

std::optional<double> Game::response_upper_bound(const std::vector<unsigned>& players,
    std::uint64_t deals, unsigned seed, std::size_t runs) {
    constexpr std::size_t max_nodes = 64;
    if (start != 0 || final_street != 0 || problem.variant != Variant::nlhe ||
        !std::holds_alternative<ChipEv>(problem.utility) || options.budget.max_work ||
        nodes.size() > max_nodes || !locked.empty()) return {};
    try {
        ResponseSearch search(0);
        std::vector<ResponseBoundNode> tree;
        tree.reserve(max_nodes);
        if (!build_response_bound_tree(0, search, tree, max_nodes)) return {};
        return evaluate_response_bound(players, deals, seed, runs, tree);
    } catch (const Error& error) {
        if (error.code != ErrorCode::budget_exceeded && error.code != ErrorCode::no_legal_deal) throw;
    } catch (const std::bad_alloc&) {
        // This display-only diagnostic may be omitted if the solver exhausts its memory.
    }
    return {};
}

std::vector<Game::ResponseValue> Game::response_values(std::size_t id, unsigned seat,
    const std::vector<WeightedDeal>& worlds, const std::vector<double>& reach) {
    const auto& node = nodes[id];
    std::vector<ResponseValue> result(worlds.size());
    if (node.actor == max_seats) {
        for (std::size_t w = 0; w < worlds.size(); ++w) {
            const double value = reach[w] * payoff(node, worlds[w].deal, seat);
            result[w] = {value, value};
        }
        return result;
    }
    std::vector<Policy> probabilities;
    std::vector<bool> free_choice;
    std::vector<unsigned> group;
    std::map<std::pair<Mask, unsigned>, unsigned> groups;
    for (const auto& world : worlds) {
        const auto& deal = world.deal;
        const auto key = dealer.policy_key(deal, node.actor, node.street, start);
        probabilities.push_back(policy(id, policy_hand(node, key), true));
        free_choice.push_back(node.actor == seat && !root_lock(id, key));
        if (node.actor == seat) {
            auto observation = std::make_pair(deal.hands[seat].used, deal.board_history[node.street]);
            group.push_back(groups.emplace(observation, unsigned(groups.size())).first->second);
        }
    }
    std::vector<Policy> sums(groups.size());
    std::vector<std::vector<ResponseValue>> branches;
    for (unsigned a = 0; a < node.children.size(); ++a) {
        auto next = reach;
        for (std::size_t w = 0; w < worlds.size(); ++w)
            if (!free_choice[w]) next[w] *= probabilities[w][a];
        auto values = response_values(node.children[a], seat, worlds, next);
        for (std::size_t w = 0; w < worlds.size(); ++w) {
            result[w].baseline += values[w].baseline * (free_choice[w] ? probabilities[w][a] : 1.);
            if (free_choice[w]) sums[group[w]][a] += values[w].best;
            else result[w].best += values[w].best;
        }
        if (node.actor == seat) branches.push_back(std::move(values));
    }
    for (std::size_t w = 0; w < worlds.size(); ++w) if (free_choice[w]) {
        const auto& values = sums[group[w]];
        unsigned best = std::max_element(values.begin(), values.begin() + node.children.size()) - values.begin();
        result[w].best = branches[best][w].best;
    }
    return result;
}

const Node& Game::response_node(std::size_t id, const ResponseSearch& search) const {
    return id < nodes.size() ? nodes[id] : search.nodes[id - nodes.size()];
}

std::size_t Game::response_child(std::size_t id, unsigned action, ResponseSearch& search) {
    if (id >= nodes.size()) return child(search.nodes[id - nodes.size()], action, &search);
    const auto& node = nodes[id];
    if (node.children[action] != unvisited) return node.children[action];
    // Unexpanded branches use temporary nodes; the original training tree is frozen.
    auto [edge, inserted] = search.edges.try_emplace(info_key(id, int(action)), unvisited);
    if (inserted) edge->second = expand(node, action, &search);
    return edge->second;
}

const Terminal& Game::response_terminal(const Node& node, const ResponseSearch& search) const {
    return node.terminal < terminals.size()
        ? terminals[node.terminal] : search.terminals[node.terminal - terminals.size()];
}

Payoffs Game::response_payoffs(std::size_t id, const Deal& deal, const ResponseSearch& search) const {
    const auto& node = response_node(id, search);
    const auto& terminal = response_terminal(node, search);
    const auto known = terminal.cache.find(payoff_key(node, terminal, deal.ranks[3]));
    return known == terminal.cache.end() ? settle_terminal(node, terminal, deal.ranks[3]) : known->second;
}

bool Game::build_response_bound_tree(std::size_t id, ResponseSearch& search,
    std::vector<ResponseBoundNode>& tree, std::size_t max_nodes) {
    if (tree.size() == max_nodes) return false;
    const auto& node = response_node(id, search);
    const auto index = tree.size();
    tree.push_back({id, &node});
    if (node.actor == max_seats) {
        tree[index].terminal = &response_terminal(node, search);
        return true;
    }
    for (unsigned a = 0; a < node.children.size(); ++a) {
        tree[index].children.push_back(tree.size());
        if (!build_response_bound_tree(response_child(id, a, search), search, tree, max_nodes)) return false;
    }
    return true;
}

Game::ResponseBoundValues Game::accumulate_response_deal(std::size_t id, const Deal& deal,
    const std::vector<unsigned>& players, const std::array<std::size_t, max_seats>& combos,
    const Payoffs& reach, std::vector<ResponseBoundNode>& tree, std::vector<ResponseBoundTable>& sums) {
    auto& entry = tree[id];
    const auto& node = *entry.node;
    ResponseBoundValues result;
    if (entry.terminal) {
        const auto& terminal = *entry.terminal;
        const auto key = payoff_key(node, terminal, deal.ranks[3]);
        const auto known = terminal.cache.find(key);
        if (known != terminal.cache.end()) {
            result.baseline = known->second;
        } else {
            auto [extra, inserted] = entry.extra_payoffs.try_emplace(key);
            if (inserted) extra->second = settle_terminal(node, terminal, deal.ranks[3]);
            result.baseline = extra->second;
        }
        result.minimum = result.maximum = result.baseline;
        for (auto s : players) sums[id][s][combos[s]] += reach[s] * result.baseline[s];
        return result;
    }

    const auto actor = node.actor;
    const auto frozen = policy(entry.id, dealer.policy_key(deal, actor, 0, 0), entry.children.size(), true);
    result.minimum[actor] = std::numeric_limits<double>::infinity();
    result.maximum[actor] = -std::numeric_limits<double>::infinity();
    for (unsigned a = 0; a < entry.children.size(); ++a) {
        auto next_reach = reach;
        for (auto s : players) if (s != actor) next_reach[s] *= frozen[a];
        const auto child = accumulate_response_deal(entry.children[a], deal, players, combos, next_reach, tree, sums);
        for (auto s : players) {
            result.baseline[s] += frozen[a] * child.baseline[s];
            if (s == actor) {
                result.minimum[s] = std::min(result.minimum[s], child.minimum[s]);
                result.maximum[s] = std::max(result.maximum[s], child.maximum[s]);
            } else {
                result.minimum[s] += frozen[a] * child.minimum[s];
                result.maximum[s] += frozen[a] * child.maximum[s];
            }
        }
    }
    return result;
}

double Game::evaluate_response_bound(const std::vector<unsigned>& players, std::uint64_t deals,
    unsigned seed, std::size_t runs, std::vector<ResponseBoundNode>& tree) {
    std::vector<ResponseBoundTable> sums(tree.size());
    Payoffs baseline{}, squares{}, minimum{}, maximum{}, root_reach;
    root_reach.fill(1.);
    for (const auto& entry : tree) if (entry.terminal) {
        const bool showdown = (entry.node->live_mask & (entry.node->live_mask - 1)) != 0;
        for (auto s : players) {
            // Cash utility is monotone in a seat's own rank, including side pots.
            Ranks ranks(n, 1);
            ranks[s] = 0;
            minimum[s] = std::min(minimum[s], settle(problem, entry.terminal->table, ranks, showdown)[s]);
            ranks[s] = 2;
            maximum[s] = std::max(maximum[s], settle(problem, entry.terminal->table, ranks, showdown)[s]);
        }
    }
    Random validation(seed + 7091);
    for (std::uint64_t i = 0; i < deals; ++i) {
        const auto deal = dealer.draw(validation, final_street);
        std::array<std::size_t, max_seats> combos{};
        for (auto s : players) {
            const auto& cards = deal.hands[s].cards;
            // Sorted concrete combos preserve suit-specific user ranges.
            combos[s] = std::size_t(cards[1] * (cards[1] - 1) / 2 + cards[0]);
        }
        const auto values = accumulate_response_deal(0, deal, players, combos, root_reach, tree, sums);
        for (auto s : players) {
            baseline[s] += values.baseline[s];
            const auto envelope = std::max(values.baseline[s] - values.minimum[s], values.maximum[s] - values.baseline[s]);
            squares[s] += envelope * envelope;
        }
    }
    // Terminal sums already include opponents' reach, so only the deviating seat maximizes.
    for (std::size_t id = tree.size(); id-- > 0;) {
        const auto& entry = tree[id];
        if (entry.terminal) continue;
        for (auto s : players) for (std::size_t h = 0; h < holdem_combos; ++h) {
            const bool best_response = s == entry.node->actor;
            double value = best_response ? -std::numeric_limits<double>::infinity() : 0.;
            for (auto child : entry.children)
                value = best_response ? std::max(value, sums[child][s][h]) : value + sums[child][s][h];
            sums[id][s][h] = value;
        }
    }
    // Apply the one-sided empirical Bernstein inequality to the fixed true best response.
    // Its sample mean and variance are bounded by the empirical maximum and envelope.
    const double log_confidence = std::log(2. * players.size() * runs / (1. - response_confidence));
    const double observations = double(deals);
    double upper = 0.;
    for (auto s : players) {
        const auto& root = sums.front()[s];
        const auto gain = (std::accumulate(root.begin(), root.end(), 0.) - baseline[s]) / observations;
        const auto width = 2. * (maximum[s] - minimum[s]);
        const auto bonus = std::sqrt(2. * squares[s] * log_confidence / (observations * (observations - 1.)))
            + 7. * width * log_confidence / (3. * (observations - 1.));
        upper = std::max(upper, gain + bonus);
    }
    return upper;
}

double Game::fit_response(std::size_t id, unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search) {
    search.step();
    const auto& node = response_node(id, search);
    if (node.actor == max_seats) return response_payoffs(id, deal, search)[seat];
    const auto count = node.children.size();
    if (count == 1) return fit_response(response_child(id, 0, search), seat, deal, draw, search);
    const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
    const auto frozen = policy(id, policy_hand(node, hand), count, true);
    if (node.actor != seat || root_lock(id, hand)) {
        const auto action = choose(node, frozen, response_draw(draw, id));
        return fit_response(response_child(id, action, search), seat, deal, draw, search);
    }

    auto& decision = search.decisions[info_key(id, hand)];
    if (search.decisions.size() > search.max_decisions)
        fail(ErrorCode::budget_exceeded, "sampled spot response exceeds the policy memory budget");
    const auto chosen = decision.action(count);
    Policy values{};
    double baseline = 0;
    for (unsigned a = 0; a < count; ++a) {
        values[a] = fit_response(response_child(id, a, search), seat, deal, draw, search);
        baseline += frozen[a] * values[a];
    }
    decision.observe(values, count, baseline);
    return chosen ? values[*chosen] : baseline;
}

std::size_t Game::response_rollout(unsigned seat, const Deal& deal, std::uint64_t draw, ResponseSearch& search) {
    std::size_t id = 0;
    for (;;) {
        search.step();
        const auto& node = response_node(id, search);
        if (node.actor == max_seats) return id;
        const auto count = node.children.size();
        unsigned action = 0;
        if (count > 1) {
            const auto hand = dealer.policy_key(deal, node.actor, node.street, start);
            std::optional<std::size_t> deviation;
            if (node.actor == seat && !root_lock(id, hand)) {
                const auto found = search.decisions.find(info_key(id, hand));
                if (found != search.decisions.end()) deviation = found->second.action(count);
            }
            action = deviation ? unsigned(*deviation) : choose(node, policy(id, policy_hand(node, hand), count, true), response_draw(draw, id));
        }
        id = response_child(id, action, search);
    }
}

}
