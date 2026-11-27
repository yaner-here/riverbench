#include "profile_expectations.hpp"
#include "test_support.hpp"

#include <algorithm>
#include <iterator>
#include <numeric>
#include <set>

namespace {

namespace poker = gto::poker;
using poker::Binding;
using poker::Config;
using poker::ModeFormat;
using poker::TableRule;
using poker::Tournament;
using poker::UtilityKind;
using poker::Variant;
using test::check;
using test::near;
using test::rejects;
using test::vector_near;

Config small_river_model(const test::ExpectedProfile& expected) {
    Config config;
    config.variant = expected.variant;
    for (const std::string_view card : {"2c", "3d", "7h", "8s", "9c"}) {
        config.board.push_back(poker::parse_card(card));
    }
    config.minimum_bet = 2;
    config.last_full_raise = 2;
    config.seats.resize(expected.players);
    const auto hole_count = expected.variant == Variant::nlhe ? 2u : expected.variant == Variant::plo4 ? 4u : 5u;
    poker::Card next_card = 0;
    for (auto& seat : config.seats) {
        poker::Hand hand;
        while (hand.cards.size() < hole_count) {
            const auto candidate = next_card++;
            if (std::find(config.board.begin(), config.board.end(), candidate) == config.board.end()) {
                hand.cards.push_back(candidate);
            }
        }
        seat.range = {hand};
        seat.committed = 6;
        if (expected.table_rule == TableRule::ante || expected.table_rule == TableRule::straddle_ante) {
            seat.dead_committed = 1;
        }
        seat.stack = static_cast<poker::Chips>(2 * expected.depth_bb) - seat.committed - seat.dead_committed;
    }
    if (expected.table_rule == TableRule::straddle_ante) config.live_straddle = std::make_pair(0u, 4);
    if (expected.format == ModeFormat::cash) config.rake = poker::CashRake{0, 0, false};
    return config;
}

Binding small_river_binding(const test::ExpectedProfile& expected) {
    Binding result{expected.id, expected.depth_bb, 2, UtilityKind::chip_ev, std::nullopt};
    if (expected.format != ModeFormat::cash) {
        result.utility = UtilityKind::icm;
        result.tournament = Tournament{{100}, {}, std::nullopt};
        if (expected.table_rule == TableRule::pko) {
            result.utility = UtilityKind::pko;
            result.tournament->bounties = poker::Bounties{std::vector<double>(expected.players, 20), .5, .5};
        }
    }
    return result;
}

void registry_matches_every_mode_and_supported_depth() {
    const auto& all = poker::profiles();
    check(all.size() == std::size(test::profile_expectations), "exactly 19 registry entries");
    std::set<std::string_view> ids;
    for (const auto& entry : all) {
        check(ids.insert(entry.id).second, "registry IDs are unique");
    }
    for (const auto& expected : test::profile_expectations) {
        const auto& actual = poker::profile(expected.id);
        check(actual.id == expected.id && actual.variant == expected.variant && actual.format == expected.format
              && actual.table_rule == expected.table_rule && actual.seats == expected.players
              && actual.default_depth == expected.depth_bb && actual.depths == std::vector<unsigned>(expected.depths),
              std::string("profile metadata differs from existing catalog for ") + std::string(expected.id));
    }
    check(!poker::profile("Spins3mGeneral_NoLimp").allow_limp, "NoLimp spins disable the limp option");
    check(!poker::profile("Cash6mSimple_6mNL50R50").allow_cold_call, "Simple cash disables cold calls");
    rejects<std::invalid_argument>([] { poker::profile("unknown"); }, "unknown profile must be rejected");
}

void all_profiles_bind_and_solve_bounded_multiway_models() {
    std::size_t solved = 0;
    for (const auto& expected : test::profile_expectations) {
        for (const auto depth : expected.depths) {
            auto config = small_river_model(expected);
            auto binding = small_river_binding(expected);
            for (auto& seat : config.seats) {
                seat.stack = 2 * static_cast<poker::Chips>(depth) - seat.committed - seat.dead_committed;
            }
            binding.depth = depth;
            try {
                const auto result = poker::solve_profile(config, binding, {2, 3});
                check(result.evaluation.utilities.size() == expected.players, "every seat receives its own result");
                check(result.strategy.size() == expected.players, "every seat receives a strategy row in the check-down");
                for (const auto& row : result.strategy) {
                    check(row.actions == std::vector<std::string>{"check"}, "check is the sole action in the configured tree");
                    vector_near(row.probabilities, {1}, "forced check is legal and normalized");
                }
                const double total = std::accumulate(result.evaluation.utilities.begin(), result.evaluation.utilities.end(), 0.0);
                near(total, expected.format == ModeFormat::cash ? 0 : 100, "terminal objective conserves chips or prize equity");
                near(result.evaluation.nash_conv, 0, "forced check-down leaves no possible deviation");
                ++solved;
            } catch (const std::exception& error) {
                throw std::runtime_error(std::string(expected.id) + " at " + std::to_string(depth)
                                         + " BB: " + error.what());
            }
        }
    }
    check(solved == 65, "all 65 profile-depth pairs bind and solve an explicit tree");
}

void profile_bindings_reject_incomplete_or_mismatched_models() {
    const auto& plo5 = test::profile_expectations[18];
    const auto plo5_deal = small_river_model(plo5);
    auto binding = small_river_binding(plo5);
    auto config = plo5_deal;
    config.variant = Variant::plo4;
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "PLO4 cannot bind as a PLO5 profile");
    config = plo5_deal;
    config.seats.pop_back();
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "six-max profile requires six seat entries");
    config = plo5_deal;
    config.rake.reset();
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "cash model requires explicit rake rules");
    binding.depth = 15;
    rejects<std::invalid_argument>([&] { poker::bind_profile(plo5_deal, binding); }, "profile rejects unsupported depth");

    const auto& straddle = test::profile_expectations[10];
    config = small_river_model(straddle);
    binding = small_river_binding(straddle);
    config.live_straddle.reset();
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "straddle must be explicitly supplied");
    config = small_river_model(straddle);
    for (auto& seat : config.seats) seat.dead_committed = 0;
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "ante must be explicitly posted");

    const auto& pko = test::profile_expectations[14];
    config = small_river_model(pko);
    binding = small_river_binding(pko);
    binding.tournament->bounties.reset();
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "PKO must supply bounty parameters");
    binding = small_river_binding(pko);
    binding.tournament->bounties->values.pop_back();
    rejects<std::invalid_argument>([&] { poker::bind_profile(config, binding); }, "PKO requires a bounty for each seat");
}

