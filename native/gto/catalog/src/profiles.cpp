#include <gto/profiles.hpp>

#include <algorithm>
#include <cmath>
#include <limits>
#include <stdexcept>
#include <utility>

namespace gto::poker {
    namespace {

        bool contains(const std::vector<std::size_t> &seats, std::size_t seat) { return std::find(seats.begin(), seats.end(), seat) != seats.end(); }

        double money(long double amount) {
            if(!std::isfinite(amount) || amount > std::numeric_limits<double>::max() || amount < 0) { throw std::overflow_error("terminal prize utility exceeds the representable range"); }
            return static_cast<double>(amount);
        }

        void validate_bounties(const Bounties &bounty) {
            if(!std::isfinite(bounty.cash_fraction) || bounty.cash_fraction < 0 || bounty.cash_fraction > 1 || !std::isfinite(bounty.progressive_factor) || bounty.progressive_factor < 0) {
                throw std::invalid_argument("invalid bounty split or progressive value");
            }
            for(const auto value: bounty.values) {
                if(!std::isfinite(value) || value < 0) throw std::invalid_argument("invalid head bounty");
            }
        }

        void validate_tournament(const Tournament &tournament) {
            if(tournament.prizes.empty()) throw std::invalid_argument("tournament requires explicit place prizes");
            for(const auto prize: tournament.prizes) {
                if(!std::isfinite(prize) || prize < 0) throw std::invalid_argument("invalid tournament prize");
            }
            for(const auto stack: tournament.off_table_stacks) {
                if(stack <= 0) throw std::invalid_argument("off-table ICM stacks must be positive");
            }
            if(tournament.bounties) validate_bounties(*tournament.bounties);
        }

        std::vector<double> prizes_for(const Tournament &tournament, const Terminal &terminal, std::vector<std::size_t> &busted) {
            const auto table = terminal.final_stacks.size();
            if(table < 2 || terminal.initial_stacks.size() != table) { throw std::invalid_argument("invalid terminal stack arrays for tournament utility"); }
            const auto field = table + tournament.off_table_stacks.size();
            if(tournament.prizes.size() > field) throw std::invalid_argument("more prizes than remaining contestants");
            std::vector<Chips> surviving;
            std::vector<std::size_t> live_seats;
            for(std::size_t p = 0; p < table; ++p) {
                if(terminal.initial_stacks[p] <= 0 || terminal.final_stacks[p] < 0) { throw std::invalid_argument("invalid initial or final tournament stack"); }
                if(terminal.final_stacks[p] == 0) {
                    busted.push_back(p);
                } else {
                    surviving.push_back(terminal.final_stacks[p]);
                    live_seats.push_back(p);
                }
            }
            surviving.insert(surviving.end(), tournament.off_table_stacks.begin(), tournament.off_table_stacks.end());
            if(surviving.empty()) throw std::invalid_argument("tournament terminal eliminates every contestant");
            const auto paid = std::min(surviving.size(), tournament.prizes.size());
            std::vector<double> equities;
            if(paid == 1) {
                long double total_chips = 0;
                for(const auto s: surviving) total_chips += static_cast<long double>(s);
                equities.resize(surviving.size(), 0.0);
                for(std::size_t i = 0; i < surviving.size(); ++i) { equities[i] = money(static_cast<long double>(tournament.prizes[0]) * surviving[i] / total_chips); }
            } else {
                if(table > 16 || tournament.off_table_stacks.size() > 16 - table) { throw std::length_error("tournament ICM supports up to 16 remaining contestants"); }
                equities = icm_equities(surviving, {tournament.prizes.begin(), tournament.prizes.begin() + paid});
            }
            std::vector<double> result(table);
            for(std::size_t i = 0; i < live_seats.size(); ++i) result[live_seats[i]] = equities[i];
            std::stable_sort(busted.begin(), busted.end(), [&](std::size_t a, std::size_t b) { return terminal.initial_stacks[a] > terminal.initial_stacks[b]; });
            for(std::size_t first = 0; first < busted.size();) {
                std::size_t next = first + 1;
                while(next < busted.size() && terminal.initial_stacks[busted[first]] == terminal.initial_stacks[busted[next]]) ++next;
                long double pool = 0;
                for(auto position = first; position < next; ++position) {
                    const auto index = surviving.size() + position;
                    if(index < tournament.prizes.size()) pool += tournament.prizes[index];
                }
                const auto share = money(pool / (next - first));
                for(auto i = first; i < next; ++i) result[busted[i]] = share;
                first = next;
            }
            return result;
        }

