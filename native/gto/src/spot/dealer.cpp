#include "dealer.hpp"
#include <bit>
#include <ranges>
#include <span>

namespace riverbench::solver::impl::sampled_spot {

    Terminal::Terminal(Table state): table(std::move(state)) {
        std::optional<Chips> paid;
        for(unsigned seat = 0; seat < table.seats.size(); ++seat) {
            const auto &player = table.seats[seat];
            if(player.folded) continue;
            const auto amount = player.committed - player.dead_committed;
            if(paid && *paid != amount) single_winner_set = false;
            paid = amount;
            live_mask |= 1u << seat;
        }
    }

    Mask Terminal::payoff_key(const RankBySeat &ranks) const {
        const auto n = table.seats.size();
        Mask key = 0;
        if(single_winner_set) {
            int best = -1;
            for(unsigned s = 0; s < n; ++s)
                if(live_mask & (1u << s)) {
                    if(ranks[s] > best) {
                        key = 0;
                        best = ranks[s];
                    }
                    if(ranks[s] == best) key |= Mask{1} << s;
                }
        } else {
            for(unsigned s = 0; s < n; ++s)
                if(live_mask & (1u << s)) {
                    unsigned beaten = 0;
                    for(unsigned q = 0; q < n; ++q)
                        if((live_mask & (1u << q)) && ranks[q] < ranks[s]) ++beaten;
                    key |= Mask{beaten} << (s * 4);
                }
        }
        return key;
    }

    Payoffs Terminal::payout(const Problem &problem, const RankBySeat &ranks) const {
        const auto n = table.seats.size();
        const Ranks actual(ranks.begin(), ranks.begin() + n);
        const bool showdown = std::popcount(live_mask) > 1;
        const auto result = settle(problem, table, actual, showdown);
        Payoffs values{};
        std::copy_n(result.begin(), n, values.begin());
        return values;
    }

    std::pair<double, double> Terminal::payout_bounds(const Problem &problem, unsigned seat) const {
        // Cash utility is monotone in a seat's own rank, including side pots.
        RankBySeat ranks;
        ranks.fill(1);
        ranks[seat] = 0;
        const auto low = payout(problem, ranks)[seat];
        ranks[seat] = 2;
        return {low, payout(problem, ranks)[seat]};
    }

    double Terminal::payoff(const Problem &problem, const Deal &deal, unsigned seat) {
        const auto value = [&](const RankBySeat &ranks) {
            auto [it, inserted] = cache.try_emplace(payoff_key(ranks));
            if(inserted) it->second = payout(problem, ranks);
            return it->second[seat];
        };
        double sum = value(deal.ranks[3]);
        if(deal.extra_count == 0 || std::popcount(live_mask) <= 1) return sum;
        for(unsigned i = 0; i < deal.extra_count; ++i) sum += value(deal.extra_showdowns[i]);
        return sum / (1 + deal.extra_count);
    }

    unsigned holdem_class(unsigned a, unsigned b) {
        const auto high = std::max(a, b) / 4;
        const auto low = std::min(a, b) / 4;
        return a % 4 == b % 4 ? high * 13 + low : low * 13 + high;
    }

    OpeningDeal draw_opening(Random &random) {
        std::array<unsigned, 52> deck;
        std::ranges::iota(deck, 0u);
        for(unsigned i = 0; i < 2 * opening_seats + 5; ++i) std::swap(deck[i], deck[i + random.index(52 - i)]);

        Mask board = 0;
        for(unsigned i = 2 * opening_seats; i < 2 * opening_seats + 5; ++i) board |= suit_bit(deck[i]);
        OpeningDeal deal;
        for(unsigned seat = 0; seat < opening_seats; ++seat) {
            const auto a = deck[2 * seat], b = deck[2 * seat + 1];
            deal.hands[seat] = holdem_class(a, b);
            deal.ranks[seat] = holdem_rank(board | suit_bit(a) | suit_bit(b));
        }
        return deal;
    }

    void validate_opening(const Problem &problem) {
        validate(problem);
        require(
            problem.variant == Variant::nlhe && problem.state.board.empty() && problem.state.actor && problem.state.raises_this_street == 0 && problem.runout_deck.empty() && problem.seats.size() == opening_seats &&
                std::holds_alternative<ChipEv>(problem.utility) && problem.locks.empty(),
            "unsupported sampled opening model"
        );
        const auto stack = problem.seats.front().behind + problem.seats.front().committed;
        for(const auto &seat: problem.seats)
            require(
                !seat.folded && seat.range.empty() && seat.behind + seat.committed == stack && !seat.last_acted_price && !seat.dead_committed && seat.committed == seat.street_committed, "sampled opening requires uniform ranges and equal starting stacks"
            );
        for(std::size_t street = 1; street < problem.sizing.size(); ++street) {
            const auto &sizing = problem.sizing[street];
            require(sizing.bets.empty() && sizing.raises.empty() && !sizing.oop_bets && !sizing.ip_bets && !sizing.oop_raises && !sizing.ip_raises, "sampled opening requires checkdown after preflop");
        }
    }

