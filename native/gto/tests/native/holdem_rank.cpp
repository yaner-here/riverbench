#include "internal.hpp"
#include <array>
#include <iostream>
#include <numeric>
#include <random>

using namespace riverbench::solver;
using namespace riverbench::solver::impl;

namespace {
    // Baseline five-card evaluator. Digits are ordered by multiplicity and then
    // rank. Straight hands store only their high card (five for a wheel).
    int five_cards(const std::array<int, 5> &cards) {
        std::array<int, 13> count{};
        bool flush = true;
        for(int c: cards) {
            ++count[c / 4];
            flush &= c % 4 == cards.front() % 4;
        }
        std::array<int, 5> digits{};
        int length = 0;
        for(int group = 4; group >= 1; --group)
            for(int face = 12; face >= 0; --face)
                if(count[face] == group) digits[length++] = face + 1;

        bool straight = length == 5 && digits.front() - digits.back() == 4;
        if(digits == std::array<int, 5>{13, 4, 3, 2, 1}) {
            straight = true;
            digits.front() = 4;
        }
        const int first = count[digits[0] - 1], second = count[digits[1] - 1];
        int category = 0;
        if(straight && flush) category = 8;
        else if(first == 4) category = 7;
        else if(first == 3 && second == 2) category = 6;
        else if(flush) category = 5;
        else if(straight) category = 4;
        else if(first == 3) category = 3;
        else if(second == 2) category = 2;
        else if(first == 2) category = 1;
        if(straight) std::fill(digits.begin() + 1, digits.end(), 0);
        for(int digit: digits) category = 14 * category + digit;
        return category;
    }

    void check(const std::array<int, 7> &seven) {
        int expected = -1;
        for(int skip = 0; skip < 7; ++skip) {
            for(int skip2 = skip + 1; skip2 < 7; ++skip2) {
                std::array<int, 5> five{};
                int out = 0;
                for(int i = 0; i < 7; ++i)
                    if(i != skip && i != skip2) five[out++] = seven[i];
                expected = std::max(expected, five_cards(five));
            }
        }
        Cards board, hand;
        for(int i = 0; i < 7; ++i) (i < 5 ? board : hand).push_back(code(seven[i]));
        const int actual = rank(Variant::nlhe, board, hand);
        if(actual != expected) {
            for(int c: seven) std::cerr << code(c) << ' ';
            throw std::runtime_error("score " + std::to_string(actual) + ", expected " + std::to_string(expected));
        }
    }
}

int main() {
    const char *edges[][7] = {
        {"As", "Ad", "Ah", "Ks", "Kd", "Kh", "2c"}, // two trips
        {"2c", "2d", "3c", "3d", "Ac", "Ad", "4s"}, // three pairs
        {"As", "2s", "3s", "4s", "5s", "6h", "7c"}, // wheel straight flush
        {"2s", "5s", "7s", "Ts", "Js", "Qs", "Ks"}, // seven-card flush
        {"2s", "2h", "2c", "2d", "Kc", "Kd", "Ad"}, // best quads kicker
        {"As", "2h", "3d", "4c", "5s", "6s", "7s"}, // wheel and higher straight
        {"As", "Ks", "Qs", "Js", "Ts", "9s", "8s"}  // overlapping straight flushes
    };
    std::array<int, 7> seven{};
    for(const auto &edge: edges) {
        for(int i = 0; i < 7; ++i) seven[i] = card(edge[i]);
        check(seven);
    }
    std::mt19937 rng(24527);
    std::array<int, 52> deck{};
    std::iota(deck.begin(), deck.end(), 0);
    for(int i = 0; i < 300000; ++i) {
        for(int j = 0; j < 7; ++j) {
            std::swap(deck[j], deck[std::uniform_int_distribution<int>(j, 51)(rng)]);
            seven[j] = deck[j];
        }
        check(seven);
    }
    std::cout << "PASS 7 edge cases and 300000 seeded Hold'em deals against 21-subset enumeration\n";
}
