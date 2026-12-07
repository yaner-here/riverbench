#include <gto/sampled.hpp>

#include <algorithm>
#include <array>
#include <charconv>
#include <cmath>
#include <numeric>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace gto::poker {
    namespace {

        Card remap_suit(Card card, const std::array<unsigned, 4> &perm) { return (card & ~3u) | perm[card & 3u]; }

        unsigned card_rank(Card card) { return card / 4u + 2u; } // 2..14
        unsigned card_suit(Card card) { return card & 3u; }      // 0..3

        std::uint32_t quick_five_score(const std::array<Card, 5> &cards) {
            std::array<unsigned, 15> counts{};
            bool flush = true;
            const unsigned s0 = card_suit(cards[0]);
            for(const auto c: cards) {
                ++counts[card_rank(c)];
                flush = flush && (card_suit(c) == s0);
            }
            unsigned straight = 0;
            unsigned run = 0;
            for(unsigned r = 2; r <= 14; ++r) {
                run = counts[r] ? run + 1 : 0;
                if(run >= 5) straight = r;
            }
            if(!straight && counts[14] && counts[2] && counts[3] && counts[4] && counts[5]) straight = 5;

            unsigned four = 0;
            unsigned three = 0;
            std::array<unsigned, 2> pairs{0, 0};
            std::size_t pair_cnt = 0;
            std::array<unsigned, 5> singles{};
            std::size_t single_cnt = 0;
            for(unsigned r = 14; r >= 2; --r) {
                if(counts[r] == 4) four = r;
                else if(counts[r] == 3) three = r;
                else if(counts[r] == 2) pairs[pair_cnt++] = r;
                else if(counts[r] == 1) singles[single_cnt++] = r;
            }
            auto pack = [](unsigned cat, unsigned a = 0, unsigned b = 0, unsigned c = 0, unsigned d = 0, unsigned e = 0) { return (((((cat * 15u + a) * 15u + b) * 15u + c) * 15u + d) * 15u + e); };
            if(flush && straight) return pack(8, straight);
            if(four) return pack(7, four, singles[0]);
            if(three && pair_cnt > 0) return pack(6, three, pairs[0]);
            if(flush) return pack(5, singles[0], singles[1], singles[2], singles[3], singles[4]);
            if(straight) return pack(4, straight);
            if(three) return pack(3, three, singles[0], singles[1]);
            if(pair_cnt == 2) return pack(2, pairs[0], pairs[1], singles[0]);
            if(pair_cnt == 1) return pack(1, pairs[0], singles[0], singles[1], singles[2]);
            return pack(0, singles[0], singles[1], singles[2], singles[3], singles[4]);
        }

        double normalize_five_score(std::uint32_t raw) {
            constexpr std::uint32_t denom = 15u * 15u * 15u * 15u * 15u;
            const unsigned cat = raw / denom;
            const double sub = static_cast<double>(raw % denom) / static_cast<double>(denom);
            // Non-linear category bands reflecting postflop showdown equity percentiles.
            static constexpr std::array<double, 10> bounds{0.0, 0.28, 0.58, 0.74, 0.84, 0.90, 0.95, 0.985, 0.997, 1.0};
            const double lo = bounds[std::min<unsigned>(cat, 8)];
            const double hi = bounds[std::min<unsigned>(cat + 1, 9)];
            return std::clamp(lo + (hi - lo) * sub, 0.0, 0.999999);
        }

        double preflop_strength_nlhe(const std::vector<Card> &hand) {
            const unsigned r0 = card_rank(hand[0]);
            const unsigned r1 = card_rank(hand[1]);
            const unsigned hi = std::max(r0, r1);
            const unsigned lo = std::min(r0, r1);
            const bool suited = card_suit(hand[0]) == card_suit(hand[1]);
            if(hi == lo) { return std::clamp(0.54 + (static_cast<double>(hi - 2) / 12.0) * 0.45, 0.0, 0.999); }
            const unsigned gap = hi - lo;
            double s = (static_cast<double>(hi - 2) * 0.034) + (static_cast<double>(lo - 2) * 0.022);
            if(suited) s += 0.085;
            if(gap == 1) s += 0.048;
            else if(gap == 2) s += 0.030;
            else if(gap == 3) s += 0.014;
            else if(gap >= 6) s -= 0.04;
            if(hi == 14 && lo <= 5 && suited) s += 0.045;
            return std::clamp(s, 0.01, 0.95);
        }

        double preflop_strength_omaha(const std::vector<Card> &hand) {
            std::array<unsigned, 15> rank_counts{};
            std::array<unsigned, 4> suit_counts{};
            std::array<unsigned, 4> suit_best_rank{};
            std::vector<unsigned> ranks;
            ranks.reserve(hand.size());
            for(const auto c: hand) {
                const auto r = card_rank(c);
                const auto s = card_suit(c);
                ++rank_counts[r];
                ++suit_counts[s];
                suit_best_rank[s] = std::max(suit_best_rank[s], r);
                ranks.push_back(r);
            }
            std::sort(ranks.begin(), ranks.end(), std::greater<unsigned>());

            double score = 0.0;
            // Top 4 card ranks weighted.
            const std::size_t top_k = std::min<std::size_t>(4, ranks.size());
            for(std::size_t i = 0; i < top_k; ++i) { score += (static_cast<double>(ranks[i] - 2) / 12.0) * (i < 2 ? 0.14 : 0.08); }
            // Pair / double-pair structure (avoiding trips/quads in hand which self-block sets).
            unsigned best_pair = 0;
            unsigned second_pair = 0;
            bool has_trips_or_quads = false;
            for(unsigned r = 14; r >= 2; --r) {
                if(rank_counts[r] >= 3) has_trips_or_quads = true;
                if(rank_counts[r] == 2) {
                    if(!best_pair) best_pair = r;
                    else if(!second_pair) second_pair = r;
                }
            }
            if(best_pair) score += 0.08 + (static_cast<double>(best_pair - 2) / 12.0) * 0.18;
            if(second_pair) score += 0.05 + (static_cast<double>(second_pair - 2) / 12.0) * 0.06;
            if(has_trips_or_quads) score -= 0.14;

            // Suit structure: double-suited > single-suited > rainbow > 3/4-same-suit penalty.
            unsigned two_plus_suits = 0;
            double nut_suit_bonus = 0.0;
            for(std::size_t s = 0; s < 4; ++s) {
                if(suit_counts[s] >= 2) {
                    ++two_plus_suits;
                    nut_suit_bonus += 0.03 + (static_cast<double>(suit_best_rank[s] - 2) / 12.0) * 0.055;
                    if(suit_counts[s] >= 3) score -= 0.045 * static_cast<double>(suit_counts[s] - 2);
                }
            }
            score += nut_suit_bonus;
            if(two_plus_suits >= 2) score += 0.07;

            // Rundown / wrap connectivity across top 4 distinct ranks.
            std::vector<unsigned> unique_ranks = ranks;
            unique_ranks.erase(std::unique(unique_ranks.begin(), unique_ranks.end()), unique_ranks.end());
            if(unique_ranks.size() >= 4) {
                unsigned best_span = 99;
                for(std::size_t i = 0; i + 3 < unique_ranks.size(); ++i) { best_span = std::min(best_span, unique_ranks[i] - unique_ranks[i + 3]); }
                if(best_span == 3) score += 0.14;       // Contiguous 4-card rundown (e.g. JT98)
                else if(best_span == 4) score += 0.095; // Single-gap rundown
                else if(best_span == 5) score += 0.05;  // Double-gap rundown
            }
            return std::clamp(score, 0.01, 0.995);
        }

        double postflop_strength(Variant variant, const std::vector<Card> &hand, const std::vector<Card> &board) {
            if(board.size() == 5) { return normalize_five_score(rank_hand(variant, hand, board)); }
            // Flop (3) or Turn (4): compute best 5-card made score + flush/straight draw potential.
            std::uint32_t best_made = 0;
            if(variant == Variant::nlhe) {
                std::vector<Card> seven = board;
                seven.insert(seven.end(), hand.begin(), hand.end());
                const auto n = seven.size();
                for(std::size_t a = 0; a + 4 < n; ++a)
                    for(std::size_t b = a + 1; b + 3 < n; ++b)
                        for(std::size_t c = b + 1; c + 2 < n; ++c)
                            for(std::size_t d = c + 1; d + 1 < n; ++d)
                                for(std::size_t e = d + 1; e < n; ++e) best_made = std::max(best_made, quick_five_score({seven[a], seven[b], seven[c], seven[d], seven[e]}));
            } else {
                for(std::size_t a = 0; a + 1 < hand.size(); ++a) {
                    for(std::size_t b = a + 1; b < hand.size(); ++b) {
                        for(std::size_t c = 0; c + 2 < board.size(); ++c) {
                            for(std::size_t d = c + 1; d + 1 < board.size(); ++d) {
                                for(std::size_t e = d + 1; e < board.size(); ++e) { best_made = std::max(best_made, quick_five_score({hand[a], hand[b], board[c], board[d], board[e]})); }
                            }
                        }
                    }
                }
            }
            double made = normalize_five_score(best_made);

            // Draw potential (flush draw + straight/wrap outs).
            double draw = 0.0;
            std::array<unsigned, 4> board_suits{};
            std::array<unsigned, 4> hand_suits{};
            std::array<unsigned, 4> hand_suit_top{};
            for(const auto c: board) ++board_suits[card_suit(c)];
            for(const auto c: hand) {
                const auto s = card_suit(c);
                ++hand_suits[s];
                hand_suit_top[s] = std::max(hand_suit_top[s], card_rank(c));
            }
            for(std::size_t s = 0; s < 4; ++s) {
                const bool fd = (variant == Variant::nlhe) ? (hand_suits[s] >= 1 && hand_suits[s] + board_suits[s] == 4) : (hand_suits[s] >= 2 && board_suits[s] == 2);
                if(fd) { draw = std::max(draw, 0.55 + 0.35 * (static_cast<double>(hand_suit_top[s] - 2) / 12.0)); }
            }

            // Count distinct next-card ranks (2..14) that complete a straight (strictly 2 from hand + 3 from board in PLO).
            unsigned straight_rank_outs = 0;
            if(best_made < 4u * 15u * 15u * 15u * 15u * 15u) {
                std::uint32_t board_rank_mask = 0;
                for(const auto c: board) board_rank_mask |= (1u << card_rank(c));
                if(board_rank_mask & (1u << 14)) board_rank_mask |= (1u << 1);
                std::vector<std::uint32_t> pair_masks;
                if(variant == Variant::nlhe) {
                    std::uint32_t hm = 0;
                    for(const auto c: hand) hm |= (1u << card_rank(c));
                    if(hm & (1u << 14)) hm |= (1u << 1);
                    pair_masks.push_back(hm | board_rank_mask);
                } else {
                    for(std::size_t a = 0; a + 1 < hand.size(); ++a) {
                        for(std::size_t b = a + 1; b < hand.size(); ++b) {
                            std::uint32_t hm = (1u << card_rank(hand[a])) | (1u << card_rank(hand[b]));
                            if(hm & (1u << 14)) hm |= (1u << 1);
                            // Need 2 board ranks + 1 new rank -> check 3-card board subsets if turn, or 2-card subsets + new rank!
                            for(std::size_t c = 0; c + 1 < board.size(); ++c) {
                                for(std::size_t d = c + 1; d < board.size(); ++d) {
                                    std::uint32_t bm = (1u << card_rank(board[c])) | (1u << card_rank(board[d]));
                                    if(bm & (1u << 14)) bm |= (1u << 1);
                                    // Require distinct ranks in the 2 hole cards and 2 board cards if forming a straight:
                                    pair_masks.push_back(hm | bm);
                                }
                            }
                        }
                    }
                }
                for(unsigned r = 2; r <= 14; ++r) {
                    const std::uint32_t bit = (1u << r) | (r == 14 ? (1u << 1) : 0u);
                    bool makes_straight = false;
                    for(const auto m: pair_masks) {
                        if(m & (1u << r)) continue;
                        const auto combined = m | bit;
                        for(unsigned low = 1; low <= 10; ++low) {
                            if(((combined >> low) & 0x1Fu) == 0x1Fu) {
                                makes_straight = true;
                                break;
                            }
                        }
                        if(makes_straight) break;
                    }
                    if(makes_straight) ++straight_rank_outs;
                }
            }
            if(straight_rank_outs >= 4) draw = std::max(draw, 0.78);      // Wrap (13-20 card outs)
            else if(straight_rank_outs >= 2) draw = std::max(draw, 0.52); // OESD / double gutshot
            else if(straight_rank_outs == 1) draw = std::max(draw, 0.25); // Gutshot

            const double weight_draw = board.size() == 3 ? 0.24 : 0.16;
            return std::clamp((1.0 - weight_draw) * made + weight_draw * draw, 0.0, 0.999999);
        }

        std::array<unsigned, 4> best_suit_permutation(const std::vector<Card> &private_hand, const std::vector<Card> &initial_board, const std::vector<Card> &full_board) {
            std::array<unsigned, 4> perm{0, 1, 2, 3};
            std::array<unsigned, 4> best_perm = perm;
            std::vector<Card> best_tuple;
            std::vector<Card> candidate;
            candidate.reserve(private_hand.size() + full_board.size());

            const auto build_tuple = [&](const std::array<unsigned, 4> &p, std::vector<Card> &out) {
                out.clear();
                if(initial_board.empty()) {
                    const auto h_start = out.size();
                    for(const auto c: private_hand) out.push_back(remap_suit(c, p));
                    std::sort(out.begin() + static_cast<std::ptrdiff_t>(h_start), out.end());
                    if(full_board.size() >= 3) {
                        std::array<Card, 3> flop{remap_suit(full_board[0], p), remap_suit(full_board[1], p), remap_suit(full_board[2], p)};
                        std::sort(flop.begin(), flop.end());
                        out.insert(out.end(), flop.begin(), flop.end());
                    }
                    for(std::size_t i = 3; i < full_board.size(); ++i) out.push_back(remap_suit(full_board[i], p));
                } else {
                    std::array<Card, 3> flop{remap_suit(initial_board[0], p), remap_suit(initial_board[1], p), remap_suit(initial_board[2], p)};
                    std::sort(flop.begin(), flop.end());
                    out.insert(out.end(), flop.begin(), flop.end());
                    for(std::size_t i = 3; i < initial_board.size(); ++i) out.push_back(remap_suit(initial_board[i], p));
                    const auto h_start = out.size();
                    for(const auto c: private_hand) out.push_back(remap_suit(c, p));
                    std::sort(out.begin() + static_cast<std::ptrdiff_t>(h_start), out.end());
                    for(std::size_t i = initial_board.size(); i < full_board.size(); ++i) out.push_back(remap_suit(full_board[i], p));
                }
            };

            bool first = true;
            do {
                build_tuple(perm, candidate);
                if(first || candidate < best_tuple) {
                    best_tuple = candidate;
                    best_perm = perm;
                    first = false;
                }
            } while(std::next_permutation(perm.begin(), perm.end()));
            return best_perm;
        }

        std::vector<std::string_view> split_char(std::string_view s, char delim) {
            std::vector<std::string_view> parts;
            std::size_t start = 0;
            while(start <= s.size()) {
                const auto pos = s.find(delim, start);
                if(pos == std::string_view::npos) {
                    parts.push_back(s.substr(start));
                    break;
                }
                parts.push_back(s.substr(start, pos - start));
                start = pos + 1;
            }
            return parts;
        }

        Card parse_uint_card(std::string_view token) {
            unsigned val = 0;
            const auto parsed = std::from_chars(token.data(), token.data() + token.size(), val);
            if(parsed.ec != std::errc{} || parsed.ptr != token.data() + token.size() || val >= 52) { throw std::invalid_argument("invalid card code in history"); }
            return val;
        }

        std::string remap_public_history(std::string_view raw_history, std::size_t init_board_size, const std::array<unsigned, 4> &perm) {
            if(raw_history.empty()) return {};
            const auto segments = split_char(raw_history, '/');
            // segments[0] is "" because raw_history starts with '/'.
            std::string out;
            out.reserve(raw_history.size() + 8);
            std::size_t idx = 1;
            if(init_board_size >= 3 && segments.size() > init_board_size) {
                std::array<Card, 3> flop{
                    remap_suit(parse_uint_card(segments[1]), perm),
                    remap_suit(parse_uint_card(segments[2]), perm),
                    remap_suit(parse_uint_card(segments[3]), perm),
                };
                std::sort(flop.begin(), flop.end());
                for(const auto c: flop) out += '/' + std::to_string(c);
                for(std::size_t i = 4; i <= init_board_size; ++i) { out += '/' + std::to_string(remap_suit(parse_uint_card(segments[i]), perm)); }
                idx = init_board_size + 1;
            }
            for(; idx < segments.size(); ++idx) {
                const auto seg = segments[idx];
                if(seg.rfind("board,", 0) == 0) {
                    const auto card_tokens = split_char(seg.substr(6), ',');
                    std::vector<Card> mapped;
                    mapped.reserve(card_tokens.size());
                    for(const auto ct: card_tokens) mapped.push_back(remap_suit(parse_uint_card(ct), perm));
                    if(mapped.size() == 3) std::sort(mapped.begin(), mapped.end());
                    out += "/board";
                    for(const auto c: mapped) out += ',' + std::to_string(c);
                } else {
                    out += '/';
                    out.append(seg.data(), seg.size());
                }
            }
            return out;
        }

        unsigned flop_texture_code(Card a, Card b, Card c) {
            std::array<unsigned, 3> r{card_rank(a), card_rank(b), card_rank(c)};
            std::sort(r.begin(), r.end(), std::greater<unsigned>());
            const unsigned s0 = card_suit(a), s1 = card_suit(b), s2 = card_suit(c);
            const unsigned suits = (s0 == s1 && s1 == s2) ? 0u : (s0 == s1 || s1 == s2 || s0 == s2) ? 1u : 2u;
            const unsigned pairs = (r[0] == r[2]) ? 2u : (r[0] == r[1] || r[1] == r[2]) ? 1u : 0u;
            const unsigned span = r[0] - r[2];
            const bool wheel = (r[0] == 14 && r[1] <= 5);
            const unsigned conn = (pairs == 2) ? 0u : (span <= 4 || wheel) ? 2u : (span <= 6) ? 1u : 0u;
            const unsigned hi_tier = r[0] == 14 ? 3u : r[0] >= 12 ? 2u : r[0] >= 9 ? 1u : 0u;
            return ((suits * 3u + pairs) * 3u + conn) * 4u + hi_tier;
        }

        unsigned card_transition_code(const std::vector<Card> &prev_board, Card next_card) {
            const unsigned nr = card_rank(next_card);
            const unsigned ns = card_suit(next_card);
            unsigned same_suit = 0;
            bool paired = false;
            unsigned max_prev = 0;
            unsigned nearby = 0;
            for(const auto c: prev_board) {
                const unsigned pr = card_rank(c);
                if(pr == nr) paired = true;
                if(card_suit(c) == ns) ++same_suit;
                max_prev = std::max(max_prev, pr);
                if((pr > nr ? pr - nr : nr - pr) <= 2) ++nearby;
            }
            const unsigned flush_flag = same_suit >= 2 ? 2u : same_suit == 1 ? 1u : 0u;
            const unsigned pair_flag = paired ? 1u : 0u;
            const unsigned rank_flag = nr > max_prev ? 2u : nearby >= 2 ? 1u : 0u;
            return (flush_flag * 2u + pair_flag) * 3u + rank_flag;
        }

        std::string textured_public_history(std::string_view raw_history, const std::vector<Card> &initial_board) {
            if(raw_history.empty()) return {};
            const auto segments = split_char(raw_history, '/');
            std::string out;
            out.reserve(raw_history.size());
            std::vector<Card> running_board = initial_board;
            std::size_t idx = 1;
            if(initial_board.size() >= 3 && segments.size() > initial_board.size()) {
                for(std::size_t i = 1; i <= initial_board.size(); ++i) {
                    out += '/';
                    out.append(segments[i].data(), segments[i].size());
                }
                idx = initial_board.size() + 1;
            }
            for(; idx < segments.size(); ++idx) {
                const auto seg = segments[idx];
                if(seg.rfind("board,", 0) == 0) {
                    const auto card_tokens = split_char(seg.substr(6), ',');
                    if(card_tokens.size() == 3) {
                        const Card c0 = parse_uint_card(card_tokens[0]);
                        const Card c1 = parse_uint_card(card_tokens[1]);
                        const Card c2 = parse_uint_card(card_tokens[2]);
                        out += "/board:F" + std::to_string(flop_texture_code(c0, c1, c2));
                        running_board = {c0, c1, c2};
                    } else if(card_tokens.size() == 1) {
                        const Card c = parse_uint_card(card_tokens[0]);
                        const char tag = running_board.size() == 3 ? 'T' : 'R';
                        out += std::string("/board:") + tag + std::to_string(card_transition_code(running_board, c));
                        running_board.push_back(c);
                    } else {
                        out += '/';
                        out.append(seg.data(), seg.size());
                    }
                } else {
                    out += '/';
                    out.append(seg.data(), seg.size());
                }
            }
            return out;
        }

    } // namespace

    std::string normalize_lock_hand(Variant variant, std::string_view text) {
        if(text == "*") return "*";
        const std::size_t hole = variant == Variant::nlhe ? 2u : variant == Variant::plo4 ? 4u : 5u;
        std::vector<Card> cards;
        cards.reserve(hole);
        if(!text.empty() && text.back() == ',') {
            const auto parts = split_char(text.substr(0, text.size() - 1), ',');
            if(parts.size() != hole) throw std::invalid_argument("locked hand identity has wrong card count");
            for(const auto p: parts) cards.push_back(parse_uint_card(p));
        } else {
            if(text.size() != 2 * hole) throw std::invalid_argument("locked hand text has wrong length for variant");
            for(std::size_t i = 0; i < text.size(); i += 2) cards.push_back(parse_card(text.substr(i, 2)));
        }
        std::sort(cards.begin(), cards.end());
        if(std::adjacent_find(cards.begin(), cards.end()) != cards.end()) { throw std::invalid_argument("duplicate card in locked hand"); }
        std::string id;
        for(const auto c: cards) id += std::to_string(c) + ',';
        return id;
    }

    std::string sampled_information_set_key(Variant variant, const std::vector<Card> &private_hand, const std::vector<Card> &initial_board, const std::vector<Card> &full_board, std::string_view raw_history, Abstraction abstraction, std::size_t buckets) {
        const std::size_t hole = variant == Variant::nlhe ? 2u : variant == Variant::plo4 ? 4u : 5u;
        if(private_hand.size() != hole) throw std::invalid_argument("private hand count does not match variant");
        if(abstraction == Abstraction::none) {
            auto sorted = private_hand;
            std::sort(sorted.begin(), sorted.end());
            std::string key;
            for(const auto c: sorted) key += std::to_string(c) + ',';
            key += '|';
            key.append(raw_history.data(), raw_history.size());
            return key;
        }
        if(abstraction == Abstraction::canonical) {
            const auto perm = best_suit_permutation(private_hand, initial_board, full_board);
            std::vector<Card> mapped;
            mapped.reserve(hole);
            for(const auto c: private_hand) mapped.push_back(remap_suit(c, perm));
            std::sort(mapped.begin(), mapped.end());
            std::string key = "C:";
            for(const auto c: mapped) key += std::to_string(c) + ',';
            key += '|';
            key += remap_public_history(raw_history, initial_board.size(), perm);
            return key;
        }
        const bool canonical_preflop = abstraction == Abstraction::canonical_preflop;
        if(abstraction == Abstraction::bucketed || canonical_preflop) {
            if(buckets < 2 || buckets > 4096) { throw std::invalid_argument("bucketed abstraction requires between 2 and 4096 buckets"); }
            std::size_t init_street = initial_board.empty() ? 0 : initial_board.size() - 2;
            const std::size_t cur_street = full_board.empty() ? 0 : full_board.size() - 2;
            std::string key;
            if(canonical_preflop) {
                if(variant != Variant::nlhe || !initial_board.empty()) { throw std::invalid_argument("canonical preflop abstraction requires a preflop NLHE model"); }
                // Match the lexicographic suit minimum of the canonical NLHE preflop key.
                const auto [low, high] = std::minmax(private_hand[0], private_hand[1]);
                const auto low_code = low - card_suit(low);
                const auto high_code = high - card_suit(high) + (card_suit(low) != card_suit(high));
                key = "C:" + std::to_string(low_code) + ',' + std::to_string(high_code) + ',';
                if(full_board.empty()) {
                    key += '|';
                    key += raw_history;
                    return key;
                }
                // Each later decision retains every earlier abstract observation.
                key += ';';
                init_street = 1;
            }
            key += "B:";
            for(std::size_t s = init_street; s <= cur_street; ++s) {
                double v = 0.0;
                if(s == 0) {
                    v = variant == Variant::nlhe ? preflop_strength_nlhe(private_hand) : preflop_strength_omaha(private_hand);
                } else {
                    const std::size_t len = s + 2;
                    const std::vector<Card> prefix(full_board.begin(), full_board.begin() + static_cast<std::ptrdiff_t>(len));
                    v = postflop_strength(variant, private_hand, prefix);
                }
                const auto b = std::min<std::size_t>(buckets - 1, static_cast<std::size_t>(std::clamp(v, 0.0, 0.999999) * static_cast<double>(buckets)));
                if(s > init_street) key += ',';
                key += std::to_string(b);
            }
            key += '|';
            key += textured_public_history(raw_history, initial_board);
            return key;
        }
        throw std::invalid_argument("unknown sampled abstraction mode");
    }

} // namespace gto::poker
