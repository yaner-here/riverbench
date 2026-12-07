// Standalone exhaustive NLHE oracle. Uses no solver headers or ranking tables.
#include <algorithm>
#include <array>
#include <cstdint>
#include <iostream>
#include <string>
#include <vector>

using Score = std::uint32_t;

int card(const std::string &code) { return 4 * std::string("23456789TJQKA").find(code.at(0)) + std::string("cdhs").find(code.at(1)); }

int straight_high(unsigned ranks) {
    for(int high = 14; high >= 6; --high) {
        if(((ranks >> (high - 4)) & 31u) == 31u) return high;
    }
    return (ranks & 0x403cu) == 0x403cu ? 5 : 0;
}

Score encode(int category, const std::array<int, 5> &tiebreak) {
    Score result = category;
    for(int rank: tiebreak) result = result * 16 + rank;
    return result;
}

Score rank_seven(const std::array<int, 7> &cards) {
    unsigned suited[4]{}, all = 0;
    int count[15]{}, suit_count[4]{};
    for(int c: cards) {
        int rank = 2 + c / 4, suit = c % 4;
        ++count[rank];
        ++suit_count[suit];
        suited[suit] |= 1u << rank;
        all |= 1u << rank;
    }
    int flush_suit = -1;
    for(int i = 0; i < 4; ++i) {
        if(suit_count[i] >= 5) flush_suit = i;
    }
    if(flush_suit != -1) {
        int high = straight_high(suited[flush_suit]);
        if(high) return encode(8, {high});
    }
    int quads = 0, trips = 0, pair1 = 0, pair2 = 0;
    for(int r = 14; r >= 2; --r) {
        if(count[r] == 4) quads = r;
        else if(count[r] == 3 && !trips) trips = r;
        else if(count[r] >= 2 && !pair1) pair1 = r;
        else if(count[r] >= 2 && !pair2) pair2 = r;
    }
    auto kickers = [&](unsigned mask, std::array<int, 5> ranks, int filled) {
        for(int r = 14; r >= 2 && filled < 5; --r) {
            if(mask & (1u << r)) ranks[filled++] = r;
        }
        return ranks;
    };
    if(quads) return encode(7, {quads, kickers(all ^ (1u << quads), {}, 0)[0]});
    if(trips && pair1) return encode(6, {trips, pair1});
    if(flush_suit != -1) return encode(5, kickers(suited[flush_suit], {}, 0));
    int straight = straight_high(all);
    if(straight) return encode(4, {straight});
    if(trips) {
        auto k = kickers(all ^ (1u << trips), {}, 0);
        return encode(3, {trips, k[0], k[1]});
    }
    if(pair2) return encode(2, {pair1, pair2, kickers(all ^ (1u << pair1) ^ (1u << pair2), {}, 0)[0]});
    if(pair1) {
        auto k = kickers(all ^ (1u << pair1), {}, 0);
        return encode(1, {pair1, k[0], k[1], k[2]});
    }
    return encode(0, kickers(all, {}, 0));
}

// Four live players have each put in 16; the folded blind left 2 behind.
// Hero is second in odd-chip priority. Every live player can win the whole 66.
void weighted_three_bet() {
    for(std::string hero: {"AsAh", "5h5s"}) {
        for(std::string villain: {"KsKh", "QsQh"}) {
            const std::array<std::string, 6> hands{"4c4d", hero, villain, "JcJd", "6c6d", "TcTd"};
            std::array<std::array<int, 2>, 6> holes{};
            std::array<bool, 52> blocked{};
            for(int s = 0; s < 6; ++s)
                for(int i = 0; i < 2; ++i) {
                    holes[s][i] = card(hands[s].substr(2 * i, 2));
                    blocked[holes[s][i]] = true;
                }
            std::vector<int> deck;
            for(int c = 0; c < 52; ++c)
                if(!blocked[c]) deck.push_back(c);
            std::int64_t collected = 0, boards = 0;
            for(int a = 0; a < 36; ++a)
                for(int b = a + 1; b < 37; ++b)
                    for(int c = b + 1; c < 38; ++c)
                        for(int d = c + 1; d < 39; ++d)
                            for(int e = d + 1; e < 40; ++e) {
                                std::array<int, 7> seven{deck[a], deck[b], deck[c], deck[d], deck[e]};
                                std::array<Score, 4> strength{};
                                for(int s = 0; s < 4; ++s) {
                                    seven[5] = holes[s][0];
                                    seven[6] = holes[s][1];
                                    strength[s] = rank_seven(seven);
                                }
                                const Score top = *std::max_element(strength.begin(), strength.end());
                                const auto ties = std::count(strength.begin(), strength.end(), top);
                                if(strength[1] == top) {
                                    const int winners_before_hero = (strength[0] == top);
                                    collected += 66 / ties + (winners_before_hero < 66 % ties);
                                }
                                ++boards;
                            }
            std::cout << hero << " " << villain << " " << boards << " " << collected << "\n";
        }
    }
}

