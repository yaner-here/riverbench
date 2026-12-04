#pragma once
#include "internal.hpp"
#include <random>

namespace riverbench::solver::impl::study {

constexpr unsigned max_seats = 10;
using Hole = std::array<int, 5>;
using RankBySeat = std::array<int, max_seats>;

class Random {
public:
    explicit Random(unsigned seed) : generator(seed) {}

    double next() { return double(generator()) / 4294967296.; }

    std::uint64_t bits() {
        const std::uint64_t high = generator();
        return (high << 32) | generator();
    }

    std::array<std::size_t, max_seats> holding{};
    bool warm = false;

    unsigned index(unsigned n) {
        const std::uint32_t threshold = (std::uint32_t{0} - n) % n;
        std::uint32_t value;
        do { value = generator(); } while (value < threshold);
        return value % n;
    }

private:
    std::mt19937 generator;
};

struct Holding {
    Hole cards{};
    Mask used = 0;
    Mask suits = 0;
    double cumulative = 0;
};

struct Deal {
    std::array<Holding, max_seats> hands{};
    std::array<RankBySeat, 4> ranks{};
    std::array<RankBySeat, 7> extra_showdowns{};
    unsigned extra_count = 0;
    std::array<unsigned, 4> board_history{};
};
constexpr int exact_hand_keys = 52 * 52;
using ContinuationKeys = std::vector<std::array<int, exact_hand_keys>>;

struct WeightedDeal {
    Deal deal;
    double weight;
};

int omaha_class(const Hole& hand, int count);

class Dealer {
public:
    explicit Dealer(const Problem& problem);

    int policy_key(const Deal& deal, unsigned seat, unsigned current, unsigned start) const {
        const auto& cards = deal.hands[seat].cards;
        // Native ranks are encoded in base 14 by category and five kickers.
        const int rank_category = deal.ranks[current][seat] / 537824;
        if (variant != Variant::nlhe)
            return omaha_class(cards, hole) + 18 * rank_category;
        const auto a = cards[0], b = cards[1];
        const int hand_class = a % 4 == b % 4 ? (b / 4) * 13 + a / 4 : (a / 4) * 13 + b / 4;
        if (current == 0) return hand_class;
        // Keep concrete suits on the known board. Future-street information
        // sets use the hand class and observed made-hand category.
        return current == start ? a * 52 + b : hand_class + 169 * rank_category;
    }

    ContinuationKeys estimate_continuation_keys(const Problem& problem, unsigned street,
        std::uint64_t samples, std::optional<std::uint64_t> max_work) const;

    std::array<double, max_seats> showdown_shares(const Deal& deal) const;

    Cards card_names(const Holding& hand) const {
        Cards result;
        for (int j = 0; j < hole; ++j) result.push_back(code(hand.cards[j]));
        return result;
    }

    Deal draw(Random& random, unsigned final_strategy_street, bool average_checkdown = false) const;

    // Enumerate only when even the unblocked Cartesian product fits the budget.
    // Each compatible private tuple has the same number of ordered runouts.
    std::vector<WeightedDeal> enumerate(std::size_t limit, unsigned final_street) const;

private:
    void rank_board(Deal& dealt, const Cards& board, unsigned final_strategy_street) const;

    static std::size_t weighted_index(const std::vector<Holding>& range, Random& random);
    static std::optional<std::size_t> compatible_index(const std::vector<Holding>& range, Mask used, Random& random);
    Variant variant;
    int hole;
    unsigned n;
    Cards original_board;
    Mask blocked;
    std::array<std::vector<Holding>, max_seats> ranges;
    std::vector<unsigned> weighted, uniform, alive;
};

}