void icm_and_pko_objective_account_for_simultaneous_eliminations_and_ties() {
    poker::Terminal showdown;
    showdown.initial_stacks = {10, 10, 10};
    showdown.final_stacks = {15, 15, 0};
    showdown.folded = {false, false, false};
    showdown.pots = {{30, {0, 1, 2}, {0, 1}, 0}};
    const Tournament prizes{{60, 30, 10}, {}, std::nullopt};
    vector_near(poker::tournament_utility(prizes)(showdown), {45, 45, 10}, "tied winners have equal ICM");
    auto pko = prizes;
    pko.bounties = poker::Bounties{{4, 8, 24}, .5, .5};
    // Twelve cash and six valued progressive dollars are split between both winners.
    vector_near(poker::tournament_utility(pko)(showdown), {54, 54, 10}, "tie splits cash and progressive bounty value");

    showdown.initial_stacks = {30, 20, 10};
    showdown.final_stacks = {60, 0, 0};
    showdown.pots.clear();
    vector_near(poker::tournament_utility(prizes)(showdown), {60, 30, 10}, "larger starting stack gets higher place");
    showdown.initial_stacks = {30, 15, 15};
    vector_near(poker::tournament_utility(prizes)(showdown), {60, 20, 20}, "equal simultaneous busts split occupied prizes");

    showdown.initial_stacks = {30, 30, 20};
    showdown.final_stacks = {40, 20, 20};
    const Tournament off_table{{100}, {20}, std::nullopt};
    vector_near(poker::tournament_utility(off_table)(showdown), {40, 20, 20}, "off-table stack participates in ICM");
}

void bound_pko_model_values_a_real_knockout() {
    const auto& expected = test::profile_expectations[14];
    auto config = small_river_model(expected);
    for (std::size_t index = 2; index < config.seats.size(); ++index) {
        config.seats[index].stack += config.seats[index].committed;
        config.seats[index].committed = 0;
        config.seats[index].folded = true;
    }
    config.seats[0].range[0].cards = {poker::parse_card("As"), poker::parse_card("Ah")};
    config.seats[1].range[0].cards = {poker::parse_card("Ks"), poker::parse_card("Kh")};
    config.seats[1].stack = 0;
    auto binding = small_river_binding(expected);
    binding.tournament->bounties->values[1] = 40;
    const auto result = poker::solve_profile(config, binding, {1, 2});
    // Seat zero now holds 86, each folded player has 80, and the busted player has zero.
    const double winner_icm = 100 * 86.0 / 566;
    near(result.evaluation.utilities[0], winner_icm + 30, "knockout winner gets ICM plus expected bounty utility");
    near(result.evaluation.utilities[1], 0, "busted player is outside winner-take-all places");
    near(result.evaluation.nash_conv, 0, "the forced all-in showdown leaves no unilateral deviation");
}