    int omaha_class(const Hole &hand, int count) {
        std::array<int, 13> faces{};
        std::array<int, 4> suits{};
        for(int i = 0; i < count; ++i) {
            ++faces[hand[i] / 4];
            ++suits[hand[i] % 4];
        }
        const auto pairs = std::count_if(suits.begin(), suits.end(), [](int n) { return n >= 2; });
        int high = -1, fourth = -13, distinct = 0;
        for(int r = 12; r >= 0; --r)
            if(faces[r]) {
                if(high < 0) high = r;
                if(++distinct == 4) {
                    fourth = r;
                    break;
                }
            }
        bool suited_ace = false;
        for(int i = 0; i < count; ++i)
            if(hand[i] / 4 == 12 && suits[hand[i] % 4] >= 2) suited_ace = true;
        const int group = faces[12] >= 2 ? 0 : faces[11] >= 2 ? 1 : high - fourth <= 5 ? (high >= 9 ? 2 : 3) : suited_ace ? 4 : 5;
        return group * 3 + std::min(2, int(pairs));
    }

    // Combinatorial number system, using the sorted card indices. Even a
    // five-card hand followed by two postflop categories fits in a signed int.
    int Dealer::omaha_combo(Hole cards, int count) {
        std::sort(cards.begin(), cards.begin() + count);
        int key = 0;
        for(int i = 0; i < count; ++i) {
            int choose = 1;
            for(int j = 1; j <= i + 1; ++j) choose = choose * (cards[i] + 1 - j) / j;
            key += choose;
        }
        return key;
    }

    std::size_t Dealer::policy_key_bound(unsigned seat, unsigned start, unsigned current) const {
        std::size_t keys = variant == Variant::nlhe ? (start ? 1326 : 169) : exact_omaha_seat == seat ? (hole == 4 ? 270725 : 2598960) : (start ? 18 * 9 : 18);
        if(!ranges[seat].empty()) keys = std::min(keys, ranges[seat].size());
        for(unsigned stage = start + 1; stage <= current; ++stage) keys *= 9;
        return keys;
    }

    Dealer::Dealer(const Problem &problem): variant(problem.variant), hole(hole_count(variant)), n(problem.seats.size()), original_board(problem.state.board), blocked(mask(original_board)) {
        if(variant != Variant::nlhe && !problem.locks.empty()) exact_omaha_seat = problem.locks.front().seat;
        for(unsigned i = 0; i < n; ++i) {
            double scale = 0;
            for(const auto &entry: problem.seats[i].range)
                if(!(mask(entry.cards) & blocked)) scale = std::max(scale, entry.weight);
            for(const auto &entry: problem.seats[i].range) {
                Holding holding;
                holding.used = mask(entry.cards);
                if(holding.used & blocked) continue;
                holding.suits = suit_bits(entry.cards);
                for(int j = 0; j < hole; ++j) holding.cards[j] = card(entry.cards[j]);
                std::sort(holding.cards.begin(), holding.cards.begin() + hole);
                auto &range = ranges[i];
                holding.weight = entry.weight;
                const auto cumulative = range.empty() ? 0.L : range.back().cumulative;
                holding.cumulative = cumulative + static_cast<long double>(entry.weight) / scale;
                range.push_back(holding);
            }
            if(!problem.seats[i].range.empty() && ranges[i].empty()) fail(ErrorCode::no_legal_deal, "sampled spot range is blocked by the public cards");
            if(!ranges[i].empty()) weighted.push_back(i);
            else if(!problem.seats[i].folded) uniform.push_back(i);
            if(!problem.seats[i].folded) alive.push_back(i);
        }
        require(std::size_t(hole) * (uniform.size() + weighted.size()) + 5 <= 52, "not enough cards for the runout");
        if(variant != Variant::nlhe && weighted.size() > 2) private_tuples = enumerate_private_tuples();
    }

    Deal Dealer::draw(Random &random, unsigned final_strategy_street, bool average_checkdown) const {
        Deal dealt;
        Mask used = blocked;
        if(!private_tuples.empty()) {
            used |= draw_tuple(dealt, random, private_tuples);
        } else if(variant != Variant::nlhe && weighted.size() > 2) {
            unsigned work = 0;
            used |= draw_group(dealt, random, 0, weighted.size(), work);
        } else {
            bool legal = false;
            for(unsigned attempt = 0; attempt < 2048 && !legal; ++attempt) {
                used = blocked;
                legal = true;
                for(const auto seat: weighted) {
                    const auto &range = ranges[seat];
                    const auto &hand = range[weighted_index(range, random)];
                    if(used & hand.used) {
                        legal = false;
                        break;
                    }
                    dealt.hands[seat] = hand;
                    used |= hand.used;
                }
            }
            if(!legal) {
                // Distinguish an empty support from a small but very unlikely
                // legal support without depending on which random seed was used.
                const auto tuples = enumerate_private_tuples();
                if(tuples.empty()) fail(ErrorCode::budget_exceeded, "weighted deal rejection budget exhausted");
                used = blocked | draw_tuple(dealt, random, tuples);
            }
        }

        const auto draw_card = [&] {
            unsigned name;
            do { name = random.index(52); } while(used & (Mask{1} << name));
            used |= Mask{1} << name;
            return int(name);
        };
        for(const auto seat: uniform) {
            auto &hand = dealt.hands[seat];
            for(int i = 0; i < hole; ++i) hand.cards[i] = draw_card();
            std::sort(hand.cards.begin(), hand.cards.begin() + hole);
            for(int i = 0; i < hole; ++i) {
                hand.suits |= suit_bit(hand.cards[i]);
                hand.used |= Mask{1} << hand.cards[i];
            }
        }

        const auto dealt_cards = used;
        Cards board = original_board;
        while(board.size() < 5) board.push_back(code(draw_card()));
        rank_board(dealt, board, final_strategy_street);
        // In a preflop checkdown tree every action sees the same hole cards
        // and no player acts on the runout. Integrate several legal boards
        // before updating regret for size-sensitive calls and shoves.
        if(average_checkdown) {
            for(auto &ranks: dealt.extra_showdowns) {
                used = dealt_cards;
                Mask public_suits = 0;
                for(unsigned i = 0; i < 5; ++i) public_suits |= suit_bit(draw_card());
                for(auto seat: alive) ranks[seat] = holdem_rank(public_suits | dealt.hands[seat].suits);
            }
            dealt.extra_count = dealt.extra_showdowns.size();
        }
        return dealt;
    }

