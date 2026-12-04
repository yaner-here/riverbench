#pragma once
#include <optional>
#include <string_view>

namespace riverbench::cfr {
// The offline Catalog has historically spelled plain CFR "vanilla".
enum class Algorithm { cfr, vanilla = cfr, cfr_plus, dcfr };
std::optional<Algorithm> parse(std::string_view name);
const char* name(Algorithm algorithm, const char* plain_cfr = "cfr");
}
