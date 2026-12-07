#pragma once

#include <gto/poker.hpp>

namespace gto::poker {

    enum class ModeFormat { cash, tournament, spin, heads_up_sng };
    enum class TableRule { regular, ante, straddle_ante, pko };
    enum class UtilityKind { chip_ev, icm, pko, chip_ev_pko };

    struct Profile {
        std::string_view id;
        Variant variant;
        ModeFormat format;
        TableRule table_rule;
        std::size_t seats;
        unsigned default_depth;
        std::vector<unsigned> depths;
        bool allow_limp = true;
        bool allow_cold_call = true;
    };

    struct Bounties {
        std::vector<double> values; // Full current head bounty per seat, in prize units.
        double cash_fraction;
        double progressive_factor; // Value per unit added to the winner's own bounty.
    };

    struct Tournament {
        std::vector<double> prizes;
        std::vector<Chips> off_table_stacks;
        std::optional<Bounties> bounties;
    };

    struct Binding {
        std::string_view profile_id;
        unsigned depth;
        Chips chips_per_bb;
        UtilityKind utility;
        std::optional<Tournament> tournament;
    };

    const std::vector<Profile> &profiles();
    const Profile &profile(std::string_view id);

    // ICM among surviving players and off-table stacks, with simultaneous busts
    // ranked by initial stack. Equal initial stacks split the occupied prizes.
    // For PKO, winners of the busted player's highest contested eligible pot split
    // the bounty according to the explicit cash and progressive valuation inputs.
    TerminalUtility tournament_utility(Tournament tournament);

    // Linear chip-EV plus progressive knockout bounty utility in chip units.
    TerminalUtility chip_ev_pko_utility(Bounties bounties);
    void attach_chip_ev_pko_utility(Config &config, Bounties bounties);

    // Attach a built-in rank-only tournament utility (ICM or PKO) to a Config.
    void attach_tournament_utility(Config &config, Tournament tournament);

    // Validate identity against an explicitly supplied hand model, and attach any
    // selected built-in tournament utility. A label alone never supplies a model.
    Config bind_profile(const Config &config, const Binding &binding);
    SolveResult solve_profile(const Config &config, const Binding &binding, const SolveOptions &options = {});

} // namespace gto::poker
