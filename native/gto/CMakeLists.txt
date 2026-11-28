cmake_minimum_required(VERSION 3.16)
project(riverbench_gto LANGUAGES CXX)

if(NOT EMSCRIPTEN)
  find_package(Threads REQUIRED)
endif()

add_library(gto STATIC
  src/solver.cpp
  src/cards.cpp
  src/abstraction.cpp
  src/poker.cpp
  src/profiles.cpp
  src/compact_river.cpp
)
target_compile_features(gto PUBLIC cxx_std_17)
target_include_directories(gto PUBLIC include)
if(NOT EMSCRIPTEN)
  target_link_libraries(gto PUBLIC Threads::Threads)
endif()
set_target_properties(gto PROPERTIES CXX_EXTENSIONS OFF)

if(EMSCRIPTEN)
  add_executable(river-gto-wasm src/wasm_api.cpp)
  target_link_libraries(river-gto-wasm PRIVATE gto)
  set_target_properties(river-gto-wasm PROPERTIES
    CXX_EXTENSIONS OFF
    OUTPUT_NAME "river-gto"
    SUFFIX ".wasm"
  )
  target_compile_options(gto PRIVATE -O3 -msimd128 -fwasm-exceptions)
  target_compile_options(river-gto-wasm PRIVATE -O3 -msimd128 -fwasm-exceptions)
  target_link_options(river-gto-wasm PRIVATE
    -O3
    -msimd128
    -fwasm-exceptions
    --no-entry
    -sSTANDALONE_WASM=1
    -sALLOW_MEMORY_GROWTH=1
    -sINITIAL_MEMORY=16777216
    -Wl,--export=gto_alloc
    -Wl,--export=gto_free
    -Wl,--export=gto_last_error
    -Wl,--export=gto_output_data
    -Wl,--export=gto_output_size
    -Wl,--export=gto_rank_hand
    -Wl,--export=gto_sample_preflop
    -Wl,--export=gto_sample_preflop_create
    -Wl,--export=gto_sample_preflop_step
    -Wl,--export=gto_sample_preflop_report
    -Wl,--export=gto_sample_preflop_destroy
    -Wl,--export=gto_solve_full_tree
    -Wl,--export=gto_compact_create
    -Wl,--export=gto_compact_step
    -Wl,--export=gto_compact_finalize
    -Wl,--export=gto_compact_destroy
    -Wl,--export=gto_fast_create
    -Wl,--export=gto_fast_step_runouts
    -Wl,--export=gto_fast_step_cfr
    -Wl,--export=gto_fast_finalize
    -Wl,--export=gto_fast_destroy
    -Wl,--export=gto_solve_river_tree
    -Wl,--export=gto_solve_public_tree
  )
else()
  add_executable(river-gto src/main.cpp)
  target_link_libraries(river-gto PRIVATE gto)
  set_target_properties(river-gto PROPERTIES CXX_EXTENSIONS OFF)

  include(CTest)
  if(BUILD_TESTING AND EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/tests/CMakeLists.txt")
    add_subdirectory(tests)
  endif()
endif()
