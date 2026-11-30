#pragma once
#include "river_gto.hpp"
#include <algorithm>
#include <cmath>
#include <limits>
#include <map>
#include <numeric>
#include <set>
#include <sstream>
#include <stdexcept>
#include <unordered_map>

namespace riverbench::solver::impl {
using Mask = uint64_t;
using Vec = std::vector<double>;
using Ranks = std::vector<int>;
struct Table {
    PublicState s;
    std::vector<Seat> seats;
};
struct Settlement { Vec ev; };
void fail(ErrorCode code, const std::string& message);
void require(bool condition, const std::string& message);
int card(const std::string& s);
std::string code(int c);
Mask mask(const Cards& cards);
std::string hand_key(Cards cards);
std::string action_key(Action a);
std::string history_key(const History& h);
int street(size_t count);
int hole_count(Variant v);
bool same(Action a, Action b);
Table table(const Problem& p);
void validate(const Problem& p, bool check_actor = true);
size_t live(const Table& t);
Chips pot(const Table& t);
Chips price_to_call(const Problem& p, const Table& t);
std::vector<Action> actions(const Problem& p, const Table& t, const History& h);
void act(const Problem& p, Table& t, Action a);
void deal(const Problem& p, Table& t, const Cards& cards);
// A 13-bit face mask per suit in four 16-bit lanes.
inline Mask suit_bit(int index){return Mask{1}<<((index%4)*16+index/4);}
Mask suit_bits(const Cards& cards);
int holdem_rank(Mask suits);
int rank(Variant v, const Cards& board, const Cards& hand);
Vec settle(const Problem& p, const Table& t, const Ranks& ranks, bool dealt_to_showdown = false);
}
