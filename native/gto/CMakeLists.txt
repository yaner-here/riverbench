cmake_minimum_required(VERSION 3.16)
project(river_gto VERSION 1.5.7 LANGUAGES CXX)

option(RIVER_ENABLE_CFR "Build the tabular, sampled, packed-tree and catalog CFR solvers" ON)
set(RIVER_SPOT_BACKEND_SOURCE "" CACHE FILEPATH "Optional C++ source implementing riverbench::spot::find_backend")

add_library(river_gto STATIC src/game.cpp src/solver.cpp src/spot/backend.cpp)
target_compile_features(river_gto PUBLIC cxx_std_17)
target_include_directories(river_gto PUBLIC include PRIVATE src)
add_library(river_gto_input STATIC src/gto_input.cpp src/spot/input.cpp src/spot/solve.cpp)
target_include_directories(river_gto_input PUBLIC src)
target_link_libraries(river_gto_input PUBLIC river_gto)

if(RIVER_ENABLE_CFR)
  add_library(cfr_algorithms STATIC src/cfr/rule.cpp src/cfr/sampling.cpp)
  target_compile_features(cfr_algorithms PUBLIC cxx_std_17)
  target_include_directories(cfr_algorithms PUBLIC include INTERFACE "${CMAKE_CURRENT_SOURCE_DIR}/src/cfr")
  target_sources(river_gto PRIVATE
    src/tree/exact_tree.cpp src/spot/dealer.cpp
    src/algorithms/cfr.cpp src/algorithms/cfr_plus.cpp src/algorithms/dcfr.cpp src/algorithms/mccfr.cpp)
  target_compile_definitions(river_gto PRIVATE RIVER_ENABLE_CFR)
  add_subdirectory(catalog EXCLUDE_FROM_ALL)
endif()
if(RIVER_SPOT_BACKEND_SOURCE)
  target_sources(river_gto PRIVATE "${RIVER_SPOT_BACKEND_SOURCE}")
  target_compile_definitions(river_gto PRIVATE RIVER_CUSTOM_SPOT_BACKEND)
endif()

if(EMSCRIPTEN)
  add_executable(river-gto-wasm src/wasm_api.cpp)
  target_link_libraries(river-gto-wasm PRIVATE river_gto_input)
  set_target_properties(river-gto-wasm PROPERTIES OUTPUT_NAME river-gto SUFFIX ".wasm")
  set(exports _gto_engine_abi _gto_alloc _gto_free _gto_last_error _gto_output_data _gto_output_size
    _gto_rank_hand _gto_solve_full_tree)
  if(RIVER_ENABLE_CFR)
    target_sources(river-gto-wasm PRIVATE src/packed_tree_abi.cpp catalog/src/preflop_api.cpp)
    target_link_libraries(river-gto-wasm PRIVATE catalog_engine cfr_algorithms)
    target_compile_options(cfr_algorithms PRIVATE -fwasm-exceptions -msimd128)
    list(APPEND exports _gto_solve_river_tree _gto_solve_public_tree
      _gto_compact_create _gto_compact_step _gto_compact_is_done _gto_compact_finalize _gto_compact_destroy
      _gto_sample_preflop _gto_sample_preflop_create _gto_sample_preflop_step _gto_sample_preflop_report _gto_sample_preflop_destroy)
  endif()
  list(JOIN exports "','" export_list)
  foreach(target river_gto river_gto_input river-gto-wasm)
    target_compile_options(${target} PRIVATE -fwasm-exceptions -msimd128)
  endforeach()
  target_link_options(river-gto-wasm PRIVATE --no-entry -fwasm-exceptions -msimd128
    -sSTANDALONE_WASM=1 -sALLOW_MEMORY_GROWTH=1 -sSTACK_SIZE=4194304 -sABORTING_MALLOC=0
    "-sEXPORTED_FUNCTIONS=['${export_list}']")
  return()
endif()

add_executable(river-gto src/cli.cpp)
target_link_libraries(river-gto PRIVATE river_gto_input)
include(CTest)
if(BUILD_TESTING AND RIVER_ENABLE_CFR)
  add_subdirectory(tests)
endif()
