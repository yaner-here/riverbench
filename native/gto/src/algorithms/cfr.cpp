#include "rule.hpp"

namespace riverbench::cfr {
const UpdateRule vanilla{
    [](double) -> Round { return {}; },
    [](double t) { return t; }
};
}
