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

Dealer::Dealer(const Problem& problem)
    : variant(problem.variant), hole(hole_count(variant)), n(problem.seats.size()),
      original_board(problem.state.board), blocked(mask(original_board)) {
    for (unsigned i = 0; i < n; ++i) {
        for (const auto& entry : problem.seats[i].range) {
            Holding holding;
            holding.used = mask(entry.cards);
            if (holding.used & blocked) continue;
            holding.suits = suit_bits(entry.cards);
            for (int j = 0; j < hole; ++j) holding.cards[j] = card(entry.cards[j]);
            std::sort(holding.cards.begin(), holding.cards.begin() + hole);
            auto& range = ranges[i];
            const double cumulative = range.empty() ? 0 : range.back().cumulative;
            holding.cumulative = cumulative + entry.weight;
            range.push_back(holding);
        }
        if (!problem.seats[i].range.empty() && ranges[i].empty())
            fail(ErrorCode::no_legal_deal, "sampled Study range is blocked by the public cards");
        if (!ranges[i].empty()) weighted.push_back(i);
        else if (!problem.seats[i].folded) uniform.push_back(i);
        if (!problem.seats[i].folded) alive.push_back(i);
    }
}

Deal Dealer::draw(Random& random, unsigned final_strategy_street, bool average_checkdown) const {
    Deal dealt;
    Mask used = blocked;
    if (variant != Variant::nlhe && weighted.size() > 2) {
        // Conditional sweeps avoid the extremely low acceptance rate of a
        // six-seat independent Omaha draw. Each seed owns its own chain.
        if (random.warm) {
            for (const auto seat : weighted) used |= ranges[seat][random.holding[seat]].used;
        } else {
            bool ready = false;
            for (unsigned attempt = 0; attempt < 128 && !ready; ++attempt) {
                used = blocked;
                ready = true;
                for (const auto seat : weighted) {
                    const auto index = compatible_index(ranges[seat], used, random);
                    if (!index) { ready = false; break; }
                    random.holding[seat] = *index;
                    used |= ranges[seat][*index].used;
                }
            }
            if (!ready) fail(ErrorCode::no_legal_deal, "could not initialise compatible Study ranges");
        }
        const unsigned sweeps = random.warm ? 1 : 12;
        for (unsigned i = 0; i < sweeps; ++i) {
            for (const auto seat : weighted) {
                const auto& range = ranges[seat];
                used &= ~range[random.holding[seat]].used;
                random.holding[seat] = *compatible_index(range, used, random);
                used |= range[random.holding[seat]].used;
            }
        }
        random.warm = true;
        for (const auto seat : weighted) dealt.hands[seat] = ranges[seat][random.holding[seat]];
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
        if (!legal) fail(ErrorCode::no_legal_deal, "could not sample compatible Study ranges");
    }

    const auto draw_card = [&] {
        unsigned name;
        do { name = random.index(52); } while (used & (Mask{1} << name));
        used |= Mask{1} << name;
        return int(name);
    };
    require(std::size_t(hole) * (uniform.size() + weighted.size()) + 5 <= 52, "not enough cards for Study runout");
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

    struct Tally { unsigned draws = 0; double wins = 0; };
    std::vector<std::array<Tally, exact_hand_keys>> tallies(n);
    Random pilot(8831);
    for (std::uint64_t i = 0; i < samples; ++i) {
        const auto deal = draw(pilot, street);
        const auto shares = showdown_shares(deal);
        for (auto seat : broad) {
            auto& tally = tallies[seat][policy_key(deal, seat, street, street)];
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
            keys[seat][hand] = exact_hand_keys + bucket;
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
    Cards board = original_board;
    auto boards = [&](auto&& self, Mask used, double weight) -> void {
        if (board.size() == 5) {
            rank_board(deal, board, final_street);
            worlds.push_back({deal, weight});
            return;
        }
        for (int c = 0; c < 52; ++c) if (!(used & (Mask{1} << c))) {
            board.push_back(code(c));
            self(self, used | (Mask{1} << c), weight);
            board.pop_back();
        }
    };
    auto hands = [&](auto&& self, std::size_t i, Mask used, double weight) -> void {
        if (i == weighted.size()) { boards(boards, used, weight); return; }
        const auto seat = weighted[i];
        double previous = 0;
        for (const auto& hand : ranges[seat]) {
            const double mass = (hand.cumulative - previous) / ranges[seat].back().cumulative;
            previous = hand.cumulative;
            if (mass <= 0 || (hand.used & used)) continue;
            deal.hands[seat] = hand;
            self(self, i + 1, used | hand.used, weight * mass);
        }
    };
    hands(hands, 0, blocked, 1.);
    double total = 0;
    for (const auto& w : worlds) total += w.weight;
    require(total > 0 && std::isfinite(total), "no compatible validation deals");
    for (auto& w : worlds) w.weight /= total;
    return worlds;
}

void Dealer::rank_board(Deal& dealt, const Cards& board, unsigned final_strategy_street) const {
    const auto start = std::max(1, street(original_board.size()));
    for (unsigned stage = unsigned(start); stage <= 3; ++stage) {
        if (stage + 2 > original_board.size())
            dealt.board_history[stage] = dealt.board_history[stage - 1] * 53 + card(board[stage + 1]) + 1;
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
        [](double weight, const Holding& entry) { return weight < entry.cumulative; }) - range.begin();
}

std::optional<std::size_t> Dealer::compatible_index(const std::vector<Holding>& range, Mask used, Random& random) {
    for (unsigned attempt = 0; attempt < 32; ++attempt) {
        const auto i = weighted_index(range, random);
        if (!(range[i].used & used)) return i;
    }
    double mass = 0;
    for (std::size_t i = 0; i < range.size(); ++i) if (!(range[i].used & used))
        mass += range[i].cumulative - (i ? range[i-1].cumulative : 0);
    if (!(mass > 0)) return {};
    double draw = random.next() * mass;
    std::optional<std::size_t> last;
    for (std::size_t i = 0; i < range.size(); ++i) if (!(range[i].used & used)) {
        last = i;
        if ((draw -= range[i].cumulative - (i ? range[i-1].cumulative : 0)) < 0) return i;
    }
    return last;
}

}