    std::array<double, max_seats> Dealer::showdown_shares(const Deal &deal) const {
        const auto &ranks = deal.ranks[3];
        int best = -1;
        unsigned tied = 0;
        for(auto seat: alive) {
            if(ranks[seat] > best) {
                best = ranks[seat];
                tied = 0;
            }
            if(ranks[seat] == best) ++tied;
        }
        std::array<double, max_seats> shares{};
        for(auto seat: alive)
            if(ranks[seat] == best) shares[seat] = 1. / tied;
        return shares;
    }

    // Estimate equity only from independent pilot deals. Neither the current
    // opponents' cards nor the current runout may select a continuation policy.
    ContinuationKeys Dealer::estimate_continuation_keys(const Problem &problem, unsigned street, std::uint64_t samples, std::optional<std::uint64_t> max_work) const {
        constexpr int bucket_count = 20;
        const auto broad = alive | std::views::filter([&](unsigned seat) { return problem.seats[seat].behind > 0 && (ranges[seat].empty() || ranges[seat].size() > 32); }) | std::ranges::to<std::vector>();
        if(broad.empty()) return {};
        if(max_work && samples > *max_work) fail(ErrorCode::budget_exceeded, "sampled spot training exceeds the work budget");

        struct Tally {
            unsigned draws = 0;
            double wins = 0;
            int category = 0;
        };
        std::vector<std::array<Tally, exact_hand_keys>> tallies(n);
        Random pilot(8831);
        for(std::uint64_t i = 0; i < samples; ++i) {
            const auto deal = draw(pilot, street);
            const auto shares = showdown_shares(deal);
            for(auto seat: broad) {
                auto &tally = tallies[seat][policy_key(deal, seat, street, street)];
                tally.category = deal.ranks[street][seat] / 537824;
                ++tally.draws;
                tally.wins += shares[seat];
            }
        }

        ContinuationKeys keys(n);
        for(auto &hands: keys) std::ranges::iota(hands, 0);
        for(auto seat: broad) {
            for(int hand = 0; hand < exact_hand_keys; ++hand) {
                const auto &tally = tallies[seat][hand];
                if(tally.draws < 8) continue;
                const int bucket = std::min(bucket_count - 1, int(bucket_count * tally.wins / tally.draws));
                // Root rows report concrete hands. Keep made-hand types distinct
                // even when a full house and trips have similar showdown equity.
                const int category = seat == *problem.state.actor ? tally.category : 0;
                keys[seat][hand] = exact_hand_keys + category * bucket_count + bucket;
            }
        }
        return keys;
    }

    std::vector<WeightedDeal> Dealer::enumerate(std::size_t limit, unsigned final_street) const {
        if(!uniform.empty()) return {};
        std::size_t count = 1;
        for(auto seat: weighted) {
            if(ranges[seat].size() > limit / count) return {};
            count *= ranges[seat].size();
        }
        unsigned available = 52 - unsigned(original_board.size()) - hole * weighted.size();
        for(auto k = original_board.size(); k < 5; ++k) {
            if(available > limit / count) return {};
            count *= available--;
        }
        std::vector<WeightedDeal> worlds;
        Deal deal;
        std::vector<long double> log_weights;
        Cards board = original_board;
        auto boards = [&, dealer = this](this auto &&self, Mask used, long double log_weight) -> void {
            if(board.size() == 5) {
                dealer->rank_board(deal, board, final_street);
                worlds.push_back({deal, 0});
                log_weights.push_back(log_weight);
                return;
            }
            for(int c = 0; c < 52; ++c)
                if(!(used & (Mask{1} << c))) {
                    board.push_back(code(c));
                    self(used | (Mask{1} << c), log_weight);
                    board.pop_back();
                }
        };
        auto hands = [&, dealer = this](this auto &&self, std::size_t i, Mask used, long double log_weight) -> void {
            if(i == dealer->weighted.size()) {
                boards(used, log_weight);
                return;
            }
            const auto seat = dealer->weighted[i];
            for(const auto &hand: dealer->ranges[seat]) {
                if(hand.used & used) continue;
                deal.hands[seat] = hand;
                self(i + 1, used | hand.used, log_weight + std::log(static_cast<long double>(hand.weight)));
            }
        };
        hands(0, blocked, 0);
        if(worlds.empty()) fail(ErrorCode::no_legal_deal, "no compatible validation deals");
        const auto largest = std::ranges::max(log_weights);
        long double total = 0;
        for(auto &weight: log_weights) {
            weight = std::exp(weight - largest);
            total += weight;
        }
        for(auto [world, weight]: std::views::zip(worlds, log_weights)) world.weight = double(weight / total);
        return worlds;
    }

