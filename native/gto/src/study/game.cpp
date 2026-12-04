#include "game.hpp"
#include "sampled_strategy.hpp"

namespace riverbench::solver::impl::study {

Game::Game(const Problem& problem, const SolveOptions& options, bool batch_preflop_cfr_plus)
    : problem(problem), options(options), n(problem.seats.size()),
      start(unsigned(street(problem.state.board.size()))),
      batch_preflop_cfr_plus(batch_preflop_cfr_plus), dealer(problem) {
    for (unsigned i = start + 1; i <= 3; ++i) {
        if (problem.sizing[i].bets.empty() || problem.sizing[i].max_raises == 0) break;
        final_street = i;
    }
    final_street = std::max(final_street, start);
    add_node(table(problem), {}, 0);
    const auto& root = nodes.front();
    for (const auto& lock : problem.locks) {
        require(lock.seat == root.actor && lock.history.empty() && lock.hand &&
            start > 0, "invalid sampled Study root lock");
        require(lock.actions.size() == root.menu.size(), "sampled Study lock must cover all legal actions");
        const int x = card(lock.hand->at(0)), y = card(lock.hand->at(1));
        Hole hole{};
        for (std::size_t i = 0; i < lock.hand->size(); ++i) hole[i] = card(lock.hand->at(i));
        const auto key = problem.variant == Variant::nlhe ? std::min(x, y) * 52 + std::max(x, y)
            : omaha_class(hole, hole_count(problem.variant));
        Policy values{};
        for (std::size_t i = 0; i < root.menu.size(); ++i) {
            require(same(lock.actions[i].action, root.menu[i]) && lock.actions[i].probability >= 0,
                    "sampled Study lock action or weight is invalid");
            values[i] = lock.actions[i].probability;
        }
        const auto total = std::accumulate(values.begin(), values.end(), 0.);
        require(total > 0 && std::isfinite(total), "sampled Study lock has no positive policy");
        for (auto& value : values) value /= total;
        require(locked.emplace(key, values).second, "duplicate sampled Study lock");
    }

    const auto actors = std::count_if(problem.seats.begin(), problem.seats.end(),
        [](const auto& seat) { return !seat.folded && seat.behind > 0; });
    if (start > 0 && problem.variant == Variant::nlhe) {
        if (actors >= 3 && start == final_street && std::holds_alternative<ChipEv>(problem.utility)) {
            const auto pilot_deals = std::min<std::uint64_t>(65'536, options.budget.iterations * 4096);
            continuation_keys = dealer.estimate_continuation_keys(problem, start, pilot_deals, options.budget.max_work);
            if (!continuation_keys.empty()) {
                work += pilot_deals;
                continuation_coverage.emplace();
            }
        }
        batch_postflop_cfr_plus = options.algorithm == Algorithm::cfr_plus && (actors == 2 || !continuation_keys.empty());
    }
}

void Game::sample_train(unsigned seat, Random& random, Random& averaging, double weight) {
    const bool preflop_response = final_street == 0 && problem.variant == Variant::nlhe &&
        problem.state.raises_this_street > 0;
    const auto deal = dealer.draw(random, final_street, preflop_response);
    accumulate_average(deal, averaging, weight);
    train(0, seat, deal, random);
}

std::size_t Game::add_node(Table board, History path, unsigned depth, ResponseSearch* search) {
    // Advance through empty streets together. The placeholder is used only
    // for the betting rules. Player information and payoffs use sampled cards.
    static const std::array<Cards, 4> placeholders{{{}, {"2c", "3d", "4h"}, {"5s"}, {"6c"}}};
    unsigned stage = unsigned(street(board.s.board.size()));
    const auto alive = live(board);
    while (!board.s.actor && alive > 1 && stage < 3) {
        const auto& next = problem.sizing[stage + 1];
        if (next.bets.empty() || next.max_raises == 0) break;
        ++stage;
        deal(problem, board, placeholders[stage]);
    }
    const auto id = nodes.size() + (search ? search->nodes.size() : 0);
    check_sampled_tree_budget(options.budget, id + 1, depth);
    auto& node = search ? search->nodes.emplace_back() : nodes.emplace_back();
    node.street = stage;
    node.depth = depth;
    if (!board.s.actor) {
        node.terminal = terminals.size() + (search ? search->terminals.size() : 0);
        std::optional<Chips> paid;
        bool equal_paid = true;
        for (unsigned s = 0; s < n; ++s) if (!board.seats[s].folded) {
            auto amount = board.seats[s].committed - board.seats[s].dead_committed;
            if (paid && *paid != amount) equal_paid = false;
            paid = amount;
            node.live_mask |= 1u << s;
        }
        if (search) search->terminals.push_back({std::move(board), {}, equal_paid});
        else terminals.push_back({std::move(board), {}, equal_paid});
        return id;
    }
    const auto seat = *board.s.actor;
    const auto legal = actions(problem, board, path);
    require(!legal.empty() && legal.size() <= max_actions, "unsupported Study action menu");
    node.actor = unsigned(seat);
    node.menu = legal;
    node.children.assign(legal.size(), unvisited);
    node.unexpanded = std::move(board);
    if (stage == 0) node.preflop_path = std::move(path);
    return id;
}

std::size_t Game::expand(const Node& node, unsigned action_index, ResponseSearch* search) {
    Table next = *node.unexpanded;
    const auto action = node.menu[action_index];
    act(problem, next, action);
    History path;
    // Keep the raise in the key so its children cannot match the opening override.
    if (node.street == 0 && !problem.preflop_overrides.empty()) {
        path = node.preflop_path;
        path.emplace_back(PlayedAction{node.actor, action});
    }
    return add_node(std::move(next), std::move(path), node.depth + 1, search);
}

Mask Game::payoff_key(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const {
    Mask key = 0;
    if (terminal.single_winner_set) {
        int best = -1;
        for (unsigned s = 0; s < n; ++s) if (node.live_mask & (1u << s)) {
            if (ranks[s] > best) { key = 0; best = ranks[s]; }
            if (ranks[s] == best) key |= Mask{1} << s;
        }
    } else {
        for (unsigned s = 0; s < n; ++s) if (node.live_mask & (1u << s)) {
            unsigned beaten = 0;
            for (unsigned q = 0; q < n; ++q)
                if ((node.live_mask & (1u << q)) && ranks[q] < ranks[s]) ++beaten;
            key |= Mask{beaten} << (s * 4);
        }
    }
    return key;
}

Payoffs Game::settle_terminal(const Node& node, const Terminal& terminal, const RankBySeat& ranks) const {
    const Ranks actual(ranks.begin(), ranks.begin() + n);
    const bool showdown = (node.live_mask & (node.live_mask - 1)) != 0;
    const auto result = settle(problem, terminal.table, actual, showdown);
    Payoffs values{};
    std::copy_n(result.begin(), n, values.begin());
    return values;
}

double Game::payoff(const Node& node, const Deal& deal, unsigned seat) {
    auto& terminal = terminals[node.terminal];
    const auto value = [&](const RankBySeat& ranks) {
        auto [it, inserted] = terminal.cache.try_emplace(payoff_key(node, terminal, ranks));
        if (inserted) it->second = settle_terminal(node, terminal, ranks);
        return it->second[seat];
    };
    double sum = value(deal.ranks[3]);
    if (deal.extra_count == 0 || !(node.live_mask & (node.live_mask - 1))) return sum;
    for (unsigned i = 0; i < deal.extra_count; ++i) sum += value(deal.extra_showdowns[i]);
    return sum / (1 + deal.extra_count);
}

Policy Game::seed_policy(const std::unordered_map<std::uint64_t, Info>& state, std::size_t id,
                   int hand, std::size_t count, bool average) const {
    if (const auto* lock = root_lock(id, hand)) return *lock;
    const auto found = state.find(info_key(id, hand));
    Policy result{};
    if (found == state.end()) {
        std::fill_n(result.begin(), count, 1. / count);
        return result;
    }
    double sum = 0;
    for (unsigned a = 0; a < count; ++a)
        sum += result[a] = std::max(0., average ? found->second.average[a] : found->second.regret[a]);
    // The independent averaging walk can miss a trained continuation.
    if (sum == 0 && average && id != 0 && !continuation_keys.empty() && found->second.updates)
        for (unsigned a = 0; a < count; ++a) sum += result[a] = std::max(0.f, found->second.regret[a]);
    for (unsigned a = 0; a < count; ++a) result[a] = sum > 0 ? result[a] / sum : 1. / count;
    return result;
}

Info& Game::information(std::size_t id, int hand) {
    auto& info = infos[info_key(id, hand)];
    if (infos.size() * max_actions > options.budget.max_policy_cells.value_or(8'000'000))
        fail(ErrorCode::budget_exceeded, "sampled Study exceeds the policy memory budget");
    return info;
}

void Game::accumulate_average(const Deal& deal, Random& random, double weight) {
    AverageStrategyPath<max_seats> path(weight);
    for (std::size_t id = 0; nodes[id].actor != max_seats;) {
        const auto& node = nodes[id];
        const auto count = node.menu.size();
        if (count == 1) {
            id = child(id, 0);
            continue;
        }
        const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
        const auto current = policy(id, hand, false);
        const double contribution = path.weight(node.actor);
        if (contribution > 0 && !root_lock(id, hand)) {
            auto& average = information(id, hand).average;
            for (unsigned a = 0; a < count; ++a) average[a] += contribution * current[a];
        }
        id = child(id, unsigned(path.step(node.actor, current, count, random.next())));
    }
}

void Game::update_regrets(Info& info, const Node& node, const Policy& values, double expected) {
    const auto visits = ++info.updates;
    const auto count = node.children.size();
    const bool batch_preflop = batch_preflop_cfr_plus && node.street == 0;
    if ((!batch_preflop && !batch_postflop_cfr_plus) || visits <= 2) {
        for (unsigned a = 0; a < count; ++a)
            info.regret[a] = updated_sampled_regret(options.algorithm, info.regret[a], values[a] - expected, visits);
        return;
    }

    // Keep the current policy fixed while signed deltas in a batch offset
    // each other. Frequent early updates help sparsely visited decisions.
    if (info.pending_index == 0) {
        pending_regrets.emplace_back();
        info.pending_index = static_cast<unsigned>(pending_regrets.size());
    }
    auto& pending = pending_regrets[info.pending_index - 1];
    for (unsigned a = 0; a < count; ++a) pending[a] += float(values[a] - expected);

    const unsigned batch_size = node.street > 0 ? 32 : 64;
    const bool early_batch = visits < batch_size && (visits & (visits - 1)) == 0;
    if (early_batch || visits % batch_size == 0) {
        for (unsigned a = 0; a < count; ++a) {
            info.regret[a] = updated_sampled_regret(options.algorithm, info.regret[a], pending[a], visits);
            pending[a] = 0;
        }
    }
}

double Game::train(std::size_t id, unsigned seat, const Deal& deal, Random& random) {
    if (options.budget.max_work && ++work > *options.budget.max_work)
        fail(ErrorCode::budget_exceeded, "sampled Study training exceeds the work budget");
    const auto& node = nodes[id];
    if (node.actor == max_seats) return payoff(node, deal, seat);
    if (node.children.size() == 1) return train(child(id, 0), seat, deal, random);
    const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
    if (const auto* lock = root_lock(id, hand))
        return train(child(id, choose(node, *lock, random.next())), seat, deal, random);
    const auto current = policy(id, hand, false);
    const auto count = node.children.size();
    if (seat != node.actor) return train(child(id, choose(node, current, random.next())), seat, deal, random);

    auto& info = information(id, hand);
    Policy values{};
    double expected = 0;
    for (unsigned a = 0; a < count; ++a) {
        values[a] = train(child(id, a), seat, deal, random);
        expected += current[a] * values[a];
    }
    update_regrets(info, node, values, expected);
    return expected;
}

}
