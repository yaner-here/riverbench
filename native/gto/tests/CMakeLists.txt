find_package(Python3 3.9 REQUIRED COMPONENTS Interpreter)
# Preserve the public build-root locations of the test executables.
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${PROJECT_BINARY_DIR}")
set(oracle_dir "${PROJECT_SOURCE_DIR}/math-oracles")

function(river_test name labels)
  add_test(NAME ${name} COMMAND ${ARGN})
  set_tests_properties(${name} PROPERTIES LABELS "${labels}" ENVIRONMENT "PYTHONOPTIMIZE=0")
endfunction()

river_test(spot-policy-backend "native;interface" "${Python3_EXECUTABLE}"
  "${CMAKE_CURRENT_SOURCE_DIR}/cli/policy_backend.py" "${CMAKE_COMMAND}" "${PROJECT_SOURCE_DIR}"
  "${CMAKE_GENERATOR}" "${CMAKE_CXX_COMPILER}" "${CMAKE_MAKE_PROGRAM}")

add_executable(river-wasm-abi-test native/wasm_abi.cpp "${PROJECT_SOURCE_DIR}/src/wasm_api.cpp" "${PROJECT_SOURCE_DIR}/src/packed_tree_abi.cpp")
target_link_libraries(river-wasm-abi-test PRIVATE river_gto_input cfr_algorithms)
river_test(wasm-native-abi "native;interface" river-wasm-abi-test)
add_executable(river-sampled-average native/sampled_average.cpp)
target_include_directories(river-sampled-average PRIVATE "${PROJECT_SOURCE_DIR}/src")
target_link_libraries(river-sampled-average PRIVATE river_gto)
river_test(sampled-strategy-average "native;accuracy" river-sampled-average)
add_executable(river-sampled-cards native/sampled_cards.cpp)
target_include_directories(river-sampled-cards PRIVATE "${PROJECT_SOURCE_DIR}/src")
target_link_libraries(river-sampled-cards PRIVATE river_gto)
river_test(sampled-card-observations "native;accuracy" river-sampled-cards)
# Build the offline CLI when its sampling contract is under test.
add_custom_target(catalog-test-cli ALL DEPENDS river-gto-catalog)
river_test(catalog-sampled-rules "native;accuracy" "${Python3_EXECUTABLE}"
           "${CMAKE_CURRENT_SOURCE_DIR}/cli/catalog_sample_rules.py" $<TARGET_FILE:river-gto-catalog>)
add_executable(river-holdem-rank native/holdem_rank.cpp)
target_include_directories(river-holdem-rank PRIVATE "${PROJECT_SOURCE_DIR}/src")
target_link_libraries(river-holdem-rank PRIVATE river_gto)
river_test(holdem-rank "native;rules" river-holdem-rank)
add_executable(river-acceptance native/acceptance.cpp)
target_link_libraries(river-acceptance PRIVATE river_gto)
river_test(api-acceptance "native;interface;rules" river-acceptance)
add_executable(river-all-combos native/all_river_combos.cpp)
target_link_libraries(river-all-combos PRIVATE river_gto)
river_test(coverage.six-max-all-river-combos "native;accuracy;coverage" river-all-combos)
add_executable(river-math-cases native/math_cases.cpp)
target_link_libraries(river-math-cases PRIVATE river_gto_input)
function(python_suite name labels script)
  river_test(${name} "${labels}" "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/${script}.py"
             $<TARGET_FILE:river-gto> ${ARGN})
endfunction()

python_suite(cfr-iteration-policies "accuracy;mathematics" cli/cfr_iteration_policies
             "${CMAKE_CURRENT_SOURCE_DIR}/examples/river/river-lp-blockers.spot.gto")

add_executable(river-preflop-oracle native/complex_preflop_oracle.cpp)
target_compile_features(river-preflop-oracle PRIVATE cxx_std_17)
python_suite(complex-preflop "accuracy;preflop" cli/complex_preflop $<TARGET_FILE:river-preflop-oracle>)
python_suite(exact_checkdown "accuracy;preflop" cli/exact_checkdown $<TARGET_FILE:river-preflop-oracle>)
python_suite(public_bench "accuracy;published;reference_published" cli/public_bench)
python_suite(convergence "interface" cli/convergence)
python_suite(complex_turn "accuracy;turn" cli/complex_turn)
python_suite(suit_symmetry "accuracy;rules" cli/suit_symmetry)
python_suite(deal_rules "rules" cli/deal_rules)
python_suite(cli-reference "accuracy;interface" cli/blackbox)
python_suite(spot-cli "interface;replay" cli/spot_command)

river_test(certificates.rational "accuracy;certificate;reference_math" "${Python3_EXECUTABLE}"
           "${oracle_dir}/sequence_oracle.py" --verify)