    void Dealer::rank_board(Deal &dealt, const Cards &board, unsigned final_strategy_street) const {
        const auto start = std::max(1, street(original_board.size()));
        // The flop is unordered. Turn and river are separate observations.
        if(final_strategy_street > 0) {
            std::array<int, 3> flop{card(board[0]), card(board[1]), card(board[2])};
            std::sort(flop.begin(), flop.end());
            dealt.board_history[1] = 0;
            for(int c: flop) dealt.board_history[1] = dealt.board_history[1] * 53 + c + 1;
            for(unsigned stage = 2; stage <= final_strategy_street; ++stage) dealt.board_history[stage] = dealt.board_history[stage - 1] * 53 + card(board[stage + 1]) + 1;
        }
        for(unsigned stage = unsigned(start); stage <= 3; ++stage) {
            if(stage > final_strategy_street && stage != 3) continue;
            const Cards prefix(board.begin(), board.begin() + stage + 2);
            const auto board_mask = suit_bits(prefix);
            for(const auto seat: alive) {
                const auto &hand = dealt.hands[seat];
                dealt.ranks[stage][seat] = variant == Variant::nlhe ? holdem_rank(board_mask | hand.suits) : rank(variant, prefix, card_names(hand));
            }
        }
    }

    std::size_t Dealer::weighted_index(const std::vector<Holding> &range, Random &random) {
        const auto pick = random.next() * range.back().cumulative;
        return std::ranges::upper_bound(range, pick, {}, &Holding::cumulative) - range.begin();
    }

    // Small ranges can be conditioned exactly once, including legal tuples of
    // tiny prior mass. Accumulate in log space until all legal tuples are known.
    std::vector<Dealer::PrivateTuple> Dealer::enumerate_private_tuples() const {
        std::vector<PrivateTuple> tuples;
        constexpr std::size_t max_tuples = 32768;
        std::size_t count = 1;
        for(auto seat: weighted) {
            if(ranges[seat].size() > max_tuples / count) return {};
            count *= ranges[seat].size();
        }
        std::array<std::size_t, max_seats> hands{};
        long double largest = -std::numeric_limits<long double>::infinity();
        auto visit = [&, dealer = this](this auto &&self, std::size_t i, Mask used, long double log_weight) -> void {
            if(i == dealer->weighted.size()) {
                tuples.push_back({hands, log_weight});
                largest = std::max(largest, log_weight);
                return;
            }
            auto seat = dealer->weighted[i];
            for(std::size_t h = 0; h < dealer->ranges[seat].size(); ++h) {
                const auto &hand = dealer->ranges[seat][h];
                if(hand.used & used) continue;
                hands[seat] = h;
                self(i + 1, used | hand.used, log_weight + std::log(static_cast<long double>(hand.weight)));
            }
        };
        visit(0, blocked, 0);
        if(tuples.empty()) fail(ErrorCode::no_legal_deal, "no jointly compatible hand ranges");
        long double total = 0;
        for(auto &tuple: tuples) {
            total += std::exp(tuple.cumulative - largest);
            tuple.cumulative = total;
        }
        return tuples;
    }

    Mask Dealer::draw_tuple(Deal &dealt, Random &random, const std::vector<PrivateTuple> &tuples) const {
        const auto pick = random.next() * tuples.back().cumulative;
        const auto it = std::ranges::upper_bound(tuples, pick, {}, &PrivateTuple::cumulative);
        Mask used = 0;
        for(auto seat: weighted) {
            dealt.hands[seat] = ranges[seat][it->hands[seat]];
            used |= dealt.hands[seat].used;
        }
        return used;
    }

    // Each half is an independent draw from its own conditioned product prior.
    // Rejecting BOTH halves on a collision conditions on precisely the remaining
    // cross-half blockers. Each returned deal is independent of earlier deals.
    Mask Dealer::draw_group(Deal &dealt, Random &random, std::size_t begin, std::size_t end, unsigned &work) const {
        if(end - begin == 1) {
            if(++work > 4'000'000) fail(ErrorCode::budget_exceeded, "weighted Omaha deal rejection budget exhausted");
            const auto seat = weighted[begin];
            const auto &range = ranges[seat];
            dealt.hands[seat] = range[weighted_index(range, random)];
            return dealt.hands[seat].used;
        }
        const auto mid = begin + (end - begin) / 2;
        for(;;) {
            const auto left = draw_group(dealt, random, begin, mid, work);
            const auto right = draw_group(dealt, random, mid, end, work);
            if(!(left & right)) return left | right;
        }
    }

}

namespace riverbench::solver::impl {

    void SolveWork::report(unsigned start, unsigned end, double completed, double total) {
        const auto percent = std::min(99u, start + unsigned((end - start) * completed / total));
        if(percent > last_percent) {
            last_percent = percent;
            progress(percent);
        }
    }

    Showdown::Showdown(const Problem &problem, const SolveOptions &options, SolveWork &meter)
        : deck(problem.runout_deck.empty() ? (Mask{1} << 52) - 1 : mask(problem.runout_deck)), root_board(mask(problem.state.board)), p(problem), o(options), meter(meter), n(problem.seats.size()) {}

