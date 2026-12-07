#pragma once
#include "internal.hpp"
#include <random>

namespace riverbench::solver::impl::sampled_spot {

    constexpr unsigned max_seats = 10;
    using Hole = std::array<int, 5>;
    using RankBySeat = std::array<int, max_seats>;

    class Random {
      public:
        explicit Random(unsigned seed): generator(seed) {}

        double next() { return double(generator()) / 4294967296.; }

        std::uint64_t bits() {
            const std::uint64_t high = generator();
            return (high << 32) | generator();
        }

        unsigned index(unsigned n) {
            const std::uint32_t threshold = (std::uint32_t{0} - n) % n;
            std::uint32_t value;
            do { value = generator(); } while(value < threshold);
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

    using Payoffs = std::array<double, max_seats>;
    struct Terminal {
        explicit Terminal(Table state);
        Mask payoff_key(const RankBySeat &ranks) const;
        Payoffs payout(const Problem &problem, const RankBySeat &ranks) const;
        std::pair<double, double> payout_bounds(const Problem &problem, unsigned seat) const;
        double payoff(const Problem &problem, const Deal &deal, unsigned seat);
        std::unordered_map<Mask, Payoffs> cache;

      private:
        Table table;
        unsigned live_mask = 0;
        bool single_winner_set = true;
    };

    constexpr std::size_t opening_seats = 6;
    struct OpeningDeal {
        std::array<unsigned, opening_seats> hands{};
        std::array<int, opening_seats> ranks{};
    };
    unsigned holdem_class(unsigned a, unsigned b);
    OpeningDeal draw_opening(Random &random);
    void validate_opening(const Problem &problem);

    struct WeightedDeal {
        Deal deal;
        double weight;
    };

    int omaha_class(const Hole &hand, int count);

    class Dealer {
      public:
        explicit Dealer(const Problem &problem);

        int policy_key(const Deal &deal, unsigned seat, unsigned current, unsigned start) const {
            const auto &cards = deal.hands[seat].cards;
            const auto category = [&](unsigned stage) { return deal.ranks[stage][seat] / 537824; };
            int key;
            if(variant == Variant::nlhe) {
                const auto a = cards[0], b = cards[1];
                const int hand_class = a % 4 == b % 4 ? (b / 4) * 13 + a / 4 : (a / 4) * 13 + b / 4;
                key = start ? a * 52 + b : hand_class;
            } else if(exact_omaha_seat == seat) {
                key = omaha_combo(cards, hole);
            } else {
                key = omaha_class(cards, hole) + 18 * category(start);
            }
            // A child bucket refines its parent. Preserve the starting private
            // observation and every visible category, in street order.
            for(unsigned stage = start + 1; stage <= current; ++stage) key = key * 9 + category(stage);
            return key;
        }

        static int omaha_combo(Hole cards, int count);
        std::size_t policy_key_bound(unsigned seat, unsigned start, unsigned current) const;

        ContinuationKeys estimate_continuation_keys(const Problem &problem, unsigned street, std::uint64_t samples, std::optional<std::uint64_t> max_work) const;

        std::array<double, max_seats> showdown_shares(const Deal &deal) const;

        Cards card_names(const Holding &hand) const {
            Cards result;
            for(int j = 0; j < hole; ++j) result.push_back(code(hand.cards[j]));
            return result;
        }

        Deal draw(Random &random, unsigned final_strategy_street, bool average_checkdown = false) const;

        // Enumerate only when even the unblocked Cartesian product fits the budget.
        // Each compatible private tuple has the same number of ordered runouts.
        std::vector<WeightedDeal> enumerate(std::size_t limit, unsigned final_street) const;

      private:
        void rank_board(Deal &dealt, const Cards &board, unsigned final_strategy_street) const;

        static std::size_t weighted_index(const std::vector<Holding> &range, Random &random);
        struct PrivateTuple {
            std::array<std::size_t, max_seats> hands;
            long double cumulative;
        };
        std::vector<PrivateTuple> private_tuples;
        std::vector<PrivateTuple> enumerate_private_tuples() const;
        Mask draw_tuple(Deal &dealt, Random &random, const std::vector<PrivateTuple> &tuples) const;
        Mask draw_group(Deal &dealt, Random &random, std::size_t begin, std::size_t end, unsigned &work) const;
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

namespace riverbench::solver::impl {

    struct SolveWork {
        const Budget &budget;
        void (*progress)(unsigned);
        std::uint64_t count = 0;
        static constexpr unsigned model_ready = 1, deals_ready = 5, tree_ready = 10, samples_ready = 25, payoffs_ready = 35;
        unsigned last_percent = model_ready;

        static void limit(std::uint64_t value, std::optional<std::uint64_t> maximum, const char *name) {
            if(maximum && value > *maximum) fail(ErrorCode::budget_exceeded, std::string(name) + " budget exceeded");
        }
        void tick() { limit(++count, budget.max_work, "work"); }
        void report(unsigned start, unsigned end, double completed, double total);
    };

    struct PrivateDeal {
        std::array<int, 10> hands{};
        Mask holes = 0;
        long double log_weight = 0;
        double prior = 0;
    };

    // Legal private deals, their runouts, and chip or prize payouts for terminal tables.
    class Showdown {
      public:
        Showdown(const Problem &problem, const SolveOptions &options, SolveWork &meter);
        const Mask deck, root_board;
        std::vector<PrivateDeal> worlds;
        Cards fixed_checkdown;

        bool integrated_checkdown() const { return o.checkdown_samples || o.checkdown_exact; }
        bool can_collapse_checkdown() const;
        void prepare_deals();
        std::optional<int> terminal(const Table &table);
        void prepare_checkdown();
        void prepare_river_payoffs(size_t passes, size_t nodes);
        void populate_river_world(size_t w);
        void finish_river_pass() { cold_river_showdowns.clear(); }
        std::array<double, 10> payoff(int table_id, int wi);
        double equity(int wi, Mask board, int seat);
        std::uint64_t final_equity_work_bound() const;

      private:
        using BoardRanks = std::array<int, 10>;
        using RankOrders = std::vector<std::pair<Mask, std::size_t>>;
        struct ShowdownValues {
            std::array<double, 10> uncontested{};
            std::vector<double> by_world;
        };
        const Problem &p;
        const SolveOptions &o;
        SolveWork &meter;
        const size_t n;
        std::array<double, 11> deal_candidates{};
        double checked_deals = 0;
        std::vector<Table> terminal_tables;
        std::vector<ShowdownValues> showdown_values;
        std::vector<size_t> cold_river_showdowns;
        std::unordered_map<std::string, int> rank_cache;
        std::map<std::pair<int, int>, std::array<double, 10>> payoff_cache;
        std::map<std::tuple<int, Mask, int>, double> equity_cache;

        void report_checked_deals(double count);
        void enumerate(size_t seat, PrivateDeal &w, Mask board);
        void find_fixed_checkdown();
        int hand_rank(int seat, int hand, const Cards &b);
        std::array<int, 4> canonical_suits(const PrivateDeal &world) const;
        std::vector<BoardRanks> sample_boards(const PrivateDeal &world, const std::vector<std::array<int, 52>> &shuffled_decks);
        RankOrders rank_orders(const std::vector<BoardRanks> &boards, Mask live_seats) const;
        void prepare_exact_showdown_values();
        void prepare_showdown_values();
    };

    void for_each_runout(Mask eligible, int count, auto &&visit_cards) {
        Cards cards;
        auto visit = [&](this auto &&self, int start, int left, Mask added) -> void {
            if(left == 0) {
                visit_cards(cards, added);
                return;
            }
            for(int i = start; i <= 52 - left; ++i)
                if(eligible & (Mask{1} << i)) {
                    cards.push_back(code(i));
                    self(i + 1, left - 1, added | (Mask{1} << i));
                    cards.pop_back();
                }
        };
        visit(0, count, 0);
    }

}
