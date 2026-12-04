#include "dealer.hpp"

namespace riverbench::solver::impl::study {

int omaha_class(const Hole& hand, int count) {
    std::array<int, 13> faces{};
    std::array<int, 4> suits{};
    for (int i = 0; i < count; ++i) {
        ++faces[hand[i] / 4];
        ++suits[hand[i] % 4];
    }
    const auto pairs = std::count_if(suits.begin(), suits.end(), [](int n) { return n >= 2; });
    int high = -1, fourth = -13, distinct = 0;
    for (int r = 12; r >= 0; --r) if (faces[r]) {
        if (high < 0) high = r;
        if (++distinct == 4) { fourth = r; break; }
    }
    bool suited_ace = false;
    for (int i = 0; i < count; ++i) if (hand[i] / 4 == 12 && suits[hand[i] % 4] >= 2) suited_ace = true;
    const int group = faces[12] >= 2 ? 0 : faces[11] >= 2 ? 1 :
        high - fourth <= 5 ? (high >= 9 ? 2 : 3) : suited_ace ? 4 : 5;
    return group * 3 + std::min(2, int(pairs));
}

// Combinatorial number system, using the sorted card indices. Even a
// five-card hand followed by two postflop categories fits in a signed int.
int Dealer::omaha_combo(Hole cards, int count) {
    std::sort(cards.begin(), cards.begin() + count);
    int key = 0;
    for (int i = 0; i < count; ++i) {
        int choose = 1;
        for (int j = 1; j <= i + 1; ++j) choose = choose * (cards[i] + 1 - j) / j;
        key += choose;
    }
    return key;
}

std::size_t Dealer::policy_key_bound(unsigned seat, unsigned start, unsigned current) const {
    std::size_t keys = variant == Variant::nlhe ? (start ? 1326 : 169) :
        exact_omaha_seat == seat ? (hole == 4 ? 270725 : 2598960) : (start ? 18 * 9 : 18);
    if (!ranges[seat].empty()) keys = std::min(keys, ranges[seat].size());
    for (unsigned stage = start + 1; stage <= current; ++stage) keys *= 9;
    return keys;
}

Dealer::Dealer(const Problem& problem)
    : variant(problem.variant), hole(hole_count(variant)), n(problem.seats.size()),
      original_board(problem.state.board), blocked(mask(original_board)) {
    if (variant != Variant::nlhe && !problem.locks.empty()) exact_omaha_seat = problem.locks.front().seat;
    for (unsigned i = 0; i < n; ++i) {
        double scale = 0;
        for (const auto& entry : problem.seats[i].range)
            if (!(mask(entry.cards) & blocked)) scale = std::max(scale, entry.weight);
        for (const auto& entry : problem.seats[i].range) {
            Holding holding;
            holding.used = mask(entry.cards);
            if (holding.used & blocked) continue;
            holding.suits = suit_bits(entry.cards);
            for (int j = 0; j < hole; ++j) holding.cards[j] = card(entry.cards[j]);
            std::sort(holding.cards.begin(), holding.cards.begin() + hole);
            auto& range = ranges[i];
            holding.weight = entry.weight;
            const auto cumulative = range.empty() ? 0.L : range.back().cumulative;
            holding.cumulative = cumulative + static_cast<long double>(entry.weight) / scale;
            range.push_back(holding);
        }
        if (!problem.seats[i].range.empty() && ranges[i].empty())
            fail(ErrorCode::no_legal_deal, "sampled Study range is blocked by the public cards");
        if (!ranges[i].empty()) weighted.push_back(i);
        else if (!problem.seats[i].folded) uniform.push_back(i);
        if (!problem.seats[i].folded) alive.push_back(i);
    }
    require(std::size_t(hole) * (uniform.size() + weighted.size()) + 5 <= 52, "not enough cards for Study runout");
    if (variant != Variant::nlhe && weighted.size() > 2) private_tuples = enumerate_private_tuples();
}

Deal Dealer::draw(Random& random, unsigned final_strategy_street, bool average_checkdown) const {
    Deal dealt;
    Mask used = blocked;
    if (!private_tuples.empty()) {
        used |= draw_tuple(dealt, random, private_tuples);
    } else if (variant != Variant::nlhe && weighted.size() > 2) {
        unsigned work = 0;
        used |= draw_group(dealt, random, 0, weighted.size(), work);
    } else {
        bool legal = false;
        for (unsigned attempt = 0; attempt < 2048 && !legal; ++attempt) {
            used = blocked;
            legal = true;
            for (const auto seat : weighted) {
                const auto& range = ranges[seat];
                const auto& hand = range[weighted_index(range, random)];
                if (used & hand.used) { legal = false; break; }
                dealt.hands[seat] = hand;
                used |= hand.used;
            }
        }
        if (!legal) {
            // Distinguish an empty support from a small but very unlikely
            // legal support without depending on which random seed was used.
            const auto tuples = enumerate_private_tuples();
            if (tuples.empty()) fail(ErrorCode::budget_exceeded, "weighted Study deal rejection budget exhausted");
            used = blocked | draw_tuple(dealt, random, tuples);
        }
    }

    const auto draw_card = [&] {
        unsigned name;
        do { name = random.index(52); } while (used & (Mask{1} << name));
        used |= Mask{1} << name;
        return int(name);
    };
    for (const auto seat : uniform) {
        auto& hand = dealt.hands[seat];
        for (int i = 0; i < hole; ++i) hand.cards[i] = draw_card();
        std::sort(hand.cards.begin(), hand.cards.begin() + hole);
        for (int i = 0; i < hole; ++i) {
            hand.suits |= suit_bit(hand.cards[i]);
            hand.used |= Mask{1} << hand.cards[i];
        }
    }

    const auto dealt_cards = used;
    Cards board = original_board;
    while (board.size() < 5) board.push_back(code(draw_card()));
    rank_board(dealt, board, final_strategy_street);
    // In a preflop checkdown tree every action sees the same hole cards
    // and no player acts on the runout. Integrate several legal boards
    // before updating regret for size-sensitive calls and shoves.
    if (average_checkdown) {
        for (auto& ranks : dealt.extra_showdowns) {
            used = dealt_cards;
            Mask public_suits = 0;
            for (unsigned i = 0; i < 5; ++i) public_suits |= suit_bit(draw_card());
            for (auto seat : alive) ranks[seat] = holdem_rank(public_suits | dealt.hands[seat].suits);
        }
        dealt.extra_count = dealt.extra_showdowns.size();
    }
    return dealt;
}

std::array<double, max_seats> Dealer::showdown_shares(const Deal& deal) const {
    const auto& ranks = deal.ranks[3];
    int best = -1;
    unsigned tied = 0;
    for (auto seat : alive) {
        if (ranks[seat] > best) { best = ranks[seat]; tied = 0; }
        if (ranks[seat] == best) ++tied;
    }
    std::array<double, max_seats> shares{};
    for (auto seat : alive) if (ranks[seat] == best) shares[seat] = 1. / tied;
    return shares;
}

// Estimate equity only from independent pilot deals. Neither the current
// opponents' cards nor the current runout may select a continuation policy.
ContinuationKeys Dealer::estimate_continuation_keys(const Problem& problem, unsigned street,
        std::uint64_t samples, std::optional<std::uint64_t> max_work) const {
    constexpr int bucket_count = 20;
    std::vector<unsigned> broad;
    for (auto seat : alive) {
        if (problem.seats[seat].behind > 0 && (ranges[seat].empty() || ranges[seat].size() > 32))
            broad.push_back(seat);
    }
    if (broad.empty()) return {};
    if (max_work && samples > *max_work)
        fail(ErrorCode::budget_exceeded, "sampled Study training exceeds the work budget");

    struct Tally { unsigned draws = 0; double wins = 0; int category = 0; };
    std::vector<std::array<Tally, exact_hand_keys>> tallies(n);
    Random pilot(8831);
    for (std::uint64_t i = 0; i < samples; ++i) {
        const auto deal = draw(pilot, street);
        const auto shares = showdown_shares(deal);
        for (auto seat : broad) {
            auto& tally = tallies[seat][policy_key(deal, seat, street, street)];
            tally.category = deal.ranks[street][seat] / 537824;
            ++tally.draws;
            tally.wins += shares[seat];
        }
    }

    ContinuationKeys keys(n);
    for (auto& hands : keys) std::iota(hands.begin(), hands.end(), 0);
    for (auto seat : broad) {
        for (int hand = 0; hand < exact_hand_keys; ++hand) {
            const auto& tally = tallies[seat][hand];
            if (tally.draws < 8) continue;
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
    if (!uniform.empty()) return {};
    std::size_t count = 1;
    for (auto seat : weighted) {
        if (ranges[seat].size() > limit / count) return {};
        count *= ranges[seat].size();
    }
    unsigned available = 52 - unsigned(original_board.size()) - hole * weighted.size();
    for (auto k = original_board.size(); k < 5; ++k) {
        if (available > limit / count) return {};
        count *= available--;
    }
    std::vector<WeightedDeal> worlds;
    Deal deal;
    std::vector<long double> log_weights;
    Cards board = original_board;
    auto boards = [&](auto&& self, Mask used, long double log_weight) -> void {
        if (board.size() == 5) {
            rank_board(deal, board, final_street);
            worlds.push_back({deal, 0});
            log_weights.push_back(log_weight);
            return;
        }
        for (int c = 0; c < 52; ++c) if (!(used & (Mask{1} << c))) {
            board.push_back(code(c));
            self(self, used | (Mask{1} << c), log_weight);
            board.pop_back();
        }
    };
    auto hands = [&](auto&& self, std::size_t i, Mask used, long double log_weight) -> void {
        if (i == weighted.size()) { boards(boards, used, log_weight); return; }
        const auto seat = weighted[i];
        for (const auto& hand : ranges[seat]) {
            if (hand.used & used) continue;
            deal.hands[seat] = hand;
            self(self, i + 1, used | hand.used, log_weight + std::log(static_cast<long double>(hand.weight)));
        }
    };
    hands(hands, 0, blocked, 0);
    if (worlds.empty()) fail(ErrorCode::no_legal_deal, "no compatible validation deals");
    const auto largest = *std::max_element(log_weights.begin(), log_weights.end());
    long double total = 0;
    for (auto& weight : log_weights) {
        weight = std::exp(weight - largest);
        total += weight;
    }
    for (std::size_t i = 0; i < worlds.size(); ++i) worlds[i].weight = double(log_weights[i] / total);
    return worlds;
}

void Dealer::rank_board(Deal& dealt, const Cards& board, unsigned final_strategy_street) const {
    const auto start = std::max(1, street(original_board.size()));
    // The flop is unordered. Turn and river are separate observations.
    if (final_strategy_street > 0) {
        std::array<int, 3> flop{card(board[0]), card(board[1]), card(board[2])};
        std::sort(flop.begin(), flop.end());
        dealt.board_history[1] = 0;
        for (int c : flop) dealt.board_history[1] = dealt.board_history[1] * 53 + c + 1;
        for (unsigned stage = 2; stage <= final_strategy_street; ++stage)
            dealt.board_history[stage] = dealt.board_history[stage - 1] * 53 + card(board[stage + 1]) + 1;
    }
    for (unsigned stage = unsigned(start); stage <= 3; ++stage) {
        if (stage > final_strategy_street && stage != 3) continue;
        const Cards prefix(board.begin(), board.begin() + stage + 2);
        const auto board_mask = suit_bits(prefix);
        for (const auto seat : alive) {
            const auto& hand = dealt.hands[seat];
            dealt.ranks[stage][seat] = variant == Variant::nlhe
                ? holdem_rank(board_mask | hand.suits)
                : rank(variant, prefix, card_names(hand));
        }
    }
}

std::size_t Dealer::weighted_index(const std::vector<Holding>& range, Random& random) {
    const auto pick = random.next() * range.back().cumulative;
    return std::upper_bound(range.begin(), range.end(), pick,
        [](long double weight, const Holding& entry) { return weight < entry.cumulative; }) - range.begin();
}

// Small ranges can be conditioned exactly once, including legal tuples of
// tiny prior mass. Accumulate in log space until all legal tuples are known.
std::vector<Dealer::PrivateTuple> Dealer::enumerate_private_tuples() const {
    std::vector<PrivateTuple> tuples;
    constexpr std::size_t max_tuples = 32768;
    std::size_t count = 1;
    for (auto seat : weighted) {
        if (ranges[seat].size() > max_tuples / count) return {};
        count *= ranges[seat].size();
    }
    std::array<std::size_t, max_seats> hands{};
    long double largest = -std::numeric_limits<long double>::infinity();
    auto visit = [&](auto&& self, std::size_t i, Mask used, long double log_weight) -> void {
        if (i == weighted.size()) {
            tuples.push_back({hands, log_weight});
            largest = std::max(largest, log_weight);
            return;
        }
        auto seat = weighted[i];
        for (std::size_t h = 0; h < ranges[seat].size(); ++h) {
            const auto& hand = ranges[seat][h];
            if (hand.used & used) continue;
            hands[seat] = h;
            self(self, i + 1, used | hand.used, log_weight + std::log(static_cast<long double>(hand.weight)));
        }
    };
    visit(visit, 0, blocked, 0);
    if (tuples.empty()) fail(ErrorCode::no_legal_deal, "no jointly compatible Study ranges");
    long double total = 0;
    for (auto& tuple : tuples) {
        total += std::exp(tuple.cumulative - largest);
        tuple.cumulative = total;
    }
    return tuples;
}

Mask Dealer::draw_tuple(Deal& dealt, Random& random, const std::vector<PrivateTuple>& tuples) const {
    const auto pick = random.next() * tuples.back().cumulative;
    const auto it = std::upper_bound(tuples.begin(), tuples.end(), pick,
        [](long double value, const PrivateTuple& tuple) { return value < tuple.cumulative; });
    Mask used = 0;
    for (auto seat : weighted) {
        dealt.hands[seat] = ranges[seat][it->hands[seat]];
        used |= dealt.hands[seat].used;
    }
    return used;
}

// Each half is an independent draw from its own conditioned product prior.
// Rejecting BOTH halves on a collision conditions on precisely the remaining
// cross-half blockers. Each returned deal is independent of earlier deals.
Mask Dealer::draw_group(Deal& dealt, Random& random, std::size_t begin, std::size_t end, unsigned& work) const {
    if (end - begin == 1) {
        if (++work > 4'000'000) fail(ErrorCode::budget_exceeded, "weighted Omaha deal rejection budget exhausted");
        const auto seat = weighted[begin];
        const auto& range = ranges[seat];
        dealt.hands[seat] = range[weighted_index(range, random)];
        return dealt.hands[seat].used;
    }
    const auto mid = begin + (end - begin) / 2;
    for (;;) {
        const auto left = draw_group(dealt, random, begin, mid, work);
        const auto right = draw_group(dealt, random, mid, end, work);
        if (!(left & right)) return left | right;
    }
}

}