    void Showdown::prepare_deals() {
        find_fixed_checkdown();
        if(meter.progress) {
            deal_candidates[n] = 1;
            for(size_t seat = n; seat > 0; --seat) { deal_candidates[seat - 1] = deal_candidates[seat] * std::max(size_t(1), p.seats[seat - 1].range.size()); }
        }
        PrivateDeal w;
        enumerate(0, w, root_board);
        if(worlds.empty()) fail(ErrorCode::no_legal_deal, "no compatible hole cards and runout");
        long double largest = worlds.front().log_weight, total = 0;
        for(auto &x: worlds) largest = std::max(largest, x.log_weight);
        for(auto &x: worlds) total += std::exp(x.log_weight - largest);
        for(auto &x: worlds) x.prior = double(std::exp(x.log_weight - largest) / total);
    }

    std::optional<int> Showdown::terminal(const Table &table) {
        if(table.s.actor) return {};
        const bool contested = live(table) > 1;
        if(contested && table.s.board.size() < 5 && fixed_checkdown.empty() && !integrated_checkdown()) return {};
        auto &board = terminal_tables.emplace_back(table).s.board;
        if(contested) board.insert(board.end(), fixed_checkdown.begin(), fixed_checkdown.end());
        return int(terminal_tables.size() - 1);
    }

    void Showdown::prepare_checkdown() {
        if(o.checkdown_exact) prepare_exact_showdown_values();
        else if(o.checkdown_samples) prepare_showdown_values();
    }

    void Showdown::report_checked_deals(double count) {
        checked_deals += count;
        meter.report(SolveWork::model_ready, SolveWork::deals_ready, checked_deals, deal_candidates[0]);
    }

    void Showdown::enumerate(size_t seat, PrivateDeal &w, Mask board) {
        meter.tick();
        if(seat == n) {
            const int remaining = std::popcount(deck & ~(w.holes | board));
            if(remaining >= int(5 - p.state.board.size())) {
                SolveWork::limit(worlds.size() + 1, o.budget.max_joint_hands, "joint hands");
                worlds.push_back(w);
            }
            if(meter.progress) report_checked_deals(1);
            return;
        }
        auto &range = p.seats[seat].range;
        if(range.empty()) {
            w.hands[seat] = -1;
            enumerate(seat + 1, w, board);
            return;
        }
        for(size_t k = 0; k < range.size(); ++k) {
            Mask bits = mask(range[k].cards);
            if(bits & (w.holes | board)) {
                // One blocker rules out every continuation of this partial deal.
                if(meter.progress) report_checked_deals(deal_candidates[seat + 1]);
                continue;
            }
            auto saved = w.log_weight;
            w.hands[seat] = int(k);
            w.holes |= bits;
            w.log_weight += std::log(static_cast<long double>(range[k].weight));
            enumerate(seat + 1, w, board);
            w.holes ^= bits;
            w.log_weight = saved;
        }
    }

    bool Showdown::can_collapse_checkdown() const {
        if(!o.initial_street_only) return false;
        if(!o.checkdown_exact && o.mode == Mode::full_tree && !p.locks.empty()) return false;
        auto locked_steps = p.locks | std::views::transform(&NodeLock::history) | std::views::join;
        if(std::ranges::any_of(locked_steps, [](const auto &step) { return std::holds_alternative<DealCards>(step); })) return false;
        auto future = p.sizing | std::views::drop(street(p.state.board.size()) + 1);
        return std::ranges::none_of(future, [](const StreetSizing &s) { return s.max_raises && (!s.bets.empty() || (s.oop_bets && !s.oop_bets->empty()) || (s.ip_bets && !s.ip_bets->empty())); });
    }

    void Showdown::find_fixed_checkdown() {
        if(!can_collapse_checkdown() || p.runout_deck.empty() || integrated_checkdown()) return;
        Cards runout;
        for(const auto &c: p.runout_deck)
            if(!(root_board & (Mask{1} << card(c)))) runout.push_back(c);
        // Every compatible private deal leaves this entire runout available.
        // With no future wagers there are no decisions to report past this street.
        if(runout.size() == 5 - p.state.board.size()) fixed_checkdown = std::move(runout);
    }

    int Showdown::hand_rank(int seat, int hand, const Cards &b) {
        std::string key = std::to_string(seat) + ":" + std::to_string(hand) + ":" + hand_key(b);
        auto v = rank_cache.emplace(key, 0);
        if(v.second) v.first->second = rank(p.variant, b, p.seats[seat].range[hand].cards);
        return v.first->second;
    }

    std::array<double, 10> Showdown::payoff(int table_id, int wi) {
        if(!showdown_values.empty()) {
            const auto &cached = showdown_values[table_id];
            if(cached.by_world.empty()) return cached.uncontested;
            std::array<double, 10> value{};
            std::copy_n(cached.by_world.begin() + size_t(wi) * n, n, value.begin());
            return value;
        }
        auto it = payoff_cache.emplace(std::make_pair(table_id, wi), std::array<double, 10>{});
        if(it.second) {
            auto &t = terminal_tables[table_id];
            Ranks r(n);
            if(live(t) > 1)
                for(size_t s = 0; s < n; ++s)
                    if(!t.seats[s].folded) r[s] = hand_rank(int(s), worlds[wi].hands[s], t.s.board);
            auto v = settle(p, t, r);
            std::copy(v.begin(), v.end(), it.first->second.begin());
        }
        return it.first->second;
    }

    // Name suits by the ranks visible in each part of this private deal.
    // Suits with identical signatures are interchangeable at showdown.

