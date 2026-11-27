execute_process(COMMAND "${RIVER_GTO}" --profiles
  RESULT_VARIABLE status OUTPUT_VARIABLE catalog ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0")
  message(FATAL_ERROR "Profile listing failed (${status}): ${diagnostic}")
endif()
string(REGEX MATCHALL "[^\r\n]+" rows "${catalog}")
list(LENGTH rows count)
if(NOT count EQUAL 19)
  message(FATAL_ERROR "Expected 19 listed profiles, got ${count}")
endif()
set(depth_count 0)
foreach(row IN LISTS rows)
  string(REPLACE "\t" ";" columns "${row}")
  list(LENGTH columns column_count)
  math(EXPR depth_count "${depth_count} + ${column_count} - 3")
endforeach()
if(NOT depth_count EQUAL 65)
  message(FATAL_ERROR "Expected 65 listed profile and depth pairs, got ${depth_count}")
endif()

execute_process(COMMAND "${RIVER_GTO}" solve "${EXAMPLE}"
  RESULT_VARIABLE status OUTPUT_VARIABLE result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "0")
  message(FATAL_ERROR "Example solve failed (${status}): ${diagnostic}")
endif()
if(NOT result MATCHES "\"profile\":\"CashHuGeneral_HuNL100R100\"" OR
   NOT result MATCHES "\"threads_used\":2" OR
   NOT result MATCHES "\"nash_conv\":[0-9]" OR
   NOT result MATCHES "\"strategy\":\\[\\{")
  message(FATAL_ERROR "The example does not include the expected result fields: ${result}")
endif()

set(invalid_model "${CMAKE_CURRENT_BINARY_DIR}/invalid-model.gto")
file(WRITE "${invalid_model}" "river-gto-v1\nmode\n")
execute_process(COMMAND "${RIVER_GTO}" solve "${invalid_model}"
  RESULT_VARIABLE status OUTPUT_VARIABLE result ERROR_VARIABLE diagnostic)
if(NOT status STREQUAL "2" OR NOT result STREQUAL "" OR NOT diagnostic MATCHES "river-gto:")
  message(FATAL_ERROR "Malformed model must produce a diagnostic and status 2, got ${status}: ${diagnostic}${result}")
endif()