        void award_bounties(const Bounties &bounties, const Terminal &terminal, const std::vector<std::size_t> &busted, std::vector<double> &result) {
            if(bounties.values.size() != result.size()) throw std::invalid_argument("requires one head bounty per seat");
            for(const auto eliminated: busted) {
                const auto bounty = bounties.values[eliminated];
                if(bounty == 0) continue;
                const auto pot = std::find_if(terminal.pots.rbegin(), terminal.pots.rend(), [&](const Pot &candidate) { return contains(candidate.eligible, eliminated); });
                if(pot == terminal.pots.rend() || pot->winners.empty()) { throw std::invalid_argument("elimination has no contested knockout pot"); }
                const auto share = (static_cast<long double>(bounty) / pot->winners.size()) * (bounties.cash_fraction + (1.0L - bounties.cash_fraction) * bounties.progressive_factor);
                for(const auto winner: pot->winners) {
                    if(winner >= result.size() || terminal.final_stacks[winner] <= 0) { throw std::invalid_argument("knockout pot winner must be a surviving player"); }
                    const auto updated = static_cast<long double>(result[winner]) + share;
                    if(!std::isfinite(updated) || std::abs(updated) > std::numeric_limits<double>::max()) { throw std::overflow_error("terminal bounty utility exceeds the representable range"); }
                    result[winner] = static_cast<double>(updated);
                }
            }
        }

    } // namespace

    const std::vector<Profile> &profiles() {
        using V = Variant;
        using F = ModeFormat;
        using R = TableRule;
        static const std::vector<Profile> catalog{
            {"Cash6mGeneral_6mNL25R25", V::nlhe, F::cash, R::regular, 6, 30, {20, 30, 50, 100}},
            {"Cash6mGeneral_6mNL50R50", V::nlhe, F::cash, R::regular, 6, 100, {20, 30, 50, 100, 150, 200}},
            {"Cash6mGeneral_6mNL100R100", V::nlhe, F::cash, R::regular, 6, 100, {30, 50, 100, 150, 200}},
            {"Cash6mGeneral_6mNL500R500", V::nlhe, F::cash, R::regular, 6, 100, {50, 100, 150, 200}},
            {"Cash6mSimple_6mNL50R50", V::nlhe, F::cash, R::regular, 6, 100, {50, 100, 200}, true, false},
            {"Cash6mResearch_6mNL500R500", V::nlhe, F::cash, R::regular, 6, 100, {100, 150, 200}},
            {"Cash4mGeneral_4mNL50R50", V::nlhe, F::cash, R::regular, 4, 100, {50, 100, 200}},
            {"Cash4mGeneral_4mNL100R100", V::nlhe, F::cash, R::regular, 4, 100, {50, 100}},
            {"CashHuGeneral_HuNL100R100", V::nlhe, F::cash, R::regular, 2, 100, {50, 100, 200}},
            {"Cash9mAnte_9mNL100R100", V::nlhe, F::cash, R::ante, 9, 100, {50, 100, 150}},
            {"Cash6mStraddleAnte_6mNL100", V::nlhe, F::cash, R::straddle_ante, 6, 100, {100, 200}},
            {"Mtt8mClassic_Ante40", V::nlhe, F::tournament, R::ante, 8, 40, {15, 25, 40, 60, 72}},
            {"Mtt8mClassic_Regular25", V::nlhe, F::tournament, R::regular, 8, 25, {15, 25, 40}},
            {"Mtt8mAnte_60bb", V::nlhe, F::tournament, R::ante, 8, 60, {25, 40, 60, 72}},
            {"Mtt8mPko_Pko40", V::nlhe, F::tournament, R::pko, 8, 40, {15, 25, 40, 60, 72}},
            {"Spins3mGeneral_NoLimp", V::nlhe, F::spin, R::regular, 3, 20, {15, 20, 25}, false},
            {"HuSngGeneral_Hu20", V::nlhe, F::heads_up_sng, R::regular, 2, 20, {15, 20, 25}},
            {"PLO4Cash6m500zSimpleAI", V::plo4, F::cash, R::regular, 6, 100, {50, 100}},
            {"PLO5Cash6m500zSimpleAI", V::plo5, F::cash, R::regular, 6, 100, {50, 100}},
        };
        return catalog;
    }

    const Profile &profile(std::string_view id) {
        const auto &catalog = profiles();
        const auto found = std::find_if(catalog.begin(), catalog.end(), [&](const Profile &entry) { return entry.id == id; });
        if(found == catalog.end()) throw std::invalid_argument("unknown GTO profile identifier");
        return *found;
    }

    TerminalUtility tournament_utility(Tournament tournament) {
        validate_tournament(tournament);
        return [model = std::move(tournament)](const Terminal &terminal) {
            std::vector<std::size_t> busted;
            auto result = prizes_for(model, terminal, busted);
            if(model.bounties) award_bounties(*model.bounties, terminal, busted, result);
            return result;
        };
    }

