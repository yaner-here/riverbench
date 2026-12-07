#pragma once
#include "gto.hpp"
#include <new>
#include <stdexcept>
#include <string>

namespace riverbench::wasm_result {
    inline std::string output;
    inline std::string last_error;

    template<class Run> int checked(Run run) {
        last_error.clear();
        try {
            return run();
        } catch(const solver::Error &e) {
            last_error = e.message;
            return e.code == solver::ErrorCode::budget_exceeded ? 2 : 1;
        } catch(const std::bad_alloc &) {
            last_error = "WASM allocation failed";
            return 2;
        } catch(const std::exception &e) {
            last_error = e.what();
            return 1;
        }
    }
}