    std::array<int, 4> Showdown::canonical_suits(const PrivateDeal &world) const {
        std::array<std::array<unsigned, 12>, 4> signature{};
        auto record = [&](Mask cards, size_t field) {
            for(int id = 0; id < 52; ++id)
                if(cards & (Mask{1} << id)) signature[id % 4][field] |= 1u << (id / 4);
        };
        record(deck, 0);
        record(root_board, 1);
        for(size_t seat = 0; seat < n; ++seat)
            if(world.hands[seat] != -1) record(mask(p.seats[seat].range[world.hands[seat]].cards), 2 + seat);
        std::array<int, 4> order{0, 1, 2, 3};
        std::sort(order.begin(), order.end(), [&](int a, int b) { return signature[a] < signature[b]; });
        return order;
    }

    std::vector<Showdown::BoardRanks> Showdown::sample_boards(const PrivateDeal &world, const std::vector<std::array<int, 52>> &shuffled_decks) {
        const Mask eligible = deck & ~(root_board | world.holes);
        const int missing = 5 - int(p.state.board.size());
        const auto available = std::popcount(eligible);
        std::size_t board_count = 1;
        for(int k = 0; k < missing; ++k) board_count = board_count * (available - k) / (k + 1);
        std::vector<BoardRanks> ranks;
        auto board = p.state.board;
        board.reserve(5);
        auto record = [&](auto &&extra) {
            meter.tick();
            board.resize(p.state.board.size());
            std::ranges::copy(extra, std::back_inserter(board));
            BoardRanks values{};
            for(size_t seat = 0; seat < n; ++seat)
                if(!p.seats[seat].folded) values[seat] = hand_rank(int(seat), world.hands[seat], board);
            ranks.push_back(values);
        };
        if(board_count <= o.checkdown_samples) {
            for_each_runout(eligible, missing, [&](const Cards &extra, Mask) { record(extra); });
        } else {
            // For any compatible hole-card deal, the first legal cards of a
            // uniform deck permutation give a uniform draw without replacement.
            const auto suits = canonical_suits(world);
            auto physical = [&](int canonical) { return (canonical / 4) * 4 + suits[canonical % 4]; };
            auto legal = [eligible](int id) { return eligible & (Mask{1} << id); };
            for(const auto &order: shuffled_decks) record(order | std::views::transform(physical) | std::views::filter(legal) | std::views::take(missing) | std::views::transform(code));
        }
        return ranks;
    }

    // Encode the rank order of the live seats in four bits per seat, keeping ties.
    static Mask showdown_order(std::span<size_t> seats, const std::array<int, 10> &ranks) {
        std::ranges::sort(seats, {}, [&](size_t seat) { return ranks[seat]; });
        Mask key = 0, ordinal = 0;
        for(size_t i = 0; i < seats.size(); ++i) {
            if(i && ranks[seats[i]] != ranks[seats[i - 1]]) ++ordinal;
            key |= ordinal << (4 * seats[i]);
        }
        return key;
    }

    Showdown::RankOrders Showdown::rank_orders(const std::vector<BoardRanks> &boards, Mask live_seats) const {
        std::array<size_t, 10> seats{};
        size_t active = 0;
        for(size_t s = 0; s < n; ++s)
            if(live_seats & (Mask{1} << s)) seats[active++] = s;
        std::vector<Mask> keys;
        keys.reserve(boards.size());
        for(const auto &ranks: boards) { keys.push_back(showdown_order(std::span(seats).first(active), ranks)); }
        std::sort(keys.begin(), keys.end());
        return keys | std::views::chunk_by(std::equal_to{}) | std::views::transform([](auto group) { return std::pair{group.front(), group.size()}; }) | std::ranges::to<RankOrders>();
    }

    void Showdown::prepare_river_payoffs(size_t passes, size_t nodes) {
        // Private hands affect showdown ranks, never the legal river betting
        // tree. Keep one payout per terminal/world and pay uncontested pots once.
        const size_t contested = std::count_if(terminal_tables.begin(), terminal_tables.end(), [](const Table &t) { return live(t) > 1; });
        // Use the existing lazy cache if the dense table exceeds 32 MiB,
        // or if the work budget does not cover even one round and its report.
        constexpr size_t max_bytes = 32u << 20;
        if(terminal_tables.size() > max_bytes / sizeof(ShowdownValues)) return;
        size_t room = max_bytes - terminal_tables.size() * sizeof(ShowdownValues);
        if(contested > room / sizeof(size_t)) return;
        room -= contested * sizeof(size_t);
        if(contested > room / sizeof(double) / n / worlds.size()) return;
        if(o.budget.max_work) {
            const auto remaining = *o.budget.max_work - meter.count;
            if(remaining / passes / worlds.size() < nodes) return;
        }
        showdown_values.resize(terminal_tables.size());
        cold_river_showdowns.reserve(contested);
        for(size_t id = 0; id < terminal_tables.size(); ++id) {
            auto &values = showdown_values[id];
            if(live(terminal_tables[id]) == 1) {
                const auto ev = settle(p, terminal_tables[id], Ranks(n));
                std::copy(ev.begin(), ev.end(), values.uncontested.begin());
            } else {
                values.by_world.resize(worlds.size() * n);
                cold_river_showdowns.push_back(id);
            }
        }
    }