void chip_ev_mtt_and_chip_ev_pko_support_linear_stacks_and_large_fields() {
    // 1. Standard 8-Max MTT profiles bind cleanly with pure chip_ev (matching stakes: 'cEV').
    for (const std::size_t idx : {11u, 12u, 13u}) {
        const auto& mtt = test::profile_expectations[idx];
        auto cfg = small_river_model(mtt);
        const Binding cev_bind{mtt.id, mtt.depth_bb, 2, UtilityKind::chip_ev, std::nullopt};
        const auto solved = poker::solve_profile(cfg, cev_bind, {1, 2});
        near(std::accumulate(solved.evaluation.utilities.begin(), solved.evaluation.utilities.end(), 0.0), 0.0,
             "zero-sum chip_ev utility on 8-max MTT profile");
    }

    // 2. Mtt8mPko_Pko40 supports native chip_ev_pko in chip units (no ICM bubble distortion).
    const auto& pko_exp = test::profile_expectations[14];
    auto pko_cfg = small_river_model(pko_exp);
    for (std::size_t i = 2; i < pko_cfg.seats.size(); ++i) {
        pko_cfg.seats[i].stack += pko_cfg.seats[i].committed;
        pko_cfg.seats[i].committed = 0;
        pko_cfg.seats[i].folded = true;
    }
    pko_cfg.seats[0].range[0].cards = {poker::parse_card("As"), poker::parse_card("Ah")};
    pko_cfg.seats[1].range[0].cards = {poker::parse_card("Ks"), poker::parse_card("Kh")};
    pko_cfg.seats[1].stack = 0;  // Seat 1 is all-in for 6 chips.
    pko_cfg.seats[1].dead_committed = 2;
    Tournament cev_pko_tourney{{}, {}, poker::Bounties{std::vector<double>(8, 50.0), 0.5, 0.5}};
    const Binding cev_pko_bind{pko_exp.id, pko_exp.depth_bb, 2, UtilityKind::chip_ev_pko, cev_pko_tourney};
    const auto cev_pko_res = poker::solve_profile(pko_cfg, cev_pko_bind, {1, 2});
    // Seat 0 started with 80 chips (74 behind + 6 committed), wins 6 from seat 1 + 2 dead = +8 chips,
    // plus 50 * (0.5 + 0.5 * 0.5) = 37.5 chip-equivalent bounty = +45.5 chips; seat 1 loses all 8 chips (-8.0).
    near(cev_pko_res.evaluation.utilities[0], 45.5, "chip_ev_pko awards exact chip profit plus bounty value");
    near(cev_pko_res.evaluation.utilities[1], -8.0, "eliminated seat loses exact initial chip stack");
    for (std::size_t i = 2; i < 8; ++i) {
        near(cev_pko_res.evaluation.utilities[i], 0.0, "folded bystanders have zero chip delta in chip_ev_pko");
    }

    // 3. Single-prize WTA tournament pool scales to >16 remaining off-table stacks (e.g. 50 off-table stacks).
    Tournament large_field{{1000.0}, std::vector<poker::Chips>(50, 80), poker::Bounties{std::vector<double>(8, 10.0), 0.5, 0.5}};
    const Binding wta_pko_bind{pko_exp.id, pko_exp.depth_bb, 2, UtilityKind::pko, large_field};
    const auto large_res = poker::solve_profile(pko_cfg, wta_pko_bind, {1, 2});
    check(large_res.evaluation.utilities[0] > large_res.evaluation.utilities[2],
          "large-field single-pool PKO evaluates >16 contestants cleanly");
}

}  // namespace

int main() {
    return test::run({{"registry metadata covers the complete app catalog", registry_matches_every_mode_and_supported_depth},
                      {"all nineteen profiles solve explicit bounded poker models", all_profiles_bind_and_solve_bounded_multiway_models},
                      {"profile validation rejects malformed or mismatched models", profile_bindings_reject_incomplete_or_mismatched_models},
                      {"independent ICM, tied PKO and simultaneous bust values", icm_and_pko_objective_account_for_simultaneous_eliminations_and_ties},
                      {"PKO profile knockout on a solved model", bound_pko_model_values_a_real_knockout},
                      {"cEV MTT, chip_ev_pko, and large-field single-pool PKO", chip_ev_mtt_and_chip_ev_pko_support_linear_stacks_and_large_fields}});
}
