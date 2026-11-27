#pragma once

#include "gto/profiles.hpp"

#include <initializer_list>
#include <string_view>

namespace test {

struct ExpectedProfile {
    std::string_view id;
    gto::poker::Variant variant;
    gto::poker::ModeFormat format;
    gto::poker::TableRule table_rule;
    unsigned players;
    unsigned depth_bb;
    std::initializer_list<unsigned> depths;
};

// IDs and classifications from GAME_MODES_CATALOG and the complete depth list
// from buildDatabase in scripts/build-gto-db.ts.
using gto::poker::ModeFormat;
using gto::poker::TableRule;
using gto::poker::Variant;
inline const ExpectedProfile profile_expectations[] = {
    {"Cash6mGeneral_6mNL25R25", Variant::nlhe, ModeFormat::cash, TableRule::regular, 6, 30, {20, 30, 50, 100}},
    {"Cash6mGeneral_6mNL50R50", Variant::nlhe, ModeFormat::cash, TableRule::regular, 6, 100, {20, 30, 50, 100, 150, 200}},
    {"Cash6mGeneral_6mNL100R100", Variant::nlhe, ModeFormat::cash, TableRule::regular, 6, 100, {30, 50, 100, 150, 200}},
    {"Cash6mGeneral_6mNL500R500", Variant::nlhe, ModeFormat::cash, TableRule::regular, 6, 100, {50, 100, 150, 200}},
    {"Cash6mSimple_6mNL50R50", Variant::nlhe, ModeFormat::cash, TableRule::regular, 6, 100, {50, 100, 200}},
    {"Cash6mResearch_6mNL500R500", Variant::nlhe, ModeFormat::cash, TableRule::regular, 6, 100, {100, 150, 200}},
    {"Cash4mGeneral_4mNL50R50", Variant::nlhe, ModeFormat::cash, TableRule::regular, 4, 100, {50, 100, 200}},
    {"Cash4mGeneral_4mNL100R100", Variant::nlhe, ModeFormat::cash, TableRule::regular, 4, 100, {50, 100}},
    {"CashHuGeneral_HuNL100R100", Variant::nlhe, ModeFormat::cash, TableRule::regular, 2, 100, {50, 100, 200}},
    {"Cash9mAnte_9mNL100R100", Variant::nlhe, ModeFormat::cash, TableRule::ante, 9, 100, {50, 100, 150}},
    {"Cash6mStraddleAnte_6mNL100", Variant::nlhe, ModeFormat::cash, TableRule::straddle_ante, 6, 100, {100, 200}},
    {"Mtt8mClassic_Ante40", Variant::nlhe, ModeFormat::tournament, TableRule::ante, 8, 40, {15, 25, 40, 60, 72}},
    {"Mtt8mClassic_Regular25", Variant::nlhe, ModeFormat::tournament, TableRule::regular, 8, 25, {15, 25, 40}},
    {"Mtt8mAnte_60bb", Variant::nlhe, ModeFormat::tournament, TableRule::ante, 8, 60, {25, 40, 60, 72}},
    {"Mtt8mPko_Pko40", Variant::nlhe, ModeFormat::tournament, TableRule::pko, 8, 40, {15, 25, 40, 60, 72}},
    {"Spins3mGeneral_NoLimp", Variant::nlhe, ModeFormat::spin, TableRule::regular, 3, 20, {15, 20, 25}},
    {"HuSngGeneral_Hu20", Variant::nlhe, ModeFormat::heads_up_sng, TableRule::regular, 2, 20, {15, 20, 25}},
    {"PLO4Cash6m500zSimpleAI", Variant::plo4, ModeFormat::cash, TableRule::regular, 6, 100, {50, 100}},
    {"PLO5Cash6m500zSimpleAI", Variant::plo5, ModeFormat::cash, TableRule::regular, 6, 100, {50, 100}},
};

}  // namespace test