bool valid_card_code(const std::string &token) { return token.size() == 2 && std::string("23456789TJQKA").find(token[0]) != std::string::npos && std::string("cdhs").find(token[1]) != std::string::npos; }

// Read pairs of four-character hands and count W/T/L over the available boards.
int heads_up_runouts(const std::vector<int> &public_deck) {
    std::string first, second;
    while(std::cin >> first) {
        if(!(std::cin >> second) || first.size() != 4 || second.size() != 4) return 2;
        std::array<bool, 52> blocked{};
        std::array<int, 4> holes{};
        for(int i = 0; i < 4; ++i) {
            const auto token = (i < 2 ? first : second).substr(2 * (i % 2), 2);
            if(!valid_card_code(token)) return 2;
            holes[i] = card(token);
            if(blocked[holes[i]]) return 2;
            blocked[holes[i]] = true;
        }
        std::vector<int> deck;
        for(int c: public_deck)
            if(!blocked[c]) deck.push_back(c);
        std::int64_t wins = 0, ties = 0, losses = 0;
        const auto size = deck.size();
        for(std::size_t a = 0; a + 4 < size; ++a)
            for(std::size_t b = a + 1; b + 3 < size; ++b)
                for(std::size_t c = b + 1; c + 2 < size; ++c)
                    for(std::size_t d = c + 1; d + 1 < size; ++d)
                        for(std::size_t e = d + 1; e < size; ++e) {
                            std::array<int, 7> seven{deck[a], deck[b], deck[c], deck[d], deck[e], holes[0], holes[1]};
                            const auto hero = rank_seven(seven);
                            seven[5] = holes[2];
                            seven[6] = holes[3];
                            const auto villain = rank_seven(seven);
                            if(hero > villain) ++wins;
                            else if(hero == villain) ++ties;
                            else ++losses;
                        }
        std::cout << first << ' ' << second << ' ' << wins << ' ' << ties << ' ' << losses << '\n';
    }
    return 0;
}

int main(int argc, char **argv) {
    if(argc == 2 && std::string(argv[1]) == "--heads-up") {
        std::vector<int> deck;
        for(int c = 0; c < 52; ++c) deck.push_back(c);
        return heads_up_runouts(deck);
    }
    if(argc >= 2 && std::string(argv[1]) == "--heads-up-deck") {
        if(argc < 7) return 2;
        std::vector<int> deck;
        std::array<bool, 52> used{};
        for(int i = 2; i < argc; ++i) {
            if(!valid_card_code(argv[i])) return 2;
            const int id = card(argv[i]);
            if(used[id]) return 2;
            used[id] = true;
            deck.push_back(id);
        }
        return heads_up_runouts(deck);
    }
    if(argc == 2 && std::string(argv[1]) == "--weighted-three-bet") {
        weighted_three_bet();
        return 0;
    }
    for(std::string second: {"Ah", "Kd"}) {
        std::array<bool, 52> blocked{};
        for(std::string c: {"Ac", "As", "6h", "5d", "9c", "8c", "Jc", "Qc", "Kc", "Kh", "Ad"}) { blocked[card(c)] = true; }
        blocked[card(second)] = true;
        std::vector<int> deck;
        for(int c = 0; c < 52; ++c)
            if(!blocked[c]) deck.push_back(c);
        std::int64_t boards = 0, collected = 0;
        for(int a = 0; a < 36; ++a)
            for(int b = a + 1; b < 37; ++b)
                for(int c = b + 1; c < 38; ++c)
                    for(int d = c + 1; d < 39; ++d)
                        for(int e = d + 1; e < 40; ++e) {
                            std::array<int, 7> cards{deck[a], deck[b], deck[c], deck[d], deck[e], card("Ac"), card("As")};
                            Score sb = rank_seven(cards);
                            cards[5] = card("Kc");
                            cards[6] = card("Kh");
                            Score co = rank_seven(cards);
                            cards[5] = card("Ad");
                            cards[6] = card(second);
                            Score btn = rank_seven(cards);
                            if(btn >= sb && btn >= co) collected += 396 / (1 + (btn == sb) + (btn == co));
                            ++boards;
                        }
        std::cout << second << " " << boards << " " << collected << "\n";
    }
}
