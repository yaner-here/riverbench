#pragma once
#include "internal.hpp"
#include <random>

namespace riverbench::solver::impl::sampled_spot {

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
    double weight = 0;
    long double cumulative = 0;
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
        const auto category = [&](unsigned stage) { return deal.ranks[stage][seat] / 537824; };
        int key;
        if (variant == Variant::nlhe) {
            const auto a = cards[0], b = cards[1];
            const int hand_class = a % 4 == b % 4 ? (b / 4) * 13 + a / 4 : (a / 4) * 13 + b / 4;
            key = start ? a * 52 + b : hand_class;
        } else if (exact_omaha_seat == seat) {
            key = omaha_combo(cards, hole);
        } else {
            key = omaha_class(cards, hole) + 18 * category(start);
        }
        // A child bucket refines its parent. Preserve the starting private
        // observation and every visible category, in street order.
        for (unsigned stage = start + 1; stage <= current; ++stage) key = key * 9 + category(stage);
        return key;
    }

    static int omaha_combo(Hole cards, int count);
    std::size_t policy_key_bound(unsigned seat, unsigned start, unsigned current) const;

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
    struct PrivateTuple {
        std::array<std::size_t, max_seats> hands;
        long double cumulative;
    };
    std::vector<PrivateTuple> private_tuples;
    std::vector<PrivateTuple> enumerate_private_tuples() const;
    Mask draw_tuple(Deal& dealt, Random& random, const std::vector<PrivateTuple>& tuples) const;
    Mask draw_group(Deal& dealt, Random& random, std::size_t begin, std::size_t end, unsigned& work) const;
    unsigned exact_omaha_seat = max_seats;
    Variant variant;
    int hole;
    unsigned n;
    Cards original_board;
    Mask blocked;
    std::array<std::vector<Holding>, max_seats> ranges;
    std::vector<unsigned> weighted, uniform, alive;
};

}