# Keep the CTest inventory in sync when a manifest is regenerated.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/cli/action_lines.py" "${oracle_dir}/answers.json"
  "${CMAKE_CURRENT_SOURCE_DIR}/replay-fixtures/action-lines.json"
  "${CMAKE_CURRENT_SOURCE_DIR}/replay-fixtures/range-lines.json"
  "${CMAKE_CURRENT_SOURCE_DIR}/replay-fixtures/preflop-equity.json")
function(discover_cases output)
  execute_process(COMMAND "${Python3_EXECUTABLE}" ${ARGN}
                  RESULT_VARIABLE status OUTPUT_VARIABLE ids ERROR_VARIABLE error
                  OUTPUT_STRIP_TRAILING_WHITESPACE)
  if(NOT status EQUAL 0 OR ids STREQUAL "")
    message(FATAL_ERROR "Cannot discover ${output}: ${error}")
  endif()
  string(REPLACE "\r" "" ids "${ids}")
  string(REPLACE "\n" ";" ids "${ids}")
  set(${output} "${ids}" PARENT_SCOPE)
endfunction()

discover_cases(math_ids -c
  [[import json, sys
with open(sys.argv[1], encoding="utf-8") as f:
    for case in json.load(f)["cases"]:
        print(case["id"])
]]
  "${oracle_dir}/answers.json")
foreach(id IN LISTS math_ids)
  river_test(math.${id} "native;accuracy;mathematics;reference_math" $<TARGET_FILE:river-math-cases>
             --root "${PROJECT_SOURCE_DIR}" --case "${id}")
endforeach()

discover_cases(case_ids "${CMAKE_CURRENT_SOURCE_DIR}/cli/action_lines.py" --list)
foreach(id IN LISTS case_ids)
  python_suite(action.${id} "accuracy;replay" cli/action_lines --case "${id}")
endforeach()

python_suite(river_lp "accuracy;lp;reference_math" cli/river_lp)
set_tests_properties(river_lp PROPERTIES SKIP_RETURN_CODE 77)
python_suite(public-aggregation "accuracy;interface" cli/public_aggregation)
python_suite(solver-regressions "accuracy;rules" cli/solver_regression)
add_executable(river-settlement-regressions native/settlement_regressions.cpp)
target_link_libraries(river-settlement-regressions PRIVATE river_gto)
river_test(exact-cash-rake "native;accuracy;rules" river-settlement-regressions)

foreach(id RANGE 1 5)
  python_suite(published.river.${id} "accuracy;published;reference_published" cli/published_rivers --case ${id})
endforeach()

# Keep CFR+ at its baseline budget. CFR and DCFR share the same larger budget
# for each hand. Multiplayer hands 12 and 21 also exercise the work cap.
option(RIVER_BASELINE_ITERATIONS "Use the v1.4.0 iteration budgets for the 21-hand comparison" OFF)
function(original_hand id name labels script iterations)
  if(id GREATER_EQUAL 16 AND id LESS_EQUAL 20)
    list(APPEND labels reference_external)
  elseif(id EQUAL 12 OR id EQUAL 21)
    list(APPEND labels reference_best_response)
  else()
    list(APPEND labels reference_math)
  endif()
  foreach(algorithm cfr cfr_plus dcfr)
    set(test_name ${name})
    set(budget_args)
    if(NOT algorithm STREQUAL "cfr_plus")
      string(APPEND test_name ".${algorithm}")
      if(NOT RIVER_BASELINE_ITERATIONS)
        set(budget_args --iterations ${iterations})
        if(id EQUAL 12 OR id EQUAL 21)
          list(APPEND budget_args --max-work 4000000000 --expect-work-stop)
        endif()
      endif()
    endif()
    python_suite(${test_name} "accuracy;algorithm_matrix;${labels};${algorithm}" ${script}
                 --case ${id} --algorithm ${algorithm} --timing --json ${budget_args} ${ARGN})
    if(id EQUAL 11 OR id EQUAL 15)
      set_tests_properties(${test_name} PROPERTIES SKIP_RETURN_CODE 77)
    endif()
  endforeach()
endfunction()

set(id 0)
foreach(street preflop flop turn river)
  foreach(seats 2 3 4 6 8)
    math(EXPR id "${id} + 1")
    set(script scenarios/${street})
    set(extra)
    if(street STREQUAL "preflop")
      set(iterations 1024)
      if(id EQUAL 1)
        set(extra --oracle $<TARGET_FILE:river-preflop-oracle>)
      endif()
    elseif(street STREQUAL "flop")
      set(iterations 128)
    elseif(street STREQUAL "river")
      set(iterations 24000)
      set(script external/texassolver/bench)
      set(extra --backend full_tree)
    elseif(id EQUAL 11)
      set(iterations 131072)
    elseif(id EQUAL 12)
      set(iterations 400000)
      set(script scenarios/three_way_turn)
    elseif(id EQUAL 15)
      set(iterations 32768)
    else()
      set(iterations 8192)
    endif()
    original_hand(${id} original.${id}.${seats}max.${street} "original20;${street}"
                  ${script} ${iterations} ${extra})
  endforeach()
