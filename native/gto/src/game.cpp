#include "internal.hpp"
#include <ranges>

namespace riverbench::solver::impl {
    void fail(ErrorCode c, const std::string &m) { throw Error{c, m}; }
    void require(bool x, const std::string &m) {
        if(!x) fail(ErrorCode::invalid_input, m);
    }
    static const std::string faces = "23456789TJQKA", suits = "cdhs";
    int card(const std::string &s) {
        require(s.size() == 2, "card must have two characters");
        auto r = faces.find(s[0]), u = suits.find(s[1]);
        require(r != std::string::npos && u != std::string::npos, "unknown card " + s);
        return int(r * 4 + u);
    }
    std::string code(int c) { return {faces.at(c / 4), suits.at(c % 4)}; }
    Mask mask(const Cards &cs) {
        Mask m = 0;
        for(const auto &c: cs) {
            Mask bit = Mask{1} << card(c);
            require(!(m & bit), "duplicate card " + c);
            m |= bit;
        }
        return m;
    }
    std::string hand_key(Cards cs) {
        std::sort(cs.begin(), cs.end());
        std::string s;
        for(const auto &c: cs) s += c;
        return s;
    }
    std::string action_key(Action a) {
        switch(a.kind) {
        case ActionKind::fold: return "fold";
        case ActionKind::check: return "check";
        case ActionKind::call: return "call";
        case ActionKind::raise_to: return "raise_to:" + std::to_string(a.to);
        }
        return "?";
    }
    std::string history_key(const History &h) {
        std::string s;
        for(auto &step: h) {
            if(!s.empty()) s += '/';
            if(auto a = std::get_if<PlayedAction>(&step)) s += std::to_string(a->seat) + ":" + action_key(a->action);
            else s += "deal:" + hand_key(std::get<DealCards>(step).cards);
        }
        return s;
    }
    int street(size_t count) { return count == 0 ? 0 : int(count) - 2; }
    int hole_count(Variant v) { return v == Variant::nlhe ? 2 : v == Variant::plo4 ? 4 : 5; }
    bool same(Action a, Action b) { return a.kind == b.kind && (a.kind != ActionKind::raise_to || a.to == b.to); }
    Table table(const Problem &p) {
        Table t{p.state, {}};
        for(const auto &s: p.seats) t.seats.push_back({s.behind, s.committed, s.street_committed, s.dead_committed, s.folded, s.last_acted_price, {}});
        return t;
    }
    size_t live(const Table &t) {
        return std::count_if(t.seats.begin(), t.seats.end(), [](auto &s) { return !s.folded; });
    }
    Chips pot(const Table &t) { return std::ranges::fold_left(t.seats | std::views::transform(&Seat::committed), t.s.external_dead_pot, std::plus{}); }
    static bool can_act(const Table &t, size_t i) {
        auto &a = t.seats[i];
        if(a.folded || a.behind == 0 || live(t) <= 1) return false;
        if(a.street_committed < t.s.current_bet) return true;
        if(a.last_acted_price) return false;
        for(size_t j = 0; j < t.seats.size(); ++j)
            if(j != i && !t.seats[j].folded && t.seats[j].behind > 0) return true;
        return false;
    }
    static void next(Table &t, size_t start) {
        t.s.actor.reset();
        for(size_t k = 0; k < t.seats.size(); ++k) {
            size_t i = (start + k) % t.seats.size();
            if(can_act(t, i)) {
                t.s.actor = i;
                return;
            }
        }
    }
    void validate(const Problem &p) {
        auto n = p.seats.size();
        require(n >= 2 && n <= 10, "expected 2 to 10 seats");
        require(p.variant == Variant::nlhe || p.variant == Variant::plo4 || p.variant == Variant::plo5, "unknown variant");
        require(p.state.board.empty() || (p.state.board.size() >= 3 && p.state.board.size() <= 5), "invalid public card count");
        mask(p.state.board);
        mask(p.runout_deck);
        require(p.postflop_first < n && p.odd_chip_first < n && (!p.state.actor || *p.state.actor < n), "seat index out of bounds");
        require(p.chips_per_bb > 0 && p.minimum_bet > 0 && p.state.current_bet >= 0 && p.state.last_full_raise >= 0 && p.state.external_dead_pot >= 0, "invalid betting state");
        constexpr Chips bound = std::numeric_limits<Chips>::max() / 16;
        Chips total = p.state.external_dead_pot;
        require(total <= bound && p.minimum_bet <= bound && p.state.last_full_raise <= bound, "chip amount too large");
        Chips high = 0;
        for(auto &s: p.seats) {
            require(s.behind >= 0 && s.committed >= 0 && s.dead_committed >= 0 && s.street_committed >= 0 && s.dead_committed <= s.committed && s.street_committed <= s.committed - s.dead_committed, "invalid commitments");
            require(s.committed <= bound - total, "chip amount too large");
            total += s.committed;
            require(s.behind <= bound - total, "chip amount too large");
            total += s.behind;
            require(!s.last_acted_price || (*s.last_acted_price >= 0 && *s.last_acted_price <= p.state.current_bet), "invalid last acted price");
            high = std::max(high, s.street_committed);
            std::set<Mask> known;
            for(auto &h: s.range) {
                require(int(h.cards.size()) == hole_count(p.variant) && std::isfinite(h.weight) && h.weight > 0, "invalid range entry");
                require(known.insert(mask(h.cards)).second, "duplicate range entry");
            }
        }
        require(high == p.state.current_bet, "current bet must match highest street commitment");
        require(!p.live_straddle || (p.live_straddle->seat < n && p.live_straddle->amount >= p.minimum_bet && p.live_straddle->amount <= bound), "invalid straddle");
        if(p.preset) {
            const auto &id = p.preset->id;
            std::string name = p.variant == Variant::nlhe ? "nlhe" : p.variant == Variant::plo4 ? "plo4" : "plo5";
            require(id == name + "-" + std::to_string(n) + "max-100bb" && p.preset->nominal_depth_bb == 100, "preset does not match variant, seat count or nominal depth");
            require(n == 2 || n == 3 || n == 4 || n == 6 || n == 8 || n == 9, "unknown preset");
        }
        auto sizes = [](const std::vector<Size> &v) {
            for(auto &z: v) {
                if(auto x = std::get_if<ToChips>(&z)) require(x->to > 0, "nonpositive size");
                if(auto x = std::get_if<PotFraction>(&z)) require(std::isfinite(x->fraction) && x->fraction > 0, "invalid pot fraction");
            }
        };
        for(auto &s: p.sizing) {
            sizes(s.bets);
            sizes(s.raises);
            for(auto a: {&s.ip_bets, &s.oop_bets, &s.ip_raises, &s.oop_raises})
                if(*a) sizes(**a);
        }
        for(auto &o: p.preflop_overrides) sizes(o.raises);
        auto icm = [&](const Icm &v) {
            require(n + v.off_table_stacks.size() <= 16 && !v.prizes.empty() && v.prizes.size() <= n + v.off_table_stacks.size(), "invalid ICM field");
            double last = std::numeric_limits<double>::infinity();
            for(auto x: v.prizes) {
                require(std::isfinite(x) && x >= 0 && x <= last, "invalid payout ladder");
                last = x;
            }
            for(auto x: v.off_table_stacks) require(x > 0 && x <= bound, "invalid off-table stack");
        };
        auto bounty = [&](const Bounties &b) {
            require(b.by_seat.size() == n && b.cash_fraction >= 0 && b.cash_fraction <= 1 && std::isfinite(b.progressive_value_factor) && b.progressive_value_factor >= 0, "invalid bounty configuration");
            for(auto x: b.by_seat) require(std::isfinite(x) && x >= 0, "invalid bounty");
        };
        if(auto u = std::get_if<ChipEv>(&p.utility); u && u->rake) {
            auto r = *u->rake;
            require(r.fraction >= 0 && r.fraction <= 1 && r.cap >= 0, "invalid rake");
        }
        if(auto u = std::get_if<Icm>(&p.utility)) icm(*u);
        if(auto u = std::get_if<Pko>(&p.utility)) {
            icm(u->tournament);
            bounty(u->bounties);
        }
        if(auto u = std::get_if<ChipEvPko>(&p.utility)) bounty(u->bounties);
        auto t = table(p);
        require(live(t) > 0, "all seats folded");
        if(p.state.actor) require(can_act(t, *p.state.actor), "actor has no pending action");
    }
    Chips price_to_call(const Problem &p, const Table &t) {
        if(!t.s.board.empty() || t.s.raises_this_street || t.s.current_bet == 0) return t.s.current_bet;
        Chips forced = p.live_straddle ? p.live_straddle->amount : p.minimum_bet;
        auto betting = std::count_if(t.seats.begin(), t.seats.end(), [](auto &s) { return !s.folded && s.behind > 0; });
        return betting >= 2 ? std::max(t.s.current_bet, forced) : t.s.current_bet;
    }
    std::vector<Action> actions(const Problem &p, const Table &t, const History &h) {
        if(!t.s.actor) fail(ErrorCode::no_pending_decision, "no pending decision");
        auto i = *t.s.actor;
        auto &a = t.seats[i];
        Chips price = price_to_call(p, t);
        Chips call = price - a.street_committed, maximum = a.behind + a.street_committed;
        int st = street(t.s.board.size());
        const auto &s = p.sizing[st];
        std::vector<Action> out;
        if(call > 0) {
            out.push_back({ActionKind::fold});
            bool allowed = true;
            if(st == 0) {
                Chips opening = p.live_straddle ? p.live_straddle->amount : p.minimum_bet;
                const auto small_blind = t.seats.size() == 2 ? 1 - p.postflop_first : p.postflop_first;
                const bool can_limp = p.allow_limp || (p.allow_small_blind_complete && i == small_blind);
                if(!can_limp && t.s.raises_this_street == 0 && t.s.current_bet <= opening) allowed = false;
                if(!p.allow_cold_call && t.s.current_bet > opening && a.street_committed == 0 && !a.last_acted_price) allowed = false;
            }
            if(allowed) out.push_back({ActionKind::call});
        } else out.push_back({ActionKind::check});
        Chips increment = std::max(p.minimum_bet, t.s.last_full_raise);
        if(a.last_acted_price && price - *a.last_acted_price < increment) return out;
        if(s.max_raises && t.s.raises_this_street >= *s.max_raises) return out;
        bool opponent = false;
        for(size_t j = 0; j < t.seats.size(); ++j)
            if(j != i && !t.seats[j].folded && t.seats[j].behind > 0) opponent = true;
        if(!opponent) return out;
        size_t last = p.postflop_first;
        for(size_t k = 0; k < t.seats.size(); ++k) {
            size_t j = (p.postflop_first + k) % t.seats.size();
            if(!t.seats[j].folded && t.seats[j].behind > 0) last = j;
        }
        bool ip = last == i, opening = t.s.current_bet == 0;
        auto &special = opening ? (ip ? s.ip_bets : s.oop_bets) : (ip ? s.ip_raises : s.oop_raises);
        const auto *menu = special ? &*special : (opening ? &s.bets : &s.raises);
        if(st == 0)
            for(auto &o: p.preflop_overrides)
                if(history_key(o.history) == history_key(h)) {
                    menu = &o.raises;
                    break;
                }
        std::set<Chips> choices;
        Chips min_to = price + increment;
        Chips pot_after = pot(t) + call;
        for(auto &z: *menu) {
            Chips to = std::holds_alternative<MinRaise>(z) ? std::min(maximum, min_to) : maximum;
            if(auto f = std::get_if<ToChips>(&z)) to = f->to;
            if(auto f = std::get_if<PotFraction>(&z)) {
                long double extra = static_cast<long double>(pot_after) * f->fraction;
                to = extra >= maximum ? maximum : std::min(maximum, price + Chips(std::llround(extra)));
            }
            if(to > maximum || to <= price || (to < min_to && to != maximum)) continue;
            if(p.variant != Variant::nlhe && to > price + pot_after) continue;
            choices.insert(to);
        }
        for(Chips to: choices) out.push_back({ActionKind::raise_to, to});
        return out;
    }
    void act(const Problem &p, Table &t, Action a) {
        auto i = *t.s.actor;
        auto &s = t.seats[i];
        auto old = price_to_call(p, t);
        if(a.kind == ActionKind::fold) s.folded = true;
        else {
            Chips pay = a.kind == ActionKind::raise_to ? a.to - s.street_committed : a.kind == ActionKind::call ? std::min(s.behind, old - s.street_committed) : 0;
            s.behind -= pay;
            s.committed += pay;
            s.street_committed += pay;
            if(a.kind == ActionKind::raise_to) {
                auto inc = a.to - old;
                if(inc >= std::max(p.minimum_bet, t.s.last_full_raise)) t.s.last_full_raise = inc;
                t.s.current_bet = a.to;
                ++t.s.raises_this_street;
            }
            t.s.current_bet = std::max(t.s.current_bet, s.street_committed);
            s.last_acted_price = t.s.current_bet;
        }
        next(t, i + 1);
    }
    void deal(const Problem &p, Table &t, const Cards &c) {
        t.s.board.insert(t.s.board.end(), c.begin(), c.end());
        t.s.current_bet = 0;
        t.s.last_full_raise = p.minimum_bet;
        t.s.raises_this_street = 0;
        for(auto &s: t.seats) {
            s.street_committed = 0;
            s.last_acted_price.reset();
        }
        next(t, p.postflop_first);
    }
    static int five(const std::array<int, 5> &a) {
        int counts[13] = {}, order[5] = {}, n = 0, straight = -1;
        bool flush = true;
        for(int c: a) {
            ++counts[c / 4];
            flush &= c % 4 == a[0] % 4;
        }
        for(int r = 12; r >= 4; --r)
            if(counts[r] && counts[r - 1] && counts[r - 2] && counts[r - 3] && counts[r - 4]) {
                straight = r;
                break;
            }
        if(straight < 0 && counts[12] && counts[0] && counts[1] && counts[2] && counts[3]) straight = 3;
        for(int count = 4; count >= 1; --count)
            for(int r = 12; r >= 0; --r)
                if(counts[r] == count) order[n++] = r;
        int first = counts[order[0]], second = counts[order[1]];
        int category = flush && straight >= 0 ? 8 : first == 4 ? 7 : first == 3 && second == 2 ? 6 : flush ? 5 : straight >= 0 ? 4 : first == 3 ? 3 : second == 2 ? 2 : first == 2 ? 1 : 0;
        if(category == 4 || category == 8) {
            order[0] = straight;
            n = 1;
        }
        int result = category;
        for(int i = 0; i < 5; ++i) result = result * 14 + (i < n ? order[i] + 1 : 0);
        return result;
    }
    // Use the same base-14 category and kicker encoding as five(). In Hold'em
    // every five-card subset is legal, so the best category can be read directly.
    struct FaceSet {
        unsigned char highest = 0, count = 0, straight = 0;
    };
    static constexpr auto face_sets = [] {
        std::array<FaceSet, 1u << 13> sets{};
        for(unsigned bits = 1; bits < sets.size(); ++bits) {
            auto &entry = sets[bits];
            entry.highest = 1 + sets[bits >> 1].highest; // 1 = deuce, 13 = ace
            entry.count = 1 + sets[bits & (bits - 1)].count;
            const unsigned runs = bits & (bits << 1) & (bits << 2) & (bits << 3) & (bits << 4);
            if(runs) entry.straight = sets[runs].highest;
            else if((bits & 0x100f) == 0x100f) entry.straight = 4; // ace through five
        }
        return sets;
    }();

