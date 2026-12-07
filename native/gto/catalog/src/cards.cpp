#include <gto/poker.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <limits>
#include <stdexcept>
#include <string_view>

namespace gto::poker {
    namespace {

        constexpr std::string_view ranks = "23456789TJQKA";
        constexpr std::string_view suits = "cdhs";

        std::uint32_t score(unsigned category, const std::vector<unsigned> &ranks) {
            std::uint32_t result = category;
            for(std::size_t i = 0; i < 5; ++i) result = result * 15 + (i < ranks.size() ? ranks[i] : 0);
            return result;
        }

        std::uint32_t rank_five(const std::array<Card, 5> &cards) {
            std::array<unsigned, 15> counts{};
            bool flush = true;
            for(const auto card: cards) {
                ++counts[card / 4 + 2];
                flush = flush && card % 4 == cards[0] % 4;
            }
            unsigned straight = 0;
            unsigned consecutive = 0;
            for(unsigned rank = 2; rank <= 14; ++rank) {
                consecutive = counts[rank] == 0 ? 0 : consecutive + 1;
                if(consecutive >= 5) straight = rank;
            }
            if(straight == 0 && counts[14] && counts[2] && counts[3] && counts[4] && counts[5]) straight = 5;

            unsigned four = 0;
            unsigned three = 0;
            std::vector<unsigned> pairs;
            std::vector<unsigned> singles;
            for(unsigned rank = 14; rank >= 2; --rank) {
                switch(counts[rank]) {
                case 4: four = rank; break;
                case 3: three = rank; break;
                case 2: pairs.push_back(rank); break;
                case 1: singles.push_back(rank); break;
                }
            }
            if(flush && straight) return score(8, {straight});
            if(four) return score(7, {four, singles[0]});
            if(three && !pairs.empty()) return score(6, {three, pairs[0]});
            if(flush) return score(5, singles);
            if(straight) return score(4, {straight});
            if(three) return score(3, {three, singles[0], singles[1]});
            if(pairs.size() == 2) return score(2, {pairs[0], pairs[1], singles[0]});
            if(pairs.size() == 1) return score(1, {pairs[0], singles[0], singles[1], singles[2]});
            return score(0, singles);
        }

    } // namespace

    Card parse_card(std::string_view text) {
        if(text.size() != 2) throw std::invalid_argument("a card must have two characters");
        const auto rank = ranks.find(text[0]);
        const auto suit = suits.find(text[1]);
        if(rank == ranks.npos || suit == suits.npos) throw std::invalid_argument("unknown card");
        return static_cast<Card>(rank * 4 + suit);
    }

    std::uint32_t rank_hand(Variant variant, const std::vector<Card> &hand, const std::vector<Card> &board) {
        if((variant != Variant::nlhe && variant != Variant::plo4 && variant != Variant::plo5) || hand.size() != (variant == Variant::nlhe ? 2u : variant == Variant::plo4 ? 4u : 5u) || board.size() != 5) {
            throw std::invalid_argument("incorrect private cards or incomplete board");
        }
        std::uint64_t seen = 0;
        for(const auto *cards: {&hand, &board}) {
            for(const auto card: *cards) {
                if(card >= 52 || ((seen >> card) & 1)) throw std::invalid_argument("duplicate or invalid card");
                seen |= std::uint64_t{1} << card;
            }
        }

        std::uint32_t best = 0;
        if(variant == Variant::nlhe) {
            std::array<Card, 7> cards{};
            std::copy(board.begin(), board.end(), cards.begin());
            std::copy(hand.begin(), hand.end(), cards.begin() + 5);
            for(std::size_t a = 0; a < 3; ++a) {
                for(std::size_t b = a + 1; b < 4; ++b) {
                    for(std::size_t c = b + 1; c < 5; ++c) {
                        for(std::size_t d = c + 1; d < 6; ++d) {
                            for(std::size_t e = d + 1; e < 7; ++e) { best = std::max(best, rank_five({cards[a], cards[b], cards[c], cards[d], cards[e]})); }
                        }
                    }
                }
            }
        } else {
            for(std::size_t a = 0; a + 1 < hand.size(); ++a) {
                for(std::size_t b = a + 1; b < hand.size(); ++b) {
                    for(std::size_t c = 0; c < 3; ++c) {
                        for(std::size_t d = c + 1; d < 4; ++d) {
                            for(std::size_t e = d + 1; e < 5; ++e) { best = std::max(best, rank_five({hand[a], hand[b], board[c], board[d], board[e]})); }
                        }
                    }
                }
            }
        }
        return best;
    }

    std::vector<double> icm_equities(const std::vector<Chips> &stacks, const std::vector<double> &prizes) {
        if(stacks.empty() || prizes.size() > stacks.size()) { throw std::invalid_argument("ICM needs stacks and no more prizes than players"); }
        if(stacks.size() > 16) throw std::length_error("ICM supports up to 16 live stacks");
        for(const auto stack: stacks) {
            if(stack <= 0) throw std::invalid_argument("ICM stacks must be positive");
        }
        for(const auto prize: prizes) {
            if(!std::isfinite(prize) || prize < 0) throw std::invalid_argument("invalid ICM prize");
        }
        const auto states = std::size_t{1} << stacks.size();
        std::vector<long double> reach(states);
        std::vector<long double> totals(stacks.size());
        reach[0] = 1;
        for(std::size_t mask = 0; mask < states; ++mask) {
            if(reach[mask] == 0) continue;
            std::size_t place = 0;
            long double remaining = 0;
            for(std::size_t p = 0; p < stacks.size(); ++p) {
                if((mask >> p) & 1) ++place;
                else remaining += stacks[p];
            }
            if(place >= prizes.size()) continue;
            for(std::size_t p = 0; p < stacks.size(); ++p) {
                const auto bit = std::size_t{1} << p;
                if(mask & bit) continue;
                const auto probability = reach[mask] * (stacks[p] / remaining);
                totals[p] += probability * prizes[place];
                reach[mask | bit] += probability;
            }
        }
        std::vector<double> equities;
        equities.reserve(stacks.size());
        for(const auto total: totals) {
            if(!std::isfinite(total) || total > std::numeric_limits<double>::max()) { throw std::overflow_error("ICM equity exceeds the representable utility range"); }
            equities.push_back(static_cast<double>(total));
        }
        return equities;
    }

} // namespace gto::poker