endforeach()

original_hand(21 original.21.6max.limped-turn "limped;turn" scenarios/limped 256000)

python_suite(original-fixtures "interface;replay" scenarios/export "${CMAKE_CURRENT_SOURCE_DIR}/examples" --check)

# Compile the training-payoff hook only in the diagnostic executable.
add_executable(river-cfr-dynamics native/cfr_dynamics.cpp "${PROJECT_SOURCE_DIR}/src/algorithms/cfr.cpp")
target_compile_definitions(river-cfr-dynamics PRIVATE RIVER_CFR_DYNAMICS)
target_link_libraries(river-cfr-dynamics PRIVATE river_gto_input)

foreach(id IN ITEMS 12 21)
  python_suite(cfr-update.${id} "accuracy;mathematics;turn;cfr;dcfr" scenarios/cfr_update --case ${id})
  river_test(cfr-dynamics.${id} "accuracy;mathematics;turn;cfr" "${Python3_EXECUTABLE}"
             "${CMAKE_CURRENT_SOURCE_DIR}/scenarios/cfr_trace.py" $<TARGET_FILE:river-cfr-dynamics> --case ${id} --json)
endforeach()

foreach(spot IN ITEMS "connected-flop" "two-tone-turn" "asymmetric-river")
  string(REGEX REPLACE "^.*-" "" street "${spot}")
  python_suite(external.postflop.${spot} "accuracy;reference_external;external_postflop;${street}"
               external/postflop/bench --case ${spot})
endforeach()

foreach(spot IN ITEMS "btn-bb-single-raised" "btn-bb-3bet" "btn-bb-4bet")
  python_suite(external.texassolver_gpu.${spot} "accuracy;replay;preflop;reference_range"
               external/texassolver_gpu/bench --case ${spot})
endforeach()

set(preflop_tables "external/texassolver_gpu/preflop")
set(preflop_table_labels "replay;preflop;reference_range;texassolver_gpu_preflop")
foreach(algorithm IN ITEMS cfr cfr_plus dcfr)
  foreach(family IN ITEMS 6max_range headsup "spin & go")
    string(REPLACE "spin & go" "spin3h" dataset "${family}")
    python_suite(external.texassolver_gpu.${dataset}.${algorithm}
                 "accuracy;${preflop_table_labels};${algorithm}"
                 "${preflop_tables}" --family "${family}" --algorithm ${algorithm})
  endforeach()
  python_suite(external.texassolver_gpu.qb_100bb.${algorithm}
               "accuracy;${preflop_table_labels};preflop_policy_import;${algorithm}"
               "${preflop_tables}" --family "100bb 2.5x 500rake" --algorithm ${algorithm})
endforeach()
python_suite(external.texassolver_gpu.pio_100bb "${preflop_table_labels};preflop_policy_import"
             "${preflop_tables}" --family "PioRanges_nlhe_100bb_3x_NL200")

foreach(algorithm IN ITEMS cfr cfr_plus dcfr)
  python_suite(preflop.action_mix.${algorithm} "accuracy;preflop;reference_math;reference_preflop_policy;${algorithm}"
               scenarios/preflop_action_mix --algorithm ${algorithm})
  python_suite(preflop.grid169.${algorithm} "accuracy;preflop;reference_math;reference_preflop_policy;preflop_grid169;${algorithm}"
               scenarios/preflop_169 $<TARGET_FILE:river-preflop-oracle> --algorithm ${algorithm})
  foreach(spot IN ITEMS "straddle-defense-169" "five-bet-169")
    python_suite(preflop.${spot}.${algorithm}
                 "accuracy;preflop;replay;reference_math;reference_preflop_policy;preflop_grid169;complex_policy;${algorithm}"
                 scenarios/preflop_169 $<TARGET_FILE:river-preflop-oracle> --case ${spot} --algorithm ${algorithm})
  endforeach()
  foreach(spot IN ITEMS "bluff-river" "donk-turn")
    string(REGEX REPLACE "^.*-" "" street "${spot}")
    python_suite(external.postflop.${spot}.${algorithm}
                 "accuracy;replay;reference_external;external_postflop;complex_policy;${street};${algorithm}"
                 external/postflop/bench --case ${spot} --algorithm ${algorithm})
  endforeach()
endforeach()