    Mask suit_bits(const Cards &cards) {
        Mask packed = 0;
        for(const auto &name: cards) packed |= suit_bit(card(name));
        return packed;
    }
    int holdem_rank(Mask packed) {
        const unsigned a = packed & 8191, b = (packed >> 16) & 8191;
        const unsigned c = (packed >> 32) & 8191, d = (packed >> 48) & 8191;
        const unsigned ab = a & b, cd = c & d;
        const unsigned ranks = a | b | c | d;
        const unsigned pairs = ab | cd | ((a | b) & (c | d));
        const unsigned trips = (ab & (c | d)) | (cd & (a | b));
        const unsigned quads = ab & cd;

        auto encode = [](int category, unsigned made, int made_count, unsigned kickers, int kicker_count) {
            int value = category;
            for(int i = 0; i < 5; ++i) {
                int face = 0;
                if(i < made_count + kicker_count) {
                    const unsigned from = i < made_count ? made : kickers;
                    face = face_sets[from].highest;
                    const unsigned bit = 1u << (face - 1);
                    made &= ~bit;
                    kickers &= ~bit;
                }
                value = 14 * value + face;
            }
            return value;
        };
        for(unsigned suit: {a, b, c, d})
            if(face_sets[suit].count >= 5) {
                if(face_sets[suit].straight) return encode(8, 1u << (face_sets[suit].straight - 1), 1, 0, 0);
                // With at most seven cards, a flush precludes a full house or quads.
                return encode(5, suit, 5, 0, 0);
            }
        if(quads) return encode(7, quads, 1, ranks, 1);
        if(trips && face_sets[pairs].count >= 2) return encode(6, trips, 1, pairs, 1);
        if(face_sets[ranks].straight) return encode(4, 1u << (face_sets[ranks].straight - 1), 1, 0, 0);
        if(trips) return encode(3, trips, 1, ranks, 2);
        if(face_sets[pairs].count >= 2) return encode(2, pairs, 2, ranks, 1);
        if(pairs) return encode(1, pairs, 1, ranks, 3);
        return encode(0, ranks, 5, 0, 0);
    }
    int rank(Variant v, const Cards &board, const Cards &hand) {
        if(v == Variant::nlhe) return holdem_rank(suit_bits(board) | suit_bits(hand));
        std::vector<int> c;
        for(auto &s: board) c.push_back(card(s));
        for(auto &s: hand) c.push_back(card(s));
        int best = -1;
        for(int a = 0; a < int(c.size()); ++a)
            for(int b = a + 1; b < int(c.size()); ++b)
                for(int d = b + 1; d < int(c.size()); ++d)
                    for(int e = d + 1; e < int(c.size()); ++e)
                        for(int f = e + 1; f < int(c.size()); ++f) {
                            if(d >= 5 || e < 5) continue;
                            best = std::max(best, five({c[a], c[b], c[d], c[e], c[f]}));
                        }
        return best;
    }
    // Subset DP for finish probabilities. Busted stacks share equal-starting-stack places.
    static Vec icm_value(const Icm &cfg, const std::vector<Chips> &stacks, const std::vector<Chips> &previous) {
        auto all = stacks;
        all.insert(all.end(), cfg.off_table_stacks.begin(), cfg.off_table_stacks.end());
        std::vector<size_t> alive, bust;
        for(size_t i = 0; i < all.size(); ++i) (all[i] > 0 ? alive : bust).push_back(i);
        Vec out(all.size());
        size_t m = alive.size();
        auto prize = [&](size_t k) { return k < cfg.prizes.size() ? cfg.prizes[k] : 0.; };
        std::sort(bust.begin(), bust.end(), [&](auto a, auto b) { return previous[a] > previous[b]; });
        for(size_t i = 0; i < bust.size();) {
            size_t j = i + 1;
            while(j < bust.size() && previous[bust[i]] == previous[bust[j]]) ++j;
            double share = 0;
            for(size_t k = i; k < j; ++k) share += prize(m + k);
            for(size_t k = i; k < j; ++k) out[bust[k]] = share / double(j - i);
            i = j;
        }
        Vec dp(size_t{1} << m);
        dp[0] = 1;
        for(size_t taken = 0; taken + 1 < dp.size(); ++taken) {
            double total = 0;
            size_t place = 0;
            for(size_t j = 0; j < m; ++j)
                if(taken & (size_t{1} << j)) ++place;
                else total += double(all[alive[j]]);
            if(place >= cfg.prizes.size()) continue;
            for(size_t j = 0; j < m; ++j)
                if(!(taken & (size_t{1} << j))) {
                    double w = dp[taken] * all[alive[j]] / total;
                    out[alive[j]] += w * prize(place);
                    dp[taken | (size_t{1} << j)] += w;
                }
        }
        out.resize(stacks.size());
        return out;
    }
    // Cash rake schedules use decimal rates. For rates exactly representable
    // as billionths after conversion to double, floor the decimal product in
    // chips. Splitting the pot keeps both products within int64_t.
    static Chips cash_rake(Chips contested, const CashRake &schedule) {
        constexpr Chips scale = 1000000000;
        const Chips units = std::llround(schedule.fraction * scale);
        Chips amount;
        if(double(units) / scale == schedule.fraction) {
            amount = (contested / scale) * units + (contested % scale) * units / scale;
        } else {
            amount = static_cast<Chips>(static_cast<long double>(contested) * schedule.fraction);
        }
        return std::min(amount, schedule.cap);
    }
    Vec settle(const Problem &p, const Table &t, const Ranks &r, bool dealt_to_showdown) {
        size_t n = t.seats.size();
        std::vector<Chips> gross(n), paid(n), before(n);
        std::set<Chips> levels;
        Chips dead = t.s.external_dead_pot;
        for(size_t i = 0; i < n; ++i) {
            auto &s = t.seats[i];
            paid[i] = s.committed - s.dead_committed;
            dead += s.dead_committed;
            if(paid[i]) levels.insert(paid[i]);
            before[i] = p.seats[i].committed + p.seats[i].behind;
        }
        struct Pool {
            Chips size;
            Mask eligible;
            std::vector<size_t> winners;
        };
        std::vector<Pool> pools;
        std::vector<std::vector<size_t>> knockout(n);
        Mask live_seats = 0;
        for(size_t i = 0; i < n; ++i)
            if(!t.seats[i].folded) live_seats |= Mask{1} << i;
        Chips contest = 0;
        auto add_layer = [&](Chips amount, Mask eligible) -> const std::vector<size_t> & {
            contest += amount;
            if(!pools.empty() && pools.back().eligible == eligible) {
                // A folded contributor dropping out of this layer creates no side pot.
                pools.back().size += amount;
                return pools.back().winners;
            }
            std::vector<size_t> winners;
            int best = -1;
            for(size_t k = 0; k < n; ++k) {
                size_t i = (k + p.odd_chip_first) % n;
                if(!(eligible & (Mask{1} << i))) continue;
                if(r[i] > best) {
                    winners.clear();
                    best = r[i];
                }
                if(r[i] == best) winners.push_back(i);
            }
            pools.push_back({amount, eligible, std::move(winners)});
            return pools.back().winners;
        };
        if(dead) {
            const auto &winners = add_layer(dead, live_seats);
            // A player all-in on the ante has no live contribution level.
            for(size_t i = 0; i < n; ++i)
                if(paid[i] == 0 && t.seats[i].dead_committed > 0 && t.seats[i].behind == 0) knockout[i] = winners;
        }
        Chips previous = 0;
        for(auto level: levels) {
            size_t count = 0, last = 0;
            Mask eligible = 0;
            for(size_t i = 0; i < n; ++i) {
                if(paid[i] < level) continue;
                ++count;
                last = i;
                if(!t.seats[i].folded) eligible |= Mask{1} << i;
            }
            Chips amount = (level - previous) * Chips(count);
            if(count == 1) gross[last] += amount;
            else {
                const auto &winners = add_layer(amount, eligible ? eligible : live_seats);
                for(size_t i = 0; i < n; ++i)
                    if(paid[i] == level) knockout[i] = winners;
            }
            previous = level;
        }
        Chips rake = 0;
        if(auto u = std::get_if<ChipEv>(&p.utility); u && u->rake && (!u->rake->no_flop_no_drop || !t.s.board.empty() || dealt_to_showdown)) rake = cash_rake(contest, *u->rake);
        for(auto &pool: pools) {
            Chips tax = std::min(rake, pool.size);
            rake -= tax;
            Chips awarded = pool.size - tax;
            auto m = Chips(pool.winners.size());
            for(Chips j = 0; j < m; ++j) gross[pool.winners[j]] += awarded / m + (j < awarded % m);
        }
        Vec ev(n);
        std::vector<Chips> after(n);
        for(size_t i = 0; i < n; ++i) {
            after[i] = t.seats[i].behind + gross[i];
            ev[i] = double(after[i] - before[i]);
        }
        auto tournament = [&](const Icm &cfg) {
            ev = icm_value(cfg, after, before);
            auto base = icm_value(cfg, before, before);
            for(size_t i = 0; i < n; ++i) ev[i] -= base[i];
        };
        auto bounties = [&](const Bounties &b) {
            for(size_t i = 0; i < n; ++i)
                if(before[i] > 0 && after[i] == 0 && !knockout[i].empty()) {
                    double bounty = b.by_seat[i] * (b.cash_fraction + (1 - b.cash_fraction) * b.progressive_value_factor);
                    for(auto j: knockout[i]) ev[j] += bounty / knockout[i].size();
                }
        };
        if(auto u = std::get_if<Icm>(&p.utility)) tournament(*u);
        if(auto u = std::get_if<Pko>(&p.utility)) {
            tournament(u->tournament);
            bounties(u->bounties);
        }
        if(auto u = std::get_if<ChipEvPko>(&p.utility)) bounties(u->bounties);
        return ev;
    }
} // namespace riverbench::solver::impl