    void Showdown::populate_river_world(size_t w) {
        if(cold_river_showdowns.empty()) return;
        // The first traversal visits and charges each terminal once. Settle
        // this world's contested terminals together to reuse the hand ranks.
        Ranks ranks(n);
        for(size_t s = 0; s < n; ++s)
            if(!p.seats[s].folded) ranks[s] = hand_rank(int(s), worlds[w].hands[s], p.state.board);
        for(size_t id: cold_river_showdowns) {
            const auto ev = settle(p, terminal_tables[id], ranks);
            std::copy(ev.begin(), ev.end(), showdown_values[id].by_world.begin() + w * n);
        }
    }

    void Showdown::prepare_exact_showdown_values() {
        showdown_values.resize(terminal_tables.size());
        std::vector<size_t> contested;
        for(size_t id = 0; id < terminal_tables.size(); ++id) {
            const auto &table = terminal_tables[id];
            if(live(table) == 1) {
                const auto ev = settle(p, table, Ranks(n));
                std::copy(ev.begin(), ev.end(), showdown_values[id].uncontested.begin());
            } else contested.push_back(id);
        }
        if(contested.empty()) return;
        if(contested.size() > 25'000'000 / n / worlds.size()) fail(ErrorCode::budget_exceeded, "exact checkdown payoff memory budget exceeded");
        const int missing = 5 - int(p.state.board.size());
        std::uint64_t total_boards = 0;
        for(const auto &world: worlds) {
            const auto available = std::popcount(deck & ~(world.holes | root_board));
            std::uint64_t combinations = 1;
            for(int k = 1; k <= missing; ++k) combinations = combinations * (available + 1 - k) / k;
            total_boards += combinations;
        }
        if(o.budget.max_work && total_boards > *o.budget.max_work - meter.count) fail(ErrorCode::budget_exceeded, "work budget cannot enumerate all exact checkdown runouts");
        for(size_t id: contested) showdown_values[id].by_world.resize(n * worlds.size());
        std::vector<size_t> active;
        for(size_t seat = 0; seat < n; ++seat)
            if(!p.seats[seat].folded) active.push_back(seat);
        std::uint64_t finished = 0;
        for(size_t w = 0; w < worlds.size(); ++w) {
            const auto &world = worlds[w];
            Cards board = p.state.board;
            board.resize(5);
            std::uint64_t draws = 0;
            // Only order and ties determine all pot winners. Cap the count
            // table independently of runout count, and drain it when full.
            std::unordered_map<Mask, unsigned> histogram;
            auto drain = [&] {
                Ranks order(n);
                for(const auto &[key, count]: histogram) {
                    for(size_t s: active) order[s] = int((key >> (4 * s)) & 15);
                    for(size_t id: contested) {
                        meter.tick();
                        const auto payoff = settle(p, terminal_tables[id], order, true);
                        auto dest = showdown_values[id].by_world.begin() + w * n;
                        for(size_t s = 0; s < n; ++s) dest[s] += count * payoff[s];
                    }
                }
                histogram.clear();
            };
            std::array<Mask, 10> hands{};
            for(size_t s: active) hands[s] = suit_bits(p.seats[s].range[world.hands[s]].cards);
            std::vector<int> available;
            const Mask eligible = deck & ~(root_board | world.holes);
            for(int c = 0; c < 52; ++c)
                if(eligible & (Mask{1} << c)) available.push_back(c);
            auto record = [&](Mask board_suits) {
                meter.tick();
                BoardRanks values{};
                for(size_t s: active) { values[s] = p.variant == Variant::nlhe ? holdem_rank(hands[s] | board_suits) : rank(p.variant, board, p.seats[s].range[world.hands[s]].cards); }
                ++histogram[showdown_order(active, values)];
                if(histogram.size() == 4096) drain();
                ++draws;
                if(meter.progress && (draws % 4096 == 0)) meter.report(SolveWork::tree_ready, SolveWork::payoffs_ready, finished + draws, total_boards);
            };
            auto visit = [&, variant = p.variant](this auto &&self, size_t start, size_t left, Mask board_suits) -> void {
                if(!left) {
                    record(board_suits);
                    return;
                }
                for(size_t i = start; i + left <= available.size(); ++i) {
                    const int c = available[i];
                    if(variant != Variant::nlhe) board[5 - left] = code(c);
                    self(i + 1, left - 1, board_suits | suit_bit(c));
                }
            };
            visit(0, size_t(missing), suit_bits(p.state.board));
            drain();
            for(size_t id: contested) {
                auto dest = showdown_values[id].by_world.begin() + w * n;
                for(size_t s = 0; s < n; ++s) dest[s] /= double(draws);
            }
            finished += draws;
            if(meter.progress) meter.report(SolveWork::tree_ready, SolveWork::payoffs_ready, finished, total_boards);
        }
    }

