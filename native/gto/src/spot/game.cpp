#include "game.hpp"

namespace riverbench::solver::impl::sampled_spot {

Game::Game(const Problem& problem, const SolveOptions& options)
    : problem(problem), options(options), n(problem.seats.size()),
      start(unsigned(street(problem.state.board.size()))),
      dealer(problem) {
    for (unsigned i = start + 1; i <= 3; ++i) {
        if (problem.sizing[i].bets.empty() || problem.sizing[i].max_raises == 0) break;
        final_street = i;
    }
    final_street = std::max(final_street, start);
    add_node(table(problem), {}, 0);
    const auto& root = nodes.front();
    for (const auto& lock : problem.locks) {
        require(lock.seat == root.actor && lock.history.empty() && lock.hand &&
            start > 0, "invalid sampled spot root lock");
        require(lock.actions.size() == root.menu.size(), "sampled spot lock must cover all legal actions");
        const int x = card(lock.hand->at(0)), y = card(lock.hand->at(1));
        Hole hole{};
        for (std::size_t i = 0; i < lock.hand->size(); ++i) hole[i] = card(lock.hand->at(i));
        const auto key = problem.variant == Variant::nlhe ? std::min(x, y) * 52 + std::max(x, y)
            : Dealer::omaha_combo(hole, hole_count(problem.variant));
        Policy values{};
        for (std::size_t i = 0; i < root.menu.size(); ++i) {
            require(same(lock.actions[i].action, root.menu[i]) && lock.actions[i].probability >= 0,
                    "sampled spot lock action or weight is invalid");
            values[i] = lock.actions[i].probability;
        }
        const auto total = std::accumulate(values.begin(), values.end(), 0.);
        require(total > 0 && std::isfinite(total), "sampled spot lock has no positive policy");
        for (auto& value : values) value /= total;
        require(locked.emplace(key, values).second, "duplicate sampled spot lock");
    }

    const auto actors = std::count_if(problem.seats.begin(), problem.seats.end(),
        [](const auto& seat) { return !seat.folded && seat.behind > 0; });
    if (start > 0 && problem.variant == Variant::nlhe && actors >= 3 &&
        start == final_street && std::holds_alternative<ChipEv>(problem.utility)) {
        const auto pilot_deals = std::min<std::uint64_t>(65'536, options.budget.iterations * 4096);
        continuation_keys = dealer.estimate_continuation_keys(problem, start, pilot_deals, options.budget.max_work);
        if (!continuation_keys.empty()) {
            work += pilot_deals;
            continuation_coverage.emplace();
        }
    }
    if (problem.variant == Variant::nlhe && options.algorithm == Algorithm::cfr_plus) {
        if (!start && actors >= 3) batch_size = 64;
        if (start && (actors == 2 || !continuation_keys.empty())) batch_size = 32;
    }
}

void Game::sample_train(unsigned seat, Random& random, Random& averaging, const cfr::SampledRounds& round) {
    const bool preflop_response = final_street == 0 && problem.variant == Variant::nlhe &&
        problem.state.raises_this_street > 0;
    const auto deal = dealer.draw(random, final_street, preflop_response);
    accumulate_average(deal, averaging, round.weight());
    train(0, seat, deal, random, round);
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
    require(!legal.empty() && legal.size() <= max_actions, "unsupported action menu for sampled spot");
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
    if (average)
        cfr::regret_match(found->second.average.data(), result.data(), count);
    else
        cfr::regret_match(found->second.regret.data(), result.data(), count);
    return result;
}

Info& Game::information(std::size_t id, int hand) {
    auto& info = infos[info_key(id, hand)];
    if (infos.size() * max_actions > options.budget.max_policy_cells.value_or(8'000'000))
        fail(ErrorCode::budget_exceeded, "sampled spot exceeds the policy memory budget");
    return info;
}

void Game::accumulate_average(const Deal& deal, Random& random, double weight) {
    cfr::AverageStrategyPath path(weight);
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
        id = child(id, unsigned(path.step(node.actor, current.data(), count, random.next())));
    }
}

double Game::train(std::size_t id, unsigned seat, const Deal& deal, Random& random, const cfr::SampledRounds& round) {
    if (options.budget.max_work && ++work > *options.budget.max_work)
        fail(ErrorCode::budget_exceeded, "sampled spot training exceeds the work budget");
    const auto& node = nodes[id];
    if (node.actor == max_seats) return payoff(node, deal, seat);
    if (node.children.size() == 1) return train(child(id, 0), seat, deal, random, round);
    const auto hand = policy_hand(node, dealer.policy_key(deal, node.actor, node.street, start));
    if (const auto* lock = root_lock(id, hand))
        return train(child(id, choose(node, *lock, random.next())), seat, deal, random, round);
    const auto current = policy(id, hand, false);
    const auto count = node.children.size();
    if (seat != node.actor) return train(child(id, choose(node, current, random.next())), seat, deal, random, round);

    auto& info = information(id, hand);
    Policy values{};
    const auto expected = cfr::external_action_values(current.data(), values.data(), count,
        [&](std::size_t a) { return train(child(id, a), seat, deal, random, round); });
    if (batch_size == 1 || (!start && node.street != 0)) {
        round.add(info.regret.data(), values.data(), count, expected, info.last_update);
    } else {
        if (!info.batch_index) {
            batches.emplace_back();
            info.batch_index = static_cast<unsigned>(batches.size());
        }
        auto& batch = batches[info.batch_index - 1];
        if (cfr::accumulate_plus_batch(batch.pending.data(), info.regret.data(), values.data(), count,
                                       expected, ++batch.visits, batch_size))
            info.last_update.iteration = round.iteration();
    }
    return expected;
}

}