    TerminalUtility chip_ev_pko_utility(Bounties bounties) {
        validate_bounties(bounties);
        return [model = std::move(bounties)](const Terminal &terminal) {
            const auto table = terminal.final_stacks.size();
            if(table < 2 || terminal.initial_stacks.size() != table) { throw std::invalid_argument("invalid terminal stack arrays for chip-EV PKO utility"); }
            std::vector<double> result(table);
            std::vector<std::size_t> busted;
            for(std::size_t p = 0; p < table; ++p) {
                if(terminal.initial_stacks[p] <= 0 || terminal.final_stacks[p] < 0) { throw std::invalid_argument("invalid initial or final tournament stack"); }
                result[p] = static_cast<double>(terminal.final_stacks[p] - terminal.initial_stacks[p]);
                if(terminal.final_stacks[p] == 0) busted.push_back(p);
            }
            award_bounties(model, terminal, busted, result);
            return result;
        };
    }

    void attach_chip_ev_pko_utility(Config &config, Bounties bounties) {
        config.utility = chip_ev_pko_utility(std::move(bounties));
        config.rank_only_utility = true;
    }

    void attach_tournament_utility(Config &config, Tournament tournament) {
        config.utility = tournament_utility(std::move(tournament));
        config.rank_only_utility = true;
    }

    Config bind_profile(const Config &config, const Binding &binding) {
        const auto &selected = profile(binding.profile_id);
        if(config.variant != selected.variant || config.seats.size() != selected.seats || binding.chips_per_bb <= 0 || config.minimum_bet != binding.chips_per_bb ||
           std::find(selected.depths.begin(), selected.depths.end(), binding.depth) == selected.depths.end()) {
            throw std::invalid_argument("model variant, seats, blind unit or depth is incompatible with profile");
        }
        if(config.utility) throw std::invalid_argument("profile binding requires a declared built-in terminal utility");
        if((selected.table_rule == TableRule::ante || selected.table_rule == TableRule::straddle_ante) && std::none_of(config.seats.begin(), config.seats.end(), [](const Seat &seat) { return seat.dead_committed > 0; })) {
            throw std::invalid_argument("ante profile requires explicit seat dead contributions");
        }
        if(selected.table_rule == TableRule::straddle_ante && !config.live_straddle) { throw std::invalid_argument("straddle profile requires a declared live straddle"); }
        if(selected.table_rule != TableRule::straddle_ante && config.live_straddle) { throw std::invalid_argument("profile does not declare a live straddle"); }
        if(config.live_straddle) {
            const auto [seat, amount] = *config.live_straddle;
            if(seat >= config.seats.size() || amount <= binding.chips_per_bb || amount > (config.board.empty() ? config.seats[seat].street_committed : config.seats[seat].committed)) {
                throw std::invalid_argument("straddle amount must appear in the declared seat's live contributions");
            }
        }
        if(selected.format == ModeFormat::cash) {
            if(!config.rake || binding.utility != UtilityKind::chip_ev || binding.tournament) { throw std::invalid_argument("cash profile requires explicit rake and chip-EV utility"); }
        } else if(config.rake) {
            throw std::invalid_argument("cash rake is incompatible with a tournament profile");
        }
        const bool is_bounty_utility = (binding.utility == UtilityKind::pko || binding.utility == UtilityKind::chip_ev_pko);
        if((selected.table_rule == TableRule::pko) != is_bounty_utility) { throw std::invalid_argument("PKO profile requires the explicit bounty utility model"); }
        Config bound = config;
        bound.allow_limp = bound.allow_limp && selected.allow_limp;
        bound.allow_cold_call = bound.allow_cold_call && selected.allow_cold_call;
        switch(binding.utility) {
        case UtilityKind::chip_ev:
            if(binding.tournament) throw std::invalid_argument("chip-EV must not have a tournament payout model");
            bound.rank_only_utility = true;
            break;
        case UtilityKind::chip_ev_pko: {
            const auto &model = binding.tournament;
            if(!model || !model->prizes.empty() || !model->off_table_stacks.empty() || !model->bounties.has_value() || model->bounties->values.size() != selected.seats) {
                throw std::invalid_argument("chip-EV PKO requires seat bounties and no ICM prize or off-table stack inputs");
            }
            attach_chip_ev_pko_utility(bound, *model->bounties);
            break;
        }
        case UtilityKind::icm:
        case UtilityKind::pko: {
            const auto &model = binding.tournament;
            if(!model || (binding.utility == UtilityKind::pko) != model->bounties.has_value() || (model->bounties && model->bounties->values.size() != selected.seats)) {
                throw std::invalid_argument("tournament utility needs compatible explicit prizes and bounty settings");
            }
            if(model->prizes.size() > 1 && model->off_table_stacks.size() > 16 - selected.seats) { throw std::length_error("too many off-table ICM stacks"); }
            if(model->prizes.size() > selected.seats + model->off_table_stacks.size()) { throw std::invalid_argument("more prizes than contestants in the tournament model"); }
            attach_tournament_utility(bound, *model);
            break;
        }
        default: throw std::invalid_argument("unknown profile utility model");
        }
        return bound;
    }

    SolveResult solve_profile(const Config &config, const Binding &binding, const SolveOptions &options) { return solve(bind_profile(config, binding), options); }

} // namespace gto::poker
