add_executable(gto_solver_tests solver_test.cpp)
target_link_libraries(gto_solver_tests PRIVATE gto)
add_test(NAME gto_solver_tests COMMAND gto_solver_tests)

add_executable(gto_poker_tests poker_test.cpp)
target_link_libraries(gto_poker_tests PRIVATE gto)
add_test(NAME gto_poker_tests COMMAND gto_poker_tests)

add_executable(gto_profile_tests profile_test.cpp)
target_link_libraries(gto_profile_tests PRIVATE gto)
add_test(NAME gto_profile_tests COMMAND gto_profile_tests)

add_executable(gto_replay_tests replay_test.cpp)
target_link_libraries(gto_replay_tests PRIVATE gto)
add_test(NAME gto_replay_tests COMMAND gto_replay_tests)

add_executable(gto_sampled_tests sampled_test.cpp)
target_link_libraries(gto_sampled_tests PRIVATE gto)
add_test(NAME gto_sampled_tests COMMAND gto_sampled_tests)

add_executable(gto_sampled_regression_tests sampled_regression_test.cpp)
target_link_libraries(gto_sampled_regression_tests PRIVATE gto)
add_test(NAME gto_sampled_regression_tests COMMAND gto_sampled_regression_tests)

add_executable(gto_compact_river_tests compact_river_test.cpp)
target_link_libraries(gto_compact_river_tests PRIVATE gto)
add_test(NAME gto_compact_river_tests COMMAND gto_compact_river_tests)

add_test(NAME gto_cli_smoke COMMAND ${CMAKE_COMMAND}
  -DRIVER_GTO=$<TARGET_FILE:river-gto>
  -DEXAMPLE=${PROJECT_SOURCE_DIR}/examples/heads-up-river.gto
  -P ${CMAKE_CURRENT_SOURCE_DIR}/cli_smoke.cmake)
