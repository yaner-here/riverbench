find_package(Python3 3.9 REQUIRED COMPONENTS Interpreter)
# Preserve the public build-root locations of the test executables.
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${PROJECT_BINARY_DIR}")
set(oracle_dir "${PROJECT_SOURCE_DIR}/math-oracles")

function(river_test name labels)
  add_test(NAME ${name} COMMAND ${ARGN})
  set_tests_properties(${name} PROPERTIES LABELS "${labels}" ENVIRONMENT "PYTHONOPTIMIZE=0")
endfunction()

add_executable(river-wasm-abi-test study_wasm_abi.cpp "${PROJECT_SOURCE_DIR}/src/wasm_api.cpp")
target_link_libraries(river-wasm-abi-test PRIVATE river_gto_input)
river_test(wasm-native-abi "native;interface" river-wasm-abi-test)
add_executable(river-holdem-rank holdem_rank.cpp)
target_include_directories(river-holdem-rank PRIVATE "${PROJECT_SOURCE_DIR}/src")
target_link_libraries(river-holdem-rank PRIVATE river_gto)
river_test(holdem-rank "native;rules" river-holdem-rank)
add_executable(river-acceptance acceptance.cpp)
target_link_libraries(river-acceptance PRIVATE river_gto)
river_test(api-acceptance "native;interface;rules" river-acceptance)
add_executable(river-all-combos all_river_combos.cpp)
target_link_libraries(river-all-combos PRIVATE river_gto)
river_test(coverage.six-max-all-river-combos "native;accuracy;coverage" river-all-combos)
add_executable(river-math-cases math_cases.cpp)
target_link_libraries(river-math-cases PRIVATE river_gto_input)
function(python_suite name labels script)
  river_test(${name} "${labels}" "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/${script}.py"
             $<TARGET_FILE:river-gto> ${ARGN})
endfunction()

add_executable(river-preflop-oracle complex_preflop_oracle.cpp)
target_compile_features(river-preflop-oracle PRIVATE cxx_std_17)
python_suite(complex-preflop "accuracy;preflop" complex_preflop $<TARGET_FILE:river-preflop-oracle>)
python_suite(exact_checkdown "accuracy;preflop" exact_checkdown $<TARGET_FILE:river-preflop-oracle>)
python_suite(public_bench "accuracy;published;reference_published" public_bench)
python_suite(convergence "interface" convergence)
python_suite(complex_turn "accuracy;turn" complex_turn)
python_suite(suit_symmetry "accuracy;rules" suit_symmetry)
python_suite(deal_rules "rules" deal_rules)
python_suite(cli-reference "accuracy;interface" blackbox)
python_suite(study-http "interface" study)

river_test(certificates.rational "accuracy;certificate;reference_math" "${Python3_EXECUTABLE}"
           "${oracle_dir}/sequence_oracle.py" --verify)

# Keep the CTest inventory in sync when a manifest is regenerated.
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS
  "${CMAKE_CURRENT_SOURCE_DIR}/action_lines.py" "${oracle_dir}/answers.json"
  "${PROJECT_SOURCE_DIR}/examples/replays/action-lines/manifest.json"
  "${PROJECT_SOURCE_DIR}/examples/replays/range-lines/manifest.json"
  "${PROJECT_SOURCE_DIR}/examples/replays/preflop-equity/manifest.json")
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

discover_cases(case_ids "${CMAKE_CURRENT_SOURCE_DIR}/action_lines.py" --list)
foreach(id IN LISTS case_ids)
  python_suite(action.${id} "accuracy;replay" action_lines --case "${id}")
endforeach()

python_suite(river_lp "accuracy;lp;reference_math" river_lp)
set_tests_properties(river_lp PROPERTIES SKIP_RETURN_CODE 77)
option(RIVER_BROWSER_TEST "Run Study browser integration (requires Playwright and Chromium)" OFF)
if(RIVER_BROWSER_TEST)
  python_suite(study-browser "interface;browser" study --browser)
  set_tests_properties(study-browser study-http PROPERTIES RESOURCE_LOCK study_http)
endif()

python_suite(public-aggregation "accuracy;interface" public_aggregation)
python_suite(solver-regressions "accuracy;rules" solver_regression)
add_executable(river-settlement-regressions settlement_regressions.cpp)
target_link_libraries(river-settlement-regressions PRIVATE river_gto)
river_test(exact-cash-rake "native;accuracy;rules" river-settlement-regressions)

foreach(id RANGE 1 5)
  python_suite(published.river.${id} "accuracy;published;reference_published" published_rivers --case ${id})
endforeach()

# Keep CFR+ at its baseline budget. CFR and DCFR share the same larger budget
# for each hand. The two multiplayer CFR runs stop when their work budgets bind.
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
        if(id EQUAL 12 OR (id EQUAL 21 AND algorithm STREQUAL "cfr"))
          list(APPEND budget_args --max-work 4000000000)
        endif()
        if(algorithm STREQUAL "cfr" AND (id EQUAL 12 OR id EQUAL 21))
          list(APPEND budget_args --expect-work-stop)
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
      set(script external_river/bench)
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

python_suite(original-fixtures "interface;replay" scenarios/export "${PROJECT_SOURCE_DIR}/examples/benchmarks/original20" --check)

# Compile the training-payoff hook only in the diagnostic executable.
add_executable(river-cfr-dynamics cfr_dynamics.cpp "${PROJECT_SOURCE_DIR}/src/solver.cpp")
target_compile_definitions(river-cfr-dynamics PRIVATE RIVER_CFR_DYNAMICS)
target_link_libraries(river-cfr-dynamics PRIVATE river_gto_input)

foreach(id IN ITEMS 12 21)
  python_suite(cfr-update.${id} "accuracy;mathematics;turn;cfr" scenarios/cfr_update --case ${id})
  river_test(cfr-dynamics.${id} "accuracy;mathematics;turn;cfr" "${Python3_EXECUTABLE}"
             "${CMAKE_CURRENT_SOURCE_DIR}/scenarios/cfr_trace.py" $<TARGET_FILE:river-cfr-dynamics> --case ${id} --json)
endforeach()

foreach(spot IN ITEMS "connected-flop" "two-tone-turn" "asymmetric-river")
  string(REGEX REPLACE "^.*-" "" street "${spot}")
  python_suite(external.postflop.${spot} "accuracy;reference_external;external_postflop;${street}"
               external_postflop/bench --case ${spot})
endforeach()
