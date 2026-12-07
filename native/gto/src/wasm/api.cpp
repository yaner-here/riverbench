#include "internal.hpp"
#include "result.hpp"
#include "session.hpp"
#include "spot/input.hpp"
#include "spot/solve.hpp"
#include <cstdlib>

namespace {
    using namespace riverbench::solver;
    using namespace riverbench::solver::impl;
    using namespace riverbench::wasm_result;
    std::map<std::uint32_t, std::unique_ptr<SolveSession>> sessions;
    std::uint32_t next_session = 1;

    SolveSession &session(std::uint32_t id) {
        const auto found = sessions.find(id);
        require(found != sessions.end(), "unknown WASM session");
        return *found->second;
    }

}

extern "C" {
#ifdef __wasm__
__attribute__((import_module("env"), import_name("gto_full_tree_progress")))
#endif
void gto_full_tree_progress(unsigned percent);

int gto_engine_abi() { return 0x43505018; }
void *gto_alloc(std::uint32_t bytes) { return std::malloc(bytes); }
void gto_free(void *data) { std::free(data); }
const char *gto_last_error() { return last_error.c_str(); }
const char *gto_output_data() { return output.data(); }
std::uint32_t gto_output_size() { return std::uint32_t(output.size()); }

int gto_rank_hand(int variant, const std::uint32_t *hand, std::uint32_t count, const std::uint32_t *board) {
    int strength = 0;
    const int status = checked([&] {
        require(variant >= 0 && variant <= 2, "invalid variant");
        const auto game = static_cast<Variant>(variant);
        require(count == std::uint32_t(hole_count(game)), "invalid hand length");
        Cards h, b;
        for(std::uint32_t i = 0; i < count; ++i) {
            require(hand[i] < 52, "invalid hole card");
            h.push_back(code(int(hand[i])));
        }
        for(std::uint32_t i = 0; i < 5; ++i) {
            require(board[i] < 52, "invalid board card");
            b.push_back(code(int(board[i])));
        }
        require(!(mask(h) & mask(b)), "hand overlaps board");
        int score = rank(game, b, h);
        int place = 1;
        while(score > 0) {
            const int digit = score % 14;
            strength += digit * place;
            place *= 15;
            score /= 14;
        }
        return 0;
    });
    return status ? 0 : strength;
}

std::uint32_t gto_compact_create(const char *data, std::uint32_t length, std::uint32_t flags) {
    std::uint32_t id = 0;
    checked([&] {
        output.clear();
        auto model = riverbench::spot::read_model({data, length}, true);
        model.options.initial_street_only = (flags & 4) != 0;
        auto solver = std::make_unique<SolveSession>(std::move(model.problem), model.options);
        id = next_session++;
        sessions.emplace(id, std::move(solver));
        return 0;
    });
    return id;
}

int gto_compact_step(std::uint32_t id, std::uint32_t count) {
    int done = 0;
    const auto status = checked([&] {
        done = int(session(id).step(count));
        return 0;
    });
    return status ? -1 : done;
}

int gto_compact_is_done(std::uint32_t id) {
    int done = 0;
    const auto status = checked([&] {
        done = session(id).done();
        return 0;
    });
    return status ? -1 : done;
}

int gto_compact_finalize(std::uint32_t id) {
    return checked([&] {
        output.clear();
        auto &s = session(id);
        // Compact finalization completes the budget even when step() was never called.
        if(!s.done()) s.step(std::numeric_limits<std::size_t>::max());
        output = riverbench::spot::compact_json(s.problem(), s.finalize());
        return 0;
    });
}

void gto_compact_destroy(std::uint32_t id) { sessions.erase(id); }

int gto_solve_full_tree(const char *model, std::uint32_t model_len, const char *trace, std::uint32_t trace_len) {
    return checked([&] {
        output.clear();
        output = riverbench::spot::solve({model, model_len}, {trace, trace_len}, gto_full_tree_progress);
        return 0;
    });
}
}