    void Showdown::prepare_showdown_values() {
        sampled_spot::Random random(0x52495645);
        std::vector<std::array<int, 52>> shuffled_decks(o.checkdown_samples);
        for(auto &order: shuffled_decks) {
            std::ranges::iota(order, 0);
            // Reuse the permutations across worlds for consistent chance samples.
            for(size_t i = 0; i + 1 < order.size(); ++i) std::swap(order[i], order[i + random.index(unsigned(order.size() - i))]);
        }
        std::vector<std::vector<BoardRanks>> boards;
        boards.reserve(worlds.size());
        for(const auto &world: worlds) {
            boards.push_back(sample_boards(world, shuffled_decks));
            // Compact preflop reporting uses the same blocker-aware boards as the payoffs.
            // Enumerating all five-card completions here would defeat the sampling budget.
            if(o.mode == Mode::compact && p.state.board.empty()) {
                size_t first = 0;
                while(p.seats[first].folded) ++first;
                size_t second = first + 1;
                while(p.seats[second].folded) ++second;
                double wins = 0;
                for(const auto &ranks: boards.back()) wins += ranks[first] == ranks[second] ? .5 : double(ranks[first] > ranks[second]);
                const auto share = wins / boards.back().size();
                equity_cache[{int(boards.size() - 1), root_board, int(first)}] = share;
                equity_cache[{int(boards.size() - 1), root_board, int(second)}] = 1 - share;
            }
            if(meter.progress) meter.report(SolveWork::tree_ready, SolveWork::samples_ready, boards.size(), worlds.size());
        }
        // Reuse winning/tied order counts for every terminal with the same
        // surviving seats. Chip and prize settlement still use the exact pot rules.
        std::map<Mask, std::vector<RankOrders>> by_live_seats;
        showdown_values.resize(terminal_tables.size());
        size_t payoff_cells = 0;
        for(size_t id = 0; id < terminal_tables.size(); ++id) {
            const auto &table = terminal_tables[id];
            auto &values = showdown_values[id];
            if(live(table) == 1) {
                const auto ev = settle(p, table, Ranks(n));
                std::copy(ev.begin(), ev.end(), values.uncontested.begin());
                if(meter.progress) meter.report(SolveWork::samples_ready, SolveWork::payoffs_ready, id + 1, terminal_tables.size());
                continue;
            }
            payoff_cells += n * worlds.size();
            SolveWork::limit(payoff_cells, 25'000'000, "showdown memory");
            Mask live_seats = 0;
            for(size_t s = 0; s < n; ++s)
                if(!table.seats[s].folded) live_seats |= Mask{1} << s;
            auto [entry, inserted] = by_live_seats.try_emplace(live_seats);
            if(inserted) {
                entry->second.reserve(worlds.size());
                for(const auto &draws: boards) entry->second.push_back(rank_orders(draws, live_seats));
            }
            values.by_world.resize(n * worlds.size());
            std::unordered_map<Mask, Vec> outcomes;
            for(size_t w = 0; w < worlds.size(); ++w) {
                meter.tick();
                auto dest = values.by_world.begin() + w * n;
                for(const auto &[order, count]: entry->second[w]) {
                    auto [outcome, new_order] = outcomes.try_emplace(order);
                    if(new_order) {
                        Ranks ranks(n);
                        for(size_t s = 0; s < n; ++s) ranks[s] = int((order >> (4 * s)) & 15);
                        outcome->second = settle(p, table, ranks, true);
                    }
                    for(size_t s = 0; s < n; ++s) dest[s] += outcome->second[s] * double(count);
                }
                for(size_t s = 0; s < n; ++s) dest[s] /= double(boards[w].size());
                if(meter.progress) {
                    const double settled = double(id) + double(w + 1) / worlds.size();
                    meter.report(SolveWork::samples_ready, SolveWork::payoffs_ready, settled, terminal_tables.size());
                }
            }
        }
    }

    double Showdown::equity(int wi, Mask board, int seat) {
        auto v = equity_cache.emplace(std::make_tuple(wi, board, seat), 0.);
        if(!v.second) return v.first->second;
        size_t other = 0;
        while(other == size_t(seat) || p.seats[other].folded) ++other;
        if(p.variant == Variant::nlhe && p.state.board.size() >= 3) {
            Mask shown = 0;
            unsigned visible = 0;
            for(int c = 0; c < 52; ++c)
                if(board & (Mask{1} << c)) {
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
                meter.tick();
            };
            if(visible == 5) record(0);
            else
                for(int a = 0; a < 52; ++a)
                    if(eligible & (Mask{1} << a)) {
                        if(visible == 4) record(suit_bit(a));
                        else
                            for(int b = a + 1; b < 52; ++b)
                                if(eligible & (Mask{1} << b)) record(suit_bit(a) | suit_bit(b));
                    }
            return v.first->second = wins / draws;
        }
        Cards shown;
        for(int c = 0; c < 52; ++c)
            if(board & (Mask{1} << c)) shown.push_back(code(c));
        double total = 0, weight = 0;
        for_each_runout(deck & ~(board | worlds[wi].holes), 5 - int(shown.size()), [&](const Cards &extra, Mask) {
            meter.tick();
            auto b = shown;
            b.insert(b.end(), extra.begin(), extra.end());
            int a = hand_rank(seat, worlds[wi].hands[seat], b), z = hand_rank(int(other), worlds[wi].hands[other], b);
            total += a == z ? .5 : double(a > z);
            ++weight;
        });
        return v.first->second = total / weight;
    }

    std::uint64_t Showdown::final_equity_work_bound() const {
        if(o.mode != Mode::compact || (p.state.board.empty() && o.checkdown_samples)) return 0;
        const int missing = 5 - int(p.state.board.size());
        const auto available = std::popcount(deck & ~root_board);
        std::uint64_t completions = 1;
        for(int i = 0; i < missing; ++i) completions = completions * (available - i) / (i + 1);
        // Each complete board can contribute to equity at each subset of its new cards, for both live seats.
        const auto prefixes = o.initial_street_only ? 1u : 1u << missing;
        return std::uint64_t{2} * worlds.size() * completions * prefixes;
    }

}