namespace riverbench::solver {
    using namespace impl;
    Result<std::vector<Action>> legal_actions(const Problem &p) {
        try {
            validate(p);
            return actions(p, table(p), {});
        } catch(const Error &e) { return e; }
    }
    Result<ReplayResult> replay(const Problem &p, const ForcedPosts &posts, const History &path) {
        try {
            validate(p);
            require(p.state.board.empty(), "forced start must be preflop");
            auto n = p.seats.size();
            require(
                posts.button < n && posts.small_blind_seat < n && posts.big_blind_seat < n && posts.small_blind_seat != posts.big_blind_seat && posts.big_blind > 0 && posts.small_blind >= 0 && posts.small_blind <= posts.big_blind, "invalid forced posts"
            );
            auto posted = [&](size_t i, Chips expected) {
                auto &s = p.seats[i];
                return s.street_committed >= expected || (!s.behind && s.street_committed < expected);
            };
            require(posted(posts.small_blind_seat, posts.small_blind) && posted(posts.big_blind_seat, posts.big_blind), "forced posts missing from start");
            if(p.live_straddle) require(posted(p.live_straddle->seat, p.live_straddle->amount), "straddle missing");
            auto t = table(p);
            History h;
            auto available = mask(p.runout_deck);
            for(auto &step: path) {
                if(auto a = std::get_if<PlayedAction>(&step)) {
                    if(!t.s.actor || *t.s.actor != a->seat) fail(ErrorCode::illegal_history, "wrong actor");
                    auto legal = actions(p, t, h);
                    if(std::none_of(legal.begin(), legal.end(), [&](auto z) { return same(a->action, z); })) fail(ErrorCode::illegal_history, "illegal action");
                    act(p, t, a->action);
                } else {
                    auto &c = std::get<DealCards>(step).cards;
                    if(t.s.actor || live(t) < 2 || t.s.board.size() == 5 || c.size() != (t.s.board.empty() ? 3u : 1u)) fail(ErrorCode::illegal_history, "unexpected public deal");
                    Mask m;
                    try {
                        m = mask(c);
                    } catch(const Error &) { fail(ErrorCode::illegal_history, "invalid dealt cards"); }
                    if((m & mask(t.s.board)) || (available && (m & ~available))) fail(ErrorCode::illegal_history, "unavailable public card");
                    deal(p, t, c);
                }
                h.push_back(step);
            }
            auto legal = t.s.actor ? actions(p, t, h) : std::vector<Action>{};
            for(size_t i = 0; i < n; ++i) t.seats[i].range = p.seats[i].range;
            return ReplayResult{t.s, t.seats, pot(t), std::move(legal)};
        } catch(const Error &e) { return e; }
    }
}
